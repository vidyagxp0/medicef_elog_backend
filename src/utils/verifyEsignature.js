const bcrypt = require("bcrypt");
const User = require("../models/users");

const normalizeIdentifier = (value) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const debugAuth = (processName, actionName, details) => {
  if (
    process.env.NODE_ENV !== "production" ||
    process.env.AUTH_DEBUG === "true"
  ) {
    console.log("[AUTH VALIDATION]", {
      process: processName,
      action: actionName,
      ...details,
    });
  }
};

const verifyEsignature = async ({
  req,
  esignInput,
  password,
  transaction,
  processName = "Unknown",
  actionName = "Unknown",
}) => {
  const identifier = normalizeIdentifier(esignInput);
  const loggedInUserId = req?.user?.userId;

  if (!identifier || typeof password !== "string" || password.length === 0) {
    return {
      success: false,
      status: 400,
      message: "Please provide employee id or username and password.",
    };
  }

  if (!loggedInUserId) {
    return {
      success: false,
      status: 401,
      message: "Invalid e-signature.",
    };
  }

  const user = await User.findOne({
    where: {
      user_id: loggedInUserId,
      isActive: true,
    },
    transaction,
  });

  const isUsernameValid =
    Boolean(user) &&
    String(user.userName ?? "") === identifier;
  const isEmployeeIDValid =
    Boolean(user) &&
    String(user.employeeID ?? "") === identifier;
  const isIdentifierValid = isUsernameValid || isEmployeeIDValid;
  const isPasswordValid =
    Boolean(user) &&
    isIdentifierValid &&
    await bcrypt.compare(password, user.password);

  if (
    process.env.NODE_ENV !== "production" ||
    process.env.AUTH_DEBUG === "true"
  ) {
    console.log("[PASSWORD DEBUG]", {
      hasPassword: Boolean(password),
      hasTrailingSpaces:
        typeof password === "string" &&
        password !== password.trimEnd(),
    });
  }

  debugAuth(processName, actionName, {
    loggedInUserId,
    userFound: Boolean(user),
    isUsernameValid,
    isEmployeeIDValid,
    isIdentifierValid,
    isPasswordValid,
  });

  if (!user) {
    return {
      success: false,
      status: 401,
      message: "Invalid e-signature.",
    };
  }

  if (!isIdentifierValid || !isPasswordValid) {
    return {
      success: false,
      status: 401,
      message: "Invalid e-signature.",
    };
  }

  return { success: true, user };
};

module.exports = { verifyEsignature, normalizeIdentifier };
