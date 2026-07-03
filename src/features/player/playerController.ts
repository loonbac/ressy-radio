import { AudioEngine } from '../../services/AudioEngine';
import { usePlayerStore } from '../../stores/playerStore';
import { useQueueStore } from '../../stores/queueStore';
import { useLibraryStore } from '../../stores/libraryStore';
import { useDjStore } from '../../stores/djStore';
import { CrossfadeCoordinator } from '../../services/audio/CrossfadeCoordinator';
import type { RepeatMode } from '../../types/ui';
import type { TrackEndingPayload } from '../../services/serviceTypes';

// ---------------------------------------------------------------------------
// playerController
// ---------------------------------------------------------------------------
// Cross-store orchestration layer. Components NEVER call AudioEngine or stores
// directly — they call `playerController.*` from a `useAppController` (PR-8b)
// hook. This module coordinates `libraryStore` (track lookup, playlist lookup)
// + `queueStore` (cursor advance, history push, seed) + `playerStore` (transport
// state, current track id, error, compatibility) + `djStore` (Auto-DJ state,
// analysis records) + `AudioEngine` (actual playback) without components
// touching audio nodes.
//
// All public functions are async (so callers can await transport state
// transitions), but most do not actually await anything beyond AudioEngine.play /
// AudioEngine.crossfadeTo. Errors are surfaced via `playerStore.setError` and
// the `error` state, NOT thrown — playback errors should not crash the UI.

// ---------------------------------------------------------------------------
// Helpers — fresh state from each store on every call. Zustand stores expose
// getState() so the controller reads the latest snapshot without subscribing
// (subscription is the controller consumer's responsibility).
// ---------------------------------------------------------------------------

const getPlayer = () => usePlayerStore.getState();
const getQueue = () => useQueueStore.getState();
const getLibrary = () => useLibraryStore.getState();
const getDj = () => useDjStore.getState();

/**
 * Lazily-constructed `CrossfadeCoordinator` singleton bound to the
 * AudioEngine's per-deck gain + EQ nodes. Recreated if the engine
 * disposes (so the next call re-fetches fresh node references).
 */
let cachedCoordinator: CrossfadeCoordinator | null = null;
function getCrossfadeCoordinator(): CrossfadeCoordinator | null {
  const engine = AudioEngine.getInstance();
  const nodes = engine.getCrossfadeNodes();
  if (!nodes) return null;
  // PR-10: use the public `getAudioContext()` getter instead of the typed
  // cast (`AudioEngine.getInstance()['ctx']`) we relied on in PR-9. The
  // cast was a code smell — reaching into the engine's private field —
  // and the new getter is the canonical way for the controller to reach
  // the AudioContext without coupling to the engine's internal layout.
  const ctx = engine.getAudioContext();
  if (!ctx) return null;
  cachedCoordinator = new CrossfadeCoordinator(
    ctx,
    nodes.trackAGain,
    nodes.trackBGain,
    nodes.trackALow,
    nodes.trackBLow,
    nodes.trackAMid,
    nodes.trackBMid,
    nodes.trackAHigh,
    nodes.trackBHigh,
  );
  return cachedCoordinator;
}

/** The Auto-DJ transition plan returned by `POST /api/autodj/next`. */
interface AutoDjPlan {
  nextTrackId: string | null;
  playbackRate: number;
  startAtSec: number;
  delaySec: number;
  fadeSec: number;
}

/** Recent Auto-DJ picks, sent to the server so it avoids immediate repeats. */
const recentAutoDjPicks: string[] = [];

/**
 * Ask the backend for the next track + transition plan. The selection algorithm
 * (harmonic + tempo + energy) and the plan (beat-match rate, intro start, bar
 * delay, fade length) all live server-side, so tuning them is a backend deploy —
 * no frontend reload. Returns `null` on any failure (Auto-DJ then no-ops).
 */
async function fetchAutoDjPlan(body: {
  currentId: string;
  positionSec: number;
  remainingSec: number;
  crossfadeSec: number;
  recent: string[];
}): Promise<AutoDjPlan | null> {
  try {
    const res = await fetch('/api/autodj/next', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) return null;
    return (await res.json()) as AutoDjPlan;
  } catch {
    return null;
  }
}

export const playerController = {
  /**
   * Play a single track by id. Seeds the queue starting at this track (so the
   * user can immediately `next()` to other tracks in the library), updates the
   * player store, and dispatches playback to the AudioEngine.
   */
  async playTrack(trackId: string): Promise<void> {
    const library = getLibrary();
    const track = library.tracksById[trackId];
    if (!track) return;

    // Seed queue starting from this track. Cursor starts on the track itself.
    const queue = getQueue();
    queue.seedFromTracks([trackId], trackId);

    // Set current track in player store and surface a transient "loading" state
    // until the engine fires `playing` / `error` via the bindings hook.
    const player = getPlayer();
    player.setCurrentTrack(trackId);
    player.setPlaybackState('loading');

    try {
      const engine = AudioEngine.getInstance();
      await engine.play({ fileRef: track.fileRef, trackId });
      this.syncAutoDjLeadTime();
    } catch (err) {
      // engine.play surfaces its own onError event; this catch is a defensive
      // belt against unexpected throws (e.g. AudioContext construction failure
      // outside the engine's own try/catch).
      const msg = err instanceof Error ? err.message : 'Playback failed';
      getPlayer().setError(msg);
    }
  },

  /**
   * Play the whole given track set in shuffled order — the "upload a bunch of
   * music and just play it all randomly" flow. Seeds the queue with every
   * track, turns shuffle ON, starts on a random track, and lets `next()`
   * advance through the shuffle order. No-op on an empty set.
   */
  async playAllShuffled(trackIds: string[]): Promise<void> {
    if (trackIds.length === 0) return;
    const library = getLibrary();

    // Random starting track; subsequent tracks follow the shuffle order.
    const startId = trackIds[Math.floor(Math.random() * trackIds.length)];
    if (startId === undefined) return;
    const startTrack = library.tracksById[startId];
    if (!startTrack) return;

    const queue = getQueue();
    // seedFromTracks resets shuffle, so enable shuffle AFTER seeding.
    queue.seedFromTracks(trackIds, startId);
    queue.setShuffle(true);

    const player = getPlayer();
    player.setCurrentTrack(startTrack.id);
    player.setPlaybackState('loading');

    try {
      const engine = AudioEngine.getInstance();
      await engine.play({ fileRef: startTrack.fileRef, trackId: startTrack.id });
      this.syncAutoDjLeadTime();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Playback failed';
      getPlayer().setError(msg);
    }
  },

  /**
   * Play a playlist from the beginning. Seeds the queue with the playlist's
   * tracks in their stored order and dispatches the first track to playback.
   * No-op if the playlist does not exist or has no tracks.
   */
  async playPlaylist(playlistId: string): Promise<void> {
    const library = getLibrary();
    const playlist = library.playlistsById[playlistId];
    if (!playlist || playlist.trackIds.length === 0) return;

    const firstTrackId = playlist.trackIds[0];
    if (!firstTrackId) return;

    const queue = getQueue();
    queue.seedFromTracks(playlist.trackIds, firstTrackId, 'playlist', playlistId);

    const firstTrack = library.tracksById[firstTrackId];
    if (!firstTrack) return;

    const player = getPlayer();
    player.setCurrentTrack(firstTrack.id);
    player.setPlaybackState('loading');

    try {
      const engine = AudioEngine.getInstance();
      await engine.play({ fileRef: firstTrack.fileRef, trackId: firstTrack.id });
      this.syncAutoDjLeadTime();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Playback failed';
      getPlayer().setError(msg);
    }
  },

  /**
   * Play the queue entry under the given entry id. Sets the cursor to the
   * matching entry, then dispatches playback. Used by QueueList row clicks
   * (so users can jump back to a specific queued entry, not just the next
   * linear one).
   */
  async playQueueEntry(entryId: string): Promise<void> {
    const queue = getQueue();
    queue.setCursorByEntry(entryId);

    const cursor = getQueue().cursor;
    const entry = getQueue().entries[cursor];
    if (!entry) return;

    const library = getLibrary();
    const track = library.tracksById[entry.trackId];
    if (!track) return;

    const player = getPlayer();
    player.setCurrentTrack(track.id);
    player.setPlaybackState('loading');

    try {
      const engine = AudioEngine.getInstance();
      await engine.play({ fileRef: track.fileRef, trackId: track.id });
      this.syncAutoDjLeadTime();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Playback failed';
      getPlayer().setError(msg);
    }
  },

  /**
   * Toggle between play and pause. Routes to AudioEngine based on the current
   * playback state. No-op in any other state (idle, loading, buffering, ended,
   * error, unsupported) — those states need an explicit `play*` action first.
   */
  togglePlayPause(): void {
    const player = getPlayer();
    const engine = AudioEngine.getInstance();
    const state = player.playbackState;

    if (state === 'paused') {
      // resume() is async; the bindings hook will sync the player store when
      // the engine fires its state-change event.
      void engine.resume();
    } else if (state === 'playing' || state === 'buffering' || state === 'loading') {
      // Pause from ANY active state — not just 'playing'. The <audio> element
      // fires 'waiting' during FLAC decode, flipping the store to 'buffering';
      // previously a pause click in that window was a silent no-op, so pausing
      // "took several clicks / felt laggy". engine.pause() is idempotent (it
      // early-returns when the element is already paused).
      engine.pause();
    }
  },

  /**
   * Advance to the next queue entry (per the player's repeat mode + shuffle
   * settings) and dispatch playback. When the queue has no next entry:
   * - `repeat='all'` wraps to index 0 (queueStore handles this).
   * - `repeat='one'` keeps the same entry; the engine's own `ended` event is
   *   responsible for restarting it. Here we no-op so we don't double-fire.
   * - `repeat='off'` reaches the end → stop the engine + set playbackState
   *   to 'ended' so the UI can show the explicit end state.
   */
  async next(): Promise<void> {
    const queue = getQueue();
    const player = getPlayer();
    const repeatMode = player.repeatMode;
    const nextEntry = queue.advance(repeatMode);

    if (!nextEntry) {
      // End of queue (or repeat-one restarts the current track via the engine
      // itself; this branch is reached for `off`/`all` only when no advance
      // happened — see queueStore.advance).
      AudioEngine.getInstance().stop();
      player.setPlaybackState('ended');
      return;
    }

    const library = getLibrary();
    const track = library.tracksById[nextEntry.trackId];
    if (!track) return;

    player.setCurrentTrack(track.id);
    player.setPlaybackState('loading');

    const engine = AudioEngine.getInstance();
    const crossfadeSec = player.crossfadeSeconds;

    // Crossfade only when actively playing and the user has a non-zero fade
    // configured. The bindings hook will pick up the engine's state events
    // (loading → playing) regardless of which path we take.
    if (crossfadeSec > 0 && player.playbackState !== 'ended') {
      // Note: at this point playbackState was just set to 'loading' above, so
      // the engine's own state-change events drive the UI. The crossfade check
      // uses the *previous* playbackState — captured before the load started —
      // because a hard "loading" gate would prevent fading from paused/ended
      // states, which the design actually permits.
      await engine.crossfadeTo({ fileRef: track.fileRef, trackId: track.id }, crossfadeSec);
    } else {
      await engine.play({ fileRef: track.fileRef, trackId: track.id });
    }
  },

  /**
   * Move to the previous entry from the queue's history. History is the
   * source of truth — no wraparound to the end of the queue (the spec
   * explicitly rejects that UX). No-op when history is empty.
   */
  async previous(): Promise<void> {
    const queue = getQueue();
    const prevEntry = queue.previous();

    if (!prevEntry) return;

    const library = getLibrary();
    const track = library.tracksById[prevEntry.trackId];
    if (!track) return;

    const player = getPlayer();
    player.setCurrentTrack(track.id);
    player.setPlaybackState('loading');

    try {
      const engine = AudioEngine.getInstance();
      await engine.play({ fileRef: track.fileRef, trackId: track.id });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Playback failed';
      getPlayer().setError(msg);
    }
  },

  /**
   * Seek the active deck to `seconds`. Pure delegation — the engine clamps to
   * `[0, duration]` and fires `onTimeUpdate` so the bindings hook resyncs the
   * player store's `positionSeconds`.
   */
  seek(seconds: number): void {
    AudioEngine.getInstance().seek(seconds);
  },

  /**
   * Set master volume (0..1). Updates both the store (for UI) and the engine
   * (for audio). The store clamps defensively so a UI bug cannot push
   * out-of-range values into the engine. Re-reads the clamped value from
   * the store after the action so the engine sees the post-clamp number,
   * not the caller-supplied one (Zustand replaces the state object on set,
   * so the local `player` reference would otherwise still hold the pre-set
   * snapshot).
   */
  setVolume(volume: number): void {
    getPlayer().setVolume(volume);
    AudioEngine.getInstance().setVolume(getPlayer().volume);
  },

  /**
   * Toggle mute. Updates both the store and the engine. Does NOT change the
   * stored volume (mute is layered on top).
   */
  setMuted(muted: boolean): void {
    const player = getPlayer();
    player.setMuted(muted);
    AudioEngine.getInstance().setMuted(muted);
  },

  /**
   * Toggle the loudness normalizer (PR-14 audio polish). When enabled, the
   * AudioEngine routes the master signal through a soft-knee compressor so
   * loud and quiet tracks play at similar perceived levels. Disabled by
   * default — clean audio path.
   */
  setNormalizeLoudness(enabled: boolean): void {
    getPlayer().setNormalizeLoudness(enabled);
    AudioEngine.getInstance().setNormalizeLoudness(enabled);
  },

  /**
   * Set playback rate (clamped [0.25, 4]). Updates both the store and the
   * engine so a pending crossfade deck matches the live deck. Same
   * post-set re-read pattern as `setVolume` (see comment there).
   */
  setPlaybackRate(rate: number): void {
    getPlayer().setPlaybackRate(rate);
    AudioEngine.getInstance().setPlaybackRate(getPlayer().playbackRate);
  },

  /**
   * Set the repeat mode. Pure store mutation — does not affect playback
   * state until the next advance/ended event.
   */
  setRepeatMode(mode: RepeatMode): void {
    getPlayer().setRepeatMode(mode);
  },

  /**
   * Toggle shuffle. Pure queue mutation — does not affect playback until the
   * next advance event reads the new shuffle state.
   */
  setShuffle(enabled: boolean): void {
    getQueue().setShuffle(enabled);
  },

  /**
   * Set crossfade duration in seconds (clamped [0, 12]). Pure store mutation
   * — the engine picks up the new value on the next crossfade. Also
   * resyncs the Auto-DJ lead time so the `onTrackEnding` event uses the
   * longer of the two.
   */
  setCrossfadeSeconds(seconds: number): void {
    getPlayer().setCrossfadeSeconds(seconds);
    this.syncAutoDjLeadTime();
  },

  // -------------------------------------------------------------------------
  // Auto-DJ wiring (PR-9)
  // -------------------------------------------------------------------------

  /**
   * Push the Auto-DJ lead time to the AudioEngine. The engine fires
   * `onTrackEnding` when the current track's remaining time falls
   * at or below the lead time. We use the *longer* of:
   *
   *   - `djStore.crossfadeDurationSec` (the Auto-DJ override, default 10 s)
   *   - `playerStore.crossfadeSeconds` (the manual slider, default 3 s)
   *
   * …so the lead window always matches the longest active fade.
   * No-op when Auto-DJ is disabled (the engine still has a default
   * 10 s lead so manual crossfades still emit a `trackending` — that's
   * harmless because the bindings hook only acts on it when Auto-DJ
   * is on).
   */
  syncAutoDjLeadTime(): void {
    const player = getPlayer();
    const dj = getDj();
    const leadTime = Math.max(dj.crossfadeDurationSec, player.crossfadeSeconds);
    AudioEngine.getInstance().setTrackEndingLeadTime(leadTime);
  },

  /**
   * Handler for the AudioEngine's `onTrackEnding` event. Wired by the
   * `useAudioEngine` hook. Behaviour:
   *
   *   - If `djStore.isAutoDjEnabled === false`, this is a no-op.
   *     Manual crossfade is owned by `next()` and `previous()`.
   *   - If Auto-DJ is on but the engine has no compatible next track
   *     (`queueStore.nextFromAutoDj` returns `null`), this is a silent
   *     skip — no crossfade is scheduled. The current track plays to
   *     its natural end and the engine's `onEnded` event triggers a
   *     `next()` call (which will go to the manual queue order).
   *   - If Auto-DJ is on and a compatible next track is found, we
   *     schedule a `CrossfadeCoordinator` crossfade on the Web Audio
   *     timeline and call `engine.crossfadeTo` to start the next
   *     track's playback at the right time.
   */
  async onTrackEnding(payload: TrackEndingPayload): Promise<void> {
    const dj = getDj();
    if (!dj.isAutoDjEnabled) return;

    const player = getPlayer();
    const currentTrackId = player.currentTrackId ?? payload.trackId;
    if (!currentTrackId) return;

    // Respect explicit single-track / repeat intent over Auto-DJ mixing:
    //  - repeat-one: loop the current track, don't mix in a new one.
    //  - a single-track queue (the user picked ONE song, e.g. a one-track
    //    album): let it stop / repeat / do-nothing-on-shuffle naturally via the
    //    queue on `onEnded`, instead of Auto-DJ pulling another library track.
    if (player.repeatMode === 'one') return;
    if (getQueue().entries.length <= 1) return;

    const ctx = AudioEngine.getInstance().getAudioContext();
    if (!ctx) return;
    const coordinator = getCrossfadeCoordinator();
    if (!coordinator) return;

    // Ask the BACKEND for the next track + the full transition plan (which
    // track, beat-match rate, intro start, downbeat delay, fade length). The
    // decision logic lives server-side so it can be tuned with a backend deploy
    // (no frontend reload); the browser only EXECUTES the plan via Web Audio.
    const plan = await fetchAutoDjPlan({
      currentId: currentTrackId,
      positionSec: player.positionSeconds,
      remainingSec: payload.remainingSeconds || dj.crossfadeDurationSec,
      crossfadeSec: dj.crossfadeDurationSec,
      recent: recentAutoDjPicks,
    });
    if (!plan || !plan.nextTrackId) return;

    const libraryTrack = getLibrary().tracksById[plan.nextTrackId];
    if (!libraryTrack) return;

    // Remember the pick so the server can avoid immediate repeats next time.
    recentAutoDjPicks.push(plan.nextTrackId);
    if (recentAutoDjPicks.length > 10) recentAutoDjPicks.shift();

    // Wait for the outgoing downbeat (from the plan), then run the blend.
    if (plan.delaySec > 0) await new Promise((r) => setTimeout(r, plan.delaySec * 1000));
    if (!getDj().isAutoDjEnabled) return; // user turned Auto-DJ off during the wait

    const fadeSec = Math.max(0.5, plan.fadeSec);
    const bStartAt = ctx.currentTime;

    // The coordinator owns only the gain ramp + "crossfade active" handle. The
    // engine's `crossfadeTo` does the audible work (gain, bass swap, filter
    // sweep, echo, beat-match) — all in-browser Web Audio.
    coordinator.scheduleCrossfade(bStartAt + fadeSec, bStartAt, currentTrackId, {
      durationSec: fadeSec,
      eqSwapEnabled: false,
    });

    player.setCurrentTrack(plan.nextTrackId);
    player.setPlaybackState('loading');
    try {
      await AudioEngine.getInstance().crossfadeTo(
        { fileRef: libraryTrack.fileRef, trackId: plan.nextTrackId },
        fadeSec,
        {
          bassSwap: true,
          ...(plan.playbackRate !== 1 ? { playbackRate: plan.playbackRate } : {}),
          ...(plan.startAtSec > 0 ? { startAtSec: plan.startAtSec } : {}),
        },
      );
      if (plan.playbackRate !== 1) {
        AudioEngine.getInstance().glideActiveDeckRate(1, Math.min(10, Math.max(5, fadeSec)));
      }
    } catch {
      // The engine's own onError event surfaces the failure; swallow
      // the rejected promise so the controller doesn't throw.
    }
  },

  /**
   * Cancel an Auto-DJ crossfade in flight. Wired to the "Skip
   * transition" button in `DjSidebarSection` (PR-10).
   *
   * - Calls `cancel()` on the cached `CrossfadeCoordinator` (the
   *   one `onTrackEnding` last built). This drops the active
   *   handle and clears every scheduled `AudioParam` automation
   *   at `AudioContext.currentTime`, so the AudioParam values
   *   return to their pre-ramp state.
   * - No-op (returns `false`) when no crossfade is in flight
   *   (the cached coordinator is `null` or its
   *   `getActiveHandle()` returns `null`).
   * - Does NOT touch the engine's own `crossfadeTo` playback —
   *   the next track's HTMLAudioElement keeps playing. The
   *   button is the "DJ takeover" affordance: the user accepts
   *   the Auto-DJ's track pick but rejects the spectral
   *   crossfade shape (gain + EQ ramps snap back to the pre-
   *   crossfade values, so the listener hears a hard cut to
   *   the new track's flat profile).
   *
   * Returns `true` when an in-flight crossfade was cancelled,
   * `false` otherwise — useful for tests + future UI feedback
   * (e.g. toast "Transition skipped").
   */
  cancelCurrentCrossfade(): boolean {
    if (!cachedCoordinator) return false;
    if (cachedCoordinator.getActiveHandle() === null) return false;
    cachedCoordinator.cancel();
    return true;
  },
};

export type PlayerController = typeof playerController;
