/** A track backed by a local `File` (File System Access scan — Tauri/desktop). */
export interface LocalFileRef {
  kind: 'file';
  file: File;
  relativePath: string;
  size: number;
  lastModified: number;
}

/** A track backed by a remote URL (Subsonic server stream — the web player). */
export interface RemoteFileRef {
  kind: 'remote';
  /** Same-origin (or absolute) URL the AudioEngine points the media element at. */
  url: string;
  /** MIME hint for the fallback decode path (e.g. `audio/flac`). */
  contentType?: string;
  /** File extension reported by the server (e.g. `flac`), for the details panel. */
  suffix?: string;
  /** Bitrate in kbps reported by the server, for the details panel. */
  bitrate?: number;
  relativePath: string;
  size: number;
  lastModified: number;
}

/**
 * Where a track's audio bytes come from. Local files are scanned from disk
 * (desktop); remote refs stream from the Subsonic server (`radio.*` web app).
 */
export type FileRef = LocalFileRef | RemoteFileRef;

export interface ArtworkRef {
  objectUrl: string;
  width: number;
  height: number;
  dominantColor?: string;
  source: 'embedded' | 'fallback';
}

export interface Track {
  id: string;
  fileRef: FileRef;
  title: string;
  artists: string[];
  album: string;
  albumArtist?: string;
  trackNumber?: number;
  discNumber?: number;
  genre?: string[];
  year?: number;
  durationSeconds: number;
  artwork?: ArtworkRef;
  searchText: string;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  trackIds: string[];
  artwork?: ArtworkRef;
  year?: number;
}

export interface Artist {
  id: string;
  name: string;
  albumIds: string[];
  trackIds: string[];
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface LibraryFilters {
  genre?: string;
  yearRange?: { from?: number; to?: number };
  artist?: string;
  album?: string;
}

export interface LibrarySource {
  id: string;
  kind: 'directory-handle' | 'file-list';
  label: string;
  handle?: FileSystemDirectoryHandle;
  files?: File[];
}

export interface EmbeddedPicture {
  data: Uint8Array;
  format: string;
  type: string;
  description?: string;
}
