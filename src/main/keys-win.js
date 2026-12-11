'use strict';

// Sends real key presses and mouse clicks to whatever app has focus, using
// the Windows user32 API through koffi (already shipped with the SmartSpectra
// SDK, so no native build step). On other systems output is unavailable and
// SignalPad only drives its own built-in game.

const VK = {
  ArrowLeft: 0x25, ArrowUp: 0x26, ArrowRight: 0x27, ArrowDown: 0x28,
  Space: 0x20, Enter: 0x0d, Escape: 0x1b, Tab: 0x09, Backspace: 0x08,
  Shift: 0x10, Control: 0x11, PageUp: 0x21, PageDown: 0x22, Home: 0x24, End: 0x23,
};
for (let c = 65; c <= 90; c++) VK[String.fromCharCode(c)] = c;
for (let d = 0; d <= 9; d++) VK[String(d)] = 0x30 + d;
for (let f = 1; f <= 12; f++) VK[`F${f}`] = 0x6f + f;

// Keys that need the "extended" flag so games read them as the arrow/nav
// cluster rather than the numeric keypad.
const EXTENDED = new Set(['ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End']);

const KEYEVENTF_EXTENDEDKEY = 0x0001;
const KEYEVENTF_KEYUP = 0x0002;
const MOUSE = {
  left: { down: 0x0002, up: 0x0004 },
  right: { down: 0x0008, up: 0x0010 },
};

let api = null;
let loadError = null;

function load() {
  if (api || loadError) return api;
  if (process.platform !== 'win32') {
    loadError = new Error('Key output is only available on Windows for now');
    return null;
  }
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    api = {
      keybd_event: user32.func('void __stdcall keybd_event(uint8_t bVk, uint8_t bScan, uint32_t dwFlags, uintptr_t dwExtraInfo)'),
      mouse_event: user32.func('void __stdcall mouse_event(uint32_t dwFlags, uint32_t dx, uint32_t dy, uint32_t dwData, uintptr_t dwExtraInfo)'),
      MapVirtualKeyW: user32.func('uint32_t __stdcall MapVirtualKeyW(uint32_t uCode, uint32_t uMapType)'),
    };
  } catch (err) {
    loadError = err;
    api = null;
  }
  return api;
}

const held = new Set(); // "key:ArrowLeft", "mouse:left": released on stop

function key(name, up) {
  const vk = VK[name];
  if (vk === undefined) return false;
  const scan = api.MapVirtualKeyW(vk, 0) & 0xff; // MAPVK_VK_TO_VSC: many games read scan codes
  let flags = up ? KEYEVENTF_KEYUP : 0;
  if (EXTENDED.has(name)) flags |= KEYEVENTF_EXTENDEDKEY;
  api.keybd_event(vk, scan, flags, 0);
  return true;
}

function mouse(name, up) {
  const m = MOUSE[name];
  if (!m) return false;
  api.mouse_event(up ? m.up : m.down, 0, 0, 0, 0);
  return true;
}

/**
 * @param {{kind:'key'|'mouse', name:string, phase:'down'|'up'|'tap'}} cmd
 */
function send(cmd) {
  if (!load()) return false;
  const fn = cmd.kind === 'key' ? key : cmd.kind === 'mouse' ? mouse : null;
  if (!fn) return false;
  const id = `${cmd.kind}:${cmd.name}`;
  if (cmd.phase === 'down') {
    if (held.has(id)) return true;
    if (fn(cmd.name, false)) held.add(id);
  } else if (cmd.phase === 'up') {
    if (!held.has(id)) return true;
    fn(cmd.name, true);
    held.delete(id);
  } else if (cmd.phase === 'tap') {
    if (!fn(cmd.name, false)) return false;
    // Games poll input once per frame; a 40 ms press is seen by 60 fps games.
    setTimeout(() => fn(cmd.name, true), 40);
  }
  return true;
}

function releaseAll() {
  if (!api) return;
  for (const id of held) {
    const [kind, name] = id.split(':');
    if (kind === 'key') key(name, true);
    else mouse(name, true);
  }
  held.clear();
}

function status() {
  load();
  return { supported: !!api, reason: loadError ? loadError.message : null };
}

module.exports = { send, releaseAll, status, VK };
