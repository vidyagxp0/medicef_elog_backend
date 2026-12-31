const { sequelize } = require("../config/db");
const User = require("../models/users");
const { ValidationError, UniqueConstraintError } = require("sequelize");
const bcrypt = require("bcrypt");
const { getElogDocsUrl } = require("../middlewares/authentication");
const puppeteer = require("puppeteer");
const fs = require("fs");
const path = require("path");
const { sendEmail } = require("../utils/mailer");
const { v4: uuidv4 } = require("uuid");
const DrainCleaningForm = require("../models/drainCleaningForm");
const DrainCleaningRecord = require("../models/drainCleaningRecord");
const DrainCleaningAuditTrail = require("../models/drainCleaningAuditTrail");
const Process = require("../models/processes");
const { Op, fn, col, where, literal } = require("sequelize");
const EffectiveChangeAudit = require('../models/effectiveChangeAudit')
const { checkDuplicateByUniqueId } = require("../utils/preventDuplicateRecord");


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
    } catch (e) {
      return fallback;
    }
  }

  return value;
};

// Fill Lab Assay Sample form and insert its records.
exports.InsertDrainCleaning = async (req, res) => {
  const {
    department_id,
    process_id,
    description,
    departmentName,
    area_name,
    room_id,
    fiscal_year,
    reviewer_id,
    reviewerData,
    approver_id,
    initiatorComment,
    esignInput,
    password,
    FormRecordsArray,
    initiatorDeclaration,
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
    return res.status(400).json({
      error: true,
      message: "Please provide employee id or username and password.",
    });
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

  parentForm = await DrainCleaningForm.findOne({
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

  const latest = await DrainCleaningForm.findOne({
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
    });

    const getCurrentFiscalYear = () => {
      const now = new Date();
      const currentYear = now.getFullYear();
      const currentMonth = now.getMonth() + 1;
      if (currentMonth >= 4) {
        return `${currentYear}-${currentYear + 1}`;
      } else {
        return `${currentYear - 1}-${currentYear}`;
      }
    };

    const effectiveFiscalYear =
      fiscal_year && fiscal_year.trim() !== ""
        ? fiscal_year
        : getCurrentFiscalYear();

    // Create new Disinfectant Stock Form
    const newForm = await DrainCleaningForm.create(
      {
        department_id: department_id,
        process_id: process_id,
        initiator_id: user.user_id,
        initiator_name: user.name,
        description: description,
        status: "Opened",
        stage: 1,
        departmentName: departmentName,
        reviewerData: reviewerData,
        reviewer_id: reviewer_id,
        approver_id: approver_id,
        initiatorAttachment: getElogDocsUrl(initiatorAttachment),
        additionalAttachment: getElogDocsUrl(additionalAttachment),
        initiatorComment: initiatorComment,
        additionalInfo: additionalInfo,
        area_name: area_name,
        room_id: room_id,
        fiscal_year: effectiveFiscalYear,
        initiator_id: isRevision ? selectedInitiator.user_id : user.user_id,
        initiator_name: isRevision ? selectedInitiator.name : user.name,
        revision_of_form_id: isRevision ? parentForm.form_id : null,
        parentRecordName: isRevision ? parentForm.parentRecordName || parentRecordName || null : null,
        revision_number: isRevision ? revisionNumber : 0,
        revision_justification: revision_justification,
      },

      { transaction },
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
    const reviewerNames = reviewerUsers.map((u) => u.name).join(", ");

    const fields = {
      description,
      departmentName,
      area_name,
      room_id,
      fiscal_year: effectiveFiscalYear,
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
          performed_by: user.user_id,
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
        performed_by: user.user_id,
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
        performed_by: user.user_id,
        previous_status: "Not Applicable",
        new_status: "Opened",
        declaration: initiatorDeclaration,
        action: "Opened",
      });
    }

    if (Array.isArray(FormRecordsArray) && FormRecordsArray.length > 0) {
      const formRecords = FormRecordsArray.map((record, index) => ({
        form_id: newForm?.form_id,
        unique_id: record?.unique_id,
        date: record?.date,
        time: record?.time,
        cleaning_agent: record?.cleaning_agent,
        disinfectant_used: record?.disinfectant_used,
        sanitizer_used: record?.sanitizer_used,
        drain_id: record?.drain_id,
        done_by: record?.done_by,
        checked_by: record?.checked_by,
        reviewed_by: record?.reviewed_by,
        remarks: record?.remarks,
      }));

      formRecords.forEach((record, index) => {
        auditTrailEntries.push({
          form_id: newForm.form_id,
          field_name: "Unique Id",
          previous_value: null,
          new_value: record.unique_id || "",
          performed_by: user.user_id,
          previous_status: "Not Applicable",
          new_status: "Opened",
          action: "Opened",
        });

        auditTrailEntries.push({
          form_id: newForm.form_id,
          field_name: "Remarks",
          previous_value: null,
          new_value: record.remarks,
          performed_by: user.user_id,
          previous_status: "Not Applicable",
          new_status: "Opened",
          action: "Opened",
        });
        auditTrailEntries.push({
          form_id: newForm.form_id,
          field_name: "CheckedBy",
          previous_value: null,
          new_value: record.checked_by,
          performed_by: user.user_id,
          previous_status: "Not Applicable",
          new_status: "Opened",
          action: "Opened",
        });
        if (supportingDocs[index]) {
          auditTrailEntries.push({
            form_id: newForm.form_id,
            field_name: "SupportingDocs",
            previous_value: null,
            new_value: getElogDocsUrl(supportingDocs),
            performed_by: user.user_id,
            previous_status: "Not Applicable",
            new_status: "Opened",
            action: "Opened",
          });
        }
      });
    }

    const auditEntriesWithChangedBy = auditTrailEntries.map((entry) => ({
      ...entry,
      changed_by: user.user_id,
    }));  

    await DrainCleaningAuditTrail.bulkCreate(auditEntriesWithChangedBy, {
      transaction,
    });

    await transaction.commit();
    return res.status(200).json({
      error: false,
      message: "E-log Created successfully",
    });
  } catch (error) {
    await transaction.rollback();

    let errorMessage = "Error during creating elog";
    if (error instanceof ValidationError) {
      errorMessage = error.errors.map((e) => e.message).join(", ");
    }

    return res.status(500).json({
      error: true,
      message: `${errorMessage}: ${error.message}`,
    });
  }
};

exports.EditDrainCleaning = async (req, res) => {



  const {
    department_id,
    description,
    departmentName,
    area_name,
    room_id,
    fiscal_year,
    reviewerData,
    reviewer_id,
    approver_id,
    DrainCleaningRecords,
    deletedDrainRowIds,
    esignInput,
    password,
    initiatorComment,
    additionalInfo,
  } = req.body;
  const process_id=req.body.Process.process_id;
  const { form_id } = req.params;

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

const normalizeTime = (value) => {
  if (value === null || value === undefined || value === "") {
    return value;
  }

  return String(value).trim().slice(0, 8).padEnd(8, ":00");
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

    req.files?.forEach((file) => {
      if (file.fieldname === "initiatorAttachment") {
        initiatorAttachment = file;
      } else if (file.fieldname === "additionalAttachment") {
        additionalAttachment = file;
      }
    });

    const form = await DrainCleaningForm.findOne({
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
    const fields = {
      description,
      departmentName,
      initiatorComment,
      area_name,
      room_id,
      fiscal_year: fiscal_year !== undefined ? fiscal_year : form.fiscal_year,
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
          .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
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

      return (
        JSON.stringify(normalizeValue(oldVal)) !==
        JSON.stringify(normalizeValue(newVal))
      );
    };

    const formatAuditValue = (value) => {
      if (typeof value === "object" && value !== null) {
        return JSON.stringify(value);
      }
      return value;
    };

    const dbReviewerIds = parseIfString(form.reviewer_id, []);
    const reqReviewerIds = parseIfString(reviewer_id, []);

    if (
      JSON.stringify(dbReviewerIds.sort()) !==
      JSON.stringify(reqReviewerIds.sort())
    ) {
      const oldReviewers = await getUsersByIdsReviewer(dbReviewerIds);
      const newReviewers = await getUsersByIdsReviewer(reqReviewerIds);

      auditTrailEntries.push({
        form_id: form.form_id,
        field_name: "reviewer",
        previous_value: oldReviewers?.map((u) => u.name).join(", "),
        new_value: newReviewers?.map((u) => u.name).join(", "),
        performed_by: user.user_id,
        previous_status: form.status,
        new_status: form.status,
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
        performed_by: user.user_id,
        previous_status: form.status,
        new_status: form.status,
        action: "Update Elog",
      });
    }

    for (const [field, newValue] of Object.entries(fields)) {
      const oldValue = form[field];

      if (newValue !== undefined && hasChanged(oldValue, newValue)) {
        auditTrailEntries.push({
          form_id: form.form_id,
          field_name: field,
          previous_value: formatAuditValue(oldValue) || null,
          new_value: formatAuditValue(newValue),
          performed_by: user.user_id,
          previous_status: form.status,
          new_status: form.status,
          action: "Update Elog",
        });
      }
    }
       // Removed Drain ID rows from the database
    const rowsToDelete = parseIfString(deletedDrainRowIds, []);

    if (Array.isArray(rowsToDelete) && rowsToDelete.length > 0) {
      const validRowIds = rowsToDelete
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0);

      if (validRowIds.length > 0) {
        await DrainCleaningRecord.destroy({
          where: {
            form_id: form_id,
            row_id: {
              [Op.in]: validRowIds,
            },
          },
          transaction,
        });
      }
    }

    // Update the form details
    await form.update(
      {
        department_id,
        description,
        departmentName,
        area_name,
        room_id,
        fiscal_year: fiscal_year !== undefined ? fiscal_year : form.fiscal_year,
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
      { transaction },
    );

    // Update / Create Drain Cleaning Records (NO DELETE)
    
    // Update / Create Drain Cleaning Records (NO DELETE)

    if (
      Array.isArray(DrainCleaningRecords) &&
      DrainCleaningRecords.length > 0
    ) {
      const seenNewUniqueIds = new Set();
      for (const record of DrainCleaningRecords) {
        const updateData = {
          unique_id: record?.unique_id,
          date: record?.date,
          by: record?.by,
          checked: record?.checked,
          day: record?.day,
          month:
            record?.month !== undefined ? record.month : undefined,
          year:
            record?.year !== undefined ? record.year : undefined,
          month_name: record?.month_name,
          role: record?.role,
          row_id: record?.row_id,
          row_label: record?.row_label,
          status: record?.status,
          time: record?.time,
          drain_id: record?.drain_id,
          done_by: record?.done_by,
          checked_by: record?.checked_by,
          reviewed_by: record?.reviewed_by,
          verified_by: record?.verified_by,
          remarks: record?.remarks,
        };

        const toAuditValue = (value) => {
          if (value === null || value === undefined) return null;

          if (typeof value === "object") {
            return JSON.stringify(value);
          }

          return String(value);
        };

        let existingRecord = null;

        // Find record by record_id first
        if (record.record_id) {
          existingRecord = await DrainCleaningRecord.findOne({
            where: {
              record_id: record.record_id,
              form_id: form_id,
            },
            transaction,
          });
        } else if (
          record.row_id !== undefined &&
          record.row_id !== null &&
          record.day !== undefined &&
          record.day !== null
        ) {
          // Otherwise, find using row_id + day + optional month/year
          const matchWhere = {
            form_id: form_id,
            row_id: record.row_id,
            day: record.day,
          };

          if (record.month !== undefined && record.month !== null) {
            matchWhere.month = record.month;
          }

          if (record.year !== undefined && record.year !== null) {
            matchWhere.year = record.year;
          }

          existingRecord = await DrainCleaningRecord.findOne({
            where: matchWhere,
            transaction,
          });
        }

        if (existingRecord) {
          // UPDATE existing record
          const changedFields = Object.keys(updateData).filter((field) => {

          if (
            (field === "month" || field === "year") &&
            updateData[field] === undefined
          ) {
            return false;
          }

          if (updateData[field] === undefined) {
            return false;
          }

          let oldValue = existingRecord.get(field);
          let newValue = updateData[field];

          // Normalize time before comparison
          if (field === "time") {
            oldValue = normalizeTime(oldValue);
            newValue = normalizeTime(newValue);
          }

          return (
            toAuditValue(oldValue) !== toAuditValue(newValue)
          );
        });

                  // Save audit entries only for changed fields
                  if (changedFields.length > 0) {
                    await EffectiveChangeAudit.bulkCreate(
                      changedFields.map((field) => ({
                        form_id: form_id,
                        performed_by: user.user_id,
                        changed_by: user.user_id,
                        field_name: field,
                        previous_value:
                          toAuditValue(existingRecord.get(field)),
                        new_value: toAuditValue(updateData[field]) ?? "null",
                        status: "updated",
                        process_id:process_id
                      })),
                      { transaction }
                    );
                  }

                  // Do not overwrite month/year when not provided
                  const dataToUpdate = { ...updateData };

                  if (dataToUpdate.month === undefined) {
                    delete dataToUpdate.month;
                  }

                  if (dataToUpdate.year === undefined) {
                    delete dataToUpdate.year;
                  }

                  await existingRecord.update(dataToUpdate, { transaction });
                } 
              else {
          // CREATE a new record
          const createData = {
            ...updateData,
            form_id: form_id,
            done_by_id: req.user.userId 
          };

          const incomingUniqueId = String(createData?.unique_id ?? "").trim();
          const hasGridKey =
            createData.row_id !== undefined &&
            createData.row_id !== null &&
            createData.day !== undefined &&
            createData.day !== null;

          if (incomingUniqueId) {
            if (seenNewUniqueIds.has(incomingUniqueId)) {
              continue;
            }
            const dupCheck = await checkDuplicateByUniqueId({
              Model: DrainCleaningRecord,
              form_id: form_id,
              unique_id: incomingUniqueId,
              newRecordData: createData,
              transaction,
            });
            if (dupCheck.action === "bad_request") {
              await transaction.rollback();
              return res.status(400).json({ error: true, message: dupCheck.message });
            }
            if (dupCheck.action === "skip") {
              seenNewUniqueIds.add(dupCheck.unique_id);
              continue;
            }
            if (dupCheck.action === "conflict") {
              await transaction.rollback();
              return res.status(409).json({ error: true, message: dupCheck.message });
            }
            seenNewUniqueIds.add(dupCheck.unique_id);
            createData.unique_id = dupCheck.unique_id;
          } else if (hasGridKey) {
            const gridKey = `${createData.row_id}_${createData.day}_${createData.month ?? ""}_${createData.year ?? ""}`;
            if (seenNewUniqueIds.has(gridKey)) {
              continue;
            }
            seenNewUniqueIds.add(gridKey);
          } else {
            await transaction.rollback();
            return res.status(400).json({
              error: true,
              message: "Record unique_id or row_id/day is required for new entries.",
            });
          }
          const newRecord = await DrainCleaningRecord.create(
            createData,
            { transaction }
          );

          // Audit all fields of the newly created record
          const auditFields = Object.keys(updateData);

          // Skip null, undefined and empty values
          const auditEntries = auditFields
            .filter((field) => {
              const value = newRecord.get(field);
              return !isEmptyAuditValue(value);
            })
            .map((field) => {
              const value = newRecord.get(field);

              return {
                form_id: form_id,
                performed_by: user.user_id,
                changed_by: user.user_id, 
                field_name: field,
                previous_value: null,
                new_value: toAuditValue(value),
                status: "created",
                process_id: process_id,
                performed_at: new Date(),
              };
            });

          if (auditEntries.length > 0) {
            await EffectiveChangeAudit.bulkCreate(auditEntries, {
              transaction,
            });
          }
        }
              }
            }
             
            const auditEntriesWithChangedBy = auditTrailEntries.map((entry) => ({
            ...entry,
            changed_by: user.user_id,
          }));

            await DrainCleaningAuditTrail.bulkCreate(auditEntriesWithChangedBy, {
              transaction,
            });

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
      res.render("dc_report", { reportData }, (err, html) => {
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
          },
        );
      }),

      footerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "footer",
          { userName: user?.name, date: formattedDate },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          },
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
    const formData = await DrainCleaningForm.findOne({
      where: { form_id },
      include: [
        {
          model: Process,
        },
        {
          model: User,
          as: "approver",
        },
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
    reportData.limitData = safeParse(reportData.limitData);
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
      req.app.render("dc_report", { reportData }, (err, html) => {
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
          },
        );
      }),

      footerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "footer",
          { userName: user?.name, date: formattedDate },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          },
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

    // Generate a unique UUID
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
    const formData = await DrainCleaningForm.findOne({
      where: { form_id },
      include: [
        {
          model: Process,
        },
        {
          model: User,
          as: "approver",
        },
      ],
    });

    if (!formData) {
      return res.status(404).json({ error: true, message: "Form not found" });
    }

    // Sequelize → Plain JS object
    const formJson = formData.toJSON();

    const reportData = formJson;
    // Render HTML using EJS template
    req.app.render("dc_report", { reportData }, (err, html) => {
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
const buildDrainGridForReport = (
  records = [],
  selectedMonth = null,
  selectedYear = null,
  allDrainRowsFromDb = []
) => {
  let filteredRecords = records;
  if (selectedMonth !== null && selectedMonth !== undefined && selectedMonth !== "") {
    filteredRecords = records.filter(
      (r) => !r.month || Number(r.month) === Number(selectedMonth)
    );
  }

  let totalDays = 31;
  if (selectedMonth && selectedYear) {
    totalDays = new Date(Number(selectedYear), Number(selectedMonth), 0).getDate();
  } else if (selectedMonth) {
    const m = Number(selectedMonth);
    totalDays = [4, 6, 9, 11].includes(m) ? 30 : m === 2 ? 28 : 31;
  }

  const DAYS = Array.from({ length: totalDays }, (_, i) => i + 1);

  // Extract only actual Drain ID rows configured for this form
  const drainRowMap = new Map();
  const rowsWithData = new Set();
  (records || []).forEach((r) => {
    const isStatic = (r.row_id >= 1 && r.row_id <= 5) || r.row_id === 16 || r.row_id === 17;
    if (!isStatic && r.row_id && ((r.status && String(r.status).trim() !== "") || r.checked || r.by || r.time)) {
      rowsWithData.add(r.row_id);
    }
  });

  const scanRow = (r) => {
    const isStatic = (r.row_id >= 1 && r.row_id <= 5) || r.row_id === 16 || r.row_id === 17;
    if (!isStatic && r.row_id) {
      const trimmedLabel = r.row_label ? String(r.row_label).trim() : "";
      const hasValidCustomLabel = trimmedLabel !== "" && trimmedLabel !== "Drain ID";
      if (hasValidCustomLabel) {
        drainRowMap.set(r.row_id, trimmedLabel);
      } else if (rowsWithData.has(r.row_id) && !drainRowMap.has(r.row_id)) {
        drainRowMap.set(r.row_id, trimmedLabel || `Drain ${r.row_id}`);
      }
    }
  };

  (allDrainRowsFromDb || []).forEach(scanRow);
  (records || []).forEach(scanRow);

  const drainRowIds = Array.from(drainRowMap.keys()).sort((a, b) => a - b);
  const finalDrainRowIds = drainRowIds.length > 0 ? drainRowIds : [6];

  const dynamicDrainRows = finalDrainRowIds.map((rId) => ({
    id: rId,
    label: drainRowMap.get(rId) || `Drain ${rId}`,
    sub: true,
    showLabel: true,
  }));

  const rows = [
    { id: 1, label: "Time → " },
    { id: 2, label: "Cleaning agent → " },
    { id: 3, label: "Disinfectant used → " },
    { id: 4, label: "Sanitizer used → " },
    { id: 5, label: "Drain ID Ã¢â€ â€œ" },
    ...dynamicDrainRows,
    { id: 16, label: "Checked By(Sign/Date)" },
    { id: 17, label: "Verified By(Sign/Date)" },
  ];

  // 1Ã¯Â¸ÂÃ¢Æ’Â£ empty grid
  const grid = {};
  rows.forEach((row) => {
    grid[row.id] = {};
    DAYS.forEach((day) => {
      grid[row.id][day] = null;
    });
  });

  // 2Ã¯Â¸ÂÃ¢Æ’Â£ fill grid from DB
  filteredRecords.forEach((rec) => {
    if (!grid[rec.row_id]) return;

    grid[rec.row_id][rec.day] = {
      status: rec.status,
      checked: rec.checked,
      by: rec.by,
      role: rec.role,
      time: rec.time,
    };
  });

  return { grid, rows, DAYS };
};
exports.effetiveChatByPdf = async (req, res) => {
  try {
    const { form_id } = req.params;
    const { fromDate, toDate, month, year } = req.body;

    if (!form_id) {
      return res.status(400).json({ error: true, message: "Form Id Required" });
    }

    let recordWhere = {};

    if (month) {
      recordWhere.month = Number(month);
      if (year) {
        recordWhere.year = Number(year);
      }
    } else if (fromDate && toDate) {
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

    const formData = await DrainCleaningForm.findOne({
      where: { form_id },
      include: [
        {
          model: DrainCleaningRecord,
          where: Object.keys(recordWhere).length ? recordWhere : undefined,
          required: false,
          separate: true, // important for order to work on hasMany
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
    reportData.description = removeHtmlTags(reportData.description);
    reportData.addtionalInfo = reportData?.addtionalInfo
      ? removeHtmlTags(reportData?.addtionalInfo)
      : "Not Applicable";

    const monthNames = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    if (month) {
      reportData.month_display = `${monthNames[Number(month)] || ""} ${year || ""}`.trim();
    }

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

    const allFormDrainRows = await DrainCleaningRecord.findAll({
      where: { form_id },
      attributes: ["row_id", "row_label"],
      raw: true,
    });

    const { grid, rows, DAYS } = buildDrainGridForReport(
      reportData.DrainCleaningRecords || [],
      month,
      year,
      allFormDrainRows
    );
    // Render HTML using EJS template
    const html = await new Promise((resolve, reject) => {
      req.app.render("effectiveDCReport", { reportData, grid, rows, DAYS  }, (err, html) => {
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
      landscape: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "header",
          { reportData: reportData, logoDataUri: logoDataUri },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          },
        );
      }),

      footerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "footer",
          { userName: user?.name, date: formattedDate },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          },
        );
      }),
      margin: {
        top: "130px",
        right: "40px",
        bottom: "40px",
        left: "40px",
      },
    });

    // Close the browser
    await browser.close();
    const uniqueId = uuidv4();

    const filePath = path.resolve("public", `DSR_Elog_Report_${uniqueId}.pdf`);
    fs.writeFileSync(filePath, pdf);

    res.status(200).json({ filename: `DSR_Elog_Report_${uniqueId}.pdf` });
  } catch (error) {
    console.error("Error generating PDF:", error);
    return res
      .status(500)
      .json({ error: true, message: `Error generating PDF: ${error.message}` });
  }
};
exports.effetiveViewReport = async (req, res) => {
  try {
    const { form_id } = req.query;
    const { month, year } = req.query;

    if (!form_id) {
      return res.status(400).json({ error: true, message: "Form Id Required" });
    }

    let recordWhere = {};
    if (month) {
      recordWhere.month = Number(month);
      if (year) {
        recordWhere.year = Number(year);
      }
    }

    const formData = await DrainCleaningForm.findOne({
      where: { form_id },
      include: [
        {
          model: DrainCleaningRecord,
          where: Object.keys(recordWhere).length ? recordWhere : undefined,
          required: false,
          separate: true,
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
    const monthNames = ["", "January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    if (month) {
      reportData.month_display = `${monthNames[Number(month)] || ""} ${year || ""}`.trim();
    }

    const allFormDrainRows = await DrainCleaningRecord.findAll({
      where: { form_id },
      attributes: ["row_id", "row_label"],
      raw: true,
    });

    const { grid, rows, DAYS } = buildDrainGridForReport(
      reportData.DrainCleaningRecords || [],
      month,
      year,
      allFormDrainRows
    );
    // Render HTML using EJS template
    req.app.render("effectiveDCReport", { reportData , grid, rows, DAYS }, (err, html) => {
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
    let reportData = req.body.reportData;
    const formId = req.params.form_id;
    // reportData.title = "RUSOMA LABORATORIES PRIVATE LIMITED";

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

    const data = reportData?.DrainCleaningRecords?.map((record) => ({
      unique_id: record?.unique_id || "",
      remarks: record?.remarks || "",
      checked_by: record?.checked_by || "",
      // supporting_docs: record?.supporting_docs || "",
    }));

    const arrayData = [...data, ...blankRows];
    // Render HTML using EJS template
    const html = await new Promise((resolve, reject) => {
      req.app.render("blankDPReport", { arrayData }, (err, html) => {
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
          },
        );
      }),

      footerTemplate: await new Promise((resolve, reject) => {
        req.app.render(
          "footer",
          { userName: user?.name, date: formattedDate },
          (err, html) => {
            if (err) return reject(err);
            resolve(html);
          },
        );
      }),
      margin: {
        top: "145px",
        right: "45px",
        bottom: "50px",
        left: "45px",
      },
    });

    // Close the browser
    await browser.close();

    const filePath = path.resolve("public", `DSR_Elog_Report_${formId}.pdf`);
    fs.writeFileSync(filePath, pdf);

    res.status(200).json({ filename: `DSR_Elog_Report_${formId}.pdf` });
  } catch (error) {
    console.error("Error generating PDF:", error);
    return res
      .status(500)
      .json({ error: true, message: `Error generating PDF: ${error.message}` });
  }
};
exports.sendReportOnMail = async (req, res) => {
  const { to, cc, bcc, subject, message } = req.body;
  const elogId = req.params.id;

  const filePath = path.resolve("public", elogId);

  const fileExists = fs.existsSync(filePath);
  if (!fileExists) {
    return res.status(404).json({
      status: 404,
      error: true,
      message: "Attachment file not found",
    });
  }

  const attachments = req.files?.map((file) => ({
    filename: file.originalname,
    path: file.path,
  }));

  const additionalAttachments = [
    {
      filename: `Elog_Report_${elogId}.pdf`,
      path: filePath,
    },
    ...attachments,
  ];

  const mailData = {
    to: to,
    cc: cc || undefined,
    bcc: bcc || undefined,
    subject: subject,
    message: message,
    additionalAttachments,
  };

  try {
    const result = await sendEmail(mailData);
    return res.status(200).json({
      status: 200,
      error: false,
      message: "Report email sent successfully",
      data: result,
    });
  } catch (error) {
    return res.status(500).json({
      status: 500,
      error: true,
      message: `Internal Server Error${error}`,
    });
  }
};

exports.deleteRowById = async (req, res) => {
  try {
    const { row_id } = req.params;

    // Validate row_id
    if (row_id === undefined || row_id === null || row_id === "") {
      return res.status(400).json({
        success: false,
        message: "row_id is required",
      });
    }

    // Check whether row exists
    const record = await DrainCleaningRecord.findOne({
      where: {
        row_id: row_id,
      },
    });

    if (!record) {
      return res.status(404).json({
        success: false,
        message: "Record not found",
      });
    }

    // Delete record
    await record.destroy();

    return res.status(200).json({
      success: true,
      message: "Record deleted successfully",
    });
  } catch (error) {
    console.error("Error deleting record:", error);

    return res.status(500).json({
      success: false,
      message: "Internal server error",
      error: error.message,
    });
  }
};