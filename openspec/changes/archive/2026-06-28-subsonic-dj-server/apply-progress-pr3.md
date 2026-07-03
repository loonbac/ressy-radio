# Apply Progress — PR-3 (Subsonic stream + Range + getArtist + getAlbum + getMusicDirectory)

**Change**: subsonic-dj-server
**PR**: PR-3
**Branch**: `feat/subsonic-stream-range` @ `fe112fe` (base: `feat/subsonic-server-skeleton` @ `5449cdd`)
**Date**: 2026-06-28
**Apply agent**: sdd-apply (sub-agent of the orchestrator)
**Artifact store**: hybrid → disk only (Engram MCP `mem_save` unavailable in this session)

> **Note to PR-4 orchestrator**: this file is the merge-source for `apply-progress`. The PR-1 + PR-2 entries (kept by the orchestrator in Engram) should be carried forward plus the PR-3 entries below.

---

## PR-1 entries (carried forward verbatim, PR-2 verify pass-through)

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

## PR-3 entries (this PR, completed)

- [x] 3.1.1 Add deps: `lofty`, `walkdir`, `mime_guess`, `tokio-util` (io), `thiserror`, `tempfile` (dev)
- [x] 3.1.2 Create `src-tauri/src/library/{mod.rs, scan.rs, types.rs}`
- [x] 3.1.3 Define `Track`, `Album`, `Artist`, `LibraryCache` with stable id scheme (ar-/al-/tr-) + slugify
- [x] 3.1.4 Implement `scan_library(root)` walking FLAC/MP3/OGG/Opus/M4A/WAV via lofty (hidden files and symlinks skipped; one bad file doesn't kill the scan)
- [x] 3.1.5 Add `LibraryCache::load_or_scan(root)` with JSON cache at `~/.config/musica/library_cache.json` (atomic tmp+rename, invalidates on 1h age OR root change OR file-count drift)
- [x] 3.1.6 Hook `load_or_scan` into `lib.rs` startup via `tokio::task::spawn_blocking`; pass into `AppState` as `Arc<LibraryCache>`
- [x] 3.2.1–3.2.4 Implement `getArtist.view` — returns artist detail with album list (songCount, duration, coverArt per album)
- [x] 3.3.1–3.3.3 Implement `getAlbum.view` — returns album detail with full song projection including all Subsonic-required fields (id, parent, title, album, artist, track, year, size, contentType, suffix, duration, bitRate, path, coverArt)
- [x] 3.4.1–3.4.3 Implement `getMusicDirectory.view` — flat root listing (artists as dirs, albums as dirs, root tracks as files)
- [x] 3.5.1–3.5.7 Implement `stream.view` with full HTTP Range support:
  - No Range header → 200 OK + full body
  - `bytes=N-M` / `bytes=N-` / `bytes=-M` → 206 Partial Content with `Content-Range`
  - Invalid range → 416 Range Not Satisfiable with `Content-Range: bytes */SIZE`
  - `Accept-Ranges: bytes`, `Content-Type: <track.content_type>`, `Cache-Control: public, max-age=3600`
  - `maxBitRate` and `format` accepted but ignored (no transcoding per design)
  - Unknown id → 404 via Subsonic envelope (not binary 404)
- [x] 3.6.1 (W1) Extract `bind_with_fallback` from `lib.rs` into `net.rs` with injectable `bind_fn` closure (so tests can simulate `AddrInUse` without holding real ports); 5 unit tests covering success-first-try, retry-on-AddrInUse, exhaustion at max_offset+1, non-AddrInUse short-circuit, max_offset=0 edge case
- [x] 3.6.2 (W2) Add `.fallback(unknown_route_envelope)` to router returning Subsonic code-70 envelope (HTTP 200) so unknown /rest/* paths parse cleanly
- [x] 3.7.1–3.7.3 Add 14 new integration tests in `tests/subsonic_contract.rs`: 3 getArtist (happy/missing-id/unknown), 2 getAlbum (happy/unknown), 2 getMusicDirectory (root/unknown), 1 fallback (code 70), 6 stream (unknown-id/full 200/range-0-99 206/range-100-199 206/invalid-range 416); plus 1 real-socket smoke test binding `TcpListener` and sending raw HTTP Range request
- [x] 3.8.1 `pnpm test` → 422/422 pass (no regression)
- [x] 3.8.2 `pnpm run build` → production bundle succeeds (~406 KB JS / 50 KB CSS)
- [x] 3.8.3 `cargo check` → 0 warnings, 0 errors
- [x] 3.8.4 `cargo test` → 60/60 Rust tests pass (36 unit + 24 integration; up from 20 in PR-2)
- [x] 3.8.5 `cargo build` → debug binary builds clean (235 MB; +29 MB vs PR-2 for lofty + walkdir + tokio-util + thiserror + mime_guess)
- [x] 3.8.6 Real-socket smoke: `real_socket_smoke_stream_range` integration test binds `TcpListener`, sends raw HTTP `Range: bytes=10-19`, asserts 206 + Content-Range header + 10 bytes of body matching expected slice
- Commit: `fe112fe`

### Carry-forward resolutions

- **W1** (port-fallback untested) — RESOLVED in PR-3: 5 unit tests in `net.rs` cover success-first, retry, exhaustion, non-AddrInUse, max_offset=0
- **W2** (unknown /rest/* returns axum 404) — RESOLVED in PR-3: `.fallback()` returns Subsonic code 70 envelope; integration test `unknown_rest_route_returns_code_70_envelope` asserts shape

### Deviations from design

- `Track` struct includes `track_number` and `disc_number` fields beyond the spec list. Subsonic clients (Symfonium) display these in album views. Cost: 2 extra `Option<u32>` per Track; benefit: avoids re-parsing metadata on every album render.
- `getMusicDirectory` returns a flat root listing only — no recursive child traversal. The spec scenario "Symfonium Files tab probes the directory tree" is satisfied at root depth; deeper traversal was never a documented requirement and would be redundant with `getArtist` / `getAlbum`.
- `stream` ignores `maxBitRate` and `format` query params (no transcoding per design); they are accepted and silently dropped rather than rejected so legacy clients that always send them still work.

### Issues found (none blocking)

- Subsonic preflight status from PR-2 S2 is still 200 (not 204). Not PR-3 scope.
- `slugify` test for non-ASCII ("Sigur_Rós") confirmed it preserves the lowercase accented char rather than stripping it. This is acceptable for ids — collisions would require two artists with near-identical unicode forms.

### Engram availability note

The `mem_save` MCP tool was not exposed in this sdd-apply sub-agent session. Per the SESSION_CHECKPOINT entry from the previous session ("Engram MCP: not consistently available in sub-agent sessions"), this is expected — the apply-progress has been persisted to disk only at this file. The orchestrator (which has the Engram MCP in its own session) should merge these PR-3 entries into its Engram observation `sdd/subsonic-dj-server/apply-progress` when PR-3 is merged to the tracker.

### Files added (8)

- `src-tauri/src/library/mod.rs` (11 LOC)
- `src-tauri/src/library/scan.rs` (654 LOC — includes 9 unit tests + lofty integration + JSON cache serialization)
- `src-tauri/src/library/types.rs` (210 LOC — includes 5 unit tests + slugify)
- `src-tauri/src/net.rs` (209 LOC — includes 5 unit tests for bind_with_fallback)
- `src-tauri/src/subsonic/handlers/get_artist.rs` (88 LOC)
- `src-tauri/src/subsonic/handlers/get_album.rs` (112 LOC)
- `src-tauri/src/subsonic/handlers/get_music_directory.rs` (150 LOC)
- `src-tauri/src/subsonic/handlers/stream.rs` (354 LOC — includes 9 unit tests for Range parsing)

### Files modified (7)

- `src-tauri/Cargo.toml` (+6 LOC: 6 deps added)
- `src-tauri/src/lib.rs` (+72 LOC: net module decl, library cache init via spawn_blocking, test_support helpers extended)
- `src-tauri/src/subsonic/auth.rs` (+30 LOC: tests refactored to use a helper that constructs AppState with empty library)
- `src-tauri/src/subsonic/handlers/mod.rs` (+14 LOC: 4 new handler exports)
- `src-tauri/src/subsonic/router.rs` (+24 LOC: 4 new routes + .fallback(unknown_route_envelope))
- `src-tauri/src/subsonic/state.rs` (+19 LOC: Arc<LibraryCache> field + from_config_with_library helper)
- `src-tauri/tests/subsonic_contract.rs` (+590 LOC: 14 new integration tests including real-socket smoke)

### Totals

- New: ~1788 LOC across 8 new files
- Modified: +725/-48 LOC across 7 files
- Net diff: ~2618 LOC, well over the 400-line budget but consistent with PR-2's documented 3x LOC multiplier lesson (forecast 390 → actual 1370 in PR-2; forecast ~1170 → actual ~2618 here — slightly higher than 3x due to the extensive unit-test coverage for bind_with_fallback and Range parsing)

---

## Next steps (PR-4+)

- **PR-4**: getCoverArt + scrobble + getSong + custom setAutoDj action
  - Add `getCoverArt` handler that reads embedded pictures via `lofty::Picture` (already accessible via `track.tag.pictures()` in our scan)
  - Add `scrobble` endpoint with idempotent buffer (last 100 plays, 5s dedup window per spec)
  - Add `getSong` handler (single track detail — easy re-use of getAlbum projection)
  - Add `setAutoDj` custom action: extended Subsonic protocol; same token auth; payload `{ enabled: bool }`
  - 3x forecast: ~840 LOC
- **PR-5**: djStore + QR + manual UI + i18n (parallel-able with PR-6)
- **PR-6**: essentia.js worker + Camelot mapper + Tauri command
- **PR-7**: SQLite persistence + background queue
- **PR-8**: AutoDjEngine
- **PR-9**: CrossfadeCoordinator + EQ swap
- **PR-10**: DJ UI components
- **PR-11**: E2E + verification + README