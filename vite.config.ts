/// <reference types="vitest" />
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';
import topLevelAwait from 'vite-plugin-top-level-await';

// Bake the current app version (from public/version.json — the single source,
// also served at /version.json) into the bundle so the running SPA can compare
// its own version against the deployed one and prompt an auto-update.
const APP_VERSION: string = (() => {
  try {
    return JSON.parse(readFileSync(new URL('./public/version.json', import.meta.url), 'utf8'))
      .version;
  } catch {
    return '0.0.0';
  }
})();

// Tauri-aware Vite config.
// - clearScreen: false keeps Cargo's build output visible during `tauri dev`.
// - envPrefix includes TAURI_* so the shell can pass config into the SPA.
// - server.strictPort + host='localhost' prevent the dev server from drifting
//   to a different port (which would break tauri.conf.json devUrl) or
//   binding to LAN (Subsonic traffic flows through Tauri on :4533, not Vite).
//
// PR-6: register `vite-plugin-wasm` + `vite-plugin-top-level-await` so the
// essentia.js WASM worker can ship its .wasm binary and use top-level
// `await` in module workers. The order is reactive (react plugin last) but
// WASM support must come first so file:// imports of .wasm resolve.
export default defineConfig({
  plugins: [wasm(), topLevelAwait(), react()],
  define: {
    __APP_VERSION__: JSON.stringify(APP_VERSION),
  },
  clearScreen: false,
  envPrefix: ['VITE_', 'TAURI_'],
  server: {
    port: 5173,
    strictPort: true,
    host: 'localhost',
  },
  build: {
    target: 'es2022',
  },
  optimizeDeps: {
    include: ['music-metadata', 'zustand'],
    // PR-6: essentia.js' entry resolves to a chain of dynamic imports; let
    // Vite pre-bundle so the dev server starts the WASM init immediately.
    exclude: ['essentia.js'],
  },
  worker: {
    format: 'es',
    plugins: () => [wasm(), topLevelAwait()],
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
    passWithNoTests: true,
    // Cap parallelism so the jsdom workers don't exhaust RAM. With 1 fork per
    // CPU core (the default) the suite spawned ~11 node processes, each loading
    // jsdom, which triggered the kernel OOM killer and froze the desktop
    // (it killed dbus/pipewire). 4 forks keeps tests fast without OOM.
    pool: 'forks',
    poolOptions: {
      forks: { maxForks: 4, minForks: 1 },
    },
    // jsdom does not expose `localStorage` for opaque origins; provide an
    // explicit URL so the storage object is wired up. Tests that need it
    // (e.g. i18n locale persistence) can use it without per-test stubs.
    environmentOptions: {
      jsdom: {
        url: 'http://localhost:5173',
      },
    },
  },
});
