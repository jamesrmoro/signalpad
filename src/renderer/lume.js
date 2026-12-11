'use strict';

// Lume, the paper-lantern hero, drawn in code. Used when the illustrated
// sprite is missing, and for the glow under the sprite either way.

const AMBER = '#FFB547';
const CORE = '#FFE2A8';
const CAP = '#1B1D33';

/** Soft round glow. `t` (ms) makes it breathe slightly. */
function glow(g, x, y, r, t = 0, strength = 1) {
  const k = 1 + Math.sin(t / 420) * 0.05;
  const grad = g.createRadialGradient(x, y, 0, x, y, r * k);
  grad.addColorStop(0, `rgba(255,214,140,${0.55 * strength})`);
  grad.addColorStop(0.45, `rgba(255,181,71,${0.22 * strength})`);
  grad.addColorStop(1, 'rgba(255,181,71,0)');
  g.fillStyle = grad;
  g.beginPath(); g.arc(x, y, r * k, 0, Math.PI * 2); g.fill();
}

/** Side view, centred on (x, y), `h` = body height. */
function drawLumeSide(g, x, y, h, t = 0) {
  const w = h * 0.78;
  glow(g, x, y, h * 1.25, t);
  // handle loop
  g.strokeStyle = CAP;
  g.lineWidth = h * 0.06;
  g.beginPath(); g.arc(x, y - h * 0.62, h * 0.13, Math.PI, 0); g.stroke();
  // body
  const body = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
  body.addColorStop(0, '#F29A2E');
  body.addColorStop(0.5, CORE);
  body.addColorStop(1, '#F29A2E');
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(x - w * 0.36, y - h * 0.5);
  g.bezierCurveTo(x - w * 0.62, y - h * 0.25, x - w * 0.62, y + h * 0.25, x - w * 0.36, y + h * 0.5);
  g.lineTo(x + w * 0.36, y + h * 0.5);
  g.bezierCurveTo(x + w * 0.62, y + h * 0.25, x + w * 0.62, y - h * 0.25, x + w * 0.36, y - h * 0.5);
  g.closePath();
  g.fill();
  // paper ribs
  g.strokeStyle = 'rgba(178,96,20,.35)';
  g.lineWidth = Math.max(1, h * 0.025);
  for (const k of [-0.22, 0, 0.22]) {
    const half = w * (0.5 - Math.abs(k) * 0.35);
    g.beginPath(); g.moveTo(x - half, y + k * h); g.lineTo(x + half, y + k * h); g.stroke();
  }
  // caps
  g.fillStyle = CAP;
  g.beginPath(); g.roundRect(x - w * 0.42, y - h * 0.58, w * 0.84, h * 0.12, h * 0.04); g.fill();
  g.beginPath(); g.roundRect(x - w * 0.42, y + h * 0.46, w * 0.84, h * 0.12, h * 0.04); g.fill();
}

/** Top-down view on its paper raft, centred on (x, y), `r` = lantern radius. */
function drawLumeTop(g, x, y, r, t = 0) {
  glow(g, x, y, r * 3, t);
  g.fillStyle = 'rgba(244,236,228,.85)';
  g.save();
  g.translate(x, y);
  g.rotate(Math.sin(t / 900) * 0.06);
  g.beginPath(); g.roundRect(-r * 1.35, -r * 1.35, r * 2.7, r * 2.7, r * 0.3); g.fill();
  g.restore();
  const body = g.createRadialGradient(x, y, 0, x, y, r);
  body.addColorStop(0, CORE);
  body.addColorStop(1, AMBER);
  g.fillStyle = body;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = CAP;
  g.lineWidth = Math.max(1.5, r * 0.18);
  g.beginPath(); g.arc(x, y, r * 0.42, 0, Math.PI * 2); g.stroke();
}

/** A firefly: the collectible in both games. */
function drawFirefly(g, x, y, r, t = 0) {
  glow(g, x, y, r * 4, t + x * 7, 0.9);
  g.fillStyle = CORE;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

/** A heart for lives, drawn crisp at any size. */
function drawHeart(g, x, y, s, on) {
  g.fillStyle = on ? '#FF7A7A' : 'rgba(255,255,255,.14)';
  g.beginPath();
  g.moveTo(x, y + s * 0.35);
  g.bezierCurveTo(x - s * 0.9, y - s * 0.25, x - s * 0.35, y - s * 0.85, x, y - s * 0.35);
  g.bezierCurveTo(x + s * 0.35, y - s * 0.85, x + s * 0.9, y - s * 0.25, x, y + s * 0.35);
  g.fill();
}

/** Shield ring around the hero. */
function drawShield(g, x, y, r, t = 0) {
  g.strokeStyle = 'rgba(94,224,193,.9)';
  g.lineWidth = 3;
  g.setLineDash([10, 6]);
  g.lineDashOffset = -t / 30;
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke();
  g.setLineDash([]);
  g.fillStyle = 'rgba(94,224,193,.08)';
  g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
}

module.exports = { glow, drawLumeSide, drawLumeTop, drawFirefly, drawHeart, drawShield };
