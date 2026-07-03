# SDD Change Context: subsonic-dj-server

**Project:** musica  
**Change Name:** subsonic-dj-server  
**Created:** 2026-06-28  
**Artifact Store:** openspec/ + Engram (both)  
**Status:** initialized  

---

## Change Overview

Build a NEW feature that makes musica work both ways:

1. **As a Subsonic-API-compatible server**: The app exposes the Subsonic protocol (used by Navidrome, Funkwhale, Ampache, Airsonic, Symfonium, DSub, play:Sub, etc.) so the user's phone can connect via any Subsonic client app and stream their local FLAC library.

2. **As an Auto-DJ smart mixer**: Between songs, analyze BPM (beat detection), detect musical key, choose next track harmonically-compatible via Camelot wheel notation, sync tempo, and EQ-swap during crossfade.

### User-confirmed scope decisions
- **Subsonic model**: App acts AS the Subsonic server (not just a client). Browser-based implementation — listen on a port, serve the Subsonic REST API over HTTP.
- **DJ level**: Full Auto-DJ with beat-matching, key detection, Camelot wheel compatibility, tempo sync, EQ swap.
- **Process**: Full SDD lifecycle (explore → proposal → spec → design → tasks → apply → verify → sync → archive).

---

## Tech Stack Context (existing)

| Component | Technology |
|-----------|------------|
| Frontend | React 19 + TypeScript 5.8 + Vite 7 |
| State | Zustand 5 |
| Audio Metadata | music-metadata 10 |
| Audio Processing | Web Audio API |
| Testing | Vitest |
| Existing UI | Single-page SPA with CRT retro aesthetic |

### Current app structure
- `musica/` — React SPA (Vite dev server, port 5173)
- No backend server currently
- Audio playback via Web Audio API + HTML5 Audio
- Local FLAC library browsing, playlists, queue

---

## Non-Goals (Deferred Items)

The following are explicitly **out of scope** for this change:

1. **Native mobile app**: No iOS/Android native wrapper (Subsonic clients exist on those platforms)
2. **Multi-user support**: Single local-user model (auth is for API security, not multi-tenant)
3. **Transcoding**: No audio format conversion on-the-fly (serve native FLAC, client handles it)
4. **DLNA/UPnP**: No media renderer/s renderer discovery beyond Subsonic
5. **Podcast support**: Subsonic podcasts not implemented
6. **User-configurable library paths**: Hardcoded paths initially, UI for path management deferred
7. **Playlist sync to cloud**: Local playlists only
8. **Radio/Pandora-style stations**: Auto-DJ plays from library, no AI-generated playlists

---

## Open Architectural Questions (Explore must resolve)

### Q1: Subsonic Server Hosting
**How to run an HTTP server alongside the React SPA?**

Options:
- **Tauri (Rust + WebView)**: Native TCP port, mDNS/Bonjour, single binary. **Recommended.**
- **Electron**: Node.js in main process, native TCP port, mDNS, but heavier bundle.
- **Companion Node.js script**: Bundled with Vite, runs alongside in dev. Dev-only, not for production.
- **Service Worker**: Intercepts requests, but CORS limitations make real Subsonic clients difficult.
- **WebRTC Data Channels**: P2P only, no standard Subsonic client compatibility.

**Decision needed:** Which architecture? Tauri strongly recommended for native port + mDNS.

### Q2: BPM/Key Detection Library
**Can Web Audio API + JavaScript libraries handle beat detection and key analysis?**

Options:
- **Meyda**: Audio feature extraction (BPM, energy, etc.) — but BPM detection is limited.
- **essentia.js**: Full audio analysis suite including BPM and key. Larger bundle, WASM-based.
- **web-audio-beat-detector**: Specialized beat detection library.
- **Custom implementation**: Onset detection + autocorrelation for BPM, chroma features for key. Most work but full control.

**Decision needed:** Which library or custom approach for BPM + key detection?

### Q3: Crossfade / EQ Swap Implementation
**How to implement smooth crossfades with EQ matching?**

Options:
- **Web Audio API**: Two AudioBufferSourceNodes, GainNodes for crossfade curves, BiquadFilterNode for EQ.
- **AudioWorklet**: For real-time processing without main thread blocking.

**Decision needed:** Implement crossfade using standard Web Audio API or AudioWorklet for performance?

### Q4: mDNS/Bonjour Discovery
**How to advertise the Subsonic server on the local network?**

Options:
- **Tauri plugin**: `tauri-plugin-mdns` — native mDNS advertising.
- **Electron**: `bonjour` npm package.
- **Manual**: User manually enters IP:port in Subsonic client.

**Decision needed:** Support mDNS auto-discovery or manual configuration?

### Q5: Subsonic API Scope
**Which Subsonic endpoints are required for MVP?**

Must-have (MVP):
- `ping`, `getLicense` — health check
- `getMusicFolders`, `getArtists`, `getArtist`, `getAlbumList2`, `getAlbum`, `getMusicDirectory` — library browsing
- `search3`, `getSong`, `stream` — playback
- `getCoverArt`, `scrobble` — metadata + listening history

Nice-to-have (Post-MVP):
- Playlists: `getPlaylists`, `getPlaylist`, `createPlaylist`, `updatePlaylist`, `deletePlaylist`
- Lyrics: `getLyrics`
- User management: `getUser`, etc.

**Decision needed:** Which endpoints for initial implementation?

---

## Risk Register

| ID | Risk | Likelihood | Impact | Mitigation |
|----|------|------------|--------|------------|
| R1 | Tauri complexity too high for timeline | Medium | High | Start with minimal Tauri shell, verify Subsonic server works, then add DJ features |
| R2 | BPM/key detection accuracy poor | Medium | Medium | Use proven library (essentia.js), allow manual override in metadata |
| R3 | Cross-browser audio issues | Low | Medium | Test in Chrome, Firefox, Safari; Web Audio API is well-supported |
| R4 | Large audio files cause memory pressure | Medium | Medium | Stream instead of full download; use range requests in Subsonic |
| R5 | CORS blocking Subsonic client requests | Low | High | If SPA, need proxy; Tauri/Electron native avoids CORS entirely |
| R6 | mDNS not working on all networks | Low | Low | Fall back to manual IP:port entry |
| R7 | React SPA + server port conflict | Low | Medium | Tauri handles port allocation; dev mode: Vite on 5173, Subsonic on 4533 |

---

## SDD Configuration

| Setting | Value |
|---------|-------|
| `strict_tdd` | false |
| `review_budget_lines` | 400 |
| `execution_mode` | interactive |
| `chained_pr_strategy` | auto-forecast |
| `artifact_store` | openspec + Engram |

---

## Next Steps

1. **Explore phase** (next): Deep-dive into Tauri setup, Subsonic API implementation, BPM/key detection libraries
2. **Proposal phase**: User confirmation of architecture decisions
3. **Spec phase**: Detailed API contracts, data models, component architecture
4. **Design phase**: UI integration points, DJ controls UX
5. **Tasks phase**: Work breakdown and estimation
6. **Apply phase**: Implementation
7. **Verify phase**: Testing and validation
8. **Sync phase**: Documentation and finalization
9. **Archive phase**: Change closure

---

## Residual Risks

- Architecture decision (Tauri vs Electron vs SPA-only) not yet finalized
- BPM/key detection library performance unknown — needs benchmarking
- mDNS implementation may require platform-specific code
- Subsonic client compatibility testing needed (Navidrome, Symfonium, etc.)