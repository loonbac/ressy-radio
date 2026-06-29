# musica

Local FLAC player with a Subsonic REST server and Auto-DJ. Built as a
Tauri 2 desktop shell that hosts the Vite SPA unchanged and runs the
Rust runtime owning the Subsonic TCP server.

> **What's here:** PR-1 (Tauri shell) + PR-2..PR-10 (Subsonic server,
> library analysis, Auto-DJ engine, crossfade/EQ, DJ UI). PR-11 ships
> `musica-server` (headless), docs, and the E2E smoke evidence.

## Requirements

- Node.js >= 20
- pnpm >= 9 (npm is **not** supported — supply-chain hardening)
- Rust toolchain (stable, 1.70+)
- Linux: `webkit2gtk-4.1` (Tauri WebView backend)

## Install

```bash
pnpm install
```

This generates `pnpm-lock.yaml` from `package.json`. Do **not** use `npm`
or `yarn` — the lockfiles will diverge and the security hardening in
`.npmrc`/`.pnpmrc` will be bypassed.

## Scripts

| Command | What it does |
|---------|--------------|
| `pnpm dev` | Vite dev server on `http://localhost:5173` (SPA in browser) |
| `pnpm tauri dev` | Launches the Tauri shell, which spawns Vite and loads the SPA inside the WebView at `http://localhost:5173` |
| `pnpm build` | Production SPA build to `dist/` |
| `pnpm tauri build` | Produces a native desktop binary (and platform bundle on Mac/Windows) |
| `pnpm test` | Vitest run (648 tests across the SPA + DJ integration) |
| `pnpm typecheck` | `tsc --noEmit` |
| `cargo test --manifest-path src-tauri/Cargo.toml` | 114 Rust tests (Subsonic server + library scanner + analysis queue) |
| `cargo build --bin musica-server --manifest-path src-tauri/Cargo.toml` | Headless Subsonic-only binary (see below) |

## Project layout

```
src/                  Vite SPA (React 19 + Zustand)
src-tauri/            Rust shell (Tauri 2)
  src/main.rs         Binary entrypoint (calls musica_lib::run())
  src/lib.rs          musica_lib::run() — Tauri Builder
  src/bin/musica-server.rs   PR-11 headless Subsonic-only binary
  src/subsonic/       Axum router, auth, handlers, state
  src/library/        FileScanner + lofty-backed metadata
  src/analysis/       SQLite queue + essentia.js bridge
  tauri.conf.json     Shell config (windows, bundle, dev URL)
  Cargo.toml          Rust deps
  icons/              Placeholder icons (replace before release)
openspec/             SDD artifacts for the subsonic-dj-server change
USER_GUIDE.md         Phone-client setup walkthrough (Symfonium / DSub / Substreamer)
CHANGELOG.md          Release notes
```

## Tauri Desktop

The Rust workspace lives in `src-tauri/`. The shell uses the WebView to
load the Vite SPA:

- **Dev**: Tauri spawns `pnpm dev`, waits for `http://localhost:5173`,
  and points the WebView there. The shell exposes a Tauri IPC bridge
  for the Subsonic server, Auto-DJ commands, and the analysis queue.
- **Build**: Tauri runs `pnpm build` to populate `dist/`, then bundles
  the production binary that loads the bundled `dist/index.html` via
  the custom `tauri://` protocol.

### Subsonic server (REST 1.16.1)

The Rust runtime binds a TCP port (default `4533`, fall back through
`4534`–`4538` if busy) for the Subsonic REST 1.16.1 API. CORS is
wide-open (`*`) so phone clients on the LAN can hit it without explicit
allow-listing.

**10 endpoints + 1 phone-toggle custom action** (JSON envelope, all
under `/rest/*.view`):

| Endpoint | Auth | Notes |
|----------|------|-------|
| `ping.view` | none | Liveness probe |
| `getLicense.view` | none | Always `valid=true` |
| `getMusicFolders.view` | token | Single folder model (PR-3+ keeps it that way) |
| `getArtists.view` | token | PR-2 placeholder; per-id endpoints use real data |
| `getArtist.view?id=…` | token | Artist detail with album list |
| `getAlbum.view?id=…` | token | Album detail with songs |
| `getMusicDirectory.view?id=root` | token | Root listing (artists + albums + tracks) |
| `getSong.view?id=…` | token | Single-track metadata |
| `getCoverArt.view?id=…` | token | Embedded art; 1×1 PNG fallback when missing |
| `stream.view?id=…` | token | `Range` aware (200 full / 206 partial / 416 invalid / 404 unknown) |
| `scrobble.view` | token (POST) | Idempotent within a 5 s window, FIFO drop at 100 |
| `setAutoDj.view?enabled=…` | token (POST) | **DD7** non-Subsonic custom action — phone-toggleable |

Auth is the Subsonic token scheme: `?u=<user>&t=<token>&s=<salt>&v=1.16.1&c=<client>`,
where `token = md5(token_secret + salt)`.

### Configuring the Subsonic server

The server reads `~/.config/musica/config.toml` on startup (creating a
defaults file if missing):

```toml
library_root = "/home/you/Music"   # FLAC/MP3/OGG/Opus/M4A/WAV root
user = "musica"                    # Subsonic username clients must present
token_secret = "change-me"         # Shared secret; clients compute md5(secret + salt)
cors_origin = "*"                  # Open CORS for LAN clients
port = 4533                        # Preferred port; 4534–4538 are the fallbacks
```

The **same `token_secret` value is the password clients enter** in
Symfonium / DSub / Substreamer / play:Sub. Treat it like a Wi-Fi password
— anyone on your LAN with the secret can stream your library.

### Finding the URL

When the Tauri app starts:

1. The **dev console** logs `Subsonic server ready on http://localhost:4533`.
2. The **sidebar QR panel** (`QrServerPanel`) shows the LAN URL as a QR
   code. Scan it with Symfonium to skip typing.
3. The SPA calls the `get_subsonic_port` Tauri command on startup and
   logs the resolved URL.

For LAN clients, use the LAN IP of the host machine
(`http://192.168.1.X:4533`), not `localhost`.

### Headless `musica-server` binary

If you only want the Subsonic server (no GUI) — useful for a NAS,
Raspberry Pi, or a headless CI smoke test — build and run:

```bash
cargo build --bin musica-server --manifest-path src-tauri/Cargo.toml
./src-tauri/target/debug/musica-server   # serves on :4533
```

This binary runs the **same** axum server the Tauri shell hosts, but
without the WebView / event loop. It supports every endpoint above,
including `setAutoDj.view` for phone-toggle. The library scan and CORS
behaviour are identical.

### Compatible phone clients

| Client | Platform | Cost | Notes |
|--------|----------|------|-------|
| **Symfonium** | Android | Paid (one-time) | Recommended — best Subsonic client, full OpenSubsonic support, gapless playback |
| **DSub** | Android | Free, open-source | Solid fallback; smaller community than Symfonium |
| **Substreamer** | iOS | Free (with ads) | Active development, modern UI |
| **play:Sub** | iOS | Paid (one-time) | Mature Subsonic client, classic UI |
| **Sublime Music** | Linux desktop | Free | Python client, useful for sanity-checking on the host |

See `USER_GUIDE.md` for step-by-step setup with Symfonium.

## Auto-DJ

Auto-DJ keeps the music going without you picking the next track. It
reads the **currently playing** track's BPM and Camelot key from the
local analysis cache, then picks the most-compatible track in the
queue. The hard rules:

- **Camelot wheel compatibility** — same number, ±1 on the wheel, or
  the A↔B relative-minor/major pair all score 3 (perfect), 2 (relative),
  1 (adjacent) or 0 (incompatible).
- **BPM proximity** — within ±8 % of the current track's tempo is
  "preferred"; wider deltas still pass but score lower.
- **Fallback heuristic** — if no compatible track is in the queue,
  Auto-DJ picks the most-recently-added track that doesn't break
  playback (silent skip — see below).
- **Silent skip on incompatible tracks** — when no compatible candidate
  exists and the queue runs out, the next track is skipped without
  any toast / banner / audio cue (per the design decision: no
  warning UX for an empty pool).
- **Background analysis ≥10 tracks/min** — the Rust worker sweeps the
  queue recency-first and persists results in SQLite at
  `~/.config/musica/analysis.sqlite`. Frontend renders
  `processedCount / queueLength` in the sidebar's `AnalysisStatus`
  panel.

### Crossfade + 3-band EQ swap

When Auto-DJ is on, the **last 5 s** of the outgoing track crossfades
into the next track over a configurable window (5–20 s). Over the
**last 4 s of the outgoing track**, the per-deck 3-band EQ (low shelf
@ 200 Hz, peaking @ 1 kHz, high shelf @ 4 kHz) ramps from the
outgoing track's profile to the incoming track's profile, producing a
"DJ hands-on-the-EQ" shape. Gain and EQ use linear ramps on
`AudioParam` (`linearRampToValueAtTime`), so the crossfade is sample-
accurate and survives even if the JS event loop stalls.

### UI controls

- **DjToggle** (sidebar, top of the DJ section) — flips Auto-DJ on/off.
  Mirrored to the `djStore.isAutoDjEnabled` flag and broadcast to the
  Rust side via the `dj:auto-dj-changed` event.
- **CrossfadePreview** — slider that writes `djStore.crossfadeDurationSec`
  (`playerController.syncAutoDjLeadTime` forwards it to the engine on
  every change). Range: 5–20 s.
- **Skip transition** (visible only when Auto-DJ is on) — cancels the
  in-flight crossfade via `playerController.cancelCurrentCrossfade()`
  → `CrossfadeCoordinator.cancel()`. The next track's `HTMLAudioElement`
  keeps playing; the gain + EQ ramps snap back to the pre-crossfade
  state, producing a hard cut to the new track's flat profile (a
  "DJ-takeover" gesture).
- **AnalysisStatus** — `processedCount / queueLength / lastAnalyzed`
  text, idle placeholder until the first track analyses.

### Phone-toggleable

Auto-DJ can be flipped from any Subsonic client via the custom action:

```
POST /rest/setAutoDj.view?enabled=true&u=musica&t=<token>&s=<salt>&v=1.16.1&c=symfonium
```

Symfonium exposes this as a one-tap custom action under the player
controls. The Rust handler updates the shared `Arc<RwLock<bool>>`,
emits `dj:auto-dj-changed`, and the Tauri frontend's listener
re-renders the sidebar toggle to match.

## Security

`.npmrc` enforces `engine-strict=true`, `audit-level=high`, and
disallows loose peer-dep resolution. The pnpm
`resolution-strategy=highest` ensures security patches bubble up
automatically within semver ranges.

The Subsonic server has **no built-in rate limiting / brute-force
protection** in v1.0 — it's intended for trusted LANs. If you expose
the port on a public interface, put it behind a reverse proxy that
authenticates at the edge, or rotate `token_secret` regularly.