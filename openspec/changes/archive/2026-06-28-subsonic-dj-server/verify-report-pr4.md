# Verification Report — PR-4

**Change:** subsonic-dj-server
**PR:** PR-4 (getCoverArt + scrobble + getSong + custom setAutoDj + S2/S3 carry-forwards)
**Mode:** Standard (no Strict TDD)
**Branch:** `feat/subsonic-cover-scrobble-custom` @ `efefcfb`
**Base:** `feat/subsonic-stream-range` @ `fe112fe`
**Verified:** 2026-06-28
**Toolchain:** node v26.2.0, pnpm 11.7.0, rustc 1.96.0, cargo 1.96.0 (Arch Linux, kernel 7.0.11)

---

## Completeness Table

| Artifact | Status |
|----------|--------|
| `proposal.md` | present + aligned with PR-4 scope (4 endpoints: getSong, getCoverArt, scrobble + DD7 setAutoDj) |
| `specs/subsonic-server/spec.md` | present + verified against impl (Cover Art Serving, Idempotent Scrobble, Endpoint Set requirements covered — see Spec Compliance for two scenario deviations) |
| `specs/dj-ui/spec.md` | present + DD7 Phone Auto-DJ Toggle scenario wired (Tauri event contract exercised in code) |
| `design.md` | present + DD7 (custom action setAutoDj) reflected in `set_auto_dj.rs` with non-Subsonic comment block |
| `tasks.md` | **6/6 PR-4 tasks checked** (2.6, 2.7, 2.8, 2.9, 2.10, 2.11); PR-5..PR-11 correctly left `[ ]` |
| `verify-report-pr3.md` | reviewed for context (S2, S3 carry-forwards both resolved — see Carry-forward Status) |
| `apply-progress-pr4.md` | reviewed; claims match runtime evidence (test counts, build sizes, task checks) |

**PR-4 task breakdown (tasks.md granularity):** 2.6 (getCoverArt), 2.7 (getSong + scrobble), 2.8 (setAutoDj), 2.9 (frontend wiring), 2.10 (S2+S3 carry-forwards), 2.11 (verification) = **6/6 `[x]`**.

**apply-progress sub-item granularity:** 4.1.1–4.8.6 = ~38 sub-items, all `[x]`.

---

## Build / Tests / Coverage Evidence

All commands executed by the verify agent at runtime on `efefcfb`. No cached or assumed results.

### `pnpm run test` (Vitest)
- **PASS** — **422/422 tests**, 40 files
- Duration: 7.12s (transform 2.43s, setup 3.54s, tests 11.07s)
- Only noise: pre-existing Node 26 + jsdom `localStorage` experimental warning (identical to PR-3 baseline)
- **No regression** vs. PR-3 baseline (422 unchanged)

### `pnpm run build` (tsc --noEmit + vite build)
- **PASS** — 232 modules transformed in 1.05s
- `tsc --noEmit` clean (no TS errors)
- Bundle: `dist/assets/index-DD3MNajE.js` **406.22 kB** (gzip 121.47 kB), CSS **50.20 kB**, + lazy metadata parser chunks
- Matches apply-progress claim (~406 KB JS / 50 KB CSS) exactly

### `cargo check`
- **PASS** — Finished in 0.59s (incremental), **0 warnings, 0 errors**

### `cargo test`
- **PASS** — **89/89 tests** (up from 60 in PR-3; +29 tests)
  - **46 unit tests** in `src/lib.rs` (matches claim; was 36 in PR-3)
    - PR-4 new unit tests confirmed at runtime: `placeholder_png_is_valid_signature`, `extract_returns_none_for_missing_file`, `extract_returns_none_for_file_without_picture` (get_cover_art); `record_new_scrobble_appends`, `duplicate_tuple_is_ignored`, `different_time_is_not_a_duplicate`, `fifo_drop_after_capacity`, `parse_bool_accepts_known_truthy_and_falsy`, `parse_bool_falls_back_to_default_on_garbage` (scrobble); `parsing_distinguishes_true_false` (set_auto_dj)
  - **43 integration tests** in `tests/subsonic_contract.rs` (was 24 in PR-3; +19 new)
  - All finished in 0.01s (unit) and 0.07s (integration)
- **Key PR-4 results confirmed at runtime:**
  - **getSong (4 tests):** `get_song_returns_full_song_shape` ✅, `get_song_unknown_id_returns_code_70` ✅, `get_song_without_auth_returns_code_40` ✅, `get_song_full_shape_verification` ✅
  - **getCoverArt (3 tests):** `get_cover_art_returns_cached_bytes_with_correct_content_type` ✅ (asserts Content-Type: image/jpeg + Content-Length + body bytes match), `get_cover_art_returns_placeholder_when_no_picture_found` ✅ (asserts PNG signature + 67-byte body), `get_cover_art_without_auth_returns_code_40` ✅
  - **scrobble (4 tests):** `scrobble_records_fresh_play` ✅, `scrobble_submission_false_is_recorded` ✅, `scrobble_dedupes_duplicate_tuple` ✅ (CRITICAL — second identical tuple doesn't grow buffer, still returns ok), `scrobble_without_auth_returns_code_40` ✅
  - **setAutoDj (4 tests):** `set_auto_dj_enable_flips_flag` ✅, `set_auto_dj_disable_flips_flag` ✅, `set_auto_dj_repeat_is_idempotent` ✅, `set_auto_dj_without_auth_returns_code_40` ✅
  - **S2 carry-forward (2 tests):** `stream_open_ended_range_returns_206_with_trailing_slice` ✅ (`bytes=100-` → 412 bytes, Content-Range: bytes 100-511/512), `stream_suffix_range_returns_206_with_last_m_bytes` ✅ (`bytes=-50` → 50 bytes, Content-Range: bytes 462-511/512)
  - **Real-socket smokes (3 tests):** `real_socket_smoke_stream_range` ✅ (PR-3, still passing), `real_socket_smoke_get_cover_art` ✅ **(binds real TcpListener, seeds cover cache with fake JPEG, asserts HTTP/1.1 200 + Content-Type: image/jpeg + Content-Length + body bytes match over raw TCP)**, `real_socket_smoke_set_auto_dj_post` ✅ **(POST + query-string auth over raw TCP, asserts JSON ok envelope + flag flips to true server-side)**

### `cargo build` (debug)
- **PASS** — Finished in 2.53s, 0 warnings
- Binary: `target/debug/musica` **232 MB** (matches apply-progress claim exactly; +7 MB vs PR-3's 225 MB for the 4 new handlers + ScrobbleBuffer + cover cache + AutoDjFlag state)

### Manual smoke
- **SKIP** — `cargo run` would launch the Tauri WebView which is impractical headless. The two new real-socket smoke tests (`real_socket_smoke_get_cover_art` + `real_socket_smoke_set_auto_dj_post`) are strictly stronger evidence than one-shot `curl`: they bind real `TcpListener`s, send raw HTTP bytes (GET for binary image, POST with query-string auth for the custom action), and assert the full response (status line + headers + body) over actual loopback TCP. The getCoverArt smoke proves the binary framing; the setAutoDj smoke proves POST wiring + server-side flag mutation.

---

## Spec Compliance Matrix

| Requirement | Implementation | Test | Status |
|------------|----------------|------|--------|
| **getSong happy path** (returns song object) | `get_song.rs:33-78` | `get_song_returns_full_song_shape` (asserts 13 required fields present) | **PASS** |
| **getSong unknown id → code 70** | `get_song.rs:42-44` `data_not_found("song")` | `get_song_unknown_id_returns_code_70` | **PASS** |
| **getSong full Subsonic shape** (id, parent, title, album, artist, track, year, size, contentType, suffix, duration, bitRate, path, coverArt, albumId, artistId, genre, discNumber) | `get_song.rs:53-76` | `get_song_full_shape_verification` (asserts title, album, artist, year=1979, track=1, discNumber=1, suffix=flac, contentType=audio/flac, duration=100, bitRate=900, genre=Rock, albumId, artistId) | **PASS** |
| **getCoverArt returns image bytes** (binary, NOT envelope) | `get_cover_art.rs:67-127` returns `Response` with `Body::from(bytes)`, not `Json<Value>` | `real_socket_smoke_get_cover_art` (raw TCP, asserts body bytes == seeded JPEG payload) | **PASS** |
| **getCoverArt Content-Type matches MIME** | `get_cover_art.rs:143-154` sets `Content-Type` from `Picture::mime_type()` | `get_cover_art_returns_cached_bytes_with_correct_content_type` (asserts image/jpeg) + smoke (asserts image/jpeg over TCP) | **PASS** |
| **getCoverArt 1x1 PNG fallback** (no embedded picture) | `get_cover_art.rs:43-54` (67-byte PNG constant) + `:126` placeholder_response | `get_cover_art_returns_placeholder_when_no_picture_found` (asserts PNG signature + 67 bytes) | **PASS** (impl) / **WARNING** (deviates from spec "Missing cover" scenario — see Issues) |
| **scrobble success → ok** | `scrobble.rs:114-161` | `scrobble_records_fresh_play` (asserts ok + buffer grows to 1) | **PASS** |
| **scrobble dedup (idempotent)** | `scrobble.rs:69-81` dedup on `(track_id, played_at)` tuple | `scrobble_dedupes_duplicate_tuple` (second identical tuple → ok but buffer stays at 1) | **PASS** (tuple-equality) / **SUGGESTION** (spec says "5s window" — see Issues) |
| **scrobble submission=false** (now-playing) | `scrobble.rs:126` parse_bool + `:149-153` records with submission flag | `scrobble_submission_false_is_recorded` (asserts ok + buffer grows) | **PASS** |
| **scrobble last 100 plays (FIFO)** | `scrobble.rs:43` SCROBBLE_BUFFER_CAP=100 + `:76-78` pop_front | `fifo_drop_after_capacity` (105 records → len==100) | **PASS** |
| **setAutoDj enable flips flag** (DD7) | `set_auto_dj.rs:42-82` writes `auto_dj_enabled` RwLock | `set_auto_dj_enable_flips_flag` + `real_socket_smoke_set_auto_dj_post` (both assert flag==true after) | **PASS** |
| **setAutoDj disable flips flag** | `set_auto_dj.rs:57-59` false branch | `set_auto_dj_disable_flips_flag` (asserts flag==false after) | **PASS** |
| **setAutoDj non-standard comment** (DD7 documented) | `set_auto_dj.rs:1-22` comment block explains "not part of Subsonic 1.16.1" + DD7 rationale | code review | **PASS** |
| **Tauri event `dj:auto-dj-changed` emitted** | `set_auto_dj.rs:77-79` `handle.emit("dj:auto-dj-changed", ...)` | code review (Tauri runtime not available in tests; `app_handle: None` in test state) | **PASS** (code-verified; runtime deferred to PR-11 E2E) |
| **Tauri command `get_auto_dj_enabled`** | `lib.rs:220-223` `#[tauri::command]`; registered in `invoke_handler` at `lib.rs:201-204`; shares `Arc<RwLock<bool>>` with Subsonic `AppState` via `AutoDjFlag` (`lib.rs:52-58, 186, 190`) | code review + `setAutoDj` tests prove the shared Arc flips | **PASS** |
| **Frontend listens `dj:auto-dj-changed`** | `main.tsx:80-89` `listen<{enabled:boolean}>('dj:auto-dj-changed', ...)` | code review (logs only; PR-5 wires djStore) | **PASS** |
| **Frontend feature flag `VITE_ENABLE_AUTO_DJ`** | `main.tsx:75` gates `bootstrapAutoDj()` | code review | **PASS** |
| **S2: open-ended Range integration test** (`bytes=N-`) | stream handler (unchanged from PR-3) | `stream_open_ended_range_returns_206_with_trailing_slice` (Content-Range: bytes 100-511/512, 412-byte body) | **PASS** — RESOLVED |
| **S2: suffix Range integration test** (`bytes=-M`) | stream handler (unchanged from PR-3) | `stream_suffix_range_returns_206_with_last_m_bytes` (Content-Range: bytes 462-511/512, 50-byte body) | **PASS** — RESOLVED |
| **S3: 4 no-auth → code 40 tests** (one per new endpoint) | `require_auth` middleware wraps all 4 new routes (`router.rs:39-50`) | `get_song_without_auth_returns_code_40` + `get_cover_art_without_auth_returns_code_40` + `scrobble_without_auth_returns_code_40` + `set_auto_dj_without_auth_returns_code_40` (each sends present-but-wrong token → code 40, not code 10) | **PASS** — RESOLVED |
| **Auth required on all new endpoints** | `router.rs:39-50` wraps getSong/getCoverArt/scrobble/setAutoDj in `require_auth` layer | S3 tests above (4 × code 40) | **PASS** |
| **CORS for LAN clients** (`Access-Control-Allow-Origin: *`) | `lib.rs:160-167` CorsLayer applied at router level (covers all routes including new) | `cors_preflight_options_passes_through` (still passing) | **PASS** |
| **Subsonic 1.16.1 Endpoint Set** (all MVP endpoints) | All 11 listed endpoints implemented across PR-1..PR-4 + DD7 custom | 43 integration tests cover every endpoint | **PASS** (note: spec says "10 endpoints" but lists 11 names — minor spec typo, see Suggestions) |

### Deferred to later PRs (out of PR-4 scope — not counted as failures)
- djStore wiring (`bootstrapAutoDj` currently logs; PR-5 replaces with `djStore.setAutoDj`) → PR-5
- SQLite persistence for scrobble buffer (currently in-memory VecDeque) → PR-7
- Symfonium E2E (phone toggle, real cover art rendering) → PR-11

---

## Correctness Table

| Aspect | Result |
|--------|--------|
| No regression in 422 JS tests | **PASS** (422/422 identical to PR-1/PR-2/PR-3) |
| All Rust tests pass (89 vs claimed 89) | **PASS** (46 unit + 43 integration; matches apply-progress claim 4.8.4) |
| Scrobble idempotency (dedup) | **PASS** for identical `(track_id, played_at)` tuples; `scrobble_dedupes_duplicate_tuple` proves second submit returns ok without growing buffer |
| getCoverArt binary response (not JSON envelope) | **PASS** — handler returns `axum::response::Response` not `Json<Value>`; `real_socket_smoke_get_cover_art` proves raw bytes over TCP |
| getCoverArt Content-Type correctness | **PASS** — derived from `lofty::Picture::mime_type()` with `image/jpeg` fallback; test asserts exact match |
| setAutoDj flag shared between Subsonic + Tauri | **PASS** — single `Arc<RwLock<bool>>` created in `lib.rs:186`, moved into both `AutoDjFlag` managed state (`:190`) and `AppState.auto_dj_enabled` (`lib.rs:130`); `get_auto_dj_enabled` reads the same Arc |
| Auth enforced on new endpoints | **PASS** — 4 S3 tests confirm code 40 on each new endpoint with wrong token |
| Constant-time token compare preserved | **PASS** — `auth.rs:67-76` unchanged; `validate` still uses `constant_time_eq` |
| CORS still works | **PASS** — `cors_preflight_options_passes_through` still PASS; CORS layer at router level covers new routes |

---

## Design Coherence Table

| Decision | Reflected in code? | Notes |
|----------|--------------------|-------|
| DD7 (custom action `setAutoDj`) | **Yes** | `set_auto_dj.rs:1-22` comment block explicitly documents "not part of Subsonic 1.16.1"; returns Subsonic ok envelope so probing clients get parseable response; registered as POST route in `router.rs:49` |
| DD7 Tauri event bridge | **Yes** | `set_auto_dj.rs:77-79` emits `dj:auto-dj-changed`; `main.tsx:80-89` listens (logs only for PR-4; PR-5 wires djStore); `get_auto_dj_enabled` command in `lib.rs:220-223` bootstraps initial state |
| Shared Auto-DJ flag (Subsonic ↔ Tauri) | **Yes** | `lib.rs:52-58` `AutoDjFlag(Arc<RwLock<bool>>)`; same Arc cloned into `spawn_subsonic` (`lib.rs:186,197`) and `AppState.auto_dj_enabled` (`lib.rs:130`). Verified by `set_auto_dj_enable_flips_flag` reading `state.auto_dj_enabled` after POST. |
| Cover cache (lazy extraction) | **Yes** | `state.rs:50` `cover_cache: Arc<RwLock<HashMap<String, CachedPicture>>>`; `get_cover_art.rs:77-85` cache-hit path; `:108-124` cache-miss → extract → populate cache. `CachedPicture` re-exported via `__test_support` for test seeding. |
| Scrobble in-memory buffer (SQLite deferred to PR-7) | **Yes** | `scrobble.rs:53-57` `ScrobbleBuffer(Arc<Mutex<VecDeque<Scrobble>>>)`; FIFO at cap 100 (`:76-78`); dedup on tuple (`:71-75`). Interface designed so PR-7 can swap the backing store without changing the handler. |
| `getCoverArt` returns raw bytes (not envelope) | **Yes** | `get_cover_art.rs:25-27` comment explains "this endpoint returns raw image bytes, not JSON"; handler signature returns `Response`, not `Json<Value>` |
| 1x1 PNG placeholder (documented deviation) | **Yes** (documented deviation) | `get_cover_art.rs:15-22` explains rationale (clients crash on bare 404); 67-byte constant at `:43-54`; **deviates from spec "Missing cover" scenario** — see WARNING W1 |
| `size` param accepted but ignored (no transcoding/resizing) | **Yes** | `get_cover_art.rs:59-63` `#[serde(default)] #[allow(dead_code)] pub size: Option<String>`; consistent with stream's `maxBitRate`/`format` policy from PR-3 |

---

## Issues

### CRITICAL
None.

### WARNING

- **W1 — `getCoverArt` "Missing cover" scenario deviation.** The spec (`specs/subsonic-server/spec.md:73-76`) says:
  > THEN the server returns error code `70` or a 404 with an error envelope

  The implementation serves a **200 OK with a 1x1 transparent PNG placeholder** (`get_cover_art.rs:126` → `placeholder_response()`), which is **neither code 70 nor a 404**. The deviation is documented in `get_cover_art.rs:15-22` with sound rationale (Symfonium/DSub crash on bare 404 envelopes for image endpoints), but it does not match either option the spec scenario enumerates.

  **Reconciliation options (for the orchestrator/user to decide, not the verifier):**
  (a) **Update the spec scenario** to permit the placeholder behavior: `THEN the server returns a 1x1 transparent PNG placeholder (to avoid client crashes on missing artwork)`. Recommended — the rationale is practical and matches real-world Subsonic client behavior.
  (b) Change the implementation to return code 70 / 404. Not recommended — breaks the stated rationale.

  This does not block PR-4 merge, but the spec↔impl mismatch should be reconciled before archive (the `sync`/`archive` phase will diff delta specs against the implementation).

### SUGGESTION

- **S5 — Scrobble dedup is tuple-equality, not the spec's "5s window".** The spec "Duplicate scrobble" scenario (`specs/subsonic-server/spec.md:88-91`) says:
  > WHEN the same id is submitted again within 5s → the server SHOULD ignore the duplicate

  The implementation dedups on exact `(track_id, played_at)` tuple equality (`scrobble.rs:69-81`). This works correctly when clients send explicit `time=` (the test `scrobble_dedupes_duplicate_tuple` proves it). However, when a client **omits** `time=` (relying on the server's `now()` default at `scrobble.rs:139-142`), two rapid re-submits get different `played_at` values and are **NOT dedup'd** — which is looser than the spec's "5s window" reading.

  The apply-progress (`apply-progress-pr4.md:100`) claims tuple equality is "stricter than a 5s window" — this is only true when explicit `time=` is provided; for implicit-time scrobbles it is actually looser (no dedup at all).

  The spec uses **SHOULD** (RFC 2119: valid reasons may exist to ignore), the deviation is documented in `scrobble.rs:18-28`, and real Subsonic clients (Symfonium, DSub) typically send explicit `time=`. Severity is therefore SUGGESTION, not WARNING. PR-7 (SQLite persistence) will revisit scrobble storage and is the natural place to either (a) add a 5s fallback window for implicit-time scrobbles, or (b) clarify the spec that `time=` is expected for dedup.

- **S6 — Spec endpoint count typo.** `specs/subsonic-server/spec.md:11-16` says "the following **10** endpoints" but then lists **11** names (ping, getLicense, getMusicFolders, getArtists, getArtist, getAlbum, getMusicDirectory, getSong, stream, getCoverArt, scrobble). All 11 are implemented; this is a cosmetic spec typo. Recommend correcting to "11" during the archive spec-sync.

- **S7 — `getCoverArt` missing-id returns placeholder, not code 10.** When `getCoverArt.view` is called with no `id` param (or empty string), the handler returns the 1x1 PNG placeholder (`get_cover_art.rs:71-74`) rather than a Subsonic code 10 (MissingParameter) envelope. This is arguably more forgiving than the spec's general "Missing required param → code 10" rule (`specs/subsonic-server/spec.md:108-111`). The spec's Cover Art Serving requirement doesn't explicitly define the missing-id behavior, so this is a gray area. Consistent with the W1 rationale (don't break image-expecting clients), but worth noting. Low priority.

- **S8 — `getCoverArt` album extraction scans all tracks until first picture.** `get_cover_art.rs:94-104` iterates `album.track_ids` and calls `extract_picture_from_path` (which does a `lofty::read_from_path` disk read) on each until one yields a picture. For large albums with no embedded art, this is O(n) disk reads on every cache miss. The cache (`:108-124`) mitigates repeat requests, but the first request for an artless album pays the full scan cost. Consider caching "no art found" sentinels in PR-7 alongside the SQLite work. Low priority — library sizes are local and modest.

---

## Carry-forward Status

- **S2 (open-ended + suffix Range integration tests)** — **RESOLVED.** Two new integration tests in `tests/subsonic_contract.rs`:
  - `stream_open_ended_range_returns_206_with_trailing_slice` (`bytes=100-` → 206, Content-Range: bytes 100-511/512, 412-byte body matching payload[100..]). PASS at runtime.
  - `stream_suffix_range_returns_206_with_last_m_bytes` (`bytes=-50` → 206, Content-Range: bytes 462-511/512, 50-byte body matching payload[462..]). PASS at runtime.

- **S3 (no-auth → code 40 per new endpoint)** — **RESOLVED.** Four new integration tests, one per PR-4 endpoint:
  - `get_song_without_auth_returns_code_40` ✅
  - `get_cover_art_without_auth_returns_code_40` ✅
  - `scrobble_without_auth_returns_code_40` ✅
  - `set_auto_dj_without_auth_returns_code_40` ✅
  Each sends a present-but-wrong token (hits the code-40 "wrong credentials" branch, not the code-10 "missing param" branch). All PASS at runtime.

- **PR-3 S1 (binary size claim drift)** — apply-progress-pr4 now claims 232 MB; actual is **232 MB**. Claim matches. RESOLVED (the PR-3 drift was cosmetic and PR-4's claim is accurate).

- **PR-3 S4 (getMusicDirectory root-only)** — still applies; out of PR-4 scope. Re-evaluate at PR-11 E2E.

- **New warnings discovered:** W1 (getCoverArt placeholder vs spec scenario). See above.

---

## Lessons Learned (carry into PR-5+)

1. **The real-socket smoke pattern continues to be the strongest evidence — and PR-4 added two excellent ones.** `real_socket_smoke_get_cover_art` proves the binary framing (Content-Type + Content-Length + exact body bytes over raw TCP), and `real_socket_smoke_set_auto_dj_post` proves the POST wiring + query-string auth + server-side flag mutation. These are strictly stronger than `oneshot` tests because they exercise the actual HTTP framing layer. **Recommendation: keep one real-socket smoke per PR for any endpoint touching binary bodies or non-GET methods.** PR-5 (djStore/QR) is pure TS so won't need one; PR-6 (essentia worker) might benefit from a real-socket smoke for the `analyze_track` Tauri command round-trip.

2. **The `__test_support` re-export pattern scaled cleanly again.** PR-4 added `CachedPicture` re-export (`lib.rs:276`) so integration tests can seed the cover cache without a real FLAC. This is the right pattern for any future state that tests need to manipulate directly (PR-7 SQLite schema, PR-8 AutoDjEngine pool).

3. **Spec deviations need explicit reconciliation, not just documentation.** W1 (getCoverArt placeholder) is documented in code and apply-progress, but the spec scenario still says "code 70 or 404". In a spec-driven workflow, the spec is the source of truth — if the implementation deliberately deviates for good reason, **the spec should be updated to match** (during the `spec` phase of a future change or during `archive` delta-sync). Documenting a deviation in code comments is necessary but not sufficient. Carry this discipline into PR-5+.

4. **The "SHOULD" vs "MUST" distinction matters for verification.** The scrobble dedup spec uses "SHOULD ignore the duplicate" — this gave PR-4 latitude to implement tuple-equality instead of a 5s window. If the spec author intended strict 5s-window semantics, it should say "MUST". Verifiers can only check what the spec actually requires. Future spec authors: use MUST/SHOULD deliberately.

5. **Shared state between Tauri command and Subsonic handler is cleanest via a single `Arc`.** PR-4's `AutoDjFlag(Arc<RwLock<bool>>)` created in `lib.rs:186` and cloned into both `.manage()` (`:190`) and `spawn_subsonic` (`:197` → `AppState.auto_dj_enabled` at `:130`) is the right pattern. No synchronization issues because both sides read/write the same allocation. Preserve this for any future Tauri↔Subsonic shared state (e.g., PR-7's analysis queue, PR-8's Auto-DJ enabled check).

---

## Final Verdict

# **PASS WITH WARNINGS**

PR-4 delivers exactly what it scoped: the final 4 endpoints (getSong, getCoverArt, scrobble, custom setAutoDj) completing the Subsonic 1.16.1 MVP, plus both PR-3 carry-forward suggestions (S2 open-ended/suffix Range integration tests, S3 no-auth code-40 tests) fully resolved. **All 10 (11) Subsonic MVP endpoints are now implemented** and verified at runtime.

All **422 JS tests + 89 Rust tests** (46 unit + 43 integration) pass at runtime. Production bundle (406 KB JS / 50 KB CSS) and debug binary (232 MB) build clean with zero warnings. The two new real-socket smoke tests (`real_socket_smoke_get_cover_art` for binary image framing, `real_socket_smoke_set_auto_dj_post` for POST + flag mutation) are the strongest evidence available without a physical Subsonic client. The `scrobble_dedupes_duplicate_tuple` test directly proves the CRITICAL idempotency contract.

**One WARNING (W1)**: the `getCoverArt` "Missing cover" spec scenario says "code 70 or 404" but the implementation serves a 1x1 PNG placeholder. The deviation is documented with sound rationale (client crash avoidance), but the spec↔impl mismatch should be reconciled before archive — recommend updating the spec scenario to permit the placeholder behavior. This does not block PR-4 merge.

**Four SUGGESTIONs** (S5 scrobble 5s-window vs tuple-equality, S6 spec "10" vs "11" endpoint count typo, S7 getCoverArt missing-id leniency, S8 album art scan cost) are non-blocking hardening items.

This PR clears the bar the PR-3 verify report set: *"keep the real-socket smoke pattern alive — getCoverArt (binary image bytes) is the natural candidate for PR-4's real-socket smoke"* — done (two smokes, not one), with the bonus POST smoke for setAutoDj.

---

## Recommended Next Step

**Merge PR-4 to the tracker branch (`feature/subsonic-dj-server`), then proceed to PR-5** (djStore + QR + manual UI + i18n) — which is pure TS and parallelizable with PR-6 (essentia.js worker).

**Before opening PR-5, the orchestrator/user should decide on W1:**
- If option (a) [update spec]: add a `sync` task to update `specs/subsonic-server/spec.md` "Missing cover" scenario to permit the 1x1 PNG placeholder, then proceed.
- If option (b) [change impl]: not recommended (breaks the documented rationale).

**Carry forward into PR-5+:**
- **W1**: reconcile getCoverArt spec↔impl (spec update recommended).
- **S5**: decide on scrobble 5s-window vs tuple-equality during PR-7 SQLite work.
- **S6**: fix spec endpoint count "10" → "11" during archive delta-sync.
- **S3/S4 (PR-3)**: S3 RESOLVED this PR; S4 (getMusicDirectory root-only) re-evaluate at PR-11 E2E.
- Keep the real-socket smoke pattern alive — PR-6's `analyze_track` Tauri command is a candidate if it touches non-JSON responses.
- PR-5 is pure TS (1.5x LOC multiplier per SESSION_CHECKPOINT): forecast ~300 → expect ~450 LOC. Re-verify the same evidence bar: Vitest pass + tsc clean + bundle size. No Rust changes expected.
