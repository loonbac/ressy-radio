import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import App from './App';
import { I18nProvider } from './i18n/I18nProvider';
import type { SubsonicServerInfo } from './types/subsonic';
import './styles/global.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in document');
}

/**
 * Wire the SPA to the Rust Subsonic server. PR-2 logs the URL on
 * startup; PR-4 adds the Auto-DJ event listener and initial-state read
 * (the actual djStore wiring lands in PR-5; for PR-4 we just establish
 * the event flow so the contract is exercised end-to-end).
 *
 * Feature-flagged via VITE_ENABLE_SUBSONIC so we can disable the server
 * during early production rollouts. Default: enabled.
 *
 * VITE_ENABLE_AUTO_DJ gates the Auto-DJ-related listeners so the SPA
 * can boot without the Auto-DJ surface in builds where it's disabled.
 */
async function bootstrapSubsonic(): Promise<void> {
  if (import.meta.env.VITE_ENABLE_SUBSONIC === 'false') {
    console.info('[subsonic] disabled by VITE_ENABLE_SUBSONIC=false');
    return;
  }

  let unlisten: UnlistenFn | undefined;
  try {
    unlisten = await listen<SubsonicServerInfo>('subsonic:ready', (event) => {
      console.info(
        `[subsonic] server ready on ${event.payload.url}`,
        event.payload,
      );
    });
  } catch (err) {
    // listen() can fail outside the Tauri WebView (unit tests, plain
    // browser preview). Surface but don't block app boot.
    console.warn('[subsonic] failed to subscribe to subsonic:ready', err);
  }

  try {
    const port = await invoke<number | null>('get_subsonic_port');
    if (typeof port === 'number') {
      console.info(`[subsonic] server ready on http://localhost:${port}`);
    } else {
      console.info('[subsonic] server not yet ready (no port)');
    }
  } catch (err) {
    console.warn('[subsonic] get_subsonic_port failed', err);
  }

  // unlisten is intentionally not disposed — the listener lives for the
  // lifetime of the page.
  void unlisten;
}

/**
 * PR-4: bootstrap the Auto-DJ feature flag.
 *
 * Listens for `dj:auto-dj-changed` events emitted by the Rust server's
 * `setAutoDj.view` handler whenever a phone client toggles Auto-DJ.
 * Also reads the initial state via `get_auto_dj_enabled` so the djStore
 * (wired in PR-5) starts in sync with the server.
 *
 * For PR-4 the listener only logs — the djStore wiring that will
 * react to this event lands in PR-5 (`djStore.setAutoDj(...)`).
 */
async function bootstrapAutoDj(): Promise<void> {
  if (import.meta.env.VITE_ENABLE_AUTO_DJ === 'false') {
    console.info('[auto-dj] disabled by VITE_ENABLE_AUTO_DJ=false');
    return;
  }

  try {
    await listen<{ enabled: boolean }>('dj:auto-dj-changed', (event) => {
      console.info('[auto-dj] changed', event.payload);
      // PR-5 will replace this console.info with a call to
      // djStore.setAutoDj(event.payload.enabled, 'subsonic') so the
      // local toggle reflects the phone's action.
    });
  } catch (err) {
    console.warn('[auto-dj] failed to subscribe to dj:auto-dj-changed', err);
  }

  try {
    const initial = await invoke<boolean>('get_auto_dj_enabled');
    console.info(`[auto-dj] initial state: enabled=${initial}`);
    // PR-5 will replace this with djStore.getState().setAutoDj(initial, 'subsonic').
  } catch (err) {
    console.warn('[auto-dj] get_auto_dj_enabled failed', err);
  }
}

void bootstrapSubsonic();
void bootstrapAutoDj();

createRoot(rootElement).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
