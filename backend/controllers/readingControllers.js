const readingModel = require("../models/readingModel");

const { analyzeAirQuality } = require("../services/airQualityService");

// GET latest readings
const getReadings = (req, res) => {

    res.json({
        success: true,
        data: readingModel.getLatestReading()
    });

};

// POST new sensor readings
const addReading = (req, res) => {

    const {
        temperature,
        humidity,
        pm25,
        pm10,
        co2
    } = req.body;

    const values = {
        temperature,
        humidity,
        pm25,
        pm10,
        co2
    };

    const invalid = Object.values(values).some(
        value =>
            value === undefined ||
            value === null ||
            value === "" ||
            !Number.isFinite(Number(value))
    );

    if (invalid) {
        return res.status(400).json({
            success: false,
            message: "Please provide all valid sensor values."
        });
    }

    const sensorData = {
        temperature: Number(temperature),
        humidity: Number(humidity),
        pm25: Number(pm25),
        pm10: Number(pm10),
        co2: Number(co2)
    };

    const analysis = analyzeAirQuality(sensorData.pm25);

    let fanStatus = readingModel.getLatestReading().fanStatus;

    // Automatic ventilation control
    if (readingModel.getFanMode() === "AUTO") {
        fanStatus = analysis.aqi > 100 ? "ON" : "OFF";
        readingModel.setFanStatus(fanStatus);
    }

    const savedReading = readingModel.saveReading({
        ...sensorData,
        ...analysis
    });

    res.status(201).json({
        success: true,
        message: "Sensor reading received successfully",
        data: savedReading
    });

};

// GET reading history
const getHistory = (req, res) => {

    res.json({
        success: true,
        data: readingModel.getHistory()
    });

};

module.exports = {
    getReadings,
    addReading,
    getHistory
};