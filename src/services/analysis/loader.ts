// Single-instance loader for the essentia.js WebAssembly module.
//
// The WASM payload is heavy (multi-megabyte) and only needs to be initialized
// once per session. Every subsequent analysis request reuses the same module
// instance, matching the spec's `WASM Loader Lifecycle` requirement: "the
// system MUST load the essentia.js WASM module exactly once per session and
// cache it. Analysis requests SHALL wait until the module is ready."
//
// We export a `getEssentia()` promise that resolves to the instantiated
// `Essentia` wrapper (the JS-class API over the WASM backend). The returned
// instance exposes `RhythmExtractor2013`, `KeyExtractor`, … for the worker.
//
// The loader is intentionally tiny and dependency-free — its only job is to
// call `EssentiaWASM()` once, wrap the result in an `Essentia` instance, and
// cache the promise. Errors are surfaced as a single rejected promise so
// callers can `await` and catch.

import { EssentiaWASM, Essentia, type EssentiaModule, type Essentia as EssentiaInstance } from 'essentia.js';

/**
 * The essentia.js JS API wrapper. Constructed with the WASM module and
 * exposes every algorithm class (`RhythmExtractor2013`, `KeyExtractor`, …)
 * as instance properties.
 */
export type EssentiaWrapper = EssentiaInstance;

/**
 * Internal cache. Holds the in-flight or resolved promise so concurrent
 * callers all `await` the same wrapper.
 */
let cached: Promise<EssentiaWrapper> | null = null;

/**
 * Force a fresh WASM initialisation on the next call. Test-only escape hatch;
 * production callers should treat the cache as opaque.
 *
 * @internal
 */
export function __resetEssentiaCache(): void {
  cached = null;
}

/**
 * Get the singleton essentia.js wrapper, initialising it on first call.
 * Subsequent calls return the same in-flight or resolved promise.
 *
 * @throws If the WASM payload fails to download or instantiate.
 */
export function getEssentia(): Promise<EssentiaWrapper> {
  if (cached === null) {
    cached = (async () => {
      // `EssentiaWASM()` returns a Promise<Module>; the Module is the raw
      // emscripten artefact. `new Essentia(Module)` wraps it in the JS API.
      const wasm: EssentiaModule = await EssentiaWASM();
      return new Essentia(wasm);
    })().catch((err: unknown) => {
      // Reset the cache on failure so the next caller can retry — a failed
      // initialisation (e.g. offline mode) shouldn't permanently break the
      // worker. Background queue (PR-7) handles backoff.
      cached = null;
      throw err;
    });
  }
  return cached;
}

/**
 * Read-only accessor for "is the module already ready?". Useful for tests and
 * for short-circuiting in environments where the WASM binary isn't available
 * (e.g. CI without network).
 */
export function isEssentiaReady(): boolean {
  return cached !== null;
}
