'use strict';

// Bundled by esbuild into dist/preload.js (sandboxed preloads cannot load
// node_modules at runtime).
require('@smartspectra/node-sdk/preload');

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('signalpad', {
  config: () => ipcRenderer.invoke('sp:config'),
  save: (data) => ipcRenderer.invoke('sp:save', data),
  forget: () => ipcRenderer.invoke('sp:forget'),
  setOutputEnabled: (on) => ipcRenderer.invoke('sp:output-enable', on),
  output: (cmd) => ipcRenderer.send('sp:output', cmd),
  releaseAll: () => ipcRenderer.send('sp:release-all'),
  exportSession: (json) => ipcRenderer.invoke('sp:export-session', json),
  importSession: (which) => ipcRenderer.invoke('sp:import-session', which),
});
