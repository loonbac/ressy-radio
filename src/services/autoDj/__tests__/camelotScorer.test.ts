import { describe, it, expect } from 'vitest';
import {
  score,
  isCompatible,
  verdict,
  type CamelotVerdict,
} from '../camelotScorer';
import { compatibility, type CamelotCode } from '../../analysis/camelot';

describe('camelotScorer', () => {
  // ---------------------------------------------------------------------
  // score — exact mapping
  // ---------------------------------------------------------------------
  describe('score', () => {
    it('returns 1.0 for an identical code', () => {
      expect(score('8A', '8A')).toBe(1.0);
      expect(score('1B', '1B')).toBe(1.0);
      expect(score('12A', '12A')).toBe(1.0);
    });

    it('returns 0.8 for a relative major/minor pair (same number, opposite letter)', () => {
      expect(score('8A', '8B')).toBe(0.8);
      expect(score('8B', '8A')).toBe(0.8);
      expect(score('3A', '3B')).toBe(0.8);
    });

    it('returns 0.5 for an adjacent code (±1 mod 12, same letter)', () => {
      expect(score('8A', '9A')).toBe(0.5);
      expect(score('8A', '7A')).toBe(0.5);
      // Wrap: 12A and 1A are adjacent on the wheel.
      expect(score('12A', '1A')).toBe(0.5);
      expect(score('1A', '12A')).toBe(0.5);
    });

    it('returns 0.0 for a clash (>1 step on the wheel or different letter)', () => {
      // Different number AND different letter = clash.
      expect(score('8A', '3B')).toBe(0.0);
      // Two steps apart (still same letter) = clash.
      expect(score('8A', '6A')).toBe(0.0);
    });

    it('always returns a value in [0, 1]', () => {
      const codes: CamelotCode[] = [
        '1A', '1B', '2A', '2B', '3A', '3B', '4A', '4B',
        '5A', '5B', '6A', '6B', '7A', '7B', '8A', '8B',
        '9A', '9B', '10A', '10B', '11A', '11B', '12A', '12B',
      ];
      for (const current of codes) {
        for (const candidate of codes) {
          const s = score(current, candidate);
          expect(s).toBeGreaterThanOrEqual(0);
          expect(s).toBeLessThanOrEqual(1);
        }
      }
    });
  });

  // ---------------------------------------------------------------------
  // isCompatible — gating predicate
  // ---------------------------------------------------------------------
  describe('isCompatible', () => {
    it('is true for identical / relative / adjacent', () => {
      expect(isCompatible('8A', '8A')).toBe(true);
      expect(isCompatible('8A', '8B')).toBe(true);
      expect(isCompatible('8A', '7A')).toBe(true);
      expect(isCompatible('8A', '9A')).toBe(true);
    });

    it('is false for anything beyond adjacent on the wheel', () => {
      expect(isCompatible('8A', '3A')).toBe(false);
      expect(isCompatible('8A', '6A')).toBe(false);
      expect(isCompatible('8A', '11A')).toBe(false);
    });

    it('agrees with PR-6 `compatibility >= 1`', () => {
      const codes: CamelotCode[] = [
        '1A', '2A', '3A', '4A', '5A', '6A', '7A', '8A', '9A', '10A', '11A', '12A',
      ];
      for (const current of codes) {
        for (const candidate of codes) {
          const expected = compatibility(current, candidate) >= 1;
          expect(isCompatible(current, candidate)).toBe(expected);
        }
      }
    });
  });

  // ---------------------------------------------------------------------
  // verdict — debug / reason labels
  // ---------------------------------------------------------------------
  describe('verdict', () => {
    const CASES: ReadonlyArray<readonly [CamelotCode, CamelotCode, CamelotVerdict]> = [
      ['8A', '8A', 'perfect'],
      ['8A', '8B', 'relative'],
      ['8A', '9A', 'adjacent'],
      ['8A', '3A', 'clash'],
      ['12A', '1A', 'adjacent'], // wrap
    ];

    it('labels each compatibility bucket correctly', () => {
      for (const [current, candidate, expected] of CASES) {
        expect(verdict(current, candidate)).toBe(expected);
      }
    });
  });
});