import { describe, it, expect, beforeEach } from 'vitest';
import { usePlayerStore } from '../playerStore';
import type { PlaybackState, RepeatMode } from '../../types/ui';

const initialState = usePlayerStore.getState();

function resetStore() {
  usePlayerStore.setState(initialState, true);
}

describe('playerStore', () => {
  beforeEach(() => {
    resetStore();
  });

  // -----------------------------------------------------------------------
  // Default state
  // -----------------------------------------------------------------------
  it('has expected default state', () => {
    const s = usePlayerStore.getState();
    expect(s.currentTrackId).toBeUndefined();
    expect(s.playbackState).toBe('idle');
    expect(s.positionSeconds).toBe(0);
    expect(s.durationSeconds).toBe(0);
    expect(s.volume).toBe(0.85);
    expect(s.muted).toBe(false);
    expect(s.playbackRate).toBe(1);
    expect(s.repeatMode).toBe('off');
    expect(s.crossfadeSeconds).toBe(3);
    expect(s.compatibility).toEqual({
      flac: 'unknown',
      webAudio: 'unknown',
      directoryAccess: 'unknown',
    });
    expect(s.error).toBeUndefined();
    expect(s.analyserReady).toBe(false);
  });

  // -----------------------------------------------------------------------
  // setCurrentTrack
  // -----------------------------------------------------------------------
  it('setCurrentTrack stores the track id', () => {
    usePlayerStore.getState().setCurrentTrack('track-1');
    expect(usePlayerStore.getState().currentTrackId).toBe('track-1');
  });

  it('setCurrentTrack(undefined) clears the track id', () => {
    usePlayerStore.getState().setCurrentTrack('track-1');
    usePlayerStore.getState().setCurrentTrack();
    expect(usePlayerStore.getState().currentTrackId).toBeUndefined();
  });

  // -----------------------------------------------------------------------
  // setPlaybackState
  // -----------------------------------------------------------------------
  it('setPlaybackState transitions through playback states', () => {
    const states: PlaybackState[] = ['idle', 'loading', 'playing', 'paused', 'buffering', 'ended', 'error', 'unsupported'];
    for (const state of states) {
      usePlayerStore.getState().setPlaybackState(state);
      expect(usePlayerStore.getState().playbackState).toBe(state);
    }
  });

  // -----------------------------------------------------------------------
  // setPosition / setDuration
  // -----------------------------------------------------------------------
  it('setPosition updates the current position', () => {
    usePlayerStore.getState().setPosition(42.5);
    expect(usePlayerStore.getState().positionSeconds).toBe(42.5);
  });

  it('setDuration updates the duration', () => {
    usePlayerStore.getState().setDuration(180);
    expect(usePlayerStore.getState().durationSeconds).toBe(180);
  });

  // -----------------------------------------------------------------------
  // setVolume (clamps to 0..1)
  // -----------------------------------------------------------------------
  it('setVolume clamps to [0, 1]', () => {
    usePlayerStore.getState().setVolume(2);
    expect(usePlayerStore.getState().volume).toBe(1);

    usePlayerStore.getState().setVolume(-0.5);
    expect(usePlayerStore.getState().volume).toBe(0);

    usePlayerStore.getState().setVolume(0.42);
    expect(usePlayerStore.getState().volume).toBeCloseTo(0.42);
  });

  it('setVolume accepts in-range values verbatim', () => {
    usePlayerStore.getState().setVolume(0.5);
    expect(usePlayerStore.getState().volume).toBe(0.5);
  });

  it('setVolume persists to localStorage (survives restart)', () => {
    usePlayerStore.getState().setVolume(0.33);
    expect(window.localStorage.getItem('player.volume')).toBe('0.33');
  });

  it('setMuted persists to localStorage', () => {
    usePlayerStore.getState().setMuted(true);
    expect(window.localStorage.getItem('player.muted')).toBe('true');
    usePlayerStore.getState().setMuted(false);
    expect(window.localStorage.getItem('player.muted')).toBe('false');
  });

  // -----------------------------------------------------------------------
  // setMuted
  // -----------------------------------------------------------------------
  it('setMuted toggles the mute flag', () => {
    usePlayerStore.getState().setMuted(true);
    expect(usePlayerStore.getState().muted).toBe(true);
    usePlayerStore.getState().setMuted(false);
    expect(usePlayerStore.getState().muted).toBe(false);
  });

  // -----------------------------------------------------------------------
  // setPlaybackRate (clamps)
  // -----------------------------------------------------------------------
  it('setPlaybackRate clamps to a reasonable range', () => {
    usePlayerStore.getState().setPlaybackRate(10);
    expect(usePlayerStore.getState().playbackRate).toBeLessThanOrEqual(4);

    usePlayerStore.getState().setPlaybackRate(0);
    expect(usePlayerStore.getState().playbackRate).toBeGreaterThanOrEqual(0.25);

    usePlayerStore.getState().setPlaybackRate(1.25);
    expect(usePlayerStore.getState().playbackRate).toBe(1.25);
  });

  // -----------------------------------------------------------------------
  // setRepeatMode (cycle off/all/one)
  // -----------------------------------------------------------------------
  it('setRepeatMode cycles off/all/one', () => {
    const modes: RepeatMode[] = ['off', 'all', 'one'];
    for (const mode of modes) {
      usePlayerStore.getState().setRepeatMode(mode);
      expect(usePlayerStore.getState().repeatMode).toBe(mode);
    }
  });

  // -----------------------------------------------------------------------
  // setCrossfadeSeconds (clamps 0..12)
  // -----------------------------------------------------------------------
  it('setCrossfadeSeconds clamps to [0, 12]', () => {
    usePlayerStore.getState().setCrossfadeSeconds(99);
    expect(usePlayerStore.getState().crossfadeSeconds).toBe(12);

    usePlayerStore.getState().setCrossfadeSeconds(-5);
    expect(usePlayerStore.getState().crossfadeSeconds).toBe(0);

    usePlayerStore.getState().setCrossfadeSeconds(6);
    expect(usePlayerStore.getState().crossfadeSeconds).toBe(6);
  });

  // -----------------------------------------------------------------------
  // setCompatibility (partial merge)
  // -----------------------------------------------------------------------
  it('setCompatibility merges a partial object into the existing compatibility state', () => {
    usePlayerStore.getState().setCompatibility({ flac: 'supported' });
    let s = usePlayerStore.getState();
    expect(s.compatibility).toEqual({
      flac: 'supported',
      webAudio: 'unknown',
      directoryAccess: 'unknown',
    });

    usePlayerStore.getState().setCompatibility({ webAudio: 'unsupported', directoryAccess: 'fallback' });
    s = usePlayerStore.getState();
    expect(s.compatibility).toEqual({
      flac: 'supported',
      webAudio: 'unsupported',
      directoryAccess: 'fallback',
    });
  });

  // -----------------------------------------------------------------------
  // setError / setAnalyserReady
  // -----------------------------------------------------------------------
  it('setError stores an error string', () => {
    usePlayerStore.getState().setError('decoder failed');
    expect(usePlayerStore.getState().error).toBe('decoder failed');

    usePlayerStore.getState().setError();
    expect(usePlayerStore.getState().error).toBeUndefined();
  });

  it('setAnalyserReady toggles the flag', () => {
    usePlayerStore.getState().setAnalyserReady(true);
    expect(usePlayerStore.getState().analyserReady).toBe(true);
    usePlayerStore.getState().setAnalyserReady(false);
    expect(usePlayerStore.getState().analyserReady).toBe(false);
  });

  // -----------------------------------------------------------------------
  // resetPlayback — clears transport but keeps volume / mute / rate / repeat /
  // crossfade / compatibility / analyserReady
  // -----------------------------------------------------------------------
  it('resetPlayback clears transport state but preserves user preferences and capability', () => {
    // Populate everything
    usePlayerStore.getState().setCurrentTrack('track-99');
    usePlayerStore.getState().setPlaybackState('playing');
    usePlayerStore.getState().setPosition(120);
    usePlayerStore.getState().setDuration(300);
    usePlayerStore.getState().setVolume(0.42);
    usePlayerStore.getState().setMuted(true);
    usePlayerStore.getState().setPlaybackRate(1.5);
    usePlayerStore.getState().setRepeatMode('all');
    usePlayerStore.getState().setCrossfadeSeconds(7);
    usePlayerStore.getState().setCompatibility({ flac: 'supported', webAudio: 'supported' });
    usePlayerStore.getState().setError('something went wrong');
    usePlayerStore.getState().setAnalyserReady(true);

    usePlayerStore.getState().resetPlayback();

    const s = usePlayerStore.getState();
    // Cleared
    expect(s.currentTrackId).toBeUndefined();
    expect(s.playbackState).toBe('idle');
    expect(s.positionSeconds).toBe(0);
    expect(s.durationSeconds).toBe(0);
    expect(s.error).toBeUndefined();
    // Preserved
    expect(s.volume).toBeCloseTo(0.42);
    expect(s.muted).toBe(true);
    expect(s.playbackRate).toBe(1.5);
    expect(s.repeatMode).toBe('all');
    expect(s.crossfadeSeconds).toBe(7);
    expect(s.compatibility).toEqual({
      flac: 'supported',
      webAudio: 'supported',
      directoryAccess: 'unknown',
    });
    expect(s.analyserReady).toBe(true);
  });
});