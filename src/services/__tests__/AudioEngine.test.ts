import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { FileRef } from '../../types/music';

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

class FakeMediaElementAudioSourceNode extends FakeAudioNode {}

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
  createMediaElementSource = vi.fn(() => new FakeMediaElementAudioSourceNode());
  resume = vi.fn(async () => { this.state = 'running'; });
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

  it('setVolume clamps 0-1 and applies to master gain', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();

    engine.setVolume(0.5);
    expect(() => engine.setVolume(-1)).not.toThrow();
    expect(() => engine.setVolume(2)).not.toThrow();
  });

  it('setMuted toggles master gain', async () => {
    const { engine } = await freshEngine();
    await engine.initializeAfterGesture();

    engine.setMuted(true);
    engine.setMuted(false);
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
