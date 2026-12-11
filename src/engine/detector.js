'use strict';

const { FEATURES, GESTURES } = require('./gestures');

const FACE_LOST_MS = 400;

function thresholds(g, sensitivity) {
  const s = Number.isFinite(sensitivity) ? sensitivity : 0.5;
  const enter = Math.max(0.25, Math.min(0.95, g.enter + (0.5 - s) * 0.6));
  return { enter, exit: enter * (g.exit / g.enter) };
}

/**
 * Turns a stream of feature frames into gesture down/up events.
 *
 * Rules per gesture:
 *  - strength must stay >= enter for minHoldMs before it fires (debounce);
 *  - it releases when strength drops below exit (hysteresis);
 *  - after a release it cannot fire again for cooldownMs;
 *  - it is force-released when the face is lost, so no key stays stuck.
 */
class GestureDetector {
  /**
   * @param {import('./calibration').Calibration} calibration
   * @param {object} profile see defaultProfile()
   */
  constructor(calibration, profile) {
    this.calibration = calibration;
    this.profile = profile;
    this.smoothed = {};
    this.state = {};
    this.lastFrameMs = -Infinity;
    this.strengths = {};
    for (const g of GESTURES) {
      this.state[g.id] = { active: false, since: null, releasedAt: -Infinity };
    }
  }

  setProfile(profile) {
    this.profile = profile;
  }

  setCalibration(calibration) {
    this.calibration = calibration;
  }

  smooth(f) {
    const out = {};
    for (const [k, v] of Object.entries(f)) {
      const meta = FEATURES[k];
      if (!meta || !meta.smooth || !Number.isFinite(this.smoothed[k])) {
        out[k] = v;
      } else {
        out[k] = this.smoothed[k] * 0.5 + v * 0.5;
      }
      this.smoothed[k] = out[k];
    }
    return out;
  }

  strengthOf(g, f) {
    const values = g.inputs.map(([feature, step]) => this.calibration.strength(feature, step, f[feature]));
    if (g.combine === 'min') return Math.min(...values);
    return values[0];
  }

  /**
   * @param {{tMs:number, f:object, talking?:boolean}} frame
   * @returns {Array<{gesture:string, phase:'down'|'up', tMs:number}>}
   */
  update(frame) {
    const events = [];
    const t = frame.tMs;
    this.lastFrameMs = t;
    const f = this.smooth(frame.f);
    const eyesBothClosing =
      Math.min(this.calibration.strength('earR', 'eyes', f.earR), this.calibration.strength('earL', 'eyes', f.earL)) > 0.5;

    for (const g of GESTURES) {
      const cfg = this.profile.gestures[g.id];
      const st = this.state[g.id];
      let strength = this.strengthOf(g, f);

      let blocked = false;
      if (g.suppressWhenTalking && frame.talking) blocked = true;
      if (g.gate) {
        const [feature, step] = g.gate.feature;
        if (this.calibration.strength(feature, step, f[feature]) >= g.gate.below) blocked = true;
      }
      if (g.id.startsWith('wink') && eyesBothClosing) blocked = true;
      if (blocked) strength = 0;
      this.strengths[g.id] = strength;

      if (!cfg || !cfg.enabled) {
        if (st.active) events.push(this.release(g.id, t));
        st.since = null;
        continue;
      }

      const { enter, exit } = thresholds(g, cfg.sensitivity);
      if (st.active) {
        if (strength < exit) events.push(this.release(g.id, t));
      } else if (strength >= enter && t - st.releasedAt >= g.cooldownMs) {
        if (st.since === null) st.since = t;
        if (t - st.since >= g.minHoldMs) {
          st.active = true;
          st.since = null;
          events.push({ gesture: g.id, phase: 'down', tMs: t });
        }
      } else {
        st.since = null;
      }
    }
    return events;
  }

  release(id, t) {
    const st = this.state[id];
    st.active = false;
    st.since = null;
    st.releasedAt = t;
    return { gesture: id, phase: 'up', tMs: t };
  }

  /** Call periodically with the current clock; releases everything if frames stopped. */
  checkFaceLost(nowMs) {
    if (nowMs - this.lastFrameMs < FACE_LOST_MS) return [];
    return this.releaseAll(nowMs);
  }

  releaseAll(nowMs) {
    const events = [];
    for (const g of GESTURES) {
      if (this.state[g.id].active) events.push(this.release(g.id, nowMs));
      this.state[g.id].since = null;
    }
    this.smoothed = {};
    return events;
  }

  activeGestures() {
    return GESTURES.filter((g) => this.state[g.id].active).map((g) => g.id);
  }
}

module.exports = { GestureDetector, thresholds, FACE_LOST_MS };
