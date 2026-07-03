import { create } from 'zustand';
import type { PlaybackState, RepeatMode } from '../types/ui';
import { queueSavePrefs } from '../services/userPrefs';

// ---------------------------------------------------------------------------
// Compatibility sub-state — narrow union strings, exactly as the design requires
// ---------------------------------------------------------------------------

export type CompatibilityFlac = 'unknown' | 'supported' | 'unsupported';
export type CompatibilityWebAudio = 'unknown' | 'supported' | 'unsupported';
export type CompatibilityDirectoryAccess = 'unknown' | 'supported' | 'fallback';

export interface PlayerCompatibility {
  flac: CompatibilityFlac;
  webAudio: CompatibilityWebAudio;
  directoryAccess: CompatibilityDirectoryAccess;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

const DEFAULT_COMPATIBILITY: PlayerCompatibility = {
  flac: 'unknown',
  webAudio: 'unknown',
  directoryAccess: 'unknown',
};

// ---------------------------------------------------------------------------
// Store interface — use `T | undefined` instead of `T?` for exactOptionalPropertyTypes
// ---------------------------------------------------------------------------

export interface PlayerStore {
  currentTrackId: string | undefined;
  playbackState: PlaybackState;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  repeatMode: RepeatMode;
  crossfadeSeconds: number;
  compatibility: PlayerCompatibility;
  error: string | undefined;
  analyserReady: boolean;

  setCurrentTrack: (trackId?: string) => void;
  setPlaybackState: (state: PlaybackState) => void;
  setPosition: (seconds: number) => void;
  setDuration: (seconds: number) => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  /** Loudness normalizer — when `true`, the AudioEngine routes the master
   *  signal through a soft-knee compressor so loud and quiet tracks play at
   *  similar perceived levels. */
  normalizeLoudness: boolean;
  setNormalizeLoudness: (enabled: boolean) => void;
  setPlaybackRate: (rate: number) => void;
  setRepeatMode: (mode: RepeatMode) => void;
  setCrossfadeSeconds: (seconds: number) => void;
  setCompatibility: (partial: Partial<PlayerCompatibility>) => void;
  setError: (error?: string) => void;
  setAnalyserReady: (ready: boolean) => void;
  resetPlayback: () => void;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Clamp a number to the inclusive [min, max] range. */
function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

// ---------------------------------------------------------------------------
// Volume / mute persistence — survives reloads and app restarts.
// ---------------------------------------------------------------------------

const VOLUME_KEY = 'player.volume';
const MUTED_KEY = 'player.muted';
const NORMALIZE_KEY = 'player.normalize';
const CROSSFADE_KEY = 'player.crossfade';
const REPEAT_KEY = 'player.repeat';
const DEFAULT_VOLUME = 0.85;

function loadVolume(): number {
  try {
    const raw = window.localStorage.getItem(VOLUME_KEY);
    if (raw === null) return DEFAULT_VOLUME;
    return clamp(parseFloat(raw), 0, 1);
  } catch {
    return DEFAULT_VOLUME;
  }
}

function loadMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTED_KEY) === 'true';
  } catch {
    return false;
  }
}

function loadBoolPref(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw === 'true';
  } catch {
    return fallback;
  }
}

function loadNumPref(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return fallback;
    const n = parseFloat(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}

function loadRepeat(): RepeatMode {
  try {
    const raw = window.localStorage.getItem(REPEAT_KEY);
    if (raw === 'off' || raw === 'all' || raw === 'one') return raw;
  } catch {
    /* ignore */
  }
  return 'off';
}

/** Persist a pref to localStorage AND queue a debounced server sync. */
function persist(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* storage unavailable — the value still applies for this session */
  }
  queueSavePrefs();
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const usePlayerStore = create<PlayerStore>((set) => ({
  // --- State ---
  currentTrackId: undefined,
  playbackState: 'idle',
  positionSeconds: 0,
  durationSeconds: 0,
  volume: loadVolume(),
  muted: loadMuted(),
  normalizeLoudness: loadBoolPref(NORMALIZE_KEY, false),
  playbackRate: 1,
  repeatMode: loadRepeat(),
  crossfadeSeconds: loadNumPref(CROSSFADE_KEY, 3),
  compatibility: { ...DEFAULT_COMPATIBILITY },
  error: undefined,
  analyserReady: false,

  // --- Actions ---

  setCurrentTrack(trackId) {
    set({ currentTrackId: trackId });
  },

  setPlaybackState(state) {
    set({ playbackState: state });
  },

  setPosition(seconds) {
    set({ positionSeconds: seconds });
  },

  setDuration(seconds) {
    set({ durationSeconds: seconds });
  },

  setVolume(volume) {
    const clamped = clamp(volume, 0, 1);
    persist(VOLUME_KEY, String(clamped));
    set({ volume: clamped });
  },

  setMuted(muted) {
    persist(MUTED_KEY, String(muted));
    set({ muted });
  },

  setNormalizeLoudness(enabled) {
    persist(NORMALIZE_KEY, String(enabled));
    set({ normalizeLoudness: enabled });
  },

  setPlaybackRate(rate) {
    set({ playbackRate: clamp(rate, 0.25, 4) });
  },

  setRepeatMode(mode) {
    persist(REPEAT_KEY, mode);
    set({ repeatMode: mode });
  },

  setCrossfadeSeconds(seconds) {
    const clamped = clamp(seconds, 0, 12);
    persist(CROSSFADE_KEY, String(clamped));
    set({ crossfadeSeconds: clamped });
  },

  setCompatibility(partial) {
    set((prev) => ({
      compatibility: { ...prev.compatibility, ...partial },
    }));
  },

  setError(error) {
    set({ error });
  },

  setAnalyserReady(ready) {
    set({ analyserReady: ready });
  },

  /**
   * Clear transport state (track, position, duration, error, playback state)
   * but preserve user preferences (volume / muted / playbackRate / repeatMode
   * / crossfadeSeconds) and capability state (compatibility / analyserReady).
   */
  resetPlayback() {
    set((prev) => ({
      currentTrackId: undefined,
      playbackState: 'idle',
      positionSeconds: 0,
      durationSeconds: 0,
      error: undefined,
      // Preserved
      volume: prev.volume,
      muted: prev.muted,
      playbackRate: prev.playbackRate,
      repeatMode: prev.repeatMode,
      crossfadeSeconds: prev.crossfadeSeconds,
      compatibility: prev.compatibility,
      analyserReady: prev.analyserReady,
    }));
  },
}));