// `getMusicDirectory` handler.
//
// Spec: https://subsonic.org/pages/api.jsp#getMusicDirectory
//
// Request: `GET /rest/getMusicDirectory.view?id=<folder-id>`
// Response: `{ "directory": { "id", "name", "child": [...] } }`
//
// PR-3 ships the minimum viable implementation: only the root folder is
// addressable. Clients that want artists should use `getArtists.view` /
// `getArtist.view`; this endpoint exists for clients (e.g. Symfonium's
// "Files" tab) that probe the directory tree directly.
//
// Child shape:
//   * `artist` entries → children with `isDir:true`, no playable fields
//   * `album` entries  → children with `isDir:true`, songs counted
//   * `track` entries  → children with `isDir:false`, full track info
//
// The root folder id is `"root"` (a literal string).

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::library::LibraryCache;
use crate::subsonic::error::SubsonicError;
use crate::subsonic::response::{err, ok};
use crate::subsonic::state::AppState;

const ROOT_FOLDER_ID: &str = "root";

/// Returns true if the given id refers to the root library folder.
///
/// Subsonic clients probe `getMusicDirectory` with whatever id `getMusicFolders`
/// returned (an integer like `1`), but the literal string `"root"` is also
/// commonly used. We accept both — and any integer — as the root folder so
/// real clients don't hit a code-70 dead end on the first request.
fn is_root_folder_id(id: &str) -> bool {
    id == ROOT_FOLDER_ID || id.parse::<u32>().is_ok()
}

#[derive(Debug, Deserialize)]
pub struct GetMusicDirectoryParams {
    pub id: Option<String>,
}

/// `GET /rest/getMusicDirectory.view`
pub async fn get_music_directory(
    State(state): State<AppState>,
    Query(params): Query<GetMusicDirectoryParams>,
) -> Json<Value> {
    let id = match params.id.as_deref() {
        Some(id) if !id.is_empty() => id,
        _ => return err(&SubsonicError::missing_parameter("id")),
    };

    if !is_root_folder_id(id) {
        return err(&SubsonicError::data_not_found("directory"));
    }

    let library = state.library.load();

    // One child per artist (as a directory), then one child per album
    // (as a directory containing its tracks), then tracks at the root
    // whose album-artist is "Unknown Artist". This is a flat-but-walkable
    // layout most Subsonic clients handle.
    let mut children: Vec<Value> = Vec::with_capacity(
        library.artists.len() + library.albums.len() + 4,
    );

    // Artists as directories.
    let mut artists: Vec<&crate::library::Artist> = library.artists.values().collect();
    artists.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    for artist in artists {
        children.push(json!({
            "id": artist.id,
            "parent": ROOT_FOLDER_ID,
            "name": artist.name,
            "isDir": true,
            "title": artist.name,
        }));
    }

    // Albums as directories (already keyed by (artist, album)).
    let mut albums: Vec<&crate::library::Album> = library.albums.values().collect();
    albums.sort_by(|a, b| {
        a.artist
            .to_lowercase()
            .cmp(&b.artist.to_lowercase())
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    for album in albums {
        let cover_art = album
            .cover_art_id
            .clone()
            .unwrap_or_else(|| format!("al-{}", album.id));
        let song_count = album.track_ids.len() as u32;
        let duration = library.album_duration(album);
        children.push(json!({
            "id": album.id,
            "parent": ROOT_FOLDER_ID,
            "name": format!("{} - {}", album.artist, album.name),
            "isDir": true,
            "title": album.name,
            "album": album.name,
            "artist": album.artist,
            "artistId": LibraryCache::artist_id(&album.artist),
            "coverArt": cover_art,
            "songCount": song_count,
            "duration": duration,
        }));
    }

    // Tracks at root whose artist is "Unknown Artist" — keep them visible
    // even though they have no artist directory.
    let mut root_tracks: Vec<&crate::library::Track> = library
        .tracks
        .values()
        .filter(|t| t.artist == "Unknown Artist")
        .collect();
    root_tracks.sort_by(|a, b| a.title.to_lowercase().cmp(&b.title.to_lowercase()));
    for track in root_tracks {
        let cover_art = track
            .cover_art_id
            .clone()
            .unwrap_or_else(|| format!("tr-{}", &track.id[3..]));
        let mut song = json!({
            "id": track.id,
            "parent": ROOT_FOLDER_ID,
            "isDir": false,
            "title": track.title,
            "album": track.album,
            "artist": track.artist,
            "track": track.track_number.unwrap_or(0),
            "year": track.year.unwrap_or(0),
            "size": track.size_bytes,
            "contentType": track.content_type,
            "suffix": track.suffix,
            "duration": track.duration_secs,
            "bitRate": track.bitrate,
            "path": track.path.to_string_lossy(),
            "coverArt": cover_art,
            "type": "music",
        });
        if let Some(genre) = &track.genre {
            song["genre"] = json!(genre);
        }
        children.push(song);
    }

    let payload = json!({
        "directory": {
            "id": ROOT_FOLDER_ID,
            "name": "Library",
            "parent": "",
            "child": children,
        }
    });
    ok(payload)
}