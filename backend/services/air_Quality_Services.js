// Air quality analysis service

function analyzeAirQuality(pm25) {

    // Demo AQI calculation
    const aqi = Math.round(pm25 * 2);

    let airStatus;
    let recommendation;

    if (aqi <= 50) {
        airStatus = "Good";
        recommendation = "Air quality is good. Enjoy fresh air.";
    }

    else if (aqi <= 100) {
        airStatus = "Moderate";
        recommendation = "Air quality is moderate. Keep monitoring.";
    }

    else if (aqi <= 150) {
        airStatus = "Poor";
        recommendation = "Improve ventilation and monitor air quality.";
    }

    else {
        airStatus = "Very Poor";
        recommendation = "Turn ON ventilation immediately.";
    }

    return {
        aqi,
        airStatus,
        recommendation
    };
}

module.exports = { analyzeAirQuality };