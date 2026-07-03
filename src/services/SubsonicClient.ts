/**
 * SubsonicClient
 * --------------
 * Thin client for the embedded Subsonic server that the `radio.*` web app is
 * served from. Because the app and the API share an origin and the user is
 * already authenticated through the Discord OAuth gate, every request rides the
 * session cookie (`credentials: 'same-origin'`) — the server's `require_auth`
 * accepts that cookie in place of Subsonic `u/t/s` token params (the "web
 * bridge"). Phone apps still use token auth; this client never sends creds.
 *
 * Only the endpoints the web library needs are implemented: `getArtists` →
 * `getArtist` → `getAlbum` to walk the tree, plus URL builders for cover art
 * and streaming (both consumed directly by `<img>` / `<audio>`, which send the
 * cookie automatically).
 */

const REST = '/rest';

/** One artist in the `getArtists` index. */
export interface SubsonicArtistRef {
  id: string;
  name: string;
  albumCount?: number;
  coverArt?: string;
}

/** One album under an artist (`getArtist`). */
export interface SubsonicAlbumRef {
  id: string;
  name: string;
  artist?: string;
  artistId?: string;
  coverArt?: string;
  songCount?: number;
  year?: number;
}

/** One song under an album (`getAlbum`). */
export interface SubsonicSong {
  id: string;
  title: string;
  album?: string;
  artist?: string;
  albumId?: string;
  artistId?: string;
  track?: number;
  discNumber?: number;
  year?: number;
  size?: number;
  contentType?: string;
  suffix?: string;
  duration?: number;
  bitRate?: number;
  path?: string;
  coverArt?: string;
}

/** The `subsonic-response` envelope shape (only the fields we read). */
interface Envelope {
  status?: string;
  version?: string;
  error?: { code?: number; message?: string };
  artists?: { index?: Array<{ name?: string; artist?: SubsonicArtistRef[] }> };
  artist?: { id?: string; name?: string; album?: SubsonicAlbumRef[] };
  album?: { id?: string; name?: string; artist?: string; song?: SubsonicSong[] };
}

export class SubsonicClient {
  private static instance: SubsonicClient | null = null;

  static getInstance(): SubsonicClient {
    if (!SubsonicClient.instance) {
      SubsonicClient.instance = new SubsonicClient();
    }
    return SubsonicClient.instance;
  }

  /**
   * The signed-in Discord display name if a valid web session exists, else
   * `null`. Used to decide whether to run in "server library" mode (web) or
   * fall back to the local File System Access scan (Tauri desktop / no auth).
   */
  static async getSessionUser(): Promise<string | null> {
    try {
      const r = await fetch('/auth/me', { credentials: 'same-origin' });
      if (!r.ok) return null;
      const data = (await r.json()) as { name?: string };
      return typeof data.name === 'string' ? data.name : null;
    } catch {
      return null;
    }
  }

  /** Absolute cover-art URL for an `<img src>` (server returns raw bytes). */
  coverArtUrl(id: string): string {
    return `${REST}/getCoverArt.view?id=${encodeURIComponent(id)}`;
  }

  /** Absolute stream URL for an `<audio src>` (server honours Range). */
  streamUrl(id: string): string {
    return `${REST}/stream.view?id=${encodeURIComponent(id)}`;
  }

  /** All artists (flattened across the alphabetic index buckets). */
  async getArtists(): Promise<SubsonicArtistRef[]> {
    const env = await this.call('getArtists', {});
    const index = env.artists?.index ?? [];
    return index.flatMap((bucket) => bucket.artist ?? []);
  }

  /** Albums for one artist. */
  async getArtist(id: string): Promise<SubsonicAlbumRef[]> {
    const env = await this.call('getArtist', { id });
    return env.artist?.album ?? [];
  }

  /** Songs for one album, plus the album's artist (for `albumArtist`). */
  async getAlbum(id: string): Promise<{ artist: string | undefined; songs: SubsonicSong[] }> {
    const env = await this.call('getAlbum', { id });
    return { artist: env.album?.artist, songs: env.album?.song ?? [] };
  }

  // ---------------------------------------------------------------------------

  private async call(view: string, params: Record<string, string>): Promise<Envelope> {
    const qs = new URLSearchParams({ ...params, f: 'json' }).toString();
    const res = await fetch(`${REST}/${view}.view?${qs}`, {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      throw new Error(`${view}: HTTP ${res.status}`);
    }
    const json = (await res.json()) as { 'subsonic-response'?: Envelope };
    const env = json['subsonic-response'];
    if (!env || env.status !== 'ok') {
      throw new Error(env?.error?.message ?? `${view}: subsonic error`);
    }
    return env;
  }
}
