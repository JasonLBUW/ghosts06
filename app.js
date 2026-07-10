const STREAM_URL = "https://libretime.bauhaus.fm/_a";
const WAV_URL = "audio-file.wav";

const MIX_RANGE = { minHz: 0, maxHz: 15000 };
const WAV_RANGE = { minHz: 6000, maxHz: 8500 };
const MIX_TIME_ZOOM = 1;
const WAV_TIME_ZOOM = 3;
const FFT_SIZE = 32768;
const FRAME_INTERVAL_MS = 33;
const LOAD_TIMEOUT_MS = 15000;
const DECODE_TIMEOUT_MS = 30000;
const MIN_DECIBELS = -160;
const MAX_DECIBELS = 0;

const mixCanvas = document.querySelector("#mixSpectrogram");
const wavCanvas = document.querySelector("#wavSpectrogram");
const startButton = document.querySelector("#startButton");
const statusEl = document.querySelector("#status");
const mixCtx = mixCanvas.getContext("2d", { alpha: false });
const wavCtx = wavCanvas.getContext("2d", { alpha: false });
mixCtx.imageSmoothingEnabled = false;
wavCtx.imageSmoothingEnabled = false;

let audioContext = null;
let streamAudio = null;
let streamSource = null;
let wavSource = null;
let mixBus = null;
let streamGain = null;
let wavMixGain = null;
let wavAnalysisGain = null;
let mixAnalyser = null;
let wavAnalyser = null;
let mixFrequencyData = null;
let wavFrequencyData = null;
let animationId = null;
let started = false;
let lastDraw = 0;
let lowSignalFrames = 0;

resizeCanvases();
paintIdle();
window.addEventListener("resize", () => {
  resizeCanvases();
  paintIdle();
});
startButton.addEventListener("click", () => {
  startFromUserGesture();
});

async function startFromUserGesture() {
  startButton.disabled = true;
  statusEl.hidden = false;
  setStatus("Starting...");
  try {
    await start();
    startButton.hidden = true;
    statusEl.hidden = true;
  } catch (error) {
    console.error(error);
    resetAfterFailedStart();
    statusEl.hidden = false;
    setStatus(error.message || "Could not start audio.");
    startButton.disabled = false;
  }
}

async function start() {
  if (started) return;
  started = true;

  setStatus("Creating audio context...");
  audioContext = await createAudioContext();
  createGraph();

  setStatus("Loading WAV...");
  await connectWav();

  setStatus("Starting stream...");
  await connectStream();

  resizeCanvases();
  mixFrequencyData = new Float32Array(mixAnalyser.frequencyBinCount);
  wavFrequencyData = new Float32Array(wavAnalyser.frequencyBinCount);
  clearCanvas(mixCtx, mixCanvas);
  clearCanvas(wavCtx, wavCanvas);
  setStatus("Drawing spectrogram...");
  animationId = requestAnimationFrame(drawFrame);
}

function resetAfterFailedStart() {
  started = false;

  if (animationId) {
    cancelAnimationFrame(animationId);
  }

  if (streamAudio) {
    streamAudio.pause();
    streamAudio.removeAttribute("src");
    streamAudio.load();
  }

  if (wavSource) {
    try {
      wavSource.stop();
    } catch (_) {
      // Source may not have started.
    }
  }

  if (audioContext && audioContext.state !== "closed") {
    audioContext.close();
  }

  audioContext = null;
  streamAudio = null;
  streamSource = null;
  wavSource = null;
  mixBus = null;
  streamGain = null;
  wavMixGain = null;
  wavAnalysisGain = null;
  mixAnalyser = null;
  wavAnalyser = null;
  mixFrequencyData = null;
  wavFrequencyData = null;
  animationId = null;
}

async function createAudioContext() {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error("Web Audio is not supported by this browser.");
  }

  const context = new AudioContextClass({ latencyHint: "interactive" });
  if (context.state === "suspended") {
    await context.resume();
  }
  return context;
}

function createGraph() {
  mixBus = audioContext.createGain();
  mixBus.gain.value = 0.9;

  streamGain = audioContext.createGain();
  streamGain.gain.value = 1;

  wavMixGain = audioContext.createGain();
  wavMixGain.gain.value = 1;

  wavAnalysisGain = audioContext.createGain();
  wavAnalysisGain.gain.value = 1;

  mixAnalyser = createAnalyser();
  wavAnalyser = createAnalyser();

  streamGain.connect(mixBus);
  wavMixGain.connect(mixBus);
  wavAnalysisGain.connect(wavAnalyser);
  mixBus.connect(mixAnalyser);
  mixBus.connect(audioContext.destination);
}

function createAnalyser() {
  const analyser = audioContext.createAnalyser();
  analyser.fftSize = FFT_SIZE;
  analyser.minDecibels = MIN_DECIBELS;
  analyser.maxDecibels = MAX_DECIBELS;
  analyser.smoothingTimeConstant = 0;
  return analyser;
}

async function connectStream() {
  streamAudio = new Audio();
  streamAudio.crossOrigin = "anonymous";
  streamAudio.src = STREAM_URL;
  streamAudio.preload = "auto";
  streamAudio.loop = false;

  streamSource = audioContext.createMediaElementSource(streamAudio);
  streamSource.connect(streamGain);
  await withTimeout(
    streamAudio.play(),
    LOAD_TIMEOUT_MS,
    "Stream did not start. The stream may be unavailable or blocked by the browser."
  );
}

async function connectWav() {
  const response = await withTimeout(
    fetch(WAV_URL, { cache: "no-store", mode: "cors" }),
    LOAD_TIMEOUT_MS,
    `WAV did not load from ${WAV_URL}.`
  );
  if (!response.ok) {
    throw new Error(`WAV could not be loaded: ${response.status}`);
  }

  setStatus("Reading WAV...");
  const wavArrayBuffer = await withTimeout(
    response.arrayBuffer(),
    DECODE_TIMEOUT_MS,
    `WAV file was found, but reading it took too long.`
  );

  setStatus("Decoding WAV...");
  const wavBuffer = await withTimeout(
    audioContext.decodeAudioData(wavArrayBuffer),
    DECODE_TIMEOUT_MS,
    `WAV file was found, but the browser could not decode it.`
  );
  wavSource = audioContext.createBufferSource();
  wavSource.buffer = wavBuffer;
  wavSource.loop = true;
  wavSource.connect(wavMixGain);
  wavSource.connect(wavAnalysisGain);
  wavSource.start();
}

function withTimeout(promise, timeoutMs, message) {
  let timeoutId;
  const timeout = new Promise((_, reject) => {
    timeoutId = window.setTimeout(() => reject(new Error(message)), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => {
    window.clearTimeout(timeoutId);
  });
}

function setStatus(message) {
  statusEl.textContent = message;
}

function drawFrame(now) {
  animationId = requestAnimationFrame(drawFrame);

  if (now - lastDraw < FRAME_INTERVAL_MS) {
    return;
  }

  lastDraw = now;
  mixAnalyser.getFloatFrequencyData(mixFrequencyData);
  wavAnalyser.getFloatFrequencyData(wavFrequencyData);
  updateSignalStatus();
  drawSpectrogram(mixCtx, mixCanvas, mixFrequencyData, MIX_RANGE, MIX_TIME_ZOOM);
  drawSpectrogram(wavCtx, wavCanvas, wavFrequencyData, WAV_RANGE, WAV_TIME_ZOOM);
}

function updateSignalStatus() {
  const mixPeak = peakInRange(mixFrequencyData, MIX_RANGE);
  const wavPeak = peakInRange(wavFrequencyData, WAV_RANGE);

  if (mixPeak > MIN_DECIBELS + 12 || wavPeak > MIN_DECIBELS + 12) {
    lowSignalFrames = 0;
    statusEl.hidden = true;
    return;
  }

  lowSignalFrames += 1;
  if (lowSignalFrames > 90) {
    statusEl.hidden = false;
    statusEl.textContent = "No analyser signal in the selected bands.";
  }
}

function peakInRange(data, range) {
  const nyquist = audioContext.sampleRate / 2;
  const minBin = Math.max(0, Math.floor((range.minHz / nyquist) * data.length));
  const maxBin = Math.min(data.length - 1, Math.ceil((range.maxHz / nyquist) * data.length));
  let peak = -Infinity;

  for (let bin = minBin; bin <= maxBin; bin += 1) {
    if (data[bin] > peak) peak = data[bin];
  }

  return peak;
}

function drawSpectrogram(ctx, canvas, data, range, timeZoom) {
  const width = canvas.width;
  const height = canvas.height;
  const nyquist = audioContext.sampleRate / 2;
  const minBin = Math.max(0, Math.floor((range.minHz / nyquist) * data.length));
  const maxBin = Math.min(data.length - 1, Math.ceil((range.maxHz / nyquist) * data.length));
  const columnWidth = Math.max(1, Math.round(timeZoom * (window.devicePixelRatio || 1)));

  ctx.drawImage(canvas, columnWidth, 0, width - columnWidth, height, 0, 0, width - columnWidth, height);

  for (let y = 0; y < height; y += 1) {
    const bin = Math.min(maxBin, maxBin - y);
    ctx.fillStyle = colorForLevel(data[bin]);
    ctx.fillRect(width - columnWidth, y, columnWidth, 1);
  }
}

function colorForLevel(decibels) {
  const normalized = Math.min(1, Math.max(0, (decibels - MIN_DECIBELS) / (MAX_DECIBELS - MIN_DECIBELS)));
  const value = Math.round(normalized * 255);
  return `rgb(${value}, ${value}, ${value})`;
}

function resizeCanvases() {
  resizeCanvas(mixCanvas, MIX_RANGE);
  resizeCanvas(wavCanvas, WAV_RANGE);
}

function resizeCanvas(canvas, range) {
  const ratio = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const nativeBinHeight = audioContext ? binCountForRange(range) : Math.round(rect.height * ratio);
  canvas.width = Math.max(1, Math.round(rect.width * ratio));
  canvas.height = Math.max(1, nativeBinHeight);

  const ctx = canvas.getContext("2d", { alpha: false });
  ctx.imageSmoothingEnabled = false;
}

function binCountForRange(range) {
  const nyquist = audioContext.sampleRate / 2;
  const frequencyBinCount = FFT_SIZE / 2;
  const minBin = Math.max(0, Math.floor((range.minHz / nyquist) * frequencyBinCount));
  const maxBin = Math.min(frequencyBinCount - 1, Math.ceil((range.maxHz / nyquist) * frequencyBinCount));
  return maxBin - minBin + 1;
}

function paintIdle() {
  clearCanvas(mixCtx, mixCanvas);
  clearCanvas(wavCtx, wavCanvas);
}

function clearCanvas(ctx, canvas) {
  ctx.fillStyle = "#050607";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}
