process.env.PUPPETEER_EXECUTABLE_PATH =
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const express = require("express");
const http = require("http");
const cors = require("cors");
const path = require("path");
const helmet = require("helmet");

const { sequelize, connectToDB } = require("./config/db");
const { DataTypes } = require("sequelize");
const initWorkflowTransitions = require("./models/script/initWorkflowTransitions");
const inituserRolesSync = require("./models/script/userRolesSync");
const { startSessionReaper } = require("./utils/sessionManager");
const formModelRegistry = require("./utils/formModelRegistry");

const config = require("./config/config.json");

const userRoutes = require("./routes/users");
const differentialPressureRoutes = require("./routes/differentialPressure");
const tempratureRecordRoutes = require("./routes/tempratureRecords");
const equipmentUsageRoutes = require("./routes/equipmentUsage");
const areaCleaningRoutes = require("./routes/areaCleaning");
const dpMonitoringRoutes = require("./routes/dpMonitoring");
const vidyagxpFeedback = require("./config/vidyagxp_feedback");
const dashboardData = require("./routes/dashboardData");
const ahuOperation = require("./routes/ahuOperation");
const instrumentUsageRoutes = require("./routes/instrumentUsage");
const foggingSolutionRoutes = require("./routes/foggingSolution");
const areaFoggingRoutes = require("./routes/areaFogging");
const filterCleaningRoutes = require("./routes/filterCleaning");
const mediaConsumptionRoutes = require("./routes/mediaConsumption");
const disinfectantStockRoutes = require("./routes/disinfectantStock");
const labAssaySampleRoutes = require("./routes/LabAssaySample");
const microbialLimitTestRoutes = require("./routes/microbialLimitTest");
const dispensingRecordRoutes = require("./routes/dispensing");
const coldChamberRoutes = require("./routes/coldChamber");
const returnedFinishedRoutes = require("./routes/returnedFinished");
const dispensingBoothRoutes = require("./routes/dispensingBooth");
const autoclaveSterelizationRoutes = require("./routes/autoclaveSterelization");
const drainCleaningFormRoutes = require("./routes/drainCleaning");
const breakdownMaintenanceRoutes = require("./routes/breakdownMaintenance");
const cleaningAndDisinfectantRoutes = require("./routes/cleaningAndDisinfectant");
const dailyVerificationRoutes = require("./routes/dailyVerification");
const dailyCalibrationRoutes = require("./routes/dailyCalibration");
const balanceUsesRoutes = require("./routes/balanceUses");
const revisionHistoryRoutes = require("./routes/revisionHistory");
// const monthlyCalibrationRoutes = require("./routes/monthlyCalibration");

require("./models/effectiveChangeAudit");
require("./models/elogAuditReview");
const workFLow = require("./routes/workflow");

const app = express();
const server = http.createServer(app);

// ------------------ MIDDLEWARE ------------------
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  cors({
    origin: "*",
  }),
);

app.use(
  helmet({
    frameguard: false,
    contentSecurityPolicy: {
      directives: {
        frameAncestors: ["'self'", "https://elogmedicef-dev.vidyagxp.com", "*"],
      },
    },
  }),
);

app.use(
  "/profile_pics",
  express.static("profile_pics", {
    setHeaders: (res) => {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    },
  }),
);

app.use((req, res, next) => {
  res.removeHeader("X-Frame-Options");
  next();
});

// ------------------ STATIC ------------------
app.use("/public", express.static(path.resolve("public")));
app.use(express.static(path.join(__dirname, "documents")));

// ------------------ ROUTES ------------------
app.use("/user", userRoutes);
app.use("/feedback", vidyagxpFeedback);
app.use("/differential-pressure", differentialPressureRoutes);
app.use("/dashboard-data", dashboardData);
app.use("/temprature-record", tempratureRecordRoutes);
app.use("/equipment-usage", equipmentUsageRoutes);
app.use("/area-cleaning", areaCleaningRoutes);
app.use("/dp-monitoring", dpMonitoringRoutes);
app.use("/ahu-operation", ahuOperation);
app.use("/instrument-usage", instrumentUsageRoutes);
app.use("/fogging-solution", foggingSolutionRoutes);
app.use("/area-fogging", areaFoggingRoutes);
app.use("/filter-cleaning", filterCleaningRoutes);
app.use("/media-consumption", mediaConsumptionRoutes);
app.use("/disinfectant-stock", disinfectantStockRoutes);
app.use("/lab-assay-sample", labAssaySampleRoutes);
app.use("/microbial-limit", microbialLimitTestRoutes);
app.use("/dispensing-record", dispensingRecordRoutes);
app.use("/cold-chamber", coldChamberRoutes);
app.use("/returned-finished", returnedFinishedRoutes);
app.use("/dispensing-booth", dispensingBoothRoutes);
app.use("/autoclave-sterelization", autoclaveSterelizationRoutes);
app.use("/drain-cleaning", drainCleaningFormRoutes);
app.use("/breakdown-maintenance", breakdownMaintenanceRoutes);
app.use("/cleaning-disinfectant", cleaningAndDisinfectantRoutes);
app.use("/daily-calibration", dailyCalibrationRoutes);
app.use("/balance-uses", balanceUsesRoutes);
app.use("/daily-verification", dailyVerificationRoutes);
app.use("/revision-history", revisionHistoryRoutes);
// app.use("/monthly-calibration", monthlyCalibrationRoutes);
app.use("/workflow", workFLow);

app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

const ensureDifferentialPressureCheckedAtColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DifferentialPressureRecords";
    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription.checked_at) {
      await queryInterface.addColumn(tableName, "checked_at", {
        type: DataTypes.DATE,
        allowNull: true,
      });
      console.log(`Added checked_at column to ${tableName}`);
    }
  } catch (error) {
    console.error(
      "DifferentialPressure checked_at migration error:",
      error.message,
    );
    throw error;
  }
};

const ensureTemperatureCheckedAtColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "TempratureRecords";
    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription.checked_at) {
      await queryInterface.addColumn(tableName, "checked_at", {
        type: DataTypes.DATE,
        allowNull: true,
      });
      console.log(`Added checked_at column to ${tableName}`);
    }
  } catch (error) {
    console.error("Temperature checked_at migration error:", error.message);
    throw error;
  }
};

const ensureUserSessionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "UserSessions";
    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      ["last_activity_at", { type: DataTypes.DATE, allowNull: true }],
      ["expires_at", { type: DataTypes.DATE, allowNull: true }],
      ["logout_reason", { type: DataTypes.STRING, allowNull: true }],
      ["ip_address", { type: DataTypes.STRING, allowNull: true }],
      ["user_agent", { type: DataTypes.STRING(512), allowNull: true }],
      ["token_jti", { type: DataTypes.STRING, allowNull: true }],
      ["close_requested_at", { type: DataTypes.DATE, allowNull: true }],
    ];

    for (const [colName, colDef] of columns) {
      if (!tableDescription[colName]) {
        await queryInterface.addColumn(tableName, colName, colDef);
        console.log(`Added ${colName} column to ${tableName}`);
      }
    }
  } catch (error) {
    console.error("UserSessions migration error:", error.message);
    throw error;
  }
};

const ensureBurkholCepaciaColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "MicrobialLimitRecords"; // Add table name later

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription.burkhol_cepacia) {
      await queryInterface.addColumn(tableName, "burkhol_cepacia", {
        type: DataTypes.STRING,
        allowNull: true,
      });

      console.log(`Added burkhol_cepacia column to ${tableName}`);
    }
  } catch (error) {
    console.error("Burkhol cepacia column migration error:", error.message);
    throw error;
  }
};

const ensureProvisionCloseColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const seenTables = new Set();

    for (const entry of Object.values(formModelRegistry)) {
      const FormModel = entry?.form;
      if (!FormModel || typeof FormModel.getTableName !== "function") continue;
      const tableInfo = FormModel.getTableName();
      const tableName =
        typeof tableInfo === "string" ? tableInfo : tableInfo.tableName;
      if (!tableName || seenTables.has(tableName)) continue;
      seenTables.add(tableName);

      const tableDescription = await queryInterface.describeTable(tableName);
      if (!tableDescription.provision_justification) {
        await queryInterface.addColumn(tableName, "provision_justification", {
          type: DataTypes.TEXT,
          allowNull: true,
        });
        console.log(`Added provision_justification column to ${tableName}`);
      }
      if (!tableDescription.is_provision_locked) {
        await queryInterface.addColumn(tableName, "is_provision_locked", {
          type: DataTypes.BOOLEAN,
          defaultValue: false,
        });
        console.log(`Added is_provision_locked column to ${tableName}`);
      }
    }
  } catch (error) {
    console.error("Provision close columns migration error:", error.message);
    throw error;
  }
};

const startServer = async () => {
  try {
    await connectToDB();
    console.log("DB connected");

    await sequelize.sync({ alter: false });
    console.log("Tables synchronized");

    await ensureDifferentialPressureCheckedAtColumn();
    await ensureTemperatureCheckedAtColumn();
    await ensureUserSessionColumns();
    await ensureProvisionCloseColumns();
    await ensureBurkholCepaciaColumn();
    await initWorkflowTransitions();
    await inituserRolesSync();

    server.listen(config.development.PORT, "0.0.0.0", () => {
      console.log("Server is running at port: " + config.development.PORT);
      startSessionReaper();
    });
  } catch (error) {
    console.error("Server Connection failed:", error);
    process.exit(1);
  }
};

// ------------------ GLOBAL ERROR HANDLERS ------------------
process.on("unhandledRejection", (reason, promise) => {
  console.error("Unhandled Promise Rejection at:", promise, "reason:", reason);
});

process.on("uncaughtException", (error) => {
  console.error("Uncaught Exception caught:", error);
});

startServer();
