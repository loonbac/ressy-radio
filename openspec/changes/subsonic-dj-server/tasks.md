# Tasks: Subsonic Server + Auto-DJ

## Review Workload Forecast

- Changed lines: ~3,640 / ~45 files
- 400-line risk: Low (avg ~330/PR, max 390)
- Chained PRs: Yes (11)
- Strategy: force-chained (C3)
- Chain: feature-branch-chain

Decision needed before apply: No
Chained PRs recommended: Yes
Chain strategy: feature-branch-chain
400-line budget risk: Low

**Why feature-branch-chain:** Tracker branch keeps each PR diff focused; preserves rollback control across integration.

### Suggested Work Units (PR → goal → base)

- PR-1: Tauri shell + Vite (~350) — main
- PR-2: Auth + 4 read endpoints (~380) — tracker
- PR-3: stream + browse endpoints + Range (~390) — PR-2
- PR-4: getCoverArt + scrobble + getSong + setAutoDj (~280) — PR-3
- PR-5: QR + djStore + i18n (~300) — PR-4
- PR-6: essentia + Camelot (~370) — PR-1,PR-4
- PR-7: SQLite + recency queue (~340) — PR-6
- PR-8: AutoDjEngine + scoring (~360) — PR-7
- PR-9: Crossfade + EQ (~340) — PR-8
- PR-10: DJ UI components (~350) — PR-5,PR-8,PR-9
- PR-11: Phone toggle E2E + docs (~180) — PR-10

## Phase 1: Tauri Foundation (PR-1)

- [x] 0.1 Delete `package-lock.json` (npm lockfile removed; pnpm is the only package manager)
- [x] 0.2 Create `.npmrc` with security hardening (engine-strict, audit-level=high, etc.)
- [x] 0.3 Create `.pnpmrc` with pnpm-specific config (strict-peer-deps=false, etc.)
- [x] 0.4 Verify `package.json` scripts (no `npm` references; vite/tsc/vitest only)
- [x] 0.5 Add `engines` field to `package.json` (node>=20, pnpm>=9)
- [x] 0.6 Run `pnpm install` → `pnpm-lock.yaml` generated (67 KB, 178 packages)
- [x] 0.7 Run `pnpm run test` → 422/422 tests pass
- [x] 0.8 Run `pnpm run build` → production SPA bundle succeeds (404 KB JS / 50 KB CSS)
- [x] 0.9 Add `package-lock.json` to `.gitignore`
- [x] 1.1.1 `pnpm add -D @tauri-apps/cli@^2.0` → 2.11.3 installed
- [x] 1.1.2 `pnpm add @tauri-apps/api@^2.0` → 2.11.1 installed
- [x] 1.2.1 Create `src-tauri/Cargo.toml` (tauri 2.0, serde, serde_json)
- [x] 1.2.2 Create `src-tauri/build.rs` (tauri_build::build())
- [x] 1.2.3 Create `src-tauri/tauri.conf.json` (devUrl=http://localhost:5173, frontendDist=../dist)
- [x] 1.2.4 Create `src-tauri/src/main.rs` (calls musica_lib::run())
- [x] 1.2.5 Create `src-tauri/src/lib.rs` (minimal Tauri Builder stub)
- [x] 1.2.6 Create placeholder icons (32x32, 128x128, 128x128@2x, icon.ico, icon.icns)
- [x] 1.3.1 Vite `clearScreen: false` (so Cargo output is visible)
- [x] 1.3.2 Vite `envPrefix: ['VITE_', 'TAURI_']`
- [x] 1.3.3 Vite `server.port: 5173`
- [x] 1.3.4 Vite `server.strictPort: true`
- [x] 1.3.5 Vite `server.host: 'localhost'` (Subsonic traffic goes through Tauri :4533, not Vite)
- [x] 1.4.1 `.gitignore` adds `src-tauri/target/`
- [x] 1.4.2 `Cargo.lock` committed for src-tauri (binary reproducibility)
- [x] 1.4.3 `.gitignore` ignores `package-lock.json`
- [x] 1.5.1 `cd src-tauri && cargo check` → PASS (48s after first dep download)
- [x] 1.5.2 `pnpm install` → Tauri deps resolve (240 packages, esbuild postinstall approved)
- [x] 1.5.3 `pnpm run test` → 422/422 pass
- [x] 1.5.4 `pnpm run build` → production bundle succeeds
- [x] 1.5.5 `cd src-tauri && cargo build` → PASS (1m 53s; 180MB debug binary produced)
- [ ] 1.5.6 `cd src-tauri && cargo tauri build` (release + bundle) — **DEFERRED to user** (10-15 min; documented in README)
- [x] 1.6.1 README created with Tauri section, pnpm requirement, scripts, project layout

## Phase 2: Subsonic Server (PR-2 to PR-4)

- [ ] 2.1 axum router; ping/getLicense/getMusicFolders/getArtists; token auth
- [ ] 2.2 Vitest contract tests (4 endpoints)
- [ ] 2.3 getArtist/getAlbum/getMusicDirectory in `library.rs`
- [ ] 2.4 `stream` (`stream.rs`) with Range (tower-http)
- [ ] 2.5 Range contract tests (206 + 200)
- [ ] 2.6 getCoverArt bridge to `ArtworkService`
- [ ] 2.7 getSong + idempotent scrobble buffer
- [ ] 2.8 `setAutoDj` action + CORS (`*`)

## Phase 3: Library Analysis (PR-5 to PR-7)

- [ ] 3.1 Create `src/stores/djStore.ts` (per design)
- [ ] 3.2 DJ i18n strings `translations/{en,es}.ts`
- [ ] 3.3 `QrServerPanel.tsx` + wire into `NavigationSidebar.tsx`
- [ ] 3.4 Add `essentia.js` + WASM loader deps
- [ ] 3.5 Create `services/analysis/analysis.worker.ts`
- [ ] 3.6 `camelot.ts` (24 codes)
- [ ] 3.7 Bridge worker → Tauri `analyze_track`
- [ ] 3.8 `rusqlite` schema (bpm, key, camelot, ts)
- [ ] 3.9 Background queue Rust (recency, ≥10/min)
- [ ] 3.10 Hook FileScanner new-track → enqueue

## Phase 4: Auto-DJ Engine + Crossfade (PR-8 to PR-10)

- [ ] 4.1 `Camelot.compatibility` + `BpmFilter` scoring
- [ ] 4.2 `AutoDjEngine.selectNext` + fallback
- [ ] 4.3 Unit tests all scoring branches
- [ ] 4.4 `AudioEngine.ts` emit `trackending`
- [ ] 4.5 `CrossfadeCoordinator.ts` 2 sources + GainNode
- [ ] 4.6 3-band EQ swap (BiquadFilter) last 4s
- [ ] 4.7 Unit tests gain + EQ ramps
- [ ] 4.8 `DjToggle.tsx` + `CrossfadePreview.tsx` + `AnalysisStatus.tsx`
- [ ] 4.9 Wire djStore into `playerController.ts`

## Phase 5: E2E + Verification (PR-11)

- [ ] 5.1 Symfonium: connect, browse, stream, seek
- [ ] 5.2 Toggle Auto-DJ from phone
- [ ] 5.3 Update README + Symfonium config
- [ ] 5.4 Full suite: 422 + new pass
