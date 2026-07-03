import { describe, it, expect, beforeEach, vi } from 'vitest';
import {act} from '@testing-library/react';
import { renderHookWithI18n } from '../../test/I18nTestProvider';
import { useLibraryStore } from '../../stores/libraryStore';
import { usePlayerStore } from '../../stores/playerStore';
import { useQueueStore } from '../../stores/queueStore';
import type { Track } from '../../types/music';
import type { FileRef } from '../../types/music';

// ---------------------------------------------------------------------------
// Mock `audioEngineBindings` so we don't actually instantiate an AudioContext
// (jsdom has no AudioContext) and so we get a deterministic `analyser: null`
// without depending on the lazy-init promise. The hook is the integration
// point — everything it does underneath (engine event wiring, capability
// detection) is owned by the bindings hook and is already covered by its own
// test file.
// ---------------------------------------------------------------------------

vi.mock('../../features/player/audioEngineBindings', () => ({
  useAudioEngine: () => ({ analyser: null }),
}));

// The controller loads the library from the Subsonic server on mount. In these
// unit tests we seed the library store directly, so stub the loader to a no-op
// (otherwise its `clearLibrary()` would wipe the seeded fixtures).
vi.mock('../../services/subsonicLibrary', () => ({
  loadSubsonicLibrary: vi.fn(async () => undefined),
  loadServerAnalysis: vi.fn(async () => 0),
  refreshSubsonicLibrary: vi.fn(async () => undefined),
  fetchLibraryTrackCount: vi.fn(async () => null),
}));

// ---------------------------------------------------------------------------
// Mock the playerController so we can assert which actions the hook calls
// without actually invoking the AudioEngine. The controller is already
// tested independently; here we only verify the wiring point calls into it
// with the right arguments.
// ---------------------------------------------------------------------------

const playerControllerMock = {
  playTrack: vi.fn(async (_id: string) => undefined),
  playPlaylist: vi.fn(async (_id: string) => undefined),
  playQueueEntry: vi.fn(async (_id: string) => undefined),
  togglePlayPause: vi.fn(),
  previous: vi.fn(async () => undefined),
  next: vi.fn(async () => undefined),
  seek: vi.fn(),
  setVolume: vi.fn(),
  setMuted: vi.fn(),
  setPlaybackRate: vi.fn(),
  setRepeatMode: vi.fn(),
  setShuffle: vi.fn(),
  setCrossfadeSeconds: vi.fn(),
};

vi.mock('../../features/player/playerController', () => ({
  playerController: playerControllerMock,
}));

// Mock CapabilityService so reducedMotion stays at a known value (false) and
// the hook's mount effect doesn't depend on a real matchMedia result.
vi.mock('../../services/CapabilityService', () => ({
  CapabilityService: {
    getInstance: () => ({
      detect: () => ({
        flac: true,
        webAudio: true,
        directoryPicker: true,
        webkitDirectoryInput: true,
        reducedMotion: false,
      }),
    }),
  },
}));

// Import AFTER the mocks so the hook sees the mocked dependencies.
const { useAppController } = await import('../useAppController');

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
  for (const fn of Object.values(playerControllerMock)) {
    fn.mockClear();
  }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeFileRef(relativePath: string): FileRef {
  const file = new File(['mock'], relativePath, { type: 'audio/flac' });
  return {
    kind: 'file',
    file,
    relativePath,
    size: file.size,
    lastModified: 0,
  };
}

function makeTrack(id: string, title?: string): Track {
  const resolvedTitle = title ?? `Track ${id}`;
  // The library selector filters on `searchText` (pre-built lowercase). Match
  // the shape the libraryStore would produce after `upsertTrackBatch`.
  return {
    id,
    title: resolvedTitle,
    artists: ['Test Artist'],
    album: 'Test Album',
    durationSeconds: 200,
    searchText: [resolvedTitle, 'Test Artist', 'Test Album'].join(' ').toLowerCase(),
    fileRef: makeFileRef(`${id}.flac`),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useAppController', () => {
  beforeEach(() => {
    resetStores();
  });

  // -------------------------------------------------------------------------
  // Shape: returns all six prop bags plus activeSection
  // -------------------------------------------------------------------------
  it('returns all six prop bags plus the active section', () => {
    const { result } = renderHookWithI18n(() => useAppController());

    expect(result.current.navProps).toBeDefined();
    expect(result.current.libraryProps).toBeDefined();
    expect(result.current.playlistProps).toBeDefined();
    expect(result.current.queueProps).toBeDefined();
    expect(result.current.playerProps).toBeDefined();
    expect(result.current.visualizerProps).toBeDefined();
    expect(result.current.activeSection).toBe('library');

    // Spot-check required sub-fields on each bag.
    expect(typeof result.current.navProps.onNavigate).toBe('function');
    expect(Array.isArray(result.current.libraryProps.tracks)).toBe(true);
    expect(typeof result.current.playlistProps.onCreate).toBe('function');
    expect(typeof result.current.queueProps.onClear).toBe('function');
    expect(typeof result.current.playerProps.onPlayPause).toBe('function');
    expect(result.current.visualizerProps.analyser).toBeNull();
  });

  // -------------------------------------------------------------------------
  // Library props: search + filters + track list plumbing
  // -------------------------------------------------------------------------
  it('libraryProps exposes search query, filters, and a tracks array', () => {
    // Seed two tracks + a search query so the selector returns one of them.
    useLibraryStore.setState({
      tracksById: {
        'track-alpha': makeTrack('track-alpha', 'Alpha'),
        'track-beta': makeTrack('track-beta', 'Beta'),
      },
      trackOrder: ['track-alpha', 'track-beta'],
      searchQuery: 'alpha',
    });

    const { result } = renderHookWithI18n(() => useAppController());
    const library = result.current.libraryProps;

    expect(library.searchQuery).toBe('alpha');
    expect(library.tracks.map((t) => t.id)).toEqual(['track-alpha']);

    // onSearchChange should dispatch to libraryStore.
    act(() => {
      library.onSearchChange('beta');
    });
    expect(useLibraryStore.getState().searchQuery).toBe('beta');
  });

  // -------------------------------------------------------------------------
  // Player props: transport callbacks
  // -------------------------------------------------------------------------
  it('playerProps exposes transport callbacks that route through playerController', () => {
    const { result } = renderHookWithI18n(() => useAppController());
    const player = result.current.playerProps;

    // Each callback is a function.
    expect(typeof player.onPlayPause).toBe('function');
    expect(typeof player.onPrevious).toBe('function');
    expect(typeof player.onNext).toBe('function');
    expect(typeof player.onSeek).toBe('function');
    expect(typeof player.onVolumeChange).toBe('function');
    expect(typeof player.onMuteToggle).toBe('function');
    expect(typeof player.onRepeatChange).toBe('function');
    expect(typeof player.onShuffleToggle).toBe('function');
    expect(typeof player.onCrossfadeChange).toBe('function');
    expect(typeof player.onToggleQueue).toBe('function');

    // Initial state: no track, idle playback state.
    expect(player.track).toBeUndefined();
    expect(player.playbackState).toBe('idle');
    expect(player.compatibilityMessage).toBeUndefined();

    // Fire a transport callback and verify the mocked controller was called.
    act(() => {
      player.onPlayPause();
    });
    expect(playerControllerMock.togglePlayPause).toHaveBeenCalledTimes(1);

    act(() => {
      player.onNext();
    });
    expect(playerControllerMock.next).toHaveBeenCalledTimes(1);

    act(() => {
      player.onSeek(42);
    });
    expect(playerControllerMock.seek).toHaveBeenCalledWith(42);

    act(() => {
      player.onVolumeChange(0.5);
    });
    expect(playerControllerMock.setVolume).toHaveBeenCalledWith(0.5);

    act(() => {
      player.onRepeatChange('all');
    });
    expect(playerControllerMock.setRepeatMode).toHaveBeenCalledWith('all');

    act(() => {
      player.onCrossfadeChange(6);
    });
    expect(playerControllerMock.setCrossfadeSeconds).toHaveBeenCalledWith(6);
  });

  it('playerProps.compatibilityMessage is set when flac is unsupported', () => {
    usePlayerStore.setState({
      compatibility: { ...usePlayerStore.getState().compatibility, flac: 'unsupported' },
    });

    const { result } = renderHookWithI18n(() => useAppController());
    expect(result.current.playerProps.compatibilityMessage).toBe(
      'FLAC playback not supported in this browser',
    );
  });

  it('playerProps.track resolves from the library store via currentTrackId', () => {
    const track = makeTrack('track-current', 'Currently Playing');
    useLibraryStore.setState({
      tracksById: { [track.id]: track },
      trackOrder: [track.id],
    });
    usePlayerStore.setState({ currentTrackId: track.id });

    const { result } = renderHookWithI18n(() => useAppController());
    expect(result.current.playerProps.track?.id).toBe('track-current');
    expect(result.current.playerProps.track?.title).toBe('Currently Playing');
  });

  // -------------------------------------------------------------------------
  // Navigation callbacks update active section
  // -------------------------------------------------------------------------
  it('navProps.onNavigate updates the active section', () => {
    const { result } = renderHookWithI18n(() => useAppController());
    expect(result.current.activeSection).toBe('library');

    act(() => {
      result.current.navProps.onNavigate('albums');
    });
    expect(result.current.activeSection).toBe('albums');

    act(() => {
      result.current.navProps.onNavigate('playlists');
    });
    expect(result.current.activeSection).toBe('playlists');
  });

  it('navProps.onSelectPlaylist selects the playlist AND switches to the playlists section', () => {
    useLibraryStore.setState({
      playlistsById: {
        'pl-1': {
          id: 'pl-1',
          name: 'My Mix',
          trackIds: [],
          createdAt: 0,
          updatedAt: 0,
        },
      },
      playlistOrder: ['pl-1'],
    });

    const { result } = renderHookWithI18n(() => useAppController());

    act(() => {
      result.current.navProps.onSelectPlaylist('pl-1');
    });

    expect(useLibraryStore.getState().selectedPlaylistId).toBe('pl-1');
    expect(result.current.activeSection).toBe('playlists');
  });

  it('navProps.onCreatePlaylist adds a new playlist to the library store', () => {
    const { result } = renderHookWithI18n(() => useAppController());

    act(() => {
      result.current.navProps.onCreatePlaylist();
    });

    const state = useLibraryStore.getState();
    expect(state.playlistOrder).toHaveLength(1);
    const newId = state.playlistOrder[0]!;
    expect(state.playlistsById[newId]?.name).toBe('New Playlist');
  });

  // -------------------------------------------------------------------------
  // Library callbacks: play track + drill-down
  // -------------------------------------------------------------------------
  it('libraryProps.onPlayTrack calls playerController.playTrack', () => {
    useLibraryStore.setState({
      tracksById: { 'track-x': makeTrack('track-x') },
      trackOrder: ['track-x'],
    });

    const { result } = renderHookWithI18n(() => useAppController());

    act(() => {
      result.current.libraryProps.onPlayTrack('track-x');
    });

    expect(playerControllerMock.playTrack).toHaveBeenCalledWith('track-x');
  });

  it('libraryProps.onSelectArtist routes the active section to "tracks"', () => {
    const { result } = renderHookWithI18n(() => useAppController());
    expect(result.current.activeSection).toBe('library');

    act(() => {
      result.current.libraryProps.onSelectArtist('artist-1');
    });
    expect(result.current.activeSection).toBe('tracks');
  });

  it('libraryProps.onSelectAlbum routes the active section to "tracks"', () => {
    const { result } = renderHookWithI18n(() => useAppController());

    act(() => {
      result.current.libraryProps.onSelectAlbum('album-1');
    });
    expect(result.current.activeSection).toBe('tracks');
  });

  // -------------------------------------------------------------------------
  // Playlist props: CRUD callbacks
  // -------------------------------------------------------------------------
  it('playlistProps callbacks dispatch to the library store', () => {
    useLibraryStore.setState({
      playlistsById: {
        'pl-1': {
          id: 'pl-1',
          name: 'Original',
          trackIds: [],
          createdAt: 0,
          updatedAt: 0,
        },
      },
      playlistOrder: ['pl-1'],
    });

    const { result } = renderHookWithI18n(() => useAppController());
    const playlist = result.current.playlistProps;

    act(() => {
      playlist.onCreate('Brand New');
    });
    const after = useLibraryStore.getState();
    expect(after.playlistOrder).toContain('pl-1');
    expect(after.playlistOrder.length).toBe(2);
    const newId = after.playlistOrder.find((id) => id !== 'pl-1')!;
    expect(after.playlistsById[newId]?.name).toBe('Brand New');

    act(() => {
      playlist.onRename('pl-1', 'Renamed');
    });
    expect(useLibraryStore.getState().playlistsById['pl-1']?.name).toBe('Renamed');

    act(() => {
      playlist.onAddTracks('pl-1', ['track-a', 'track-b']);
    });
    expect(useLibraryStore.getState().playlistsById['pl-1']?.trackIds).toEqual([
      'track-a',
      'track-b',
    ]);

    act(() => {
      playlist.onRemoveTrack('pl-1', 'track-a');
    });
    expect(useLibraryStore.getState().playlistsById['pl-1']?.trackIds).toEqual(['track-b']);

    act(() => {
      playlist.onPlayPlaylist('pl-1');
    });
    expect(playerControllerMock.playPlaylist).toHaveBeenCalledWith('pl-1');

    act(() => {
      playlist.onDelete('pl-1');
    });
    expect(useLibraryStore.getState().playlistsById['pl-1']).toBeUndefined();
  });

  // -------------------------------------------------------------------------
  // Queue props: store-mutation + controller routing
  // -------------------------------------------------------------------------
  it('queueProps.onPlayItem calls playerController.playQueueEntry', () => {
    const { result } = renderHookWithI18n(() => useAppController());

    act(() => {
      result.current.queueProps.onPlayItem('entry-1');
    });

    expect(playerControllerMock.playQueueEntry).toHaveBeenCalledWith('entry-1');
  });

  it('queueProps.onRemoveItem / onReorder / onClear route to the queue store', () => {
    useQueueStore.setState({
      entries: [
        {
          id: 'entry-1',
          trackId: 'track-1',
          source: 'library',
          enqueuedAt: 0,
        },
        {
          id: 'entry-2',
          trackId: 'track-2',
          source: 'library',
          enqueuedAt: 1,
        },
      ],
      cursor: 0,
    });

    const { result } = renderHookWithI18n(() => useAppController());

    act(() => {
      result.current.queueProps.onReorder(0, 1);
    });
    expect(useQueueStore.getState().entries.map((e) => e.id)).toEqual(['entry-2', 'entry-1']);

    act(() => {
      result.current.queueProps.onRemoveItem('entry-2');
    });
    expect(useQueueStore.getState().entries.map((e) => e.id)).toEqual(['entry-1']);

    act(() => {
      result.current.queueProps.onClear();
    });
    expect(useQueueStore.getState().entries).toEqual([]);
    expect(useQueueStore.getState().cursor).toBe(-1);
  });

  it('queueProps.onClose hides the queue', () => {
    // PR-13: queue is open by default so the user sees the 3-pane layout
    // on first launch. onClose should still hide it.
    const { result } = renderHookWithI18n(() => useAppController());
    expect(result.current.queueProps.visible).toBe(true);

    act(() => {
      result.current.queueProps.onClose();
    });
    expect(result.current.queueProps.visible).toBe(false);
  });

  // -------------------------------------------------------------------------
  // Queue visibility: toggle + plumbing
  // -------------------------------------------------------------------------
  it('playerProps.onToggleQueue flips the queue visibility', () => {
    // PR-13: queue starts open; first toggle closes it, second reopens.
    const { result } = renderHookWithI18n(() => useAppController());
    expect(result.current.queueProps.visible).toBe(true);

    act(() => {
      result.current.playerProps.onToggleQueue();
    });
    expect(result.current.queueProps.visible).toBe(false);

    act(() => {
      result.current.playerProps.onToggleQueue();
    });
    expect(result.current.queueProps.visible).toBe(true);
  });

  // -------------------------------------------------------------------------
  // Shuffle + repeat: store-backed props + controller wiring
  // -------------------------------------------------------------------------
  it('playerProps reflects shuffleEnabled + repeatMode from stores', () => {
    useQueueStore.setState({ shuffleEnabled: true });
    usePlayerStore.setState({ repeatMode: 'all' });

    const { result } = renderHookWithI18n(() => useAppController());
    expect(result.current.playerProps.shuffleEnabled).toBe(true);
    expect(result.current.playerProps.repeatMode).toBe('all');

    act(() => {
      result.current.playerProps.onShuffleToggle();
    });
    expect(playerControllerMock.setShuffle).toHaveBeenCalledWith(false);
  });

  // -------------------------------------------------------------------------
  // VisualizerProps.analyser comes from the mocked useAudioEngine
  // -------------------------------------------------------------------------
  it('visualizerProps.analyser mirrors the value returned by useAudioEngine', () => {
    const { result } = renderHookWithI18n(() => useAppController());
    expect(result.current.visualizerProps.analyser).toBeNull();
    expect(result.current.visualizerProps.playbackState).toBe('idle');
    expect(result.current.visualizerProps.reducedMotion).toBe(false);
  });
});