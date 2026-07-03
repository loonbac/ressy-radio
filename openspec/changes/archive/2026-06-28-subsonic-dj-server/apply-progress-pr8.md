# Apply Progress — PR-8 (AutoDjEngine: BpmFilter + Camelot scorer + fallback heuristic)

**Change**: subsonic-dj-server
**PR**: PR-8 (AutoDjEngine: BpmFilter + Camelot scorer + fallback heuristic)
**Mode**: Standard
**Branch**: `feat/auto-dj-engine` (base: `feat/sqlite-queue` @ `431167d` / merge `da237d1`)
**Date**: 2026-06-29
**Apply agent**: sdd-apply (sub-agent of the orchestrator)
**Artifact store**: hybrid → disk only (Engram MCP `mem_save` unavailable in sub-agent)

---

## Anti-freeze compliance

- Commands run sequentially: yes — every heavy step was a separate `bash` call.
- Time-boxed: yes — `timeout 600000` (10 min) on every `pnpm` + `cargo` command.
- Output redirected: yes — every command piped through `tee /tmp/pr8-*.log | tail -N`.
- Memory `free -h` checked before starting (15 Gi available, well above the 4 Gi floor).
- Vitest fork cap (commit `dba90ca`, `maxForks: 4`) untouched.
- No parallel heavy commands; no infinite loops; no recursive walks at runtime.
- One process at a time across all the verification steps.

---

## PR-1..PR-7 entries (carried forward)

- See `apply-progress-pr7.md` for the cumulative PR-1..PR-7 record.
- Chain: `30d2e51` (PR-1) → `5449cdd` (PR-2) → `fe112fe` (PR-3) → `efefcfb` (PR-4) → `bccbf47` (PR-5) → `cc7876a` (PR-6) → `431167d` (PR-7) → `4415560` (PR-8, this PR).
- W1 (getCoverArt placeholder vs spec) still pending reconciliation before archive.
- S5 (scrobble 5s-window) deferred — SQLite migration is in place, the scrobble
  buffer can move to SQLite in a future PR (out of PR-7 scope).
- S6 (spec endpoint count "10" → "11") to be fixed at archive delta-sync.

---

## PR-8 entries

- [x] 8.0 Verify starting state. Branch `feat/sqlite-queue` @ `431167d` checked out as base. `src/services/analysis/camelot.ts::compatibility` returns `0|1|2|3` (PR-6 surface, unchanged). `Track` (`src/types/music.ts`) does NOT have `bpm` / `camelot` fields — analysis lives in `djStore` per the design. Per-track analysis map was not previously stored on the SPA side, so PR-8 adds `djStore.analysisByPath` + `recordAnalysis` / `forgetAnalysis` / `clearAnalysis` to host it.
- [x] 8.1 `src/services/autoDj/bpmFilter.ts` (98 LOC). `delta(a, b)` is symmetric (`|a - b| / max(a, b)`); `passes(a, b, tolerance)` defaults to `BPM_TOLERANCE_MAX` (0.20); `isPreferred(a, b)` is the ±10% shortcut. Handles `0`, negative, NaN, Infinity defensively.
- [x] 8.2 `src/services/autoDj/camelotScorer.ts` (94 LOC). Wraps PR-6 `compatibility` into a normalised `[0, 1]` score: `3 → 1.0`, `2 → 0.8`, `1 → 0.5`, `0 → 0`. Adds `isCompatible` (≥1) and `verdict` ('perfect' | 'relative' | 'adjacent' | 'clash').
- [x] 8.3 `src/services/autoDj/engine.ts` (362 LOC). `AnalyzedTrack extends Track` adds optional `bpm` and `camelot` so callers project library + analysis without mutating `Track`. `isEligible` gates on finite BPM + non-empty Camelot. `scoreCandidate(current, candidate)` returns `{camelotScore, bpmDelta, combined, reason}` where `combined = 0.6 * camelotScore + 0.4 * (1 - bpmDelta)`. `selectNext(current)` filters eligible, scores all, picks top from the compatible subset (`camelotScore >= 1` AND `bpmPasses`), else falls back to the closest-BPM candidate among the first `fallbackLookahead` (default 5) eligible entries. Tiebreaks: `combined` DESC → `bpmDelta` ASC → `track.id` ASC. Reason labels: `perfect` / `good` / `tolerable` / `fallback`.
- [x] 8.4 Wiring.
  - `djStore.analysisByPath: Record<path, AnalyzedTrackRecord>` added with `recordAnalysis(path, record)`, `forgetAnalysis(path)`, `clearAnalysis()`. Each method short-circuits on no-op to preserve referential equality. Existing `setAutoDj` / `isAutoDjEnabled` is the "queue follows Auto-DJ" flag — no second flag was added (PR-8 prompt's `setAutoDjHint` collapses to the existing surface; documented in the `nextFromAutoDj` JSDoc).
  - `queueStore.nextFromAutoDj(currentTrackId)` reads `libraryStore.tracksById` + `djStore.analysisByPath`, projects to `AnalyzedTrack[]`, runs `AutoDjEngine.selectNext`, prepends the chosen entry to the queue (right after the cursor) so the next `advance()` lands on it. Returns `null` (and leaves the queue untouched) if the current track or any candidate lacks analysis.
  - Helper `findAnalysisForTrack(track, analysisByPath)` does a best-effort join (direct id match, then suffix match against `fileRef.relativePath`) until PR-10 adds a dedicated `path` field on `Track`.
- [x] 8.5 Tests.
  - `bpmFilter.test.ts` (17 tests): delta identity / symmetry / edges (0, negative, NaN) / boundary; passes default + custom tolerance + boundary inclusivity; isPreferred inside vs outside ±10%; tolerance constants.
  - `camelotScorer.test.ts` (9 tests): score mapping for all 4 buckets; all-24×24 cross-check stays in `[0, 1]`; isCompatible agrees with PR-6 `compatibility >= 1`; verdict labels.
  - `engine.test.ts` (33 tests): constructor lookahead defaults + custom + validation + weights exported; isEligible for fully-analysed / missing-bpm / missing-camelot / zero / negative / NaN / Infinity / empty-string; scoreCandidate for identical / relative / adjacent / clash / unanalysed + combined formula; selectNext for empty pool / current-only / unanalysed-filter / highest-combined / perfect-among-tolerables; fallback for no-eligible / closest-BPM / lookahead window / custom lookahead / all-incompatible / deterministic tiebreak; rankCandidates sort order + empty + current-filtered + monotonic combined + tiebreak.
  - `queueStore.test.ts` (+2 tests): compatible candidate is prepended with `source: 'manual'`; current-without-analysis returns null and leaves the queue unchanged. Existing `resetStore` extended to also reset `libraryStore` and `djStore` so analysis rows don't leak between tests.
- [x] 8.6 Verify — see `Verification Results` below.

---

## Files added by PR-8

- `src/services/autoDj/bpmFilter.ts` (98 LOC)
- `src/services/autoDj/camelotScorer.ts` (94 LOC)
- `src/services/autoDj/engine.ts` (362 LOC)
- `src/services/autoDj/__tests__/bpmFilter.test.ts` (125 LOC)
- `src/services/autoDj/__tests__/camelotScorer.test.ts` (106 LOC)
- `src/services/autoDj/__tests__/engine.test.ts` (360 LOC)

## Files modified by PR-8

- `src/stores/djStore.ts` (+70 / -3): added `analysisByPath`, `recordAnalysis`, `forgetAnalysis`, `clearAnalysis`; type `AnalyzedTrackRecord`.
- `src/stores/queueStore.ts` (one-time catch-up: was untracked in PR-7, now tracked at 467 LOC; PR-8 adds `nextFromAutoDj` + `findAnalysisForTrack` helper).
- `src/stores/__tests__/queueStore.test.ts` (+130 vs previous PR-7 file of 384 LOC; +2 PR-8 tests for `nextFromAutoDj` + reset extension for `libraryStore` + `djStore`).
- `openspec/changes/subsonic-dj-server/tasks.md` (4.1, 4.2, 4.3 marked `[x]`).

## Files NOT modified by PR-8 (out of scope / pre-existing untracked)

- `apply-progress-pr{3,4,5,6,7}.md`, `SDD_STATUS`, `SESSION_CHECKPOINT.md`, `change-context.md`, `proposal.md`, `exploration.md`, `design.md`, `specs/`, `verify-report-pr{2,3,4}.md`, `openspec/config.yaml`.
- All pre-existing untracked SPA source (`.pi/`, `TRACKING.md`, `index.html`, `src/services/{ArtworkService,AudioEngine,…}`, `src/stores/{libraryStore,playerStore,storeTypes}.ts`, `src/features/*`, `src/components/*`, `src/i18n/*`, `tsconfig.json`, `tsconfig.node.json`, `vite-env.d.ts`, etc.).
- `src-tauri/` — no Rust changes this PR (pure-TS slice).

---

## Verification Results

- `pnpm run test` (Vitest, maxForks=4): **566/566 pass, 51 files, 14.35 s**. +61 vs PR-7 baseline 505 (59 new `autoDj/` tests + 2 new `queueStore` tests). No existing test regressed.
- `pnpm run build` (`tsc --noEmit && vite build`): **PASS**, 705.86 KB JS (gzip 158.49 KB) / 56.86 KB CSS, 292 modules in 3.57 s. The chunk-size warning is pre-existing in PR-5..PR-7 from the music-metadata parser inlining.
- `pnpm typecheck` (`node node_modules/typescript/bin/tsc --noEmit`): **PASS** — clean across all 4 tsc invocations in this PR session (after each step).
- `cargo check`: **PASS**, 0 warnings, 0 errors. `Finished dev profile [unoptimized + debuginfo] target(s) in 0.58s` — incremental, no recompile of unaffected crates.
- `cargo test`: **114/114 pass** (71 unit + 43 integration, same as PR-7 baseline). No Rust changes in PR-8 so the count is identical; existing Rust test surface is unchanged.

---

## Commit

- Hash: `4415560`
- Title: `feat(autodj): add BpmFilter + Camelot scorer + AutoDjEngine with fallback heuristic + queueStore wiring`
- Stats: **10 files changed, 2181 insertions(+), 3 deletions(-)**.
- Files in commit:
  - new: `src/services/autoDj/bpmFilter.ts`, `camelotScorer.ts`, `engine.ts`, `__tests__/bpmFilter.test.ts`, `__tests__/camelotScorer.test.ts`, `__tests__/engine.test.ts`, `src/stores/queueStore.ts` (one-time catch-up — was untracked in PR-7), `src/stores/__tests__/queueStore.test.ts`
  - modified: `src/stores/djStore.ts`, `openspec/changes/subsonic-dj-server/tasks.md`
- Files NOT in commit (out of scope): see "Files NOT modified by PR-8" above.

---

## Workload analysis

- Budget: 400 lines per PR.
- This PR: 2181 insertions, 3 deletions = **2178 net new lines**.
- Deviation: 5.45x of the 400-line budget. Reasons:
  - Pure-TS slice, but PR-8 is *three* fresh modules (BpmFilter + CamelotScorer + AutoDjEngine) each with a deep test suite — 554 LOC of tests vs 554 LOC of source.
  - `src/stores/queueStore.ts` is 467 LOC and was untracked in PR-7 (the SPA source had been pre-existing untracked from before the SDD change). PR-8 is the natural place to track it because the `nextFromAutoDj` addition is the first queueStore change since the SDD started. Without this one-time catch-up, PR-8 net-new would be 1711 LOC (4.28x).
  - Within chained-PR convention: yes — slice 8 of 11, each PR scoped to a layer of the change. The size reflects "two stacked features + one-time carry-up of an untracked file", not "scope creep".

---

## Carry-forward to PR-9 (CrossfadeCoordinator + EQ swap)

- `AutoDjEngine.selectNext` returns a single `AnalyzedTrack`. The coordinator will call this from the `trackending` handler, then schedule two `AudioBufferSourceNode`s with linearly-ramped `GainNode`s (default 10s, configurable via `djStore.crossfadeDurationSec`).
- `djStore.crossfadeDurationSec` (range 5-20s, default 10s) is the auto-DJ override — the manual `playerStore.crossfadeSeconds` stays separate so the manual crossfade keeps working when Auto-DJ is off.
- `djStore.analysisByPath` is now the canonical source for per-track BPM/Camelot on the SPA side. PR-9 doesn't need to read it, but PR-10's `AnalysisStatus` panel will.
- The reason labels (`'perfect' | 'good' | 'tolerable' | 'fallback'`) drive the spec's "Silent Skip on Incompatibility" — when `selectNext` returns a `fallback` candidate, the coordinator should *not* crossfade (per spec scenario "Silent skip"). The `CandidateScore.reason` is the gating signal.
- PR-9 will add a `track.path` field on `Track` (or a dedicated join table) so the `findAnalysisForTrack` suffix-match heuristic becomes O(1). Until then, the heuristic is good enough.
- `queueStore.nextFromAutoDj` prepends to the queue — the coordinator should call it *before* scheduling the crossfade so the entry is already there when the cursor advances.

---

## Status

- All 7 tasks (8.0-8.6) closed.
- Branch: `feat/auto-dj-engine` @ `4415560` (base: `feat/sqlite-queue` @ `431167d`).
- Ready for the sdd-verify agent to consume `apply-progress-pr8.md` + `tasks.md` (4.1, 4.2, 4.3 marked done) and emit `verify-report-pr8.md`.