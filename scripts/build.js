'use strict';

// Bundles the renderer and the preload. The main process runs unbundled.
const path = require('node:path');
const esbuild = require('esbuild');

const root = path.join(__dirname, '..');
const watch = process.argv.includes('--watch');

const common = { bundle: true, logLevel: 'info', sourcemap: true, absWorkingDir: root };

const builds = [
  {
    ...common,
    entryPoints: ['src/renderer/app.js'],
    outfile: 'dist/renderer.js',
    platform: 'browser',
    format: 'iife',
    target: 'chrome120',
  },
  {
    ...common,
    entryPoints: ['src/preload/preload.js'],
    outfile: 'dist/preload.js',
    platform: 'node',
    format: 'cjs',
    target: 'node20',
    external: ['electron'],
  },
];

(async () => {
  if (watch) {
    for (const b of builds) await (await esbuild.context(b)).watch();
  } else {
    await Promise.all(builds.map((b) => esbuild.build(b)));
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
