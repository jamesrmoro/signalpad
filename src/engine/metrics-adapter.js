'use strict';

const { computeGeometry } = require('./landmarks');

// presage.smartspectra.ExpressionType
const EXPRESSION = Object.freeze({
  ANGRY: 1, CONTEMPT: 2, DISGUST: 3, FEAR: 4, HAPPY: 5, NEUTRAL: 6, SAD: 7, SURPRISE: 8,
});

function toNumber(ts) {
  if (ts == null) return NaN;
  if (typeof ts === 'number') return ts;
  if (typeof ts.toNumber === 'function') return ts.toNumber(); // protobufjs Long
  return Number(ts);
}

function latestAtOrBefore(list, tUs) {
  // `list` items carry `timestamp`; return the newest one not after tUs.
  let best = null;
  let bestT = -Infinity;
  for (const item of list || []) {
    const t = toNumber(item.timestamp);
    if (t <= tUs + 50_000 && t > bestT) {
      best = item;
      bestT = t;
    }
  }
  return best;
}

function expressionScores(expr) {
  const out = { happy: 0, surprise: 0 };
  if (!expr || !Array.isArray(expr.scores)) return out;
  for (const s of expr.scores) {
    const c = (Number(s.confidence) || 0) / 100;
    if (s.type === EXPRESSION.HAPPY) out.happy = c;
    else if (s.type === EXPRESSION.SURPRISE) out.surprise = c;
  }
  return out;
}

/**
 * Converts decoded SmartSpectra `Metrics` packets into an ordered stream of
 * feature frames. A packet can carry several samples per field, and later
 * packets can repeat older samples, so frames are de-duplicated by timestamp.
 */
class MetricsAdapter {
  constructor() {
    this.lastLandmarkTs = -Infinity;
  }

  reset() {
    this.lastLandmarkTs = -Infinity;
  }

  /**
   * @param {object} metrics decoded presage.smartspectra.Metrics
   * @returns {Array<{tMs:number, f:object, talking:boolean, sdkBlink:boolean, stable:boolean}>}
   */
  ingest(metrics) {
    const face = metrics && metrics.face;
    if (!face || !Array.isArray(face.landmarks) || face.landmarks.length === 0) return [];

    const sets = face.landmarks
      .map((l) => ({ l, t: toNumber(l.timestamp) }))
      .filter(({ t }) => Number.isFinite(t) && t > this.lastLandmarkTs)
      .sort((a, b) => a.t - b.t);

    const frames = [];
    for (const { l, t } of sets) {
      this.lastLandmarkTs = t;
      const geom = computeGeometry(l.value);
      if (!geom) continue;
      const talking = latestAtOrBefore(face.talking, t);
      const blink = latestAtOrBefore(face.blinking, t);
      const expr = expressionScores(latestAtOrBefore(face.expression, t));
      frames.push({
        tMs: t / 1000,
        f: { ...geom, ...expr },
        talking: !!(talking && talking.detected),
        sdkBlink: !!(blink && blink.detected),
        stable: l.stable !== false,
      });
    }
    return frames;
  }
}

module.exports = { MetricsAdapter, EXPRESSION, toNumber };
