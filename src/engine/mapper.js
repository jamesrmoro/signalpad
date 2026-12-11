'use strict';

// Keys the Windows output driver knows how to press. The same names are used
// by the in-app game and the mapping editor.
const KEYS = Object.freeze([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Enter', 'Escape', 'Tab',
  'Backspace', 'Shift', 'Control', 'PageUp', 'PageDown', 'Home', 'End',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''),
  ...'0123456789'.split(''),
  'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12',
]);
const MOUSE = Object.freeze(['left', 'right']);
const APP = Object.freeze(['pause']);

function parseAction(action) {
  if (typeof action !== 'string' || action === 'none') return null;
  const i = action.indexOf(':');
  if (i < 0) return null;
  const kind = action.slice(0, i);
  const name = action.slice(i + 1);
  if (kind === 'key' && KEYS.includes(name)) return { kind, name };
  if (kind === 'mouse' && MOUSE.includes(name)) return { kind, name };
  if (kind === 'app' && APP.includes(name)) return { kind, name };
  return null;
}

/**
 * Maps gesture events to output commands using the profile.
 *  - mode 'hold': key goes down with the gesture and up when it ends
 *    (steering, walking);
 *  - mode 'tap': one press when the gesture starts (jump, click, confirm).
 * App actions always fire once, on 'down'.
 */
function mapEvent(profile, event) {
  const cfg = profile.gestures[event.gesture];
  if (!cfg || !cfg.enabled) return [];
  const action = parseAction(cfg.action);
  if (!action) return [];
  if (action.kind === 'app') return event.phase === 'down' ? [{ ...action, phase: 'tap' }] : [];
  if (cfg.mode === 'hold') return [{ ...action, phase: event.phase }];
  return event.phase === 'down' ? [{ ...action, phase: 'tap' }] : [];
}

module.exports = { KEYS, MOUSE, APP, parseAction, mapEvent };
