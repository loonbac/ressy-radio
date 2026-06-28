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

use axum::middleware;
use axum::routing::get;
use axum::Router;

use crate::subsonic::auth::require_auth;
use crate::subsonic::handlers::{get_artists, get_license, get_music_folders, ping};
use crate::subsonic::state::AppState;

/// Build the Subsonic router. Caller wires CORS + tracing layers.
pub fn build_router(state: AppState) -> Router {
    let protected = Router::new()
        .route("/getMusicFolders.view", get(get_music_folders))
        .route("/getArtists.view", get(get_artists))
        .layer(middleware::from_fn_with_state(state.clone(), require_auth));

    let public = Router::new()
        .route("/ping.view", get(ping))
        .route("/getLicense.view", get(get_license));

    Router::new()
        .nest("/rest", public.merge(protected))
        .with_state(state)
}