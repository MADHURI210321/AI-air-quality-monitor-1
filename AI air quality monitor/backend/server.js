const { fail } = require("./http-error");
const { gemini } = require("./gemini");
const { areas, defaultArea, findArea, areasInQuestion } = require("./areas");
const { createServer } = require("node:http");
const { readFileSync, existsSync, mkdirSync } = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");

const localEnv = path.join(__dirname, ".env");
const previousEnv = path.join(__dirname, "../../backend/.env");
if (existsSync(localEnv)) process.loadEnvFile(localEnv);
else if (existsSync(previousEnv)) process.loadEnvFile(previousEnv);

const samples = {
  good: { aqi: 42, pm25: 24, temperature: 28, humidity: 58, gasPpm: 120 },
  moderate: { aqi: 76, pm25: 43, temperature: 28, humidity: 60, gasPpm: 165 },
  bad: { aqi: 148, pm25: 92, temperature: 29, humidity: 63, gasPpm: 295 }
};
const ranges = { aqi: [0, 500], pm25: [0, 5000], temperature: [-40, 85], humidity: [0, 100], gasPpm: [0, 100000] };

async function readBody(request) {
  if (!/^application\/json(?:;|$)/i.test(request.headers["content-type"] || "")) {
    fail(415, "Send an application/json request.");
  }
  let body = "";
  for await (const part of request) {
    body += part;
    if (body.length > 4096) fail(413, "Request is too large.");
  }
  try {
    const data = JSON.parse(body);
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {}
  fail(400, "Send a valid JSON object.");
}

function validate(fields, keys) {
  const result = {};
  for (const key of keys) {
    const value = fields[key];
    const [min, max] = ranges[key];
    if (!Number.isFinite(value) || value < min || value > max) {
      fail(400, `${key} must be a number from ${min} to ${max}.`);
    }
    result[key] = value;
  }
  return result;
}

function createApp({
  filename = path.join(__dirname, "data", "air.sqlite"),
  deviceKey = process.env.DEVICE_API_KEY,
  apiKey = process.env.GEMINI_API_KEY,
  model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite",
  providerFetch = fetch,
  now = Date.now
} = {}) {
  if (filename !== ":memory:") mkdirSync(path.dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    CREATE TABLE IF NOT EXISTS readings (
      id INTEGER PRIMARY KEY, timestamp TEXT NOT NULL, source TEXT NOT NULL, data TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS reading_date ON readings(source, timestamp);
    CREATE TABLE IF NOT EXISTS alerts (id INTEGER PRIMARY KEY, timestamp TEXT NOT NULL, data TEXT NOT NULL);
  `);
  let threshold = 100;
  let demo;
  let hardware;
  let hardwareAt = -Infinity;
  let fanMode = "AUTO";
  let manualStatus = "OFF";
  const previousStatus = new Map();
  let aiPending = false;

  function statusFor(reading) {
    const scoreLimit = reading.source === "HARDWARE" ? 100 : threshold;
    if (reading.aqi > scoreLimit || reading.pm25 > 60 || reading.gasPpm > 200) return "Poor";
    if (reading.aqi > 50 || reading.pm25 > 35) return "Moderate";
    return "Good";
  }

  function addAlert(title, message, source, condition) {
    const timestamp = new Date().toISOString();
    db.prepare("INSERT INTO alerts (timestamp, data) VALUES (?, ?)")
      .run(timestamp, JSON.stringify({ title, message, source, condition }));
  }

  function checkTransition(reading) {
    const { source, area } = reading;
    const key = source + ":" + area;
    const status = statusFor(reading);
    const before = previousStatus.get(key);
    if (status === "Poor" && before !== "Poor") {
      addAlert("Pollution is high", "The reading crossed the project's pollution limit.", source, status);
    } else if (before === "Poor" && status !== "Poor") {
      addAlert("Pollution has dropped", `Air quality is now ${status.toLowerCase()}.`, source, status);
    }
    previousStatus.set(key, status);
  }

  function record(values, source, { area = defaultArea, timestamp = new Date().toISOString(), example = false } = {}) {
    const reading = { ...values, area, source, lastUpdated: timestamp };
    if (example) reading.example = true;
    db.prepare("INSERT INTO readings (timestamp, source, data) VALUES (?, ?, ?)")
      .run(reading.lastUpdated, source, JSON.stringify({ ...reading, airStatus: statusFor(reading) }));
    if (!example) checkTransition(reading);
    return reading;
  }

  function latest() {
    return now() - hardwareAt < 15000 ? hardware : demo;
  }

  function getFan(reading, mode = fanMode) {
    const fanStatus = mode === "AUTO" ? (statusFor(reading) === "Poor" ? "ON" : "OFF") : manualStatus;
    return { fanMode: mode, fanStatus, fanSpeed: fanStatus === "ON" ? 100 : 0 };
  }

  function snapshot() {
    const reading = latest();
    return { ...reading, airStatus: statusFor(reading), ...getFan(demo), threshold };
  }

  function requireDevice(request) {
    if (!deviceKey) fail(503, "Device integration is disabled. Set DEVICE_API_KEY to enable it.");
    if (request.headers.authorization !== `Bearer ${deviceKey}`) fail(401, "A valid device key is required.");
  }

  function historyRows({ source, after = "0000", before = "9999", area = null, limit = 1000 }) {
    return db.prepare(`
      SELECT data FROM readings WHERE source = ? AND timestamp >= ? AND timestamp < ?
        AND (? IS NULL OR COALESCE(json_extract(data, '$.area'), ?) = ?)
      ORDER BY timestamp DESC, id DESC LIMIT ?
    `).all(source, after, before, area, defaultArea, area, limit)
      .map(row => ({ area: defaultArea, ...JSON.parse(row.data) })).reverse();
  }

  function seedExamples() {
    const exists = db.prepare("SELECT 1 FROM readings WHERE source = 'SIMULATED' AND json_extract(data, '$.example') = 1 LIMIT 1").get();
    if (exists) return 0;
    db.exec("BEGIN");
    try {
      for (const area of areas) {
        area.sampleDust.forEach((pm25, index) => {
          const timestamp = new Date(now() - [50, 28, 4][index] * 3600000).toISOString();
          record({ ...samples.good, pm25, aqi: Math.round(pm25 * 1.7) }, "SIMULATED", { area: area.id, timestamp, example: true });
        });
      }
      db.exec("COMMIT");
      return areas.length * 3;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }

  function prepareInsight(body) {
    if (typeof body.question !== "string" || !body.question.trim() || body.question.length > 240) {
      fail(400, "Enter a question from 1 to 240 characters.");
    }
    const question = body.question.trim();
    const mentions = areasInQuestion(question);
    const selected = body.area ? findArea(body.area) : null;
    if (body.area && !selected) fail(400, "Choose an area from the list.");
    if (mentions.length > 1 || (selected && mentions.length === 1 && mentions[0] !== selected)) {
      fail(400, "Ask about one area at a time. Make the selected area match your question.");
    }
    const area = selected || mentions[0];
    if (!area) fail(400, "Choose an area or name one in your question.");
    const source = body.source || "SIMULATED";
    const window = body.window || "recent";
    const hours = { recent: null, day: 24, week: 168 };
    if (!["SIMULATED", "HARDWARE"].includes(source) || !Object.hasOwn(hours, window)) {
      fail(400, "Choose a valid source and time range.");
    }
    const after = hours[window] ? new Date(now() - hours[window] * 3600000).toISOString() : "0000";
    const readings = historyRows({ source, after, area: area.id, limit: 12 });
    const dust = readings.map(reading => reading.pm25);
    const dustRange = dust.length ? { min: Math.min(...dust), max: Math.max(...dust) } : null;
    return { question, area: area.name, source, window, readings, dustRange };
  }

  const lastDemo = db.prepare(`
    SELECT data FROM readings WHERE source = 'SIMULATED' AND COALESCE(json_extract(data, '$.example'), 0) = 0
    ORDER BY id DESC LIMIT 1
  `).get();
  demo = lastDemo ? { area: defaultArea, ...JSON.parse(lastDemo.data) } : record(samples.good, "SIMULATED");
  previousStatus.set("SIMULATED:" + demo.area, statusFor(demo));
  const assets = new Map([
    ["/", ["dashboard.html", "text/html"]], ["/index.html", ["dashboard.html", "text/html"]],
    ["/dashboard.html", ["dashboard.html", "text/html"]], ["/css/style.css", ["css/style.css", "text/css"]],
    ["/js/chart.js", ["js/chart.js", "text/javascript"]], ["/js/dashboard.js", ["js/dashboard.js", "text/javascript"]],
    ["/js/insights.js", ["js/insights.js", "text/javascript"]],
    ["/js/api.js", ["js/api.js", "text/javascript"]]
  ]);

  async function route(request, response) {
    const url = new URL(request.url, "http://localhost");
    const { pathname, searchParams } = url;
    if (request.method === "GET") {
      if (assets.has(pathname)) {
        const [file, type] = assets.get(pathname);
        response.writeHead(200, { "Content-Type": `${type}; charset=utf-8` });
        response.end(readFileSync(path.join(__dirname, "..", file)));
        return;
      }
      if (["/history.html", "/ai.html", "/reports.html", "/login.html", "/settings.html"].includes(pathname)) {
        const anchors = { "/history.html": "#history", "/ai.html": "#insights", "/reports.html": "#history" };
        response.writeHead(302, { Location: `/${anchors[pathname] || ""}` }).end();
        return;
      }
      if (pathname === "/api/health") return { status: "ok", source: latest().source, geminiConfigured: Boolean(apiKey) };
      if (pathname === "/api/areas") return areas.map(({ id, name }) => ({ id, name }));
      if (["/api/readings", "/api/readings/latest"].includes(pathname)) return snapshot();
      if (["/api/fan", "/api/fan/status"].includes(pathname)) {
        if (request.headers.authorization) {
          requireDevice(request);
          if (latest().source !== "HARDWARE") return { fanMode: "AUTO", fanStatus: "OFF", fanSpeed: 0, stale: true };
          return { ...getFan(hardware, "AUTO"), stale: false };
        }
        return { ...getFan(demo), simulated: true };
      }
      if (pathname === "/api/alerts") {
        return db.prepare("SELECT * FROM alerts ORDER BY id DESC LIMIT 50").all()
          .map(row => ({ ...JSON.parse(row.data), id: row.id, timestamp: row.timestamp }));
      }
      if (["/api/history", "/api/readings/history"].includes(pathname)) {
        const boundary = (key, fallback) => {
          const value = searchParams.get(key);
          if (value === null) return fallback;
          const date = new Date(value);
          if (!Number.isFinite(date.getTime())) fail(400, "Choose a valid date range.");
          return date.toISOString();
        };
        const after = boundary("after", "0000");
        const before = boundary("before", "9999");
        const source = searchParams.get("source") || "SIMULATED";
        if (!["SIMULATED", "HARDWARE"].includes(source) || after >= before) fail(400, "Choose a valid source and date range.");
        const area = searchParams.get("area");
        if (area !== null && !findArea(area)) fail(400, "Choose an area from the list.");
        return historyRows({ source, after, before, area });
      }
    }
    if (request.method === "POST" && pathname.startsWith("/api/")) {
      const body = await readBody(request);
      if (pathname === "/api/readings") {
        requireDevice(request);
        const required = ["pm25", "temperature", "humidity", "gasPpm"];
        const readings = validate(body, Object.hasOwn(body, "aqi") ? [...required, "aqi"] : required);
        readings.aqi ??= Math.min(300, Math.round(readings.pm25 * 1.7));
        if (body.area !== undefined && !findArea(body.area)) fail(400, "Choose a registered device area.");
        hardware = record(readings, "HARDWARE", { area: body.area });
        hardwareAt = now();
        return { ...hardware, airStatus: statusFor(hardware), ...getFan(hardware, "AUTO") };
      }
      if (pathname === "/api/simulate") {
        const { type } = body;
        if (type !== undefined && !Object.hasOwn(samples, type)) fail(400, "Choose good, moderate, or bad.");
        const keys = ["pm25", "temperature", "humidity"].filter(key => Object.hasOwn(body, key));
        if (type === undefined && keys.length === 0) fail(400, "Choose a sample or enter a reading.");
        const area = body.area ?? demo.area;
        if (!findArea(area)) fail(400, "Choose an area from the list.");
        const baseline = area === demo.area
          ? Object.fromEntries(Object.keys(ranges).map(key => [key, demo[key]]))
          : samples.good;
        const values = { ...(samples[type] || baseline), ...validate(body, keys) };
        if (keys.includes("pm25")) values.aqi = Math.min(300, Math.round(values.pm25 * 1.7));
        demo = record(values, "SIMULATED", { area });
        return snapshot();
      }
      if (pathname === "/api/fan") {
        const { fanMode: mode, fanStatus } = body;
        if (!["AUTO", "MANUAL"].includes(mode) || (fanStatus !== undefined && (mode !== "MANUAL" || !["ON", "OFF"].includes(fanStatus)))) {
          fail(400, "Choose automatic or manual mode. Only manual mode accepts an on or off command.");
        }
        if (mode === "MANUAL") manualStatus = fanStatus || getFan(demo).fanStatus;
        fanMode = mode;
        return snapshot();
      }
      if (pathname === "/api/config") {
        if (!Number.isInteger(body.threshold) || body.threshold < 51 || body.threshold > 300) fail(400, "Enter a whole air score from 51 to 300.");
        threshold = body.threshold;
        checkTransition(demo);
        return snapshot();
      }
      if (pathname === "/api/notifications/test") {
        addAlert("Test alert", "This test message checks how alerts appear.", "TEST", "Test");
        return { status: "ok" };
      }
      if (pathname === "/api/history/reset") {
        db.prepare("DELETE FROM readings WHERE source = 'SIMULATED'").run();
        return { status: "ok" };
      }
      if (pathname === "/api/demo/examples") return { added: seedExamples() };
      if (pathname === "/api/insights") {
        const insight = prepareInsight(body);
        if (!insight.readings.length) return { ...insight, message: "No saved readings match this area and time range." };
        if (aiPending) return { ...insight, message: "Gemini is busy. The saved readings are available below." };
        aiPending = true;
        try {
          const answer = await gemini({
            area: insight.area, source: insight.source, period: insight.window, readings: insight.readings
          }, apiKey, model, providerFetch, insight.question);
          return { ...insight, answer: answer.recommendation, provider: answer.provider };
        } catch (error) {
          return { ...insight, message: error.status ? error.message : "Gemini could not explain these readings." };
        } finally {
          aiPending = false;
        }
      }
      if (pathname === "/api/ai/analyze") {
        if (aiPending) fail(429, "A suggestion is already loading. Try again shortly.");
        aiPending = true;
        try {
          return await gemini(snapshot(), apiKey, model, providerFetch);
        } finally {
          aiPending = false;
        }
      }
    }
    fail(404, "This page or action was not found.");
  }

  const server = createServer(async (request, response) => {
    const started = Date.now();
    const id = require("node:crypto").randomUUID().slice(0, 8);
    const pathname = request.url.split("?")[0];
    response.setHeader("X-Request-ID", id);
    response.setHeader("Cache-Control", "no-store");
    response.on("finish", () => {
      if (request.method === "POST" || response.statusCode >= 400 || process.env.DEBUG_AIR === "1") {
        const log = response.statusCode >= 400 ? console.warn : console.info;
        log("[HTTP]", id, request.method, pathname, response.statusCode, Date.now() - started, "ms");
      }
    });
    try {
      const result = await route(request, response);
      if (pathname === "/api/insights" && result) {
        console.info("[Ask AI]", id, { source: result.source, count: result.readings.length, outcome: result.answer ? "Gemini answered" : result.message });
      }
      if (!response.writableEnded) response.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(result));
    } catch (error) {
      if (!error.status) console.error(error);
      if (!response.headersSent) {
        response.writeHead(error.status || 500, { "Content-Type": "application/json" })
          .end(JSON.stringify({ message: error.status ? error.message : "The server could not finish this request." }));
      } else response.end();
    }
  });
  server.on("close", () => db.close());
  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT || 5000);
  const host = process.env.HOST || "127.0.0.1";
  createApp().listen(port, host, () => console.log(`Smart Air Monitor is running at http://${host}:${port}`));
}

module.exports = { createApp };
