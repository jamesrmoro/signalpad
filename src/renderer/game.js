'use strict';

// Lantern Run: Lume floats down a river at dusk, seen from straight above.
// Controls (any input source): Left/Right = change current (lane),
// Space = hop over a floating branch, S = shield, Enter = start. Every action
// can also start the game, so it can be played without touching anything.

const { glow, drawLumeTop, drawFirefly, drawHeart, drawShield } = require('./lume');

const LANES = 3;
const JUMP_MS = 750;
const SHIELD_MS = 2500;
const SHIELD_COOLDOWN_MS = 6000;
const HIT_GRACE_MS = 1000;

/** Load optional illustrations; anything missing is drawn in code instead. */
function loadArt(folder, names, onLoad) {
  const out = {};
  for (const name of names) {
    const img = new Image();
    img.onload = () => { out[name] = img; if (onLoad) onLoad(name, img); };
    img.src = `../../assets/${folder}/${name}.png`;
  }
  return out;
}

/**
 * Prepare a repeating layer: trim 2 px off the edges that repeat and make
 * nearly-opaque pixels fully opaque (generated art often comes at ~98%
 * opacity, which shows as a dark line where copies overlap).
 * Returns a canvas, usable anywhere an image is.
 */
function solidify(img, axis = 'x') {
  try {
    const trim = 2;
    const sw = axis === 'x' ? img.width - trim * 2 : img.width;
    const sh = axis === 'y' ? img.height - trim * 2 : img.height;
    const cv = document.createElement('canvas');
    cv.width = sw;
    cv.height = sh;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, axis === 'x' ? trim : 0, axis === 'y' ? trim : 0, sw, sh, 0, 0, sw, sh);
    const data = cx.getImageData(0, 0, sw, sh);
    const px = data.data;
    for (let i = 3; i < px.length; i += 4) if (px[i] > 200) px[i] = 255;
    cx.putImageData(data, 0, 0);
    return cv;
  } catch {
    return img;
  }
}

/** Fit a game's canvas to its container, keeping the 720×520 aspect ratio. */
function fitCanvas(game, maxW, maxH) {
  const scale = Math.max(0.5, Math.min(maxW / game.W, maxH / game.H));
  const cssW = Math.floor(game.W * scale);
  const cssH = Math.floor(game.H * scale);
  const dpr = window.devicePixelRatio || 1;
  game.c.style.width = `${cssW}px`;
  game.c.style.height = `${cssH}px`;
  game.c.width = Math.round(cssW * dpr);
  game.c.height = Math.round(cssH * dpr);
}

const FONT = '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif';

/** Score, lives and shield state, shared by both games. */
function drawHud(game) {
  const { g, W } = game;
  g.fillStyle = 'rgba(14,16,32,.55)';
  g.beginPath(); g.roundRect(16, 14, 150, 52, 14); g.fill();
  g.fillStyle = '#F4ECE4';
  g.textAlign = 'left';
  g.font = `600 24px ${FONT}`;
  g.fillText(String(Math.floor(game.score)), 30, 41);
  const ready = game.t >= game.shieldReadyAt;
  g.font = `500 12px ${FONT}`;
  g.fillStyle = ready ? '#5EE0C1' : 'rgba(244,236,228,.55)';
  g.fillText(game.t_(ready ? 'game.shieldReady' : 'game.shieldCharging'), 30, 58);

  g.fillStyle = 'rgba(14,16,32,.55)';
  g.beginPath(); g.roundRect(W - 112, 14, 96, 36, 12); g.fill();
  for (let i = 0; i < 3; i++) drawHeart(g, W - 92 + i * 28, 33, 11, i < game.lives);
}

/** Title / paused / game-over card, shared by both games. */
function drawOverlay(game, titleKey) {
  const { g, W, H } = game;
  if (game.state === 'playing' && !game.paused) return;
  g.fillStyle = 'rgba(10,11,24,.45)';
  g.fillRect(0, 0, W, H);
  const cw = 440;
  const ch = 150;
  const x = (W - cw) / 2;
  const y = (H - ch) / 2;
  g.fillStyle = 'rgba(20,22,43,.9)';
  g.beginPath(); g.roundRect(x, y, cw, ch, 20); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.08)';
  g.lineWidth = 1;
  g.stroke();
  g.textAlign = 'center';
  g.fillStyle = '#FFB547';
  g.font = `700 34px ${FONT}`;
  const title = game.t_(game.paused ? 'game.paused' : game.state === 'over' ? 'game.over' : titleKey);
  g.fillText(title, W / 2, y + 62);
  g.fillStyle = 'rgba(244,236,228,.85)';
  g.font = `400 16px ${FONT}`;
  const sub = game.paused
    ? game.t_('game.resume')
    : game.state === 'over'
      ? game.t_('game.again', { s: Math.floor(game.score), b: Math.floor(game.best) })
      : game.t_('game.start');
  g.fillText(sub, W / 2, y + 102);
}

class LanternRun {
  constructor(canvas, { onEvent, t } = {}) {
    this.t_ = t || ((k) => k);
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.W = 720; // logical size, independent of the canvas resolution
    this.H = 520;
    this.onEvent = onEvent || (() => {});
    this.paused = false;
    this.active = true;
    this.art = loadArt('run', ['river', 'lume-boat', 'rock', 'branch', 'firefly'], (name, img) => {
      if (name === 'river') this.art.river = solidify(img, 'y');
    });
    this.best = 0;
    this.clock = 0; // always running, for idle animation
    this.reset();
    this.state = 'title';
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  reset() {
    this.lane = 1;
    this.laneX = this.laneCenter(1);
    this.items = [];
    this.score = 0;
    this.lives = 3;
    this.speed = 190;
    this.t = 0;
    this.spawnIn = 700;
    this.jumpUntil = 0;
    this.shieldUntil = 0;
    this.shieldReadyAt = 0;
    this.graceUntil = 0;
    this.flash = 0;
    this.scroll = 0;
  }

  // The water band is the middle 62% of the width.
  laneCenter(i) {
    return this.W / 2 + (i - 1) * 148;
  }

  fit(maxW, maxH) { fitCanvas(this, maxW, maxH); }

  setPaused(p) { this.paused = p; }

  start() {
    this.reset();
    this.state = 'playing';
    this.onEvent('start');
  }

  /** @param {{kind:string, name:string, phase:string}} cmd */
  input(cmd) {
    if (cmd.kind !== 'key' || cmd.phase === 'up' || this.paused || !this.active) return;
    if (this.state !== 'playing') {
      if (['Enter', 'Space', 'S', 'ArrowLeft', 'ArrowRight'].includes(cmd.name)) this.start();
      return;
    }
    switch (cmd.name) {
      case 'ArrowLeft': this.lane = Math.max(0, this.lane - 1); break;
      case 'ArrowRight': this.lane = Math.min(LANES - 1, this.lane + 1); break;
      case 'Space':
      case 'ArrowUp':
        if (this.t >= this.jumpUntil) this.jumpUntil = this.t + JUMP_MS;
        break;
      case 'S':
        if (this.t >= this.shieldReadyAt) {
          this.shieldUntil = this.t + SHIELD_MS;
          this.shieldReadyAt = this.t + SHIELD_COOLDOWN_MS;
        }
        break;
      default: break;
    }
  }

  spawn() {
    const r = Math.random();
    const lane = Math.floor(Math.random() * LANES);
    const type = r < 0.45 ? 'firefly' : r < 0.75 ? 'branch' : 'rock';
    this.items.push({ lane, y: -50, type, hit: false, spin: Math.random() * 6 });
    // A second firefly sometimes, never blocking all lanes.
    if (Math.random() < 0.25) this.items.push({ lane: (lane + 1) % LANES, y: -150, type: 'firefly', hit: false, spin: 0 });
  }

  update(dt) {
    this.t += dt;
    this.speed = Math.min(460, 190 + this.t / 1000 * 4);
    this.scroll += this.speed * dt / 1000;
    this.laneX += (this.laneCenter(this.lane) - this.laneX) * Math.min(1, dt / 80);

    this.spawnIn -= dt;
    if (this.spawnIn <= 0) {
      this.spawn();
      this.spawnIn = Math.max(450, 1150 - this.t / 60) * (0.7 + Math.random() * 0.6);
    }

    const py = this.H - 92;
    const jumping = this.t < this.jumpUntil;
    const shielded = this.t < this.shieldUntil;
    for (const it of this.items) {
      it.y += this.speed * dt / 1000;
      if (it.hit || it.lane !== this.lane || Math.abs(it.y - py) > 28) continue;
      if (it.type === 'firefly') {
        it.hit = true;
        this.score += 10;
        this.onEvent('collect');
      } else if (shielded || (it.type === 'branch' && jumping)) {
        it.hit = true;
        this.score += it.type === 'branch' ? 5 : 15;
        this.onEvent(shielded ? 'blocked' : 'jumped');
      } else if (this.t >= this.graceUntil) {
        it.hit = true;
        this.lives -= 1;
        this.graceUntil = this.t + HIT_GRACE_MS;
        this.flash = 1;
        this.onEvent('hit');
        if (this.lives <= 0) {
          this.state = 'over';
          this.best = Math.max(this.best, this.score);
          this.onEvent('over', this.score);
        }
      }
    }
    this.items = this.items.filter((it) => it.y < this.H + 80 && !(it.hit && it.type === 'firefly'));
    this.score += dt / 1000;
    this.flash = Math.max(0, this.flash - dt / 400);
  }

  loop(now) {
    const dt = Math.min(50, now - this.last);
    this.last = now;
    this.clock += dt;
    if (this.active) {
      if (this.state === 'playing' && !this.paused) this.update(dt);
      else this.scroll += 30 * dt / 1000; // the river keeps flowing gently
      this.draw();
    }
    requestAnimationFrame(this.loop);
  }

  draw() {
    const { g, W, H } = this;
    g.setTransform(this.c.width / W, 0, 0, this.c.height / H, 0, 0);
    g.imageSmoothingQuality = 'high';

    this.drawRiver();
    for (const it of this.items) this.drawItem(it);
    this.drawPlayer();

    if (this.flash > 0) {
      g.fillStyle = `rgba(255,122,122,${this.flash * 0.28})`;
      g.fillRect(0, 0, W, H);
    }
    drawHud(this);
    drawOverlay(this, 'run.title');
  }

  drawRiver() {
    const { g, W, H } = this;
    const img = this.art.river;
    if (img) {
      // Tile vertically, alternating mirrored copies so the joins match.
      const h = img.height * (W / img.width);
      let y = (this.scroll % (h * 2)) - h * 2;
      for (let i = 0; y < H; i++, y += h) {
        if (i % 2 === 0) g.drawImage(img, 0, y - 1, W, h + 2);
        else {
          g.save();
          g.translate(0, y + h + 1);
          g.scale(1, -1);
          g.drawImage(img, 0, 0, W, h + 2);
          g.restore();
        }
      }
      return;
    }
    // Drawn river: banks, water, drifting current streaks.
    const bank = (W * 0.38) / 2;
    g.fillStyle = '#1E3A3F';
    g.fillRect(0, 0, W, H);
    g.fillStyle = '#2B3F5C';
    g.fillRect(bank, 0, W - bank * 2, H);
    g.fillStyle = 'rgba(35,40,70,.55)';
    g.fillRect(bank, 0, 10, H);
    g.fillRect(W - bank - 10, 0, 10, H);
    // bushes along the banks
    for (let k = 0; k < 2; k++) {
      for (let i = -1; i < 7; i++) {
        const y = ((i * 110 + this.scroll * 1) % 880) - 110;
        const x = k === 0 ? 40 + (i % 2) * 50 : W - 40 - (i % 2) * 50;
        g.fillStyle = '#244A4F';
        g.beginPath(); g.arc(x, y, 30, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#2C5A5E';
        g.beginPath(); g.arc(x + 8, y - 8, 14, 0, Math.PI * 2); g.fill();
      }
    }
    g.strokeStyle = 'rgba(176,122,134,.22)';
    g.lineWidth = 3;
    g.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      const x = bank + 30 + ((i * 97) % (W - bank * 2 - 60));
      const y = ((i * 173 + this.scroll * 1.2) % 640) - 60;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 46); g.stroke();
    }
  }

  drawItem(it) {
    const { g } = this;
    const x = this.laneCenter(it.lane);
    const art = this.art[it.type];
    g.globalAlpha = it.hit ? 0.4 : 1;
    if (it.type === 'firefly') {
      if (art) {
        glow(g, x, it.y, 44, this.clock + x);
        g.drawImage(art, x - 22, it.y - 22, 44, 44);
      } else drawFirefly(g, x, it.y, 5, this.clock);
    } else if (it.type === 'branch') {
      if (art) g.drawImage(art, x - 76, it.y - 38, 152, 76);
      else {
        g.strokeStyle = '#6B4A3A';
        g.lineWidth = 12;
        g.lineCap = 'round';
        g.beginPath(); g.moveTo(x - 60, it.y + 4); g.lineTo(x + 60, it.y - 4); g.stroke();
        g.lineWidth = 6;
        g.beginPath(); g.moveTo(x - 10, it.y); g.lineTo(x + 6, it.y - 22); g.stroke();
      }
    } else if (art) {
      g.drawImage(art, x - 38, it.y - 38, 76, 76);
    } else {
      g.strokeStyle = 'rgba(244,236,228,.25)';
      g.lineWidth = 2;
      g.beginPath(); g.arc(x, it.y, 36, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#5C5670';
      g.beginPath(); g.arc(x, it.y, 28, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#726B88';
      g.beginPath(); g.arc(x + 6, it.y - 6, 14, 0, Math.PI * 2); g.fill();
    }
    g.globalAlpha = 1;
  }

  drawPlayer() {
    const { g } = this;
    const y = this.H - 92;
    const jumping = this.t < this.jumpUntil;
    const p = jumping ? Math.sin(((this.jumpUntil - this.t) / JUMP_MS) * Math.PI) : 0;
    const scale = 1 + p * 0.3;
    const blink = this.t < this.graceUntil && Math.floor(this.t / 100) % 2 === 0;

    // wake on the water
    g.strokeStyle = 'rgba(244,236,228,.18)';
    g.lineWidth = 2;
    for (let i = 1; i <= 3; i++) {
      const r = 18 + i * 10 + ((this.clock / 40) % 10);
      g.beginPath(); g.arc(this.laneX, y + 6, r, Math.PI * 0.15, Math.PI * 0.85); g.stroke();
    }
    if (p > 0) {
      g.fillStyle = 'rgba(10,12,24,.35)';
      g.beginPath(); g.ellipse(this.laneX + p * 10, y + p * 14, 26, 18, 0, 0, Math.PI * 2); g.fill();
    }
    if (!blink) {
      const art = this.art['lume-boat'];
      if (art) {
        glow(g, this.laneX, y, 76 * scale, this.clock, 0.5);
        const s = 88 * scale;
        g.drawImage(art, this.laneX - s / 2, y - s / 2, s, s);
      } else {
        drawLumeTop(g, this.laneX, y, 17 * scale, this.clock);
      }
    }
    if (this.t < this.shieldUntil) drawShield(g, this.laneX, y, 50 * scale, this.clock);
  }
}

module.exports = { LanternRun, loadArt, solidify, fitCanvas, drawHud, drawOverlay, FONT };
