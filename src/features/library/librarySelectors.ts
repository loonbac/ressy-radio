// ---------------------------------------------------------------------------
// Library selectors
//
// Pure read-only views over `libraryStore` that build view-model objects for
// feature surfaces. Selectors use `useLibraryStore.getState()` for now; the
// reactive hook form (`useFilteredTracks`) will be added in a future PR when
// feature components land.
//
// The array selectors memoize on input identity so repeated calls with
// unchanged inputs return the same array reference — this keeps downstream
// `React.memo` / `===` checks stable and avoids per-call allocation churn
// during reactive store subscriptions.
// ---------------------------------------------------------------------------

import { useLibraryStore } from '../../stores/libraryStore';
import type { Track, Album, Artist, Playlist, LibraryFilters } from '../../types/music';
import type {
  ArtistSummary,
  AlbumSummary,
  TrackViewModel,
  PlaylistSummary,
  ScanProgress,
} from '../../types/ui';

// ---------------------------------------------------------------------------
// Cache keys
// ---------------------------------------------------------------------------

interface FilterInputs {
  trackOrder: readonly string[];
  tracksById: Record<string, Track>;
  searchQuery: string;
  filters: LibraryFilters;
}

interface IndexInputs {
  trackOrder: readonly string[];
  tracksById: Record<string, Track>;
  artistsById: Record<string, Artist>;
  artistOrder: readonly string[];
}

interface AlbumIndexInputs {
  trackOrder: readonly string[];
  tracksById: Record<string, Track>;
  albumsById: Record<string, Album>;
  albumOrder: readonly string[];
}

interface PlaylistInputs {
  playlistsById: Record<string, Playlist>;
  playlistOrder: readonly string[];
}

const filteredTracksCache: { inputs: FilterInputs | null; result: Track[] | null } = {
  inputs: null,
  result: null,
};

const artistSummariesCache: { inputs: IndexInputs | null; result: ArtistSummary[] | null } = {
  inputs: null,
  result: null,
};

const albumSummariesCache: { inputs: AlbumIndexInputs | null; result: AlbumSummary[] | null } = {
  inputs: null,
  result: null,
};

const playlistSummariesCache: { inputs: PlaylistInputs | null; result: PlaylistSummary[] | null } = {
  inputs: null,
  result: null,
};

// ---------------------------------------------------------------------------
// selectFilteredTracks
// ---------------------------------------------------------------------------

/**
 * Return the library tracks after applying the active search query and
 * `filters` (genre / artist / album). Stable result when inputs are unchanged.
 */
export function selectFilteredTracks(): Track[] {
  const { tracksById, trackOrder, searchQuery, filters } = useLibraryStore.getState();

  // Shallow-cache: if every input is referentially identical, return the last array.
  const cache = filteredTracksCache;
  if (
    cache.inputs !== null &&
    cache.result !== null &&
    cache.inputs.trackOrder === trackOrder &&
    cache.inputs.tracksById === tracksById &&
    cache.inputs.searchQuery === searchQuery &&
    cache.inputs.filters === filters
  ) {
    return cache.result;
  }

  let ids: readonly string[] = trackOrder;

  // Apply search filter (uses pre-built lowercase searchText on Track)
  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    ids = ids.filter((id) => {
      const track = tracksById[id];
      return track !== undefined && track.searchText.includes(q);
    });
  }

  // Apply genre filter (any-matching)
  if (filters.genre !== undefined) {
    const genre = filters.genre;
    ids = ids.filter((id) => {
      const track = tracksById[id];
      const trackGenres = track?.genre;
      return trackGenres !== undefined && trackGenres.includes(genre);
    });
  }

  // Apply artist filter (any-matching against the artist list)
  if (filters.artist !== undefined) {
    const artist = filters.artist;
    ids = ids.filter((id) => {
      const track = tracksById[id];
      return track !== undefined && track.artists.includes(artist);
    });
  }

  // Apply album filter (exact title match — one album per track)
  if (filters.album !== undefined) {
    const album = filters.album;
    ids = ids.filter((id) => tracksById[id]?.album === album);
  }

  const result: Track[] = [];
  for (const id of ids) {
    const track = tracksById[id];
    if (track !== undefined) result.push(track);
  }

  cache.inputs = { trackOrder, tracksById, searchQuery, filters };
  cache.result = result;
  return result;
}

// ---------------------------------------------------------------------------
// selectTrackViewModels
// ---------------------------------------------------------------------------

/**
 * Track-level view models for the library grid. Returns the same array as
 * `selectFilteredTracks()` typed as the narrower view-model shape; React's
 * structural typing accepts `Track` wherever `TrackViewModel` is required.
 * Stable when the underlying inputs are unchanged.
 */
export function selectTrackViewModels(): TrackViewModel[] {
  // Track has every field TrackViewModel requires (id, title, artists, album,
  // durationSeconds, artwork, fileRef) plus extras; the cast is therefore safe.
  return selectFilteredTracks() as unknown as TrackViewModel[];
}

// ---------------------------------------------------------------------------
// selectArtistSummaries
// ---------------------------------------------------------------------------

/**
 * Build a flat list of artist summaries in the order produced by `artistOrder`.
 * Each summary derives `albumCount` and `trackCount` from the normalized
 * indexes and uses the first track's artwork as the artist artwork fallback.
 */
export function selectArtistSummaries(): ArtistSummary[] {
  const { artistsById, artistOrder, tracksById } = useLibraryStore.getState();

  const cache = artistSummariesCache;
  if (
    cache.inputs !== null &&
    cache.result !== null &&
    cache.inputs.artistsById === artistsById &&
    cache.inputs.artistOrder === artistOrder &&
    cache.inputs.tracksById === tracksById
  ) {
    return cache.result;
  }

  const result: ArtistSummary[] = [];
  for (const id of artistOrder) {
    const artist = artistsById[id];
    if (artist === undefined) continue;
    const firstTrackId = artist.trackIds[0];
    const firstTrack = firstTrackId !== undefined ? tracksById[firstTrackId] : undefined;
    const summary: ArtistSummary = {
      id: artist.id,
      name: artist.name,
      albumCount: artist.albumIds.length,
      trackCount: artist.trackIds.length,
    };
    if (firstTrack?.artwork !== undefined) {
      summary.artwork = firstTrack.artwork;
    }
    result.push(summary);
  }

  cache.inputs = { tracksById, artistsById, artistOrder, trackOrder: [] };
  cache.result = result;
  return result;
}

// ---------------------------------------------------------------------------
// selectAlbumSummaries
// ---------------------------------------------------------------------------

/**
 * Build a flat list of album summaries in the order produced by `albumOrder`.
 * Falls back to the first track's artwork when the album has no artwork set.
 */
export function selectAlbumSummaries(): AlbumSummary[] {
  const { albumsById, albumOrder, tracksById } = useLibraryStore.getState();

  const cache = albumSummariesCache;
  if (
    cache.inputs !== null &&
    cache.result !== null &&
    cache.inputs.albumsById === albumsById &&
    cache.inputs.albumOrder === albumOrder &&
    cache.inputs.tracksById === tracksById
  ) {
    return cache.result;
  }

  const result: AlbumSummary[] = [];
  for (const id of albumOrder) {
    const album = albumsById[id];
    if (album === undefined) continue;
    const firstTrackId = album.trackIds[0];
    const firstTrack = firstTrackId !== undefined ? tracksById[firstTrackId] : undefined;
    const resolvedArtwork = album.artwork ?? firstTrack?.artwork;
    const summary: AlbumSummary = {
      id: album.id,
      title: album.title,
      artist: album.artist,
      trackCount: album.trackIds.length,
    };
    if (resolvedArtwork !== undefined) summary.artwork = resolvedArtwork;
    if (album.year !== undefined) summary.year = album.year;
    result.push(summary);
  }

  cache.inputs = { trackOrder: [], albumsById, albumOrder, tracksById };
  cache.result = result;
  return result;
}

// ---------------------------------------------------------------------------
// selectPlaylistSummaries
// ---------------------------------------------------------------------------

/**
 * Build a flat list of playlist summaries in the order produced by
 * `playlistOrder`. Only stores summary-level data (id, name, counts, updatedAt).
 */
export function selectPlaylistSummaries(): PlaylistSummary[] {
  const { playlistsById, playlistOrder } = useLibraryStore.getState();

  const cache = playlistSummariesCache;
  if (
    cache.inputs !== null &&
    cache.result !== null &&
    cache.inputs.playlistsById === playlistsById &&
    cache.inputs.playlistOrder === playlistOrder
  ) {
    return cache.result;
  }

  const result: PlaylistSummary[] = [];
  for (const id of playlistOrder) {
    const playlist = playlistsById[id];
    if (playlist === undefined) continue;
    result.push({
      id: playlist.id,
      name: playlist.name,
      trackCount: playlist.trackIds.length,
      updatedAt: playlist.updatedAt,
    });
  }

  cache.inputs = { playlistsById, playlistOrder };
  cache.result = result;
  return result;
}

// ---------------------------------------------------------------------------
// selectScanProgress
// ---------------------------------------------------------------------------

/**
 * Read-only accessor for the scan progress payload.
 * Returns a stable reference when the underlying scan state is unchanged
 * because Zustand stores keep the same object between non-mutating reads.
 */
export function selectScanProgress(): ScanProgress {
  return useLibraryStore.getState().scan.progress;
}