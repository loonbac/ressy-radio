// `getArtist` handler.
//
// Spec: https://subsonic.org/pages/api.jsp#getArtist
//
// Request: `GET /rest/getArtist.view?id=<artist-id>`
// Response: `{ "artist": { "id", "name", "albumCount", "album": [...] } }`
//
// Returns Subsonic code 70 (`DataNotFound`) if the artist id isn't in the
// library cache, or code 10 (`MissingParameter`) if `id` isn't provided.

use axum::extract::{Query, State};
use axum::Json;
use serde::Deserialize;
use serde_json::{json, Value};

use crate::library::LibraryCache;
use crate::subsonic::error::SubsonicError;
use crate::subsonic::response::{err, ok};
use crate::subsonic::state::AppState;

#[derive(Debug, Deserialize)]
pub struct GetArtistParams {
    pub id: Option<String>,
}

/// `GET /rest/getArtist.view`
pub async fn get_artist(
    State(state): State<AppState>,
    Query(params): Query<GetArtistParams>,
) -> Json<Value> {
    let id = match params.id.as_deref() {
        Some(id) if !id.is_empty() => id,
        _ => return err(&SubsonicError::missing_parameter("id")),
    };

    let library = state.library.load();
    let artist = match library.artist(id) {
        Some(a) => a,
        None => return err(&SubsonicError::data_not_found("artist")),
    };

    // Project the albums to Subsonic's per-album shape. We include each
    // album's track count and total duration so clients can render the
    // artist detail page without a second round-trip per album.
    let mut albums: Vec<Value> = Vec::with_capacity(artist.album_ids.len());
    let mut total_duration: u32 = 0;
    for album_id in &artist.album_ids {
        if let Some(album) = library.album(album_id) {
            let song_count = album.track_ids.len() as u32;
            let duration = library.album_duration(album);
            total_duration = total_duration.saturating_add(duration);
            let cover_art = album
                .cover_art_id
                .clone()
                .unwrap_or_else(|| format!("al-{}", album.id));
            let artist_id = LibraryCache::artist_id(&album.artist);
            let mut album_json = json!({
                "id": album.id,
                "name": album.name,
                "songCount": song_count,
                "duration": duration,
                "coverArt": cover_art,
                "artist": album.artist,
                "artistId": artist_id,
                "isDir": true,
                "parent": "root",
            });
            if let Some(year) = album.year {
                album_json["year"] = json!(year);
            }
            if let Some(genre) = &album.genre {
                album_json["genre"] = json!(genre);
            }
            albums.push(album_json);
        }
    }

    let payload = json!({
        "artist": {
            "id": artist.id,
            "name": artist.name,
            "albumCount": albums.len(),
            "duration": total_duration,
            "album": albums,
        }
    });

    ok(payload)
}