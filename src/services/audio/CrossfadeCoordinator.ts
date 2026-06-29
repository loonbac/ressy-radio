import { FLAT_PROFILE, type EqProfile } from './eqProfile';

// ---------------------------------------------------------------------------
// CrossfadeCoordinator
// ---------------------------------------------------------------------------
// Schedules gain + EQ ramps on the Web Audio API graph for an Auto-DJ
// crossfade. The coordinator does NOT own the underlying audio
// sources — the AudioEngine still drives the actual playback
// (HTMLAudioElement → MediaElementAudioSourceNode → … → destination);
// the coordinator just *tells* the graph what to do with the gain and
// EQ nodes during the transition window.
//
// ### Why a separate coordinator?
//   1. The AudioEngine's existing `crossfadeTo` runs an `requestAnimationFrame`
//      loop that drives the *manual* crossfade (equal-power curve). The
//      Auto-DJ path is a different beast: it has to fire at `trackending`
//      time, schedule a precise Web Audio `AudioParam` automation timeline
//      (gain + EQ bands), and still let the engine drive actual playback.
//      Keeping that scheduling logic in its own module is the only way
//      to unit-test it without a real AudioContext.
//   2. The gain/EQ automation uses the *AudioContext clock*, not the
//      rAF clock, so it can survive a stalled main thread (e.g. the
//      essentia.js analysis worker callback). The manual path's rAF
//      approach would lose precision under the same load.
//
// ### Graph layout
//   sourceA → MediaElementSourceA → lowA → midA → highA → deckGainA → master → destination
//   sourceB → MediaElementSourceB → lowB → midB → highB → deckGainB → master → destination
//   (A and B are in series; the coordinator only touches the per-deck
//    filters and gains — the master gain / analyser / destination are
//    owned by the engine.)
//
// ### Usage
//   const coordinator = new CrossfadeCoordinator(ctx, gains, filters);
//   const handle = coordinator.scheduleCrossfade(
//     aEndTime, bStartAt, trackId, {
//       durationSec: dj.crossfadeDurationSec,
//       eqSwapEnabled: true,
//       eqRampDurationSec: 4,
//       eqProfileA: eqProfileForFadeOut('a'),
//       eqProfileB: eqProfileForFadeOut('b'),
//     },
//   );
//   // ... playerController triggers engine.crossfadeTo() so the
//   // HTMLAudioElement for B starts playing and the scheduled ramps
//   // land on the right AudioContext time. The coordinator's handle
//   // is what callers use to know "a crossfade is in progress".

/** Options accepted by `CrossfadeCoordinator.scheduleCrossfade`. */
export interface CrossfadeOptions {
  /**
   * Crossfade duration in seconds. Track A ramps `1 → 0` and track B
   * ramps `0 → 1` over this window. Default: 10 s.
   */
  durationSec: number;
  /**
   * When `true`, schedule 3-band EQ ramps on top of the gain ramps.
   * The ramp window is the last `eqRampDurationSec` seconds of track A.
   * Default: `true`.
   */
  eqSwapEnabled: boolean;
  /**
   * Length of the EQ ramp window in seconds. The ramp runs over the
   * last `eqRampDurationSec` of track A (i.e. from
   * `trackAEndTime - eqRampDurationSec` to `trackAEndTime`).
   * Default: 4 s.
   */
  eqRampDurationSec: number;
  /**
   * EQ profile that track A starts at. Default: `FLAT_PROFILE` (no EQ).
   */
  eqProfileA: EqProfile;
  /**
   * EQ profile that track A ends at (and the *target* of the ramp).
   * Default: `FLAT_PROFILE`.
   */
  eqProfileB: EqProfile;
}

/** Defaults applied to a `Partial<CrossfadeOptions>` before scheduling. */
export const CROSSFADE_DEFAULTS = {
  durationSec: 10,
  eqSwapEnabled: true,
  eqRampDurationSec: 4,
  eqProfileA: FLAT_PROFILE,
  eqProfileB: FLAT_PROFILE,
} as const;

/** Returned by `scheduleCrossfade` so the caller can track / cancel it. */
export interface CrossfadeHandle {
  /** `trackId` of the OUTGOING (A) track, as supplied by the caller. */
  trackId: string | null;
  /** AudioContext time when the crossfade ends (= when A reaches its end). */
  trackAEndTime: number;
  /** AudioContext time when track B began (start of the gain ramp). */
  trackBStartAt: number;
  /** Effective crossfade duration in seconds (end - start). */
  durationSec: number;
}

/**
 * Mutable record of an `AudioParam` automation the coordinator has
 * scheduled. Stored on the coordinator so `cancel()` can clear them
 * all with one pass. The `param` reference is held weakly for
 * lifetime purposes — Web Audio nodes are GC'd when the engine
 * disposes them, and cancelling an already-disposed param is a
 * no-op (`AudioParam.cancelScheduledValues` is safe on detached
 * nodes).
 */
interface ScheduledParam {
  param: AudioParam;
  /** `AudioContext.currentTime` at which the schedule was anchored. */
  anchorTime: number;
}

export class CrossfadeCoordinator {
  private activeHandle: CrossfadeHandle | null = null;
  private scheduled: ScheduledParam[] = [];

  /**
   * Construct a coordinator bound to a specific AudioContext + per-deck
   * gain + EQ nodes.
   *
   * The coordinator does NOT take ownership of the nodes — they live
   * on the engine, the coordinator just schedules automation on them.
   * The AudioContext reference is held so `cancel()` can pass
   * `AudioContext.currentTime` to `AudioParam.cancelScheduledValues`.
   *
   * Use `AudioEngine.getInstance().getAudioContext()` (PR-10) +
   * `AudioEngine.getInstance().getCrossfadeNodes()` to build one from
   * the live engine. The `playerController` exposes a
   * `getCrossfadeCoordinator()` lazy factory; UI code should not
   * construct coordinators directly.
   *
   * UI consumers should rely on `getActiveHandle()` for state
   * introspection (e.g. "is a crossfade in flight?") and `cancel()`
   * for the abort path — see those methods for the contracts.
   */
  constructor(
    private audioContext: AudioContext,
    private trackAGain: GainNode,
    private trackBGain: GainNode,
    private trackALow: BiquadFilterNode,
    private trackBLow: BiquadFilterNode,
    private trackAMid: BiquadFilterNode,
    private trackBMid: BiquadFilterNode,
    private trackAHigh: BiquadFilterNode,
    private trackBHigh: BiquadFilterNode,
  ) {}

  /**
   * Schedule a crossfade from track A (currently playing) to track B.
   *
   * @param trackAEndTime  AudioContext time at which track A's
   *                       crossfade ends. The gain ramp on A and B
   *                       lands here.
   * @param trackBStartAt  AudioContext time at which track B's
   *                       crossfade begins (gain ramp start). Must
   *                       be `<= trackAEndTime`.
   * @param trackId        Track id of the OUTGOING (A) track. Stored
   *                       on the returned handle for callers that
   *                       want to know which track is fading out.
   * @param options        Crossfade + EQ options. Any field may be
   *                       omitted; defaults are applied per
   *                       `CROSSFADE_DEFAULTS`.
   * @returns              A `CrossfadeHandle` describing the
   *                       scheduled crossfade, or `null` if the
   *                       inputs are invalid (non-positive duration,
   *                       `trackBStartAt > trackAEndTime`, etc.).
   */
  scheduleCrossfade(
    trackAEndTime: number,
    trackBStartAt: number,
    trackId: string | null,
    options: Partial<CrossfadeOptions> = {},
  ): CrossfadeHandle | null {
    const opts: CrossfadeOptions = {
      durationSec: options.durationSec ?? CROSSFADE_DEFAULTS.durationSec,
      eqSwapEnabled: options.eqSwapEnabled ?? CROSSFADE_DEFAULTS.eqSwapEnabled,
      eqRampDurationSec: options.eqRampDurationSec ?? CROSSFADE_DEFAULTS.eqRampDurationSec,
      eqProfileA: options.eqProfileA ?? CROSSFADE_DEFAULTS.eqProfileA,
      eqProfileB: options.eqProfileB ?? CROSSFADE_DEFAULTS.eqProfileB,
    };

    // Validate the window. If the inputs are nonsensical, return null —
    // the caller will treat that as "no crossfade was scheduled" and
    // fall back to whatever behaviour it had before (typically: skip
    // the next track silently).
    if (!Number.isFinite(trackAEndTime) || !Number.isFinite(trackBStartAt)) return null;
    if (trackBStartAt > trackAEndTime) return null;
    const effectiveDuration = trackAEndTime - trackBStartAt;
    if (effectiveDuration <= 0) return null;
    if (opts.durationSec <= 0) return null;

    // Anchor every schedule call at trackBStartAt so the start of the
    // ramp matches whatever the gain currently is. `setValueAtTime` is
    // idempotent at the same time, but a previous schedule may have
    // moved the value, so we explicitly anchor it.
    const startAt = trackBStartAt;
    const endAt = trackAEndTime;

    // Track A gain: 1 → 0 (ramp from current value at startAt down to 0 at endAt).
    this.scheduleRamp(this.trackAGain.gain, this.trackAGain.gain.value, 0, startAt, endAt);
    // Track B gain: 0 → 1.
    this.scheduleRamp(this.trackBGain.gain, this.trackBGain.gain.value, 1, startAt, endAt);

    // 3-band EQ swap over the last `eqRampDurationSec` of A.
    if (opts.eqSwapEnabled && opts.eqRampDurationSec > 0) {
      // Clamp the EQ ramp so it never starts before B's gain ramp.
      const requestedEqStart = trackAEndTime - opts.eqRampDurationSec;
      const eqStart = Math.max(requestedEqStart, startAt);
      const eqEnd = endAt;
      // The ramp is per-band and per-deck. The spec example says
      // "ramps from A's gain to B's gain over 4s" — both decks share
      // the same start (A's profile) and end (B's profile), so the
      // listener hears the EQ effect "morph" through the crossfade.
      const eqStartA = opts.eqProfileA;
      const eqEndA = opts.eqProfileB;
      for (const filter of [
        { node: this.trackALow, from: eqStartA.low, to: eqEndA.low },
        { node: this.trackAMid, from: eqStartA.mid, to: eqEndA.mid },
        { node: this.trackAHigh, from: eqStartA.high, to: eqEndA.high },
      ]) {
        this.scheduleRamp(filter.node.gain, filter.from, filter.to, eqStart, eqEnd);
      }
      for (const filter of [
        { node: this.trackBLow, from: eqStartA.low, to: eqEndA.low },
        { node: this.trackBMid, from: eqStartA.mid, to: eqEndA.mid },
        { node: this.trackBHigh, from: eqStartA.high, to: eqEndA.high },
      ]) {
        this.scheduleRamp(filter.node.gain, filter.from, filter.to, eqStart, eqEnd);
      }
    }

    this.activeHandle = {
      trackId,
      trackAEndTime: endAt,
      trackBStartAt: startAt,
      durationSec: effectiveDuration,
    };
    return this.activeHandle;
  }

  /**
   * Cancel the most-recently-scheduled crossfade. Calls
   * `AudioParam.cancelScheduledValues(currentTime)` on every AudioParam
   * the coordinator wrote to, then drops the handle.
   *
   * Idempotent: a second call on an already-cancelled coordinator is
   * a no-op.
   */
  cancel(): void {
    if (this.scheduled.length === 0 && this.activeHandle === null) return;
    const now = this.audioContext.currentTime;
    for (const entry of this.scheduled) {
      try {
        entry.param.cancelScheduledValues(now);
      } catch {
        /* the param may have been detached; ignore */
      }
    }
    this.scheduled = [];
    this.activeHandle = null;
  }

  /**
   * Read the current handle. UI code calls this when it needs to
   * introspect the in-flight crossfade — e.g. a "Skip transition"
   * button that should only render when `getActiveHandle() !== null`,
   * or a status panel that wants to display "Crossfading in N s".
   *
   * Returns `null` when no crossfade is in flight. The returned
   * reference is the live internal handle; treat it as read-only.
   * To abort an in-flight crossfade, call `cancel()` instead of
   * mutating the handle fields directly.
   *
   * Lifetime: the handle is set on a successful `scheduleCrossfade`
   * and cleared by `cancel()`. A back-to-back `scheduleCrossfade`
   * call REPLACES the previous handle (the previous ramp is
   * auto-cancelled by the pre-cleanup pass in `scheduleRamp`); UI
   * code polling this getter will see the new handle within the same
   * event-loop tick.
   */
  getActiveHandle(): CrossfadeHandle | null {
    return this.activeHandle;
  }

  /**
   * Internal: schedule a single `AudioParam` linear ramp from
   * `from` to `to` over `[startAt, endAt]`. Stores the param on the
   * coordinator's `scheduled` list so `cancel()` can clear it.
   */
  private scheduleRamp(
    param: AudioParam,
    from: number,
    to: number,
    startAt: number,
    endAt: number,
  ): void {
    // Cancel any pre-existing schedule on the param at or after the
    // anchor so we don't double up when a coordinator is reused for
    // a back-to-back crossfade.
    try {
      param.cancelScheduledValues(startAt);
    } catch {
      /* best effort */
    }
    param.setValueAtTime(from, startAt);
    if (endAt > startAt) {
      param.linearRampToValueAtTime(to, endAt);
    }
    this.scheduled.push({ param, anchorTime: startAt });
  }
}
