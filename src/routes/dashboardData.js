const express = require("express");
const router = express.Router();
const Auth = require("../middlewares/authentication");
const dashboardDataController = require("../controllers/dashboardDataController");

const auditReviewController = require("../controllers/auditReviewController");
const multer = require("multer");
const path = require("path");

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, path.resolve(__dirname, "../documents/elog_docs/"));
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now();
    const originalName = path.basename(
      file.originalname,
      path.extname(file.originalname)
    );
    const sanitizedOriginalName = originalName.replace(/[^a-zA-Z0-9]/g, "_"); // Sanitize the original name if necessary
    const newFilename = `${uniqueSuffix}-${sanitizedOriginalName}${path.extname(
      file.originalname
    )}`;
    cb(null, newFilename);
  },
});

const upload = multer({ storage: storage });

router.get("/get-all", Auth.checkUserJwtToken, dashboardDataController.GetAllElogs);
router.get("/get/:form_id/:process_id", dashboardDataController.GetElogById);
router.get("/get-all-effective", Auth.checkUserJwtToken, dashboardDataController.GetAllEffectiveElogs);
router.get("/get-effective-by-id/:form_id/:process_id", Auth.checkUserJwtToken, dashboardDataController.GetEffectiveElogsById);
router.get("/get-processes", dashboardDataController.getAllProcesses);
router.get('/get-departments', dashboardDataController.getAllDepartments);
router.get('/get-server-time', dashboardDataController.getServerTime);
router.post("/get-user-roleGroups", Auth.checkUserJwtToken, dashboardDataController.GetUserOnBasisOfRoleGroup);
router.get("/get-equipment-instruments", Auth.checkUserJwtToken, dashboardDataController.GetEquipmentAndInstruments);

// common Audit-Trail
router.get("/get-all-audittrail/:form_id/:process_id", Auth.checkUserJwtToken, dashboardDataController.GetElogAuditTrail);
router.get( "/get-audit-report/:form_id/:process_id/:type", Auth.checkUserJwtToken, dashboardDataController.generateAuditPdfbyId);

//Attachment Delete
router.post("/delete-attachment/:form_id/:process_id", Auth.checkUserJwtToken,dashboardDataController.deleteAttachment);
router.post("/add-attachment/:form_id/:process_id",upload.any(), Auth.checkUserJwtToken,dashboardDataController.addAttachment);

// delete record by id
router.post("/delete-record/:form_id/:process_id/:record_id", Auth.checkUserJwtToken,dashboardDataController.deleteRecordById);

router.get("/process-analytics/:process_id", Auth.checkUserJwtToken, dashboardDataController.getProcessAnalytics);

router.get("/getAllEffectiveChanges/:form_id/:process_id",dashboardDataController.effectiveChanges)

router.get(
  "/generate-effective-audit-report/:form_id/:process_id",
  Auth.checkUserJwtToken,
  dashboardDataController.generateEffectiveAuditReport
);

// Submit audit review
router.post(
  "/audit-review/:form_id/:process_id",
  Auth.checkUserJwtToken,
  auditReviewController.createAuditReview
);

// Get audit review history
router.get(
  "/audit-reviews/:form_id/:process_id",
  Auth.checkUserJwtToken,
  auditReviewController.getAuditReviews
);

// Close effective e-log (common for all processes, e-sign verified)
router.post(
  "/close-elog/:process_id/:form_id",
  Auth.checkUserJwtToken,
  dashboardDataController.closeEffectiveElog
);

module.exports = router;
