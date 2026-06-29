import { create } from 'zustand';
import type { RepeatMode } from '../types/ui';
import { createId } from '../utils/ids';
import { useDjStore } from './djStore';
import { useLibraryStore } from './libraryStore';
import { AutoDjEngine, type AnalyzedTrack } from '../services/autoDj/engine';

// ---------------------------------------------------------------------------
// Queue entry
// ---------------------------------------------------------------------------

export type QueueSource = 'library' | 'playlist' | 'manual';

export interface QueueEntry {
  id: string;
  trackId: string;
  source: QueueSource;
  sourceId?: string;
  enqueuedAt: number;
}

// ---------------------------------------------------------------------------
// Store interface
// ---------------------------------------------------------------------------

export interface QueueStore {
  entries: QueueEntry[];
  history: QueueEntry[];
  cursor: number;
  visible: boolean;
  shuffleEnabled: boolean;
  shuffleOrder: string[]; // array of QueueEntry.id in shuffled order

  seedFromTracks: (
    trackIds: string[],
    startTrackId?: string,
    source?: QueueSource,
    sourceId?: string,
  ) => void;
  enqueue: (trackIds: string[], source?: QueueSource, sourceId?: string) => void;
  remove: (entryId: string) => void;
  reorder: (from: number, to: number) => void;
  clear: () => void;
  setCursorByEntry: (entryId: string) => void;
  advance: (repeatMode: RepeatMode) => QueueEntry | undefined;
  previous: () => QueueEntry | undefined;
  setShuffle: (enabled: boolean) => void;
  rebuildShuffleOrder: () => void;
  setVisible: (visible: boolean) => void;
  /**
   * Auto-DJ selection. Reads `djStore.analysisByPath` for the current
   * track + candidate metadata, projects `libraryStore.tracksById`
   * into `AnalyzedTrack[]`, runs `AutoDjEngine.selectNext`, and on
   * success prepends the chosen track to the queue (so the next
   * `advance()` lands on it). Returns the chosen `AnalyzedTrack`, or
   * `null` if the engine had nothing playable.
   */
  nextFromAutoDj: (currentTrackId: string) => AnalyzedTrack | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Build a queue entry for a track id at a given enqueue timestamp. */
function makeEntry(
  trackId: string,
  source: QueueSource,
  sourceId: string | undefined,
  enqueuedAt: number,
): QueueEntry {
  // Build without setting sourceId if undefined (exactOptionalPropertyTypes).
  const entry: QueueEntry = sourceId !== undefined
    ? { id: createId('q'), trackId, source, enqueuedAt, sourceId }
    : { id: createId('q'), trackId, source, enqueuedAt };
  return entry;
}

/**
 * In-place Fisher-Yates shuffle using a provided RNG.
 * Used so tests can inject a deterministic RNG.
 */
function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const a = arr[i] as T;
    const b = arr[j] as T;
    arr[i] = b;
    arr[j] = a;
  }
  return arr;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useQueueStore = create<QueueStore>((set, get) => ({
  // --- State ---
  entries: [],
  history: [],
  cursor: -1,
  visible: false,
  shuffleEnabled: false,
  shuffleOrder: [],

  // --- Actions ---

  /**
   * Replace the queue with the given tracks. Cursor is set to the index of
   * `startTrackId` (if provided and found) else `0` when entries exist.
   * Resets history and shuffle.
   */
  seedFromTracks(trackIds, startTrackId, source = 'manual', sourceId) {
    const now = Date.now();
    const entries = trackIds.map((trackId) => makeEntry(trackId, source, sourceId, now));
    const cursor =
      startTrackId !== undefined
        ? entries.findIndex((e) => e.trackId === startTrackId)
        : -1;
    set({
      entries,
      history: [],
      cursor: cursor >= 0 ? cursor : entries.length > 0 ? 0 : -1,
      shuffleEnabled: false,
      shuffleOrder: [],
    });
  },

  /** Append tracks to the existing queue. Does not change the cursor. */
  enqueue(trackIds, source = 'manual', sourceId) {
    if (trackIds.length === 0) return;
    const now = Date.now();
    set((prev) => {
      const appended = trackIds.map((trackId) => makeEntry(trackId, source, sourceId, now));
      const entries = [...prev.entries, ...appended];

      // If cursor was unset (-1) and we just got the first batch, start at 0.
      let cursor = prev.cursor;
      let shuffleOrder = prev.shuffleOrder;
      if (cursor < 0 && entries.length > 0) {
        cursor = 0;
      }
      // Keep shuffleOrder in sync with entries (only include still-existing ids)
      if (prev.shuffleEnabled && shuffleOrder.length > 0) {
        const validIds = new Set(entries.map((e) => e.id));
        shuffleOrder = [
          ...shuffleOrder.filter((id) => validIds.has(id)),
          ...appended.map((e) => e.id),
        ];
      }
      return { entries, cursor, shuffleOrder };
    });
  },

  /** Remove an entry by id. Adjusts cursor if it pointed at or past the entry. */
  remove(entryId) {
    set((prev) => {
      const idx = prev.entries.findIndex((e) => e.id === entryId);
      if (idx < 0) return prev;
      const entries = prev.entries.filter((e) => e.id !== entryId);
      let cursor = prev.cursor;
      if (entries.length === 0) {
        cursor = -1;
      } else if (idx < prev.cursor) {
        cursor = prev.cursor - 1;
      } else if (idx === prev.cursor && cursor >= entries.length) {
        cursor = entries.length - 1;
      }
      // Drop the id from shuffleOrder if present
      const shuffleOrder = prev.shuffleOrder.filter((id) => id !== entryId);
      return { entries, cursor, shuffleOrder };
    });
  },

  /** Move an entry from index `from` to index `to`. */
  reorder(from, to) {
    set((prev) => {
      const entries = [...prev.entries];
      if (from < 0 || from >= entries.length || to < 0 || to >= entries.length) return prev;
      const moved = entries[from] as QueueEntry;
      entries.splice(from, 1);
      entries.splice(to, 0, moved);

      // Keep cursor pointing at the same logical entry.
      let cursor = -1;
      if (prev.cursor >= 0) {
        const currentEntry = prev.entries[prev.cursor];
        if (currentEntry) {
          cursor = entries.findIndex((e) => e.id === currentEntry.id);
        }
      }
      return { entries, cursor };
    });
  },

  /** Empty the queue, history, and shuffle state. Reset cursor. */
  clear() {
    set({
      entries: [],
      history: [],
      cursor: -1,
      shuffleEnabled: false,
      shuffleOrder: [],
    });
  },

  /** Set cursor to the index of the given entry id (no-op if not found). */
  setCursorByEntry(entryId) {
    set((prev) => {
      const idx = prev.entries.findIndex((e) => e.id === entryId);
      if (idx < 0) return prev;
      return { cursor: idx };
    });
  },

  /**
   * Move to the next entry according to repeat mode and (optionally) shuffle.
   * Pushes the entry that was at the cursor to history before advancing.
   * Returns the entry to play, or undefined when the queue has no next track.
   *
   * repeatMode 'off': returns next entry (cursor+1) or undefined at end
   * repeatMode 'one': returns CURRENT entry (same cursor, no advance)
   * repeatMode 'all': returns next entry, wraps to 0 at end
   */
  advance(repeatMode) {
    const state = get();
    const { entries, cursor, history, shuffleEnabled, shuffleOrder } = state;

    if (entries.length === 0) return undefined;

    // repeatMode 'one' returns the current entry unchanged
    if (repeatMode === 'one') {
      if (cursor < 0 || cursor >= entries.length) return undefined;
      return entries[cursor];
    }

    // Determine the next cursor.
    let nextCursor: number;
    if (shuffleEnabled && shuffleOrder.length > 0) {
      // Walk through shuffleOrder to find where we currently are (by entry id),
      // then move to the next id in the shuffle order. If the current entry is
      // not in the shuffle order (shouldn't happen post-rebuild), fall back to
      // the first id in the shuffle order.
      const currentEntryId = cursor >= 0 ? entries[cursor]?.id : undefined;
      const shuffleIdx = currentEntryId !== undefined
        ? shuffleOrder.indexOf(currentEntryId)
        : -1;
      let nextShuffleId: string | undefined;
      if (shuffleIdx < 0) {
        nextShuffleId = shuffleOrder[0];
      } else if (shuffleIdx + 1 < shuffleOrder.length) {
        nextShuffleId = shuffleOrder[shuffleIdx + 1];
      } else if (repeatMode === 'all') {
        nextShuffleId = shuffleOrder[0];
      } else {
        return undefined; // 'off' + at end of shuffle = stop
      }
      if (!nextShuffleId) return undefined;
      nextCursor = entries.findIndex((e) => e.id === nextShuffleId);
      if (nextCursor < 0) return undefined;
    } else {
      // Linear walk through entries
      if (cursor < 0) {
        // No current track: start from the beginning
        nextCursor = 0;
      } else if (cursor + 1 < entries.length) {
        nextCursor = cursor + 1;
      } else if (repeatMode === 'all') {
        nextCursor = 0;
      } else {
        return undefined; // 'off' + at end = stop
      }
    }

    const nextEntry = entries[nextCursor];
    if (!nextEntry) return undefined;

    // Push the current entry (if any) into history before advancing.
    const currentEntry = cursor >= 0 ? entries[cursor] : undefined;
    const newHistory = currentEntry ? [...history, currentEntry] : history;

    set({ cursor: nextCursor, history: newHistory });
    return nextEntry;
  },

  /**
   * Move to the previous entry from the history. If history is empty, returns
   * undefined (no wraparound to end of queue — spec: history is the source of
   * truth for "previous").
   */
  previous() {
    const state = get();
    const { history, entries } = state;
    if (history.length === 0) return undefined;

    const last = history[history.length - 1];
    if (!last) return undefined;

    // Make sure the previous entry is still in entries; if not, ignore it.
    const idx = entries.findIndex((e) => e.id === last.id);
    if (idx < 0) {
      // History entry no longer in queue; drop it and recurse.
      set({ history: history.slice(0, -1) });
      return get().previous();
    }

    const newHistory = history.slice(0, -1);
    set({ cursor: idx, history: newHistory });
    return entries[idx];
  },

  /**
   * Toggle shuffle. Enabling rebuilds `shuffleOrder` from `entries` without
   * mutating `entries` order (spec: "Shuffle preserves library order").
   * Disabling clears `shuffleOrder`.
   */
  setShuffle(enabled) {
    set((prev) => {
      if (enabled === prev.shuffleEnabled) return prev;
      if (enabled) {
        const shuffleOrder = prev.entries.map((e) => e.id);
        // Fisher-Yates in place; entries array is NOT mutated.
        for (let i = shuffleOrder.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const a = shuffleOrder[i] as string;
          const b = shuffleOrder[j] as string;
          shuffleOrder[i] = b;
          shuffleOrder[j] = a;
        }
        return { shuffleEnabled: true, shuffleOrder };
      }
      return { shuffleEnabled: false, shuffleOrder: [] };
    });
  },

  /** Rebuild `shuffleOrder` from current `entries`. Does not mutate `entries`. */
  rebuildShuffleOrder() {
    set((prev) => {
      const shuffleOrder = shuffle(prev.entries.map((e) => e.id), Math.random);
      return { shuffleOrder };
    });
  },

  setVisible(visible) {
    set({ visible });
  },

  /**
   * Auto-DJ next-track selection.
   *
   * Steps:
   *   1. Resolve the `current` track from `libraryStore` and look up its
   *      analysis record (if any) in `djStore.analysisByPath`. If the
   *      current track has no analysis, the engine can't score anything
   *      against it — return `null`.
   *   2. Build the candidate pool: every library track with an
   *      analysis record, projected into `AnalyzedTrack` (bpm +
   *      camelot attached).
   *   3. Run `AutoDjEngine.selectNext(current)`. Returns the chosen
   *      track or `null`.
   *   4. On a hit, prepend a new `QueueEntry` to `entries` so the
   *      next `advance()` lands on it. We *prepend* rather than
   *      *append* so the user-visible queue order remains coherent —
   *      the crossfade coordinator (PR-9) will then schedule the
   *      transition without re-shuffling the user's manual queue.
   *
   * Note on sources: the `analysisByPath` keys are track paths
   * (because that's what the Rust analysis queue emits), but the
   * `libraryStore` keys by `Track.id`. We resolve the path→id map
   * lazily inside this method via the helper below. PR-10 will
   * likely add a dedicated `path` field on `Track` so the join
   * becomes O(1).
   */
  nextFromAutoDj(currentTrackId) {
    const library = useLibraryStore.getState();
    const dj = useDjStore.getState();

    const currentTrack = library.tracksById[currentTrackId];
    if (!currentTrack) return null;

    const currentAnalysis = findAnalysisForTrack(currentTrack, dj.analysisByPath);
    if (!currentAnalysis) return null;

    const current: AnalyzedTrack = {
      ...currentTrack,
      bpm: currentAnalysis.bpm,
      camelot: currentAnalysis.camelot,
    };

    const pool: AnalyzedTrack[] = [];
    for (const id of library.trackOrder) {
      const t = library.tracksById[id];
      if (!t) continue;
      const a = findAnalysisForTrack(t, dj.analysisByPath);
      if (!a) continue;
      pool.push({ ...t, bpm: a.bpm, camelot: a.camelot });
    }

    const engine = new AutoDjEngine(pool);
    const next = engine.selectNext(current);
    if (!next) return null;

    // Prepend a manual-source entry right after the cursor (i.e. at
    // the head of the upcoming playback), so the very next
    // `advance()` returns it.
    const entry: QueueEntry = {
      id: createId('q'),
      trackId: next.id,
      source: 'manual',
      enqueuedAt: Date.now(),
    };
    set((prev) => {
      const insertAt = prev.cursor >= 0 ? prev.cursor + 1 : 0;
      const entries = [...prev.entries];
      entries.splice(insertAt, 0, entry);
      return { entries };
    });

    return next;
  },
}));

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Best-effort join from a `Track` to its analysis row.
 *
 * The Rust analysis queue keys rows by `track_path`, but the SPA
 * indexes tracks by `Track.id`. There is no `path` field on `Track`
 * yet (PR-10 will add one), so for now we approximate by:
 *   1. matching `analysisByPath` against `Track.id` (works for any
 *      caller that already uses the id as the path — common in
 *      tests and in the dev-mode synthetic extractor), and
 *   2. matching by suffix (`path.endsWith(relativePath)`) against
 *      `Track.fileRef.relativePath` (the common production shape).
 *
 * Returns the first match, or `undefined` if neither strategy hits.
 */
function findAnalysisForTrack(
  track: { id: string; fileRef: { relativePath: string } },
  analysisByPath: Record<string, { bpm: number; key: string; camelot: import('../services/analysis/camelot').CamelotCode; analyzedAt: number }>,
):
  | { bpm: number; key: string; camelot: import('../services/analysis/camelot').CamelotCode; analyzedAt: number }
  | undefined {
  // Strategy 1: direct id match.
  const direct = analysisByPath[track.id];
  if (direct) return direct;

  // Strategy 2: path-suffix match. The Rust side stores the full
  // filesystem path; the SPA stores just the basename or a relative
  // path in `fileRef.relativePath`. A suffix match works for both
  // common shapes without false positives in normal usage (two
  // distinct tracks rarely share the same basename+parent).
  const rel = track.fileRef.relativePath;
  if (!rel) return undefined;
  for (const [path, record] of Object.entries(analysisByPath)) {
    if (path.endsWith(rel)) return record;
  }
  return undefined;
}

// Expose the shuffle helper for tests that want to assert determinism.
export const __test__ = { shuffle };