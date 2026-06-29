import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import App from './App';
import { I18nProvider } from './i18n/I18nProvider';
import { useDjStore } from './stores/djStore';
import type { SubsonicServerInfo } from './types/subsonic';
import './styles/global.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in document');
}

/**
 * Build a `SubsonicServerInfo` payload from a raw port number. The Rust
 * `get_subsonic_port` Tauri command returns the bound port (or `null`
 * before the server is up); we synthesize a localhost URL for it. The
 * production `subsonic:ready` event carries both the port and a
 * pre-resolved URL from the Rust side (it knows the LAN IP via the
 * fallback loop in `bind_with_fallback`), so the URL it ships is
 * canonical and we trust it directly.
 */
function infoFromPort(port: number | null): SubsonicServerInfo | null {
  if (typeof port !== 'number') return null;
  return { port, url: `http://localhost:${port}` };
}

/**
 * Wire the SPA to the Rust Subsonic server and push its state into
 * `djStore` so the DJ UI surfaces (toggle, QR panel, crossfade preview)
 * can render with up-to-date data.
 *
 * PR-2: logs the URL on startup.
 * PR-4: adds the Auto-DJ event listener + initial-state read.
 * PR-5: forwards the resolved URL into `djStore.setServerInfo(...)` so
 *        `QrServerPanel` (rendered by `DjSidebarSection`) can show the
 *        QR + literal URL without any direct Tauri calls of its own.
 *
 * Feature-flagged via `VITE_ENABLE_SUBSONIC` so we can disable the server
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
      // Push the resolved URL + port into the djStore so the QR panel can
      // render immediately. The store dedups structurally identical
      // payloads, so a re-emit of the same ready event is a no-op.
      useDjStore.getState().setServerInfo(event.payload);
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
      useDjStore.getState().setServerInfo(infoFromPort(port));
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
 * Bootstrap the Auto-DJ state — listen for `dj:auto-dj-changed` events
 * emitted by the Rust server's `setAutoDj.view` handler whenever a phone
 * client toggles Auto-DJ, and read the initial state via
 * `get_auto_dj_enabled` so the djStore starts in sync with the server.
 *
 * Both paths route into `djStore.setAutoDj(...)` so the desktop toggle
 * reflects a phone-initiated change exactly as a local click would.
 *
 * Feature-flagged via `VITE_ENABLE_AUTO_DJ` so the SPA can boot without
 * the Auto-DJ surface in builds where it's disabled.
 */
async function bootstrapAutoDj(): Promise<void> {
  if (import.meta.env.VITE_ENABLE_AUTO_DJ === 'false') {
    console.info('[auto-dj] disabled by VITE_ENABLE_AUTO_DJ=false');
    return;
  }

  try {
    await listen<{ enabled: boolean }>('dj:auto-dj-changed', (event) => {
      console.info('[auto-dj] changed', event.payload);
      useDjStore.getState().setAutoDj(event.payload.enabled);
    });
  } catch (err) {
    console.warn('[auto-dj] failed to subscribe to dj:auto-dj-changed', err);
  }

  try {
    const initial = await invoke<boolean>('get_auto_dj_enabled');
    console.info(`[auto-dj] initial state: enabled=${initial}`);
    useDjStore.getState().setAutoDj(initial);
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
