// Subsonic server shared state.
//
// AppState is `Clone`-cheap (Arc-wrapped fields where needed) so axum's
// per-request handler extraction can hand it to middleware and handlers
// without ceremony.

use std::path::PathBuf;
use std::sync::Arc;

use crate::library::LibraryCache;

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
    /// In-memory library cache. Shared read-only across handlers; PR-3
    /// hands the same `Arc` to all of them so concurrent requests don't
    /// duplicate the parsed metadata.
    pub library: Arc<LibraryCache>,
}

impl AppState {
    /// Build state from a [`crate::subsonic::config::ServerConfig`]
    /// without a library cache. Kept for tests that don't need a real
    /// library (e.g. auth/error-envelope shape tests).
    pub fn from_config(config: &crate::subsonic::config::ServerConfig) -> Arc<Self> {
        Self::from_config_with_library(config, Arc::new(LibraryCache::empty()))
    }

    /// Build state from a [`crate::subsonic::config::ServerConfig`]
    /// and an already-loaded library cache. This is the path `lib.rs`
    /// uses at startup after `load_or_scan` finishes.
    pub fn from_config_with_library(
        config: &crate::subsonic::config::ServerConfig,
        library: Arc<LibraryCache>,
    ) -> Arc<Self> {
        Arc::new(Self {
            library_root: config.library_root.clone(),
            user: config.user.clone(),
            token_secret: config.token_secret.clone(),
            cors_origin: config.cors_origin.clone(),
            library,
        })
    }
}