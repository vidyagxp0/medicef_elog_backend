const express = require("express");
const Auth = require("../middlewares/authentication");
const revisionHistoryController = require("../controllers/revisionHistoryController");

const router = express.Router();

router.get(
  "/:process_id/:form_id",
  Auth.checkUserJwtToken,
  revisionHistoryController.getRevisionHistory
);

module.exports = router;
