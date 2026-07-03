import { create } from 'zustand';
import type { Track, Album, Artist, Playlist, LibraryFilters, LibrarySource } from '../types/music';
import type { ScanState, ScanProgress } from '../types/ui';
import { createId } from '../utils/ids';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// NOTE: keep Unicode letters/numbers (`\p{L}\p{N}`) so non-ASCII names (Japanese,
// Cyrillic, accented Latin, …) don't all collapse to an empty slug and collide
// into a single artist/album. Previously `[^a-z0-9]` stripped every non-ASCII
// char, merging e.g. every Japanese artist into one card.

/** Deterministic album id from title + artist. */
function albumId(title: string, artist: string): string {
  const key = `${title}||${artist}`
    .toLowerCase()
    .replace(/[^\p{L}\p{N}|]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return `album-${key}`;
}

/** Deterministic artist id from name. */
function artistId(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  return `artist-${key}`;
}

/** Build search text for a track (lowercase, space-joined). */
function buildSearchText(title: string, artists: string[], album: string): string {
  return [title, ...artists, album].join(' ').toLowerCase();
}

/** Shallow-merge partial progress into existing progress. */
function mergeProgress(prev: ScanProgress, patch?: Partial<ScanProgress>): ScanProgress {
  if (!patch) return prev;
  return { ...prev, ...patch };
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

const DEFAULT_SCAN: { state: ScanState; progress: ScanProgress } = {
  state: 'idle',
  progress: { discovered: 0, parsed: 0 },
};
const DEFAULT_FILTERS: LibraryFilters = {};

// ---------------------------------------------------------------------------
// Store interface — use `T | undefined` instead of `T?` for exactOptionalPropertyTypes
// ---------------------------------------------------------------------------

export interface LibraryStore {
  source: LibrarySource | null;
  scan: { state: ScanState; progress: ScanProgress; error?: string };
  tracksById: Record<string, Track>;
  trackOrder: string[];
  albumsById: Record<string, Album>;
  albumOrder: string[];
  artistsById: Record<string, Artist>;
  artistOrder: string[];
  playlistsById: Record<string, Playlist>;
  playlistOrder: string[];
  selectedPlaylistId: string | undefined;
  searchQuery: string;
  filters: LibraryFilters;

  setSource: (source: LibrarySource) => void;
  setScanState: (state: ScanState, progress?: Partial<ScanProgress>, error?: string) => void;
  upsertTrackBatch: (tracks: Track[]) => void;
  clearLibrary: () => void;
  setSearchQuery: (query: string) => void;
  setFilters: (filters: LibraryFilters) => void;

  // Playlist actions
  createPlaylist: (name: string) => string;
  renamePlaylist: (id: string, name: string) => void;
  deletePlaylist: (id: string) => void;
  addTracksToPlaylist: (id: string, trackIds: string[]) => void;
  removeTrackFromPlaylist: (id: string, trackId: string) => void;
  reorderPlaylistTrack: (id: string, from: number, to: number) => void;
  selectPlaylist: (id?: string) => void;
}

// ---------------------------------------------------------------------------
// Helpers to build Album/Artist without setting optional fields to undefined
// ---------------------------------------------------------------------------

function buildAlbum(
  id: string,
  title: string,
  artist: string,
  trackIds: string[],
  artwork?: Track['artwork'],
  year?: Track['year'],
): Album {
  const alb: Album = { id, title, artist, trackIds };
  if (artwork) alb.artwork = artwork;
  if (year != null) alb.year = year;
  return alb;
}

function mergeAlbum(
  existing: Album,
  trackId: string,
  artwork?: Track['artwork'],
  year?: Track['year'],
): Album {
  const updated = { ...existing };
  if (!updated.trackIds.includes(trackId)) {
    updated.trackIds = [...updated.trackIds, trackId];
  }
  if (artwork && !updated.artwork) updated.artwork = artwork;
  if (year != null && updated.year == null) updated.year = year;
  return updated;
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

export const useLibraryStore = create<LibraryStore>((set) => ({
  // --- State ---
  source: null,
  scan: { ...DEFAULT_SCAN },
  tracksById: {},
  trackOrder: [],
  albumsById: {},
  albumOrder: [],
  artistsById: {},
  artistOrder: [],
  playlistsById: {},
  playlistOrder: [],
  selectedPlaylistId: undefined,
  searchQuery: '',
  filters: { ...DEFAULT_FILTERS },

  // --- Actions ---

  setSource(source) {
    set({ source });
  },

  setScanState(state, progress, error) {
    set((prev) => ({
      scan: {
        state,
        progress: mergeProgress(prev.scan.progress, progress),
        ...(error !== undefined ? { error } : {}),
      },
    }));
  },

  upsertTrackBatch(tracks) {
    set((prev) => {
      const tracksById = { ...prev.tracksById };
      const trackOrder = [...prev.trackOrder];
      const albumsById = { ...prev.albumsById };
      const albumOrder = [...prev.albumOrder];
      const artistsById = { ...prev.artistsById };
      const artistOrder = [...prev.artistOrder];

      for (const track of tracks) {
        // Ensure searchText is populated
        const normalized: Track = {
          ...track,
          searchText: track.searchText || buildSearchText(track.title, track.artists, track.album),
        };

        // Track index
        if (!tracksById[normalized.id]) {
          trackOrder.push(normalized.id);
        }
        tracksById[normalized.id] = normalized;

        // Artist(s) — use the first artist or fallback
        const primaryArtist = normalized.artists[0] || 'Unknown Artist';
        const aId = artistId(primaryArtist);
        const existingArtist = artistsById[aId];

        if (existingArtist) {
          // Add track to existing artist if missing
          if (!existingArtist.trackIds.includes(normalized.id)) {
            artistsById[aId] = {
              ...existingArtist,
              trackIds: [...existingArtist.trackIds, normalized.id],
            };
          }
          // Add album to artist if we have an album name and the album isn't tracked yet
          if (normalized.album) {
            const albId = albumId(normalized.album, primaryArtist);
            const updatedArtist = artistsById[aId]!;
            if (!updatedArtist.albumIds.includes(albId)) {
              artistsById[aId] = {
                ...updatedArtist,
                albumIds: [...updatedArtist.albumIds, albId],
              };
            }
          }
        } else {
          const albIds: string[] = normalized.album
            ? [albumId(normalized.album, primaryArtist)]
            : [];
          artistsById[aId] = {
            id: aId,
            name: primaryArtist,
            albumIds: albIds,
            trackIds: [normalized.id],
          };
          artistOrder.push(aId);
        }

        // Album — only if the track has an album name
        if (normalized.album) {
          const albArtist = normalized.albumArtist || primaryArtist;
          const albId = albumId(normalized.album, albArtist);
          const existingAlbum = albumsById[albId];

          if (existingAlbum) {
            albumsById[albId] = mergeAlbum(
              existingAlbum,
              normalized.id,
              normalized.artwork,
              normalized.year,
            );
          } else {
            albumsById[albId] = buildAlbum(
              albId,
              normalized.album,
              albArtist,
              [normalized.id],
              normalized.artwork,
              normalized.year,
            );
            albumOrder.push(albId);
          }
        }
      }

      return { tracksById, trackOrder, albumsById, albumOrder, artistsById, artistOrder };
    });
  },

  clearLibrary() {
    set((prev) => ({
      tracksById: {} as Record<string, Track>,
      trackOrder: [],
      albumsById: {} as Record<string, Album>,
      albumOrder: [],
      artistsById: {} as Record<string, Artist>,
      artistOrder: [],
      selectedPlaylistId: undefined,
      searchQuery: '',
      filters: { ...DEFAULT_FILTERS },
      // Preserve source and playlists
      source: prev.source,
      playlistsById: prev.playlistsById,
      playlistOrder: prev.playlistOrder,
    }));
  },

  setSearchQuery(query) {
    set({ searchQuery: query });
  },

  setFilters(filters) {
    set({ filters });
  },

  // --- Playlist actions ---

  createPlaylist(name) {
    const id = createId('pl');
    const now = Date.now();
    const playlist: Playlist = { id, name, trackIds: [], createdAt: now, updatedAt: now };
    set((prev) => ({
      playlistsById: { ...prev.playlistsById, [id]: playlist },
      playlistOrder: [...prev.playlistOrder, id],
    }));
    return id;
  },

  renamePlaylist(id, name) {
    set((prev) => {
      const existing = prev.playlistsById[id];
      if (!existing) return prev;
      return {
        playlistsById: {
          ...prev.playlistsById,
          [id]: { ...existing, name, updatedAt: Date.now() },
        },
      };
    });
  },

  deletePlaylist(id) {
    set((prev) => {
      const { [id]: _removed, ...rest } = prev.playlistsById;
      return {
        playlistsById: rest,
        playlistOrder: prev.playlistOrder.filter((pid) => pid !== id),
        selectedPlaylistId: prev.selectedPlaylistId === id ? undefined : prev.selectedPlaylistId,
      };
    });
  },

  addTracksToPlaylist(id, trackIds) {
    set((prev) => {
      const existing = prev.playlistsById[id];
      if (!existing) return prev;
      const existingSet = new Set(existing.trackIds);
      const newIds = trackIds.filter((tid) => !existingSet.has(tid));
      if (newIds.length === 0) return prev;
      return {
        playlistsById: {
          ...prev.playlistsById,
          [id]: {
            ...existing,
            trackIds: [...existing.trackIds, ...newIds],
            updatedAt: Date.now(),
          },
        },
      };
    });
  },

  removeTrackFromPlaylist(id, trackId) {
    set((prev) => {
      const existing = prev.playlistsById[id];
      if (!existing) return prev;
      return {
        playlistsById: {
          ...prev.playlistsById,
          [id]: {
            ...existing,
            trackIds: existing.trackIds.filter((tid) => tid !== trackId),
            updatedAt: Date.now(),
          },
        },
      };
    });
  },

  reorderPlaylistTrack(id, from, to) {
    set((prev) => {
      const existing = prev.playlistsById[id];
      if (!existing) return prev;
      const trackIds = [...existing.trackIds];
      if (from < 0 || from >= trackIds.length || to < 0 || to >= trackIds.length) return prev;
          const moved = trackIds.splice(from, 1)[0] as string;
      trackIds.splice(to, 0, moved);
      return {
        playlistsById: {
          ...prev.playlistsById,
          [id]: { ...existing, trackIds, updatedAt: Date.now() },
        },
      };
    });
  },

  selectPlaylist(id) {
    set({ selectedPlaylistId: id });
  },
}));
