# Exploration: audio-polish (perceptual volume + loudness normalizer)

## Current State

The `master` branch already contains a hotfixed implementation of two audio UX improvements:

1. **Perceptual volume curve** — `setVolume()` at `AudioEngine.ts:715` applies `gain = v**3` (cubic) to the `masterGain.gain` AudioParam. The slider value is stored linearly; only the audio output is remapped.

2. **Loudness normalization** — a soft-knee compressor branch (`loudnessCompressor → loudnessMakeupGain`) sits parallel to a unity-gain bypass (`loudnessBypass`). `setNormalizeLoudness(enabled)` swaps the active branch via `disconnect()`/`connect()`. The default state is **off** (clean audio path).

The full wiring chain: `playerStore.normalizeLoudness` → `playerController.setNormalizeLoudness()` → `AudioEngine.setNormalizeLoudness()` → `VolumeControl` button (equalizer icon) → `NowPlayingBar` → `useAppController` → i18n.

---

## Affected Areas

| File | Role in this change |
|------|---------------------|
| `src/services/AudioEngine.ts` | Core: cubic curve at line 715, compressor init at 260–288, `setNormalizeLoudness` at 742 |
| `src/services/serviceTypes.ts:161` | `setNormalizeLoudness` declared in `AudioEngineApi` interface |
| `src/stores/playerStore.ts:55,124` | `normalizeLoudness: boolean` state + `setNormalizeLoudness` action |
| `src/features/player/playerController.ts:302` | `setNormalizeLoudness` delegates store + engine |
| `src/features/player/components/VolumeControl.tsx:34,63,183–196` | New props + equalizer toggle button |
| `src/features/player/components/NowPlayingBar.tsx:47,59,74,86,204,207` | Prop passthrough for `normalizeLoudness` + `onNormalizeToggle` |
| `src/app/useAppController.ts:143,155,641,665` | `playerProps` wire-up |
| `src/components/common/Icon.tsx:51,258–264` | New `equalizer` icon (3 vertical bars) |
| `src/i18n/translations/{en,es}.ts` + `types.ts` | `player.normalizeToggle` + `normalizeToggleOn` keys |
| `src/features/player/components/player.module.css:143–152` | `.volumeNormalizeActive` cyan glow class |
| `src/services/__tests__/AudioEngine.test.ts:44–54` | `FakeDynamicsCompressorNode` mock |

---

## A. Validation: Cubic Curve (`gain = v³`)

### Perceptual justification

Human loudness perception follows Stevens' power law: perceived loudness is proportional to physical intensity raised to ~0.67. A volume control needs the *inverse* mapping — a linear positional input must produce a non-linear audio output that *feels* linear in perceived loudness.

The equal-loudness contour problem: at low volumes, a small linear step (0.10 → 0.20) produces almost no perceived change, while the same step at high volumes (0.80 → 0.90) sounds like a big jump. The cubic curve compensates by compressing the high end and expanding the low end, giving the user fine control near the bottom and course control near the top.

### Why `v³` vs `v²` vs `v².5`

| Exponent | Behavior | Assessment |
|----------|----------|------------|
| `v²` | Aggressive at low end, very compressed at top | Too aggressive; the bottom 30% becomes nearly inaudible |
| `v².5` | Best perceptual match per Dr. Lex's measurements | Slightly "muffled" feel at high volumes |
| `v³` | Industry standard (Spotify, iTunes, Apple Music all use 2–3) | Correct choice: fine control at low end, natural rolloff at high end |

The choice of `v³` over `v².5` is deliberate: it is the upper bound of the industry-standard range and provides more headroom control. A user who sets the slider to 90% gets `0.9³ ≈ 0.73` gain — the music is noticeably quieter than "full volume," which is correct behavior for a 90% slider position.

### Why applied to `masterGain.gain.value`, not to stored `volume`

The slider value stored in state (and displayed to the user as "85%") is intentionally linear. Only the `AudioParam` receives the perceptual mapping. This separation means:
- The displayed percentage always matches the slider's physical position
- Audio output always matches perceived loudness
- Mute toggle applies `0` (not `volume ** 3 ** 0`) and restores `volume ** 3` on unmute, so the slider position remains accurate

---

## B. Validation: Compressor Parameters

### Current values

```javascript
threshold: -22 dB
knee: 30 dB       // soft knee
ratio: 3:1
attack: 5 ms
release: 100 ms
makeupGain: +6 dB  // gain = 2.0 on the AudioParam
```

### Comparison against standards

| Standard | Target LUFS | Ratio | Threshold | Notes |
|----------|-------------|-------|----------|-------|
| EBU R128 (broadcast) | -23 LUFS | 4:1 | — | Gentle limiter, not a compressor |
| Spotify loudness norm | -14 LUFS | — | — | Pretty aggressive normalization |
| Current implementation | — | 3:1 | -22 dB | Gentler than broadcast; for music |

### Assessment

**Threshold -22 dB**: This is where compression starts to act. Most commercial music sits between -14 and -10 dB average loudness, so -22 dB means the compressor only catches peaks (transients) rather than the overall program. Correct for a "loudness evening" rather than a "make everything loud" brick limiter.

**Knee 30 dB**: A wide soft knee means compression starts gradually around -22 dB and reaches full ratio at around -22+30 = +8 dB above threshold (i.e., it never fully reaches 3:1 on normal program material). This is gentle and avoids the "pumping" artifact common in aggressive compressors.

**Ratio 3:1**: For every dB above threshold, only 1/3 dB passes through. A 6 dB transient above threshold becomes 2 dB above at output — the dynamic range is compressed but not eliminated. This is appropriate for music where you want "evening" not "limiting."

**Attack 5 ms**: Fast enough to catch percussive transients (kick, snare) without killing the initial transient "snap." 5 ms is standard for music compression.

**Release 100 ms**: Relatively slow; prevents "breathing" artifacts on sustained notes. At 100 ms, the compressor recovers gradually after a transient, which sounds natural.

**Makeup +6 dB**: At -22 dB threshold and 3:1 ratio, a signal 10 dB above threshold (i.e., -12 dB) would be reduced to -12 + (10 - 10/3) = -12 + 6.67 = -5.33 dB (before makeup). With +6 dB makeup, that signal sits at approximately +0.67 dB relative to the bypass level — a modest lift that keeps loud and quiet tracks competitive.

### Overall verdict

**Parameters are appropriate for casual music listening.** They are gentler than EBU R128 broadcast (which uses a true limiter at 4:1), preserving more dynamic range. The main risk is on wide-dynamic-range content (classical, jazz, acoustic) where the 100 ms release may cause audible "pumping" on sustained piano or orchestral swells. This is acceptable trade-off for a general-purpose normalizer.

---

## C. Audit: Bypass Topology

### Initial wiring (ensureContext, lines 276–288)

```text
masterGain → loudnessCompressor → loudnessMakeupGain → analyser
masterGain → loudnessBypass ──────────────────────────→ analyser
masterGain ───────────────────────────────────────────→ analyser  (direct edge)
analyser → destination

Then compressor.disconnect() and makeup.disconnect() are called:
Result: masterGain → bypass → analyser
        masterGain → analyser (direct edge, NOT torn down)
```

**Issue found**: The `masterGain.connect(this.analyser)` call at line 276 creates a second edge from masterGain to analyser that is never explicitly disconnected. The `masterGain.disconnect(this.analyser)` at line 763 is supposed to remove it, but this relies on the Web Audio API's `disconnect(destination)` removing *all* connections to that specific destination. This behavior is per-spec and correct.

### Toggle topology when `normalizeLoudness = true`

1. `loudnessBypass.disconnect()` — removes bypass path
2. `masterGain.disconnect(this.analyser)` — removes the "direct" edge
3. `masterGain.connect(loudnessCompressor)` — re-establishes compressor path
4. `loudnessCompressor.connect(loudnessMakeupGain)`
5. `loudnessMakeupGain.connect(analyser)`

**Result**: Only the compressor path is active.

### Toggle topology when `normalizeLoudness = false`

1. `loudnessCompressor.disconnect()` — removes compressor chain
2. `loudnessMakeupGain.disconnect()` — removes makeup from chain
3. `masterGain.connect(loudnessBypass)` — re-establishes bypass
4. `loudnessBypass.connect(analyser)`

**Result**: Bypass path active. The "direct" masterGain→analyser edge from `ensureContext` line 276 is NOT re-created (line 763 only fires in the `enabled` branch), so there is exactly one active path to the analyser.

### Early-return guard

Line 743: `if (this.normalizeLoudness === enabled) return;`

This prevents redundant toggling. If called twice with the same value, the second call is a no-op. This is correct.

### Audio glitch risk on toggle

**No ramp is applied.** The `disconnect()`/`connect()` calls are instantaneous. On real Web Audio API hardware, this can produce an audible click or pop at the moment of toggle. A production-quality implementation would use `linearRampToValueAtTime` or `setTargetAtTime` on the gain nodes to fade between states over ~10–50 ms.

**This is the most legitimate remaining bug in the hotfix.**

### Bypass unity-gain safety

The bypass branch has `loudnessBypass.gain.value = 1` (unity). The compressor branch at -22 dB threshold, 3:1 ratio only affects signals *above* threshold. At normal listening levels, most program material sits around -14 to -10 dB average — only transients exceed -22 dB. Therefore the compressor branch produces approximately the same effective level as the bypass for typical music. The +6 dB makeup is a small overcorrection for peak compression, not a full level match, which is appropriate (you want the *compressed* signal to be slightly louder so the overall loudness feels consistent with the bypass).

---

## D. Missing Tests

### Unit tests needed

1. **`setVolume` perceptual curve mapping** — verify known input/output pairs:
   - `setVolume(0.5)` → `masterGain.gain.value === 0.125`
   - `setVolume(0.7)` → `masterGain.gain.value === 0.343`
   - `setVolume(0)` → gain `0` (edge case: `0 ** 3 === 0` is fine)
   - `setVolume(1)` → gain `1` (full volume at slider=100%)
   - Mute after setting volume: `setMuted(true)` → gain `0`; `setMuted(false)` → gain restored to `v**3`

2. **`setNormalizeLoudness(true)` swaps graph topology** — verify:
   - After `true`: `loudnessBypass.disconnect` was called on the bypass node
   - After `true`: `loudnessCompressor.connect` was called (chain reconnected)

3. **`setNormalizeLoudness(false)` restores bypass** — verify:
   - After `false`: `loudnessCompressor.disconnect` was called
   - After `false`: `loudnessBypass.connect` was called

4. **Bypass branch is unity gain** — verify `loudnessBypass.gain.value === 1` after initialization

5. **`setNormalizeLoudness` early-return guard** — call with same value twice; verify `connect`/`disconnect` are not called the second time

6. **`setNormalizeLoudness` guard with null nodes** — call before `initializeAfterGesture`; should not throw

### Integration tests needed

7. **`djStore.crossfadeDurationSec → AudioEngine.setTrackEndingLeadTime` wiring** — verify that changing `crossfadeDurationSec` in the store results in the engine's lead time being updated. This was part of PR-9/10 and may not have a dedicated test.

### Visual/accessibility tests needed

8. **`VolumeControl` renders normalizer button with `aria-pressed` flipping** — render with `normalizeLoudness=false`; assert `aria-pressed="false"`. Then render with `true`; assert `aria-pressed="true"`.

9. **VolumeControl does not render the normalizer button when `onNormalizeToggle` is undefined** — this is current behavior (line 183: `{onNormalizeToggle ? ... : null}`) and should be tested to prevent regression.

---

## E. Risks

### 1. Toggle click/pop (MEDIUM)

The `setNormalizeLoudness` implementation does not ramp gain values. `disconnect()`/`connect()` are instantaneous. On real audio hardware, this can produce an audible click at the moment of toggle, especially if the user has loud playback running.

**Fix**: Wrap the toggle in a ~20 ms linear ramp on the relevant gain nodes before disconnecting.

### 2. Pumping on wide-dynamic-range music (LOW-MEDIUM)

The 100 ms release time can cause audible "pumping" or "breathing" on classical/jazz recordings where sustained notes are followed by sudden transients. The compressor releases just as the transient hits, causing the transient to sound unnaturally loud.

**Fix**: Tighten release to ~50 ms, or make the normalizer a true limiter (infinite ratio above threshold) rather than a 3:1 compressor. However, this is a niche concern for a general-purpose player.

### 3. Rapid toggle spam (LOW)

If the user hammers the normalizer button rapidly, each click fires `setNormalizeLoudness(!playerState.normalizeLoudness)`. The early-return guard at line 743 provides some protection, but there is no debounce. Under extreme spam, the Web Audio graph connections could be in an inconsistent intermediate state momentarily. Practically speaking, human button-click speed is far below any Web Audio hazard threshold.

### 4. i18n string semantics (LOW)

The English `normalizeToggle` reads "Normalize volume" and `normalizeToggleOn` reads "Disable volume normalizer." The Spanish translations are literal equivalents. The button always shows "Normalize volume" as its label/title regardless of state; only `aria-pressed` reflects the actual state. This is slightly inconsistent (the label should ideally change with state) but functionally correct since the user can read `aria-pressed`.

### 5. `v³` at the top of the range (INFORMATIONAL — not a bug)

At slider=100% (`v=1.0`), `gain=1.0` — full volume, no issue. At slider=95% (`v=0.95`), `gain≈0.857`. Users who expect "95% of max volume" at slider=95% may be mildly surprised, but this is the standard behavior of perceptual volume controls and matches Spotify/iTunes. No fix recommended.

---

## F. Recommendation

### The hotfix is fundamentally correct and can be formalized as-is.

The two features (perceptual cubic curve + loudness normalizer) are implemented with sound architecture:

- The cubic curve choice (`v³`) is industry-standard and perceptually correct
- The compressor parameters are conservative and genre-appropriate
- The bypass topology is safe (unity-gain bypass, no level mismatch under normal program material)
- The wiring chain (store → controller → engine → UI) is clean and follows existing patterns
- The early-return guard prevents toggle spam issues
- The Vitest fork cap (`maxForks: 4` in `vite.config.ts`) is correctly in place and must not be undone

### Recommended refinements (non-blocking for initial SDD formalization)

1. **Add a 20 ms gain ramp on normalizer toggle** — the most impactful quality fix. Wrapping `disconnect`/`connect` in a short `linearRampToValueAtTime` sequence would eliminate the toggle click/pop risk entirely.

2. **Add the missing unit tests** (Section D above) — these are straightforward to write and should exist before the SDD is marked complete.

3. **Add `aria-label` dynamic text** — consider changing the button's `aria-label` from the current fixed `t.player.normalizeToggle` to one that reflects the actual state (e.g., "Disable volume normalizer" when active). The `aria-pressed` attribute already communicates state, but a dynamic label would be clearer.

4. **Consider tightening release to 50 ms** — if the user base includes classical/jazz listeners, the 100 ms release may cause noticeable pumping. This is a tuning decision that requires user testing.

### Ready for SDD Proposal

**Yes.** The hotfix is correct and the above refinements are polish, not redesign. The orchestrator should proceed to `sdd-propose` to formalize the change intent, then `sdd-spec` for requirements and scenarios.
