# Proposal: Subsonic Server + Auto-DJ

## Intent

Make `musica` stream its local FLAC library to phone Subsonic clients. Add Auto-DJ with BPM/key-aware selection, crossfade, and EQ swap.

## Scope

### In Scope
- Tauri 2 shell wrapping the existing Vite SPA.
- Rust Subsonic REST 1.16.1 server on port 4533: `ping`, `getLicense`, `getMusicFolders`, `getArtists`, `getArtist`, `getAlbum`, `getMusicDirectory`, `getSong`, `stream`, `getCoverArt`, `scrobble`; JSON; Range required.
- Auto-DJ: BPM/key analysis, Camelot matching, next-track selection, crossfade, EQ swap, 3-band EQ.
- `essentia.js` WASM worker with persistent queue: 10 tracks/min default, newest first.
- Phone Auto-DJ toggle via custom/extended Subsonic action.
- QR/manual IP:port setup plus DJ controls.

### Out of Scope
- Native app, multi-user, transcoding, podcasts, DLNA, cloud sync, AI/radio, configurable library paths.

## Capabilities

### New Capabilities
- `tauri-shell`: Native wrapper and Rust runtime.
- `subsonic-server`: MVP endpoints, auth placeholder, range streaming.
- `library-analysis`: `essentia.js` worker, queue, BPM/key storage.
- `auto-dj-engine`: Camelot resolver, selector, crossfade/EQ.
- `dj-ui`: Controls, QR, status, phone toggle.

### Modified Capabilities
- None — no existing `openspec/specs/` capabilities exist; `spotify-flac-player` is the foundation.

## Approach

Ship force-chained PRs: PR-1 Tauri shell + Rust server without DJ, PR-2 endpoint/client verification, PR-3+ analysis, Auto-DJ, and UI. React/Vite remains the SPA; Rust owns Subsonic traffic; Web Audio API handles crossfade/EQ.

## Affected Areas

| Area | Impact | Description |
|------|--------|-------------|
| `src-tauri/` | New | Tauri shell + Rust server |
| `src/features/dj/` | New | DJ UI, QR, controls |
| `src/services/analysis/` | New | WASM worker + queue bridge |
| `src/services/audioEngine.ts` | Modified | Crossfade/EQ hooks |
| `src/stores/`, `package.json`, `vite.config.ts` | Modified | State, deps, WASM/Tauri config |

## Risks

| Risk | Likelihood | Mitigation |
|------|------------|------------|
| Tauri CI/build complexity | Medium | Validate shell in PR-1 |
| `stream` Range bugs | Medium | Seek/resume contract tests |
| Small libraries skip often | Medium | Closest-BPM fallback after 5 candidates |
| AGPL licensing | Low | Document accepted license |

## Rollback Plan

Revert individual chained PR merge commits. Disable with `VITE_ENABLE_SUBSONIC=false` and `VITE_ENABLE_AUTO_DJ=false`. If Tauri blocks delivery, keep endpoint contracts and reimplement as a Node companion.

## Dependencies

- Tauri 2/Rust toolchain, `essentia.js` WASM, `qrcode`, Subsonic REST 1.16.1 reference.

## Success Criteria

- [ ] Tauri binary builds and smoke-runs on Linux/Mac/Windows.
- [ ] Symfonium connects, browses, streams FLAC, seeks via Range, and loads cover art.
- [ ] Auto-DJ selects compatible tracks, crossfades/EQ-swaps, and silently skips incompatible tracks.
- [ ] Phone toggle and QR/manual IP setup work; analysis reaches ≥10 tracks/min; existing tests pass.
