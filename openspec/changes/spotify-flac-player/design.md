# Design: spotify-flac-player

## Design Inputs
- Proposal: `openspec/changes/spotify-flac-player/proposal.md`
- Specification: `openspec/changes/spotify-flac-player/spec.md`
- Change context: `openspec/changes/spotify-flac-player/change-context.md`
- LOON references: `app.css`, `CrtOverlay.svelte`, `CrtFlicker.svelte`, `Card.svelte`, `Btn.svelte`, `CoreBar.svelte`, `Cava.svelte`

## Skill Resolution
- `skill_resolution`: `fallback-registry`
- Reason: no parent-injected skill paths were provided; the project registry/context indicates no registered project skills, so this design uses the supplied OpenSpec artifacts and LOON reference files only.

## Scope Guardrails
- Client-only React + Vite + TypeScript application.
- Local FLAC files only; no streaming, backend, remote catalog, authentication, IndexedDB persistence, virtualized mega-library work, or non-CAVA visualizer modes.
- Playlists and source selection are session-scoped.
- Browser capability failures must produce explicit UI states instead of silent failures.

## Key Architecture Decisions
1. **Thin composition root**: `src/App.tsx` only selects store data and assembles layout components. Scan, metadata, queue, playlist, and playback logic live in stores, services, selectors, and feature controllers.
2. **Normalized library model**: FLAC metadata is parsed once during scan and stored by stable ids (`tracksById`, `albumsById`, `artistsById`). Views use selectors and never reparse files.
3. **Three Zustand stores**: `libraryStore`, `playerStore`, and `queueStore` match the spec ownership boundaries. Cross-store flows are coordinated by feature controller functions rather than by duplicating state in components.
4. **Two-deck audio engine**: crossfade uses two managed `HTMLAudioElement`s connected to the Web Audio graph through deck gain nodes.
5. **Analyser is non-critical**: visualizer uses `AnalyserNode` data when available and falls back to idle bars; playback failures and visualizer failures are separate states.
6. **Artwork is bounded**: embedded pictures are converted to thumbnail object URLs and revoked on library clear/rescan to avoid long-lived full-size artwork payloads.
7. **LOON CRT is reusable CSS + components**: tokenized CSS custom properties, overlay components, and motion-safe keyframes adapt the provided Svelte references to React/CSS Modules.

---

## 1. Project Structure

Complete file tree for the first implementation slice:

```text
musica/
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.node.json
├── vite.config.ts
├── TRACKING.md
├── openspec/
│   └── changes/
│       └── spotify-flac-player/
│           ├── change-context.md
│           ├── proposal.md
│           ├── spec.md
│           └── design.md
└── src/
    ├── App.tsx
    ├── main.tsx
    ├── vite-env.d.ts
    ├── app/
    │   ├── AppShell.tsx
    │   ├── AppShell.module.css
    │   ├── MainWorkspace.tsx
    │   └── useAppController.ts
    ├── components/
    │   ├── common/
    │   │   ├── ArtworkImage.tsx
    │   │   ├── Button.tsx
    │   │   ├── Card.tsx
    │   │   ├── EmptyState.tsx
    │   │   ├── IconButton.tsx
    │   │   ├── StatusPanel.tsx
    │   │   └── common.module.css
    │   ├── crt/
    │   │   ├── CrtFlicker.tsx
    │   │   ├── CrtFrame.tsx
    │   │   ├── CrtOverlay.tsx
    │   │   └── crt.module.css
    │   └── navigation/
    │       ├── NavigationSidebar.tsx
    │       └── NavigationSidebar.module.css
    ├── features/
    │   ├── library/
    │   │   ├── components/
    │   │   │   ├── AlbumGrid.tsx
    │   │   │   ├── ArtistGrid.tsx
    │   │   │   ├── FilterBar.tsx
    │   │   │   ├── LibraryWorkspace.tsx
    │   │   │   ├── SearchBar.tsx
    │   │   │   ├── SourcePicker.tsx
    │   │   │   ├── TrackTable.tsx
    │   │   │   └── library.module.css
    │   │   ├── librarySelectors.ts
    │   │   └── libraryTypes.ts
    │   ├── player/
    │   │   ├── components/
    │   │   │   ├── CrossfadeControl.tsx
    │   │   │   ├── NowPlayingBar.tsx
    │   │   │   ├── PlaybackRateControl.tsx
    │   │   │   ├── SeekBar.tsx
    │   │   │   ├── TransportControls.tsx
    │   │   │   ├── VisualizerPanel.tsx
    │   │   │   ├── VolumeControl.tsx
    │   │   │   └── player.module.css
    │   │   ├── audioEngineBindings.ts
    │   │   ├── playerController.ts
    │   │   └── visualizerMath.ts
    │   ├── playlists/
    │   │   ├── components/
    │   │   │   ├── PlaylistEditor.tsx
    │   │   │   ├── PlaylistList.tsx
    │   │   │   ├── PlaylistWorkspace.tsx
    │   │   │   └── playlists.module.css
    │   │   └── playlistSelectors.ts
    │   └── queue/
    │       ├── components/
    │       │   ├── QueueList.tsx
    │       │   ├── QueuePanel.tsx
    │       │   └── queue.module.css
    │       └── queueSelectors.ts
    ├── services/
    │   ├── ArtworkService.ts
    │   ├── AudioEngine.ts
    │   ├── CapabilityService.ts
    │   ├── FileScanner.ts
    │   ├── MetadataService.ts
    │   └── serviceTypes.ts
    ├── stores/
    │   ├── libraryStore.ts
    │   ├── playerStore.ts
    │   ├── queueStore.ts
    │   └── storeTypes.ts
    ├── styles/
    │   ├── crt.css
    │   ├── global.css
    │   ├── layout.css
    │   ├── motion.css
    │   └── tokens.css
    ├── test/
    │   └── setup.ts
    ├── types/
    │   ├── browser.d.ts
    │   ├── music.ts
    │   └── ui.ts
    └── utils/
        ├── format.ts
        ├── ids.ts
        └── objectUrlRegistry.ts
```

Notes:
- Existing `.gitignore` should be updated only if needed for standard Vite outputs (`node_modules/`, `dist/`, coverage artifacts).
- `TRACKING.md` is a required implementation progress artifact, not a durable data store.

---

## 2. Component Architecture

### Hierarchy

```text
App
└─ CrtFrame
   ├─ CrtOverlay
   ├─ CrtFlicker
   └─ AppShell
      ├─ NavigationSidebar
      ├─ MainWorkspace
      │  ├─ LibraryWorkspace
      │  │  ├─ SourcePicker
      │  │  ├─ SearchBar
      │  │  ├─ FilterBar
      │  │  ├─ ArtistGrid
      │  │  ├─ AlbumGrid
      │  │  └─ TrackTable
      │  └─ PlaylistWorkspace
      │     ├─ PlaylistList
      │     └─ PlaylistEditor
      ├─ QueuePanel
      │  └─ QueueList
      └─ NowPlayingBar
         ├─ ArtworkImage
         ├─ TransportControls
         ├─ SeekBar
         ├─ VolumeControl
         ├─ PlaybackRateControl
         ├─ CrossfadeControl
         └─ VisualizerPanel
```

### Props Interfaces

```ts
export type AppSection = 'library' | 'artists' | 'albums' | 'tracks' | 'playlists' | 'search';
export type PlaybackState = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error' | 'unsupported';
export type ScanState = 'idle' | 'selecting' | 'scanning' | 'complete' | 'empty' | 'error';
export type RepeatMode = 'off' | 'all' | 'one';
```

#### `App`
- Props: none
- Local state: none
- Responsibility: composition only; delegates to `useAppController` for selectors/callback wiring.

#### `CrtFrame`
```ts
interface CrtFrameProps {
  children: React.ReactNode;
  scanlines?: boolean;
  flicker?: boolean;
  vignette?: boolean;
  glow?: boolean;
}
```
- Local state: none.
- Reads reduced motion only via CSS media queries; no JS motion state required.

#### `NavigationSidebar`
```ts
interface NavigationSidebarProps {
  activeSection: AppSection;
  playlists: PlaylistSummary[];
  scanStatus: ScanState;
  sourceLabel?: string;
  onNavigate: (section: AppSection) => void;
  onSelectPlaylist: (playlistId: string) => void;
  onCreatePlaylist: () => void;
  onSelectSource: () => void;
  onRescan: () => void;
}
```
- Local state: none.

#### `LibraryWorkspace`
```ts
interface LibraryWorkspaceProps {
  activeSection: AppSection;
  scanStatus: ScanState;
  scanProgress: ScanProgress;
  artists: ArtistSummary[];
  albums: AlbumSummary[];
  tracks: TrackViewModel[];
  searchQuery: string;
  filters: LibraryFilters;
  selectedTrackId?: string;
  error?: string;
  onSearchChange: (query: string) => void;
  onFiltersChange: (filters: LibraryFilters) => void;
  onPlayTrack: (trackId: string) => void;
  onQueueTrack: (trackId: string) => void;
  onAddToPlaylist: (trackId: string, playlistId: string) => void;
  onSelectSource: () => void;
  onRescan: () => void;
}
```
- Local state: optional sort/view preference (`'album' | 'artist' | 'title'`, grid/list) only.
- No local copies of tracks/albums/artists.

#### `PlaylistWorkspace`
```ts
interface PlaylistWorkspaceProps {
  selectedPlaylist?: PlaylistDetail;
  playlists: PlaylistSummary[];
  tracksById: Record<string, TrackViewModel>;
  onCreate: (name: string) => void;
  onRename: (playlistId: string, name: string) => void;
  onDelete: (playlistId: string) => void;
  onAddTracks: (playlistId: string, trackIds: string[]) => void;
  onRemoveTrack: (playlistId: string, trackId: string) => void;
  onReorder: (playlistId: string, fromIndex: number, toIndex: number) => void;
  onPlayPlaylist: (playlistId: string) => void;
}
```
- Local state: inline edit draft only.

#### `QueuePanel`
```ts
interface QueuePanelProps {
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
}
```
- Local state: none.

#### `NowPlayingBar`
```ts
interface NowPlayingBarProps {
  track?: TrackViewModel;
  playbackState: PlaybackState;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  repeatMode: RepeatMode;
  shuffleEnabled: boolean;
  crossfadeSeconds: number;
  playbackRate: number;
  compatibilityMessage?: string;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (volume: number) => void;
  onMuteToggle: () => void;
  onRepeatChange: (mode: RepeatMode) => void;
  onShuffleToggle: () => void;
  onCrossfadeChange: (seconds: number) => void;
  onPlaybackRateChange: (rate: number) => void;
  onToggleQueue: () => void;
}
```
- Local state: none; input drag preview can be ephemeral in `SeekBar`, committed through `onSeek`.

#### `VisualizerPanel`
```ts
interface VisualizerPanelProps {
  analyser: AnalyserNode | null;
  playbackState: PlaybackState;
  reducedMotion: boolean;
  barCount?: number; // default 26, matching LOON Cava reference
}
```
- Local state: animation frame id and typed frequency buffer only.
- Writes bar heights directly through refs inside `requestAnimationFrame`, avoiding React state updates per frame.

#### Shared leaf components
```ts
interface StatusPanelProps {
  kind: 'info' | 'loading' | 'empty' | 'error' | 'unsupported' | 'success';
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface ArtworkImageProps {
  artwork?: ArtworkRef;
  alt: string;
  size: 'thumb' | 'medium' | 'large';
}
```

### State Ownership

| State | Owner | Consumers |
| --- | --- | --- |
| Source folder/session source | `libraryStore` | `NavigationSidebar`, `SourcePicker`, `LibraryWorkspace` |
| Scan status/progress/errors | `libraryStore` | `NavigationSidebar`, `LibraryWorkspace`, `StatusPanel` |
| Tracks/albums/artists indexes | `libraryStore` | Library, playlist, queue, player selectors |
| Session playlists | `libraryStore` | Sidebar, playlist workspace, queue seeding |
| Search/filter state | `libraryStore` | Library workspace selectors |
| Current track id | `playerStore` | Now playing, queue cursor actions |
| Transport status/position/duration | `playerStore` | Now playing, seek, visualizer |
| Volume/mute/rate/crossfade/repeat | `playerStore` | Now playing, audio engine bindings, queue controller |
| Compatibility errors | `playerStore` | Now playing, status panels |
| Queue order/cursor/history/shuffle | `queueStore` | Queue panel, player controller, sidebar badges |
| Audio elements/Web Audio nodes | `AudioEngine` service singleton | `audioEngineBindings`, `VisualizerPanel` analyser prop |
| Artwork object URL lifecycle | `ArtworkService` + `objectUrlRegistry` | Stored refs in `libraryStore`; cleanup on clear/rescan |

### Data Flow Diagrams

#### Initial source selection and scan
```text
User clicks Select Source
  -> NavigationSidebar.onSelectSource
  -> libraryStore.selectSource()
  -> FileScanner.selectSource()
       -> showDirectoryPicker() when available
       -> fallback hidden input[webkitdirectory] / multiple file input
  -> libraryStore.scanSource()
  -> FileScanner.scan(source) yields .flac FileRefs with progress
  -> MetadataService.parseTrack(fileRef)
  -> ArtworkService.createArtworkRef(pictures)
  -> libraryStore.upsertTrackBatch(normalized tracks)
  -> librarySelectors derive artists/albums/search results
  -> LibraryWorkspace renders loading/empty/error/complete states
```

#### Selecting a track for playback
```text
User clicks track row play
  -> LibraryWorkspace.onPlayTrack(trackId)
  -> playerController.playTrack(trackId)
       -> queueStore.seedFromTracks(track ids, cursor)
       -> playerStore.setCurrentTrack(trackId)
       -> AudioEngine.play(track.fileRef, current player settings)
  -> AudioEngine emits load/play/time/duration events
  -> playerStore updates playbackState, position, duration
  -> NowPlayingBar + VisualizerPanel re-render from selectors
```

#### Track end / next queue item
```text
AudioEngine ended event OR crossfade scheduler reaches fade window
  -> playerController.advance(reason)
  -> queueStore.resolveNext(repeatMode, shuffleEnabled)
  -> playerStore.setCurrentTrack(nextTrackId)
  -> AudioEngine.crossfadeTo(nextTrack.fileRef, crossfadeSeconds)
  -> queueStore.pushHistory(previous entry)
  -> playerStore reflects new deck duration/position
```

#### Playlist editing and playback
```text
User creates/edits playlist
  -> PlaylistWorkspace callback
  -> libraryStore playlist action mutates playlist trackId order only
  -> playlistSelectors join playlist ids with tracksById for display

User plays playlist
  -> playerController.playPlaylist(playlistId)
  -> queueStore.seedFromPlaylist(playlist.trackIds)
  -> playerController.playQueueEntry(first entry)
```

#### Visualizer
```text
AudioEngine Web Audio graph exposes AnalyserNode
  -> audioEngineBindings stores analyser reference in React hook state
  -> VisualizerPanel receives analyser
  -> rAF loop reads frequency data into Uint8Array
  -> bars' inline heights are written via refs
  -> paused/unavailable/reduced-motion states render idle deterministic bars
```

---

## 3. Audio Engine Design

### Responsibilities
`src/services/AudioEngine.ts` owns all browser audio objects and exposes a small imperative API to the player controller. Stores do not own raw `HTMLAudioElement`, `AudioContext`, or node instances.

```ts
interface AudioEngineEvents {
  onStateChange: (state: PlaybackState) => void;
  onTimeUpdate: (positionSeconds: number) => void;
  onDurationChange: (durationSeconds: number) => void;
  onEnded: () => void;
  onError: (message: string) => void;
  onAnalyserReady: (analyser: AnalyserNode | null) => void;
}

interface AudioEngineApi {
  initializeAfterGesture(): Promise<void>;
  play(track: Track, options: PlaybackOptions): Promise<void>;
  crossfadeTo(track: Track, seconds: number, options: PlaybackOptions): Promise<void>;
  pause(): void;
  resume(): Promise<void>;
  stop(): void;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setPlaybackRate(rate: number): void;
  setCrossfadeSeconds(seconds: number): void;
  getAnalyser(): AnalyserNode | null;
  dispose(): void;
}
```

### HTML5 Audio Element Management
- Maintain two deck objects: `deckA` and `deckB`.
- Each deck contains one `HTMLAudioElement`, one object URL for the currently loaded file, one `MediaElementAudioSourceNode`, one `GainNode`, and deck metadata.
- `MediaElementAudioSourceNode` is created at most once per element; it is reused for all future sources loaded into that element.
- Object URLs are revoked when a deck is unloaded, replaced, or disposed.
- Audio elements are created with `preload = 'metadata'`; the active deck switches to `preload = 'auto'` before playback.
- `AudioContext.resume()` is called only after user intent (`play`, `select source and play`, etc.) to satisfy autoplay policies.
- FLAC support is detected before enabling transport:
  ```ts
  const supportsFlac =
    audio.canPlayType('audio/flac') !== '' ||
    audio.canPlayType('audio/x-flac') !== '' ||
    audio.canPlayType('audio/ogg; codecs="flac"') !== '';
  ```
- Unsupported FLAC yields `playerStore.compatibility.flac = 'unsupported'` and disables play controls with a clear message.

### Web Audio Graph

```text
HTMLAudioElement A
  -> MediaElementAudioSourceNode A
  -> GainNode deckGainA --\
                          -> GainNode masterGain
HTMLAudioElement B        -> AnalyserNode
  -> MediaElementAudioSourceNode B  -> AudioContext.destination
  -> GainNode deckGainB --/
```

- `deckGainA` and `deckGainB` implement deck fades.
- `masterGain` implements global volume/mute independent from element volume.
- `AnalyserNode` reads the final mixed signal so visualizer bars reflect crossfades.
- Suggested analyser settings:
  - `fftSize = 1024`
  - `smoothingTimeConstant = 0.82`
  - `minDecibels = -85`
  - `maxDecibels = -10`
- If Web Audio initialization fails, playback may show a degraded/unsupported state for visualizer/crossfade while preserving a clear user message. The first slice should prefer explicit disablement over partial silent behavior.

### Crossfade Strategy

#### Manual next/previous
1. Resolve next track through `queueStore`.
2. Load next track into the inactive deck muted (`gain = 0`).
3. Start inactive deck at `currentTime = 0`.
4. Over `crossfadeSeconds`, ramp current deck gain down and next deck gain up.
5. At fade completion, pause/unload old deck, switch active deck pointer, update current track.

#### Automatic end-of-track crossfade
- While playing, `AudioEngine` runs a lightweight scheduler using `requestAnimationFrame` or a throttled media timer.
- When `duration - currentTime <= crossfadeSeconds + schedulerLookahead`, it asks `playerController` to resolve the next track.
- If repeat-one is active, the current track restarts without advancing.
- If no next track exists, the current track ends normally and player state becomes `ended`.

#### Gain curve
- Minimum MVP: `linearRampToValueAtTime` for both deck gains.
- Preferred curve for better perceived loudness: equal-power rAF updates:
  ```text
  outgoingGain = cos(progress * PI / 2)
  incomingGain = sin(progress * PI / 2)
  ```
- Clamp crossfade duration to `[0, 12]` seconds; `0` disables crossfade and performs immediate deck switch.
- Crossfade duration must never exceed `min(currentRemaining, nextDuration || configuredSeconds)`.

### Seek, Volume, Rate
- `seek(seconds)`: clamp to active deck duration; update audio element currentTime and immediately update `playerStore.positionSeconds` for responsive UI.
- `volume`: float `[0, 1]`; applied to `masterGain.gain` so both decks fade consistently.
- `muted`: sets effective master gain to `0` without losing stored volume.
- `playbackRate`: clamp to `[0.5, 2]`; apply to both decks so a pending crossfade deck matches the current rate.
- During seek dragging, `SeekBar` keeps a local preview value; commit on pointer up/change.

### Error Handling
- `error` event maps to `PlaybackState = 'error'` with media element error code/message.
- `stalled` / `waiting` maps to `buffering`; `playing` restores `playing`.
- If a file handle becomes unreadable after selection, show a track-specific error and allow queue advancement.

---

## 4. State Management

### Store Types

```ts
export interface FileRef {
  kind: 'file';
  file: File;
  relativePath: string;
  size: number;
  lastModified: number;
}

export interface ArtworkRef {
  objectUrl: string;
  width: number;
  height: number;
  dominantColor?: string;
  source: 'embedded' | 'fallback';
}

export interface Track {
  id: string;
  fileRef: FileRef;
  title: string;
  artists: string[];
  album: string;
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  genre?: string[];
  year?: number;
  durationSeconds: number;
  artwork?: ArtworkRef;
  searchText: string;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  trackIds: string[];
  artwork?: ArtworkRef;
  year?: number;
}

export interface Artist {
  id: string;
  name: string;
  albumIds: string[];
  trackIds: string[];
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}
```

### `libraryStore`

```ts
interface LibraryStore {
  source: LibrarySource | null;
  scan: {
    state: ScanState;
    discovered: number;
    parsed: number;
    totalKnown?: number;
    currentPath?: string;
    error?: string;
  };
  tracksById: Record<string, Track>;
  trackOrder: string[];
  albumsById: Record<string, Album>;
  albumOrder: string[];
  artistsById: Record<string, Artist>;
  artistOrder: string[];
  playlistsById: Record<string, Playlist>;
  playlistOrder: string[];
  selectedPlaylistId?: string;
  searchQuery: string;
  filters: LibraryFilters;

  selectSource(): Promise<void>;
  scanSource(): Promise<void>;
  clearLibrary(): void;
  setSearchQuery(query: string): void;
  setFilters(filters: LibraryFilters): void;
  createPlaylist(name: string): string;
  renamePlaylist(id: string, name: string): void;
  deletePlaylist(id: string): void;
  addTracksToPlaylist(id: string, trackIds: string[]): void;
  removeTrackFromPlaylist(id: string, trackId: string): void;
  reorderPlaylistTrack(id: string, from: number, to: number): void;
  selectPlaylist(id?: string): void;
}
```

Side effects:
- `selectSource` calls `FileScanner.selectSource`.
- `scanSource` calls `FileScanner`, `MetadataService`, and `ArtworkService`.
- `clearLibrary` revokes artwork URLs through `ArtworkService.revokeAll` and resets normalized indexes.

### `playerStore`

```ts
interface PlayerStore {
  currentTrackId?: string;
  playbackState: PlaybackState;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  playbackRate: number;
  repeatMode: RepeatMode;
  crossfadeSeconds: number;
  compatibility: {
    flac: 'unknown' | 'supported' | 'unsupported';
    webAudio: 'unknown' | 'supported' | 'unsupported';
    directoryAccess: 'unknown' | 'supported' | 'fallback';
  };
  error?: string;
  analyserReady: boolean;

  setCurrentTrack(trackId?: string): void;
  setPlaybackState(state: PlaybackState): void;
  setPosition(seconds: number): void;
  setDuration(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setPlaybackRate(rate: number): void;
  setRepeatMode(mode: RepeatMode): void;
  setCrossfadeSeconds(seconds: number): void;
  setCompatibility(partial: Partial<PlayerStore['compatibility']>): void;
  setError(error?: string): void;
  resetPlayback(): void;
}
```

Side effects:
- Store setters are synchronous and side-effect-light.
- Actual audio calls happen in `playerController.ts` and `audioEngineBindings.ts` so components do not control audio elements directly.

### `queueStore`

```ts
interface QueueEntry {
  id: string;
  trackId: string;
  source: 'library' | 'playlist' | 'manual';
  sourceId?: string;
  enqueuedAt: number;
}

interface QueueStore {
  entries: QueueEntry[];
  history: QueueEntry[];
  cursor: number;
  visible: boolean;
  shuffleEnabled: boolean;
  shuffleOrder: string[];

  seedFromTracks(trackIds: string[], startTrackId?: string, source?: QueueEntry['source'], sourceId?: string): void;
  enqueue(trackIds: string[], source?: QueueEntry['source'], sourceId?: string): void;
  remove(entryId: string): void;
  reorder(from: number, to: number): void;
  clear(): void;
  setCursorByEntry(entryId: string): void;
  advance(repeatMode: RepeatMode): QueueEntry | undefined;
  previous(): QueueEntry | undefined;
  setShuffle(enabled: boolean): void;
  rebuildShuffleOrder(): void;
  setVisible(visible: boolean): void;
}
```

Side effects:
- Pure queue transformations only.
- `advance` returns the next entry; `playerController` decides whether to call audio playback.

### Selectors
- `librarySelectors.ts`: `selectFilteredTracks`, `selectArtistSummaries`, `selectAlbumSummaries`, `selectTrackViewModels`, `selectPlaylistSummaries`.
- `playlistSelectors.ts`: `selectPlaylistDetail` joins playlist ids to tracks.
- `queueSelectors.ts`: `selectQueueViewModels` joins queue ids to track summaries.
- Selectors should use stable arrays where possible and avoid creating large derived objects in components.

---

## 5. Service Layer

### `FileScanner`

Responsibilities:
- Detect directory-selection capabilities.
- Let the user select one source.
- Recursively enumerate `.flac` files only.
- Emit progress without parsing metadata itself.

```ts
interface LibrarySource {
  id: string;
  kind: 'directory-handle' | 'file-list';
  label: string;
  handle?: FileSystemDirectoryHandle;
  files?: File[];
}

interface ScanCallbacks {
  onDiscovered?: (count: number, currentPath: string) => void;
  onSkipped?: (path: string, reason: string) => void;
}

class FileScanner {
  getCapabilities(): DirectoryCapability;
  selectSource(): Promise<LibrarySource>;
  scan(source: LibrarySource, callbacks?: ScanCallbacks): AsyncGenerator<FileRef>;
}
```

Implementation notes:
- Primary path: `window.showDirectoryPicker()` and recursive traversal of `FileSystemDirectoryHandle.entries()`.
- Fallback path: hidden `<input type="file" multiple webkitdirectory accept=".flac,audio/flac">`; if `webkitdirectory` is unavailable, allow multi-file selection as the safest fallback and label it clearly.
- Because browsers do not expose arbitrary absolute folder paths, store a `label`/root display name rather than pretending to own a trusted OS path.
- Filter by extension using case-insensitive `.flac` and optionally MIME where present.
- Deduplicate by `relativePath + size + lastModified` during each scan.
- A rescan replaces the normalized library by default; it does not merge stale tracks from missing files.

### `MetadataService`

Responsibilities:
- Wrap `music-metadata` browser parsing.
- Convert raw metadata into app draft models.
- Never mutate store state directly.

```ts
class MetadataService {
  parse(fileRef: FileRef): Promise<ParsedTrackMetadata>;
}
```

Implementation notes:
- Use `parseBlob(fileRef.file, { duration: true })` from `music-metadata`.
- Title fallback order: tag title -> filename without extension.
- Artist fallback: common artists -> common artist -> albumartist -> `['Unknown Artist']`.
- Album fallback: tag album -> `Unknown Album`.
- Duration fallback: metadata format duration -> `0`, then allow audio element metadata to refine during playback.
- Preserve only normalized fields and artwork picture data needed by `ArtworkService`; do not store raw parser output.
- Catch per-file parse errors, publish scan error details, and continue scanning other files where possible.

### `ArtworkService`

Responsibilities:
- Convert embedded picture bytes into bounded object URLs.
- Provide fallback art references.
- Own object URL cleanup.

```ts
class ArtworkService {
  createArtworkRef(pictures: EmbeddedPicture[] | undefined, ownerId: string): Promise<ArtworkRef>;
  getFallback(ownerId: string): ArtworkRef;
  revoke(ref: ArtworkRef): void;
  revokeAll(): void;
}
```

Implementation notes:
- Prefer the first front-cover picture; otherwise first available picture.
- Create a `Blob`, then `createImageBitmap` when available.
- Draw to canvas with max edge 512px for medium/large display and derive CSS sizing for thumbs.
- Encode resized canvas as `image/webp` if supported; otherwise PNG.
- Revoke original temporary URLs immediately after downscale.
- Long-lived store refs should contain only thumbnail object URL + dimensions + optional dominant color.
- If decode/downscale fails, use fallback art rather than blocking track ingestion.

### `AudioEngine`

Responsibilities:
- Own `HTMLAudioElement`s, object URLs, Web Audio nodes, analyser, timers, and media event listeners.
- Expose callback events to player controller/store.
- Implement crossfade, seek, volume, mute, rate, and disposal.

Implementation notes:
- Initialize lazily after user gesture.
- Never recreate `MediaElementAudioSourceNode` for an existing element.
- Connect graph once and reuse it.
- Keep media event listeners registered per deck and remove them on dispose.
- Use a monotonically increasing playback token so stale async loads cannot overwrite the active deck after rapid next/previous clicks.

### `CapabilityService`

Although not explicitly required as a named service, this small module keeps capability checks testable:

```ts
interface BrowserCapabilities {
  flac: boolean;
  webAudio: boolean;
  directoryPicker: boolean;
  webkitDirectoryInput: boolean;
  reducedMotion: boolean;
}
```

Consumers:
- `libraryStore.selectSource` for directory fallback copy.
- `playerController` for disabling playback when FLAC/Web Audio requirements fail.
- `CrtFrame`/`VisualizerPanel` for reduced-motion behavior.

---

## 6. CRT Visual System

### CSS Custom Properties

`src/styles/tokens.css` adapts the LOON palette:

```css
:root {
  --color-bg: #09080a;
  --color-red: #e22a3b;
  --color-taupe: #564f55;
  --color-beige: #d8cfcc;
  --color-cyan: #66ffcc;
  --color-crt: #00ff66;
  --color-yellow: #f1fa8c;
  --color-green: #50fa7b;
  --color-card-bg: #0e0c10;
  --color-card-hover-bg: #0f1614;
  --color-dark-cyan: #0a6650;
  --font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;

  --crt-scanline-opacity: 0.18;
  --crt-vignette-opacity: 0.55;
  --crt-flicker-opacity: 0.05;
  --crt-glow-cyan: 0 0 14px -4px var(--color-cyan);
  --crt-glow-green: 0 0 16px -5px var(--color-crt);
  --card-radius: 0.25rem;
  --control-radius: 0.125rem;
  --shell-sidebar-width: 16rem;
  --shell-player-height: 6.5rem;
}
```

### Overlay Components
- `CrtOverlay.tsx`: fixed full-viewport scanline + vignette layer, `aria-hidden`, `pointer-events: none`, `z-index` above content but below controls needing overlays.
- `CrtFlicker.tsx`: fixed black layer animating opacity only, matching the Svelte reference's GPU-cheap compositor approach.
- `CrtFrame.tsx`: wraps app content and conditionally renders overlay/flicker layers.

### Keyframes

```css
@keyframes crt-flicker {
  0%, 100% { opacity: 0; }
  50% { opacity: var(--crt-flicker-opacity); }
}

@keyframes crt-phosphor-pulse {
  0%, 100% { text-shadow: 0 0 0 rgba(102, 255, 204, 0); }
  50% { text-shadow: 0 0 0.75rem rgba(102, 255, 204, 0.35); }
}

@keyframes crt-bar-idle {
  0%, 100% { transform: scaleY(0.25); }
  50% { transform: scaleY(0.55); }
}
```

### Motion Safety
- Global guard mirrors LOON reference:
  ```css
  @media (prefers-reduced-motion: reduce) {
    *, *::before, *::after {
      animation-duration: 0.001ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.001ms !important;
    }
  }
  ```
- `VisualizerPanel` also accepts `reducedMotion` and stops rAF updates when true, rendering static low-height bars.
- Flicker must not be the only indicator of playing/paused state; use labels, button state, and color/border changes.
- Pause visualizer rAF when `document.visibilityState === 'hidden'` or when playback is not `playing`.

### Visual Reference Mapping
- `Card.svelte` -> `Card.tsx/common.module.css`: taupe border, dark card bg, cyan hover, small uppercase title.
- `Btn.svelte` -> `Button.tsx`: dark bg, taupe border, cyan hover glow, disabled state.
- `CoreBar.svelte` -> seek/volume/progress rails: dark track, cyan-to-dark-cyan fill.
- `Cava.svelte` -> `VisualizerPanel`: 26 bars, direct DOM writes, cyan-to-dark-cyan gradient, no React state per frame.

---

## 7. Build & Config

### `package.json` Dependencies

Baseline versions for implementation:

```json
{
  "dependencies": {
    "music-metadata": "^10.7.0",
    "react": "^19.1.0",
    "react-dom": "^19.1.0",
    "zustand": "^5.0.6"
  },
  "devDependencies": {
    "@testing-library/jest-dom": "^6.6.3",
    "@testing-library/react": "^16.3.0",
    "@testing-library/user-event": "^14.6.1",
    "@types/react": "^19.1.8",
    "@types/react-dom": "^19.1.6",
    "@vitejs/plugin-react": "^5.0.0",
    "jsdom": "^26.1.0",
    "typescript": "^5.8.3",
    "vite": "^7.0.0",
    "vitest": "^3.2.4"
  }
}
```

Implementation should let the lockfile resolve compatible patch versions, but should not introduce state persistence, router, styling frameworks, or backend dependencies for this slice.

### `vite.config.ts`

```ts
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
    target: 'es2022'
  },
  optimizeDeps: {
    include: ['music-metadata', 'zustand']
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    globals: true
  }
});
```

### TypeScript Strict Mode

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "useDefineForClassFields": true,
    "lib": ["DOM", "DOM.Iterable", "ES2022"],
    "allowJs": false,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "allowSyntheticDefaultImports": true,
    "strict": true,
    "forceConsistentCasingInFileNames": true,
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "resolveJsonModule": true,
    "isolatedModules": true,
    "noEmit": true,
    "jsx": "react-jsx",
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noFallthroughCasesInSwitch": true
  },
  "include": ["src"],
  "references": [{ "path": "./tsconfig.node.json" }]
}
```

`src/types/browser.d.ts` should define the File System Access API types that TypeScript DOM libs may not fully expose in the chosen TS version.

---

## Tests and Validation Plan

Recommended implementation tests:
- `FileScanner`: filters `.flac`, recursively traverses mock handles, deduplicates, falls back to file input source shape.
- `MetadataService`: normalizes missing title/artist/album; continues on per-file parse errors.
- `ArtworkService`: returns fallback on bad image data; revokes object URLs on clear.
- `libraryStore`: scan state transitions, normalized artist/album indexes, search/filter selectors.
- `queueStore`: seed/enqueue/reorder/clear, shuffle without mutating source order, repeat off/all/one resolution.
- `playerController`: next/previous/current track orchestration against mocked `AudioEngine`.
- `VisualizerPanel`: renders 26 bars, idles when no analyser or reduced motion.
- Component smoke tests: `App` renders with empty library; `NowPlayingBar` disables controls when unsupported.

Manual validation:
- Chromium with `showDirectoryPicker` using nested FLAC files.
- Browser without directory picker using fallback file selection.
- Browser with unsupported FLAC decode showing explicit compatibility state.
- Reduced-motion OS/browser preference suppresses flicker and animated transitions.
- Crossfade set to `0`, a short value, and a clamped max value.

---

## Rollout Plan

1. Create Vite/React/TS scaffold and `TRACKING.md`.
2. Add tokens, CRT frame, common controls, and app shell.
3. Implement types, stores, selectors, and unit tests for pure state transitions.
4. Implement file scanning + metadata + artwork services with compatibility states.
5. Implement library/playlist/queue UI from normalized selectors.
6. Implement `AudioEngine`, player controller, and now-playing controls.
7. Add visualizer and reduced-motion safeguards.
8. Run build/test validation and update `TRACKING.md` with delivered and pending risks.

## Residual Risks
- FLAC decode support remains browser-dependent; unsupported browsers need clear copy and disabled playback.
- `music-metadata` browser bundling should be verified during implementation; if Vite reveals package-specific bundling issues, keep the service wrapper stable and adjust import/config only.
- Large libraries can still be slow without workers or virtualization; this slice mitigates via normalization, progress states, and bounded artwork but does not add worker offloading.
- File System Access API fallback cannot preserve a true absolute folder path because browsers intentionally hide it.
