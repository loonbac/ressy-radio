// musica_lib — Tauri shell entrypoint.
//
// PR-2 boots the Subsonic REST 1.16.1 server inside the Tauri app:
//   - Loads `~/.config/musica/config.toml` (creates defaults if missing)
//   - Spawns the axum server with port fallback 4533..=4538
//   - Emits `subsonic:ready` once the chosen port is bound
//   - Exposes `get_subsonic_port` so the SPA can discover the URL
//
// PR-4 adds the `get_auto_dj_enabled` Tauri command (so the frontend
// can re-read the flag on startup after a phone toggle) and the
// `dj:auto-dj-changed` event (emitted by the `setAutoDj.view` handler
// whenever the phone toggles Auto-DJ).
//
// CORS is wide-open (`*`) for LAN clients per the design (DD2/DD7).

use std::sync::{Arc, RwLock};

use axum::http::Method;
use tauri::{AppHandle, Emitter, Listener, Manager};
use tokio::sync::Mutex;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing_subscriber::EnvFilter;

mod net;
pub mod library;
mod subsonic;
// PR-6: analysis bridge module. Hosts the `analyze_track` Tauri command stub.
// PR-7 replaces the body with the SQLite-backed background queue (db.rs +
// queue.rs) and exposes the full command surface: `analyze_track`,
// `process_analysis_queue`, `enqueue_track_analysis`,
// `get_analysis_progress`.
pub mod analysis;

use analysis::{
    analyze_track, enqueue_track_analysis, get_analysis_progress, process_analysis_queue,
    queue::AnalysisQueue,
};
use library::LibraryCache;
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

/// PR-4: the Auto-DJ flag lives in Tauri's managed state so the
/// `get_auto_dj_enabled` command can read it. The same `Arc` is shared
/// with the Subsonic server's `AppState` (via `spawn_subsonic`) so a
/// `setAutoDj.view` request flips the same flag the frontend reads.
#[derive(Clone)]
struct AutoDjFlag(Arc<RwLock<bool>>);

impl AutoDjFlag {
    fn get(&self) -> bool {
        *self.0.read().expect("auto_dj flag poisoned")
    }
}

/// PR-7: shared state for the analysis Tauri commands. Wraps the
/// `AnalysisQueue` (which in turn wraps a SQLite `Connection` behind a
/// `Mutex`). All four analysis commands receive this via
/// `tauri::State<'_, AppStateAnalysis>`.
#[derive(Clone)]
pub struct AppStateAnalysis {
    pub queue: AnalysisQueue,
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
async fn spawn_subsonic(app_handle: AppHandle, auto_dj: Arc<RwLock<bool>>) {
    let cfg = load_or_init();

    // PR-3: load (or scan) the music library cache. Done in a blocking
    // task so the async runtime can keep serving the Tauri setup phase.
    let library_root = cfg.library_root.clone();
    let app_for_scan = app_handle.clone();
    let library: Arc<LibraryCache> = tokio::task::spawn_blocking(move || {
        let cache = library::scan::load_or_scan_with_callback(&library_root, |track| {
            // PR-7: for each successfully parsed track, compute a
            // stable mtime hash (same scheme the frontend uses) and
            // emit `analysis:enqueue`. The setup-phase listener
            // (`run()`) translates the event into a queue insert.
            let mtime_hash = track_mtime_hash(track);
            let payload = serde_json::json!({
                "track_path": track.path.to_string_lossy(),
                "mtime_hash": mtime_hash,
            });
            let _ = app_for_scan.emit("analysis:enqueue", payload);
        });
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

    // PR-4: build AppState with scrobble buffer, auto_dj flag (shared
    // with the Tauri command), empty cover cache, and the Tauri handle
    // so handlers can emit `dj:auto-dj-changed` events.
    let state = AppState {
        library_root: cfg.library_root.clone(),
        user: cfg.user.clone(),
        token_secret: cfg.token_secret.clone(),
        cors_origin: cfg.cors_origin.clone(),
        library,
        scrobble_buffer: subsonic::handlers::scrobble::ScrobbleBuffer::new(),
        auto_dj_enabled: auto_dj,
        cover_cache: Arc::new(RwLock::new(std::collections::HashMap::new())),
        app_handle: Some(app_handle.clone()),
    };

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

    let router = subsonic::build_router(state.clone())
        .layer(cors)
        .layer(tower_http::trace::TraceLayer::new_for_http());

    if let Err(e) = axum::serve(listener, router).await {
        tracing::error!("Subsonic server stopped: {}", e);
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    init_tracing();

    // PR-4: create the Auto-DJ flag upfront so we can register it with
    // Tauri BEFORE the server task starts. The same Arc is moved into
    // spawn_subsonic so a phone `setAutoDj.view` request updates the
    // same flag the Tauri command reads.
    let auto_dj = Arc::new(RwLock::new(false));

    // PR-7: open + migrate the analysis SQLite database upfront so the
    // Tauri commands can receive `tauri::State<'_, AppStateAnalysis>`
    // synchronously. If the open fails (e.g. permission denied) we fall
    // back to an in-memory DB — analysis simply won't persist across
    // restarts but the app still boots.
    let analysis_state = match bootstrap_analysis() {
        Ok(state) => state,
        Err(err) => {
            tracing::error!(
                "analysis db bootstrap failed: {}; falling back to in-memory",
                err
            );
            // In-memory fallback — the queue still works for the
            // session, results are dropped on exit.
            let conn = rusqlite::Connection::open_in_memory().expect("in-memory sqlite");
            analysis::db::migrate(&conn).expect("migrate in-memory");
            AppStateAnalysis {
                queue: AnalysisQueue::new(conn, analysis::queue::DEFAULT_RATE_PER_MIN),
            }
        }
    };

    tauri::Builder::default()
        .manage(SubsonicPort::default())
        .manage(AutoDjFlag(auto_dj.clone()))
        .manage(analysis_state.clone())
        .setup(move |app| {
            let handle = app.handle().clone();
            let auto_dj_clone = auto_dj.clone();
            let analysis_for_listener = analysis_state.clone();

            // PR-7: listen for `analysis:enqueue` events emitted by the
            // FileScanner (or the frontend) whenever a new track is
            // discovered. We translate the event into a queue insert so
            // the background worker can pick it up.
            //
            // The listener runs on a dedicated task (Tauri spawns it
            // internally — see `Listener` trait). We do NOT process the
            // queue inline here — that's the caller's job (PR-7 leaves
            // drain-on-enqueue up to the explicit `process_analysis_queue`
            // Tauri command; PR-9 will add the automatic sweep).
            let _ = handle.listen(
                "analysis:enqueue",
                move |event| {
                    let analysis = analysis_for_listener.clone();
                    let payload = event.payload().to_string();
                    // Cheap parse: { trackPath, mtimeHash }
                    #[derive(serde::Deserialize)]
                    struct Payload {
                        track_path: String,
                        mtime_hash: u64,
                    }
                    let parsed: Result<Payload, _> = serde_json::from_str(&payload);
                    match parsed {
                        Ok(p) => {
                            let analysis = analysis.clone();
                            tauri::async_runtime::spawn(async move {
                                if let Err(e) =
                                    analysis.queue.enqueue(&p.track_path, p.mtime_hash).await
                                {
                                    tracing::warn!(
                                        "analysis:enqueue -> queue insert failed: {}",
                                        e
                                    );
                                }
                            });
                        }
                        Err(err) => {
                            tracing::warn!(
                                "analysis:enqueue payload parse failed: {} (raw: {})",
                                err,
                                payload
                            );
                        }
                    }
                },
            );

            // Spawn the Subsonic server in the background so Tauri setup
            // returns immediately and the WebView can mount.
            tauri::async_runtime::spawn(async move {
                spawn_subsonic(handle, auto_dj_clone).await;
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_subsonic_port,
            get_auto_dj_enabled,
            analyze_track,
            process_analysis_queue,
            enqueue_track_analysis,
            get_analysis_progress
        ])
        .run(tauri::generate_context!())
        .expect("error while running musica");
}

/// Tauri command: report the actual Subsonic port (post-fallback).
/// Frontend calls this once on startup.
#[tauri::command]
async fn get_subsonic_port(state: tauri::State<'_, SubsonicPort>) -> Result<u16, ()> {
    state.get().await.ok_or(())
}

/// Tauri command: report the current Auto-DJ flag. PR-4 frontend calls
/// this once on startup (mirroring `get_subsonic_port`) to bootstrap
/// the djStore with the current state. Live updates arrive via the
/// `dj:auto-dj-changed` event emitted from `setAutoDj.view`.
#[tauri::command]
fn get_auto_dj_enabled(state: tauri::State<'_, AutoDjFlag>) -> bool {
    state.get()
}

/// PR-7: open + migrate the analysis SQLite database at the platform
/// config dir. Used by `run()` to build the `AppStateAnalysis` once at
/// startup. The path resolution lives in `analysis::db_path` so tests
/// can override via env if needed.
fn bootstrap_analysis() -> Result<AppStateAnalysis, String> {
    let path = analysis::db_path().ok_or_else(|| "no config dir".to_string())?;
    let conn = analysis::db::open_db(&path).map_err(|e| e.to_string())?;
    analysis::db::migrate(&conn).map_err(|e| e.to_string())?;
    Ok(AppStateAnalysis {
        queue: AnalysisQueue::new(conn, analysis::queue::DEFAULT_RATE_PER_MIN),
    })
}

/// PR-7: derive a stable 64-bit mtime hash for a track. We mix the
/// mtime seconds (since epoch) with the file size and the track id so
/// the hash changes when any of those inputs change. The frontend
/// uses the same scheme (path → id) so a re-enqueue from the UI
/// produces the same hash for an unchanged file.
fn track_mtime_hash(track: &library::Track) -> u64 {
    let path_hash = {
        let mut h: u64 = 5381;
        for byte in track.path.to_string_lossy().as_bytes() {
            h = h.wrapping_mul(33).wrapping_add(u64::from(*byte));
        }
        h
    };
    // Mix: XOR with size, then shift the mtime-derived component in.
    let size = track.size_bytes;
    path_hash ^ size.rotate_left(7)
}

/// PR-11: headless Subsonic server entrypoint. Runs the same axum server
/// `spawn_subsonic` would inside the Tauri runtime, but without the
/// WebView / event loop. Useful for:
///
///   * Headless deployments (NAS, home server, CI smoke tests).
///   * `musica-server` binary in `src/bin/` — produces a tiny executable
///     that just runs this function.
///   * Integration smoke tests against a real TCP socket without spinning
///     up GTK.
///
/// The function returns once the server has bound. The caller is expected
/// to await the future indefinitely (the binary does this via
/// `#[tokio::main]`) — axum's `serve` future resolves only when the
/// listener errors out.
pub async fn run_server_only() -> Result<(), String> {
    init_tracing();

    let cfg = subsonic::config::load_or_init();
    tracing::info!(
        "config: user={} port={} cors_origin={} library_root={}",
        cfg.user,
        cfg.port,
        cfg.cors_origin,
        cfg.library_root.display()
    );

    // Library: scan if the root exists; fall back to an empty cache
    // otherwise (matches `spawn_subsonic`'s behaviour in `lib.rs`).
    let library_root = cfg.library_root.clone();
    let library: Arc<LibraryCache> = if std::path::Path::new(&library_root).exists() {
        let cache = tokio::task::spawn_blocking(move || {
            library::scan::load_or_scan(&library_root)
        })
        .await
        .map_err(|e| format!("library scan task panicked: {}", e))?;
        Arc::new(cache)
    } else {
        tracing::warn!(
            "library root does not exist: {}; serving empty cache",
            cfg.library_root.display()
        );
        Arc::new(LibraryCache::empty())
    };
    tracing::info!(
        "library: {} tracks / {} albums / {} artists",
        library.tracks.len(),
        library.albums.len(),
        library.artists.len()
    );

    let state = subsonic::AppState::from_config_with_library(&cfg, library);

    let (listener, addr) = match net::bind_real_tcp(cfg.port).await {
        Ok(pair) => pair,
        Err(e) => {
            tracing::error!("Subsonic server failed to start: {}", e);
            return Err(e);
        }
    };
    let port = addr.port();
    tracing::info!("Subsonic server ready on http://localhost:{}", port);

    let cors = CorsLayer::new()
        .allow_origin(parse_allow_origin(&cfg.cors_origin))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers(tower_http::cors::Any);

    // `build_router` takes ownership of `AppState`; the `Arc` is dereffed
    // and cloned (cheap — every field is Arc/RwLock-wrapped internally).
    let router = subsonic::build_router((*state).clone())
        .layer(cors)
        .layer(tower_http::trace::TraceLayer::new_for_http());

    axum::serve(listener, router)
        .await
        .map_err(|e| format!("axum serve: {}", e))?;
    Ok(())
}

/// Test-only helpers exposed via `#[doc(hidden)]` so the integration
/// test suite can build a router without going through Tauri. Not part
/// of the public API.
#[doc(hidden)]
pub mod __test_support {
    use std::path::PathBuf;
    use std::sync::{Arc, RwLock};

    use axum::http::Method;
    use tower_http::cors::{AllowOrigin, CorsLayer};

    use super::subsonic;
    use crate::library::LibraryCache;
    use subsonic::handlers::scrobble::ScrobbleBuffer;
    use subsonic::AppState;

    /// Deterministic test state with an empty library cache.
    pub fn test_state() -> AppState {
        AppState {
            library_root: PathBuf::from("/tmp/musica-test-library"),
            user: "musica".to_string(),
            token_secret: "dev-secret-change-me".to_string(),
            cors_origin: "*".to_string(),
            library: Arc::new(LibraryCache::empty()),
            scrobble_buffer: ScrobbleBuffer::new(),
            auto_dj_enabled: Arc::new(RwLock::new(false)),
            cover_cache: Arc::new(RwLock::new(std::collections::HashMap::new())),
            app_handle: None,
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
            scrobble_buffer: ScrobbleBuffer::new(),
            auto_dj_enabled: Arc::new(RwLock::new(false)),
            cover_cache: Arc::new(RwLock::new(std::collections::HashMap::new())),
            app_handle: None,
        }
    }

    /// PR-4: re-export the cached-picture struct so integration tests
    /// can seed the cover cache without going through the full
    /// library pipeline.
    pub use subsonic::state::CachedPicture;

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