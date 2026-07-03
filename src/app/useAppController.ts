import { useCallback, useEffect, useMemo, useState } from 'react';
import { useT } from '../i18n/I18nProvider';
import { useLibraryStore } from '../stores/libraryStore';
import { usePlayerStore } from '../stores/playerStore';
import { useQueueStore } from '../stores/queueStore';
import { useDjStore } from '../stores/djStore';
import { playerController } from '../features/player/playerController';
import { useAudioEngine } from '../features/player/audioEngineBindings';
import { usePlayerHotkeys } from '../features/player/usePlayerHotkeys';
import {
  selectAlbumSummaries,
  selectArtistSummaries,
  selectFilteredTracks,
  selectPlaylistSummaries,
} from '../features/library/librarySelectors';
import { selectPlaylistDetail } from '../features/playlists/playlistSelectors';
import { selectHistoryViewModels, selectQueueViewModels } from '../features/queue/queueSelectors';
import { useInterfaceZoom } from '../utils/useInterfaceZoom';
import { useTheme, type Theme } from '../utils/useTheme';
import { CapabilityService } from '../services/CapabilityService';
import {
  loadSubsonicLibrary,
  loadServerAnalysis,
  refreshSubsonicLibrary,
  fetchLibraryTrackCount,
} from '../services/subsonicLibrary';
import { consumeResumeState } from '../features/update/sessionResume';
import type {
  AppSection,
  RepeatMode,
  ScanState,
  ScanProgress,
  PlaylistSummary,
  ArtistSummary,
  AlbumSummary,
  TrackViewModel,
  PlaylistDetail,
  QueueItemViewModel,
  PlaybackState,
} from '../types/ui';
import type { Track } from '../types/music';

// ---------------------------------------------------------------------------
// useAppController
// ---------------------------------------------------------------------------
// Single wiring point between stores / selectors and component props. Mount
// once at the top of the tree (App.tsx) — every child reads its props from
// the bags this hook returns. Components never touch stores or the AudioEngine
// directly; every action flows back through the callbacks built here.
//
// Responsibilities:
// 1. Subscribe to the three Zustand stores (library / player / queue) so the
//    component re-renders on any state change. Selectors still read via
//    getState() inside their own bodies — subscription is the controller's
//    job, not the selectors'.
// 2. Wire the AudioEngine via `useAudioEngine()` so the imperative engine
//    surfaces its events into the reactive playerStore on mount.
// 3. Detect `prefers-reduced-motion` once on mount and re-evaluate on every
//    media-query change so the visualizer can react to a settings change.
// 4. Build and return the six prop bags consumed by the top-level surfaces
//    (NavigationSidebar, LibraryWorkspace, PlaylistWorkspace, QueuePanel,
//    NowPlayingBar, VisualizerPanel) plus the active section id.
//
// FileScanner integration (onSelectSource / onRescan) and the Add-to-Queue
// library actions are placeholders in this PR — those flows are owned by PR-3a
// (FileScanner) and will land alongside the scan wiring. The library surface
// already handles empty / idle / scanning / error states via SourcePicker +
// StatusPanel, so the placeholders don't break rendering.
//
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Local prop-bag types — we type them ourselves rather than importing from
// the surface components so the bag types can stay precise (including the
// `T | undefined` shape that `exactOptionalPropertyTypes` allows when callers
// conditionally include a field via spread).
// ---------------------------------------------------------------------------

export interface UseAppControllerResult {
  /** Bag of props for the `NavigationSidebar` surface. */
  navProps: {
    activeSection: AppSection;
    playlists: PlaylistSummary[];
    onNavigate: (section: AppSection) => void;
    onSelectPlaylist: (playlistId: string) => void;
    onCreatePlaylist: () => void;
    theme: Theme;
    onToggleTheme: () => void;
    /** Seconds per full rotation for the BPM-synced logo spin, or undefined
     *  when not playing / no BPM (logo stays still). */
    logoSpinSeconds: number | undefined;
  };
  /** Bag of props for the `LibraryWorkspace` surface. */
  libraryProps: {
    activeSection: AppSection;
    scanStatus: ScanState;
    scanProgress: ScanProgress;
    artists: ArtistSummary[];
    albums: AlbumSummary[];
    tracks: Track[];
    searchQuery: string;
    selectedTrackId: string | undefined;
    error: string | undefined;
    /** Drill-down heading (artist/album name), or '' at the top level. */
    heading: string;
    onSearchChange: (query: string) => void;
    onPlayTrack: (trackId: string) => void;
    onPlayAllShuffled: () => void;
    onRescan: () => void;
    onSelectArtist: (artistId: string) => void;
    onSelectAlbum: (albumId: string) => void;
  };
  /** Bag of props for the `PlaylistWorkspace` surface. */
  playlistProps: {
    selectedPlaylist: PlaylistDetail | undefined;
    playlists: PlaylistSummary[];
    onCreate: (name: string) => void;
    onRename: (playlistId: string, name: string) => void;
    onDelete: (playlistId: string) => void;
    onAddTracks: (playlistId: string, trackIds: string[]) => void;
    onRemoveTrack: (playlistId: string, trackId: string) => void;
    onReorder: (playlistId: string, fromIndex: number, toIndex: number) => void;
    onPlayPlaylist: (playlistId: string) => void;
  };
  /** Bag of props for the `QueuePanel` surface. */
  queueProps: {
    visible: boolean;
    items: QueueItemViewModel[];
    history: QueueItemViewModel[];
    cursor: number;
    shuffleEnabled: boolean;
    repeatMode: RepeatMode;
    onClose: () => void;
    onPlayItem: (queueEntryId: string) => void;
    onRemoveItem: (queueEntryId: string) => void;
    onReorder: (fromIndex: number, toIndex: number) => void;
    onClear: () => void;
  };
  /** Bag of props for the `NowPlayingBar` surface. */
  playerProps: {
    track: Track | undefined;
    playbackState: PlaybackState;
    positionSeconds: number;
    durationSeconds: number;
    volume: number;
    muted: boolean;
    repeatMode: RepeatMode;
    shuffleEnabled: boolean;
    crossfadeSeconds: number;
    compatibilityMessage: string | undefined;
    onPlayPause: () => void;
    onPrevious: () => void;
    onNext: () => void;
    onSeek: (seconds: number) => void;
    onVolumeChange: (volume: number) => void;
    onMuteToggle: () => void;
    onRepeatChange: (mode: RepeatMode) => void;
    onShuffleToggle: () => void;
    onCrossfadeChange: (seconds: number) => void;
    onToggleQueue: () => void;
  };
  /** Bag of props for the `VisualizerPanel` surface. */
  visualizerProps: {
    analyser: AnalyserNode | null;
    playbackState: PlaybackState;
    reducedMotion: boolean;
  };
  /** Currently active top-level section — passed to MainWorkspace. */
  activeSection: AppSection;
}

// ---------------------------------------------------------------------------
// Helpers — scan pipeline wiring (replaces the previous `placeholderNoop`).
//
// `scanLibrary(source)` drives the FileScanner → MetadataService → ArtworkService
// → libraryStore pipeline:
//   1. setScanState('scanning') so the UI shows a progress indicator
//   2. iterate the FileScanner async generator, updating `discovered` as files
//      are yielded
//   3. for each FileRef, parse metadata (parse errors surface via
//      `setScanState('scanning', undefined, error)` and the loop continues)
//   4. create an ArtworkRef for the parsed pictures
//   5. push the normalized Track into the accumulator and publish `parsed`
//   6. upsertTrackBatch writes the tracks into the store indexes; final
//      setScanState lands on 'complete' or 'empty' depending on yield count.
//
// `onSelectSource` opens the folder picker and starts the pipeline.
// `onRescan` reruns the pipeline against the currently-bound source.
// ---------------------------------------------------------------------------

/**
 * Build a string message for the `NowPlayingBar`'s compatibility slot when
 * the browser cannot decode FLAC. Returns `undefined` for every other
 * compatibility state so the bar renders the normal transport controls.
 *
 * The copy comes from the active translations table so the message flips with
 * the locale. The exact English wording is preserved verbatim so existing
 * tests that assert the literal phrase keep working.
 */
function buildCompatibilityMessage(
  flac: 'unknown' | 'supported' | 'unsupported',
  t: ReturnType<typeof useT>,
): string | undefined {
  if (flac === 'unsupported') {
    return t.player.compatibilityFlac;
  }
  return undefined;
}

/**
 * Top-level controller hook. Mount once in `App.tsx`; the returned bags are
 * spread into the corresponding components.
 *
 * Optional fields (`sourceLabel`, `selectedTrackId`, `error`, `selectedPlaylist`,
 * `track`, `compatibilityMessage`) are typed as `T | undefined` here so the
 * consumer (`App.tsx`) can use the conditional-spread pattern
 * `{...(value !== undefined ? { value } : {})}` to satisfy the surface
 * components' `exactOptionalPropertyTypes: true` signatures.
 */
export function useAppController(): UseAppControllerResult {
  // -- Translations table (read once per render; consumers receive strings
  //    via prop bags so the children stay pure and don't need direct i18n
  //    access when their copy is built in the controller).
  const t = useT();

  // -- UI-only state (section + queue visibility) ----------------------------
  const [activeSection, setActiveSection] = useState<AppSection>('library');
  // Queue is open by default so the user can see the 3-pane layout (library
  // + queue + player) on first launch. The user can close it via the toggle
  // in the player bar.
  const [queueVisible, setQueueVisible] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  // First-launch tip dismissal — persisted in localStorage so the banner
  // doesn't come back on every refresh. Falls back to "show" when storage
  // isn't accessible (private mode, blocked cookies, etc.).
  const [queueTipDismissed, setQueueTipDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('musica.queueTipDismissed') === 'true';
    } catch {
      return false;
    }
  });

  // -- Audio engine wiring (mounts once, guarded against StrictMode double-mount)
  const { analyser } = useAudioEngine();

  // -- Interface zoom: Ctrl/Cmd + wheel and Ctrl/Cmd + [+ / - / 0] shortcuts.
  useInterfaceZoom();

  // -- Global playback hotkeys (Space = play/pause).
  usePlayerHotkeys();

  // -- Light/dark theme toggle (animated via the View Transitions API).
  const { theme, toggleTheme } = useTheme();

  // -- Subscribe to the three stores. Reading the whole store snapshots means
  // this hook re-renders on any change to any of them; that's fine because
  // useAppController is the single mount point and the child surfaces are
  // all driven off stable prop bags.
  const libraryState = useLibraryStore();
  const playerState = usePlayerStore();
  const queueState = useQueueStore();

  // -- Reduced motion detection (mount + matchMedia change subscription) ------
  useEffect(() => {
    const caps = CapabilityService.getInstance().detect();
    setReducedMotion(caps.reducedMotion);

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (event: MediaQueryListEvent): void => {
      setReducedMotion(event.matches);
    };
    mq.addEventListener('change', handler);
    return () => {
      mq.removeEventListener('change', handler);
    };
  }, []);

  // -- Global volume shortcuts (F2 = down, F3 = up) --------------------------
  // F2 lowers and F3 raises the player volume in 5% steps. We read the live
  // volume from the store at keypress time (not from a closed-over value) so
  // the effect can mount once. preventDefault is important: WebKit binds F3 to
  // "find next", which we don't want firing under the player. Typing into a
  // text field is left untouched.
  useEffect(() => {
    const STEP = 0.05;
    const handler = (event: KeyboardEvent): void => {
      if (event.key !== 'F2' && event.key !== 'F3') return;
      const el = event.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || el?.isContentEditable === true) {
        return;
      }
      event.preventDefault();
      const current = usePlayerStore.getState().volume;
      const delta = event.key === 'F3' ? STEP : -STEP;
      playerController.setVolume(Math.max(0, Math.min(1, current + delta)));
    };
    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
    };
  }, []);

  // -- Library data via selectors --------------------------------------------
  // selectFilteredTracks / selectArtistSummaries / selectAlbumSummaries /
  // selectPlaylistSummaries all memoize on input identity, so repeated calls
  // inside this hook body are cheap when nothing changed.
  const tracks = useMemo(() => selectFilteredTracks(), [
    libraryState.tracksById,
    libraryState.trackOrder,
    libraryState.searchQuery,
    libraryState.filters,
  ]);
  const artists = useMemo(
    () => selectArtistSummaries(),
    [libraryState.artistsById, libraryState.artistOrder, libraryState.tracksById],
  );
  const albums = useMemo(
    () => selectAlbumSummaries(),
    [libraryState.albumsById, libraryState.albumOrder, libraryState.tracksById],
  );
  const playlistSummaries = useMemo(
    () => selectPlaylistSummaries(),
    [libraryState.playlistsById, libraryState.playlistOrder],
  );
  const selectedPlaylist = useMemo(
    () =>
      libraryState.selectedPlaylistId !== undefined
        ? selectPlaylistDetail(libraryState.selectedPlaylistId)
        : undefined,
    [
      libraryState.selectedPlaylistId,
      libraryState.playlistsById,
      libraryState.tracksById,
    ],
  );

  // -- Queue view models -----------------------------------------------------
  const queueItems = useMemo(
    () => selectQueueViewModels(),
    [queueState.entries, libraryState.tracksById],
  );
  const queueHistory = useMemo(
    () => selectHistoryViewModels(),
    [queueState.history, libraryState.tracksById],
  );

  // -- Callbacks (stable references via useCallback) -------------------------
  const onNavigate = useCallback((section: AppSection): void => {
    // Leaving a drill-down: clear any artist/album filter so the top-level
    // sections (Library / Artists / Albums) show the whole library again.
    useLibraryStore.getState().setFilters({});
    setActiveSection(section);
  }, []);

  const onSelectPlaylist = useCallback((playlistId: string): void => {
    useLibraryStore.getState().selectPlaylist(playlistId);
    // Selecting a playlist from the sidebar should land the user on the
    // playlists surface so the right-side editor opens immediately.
    setActiveSection('playlists');
  }, []);

  const onCreatePlaylist = useCallback((): void => {
    useLibraryStore.getState().createPlaylist('New Playlist');
  }, []);

  const onPlayTrack = useCallback((trackId: string): void => {
    void playerController.playTrack(trackId);
  }, []);

  // "Play everything shuffled" — the primary listening flow: seed the queue
  // with every track currently shown, turn shuffle on, and start playing.
  const onPlayAllShuffled = useCallback((): void => {
    void playerController.playAllShuffled(tracks.map((tk) => tk.id));
  }, [tracks]);

  const onPlayPlaylist = useCallback((playlistId: string): void => {
    void playerController.playPlaylist(playlistId);
  }, []);

  const onToggleQueue = useCallback((): void => {
    setQueueVisible((prev) => !prev);
  }, []);

  const onCloseQueue = useCallback((): void => {
    setQueueVisible(false);
  }, []);

  const onDismissQueueTip = useCallback((): void => {
    setQueueTipDismissed(true);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem('musica.queueTipDismissed', 'true');
      } catch {
        // Storage unavailable — silent fail, the tip stays visible for this
        // session but won't be persisted across refreshes.
      }
    }
  }, []);

  // -- Library load (server) -------------------------------------------------
  // The app is a client of the Subsonic server — the library is fetched on
  // mount from the server, not scanned from a local folder. `onRescan` reloads
  // it (used by the error-state retry and any manual refresh).
  const onRescan = useCallback(async (): Promise<void> => {
    await loadSubsonicLibrary();
  }, []);

  // Load the server library once on mount, then pull the server's BPM/key
  // analysis and keep polling (every 15 s) until every track has a result —
  // the server analyses in the background, so results trickle in over time.
  useEffect(() => {
    let stop = false;
    void (async () => {
      await loadSubsonicLibrary();
      if (stop) return;

      // Seamless update: if we just reloaded to apply an update, cue the track
      // + position that was playing before the reload. Browsers block
      // programmatic autoplay after a load (no user gesture), so we load + seek
      // the deck and leave it PAUSED-and-ready; the next play click resumes it
      // exactly where it left off (that click is the required gesture).
      const resume = consumeResumeState();
      if (resume && useLibraryStore.getState().tracksById[resume.trackId]) {
        await playerController.playTrack(resume.trackId);
        if (resume.position > 1) playerController.seek(resume.position);
        // Autoplay was (almost certainly) blocked → the deck is loaded but not
        // playing. Normalise the state to 'paused' so the play button works
        // (togglePlayPause is a no-op from the 'error'/'idle' states).
        if (usePlayerStore.getState().playbackState !== 'playing') {
          usePlayerStore.getState().setPlaybackState('paused');
        }
      }

      const total = useLibraryStore.getState().trackOrder.length;
      let analyzed = await loadServerAnalysis();
      while (!stop && total > 0 && analyzed < total) {
        await new Promise((resolve) => setTimeout(resolve, 15000));
        if (stop) break;
        analyzed = await loadServerAnalysis();
      }
    })();
    return () => {
      stop = true;
    };
  }, []);

  // Auto-ingest: poll the server's library track count; when it changes (new
  // music uploaded to the server), refresh the library in place and pull the
  // analysis for the new tracks — no manual scan.
  useEffect(() => {
    let stop = false;
    const iv = window.setInterval(() => {
      void (async () => {
        const count = await fetchLibraryTrackCount();
        if (stop || count === null) return;
        if (count !== useLibraryStore.getState().trackOrder.length) {
          await refreshSubsonicLibrary();
          if (!stop) await loadServerAnalysis();
        }
      })();
    }, 20000);
    return () => {
      stop = true;
      window.clearInterval(iv);
    };
  }, []);

  // -- Current track (resolved view model for the NowPlayingBar) -------------
  const currentTrack = useMemo<Track | undefined>(() => {
    if (playerState.currentTrackId === undefined) return undefined;
    return libraryState.tracksById[playerState.currentTrackId];
  }, [playerState.currentTrackId, libraryState.tracksById]);

  // -- Build the prop bags ---------------------------------------------------
  // Each bag is built fresh per render. React.useMemo above keeps the heavy
  // derived lists (tracks / artists / albums / playlists / queue) stable
  // across renders so the inner bag objects don't churn on every keystroke.
  const navProps = useMemo(
    () => ({
      activeSection,
      playlists: playlistSummaries,
      onNavigate,
      onSelectPlaylist,
      onCreatePlaylist,
      theme,
      onToggleTheme: toggleTheme,
      // Metronome-style logo tick synced to the current track's BPM — the logo
      // rocks left↔right one tick per beat (duration = one beat), only while
      // playing. `alternate` in the CSS swings it back the other way.
      logoSpinSeconds: (() => {
        if (playerState.playbackState !== 'playing' || playerState.currentTrackId === undefined) {
          return undefined;
        }
        const bpm = useDjStore.getState().analysisByPath[playerState.currentTrackId]?.bpm;
        return bpm && bpm > 0 ? 60 / bpm : undefined;
      })(),
    }),
    [
      activeSection,
      playlistSummaries,
      onNavigate,
      onSelectPlaylist,
      onCreatePlaylist,
      theme,
      toggleTheme,
      playerState.playbackState,
      playerState.currentTrackId,
    ],
  );

  const libraryProps = useMemo(
    () => ({
      activeSection,
      scanStatus: libraryState.scan.state,
      scanProgress: libraryState.scan.progress,
      artists,
      albums,
      tracks,
      searchQuery: libraryState.searchQuery,
      selectedTrackId: playerState.currentTrackId,
      error: libraryState.scan.error,
      // When drilled into an artist/album, surface its name as the heading.
      heading: libraryState.filters.artist ?? libraryState.filters.album ?? '',
      onSearchChange: (query: string): void => {
        useLibraryStore.getState().setSearchQuery(query);
      },
      onPlayTrack,
      onPlayAllShuffled,
      onRescan,
      onSelectArtist: (artistId: string): void => {
        // Drill-down: filter the track list to this artist, then show it.
        const artist = useLibraryStore.getState().artistsById[artistId];
        useLibraryStore.getState().setFilters(artist ? { artist: artist.name } : {});
        setActiveSection('tracks');
      },
      onSelectAlbum: (albumId: string): void => {
        // Drill-down: filter the track list to this album, then show it.
        const album = useLibraryStore.getState().albumsById[albumId];
        useLibraryStore.getState().setFilters(album ? { album: album.title } : {});
        setActiveSection('tracks');
      },
    }),
    [
      activeSection,
      libraryState.scan,
      libraryState.searchQuery,
      libraryState.filters,
      artists,
      albums,
      tracks,
      playerState.currentTrackId,
      onPlayTrack,
      onPlayAllShuffled,
      onRescan,
    ],
  );

  const playlistProps = useMemo(
    () => ({
      selectedPlaylist,
      playlists: playlistSummaries,
      onCreate: (name: string): void => {
        useLibraryStore.getState().createPlaylist(name);
      },
      onRename: (playlistId: string, name: string): void => {
        useLibraryStore.getState().renamePlaylist(playlistId, name);
      },
      onDelete: (playlistId: string): void => {
        useLibraryStore.getState().deletePlaylist(playlistId);
      },
      onAddTracks: (playlistId: string, trackIds: string[]): void => {
        useLibraryStore.getState().addTracksToPlaylist(playlistId, trackIds);
      },
      onRemoveTrack: (playlistId: string, trackId: string): void => {
        useLibraryStore.getState().removeTrackFromPlaylist(playlistId, trackId);
      },
      onReorder: (playlistId: string, fromIndex: number, toIndex: number): void => {
        useLibraryStore.getState().reorderPlaylistTrack(playlistId, fromIndex, toIndex);
      },
      onPlayPlaylist,
    }),
    [selectedPlaylist, playlistSummaries, onPlayPlaylist],
  );

  const queueProps = useMemo(
    () => ({
      visible: queueVisible,
      items: queueItems,
      history: queueHistory,
      cursor: queueState.cursor,
      shuffleEnabled: queueState.shuffleEnabled,
      repeatMode: playerState.repeatMode,
      showTip: !queueTipDismissed && queueItems.length === 0 && queueHistory.length === 0,
      tipTitle: t.queue.tipTitle,
      tipBody: t.queue.tipBody,
      onDismissTip: onDismissQueueTip,
      onClose: onCloseQueue,
      onPlayItem: (entryId: string): void => {
        void playerController.playQueueEntry(entryId);
      },
      onRemoveItem: (entryId: string): void => {
        useQueueStore.getState().remove(entryId);
      },
      onReorder: (fromIndex: number, toIndex: number): void => {
        useQueueStore.getState().reorder(fromIndex, toIndex);
      },
      onClear: (): void => {
        useQueueStore.getState().clear();
      },
    }),
    [
      queueVisible,
      queueItems,
      queueHistory,
      queueState.cursor,
      queueState.shuffleEnabled,
      playerState.repeatMode,
      queueTipDismissed,
      t.queue.tipTitle,
      t.queue.tipBody,
      onDismissQueueTip,
      onCloseQueue,
    ],
  );

  const playerProps = useMemo(
    () => ({
      track: currentTrack,
      playbackState: playerState.playbackState,
      positionSeconds: playerState.positionSeconds,
      durationSeconds: playerState.durationSeconds,
      volume: playerState.volume,
      muted: playerState.muted,
      repeatMode: playerState.repeatMode,
      shuffleEnabled: queueState.shuffleEnabled,
      crossfadeSeconds: playerState.crossfadeSeconds,
      compatibilityMessage: buildCompatibilityMessage(playerState.compatibility.flac, t),
      onPlayPause: (): void => {
        playerController.togglePlayPause();
      },
      onPrevious: (): void => {
        void playerController.previous();
      },
      onNext: (): void => {
        void playerController.next();
      },
      onSeek: (seconds: number): void => {
        playerController.seek(seconds);
      },
      onVolumeChange: (volume: number): void => {
        playerController.setVolume(volume);
      },
      onMuteToggle: (): void => {
        playerController.setMuted(!playerState.muted);
      },
      onRepeatChange: (mode: RepeatMode): void => {
        playerController.setRepeatMode(mode);
      },
      onShuffleToggle: (): void => {
        playerController.setShuffle(!queueState.shuffleEnabled);
      },
      onCrossfadeChange: (seconds: number): void => {
        playerController.setCrossfadeSeconds(seconds);
      },
      onToggleQueue,
    }),
    [
      currentTrack,
      playerState.playbackState,
      playerState.positionSeconds,
      playerState.durationSeconds,
      playerState.volume,
      playerState.muted,
      playerState.repeatMode,
      playerState.crossfadeSeconds,
      playerState.playbackRate,
      playerState.compatibility.flac,
      queueState.shuffleEnabled,
      onToggleQueue,
    ],
  );

  const visualizerProps = useMemo(
    () => ({
      analyser,
      playbackState: playerState.playbackState,
      reducedMotion,
    }),
    [analyser, playerState.playbackState, reducedMotion],
  );

  return {
    navProps,
    libraryProps,
    playlistProps,
    queueProps,
    playerProps,
    visualizerProps,
    activeSection,
  };
}