'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { faceWindow, smoothWindow } = require('../src/renderer/blur-geometry');
const { makeFace } = require('./helpers/face');

test('the sharp window covers the whole face, hair and shoulders', () => {
  const pts = makeFace();
  const w = faceWindow(pts, 1280, 720);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  // every landmark is inside the head window
  for (const p of pts) {
    const d = ((p.x - w.cx) / w.rx) ** 2 + ((p.y - w.cy) / w.ry) ** 2;
    assert.ok(d < 1, `point outside head window: ${p.x},${p.y}`);
  }
  assert.ok(w.cy - w.ry < Math.min(...ys) - 20, 'room above the brows for forehead and hair');
  assert.ok(w.sy > Math.max(...ys), 'shoulders sit below the chin');
  assert.ok(w.srx > (Math.max(...xs) - Math.min(...xs)), 'shoulders wider than the face');
});

test('normalised (0–1) landmarks are scaled to the video size', () => {
  const px = makeFace();
  const norm = px.map((p) => ({ x: p.x / 1280, y: p.y / 720 }));
  const a = faceWindow(px, 1280, 720);
  const b = faceWindow(norm, 1280, 720);
  for (const k of Object.keys(a)) assert.ok(Math.abs(a[k] - b[k]) < 1e-6, k);
});

test('missing or broken landmarks give no window (the whole picture stays blurred)', () => {
  assert.equal(faceWindow(null, 1280, 720), null);
  assert.equal(faceWindow([], 1280, 720), null);
  assert.equal(faceWindow(Array.from({ length: 478 }, () => ({ x: NaN, y: NaN })), 1280, 720), null);
});

test('smoothing moves part of the way toward the new window', () => {
  const a = { cx: 100, cy: 100, rx: 10, ry: 10, sy: 200, srx: 20, sry: 20 };
  const b = { cx: 200, cy: 100, rx: 10, ry: 10, sy: 200, srx: 20, sry: 20 };
  assert.deepEqual(smoothWindow(null, b), b);
  assert.equal(smoothWindow(a, b, 0.5).cx, 150);
});
