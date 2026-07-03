# Visual Audit — spotify-flac-player

## Status: FAIL — concrete visual rendering blockers found

User symptom investigated: **“se ve fatal, no se entiende nada”** against the running app at `http://localhost:5173/`.

This audit is diagnosis only. No source fixes were applied.

## Executive summary

The page is not failing because React fails to mount; it renders and the build/test suite is green. The primary readability failures are CSS/layout integration bugs:

1. **Desktop CSS grid area declaration is invalid**: `AppShell.module.css` assigns a `grid-template` shorthand value to `grid-template-areas`, so the named grid areas can be ignored by the browser on desktop.
2. **Hidden queue still reserves a 22rem desktop column**: `App.tsx` always passes a `<QueuePanel />` element to `AppShell`; `QueuePanel` then returns `null`, but `AppShell` only collapses the slot when the prop itself is `null`/`undefined`/`false`.
3. **Player row can clip the now-playing controls**: the shell reserves `6.5rem + 2rem`, but the now-playing bar is content-box `min-height: 6.5rem` plus padding/border, and the player slot has `overflow: hidden`.
4. **Initial main workspace is a weak empty state and the primary source buttons are no-ops**: the user starts at `scanStatus='idle'`, sees source prompts, but clicking Select Source/Rescan is wired to placeholder no-op callbacks.
5. **CRT overlay is visually heavy at the edges**: scanlines/vignette are above all content. It is not the only cause, but it compounds the dark/low-contrast UI, especially on side/bottom surfaces.

## Hypothesis-by-hypothesis findings

### 1. CRT overlay making content invisible — PARTIALLY CONFIRMED contributor

**Evidence**
- `src/components/crt/crt.module.css:11-17` makes `.overlay` `position: fixed`, full viewport, `z-index: 100`, and `pointer-events: none`.
- `src/components/crt/crt.module.css:23-45` paints black scanlines and a black radial vignette over the whole app.
- `src/styles/tokens.css:30-32` sets `--crt-scanline-opacity: 0.18`, `--crt-vignette-opacity: 0.55`, `--crt-flicker-opacity: 0.05`.
- `src/components/crt/crt.module.css:49-57` adds a black `.flicker` layer at `z-index: 101`, but `src/styles/motion.css` is not imported by `global.css` (`src/styles/global.css:5-7` explicitly says motion is not imported there), so the `crt-flicker` keyframes may not actually be available in production CSS.

**Why this hurts readability**
- The overlay is above every app surface. `pointer-events: none` prevents click blocking, but not visual darkening.
- A 55% black vignette at viewport edges sits directly over the sidebar, queue gutter, and now-playing bar edges, where much of the UI already uses muted taupe text.
- This is a contributor, not the root collapse: center content should still be readable if the shell layout were valid.

**Concrete fix**
- Reduce the defaults, e.g. `--crt-scanline-opacity: 0.08–0.12`, `--crt-vignette-opacity: 0.25–0.35`.
- Import `src/styles/motion.css` once (or define `@keyframes crt-flicker` inside `crt.module.css`) if flicker is intended.
- Consider applying vignette only to a pseudo-layer with softer edge stops, or disable it on narrow/low-contrast surfaces.

### 2. Empty main content area — CONFIRMED UX/rendering problem

**Evidence**
- `src/app/useAppController.ts:211` initializes `activeSection` as `'library'`.
- The library store starts in `scanStatus='idle'`; `LibraryWorkspace` treats idle/selecting/empty as the empty prompt path at `src/features/library/components/LibraryWorkspace.tsx:161-181`.
- The user sees a top `SourcePicker` (`LibraryWorkspace.tsx:135-145`) plus an `EmptyState` with “Select a folder to get started” (`LibraryWorkspace.tsx:164-180`).
- The empty-state wrapper only has `justify-content: center` and `padding` (`src/features/library/components/library.module.css:717-720`); it does not fill the available main area.
- Most importantly, `onSelectSource` and `onRescan` are placeholders: `src/app/useAppController.ts:173-181`, wired into nav at `336-337` and library at `371-372`.

**Why this hurts readability**
- The main area is mostly black empty space after the source card, so the first screen looks unfinished.
- Clicking the obvious “Select Source” button changes nothing, reinforcing the impression that the UI is broken.

**Concrete fix**
- Wire `onSelectSource` / `onRescan` to the real library scanning flow.
- Make `.workspaceEmpty` fill the remaining main area, e.g. `flex: 1; align-items: center; min-height: 16rem;`.
- Add clearer idle copy such as “No library loaded yet” plus a primary CTA.

### 3. Font not loading — NOT confirmed as the breakage

**Evidence**
- `index.html:6-11` loads JetBrains Mono from Google Fonts with `display=swap`.
- `src/styles/tokens.css:27` defines `--font-mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace`.
- `src/styles/global.css:19-24` applies `font-family: var(--font-mono)` to `html, body`.

**Why this is not the main issue**
- If Google Fonts is blocked/offline, the fallback chain still renders a monospace font.
- The visual bugs above remain regardless of font availability.

**Concrete fix**
- Optional: self-host JetBrains Mono if offline/local reliability is required. Not a blocker for readability.

### 4. Layout collapse — CONFIRMED CRITICAL

#### Bug 4.1 — Invalid desktop grid template

**Evidence**
- `src/styles/layout.css:21-25` defines `--shell-grid` as a full `grid-template` shorthand: quoted areas, row sizes, slash, and column sizes.
- `src/app/AppShell.module.css:21` consumes that value with `grid-template-areas: var(--shell-grid);`.
- `grid-template-areas` accepts only area strings/`none`, not row tracks and `/` column tracks.

**Why this makes the page unreadable**
- On desktop, the browser can reject the named-area declaration, so children with `grid-area: sidebar/main/queue/player` (`AppShell.module.css:40-78`) are not guaranteed to land in the intended regions.
- This can produce overlapping or auto-placed shell sections even though React rendered them correctly.

**Concrete fix**
- Either change `AppShell.module.css:21` to `grid-template: var(--shell-grid);` and remove duplicate row/column declarations, or change `--shell-grid` to contain only:
  ```css
  'sidebar main queue'
  'player player player'
  ```
  and keep rows/columns separately.

#### Bug 4.2 — Queue is visually hidden but still reserves space

**Evidence**
- `src/App.tsx:89` always passes `queue={<QueuePanel {...queueProps} />}`.
- `src/features/queue/components/QueuePanel.tsx:69` returns `null` when `visible` is false.
- `src/app/AppShell.tsx:45-73` collapses the queue only when the `queue` prop itself is `null`/`undefined`/`false`, not when a child component returns `null`.
- `src/app/AppShell.module.css:23-26` reserves a third desktop column up to `22rem`; `.queue` also paints a dark card background/border at `60-67`.

**Why this makes the page unreadable**
- Initial desktop render includes an empty right gutter/queue column, shrinking the main content and making the page look broken or unfinished.

**Concrete fix**
- In `App.tsx`, pass `queue={queueProps.visible ? <QueuePanel {...queueProps} /> : null}`.
- Alternatively, let `AppShell` accept a `queueVisible` prop and collapse from that explicit state.

#### Bug 4.3 — Player slot can clip now-playing controls

**Evidence**
- `src/app/AppShell.module.css:22` reserves `calc(var(--shell-player-height) + 2rem)` for the player row.
- `src/app/AppShell.module.css:69-78` makes `.player` a flex column with `overflow: hidden`.
- `src/features/player/components/player.module.css:405-414` sets `.nowPlayingBar` `min-height: var(--shell-player-height)` plus `padding: 0.5rem 1rem` and a border, without `box-sizing: border-box`.
- `src/features/player/components/player.module.css:623-630` makes the visualizer `height: 2rem`.

**Why this makes the page unreadable**
- The reserved row is ~8.5rem, but visualizer (2rem) + now-playing content-box minimum (6.5rem + padding/border) can exceed that. Because `.player` has `overflow: hidden`, bottom controls/text can be clipped.

**Concrete fix**
- Add `box-sizing: border-box` to `.nowPlayingBar`, or change its `min-height` to account for padding.
- Alternatively increase the player row calculation, but box-sizing is the cleaner fix.

### 5. useAppController wiring — CONFIRMED no undefined crash, but important no-op actions

**Evidence**
- Prop bags are built and non-null (`src/app/useAppController.ts:327-535`).
- Current track resolution safely returns `undefined` when no track is loaded (`318-321`).
- But source and rescan are no-ops (`173-181`, `336-337`, `371-372`), and queue-add is a no-op (`178-183`, `370`).

**Why this hurts readability**
- The UI renders enough controls to invite interaction, but the first and most important interaction (Select Source) visibly does nothing. That makes the idle screen feel broken.

**Concrete fix**
- Wire `onSelectSource` / `onRescan` to `libraryStore` scan actions/services.
- Wire `onQueueTrack` to `queueStore.enqueue([trackId])` once library tracks exist.

### 6. Visualizer rendering empty — NOT confirmed as standalone bug

**Evidence**
- `src/features/player/components/VisualizerPanel.tsx:36` defaults to 26 bars.
- Bars render in JSX at `156-174`, each with initial `height: 2px`.
- When idle/no analyser, `VisualizerPanel.tsx:93-103` writes deterministic idle heights.
- `src/features/player/visualizerMath.ts:66-69` returns values around 0.05–0.15; with `MAX_BAR_HEIGHT_PX = 60` (`VisualizerPanel.tsx:37`), bars are roughly 3–9px high.
- `src/features/player/components/player.module.css:623-650` gives the row visible height and cyan/dark-cyan bars.

**Why it may still look poor**
- The visualizer itself is not empty, but it lives inside the clipped player slot described in Bug 4.3.

**Concrete fix**
- Fix player row sizing/box-sizing first. Optionally make idle bars more visible, e.g. minimum 4px or idle range 0.12–0.25.

### 7. NowPlayingBar readability — PARTIALLY CONFIRMED

**Evidence**
- `src/features/player/components/NowPlayingBar.tsx:128-134` renders “No track selected”.
- Idle text uses `.nowPlayingIdle` and `.idleLabel`; CSS at `src/features/player/components/player.module.css:532-544` colors it taupe (`--color-taupe`).
- Taupe is `#564f55` (`src/styles/tokens.css:14`) against `#0e0c10` card background (`tokens.css:22`), then darkened by the CRT overlay.

**Why this hurts readability**
- The message exists, but it is deliberately muted and can be low contrast after scanlines/vignette.
- If Bug 4.3 clips the player row, the bottom bar may be physically cut off.

**Concrete fix**
- Use beige for the text and cyan only for the note icon, or add a stronger idle panel border/label.
- Fix `.nowPlayingBar` box-sizing/player row clipping.

## Validation commands run

| Command | Result | Notes |
| --- | --- | --- |
| `curl -s http://localhost:5173/ \| sed -n '1,80p'` | Passed | Dev server serves Vite HTML and Google Fonts link. |
| `npm run typecheck` | Passed | `tsc --noEmit`, no errors. |
| `npm test --run` | Passed with warning | 39 files / 411 tests passed. React emitted an existing `act(...)` warning in `src/__tests__/integration/library-to-playback.test.tsx`. |
| `npm run build` | Passed | 84 modules transformed; CSS and JS bundles emitted. |
| `firefox --headless --screenshot ...` | Inconclusive | Could not capture screenshot in this environment due an existing/unresponsive Firefox profile, then a temp-profile run timed out. |
| `grep -RIn '^\s*- \[ \]' openspec/changes/spotify-flac-player/tasks.md` | Passed | No unchecked implementation task markers found. |

## Exact blockers

- **CRITICAL:** Invalid desktop grid declaration (`layout.css:21-25` + `AppShell.module.css:21`) can break named-area placement.
- **CRITICAL:** Hidden queue still reserves a 22rem desktop column (`App.tsx:89`, `QueuePanel.tsx:69`, `AppShell.tsx:45-73`).
- **CRITICAL:** Player slot can clip now-playing controls (`AppShell.module.css:22,69-78`, `player.module.css:405-414,623-630`).
- **MAJOR:** Source selection/rescan buttons are no-ops (`useAppController.ts:173-181,336-337,371-372`).
- **MAJOR:** Idle state is visually weak and does not fill/anchor the main workspace (`LibraryWorkspace.tsx:161-181`, `library.module.css:717-720`).
- **MINOR/CONTRIBUTOR:** CRT overlay opacity is likely too heavy at edges (`crt.module.css:11-45`, `tokens.css:30-32`).
- **MINOR/CONTRIBUTOR:** NowPlaying idle text uses muted taupe and can be too low contrast after overlay (`NowPlayingBar.tsx:128-134`, `player.module.css:532-544`).

## Recommended fix order

1. Fix grid declaration (`grid-template` vs `grid-template-areas`).
2. Collapse queue slot when hidden by passing `null` from `App.tsx`.
3. Fix player row/now-playing box sizing to prevent clipping.
4. Wire source selection/rescan actions or make the idle state explicitly non-interactive until implemented.
5. Improve idle empty-state positioning and now-playing contrast.
6. Tune CRT overlay opacity after layout is stable.
