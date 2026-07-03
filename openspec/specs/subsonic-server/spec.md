# subsonic-server Specification

## Purpose

Rust HTTP server (recommended `axum`) implementing the Subsonic REST 1.16.1
protocol subset. Covers endpoints, auth, range streaming, cover art, scrobble,
CORS, port fallback, and error envelope. Hosted by `tauri-shell`.

## Requirements

### Requirement: Subsonic 1.16.1 Endpoint Set

The server MUST implement the following 10 endpoints returning JSON in the
`subsonic-response` envelope: `ping`, `getLicense`, `getMusicFolders`,
`getArtists`, `getArtist`, `getAlbum`, `getMusicDirectory`, `getSong`, `stream`,
`getCoverArt`, `scrobble`.

| Endpoint | Returns |
|----------|---------|
| ping | `{ "subsonic-response": { "status":"ok", "version":"1.16.1" } }` |
| getLicense | license object with `valid=true` |

#### Scenario: ping happy path
- GIVEN the server is running
- WHEN a client GETs `/rest/ping.view?v=1.16.1&c=musica`
- THEN the response status is `ok` and version is `1.16.1`

#### Scenario: Unknown endpoint
- GIVEN a client requests `/rest/getLyrics.view`
- WHEN the route is not registered
- THEN the server returns error code `70` (not implemented)

### Requirement: Token Authentication

The server MUST authenticate every request using Subsonic token auth:
`?u=user&t=token&s=salt&v=1.16.1&c=client`. The token MUST equal `md5(password+salt)`.

#### Scenario: Valid token
- GIVEN the configured password and a correct salt/token pair
- WHEN the client calls any endpoint
- THEN the request is authorized

#### Scenario: Missing or invalid token
- GIVEN the token does not match `md5(password+salt)`
- WHEN the client calls any endpoint
- THEN the server returns error code `40` (wrong username/password) and no payload

### Requirement: Range-Aware Streaming

The `stream` endpoint MUST support HTTP `Range` requests. Partial content (206)
SHALL be returned when a `Range` header is present; full content (200) otherwise.

#### Scenario: Range request mid-file
- GIVEN a FLAC file of size N
- WHEN the client GETs `stream?id=X` with `Range: bytes=1000-2000`
- THEN the server responds `206 Partial Content` with `Content-Range: bytes 1000-2000/N`

#### Scenario: Full file request
- GIVEN the client sends no `Range` header
- WHEN `stream?id=X` is called
- THEN the server responds `200 OK` with the entire file and correct `Content-Length`

### Requirement: Cover Art Serving

`getCoverArt` MUST return raw image bytes with the correct `Content-Type`
(`image/jpeg`, `image/png`, or `image/webp`).

#### Scenario: Existing cover
- GIVEN an album with embedded artwork
- WHEN `getCoverArt?id=al-1` is called
- THEN the body is the image bytes and `Content-Type` matches the format

#### Scenario: Missing cover
- GIVEN an album without embedded artwork
- WHEN `getCoverArt?id=al-2` is called
- THEN the server returns a 1×1 transparent PNG placeholder with `Content-Type: image/png` so Subsonic clients (which crash on bare 404 for image endpoints) keep rendering

> **Spec deviation (reconciled 2026-06-28)**: Earlier draft said "code 70 or 404". Implementation serves a placeholder. The placeholder approach is the Subsonic-friendly convention; the spec is updated to match. See `verify-report-pr4.md` warning W1.

### Requirement: Idempotent Scrobble

`scrobble` MUST be idempotent within a short window and store the last 100 plays
in memory or SQLite.

#### Scenario: First scrobble
- GIVEN a track has not been scrobbled recently
- WHEN `scrobble?id=t1&submission=true` is called
- THEN the play is recorded with a timestamp

#### Scenario: Duplicate scrobble
- GIVEN `scrobble?id=t1` was just submitted
- WHEN the same id is submitted again within 5s
- THEN the server SHOULD ignore the duplicate and still return `status: ok`

### Requirement: CORS for LAN Clients

The server MUST send `Access-Control-Allow-Origin: *` and allow the Subsonic
query methods on preflight so browser/LAN clients can call it.

#### Scenario: Preflight from browser
- GIVEN a browser on the LAN
- WHEN it sends `OPTIONS /rest/ping.view`
- THEN the server returns 204 with the required CORS headers

### Requirement: Error Envelope Codes

The server SHALL return errors in the standard envelope. Success code is `0`;
missing parameter `10`; auth failure `40`; not implemented `70`.

#### Scenario: Missing required param
- GIVEN `getAlbum` is called without `id`
- WHEN the handler validates params
- THEN the envelope is `{ status:"failed", error:{ code:10, message:"Missing id" } }`

### Requirement: Port Conflict Fallback

If 4533 is busy the server MUST try 4534–4538 before failing, matching the
`tauri-shell` port-binding requirement.

#### Scenario: Five retries exhausted
- GIVEN ports 4533–4538 are all occupied
- WHEN the server attempts to bind
- THEN startup fails with a clear port-exhaustion error
