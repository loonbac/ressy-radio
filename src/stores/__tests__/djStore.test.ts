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
});