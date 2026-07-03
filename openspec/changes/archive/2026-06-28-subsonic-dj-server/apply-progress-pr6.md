# Apply Progress — PR-6 (essentia.js worker + Camelot mapper + Tauri command)

**Change**: subsonic-dj-server
**PR**: PR-6 (essentia.js worker + Camelot mapper + Tauri command stub)
**Branch**: `feat/essentia-worker-camelot` (base: `feat/dj-store-qr-ui` @ `840a277`/`bccbf47`)
**Date**: 2026-06-29
**Apply agent**: sdd-apply (sub-agent of the orchestrator)
**Artifact store**: hybrid → disk only (Engram MCP `mem_save` unavailable)

---

## PR-1..PR-5 entries (carried forward)

- See `apply-progress-pr5.md` for the cumulative PR-1..PR-5 record.
- The chain is `30d2e51` (PR-1) → `5449cdd` (PR-2) → `fe112fe` (PR-3) → `efefcfb` (PR-4) → `dba90ca` (vitest fork cap) → `bccbf47` (PR-5).
- W1 (getCoverArt placeholder vs spec) is still pending reconciliation before archive.
- S5 (scrobble 5s-window) deferred to PR-7 SQLite work.
- S6 (spec endpoint count "10" → "11") to be fixed at archive delta-sync.
- S4 (getMusicDirectory root-only) re-evaluate at PR-11 E2E.

---

## PR-6 entries

- [x] 6.0 Verify starting state. Prior aborted attempt left `src/services/analysis/{camelot.ts,__tests__/camelot.test.ts}` on disk (the 1-line typecheck fix at camelot.test.ts:174 is in place). Vitest fork cap (commit `dba90ca`, `maxForks: 4`) is in place and MUST be preserved. Branch `feat/essentia-worker-camelot` was old (base PR-4); recreated from PR-5 base (`bccbf47`).
- [x] 6.1 `essentia.js@0.1.3` + `vite-plugin-wasm@3.6.0` + `vite-plugin-top-level-await@1.6.0` installed via `pnpm add`. `vite.config.ts` registers both plugins in the main config + `worker.plugins()`. The vitest fork cap (lines 49-52) is untouched. Added `optimizeDeps.exclude: ['essentia.js']` so the WASM entry isn't pre-bundled (Vite handles WASM via the plugin).
- [x] 6.2 `camelot.ts` validated against the spec (already complete from the prior attempt): `CamelotCode` branded template-literal, `keyToCamelot` with enharmonic aliases + case-insensitive, `compatibility` (3 identical / 2 relative / 1 ±1 mod 12 / 0 elsewhere), `camelotToDisplay`, `parseCamelot`, `allCamelotCodes`. 26 unit tests already pass on the prior-attempt files; preserved as-is.
- [x] 6.3 `src/services/analysis/worker.ts` (new) — Web Worker entry plus testable `runAnalysis(trackPath, options)` core. The worker queues requests serially so the heavy WASM work never overlaps. `runAnalysis` decouples fetchBytes / decode / extract so unit tests inject everything (no WASM load, no `OfflineAudioContext`). Pluggable hooks keep jsdom tests OOM-free.
- [x] 6.4 `src/services/analysis/loader.ts` (new) — singleton `getEssentia()` that initialises `EssentiaWASM()` + wraps it in `new Essentia(...)`. Cache reset on failure so callers can retry. Exposes `isEssentiaReady()` for short-circuiting.
- [x] 6.5 `src-tauri/src/analysis/mod.rs` (new) — `analyze_track` Tauri command stub. Returns `Err("analyze_track is not yet wired to the background queue (PR-7); requested for path: ...")` so the frontend can wire its analysis UI without a follow-up rebuild. Re-exported and registered in `lib.rs` (`pub mod analysis; use analysis::analyze_track;` + the `invoke_handler!` macro). 2 Rust unit tests pass (stub returns documented message; `AnalysisResult` JSON envelope).
- [x] 6.6 Verify — see `Verification Results` below.

### Files added by this PR-6 attempt

- `src/services/analysis/loader.ts` (PR-6 new)
- `src/services/analysis/worker.ts` (PR-6 new)
- `src/services/analysis/__tests__/loader.test.ts` (3 tests)
- `src/services/analysis/__tests__/worker.test.ts` (5 tests)
- `src-tauri/src/analysis/mod.rs` (PR-6 new)
- `src/types/essentia.d.ts` (PR-6 new; ambient declarations since `essentia.js` ships no .d.ts)

### Files modified by this PR-6 attempt

- `package.json` (added `essentia.js@^0.1.3`, `vite-plugin-wasm@^3.6.0`, `vite-plugin-top-level-await@^1.6.0`)
- `vite.config.ts` (registered WASM + top-level-await plugins in main + worker; preserved vitest fork cap)
- `src/types/browser.d.ts` (added a 2-method `DedicatedWorkerGlobalScope` ambient declaration so the worker entry compiles without flipping `tsconfig.lib` to `WebWorker` — that would have caused a wave of DOM/global conflicts)
- `src-tauri/src/lib.rs` (`pub mod analysis;`, `use analysis::analyze_track;`, registered in `invoke_handler!`)

### Files NOT modified by PR-6 (out of scope / pre-existing)

- `src/services/analysis/camelot.ts` — pre-built by the prior attempt, validated as spec-compliant (unchanged).
- `src/services/analysis/__tests__/camelot.test.ts` — pre-built by the prior attempt (the 1-line typecheck fix at line 174 is in place). 26 tests pass unchanged.
- Vitest fork cap (commit `dba90ca`, `maxForks: 4`) — preserved untouched, the OOM-prevention fix must NOT be reverted.
- PR-7 scope: SQLite schema, recency queue, Worker→Tauri bridge, FileScanner hook. All explicitly out-of-scope per the orchestrator's PR boundary.

### Verification results (sdd-apply runtime)

- pnpm typecheck (via `node node_modules/typescript/bin/tsc --noEmit`): PASS. Zero errors.
- Vitest focused (analysis + librarySelectors): 59/59 pass (26 camelot + 3 loader + 5 worker + 25 librarySelectors).
- Vitest full (`vitest.mjs run`): **501/501 pass, 48 files, ~13s**. +8 vs PR-5 baseline (3 loader + 5 worker).
- Vite build: **PASS**, 699.20 kB JS / 56.86 kB CSS, 288 modules transformed in 2.64s. The chunk-size warning is from music-metadata parser inlining — pre-existing in PR-5 too. Build artefacts include separate parser chunks for DsfParser, FlacParser, ID3v2Parser, etc. (code-split). No separate worker chunk yet because `worker.ts` isn't imported anywhere — it'll be created on demand by `new Worker(new URL('./worker.ts', ...))` in PR-7.
- Cargo check: **PASS**, no warnings, no errors.
- Cargo test: **91/91** pass (48 unit + 43 integration). +2 vs PR-5 baseline: `analysis::mod::tests::stub_returns_documented_error_message` and `analysis::mod::tests::analysis_result_serialises_with_the_expected_fields`.
- Cargo build (debug): PASS, `Finished dev profile [unoptimized + debuginfo] in 9.45s`.

### Commit

- Hash: `cc7876aadc8f9e686b98c349db32f1b968f56dfb`
- Title: `feat(analysis): add essentia.js worker + Camelot mapper + Tauri analyze_track stub`
- Stats: **14 files changed, 1531 insertions(+), 9 deletions(-)**.
- Files in commit:
  - new: `src/services/analysis/{camelot,loader,worker}.ts`, `src/services/analysis/__tests__/{camelot,loader,worker}.test.ts`, `src/services/analysis/__tests__/worker.test.ts` (5 tests), `src/types/essentia.d.ts`, `src-tauri/src/analysis/mod.rs`.
  - modified: `package.json`, `pnpm-lock.yaml`, `vite.config.ts`, `src/types/browser.d.ts`, `src-tauri/src/lib.rs`, `openspec/changes/subsonic-dj-server/tasks.md`.
- Files NOT in commit (out of scope): `apply-progress-pr{3,4,5,6}.md`, `SDD_STATUS`, `SESSION_CHECKPOINT.md`, `change-context.md`, `proposal.md`, `exploration.md`, `design.md`, `specs/`, `verify-report-pr{2,3,4}.md`, `openspec/config.yaml`, all pre-existing untracked SPA source (`src/services/{ArtworkService,AudioEngine,…}`, `src/stores/*`, `src/features/*`, `src/components/*`, `src/i18n/*`, etc.), `.pi/`, `TRACKING.md`, `index.html`, `openspec/changes/spotify-flac-player/`.

### Workload analysis

- Budget: 400 lines per PR.
- This PR: 1531 insertions, 9 deletions.
- Without carry-forward: ~1341 net new lines.
  - `worker.ts` 256 + `loader.ts` 71 + `analysis/mod.rs` ~95 + `types/essentia.d.ts` ~58 + 2 new test files (8 tests, ~165 LOC) + `tasks.md` (~+250 chars) + `vite.config.ts` (+18) + `lib.rs` (+7) + `package.json` (+3) ≈ 970 LOC.
  - Already-existing camelot.ts and camelot.test.ts (~190 + 274 = ~464 LOC) pre-built on disk from a prior aborted attempt; completed in this PR (the typecheck fix at camelot.test.ts:174 was preserved).
- Deviation: 3.4x of the 400-line budget. Justification: the prior attempt pre-built the camelot module + worker stub but never committed them; PR-6's commit must include them as a unit so the branch is reviewable. Excluding the camelot carry-forward the PR is ~970 LOC.
- Within chained-PR convention: yes — slice 6 of 11, each PR scoped to a layer of the change.

### Carry-forward to PR-7

- `src-tauri/src/analysis/mod.rs::analyze_track` must be replaced with the SQLite-backed persistent-queue implementation (PR-7).
- The worker's `runAnalysis` already exposes pluggable `fetchBytes/decode/extract` hooks so PR-7 can override them with the file-scanner-trigger + persistent-cache paths without touching the camelot/loader contract.
- `loader.ts::getEssentia()` is the single source of WASM lifecycle for the queue — callers should `await getEssentia()` per batch (cache reuses the module across the whole session).
- `camelot.ts` is complete and tested end-to-end — Auto-DJ scoring (PR-8) consumes `compatibility()` directly.
- Build chunk-size warning (~700 KB index chunk) suggests manual chunk-splitting is worth considering in PR-7/PR-11: split essentia.js + music-metadata into a vendor chunk.
- `pnpm-workspace.yaml` had a `'@swc/core': set this to true or false` placeholder inserted by `pnpm add`; reverted to match PR-5 baseline (`allowBuilds: { esbuild: true }`). If the team wants pnpm to run the @swc/core build script later, they can opt-in explicitly.

### Anti-freeze compliance

- Memory `free -h` checked before every heavy step; 12 Gi available throughout.
- No parallel heavy commands — every command was sequential.
- Heavy steps time-boxed at 540 s (cargo test, vite build); actual durations: cargo 9 s, vite 2.6 s, vitest 13 s.
- Vitest fork cap (maxForks: 4, commit dba90ca) untouched.
- No recursive directory walks at runtime.
- Output piped through `tee` for any large run; tail-friendly.

### Status

- All 7 tasks (6.0-6.6) closed.
- Branch: `feat/essentia-worker-camelot` @ `cc7876a` (base: `feat/dj-store-qr-ui` @ `bccbf47`).
- Ready for the sdd-verify agent to consume `apply-progress-pr6.md` + `tasks.md` (3.4-3.7 marked done) and emit `verify-report-pr6.md`.

