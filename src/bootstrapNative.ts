import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { invoke } from '@tauri-apps/api/core';
import { useDjStore } from './stores/djStore';
import type { SubsonicServerInfo } from './types/subsonic';

/**
 * Native (Tauri desktop) bootstraps: subscribe to the Rust server's events and
 * read initial state into `djStore`. These are no-ops in a plain browser (the
 * `radio.*` web app) because `listen`/`invoke` throw outside the Tauri WebView
 * — every call is guarded so app boot is never blocked.
 *
 * Extracted from `main.tsx` so the stores it touches only evaluate AFTER
 * `hydratePrefsFromServer()` has seeded `localStorage`.
 */

function infoFromPort(port: number | null): SubsonicServerInfo | null {
  if (typeof port !== 'number') return null;
  return { port, url: `http://localhost:${port}` };
}

async function bootstrapSubsonic(): Promise<void> {
  if (import.meta.env.VITE_ENABLE_SUBSONIC === 'false') {
    console.info('[subsonic] disabled by VITE_ENABLE_SUBSONIC=false');
    return;
  }
  let unlisten: UnlistenFn | undefined;
  try {
    unlisten = await listen<SubsonicServerInfo>('subsonic:ready', (event) => {
      console.info(`[subsonic] server ready on ${event.payload.url}`, event.payload);
      useDjStore.getState().setServerInfo(event.payload);
    });
  } catch (err) {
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
  void unlisten;
}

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

async function bootstrapAnalysis(): Promise<void> {
  if (import.meta.env.VITE_ENABLE_AUTO_DJ === 'false') {
    console.info('[analysis] disabled by VITE_ENABLE_AUTO_DJ=false');
    return;
  }
  try {
    await listen<{ path: string; bpm: number; key: string; camelot: string }>(
      'analysis:updated',
      (event) => {
        useDjStore.getState().updateAnalysisProgress({
          lastAnalyzed: {
            trackId: event.payload.path,
            bpm: event.payload.bpm,
            key: event.payload.camelot,
          },
        });
      },
    );
  } catch (err) {
    console.warn('[analysis] failed to subscribe to analysis:updated', err);
  }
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
      } = { queueLength: queue_length, processedCount: processed_count };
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

/** Run all native bootstraps (Tauri desktop only; no-op in a plain browser). */
export function bootstrapNative(): void {
  // Outside the Tauri WebView (the radio.* web app) `listen`/`invoke` can only
  // throw — skip entirely so the browser console stays clean.
  if (!('__TAURI_INTERNALS__' in window)) return;
  void bootstrapSubsonic();
  void bootstrapAutoDj();
  void bootstrapAnalysis();
}
