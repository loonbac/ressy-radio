// `getArtists` handler — PR-12 fix.
//
// Spec: https://subsonic.org/pages/api.jsp#getArtists
//
// PR-2 shipped a placeholder ("Sample Artist"). PR-12 replaces it with the
// real implementation that reads from `LibraryCache` and groups artists by
// their first letter (case-insensitive, ignoring leading non-alpha) into
// the Subsonic `index` array.
//
// Response shape:
//   {
//     "artists": {
//       "ignoredArticles": "The El La Los Las Le Les",
//       "index": [
//         { "name": "A", "artist": [{ "id": "ar-…", "name": "Artist", "albumCount": N, … }, …] },
//         { "name": "B", "artist": […] },
//         …
use axum::extract::State;
use axum::Json;
use serde_json::{json, Value};
use std::collections::BTreeMap;

use crate::library::Artist;
use crate::library::LibraryCache;
use crate::subsonic::response::ok;
use crate::subsonic::state::AppState;

/// Standard Subsonic list of articles ignored when sorting.
const IGNORED_ARTICLES: &str = "The El La Los Las Le Les";

/// Returns the index letter for an artist name. Non-alpha characters fall back
/// to '#'. This matches the convention used by Navidrome and Subsonic.
fn index_letter(name: &str) -> String {
    name.chars()
        .find(|c| c.is_alphabetic())
        .map(|c| c.to_ascii_uppercase().to_string())
        .unwrap_or_else(|| "#".to_string())
}

/// Project an artist to the Subsonic wire shape. `albumCount` is computed
/// from the albums that actually exist in `LibraryCache` (defensive: an
/// artist's `album_ids` may reference ids that aren't loaded).
fn artist_to_json(artist: &Artist, library: &LibraryCache) -> Value {
    let album_count = artist
        .album_ids
        .iter()
        .filter(|aid| library.album(aid).is_some())
        .count() as u32;
    json!({
        "id": artist.id,
        "name": artist.name,
        "albumCount": album_count,
    })
}

/// `GET /rest/getArtists.view`
pub async fn get_artists(State(state): State<AppState>) -> Json<Value> {
    let library = state.library.load();

    // Collect (index_letter, &Artist) pairs and sort by (letter, name).
    let mut grouped: BTreeMap<String, Vec<&Artist>> = BTreeMap::new();
    for artist in library.artists.values() {
        let letter = index_letter(&artist.name);
        grouped.entry(letter).or_default().push(artist);
    }

    let mut index: Vec<Value> = Vec::with_capacity(grouped.len());
    for (letter, mut artists) in grouped {
        artists.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
        let artist_jsons: Vec<Value> = artists
            .iter()
            .map(|a| artist_to_json(a, &library))
            .collect();
        index.push(json!({
            "name": letter,
            "artist": artist_jsons,
        }));
    }

    ok(json!({
        "artists": {
            "ignoredArticles": IGNORED_ARTICLES,
            "index": index,
        }
    }))
}