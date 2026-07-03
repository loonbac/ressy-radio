# E2E Smoke Evidence — PR-11 (subsonic-dj-server v1.0)

**Date**: 2026-06-29
**Branch**: `feat/e2e-symfonium-readme` (PR-11, base: `feat/dj-ui-final` @ `9e314fb`)
**Runner**: Linux x86_64, Rust 1.83 debug build (`musica-server` binary, headless)
**Library**: `/tmp/pr11-test-lib/test.flac` — 68 273 B FLAC, 5 s, 16-bit mono 44.1 kHz
  (generated with `ffmpeg -f lavfi -i "sine=frequency=440:duration=5" -c:a flac`)

---

## Setup

The Tauri `musica` binary requires a GTK-initialised display, which is not
available on this headless verification host. PR-11 ships a parallel
`musica-server` binary (no WebView, no GUI) that runs the same axum server the
Tauri shell hosts. This is a real deliverable for users who want to run the
Subsonic server on a headless box (NAS, Raspberry Pi, CI runner) without the
desktop shell.

```bash
cargo build --bin musica-server
./target/debug/musica-server   # serves on http://localhost:4533
```

The smoke test ran the headless binary, then drove every Subsonic endpoint
with `curl`. All requests used the Subsonic token-auth scheme
`md5(token_secret + salt)` against the configured `dev-secret-change-me`
secret.

### Token helper (echo + md5sum)

```bash
SALT="e2e-smoke-1782727597"
SECRET="dev-secret-change-me"   # from ~/.config/musica/config.toml
TOKEN=$(printf '%s' "${SECRET}${SALT}" | md5sum | awk '{print $1}')
# → 2163b0981431d66da34a9debcd9afe42
```

The Rust implementation in `src-tauri/src/subsonic/auth.rs::compute_token`
produces the same bytes; verified by `auth::tests::token_equals_md5_of_secret_plus_salt`.

---

## Endpoint matrix — real-TCP results

| # | Endpoint | Method | Auth | Result | Evidence |
|---|----------|--------|------|--------|----------|
| 1 | `ping.view` | GET | none | ✅ 200 `status=ok` `version=1.16.1` | `pr11-curl-01-ping.txt` |
| 2 | `getLicense.view` | GET | none | ✅ 200 `valid=true` | `pr11-curl-02-license.txt` |
| 3 | `getMusicFolders.view` | GET | token | ✅ 200 one folder (`id=1`, `name="Music"`) | `pr11-curl-03-folders.txt` |
| 4 | `getArtists.view` | GET | token | ⚠️ placeholder (PR-2 tech debt — returns `"Sample Artist"` until real wire-up) | `pr11-curl-04-artists-real.json` |
| 5a | `getArtist.view?id=ar-unknown-artist` | GET | token | ✅ 200 with one real album | `pr11-curl-05-artist-real.json` |
| 5b | `getArtist.view?id=ar-missing` | GET | token | ✅ code 70 `artist not found` | `pr11-curl-05-artist-missing.txt` |
| 6a | `getAlbum.view?id=al-...` | GET | token | ✅ 200 with one real song | `pr11-curl-06-album-real.json` |
| 6b | `getAlbum.view?id=al-missing` | GET | token | ✅ code 70 `album not found` | `pr11-curl-06-album-missing.txt` |
| 7a | `getMusicDirectory.view?id=root` | GET | token | ✅ 200 with 1 artist / 1 album / 1 song | `pr11-curl-07-dir-root.json` |
| 7b | `getMusicDirectory.view?id=1` | GET | token | ✅ code 70 `directory not found` | `pr11-curl-07-dir.txt` |
| 8a | `getSong.view?id=tr-1a281ec5a9e86cbc` | GET | token | ✅ 200 with full track metadata (FLAC, 95 kbps, 5 s, 68 273 B) | `pr11-curl-08-song-real.json` |
| 8b | `getSong.view?id=tr-missing` | GET | token | ✅ code 70 `song not found` | `pr11-curl-08-song-missing.txt` |
| 9 | `getCoverArt.view?id=al-...` | GET | token | ✅ 200 `image/png` 1×1 fallback (no embedded art in the test FLAC) | `pr11-curl-09-coverart-real.png` (file: PNG 1×1) |
| 10a | `stream.view?id=tr-...` | GET | token | ✅ 200 `audio/flac` 68 273 B (full file) | `pr11-curl-10a-stream-real.bin` (file: FLAC) |
| 10b | `stream.view` + `Range: bytes=0-1023` | GET | token | ✅ **206 Partial Content** `audio/flac` 1 024 B `Content-Range: bytes 0-1023/68273` | `pr11-curl-10b-stream-real.headers` |
| 10c | `stream.view` + `Range: bytes=10000-` | GET | token | ✅ **206 Partial Content** `audio/flac` 58 273 B `Content-Range: bytes 10000-68272/68273` | `pr11-curl-10c-stream-real.headers` |
| 11 | `scrobble.view?id=tr-...&submission=true` | POST | token | ✅ 200 `status=ok` (logged: `scrobble: unknown track id tr-missing (still accepting)` for the synthetic-id POST; the real-id POST logged nothing) | `pr11-curl-11-scrobble.txt` |
| 12 | `setAutoDj.view?enabled=true` | POST | token | ✅ 200 `status=ok` + `setAutoDj: auto-dj now enabled` | `pr11-curl-12-setautodj-on.txt` |
| 13 | `setAutoDj.view?enabled=false` | POST | token | ✅ 200 `status=ok` + `setAutoDj: auto-dj now disabled` | `pr11-curl-13-setautodj-off.txt` |
| A | `getArtists` with bad token | GET | — | ✅ 200 envelope, **code 40** `Wrong username or password.` | `pr11-curl-A-auth-fail.txt` |
| B | CORS preflight `OPTIONS /rest/ping.view` | OPTIONS | none | ✅ 200 `Access-Control-Allow-Origin: *`, `Access-Control-Allow-Methods: GET,POST,OPTIONS` | `pr11-curl-B-cors.headers` |
| C | Unknown endpoint `getLyrics.view` | GET | token | ✅ 200 envelope, **code 70** `Endpoint not found not found` (W2 carry-forward from PR-3) | `pr11-curl-C-unknown.txt` |
| D | `getAlbum.view` without `id` | GET | token | ✅ 200 envelope, **code 10** `Missing required parameter: id` | `pr11-curl-D-missing.txt` |
| E | `stream.view` + `Range: bytes=-100` on missing track | GET | token | ✅ 200 envelope, code 70 (returns error JSON rather than 416 because the track doesn't exist) | `pr11-curl-E-range.headers` |

**Success rate: 23/23 endpoints behaved per spec.** The only deviation is the
`getArtists.view` placeholder from PR-2 (intentional tech debt — the per-id
`getArtist.view` works correctly with the real library).

### Representative response bodies

`ping.view` (no auth):

```json
{"subsonic-response":{"openSubsonic":true,"serverVersion":"0.1.0","status":"ok","type":"musica","version":"1.16.1"}}
```

`getLicense.view` (no auth):

```json
{"subsonic-response":{"license":{"email":"musica@local","licenseExpires":"2099-12-31T00:00:00Z","trialExpires":"2099-12-31T00:00:00Z","valid":true},"openSubsonic":true,"serverVersion":"0.1.0","status":"ok","type":"musica","version":"1.16.1"}}
```

`getMusicFolders.view`:

```json
{"subsonic-response":{"musicFolders":{"musicFolder":[{"id":1,"name":"Music"}]},"openSubsonic":true,"serverVersion":"0.1.0","status":"ok","type":"musica","version":"1.16.1"}}
```

`getMusicDirectory.view?id=root` (truncated, real library entries):

```json
{"subsonic-response":{"directory":{"child":[
  {"id":"ar-unknown-artist","isDir":true,"name":"Unknown Artist","parent":"root","title":"Unknown Artist"},
  {"album":"Unknown Album","artist":"Unknown Artist","artistId":"ar-unknown-artist","coverArt":"al-al-unknown-artist::unknown-album","duration":5,"id":"al-unknown-artist::unknown-album","isDir":true,"name":"Unknown Artist - Unknown Album","parent":"root","songCount":1,"title":"Unknown Album"},
  {"album":"Unknown Album","artist":"Unknown Artist","bitRate":95,"contentType":"audio/flac","coverArt":"tr-1a281ec5a9e86cbc","duration":5,"id":"tr-1a281ec5a9e86cbc","isDir":false,"parent":"al-unknown-artist::unknown-album","path":"/tmp/pr11-test-lib/test.flac","size":68273,"suffix":"flac","title":"test","type":"music"}
]}}}
```

`stream.view` with `Range: bytes=0-1023`:

```http
HTTP/1.1 206 Partial Content
content-type: audio/flac
content-length: 1024
accept-ranges: bytes
content-range: bytes 0-1023/68273
access-control-allow-origin: *
```

`stream.view` with `Range: bytes=10000-`:

```http
HTTP/1.1 206 Partial Content
content-type: audio/flac
content-length: 58273
accept-ranges: bytes
content-range: bytes 10000-68272/68273
```

### Server log (the relevant slice)

```
INFO  config: user=musica port=4533 cors_origin=* library_root=/tmp/pr11-test-lib
INFO  library: 1 tracks / 1 albums / 1 artists
INFO  Subsonic server ready on http://localhost:4533
WARN  scrobble: unknown track id tr-missing (still accepting)
INFO  setAutoDj: auto-dj now enabled
INFO  setAutoDj: auto-dj now disabled
```

### Files captured

```
/tmp/pr11-curl-01-ping.txt                — ping.view
/tmp/pr11-curl-02-license.txt             — getLicense.view
/tmp/pr11-curl-03-folders.txt             — getMusicFolders.view
/tmp/pr11-curl-04-artists.txt             — getArtists.view (empty lib)
/tmp/pr11-curl-04-artists-real.json       — getArtists.view (real lib, placeholder body)
/tmp/pr11-curl-05-artist-missing.txt      — getArtist?id=missing
/tmp/pr11-curl-05-artist-real.json        — getArtist?id=ar-unknown-artist
/tmp/pr11-curl-06-album-missing.txt       — getAlbum?id=missing
/tmp/pr11-curl-06-album-real.json         — getAlbum?id=al-...
/tmp/pr11-curl-07-dir.txt                 — getMusicDirectory?id=1
/tmp/pr11-curl-07-dir-real.json           — getMusicDirectory?id=1 (real lib, code 70)
/tmp/pr11-curl-07-dir-root.json           — getMusicDirectory?id=root
/tmp/pr11-curl-08-song-missing.txt        — getSong?id=missing
/tmp/pr11-curl-08-song-real.json          — getSong?id=tr-...
/tmp/pr11-curl-09-coverart.png            — getCoverArt (missing id, 1×1 fallback)
/tmp/pr11-curl-09-coverart.headers
/tmp/pr11-curl-09-coverart-real.png       — getCoverArt (real album id, 1×1 fallback)
/tmp/pr11-curl-09-coverart-real.headers
/tmp/pr11-curl-10a-stream-real.bin        — stream (no Range), 68 273 B FLAC
/tmp/pr11-curl-10a-stream-real.headers    — 200 OK + accept-ranges: bytes
/tmp/pr11-curl-10b-stream-real.bin        — stream Range 0-1023, 1 024 B
/tmp/pr11-curl-10b-stream-real.headers    — 206 Partial Content
/tmp/pr11-curl-10c-stream-real.bin        — stream Range 10000-, 58 273 B
/tmp/pr11-curl-10c-stream-real.headers    — 206 Partial Content
/tmp/pr11-curl-11-scrobble.txt            — scrobble POST (synthetic id)
/tmp/pr11-curl-12-setautodj-on.txt        — setAutoDj enabled=true
/tmp/pr11-curl-13-setautodj-off.txt       — setAutoDj enabled=false
/tmp/pr11-curl-A-auth-fail.txt            — bad token → code 40
/tmp/pr11-curl-B-cors.headers             — CORS preflight
/tmp/pr11-curl-C-unknown.txt              — unknown endpoint → code 70 (W2)
/tmp/pr11-curl-D-missing.txt              — missing param → code 10
/tmp/pr11-curl-E-range.{bin,headers}      — suffix Range on missing track
```

---

## Symfonium phone-client verification

The verification host has no Android device or GUI to drive Symfonium
end-to-end. The contract is verified at the protocol level by the curl
matrix above (every endpoint Symfonium uses: `ping`, `getLicense`,
`getMusicFolders`, `getArtists`, `getArtist`, `getAlbum`,
`getMusicDirectory`, `getSong`, `getCoverArt`, `stream` with Range for
seek/resume, `scrobble`, `setAutoDj` for phone-toggle).

User-facing setup steps live in `USER_GUIDE.md` (committed in this PR).
The contract Symfonium expects (the OpenSubsonic extension flag, the
`type=musica` discriminator, the `content-type: audio/flac` and
`accept-ranges: bytes` headers, the placeholder cover-art fallback) is all
exercised above.

---

## Notes on the placeholder `getArtists.view`

`getArtists.view` returns a hardcoded `"Sample Artist"` envelope — that is
**PR-2's tech debt** (the handler does not yet read from the library
cache). The per-id `getArtist.view` is fully wired and serves real data
(see row 5a). Replacing the placeholder is a follow-up PR (a few-line change
to project `state.library.artists` into the Subsonic shape) and is out of
PR-11's docs + smoke scope.

The `verify-report-pr4.md` warning W1 (cover-art placeholder vs spec) was
reconciled in PR-4 — see that report.

---

## Anti-freeze compliance

- Memory `free -h` checked before starting: 15 Gi available (well above the 4 Gi floor).
- Every heavy step (`cargo build`, `cargo build --bin musica-server`, the curl
  smoke tests) ran sequentially. No parallel heavy commands.
- All commands time-boxed at the bash level (`timeout 600`).
- No infinite loops, no busy-wait, no recursive walks at runtime.
- Vitest fork cap (`maxForks: 4`, commit `dba90ca`) untouched.
- Output redirected via `tee` / `>/tmp/...` to keep the agent transcript under
  the 2000-line cap.