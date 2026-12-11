'use strict';

// Night Hop: a side-view runner that needs ONE movement. Raise your eyebrows
// (Space) and Lume hops over stones and logs, catching fireflies in the air.
// Smile (S) for a shield. Made for people with one reliable movement.

const { loadArt, solidify, fitCanvas, drawHud, drawOverlay } = require('./game');
const { glow, drawLumeSide, drawFirefly, drawShield } = require('./lume');

const GROUND = 418; // y of the walking line, in the 720×520 logical space
const PLAYER_X = 160;
const GRAVITY = 2300; // px/s²
const JUMP_V = -930; // px/s, about 190 px high, 0.8 s in the air
const SHIELD_MS = 2500;
const SHIELD_COOLDOWN_MS = 6000;
const HIT_GRACE_MS = 1000;

/** First row (as a fraction of the height) where the picture becomes solid. */
function findTopEdge(img, fallback) {
  try {
    const w = 64;
    const h = Math.round(img.height * (w / img.width));
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(img, 0, 0, w, h);
    const px = cx.getImageData(0, 0, w, h).data;
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let x = 0; x < w; x++) sum += px[(y * w + x) * 4 + 3];
      if (sum / w > 160) return y / h;
    }
  } catch { /* pixels not readable */ }
  return fallback;
}

class NightHop {
  constructor(canvas, { onEvent, t } = {}) {
    this.t_ = t || ((k) => k);
    this.c = canvas;
    this.g = canvas.getContext('2d');
    this.W = 720;
    this.H = 520;
    this.onEvent = onEvent || (() => {});
    this.paused = false;
    this.active = false;
    this.groundLine = 0.22; // where the walking line sits in ground.png (fraction of its height)
    this.art = loadArt('hop', ['sky', 'mountains', 'hills', 'ground', 'lume', 'stone', 'log'], (name, img) => {
      if (name === 'ground') this.groundLine = findTopEdge(img, this.groundLine);
      if (['mountains', 'hills', 'ground'].includes(name)) this.art[name] = solidify(img, 'x');
    });
    this.shared = loadArt('run', ['firefly']);
    this.best = 0;
    this.clock = 0;
    this.reset();
    this.state = 'title';
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  reset() {
    this.y = 0; // height above the ground (negative = up)
    this.vy = 0;
    this.items = [];
    this.score = 0;
    this.lives = 3;
    this.speed = 250;
    this.t = 0;
    this.nextGap = 520;
    this.travelled = 0;
    this.shieldUntil = 0;
    this.shieldReadyAt = 0;
    this.graceUntil = 0;
    this.flash = 0;
    this.scroll = 0;
  }

  fit(maxW, maxH) { fitCanvas(this, maxW, maxH); }

  setPaused(p) { this.paused = p; }

  start() {
    this.reset();
    this.state = 'playing';
    this.onEvent('start');
  }

  onGround() { return this.y >= 0 && this.vy >= 0; }

  input(cmd) {
    if (cmd.kind !== 'key' || cmd.phase === 'up' || this.paused || !this.active) return;
    if (this.state !== 'playing') {
      if (['Enter', 'Space', 'ArrowUp', 'S'].includes(cmd.name)) this.start();
      return;
    }
    if ((cmd.name === 'Space' || cmd.name === 'ArrowUp') && this.onGround()) {
      this.vy = JUMP_V;
      this.y = -0.01;
    } else if (cmd.name === 'S' && this.t >= this.shieldReadyAt) {
      this.shieldUntil = this.t + SHIELD_MS;
      this.shieldReadyAt = this.t + SHIELD_COOLDOWN_MS;
    }
  }

  spawn() {
    const x = this.W + 70;
    if (Math.random() < 0.55) this.items.push({ type: 'stone', x, w: 60, h: 46 });
    else this.items.push({ type: 'log', x, w: 110, h: 38 });
    if (Math.random() < 0.6) {
      this.items.push({ type: 'firefly', x: x + 40 + Math.random() * 120, alt: 125 + Math.random() * 45, w: 34, h: 34 });
    }
    // Always leave enough room to land and jump again.
    this.nextGap = this.speed * 0.95 + 180 + Math.random() * 260;
  }

  update(dt) {
    const s = dt / 1000;
    this.t += dt;
    this.speed = Math.min(540, 250 + this.t / 1000 * 5);
    const dx = this.speed * s;
    this.scroll += dx;
    this.travelled += dx;
    if (this.travelled >= this.nextGap) {
      this.travelled = 0;
      this.spawn();
    }
    if (!this.onGround() || this.vy < 0) {
      this.vy += GRAVITY * s;
      this.y += this.vy * s;
      if (this.y >= 0) { this.y = 0; this.vy = 0; }
    }

    const shielded = this.t < this.shieldUntil;
    const feet = GROUND + this.y;
    for (const it of this.items) {
      it.x -= dx;
      if (it.hit || Math.abs(it.x - PLAYER_X) >= it.w / 2 + 16) continue;
      if (it.type === 'firefly') {
        if (Math.abs((feet - 30) - (GROUND - it.alt)) < 46) {
          it.hit = true;
          this.score += 10;
          this.onEvent('collect');
        }
      } else if (feet > GROUND - it.h + 6) {
        it.hit = true;
        if (shielded) {
          this.score += 5;
          this.onEvent('blocked');
        } else if (this.t >= this.graceUntil) {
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
    }
    this.items = this.items.filter((it) => it.x > -140 && !(it.hit && it.type === 'firefly'));
    this.score += s;
    this.flash = Math.max(0, this.flash - dt / 400);
  }

  loop(now) {
    const dt = Math.min(50, now - this.last);
    this.last = now;
    this.clock += dt;
    if (this.active) {
      if (this.state === 'playing' && !this.paused) this.update(dt);
      else this.scroll += 20 * dt / 1000; // a slow drift on the title screen
      this.draw();
    }
    requestAnimationFrame(this.loop);
  }

  draw() {
    const { g, W, H } = this;
    g.setTransform(this.c.width / W, 0, 0, this.c.height / H, 0, 0);
    g.imageSmoothingQuality = 'high';

    this.drawSky();
    this.layer(this.art.mountains, 0.08, GROUND + 10, () => this.ridge(0.08, 300, 80, '#9C7189', 5));
    this.layer(this.art.hills, 0.25, GROUND + 10, () => this.ridge(0.25, 352, 52, '#5A4870', 3));
    this.drawGround();
    for (const it of this.items) this.drawItem(it);
    this.drawPlayer();

    if (this.flash > 0) {
      g.fillStyle = `rgba(255,122,122,${this.flash * 0.28})`;
      g.fillRect(0, 0, W, H);
    }
    drawHud(this);
    drawOverlay(this, 'hop.title');
  }

  drawSky() {
    const { g, W, H } = this;
    const img = this.art.sky;
    if (img) {
      const s = Math.max(W / img.width, H / img.height);
      g.drawImage(img, (W - img.width * s) / 2, 0, img.width * s, img.height * s);
      return;
    }
    const sky = g.createLinearGradient(0, 0, 0, GROUND);
    sky.addColorStop(0, '#14162B');
    sky.addColorStop(0.45, '#3B3560');
    sky.addColorStop(0.8, '#B07A86');
    sky.addColorStop(1, '#E8A584');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(244,236,228,.9)';
    g.beginPath(); g.arc(590, 92, 18, 0, Math.PI * 2); g.fill();
    glow(g, 590, 92, 60, 0, 0.35);
  }

  /** A scrolling layer: the illustration if there is one, else a drawn ridge. */
  layer(img, rate, bottomY, fallback) {
    if (!img) return fallback();
    const { g, W } = this;
    const h = img.height * (W / img.width);
    const y = bottomY - h;
    let x = -((this.scroll * rate) % (W * 2));
    for (let i = 0; x < W; i++, x += W) {
      // 2 px of overlap hides the join between copies
      if (i % 2 === 0) g.drawImage(img, x - 1, y, W + 2, h);
      else {
        g.save();
        g.translate(x + W + 1, y);
        g.scale(-1, 1);
        g.drawImage(img, 0, 0, W + 2, h);
        g.restore();
      }
    }
  }

  /** Drawn fallback for hill and mountain layers. */
  ridge(rate, baseY, amp, color, peaks) {
    const { g, W } = this;
    const span = W / peaks * 2;
    const off = (this.scroll * rate) % span;
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(0, GROUND + 10);
    for (let x = -off - span; x < W + span; x += span) {
      g.quadraticCurveTo(x + span * 0.25, baseY - amp, x + span * 0.5, baseY - amp * 0.2);
      g.quadraticCurveTo(x + span * 0.75, baseY + amp * 0.3, x + span, baseY);
    }
    g.lineTo(W, GROUND + 10);
    g.closePath();
    g.fill();
  }

  drawGround() {
    const { g, W, H } = this;
    const img = this.art.ground;
    if (img) {
      const h = img.height * (W / img.width);
      const y = GROUND - h * this.groundLine;
      let x = -(this.scroll % (W * 2));
      for (let i = 0; x < W; i++, x += W) {
        if (i % 2 === 0) g.drawImage(img, x - 1, y, W + 2, h);
        else {
          g.save(); g.translate(x + W + 1, y); g.scale(-1, 1); g.drawImage(img, 0, 0, W + 2, h); g.restore();
        }
      }
      if (y + h < H) { g.fillStyle = '#14162B'; g.fillRect(0, y + h - 1, W, H - y - h + 1); }
      return;
    }
    const grd = g.createLinearGradient(0, GROUND, 0, H);
    grd.addColorStop(0, '#232846');
    grd.addColorStop(1, '#14162B');
    g.fillStyle = grd;
    g.fillRect(0, GROUND, W, H - GROUND);
    g.fillStyle = '#1E3A3F';
    g.fillRect(0, GROUND - 3, W, 6);
    const off = this.scroll % 36;
    for (let x = -off; x < W; x += 36) {
      g.beginPath(); g.moveTo(x, GROUND); g.lineTo(x + 5, GROUND - 9); g.lineTo(x + 10, GROUND); g.fill();
    }
  }

  drawItem(it) {
    const { g } = this;
    g.globalAlpha = it.hit ? 0.4 : 1;
    if (it.type === 'firefly') {
      const y = GROUND - it.alt + Math.sin((this.clock + it.x * 3) / 300) * 4;
      const art = this.shared.firefly;
      if (art) { glow(g, it.x, y, 40, this.clock + it.x); g.drawImage(art, it.x - 18, y - 18, 36, 36); }
      else drawFirefly(g, it.x, y, 4.5, this.clock);
    } else {
      const art = this.art[it.type];
      if (art) {
        // its bottom edge sits on the walking line
        const w = it.w + 16;
        const h = art.height * (w / art.width);
        g.drawImage(art, it.x - w / 2, GROUND - h + 3, w, h);
      } else if (it.type === 'stone') {
        g.fillStyle = '#5C5670';
        g.beginPath(); g.ellipse(it.x, GROUND - it.h / 2 + 2, it.w / 2, it.h / 2, 0, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#726B88';
        g.beginPath(); g.ellipse(it.x + 8, GROUND - it.h + 14, it.w / 4, it.h / 5, -0.3, 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = '#6B4A3A';
        g.beginPath(); g.roundRect(it.x - it.w / 2, GROUND - it.h, it.w, it.h, it.h / 2); g.fill();
        g.fillStyle = '#8A6450';
        g.beginPath(); g.ellipse(it.x + it.w / 2 - it.h / 2, GROUND - it.h / 2, it.h / 2.6, it.h / 2.2, 0, 0, Math.PI * 2); g.fill();
      }
    }
    g.globalAlpha = 1;
  }

  drawPlayer() {
    const { g } = this;
    const bodyH = this.art.lume ? 62 : 46;
    const cx = PLAYER_X;
    const cy = GROUND + this.y - bodyH * 0.62;
    const k = Math.max(0.35, 1 + this.y / 220);
    g.fillStyle = 'rgba(8,9,20,.45)';
    g.beginPath(); g.ellipse(cx, GROUND + 2, 22 * k, 5 * k, 0, 0, Math.PI * 2); g.fill();

    const blink = this.t < this.graceUntil && Math.floor(this.t / 100) % 2 === 0;
    if (!blink) {
      const art = this.art.lume;
      // a gentle sway, and a lean back while rising
      const sway = this.y < -1 ? (this.vy < 0 ? -0.12 : 0.08) : Math.sin(this.clock / 260) * 0.04;
      g.save();
      g.translate(cx, cy);
      g.rotate(sway);
      if (art) {
        glow(g, 0, 0, 80, this.clock, 0.5); // the sprite has its own glow; this one breathes
        const s = bodyH / 0.6;
        g.drawImage(art, -s / 2, -s / 2, s, s);
      } else {
        drawLumeSide(g, 0, 0, bodyH, this.clock);
      }
      g.restore();
    }
    if (this.t < this.shieldUntil) drawShield(g, cx, cy, 52, this.clock);
  }
}

module.exports = { NightHop };
