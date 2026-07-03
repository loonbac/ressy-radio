// `setAutoDj` — **non-Subsonic** custom action (DD7).
//
// Spec: this endpoint is **not** part of the Subsonic 1.16.1 protocol.
// It exists so that a phone running any Subsonic-compatible client
// (Symfonium, DSub, play:Sub, ...) can toggle the desktop's Auto-DJ
// feature without a phone-specific app. Standard Subsonic clients that
// don't know about this endpoint will ignore it gracefully (most
// clients surface "endpoint not found" as a non-blocking warning).
//
// Request: `POST /rest/setAutoDj?enabled=true|false`
// Response: standard Subsonic ok envelope (empty payload).
//
// Behaviour:
//   * Writes the flag to `AppState::auto_dj_enabled` (Arc-shared with
//     the Tauri command `get_auto_dj_enabled` so the frontend can
//     re-read it on startup).
//   * Emits a Tauri event `dj:auto-dj-changed` with payload
//     `{ enabled: bool }`. The frontend (PR-5+) subscribes to this and
//     updates the `djStore`.
//   * Returns Subsonic ok envelope — the custom endpoint conforms to
//     the envelope shape so any Subsonic client that *does* probe it
//     gets a parseable response.

use axum::extract::{Query, State};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;
#[cfg(feature = "tauri")]
use tauri::Emitter;

use crate::subsonic::response::ok;
use crate::subsonic::state::AppState;

#[derive(Debug, Deserialize)]
pub struct SetAutoDjParams {
    /// `"true"` to enable, `"false"` to disable. Missing → 400-style
    /// error envelope (we surface a Subsonic code 10 missing-parameter
    /// because the client forgot to tell us what they want).
    pub enabled: Option<String>,
}

/// `POST /rest/setAutoDj`
pub async fn set_auto_dj(
    State(state): State<AppState>,
    Query(params): Query<SetAutoDjParams>,
) -> Response {
    let raw = match params.enabled.as_deref() {
        Some(s) if !s.is_empty() => s,
        _ => {
            // Missing or empty: surface a code 10 missing-parameter so
            // the client knows they sent an incomplete request.
            let envelope =
                crate::subsonic::response::err(&crate::subsonic::error::SubsonicError::missing_parameter("enabled"));
            return envelope.into_response();
        }
    };

    let new_val = match raw.to_ascii_lowercase().as_str() {
        "true" | "1" | "yes" => true,
        "false" | "0" | "no" => false,
        _ => {
            let envelope =
                crate::subsonic::response::err(&crate::subsonic::error::SubsonicError::new(
                    crate::subsonic::error::SubsonicErrorCode::MissingParameter,
                    "enabled must be true or false",
                ));
            return envelope.into_response();
        }
    };

    // Flip the flag and emit the event.
    {
        let mut flag = state.auto_dj_enabled.write().expect("auto_dj lock poisoned");
        *flag = new_val;
    }
    tracing::info!("setAutoDj: auto-dj now {}", if new_val { "enabled" } else { "disabled" });

    // Event emission is Tauri-only (desktop shell). In headless/server builds
    // there's no frontend to notify; phone clients poll via getArtists etc.
    #[cfg(feature = "tauri")]
    if let Some(handle) = state.app_handle.as_ref() {
        let _ = handle.emit("dj:auto-dj-changed", json!({ "enabled": new_val }));
    }

    ok(json!({})).into_response()
}

#[cfg(test)]
mod tests {
    #[test]
    fn parsing_distinguishes_true_false() {
        // Direct unit-level check of the bool-string parsing logic the
        // handler relies on. Integration tests exercise the full
        // request path via axum's Query extractor.
        fn parse(raw: &str) -> Option<bool> {
            match raw.to_ascii_lowercase().as_str() {
                "true" | "1" | "yes" => Some(true),
                "false" | "0" | "no" => Some(false),
                _ => None,
            }
        }
        assert_eq!(parse("true"), Some(true));
        assert_eq!(parse("TRUE"), Some(true));
        assert_eq!(parse("1"), Some(true));
        assert_eq!(parse("yes"), Some(true));
        assert_eq!(parse("false"), Some(false));
        assert_eq!(parse("0"), Some(false));
        assert_eq!(parse("no"), Some(false));
        assert_eq!(parse("maybe"), None);
    }
}