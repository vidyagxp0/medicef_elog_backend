const { Op } = require("sequelize");
const UserSession = require("../models/UserSession");

const IDLE_TIMEOUT_MIN = Number(process.env.SESSION_IDLE_TIMEOUT_MIN) || 15;
const IDLE_TIMEOUT_MS = IDLE_TIMEOUT_MIN * 60 * 1000;
const ACTIVITY_UPDATE_THROTTLE_MS = 60 * 1000; // 1 min DB write throttle
const CLOSE_GRACE_MS = (Number(process.env.SESSION_CLOSE_GRACE_SEC) || 60) * 1000;
const REAPER_INTERVAL_MS = 30 * 1000; // 30 sec (closes within ~60-90s after tab close)
const SESSION_JWT_EXPIRES_IN = process.env.SESSION_JWT_EXPIRES_IN || "12h";

let reaperTimer = null;

function formatDuration(seconds) {
  const safeSeconds = Math.max(0, Math.floor(seconds || 0));
  if (safeSeconds < 60) {
    return `${safeSeconds.toFixed(0)} sec`;
  }
  const minutes = safeSeconds / 60;
  if (minutes < 60) {
    return `${minutes.toFixed(2)} min`;
  }
  const hours = minutes / 60;
  return `${hours.toFixed(2)} hr`;
}

function getClientMeta(req) {
  const forwarded = req.headers?.["x-forwarded-for"];
  const rawIp =
    (typeof forwarded === "string" && forwarded.split(",")[0].trim()) ||
    req.ip ||
    req.socket?.remoteAddress ||
    "unknown";
  const ipAddress = String(rawIp).replace(/^::ffff:/, "").slice(0, 128);
  const userAgent = String(req.headers?.["user-agent"] || "unknown").slice(0, 512);
  return { ipAddress, userAgent };
}

async function closeSession(
  session,
  reason = "MANUAL_LOGOUT",
  logoutTime = new Date(),
  transaction = undefined
) {
  if (!session || (!session.isActive && session.logout_time)) {
    return session;
  }

  const loginTime = new Date(session.login_time || logoutTime);
  const effectiveLogout =
    logoutTime < loginTime ? loginTime : new Date(logoutTime);
  const durationSeconds = Math.floor((effectiveLogout - loginTime) / 1000);

  await session.update(
    {
      logout_time: effectiveLogout,
      duration: formatDuration(durationSeconds),
      isActive: false,
      logout_reason: reason,
      close_requested_at: null,
    },
    transaction ? { transaction } : undefined
  );

  return session;
}

async function terminateActiveSessionsForUser(
  userId,
  reason = "NEW_LOGIN_TERMINATED",
  transaction = undefined
) {
  const now = new Date();
  const activeSessions = await UserSession.findAll({
    where: {
      user_id: userId,
      isActive: true,
      logout_time: null,
    },
    ...(transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {}),
  });

  for (const s of activeSessions) {
    await closeSession(s, reason, now, transaction);
  }

  return activeSessions.length;
}

/**
 * Cleans up any expired/abandoned sessions for this user first,
 * then returns only genuinely active sessions (used by Option B login prompt).
 */
async function findActiveSessionsForUser(userId, transaction = undefined) {
  const now = new Date();
  const closeCutoff = new Date(now.getTime() - CLOSE_GRACE_MS);

  const sessions = await UserSession.findAll({
    where: {
      user_id: userId,
      isActive: true,
      logout_time: null,
    },
    order: [["login_time", "DESC"]],
    ...(transaction ? { transaction, lock: transaction.LOCK.UPDATE } : {}),
  });

  const genuinelyActive = [];

  for (const s of sessions) {
    const isExpiredByIdle = s.expires_at && now > new Date(s.expires_at);
    const isClosedByBeacon =
      s.close_requested_at && new Date(s.close_requested_at) <= closeCutoff;

    if (isExpiredByIdle) {
      await closeSession(
        s,
        "IDLE_TIMEOUT",
        s.last_activity_at || s.expires_at || now,
        transaction
      );
      continue;
    }

    if (isClosedByBeacon) {
      await closeSession(
        s,
        "BROWSER_CLOSED",
        s.last_activity_at || s.close_requested_at || now,
        transaction
      );
      continue;
    }

    genuinelyActive.push(s);
  }

  return genuinelyActive;
}

async function reapExpiredSessions() {
  try {
    const now = new Date();
    const closeCutoff = new Date(now.getTime() - CLOSE_GRACE_MS);

    const staleSessions = await UserSession.findAll({
      where: {
        isActive: true,
        logout_time: null,
        [Op.or]: [
          { expires_at: { [Op.lt]: now } },
          {
            close_requested_at: {
              [Op.ne]: null,
              [Op.lte]: closeCutoff,
            },
          },
        ],
      },
    });

    for (const s of staleSessions) {
      const isClosedByBeacon =
        s.close_requested_at && new Date(s.close_requested_at) <= closeCutoff;
      const reason = isClosedByBeacon ? "BROWSER_CLOSED" : "IDLE_TIMEOUT";
      const endTime = s.last_activity_at || s.close_requested_at || s.expires_at || now;
      await closeSession(s, reason, endTime);
    }

    if (staleSessions.length > 0) {
      console.log(`[SessionReaper] Closed ${staleSessions.length} expired/abandoned session(s).`);
    }
  } catch (error) {
    console.error("[SessionReaper] Error:", error.message);
  }
}

function startSessionReaper() {
  if (reaperTimer) return reaperTimer;
  reaperTimer = setInterval(reapExpiredSessions, REAPER_INTERVAL_MS);
  if (typeof reaperTimer.unref === "function") {
    reaperTimer.unref();
  }
  console.log(
    `[SessionReaper] Started (idle=${IDLE_TIMEOUT_MIN}m, closeGrace=${CLOSE_GRACE_MS / 1000}s, interval=${REAPER_INTERVAL_MS / 1000}s)`
  );
  return reaperTimer;
}

module.exports = {
  IDLE_TIMEOUT_MIN,
  IDLE_TIMEOUT_MS,
  ACTIVITY_UPDATE_THROTTLE_MS,
  CLOSE_GRACE_MS,
  SESSION_JWT_EXPIRES_IN,
  formatDuration,
  getClientMeta,
  closeSession,
  terminateActiveSessionsForUser,
  findActiveSessionsForUser,
  reapExpiredSessions,
  startSessionReaper,
};
