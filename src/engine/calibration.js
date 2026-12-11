'use strict';

const { FEATURES, STEPS, SIGNED_DEFAULT } = require('./gestures');

function percentile(values, p) {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)));
  return sorted[idx];
}

/**
 * Personal calibration: the person's neutral face and how far each movement
 * goes. Gesture strength is always measured on this personal scale, so a
 * small but deliberate movement can count as "full".
 */
class Calibration {
  constructor(data) {
    this.neutral = {};
    this.peaks = {}; // peaks[step][feature] = raw value
    this.weak = {}; // weak[step] = true when the movement was too small
    if (data) {
      Object.assign(this.neutral, data.neutral || {});
      for (const [s, v] of Object.entries(data.peaks || {})) this.peaks[s] = { ...v };
      Object.assign(this.weak, data.weak || {});
    }
  }

  toJSON() {
    return { neutral: this.neutral, peaks: this.peaks, weak: this.weak };
  }

  neutralOf(feature) {
    const n = this.neutral[feature];
    return Number.isFinite(n) ? n : FEATURES[feature].defaultNeutral;
  }

  peakOf(feature, step) {
    const p = this.peaks[step] && this.peaks[step][feature];
    if (Number.isFinite(p)) return p;
    const signed = SIGNED_DEFAULT[step] && SIGNED_DEFAULT[step][feature];
    const n = this.neutralOf(feature);
    if (Number.isFinite(signed)) return n + signed;
    return FEATURES[feature].defaultPeak(n);
  }

  /** 0 at neutral, 1 at the calibrated peak (can exceed 1, never below 0). */
  strength(feature, step, value) {
    const n = this.neutralOf(feature);
    const p = this.peakOf(feature, step);
    const span = p - n;
    if (!Number.isFinite(value) || span === 0) return 0;
    return Math.max(0, Math.min(1.5, (value - n) / span));
  }

  /**
   * Apply the samples collected during one calibration step.
   * @param {string} step key of STEPS
   * @param {object[]} samples feature objects collected while the person held the movement
   * @returns {{ok:boolean, weak:string[]}}
   */
  applyStep(step, samples) {
    const valid = samples.filter(Boolean);
    if (valid.length < 5) return { ok: false, weak: [], reason: 'not-enough-samples' };

    if (step === 'neutral') {
      for (const feature of Object.keys(FEATURES)) {
        const v = percentile(valid.map((s) => s[feature]).filter(Number.isFinite), 0.5);
        if (Number.isFinite(v)) this.neutral[feature] = v;
      }
      return { ok: true, weak: [] };
    }

    const def = STEPS[step];
    const weak = [];
    this.peaks[step] = this.peaks[step] || {};
    for (const [feature, dir] of Object.entries(def.features)) {
      const vals = valid.map((s) => s[feature]).filter(Number.isFinite);
      // Use the 80th percentile in the movement's direction: robust to a few
      // frames where the person had not reached the pose yet.
      const peak = percentile(vals, dir === 'up' ? 0.8 : 0.2);
      const n = this.neutralOf(feature);
      const delta = Math.abs(peak - n);
      const correctSide = dir === 'up' ? peak > n : peak < n;
      if (!correctSide || delta < FEATURES[feature].minDelta(n)) {
        weak.push(feature);
        delete this.peaks[step][feature];
      } else {
        this.peaks[step][feature] = peak;
      }
    }
    this.weak[step] = weak.length > 0;
    return { ok: weak.length === 0, weak };
  }
}

module.exports = { Calibration, percentile };
