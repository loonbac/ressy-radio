// `getMusicFolders` handler.
//
// PR-2 returns a single hardcoded folder pointing at the configured
// `library_root`. PR-3+ will wire this to the FileScanner cache so the
// folder list reflects what's actually on disk.

use axum::extract::State;
use axum::Json;
use serde_json::{json, Value};

use crate::subsonic::response::ok;
use crate::subsonic::state::AppState;

/// `GET /rest/getMusicFolders.view`
pub async fn get_music_folders(State(state): State<AppState>) -> Json<Value> {
    let folder_name = state
        .library_root
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("Library")
        .to_string();

    ok(json!({
        "musicFolders": {
            "musicFolder": [
                {
                    "id": 1,
                    "name": folder_name
                }
            ]
        }
    }))
}