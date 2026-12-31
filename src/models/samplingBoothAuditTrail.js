const { sequelize } = require("../config/db");
const { DataTypes } = require("sequelize");
const User = require("./users");
const SamplingBoothForm  = require("./samplingBoothForm");

const SamplingBoothAuditTrail = sequelize.define(
  "SamplingBoothAuditTrail",
  {
    auditTrail_id: {
      type: DataTypes.INTEGER,
      primaryKey: true,
      autoIncrement: true,
    },
    form_id: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: SamplingBoothForm,
        key: "form_id",
      },
    },
    changed_by: {
      type: DataTypes.INTEGER,
      allowNull: false,
      references: {
        model: User,
        key: "user_id",
      },
    },
    field_name: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    previous_value: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    new_value: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    previous_status: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    new_status: {
      type: DataTypes.STRING,
      allowNull: false,
    },
    declaration: {
      type: DataTypes.STRING,
      // allowNull: false,,
    },
    action: {
      type: DataTypes.STRING,
      allowNull: false,
    },
  }
);

SamplingBoothAuditTrail.belongsTo(User, { foreignKey: "changed_by",as: "changedByUser", });
User.hasMany(SamplingBoothAuditTrail, { foreignKey: "changed_by" });

SamplingBoothAuditTrail.belongsTo(SamplingBoothForm, {
  foreignKey: "form_id",
});
SamplingBoothForm.hasMany(SamplingBoothAuditTrail, {
  foreignKey: "form_id",
});

module.exports = SamplingBoothAuditTrail;
