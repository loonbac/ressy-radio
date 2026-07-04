// Subsonic server shared state.
//
// AppState is `Clone`-cheap (Arc-wrapped fields where needed) so axum's
// per-request handler extraction can hand it to middleware and handlers
// without ceremony.
//
// PR-4 additions:
//   * `scrobble_buffer`  — in-memory ring of recent scrobbles (idempotent).
//   * `auto_dj_enabled`  — current Auto-DJ flag, shared with the Tauri
//                          command so the frontend can read it on startup.
//   * `cover_cache`      — in-memory picture bytes keyed by cover id
//                          (`tr-<hash>` for track art, `al-<...>` for
//                          album art). Populated lazily by `getCoverArt`
//                          and invalidated on library reload.
//   * `app_handle`       — optional Tauri handle so Subsonic handlers
//                          can emit `dj:auto-dj-changed` events.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, RwLock};

use crate::library::LibraryCache;

/// Event-emitter handle stored on `AppState`. It's a real `tauri::AppHandle`
/// in the desktop build and a unit type in the headless server build, so the
/// `app_handle: Option<EventEmitter>` field (always `None` on the server) keeps
/// every `AppState { .. }` constructor compiling unchanged across both builds.
#[cfg(feature = "tauri")]
pub type EventEmitter = tauri::AppHandle;
#[cfg(not(feature = "tauri"))]
pub type EventEmitter = ();

/// Configuration-derived state shared across all Subsonic handlers.
#[derive(Clone)]
pub struct AppState {
    /// Filesystem root for the music library (single-folder model).
    pub library_root: PathBuf,
    /// Hardcoded Subsonic username.
    pub user: String,
    /// Shared secret used to derive the per-request token
    /// (`md5(token_secret + salt)`).
    pub token_secret: String,
    /// CORS origin. `"*"` permits LAN clients without explicit allow-list.
    pub cors_origin: String,
    /// In-memory library cache, hot-swappable: a background rescan replaces it
    /// (via `ArcSwap`) when new music is uploaded, with zero handler downtime.
    /// Handlers read a consistent snapshot with `state.library.load()`.
    pub library: Arc<arc_swap::ArcSwap<LibraryCache>>,
    /// PR-4: in-memory scrobble buffer (last 100 plays, FIFO drop,
    /// dedup on `(track_id, played_at)`).
    pub scrobble_buffer: crate::subsonic::handlers::scrobble::ScrobbleBuffer,
    /// PR-4: Auto-DJ flag. Shared with the Tauri command so the frontend
    /// can read the initial state on startup.
    pub auto_dj_enabled: Arc<RwLock<bool>>,
    /// PR-4: picture-bytes cache keyed by cover id. Populated lazily by
    /// `getCoverArt`. Invalidated when `library` is reloaded (which is a
    /// separate process so we don't bother with cross-invalidation —
    /// the cache holds weak references through the cover id keys).
    pub cover_cache: Arc<RwLock<HashMap<String, CachedPicture>>>,
    /// Optional event-emitter handle for emitting events from handlers.
    /// `None` in tests and always `None` in the headless server build.
    pub app_handle: Option<EventEmitter>,
    /// Per-user Subsonic credentials configured from the web app's Settings.
    /// `None` in tests / the desktop build; the headless server wires it so
    /// mobile clients can authenticate with user-chosen username + password.
    pub subsonic_users: Option<crate::subsonic_users::SubsonicUsersDb>,
}

/// A cached picture extracted from an embedded tag. Stored in
/// `AppState::cover_cache` after the first `getCoverArt` request so
/// subsequent requests skip the lofty parse.
#[derive(Debug, Clone)]
pub struct CachedPicture {
    pub data: Vec<u8>,
    pub mime: String,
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
            library: Arc::new(arc_swap::ArcSwap::from(library)),
            user: config.user.clone(),
            token_secret: config.token_secret.clone(),
            cors_origin: config.cors_origin.clone(),
            scrobble_buffer: crate::subsonic::handlers::scrobble::ScrobbleBuffer::new(),
            auto_dj_enabled: Arc::new(RwLock::new(false)),
            cover_cache: Arc::new(RwLock::new(HashMap::new())),
            app_handle: None,
            subsonic_users: None,
        })
    }
}