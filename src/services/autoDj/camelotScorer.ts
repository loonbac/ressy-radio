// Camelot scoring wrapper for the Auto-DJ engine.
//
// The PR-6 `analysis/camelot.ts` module returns a discrete 0..3
// compatibility score (perfect = 3, relative major/minor = 2, adjacent
// = 1, clash = 0). The Auto-DJ engine needs a *continuous* score in
// [0, 1] to combine with the BPM delta into a single ranking metric.
//
// This wrapper maps the discrete compatibility into a normalised score
// and adds a small set of ergonomic helpers (`isCompatible`,
// `verdict`) so callers don't have to reason about magic numbers.
//
// Why not just expose `compatibility / 3`? Because the spec treats
// the four buckets differently:
//   * 3 (perfect) → 1.00  — identical keys are the cleanest transition.
//   * 2 (relative)→ 0.80  — a relative major/minor pair is excellent
//                            but not as smooth as an identical key.
//   * 1 (adjacent)→ 0.50  — a fifth apart is "good" but noticeable.
//   * 0 (clash)   → 0.00  — excluded by `isCompatible`.
// The non-linear mapping mirrors what DJs actually do on stage:
// "same key" beats "relative" decisively, but "relative" and
// "adjacent" are both acceptable — only "clash" is rejected.

import {
  compatibility,
  type CamelotCode,
} from '../analysis/camelot';

/**
 * Normalised Camelot compatibility score.
 *
 * Returns a continuous value in `[0, 1]`. The mapping from PR-6's
 * discrete `compatibility` is non-linear (see module comment above):
 *
 * | Compatibility bucket | `score` value |
 * |----------------------|---------------|
 * | Perfect (3)          | 1.0           |
 * | Relative major/minor (2) | 0.8       |
 * | Adjacent (1)         | 0.5           |
 * | Clash (0)            | 0.0           |
 *
 * @example
 *   score("8A", "8A") // 1.0  (identical)
 *   score("8A", "8B") // 0.8  (relative)
 *   score("8A", "9A") // 0.5  (adjacent)
 *   score("8A", "3A") // 0.0  (clash)
 */
export function score(current: CamelotCode, candidate: CamelotCode): number {
  const compat = compatibility(current, candidate);
  switch (compat) {
    case 3: return 1.0;
    case 2: return 0.8;
    case 1: return 0.5;
    case 0: return 0.0;
  }
}

/**
 * True if the candidate is at least *adjacent* on the Camelot wheel
 * (`compatibility >= 1`). The engine treats anything below this as
 * ineligible for the primary scoring path; such candidates can only
 * win via the BPM fallback heuristic.
 *
 * @example
 *   isCompatible("8A", "8A") // true  (perfect)
 *   isCompatible("8A", "8B") // true  (relative)
 *   isCompatible("8A", "9A") // true  (adjacent)
 *   isCompatible("8A", "3A") // false (clash)
 */
export function isCompatible(current: CamelotCode, candidate: CamelotCode): boolean {
  return compatibility(current, candidate) >= 1;
}

/**
 * Human-readable verdict bucket. Used by the engine to populate
 * `CandidateScore.reason` for the queue/debug UI.
 *
 * | Bucket    | Meaning                                              |
 * |-----------|------------------------------------------------------|
 * | perfect   | Identical Camelot code (`compatibility == 3`).       |
 * | relative  | Same number, opposite letter (relative major/minor). |
 * | adjacent  | Same letter, ±1 number on the wheel.                 |
 * | clash     | Anything else — rejected by `isCompatible`.          |
 */
export type CamelotVerdict = 'perfect' | 'relative' | 'adjacent' | 'clash';

export function verdict(current: CamelotCode, candidate: CamelotCode): CamelotVerdict {
  const compat = compatibility(current, candidate);
  switch (compat) {
    case 3: return 'perfect';
    case 2: return 'relative';
    case 1: return 'adjacent';
    case 0: return 'clash';
  }
}