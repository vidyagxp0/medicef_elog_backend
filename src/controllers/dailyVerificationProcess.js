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
const DailyVerificationForm = require("../models/dailyVerificationForm");
const DailyVerificationRecord = require("../models/dailyVerificationRecord");
const DailyVerificationAuditTrail = require("../models/dailyVerificationAuditTrail");
const EffectiveChangeAudit = require("../models/effectiveChangeAudit");
const Process = require("../models/processes");
const { Op, fn, col, where, literal } = require("sequelize");
const UserRole = require("../models/userRoles");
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
// exports.InsertDailyVerification = async (req, res) => {
//   const {
//     department_id,
//     process_id,
//     description,
//     departmentName,
//     balanceIdNo,
//     makeModel,
//     balanceCapacity,
//     leastCount,
//     area_name,
//     room_id,
//     reviewer_id,
//     reviewerData,
//     approver_id,
//     initiatorComment,
//     esignInput,
//     password,
//     FormRecordsArray,
//     initiatorDeclaration,
//     additionalInfo,
//     balanceOperatingRangeMin,
//     balanceOperatingRangeMax,
//     acceptanceCriteriaMin,
//     acceptanceCriteriaMax,
//     standardWeightW1,
//     standardWeightW2,
//     standardWeightW3,
//     standardWeightW1Min,
//     standardWeightW1Max,
//     standardWeightW2Min,
//     standardWeightW2Max,
//     standardWeightW3Min,
//     standardWeightW3Max,
//   } = req.body;

//   if (!description) {
//     return res
//       .status(400)
//       .json({ error: true, message: "Description field is mandatory." });
//   }

//   if (!area_name) {
//     return res
//       .status(400)
//       .json({ error: true, message: "Area name field is mandatory." });
//   }

//   if (!reviewer_id) {
//     return res
//       .status(400)
//       .json({ error: true, message: "Please provide a reviewer." });
//   }

//   if (!approver_id) {
//     return res
//       .status(400)
//       .json({ error: true, message: "Please provide an approver." });
//   }

//   if (!reviewerData) {
//     return res
//       .status(400)
//       .json({ error: true, message: "Please provide a reviewer data." });
//   }

//   if (!esignInput || !password) {
//     return res.status(400).json({
//       error: true,
//       message: "Please provide employee id or username and password.",
//     });
//   }

//   // Start a transaction
//   const transaction = await sequelize.transaction();

//   try {
//     const user = await User.findOne({
//       where: { user_id: req.user.userId, isActive: true },
//       transaction,
//     });

//     if (!user) {
//       await transaction.rollback();
//       return res
//         .status(401)
//         .json({ error: true, message: "Invalid e-signature." });
//     }

//     const isPasswordValid = await bcrypt.compare(password, user.password);

//     if (!isPasswordValid) {
//       await transaction.rollback();
//       return res
//         .status(401)
//         .json({ error: true, message: "Invalid e-signature." });
//     }
//     const identifier = String(esignInput).trim();
//     const isUsernameValid = String(user.userName ?? "") === identifier;
//     const isEmployeeIDValid = String(user.employeeID ?? "") === identifier;
//     if (!isUsernameValid && !isEmployeeIDValid) {
//       await transaction.rollback();
//       return res
//         .status(401)
//         .json({ error: true, message: "Invalid e-signature credentials." });
//     }

//     let initiatorAttachment = null;
//     let additionalAttachment = null;
//     const supportingDocs = {};

//     // Process files
//     req.files?.forEach((file) => {
//       if (file.fieldname === "initiatorAttachment") {
//         initiatorAttachment = file;
//       } else if (file.fieldname === "additionalAttachment") {
//         additionalAttachment = file;
//       }
//     });

//     // Create new Disinfectant Stock Form
//     const newForm = await DailyVerificationForm.create(
//       {
//         department_id: department_id,
//         process_id: process_id,
//         initiator_id: user.user_id,
//         initiator_name: user.name,
//         description: description,
//         status: "Opened",
//         stage: 1,
//         departmentName: departmentName,
//         balanceIdNo: balanceIdNo,
//         makeModel: makeModel,
//         balanceCapacity: balanceCapacity,
//         leastCount: leastCount,
//         reviewerData: reviewerData,
//         reviewer_id: reviewer_id,
//         approver_id: approver_id,
//         initiatorAttachment: getElogDocsUrl(initiatorAttachment),
//         additionalAttachment: getElogDocsUrl(additionalAttachment),
//         initiatorComment: initiatorComment,
//         additionalInfo: additionalInfo,
//         area_name: area_name,
//         room_id: room_id,
//         balanceOperatingRangeMin: balanceOperatingRangeMin,
//         balanceOperatingRangeMax: balanceOperatingRangeMax,
//         acceptanceCriteriaMin: acceptanceCriteriaMin,
//         acceptanceCriteriaMax: acceptanceCriteriaMax,
//         standardWeightW1: standardWeightW1,
//         standardWeightW2: standardWeightW2,
//         standardWeightW3: standardWeightW3,
//         standardWeightW1Min,
//         standardWeightW1Max,
//         standardWeightW2Min,
//         standardWeightW2Max,
//         standardWeightW3Min,
//         standardWeightW3Max,
//       },

//       { transaction },
//     );

//     const auditTrailEntries = [];
//     const reviewerUsers = await getUsersByIdsReviewer(reviewer_id);
//     const reviewerNames = reviewerUsers.map((u) => u.name).join(", ");

//     const fields = {
//       description,
//       departmentName,
//       balanceIdNo,
//       makeModel,
//       balanceCapacity,
//       leastCount,
//       area_name,
//       room_id,
//       reviewer: reviewerNames,
//       approver: (await getUserById(approver_id))?.name,
//       initiatorComment,
//       additionalInfo,
//       balanceOperatingRangeMin,
//       balanceOperatingRangeMax,
//       acceptanceCriteriaMin,
//       acceptanceCriteriaMax,
//       standardWeightW1,
//       standardWeightW2,
//       standardWeightW3,
//       standardWeightW1Min,
//       standardWeightW1Max,
//       standardWeightW2Min,
//       standardWeightW2Max,
//       standardWeightW3Min,
//       standardWeightW3Max,
    
//     };
//     for (const [field, value] of Object.entries(fields)) {
//       if (value !== undefined && value !== null && value !== "") {
//         auditTrailEntries.push({
//           form_id: newForm.form_id,
//           field_name: field,
//           previous_value: null,
//           new_value: typeof value === "object" ? JSON.stringify(value) : value,
//           changed_by: user.user_id,
//           previous_status: "Not Applicable",
//           new_status: "Opened",
//           action: "Opened",
//         });
//       }
//     }

//     if (initiatorAttachment) {
//       auditTrailEntries.push({
//         form_id: newForm.form_id,
//         field_name: "initiatorAttachment",
//         previous_value: null,
//         new_value: getElogDocsUrl(initiatorAttachment),
//         changed_by: user.user_id,
//         previous_status: "Not Applicable",
//         new_status: "Opened",
//         action: "Opened",
//       });
//     }

//     if (additionalAttachment) {
//       auditTrailEntries.push({
//         form_id: newForm.form_id,
//         field_name: "additionalAttachment",
//         previous_value: null,
//         new_value: getElogDocsUrl(additionalAttachment),
//         changed_by: user.user_id,
//         previous_status: "Not Applicable",
//         new_status: "Opened",
//         declaration: initiatorDeclaration,
//         action: "Opened",
//       });
//     }

//     if (Array.isArray(FormRecordsArray) && FormRecordsArray.length > 0) {
//       const formRecords = FormRecordsArray.map((record, index) => ({
//         form_id: newForm?.form_id,
//         unique_id: record?.unique_id,
//         date: record?.date,
//         time: record?.time,
//         zeroBalance: record?.zeroBalance,
//         spiritLevelStatus: record?.spiritLevelStatus,
//         observedWeightsW1: record?.observedWeightsW1,
//         observedWeightsW2: record?.observedWeightsW2,
//         observedWeightsW3: record?.observedWeightsW3,
//         floor: record?.floor,
//         done_by: record?.done_by,
//         checked_by: record?.checked_by,
//         reviewed_by: record?.reviewed_by,
//         verified_by: record?.verified_by,
//         remarks: record?.remarks,
//       }));

//       formRecords.forEach((record, index) => {
//         auditTrailEntries.push({
//           form_id: newForm.form_id,
//           field_name: "Unique Id",
//           previous_value: null,
//           new_value: record.unique_id || "",
//           changed_by: user.user_id,
//           previous_status: "Not Applicable",
//           new_status: "Opened",
//           action: "Opened",
//         });

//         auditTrailEntries.push({
//           form_id: newForm.form_id,
//           field_name: "Remarks",
//           previous_value: null,
//           new_value: record.remarks,
//           changed_by: user.user_id,
//           previous_status: "Not Applicable",
//           new_status: "Opened",
//           action: "Opened",
//         });
//         auditTrailEntries.push({
//           form_id: newForm.form_id,
//           field_name: "CheckedBy",
//           previous_value: null,
//           new_value: record.checked_by,
//           changed_by: user.user_id,
//           previous_status: "Not Applicable",
//           new_status: "Opened",
//           action: "Opened",
//         });
//         if (supportingDocs[index]) {
//           auditTrailEntries.push({
//             form_id: newForm.form_id,
//             field_name: "SupportingDocs",
//             previous_value: null,
//             new_value: getElogDocsUrl(supportingDocs),
//             changed_by: user.user_id,
//             previous_status: "Not Applicable",
//             new_status: "Opened",
//             action: "Opened",
//           });
//         }
//       });
//     }

//     await DailyVerificationAuditTrail.bulkCreate(auditTrailEntries, {
//       transaction,
//     });

//     await transaction.commit();
//     return res.status(200).json({
//       error: false,
//       message: "E-log Created successfully",
//     });
//   } catch (error) {
//     await transaction.rollback();

//     let errorMessage = "Error during creating elog";
//     if (error instanceof ValidationError) {
//       errorMessage = error.errors.map((e) => e.message).join(", ");
//     }

//     return res.status(500).json({
//       error: true,
//       message: `${errorMessage}: ${error.message}`,
//     });
//   }
// };

exports.InsertDailyVerification = async (req, res) => {
  let transaction;

  try {
    const {
      department_id,
      process_id,
      description,
      departmentName,
      balanceIdNo,
      makeModel,
      balanceCapacity,
      leastCount,
      area_name,
      room_id,
      reviewer_id,
      reviewerData,
      approver_id,
      initiatorComment,
      esignInput,
      password,
      FormRecordsArray,
      initiatorDeclaration,
      additionalInfo,
      balanceOperatingRangeMin,
      balanceOperatingRangeMax,
      acceptanceCriteriaMin,
      acceptanceCriteriaMax,
      standardWeightW1,
      standardWeightW2,
      standardWeightW3,
      standardWeightW1Min,
      standardWeightW1Max,
      standardWeightW2Min,
      standardWeightW2Max,
      standardWeightW3Min,
      standardWeightW3Max,
      initiator_id,
      initiator_name,
      revision_of_form_id,
      parentRecordName,
      revision_justification,
    } = req.body;

    // --------------------------------------------------
    // 1. BASIC VALIDATIONS
    // --------------------------------------------------

    if (!description || !String(description).trim()) {
      return res.status(400).json({
        error: true,
        message: "Description field is mandatory.",
      });
    }

    if (!area_name) {
      return res.status(400).json({
        error: true,
        message: "Area name field is mandatory.",
      });
    }

    if (!reviewer_id) {
      return res.status(400).json({
        error: true,
        message: "Please provide a reviewer.",
      });
    }

    if (!approver_id) {
      return res.status(400).json({
        error: true,
        message: "Please provide an approver.",
      });
    }

    if (!reviewerData) {
      return res.status(400).json({
        error: true,
        message: "Please provide reviewer data.",
      });
    }

    if (!esignInput || !password) {
      return res.status(400).json({
        error: true,
        message: "Please provide employee id or username and password.",
      });
    }

    // --------------------------------------------------
    // 2. NORMALIZE REQUEST DATA
    // --------------------------------------------------

    const isRevision =
      revision_of_form_id !== undefined &&
      revision_of_form_id !== null &&
      String(revision_of_form_id).trim() !== "";

    const parsedRecords = parseIfString(FormRecordsArray, []);

    if (!Array.isArray(parsedRecords)) {
      return res.status(400).json({
        error: true,
        message: "Invalid Daily Verification records format.",
      });
    }

    // reviewer_id can be an array or a JSON string.
    const parsedReviewerIds = parseIfString(reviewer_id, reviewer_id);

    // --------------------------------------------------
    // 3. START TRANSACTION
    // --------------------------------------------------

    transaction = await sequelize.transaction();

    // --------------------------------------------------
    // 4. VERIFY LOGGED-IN USER AND E-SIGN
    // --------------------------------------------------

    const user = await User.findOne({
      where: {
        user_id: req.user.userId,
        isActive: true,
      },
      transaction,
    });

    if (!user) {
      const error = new Error("Invalid e-signature.");
      error.statusCode = 401;
      throw error;
    }

    const isPasswordValid = await bcrypt.compare(
      password,
      user.password
    );

    if (!isPasswordValid) {
      const error = new Error("Invalid e-signature.");
      error.statusCode = 401;
      throw error;
    }

    const identifier = String(esignInput).trim();
    const isUsernameValid = String(user.userName || "").trim() === identifier;
    const isEmployeeIDValid = String(user.employeeID || "").trim() === identifier;

    if (!isUsernameValid && !isEmployeeIDValid) {
      const error = new Error("Invalid e-signature credentials.");
      error.statusCode = 401;
      throw error;
    }

    // --------------------------------------------------
    // 5. PROCESS UPLOADED FILES
    // --------------------------------------------------

    let initiatorAttachment = null;
    let additionalAttachment = null;

    const supportingDocs = {};

    if (Array.isArray(req.files)) {
      req.files.forEach((file) => {
        if (file.fieldname === "initiatorAttachment") {
          initiatorAttachment = file;
        } else if (file.fieldname === "additionalAttachment") {
          additionalAttachment = file;
        } else {
          /*
            Supporting document field names are not defined
            in the supplied controller. This supports common
            indexed names such as:
              supportingDocs[0]
              supportingDocs_0
              supportingDocs-0

            Make sure your frontend uses one of these formats
            if you want supporting document audit entries.
          */

          const match = file.fieldname.match(
            /^supportingDocs(?:\[|_|-)(\d+)\]?$/
          );

          if (match) {
            supportingDocs[Number(match[1])] = file;
          }
        }
      });
    }

    // --------------------------------------------------
    // 6. REVISION VALIDATION
    // --------------------------------------------------

    let parentForm = null;
    let revisionNumber = 0;
    let selectedInitiator = null;

    if (isRevision) {
      const parentFormId = Number(revision_of_form_id);

      if (!Number.isInteger(parentFormId) || parentFormId <= 0) {
        const error = new Error("Invalid parent form ID.");
        error.statusCode = 400;
        throw error;
      }

      if (
        !revision_justification ||
        !String(revision_justification).trim()
      ) {
        const error = new Error("Revision justification is required.");
        error.statusCode = 400;
        throw error;
      }

      // Lock parent row to prevent concurrent revision requests.
      parentForm = await DailyVerificationForm.findOne({
        where: {
          form_id: parentFormId,
        },
        transaction,
        lock: transaction.LOCK.UPDATE,
      });

      if (!parentForm) {
        const error = new Error(
          "Parent Daily Verification form not found."
        );
        error.statusCode = 404;
        throw error;
      }

      // Ensure the revision belongs to the same process and department.
      if (
        Number(parentForm.process_id) !== Number(process_id) ||
        Number(parentForm.department_id) !== Number(department_id)
      ) {
        const error = new Error(
          "Parent form process or department does not match."
        );
        error.statusCode = 400;
        throw error;
      }

      // Prevent another revision while the parent is locked.
      if (parentForm.is_revision_locked) {
        const error = new Error(
          "Revision is already locked for this form."
        );
        error.statusCode = 400;
        throw error;
      }

      /*
        Always calculate the revision number on the backend.
        Do not trust revision_number coming from the frontend.
      */

      const latestRevision = await DailyVerificationForm.findOne({
        where: {
          revision_of_form_id: parentForm.form_id,
        },
        attributes: ["revision_number"],
        order: [["revision_number", "DESC"]],
        transaction,
      });

      revisionNumber = Number(latestRevision?.revision_number || 0) + 1;

      const selectedInitiatorId = Number(initiator_id);
      if (!Number.isInteger(selectedInitiatorId) || selectedInitiatorId <= 0) {
        const error = new Error("Please select a valid Initiator.");
        error.statusCode = 400;
        throw error;
      }

        selectedInitiator = await User.findOne({
          where: {
            user_id: selectedInitiatorId,
            isActive: true,
          },
          transaction,
        });

        if (!selectedInitiator) {
          const error = new Error("Selected Initiator not found or inactive.");
          error.statusCode = 400;
          throw error;
        }

        // Verify selected user has Initiator role (role_id = 1)
        const hasInitiatorRole = await UserRole.findOne({
          where: {
            user_id: selectedInitiatorId,
            role_id: 1,
            department_id,
            process_id,
          },
          transaction,
        });

        if (!hasInitiatorRole) {
          const error = new Error(
            "Selected user is not assigned as Initiator for this process."
          );
          error.statusCode = 400;
          throw error;
        }
    }

    // --------------------------------------------------
    // 7. CREATE DAILY VERIFICATION FORM
    // --------------------------------------------------

    const newForm = await DailyVerificationForm.create(
      {
        department_id,
        process_id,

        // initiator_id: user.user_id,
        // initiator_name: user.name,
        initiator_id: isRevision
        ? selectedInitiator.user_id
        : user.user_id,

      initiator_name: isRevision
        ? selectedInitiator.name
        : user.name,

        description,
        status: "Opened",
        stage: 1,

        departmentName,
        balanceIdNo,
        makeModel,
        balanceCapacity,
        leastCount,

        reviewerData,
        reviewer_id: parsedReviewerIds,
        approver_id,

        initiatorAttachment: getElogDocsUrl(initiatorAttachment),
        additionalAttachment: getElogDocsUrl(additionalAttachment),

        initiatorComment,
        additionalInfo,

        area_name,
        room_id,

        balanceOperatingRangeMin,
        balanceOperatingRangeMax,

        acceptanceCriteriaMin,
        acceptanceCriteriaMax,

        standardWeightW1,
        standardWeightW2,
        standardWeightW3,

        standardWeightW1Min,
        standardWeightW1Max,

        standardWeightW2Min,
        standardWeightW2Max,

        standardWeightW3Min,
        standardWeightW3Max,

        // Revision fields
        revision_of_form_id: isRevision
          ? parentForm.form_id
          : null,

        parentRecordName: isRevision
          ? parentForm.parentRecordName || parentRecordName || null
          : null,

        revision_number: isRevision
          ? revisionNumber
          : 0,

        // revision_justification: isRevision
        //   ? String(revision_justification).trim()
        //   : null,
        revision_justification: null,
      },
      {
        transaction,
      }
    );

    // --------------------------------------------------
    // 8. LOCK PARENT FORM AFTER REVISION CREATION
    // --------------------------------------------------

    if (isRevision) {
      await parentForm.update(
        {
          is_revision_locked: true,
          revision_requested_by: user.user_id,
          revision_requested_at: new Date(),
          revision_justification: String(revision_justification).trim(),
        },
        {
          transaction,
        }
      );
    }

    // --------------------------------------------------
    // 9. CREATE DAILY VERIFICATION RECORDS
    // --------------------------------------------------

    const formRecords = parsedRecords.map((record) => ({
      form_id: newForm.form_id,

      unique_id: record?.unique_id,
      date: record?.date,
      time: record?.time,

      zeroBalance: record?.zeroBalance,
      spiritLevelStatus: record?.spiritLevelStatus,

      observedWeightsW1: record?.observedWeightsW1,
      observedWeightsW2: record?.observedWeightsW2,
      observedWeightsW3: record?.observedWeightsW3,

      floor: record?.floor,

      done_by: record?.done_by,
      checked_by: record?.checked_by,
      reviewed_by: record?.reviewed_by,
      verified_by: record?.verified_by,

      remarks: record?.remarks,
    }));

    /*
      IMPORTANT:
      Records are inserted against the NEW form ID.
      Parent form records are not modified.
    */

    if (formRecords.length > 0) {
      await DailyVerificationRecord.bulkCreate(formRecords, {
        transaction,
      });
    }

    // --------------------------------------------------
    // 10. CREATE AUDIT TRAIL
    // --------------------------------------------------

    const auditTrailEntries = [];

    const reviewerUsers = await getUsersByIdsReviewer(
      parsedReviewerIds
    );

    const reviewerNames = reviewerUsers
      .map((u) => u.name)
      .join(", ");

    const approverUser = await getUserById(approver_id);

    const fields = {
      description,
      departmentName,
      balanceIdNo,
      makeModel,
      balanceCapacity,
      leastCount,
      area_name,
      room_id,

      reviewer: reviewerNames,
      approver: approverUser?.name,

      initiatorComment,
      additionalInfo,

      balanceOperatingRangeMin,
      balanceOperatingRangeMax,

      acceptanceCriteriaMin,
      acceptanceCriteriaMax,

      standardWeightW1,
      standardWeightW2,
      standardWeightW3,

      standardWeightW1Min,
      standardWeightW1Max,

      standardWeightW2Min,
      standardWeightW2Max,

      standardWeightW3Min,
      standardWeightW3Max,
    };

    // General form field audit entries.
    for (const [field, value] of Object.entries(fields)) {
      if (value !== undefined && value !== null && value !== "") {
        auditTrailEntries.push({
          form_id: newForm.form_id,

          field_name: field,

          previous_value: null,

          new_value:
            typeof value === "object"
              ? JSON.stringify(value)
              : value,

          changed_by: user.user_id,

          previous_status: "Not Applicable",
          new_status: "Opened",

          action: "Opened",
        });
      }
    }

    // Initiator attachment audit entry.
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

    // Additional attachment audit entry.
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

    // Revision audit entries.
    if (isRevision) {
      const revisionFields = {
        revision_of_form_id: parentForm.form_id,
        parentRecordName:
          parentForm.parentRecordName || parentRecordName || null,
        revision_number: revisionNumber,
        revision_justification: String(revision_justification).trim(),
      };

      for (const [field, value] of Object.entries(revisionFields)) {
        auditTrailEntries.push({
          form_id: newForm.form_id,

          field_name: field,

          previous_value: null,
          new_value: value,

          changed_by: user.user_id,

          previous_status: "Not Applicable",
          new_status: "Opened",

          action: "Revision Created",
        });
      }
    }

    // Record-wise audit entries.
    formRecords.forEach((record, index) => {
      auditTrailEntries.push({
        form_id: newForm.form_id,

        field_name: "Unique Id",

        previous_value: null,
        new_value: record.unique_id || "",

        changed_by: user.user_id,

        previous_status: "Not Applicable",
        new_status: "Opened",

        action: "Opened",
      });

      auditTrailEntries.push({
        form_id: newForm.form_id,

        field_name: "Remarks",

        previous_value: null,
        new_value: record.remarks || "",

        changed_by: user.user_id,

        previous_status: "Not Applicable",
        new_status: "Opened",

        action: "Opened",
      });

      auditTrailEntries.push({
        form_id: newForm.form_id,

        field_name: "CheckedBy",

        previous_value: null,
        new_value: record.checked_by || "",

        changed_by: user.user_id,

        previous_status: "Not Applicable",
        new_status: "Opened",

        action: "Opened",
      });

      // Supporting document audit entry, if uploaded.
      if (supportingDocs[index]) {
        auditTrailEntries.push({
          form_id: newForm.form_id,

          field_name: "SupportingDocs",

          previous_value: null,
          new_value: getElogDocsUrl(supportingDocs[index]),

          changed_by: user.user_id,

          previous_status: "Not Applicable",
          new_status: "Opened",

          action: "Opened",
        });
      }
    });

    if (auditTrailEntries.length > 0) {
      await DailyVerificationAuditTrail.bulkCreate(
        auditTrailEntries,
        {
          transaction,
        }
      );
    }

    // --------------------------------------------------
    // 11. COMMIT TRANSACTION
    // --------------------------------------------------

    await transaction.commit();

    // --------------------------------------------------
    // 12. SUCCESS RESPONSE
    // --------------------------------------------------

    return res.status(200).json({
      error: false,

      message: isRevision
        ? "Daily Verification Revision Created Successfully."
        : "E-log Created successfully.",

      data: {
        form_id: newForm.form_id,

        revision_of_form_id: newForm.revision_of_form_id,

        revision_number: newForm.revision_number,

        isRevision,
      },
    });
  } catch (error) {
    // --------------------------------------------------
    // 13. ROLLBACK ON ERROR
    // --------------------------------------------------

    if (transaction && !transaction.finished) {
      await transaction.rollback();
    }

    console.error("InsertDailyVerification Error:", error);

    let errorMessage = "Error during creating Daily Verification form.";

    if (error instanceof ValidationError) {
      errorMessage = error.errors
        .map((e) => e.message)
        .join(", ");
    } else if (error.message) {
      errorMessage = error.message;
    }

    return res.status(error.statusCode || 500).json({
      error: true,
      message: errorMessage,
    });
  }
};

exports.EditDailyVerification = async (req, res) => {



  const {
    department_id,
    description,
    departmentName,
    balanceIdNo,
    makeModel,
    balanceCapacity,
    leastCount,
    area_name,
    room_id,
    reviewerData,
    reviewer_id,
    approver_id,
    DailyVerificationRecords,
    esignInput,
    password,
    initiatorComment,
    additionalInfo,
    balanceOperatingRangeMin,
    balanceOperatingRangeMax,
    acceptanceCriteriaMin,
    acceptanceCriteriaMax,
    standardWeightW1,
    standardWeightW2,
    standardWeightW3,
    standardWeightW1Min,
    standardWeightW1Max,
    standardWeightW2Min,
    standardWeightW2Max,
    standardWeightW3Min,
    standardWeightW3Max,
  } = req.body;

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

    const form = await DailyVerificationForm.findOne({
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
      balanceIdNo,
      makeModel,
      balanceCapacity,
      leastCount,
      initiatorComment,
      area_name,
      room_id,
      balanceOperatingRangeMin,
      balanceOperatingRangeMax,
      acceptanceCriteriaMin,
      acceptanceCriteriaMax,
      standardWeightW1,
      standardWeightW2,
      standardWeightW3,
      standardWeightW1Min,
      standardWeightW1Max,
      standardWeightW2Min,
      standardWeightW2Max,
      standardWeightW3Min,
      standardWeightW3Max,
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

    const pushEffectiveAudit = (field, oldValue, newValue) => {
      if (newValue === undefined || !hasChanged(oldValue, newValue)) {
        return;
      }

      effectiveAuditEntries.push({
        form_id: form.form_id,
        process_id: form.process_id || null,
        performed_by: user.user_id,
        field_name: field,
        previous_value:
          oldValue == null ? null : String(formatAuditValue(oldValue)),
        new_value:
          newValue == null ? null : String(formatAuditValue(newValue)),
        status: "updated",
        performed_at: new Date(),
      });
    };

    const isEmptyAuditValue = (value) =>
      value === null ||
      value === undefined ||
      (typeof value === "string" && value.trim() === "");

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
        changed_by: user.user_id,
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
        changed_by: user.user_id,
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
        balanceIdNo,
        makeModel,
        balanceCapacity,
        leastCount,
        area_name,
        room_id,
        reviewer_id,
        reviewerData,
        approver_id,
        balanceOperatingRangeMin,
        balanceOperatingRangeMax,
        acceptanceCriteriaMin,
        acceptanceCriteriaMax,
        standardWeightW1,
        standardWeightW2,
        standardWeightW3,
        standardWeightW1Min,
        standardWeightW1Max,
        standardWeightW2Min,
        standardWeightW2Max,
        standardWeightW3Min,
        standardWeightW3Max,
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

    // Update / Create Temperature Records (NO DELETE)

    if (
      Array.isArray(DailyVerificationRecords) &&
      DailyVerificationRecords.length > 0
    ) {
      const seenNewUniqueIds = new Set();
      for (const record of DailyVerificationRecords) {
        if (record.record_id) {
          const existingRecord = await DailyVerificationRecord.findOne({
            where: {
              record_id: record.record_id,
              form_id,
            },
            transaction,
          });

          if (!existingRecord) {
            throw new Error(
              `Daily Verification Record not found: ${record.record_id}`,
            );
          }

          const recordFields = {
            unique_id: record?.unique_id,
            date: record?.date,
            time: record?.time,
            zeroBalance: record?.zeroBalance,
            spiritLevelStatus: record?.spiritLevelStatus,
            observedWeightsW1: record?.observedWeightsW1,
            observedWeightsW2: record?.observedWeightsW2,
            observedWeightsW3: record?.observedWeightsW3,
            done_by: record?.done_by,
            checked_by: record?.checked_by,
            reviewed_by: record?.reviewed_by,
            verified_by: record?.verified_by,
            remarks: record?.remarks,
          };

          for (const [field, newValue] of Object.entries(recordFields)) {
            pushEffectiveAudit(
              `Record ${record.record_id} - ${field}`,
              existingRecord[field],
              newValue,
            );
          }

          // UPDATE existing row
          await DailyVerificationRecord.update(
            recordFields,
            {
              where: {
                record_id: record.record_id,
                form_id: form_id,
              },
              transaction,
            },
          );
        } else {
          // CREATE only new row
          const newRecordData = {
            form_id,
            unique_id: record?.unique_id,
            date: record?.date,
            time: record?.time,
            zeroBalance: record?.zeroBalance,
            spiritLevelStatus: record?.spiritLevelStatus,
            observedWeightsW1: record?.observedWeightsW1,
            observedWeightsW2: record?.observedWeightsW2,
            observedWeightsW3: record?.observedWeightsW3,
            done_by: record?.done_by,
            checked_by: record?.checked_by,
            reviewed_by: record?.reviewed_by,
            verified_by: record?.verified_by,
            remarks: record?.remarks,
            done_by_id: req.user.userId 
          };

                    const incomingUniqueId = String(newRecordData?.unique_id ?? "").trim();
          if (incomingUniqueId && seenNewUniqueIds.has(incomingUniqueId)) {
            continue;
          }
          const dupCheck = await checkDuplicateByUniqueId({
            Model: DailyVerificationRecord,
            form_id: form_id,
            unique_id: incomingUniqueId,
            newRecordData: newRecordData,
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
          newRecordData.unique_id = dupCheck.unique_id;
          const createdRecord = await DailyVerificationRecord.create(
            newRecordData,
            { transaction },
          );

          // const createdRecord = await  DailyVerificationRecord.create(
          //   { ...newRecordData, },
          //   { transaction }
          // );

          for (const [field, newValue] of Object.entries(newRecordData)) {
            if (field === "form_id" || isEmptyAuditValue(newValue)) {
              continue;
            }

            effectiveAuditEntries.push({
              form_id: form.form_id,
              process_id: form.process_id || null,
              performed_by: user.user_id,
              field_name: `Record ${createdRecord.record_id} - ${field}`,
              previous_value: null,
              new_value: String(formatAuditValue(newValue)),
              status: "created",
              performed_at: new Date(),
            });
          }
        }
      }
    }
    await DailyVerificationAuditTrail.bulkCreate(auditTrailEntries, {
      transaction,
    });

    if (effectiveAuditEntries.length > 0) {
      await EffectiveChangeAudit.bulkCreate(effectiveAuditEntries, {
        transaction,
      });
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
      res.render("dv_report", { reportData }, (err, html) => {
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
    const formData = await DailyVerificationForm.findOne({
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
      req.app.render("dv_report", { reportData }, (err, html) => {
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
    const formData = await DailyVerificationForm.findOne({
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
    req.app.render("dv_report", { reportData }, (err, html) => {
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

    const formData = await DailyVerificationForm.findOne({
      where: { form_id },
      include: [
        {
          model: DailyVerificationRecord,
          where: recordWhere, // directly use literal or undefined
          required: false,
          separate: true, // important for order to work on hasMany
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
      req.app.render("effectiveDVReport", { reportData }, (err, html) => {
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
        right: "15px",
        bottom: "50px",
        left: "15px",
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
    const { form_id } = req.params;
    // const { fromDate, toDate } = req.query;

    if (!form_id) {
      return res.status(400).json({ error: true, message: "Form Id Required" });
    }

    // let recordWhere = {};

    // if (fromDate && toDate) {
    //   // fromDate, toDate expected in 'YYYY/MM/DD'
    //   const [fy, fm, fd] = fromDate.split("/");
    //   const [ty, tm, td] = toDate.split("/");

    //   // create Date objects
    //   const from = new Date(fy, fm - 1, fd); // monthIndex = month - 1
    //   const to = new Date(ty, tm - 1, td);

    //   recordWhere.date = {
    //     [Op.between]: [from, to],
    //   };
    // }

    const formData = await DailyVerificationForm.findOne({
      where: { form_id },
      include: [
        {
          model: DailyVerificationRecord,
          // where: recordWhere, // directly use literal or undefined
          // required: false,
          // separate: true,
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
    // Render HTML using EJS template
    req.app.render("effectiveDVReport", { reportData }, (err, html) => {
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

    const data = reportData?.DailyVerificationRecords?.map((record) => ({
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
