const jwt = require("jsonwebtoken");
const config = require("../config/config.json");
const User = require("../models/users");
const UserRole = require("../models/userRoles");
const UserSession = require("../models/UserSession");
const { isPasswordExpired, isUserActive } = require("../utils/passwordPolicy");
const {
  IDLE_TIMEOUT_MS,
  ACTIVITY_UPDATE_THROTTLE_MS,
  closeSession,
} = require("../utils/sessionManager");

function checkAdminJwtToken(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) {
    return res.status(401).json({
      error: true,
      message: "Unauthorized User",
    });
  }
  jwt.verify(token, config.development.JWT_ADMIN_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).json({
        error: true,
        message: "Unauthorized User",
      });
    }
    req.user = decoded;
    next();
  });
}

function isPasswordChangePath(req) {
  const requestPath = (req.path || req.originalUrl || "").toLowerCase();
  return (
    requestPath === "/change-password" ||
    requestPath === "/change-expired-password" ||
    requestPath === "/user-logout" ||
    requestPath.startsWith("/password-expiry-info/")
  );
}

async function enforceUserAccessPolicy(req, res, next) {
  try {
    if (!req.user || !req.user.userId) {
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "Unauthorized User",
      });
    }

    const user = await User.findByPk(req.user.userId);

    if (!user) {
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "User not found",
      });
    }

    // Validate server-side session (single active session + inactivity expiry)
    if (req.user.sessionId) {
      const session = await UserSession.findByPk(req.user.sessionId);
      const reqPath = (req.path || req.originalUrl || "").toLowerCase();
      const isHeartbeat = reqPath.includes("/session-heartbeat");
      const isLogout = reqPath.includes("/user-logout");

      const sessionMismatch =
        !session ||
        Number(session.user_id) !== Number(req.user.userId) ||
        (session.token_jti &&
          req.user.jti &&
          String(session.token_jti) !== String(req.user.jti));

      if (sessionMismatch) {
        return res.status(401).json({
          success: false,
          code: "SESSION_TERMINATED",
          message: "Your session is no longer valid. Please log in again.",
        });
      }

      if (!session.isActive || session.logout_time) {
        const isExpiredReason =
          session.logout_reason === "IDLE_TIMEOUT" ||
          session.logout_reason === "BROWSER_CLOSED";
        return res.status(401).json({
          success: false,
          code: isExpiredReason ? "SESSION_EXPIRED" : "SESSION_TERMINATED",
          reason: session.logout_reason || "NEW_LOGIN_TERMINATED",
          message: isExpiredReason
            ? "Your session expired due to inactivity. Please log in again."
            : "Your session was terminated because your account logged in from another device.",
        });
      }

      const now = new Date();
      if (session.expires_at && now > new Date(session.expires_at)) {
        await closeSession(
          session,
          "IDLE_TIMEOUT",
          session.last_activity_at || session.expires_at || now
        );
        return res.status(401).json({
          success: false,
          code: "SESSION_EXPIRED",
          reason: "IDLE_TIMEOUT",
          message: "Your session expired due to inactivity. Please log in again.",
        });
      }

      req.sessionRecord = session;

      // Throttled sliding activity update (skip for heartbeat/logout so heartbeat controls idle state)
      if (!isHeartbeat && !isLogout) {
        const lastActivityMs = session.last_activity_at
          ? new Date(session.last_activity_at).getTime()
          : 0;
        if (
          now.getTime() - lastActivityMs >= ACTIVITY_UPDATE_THROTTLE_MS ||
          session.close_requested_at
        ) {
          await session.update({
            last_activity_at: now,
            expires_at: new Date(now.getTime() + IDLE_TIMEOUT_MS),
            close_requested_at: null,
          });
        }
      }
    }

    if (!isUserActive(user)) {
      return res.status(403).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "Account is disabled. Please contact the administrator.",
      });
    }

    const passwordExpired = user.must_change_password === true || isPasswordExpired(user.password_expires_at);

    if (passwordExpired && !isPasswordChangePath(req)) {
      return res.status(403).json({
        success: false,
        code: "PASSWORD_EXPIRED",
        message: "Password expired. Please change your password to continue.",
      });
    }

    if (passwordExpired && (req.path || req.originalUrl || "").toLowerCase().startsWith("/password-expiry-info/")) {
      const requestedUserId = Number(req.params?.id ?? req.path?.split("/").pop());
      if (requestedUserId && requestedUserId !== Number(req.user.userId)) {
        return res.status(403).json({
          success: false,
          code: "UNAUTHORIZED",
          message: "You can only access your own password expiry information.",
        });
      }
    }

    next();
  } catch (error) {
    console.error("Authentication policy error:", error);
    return res.status(500).json({
      success: false,
      code: "UNAUTHORIZED",
      message: "Authentication failed.",
    });
  }
}

function checkUserJwtToken(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) {
    return res.status(401).json({
      success: false,
      code: "UNAUTHORIZED",
      message: "Unauthorized User",
    });
  }

  jwt.verify(token, config.development.JWT_SECRET, async (err, decoded) => {
    if (err) {
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "Unauthorized User",
      });
    }

    req.user = decoded;
    return enforceUserAccessPolicy(req, res, next);
  });
}

function hasAccess(userRoles, department_id, processId, roleId) {
  return userRoles.some(
    (role) =>
      (role.role_id === 4 && // Grant access if role_id is 4 (full permissions)
        role.department_id === department_id &&
        role.process_id === processId) ||
      (role.department_id === department_id &&
        role.process_id === processId &&
        role.role_id === roleId)
  );
}

// function authorizeUserRole(processId, roleId) {
//   return async (req, res, next) => {
//     const userRoles = await UserRole.findAll({
//       where: {
//         user_id: req.user.userId,
//       },
//       attributes: { exclude: ["createdAt", "updatedAt"] },
//     });
//     if (!req.body.department_id) {
//       return res
//         .status(400)
//         .json({ error: true, message: "Please provide a department ID." });
//     }
//     if (hasAccess(userRoles, Number(req.body?.department_id), processId, roleId)) {
//       next(); // User has access, proceed to the next middleware or route handler
//     } else {
//       res
//         .status(403)
//         .json({ message: "Forbidden: You do not have required permissions." });
//     }
//   };
// }
function authorizeUserRole(processId, roleId) {
  return async (req, res, next) => {
    try {
      const userRoles = await UserRole.findAll({
        where: {
          user_id: req.user.userId,
        },
        attributes: { exclude: ["createdAt", "updatedAt"] },
      });

      if (!req.body.department_id) {
        return res.status(400).json({
          error: true,
          message: "Please provide a department ID.",
        });
      }

      const departmentId = Number(req.body.department_id);

      const isRevision =
        req.body.revision_of_form_id !== undefined &&
        req.body.revision_of_form_id !== null &&
        String(req.body.revision_of_form_id).trim() !== "";

      let hasPermission;

      if (isRevision) {
        // Child form: allow any assigned role for this process
        // in the selected department.
        hasPermission = userRoles.some(
          (role) =>
            Number(role.department_id) === departmentId &&
            Number(role.process_id) === Number(processId)
        );
      } else {
        // Normal form: preserve existing permission logic.
        hasPermission = hasAccess(
          userRoles,
          departmentId,
          processId,
          roleId
        );
      }

      if (hasPermission) {
        return next();
      }

      return res.status(403).json({
        message: "Forbidden: You do not have required permissions.",
      });
    } catch (error) {
      console.error("authorizeUserRole error:", error);

      return res.status(500).json({
        error: true,
        message: "Permission verification failed.",
      });
    }
  };
}

const getFileUrl = (file) => {
  if (file?.filename) {
    return `http://localhost:1000/profile_pics/${file?.filename}`;
  }
};

const getElogDocsUrl = (file) => {
  if (file && typeof file === "object" && !file.filename) {
    const firstValue = Object.values(file)[0];
    if (firstValue?.filename) {
      const url = `http://localhost:1000/elog_docs/${firstValue.filename}`;
      return url;
    }
  }

  if (file?.filename) {
    const url = `http://localhost:1000/elog_docs/${file.filename}`;
    return url;
  }

  return null;
};

module.exports.getFileUrl = getFileUrl;
module.exports.getElogDocsUrl = getElogDocsUrl;
module.exports.checkUserJwtToken = checkUserJwtToken;
module.exports.requireAuthentication = checkUserJwtToken;
module.exports.checkAdminJwtToken = checkAdminJwtToken;
module.exports.authorizeUserRole = authorizeUserRole;
