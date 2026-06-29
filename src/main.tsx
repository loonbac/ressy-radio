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

/**
 * PR-7: Bootstrap the analysis progress channel — listen for the two
 * Tauri events emitted by the SQLite-backed background queue
 * (`analysis:updated` per-track, `analysis:progress` snapshots) and
 * forward them into `djStore.updateAnalysisProgress(...)` so the
 * `AnalysisStatus` panel renders with up-to-date data.
 *
 * Also reads the initial snapshot via `get_analysis_progress` so the
 * panel starts in sync with the backend on app boot.
 *
 * Feature-flagged via `VITE_ENABLE_AUTO_DJ` (analysis is part of the
 * Auto-DJ surface — disabling Auto-DJ also disables analysis events).
 */
async function bootstrapAnalysis(): Promise<void> {
  if (import.meta.env.VITE_ENABLE_AUTO_DJ === 'false') {
    console.info('[analysis] disabled by VITE_ENABLE_AUTO_DJ=false');
    return;
  }

  // Per-track event — fires once per completed analysis.
  try {
    await listen<{ path: string; bpm: number; key: string; camelot: string }>(
      'analysis:updated',
      (event) => {
        console.info('[analysis] updated', event.payload);
        useDjStore.getState().updateAnalysisProgress({
          lastAnalyzed: {
            trackId: event.payload.path,
            bpm: event.payload.bpm,
            key: event.payload.camelot, // djStore.lastAnalyzed.key holds the Camelot code
          },
        });
      },
    );
  } catch (err) {
    console.warn('[analysis] failed to subscribe to analysis:updated', err);
  }

  // Snapshot event — fires after each `analyze_track` /
  // `process_analysis_queue` invocation. Carries queue length +
  // processed count so the UI can render a progress bar.
  try {
    await listen<{
      queue_length: number;
      processed_count: number;
      last_analyzed: { path: string; bpm: number; key: string; camelot: string } | null;
    }>('analysis:progress', (event) => {
      const { queue_length, processed_count, last_analyzed } = event.payload;
      const patch: {
        queueLength: number;
        processedCount: number;
        lastAnalyzed?: { trackId: string; bpm: number; key: string };
      } = {
        queueLength: queue_length,
        processedCount: processed_count,
      };
      if (last_analyzed) {
        patch.lastAnalyzed = {
          trackId: last_analyzed.path,
          bpm: last_analyzed.bpm,
          key: last_analyzed.camelot,
        };
      }
      useDjStore.getState().updateAnalysisProgress(patch);
    });
  } catch (err) {
    console.warn('[analysis] failed to subscribe to analysis:progress', err);
  }

  // Initial snapshot — read once at boot so the panel renders even
  // before any new analysis completes.
  try {
    const initial = await invoke<{
      queue_length: number;
      processed_count: number;
      last_analyzed: { path: string; bpm: number; key: string; camelot: string } | null;
    }>('get_analysis_progress');
    useDjStore.getState().updateAnalysisProgress({
      queueLength: initial.queue_length,
      processedCount: initial.processed_count,
      lastAnalyzed: initial.last_analyzed
        ? {
            trackId: initial.last_analyzed.path,
            bpm: initial.last_analyzed.bpm,
            key: initial.last_analyzed.camelot,
          }
        : null,
    });
  } catch (err) {
    console.warn('[analysis] get_analysis_progress failed', err);
  }
}

void bootstrapSubsonic();
void bootstrapAutoDj();
void bootstrapAnalysis();

createRoot(rootElement).render(
  <StrictMode>
    <I18nProvider>
      <App />
    </I18nProvider>
  </StrictMode>,
);
