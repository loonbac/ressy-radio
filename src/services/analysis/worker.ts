// Analysis Web Worker — BPM and key extraction powered by essentia.js.
//
// Lifecycle:
//   1. The main thread spawns `new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })`.
//   2. The main thread posts `{ type: 'analyze', trackPath: string }`.
//   3. The worker decodes the audio, runs essentia's `RhythmExtractor2013` and
//      `KeyExtractor`, and posts either:
//        - `{ type: 'result', trackPath, bpm, key, scale, camelot }`
//        - `{ type: 'error', trackPath, message }`
//
// Concurrency: the worker enforces a single in-flight analysis at a time so
// that the heavy WASM work doesn't overlap and OOM the dev sandbox. PR-7
// swaps this for the SQLite-backed recency queue; PR-6 keeps it dumb on
// purpose — the contract is "one request at a time, FIFO".
//
// Error isolation: per the spec ("A track that fails to decode or analyze
// MUST NOT abort the queue"), any throwable is caught and surfaced as an
// `error` message — the worker stays alive for the next request.

import { getEssentia } from './loader';
import { keyToCamelot, type CamelotCode } from './camelot';

/** Inbound messages. */
export type AnalyzeRequest = {
  readonly type: 'analyze';
  /** Absolute filesystem path to the audio file. Tauri provides this via
   * `convertFileSrc` and a fetch() the worker can resolve. */
  readonly trackPath: string;
};

/** Outbound success message. */
export type AnalyzeResult = {
  readonly type: 'result';
  readonly trackPath: string;
  /** Detected tempo in BPM. Essentia returns a `float`; we round to one
   * decimal so the UI and the Auto-DJ engine see a stable value. */
  readonly bpm: number;
  /** Pitch class as returned by essentia (sharp spelling, e.g. `"C#"`). */
  readonly key: string;
  readonly scale: 'major' | 'minor';
  /** Pre-computed Camelot code (e.g. `"8A"` for A minor). */
  readonly camelot: CamelotCode;
  /** 0..1 confidence from `KeyExtractor`. Frontend uses this to flag low-
   * confidence estimates. Optional because BPM is independent of confidence. */
  readonly keyConfidence?: number;
};

/** Outbound error message. */
export type AnalyzeError = {
  readonly type: 'error';
  readonly trackPath: string;
  readonly message: string;
};

export type WorkerOutbound = AnalyzeResult | AnalyzeError;

// ---------------------------------------------------------------------------
// Analysis core (exported so tests + the loader wrapper can call it without
// spawning a Worker — keeps unit tests deterministic and OOM-free).
// ---------------------------------------------------------------------------

export interface RunAnalysisOptions {
  /**
   * Pluggable byte source. The default reads the file via Tauri's
   * `convertFileSrc` + `fetch`; tests inject an in-memory `ArrayBuffer` so
   * they don't touch disk or WASM.
   */
  readonly fetchBytes?: (trackPath: string) => Promise<ArrayBuffer>;
  /**
   * Pluggable decoder. The default uses `OfflineAudioContext.decodeAudioData`;
   * tests inject a stub that returns a synthetic `AudioBuffer`.
   */
  readonly decode?: (bytes: ArrayBuffer) => Promise<AudioBuffer>;
  /**
   * Override for the essentia factory, returning a tuple of `(bpm, key, scale,
   * confidence)`. Tests inject deterministic values.
   */
  readonly extract?: (
    samples: Float32Array,
    sampleRate: number,
  ) => { bpm: number; key: string; scale: 'major' | 'minor'; confidence: number };
}

/**
 * Extract BPM and key from the audio at `trackPath`. Returns the same
 * payload the worker posts back on success. Throws on any failure —
 * callers (worker entry / tests) wrap the throw into an `AnalyzeError`.
 */
export async function runAnalysis(
  trackPath: string,
  options: RunAnalysisOptions = {},
): Promise<Omit<AnalyzeResult, 'type'>> {
  const fetchBytes = options.fetchBytes ?? defaultFetchBytes;
  const decode = options.decode ?? defaultDecode;
  const extract = options.extract ?? defaultExtract;

  const bytes = await fetchBytes(trackPath);
  const audioBuffer = await decode(bytes);
  const mono = toMono(audioBuffer);
  const raw = await extract(mono, audioBuffer.sampleRate);
  const camelot = keyToCamelot(raw.key, raw.scale);

  return {
    trackPath,
    bpm: round1(raw.bpm),
    key: raw.key,
    scale: raw.scale,
    camelot,
    keyConfidence: raw.confidence,
  };
}

// ---------------------------------------------------------------------------
// Default production paths
// ---------------------------------------------------------------------------

async function defaultFetchBytes(trackPath: string): Promise<ArrayBuffer> {
  // The webview runs inside Tauri, so we can resolve the file via the asset
  // protocol. In a plain browser this would 404 — that's intentional: the
  // analysis pipeline is built for the Tauri runtime and PR-7's queue will
  // refuse to schedule analysis when the URL scheme isn't `tauri:`.
  const url = `tauri://localhost/${encodeURI(trackPath)}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`fetch audio: HTTP ${res.status} for ${trackPath}`);
  }
  return await res.arrayBuffer();
}

async function defaultDecode(bytes: ArrayBuffer): Promise<AudioBuffer> {
  // `OfflineAudioContext` is the standard way to decode audio in a Web Worker
  // — `AudioContext` requires user-gesture signals and won't work reliably
  // outside the main thread.
  const ctx = new OfflineAudioContext(1, 1, 44100);
  // Some browsers/WebView builds take the buffer as a parameter; the polyfill
  // signature is `(ArrayBuffer, AudioBuffer | undefined) => Promise<AudioBuffer>`.
  const decoded = await ctx.decodeAudioData(bytes.slice(0));
  return decoded;
}

/**
 * Run the real essentia algorithms. Lazy-imported via the loader so the
 * WASM payload only loads on the first successful analysis.
 */
async function defaultExtract(
  samples: Float32Array,
  sampleRate: number,
): Promise<{ bpm: number; key: string; scale: 'major' | 'minor'; confidence: number }> {
  const essentia = await getEssentia();
  const rhythm = new essentia.RhythmExtractor2013(
    /* method */ 1,
    /* maxBPM */ 210,
    /* minBPM */ 50,
    /* frameSize */ 1024,
    /* frameSizeOSS */ 2048,
    /* hopSize */ 128,
    /* hopSizeOSS */ 128,
    /* maxPeaks */ 60,
    /* sampleRate */ sampleRate,
    /* tolerance */ 0.2,
  );
  // essentia throws on bad input (empty buffer, NaN, zero-amplitude).
  // We let it throw — error isolation lives in the worker wrapper.
  const bpmSignal = rhythm(samples);
  rhythm.delete();

  const keyExtractor = new essentia.KeyExtractor(
    /* frameSize */ 4096,
    /* frameSizeOSS */ 4096,
    /* hopSize */ 1024,
    /* hopSizeOSS */ 1024,
    /* profileType */ 'tonic',
  );
  const keySignal = keyExtractor(samples);
  keyExtractor.delete();

  return {
    bpm: bpmSignal.bpm as number,
    key: keySignal.key as string,
    scale: keySignal.scale as 'major' | 'minor',
    confidence: (keySignal.strength as number) ?? 0,
  };
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function toMono(buffer: AudioBuffer): Float32Array {
  const channels = buffer.numberOfChannels;
  if (channels === 1) return buffer.getChannelData(0);
  const length = buffer.length;
  const out = new Float32Array(length);
  const ch0 = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    let sum = ch0[i] ?? 0;
    for (let c = 1; c < channels; c++) {
      sum += buffer.getChannelData(c)[i] ?? 0;
    }
    out[i] = sum / channels;
  }
  return out;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

// ---------------------------------------------------------------------------
// Web Worker entry point.
//
// Guarded by `self instanceof DedicatedWorkerGlobalScope` so this module
// can also be imported from the main thread (tests / the loader wrapper)
// without immediately registering a worker handler. In jsdom the global
// `DedicatedWorkerGlobalScope` is undefined, the `instanceof` returns false,
// and the registration block is skipped — meaning unit tests get the
// `runAnalysis` exports but skip the message-loop binding.
// ---------------------------------------------------------------------------

const workerScope = globalThis as unknown as {
  self?: DedicatedWorkerGlobalScope;
  onmessage?: ((event: MessageEvent<AnalyzeRequest>) => void) | null;
  postMessage?: (message: unknown) => void;
};

if (
  workerScope.self !== undefined &&
  typeof DedicatedWorkerGlobalScope !== 'undefined' &&
  workerScope.self instanceof DedicatedWorkerGlobalScope
) {
  const workerSelf = workerScope.self;
  let queue: Promise<void> = Promise.resolve();
  workerSelf.onmessage = (event: MessageEvent<AnalyzeRequest>) => {
    const req = event.data;
    if (req?.type !== 'analyze') return;
    const trackPath = req.trackPath;

    queue = queue.then(async () => {
      try {
        const result = await runAnalysis(trackPath);
        workerSelf.postMessage({
          type: 'result',
          ...result,
        } satisfies AnalyzeResult);
      } catch (err: unknown) {
        const message =
          err instanceof Error ? err.message : String(err ?? 'unknown error');
        workerSelf.postMessage({
          type: 'error',
          trackPath,
          message,
        } satisfies AnalyzeError);
      }
    });
  };
}
