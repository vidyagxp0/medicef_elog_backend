const { sequelize } = require("../config/db");
const { DataTypes } = require("sequelize");
const User = require("./users");

const UserSession = sequelize.define("UserSession", {
  user_id: {
    type: DataTypes.INTEGER,
    allowNull: false,
  },
  login_time: {
    type: DataTypes.DATE,
    allowNull: false,
  },
  logout_time: {
    type: DataTypes.DATE,
  },
  duration: {
    type: DataTypes.STRING,
  },
  isActive: {
    type: DataTypes.BOOLEAN,
    defaultValue: true,
  },
  last_activity_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  expires_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
  logout_reason: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  ip_address: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  user_agent: {
    type: DataTypes.STRING(512),
    allowNull: true,
  },
  token_jti: {
    type: DataTypes.STRING,
    allowNull: true,
  },
  close_requested_at: {
    type: DataTypes.DATE,
    allowNull: true,
  },
});

UserSession.belongsTo(User, {
  foreignKey: "user_id",
  as: "user",
});

User.hasMany(UserSession, {
  foreignKey: "user_id",
  as: "sessions",
});

module.exports = UserSession;
