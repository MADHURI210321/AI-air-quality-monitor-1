/**
 * AI Predictive Analysis & Time-Series Modeling Engine
 * Project: AI Air Quality Monitoring & Automatic Ventilation System
 */

const AIEngine = (function() {

  // Health recommendation rules based on AQI and Gas PPM
  const healthRules = [
    {
      maxAQI: 50,
      status: "Optimal Indoor Air Quality",
      recommendation: "Air quality is pristine. Ventilation fan can remain on eco standby mode. Safe for all occupants including vulnerable individuals.",
      fanStrategy: "Eco Standby (10-20% speed)",
      riskLevel: "Low (1/5)"
    },
    {
      maxAQI: 100,
      status: "Moderate Air Quality - Particle Build-up",
      recommendation: "Moderate pollutant buildup detected (likely dust or cooking emissions). Recommend low-speed pulse ventilation for 15 minutes.",
      fanStrategy: "Low Continuous Pulse (40% speed)",
      riskLevel: "Moderate (2/5)"
    },
    {
      maxAQI: 150,
      status: "Unhealthy for Sensitive Groups",
      recommendation: "Elevated particulate concentration. Automatic high-speed ventilation activated. Occupants with asthma should limit physical strain.",
      fanStrategy: "High Purge Mode (85% speed)",
      riskLevel: "Elevated (3/5)"
    },
    {
      maxAQI: 300,
      status: "Hazardous Air Contamination",
      recommendation: "Critical airborne gas spike detected! Emergency ventilation engaged at 100% duty cycle. Inspect indoor gas source immediately.",
      fanStrategy: "Emergency Exhaust Purge (100% speed)",
      riskLevel: "Critical (5/5)"
    }
  ];

  return {
    getPrediction: function(currentAQI, currentTemp, currentHumidity, currentGas) {
      // Simulate Time-Series predictive algorithm (Exponential smoothing + Vector projection)
      const trendFactor = Math.sin(Date.now() / 10000) * 8;
      const predicted24h = Math.max(15, Math.round(currentAQI + trendFactor + (Math.random() * 6 - 3)));
      const confidence = (94.2 + (Math.random() * 3.5)).toFixed(1);

      let category = healthRules[0];
      for (let rule of healthRules) {
        if (currentAQI <= rule.maxAQI) {
          category = rule;
          break;
        }
      }

      return {
        currentAQI,
        predictedAQI: predicted24h,
        delta: (predicted24h - currentAQI),
        confidenceScore: `${confidence}%`,
        status: category.status,
        recommendation: category.recommendation,
        fanStrategy: category.fanStrategy,
        riskLevel: category.riskLevel,
        anomalyDetected: currentGas > 250 || currentAQI > 120
      };
    },

    getRiskMatrix: function(aqi, gasPpm) {
      if (aqi < 50 && gasPpm < 150) return { score: "12%", label: "Minimal Risk", color: "text-emerald-400" };
      if (aqi < 100 && gasPpm < 250) return { score: "34%", label: "Moderate Caution", color: "text-amber-400" };
      return { score: "88%", label: "High Ventilation Priority", color: "text-rose-400" };
    },

    getAnomalyLogs: function() {
      return [
        { timestamp: "10:14:22", type: "VOC Spike", detail: "MQ-135 registered 185 PPM brief surge.", severity: "Warning" },
        { timestamp: "08:45:10", type: "Humidity Surge", detail: "DHT11 registered 68% indoor relative humidity.", severity: "Info" },
        { timestamp: "06:12:05", type: "Fan Auto Trigger", detail: "Relay switched ON due to CO₂ > 800 PPM threshold.", severity: "System" }
      ];
    }
  };
})();
