// `getSong` handler.
//
// Spec: https://subsonic.org/pages/api.jsp#getSong
//
// Request: `GET /rest/getSong.view?id=<track-id>`
// Response: `{ "song": { id, parent, title, album, artist, track, year,
//                       size, contentType, suffix, duration, bitRate,
//                       path, coverArt } }`
//
// Implementation note: `getSong` is effectively the song projection of
// `getAlbum` for a single track. We deliberately do NOT re-parse the
// file — we use the already-populated `Track` in the `LibraryCache`
// (the scan.rs path already extracted metadata at startup). The
// `LibraryCache::track_id(...)` slug and `LibraryCache::album_id(...)`
// slug are deterministic so clients can compute sibling ids.

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::library::LibraryCache;
use crate::subsonic::error::SubsonicError;
use crate::subsonic::response::{err, ok};
use crate::subsonic::state::AppState;

#[derive(Debug, Deserialize)]
pub struct GetSongParams {
    pub id: Option<String>,
}

/// `GET /rest/getSong.view`
pub async fn get_song(
    State(state): State<AppState>,
    Query(params): Query<GetSongParams>,
) -> Json<Value> {
    let id = match params.id.as_deref() {
        Some(id) if !id.is_empty() => id,
        _ => return err(&SubsonicError::missing_parameter("id")),
    };

    let library = state.library.load();
    let track = match library.track(id) {
        Some(t) => t,
        None => return err(&SubsonicError::data_not_found("song")),
    };

    let album_id = LibraryCache::album_id(&track.artist, &track.album);
    let cover_art = track
        .cover_art_id
        .clone()
        .unwrap_or_else(|| format!("al-{}", &album_id[3..]));

    let mut song = json!({
        "id": track.id,
        "parent": album_id,
        "isDir": false,
        "title": track.title,
        "album": track.album,
        "artist": track.artist,
        "albumId": album_id,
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
        "coverArt": cover_art,
        "type": "music",
    });
    if let Some(genre) = &track.genre {
        song["genre"] = json!(genre);
    }

    ok(json!({ "song": song }))
}