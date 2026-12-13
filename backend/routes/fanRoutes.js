const express = require("express");
const router = express.Router();

const fanController = require("../controllers/fanController");

// Get fan status
router.get("/status", fanController.getFanStatus);

// Change fan mode
router.post("/mode", fanController.setFanMode);

// Change fan status
router.post("/status", fanController.setFanStatus);

module.exports = router;