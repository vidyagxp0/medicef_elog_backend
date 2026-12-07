const { Op } = require("sequelize");
const formModelRegistry = require("../utils/formModelRegistry");
const User = require("../models/users");

const publicUser = (user) => {
  if (!user) return null;

  return {
    user_id: user.user_id,
    name: user.name,
    employeeID: user.employeeID,
    userName: user.userName,
  };
};

const getRecordNumber = (form, recordPrefix) => {
  if (!form || !recordPrefix) return null;

  const formattedId = String(form.form_id).padStart(4, "0");

  const prefix = String(recordPrefix)
    .trim()
    .replace(/\/+$/, "");

  return `${prefix}/${formattedId}`;
};

exports.getRevisionHistory = async (req, res) => {
  try {
    const processId = Number(req.params.process_id);
    const formId = Number(req.params.form_id);

    // ================= VALIDATION =================

    if (
      !Number.isInteger(processId) ||
      processId <= 0 ||
      !Number.isInteger(formId) ||
      formId <= 0
    ) {
      return res.status(400).json({
        error: true,
        message: "Invalid process_id or form_id.",
      });
    }

    const registry = formModelRegistry[processId];

    if (!registry) {
      return res.status(400).json({
        error: true,
        message: "Invalid process_id.",
      });
    }

    const FormModel = registry.form;
    const AuditModel = registry.audit;

    // ================= REQUESTED FORM =================

    const requestedForm = await FormModel.findOne({
      where: {
        form_id: formId,
        process_id: processId,
      },
    });

    if (!requestedForm) {
      return res.status(404).json({
        error: true,
        message: "Form not found.",
      });
    }

    // ================= FIND ROOT FORM =================

    const formsById = new Map();

    formsById.set(
      Number(requestedForm.form_id),
      requestedForm
    );

    let rootForm = requestedForm;

    while (rootForm.revision_of_form_id) {
      const parentId = Number(
        rootForm.revision_of_form_id
      );

      if (formsById.has(parentId)) break;

      const parentForm = await FormModel.findOne({
        where: {
          form_id: parentId,
          process_id: processId,
          department_id: requestedForm.department_id,
        },
      });

      if (!parentForm) break;

      formsById.set(parentId, parentForm);

      rootForm = parentForm;
    }

    // ================= FIND ALL REVISIONS =================

    const visitedIds = new Set();

    let frontier = [Number(rootForm.form_id)];

    while (frontier.length > 0) {
      const currentIds = frontier.filter(
        (id) => !visitedIds.has(id)
      );

      if (!currentIds.length) break;

      currentIds.forEach((id) => visitedIds.add(id));

      const children = await FormModel.findAll({
        where: {
          process_id: processId,
          department_id: requestedForm.department_id,
          revision_of_form_id: {
            [Op.in]: currentIds,
          },
        },
      });

      const nextFrontier = [];

      for (const child of children) {
        const childId = Number(child.form_id);

        formsById.set(childId, child);

        if (!visitedIds.has(childId)) {
          nextFrontier.push(childId);
        }
      }

      frontier = [...new Set(nextFrontier)];
    }

    // ================= FILTER REVISED FORMS =================

    const revisedForms = Array.from(
      formsById.values()
    )
      .filter((form) => form.revision_of_form_id)
      .sort(
        (a, b) =>
          new Date(a.createdAt) -
            new Date(b.createdAt) ||
          Number(a.form_id) - Number(b.form_id)
      );

    if (!revisedForms.length) {
      return res.status(200).json({
        error: false,
        revisionHistory: [],
      });
    }

    // ================= REVISION USER DETAILS =================

    const revisedByIds = [
      ...new Set(
        revisedForms
          .map((form) => {
            const parent = formsById.get(
              Number(form.revision_of_form_id)
            );

            return parent?.revision_requested_by;
          })
          .filter(Boolean)
          .map(Number)
      ),
    ];

    const users = revisedByIds.length
      ? await User.findAll({
          where: {
            user_id: {
              [Op.in]: revisedByIds,
            },
          },
          attributes: [
            "user_id",
            "name",
            "employeeID",
            "userName",
          ],
        })
      : [];

    const usersById = new Map(
      users.map((user) => [
        Number(user.user_id),
        publicUser(user),
      ])
    );

    // ================= EFFECTIVE DATE & TIME =================

    const effectiveAudits = await AuditModel.findAll({
      where: {
        form_id: {
          [Op.in]: revisedForms.map(
            (form) => Number(form.revision_of_form_id)
          ),
        },
        field_name: "STAGE_CHANGE",
        new_status: "Closed - Done",
      },
      attributes: [
        "form_id",
        "createdAt",
      ],
      order: [["createdAt", "ASC"]],
    });

    const effectiveDatesById = new Map();

    for (const audit of effectiveAudits) {
      const id = Number(audit.form_id);

      // Store first effective date
      if (!effectiveDatesById.has(id)) {
        effectiveDatesById.set(
          id,
          audit.createdAt
        );
      }
    }

    // ================= FINAL RESPONSE =================

   // ================= FINAL RESPONSE =================

    const revisionHistory = revisedForms.map((form) => {
      const parent = formsById.get(
        Number(form.revision_of_form_id)
      );

      // Dynamically get record prefix
      const recordPrefix =
        form.parentRecordName ||
        parent?.parentRecordName ||
        null;

      return {
         childFormId: Number(form.form_id),
        parentRecordNumber: getRecordNumber(
          parent,
          recordPrefix
        ),

        childRecordNumber: getRecordNumber(
          form,
          recordPrefix
        ),

        revisedBy:
          usersById.get(
            Number(parent?.revision_requested_by)
          ) || null,

        revisedAt:
          parent?.revision_requested_at || null,

        effectiveAt:
          effectiveDatesById.get(
            Number(parent?.form_id)
          ) || null,

        revisionJustification:
          parent?.revision_justification || null,
      };
    });

    return res.status(200).json({
      error: false,
      revisionHistory,
    });

  } catch (error) {
    console.error(
      "Revision history retrieval failed:",
      error
    );

    return res.status(500).json({
      error: true,
      message: "Failed to retrieve revision history.",
    });
  }
};