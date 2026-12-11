'use strict';

// Generates samples/synthetic-session.json: a SYNTHETIC feature stream (not a
// real person) that walks through every default gesture, so the app can be
// tried without a camera or API key. Replace it with a real recording
// (samples/demo-session.json) made from the Privacy tab.

const fs = require('node:fs');
const path = require('node:path');
const { SessionRecorder } = require('../src/engine/session');

const NEUTRAL = { earR: 0.28, earL: 0.28, brow: 0.32, mar: 0.05, roll: 0, yaw: 0, happy: 0.05, surprise: 0.02 };
const rec = new SessionRecorder();
let t = 0;
let seed = 7;
const noise = (a) => {
  seed = (seed * 16807) % 2147483647;
  return ((seed / 2147483647) - 0.5) * 2 * a;
};

function hold(ms, f = {}, extra = {}) {
  for (const end = t + ms; t < end; t += 1000 / 30) {
    const v = { ...NEUTRAL, ...f };
    v.brow += noise(0.003);
    v.roll += noise(0.6);
    v.yaw += noise(0.01);
    v.earR += noise(0.008);
    v.earL += noise(0.008);
    rec.push({ tMs: t, f: v, ...extra });
  }
}

function blink() {
  hold(150, { earR: 0.06, earL: 0.06 }); // natural blink: must be ignored
}

hold(1500);
hold(700, { brow: 0.39 }); // start the game
hold(900); blink(); hold(600);
for (let i = 0; i < 3; i++) {
  hold(600, { yaw: 0.25 }); hold(600);
  hold(500, { brow: 0.39 }); hold(500);
  hold(600, { yaw: -0.25 }); hold(600);
  blink();
  hold(600, { happy: 0.85 }); hold(700);
  hold(600, { yaw: -0.25 }); hold(500);
  hold(600, { yaw: 0.25 }); hold(800);
}
hold(900, { mar: 0.4 }, { talking: true }); // talking: ignored
hold(800);
hold(1300, { earR: 0.05, earL: 0.05 }); // long blink: pause
hold(1500);
hold(1300, { earR: 0.05, earL: 0.05 }); // long blink: resume
hold(1200);

const out = path.join(__dirname, '..', 'samples', 'synthetic-session.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(rec.toJSON({ note: 'synthetic demo (not a real person)' })));
console.log(`wrote ${rec.frames.length} frames (${Math.round(t / 1000)} s) to ${out}`);
