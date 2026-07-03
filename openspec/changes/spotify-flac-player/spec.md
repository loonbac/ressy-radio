# spotify-flac-player Specification

## Purpose
Build a client-side Spotify-like FLAC player for a local music library with LOON CRT styling, modular React boundaries, and Web Audio visual feedback.

## Requirements

### Requirement: Recursive Source Folder Scan
The system MUST let the user configure one fixed source folder and recursively scan it for `.flac` files only.
The scan MUST:
- ignore non-FLAC files,
- extract tags and embedded artwork with `music-metadata`,
- normalize each discovered file into a stable track record,
- publish scan progress, completion, empty, and error states,
- constrain cover art to safe thumbnail-scale presentation.

#### Scenario: First scan discovers library content
- GIVEN a source folder contains nested `.flac` files
- WHEN the user starts a scan
- THEN every nested FLAC file is discovered and normalized exactly once
- AND the UI shows scan progress until the scan completes
- AND tracks without artwork still appear with fallback art.

### Requirement: Spotify-like Library Browsing
The system MUST provide library views for artists, albums, tracks, playlists, search, and filters from normalized scan data.
Search and filters MUST operate on the normalized library index without reparsing files.
Views MUST render loading, empty, and error states.

#### Scenario: Search narrows library results
- GIVEN a scanned library with multiple artists and albums
- WHEN the user enters a search query or filter
- THEN the visible artist, album, track, and playlist results update from store state
- AND no file rescanning occurs.

### Requirement: Local Playback and Transport Controls
The system MUST support play, pause, next, previous, seek, volume, shuffle, repeat, queue access, and crossfade for local FLAC playback.
Playback SHOULD use HTML5 Audio where the browser supports FLAC, and the Web Audio API MUST be used for analysis and crossfade coordination.
The player MUST expose playing, paused, buffering, ended, and error states.

#### Scenario: Track playback advances through the queue
- GIVEN a track is loaded and the queue contains more items
- WHEN the user presses next or the current track ends
- THEN the player advances to the next queue item
- AND the now-playing UI updates position, duration, and transport state.

### Requirement: Queue and History Management
The system MUST maintain a playback queue separate from the library and track playback history.
The queue MUST support enqueueing selected tracks or whole playlists, reordering, clearing, shuffle ordering, and repeat behavior.
Repeat behavior MUST include off, repeat-all, and repeat-one states.

#### Scenario: Shuffle preserves library order
- GIVEN the user enables shuffle on a populated queue
- WHEN playback continues
- THEN the playback order changes only inside the queue state
- AND the underlying library and playlists remain unchanged.

### Requirement: Session-Scoped Playlist Management
The system MUST allow session-scoped playlist create, rename, delete, add, remove, and reorder interactions.
Playlists MUST be buildable from library tracks or from queued tracks.
Because durable storage is out of scope, playlist changes MUST not be required to survive a full reload.

#### Scenario: Playlist seeds playback
- GIVEN a session playlist contains selected tracks
- WHEN the user starts playback from that playlist
- THEN the queue is populated from the playlist order
- AND the playlist remains editable during the session.

### Requirement: Web Audio Visualizer
The system MUST render CAVA-style bars from a Web Audio API `AnalyserNode`.
The visualizer MUST reflect playback energy while audio is playing and fall back to an idle presentation when paused or unavailable.
Visualizer rendering MUST NOT be required for audio playback success.

#### Scenario: Visualizer follows playback
- GIVEN a track is playing and the analyser is connected
- WHEN the audio amplitude changes
- THEN the bar heights update to reflect the current frequency data
- AND when playback pauses the visualizer becomes visually idle.

### Requirement: LOON CRT UI and Responsive Shell
The system MUST use the LOON palette and typography as the default presentation: `#09080a` background, `#66ffcc` cyan accents, `#564f55` taupe, `#d8cfcc` beige, and JetBrains Mono.
The shell MUST present scanlines, glow, vignette, and subtle flicker effects, and MUST respect `prefers-reduced-motion` by suppressing non-essential motion.
The layout MUST remain usable on narrow screens with persistent access to navigation, playback, and queue controls.

#### Scenario: Reduced motion disables CRT animation
- GIVEN the user has `prefers-reduced-motion: reduce`
- WHEN the app renders
- THEN flicker and transition effects are suppressed or neutralized
- AND all key information remains legible and navigable.

### Requirement: Explicit View States
The system MUST define loading, empty, error, playing, and paused states for library, playlist, queue, and now-playing views.
The playing and paused states MUST be visually distinct without relying only on animation.

#### Scenario: Empty library is clear
- GIVEN the configured folder contains no FLAC files
- WHEN the library view loads
- THEN the user sees an empty state with guidance to rescan or change the source folder
- AND playback controls remain disabled or inert until content exists.

### Requirement: Store and Component Data Flow
The system MUST use Zustand slices as the source of truth for library, player, and queue state.
`libraryStore` MUST own source folder configuration, scan status, normalized artists/albums/tracks, playlist definitions, and search/filter state.
`playerStore` MUST own current track, transport state, position, duration, volume, repeat, crossfade, and compatibility/error state.
`queueStore` MUST own queue order, history, shuffle state, and playback cursor.
Components MUST read from stores via selectors and MUST dispatch actions instead of duplicating library or playback state locally.
`App.tsx` MUST act only as an assembler and MUST not contain scan, decode, or playback business logic.

#### Scenario: Selecting a track updates the player
- GIVEN a track is selected in the library view
- WHEN the user starts playback
- THEN `playerStore` becomes the source of truth for the current track and transport state
- AND `queueStore` resolves the next-up order without mutating the library index.

### Requirement: Component Contracts
The system MUST keep each major React component in its own file and expose explicit props/state contracts for the UI assembly.

At minimum, the following contracts MUST exist:

| Component | Props | Local State |
| --- | --- | --- |
| `App` | none | none |
| `NavigationSidebar` | active section, playlists, scan status, navigation callbacks | none |
| `LibraryWorkspace` | artists, albums, tracks, search query, filters, selection, event callbacks | optional sort/view preference only |
| `PlaylistWorkspace` | selected playlist, playlist tracks, editing callbacks | inline edit draft only |
| `QueuePanel` | queue items, history, cursor, visibility, queue callbacks | none |
| `NowPlayingBar` | track, playback state, position, duration, volume, repeat, shuffle, crossfade, transport callbacks | none |
| `VisualizerPanel` | analyser reference, playback state, reduced-motion flag | animation frame buffer only |
| `CrtFrame` | children and CRT toggle flags | none |
| `StatusPanel` | status kind, message, optional action label/callback | none |

Leaf controls such as search inputs, filter chips, seek, and volume controls MAY be separate files as long as they preserve these contracts.

#### Scenario: App remains thin
- GIVEN the app is rendered
- WHEN library or playback state changes
- THEN `App.tsx` only wires data and callbacks into the feature components
- AND feature logic stays in the owning store or component module.

### Requirement: Performance and Reliability
The system MUST keep the UI responsive during scanning, indexing, and playback.
The system MUST normalize metadata once during scan and reuse the normalized model for rendering.
Large artwork MUST be constrained so rendering does not depend on unbounded image payloads.
Selectors SHOULD minimize re-renders and preserve smooth playback controls.

#### Scenario: Large library stays usable
- GIVEN a library with many FLAC files
- WHEN the user scrolls, searches, or changes playback
- THEN the interface remains responsive enough for navigation and transport actions
- AND scan progress or playback state remains observable.

### Requirement: Browser Compatibility and Capability Handling
The system MUST detect browser support for folder access, FLAC playback, the Web Audio API, and motion preferences.
Current stable Chromium-based browsers, Firefox, and Safari MUST present a working UI; when a capability is unavailable, the app MUST show a clear compatibility or fallback state instead of failing silently.
If FLAC playback is unsupported, playback controls MUST be disabled and the user MUST see an explicit incompatibility message.
If directory access is unavailable, the source-folder workflow MUST degrade to the safest supported alternative without corrupting existing library state.

#### Scenario: Unsupported playback is explained
- GIVEN a browser cannot decode FLAC
- WHEN the user attempts to play a FLAC track
- THEN the app shows an unsupported playback state
- AND the user is not left with a silent failure.

### Requirement: Tracking Artifact
The system MUST maintain a `TRACKING.md` file for implementation progress.
The tracking file MUST record delivered work, pending work, and notable risks during the change.

#### Scenario: Progress is traceable
- GIVEN implementation work has started
- WHEN a milestone is completed
- THEN `TRACKING.md` is updated with the delivered items and remaining follow-ups.

## Acceptance Criteria
- A configured folder can be scanned recursively for `.flac` files.
- Artists, albums, playlists, search, and filters render from normalized library data.
- Playback supports play/pause, next/prev, seek, volume, shuffle, repeat, queue, and crossfade.
- The queue and playlists work as session-scoped state.
- The visualizer renders bars from `AnalyserNode` data.
- The LOON CRT presentation uses the requested tokens and respects reduced motion.
- `App.tsx` stays as the assembler, with component boundaries kept explicit.
- `TRACKING.md` exists and is updated during implementation.
