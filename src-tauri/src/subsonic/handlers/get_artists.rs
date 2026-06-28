// `getArtists` handler.
//
// PR-2 returns a single placeholder index so the wire format is exercised
// end-to-end. PR-3+ will read from the FileScanner cache and produce the
// real artist/album layout.

use axum::extract::State;
use axum::Json;
use serde_json::{json, Value};

use crate::subsonic::response::ok;
use crate::subsonic::state::AppState;

/// `GET /rest/getArtists.view`
pub async fn get_artists(State(_state): State<AppState>) -> Json<Value> {
    ok(json!({
        "artists": {
            "ignoredArticles": "The El La Los Las Le Les",
            "index": [
                {
                    "name": "A",
                    "artist": [
                        {
                            "id": "1",
                            "name": "Sample Artist",
                            "albumCount": 0
                        }
                    ]
                }
            ]
        }
    }))
}