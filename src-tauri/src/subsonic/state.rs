// Subsonic server shared state.
//
// AppState is `Clone`-cheap (Arc-wrapped fields where needed) so axum's
// per-request handler extraction can hand it to middleware and handlers
// without ceremony.

use std::path::PathBuf;
use std::sync::Arc;

/// Configuration-derived state shared across all Subsonic handlers.
#[derive(Clone)]
pub struct AppState {
    /// Filesystem root for the music library (single-folder model in PR-2).
    pub library_root: PathBuf,
    /// Hardcoded Subsonic username.
    pub user: String,
    /// Shared secret used to derive the per-request token
    /// (`md5(token_secret + salt)`).
    pub token_secret: String,
    /// CORS origin. `"*"` permits LAN clients without explicit allow-list.
    pub cors_origin: String,
}

impl AppState {
    /// Build state from the [`crate::subsonic::config::ServerConfig`].
    pub fn from_config(config: &crate::subsonic::config::ServerConfig) -> Arc<Self> {
        Arc::new(Self {
            library_root: config.library_root.clone(),
            user: config.user.clone(),
            token_secret: config.token_secret.clone(),
            cors_origin: config.cors_origin.clone(),
        })
    }
}