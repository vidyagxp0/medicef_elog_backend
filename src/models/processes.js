const { sequelize } = require("../config/db");
const { DataTypes } = require("sequelize");

const Process = sequelize.define("Process", {
  process_id: {
    type: DataTypes.INTEGER,
    autoIncrement: true,
    primaryKey: true,
  },
  process: {
    type: DataTypes.STRING,
    allowNull: false,
  },
});

// User.belongsToMany(Project, { through: UserProject });
// Project.belongsToMany(User, { through: UserProject });

const PROCESSES = [
  { process_id: 1, process: "Differential Pressure Record" },
  { process_id: 2, process: "Temperature & Relative Humidity Record" },
  { process_id: 3, process: "Equipment Usage Record" },
  { process_id: 4, process: "Area Cleaning Record" },
  { process_id: 5, process: "DP Monitoring Across Filters Record" },
  { process_id: 6, process: "Operation of Air Handling Unit Record" },
  { process_id: 7, process: "Instrument Usage Record" },
  { process_id: 8, process: "Fogging Solution Preparation Record" },
  { process_id: 9, process: "Area Fogging Record" },
  { process_id: 10, process: "Filter Cleaning Record" },
  { process_id: 11, process: "Media Consumption Record" },
  { process_id: 12, process: "Disinfectant Stock Record" },
  { process_id: 13, process: "Lactic Acid Bacillus Assay Sample Record" },
  { process_id: 14, process: "Microbial Limit Test Sample Record" },
  { process_id: 15, process: "Dispensing Record" },
  { process_id: 16, process: "Cold Chamber Cleaning Record" },
  { process_id: 17, process: "Returned Finished Goods Register Record" },
  { process_id: 18, process: "Dispensing Booth Activity Record" },
  { process_id: 19, process: "Autoclave Sterelization Record" },
  { process_id: 20, process: "Drain cleaning and sanitization Record" },
  { process_id: 21, process: "Breakdown / Maintenance Work Order Record" },
  {
    process_id: 22,
    process:
      "Cleaning and Disinfectant solution preparation distribution and destruction Record",
  },
  { process_id: 23, process: "Daily Verification Record" },
  { process_id: 24, process: "Daily Calibration Record" },
  { process_id: 25, process: "Balance Uses Log Book Record" },
  { process_id: 26, process: "Monthly Calibration Record" },
  { process_id: 27, process: "Sampling Booth Record" },
];

// isme UI ke hisab se process_id ko static diya hai id base pr
Process.addHook("afterSync", async () => {
  try {
    let addedCount = 0;

    for (const item of PROCESSES) {
      const existing = await Process.findOne({
        where: { process_id: item.process_id },
      });

      if (!existing) {
        await Process.create(item);
        addedCount++;
      }
    }

    console.log(
      addedCount > 0
        ? `Synced ${addedCount} new process(es)`
        : "All processes already exist"
    );
  } catch (error) {
    console.error("Error creating processes:", error);
  }
});

module.exports = Process;
