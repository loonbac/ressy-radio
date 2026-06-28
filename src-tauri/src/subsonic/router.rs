// Subsonic router assembly.
//
// Two route tiers:
//
//   * Public (no auth): `ping`, `getLicense` — clients use these to test
//     connectivity and license state without credentials.
//   * Protected (token auth): every other endpoint. Auth is enforced by
//     the `require_auth` middleware applied at the merge_with_level call.
//
// All endpoints live under `/rest/*.view` per the Subsonic convention.
//
// PR-3 adds the W2 carry-forward fix: a `.fallback()` that turns an
// unrecognised `/rest/*` path into a Subsonic code-70 envelope so
// clients can parse the response cleanly. Without this, axum returns
// a plain-text 404 that no Subsonic client understands.

use axum::middleware;
use axum::routing::get;
use axum::Router;
use axum::response::IntoResponse;

use crate::subsonic::auth::require_auth;
use crate::subsonic::error::SubsonicError;
use crate::subsonic::handlers::{
    get_album, get_artist, get_artists, get_license, get_music_directory,
    get_music_folders, ping, stream,
};
use crate::subsonic::response::err;
use crate::subsonic::state::AppState;

/// Build the Subsonic router. Caller wires CORS + tracing layers.
pub fn build_router(state: AppState) -> Router {
    let protected = Router::new()
        .route("/getMusicFolders.view", get(get_music_folders))
        .route("/getArtists.view", get(get_artists))
        .route("/getArtist.view", get(get_artist))
        .route("/getAlbum.view", get(get_album))
        .route("/getMusicDirectory.view", get(get_music_directory))
        .route("/stream.view", get(stream))
        .layer(middleware::from_fn_with_state(state.clone(), require_auth));

    let public = Router::new()
        .route("/ping.view", get(ping))
        .route("/getLicense.view", get(get_license));

    Router::new()
        .nest("/rest", public.merge(protected))
        // PR-3 W2: unknown `/rest/*` paths return a Subsonic code-70
        // envelope (DataNotFound) with HTTP 200. We deliberately do NOT
        // 404 here — Subsonic clients inspect the envelope, not the
        // HTTP status, so a 404 with no JSON would be unparseable.
        .fallback(unknown_route_envelope)
        .with_state(state)
}

/// Fallback handler for any unmatched route. Returns the standard
/// Subsonic error envelope so clients (Symfonium, DSub, play:Sub, …)
/// can parse the response consistently.
async fn unknown_route_envelope() -> axum::response::Response {
    let envelope = err(&SubsonicError::data_not_found("Endpoint not found"));
    envelope.into_response()
}