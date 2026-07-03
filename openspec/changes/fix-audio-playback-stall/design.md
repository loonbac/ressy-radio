# Design: fix-audio-playback-stall

## Root-cause analysis

### Symptom
Audio plays for a few seconds then stops (or never starts). The WebView repeats:
`gst_base_parse_finish_frame: assertion 'size > 0 || frame->out_buffer' failed`,
and the media element errors with `Internal data stream error.`

### First hypothesis (WRONG — recorded for honesty)
Initial guess: the blob URL is backed by a lazily-read `File`, so WebKitGTK
underruns the GStreamer FLAC parser. Proposed fix: read the file into an
in-memory `Blob`. **This was disproven** — the app already used a `blob:` URL and
an in-memory blob is still a `blob:` URL, so it changes nothing.

### Actual root cause (verified in real WebKitGTK 2.52.4 via MiniBrowser)
WebKitGTK's HTMLMediaElement **streaming FLAC decoder** fails on real,
full-length FLAC files delivered as `blob:` URLs. Evidence (each row = real
`<audio>` + `MediaElementAudioSourceNode`, same graph shape as `AudioEngine`):

| Source | Delivery | Result |
|--------|----------|--------|
| real 156 s FLAC (22 MB) | `blob:` | **ERROR** `Internal data stream error.` |
| clean re-encode, no metadata (156 s) | `blob:` | **ERROR** |
| metadata stripped (156 s) | `blob:` | **ERROR** |
| same audio as **WAV** (156 s) | `blob:` | **PLAYS OK** |
| short 15 s FLAC | `blob:` | plays OK |
| full FLAC over HTTP (ranged) | stream | plays (flaky) |

So it is not the metadata, not the delivery mechanism, and not the audio content
— it is WebKit's *streaming FLAC decode path* choking on longer FLAC blobs. (The
short clip surviving is why the bug first looked size/delivery related.)
`gst-launch-1.0 filesrc ! decodebin` decodes the same file cleanly, and crucially
**`AudioContext.decodeAudioData()` decodes the full 22 MB FLAC in ~210 ms with no
error** — the batch (full-buffer) decode path is reliable where the element's
streaming path is not.

## Solution
In `AudioEngine.loadTrack`, stop handing raw FLAC to the media element. Instead:

```ts
const bytes = await fileRef.file.arrayBuffer();
try {
  const audioBuffer = await ctx.decodeAudioData(bytes.slice(0)); // reliable batch decode
  const wav = encodeAudioBufferToWav(audioBuffer);               // 16-bit PCM WAV
  url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
} catch {
  url = URL.createObjectURL(new Blob([bytes], { type: fileRef.file.type || 'audio/flac' }));
}
deck.element.src = url;
```

- `decodeAudioData` + WAV re-encode are **both independently confirmed working**
  in the target WebView (decode: 210 ms; WAV blob: plays the full 156 s file).
- The WAV blob is played through the **existing HTMLAudioElement transport**, so
  seek / pause / rate / crossfade / `timeupdate` / `ended` are all unchanged —
  only the bytes handed to the element change.
- The `catch` fallback keeps the old raw-blob path for environments without a
  working `decodeAudioData` (jsdom in tests) and short files that decode fine as
  a stream.

### Costs / trade-offs
- **Latency:** ~200–400 ms decode+encode per track load, inside the existing
  `loading` state. Acceptable.
- **Memory:** decoded `AudioBuffer` (float32) + WAV (16-bit) held transiently per
  load; released on `cleanupDeck`/`dispose` (object URL revoked). ~2× during a
  crossfade. Fine for a desktop app.
- **Quality:** `decodeAudioData` resamples to the AudioContext rate and the WAV
  is 16-bit PCM (CD quality). Bit-perfect hi-res is not preserved — an acceptable
  trade for reliable playback. (Future: AudioBufferSourceNode transport or the
  Tauri asset protocol with range streaming would avoid the re-encode.)

## Window titlebar
The white bar is the native GTK server-side decoration. Set
`app.windows[0].decorations: false` in `tauri.conf.json`; add
`data-tauri-drag-region` to the app's sidebar brand header so the borderless
window stays movable. Applied on next app launch.

## Verification
- Real WebKitGTK MiniBrowser: reproduced the bug (blob FLAC → error + assertion)
  and confirmed the fix's two halves (decodeAudioData decodes the full file; WAV
  blob plays it end-to-end) using the user's actual `32ki - Mesmerizer.flac`.
- `pnpm test` green incl. new `encodeAudioBufferToWav` unit tests; `pnpm
  typecheck` green.
- Final manual check (needs app restart for the decorations change): play a track
  end-to-end with no `gst_base_parse_finish_frame` spam; no white titlebar.
</content>
