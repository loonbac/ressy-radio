// musica_subsonic — Subsonic REST 1.16.1 server.
//
// PR-2 ships the skeleton: router, auth middleware, error envelope, CORS,
// port fallback, and the four "read" endpoints (ping, getLicense,
// getMusicFolders, getArtists). PR-3 adds `stream` + 3 more read endpoints
// with Range support; PR-4 covers artwork/scrobble/setAutoDj.

pub mod auth;
pub mod config;
pub mod error;
pub mod handlers;
pub mod response;
pub mod router;
pub mod state;

pub use router::build_router;
pub use state::AppState;