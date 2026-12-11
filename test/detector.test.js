'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Calibration } = require('../src/engine/calibration');
const { GestureDetector } = require('../src/engine/detector');
const { defaultProfile } = require('../src/engine/gestures');
const { hold } = require('./helpers/face');

const NEUTRAL = { earR: 0.28, earL: 0.28, brow: 0.32, mar: 0.05, roll: 0, yaw: 0, happy: 0.05, surprise: 0 };

function profileWith(overrides) {
  const p = defaultProfile();
  for (const [id, cfg] of Object.entries(overrides)) p.gestures[id] = { ...p.gestures[id], ...cfg };
  return p;
}

function run(frames, profile = defaultProfile(), calibration = new Calibration()) {
  const det = new GestureDetector(calibration, profile);
  const events = [];
  for (const fr of frames) events.push(...det.update(fr));
  return { det, events };
}

test('a normal 200 ms blink does not trigger the long-blink gesture', () => {
  const frames = [];
  let t = hold(frames, 0, 500, NEUTRAL);
  t = hold(frames, t, 200, { ...NEUTRAL, earR: 0.05, earL: 0.05 });
  hold(frames, t, 500, NEUTRAL);
  const { events } = run(frames);
  assert.deepEqual(events.filter((e) => e.gesture === 'eyes_closed'), []);
});

test('a 1.3 s eye closure fires once, then releases when the eyes open', () => {
  const frames = [];
  let t = hold(frames, 0, 500, NEUTRAL);
  t = hold(frames, t, 1300, { ...NEUTRAL, earR: 0.05, earL: 0.05 });
  hold(frames, t, 500, NEUTRAL);
  const ev = run(frames).events.filter((e) => e.gesture === 'eyes_closed');
  assert.deepEqual(ev.map((e) => e.phase), ['down', 'up']);
  assert.ok(ev[0].tMs >= 1500 && ev[0].tMs < 1600, `fired at ${ev[0].tMs}`);
});

test('closing both eyes never counts as a wink', () => {
  const frames = [];
  let t = hold(frames, 0, 300, NEUTRAL);
  hold(frames, t, 800, { ...NEUTRAL, earR: 0.05, earL: 0.05 });
  const p = profileWith({ wink_left: { enabled: true }, wink_right: { enabled: true } });
  const winks = run(frames, p).events.filter((e) => e.gesture.startsWith('wink'));
  assert.deepEqual(winks, []);
});

test('a right-eye wink fires wink_right only', () => {
  const frames = [];
  let t = hold(frames, 0, 300, NEUTRAL);
  hold(frames, t, 400, { ...NEUTRAL, earR: 0.05 });
  const p = profileWith({ wink_left: { enabled: true }, wink_right: { enabled: true } });
  const ev = run(frames, p).events.filter((e) => e.phase === 'down');
  assert.deepEqual(ev.map((e) => e.gesture), ['wink_right']);
});

test('signal jitter around the threshold does not make the key chatter', () => {
  const frames = [];
  let t = hold(frames, 0, 300, NEUTRAL);
  t = hold(frames, t, 300, { ...NEUTRAL, brow: 0.38 }); // strength 1.0 -> down
  // oscillate between strength 0.55 and 0.75: above exit, around enter
  for (let i = 0; i < 40; i++) {
    t = hold(frames, t, 33, { ...NEUTRAL, brow: i % 2 ? 0.353 : 0.365 });
  }
  hold(frames, t, 300, NEUTRAL);
  const ev = run(frames).events.filter((e) => e.gesture === 'brow_raise');
  assert.deepEqual(ev.map((e) => e.phase), ['down', 'up']);
});

test('cooldown blocks an immediate repeat', () => {
  const frames = [];
  let t = hold(frames, 0, 300, NEUTRAL);
  t = hold(frames, t, 200, { ...NEUTRAL, brow: 0.4 });
  t = hold(frames, t, 100, NEUTRAL); // released, still inside 250 ms cooldown
  t = hold(frames, t, 500, { ...NEUTRAL, brow: 0.4 });
  const downs = run(frames).events.filter((e) => e.gesture === 'brow_raise' && e.phase === 'down');
  // The second raise is allowed only once the cooldown has passed, so it
  // fires late, not twice.
  const ups = run(frames).events.filter((e) => e.gesture === 'brow_raise' && e.phase === 'up');
  assert.equal(downs.length, 2);
  assert.ok(downs[1].tMs - ups[0].tMs >= 250, 'second press waited for the cooldown');
});

test('mouth gesture is ignored while the SDK says the person is talking', () => {
  const frames = [];
  let t = hold(frames, 0, 300, NEUTRAL);
  t = hold(frames, t, 600, { ...NEUTRAL, mar: 0.5 }, { talking: true });
  const p = profileWith({ mouth_open: { enabled: true } });
  assert.deepEqual(run(frames, p).events.filter((e) => e.gesture === 'mouth_open'), []);
  // Same movement without talking fires.
  const frames2 = [];
  hold(frames2, hold(frames2, 0, 300, NEUTRAL), 600, { ...NEUTRAL, mar: 0.5 });
  assert.equal(run(frames2, p).events.filter((e) => e.gesture === 'mouth_open').length, 1);
});

test('losing the face releases held keys so nothing stays stuck', () => {
  const frames = [];
  hold(frames, hold(frames, 0, 300, NEUTRAL), 500, { ...NEUTRAL, yaw: 0.3 });
  const { det, events } = run(frames);
  assert.deepEqual(events.map((e) => [e.gesture, e.phase]), [['turn_left', 'down']]);
  assert.deepEqual(det.checkFaceLost(820), [], 'still within grace period');
  const released = det.checkFaceLost(1300);
  assert.deepEqual(released.map((e) => [e.gesture, e.phase]), [['turn_left', 'up']]);
});

test('tilt direction maps to the right gesture', () => {
  const left = [];
  hold(left, hold(left, 0, 300, NEUTRAL), 300, { ...NEUTRAL, roll: 16 });
  const right = [];
  hold(right, hold(right, 0, 300, NEUTRAL), 300, { ...NEUTRAL, roll: -16 });
  const p = profileWith({ tilt_left: { enabled: true }, tilt_right: { enabled: true } });
  assert.deepEqual(run(left, p).events.map((e) => e.gesture), ['tilt_left']);
  assert.deepEqual(run(right, p).events.map((e) => e.gesture), ['tilt_right']);
});

test('disabled gestures never fire', () => {
  const frames = [];
  hold(frames, hold(frames, 0, 300, NEUTRAL), 500, { ...NEUTRAL, yaw: 0.3 });
  const p = profileWith({ turn_left: { enabled: false } });
  assert.deepEqual(run(frames, p).events, []);
});

test('higher sensitivity fires on a smaller movement', () => {
  const frames = [];
  hold(frames, hold(frames, 0, 300, NEUTRAL), 400, { ...NEUTRAL, brow: 0.345 }); // strength ~0.42
  assert.equal(run(frames).events.length, 0);
  const p = profileWith({ brow_raise: { sensitivity: 0.9 } });
  assert.equal(run(frames, p).events.filter((e) => e.phase === 'down').length, 1);
});

test('personal calibration lets a small deliberate movement count as full', () => {
  const cal = new Calibration();
  const neutralSamples = Array.from({ length: 30 }, () => ({ ...NEUTRAL }));
  cal.applyStep('neutral', neutralSamples);
  const res = cal.applyStep('brow', Array.from({ length: 30 }, () => ({ ...NEUTRAL, brow: 0.345 })));
  assert.equal(res.ok, true);
  const frames = [];
  hold(frames, hold(frames, 0, 300, NEUTRAL), 400, { ...NEUTRAL, brow: 0.345 });
  assert.equal(run(frames, defaultProfile(), cal).events.filter((e) => e.phase === 'down').length, 1);
});

test('eyes almost closed for 800 ms (glancing down) does not pause', () => {
  const frames = [];
  let t = hold(frames, 0, 500, NEUTRAL);
  t = hold(frames, t, 800, { ...NEUTRAL, earR: 0.08, earL: 0.08 });
  hold(frames, t, 500, NEUTRAL);
  assert.deepEqual(run(frames).events.filter((e) => e.gesture === 'eyes_closed'), []);
});

test('default steering is a short head turn; tilting does nothing by default', () => {
  const turn = [];
  hold(turn, hold(turn, 0, 300, NEUTRAL), 300, { ...NEUTRAL, yaw: -0.2 }); // ~15° to the right
  assert.deepEqual(run(turn).events.map((e) => [e.gesture, e.phase]), [['turn_right', 'down']]);
  const tilt = [];
  hold(tilt, hold(tilt, 0, 300, NEUTRAL), 500, { ...NEUTRAL, roll: 18 });
  assert.deepEqual(run(tilt).events, []);
});
