import { create } from 'zustand';
import type { SubsonicServerInfo } from '../types/subsonic';

// ---------------------------------------------------------------------------
// Auto-DJ domain state — orthogonal to player/queue/library stores.
//
// The `playerStore` already owns a `crossfadeSeconds` field (3 s default,
// clamped to [0, 12]). That is the *manual* crossfade the user can dial via
// `CrossfadeControl`. `djStore.crossfadeDurationSec` is the *Auto-DJ* override:
// when Auto-DJ is on, this value drives the crossfade the Auto-DJ engine uses
// between tracks. They are intentionally separate so the manual control keeps
// working as the fallback when Auto-DJ is off.
//
// Range [5, 20] matches the spec (`dj-ui` requirement 3).
// ---------------------------------------------------------------------------

/** Inclusive lower bound for `crossfadeDurationSec`. Mirrors the spec. */
export const CROSSFADE_MIN_SEC = 5;
/** Inclusive upper bound for `crossfadeDurationSec`. Mirrors the spec. */
export const CROSSFADE_MAX_SEC = 20;
/** Default value for `crossfadeDurationSec` on first boot. */
export const DEFAULT_CROSSFADE_SEC = 10;

/** Aggregate record of the analysis bounds, kept for callers that prefer an
 *  object shape (e.g. iterating the range or rendering a help footer). */
export const DJ_CROSSFADE_BOUNDS = {
  min: CROSSFADE_MIN_SEC,
  max: CROSSFADE_MAX_SEC,
  default: DEFAULT_CROSSFADE_SEC,
} as const;

export interface AnalysisProgress {
  queueLength: number;
  processedCount: number;
  lastAnalyzed: { trackId: string; bpm: number; key: string } | null;
}

/** Patch accepted by `updateAnalysisProgress` — every field is optional so
 *  callers can merge in a single value at a time. */
export type DjAnalysisProgressPatch = Partial<AnalysisProgress>;

export interface DjState {
  isAutoDjEnabled: boolean;
  crossfadeDurationSec: number;
  analysisProgress: AnalysisProgress;
  serverInfo: SubsonicServerInfo | null;
  setAutoDj: (enabled: boolean) => void;
  setCrossfadeDuration: (sec: number) => void;
  setServerInfo: (info: SubsonicServerInfo | null) => void;
  updateAnalysisProgress: (delta: DjAnalysisProgressPatch) => void;
}

/** Clamp a number to the inclusive [min, max] range, returning the floor on NaN. */
function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

/** Structural equality for two `SubsonicServerInfo` values — used to skip
 *  Zustand `set()` when the payload hasn't actually changed. */
function sameServerInfo(
  a: SubsonicServerInfo | null,
  b: SubsonicServerInfo | null,
): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return a.port === b.port && a.url === b.url;
}

const EMPTY_PROGRESS: AnalysisProgress = {
  queueLength: 0,
  processedCount: 0,
  lastAnalyzed: null,
};

export const useDjStore = create<DjState>()((set) => ({
  isAutoDjEnabled: false,
  crossfadeDurationSec: DEFAULT_CROSSFADE_SEC,
  analysisProgress: { ...EMPTY_PROGRESS },
  serverInfo: null,

  setAutoDj(enabled) {
    set({ isAutoDjEnabled: enabled });
  },

  setCrossfadeDuration(sec) {
    set({
      crossfadeDurationSec: clamp(sec, CROSSFADE_MIN_SEC, CROSSFADE_MAX_SEC),
    });
  },

  setServerInfo(info) {
    // No-op when the payload is structurally identical — preserves the
    // `analysisProgress` object reference so consumers that depend on
    // referential equality (e.g. memoized selectors) don't re-render.
    const current = useDjStore.getState().serverInfo;
    if (sameServerInfo(current, info)) return;
    set({ serverInfo: info });
  },

  updateAnalysisProgress(delta) {
    set((prev) => ({
      analysisProgress: { ...prev.analysisProgress, ...delta },
    }));
  },
}));