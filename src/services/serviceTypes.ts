import type { FileRef } from '../types/music';

// ---------------------------------------------------------------------------
// CapabilityService surface
// ---------------------------------------------------------------------------

/**
 * Shape returned by `CapabilityService.detect()`. Each field maps to a
 * concrete browser feature gate; consumers (SourcePicker, AudioEngine, CRT
 * components) read this once at startup and react accordingly.
 *
 * Note: `flac` reflects whether the `<audio>` element advertises FLAC support
 * via `canPlayType`. It is *necessary but not sufficient* — the audio element
 * may still fail to decode certain FLAC bit depths or sample rates at runtime.
 * The runtime decode is owned by the AudioEngine / browser; this flag is the
 * cheap static check used to drive UI fallback copy and capability messaging.
 */
export interface BrowserCapabilities {
  /** Whether the platform can decode FLAC in an HTMLAudioElement. */
  flac: boolean;
  /** Whether the Web Audio API is available (`window.AudioContext`). */
  webAudio: boolean;
  /** Whether `window.showDirectoryPicker` is available. */
  directoryPicker: boolean;
  /** Whether `<input type="file" webkitdirectory>` is supported. */
  webkitDirectoryInput: boolean;
  /** Whether the user has requested reduced motion in their OS settings. */
  reducedMotion: boolean;
}

/**
 * What `FileScanner` needs to know to pick a folder-selection strategy.
 * Mirrors the relevant slice of `BrowserCapabilities` plus a `fallbackFileInput`
 * boolean that is always `true` in a browser environment (the `<input type="file">`
 * fallback path is the last-resort mechanism).
 */
export interface DirectoryCapability {
  showDirectoryPicker: boolean;
  webkitDirectory: boolean;
  fallbackFileInput: boolean;
}

// ---------------------------------------------------------------------------
// FileScanner surface
// ---------------------------------------------------------------------------

/**
 * Callbacks fired during `FileScanner.scan()`. All callbacks are optional;
 * the scanner yields `FileRef`s as soon as they are discovered regardless of
 * whether callbacks are wired up.
 */
export interface ScanCallbacks {
  /**
   * Called once per file yielded by the scan. `count` is the number of files
   * discovered so far in this scan (or `1` for the per-file yield mode used
   * by the file-list branch — see the implementation for the exact contract).
   * `currentPath` is the relative path of the file just discovered.
   */
  onDiscovered?: (count: number, currentPath: string) => void;
  /**
   * Called when a file is skipped because its extension was not `.flac`.
   * Path is the relative path of the skipped entry; reason is the human-readable
   * reason (e.g. "not a .flac file"). Recurses through subdirectories, so a
   * deeply-nested `.mp3` still surfaces here.
   */
  onSkipped?: (path: string, reason: string) => void;
}

// ---------------------------------------------------------------------------
// AudioEngine surface (PR-3c)
// ---------------------------------------------------------------------------

/** Playback options accepted by `AudioEngine.play` and `AudioEngine.crossfadeTo`. */
export interface PlaybackOptions {
  /** Initial volume in `[0, 1]`. Defaults to the engine's last-set volume. */
  volume?: number;
  /** Playback rate in `[0.25, 4]`. Defaults to the engine's last-set rate. */
  playbackRate?: number;
  /** Crossfade duration in `[0, 12]` seconds. Defaults to the engine's last-set value. */
  crossfadeSeconds?: number;
  /**
   * Auto-DJ only: when `true`, `crossfadeTo` runs a DJ-style bass swap during
   * the blend (kill the incoming lows until the swap point, then swap them in
   * as the outgoing lows are cut) so two basslines never stack into mud.
   */
  bassSwap?: boolean;
  /**
   * Auto-DJ only: start the incoming track at this position (seconds) instead
   * of 0 — used to skip a quiet/spoken intro and begin the mix on the incoming
   * track's first downbeat, beat-aligned to the outgoing track.
   */
  startAtSec?: number;
}

/**
 * Payload of the `onTrackEnding` event. Fires once when the currently
 * playing track is within `leadTimeSeconds` of its end, so the
 * `playerController` has time to schedule an Auto-DJ crossfade.
 *
 * `remainingSeconds` is the live remaining time captured at the
 * moment the event was emitted (so listeners can render an accurate
 * "track ending in N s" UI without re-deriving it). `leadTimeSeconds`
 * is the configured lead time at the moment of emission.
 */
export interface TrackEndingPayload {
  /** Track id of the OUTGOING track (the one approaching its end). */
  trackId: string | null;
  /** Seconds of playback left at the moment the event fired. */
  remainingSeconds: number;
  /** The lead time the engine was configured with when the event fired. */
  leadTimeSeconds: number;
}

/**
 * Event callbacks surfaced by the AudioEngine to the player controller / store.
 * `onAnalyserReady` fires once the Web Audio graph is connected; the analyser
 * node is reused by the VisualizerPanel.
 */
export interface AudioEngineEvents {
  /** Fires on every playback state transition. */
  onStateChange: (state: string) => void;
  /** Fires on every position update (rAF-throttled). */
  onTimeUpdate: (positionSeconds: number) => void;
  /** Fires when the deck's `duration` becomes known or changes. */
  onDurationChange: (durationSeconds: number) => void;
  /** Fires once when the active deck reaches the end (and no crossfade takes over). */
  onEnded: () => void;
  /** Fires on a media error (with a human-readable message). */
  onError: (message: string) => void;
  /** Fires once the analyser node is wired up; `null` on dispose. */
  onAnalyserReady: (analyser: AnalyserNode | null) => void;
  /**
   * Fires once when the currently playing track is within the
   * configured lead time of its end. The Auto-DJ coordinator listens
   * for this to schedule a crossfade into the next compatible track.
   */
  onTrackEnding: (payload: TrackEndingPayload) => void;
}

/**
 * Public AudioEngine API. The controller calls into this; the engine owns
 * the HTMLAudioElement, MediaElementAudioSourceNode, GainNodes, and
 * AudioContext lifecycle.
 */
export interface AudioEngineApi {
  /** Lazy AudioContext.resume() after a user gesture. Idempotent. */
  initializeAfterGesture(): Promise<void>;
  /** Play the given track using the active deck. */
  play(track: { fileRef: FileRef; trackId?: string }, options: PlaybackOptions): Promise<void>;
  /** Crossfade from the active deck to the given track over `seconds`. */
  crossfadeTo(track: { fileRef: FileRef; trackId?: string }, seconds: number, options: PlaybackOptions): Promise<void>;
  /** Pause the active deck. No-op if idle. */
  pause(): void;
  /** Resume the active deck. */
  resume(): Promise<void>;
  /** Stop the active deck and clear its source. */
  stop(): void;
  /** Seek the active deck to the given position (clamped to `[0, duration]`). */
  seek(seconds: number): void;
  /** Set the master volume in `[0, 1]`. Internally mapped to a perceptual
   *  cubic curve (`gain = v^3`) so the slider feels natural across the
   *  full range. */
  setVolume(volume: number): void;
  /** Set the master mute flag (does not change `volume`). */
  setMuted(muted: boolean): void;
  /**
   * Enable / disable the loudness normalizer (soft-knee compressor
   * branch). When `true`, the master signal routes through a compressor
   * + +6 dB makeup gain so quiet tracks are lifted and loud tracks are
   * attenuated, evening the perceived loudness across tracks. Default
   * is `false` (clean audio, no compression).
   */
  setNormalizeLoudness(enabled: boolean): void;
  /** Set the playback rate in `[0.25, 4]`. */
  setPlaybackRate(rate: number): void;
  /**
   * Configure the lead time used to fire `onTrackEnding`. The engine
   * fires `onTrackEnding` exactly once per loaded track when
   * `duration - currentTime <= leadTimeSeconds`. Default: 10 s.
   *
   * The `playerController` calls this on every crossfade-duration
   * change with the larger of `djStore.crossfadeDurationSec` and
   * `playerStore.crossfadeSeconds`, so the lead time always matches
   * the longest active fade window.
   */
  setTrackEndingLeadTime(seconds: number): void;
  /**
   * Read the per-deck EQ + gain nodes. Used by `CrossfadeCoordinator`
   * to schedule the Auto-DJ crossfade ramps. Returns `null` if the
   * engine has not been initialised yet.
   */
  getCrossfadeNodes(): CrossfadeNodes | null;
  /**
   * Read the underlying `AudioContext`. Returns `null` if the engine
   * has not been initialised (`initializeAfterGesture()` not called
   * yet) or has been disposed.
   *
   * Exists so callers that need a reference to the AudioContext —
   * currently the `CrossfadeCoordinator` constructor, which anchors
   * its `cancel()` calls on `AudioContext.currentTime` — can reach it
   * via the public API instead of reaching into engine internals.
   */
  getAudioContext(): AudioContext | null;
  /** Get the analyser node, or `null` if not yet initialized / disposed. */
  getAnalyser(): AnalyserNode | null;
  /** Tear down all nodes, listeners, and object URLs. Idempotent. */
  dispose(): void;
}

/**
 * Per-deck audio graph nodes the `CrossfadeCoordinator` schedules
 * ramps on. Exposed via `AudioEngine.getCrossfadeNodes()`.
 *
 * The series for each deck is:
 *   `MediaElementSource → lowShelf → peakingMid → highShelf → gain → master → analyser → destination`
 *
 * The `CrossfadeCoordinator` writes to `gain` (crossfade) and the
 * three filter `gain` AudioParams (EQ swap). The master gain /
 * analyser / destination are owned by the engine and not part of
 * this surface.
 */
export interface CrossfadeNodes {
  /** Active-deck `GainNode` (the "track A" gain during a crossfade). */
  trackAGain: GainNode;
  /** Inactive-deck `GainNode` (the "track B" gain). */
  trackBGain: GainNode;
  /** Active-deck low-shelf `BiquadFilterNode`. */
  trackALow: BiquadFilterNode;
  /** Inactive-deck low-shelf `BiquadFilterNode`. */
  trackBLow: BiquadFilterNode;
  /** Active-deck mid (peaking) `BiquadFilterNode`. */
  trackAMid: BiquadFilterNode;
  /** Inactive-deck mid (peaking) `BiquadFilterNode`. */
  trackBMid: BiquadFilterNode;
  /** Active-deck high-shelf `BiquadFilterNode`. */
  trackAHigh: BiquadFilterNode;
  /** Inactive-deck high-shelf `BiquadFilterNode`. */
  trackBHigh: BiquadFilterNode;
}