'use strict';

// Headless check of the SmartSpectra SDK on this machine, no Electron needed.
// Opens the default camera for ~25 s and reports how often face data arrives,
// which signals are present, and which readiness hints the SDK sends.
// Usage: npm run probe   (reads SMARTSPECTRA_API_KEY from .env)

const fs = require('node:fs');
const path = require('node:path');
const {
  SmartSpectraSDK, CameraSelection, faceMetrics, decodeMetrics, ValidationCode, ProcessingStatus,
} = require('@smartspectra/node-sdk');
const { MetricsAdapter } = require('../src/engine/metrics-adapter');

function apiKey() {
  if (process.env.SMARTSPECTRA_API_KEY) return process.env.SMARTSPECTRA_API_KEY.trim();
  const env = path.join(__dirname, '..', '.env');
  const m = fs.existsSync(env) && fs.readFileSync(env, 'utf8').match(/SMARTSPECTRA_API_KEY\s*=\s*"?([^"\s#]+)/);
  return m ? m[1] : '';
}

const SECONDS = Number(process.env.PROBE_SECONDS || 25);
const key = apiKey();
if (!key) {
  console.error('No SMARTSPECTRA_API_KEY in .env');
  process.exit(1);
}

const codeName = Object.fromEntries(Object.entries(ValidationCode).map(([k, v]) => [v, k]));
const statusName = Object.fromEntries(Object.entries(ProcessingStatus).map(([k, v]) => [v, k]));

console.log('Cameras:', SmartSpectraSDK.availableCameras().map((c) => `${c.name} (${c.facing})`).join(', ') || 'none found');

const adapter = new MetricsAdapter();
const stats = {
  packets: 0, frames: 0, firstFrameAfterMs: null, lagMs: [], blinkTrue: 0, talkingTrue: 0,
  happyMax: 0, validation: {}, errors: [],
};
const t0 = Date.now();

const sdk = new SmartSpectraSDK({ apiKey: key, requestedMetrics: [...faceMetrics], enableTelemetry: false });
sdk.on('processingStatus', (s) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] status ${statusName[s] || s}`));
sdk.on('validationStatus', (code) => {
  const n = codeName[code] || code;
  stats.validation[n] = (stats.validation[n] || 0) + 1;
});
sdk.on('error', (code, msg) => {
  stats.errors.push(`${code}: ${msg}`);
  console.error('SDK error', code, msg);
});
sdk.on('metrics', (buf) => {
  stats.packets += 1;
  const frames = adapter.ingest(decodeMetrics(buf));
  for (const fr of frames) {
    stats.frames += 1;
    if (stats.firstFrameAfterMs === null) stats.firstFrameAfterMs = Date.now() - t0;
    stats.lagMs.push(Date.now() - fr.tMs); // capture -> our code (needs SDK timestamps in epoch µs)
    if (fr.sdkBlink) stats.blinkTrue += 1;
    if (fr.talking) stats.talkingTrue += 1;
    stats.happyMax = Math.max(stats.happyMax, fr.f.happy);
  }
});

console.log(`Measuring for ${SECONDS}s. Look at the camera; blink, smile, talk, tilt your head.`);
sdk.useCamera(CameraSelection.default);
try {
  sdk.start();
} catch (err) {
  console.error('start() failed:', err.code, err.message);
  process.exit(1);
}

setTimeout(async () => {
  await sdk.stopAsync().catch(() => {});
  await sdk.destroy().catch(() => {});
  const lag = stats.lagMs.sort((a, b) => a - b);
  const p = (q) => (lag.length ? lag[Math.floor((lag.length - 1) * q)] : null);
  const activeSecs = stats.firstFrameAfterMs === null ? 0 : SECONDS - stats.firstFrameAfterMs / 1000;
  const report = {
    sdkVersion: SmartSpectraSDK.version,
    platform: `${process.platform}-${process.arch}`,
    packets: stats.packets,
    faceFrames: stats.frames,
    faceFramesPerSecond: activeSecs > 0 ? +(stats.frames / activeSecs).toFixed(1) : 0,
    firstFaceFrameAfterSeconds: stats.firstFrameAfterMs === null ? null : +(stats.firstFrameAfterMs / 1000).toFixed(1),
    lagMs: { p50: p(0.5), p90: p(0.9), max: p(1) },
    framesWithSdkBlink: stats.blinkTrue,
    framesWithTalking: stats.talkingTrue,
    maxHappyScore: +stats.happyMax.toFixed(2),
    validationCounts: stats.validation,
    errors: stats.errors,
  };
  console.log(JSON.stringify(report, null, 2));
  fs.writeFileSync(path.join(__dirname, '..', 'probe-report.json'), JSON.stringify(report, null, 2));
  console.log('Saved probe-report.json (no video, no face data, just these counts).');
  process.exit(0);
}, SECONDS * 1000);
