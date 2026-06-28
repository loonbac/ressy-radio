// Library cache types — read-side data model for the Subsonic server.
//
// PR-3 introduces an in-memory cache populated by `library::scan` (called
// once at startup). The cache is `Arc`-shared via `AppState` so handlers
// can read it concurrently without locking the whole structure; the
// per-entry `RwLock` is overkill for PR-3 since we only mutate at
// startup and read on every request.
//
// ID strategy (stable across rescans within a single library_root):
//   * `Artist.id`  = "ar-<sanitized name>"
//   * `Album.id`   = "al-<sanitized artist>::<sanitized album>"
//   * `Track.id`   = "tr-<hex hash of absolute path>"
//
// Cover-art IDs follow the Subsonic convention used by the spec:
//   * `ar-<id>`  → artist thumbnail (none in PR-3)
//   * `al-<id>`  → album cover (embedded picture, if any)
//   * `tr-<id>`  → track cover (falls back to album cover)

use std::collections::HashMap;
use std::path::PathBuf;

/// A single audio file with parsed metadata.
#[derive(Debug, Clone)]
pub struct Track {
    pub id: String,
    pub path: PathBuf,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub genre: Option<String>,
    pub year: Option<u32>,
    pub duration_secs: u32,
    pub bitrate: u32,
    pub size_bytes: u64,
    pub suffix: String,
    pub content_type: String,
    pub cover_art_id: Option<String>,
    /// Track number / disc number within the album, if known.
    pub track_number: Option<u32>,
    pub disc_number: Option<u32>,
}

/// An album (groups tracks by `artist + album name`).
#[derive(Debug, Clone)]
pub struct Album {
    pub id: String,
    pub name: String,
    pub artist: String,
    pub year: Option<u32>,
    pub track_ids: Vec<String>,
    pub cover_art_id: Option<String>,
    pub genre: Option<String>,
}

/// An artist (groups albums by artist name).
#[derive(Debug, Clone)]
pub struct Artist {
    pub id: String,
    pub name: String,
    pub album_ids: Vec<String>,
}

/// In-memory library cache. Read-heavy: handlers should hold an `Arc` to
/// this and clone fields they need rather than taking `&mut`.
#[derive(Debug, Clone, Default)]
pub struct LibraryCache {
    pub artists: HashMap<String, Artist>,
    pub albums: HashMap<String, Album>,
    pub tracks: HashMap<String, Track>,
    pub scanned_at: u64,
    /// Root directory the cache was scanned from. Lets us re-scan when
    /// the config file changes between launches.
    pub root: Option<PathBuf>,
    /// Number of audio files we successfully indexed.
    pub file_count: u64,
}

impl LibraryCache {
    /// Construct an empty cache.
    pub fn new() -> Self {
        Self::default()
    }

    /// Look up a track by id. Returns `None` if not found.
    pub fn track(&self, id: &str) -> Option<&Track> {
        self.tracks.get(id)
    }

    /// Look up an album by id.
    pub fn album(&self, id: &str) -> Option<&Album> {
        self.albums.get(id)
    }

    /// Look up an artist by id.
    pub fn artist(&self, id: &str) -> Option<&Artist> {
        self.artists.get(id)
    }

    /// Sum of durations across all tracks (seconds). Used for the
    /// `getAlbum.duration` and similar aggregate fields.
    pub fn album_duration(&self, album: &Album) -> u32 {
        album
            .track_ids
            .iter()
            .filter_map(|tid| self.tracks.get(tid))
            .map(|t| t.duration_secs)
            .sum()
    }

    /// Empty cache (used in tests and when library_root doesn't exist).
    pub fn empty() -> Self {
        Self::default()
    }

    /// Build an artist id from a free-form name. Collapses non-alphanumeric
    /// runs into single dashes, lowercases, and prefixes `ar-`.
    pub fn artist_id(name: &str) -> String {
        format!("ar-{}", slugify(name))
    }

    /// Build an album id from artist + album. Same slug rule; deterministic
    /// per (artist, album) tuple so rescans keep the same ids.
    pub fn album_id(artist: &str, album: &str) -> String {
        format!("al-{}::{}", slugify(artist), slugify(album))
    }

    /// Hash a track path into a short, stable id. We use a tiny djb2 hash
    /// (no external crypto crate needed) — collisions on a single library
    /// are vanishingly unlikely and would just dedupe to one track.
    pub fn track_id(path: &PathBuf) -> String {
        let mut hash: u64 = 5381;
        for byte in path.to_string_lossy().as_bytes() {
            hash = hash.wrapping_mul(33).wrapping_add(u64::from(*byte));
        }
        format!("tr-{:016x}", hash)
    }
}

/// Lowercase, collapse non-alphanumerics to `-`, trim leading/trailing
/// dashes. Empty input becomes `"unknown"` so ids are never blank.
pub fn slugify(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut prev_dash = true;
    for ch in input.chars() {
        if ch.is_alphanumeric() {
            for low in ch.to_lowercase() {
                out.push(low);
            }
            prev_dash = false;
        } else if !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "unknown".to_string()
    } else {
        trimmed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugify_collapses_runs_and_lowercases() {
        assert_eq!(slugify("Pink Floyd"), "pink-floyd");
        assert_eq!(slugify("  AC/DC  "), "ac-dc");
        // Non-ASCII letters are lowercased but not stripped — good enough
        // for an id; collisions would only happen if two artists share
        // near-identical names.
        assert_eq!(slugify("Sigur_Rós"), "sigur-rós");
    }

    #[test]
    fn slugify_empty_falls_back_to_unknown() {
        assert_eq!(slugify(""), "unknown");
        assert_eq!(slugify("---"), "unknown");
    }

    #[test]
    fn ids_are_stable_for_same_inputs() {
        assert_eq!(
            LibraryCache::artist_id("Pink Floyd"),
            LibraryCache::artist_id("Pink Floyd")
        );
        assert_eq!(
            LibraryCache::album_id("Pink Floyd", "The Wall"),
            LibraryCache::album_id("Pink Floyd", "The Wall")
        );
    }

    #[test]
    fn track_id_is_deterministic_and_hex_shaped() {
        let id1 = LibraryCache::track_id(&PathBuf::from("/music/a.flac"));
        let id2 = LibraryCache::track_id(&PathBuf::from("/music/a.flac"));
        assert_eq!(id1, id2);
        assert!(id1.starts_with("tr-"));
        assert_eq!(id1.len(), 3 + 16);
    }

    #[test]
    fn different_paths_yield_different_track_ids() {
        let a = LibraryCache::track_id(&PathBuf::from("/music/a.flac"));
        let b = LibraryCache::track_id(&PathBuf::from("/music/b.flac"));
        assert_ne!(a, b);
    }
}