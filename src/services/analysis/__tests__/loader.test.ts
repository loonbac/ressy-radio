import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getEssentia,
  __resetEssentiaCache,
  isEssentiaReady,
} from '../loader';

/**
 * The loader caches the essentia.js WASM module. We don't want to ship the
 * multi-MB binary in unit tests, so we mock the package entirely and assert
 * that the cache + retry behaviours behave correctly.
 *
 * `vi.mock` factory is hoisted to the top of the module, so we use
 * `vi.hoisted()` to share the mocks between the factory and the test body
 * (otherwise the factory closes over `undefined` and the tests can't clear
 * the call history).
 */

const mocks = vi.hoisted(() => {
  // The WASM symbol can be any unique sentinel — `mockWasm` is typed as
  // `unknown` so `vi.fn(() => Promise.resolve(mockWasm))` lines up with
  // the essentia.js types (which require a `unique symbol` for the
  // actual module shape; in tests we never run the real loader).
  const mockWasm: unknown = Symbol('wasm');
  const mockEssentiaInstance = { isMockEssentia: true } as const;
  return {
    mockWasm,
    mockEssentiaInstance,
    EssentiaWASM: vi.fn(() => Promise.resolve(mockWasm)),
    Essentia: vi.fn((_wasm: unknown) => mockEssentiaInstance),
  };
});

vi.mock('essentia.js', () => ({
  EssentiaWASM: mocks.EssentiaWASM,
  Essentia: mocks.Essentia,
}));

beforeEach(() => {
  __resetEssentiaCache();
  mocks.EssentiaWASM.mockClear();
  mocks.Essentia.mockClear();
});

describe('analysis loader', () => {
  it('initialises the WASM exactly once across concurrent callers', async () => {
    expect(isEssentiaReady()).toBe(false);

    const [a, b, c] = await Promise.all([
      getEssentia(),
      getEssentia(),
      getEssentia(),
    ]);

    expect(a).toBe(mocks.mockEssentiaInstance);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(mocks.EssentiaWASM).toHaveBeenCalledTimes(1);
    expect(mocks.Essentia).toHaveBeenCalledWith(mocks.mockWasm);
    expect(isEssentiaReady()).toBe(true);
  });

  it('does not re-initialise after __resetEssentiaCache is called between calls', async () => {
    const first = await getEssentia();
    expect(mocks.EssentiaWASM).toHaveBeenCalledTimes(1);

    __resetEssentiaCache();
    expect(isEssentiaReady()).toBe(false);

    const second = await getEssentia();
    expect(mocks.EssentiaWASM).toHaveBeenCalledTimes(2);
    expect(second).toBe(mocks.mockEssentiaInstance);
    expect(first).toBe(second); // The factory returns the same mock instance.
  });

  it('forwards a rejection from EssentiaWASM and clears the cache so callers can retry', async () => {
    mocks.EssentiaWASM.mockRejectedValueOnce(new Error('WASM payload 404'));

    await expect(getEssentia()).rejects.toThrow('WASM payload 404');
    // After the failure the cache must be cleared so the next call has a
    // chance to succeed — this is what enables the background queue (PR-7)
    // to retry after a transient network blip.
    expect(isEssentiaReady()).toBe(false);

    mocks.EssentiaWASM.mockResolvedValueOnce(mocks.mockWasm);
    const recovered = await getEssentia();
    expect(recovered).toBe(mocks.mockEssentiaInstance);
    expect(mocks.EssentiaWASM).toHaveBeenCalledTimes(2);
  });
});
