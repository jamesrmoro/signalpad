'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { app, BrowserWindow, ipcMain, session, dialog, shell } = require('electron');
const { bindSmartSpectraIpc } = require('@smartspectra/node-sdk/main');
const keys = require('./keys-win');
const { parseAction } = require('../engine/mapper');

const ROOT = path.join(__dirname, '..', '..');

// Read SMARTSPECTRA_API_KEY from the environment or a local .env file.
// The key never leaves this machine except to authenticate with Presage.
function loadApiKey() {
  if (process.env.SMARTSPECTRA_API_KEY) return process.env.SMARTSPECTRA_API_KEY.trim();
  const envPath = path.join(ROOT, '.env');
  if (!fs.existsSync(envPath)) return '';
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*SMARTSPECTRA_API_KEY\s*=\s*"?([^"#\s]+)"?/);
    if (m) return m[1];
  }
  return '';
}

const store = {
  file: () => path.join(app.getPath('userData'), 'signalpad.json'),
  read() {
    try { return JSON.parse(fs.readFileSync(this.file(), 'utf8')); } catch { return {}; }
  },
  write(data) {
    fs.mkdirSync(path.dirname(this.file()), { recursive: true });
    fs.writeFileSync(this.file(), JSON.stringify(data, null, 2));
  },
};

let win = null;
let outputEnabled = false;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1000,
    minHeight: 680,
    backgroundColor: '#11132A',
    title: 'SignalPad',
    ...(fs.existsSync(path.join(ROOT, 'assets', 'brand', 'app-icon.png'))
      ? { icon: path.join(ROOT, 'assets', 'brand', 'app-icon.png') } : {}),
    webPreferences: {
      preload: path.join(ROOT, 'dist', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // Keep reading the camera while another app (the game) has focus.
      backgroundThrottling: false,
    },
  });
  win.setMenuBarVisibility(false);
  bindSmartSpectraIpc(win);
  win.loadFile(path.join(ROOT, 'src', 'renderer', 'index.html'));

  // Never open new windows or navigate away from the bundled page.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e) => e.preventDefault());

  win.on('closed', () => {
    keys.releaseAll();
    win = null;
  });
}

app.whenReady().then(() => {
  // Camera only, and only for our own local page.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    callback(permission === 'media' && url.startsWith('file://'));
  });
  session.defaultSession.setPermissionCheckHandler((wc, permission, origin) =>
    permission === 'media' && String(origin || '').startsWith('file://'));

  ipcMain.handle('sp:config', () => ({
    apiKey: loadApiKey(),
    platform: process.platform,
    output: keys.status(),
    saved: store.read(),
  }));

  ipcMain.handle('sp:save', (_e, data) => {
    const current = store.read();
    store.write({ ...current, ...data });
    return true;
  });

  ipcMain.handle('sp:forget', () => {
    try { fs.unlinkSync(store.file()); } catch { /* nothing saved */ }
    return true;
  });

  ipcMain.handle('sp:output-enable', (_e, on) => {
    outputEnabled = !!on && keys.status().supported;
    if (!outputEnabled) keys.releaseAll();
    return outputEnabled;
  });

  // Only well-formed, whitelisted actions reach the OS.
  ipcMain.on('sp:output', (_e, cmd) => {
    if (!outputEnabled || !cmd) return;
    const action = parseAction(`${cmd.kind}:${cmd.name}`);
    if (!action || action.kind === 'app') return;
    if (!['down', 'up', 'tap'].includes(cmd.phase)) return;
    keys.send({ ...action, phase: cmd.phase });
  });

  ipcMain.on('sp:release-all', () => keys.releaseAll());

  ipcMain.handle('sp:export-session', async (_e, json) => {
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Save feature recording',
      defaultPath: `signalpad-session-${Date.now()}.json`,
      filters: [{ name: 'SignalPad session', extensions: ['json'] }],
    });
    if (canceled || !filePath) return null;
    fs.writeFileSync(filePath, json);
    return filePath;
  });

  ipcMain.handle('sp:import-session', async (_e, which) => {
    let filePath;
    if (which === 'sample') {
      filePath = path.join(ROOT, 'samples', 'demo-session.json');
      if (!fs.existsSync(filePath)) filePath = path.join(ROOT, 'samples', 'synthetic-session.json');
    } else {
      const res = await dialog.showOpenDialog(win, {
        title: 'Open feature recording',
        filters: [{ name: 'SignalPad session', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (res.canceled || !res.filePaths[0]) return null;
      filePath = res.filePaths[0];
    }
    return fs.readFileSync(filePath, 'utf8');
  });

  createWindow();
});

app.on('browser-window-blur', () => {
  // Keep sending keys to the game the person is playing (that is the point),
  // but never leave a key held down while focus jumps between windows.
  keys.releaseAll();
});

app.on('before-quit', () => keys.releaseAll());
app.on('window-all-closed', () => app.quit());
