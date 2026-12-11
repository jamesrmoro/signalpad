'use strict';

// SignalPad pictogram set. One grid (48×48), one stroke weight, round caps.
// Lines use currentColor; the movement cue (arrows, motion marks) uses the
// accent class so it can be coloured separately. All markup is static and
// built here, never from user data.

const S = 'fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';
const CUE = 'class="cue" fill="none" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"';

const svg = (body, size = 48) =>
  `<svg viewBox="0 0 48 48" width="${size}" height="${size}" aria-hidden="true" focusable="false">${body}</svg>`;

// Face parts. The character's right eye is on the image's left (x = 19).
const head = (dx = 0) => `<path ${S} d="M${24 + dx} 10c-7.4 0-12.5 6-12.5 14.2C11.5 33 17 39 ${24 + dx} 39s12.5-6 12.5-14.8C36.5 16 31.4 10 ${24 + dx} 10z"/>`;
const eyeOpen = (x, y = 24) => `<circle cx="${x}" cy="${y}" r="1.7" fill="currentColor"/>`;
const eyeShut = (x, y = 24) => `<path ${S} d="M${x - 2.8} ${y - 0.6}q2.8 2.6 5.6 0"/>`;
const brows = (y = 18.5, dx = 0) => `<path ${S} d="M${16.2 + dx} ${y}h5M${26.8 + dx} ${y}h5"/>`;
const mouthFlat = (dx = 0) => `<path ${S} d="M${21 + dx} 31.5h6"/>`;

const PICTOS = {
  neutral: () => head() + brows() + eyeOpen(19) + eyeOpen(29) + mouthFlat(),
  eyes_closed: () =>
    head() + brows() + eyeShut(19) + eyeShut(29) + mouthFlat() +
    // a small timer: "hold it"
    `<circle ${CUE} cx="39" cy="11" r="5"/><path ${CUE} d="M39 8.4V11l1.8 1.2"/>`,
  wink_right: () => head() + brows() + eyeShut(19) + eyeOpen(29) + mouthFlat(),
  wink_left: () => head() + brows() + eyeOpen(19) + eyeShut(29) + mouthFlat(),
  brow_raise: () =>
    head() + brows(15.5) + eyeOpen(19, 23.5) + eyeOpen(29, 23.5) + mouthFlat() +
    `<path ${CUE} d="M18.7 10.5l2-2.4 2 2.4M25.3 10.5l2-2.4 2 2.4"/>`,
  mouth_open: () => head() + brows() + eyeOpen(19) + eyeOpen(29) + `<ellipse ${S} cx="24" cy="31.5" rx="2.6" ry="3.2"/>`,
  smile: () => head() + brows() + eyeOpen(19) + eyeOpen(29) + `<path ${S} d="M19.2 29.6q4.8 4.6 9.6 0"/>`,
  turn_left: () =>
    head(3) + brows(18.5, 3.5) + eyeOpen(22.5) + eyeOpen(32) + mouthFlat(3.5) +
    `<path ${CUE} d="M36.5 41h7m-2.6-2.6L43.5 41l-2.6 2.6"/>`,
  turn_right: () =>
    head(-3) + brows(18.5, -3.5) + eyeOpen(15.5) + eyeOpen(25) + mouthFlat(-3.5) +
    `<path ${CUE} d="M11.5 41h-7m2.6-2.6L4.5 41l2.6 2.6"/>`,
  tilt_left: () =>
    `<g transform="rotate(16 24 30)">${head() + brows() + eyeOpen(19) + eyeOpen(29) + mouthFlat()}</g>` +
    `<path ${CUE} d="M33 6.5q7 2.5 8.5 9.5m-3-1.6l3 1.6 1.4-3.2"/>`,
  tilt_right: () =>
    `<g transform="rotate(-16 24 30)">${head() + brows() + eyeOpen(19) + eyeOpen(29) + mouthFlat()}</g>` +
    `<path ${CUE} d="M15 6.5q-7 2.5-8.5 9.5m3-1.6l-3 1.6-1.4-3.2"/>`,
};

// Calibration steps reuse the gesture pictograms.
const STEP_PICTO = {
  neutral: 'neutral', eyes: 'eyes_closed', brow: 'brow_raise', mouth: 'mouth_open', smile: 'smile',
  tilt_left: 'tilt_left', tilt_right: 'tilt_right', turn_left: 'turn_left', turn_right: 'turn_right',
};

const UI = {
  // shield with a lock: privacy
  privacy: () =>
    `<path ${S} d="M24 6l14 5v11c0 9.5-6 16.5-14 20-8-3.5-14-10.5-14-20V11z"/>` +
    `<rect ${S} x="18" y="22" width="12" height="9" rx="2"/><path ${S} d="M20.5 22v-2.5a3.5 3.5 0 017 0V22"/>`,
  // camera with a slash: recorded session
  cameraOff: () =>
    `<rect ${S} x="7" y="15" width="24" height="18" rx="4"/><path ${S} d="M31 21l9-5v16l-9-5"/>` +
    `<path ${CUE} d="M6 9l36 30"/>`,
  check: () => `<circle ${S} cx="24" cy="24" r="17"/><path ${CUE} d="M16.5 24.5l5 5 10-11"/>`,
  // Lume, the lantern mark
  lantern: () =>
    `<path ${S} d="M20 9h8M24 5.5V9"/><path ${S} d="M17 12h14"/>` +
    `<path ${S} d="M18 12c-4.5 3-6 7.5-6 12s1.5 9 6 12h12c4.5-3 6-7.5 6-12s-1.5-9-6-12"/>` +
    `<path ${S} d="M17 36h14"/><path ${CUE} d="M24 19c-2.6 1.7-3.6 3.6-3.6 5.2a3.6 3.6 0 007.2 0c0-1.6-1-3.5-3.6-5.2z"/>`,
};

function gestureIcon(id, size = 48) {
  const f = PICTOS[id] || PICTOS.neutral;
  return svg(f(), size);
}

function stepIcon(step, size = 48) {
  return gestureIcon(STEP_PICTO[step] || 'neutral', size);
}

function uiIcon(name, size = 48) {
  return svg((UI[name] || UI.check)(), size);
}

module.exports = { gestureIcon, stepIcon, uiIcon, PICTOS };
