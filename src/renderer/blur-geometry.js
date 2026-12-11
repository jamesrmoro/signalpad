'use strict';

// Where the person is in the frame, from face landmarks: a window around the
// head (with room for hair) and a wider one for neck and shoulders. All
// values are in video pixels. Pure functions, covered by tests.

/**
 * @param {{x:number,y:number}[]} points landmark points, in pixels or 0–1
 * @param {number} vw video width in pixels
 * @param {number} vh video height in pixels
 */
function faceWindow(points, vw, vh) {
  if (!Array.isArray(points) || points.length < 50) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    if (p.x < x0) x0 = p.x;
    if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.y > y1) y1 = p.y;
  }
  if (!(x1 > x0 && y1 > y0)) return null;
  // Normalised coordinates: scale to pixels.
  if (x1 <= 1.5 && y1 <= 1.5) {
    x0 *= vw; x1 *= vw; y0 *= vh; y1 *= vh;
  }
  const fw = x1 - x0; // face width (cheek to cheek)
  const fh = y1 - y0; // face height (brow line to chin)
  const cx = (x0 + x1) / 2;
  return {
    cx,
    // head: shifted up for forehead and hair, wider for ears and hair
    cy: y0 + fh * 0.38,
    rx: fw * 0.95,
    ry: fh * 1.05,
    // shoulders: centred below the chin, much wider
    sy: y1 + fh * 0.95,
    srx: fw * 1.9,
    sry: fh * 1.1,
  };
}

/** Exponential smoothing so the window does not jitter. */
function smoothWindow(prev, next, k) {
  if (!prev) return { ...next };
  const out = {};
  for (const key of Object.keys(next)) out[key] = prev[key] + (next[key] - prev[key]) * k;
  return out;
}

module.exports = { faceWindow, smoothWindow };
