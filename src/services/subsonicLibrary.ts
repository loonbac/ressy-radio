import type { Track } from '../types/music';
import { useLibraryStore } from '../stores/libraryStore';
import { useDjStore } from '../stores/djStore';
import type { CamelotCode } from './analysis/camelot';
import { SubsonicClient, type SubsonicSong } from './SubsonicClient';

/**
 * subsonicLibrary
 * ---------------
 * Loads the whole library from the Subsonic server into the library store,
 * replacing the old local File System Access scan. The app is now purely a
 * client of the server, so this is the single library source.
 *
 * Walk: `getArtists` → `getArtist` (albums) → `getAlbum` (songs). Each song
 * becomes a `Track` whose `fileRef` is a remote stream URL and whose artwork is
 * a cover-art URL; the store derives the artist/album indexes from the tracks.
 */

/** Run `fn` over `items` with at most `limit` in flight at once. */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

/** Map a Subsonic song to the app's `Track` shape. */
function toTrack(client: SubsonicClient, song: SubsonicSong, albumArtist?: string): Track {
  const artist = song.artist ?? 'Unknown Artist';
  const track: Track = {
    id: song.id,
    fileRef: {
      kind: 'remote',
      url: client.streamUrl(song.id),
      relativePath: song.path ?? song.title,
      size: song.size ?? 0,
      lastModified: 0,
      ...(song.contentType ? { contentType: song.contentType } : {}),
      ...(song.suffix ? { suffix: song.suffix } : {}),
      ...(song.bitRate ? { bitrate: song.bitRate } : {}),
    },
    title: song.title,
    artists: [artist],
    album: song.album ?? '',
    durationSeconds: song.duration ?? 0,
    artwork: {
      objectUrl: client.coverArtUrl(song.coverArt ?? song.id),
      width: 0,
      height: 0,
      source: 'embedded',
    },
    searchText: '',
  };
  if (albumArtist) track.albumArtist = albumArtist;
  if (song.track) track.trackNumber = song.track;
  if (song.discNumber != null) track.discNumber = song.discNumber;
  if (song.year) track.year = song.year;
  return track;
}

/**
 * Fetch the full library from the server and publish it to the library store.
 * Drives the same `scan` state machine the UI already renders (scanning →
 * complete / empty / error), so no UI changes are needed beyond removing the
 * folder picker.
 */
/** Walk artists → albums → songs and return the full track list. */
async function fetchAllTracks(client: SubsonicClient): Promise<Track[]> {
  const artists = await client.getArtists();
  const albumLists = await mapLimit(artists, 8, (a) => client.getArtist(a.id));
  const albumIds = albumLists.flat().map((alb) => alb.id);
  const albums = await mapLimit(albumIds, 8, (id) => client.getAlbum(id));
  const tracks: Track[] = [];
  for (const alb of albums) {
    for (const song of alb.songs) {
      tracks.push(toTrack(client, song, alb.artist));
    }
  }
  return tracks;
}

export async function loadSubsonicLibrary(): Promise<void> {
  const store = useLibraryStore.getState();
  const client = SubsonicClient.getInstance();

  store.clearLibrary();
  store.setScanState('scanning');

  try {
    const tracks = await fetchAllTracks(client);
    store.upsertTrackBatch(tracks);
    store.setScanState(tracks.length === 0 ? 'empty' : 'complete');
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to load server library';
    store.setScanState('error', undefined, message);
  }
}

/**
 * Non-destructive refresh: re-fetch the library and upsert (adds newly-uploaded
 * tracks, updates existing) WITHOUT clearing the store or flipping the scan
 * state — so the UI doesn't blank while auto-ingesting an upload.
 */
export async function refreshSubsonicLibrary(): Promise<void> {
  try {
    const tracks = await fetchAllTracks(SubsonicClient.getInstance());
    useLibraryStore.getState().upsertTrackBatch(tracks);
  } catch {
    /* transient — the next poll will retry */
  }
}

/** The server's current library track count (for auto-ingest polling), or null. */
export async function fetchLibraryTrackCount(): Promise<number | null> {
  try {
    const res = await fetch('/api/library-version', { credentials: 'same-origin' });
    if (!res.ok) return null;
    const data = (await res.json()) as { trackCount?: unknown };
    return typeof data.trackCount === 'number' ? data.trackCount : null;
  } catch {
    return null;
  }
}

/**
 * Fetch the server's BPM/key analysis cache and merge it into `djStore` keyed by
 * the app's `Track.id` (matched via the file path). This powers Auto-DJ and the
 * per-track "analysed" indicator. Returns how many tracks now have analysis so
 * the caller can decide whether to keep polling while the server catches up.
 */
export async function loadServerAnalysis(): Promise<number> {
  let rows: Array<{
    path: string;
    bpm: number;
    key: string;
    camelot: string;
    beatOffset?: number;
    introStart?: number;
    energy?: number;
    analyzedAt: number;
  }>;
  try {
    const res = await fetch('/api/analysis', { credentials: 'same-origin' });
    if (!res.ok) return 0;
    const data = (await res.json()) as { analysis?: typeof rows };
    rows = data.analysis ?? [];
  } catch {
    return 0;
  }
  if (rows.length === 0) return 0;

  const lib = useLibraryStore.getState();
  const dj = useDjStore.getState();
  // Map the server file path → the app's Track.id (relativePath is that path).
  const idByPath = new Map<string, string>();
  for (const id of lib.trackOrder) {
    const tr = lib.tracksById[id];
    if (tr) idByPath.set(tr.fileRef.relativePath, id);
  }

  let matched = 0;
  let last: { trackId: string; bpm: number; key: string } | null = null;
  for (const row of rows) {
    const trackId = idByPath.get(row.path);
    if (!trackId) continue;
    dj.recordAnalysis(trackId, {
      bpm: row.bpm,
      key: row.key,
      camelot: row.camelot as CamelotCode,
      analyzedAt: row.analyzedAt,
      ...(typeof row.beatOffset === 'number' ? { beatOffset: row.beatOffset } : {}),
      ...(typeof row.introStart === 'number' ? { introStart: row.introStart } : {}),
      ...(typeof row.energy === 'number' ? { energy: row.energy } : {}),
    });
    matched += 1;
    last = { trackId, bpm: row.bpm, key: row.key };
  }

  // Feed the Auto-DJ "Análisis" panel counters (queue / analysed / last).
  const total = lib.trackOrder.length;
  dj.updateAnalysisProgress({
    processedCount: matched,
    queueLength: Math.max(0, total - matched),
    ...(last ? { lastAnalyzed: last } : {}),
  });
  return matched;
}
