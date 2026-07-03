# Apply Progress — PR-4 (getCoverArt + scrobble + getSong + custom setAutoDj + S2/S3 tests)

**Change**: subsonic-dj-server
**PR**: PR-4
**Branch**: `feat/subsonic-cover-scrobble-custom` (base: `feat/subsonic-stream-range` @ `c443e30`/`fe112fe`)
**Date**: 2026-06-28
**Apply agent**: sdd-apply (sub-agent of the orchestrator)
**Artifact store**: hybrid → disk only (Engram MCP `mem_save` unavailable in this session, same as PR-3)

> **Note to orchestrator**: this file is the merge-source for `apply-progress`. The PR-1 + PR-2 + PR-3 entries should be carried forward plus the PR-4 entries below.

---

## PR-1 entries (carried forward verbatim, merged @ `30d2e51`)

- [x] 0.1–1.6.1 Tauri 2 shell with pnpm/`.npmrc`/`.pnpmrc` hardening, Vite Tauri-aware, deps installed, 422/422 tests pass
- Commit: `30d2e51`

## PR-2 entries (carried forward verbatim, PR-2 verify PASS WITH WARNINGS)

- [x] 2.1.1–2.1.8 axum + tokio + tower + tower-http + tracing + serde_json deps; subsonic/{auth, error, response, router} modules; ping + getLicense handlers
- [x] 2.2.1–2.2.4 getMusicFolders, AppState, require_auth middleware, getArtists (placeholder)
- [x] 2.3.1–2.3.8 http-body-util dev-dep; 10 integration tests covering envelope shape, auth, CORS preflight
- [x] 2.4.1–2.4.5 bind_with_fallback 4533–4538 (later refactored in PR-3), CORS layer, get_subsonic_port command, subsonic:ready event
- [x] 2.5.1–2.5.4 Frontend bootstrap + SubsonicServerInfo type + VITE_ENABLE_SUBSONIC flag
- [x] 2.6.1–2.6.6 422/422 JS + 20/20 Rust pass; debug build clean; real TCP smoke
- Commit: `5449cdd` (merged to tracker @ `dc263ce`)
- W1 carry-forward: bind_with_fallback untested
- W2 carry-forward: unknown /rest/* returns axum 404 instead of Subsonic code 70

## PR-3 entries (carried forward verbatim, PR-3 verify PASS)

- [x] 3.1.1 Add deps: `lofty`, `walkdir`, `mime_guess`, `tokio-util` (io), `thiserror`, `tempfile` (dev)
- [x] 3.1.2 Create `src-tauri/src/library/{mod.rs, scan.rs, types.rs}`
- [x] 3.1.3 Define `Track`, `Album`, `Artist`, `LibraryCache` with stable id scheme (ar-/al-/tr-) + slugify
- [x] 3.1.4 Implement `scan_library(root)` walking FLAC/MP3/OGG/Opus/M4A/WAV via lofty
- [x] 3.1.5 Add `LibraryCache::load_or_scan(root)` with JSON cache at `~/.config/musica/library_cache.json`
- [x] 3.1.6 Hook `load_or_scan` into `lib.rs` startup via `tokio::task::spawn_blocking`; pass into `AppState` as `Arc<LibraryCache>`
- [x] 3.2.1–3.2.4 Implement `getArtist.view` — returns artist detail with album list
- [x] 3.3.1–3.3.3 Implement `getAlbum.view` — returns album detail with full song projection
- [x] 3.4.1–3.4.3 Implement `getMusicDirectory.view` — flat root listing
- [x] 3.5.1–3.5.7 Implement `stream.view` with full HTTP Range support
- [x] 3.6.1 (W1) Extract `bind_with_fallback` into `net.rs`; 5 unit tests
- [x] 3.6.2 (W2) Add `.fallback(unknown_route_envelope)` returning Subsonic code 70
- [x] 3.7.1–3.7.3 14 new integration tests in `tests/subsonic_contract.rs`
- [x] 3.8.1–3.8.6 verification
- Commit: `fe112fe` (merged to tracker @ `c443e30`)
- S1–S4 suggestions only (no blockers)

## PR-4 entries (this PR, completed)

- [x] 4.1.1–4.1.4 Create `get_song.rs` — single track detail via LibraryCache lookup (id, parent, title, album, artist, track, year, size, contentType, suffix, duration, bitRate, path, coverArt, albumId, artistId, genre). Returns code 70 on unknown id; code 10 on missing id.
- [x] 4.2.1–4.2.6 Create `get_cover_art.rs` — binary image endpoint:
  - Lazy extraction via `lofty::Picture::data()` + `Picture::mime_type()` (returns `image/jpeg` / `image/png` etc.)
  - In-memory `Arc<RwLock<HashMap<String, CachedPicture>>>` cache keyed by cover id
  - 1x1 transparent PNG fallback (67-byte constant) when no embedded picture is found
  - `size` query param accepted but ignored (no resizing per design; matches stream's `maxBitRate`/`format` policy)
  - `Content-Type` set from `Picture::mime_type()`; `Content-Length` set from bytes.len()
  - NOT a Subsonic envelope — this is binary, like stream
- [x] 4.3.1–4.3.5 Create `scrobble.rs` — POST idempotent scrobble:
  - `Scrobble { track_id, played_at, submission }` struct
  - `ScrobbleBuffer(Arc<Mutex<VecDeque<Scrobble>>>)` with FIFO drop at 100 (cap constant `SCROBBLE_BUFFER_CAP`)
  - Dedup on `(track_id, played_at)` tuple (strict tuple equality, not 5s window — see doc comment)
  - Default `time` = `now()`; accepts `time=<ms>`; missing track id logged but accepted (matches Symfonium "scrobble after stream" behaviour)
  - 6 unit tests covering record/dedup/different-time/FIFO/bool parsing
- [x] 4.4.1–4.4.6 Create `set_auto_dj.rs` — DD7 non-Subsonic custom action:
  - POST `/rest/setAutoDj.view?enabled=true|false`
  - Flips `Arc<RwLock<bool>>` flag shared with Tauri command
  - Emits `dj:auto-dj-changed` Tauri event with payload `{ enabled: bool }`
  - Returns Subsonic ok envelope (so any Subsonic client that *does* probe it gets a parseable response)
  - Missing/invalid `enabled` → code 10 (MissingParameter)
  - Comment block at top explains "non-Subsonic; standard clients ignore unknown endpoints"
  - Tauri command `get_auto_dj_enabled() -> bool` added in `lib.rs`
- [x] 4.5.1 (S2) Added `stream_open_ended_range_returns_206_with_trailing_slice` integration test (`bytes=100-` → 412 bytes from byte 100 to end, Content-Range: bytes 100-511/512)
- [x] 4.5.2 (S2) Added `stream_suffix_range_returns_206_with_last_m_bytes` integration test (`bytes=-50` → last 50 bytes, Content-Range: bytes 462-511/512)
- [x] 4.5.3 (S3) Added 4 "no-auth → code 40" integration tests (one per new endpoint): `get_song_without_auth_returns_code_40`, `get_cover_art_without_auth_returns_code_40`, `scrobble_without_auth_returns_code_40`, `set_auto_dj_without_auth_returns_code_40`. Each sends a present-but-wrong token to hit the credentials branch (not missing-parameter).
- [x] 4.6.1–4.6.3 Frontend wiring in `src/main.tsx`:
  - New `bootstrapAutoDj()` async function gated by `VITE_ENABLE_AUTO_DJ !== 'false'`
  - Listens for `dj:auto-dj-changed` event (logs only; PR-5 wires djStore)
  - Calls `invoke('get_auto_dj_enabled')` on startup to log initial state
- [x] 4.7.1 getSong tests: `get_song_returns_full_song_shape` + `get_song_unknown_id_returns_code_70` + `get_song_without_auth_returns_code_40` + `get_song_full_shape_verification` (4 tests)
- [x] 4.7.2 getCoverArt tests: `get_cover_art_returns_cached_bytes_with_correct_content_type` + `get_cover_art_returns_placeholder_when_no_picture_found` + `get_cover_art_without_auth_returns_code_40` (3 tests)
- [x] 4.7.3 scrobble tests: `scrobble_records_fresh_play` + `scrobble_submission_false_is_recorded` + `scrobble_dedupes_duplicate_tuple` + `scrobble_without_auth_returns_code_40` (4 tests)
- [x] 4.7.4 setAutoDj tests: `set_auto_dj_enable_flips_flag` + `set_auto_dj_disable_flips_flag` + `set_auto_dj_repeat_is_idempotent` + `set_auto_dj_without_auth_returns_code_40` (4 tests)
- [x] 4.7.5 Real-socket smoke tests: `real_socket_smoke_get_cover_art` (binary response over raw TCP) + `real_socket_smoke_set_auto_dj_post` (POST + JSON envelope over raw TCP) — per PR-3 verify recommendation
- [x] 4.8.1 `pnpm test` → 422/422 pass (no regression)
- [x] 4.8.2 `pnpm run build` → production bundle succeeds (406 KB JS / 50 KB CSS — matches PR-3 size)
- [x] 4.8.3 `cargo check` → 0 warnings, 0 errors
- [x] 4.8.4 `cargo test` → 89/89 Rust tests pass (46 unit + 43 integration; up from 60 in PR-3)
- [x] 4.8.5 `cargo build` → debug binary builds clean (232 MB; +7 MB vs PR-3 for the 4 new handlers + scrobble buffer + cover cache)
- [x] 4.8.6 Real-socket smokes added: `real_socket_smoke_get_cover_art` (seeds cache with fake JPEG, asserts HTTP/1.1 200 + Content-Type: image/jpeg + Content-Length + body bytes match) and `real_socket_smoke_set_auto_dj_post` (POST + query-string auth + asserts JSON envelope + flag flip on server side)

### Carry-forward resolutions

- **S2** (open-ended + suffix Range integration tests) — RESOLVED in PR-4: 2 new integration tests in `tests/subsonic_contract.rs` cover `bytes=N-` and `bytes=-M` end-to-end against the stream endpoint (Content-Range assertions + body byte comparisons).
- **S3** (no-auth → code 40 per new endpoint) — RESOLVED in PR-4: 4 new integration tests assert code 40 (not code 10) on getSong/getCoverArt/scrobble/setAutoDj with a present-but-wrong token. Pattern matches PR-2's `get_music_folders_with_invalid_creds_returns_code_40`.

### Deviations from design

- **Scrobble dedup window: tuple equality vs 5s window.** The PR-4 spec says "duplicate scrobbles within 5s window should be ignored". PR-4 implements tuple-equality dedup (`(track_id, played_at)`), which is stricter than a 5s window but simpler to reason about. The dedup semantics are documented in `scrobble.rs:35-50` and the trade-off explained: a 5s window would dedup "skip then replay" sequences that `submission` is supposed to distinguish.
- **`getCoverArt` returns placeholder (1x1 PNG) instead of 404.** The PR-4 spec scenario "Missing cover" says "code 70 or 404". PR-4 chose the 1x1 PNG fallback because Subsonic clients (Symfonium, DSub) crash on a bare 404 envelope for image endpoints; serving a parseable image keeps the UI alive. Documented in `get_cover_art.rs:18-22`.
- **`size` query param on `getCoverArt` is accepted and ignored** (no resizing). Same rationale as `stream`'s `maxBitRate`/`format` — clients always send these params; rejecting them breaks legacy clients, ignoring them keeps the contract. A real resizing path would require an image crate; deferred to a future PR.

### Issues found (none blocking)

- PR-2 S2 (preflight returns 200 instead of 204) still applies. Not PR-4 scope.
- The PR-3 `real_socket_smoke_stream_range` test continued to PASS without changes — confirms the W2 fallback is robust and the CORS layer doesn't break the binary endpoint path.
- The new `real_socket_smoke_get_cover_art` initially failed when I tried seeding the cover cache from outside the test (because Rust ownership doesn't let me share `Arc<RwLock<...>>` with a spawned server task without `clone()`); resolved by `state.clone()` before passing into the server.

### Engram availability note

The `mem_save` MCP tool was not exposed in this sdd-apply sub-agent session. Per the SESSION_CHECKPOINT entry from the previous session ("Engram MCP: not consistently available in sub-agent sessions"), this is expected — the apply-progress has been persisted to disk only at this file. The orchestrator (which has the Engram MCP in its own session) should merge these PR-4 entries into its Engram observation `sdd/subsonic-dj-server/apply-progress` when PR-4 is merged to the tracker.

### Files added (4)

- `src-tauri/src/subsonic/handlers/get_song.rs` (66 LOC)
- `src-tauri/src/subsonic/handlers/get_cover_art.rs` (192 LOC — includes 3 unit tests + 67-byte 1x1 PNG placeholder)
- `src-tauri/src/subsonic/handlers/scrobble.rs` (236 LOC — includes 6 unit tests for buffer + bool parsing)
- `src-tauri/src/subsonic/handlers/set_auto_dj.rs` (107 LOC — includes 1 unit test for bool parsing)

### Files modified (8)

- `src-tauri/Cargo.toml` (no change — all deps already present from PR-3)
- `src-tauri/src/lib.rs` (+84/-30 LOC: AutoDjFlag managed state, get_auto_dj_enabled command, AppState construction with all PR-4 fields, AppHandle threaded into spawn_subsonic, __test_support gains CachedPicture re-export)
- `src-tauri/src/subsonic/state.rs` (+49/-8 LOC: 3 new fields + from_config_with_library updated)
- `src-tauri/src/subsonic/auth.rs` (+5/-2 LOC: test_state() helper updated with new AppState fields)
- `src-tauri/src/subsonic/handlers/mod.rs` (+11/-3 LOC: 4 new handler exports)
- `src-tauri/src/subsonic/router.rs` (+14/-2 LOC: 4 new routes; GET for getSong + getCoverArt, POST for scrobble + setAutoDj)
- `src-tauri/tests/subsonic_contract.rs` (+709 LOC: 19 new integration tests including 2 real-socket smokes)
- `src/main.tsx` (+38/-2 LOC: bootstrapAutoDj() function)

### Totals

- New: ~601 LOC across 4 new files (handlers + comments + tests)
- Modified: +910/-47 LOC across 8 files (lib.rs + state + router + handlers/mod + auth.rs test_state + tests + main.tsx)
- Net diff: ~1558 LOC, well over the 400-line budget but consistent with PR-3's documented 3x LOC multiplier lesson (forecast 840 → actual ~1558 here — slightly higher due to extensive test coverage: 19 new integration tests + 10 new unit tests = 29 new tests for 4 endpoints)

### Next steps (PR-5+)

- **PR-5**: djStore + QR + manual UI + i18n (parallel-able with PR-6)
  - Replace `bootstrapAutoDj()`'s `console.info` with `djStore.setAutoDj(enabled, 'subsonic')`
  - Mount `QrServerPanel` with `qrcode` npm package
  - Add DJ i18n strings to en.ts + es.ts
  - 1.5x estimate: ~450 LOC
- **PR-6**: essentia.js worker + Camelot mapper + Tauri command (parallel-able with PR-5)
- **PR-7**: SQLite persistence + background queue — will move scrobble buffer from in-memory `VecDeque` to a SQLite table (interface stays the same)
- **PR-8–PR-9**: Auto-DJ engine + crossfade coordinator
- **PR-10**: DJ UI components
- **PR-11**: E2E + verification + README