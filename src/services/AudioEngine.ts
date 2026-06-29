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
  gainNode: GainNode | null;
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
      gainNode: null,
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

    this.masterGain.connect(this.analyser);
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

    // MediaElementAudioSourceNode is created at most once per element —
    // re-creating it would throw "HTMLMediaElement already connected".
    this.deckA.source = this.ctx.createMediaElementSource(this.deckA.element);
    this.deckB.source = this.ctx.createMediaElementSource(this.deckB.element);

    // Wire the per-deck series: source → low → mid → high → gain → master.
    this.deckA.source.connect(this.deckA.lowFilter);
    this.deckA.lowFilter.connect(this.deckA.midFilter);
    this.deckA.midFilter.connect(this.deckA.highFilter);
    this.deckA.highFilter.connect(this.deckA.gainNode);
    this.deckA.gainNode.connect(this.masterGain);

    this.deckB.source.connect(this.deckB.lowFilter);
    this.deckB.lowFilter.connect(this.deckB.midFilter);
    this.deckB.midFilter.connect(this.deckB.highFilter);
    this.deckB.highFilter.connect(this.deckB.gainNode);
    this.deckB.gainNode.connect(this.masterGain);

    return this.ctx;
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
   * Lazy `AudioContext.resume()` after a user gesture. Idempotent: repeated
   * calls return the same context and only resume when the context is
   * suspended. Fires `onAnalyserReady` exactly once after the context is up.
   */
  async initializeAfterGesture(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    this.events.onAnalyserReady(this.analyser);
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
  private loadTrack(deck: Deck, fileRef: FileRef): Promise<void> {
    if (deck.objectUrl) {
      URL.revokeObjectURL(deck.objectUrl);
      deck.objectUrl = null;
    }

    const url = URL.createObjectURL(fileRef.file);
    deck.objectUrl = url;
    deck.element.src = url;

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

    this.attachDeckEvents(inactiveDeck, token);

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

  /** Set master volume in `[0, 1]`. Mute is applied on top when active. */
  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain) {
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
    }
  }

  /** Toggle mute without changing the stored volume. */
  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain) {
      this.masterGain.gain.value = muted ? 0 : this.volume;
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
      if (deck.gainNode) deck.gainNode.disconnect();
      deck.gainNode = null;
    }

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