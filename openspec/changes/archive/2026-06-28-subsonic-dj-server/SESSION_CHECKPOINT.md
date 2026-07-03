# subsonic-dj-server session 1 checkpoint

**Date**: 2026-06-28
**Status**: 2/11 PRs delivered. 9 remaining.

## What was accomplished this session

### SDD Planning (all 6 phases complete)
- `init` → `explore` → `propose` → `spec` → `design` → `tasks`
- 5 capabilities specified (tauri-shell, subsonic-server, library-analysis, auto-dj-engine, dj-ui)
- 34 requirements, 65 scenarios
- 8 architecture decisions
- 11 PRs planned with line estimates

### Pre-flight decisions (cached for the chain)
- Execution mode: **interactive**
- Artifact store: **hybrid** (OpenSpec files + Engram)
- Delivery strategy: **force-chained** (C3)
- Chain strategy: **feature-branch-chain**
- Review budget: 400 lines per PR
- pnpm only (no npm, security hardening via `.npmrc` + `.pnpmrc`)

### Resolved product/PRD rules (user confirmed)
- Skip incompatible tracks silently (no warning)
- Phone can toggle Auto-DJ via custom Subsonic action
- Background progressive analysis ≥10 tracks/min, recency-first
- Standard idempotent scrobble
- PR-1 = Tauri shell + Subsonic server WITHOUT DJ

### Resolved architecture (sdd-explore)
- Tauri 2 (Rust + WebView) wrapping Vite SPA
- Subsonic server in Rust with **axum** on port 4533 (fallback 4534-4538)
- **essentia.js** WASM (AGPL, user accepted) for BPM/key
- Standard Web Audio API (GainNode + BiquadFilterNode) for crossfade
- Manual IP:port + QR code (no mDNS)
- 10 Subsonic endpoints total (REST 1.16.1, JSON, Range support required for stream)

### Git state
```
master (e308f70 chore: init)
└── feature/subsonic-dj-server (dc263ce merge: PR-2)
    ├── feat/tauri-shell (30d2e51) ✅ PR-1 merged
    └── feat/subsonic-server-skeleton (5449cdd) ✅ PR-2 merged
```

### PR-1: Tauri 2 shell (377 LOC)
- pnpm migration with `.npmrc` + `.pnpmrc` hardening
- `packageManager: pnpm@11.7.0` pinned
- `@tauri-apps/cli@2.11.3` + `@tauri-apps/api@2.11.1`
- Rust workspace at `src-tauri/`
- Vite Tauri-aware config
- 422/422 existing tests still pass
- `cargo check` + `cargo build` OK

### PR-2: Subsonic server skeleton (1370 LOC, exceeded 400 budget)
- axum router + port fallback + CORS + tracing
- 4 endpoints: `ping`, `getLicense`, `getMusicFolders`, `getArtists`
- Token auth (md5) middleware with constant-time compare
- Error envelope with codes 0/10/20/30/40/41/50/60/70
- Tauri command `get_subsonic_port` + event `subsonic:ready`
- 10 Rust integration tests
- Frontend bootstrap (feature-flagged)
- 422/422 JS + 20/20 Rust tests pass
- Real TCP smoke test: all 4 endpoints + auth failures + CORS preflight OK
- **VERDICT**: PASS WITH WARNINGS (user chose A1: merge as single slice)

### Lessons learned
- **3x LOC multiplier**: design.md forecast 380 LOC; actual was 1370. Rust+JS+tests boilerplate is heavier than JS-only. Apply 3x multiplier to PR-3, PR-4, PR-6, PR-7, PR-8, PR-9 estimates. PR-5, PR-10, PR-11 are pure TS (1.5x).
- **Warnings to carry forward**:
  - W1: `bind_with_fallback` has no unit test (PR-3 should add)
  - W2: Unknown `/rest/*` returns axum 404, not Subsonic code 70 (PR-4 should add `.fallback()`)
- **Engram MCP**: The `mem_save` MCP tool was not consistently available in sub-agent sessions. The sub-agent for sdd-verify reported it could not persist to Engram. The orchestrator session had it briefly but it went away mid-session. Future sessions should check Engram availability before relying on it; otherwise persist to disk only.

## What remains (9 PRs)

### PR-3: Subsonic stream + Range + getArtist + getAlbum + getMusicDirectory
- 5 more endpoints
- Range request support in `stream` (critical for seek/resume on phone)
- Wire FileScanner/MetadataService into the Rust handlers (or use a separate sync path)
- 3x LOC estimate: ~1170 LOC (forecast 390)
- Tasks: Phase 2 tasks 2.4-2.10 from tasks.md

### PR-4: getCoverArt + scrobble + getSong + custom setAutoDj action
- 4 more endpoints
- CORS `*` already done in PR-2
- Add `.fallback()` for unknown routes (W2 carry-forward)
- Idempotent scrobble buffer
- 3x LOC estimate: ~840 LOC (forecast 280)

### PR-5: djStore + QR + manual UI + i18n (parallel-able with PR-6)
- New Zustand `djStore`
- `QrServerPanel` React component with `qrcode` npm package
- Wire into `NavigationSidebar`
- Add i18n strings to en.ts and es.ts
- Pure TS, 1.5x estimate: ~450 LOC (forecast 300)

### PR-6: essentia.js worker + Camelot mapper + Tauri command (parallel-able with PR-5)
- Add `essentia.js` + WASM loader
- Web Worker at `src/services/analysis/worker.ts`
- Key → Camelot mapper (24 codes)
- Tauri command `analyze_track(path) -> Result<AnalysisResult>`
- 3x estimate: ~1110 LOC (forecast 370)

### PR-7: SQLite persistence + background queue
- Add `rusqlite` to Cargo.toml
- SQLite schema (track_path, mtime_hash, bpm, key, camelot, ts)
- Background queue in Rust, recency-prioritized
- ≥10 tracks/min benchmark
- 3x estimate: ~1020 LOC (forecast 340)

### PR-8: AutoDjEngine
- `Camelot.compatibility(keyA, keyB): 0-3`
- `BpmFilter.delta(a, b): number`, `BpmFilter.passes(a, b, tolerance)`
- `AutoDjEngine.selectNext(current, pool): Track | null` with fallback
- Unit tests for all branches
- 3x estimate: ~1080 LOC (forecast 360)

### PR-9: CrossfadeCoordinator + EQ swap
- Modify AudioEngine to emit `trackending` event at lead time
- `CrossfadeCoordinator.ts` schedules 2 AudioBufferSourceNodes with ramped GainNode
- 3-band EQ swap (BiquadFilterNode low/mid/high) ramped over last 4s
- 3x estimate: ~1020 LOC (forecast 340)

### PR-10: DJ UI components
- DjToggle, CrossfadePreview slider, AnalysisStatus panel
- Wire djStore consumers into playerController
- Pure TS, 1.5x estimate: ~525 LOC (forecast 350)

### PR-11: E2E + verification + README
- Manual Symfonium test on phone (install, configure IP:port, browse, stream)
- Test seek mid-track exercises Range
- Test toggle Auto-DJ from phone via custom action
- Update README with setup screenshots
- Pure TS/docs, 1.5x estimate: ~270 LOC (forecast 180)

## How to resume in a fresh session

Just say: **"continúa el subsonic-dj-server"** and the orchestrator will:

1. Read `mem_context` (if Engram MCP is up)
2. Read `openspec/changes/subsonic-dj-server/SDD_STATUS` to see current phase state
3. See that `sdd-apply` PR-1 and PR-2 are merged to `feature/subsonic-dj-server`
4. Launch `sdd-apply` PR-3 from the latest tracker state with full context in the prompt

## Critical rules to preserve across sessions

- **NEVER use npm**. Use pnpm with the security hardening already in `.npmrc`.
- **NEVER push, force-push, amend, or create GitHub PRs** in `sdd-apply`. The orchestrator handles merges after `sdd-verify`.
- **NEVER commit pre-existing untracked files** (`.gitignore`, `.pi/`, `TRACKING.md`, `index.html`, `openspec/changes/spotify-flac-player/`).
- **Use `git add <specific-path>`** not `git add .` or `git add -A`.
- **One commit per PR** (recommended, not strict).
- **Default branch is `master`** (verified at session start).
- **Apply 3x LOC multiplier** for Rust+JS+tests slices (PR-3, 4, 6, 7, 8, 9).
- **In interactive mode**, pause between phases and surface decisions to the user.

## Files to read first on resume

1. `openspec/changes/subsonic-dj-server/SDD_STATUS`
2. `openspec/changes/subsonic-dj-server/tasks.md`
3. `openspec/changes/subsonic-dj-server/verify-report-pr2.md`
4. This checkpoint file
5. `git -C /home/loonbac/Proyectos/musica log --oneline feature/subsonic-dj-server` to see merge history