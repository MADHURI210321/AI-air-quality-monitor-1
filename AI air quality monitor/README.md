# Smart Air Monitor

## Start here

The Git repository contains this app folder, an older sibling `backend/`, and `doc/` with the project notes. Run commands **in the folder containing this README**. Its `backend/server.js` serves the dashboard, stores readings, and calls Gemini. The older sibling server is a separate implementation.

```text
Browser
  dashboard.html     layout and controls
  js/dashboard.js    readings, fan, history, and alerts
  js/insights.js     questions and supporting readings
  js/chart.js        history chart
        |
     js/api.js       sends requests and logs failures
        |
  backend/server.js  HTTP routes, fan rules, and SQLite storage
        |--- backend/areas.js    registered rooms
        |--- backend/gemini.js   provider requests and error handling
        |--- backend/data/       saved readings and alerts
```

### Find a problem

1. Start the server and open the dashboard. In the browser, open **Developer tools → Console**. The first successful reading prints its source.
2. Try **Fan Control → Poor air**. The browser and server both print the same request ID for the action. A server line such as `POST /api/simulate 200` means the server accepted the sample. Check the displayed status, fan, and history row to confirm the visible result.
3. Try **Ask AI**. The server logs the number of matching readings and whether Gemini answered. Zero rows means the selected room, source, and dates returned no evidence. A Gemini HTTP 429 means the provider limited the request. A connection error includes the network error code when available.
4. For detailed logs in PowerShell, set `$env:DEBUG_AIR='1'` before starting the server. This includes routine reads. Use `Remove-Item Env:DEBUG_AIR` before restarting to return to normal logging.
5. Run `node --test backend/server.test.js` for repeatable checks using temporary storage and simulated Gemini responses.

Run `node backend/server.js` with Node.js 24 or newer. Open [the dashboard](http://localhost:5000). The server creates its SQLite database in `backend/data/`. Run `node --test backend/server.test.js` to check the software and device API without a Google account or sensors.

Open **Fan Control → Try sample readings and limits**. Choose **Poor air** to save a reading, turn the virtual fan on in automatic mode, and record a warning. Choose **Good air** to see recovery. Use **History** to filter and download the saved rows, or clear sample history. Use **Alerts** to add a test alert. Browser notifications depend on browser permissions and an open dashboard.

For AI Insights, copy `backend/.env.example` to `backend/.env` and enter your Gemini API key there. The server also looks for the earlier sibling backend's `.env` when the local file is absent. The key stays on the server. A missing key, model error, request limit, or timeout is shown in AI Insights.

## Try an area question

1. Click **Load example readings** to save sample history for Living Room, Kitchen, and Classroom.
2. Ask **How was the air in the Kitchen?** or choose an area from the list. Use the time range control to narrow the lookup. Each answer uses up to 12 saved readings from one area and source.
3. Read the Gemini explanation alongside the timestamped rows and dust range. The same rows are available when Gemini is unavailable. Choose **Device readings** once the device has uploaded measurements for that area.

## How the app works

| File | What to change here |
| --- | --- |
| `dashboard.html` and `css/style.css` | Change page layout, labels, and appearance. |
| `js/dashboard.js` | Change dashboard controls, history filters, and CSV. |
| `js/api.js` | Change shared request handling, timeout, and browser console logs. |
| `js/insights.js` | Change the question form and how the explanation and evidence appear. |
| `js/chart.js` | Change the history chart. |
| `backend/server.js` | Change API routes, SQLite queries, classification, fan rules, and alerts. |
| `backend/areas.js` | Register rooms and set the example dust values. |
| `backend/gemini.js` | Change the prompt, Gemini request, and provider error messages. |

The question form sends the question, area, source, and time range to `POST /api/insights`. The server selects the matching rows from SQLite, calculates the dust range, and sends the question and rows to Gemini. The browser builds the evidence table from the returned SQLite rows and displays Gemini's text separately.

With hardware, the ESP32 measures the room and sends readings to SQLite through the backend. The backend assigns Good, Moderate, or Poor, creates alerts, and returns the automatic fan command. Gemini is the part that answers questions and explains changes in the saved readings in everyday language. Its output has no route to change readings, limits, alerts, or fan commands.

## Future device connection

The server listens on loopback by default. For a trusted local network, set `HOST=0.0.0.0` and set a secret `DEVICE_API_KEY`. Keep the port private on the local network. The device sends `Authorization: Bearer <device key>` and `Content-Type: application/json` to `POST /api/readings`.

```json
{"area":"kitchen","temperature":28,"humidity":58,"pm25":24,"gasPpm":120}
```

Send temperature in Celsius, humidity in percent, dust in µg/m³, and gas in calibrated ppm. You can include an `aqi` score from 0 to 500. Otherwise the server calculates a project score from dust using `min(300, round(pm25 * 1.7))`. This project score and the Poor cutoffs are demonstration rules.

The optional `area` field accepts `living-room`, `kitchen`, or `classroom` and defaults to Living Room for older clients. The current device command tracks the latest upload from one ESP32. Simultaneous devices will need separate identities and fan commands.

The upload response includes `airStatus` and the automatic `fanStatus` of `ON` or `OFF`. The device can also read `GET /api/fan` with the same key. After 15 seconds without a reading, the device route returns `fanStatus: "OFF"` and `stale: true`, and the dashboard returns to sample readings. Firmware should handle lost responses locally. The website's virtual fan buttons and demo score limit apply only to the demo. Device readings have their own history filter and are preserved when sample history is cleared.
