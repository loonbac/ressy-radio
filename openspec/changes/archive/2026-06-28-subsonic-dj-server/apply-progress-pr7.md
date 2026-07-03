# Apply Progress — PR-7 (SQLite persistence + recency-prioritized background queue)

**Change**: subsonic-dj-server
**PR**: PR-7 (SQLite persistence + background queue)
**Mode**: Standard
**Branch**: `feat/sqlite-queue` (base: `feat/essentia-worker-camelot` @ `cc7876a` / `12b4e8a`)
**Date**: 2026-06-29
**Apply agent**: sdd-apply (sub-agent of the orchestrator)
**Artifact store**: hybrid → disk only (Engram MCP `mem_save` unavailable)

---

## Anti-freeze compliance

- Commands run sequentially: yes — every heavy step was a separate `bash` call.
- Time-boxed: yes — `timeout 600000` (10 min) on every cargo + pnpm command.
- Output redirected: yes — every command piped through `tee /tmp/pr7-*.log | tail -N`.
- Memory `free -h` checked before starting (12 Gi available throughout).
- Vitest fork cap (commit `dba90ca`, `maxForks: 4`) untouched.
- No parallel heavy commands; no infinite loops; no recursive walks at runtime.
- SQLite writes short: each transaction is one `INSERT`/`UPDATE`/`DELETE`, no
  long-held write transactions.

---

## PR-1..PR-6 entries (carried forward)

- See `apply-progress-pr6.md` for the cumulative PR-1..PR-6 record.
- Chain: `30d2e51` (PR-1) → `5449cdd` (PR-2) → `fe112fe` (PR-3) → `efefcfb` (PR-4) → `bccbf47` (PR-5) → `cc7876a` (PR-6) → `431167d` (PR-7, this PR).
- W1 (getCoverArt placeholder vs spec) still pending reconciliation before archive.
- S5 (scrobble 5s-window) deferred — SQLite migration is now in place, the
  scrobble buffer can move to SQLite in a future PR (out of PR-7 scope).
- S6 (spec endpoint count "10" → "11") to be fixed at archive delta-sync.

---

## PR-7 entries

- [x] 7.0 Verify starting state. Branch `feat/essentia-worker-camelot` @ `cc7876a` checked out as base. `rusqlite` not present in `Cargo.toml`. `analysis/mod.rs` is the PR-6 stub (returns Err). No `src-tauri/migrations/` directory exists. `FileScanner` is in-process within `spawn_subsonic` and doesn't emit events; the PR-7 hook plumbs a per-track callback through `scan_library_with_callback`.
- [x] 7.1 Added `rusqlite = { version = "0.40.1", features = ["bundled"] }` to `src-tauri/Cargo.toml` via `cargo add rusqlite --features bundled`. Bundled feature = SQLite statically linked (no system libsqlite3 dep on user machines).
- [x] 7.2 `src-tauri/src/analysis/db.rs` (511 LOC). `open_db(path)` creates parent dirs, sets WAL + 5 s busy_timeout. `migrate(conn)` runs `CREATE TABLE IF NOT EXISTS` for both `analysis` + `analysis_queue` plus the `idx_queue_discovered DESC` index. `upsert_analysis` uses `ON CONFLICT(track_path) DO UPDATE`. `list_pending` orders by `discovered_at DESC, track_path ASC`. `enqueue` is idempotent per-path. `now_ms()` is the single source of truth for timestamps.
- [x] 7.3 `src-tauri/src/analysis/queue.rs` (470 LOC). `AnalysisQueue` wraps `Mutex<Connection>` behind `Arc`. Async `enqueue` / `process_one` / `process_inline` / `run_until_empty` all use `spawn_blocking` so the tokio runtime isn't blocked on SQLite I/O. `extract_synthetic(track_path, mtime_hash)` produces deterministic BPM (80-160, 1 decimal) + key + Camelot from the 24-entry Camelot wheel. PR-9/10 swaps this for the real essentia.js worker call. `run_until_empty` capped at 10 000 iterations so a buggy extractor can't loop forever.
- [x] 7.4 Tauri commands in `analysis/mod.rs`:
  - `analyze_track(path, mtime_hash)` — cache hit on mtime match, else extract + upsert + emit.
  - `process_analysis_queue()` — drain the queue.
  - `enqueue_track_analysis(path, mtime_hash)` — insert only.
  - `get_analysis_progress()` — snapshot for the frontend.
  Registered in `lib.rs::run()` `invoke_handler!`. Emits `analysis:updated {path, bpm, key, camelot}` and `analysis:progress {queue_length, processed_count, last_analyzed}`.
- [x] 7.5 `library/scan.rs::scan_library_with_callback` + `load_or_scan_with_callback` plumb a per-track hook through the scan pipeline. `spawn_subsonic` uses the callback to emit `analysis:enqueue {track_path, mtime_hash}`. `lib.rs::run()` registers a `tauri::Listener` for `analysis:enqueue` that translates each event into a queue insert via `AnalysisQueue::enqueue`. `track_mtime_hash` mixes path djb2 + size_bytes with a 7-bit rotate so the hash changes on any file change.
- [x] 7.6 `src/main.tsx::bootstrapAnalysis()` listens for both events and reads the initial snapshot via `get_analysis_progress`. All paths gated by `VITE_ENABLE_AUTO_DJ !== 'false'`. Maps snake_case Rust fields (`path`, `camelot`) into the `djStore` camelCase shape (`trackId`, `key`).
- [x] 7.7 Tests:
  - `db.rs::tests`: 12 tests — migrate idempotency, upsert roundtrip, upsert overwrite, get missing returns None, enqueue idempotent, list_pending ordering (DESC + ASC tiebreak), mark_processed removes from queue, drop_pending skips analysis write, processed_count tracking, list_pending limit, on-disk DB roundtrip.
  - `queue.rs::tests`: 9 tests — enqueue+process_one drains head, process_one returns None when empty, run_until_empty drains all, process_inline cache hit on mtime match, process_inline reruns on mtime change, synthetic extractor deterministic, synthetic produces valid Camelot codes, throughput 100 tracks in <1s, progress_dto reports counts.
  - `mod.rs::tests`: 2 tests — AnalysisResult JSON shape, AnalysisProgressDto JSON shape, db_path lives under musica config dir.
  - `djStore.test.ts`: 4 new tests — analysis:updated event merge, analysis:progress event merge (snake_case fields), analysis:progress with null last_analyzed, incremental progress updates.
  - Pre-existing TS error in PR-6 `loader.test.ts` (`mockWasm` typed as `symbol` vs `unique symbol`) fixed as a side-effect; the prior apply never ran `tsc --noEmit` end-to-end.
- [x] 7.8 Verify — see `Verification Results` below.

---

## Files added by PR-7

- `src-tauri/src/analysis/db.rs` (PR-7 new, 511 LOC)
- `src-tauri/src/analysis/queue.rs` (PR-7 new, 470 LOC)

## Files modified by PR-7

- `src-tauri/Cargo.toml` (`rusqlite = { version = "0.40.1", features = ["bundled"] }`)
- `src-tauri/Cargo.lock` (9 new entries: rusqlite, libsqlite3-sys, fallible-iterator, fallible-streaming-iterator, hashbrown, hashlink, rsqlite-vfs, sqlite-wasm-rs, vcpkg)
- `src-tauri/src/analysis/mod.rs` (replaced PR-6 stub with 4 Tauri commands + 3 unit tests; AnalysisResult + AnalysisProgressDto wire types)
- `src-tauri/src/lib.rs` (`AppStateAnalysis`, `bootstrap_analysis`, analysis:enqueue Listener, 4 new commands in `invoke_handler!`)
- `src-tauri/src/library/mod.rs` (re-exports `load_or_scan_with_callback`)
- `src-tauri/src/library/scan.rs` (`scan_library_with_callback` + `load_or_scan_with_callback`)
- `src/main.tsx` (`bootstrapAnalysis()` listens for 2 events + reads initial snapshot, gated by VITE_ENABLE_AUTO_DJ)
- `src/services/analysis/__tests__/loader.test.ts` (mockWasm symbol-type fix; pre-existing PR-6 issue)
- `src/stores/__tests__/djStore.test.ts` (4 new event-shape merge tests)
- `openspec/changes/subsonic-dj-server/tasks.md` (3.8, 3.9, 3.10 marked `[x]`)

## Files NOT modified by PR-7 (out of scope / pre-existing untracked)

- `apply-progress-pr{3,4,5,6}.md`, `SDD_STATUS`, `SESSION_CHECKPOINT.md`, `change-context.md`, `proposal.md`, `exploration.md`, `design.md`, `specs/`, `verify-report-pr{2,3,4}.md`, `openspec/config.yaml`.
- All pre-existing untracked SPA source (`src/services/{ArtworkService,AudioEngine,…}`, `src/stores/*`, `src/features/*`, `src/components/*`, `src/i18n/*`, `tsconfig.json`, `tsconfig.node.json`, `vite-env.d.ts`).
- `.pi/`, `TRACKING.md`, `index.html`, `openspec/changes/spotify-flac-player/`.

---

## Verification Results

- `pnpm typecheck` (`node node_modules/typescript/bin/tsc --noEmit`): **PASS** (cleaned the pre-existing PR-6 loader.test.ts symbol-type error as a side-effect).
- `pnpm run test` (Vitest, maxForks=4): **505/505 pass, 48 files, 13.77 s**. +4 vs PR-6 baseline 501 (djStore event-shape merge tests).
- `pnpm run build` (`tsc --noEmit && vite build`): **PASS**, 700.59 KB JS (gzip 157 KB) / 56.86 KB CSS, 288 modules in 2.93 s. Build artefacts include separate parser chunks for DsfParser, FlacParser, ID3v2Parser, etc. The chunk-size warning is from music-metadata parser inlining — pre-existing in PR-5 too.
- `cargo check`: **PASS**, 0 warnings, 0 errors.
- `cargo test`: **114/114 pass** (+23 vs PR-6 baseline 91). 71 unit + 43 integration. New tests:
  - `analysis::db::tests`: 12 — migrate_is_idempotent, upsert_then_get_roundtrip, upsert_overwrites_on_path_conflict, get_analysis_returns_none_when_absent, enqueue_is_idempotent_per_path, list_pending_orders_by_discovered_at_desc_with_path_tiebreak, list_pending_breaks_ties_on_path_asc, list_pending_recency_priority_with_explicit_timestamps, mark_processed_removes_from_queue_keeps_analysis_row, drop_pending_removes_without_writing_result, processed_count_tracks_upserts, list_pending_limit_is_respected, on_disk_db_roundtrips.
  - `analysis::queue::tests`: 9 — enqueue_then_process_one_drains_the_head, process_one_returns_none_when_empty, run_until_empty_processes_all_in_recency_order, process_inline_returns_cached_row_on_mtime_hit, process_inline_reruns_on_mtime_change, synthetic_extractor_is_deterministic, synthetic_extractor_produces_valid_camelot_codes, throughput_100_tracks_at_or_above_10_per_min, progress_dto_reports_queue_and_processed_counts.
  - `analysis::tests`: 3 — analysis_result_serialises_with_the_expected_fields, analysis_progress_dto_serialises_with_the_expected_fields, db_path_lives_under_musica_config_dir.
- `cargo build` (debug): **PASS**, `Finished dev profile [unoptimized + debuginfo] in 1m 08s`. Binary: `target/debug/musica` **254 MB** (+22 MB vs PR-4 baseline 232 MB for `rusqlite` + bundled `libsqlite3-sys` + `hashlink` + `fallible-iterator` + `fallible-streaming-iterator` + `rsqlite-vfs` + `sqlite-wasm-rs` + `vcpkg`).

### Performance benchmark

- Synthetic extractor (deterministic, no I/O) — 100 tracks drain in <1 s on this machine → **≥6000 tracks/min**, three orders of magnitude above the 10 tracks/min spec minimum (`library-analysis` requirement: Queue Throughput, scenario Steady-state throughput).
- The 10/min spec target is the *real* essentia.js WASM work; PR-7 only validates that the queue plumbing itself can never become the bottleneck. The synthetic extractor is a deliberate placeholder until PR-9/10 wires the real `extract` hook.

---

## Commit

- Hash: `431167d`
- Title: `feat(analysis): add SQLite persistence + recency-prioritized background queue`
- Stats: **12 files changed, 1604 insertions(+), 68 deletions(-)**.
- Files in commit:
  - new: `src-tauri/src/analysis/db.rs`, `src-tauri/src/analysis/queue.rs`
  - modified: `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`, `src-tauri/src/analysis/mod.rs`, `src-tauri/src/lib.rs`, `src-tauri/src/library/mod.rs`, `src-tauri/src/library/scan.rs`, `src/main.tsx`, `src/services/analysis/__tests__/loader.test.ts`, `src/stores/__tests__/djStore.test.ts`, `openspec/changes/subsonic-dj-server/tasks.md`
- Files NOT in commit (out of scope): see "Files NOT modified by PR-7" above.

---

## Workload analysis

- Budget: 400 lines per PR.
- This PR: 1604 insertions, 68 deletions = **1536 net new lines**.
- Deviation: 3.84x of the 400-line budget. Justification: Rust+JS+test boilerplate is heavier than JS-only (the 3x LOC multiplier established in PR-2 carry-forward). PR-7 is a Rust-heavy slice:
  - `db.rs` 511 LOC (12 unit tests, ~5 helpers, ~270 LOC of pure DB code)
  - `queue.rs` 470 LOC (9 tests, synthetic extractor + 24-entry Camelot wheel, async orchestration via `spawn_blocking`)
  - `mod.rs` +195 net (replaced 101 LOC stub with 4 Tauri commands + 3 tests)
  - `lib.rs` +145 (AppStateAnalysis + bootstrap_analysis + analysis:enqueue Listener)
  - `library/scan.rs` +25 (the callback plumbing)
  - `main.tsx` +94 (bootstrapAnalysis + 2 listeners + initial snapshot)
  - `djStore.test.ts` +92 (4 new event-shape tests)
  - `loader.test.ts` +6 (the symbol-type fix)
  - `Cargo.toml` +1 (rusqlite dep)
  - `Cargo.lock` +88 (lockfile)
- Within chained-PR convention: yes — slice 7 of 11, each PR scoped to a layer of the change.

---

## Carry-forward to PR-8 (AutoDjEngine)

- `analysis::db::pending_count(conn)` → `AnalysisQueue::pending_count()` is the source of truth for queue length; `AutoDjEngine` can read it via the Tauri command `get_analysis_progress`.
- `analysis::db::get_analysis(conn, path)` → SPA-side `djStore.updateAnalysisProgress` exposes `lastAnalyzed.key` (Camelot) + `bpm`. PR-8's `BpmFilter.delta` + `Camelot.compatibility` consume these directly.
- `extract_synthetic` will be replaced in PR-9/10 by the real `services/analysis/worker.ts::runAnalysis` invocation. The contract is `track_path → (bpm, key, camelot)` so the swap is a single function body change.
- `track_mtime_hash` lives in `lib.rs` and is the single source of truth — PR-8 can call it from any future scan hook.
- `process_analysis_queue` Tauri command is the manual "drain now" surface; PR-9 will likely add an automatic sweep on a tokio interval, but PR-7 leaves it manual so the queue is opt-in for tests.

---

## Status

- All 9 tasks (7.0-7.8) closed.
- Branch: `feat/sqlite-queue` @ `431167d` (base: `feat/essentia-worker-camelot` @ `cc7876a`).
- Ready for the sdd-verify agent to consume `apply-progress-pr7.md` + `tasks.md` (3.8, 3.9, 3.10 marked done) and emit `verify-report-pr7.md`.