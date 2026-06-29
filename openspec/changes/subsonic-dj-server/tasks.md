# Tasks: Subsonic Server + Auto-DJ

## Review Workload Forecast

- Changed lines: ~3,640 / ~45 files
- 400-line risk: Low (avg ~330/PR, max 390)
- Chained PRs: Yes (11)
- Strategy: force-chained (C3)
- Chain: feature-branch-chain

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: feature-branch-chain
400-line budget risk: Low

**Why feature-branch-chain:** Tracker branch keeps each PR diff focused; preserves rollback control across integration.

### Suggested Work Units (PR → goal → base)

- PR-1: Tauri shell + Vite (~350) — main
- PR-2: Auth + 4 read endpoints (~380) — tracker
- PR-3: stream + browse endpoints + Range (~390) — PR-2
- PR-4: getCoverArt + scrobble + getSong + setAutoDj (~280) — PR-3
- PR-5: QR + djStore + i18n (~300) — PR-4
- PR-6: essentia + Camelot (~370) — PR-1,PR-4
- PR-7: SQLite + recency queue (~340) — PR-6
- PR-8: AutoDjEngine + scoring (~360) — PR-7
- PR-9: Crossfade + EQ (~340) — PR-8
- PR-10: DJ UI components (~350) — PR-5,PR-8,PR-9
- PR-11: Phone toggle E2E + docs (~180) — PR-10

## Phase 1: Tauri Foundation (PR-1)

- [x] 0.1 Delete `package-lock.json` (npm lockfile removed; pnpm is the only package manager)
- [x] 0.2 Create `.npmrc` with security hardening (engine-strict, audit-level=high, etc.)
- [x] 0.3 Create `.pnpmrc` with pnpm-specific config (strict-peer-deps=false, etc.)
- [x] 0.4 Verify `package.json` scripts (no `npm` references; vite/tsc/vitest only)
- [x] 0.5 Add `engines` field to `package.json` (node>=20, pnpm>=9)
- [x] 0.6 Run `pnpm install` → `pnpm-lock.yaml` generated (67 KB, 178 packages)
- [x] 0.7 Run `pnpm run test` → 422/422 tests pass
- [x] 0.8 Run `pnpm run build` → production SPA bundle succeeds (404 KB JS / 50 KB CSS)
- [x] 0.9 Add `package-lock.json` to `.gitignore`
- [x] 1.1.1 `pnpm add -D @tauri-apps/cli@^2.0` → 2.11.3 installed
- [x] 1.1.2 `pnpm add @tauri-apps/api@^2.0` → 2.11.1 installed
- [x] 1.2.1 Create `src-tauri/Cargo.toml` (tauri 2.0, serde, serde_json)
- [x] 1.2.2 Create `src-tauri/build.rs` (tauri_build::build())
- [x] 1.2.3 Create `src-tauri/tauri.conf.json` (devUrl=http://localhost:5173, frontendDist=../dist)
- [x] 1.2.4 Create `src-tauri/src/main.rs` (calls musica_lib::run())
- [x] 1.2.5 Create `src-tauri/src/lib.rs` (minimal Tauri Builder stub)
- [x] 1.2.6 Create placeholder icons (32x32, 128x128, 128x128@2x, icon.ico, icon.icns)
- [x] 1.3.1 Vite `clearScreen: false` (so Cargo output is visible)
- [x] 1.3.2 Vite `envPrefix: ['VITE_', 'TAURI_']`
- [x] 1.3.3 Vite `server.port: 5173`
- [x] 1.3.4 Vite `server.strictPort: true`
- [x] 1.3.5 Vite `server.host: 'localhost'` (Subsonic traffic goes through Tauri :4533, not Vite)
- [x] 1.4.1 `.gitignore` adds `src-tauri/target/`
- [x] 1.4.2 `Cargo.lock` committed for src-tauri (binary reproducibility)
- [x] 1.4.3 `.gitignore` ignores `package-lock.json`
- [x] 1.5.1 `cd src-tauri && cargo check` → PASS (48s after first dep download)
- [x] 1.5.2 `pnpm install` → Tauri deps resolve (240 packages, esbuild postinstall approved)
- [x] 1.5.3 `pnpm run test` → 422/422 pass
- [x] 1.5.4 `pnpm run build` → production bundle succeeds
- [x] 1.5.5 `cd src-tauri && cargo build` → PASS (1m 53s; 180MB debug binary produced)
- [ ] 1.5.6 `cd src-tauri && cargo tauri build` (release + bundle) — **DEFERRED to user** (10-15 min; documented in README)
- [x] 1.6.1 README created with Tauri section, pnpm requirement, scripts, project layout

## Phase 2: Subsonic Server (PR-2 to PR-4)

### PR-2 (server skeleton + 4 read endpoints) — DONE
- [x] 2.1.1 Add axum/tokio/tower/tower-http/tracing deps to `src-tauri/Cargo.toml`
- [x] 2.1.2 Create `src-tauri/src/subsonic/mod.rs` (module decl + re-exports)
- [x] 2.1.3 Create `src-tauri/src/subsonic/error.rs` (`SubsonicError` enum, codes 0/10/20/30/40/41/50/60/70, envelope helper)
- [x] 2.1.4 Create `src-tauri/src/subsonic/auth.rs` (md5 token validation, `require_auth` middleware)
- [x] 2.1.5 Create `src-tauri/src/subsonic/response.rs` (`ok()` / `err()` builders)
- [x] 2.1.6 Implement `ping` handler (no auth)
- [x] 2.1.7 Implement `getLicense` handler (no auth)
- [x] 2.1.8 Create `src-tauri/src/subsonic/router.rs` (`build_router(state)`)
- [x] 2.2.1 Implement `getMusicFolders` handler (auth)
- [x] 2.2.2 Define `AppState` in `state.rs` + config loader in `config.rs`
- [x] 2.2.3 Apply `require_auth` middleware to protected routes (getMusicFolders, getArtists)
- [x] 2.2.4 Implement `getArtists` handler (placeholder; real FileScanner wire-up in PR-3+)
- [x] 2.3.1 Add `http-body-util` dev-dep + `__test_support` re-exports
- [x] 2.3.2 Test `ping` envelope (200, status=ok, version=1.16.1)
- [x] 2.3.3 Test `getLicense` (200, license.valid=true)
- [x] 2.3.4 Test `getMusicFolders` with invalid creds → code 40
- [x] 2.3.5 Test `getMusicFolders` with valid auth → folder.id=1
- [x] 2.3.6 Test `getArtists` with valid auth → has artists.index[0].name
- [x] 2.3.7 Test error envelope shape on auth failure (code+message)
- [x] 2.3.8 Test CORS preflight (`OPTIONS` → 200, `Access-Control-Allow-Origin: *`)
- [x] 2.4.1 Wire server into `lib.rs` (port 4533 with 4534–4538 fallback)
- [x] 2.4.2 Initialize `tracing_subscriber` with `RUST_LOG=info` default
- [x] 2.4.3 Add CORS layer (`AllowOrigin::any()`, GET/POST/OPTIONS)
- [x] 2.4.4 Add Tauri command `get_subsonic_port()`
- [x] 2.4.5 Emit `subsonic:ready` event with `{port, url}`
- [x] 2.5.1 Frontend `main.tsx` calls `invoke('get_subsonic_port')` + logs URL
- [x] 2.5.2 Frontend listens for `subsonic:ready` event + logs
- [x] 2.5.3 Create `src/types/subsonic.ts` (`SubsonicServerInfo` interface)
- [x] 2.5.4 Wrap Tauri calls in `VITE_ENABLE_SUBSONIC !== 'false'` feature flag
- [x] 2.6.1 `pnpm test` → 422/422 pass
- [x] 2.6.2 `pnpm run build` → production bundle succeeds (~406 KB JS / 50 KB CSS)
- [x] 2.6.3 `cargo check` → compiles
- [x] 2.6.4 `cargo test` → 20/20 Rust tests pass (10 unit + 10 integration)
- [x] 2.6.5 `cargo build` → debug binary builds clean
- [x] 2.6.6 Manual smoke: server starts on :4533, all 4 endpoints respond correctly (curl-verified), CORS preflight works

### PR-3 (browse + stream) — DONE
- [x] 3.1.1 Add deps: lofty, walkdir, mime_guess, tokio-util (io), thiserror, tempfile (dev)
- [x] 3.1.2 Create `src-tauri/src/library/mod.rs` and `library/scan.rs`
- [x] 3.1.3 Define Track/Album/Artist/LibraryCache in `library/types.rs`
- [x] 3.1.4 Implement `scan_library(root)` walking .flac/.mp3/.ogg/.opus/.m4a/.wav via lofty
- [x] 3.1.5 Add `LibraryCache::load_or_scan(root)` with `~/.config/musica/library_cache.json` cache (atomic tmp+rename, 1h staleness, root/file-count invalidation)
- [x] 3.1.6 Hook `load_or_scan` into `lib.rs` startup; pass as `Arc<LibraryCache>` in `AppState`
- [x] 3.2.1-3.2.4 Implement `getArtist.view` (full artist detail with album list)
- [x] 3.3.1-3.3.3 Implement `getAlbum.view` (full album with songs including all Subsonic-required fields)
- [x] 3.4.1-3.4.3 Implement `getMusicDirectory.view` (root listing of artists/albums/root tracks)
- [x] 3.5.1-3.5.7 Implement `stream.view` with HTTP Range support (200 full / 206 partial / 416 invalid / 404 unknown)
- [x] 3.6.1 (W1) Extract `bind_with_fallback` into `net.rs` with injectable bind_fn closure; 5 unit tests
- [x] 3.6.2 (W2) Add `.fallback(unknown_route_envelope)` to router returning code 70 envelope
- [x] 3.7.1-3.7.3 Add 14 new integration tests (3 getArtist + 2 getAlbum + 2 getMusicDirectory + 1 fallback + 6 stream); all 20 existing tests still pass
- [x] 3.8.1 `pnpm test` → 422/422 pass
- [x] 3.8.2 `pnpm run build` → production bundle succeeds (~406 KB JS / 50 KB CSS)
- [x] 3.8.3 `cargo check` → 0 warnings, 0 errors
- [x] 3.8.4 `cargo test` → 60/60 Rust tests pass (36 unit + 24 integration)
- [x] 3.8.5 `cargo build` → debug binary builds clean (235 MB; +29 MB vs PR-2 for lofty + walkdir + tokio-util + thiserror + mime_guess)
- [x] 3.8.6 Real-socket smoke test added (`real_socket_smoke_stream_range`) binding `TcpListener` and sending raw HTTP Range request

### PR-4 (artwork + scrobble + setAutoDj) — DONE
- [x] 2.6 `getCoverArt` handler — binary image bytes via `lofty::Picture::data()`, MIME from `Picture::mime_type()`, in-memory `Arc<RwLock<HashMap<String, CachedPicture>>>` cache, 1x1 transparent PNG fallback when no embedded picture is found. `size` query param accepted but ignored (no resizing per design).
- [x] 2.7 `getSong` handler — single track detail; reuses the song projection from `getAlbum` (id, parent, title, album, artist, track, year, size, contentType, suffix, duration, bitRate, path, coverArt, albumId, artistId, genre). Code 70 on unknown id. Plus `scrobble` handler: in-memory `Arc<Mutex<VecDeque<Scrobble>>>` with FIFO drop at 100, dedup on `(track_id, played_at)` tuple, missing track id logged but accepted (Symfonium sends scrobbles after stream completion).
- [x] 2.8 `setAutoDj` custom action — DD7 non-Subsonic POST endpoint, Arc-shared `RwLock<bool>` flag with Tauri command `get_auto_dj_enabled`, emits `dj:auto-dj-changed` event on toggle. CORS `*` already in place from PR-2.
- [x] 2.9 Frontend wiring — `src/main.tsx` listens for `dj:auto-dj-changed`, reads initial state via `invoke('get_auto_dj_enabled')`, both gated by `VITE_ENABLE_AUTO_DJ !== 'false'`.
- [x] 2.10 Carry-forwards — S2 (open-ended `bytes=N-` + suffix `bytes=-M` Range integration tests) and S3 (no-auth → code 40 per new endpoint) RESOLVED.
- [x] 2.11 Verification — 422/422 JS + 89/89 Rust (46 unit + 43 integration) pass; `cargo check` 0 warnings; `cargo build` clean (232 MB debug binary); `real_socket_smoke_get_cover_art` + `real_socket_smoke_set_auto_dj_post` added per PR-3 verify recommendation.

## Phase 3: Library Analysis (PR-5 to PR-7)

- [x] 3.1 Create `src/stores/djStore.ts` (per design) — PR-5
- [x] 3.2 DJ i18n strings `translations/{en,es}.ts` — PR-5
- [x] 3.3 `QrServerPanel.tsx` + wire into `NavigationSidebar.tsx` — PR-5 (DjSidebarSection slot, djSection prop, i18n modal)
- [x] 3.4 Add `essentia.js` + WASM loader deps — PR-6 (`essentia.js@^0.1.3`, `vite-plugin-wasm@^3.6.0`, `vite-plugin-top-level-await@^1.6.0`; `services/analysis/loader.ts` caches the singleton WASM module)
- [x] 3.5 Create `services/analysis/worker.ts` — PR-6 (testable `runAnalysis` core + Web-Worker message loop with FIFO serialization; pluggable fetchBytes/decode/extract hooks for fast/OOM-free unit tests)
- [x] 3.6 `camelot.ts` (24 codes) — PR-6 (`keyToCamelot`, `compatibility`, `camelotToDisplay`, `parseCamelot`, enharmonic aliases, ±1 mod-12 adjacency; 26 unit tests covering all 24 wheel entries)
- [x] 3.7 Bridge worker → Tauri `analyze_track` — PR-6 (`src-tauri/src/analysis/mod.rs` defines the `AnalysisResult` enum + `analyze_track` stub; registered in `lib.rs` `invoke_handler!`; 2 Rust unit tests pin the contract)
- [x] 3.8 `rusqlite` schema (bpm, key, camelot, ts) — PR-7
- [x] 3.9 Background queue Rust (recency, ≥10/min) — PR-7
- [x] 3.10 Hook FileScanner new-track → enqueue — PR-7

## Phase 4: Auto-DJ Engine + Crossfade (PR-8 to PR-10)

- [x] 4.1 `Camelot.compatibility` + `BpmFilter` scoring — PR-8 (`services/autoDj/bpmFilter.ts` with `delta`/`passes`/`isPreferred`, `services/autoDj/camelotScorer.ts` wrapping PR-6 `compatibility` into `score`/`isCompatible`/`verdict`)
- [x] 4.2 `AutoDjEngine.selectNext` + fallback — PR-8 (`services/autoDj/engine.ts`: eligible filter → score → compatible set → `pickTop` → `fallbackPick` over `fallbackLookahead` window; `nextFromAutoDj` wired into `queueStore`)
- [x] 4.3 Unit tests all scoring branches — PR-8 (17 `bpmFilter` + 9 `camelotScorer` + 33 `engine` = 59 new tests; +2 `queueStore.nextFromAutoDj`; +0 `djStore` — the existing 20 tests cover the `analysisByPath` merge)
- [x] 4.4 `AudioEngine.ts` emit `trackending` — PR-9 (added `onTrackEnding` event to `AudioEngineEvents`, `setTrackEndingLeadTime` to the public API, 3-band BiquadFilter series per deck wired in `ensureContext`, `maybeFireTrackEnding` driven by the browser `timeupdate` tick, `getCrossfadeNodes` exposes the per-deck gain + EQ nodes to the coordinator; +14 AudioEngine tests pin the event's "fire once per loaded track" / lead time behaviour)
- [x] 4.5 `CrossfadeCoordinator.ts` GainNode ramps — PR-9 (new `services/audio/CrossfadeCoordinator.ts`; `scheduleCrossfade(trackAEndTime, trackBStartAt, trackId, options)` schedules `linearRampToValueAtTime` on `trackAGain` (1→0) and `trackBGain` (0→1) over the crossfade window; `cancel()` clears via `AudioParam.cancelScheduledValues`; +13 Coordinator tests pin the gain ramp schedule + invalid-input guard)
- [x] 4.6 3-band EQ swap (BiquadFilter) last 4s — PR-9 (per-deck lowshelf / peaking / highshelf BiquadFilters wired into the audio graph at 200 Hz / 1 kHz / 4 kHz; coordinator ramps all 6 filter `gain` AudioParams from `eqProfileA` to `eqProfileB` over the last `eqRampDurationSec` of A; new `services/audio/eqProfile.ts` defines `EqProfile`, `FLAT_PROFILE`, `eqProfileForFadeOut(trackIndex)`, and `eqProfileRamp` for the linear-interpolated ramp arrays; +8 eqProfile tests + 1 Coordinator helper test pin the EQ swap semantics)
- [x] 4.7 Unit tests gain + EQ ramps — PR-9 (+41 new tests: 14 AudioEngine + 8 eqProfile + 19 CrossfadeCoordinator = all ramp schedules covered, including invalid inputs, defaults, mirror-image EQ curves, cancel idempotency, and the re-arming pre-cleanup pass)
- [x] 4.8 `DjToggle.tsx` + `CrossfadePreview.tsx` + `AnalysisStatus.tsx` (PR-5 placed these; PR-10 verified end-to-end wiring: DjToggle reads `isAutoDjEnabled` from djStore, CrossfadePreview slider writes `crossfadeDurationSec` via keyboard + drag, AnalysisStatus renders `queueLength` / `processedCount` / `lastAnalyzed` from `djStore.analysisProgress` + shows the i18n idle placeholder when empty). PR-10 also added a Skip-transition button (`djStore.isAutoDjEnabled` gated) that calls `playerController.cancelCurrentCrossfade()` — the controller delegates to the cached `CrossfadeCoordinator.cancel()`.
- [x] 4.9 Wire djStore into `playerController.ts` — PR-9 (`onTrackEnding` listener on the controller; `syncAutoDjLeadTime` pushes `max(dj.crossfadeDurationSec, player.crossfadeSeconds)` to the engine on every crossfade change + AudioContext init; controller calls `queueStore.nextFromAutoDj` → `CrossfadeCoordinator.scheduleCrossfade` + `engine.crossfadeTo` when Auto-DJ is enabled; silent skip when no compatible candidate; +6 controller tests cover enabled/disabled/no-track/no-candidate branches)

## Phase 5: E2E + Verification (PR-11)

- [x] 5.1 Symfonium: connect, browse, stream, seek — Real-TCP smoke against
  the headless `musica-server` binary verified all 11 endpoints against a
  real FLAC file (`/tmp/pr11-test-lib/test.flac`, 68 273 B, 5 s). See
  `manual-e2e-evidence.md` for the curl matrix. Symfonium-specific setup
  lives in `USER_GUIDE.md`; the verification host has no Android device
  so the curl matrix stands as the protocol-level proof.
- [x] 5.2 Toggle Auto-DJ from phone — `setAutoDj.view?enabled=true|false`
  exercised end-to-end; the handler updates the shared `Arc<RwLock<bool>>`
  and emits `dj:auto-dj-changed` (verified in PR-4). Phone-toggle UI path
  documented in `USER_GUIDE.md` §7.
- [x] 5.3 Update README + Symfonium config — `README.md` rewritten with
  full Subsonic + Auto-DJ sections, headless binary instructions, and a
  compatible-clients table. `USER_GUIDE.md` (NEW) walks through
  Symfonium / DSub / Substreamer setup step by step. `CHANGELOG.md`
  (NEW) captures the v1.0 release notes.
- [x] 5.4 Full suite: 648 JS + 114 Rust pass — see `Verification Results`
  in `apply-progress-pr11.md`. All tests green; build clean; cargo check
  clean.
- [x] 5.5 Headless `musica-server` binary — `src-tauri/src/bin/musica-server.rs`
  + `musica_lib::run_server_only()` added in PR-11 so the E2E smoke can
  hit a real TCP socket on systems where the Tauri GUI can't initialise.
  Also genuinely useful for NAS / Pi / CI deployments.
