'use strict';

// Uses the SDK's own protobuf schema: we encode a Metrics message exactly as
// the native runtime would send it, decode it with the SDK's decodeMetrics,
// and check the adapter reads it correctly.

const test = require('node:test');
const assert = require('node:assert/strict');
const { Metrics, decodeMetrics } = require('@smartspectra/node-sdk/messages');
const { MetricsAdapter, EXPRESSION } = require('../src/engine/metrics-adapter');
const { makeFace } = require('./helpers/face');

function encode(obj) {
  return Buffer.from(Metrics.encode(Metrics.fromObject(obj)).finish());
}

function packet(tsList, { talking = false, happy = 10, blink = false, face = {} } = {}) {
  return {
    face: {
      landmarks: tsList.map((t) => ({ value: makeFace(face), stable: true, timestamp: t })),
      talking: tsList.map((t) => ({ detected: talking, timestamp: t })),
      blinking: tsList.map((t) => ({ detected: blink, timestamp: t })),
      expression: tsList.map((t) => ({
        timestamp: t,
        scores: [
          { type: EXPRESSION.HAPPY, confidence: happy },
          { type: EXPRESSION.NEUTRAL, confidence: 100 - happy },
        ],
      })),
    },
  };
}

test('reads geometry, expression, talking and blink from a real protobuf packet', () => {
  const T0 = 1_765_000_000_000_000; // µs since epoch, like the SDK sends
  const decoded = decodeMetrics(encode(packet([T0], { talking: true, happy: 80, blink: true, face: { browLift: 1 } })));
  const frames = new MetricsAdapter().ingest(decoded);
  assert.equal(frames.length, 1);
  const [fr] = frames;
  assert.equal(fr.tMs, T0 / 1000);
  assert.ok(Math.abs(fr.f.brow - 0.4) < 1e-3, `brow ${fr.f.brow}`);
  assert.ok(Math.abs(fr.f.happy - 0.8) < 1e-6);
  assert.equal(fr.talking, true);
  assert.equal(fr.sdkBlink, true);
});

test('samples repeated across packets are processed once, in order', () => {
  const T0 = 1_765_000_000_000_000;
  const a = new MetricsAdapter();
  const first = a.ingest(decodeMetrics(encode(packet([T0 + 33_000, T0]))));
  const second = a.ingest(decodeMetrics(encode(packet([T0 + 33_000, T0 + 66_000]))));
  assert.deepEqual(first.map((f) => f.tMs), [T0 / 1000, T0 / 1000 + 33]);
  assert.deepEqual(second.map((f) => f.tMs), [T0 / 1000 + 66]);
});

test('packets without face data produce no frames', () => {
  const a = new MetricsAdapter();
  assert.deepEqual(a.ingest(decodeMetrics(encode({ breathing: {} }))), []);
  assert.deepEqual(a.ingest({}), []);
  assert.deepEqual(a.ingest(null), []);
});
