const readingModel = require("../models/readingModel");

// Get fan information
const getFanStatus = (req, res) => {

    res.json({
        success: true,
        fanStatus: readingModel.getLatestReading().fanStatus,
        fanMode: readingModel.getFanMode()
    });

};

// Update fan settings
const updateFanStatus = (req, res) => {

    const { mode, status } = req.body;

    if (mode !== undefined) {

        if (!["AUTO", "MANUAL"].includes(mode)) {
            return res.status(400).json({
                success: false,
                message: "Mode must be AUTO or MANUAL"
            });
        }

        readingModel.setFanMode(mode);

        if (mode === "AUTO") {
            const aqi = readingModel.getLatestReading().aqi;

            readingModel.setFanStatus(
                aqi > 100 ? "ON" : "OFF"
            );
        }
    }

    if (status !== undefined) {

        if (mode !== "MANUAL" &&
            readingModel.getFanMode() !== "MANUAL") {
            return res.status(400).json({
                success: false,
                message: "Switch to MANUAL mode first"
            });
        }

        if (!["ON", "OFF"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Status must be ON or OFF"
            });
        }

        readingModel.setFanStatus(status);
    }

    res.json({
        success: true,
        message: "Fan settings updated",
        fanStatus: readingModel.getLatestReading().fanStatus,
        fanMode: readingModel.getFanMode()
    });

};

module.exports = {
    getFanStatus,
    updateFanStatus
};