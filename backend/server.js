const path = require("path");
const express = require("express");
const cors = require("cors");
require("dotenv").config({ path: path.join(__dirname, ".env") });
const { GoogleGenAI } = require("@google/genai");

const app = express();
app.use(cors());
app.use(express.json());

// Initialize Gemini AI SDK (uses GEMINI_API_KEY from backend/.env)
const aiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY })
  : null;

// Serve dashboard directly at / and static assets from FRONTEND_DIR
const FRONTEND_DIR = path.join(__dirname, "..", "AI air quality monitor");
app.get("/", (req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, "dashboard.html"));
});
app.use(express.static(FRONTEND_DIR));

// ============================================================================
// In-Memory State (Hardware-Ready)
// ============================================================================
const AUTO_THRESHOLDS = {
  aqiBad: 80,
  pm25Bad: 60,
  gasBad: 200,
  co2Bad: 700,
  aqiGood: 55,
  pm25Good: 35,
  gasGood: 160,
  co2Good: 600
};

let state = {
  temperature: 25.2,
  humidity: 54.0,
  pm25: 24,
  gasPpm: 120,
  co2: 440,
  aqi: 42,
  airStatus: "GOOD",       // "GOOD" | "MODERATE" | "BAD"
  fanStatus: "OFF",        // "ON" | "OFF"
  fanMode: "AUTO",         // "AUTO" | "MANUAL"
  fanSpeed: 0,             // 0 - 100 (%)
  source: "SIMULATED",     // "SIMULATED" | "HARDWARE"
  lastCondition: "GOOD",
  ntfyTopic: process.env.NTFY_TOPIC || "",
  lastUpdated: new Date().toISOString()
};

let lastHardwareAt = 0;
const history = [];
const alerts = [
  {
    id: Date.now(),
    condition: "GOOD",
    title: "System Initialized: Air is GOOD",
    message: "Monitoring indoor air quality every 1 second.",
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
  }
];

// ============================================================================
// AI Classification, Trend & Auto-Ventilation Logic
// ============================================================================
function classifyAir(aqi, pm25, gasPpm, co2) {
  if (
    aqi > 100 ||
    pm25 > AUTO_THRESHOLDS.pm25Bad ||
    gasPpm > AUTO_THRESHOLDS.gasBad ||
    co2 > AUTO_THRESHOLDS.co2Bad
  ) {
    return "BAD";
  }
  if (aqi > 50 || pm25 > 35) {
    return "MODERATE";
  }
  return "GOOD";
}

function computeRuleBasedAI() {
  const recent = history.slice(-10);
  if (recent.length < 3) {
    return {
      predictedAqi: state.aqi,
      trend: "STABLE",
      recommendation: "Collecting baseline indoor readings. Air quality is stable."
    };
  }

  const half = Math.floor(recent.length / 2);
  const firstAvg = recent.slice(0, half).reduce((sum, r) => sum + r.aqi, 0) / half;
  const lastAvg = recent.slice(half).reduce((sum, r) => sum + r.aqi, 0) / (recent.length - half);
  const delta = lastAvg - firstAvg;

  const predictedAqi = Math.max(15, Math.min(300, Math.round(state.aqi + delta * 1.5)));
  const trend = delta > 2 ? "RISING" : delta < -2 ? "FALLING" : "STABLE";

  let recommendation = "Indoor air is clean. Ventilation fan can stay on standby.";
  if (state.airStatus === "BAD") {
    recommendation = "Pollution detected! Automatic ventilation fan is ON to clear indoor air.";
  } else if (state.airStatus === "MODERATE") {
    recommendation = trend === "RISING"
      ? "Particulate levels are rising. Keep ventilation ready."
      : "Moderate indoor particulates detected. Monitoring closely.";
  }

  return { predictedAqi, trend, recommendation };
}

function sendNtfyPush(title, message, isBad) {
  if (!state.ntfyTopic) return;
  fetch(`https://ntfy.sh/${encodeURIComponent(state.ntfyTopic)}`, {
    method: "POST",
    headers: {
      "Title": title,
      "Priority": isBad ? "high" : "default",
      "Tags": isBad ? "rotating_light,warning" : "leaves,white_check_mark"
    },
    body: message
  }).catch(() => {});
}

function pushAlert(condition, title, message) {
  const alert = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    condition,
    title,
    message,
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
  };
  alerts.unshift(alert);
  if (alerts.length > 20) alerts.pop();
  sendNtfyPush(title, message, condition === "BAD");
  return alert;
}

function applyAutoFanAndAlerts() {
  state.airStatus = classifyAir(state.aqi, state.pm25, state.gasPpm, state.co2);

  const isBadCondition =
    state.aqi >= AUTO_THRESHOLDS.aqiBad ||
    state.pm25 >= AUTO_THRESHOLDS.pm25Bad ||
    state.gasPpm > AUTO_THRESHOLDS.gasBad ||
    state.co2 > AUTO_THRESHOLDS.co2Bad;

  const isGoodCondition =
    state.aqi <= AUTO_THRESHOLDS.aqiGood &&
    state.pm25 <= AUTO_THRESHOLDS.pm25Good &&
    state.gasPpm <= AUTO_THRESHOLDS.gasGood &&
    state.co2 <= AUTO_THRESHOLDS.co2Good;

  if (state.fanMode === "AUTO") {
    if (isBadCondition) {
      state.fanStatus = "ON";
      state.fanSpeed = Math.min(100, Math.max(65, Math.round((state.aqi / 150) * 100)));
    } else if (isGoodCondition && state.fanStatus === "ON") {
      state.fanStatus = "OFF";
      state.fanSpeed = 0;
    }
  }

  if (isBadCondition && state.lastCondition !== "BAD") {
    state.lastCondition = "BAD";
    pushAlert(
      "BAD",
      `ALERT: Indoor Air is BAD (PM2.5: ${state.pm25} µg/m³, AQI: ${state.aqi})`,
      `Gas ${state.gasPpm} PPM, CO2 ${state.co2} PPM. Ventilation fan turned ON.`
    );
  } else if (isGoodCondition && state.lastCondition !== "GOOD") {
    state.lastCondition = "GOOD";
    pushAlert(
      "GOOD",
      `GOOD NEWS: Indoor Air is GOOD (PM2.5: ${state.pm25} µg/m³, AQI: ${state.aqi})`,
      `Gas ${state.gasPpm} PPM, CO2 ${state.co2} PPM. Ventilation fan turned OFF.`
    );
  }
}

function recordHistoryPoint() {
  history.push({
    time: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    aqi: state.aqi,
    pm25: state.pm25,
    gasPpm: state.gasPpm,
    co2: state.co2,
    temperature: Number(state.temperature.toFixed(1)),
    humidity: Number(state.humidity.toFixed(1)),
    fanStatus: state.fanStatus
  });
  if (history.length > 30) history.shift();
}

// 1-Second Simulation Loop
setInterval(() => {
  const hardwareActive = Date.now() - lastHardwareAt < 5000;
  if (hardwareActive) {
    state.source = "HARDWARE";
    return;
  }

  state.source = "SIMULATED";

  if (state.fanStatus === "ON") {
    state.aqi = Math.max(28, Math.round(state.aqi - (Math.random() * 3.5 + 1)));
    state.pm25 = Math.max(18, Math.round(state.pm25 - (Math.random() * 3 + 1)));
    state.gasPpm = Math.max(100, Math.round(state.gasPpm - (Math.random() * 6 + 2)));
    state.co2 = Math.max(410, Math.round(state.co2 - (Math.random() * 14 + 4)));
  } else {
    const delta = Math.random() * 3 - 1.3;
    state.aqi = Math.max(20, Math.min(240, Math.round(state.aqi + delta)));
    state.pm25 = Math.max(12, Math.min(180, Math.round(state.pm25 + delta * 0.8)));
    state.gasPpm = Math.max(90, Math.min(400, Math.round(state.gasPpm + delta * 2)));
    state.co2 = Math.max(380, Math.min(1200, Math.round(state.co2 + delta * 3)));
  }

  state.temperature = Math.max(18, Math.min(38, state.temperature + (Math.random() * 0.2 - 0.1)));
  state.humidity = Math.max(30, Math.min(85, state.humidity + (Math.random() * 0.4 - 0.2)));
  state.lastUpdated = new Date().toISOString();

  applyAutoFanAndAlerts();
  recordHistoryPoint();
}, 1000);

// ============================================================================
// API Routes
// ============================================================================
app.get("/api/health", (req, res) => {
  res.json({
    status: "success",
    message: "Backend connected successfully",
    geminiConfigured: Boolean(aiClient),
    source: state.source
  });
});

function getLatestPayload() {
  return {
    ...state,
    temperature: Number(state.temperature.toFixed(1)),
    humidity: Number(state.humidity.toFixed(1)),
    ai: computeRuleBasedAI(),
    alerts: alerts.slice(0, 8)
  };
}

app.get("/api/readings", (req, res) => res.json(getLatestPayload()));
app.get("/api/readings/latest", (req, res) => res.json(getLatestPayload()));

app.get("/api/history", (req, res) => res.json(history));
app.get("/api/readings/history", (req, res) => res.json(history));

// Hardware-ready endpoint: ESP32 posts sensor readings here
app.post("/api/readings", (req, res) => {
  const { temperature, humidity, pm25, gasPpm, co2, aqi } = req.body || {};

  if (typeof temperature === "number") state.temperature = temperature;
  if (typeof humidity === "number") state.humidity = humidity;
  if (typeof pm25 === "number") state.pm25 = Math.round(pm25);
  if (typeof gasPpm === "number") state.gasPpm = Math.round(gasPpm);
  if (typeof co2 === "number") state.co2 = Math.round(co2);
  if (typeof aqi === "number") {
    state.aqi = Math.round(aqi);
  } else if (typeof pm25 === "number") {
    state.aqi = Math.max(15, Math.min(300, Math.round(pm25 * 1.5)));
  } else if (typeof gasPpm === "number") {
    state.aqi = Math.max(15, Math.min(300, Math.round(gasPpm * 0.5)));
  }

  lastHardwareAt = Date.now();
  state.source = "HARDWARE";
  state.lastUpdated = new Date().toISOString();

  applyAutoFanAndAlerts();
  recordHistoryPoint();

  res.json({
    status: "ok",
    fanStatus: state.fanStatus,
    fanMode: state.fanMode,
    fanSpeed: state.fanSpeed,
    airStatus: state.airStatus
  });
});

// Fan status & control endpoints
function getFanPayload() {
  return {
    fanStatus: state.fanStatus,
    fanMode: state.fanMode,
    fanSpeed: state.fanSpeed
  };
}

app.get("/api/fan", (req, res) => res.json(getFanPayload()));
app.get("/api/fan/status", (req, res) => res.json(getFanPayload()));

app.post("/api/fan", (req, res) => {
  const { fanStatus, fanMode, fanSpeed } = req.body || {};

  if (fanMode === "AUTO" || fanMode === "MANUAL") state.fanMode = fanMode;
  if (fanStatus === "ON" || fanStatus === "OFF") {
    state.fanStatus = fanStatus;
    state.fanSpeed = fanStatus === "ON" ? (typeof fanSpeed === "number" ? fanSpeed : 75) : 0;
  }

  applyAutoFanAndAlerts();
  res.json({ status: "ok", ...getFanPayload() });
});

// Simulation endpoint (buttons or sliders)
app.post("/api/simulate", (req, res) => {
  const { type, pm25, temperature, humidity } = req.body || {};
  state.fanMode = "AUTO";

  if (type === "bad") {
    state.aqi = 148;
    state.pm25 = 92;
    state.gasPpm = 295;
    state.co2 = 940;
  } else if (type === "good") {
    state.aqi = 34;
    state.pm25 = 22;
    state.gasPpm = 112;
    state.co2 = 430;
  } else {
    if (typeof pm25 === "number") {
      state.pm25 = Math.round(pm25);
      state.aqi = Math.max(15, Math.min(300, Math.round(pm25 * 1.6)));
      state.gasPpm = Math.max(90, Math.min(400, Math.round(80 + pm25 * 2.2)));
      state.co2 = Math.max(380, Math.min(1200, Math.round(350 + pm25 * 6)));
    }
    if (typeof temperature === "number") state.temperature = temperature;
    if (typeof humidity === "number") state.humidity = humidity;
  }

  state.lastUpdated = new Date().toISOString();
  applyAutoFanAndAlerts();
  recordHistoryPoint();

  res.json({ status: "ok", ...getLatestPayload() });
});

// Gemini AI Analysis Endpoint
app.post("/api/ai/analyze", async (req, res) => {
  const fallback = computeRuleBasedAI();

  if (!aiClient) {
    return res.json({
      status: "ok",
      provider: "rule-based-fallback",
      analysis: fallback.recommendation
    });
  }

  try {
    const prompt = [
      "You are an indoor air quality assistant for a college IoT project.",
      `Current readings: AQI=${state.aqi}, PM2.5=${state.pm25} ug/m3, Temp=${state.temperature.toFixed(1)}C, Humidity=${state.humidity.toFixed(1)}%, Gas=${state.gasPpm} PPM, CO2=${state.co2} PPM.`,
      `Air status=${state.airStatus}, Ventilation fan=${state.fanStatus} (${state.fanMode} mode).`,
      "In 2-3 short, clear sentences: explain the current air condition and give one practical indoor ventilation/health recommendation."
    ].join(" ");

    const response = await aiClient.models.generateContent({
      model: "gemini-3.5-flash-lite",
      contents: prompt
    });

    const text = (response && response.text ? response.text : "").trim();
    if (!text) throw new Error("Empty Gemini response");

    return res.json({
      status: "ok",
      provider: "gemini-3.5-flash-lite",
      analysis: text
    });
  } catch (err) {
    return res.json({
      status: "ok",
      provider: "rule-based-fallback",
      analysis: `${fallback.recommendation} (Gemini offline/unavailable: ${err.message || "fallback used"})`
    });
  }
});

// Test Mobile Notification Endpoint
app.post("/api/notifications/test", (req, res) => {
  const isBad = state.airStatus === "BAD";
  const alert = pushAlert(
    isBad ? "BAD" : "GOOD",
    `TEST ALERT: Indoor Air is ${state.airStatus} (PM2.5: ${state.pm25} µg/m³)`,
    `Temp ${state.temperature.toFixed(1)}°C, Humidity ${state.humidity.toFixed(1)}%, Fan is ${state.fanStatus}.`
  );
  res.json({ status: "ok", alert, alerts: alerts.slice(0, 8) });
});

// Save ntfy.sh topic
app.post("/api/config", (req, res) => {
  const { ntfyTopic } = req.body || {};
  state.ntfyTopic = typeof ntfyTopic === "string" ? ntfyTopic.trim() : "";
  res.json({ status: "ok", ntfyTopic: state.ntfyTopic });
});

app.get("/", (req, res) => {
  res.sendFile(path.join(FRONTEND_DIR, "dashboard.html"));
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log("================================");
  console.log("AI AIR QUALITY SERVER STARTED");
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Gemini AI: ${aiClient ? "Configured" : "Not configured"}`);
  console.log("================================");
});
