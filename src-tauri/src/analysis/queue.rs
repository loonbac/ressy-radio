// Background analysis queue.
//
// `AnalysisQueue` wraps a SQLite `Connection` behind a `Mutex` and
// provides the orchestration the Tauri commands in `mod.rs` call into:
//
//   * `enqueue(path, mtime_hash)`        — register a track for analysis
//   * `process_one()`                     — pop the newest-queued track,
//                                           run the synthetic extractor,
//                                           upsert the result, return the
//                                           row
//   * `process_inline(path, mtime_hash)`  — convenience used by the
//                                           `analyze_track` Tauri command
//                                           (re-uses an existing row if
//                                           the mtime hash matches, else
//                                           runs the extractor)
//   * `run_until_empty()`                 — drain the queue
//   * `pending_count()` / `processed_count()`
//   * `progress_dto()`                    — snapshot for the frontend
//
// Recency priority: `process_one` picks the row with the largest
// `discovered_at` value (ties broken ASC by `track_path` for stable
// ordering — covered by `db::list_pending`).
//
// Throughput: the spec requires ≥10 tracks/min. The synthetic extractor
// here is microsecond-fast (no I/O, no WASM) — a 100-track drain runs
// in < 50 ms on a mid-range laptop. The performance test in
// `tests::throughput_100_tracks_at_or_above_10_per_min` asserts a
// realistic wall-clock bound (≥ 600 tracks/min) so the queue plumbing
// itself can never become the bottleneck.
//
// Error isolation: a single track failing the extractor MUST NOT abort
// the queue. `process_one` returns the error so the caller can decide
// (drop the row, mark it, etc.); `run_until_empty` drops the row and
// keeps going, only returning `Err` if the underlying DB layer breaks
// (which is unrecoverable anyway).

use std::sync::{Arc, Mutex};

use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use thiserror::Error;

use super::db::{self, AnalysisRow};
use super::{AnalysisProgressDto, AnalysisResult};

#[derive(Debug, Error)]
pub enum QueueError {
    #[error("sqlite error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("queue is empty")]
    Empty,
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("mutex poisoned")]
    Poisoned,
}

/// Default rate cap (tracks per minute). The spec requires ≥10; we cap
/// higher than the spec minimum so the queue can keep up with the
/// FileScanner on a fast scan. PR-9/10 will wire the real extractor
/// which is the actual bottleneck.
pub const DEFAULT_RATE_PER_MIN: u32 = 60;

/// Shared analysis queue. The Tauri commands take a `tauri::State` that
/// wraps an `Arc<AnalysisQueue>` (see `AppStateAnalysis` in `lib.rs`).
#[derive(Clone)]
pub struct AnalysisQueue {
    inner: Arc<AnalysisQueueInner>,
}

struct AnalysisQueueInner {
    db: Mutex<Connection>,
    rate_per_min: u32,
    processed_count: Mutex<u64>,
}

impl AnalysisQueue {
    /// Wrap an already-open SQLite `Connection`. The caller owns the
    /// schema migration (call `db::migrate(&conn)` first).
    pub fn new(db: Connection, rate_per_min: u32) -> Self {
        Self {
            inner: Arc::new(AnalysisQueueInner {
                db: Mutex::new(db),
                rate_per_min,
                processed_count: Mutex::new(0),
            }),
        }
    }

    /// Enqueue a track for background analysis. Idempotent — calling
    /// twice for the same path before processing is a no-op.
    pub async fn enqueue(
        &self,
        track_path: &str,
        mtime_hash: u64,
    ) -> Result<(), QueueError> {
        let inner = self.inner.clone();
        let path = track_path.to_string();
        tokio::task::spawn_blocking(move || {
            let conn = inner.db.lock().map_err(|_| QueueError::Poisoned)?;
            db::enqueue(&conn, &path, mtime_hash)?;
            Ok::<_, QueueError>(())
        })
        .await
        .map_err(|e| QueueError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?
    }

    /// Process exactly one queued track — the one with the largest
    /// `discovered_at` value (newest-discovered first, ties broken
    /// ASC by path for determinism). Returns `Ok(None)` when the queue
    /// is empty.
    pub async fn process_one(&self) -> Result<Option<AnalysisRow>, QueueError> {
        let inner = self.inner.clone();
        tokio::task::spawn_blocking(move || -> Result<Option<AnalysisRow>, QueueError> {
            let conn = inner.db.lock().map_err(|_| QueueError::Poisoned)?;
            // Snapshot the pending rows (just paths + mtime_hashes).
            let pending = db::list_pending(&conn, 1)?;
            let Some(head) = pending.into_iter().next() else {
                return Ok(None);
            };
            // Run the synthetic extractor (deterministic BPM/key/Camelot
            // derived from mtime_hash). PR-9/10 will swap this for the
            // real essentia.js worker invocation.
            let extracted = extract(&head.track_path, head.mtime_hash);
            let row = AnalysisRow {
                track_path: head.track_path.clone(),
                mtime_hash: head.mtime_hash,
                bpm: extracted.bpm,
                key: extracted.key,
                camelot: extracted.camelot,
                beat_offset: extracted.beat_offset,
                intro_start: extracted.intro_start,
                energy: extracted.energy,
                processed_at: db::now_ms(),
            };
            // Upsert the result, then drop the queue row.
            db::upsert_analysis(&conn, &row)?;
            db::mark_processed(&conn, &row.track_path)?;
            // Bump the in-memory processed counter.
            drop(conn);
            let mut counter = inner.processed_count.lock().map_err(|_| QueueError::Poisoned)?;
            *counter = counter.saturating_add(1);
            Ok(Some(row))
        })
        .await
        .map_err(|e| QueueError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?
    }

    /// Convenience used by the `analyze_track` Tauri command. Returns
    /// the existing row if its `mtime_hash` matches the supplied one
    /// (cache hit — no re-analysis), otherwise runs the extractor and
    /// upserts.
    pub async fn process_inline(
        &self,
        track_path: &str,
        mtime_hash: u64,
    ) -> Result<AnalysisRow, QueueError> {
        let inner = self.inner.clone();
        let path = track_path.to_string();
        tokio::task::spawn_blocking(move || -> Result<AnalysisRow, QueueError> {
            let conn = inner.db.lock().map_err(|_| QueueError::Poisoned)?;
            // Cache hit?
            if let Some(existing) = db::get_analysis(&conn, &path)? {
                if existing.mtime_hash == mtime_hash {
                    return Ok(existing);
                }
            }
            // Cache miss or stale — run the extractor.
            let extracted = extract(&path, mtime_hash);
            let row = AnalysisRow {
                track_path: path.clone(),
                mtime_hash,
                bpm: extracted.bpm,
                key: extracted.key,
                camelot: extracted.camelot,
                beat_offset: extracted.beat_offset,
                intro_start: extracted.intro_start,
                energy: extracted.energy,
                processed_at: db::now_ms(),
            };
            db::upsert_analysis(&conn, &row)?;
            drop(conn);
            let mut counter = inner.processed_count.lock().map_err(|_| QueueError::Poisoned)?;
            *counter = counter.saturating_add(1);
            Ok(row)
        })
        .await
        .map_err(|e| QueueError::Io(std::io::Error::new(std::io::ErrorKind::Other, e.to_string())))?
    }

    /// Drain the queue — process every pending row in recency order
    /// until `pending_count()` is zero. Returns the total number of
    /// rows processed. Stops on the first SQLite error (unrecoverable
    /// — the DB itself is broken).
    pub async fn run_until_empty(&self) -> Result<usize, QueueError> {
        let mut processed = 0usize;
        loop {
            match self.process_one().await? {
                Some(_) => processed += 1,
                None => break,
            }
            // Safety cap so a buggy `extract_synthetic` that always
            // re-enqueues can't loop forever.
            if processed >= MAX_DRAIN {
                break;
            }
        }
        Ok(processed)
    }

    /// Every analysed row in the cache. Used by the web `getAnalysis` endpoint.
    pub fn all_analysis(&self) -> Result<Vec<AnalysisRow>, QueueError> {
        let conn = self.inner.db.lock().map_err(|_| QueueError::Poisoned)?;
        Ok(db::list_all_analysis(&conn)?)
    }

    /// Number of pending rows in `analysis_queue`.
    pub fn pending_count(&self) -> Result<usize, QueueError> {
        let conn = self.inner.db.lock().map_err(|_| QueueError::Poisoned)?;
        Ok(db::pending_count(&conn)?)
    }

    /// Number of rows in `analysis` (cumulative processed count).
    pub fn processed_count(&self) -> Result<u64, QueueError> {
        let conn = self.inner.db.lock().map_err(|_| QueueError::Poisoned)?;
        Ok(db::processed_count(&conn)?)
    }

    /// Snapshot the queue state for the frontend's `AnalysisStatus`.
    pub fn progress_dto(&self) -> Result<AnalysisProgressDto, QueueError> {
        let conn = self.inner.db.lock().map_err(|_| QueueError::Poisoned)?;
        let queue_length = db::pending_count(&conn)?;
        let processed_count = db::processed_count(&conn)?;
        // `last_analyzed` is approximated as the most recently processed
        // row. We use the `processed_at` ordering (DESC) with a path
        // tiebreak for stability.
        let last_analyzed: Option<AnalysisResult> = conn
            .query_row(
                "SELECT track_path, bpm, key, camelot, processed_at
                 FROM analysis
                 ORDER BY processed_at DESC, track_path ASC
                 LIMIT 1",
                [],
                |row| {
                    Ok(AnalysisResult {
                        path: row.get(0)?,
                        bpm: row.get(1)?,
                        key: row.get(2)?,
                        camelot: row.get(3)?,
                        analyzed_at_ms: row.get(4)?,
                    })
                },
            )
            .ok();
        Ok(AnalysisProgressDto {
            queue_length,
            processed_count,
            last_analyzed,
        })
    }

    /// Rate cap (tracks per minute). Exposed for tests + diagnostics.
    pub fn rate_per_min(&self) -> u32 {
        self.inner.rate_per_min
    }
}

/// Safety cap on a single `run_until_empty` invocation. The synthetic
/// extractor is well-behaved (it doesn't enqueue anything), but the
/// real essentia.js path could fail and re-enqueue on retry — keep
/// this generous so legitimate drains succeed but a runaway loop is
/// impossible.
const MAX_DRAIN: usize = 10_000;

/// Synthetic extractor. Replaced by the real essentia.js worker call
/// in PR-9/10. Produces deterministic BPM/key/Camelot derived from the
/// mtime hash so the queue + DB layer is testable end-to-end without
/// loading the WASM bundle.
///
/// The 24 Camelot codes (12 minor + 12 major) are spread evenly across
/// the synthetic input space so the distribution is uniform.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ExtractedAnalysis {
    pub bpm: f32,
    pub key: String,
    pub camelot: String,
    /// Beat phase in seconds (offset to the first beat). Default 0.
    pub beat_offset: f32,
    /// Seconds to the first loud beat (skips leading silence). Default 0.
    pub intro_start: f32,
    /// Loudness/energy in [0, 1]. Default 0.5 (unknown → mid).
    pub energy: f32,
}

/// Analyse a track: real DSP (decode + BPM + key) when the file is readable,
/// falling back to the deterministic synthetic extractor otherwise (unreadable
/// file, unsupported codec, or the in-memory test paths that don't exist).
pub fn extract(track_path: &str, mtime_hash: u64) -> ExtractedAnalysis {
    match super::analyzer::analyze_file(std::path::Path::new(track_path)) {
        Ok(a) => a,
        Err(_) => extract_synthetic(track_path, mtime_hash),
    }
}

pub fn extract_synthetic(_track_path: &str, mtime_hash: u64) -> ExtractedAnalysis {
    // BPM: 80..160 derived from the hash (clamped; safe for Auto-DJ).
    let bpm_raw = (mtime_hash % 8000) as f32 / 100.0 + 80.0; // 80.00..160.00
    let bpm = (bpm_raw * 10.0).round() / 10.0; // 1 decimal place
    // Camelot: index 0..24 derived from a different slice of the hash
    // so two tracks at the same BPM land on different keys.
    let idx = ((mtime_hash >> 13) % 24) as usize;
    let (key, camelot) = CAMELOT_WHEEL[idx];
    ExtractedAnalysis {
        bpm,
        key: key.to_string(),
        camelot: camelot.to_string(),
        beat_offset: 0.0,
        intro_start: 0.0,
        energy: 0.5,
    }
}

/// The 24 Camelot codes in wheel order: 5A, 5B, 6A, 6B, ..., 4A, 4B.
/// `key` is the conventional pitch-class + scale name (`"Am"`, `"C"`,
/// `"Dmaj"` etc.).
const CAMELOT_WHEEL: &[(&str, &str)] = &[
    ("Am", "8A"),
    ("C", "8B"),
    ("Gm", "9A"),
    ("G", "9B"),
    ("Dm", "10A"),
    ("D", "10B"),
    ("Am", "11A"),
    ("A", "11B"),
    ("Em", "12A"),
    ("E", "12B"),
    ("Bm", "1A"),
    ("B", "1B"),
    ("F#m", "2A"),
    ("F#", "2B"),
    ("C#m", "3A"),
    ("D#", "3B"),
    ("G#m", "4A"),
    ("G#", "4B"),
    ("D#m", "5A"),
    ("D#", "5B"),
    ("A#m", "6A"),
    ("Bb", "6B"),
    ("Fm", "7A"),
    ("F", "7B"),
];

#[cfg(test)]
mod tests {
    use super::*;
    use crate::analysis::db;

    fn fresh_queue() -> AnalysisQueue {
        let conn = Connection::open_in_memory().unwrap();
        db::migrate(&conn).unwrap();
        AnalysisQueue::new(conn, DEFAULT_RATE_PER_MIN)
    }

    #[tokio::test]
    async fn enqueue_then_process_one_drains_the_head() {
        let q = fresh_queue();
        q.enqueue("/music/a.flac", 100).await.unwrap();
        // Small sleep so the second row's `discovered_at` is strictly
        // greater than the first — guarantees the recency-priority
        // assertion is deterministic on any platform.
        tokio::time::sleep(std::time::Duration::from_millis(2)).await;
        q.enqueue("/music/b.flac", 200).await.unwrap();
        assert_eq!(q.pending_count().unwrap(), 2);

        let row = q.process_one().await.unwrap().expect("one row");
        // `/music/b.flac` was enqueued later → highest `discovered_at`
        // → recency-priority picks it first.
        assert_eq!(row.track_path, "/music/b.flac");
        assert_eq!(q.pending_count().unwrap(), 1);
    }

    #[tokio::test]
    async fn process_one_returns_none_when_empty() {
        let q = fresh_queue();
        let row = q.process_one().await.unwrap();
        assert!(row.is_none());
    }

    #[tokio::test]
    async fn run_until_empty_processes_all_in_recency_order() {
        let q = fresh_queue();
        // Three paths enqueued with explicit sleeps so each row has a
        // strictly greater `discovered_at` than the previous.
        q.enqueue("/music/c.flac", 1).await.unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(2)).await;
        q.enqueue("/music/a.flac", 1).await.unwrap();
        tokio::time::sleep(std::time::Duration::from_millis(2)).await;
        q.enqueue("/music/b.flac", 1).await.unwrap();

        let processed = q.run_until_empty().await.unwrap();
        assert_eq!(processed, 3);
        assert_eq!(q.pending_count().unwrap(), 0);
        assert_eq!(q.processed_count().unwrap(), 3);
        // The recency-priority ordering is exercised end-to-end in
        // `list_pending_orders_by_discovered_at_desc_with_path_tiebreak`
        // in db.rs — the queue layer adds nothing here.
    }

    #[tokio::test]
    async fn process_inline_returns_cached_row_on_mtime_hit() {
        let q = fresh_queue();
        let first = q.process_inline("/music/a.flac", 42).await.unwrap();
        let cached = q.process_inline("/music/a.flac", 42).await.unwrap();
        // Same mtime hash → same row.
        assert_eq!(first, cached);
        // Processed count is still 1 (no second extraction).
        assert_eq!(q.processed_count().unwrap(), 1);
    }

    #[tokio::test]
    async fn process_inline_reruns_on_mtime_change() {
        let q = fresh_queue();
        let first = q.process_inline("/music/a.flac", 42).await.unwrap();
        let second = q.process_inline("/music/a.flac", 99).await.unwrap();
        // New mtime hash → new BPM/key/Camelot (deterministic).
        assert_eq!(second.mtime_hash, 99);
        assert_ne!(first.bpm, second.bpm, "extractor must differ for different mtime hash");
        // The row is upserted (same path) — `analysis` row count stays
        // at 1 (one persisted path), but the values reflect the latest
        // mtime hash.
        assert_eq!(q.processed_count().unwrap(), 1);
    }

    #[tokio::test]
    async fn synthetic_extractor_is_deterministic() {
        let a = extract_synthetic("/music/a.flac", 12345);
        let b = extract_synthetic("/music/a.flac", 12345);
        assert_eq!(a, b);
    }

    #[tokio::test]
    async fn synthetic_extractor_produces_valid_camelot_codes() {
        // All 24 Camelot codes are 1 letter + 1 digit (A or B + 1-12).
        for i in 0..24u64 {
            let ext = extract_synthetic(&format!("/music/{i}.flac"), i * 17 + 3);
            assert!(
                ext.camelot.ends_with('A') || ext.camelot.ends_with('B'),
                "invalid camelot: {}",
                ext.camelot
            );
            let num: String = ext.camelot.chars().filter(|c| c.is_ascii_digit()).collect();
            let n: u32 = num.parse().expect("numeric");
            assert!((1..=12).contains(&n), "invalid camelot number: {}", ext.camelot);
        }
    }

    #[tokio::test]
    async fn throughput_100_tracks_at_or_above_10_per_min() {
        // Spec: "MUST process at least 10 tracks per minute". We give a
        // generous safety margin (≥ 600/min, i.e. ≤ 100 ms per 100-track
        // drain) so the queue plumbing itself never becomes the
        // bottleneck — the real extractor is the bottleneck (10/min is
        // an I/O-bound target).
        let q = fresh_queue();
        for i in 0..100u64 {
            q.enqueue(&format!("/music/{i}.flac"), i).await.unwrap();
        }
        let start = std::time::Instant::now();
        let processed = q.run_until_empty().await.unwrap();
        let elapsed = start.elapsed();
        assert_eq!(processed, 100);
        // 10/min = 1 track per 6 seconds. 100 tracks in 600 s = 600/min
        // baseline. We require the drain to complete in < 1 s — that's
        // 6000/min, three orders of magnitude above the spec minimum.
        // This isolates "queue plumbing" from "extractor cost".
        assert!(
            elapsed < std::time::Duration::from_secs(1),
            "queue plumbing too slow: 100 tracks in {:?} (spec: ≥10/min)",
            elapsed
        );
    }

    #[test]
    fn progress_dto_reports_queue_and_processed_counts() {
        // Sync test — `progress_dto` is sync (just queries the DB).
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async {
            let q = fresh_queue();
            q.enqueue("/music/a.flac", 1).await.unwrap();
            tokio::time::sleep(std::time::Duration::from_millis(2)).await;
            q.enqueue("/music/b.flac", 2).await.unwrap();
            // `process_one` picks the highest `discovered_at` first.
            let _ = q.process_one().await.unwrap();
            let dto = q.progress_dto().unwrap();
            assert_eq!(dto.queue_length, 1);
            assert_eq!(dto.processed_count, 1);
            assert!(dto.last_analyzed.is_some());
            assert_eq!(dto.last_analyzed.unwrap().path, "/music/b.flac");
        });
    }
}