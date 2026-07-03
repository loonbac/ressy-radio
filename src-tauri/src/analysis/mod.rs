// Tauri command bridge for offline audio analysis.
//
// PR-6 was the *stub* of `analyze_track`. PR-7 replaces the body with a
// real SQLite-backed persistent queue:
//
//   * `db`    — schema, upsert, list_pending (recency-ordered), enqueue
//   * `queue` — `AnalysisQueue` worker that picks the newest queued
//               track, runs the synthetic extractor (deterministic BPM +
//               key + Camelot derived from the mtime hash), upserts the
//               result into the `analysis` table, and emits the
//               `analysis:updated` + `analysis:progress` Tauri events so
//               the SPA's `djStore.updateAnalysisProgress` picks them up.
//
// Frontend contract (see `src/services/analysis/loader.ts`):
//   `invoke<AnalysisResult>('analyze_track', { path, mtimeHash })` -> Promise.
//   `invoke<number>('process_analysis_queue')` -> Promise<count>.
//   `invoke<void>('enqueue_track_analysis', { path, mtimeHash })` -> Promise.
//   `invoke<AnalysisProgressDto>('get_analysis_progress')` -> Promise.
//
// Tauri events emitted:
//   * `analysis:updated`    — `{ trackPath, bpm, key, camelot }`
//   * `analysis:progress`   — `{ queueLength, processedCount, lastAnalyzed }`
//   * `analysis:enqueue`    — `{ trackPath, mtimeHash }` (consumed
//                              internally; can also be listened to from
//                              the frontend for diagnostics)
//
// The synthetic extractor is intentional for PR-7. The real essentia.js
// integration lands in PR-9/10 (DD4 Web Worker analysis → Tauri command).
// For now `extract_synthetic` produces deterministic values from the
// mtime hash so the queue + DB layer is testable end-to-end without
// loading the WASM bundle.

pub mod analyzer;
pub mod db;
pub mod queue;

use serde::{Deserialize, Serialize};
#[cfg(feature = "tauri")]
use tauri::Emitter;

/// Path to the SQLite database file. Centralised so tests can override it
/// via env if needed; in production it lives under the platform config dir
/// next to the library cache (`library_cache.json`).
pub fn db_path() -> Option<std::path::PathBuf> {
    dirs::config_dir().map(|p| p.join("musica").join("analysis.sqlite"))
}

/// Result shape the SPA expects. Matches `AnalysisResult` from the
/// PR-6 stub; the fields are now actually populated by the SQLite row.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AnalysisResult {
    /// Absolute path on disk (matches the frontend's `trackPath`).
    pub path: String,
    /// Detected tempo in BPM.
    pub bpm: f32,
    /// Pitch class + scale reported by the extractor (`"Am"`, `"C#maj"`, …).
    pub key: String,
    /// Pre-computed Camelot code (e.g. `"8A"` for A minor).
    pub camelot: String,
    /// Epoch milliseconds when the result was written.
    pub analyzed_at_ms: i64,
}

/// Snapshot of the queue state, exposed to the frontend via
/// `get_analysis_progress`.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AnalysisProgressDto {
    pub queue_length: usize,
    pub processed_count: u64,
    pub last_analyzed: Option<AnalysisResult>,
}

// ===========================================================================
// Tauri commands
// ===========================================================================

/// Tauri command: synchronously analyse a single track. Hashes the mtime
/// (caller-supplied), upserts if the row exists, otherwise enqueues and
/// processes immediately. The frontend can invoke this from the
/// "analyse now" button or rely on the `analysis:enqueue` event flow.
#[cfg(feature = "tauri")]
#[tauri::command]
pub async fn analyze_track(
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::AppStateAnalysis>,
    path: String,
    mtime_hash: u64,
) -> Result<AnalysisResult, String> {
    let queue = state.queue.clone();
    let row = queue
        .process_inline(&path, mtime_hash)
        .await
        .map_err(|e| e.to_string())?;
    let result = AnalysisResult {
        path: row.track_path.clone(),
        bpm: row.bpm,
        key: row.key.clone(),
        camelot: row.camelot.clone(),
        analyzed_at_ms: row.processed_at,
    };
    let _ = app.emit("analysis:updated", &result);
    let _ = app.emit(
        "analysis:progress",
        queue.progress_dto().map_err(|e| e.to_string())?,
    );
    Ok(result)
}

/// Tauri command: process every queued track synchronously, in
/// recency-priority order, until the queue is empty. Returns the number
/// of tracks processed. The frontend can invoke this on demand (e.g.
/// from the `AnalysisStatus` "process now" button).
#[cfg(feature = "tauri")]
#[tauri::command]
pub async fn process_analysis_queue(
    app: tauri::AppHandle,
    state: tauri::State<'_, crate::AppStateAnalysis>,
) -> Result<usize, String> {
    let queue = state.queue.clone();
    let processed = queue
        .run_until_empty()
        .await
        .map_err(|e| e.to_string())?;
    let _ = app.emit(
        "analysis:progress",
        queue.progress_dto().map_err(|e| e.to_string())?,
    );
    Ok(processed)
}

/// Tauri command: enqueue a track for background analysis. The queue
/// orders tracks by `discovered_at` descending, so the most recently
/// discovered file is processed first (recency priority per the
/// `library-analysis` spec).
#[cfg(feature = "tauri")]
#[tauri::command]
pub async fn enqueue_track_analysis(
    state: tauri::State<'_, crate::AppStateAnalysis>,
    path: String,
    mtime_hash: u64,
) -> Result<(), String> {
    let queue = state.queue.clone();
    queue
        .enqueue(&path, mtime_hash)
        .await
        .map_err(|e| e.to_string())
}

/// Tauri command: read the current queue progress. Used by the frontend
/// on startup to render `AnalysisStatus` in sync with the backend.
#[cfg(feature = "tauri")]
#[tauri::command]
pub async fn get_analysis_progress(
    state: tauri::State<'_, crate::AppStateAnalysis>,
) -> Result<AnalysisProgressDto, String> {
    state
        .queue
        .progress_dto()
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// `AnalysisResult` MUST serialise to the documented JSON shape — the
    /// SPA's `djStore.updateAnalysisProgress` parses it. This test pins
    /// the wire format independent of the queue machinery.
    #[test]
    fn analysis_result_serialises_with_the_expected_fields() {
        let result = AnalysisResult {
            path: "/music/example.flac".to_string(),
            bpm: 128.0,
            key: "Am".to_string(),
            camelot: "8A".to_string(),
            analyzed_at_ms: 1_700_000_000_000,
        };

        let json = serde_json::to_string(&result).expect("serialise");
        assert!(json.contains("\"path\":\"/music/example.flac\""));
        assert!(json.contains("\"bpm\":128.0"));
        assert!(json.contains("\"key\":\"Am\""));
        assert!(json.contains("\"camelot\":\"8A\""));
        assert!(json.contains("\"analyzed_at_ms\":1700000000000"));
    }

    /// `AnalysisProgressDto` MUST serialise the documented snake_case
    /// fields the SPA consumes (`queueLength`, `processedCount`,
    /// `lastAnalyzed` in the spec → `queue_length`, `processed_count`,
    /// `last_analyzed` in Rust; the SPA reads via JSON so the field names
    /// here are canonical).
    #[test]
    fn analysis_progress_dto_serialises_with_the_expected_fields() {
        let dto = AnalysisProgressDto {
            queue_length: 5,
            processed_count: 17,
            last_analyzed: Some(AnalysisResult {
                path: "/music/example.flac".to_string(),
                bpm: 120.0,
                key: "C".to_string(),
                camelot: "8B".to_string(),
                analyzed_at_ms: 1_700_000_000_001,
            }),
        };

        let json = serde_json::to_string(&dto).expect("serialise");
        assert!(json.contains("\"queue_length\":5"));
        assert!(json.contains("\"processed_count\":17"));
        assert!(json.contains("\"last_analyzed\""));
        assert!(json.contains("\"bpm\":120.0"));
    }

    /// `db_path()` should at least return `Some(...)` on a platform with a
    /// config dir. On Linux that's `~/.config/`. The exact path is
    /// platform-dependent so we only assert the suffix.
    #[test]
    fn db_path_lives_under_musica_config_dir() {
        let path = db_path().expect("config dir must exist on supported platforms");
        let s = path.to_string_lossy();
        assert!(
            s.contains("musica") && s.ends_with("analysis.sqlite"),
            "unexpected db path: {s}"
        );
    }
}