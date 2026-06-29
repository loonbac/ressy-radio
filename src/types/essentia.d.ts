// Minimal ambient declarations for `essentia.js` (no upstream .d.ts shipped).
//
// These cover ONLY the surface PR-6 actually uses:
//   - `EssentiaWASM()` factory
//   - `Essentia(Module)` wrapper class with `RhythmExtractor2013` / `KeyExtractor`
//   - The algorithm `.delete()` method for memory cleanup
//
// Anything outside this surface uses `any` so we never block compile on
// upstream types that don't exist. PR-7 may widen this as the analysis queue
// adds more algorithms.

declare module 'essentia.js' {
  /**
   * The raw emscripten module handle returned by `EssentiaWASM()`. Algorithm
   * constructors need it as an argument to `new Essentia(wasm)`.
   */
  export type EssentiaModule = Record<string, unknown>;

  /**
   * The default JS-class API over the WASM backend. Construct with the module
   * returned by `EssentiaWASM()`. Algorithm classes are exposed as instance
   * properties (`rhythm = new essentia.RhythmExtractor2013(...)`).
   */
  export class Essentia {
    constructor(wasm: EssentiaModule);
    /**
     * Beat-per-minute extractor. The default config matches essentia's
     * recommended tuning for dance/electronic music (BPM range 50-210).
     */
    RhythmExtractor2013: EssentiaAlgorithmCtor<
      [
        method?: number,
        maxBPM?: number,
        minBPM?: number,
        frameSize?: number,
        frameSizeOSS?: number,
        hopSize?: number,
        hopSizeOSS?: number,
        maxPeaks?: number,
        sampleRate?: number,
        tolerance?: number,
      ],
      { bpm: number; confidence?: number }
    >;
    /**
     * Pitch-class + scale extractor. Returns essentia's sharp spelling.
     */
    KeyExtractor: EssentiaAlgorithmCtor<
      [
        frameSize?: number,
        frameSizeOSS?: number,
        hopSize?: number,
        hopSizeOSS?: number,
        profileType?: 'tonic' | 'temperley',
        useStartingPosition?: boolean,
      ],
      { key: string; scale: 'major' | 'minor'; strength: number }
    >;
  }

  /**
   * The WASM factory. Calling `EssentiaWASM()` resolves once the binary is
   * loaded and the JS bindings are ready. Promise rejection usually signals
   * a network failure or a runtime/incompatibility.
   */
  export function EssentiaWASM(): Promise<EssentiaModule>;

  /**
   * Algorithm instances are functions (callable with a `Float32Array`) and
   * expose a `.delete()` cleanup method for memory hygiene.
   */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type EssentiaAlgorithmCtor<A extends readonly any[], R> = new (...args: A) => {
    (audio: Float32Array): R;
    delete(): void;
  };
}
