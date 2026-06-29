// 3-band EQ profile definitions + linear-interpolated ramp arrays.
//
// Pure-logic module — no DOM, no globals, no React. Imported by the
// `CrossfadeCoordinator` and by its unit tests.
//
// Why pre-compute ramps as `Float32Array`s? Two reasons:
//   1. The Web Audio API's `AudioParam` automation uses
//      `setValueAtTime` / `linearRampToValueAtTime` calls scheduled
//      against the AudioContext clock. A single ramp call per band
//      is plenty for a 4 s crossfade — we don't need a per-sample
//      curve in production. The arrays exist purely so the spec's
//      "linear interpolation" semantics can be unit-tested without
//      spinning up a real AudioContext.
//   2. They make the contract easy to assert: the first sample
//      matches the start profile, the last sample matches the end
//      profile, intermediate samples interpolate linearly, and the
//      length is exactly `durationSec * sampleRate` (or 0 when the
//      start/end profiles are equal — a no-op ramp).

/**
 * Three-band EQ profile, expressed in dB. `0` is unity (no boost /
 * cut); ±6 dB is a reasonable bound for "gentle" crossfade work.
 *
 * The bands map to the BiquadFilter graph in the engine:
 *   - `low`  → lowshelf filter (cutoff ~ 200 Hz)
 *   - `mid`  → peaking filter  (center ~ 1 kHz)
 *   - `high` → highshelf filter (cutoff ~ 4 kHz)
 */
export interface EqProfile {
  /** Low-shelf band gain in dB. */
  low: number;
  /** Mid (peaking) band gain in dB. */
  mid: number;
  /** High-shelf band gain in dB. */
  high: number;
}

/** All-zero profile — the "no EQ" baseline. */
export const FLAT_PROFILE: EqProfile = { low: 0, mid: 0, high: 0 };

/**
 * Crossfade-friendly "generic curve" profile (per the design's
 * recommendation: spectral profiles or generic curve? — generic).
 *
 * The `trackIndex` picks the side of the transition:
 *   - `'a'` is the OUTGOING track: cut highs (warm, masked fade-out)
 *     and a slight low boost (keeps the kick audible as the gain
 *     ramps down).
 *   - `'b'` is the INCOMING track: cut lows (avoids low-end muddiness
 *     stacking on top of A) and a slight high boost (gives B presence
 *     so the listener can hear it coming in).
 */
export function eqProfileForFadeOut(trackIndex: 'a' | 'b'): EqProfile {
  if (trackIndex === 'a') return { low: 1, mid: 0, high: -3 };
  return { low: -3, mid: 0, high: 1 };
}

/**
 * Result of `eqProfileRamp`: one ramp array per band, in the
 * canonical order `[low, mid, high]`. Each array has the same length
 * (the requested sample count) and contains a linearly interpolated
 * value in dB.
 */
export type EqRamp = [Float32Array, Float32Array, Float32Array];

/**
 * Build a linearly-interpolated EQ ramp from `start` to `end` over
 * `durationSec` seconds at `sampleRate`. The output is a tuple of
 * three `Float32Array`s, one per band in `[low, mid, high]` order.
 *
 * Each array has length `round(durationSec * sampleRate)`. The first
 * sample equals the start value, the last sample equals the end
 * value, and intermediate samples are spaced evenly with the linear
 * interpolation `start + (end - start) * (i / (N - 1))`.
 *
 * If `start` and `end` are identical (same gain on all three bands),
 * the returned arrays are empty — there's nothing to ramp. This lets
 * the Web Audio caller skip the `setValueCurveAtTime` / ramp call
 * entirely when EQ is effectively disabled for this transition.
 */
export function eqProfileRamp(
  start: EqProfile,
  end: EqProfile,
  durationSec: number,
  sampleRate: number = 44100,
): EqRamp {
  if (!(durationSec > 0) || !Number.isFinite(durationSec)) {
    return [new Float32Array(0), new Float32Array(0), new Float32Array(0)];
  }
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
    return [new Float32Array(0), new Float32Array(0), new Float32Array(0)];
  }
  const flat = start.low === end.low && start.mid === end.mid && start.high === end.high;
  if (flat) {
    return [new Float32Array(0), new Float32Array(0), new Float32Array(0)];
  }

  const length = Math.max(2, Math.round(durationSec * sampleRate));
  const low = new Float32Array(length);
  const mid = new Float32Array(length);
  const high = new Float32Array(length);
  const denom = length - 1;
  for (let i = 0; i < length; i++) {
    const t = denom > 0 ? i / denom : 0;
    low[i] = start.low + (end.low - start.low) * t;
    mid[i] = start.mid + (end.mid - start.mid) * t;
    high[i] = start.high + (end.high - start.high) * t;
  }
  return [low, mid, high];
}

/**
 * Convert a `Float32Array` of dB values into a flat curve suitable
 * for `AudioParam.setValueCurveAtTime`. The Web Audio API expects a
 * `Float32Array`; this helper is here so callers can keep a typed
 * `[low, mid, high]` shape internally while still feeding the API
 * what it wants.
 */
export function bandRampToParamCurve(ramp: Float32Array): Float32Array {
  return ramp;
}
