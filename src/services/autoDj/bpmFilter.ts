// BPM filter for the Auto-DJ engine.
//
// Pure-logic helper module — no DOM, no React, no globals. Imported by the
// `AutoDjEngine` selector and by every unit test that needs to reason about
// BPM compatibility.
//
// Why a separate module? Two reasons:
//   1. The DJ literature talks about BPM as a *range* tolerance ("within
//      ±10%", "within ±20%"), not as a hard equality. Encapsulating the
//      thresholds in named constants makes the engine's policy explicit and
//      tweakable in one place.
//   2. `delta` is reused by the engine for the *combined* scoring formula
//      (`1 - delta` is the BPM component), so it needs to be a first-class
//      export rather than a private helper.
//
// Thresholds (mirrors `auto-dj-engine` spec):
//   - PREFERRED  (10%) — the sweet spot. The spec marks these as "perfect"
//     for BPM purposes.
//   - MAX        (20%) — the hard cutoff. Anything beyond this is excluded
//     from the compatible set; only the fallback heuristic will consider
//     it (and only to find the *closest* BPM, not to accept it).

/** Inclusive upper bound (relative) for "preferred" BPM transitions. ±10%. */
export const BPM_TOLERANCE_PREFERRED = 0.10;

/** Inclusive upper bound (relative) for "acceptable" BPM transitions. ±20%. */
export const BPM_TOLERANCE_MAX = 0.20;

/**
 * Relative delta between two BPM values.
 *
 * Defined as `|a - b| / max(a, b)`. Using `max(a, b)` (rather than `a` or
 * an average) keeps the metric *symmetric* and *direction-free*: the
 * candidate `128 → 140` is the same delta as `140 → 128`, and either
 * ordering will pass the same tolerance threshold. Symmetry is the
 * property the Auto-DJ engine relies on when scoring pairs.
 *
 * Edge cases:
 *   - If both `a` and `b` are 0 (or both negative), returns 0. Treat
 *     zero-BPM tracks as "identical" so the engine doesn't divide by
 *     zero; they will still be filtered out by the eligibility check
 *     (see `isAnalyzable` in the engine).
 *   - If exactly one of `a` / `b` is 0, returns 1 (100% delta). A
 *     zero-BPM candidate is maximally far from any non-zero BPM.
 *   - NaN propagates. The engine treats NaN as "not analyzed" and
 *     filters such candidates out before they reach this helper, but
 *     if a caller does pass NaN, the result is NaN (no exception).
 *
 * @example
 *   delta(128, 128)  // 0
 *   delta(128, 140)  // 0.09375  (~9.4%)
 *   delta(100, 80)   // 0.2     (20%)
 *   delta(0, 0)      // 0
 */
export function delta(a: number, b: number): number {
  if (a === b) return 0;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  if (a <= 0 || b <= 0) {
    // Both zero → already handled by `a === b`. Mixed sign/zero → max
    // delta (1). Treat any non-positive BPM as "unrateable" so it
    // doesn't sneak into the candidate pool.
    return 1;
  }
  const diff = Math.abs(a - b);
  const max = Math.max(a, b);
  return diff / max;
}

/**
 * True if `b` is within `tolerance` of `a` (relative delta).
 *
 * Default tolerance is `BPM_TOLERANCE_MAX` (the hard cutoff); pass
 * `BPM_TOLERANCE_PREFERRED` to gate on the "preferred" threshold.
 *
 * @example
 *   passes(128, 140)                  // true  (9.4% < 20%)
 *   passes(128, 140, 0.10)            // true  (9.4% < 10%)
 *   passes(128, 160, 0.10)            // false (25% > 10%)
 */
export function passes(
  a: number,
  b: number,
  tolerance: number = BPM_TOLERANCE_MAX,
): boolean {
  return delta(a, b) <= tolerance;
}

/**
 * True if `b` is within the "preferred" ±10% BPM window of `a`.
 * Convenience wrapper — equivalent to `passes(a, b, BPM_TOLERANCE_PREFERRED)`.
 *
 * @example
 *   isPreferred(128, 140)  // true
 *   isPreferred(128, 160)  // false
 */
export function isPreferred(a: number, b: number): boolean {
  return passes(a, b, BPM_TOLERANCE_PREFERRED);
}