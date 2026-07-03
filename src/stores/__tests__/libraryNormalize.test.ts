import { describe, it, expect, beforeEach } from 'vitest';
import { useLibraryStore } from '../libraryStore';
import type { Track } from '../../types/music';

function makeTrack(overrides: Partial<Track> & { id: string }): Track {
  return {
    title: 'Untitled',
    artists: ['Test Artist'],
    album: 'Test Album',
    durationSeconds: 180,
    fileRef: { kind: 'file', file: new File([], ''), relativePath: '', size: 0, lastModified: 0 },
    searchText: '',
    ...overrides,
  };
}

const initialState = useLibraryStore.getState();
function resetStore() {
  useLibraryStore.setState(initialState, true);
}

describe('libraryNormalize', () => {
  beforeEach(() => {
    resetStore();
  });

  it('tracks with same album+artist go into same album', () => {
    const t1 = makeTrack({ id: 't1', title: 'Track 1', album: 'Greatest Hits', artists: ['Queen'] });
    const t2 = makeTrack({ id: 't2', title: 'Track 2', album: 'Greatest Hits', artists: ['Queen'] });
    useLibraryStore.getState().upsertTrackBatch([t1, t2]);
    const s = useLibraryStore.getState();
    const albums = Object.values(s.albumsById);
    expect(albums).toHaveLength(1);
    expect(albums[0]!.trackIds).toEqual(['t1', 't2']);
  });

  it('tracks with empty album do not create album entries', () => {
    const t1 = makeTrack({ id: 't1', title: 'A', album: '' });
    const t2 = makeTrack({ id: 't2', title: 'B', album: '' });
    useLibraryStore.getState().upsertTrackBatch([t1, t2]);
    const s = useLibraryStore.getState();
    expect(s.tracksById['t1']).toBeDefined();
    expect(s.tracksById['t2']).toBeDefined();
    expect(Object.keys(s.albumsById)).toHaveLength(0);
  });

  it('artist index is built correctly', () => {
    const t1 = makeTrack({ id: 't1', title: 'A', artists: ['Artist X'] });
    const t2 = makeTrack({ id: 't2', title: 'B', artists: ['Artist X'] });
    const t3 = makeTrack({ id: 't3', title: 'C', artists: ['Artist Y'] });
    useLibraryStore.getState().upsertTrackBatch([t1, t2, t3]);
    const s = useLibraryStore.getState();
    const artistKeys = Object.keys(s.artistsById);
    expect(artistKeys).toHaveLength(2);

    const artistX = Object.values(s.artistsById).find((a) => a.name === 'Artist X')!;
    expect(artistX.trackIds).toEqual(['t1', 't2']);

    const artistY = Object.values(s.artistsById).find((a) => a.name === 'Artist Y')!;
    expect(artistY.trackIds).toEqual(['t3']);
  });

  it('album order is by first insertion', () => {
    const t1 = makeTrack({ id: 't1', title: 'A', album: 'Z Album', artists: ['X'] });
    const t2 = makeTrack({ id: 't2', title: 'B', album: 'A Album', artists: ['Y'] });
    useLibraryStore.getState().upsertTrackBatch([t1, t2]);
    const s = useLibraryStore.getState();
    expect(s.albumOrder).toHaveLength(2);
    // Z Album inserted first, so its key comes before A Album in albumOrder
    const zKey = Object.keys(s.albumsById).find(
      (k) => s.albumsById[k]!.title === 'Z Album',
    );
    const aKey = Object.keys(s.albumsById).find(
      (k) => s.albumsById[k]!.title === 'A Album',
    );
    expect(zKey).toBeDefined();
    expect(aKey).toBeDefined();
    expect(s.albumOrder.indexOf(zKey!)).toBeLessThan(s.albumOrder.indexOf(aKey!));
  });

  it('albumArtist is used for album grouping when available', () => {
    const t1 = makeTrack({
      id: 't1',
      title: 'A',
      album: 'The Wall',
      artists: ['Pink Floyd'],
      albumArtist: 'Pink Floyd',
    });
    useLibraryStore.getState().upsertTrackBatch([t1]);
    const s = useLibraryStore.getState();
    const album = Object.values(s.albumsById)[0]!;
    expect(album.artist).toBe('Pink Floyd');
  });
});
