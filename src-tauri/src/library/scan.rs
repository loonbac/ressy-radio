// Library scanner.
//
// Walks a directory, parses FLAC/MP3/OGG/Opus/M4A/WAV files via `lofty`,
// and populates a `LibraryCache`. PR-3 ships a minimal implementation:
//   * Best-effort scan (one bad file doesn't kill the whole scan)
//   * JSON cache at `~/.config/musica/library_cache.json` (atomic write
//     via tmp + rename). Re-scan if the file is older than 1 hour, the
//     library root has changed, or the file count differs.
//   * Hidden files (`.foo`) and symlinks to directories are skipped to
//     avoid recursing into `node_modules` / `.git` style traps.
//
// We deliberately don't pull `lofty`'s format-feature flags — the default
// features cover FLAC/MP3/OGG/Opus/M4A/WAV (the formats the design spec
// lists for the PR-3 MVP).

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use lofty::file::AudioFile;
use lofty::file::TaggedFileExt;
use lofty::tag::Accessor;
use serde::{Deserialize, Serialize};
use walkdir::WalkDir;

use crate::library::types::{Album, Artist, LibraryCache, Track};

/// File extensions we recognise. Anything else is ignored silently —
/// no need to spam the log for every `.DS_Store` / `.txt`.
const SUPPORTED_SUFFIXES: &[&str] = &["flac", "mp3", "ogg", "opus", "m4a", "wav"];

/// How old the on-disk cache is allowed to get before we force a rescan.
const CACHE_MAX_AGE_SECS: u64 = 60 * 60;

/// Errors that can arise while scanning. Most failures are soft (logged
/// and skipped); this enum covers the hard failures.
#[derive(Debug, thiserror::Error)]
pub enum ScanError {
    #[error("library root does not exist: {0}")]
    RootNotFound(PathBuf),
    #[error("io error walking library: {0}")]
    Io(#[from] std::io::Error),
    #[error("could not serialise cache: {0}")]
    CacheWrite(String),
}

/// On-disk representation of the cache. Mirrors `LibraryCache` but uses
/// types serde can handle directly (no PathBuf → we keep them as strings).
#[derive(Debug, Clone, Serialize, Deserialize)]
struct CacheFile {
    version: u32,
    scanned_at: u64,
    root: Option<PathBuf>,
    file_count: u64,
    tracks: Vec<TrackFile>,
    albums: Vec<AlbumFile>,
    artists: Vec<ArtistFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct TrackFile {
    id: String,
    path: PathBuf,
    title: String,
    artist: String,
    album: String,
    genre: Option<String>,
    year: Option<u32>,
    duration_secs: u32,
    bitrate: u32,
    size_bytes: u64,
    suffix: String,
    content_type: String,
    cover_art_id: Option<String>,
    track_number: Option<u32>,
    disc_number: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct AlbumFile {
    id: String,
    name: String,
    artist: String,
    year: Option<u32>,
    track_ids: Vec<String>,
    cover_art_id: Option<String>,
    genre: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArtistFile {
    id: String,
    name: String,
    album_ids: Vec<String>,
}

const CACHE_VERSION: u32 = 1;

impl From<&Track> for TrackFile {
    fn from(t: &Track) -> Self {
        Self {
            id: t.id.clone(),
            path: t.path.clone(),
            title: t.title.clone(),
            artist: t.artist.clone(),
            album: t.album.clone(),
            genre: t.genre.clone(),
            year: t.year,
            duration_secs: t.duration_secs,
            bitrate: t.bitrate,
            size_bytes: t.size_bytes,
            suffix: t.suffix.clone(),
            content_type: t.content_type.clone(),
            cover_art_id: t.cover_art_id.clone(),
            track_number: t.track_number,
            disc_number: t.disc_number,
        }
    }
}

impl From<TrackFile> for Track {
    fn from(t: TrackFile) -> Self {
        Self {
            id: t.id,
            path: t.path,
            title: t.title,
            artist: t.artist,
            album: t.album,
            genre: t.genre,
            year: t.year,
            duration_secs: t.duration_secs,
            bitrate: t.bitrate,
            size_bytes: t.size_bytes,
            suffix: t.suffix,
            content_type: t.content_type,
            cover_art_id: t.cover_art_id,
            track_number: t.track_number,
            disc_number: t.disc_number,
        }
    }
}

impl From<&Album> for AlbumFile {
    fn from(a: &Album) -> Self {
        Self {
            id: a.id.clone(),
            name: a.name.clone(),
            artist: a.artist.clone(),
            year: a.year,
            track_ids: a.track_ids.clone(),
            cover_art_id: a.cover_art_id.clone(),
            genre: a.genre.clone(),
        }
    }
}

impl From<AlbumFile> for Album {
    fn from(a: AlbumFile) -> Self {
        Self {
            id: a.id,
            name: a.name,
            artist: a.artist,
            year: a.year,
            track_ids: a.track_ids,
            cover_art_id: a.cover_art_id,
            genre: a.genre,
        }
    }
}

impl From<&Artist> for ArtistFile {
    fn from(a: &Artist) -> Self {
        Self {
            id: a.id.clone(),
            name: a.name.clone(),
            album_ids: a.album_ids.clone(),
        }
    }
}

impl From<ArtistFile> for Artist {
    fn from(a: ArtistFile) -> Self {
        Self {
            id: a.id,
            name: a.name,
            album_ids: a.album_ids,
        }
    }
}

/// Path to the on-disk cache file. Centralised so tests can stub via env
/// if needed; today it just lives under the platform config dir.
pub fn cache_path() -> Option<PathBuf> {
    dirs::config_dir().map(|p| p.join("musica").join("library_cache.json"))
}

/// Walk `root` and return a freshly-built `LibraryCache`. Used by
/// `load_or_scan` and by tests.
pub fn scan_library(root: &Path) -> Result<LibraryCache, ScanError> {
    scan_library_with_callback(root, |_| {})
}

/// Walk `root` and return a freshly-built `LibraryCache`, invoking
/// `on_track` for each successfully parsed track. PR-7 uses the
/// callback to emit `analysis:enqueue` Tauri events so the background
/// queue can pick up every file the scanner discovers (the production
/// analysis surface is wired in `lib.rs::spawn_subsonic`).
pub fn scan_library_with_callback<F>(root: &Path, mut on_track: F) -> Result<LibraryCache, ScanError>
where
    F: FnMut(&Track),
{
    if !root.exists() {
        return Err(ScanError::RootNotFound(root.to_path_buf()));
    }

    let mut cache = LibraryCache::new();
    cache.root = Some(root.to_path_buf());

    for entry in WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| !is_hidden(e.path()))
    {
        let entry = match entry {
            Ok(e) => e,
            Err(err) => {
                tracing::warn!("walk error: {}", err);
                continue;
            }
        };
        if !entry.file_type().is_file() {
            continue;
        }
        let path = entry.path();
        let suffix = match path.extension().and_then(|e| e.to_str()) {
            Some(s) => s.to_ascii_lowercase(),
            None => continue,
        };
        if !SUPPORTED_SUFFIXES.contains(&suffix.as_str()) {
            continue;
        }
        match parse_track(path) {
            Ok(track) => {
                on_track(&track);
                insert_track(&mut cache, track);
            }
            Err(err) => {
                tracing::warn!("failed to parse {}: {}", path.display(), err);
            }
        }
    }

    cache.scanned_at = now_secs();
    Ok(cache)
}

/// Load the cache from disk if it's fresh enough, otherwise rescan and
/// persist the new cache. An empty / missing / corrupt cache forces a
/// full rescan.
pub fn load_or_scan(root: &Path) -> LibraryCache {
    load_or_scan_with_callback(root, |_| {})
}

/// Same as `load_or_scan` but invokes `on_track` for every successfully
/// parsed track when a rescan is required. PR-7 uses the callback to
/// emit `analysis:enqueue` events; tests can pass a no-op closure.
pub fn load_or_scan_with_callback<F>(root: &Path, on_track: F) -> LibraryCache
where
    F: FnMut(&Track),
{
    let path = cache_path();
    let file_count_now = count_audio_files(root);

    if let Some(path) = path.as_ref() {
        if let Some(cache) = try_load_cache(path, root, file_count_now) {
            return cache;
        }
    }

    // Fallback: full scan + persist.
    let cache = match scan_library_with_callback(root, on_track) {
        Ok(c) => c,
        Err(err) => {
            tracing::warn!("library scan failed: {}; serving empty cache", err);
            return LibraryCache {
                root: Some(root.to_path_buf()),
                scanned_at: now_secs(),
                file_count: 0,
                ..LibraryCache::default()
            };
        }
    };

    if let Err(err) = write_cache(&cache) {
        tracing::warn!("could not persist library cache: {}", err);
    }
    cache
}

fn try_load_cache(
    path: &Path,
    root: &Path,
    file_count_now: u64,
) -> Option<LibraryCache> {
    let metadata = fs::metadata(path).ok()?;
    let modified = metadata.modified().ok()?;
    let age = SystemTime::now()
        .duration_since(modified)
        .map(|d| d.as_secs())
        .unwrap_or(u64::MAX);
    if age > CACHE_MAX_AGE_SECS {
        tracing::debug!("library cache stale ({}s old); rescan", age);
        return None;
    }

    let raw = fs::read_to_string(path)
        .map_err(|e| tracing::warn!("cache read failed: {}", e))
        .ok()?;
    let file: CacheFile = match serde_json::from_str(&raw) {
        Ok(f) => f,
        Err(err) => {
            tracing::warn!("cache parse failed: {}", err);
            return None;
        }
    };

    if file.version != CACHE_VERSION {
        tracing::debug!("library cache version mismatch; rescan");
        return None;
    }
    if file.root.as_deref() != Some(root) {
        tracing::debug!("library cache root changed; rescan");
        return None;
    }
    if file.file_count != file_count_now {
        tracing::debug!(
            "library cache file count drift ({} -> {}); rescan",
            file.file_count,
            file_count_now
        );
        return None;
    }

    Some(file.into_cache())
}

impl CacheFile {
    fn into_cache(self) -> LibraryCache {
        let mut tracks = HashMap::with_capacity(self.tracks.len());
        for t in self.tracks {
            tracks.insert(t.id.clone(), t.into());
        }
        let mut albums = HashMap::with_capacity(self.albums.len());
        for a in self.albums {
            albums.insert(a.id.clone(), a.into());
        }
        let mut artists = HashMap::with_capacity(self.artists.len());
        for a in self.artists {
            artists.insert(a.id.clone(), a.into());
        }
        LibraryCache {
            artists,
            albums,
            tracks,
            scanned_at: self.scanned_at,
            root: self.root,
            file_count: self.file_count,
        }
    }
}

fn write_cache(cache: &LibraryCache) -> Result<(), ScanError> {
    let path = cache_path().ok_or_else(|| {
        ScanError::CacheWrite("no config dir available".to_string())
    })?;
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let file = CacheFile {
        version: CACHE_VERSION,
        scanned_at: cache.scanned_at,
        root: cache.root.clone(),
        file_count: cache.file_count,
        tracks: cache.tracks.values().map(TrackFile::from).collect(),
        albums: cache.albums.values().map(AlbumFile::from).collect(),
        artists: cache.artists.values().map(ArtistFile::from).collect(),
    };
    let serialised = serde_json::to_string_pretty(&file)
        .map_err(|e| ScanError::CacheWrite(e.to_string()))?;

    // Atomic write: tmp + rename. Avoids leaving a half-written file if
    // we crash mid-write.
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, serialised).map_err(|e| ScanError::CacheWrite(e.to_string()))?;
    fs::rename(&tmp, &path).map_err(|e| ScanError::CacheWrite(e.to_string()))?;
    Ok(())
}

fn count_audio_files(root: &Path) -> u64 {
    if !root.exists() {
        return 0;
    }
    WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| !is_hidden(e.path()))
        .filter_map(Result::ok)
        .filter(|e| e.file_type().is_file())
        .filter(|e| {
            e.path()
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| SUPPORTED_SUFFIXES.contains(&s.to_ascii_lowercase().as_str()))
                .unwrap_or(false)
        })
        .count() as u64
}

fn is_hidden(path: &Path) -> bool {
    path.file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.starts_with('.'))
        .unwrap_or(false)
}

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn insert_track(cache: &mut LibraryCache, track: Track) {
    let artist_name = track.artist.clone();
    let album_name = track.album.clone();
    let track_id = track.id.clone();

    let artist_id = LibraryCache::artist_id(&artist_name);
    let album_id = LibraryCache::album_id(&artist_name, &album_name);

    // Album cover = first track that has an embedded picture.
    let track_cover = track.cover_art_id.clone();

    // Insert / update track.
    cache.tracks.insert(track_id.clone(), track);

    // Album.
    let album = cache
        .albums
        .entry(album_id.clone())
        .or_insert_with(|| Album {
            id: album_id.clone(),
            name: album_name,
            artist: artist_name.clone(),
            year: None,
            track_ids: Vec::new(),
            cover_art_id: None,
            genre: None,
        });
    if !album.track_ids.contains(&track_id) {
        album.track_ids.push(track_id.clone());
    }
    if album.cover_art_id.is_none() && track_cover.is_some() {
        album.cover_art_id = track_cover;
    }

    // Artist.
    let artist = cache
        .artists
        .entry(artist_id.clone())
        .or_insert_with(|| Artist {
            id: artist_id.clone(),
            name: artist_name,
            album_ids: Vec::new(),
        });
    if !artist.album_ids.contains(&album_id) {
        artist.album_ids.push(album_id);
    }

    cache.file_count = cache.tracks.len() as u64;
}

fn parse_track(path: &Path) -> Result<Track, String> {
    let tagged = lofty::read_from_path(path).map_err(|e| e.to_string())?;
    let props = tagged.properties();
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag());

    let suffix = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let content_type = content_type_for_suffix(&suffix).to_string();

    let metadata = fs::metadata(path).map_err(|e| e.to_string())?;
    let size_bytes = metadata.len();

    // Defaults if a tag is missing or partial.
    let fallback_title = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled")
        .to_string();

    let title = tag
        .and_then(|t| t.title().map(|s| s.into_owned()))
        .unwrap_or(fallback_title);
    let artist = tag
        .and_then(|t| t.artist().map(|s| s.into_owned()))
        .unwrap_or_else(|| "Unknown Artist".to_string());
    let album = tag
        .and_then(|t| t.album().map(|s| s.into_owned()))
        .unwrap_or_else(|| "Unknown Album".to_string());
    let genre = tag.and_then(|t| t.genre().map(|s| s.into_owned()));
    let year = tag.and_then(|t| t.year());
    let track_number = tag.and_then(|t| t.track());
    let disc_number = tag.and_then(|t| t.disk());
    let duration_secs = props.duration().as_secs() as u32;
    let bitrate = props
        .audio_bitrate()
        .or_else(|| props.overall_bitrate())
        .unwrap_or(0);

    let id = LibraryCache::track_id(&path.to_path_buf());
    let has_art = tag.map(|t| !t.pictures().is_empty()).unwrap_or(false);
    let cover_art_id = if has_art {
        Some(format!("tr-{}", &id[3..]))
    } else {
        None
    };

    Ok(Track {
        id,
        path: path.to_path_buf(),
        title,
        artist,
        album,
        genre,
        year,
        duration_secs,
        bitrate,
        size_bytes,
        suffix,
        content_type,
        cover_art_id,
        track_number,
        disc_number,
    })
}

fn content_type_for_suffix(suffix: &str) -> &'static str {
    match suffix {
        "flac" => "audio/flac",
        "mp3" => "audio/mpeg",
        "ogg" => "audio/ogg",
        "opus" => "audio/ogg",
        "m4a" => "audio/mp4",
        "wav" => "audio/wav",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scan_root_not_found_returns_error() {
        let result = scan_library(Path::new("/this/path/should/never/exist/here"));
        assert!(matches!(result, Err(ScanError::RootNotFound(_))));
    }

    #[test]
    fn empty_directory_yields_empty_cache() {
        let dir = tempfile::tempdir().unwrap();
        let cache = scan_library(dir.path()).unwrap();
        assert_eq!(cache.tracks.len(), 0);
        assert_eq!(cache.albums.len(), 0);
        assert_eq!(cache.artists.len(), 0);
        assert_eq!(cache.file_count, 0);
    }

    #[test]
    fn unsupported_suffix_is_skipped() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("readme.txt"), "not audio").unwrap();
        fs::write(dir.path().join("cover.jpg"), b"\xff\xd8\xff").unwrap();
        let cache = scan_library(dir.path()).unwrap();
        assert_eq!(cache.tracks.len(), 0);
    }

    #[test]
    fn hidden_files_are_skipped() {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(".hidden")).unwrap();
        fs::write(dir.path().join(".hidden").join("track.flac"), b"fake").unwrap();
        let cache = scan_library(dir.path()).unwrap();
        assert_eq!(cache.tracks.len(), 0);
    }

    #[test]
    fn content_type_lookup_handles_known_suffixes() {
        assert_eq!(content_type_for_suffix("flac"), "audio/flac");
        assert_eq!(content_type_for_suffix("mp3"), "audio/mpeg");
        assert_eq!(content_type_for_suffix("opus"), "audio/ogg");
        assert_eq!(content_type_for_suffix("unknown"), "application/octet-stream");
    }

    #[test]
    fn insert_track_creates_artist_and_album() {
        let mut cache = LibraryCache::new();
        let track = Track {
            id: "tr-aaaaa".into(),
            path: PathBuf::from("/music/x.flac"),
            title: "X".into(),
            artist: "Pink Floyd".into(),
            album: "The Wall".into(),
            genre: Some("Rock".into()),
            year: Some(1979),
            duration_secs: 100,
            bitrate: 900,
            size_bytes: 1024,
            suffix: "flac".into(),
            content_type: "audio/flac".into(),
            cover_art_id: None,
            track_number: Some(1),
            disc_number: None,
        };
        insert_track(&mut cache, track.clone());

        let artist_id = LibraryCache::artist_id("Pink Floyd");
        let album_id = LibraryCache::album_id("Pink Floyd", "The Wall");
        assert!(cache.artists.contains_key(&artist_id));
        assert!(cache.albums.contains_key(&album_id));
        assert!(cache.tracks.contains_key(&track.id));
    }

    #[test]
    fn second_track_same_album_extends_album_only() {
        let mut cache = LibraryCache::new();
        let mut t1 = sample_track("tr-1", "Pink Floyd", "The Wall");
        let t2 = sample_track("tr-2", "Pink Floyd", "The Wall");
        t1.cover_art_id = Some(format!("tr-{}", &t1.id[3..]));
        insert_track(&mut cache, t1);
        insert_track(&mut cache, t2);

        let album_id = LibraryCache::album_id("Pink Floyd", "The Wall");
        let album = &cache.albums[&album_id];
        assert_eq!(album.track_ids.len(), 2);
        assert!(album.cover_art_id.is_some());

        let artist_id = LibraryCache::artist_id("Pink Floyd");
        assert_eq!(cache.artists[&artist_id].album_ids.len(), 1);
    }

    fn sample_track(id: &str, artist: &str, album: &str) -> Track {
        Track {
            id: id.into(),
            path: PathBuf::from(format!("/{artist}/{album}/{id}.flac")),
            title: id.into(),
            artist: artist.into(),
            album: album.into(),
            genre: None,
            year: None,
            duration_secs: 1,
            bitrate: 0,
            size_bytes: 0,
            suffix: "flac".into(),
            content_type: "audio/flac".into(),
            cover_art_id: None,
            track_number: None,
            disc_number: None,
        }
    }
}