import { create } from 'zustand';
import type { SubsonicServerInfo } from '../types/subsonic';
import type { CamelotCode } from '../services/analysis/camelot';
import { queueSavePrefs } from '../services/userPrefs';

// Per-user persistence (mirrored to the server by `userPrefs`). Auto-DJ + the
// Auto-DJ crossfade duration survive reloads and follow the user across devices.
const AUTODJ_KEY = 'dj.autoDj';
const DJ_CROSSFADE_KEY = 'dj.crossfade';

function persistPref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — value still applies this session */
  }
  queueSavePrefs();
}

function loadBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw === 'true';
  } catch {
    return fallback;
  }
}

function loadNum(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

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

/**
 * One entry in `analysisByPath`. The path key is the same value the Rust
 * analysis queue uses (`track_path`), so the Tauri `analysis:updated`
 * event payload can be merged verbatim once the `path → trackId`
 * projection is done at the bootstrap boundary.
 *
 * `camelot` is the *normalised* code (`8A`, `3B`, …); the raw `key`
 * (`Am`, `C#`, …) is kept alongside because some UI surfaces (the
 * `AnalysisStatus` panel) want to display the musical key as well.
 */
export interface AnalyzedTrackRecord {
  /** Analysed BPM (beats per minute). */
  bpm: number;
  /** Raw essentia key, sharp or flat spelling. Display only. */
  key: string;
  /** Camelot code (e.g. `8A`, `3B`). */
  camelot: CamelotCode;
  /** Seconds to the first beat (beat phase) for downbeat-aligned mixing. */
  beatOffset?: number;
  /** Seconds to the first loud beat (skips a quiet/spoken intro). */
  introStart?: number;
  /** Overall loudness/energy in `[0, 1]` for energy-aware selection. */
  energy?: number;
  /** Epoch milliseconds when this row was last updated. */
  analyzedAt: number;
}

export interface DjState {
  isAutoDjEnabled: boolean;
  crossfadeDurationSec: number;
  analysisProgress: AnalysisProgress;
  /** Per-track analysis results, keyed by track path. Populated by
   *  `recordAnalysis`; read by `AutoDjEngine` callers. */
  analysisByPath: Record<string, AnalyzedTrackRecord>;
  serverInfo: SubsonicServerInfo | null;
  setAutoDj: (enabled: boolean) => void;
  setCrossfadeDuration: (sec: number) => void;
  setServerInfo: (info: SubsonicServerInfo | null) => void;
  updateAnalysisProgress: (delta: DjAnalysisProgressPatch) => void;
  /** Merge one Tauri `analysis:updated` payload into `analysisByPath`. */
  recordAnalysis: (path: string, record: AnalyzedTrackRecord) => void;
  /** Drop a single analysis row (used when a track is removed from
   *  the library and we want to keep the map tidy). */
  forgetAnalysis: (path: string) => void;
  /** Drop every analysis row. Used on full library reset. */
  clearAnalysis: () => void;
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
  isAutoDjEnabled: loadBool(AUTODJ_KEY, false),
  crossfadeDurationSec: loadNum(DJ_CROSSFADE_KEY, DEFAULT_CROSSFADE_SEC),
  analysisProgress: { ...EMPTY_PROGRESS },
  analysisByPath: {},
  serverInfo: null,

  setAutoDj(enabled) {
    persistPref(AUTODJ_KEY, String(enabled));
    set({ isAutoDjEnabled: enabled });
  },

  setCrossfadeDuration(sec) {
    const clamped = clamp(sec, CROSSFADE_MIN_SEC, CROSSFADE_MAX_SEC);
    persistPref(DJ_CROSSFADE_KEY, String(clamped));
    set({ crossfadeDurationSec: clamped });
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

  recordAnalysis(path, record) {
    set((prev) => {
      const existing = prev.analysisByPath[path];
      // Short-circuit if structurally identical — preserves the
      // `analysisByPath` object reference so consumers that depend on
      // referential equality don't re-render.
      if (
        existing !== undefined &&
        existing.bpm === record.bpm &&
        existing.key === record.key &&
        existing.camelot === record.camelot &&
        existing.analyzedAt === record.analyzedAt
      ) {
        return prev;
      }
      return {
        analysisByPath: { ...prev.analysisByPath, [path]: record },
      };
    });
  },

  forgetAnalysis(path) {
    set((prev) => {
      if (prev.analysisByPath[path] === undefined) return prev;
      const next = { ...prev.analysisByPath };
      delete next[path];
      return { analysisByPath: next };
    });
  },

  clearAnalysis() {
    set((prev) => {
      if (Object.keys(prev.analysisByPath).length === 0) return prev;
      return { analysisByPath: {} };
    });
  },
}));