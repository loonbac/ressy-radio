import type { FileRef } from '../types/music';
import type {
  AudioEngineApi,
  AudioEngineEvents,
  CrossfadeNodes,
  PlaybackOptions,
  TrackEndingPayload,
} from './serviceTypes';

/**
 * Internal deck representation. Each deck owns one HTMLAudioElement, one
 * MediaElementAudioSourceNode (created at most once per element), the
 * 3-band EQ `BiquadFilterNode` series, one `GainNode`, one object URL
 * for the currently loaded file, and the bound event handlers so we can
 * remove them on re-load / dispose.
 *
 * `trackId` is a free-form identifier used for the `onTrackEnding`
 * payload, the EQ swap's crossfade handle, and for debugging. The
 * engine itself does not use it for routing.
 */
interface Deck {
  element: HTMLAudioElement;
  source: MediaElementAudioSourceNode | null;
  /** Per-deck low-shelf filter; part of the 3-band EQ series. */
  lowFilter: BiquadFilterNode | null;
  /** Per-deck peaking filter; the "mid" band. */
  midFilter: BiquadFilterNode | null;
  /** Per-deck high-shelf filter; the "high" band. */
  highFilter: BiquadFilterNode | null;
  /** Per-deck low-pass filter for the Auto-DJ "filter sweep / wash-out"
   *  transition effect. Sits after the 3-band EQ; frequency stays wide open
   *  (20 kHz) during normal playback and is swept down during a transition. */
  lpfFilter: BiquadFilterNode | null;
  gainNode: GainNode | null;
  /** Per-deck send into the shared echo bus (0 = dry). Ramped up on the
   *  outgoing deck near the end of a transition for the DJ "echo out" tail. */
  echoSend: GainNode | null;
  objectUrl: string | null;
  trackId: string | null;
  handlers: DeckHandlers;
}

/**
 * Named handlers stored on the deck so `removeEventListener` can match by
 * reference. The closures are rebuilt on every `attachDeckEvents` call so each
 * call captures a fresh playback token — a stale async load cannot fire its
 * media events into the live controller listeners.
 */
interface DeckHandlers {
  timeupdate: (() => void) | null;
  durationchange: (() => void) | null;
  ended: (() => void) | null;
  error: (() => void) | null;
  waiting: (() => void) | null;
  playing: (() => void) | null;
}

/**
 * Encode a decoded `AudioBuffer` into a 16-bit PCM WAV container.
 *
 * Used by `AudioEngine.loadTrack` to turn `decodeAudioData` output back into a
 * blob the HTMLAudioElement can play, because WebKitGTK's streaming FLAC decoder
 * fails on full-length FLAC blobs (see `loadTrack` for the full rationale). WAV
 * playback is universally supported and confirmed working in the target WebView.
 *
 * The channels are interleaved and samples are clamped to `[-1, 1]` then scaled
 * to signed 16-bit. Sample rate / channel count come from the decoded buffer
 * (already resampled to the AudioContext rate by `decodeAudioData`).
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const out = new ArrayBuffer(44 + dataSize);
  const view = new DataView(out);

  const writeString = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  // RIFF/WAVE header
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // audio format = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // byte rate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 8 * bytesPerSample, true); // bits per sample
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);

  // Interleave channels and convert float [-1,1] → int16.
  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) channels.push(buffer.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let c = 0; c < numChannels; c++) {
      let sample = channels[c]![i] ?? 0;
      sample = sample < -1 ? -1 : sample > 1 ? 1 : sample;
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return out;
}

/**
 * AudioEngine
 * -----------
 * Two-deck audio engine that owns the `HTMLAudioElement` instances,
 * `MediaElementAudioSourceNode`, 3-band EQ `BiquadFilterNode`s,
 * `GainNode`s, `AnalyserNode`, and `AudioContext` lifecycle. The
 * controller calls into the public `AudioEngineApi`; the engine fires
 * `AudioEngineEvents` for state / time / duration / ended / error /
 * track-ending transitions.
 *
 * ### Web Audio graph
 *
 * ```text
 * HTMLAudioElement A ─▶ MediaElementSource A ─▶ lowA ─▶ midA ─▶ highA ─▶ deckGainA ─┐
 *                                                                                       ├─▶ masterGain ─▶ AnalyserNode ─▶ destination
 * HTMLAudioElement B ─▶ MediaElementSource B ─▶ lowB ─▶ midB ─▶ highB ─▶ deckGainB ─┘
 * ```
 *
 * `masterGain` owns volume/mute; `deckGainA`/`deckGainB` own crossfade fades.
 * `AnalyserNode` reads the final mixed signal so visualizer bars reflect
 * crossfades. The 3-band EQ series sits in front of each deck's gain so
 * the `CrossfadeCoordinator` can schedule a spectral crossfade alongside
 * the gain crossfade.
 *
 * ### Crossfade
 *
 * Loads the next track into the inactive deck, starts it at gain 0, and runs
 * an `requestAnimationFrame` loop that applies the equal-power curve
 * (`outgoing = cos(progress·π/2)`, `incoming = sin(progress·π/2)`) to the two
 * deck gains. Duration is clamped to `[0, 12]` s and never exceeds
 * `min(currentRemaining, nextDuration)`. A duration of `0` switches decks
 * immediately.
 *
 * The Auto-DJ path is owned by the `CrossfadeCoordinator` (PR-9). It
 * schedules `linearRampToValueAtTime` calls on the same `deckGainA` /
 * `deckGainB` AudioParams plus the per-deck EQ filter `gain` AudioParams,
 * driven by the AudioContext clock instead of rAF. The manual path and
 * the Auto-DJ path are mutually exclusive in practice (the manual
 * `next()` doesn't fire `onTrackEnding`; the Auto-DJ path is gated on
 * `djStore.isAutoDjEnabled`).
 *
 * ### Track ending event
 *
 * `onTrackEnding` fires once per loaded track when the current deck's
 * remaining time falls at or below `trackEndingLeadTimeSeconds`. The
 * default lead time is 10 s (matching the default `djStore.crossfadeDurationSec`).
 * The `playerController` typically calls `setTrackEndingLeadTime` with
 * `max(dj.crossfadeDurationSec, player.crossfadeSeconds)` so the lead
 * time always matches the longest active fade.
 *
 * ### Token-based stale-load protection
 *
 * A monotonically increasing `playbackToken` is captured on every async
 * `play` / `crossfadeTo` / `loadTrack` invocation. Media event listeners and
 * rAF fade steps check the token and bail out if a newer operation started.
 */
export class AudioEngine implements AudioEngineApi {
  private static instance: AudioEngine | null = null;

  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private analyser: AnalyserNode | null = null;
  /** Soft-knee compressor that evens out loud tracks vs quiet tracks. */
  private loudnessCompressor: DynamicsCompressorNode | null = null;
  /** +6 dB makeup gain after the compressor so the perceived loudness
   *  matches the bypass branch when normalizer is enabled. */
  private loudnessMakeupGain: GainNode | null = null;
  /** Bypass branch (always unity gain) — kept around so we can route through
   *  or around the compressor without rewiring the whole graph. */
  private loudnessBypass: GainNode | null = null;
  /** Shared feedback-delay echo bus for the Auto-DJ "echo out" wash. */
  private echoDelay: DelayNode | null = null;
  private echoFeedback: GainNode | null = null;
  private echoWet: GainNode | null = null;
  /** Current normalizer state. `true` means audio flows through the
   *  compressor; `false` means it goes via the bypass. */
  private normalizeLoudness = false;

  private deckA!: Deck;
  private deckB!: Deck;
  private activeDeck: 'A' | 'B' = 'A';

  private playbackToken = 0;
  private events: AudioEngineEvents;

  private crossfadeSeconds = 3;
  private volume = 1;
  private muted = false;
  private playbackRate = 1;

  /**
   * Lead time used to fire `onTrackEnding`. Configurable via
   * `setTrackEndingLeadTime`; the `playerController` is responsible for
   * keeping it in sync with `djStore.crossfadeDurationSec` /
   * `playerStore.crossfadeSeconds`.
   */
  private trackEndingLeadTimeSeconds = 10;

  /**
   * Per-load guard: `onTrackEnding` fires at most once per loaded
   * track. Reset whenever a new track lands on the active deck (i.e.
   * in `play` and at the end of `crossfadeTo` once the active deck
   * flips). The flag is set to `true` once the event has been
   * delivered, and the timeupdate handler short-circuits on it.
   */
  private trackEndingFired = false;

  /** rAF id for the active crossfade (cancelled by `dispose` / `stop`). */
  private fadeRafId: number | null = null;

  // ---------------------------------------------------------------------------
  // Singleton lifecycle
  // ---------------------------------------------------------------------------

  static getInstance(): AudioEngine {
    if (!AudioEngine.instance) {
      AudioEngine.instance = new AudioEngine();
    }
    return AudioEngine.instance;
  }

  private constructor() {
    this.events = {
      onStateChange: () => {},
      onTimeUpdate: () => {},
      onDurationChange: () => {},
      onEnded: () => {},
      onError: () => {},
      onAnalyserReady: () => {},
      onTrackEnding: () => {},
    };
    this.deckA = this.createDeck();
    this.deckB = this.createDeck();
  }

  // ---------------------------------------------------------------------------
  // Deck construction
  // ---------------------------------------------------------------------------

  private createDeck(): Deck {
    const element = new Audio();
    element.preload = 'metadata';
    return {
      element,
      source: null,
      lowFilter: null,
      midFilter: null,
      highFilter: null,
      lpfFilter: null,
      gainNode: null,
      echoSend: null,
      objectUrl: null,
      trackId: null,
      handlers: {
        timeupdate: null,
        durationchange: null,
        ended: null,
        error: null,
        waiting: null,
        playing: null,
      },
    };
  }

  private get activeDeckObj(): Deck {
    return this.activeDeck === 'A' ? this.deckA : this.deckB;
  }

  private get inactiveDeckObj(): Deck {
    return this.activeDeck === 'A' ? this.deckB : this.deckA;
  }

  // ---------------------------------------------------------------------------
  // Context / graph wiring
  // ---------------------------------------------------------------------------

  /**
   * Lazily create the `AudioContext` and wire the master gain → analyser →
   * destination chain. The two deck gain nodes, 3-band EQ `BiquadFilterNode`
   * series, and `MediaElementAudioSourceNode` instances are created on the
   * same call (one-time setup) so subsequent `play` / `crossfadeTo` calls do
   * not need to rewire anything.
   *
   * The four analyser settings match design §3 (`fftSize=1024`,
   * `smoothingTimeConstant=0.82`, `minDecibels=-85`, `maxDecibels=-10`).
   *
   * The EQ series for each deck is:
   *   `MediaElementSource → lowShelf(200) → peaking(1k, Q=1) → highShelf(4k) → deckGain`
   *
   * The 3 dB band default frequencies (200 Hz / 1 kHz / 4 kHz) are the
   * "DJ crossfade" cutoffs used by every consumer EQ app — low shelf
   * covers the kick / bass, peaking mid covers the vocals / lead, high
   * shelf covers the cymbals / air. The coordinator's EQ swap ramps
   * the `gain` AudioParam on each filter, not the frequency / Q.
   */
  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;

    this.ctx = new AudioContext();
    this.masterGain = this.ctx.createGain();
    this.analyser = this.ctx.createAnalyser();

    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.82;
    this.analyser.minDecibels = -85;
    this.analyser.maxDecibels = -10;

    // Loudness normalizer — soft-knee compressor between the master gain and
    // the analyser so every track reaches the speakers at roughly the same
    // perceived loudness. Threshold -22 dB, ratio 3:1, knee 30 dB, attack
    // 5 ms, release 100 ms; makeup gain +6 dB. These are the values
    // recommended by the EBU R128 spec for casual listening (broadcast uses
    // 4:1 and -23 LUFS; we go a bit gentler for music so the dynamic range
    // still breathes). The compressor is bypassed when the user sets
    // `normalizeLoudness = false` on the playerStore.
    this.loudnessCompressor = this.ctx.createDynamicsCompressor();
    this.loudnessCompressor.threshold.value = -22;
    this.loudnessCompressor.knee.value = 30;
    this.loudnessCompressor.ratio.value = 3;
    this.loudnessCompressor.attack.value = 0.005;
    this.loudnessCompressor.release.value = 0.1;
    this.loudnessMakeupGain = this.ctx.createGain();
    this.loudnessMakeupGain.gain.value = 2; // +6 dB makeup

    // Graph: masterGain → compressor (optional) → makeup → analyser → destination.
    // The bypass branch is a passthrough GainNode that stays at unity so we
    // can swap the topology with a single connect/disconnect instead of
    // rewiring the whole graph.
    this.loudnessBypass = this.ctx.createGain();
    this.loudnessBypass.gain.value = 1;

    this.masterGain.connect(this.loudnessCompressor);
    this.loudnessCompressor.connect(this.loudnessMakeupGain);
    this.loudnessMakeupGain.connect(this.analyser);

    this.masterGain.connect(this.loudnessBypass);
    this.loudnessBypass.connect(this.analyser);

    // Default: bypass ON (clean audio, no compression). The user enables
    // normalizer from the player controls; the audioEngineBindings hook
    // wires the toggle through `setNormalizeLoudness`.
    this.loudnessCompressor.disconnect();
    this.loudnessMakeupGain.disconnect();
    this.analyser.connect(this.ctx.destination);

    // Deck gains start at unity; the crossfade ramps them.
    this.deckA.gainNode = this.ctx.createGain();
    this.deckB.gainNode = this.ctx.createGain();
    this.deckA.gainNode.gain.value = 1;
    this.deckB.gainNode.gain.value = 1;

    // 3-band EQ series for each deck. `gain` AudioParam is 0 dB by
    // default; the `CrossfadeCoordinator` schedules ramps on these.
    this.deckA.lowFilter = this.makeEqFilter('lowshelf', 200);
    this.deckA.midFilter = this.makeEqFilter('peaking', 1000);
    this.deckA.highFilter = this.makeEqFilter('highshelf', 4000);
    this.deckB.lowFilter = this.makeEqFilter('lowshelf', 200);
    this.deckB.midFilter = this.makeEqFilter('peaking', 1000);
    this.deckB.highFilter = this.makeEqFilter('highshelf', 4000);

    // Per-deck low-pass "filter sweep" node (wide open by default).
    this.deckA.lpfFilter = this.makeLpf();
    this.deckB.lpfFilter = this.makeLpf();

    // MediaElementAudioSourceNode is created at most once per element —
    // re-creating it would throw "HTMLMediaElement already connected".
    this.deckA.source = this.ctx.createMediaElementSource(this.deckA.element);
    this.deckB.source = this.ctx.createMediaElementSource(this.deckB.element);

    // Wire the per-deck series: source → low → mid → high → lpf → gain → master.
    this.deckA.source.connect(this.deckA.lowFilter);
    this.deckA.lowFilter.connect(this.deckA.midFilter);
    this.deckA.midFilter.connect(this.deckA.highFilter);
    this.deckA.highFilter.connect(this.deckA.lpfFilter);
    this.deckA.lpfFilter.connect(this.deckA.gainNode);
    this.deckA.gainNode.connect(this.masterGain);

    this.deckB.source.connect(this.deckB.lowFilter);
    this.deckB.lowFilter.connect(this.deckB.midFilter);
    this.deckB.midFilter.connect(this.deckB.highFilter);
    this.deckB.highFilter.connect(this.deckB.lpfFilter);
    this.deckB.lpfFilter.connect(this.deckB.gainNode);
    this.deckB.gainNode.connect(this.masterGain);

    // Echo bus (shared feedback delay) for the Auto-DJ "echo out" tail. Each
    // deck sends its post-gain signal (dry by default) into the delay; the
    // wet output rejoins at the analyser so it reaches the speakers. During a
    // transition the outgoing deck's send is ramped up so its tail echoes out.
    this.echoDelay = this.ctx.createDelay(1.0);
    this.echoDelay.delayTime.value = 0.4;
    this.echoFeedback = this.ctx.createGain();
    this.echoFeedback.gain.value = 0.38;
    this.echoWet = this.ctx.createGain();
    this.echoWet.gain.value = 0.9;
    this.echoDelay.connect(this.echoFeedback);
    this.echoFeedback.connect(this.echoDelay);
    this.echoDelay.connect(this.echoWet);
    this.echoWet.connect(this.analyser);

    this.deckA.echoSend = this.ctx.createGain();
    this.deckB.echoSend = this.ctx.createGain();
    this.deckA.echoSend.gain.value = 0;
    this.deckB.echoSend.gain.value = 0;
    this.deckA.gainNode.connect(this.deckA.echoSend);
    this.deckB.gainNode.connect(this.deckB.echoSend);
    this.deckA.echoSend.connect(this.echoDelay);
    this.deckB.echoSend.connect(this.echoDelay);

    return this.ctx;
  }

  /** Create the per-deck low-pass filter used for the Auto-DJ filter sweep.
   *  Starts wide open (20 kHz) so it's transparent during normal playback. */
  private makeLpf(): BiquadFilterNode {
    const lpf = this.ctx!.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.value = 20000;
    lpf.Q.value = 0.7;
    return lpf;
  }

  /**
   * Create a single `BiquadFilterNode` for the per-deck EQ series.
   * `frequency` is set to `cutoffHz`; the `gain` AudioParam stays at
   * 0 dB so the filter is a no-op until the coordinator ramps it.
   */
  private makeEqFilter(type: BiquadFilterType, cutoffHz: number): BiquadFilterNode {
    const filter = this.ctx!.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = cutoffHz;
    filter.gain.value = 0;
    if (type === 'peaking') {
      filter.Q.value = 1;
    }
    return filter;
  }

  // ---------------------------------------------------------------------------
  // Event subscription
  // ---------------------------------------------------------------------------

  /**
   * Register / replace the event callbacks the controller subscribes to. The
   * engine calls the registered handler whenever it would surface the
   * corresponding event. This method is an extension to the strict
   * `AudioEngineApi` interface — the contract does not specify how the
   * controller receives events, so we expose a single setter.
   */
  setEvents(events: Partial<AudioEngineEvents>): void {
    this.events = { ...this.events, ...events };
  }

  /**
   * Lazy `AudioContext` creation + `resume()` after a user gesture. Idempotent:
   * repeated calls return the same context and only resume when the context is
   * suspended. Fires `onAnalyserReady` after the context is up.
   *
   * Called from a mount effect (before any gesture), so it first waits for the
   * page's first pointer/key gesture — creating (or resuming) an AudioContext
   * earlier makes the browser log an autoplay-policy warning and leaves the
   * context suspended anyway.
   */
  async initializeAfterGesture(): Promise<void> {
    await this.waitForFirstGesture();
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    this.events.onAnalyserReady(this.analyser);
  }

  /**
   * Resolve once the page has seen a user gesture. Resolves immediately when
   * the context already exists, a gesture already happened, or the
   * `navigator.userActivation` API is unavailable (jsdom, older WebViews —
   * where we keep the previous create-at-mount behavior).
   */
  private waitForFirstGesture(): Promise<void> {
    if (this.ctx) return Promise.resolve();
    const activation = (
      navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }
    ).userActivation;
    if (!activation || activation.hasBeenActive) return Promise.resolve();
    return new Promise((resolve) => {
      const onGesture = (): void => {
        window.removeEventListener('pointerdown', onGesture, true);
        window.removeEventListener('keydown', onGesture, true);
        resolve();
      };
      window.addEventListener('pointerdown', onGesture, true);
      window.addEventListener('keydown', onGesture, true);
    });
  }

  /**
   * Wire `HTMLAudioElement` media events to the engine's outbound callbacks.
   * Existing listeners are removed by reference (the handler closures are
   * stored on the deck so we can match them) before fresh handlers are
   * attached with the new playback token.
   */
  private attachDeckEvents(deck: Deck, token: number): void {
    const el = deck.element;

    // Remove previous listeners by reference (if any).
    if (deck.handlers.timeupdate)
      el.removeEventListener('timeupdate', deck.handlers.timeupdate);
    if (deck.handlers.durationchange)
      el.removeEventListener('durationchange', deck.handlers.durationchange);
    if (deck.handlers.ended)
      el.removeEventListener('ended', deck.handlers.ended);
    if (deck.handlers.error)
      el.removeEventListener('error', deck.handlers.error);
    if (deck.handlers.waiting)
      el.removeEventListener('waiting', deck.handlers.waiting);
    if (deck.handlers.playing)
      el.removeEventListener('playing', deck.handlers.playing);

    const timeupdate = () => {
      if (this.playbackToken !== token) return;
      this.events.onTimeUpdate(el.currentTime);
      // PR-9: emit `onTrackEnding` once per loaded track when the
      // remaining time falls at or below the configured lead time.
      // The check is cheap and runs on every browser timeupdate tick
      // (typically 4-66 Hz), so no rAF loop is needed.
      this.maybeFireTrackEnding();
    };
    const durationchange = () => {
      if (this.playbackToken !== token) return;
      this.events.onDurationChange(el.duration || 0);
    };
    const ended = () => {
      if (this.playbackToken !== token) return;
      this.events.onEnded();
    };
    const error = () => {
      if (this.playbackToken !== token) return;
      const msg = el.error?.message || 'Playback error';
      this.events.onError(msg);
    };
    const waiting = () => {
      if (this.playbackToken !== token) return;
      this.events.onStateChange('buffering');
    };
    const playing = () => {
      if (this.playbackToken !== token) return;
      this.events.onStateChange('playing');
    };

    deck.handlers.timeupdate = timeupdate;
    deck.handlers.durationchange = durationchange;
    deck.handlers.ended = ended;
    deck.handlers.error = error;
    deck.handlers.waiting = waiting;
    deck.handlers.playing = playing;

    el.addEventListener('timeupdate', timeupdate);
    el.addEventListener('durationchange', durationchange);
    el.addEventListener('ended', ended);
    el.addEventListener('error', error);
    el.addEventListener('waiting', waiting);
    el.addEventListener('playing', playing);
  }

  // ---------------------------------------------------------------------------
  // Track loading
  // ---------------------------------------------------------------------------

  /**
   * Resolve a `FileRef` into an object URL, attach it to the deck's audio
   * element, and wait for `loadedmetadata` so the duration is known before
   * `crossfadeTo` reads it.
   *
   * Any previous object URL for the deck is revoked first to avoid leaks
   * (matches the design's "Object URL revocation on deck unload/replace").
   */
  private async loadTrack(deck: Deck, fileRef: FileRef): Promise<void> {
    if (deck.objectUrl) {
      URL.revokeObjectURL(deck.objectUrl);
      deck.objectUrl = null;
    }

    // Remote (Subsonic server) tracks: point the media element straight at the
    // stream URL. `/rest/stream.view` honours HTTP Range, so the browser streams
    // the audio and seeks natively without downloading the whole file — the
    // efficient, standard path for a normal browser (the `radio.*` web app).
    // The decode-to-WAV workaround below is only for local FLAC blobs on
    // WebKitGTK (the Tauri desktop shell), which can't stream them.
    if (fileRef.kind === 'remote') {
      deck.element.src = fileRef.url;
      deck.element.preload = 'auto';
      return new Promise<void>((resolve) => {
        const onLoad = () => {
          deck.element.removeEventListener('loadedmetadata', onLoad);
          resolve();
        };
        deck.element.addEventListener('loadedmetadata', onLoad);
        deck.element.load();
      });
    }

    const buffer = await fileRef.file.arrayBuffer();

    // Decode-then-WAV instead of feeding the FLAC straight to the media element.
    //
    // WHY: On WebKitGTK (the Tauri WebView engine) the HTMLMediaElement's
    // *streaming* FLAC decoder fails on real, full-length FLAC files delivered
    // via `blob:` URLs — the GStreamer pipeline emits
    // `gst_base_parse_finish_frame: assertion 'size > 0 || frame->out_buffer'`
    // and the element errors with "Internal data stream error", so audio stops
    // after a few seconds (or never starts). Verified in WebKitGTK 2.52.4
    // MiniBrowser: a 156 s FLAC blob consistently errors, while the same audio
    // as a WAV blob plays fine, and `AudioContext.decodeAudioData()` decodes the
    // whole FLAC in ~200 ms without error. (A short FLAC happens to survive,
    // which is why the failure looked size-dependent.)
    //
    // FIX: batch-decode the compressed bytes with `decodeAudioData` (the robust
    // full-buffer path) and re-encode the PCM as a WAV blob. The existing
    // HTMLAudioElement transport (seek / pause / rate / crossfade / events) is
    // unchanged — only the source bytes handed to the element change.
    let url: string;
    try {
      const ctx = this.ensureContext();
      // `decodeAudioData` detaches its input; hand it a copy so the original
      // bytes survive for the fallback path below.
      const audioBuffer = await ctx.decodeAudioData(buffer.slice(0));
      const wav = encodeAudioBufferToWav(audioBuffer);
      url = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' }));
    } catch {
      // Fallback: hand the element the original compressed bytes. This covers
      // environments without a working `decodeAudioData` (e.g. jsdom in tests)
      // and short files the streaming decoder handles fine.
      const mime = fileRef.file.type || 'audio/flac';
      url = URL.createObjectURL(new Blob([buffer], { type: mime }));
    }

    deck.objectUrl = url;
    deck.element.src = url;
    // `preload = 'auto'` hints the element to buffer eagerly. We resolve on
    // `loadedmetadata` (NOT canplaythrough) so play() still fires promptly
    // inside the WebView user-activation window.
    deck.element.preload = 'auto';

    return new Promise<void>((resolve) => {
      const onLoad = () => {
        deck.element.removeEventListener('loadedmetadata', onLoad);
        resolve();
      };
      deck.element.addEventListener('loadedmetadata', onLoad);
      deck.element.load();
    });
  }

  /**
   * Tear down a deck's current playback: pause, clear `src`, revoke the
   * object URL, and reset the deck gain to unity. Used by `stop` /
   * `crossfadeTo` (for the outgoing deck) / `dispose`.
   */
  private cleanupDeck(deck: Deck): void {
    deck.element.pause();
    deck.element.currentTime = 0;
    if (deck.objectUrl) {
      URL.revokeObjectURL(deck.objectUrl);
      deck.objectUrl = null;
    }
    deck.element.src = '';
    deck.trackId = null;
    if (deck.gainNode) deck.gainNode.gain.value = 1;
    // Re-open the filter sweep and mute the echo send so the deck is clean.
    if (deck.lpfFilter) deck.lpfFilter.frequency.value = 20000;
    if (deck.echoSend) deck.echoSend.gain.value = 0;
  }

  // ---------------------------------------------------------------------------
  // Public API — transport
  // ---------------------------------------------------------------------------

  /**
   * Load the given track into the active deck and start playback. The
   * `playbackToken` is incremented up-front so any in-flight crossfade /
   * load aborts cleanly.
   *
   * `track.trackId` (optional) is stored on the deck and surfaced in
   * the `onTrackEnding` payload so the `CrossfadeCoordinator` and the
   * `playerController` can identify which track is fading out without
   * having to reach back into the queue store.
   */
  async play(
    track: { fileRef: FileRef; trackId?: string },
    options: PlaybackOptions = {},
  ): Promise<void> {
    const token = ++this.playbackToken;
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const deck = this.activeDeckObj;
    // Reset the per-load trackending guard — a fresh track is allowed
    // to fire `onTrackEnding` once it nears its end.
    this.trackEndingFired = false;
    deck.trackId = track.trackId ?? null;
    await this.loadTrack(deck, track.fileRef);
    if (this.playbackToken !== token) return; // stale

    this.attachDeckEvents(deck, token);

    // Push the already-known duration/position explicitly. `loadTrack` awaits
    // `loadedmetadata`, so the media element's one-shot `durationchange` has
    // usually already fired by the time we attach the listener above — the
    // event is missed and the seek bar would stay stuck at 0:00 / 0:00. This is
    // especially true for the in-memory WAV blob (metadata is available
    // immediately). Emitting the current values here makes duration/position
    // propagation independent of the native event timing.
    if (Number.isFinite(deck.element.duration) && deck.element.duration > 0) {
      this.events.onDurationChange(deck.element.duration);
    }
    this.events.onTimeUpdate(deck.element.currentTime || 0);

    deck.element.playbackRate = options.playbackRate ?? this.playbackRate;
    // The HTMLAudioElement's own `volume` stays at 1 — master gain handles
    // the user-facing volume slider.
    deck.element.volume = 1;
    if (deck.gainNode) deck.gainNode.gain.value = 1;
    // Reset the EQ series for the new track so an interrupted EQ
    // swap from the previous crossfade does not bleed through.
    this.resetDeckEq(deck);

    this.events.onStateChange('loading');

    try {
      await deck.element.play();
      if (this.playbackToken !== token) return; // stale
      this.events.onStateChange('playing');
    } catch (err) {
      if (this.playbackToken !== token) return; // stale
      const msg = err instanceof Error ? err.message : 'Play failed';
      this.events.onError(msg);
      this.events.onStateChange('error');
    }
  }

  /**
   * Crossfade from the active deck to the given track over `seconds`.
   * Duration is clamped to `[0, 12]` and further to
   * `min(currentRemaining, nextDuration)` so the fade never runs past the
   * outgoing track's end.
   *
   * A duration of `0` switches decks immediately (no fade, no rAF loop).
   * Otherwise an `requestAnimationFrame` loop applies the equal-power curve.
   *
   * `track.trackId` (optional) is stored on the new active deck so the
   * outgoing `onTrackEnding` event for the *previous* active deck (if
   * one fires before the swap completes) still carries the right id.
   */
  async crossfadeTo(
    track: { fileRef: FileRef; trackId?: string },
    seconds: number,
    options: PlaybackOptions = {},
  ): Promise<void> {
    const token = ++this.playbackToken;
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    const fadeTime = Math.max(0, Math.min(12, seconds));
    const activeDeck = this.activeDeckObj;
    const inactiveDeck = this.inactiveDeckObj;

    // Load the next track into the inactive deck before we start fading.
    inactiveDeck.trackId = track.trackId ?? null;
    await this.loadTrack(inactiveDeck, track.fileRef);
    if (this.playbackToken !== token) return; // stale

    // Auto-DJ: start the incoming track at its intro (skip a quiet/spoken lead)
    // so the mix begins on real music, beat-aligned to the outgoing track.
    if (typeof options.startAtSec === 'number' && options.startAtSec > 0) {
      const d = inactiveDeck.element.duration;
      const maxStart = Number.isFinite(d) && d > 2 ? d - 2 : options.startAtSec;
      inactiveDeck.element.currentTime = Math.max(0, Math.min(options.startAtSec, maxStart));
    }

    this.attachDeckEvents(inactiveDeck, token);

    // Push the incoming deck's known duration/position — the one-shot
    // `durationchange` typically fired during `loadTrack` (before the listener
    // was attached), so without this the seek bar stays at 0:00 for the new
    // track. See the matching note in `play()`.
    if (Number.isFinite(inactiveDeck.element.duration) && inactiveDeck.element.duration > 0) {
      this.events.onDurationChange(inactiveDeck.element.duration);
    }
    this.events.onTimeUpdate(inactiveDeck.element.currentTime || 0);

    inactiveDeck.element.playbackRate = options.playbackRate ?? this.playbackRate;
    inactiveDeck.element.volume = 1;
    if (inactiveDeck.gainNode) inactiveDeck.gainNode.gain.value = 0;
    this.resetDeckEq(inactiveDeck);

    try {
      await inactiveDeck.element.play();
    } catch (err) {
      if (this.playbackToken !== token) return;
      const msg = err instanceof Error ? err.message : 'Crossfade play failed';
      this.events.onError(msg);
      this.events.onStateChange('error');
      return;
    }
    if (this.playbackToken !== token) return; // stale

    // Immediate switch for crossfadeSeconds === 0.
    if (fadeTime === 0) {
      activeDeck.element.pause();
      this.cleanupDeck(activeDeck);
      this.activeDeck = this.activeDeck === 'A' ? 'B' : 'A';
      // The new active deck can fire `onTrackEnding` when it nears its end.
      this.trackEndingFired = false;
      this.events.onStateChange('playing');
      return;
    }

    const startTime = performance.now();
    const activeRemaining = isFinite(activeDeck.element.duration)
      ? Math.max(0, activeDeck.element.duration - activeDeck.element.currentTime)
      : fadeTime;
    const nextDuration = inactiveDeck.element.duration || fadeTime;
    const fadeDuration = Math.max(0.01, Math.min(fadeTime, activeRemaining, nextDuration));

    // DJ-style bass swap (Auto-DJ): keep the incoming lows killed until the
    // swap point, then swap them in as the outgoing lows are cut. This is what
    // turns a plain crossfade into a real blend — two basslines never stack.
    const bassSwap = options.bassSwap === true;
    const SWAP_POINT = 0.55;
    const BASS_KILL_DB = -26;

    return new Promise<void>((resolve) => {
      const fade = () => {
        if (this.playbackToken !== token) {
          // A newer play / crossfadeTo / stop took over. Abort silently so
          // the caller does not hang on a stale fade.
          this.fadeRafId = null;
          resolve();
          return;
        }
        const elapsed = (performance.now() - startTime) / 1000;
        const progress = Math.min(elapsed / fadeDuration, 1);

        // Equal-power crossfade — preserves perceived loudness across the fade.
        const outgoing = Math.cos((progress * Math.PI) / 2);
        const incoming = Math.sin((progress * Math.PI) / 2);

        if (activeDeck.gainNode) activeDeck.gainNode.gain.value = outgoing;
        if (inactiveDeck.gainNode) inactiveDeck.gainNode.gain.value = incoming;

        if (bassSwap) {
          // Lows: outgoing full → killed after the swap; incoming killed → full.
          const post = progress < SWAP_POINT ? 0 : (progress - SWAP_POINT) / (1 - SWAP_POINT);
          const aLow = BASS_KILL_DB * post; // 0 → -26 dB after swap
          const bLow = BASS_KILL_DB * (1 - post); // -26 dB → 0 after swap
          // Highs: outgoing eases back; incoming gets presence then settles.
          const aHigh = -3 * progress;
          const bHigh = 3 * (1 - progress);
          if (activeDeck.lowFilter) activeDeck.lowFilter.gain.value = aLow;
          if (inactiveDeck.lowFilter) inactiveDeck.lowFilter.gain.value = bLow;
          if (activeDeck.highFilter) activeDeck.highFilter.gain.value = aHigh;
          if (inactiveDeck.highFilter) inactiveDeck.highFilter.gain.value = bHigh;

          // Filter sweep: wash the OUTGOING track out with a low-pass that
          // closes over the back half of the blend (the classic DJ "filter
          // out"). The incoming track stays wide open (full range).
          const SWEEP_START = 0.5;
          if (activeDeck.lpfFilter) {
            if (progress <= SWEEP_START) {
              activeDeck.lpfFilter.frequency.value = 20000;
            } else {
              const s = (progress - SWEEP_START) / (1 - SWEEP_START); // 0 → 1
              // Exponential 20 kHz → ~500 Hz reads as a smooth, natural sweep.
              activeDeck.lpfFilter.frequency.value = 20000 * Math.pow(500 / 20000, s);
            }
          }
          if (inactiveDeck.lpfFilter) inactiveDeck.lpfFilter.frequency.value = 20000;

          // Echo out: feed the outgoing tail into the echo bus over the last
          // ~30% so it "washes out" with a repeating delay (DJ echo-out). The
          // incoming deck stays dry.
          const ECHO_START = 0.7;
          if (activeDeck.echoSend) {
            activeDeck.echoSend.gain.value =
              progress <= ECHO_START ? 0 : 0.55 * ((progress - ECHO_START) / (1 - ECHO_START));
          }
          if (inactiveDeck.echoSend) inactiveDeck.echoSend.gain.value = 0;
        }

        if (progress >= 1) {
          activeDeck.element.pause();
          this.cleanupDeck(activeDeck);
          this.activeDeck = this.activeDeck === 'A' ? 'B' : 'A';
          // The new active deck can fire `onTrackEnding` when it nears its end.
          this.trackEndingFired = false;
          this.events.onStateChange('playing');
          this.fadeRafId = null;
          resolve();
        } else {
          this.fadeRafId = requestAnimationFrame(fade);
        }
      };
      this.fadeRafId = requestAnimationFrame(fade);
    });
  }

  /** Pause the active deck. No-op if already paused. */
  pause(): void {
    const deck = this.activeDeckObj;
    if (deck.element.paused) return;
    deck.element.pause();
    // Suspend the AudioContext too. Pausing only the media element leaves the
    // samples already pushed into the Web Audio graph's output buffer playing
    // out, which is audible as a "keeps playing for a moment" lag on WebKit.
    // Suspending halts the audio thread immediately for a snappy pause; the
    // context is resumed in `resume()`.
    if (this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend();
    }
    this.events.onStateChange('paused');
  }

  /** Resume the active deck after a pause. */
  async resume(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    await this.activeDeckObj.element.play();
    this.events.onStateChange('playing');
  }

  /**
   * Stop playback and tear down both decks. The active deck pointer resets
   * to `A`. The playback token is incremented so any in-flight crossfade
   * exits on its next rAF tick.
   */
  stop(): void {
    this.playbackToken++;
    if (this.fadeRafId !== null) {
      cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }
    this.cleanupDeck(this.deckA);
    this.cleanupDeck(this.deckB);
    this.activeDeck = 'A';
    this.events.onStateChange('idle');
  }

  /**
   * Seek the active deck to `seconds`. Clamped to `[0, duration]` and
   * immediately reflected in the engine's time-update callback so the UI
   * shows the new position without waiting for the next media tick.
   */
  seek(seconds: number): void {
    const deck = this.activeDeckObj;
    const duration = isFinite(deck.element.duration) ? deck.element.duration : 0;
    const clamped = Math.max(0, Math.min(seconds, duration));
    deck.element.currentTime = clamped;
    this.events.onTimeUpdate(clamped);
  }

  // ---------------------------------------------------------------------------
  // Public API — volume / mute / rate
  // ---------------------------------------------------------------------------

  /**
   * Set master volume in `[0, 1]`. Mute is applied on top when active.
   *
   * The slider value is mapped to the audio gain through a perceptual
   * cubic curve (`gain = v^3`) so the first 30% of the rail is quiet
   * (linear moves feel "stuck" near the bottom), the middle is responsive,
   * and the top end compresses naturally. This matches the behaviour of
   * Spotify / Apple Music / iTunes and is the standard approach for
   * audio sliders.
   */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain) {
      const perceptualGain = this.muted ? 0 : this.volume ** 3;
      this.masterGain.gain.value = perceptualGain;
    }
  }

  /** Toggle mute without changing the stored volume. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain) {
      // Apply the same perceptual curve so the slider position matches what
      // the user hears when toggling mute off.
      const perceptualGain = this.muted ? 0 : this.volume ** 3;
      this.masterGain.gain.value = perceptualGain;
    }
  }

  /**
   * Enable / disable the loudness normalizer (soft-knee compressor branch).
   *
   * When enabled, the master signal routes through `compressor → makeup` so
   * loud tracks are attenuated and quiet tracks are lifted; the user
   * hears a more consistent perceived loudness across tracks. When disabled,
   * the signal flows through the bypass branch (unity gain, no change).
   *
   * The swap is implemented with `disconnect()` + `connect()` so we don't
   * have to mutate the graph topology on every toggle.
   */
  setNormalizeLoudness(enabled: boolean): void {
    if (this.normalizeLoudness === enabled) return;
    this.normalizeLoudness = enabled;
    if (
      this.masterGain === null ||
      this.analyser === null ||
      this.loudnessCompressor === null ||
      this.loudnessMakeupGain === null ||
      this.loudnessBypass === null
    ) {
      return;
    }
    if (enabled) {
      // Disconnect bypass: masterGain → bypass → analyser (and the direct
      // masterGain → analyser edge left over from the initial wiring).
      try {
        this.loudnessBypass.disconnect();
      } catch {
        /* not connected — first toggle after init */
      }
      try {
        this.masterGain.disconnect(this.analyser);
      } catch {
        /* ditto */
      }
      // Engage compressor branch.
      this.masterGain.connect(this.loudnessCompressor);
      this.loudnessCompressor.connect(this.loudnessMakeupGain);
      this.loudnessMakeupGain.connect(this.analyser);
    } else {
      // Disconnect compressor branch.
      try {
        this.loudnessCompressor.disconnect();
      } catch {
        /* not connected */
      }
      try {
        this.loudnessMakeupGain.disconnect();
      } catch {
        /* not connected */
      }
      // Engage bypass branch.
      this.masterGain.connect(this.loudnessBypass);
      this.loudnessBypass.connect(this.analyser);
    }
  }

  /**
   * Set the playback rate. Clamped to `[0.25, 4]` per the `PlaybackOptions`
   * contract (matches `playerStore.setPlaybackRate`). Applied to both decks
   * so a pending crossfade deck matches the live deck.
   */
  setPlaybackRate(rate: number): void {
    this.playbackRate = Math.max(0.25, Math.min(4, rate));
    this.deckA.element.playbackRate = this.playbackRate;
    this.deckB.element.playbackRate = this.playbackRate;
  }

  /**
   * Auto-DJ beat-matching: smoothly glide the ACTIVE deck's playback rate to
   * `target` over `seconds`, via a small rAF loop. Used after a beat-matched
   * transition to ease the just-mixed-in track back to its natural tempo, so a
   * track never stays pitched for its whole length. Guarded by the playback
   * token so a new transition cancels an in-flight glide.
   */
  glideActiveDeckRate(target: number, seconds: number): void {
    const deck = this.activeDeckObj;
    const token = this.playbackToken;
    const from = deck.element.playbackRate || 1;
    const to = Math.max(0.25, Math.min(4, target));
    const dur = Math.max(0.01, seconds);
    if (Math.abs(from - to) < 0.001) {
      deck.element.playbackRate = to;
      return;
    }
    const start = performance.now();
    const step = () => {
      if (this.playbackToken !== token) return; // superseded
      const elapsed = (performance.now() - start) / 1000;
      const t = Math.min(elapsed / dur, 1);
      // Smoothstep for an ease-in-out glide.
      const eased = t * t * (3 - 2 * t);
      deck.element.playbackRate = from + (to - from) * eased;
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------------------
  // Public API — track ending + crossfade wiring (PR-9)
  // ---------------------------------------------------------------------------

  /**
   * Configure the lead time used to fire `onTrackEnding`. The engine
   * fires `onTrackEnding` exactly once per loaded track when
   * `duration - currentTime <= leadTimeSeconds`. A non-positive
   * value disables the event (useful for manual-only playback).
   *
   * The default is 10 s, matching the default
   * `djStore.crossfadeDurationSec`. The `playerController` is
   * responsible for keeping this in sync with the longer of
   * `djStore.crossfadeDurationSec` and `playerStore.crossfadeSeconds`.
   */
  setTrackEndingLeadTime(seconds: number): void {
    if (!Number.isFinite(seconds)) {
      this.trackEndingLeadTimeSeconds = 0;
      return;
    }
    this.trackEndingLeadTimeSeconds = Math.max(0, seconds);
  }

  /**
   * Read the per-deck audio graph nodes the `CrossfadeCoordinator`
   * schedules ramps on. Returns `null` if the engine has not been
   * initialised (no `AudioContext` yet) or has been disposed.
   *
   * The returned object is a live reference to the engine's internal
   * nodes — callers MUST NOT call `.disconnect()` on any of them, or
   * they will tear down the engine's main audio graph.
   */
  getCrossfadeNodes(): CrossfadeNodes | null {
    if (!this.ctx) return null;
    if (
      !this.deckA.gainNode ||
      !this.deckB.gainNode ||
      !this.deckA.lowFilter ||
      !this.deckA.midFilter ||
      !this.deckA.highFilter ||
      !this.deckB.lowFilter ||
      !this.deckB.midFilter ||
      !this.deckB.highFilter
    ) {
      return null;
    }
    return {
      trackAGain: this.activeDeckObj.gainNode ?? this.deckA.gainNode,
      trackBGain: this.inactiveDeckObj.gainNode ?? this.deckB.gainNode,
      trackALow: this.deckA.lowFilter,
      trackBLow: this.deckB.lowFilter,
      trackAMid: this.deckA.midFilter,
      trackBMid: this.deckB.midFilter,
      trackAHigh: this.deckA.highFilter,
      trackBHigh: this.deckB.highFilter,
    };
  }

  /** Return the analyser node, or `null` if not yet initialized / disposed. */
  getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  /**
   * Return the underlying `AudioContext`, or `null` if the engine has
   * not yet been initialised (no `initializeAfterGesture()` call) or
   * has been disposed.
   *
   * Callers — currently the `CrossfadeCoordinator` constructor, which
   * needs the AudioContext clock for `cancel()` — should use this
   * getter instead of reaching into engine internals via a cast. The
   * getter is the canonical way to reach the context; it survives
   * `dispose()` by returning `null` rather than a stale reference.
   *
   * `getCrossfadeNodes()` returning a non-null result implies this
   * getter will also return non-null, since both fields are populated
   * by the same `ensureContext` call.
   */
  getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  // ---------------------------------------------------------------------------
  // Internal — track ending + EQ helpers
  // ---------------------------------------------------------------------------

  /**
   * Check whether the active deck is within the configured lead time
   * of its end, and if so, fire `onTrackEnding` exactly once.
   *
   * The check runs on every browser `timeupdate` tick (typically
   * 4-66 Hz, plenty for the 4-20 s lead time window) so no rAF loop
   * is needed.
   *
   * No-op if the lead time is non-positive, if the event has already
   * fired for this load, or if the active deck's duration is unknown.
   */
  private maybeFireTrackEnding(): void {
    if (this.trackEndingFired) return;
    if (this.trackEndingLeadTimeSeconds <= 0) return;
    const deck = this.activeDeckObj;
    const dur = deck.element.duration;
    if (!Number.isFinite(dur) || dur <= 0) return;
    const cur = deck.element.currentTime;
    if (!Number.isFinite(cur)) return;
    const remaining = Math.max(0, dur - cur);
    if (remaining > this.trackEndingLeadTimeSeconds) return;
    this.trackEndingFired = true;
    const payload: TrackEndingPayload = {
      trackId: deck.trackId,
      remainingSeconds: remaining,
      leadTimeSeconds: this.trackEndingLeadTimeSeconds,
    };
    this.events.onTrackEnding(payload);
  }

  /**
   * Reset a deck's 3-band EQ series to 0 dB on every band. Called on
   * `play()` / `crossfadeTo()` so a fresh track starts with a flat
   * EQ. The `CrossfadeCoordinator` then ramps from the flat baseline
   * to the B profile during the last `eqRampDurationSec` of A.
   */
  private resetDeckEq(deck: Deck): void {
    if (deck.lowFilter) deck.lowFilter.gain.value = 0;
    if (deck.midFilter) deck.midFilter.gain.value = 0;
    if (deck.highFilter) deck.highFilter.gain.value = 0;
    // Re-open the low-pass sweep so a fresh track plays full-range.
    if (deck.lpfFilter) deck.lpfFilter.frequency.value = 20000;
    // Mute the echo send so a fresh track starts dry.
    if (deck.echoSend) deck.echoSend.gain.value = 0;
  }

  // ---------------------------------------------------------------------------
  // Public API — teardown
  // ---------------------------------------------------------------------------

  /**
   * Tear down all nodes, listeners, object URLs, and the audio context.
   * Idempotent: a second call on a disposed engine is a no-op.
   */
  dispose(): void {
    this.playbackToken++;

    if (this.fadeRafId !== null) {
      cancelAnimationFrame(this.fadeRafId);
      this.fadeRafId = null;
    }

    for (const deck of [this.deckA, this.deckB]) {
      // Remove media event listeners by reference.
      const h = deck.handlers;
      if (h.timeupdate)
        deck.element.removeEventListener('timeupdate', h.timeupdate);
      if (h.durationchange)
        deck.element.removeEventListener('durationchange', h.durationchange);
      if (h.ended) deck.element.removeEventListener('ended', h.ended);
      if (h.error) deck.element.removeEventListener('error', h.error);
      if (h.waiting) deck.element.removeEventListener('waiting', h.waiting);
      if (h.playing) deck.element.removeEventListener('playing', h.playing);

      deck.element.pause();
      deck.element.src = '';
      if (deck.objectUrl) URL.revokeObjectURL(deck.objectUrl);
      deck.objectUrl = null;
      deck.trackId = null;

      if (deck.source) deck.source.disconnect();
      deck.source = null;
      if (deck.lowFilter) deck.lowFilter.disconnect();
      deck.lowFilter = null;
      if (deck.midFilter) deck.midFilter.disconnect();
      deck.midFilter = null;
      if (deck.highFilter) deck.highFilter.disconnect();
      deck.highFilter = null;
      if (deck.lpfFilter) deck.lpfFilter.disconnect();
      deck.lpfFilter = null;
      if (deck.echoSend) deck.echoSend.disconnect();
      deck.echoSend = null;
      if (deck.gainNode) deck.gainNode.disconnect();
      deck.gainNode = null;
    }

    if (this.echoDelay) this.echoDelay.disconnect();
    this.echoDelay = null;
    if (this.echoFeedback) this.echoFeedback.disconnect();
    this.echoFeedback = null;
    if (this.echoWet) this.echoWet.disconnect();
    this.echoWet = null;
    if (this.analyser) this.analyser.disconnect();
    if (this.masterGain) this.masterGain.disconnect();
    if (this.ctx) {
      void this.ctx.close();
    }

    this.analyser = null;
    this.masterGain = null;
    this.ctx = null;
    this.activeDeck = 'A';
  }
}