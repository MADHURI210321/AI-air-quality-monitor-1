/**
 * Notification, Toast & Mobile Push Alert System (No Tailwind)
 */

const NotificationSystem = (function() {
  let toastContainer = null;
  let lastAlertId = null;
  let ntfyTopic = localStorage.getItem("aeroai_ntfy_topic") || "";

  function ensureToastContainer() {
    toastContainer = document.getElementById("toast-container");
    if (!toastContainer) {
      toastContainer = document.createElement("div");
      toastContainer.id = "toast-container";
      document.body.appendChild(toastContainer);
    }
  }

  function playAlertTone(isBad) {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = isBad ? "sawtooth" : "sine";
      osc.frequency.setValueAtTime(isBad ? 640 : 523.25, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.start();
      osc.stop(ctx.currentTime + 0.3);
    } catch (e) {
      // Ignore audio block before user interaction
    }
  }

  function sendBrowserPush(title, message) {
    if ("Notification" in window && Notification.permission === "granted") {
      try {
        new Notification(title, { body: message, tag: "aeroai-air-quality" });
      } catch (e) {}
    }
  }

  return {
    init: function() {
      ensureToastContainer();
      this.updatePushStatusUI();
    },

    requestMobilePushPermission: async function() {
      if (!("Notification" in window)) {
        this.showToast("Not Supported", "Browser Push API is unavailable. Mobile preview & ntfy.sh still work.", "warning");
        return false;
      }
      const permission = await Notification.requestPermission();
      this.updatePushStatusUI();
      if (permission === "granted") {
        this.showToast("Mobile Alerts Enabled", "You will receive push alerts when air is GOOD or BAD.", "success");
        sendBrowserPush("AeroAI Mobile Alerts Active", "Monitoring indoor air quality every 1 second.");
        return true;
      }
      this.showToast("Permission Denied", "In-app mobile preview and ntfy.sh remain active.", "warning");
      return false;
    },

    setNtfyTopic: function(topic) {
      ntfyTopic = (topic || "").trim();
      localStorage.setItem("aeroai_ntfy_topic", ntfyTopic);
      this.updatePushStatusUI();
      if (ntfyTopic) {
        this.showToast("ntfy.sh Saved", `Push alerts will be sent to topic "${ntfyTopic}".`, "success");
      }
      return ntfyTopic;
    },

    getNtfyTopic: function() {
      return ntfyTopic;
    },

    updatePushStatusUI: function() {
      const statusEl = document.getElementById("mobile-push-status");
      if (!statusEl) return;
      const browserGranted = ("Notification" in window) && Notification.permission === "granted";
      if (browserGranted || ntfyTopic) {
        statusEl.innerText = ntfyTopic ? `PUSH + NTFY (${ntfyTopic})` : "PUSH ACTIVE";
        statusEl.className = "aqi-badge badge-good";
      } else {
        statusEl.innerText = "IN-APP PREVIEW";
        statusEl.className = "aqi-badge badge-moderate";
      }
    },

    syncAlertsFromBackend: function(alerts) {
      if (!Array.isArray(alerts) || alerts.length === 0) return;

      const latest = alerts[0];
      if (lastAlertId !== null && latest.id !== lastAlertId) {
        const isBad = latest.condition === "BAD";
        this.showToast(latest.title, latest.message, isBad ? "danger" : "success", 4500);
        playAlertTone(isBad);
        sendBrowserPush(latest.title, latest.message);
      }
      lastAlertId = latest.id;

      this.renderMobilePreview(alerts);
    },

    renderMobilePreview: function(alerts) {
      const preview = document.getElementById("mobile-notification-preview");
      const log = document.getElementById("notification-feed-list");
      const latest = alerts[0];
      if (!latest) return;

      const isBad = latest.condition === "BAD";
      if (preview) {
        preview.innerHTML = `
          <div class="mobile-card ${isBad ? "mobile-card-bad" : "mobile-card-good"}">
            <div class="mobile-card-top">
              <span>AeroAI Mobile Push</span>
              <span>${latest.time}</span>
            </div>
            <div class="mobile-card-title">${latest.title}</div>
            <div class="mobile-card-msg">${latest.message}</div>
          </div>
        `;
      }

      if (log) {
        log.innerHTML = alerts.slice(0, 6).map(a => `
          <div class="alert-item">
            <span>${a.title}</span>
            <span class="${a.condition === "BAD" ? "aqi-bad" : "aqi-good"}">${a.time}</span>
          </div>
        `).join("");
      }
    },

    showToast: function(title, message, type = "info", duration = 4000) {
      ensureToastContainer();
      const toast = document.createElement("div");
      toast.className = `toast toast-${type}`;
      toast.innerHTML = `
        <div class="toast-title">${title}</div>
        <div class="toast-msg">${message}</div>
      `;
      toastContainer.appendChild(toast);
      setTimeout(() => toast.classList.add("show"), 10);
      setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => toast.remove(), 250);
      }, duration);
    }
  };
})();

document.addEventListener("DOMContentLoaded", () => NotificationSystem.init());
