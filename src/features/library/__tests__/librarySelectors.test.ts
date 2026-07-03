import { describe, it, expect, beforeEach } from 'vitest';
import { useLibraryStore } from '../../../stores/libraryStore';
import type { Track } from '../../../types/music';
import {
  selectFilteredTracks,
  selectTrackViewModels,
  selectArtistSummaries,
  selectAlbumSummaries,
  selectPlaylistSummaries,
  selectScanProgress,
} from '../librarySelectors';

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

/**
 * Reset library store between tests to keep assertions independent. The
 * `replace` flag forces Zustand to overwrite all slices including source.
 */
function resetStore() {
  useLibraryStore.setState(initialState, true);
}

/**
 * Seed the library store with a known set of tracks + a populated
 * `tracksById` / `trackOrder`. This bypasses `upsertTrackBatch` because the
 * selector tests do not care about derived indexes — those are exercised in
 * the libraryStore tests. searchText is set explicitly so the search filter
 * can match against it.
 */
function seedTracks(tracks: Track[]): void {
  const tracksById: Record<string, Track> = {};
  const trackOrder: string[] = [];
  for (const track of tracks) {
    tracksById[track.id] = track;
    trackOrder.push(track.id);
  }
  useLibraryStore.setState({ tracksById, trackOrder });
}

/**
 * Seed the artists index. Used for `selectArtistSummaries` tests.
 */
function seedArtists(
  artists: Array<{ id: string; name: string; albumIds: string[]; trackIds: string[] }>,
  tracksById: Record<string, Track>,
): void {
  const artistsById: Record<string, typeof artists[number]> = {};
  const artistOrder: string[] = [];
  for (const artist of artists) {
    artistsById[artist.id] = artist;
    artistOrder.push(artist.id);
  }
  useLibraryStore.setState({ artistsById, artistOrder, tracksById });
}

/**
 * Seed the albums index. Used for `selectAlbumSummaries` tests.
 */
function seedAlbums(
  albums: Array<{
    id: string;
    title: string;
    artist: string;
    trackIds: string[];
    artwork?: Track['artwork'];
    year?: number;
  }>,
  tracksById: Record<string, Track>,
): void {
  const albumsById: Record<string, import('../../../types/music').Album> = {};
  const albumOrder: string[] = [];
  for (const album of albums) {
    const stored: import('../../../types/music').Album = {
      id: album.id,
      title: album.title,
      artist: album.artist,
      trackIds: album.trackIds,
    };
    if (album.artwork !== undefined) stored.artwork = album.artwork;
    if (album.year !== undefined) stored.year = album.year;
    albumsById[album.id] = stored;
    albumOrder.push(album.id);
  }
  useLibraryStore.setState({ albumsById, albumOrder, tracksById });
}

/**
 * Seed the playlists index. Used for `selectPlaylistSummaries` tests.
 */
function seedPlaylists(
  playlists: Array<{
    id: string;
    name: string;
    trackIds: string[];
    createdAt: number;
    updatedAt: number;
  }>,
): void {
  const playlistsById: Record<string, (typeof playlists)[number]> = {};
  const playlistOrder: string[] = [];
  for (const playlist of playlists) {
    playlistsById[playlist.id] = playlist;
    playlistOrder.push(playlist.id);
  }
  useLibraryStore.setState({ playlistsById, playlistOrder });
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe('librarySelectors', () => {
  beforeEach(() => {
    resetStore();
  });

  // -----------------------------------------------------------------------
  // selectFilteredTracks
  // -----------------------------------------------------------------------

  describe('selectFilteredTracks', () => {
    it('returns all tracks when no query or filters are active', () => {
      const t1 = makeTrack({ id: 't1', title: 'Song One', searchText: 'song one test artist test album' });
      const t2 = makeTrack({ id: 't2', title: 'Song Two', searchText: 'song two test artist test album' });
      const t3 = makeTrack({ id: 't3', title: 'Song Three', searchText: 'song three test artist test album' });
      seedTracks([t1, t2, t3]);

      const result = selectFilteredTracks();
      expect(result).toHaveLength(3);
      expect(result.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
    });

    it('filters by search query against the pre-built searchText', () => {
      const t1 = makeTrack({ id: 't1', title: 'Midnight Run', searchText: 'midnight run alpha beta' });
      const t2 = makeTrack({ id: 't2', title: 'Sunshine', searchText: 'sunshine gamma delta' });
      const t3 = makeTrack({ id: 't3', title: 'Midnight Train', searchText: 'midnight train epsilon zeta' });
      seedTracks([t1, t2, t3]);

      // Case-insensitive match
      useLibraryStore.getState().setSearchQuery('midnight');
      const result = selectFilteredTracks();
      expect(result.map((t) => t.id)).toEqual(['t1', 't3']);
    });

    it('filters by genre (any-matching against track.genre)', () => {
      const t1 = makeTrack({
        id: 't1',
        title: 'Ambient One',
        searchText: 'ambient one',
        genre: ['Ambient', 'Electronic'],
      });
      const t2 = makeTrack({
        id: 't2',
        title: 'Rock One',
        searchText: 'rock one',
        genre: ['Rock'],
      });
      const t3 = makeTrack({
        id: 't3',
        title: 'Ambient Two',
        searchText: 'ambient two',
        genre: ['Ambient'],
      });
      seedTracks([t1, t2, t3]);

      useLibraryStore.getState().setFilters({ genre: 'Ambient' });
      const result = selectFilteredTracks();
      expect(result.map((t) => t.id)).toEqual(['t1', 't3']);
    });

    it('filters by artist (any-matching against track.artists)', () => {
      const t1 = makeTrack({
        id: 't1',
        title: 'Collab',
        searchText: 'collab',
        artists: ['Artist A', 'Artist B'],
      });
      const t2 = makeTrack({ id: 't2', title: 'Solo', searchText: 'solo', artists: ['Artist C'] });
      const t3 = makeTrack({ id: 't3', title: 'B-Track', searchText: 'b-track', artists: ['Artist B'] });
      seedTracks([t1, t2, t3]);

      useLibraryStore.getState().setFilters({ artist: 'Artist B' });
      const result = selectFilteredTracks();
      expect(result.map((t) => t.id)).toEqual(['t1', 't3']);
    });

    it('filters by album (exact match against track.album)', () => {
      const t1 = makeTrack({ id: 't1', title: 'A1', searchText: 'a1', album: 'Alpha' });
      const t2 = makeTrack({ id: 't2', title: 'B1', searchText: 'b1', album: 'Beta' });
      const t3 = makeTrack({ id: 't3', title: 'A2', searchText: 'a2', album: 'Alpha' });
      seedTracks([t1, t2, t3]);

      useLibraryStore.getState().setFilters({ album: 'Alpha' });
      const result = selectFilteredTracks();
      expect(result.map((t) => t.id)).toEqual(['t1', 't3']);
    });

    it('combines search query and filters', () => {
      const t1 = makeTrack({
        id: 't1',
        title: 'Ambient One',
        searchText: 'ambient one',
        genre: ['Ambient'],
        artists: ['Artist A'],
        album: 'Alpha',
      });
      const t2 = makeTrack({
        id: 't2',
        title: 'Ambient Two',
        searchText: 'ambient two',
        genre: ['Ambient'],
        artists: ['Artist A'],
        album: 'Beta',
      });
      const t3 = makeTrack({
        id: 't3',
        title: 'Rock One',
        searchText: 'rock one',
        genre: ['Rock'],
        artists: ['Artist A'],
        album: 'Alpha',
      });
      seedTracks([t1, t2, t3]);

      useLibraryStore.getState().setSearchQuery('ambient');
      useLibraryStore.getState().setFilters({ album: 'Alpha' });
      const result = selectFilteredTracks();
      expect(result.map((t) => t.id)).toEqual(['t1']);
    });

    it('returns a stable array reference when inputs are unchanged', () => {
      const t1 = makeTrack({ id: 't1', title: 'Song', searchText: 'song' });
      seedTracks([t1]);

      const a = selectFilteredTracks();
      const b = selectFilteredTracks();
      expect(a).toBe(b);
    });

    it('returns a new array when trackOrder changes', () => {
      const t1 = makeTrack({ id: 't1', title: 'Song One', searchText: 'song one' });
      const t2 = makeTrack({ id: 't2', title: 'Song Two', searchText: 'song two' });
      seedTracks([t1, t2]);

      const before = selectFilteredTracks();
      useLibraryStore.setState((prev) => ({
        trackOrder: [...prev.trackOrder].reverse(),
      }));
      const after = selectFilteredTracks();
      expect(after).not.toBe(before);
      expect(after.map((t) => t.id)).toEqual(['t2', 't1']);
    });

    it('returns an empty array when no tracks match', () => {
      const t1 = makeTrack({ id: 't1', title: 'Song One', searchText: 'song one' });
      seedTracks([t1]);

      useLibraryStore.getState().setSearchQuery('zzznomatch');
      expect(selectFilteredTracks()).toEqual([]);
    });
  });

  // -----------------------------------------------------------------------
  // selectTrackViewModels
  // -----------------------------------------------------------------------

  describe('selectTrackViewModels', () => {
    it('returns the same data as selectFilteredTracks (typed as TrackViewModel[])', () => {
      const t1 = makeTrack({ id: 't1', title: 'Song One', searchText: 'song one' });
      seedTracks([t1]);

      const tracks = selectFilteredTracks();
      const viewModels = selectTrackViewModels();
      expect(viewModels).toBe(tracks);
      // TrackViewModel requires id, title, artists, album, durationSeconds, fileRef
      const first = viewModels[0];
      expect(first).toBeDefined();
      expect(first!.id).toBe('t1');
      expect(first!.title).toBe('Song One');
      expect(first!.durationSeconds).toBe(180);
      expect(first!.fileRef.kind).toBe('file');
    });
  });

  // -----------------------------------------------------------------------
  // selectArtistSummaries
  // -----------------------------------------------------------------------

  describe('selectArtistSummaries', () => {
    it('returns summaries with correct shape and counts', () => {
      const t1 = makeTrack({ id: 't1', title: 'A-Song', searchText: 'a-song', artists: ['Artist A'] });
      const t2 = makeTrack({ id: 't2', title: 'A-Song2', searchText: 'a-song2', artists: ['Artist A'] });
      const t3 = makeTrack({ id: 't3', title: 'B-Song', searchText: 'b-song', artists: ['Artist B'] });
      const tracksById: Record<string, Track> = {
        t1,
        t2,
        t3,
      };

      seedArtists(
        [
          { id: 'artist-a', name: 'Artist A', albumIds: ['album-1'], trackIds: ['t1', 't2'] },
          { id: 'artist-b', name: 'Artist B', albumIds: ['album-2'], trackIds: ['t3'] },
        ],
        tracksById,
      );

      const result = selectArtistSummaries();
      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        id: 'artist-a',
        name: 'Artist A',
        albumCount: 1,
        trackCount: 2,
      });
      expect(result[1]).toMatchObject({
        id: 'artist-b',
        name: 'Artist B',
        albumCount: 1,
        trackCount: 1,
      });
    });

    it('uses first track artwork as the artist artwork fallback', () => {
      const t1 = makeTrack({
        id: 't1',
        title: 'A-Song',
        searchText: 'a-song',
        artists: ['Artist A'],
        artwork: {
          objectUrl: 'blob:mock/artist-fallback',
          width: 100,
          height: 100,
          source: 'embedded',
        },
      });
      const tracksById: Record<string, Track> = { t1 };
      seedArtists(
        [{ id: 'artist-a', name: 'Artist A', albumIds: [], trackIds: ['t1'] }],
        tracksById,
      );

      const result = selectArtistSummaries();
      expect(result[0]!.artwork?.objectUrl).toBe('blob:mock/artist-fallback');
    });

    it('omits artwork when neither the first track nor artist has any', () => {
      const t1 = makeTrack({ id: 't1', title: 'A-Song', searchText: 'a-song', artists: ['Artist A'] });
      const tracksById: Record<string, Track> = { t1 };
      seedArtists(
        [{ id: 'artist-a', name: 'Artist A', albumIds: [], trackIds: ['t1'] }],
        tracksById,
      );

      const result = selectArtistSummaries();
      expect(result[0]!.artwork).toBeUndefined();
    });

    it('skips unknown artist ids (referential integrity)', () => {
      const t1 = makeTrack({ id: 't1', title: 'A-Song', searchText: 'a-song', artists: ['Artist A'] });
      const tracksById: Record<string, Track> = { t1 };
      seedArtists(
        [
          { id: 'artist-a', name: 'Artist A', albumIds: [], trackIds: ['t1'] },
          { id: 'artist-missing', name: 'Missing', albumIds: [], trackIds: [] },
        ],
        tracksById,
      );

      const result = selectArtistSummaries();
      expect(result).toHaveLength(2);
      expect(result.map((a) => a.id)).toEqual(['artist-a', 'artist-missing']);
    });

    it('returns a stable array reference when inputs are unchanged', () => {
      const t1 = makeTrack({ id: 't1', title: 'A', searchText: 'a' });
      seedArtists(
        [{ id: 'artist-a', name: 'Artist A', albumIds: [], trackIds: ['t1'] }],
        { t1 },
      );

      const a = selectArtistSummaries();
      const b = selectArtistSummaries();
      expect(a).toBe(b);
    });
  });

  // -----------------------------------------------------------------------
  // selectAlbumSummaries
  // -----------------------------------------------------------------------

  describe('selectAlbumSummaries', () => {
    it('returns summaries with correct shape and counts', () => {
      const t1 = makeTrack({ id: 't1', title: 'S1', searchText: 's1', artists: ['Artist X'] });
      const t2 = makeTrack({ id: 't2', title: 'S2', searchText: 's2', artists: ['Artist X'] });
      const tracksById: Record<string, Track> = { t1, t2 };

      seedAlbums(
        [
          { id: 'album-a', title: 'Album A', artist: 'Artist X', trackIds: ['t1', 't2'], year: 2024 },
          { id: 'album-b', title: 'Album B', artist: 'Artist Y', trackIds: ['t1'] },
        ],
        tracksById,
      );

      const result = selectAlbumSummaries();
      expect(result).toHaveLength(2);
      expect(result[0]).toMatchObject({
        id: 'album-a',
        title: 'Album A',
        artist: 'Artist X',
        trackCount: 2,
        year: 2024,
      });
      expect(result[1]).toMatchObject({
        id: 'album-b',
        title: 'Album B',
        artist: 'Artist Y',
        trackCount: 1,
      });
    });

    it('falls back to first track artwork when album has none', () => {
      const t1 = makeTrack({
        id: 't1',
        title: 'S1',
        searchText: 's1',
        artwork: { objectUrl: 'blob:mock/track', width: 100, height: 100, source: 'embedded' },
      });
      const tracksById: Record<string, Track> = { t1 };

      seedAlbums(
        [{ id: 'album-a', title: 'Album A', artist: 'Artist X', trackIds: ['t1'] }],
        tracksById,
      );

      const result = selectAlbumSummaries();
      expect(result[0]!.artwork?.objectUrl).toBe('blob:mock/track');
    });

    it('prefers album artwork over first track artwork', () => {
      const t1 = makeTrack({
        id: 't1',
        title: 'S1',
        searchText: 's1',
        artwork: { objectUrl: 'blob:mock/track', width: 100, height: 100, source: 'embedded' },
      });
      const tracksById: Record<string, Track> = { t1 };

      seedAlbums(
        [
          {
            id: 'album-a',
            title: 'Album A',
            artist: 'Artist X',
            trackIds: ['t1'],
            artwork: { objectUrl: 'blob:mock/album', width: 200, height: 200, source: 'fallback' },
          },
        ],
        tracksById,
      );

      const result = selectAlbumSummaries();
      expect(result[0]!.artwork?.objectUrl).toBe('blob:mock/album');
    });

    it('returns a stable array reference when inputs are unchanged', () => {
      const t1 = makeTrack({ id: 't1', title: 'S1', searchText: 's1' });
      seedAlbums(
        [{ id: 'album-a', title: 'Album A', artist: 'Artist X', trackIds: ['t1'] }],
        { t1 },
      );

      const a = selectAlbumSummaries();
      const b = selectAlbumSummaries();
      expect(a).toBe(b);
    });
  });

  // -----------------------------------------------------------------------
  // selectPlaylistSummaries
  // -----------------------------------------------------------------------

  describe('selectPlaylistSummaries', () => {
    it('returns summaries with correct shape and counts', () => {
      seedPlaylists([
        {
          id: 'pl-1',
          name: 'Workout',
          trackIds: ['t1', 't2', 't3'],
          createdAt: 1000,
          updatedAt: 2000,
        },
        {
          id: 'pl-2',
          name: 'Chill',
          trackIds: ['t4'],
          createdAt: 1100,
          updatedAt: 1500,
        },
      ]);

      const result = selectPlaylistSummaries();
      expect(result).toHaveLength(2);
      expect(result[0]).toEqual({
        id: 'pl-1',
        name: 'Workout',
        trackCount: 3,
        updatedAt: 2000,
      });
      expect(result[1]).toEqual({
        id: 'pl-2',
        name: 'Chill',
        trackCount: 1,
        updatedAt: 1500,
      });
    });

    it('returns an empty array when there are no playlists', () => {
      expect(selectPlaylistSummaries()).toEqual([]);
    });

    it('skips unknown playlist ids (referential integrity)', () => {
      seedPlaylists([
        { id: 'pl-1', name: 'Known', trackIds: [], createdAt: 1, updatedAt: 1 },
      ]);
      // Inject an orphan id into playlistOrder without a matching entry in playlistsById.
      useLibraryStore.setState((prev) => ({
        playlistOrder: [...prev.playlistOrder, 'pl-orphan'],
      }));

      const result = selectPlaylistSummaries();
      expect(result).toHaveLength(1);
      expect(result[0]!.id).toBe('pl-1');
    });

    it('returns a stable array reference when inputs are unchanged', () => {
      seedPlaylists([
        { id: 'pl-1', name: 'Solo', trackIds: [], createdAt: 1, updatedAt: 1 },
      ]);

      const a = selectPlaylistSummaries();
      const b = selectPlaylistSummaries();
      expect(a).toBe(b);
    });
  });

  // -----------------------------------------------------------------------
  // selectScanProgress
  // -----------------------------------------------------------------------

  describe('selectScanProgress', () => {
    it('returns the current scan progress payload', () => {
      useLibraryStore.getState().setScanState('scanning', { discovered: 5, parsed: 2 });
      const progress = selectScanProgress();
      expect(progress).toEqual({ discovered: 5, parsed: 2 });
    });

    it('returns the default progress on a fresh store', () => {
      expect(selectScanProgress()).toEqual({ discovered: 0, parsed: 0 });
    });
  });
});