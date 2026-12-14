
const BASE_URL = "https://speed.cloudflare.com";

const PING_COUNT = 5;
const DOWNLOAD_DURATION = 8000;
const UPLOAD_DURATION = 8000;
const DOWNLOAD_CHUNK_SIZE = 10000000;
const UPLOAD_CHUNK_SIZE = 2000000;
const MAX_SPEED_MBPS = 400;

const speedCircle = document.getElementById("speedCircle");
const speedArc = document.getElementById("speedArc");
const mainSpeed = document.getElementById("mainSpeed");
const decimalSpeed = document.getElementById("decimalSpeed");
const speedUnit = document.getElementById("speedUnit");

const downloadSpeed = document.getElementById("downloadSpeed");
const downloadUnit = document.getElementById("downloadUnit");
const uploadSpeed = document.getElementById("uploadSpeed");
const uploadUnit = document.getElementById("uploadUnit");
const pingElement = document.getElementById("ping");

const startButton = document.getElementById("startButton");
const buttonText = startButton.querySelector(".button-text");
const statusIndicator = document.getElementById("statusIndicator");
const statusText = document.getElementById("status");
const speedUnitSelect = document.getElementById("speedUnitSelect");

let currentDownloadMbps = 0;
let currentUploadMbps = 0;
let testRunning = false;
let selectedUnit = "MB/s";

function convertSpeed(mbps, unit) {
  switch (unit) {
    case "KB/s":
      return mbps * 125;
    case "MB/s":
      return mbps / 8;
    case "Mbps":
      return mbps;
    case "GB/s":
      return mbps / 8000;
    case "Gbps":
      return mbps / 1000;
    default:
      return mbps / 8;
  }
}

function formatSpeed(value) {
  if (!Number.isFinite(value)) return "0.00";

  if (value >= 100) return value.toFixed(1);
  return value.toFixed(2);
}

function displaySpeed(mbps) {
  const converted = convertSpeed(mbps, selectedUnit);
  const formatted = formatSpeed(converted);
  const parts = formatted.split(".");

  mainSpeed.textContent = parts[0];
  decimalSpeed.textContent = parts[1] || "00";
  speedUnit.textContent = selectedUnit;
}

function updateResults() {
  downloadSpeed.textContent = formatSpeed(
    convertSpeed(currentDownloadMbps, selectedUnit)
  );
  downloadUnit.textContent = selectedUnit;

  uploadSpeed.textContent = formatSpeed(
    convertSpeed(currentUploadMbps, selectedUnit)
  );
  uploadUnit.textContent = selectedUnit;
}

function showSpeed() {
  speedCircle.classList.add("show-speed", "wifi-hidden");
}

function resetSpeedDisplay() {
  speedCircle.classList.remove("show-speed", "wifi-hidden");

  mainSpeed.textContent = "0";
  decimalSpeed.textContent = "00";

  speedArc.style.strokeDasharray = "0 615.75";
  currentDownloadMbps = 0;
  currentUploadMbps = 0;

  updateResults();
}

function updateSpeedArc(mbps) {
  const circumference = 615.75;
  const visibleArc = 461.81;

  const progress = Math.min(mbps / MAX_SPEED_MBPS, 1);
  const filledLength = visibleArc * progress;

  speedArc.style.strokeDasharray =
    `${filledLength} ${circumference - filledLength}`;
}

function updateLiveDownload(mbps) {
  currentDownloadMbps = mbps;

  showSpeed();
  displaySpeed(mbps);
  updateSpeedArc(mbps);
  updateResults();
}

function setStatus(message, state = "") {
  statusText.textContent = message;
  statusIndicator.classList.remove("running", "error");

  if (state) {
    statusIndicator.classList.add(state);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function measurePing() {
  setStatus("Measuring ping...");

  const pingResults = [];

  for (let i = 0; i < PING_COUNT; i++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    try {
      const start = performance.now();

      const response = await fetch(
        `${BASE_URL}/__down?bytes=1000&cache=${Date.now()}-${i}`,
        {
          cache: "no-store",
          signal: controller.signal
        }
      );

      if (!response.ok) {
        throw new Error("Ping request failed");
      }

      await response.arrayBuffer();

      const end = performance.now();
      pingResults.push(end - start);
    } catch (error) {
      console.warn("Ping attempt failed:", error);
    } finally {
      clearTimeout(timeout);
    }
  }

  if (pingResults.length === 0) {
    throw new Error("Unable to measure ping");
  }

  pingResults.sort((a, b) => a - b);

  const middle = Math.floor(pingResults.length / 2);

  const medianPing = pingResults.length % 2 === 0
    ? (pingResults[middle - 1] + pingResults[middle]) / 2
    : pingResults[middle];

  pingElement.textContent = Math.round(medianPing);

  return medianPing;
}

async function measureDownload() {
  setStatus("Testing download speed...");

  const testStart = performance.now();
  const testEnd = testStart + DOWNLOAD_DURATION;

  let totalBytes = 0;
  let requestNumber = 0;

  while (performance.now() < testEnd) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    try {
      const response = await fetch(
        `${BASE_URL}/__down?bytes=${DOWNLOAD_CHUNK_SIZE}&cache=${Date.now()}-${requestNumber++}`,
        {
          cache: "no-store",
          signal: controller.signal
        }
      );

      if (!response.ok || !response.body) {
        throw new Error("Download request failed");
      }

      const reader = response.body.getReader();

      while (true) {
        const result = await reader.read();

        if (result.done) break;

        totalBytes += result.value.byteLength;

        const elapsedSeconds =
          (performance.now() - testStart) / 1000;

        if (elapsedSeconds > 0) {
          const liveMbps =
            (totalBytes * 8) / elapsedSeconds / 1000000;

          updateLiveDownload(liveMbps);
        }

        if (performance.now() >= testEnd) {
          await reader.cancel();
          break;
        }
      }
    } catch (error) {
      if (totalBytes === 0) {
        console.warn("Download request error:", error);
      }
      if (error.name !== "AbortError") {
        console.warn("Download test:", error);
      }
      if (totalBytes === 0) {
        throw new Error("Download test failed. Check your connection.");
      }
      break;
    } finally {
      clearTimeout(timeout);
    }
  }

  const elapsedSeconds =
    (performance.now() - testStart) / 1000;

  if (totalBytes === 0 || elapsedSeconds <= 0) {
    throw new Error("No download data received");
  }

  const finalMbps =
    (totalBytes * 8) / elapsedSeconds / 1000000;

  updateLiveDownload(finalMbps);

  return finalMbps;
}

async function measureUpload() {
  setStatus("Testing upload speed...");

  const testStart = performance.now();
  const testEnd = testStart + UPLOAD_DURATION;

  let totalBytes = 0;
  let requestNumber = 0;

  while (performance.now() < testEnd) {
    const data = new Uint8Array(UPLOAD_CHUNK_SIZE);
    crypto.getRandomValues(data);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);

    try {
      const response = await fetch(
        `${BASE_URL}/__up?cache=${Date.now()}-${requestNumber++}`,
        {
          method: "POST",
          body: data,
          cache: "no-store",
          signal: controller.signal
        }
      );

      if (!response.ok) {
        throw new Error("Upload request failed");
      }

      await response.arrayBuffer();

      totalBytes += UPLOAD_CHUNK_SIZE;

      const elapsedSeconds =
        (performance.now() - testStart) / 1000;

      if (elapsedSeconds > 0) {
        currentUploadMbps =
          (totalBytes * 8) / elapsedSeconds / 1000000;

        updateResults();
      }
    } catch (error) {
      console.warn("Upload request error:", error);

      if (totalBytes === 0) {
        throw new Error("Upload test failed. Check your connection.");
      }

      break;
    } finally {
      clearTimeout(timeout);
    }
  }

  const elapsedSeconds =
    (performance.now() - testStart) / 1000;

  if (totalBytes === 0 || elapsedSeconds <= 0) {
    throw new Error("No upload data received");
  }

  currentUploadMbps =
    (totalBytes * 8) / elapsedSeconds / 1000000;

  updateResults();

  return currentUploadMbps;
}

async function startTest() {
  if (testRunning) return;

  testRunning = true;
  startButton.disabled = true;
  startButton.classList.remove("button-pop");
  buttonText.textContent = "TEST RUNNING...";

  resetSpeedDisplay();

  pingElement.textContent = "--";
  downloadSpeed.textContent = "--";
  uploadSpeed.textContent = "--";

  setStatus("Preparing speed test...", "running");

  try {
    await measurePing();

    await measureDownload();

    await measureUpload();

    displaySpeed(currentDownloadMbps);
    updateResults();

    setStatus("Speed test completed successfully");
    buttonText.textContent = "TEST AGAIN";
  } catch (error) {
    console.error(error);

    setStatus(
      error.message || "Something went wrong. Please try again.",
      "error"
    );

    buttonText.textContent = "TRY AGAIN";
  } finally {
    testRunning = false;
    startButton.disabled = false;

    startButton.classList.remove("button-pop");
    void startButton.offsetWidth;
    startButton.classList.add("button-pop");
  }
}

function handleUnitChange() {
  selectedUnit = speedUnitSelect.value;

  displaySpeed(currentDownloadMbps);
  updateResults();
}

speedUnitSelect.addEventListener("change", handleUnitChange);
startButton.addEventListener("click", startTest);

function initializeApp() {
  selectedUnit = speedUnitSelect.value;

  resetSpeedDisplay();

  pingElement.textContent = "--";
  downloadSpeed.textContent = "--";
  uploadSpeed.textContent = "--";

  speedUnit.textContent = selectedUnit;

  setStatus("Ready to test your connection");
}

initializeApp();
