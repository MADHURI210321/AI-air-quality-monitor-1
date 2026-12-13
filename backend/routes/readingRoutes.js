const express = require("express");

const router = express.Router();

const readingController = require("../controllers/readingController");

// Get latest readings
router.get("/", readingController.getReadings);

// Add new sensor readings
router.post("/", readingController.addReading);
// Get history
router.get("/history", readingController.getHistory);

module.exports = router;