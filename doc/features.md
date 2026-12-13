# Project Features — AI-Based Air Quality Monitoring & Automatic Ventilation System

## Tech Stack (Minimal)
- **Frontend:** Pure HTML5, Custom CSS (no Tailwind), Vanilla JavaScript, Chart.js (CDN)
- **Backend:** Node.js, Express.js, `cors`, `dotenv`, `@google/genai` (Gemini API)
- **Mobile Push:** Browser Notification API + `ntfy.sh` + `/api/notifications/test`

---

## 1. Backend Features (`backend/server.js`)
1. **Static Frontend Hosting:** Serves the web dashboard directly on `http://localhost:5000`.
2. **In-Memory 1-Second Sensor Simulator:** Generates realistic indoor Temperature, Humidity, Gas/VOC (MQ-135 PPM), CO₂ (PPM), and AQI values every 1 second when no physical hardware is connected.
3. **AI Air Classification & Trend Prediction:**
   - Classifies indoor air as `GOOD` (AQI ≤ 50), `MODERATE` (51–100), or `BAD` (AQI > 100 or Gas > 200 PPM or CO₂ > 700 PPM).
   - Computes moving-average trend (`RISING`, `FALLING`, `STABLE`) and predicted AQI.
4. **Automatic Ventilation Logic:**
   - In `AUTO` mode, automatically switches `fanStatus` to `ON` when air becomes `BAD` and switches `fanStatus` to `OFF` once air is restored to `GOOD`.
   - Simulates gradual air purification while the fan is `ON`.
5. **Condition-Change Alert Log & Mobile Push:**
   - Records alerts only on `GOOD ↔ BAD` transitions to avoid spam.
   - Optionally forwards push notifications to `ntfy.sh` when a topic is configured.

### Backend API Endpoints
| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Backend health check & data source status |
| `GET` | `/api/readings` (or `/api/readings/latest`) | Live 1-second sensor readings (AQI, PM2.5, Temp, Humidity, Gas, CO₂), AI prediction, fan state & alerts |
| `POST` | `/api/readings` | **Hardware-ready:** ESP32/ESP8266 posts real sensor JSON here |
| `GET` | `/api/fan` (or `/api/fan/status`) | **Hardware-ready:** ESP32/ESP8266 polls relay state (`ON`/`OFF`) |
| `POST` | `/api/fan` | Toggle fan `ON`/`OFF` or `AUTO`/`MANUAL` from dashboard |
| `POST` | `/api/simulate` | Trigger `bad`/`good` preset or custom PM2.5/Temp/Humidity slider values |
| `POST` | `/api/ai/analyze` | **Gemini AI (`@google/genai`)** live analysis of current indoor readings |
| `POST` | `/api/notifications/test` | Trigger a test mobile push notification |
| `POST` | `/api/config` | Save optional `ntfy.sh` mobile push topic |
| `GET` | `/api/history` (or `/api/readings/history`) | Returns the last 30 sensor readings |

---

## 2. Frontend Features (`AI air quality monitor/AI air quality monitor/`)
1. **1-Second Live Indoor Dashboard (`dashboard.html`, `js/dashboard.js`):**
   - Polls `/api/readings` every 1 second and updates the AQI SVG gauge, Temperature, Humidity, Gas PPM, CO₂, and live `HH:MM:SS` clock.
   - Displays `SOURCE: SIMULATED` (or `SOURCE: HARDWARE` when ESP32 posts data).
2. **Live 1-Second Telemetry Chart (`js/chart.js`):**
   - Plots rolling Indoor AQI and Gas/VOC PPM every second using Chart.js.
3. **Ventilation Fan & Relay Panel:**
   - Animated spinning fan icon, PWM speed %, `AUTO`/`MANUAL` toggle, `Fan ON/OFF` override, and `RELAY D5: HIGH/LOW` indicator.
   - **Simulate Bad Air** and **Restore Good Air** buttons for instant demonstration.
4. **Mobile Notifications (`js/notification.js`):**
   - Live Mobile Push preview card showing the latest `GOOD` or `BAD` alert.
   - Browser Push Notification API support (`Enable Mobile Alerts` button) + optional `ntfy.sh` topic configuration for real Android/iOS push alerts + sound chime.
5. **Live AI Chat Assistant:**
   - Interactive chat box with quick-prompt buttons (`Air Status?`, `Turn On Fan`, `CO₂ & Gas?`, `Forecast`) that answers from live backend readings and can control the fan.

---

## 3. How to Run
```powershell
cd backend
node server.js
```
Then open **`http://localhost:5000`** in your browser.
