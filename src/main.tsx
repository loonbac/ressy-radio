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
 * Wire the SPA to the Rust Subsonic server. PR-2 only logs the URL on
 * startup; PR-5 will mount the QR + manual IP:port UI.
 *
 * Feature-flagged via VITE_ENABLE_SUBSONIC so we can disable the server
 * during early production rollouts. Default: enabled.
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

void bootstrapSubsonic();

createRoot(rootElement).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
