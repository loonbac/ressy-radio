import { describe, it, expect, beforeEach } from 'vitest';
import { useLibraryStore } from '../libraryStore';
import type { Track, LibrarySource } from '../../types/music';

/** Create a minimal Track with required fields. */
function makeTrack(overrides: Partial<Track> & { id: string; title: string }): Track {
  return {
    fileRef: { kind: 'file', file: new File([], ''), relativePath: '', size: 0, lastModified: 0 },
    artists: ['Test Artist'],
    album: 'Test Album',
    durationSeconds: 180,
    searchText: '',
    ...overrides,
  };
}

/** Reset store to initial state. */
const initialState = useLibraryStore.getState();
function resetStore() {
  useLibraryStore.setState(initialState, true);
}

describe('libraryStore', () => {
  beforeEach(() => {
    resetStore();
  });

  // -----------------------------------------------------------------------
  // Default state
  // -----------------------------------------------------------------------
  it('has default state with scan idle and empty collections', () => {
    const s = useLibraryStore.getState();
    expect(s.scan.state).toBe('idle');
    expect(s.scan.progress).toEqual({ discovered: 0, parsed: 0 });
    expect(s.tracksById).toEqual({});
    expect(s.trackOrder).toEqual([]);
    expect(s.albumsById).toEqual({});
    expect(s.artistsById).toEqual({});
    expect(s.playlistsById).toEqual({});
    expect(s.searchQuery).toBe('');
  });

  // -----------------------------------------------------------------------
  // setSource
  // -----------------------------------------------------------------------
  it('setSource stores the library source', () => {
    const source: LibrarySource = {
      id: 'src-1',
      kind: 'directory-handle',
      label: 'My Music',
    };
    useLibraryStore.getState().setSource(source);
    expect(useLibraryStore.getState().source).toEqual(source);
  });

  // -----------------------------------------------------------------------
  // setScanState
  // -----------------------------------------------------------------------
  it('setScanState transitions idle → scanning → complete', () => {
    useLibraryStore.getState().setScanState('scanning', { discovered: 5 });
    let s = useLibraryStore.getState();
    expect(s.scan.state).toBe('scanning');
    expect(s.scan.progress.discovered).toBe(5);

    useLibraryStore.getState().setScanState('complete', { parsed: 3 });
    s = useLibraryStore.getState();
    expect(s.scan.state).toBe('complete');
    expect(s.scan.progress.parsed).toBe(3);
    expect(s.scan.progress.discovered).toBe(5); // preserved from previous merge
  });

  it('setScanState with error stores the error', () => {
    useLibraryStore.getState().setScanState('error', { parsed: 0 }, 'Failed to read folder');
    const s = useLibraryStore.getState();
    expect(s.scan.state).toBe('error');
    expect(s.scan.error).toBe('Failed to read folder');
  });

  // -----------------------------------------------------------------------
  // upsertTrackBatch
  // -----------------------------------------------------------------------
  it('upsertTrackBatch creates track index', () => {
    const track = makeTrack({ id: 't1', title: 'Song One' });
    useLibraryStore.getState().upsertTrackBatch([track]);
    const s = useLibraryStore.getState();
    expect(s.tracksById['t1']).toBeDefined();
    expect(s.tracksById['t1']!.title).toBe('Song One');
    expect(s.trackOrder).toEqual(['t1']);
  });

  it('upsertTrackBatch builds album index from track data', () => {
    const t1 = makeTrack({ id: 't1', title: 'Song One', album: 'Album A', artists: ['Artist X'] });
    const t2 = makeTrack({ id: 't2', title: 'Song Two', album: 'Album A', artists: ['Artist X'] });
    useLibraryStore.getState().upsertTrackBatch([t1, t2]);
    const s = useLibraryStore.getState();
    const albumKeys = Object.keys(s.albumsById);
    expect(albumKeys).toHaveLength(1);
    const album = Object.values(s.albumsById)[0]!;
    expect(album.title).toBe('Album A');
    expect(album.artist).toBe('Artist X');
    expect(album.trackIds).toEqual(['t1', 't2']);
  });

  it('upsertTrackBatch builds artist index', () => {
    const t1 = makeTrack({ id: 't1', title: 'Song One', artists: ['Artist X'] });
    useLibraryStore.getState().upsertTrackBatch([t1]);
    const s = useLibraryStore.getState();
    const artist = Object.values(s.artistsById)[0];
    expect(artist).toBeDefined();
    expect(artist!.name).toBe('Artist X');
    expect(artist!.trackIds).toEqual(['t1']);
  });

  it('upsertTrackBatch populates searchText when missing', () => {
    const track = makeTrack({ id: 't1', title: 'My Song', artists: ['Artist A'], album: 'Album A' });
    useLibraryStore.getState().upsertTrackBatch([track]);
    const s = useLibraryStore.getState();
    const stored = s.tracksById['t1']!;
    expect(stored.searchText).toBeTruthy();
    expect(stored.searchText).toContain('my song');
    expect(stored.searchText).toContain('artist a');
    expect(stored.searchText).toContain('album a');
  });

  it('upsertTrackBatch with duplicate id does not add to trackOrder again', () => {
    const t1 = makeTrack({ id: 't1', title: 'Song One' });
    useLibraryStore.getState().upsertTrackBatch([t1]);
    const t1b = makeTrack({ id: 't1', title: 'Song One Updated' });
    useLibraryStore.getState().upsertTrackBatch([t1b]);
    const s = useLibraryStore.getState();
    expect(s.trackOrder).toEqual(['t1']); // no duplicate
    expect(s.tracksById['t1']!.title).toBe('Song One Updated'); // updated
  });

  // -----------------------------------------------------------------------
  // Clear library
  // -----------------------------------------------------------------------
  it('clearLibrary resets tracks, albums, artists but preserves source', () => {
    const source: LibrarySource = { id: 'src-1', kind: 'directory-handle', label: 'My Music' };
    useLibraryStore.getState().setSource(source);
    const track = makeTrack({ id: 't1', title: 'Song' });
    useLibraryStore.getState().upsertTrackBatch([track]);
    useLibraryStore.getState().clearLibrary();

    const s = useLibraryStore.getState();
    expect(s.tracksById).toEqual({});
    expect(s.trackOrder).toEqual([]);
    expect(s.albumsById).toEqual({});
    expect(s.artistsById).toEqual({});
    expect(s.source).toEqual(source); // preserved
  });

  // -----------------------------------------------------------------------
  // Playlist CRUD
  // -----------------------------------------------------------------------
  it('createPlaylist creates and returns an id', () => {
    const id = useLibraryStore.getState().createPlaylist('My Playlist');
    expect(id).toBeTruthy();
    const s = useLibraryStore.getState();
    expect(s.playlistsById[id]).toBeDefined();
    expect(s.playlistsById[id]!.name).toBe('My Playlist');
    expect(s.playlistsById[id]!.trackIds).toEqual([]);
    expect(s.playlistOrder).toContain(id);
  });

  it('createPlaylist with duplicate name still works (allows duplicates)', () => {
    const id1 = useLibraryStore.getState().createPlaylist('Favorites');
    const id2 = useLibraryStore.getState().createPlaylist('Favorites');
    expect(id1).not.toBe(id2);
    const s = useLibraryStore.getState();
    expect(s.playlistOrder).toHaveLength(2);
  });

  it('deletePlaylist removes from both index and order', () => {
    const id = useLibraryStore.getState().createPlaylist('To Delete');
    useLibraryStore.getState().deletePlaylist(id);
    const s = useLibraryStore.getState();
    expect(s.playlistsById[id]).toBeUndefined();
    expect(s.playlistOrder).not.toContain(id);
  });

  it('addTracksToPlaylist appends and skips duplicates', () => {
    const plId = useLibraryStore.getState().createPlaylist('My List');
    useLibraryStore.getState().addTracksToPlaylist(plId, ['t1', 't2']);
    expect(useLibraryStore.getState().playlistsById[plId]!.trackIds).toEqual(['t1', 't2']);
    // Add again with overlap
    useLibraryStore.getState().addTracksToPlaylist(plId, ['t2', 't3']);
    expect(useLibraryStore.getState().playlistsById[plId]!.trackIds).toEqual(['t1', 't2', 't3']);
  });

  it('removeTrackFromPlaylist removes correct track', () => {
    const plId = useLibraryStore.getState().createPlaylist('My List');
    useLibraryStore.getState().addTracksToPlaylist(plId, ['t1', 't2', 't3']);
    useLibraryStore.getState().removeTrackFromPlaylist(plId, 't2');
    expect(useLibraryStore.getState().playlistsById[plId]!.trackIds).toEqual(['t1', 't3']);
  });

  it('reorderPlaylistTrack rearranges correctly', () => {
    const plId = useLibraryStore.getState().createPlaylist('My List');
    useLibraryStore.getState().addTracksToPlaylist(plId, ['t1', 't2', 't3']);
    useLibraryStore.getState().reorderPlaylistTrack(plId, 0, 2); // t1 → index 2
    expect(useLibraryStore.getState().playlistsById[plId]!.trackIds).toEqual(['t2', 't3', 't1']);
  });

  // -----------------------------------------------------------------------
  // Search / filters
  // -----------------------------------------------------------------------
  it('setSearchQuery updates string', () => {
    useLibraryStore.getState().setSearchQuery('metal');
    expect(useLibraryStore.getState().searchQuery).toBe('metal');
  });

  it('setSearchQuery with empty string works', () => {
    useLibraryStore.getState().setSearchQuery('');
    expect(useLibraryStore.getState().searchQuery).toBe('');
  });

  it('setFilters sets filters', () => {
    useLibraryStore.getState().setFilters({ genre: 'Jazz' });
    expect(useLibraryStore.getState().filters).toEqual({ genre: 'Jazz' });
  });
});
