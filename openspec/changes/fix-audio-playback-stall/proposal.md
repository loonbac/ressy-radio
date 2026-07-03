# Proposal: fix-audio-playback-stall

## Intent
Fix the bug where playing a track only produces a few seconds of audio before it
stops, and remove the ugly white native window titlebar so the app presents its
own dark chrome.

## Problem
On the Tauri/WebKitGTK target, starting playback plays a few seconds of audio and
then stalls (or never starts). The WebView logs repeat:

```
GStreamer-Base-CRITICAL **: gst_base_parse_finish_frame:
assertion 'size > 0 || frame->out_buffer' failed
```

Verified in real WebKitGTK 2.52.4 (MiniBrowser, same engine as the app) with the
user's actual FLAC: WebKit's HTMLMediaElement **streaming FLAC decoder** fails on
full-length FLAC files delivered as `blob:` URLs (the app's playback path),
erroring with `Internal data stream error.`. The same audio as a WAV blob plays
fine, and `AudioContext.decodeAudioData()` decodes the whole FLAC reliably. See
`design.md` for the full evidence table and the (disproven) first hypothesis.

Separately, the native GTK window decoration renders a light/white titlebar that
clashes with the app's dark theme. The app already draws its own header, so the
native titlebar is redundant.

## Proposed Outcome
- Playback runs to the end of every track with no mid-track stall on the
  WebKitGTK/Tauri target.
- The FLAC parser is handed a fully-materialized, explicitly-typed blob so the
  GStreamer pipeline never underruns.
- The native white titlebar is gone; the app's own dark header is the top of the
  window and remains draggable.

## Scope
### In Scope
- `AudioEngine.loadTrack`: batch-decode the file with `decodeAudioData`,
  re-encode the PCM to a 16-bit WAV blob, and hand that to the media element
  (with a raw-blob fallback when decode is unavailable).
- Add `encodeAudioBufferToWav` helper + unit tests.
- Remove the temporary `[AE-DIAG]` playback diagnostics.
- `tauri.conf.json`: disable native window decorations.
- Make the app header a window drag region so a decoration-less window can still
  be moved.

### Out of Scope / Non-Goals
- Switching to the Tauri asset protocol (`convertFileSrc`) or an
  AudioBufferSourceNode transport — larger changes noted as future work in
  `design.md`.
- Bit-perfect hi-res playback (the WAV re-encode is 16-bit / context sample rate).
- Custom minimize/maximize/close buttons in the header.
- Any change to the crossfade / EQ / normalizer signal graph.

## Assumptions
- Holding one decoded buffer (two during a crossfade) in memory transiently is
  fine for a desktop app; buffers are released when the deck's object URL is
  revoked on cleanup.
- ~200–400 ms decode+encode latency per track load is acceptable within the
  existing `loading` state.
</content>
