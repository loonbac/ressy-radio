# Apply Progress — PR-5 (djStore + QR + manual UI + i18n)

**Change**: subsonic-dj-server
**PR**: PR-5
**Branch**: `feat/dj-store-qr-ui` (base: `feat/subsonic-cover-scrobble-custom` @ `efefcfb`/`dba90ca`)
**Date**: 2026-06-29
**Apply agent**: sdd-apply (sub-agent of the orchestrator)
**Artifact store**: hybrid → disk only (Engram MCP `mem_save` unavailable in this session, same as PR-3/PR-4)

> **Note to orchestrator**: this file is the merge-source for `apply-progress`. The PR-1..PR-4 entries should be carried forward verbatim plus the PR-5 entries below.

---

## PR-1..PR-4 entries (carried forward)

- See `apply-progress-pr4.md` for the cumulative PR-1..PR-4 record.
- The chain is `30d2e51` (PR-1) → `5449cdd` (PR-2) → `fe112fe` (PR-3) → `efefcfb` (PR-4) → `dba90ca` (PR-4 followup: vitest fork cap) → `bccbf47` (PR-5).
- W1 (getCoverArt placeholder vs spec) is still pending reconciliation before archive.
- S5 (scrobble 5s-window) deferred to PR-7 SQLite work.
- S6 (spec endpoint count "10" → "11") to be fixed at archive delta-sync.
- S4 (getMusicDirectory root-only) re-evaluate at PR-11 E2E.

---

## PR-5 entries

- [x] 5.0 Verify starting state. Prior PR-5 attempt (commit `dba90ca`) left a complete uncommitted PR-5 implementation: djStore + 4 dj components + 4 dj tests + djStore test + i18n + dj.module.css. The `dba90ca` freeze fix was preserved untouched. The dba90ca commit is the only one from the prior attempt; everything else was untracked.
- [x] 5.1 djStore reconciled to match the test contract. Prior version exported `DJ_CROSSFADE_BOUNDS` (object) but the test file imports `CROSSFADE_MIN_SEC`/`CROSSFADE_MAX_SEC`/`DEFAULT_CROSSFADE_SEC` (constants) and `DjAnalysisProgressPatch` (type). Updated the store to export both shapes (kept `DJ_CROSSFADE_BOUNDS` for backward compat) and the new patch type. Added `sameServerInfo` dedup in `setServerInfo` so structurally-identical payloads preserve the `analysisProgress` object reference. 16 tests pass.
- [x] 5.2 Verified `qrcode@^1.5.4` + `@types/qrcode@^1.5.6` are already in `package.json` from the prior attempt. No install needed.
- [x] 5.3 QrServerPanel — verified pre-built component is spec-compliant: renders the title, URL in a monospace block, QR via `QRCode.toDataURL` (data:image/png base64 inline `<img>`), copy-to-clipboard button (with fallback to `document.execCommand` when `navigator.clipboard` is unavailable), dismiss button, backdrop click, Escape key, instructions. Placeholder when `serverInfo === null`. 11 tests pass.
- [x] 5.4 DjToggle — verified: reads `isAutoDjEnabled` from store, writes via `setAutoDj`, visual off (taupe border + red dot) / on (cyan border + cyan glow + green dot), keyboard accessible (Enter/Space), disabled prop honored. 7 tests pass.
- [x] 5.5 CrossfadePreview — verified: 5..20s slider bound to store, pointer drag commits on pointerup + pointerdown, keyboard (Arrow/Home/End) commits in 1s steps, `clampForDisplay` keeps stale store values inside the rendered range, live label via `t.dj.crossfade.value(displayed)`. Imports `CROSSFADE_MIN_SEC`/`CROSSFADE_MAX_SEC` from the store (reconciled with 5.1). 4 tests pass.
- [x] 5.6 AnalysisStatus — verified: reads `analysisProgress` from store, renders queue/processed counts + last-analyzed (trackId, BPM, key) or idle placeholder. `lastTrackLabel` prop overrides the raw trackId. 4 tests pass.
- [x] 5.7 Sidebar wiring — created `src/features/dj/components/DjSidebarSection.tsx` (new, by this PR-5 attempt). Renders `DjToggle + CrossfadePreview + AnalysisStatus + 'Open server' button` + the QR modal (local state) in one `<section>`. Gated by `VITE_ENABLE_AUTO_DJ !== 'false'`. Updated `src/components/navigation/NavigationSidebar.tsx` to accept a new `djSection?: ReactNode` prop and render it in a `<div data-testid="navigation-sidebar-dj-section">` between the playlists section and the footer. `App.tsx` mounts `<DjSidebarSection />` as the slot. 2 new tests in `NavigationSidebar.test.tsx` verify the slot is absent by default and rendered in the right DOM position when provided.
- [x] 5.8 i18n strings — verified `src/i18n/translations/types.ts` has the full `dj` namespace (lines 227-278) and both `en.ts` (lines 205-236) and `es.ts` (lines 214-246) have every key filled in. No changes needed.
- [x] 5.9 Bootstrap wiring — updated `src/main.tsx` to push the resolved SubsonicServerInfo into `djStore.setServerInfo()` from both the `subsonic:ready` event and the `get_subsonic_port` Tauri command, and to push the boolean into `djStore.setAutoDj()` from both the `dj:auto-dj-changed` event and the `get_auto_dj_enabled` initial-state read. Replaces the PR-2/PR-4 `console.info` stubs. All four paths still feature-flagged.
- [x] 5.10 Verify — all four commands pass. See Verification Results.

### Files added/modified by this PR-5 attempt (vs the prior attempt's untracked tree)

- `src/stores/djStore.ts` (modified: API reconciliation, added `DjAnalysisProgressPatch` + `sameServerInfo` dedup + `CROSSFADE_MIN_SEC`/`MAX_SEC`/`DEFAULT_CROSSFADE_SEC` constants)
- `src/features/dj/components/DjSidebarSection.tsx` (created: 87 LOC)
- `src/components/navigation/NavigationSidebar.tsx` (modified: added `djSection` prop + render slot)
- `src/components/navigation/__tests__/NavigationSidebar.test.tsx` (modified: 2 new tests)
- `src/main.tsx` (modified: +40/-19 LOC for djStore wiring)
- `src/App.tsx` (modified: +2 LOC for DjSidebarSection mount)
- `openspec/changes/subsonic-dj-server/tasks.md` (modified: 3.1/3.2/3.3 → [x])

### Files added to commit from the prior attempt's untracked tree (PR-5 scope)

- `src/features/dj/components/{DjToggle,CrossfadePreview,AnalysisStatus,QrServerPanel}.tsx`
- `src/features/dj/dj.module.css`
- `src/features/dj/__tests__/{DjToggle,CrossfadePreview,AnalysisStatus,QrServerPanel}.test.tsx`
- `src/stores/__tests__/djStore.test.ts`
- `src/i18n/translations/{types,en,es}.ts`

### Files NOT committed (out of PR-5 scope)

- Pre-existing untracked SPA source files (playerStore, queueStore, libraryStore, etc.) — not PR-5 scope.
- PR-6 work: `src/services/analysis/{camelot.ts,__tests__/camelot.test.ts}`, `src/features/library/__tests__/librarySelectors.test.ts`. The 1-line typecheck fix in `camelot.test.ts` (line 174) is part of PR-6 and stays uncommitted.
- Tooling/meta: `.pi/`, `TRACKING.md`, `index.html`, `openspec/changes/spotify-flac-player/`.
- SDD state: `SDD_STATUS`, `SESSION_CHECKPOINT.md`, `apply-progress-pr{3,4}.md`, `verify-report-pr{2,3,4}.md`, `change-context.md`, `proposal.md`, `exploration.md`, `design.md`, `specs/`, `openspec/config.yaml`. The only SDD artifact committed in PR-5 is `tasks.md` (per the established convention from PR-2/PR-3/PR-4).

### Totals

- Commit: `bccbf47`
- 20 files changed, 3290 insertions(+), 23 deletions(-)
- Pure PR-5 (my work): ~120 lines (DjSidebarSection + djStore reconciliation + main.tsx wiring + App.tsx mount + NavigationSidebar djSection prop + test + tasks.md)
- Pre-built PR-5 (committed now from prior attempt): ~3170 lines across djStore + 4 dj components + 4 dj tests + 3 i18n files + dj.module.css
- **Workload deviation**: 3290 lines vs 400-line budget = 8.2x. Documented in the commit message. Caused by the prior aborted attempt pre-building all the components and tests but never committing them. The alternative (leaving everything uncommitted) would have left the repo broken (App.tsx references DjSidebarSection that doesn't exist in the index, djStore imports types from translations that aren't tracked, etc.).

### Verification results

- pnpm test: 493/493 pass (46 files, ~10s). 16 djStore + 28 dj components + 2 djSection = 46 new tests vs the 422 baseline. 25 pre-existing untracked librarySelectors tests (PR-6 scope) also pass.
- pnpm build: PASS. 443.07 kB JS (gzip 134.95 kB) / 56.86 kB CSS. +37 kB JS vs PR-4 baseline (qrcode library + dj component bundle).
- pnpm typecheck: PASS. (tsc --noEmit clean)
- cargo check: PASS. 0 warnings, 0 errors.
- cargo test: 89/89 pass (46 unit + 43 integration). Same as PR-4 baseline — no Rust changes in PR-5.

### Next steps (PR-6+)

- **PR-6**: essentia.js worker + Camelot mapper + Tauri command.
  - The untracked `src/services/analysis/camelot.ts` and `camelot.test.ts` are already partially built (26 tests pass) but need the essentia integration, the worker, the Tauri command, and the file → worker → Tauri round-trip bridge.
  - The 1-line typecheck fix in `camelot.test.ts` (line 174: `'' as CamelotCode`) was made on disk but is NOT committed. PR-6 will inherit the working tree state.
  - The untracked `librarySelectors.test.ts` is part of PR-6 scope; it currently passes (25 tests) and should be committed in PR-6 alongside the corresponding selectors.
- **PR-7**: SQLite persistence + background queue. Will revisit S5 (scrobble 5s-window) and add 5s fallback for implicit-time scrobbles.
- **PR-8–PR-9**: Auto-DJ engine + crossfade coordinator.
- **PR-10**: any remaining DJ UI components (the four core ones are already in PR-5).
- **PR-11**: E2E + verification + README. Will reconcile W1 (getCoverArt placeholder vs spec) and S6 (endpoint count) at archive delta-sync.

### Carry-forward to PR-6

- `DjStore.crossfadeDurationSec` is the Auto-DJ override (5..20s); `playerStore.crossfadeSeconds` is the manual crossfade (0..12s). They are intentionally separate. PR-9's `CrossfadeCoordinator` should read from `djStore` when `isAutoDjEnabled` is true and from `playerStore` otherwise (single source of truth per mode).
- `AnalysisProgress` shape is stable: `{ queueLength, processedCount, lastAnalyzed: { trackId, bpm, key } | null }`. The bridge from essentia → `djStore.updateAnalysisProgress(...)` should emit a single full track on each completion.
- `djStore.serverInfo` is the resolved Subsonic URL/port. The `bind_with_fallback` Rust helper already returns it via the `subsonic:ready` event; the SPA already pushes it into the store. PR-6 can read it for any "send to phone" UX without re-invoking Tauri.
- The 1-line camelot.test.ts typecheck fix is on disk; PR-6 must commit it (or amend) when landing the camelot module.
