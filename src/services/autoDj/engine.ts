// AutoDjEngine — pure-logic next-track selector.
//
// Inputs: a `current` track and a `pool` of candidates. Each candidate
// carries (optional) BPM + Camelot analysis metadata from the
// library-analysis pipeline (`src/stores/djStore.ts::analysisProgress`
// in PR-5, persisted via `analysis:updated` events in PR-7).
//
// Output: the single best next-track, or `null` if nothing in the pool
// is playable.
//
// The engine is deliberately stateless beyond its constructor pool:
// it does NOT touch Zustand, the Web Audio graph, or the queue
// directly. The caller (queueStore in this PR, CrossfadeCoordinator
// in PR-9) wires the result into the playback pipeline. Keeping the
// engine pure makes it trivially testable and lets us reuse it for
// previews, undo, and future ML heuristics.
//
// Scoring policy (see spec `auto-dj-engine::BPM Delta Thresholds` and
// `::Next-Track Selection`):
//
//   * Camelot score is normalised to [0, 1] by `camelotScorer.score`.
//   * BPM contribution is `(1 - bpmDelta)`, also in [0, 1] (the
//     tolerance band is ±20%, so a candidate at the hard edge scores
//     0.80 on the BPM axis).
//   * Combined score: `0.6 * camelotScore + 0.4 * (1 - bpmDelta)`.
//     Key weighs more than BPM, but not overwhelmingly so — a perfect
//     Camelot match at the BPM edge still wins over a clash with a
//     perfect BPM.
//
// Reason labels (mirrors the spec):
//
//   * `perfect`   — camelotScore == 1.0 AND BPM within ±10%.
//   * `good`      — camelotScore >= 0.8 (perfect OR relative) AND
//                   BPM within the max tolerance.
//   * `tolerable` — BPM within tolerance, regardless of Camelot.
//   * `fallback`  — chosen by the closest-BPM fallback because the
//                   compatible set was empty.
//
// Fallback heuristic:
//
//   If the engine finds zero candidates that satisfy
//   `camelotScore >= 1` AND `bpmPasses`, it picks the candidate with
//   the smallest BPM delta among the first `fallbackLookahead`
//   candidates (in the order they appear in the pool). This
//   guarantees *some* progress — even if the key clashes, we move to
//   the closest-tempo track to minimise the jarring BPM jump. The
//   spec's "Silent Skip on Incompatibility" requirement then takes
//   over in the playback layer (no audible crossfade, no warning).

import type { Track } from '../../types/music';
import type { CamelotCode } from '../analysis/camelot';
import { score as camelotScore } from './camelotScorer';
import {
  delta as bpmDelta,
  passes as bpmPasses,
  isPreferred as bpmPreferred,
  BPM_TOLERANCE_MAX,
} from './bpmFilter';

// ---------------------------------------------------------------------------
// Track extension
// ---------------------------------------------------------------------------
//
// The shared `Track` interface (src/types/music.ts) doesn't carry
// analysis metadata — that lives in djStore + SQLite. The engine
// accepts any object that *extends* `Track` with optional `bpm` and
// `camelot` fields, so callers can:
//   * pass a bare `Track` (treated as unanalysed),
//   * pass a projected `Track & { bpm?: number; camelot?: CamelotCode }`
//     built from the library + djStore state, or
//   * pass a hand-rolled fixture in tests.
//
// We don't mutate `Track` itself: the projection is the caller's
// responsibility, and the engine stays a pure function over its inputs.

export interface AnalyzedTrack extends Track {
  /** Analysed BPM (beats per minute). Absent → unanalysed. */
  bpm?: number;
  /** Analysed Camelot code. Absent → unanalysed. */
  camelot?: CamelotCode;
}

/** Backwards-compat alias used by the queueStore wrapper. */
export type CandidateTrack = AnalyzedTrack;

/** Default lookahead for the BPM fallback. See module comment. */
export const DEFAULT_FALLBACK_LOOKAHEAD = 5;

// ---------------------------------------------------------------------------
// Scoring policy
// ---------------------------------------------------------------------------

/** Weight of the Camelot component in the combined score. */
export const CAMELOT_WEIGHT = 0.6;
/** Weight of the BPM component in the combined score. */
export const BPM_WEIGHT = 0.4;

/**
 * Why this candidate was (or wasn't) chosen. Surfaced on every scored
 * candidate so the UI / debug log can render the reasoning. Labels are
 * ascending in quality: `fallback` is the weakest reason, `perfect` is
 * the strongest.
 */
export type CandidateReason = 'perfect' | 'good' | 'tolerable' | 'fallback';

/** Full scoring breakdown for a single (current, candidate) pair. */
export interface CandidateScore {
  /** The candidate track being scored. */
  track: AnalyzedTrack;
  /** Camelot score from `camelotScorer.score` in [0, 1]. */
  camelotScore: number;
  /** Relative BPM delta (`|a - b| / max(a, b)`). 0 = same BPM. */
  bpmDelta: number;
  /** `0.6 * camelotScore + 0.4 * (1 - bpmDelta)`. */
  combined: number;
  /** Why this candidate earned its score. */
  reason: CandidateReason;
}

// ---------------------------------------------------------------------------
// Eligibility predicate
// ---------------------------------------------------------------------------

/**
 * True if `candidate` is *eligible* for Auto-DJ selection:
 *   - it has both `bpm` and `camelot` analysis, and
 *   - its BPM is finite and > 0, and
 *   - its `camelot` string is non-empty (the type already enforces
 *     it's a valid code; the runtime check defends against malformed
 *     JSON from the SQLite cache).
 */
export function isEligible(candidate: AnalyzedTrack): boolean {
  if (
    candidate.bpm === undefined ||
    candidate.bpm <= 0 ||
    !Number.isFinite(candidate.bpm)
  ) {
    return false;
  }
  if (candidate.camelot === undefined || candidate.camelot.length === 0) {
    return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Engine
// ---------------------------------------------------------------------------

export interface AutoDjEngineOptions {
  /**
   * Number of leading candidates (in pool order) to consider for the
   * BPM fallback heuristic. Defaults to `DEFAULT_FALLBACK_LOOKAHEAD` (5).
   */
  fallbackLookahead?: number;
}

/**
 * Pure next-track selector. Construct once with the pool, then call
 * `selectNext(current)` on every track transition.
 *
 * The engine treats `pool` as immutable — it never mutates, sorts, or
 * filters the original array. All derived arrays are locals.
 */
export class AutoDjEngine {
  private readonly pool: ReadonlyArray<AnalyzedTrack>;
  private readonly fallbackLookahead: number;

  constructor(pool: ReadonlyArray<AnalyzedTrack>, options: AutoDjEngineOptions = {}) {
    const lookahead = options.fallbackLookahead ?? DEFAULT_FALLBACK_LOOKAHEAD;
    if (!Number.isInteger(lookahead) || lookahead < 1) {
      throw new RangeError(
        `AutoDjEngine: fallbackLookahead must be a positive integer, got ${lookahead}`,
      );
    }
    this.pool = pool;
    this.fallbackLookahead = lookahead;
  }

  /** Read-only access to the underlying pool (used in tests). */
  get candidates(): ReadonlyArray<AnalyzedTrack> {
    return this.pool;
  }

  /** Read-only access to the lookahead setting (used in tests). */
  get lookAhead(): number {
    return this.fallbackLookahead;
  }

  /**
   * Compute the full scoring breakdown for a single (current, candidate)
   * pair. Exposed so the UI can rank candidates for "Next up" display
   * even when only one will be auto-selected.
   *
   * The score is well-defined even when `candidate` is not eligible:
   * unanalysed candidates score 0 on both axes. The engine's
   * `selectNext` filters them out before scoring.
   */
  scoreCandidate(current: AnalyzedTrack, candidate: AnalyzedTrack): CandidateScore {
    const camelot =
      current.camelot !== undefined && candidate.camelot !== undefined
        ? camelotScore(current.camelot, candidate.camelot)
        : 0;
    const bpmD =
      current.bpm !== undefined && candidate.bpm !== undefined
        ? bpmDelta(current.bpm, candidate.bpm)
        : 1; // missing BPM = worst case
    const bpmAxis = 1 - bpmD;
    const combined = CAMELOT_WEIGHT * camelot + BPM_WEIGHT * bpmAxis;

    const reason = classifyReason(current, candidate, camelot, bpmD);
    return {
      track: candidate,
      camelotScore: camelot,
      bpmDelta: bpmD,
      combined,
      reason,
    };
  }

  /**
   * Pick the next track to play, given `current`.
   *
   * Algorithm:
   *   1. Filter `pool` to eligible candidates (must have BPM + Camelot,
   *      and must not be the same track id as `current`).
   *   2. Score every candidate with `scoreCandidate`.
   *   3. Take the compatible subset
   *      (`camelotScore >= 1` AND `bpmPasses(bpmDelta)`).
   *   4. Sort compatible subset by combined DESC, then bpmDelta ASC
   *      (deterministic tiebreak — see JSDoc below).
   *   5. If non-empty: return the top.
   *   6. Else: fallback — pick the closest-BPM candidate among the
   *      first `fallbackLookahead` eligible candidates (after the
   *      same-track-id filter), labelled `reason: 'fallback'`.
   *   7. If still nothing: return `null`.
   *
   * Tiebreak rationale: when two candidates share the same `combined`
   * score, the one with the smaller BPM delta is preferred. This is
   * stable and intuitive — it avoids random tie-break flips across
   * runs, and it matches what a human DJ would do (tempo first,
   * within the same harmonic bucket). The final tiebreak is track id
   * ASC for absolute determinism.
   *
   * @returns The next track, or `null` if the pool has no eligible
   *          candidates (excluding `current` itself).
   */
  selectNext(current: AnalyzedTrack): AnalyzedTrack | null {
    const eligible = filterEligible(this.pool, current);
    if (eligible.length === 0) return null;

    const scored = eligible.map((c) => this.scoreCandidate(current, c));

    const compatible = scored.filter(
      (s) => s.camelotScore >= 1 && bpmPassesFromScore(s.bpmDelta),
    );
    if (compatible.length > 0) {
      return pickTop(compatible)[0]!.track;
    }

    return this.fallbackPick(current, eligible);
  }

  /**
   * Score and rank every eligible candidate. Used by tests and by
   * future UI features ("Next up: ranked list"). Returns candidates
   * sorted by `combined` DESC, then `bpmDelta` ASC, then `track.id`
   * ASC for absolute determinism.
   */
  rankCandidates(current: AnalyzedTrack): CandidateScore[] {
    const eligible = filterEligible(this.pool, current);
    return pickTop(eligible.map((c) => this.scoreCandidate(current, c)));
  }

  // -----------------------------------------------------------------------
  // Internals
  // -----------------------------------------------------------------------

  private fallbackPick(
    current: AnalyzedTrack,
    eligible: AnalyzedTrack[],
  ): AnalyzedTrack | null {
    const window = eligible.slice(0, this.fallbackLookahead);
    if (window.length === 0) return null;

    let best: AnalyzedTrack | null = null;
    let bestDelta = Infinity;
    for (const c of window) {
      const d = bpmDelta(current.bpm ?? 0, c.bpm ?? 0);
      if (d < bestDelta) {
        bestDelta = d;
        best = c;
      }
    }
    return best;
  }
}

// ---------------------------------------------------------------------------
// Helpers (module-level, pure)
// ---------------------------------------------------------------------------

/** Wrap `bpmPasses` so the engine doesn't need to import the raw delta. */
function bpmPassesFromScore(d: number): boolean {
  return d <= BPM_TOLERANCE_MAX;
}

/**
 * Filter pool to entries that are eligible AND not the current track.
 * Pure: returns a new array.
 */
function filterEligible(
  pool: ReadonlyArray<AnalyzedTrack>,
  current: AnalyzedTrack,
): AnalyzedTrack[] {
  const out: AnalyzedTrack[] = [];
  for (const c of pool) {
    if (c.id === current.id) continue;
    if (!isEligible(c)) continue;
    out.push(c);
  }
  return out;
}

/** Deterministic sort: combined DESC, then bpmDelta ASC, then track.id ASC. */
function pickTop(scored: CandidateScore[]): CandidateScore[] {
  return [...scored].sort((a, b) => {
    if (b.combined !== a.combined) return b.combined - a.combined;
    if (a.bpmDelta !== b.bpmDelta) return a.bpmDelta - b.bpmDelta;
    if (a.track.id < b.track.id) return -1;
    if (a.track.id > b.track.id) return 1;
    return 0;
  });
}

/** Compute reason bucket for a scored candidate. */
function classifyReason(
  current: AnalyzedTrack,
  candidate: AnalyzedTrack,
  camelot: number,
  bpmD: number,
): CandidateReason {
  if (
    camelot >= 1.0 &&
    current.bpm !== undefined &&
    candidate.bpm !== undefined &&
    bpmPreferred(current.bpm, candidate.bpm)
  ) {
    return 'perfect';
  }
  if (camelot >= 0.8 && bpmD <= BPM_TOLERANCE_MAX) {
    return 'good';
  }
  if (bpmD <= BPM_TOLERANCE_MAX) {
    return 'tolerable';
  }
  return 'fallback';
}

// Re-export the helper to keep the module self-documenting and to make
// the dependency graph explicit in unit-test snapshots.
export { bpmPasses };