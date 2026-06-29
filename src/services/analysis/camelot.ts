// Camelot Wheel mapper for Auto-DJ.
//
// The Camelot system is a DJ-friendly notation that maps every major/minor
// key to one of 24 codes (1A..12A for minor, 1B..12B for major). Codes
// rotate in fifths around the "circle of fifths":
//
//   - The A side is minor; the B side is major.
//   - Adjacent numbers (e.g. 8A and 9A) differ by a fifth — a perfect
//     DJ transition.
//   - The letter flip on the same number (e.g. 8A <-> 8B) is a relative
//     major/minor pair — the smoothest possible transition.
//
// Compatibility scoring (see `compatibility`):
//   * 3 = same code
//   * 2 = same number, opposite letter (relative major/minor)
//   * 1 = same letter, ±1 number (fifth apart, wrapping 12 ↔ 1)
//   * 0 = anything else
//
// Reference: https://www.mixedinkey.com/harmonic-mixing-guide/

/**
 * The 24 valid Camelot codes. Branded template-literal type so a stray
 * string can't masquerade as a Camelot code at compile time.
 */
export type CamelotNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
export type CamelotLetter = 'A' | 'B';
export type CamelotCode = `${CamelotNumber}${CamelotLetter}`;

/**
 * The 12 chromatic pitch classes, in sharps order (the spelling essentia
 * uses). We accept the flat-spelling aliases as inputs but always emit the
 * canonical sharp-spelled key internally.
 */
export const PITCH_CLASSES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
export type PitchClass = typeof PITCH_CLASSES[number];

/**
 * Map enharmonic spellings (flat/sharp) to the canonical sharp spelling.
 * We exclude rare aliases like `E#` and `B#` because they collide with
 * the object-literal key syntax (esbuild rejects `B#` as a property key).
 * Real-world Subsonic metadata uses sharp or flat-of-C spelling, so this
 * is sufficient in practice.
 */
const ENHARMONIC: Record<string, PitchClass> = {
  C: 'C',
  'C#': 'C#',
  Db: 'C#',
  D: 'D',
  'D#': 'D#',
  Eb: 'D#',
  E: 'E',
  Fb: 'E',
  F: 'F',
  'F#': 'F#',
  Gb: 'F#',
  G: 'G',
  'G#': 'G#',
  Ab: 'G#',
  A: 'A',
  'A#': 'A#',
  Bb: 'A#',
  Cb: 'B',
  B: 'B',
};

/**
 * One row of the Camelot wheel. Each row pairs a minor key with its
 * relative major (the major a minor-third above it). The Camelot numbers
 * rotate in fifths around the circle.
 *
 * Example: row 8 pairs A minor (8A) with C major (8B) — the standard
 * "no sharps / no flats" pair.
 */
type WheelRow = {
  /** Pitch class for the minor side. */
  readonly minor: PitchClass;
  /** Camelot code for the minor side. */
  readonly minorCode: CamelotCode;
  /** Pitch class for the relative major side. */
  readonly major: PitchClass;
  /** Camelot code for the major side. */
  readonly majorCode: CamelotCode;
};

/**
 * The Camelot wheel — every row in the standard DJ order. The list below
 * is the canonical table used by Mixed In Key, rekordbox, Serato and
 * Traktor. Changing this table is a behaviour change for the Auto-DJ
 * engine; the unit test exhaustively pins it down.
 */
const WHEEL: readonly WheelRow[] = [
  { minor: 'G#', minorCode: '1A', major: 'B',  majorCode: '1B' },   // Abm / B
  { minor: 'D#', minorCode: '2A', major: 'F#', majorCode: '2B' },   // Ebm / F# (Gb)
  { minor: 'A#', minorCode: '3A', major: 'C#', majorCode: '3B' },   // Bbm / C# (Db)
  { minor: 'F',  minorCode: '4A', major: 'G#', majorCode: '4B' },   // Fm / Ab (G#)
  { minor: 'C',  minorCode: '5A', major: 'D#', majorCode: '5B' },   // Cm / Eb (D#)
  { minor: 'G',  minorCode: '6A', major: 'A#', majorCode: '6B' },   // Gm / Bb (A#)
  { minor: 'D',  minorCode: '7A', major: 'F',  majorCode: '7B' },   // Dm / F
  { minor: 'A',  minorCode: '8A', major: 'C',  majorCode: '8B' },   // Am / C
  { minor: 'E',  minorCode: '9A', major: 'G',  majorCode: '9B' },   // Em / G
  { minor: 'B',  minorCode: '10A', major: 'D', majorCode: '10B' },  // Bm / D
  { minor: 'F#', minorCode: '11A', major: 'A', majorCode: '11B' },  // F#m / A
  { minor: 'C#', minorCode: '12A', major: 'E', majorCode: '12B' },  // C#m / E
];

/**
 * Convert a musical key string (essentia's spelling) to a Camelot code.
 *
 * @param key   The pitch class as returned by essentia. Accepts sharps
 *              (`C#`, `D#`, …) and common flat aliases (`Db`, `Eb`, `Bb`).
 *              Case-insensitive.
 * @param scale `"major"` for the B side, `"minor"` for the A side.
 *
 * @throws RangeError if `key` is not a recognised pitch class, or if
 *         `scale` is not `"major"` or `"minor"`.
 *
 * @example
 *   keyToCamelot("C",   "major") // "8B"
 *   keyToCamelot("A",   "minor") // "8A"
 *   keyToCamelot("F#",  "major") // "11B"
 *   keyToCamelot("Bb",  "major") // "6B"  (flat alias)
 *   keyToCamelot("eb",  "minor") // "2A"  (case + flat alias)
 */
export function keyToCamelot(key: string, scale: 'major' | 'minor'): CamelotCode {
  if (scale !== 'major' && scale !== 'minor') {
    throw new RangeError(
      `keyToCamelot: scale must be "major" or "minor", got "${scale}"`,
    );
  }

  const canonical = normalisePitchClass(key);
  if (canonical === null) {
    throw new RangeError(
      `keyToCamelot: unrecognised pitch class "${key}" (expected one of ` +
        `${PITCH_CLASSES.join(', ')} or common flat aliases like Db, Eb, Bb)`,
    );
  }

  for (const row of WHEEL) {
    if (scale === 'major' && row.major === canonical) return row.majorCode;
    if (scale === 'minor' && row.minor === canonical) return row.minorCode;
  }

  // The wheel covers every canonical pitch class on both sides, so this
  // is unreachable for valid input. Keep the throw as a safety net.
  throw new Error(`keyToCamelot: no wheel entry for "${canonical}" (${scale})`);
}

/**
 * Compatibility score between two Camelot codes. Higher is better.
 *
 *   3 = identical (perfect harmonic match)
 *   2 = same number, opposite letter (relative major/minor)
 *   1 = same letter, adjacent number — wrapping 12<->1 (a fifth apart)
 *   0 = anything else (clash)
 *
 * @example
 *   compatibility("8A", "8A") // 3
 *   compatibility("8A", "8B") // 2
 *   compatibility("8A", "9A") // 1
 *   compatibility("8A", "11A") // 0  (not adjacent — see note)
 *
 * Adjacency is ±1 modulo 12, NOT ±1 on the absolute axis. 1 and 12 are
 * adjacent on the wheel (they differ by a fifth).
 */
export function compatibility(a: CamelotCode, b: CamelotCode): 0 | 1 | 2 | 3 {
  const aParsed = parseCamelot(a);
  const bParsed = parseCamelot(b);
  if (aParsed === null || bParsed === null) {
    throw new RangeError(
      `compatibility: invalid Camelot code ("${a}" / "${b}"). ` +
        `Expected 1A-12A or 1B-12B.`,
    );
  }

  if (a === b) return 3;
  if (aParsed.number === bParsed.number) return 2; // relative pair

  if (aParsed.letter !== bParsed.letter) return 0; // different letter, different number = clash

  // Same letter, different numbers → adjacent (±1 mod 12)?
  const delta = circularDistance(aParsed.number, bParsed.number);
  return delta === 1 ? 1 : 0;
}

/**
 * Display name for the UI — turns `"8B"` into `"C major (8B)"` so the user
 * sees both the DJ notation and the musical key.
 *
 * @example
 *   camelotToDisplay("8B") // "C major (8B)"
 *   camelotToDisplay("8A") // "A minor (8A)"
 */
export function camelotToDisplay(code: CamelotCode): string {
  for (const row of WHEEL) {
    if (row.majorCode === code) return `${row.major} major (${code})`;
    if (row.minorCode === code) return `${row.minor} minor (${code})`;
  }
  throw new RangeError(`camelotToDisplay: invalid Camelot code "${code}"`);
}

/**
 * Parse a Camelot code string into its number/letter parts. Returns `null`
 * if the string isn't a valid code. Exported because the Auto-DJ engine
 * will need it to look up wheel entries by code (without round-tripping
 * through pitch classes).
 */
export function parseCamelot(code: string): { number: CamelotNumber; letter: CamelotLetter } | null {
  if (!/^([1-9]|1[0-2])([AB])$/.test(code)) return null;
  const number = Number(code.slice(0, -1)) as CamelotNumber;
  const letter = code.slice(-1) as CamelotLetter;
  return { number, letter };
}

/**
 * @internal — exported only so the unit test can exhaustively verify every
 * pitch-class × scale combination.
 */
export function allCamelotCodes(): readonly CamelotCode[] {
  const codes: CamelotCode[] = [];
  for (const row of WHEEL) {
    codes.push(row.minorCode, row.majorCode);
  }
  return codes;
}

// ---------------------------------------------------------------------------
// Internals
// ---------------------------------------------------------------------------

function normalisePitchClass(key: string): PitchClass | null {
  const trimmed = key.trim();
  if (trimmed.length === 0) return null;
  // Try the input as-is first (covers "C#", "F#", "B" etc.).
  if (ENHARMONIC[trimmed] !== undefined) return ENHARMONIC[trimmed];
  // Fall back to case-insensitive lookup for lowercase / mixed-case inputs
  // like "bb", "eb", "c#".
  const lower = trimmed.toLowerCase();
  for (const alias of Object.keys(ENHARMONIC)) {
    if (alias.toLowerCase() === lower) return ENHARMONIC[alias]!;
  }
  return null;
}

/**
 * Shortest distance on a 12-step circular number line. Used by
 * `compatibility` so that 12 and 1 are 1 step apart (not 11).
 */
function circularDistance(a: CamelotNumber, b: CamelotNumber): number {
  const raw = Math.abs(a - b);
  return Math.min(raw, 12 - raw);
}