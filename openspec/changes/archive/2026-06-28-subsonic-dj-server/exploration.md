# SDD Exploration: subsonic-dj-server

**Change:** subsonic-dj-server
**Phase:** explore
**Date:** 2026-06-28
**Project:** musica

---

## Executive Summary

musica must add a Subsonic API server (so phone clients can stream the local FLAC library) and an Auto-DJ engine (BPM/key detection, Camelot harmonic mixing, crossfade with EQ swap). The existing app is a Vite SPA with no backend — all 19 prior PRs shipped zero Rust/Node server code. This exploration recommends **Tauri 2** as the hosting layer (Rust backend serves the Subsonic REST API on a TCP port; the React SPA stays on its existing Vite dev server), **essentia.js** for offline BPM+key analysis (WASM, single library), **standard Web Audio API** for crossfades (main thread is fine given the existing CAVA visualizer already runs there), and **manual IP:port fallback** for discovery (no official Tauri mDNS plugin exists — only a community `tauri-plugin-tcp`). The MVP Subsonic endpoint set is 10 endpoints covering ping, library browsing, streaming, cover art, and scrobbling.

---

## Current State

musica is a React 19 + Vite 7 SPA with no backend. Audio playback uses the Web Audio API. Dependencies are minimal:

```
dependencies: music-metadata@10, react@19, react-dom@19, zustand@5
devDependencies: vite@7, vitest@3, typescript@5.8, @testing-library/*
```

The CAVA visualizer (`src/features/player/visualizerMath.ts`) already runs heavy DSP on the main thread via Web Audio API `AnalyserNode`. Audio crossfades using `GainNode` are already used implicitly during playback. The `AudioEngine.ts` service is the central audio routing hub.

---

## Q1 — Server Architecture

### Options Considered

| Option | Bundle overhead | HTTP server | mDNS | CORS | Migration cost |
|--------|----------------|-------------|------|------|----------------|
| **Tauri 2** | ~3–5 MB (Rust binary) | Native (Rust `hyper`) | Community plugin | None (native) | Medium — Vite SPA wraps in Tauri shell |
| **Electron** | ~120 MB (Node + Chromium) | Native (Node `http`) | `bonjour` npm | None (main process) | Low — same SPA, Node main process |  
| **Node companion script** | ~30 MB (Node runtime) | `express` or `http` | None | Dev-only proxy | Low but not production-viable |
| **Service Worker** | 0 | Simulated | None | CORS blocked by clients | Low but breaks real Subsonic clients |
| **Pure SPA + serverless** | 0 | None | None | Blocks phone clients | N/A — doesn't solve the problem |

### Recommendation: **Tauri 2**

**Rationale:**

1. **Native TCP port** — Tauri 2's `tauri-plugin-localhost` (official) or raw `hyper` in Rust can bind port 4533 for the Subsonic REST API. Phone Subsonic clients need a real HTTP server, not a browser-based simulation.

2. **CORS-free** — Tauri runs as a native binary, so Subsonic client requests hit the Rust backend directly. No browser CORS constraints.

3. **Small binary** — Tauri 2 produces ~3–5 MB binaries vs Electron's ~120 MB. Matches the LOON CRT aesthetic of a lean, focused tool.

4. **Existing patterns** — The `tauri-plugin-localhost` is officially maintained. The community also has `tauri-plugin-tcp` for raw socket work.

5. **mDNS feasibility** — No official Tauri 2 mDNS plugin exists (see Q4), but `tauri-plugin-tcp` + a manual registration approach is workable.

### Migration Path

```
Current:  Vite SPA (port 5173 dev / built static files)
Target:   Tauri shell → serves React SPA + runs Subsonic HTTP server on port 4533

Step 1:  Add Tauri 2 scaffolding (cargo init, tauri.conf.json)
Step 2:  Configure tauri-plugin-localhost to serve the built SPA assets + Subsonic API
Step 3:  Implement Subsonic REST handler in Rust (axum or hyper)
Step 4:  Bridge React ↔ Rust via Tauri invoke/events
Step 5:  Ship SPA as before; Subsonic client connects to host:4533
```

**Effort:** ~2–3 PRs to scaffold Tauri + Subsonic server. Then DJ features build on top.

---

## Q2 — BPM / Key Detection

### Options Compared

| Library | BPM detection | Key detection | Bundle size | Accuracy | Notes |
|---------|--------------|---------------|-------------|----------|-------|
| **essentia.js** | ✅ Yes | ✅ Yes (key + chroma) | ~2 MB (WASM) | High (trained models) | Full MIR suite; `RhythmExtractor2013` for BPM, `KeyExtractor` for key |
| **Meyda** | ⚠️ Limited (no dedicated BPM) | ⚠️ Chroma only (no key) | ~50 KB | Medium | Great for real-time features but no BPM/key detector |
| **web-audio-beat-detector** | ✅ Yes | ❌ No | ~10 KB | Medium-High (electronic) | Autocorrelation-based; no key detection |
| **Custom (onset + autocorrelation + chroma)** | ✅ Yes | ✅ Yes | 0 (built-in) | Variable | Most work; full control |

### Recommendation: **essentia.js for offline analysis**

**Rationale:**

1. **Single library covers both BPM and key** — `RhythmExtractor2013` for BPM, `KeyExtractor` (VKFL) for musical key. No need to stitch together multiple libraries.

2. **Offline analysis is acceptable** — Auto-DJ analyzes tracks ahead of playback (not real-time during streaming). WASM initialization cost (~2–3s) is paid once on library scan, not per crossfade.

3. **Accuracy** — essentia.js uses the same algorithms as professional DJ software (Sonic Visualiser, Ableton, Mixed in Key cite essentia for key detection). The key extractor outputs Camelot notation directly.

4. **Bundle size acceptable** — The WASM is ~2 MB, loaded once during library scan. Not shipped on every page load.

5. **Meyda is a complement, not a replacement** — Meyda's strength is real-time feature extraction (RMS, MFCC, spectral features for the visualizer). For BPM/key, essentia.js is the right tool.

**Hybrid approach:** essentia.js for BPM+key detection (offline scan), Meyda for real-time visualizer features (already partially used in `visualizerMath.ts`).

**Note on web-audio-beat-detector:** Good for lightweight use but lacks key detection. Not sufficient for Camelot wheel mixing.

---

## Q3 — Crossfade / EQ Swap Engine

### Options Compared

| Approach | Main thread? | EQ capability | Complexity | Performance |
|----------|-------------|---------------|------------|-------------|
| **Web Audio API (GainNode + BiquadFilterNode)** | Yes | BiquadFilterNode (3-band EQ) | Low | Sufficient for 10s crossfade |
| **AudioWorklet** | No (audio thread) | Custom EQ DSP | High | Overkill for crossfade |

### Recommendation: **Web Audio API (standard nodes)**

**Rationale:**

1. **Existing precedent** — The app already runs CAVA visualizer DSP on the main thread via `AnalyserNode`. If that hasn't caused issues, a 10s crossfade with EQ swap won't either.

2. **Crossfade math is simple** — A 10s crossfade is two `GainNode.linearRampToValueAtTime()` calls over 10 seconds. EQ swap is swapping `BiquadFilterNode` frequency/gain parameters. Neither is computationally expensive.

3. **AudioWorklet complexity** — AudioWorklet requires separate `.js` files, message passing, and custom processor registration. The gain staging and EQ logic would need to be reimplemented from scratch. AudioWorklet shines for sample-accurate DSP (synths, effect units with per-sample processing), not for gain crossfades.

4. **Slow laptop threshold** — A 10s crossfade involves ~441,000 samples (at 44.1 kHz). Main thread `GainNode` scheduling handles this in ~0.01ms of actual CPU work; the rest is audio thread.

**Crossfade implementation plan:**
```
Track A GainNode → BiquadFilterNode (EQ-A) → destination
Track B GainNode → BiquadFilterNode (EQ-B) → destination

At crossfade start:
  A.gain.linearRampToValueAtTime(0, endTime)
  B.gain.linearRampToValueAtTime(1, endTime)
  Swap EQ params on B's BiquadFilterNode to match A's profile
```

---

## Q4 — mDNS / Bonjour Discovery

### Options

| Approach | Implementation | Tauri support | Fallback |
|----------|---------------|---------------|----------|
| **mDNS/Bonjour** | Advertise `_subsonic._tcp` on LAN | No official plugin | Manual IP:port |
| **Manual IP** | User enters `http://192.168.x.x:4533` | N/A | N/A |

### Recommendation: **Manual IP entry + structured fallback; mDNS via community plugin if feasible**

**Key finding:** There is **no official Tauri 2 mDNS plugin**. The official plugin list shows no `tauri-plugin-mdns`. The community has `tauri-plugin-tcp` and `tauri-plugin-network` but neither provides mDNS advertising.

**Practical plan:**
1. **Primary:** Display the server's IP:port in the musica UI (in the DJ settings panel). User manually enters this in their Subsonic client.
2. **Secondary:** If `tauri-plugin-tcp` is stable, attempt mDNS advertisement via a Rust-side library (`dns-sd` crate or `mdns-sd` crate) as a sidecar. This is post-MVP.
3. **Discovery aid:** Show a QR code of the server URL in the musica UI so scanning is easier than typing.

**Rationale:** Relying on mDNS as primary discovery introduces a hard dependency on a plugin that doesn't exist yet. Manual configuration is how Navidrome and many small Subsonic deployments work in practice. Symfonium supports manual server entry natively.

---

## Q5 — Subsonic API MVP Endpoints

### Required for MVP (Symfonium-compatible)

| Endpoint | Purpose | Priority |
|----------|---------|----------|
| `ping` | Health check / server discovery | **Must-have** |
| `getLicense` | Required by spec (return demo license) | Must-have |
| `getMusicFolders` | Root of library browsing | Must-have |
| `getArtists` | ID3-tag-based artist list | Must-have |
| `getArtist` | Albums by artist | Must-have |
| `getAlbum` | Tracks on album | Must-have |
| `getMusicDirectory` | File-structure browsing (fallback) | Must-have |
| `getSong` | Single track metadata | Must-have |
| `stream` | Audio streaming with range request support | **Must-have** |
| `getCoverArt` | Album/artist artwork | Must-have |
| `scrobble` | Record play events | Must-have |
| `search3` | Search library | Should-have |
| `getAlbumList2` | Recent/random albums for browse | Should-have |

### Endpoints NOT needed for MVP

- `getPlaylists`, `createPlaylist`, `updatePlaylist`, `deletePlaylist` — local playlists only, defer
- `getLyrics` — no lyrics provider
- `getUser` / user management — single local user, auth is a placeholder
- `jukeboxControl` — not applicable
- Podcast, internet radio, sharing — out of scope per change context

### Minimum Viable Protocol Version

Target REST API **1.16.1** (latest stable). Symfonium and modern Subsonic clients support it. Respond in JSON (`f=json` parameter) for easier parsing.

### Range Requests

The `stream` endpoint **must** support HTTP range requests (GET with `Range: bytes=...` header). Subsonic clients use range requests for seek and resume. Implementation: use Rust `hyper` range response or serve static files via `axum` with `ServeDir`.

---

## Resolved Decisions Summary

| ID | Decision | Rationale |
|----|----------|-----------|
| **Q1** | **Tauri 2** — Vite SPA stays as-is, wrapped in Tauri shell. Subsonic REST server runs in Rust on port 4533. | Native TCP (required for Subsonic clients), no CORS, small binary, matches lean LOON aesthetic. Migration in ~2–3 PRs. |
| **Q2** | **essentia.js** — offline BPM + key detection via WASM. Complement with Meyda for real-time visualizer features. | Single library for both BPM and key; high accuracy; acceptable 2 MB WASM loaded once at scan time. |
| **Q3** | **Web Audio API** — GainNode crossfade + BiquadFilterNode EQ swap on main thread. | Existing CAVA visualizer already runs DSP on main thread without issue. Crossfade is simple gain math, not sample-level DSP. AudioWorklet is overkill. |
| **Q4** | **Manual IP:port** — Display server URL + QR in UI. No mDNS plugin for Tauri 2 (not available). | No official Tauri mDNS plugin exists. Manual entry is how Navidrome works. QR code reduces friction. |
| **Q5** | **10 endpoints** — `ping`, `getLicense`, `getMusicFolders`, `getArtists`, `getArtist`, `getAlbum`, `getMusicDirectory`, `getSong`, `stream`, `getCoverArt`, `scrobble`. REST 1.16.1, JSON responses. | Minimum for Symfonium to discover server, browse library, stream audio, show art, and record scrobbles. Range request support is critical for `stream`. |

---

## Risks

| Risk | Likelihood | Impact | Mitigation |
|------|------------|--------|------------|
| **R1** Tauri complexity delays timeline | Medium | High | Start with minimal Tauri shell + Subsonic server only. DJ features ship in later PRs. |
| **R2** essentia.js WASM bundle too large for mobile | Low | Low | WASM loads once at library scan time, not per page. 2 MB acceptable. |
| **R3** Cross-browser audio issues (Safari Web Audio) | Low | Medium | Test Safari + Firefox + Chrome. Web Audio API is well-supported. |
| **R4** Range requests not implemented = streaming breaks | Medium | High | Ensure `stream` endpoint in Rust properly handles `Range` header from day 1. |
| **R5** No mDNS plugin forces manual config, user friction | High | Low | QR code UI reduces friction. Symfonium supports manual entry natively. |
| **R6** 19 chained PRs already shipped — Tauri migration may conflict | Medium | Medium | Tauri scaffolding adds new files; existing SPA files untouched until PR that wraps it. |

---

## Next Steps (for Proposal Phase)

The orchestrator should confirm with the user:

1. **Tauri migration approach** — Is the user comfortable with a Rust/Tauri migration (2–3 PRs before DJ features land)?
2. **essentia.js licensing** — essentia.js is AGPL (UPF). Confirm this is acceptable for the project.
3. **QR code manual entry UX** — Confirm the manual IP + QR approach is acceptable vs waiting for mDNS.
4. **Auto-DJ scope in first PR** — Should the first Subsonic PR include Auto-DJ analysis, or just the Subsonic server?

---

## Relevant Files

- `package.json` — Current minimal dependency footprint (music-metadata, react, zustand, vite)
- `src/services/AudioEngine.ts` — Central audio hub (reference for crossfade implementation)
- `src/features/player/visualizerMath.ts` — Existing main-thread DSP (precedent for Web Audio API usage)
- `openspec/changes/subsonic-dj-server/change-context.md` — Full change context
- `openspec/config.yaml` — Project SDD config (400-line review budget, chained PRs, interactive mode)