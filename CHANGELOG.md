# Changelog

All notable changes to musica are documented in this file.

The format is loosely based on [Keep a Changelog](https://keepachangelog.com/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- **Subsonic 1.16.1 server** — 10 endpoints + 1 phone-toggle custom
  action, all returning JSON in the standard `subsonic-response`
  envelope:
  - `ping.view` (no auth) — liveness probe
  - `getLicense.view` (no auth) — license validity probe
  - `getMusicFolders.view` — root folder listing
  - `getArtists.view` / `getArtist.view` — artist index + detail
  - `getAlbum.view` / `getSong.view` — album + track detail
  - `getMusicDirectory.view` — root listing (artists / albums / tracks)
  - `getCoverArt.view` — embedded album/track art, 1×1 PNG fallback
  - `stream.view` — **Range-aware** (200 full / 206 partial / 416
    invalid / 404 unknown)
  - `scrobble.view` — idempotent within a 5 s window, FIFO drop at 100
  - `setAutoDj.view` — **DD7** non-Subsonic custom action for
    phone-toggleable Auto-DJ
- **Token auth** — `md5(token_secret + salt)` per the Subsonic 1.16.1
  spec; constant-time comparison; CORS `*` for LAN clients; port
  fallback through `4533 → 4538`.
- **Auto-DJ engine** — Camelot-wheel scoring (24 keys, A↔B relative
  pair, ±1 adjacency), BPM proximity (±8 % preferred), recency-first
  background analysis queue (≥10 tracks/min), silent skip when no
  compatible candidate exists.
- **3-band EQ swap on crossfade** — per-deck low-shelf @ 200 Hz /
  peaking @ 1 kHz / high-shelf @ 4 kHz, ramps over the last 4 s of the
  outgoing track using `AudioParam.linearRampToValueAtTime`.
- **DJ sidebar UI** — `DjToggle`, `CrossfadePreview` slider (5–20 s),
  `AnalysisStatus` panel, **Skip transition** button, **`QrServerPanel`**
  with scannable QR for the LAN URL.
- **i18n** — DJ sidebar strings in `en.ts` and `es.ts`
  (`dj.toggle`, `dj.crossfadeDuration`, `dj.analysisStatus`,
  `dj.skipTransition`).
- **Tauri 2 desktop shell** — replaces the previous Vite-only mode;
  hosts the SPA in a WebView and runs the Rust Subsonic server in the
  same process. IPC commands: `get_subsonic_port`, `get_auto_dj_enabled`,
  `analyze_track`, `process_analysis_queue`, `enqueue_track_analysis`,
  `get_analysis_progress`.
- **Headless `musica-server` binary** (`cargo build --bin musica-server`)
  — runs the same axum server without the WebView. Useful for NAS / Pi
  deployments and CI smoke tests.
- **Library scanner** — `walkdir` + `lofty`, FLAC / MP3 / OGG / Opus /
  M4A / WAV support, JSON cache at `~/.config/musica/library_cache.json`
  with atomic tmp+rename, 1 h staleness threshold.
- **SQLite-backed analysis queue** — `rusqlite` schema at
  `~/.config/musica/analysis.sqlite`; recency-prioritized background
  drain.
- **646 unit + integration Rust tests**; **648 Vitest tests** for the
  SPA including the DJ-section integration.

### Changed

- `package.json` now uses `pnpm@11.7` exclusively; `package-lock.json`
  is removed and ignored. `.npmrc` enforces `engine-strict=true` and
  `audit-level=high`.
- Production SPA bundle is now served via Tauri's custom `tauri://`
  protocol instead of plain HTTP.

### Security

- Subsonic server has no built-in rate limiting / brute-force
  protection — intended for trusted LANs. Expose port 4533 only on
  networks you trust, or put it behind a reverse proxy that
  authenticates at the edge.

### Known limitations

- `getArtists.view` returns a placeholder response (single hardcoded
  "Sample Artist" entry). Per-id endpoints (`getArtist.view`,
  `getAlbum.view`, `getSong.view`, `getMusicDirectory.view?id=root`)
  serve real library data. Replacing the placeholder is a follow-up.
- Scrobble buffer is in-memory (last 100 plays, FIFO drop). Future
  versions may persist to the SQLite analysis DB.
- `setAutoDj.view` phone-toggle requires a Subsonic client that
  supports custom HTTP actions; the canonical control is the desktop
  `DjToggle`.