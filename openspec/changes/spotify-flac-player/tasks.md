# Tasks: spotify-flac-player

Implementation plan for the client-side Spotify-like FLAC player. Source of truth:
- Proposal: `openspec/changes/spotify-flac-player/proposal.md`
- Specification: `openspec/changes/spotify-flac-player/spec.md`
- Design: `openspec/changes/spotify-flac-player/design.md`
- Config: `openspec/config.yaml` (`artifact_store: both`, `review_budget_lines: 400`, `strict_tdd: false`)

The repo is currently greenfield (only `.gitignore` with `.atl/` exists). All ~60 source files are new. The 400-line review budget forces this change into chained PRs.

## Review Workload Forecast

| Field | Value |
|-------|-------|
| Estimated changed lines | ~5,850 (≈5,200 source + ≈650 tests + ≈50 docs) |
| 400-line budget risk | High |
| Chained PRs recommended | Yes |
| Suggested split | 19 PRs across Phases 0–9 (stacked chain) |
| Delivery strategy | auto-chain |
| Chain strategy | stacked-to-main |

```text
Decision needed before apply: Yes
Chained PRs recommended: Yes
Chain strategy: stacked-to-main
400-line budget risk: High
```

**Rationale:** ~60 files, 10 phases, multi-feature integration points (Web Audio graph, crossfade scheduler, normalized library indexes, capability detection). No single phase fits comfortably under 400 lines once CSS + tests are included. A stacked chain keeps each PR independently reviewable and revertable while preserving phase ordering.

## Dependency Chain

```text
PR-0 (scaffold)
  └─> PR-1a (tokens + CRT) ──> PR-1b (common components)
        └─> PR-2a (types + utils) ──> PR-2b (libraryStore) ──> PR-2c (player/queue stores) ──> PR-2d (selectors)
              └─> PR-3a (CapabilityService + FileScanner) ──> PR-3b (Metadata + Artwork) ──> PR-3c (AudioEngine)
                    └─> PR-4a (library leaf UI) ──> PR-4b (library grids) ──> PR-4c (LibraryWorkspace)
                          └─> PR-5a (player leaf controls) ──> PR-5b (NowPlayingBar) ──> PR-5c (playerController + bindings)
                                └─> PR-6a (playlists UI) ──> PR-6b (queue UI)
                                      └─> PR-7 (Visualizer)
                                            └─> PR-8a (navigation + app shell) ──> PR-8b (controller + App assembly)
                                                  └─> PR-9 (TRACKING.md + integration validation)
```

Phase 7 (Visualizer) and Phase 8c depend only on PR-5c analyser wiring, so they can be developed in parallel with Phase 6 if reviewers split work, but PR-8b assembly must come after all feature UI lands.

## Conventions

- **LOC estimates** are additions + deletions combined per file; PR totals sum these.
- **Tests:** every logic-bearing task (stores, services, selectors, controllers) ships a co-located `*.test.ts(x)`. UI smoke tests are lighter. Since `strict_tdd: false`, tests may land alongside code; tasks tagged `TDD` encourage RED-first for pure logic.
- **Verification per PR:** `npm install` (first PR only), `npm run typecheck`, `npm test --run`, `npm run build`. Run from repo root.
- **Package manager:** design `package.json` does not pin a manager. Use `npm` unless the repo later adopts `pnpm`. Do not commit a lockfile outside the chosen manager's format.
- **All CSS** uses CSS Modules (`*.module.css`) except global tokens/layout/motion in `src/styles/`.
- **No file outside the listed scope.** Do not add persistence, backend, routing, or extra viz modes (design "Out of Scope").

---

## Phase 0 — Project Scaffold

**PR-0** (~130 lines, single PR). Establishes the Vite + React + TypeScript build and the Vitest test harness.

### Task 0.1 — Build tooling and configs
- Create: `package.json`, `tsconfig.json`, `tsconfig.node.json`, `vite.config.ts`, `index.html`
- Modify: `.gitignore` (append `node_modules/`, `dist/`, `coverage/`)
- `package.json` dependencies must match design §7 baseline exactly: `react@^19.1.0`, `react-dom@^19.1.0`, `zustand@^5.0.6`, `music-metadata@^10.7.0`; dev deps include `vite@^7`, `vitest@^3.2.4`, `@vitejs/plugin-react@^5`, `typescript@^5.8.3`, `jsdom@^26`, `@testing-library/*`.
- `vite.config.ts` must set `test.environment: 'jsdom'`, `test.setupFiles: ['./src/test/setup.ts']`, `test.globals: true`, `optimizeDeps.include: ['music-metadata', 'zustand']`, `build.target: 'es2022'`.
- `tsconfig.json` must enable `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noFallthroughCasesInSwitch`, `moduleResolution: 'Bundler'`, `jsx: 'react-jsx'`.
- Add npm scripts: `dev`, `build`, `preview`, `test` (`vitest run`), `test:watch`, `typecheck` (`tsc --noEmit`).
- **est:** 110 lines · **tests:** no · **deps:** none

### Task 0.2 — App entry and test setup
- Create: `src/main.tsx` (renders `<App />` into `#root`, imports `src/styles/global.css`), `src/vite-env.d.ts` (`/// <reference types="vite/client" />`), `src/test/setup.ts` (`import '@testing-library/jest-dom'`).
- Create: minimal `src/App.tsx` returning a `<div>Loading…</div>` placeholder. This placeholder is overwritten in PR-8b.
- **est:** 25 lines · **tests:** no · **deps:** 0.1

**PR-0 acceptance:** `npm install && npm run typecheck && npm test --run && npm run build` all pass; dev server boots without console errors.

---

## Phase 1 — Design Tokens, CRT Visual System, Common Components

PR-1a covers the token/CRT layer (~285 lines). PR-1b covers common leaf components (~280 lines). Split is forced: combined ~565 lines exceeds the 400-line budget.

### **PR-1a — Tokens + CRT system**

#### Task 1.1 — Global style tokens and base CSS
- Create: `src/styles/tokens.css` (exact CSS custom properties from design §6, including `--shell-sidebar-width: 16rem`, `--shell-player-height: 6.5rem`, glow vars).
- Create: `src/styles/global.css` (body resets, `font-family: var(--font-mono)`, `color: var(--color-beige)`, `background: var(--color-bg)`, scrollbar styling, focus-visible ring).
- Create: `src/styles/layout.css` (CSS grid shell primitives consumed by `AppShell.module.css`: `--shell-grid`, sidebar/main/player regions).
- Create: `src/styles/motion.css` (the three keyframes from design §6: `crt-flicker`, `crt-phosphor-pulse`, `crt-bar-idle`; **and** the global `prefers-reduced-motion: reduce` guard that zeroes `animation-duration` and `transition-duration`).
- Create: `src/styles/crt.css` (scanline + vignette utility classes referenced by `crt.module.css`).
- **est:** 190 lines · **tests:** no · **deps:** 0.1

#### Task 1.2 — CRT overlay components
- Create: `src/components/crt/CrtOverlay.tsx` (fixed full-viewport scanline + vignette layer, `aria-hidden`, `pointer-events: none`, `z-index` above content).
- Create: `src/components/crt/CrtFlicker.tsx` (fixed black layer animating `opacity` only, GPU-cheap, matches Svelte reference).
- Create: `src/components/crt/CrtFrame.tsx` (`CrtFrameProps { children; scanlines?; flicker?; vignette?; glow? }` — conditionally renders overlay/flicker, wraps children).
- Create: `src/components/crt/crt.module.css` (scanline gradient, vignette radial, flicker layer).
- **est:** 95 lines · **tests:** no (visual) · **deps:** 1.1

### **PR-1b — Common leaf components**

#### Task 1.3 — Button / IconButton / Card
- Create: `src/components/common/Button.tsx` (variant prop `primary | ghost | danger`; disabled state; maps to `Btn.svelte` styling — dark bg, taupe border, cyan hover glow).
- Create: `src/components/common/IconButton.tsx` (icon-only, `aria-label` required, same hover glow).
- Create: `src/components/common/Card.tsx` (taupe border, `--color-card-bg`, cyan hover, small uppercase title slot; maps to `Card.svelte`).
- Create: `src/components/common/common.module.css` (Button/IconButton/Card classes; CoreBar-style rail helpers consumed by SeekBar/VolumeControl).
- **est:** 140 lines · **tests:** light smoke (`Button` renders disabled) · **deps:** 1.1

#### Task 1.4 — ArtworkImage / EmptyState / StatusPanel
- Create: `src/components/common/ArtworkImage.tsx` (`ArtworkImageProps { artwork?: ArtworkRef; alt; size: 'thumb'|'medium'|'large' }`; renders `<img>` from `artwork.objectUrl` when present else fallback placeholder; sizes via CSS aspect-ratio).
- Create: `src/components/common/EmptyState.tsx` (title + hint + optional action button).
- Create: `src/components/common/StatusPanel.tsx` (`StatusPanelProps { kind: 'info'|'loading'|'empty'|'error'|'unsupported'|'success'; message; actionLabel?; onAction? }`; color/icon per kind).
- Create: `src/components/common/common.module.css` additions for ArtworkImage/EmptyState/StatusPanel.
- **est:** 140 lines · **tests:** light smoke (StatusPanel renders kind=error message) · **deps:** 1.3, **forward** needs `ArtworkRef` type stubbed locally until PR-2a lands; use a structural local interface and replace with import in PR-2a.

---

## Phase 2 — Types, Stores, Selectors

Four PRs. PR-2a (~250) types + utils; PR-2b (~340) `libraryStore` + tests; PR-2c (~360) `playerStore` + `queueStore` + tests; PR-2d (~200) selectors + tests.

### **PR-2a — Types + utils**

#### Task 2.1 — App domain and UI types
- Create: `src/types/music.ts` (`FileRef`, `ArtworkRef`, `Track`, `Album`, `Artist`, `Playlist`, `LibraryFilters`, `LibrarySource`, `EmbeddedPicture` — exact shapes from design §4).
- Create: `src/types/ui.ts` (`AppSection`, `PlaybackState`, `ScanState`, `RepeatMode`, view-model types: `ArtistSummary`, `AlbumSummary`, `TrackViewModel`, `PlaylistSummary`, `PlaylistDetail`, `QueueItemViewModel`, `ScanProgress`).
- Create: `src/types/browser.d.ts` (ambient declarations for `window.showDirectoryPicker`, `FileSystemDirectoryHandle`, `HTMLInputElement.webkitdirectory`, `webkitEntries` — types the DOM lib in the chosen TS version may not expose).
- **est:** 135 lines · **tests:** no · **deps:** 0.1

#### Task 2.2 — Utilities
- Create: `src/utils/format.ts` (`formatTime(seconds)`, `formatYear`, `truncate`).
- Create: `src/utils/ids.ts` (`createId(prefix)` using `crypto.randomUUID()` with fallback).
- Create: `src/utils/objectUrlRegistry.ts` (tracks object URLs by owner id; `register`, `revoke`, `revokeAll`, `getCount` — used by ArtworkService for cleanup).
- Create: `src/stores/storeTypes.ts` (re-exports store state interfaces and any shared store action signatures).
- Create: `src/utils/__tests__/format.test.ts`, `src/utils/__tests__/ids.test.ts`, `src/utils/__tests__/objectUrlRegistry.test.ts`.
- **est:** 115 lines · **tests:** yes (utils + registry revoke) · **deps:** 2.1 · **TDD:** recommended for `objectUrlRegistry`
- **Post-task:** PR-1b's local `ArtworkRef` stub is now replaced by the import from `src/types/music.ts` (small follow-up edit in this same PR).

### **PR-2b — libraryStore**

#### Task 2.3 — libraryStore implementation
- Create: `src/stores/libraryStore.ts` (Zustand store with full shape from design §4: `source`, `scan`, `tracksById`/`trackOrder`, `albumsById`/`albumOrder`, `artistsById`/`artistsById`, `playlistsById`/`playlistOrder`, `selectedPlaylistId`, `searchQuery`, `filters`; actions: `selectSource`, `scanSource`, `clearLibrary`, `setSearchQuery`, `setFilters`, playlist CRUD, `selectPlaylist`).
- Store actions invoke service singletons (`FileScanner`, `MetadataService`, `ArtworkService`) — these are imported but their concrete impls land in Phase 3. Use a thin DI seam: import the singleton from `src/services/*`; in tests, mock the module.
- Internal normalization helper: `normalizeTracks(parsedBatch)` builds albums/artists indexes once per batch.
- **est:** 200 lines · **tests:** yes · **deps:** 2.2

#### Task 2.4 — libraryStore tests (RED-first)
- Create: `src/stores/__tests__/libraryStore.test.ts` covering: scan state transitions `idle → scanning → complete/empty/error`; playlist create/rename/delete/add/remove/reorder; search/filter mutations; clearLibrary revokes artwork (mock ArtworkService to assert `revokeAll` called).
- Create: `src/stores/__tests__/libraryNormalize.test.ts` for the album/artist index builder.
- **est:** 140 lines · **tests:** the test file itself · **deps:** 2.3 · **TDD:** yes

### **PR-2c — playerStore + queueStore**

#### Task 2.5 — playerStore
- Create: `src/stores/playerStore.ts` (shape from design §4: `currentTrackId`, `playbackState`, `positionSeconds`, `durationSeconds`, `volume`, `muted`, `playbackRate`, `repeatMode`, `crossfadeSeconds`, `compatibility { flac, webAudio, directoryAccess }`, `error`, `analyserReady`; setters are synchronous and side-effect-free; default `volume = 0.85`, `playbackState = 'idle'`, `compatibility.flac = 'unknown'`).
- Create: `src/stores/__tests__/playerStore.test.ts` (default state, each setter, `resetPlayback` clears transport without losing compatibility).
- **est:** 140 lines · **tests:** yes · **deps:** 2.2 · **TDD:** recommended

#### Task 2.6 — queueStore
- Create: `src/stores/queueStore.ts` (shape from design §4: `entries`, `history`, `cursor`, `visible`, `shuffleEnabled`, `shuffleOrder`; actions: `seedFromTracks`, `enqueue`, `remove`, `reorder`, `clear`, `setCursorByEntry`, `advance(repeatMode)`, `previous()`, `setShuffle`, `rebuildShuffleOrder`, `setVisible`).
- Critical invariants: `advance('off')` returns `undefined` at end; `advance('one')` returns same entry; `advance('all')` wraps to index 0; `setShuffle(true)` rebuilds `shuffleOrder` **without mutating `entries` order** (preserve original library/playlist order — spec scenario "Shuffle preserves library order").
- Create: `src/stores/__tests__/queueStore.test.ts` (seed/enqueue/reorder/clear, shuffle-immutability, repeat off/all/one, history push on advance).
- **est:** 220 lines · **tests:** yes · **deps:** 2.2 · **TDD:** yes

### **PR-2d — Selectors**

#### Task 2.7 — library + playlist + queue selectors
- Create: `src/features/library/librarySelectors.ts` (`selectFilteredTracks`, `selectArtistSummaries`, `selectAlbumSummaries`, `selectTrackViewModels`, `selectPlaylistSummaries`, `selectScanProgress`). Must return stable arrays when input unchanged (shallow-cache via input identity, no per-call allocation when possible).
- Create: `src/features/playlists/playlistSelectors.ts` (`selectPlaylistDetail` joins playlist ids to tracks; returns `undefined` for missing playlist).
- Create: `src/features/queue/queueSelectors.ts` (`selectQueueViewModels`, `selectHistoryViewModels`, `selectCurrentEntry`).
- Create: `src/features/library/__tests__/librarySelectors.test.ts`, `src/features/playlists/__tests__/playlistSelectors.test.ts`, `src/features/queue/__tests__/queueSelectors.test.ts`.
- **est:** 200 lines · **tests:** yes · **deps:** 2.3, 2.6 · **TDD:** yes

---

## Phase 3 — Services

Three PRs. PR-3a (~310) CapabilityService + FileScanner; PR-3b (~280) MetadataService + ArtworkService; PR-3c (~330) AudioEngine.

### **PR-3a — CapabilityService + FileScanner**

- [x] **Task 3.1 — serviceTypes + CapabilityService** — complete (PR-3a)
- [x] **Task 3.2 — FileScanner** — complete (PR-3a)

#### Task 3.1 — serviceTypes + CapabilityService
- Create: `src/services/serviceTypes.ts` (`DirectoryCapability`, `LibrarySource`, `ScanCallbacks`, `ParsedTrackMetadata`, `PlaybackOptions`, `AudioEngineEvents`, `AudioEngineApi` — drawn from design §5 + §3).
- Create: `src/services/CapabilityService.ts` (`detectCapabilities(): BrowserCapabilities` checking FLAC via `audio.canPlayType('audio/flac' | 'audio/x-flac' | 'audio/ogg; codecs="flac"')`, `window.AudioContext`, `window.showDirectoryPicker`, `input.webkitdirectory`, `matchMedia('(prefers-reduced-motion: reduce)')`). SSR-safe (`typeof window` guard).
- Create: `src/services/__tests__/CapabilityService.test.ts` (jsdom: stub `HTMLAudioElement.prototype.canPlayType` and assert each branch).
- **est:** 110 lines · **tests:** yes · **deps:** 2.1 · **TDD:** recommended

#### Task 3.2 — FileScanner
- Create: `src/services/FileScanner.ts` (class with `getCapabilities()`, `selectSource()` async returning `LibrarySource`, `scan(source, callbacks)` async generator yielding `FileRef` for `.flac` only).
- Primary path: `showDirectoryPicker()` + recursive `FileSystemDirectoryHandle.entries()`.
- Fallback path: hidden `<input type="file" multiple webkitdirectory accept=".flac,audio/flac">`; if `webkitdirectory` absent, plain multi-file input labelled as fallback.
- Filter by case-insensitive `.flac` extension; dedupe by `relativePath + size + lastModified`.
- Label source by display name, never fabricate an OS path (browser constraint).
- Create: `src/services/__tests__/FileScanner.test.ts` (mock `FileSystemDirectoryHandle` tree with nested `.flac` + `.mp3` + `.txt`; assert only `.flac` yielded, progress callbacks fired, dedupe works; assert fallback file-list shape from a stubbed `<input>`).
- **est:** 200 lines · **tests:** yes · **deps:** 3.1 · **TDD:** yes

### **PR-3b — MetadataService + ArtworkService**

- [x] **Task 3.3 — MetadataService** — complete (PR-3b)
- [x] **Task 3.4 — ArtworkService** — complete (PR-3b)

#### Task 3.3 — MetadataService
- Create: `src/services/MetadataService.ts` (`parse(fileRef): Promise<ParsedTrackMetadata>` wrapping `music-metadata`'s `parseBlob(file, { duration: true })`).
- Fallbacks per design §5: title ← tag.title ← filename stem; artists ← common.artists ← common.artist ← albumArtist ← `['Unknown Artist']`; album ← tag.album ← `'Unknown Album'`; duration ← format.duration ← `0`.
- Catch per-file errors and return a `{ error }` result so scan can continue and surface a per-track error in UI; do not throw from `scan`.
- Preserve only normalized fields + picture data needed by ArtworkService; discard raw parser output.
- Create: `src/services/__tests__/MetadataService.test.ts` (mock `music-metadata` module; assert fallback ordering for missing title/artist/album; assert error result on thrown parse).
- **est:** 150 lines · **tests:** yes · **deps:** 2.1, 2.2 · **TDD:** recommended

#### Task 3.4 — ArtworkService
- Create: `src/services/ArtworkService.ts` (`createArtworkRef(pictures, ownerId)`, `getFallback(ownerId)`, `revoke(ref)`, `revokeAll()`).
- Pick first front-cover picture else first available; create `Blob` → `createImageBitmap` (when available) → draw to canvas with **max edge 512px** → encode `image/webp` (fallback PNG) → `URL.createObjectURL` → revoke the original temp URL immediately → register via `objectUrlRegistry`.
- `revokeAll()` iterates registry and calls `URL.revokeObjectURL`; `clearLibrary` calls this.
- On any decode/downscale failure, return `getFallback(ownerId)` (`source: 'fallback'`, a data-URL placeholder) — never block ingestion.
- Create: `src/services/__tests__/ArtworkService.test.ts` (fallback path on bad image bytes; revokeAll revokes registered URLs; canvas resize cap respected — stub canvas in jsdom).
- **est:** 130 lines · **tests:** yes · **deps:** 2.2 · **TDD:** recommended

### **PR-3c — AudioEngine**

- [x] **Task 3.5 — AudioEngine (two-deck + Web Audio graph)** — complete (PR-3c)

#### Task 3.5 — AudioEngine (two-deck + Web Audio graph)
- Create: `src/services/AudioEngine.ts` implementing `AudioEngineApi` (design §3).
- Two deck objects (`deckA`, `deckB`): one `HTMLAudioElement`, one object URL, one `MediaElementAudioSourceNode` (created **at most once per element**), one `GainNode`.
- Graph: `MediaElementAudioSourceNode → deckGain → masterGain → AnalyserNode → destination`. Master gain owns volume/mute; deck gains own fades.
- Analyser settings: `fftSize=1024`, `smoothingTimeConstant=0.82`, `minDecibels=-85`, `maxDecibels=-10`.
- Crossfade: load next into inactive deck at gain 0, ramp with **equal-power curve** (`outgoingGain = cos(progress·π/2)`, `incomingGain = sin(progress·π/2)`) via rAF; clamp duration `[0, 12]` s and never exceed `min(currentRemaining, nextDuration||configuredSeconds)`; `0` → immediate switch.
- End-of-track scheduler: rAF/throttled media timer triggers `onEnded`-like resolve when `duration - currentTime ≤ crossfadeSeconds + lookahead`; respects repeat-one (restart, no advance).
- Monotonic playback token prevents stale async loads overwriting active deck on rapid next/prev.
- Lazy `AudioContext.resume()` only after user gesture (`initializeAfterGesture`).
- Object URL revocation on deck unload/replace/dispose; `dispose()` tears down listeners + nodes + context.
- Media events: `error → playbackState 'error'`, `waiting/stalled → 'buffering'`, `playing → 'playing'`, `ended → 'ended'`.
- Create: `src/services/__tests__/AudioEngine.test.ts` (mock `HTMLAudioElement` + `AudioContext`/nodes; assert play/crossfade token invalidation; assert seek clamping; assert `dispose` revokes URLs and disconnects nodes; assert gain ramps use equal-power at progress 0/0.5/1).
- **est:** 330 lines · **tests:** yes · **deps:** 3.1, 2.1 · **TDD:** yes for the gain/token logic
- **Note:** This is the highest-risk PR. If equal-power rAF scheduling proves brittle under jsdom, fall back to `linearRampToValueAtTime` for MVP and record the gap in `TRACKING.md`. Do not change the public `AudioEngineApi`.

---

## Phase 4 — Library UI

Three PRs. PR-4a (~270) library leaf controls + CSS; PR-4b (~340) grids + table; PR-4c (~140) LibraryWorkspace.

### **PR-4a — Library leaf UI + styles**

- [x] **Task 4.1 — SourcePicker / SearchBar / FilterBar** — complete (PR-4a)

#### Task 4.1 — SourcePicker / SearchBar / FilterBar
- Create: `src/features/library/components/SourcePicker.tsx` (shows current `sourceLabel` or empty state; "Select Source" button + "Rescan" button; surfaces capability fallback copy from CapabilityService).
- Create: `src/features/library/components/SearchBar.tsx` (controlled input bound to `searchQuery`; debounced commit is optional; clear button).
- Create: `src/features/library/components/FilterBar.tsx` (chips/toggles for `LibraryFilters`: genre, year range, etc.; per design §4 `LibraryFilters` shape).
- Create: `src/features/library/components/library.module.css` (shared grid/table/chip styles for the whole library feature).
- Create: `src/features/library/components/__tests__/SearchBar.test.ts`, `__tests__/FilterBar.test.ts` (render + onChange wiring).
- **est:** 270 lines · **tests:** yes · **deps:** 1.4, 2.7

### **PR-4b — Library grids + track table**

- [x] **Task 4.2 — ArtistGrid / AlbumGrid / TrackTable** — complete (PR-4b)

#### Task 4.2 — ArtistGrid / AlbumGrid / TrackTable
- Create: `src/features/library/components/ArtistGrid.tsx` (renders `ArtistSummary[]` as Cards; click → navigate).
- Create: `src/features/library/components/AlbumGrid.tsx` (renders `AlbumSummary[]` with `ArtworkImage size="medium"`; click → filter tracks by album).
- Create: `src/features/library/components/TrackTable.tsx` (renders `TrackViewModel[]`; columns title/artist/album/duration; row actions play / queue / add-to-playlist; highlights `selectedTrackId`; sort/view preference is the only local state).
- Each component reads props only — no direct store access (parent passes data + callbacks per design "Component Contracts").
- Create: `src/features/library/components/__tests__/TrackTable.test.ts` (renders rows; play callback fires with trackId; empty list shows EmptyState).
- **est:** 340 lines · **tests:** yes · **deps:** 4.1, 2.7

### **PR-4c — LibraryWorkspace**

- [x] **Task 4.3 — LibraryWorkspace** — complete (PR-4c)

#### Task 4.3 — LibraryWorkspace
- Create: `src/features/library/components/LibraryWorkspace.tsx` (orchestrates SourcePicker/SearchBar/FilterBar/grids/table based on `activeSection`; renders `StatusPanel` for `scanStatus` loading/empty/error/unsupported; local state limited to sort/view preference).
- Props exactly match `LibraryWorkspaceProps` from design §2 (no local copies of tracks/albums/artists).
- Create: `src/features/library/components/__tests__/LibraryWorkspace.test.ts` (smoke: renders empty state when `scanStatus='empty'`; renders grids when `scanStatus='complete'`).
- **est:** 140 lines · **tests:** yes · **deps:** 4.2, 1.4 · **TDD:** optional

---

## Phase 5 — Player UI

Three PRs. PR-5a (~310) leaf controls + CSS; PR-5b (~200) NowPlayingBar; PR-5c (~270) playerController + audioEngineBindings.

### **PR-5a — Player leaf controls**

- [x] **Task 5.1 — Transport / Seek / Volume / Crossfade / PlaybackRate controls + CSS** — complete (PR-5a)

#### Task 5.1 — Transport / Seek / Volume / Crossfade / PlaybackRate controls + CSS
- Create: `src/features/player/components/SeekBar.tsx` (CoreBar-style rail; local preview value during drag, commits via `onSeek` on pointer up; clamps to `durationSeconds`).
- Create: `src/features/player/components/VolumeControl.tsx` (rail 0–1; mute toggle).
- Create: `src/features/player/components/CrossfadeControl.tsx` (slider 0–12 s; `0` = off label).
- Create: `src/features/player/components/PlaybackRateControl.tsx` (clamp 0.5–2; presets 0.75/1/1.25/1.5/2).
- Create: `src/features/player/components/TransportControls.tsx` (prev/play-pause/next/shuffle/repeat buttons; repeat cycles `off → all → one`; disabled states when unsupported/no track).
- Create: `src/features/player/components/player.module.css` (CoreBar rail, button group, slider thumbs).
- Create: `src/features/player/components/__tests__/SeekBar.test.ts`, `__tests__/TransportControls.test.ts`.
- **est:** 310 lines · **tests:** yes · **deps:** 1.3, 2.5

### **PR-5b — NowPlayingBar**

- [x] **Task 5.2 — NowPlayingBar** — complete (PR-5b)

#### Task 5.2 — NowPlayingBar
- Create: `src/features/player/components/NowPlayingBar.tsx` with exact `NowPlayingBarProps` from design §2; composes ArtworkImage + track title/artist + TransportControls + SeekBar + VolumeControl + PlaybackRateControl + CrossfadeControl + a queue-toggle button + a `compatibilityMessage` slot.
- When `compatibility.flac === 'unsupported'` or `playbackState === 'unsupported'`, disable transport and show explicit incompatibility message (spec "Unsupported playback is explained"). No local state.
- Create: `src/features/player/components/__tests__/NowPlayingBar.test.ts` (renders with track; controls disabled when unsupported).
- **est:** 200 lines · **tests:** yes · **deps:** 5.1, 1.4 · **TDD:** recommended

### **PR-5c — playerController + audioEngineBindings**

- [x] **Task 5.3 — playerController (cross-store orchestration)** — complete (PR-5c)
- [x] **Task 5.4 — audioEngineBindings** — complete (PR-5c)

#### Task 5.3 — playerController (cross-store orchestration)
- Create: `src/features/player/playerController.ts` exposing: `playTrack(trackId)`, `playPlaylist(playlistId)`, `playQueueEntry(entryId)`, `togglePlayPause()`, `next()`, `previous()`, `seek(seconds)`, `setVolume`, `setMuted`, `setPlaybackRate`, `setRepeatMode`, `setShuffle`, `setCrossfadeSeconds`.
- Each function coordinates `queueStore` + `playerStore` + `AudioEngine` (injected singleton) without components touching audio nodes. `advance` resolution uses `queueStore.advance(repeatMode)`; pushes prior entry to history; calls `AudioEngine.crossfadeTo` when next track resolved, else `AudioEngine.stop()` and `playerStore.setPlaybackState('ended')`.
- Create: `src/features/player/__tests__/playerController.test.ts` (mock AudioEngine + stores; assert next/prev orchestration; assert repeat-one restarts; assert unsupported-flac path disables audio calls).
- **est:** 180 lines · **tests:** yes · **deps:** 3.5, 2.5, 2.6 · **TDD:** yes

#### Task 5.4 — audioEngineBindings
- Create: `src/features/player/audioEngineBindings.ts` (`useAudioEngine()` hook): lazily `initializeAfterGesture()` on first user gesture; subscribes AudioEngine callbacks to `playerStore` setters (`onStateChange`, `onTimeUpdate`, `onDurationChange`, `onEnded → playerController.next`, `onError`, `onAnalyserReady → setAnalyserReady`); returns `{ analyser }` for VisualizerPanel.
- Create: `src/features/player/__tests__/audioEngineBindings.test.ts` (assert callbacks wire to store updates; assert gesture gating).
- **est:** 90 lines · **tests:** yes · **deps:** 5.3, 3.5 · **TDD:** recommended

---

## Phase 6 — Playlist and Queue UI

Two PRs. PR-6a (~350) playlists UI; PR-6b (~270) queue UI.

### **PR-6a — Playlists UI**

- [x] **Task 6.1 — PlaylistList / PlaylistEditor / PlaylistWorkspace + CSS** — complete (PR-6a)

#### Task 6.1 — PlaylistList / PlaylistEditor / PlaylistWorkspace + CSS
- Create: `src/features/playlists/components/PlaylistList.tsx` (renders `PlaylistSummary[]`; create button; select highlights `selectedPlaylistId`).
- Create: `src/features/playlists/components/PlaylistEditor.tsx` (rename inline; add/remove/reorder tracks using `PlaylistWorkspace` callbacks; inline edit draft is the only local state).
- Create: `src/features/playlists/components/PlaylistWorkspace.tsx` (props match `PlaylistWorkspaceProps`; composes list + editor; "Play playlist" calls `onPlayPlaylist`).
- Create: `src/features/playlists/components/playlists.module.css`.
- Create: `src/features/playlists/components/__tests__/PlaylistWorkspace.test.ts` (create/rename/delete/add/remove/reorder callbacks fire; empty playlist renders EmptyState).
- **est:** 350 lines · **tests:** yes · **deps:** 4.2, 2.7

### **PR-6b — Queue UI**

- [x] **Task 6.2 — QueuePanel / QueueList + CSS** — complete (PR-6b)

#### Task 6.2 — QueuePanel / QueueList + CSS
- Create: `src/features/queue/components/QueueList.tsx` (renders `QueueItemViewModel[]` with reorder via drag or up/down buttons; click → `onPlayItem`; remove button; current cursor highlighted).
- Create: `src/features/queue/components/QueuePanel.tsx` (props match `QueuePanelProps`; renders history + upcoming sections; `visible` toggles via parent; clear + close buttons).
- Create: `src/features/queue/components/queue.module.css`.
- Create: `src/features/queue/components/__tests__/QueuePanel.test.ts` (reorder callback; clear empties list; history renders separately).
- **est:** 270 lines · **tests:** yes · **deps:** 4.2, 2.7

---

## Phase 7 — Visualizer

Single PR (~230 lines).

### **PR-7 — VisualizerPanel + math**

- [x] **Task 7.1 — visualizerMath + VisualizerPanel** — complete (PR-7)

#### Task 7.1 — visualizerMath + VisualizerPanel
- Create: `src/features/player/visualizerMath.ts` (`mapFrequencyToBars(data: Uint8Array, barCount: number): number[]` — log/linear bucketing to 26 bars; `idleBars(barCount)` deterministic low-height values for paused/unavailable/reduced-motion).
- Create: `src/features/player/components/VisualizerPanel.tsx` (`VisualizerPanelProps { analyser; playbackState; reducedMotion; barCount?=26 }`).
  - Creates 26 bar `<div>`s once; writes `style.height` (or `transform: scaleY`) directly via refs inside a `requestAnimationFrame` loop. **No per-frame React state updates.**
  - Reads analyser `getByteFrequencyData` into a reusable `Uint8Array`.
  - Stops rAF when `playbackState !== 'playing'`, `reducedMotion === true`, or `document.visibilityState === 'hidden'`; renders static idle bars otherwise.
  - Cyan-to-dark-cyan gradient (matches `Cava.svelte`).
- Create: `src/features/player/components/__tests__/VisualizerPanel.test.ts` (renders 26 bars; renders idle bars when analyser null / reducedMotion true; no rAF scheduled when paused).
- **est:** 230 lines · **tests:** yes · **deps:** 5.4 · **TDD:** recommended for `visualizerMath`

---

## Phase 8 — App Assembly and Integration

Two PRs. PR-8a (~280) navigation + app shell primitives; PR-8b (~260) useAppController + App assembly.

### **PR-8a — Navigation + app shell**

- [x] **Task 8.1 — NavigationSidebar + AppShell + MainWorkspace** — complete (PR-8a)

#### Task 8.1 — NavigationSidebar + AppShell + MainWorkspace
- Create: `src/components/navigation/NavigationSidebar.tsx` (props match `NavigationSidebarProps`; renders AppSection links, playlist list, scan status badge, source label, rescan button; no local state).
- Create: `src/components/navigation/NavigationSidebar.module.css`.
- Create: `src/app/AppShell.tsx` (CSS grid shell: sidebar | main | queue | player; wraps children; uses `layout.css` primitives).
- Create: `src/app/AppShell.module.css`.
- Create: `src/app/MainWorkspace.tsx` (switches between LibraryWorkspace and PlaylistWorkspace by active section; passes through props).
- Create: `src/components/navigation/__tests__/NavigationSidebar.test.ts`, `src/app/__tests__/AppShell.test.ts` (smoke renders).
- **est:** 280 lines · **tests:** yes · **deps:** 6.1, 1.2

### **PR-8b — useAppController + App assembly**

- [x] **Task 8.2 — useAppController hook** — complete (PR-8b)
- [x] **Task 8.3 — App.tsx assembly** — complete (PR-8b)

#### Task 8.2 — useAppController hook
- Create: `src/app/useAppController.ts` (the single wiring point between stores/selectors and component props):
  - Selects library/player/queue state via selectors.
  - Builds the full prop bags for NavigationSidebar, LibraryWorkspace, PlaylistWorkspace, QueuePanel, NowPlayingBar, VisualizerPanel (analyser from `useAudioEngine()`).
  - Binds all callbacks to `playerController.*`, `libraryStore.*`, `queueStore.*`.
  - Computes `reducedMotion` via `CapabilityService` (re-evaluated on `matchMedia` change).
- Create: `src/app/__tests__/useAppController.test.ts` (assert prop bags shape; assert callbacks dispatch correct store actions with mocks).
- **est:** 160 lines · **tests:** yes · **deps:** 8.1, 7.1, 5.4 · **TDD:** recommended

#### Task 8.3 — App.tsx assembly
- Modify: `src/App.tsx` (replace Phase 0 placeholder). Must render only:
  ```tsx
  <CrtFrame>
    <AppShell>
      <NavigationSidebar {...navProps} />
      <MainWorkspace {...workspaceProps} />
      <QueuePanel {...queueProps} />
      <NowPlayingBar {...playerProps} />
      {/* VisualizerPanel mounted inside NowPlayingBar or AppShell per design hierarchy */}
    </AppShell>
  </CrtFrame>
  ```
- All data/callbacks come from `useAppController()`. `App.tsx` MUST contain no scan, decode, or playback logic (spec "App remains thin").
- Create: `src/__tests__/App.test.tsx` (smoke: renders with empty library; NowPlayingBar shows idle state; no console errors).
- **est:** 100 lines · **tests:** yes · **deps:** 8.2

---

## Phase 9 — TRACKING.md and Final Integration Validation

Single PR (~200 lines). This is the closeout.

### **PR-9 — Tracking artifact + integration validation**

#### Task 9.1 — TRACKING.md
- Create: `TRACKING.md` with sections: **Delivered** (per-phase checklist mirroring these tasks), **Pending** (any deferred items, e.g. equal-power crossfade if PR-3c fell back to linear ramp), **Known Risks** (FLAC browser support, music-metadata bundling, large-library perf), **Manual Validation Checklist** (the 5 manual checks from design §"Tests and Validation Plan").
- **est:** 50 lines · **tests:** no · **deps:** 8.3

#### Task 9.2 — Integration test suite
- Create: `src/__tests__/integration/library-to-playback.test.tsx` (full flow: stub FileScanner → scan → library renders → play track → playerStore + queueStore update → NowPlayingBar shows playing state). Uses mocked AudioEngine.
- Create: `src/__tests__/integration/playlist-seeds-queue.test.tsx` (create playlist → play playlist → queue seeded in playlist order → playlist still editable).
- Create: `src/__tests__/integration/visualizer-idle.test.tsx` (paused → idle bars; playing with stubbed analyser → bars updated via DOM).
- **est:** 150 lines · **tests:** yes · **deps:** 9.1

#### Task 9.3 — Final build/typecheck/test sweep
- Run: `npm run typecheck && npm test --run && npm run build`.
- Verify `dist/` builds, no TS errors, all unit + integration tests pass.
- Update `TRACKING.md` "Delivered" with the final pass results.
- **est:** 10 lines (doc edits) · **tests:** n/a · **deps:** 9.2

---

## Per-PR Workload Summary

| PR | Phase | Files (new/modified) | Est. lines | Over budget? | Notes |
|----|-------|----------------------|------------|--------------|-------|
| PR-0 | 0 | 8 | ~135 | No | Scaffold + test harness |
| PR-1a | 1 | 9 | ~285 | No | Tokens + CRT |
| PR-1b | 1 | 7 | ~280 | No | Common components |
| PR-2a | 2 | 10 | ~250 | No | Types + utils |
| PR-2b | 2 | 3 | ~340 | No | libraryStore + tests |
| PR-2c | 2 | 4 | ~360 | Borderline | player + queue stores |
| PR-2d | 2 | 6 | ~200 | No | Selectors |
| PR-3a | 3 | 4 | ~310 | No | Capability + FileScanner |
| PR-3b | 3 | 4 | ~280 | No | Metadata + Artwork |
| PR-3c | 3 | 2 | ~330 | Borderline | AudioEngine (highest risk) |
| PR-4a | 4 | 5 | ~270 | No | Library leaf UI |
| PR-4b | 4 | 4 | ~340 | No | Grids + table |
| PR-4c | 4 | 2 | ~140 | No | LibraryWorkspace |
| PR-5a | 5 | 7 | ~310 | No | Player leaf controls |
| PR-5b | 5 | 2 | ~200 | No | NowPlayingBar |
| PR-5c | 5 | 4 | ~270 | No | Controller + bindings |
| PR-6a | 6 | 5 | ~350 | Borderline | Playlists UI |
| PR-6b | 6 | 4 | ~270 | No | Queue UI |
| PR-7 | 7 | 3 | ~230 | No | Visualizer |
| PR-8a | 8 | 6 | ~280 | No | Navigation + shell |
| PR-8b | 8 | 4 | ~260 | No | Controller + App |
| PR-9 | 9 | 5 | ~210 | No | Tracking + integration |
| **Total** | | **~62 files** | **~5,475** | | 19 stacked PRs |

Borderline PRs (2c, 3c, 6a) sit within ±10% of the 400-line budget. Reviewers should watch test-file bloat; if a co-located test pushes a PR over 400, split the test file into its own follow-up PR within the same phase rather than trimming coverage.

## Test Strategy

- **Unit (mandatory):** stores, selectors, services, utils, visualizerMath, playerController.
- **Component smoke (lighter):** render + key callback wiring for presentational components.
- **Integration (Phase 9):** library→playback, playlist→queue, visualizer idle/active flows with mocked AudioEngine.
- **Manual (logged in TRACKING.md):** real Chromium `showDirectoryPicker` scan; fallback file input; unsupported-FLAC browser; reduced-motion OS pref; crossfade at 0 / short / clamped max.
- **Strict TDD is OFF** (`config.yaml`), but tasks tagged `TDD: yes/recommended` (pure logic) should still be written RED-first where cheap.

## Verification Commands (run before each PR)

```bash
npm install              # PR-0 only; otherwise deps are stable
npm run typecheck        # tsc --noEmit, strict + noUncheckedIndexedAccess
npm test --run           # vitest, jsdom, globals
npm run build            # vite build, target es2022
```

## Rollback

Each PR is independently revertable (stacked chain). Full rollback = revert PR-0…PR-9 and restore pre-change repo state. Feature-specific deps (`zustand`, `music-metadata`) and CRT styling additions can be reverted independently. No migrations, no backend, no data to recover.
