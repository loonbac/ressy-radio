// `getAlbum` handler.
//
// Spec: https://subsonic.org/pages/api.jsp#getAlbum
//
// Request: `GET /rest/getAlbum.view?id=<album-id>`
// Response: `{ "album": { "id", "name", "songCount", "duration",
//                         "song": [ { id, parent, title, album, artist,
//                                     track, year, size, contentType,
//                                     suffix, duration, bitRate, path,
//                                     coverArt }, ... ] } }`
//
// Returns Subsonic code 70 if the album id isn't in the library cache.

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::library::LibraryCache;
use crate::subsonic::error::SubsonicError;
use crate::subsonic::response::{err, ok};
use crate::subsonic::state::AppState;

#[derive(Debug, Deserialize)]
pub struct GetAlbumParams {
    pub id: Option<String>,
}

/// `GET /rest/getAlbum.view`
pub async fn get_album(
    State(state): State<AppState>,
    Query(params): Query<GetAlbumParams>,
) -> Json<Value> {
    let id = match params.id.as_deref() {
        Some(id) if !id.is_empty() => id,
        _ => return err(&SubsonicError::missing_parameter("id")),
    };

    let library = state.library.load();
    let album = match library.album(id) {
        Some(a) => a,
        None => return err(&SubsonicError::data_not_found("album")),
    };

    let album_id = album.id.clone();
    let artist_id = LibraryCache::artist_id(&album.artist);
    let duration = library.album_duration(album);
    let song_count = album.track_ids.len() as u32;

    let cover_art = album
        .cover_art_id
        .clone()
        .unwrap_or_else(|| format!("al-{}", album_id));

    // Project each track into the Subsonic `song` shape. The spec wants
    // every client-visible field populated even when empty (`0` / `""`).
    let mut songs: Vec<Value> = Vec::with_capacity(album.track_ids.len());
    for track_id in &album.track_ids {
        if let Some(track) = library.track(track_id) {
            let track_cover = track
                .cover_art_id
                .clone()
                .unwrap_or_else(|| cover_art.clone());
            let mut song = json!({
                "id": track.id,
                "parent": album_id,
                "isDir": false,
                "title": track.title,
                "album": track.album,
                "artist": track.artist,
                "albumId": LibraryCache::album_id(&track.artist, &track.album),
                "artistId": LibraryCache::artist_id(&track.artist),
                "track": track.track_number.unwrap_or(0),
                "discNumber": track.disc_number.unwrap_or(1),
                "year": track.year.unwrap_or(0),
                "size": track.size_bytes,
                "contentType": track.content_type,
                "suffix": track.suffix,
                "duration": track.duration_secs,
                "bitRate": track.bitrate,
                "path": track.path.to_string_lossy(),
                "coverArt": track_cover,
                "type": "music",
            });
            if let Some(genre) = &track.genre {
                song["genre"] = json!(genre);
            }
            songs.push(song);
        }
    }

    let mut album_json = json!({
        "id": album_id,
        "name": album.name,
        "title": album.name,
        "artist": album.artist,
        "artistId": artist_id,
        "coverArt": cover_art,
        "songCount": song_count,
        "duration": duration,
        "isDir": true,
        "parent": "root",
        "song": songs,
    });
    if let Some(year) = album.year {
        album_json["year"] = json!(year);
    }
    if let Some(genre) = &album.genre {
        album_json["genre"] = json!(genre);
    }

    ok(json!({ "album": album_json }))
}