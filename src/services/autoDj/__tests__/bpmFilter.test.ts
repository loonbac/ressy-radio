import { describe, it, expect } from 'vitest';
import {
  delta,
  passes,
  isPreferred,
  BPM_TOLERANCE_PREFERRED,
  BPM_TOLERANCE_MAX,
} from '../bpmFilter';

describe('bpmFilter', () => {
  // ---------------------------------------------------------------------
  // delta — symmetry and basic math
  // ---------------------------------------------------------------------
  describe('delta', () => {
    it('returns 0 for identical values', () => {
      expect(delta(128, 128)).toBe(0);
      expect(delta(0, 0)).toBe(0);
      expect(delta(120.5, 120.5)).toBe(0);
    });

    it('is symmetric (|a - b| / max(a, b))', () => {
      expect(delta(128, 140)).toBeCloseTo(delta(140, 128), 10);
      expect(delta(100, 80)).toBeCloseTo(delta(80, 100), 10);
      expect(delta(90, 110)).toBeCloseTo(delta(110, 90), 10);
    });

    it('returns the relative delta as a fraction (not percent)', () => {
      // 128 → 140 is 12/140 ≈ 0.0857, not 12%.
      expect(delta(128, 140)).toBeCloseTo(12 / 140, 10);
    });

    it('returns 0.20 exactly at the ±20% boundary', () => {
      // 100 → 80 → 20/100 = 0.20 (using max denominator)
      expect(delta(100, 80)).toBe(0.2);
    });

    it('returns ~0.086 for 128→140 (within the preferred band)', () => {
      // 12 / 140 ≈ 0.0857. We use `max` as the denominator, not 128,
      // so the delta is smaller than the naïve 12/128 = 0.094.
      expect(delta(128, 140)).toBeGreaterThan(0.08);
      expect(delta(128, 140)).toBeLessThan(0.09);
    });
  });

  // ---------------------------------------------------------------------
  // delta — edge cases
  // ---------------------------------------------------------------------
  describe('delta edge cases', () => {
    it('returns 1 (max delta) when exactly one BPM is zero', () => {
      expect(delta(0, 128)).toBe(1);
      expect(delta(128, 0)).toBe(1);
    });

    it('returns 1 when one BPM is negative', () => {
      // Defensive: real callers won't pass negatives, but the helper
      // shouldn't divide by a negative max.
      expect(delta(-10, 128)).toBe(1);
      expect(delta(128, -10)).toBe(1);
    });

    it('returns NaN if either input is NaN (does not throw)', () => {
      expect(Number.isNaN(delta(NaN, 128))).toBe(true);
      expect(Number.isNaN(delta(128, NaN))).toBe(true);
    });
  });

  // ---------------------------------------------------------------------
  // passes — boundary behaviour
  // ---------------------------------------------------------------------
  describe('passes', () => {
    it('accepts identical BPMs against the default (MAX) tolerance', () => {
      expect(passes(128, 128)).toBe(true);
    });

    it('accepts BPMs within ±20% under the default tolerance', () => {
      expect(passes(100, 120)).toBe(true); // 20% exact
      expect(passes(128, 140)).toBe(true); // ~9.4%
      expect(passes(80, 96)).toBe(true);   // 20%
    });

    it('rejects BPMs beyond ±20% under the default tolerance', () => {
      expect(passes(128, 165)).toBe(false); // ~29%
      expect(passes(100, 130)).toBe(false); // 30%
    });

    it('honours an explicit tolerance parameter', () => {
      // 128 → 140 is ~9.4% — passes ±10%, fails ±5%.
      expect(passes(128, 140, 0.10)).toBe(true);
      expect(passes(128, 140, 0.05)).toBe(false);
    });

    it('is inclusive at the boundary (`<=`)', () => {
      // 20% is the inclusive edge.
      expect(passes(100, 120, 0.20)).toBe(true);
      // 10% is the inclusive edge.
      expect(passes(100, 110, 0.10)).toBe(true);
    });

    it('exports BPM_TOLERANCE_PREFERRED and BPM_TOLERANCE_MAX', () => {
      expect(BPM_TOLERANCE_PREFERRED).toBe(0.10);
      expect(BPM_TOLERANCE_MAX).toBe(0.20);
    });
  });

  // ---------------------------------------------------------------------
  // isPreferred — preferred band gating
  // ---------------------------------------------------------------------
  describe('isPreferred', () => {
    it('returns true inside ±10%', () => {
      expect(isPreferred(128, 140)).toBe(true); // ~9.4%
      expect(isPreferred(100, 108)).toBe(true); //  8%
      expect(isPreferred(120, 110)).toBe(true); // ~8.3%
    });

    it('returns false outside ±10% (but possibly inside ±20%)', () => {
      expect(isPreferred(100, 115)).toBe(false); // 15% — tolerable but not preferred
      expect(isPreferred(100, 120)).toBe(false); // 20% — at the hard boundary
    });

    it('returns false beyond ±20%', () => {
      expect(isPreferred(100, 130)).toBe(false);
      expect(isPreferred(80, 100)).toBe(false);
    });
  });
});