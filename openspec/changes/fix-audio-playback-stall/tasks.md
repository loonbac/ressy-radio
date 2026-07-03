# Tasks: fix-audio-playback-stall

Source of truth: `proposal.md`, `design.md`.

## Playback stall
- [x] 0. Diagnosis: reproduced in real WebKitGTK MiniBrowser with the user's FLAC.
      First hypothesis (lazy File-backed blob → in-memory blob) DISPROVEN. Real
      cause: WebKit streaming FLAC decode fails on long FLAC blobs; decodeAudioData
      + WAV blob both confirmed working. See `design.md`.
- [x] 1. `AudioEngine.loadTrack`: `decodeAudioData(bytes)` → `encodeAudioBufferToWav`
      → play the WAV blob via the existing element; raw-blob fallback on decode
      failure. `loadTrack` is `async`.
- [x] 1b. Added `encodeAudioBufferToWav` (exported) + unit tests (header + int16
      interleave/clamp).
- [x] 2. Removed the temporary `[AE-DIAG]` diagnostics.
- [x] 3. Kept the `onError` path and the stale-token re-checks intact.
- [x] 3b. Added a jsdom `Blob.prototype.arrayBuffer` shim in `src/test/setup.ts`
      + `decodeAudioData`/`FakeAudioBuffer` in the AudioEngine test mocks.

## Seek bar stuck at 0:00 (follow-up)
- [x] 1c. `play()` / `crossfadeTo()`: after `attachDeckEvents`, emit the known
      `duration`/`position` explicitly. `loadTrack` awaits `loadedmetadata`, so
      the media element's one-shot `durationchange` already fired before the
      listener was attached (especially with the in-memory WAV blob, whose
      metadata is available immediately) — the seek bar stayed at 0:00 / 0:00 and
      the slider never moved. Verified in real WebKitGTK: `onDurationChange`
      now emits 156.76 and the position advances. Added a regression test.

## Window titlebar
- [x] 4. `tauri.conf.json`: set `app.windows[0].decorations: false`.
- [x] 5. Added `data-tauri-drag-region` to the sidebar brand header so the window
      stays movable without a native titlebar.

## Verification
- [x] 6. `pnpm test` green — 652/652 (AudioEngine 32/32, +2 WAV encoder tests).
- [x] 7. `pnpm typecheck` green.
- [x] 8. Engine-level: reproduced the bug and confirmed both halves of the fix in
      real WebKitGTK MiniBrowser with the user's FLAC.
- [ ] 9. Final manual (needs app restart for the decorations change): play a track
      end-to-end in the app with no `gst_base_parse_finish_frame` spam; no white
      titlebar; window drags by the header.
</content>
