// Shared by the dashboard and Ask AI. Match the request ID with the Node console.
async function api(route, body) {
  const method = body === undefined ? "GET" : "POST";
  const name = route.split("?")[0];
  const options = { method, signal: AbortSignal.timeout(16000) };
  if (body !== undefined) {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(body);
  }
  let requestId;
  try {
    const response = await fetch("/api/" + route, options);
    requestId = response.headers.get("X-Request-ID");
    if (!response.headers.get("content-type")?.includes("application/json")) {
      throw new Error("Open the dashboard through the Smart Air Monitor server.");
    }
    const result = await response.json();
    if (!response.ok) throw new Error(result.message || "The request could not be completed.");
    if (name === "insights" && result.message) {
      console.info("[Ask AI]", result.message, { requestId });
    } else if (method === "POST") {
      console.info("[Dashboard]", method, name, response.status, { requestId });
    }
    return result;
  } catch (error) {
    console.warn("[Dashboard] Request failed", { method, name, requestId, reason: error.message });
    throw error;
  }
}
