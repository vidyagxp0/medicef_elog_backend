const TempratureProcessForm = require("../models/tempratureProcessForm");
const TempratureProcessRecord = require("../models/tempratureProcessRecords");
const { sequelize } = require("../config/db");
const User = require("../models/users");
const UserRole = require("../models/userRoles");
const { Op, ValidationError, UniqueConstraintError } = require("sequelize");
const bcrypt = require("bcrypt");
const { getElogDocsUrl } = require("../middlewares/authentication");
const TemperatureRecordAuditTrail = require("../models/temperatureRecordsAuditTrail");
const Mailer = require("../middlewares/mailer");
const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");
const { v4: uuidv4 } = require("uuid");
const Process = require("../models/processes");
const EffectiveChangeAudit = require("../models/effectiveChangeAudit");

const getUserById = async (user_id) => {
  const user = await User.findOne({ where: { user_id, isActive: true } });
  return user;
};
const getUsersByIdsReviewer = async (user_ids) => {
  return await User.findAll({
    where: {
      user_id: user_ids,
      isActive: true,
    },
    attributes: ["name"],
  });
};
const parseIfString = (value, fallback = null) => {
  if (value === null || value === undefined) return fallback;

  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }

  return value;
};


// Fill tempratre record form and insert its records.
exports.InsertTempratureRecord = async (req, res) => {
  const {
    department_id,
    process_id,
    description,
    departmentName,
    compression_area,
    reviewer_id,
    reviewerData,
    approver_id,
    initiatorComment,
    esignInput,
    password,
    FormRecordsArray,
    initiatorDeclaration,
    additionalAttachment,
    area_name,
    room_id,
    instrument_id_no,
    // acceptance_temperature,
    // relative_humidity_criteria,
    acceptanceTempData,
    relHumidityData,
    additionalInfo,
    initiator_id,
    initiator_name,
    revision_of_form_id,
    parentRecordName,
    revision_justification,
  } = req.body;


  if (!description) {
    return res
      .status(400)
      .json({ error: true, message: "Description field is mandatory." });
  }

  if (!area_name) {
    return res
      .status(400)
      .json({ error: true, message: "Area name field is mandatory." });
  }

  if (!reviewer_id) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide a reviewer." });
  }

  if (!approver_id) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide an approver." });
  }
  if (!reviewerData) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide a reviewer data." });
  }
  if (!esignInput || !password) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide employee id or username and password." });
  }

  // Start a transaction
  const transaction = await sequelize.transaction();

  try {

      const isRevision =
  revision_of_form_id !== undefined &&
  revision_of_form_id !== null &&
  String(revision_of_form_id).trim() !== "";

let parentForm = null;
let revisionNumber = 0;
let selectedInitiator = null;

if (isRevision) {
  const parentFormId = Number(revision_of_form_id);

  if (!revision_justification || !String(revision_justification).trim()) {
    await transaction.rollback();
    return res.status(400).json({ error: true, message: "Revision justification is required." });
  }

  parentForm = await TempratureProcessForm.findOne({
    where: { form_id: parentFormId },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });

  if (!parentForm) {
    await transaction.rollback();
    return res.status(404).json({ error: true, message: "Parent Area Fogging form not found." });
  }

  if (parentForm.is_revision_locked) {
    await transaction.rollback();
    return res.status(400).json({ error: true, message: "Revision is already locked for this form." });
  }

  const latest = await TempratureProcessForm.findOne({
    where: { revision_of_form_id: parentForm.form_id },
    attributes: ["revision_number"],
    order: [["revision_number", "DESC"]],
    transaction,
  });
  revisionNumber = Number(latest?.revision_number || 0) + 1;

  selectedInitiator = await User.findOne({
    where: { user_id: Number(initiator_id), isActive: true },
    transaction,
  });
  if (!selectedInitiator) {
    await transaction.rollback();
    return res.status(400).json({ error: true, message: "Selected Initiator not found or inactive." });
  }
}


    const user = await User.findOne({
      where: { user_id: req.user.userId, isActive: true },
      transaction,
    });

    if (!user) {
      await transaction.rollback();
      return res
        .status(401)
        .json({ error: true, message: "Invalid e-signature." });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      await transaction.rollback();
      return res
        .status(401)
        .json({ error: true, message: "Invalid e-signature." });
    }
    const identifier = String(esignInput).trim();
    const isUsernameValid = String(user.userName ?? "") === identifier;
    const isEmployeeIDValid = String(user.employeeID ?? "") === identifier;
    if (!isUsernameValid && !isEmployeeIDValid) {
      await transaction.rollback();
      return res
        .status(401)
        .json({ error: true, message: "Invalid e-signature credentials." });
    }

    let initiatorAttachment = null;
    let additionalAttachment = null;
    const supportingDocs = {};
    
    // Process files
    req.files?.forEach((file) => {
      if (file.fieldname === "initiatorAttachment") {
        initiatorAttachment = file;
      } else if (file.fieldname === "additionalAttachment") {
        additionalAttachment = file;
      }
      //  else if (file.fieldname.startsWith("FormRecordsArray[")) {
      //   // Extract the index from the fieldname
      //   const match = file.fieldname.match(
      //     /FormRecordsArray\[(\d+)\]\[supporting_docs\]/
      //   );
      //   if (match) {
      //     const index = match[1];
      //     supportingDocs[index] = file;
      //   }
      // }
    });

    // Create new temperature record Form
    const newForm = await TempratureProcessForm.create(
      {
        department_id: department_id,
        process_id: process_id,
        initiator_id: user.user_id,
        initiator_name: user.name,
        description: description,
        status: "Opened",
        stage: 1,
        departmentName: departmentName,
        compression_area: compression_area,
        area_name:area_name,
        instrument_id_no:instrument_id_no,
        room_id:room_id,
        // acceptance_temperature: acceptance_temperature,
        // relative_humidity_criteria: relative_humidity_criteria ,
        acceptanceTempData:acceptanceTempData,
        relHumidityData:relHumidityData,
        reviewerData: reviewerData,
        reviewer_id: reviewer_id,
        approver_id: approver_id,
        initiatorAttachment: getElogDocsUrl(initiatorAttachment),
        additionalAttachment: getElogDocsUrl(additionalAttachment),
        initiatorComment: initiatorComment,
        additionalInfo: additionalInfo,
        initiator_id: isRevision ? selectedInitiator.user_id : user.user_id,
        initiator_name: isRevision ? selectedInitiator.name : user.name,
        revision_of_form_id: isRevision ? parentForm.form_id : null,
        parentRecordName: isRevision ? parentForm.parentRecordName || parentRecordName || null : null,
        revision_number: isRevision ? revisionNumber : 0,
        revision_justification: revision_justification,
      },

      { transaction }
    );

        if (isRevision) {
  await parentForm.update(
    {
      is_revision_locked: true,
      revision_requested_by: user.user_id,
      revision_requested_at: new Date(),
      revision_justification: String(revision_justification).trim(),
    },
    { transaction }
  );
}

    const auditTrailEntries = [];
    const reviewerUsers = await getUsersByIdsReviewer(reviewer_id);
    const reviewerNames = reviewerUsers.map(u => u.name).join(", ");
    const fields = {
      description,
      departmentName,
      compression_area,
      area_name,
      room_id,
      instrument_id_no,
      // acceptance_temperature,
      // relative_humidity_criteria,
      acceptanceTempData,
      relHumidityData,
      reviewer: reviewerNames,
      approver: (await getUserById(approver_id))?.name,
      initiatorComment,
      additionalInfo,
    };
    for (const [field, value] of Object.entries(fields)) {
      if (value !== undefined && value !== null && value !== "") {
        auditTrailEntries.push({
          form_id: newForm.form_id,
          field_name: field,
          previous_value: null,
          new_value: typeof value === "object" ? JSON.stringify(value) : value,
          changed_by: user.user_id,
          previous_status: "Not Applicable",
          new_status: "Opened",
          action: "Opened",
        });
      }
    }

    if (initiatorAttachment) {
      auditTrailEntries.push({
        form_id: newForm.form_id,
        field_name: "initiatorAttachment",
        previous_value: null,
        new_value: getElogDocsUrl(initiatorAttachment),
        changed_by: user.user_id,
        previous_status: "Not Applicable",
        new_status: "Opened",
        action: "Opened",
      });
    }
    if (additionalAttachment) {
      auditTrailEntries.push({
        form_id: newForm.form_id,
        field_name: "additionalAttachment",
        previous_value: null,
        new_value: getElogDocsUrl(additionalAttachment),
        changed_by: user.user_id,
        previous_status: "Not Applicable",
        new_status: "Opened",
        action: "Opened",
      });
    }

    await TemperatureRecordAuditTrail.bulkCreate(auditTrailEntries, {
      transaction,
    });

    await transaction.commit();

    return res.status(200).json({
      error: false,
      message: "E-log Created successfully",
    });
  } catch (error) {
    // Rollback the transaction in case of error
    await transaction.rollback();

    let errorMessage = "Error during creating elog";
    if (error instanceof ValidationError) {
      errorMessage = error.errors.map((e) => e.message).join(", ");
    }

    return res.status(500).json({
      error: true,
      message: `${errorMessage}: ${error}`,
    });
  }
};

// edit tempratre record elog details
exports.EditTempratureRecord = async (req, res) => {
  const {form_id} = req.params;
  const {
    process_id,
    department_id,
    description,
    departmentName,
    compression_area,
    reviewer_id,
    reviewerData,
    approver_id,
    TempratureRecords,
    esignInput,
    password,
    area_name,
    room_id,
    instrument_id_no,
    // acceptance_temperature,
    // relative_humidity_criteria,
    acceptanceTempData,
    relHumidityData,
    initiatorComment,
    initiatorDeclaration,
    additionalInfo,
  
  } = req.body;

  // Check for required fields and provide specific error messages

  console.log(req.body)
  if (!form_id) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide a form ID." });
  }  

  if (!description) {
    return res
      .status(400)
      .json({ error: true, message: "Description field is mandatory." });
  }

  if (!area_name) {
    return res
      .status(400)
      .json({ error: true, message: "Area name field is mandatory." });
  }
  
  if (!reviewer_id) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide a reviewer." });
  }

  if (!approver_id) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide an approver." });
  }

  
  if (!esignInput || !password) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide employee id or username and password." });
  }

  
    const transaction = await sequelize.transaction();

    const isEmptyAuditValue = (value) => {
  return (
    value === null ||
    value === undefined ||
    (typeof value === "string" && value.trim() === "")
  );
};

  try {
    const user = await User.findOne({
      where: { user_id: req.user.userId, isActive: true },
      transaction,
    });

    if (!user) {
      await transaction.rollback();
      return res
        .status(401)
        .json({ error: true, message: "Invalid e-signature." });
    }

    const isPasswordValid = await bcrypt.compare(password, user.password);

    if (!isPasswordValid) {
      await transaction.rollback();
      return res
        .status(401)
        .json({ error: true, message: "Invalid e-signature." });
    }
    const identifier = String(esignInput).trim();
    const isUsernameValid = String(user.userName ?? "") === identifier;
    const isEmployeeIDValid = String(user.employeeID ?? "") === identifier;
    if (!isUsernameValid && !isEmployeeIDValid) {
      await transaction.rollback();
      return res
        .status(401)
        .json({ error: true, message: "Invalid e-signature credentials." });
    }

    let initiatorAttachment = null;
    let additionalAttachment = null;
    const supportingDocs = {};

    // if(!req.files){
    req.files?.forEach((file) => {
      if (file.fieldname === "initiatorAttachment") {
        initiatorAttachment = file;
      } else if (file.fieldname === "additionalAttachment") {
        additionalAttachment = file;
      }
      //  else if (file.fieldname.startsWith("TempratureRecords[")) {
      //   // Extract the index from the fieldname
      //   const match = file.fieldname.match(
      //     /TempratureRecords\[(\d+)\]\[supporting_docs\]/
      //   );
      //   if (match) {
      //     const index = match[1];
      //     supportingDocs[index] = file;
      //   }
      // }
    });
    // }

    // Find the form by ID and lock row to serialize concurrent updates
    const form = await TempratureProcessForm.findOne({
      where: { form_id: form_id },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!form) {
      await transaction.rollback();
      return res.status(404).json({ error: true, message: "Form not found." });
    }

    // Define epsilon for float comparison
    const EPSILON = 0.000001;

    // Function to compare floats with epsilon
    const areFloatsEqual = (a, b) => Math.abs(a - b) < EPSILON;

    // Track changes for the form
    const auditTrailEntries = [];

    const effectiveAuditEntries = [];

    const fields = {
      description,
      departmentName,
      compression_area,
      area_name,
      room_id,
      instrument_id_no,
      // acceptanceTempData,
      // relHumidityData,
      // reviewer: reviewerNames,
      // approver: (await getUserById(approver_id))?.name,
      initiatorComment,
      initiatorAttachment: initiatorAttachment
        ? getElogDocsUrl(initiatorAttachment)
        : form.initiatorAttachment,
      additionalAttachment: additionalAttachment
        ? getElogDocsUrl(additionalAttachment)
        : form.additionalAttachment,
      additionalInfo,
    };


    const normalizeValue = (val) => {
      if (val === null || val === undefined) return val;

      if (Array.isArray(val)) {
        return val
          .map(normalizeValue)
          .sort((a, b) =>
            JSON.stringify(a).localeCompare(JSON.stringify(b))
          );
      }

      if (typeof val === "object") {
        return Object.keys(val)
          .sort()
          .reduce((acc, key) => {
            acc[key] = normalizeValue(val[key]);
            return acc;
          }, {});
      }

      return val;
    };

    const hasChanged = (oldVal, newVal) => {
      // number safe compare
      if (typeof oldVal === "number" && typeof newVal === "number") {
        return !areFloatsEqual(oldVal, newVal);
      }

      return JSON.stringify(normalizeValue(oldVal)) !==
        JSON.stringify(normalizeValue(newVal));
    };

  const formatAuditValue = (value) => {
    if (typeof value === "object" && value !== null) {
      return JSON.stringify(value);
    }
    return value;
    };

    const pushEffectiveAudit = (field, oldValue, newValue) => {
  if (newValue === undefined || !hasChanged(oldValue, newValue)) {
    return;
  }

  effectiveAuditEntries.push({
    form_id: form.form_id,
    process_id: form.process_id || process_id || null,
    performed_by: user.user_id,
    field_name: field,
    previous_value:
      oldValue == null
        ? null
        : String(formatAuditValue(oldValue)),
    new_value:
      newValue == null
        ? null
        : String(formatAuditValue(newValue)),
    status: "updated",
    performed_at: new Date(),
  });
};

    const dbReviewerIds = parseIfString(form?.reviewer_id, []);
    const reqReviewerIds = parseIfString(reviewer_id, []);
    if (
      reviewer_id &&
        JSON.stringify(dbReviewerIds?.sort()) !==
        JSON.stringify(reqReviewerIds?.sort())   
     ) {
      const oldReviewers = await getUsersByIdsReviewer(dbReviewerIds);
      const newReviewers = await getUsersByIdsReviewer(reqReviewerIds);

      auditTrailEntries.push({
        form_id: form.form_id,
        field_name: "reviewer",
        previous_value: oldReviewers.map(u => u.name).join(", "),
        new_value: newReviewers.map(u => u.name).join(", "),
        changed_by: user.user_id,
        previous_status: form.status,
        new_status: "Opened",
        action: "Update Elog",
      });
    }

    if (approver_id && form.approver_id !== approver_id) {
      const oldApprover = await getUserById(form.approver_id);
      const newApprover = await getUserById(approver_id);

      auditTrailEntries.push({
        form_id: form.form_id,
        field_name: "approver",
        previous_value: oldApprover?.name || "",
        new_value: newApprover?.name || "",
        changed_by: user.user_id,
        previous_status: form.status,
        new_status: "Opened",
        action: "Update Elog",
      });
    }
    // ===== acceptanceTempData DIFF =====
    const dbAcceptanceTemp = parseIfString(form.acceptanceTempData, {});
    const reqAcceptanceTemp = parseIfString(acceptanceTempData, {});

    if (
      JSON.stringify(normalizeValue(dbAcceptanceTemp)) !==
      JSON.stringify(normalizeValue(reqAcceptanceTemp))
    ) {
      auditTrailEntries.push({
        form_id: form.form_id,
        field_name: "acceptanceTempData",
        previous_value: JSON.stringify(dbAcceptanceTemp),
        new_value: JSON.stringify(reqAcceptanceTemp),
        changed_by: user.user_id,
        previous_status: form.status,
        new_status: form.status,
        action: "Update Elog",
      });
    }

    // ===== relHumidityData DIFF =====
    const dbRelHumidity = parseIfString(form.relHumidityData, {});
    const reqRelHumidity = parseIfString(relHumidityData, {});

    if (
      JSON.stringify(normalizeValue(dbRelHumidity)) !==
      JSON.stringify(normalizeValue(reqRelHumidity))
    ) {
      auditTrailEntries.push({
        form_id: form.form_id,
        field_name: "relHumidityData",
        previous_value: JSON.stringify(dbRelHumidity),
        new_value: JSON.stringify(reqRelHumidity),
        changed_by: user.user_id,
        previous_status: form.status,
        new_status: form.status,
        action: "Update Elog",
      });
    }

    // Department ID
pushEffectiveAudit(
  "department_id",
  form.department_id,
  department_id
);

// Reviewer IDs
pushEffectiveAudit(
  "reviewer_id",
  dbReviewerIds,
  reqReviewerIds
);

// Reviewer data
pushEffectiveAudit(
  "reviewerData",
  form.reviewerData,
  reviewerData
);

// Approver ID
pushEffectiveAudit(
  "approver_id",
  form.approver_id,
  approver_id
);

// Acceptance Temperature Data
pushEffectiveAudit(
  "acceptanceTempData",
  dbAcceptanceTemp,
  reqAcceptanceTemp
);

// Relative Humidity Data
pushEffectiveAudit(
  "relHumidityData",
  dbRelHumidity,
  reqRelHumidity
);


    for (const [field, newValue] of Object.entries(fields)) {
      const oldValue = form[field];

      if (newValue !== undefined && hasChanged(oldValue, newValue)) {
        auditTrailEntries.push({
          form_id: form.form_id,
          field_name: field,
          previous_value: formatAuditValue(oldValue) || null,
          new_value: formatAuditValue(newValue),
          changed_by: user.user_id,
          previous_status: form.status,
          new_status: form.status,
          action: "Update Elog",
        });
         pushEffectiveAudit(field, oldValue, newValue);
      }
    }


    // Update the form details
    await form.update(
      {
        department_id,
        description,
        departmentName,
        compression_area,
        area_name,
        room_id,
        instrument_id_no,
        // acceptance_temperature,
        // relative_humidity_criteria,
        acceptanceTempData,
        relHumidityData,
        reviewer_id,
        reviewerData,
        approver_id,
        initiatorAttachment: initiatorAttachment
        ? getElogDocsUrl(initiatorAttachment)
        : form.initiatorAttachment,
        additionalAttachment: additionalAttachment
        ? getElogDocsUrl(additionalAttachment)
        : form.additionalAttachment,
        initiatorComment,
        additionalInfo,
      },
      { transaction }
    );

// Update / Create Temperature Records (NO DELETE)

        if (Array.isArray(TempratureRecords) && TempratureRecords.length > 0) {
          const seenNewUniqueIds = new Set();

          for (const record of TempratureRecords) {

            if (record.record_id) {

                // Step 1: Fetch existing record from database
          const existingRecord = await TempratureProcessRecord.findOne({
            where: {
              record_id: record.record_id,
              form_id: form_id,
            },
            transaction,
          });

          if (!existingRecord) {
            throw new Error(`Temperature record not found: ${record.record_id}`);
          }

  // Step 2: Incoming updated values
          const recordFields = {
            time: record.time,
            date: record.date,
            min_temprature_record: record.min_temprature_record,
            max_temprature_record: record.max_temprature_record,
            humidity_record: record.humidity_record,
            remarks: record.remarks,
            done_by: record.done_by,
            reviewed_by: record?.reviewed_by,
            approved_by: record?.approved_by,
            checked_at: record?.checked_at,
          };

  // Step 3: Compare old and new values
          for (const [field, newValue] of Object.entries(recordFields)) {

            const oldValue = existingRecord[field];

            if (newValue !== undefined && hasChanged(oldValue, newValue)) {

              effectiveAuditEntries.push({
                form_id: form.form_id,
                process_id: form.process_id || process_id || null,
                performed_by: user.user_id,
                field_name: `${field}`,
                previous_value:
                  oldValue == null
                    ? null
                    : String(formatAuditValue(oldValue)),
                new_value:
                  newValue == null
                    ? null
                    : String(formatAuditValue(newValue)),
                status: "updated",
                performed_at: new Date(),
              });

            }
          }

            // UPDATE existing row
            await TempratureProcessRecord.update(
              {
                time: record.time,
                date: record.date,
                min_temprature_record: record.min_temprature_record,
                max_temprature_record: record.max_temprature_record,
                humidity_record: record.humidity_record,
                remarks: record.remarks,
                done_by: record.done_by,
                reviewed_by: record?.reviewed_by,
                approved_by: record?.approved_by,
                checked_at: record?.checked_at,
              },
              {
                where: {
                  record_id: record.record_id,
                  form_id: form_id,
                },
                transaction,
              }
            );

          } 
       else {
          // CREATE only new row (with duplicate / retry protection)
          const incomingUniqueId = String(record?.unique_id ?? "").trim();

          if (!incomingUniqueId) {
            await transaction.rollback();
            return res.status(400).json({
              error: true,
              message: "Record unique_id is required for new entries.",
            });
          }

          if (seenNewUniqueIds.has(incomingUniqueId)) {
            continue;
          }
          seenNewUniqueIds.add(incomingUniqueId);

          const existingByUniqueId = await TempratureProcessRecord.findOne({
            where: {
              form_id: form_id,
              unique_id: incomingUniqueId,
            },
            transaction,
          });

          if (existingByUniqueId) {
            const normalizeStr = (v) => String(v ?? "").trim();
            const isExactDuplicate =
              normalizeStr(existingByUniqueId.date) === normalizeStr(record?.date) &&
              normalizeStr(existingByUniqueId.time) === normalizeStr(record?.time) &&
              normalizeStr(existingByUniqueId.min_temprature_record) === normalizeStr(record?.min_temprature_record) &&
              normalizeStr(existingByUniqueId.max_temprature_record) === normalizeStr(record?.max_temprature_record) &&
              normalizeStr(existingByUniqueId.humidity_record) === normalizeStr(record?.humidity_record);

            if (isExactDuplicate) {
              // Idempotent skip for duplicate submit / retry
              continue;
            }

            await transaction.rollback();
            return res.status(409).json({
              error: true,
              message: `Duplicate Unique ID (${incomingUniqueId}) already exists with different data. Please refresh and try again.`,
            });
          }

          const newRecordData = {
            form_id: form_id,
            unique_id: incomingUniqueId,
            time: record?.time,
            date: record?.date,
            min_temprature_record: record.min_temprature_record,
            max_temprature_record: record.max_temprature_record,
            humidity_record: record?.humidity_record,
            remarks: record?.remarks,
            done_by: record?.done_by,
            reviewed_by: record?.reviewed_by,
            approved_by: record?.approved_by,
            checked_at: record?.checked_at,
            done_by_id: req.user.userId, 
          };

  // Create record and get generated record_id
          const createdRecord = await TempratureProcessRecord.create(
            { ...newRecordData },
            { transaction }
          );

  // Create audit entries for newly created record
            for (const [field, newValue] of Object.entries(newRecordData)) {

              if (field === "form_id" || isEmptyAuditValue(newValue)) {
                    continue;
                  }

              effectiveAuditEntries.push({
                form_id: form.form_id,
                process_id: form.process_id || process_id || null,
                performed_by: user.user_id,
                field_name: `${field}`,
                previous_value: null,
                new_value: String(formatAuditValue(newValue)),
                status: "created",
                performed_at: new Date(),
              });

            }
          }
        }
      }

      await TemperatureRecordAuditTrail.bulkCreate(auditTrailEntries, {
        transaction,
      });
if (effectiveAuditEntries.length > 0) {
  await EffectiveChangeAudit.bulkCreate(
    effectiveAuditEntries,
    { transaction }
  );
}

    await transaction.commit();

    return res.status(200).json({
      error: false,
      message: "E-log Updated successfully",
    });
  } catch (error) {
    await transaction.rollback();

    if (error instanceof UniqueConstraintError) {
      return res.status(409).json({
        error: true,
        message: "Duplicate record detected for this Unique ID. Please refresh and try again.",
      });
    }

    let errorMessage = "Error during updating elog";
    if (error instanceof ValidationError) {
      errorMessage = error.errors.map((e) => e.message).join(", ");
    }

    return res.status(500).json({
      error: true,
      message: `${errorMessage}: ${error.message}`,
    });
  }
};

//get a tempratre record elog by id
exports.GetTempratureRecordElog = async (req, res) => {
  const form_id = req.params.id;

  if (!form_id) {
    return res
      .status(400)
      .json({ error: true, message: "Please provide a form ID." });
  }

  TempratureProcessForm.findOne({
    where: {
      form_id: form_id,
    },
    include: [
      {
        model: TempratureProcessRecord,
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
      res.status(400).json({
        error: true,
        message: error.message,
      });
    });
};

//get all the tempratre record elogs
exports.GetAllTempratureRecordElog = async (req, res) => {
  TempratureProcessForm.findAll({
    include: [
      {
        model: TempratureProcessRecord,
      },
      {
        model: User,
        as: "tpreviewer", // Use the consistent alias 'reviewer'
        attributes: ["user_id", "name"], // Specify which user attributes to fetch (optional)
      },
      {
        model: User,
        as: "tpapprover", // Use the consistent alias 'approver'
        attributes: ["user_id", "name"], // Specify which user attributes to fetch (optional)
      },
    ],
    order: [["form_id", "DESC"]],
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

exports.getAuditTrailForAnElog = async (req, res) => {
  try {
    // Extract form_id from request parameters
    const formId = req.params.id;

    // Check if form_id is provided
    if (!formId) {
      return res
        .status(400)
        .json({ error: true, message: "Form ID is required." });
    }

    // Find all audit trail entries for the given form_id
    const auditTrail = await TemperatureRecordAuditTrail.findAll({
      where: { form_id: formId },
      include: {
        model: User,
        attributes: ["user_id", "name"],
      },
      order: [["auditTrail_id", "DESC"]],
    });

    if (!auditTrail || auditTrail.length === 0) {
      return res.status(404).json({
        error: true,
        message: "No audit trail found for the given form ID.",
      });
    }

    return res.status(200).json({ error: false, auditTrail });
  } catch (error) {
    return res.status(500).json({
      error: true,
      message: `Error retrieving audit trail: ${error.message}`,
    });
  }
};

exports.generateReport = async (req, res) => {
  try {
    let reportData = req.body.reportData;

    const date = new Date();
    const formattedDate = date.toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false, // Specify using 24-hour format
    });

    // Render HTML using EJS template
    const html = await new Promise((resolve, reject) => {
      res.render("tp_report", { reportData }, (err, html) => {
        if (err) return reject(err);
        resolve(html);
      });
    });

    const browser = await puppeteer.launch({
      headless: true,
      timeout: 120000, // 2 minutes
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const page = await browser.newPage();
    const logoPath = path.join(__dirname, "../public/vidyalogo.png.png");
    const logoBase64 = fs.readFileSync(logoPath).toString("base64");
    const logoDataUri = `data:image/png;base64,${logoBase64}`;

    const user = await getUserById(req.user.userId);

    // Set HTML content
    await page.setContent(html, { waitUntil: "networkidle0" });

    // Generate PDF
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "header",
          { reportData: reportData, logoDataUri: logoDataUri },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          }
        );
      }),

      footerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "footer",
          { userName: user?.name, date: formattedDate },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          }
        );
      }),

      margin: {
        top: "120px",
        bottom: "60px",
        right: "30px",
        left: "30px",
      },
    });

    // Close the browser
    await browser.close();

    // Set response headers and send PDF
    res.set("Content-Type", "application/pdf");
    res.send(pdf);
  } catch (error) {
    console.error("Error generating PDF:", error);
    return res
      .status(500)
      .json({ error: true, message: `Error generating PDF: ${error.message}` });
  }
};

const removeHtmlTags = (htmlString) => {
  return htmlString.replace(/<\/?[^>]+(>|$)/g, ""); // Removes all tags
};
exports.chatByPdf = async (req, res) => {
  try {
    const { form_id } = req.params;
    const formData = await TempratureProcessForm.findOne({
      where: { form_id },
      include: [
        {
          model: Process,
        },
        {
          model: User,
          as: "approver",
        }
      ],
    });

    if (!formData) {
      return res.status(404).json({ error: true, message: "Form not found" });
    }

        // Sequelize → Plain JS object
    const formJson = formData.toJSON();
    const reportData = formJson;

    const safeParse = (data) => {
      try {
        return typeof data === "string" ? JSON.parse(data) : data;
      } catch {
        return null;
      }
    };

    reportData.reviewerData = safeParse(reportData.reviewerData);
    reportData.acceptanceTempData = safeParse(reportData.acceptanceTempData);
    reportData.relHumidityData = safeParse(reportData.relHumidityData);

    reportData.description = removeHtmlTags(reportData.description);

    const date = new Date();
    const formattedDate = date.toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false, // Specify using 24-hour format
    });

    // Render HTML using EJS template
    const html = await new Promise((resolve, reject) => {
      req.app.render("tp_report", { reportData }, (err, html) => {
        if (err) return reject(err);
        resolve(html);
      });
    });

    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const page = await browser.newPage();
    const logoPath = path.join(__dirname, "../public/medicef_logo.png.png");
    const logoBase64 = fs.readFileSync(logoPath).toString("base64");
    const logoDataUri = `data:image/png;base64,${logoBase64}`;

    const user = await getUserById(req.user.userId);

    // Set HTML content
    await page.setContent(html, { waitUntil: "networkidle0" });

    // Generate PDF
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "header",
          { reportData: reportData, logoDataUri: logoDataUri },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          }
        );
      }),

      footerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "footer",
          { userName: user?.name, date: formattedDate },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          }
        );
      }),
      margin: {
        top: "130px",
        right: "15px",
        bottom: "50px",
        left: "15px",
      },
    });

    // Close the browser
    await browser.close();
    const uniqueId = uuidv4();

    const filePath = path.resolve("public", `Elog_Report_${uniqueId}.pdf`);
    fs.writeFileSync(filePath, pdf);

    res.status(200).json({ filename: `Elog_Report_${uniqueId}.pdf` });
  } catch (error) {
    console.error("Error generating PDF:", error);
    return res
      .status(500)
      .json({ error: true, message: `Error generating PDF: ${error.message}` });
  }
};
exports.viewReport = async (req, res) => {
  try {
    const { form_id } = req.params;
    const formData = await TempratureProcessForm.findOne({
      where: { form_id },
      include: [
        {
          model: Process,
        },
        {
          model: User,
          as: "approver",
        }
      ],
    });

    if (!formData) {
      return res.status(404).json({ error: true, message: "Form not found" });
    }

    // Sequelize → Plain JS object
    const formJson = formData.toJSON();

    const reportData = formJson;
    // Render HTML using EJS template
    req.app.render("tp_report", { reportData }, (err, html) => {
      if (err) {
        console.error("Error rendering HTML:", err);
        return res.status(500).send("Error rendering HTML", err);
      }
      res.send(html);
    });
  } catch (error) {
    console.error("Error generating PDF:", error);
    return res
      .status(500)
      .json({ error: true, message: `Error generating PDF: ${error.message}` });
  }
};

exports.effetiveChatByPdf = async (req, res) => {
  try {

const { form_id } = req.params;
const { fromDate, toDate } = req.body;

if (!form_id) {
  return res.status(400).json({ error: true, message: "Form Id Required" });
}

      let recordWhere = {};

      if (fromDate && toDate) {
        // fromDate, toDate expected in 'YYYY/MM/DD'
        const [fy, fm, fd] = fromDate.split("/"); 
        const [ty, tm, td] = toDate.split("/");
        

        // create Date objects
        const from = new Date(fy, fm - 1, fd); // monthIndex = month - 1
        const to = new Date(ty, tm - 1, td);
        recordWhere.date = {
          [Op.between]: [from, to],
        };
      }

    const formData = await TempratureProcessForm.findOne({
      where: { form_id },
      include: [
        {
          model: TempratureProcessRecord,
          where: recordWhere, // directly use literal or undefined
          required: false,
          separate: true,
          // order: [["date", "ASC"], ["time", "ASC"]],
        },
        { model: Process },
      ],
    });


    if (!formData) {
      return res.status(404).json({ error: true, message: "Form not found" });
    }

    // Sequelize → Plain JS object
    const formJson = formData.toJSON();

    const reportData = formJson;
    const safeParse = (data) => {
      try {
        return typeof data === "string" ? JSON.parse(data) : data;
      } catch {
        return null;
      }
    };

    reportData.reviewerData = safeParse(reportData.reviewerData);
    reportData.acceptanceTempData = safeParse(reportData.acceptanceTempData);
    reportData.relHumidityData = safeParse(reportData.relHumidityData);
    reportData.description = removeHtmlTags(reportData.description);
    reportData.addtionalInfo = reportData?.addtionalInfo
      ? removeHtmlTags(reportData?.addtionalInfo)
      : "Not Applicable";
      
    const date = new Date();
    const formattedDate = date.toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false, // Specify using 24-hour format
    });

    // Render HTML using EJS template
    const html = await new Promise((resolve, reject) => {
      req.app.render("effectiveTPReport", { reportData }, (err, html) => {
        if (err) return reject(err);
        resolve(html);
      });
    });

    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const page = await browser.newPage();
    const logoPath = path.join(__dirname, "../public/medicef_logo.png.png");
    const logoBase64 = fs.readFileSync(logoPath).toString("base64");
    const logoDataUri = `data:image/png;base64,${logoBase64}`;

    const user = await getUserById(req.user.userId);

    // Set HTML content
    await page.setContent(html, { waitUntil: "networkidle0" });

    // Generate PDF
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "header",
          { reportData: reportData, logoDataUri: logoDataUri },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          }
        );
      }),

      footerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "footer",
          { userName: user?.name, date: formattedDate },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          }
        );
      }),
      margin: {
        top: "130px",
        right: "15px",
        bottom: "50px",
        left: "15px",
      },
    });

    // Close the browser
    await browser.close();
    const uniqueId = uuidv4();

    const filePath = path.resolve("public", `TR_Elog_Report_${uniqueId}.pdf`);
    fs.writeFileSync(filePath, pdf);

    res.status(200).json({ filename: `TR_Elog_Report_${uniqueId}.pdf` });
  } catch (error) {
    console.error("Error generating PDF:", error);
    return res
      .status(500)
      .json({ error: true, message: `Error generating PDF: ${error.message}` });
  }
};
exports.effetiveViewReport = async (req, res) => {
  try {
    let reportData = req.body.reportData;
    // Render HTML using EJS template
    req.app.render("effectiveTPReport", { reportData }, (err, html) => {
      if (err) {
        console.error("Error rendering HTML:", err);
        return res.status(500).send("Error rendering HTML", err);
      }
      res.send(html);
    });
  } catch (error) {
    console.error("Error generating PDF:", error);
    return res
      .status(500)
      .json({ error: true, message: `Error generating PDF: ${error.message}` });
  }
};

exports.blankReport = async (req, res) => {
  try {
    const reportData = req.body.reportData;
    const formId = req.params.form_id;

    const date = new Date();
    const formattedDate = date.toLocaleString("en-US", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false, // Specify using 24-hour format
    });

    const blankRows = Array(reportData?.blankRows);

    const data = reportData?.temprature_record?.map((record) => ({
      unique_id: record?.unique_id || "",
      time: record?.time || "",
      date: record?.date || "",
      min_temprature_record: record?.min_temprature_record || "",
      max_temprature_record: record?.max_temprature_record || "",
      humidity_record: record?.humidity_record || "",
      remarks: record?.remarks || "",
      done_by: record?.done_by || "",
      reviewed_by: record?.reviewed_by || "",
      approved_by: record?.approved_by ||"",
      supporting_docs: record?.supporting_docs || "",
    }));

    const arrayData = [...data, ...blankRows];
    // Render HTML using EJS template
    const html = await new Promise((resolve, reject) => {
      req.app.render("blankTPReport", { arrayData }, (err, html) => {
        if (err) return reject(err);
        resolve(html);
      });
    });

    const browser = await puppeteer.launch({
      headless: true,
      args: ["--no-sandbox", "--disable-setuid-sandbox"],
    });

    const page = await browser.newPage();
    const logoPath = path.join(__dirname, "../public/vidyalogo.png.png");
    const logoBase64 = fs.readFileSync(logoPath).toString("base64");
    const logoDataUri = `data:image/png;base64,${logoBase64}`;

    const user = await getUserById(req.user.userId);

    // Set HTML content
    await page.setContent(html, { waitUntil: "networkidle0" });

    // Generate PDF
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "header",
          { reportData: reportData, logoDataUri: logoDataUri },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          }
        );
      }),

      footerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "footer",
          { userName: user?.name, date: formattedDate },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          }
        );
      }),
      margin: {
        top: "145px",
        // right: "50px",
        bottom: "50px",
        // left: "50px",
      },
    });

    // Close the browser
    await browser.close();

    const filePath = path.resolve("public", `TP_Elog_Report_${formId}.pdf`);
    fs.writeFileSync(filePath, pdf);

    res.status(200).json({ filename: `TP_Elog_Report_${formId}.pdf` });
  } catch (error) {
    console.error("Error generating PDF:", error);
    return res
      .status(500)
      .json({ error: true, message: `Error generating PDF: ${error.message}` });
  }
};
