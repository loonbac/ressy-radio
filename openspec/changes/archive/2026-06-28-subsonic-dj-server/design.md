# Design: Subsonic Server + Auto-DJ

## Technical Approach

Keep the Vite SPA intact: `src/services/` engines, Zustand stores, `src/features/*` UI. Tauri adds `src-tauri/`: Rust shell, embedded SPA, `axum` Subsonic server on 4533 with 4534–4538 fallback, library/artwork JSON, and Range audio.

Auto-DJ adds `src/features/dj/`, `src/stores/djStore.ts`, and `src/services/analysis/`. `essentia.js` runs in a Worker; Tauri/SQLite persists results for `AutoDjEngine`. `CrossfadeCoordinator` wraps existing `AudioEngine`; `CrossfadeControl.tsx` stays manual.

## Architecture Decisions

| ID | Choice | Alternatives | Rationale |
|----|--------|--------------|-----------|
| DD1 | Tauri 2 shell | Electron, Node sidecar, SPA-only | Native TCP, small bundle, no browser CORS. |
| DD2 | `axum` server | raw `hyper` | Router/extractor ergonomics; Tower CORS/Range middleware. |
| DD3 | SQLite/`rusqlite` | JSON cache | Durable analysis/scrobble state; natural in Rust/Tauri. |
| DD4 | Web Worker analysis | main thread, Rust DSP | Keeps UI/audio responsive; results persist via Tauri command. |
| DD5 | Single hardcoded token user | multi-tenant auth | Matches local app scope; Subsonic token auth still protects LAN calls. |
| DD6 | `playerController.nextFromAutoDj()` | UI-driven selection | Preserves controller as cross-store orchestration boundary. |
| DD7 | Custom action `setAutoDj` | Subsonic-standard only | Required phone toggle; documented as non-spec additive endpoint. |
| DD8 | `CrossfadeCoordinator` | rewrite `AudioEngine` | Reuses existing two decks and adds track-ending lead-time scheduling. |

## Data Flow

```text
Library: Phone → LAN HTTP → Tauri:4533 → axum → library/artwork → JSON | Range bytes
Analysis: FileScanner new track → essentia worker → BPM/key/Camelot → Tauri analyze_track → SQLite → analysis:updated → djStore
Auto-DJ: queueStore Auto-DJ on → AudioEngine trackending → CrossfadeCoordinator → AutoDjEngine → libraryStore pool → compatible track → AudioEngine
```

## File Changes

| File | Action | Description |
|------|--------|-------------|
| `src-tauri/tauri.conf.json` | Create | Tauri config. |
| `src-tauri/Cargo.toml` | Create | Rust deps. |
| `src-tauri/src/main.rs` | Create | Lifecycle/startup. |
| `src-tauri/src/subsonic/mod.rs` | Create | Server module. |
| `src-tauri/src/subsonic/state.rs` | Create | `AppState`. |
| `src-tauri/src/subsonic/auth.rs` | Create | Token auth. |
| `src-tauri/src/subsonic/routes.rs` | Create | `/rest/*.view` router. |
| `src-tauri/src/subsonic/endpoints/system.rs` | Create | `ping`, `getLicense`. |
| `src-tauri/src/subsonic/endpoints/library.rs` | Create | Browse/search/song. |
| `src-tauri/src/subsonic/endpoints/stream.rs` | Create | Range streaming. |
| `src-tauri/src/subsonic/endpoints/artwork.rs` | Create | `getCoverArt`. |
| `src-tauri/src/subsonic/endpoints/scrobble.rs` | Create | Idempotent scrobble. |
| `src-tauri/src/storage/sqlite.rs` | Create | Persistence. |
| `src-tauri/src/commands/analysis.rs` | Create | `analyze_track` bridge. |
| `src-tauri/src/events.rs` | Create | Event emitters. |
| `src/stores/djStore.ts` | Create | DJ state. |
| `src/features/dj/DjToggle.tsx` | Create | LOON CRT toggle. |
| `src/features/dj/QrServerPanel.tsx` | Create | IP:port + QR. |
| `src/features/dj/CrossfadePreview.tsx` | Create | 5–20s fade/EQ. |
| `src/features/dj/AnalysisStatus.tsx` | Create | Queue/progress. |
| `src/services/analysis/essentiaLoader.ts` | Create | WASM loader. |
| `src/services/analysis/analysis.worker.ts` | Create | BPM/key worker. |
| `src/services/analysis/camelot.ts` | Create | Camelot scoring. |
| `src/services/dj/AutoDjEngine.ts` | Create | candidate selector. |
| `src/services/audio/CrossfadeCoordinator.ts` | Create | Fade/EQ schedule. |
| `src/services/AudioEngine.ts` | Modify | Emit `trackending`. |
| `src/services/serviceTypes.ts` | Modify | add `onTrackEnding` event contract. |
| `src/features/player/playerController.ts` | Modify | Add `nextFromAutoDj()`. |
| `src/stores/queueStore.ts` | Modify | Auto-DJ hint. |
| `src/features/player/components/CrossfadeControl.tsx` | Modify | Manual fade. |
| `src/components/navigation/NavigationSidebar.tsx` | Modify | add DJ section. |
| `package.json` | Modify | Tauri/essentia/qrcode deps. |
| `vite.config.ts` | Modify | WASM + Tauri-aware HMR. |
| `src/i18n/translations/{en,es}.ts` | Modify | DJ strings. |

## Interfaces / Contracts

```ts
interface DjStore { isAutoDjEnabled:boolean; crossfadeDurationSec:number; analysisProgress:{queued:number;processed:number;lastTrackId?:string}; setAutoDj(v:boolean, source?:'local'|'subsonic'):void; setCrossfadeDuration(sec:number):void }
interface AutoDjEngine { selectNext(current: Track, pool: Track[]): Track | null }
const Camelot: { compatibility(keyA: string, keyB: string): 0|1|2|3 };
type AnalysisUpdated = { trackId:string; bpm:number; key:string; camelot:string };
// Tauri: analyze_track(path:string): Promise<AnalysisResult>; `analysis:updated` emits AnalysisUpdated.
```

```rust
pub struct AppState { pub config: ServerConfig, pub library_cache: LibraryCache, pub scrobble_buffer: ScrobbleBuffer }
```

## Testing Strategy

| Layer | What | Approach |
|-------|------|----------|
| Unit | Camelot, BPM delta, fallback, djStore, scheduler | Vitest. |
| Integration | djStore+queueStore; AudioEngine event → coordinator | Vitest/jsdom. |
| Contract | 10 endpoints, JSON 1.16.1, Range | Vitest raw fetch vs axum test instance. |
| E2E | Tauri + Symfonium/DSub browse/stream/seek/toggle | Manual LAN checklist. |
| Performance | 100-track analysis ≥10 tracks/min | Synthetic benchmark; existing 422 tests pass. |

## Migration / Rollout

Phase 0/PR-1: Tauri shell + Subsonic server, no DJ. Phase 1/PR-2: Symfonium/DSub verification. Phase 2/PR-3+: analysis, Auto-DJ, coordinator, DJ UI, custom action. Flags: `VITE_ENABLE_SUBSONIC`, `VITE_ENABLE_AUTO_DJ`; dev true, early production false. No migration; FileScanner stays read-only.

## Open Questions

- [ ] Analysis callbacks in main process or worker task? Recommend separate `tokio` task.
- [ ] EQ swap v1: spectral profiles or generic curve? Recommend generic curve.
- [ ] Extra auth header for custom action? Recommend existing token auth.
