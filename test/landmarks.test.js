'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { computeGeometry } = require('../src/engine/landmarks');
const { makeFace } = require('./helpers/face');

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('neutral face gives the expected baseline geometry', () => {
  const g = computeGeometry(makeFace());
  close(g.earR, 0.28, 0.001, 'earR');
  close(g.earL, 0.28, 0.001, 'earL');
  close(g.brow, 0.32, 0.001, 'brow');
  close(g.mar, 0.05, 0.001, 'mar');
  close(g.roll, 0, 0.001, 'roll');
  close(g.yaw, 0, 0.001, 'yaw');
});

test('features do not change with distance to the camera', () => {
  const near = computeGeometry(makeFace({ scale: 1.8, browLift: 0.5, mouthOpen: 0.4 }));
  const far = computeGeometry(makeFace({ scale: 0.6, browLift: 0.5, mouthOpen: 0.4 }));
  for (const k of ['earR', 'earL', 'brow', 'mar', 'roll', 'yaw']) close(near[k], far[k], 1e-6, k);
});

test('closing one eye only moves that eye', () => {
  const g = computeGeometry(makeFace({ eyeR: 0.1 }));
  assert.ok(g.earR < 0.05);
  close(g.earL, 0.28, 0.001, 'earL');
});

test('closing the eyes does not look like raising the eyebrows', () => {
  const open = computeGeometry(makeFace());
  const shut = computeGeometry(makeFace({ eyeR: 0, eyeL: 0 }));
  close(shut.brow, open.brow, 1e-6, 'brow');
});

test('head tilt is measured as roll and does not leak into the brow value', () => {
  const g = computeGeometry(makeFace({ rollDeg: -18 }));
  close(g.roll, -18, 0.01, 'roll');
  close(g.brow, 0.32, 0.001, 'brow under tilt');
  close(g.earR, 0.28, 0.001, 'earR under tilt');
});

test('raised brows, open mouth and head turn move their own features', () => {
  const g = computeGeometry(makeFace({ browLift: 1, mouthOpen: 1, yaw: -0.5 }));
  close(g.brow, 0.4, 0.001, 'brow');
  close(g.mar, 0.55, 0.001, 'mar');
  close(g.yaw, -0.5, 0.001, 'yaw');
});

test('incomplete landmark sets are rejected', () => {
  assert.equal(computeGeometry([]), null);
  assert.equal(computeGeometry(null), null);
  assert.equal(computeGeometry(makeFace().slice(0, 100)), null);
});
