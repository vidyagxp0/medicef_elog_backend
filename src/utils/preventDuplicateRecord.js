const normalizeStr = (value) => {
  if (value === null || value === undefined) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value).trim();
};

const DEFAULT_EXCLUDE_FIELDS = new Set([
  "form_id",
  "unique_id",
  "done_by_id",
  "checked_at",
  "reviewed_by",
  "approved_by",
  "checked_by",
  "createdAt",
  "updatedAt",
]);

/**
 * Checks whether a new record with the same (form_id, unique_id) already exists
 * inside the current transaction.
 *
 * Returns:
 *   { action: "create", unique_id }
 *   { action: "skip", existing, unique_id }       - exact duplicate (idempotent retry/double-click)
 *   { action: "bad_request", message }            - missing unique_id
 *   { action: "conflict", unique_id, message }    - same unique_id exists with different data
 */
const checkDuplicateByUniqueId = async ({
  Model,
  form_id,
  unique_id,
  newRecordData,
  transaction,
  excludeFields,
}) => {
  const incomingUniqueId = String(unique_id ?? "").trim();
  if (!incomingUniqueId) {
    return {
      action: "bad_request",
      message: "Record unique_id is required for new entries.",
    };
  }

  const existing = await Model.findOne({
    where: { form_id, unique_id: incomingUniqueId },
    transaction,
  });

  if (!existing) {
    return { action: "create", unique_id: incomingUniqueId };
  }

  const excludeSet = excludeFields
    ? new Set(excludeFields)
    : DEFAULT_EXCLUDE_FIELDS;
  const existingJson = existing.toJSON ? existing.toJSON() : existing;

  const isExactDuplicate = Object.keys(newRecordData).every((field) => {
    if (excludeSet.has(field)) return true;
    return (
      normalizeStr(existingJson[field]) === normalizeStr(newRecordData[field])
    );
  });

  if (isExactDuplicate) {
    return { action: "skip", existing, unique_id: incomingUniqueId };
  }

  return {
    action: "conflict",
    unique_id: incomingUniqueId,
    message: `Duplicate Unique ID (${incomingUniqueId}) already exists with different data. Please refresh and try again.`,
  };
};

module.exports = { checkDuplicateByUniqueId };
