import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import {renderHook, act} from '@testing-library/react';
import { renderWithI18n } from '../../../test/I18nTestProvider';
import { usePlayerStore } from '../../../stores/playerStore';
import { useQueueStore } from '../../../stores/queueStore';
import { useLibraryStore } from '../../../stores/libraryStore';

// ---------------------------------------------------------------------------
// Mock the AudioEngine singleton. The hook only calls a few methods on the
// instance, so we record every call into shared arrays for assertion.
// ---------------------------------------------------------------------------

const engineCalls = {
  setEvents: vi.fn(),
  initializeAfterGesture: vi.fn(async () => undefined),
  getAnalyser: vi.fn<() => AnalyserNode | null>(() => null),
  setTrackEndingLeadTime: vi.fn(),
  getCrossfadeNodes: vi.fn(() => null),
  setVolume: vi.fn(),
  setMuted: vi.fn(),
  // PR-10: AudioContext public getter (used by playerController to build
  // the CrossfadeCoordinator). Returning null here is fine for this test
  // file — the bindings hook itself never calls it.
  getAudioContext: vi.fn(() => null),
};

interface StoredEvents {
  onStateChange?: (s: string) => void;
  onTimeUpdate?: (p: number) => void;
  onDurationChange?: (d: number) => void;
  onEnded?: () => void;
  onError?: (m: string) => void;
  onAnalyserReady?: (a: AnalyserNode | null) => void;
  onTrackEnding?: (p: { trackId: string | null; remainingSeconds: number; leadTimeSeconds: number }) => void;
}

let storedEvents: StoredEvents = {};

vi.mock('../../../services/AudioEngine', () => ({
  AudioEngine: {
    getInstance: () => ({
      setEvents: (events: StoredEvents) => {
        engineCalls.setEvents(events);
        storedEvents = events;
      },
      initializeAfterGesture: engineCalls.initializeAfterGesture,
      getAnalyser: engineCalls.getAnalyser,
      setTrackEndingLeadTime: engineCalls.setTrackEndingLeadTime,
      getCrossfadeNodes: engineCalls.getCrossfadeNodes,
      getAudioContext: engineCalls.getAudioContext,
      setVolume: engineCalls.setVolume,
      setMuted: engineCalls.setMuted,
    }),
  },
}));

// ---------------------------------------------------------------------------
// Capability mock — controls what the capability probe returns on mount.
// We can flip flags mid-test to verify the hook pushes state into the store.
// ---------------------------------------------------------------------------

const capabilityState = {
  flac: true,
  webAudio: true,
  directoryPicker: true,
  webkitDirectoryInput: true,
  reducedMotion: false,
};

vi.mock('../../../services/CapabilityService', () => ({
  CapabilityService: {
    getInstance: () => ({
      detect: () => ({ ...capabilityState }),
    }),
  },
}));

// Mock the playerController dependencies so `onEnded` and `onTrackEnding`
// don't have to set up a real queue/track scenario in this test file.
vi.mock('../playerController', () => ({
  playerController: {
    next: vi.fn(),
    syncAutoDjLeadTime: vi.fn(),
    onTrackEnding: vi.fn(),
  },
}));

// Import AFTER mocks so the hook sees the mocked singletons.
const { useAudioEngine } = await import('../audioEngineBindings');

// ---------------------------------------------------------------------------
// Store snapshots for resetting between tests.
// ---------------------------------------------------------------------------

const playerInitial = usePlayerStore.getState();
const queueInitial = useQueueStore.getState();
const libraryInitial = useLibraryStore.getState();

function resetStores() {
  usePlayerStore.setState(playerInitial, true);
  useQueueStore.setState(queueInitial, true);
  useLibraryStore.setState(libraryInitial, true);
  for (const fn of Object.values(engineCalls)) fn.mockClear();
  engineCalls.getAnalyser.mockReturnValue(null);
  storedEvents = {};
  capabilityState.flac = true;
  capabilityState.webAudio = true;
  capabilityState.directoryPicker = true;
  capabilityState.webkitDirectoryInput = true;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useAudioEngine', () => {
  beforeEach(() => {
    resetStores();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sets up the AudioEngine event callbacks on mount', () => {
    renderHook(() => useAudioEngine());

    expect(engineCalls.setEvents).toHaveBeenCalledTimes(1);
    const events = engineCalls.setEvents.mock.calls[0]?.[0] as StoredEvents;
    // Each callback is present and a function.
    expect(typeof events.onStateChange).toBe('function');
    expect(typeof events.onTimeUpdate).toBe('function');
    expect(typeof events.onDurationChange).toBe('function');
    expect(typeof events.onEnded).toBe('function');
    expect(typeof events.onError).toBe('function');
    expect(typeof events.onAnalyserReady).toBe('function');
  });

  it('detects capabilities on mount and pushes them into playerStore.compatibility', () => {
    capabilityState.flac = true;
    capabilityState.webAudio = true;
    capabilityState.directoryPicker = true;
    capabilityState.webkitDirectoryInput = true;

    renderHook(() => useAudioEngine());

    const compat = usePlayerStore.getState().compatibility;
    expect(compat.flac).toBe('supported');
    expect(compat.webAudio).toBe('supported');
    expect(compat.directoryAccess).toBe('supported');
  });

  it('marks flac as unsupported when CapabilityService returns flac=false', () => {
    capabilityState.flac = false;

    renderHook(() => useAudioEngine());

    expect(usePlayerStore.getState().compatibility.flac).toBe('unsupported');
  });

  it('marks webAudio as unsupported when CapabilityService returns webAudio=false', () => {
    capabilityState.webAudio = false;

    renderHook(() => useAudioEngine());

    expect(usePlayerStore.getState().compatibility.webAudio).toBe('unsupported');
  });

  it('falls back to directoryAccess="fallback" when neither picker nor webkit input is supported', () => {
    capabilityState.directoryPicker = false;
    capabilityState.webkitDirectoryInput = false;

    renderHook(() => useAudioEngine());

    expect(usePlayerStore.getState().compatibility.directoryAccess).toBe('fallback');
  });

  it('initializes the audio context after mount (gesture-gated)', () => {
    renderHook(() => useAudioEngine());
    expect(engineCalls.initializeAfterGesture).toHaveBeenCalledTimes(1);
  });

  it('onStateChange callback updates playerStore.playbackState', () => {
    renderHook(() => useAudioEngine());

    act(() => {
      storedEvents.onStateChange?.('playing');
    });
    expect(usePlayerStore.getState().playbackState).toBe('playing');

    act(() => {
      storedEvents.onStateChange?.('paused');
    });
    expect(usePlayerStore.getState().playbackState).toBe('paused');
  });

  it('onStateChange coerces unknown states to "idle"', () => {
    renderHook(() => useAudioEngine());

    act(() => {
      storedEvents.onStateChange?.('some-future-state');
    });
    expect(usePlayerStore.getState().playbackState).toBe('idle');
  });

  it('onTimeUpdate callback updates playerStore.positionSeconds', () => {
    renderHook(() => useAudioEngine());

    act(() => {
      storedEvents.onTimeUpdate?.(42.5);
    });
    expect(usePlayerStore.getState().positionSeconds).toBe(42.5);
  });

  it('onDurationChange callback updates playerStore.durationSeconds', () => {
    renderHook(() => useAudioEngine());

    act(() => {
      storedEvents.onDurationChange?.(180);
    });
    expect(usePlayerStore.getState().durationSeconds).toBe(180);
  });

  it('onError callback sets error and playbackState="error"', () => {
    renderHook(() => useAudioEngine());

    act(() => {
      storedEvents.onError?.('decoder failed');
    });
    const s = usePlayerStore.getState();
    expect(s.error).toBe('decoder failed');
    expect(s.playbackState).toBe('error');
  });

  it('onEnded callback delegates to playerController.next', async () => {
    const { playerController } = await import('../playerController');
    const nextSpy = vi.mocked(playerController.next);

    renderHook(() => useAudioEngine());

    act(() => {
      storedEvents.onEnded?.();
    });
    expect(nextSpy).toHaveBeenCalledTimes(1);
  });

  it('onAnalyserReady callback updates hook state and store flag when analyser is non-null', async () => {
    const fakeAnalyser = { fftSize: 1024 } as unknown as AnalyserNode;
    engineCalls.getAnalyser.mockReturnValue(fakeAnalyser);

    const { result } = renderHook(() => useAudioEngine());
    // Drain the initializeAfterGesture().then() microtask so React's
    // batching is consistent for subsequent state updates.
    await act(async () => {
      await Promise.resolve();
    });

    act(() => {
      storedEvents.onAnalyserReady?.(fakeAnalyser);
    });

    expect(result.current.analyser).toBe(fakeAnalyser);
    expect(usePlayerStore.getState().analyserReady).toBe(true);
  });

  it('onAnalyserReady with null sets the hook state back to null', async () => {
    engineCalls.getAnalyser.mockReturnValue({ fftSize: 1024 } as unknown as AnalyserNode);

    const { result } = renderHook(() => useAudioEngine());
    // Drain the initializeAfterGesture().then() microtask.
    await act(async () => {
      await Promise.resolve();
    });

    // First, set the analyser to a non-null value.
    act(() => {
      storedEvents.onAnalyserReady?.({ fftSize: 1024 } as unknown as AnalyserNode);
    });
    expect(result.current.analyser).not.toBeNull();

    // Then null it out (simulating dispose).
    act(() => {
      storedEvents.onAnalyserReady?.(null);
    });
    expect(result.current.analyser).toBeNull();
    expect(usePlayerStore.getState().analyserReady).toBe(false);
  });

  it('returns analyser=null on first render (before the engine fires the ready event)', () => {
    const { result } = renderHook(() => useAudioEngine());
    expect(result.current.analyser).toBeNull();
  });

  it('runs the effect body only once across re-renders', () => {
    const { rerender } = renderHook(() => useAudioEngine());
    rerender();
    rerender();
    expect(engineCalls.setEvents).toHaveBeenCalledTimes(1);
    expect(engineCalls.initializeAfterGesture).toHaveBeenCalledTimes(1);
  });
});
