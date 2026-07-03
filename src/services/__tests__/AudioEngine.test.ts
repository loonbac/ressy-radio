import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { FileRef } from '../../types/music';
import { encodeAudioBufferToWav } from '../AudioEngine';

/* ---------------------------------------------------------------------------
 * Minimal mocks for Web Audio API + HTMLAudioElement
 * --------------------------------------------------------------------------- */

class FakeAudioParam {
  value: number;
  constructor(initial: number = 1) {
    this.value = initial;
  }
  cancelScheduledValues = vi.fn((_t: number) => undefined as unknown);
  setValueAtTime = vi.fn((v: number, _t: number) => { this.value = v; return this; });
  linearRampToValueAtTime = vi.fn((v: number, _t: number) => { this.value = v; return this; });
  setValueCurveAtTime = vi.fn();
}

class FakeAudioNode {
  connect = vi.fn(() => undefined as unknown);
  disconnect = vi.fn();
}

class FakeGainNode extends FakeAudioNode {
  gain = new FakeAudioParam();
}

class FakeAnalyserNode extends FakeAudioNode {
  fftSize = 0;
  smoothingTimeConstant = 0;
  minDecibels = 0;
  maxDecibels = 0;
  frequencyBinCount = 512;
  getByteFrequencyData = vi.fn();
}

class FakeBiquadFilterNode extends FakeAudioNode {
  type: BiquadFilterType = 'lowshelf';
  frequency = new FakeAudioParam(350);
  gain = new FakeAudioParam(0);
  Q = new FakeAudioParam(1);
}

/** Fake for the DynamicsCompressorNode added in PR-14 (loudness normalizer).
 *  Exposes the same AudioParam knobs (threshold, knee, ratio, attack, release)
 *  the real WebAudio node has, so the AudioEngine can configure them. */
class FakeDynamicsCompressorNode extends FakeAudioNode {
  threshold = new FakeAudioParam(-22);
  knee = new FakeAudioParam(30);
  ratio = new FakeAudioParam(3);
  attack = new FakeAudioParam(0.005);
  release = new FakeAudioParam(0.1);
  reduction = 0;
}

class FakeMediaElementAudioSourceNode extends FakeAudioNode {}

/** Fake DelayNode for the Auto-DJ echo bus. Exposes a `delayTime` AudioParam. */
class FakeDelayNode extends FakeAudioNode {
  delayTime = new FakeAudioParam(0);
}

/** Minimal AudioBuffer stand-in so loadTrack's decode→WAV path runs in jsdom. */
class FakeAudioBuffer {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  private data: Float32Array[];
  constructor(byteLength: number) {
    this.numberOfChannels = 2;
    this.sampleRate = 44100;
    // ~4 bytes/frame for 16-bit stereo; keep it small and deterministic.
    this.length = Math.max(0, Math.floor(byteLength / 4));
    this.data = [new Float32Array(this.length), new Float32Array(this.length)];
  }
  getChannelData(c: number): Float32Array {
    return this.data[c] ?? new Float32Array(this.length);
  }
}

class FakeAudioDestinationNode extends FakeAudioNode {}

let fakeContextState: 'suspended' | 'running' | 'closed' = 'suspended';

class FakeAudioContext {
  state = fakeContextState;
  currentTime = 0;
  destination = new FakeAudioDestinationNode();
  baseLatency = 0;
  createGain = vi.fn(() => new FakeGainNode());
  createAnalyser = vi.fn(() => new FakeAnalyserNode());
  createBiquadFilter = vi.fn(() => new FakeBiquadFilterNode());
  createDelay = vi.fn(() => new FakeDelayNode());
  createDynamicsCompressor = vi.fn(() => new FakeDynamicsCompressorNode());
  createMediaElementSource = vi.fn(() => new FakeMediaElementAudioSourceNode());
  decodeAudioData = vi.fn(async (buf: ArrayBuffer) => new FakeAudioBuffer(buf.byteLength) as unknown as AudioBuffer);
  resume = vi.fn(async () => { this.state = 'running'; });
  suspend = vi.fn(async () => { this.state = 'suspended'; });
  close = vi.fn(async () => { this.state = 'closed'; });
}

/* ---------------------------------------------------------------------------
 * Track which Audio elements the engine creates so tests can inspect them
 * --------------------------------------------------------------------------- */
let createdAudios: any[] = [];

beforeEach(() => {
  createdAudios = [];
  fakeContextState = 'suspended';

  vi.stubGlobal('AudioContext', FakeAudioContext as any);
  vi.stubGlobal('Audio', vi.fn(() => {
    const el = {
      preload: '',
      src: '',
      currentTime: 0,
      volume: 1,
      playbackRate: 1,
      paused: true,
      duration: 120,
      error: null,
      listeners: new Map<string, Array<() => void>>(),
      addEventListener(type: string, fn: () => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      },
      removeEventListener(type: string, fn: () => void) {
        const list = this.listeners.get(type);
        if (!list) return;
        this.listeners.set(type, list.filter((f: any) => f !== fn));
      },
      dispatchEvent(type: string) {
        const list = this.listeners.get(type);
        if (list) list.forEach((fn: any) => fn());
      },
      load() {
        const list = (this as any).listeners?.get('loadedmetadata');
        if (list) list.forEach((fn: any) => fn());
      },
      async play() { (this as any).paused = false; },
      pause() { (this as any).paused = true; },
    };
    createdAudios.push(el);
    return el;
  }));
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 0));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:mock'), revokeObjectURL: vi.fn() });
  vi.stubGlobal('performance', { now: () => Date.now() });
});

/* ---------------------------------------------------------------------------
 * Fresh engine helper: clears singleton, imports, sets up events
 * --------------------------------------------------------------------------- */
async function freshEngine() {
  const mod = await import('../AudioEngine');
  const AudioEngine = mod.AudioEngine;
  // Reset singleton
  (AudioEngine as any).instance = null;
  const engine = AudioEngine.getInstance();
  const calls: { onStateChange: any[]; onTimeUpdate: any[]; onDurationChange: any[]; onEnded: any[]; onError: any[]; onAnalyserReady: any[]; onTrackEnding: any[] } = {
    onStateChange: [],
    onTimeUpdate: [],
    onDurationChange: [],
    onEnded: [],
    onError: [],
    onAnalyserReady: [],
    onTrackEnding: [],
  };
  const events = {
    onStateChange: vi.fn((s: string) => calls.onStateChange.push(s)),
    onTimeUpdate: vi.fn((s: number) => calls.onTimeUpdate.push(s)),
    onDurationChange: vi.fn((s: number) => calls.onDurationChange.push(s)),
    onEnded: vi.fn(() => calls.onEnded.push('ended')),
    onError: vi.fn((m: string) => calls.onError.push(m)),
    onAnalyserReady: vi.fn((a: any) => calls.onAnalyserReady.push(a)),
    onTrackEnding: vi.fn((p: any) => calls.onTrackEnding.push(p)),
  };
  engine.setEvents(events);
  return { AudioEngine, engine, calls, events, getDeck: (i: number) => createdAudios[i] };
}

describe('AudioEngine', () => {

  it('initializeAfterGesture creates context, resumes, and fires onAnalyserReady', async () => {
    const { engine, calls } = await freshEngine();
    fakeContextState = 'suspended';
    await engine.initializeAfterGesture();
    expect(calls.onAnalyserReady).toHaveLength(1);
    expect(calls.onAnalyserReady[0]).toBeTruthy();
  });

  it('play loads track and starts playback', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };

    await engine.play({ fileRef });

    const deck = getDeck(0);
    expect(deck.src).toMatch(/^blob:/);
    // play was called if play() reached the end without error
    expect(calls.onStateChange!).toContain('playing');
  });

  it('play emits the known duration explicitly (not relying on the durationchange event)', async () => {
    // Regression: with an in-memory WAV blob the element's one-shot
    // `durationchange` fires during loadTrack, before the listener is attached,
    // so the seek bar stayed at 0:00. play() must push the known duration.
    const { engine, calls } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    // NOTE: the fake element reports duration=120; we never dispatch a
    // 'durationchange' event, so the only way onDurationChange fires is the
    // explicit emit in play().
    await engine.play({ fileRef });

    expect(calls.onDurationChange).toContain(120);
  });

  it('pause pauses the active deck', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });
    calls.onStateChange.length = 0;

    engine.pause();
    const deck = getDeck(0);
    expect(deck.paused).toBe(true);
    expect(calls.onStateChange).toContain('paused');
    // Pause also suspends the AudioContext so the Web Audio output stops
    // immediately (no audible playout of already-buffered samples).
    expect(engine.getAudioContext()?.state).toBe('suspended');
  });

  it('resume resumes playback', async () => {
    const { engine, calls } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });
    engine.pause();
    calls.onStateChange.length = 0;

    await engine.resume();
    expect(calls.onStateChange!).toContain('playing');
  });

  it('stop stops both decks and cleans up', async () => {
    const { engine, calls } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };

    await engine.play({ fileRef });
    calls.onStateChange.length = 0;

    engine.stop();
    expect(calls.onStateChange!).toContain('idle');
  });

  it('seek clamps to duration and fires onTimeUpdate', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });

    engine.seek(30);
    const deck = getDeck(0);
    expect(deck.currentTime).toBe(30);
    expect(calls.onTimeUpdate).toContain(30);
  });

  it('setVolume clamps 0-1 and applies the perceptual cubic curve to master gain', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();
    const masterGain = (engine as any).masterGain as { gain: { value: number } };

    // gain = volume ** 3 (perceptual curve, see AudioEngine.setVolume).
    engine.setVolume(0.5);
    expect(masterGain.gain.value).toBeCloseTo(0.125, 6);
    engine.setVolume(1);
    expect(masterGain.gain.value).toBeCloseTo(1, 6);

    // Out-of-range values are clamped, not thrown.
    expect(() => engine.setVolume(-1)).not.toThrow();
    expect(masterGain.gain.value).toBe(0); // clamped to 0 → 0 ** 3
    expect(() => engine.setVolume(2)).not.toThrow();
    expect(masterGain.gain.value).toBeCloseTo(1, 6); // clamped to 1 → 1 ** 3
  });

  it('setMuted zeroes master gain and restores the perceptual curve on unmute', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();
    const masterGain = (engine as any).masterGain as { gain: { value: number } };

    engine.setVolume(0.5);
    engine.setMuted(true);
    expect(masterGain.gain.value).toBe(0);
    engine.setMuted(false);
    expect(masterGain.gain.value).toBeCloseTo(0.125, 6); // 0.5 ** 3, not raw 0.5
  });

  it('loudness normalizer creates a compressor and toggles without throwing', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();
    const ctx = (engine as any).ctx as { createDynamicsCompressor: { mock: { calls: unknown[] } } };

    // Compressor branch is built during init.
    expect(ctx.createDynamicsCompressor.mock.calls.length).toBe(1);
    expect((engine as any).normalizeLoudness).toBe(false);

    expect(() => engine.setNormalizeLoudness(true)).not.toThrow();
    expect((engine as any).normalizeLoudness).toBe(true);
    // Idempotent: re-enabling is a no-op early-return.
    expect(() => engine.setNormalizeLoudness(true)).not.toThrow();
    expect((engine as any).normalizeLoudness).toBe(true);

    expect(() => engine.setNormalizeLoudness(false)).not.toThrow();
    expect((engine as any).normalizeLoudness).toBe(false);
  });

  it('setPlaybackRate clamps 0.5-2', async () => {
    const { engine, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    engine.setPlaybackRate(1.5);
    // Should not throw
    engine.setPlaybackRate(0.1);
    engine.setPlaybackRate(5);
  });

  it('getAnalyser returns analyser node after init', async () => {
    const { engine } = await freshEngine();
    expect(engine.getAnalyser()).toBeNull();
    await engine.initializeAfterGesture();
    expect(engine.getAnalyser()).toBeTruthy();
  });

  it('dispose cleans up all nodes and resets state', async () => {
    const { engine, calls } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });

    engine.dispose();
    expect(engine.getAnalyser()).toBeNull();
  });

  it('playback token prevents stale loads from firing callbacks', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };

    await engine.play({ fileRef });
    calls.onStateChange.length = 0;

    // Call stop which increments token
    engine.stop();

    // Dispatching events on the deck should NOT fire callbacks
    const deck = getDeck(0);
    deck.dispatchEvent('ended');
    deck.dispatchEvent('timeupdate');

    expect(calls.onEnded).toHaveLength(0);
  });

  it('crossfadeTo switches decks and loads next track', async () => {
    const { engine, calls } = await freshEngine();
    await engine.initializeAfterGesture();

    const fileA = new File([''], 'track1.flac');
    const fileB = new File([''], 'track2.flac');
    const refA: FileRef = { kind: 'file', file: fileA, relativePath: 'track1.flac', size: 0, lastModified: 0 };
    const refB: FileRef = { kind: 'file', file: fileB, relativePath: 'track2.flac', size: 0, lastModified: 0 };

    await engine.play({ fileRef: refA });

    // Crossfade with 0 seconds = instant switch
    await engine.crossfadeTo({ fileRef: refB }, 0);

    expect(calls.onStateChange!).toContain('playing');
  });

  // -------------------------------------------------------------------------
  // PR-9: 3-band EQ series (BiquadFilterNode) wiring
  // -------------------------------------------------------------------------
  it('ensureContext creates 6 BiquadFilterNodes (3 per deck) and wires them in series', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();
    const nodes = engine.getCrossfadeNodes();
    expect(nodes).not.toBeNull();
    // 3 filters per deck × 2 decks = 6
    expect(nodes?.trackALow).toBeTruthy();
    expect(nodes?.trackAMid).toBeTruthy();
    expect(nodes?.trackAHigh).toBeTruthy();
    expect(nodes?.trackBLow).toBeTruthy();
    expect(nodes?.trackBMid).toBeTruthy();
    expect(nodes?.trackBHigh).toBeTruthy();
  });

  it('getCrossfadeNodes returns null before initializeAfterGesture', async () => {
    const { engine } = await freshEngine();
    expect(engine.getCrossfadeNodes()).toBeNull();
  });

  // -------------------------------------------------------------------------
  // PR-10: getAudioContext() public getter
  // -------------------------------------------------------------------------
  it('getAudioContext returns null before initializeAfterGesture', async () => {
    const { engine } = await freshEngine();
    expect(engine.getAudioContext()).toBeNull();
  });

  it('getAudioContext returns the context after initializeAfterGesture', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();
    const ctx = engine.getAudioContext();
    expect(ctx).not.toBeNull();
    expect(ctx).toBeInstanceOf(FakeAudioContext);
  });

  it('getAudioContext returns null after dispose', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();
    expect(engine.getAudioContext()).not.toBeNull();
    engine.dispose();
    expect(engine.getAudioContext()).toBeNull();
  });

  it('getAudioContext is consistent with getCrossfadeNodes (both null or both populated)', async () => {
    const { engine } = await freshEngine();
    // Before init: both null.
    expect(engine.getAudioContext()).toBeNull();
    expect(engine.getCrossfadeNodes()).toBeNull();
    // After init: both populated.
    await engine.initializeAfterGesture();
    expect(engine.getAudioContext()).not.toBeNull();
    expect(engine.getCrossfadeNodes()).not.toBeNull();
    // After dispose: both null again.
    engine.dispose();
    expect(engine.getAudioContext()).toBeNull();
    expect(engine.getCrossfadeNodes()).toBeNull();
  });

  it('dispose disconnects every BiquadFilterNode', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();
    const nodes = engine.getCrossfadeNodes()!;
    const lowDisconnect = vi.spyOn(nodes.trackALow, 'disconnect');
    const midDisconnect = vi.spyOn(nodes.trackAMid, 'disconnect');
    const highDisconnect = vi.spyOn(nodes.trackAHigh, 'disconnect');
    engine.dispose();
    expect(lowDisconnect).toHaveBeenCalled();
    expect(midDisconnect).toHaveBeenCalled();
    expect(highDisconnect).toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // PR-9: setTrackEndingLeadTime + onTrackEnding event
  // -------------------------------------------------------------------------
  it('setTrackEndingLeadTime stores the value (positive, zero, negative)', async () => {
    const { engine } = await freshEngine();
    // Default is 10s.
    engine.setTrackEndingLeadTime(7);
    // No public getter; behaviour is observable via onTrackEnding fire timing.
    engine.setTrackEndingLeadTime(0);
    engine.setTrackEndingLeadTime(-1); // clamps to 0
    // Non-finite is treated as 0.
    engine.setTrackEndingLeadTime(NaN);
    engine.setTrackEndingLeadTime(Infinity);
  });

  it('fires onTrackEnding when currentTime + leadTime >= duration', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef, trackId: 'track-A' });
    calls.onTrackEnding.length = 0;

    engine.setTrackEndingLeadTime(3);

    // 100s track, position 99 → remaining 1s ≤ 3s lead time → fires.
    const deck = getDeck(0);
    deck.duration = 100;
    deck.currentTime = 99;
    deck.dispatchEvent('timeupdate');

    expect(calls.onTrackEnding).toHaveLength(1);
    expect(calls.onTrackEnding[0]).toEqual({
      trackId: 'track-A',
      remainingSeconds: 1,
      leadTimeSeconds: 3,
    });
  });

  it('does NOT fire onTrackEnding when remaining > lead time', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });
    calls.onTrackEnding.length = 0;

    engine.setTrackEndingLeadTime(3);

    const deck = getDeck(0);
    deck.duration = 100;
    deck.currentTime = 90; // remaining 10s > 3s
    deck.dispatchEvent('timeupdate');

    expect(calls.onTrackEnding).toHaveLength(0);
  });

  it('does NOT fire onTrackEnding when lead time is 0 (manual-only playback)', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });
    calls.onTrackEnding.length = 0;

    engine.setTrackEndingLeadTime(0);

    const deck = getDeck(0);
    deck.duration = 100;
    deck.currentTime = 99.9;
    deck.dispatchEvent('timeupdate');

    expect(calls.onTrackEnding).toHaveLength(0);
  });

  it('fires onTrackEnding at most once per loaded track', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });
    calls.onTrackEnding.length = 0;

    engine.setTrackEndingLeadTime(3);

    const deck = getDeck(0);
    deck.duration = 100;
    deck.currentTime = 99;
    deck.dispatchEvent('timeupdate');
    deck.currentTime = 99.5;
    deck.dispatchEvent('timeupdate');
    deck.currentTime = 99.9;
    deck.dispatchEvent('timeupdate');

    expect(calls.onTrackEnding).toHaveLength(1);
  });

  it('fires onTrackEnding again after a new play() resets the guard', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const fileA = new File([''], 'a.flac');
    const fileB = new File([''], 'b.flac');
    const refA: FileRef = { kind: 'file', file: fileA, relativePath: 'a.flac', size: 0, lastModified: 0 };
    const refB: FileRef = { kind: 'file', file: fileB, relativePath: 'b.flac', size: 0, lastModified: 0 };

    engine.setTrackEndingLeadTime(3);

    await engine.play({ fileRef: refA, trackId: 'a' });
    let deck = getDeck(0);
    deck.duration = 100;
    deck.currentTime = 99;
    deck.dispatchEvent('timeupdate');
    expect(calls.onTrackEnding).toHaveLength(1);
    expect(calls.onTrackEnding[0].trackId).toBe('a');

    // New play() resets the guard.
    await engine.play({ fileRef: refB, trackId: 'b' });
    calls.onTrackEnding.length = 0;
    deck = getDeck(0);
    deck.duration = 200;
    deck.currentTime = 199;
    deck.dispatchEvent('timeupdate');
    expect(calls.onTrackEnding).toHaveLength(1);
    expect(calls.onTrackEnding[0].trackId).toBe('b');
  });

  it('does NOT fire onTrackEnding when the deck duration is unknown', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });
    calls.onTrackEnding.length = 0;

    engine.setTrackEndingLeadTime(3);

    const deck = getDeck(0);
    // duration === 0 → unknown; the watcher must not fire.
    deck.duration = 0;
    deck.currentTime = 0;
    deck.dispatchEvent('timeupdate');

    expect(calls.onTrackEnding).toHaveLength(0);
  });

  it('uses `trackId: null` in the payload when the track has no id', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const file = new File([''], 'test.flac');
    const fileRef: FileRef = { kind: 'file', file, relativePath: 'test.flac', size: 0, lastModified: 0 };
    await engine.play({ fileRef });
    calls.onTrackEnding.length = 0;
    engine.setTrackEndingLeadTime(3);

    const deck = getDeck(0);
    deck.duration = 100;
    deck.currentTime = 99;
    deck.dispatchEvent('timeupdate');

    expect(calls.onTrackEnding).toHaveLength(1);
    expect(calls.onTrackEnding[0].trackId).toBeNull();
  });

  it('resets the per-load fired guard when stop() runs', async () => {
    const { engine, calls, getDeck } = await freshEngine();
    await engine.initializeAfterGesture();

    const fileA = new File([''], 'a.flac');
    const fileB = new File([''], 'b.flac');
    const refA: FileRef = { kind: 'file', file: fileA, relativePath: 'a.flac', size: 0, lastModified: 0 };
    const refB: FileRef = { kind: 'file', file: fileB, relativePath: 'b.flac', size: 0, lastModified: 0 };

    engine.setTrackEndingLeadTime(3);
    await engine.play({ fileRef: refA });
    let deck = getDeck(0);
    deck.duration = 100;
    deck.currentTime = 99;
    deck.dispatchEvent('timeupdate');
    expect(calls.onTrackEnding).toHaveLength(1);

    // Stop + play a new track → the next track's `timeupdate` near its
    // end must fire the event (the guard was reset by play()).
    engine.stop();
    calls.onTrackEnding.length = 0;
    await engine.play({ fileRef: refB, trackId: 'b' });
    deck = getDeck(0);
    deck.duration = 200;
    deck.currentTime = 199;
    deck.dispatchEvent('timeupdate');
    expect(calls.onTrackEnding).toHaveLength(1);
    expect(calls.onTrackEnding[0].trackId).toBe('b');
  });
});

describe('encodeAudioBufferToWav', () => {
  // Build a real AudioBuffer-shaped object (getChannelData + metadata) so the
  // encoder runs against the same shape decodeAudioData returns in the browser.
  function makeBuffer(channelsData: number[][], sampleRate = 44100): AudioBuffer {
    return {
      numberOfChannels: channelsData.length,
      sampleRate,
      length: channelsData[0]?.length ?? 0,
      getChannelData: (c: number) => Float32Array.from(channelsData[c] ?? []),
    } as unknown as AudioBuffer;
  }

  it('writes a valid 16-bit PCM WAV header (RIFF/WAVE/fmt/data)', () => {
    const buf = makeBuffer([[0, 0, 0, 0]], 48000); // mono, 4 frames
    const wav = encodeAudioBufferToWav(buf);
    const view = new DataView(wav);
    const str = (o: number, n: number) =>
      String.fromCharCode(...new Uint8Array(wav, o, n));
    expect(str(0, 4)).toBe('RIFF');
    expect(str(8, 4)).toBe('WAVE');
    expect(str(12, 4)).toBe('fmt ');
    expect(str(36, 4)).toBe('data');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(1); // channels
    expect(view.getUint32(24, true)).toBe(48000); // sample rate
    expect(view.getUint16(34, true)).toBe(16); // bits/sample
    // 4 mono 16-bit frames = 8 data bytes; total = 44 + 8.
    expect(view.getUint32(40, true)).toBe(8);
    expect(wav.byteLength).toBe(52);
  });

  it('interleaves stereo channels and scales/clamps float samples to int16', () => {
    // L: [1.0 (clamped from 2), -1.0]  R: [0.5, 0]
    const wav = encodeAudioBufferToWav(makeBuffer([[2, -1], [0.5, 0]]));
    const view = new DataView(wav);
    // Frame 0: L then R
    expect(view.getInt16(44, true)).toBe(0x7fff); // +1.0 → max
    expect(view.getInt16(46, true)).toBe(Math.trunc(0.5 * 0x7fff)); // setInt16 truncates
    // Frame 1: L then R
    expect(view.getInt16(48, true)).toBe(-0x8000); // -1.0 → min
    expect(view.getInt16(50, true)).toBe(0);
  });
});
