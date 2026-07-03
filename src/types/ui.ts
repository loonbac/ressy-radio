import type { ArtworkRef, FileRef } from './music';

export type AppSection =
  | 'library'
  | 'artists'
  | 'albums'
  | 'tracks'
  | 'playlists'
  | 'search'
  | 'uploads';
export type PlaybackState = 'idle' | 'loading' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error' | 'unsupported';
export type ScanState = 'idle' | 'selecting' | 'scanning' | 'complete' | 'empty' | 'error';
export type RepeatMode = 'off' | 'all' | 'one';

// View models
export interface ArtistSummary {
  id: string;
  name: string;
  albumCount: number;
  trackCount: number;
  artwork?: ArtworkRef;
}

export interface AlbumSummary {
  id: string;
  title: string;
  artist: string;
  trackCount: number;
  artwork?: ArtworkRef;
  year?: number;
}

export interface TrackViewModel {
  id: string;
  title: string;
  artists: string[];
  album: string;
  durationSeconds: number;
  artwork?: ArtworkRef;
  fileRef: FileRef;
}

export interface PlaylistSummary {
  id: string;
  name: string;
  trackCount: number;
  updatedAt: number;
}

export interface PlaylistDetail {
  id: string;
  name: string;
  tracks: TrackViewModel[];
  createdAt: number;
  updatedAt: number;
}

export interface QueueItemViewModel {
  id: string;
  trackId: string;
  track: TrackViewModel;
  source: 'library' | 'playlist' | 'manual';
  sourceId?: string;
}

export interface ScanProgress {
  discovered: number;
  parsed: number;
  totalKnown?: number;
  currentPath?: string;
}
