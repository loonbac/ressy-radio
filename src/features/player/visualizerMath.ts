/**
 * Map a frequency-domain buffer (Uint8Array, 0–255 per bin) from an
 * `AnalyserNode` into a fixed-size array of normalized bar heights in `[0, 1]`.
 *
 * The implementation uses log-spaced bucketing so the lower frequencies (which
 * carry most of the perceptual energy in music) get more bins than the higher
 * frequencies. A pure-linear bucketing would alias most of the energy into the
 * first handful of bars and leave the rest looking idle even on a busy signal.
 *
 * Each bucket is the arithmetic mean of the bins it covers, normalized by 255
 * (the byte range of `AnalyserNode.getByteFrequencyData`).
 *
 * The function is pure: it does not retain references to `data` and does not
 * mutate it. Callers may reuse the same `Uint8Array` across frames; the helper
 * only reads.
 *
 * Edge cases:
 *   - `barCount <= 0` → returns an empty array.
 *   - `data` is empty → every bucket is 0.
 *   - A bucket that spans zero bins (rare; happens when `binCount` is smaller
 *     than `barCount`) collapses to 0 instead of `Infinity`.
 */
export function mapFrequencyToBars(data: Uint8Array, barCount: number): number[] {
  const result: number[] = [];
  if (barCount <= 0) return result;
  const binCount = data.length;
  if (binCount === 0) return new Array(barCount).fill(0);

  for (let i = 0; i < barCount; i++) {
    // Log-spaced binning: more bins at lower frequencies. The squaring of the
    // ratio yields a perceptually-balanced distribution that matches the LOON
    // CAVA reference's visual feel.
    const start = Math.floor(Math.pow(i / barCount, 2) * binCount);
    const end = Math.floor(Math.pow((i + 1) / barCount, 2) * binCount);

    let sum = 0;
    let count = 0;
    // Clamp `end` to `binCount` so a bucket whose upper edge overshoots the
    // input array doesn't read past the end (the frequencyBinCount is fixed
    // and equal to data.length, so this is a paranoia guard).
    const safeEnd = Math.min(end, binCount);
    for (let j = start; j < safeEnd; j++) {
      sum += data[j]!;
      count++;
    }

    // Normalize to [0, 1]. An empty bucket (count === 0) collapses to 0 rather
    // than NaN so downstream `Math.max` calls don't poison the height.
    const avg = count > 0 ? sum / count : 0;
    result.push(avg / 255);
  }

  return result;
}

/**
 * Returns a deterministic, low-amplitude bar array used by the visualizer when
 * audio is paused, the analyser is unavailable, or the user has the
 * `prefers-reduced-motion` flag set.
 *
 * The shape is a gentle sine envelope over `[0, 0.2]` so the panel reads as
 * "alive but idle" without looking dead. Deterministic (no `Math.random()`)
 * so re-renders with the same `barCount` produce identical DOM writes — the
 * test suite relies on this to assert exact rendered heights.
 */
export function idleBars(barCount: number): number[] {
  return Array.from({ length: barCount }, (_, i) => {
    return 0.1 + Math.sin(i * 1.5) * 0.05;
  });
}