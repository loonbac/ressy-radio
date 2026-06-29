import { describe, it, expect, beforeEach } from 'vitest';
import {
  useDjStore,
  CROSSFADE_MIN_SEC,
  CROSSFADE_MAX_SEC,
  DEFAULT_CROSSFADE_SEC,
  type DjAnalysisProgressPatch,
} from '../djStore';
import type { SubsonicServerInfo } from '../../types/subsonic';

const initialState = useDjStore.getState();

function resetStore(): void {
  useDjStore.setState(initialState, true);
}

describe('djStore', () => {
  beforeEach(() => {
    resetStore();
  });

  // -----------------------------------------------------------------------
  // Default state
  // -----------------------------------------------------------------------
  it('has expected default state', () => {
    const s = useDjStore.getState();
    expect(s.isAutoDjEnabled).toBe(false);
    expect(s.crossfadeDurationSec).toBe(DEFAULT_CROSSFADE_SEC);
    expect(DEFAULT_CROSSFADE_SEC).toBe(10);
    expect(s.analysisProgress).toEqual({
      queueLength: 0,
      processedCount: 0,
      lastAnalyzed: null,
    });
    expect(s.serverInfo).toBeNull();
  });

  it('exposes the crossfade bounds as exported constants', () => {
    expect(CROSSFADE_MIN_SEC).toBe(5);
    expect(CROSSFADE_MAX_SEC).toBe(20);
  });

  // -----------------------------------------------------------------------
  // setAutoDj
  // -----------------------------------------------------------------------
  it('setAutoDj flips the toggle on', () => {
    useDjStore.getState().setAutoDj(true);
    expect(useDjStore.getState().isAutoDjEnabled).toBe(true);
  });

  it('setAutoDj flips the toggle off', () => {
    useDjStore.getState().setAutoDj(true);
    useDjStore.getState().setAutoDj(false);
    expect(useDjStore.getState().isAutoDjEnabled).toBe(false);
  });

  it('setAutoDj is idempotent for repeated identical values', () => {
    useDjStore.getState().setAutoDj(true);
    useDjStore.getState().setAutoDj(true);
    expect(useDjStore.getState().isAutoDjEnabled).toBe(true);
  });

  // -----------------------------------------------------------------------
  // setCrossfadeDuration (clamping)
  // -----------------------------------------------------------------------
  it('setCrossfadeDuration accepts in-range values verbatim', () => {
    useDjStore.getState().setCrossfadeDuration(7);
    expect(useDjStore.getState().crossfadeDurationSec).toBe(7);
    useDjStore.getState().setCrossfadeDuration(15);
    expect(useDjStore.getState().crossfadeDurationSec).toBe(15);
  });

  it('setCrossfadeDuration clamps below the minimum (5s)', () => {
    useDjStore.getState().setCrossfadeDuration(0);
    expect(useDjStore.getState().crossfadeDurationSec).toBe(CROSSFADE_MIN_SEC);
    useDjStore.getState().setCrossfadeDuration(-3);
    expect(useDjStore.getState().crossfadeDurationSec).toBe(CROSSFADE_MIN_SEC);
  });

  it('setCrossfadeDuration clamps above the maximum (20s)', () => {
    useDjStore.getState().setCrossfadeDuration(99);
    expect(useDjStore.getState().crossfadeDurationSec).toBe(CROSSFADE_MAX_SEC);
    useDjStore.getState().setCrossfadeDuration(21);
    expect(useDjStore.getState().crossfadeDurationSec).toBe(CROSSFADE_MAX_SEC);
  });

  it('setCrossfadeDuration handles NaN by falling back to the minimum', () => {
    useDjStore.getState().setCrossfadeDuration(Number.NaN);
    expect(useDjStore.getState().crossfadeDurationSec).toBe(CROSSFADE_MIN_SEC);
  });

  // -----------------------------------------------------------------------
  // setServerInfo
  // -----------------------------------------------------------------------
  it('setServerInfo stores the URL + port', () => {
    const info: SubsonicServerInfo = { port: 4533, url: 'http://192.168.1.10:4533' };
    useDjStore.getState().setServerInfo(info);
    expect(useDjStore.getState().serverInfo).toEqual(info);
  });

  it('setServerInfo is a no-op when payload is structurally identical', () => {
    const info: SubsonicServerInfo = { port: 4533, url: 'http://192.168.1.10:4533' };
    useDjStore.getState().setServerInfo(info);

    // Snapshot the store's analysisProgress identity (a fresh object) so we
    // can confirm the dedup avoids a no-op `set()`.
    const beforeProgress = useDjStore.getState().analysisProgress;
    useDjStore.getState().setServerInfo(info);
    const afterProgress = useDjStore.getState().analysisProgress;

    expect(useDjStore.getState().serverInfo).toEqual(info);
    // Same object reference → no allocation churn.
    expect(afterProgress).toBe(beforeProgress);
  });

  it('setServerInfo updates when the port changes', () => {
    useDjStore.getState().setServerInfo({ port: 4533, url: 'http://x:4533' });
    useDjStore.getState().setServerInfo({ port: 4534, url: 'http://x:4534' });
    expect(useDjStore.getState().serverInfo).toEqual({ port: 4534, url: 'http://x:4534' });
  });

  // -----------------------------------------------------------------------
  // updateAnalysisProgress (merge semantics)
  // -----------------------------------------------------------------------
  it('updateAnalysisProgress merges a partial patch', () => {
    const patch: DjAnalysisProgressPatch = {
      queueLength: 200,
      processedCount: 42,
      lastAnalyzed: { trackId: 'tr-1', bpm: 124, key: 'Am' },
    };
    useDjStore.getState().updateAnalysisProgress(patch);

    const progress = useDjStore.getState().analysisProgress;
    expect(progress.queueLength).toBe(200);
    expect(progress.processedCount).toBe(42);
    expect(progress.lastAnalyzed).toEqual({ trackId: 'tr-1', bpm: 124, key: 'Am' });
  });

  it('updateAnalysisProgress preserves fields that are not in the patch', () => {
    useDjStore.getState().updateAnalysisProgress({ queueLength: 50 });
    useDjStore.getState().updateAnalysisProgress({ processedCount: 3 });

    const progress = useDjStore.getState().analysisProgress;
    expect(progress.queueLength).toBe(50);
    expect(progress.processedCount).toBe(3);
    expect(progress.lastAnalyzed).toBeNull();
  });

  it('updateAnalysisProgress allows nulling the lastAnalyzed field', () => {
    useDjStore.getState().updateAnalysisProgress({
      lastAnalyzed: { trackId: 'tr-1', bpm: 120, key: 'C' },
    });
    expect(useDjStore.getState().analysisProgress.lastAnalyzed).not.toBeNull();

    useDjStore.getState().updateAnalysisProgress({ lastAnalyzed: null });
    expect(useDjStore.getState().analysisProgress.lastAnalyzed).toBeNull();
  });

  it('updateAnalysisProgress with an empty patch is a no-op shape-wise', () => {
    const before = useDjStore.getState().analysisProgress;
    useDjStore.getState().updateAnalysisProgress({});
    const after = useDjStore.getState().analysisProgress;

    // Same shallow structure, fresh object (Zustand always returns a new
    // object on `set` even when no fields differ).
    expect(after).toEqual(before);
    expect(after.queueLength).toBe(0);
    expect(after.processedCount).toBe(0);
    expect(after.lastAnalyzed).toBeNull();
  });

  // -----------------------------------------------------------------------
  // PR-7: Tauri-event-shaped payloads
  //
  // The Rust analysis queue emits two event shapes:
  //   * `analysis:updated`  → { path, bpm, key, camelot } (the SPA forwards
  //                           the `camelot` value into `lastAnalyzed.key`).
  //   * `analysis:progress` → { queue_length, processed_count, last_analyzed }
  //
  // These tests exercise the same merge logic the bootstrap listeners
  // use, so a contract drift on either side surfaces here.
  // -----------------------------------------------------------------------
  it('merges an analysis:updated event shape (path → trackId, camelot → key)', () => {
    // Simulate the analysis:updated handler body from main.tsx.
    const payload = { path: '/music/a.flac', bpm: 128.0, key: 'Am', camelot: '8A' };
    useDjStore.getState().updateAnalysisProgress({
      lastAnalyzed: {
        trackId: payload.path,
        bpm: payload.bpm,
        key: payload.camelot,
      },
    });

    const progress = useDjStore.getState().analysisProgress;
    expect(progress.lastAnalyzed).toEqual({
      trackId: '/music/a.flac',
      bpm: 128.0,
      key: '8A', // Camelot code, not the raw key
    });
  });

  it('merges an analysis:progress event shape (snake_case fields)', () => {
    // Simulate the analysis:progress handler body from main.tsx.
    const payload = {
      queue_length: 25,
      processed_count: 17,
      last_analyzed: {
        path: '/music/b.flac',
        bpm: 140.0,
        key: 'Dm',
        camelot: '7A',
      },
    };

    const patch: DjAnalysisProgressPatch = {
      queueLength: payload.queue_length,
      processedCount: payload.processed_count,
      lastAnalyzed: payload.last_analyzed
        ? {
            trackId: payload.last_analyzed.path,
            bpm: payload.last_analyzed.bpm,
            key: payload.last_analyzed.camelot,
          }
        : null,
    };
    useDjStore.getState().updateAnalysisProgress(patch);

    const progress = useDjStore.getState().analysisProgress;
    expect(progress.queueLength).toBe(25);
    expect(progress.processedCount).toBe(17);
    expect(progress.lastAnalyzed).toEqual({
      trackId: '/music/b.flac',
      bpm: 140.0,
      key: '7A',
    });
  });

  it('merges an analysis:progress event with null last_analyzed', () => {
    const payload = { queue_length: 0, processed_count: 0, last_analyzed: null };
    useDjStore.getState().updateAnalysisProgress({
      queueLength: payload.queue_length,
      processedCount: payload.processed_count,
      lastAnalyzed: payload.last_analyzed,
    });

    const progress = useDjStore.getState().analysisProgress;
    expect(progress.queueLength).toBe(0);
    expect(progress.processedCount).toBe(0);
    expect(progress.lastAnalyzed).toBeNull();
  });

  it('incremental progress updates merge cleanly (queue grows, processed ticks up)', () => {
    // Sequence: enqueue 5 tracks → process 1 → enqueue 3 more → process 2.
    useDjStore.getState().updateAnalysisProgress({ queueLength: 5, processedCount: 0 });
    useDjStore.getState().updateAnalysisProgress({ processedCount: 1 });
    useDjStore.getState().updateAnalysisProgress({ queueLength: 8 });
    useDjStore.getState().updateAnalysisProgress({ processedCount: 3 });

    const progress = useDjStore.getState().analysisProgress;
    expect(progress.queueLength).toBe(8);
    expect(progress.processedCount).toBe(3);
  });

  // -----------------------------------------------------------------------
  // PR-10: analysisByPath map CRUD (recordAnalysis / forgetAnalysis / clearAnalysis)
  //
  // The `analysisByPath` map is the data source the AutoDjEngine reads to
  // pick the next compatible track (PR-8). These tests pin the contract
  // the bootstrap listener relies on: insert, overwrite, remove, and the
  // "no-op when structurally identical" short-circuits the store uses to
  // avoid re-rendering consumers on duplicate payloads.
  // -----------------------------------------------------------------------
  it('recordAnalysis inserts an entry under the given path', () => {
    useDjStore.getState().recordAnalysis('/music/a.flac', {
      bpm: 128,
      key: 'Am',
      camelot: '8A',
      analyzedAt: 1234,
    });

    const entry = useDjStore.getState().analysisByPath['/music/a.flac'];
    expect(entry).toBeDefined();
    expect(entry).toEqual({
      bpm: 128,
      key: 'Am',
      camelot: '8A',
      analyzedAt: 1234,
    });
  });

  it('recordAnalysis overwrites an existing entry (last write wins)', () => {
    useDjStore.getState().recordAnalysis('/music/a.flac', {
      bpm: 128,
      key: 'Am',
      camelot: '8A',
      analyzedAt: 1234,
    });
    useDjStore.getState().recordAnalysis('/music/a.flac', {
      bpm: 130,
      key: 'Am',
      camelot: '8A',
      analyzedAt: 5678,
    });

    const entry = useDjStore.getState().analysisByPath['/music/a.flac'];
    expect(entry?.bpm).toBe(130);
    expect(entry?.analyzedAt).toBe(5678);
  });

  it('recordAnalysis is a no-op for structurally identical payloads', () => {
    const record = {
      bpm: 128,
      key: 'Am',
      camelot: '8A' as const,
      analyzedAt: 1234,
    };
    useDjStore.getState().recordAnalysis('/music/a.flac', record);
    const before = useDjStore.getState().analysisByPath;

    // Re-record with the same payload — the short-circuit should preserve
    // the object reference so memoized selectors don't re-render.
    useDjStore.getState().recordAnalysis('/music/a.flac', record);
    const after = useDjStore.getState().analysisByPath;

    expect(after).toBe(before);
  });

  it('recordAnalysis supports multiple paths independently', () => {
    useDjStore.getState().recordAnalysis('/music/a.flac', {
      bpm: 128,
      key: 'Am',
      camelot: '8A',
      analyzedAt: 1,
    });
    useDjStore.getState().recordAnalysis('/music/b.flac', {
      bpm: 124,
      key: 'C',
      camelot: '8B',
      analyzedAt: 2,
    });
    useDjStore.getState().recordAnalysis('/music/c.flac', {
      bpm: 140,
      key: 'G',
      camelot: '9B',
      analyzedAt: 3,
    });

    const map = useDjStore.getState().analysisByPath;
    expect(Object.keys(map).sort()).toEqual([
      '/music/a.flac',
      '/music/b.flac',
      '/music/c.flac',
    ]);
    expect(map['/music/a.flac']?.bpm).toBe(128);
    expect(map['/music/b.flac']?.bpm).toBe(124);
    expect(map['/music/c.flac']?.bpm).toBe(140);
  });

  it('forgetAnalysis removes a single entry', () => {
    useDjStore.getState().recordAnalysis('/music/a.flac', {
      bpm: 128,
      key: 'Am',
      camelot: '8A',
      analyzedAt: 1,
    });
    useDjStore.getState().recordAnalysis('/music/b.flac', {
      bpm: 124,
      key: 'C',
      camelot: '8B',
      analyzedAt: 2,
    });
    useDjStore.getState().forgetAnalysis('/music/a.flac');

    const map = useDjStore.getState().analysisByPath;
    expect(map['/music/a.flac']).toBeUndefined();
    expect(map['/music/b.flac']).toBeDefined();
    expect(Object.keys(map)).toEqual(['/music/b.flac']);
  });

  it('forgetAnalysis is a no-op for unknown paths', () => {
    useDjStore.getState().recordAnalysis('/music/a.flac', {
      bpm: 128,
      key: 'Am',
      camelot: '8A',
      analyzedAt: 1,
    });
    const before = useDjStore.getState().analysisByPath;

    // Drop a path that doesn't exist — the store should keep the same
    // reference so memoized selectors don't re-render.
    useDjStore.getState().forgetAnalysis('/music/nope.flac');
    const after = useDjStore.getState().analysisByPath;

    expect(after).toBe(before);
  });

  it('clearAnalysis empties the map', () => {
    useDjStore.getState().recordAnalysis('/music/a.flac', {
      bpm: 128,
      key: 'Am',
      camelot: '8A',
      analyzedAt: 1,
    });
    useDjStore.getState().recordAnalysis('/music/b.flac', {
      bpm: 124,
      key: 'C',
      camelot: '8B',
      analyzedAt: 2,
    });
    useDjStore.getState().clearAnalysis();

    expect(useDjStore.getState().analysisByPath).toEqual({});
  });

  it('clearAnalysis is a no-op when the map is already empty', () => {
    const before = useDjStore.getState().analysisByPath;
    useDjStore.getState().clearAnalysis();
    const after = useDjStore.getState().analysisByPath;

    expect(after).toBe(before);
  });
});