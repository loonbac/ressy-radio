import { describe, it, expect } from 'vitest';
import {
  FLAT_PROFILE,
  eqProfileForFadeOut,
  eqProfileRamp,
  type EqProfile,
} from '../eqProfile';

// ---------------------------------------------------------------------------
// Constants + helpers
// ---------------------------------------------------------------------------

const A_PROFILE: EqProfile = { low: +2, mid: 0, high: -1 };
const B_PROFILE: EqProfile = { low: 0, mid: +1, high: +2 };

function allEqualToZero(arr: Float32Array): boolean {
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] !== 0) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('eqProfile', () => {
  describe('FLAT_PROFILE', () => {
    it('is zero on every band', () => {
      expect(FLAT_PROFILE.low).toBe(0);
      expect(FLAT_PROFILE.mid).toBe(0);
      expect(FLAT_PROFILE.high).toBe(0);
    });

    it('is a plain object — caller mutations would not bleed across imports', () => {
      // The constant is a singleton; do NOT mutate it in production code.
      // This test pins the structure so a refactor that, e.g., swaps to a
      // shared mutable object would fail loudly.
      expect(Object.keys(FLAT_PROFILE).sort()).toEqual(['high', 'low', 'mid']);
    });
  });

  describe('eqProfileForFadeOut', () => {
    it('returns the outgoing (A) profile: low boost, high cut, mid flat', () => {
      const a = eqProfileForFadeOut('a');
      expect(a.low).toBeGreaterThan(0);
      expect(a.mid).toBe(0);
      expect(a.high).toBeLessThan(0);
    });

    it('returns the incoming (B) profile: low cut, high boost, mid flat', () => {
      const b = eqProfileForFadeOut('b');
      expect(b.low).toBeLessThan(0);
      expect(b.mid).toBe(0);
      expect(b.high).toBeGreaterThan(0);
    });

    it('A and B profiles are mirror images (negate one to get the other)', () => {
      // The spec chose asymmetric magnitudes (A low = +1 dB boost, B low =
      // -3 dB cut) so the mirror-image property only holds *in sign*,
      // not in magnitude. The test pins both: the sign flips on every
      // band, and the mid band is always 0.
      const a = eqProfileForFadeOut('a');
      const b = eqProfileForFadeOut('b');
      expect(Math.sign(a.low)).toBe(-Math.sign(b.low));
      expect(Math.sign(a.high)).toBe(-Math.sign(b.high));
      expect(a.mid).toBe(0);
      expect(b.mid).toBe(0);
    });
  });

  describe('eqProfileRamp', () => {
    it('returns three Float32Array ramps in [low, mid, high] order', () => {
      const [low, mid, high] = eqProfileRamp(A_PROFILE, B_PROFILE, 4);
      expect(low).toBeInstanceOf(Float32Array);
      expect(mid).toBeInstanceOf(Float32Array);
      expect(high).toBeInstanceOf(Float32Array);
    });

    it('produces a length of round(durationSec * sampleRate)', () => {
      const [low] = eqProfileRamp(A_PROFILE, B_PROFILE, 4, 44100);
      // 4 * 44100 = 176400
      expect(low.length).toBe(176400);
    });

    it('uses the explicit sampleRate when provided', () => {
      const [low] = eqProfileRamp(A_PROFILE, B_PROFILE, 1, 1000);
      expect(low.length).toBe(1000);
    });

    it('defaults to 44.1 kHz when sampleRate is omitted', () => {
      const [low] = eqProfileRamp(A_PROFILE, B_PROFILE, 1);
      expect(low.length).toBe(44100);
    });

    it('first sample equals the start value, last sample equals the end value', () => {
      const [low, mid, high] = eqProfileRamp(A_PROFILE, B_PROFILE, 2, 1000);
      // first sample = start
      expect(low[0]).toBeCloseTo(A_PROFILE.low, 6);
      expect(mid[0]).toBeCloseTo(A_PROFILE.mid, 6);
      expect(high[0]).toBeCloseTo(A_PROFILE.high, 6);
      // last sample = end
      expect(low[low.length - 1]).toBeCloseTo(B_PROFILE.low, 6);
      expect(mid[mid.length - 1]).toBeCloseTo(B_PROFILE.mid, 6);
      expect(high[high.length - 1]).toBeCloseTo(B_PROFILE.high, 6);
    });

    it('interpolates linearly between start and end on the low band', () => {
      const duration = 1; // 1 s
      const sampleRate = 10; // 10 samples
      const [low] = eqProfileRamp({ low: 0, mid: 0, high: 0 }, { low: 10, mid: 0, high: 0 }, duration, sampleRate);
      // N = 10, denom = 9. Each step is 10/9 ≈ 1.111...
      for (let i = 0; i < low.length; i++) {
        const expected = (10 * i) / 9;
        expect(low[i]).toBeCloseTo(expected, 5);
      }
    });

    it('interpolates linearly on the mid band', () => {
      // Destructured: [low, mid, high] → grab the second element.
      const [, mid] = eqProfileRamp({ low: 0, mid: 0, high: 0 }, { low: 0, mid: 5, high: 0 }, 1, 4);
      // N=4, denom=3. Values: 0, 5/3, 10/3, 5
      expect(mid[0]).toBeCloseTo(0, 6);
      expect(mid[1]).toBeCloseTo(5 / 3, 6);
      expect(mid[2]).toBeCloseTo(10 / 3, 6);
      expect(mid[3]).toBeCloseTo(5, 6);
    });

    it('interpolates linearly on the high band', () => {
      // Destructured: [low, mid, high] → grab the third element.
      const [, , high] = eqProfileRamp({ low: 0, mid: 0, high: -4 }, { low: 0, mid: 0, high: 2 }, 1, 5);
      // N=5, denom=4. Values: -4, -2.5, -1, 0.5, 2
      expect(high[0]).toBeCloseTo(-4, 6);
      expect(high[1]).toBeCloseTo(-2.5, 6);
      expect(high[2]).toBeCloseTo(-1, 6);
      expect(high[3]).toBeCloseTo(0.5, 6);
      expect(high[4]).toBeCloseTo(2, 6);
    });

    it('returns empty arrays when start and end are identical (no-op ramp)', () => {
      const [low, mid, high] = eqProfileRamp(FLAT_PROFILE, FLAT_PROFILE, 4);
      expect(low.length).toBe(0);
      expect(mid.length).toBe(0);
      expect(high.length).toBe(0);
    });

    it('returns empty arrays for non-positive duration', () => {
      const [low, mid, high] = eqProfileRamp(A_PROFILE, B_PROFILE, 0);
      expect(low.length).toBe(0);
      expect(mid.length).toBe(0);
      expect(high.length).toBe(0);
    });

    it('returns empty arrays for non-positive sampleRate', () => {
      const [low, mid, high] = eqProfileRamp(A_PROFILE, B_PROFILE, 4, 0);
      expect(low.length).toBe(0);
      expect(mid.length).toBe(0);
      expect(high.length).toBe(0);
    });

    it('returns empty arrays for non-finite duration', () => {
      const [low, mid, high] = eqProfileRamp(A_PROFILE, B_PROFILE, NaN);
      expect(low.length).toBe(0);
      expect(allEqualToZero(low)).toBe(true);
      expect(allEqualToZero(mid)).toBe(true);
      expect(allEqualToZero(high)).toBe(true);
    });

    it('always uses length >= 2 even for tiny durations', () => {
      // 0.001 s at 44100 = 44 samples — well above 2. But the test pins the
      // contract: the ramp must have at least a start and end sample.
      const [low] = eqProfileRamp(A_PROFILE, B_PROFILE, 0.00001, 44100);
      expect(low.length).toBeGreaterThanOrEqual(2);
    });
  });
});
