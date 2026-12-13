// Store air quality readings

let latestReading = {
    temperature: 28,
    humidity: 60,
    pm25: 35,
    pm10: 60,
    co2: 450,
    aqi: 70,
    airStatus: "Moderate",
    recommendation: "Air quality is moderate.",
    fanStatus: "OFF",
    timestamp: new Date().toISOString()
};

let readingHistory = [];

let fanMode = "AUTO";

// Get latest sensor reading
function getLatestReading() {
    return latestReading;
}

// Save new sensor reading
function saveReading(data) {
    latestReading = {
        ...data,
        fanStatus: latestReading.fanStatus,
        timestamp: new Date().toISOString()
    };

    readingHistory.unshift(latestReading);

    // Keep only the latest 100 readings
    readingHistory = readingHistory.slice(0, 100);

    return latestReading;
}

// Get historical readings
function getHistory() {
    return readingHistory;
}

// Get fan mode
function getFanMode() {
    return fanMode;
}

// Change fan mode
function setFanMode(mode) {
    fanMode = mode;
    return fanMode;
}

// Change fan status
function setFanStatus(status) {
    latestReading.fanStatus = status;
    return latestReading.fanStatus;
}

module.exports = {
    getLatestReading,
    saveReading,
    getHistory,
    getFanMode,
    setFanMode,
    setFanStatus
};