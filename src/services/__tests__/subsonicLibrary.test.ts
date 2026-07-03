import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useLibraryStore } from '../../stores/libraryStore';
import { loadSubsonicLibrary } from '../subsonicLibrary';
import { SubsonicClient } from '../SubsonicClient';

/**
 * Canned Subsonic envelopes keyed by the `.view` endpoint, so the mocked
 * `fetch` can answer `getArtists` → `getArtist` → `getAlbum` in sequence.
 */
function envelope(body: Record<string, unknown>): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ 'subsonic-response': { status: 'ok', ...body } }),
  } as unknown as Response;
}

describe('loadSubsonicLibrary', () => {
  beforeEach(() => {
    useLibraryStore.getState().clearLibrary();
    vi.stubGlobal(
      'fetch',
      vi.fn((input: string) => {
        const url = String(input);
        if (url.includes('/getArtists.view')) {
          return Promise.resolve(
            envelope({
              artists: { index: [{ name: 'A', artist: [{ id: 'ar-1', name: 'Artist One' }] }] },
            }),
          );
        }
        if (url.includes('/getArtist.view')) {
          return Promise.resolve(
            envelope({ artist: { id: 'ar-1', name: 'Artist One', album: [{ id: 'al-1', name: 'Album One' }] } }),
          );
        }
        if (url.includes('/getAlbum.view')) {
          return Promise.resolve(
            envelope({
              album: {
                id: 'al-1',
                name: 'Album One',
                artist: 'Artist One',
                song: [
                  {
                    id: 'tr-1',
                    title: 'Song One',
                    album: 'Album One',
                    artist: 'Artist One',
                    duration: 200,
                    track: 3,
                    year: 2021,
                    coverArt: 'tr-1',
                    contentType: 'audio/flac',
                    path: 'Artist One/Album One/01.flac',
                    size: 1234,
                  },
                ],
              },
            }),
          );
        }
        return Promise.reject(new Error(`unexpected fetch: ${url}`));
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('walks artists → albums → songs and maps songs to remote tracks', async () => {
    await loadSubsonicLibrary();

    const state = useLibraryStore.getState();
    expect(state.scan.state).toBe('complete');

    const track = state.tracksById['tr-1'];
    expect(track).toBeDefined();
    expect(track?.title).toBe('Song One');
    expect(track?.artists).toEqual(['Artist One']);
    expect(track?.album).toBe('Album One');
    expect(track?.durationSeconds).toBe(200);
    expect(track?.trackNumber).toBe(3);
    expect(track?.year).toBe(2021);
    // Audio comes from a remote stream URL, not a local File.
    expect(track?.fileRef.kind).toBe('remote');
    if (track?.fileRef.kind === 'remote') {
      expect(track.fileRef.url).toContain('/rest/stream.view?id=tr-1');
      expect(track.fileRef.contentType).toBe('audio/flac');
    }
    // Artwork is a cover-art URL (consumed directly by <img>).
    expect(track?.artwork?.objectUrl).toContain('/rest/getCoverArt.view?id=tr-1');
  });

  it('builds stream and cover-art URLs that carry the id', () => {
    const client = SubsonicClient.getInstance();
    expect(client.streamUrl('tr-x')).toBe('/rest/stream.view?id=tr-x');
    expect(client.coverArtUrl('co-y')).toBe('/rest/getCoverArt.view?id=co-y');
  });

  it('sets the empty state when the server has no artists', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve(envelope({ artists: { index: [] } }))),
    );
    await loadSubsonicLibrary();
    expect(useLibraryStore.getState().scan.state).toBe('empty');
  });
});
