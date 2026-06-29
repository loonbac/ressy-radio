import { describe, it, expect } from 'vitest';
import {
  keyToCamelot,
  compatibility,
  camelotToDisplay,
  parseCamelot,
  allCamelotCodes,
  PITCH_CLASSES,
  type CamelotCode,
  type CamelotLetter,
  type CamelotNumber,
} from '../camelot';

/**
 * Exhaustively verify the key→Camelot mapping. The values below are the
 * DJ-standard Camelot wheel — the same table every modern DJ app uses
 * (Mixed In Key, rekordbox, Serato, Traktor, …).
 *
 * If anyone proposes a different mapping in a future PR, this table must
 * change first or the test will fail loud. That's the point.
 */
const WHEEL_FIXTURES: ReadonlyArray<readonly [string, 'major' | 'minor', CamelotCode]> = [
  // Pitch class, scale, expected Camelot code.
  ['B', 'major', '1B'],
  ['G#', 'minor', '1A'],
  ['F#', 'major', '2B'],
  ['D#', 'minor', '2A'],
  ['C#', 'major', '3B'],
  ['A#', 'minor', '3A'],
  ['G#', 'major', '4B'],
  ['F', 'minor', '4A'],
  ['D#', 'major', '5B'],
  ['C', 'minor', '5A'],
  ['A#', 'major', '6B'],
  ['G', 'minor', '6A'],
  ['F', 'major', '7B'],
  ['D', 'minor', '7A'],
  ['C', 'major', '8B'],
  ['A', 'minor', '8A'],
  ['G', 'major', '9B'],
  ['E', 'minor', '9A'],
  ['D', 'major', '10B'],
  ['B', 'minor', '10A'],
  ['A', 'major', '11B'],
  ['F#', 'minor', '11A'],
  ['E', 'major', '12B'],
  ['C#', 'minor', '12A'],
];

describe('camelot', () => {
  describe('keyToCamelot', () => {
    it('maps every pitch class × scale to the standard wheel entry', () => {
      for (const [pitchClass, scale, expected] of WHEEL_FIXTURES) {
        expect(keyToCamelot(pitchClass, scale)).toBe(expected);
      }
    });

    it('round-trips through display ("8A" → "A minor (8A)")', () => {
      expect(camelotToDisplay('8A')).toBe('A minor (8A)');
      expect(camelotToDisplay('8B')).toBe('C major (8B)');
      expect(camelotToDisplay('1B')).toBe('B major (1B)');
      expect(camelotToDisplay('12B')).toBe('E major (12B)');
      expect(camelotToDisplay('12A')).toBe('C# minor (12A)');
    });

    it('accepts flat-spelling aliases (Db = C#, Eb = D#, Bb = A#)', () => {
      // Db major is enharmonic to C# major → 3B (per the standard wheel).
      expect(keyToCamelot('Db', 'major')).toBe('3B');
      // Bb minor is enharmonic to A# minor → 3A.
      expect(keyToCamelot('Bb', 'minor')).toBe('3A');
      // Eb minor = D# minor → 2A.
      expect(keyToCamelot('Eb', 'minor')).toBe('2A');
      // Cb major enharmonic to B major → 1B.
      expect(keyToCamelot('Cb', 'major')).toBe('1B');
      // Fb major enharmonic to E major → 12B.
      expect(keyToCamelot('Fb', 'major')).toBe('12B');
    });

    it('is case-insensitive for lowercase inputs', () => {
      expect(keyToCamelot('c', 'major')).toBe('8B');
      expect(keyToCamelot('a', 'minor')).toBe('8A');
      expect(keyToCamelot('bb', 'minor')).toBe('3A');
      expect(keyToCamelot('eb', 'minor')).toBe('2A');
    });

    it('trims surrounding whitespace', () => {
      expect(keyToCamelot('  C  ', 'major')).toBe('8B');
    });

    it('throws RangeError for an unknown pitch class', () => {
      expect(() => keyToCamelot('H', 'major')).toThrow(RangeError);
      expect(() => keyToCamelot('X#', 'major')).toThrow(RangeError);
      expect(() => keyToCamelot('', 'major')).toThrow(RangeError);
      expect(() => keyToCamelot('   ', 'major')).toThrow(RangeError);
    });

    it('throws RangeError for an invalid scale', () => {
      expect(() => keyToCamelot('C', 'dorian' as 'major')).toThrow(RangeError);
      expect(() => keyToCamelot('C', '' as 'major')).toThrow(RangeError);
    });

    it('throws an informative error message', () => {
      try {
        keyToCamelot('H', 'major');
        throw new Error('expected throw');
      } catch (err) {
        expect((err as Error).message).toContain('H');
        expect((err as Error).message).toContain('pitch class');
      }
    });
  });

  describe('compatibility', () => {
    it('returns 3 for identical codes', () => {
      for (const code of allCamelotCodes()) {
        expect(compatibility(code, code)).toBe(3);
      }
    });

    it('returns 2 for relative major/minor pairs (same number, opposite letter)', () => {
      // Every A↔B pair on the same number.
      const pairs: Array<[CamelotCode, CamelotCode]> = [
        ['1A', '1B'],
        ['8A', '8B'],
        ['12A', '12B'],
      ];
      for (const [a, b] of pairs) {
        expect(compatibility(a, b)).toBe(2);
        expect(compatibility(b, a)).toBe(2); // symmetric
      }
    });

    it('returns 1 for same-letter neighbours (±1 mod 12, wrapping 12↔1)', () => {
      // Adjacent pairs on the minor side (A).
      expect(compatibility('8A', '9A')).toBe(1);
      expect(compatibility('9A', '8A')).toBe(1);
      expect(compatibility('8A', '7A')).toBe(1);
      // Adjacent pairs on the major side (B).
      expect(compatibility('8B', '9B')).toBe(1);
      expect(compatibility('8B', '7B')).toBe(1);
      // Wrap-around: 12 ↔ 1.
      expect(compatibility('12A', '1A')).toBe(1);
      expect(compatibility('1A', '12A')).toBe(1);
      expect(compatibility('12B', '1B')).toBe(1);
      expect(compatibility('1B', '12B')).toBe(1);
    });

    it('returns 0 for non-adjacent same-letter codes', () => {
      expect(compatibility('8A', '10A')).toBe(0); // whole step apart
      expect(compatibility('8A', '11A')).toBe(0); // tritone
      expect(compatibility('8A', '12A')).toBe(0); // far side
    });

    it('returns 0 for cross-letter non-relative pairs', () => {
      expect(compatibility('8A', '9B')).toBe(0);
      expect(compatibility('8A', '7B')).toBe(0);
      expect(compatibility('1A', '8B')).toBe(0);
    });

    it('is symmetric', () => {
      const codes = allCamelotCodes();
      for (const a of codes) {
        for (const b of codes) {
          expect(compatibility(a, b)).toBe(compatibility(b, a));
        }
      }
    });

    it('throws RangeError for malformed codes', () => {
      expect(() => compatibility('8C' as CamelotCode, '8A')).toThrow(RangeError);
      expect(() => compatibility('0A' as CamelotCode, '8A')).toThrow(RangeError);
      expect(() => compatibility('13A' as CamelotCode, '8A')).toThrow(RangeError);
      expect(() => compatibility('eight' as CamelotCode, '8A')).toThrow(RangeError);
      expect(() => compatibility('' as CamelotCode, '8A')).toThrow(RangeError);
    });
  });

  describe('camelotToDisplay', () => {
    it('formats every valid code as "<pitch class> <scale> (<code>)"', () => {
      const samples: Array<[CamelotCode, string]> = [
        ['1A', 'G# minor (1A)'],
        ['1B', 'B major (1B)'],
        ['2A', 'D# minor (2A)'],
        ['8B', 'C major (8B)'],
        ['8A', 'A minor (8A)'],
        ['11B', 'A major (11B)'],
        ['11A', 'F# minor (11A)'],
        ['12B', 'E major (12B)'],
        ['12A', 'C# minor (12A)'],
      ];
      for (const [code, expected] of samples) {
        expect(camelotToDisplay(code)).toBe(expected);
      }
    });

    it('throws RangeError for an invalid code', () => {
      expect(() => camelotToDisplay('8C' as CamelotCode)).toThrow(RangeError);
      expect(() => camelotToDisplay('0A' as CamelotCode)).toThrow(RangeError);
    });
  });

  describe('parseCamelot', () => {
    it('parses every valid code', () => {
      for (let n = 1 as CamelotNumber; n <= 12; n = (n + 1) as CamelotNumber) {
        for (const letter of ['A', 'B'] as CamelotLetter[]) {
          const code = `${n}${letter}` as CamelotCode;
          const parsed = parseCamelot(code);
          expect(parsed).toEqual({ number: n, letter });
        }
      }
    });

    it('returns null for malformed inputs', () => {
      expect(parseCamelot('8C')).toBeNull();
      expect(parseCamelot('0A')).toBeNull();
      expect(parseCamelot('13A')).toBeNull();
      expect(parseCamelot('A8')).toBeNull();
      expect(parseCamelot('eight A')).toBeNull();
      expect(parseCamelot('')).toBeNull();
      expect(parseCamelot('8')).toBeNull();
      expect(parseCamelot('A')).toBeNull();
    });
  });

  describe('allCamelotCodes', () => {
    it('returns exactly 24 codes', () => {
      expect(allCamelotCodes()).toHaveLength(24);
    });

    it('returns unique codes', () => {
      const codes = allCamelotCodes();
      expect(new Set(codes).size).toBe(24);
    });

    it('covers both A and B sides for every number 1..12', () => {
      const codes = allCamelotCodes();
      for (let n = 1; n <= 12; n++) {
        expect(codes).toContain(`${n}A`);
        expect(codes).toContain(`${n}B`);
      }
    });
  });

  describe('PITCH_CLASSES', () => {
    it('contains the 12 chromatic pitch classes in sharps order', () => {
      expect(PITCH_CLASSES).toEqual([
        'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
      ]);
    });
  });

  describe('integration: full wheel compatibility table', () => {
    // Sanity check: every 8A→X transition that should score 2 or 3,
    // and a couple of 1-score and 0-score cases.
    it('8A is compatible with 8A (3), 8B (2), 7A (1), 9A (1)', () => {
      expect(compatibility('8A', '8A')).toBe(3);
      expect(compatibility('8A', '8B')).toBe(2);
      expect(compatibility('8A', '7A')).toBe(1);
      expect(compatibility('8A', '9A')).toBe(1);
    });

    it('8A clashes with 10A, 11A, 12A', () => {
      expect(compatibility('8A', '10A')).toBe(0);
      expect(compatibility('8A', '11A')).toBe(0);
      expect(compatibility('8A', '12A')).toBe(0);
    });

    it('wrap-around: 1A is adjacent to 12A and 2A', () => {
      expect(compatibility('1A', '12A')).toBe(1);
      expect(compatibility('1A', '2A')).toBe(1);
      expect(compatibility('1A', '11A')).toBe(0);
    });
  });
});