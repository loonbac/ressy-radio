import { useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../../services/AudioEngine';
import { CapabilityService } from '../../services/CapabilityService';
import { usePlayerStore } from '../../stores/playerStore';
import type { PlaybackState } from '../../types/ui';
import { playerController } from './playerController';

// ---------------------------------------------------------------------------
// useAudioEngine
// ---------------------------------------------------------------------------
// React hook that wires the imperative `AudioEngine` singleton into the
// reactive `playerStore` Zustand state. Mount once near the top of the tree
// (the `useAppController` hook in PR-8b is the canonical mount point).
//
// Responsibilities:
// 1. Subscribe AudioEngine's outbound events to playerStore setters. The
//    engine has no knowledge of Zustand — the hook is the bridge.
// 2. Detect browser capabilities on mount and push the result into
//    playerStore.compatibility so the UI can disable the player when the
//    browser can't decode FLAC or doesn't expose Web Audio.
// 3. Lazy-init the AudioContext after the first user gesture (the browser
//    autoplay policy blocks AudioContext.resume() until then). The hook
//    invokes `engine.initializeAfterGesture()` once; the call is idempotent
//    and resumes a suspended context without throwing.
// 4. Expose the live AnalyserNode so VisualizerPanel can read frequency data
//    in its rAF loop without re-querying the engine.
//
// Returns:
//   { analyser } — AnalyserNode is `null` until the audio context is ready
//   (typically: right after the first user gesture). VisualizerPanel uses
//   this null-state to render idle bars.

// ---------------------------------------------------------------------------
// Compatibility state shape — narrows the BrowserCapabilities boolean flags
// down to the store's union-string values.
// ---------------------------------------------------------------------------

const COMPATIBILITY_UNKNOWN = {
  flac: 'unknown' as const,
  webAudio: 'unknown' as const,
  directoryAccess: 'unknown' as const,
};

function buildCompatibilityState(): {
  flac: 'supported' | 'unsupported';
  webAudio: 'supported' | 'unsupported';
  directoryAccess: 'supported' | 'fallback';
} {
  const caps = CapabilityService.getInstance().detect();
  return {
    flac: caps.flac ? 'supported' : 'unsupported',
    webAudio: caps.webAudio ? 'supported' : 'unsupported',
    // Directory access: primary API ("supported") or any fallback ("fallback").
    directoryAccess:
      caps.directoryPicker || caps.webkitDirectoryInput ? 'supported' : 'fallback',
  };
}

// PlaybackState type the engine actually pushes; we cast to the store's
// strict union on assignment. The engine emits only the documented subset.
const ALLOWED_PLAYBACK_STATES: ReadonlySet<PlaybackState> = new Set<PlaybackState>([
  'idle',
  'loading',
  'playing',
  'paused',
  'buffering',
  'ended',
  'error',
  'unsupported',
]);

function coercePlaybackState(value: string): PlaybackState {
  return (ALLOWED_PLAYBACK_STATES.has(value as PlaybackState)
    ? (value as PlaybackState)
    : 'idle');
}

/**
 * Bind the `AudioEngine` singleton to `playerStore`. Mount once.
 *
 * The returned `analyser` is `null` until `engine.initializeAfterGesture()`
 * completes (typically right after the first user click / keypress in the
 * app). VisualizerPanel uses this null-state to render idle bars.
 */
export function useAudioEngine(): { analyser: AnalyserNode | null } {
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  // Guard against React 19 StrictMode double-mount (which would otherwise
  // wire the same event callbacks twice and call initializeAfterGesture
  // twice in dev). The ref's `false → true` flip locks the effect body.
  const initialized = useRef(false);

  useEffect(() => {
    if (initialized.current) return;
    initialized.current = true;

    const engine = AudioEngine.getInstance();

    // Wire engine events → store setters. The hook is the ONLY place the
    // imperative engine surfaces its state to the reactive UI. Capturing the
    // getState() reference (not the subscription) so callbacks always read
    // the freshest state without going through Zustand's reactivity.
    engine.setEvents({
      onStateChange: (state: string) => {
        usePlayerStore.getState().setPlaybackState(coercePlaybackState(state));
      },
      onTimeUpdate: (position: number) => {
        usePlayerStore.getState().setPosition(position);
      },
      onDurationChange: (duration: number) => {
        usePlayerStore.getState().setDuration(duration);
      },
      // When a track ends, the engine fires `onEnded`. We delegate to
      // playerController.next() so the controller's repeat/shuffle/crossfade
      // logic owns the transition. If there's no next track, the controller
      // stops the engine and sets playbackState to 'ended' — which the engine
      // will see on its next event tick and propagate back as 'idle'.
      onEnded: () => {
        void playerController.next();
      },
      onError: (message: string) => {
        const player = usePlayerStore.getState();
        player.setError(message);
        player.setPlaybackState('error');
      },
      onAnalyserReady: (node: AnalyserNode | null) => {
        setAnalyser(node);
        usePlayerStore.getState().setAnalyserReady(node !== null);
      },
      // PR-9: when the current track is within the lead time of ending,
      // the engine fires `onTrackEnding`. The controller is responsible
      // for the Auto-DJ wiring (silent skip on no compatible candidate,
      // schedule a crossfade otherwise). We never call this from the
      // manual crossfade path — the engine fires it for both manual
      // and Auto-DJ playback, but the controller's `onTrackEnding`
      // is a no-op when Auto-DJ is off.
      onTrackEnding: (payload) => {
        void playerController.onTrackEnding(payload);
      },
    });

    // Detect capabilities synchronously (CapabilityService.detect is a cheap
    // boolean probe) and push the result into playerStore.compatibility so
    // the UI can disable playback when the browser can't decode FLAC.
    usePlayerStore.getState().setCompatibility({
      ...COMPATIBILITY_UNKNOWN,
      ...buildCompatibilityState(),
    });

    // Lazily initialize the audio context. `initializeAfterGesture` is a
    // no-op until the browser sees a user gesture (then resumes the
    // context and fires `onAnalyserReady`). The promise resolves after
    // `onAnalyserReady` has been emitted, so the post-init `setAnalyser`
    // below is a defensive duplicate (React 19 concurrent mode might
    // double-fire the effect; see the ref guard above).
    void engine.initializeAfterGesture().then(() => {
      setAnalyser(engine.getAnalyser());
      // Push the persisted volume / mute into the engine now that the
      // AudioContext (and master gain) exist. Without this the master gain
      // stays at its default (unity) while the UI shows the restored level —
      // so the first playback would be louder than the slider indicates.
      const player = usePlayerStore.getState();
      engine.setVolume(player.volume);
      engine.setMuted(player.muted);
      // PR-9: now that the AudioContext is up, sync the Auto-DJ
      // lead time so the `onTrackEnding` event has the right
      // window. Safe to call repeatedly (the engine just stores a
      // number).
      playerController.syncAutoDjLeadTime();
    });
  }, []);

  return { analyser };
}
