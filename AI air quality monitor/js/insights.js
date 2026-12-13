// Ask the server for evidence and an explanation. The table always uses saved rows.
element("insights-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = element("insights-submit");
  const status = element("insights-message");
  const result = element("insights-result");
  if (button.disabled) return;
  button.disabled = true;
  result.hidden = true;
  status.textContent = "Looking up saved readings and asking Gemini…";
  try {
    const insight = await api("insights", {
      question: element("insights-question").value,
      area: element("insights-area").value,
      source: element("insights-source").value,
      window: element("insights-window").value
    });
    const source = insight.source === "SIMULATED" ? "Sample data" : "Device readings";
    const period = { recent: "Most recent", day: "Last 24 hours", week: "Last 7 days" };
    element("insights-title").textContent = insight.area + " · " + source;
    let summary = period[insight.window] + " · " + insight.readings.length + " saved readings shown";
    if (insight.dustRange) {
      const { min, max } = insight.dustRange;
      summary += min === max ? " · Dust: " + min + " µg/m³" : " · Dust: " + min + "–" + max + " µg/m³";
    }
    element("insights-summary").textContent = summary;
    element("insights-answer").textContent = insight.answer ? "Gemini: " + insight.answer : insight.message;
    const body = element("insights-rows");
    body.replaceChildren();
    for (const reading of insight.readings.slice().reverse()) {
      const row = body.insertRow();
      for (const value of readingColumns(reading)) row.insertCell().textContent = value;
    }
    body.closest(".table-wrap").hidden = !insight.readings.length;
    status.textContent = "";
    result.hidden = false;
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});

element("load-examples").addEventListener("click", async event => {
  const button = event.currentTarget;
  const status = element("insights-message");
  button.disabled = true;
  try {
    const result = await api("demo/examples", {});
    await loadHistory();
    status.textContent = result.added
      ? "Example readings loaded for Living Room, Kitchen, and Classroom."
      : "Example readings are already saved.";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
});
