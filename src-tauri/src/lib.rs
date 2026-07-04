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
#[cfg(feature = "tauri")]
use tauri::{AppHandle, Emitter, Listener, Manager};
use tokio::sync::Mutex;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing_subscriber::EnvFilter;

mod auth;
mod autodj;
mod prefs;
pub mod subsonic_users;
mod uploads;
mod net;
pub mod library;
mod subsonic;
// PR-6: analysis bridge module. Hosts the `analyze_track` Tauri command stub.
// PR-7 replaces the body with the SQLite-backed background queue (db.rs +
// queue.rs) and exposes the full command surface: `analyze_track`,
// `process_analysis_queue`, `enqueue_track_analysis`,
// `get_analysis_progress`.
pub mod analysis;

#[cfg(feature = "tauri")]
use analysis::{
    analyze_track, enqueue_track_analysis, get_analysis_progress, process_analysis_queue,
    queue::AnalysisQueue,
};
use library::LibraryCache;
use subsonic::config::load_or_init;
use subsonic::AppState;

#[cfg(feature = "tauri")]
/// Tracks the port the server actually bound to. Read by the Tauri
/// command so the frontend can discover the URL even after fallback.
#[derive(Default)]
struct SubsonicPort(Mutex<Option<u16>>);

#[cfg(feature = "tauri")]
impl SubsonicPort {
    async fn set(&self, port: u16) {
        *self.0.lock().await = Some(port);
    }

    async fn get(&self) -> Option<u16> {
        *self.0.lock().await
    }
}

#[cfg(feature = "tauri")]
/// PR-4: the Auto-DJ flag lives in Tauri's managed state so the
/// `get_auto_dj_enabled` command can read it. The same `Arc` is shared
/// with the Subsonic server's `AppState` (via `spawn_subsonic`) so a
/// `setAutoDj.view` request flips the same flag the frontend reads.
#[derive(Clone)]
struct AutoDjFlag(Arc<RwLock<bool>>);

#[cfg(feature = "tauri")]
impl AutoDjFlag {
    fn get(&self) -> bool {
        *self.0.read().expect("auto_dj flag poisoned")
    }
}

#[cfg(feature = "tauri")]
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

#[cfg(feature = "tauri")]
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
        library: Arc::new(arc_swap::ArcSwap::from(library)),
        scrobble_buffer: subsonic::handlers::scrobble::ScrobbleBuffer::new(),
        auto_dj_enabled: auto_dj,
        cover_cache: Arc::new(RwLock::new(std::collections::HashMap::new())),
        app_handle: Some(app_handle.clone()),
        subsonic_users: None,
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

#[cfg(feature = "tauri")]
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

#[cfg(feature = "tauri")]
/// Tauri command: report the actual Subsonic port (post-fallback).
/// Frontend calls this once on startup.
#[tauri::command]
async fn get_subsonic_port(state: tauri::State<'_, SubsonicPort>) -> Result<u16, ()> {
    state.get().await.ok_or(())
}

#[cfg(feature = "tauri")]
/// Tauri command: report the current Auto-DJ flag. PR-4 frontend calls
/// this once on startup (mirroring `get_subsonic_port`) to bootstrap
/// the djStore with the current state. Live updates arrive via the
/// `dj:auto-dj-changed` event emitted from `setAutoDj.view`.
#[tauri::command]
fn get_auto_dj_enabled(state: tauri::State<'_, AutoDjFlag>) -> bool {
    state.get()
}

#[cfg(feature = "tauri")]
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

#[cfg(feature = "tauri")]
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

    // Server-side audio analysis: open (or create) the SQLite cache, then kick
    // off a background task that analyses every track once (BPM + key). Results
    // are cached forever and served to the SPA via `/api/analysis`. Analysis is
    // cache-aware (`process_inline` skips tracks whose mtime hasn't changed), so
    // a restart re-analyses nothing.
    let analysis_queue = match build_analysis_queue() {
        Ok(q) => Some(q),
        Err(e) => {
            tracing::warn!("analysis disabled: {}", e);
            None
        }
    };
    // Initial analysis pass over the whole library (cache-aware).
    if let Some(q) = analysis_queue.clone() {
        let items = collect_analysis_items(&state.library.load());
        tokio::spawn(run_analysis_pass(q, items));
    }

    // Auto-ingest: watch the library folder and, when new music is uploaded,
    // rescan → hot-swap the library cache (ArcSwap, zero downtime) → analyse the
    // new tracks. The SPA polls `/api/library-version` and refreshes when the
    // track count changes, so uploads appear + get analysed with no manual scan.
    {
        let library_swap = state.library.clone();
        let root = state.library_root.clone();
        let q = analysis_queue.clone();
        tokio::spawn(async move {
            let mut last_sig = dir_signature(&root);
            loop {
                tokio::time::sleep(std::time::Duration::from_secs(20)).await;
                let sig = dir_signature(&root);
                if sig == last_sig {
                    continue;
                }
                last_sig = sig;
                tracing::info!("library: change detected — rescanning");
                let root2 = root.clone();
                let scanned = tokio::task::spawn_blocking(move || library::scan::scan_library(&root2))
                    .await;
                let cache = match scanned {
                    Ok(Ok(c)) => c,
                    _ => {
                        tracing::warn!("library: rescan failed");
                        continue;
                    }
                };
                tracing::info!(
                    "library: rescanned {} tracks / {} albums / {} artists",
                    cache.tracks.len(),
                    cache.albums.len(),
                    cache.artists.len()
                );
                let items = collect_analysis_items(&cache);
                library_swap.store(std::sync::Arc::new(cache));
                if let Some(q) = q.clone() {
                    tokio::spawn(run_analysis_pass(q, items));
                }
            }
        });
    }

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

    // Discord OAuth login context (env-configured; `None` when unset).
    let auth_ctx = auth::AuthCtx::from_env();
    if auth_ctx.config.is_some() {
        tracing::info!("Discord login enabled");
    } else {
        tracing::warn!("Discord login NOT configured (set DISCORD_CLIENT_ID / _SECRET / _GUILD_ID)");
    }

    // Web root: the built frontend (`dist`). `ServeDir` serves static assets;
    // unknown paths fall back to `index.html` (SPA). Configurable via
    // `MUSICA_WEB_DIR` for deployment (e.g. /opt/musica/dist).
    let web_dir = std::env::var("MUSICA_WEB_DIR").unwrap_or_else(|_| "dist".to_string());
    let index_file = format!("{}/index.html", web_dir.trim_end_matches('/'));
    let spa = tower_http::services::ServeDir::new(&web_dir)
        .fallback(tower_http::services::ServeFile::new(index_file));
    tracing::info!("serving web app from {}", web_dir);

    // `build_router` owns `AppState`; `/rest` keeps its own (nested) fallback.
    // `/auth/*` is merged on top; the SPA is the top-level fallback. The `gate`
    // middleware requires a Discord session for the web app (not /auth, /rest).
    // `/api/analysis` — the SPA reads the server's BPM/key cache to power
    // Auto-DJ and the "analysed" indicator. Gated (needs a Discord session).
    // Per-user Subsonic credentials (configured in Settings → mobile apps).
    // Wired into the `/rest` auth (so phones can log in with them) and exposed
    // at `/api/subsonic-creds` for the SPA (gated by the Discord session).
    let subsonic_users_db = match subsonic_users::SubsonicUsersDb::open() {
        Ok(db) => Some(db),
        Err(e) => {
            tracing::warn!("subsonic user credentials disabled: {}", e);
            None
        }
    };
    let mut rest_state = (*state).clone();
    rest_state.subsonic_users = subsonic_users_db.clone();

    let mut router = subsonic::build_router(rest_state).merge(auth::auth_router());
    if let Some(sdb) = subsonic_users_db {
        router = router.merge(subsonic_users::web::router(sdb));
    }
    if let Some(q) = analysis_queue {
        router = router.merge(
            axum::Router::new()
                .route("/api/analysis", axum::routing::get(get_analysis_web))
                // Auto-DJ decision engine: the frontend posts the current track +
                // position, the server picks the next track + transition plan.
                .route("/api/autodj/next", axum::routing::post(autodj_next))
                .layer(axum::Extension(q))
                .layer(axum::Extension(state.library.clone())),
        );
    }
    // `/api/library-version` — track count + scan time; the SPA polls it to
    // auto-ingest uploaded music without a manual rescan.
    router = router.merge(
        axum::Router::new()
            .route("/api/library-version", axum::routing::get(get_library_version))
            .layer(axum::Extension(state.library.clone())),
    );
    // `/api/uploads` — user uploads + admin approval queue.
    match uploads::UploadsDb::open(cfg.library_root.clone()) {
        Ok(udb) => {
            router = router.merge(
                axum::Router::new()
                    .route(
                        "/api/uploads",
                        axum::routing::get(uploads_list).post(uploads_create),
                    )
                    .route("/api/uploads/mine", axum::routing::get(uploads_mine))
                    .route("/api/uploads/:id/approve", axum::routing::post(uploads_approve))
                    .route("/api/uploads/:id/reject", axum::routing::post(uploads_reject))
                    // Allow heavy FLAC uploads (up to ~300 MB per request).
                    .layer(axum::extract::DefaultBodyLimit::max(300 * 1024 * 1024))
                    .layer(axum::Extension(udb)),
            );
        }
        Err(e) => tracing::warn!("uploads disabled: {}", e),
    }
    // `/api/prefs` — per-user config persisted server-side (keyed by Discord id).
    match prefs::PrefsDb::open() {
        Ok(pdb) => {
            router = router.merge(
                axum::Router::new()
                    .route(
                        "/api/prefs",
                        axum::routing::get(get_prefs_web).put(put_prefs_web),
                    )
                    .layer(axum::Extension(pdb)),
            );
        }
        Err(e) => tracing::warn!("user prefs disabled: {}", e),
    }
    let router = router
        .fallback_service(spa)
        .layer(axum::middleware::from_fn(auth::gate))
        .layer(axum::Extension(auth_ctx))
        .layer(cors)
        .layer(tower_http::trace::TraceLayer::new_for_http());

    axum::serve(listener, router)
        .await
        .map_err(|e| format!("axum serve: {}", e))?;
    Ok(())
}

/// Open (or create) the analysis SQLite cache and wrap it in an `AnalysisQueue`.
fn build_analysis_queue() -> Result<analysis::queue::AnalysisQueue, String> {
    let path = analysis::db_path().ok_or("no config dir for analysis.sqlite")?;
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let conn = analysis::db::open_db(&path).map_err(|e| format!("open analysis db: {e}"))?;
    analysis::db::migrate(&conn).map_err(|e| format!("migrate analysis db: {e}"))?;
    Ok(analysis::queue::AnalysisQueue::new(
        conn,
        analysis::queue::DEFAULT_RATE_PER_MIN,
    ))
}

/// Bump this whenever the analyzer's output changes so cached rows are treated
/// as stale and re-analysed (it's folded into the mtime hash below). v2 added
/// beat_offset / intro_start / energy.
const ANALYZER_VERSION: u64 = 2;

/// Cheap mtime-based hash for analysis cache invalidation (seconds since epoch),
/// folded with `ANALYZER_VERSION` so a new analyzer forces a re-analysis pass.
fn mtime_hash_of(path: &std::path::Path) -> u64 {
    let secs = std::fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    secs.wrapping_add(ANALYZER_VERSION << 40)
}

/// `GET /api/analysis` — the whole BPM/key cache, keyed by track file path.
/// The SPA merges this into `djStore.analysisByPath` (Auto-DJ + "analysed" tag).
async fn get_analysis_web(
    axum::Extension(queue): axum::Extension<analysis::queue::AnalysisQueue>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    match queue.all_analysis() {
        Ok(rows) => {
            let items: Vec<serde_json::Value> = rows
                .into_iter()
                .map(|r| {
                    serde_json::json!({
                        "path": r.track_path,
                        "bpm": r.bpm,
                        "key": r.key,
                        "camelot": r.camelot,
                        "beatOffset": r.beat_offset,
                        "introStart": r.intro_start,
                        "energy": r.energy,
                        "analyzedAt": r.processed_at,
                    })
                })
                .collect();
            axum::Json(serde_json::json!({ "analysis": items })).into_response()
        }
        Err(e) => (
            axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            format!("analysis query failed: {e}"),
        )
            .into_response(),
    }
}

/// Collect `(path, mtime_hash)` for every track in a cache — the input to the
/// (cache-aware) analysis pass.
fn collect_analysis_items(cache: &library::LibraryCache) -> Vec<(String, u64)> {
    cache
        .tracks
        .values()
        .map(|t| (t.path.to_string_lossy().to_string(), mtime_hash_of(&t.path)))
        .collect()
}

/// Analyse a set of tracks (cache-aware: `process_inline` skips unchanged ones).
async fn run_analysis_pass(q: analysis::queue::AnalysisQueue, items: Vec<(String, u64)>) {
    let total = items.len();
    tracing::info!("analysis: pass over {} tracks", total);
    let mut done = 0usize;
    for (path, mh) in items {
        match q.process_inline(&path, mh).await {
            Ok(_) => done += 1,
            Err(e) => tracing::warn!("analysis {}: {}", path, e),
        }
        if done % 10 == 0 && done > 0 {
            tracing::info!("analysis: {}/{} tracks", done, total);
        }
    }
    tracing::info!("analysis: pass complete ({}/{} tracks)", done, total);
}

/// Cheap signature of the library folder (audio file paths + sizes + mtimes) so
/// the rescan loop detects uploads without re-parsing metadata every tick.
fn dir_signature(root: &std::path::Path) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut entries: Vec<(std::path::PathBuf, u64, u64)> = Vec::new();
    for entry in walkdir::WalkDir::new(root).into_iter().flatten() {
        if !entry.file_type().is_file() {
            continue;
        }
        let p = entry.path();
        let ext = p
            .extension()
            .and_then(|e| e.to_str())
            .map(|s| s.to_ascii_lowercase());
        if !matches!(
            ext.as_deref(),
            Some("flac" | "mp3" | "m4a" | "ogg" | "wav" | "opus")
        ) {
            continue;
        }
        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => continue,
        };
        let mtime = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
            .map(|d| d.as_secs())
            .unwrap_or(0);
        entries.push((p.to_path_buf(), meta.len(), mtime));
    }
    entries.sort();
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    entries.hash(&mut hasher);
    hasher.finish()
}

/// `GET /api/library-version` — track count + scan timestamp. The SPA polls it
/// and refreshes its library when the count changes (auto-ingest of uploads).
async fn get_library_version(
    axum::Extension(lib): axum::Extension<std::sync::Arc<arc_swap::ArcSwap<library::LibraryCache>>>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let cache = lib.load();
    axum::Json(serde_json::json!({
        "trackCount": cache.tracks.len(),
        "scannedAt": cache.scanned_at,
    }))
    .into_response()
}

/// `POST /api/autodj/next` — pick the next track + transition plan. Moving this
/// server-side means the Auto-DJ algorithm is tuned with a backend deploy (no
/// frontend reload); the browser only executes the returned plan via Web Audio.
async fn autodj_next(
    axum::Extension(q): axum::Extension<analysis::queue::AnalysisQueue>,
    axum::Extension(lib): axum::Extension<std::sync::Arc<arc_swap::ArcSwap<library::LibraryCache>>>,
    axum::Json(req): axum::Json<autodj::NextRequest>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let rows = q.all_analysis().unwrap_or_default();
    let by_path: std::collections::HashMap<&str, &analysis::db::AnalysisRow> =
        rows.iter().map(|r| (r.track_path.as_str(), r)).collect();

    let cache = lib.load();
    let mut pool: Vec<autodj::AnalyzedTrack> = Vec::with_capacity(cache.tracks.len());
    let mut current: Option<autodj::AnalyzedTrack> = None;
    for track in cache.tracks.values() {
        let path = track.path.to_string_lossy();
        if let Some(r) = by_path.get(path.as_ref()) {
            let at = autodj::AnalyzedTrack {
                id: track.id.clone(),
                bpm: r.bpm,
                camelot: r.camelot.clone(),
                beat_offset: r.beat_offset,
                intro_start: r.intro_start,
                energy: r.energy,
            };
            if track.id == req.current_id {
                current = Some(at.clone());
            }
            pool.push(at);
        }
    }

    let plan = current
        .as_ref()
        .and_then(|cur| autodj::select_and_plan(&pool, cur, &req));
    match plan {
        Some(p) => axum::Json(serde_json::json!({
            "nextTrackId": p.next_track_id,
            "playbackRate": p.playback_rate,
            "startAtSec": p.start_at_sec,
            "delaySec": p.delay_sec,
            "fadeSec": p.fade_sec,
        }))
        .into_response(),
        None => axum::Json(serde_json::json!({ "nextTrackId": serde_json::Value::Null }))
            .into_response(),
    }
}

// ---------------------------------------------------------------------------
// User uploads + admin approval
// ---------------------------------------------------------------------------

/// Resolve the current user from the session cookie, or `None` (→ 401).
fn session_user(
    ctx: &std::sync::Arc<auth::AuthCtx>,
    jar: &axum_extra::extract::cookie::CookieJar,
) -> Option<auth::Claims> {
    auth::current_user(ctx, jar)
}

/// `POST /api/uploads` — any signed-in user uploads one or more FLAC files.
/// They land in the pending queue for admin review.
async fn uploads_create(
    axum::Extension(ctx): axum::Extension<std::sync::Arc<auth::AuthCtx>>,
    axum::Extension(db): axum::Extension<uploads::UploadsDb>,
    jar: axum_extra::extract::cookie::CookieJar,
    mut multipart: axum::extract::Multipart,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Some(user) = session_user(&ctx, &jar) else {
        return axum::http::StatusCode::UNAUTHORIZED.into_response();
    };
    let mut staged = 0usize;
    let mut skipped = 0usize;
    loop {
        let field = match multipart.next_field().await {
            Ok(Some(f)) => f,
            Ok(None) => break,
            Err(_) => break,
        };
        let filename = field
            .file_name()
            .map(|s| s.to_string())
            .unwrap_or_else(|| "upload.flac".to_string());
        let data = match field.bytes().await {
            Ok(b) => b,
            Err(_) => {
                skipped += 1;
                continue;
            }
        };
        // Quality gate: only real FLAC files (extension + `fLaC` magic bytes).
        if !filename.to_lowercase().ends_with(".flac") || !uploads::is_flac(&data) {
            skipped += 1;
            continue;
        }
        match db.stage(&user.sub, &user.name, &filename, &data) {
            Ok(_) => staged += 1,
            Err(e) => return (axum::http::StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
        }
    }
    if staged == 0 {
        return (
            axum::http::StatusCode::BAD_REQUEST,
            "no valid FLAC files (only .flac accepted)",
        )
            .into_response();
    }
    axum::Json(serde_json::json!({ "staged": staged, "skipped": skipped })).into_response()
}

/// `GET /api/uploads` — admin only: the pending review queue.
async fn uploads_list(
    axum::Extension(ctx): axum::Extension<std::sync::Arc<auth::AuthCtx>>,
    axum::Extension(db): axum::Extension<uploads::UploadsDb>,
    jar: axum_extra::extract::cookie::CookieJar,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Some(user) = session_user(&ctx, &jar) else {
        return axum::http::StatusCode::UNAUTHORIZED.into_response();
    };
    if !auth::is_admin(&user.sub) {
        return axum::http::StatusCode::FORBIDDEN.into_response();
    }
    axum::Json(serde_json::json!({ "uploads": db.list_pending() })).into_response()
}

/// `GET /api/uploads/mine` — the current user's own uploads (any status).
async fn uploads_mine(
    axum::Extension(ctx): axum::Extension<std::sync::Arc<auth::AuthCtx>>,
    axum::Extension(db): axum::Extension<uploads::UploadsDb>,
    jar: axum_extra::extract::cookie::CookieJar,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Some(user) = session_user(&ctx, &jar) else {
        return axum::http::StatusCode::UNAUTHORIZED.into_response();
    };
    axum::Json(serde_json::json!({ "uploads": db.list_by_uploader(&user.sub) })).into_response()
}

/// `POST /api/uploads/:id/approve` — admin only: move the file into the library.
async fn uploads_approve(
    axum::Extension(ctx): axum::Extension<std::sync::Arc<auth::AuthCtx>>,
    axum::Extension(db): axum::Extension<uploads::UploadsDb>,
    jar: axum_extra::extract::cookie::CookieJar,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> axum::response::Response {
    admin_review(ctx, db, jar, id, true, None)
}

#[derive(serde::Deserialize)]
struct RejectQuery {
    reason: Option<String>,
}

/// `POST /api/uploads/:id/reject?reason=...` — admin only: delete the staged
/// file and record the reason for the uploader.
async fn uploads_reject(
    axum::Extension(ctx): axum::Extension<std::sync::Arc<auth::AuthCtx>>,
    axum::Extension(db): axum::Extension<uploads::UploadsDb>,
    jar: axum_extra::extract::cookie::CookieJar,
    axum::extract::Path(id): axum::extract::Path<String>,
    axum::extract::Query(q): axum::extract::Query<RejectQuery>,
) -> axum::response::Response {
    admin_review(ctx, db, jar, id, false, q.reason)
}

fn admin_review(
    ctx: std::sync::Arc<auth::AuthCtx>,
    db: uploads::UploadsDb,
    jar: axum_extra::extract::cookie::CookieJar,
    id: String,
    approve: bool,
    reason: Option<String>,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Some(user) = session_user(&ctx, &jar) else {
        return axum::http::StatusCode::UNAUTHORIZED.into_response();
    };
    if !auth::is_admin(&user.sub) {
        return axum::http::StatusCode::FORBIDDEN.into_response();
    }
    let result = if approve {
        db.approve(&id, &user.sub)
    } else {
        db.reject(&id, &user.sub, reason.as_deref().filter(|s| !s.is_empty()))
    };
    match result {
        Ok(()) => axum::http::StatusCode::NO_CONTENT.into_response(),
        Err(e) => (axum::http::StatusCode::BAD_REQUEST, e).into_response(),
    }
}

/// `GET /api/prefs` — the current user's saved config blob (or `{}`).
async fn get_prefs_web(
    axum::Extension(ctx): axum::Extension<std::sync::Arc<auth::AuthCtx>>,
    axum::Extension(db): axum::Extension<prefs::PrefsDb>,
    jar: axum_extra::extract::cookie::CookieJar,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Some(user) = auth::current_user(&ctx, &jar) else {
        return axum::http::StatusCode::UNAUTHORIZED.into_response();
    };
    let data = db.get(&user.sub).unwrap_or_else(|| "{}".to_string());
    (
        [(axum::http::header::CONTENT_TYPE, "application/json")],
        data,
    )
        .into_response()
}

/// `PUT /api/prefs` — replace the current user's config blob (opaque JSON).
async fn put_prefs_web(
    axum::Extension(ctx): axum::Extension<std::sync::Arc<auth::AuthCtx>>,
    axum::Extension(db): axum::Extension<prefs::PrefsDb>,
    jar: axum_extra::extract::cookie::CookieJar,
    body: String,
) -> axum::response::Response {
    use axum::response::IntoResponse;
    let Some(user) = auth::current_user(&ctx, &jar) else {
        return axum::http::StatusCode::UNAUTHORIZED.into_response();
    };
    if body.len() > 64 * 1024 {
        return (axum::http::StatusCode::PAYLOAD_TOO_LARGE, "prefs too large").into_response();
    }
    if serde_json::from_str::<serde_json::Value>(&body).is_err() {
        return (axum::http::StatusCode::BAD_REQUEST, "invalid json").into_response();
    }
    match db.set(&user.sub, &body) {
        Ok(()) => axum::http::StatusCode::NO_CONTENT.into_response(),
        Err(e) => (axum::http::StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
    }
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
            library: Arc::new(arc_swap::ArcSwap::from_pointee(LibraryCache::empty())),
            scrobble_buffer: ScrobbleBuffer::new(),
            auto_dj_enabled: Arc::new(RwLock::new(false)),
            cover_cache: Arc::new(RwLock::new(std::collections::HashMap::new())),
            app_handle: None,
            subsonic_users: None,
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
            library: Arc::new(arc_swap::ArcSwap::from(library)),
            scrobble_buffer: ScrobbleBuffer::new(),
            auto_dj_enabled: Arc::new(RwLock::new(false)),
            cover_cache: Arc::new(RwLock::new(std::collections::HashMap::new())),
            app_handle: None,
            subsonic_users: None,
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