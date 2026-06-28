// musica_lib — Tauri shell entrypoint.
//
// PR-2 boots the Subsonic REST 1.16.1 server inside the Tauri app:
//   - Loads `~/.config/musica/config.toml` (creates defaults if missing)
//   - Spawns the axum server with port fallback 4533..=4538
//   - Emits `subsonic:ready` once the chosen port is bound
//   - Exposes `get_subsonic_port` so the SPA can discover the URL
//
// CORS is wide-open (`*`) for LAN clients per the design (DD2/DD7).

use std::sync::Arc;

use axum::http::Method;
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::Mutex;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing_subscriber::EnvFilter;

mod net;
pub mod library;
mod subsonic;

use library::{load_or_scan, LibraryCache};
use subsonic::config::load_or_init;
use subsonic::AppState;

/// Tracks the port the server actually bound to. Read by the Tauri
/// command so the frontend can discover the URL even after fallback.
#[derive(Default)]
struct SubsonicPort(Mutex<Option<u16>>);

impl SubsonicPort {
    async fn set(&self, port: u16) {
        *self.0.lock().await = Some(port);
    }

    async fn get(&self) -> Option<u16> {
        *self.0.lock().await
    }
}

/// Initialise structured logging. Honours `RUST_LOG` if set, otherwise
/// defaults to `info` for musica crates.
fn init_tracing() {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,musica_lib=debug,musica=debug"));
    let _ = tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_target(false)
        .try_init();
}

/// Try to bind on `port`; if it's taken, return the next one to try.
/// Returns None if all ports in [base, base+5] are exhausted.
///
/// PR-3 moved the implementation into `net::bind_real_tcp` so the loop
/// is unit-testable via an injected `bind_fn` (W1 carry-forward). This
/// wrapper preserves the call-site shape used by PR-2's `spawn_subsonic`.
async fn bind_with_fallback(
    base: u16,
) -> Result<(tokio::net::TcpListener, std::net::SocketAddr), String> {
    net::bind_real_tcp(base).await
}

/// Map a config string to a tower-http `AllowOrigin`. `"*"` becomes
/// `AllowOrigin::any()`; everything else is taken as a literal origin
/// via `HeaderValue::from_str`.
fn parse_allow_origin(value: &str) -> AllowOrigin {
    if value.trim() == "*" {
        AllowOrigin::any()
    } else {
        axum::http::HeaderValue::from_str(value)
            .map(Into::into)
            .unwrap_or_else(|_| AllowOrigin::any())
    }
}

/// Spawn the Subsonic server on a background tokio task. Logs the chosen
/// port and emits the `subsonic:ready` event on `app_handle`.
async fn spawn_subsonic(app_handle: AppHandle) {
    let cfg = load_or_init();

    // PR-3: load (or scan) the music library cache. Done in a blocking
    // task so the async runtime can keep serving the Tauri setup phase.
    let library_root = cfg.library_root.clone();
    let library: Arc<LibraryCache> = tokio::task::spawn_blocking(move || {
        let cache = load_or_scan(&library_root);
        tracing::info!(
            "library scanned: {} tracks / {} albums / {} artists",
            cache.tracks.len(),
            cache.albums.len(),
            cache.artists.len()
        );
        Arc::new(cache)
    })
    .await
    .unwrap_or_else(|e| {
        tracing::error!("library scan task panicked: {}", e);
        Arc::new(LibraryCache::empty())
    });

    let state = AppState::from_config_with_library(&cfg, library);

    let (listener, bound_addr) = match bind_with_fallback(cfg.port).await {
        Ok(pair) => pair,
        Err(e) => {
            tracing::error!("Subsonic server failed to start: {}", e);
            return;
        }
    };
    let port = bound_addr.port();
    tracing::info!("Subsonic server ready on http://localhost:{}", port);

    // Stash the port so `get_subsonic_port` can read it.
    if let Some(slot) = app_handle.try_state::<SubsonicPort>() {
        slot.set(port).await;
    }

    // Notify the frontend.
    let _ = app_handle.emit(
        "subsonic:ready",
        serde_json::json!({
            "port": port,
            "url": format!("http://localhost:{}", port),
        }),
    );

    // CORS: allow LAN clients without explicit allow-list.
    let cors = CorsLayer::new()
        .allow_origin(parse_allow_origin(&cfg.cors_origin))
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::OPTIONS,
        ])
        .allow_headers(tower_http::cors::Any);

    let router = subsonic::build_router((*state).clone())
        .layer(cors)
        .layer(tower_http::trace::TraceLayer::new_for_http());

    if let Err(e) = axum::serve(listener, router).await {
        tracing::error!("Subsonic server stopped: {}", e);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_tracing();

    tauri::Builder::default()
        .manage(SubsonicPort::default())
        .setup(|app| {
            let handle = app.handle().clone();
            // Spawn the Subsonic server in the background so Tauri setup
            // returns immediately and the WebView can mount.
            tauri::async_runtime::spawn(async move {
                spawn_subsonic(handle).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![get_subsonic_port])
        .run(tauri::generate_context!())
        .expect("error while running musica");
}

/// Tauri command: report the actual Subsonic port (post-fallback).
/// Frontend calls this once on startup.
#[tauri::command]
async fn get_subsonic_port(state: tauri::State<'_, SubsonicPort>) -> Result<u16, ()> {
    state.get().await.ok_or(())
}

// Keep `Arc` import live even though we use it through `from_config` so
// future PRs don't trip over a removed-use warning.
#[allow(dead_code)]
fn _arc_marker(_: Arc<()>) {}

/// Test-only helpers exposed via `#[doc(hidden)]` so the integration
/// test suite can build a router without going through Tauri. Not part
/// of the public API.
#[doc(hidden)]
pub mod __test_support {
    use std::path::PathBuf;
    use std::sync::Arc;

    use axum::http::Method;
    use tower_http::cors::{AllowOrigin, CorsLayer};

    use super::subsonic;
    use crate::library::LibraryCache;
    use subsonic::AppState;

    /// Deterministic test state with an empty library cache.
    pub fn test_state() -> AppState {
        AppState {
            library_root: PathBuf::from("/tmp/musica-test-library"),
            user: "musica".to_string(),
            token_secret: "dev-secret-change-me".to_string(),
            cors_origin: "*".to_string(),
            library: Arc::new(LibraryCache::empty()),
        }
    }

    /// Deterministic test state with a caller-supplied library cache.
    /// Use this from integration tests that need a populated library
    /// (e.g. stream/getArtist/getAlbum/getMusicDirectory).
    pub fn test_state_with_library(library: Arc<LibraryCache>) -> AppState {
        AppState {
            library_root: PathBuf::from("/tmp/musica-test-library"),
            user: "musica".to_string(),
            token_secret: "dev-secret-change-me".to_string(),
            cors_origin: "*".to_string(),
            library,
        }
    }

    /// Build a router without CORS/trace layers — what the integration
    /// tests use to assert endpoint contract in isolation.
    pub fn build_test_router(state: AppState) -> axum::Router {
        subsonic::build_router(state)
    }

    /// Build a router with the same CORS layer the production server
    /// uses, so CORS tests can hit the layer directly.
    pub fn build_test_router_with_cors(state: AppState) -> axum::Router {
        let cors = CorsLayer::new()
            .allow_origin(AllowOrigin::any())
            .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
            .allow_headers(tower_http::cors::Any);
        subsonic::build_router(state).layer(cors)
    }
}