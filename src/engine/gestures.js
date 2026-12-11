'use strict';

// Raw geometric/expression features produced by the metrics adapter.
// `defaultPeak(neutral)` is used until the person calibrates that movement.
// `minDelta` is the smallest neutral→peak change we accept from calibration.
const FEATURES = Object.freeze({
  earR: { defaultNeutral: 0.28, defaultPeak: (n) => n * 0.45, minDelta: (n) => n * 0.25, smooth: false },
  earL: { defaultNeutral: 0.28, defaultPeak: (n) => n * 0.45, minDelta: (n) => n * 0.25, smooth: false },
  brow: { defaultNeutral: 0.32, defaultPeak: (n) => n + 0.06, minDelta: () => 0.02, smooth: true },
  mar: { defaultNeutral: 0.05, defaultPeak: () => 0.5, minDelta: () => 0.12, smooth: true },
  happy: { defaultNeutral: 0.05, defaultPeak: () => 0.8, minDelta: () => 0.25, smooth: true },
  roll: { defaultNeutral: 0, defaultPeak: null, minDelta: () => 6, smooth: true },
  yaw: { defaultNeutral: 0, defaultPeak: null, minDelta: () => 0.12, smooth: true },
});

// Calibration steps. Each one asks the person to hold one movement and records
// the peak of the listed features in the given direction.
const STEPS = Object.freeze({
  neutral: { prompt: 'Look at the screen and relax your face', seconds: 4 },
  eyes: { prompt: 'Close both eyes and keep them closed', seconds: 3, features: { earR: 'down', earL: 'down' } },
  brow: { prompt: 'Raise your eyebrows and hold', seconds: 3, features: { brow: 'up' } },
  mouth: { prompt: 'Open your mouth wide and hold', seconds: 3, features: { mar: 'up' } },
  smile: { prompt: 'Smile big and hold', seconds: 3, features: { happy: 'up' } },
  tilt_left: { prompt: 'Tilt your head toward your LEFT shoulder', seconds: 3, features: { roll: 'up' } },
  tilt_right: { prompt: 'Tilt your head toward your RIGHT shoulder', seconds: 3, features: { roll: 'down' } },
  turn_left: { prompt: 'Turn your head a little to your LEFT', seconds: 3, features: { yaw: 'up' } },
  turn_right: { prompt: 'Turn your head a little to your RIGHT', seconds: 3, features: { yaw: 'down' } },
});

// Default peaks for signed features depend on direction.
const SIGNED_DEFAULT = Object.freeze({
  tilt_left: { roll: 14 },
  tilt_right: { roll: -14 },
  // A short, comfortable turn (about 15°). Calibration replaces it.
  turn_left: { yaw: 0.22 },
  turn_right: { yaw: -0.22 },
});

/**
 * Gesture definitions. `inputs` lists [feature, calibrationStep] pairs; the
 * gesture's strength is computed from them by `combine` (default: the first).
 */
const GESTURES = Object.freeze([
  {
    id: 'eyes_closed', label: 'Long blink', icon: '◡◡',
    help: 'Close both eyes for one second. Normal blinks are ignored.',
    inputs: [['earR', 'eyes'], ['earL', 'eyes']], combine: 'min',
    enter: 0.65, exit: 0.4, minHoldMs: 1000, cooldownMs: 800,
  },
  {
    id: 'wink_right', label: 'Wink right', icon: '◠◡',
    help: 'Close only your right eye.',
    inputs: [['earR', 'eyes']], gate: { feature: ['earL', 'eyes'], below: 0.35 },
    enter: 0.65, exit: 0.4, minHoldMs: 180, cooldownMs: 400,
  },
  {
    id: 'wink_left', label: 'Wink left', icon: '◡◠',
    help: 'Close only your left eye.',
    inputs: [['earL', 'eyes']], gate: { feature: ['earR', 'eyes'], below: 0.35 },
    enter: 0.65, exit: 0.4, minHoldMs: 180, cooldownMs: 400,
  },
  {
    id: 'brow_raise', label: 'Raise eyebrows', icon: '⌒⌒',
    help: 'Lift both eyebrows.',
    inputs: [['brow', 'brow']], enter: 0.6, exit: 0.35, minHoldMs: 90, cooldownMs: 250,
  },
  {
    id: 'mouth_open', label: 'Open mouth', icon: 'O',
    help: 'Open your mouth. Ignored while you are talking.',
    inputs: [['mar', 'mouth']], suppressWhenTalking: true,
    enter: 0.6, exit: 0.35, minHoldMs: 120, cooldownMs: 300,
  },
  {
    id: 'smile', label: 'Smile', icon: '◡',
    help: 'Smile. Uses the SDK expression classifier.',
    inputs: [['happy', 'smile']], enter: 0.6, exit: 0.35, minHoldMs: 150, cooldownMs: 400,
  },
  {
    id: 'turn_left', label: 'Turn head left', icon: '⇠',
    help: 'Turn your head to your left.',
    inputs: [['yaw', 'turn_left']], enter: 0.6, exit: 0.35, minHoldMs: 80, cooldownMs: 200,
  },
  {
    id: 'turn_right', label: 'Turn head right', icon: '⇢',
    help: 'Turn your head to your right.',
    inputs: [['yaw', 'turn_right']], enter: 0.6, exit: 0.35, minHoldMs: 80, cooldownMs: 200,
  },
  {
    id: 'tilt_left', label: 'Tilt head left', icon: '↶',
    help: 'Tilt your head toward your left shoulder.',
    inputs: [['roll', 'tilt_left']], enter: 0.6, exit: 0.35, minHoldMs: 80, cooldownMs: 200,
  },
  {
    id: 'tilt_right', label: 'Tilt head right', icon: '↷',
    help: 'Tilt your head toward your right shoulder.',
    inputs: [['roll', 'tilt_right']], enter: 0.6, exit: 0.35, minHoldMs: 80, cooldownMs: 200,
  },
]);

const GESTURE_BY_ID = Object.freeze(Object.fromEntries(GESTURES.map((g) => [g.id, g])));

// Bump when defaults change so old saved profiles are replaced.
const PROFILE_VERSION = 2;

// Default profile: plays the bundled game and most arrow-key games.
// Steering uses a short head TURN (yaw): it is the least tiring movement for
// the neck. Tilting toward a shoulder is kept for rare actions and is off.
function defaultProfile() {
  return {
    name: 'Default',
    version: PROFILE_VERSION,
    gestures: {
      eyes_closed: { enabled: true, action: 'app:pause', mode: 'tap', sensitivity: 0.5 },
      wink_right: { enabled: false, action: 'mouse:left', mode: 'tap', sensitivity: 0.5 },
      wink_left: { enabled: false, action: 'mouse:right', mode: 'tap', sensitivity: 0.5 },
      brow_raise: { enabled: true, action: 'key:Space', mode: 'tap', sensitivity: 0.5 },
      mouth_open: { enabled: false, action: 'key:Enter', mode: 'tap', sensitivity: 0.5 },
      smile: { enabled: true, action: 'key:S', mode: 'tap', sensitivity: 0.5 },
      turn_left: { enabled: true, action: 'key:ArrowLeft', mode: 'hold', sensitivity: 0.5 },
      turn_right: { enabled: true, action: 'key:ArrowRight', mode: 'hold', sensitivity: 0.5 },
      tilt_left: { enabled: false, action: 'key:Escape', mode: 'tap', sensitivity: 0.5 },
      tilt_right: { enabled: false, action: 'key:Enter', mode: 'tap', sensitivity: 0.5 },
    },
  };
}

/** Calibration steps needed for the enabled gestures, neutral first. */
function stepsForProfile(profile) {
  const steps = new Set(['neutral']);
  for (const g of GESTURES) {
    const cfg = profile.gestures[g.id];
    if (!cfg || !cfg.enabled) continue;
    for (const [, step] of g.inputs) steps.add(step);
    if (g.gate) steps.add(g.gate.feature[1]);
  }
  return [...steps];
}

module.exports = { FEATURES, STEPS, SIGNED_DEFAULT, GESTURES, GESTURE_BY_ID, PROFILE_VERSION, defaultProfile, stepsForProfile };
