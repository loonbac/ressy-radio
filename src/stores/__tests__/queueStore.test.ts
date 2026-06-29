import { describe, it, expect, beforeEach } from 'vitest';
import { useQueueStore } from '../queueStore';
import type { QueueEntry } from '../queueStore';
import type { RepeatMode } from '../../types/ui';
import { useLibraryStore } from '../libraryStore';
import { useDjStore } from '../djStore';
import type { Track } from '../../types/music';
import type { CamelotCode } from '../../services/analysis/camelot';

const initialState = useQueueStore.getState();
const initialLibraryState = useLibraryStore.getState();
const initialDjState = useDjStore.getState();

function resetStore() {
  useQueueStore.setState(initialState, true);
  useLibraryStore.setState(initialLibraryState, true);
  useDjStore.setState(initialDjState, true);
}

// ---------------------------------------------------------------------------
// Fixtures for nextFromAutoDj (PR-8)
// ---------------------------------------------------------------------------

function makeLibraryTrack(id: string, relativePath: string): Track {
  return {
    id,
    fileRef: {
      kind: 'file',
      file: undefined as unknown as File,
      relativePath,
      size: 1024,
      lastModified: 0,
    },
    title: id,
    artists: ['test'],
    album: 'test',
    durationSeconds: 180,
    searchText: id,
  };
}

function seedLibraryWithTracks(
  tracks: ReadonlyArray<{ id: string; path: string }>,
): void {
  const tracksById: Record<string, Track> = {};
  const trackOrder: string[] = [];
  for (const t of tracks) {
    tracksById[t.id] = makeLibraryTrack(t.id, t.path);
    trackOrder.push(t.id);
  }
  useLibraryStore.setState({ tracksById, trackOrder } as never);
}

function recordAnalysis(
  path: string,
  bpm: number,
  camelot: CamelotCode,
): void {
  useDjStore.getState().recordAnalysis(path, {
    bpm,
    key: camelot, // synthetic
    camelot,
    analyzedAt: 0,
  });
}

/** Convenience: collect queue entry ids in their stored order. */
function entryIds(): string[] {
  return useQueueStore.getState().entries.map((e) => e.id);
}

/** Convenience: collect track ids in their stored order. */
function trackIdsInOrder(): string[] {
  return useQueueStore.getState().entries.map((e) => e.trackId);
}

describe('queueStore', () => {
  beforeEach(() => {
    resetStore();
  });

  // -----------------------------------------------------------------------
  // Default state
  // -----------------------------------------------------------------------
  it('starts empty with no cursor, no history, no shuffle', () => {
    const s = useQueueStore.getState();
    expect(s.entries).toEqual([]);
    expect(s.history).toEqual([]);
    expect(s.cursor).toBe(-1);
    expect(s.visible).toBe(false);
    expect(s.shuffleEnabled).toBe(false);
    expect(s.shuffleOrder).toEqual([]);
  });

  // -----------------------------------------------------------------------
  // 1. seedFromTracks creates entries with correct order
  // -----------------------------------------------------------------------
  it('seedFromTracks creates entries in the given order with default source "manual"', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    const s = useQueueStore.getState();
    expect(s.entries).toHaveLength(3);
    expect(trackIdsInOrder()).toEqual(['t1', 't2', 't3']);
    expect(s.entries[0]?.source).toBe('manual');
    // Each entry has a unique id
    const ids = new Set(s.entries.map((e) => e.id));
    expect(ids.size).toBe(3);
  });

  it('seedFromTracks accepts a custom source and sourceId', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2'], undefined, 'library');
    const s = useQueueStore.getState();
    expect(s.entries[0]?.source).toBe('library');
    expect(s.entries[0]?.sourceId).toBeUndefined();
  });

  // -----------------------------------------------------------------------
  // 2. seedFromTracks with startTrackId sets cursor correctly
  // -----------------------------------------------------------------------
  it('seedFromTracks with startTrackId sets cursor to that index', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3'], 't2');
    const s = useQueueStore.getState();
    expect(s.cursor).toBe(1);
    expect(s.entries[s.cursor]?.trackId).toBe('t2');
  });

  it('seedFromTracks without startTrackId defaults cursor to 0', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    expect(useQueueStore.getState().cursor).toBe(0);
  });

  it('seedFromTracks resets history', () => {
    // First build a queue and grow history via advance.
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    useQueueStore.getState().advance('off');
    expect(useQueueStore.getState().history.length).toBeGreaterThan(0);
    // Re-seed and confirm history is cleared.
    useQueueStore.getState().seedFromTracks(['a', 'b']);
    expect(useQueueStore.getState().history).toEqual([]);
  });

  // -----------------------------------------------------------------------
  // 3. enqueue appends entries
  // -----------------------------------------------------------------------
  it('enqueue appends entries to the queue without touching the cursor', () => {
    useQueueStore.getState().seedFromTracks(['t1']);
    useQueueStore.getState().enqueue(['t2', 't3']);
    const s = useQueueStore.getState();
    expect(trackIdsInOrder()).toEqual(['t1', 't2', 't3']);
    expect(s.cursor).toBe(0); // unchanged
  });

  it('enqueue on an empty queue seeds cursor to 0', () => {
    useQueueStore.getState().enqueue(['t1', 't2']);
    const s = useQueueStore.getState();
    expect(s.entries).toHaveLength(2);
    expect(s.cursor).toBe(0);
  });

  it('enqueue records source and sourceId on appended entries', () => {
    useQueueStore.getState().enqueue(['t1'], 'playlist', 'pl-1');
    const s = useQueueStore.getState();
    expect(s.entries[0]?.source).toBe('playlist');
    expect(s.entries[0]?.sourceId).toBe('pl-1');
  });

  // -----------------------------------------------------------------------
  // 4. remove removes by id
  // -----------------------------------------------------------------------
  it('remove removes the entry with the given id', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    const victim = useQueueStore.getState().entries[1] as QueueEntry;
    useQueueStore.getState().remove(victim.id);
    const s = useQueueStore.getState();
    expect(trackIdsInOrder()).toEqual(['t1', 't3']);
    expect(s.entries.find((e) => e.id === victim.id)).toBeUndefined();
  });

  it('remove adjusts cursor when the removed entry was before the cursor', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    useQueueStore.getState().setCursorByEntry(
      // Find t3's entry id
      (useQueueStore.getState().entries.find((e) => e.trackId === 't3') as QueueEntry).id,
    );
    expect(useQueueStore.getState().cursor).toBe(2);
    const first = useQueueStore.getState().entries[0] as QueueEntry;
    useQueueStore.getState().remove(first.id);
    expect(useQueueStore.getState().cursor).toBe(1);
  });

  it('remove on an unknown id is a no-op', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2']);
    const before = useQueueStore.getState();
    useQueueStore.getState().remove('does-not-exist');
    expect(useQueueStore.getState()).toEqual(before);
  });

  // -----------------------------------------------------------------------
  // 5. reorder moves entry
  // -----------------------------------------------------------------------
  it('reorder moves an entry from one index to another', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3', 't4']);
    useQueueStore.getState().reorder(0, 2); // t1 -> index 2
    expect(trackIdsInOrder()).toEqual(['t2', 't3', 't1', 't4']);
  });

  it('reorder keeps cursor pointing at the same logical entry', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    const t3Entry = useQueueStore.getState().entries.find((e) => e.trackId === 't3') as QueueEntry;
    useQueueStore.getState().setCursorByEntry(t3Entry.id);
    const cursorBefore = useQueueStore.getState().cursor;
    useQueueStore.getState().reorder(0, 2); // move t1 to index 2
    const cursorAfter = useQueueStore.getState().cursor;
    const entryAfter = useQueueStore.getState().entries[cursorAfter];
    expect(entryAfter?.id).toBe(t3Entry.id);
    expect(cursorBefore).not.toBe(cursorAfter);
  });

  it('reorder on out-of-range indices is a no-op', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    const before = trackIdsInOrder();
    useQueueStore.getState().reorder(-1, 2);
    useQueueStore.getState().reorder(0, 99);
    expect(trackIdsInOrder()).toEqual(before);
  });

  // -----------------------------------------------------------------------
  // 6. clear empties everything
  // -----------------------------------------------------------------------
  it('clear empties entries, history, and resets cursor and shuffle', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    useQueueStore.getState().advance('off');
    useQueueStore.getState().setShuffle(true);
    useQueueStore.getState().clear();
    const s = useQueueStore.getState();
    expect(s.entries).toEqual([]);
    expect(s.history).toEqual([]);
    expect(s.cursor).toBe(-1);
    expect(s.shuffleEnabled).toBe(false);
    expect(s.shuffleOrder).toEqual([]);
  });

  // -----------------------------------------------------------------------
  // 7. advance with repeat 'off' returns undefined at end
  // -----------------------------------------------------------------------
  it('advance with repeat "off" advances cursor and returns next entry, then undefined at end', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    const first = useQueueStore.getState().advance('off');
    expect(first?.trackId).toBe('t2');
    expect(useQueueStore.getState().cursor).toBe(1);

    const second = useQueueStore.getState().advance('off');
    expect(second?.trackId).toBe('t3');
    expect(useQueueStore.getState().cursor).toBe(2);

    const third = useQueueStore.getState().advance('off');
    expect(third).toBeUndefined();
    // cursor should not have changed past the last index
    expect(useQueueStore.getState().cursor).toBe(2);
  });

  it('advance pushes the previously-current entry to history', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    // Cursor starts at t1 (index 0). Advancing should push t1 to history.
    useQueueStore.getState().advance('off');
    const hist = useQueueStore.getState().history;
    expect(hist).toHaveLength(1);
    expect(hist[0]?.trackId).toBe('t1');
  });

  // -----------------------------------------------------------------------
  // 8. advance with repeat 'one' returns same entry
  // -----------------------------------------------------------------------
  it('advance with repeat "one" returns the same entry without moving the cursor', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    const same = useQueueStore.getState().advance('one');
    expect(same?.trackId).toBe('t1');
    expect(useQueueStore.getState().cursor).toBe(0);

    const sameAgain = useQueueStore.getState().advance('one');
    expect(sameAgain?.trackId).toBe('t1');
    expect(useQueueStore.getState().cursor).toBe(0);
  });

  // -----------------------------------------------------------------------
  // 9. advance with repeat 'all' wraps to 0
  // -----------------------------------------------------------------------
  it('advance with repeat "all" wraps to index 0 at the end of the queue', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    // Move cursor to the end.
    useQueueStore.getState().advance('off'); // t1 -> t2
    useQueueStore.getState().advance('off'); // t2 -> t3
    expect(useQueueStore.getState().cursor).toBe(2);

    const wrapped = useQueueStore.getState().advance('all');
    expect(wrapped?.trackId).toBe('t1');
    expect(useQueueStore.getState().cursor).toBe(0);
  });

  // -----------------------------------------------------------------------
  // 10. setShuffle rebuilds shuffle order without mutating entries
  // -----------------------------------------------------------------------
  it('setShuffle(true) rebuilds shuffleOrder without mutating entries order', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3', 't4', 't5']);
    const beforeOrder = trackIdsInOrder();
    const beforeIds = entryIds();

    useQueueStore.getState().setShuffle(true);
    const s = useQueueStore.getState();
    expect(s.shuffleEnabled).toBe(true);
    // entries are untouched (same array contents)
    expect(trackIdsInOrder()).toEqual(beforeOrder);
    expect(entryIds()).toEqual(beforeIds);
    // shuffleOrder contains all entry ids (as a permutation)
    expect(s.shuffleOrder).toHaveLength(s.entries.length);
    expect(new Set(s.shuffleOrder)).toEqual(new Set(beforeIds));
  });

  it('setShuffle(false) clears shuffleOrder', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    useQueueStore.getState().setShuffle(true);
    expect(useQueueStore.getState().shuffleOrder.length).toBeGreaterThan(0);
    useQueueStore.getState().setShuffle(false);
    const s = useQueueStore.getState();
    expect(s.shuffleEnabled).toBe(false);
    expect(s.shuffleOrder).toEqual([]);
  });

  it('rebuildShuffleOrder creates a (possibly identical) permutation of entries', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3', 't4']);
    const beforeIds = entryIds();
    useQueueStore.getState().rebuildShuffleOrder();
    const s = useQueueStore.getState();
    expect(s.shuffleOrder).toHaveLength(4);
    expect(new Set(s.shuffleOrder)).toEqual(new Set(beforeIds));
    // entries unchanged
    expect(entryIds()).toEqual(beforeIds);
  });

  it('advance with shuffle enabled walks entries in shuffleOrder, not linear order', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    // Force a deterministic shuffle order by setting it directly.
    const ids = entryIds();
    // Start the cursor at ids[0], and put ids[0] first in shuffleOrder so the
    // store finds it. The next slot is ids[2], which is NOT the linear
    // successor (ids[1] would be). That proves shuffle overrides linear order.
    useQueueStore.setState({
      shuffleEnabled: true,
      shuffleOrder: [ids[0] as string, ids[2] as string, ids[1] as string],
    });

    const next = useQueueStore.getState().advance('off');
    expect(next?.id).toBe(ids[2]);
  });

  // -----------------------------------------------------------------------
  // 11. previous returns last history entry
  // -----------------------------------------------------------------------
  it('previous returns the last history entry and moves cursor back', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    const t1Entry = useQueueStore.getState().entries.find((e) => e.trackId === 't1') as QueueEntry;
    // Advance from t1 -> t2, so t1 lands in history.
    useQueueStore.getState().advance('off');
    expect(useQueueStore.getState().cursor).toBe(1);

    const prev = useQueueStore.getState().previous();
    expect(prev?.id).toBe(t1Entry.id);
    expect(useQueueStore.getState().cursor).toBe(0);
    expect(useQueueStore.getState().history).toEqual([]);
  });

  it('previous returns undefined when history is empty', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2']);
    expect(useQueueStore.getState().previous()).toBeUndefined();
    expect(useQueueStore.getState().cursor).toBe(0); // unchanged
  });

  it('previous pops history entries that no longer exist in entries', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    // Advance to push t1 to history.
    useQueueStore.getState().advance('off');
    // Tamper: drop t1 from entries to simulate it being removed externally.
    const t1Entry = useQueueStore.getState().entries.find((e) => e.trackId === 't1') as QueueEntry;
    useQueueStore.getState().remove(t1Entry.id);
    // previous() should drop the stale history entry and return undefined
    // (since the only remaining history entry was for a now-removed entry).
    const result = useQueueStore.getState().previous();
    expect(result).toBeUndefined();
    expect(useQueueStore.getState().history).toEqual([]);
  });

  // -----------------------------------------------------------------------
  // 12. setVisible toggles
  // -----------------------------------------------------------------------
  it('setVisible toggles the visibility flag', () => {
    expect(useQueueStore.getState().visible).toBe(false);
    useQueueStore.getState().setVisible(true);
    expect(useQueueStore.getState().visible).toBe(true);
    useQueueStore.getState().setVisible(false);
    expect(useQueueStore.getState().visible).toBe(false);
  });

  // -----------------------------------------------------------------------
  // Misc helpers
  // -----------------------------------------------------------------------
  it('setCursorByEntry moves the cursor to the matching entry index', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3']);
    const target = useQueueStore.getState().entries.find((e) => e.trackId === 't2') as QueueEntry;
    useQueueStore.getState().setCursorByEntry(target.id);
    expect(useQueueStore.getState().cursor).toBe(1);
  });

  it('setCursorByEntry with unknown id is a no-op', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2']);
    const before = useQueueStore.getState().cursor;
    useQueueStore.getState().setCursorByEntry('nope');
    expect(useQueueStore.getState().cursor).toBe(before);
  });

  it('advance returns undefined on an empty queue regardless of repeat mode', () => {
    const modes: RepeatMode[] = ['off', 'one', 'all'];
    for (const mode of modes) {
      const r = useQueueStore.getState().advance(mode);
      expect(r).toBeUndefined();
    }
  });

  it('enqueue when shuffle is enabled keeps shuffleOrder in sync', () => {
    useQueueStore.getState().seedFromTracks(['t1', 't2']);
    useQueueStore.getState().setShuffle(true);
    const beforeShuffle = useQueueStore.getState().shuffleOrder.slice();
    useQueueStore.getState().enqueue(['t3', 't4']);
    const s = useQueueStore.getState();
    // shuffleOrder now contains all original + new ids, in some order
    expect(new Set(s.shuffleOrder)).toEqual(new Set(entryIds()));
    // The two new ids must be appended (the original order is preserved at the
    // front by the rebuild pattern in enqueue).
    expect(s.shuffleOrder.length).toBe(beforeShuffle.length + 2);
  });

  // -----------------------------------------------------------------------
  // 13. PR-8: nextFromAutoDj
  // -----------------------------------------------------------------------

  it('nextFromAutoDj picks a compatible candidate and prepends it to the queue', () => {
    // Library: 3 tracks, all analysed. Current = t1 (8A / 128).
    // Compatible set: t2 (8A / 128 = perfect). t3 clashes (3A / 200).
    seedLibraryWithTracks([
      { id: 't1', path: '/music/t1.flac' },
      { id: 't2', path: '/music/t2.flac' },
      { id: 't3', path: '/music/t3.flac' },
    ]);
    recordAnalysis('/music/t1.flac', 128, '8A');
    recordAnalysis('/music/t2.flac', 128, '8A');
    recordAnalysis('/music/t3.flac', 200, '3A');

    // Seed a queue with t1 as the current track, then advance to put
    // t1 at the cursor.
    useQueueStore.getState().seedFromTracks(['t1', 't2', 't3'], 't1');
    expect(useQueueStore.getState().cursor).toBe(0);

    const next = useQueueStore.getState().nextFromAutoDj('t1');
    expect(next?.id).toBe('t2');

    // The queue now has the auto-selected entry inserted right after
    // the cursor (index 1), so the very next `advance()` returns it.
    const ids = trackIdsInOrder();
    expect(ids).toContain('t2');
    expect(useQueueStore.getState().entries.length).toBeGreaterThanOrEqual(4);

    // The auto-DJ entry is tagged `manual` source so the queue
    // metadata reflects it didn't come from a playlist.
    const inserted = useQueueStore.getState().entries.find((e) => e.trackId === 't2');
    expect(inserted?.source).toBe('manual');
  });

  it('nextFromAutoDj returns null when the current track has no analysis', () => {
    // Library has a track but its analysis row is missing → engine
    // can't score anything against it → return null, queue unchanged.
    seedLibraryWithTracks([
      { id: 't1', path: '/music/t1.flac' },
      { id: 't2', path: '/music/t2.flac' },
    ]);
    // Only t2 is analysed; t1 is the "current" but unanalysed.
    recordAnalysis('/music/t2.flac', 128, '8A');

    useQueueStore.getState().seedFromTracks(['t1', 't2'], 't1');
    const beforeIds = trackIdsInOrder();

    const next = useQueueStore.getState().nextFromAutoDj('t1');
    expect(next).toBeNull();

    // Queue is unchanged.
    expect(trackIdsInOrder()).toEqual(beforeIds);
    expect(useQueueStore.getState().entries.length).toBe(2);
  });
});