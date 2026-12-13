const assert = require("node:assert/strict");
const { test } = require("node:test");
const { once } = require("node:events");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const path = require("node:path");
const { createApp } = require("./server");

async function start(options = {}) {
  const server = createApp({ filename: ":memory:", deviceKey: "test-device", apiKey: "", ...options });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    async request(route, { body, device = false, status = 200 } = {}) {
      const headers = {};
      if (device) headers.Authorization = "Bearer test-device";
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const response = await fetch(base + route, {
        method: body === undefined ? "GET" : "POST", headers, body: JSON.stringify(body)
      });
      assert.equal(response.status, status, route);
      return response.headers.get("content-type")?.includes("json") ? response.json() : response.text();
    },
    close: () => new Promise(resolve => server.close(resolve))
  };
}

test("serves the dashboard and handles sample status, fan, history, alerts, and validation", async t => {
  const app = await start();
  t.after(app.close);
  const { request } = app;
  assert.match(await request("/"), /Air Quality Overview/);
  assert.match(await request("/js/dashboard.js"), /function loadHistory/);
  assert.equal((await request("/api/readings")).source, "SIMULATED");
  const moderate = await request("/api/simulate", { body: { type: "moderate" } });
  assert.equal(moderate.airStatus, "Moderate");
  assert.equal(moderate.fanStatus, "OFF");
  const poor = await request("/api/simulate", { body: { type: "bad" } });
  assert.equal(poor.airStatus, "Poor");
  assert.equal(poor.fanStatus, "ON");
  await request("/api/simulate", { body: { type: "bad" } });
  assert.equal((await request("/api/alerts")).length, 1);
  assert.equal((await request("/api/fan", { body: { fanMode: "MANUAL", fanStatus: "OFF" } })).fanStatus, "OFF");
  assert.equal((await request("/api/fan", { body: { fanMode: "AUTO" } })).fanStatus, "ON");
  await request("/api/simulate", { body: { type: "good" } });
  assert.equal((await request("/api/fan")).fanStatus, "OFF");
  await request("/api/notifications/test", { body: {} });
  assert.deepEqual((await request("/api/alerts")).map(alert => alert.condition), ["Test", "Good", "Poor"]);
  assert.equal((await request("/api/history")).length, 5);
  assert.equal((await request("/api/history?after=2099-01-01")).length, 0);
  await request("/api/fan", { body: { fanMode: "AUTO", fanStatus: "ON" }, status: 400 });
  await request("/api/config", { body: { threshold: 10 }, status: 400 });
  await request("/api/simulate", { body: { humidity: 101 }, status: 400 });
  await request("/api/config", { body: { threshold: 70 } });
  assert.equal((await request("/api/simulate", { body: { type: "moderate" } })).airStatus, "Poor");
  assert.match((await request("/api/ai/analyze", { body: {}, status: 503 })).message, /API key/);
});

test("separates device readings and automatic commands from the virtual demo", async t => {
  let clock = 0;
  const app = await start({ now: () => clock });
  t.after(app.close);
  const { request } = app;
  const body = { temperature: 25, humidity: 55, pm25: 65, gasPpm: 100 };
  await request("/api/readings", { body, status: 401 });
  await request("/api/readings", { body: { humidity: 30 }, device: true, status: 400 });
  assert.equal((await request("/api/readings", { body, device: true })).fanStatus, "ON");
  assert.equal((await request("/api/readings")).source, "HARDWARE");
  await request("/api/fan", { body: { fanMode: "MANUAL", fanStatus: "OFF" } });
  assert.equal((await request("/api/fan", { device: true })).fanStatus, "ON");
  await request("/api/history/reset", { body: {} });
  assert.equal((await request("/api/history")).length, 0);
  assert.equal((await request("/api/history?source=HARDWARE")).length, 1);
  clock += 15000;
  assert.equal((await request("/api/fan", { device: true })).stale, true);
  assert.equal((await request("/api/fan", { device: true })).fanStatus, "OFF");
  assert.equal((await request("/api/readings")).source, "SIMULATED");
});

test("persists readings and alerts across restarts", async t => {
  const directory = mkdtempSync(path.join(tmpdir(), "smart-air-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const filename = path.join(directory, "history.sqlite");
  const first = await start({ filename });
  try {
    await first.request("/api/simulate", { body: { type: "bad" } });
  } finally {
    await first.close();
  }
  const second = await start({ filename });
  try {
    assert.equal((await second.request("/api/readings")).airStatus, "Poor");
    assert.equal((await second.request("/api/history")).length, 2);
    assert.equal((await second.request("/api/alerts")).length, 1);
  } finally {
    await second.close();
  }
});

test("Gemini returns a suggestion and handles quota and timeouts", async t => {
  const app = await start({
    apiKey: "mock-key",
    providerFetch: async (_url, options) => {
      assert.equal(options.headers["x-goog-api-key"], "mock-key");
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "Sample suggestion." }] } }] }));
    }
  });
  t.after(app.close);
  assert.equal((await app.request("/api/ai/analyze", { body: {} })).recommendation, "Sample suggestion.");
  const limited = await start({ apiKey: "mock-key", providerFetch: async () => new Response(null, { status: 429 }) });
  t.after(limited.close);
  assert.match((await limited.request("/api/ai/analyze", { body: {}, status: 429 })).message, /request limit/);
  const slow = await start({ apiKey: "mock-key", providerFetch: async () => { throw new DOMException("Timeout", "TimeoutError"); } });
  t.after(slow.close);
  assert.match((await slow.request("/api/ai/analyze", { body: {}, status: 504 })).message, /too long/);
});

test("area questions use only the selected saved readings, even when Gemini is unavailable", async t => {
  let providerCalls = 0;
  const app = await start({
    apiKey: "mock-key",
    providerFetch: async (_url, options) => {
      providerCalls++;
      const prompt = JSON.parse(options.body).contents[0].parts[0].text;
      assert.match(prompt, /"area":"Kitchen","source":"SIMULATED"/);
      assert.doesNotMatch(prompt, /"area":"classroom"|"area":"living-room"/);
      return new Response(null, { status: 429 });
    }
  });
  t.after(app.close);
  const { request } = app;
  assert.equal((await request("/api/demo/examples", { body: {} })).added, 9);
  assert.equal((await request("/api/demo/examples", { body: {} })).added, 0);
  const kitchen = { question: "How was the air in the Kitchen?", window: "week" };
  const insight = await request("/api/insights", { body: kitchen });
  assert.equal(insight.area, "Kitchen");
  assert.deepEqual(insight.readings.map(row => row.pm25), [23, 78, 44]);
  assert.deepEqual(insight.dustRange, { min: 23, max: 78 });
  assert.match(insight.message, /request limit/);
  const device = await request("/api/insights", { body: { ...kitchen, source: "HARDWARE" } });
  assert.equal(device.readings.length, 0);
  assert.equal(providerCalls, 1);
  await request("/api/insights", { body: { ...kitchen, area: "classroom" }, status: 400 });
  await request("/api/insights", { body: { question: "How is the air in an unknown room?" }, status: 400 });
  const filtered = await request("/api/history?area=classroom");
  assert.equal(filtered.length, 3);
  assert.ok(filtered.every(row => row.area === "classroom"));
});
