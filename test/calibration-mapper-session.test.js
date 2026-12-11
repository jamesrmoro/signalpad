'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Calibration } = require('../src/engine/calibration');
const { defaultProfile, stepsForProfile } = require('../src/engine/gestures');
const { mapEvent, parseAction } = require('../src/engine/mapper');
const { SessionRecorder, SessionPlayer } = require('../src/engine/session');

const NEUTRAL = { earR: 0.3, earL: 0.29, brow: 0.3, mar: 0.04, roll: 1, yaw: 0.02, happy: 0.1, surprise: 0 };
const many = (f, n = 30) => Array.from({ length: n }, (_, i) => ({ ...f, brow: f.brow + (i % 3) * 0.001 }));

test('neutral calibration stores the median of each feature', () => {
  const cal = new Calibration();
  cal.applyStep('neutral', many(NEUTRAL));
  assert.ok(Math.abs(cal.neutralOf('brow') - 0.301) < 0.002);
  assert.equal(cal.neutralOf('roll'), 1);
});

test('a movement that is too small is flagged weak and keeps the default', () => {
  const cal = new Calibration();
  cal.applyStep('neutral', many(NEUTRAL));
  const res = cal.applyStep('brow', many({ ...NEUTRAL, brow: 0.305 }));
  assert.equal(res.ok, false);
  assert.deepEqual(res.weak, ['brow']);
  assert.ok(Math.abs(cal.peakOf('brow', 'brow') - (cal.neutralOf('brow') + 0.06)) < 1e-9);
});

test('a movement in the wrong direction is rejected', () => {
  const cal = new Calibration();
  cal.applyStep('neutral', many(NEUTRAL));
  const res = cal.applyStep('tilt_left', many({ ...NEUTRAL, roll: -15 }));
  assert.equal(res.ok, false);
});

test('signed defaults point the right way around the personal neutral', () => {
  const cal = new Calibration();
  cal.applyStep('neutral', many(NEUTRAL));
  assert.equal(cal.peakOf('roll', 'tilt_left'), 15);
  assert.equal(cal.peakOf('roll', 'tilt_right'), -13);
  assert.equal(cal.strength('roll', 'tilt_right', -13), 1);
  assert.equal(cal.strength('roll', 'tilt_right', 8), 0);
});

test('calibration survives a JSON round trip', () => {
  const cal = new Calibration();
  cal.applyStep('neutral', many(NEUTRAL));
  cal.applyStep('mouth', many({ ...NEUTRAL, mar: 0.45 }));
  const copy = new Calibration(JSON.parse(JSON.stringify(cal)));
  assert.equal(copy.peakOf('mar', 'mouth'), cal.peakOf('mar', 'mouth'));
});

test('only the steps needed by enabled gestures are asked', () => {
  const steps = stepsForProfile(defaultProfile());
  assert.deepEqual(steps, ['neutral', 'eyes', 'brow', 'smile', 'turn_left', 'turn_right']);
});

test('mapper: hold, tap and app actions', () => {
  const p = defaultProfile();
  assert.deepEqual(mapEvent(p, { gesture: 'turn_left', phase: 'down' }), [{ kind: 'key', name: 'ArrowLeft', phase: 'down' }]);
  assert.deepEqual(mapEvent(p, { gesture: 'turn_left', phase: 'up' }), [{ kind: 'key', name: 'ArrowLeft', phase: 'up' }]);
  assert.deepEqual(mapEvent(p, { gesture: 'tilt_left', phase: 'down' }), [], 'tilt is off by default');
  assert.deepEqual(mapEvent(p, { gesture: 'brow_raise', phase: 'down' }), [{ kind: 'key', name: 'Space', phase: 'tap' }]);
  assert.deepEqual(mapEvent(p, { gesture: 'brow_raise', phase: 'up' }), []);
  assert.deepEqual(mapEvent(p, { gesture: 'eyes_closed', phase: 'down' }), [{ kind: 'app', name: 'pause', phase: 'tap' }]);
  assert.deepEqual(mapEvent(p, { gesture: 'mouth_open', phase: 'down' }), [], 'disabled');
});

test('mapper rejects unknown actions', () => {
  assert.equal(parseAction('key:Delete; rm -rf'), null);
  assert.equal(parseAction('shell:calc'), null);
  assert.equal(parseAction('none'), null);
  assert.deepEqual(parseAction('mouse:left'), { kind: 'mouse', name: 'left' });
});

test('recorded sessions replay with the original timing', () => {
  const rec = new SessionRecorder();
  for (let i = 0; i < 10; i++) rec.push({ tMs: 5000 + i * 33.3, f: { ...NEUTRAL, brow: 0.3 + i / 1000 }, talking: i === 3 });
  const data = JSON.parse(JSON.stringify(rec.toJSON({ note: 'test' })));
  assert.equal(data.frames.length, 10);
  assert.equal(data.frames[0].t, 0);
  assert.ok(!('landmarks' in data.frames[0]), 'no landmark coordinates are stored');

  let clock = 0;
  const got = [];
  let ended = false;
  const player = new SessionPlayer(data, { now: () => clock, onFrame: (f) => got.push(f), onEnd: () => { ended = true; } });
  player.start();
  clock = 100; player.tick();
  assert.equal(got.length, 4); // t = 0, 33, 67, 100
  assert.equal(got[3].talking, true);
  clock = 1000; player.tick();
  assert.equal(got.length, 10);
  assert.equal(ended, true);
});

test('loading something that is not a session fails clearly', () => {
  assert.throws(() => new SessionPlayer({ frames: [] }), /Not a SignalPad session/);
});
