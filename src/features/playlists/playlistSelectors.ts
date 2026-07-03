// ---------------------------------------------------------------------------
// Playlist selectors
//
// Read-only views over `libraryStore` that join playlist ids to their tracks
// and build the `PlaylistDetail` view model consumed by the playlist UI
// surface. Returns `undefined` when the playlist id is unknown so callers can
// distinguish "not loaded yet" from "loaded with empty track list".
// ---------------------------------------------------------------------------

import { useLibraryStore } from '../../stores/libraryStore';
import type { Playlist, Track } from '../../types/music';
import type { PlaylistDetail, TrackViewModel } from '../../types/ui';

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

interface PlaylistDetailInputs {
  playlist: Playlist;
  tracksById: Record<string, Track>;
}

const detailCache: Map<string, { inputs: PlaylistDetailInputs | null; result: PlaylistDetail | null }> =
  new Map();

/**
 * Return the playlist with its tracks resolved in playlist order. Tracks that
 * are no longer in the library (e.g. after a partial clear) are dropped from
 * the returned `tracks` array; the playlist's own `trackIds` are not modified
 * (the store owns playlist mutation).
 *
 * Returns `undefined` when the playlist id does not exist.
 *
 * The result is memoized on input identity: a subsequent call with the same
 * `Playlist` reference and the same `tracksById` reference returns the same
 * object, so consumers can rely on referential equality for re-render gating.
 */
export function selectPlaylistDetail(playlistId: string): PlaylistDetail | undefined {
  const { playlistsById, tracksById } = useLibraryStore.getState();
  const playlist = playlistsById[playlistId];
  if (playlist === undefined) {
    detailCache.delete(playlistId);
    return undefined;
  }

  const cache = detailCache.get(playlistId);
  if (
    cache !== undefined &&
    cache.inputs !== null &&
    cache.result !== null &&
    cache.inputs.playlist === playlist &&
    cache.inputs.tracksById === tracksById
  ) {
    return cache.result;
  }

  const tracks: TrackViewModel[] = [];
  for (const trackId of playlist.trackIds) {
    const track = tracksById[trackId];
    if (track === undefined) continue;
    // Track has every field TrackViewModel requires; the cast widens the
    // assignment to the view-model surface without copying fields.
    tracks.push(track as unknown as TrackViewModel);
  }

  const result: PlaylistDetail = {
    id: playlist.id,
    name: playlist.name,
    tracks,
    createdAt: playlist.createdAt,
    updatedAt: playlist.updatedAt,
  };

  detailCache.set(playlistId, { inputs: { playlist, tracksById }, result });
  return result;
}