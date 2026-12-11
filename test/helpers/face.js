'use strict';

// Builds a synthetic 478-point landmark set with the same index layout the
// SDK returns. Only the points SignalPad reads are placed; the rest sit on
// the nose tip. Used to test geometry without a camera.

const N = 478;

function makeFace({
  eyeR = 1, eyeL = 1, // 1 = open, 0 = closed
  browLift = 0, // 0 = neutral, 1 = fully raised
  mouthOpen = 0, // 0 = closed, 1 = wide open
  rollDeg = 0,
  yaw = 0, // -1..1
  scale = 1,
  cx = 640,
  cy = 360,
} = {}) {
  const s = scale;
  const P = (x, y) => ({ x: cx + x * s, y: cy + y * s });
  const nose = P(yaw * 80, 20);
  const pts = Array.from({ length: N }, () => ({ ...nose }));

  const eyeY = -30;
  const aR = 5.6 * eyeR; // half-opening, EAR = 0.28 when open
  const aL = 5.6 * eyeL;
  // right eye (subject's right = image left)
  pts[33] = P(-60, eyeY); pts[133] = P(-20, eyeY);
  pts[160] = P(-47, eyeY - aR); pts[158] = P(-33, eyeY - aR);
  pts[144] = P(-47, eyeY + aR); pts[153] = P(-33, eyeY + aR);
  pts[159] = P(-40, eyeY - aR);
  // left eye
  pts[263] = P(60, eyeY); pts[362] = P(20, eyeY);
  pts[385] = P(33, eyeY - aL); pts[387] = P(47, eyeY - aL);
  pts[380] = P(33, eyeY + aL); pts[373] = P(47, eyeY + aL);
  pts[386] = P(40, eyeY - aL);

  const iod = 120;
  const browY = eyeY - iod * (0.32 + browLift * 0.08);
  [70, 63, 105, 66, 107].forEach((i, k) => { pts[i] = P(-70 + k * 12, browY); });
  [300, 293, 334, 296, 336].forEach((i, k) => { pts[i] = P(70 - k * 12, browY); });

  const m = (0.05 + mouthOpen * 0.5) * 60;
  pts[13] = P(0, 60 - m / 2); pts[14] = P(0, 60 + m / 2);
  pts[78] = P(-30, 60); pts[308] = P(30, 60);

  pts[1] = nose;
  pts[234] = P(-80, 20);
  pts[454] = P(80, 20);

  if (rollDeg) {
    const th = (rollDeg * Math.PI) / 180;
    const c = Math.cos(th);
    const sn = Math.sin(th);
    for (let i = 0; i < N; i++) {
      const dx = pts[i].x - nose.x;
      const dy = pts[i].y - nose.y;
      pts[i] = { x: nose.x + dx * c - dy * sn, y: nose.y + dx * sn + dy * c };
    }
  }
  return pts;
}

/** Feature frame stream helper: hold a feature object for `ms` at `fps`. */
function hold(frames, startMs, ms, f, extra = {}, fps = 30) {
  const step = 1000 / fps;
  let t = startMs;
  for (; t < startMs + ms; t += step) frames.push({ tMs: t, f: { ...f }, ...extra });
  return t;
}

module.exports = { makeFace, hold };
