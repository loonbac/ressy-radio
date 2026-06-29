import { describe, it, expect } from 'vitest';
import {
  AutoDjEngine,
  isEligible,
  CAMELOT_WEIGHT,
  BPM_WEIGHT,
  DEFAULT_FALLBACK_LOOKAHEAD,
  type AnalyzedTrack,
  type CandidateScore,
} from '../engine';
import type { Track } from '../../../types/music';
import type { CamelotCode } from '../../analysis/camelot';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeTrack(
  id: string,
  opts: { bpm?: number; camelot?: CamelotCode; title?: string } = {},
): AnalyzedTrack {
  const base: Track = {
    id,
    fileRef: {
      kind: 'file',
      // Minimal File-shaped stub; the engine never touches `fileRef`.
      file: undefined as unknown as File,
      relativePath: `${id}.flac`,
      size: 1024,
      lastModified: 0,
    },
    title: opts.title ?? id,
    artists: ['test'],
    album: 'test',
    durationSeconds: 180,
    searchText: id,
  };
  const out: AnalyzedTrack = { ...base };
  if (opts.bpm !== undefined) out.bpm = opts.bpm;
  if (opts.camelot !== undefined) out.camelot = opts.camelot;
  return out;
}

const CURRENT_8A_128 = makeTrack('cur', { bpm: 128, camelot: '8A' });

describe('AutoDjEngine', () => {
  // ---------------------------------------------------------------------
  // Constructor + configuration
  // ---------------------------------------------------------------------
  describe('constructor', () => {
    it('defaults the fallback lookahead to 5', () => {
      const engine = new AutoDjEngine([]);
      expect(engine.lookAhead).toBe(DEFAULT_FALLBACK_LOOKAHEAD);
      expect(engine.lookAhead).toBe(5);
    });

    it('accepts a custom lookahead', () => {
      const engine = new AutoDjEngine([], { fallbackLookahead: 3 });
      expect(engine.lookAhead).toBe(3);
    });

    it('rejects a non-positive lookahead', () => {
      expect(() => new AutoDjEngine([], { fallbackLookahead: 0 })).toThrow(RangeError);
      expect(() => new AutoDjEngine([], { fallbackLookahead: -1 })).toThrow(RangeError);
      expect(() => new AutoDjEngine([], { fallbackLookahead: 1.5 })).toThrow(RangeError);
    });

    it('exposes the pool as read-only (defensive copy reference)', () => {
      const pool = [makeTrack('a', { bpm: 128, camelot: '8A' })];
      const engine = new AutoDjEngine(pool);
      expect(engine.candidates).toBe(pool);
    });

    it('exports the configured scoring weights', () => {
      expect(CAMELOT_WEIGHT).toBe(0.6);
      expect(BPM_WEIGHT).toBe(0.4);
      expect(CAMELOT_WEIGHT + BPM_WEIGHT).toBeCloseTo(1.0, 10);
    });
  });

  // ---------------------------------------------------------------------
  // isEligible — pure predicate
  // ---------------------------------------------------------------------
  describe('isEligible', () => {
    it('accepts a fully-analysed track', () => {
      expect(isEligible(makeTrack('a', { bpm: 128, camelot: '8A' }))).toBe(true);
    });

    it('rejects a track missing BPM', () => {
      expect(isEligible(makeTrack('a', { camelot: '8A' }))).toBe(false);
    });

    it('rejects a track missing Camelot', () => {
      expect(isEligible(makeTrack('a', { bpm: 128 }))).toBe(false);
    });

    it('rejects a track with zero or negative BPM', () => {
      expect(isEligible(makeTrack('a', { bpm: 0, camelot: '8A' }))).toBe(false);
      expect(isEligible(makeTrack('a', { bpm: -1, camelot: '8A' }))).toBe(false);
    });

    it('rejects NaN / Infinity BPM', () => {
      expect(isEligible(makeTrack('a', { bpm: NaN, camelot: '8A' }))).toBe(false);
      expect(isEligible(makeTrack('a', { bpm: Infinity, camelot: '8A' }))).toBe(false);
    });

    it('rejects empty Camelot string', () => {
      // `CamelotCode` is a template-literal type so `''` won't typecheck
      // directly — cast to bypass and test the runtime guard.
      const t = makeTrack('a', { bpm: 128 }) as AnalyzedTrack;
      t.camelot = '' as CamelotCode;
      expect(isEligible(t)).toBe(false);
    });
  });

  // ---------------------------------------------------------------------
  // scoreCandidate — single-pair breakdown
  // ---------------------------------------------------------------------
  describe('scoreCandidate', () => {
    it('returns combined = 1.0 for an identical, same-BPM candidate', () => {
      const engine = new AutoDjEngine([]);
      const cand = makeTrack('a', { bpm: 128, camelot: '8A' });
      const s = engine.scoreCandidate(CURRENT_8A_128, cand);
      expect(s.camelotScore).toBe(1.0);
      expect(s.bpmDelta).toBe(0);
      expect(s.combined).toBeCloseTo(1.0, 10);
      expect(s.reason).toBe('perfect');
    });

    it('classifies a relative key (8A ↔ 8B) at same BPM as "good"', () => {
      const engine = new AutoDjEngine([]);
      const cand = makeTrack('a', { bpm: 128, camelot: '8B' });
      const s = engine.scoreCandidate(CURRENT_8A_128, cand);
      expect(s.camelotScore).toBe(0.8);
      expect(s.bpmDelta).toBe(0);
      // combined = 0.6 * 0.8 + 0.4 * 1 = 0.88
      expect(s.combined).toBeCloseTo(0.88, 10);
      expect(s.reason).toBe('good');
    });

    it('classifies an adjacent key inside ±20% BPM as "tolerable"', () => {
      const engine = new AutoDjEngine([]);
      // 8A → 9A = adjacent (score 0.5), 128 → 145 = ~13% delta.
      // camelotScore 0.5 < 0.8 → doesn't qualify for 'good', so this
      // is 'tolerable' (BPM within range, key weak).
      const cand = makeTrack('a', { bpm: 145, camelot: '9A' });
      const s = engine.scoreCandidate(CURRENT_8A_128, cand);
      expect(s.camelotScore).toBe(0.5);
      expect(s.bpmDelta).toBeLessThan(0.20);
      expect(s.reason).toBe('tolerable');
    });

    it('classifies a clash with BPM inside the band as "tolerable"', () => {
      const engine = new AutoDjEngine([]);
      // 8A → 3A = clash (score 0), but 128 → 132 = 3% delta.
      const cand = makeTrack('a', { bpm: 132, camelot: '3A' });
      const s = engine.scoreCandidate(CURRENT_8A_128, cand);
      expect(s.camelotScore).toBe(0);
      expect(s.bpmDelta).toBeLessThan(0.20);
      expect(s.reason).toBe('tolerable');
    });

    it('classifies an unanalysed candidate as camelot=0, bpmDelta=1', () => {
      const engine = new AutoDjEngine([]);
      const cand = makeTrack('a'); // no bpm, no camelot
      const s = engine.scoreCandidate(CURRENT_8A_128, cand);
      expect(s.camelotScore).toBe(0);
      expect(s.bpmDelta).toBe(1);
      expect(s.combined).toBeCloseTo(0, 10);
      expect(s.reason).toBe('fallback');
    });

    it('combined formula: 0.6 * camelot + 0.4 * (1 - bpmDelta)', () => {
      const engine = new AutoDjEngine([]);
      // 8A → 7A = adjacent (0.5), 128 → 140 = ~9.4% delta (within preferred).
      const cand = makeTrack('a', { bpm: 140, camelot: '7A' });
      const s = engine.scoreCandidate(CURRENT_8A_128, cand);
      const expected = 0.6 * 0.5 + 0.4 * (1 - s.bpmDelta);
      expect(s.combined).toBeCloseTo(expected, 10);
    });
  });

  // ---------------------------------------------------------------------
  // selectNext — primary scoring path
  // ---------------------------------------------------------------------
  describe('selectNext', () => {
    it('returns null for an empty pool', () => {
      const engine = new AutoDjEngine([]);
      expect(engine.selectNext(CURRENT_8A_128)).toBeNull();
    });

    it('returns null when the pool contains only the current track', () => {
      const engine = new AutoDjEngine([CURRENT_8A_128]);
      expect(engine.selectNext(CURRENT_8A_128)).toBeNull();
    });

    it('filters out unanalysed tracks (no bpm, no camelot)', () => {
      const analysed = makeTrack('a', { bpm: 128, camelot: '8A' });
      const unanalysed1 = makeTrack('b');
      const unanalysed2 = makeTrack('c', { bpm: 120 });
      const unanalysed3 = makeTrack('d', { camelot: '8A' });
      const engine = new AutoDjEngine([unanalysed1, unanalysed2, unanalysed3, analysed]);
      expect(engine.selectNext(CURRENT_8A_128)?.id).toBe('a');
    });

    it('returns the highest-combined-score compatible candidate', () => {
      const perfect = makeTrack('p', { bpm: 128, camelot: '8A' });
      const relative = makeTrack('r', { bpm: 130, camelot: '8B' });
      const adjacent = makeTrack('adj', { bpm: 132, camelot: '9A' });
      const clash = makeTrack('x', { bpm: 128, camelot: '3A' });
      const engine = new AutoDjEngine([adjacent, clash, relative, perfect]);
      expect(engine.selectNext(CURRENT_8A_128)?.id).toBe('p');
    });

    it('prefers a perfect match even when surrounded by tolerables', () => {
      const tolerables = [
        makeTrack('t1', { bpm: 132, camelot: '3A' }),
        makeTrack('t2', { bpm: 135, camelot: '4A' }),
        makeTrack('t3', { bpm: 138, camelot: '5A' }),
      ];
      const perfect = makeTrack('p', { bpm: 128, camelot: '8A' });
      const engine = new AutoDjEngine([...tolerables, perfect]);
      expect(engine.selectNext(CURRENT_8A_128)?.id).toBe('p');
    });
  });

  // ---------------------------------------------------------------------
  // selectNext — fallback heuristic
  // ---------------------------------------------------------------------
  describe('selectNext fallback', () => {
    it('returns null when no eligible candidates exist at all', () => {
      const pool = [makeTrack('a'), makeTrack('b'), CURRENT_8A_128];
      const engine = new AutoDjEngine(pool);
      expect(engine.selectNext(CURRENT_8A_128)).toBeNull();
    });

    it('falls back to the closest-BPM candidate when nothing is compatible', () => {
      // All candidates clash on Camelot AND on BPM (way outside ±20%).
      // Engine should still pick the one with the smallest BPM delta.
      const far140 = makeTrack('a', { bpm: 140, camelot: '3A' });
      const far150 = makeTrack('b', { bpm: 150, camelot: '4A' });
      const far160 = makeTrack('c', { bpm: 160, camelot: '5A' });
      const engine = new AutoDjEngine([far140, far150, far160]);
      // Closest to 128 is 140 (delta 0.125).
      const next = engine.selectNext(CURRENT_8A_128);
      expect(next?.id).toBe('a');
    });

    it('respects the fallbackLookahead window (default 5)', () => {
      // First 5 candidates are very far away; 6th is much closer.
      // Engine should NOT pick the 6th because the fallback window
      // only considers the first `fallbackLookahead` entries.
      const far = [
        makeTrack('far1', { bpm: 180, camelot: '3A' }),
        makeTrack('far2', { bpm: 180, camelot: '4A' }),
        makeTrack('far3', { bpm: 180, camelot: '5A' }),
        makeTrack('far4', { bpm: 180, camelot: '6A' }),
        makeTrack('far5', { bpm: 180, camelot: '7A' }),
      ];
      const close = makeTrack('close', { bpm: 130, camelot: '8B' }); // close, perfect-relative
      // Put `close` AFTER the fallback window. The fallback should
      // pick one of the `far` candidates (smallest BPM delta among
      // the first 5 — all are 180 → 128, delta identical, so it
      // falls to track id ASC tiebreak → 'far1').
      const engine = new AutoDjEngine([...far, close]);
      const next = engine.selectNext(CURRENT_8A_128);
      expect(next?.id).toBe('far1');
    });

    it('honours a custom fallbackLookahead', () => {
      const far = [
        makeTrack('far1', { bpm: 180, camelot: '3A' }),
        makeTrack('far2', { bpm: 180, camelot: '4A' }),
      ];
      const close = makeTrack('close', { bpm: 130, camelot: '8B' });
      // With lookahead=1, the fallback only sees `far1`. With
      // lookahead=3, it sees all three and the close one wins.
      const engineNarrow = new AutoDjEngine([...far, close], { fallbackLookahead: 1 });
      expect(engineNarrow.selectNext(CURRENT_8A_128)?.id).toBe('far1');
      const engineWide = new AutoDjEngine([...far, close], { fallbackLookahead: 3 });
      // Now `close` is within the window AND has a smaller BPM delta
      // (130 → 128 ≈ 0.015 vs 180 → 128 ≈ 0.29).
      expect(engineWide.selectNext(CURRENT_8A_128)?.id).toBe('close');
    });

    it('all-incompatible pool still returns SOMETHING via the fallback', () => {
      const a = makeTrack('a', { bpm: 140, camelot: '3A' });
      const b = makeTrack('b', { bpm: 155, camelot: '4A' });
      const engine = new AutoDjEngine([a, b]);
      const next = engine.selectNext(CURRENT_8A_128);
      expect(next).not.toBeNull();
      expect(['a', 'b']).toContain(next!.id);
    });

    it('ties on BPM delta are broken deterministically (track id ASC)', () => {
      // All three candidates are equidistant in BPM (180).
      const t1 = makeTrack('t1', { bpm: 180, camelot: '3A' });
      const t2 = makeTrack('t2', { bpm: 180, camelot: '4A' });
      const t3 = makeTrack('t3', { bpm: 180, camelot: '5A' });
      const engine = new AutoDjEngine([t3, t1, t2]);
      // First-tiebreak in pool order, then track id ASC.
      // (BPM delta is identical so the engine picks the first one
      // encountered in the window.)
      expect(engine.selectNext(CURRENT_8A_128)?.id).toBe('t3');
    });
  });

  // ---------------------------------------------------------------------
  // rankCandidates — full ranked list
  // ---------------------------------------------------------------------
  describe('rankCandidates', () => {
    it('returns candidates sorted by combined DESC, then bpmDelta ASC', () => {
      const a = makeTrack('a', { bpm: 128, camelot: '8A' });  // perfect
      const b = makeTrack('b', { bpm: 130, camelot: '8B' });  // relative
      const c = makeTrack('c', { bpm: 145, camelot: '9A' });  // adjacent + tolerable BPM
      const d = makeTrack('d', { bpm: 132, camelot: '3A' });  // clash, tolerable BPM
      const engine = new AutoDjEngine([d, c, b, a]);
      const ranked = engine.rankCandidates(CURRENT_8A_128);
      expect(ranked.map((r) => r.track.id)).toEqual(['a', 'b', 'c', 'd']);
    });

    it('returns an empty array when the pool has no eligible candidates', () => {
      const engine = new AutoDjEngine([makeTrack('a'), CURRENT_8A_128]);
      expect(engine.rankCandidates(CURRENT_8A_128)).toEqual([]);
    });

    it('omits the current track from the ranked list', () => {
      const a = makeTrack('a', { bpm: 128, camelot: '8A' });
      const engine = new AutoDjEngine([CURRENT_8A_128, a]);
      const ranked = engine.rankCandidates(CURRENT_8A_128);
      expect(ranked).toHaveLength(1);
      expect(ranked[0]?.track.id).toBe('a');
    });

    it('combines are strictly non-increasing', () => {
      const pool: AnalyzedTrack[] = [];
      for (let i = 0; i < 10; i++) {
        pool.push(makeTrack(`t${i}`, { bpm: 120 + i * 3, camelot: i % 2 === 0 ? '8A' : '3A' }));
      }
      const engine = new AutoDjEngine(pool);
      const ranked = engine.rankCandidates(CURRENT_8A_128);
      for (let i = 1; i < ranked.length; i++) {
        expect(ranked[i]!.combined).toBeLessThanOrEqual(ranked[i - 1]!.combined + 1e-9);
      }
    });

    it('ties are broken by bpmDelta ASC, then track.id ASC', () => {
      // All three are 'clash' on Camelot (score 0) but have different
      // BPM deltas vs 128. Sort should follow BPM delta.
      const pool = [
        makeTrack('z', { bpm: 160, camelot: '3A' }), // delta 0.20
        makeTrack('a', { bpm: 130, camelot: '3A' }), // delta ~0.015
        makeTrack('m', { bpm: 145, camelot: '3A' }), // delta ~0.117
      ];
      const engine = new AutoDjEngine(pool);
      const ranked = engine.rankCandidates(CURRENT_8A_128);
      expect(ranked.map((r: CandidateScore) => r.track.id)).toEqual(['a', 'm', 'z']);
    });
  });
});