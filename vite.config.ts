/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tauri-aware Vite config.
// - clearScreen: false keeps Cargo's build output visible during `tauri dev`.
// - envPrefix includes TAURI_* so the shell can pass config into the SPA.
// - server.strictPort + host='localhost' prevent the dev server from drifting
//   to a different port (which would break tauri.conf.json devUrl) or
//   binding to LAN (Subsonic traffic flows through Tauri on :4533, not Vite).
export default defineConfig({
  plugins: [react()],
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
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true,
    passWithNoTests: true,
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
