# Proposal: spotify-flac-player

## Intent
Build a client-side Spotify-like FLAC player for local music libraries, with a visually striking LOON CRT aesthetic, modular React architecture, and native FLAC playback enhanced by a Web Audio API CAVA-style visualizer.

## Problem
Users want a polished desktop-style listening experience for local FLAC collections without relying on streaming services. The current project has no player, no library model, no playlist management, and no LOON-themed playback UI.

## Proposed Outcome
Deliver a first product slice that:
- scans a single user-configured folder recursively for `.flac` files;
- extracts track metadata and embedded cover art;
- organizes tracks into Spotify-like library views for artists, albums, playlists, and search/filter results;
- supports full local playback controls, queue management, shuffle/repeat, seek, volume, and crossfade;
- renders a responsive LOON CRT interface with scanlines, glow, vignette, and reduced-motion-safe flicker;
- maintains modular file boundaries with one main `App.tsx` composing the feature sections;
- includes `TRACKING.md` to track delivered and pending work during implementation.

## Scope
### In Scope
- React + Vite + TypeScript application scaffold for the player
- Modular UI architecture with separate files per component/section
- `App.tsx` as top-level assembler only
- Folder-path-based FLAC library ingestion
- Recursive `.flac` discovery
- Metadata extraction with `music-metadata`
- Native HTML5 Audio playback for FLAC where supported
- Web Audio API `AnalyserNode`-driven CAVA-style bar visualizer
- Zustand stores for player, library, and queue state
- Playlist creation and management in client state
- Responsive layout with sidebar, main content, and bottom now-playing bar
- LOON CRT visual system with reduced-motion handling
- Implementation progress tracking via `TRACKING.md`

### Out of Scope / Non-Goals
- Network streaming or remote libraries
- Server/backend services
- IndexedDB or durable persistence beyond the current session
- Virtual scrolling for very large libraries
- Visualization modes beyond CAVA-style bars
- Free-form filesystem picker workflows as the primary model

## Proposal Question Round
To improve the PRD before implementation, these product questions should be reviewed with the user:
1. Should playlist edits be session-only for MVP, or should import/export of playlist definitions be included even though IndexedDB is out of scope?
2. When FLAC playback is unsupported in a user browser, should the product block playback entirely with a compatibility message, or should proposal scope include a future decode fallback path?
3. For the configurable folder path, is the expected UX a remembered app setting plus a manual “rescan library” action, or should rescans also happen automatically when the folder is reselected?
4. For crossfade, is a fixed default acceptable for MVP, or does the product require a user-adjustable duration and an explicit off setting at launch?
5. For large embedded cover art, should the first slice standardize on thumbnail generation/downscaling during scan, or defer optimization unless memory usage becomes visible?

### Current Assumptions
- Playlists can be session-scoped in the first slice.
- Unsupported browsers may receive a clear compatibility warning rather than a decode fallback implementation.
- Library refresh can start with explicit user-triggered rescans.
- Crossfade should ship with user-visible controls because it is a confirmed playback feature.
- Cover art should be constrained in memory usage during ingestion/display, even if persistence is deferred.

## Architecture Overview
### Top-Level Structure
- `App.tsx`: composition root only
- `src/components/`: modular UI sections and shared CRT presentation components
- `src/features/library/`: scanning, metadata normalization, artist/album/search views
- `src/features/player/`: audio engine, transport controls, crossfade, visualizer
- `src/features/playlists/`: playlist CRUD and playlist views
- `src/features/queue/`: queue creation, shuffle/repeat behavior, next-up interactions
- `src/stores/`: Zustand stores for library, player, queue
- `src/services/`: filesystem access abstraction, metadata extraction, cover art processing
- `src/styles/`: global theme tokens, CRT effects, responsive layout primitives
- `TRACKING.md`: implementation progress log

### State Model
- `libraryStore`: source folder configuration, scan status, normalized track/album/artist indexes, search/filter state
- `playerStore`: current track, transport state, seek position, volume, repeat, crossfade, visualizer flags
- `queueStore`: queue entries, history, upcoming tracks, shuffle ordering, playlist-to-queue transitions

### Service Boundaries
- Filesystem service: handles folder selection/configuration, recursive traversal, and fallback behavior where browser APIs vary
- Metadata service: reads FLAC tags via `music-metadata`, extracts duration/artwork, and maps results into app models
- Audio engine service: wraps HTML5 Audio element plus Web Audio graph for analysis/crossfade
- Artwork service: applies safe image sizing / lifecycle rules to reduce memory pressure

## UX / Product Shape
- Left sidebar: navigation for library sections and playlists
- Main content: artists, albums, track lists, search, filters, and detail views
- Bottom bar: now playing info, transport controls, seek, volume, queue access
- Integrated visualizer area styled like LOON CRT bars
- Responsive behavior that preserves navigation, playback, and queue access on narrower screens

## Affected Areas
- OpenSpec change artifacts under `openspec/changes/spotify-flac-player/`
- React app scaffold and feature directories under `src/`
- Styling/theme setup for LOON CRT tokens and motion preferences
- Package dependencies for Zustand and `music-metadata`
- Browser capability handling for local filesystem access and FLAC playback
- New `TRACKING.md` project artifact

## Implementation Notes
- Prefer a filesystem abstraction that can use File System Access API where available and degrade to standard file input selection where needed.
- Normalize metadata once during scan so library views do not repeatedly parse files.
- Keep `App.tsx` thin by delegating all rendering sections and business logic to feature modules.
- Build CRT effects as reusable layered components/CSS utilities, with motion reductions wired to `prefers-reduced-motion`.
- Treat cover art as optional data and provide graceful fallback art.

## Risks
- Browser support for local folder access and FLAC playback is inconsistent.
- Embedded artwork can create large memory spikes during scan and rendering.
- Large libraries may produce slow startup, expensive indexing, and heavy re-rendering.
- Crossfade with local files may require careful timing/state coordination to avoid audible gaps.
- Search, filters, playlists, and queue interactions can drift if library normalization is not designed up front.

## Mitigations
- Use capability detection and explicit compatibility messaging.
- Downscale or constrain artwork payloads before long-lived state storage.
- Separate scan-time normalization from render-time selectors.
- Use focused Zustand slices/selectors to limit re-renders.
- Track performance work and library-scale concerns explicitly in `TRACKING.md`.

## Rollback
If implementation proves unstable, rollback can remove the new player feature set by reverting the `spotify-flac-player` app files and restoring the pre-change scaffold state. Feature-specific dependencies (`zustand`, `music-metadata`) and CRT styling additions can be reverted independently if needed.

## Success Criteria
- User can configure a single folder source and scan recursive FLAC files.
- Library displays artists, albums, tracks, playlists, search, and filters.
- Metadata shows title, artist, album, duration, and cover art when present.
- Playback supports play/pause, next/prev, seek, volume, shuffle, repeat, queue, and crossfade.
- Visualizer renders CAVA-style bars from Web Audio analysis during playback.
- UI matches LOON CRT direction with scanlines, glow, vignette, and reduced-motion-safe flicker.
- Layout remains usable across desktop and narrower responsive states.
- Architecture remains modular, with each major section/component in its own file and `App.tsx` acting as assembler.
- `TRACKING.md` exists and is updated during implementation.

## Delivery Boundaries
This proposal stays within the requested first slice and does not expand into persistence, backend services, advanced visualization modes, or virtualized large-library rendering.

## Skill Resolution
- `skill_resolution`: `fallback-registry`
- Basis: change context indicates no registered project skills; proposal uses provided change context plus system defaults.
