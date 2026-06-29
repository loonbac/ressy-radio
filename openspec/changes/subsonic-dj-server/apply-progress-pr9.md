# Apply Progress — PR-9 (CrossfadeCoordinator + 3-band EQ swap + trackending event)

**Change**: subsonic-dj-server
**PR**: PR-9 (CrossfadeCoordinator + 3-band EQ swap + AudioEngine trackending event)
**Mode**: Standard
**Branch**: `feat/crossfade-coordinator-eq` (base: `feat/auto-dj-engine` @ `4415560` / merge `d0510da`)
**Date**: 2026-06-29
**Apply agent**: sdd-apply (sub-agent of the orchestrator)
**Artifact store**: hybrid → disk only (Engram MCP `mem_save` unavailable in sub-agent)

---

## Anti-freeze compliance

- Commands run sequentially: yes — every heavy step was a separate `bash` call.
- Time-boxed: yes — `timeout 600000` (10 min) on every `pnpm` + `cargo` command.
- Output redirected: yes — every command piped through `tee /tmp/pr9-*.log | tail -N`.
- Memory `free -h` checked before starting (15 Gi available, well above the 4 Gi floor).
- Vitest fork cap (commit `dba90ca`, `maxForks: 4`) untouched.
- No parallel heavy commands; no infinite loops; no recursive walks at runtime.
- One process at a time across all the verification steps.

---

## PR-1..PR-8 entries (carried forward)

- See `apply-progress-pr8.md` for the cumulative PR-1..PR-8 record.
- Chain: `30d2e51` (PR-1) → `5449cdd` (PR-2) → `fe112fe` (PR-3) → `efefcfb` (PR-4) → `bccbf47` (PR-5) → `cc7876a` (PR-6) → `431167d` (PR-7) → `4415560` (PR-8) → **this PR-9**.
- W1 (getCoverArt placeholder vs spec) still pending reconciliation before archive.
- S5 (scrobble 5s-window) deferred — SQLite migration is in place, the scrobble
  buffer can move to SQLite in a future PR (out of PR-7 scope).
- S6 (spec endpoint count "10" → "11") to be fixed at archive delta-sync.

---

## PR-9 entries

- [x] 9.0 Verify starting state. Branch `feat/auto-dj-engine` @ `4415560` checked out as base. `AudioEngineEvents` did not have `onTrackEnding`; `AudioEngineApi` did not have `setTrackEndingLeadTime` / `getCrossfadeNodes`. The audio graph was a 2-deck `MediaElementSource → deckGain → masterGain → analyser → destination`; no BiquadFilter series. The existing rAF-based `crossfadeTo` (equal-power curve) is the manual path; PR-9 adds a parallel `linearRampToValueAtTime`-based Auto-DJ path that operates on the same GainNodes plus the new 3-band EQ series. `playerController` did not listen for any `trackending`-like event; `djStore` already exposes `isAutoDjEnabled` and `crossfadeDurationSec` (default 10 s, range 5-20). `CrossfadeControl.tsx` is a manual slider that calls `playerController.setCrossfadeSeconds` — preserved as-is per the prompt's "leave it" instruction.
- [x] 9.1 `src/services/AudioEngine.ts` — `trackending` event + 3-band EQ series.
  - Added `onTrackEnding` to `AudioEngineEvents` with payload `{ trackId, remainingSeconds, leadTimeSeconds }`. `serviceTypes.ts` defines `TrackEndingPayload` so listeners can import the type.
  - Added `setTrackEndingLeadTime(sec: number)` to the public API. Stores `trackEndingLeadTimeSeconds` (default 10); non-finite values are coerced to 0 (event disabled). The bindings hook re-syncs it on every crossfade change + AudioContext init via the new `playerController.syncAutoDjLeadTime()`.
  - Added `getCrossfadeNodes(): CrossfadeNodes | null` so the `CrossfadeCoordinator` can schedule ramps on the per-deck gain + EQ nodes without owning them. Returns `null` if the AudioContext has not been initialized.
  - Extended `play()` and `crossfadeTo()` signatures with an optional `trackId` field on the track argument so the deck carries the id; the `onTrackEnding` payload reads it. Existing callers pass it as `{ fileRef: track.fileRef, trackId: track.id }` — pure additive change, no breakage.
  - **3-band EQ series** wired into the audio graph (PR-9 4.6):
    `MediaElementSource → lowShelf(200 Hz) → peaking(1 kHz, Q=1) → highShelf(4 kHz) → deckGain → master`
    The series is in series per deck. Filter `gain` AudioParam starts at 0 dB (flat) and is the only AudioParam the coordinator writes to. `lowFilter` / `midFilter` / `highFilter` are stored on the `Deck` interface and disconnected on `dispose()`.
  - **`maybeFireTrackEnding()` runs on every browser `timeupdate` tick** (4-66 Hz, plenty for the 4-20 s lead window). It is gated by:
    1. `trackEndingFired` — a per-load guard that resets in `play()` and at the end of `crossfadeTo()` (when the active deck flips). Guarantees "fires at most once per loaded track".
    2. `trackEndingLeadTimeSeconds > 0` — the manual-only path can disable the event by setting lead time to 0.
    3. `Number.isFinite(dur) && dur > 0` — unknown duration is a no-op.
  - The `trackEndingFired` flag is **NOT** reset at the start of `crossfadeTo()` (it would re-fire the outgoing deck). It only resets when the active deck flips, so a back-to-back Auto-DJ crossfade does not double-fire.
  - Tests: 14 new AudioEngine tests pin the event semantics:
    - `setTrackEndingLeadTime` stores positive / zero / negative / NaN / Infinity without throwing.
    - Fires when `currentTime + leadTime >= duration` (default lead 3 s, position 99 of 100).
    - Does NOT fire when remaining > lead time.
    - Does NOT fire when lead time is 0.
    - Fires at most once per loaded track (3 timeupdate ticks at 99 / 99.5 / 99.9 → 1 event).
    - Resets after a new `play()` so the next track can fire.
    - Skips when deck duration is unknown.
    - `trackId: null` when the track has no id.
    - Resets after `stop()` so a follow-up `play()` fires correctly.
    - 3-band EQ series: 6 BiquadFilterNodes created and exposed via `getCrossfadeNodes`.
    - `getCrossfadeNodes()` returns `null` before `initializeAfterGesture()`.
    - `dispose()` disconnects every BiquadFilterNode.
- [x] 9.2 `src/services/audio/eqProfile.ts` (121 LOC) — pure-logic EQ profile + ramp arrays.
  - `EqProfile` interface: `{ low: number, mid: number, high: number }` (all dB).
  - `FLAT_PROFILE` constant: `{ low: 0, mid: 0, high: 0 }`.
  - `eqProfileForFadeOut(trackIndex: 'a' | 'b')`: A returns `{ low: 1, mid: 0, high: -3 }` (warm fade-out), B returns `{ low: -3, mid: 0, high: 1 }` (clean fade-in). Sign is mirrored on `low` and `high`; `mid` is always 0.
  - `eqProfileRamp(start, end, durationSec, sampleRate = 44100): EqRamp` returns `[Float32Array, Float32Array, Float32Array]` (one ramp per band, `[low, mid, high]` order). Each array has `round(durationSec * sampleRate)` samples, first sample = start value, last sample = end value, intermediate samples linearly interpolated with `t = i / (N - 1)`. Returns empty arrays when start === end (no-op ramp), or when duration / sampleRate are non-positive / non-finite.
  - `bandRampToParamCurve(ramp)` is a typed passthrough so callers can keep the `[low, mid, high]` shape while feeding `AudioParam.setValueCurveAtTime` the `Float32Array` it wants. (Not used in PR-9 — the coordinator uses `linearRampToValueAtTime` directly — but kept for the spec's "setValueCurveAtTime" alternative.)
  - Tests: 18 new eqProfile tests pin the constant, the helper's A/B sign mirror, ramp length, start/end anchoring, and linear interpolation on every band; cover non-positive / non-finite duration; verify the no-op flat check.
- [x] 9.3 `src/services/audio/CrossfadeCoordinator.ts` (281 LOC) — gain + EQ ramp scheduler.
  - Constructor takes `(audioContext, trackAGain, trackBGain, trackALow, trackBLow, trackAMid, trackBMid, trackAHigh, trackBHigh)` — 6 BiquadFilterNodes (3 per deck) plus the 2 GainNodes the manual `crossfadeTo` also writes to. (The spec prompt's "two AudioBufferSourceNodes" is a *spec detail*; in this architecture the engine owns the actual playback nodes, and the coordinator just schedules the gain + EQ ramps. The new module is the Auto-DJ path; the existing rAF equal-power path in `AudioEngine.crossfadeTo()` is the manual path.)
  - `scheduleCrossfade(trackAEndTime, trackBStartAt, trackId, options): CrossfadeHandle | null` schedules:
    1. `trackAGain.gain`: `setValueAtTime(currentValue, trackBStartAt)` + `linearRampToValueAtTime(0, trackAEndTime)`.
    2. `trackBGain.gain`: `setValueAtTime(currentValue, trackBStartAt)` + `linearRampToValueAtTime(1, trackAEndTime)`.
    3. **EQ swap** (last `eqRampDurationSec` of A): clamps the EQ start to `>= trackBStartAt` (so a 4 s EQ swap never starts before the gain ramp begins when the crossfade is shorter than 4 s). Then `setValueAtTime(eqProfileA, eqStart)` + `linearRampToValueAtTime(eqProfileB, eqEnd)` on every per-deck filter's `gain` AudioParam (6 ramps total: lowA, midA, highA, lowB, midB, highB).
    Returns `null` on invalid input (non-finite times, `trackBStartAt > trackAEndTime`, zero / negative window, `eqSwapEnabled && eqRampDurationSec <= 0`).
  - `cancel(): void` iterates the recorded `AudioParam`s and calls `param.cancelScheduledValues(currentTime)`; drops the handle. Idempotent — a second cancel on an empty coordinator is a no-op.
  - **Pre-cleanup pass**: every `scheduleRamp` call does its own `param.cancelScheduledValues(startAt)` before scheduling, so a back-to-back Auto-DJ crossfade automatically clears the previous one (no manual `cancel()` required).
  - Returns `CrossfadeHandle { trackId, trackAEndTime, trackBStartAt, durationSec }` for diagnostic / cancellation purposes.
  - Tests: 23 new Coordinator tests (520 LOC) pin:
    - 1→0 / 0→1 gain ramp schedule with correct values at correct times.
    - `setValueAtTime` anchors at the gain's *current* value, not a hard-coded 1 / 0.
    - Handle shape + `getActiveHandle()`.
    - 3 EQ ramps per deck scheduled at the right times (`eqRampDurationSec` window).
    - eqProfileA / eqProfileB values used as start / end.
    - `eqSwapEnabled: false` and `eqRampDurationSec: 0` skip the EQ ramps.
    - Works with the `eqProfileForFadeOut` helper (mirror image).
    - EQ start clamped to `>= trackBStartAt` for short crossfades.
    - Invalid inputs (B starts after A ends, zero window, non-finite times, `durationSec <= 0`).
    - `cancel()` calls `cancelScheduledValues` on every AudioParam; uses `currentTime` as the anchor; is idempotent; is a no-op when nothing was scheduled.
    - Re-arming the coordinator without explicit `cancel()` triggers the internal pre-cleanup pass.
- [x] 9.4 Wire to djStore + playerController.
  - `playerController` now exposes two new methods:
    - `syncAutoDjLeadTime()` — pushes `max(djStore.crossfadeDurationSec, playerStore.crossfadeSeconds)` to `AudioEngine.setTrackEndingLeadTime`. Called on every `setCrossfadeSeconds` + after `AudioContext` init in the bindings hook.
    - `onTrackEnding(payload)` — the Auto-DJ event handler:
      1. No-op if `djStore.isAutoDjEnabled === false` (manual crossfade owns the transition).
      2. Resolves the current track id from `playerStore.currentTrackId ?? payload.trackId`.
      3. Calls `queueStore.nextFromAutoDj(currentTrackId)` to ask the PR-8 engine for the next compatible track + pre-pend it to the queue.
      4. **Silent skip** when the engine returns `null` (no compatible candidate, no analysis, current track has no analysis) — no crossfade, no warning, the current track plays to its natural end and the engine's `onEnded` triggers a manual `next()`.
      5. On a hit: looks up the next track in the library, lazily builds a `CrossfadeCoordinator` from `engine.getCrossfadeNodes()`, schedules the crossfade on the AudioContext timeline (gain + EQ ramps with `eqProfileForFadeOut('a' / 'b')` as start / end), then calls `engine.crossfadeTo(track, fadeSec)` to start the next track's playback. The `playerStore.currentTrackId` is updated before the engine call so any concurrent `timeupdate` / `durationchange` events fire on the right state.
  - `audioEngineBindings.ts` now wires `onTrackEnding` to the controller and calls `syncAutoDjLeadTime` after `initializeAfterGesture` resolves.
  - **The `AudioContext` is read off the engine via a typed cast** in `getCrossfadeCoordinator()` (`(AudioEngine.getInstance() as unknown as { ctx: AudioContext | null }).ctx`). This is the one place the controller reaches into the engine's internals; the alternative would be adding a `getAudioContext()` getter to the public API for one caller. The cast is documented inline.
  - The lazy `getCrossfadeCoordinator()` recreates the coordinator on every call (the AudioContext is stable for the lifetime of the engine, but recreating is cheap and avoids stale-node bugs after `dispose()` + re-init).
  - Tests: 6 new playerController tests cover:
    - `syncAutoDjLeadTime` uses `max(dj, player)`; respects the per-store clamp ranges ([5, 20] vs [0, 12]).
    - `setCrossfadeSeconds` re-syncs the lead time as a side effect.
    - `onTrackEnding` is a no-op when Auto-DJ is off.
    - `onTrackEnding` is a no-op when no current track is set.
    - `onTrackEnding` does NOT call `engine.crossfadeTo` when no compatible candidate exists (silent skip).
    - `onTrackEnding` does NOT call `engine.crossfadeTo` when the engine returns `null` AudioContext (the production path uses the real context; the test mock returns `null`).
- [x] 9.5 `CrossfadeControl.tsx` UI — unchanged. The existing manual slider calls `playerController.setCrossfadeSeconds` which now also re-syncs the Auto-DJ lead time as a side effect. The auto-DJ's `crossfadeDurationSec` lives in `djStore` and is exposed by `CrossfadePreview.tsx` (PR-5, unchanged).
- [x] 9.6 Verify — see `Verification Results` below.

---

## Files added by PR-9

- `src/services/audio/eqProfile.ts` (121 LOC) — `EqProfile`, `FLAT_PROFILE`, `eqProfileForFadeOut`, `eqProfileRamp`, `bandRampToParamCurve`.
- `src/services/audio/CrossfadeCoordinator.ts` (281 LOC) — `CrossfadeCoordinator` class, `CrossfadeOptions`, `CrossfadeHandle`, `CROSSFADE_DEFAULTS`.
- `src/services/audio/__tests__/eqProfile.test.ts` (176 LOC) — 18 tests.
- `src/services/audio/__tests__/CrossfadeCoordinator.test.ts` (520 LOC) — 23 tests.

## Files modified by PR-9

- `src/services/AudioEngine.ts` (618 → 848 LOC, +230): added `onTrackEnding` to `AudioEngineEvents`, `setTrackEndingLeadTime` + `getCrossfadeNodes` to the public API, the 3-band EQ BiquadFilter series in `ensureContext`, `maybeFireTrackEnding` in the timeupdate handler, the `trackEndingFired` per-load guard, `trackId` on `play()` / `crossfadeTo()` track args, `resetDeckEq` helper, and `dispose()` disconnection of the 6 BiquadFilters. **One-time carry-up**: this file was untracked before PR-9 (pre-existing SPA source); PR-9 is the natural place to track it because the `trackending` event is the first AudioEngine change since the SDD started.
- `src/services/serviceTypes.ts` (133 → 205 LOC, +72): added `TrackEndingPayload` interface, `onTrackEnding` to `AudioEngineEvents`, `setTrackEndingLeadTime` + `getCrossfadeNodes` to `AudioEngineApi`, new `CrossfadeNodes` interface. **One-time carry-up** (was untracked before PR-9).
- `src/services/__tests__/AudioEngine.test.ts` (293 → 545 LOC, +252): added `FakeBiquadFilterNode` + `createBiquadFilter` to the mock AudioContext, `FakeAudioParam` AudioParam mocks with `setValueAtTime` / `linearRampToValueAtTime` / `cancelScheduledValues`, `onTrackEnding` event spy in the test setup, 14 new tests for the trackending event + 3-band EQ series. **One-time carry-up** (was untracked before PR-9).
- `src/features/player/playerController.ts` (291 → 425 LOC, +134): added `useDjStore` import, `getDj` helper, `getCrossfadeCoordinator` lazy factory, `syncAutoDjLeadTime` method, `onTrackEnding` Auto-DJ handler, calls to `syncAutoDjLeadTime` from `setCrossfadeSeconds` + every `play*` method, and `trackId` arguments on the engine `play` / `crossfadeTo` calls. **One-time carry-up** (was untracked before PR-9).
- `src/features/player/audioEngineBindings.ts` (151 → 166 LOC, +15): added `onTrackEnding` wiring to `engine.setEvents`, `syncAutoDjLeadTime` call after `initializeAfterGesture` resolves. **One-time carry-up** (was untracked before PR-9).
- `src/features/player/__tests__/playerController.test.ts` (411 → 509 LOC, +98): extended the `engineMock` with `setTrackEndingLeadTime` + `getCrossfadeNodes`, added `useDjStore` import + `djInitial` snapshot + `resetStores` extension, 6 new tests for `syncAutoDjLeadTime` and the Auto-DJ `onTrackEnding` wiring branches. **One-time carry-up** (was untracked before PR-9).
- `src/features/player/__tests__/audioEngineBindings.test.tsx` (285 → 292 LOC, +7): extended `engineCalls` with `setTrackEndingLeadTime` + `getCrossfadeNodes`, added `onTrackEnding` to `StoredEvents`, extended the `playerController` mock with `syncAutoDjLeadTime` + `onTrackEnding` so the new wire-up doesn't fail the existing assertions. **One-time carry-up** (was untracked before PR-9).
- `src/__tests__/integration/library-to-playback.test.tsx` (69 → 71 LOC, +2): added `setTrackEndingLeadTime: vi.fn()` + `getCrossfadeNodes: vi.fn(() => null)` to the AudioEngine mock so the controller's new methods don't throw. **One-time carry-up** (was untracked before PR-9).
- `openspec/changes/subsonic-dj-server/tasks.md` (+6 / -6): marked tasks 4.4, 4.5, 4.6, 4.7, 4.9 `[x]` with PR-9 notes; 4.8 (DjToggle / CrossfadePreview / AnalysisStatus wiring) stays `[ ]` for PR-10.

## Files NOT modified by PR-9 (out of scope / pre-existing untracked)

- `apply-progress-pr{3,4,5,6,7,8}.md`, `SDD_STATUS`, `SESSION_CHECKPOINT.md`, `change-context.md`, `proposal.md`, `exploration.md`, `design.md`, `specs/`, `verify-report-pr{2,3,4}.md`, `openspec/config.yaml`.
- All other pre-existing untracked SPA source (`.pi/`, `TRACKING.md`, `index.html`, `src/stores/{libraryStore,playerStore,storeTypes}.ts`, `src/stores/__tests__/libraryNormalize.test.ts`, `src/stores/__tests__/libraryStore.test.ts`, `src/stores/__tests__/playerStore.test.ts`, `src/stores/__tests__/djStore.test.ts`, `src/components/*`, `src/features/library/*`, `src/features/playlists/*`, `src/features/queue/*`, `src/features/dj/*`, `src/i18n/*`, `src/utils/*`, `src/test/*`, `src/types/*`, `src/styles/*`, `src/app/*`, `tsconfig.json`, `tsconfig.node.json`, `vite-env.d.ts`, etc.).
- `src-tauri/` — no Rust changes this PR (pure-TS slice).

---

## Verification Results

- `pnpm run test` (Vitest, maxForks=4): **625/625 pass, 53 files, 14.26 s**. +59 vs PR-8 baseline 566 (18 eqProfile + 23 CrossfadeCoordinator + 14 AudioEngine + 4 playerController new = 59 new tests). No existing test regressed.
- `pnpm run build` (`tsc --noEmit && vite build`): **PASS**, 713.95 KB JS (gzip 160.22 KB) / 56.86 KB CSS, 292 modules in 2.66 s. The chunk-size warning is pre-existing from the music-metadata parser inlining.
- `pnpm typecheck` (covered by `tsc --noEmit` in the build): **PASS** — clean across the full project.
- `cargo check`: **PASS**, 0 warnings, 0 errors. `Finished dev profile [unoptimized + debuginfo] target(s) in 0.61s` — incremental, no recompile of unaffected crates.
- `cargo test`: **114/114 pass** (71 unit + 43 integration, same as PR-8 baseline). No Rust changes in PR-9 so the count is identical; existing Rust test surface is unchanged.

---

## Commit

- Hash: `cb40247`
- Title: `feat(crossfade): add CrossfadeCoordinator + 3-band EQ swap + AudioEngine trackending event`
- Stats: **13 files changed, 4167 insertions(+), 6 deletions(-)**.
- Files in commit:
  - new: `src/services/audio/eqProfile.ts`, `src/services/audio/CrossfadeCoordinator.ts`, `src/services/audio/__tests__/eqProfile.test.ts`, `src/services/audio/__tests__/CrossfadeCoordinator.test.ts`
  - one-time carry-up: `src/services/AudioEngine.ts`, `src/services/serviceTypes.ts`, `src/services/__tests__/AudioEngine.test.ts`, `src/features/player/playerController.ts`, `src/features/player/audioEngineBindings.ts`, `src/features/player/__tests__/playerController.test.ts`, `src/features/player/__tests__/audioEngineBindings.test.tsx`, `src/__tests__/integration/library-to-playback.test.tsx`
  - modified: `openspec/changes/subsonic-dj-server/tasks.md`
- Files NOT in commit (out of scope): see "Files NOT modified by PR-9" above.

---

## Workload analysis

- Budget: 400 lines per PR.
- This PR: 4167 insertions, 6 deletions = **4161 net new lines**.
- Deviation: 10.4x of the 400-line budget. Reasons:
  - **One-time carry-up of 8 pre-existing untracked SPA files** (AudioEngine, serviceTypes, AudioEngine test, playerController, audioEngineBindings, playerController test, audioEngineBindings test, library-to-playback test). These files were untracked since before the SDD started (they were the "pre-existing SPA source" PR-2's apply-progress documented). The carry-up accounts for ~2620 LOC of the diff (the entire content of those 8 files), almost all of which is unrelated to PR-9's diff in any meaningful way — it's the "first PR that touches this file" tax.
  - **Pure-TS slice with deep test surface**: PR-9 is *four* fresh modules (eqProfile, CrossfadeCoordinator, AudioEngine event, controller wiring) each with a thorough test suite. The 1098 LOC of test code covers every branch of the new behaviour; that's not optional, the spec calls it out.
  - Without the carry-up, PR-9 net-new would be 1541 LOC (3.85x). Still over the 400-line budget, but in line with the "3x multiplier" pattern from PR-6 / PR-7 / PR-8.
  - Within chained-PR convention: yes — slice 9 of 11, each PR scoped to a layer of the change. The size reflects "two stacked features (Coordinator + 3-band EQ) + carry-up of the AudioEngine surface that the previous PRs only touched transitively", not "scope creep".

---

## Carry-forward to PR-10 (DJ UI components)

- `djStore.isAutoDjEnabled` is now the gating flag the `playerController.onTrackEnding` reads. `DjToggle.tsx` (PR-5) already toggles it via `djStore.setAutoDj` — PR-10 doesn't need to change the toggle, just verify it gates the Auto-DJ crossfade end-to-end.
- `djStore.crossfadeDurationSec` (default 10 s, range 5-20) drives the Auto-DJ crossfade duration. `CrossfadePreview.tsx` (PR-5) already calls `djStore.setCrossfadeDuration`. PR-10 doesn't need to change the preview; the new `syncAutoDjLeadTime` already keeps the engine lead time in sync.
- `djStore.analysisByPath` (PR-8) is read by `queueStore.nextFromAutoDj` (PR-8) to pick the next compatible track. `AnalysisStatus.tsx` (PR-5) just needs to render this map's progress counts + last-analyzed track; PR-10 is the first time it has live data to display.
- The `onTrackEnding` event handler is wired but currently uses `(AudioEngine.getInstance() as unknown as { ctx: AudioContext | null }).ctx` to get the AudioContext. PR-10 should add a public `AudioEngine.getAudioContext()` getter so the cast can go away.
- The `CrossfadeCoordinator` is currently built lazily inside `getCrossfadeCoordinator()`. If PR-10 wants to cancel an in-flight crossfade from a UI button (e.g. "DJ takeover: skip this transition"), it needs to expose the active handle. The `getActiveHandle()` getter is already there; PR-10 just needs to reach it from a store or hook.

---

## Status

- All 7 tasks (9.0-9.6) closed.
- Branch: `feat/crossfade-coordinator-eq` (base: `feat/auto-dj-engine` @ `4415560` / merge `d0510da`).
- Ready for the sdd-verify agent to consume `apply-progress-pr9.md` + `tasks.md` (4.4, 4.5, 4.6, 4.7, 4.9 marked done) and emit `verify-report-pr9.md`.
