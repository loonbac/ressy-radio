import { describe, it, expect, beforeEach } from 'vitest';
import { useQueueStore } from '../../../stores/queueStore';
import type { QueueEntry } from '../../../stores/queueStore';
import { useLibraryStore } from '../../../stores/libraryStore';
import type { Track } from '../../../types/music';
import {
  selectQueueViewModels,
  selectHistoryViewModels,
  selectCurrentEntry,
} from '../queueSelectors';

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function makeTrack(
  overrides: Partial<Track> & { id: string; title: string },
): Track {
  return {
    fileRef: { kind: 'file', file: new File([], ''), relativePath: '', size: 0, lastModified: 0 },
    artists: ['Test Artist'],
    album: 'Test Album',
    durationSeconds: 180,
    searchText: '',
    ...overrides,
  };
}

const initialQueueState = useQueueStore.getState();
const initialLibraryState = useLibraryStore.getState();

function resetStores() {
  useQueueStore.setState(initialQueueState, true);
  useLibraryStore.setState(initialLibraryState, true);
}

/**
 * Seed the library store's `tracksById` only — the queue selectors only
 * need the lookup index, not the artist/album summaries.
 */
function seedTracks(tracks: Track[]): void {
  const tracksById: Record<string, Track> = {};
  for (const track of tracks) tracksById[track.id] = track;
  useLibraryStore.setState({ tracksById });
}

/**
 * Push a synthetic entry onto the queue's `entries` array. Used to build
 * deterministic fixtures without relying on `seedFromTracks`'s id generation.
 */
function pushEntry(
  overrides: Partial<QueueEntry> & { trackId: string },
): QueueEntry {
  const entry: QueueEntry = {
    id: overrides.id ?? `qe-${Math.random().toString(36).slice(2)}`,
    trackId: overrides.trackId,
    source: overrides.source ?? 'library',
    enqueuedAt: overrides.enqueuedAt ?? Date.now(),
  };
  if (overrides.sourceId !== undefined) entry.sourceId = overrides.sourceId;
  return entry;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('queueSelectors', () => {
  beforeEach(() => {
    resetStores();
  });

  // -----------------------------------------------------------------------
  // selectQueueViewModels
  // -----------------------------------------------------------------------

  describe('selectQueueViewModels', () => {
    it('returns view models for every entry in queue order', () => {
      const t1 = makeTrack({ id: 't1', title: 'First' });
      const t2 = makeTrack({ id: 't2', title: 'Second' });
      const t3 = makeTrack({ id: 't3', title: 'Third' });
      seedTracks([t1, t2, t3]);

      useQueueStore.setState({
        entries: [
          pushEntry({ id: 'e1', trackId: 't1' }),
          pushEntry({ id: 'e2', trackId: 't2' }),
          pushEntry({ id: 'e3', trackId: 't3' }),
        ],
      });

      const result = selectQueueViewModels();
      expect(result).toHaveLength(3);
      expect(result[0]!.id).toBe('e1');
      expect(result[0]!.trackId).toBe('t1');
      expect(result[0]!.track.title).toBe('First');
      expect(result[0]!.source).toBe('library');
      expect(result[1]!.track.title).toBe('Second');
      expect(result[2]!.track.title).toBe('Third');
    });

    it('propagates sourceId when set on the underlying entry', () => {
      const t1 = makeTrack({ id: 't1', title: 'From Playlist' });
      seedTracks([t1]);

      useQueueStore.setState({
        entries: [
          pushEntry({
            id: 'e1',
            trackId: 't1',
            source: 'playlist',
            sourceId: 'pl-42',
          }),
        ],
      });

      const result = selectQueueViewModels();
      expect(result[0]!.source).toBe('playlist');
      expect(result[0]!.sourceId).toBe('pl-42');
    });

    it('omits sourceId when the underlying entry does not set one', () => {
      const t1 = makeTrack({ id: 't1', title: 'From Library' });
      seedTracks([t1]);

      useQueueStore.setState({
        entries: [pushEntry({ id: 'e1', trackId: 't1', source: 'library' })],
      });

      const result = selectQueueViewModels();
      expect(result[0]!.source).toBe('library');
      expect(result[0]!.sourceId).toBeUndefined();
    });

    it('drops entries whose track id is not in the library', () => {
      const t1 = makeTrack({ id: 't1', title: 'Present' });
      seedTracks([t1]);

      useQueueStore.setState({
        entries: [
          pushEntry({ id: 'e1', trackId: 't1' }),
          pushEntry({ id: 'e2', trackId: 't-orphan' }),
          pushEntry({ id: 'e3', trackId: 't1' }),
        ],
      });

      const result = selectQueueViewModels();
      expect(result).toHaveLength(2);
      expect(result.map((vm) => vm.id)).toEqual(['e1', 'e3']);
    });

    it('returns an empty array for an empty queue', () => {
      seedTracks([makeTrack({ id: 't1', title: 'Lonely' })]);
      expect(useQueueStore.getState().entries).toEqual([]);
      expect(selectQueueViewModels()).toEqual([]);
    });

    it('returns a stable array reference when entries and tracks are unchanged', () => {
      const t1 = makeTrack({ id: 't1', title: 'A' });
      seedTracks([t1]);
      useQueueStore.setState({ entries: [pushEntry({ id: 'e1', trackId: 't1' })] });

      const a = selectQueueViewModels();
      const b = selectQueueViewModels();
      expect(a).toBe(b);
    });

    it('returns a new array when the entries array changes', () => {
      const t1 = makeTrack({ id: 't1', title: 'A' });
      const t2 = makeTrack({ id: 't2', title: 'B' });
      seedTracks([t1, t2]);
      useQueueStore.setState({ entries: [pushEntry({ id: 'e1', trackId: 't1' })] });

      const before = selectQueueViewModels();
      useQueueStore.setState({
        entries: [...useQueueStore.getState().entries, pushEntry({ id: 'e2', trackId: 't2' })],
      });
      const after = selectQueueViewModels();
      expect(after).not.toBe(before);
      expect(after).toHaveLength(2);
    });
  });

  // -----------------------------------------------------------------------
  // selectHistoryViewModels
  // -----------------------------------------------------------------------

  describe('selectHistoryViewModels', () => {
    it('returns view models for every entry in chronological order', () => {
      const t1 = makeTrack({ id: 't1', title: 'Earlier' });
      const t2 = makeTrack({ id: 't2', title: 'Later' });
      seedTracks([t1, t2]);

      useQueueStore.setState({
        history: [
          pushEntry({ id: 'h1', trackId: 't1', enqueuedAt: 100 }),
          pushEntry({ id: 'h2', trackId: 't2', enqueuedAt: 200 }),
        ],
      });

      const result = selectHistoryViewModels();
      expect(result).toHaveLength(2);
      expect(result[0]!.id).toBe('h1');
      expect(result[0]!.track.title).toBe('Earlier');
      expect(result[1]!.track.title).toBe('Later');
    });

    it('returns an empty array for empty history', () => {
      expect(useQueueStore.getState().history).toEqual([]);
      expect(selectHistoryViewModels()).toEqual([]);
    });

    it('drops entries whose track id is not in the library', () => {
      const t1 = makeTrack({ id: 't1', title: 'Present' });
      seedTracks([t1]);

      useQueueStore.setState({
        history: [
          pushEntry({ id: 'h1', trackId: 't-orphan' }),
          pushEntry({ id: 'h2', trackId: 't1' }),
        ],
      });

      const result = selectHistoryViewModels();
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('h2');
    });

    it('returns a stable array reference when history and tracks are unchanged', () => {
      const t1 = makeTrack({ id: 't1', title: 'A' });
      seedTracks([t1]);
      useQueueStore.setState({
        history: [pushEntry({ id: 'h1', trackId: 't1', enqueuedAt: 1 })],
      });

      const a = selectHistoryViewModels();
      const b = selectHistoryViewModels();
      expect(a).toBe(b);
    });
  });

  // -----------------------------------------------------------------------
  // selectCurrentEntry
  // -----------------------------------------------------------------------

  describe('selectCurrentEntry', () => {
    it('returns the entry under the cursor', () => {
      useQueueStore.setState({
        entries: [
          pushEntry({ id: 'e1', trackId: 't1' }),
          pushEntry({ id: 'e2', trackId: 't2' }),
          pushEntry({ id: 'e3', trackId: 't3' }),
        ],
        cursor: 1,
      });

      const current = selectCurrentEntry();
      expect(current).toBeDefined();
      expect(current!.id).toBe('e2');
      expect(current!.trackId).toBe('t2');
    });

    it('returns undefined when the queue is empty', () => {
      useQueueStore.setState({ entries: [], cursor: -1 });
      expect(selectCurrentEntry()).toBeUndefined();
    });

    it('returns undefined when the cursor is -1', () => {
      useQueueStore.setState({
        entries: [pushEntry({ id: 'e1', trackId: 't1' })],
        cursor: -1,
      });
      expect(selectCurrentEntry()).toBeUndefined();
    });

    it('returns undefined when the cursor is out of range', () => {
      useQueueStore.setState({
        entries: [pushEntry({ id: 'e1', trackId: 't1' })],
        cursor: 5,
      });
      expect(selectCurrentEntry()).toBeUndefined();
    });
  });
});