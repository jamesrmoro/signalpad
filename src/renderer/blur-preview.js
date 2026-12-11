'use strict';

// Camera preview with the room blurred, like a video-call background blur.
// It uses the face landmarks the SmartSpectra SDK already returns: a soft
// window around the head and shoulders stays sharp, everything else is
// blurred. If no face is found, the whole picture is blurred.
// Only the on-screen preview changes; the SDK keeps receiving the original
// frames, so measurement is not affected.

const { faceWindow, smoothWindow } = require('./blur-geometry');

const FACE_TIMEOUT_MS = 700;

class BlurPreview {
  /**
   * @param {HTMLVideoElement} video the SDK's camera stream (kept invisible)
   * @param {HTMLCanvasElement} canvas what the person sees
   */
  constructor(video, canvas) {
    this.video = video;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.small = document.createElement('canvas'); // low-res copy = cheap, strong blur
    this.small.width = 96;
    this.small.height = 54;
    this.sg = this.small.getContext('2d');
    this.sharp = document.createElement('canvas');
    this.shg = this.sharp.getContext('2d');
    this.enabled = true;
    this.window = null; // smoothed face window, in video pixels
    this.faceAt = 0;
    this.running = false;
    this.loop = this.loop.bind(this);
  }

  setEnabled(on) {
    this.enabled = !!on;
  }

  /** Latest landmark points (pixels or 0–1), from the SDK. */
  setFace(points) {
    const vw = this.video.videoWidth;
    const vh = this.video.videoHeight;
    if (!vw || !vh) return;
    const win = faceWindow(points, vw, vh);
    if (!win) return;
    this.window = smoothWindow(this.window, win, 0.35);
    this.faceAt = performance.now();
  }

  start() {
    if (this.running) return;
    this.running = true;
    requestAnimationFrame(this.loop);
  }

  stop() {
    this.running = false;
    this.window = null;
    this.g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  loop() {
    if (!this.running) return;
    this.draw();
    requestAnimationFrame(this.loop);
  }

  draw() {
    const { video, canvas, g } = this;
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    if (!vw || !vh || video.readyState < 2) return;

    // Match the canvas to its box on screen.
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.round(rect.width * dpr));
    const ch = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
      this.sharp.width = cw;
      this.sharp.height = ch;
    }

    // object-fit: cover, mirrored like a mirror.
    const s = Math.max(cw / vw, ch / vh);
    const dw = vw * s;
    const dh = vh * s;
    const dx = (cw - dw) / 2;
    const dy = (ch - dh) / 2;
    const place = (ctx) => {
      ctx.setTransform(-1, 0, 0, 1, cw, 0);
    };

    if (!this.enabled) {
      place(g);
      g.drawImage(video, dx, dy, dw, dh);
      g.setTransform(1, 0, 0, 1, 0, 0);
      return;
    }

    // 1. Blurred base: downscale then upscale with smoothing.
    this.sg.filter = 'blur(2px)';
    this.sg.drawImage(video, 0, 0, this.small.width, this.small.height);
    place(g);
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(this.small, dx, dy, dw, dh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = 'rgba(17,19,42,.18)'; // a slight veil so the room reads as "background"
    g.fillRect(0, 0, cw, ch);

    // 2. Sharp person, cut out with a soft-edged window around head and shoulders.
    const faceFresh = this.window && performance.now() - this.faceAt < FACE_TIMEOUT_MS;
    if (!faceFresh) return;
    const w = this.window;
    const sh = this.shg;
    sh.globalCompositeOperation = 'source-over';
    sh.clearRect(0, 0, cw, ch);
    place(sh);
    sh.drawImage(video, dx, dy, dw, dh);
    sh.setTransform(1, 0, 0, 1, 0, 0);

    // Union of two soft blobs (head, shoulders) as a mask, then keep the
    // sharp frame only inside it. Window centres are mirrored like the image.
    const toX = (x) => cw - (dx + x * s);
    const toY = (y) => dy + y * s;
    const mask = this.mask || (this.mask = document.createElement('canvas'));
    if (mask.width !== cw || mask.height !== ch) { mask.width = cw; mask.height = ch; }
    const mg = mask.getContext('2d');
    mg.clearRect(0, 0, cw, ch);
    const blob = (cx, cy, rx, ry) => {
      mg.save();
      mg.translate(toX(cx), toY(cy));
      mg.scale(rx * s, ry * s);
      const grad = mg.createRadialGradient(0, 0, 0.7, 0, 0, 1);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      mg.fillStyle = grad;
      mg.beginPath(); mg.arc(0, 0, 1, 0, Math.PI * 2); mg.fill();
      mg.restore();
    };
    blob(w.cx, w.cy, w.rx, w.ry); // head and hair
    blob(w.cx, w.sy, w.srx, w.sry); // neck and shoulders
    sh.globalCompositeOperation = 'destination-in';
    sh.drawImage(mask, 0, 0);
    sh.globalCompositeOperation = 'source-over';

    g.drawImage(this.sharp, 0, 0);
  }
}

module.exports = { BlurPreview };
