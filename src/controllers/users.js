const User = require("../models/users");
const UserRole = require("../models/userRoles");
const config = require("../config/config.json");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const Role = require("../models/roles");
const Process = require("../models/processes");
const Department = require("../models/departments");
const RoleGroup = require("../models/roleGroups");
const EffectiveRoleGroup = require("../models/effectiveRoleGroup");
const { sequelize } = require("../config/db");
const { getFileUrl } = require("../middlewares/authentication");
const { Op } = require("sequelize");
const UserSession = require("../models/UserSession");
const {
  IDLE_TIMEOUT_MS,
  SESSION_JWT_EXPIRES_IN,
  getClientMeta,
  closeSession,
  findActiveSessionsForUser,
  terminateActiveSessionsForUser,
} = require("../utils/sessionManager");
const UserPasswordHistory = require("../models/UserPasswordHistory");
const {
  validatePasswordPolicy,
  calculatePasswordExpiry,
  isPasswordExpired,
  isUserActive,
  MAX_LOGIN_ATTEMPTS,
  LOCKOUT_MINUTES,
  PASSWORD_EXPIRY_DAYS,
  PASSWORD_HISTORY_COUNT,
} = require("../utils/passwordPolicy");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer");
const crypto = require("crypto");

const loginFailureRateLimits = new Map();
const LOGIN_FAILURE_WINDOW_MS = LOCKOUT_MINUTES * 60 * 1000;

function getInvalidCredentialsResponse(attempts) {
  if (Number(attempts) >= MAX_LOGIN_ATTEMPTS) {
    return {
      code: "ACCOUNT_LOCKED",
      message:
        "Your account has been locked due to 5 failed attempts. Please contact the administrator.",
    };
  }

  return {
    code: "INVALID_CREDENTIALS",
    message: "Invalid User Name / Employee ID or password.",
  };
}

function getLoginFailureIdentifierHash(identifier) {
  return crypto
    .createHash("sha256")
    .update(identifier.trim().toLowerCase())
    .digest("hex");
}

function getLoginFailureKey(identifier, clientIp) {
  const identifierHash = getLoginFailureIdentifierHash(identifier);
  const clientHash = crypto.createHash("sha256").update(clientIp).digest("hex");
  return { key: `${clientHash}:${identifierHash}`, identifierHash };
}

function getLoginFailureCount(identifier, clientIp) {
  const { key, identifierHash } = getLoginFailureKey(identifier, clientIp);
  const now = Date.now();

  for (const [failureKey, failure] of loginFailureRateLimits) {
    if (failure.expiresAt <= now) loginFailureRateLimits.delete(failureKey);
  }

  const existing = loginFailureRateLimits.get(key);
  if (!existing || existing.expiresAt <= now) {
    loginFailureRateLimits.set(key, {
      count: 1,
      expiresAt: now + LOGIN_FAILURE_WINDOW_MS,
      identifierHash,
    });
    return 1;
  }

  existing.count = Math.min(existing.count + 1, MAX_LOGIN_ATTEMPTS);
  return existing.count;
}

function clearLoginFailureRateLimits(user) {
  const hashes = new Set(
    [user.userName, user.employeeID]
      .filter((identifier) => typeof identifier === "string")
      .map(getLoginFailureIdentifierHash)
  );
  for (const [key, failure] of loginFailureRateLimits) {
    if (hashes.has(failure.identifierHash)) loginFailureRateLimits.delete(key);
  }
}

function logLoginDebug(details) {
  if (
    process.env.NODE_ENV === "development" ||
    process.env.AUTH_DEBUG === "true"
  ) {
    console.log("[LOGIN AUTH]", details);
  }
}

//register user
exports.signup = async (req, res) => {
  const {
    password,
    email,
    name,
    rolesArray,
    age,
    gender,
    employeeID,
    userName,
  } = req.body;

  // Check if required fields are provided
  if (!password || !employeeID || !name || !rolesArray || !userName) {
    return res.status(400).json({
      error: true,
      message: "Please provide proper user details!",
    });
  }

  const passwordErrors = validatePasswordPolicy(password);

if (passwordErrors.length > 0) {
  return res.status(400).json({
    error: true,
    message: "Password must be at least 8 characters long , at least one uppercase letter , at least one number , at least one special character.",
    errors: passwordErrors,
  });
}

  // St
  // art a transaction
  const transaction = await sequelize.transaction();

  try {
    // Check if user already exists
    // if (email) {
    //   const existingUser = await User.findOne({
    //     where: {
    //       email,
    //       isActive: true,
    //     },
    //   });

    //   if (existingUser) {
    //     return res.status(400).json({
    //       error: true,
    //       message: "User already registered!",
    //     });
    //   }
    // }

    const normalizedEmployeeID = String(employeeID).trim();
    const normalizedUserName = String(userName).trim();

    if (!normalizedEmployeeID || !normalizedUserName) {
      await transaction.rollback();
      return res.status(400).json({
        error: true,
        message: "Please provide proper user details!",
      });
    }

    const identityMatches = await User.findAll({
      where: {
        [Op.or]: [
          { userName: normalizedUserName },
          { employeeID: normalizedUserName },
          { userName: normalizedEmployeeID },
          { employeeID: normalizedEmployeeID },
        ],
      },
      attributes: ["user_id"],
      transaction,
    });
    if (identityMatches.length > 0) {
      await transaction.rollback();
      return res.status(400).json({
        error: true,
        message: "User Name or Employee ID already used by another user!",
      });
    }

    const existingEmpID = await User.findOne({
      where: { employeeID: normalizedEmployeeID },
      transaction,
    });
    if (existingEmpID) {
      return res.status(400).json({
        error: true,
        message: "User already registered with this Employee Id!",
      });
    }
    // Check if user already exists
    const existingUserName = await User.findOne({
      where: { userName: normalizedUserName },
      transaction,
    });

    if (existingUserName) {
      return res.status(400).json({
        error: true,
        message: "User already registered with this User Name",
      });
    }

    // Hash the password
    const salt = await bcrypt.genSalt(10);
    const hashpass = await bcrypt.hash(password, salt);

    // Create the user
    const newUser = await User.create(
      {
        name: name,
        email: email,
        employeeID: normalizedEmployeeID,
        userName: normalizedUserName,
        password: hashpass,
        age: age,
        gender: gender,
        profile_pic: getFileUrl(req?.file),

        // Password policy
        must_change_password: true,
        password_changed_at: null,
        password_expires_at: null,
      },
      { transaction },
    );

    // Process roles array
    for (const role of rolesArray) {
      const singleRole = role.label.split("-");
      const roleId = await Role.findOne({ where: { role: singleRole[2] } });
      const roleGroup = await RoleGroup.findOne({
        where: { roleGroup: role.label },
      });
      const processId = await Process.findOne({
        where: { process: singleRole[1] },
      });
      const departmentId = await Department.findOne({
        where: { departmentName: singleRole[0] },
      });

      await UserRole.create(
        {
          user_id: newUser.user_id,
          department_id: departmentId.department_id,
          process_id: processId.process_id,
          role_id: roleId.role_id,
          roleGroup_id: roleGroup.roleGroup_id,
        },
        { transaction },
      );
    }

    // Commit the transaction
    await transaction.commit();

    return res.status(200).json({
      error: false,
      message: "User Registered",
    });
  } catch (error) {
    // Rollback the transaction in case of error
    await transaction.rollback();

    return res.status(500).json({
      error: true,
      message: `Error during registration: ${error.message}`,
    });
  }
};

//Update user
exports.editUser = async (req, res) => {
  // Check if request body is empty
  const { email, name, rolesArray, age, gender, employeeID, userName } =
    req.body;

  // Check if required fields are provided
  if (!employeeID || !name || !rolesArray || !userName) {
    return res.status(400).json({
      error: true,
      message: "Please provide proper user details!",
    });
  }

  // Start a transaction
  const transaction = await sequelize.transaction();

  try {
    // if (email) {
    //   const existingUser = await User.findOne({
    //     where: {
    //       email,
    //       isActive: true
    //     },
    //   });

    //   if (existingUser) {
    //     return res.status(400).json({
    //       error: true,
    //       message: "User already registered!"
    //     });
    //   }
    // }

    const normalizedEmployeeID = String(employeeID).trim();
    const normalizedUserName = String(userName).trim();
    if (!normalizedEmployeeID || !normalizedUserName) {
      await transaction.rollback();
      return res.status(400).json({
        error: true,
        message: "Please provide proper user details!",
      });
    }

    const existingEmpID = await User.findOne({
      where: {
        employeeID: normalizedEmployeeID,
        user_id: { [Op.ne]: req.params.id },
      },
      transaction,
    });

    if (existingEmpID) {
      return res.status(400).json({
        error: true,
        message: "Employee ID already used by another user!",
      });
    }

    const existingUserName = await User.findOne({
      where: {
        userName: normalizedUserName,
        user_id: { [Op.ne]: req.params.id },
      },
      transaction,
    });

    if (existingUserName) {
      return res.status(400).json({
        error: true,
        message: "Username already used by another user!",
      });
    }

    const crossFieldMatches = await User.findAll({
      where: {
        [Op.or]: [
          { userName: normalizedEmployeeID },
          { employeeID: normalizedUserName },
        ],
        user_id: { [Op.ne]: req.params.id },
      },
      attributes: ["user_id"],
      transaction,
    });
    if (crossFieldMatches.length > 0) {
      await transaction.rollback();
      return res.status(400).json({
        error: true,
        message: "User Name or Employee ID already used by another user!",
      });
    }

    // Update user details
    const userdetails = {
      name: name,
      email: email,
      employeeID: normalizedEmployeeID,
      userName: normalizedUserName,
      age: age,
      gender: gender,
      profile_pic: getFileUrl(req?.file),
    };

    await User.update(userdetails, {
      where: { user_id: req.params.id },
      transaction,
    });

    // Delete existing UserRole entries
    await UserRole.destroy({
      where: { user_id: req.params.id },
      transaction,
    });

    // Process roles array
    // const rolesArray = req.body.rolesArray;
    for (const role of rolesArray) {
      const singleRole = role.label.split("-");
      const roleId = await Role.findOne({
        where: { role: singleRole[2] },
        transaction,
      });
      const processId = await Process.findOne({
        where: { process: singleRole[1] },
        transaction,
      });
      const departmentId = await Department.findOne({
        where: { departmentName: singleRole[0] },
        transaction,
      });
      const roleGroup = await RoleGroup.findOne({
        where: { roleGroup: role.label },
        transaction,
      });

      await UserRole.create(
        {
          user_id: req.params.id,
          department_id: departmentId.department_id,
          process_id: processId.process_id,
          role_id: roleId.role_id,
          roleGroup_id: roleGroup.roleGroup_id,
        },
        { transaction },
      );
    }

    // Commit the transaction
    await transaction.commit();

    return res.status(200).json({
      error: false,
      message: "User Details Updated",
    });
  } catch (error) {
    // Rollback the transaction in case of error
    await transaction.rollback();

    return res.status(500).json({
      error: true,
      message: `Error during update: ${error.message}`,
    });
  }
};

// delete user
exports.deleteUser = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const user = await User.findOne(
      { where: { user_id: req.params.id } },
      { transaction },
    );
    if (!user) {
      return res.status(404).json({
        error: true,
        message: "User not found",
      });
    }

    await User.update(
      { isActive: "0" },
      {
        where: {
          user_id: req.params.id,
        },
      },
    );

    await transaction.commit();
    res.json({
      error: false,
      message: "User deleted successfully",
    });
  } catch (err) {
    await transaction.rollback();
    res.status(500).json({
      error: true,
      message: err.message,
    });
  }
};

// change user status
exports.changeUserStatus = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const { isActive } = req.body;

    if (isActive === undefined) {
      await transaction.rollback();
      return res.status(400).json({
        error: true,
        message: "isActive status is required",
      });
    }

    const user = await User.findOne({
      where: { user_id: req.params.id },
      transaction,
    });

    if (!user) {
      await transaction.rollback();
      return res.status(404).json({
        error: true,
        message: "User not found",
      });
    }

    const isActiveStr = (isActive === "1" || isActive === 1 || isActive === true || isActive === "true") ? "1" : "0";

    const updatePayload = {
      isActive: isActiveStr,
    };

    if (isActiveStr === "1") {
      updatePayload.failed_login_attempts = 0;
      updatePayload.locked_until = null;
      clearLoginFailureRateLimits(user);
    }

    await User.update(
      updatePayload,
      {
        where: {
          user_id: req.params.id,
        },
        transaction,
      }
    );

    await transaction.commit();
    res.json({
      error: false,
      message: `User status updated successfully`,
    });
  } catch (err) {
    await transaction.rollback();
    res.status(500).json({
      error: true,
      message: err.message,
    });
  }
};

//get all users
exports.getAllUsers = async (req, res) => {
  try {
    const { search, field } = req.query;
    let whereClause = {};

    if (search) {
      const searchVal = `%${search}%`;
      if (field === "all" || !field) {
        whereClause = {
          [Op.or]: [
            { name: { [Op.like]: searchVal } },
            { userName: { [Op.like]: searchVal } },
            { email: { [Op.like]: searchVal } },
          ],
        };
      } else {
        whereClause = {
          [field]: { [Op.like]: searchVal },
        };
      }
    }

    const users = await User.findAll({
      where: whereClause,
      attributes: { exclude: ["password"] },
    });

    if (!users || users.length === 0) {
      return res.status(404).json({
        error: true,
        message: "No active users found",
        data: [],
      });
    }

    return res.status(200).json({
      error: false,
      message: "Users fetched successfully",
      data: users,
    });
  } catch (error) {
    console.error("Get Users Error:", error);

    return res.status(500).json({
      error: true,
      message: "Failed to fetch users",
      errorDetails: error.message,
    });
  }
};

// get a single user
exports.getAUser = async (req, res) => {
  try {
    const user = await User.findOne({
      where: { user_id: req.params.id, isActive: true },
      include: [
        {
          model: UserRole,
          include: [
            {
              model: RoleGroup,
              attributes: ["roleGroup", "roleGroup_id"], // Select roleGroup and roleGroup_id attributes
            },
          ],
        },
      ],
    });

    if (!user) {
      return res.status(404).json({ error: "User not found" });
    }

    const formattedUser = {
      user_id: user.user_id,
      name: user.name,
      email: user.email,
      userName: user.userName,
      employeeID: user.employeeID,
      age: user.age,
      gender: user.gender,
      profile_pic: user.profile_pic,
      roles: user.UserRoles.map((userRole) => ({
        label: userRole.RoleGroup.roleGroup,
        value: userRole.RoleGroup.roleGroup_id,
      })),
    };

    res.status(200).json(formattedUser);
  } catch (error) {
    console.error("Error fetching user with role groups:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
};

exports.getUserPermissions = async (req, res) => {
  UserRole.findAll({
    where: {
      user_id: req.params.id,
    },
    include: [
      {
        model: RoleGroup,
      },
    ],
  })
    .then((result) => {
      res.json({
        error: false,
        message: result,
      });
    })
    .catch((error) => {
      console.log(error);

      res.status(400).json({
        error: true,
        message: error,
      });
    });
};

exports.getUserRoles = async (req, res) => {
  UserRole.findAll({
    where: {
      user_id: req.params.id,
    },
    attributes: { exclude: ["createdAt", "updatedAt"] },
  })
    .then((result) => {
      res.json({
        error: false,
        message: result,
      });
    })
    .catch((error) => {
      res.status(400).json({
        error: true,
        message: error.message,
      });
    });
};

exports.getAllRoleGroups = async (req, res) => {
  try {
    const { page, limit, search } = req.query;
    let options = {};

    if (search) {
      options.where = {
        roleGroup: {
          [Op.like]: `%${search}%`,
        },
      };
    }

    if (page && limit) {
      const limitVal = parseInt(limit, 10);
      const offsetVal = (parseInt(page, 10) - 1) * limitVal;
      options.limit = limitVal;
      options.offset = offsetVal;
    }

    // Maintain a stable alphabetical order
    // options.order = [["roleGroup", "ASC"]];

    const result = await RoleGroup.findAll(options);
    res.status(200).json({
      error: false,
      response: result,
    });
  } catch (e) {
    res.status(400).json({
      error: true,
      response: e.message,
    });
  }
};

// user login
exports.Userlogin = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const { loginInput, password, force_terminate_previous = false } = req.body;

    if (typeof loginInput !== "string" || !loginInput.trim()) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        code: "INVALID_INPUT",
        message: "Please enter User Name or Employee ID.",
      });
    }

    if (typeof password !== "string" || password.length === 0) {
      await transaction.rollback();
      return res.status(400).json({
        success: false,
        code: "INVALID_INPUT",
        message: "Please provide employee id or username and password.",
      });
    }

    const normalizedLoginInput = String(loginInput).trim();
    const clientIp =
      req.ip || req.socket?.remoteAddress || "unknown-client";
    const loginFailureKey = getLoginFailureKey(
      normalizedLoginInput,
      clientIp
    );
    const loginFailureState = loginFailureRateLimits.get(loginFailureKey.key);
    if (
      loginFailureState &&
      loginFailureState.expiresAt > Date.now() &&
      loginFailureState.count >= MAX_LOGIN_ATTEMPTS
    ) {
      await transaction.rollback();
      logLoginDebug({
        lookupResult: "rate-limited",
        identifierType: "unresolved",
        passwordVerified: false,
        previousFailedAttempts: loginFailureState.count,
        updatedFailedAttempts: loginFailureState.count,
        remainingAttempts: 0,
        accountLocked: false,
      });
      const lockedResponse = getInvalidCredentialsResponse(
        loginFailureState.count
      );
      return res.status(401).json({
        success: false,
        code: lockedResponse.code,
        message: lockedResponse.message,
        failed_login_attempts: loginFailureState.count,
        max_login_attempts: MAX_LOGIN_ATTEMPTS,
        remaining_login_attempts: 0,
        remainingAttempts: 0,
      });
    }

    const matchedUsers = await User.findAll({
      where: {
        [Op.or]: [
          { userName: normalizedLoginInput },
          { employeeID: normalizedLoginInput },
        ],
      },
      transaction,
      lock: transaction.LOCK.UPDATE,
      raw: true,
    });

    if (matchedUsers.length > 1) {
      const attempts = getLoginFailureCount(
        normalizedLoginInput,
        clientIp
      );
      await transaction.rollback();
      logLoginDebug({
        lookupResult: "ambiguous",
        identifierType: "ambiguous",
        passwordVerified: false,
        previousFailedAttempts: attempts - 1,
        updatedFailedAttempts: attempts,
        remainingAttempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
        accountLocked: attempts >= MAX_LOGIN_ATTEMPTS,
      });
      const lockedResponse = getInvalidCredentialsResponse(attempts);
      return res.status(401).json({
        success: false,
        code: lockedResponse.code,
        message: lockedResponse.message,
        failed_login_attempts: attempts,
        max_login_attempts: MAX_LOGIN_ATTEMPTS,
        remaining_login_attempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
        remainingAttempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
      });
    }

    const user = matchedUsers[0] || null;

    if (!user) {
      const attempts = getLoginFailureCount(
        normalizedLoginInput,
        clientIp
      );
      await transaction.rollback();
      logLoginDebug({
        lookupResult: "not-found",
        identifierType: "unknown",
        passwordVerified: false,
        previousFailedAttempts: attempts - 1,
        updatedFailedAttempts: attempts,
        remainingAttempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
        accountLocked: attempts >= MAX_LOGIN_ATTEMPTS,
      });
      const lockedResponse = getInvalidCredentialsResponse(attempts);
      return res.status(401).json({
        success: false,
        code: lockedResponse.code,
        message: lockedResponse.message,
        failed_login_attempts: attempts,
        max_login_attempts: MAX_LOGIN_ATTEMPTS,
        remaining_login_attempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
        remainingAttempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
      });
    }

    if (!isUserActive(user)) {
      const attempts = getLoginFailureCount(normalizedLoginInput, clientIp);
      await transaction.rollback();
      logLoginDebug({
        lookupResult: "found-inactive",
        identifierType:
          user.userName === normalizedLoginInput ? "userName" : "employeeID",
        passwordVerified: false,
        previousFailedAttempts: Number(user.failed_login_attempts || 0),
        updatedFailedAttempts: Number(user.failed_login_attempts || 0),
        remainingAttempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
        accountLocked: false,
      });
      return res.status(401).json({
        success: false,
        code: "ACCOUNT_DISABLED",
        message: "Account is inactive. Please contact the administrator.",
        failed_login_attempts: attempts,
        max_login_attempts: MAX_LOGIN_ATTEMPTS,
        remaining_login_attempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
        remainingAttempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
      });
    }

    const previousAttempts = Number(user.failed_login_attempts || 0);
    const lockedUntil = user.locked_until ? new Date(user.locked_until) : null;
    if (
      (lockedUntil && lockedUntil > new Date()) ||
      (!lockedUntil && previousAttempts >= MAX_LOGIN_ATTEMPTS)
    ) {
      const attempts = getLoginFailureCount(normalizedLoginInput, clientIp);
      if (!lockedUntil) {
        await User.update(
          {
            locked_until: new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000),
            ...(previousAttempts >= MAX_LOGIN_ATTEMPTS ? { isActive: "0" } : {}),
          },
          { where: { user_id: user.user_id }, transaction }
        );
        await transaction.commit();
      } else {
        await transaction.rollback();
      }
      logLoginDebug({
        lookupResult: "found-locked",
        identifierType:
          user.userName === normalizedLoginInput ? "userName" : "employeeID",
        passwordVerified: false,
        previousFailedAttempts: previousAttempts,
        updatedFailedAttempts: previousAttempts,
        remainingAttempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
        accountLocked: true,
      });
      const lockedResponse = getInvalidCredentialsResponse(attempts);
      return res.status(401).json({
        success: false,
        code:
          previousAttempts >= MAX_LOGIN_ATTEMPTS
            ? "ACCOUNT_LOCKED"
            : lockedResponse.code,
        message:
          previousAttempts >= MAX_LOGIN_ATTEMPTS
            ? "Your account has been locked due to 5 failed attempts. Please contact the administrator."
            : lockedResponse.message,
        failed_login_attempts: attempts,
        max_login_attempts: MAX_LOGIN_ATTEMPTS,
        remaining_login_attempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
        remainingAttempts: Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0),
      });
    }

    if (lockedUntil && lockedUntil <= new Date()) {
      await User.update(
        { failed_login_attempts: 0, locked_until: null },
        { where: { user_id: user.user_id }, transaction }
      );
      user.failed_login_attempts = 0;
      user.locked_until = null;
    }

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      await User.increment("failed_login_attempts", {
        by: 1,
        where: { user_id: user.user_id },
        transaction,
      });

      const updatedUser = await User.findOne({
        where: { user_id: user.user_id },
        transaction,
        lock: transaction.LOCK.UPDATE,
        raw: true,
      });

      const attempts = Number(updatedUser.failed_login_attempts || 0);
      const remainingAttempts = Math.max(MAX_LOGIN_ATTEMPTS - attempts, 0);
      const publicAttempts = getLoginFailureCount(
        normalizedLoginInput,
        clientIp
      );
      const publicRemainingAttempts = Math.max(
        MAX_LOGIN_ATTEMPTS - publicAttempts,
        0
      );
      const accountLocked = attempts >= MAX_LOGIN_ATTEMPTS;

      if (accountLocked) {
        await User.update(
          {
            failed_login_attempts: attempts,
            locked_until: new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000),
            isActive: "0",
          },
          {
            where: { user_id: user.user_id },
            transaction,
          }
        );
      }

      await transaction.commit();
      logLoginDebug({
        lookupResult: "found",
        identifierType:
          user.userName === normalizedLoginInput ? "userName" : "employeeID",
        passwordVerified: false,
        previousFailedAttempts: previousAttempts,
        updatedFailedAttempts: attempts,
        remainingAttempts,
        accountLocked,
      });

      const lockedResponse = getInvalidCredentialsResponse(
        accountLocked ? MAX_LOGIN_ATTEMPTS : publicAttempts
      );
      return res.status(401).json({
        success: false,
        code: lockedResponse.code,
        message: lockedResponse.message,
        failed_login_attempts: publicAttempts,
        max_login_attempts: MAX_LOGIN_ATTEMPTS,
        remaining_login_attempts: publicRemainingAttempts,
        remainingAttempts: publicRemainingAttempts,
      });
    }

    const passwordExpired = user.must_change_password === true || isPasswordExpired(user.password_expires_at);

    if (passwordExpired) {
      const passwordChangeToken = jwt.sign(
        {
          userId: user.user_id,
          purpose: "password_change",
          passwordExpired: true,
        },
        config.development.JWT_SECRET,
        { expiresIn: "10m" },
      );

      await User.update(
        {
          failed_login_attempts: 0,
          locked_until: null,
        },
        {
          where: { user_id: user.user_id },
          transaction,
        }
      );
      clearLoginFailureRateLimits(user);
      logLoginDebug({
        lookupResult: "found",
        identifierType:
          String(user.userName || "").toLowerCase() ===
          normalizedLoginInput.toLowerCase()
            ? "userName"
            : "employeeID",
        passwordVerified: true,
        previousFailedAttempts: Number(user.failed_login_attempts || 0),
        updatedFailedAttempts: 0,
        remainingAttempts: MAX_LOGIN_ATTEMPTS,
        accountLocked: false,
        counterReset: true,
      });

      const { ipAddress, userAgent } = getClientMeta(req);
      const activeSessions = await findActiveSessionsForUser(user.user_id, transaction);
      if (activeSessions.length > 0 && !force_terminate_previous) {
        await transaction.commit();
        return res.status(409).json({
          success: false,
          code: "ACTIVE_SESSION_EXISTS",
          message:
            "Already logged in on another device. Terminate previous session and continue?",
          active_sessions: activeSessions.map((s) => ({
            session_id: s.id,
            ip_address: s.ip_address || "Unknown IP",
            user_agent: s.user_agent || "Unknown device",
            login_time: s.login_time,
            last_activity_at: s.last_activity_at || s.login_time,
          })),
        });
      }

      if (activeSessions.length > 0 && force_terminate_previous) {
        await terminateActiveSessionsForUser(
          user.user_id,
          "NEW_LOGIN_TERMINATED",
          transaction
        );
      }

      const now = new Date();
      const expiresAt = new Date(now.getTime() + IDLE_TIMEOUT_MS);
      const tokenJti = crypto.randomUUID();
      const session = await UserSession.create(
        {
          user_id: user.user_id,
          login_time: now,
          last_activity_at: now,
          expires_at: expiresAt,
          ip_address: ipAddress,
          user_agent: userAgent,
          token_jti: tokenJti,
          isActive: true,
        },
        { transaction }
      );

      const token = jwt.sign(
        { userId: user.user_id, sessionId: session.id, jti: tokenJti },
        config.development.JWT_SECRET,
        { expiresIn: SESSION_JWT_EXPIRES_IN },
      );

      await transaction.commit();

      return res.status(200).json({
        success: true,
        code: "PASSWORD_EXPIRED",
        message: "Password expired. Please change your password to continue.",
        token,
        password_change_token: passwordChangeToken,
        user: {
          user_id: user.user_id,
          userName: user.userName,
          email: user.email,
          must_change_password: true,
          password_expired: true,
        },
        session_id: session.id,
        session_expires_at: expiresAt,
        idle_timeout_ms: IDLE_TIMEOUT_MS,
      });
    }

    await User.update(
      {
        failed_login_attempts: 0,
        locked_until: null,
      },
      {
        where: { user_id: user.user_id },
        transaction,
      }
    );
    clearLoginFailureRateLimits(user);
    logLoginDebug({
      lookupResult: "found",
      identifierType:
        String(user.userName || "").toLowerCase() ===
        normalizedLoginInput.toLowerCase()
          ? "userName"
          : "employeeID",
      passwordVerified: true,
      previousFailedAttempts: Number(user.failed_login_attempts || 0),
      updatedFailedAttempts: 0,
      remainingAttempts: MAX_LOGIN_ATTEMPTS,
      accountLocked: false,
      counterReset: true,
    });

    const { ipAddress, userAgent } = getClientMeta(req);
    const activeSessions = await findActiveSessionsForUser(user.user_id, transaction);
    if (activeSessions.length > 0 && !force_terminate_previous) {
      await transaction.commit();
      return res.status(409).json({
        success: false,
        code: "ACTIVE_SESSION_EXISTS",
        message:
          "Already logged in on another device. Terminate previous session and continue?",
        active_sessions: activeSessions.map((s) => ({
          session_id: s.id,
          ip_address: s.ip_address || "Unknown IP",
          user_agent: s.user_agent || "Unknown device",
          login_time: s.login_time,
          last_activity_at: s.last_activity_at || s.login_time,
        })),
      });
    }

    if (activeSessions.length > 0 && force_terminate_previous) {
      await terminateActiveSessionsForUser(
        user.user_id,
        "NEW_LOGIN_TERMINATED",
        transaction
      );
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + IDLE_TIMEOUT_MS);
    const tokenJti = crypto.randomUUID();
    const session = await UserSession.create(
      {
        user_id: user.user_id,
        login_time: now,
        last_activity_at: now,
        expires_at: expiresAt,
        ip_address: ipAddress,
        user_agent: userAgent,
        token_jti: tokenJti,
        isActive: true,
      },
      { transaction }
    );

    const token = jwt.sign(
      { userId: user.user_id, sessionId: session.id, jti: tokenJti },
      config.development.JWT_SECRET,
      { expiresIn: SESSION_JWT_EXPIRES_IN },
    );

    const { password: _password, ...userWithoutPassword } = user;

    await transaction.commit();

    return res.status(200).json({
      success: true,
      code: "SUCCESS",
      message: "Login successful",
      token,
      user: userWithoutPassword,
      session_id: session.id,
      session_expires_at: expiresAt,
      idle_timeout_ms: IDLE_TIMEOUT_MS,
    });
  } catch (error) {
    await transaction.rollback();
    console.error("Login Error:", error);

    return res.status(500).json({
      success: false,
      code: "SERVER_ERROR",
      message: "Internal server error",
    });
  }
};

exports.Userlogout = async (req, res) => {
  try {
    const sessionId = req.body?.session_id || req.user?.sessionId;
    const session = sessionId ? await UserSession.findByPk(sessionId) : null;

    if (!session || session.logout_time) {
      return res.status(200).json({ message: "Session already closed" });
    }

    if (
      req.user?.userId &&
      Number(session.user_id) !== Number(req.user.userId)
    ) {
      return res.status(403).json({ message: "Unauthorized session logout" });
    }

    const logoutTime = new Date();
    const loginTime = new Date(session.login_time);
    const duration = Math.max(0, Math.floor((logoutTime - loginTime) / 1000));
    await closeSession(session, "MANUAL_LOGOUT", logoutTime);

    res.json({
      message: "Logout successful",
      total_duration_seconds: duration,
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

exports.sessionHeartbeat = async (req, res) => {
  try {
    const session =
      req.sessionRecord ||
      (req.user?.sessionId
        ? await UserSession.findByPk(req.user.sessionId)
        : null);

    if (!session || !session.isActive || session.logout_time) {
      return res.status(401).json({
        success: false,
        code: "SESSION_TERMINATED",
        message: "Your session is no longer active.",
      });
    }

    const now = new Date();
    const isActive = req.body?.isActive === true;

    if (isActive) {
      const nextExpiresAt = new Date(now.getTime() + IDLE_TIMEOUT_MS);
      await session.update({
        last_activity_at: now,
        expires_at: nextExpiresAt,
        close_requested_at: null,
      });
      return res.status(200).json({
        success: true,
        expires_at: nextExpiresAt,
        idle_timeout_ms: IDLE_TIMEOUT_MS,
      });
    }

    // Passive heartbeat: cancel any F5 close grace marker, do NOT extend idle timeout
    if (session.close_requested_at) {
      await session.update({ close_requested_at: null });
    }

    return res.status(200).json({
      success: true,
      expires_at: session.expires_at,
      idle_timeout_ms: IDLE_TIMEOUT_MS,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: "Heartbeat failed",
    });
  }
};

exports.sessionBeaconClose = async (req, res) => {
  try {
    const { token, session_id } = req.body || {};
    if (!token) {
      return res.status(204).end();
    }

    let decoded;
    try {
      decoded = jwt.verify(token, config.development.JWT_SECRET);
    } catch {
      return res.status(204).end();
    }

    const targetSessionId = decoded?.sessionId || session_id;
    if (!targetSessionId) {
      return res.status(204).end();
    }

    const session = await UserSession.findByPk(targetSessionId);
    if (
      session &&
      session.isActive &&
      !session.logout_time &&
      Number(session.user_id) === Number(decoded.userId) &&
      (!session.token_jti ||
        !decoded.jti ||
        String(session.token_jti) === String(decoded.jti))
    ) {
      await session.update({ close_requested_at: new Date() });
      console.log(`[SessionBeacon] Close requested for session ${session.id} (user ${session.user_id})`);
    }

    return res.status(204).end();
  } catch {
    return res.status(204).end();
  }
};

exports.getLoginActivity = async (req, res) => {
  try {
    let {
      page = 1,
      limit = 10,
      search = "",
      login_from,
      login_to,
      logout_date,
      status,
    } = req.query;

    page = parseInt(page);
    limit = parseInt(limit);

    const offset = (page - 1) * limit;

    /* -------------------------SEARCH CONDITION FOR USER TABLE--------------------------*/
    const userSearchCondition = search
      ? {
          [Op.or]: [
            { name: { [Op.like]: `%${search}%` } },
            { employeeID: { [Op.like]: `%${search}%` } },
          ],
        }
      : {};

    /* -------------------------USER SESSION SEARCH--------------------------*/
    const sessionWhere = {};

    // Filter by login date
    if (login_from && login_to) {
      sessionWhere.login_time = {
        [Op.between]: [new Date(login_from), new Date(login_to)],
      };
    } else if (login_from) {
      sessionWhere.login_time = {
        [Op.gte]: new Date(login_from),
      };
    } else if (login_to) {
      sessionWhere.login_time = {
        [Op.lte]: new Date(login_to),
      };
    }

    // Filter by status
    if (status === "active") {
      sessionWhere.logout_time = null;
    }

    if (status === "inactive") {
      sessionWhere.logout_time = {
        [Op.ne]: null,
      };
    }
    const { count, rows } = await UserSession.findAndCountAll({
      where: sessionWhere,
      include: [
        {
          model: User,
          as: "user",
          attributes: ["user_id", "name", "email", "employeeID"],
          where: userSearchCondition,
        },
      ],
      order: [["login_time", "DESC"]],
      limit,
      offset,
    });

    res.json({
      total_records: count,
      current_page: page,
      total_pages: Math.ceil(count / limit),
      per_page: limit,
      data: rows,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message });
  }
};

exports.Adminlogin = async (req, res) => {
  const identifierValue =
    req.body.loginInput ?? req.body.userName ?? req.body.employeeID;
  const identifier =
    typeof identifierValue === "string" ? identifierValue.trim() : "";
  const { password } = req.body;

  if (!identifier) {
    return res.status(400).json({
      error: true,
      message: "Please enter User Name or Employee ID.",
    });
  }
  if (typeof password !== "string" || password.length === 0) {
    return res.status(400).json({
      error: true,
      message: "Please provide employee id or username and password.",
    });
  }

  const matches = await User.findAll({
    where: {
      [Op.or]: [
        { userName: identifier },
        { employeeID: identifier },
      ],
    },
  });
  if (matches.length !== 1) {
    return res.status(401).json({
      error: true,
      message: "Invalid User Name / Employee ID or password.",
    });
  }

  const admin = matches[0];
  if (!isUserActive(admin) || admin.userName !== "admin") {
    return res.status(401).json({
      error: true,
      message: "Invalid User Name / Employee ID or password.",
    });
  }

  const passwordValid = await bcrypt.compare(password, admin.password);
  if (!passwordValid) {
    return res.status(401).json({
      error: true,
      message: "Invalid User Name / Employee ID or password.",
    });
  }

  const token = jwt.sign(
    { userId: admin.user_id, user: "Admin" },
    config.development.JWT_ADMIN_SECRET,
    { expiresIn: "24h" },
  );
  return res.status(200).json({ error: false, token });
};

exports.resetPassword = async (req, res) => {
  let { user_id, new_password, confirm_new_password } =
    req.body;
  const passwordErrors = validatePasswordPolicy(new_password);

if (passwordErrors.length > 0) {
  return res.status(400).json({
    error: true,
    message: "Password must be at least 8 characters long , at least one uppercase letter , at least one number , at least one special character."
  });
}
  // Validate input data
  if (!user_id  || !new_password || !confirm_new_password) {
    return res.status(400).json({ message: "All fields are required" });
  }

  if (new_password !== confirm_new_password) {
    return res
      .status(400)
      .json({ message: "New password and confirm new password do not match" });
  }

  try {
    // Find the user by ID
    const user = await User.findOne({
      where: { user_id: user_id, isActive: true },
    });

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    // Verify the current password
    // const isMatch = await bcrypt.compare(current_password, user.password);
    // if (!isMatch) {
    //   return res.status(400).json({ message: "Current password is incorrect" });
    // }

    // Hash the new password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(new_password, salt);

    
    const now = new Date();

    // Update the user's password
    await User.update(
      { password: hashedPassword,

        // Force user to change admin-reset password
        must_change_password: true,
        password_changed_at: now,
        password_expires_at: calculatePasswordExpiry(now),

        failed_login_attempts: 0,
        locked_until: null,
       },
      { where: { user_id: user_id } },
    );

    return res.status(200).json({ message: "Password updated successfully" });
  } catch (error) {
    console.error("Error resetting password:", error);
    return res.status(500).json({ message: "Server error" });
  }
};
exports.getAllEffectiveRoleGroups = async (req, res) => {
  await EffectiveRoleGroup.findAll()
    .then((result) => {
      res.status(200).json({
        error: false,
        response: result,
      });
    })
    .catch((e) => {
      res.status(500).json({
        error: true,
        response: e.message,
      });
    });
};

exports.changePassword = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const userId = req.user.userId;

    const {
      current_password,
      new_password,
      confirm_new_password,
    } = req.body;

    if (
      !current_password ||
      !new_password ||
      !confirm_new_password
    ) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message: "All password fields are required.",
      });
    }

    if (new_password !== confirm_new_password) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message:
          "New password and confirm password do not match.",
      });
    }

    const passwordErrors =
      validatePasswordPolicy(new_password);

    if (passwordErrors.length > 0) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message: "Password does not meet the required policy.",
        errors: passwordErrors,
      });
    }

    const user = await User.findOne({
      where: {
        user_id: userId,
        isActive: true,
      },
      transaction,
    });

    if (!user) {
      await transaction.rollback();

      return res.status(404).json({
        error: true,
        message: "User not found or inactive.",
      });
    }

    const currentPasswordMatch = await bcrypt.compare(
      current_password,
      user.password
    );

    if (!currentPasswordMatch) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message: "Current password is incorrect.",
      });
    }

    const samePassword = await bcrypt.compare(
      new_password,
      user.password
    );

    if (samePassword) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message:
          "New password must be different from the current password.",
      });
    }

    const passwordHistory =
      await UserPasswordHistory.findAll({
        where: {
          user_id: userId,
        },
        order: [["created_at", "DESC"]],
        limit: PASSWORD_HISTORY_COUNT,
        transaction,
      });

    for (const history of passwordHistory) {
      const reused = await bcrypt.compare(
        new_password,
        history.password_hash
      );

      if (reused) {
        await transaction.rollback();

        return res.status(400).json({
          error: true,
          message:
            `You cannot reuse any of your last ${PASSWORD_HISTORY_COUNT} passwords.`,
        });
      }
    }

    const salt = await bcrypt.genSalt(10);

    const hashedPassword = await bcrypt.hash(
      new_password,
      salt
    );

    const now = new Date();

    const passwordExpiresAt =
      calculatePasswordExpiry(now);

      

    await UserPasswordHistory.create(
      {
        user_id: userId,
        password_hash: user.password,
        created_at: now,
      },
      { transaction }
    );

    await User.update(
      {
        password: hashedPassword,
        password_changed_at: now,
        password_expires_at: passwordExpiresAt,
        must_change_password: false,
        failed_login_attempts: 0,
        locked_until: null,
      },
      {
        where: {
          user_id: userId,
        },
        transaction,
      }
    );

    await transaction.commit();

    return res.status(200).json({
      error: false,
      message:
        `Password changed successfully. Now redirecting to login page.`,
      password_expires_at: passwordExpiresAt,
      force_logout: true,
    });
  } catch (error) {
    await transaction.rollback();

    console.error(
      "Change Password Error:",
      error
    );

    return res.status(500).json({
      error: true,
      message: "Unable to change password.",
    });
  }
};

exports.changeExpiredPassword = async (req, res) => {
  const transaction = await sequelize.transaction();

  try {
    const {
      password_change_token,
      current_password,
      new_password,
      confirm_new_password,
    } = req.body;

    if (
      !password_change_token ||
      !current_password ||
      !new_password ||
      !confirm_new_password
    ) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message: "All password fields are required.",
      });
    }

    let decoded;

    try {
      decoded = jwt.verify(
        password_change_token,
        config.development.JWT_SECRET
      );
    } catch (error) {
      await transaction.rollback();

      return res.status(401).json({
        error: true,
        message:
          "Password change session has expired. Please login again.",
      });
    }

    // Token must ONLY be used for expired-password change
    if (
      decoded?.purpose !== "password_change" ||
      decoded?.passwordExpired !== true
    ) {
      await transaction.rollback();

      return res.status(401).json({
        error: true,
        message: "Invalid password change token.",
      });
    }

    const userId = decoded.userId;

    if (!userId) {
      await transaction.rollback();

      return res.status(401).json({
        error: true,
        message: "Invalid password change token.",
      });
    }

    if (new_password !== confirm_new_password) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message:
          "New password and confirm password do not match.",
      });
    }

    const passwordErrors = validatePasswordPolicy(new_password);

    if (passwordErrors.length > 0) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message: "Password does not meet the required policy.",
        errors: passwordErrors,
      });
    }

    const user = await User.findOne({
      where: {
        user_id: userId,
        isActive: true,
      },
      transaction,
    });

    if (!user) {
      await transaction.rollback();

      return res.status(404).json({
        error: true,
        message: "User not found or inactive.",
      });
    }

    // Verify old/current password again
    const currentPasswordMatch = await bcrypt.compare(
      current_password,
      user.password
    );

    if (!currentPasswordMatch) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message: "Current password is incorrect.",
      });
    }

    // New password cannot be same as current password
    const samePassword = await bcrypt.compare(
      new_password,
      user.password
    );

    if (samePassword) {
      await transaction.rollback();

      return res.status(400).json({
        error: true,
        message:
          "New password must be different from the current password.",
      });
    }

    // Check password history
    const passwordHistory =
      await UserPasswordHistory.findAll({
        where: {
          user_id: userId,
        },
        order: [["created_at", "DESC"]],
        limit: PASSWORD_HISTORY_COUNT,
        transaction,
      });

    for (const history of passwordHistory) {
      const reused = await bcrypt.compare(
        new_password,
        history.password_hash
      );

      if (reused) {
        await transaction.rollback();

        return res.status(400).json({
          error: true,
          message:
            `You cannot reuse any of your last ${PASSWORD_HISTORY_COUNT} passwords.`,
        });
      }
    }

    const salt = await bcrypt.genSalt(10);

    const hashedPassword = await bcrypt.hash(
      new_password,
      salt
    );

    const now = new Date();

    // New 90-day expiry starts from successful password change
    const passwordExpiresAt =
      calculatePasswordExpiry(now);

    // Save old password into history
    await UserPasswordHistory.create(
      {
        user_id: userId,
        password_hash: user.password,
        created_at: now,
      },
      { transaction }
    );

    await User.update(
      {
        password: hashedPassword,

        password_changed_at: now,

        password_expires_at: passwordExpiresAt,

        // Expired-password flow is now completed
        must_change_password: false,

        failed_login_attempts: 0,
        locked_until: null,
      },
      {
        where: {
          user_id: userId,
        },
        transaction,
      }
    );

    await transaction.commit();

    return res.status(200).json({
      error: false,
      message:
        "Password changed successfully. Please login again.",
      password_expires_at: passwordExpiresAt,
      force_logout: true,
    });
  } catch (error) {
    await transaction.rollback();

    console.error(
      "Expired Password Change Error:",
      error
    );

    return res.status(500).json({
      error: true,
      message: "Unable to change password.",
    });
  }
};

const calculateDaysRemaining = (expiryDate) => {
  if (!expiryDate) {
    return null;
  }
  const now = new Date();
  const diffTime = expiryDate - now;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays;
};

const isPasswordAboutToExpire = (expiryDate) => {
  if (!expiryDate) {
    return false;
  }
  const now = new Date();
  const diffTime = expiryDate - now;
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  return diffDays <= 7; // Consider about to expire if 7 days or less remaining
}

exports.getPasswordExpiryInfo = async (req, res) => {
  try {
    if (!req.user || !req.user.userId) {
      return res.status(401).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "Unauthorized User",
      });
    }

    const requestedUserId = Number(req.params?.id ?? req.user.userId);
    if (requestedUserId && requestedUserId !== Number(req.user.userId)) {
      return res.status(403).json({
        success: false,
        code: "UNAUTHORIZED",
        message: "You can only access your own password expiry information.",
      });
    }

    const user = await User.findOne({
      where: {
        user_id: req.user.userId,
      },
    });

    if (!user) {
      return res.status(404).json({
        error: true,
        message: "User not found.",
      });
    }

    const passwordExpiresAt = user.password_expires_at ? new Date(user.password_expires_at) : null;
    const passwordExpired = isPasswordExpired(user.password_expires_at);
    const failedLoginAttempts = Number(user.failed_login_attempts || 0);
    const maxLoginAttempts = MAX_LOGIN_ATTEMPTS;
    const passwordUpdateRequired = user.must_change_password === true && !passwordExpired;

    return res.status(200).json({
      success: true,
      error: false,
      data: {
        password_expired: passwordExpired,
        must_change_password: Boolean(user.must_change_password),
        password_expiry_date: passwordExpiresAt ? passwordExpiresAt.toISOString().split("T")[0] : null,
        failed_login_attempts: failedLoginAttempts,
        max_login_attempts: maxLoginAttempts,
        remaining_login_attempts: Math.max(maxLoginAttempts - failedLoginAttempts, 0),
        password_expires_at: user.password_expires_at,
        password_changed_at: user.password_changed_at,
        days_remaining: calculateDaysRemaining(user.password_expires_at),
        is_about_to_expire: isPasswordAboutToExpire(user.password_expires_at),
        is_expired: passwordExpired,
        password_update_required: passwordUpdateRequired,
      },
    });
  } catch (error) {
    console.error("Get Password Expiry Info Error:", error);

    return res.status(500).json({
      error: true,
      message: "Unable to fetch password expiry information.",
    });
  }
};


exports.generateLoginActivityReport = async (req, res) => {

    try {

        const {
            search = "",
            login_from,
            login_to,
            status,
        } = req.query;


        // =========================
        // SEARCH CONDITION
        // =========================

        const userSearchCondition = search
            ? {
                [Op.or]: [
                    {
                        name: {
                            [Op.like]: `%${search}%`,
                        },
                    },
                    {
                        employeeID: {
                            [Op.like]: `%${search}%`,
                        },
                    },
                ],
            }
            : {};


        // =========================
        // SESSION CONDITION
        // =========================

        const sessionWhere = {};

        if (login_from && login_to) {

            const fromDate =
                new Date(`${login_from}T00:00:00`);

            const toDate =
                new Date(`${login_to}T23:59:59`);

            sessionWhere.login_time = {
                [Op.between]: [
                    fromDate,
                    toDate,
                ],
            };

        } else if (login_from) {

            const fromDate =
                new Date(`${login_from}T00:00:00`);

            sessionWhere.login_time = {
                [Op.gte]: fromDate,
            };

        } else if (login_to) {

            const toDate =
                new Date(`${login_to}T23:59:59`);

            sessionWhere.login_time = {
                [Op.lte]: toDate,
            };

        }


        // =========================
        // STATUS
        // =========================

        if (status === "active") {

            sessionWhere.logout_time = null;

        }

        if (status === "inactive") {

            sessionWhere.logout_time = {
                [Op.ne]: null,
            };

        }


        // =========================
        // GET DATA
        // =========================

        const rows =
            await UserSession.findAll({

                where: sessionWhere,

                include: [
                    {
                        model: User,

                        as: "user",

                        attributes: [
                            "user_id",
                            "name",
                            "email",
                            "employeeID",
                        ],

                        where:
                            userSearchCondition,
                    },
                ],

                order: [
                    ["login_time", "DESC"],
                ],

            });


        console.log(
            "Report records:",
            rows.length
        );


        // =========================
        // REPORT DATA
        // =========================

        const reportData = {

            departmentName:
                "Administration",

            Process: {

                process:
                    "Login Activity Report",

            },

        };


        // =========================
        // LOGO
        // =========================

        const logoPath = path.join(
            __dirname,
            "../public/medicef_logo.png.png"
        );

        let logoDataUri = "";

        if (fs.existsSync(logoPath)) {

            const logoBase64 =
                fs.readFileSync(
                    logoPath
                ).toString("base64");

            logoDataUri =
                `data:image/png;base64,${logoBase64}`;

        }


        // =========================
        // MAIN EJS
        // =========================

        const html =
            await new Promise(
                (resolve, reject) => {

                    req.app.render(
                        "login_activity_report",

                        {
                            reportData,
                            rows,
                            search,
                            login_from,
                            login_to,
                            status,
                        },

                        (err, html) => {

                            if (err) {
                                return reject(err);
                            }

                            resolve(html);

                        }
                    );

                }
            );


        // =========================
        // HEADER EJS
        // =========================

        const headerHtml =
            await new Promise(
                (resolve, reject) => {

                    req.app.render(
                        "header",

                        {
                            reportData,
                            logoDataUri,
                        },

                        (err, html) => {

                            if (err) {
                                return reject(err);
                            }

                            resolve(html);

                        }
                    );

                }
            );


        // =========================
        // FOOTER EJS
        // =========================

        const formattedDate =
            new Date().toLocaleString(
                "en-US",
                {
                    year: "numeric",
                    month: "2-digit",
                    day: "2-digit",
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                    hour12: false,
                }
            );


        const footerHtml =
            await new Promise(
                (resolve, reject) => {

                    req.app.render(
                        "footer",

                        {
                            userName:
                                req.user?.name ||
                                "System User",

                            date:
                                formattedDate,
                        },

                        (err, html) => {

                            if (err) {
                                return reject(err);
                            }

                            resolve(html);

                        }
                    );

                }
            );


        // =========================
        // PUPPETEER
        // =========================

        const browser =
            await puppeteer.launch({

                headless: true,

                args: [
                    "--no-sandbox",
                    "--disable-setuid-sandbox",
                ],

            });


        try {

            const page =
                await browser.newPage();


            await page.setContent(
                html,
                {
                    waitUntil:
                        "networkidle0",
                }
            );


            // =========================
            // PUBLIC DIRECTORY
            // =========================

            const publicDirectory =
                path.resolve("public");


            if (!fs.existsSync(
                publicDirectory
            )) {

                fs.mkdirSync(
                    publicDirectory,
                    {
                        recursive: true,
                    }
                );

            }


            // =========================
            // FILE
            // =========================

            const fileName =
                `Login_Activity_Report_${Date.now()}.pdf`;


            const filePath =
                path.join(
                    publicDirectory,
                    fileName
                );


            // =========================
            // PDF
            // =========================

            await page.pdf({

                path: filePath,

                format: "A4",

                printBackground: true,

                displayHeaderFooter: true,

                headerTemplate:
                    headerHtml,

                footerTemplate:
                    footerHtml,

                margin: {

                    top: "125px",

                    bottom: "60px",

                    left: "30px",

                    right: "30px",

                },

            });


            console.log(
                "PDF generated:",
                filePath
            );


            return res.status(200).json({

                success: true,

                message:
                    "Report generated successfully",

                filename:
                    fileName,

            });


        } finally {

            await browser.close();

        }


    } catch (error) {

        console.error(
            "Generate Login Activity Report Error:",
            error
        );


        return res.status(500).json({

            success: false,

            message:
                "Failed to generate report",

            error:
                error.message,

        });

    }

};