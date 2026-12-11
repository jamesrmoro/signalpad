'use strict';

const { SmartSpectraSDK, faceMetrics, ValidationCode, SmartSpectraErrorCode } = require('@smartspectra/node-sdk/renderer');
const { decodeMetrics } = require('@smartspectra/node-sdk/messages');
const { MetricsAdapter } = require('../engine/metrics-adapter');
const { Calibration } = require('../engine/calibration');
const { GestureDetector, thresholds, FACE_LOST_MS } = require('../engine/detector');
const { GESTURES, STEPS, PROFILE_VERSION, defaultProfile, stepsForProfile } = require('../engine/gestures');
const { mapEvent, KEYS } = require('../engine/mapper');
const { SessionRecorder, SessionPlayer } = require('../engine/session');
const { LanternRun } = require('./game');
const { gestureIcon, stepIcon, uiIcon } = require('./icons');
const { BlurPreview } = require('./blur-preview');
const { NightHop } = require('./game-hop');
const i18n = require('./i18n');
const { t } = i18n;

const $ = (id) => document.getElementById(id);
const bridge = window.signalpad;

const HINTS = {
  [ValidationCode.kNoFaceFound]: 'hint.noFace',
  [ValidationCode.kMultipleFacesFound]: 'hint.multi',
  [ValidationCode.kFaceNotCentered]: 'hint.center',
  [ValidationCode.kFaceTooClose]: 'hint.close',
  [ValidationCode.kFaceTooFar]: 'hint.far',
  [ValidationCode.kFaceTooHigh]: 'hint.high',
  [ValidationCode.kFaceTooLow]: 'hint.low',
  [ValidationCode.kFaceNotForward]: 'hint.forward',
  [ValidationCode.kTooDark]: 'hint.dark',
  [ValidationCode.kTooBright]: 'hint.bright',
  [ValidationCode.kCameraTuning]: 'hint.tuning',
  [ValidationCode.kFrameRateTooLow]: 'hint.slow',
  [ValidationCode.kExcessiveMotion]: 'hint.motion',
};

const ERRORS = {
  [SmartSpectraErrorCode.kAuthenticationFailed]: 'err.auth',
  [SmartSpectraErrorCode.kCreditExhausted]: 'err.credit',
  [SmartSpectraErrorCode.kNetworkError]: 'err.network',
  [SmartSpectraErrorCode.kInputUnavailable]: 'err.input',
  [SmartSpectraErrorCode.kMetricNotAuthorized]: 'err.metric',
};

// Pictograms are static SVG built in icons.js (never from user data).
const setIcon = (el, markup) => { el.innerHTML = markup; return el; };
const gLabel = (id) => t(`g.${id}`);

const app = {
  config: null,
  profile: defaultProfile(),
  calibration: new Calibration(),
  detector: null,
  adapter: new MetricsAdapter(),
  sdk: null,
  player: null,
  source: 'none', // 'camera' | 'replay' | 'none'
  paused: false,
  outputOn: false,
  telemetry: false,
  recorder: null,
  lastArrival: 0,
  lastValidation: null,
  calib: null, // active calibration run
  game: null, // the active game
  games: {},
  gameId: 'lantern',
};

// Which keys each game uses, and what they mean there (for captions and help).
const GAME_KEYS = {
  lantern: { ArrowLeft: 'help.left', ArrowRight: 'help.right', Space: 'help.jump', S: 'help.shield' },
  hop: { Space: 'help.hopJump', S: 'help.shield' },
};

/* ---------- persistence ---------- */

function persist() {
  bridge.save({ profile: app.profile, calibration: app.calibration.toJSON(), telemetry: app.telemetry });
}

/* ---------- status pills ---------- */

const pillState = {};
function pill(id, key, cls, vars) {
  pillState[id] = [key, cls, vars];
  const el = $(id);
  el.textContent = t(key, vars);
  el.className = `pill${cls ? ` ${cls}` : ''}`;
}
function refreshPills() {
  for (const [id, [key, cls, vars]] of Object.entries(pillState)) pill(id, key, cls, vars);
}

function setFace(ok) {
  pill('pill-face', ok ? 'pill.face' : 'pill.noFace', ok ? 'ok' : '');
}

function setPaused(p) {
  app.paused = p;
  $('pill-pause').classList.toggle('hidden', !p);
  $('btn-pause').textContent = p ? t('work.resume') : t('work.pause');
  for (const g of Object.values(app.games)) g.setPaused(p);
  if (p) releaseAll();
}

function releaseAll() {
  const events = app.detector ? app.detector.releaseAll(performance.now()) : [];
  for (const e of events) route(e, { silentGame: true });
  bridge.releaseAll();
}

/* ---------- gesture pipeline ---------- */

function handleFrame(frame) {
  app.lastArrival = performance.now();
  setFace(true);
  if (app.recorder) app.recorder.push(frame);
  if (app.calib) {
    app.calib.samples.push(frame.f);
    return; // no output while calibrating
  }
  for (const e of app.detector.update(frame)) route(e);
}

const KEY_NAMES = { ArrowLeft: 'key.left', ArrowRight: 'key.right', ArrowUp: 'key.up', ArrowDown: 'key.down', Space: 'key.space', Enter: 'key.enter', Escape: 'key.escape' };

function describe(cmd) {
  if (cmd.kind === 'app') return t('tick.pause');
  if (cmd.kind === 'mouse') return t('tick.click', { name: cmd.name === 'left' ? t('act.left') : t('act.right') });
  return KEY_NAMES[cmd.name] ? t(KEY_NAMES[cmd.name]) : cmd.name;
}

function route(event, { silentGame = false } = {}) {
  for (const cmd of mapEvent(app.profile, event)) {
    if (cmd.kind === 'app') {
      if (cmd.name === 'pause') setPaused(!app.paused);
    } else if (!app.paused || cmd.phase === 'up') {
      if (!silentGame) app.game.input(cmd);
      if (app.outputOn) bridge.output(cmd);
    }
    if (cmd.phase !== 'up') {
      let line = `${gLabel(event.gesture)}  →  ${describe(cmd)}`;
      if (cmd.kind === 'app') line = t(app.paused ? 'tick.nowPaused' : 'tick.nowResumed');
      else if (app.paused) line += `   ·   ${t('tick.ignoredPaused')}`;
      $('ticker').textContent = line;
    }
  }
}

// Safety net: if frames stop (face lost, camera closed), release every key.
setInterval(() => {
  if (!app.detector || app.source === 'none') return;
  if (performance.now() - app.lastArrival > FACE_LOST_MS) {
    setFace(false);
    for (const e of app.detector.releaseAll(performance.now())) route(e, { silentGame: true });
  }
}, 100);

/* ---------- meters ---------- */

function buildMeters() {
  const box = $('meters');
  box.replaceChildren();
  for (const g of GESTURES) {
    const row = document.createElement('div');
    row.className = 'meter';
    row.id = `meter-${g.id}`;
    const icon = document.createElement('div');
    icon.className = 'meter-icon';
    setIcon(icon, gestureIcon(g.id, 40));
    const mid = document.createElement('div');
    const label = document.createElement('div');
    label.className = 'meter-label';
    label.dataset.i18n = `g.${g.id}`;
    label.textContent = gLabel(g.id);
    const bar = document.createElement('div');
    bar.className = 'meter-bar';
    const fill = document.createElement('div');
    fill.className = 'meter-fill';
    const th = document.createElement('div');
    th.className = 'meter-thresh';
    bar.append(fill, th);
    mid.append(label, bar);
    const key = document.createElement('div');
    key.className = 'meter-key';
    mid.append(key);
    row.append(icon, mid);
    box.append(row);
  }
  refreshMeterLabels();
}

function refreshMeterLabels() {
  for (const g of GESTURES) {
    const cfg = app.profile.gestures[g.id];
    const row = $(`meter-${g.id}`);
    row.classList.toggle('off', !cfg.enabled);
    row.querySelector('.meter-key').textContent = actionCaption(cfg);
    const { enter } = thresholds(g, cfg.sensitivity);
    row.querySelector('.meter-thresh').style.left = `${Math.min(100, (enter / 1.2) * 100)}%`;
  }
}

function drawMeters() {
  if (app.detector) {
    const active = new Set(app.detector.activeGestures());
    for (const g of GESTURES) {
      const s = app.detector.strengths[g.id] || 0;
      const row = $(`meter-${g.id}`);
      row.querySelector('.meter-fill').style.width = `${Math.min(100, (s / 1.2) * 100)}%`;
      row.classList.toggle('active', active.has(g.id));
    }
  }
  if (app.player) app.player.tick();
  requestAnimationFrame(drawMeters);
}

/* ---------- mapping editor ---------- */

function actions() {
  return [
    ['none', t('act.none')],
    ['app:pause', t('act.pause')],
    ['mouse:left', t('act.left')],
    ['mouse:right', t('act.right')],
    ...KEYS.map((k) => [`key:${k}`, t('act.key', { k: keyName(k) })]),
  ];
}

function keyName(k) {
  return KEY_NAMES[k] ? t(KEY_NAMES[k]) : k;
}

function actionLabel(action) {
  if (action.startsWith('key:')) return t('act.key', { k: keyName(action.slice(4)) });
  const found = actions().find(([v]) => v === action);
  return found ? found[1] : '—';
}

// Plain-language caption under each meter: what the movement does.
function actionCaption(cfg) {
  if (!cfg.enabled) return t('meter.off');
  if (cfg.action === 'none') return t('act.none');
  if (cfg.action === 'app:pause') return t('meter.pause');
  if (!cfg.action.startsWith('key:')) return actionLabel(cfg.action);
  const k = cfg.action.slice(4);
  const meaning = GAME_KEYS[app.gameId][k];
  return meaning
    ? t('meter.game', { what: t(meaning), key: keyName(k) })
    : t('meter.key', { key: keyName(k) });
}

function buildMapping() {
  const body = $('mapping-body');
  body.replaceChildren();
  for (const g of GESTURES) {
    const cfg = app.profile.gestures[g.id];
    const tr = document.createElement('tr');

    const on = document.createElement('input');
    on.type = 'checkbox';
    on.checked = cfg.enabled;
    on.setAttribute('aria-label', gLabel(g.id));
    on.onchange = () => { cfg.enabled = on.checked; changed(); };

    const name = document.createElement('td');
    name.className = 'map-name';
    const thumb = setIcon(document.createElement('span'), gestureIcon(g.id, 40));
    thumb.className = 'map-thumb';
    const nameText = document.createElement('span');
    nameText.textContent = gLabel(g.id);
    name.append(thumb, nameText);
    const step = g.inputs[0][1];
    if (app.calibration.weak[step]) {
      const w = document.createElement('span');
      w.className = 'weak';
      w.textContent = t('map.weak');
      name.append(w);
    }

    const act = document.createElement('select');
    act.setAttribute('aria-label', `${gLabel(g.id)}: ${t('map.does')}`);
    for (const [v, label] of actions()) act.add(new Option(label, v, false, v === cfg.action));
    act.onchange = () => { cfg.action = act.value; changed(); };

    const mode = document.createElement('select');
    mode.setAttribute('aria-label', `${gLabel(g.id)}: ${t('map.mode')}`);
    mode.add(new Option(t('map.hold'), 'hold', false, cfg.mode === 'hold'));
    mode.add(new Option(t('map.tap'), 'tap', false, cfg.mode === 'tap'));
    mode.onchange = () => { cfg.mode = mode.value; changed(); };

    const sens = document.createElement('input');
    sens.type = 'range';
    sens.min = '0';
    sens.max = '1';
    sens.step = '0.05';
    sens.value = String(cfg.sensitivity);
    sens.setAttribute('aria-label', `${gLabel(g.id)}: ${t('map.sensitivity')}`);
    sens.oninput = () => { cfg.sensitivity = Number(sens.value); refreshMeterLabels(); };
    sens.onchange = () => changed();

    for (const el of [on, null, act, mode, sens]) {
      if (el === null) { tr.append(name); continue; }
      const td = document.createElement('td');
      td.append(el);
      tr.append(td);
    }
    body.append(tr);
  }
}

function changed() {
  releaseAll();
  app.detector.setProfile(app.profile);
  refreshMeterLabels();
  updateGameHelp();
  persist();
}

function updateGameHelp() {
  const parts = [];
  const want = Object.fromEntries(Object.entries(GAME_KEYS[app.gameId]).map(([k, v]) => [k, t(v)]));
  for (const g of GESTURES) {
    const cfg = app.profile.gestures[g.id];
    if (!cfg.enabled) continue;
    const key = cfg.action.startsWith('key:') ? cfg.action.slice(4) : null;
    if (key && want[key]) parts.push([gLabel(g.id), want[key], g.id]);
    if (cfg.action === 'app:pause') parts.push([gLabel(g.id), t('help.pause'), g.id]);
  }
  const help = $('game-help');
  help.replaceChildren();
  for (const [a, b, id] of parts) {
    const chip = document.createElement('span');
    chip.className = 'help-chip';
    const img = setIcon(document.createElement('span'), gestureIcon(id, 30));
    img.className = 'help-icon';
    const bEl = document.createElement('b');
    bEl.textContent = a;
    chip.append(img, bEl, ` ${b}`);
    help.append(chip);
  }
  if (parts.length === 0) help.textContent = t('help.none');
}

/* ---------- calibration ---------- */

function runCalibration() {
  if (app.source === 'none') return;
  releaseAll();
  const steps = stepsForProfile(app.profile);
  const dots = $('calib-steps');
  dots.replaceChildren(...steps.map(() => document.createElement('span')));
  $('calib').classList.remove('hidden');
  let i = 0;
  const notes = [];

  const next = () => {
    if (!app.calib && i > 0) return; // cancelled
    if (i >= steps.length) return finish();
    const step = steps[i];
    [...dots.children].forEach((d, k) => { d.className = k < i ? 'done' : k === i ? 'now' : ''; });
    $('calib-prompt').textContent = t(`s.${step}`);
    $('calib-note').textContent = step === 'neutral' ? '' : t('calib.note');
    setIcon($('calib-art'), stepIcon(step, 128));
    const ring = document.querySelector('.calib-ring');
    ring.classList.remove('recording');
    app.calib = { step, samples: [], recording: false };
    let n = 3;
    $('calib-count').textContent = String(n);
    const prep = setInterval(() => {
      if (!app.calib) return clearInterval(prep);
      n -= 1;
      if (n > 0) { $('calib-count').textContent = String(n); return; }
      clearInterval(prep);
      app.calib.samples = []; // only keep samples taken while holding the pose
      ring.classList.add('recording');
      let left = STEPS[step].seconds;
      $('calib-count').textContent = String(left);
      const rec = setInterval(() => {
        if (!app.calib) return clearInterval(rec);
        left -= 1;
        $('calib-count').textContent = left > 0 ? String(left) : '✓';
        if (left > 0) return;
        clearInterval(rec);
        const res = app.calibration.applyStep(step, app.calib.samples);
        if (res.reason === 'not-enough-samples') notes.push(t('calib.noFace', { step: t(`s.${step}`) }));
        else if (!res.ok) notes.push(t('calib.weak', { step: t(`s.${step}`) }));
        i += 1;
        setTimeout(next, 500);
      }, 1000);
    }, 800);
  };

  const finish = () => {
    app.calib = null;
    setIcon($('calib-art'), uiIcon('check', 128));
    $('calib-prompt').textContent = t('calib.done');
    $('calib-count').textContent = '✓';
    $('calib-note').textContent = '';
    setTimeout(() => $('calib').classList.add('hidden'), 1300);
    app.detector.setCalibration(app.calibration);
    persist();
    buildMapping();
    $('ticker').textContent = notes.length ? notes.join(' · ') : t('calib.done');
  };

  next();
}

$('btn-calib-cancel').onclick = () => {
  app.calib = null;
  $('calib').classList.add('hidden');
};

/* ---------- sources ---------- */

function enterWorkspace() {
  $('screen-consent').classList.add('hidden');
  $('screen-work').classList.remove('hidden');
}

async function startCamera() {
  if (!app.config.apiKey) {
    $('consent-note').textContent = t('consent.noKeyStart');
    return;
  }
  app.telemetry = $('opt-telemetry').checked;
  persist();
  enterWorkspace();
  $('preview-empty').classList.add('hidden');
  pill('pill-source', 'pill.starting', 'warn');
  $('hint').classList.remove('hidden');
  $('hint').textContent = t('hint.tuning');
  stopReplay();
  app.adapter.reset();
  app.sdk = new SmartSpectraSDK({
    apiKey: app.config.apiKey,
    requestedMetrics: [...faceMetrics],
    enableTelemetry: app.telemetry,
  });
  app.sdk.on('streamAvailable', (stream) => {
    $('video').srcObject = stream;
    app.blur.start();
  });
  app.sdk.on('metrics', (buf) => {
    let m;
    try { m = decodeMetrics(buf); } catch { return; }
    // newest landmark set → where the person is, for the background blur
    const lm = m.face && m.face.landmarks;
    if (lm && lm.length) app.blur.setFace(lm[lm.length - 1].value);
    for (const frame of app.adapter.ingest(m)) handleFrame(frame);
  });
  app.sdk.on('validationStatus', (code) => {
    if (code === app.lastValidation) return; // fires on nearly every frame
    app.lastValidation = code;
    const hint = HINTS[code];
    $('hint').classList.toggle('hidden', !hint);
    $('hint').textContent = hint ? t(hint) : '';
  });
  app.sdk.on('processingStatus', (status) => {
    if (status === 3) pill('pill-source', 'pill.cameraOn', 'ok');
  });
  app.sdk.on('error', (code, message) => showError(code, message));
  app.source = 'camera';
  try {
    await app.sdk.start();
  } catch (err) {
    showError(err.code, err.message);
  }
}

function showError(code, message) {
  pill('pill-source', 'pill.cameraError', 'warn');
  $('hint').classList.remove('hidden');
  $('hint').textContent = ERRORS[code] ? t(ERRORS[code]) : `SmartSpectra: ${message || code}`;
}

async function stopCamera() {
  releaseAll();
  if (app.sdk) {
    const sdk = app.sdk;
    app.sdk = null;
    try { await sdk.stop(); } catch { /* already stopped */ }
    try { sdk.destroy(); } catch { /* ignore */ }
  }
  $('video').srcObject = null;
  app.blur.stop();
  app.source = 'none';
  pill('pill-source', 'pill.cameraOff');
  setFace(false);
}

function stopReplay() {
  if (app.player) app.player.stop();
  app.player = null;
}

async function startReplay(which) {
  const text = await bridge.importSession(which);
  if (!text) return;
  let data;
  try { data = JSON.parse(text); } catch { $('ticker').textContent = t('tick.badJson'); return; }
  await stopCamera();
  enterWorkspace();
  $('preview-empty').classList.remove('hidden');
  $('hint').classList.add('hidden');
  try {
    app.player = new SessionPlayer(data, { onFrame: handleFrame, loop: true });
  } catch (err) {
    $('ticker').textContent = err.message;
    return;
  }
  app.source = 'replay';
  if (/^synthetic/.test(data.note || '')) pill('pill-source', 'pill.replaySynthetic', 'warn');
  else pill('pill-source', 'pill.replay', 'warn', { name: data.note || 'session' });
  app.player.start();
}

/* ---------- wiring ---------- */

function bindUI() {
  $('btn-start-camera').onclick = startCamera;
  $('btn-start-replay').onclick = () => startReplay('sample');
  $('btn-open-recording').onclick = () => startReplay('file');
  $('btn-calibrate').onclick = runCalibration;
  $('btn-pause').onclick = () => setPaused(!app.paused);
  $('btn-stop').onclick = async () => {
    stopReplay();
    await stopCamera();
    $('screen-work').classList.add('hidden');
    $('screen-consent').classList.remove('hidden');
  };

  for (const tab of document.querySelectorAll('.tab')) {
    tab.onclick = () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t === tab));
      for (const name of ['play', 'mapping', 'privacy']) $(`tab-${name}`).classList.toggle('hidden', name !== tab.dataset.tab);
    };
  }

  const out = $('opt-output');
  if (!app.config.output.supported) {
    out.disabled = true;
    $('output-note').dataset.i18n = 'map.outputUnsupported';
  } else {
    $('output-note').dataset.i18n = 'map.outputNote';
  }
  $('output-note').textContent = t($('output-note').dataset.i18n);
  out.onchange = async () => {
    app.outputOn = await bridge.setOutputEnabled(out.checked);
    out.checked = app.outputOn;
    pill('pill-output', app.outputOn ? 'pill.keysAll' : 'pill.keysLocal', app.outputOn ? 'warn' : '');
  };

  $('opt-record').onchange = (e) => {
    app.recorder = e.target.checked ? new SessionRecorder() : app.recorder;
    $('btn-export').disabled = !app.recorder;
  };
  $('btn-export').onclick = async () => {
    if (!app.recorder) return;
    const saved = await bridge.exportSession(JSON.stringify(app.recorder.toJSON({ note: 'live recording' })));
    if (saved) $('ticker').textContent = t('tick.saved', { n: app.recorder.frames.length, file: saved });
    $('opt-record').checked = false;
    app.recorder = null;
    $('btn-export').disabled = true;
  };

  $('btn-forget').onclick = async () => {
    await bridge.forget();
    app.profile = defaultProfile();
    app.calibration = new Calibration();
    app.detector.setProfile(app.profile);
    app.detector.setCalibration(app.calibration);
    buildMapping();
    refreshMeterLabels();
    updateGameHelp();
    $('ticker').textContent = t('tick.forgot');
  };

  $('btn-reset-profile').onclick = () => {
    app.profile = defaultProfile();
    buildMapping();
    changed();
  };

  // The game also works with a real keyboard (for caregivers and testing).
  const KEYMAP = { ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', ' ': 'Space', s: 'S', S: 'S', Enter: 'Enter', ArrowUp: 'ArrowUp' };
  window.addEventListener('keydown', (e) => {
    if (e.repeat || (e.target instanceof Element && e.target.closest('select, input'))) return;
    const name = KEYMAP[e.key];
    if (name && !$('tab-play').classList.contains('hidden')) {
      e.preventDefault();
      app.game.input({ kind: 'key', name, phase: 'down' });
    }
  });
}

function selectGame(id) {
  app.gameId = app.games[id] ? id : 'lantern';
  for (const [gid, g] of Object.entries(app.games)) g.active = gid === app.gameId;
  app.game = app.games[app.gameId];
  app.game.setPaused(app.paused);
  for (const btn of document.querySelectorAll('.game-card')) {
    const on = btn.dataset.game === app.gameId;
    btn.classList.toggle('selected', on);
    btn.setAttribute('aria-pressed', String(on));
  }
  releaseAll();
  if ($('meters').children.length) refreshMeterLabels();
  updateGameHelp();
}

// Images are optional: anything not generated yet simply hides.
function wireOptionalImages(root = document) {
  for (const img of root.querySelectorAll('img[data-optional]')) {
    const miss = () => {
      // try the fallback picture once before hiding
      if (img.dataset.fallbackSrc && !img.dataset.triedFallback) {
        img.dataset.triedFallback = '1';
        img.src = img.dataset.fallbackSrc;
        return;
      }
      img.classList.add('missing');
    };
    if (img.complete && img.naturalWidth === 0) miss();
    img.addEventListener('error', miss);
  }
}

async function init() {
  const splashShownAt = performance.now();
  for (const el of document.querySelectorAll('[data-icon]')) setIcon(el, uiIcon(el.dataset.icon, Number(el.dataset.size) || 48));
  wireOptionalImages();
  app.config = await bridge.config();
  const saved = app.config.saved || {};
  // Profiles saved with older defaults are replaced (e.g. tilt-to-steer → turn-to-steer).
  if (saved.profile && saved.profile.gestures && saved.profile.version === PROFILE_VERSION) {
    const base = defaultProfile();
    for (const id of Object.keys(base.gestures)) {
      base.gestures[id] = { ...base.gestures[id], ...(saved.profile.gestures[id] || {}) };
    }
    app.profile = base;
  }
  if (saved.calibration) app.calibration = new Calibration(saved.calibration);
  app.telemetry = !!saved.telemetry;
  $('opt-telemetry').checked = app.telemetry;
  const telemetryLabel = () => { $('telemetry-state').textContent = t($('opt-telemetry').checked ? 'priv.on' : 'priv.off'); };
  $('opt-telemetry').onchange = telemetryLabel;

  // Language: Windows language by default, remembered after the first change.
  const langSel = $('lang');
  for (const [code, label] of i18n.LANGS) langSel.add(new Option(label, code));
  const applyLang = (code) => {
    i18n.setLang(code);
    langSel.value = i18n.getLang();
    telemetryLabel();
    refreshPills();
    $('btn-pause').textContent = app.paused ? t('work.resume') : t('work.pause');
    if (app.detector) { buildMapping(); refreshMeterLabels(); updateGameHelp(); }
    if (!app.config.apiKey) $('consent-note').textContent = t('consent.noKey');
    const note = $('output-note');
    if (note.dataset.i18n) note.textContent = t(note.dataset.i18n);
  };
  langSel.onchange = () => { applyLang(langSel.value); bridge.save({ lang: i18n.getLang() }); };
  app.applyLang = applyLang;
  i18n.setLang(i18n.detect(saved.lang));
  langSel.value = i18n.getLang();
  telemetryLabel();
  pill('pill-source', 'pill.cameraOff');
  pill('pill-face', 'pill.noFace');
  pill('pill-output', 'pill.keysLocal');

  app.detector = new GestureDetector(app.calibration, app.profile);

  // Background blur on the preview: on unless the person turned it off.
  app.blur = new BlurPreview($('video'), $('preview-canvas'));
  const blurBtn = $('btn-blur');
  const applyBlur = (on) => {
    app.blur.setEnabled(on);
    blurBtn.setAttribute('aria-pressed', String(on));
    blurBtn.dataset.i18n = on ? 'work.blurOn' : 'work.blurOff';
    blurBtn.textContent = t(blurBtn.dataset.i18n);
  };
  applyBlur(saved.blur !== false);
  blurBtn.onclick = () => {
    const on = blurBtn.getAttribute('aria-pressed') !== 'true';
    applyBlur(on);
    bridge.save({ blur: on });
  };
  // A click on the game resumes (for a helper) or starts it.
  $('game').addEventListener('click', () => {
    if (app.paused) { setPaused(false); $('ticker').textContent = t('tick.nowResumed'); return; }
    app.game.input({ kind: 'key', name: 'Enter', phase: 'tap' });
  });
  const onEvent = (type) => { if (type === 'over') bridge.releaseAll(); };
  app.games.lantern = new LanternRun($('game'), { t, onEvent });
  app.games.hop = new NightHop($('game'), { t, onEvent });

  // Let the active game fill all the space it has.
  const wrap = document.querySelector('.game-wrap');
  const resize = () => {
    const r = wrap.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) for (const g of Object.values(app.games)) g.fit(r.width, r.height);
  };
  new ResizeObserver(resize).observe(wrap);

  for (const btn of document.querySelectorAll('.game-card')) {
    btn.onclick = () => { selectGame(btn.dataset.game); bridge.save({ game: app.gameId }); };
  }
  selectGame(saved.game);
  resize();
  buildMeters();
  buildMapping();
  updateGameHelp();
  bindUI();
  app.applyLang(i18n.getLang());
  requestAnimationFrame(drawMeters);
  setTimeout(() => $('splash').classList.add('done'), Math.max(0, 1100 - (performance.now() - splashShownAt)));
}

init();
