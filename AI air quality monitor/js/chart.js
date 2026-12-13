const ChartEngine = (() => {
  const canvas = document.getElementById("liveAQIChart");
  const context = canvas.getContext("2d");
  let readings = [];

  function draw() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (!width || !height) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = height * scale;
    context.scale(scale, scale);
    if (!readings.length) return;

    const left = 38;
    const bottom = height - 24;
    const top = 14;
    const plotWidth = width - left - 12;
    const maximum = Math.ceil(Math.max(100, ...readings.map(reading => reading.aqi)) / 50) * 50;
    const timestamps = readings.map(reading => new Date(reading.lastUpdated).getTime());
    const start = timestamps[0];
    const duration = timestamps.at(-1) - start;
    const y = value => bottom - value / maximum * (bottom - top);
    context.font = "12px system-ui";

    for (let line = 0; line <= 4; line++) {
      const value = Math.round(maximum * line / 4);
      context.strokeStyle = "#dfe7dc";
      context.beginPath();
      context.moveTo(left, y(value));
      context.lineTo(width - 12, y(value));
      context.stroke();
      context.fillStyle = "#465c4d";
      context.fillText(value, 4, y(value) + 4);
    }

    context.beginPath();
    for (const [index, reading] of readings.entries()) {
      const x = left + plotWidth * (duration ? (timestamps[index] - start) / duration : 0.5);
      if (index === 0) context.moveTo(x, y(reading.aqi));
      else context.lineTo(x, y(reading.aqi));
    }
    context.lineWidth = 2;
    context.strokeStyle = "#27834d";
    context.stroke();
    if (readings.length === 1) {
      context.beginPath();
      context.arc(left + plotWidth / 2, y(readings[0].aqi), 4, 0, 2 * Math.PI);
      context.fillStyle = "#27834d";
      context.fill();
    }
    context.fillStyle = "#465c4d";
    context.fillText("Air score over time", left, height - 4);
  }

  new ResizeObserver(draw).observe(canvas.parentElement);
  return {
    show(rows) {
      readings = rows;
      draw();
    }
  };
})();
