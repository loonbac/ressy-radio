import { describe, it, expect, beforeEach } from 'vitest';
import { useLibraryStore } from '../../../stores/libraryStore';
import type { Track } from '../../../types/music';
import { selectPlaylistDetail } from '../playlistSelectors';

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

const initialState = useLibraryStore.getState();

function resetStore() {
  useLibraryStore.setState(initialState, true);
}

function seedLibrary(tracks: Track[], playlists: Array<{
  id: string;
  name: string;
  trackIds: string[];
  createdAt?: number;
  updatedAt?: number;
}>): void {
  const tracksById: Record<string, Track> = {};
  for (const track of tracks) tracksById[track.id] = track;

  const playlistsById: Record<string, {
    id: string;
    name: string;
    trackIds: string[];
    createdAt: number;
    updatedAt: number;
  }> = {};
  const playlistOrder: string[] = [];
  for (const playlist of playlists) {
    playlistsById[playlist.id] = {
      id: playlist.id,
      name: playlist.name,
      trackIds: playlist.trackIds,
      createdAt: playlist.createdAt ?? 1000,
      updatedAt: playlist.updatedAt ?? 2000,
    };
    playlistOrder.push(playlist.id);
  }

  useLibraryStore.setState({ tracksById, playlistsById, playlistOrder });
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('playlistSelectors', () => {
  beforeEach(() => {
    resetStore();
  });

  // -----------------------------------------------------------------------
  // selectPlaylistDetail
  // -----------------------------------------------------------------------

  describe('selectPlaylistDetail', () => {
    it('returns the playlist joined with its tracks in playlist order', () => {
      const t1 = makeTrack({ id: 't1', title: 'First', searchText: 'first' });
      const t2 = makeTrack({ id: 't2', title: 'Second', searchText: 'second' });
      const t3 = makeTrack({ id: 't3', title: 'Third', searchText: 'third' });

      seedLibrary([t1, t2, t3], [
        { id: 'pl-1', name: 'Ordered', trackIds: ['t3', 't1', 't2'] },
      ]);

      const detail = selectPlaylistDetail('pl-1');
      expect(detail).toBeDefined();
      expect(detail!.id).toBe('pl-1');
      expect(detail!.name).toBe('Ordered');
      expect(detail!.createdAt).toBe(1000);
      expect(detail!.updatedAt).toBe(2000);
      // Tracks must come back in the playlist's own order, not the library order.
      expect(detail!.tracks.map((t) => t.id)).toEqual(['t3', 't1', 't2']);
    });

    it('returns undefined when the playlist id does not exist', () => {
      const detail = selectPlaylistDetail('pl-unknown');
      expect(detail).toBeUndefined();
    });

    it('returns a PlaylistDetail with an empty tracks array for an empty playlist', () => {
      seedLibrary([], [
        { id: 'pl-empty', name: 'Empty', trackIds: [] },
      ]);

      const detail = selectPlaylistDetail('pl-empty');
      expect(detail).toBeDefined();
      expect(detail!.id).toBe('pl-empty');
      expect(detail!.name).toBe('Empty');
      expect(detail!.tracks).toEqual([]);
    });

    it('drops track ids that are no longer in the library but preserves order', () => {
      const t1 = makeTrack({ id: 't1', title: 'First', searchText: 'first' });
      const t3 = makeTrack({ id: 't3', title: 'Third', searchText: 'third' });

      // Playlist references t1, t2 (missing), t3 in that order
      seedLibrary([t1, t3], [
        { id: 'pl-1', name: 'Mixed', trackIds: ['t1', 't2', 't3'] },
      ]);

      const detail = selectPlaylistDetail('pl-1');
      expect(detail).toBeDefined();
      expect(detail!.tracks.map((t) => t.id)).toEqual(['t1', 't3']);
    });

    it('returns a stable reference when the playlist and tracksById are unchanged', () => {
      const t1 = makeTrack({ id: 't1', title: 'First', searchText: 'first' });
      seedLibrary([t1], [{ id: 'pl-1', name: 'Solo', trackIds: ['t1'] }]);

      const a = selectPlaylistDetail('pl-1');
      const b = selectPlaylistDetail('pl-1');
      expect(a).toBe(b);
    });

    it('returns a new reference when the playlist is mutated', () => {
      const t1 = makeTrack({ id: 't1', title: 'First', searchText: 'first' });
      const t2 = makeTrack({ id: 't2', title: 'Second', searchText: 'second' });
      seedLibrary([t1, t2], [{ id: 'pl-1', name: 'Before', trackIds: ['t1'] }]);

      const before = selectPlaylistDetail('pl-1');
      expect(before!.name).toBe('Before');

      useLibraryStore.getState().renamePlaylist('pl-1', 'After');
      const after = selectPlaylistDetail('pl-1');
      expect(after).not.toBe(before);
      expect(after!.name).toBe('After');
    });

    it('exposes track fields required by TrackViewModel on each resolved track', () => {
      const t1 = makeTrack({
        id: 't1',
        title: 'Track One',
        artists: ['Artist X'],
        album: 'Album Y',
        durationSeconds: 240,
        searchText: 'track one artist x album y',
      });
      seedLibrary([t1], [{ id: 'pl-1', name: 'P', trackIds: ['t1'] }]);

      const detail = selectPlaylistDetail('pl-1');
      expect(detail).toBeDefined();
      const track = detail!.tracks[0]!;
      expect(track.id).toBe('t1');
      expect(track.title).toBe('Track One');
      expect(track.artists).toEqual(['Artist X']);
      expect(track.album).toBe('Album Y');
      expect(track.durationSeconds).toBe(240);
      expect(track.fileRef.kind).toBe('file');
    });
  });
});