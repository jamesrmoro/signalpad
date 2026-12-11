'use strict';

const FORMAT = 'signalpad-session';
const VERSION = 1;

function round(v) {
  return Number.isFinite(v) ? Math.round(v * 10000) / 10000 : v;
}

/**
 * Records feature frames only: a few numbers per frame describing face
 * geometry and expression scores. No image, no landmark coordinates, no
 * vitals. Recording is off unless the person turns it on.
 */
class SessionRecorder {
  constructor() {
    this.frames = [];
    this.startMs = null;
  }

  push(frame) {
    if (this.startMs === null) this.startMs = frame.tMs;
    const f = {};
    for (const [k, v] of Object.entries(frame.f)) f[k] = round(v);
    this.frames.push({ t: Math.round(frame.tMs - this.startMs), f, talking: !!frame.talking, sdkBlink: !!frame.sdkBlink });
  }

  toJSON(meta = {}) {
    return { format: FORMAT, version: VERSION, createdAt: new Date().toISOString(), ...meta, frames: this.frames };
  }
}

function validateSession(data) {
  if (!data || data.format !== FORMAT || !Array.isArray(data.frames)) {
    throw new Error('Not a SignalPad session file');
  }
  return data;
}

/**
 * Replays a recorded session through the same pipeline as the live camera.
 * The clock is injectable so tests can drive it.
 */
class SessionPlayer {
  constructor(data, { onFrame, onEnd, now = () => performance.now(), loop = false } = {}) {
    this.data = validateSession(data);
    this.onFrame = onFrame;
    this.onEnd = onEnd;
    this.now = now;
    this.loop = loop;
    this.index = 0;
    this.startedAt = null;
  }

  start() {
    this.index = 0;
    this.startedAt = this.now();
  }

  /** Emit every frame whose time has come. Call from requestAnimationFrame. */
  tick() {
    if (this.startedAt === null) return;
    const elapsed = this.now() - this.startedAt;
    const frames = this.data.frames;
    while (this.index < frames.length && frames[this.index].t <= elapsed) {
      const fr = frames[this.index++];
      this.onFrame && this.onFrame({ tMs: this.startedAt + fr.t, f: fr.f, talking: fr.talking, sdkBlink: fr.sdkBlink });
    }
    if (this.index >= frames.length) {
      if (this.loop) this.start();
      else {
        this.startedAt = null;
        this.onEnd && this.onEnd();
      }
    }
  }

  stop() {
    this.startedAt = null;
  }
}

module.exports = { SessionRecorder, SessionPlayer, validateSession, FORMAT };
