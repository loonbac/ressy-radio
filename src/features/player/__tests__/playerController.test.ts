import { describe, it, expect, beforeEach, vi } from 'vitest';
import { usePlayerStore } from '../../../stores/playerStore';
import { useQueueStore } from '../../../stores/queueStore';
import { useLibraryStore } from '../../../stores/libraryStore';
import { useDjStore } from '../../../stores/djStore';
import type { Track } from '../../../types/music';
import type { FileRef } from '../../../types/music';
import type { RepeatMode } from '../../../types/ui';

// ---------------------------------------------------------------------------
// Mock the AudioEngine singleton before importing the controller. The
// controller calls `AudioEngine.getInstance()` on every method, so we need
// a stable, controllable mock instance that the controller can grab.
// ---------------------------------------------------------------------------

const engineMock = {
  play: vi.fn(async () => undefined),
  pause: vi.fn(),
  resume: vi.fn(async () => undefined),
  stop: vi.fn(),
  seek: vi.fn(),
  setVolume: vi.fn(),
  setMuted: vi.fn(),
  setPlaybackRate: vi.fn(),
  crossfadeTo: vi.fn(async () => undefined),
  initializeAfterGesture: vi.fn(async () => undefined),
  getAnalyser: vi.fn(() => null),
  dispose: vi.fn(),
  setEvents: vi.fn(),
  setTrackEndingLeadTime: vi.fn(),
  getCrossfadeNodes: vi.fn(() => null),
  // PR-10: public getter for the AudioContext (replaces the typed
  // cast `engine['ctx']` the controller used in PR-9). Tests that
  // need an actual context assign this to a fake in `beforeEach`.
  getAudioContext: vi.fn(() => null),
};

vi.mock('../../../services/AudioEngine', () => ({
  AudioEngine: {
    getInstance: () => engineMock,
  },
}));

// Import AFTER the mock so the controller sees the mocked singleton.
const { playerController } = await import('../playerController');

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeFile(name: string): File {
  return new File(['mock'], name, { type: 'audio/flac' });
}

function makeFileRef(relativePath: string): FileRef {
  const file = makeFile(relativePath);
  return {
    kind: 'file',
    file,
    relativePath,
    size: file.size,
    lastModified: 0,
  };
}

function makeTrack(id: string, title?: string): Track {
  return {
    id,
    title: title ?? `Track ${id}`,
    artists: ['Test Artist'],
    album: 'Test Album',
    durationSeconds: 200,
    searchText: '',
    fileRef: makeFileRef(`${id}.flac`),
  };
}

function makePlaylist(id: string, trackIds: string[]) {
  return {
    id,
    name: 'Test Playlist',
    trackIds,
    createdAt: 0,
    updatedAt: 0,
  };
}

// ---------------------------------------------------------------------------
// Store snapshots — captured once so each test can reset to a known empty
// state without touching the singleton mock.
// ---------------------------------------------------------------------------

const playerInitial = usePlayerStore.getState();
const queueInitial = useQueueStore.getState();
const libraryInitial = useLibraryStore.getState();
const djInitial = useDjStore.getState();

function resetStores() {
  usePlayerStore.setState(playerInitial, true);
  useQueueStore.setState(queueInitial, true);
  useLibraryStore.setState(libraryInitial, true);
  useDjStore.setState(djInitial, true);
}

function seedTracks(trackIds: string[]): Record<string, Track> {
  const tracksById: Record<string, Track> = {};
  for (const id of trackIds) {
    tracksById[id] = makeTrack(id);
  }
  useLibraryStore.setState({ tracksById });
  return tracksById;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('playerController', () => {
  beforeEach(() => {
    resetStores();
    // Reset every mock; do not reset implementations (we WANT the resolved
    // promises to stay as `undefined`).
    for (const fn of Object.values(engineMock)) {
      fn.mockClear();
    }
  });

  // -------------------------------------------------------------------------
  // playTrack
  // -------------------------------------------------------------------------
  it('playTrack sets current track, seeds the queue, and calls engine.play', async () => {
    seedTracks(['track-1', 'track-2', 'track-3']);

    await playerController.playTrack('track-2');

    // Current track set
    expect(usePlayerStore.getState().currentTrackId).toBe('track-2');
    // Playback state surfaces 'loading' until the engine emits a state event
    // (the real engine fires 'playing' via the bindings hook; the test mock
    // doesn't, so we assert the loading state the controller itself set).
    expect(usePlayerStore.getState().playbackState).toBe('loading');

    // Queue seeded with just this one track (playTrack seeds a single-track queue)
    expect(useQueueStore.getState().entries.map((e) => e.trackId)).toEqual(['track-2']);

    // Engine.play called with the track's fileRef
    expect(engineMock.play).toHaveBeenCalledTimes(1);
    const firstCall = engineMock.play.mock.calls[0] as [{ fileRef: FileRef }] | undefined;
    expect(firstCall?.[0]?.fileRef.relativePath).toBe('track-2.flac');
  });

  it('playTrack is a no-op when the track id is unknown', async () => {
    await playerController.playTrack('does-not-exist');
    expect(engineMock.play).not.toHaveBeenCalled();
    expect(usePlayerStore.getState().currentTrackId).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // playAllShuffled
  // -------------------------------------------------------------------------
  it('playAllShuffled seeds the whole set, turns shuffle on, and plays', async () => {
    seedTracks(['track-1', 'track-2', 'track-3']);

    await playerController.playAllShuffled(['track-1', 'track-2', 'track-3']);

    const queue = useQueueStore.getState();
    // Every track is queued …
    expect(queue.entries.map((e) => e.trackId).sort()).toEqual([
      'track-1',
      'track-2',
      'track-3',
    ]);
    // … shuffle is enabled …
    expect(queue.shuffleEnabled).toBe(true);
    // … a track is current and playback started.
    expect(usePlayerStore.getState().currentTrackId).toBeDefined();
    expect(engineMock.play).toHaveBeenCalledTimes(1);
  });

  it('playAllShuffled is a no-op on an empty set', async () => {
    await playerController.playAllShuffled([]);
    expect(engineMock.play).not.toHaveBeenCalled();
    expect(useQueueStore.getState().entries).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // playPlaylist
  // -------------------------------------------------------------------------
  it('playPlaylist seeds the queue from the playlist and calls engine.play on the first track', async () => {
    seedTracks(['p-1', 'p-2', 'p-3']);
    useLibraryStore.setState({
      playlistsById: {
        'pl-1': makePlaylist('pl-1', ['p-1', 'p-2', 'p-3']),
      },
      playlistOrder: ['pl-1'],
    });

    await playerController.playPlaylist('pl-1');

    expect(usePlayerStore.getState().currentTrackId).toBe('p-1');
    expect(useQueueStore.getState().entries.map((e) => e.trackId)).toEqual(['p-1', 'p-2', 'p-3']);
    // entries carry the playlist source
    expect(useQueueStore.getState().entries[0]?.source).toBe('playlist');
    expect(useQueueStore.getState().entries[0]?.sourceId).toBe('pl-1');

    expect(engineMock.play).toHaveBeenCalledTimes(1);
  });

  it('playPlaylist is a no-op when the playlist has no tracks', async () => {
    useLibraryStore.setState({
      playlistsById: {
        'pl-empty': makePlaylist('pl-empty', []),
      },
      playlistOrder: ['pl-empty'],
    });
    await playerController.playPlaylist('pl-empty');
    expect(engineMock.play).not.toHaveBeenCalled();
  });

  it('playPlaylist is a no-op when the playlist id is unknown', async () => {
    await playerController.playPlaylist('nope');
    expect(engineMock.play).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // playQueueEntry
  // -------------------------------------------------------------------------
  it('playQueueEntry sets the cursor and plays the matching entry', async () => {
    seedTracks(['q-1', 'q-2', 'q-3']);
    useQueueStore.getState().seedFromTracks(['q-1', 'q-2', 'q-3']);

    const targetEntry = useQueueStore.getState().entries[1];
    expect(targetEntry).toBeDefined();

    await playerController.playQueueEntry(targetEntry!.id);

    expect(useQueueStore.getState().cursor).toBe(1);
    expect(usePlayerStore.getState().currentTrackId).toBe('q-2');
    expect(engineMock.play).toHaveBeenCalledTimes(1);
  });

  it('playQueueEntry is a no-op when the entry id is unknown', async () => {
    // Queue is empty — there is no entry whose cursor could be moved, so the
    // controller cannot find a track to play.
    await playerController.playQueueEntry('nope');
    expect(engineMock.play).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // togglePlayPause
  // -------------------------------------------------------------------------
  it('togglePlayPause calls engine.pause when playback state is "playing"', () => {
    usePlayerStore.getState().setPlaybackState('playing');
    playerController.togglePlayPause();
    expect(engineMock.pause).toHaveBeenCalledTimes(1);
    expect(engineMock.resume).not.toHaveBeenCalled();
  });

  it('togglePlayPause calls engine.resume when playback state is "paused"', () => {
    usePlayerStore.getState().setPlaybackState('paused');
    playerController.togglePlayPause();
    expect(engineMock.resume).toHaveBeenCalledTimes(1);
    expect(engineMock.pause).not.toHaveBeenCalled();
  });

  it('togglePlayPause pauses from active states (buffering / loading), not just playing', () => {
    // The <audio> element fires 'waiting' during FLAC decode, flipping the
    // store to 'buffering'. A pause click in that window must still pause —
    // previously it was a silent no-op, which made pausing feel laggy.
    const activeStates = ['buffering', 'loading'] as const;
    for (const state of activeStates) {
      usePlayerStore.getState().setPlaybackState(state);
      engineMock.pause.mockClear();
      engineMock.resume.mockClear();
      playerController.togglePlayPause();
      expect(engineMock.pause).toHaveBeenCalledTimes(1);
      expect(engineMock.resume).not.toHaveBeenCalled();
    }
  });

  it('togglePlayPause is a no-op in genuinely stopped states', () => {
    const states = ['idle', 'ended', 'error', 'unsupported'] as const;
    for (const state of states) {
      usePlayerStore.getState().setPlaybackState(state);
      engineMock.pause.mockClear();
      engineMock.resume.mockClear();
      playerController.togglePlayPause();
      expect(engineMock.pause).not.toHaveBeenCalled();
      expect(engineMock.resume).not.toHaveBeenCalled();
    }
  });

  // -------------------------------------------------------------------------
  // next
  // -------------------------------------------------------------------------
  it('next advances the queue cursor and calls engine.play when repeat is "off"', async () => {
    seedTracks(['n-1', 'n-2', 'n-3']);
    useQueueStore.getState().seedFromTracks(['n-1', 'n-2', 'n-3']);
    usePlayerStore.getState().setRepeatMode('off');
    usePlayerStore.getState().setCrossfadeSeconds(0); // no crossfade

    await playerController.next();

    expect(useQueueStore.getState().cursor).toBe(1);
    expect(usePlayerStore.getState().currentTrackId).toBe('n-2');
    expect(engineMock.play).toHaveBeenCalledTimes(1);
    expect(engineMock.crossfadeTo).not.toHaveBeenCalled();
  });

  it('next uses crossfadeTo when crossfadeSeconds > 0', async () => {
    seedTracks(['n-1', 'n-2']);
    useQueueStore.getState().seedFromTracks(['n-1', 'n-2']);
    usePlayerStore.getState().setRepeatMode('off');
    usePlayerStore.getState().setCrossfadeSeconds(3);

    await playerController.next();

    expect(engineMock.crossfadeTo).toHaveBeenCalledTimes(1);
    const args = engineMock.crossfadeTo.mock.calls[0] as unknown as [{ fileRef: FileRef }, number];
    expect(args[0].fileRef.relativePath).toBe('n-2.flac');
    expect(args[1]).toBe(3);
    expect(engineMock.play).not.toHaveBeenCalled();
  });

  it('next stops the engine and sets playbackState to "ended" at end of queue (repeat off)', async () => {
    seedTracks(['n-1']);
    useQueueStore.getState().seedFromTracks(['n-1']);
    usePlayerStore.getState().setRepeatMode('off');

    await playerController.next();

    expect(engineMock.stop).toHaveBeenCalledTimes(1);
    expect(usePlayerStore.getState().playbackState).toBe('ended');
    expect(engineMock.play).not.toHaveBeenCalled();
    expect(engineMock.crossfadeTo).not.toHaveBeenCalled();
  });

  it('next wraps to index 0 when repeat is "all"', async () => {
    seedTracks(['n-1', 'n-2']);
    useQueueStore.getState().seedFromTracks(['n-1', 'n-2']);
    usePlayerStore.getState().setRepeatMode('all');
    usePlayerStore.getState().setCrossfadeSeconds(0);

    // cursor starts at 0 (n-1). Advance once -> cursor 1 (n-2).
    await playerController.next();
    expect(useQueueStore.getState().cursor).toBe(1);

    // Advance again -> wrap to cursor 0 (n-1).
    await playerController.next();
    expect(useQueueStore.getState().cursor).toBe(0);
    expect(usePlayerStore.getState().currentTrackId).toBe('n-1');
  });

  // -------------------------------------------------------------------------
  // previous
  // -------------------------------------------------------------------------
  it('previous pops history and plays the prior track', async () => {
    seedTracks(['p-1', 'p-2']);
    useQueueStore.getState().seedFromTracks(['p-1', 'p-2']);
    usePlayerStore.getState().setCrossfadeSeconds(0); // direct play (not crossfade)
    // Advance to push p-1 into history.
    await playerController.next();

    expect(useQueueStore.getState().history.length).toBe(1);

    await playerController.previous();

    expect(useQueueStore.getState().cursor).toBe(0);
    expect(usePlayerStore.getState().currentTrackId).toBe('p-1');
    expect(useQueueStore.getState().history.length).toBe(0);
    // Two plays total: one from next(), one from previous().
    expect(engineMock.play).toHaveBeenCalledTimes(2);
    expect(engineMock.crossfadeTo).not.toHaveBeenCalled();
  });

  it('previous is a no-op when history is empty', async () => {
    seedTracks(['p-1']);
    useQueueStore.getState().seedFromTracks(['p-1']);

    await playerController.previous();

    expect(engineMock.play).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // setVolume
  // -------------------------------------------------------------------------
  it('setVolume updates both the store and the engine', () => {
    playerController.setVolume(0.42);
    expect(usePlayerStore.getState().volume).toBeCloseTo(0.42);
    expect(engineMock.setVolume).toHaveBeenCalledWith(0.42);
  });

  it('setVolume clamps out-of-range values via the store', () => {
    playerController.setVolume(99);
    expect(usePlayerStore.getState().volume).toBe(1);
    expect(engineMock.setVolume).toHaveBeenCalledWith(1);

    playerController.setVolume(-1);
    expect(usePlayerStore.getState().volume).toBe(0);
    expect(engineMock.setVolume).toHaveBeenLastCalledWith(0);
  });

  // -------------------------------------------------------------------------
  // setMuted
  // -------------------------------------------------------------------------
  it('setMuted updates both the store and the engine', () => {
    playerController.setMuted(true);
    expect(usePlayerStore.getState().muted).toBe(true);
    expect(engineMock.setMuted).toHaveBeenCalledWith(true);
  });

  // -------------------------------------------------------------------------
  // setPlaybackRate
  // -------------------------------------------------------------------------
  it('setPlaybackRate updates both the store and the engine', () => {
    playerController.setPlaybackRate(1.5);
    expect(usePlayerStore.getState().playbackRate).toBe(1.5);
    expect(engineMock.setPlaybackRate).toHaveBeenCalledWith(1.5);
  });

  // -------------------------------------------------------------------------
  // setRepeatMode
  // -------------------------------------------------------------------------
  it('setRepeatMode cycles off/all/one on the store', () => {
    const modes: RepeatMode[] = ['off', 'all', 'one'];
    for (const mode of modes) {
      playerController.setRepeatMode(mode);
      expect(usePlayerStore.getState().repeatMode).toBe(mode);
    }
    // Pure store mutation — no engine call.
    expect(engineMock.setPlaybackRate).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // setShuffle
  // -------------------------------------------------------------------------
  it('setShuffle toggles queueStore.shuffleEnabled', () => {
    expect(useQueueStore.getState().shuffleEnabled).toBe(false);
    playerController.setShuffle(true);
    expect(useQueueStore.getState().shuffleEnabled).toBe(true);
    playerController.setShuffle(false);
    expect(useQueueStore.getState().shuffleEnabled).toBe(false);
  });

  // -------------------------------------------------------------------------
  // setCrossfadeSeconds
  // -------------------------------------------------------------------------
  it('setCrossfadeSeconds updates the store (engine reads it on next crossfade)', () => {
    playerController.setCrossfadeSeconds(7);
    expect(usePlayerStore.getState().crossfadeSeconds).toBe(7);
  });

  // -------------------------------------------------------------------------
  // seek
  // -------------------------------------------------------------------------
  it('seek calls engine.seek with the given seconds', () => {
    playerController.seek(42);
    expect(engineMock.seek).toHaveBeenCalledWith(42);
  });

  // -------------------------------------------------------------------------
  // PR-9: syncAutoDjLeadTime
  // -------------------------------------------------------------------------
  it('syncAutoDjLeadTime pushes max(dj.crossfadeDurationSec, player.crossfadeSeconds) to the engine', () => {
    usePlayerStore.getState().setCrossfadeSeconds(3);
    useDjStore.getState().setCrossfadeDuration(10);
    playerController.syncAutoDjLeadTime();
    expect(engineMock.setTrackEndingLeadTime).toHaveBeenCalledWith(10);

    engineMock.setTrackEndingLeadTime.mockClear();
    // playerStore clamps to [0, 12]; djStore clamps to [5, 20]. So
    // the only way to get manual > dj in the lead time is 12 vs 5.
    usePlayerStore.getState().setCrossfadeSeconds(12);
    useDjStore.getState().setCrossfadeDuration(5);
    playerController.syncAutoDjLeadTime();
    expect(engineMock.setTrackEndingLeadTime).toHaveBeenCalledWith(12);
  });

  it('setCrossfadeSeconds re-syncs the lead time', () => {
    engineMock.setTrackEndingLeadTime.mockClear();
    playerController.setCrossfadeSeconds(8);
    expect(engineMock.setTrackEndingLeadTime).toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // PR-9: onTrackEnding (Auto-DJ wiring)
  // -------------------------------------------------------------------------
  it('onTrackEnding is a no-op when djStore.isAutoDjEnabled is false', async () => {
    useDjStore.getState().setAutoDj(false);
    usePlayerStore.getState().setCurrentTrack('cur');
    engineMock.crossfadeTo.mockClear();
    await playerController.onTrackEnding({
      trackId: 'cur',
      remainingSeconds: 5,
      leadTimeSeconds: 10,
    });
    expect(engineMock.crossfadeTo).not.toHaveBeenCalled();
  });

  it('onTrackEnding is a no-op when there is no current track', async () => {
    useDjStore.getState().setAutoDj(true);
    usePlayerStore.getState().setCurrentTrack(undefined);
    engineMock.crossfadeTo.mockClear();
    await playerController.onTrackEnding({
      trackId: null,
      remainingSeconds: 5,
      leadTimeSeconds: 10,
    });
    expect(engineMock.crossfadeTo).not.toHaveBeenCalled();
  });

  it('onTrackEnding does not schedule a crossfade when no compatible candidate exists', async () => {
    seedTracks(['cur']);
    useLibraryStore.getState();
    useDjStore.getState().setAutoDj(true);
    usePlayerStore.getState().setCurrentTrack('cur');
    // No analysis → nextFromAutoDj returns null
    engineMock.crossfadeTo.mockClear();
    await playerController.onTrackEnding({
      trackId: 'cur',
      remainingSeconds: 5,
      leadTimeSeconds: 10,
    });
    expect(engineMock.crossfadeTo).not.toHaveBeenCalled();
  });

  it('onTrackEnding schedules a crossfade when a compatible candidate exists (no AudioContext)', async () => {
    // Library: 2 tracks, both analysed as 8A / 128 BPM.
    const tracks = seedTracks(['cur', 'next']);
    useLibraryStore.setState({
      tracksById: tracks,
      trackOrder: ['cur', 'next'],
    });
    // Both tracks need analysis so the engine can score.
    useDjStore.getState().recordAnalysis('cur.flac', {
      bpm: 128, key: '8A', camelot: '8A', analyzedAt: 0,
    });
    useDjStore.getState().recordAnalysis('next.flac', {
      bpm: 128, key: '8A', camelot: '8A', analyzedAt: 0,
    });
    useDjStore.getState().setAutoDj(true);
    usePlayerStore.getState().setCurrentTrack('cur');

    // Mock returns null AudioContext — the controller should bail out
    // gracefully (no error throw, no crossfade).
    engineMock.crossfadeTo.mockClear();
    await playerController.onTrackEnding({
      trackId: 'cur',
      remainingSeconds: 5,
      leadTimeSeconds: 10,
    });
    // No AudioContext → no engine call.
    expect(engineMock.crossfadeTo).not.toHaveBeenCalled();
  });

  // -------------------------------------------------------------------------
  // PR-10: cancelCurrentCrossfade
  //
  // The "Skip transition" button in DjSidebarSection calls this method.
  // It must return `false` when no Auto-DJ crossfade is in flight (the
  // cached coordinator is null OR its active handle is null), and `true`
  // when it actually cancelled an in-flight transition.
  //
  // The cached coordinator is built lazily inside `getCrossfadeCoordinator`
  // on the first `onTrackEnding` call, so when no Auto-DJ event has fired
  // yet the method must be a no-op. The test for the "true" path is
  // a no-op here because we don't exercise the full coordinator
  // construction in this file (the integration test in
  // `src/__tests__/integration/dj-section.test.tsx` covers the happy path).
  // -------------------------------------------------------------------------
  it('cancelCurrentCrossfade returns false when no crossfade is in flight', () => {
    // No onTrackEnding has fired yet, so cachedCoordinator is null.
    expect(playerController.cancelCurrentCrossfade()).toBe(false);
  });

  it('cancelCurrentCrossfade is a no-op (does not throw) before any onTrackEnding call', () => {
    // Belt-and-braces: even if the call somehow fails internally, the
    // controller should swallow and return false rather than throwing.
    expect(() => playerController.cancelCurrentCrossfade()).not.toThrow();
    expect(playerController.cancelCurrentCrossfade()).toBe(false);
  });
});
