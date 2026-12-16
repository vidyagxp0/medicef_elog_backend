process.env.PUPPETEER_EXECUTABLE_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

const express = require("express");
const http = require("http");
const cors = require("cors");
const path = require("path");
const helmet = require("helmet");

const { sequelize, connectToDB } = require("./config/db");
const { DataTypes } = require("sequelize");
const initWorkflowTransitions = require("./models/script/initWorkflowTransitions");
const inituserRolesSync  = require("./models/script/userRolesSync");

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

const EffectiveChangeAudit = require("./models/effectiveChangeAudit");
const ElogAuditReview = require("./models/elogAuditReview");
const workFLow = require("./routes/workflow");
const DispensingRecord = require("./models/dispensingRecord");

const app = express();
const server = http.createServer(app);

// ------------------ MIDDLEWARE ------------------
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  cors({
    origin: "*",
  })
);

app.use(
  helmet({
    frameguard: false,
    contentSecurityPolicy: {
      directives: {
        frameAncestors: [
          "'self'",
          "https://elogmedicef-dev.vidyagxp.com",
          "*",
        ]
      }
    }
  })
);

app.use(
  "/profile_pics",
  express.static("profile_pics", {
    setHeaders: (res) => {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
    },
  })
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

const ensureDrainCleaningColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const { DataTypes } = require("sequelize");
    try {
      const formDesc = await queryInterface.describeTable("DrainCleaningForms");
      if (formDesc && !formDesc.fiscal_year) {
        await queryInterface.addColumn("DrainCleaningForms", "fiscal_year", {
          type: DataTypes.STRING,
          allowNull: true,
        });
        console.log("Added fiscal_year column to DrainCleaningForms");
      }
    } catch (e) {}

    try {
      const recordDesc = await queryInterface.describeTable("DrainCleaningRecords");
      if (recordDesc && !recordDesc.month) {
        await queryInterface.addColumn("DrainCleaningRecords", "month", {
          type: DataTypes.INTEGER,
          allowNull: true,
        });
        console.log("Added month column to DrainCleaningRecords");
      }
      if (recordDesc && !recordDesc.year) {
        await queryInterface.addColumn("DrainCleaningRecords", "year", {
          type: DataTypes.INTEGER,
          allowNull: true,
        });
        console.log("Added year column to DrainCleaningRecords");
      }
      if (recordDesc && !recordDesc.month_name) {
        await queryInterface.addColumn("DrainCleaningRecords", "month_name", {
          type: DataTypes.STRING,
          allowNull: true,
        });
        console.log("Added month_name column to DrainCleaningRecords");
      }
    } catch (e) {}
  } catch (err) {
    console.error("Migration check error for DrainCleaning:", err.message);
  }
};
const ensureDisinfectantStockProductNameColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();

    const tableDescription = await queryInterface.describeTable(
      "DisinfectantStockRecords"
    );

    if (!tableDescription.product_name) {
      await queryInterface.addColumn(
        "DisinfectantStockRecords",
        "product_name",
        {
          type: DataTypes.STRING,
          allowNull: true,
        }
      );

      console.log(
        "Added product_name column to DisinfectantStockRecords"
      );
    } else {
      console.log("product_name column already exists");
    }
  } catch (error) {
    console.error(
      "DisinfectantStock migration error:",
      error.message
    );

    throw error;
  }
};

const ensureDispensingBoothLimitDataColumn = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const formDescription = await queryInterface.describeTable(
    "DispensingBoothForms",
  );

  if (!formDescription.limitData) {
    await queryInterface.addColumn("DispensingBoothForms", "limitData", {
      type: DataTypes.JSON,
      allowNull: true,
    });
    console.log("Added limitData column to DispensingBoothForms");
  }
};

const ensureDailyVerificationStandardWeightLimitColumns = async () => {
  const queryInterface = sequelize.getQueryInterface();
  const formDescription = await queryInterface.describeTable(
    "DailyVerificationForms",
  );
  const columns = [
    "standardWeightW1Min",
    "standardWeightW1Max",
    "standardWeightW2Min",
    "standardWeightW2Max",
    "standardWeightW3Min",
    "standardWeightW3Max",
  ];

  for (const column of columns) {
    if (!formDescription[column]) {
      await queryInterface.addColumn("DailyVerificationForms", column, {
        type: DataTypes.STRING,
        allowNull: true,
      });
      console.log(`Added ${column} column to DailyVerificationForms`);
    }
  }
};
const ensureDailyVerificationRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DailyVerificationForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};
const ensureFilterCleaningCheckedAtColumn = async () => {
  try {
    const filterCleaningModel = sequelize.models.filterCleaningRecord;

    if (!filterCleaningModel) {
      throw new Error("filterCleaningRecord model is not registered");
    }

    const queryInterface = sequelize.getQueryInterface();
    const tableName = filterCleaningModel.getTableName();

    const columns = await queryInterface.describeTable(tableName);

    if (!columns.checked_at) {
      await queryInterface.addColumn(tableName, "checked_at", {
        type: filterCleaningModel.rawAttributes.checked_at.type,
        allowNull: true,
      });

      console.log("checked_at column added successfully");
    } else {
      console.log("checked_at column already exists");
    }
  } catch (error) {
    console.error("Error ensuring checked_at column:", error);
    throw error;
  }
};
const ensureCleaningAndDisinfectantColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();

    const model = sequelize.models.CleaningAndDisinfectantRecord;

    if (!model) {
      throw new Error(
        "CleaningAndDisinfectantRecord model is not registered"
      );
    }

    const tableName = model.getTableName();

    const tableDescription =
      await queryInterface.describeTable(tableName);

    const columns = ["prepared_at", "entry_at"];

    for (const column of columns) {
      if (!tableDescription[column]) {
        await queryInterface.addColumn(tableName, column, {
          type: DataTypes.DATE,
          allowNull: true,
          defaultValue: null,
        });

        console.log(`Added ${column} column successfully`);
      } else {
        console.log(`${column} column already exists`);
      }
    }
  } catch (error) {
    console.error(
      "CleaningAndDisinfectantRecords migration error:",)}
    }
const ensureAreaFoggingRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "areaFoggingForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureEquipmentUsageRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "EquipmentUsageForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureInstrumentUsageFormRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "instrumentUsageForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureDifferentialPressureRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DifferentialPressureForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureTempratureProcessFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "TempratureProcessForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureAreaCleaningFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "AreaCleaningForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureDpMonitoringFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DPMonitoringForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureAhuOperationFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "AhuOperationForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureFoggingSolutionsFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "foggingSolutionForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureFiterCleaningFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "filterCleaningForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureMediaConsumptionFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "mediaConsumptionForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureDisinfectantStockFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DisinfectantStockForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureLabAssaySampleFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "LabAssaySampleForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

    console.log("DailyVerification revision columns checked successfully.");
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureMicrobialLimitFormsFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "MicrobialLimitForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureDispensingBoothFormsRevisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DispensingBoothForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }

  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureAutoClaveSterelizationFormsRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "AutoclaveSterelizationForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureColdChamberFormsRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "ColdChamberForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureReturnedFinishedFormRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "ReturnedFinishedForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureDispensingFormRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DispensingForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureDrainCleaningFormRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DrainCleaningForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureBreakDownMaintenanceRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "BreakdownMaintenanceForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureBalanceUsesFormRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "BalanceUsesForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureCleaningAndDisinfectantFormRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "CleaningAndDisinfectantForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureDailyCalibrationFormRevisionColumns= async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DailyCalibrationForms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "revision_of_form_id",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_number",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: false,
          defaultValue: 0,
        },
      },
      {
        name: "revision_justification",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
      {
        name: "is_revision_locked",
        definition: {
          type: DataTypes.BOOLEAN,
          allowNull: false,
          defaultValue: false,
        },
      },
      {
        name: "revision_requested_by",
        definition: {
          type: DataTypes.INTEGER,
          allowNull: true,
        },
      },
      {
        name: "revision_requested_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "parentRecordName",
        definition: {
          type: DataTypes.TEXT,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureUserPasswordPolicyColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();

    const userDescription = await queryInterface.describeTable("Users");

    const columns = [
      {
        name: "password_changed_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "password_expires_at",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
      {
        name: "must_change_password",
        definition: {
          type: DataTypes.BOOLEAN,
          defaultValue: false,
          allowNull: false,
        },
      },
      {
        name: "failed_login_attempts",
        definition: {
          type: DataTypes.INTEGER,
          defaultValue: 0,
          allowNull: false,
        },
      },
      {
        name: "locked_until",
        definition: {
          type: DataTypes.DATE,
          allowNull: true,
        },
      },
    ];

    // ----------------------------------------------------
    // 1. Ensure password policy columns exist
    // ----------------------------------------------------
    for (const column of columns) {
      if (!userDescription[column.name]) {
        await queryInterface.addColumn(
          "Users",
          column.name,
          column.definition
        );

        console.log(`Added ${column.name} column to Users`);
      }
    }

    // ----------------------------------------------------
    // 2. One-time initialization for EXISTING users
    // ----------------------------------------------------
    //
    // We create a small migration marker so this UPDATE
    // never runs again after the initial rollout.
    //
    // ----------------------------------------------------

    const migrationTable = "SystemMigrations";

    const tableExists = await queryInterface
      .showAllTables()
      .then((tables) =>
        tables.some(
          (table) =>
            String(table).toLowerCase() ===
            migrationTable.toLowerCase()
        )
      );

    if (!tableExists) {
      await queryInterface.createTable(migrationTable, {
        id: {
          type: DataTypes.INTEGER,
          autoIncrement: true,
          primaryKey: true,
          allowNull: false,
        },

        migration_name: {
          type: DataTypes.STRING,
          allowNull: false,
          unique: true,
        },

        executed_at: {
          type: DataTypes.DATE,
          allowNull: false,
          defaultValue: DataTypes.NOW,
        },
      });

      console.log(`Created ${migrationTable} table`);
    }

    const [migrationRows] = await sequelize.query(
      `
        SELECT id
        FROM ${migrationTable}
        WHERE migration_name = 'initial_user_password_change_required'
        LIMIT 1
      `
    );

    // ----------------------------------------------------
    // 3. Run only once
    // ----------------------------------------------------
    if (migrationRows.length === 0) {
      await sequelize.transaction(async (transaction) => {
        await sequelize.query(
          `
            UPDATE Users
            SET must_change_password = true
            WHERE isActive = true
          `,
          {
            transaction,
          }
        );

        await sequelize.query(
          `
            INSERT INTO ${migrationTable}
              (migration_name, executed_at)
            VALUES
              (
                'initial_user_password_change_required',
                CURRENT_TIMESTAMP
              )
          `,
          {
            transaction,
          }
        );
      });

      console.log(
        "Initial password change requirement applied to existing users."
      );
    } else {
      console.log(
        "Initial user password migration already completed."
      );
    }
  } catch (error) {
    console.error(
      "User password policy migration error:",
      error.message
    );
  }
};

const ensureDailyCalibrationDateTimeColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();

    const tableDescription = await queryInterface.describeTable(
      "DailyCalibrationRecords"
    );

    if (!tableDescription.dateTime) {
      await queryInterface.addColumn(
        "DailyCalibrationRecords",
        "dateTime",
        {
          type: DataTypes.DATE,
          allowNull: true,
        }
      );

      console.log(
        "Added dateTime column to DailyCalibrationRecords"
      );
    }
  } catch (error) {
    console.error(
      "DailyCalibrationRecords migration error:",
      error.message
    );
  }
};
const ensureDailyCalibrationRecordColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();

    const tableName = "DailyCalibrationRecords";

    const tableDescription =
      await queryInterface.describeTable(tableName);

    const columns = ["certificateNo", "wtBoxId"];

    for (const column of columns) {
      if (!tableDescription[column]) {
        await queryInterface.addColumn(tableName, column, {
          type: DataTypes.STRING,
          allowNull: true,
          defaultValue: null,
        });

        console.log(`Added ${column} column to ${tableName}`);
      } else {
        console.log(`${column} column already exists in ${tableName}`);
      }
    }

    console.log(
      "DailyCalibrationRecords columns checked successfully."
    );
  } catch (error) {
    console.error(
      "DailyCalibrationRecords migration error:",
      error.message
    );

    throw error;
  }
};

const ensureEffectiveChangeAuditTable = async () => {
  try {
    await EffectiveChangeAudit.sync();

    console.log(
      "EffectiveChangeAudit table checked/created successfully."
    );
  } catch (error) {
    console.error(
      "EffectiveChangeAudit table creation error:",
      error.message
    );

    throw error;
  }
};



// ------------------ AUDIT REVIEW TABLE ------------------

const ensureElogAuditReviewsTable = async () => {
  try {
    await ElogAuditReview.sync();

    console.log(
      "ElogAuditReviews table checked/created successfully."
    );
  } catch (error) {
    console.error(
      "ElogAuditReviews table creation error:",
      error.message
    );

    throw error;
  }
};

const ensureUserIdentityConstraints = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();

    const duplicateUserNames = await sequelize.query(
      `SELECT userName, COUNT(*) AS conflict_count
       FROM Users
       WHERE userName IS NOT NULL
       GROUP BY userName
       HAVING COUNT(*) > 1`,
      { type: sequelize.QueryTypes.SELECT }
    );
    const duplicateEmployeeIDs = await sequelize.query(
      `SELECT employeeID, COUNT(*) AS conflict_count
       FROM Users
       WHERE employeeID IS NOT NULL
       GROUP BY employeeID
       HAVING COUNT(*) > 1`,
      { type: sequelize.QueryTypes.SELECT }
    );
    const [crossFieldRows] = await sequelize.query(
      `SELECT a.user_id AS user_id_a, a.userName AS user_name_a,
              b.user_id AS user_id_b, b.employeeID AS employee_id_b
       FROM Users a
       JOIN Users b
         ON b.employeeID = a.userName
        AND b.user_id <> a.user_id
       UNION ALL
       SELECT a.user_id AS user_id_a, a.employeeID AS user_name_a,
              b.user_id AS user_id_b, b.userName AS employee_id_b
       FROM Users a
       JOIN Users b
         ON b.userName = a.employeeID
        AND b.user_id <> a.user_id`
    );

    if (duplicateUserNames.length || duplicateEmployeeIDs.length || crossFieldRows.length) {
      console.error("[IDENTITY MIGRATION] Conflicting identifiers found:");
      for (const row of duplicateUserNames) {
        console.error(`Duplicate userName: ${row.userName} (${row.conflict_count} accounts)`);
      }
      for (const row of duplicateEmployeeIDs) {
        console.error(`Duplicate employeeID: ${row.employeeID} (${row.conflict_count} accounts)`);
      }
      for (const row of crossFieldRows) {
        console.error(`Cross-field identity conflict: user ${row.user_id_a} / user ${row.user_id_b}`);
      }
      return;
    }

    await queryInterface.addIndex("Users", ["userName"], {
      name: "users_unique_user_name",
      unique: true,
    }).catch((error) => {
      if (!/Duplicate key|already exists/i.test(error.message)) throw error;
    });
    await queryInterface.addIndex("Users", ["employeeID"], {
      name: "users_unique_employee_id",
      unique: true,
    }).catch((error) => {
      if (!/Duplicate key|already exists/i.test(error.message)) throw error;
    });

    console.log("User Name and Employee ID unique indexes ensured.");
  } catch (error) {
    console.error("User identity constraint migration error:", error.message);
  }
};


const ensureDifferentialPressureDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DifferentialPressureRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureEquipmentUsageDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "EquipmentUsageRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureAreaCleaningDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "AreaCleaningRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureDpMonitoringDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DPMonitoringRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureAhuOperationDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "AhuOperationRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureInstrumentDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "instrumentUsageRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureIFoggingDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "foggingSolutionRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureAreaFogginDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "areaFoggingRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureFiterCleaningDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "filterCleaningRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureMediaConsumptionDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "mediaConsumptionRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureDisinfectantDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DisinfectantStockRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureLABDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "LabAssaySampleRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureDispensingRecoerdDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DispensingRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureColdChamberDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "ColdChamberRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureDispensingBoothDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DispensingBoothRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureCleaningAndDisinfectantDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "CleaningAndDisinfectantRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureVerficationRecordDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DailyVerificationRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureDailyCalibrationDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DailyCalibrationRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureBalanceUsesRecordDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "BalanceUsesRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureMicroBiallimiDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "microbiallimitrecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureAutoClaveDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "autoclavesterelizationrecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureBreakDownDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "breakdownmaintenancerecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureReturnFinishedDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "returnedfinishedrecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureDrainCleaningDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "draincleaningrecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureTempratureDoneByIdColumn = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "TempratureRecords"; // real table name of TempratureProcessRecord

    const tableDescription = await queryInterface.describeTable(tableName);

    if (!tableDescription["done_by_id"]) {
      await queryInterface.addColumn(tableName, "done_by_id", {
        type: DataTypes.INTEGER, // match User.user_id type
        allowNull: true,
      });

      
    } else {
      console.log(`done_by_id already exists in ${tableName}`);
    }
  } catch (error) {
    console.error("done_by_id migration error:", error.message);
    throw error;
  }
};

const ensureAreaFoggingProvisionColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "areafoggingforms";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
    {
      name:"provision_justification",
      definition:{
        type:DataTypes.TEXT,
        allowNull:true,
      }
    },
    {
      name:"is_provision_locked",
      definition:{
        type:DataTypes.BOOLEAN,
        allowNull:false,
        defaultValue: false,
      }
    }
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(
          `Added ${column.name} column to ${tableName}`
        );
      }
    }
  } catch (error) {
    console.error(
      "DailyVerification revision migration error:",
      error.message
    );

    throw error;
  }
};

const ensureCheckedAtColumns = async () => {
  try {
    const queryInterface = sequelize.getQueryInterface();
    const tableName = "DispensingBoothRecords";

    const tableDescription = await queryInterface.describeTable(tableName);

    const columns = [
      {
        name: "checked_at_doneBy",
        definition: {
          type: DataTypes.STRING,
          allowNull: true,
        },
      },
      {
        name: "checked_at_checkedBy",
        definition: {
          type: DataTypes.STRING,
          allowNull: true,
        },
      },
    ];

    for (const column of columns) {
      if (!tableDescription[column.name]) {
        await queryInterface.addColumn(
          tableName,
          column.name,
          column.definition
        );

        console.log(`Added ${column.name} column to ${tableName}`);
      }
    }
  } catch (error) {
    console.error("CheckedAt columns migration error:", error.message);
    throw error;
  }
};

const startServer = async () => {
  try {
    await connectToDB();
    console.log("DB connected");

    await sequelize.sync({ alter: false });
    console.log("Tables synchronized");
    await ensureUserIdentityConstraints();
    await ensureFilterCleaningCheckedAtColumn();
    await ensureEffectiveChangeAuditTable();
    await ensureElogAuditReviewsTable();
    await ensureUserPasswordPolicyColumns();
    await ensureDispensingBoothLimitDataColumn();
    await ensureDailyVerificationStandardWeightLimitColumns();
    await ensureDailyVerificationRevisionColumns();
    await ensureDrainCleaningColumns();
    await ensureDisinfectantStockProductNameColumn();
    await ensureDailyCalibrationDateTimeColumn();
    await ensureDailyCalibrationRecordColumns();
    await ensureCleaningAndDisinfectantColumns();
    await initWorkflowTransitions();
    await inituserRolesSync()
    await ensureAreaFoggingRevisionColumns();
    await ensureEquipmentUsageRevisionColumns();
    await ensureInstrumentUsageFormRevisionColumns(); 
    await ensureDifferentialPressureRevisionColumns();
    await ensureTempratureProcessFormsRevisionColumns();
    await ensureAreaCleaningFormsRevisionColumns();
    await ensureDpMonitoringFormsRevisionColumns();
    await ensureAhuOperationFormsRevisionColumns();
    await ensureFoggingSolutionsFormsRevisionColumns();
    await ensureFiterCleaningFormsRevisionColumns();
    await ensureMediaConsumptionFormsRevisionColumns();
    await ensureDisinfectantStockFormsRevisionColumns();
    await ensureLabAssaySampleFormsRevisionColumns();
    await ensureMicrobialLimitFormsFormsRevisionColumns();
    await ensureDispensingBoothFormsRevisionColumns();
    await ensureAutoClaveSterelizationFormsRevisionColumns();
    await ensureColdChamberFormsRevisionColumns();
    await ensureReturnedFinishedFormRevisionColumns();
    await ensureDispensingFormRevisionColumns();
    await ensureDrainCleaningFormRevisionColumns();
    await ensureBreakDownMaintenanceRevisionColumns();
    await ensureBalanceUsesFormRevisionColumns();
    await ensureCleaningAndDisinfectantFormRevisionColumns();
    await ensureDailyCalibrationFormRevisionColumns();
    await ensureDifferentialPressureDoneByIdColumn();
    await ensureEquipmentUsageDoneByIdColumn();
    await ensureAreaCleaningDoneByIdColumn();
    await ensureDpMonitoringDoneByIdColumn();
    await ensureAhuOperationDoneByIdColumn();
    await ensureInstrumentDoneByIdColumn();
    await ensureIFoggingDoneByIdColumn();
    await ensureAreaFogginDoneByIdColumn();
    await ensureFiterCleaningDoneByIdColumn();
    await ensureMediaConsumptionDoneByIdColumn();
    await ensureDisinfectantDoneByIdColumn();
    await ensureLABDoneByIdColumn();
    await ensureDispensingRecoerdDoneByIdColumn();
    await ensureColdChamberDoneByIdColumn();
    await ensureDispensingBoothDoneByIdColumn();
    await ensureCleaningAndDisinfectantDoneByIdColumn();
    await ensureVerficationRecordDoneByIdColumn();
    await ensureDailyCalibrationDoneByIdColumn();
    await ensureBalanceUsesRecordDoneByIdColumn();
    await ensureMicroBiallimiDoneByIdColumn();
    await ensureAutoClaveDoneByIdColumn();
    await ensureBreakDownDoneByIdColumn();
    await ensureReturnFinishedDoneByIdColumn();
    await ensureDrainCleaningDoneByIdColumn();
    await ensureAreaFoggingProvisionColumns();
    await ensureTempratureDoneByIdColumn();
    await ensureCheckedAtColumns();

    server.listen(config.development.PORT, "0.0.0.0", () => {
      console.log(
        "Server is running at port: " + config.development.PORT
      );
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
