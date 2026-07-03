// SQLite persistence for the analysis pipeline.
//
// Schema (created idempotently by `migrate`):
//
//   CREATE TABLE analysis (
//       track_path TEXT PRIMARY KEY,
//       mtime_hash INTEGER NOT NULL,
//       bpm REAL NOT NULL,
//       key TEXT NOT NULL,
//       camelot TEXT NOT NULL,
//       processed_at INTEGER NOT NULL
//   );
//
//   CREATE TABLE analysis_queue (
//       track_path TEXT PRIMARY KEY,
//       mtime_hash INTEGER NOT NULL,
//       enqueued_at INTEGER NOT NULL,
//       discovered_at INTEGER NOT NULL
//   );
//
//   CREATE INDEX idx_queue_discovered ON analysis_queue(discovered_at DESC);
//
// Design notes:
//   * The `analysis` table is the *cache of results* — one row per file,
//     keyed by `track_path`. Re-analysis updates the row in place when the
//     `mtime_hash` changes.
//   * The `analysis_queue` table is the *work queue* — pending analyses
//     ordered by `discovered_at` descending so the queue worker picks the
//     most recently discovered track first (recency priority per the
//     `library-analysis` spec requirement).
//   * We use the `bundled` feature so SQLite is statically linked — no
//     system-level libsqlite3 dependency on user machines.
//   * All public functions take `&Connection` so the queue can wrap it in
//     a `Mutex` and serialise access. The queue holds the Mutex
//     internally; tests can pass a plain `Connection` directly.

use std::path::Path;

use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};

/// One row of the `analysis` table — the persisted result for a single
/// track. The `processed_at` field is epoch milliseconds (UTC).
#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
pub struct AnalysisRow {
    pub track_path: String,
    pub mtime_hash: u64,
    pub bpm: f32,
    pub key: String,
    pub camelot: String,
    /// Seconds from the file start to the first beat (beat phase) — used to
    /// align downbeats when beat-matching an Auto-DJ transition.
    pub beat_offset: f32,
    /// Seconds to the first loud beat (skips leading silence / spoken intros)
    /// — where the incoming track should start in a mix.
    pub intro_start: f32,
    /// Overall loudness/energy in `[0, 1]` — used for energy-aware selection.
    pub energy: f32,
    pub processed_at: i64,
}

/// Open (or create) the analysis SQLite database at `path`. The file and
/// parent directory are created on demand. The connection has WAL mode
/// enabled and a 5 s busy timeout so concurrent readers don't block
/// indefinitely on a writer.
pub fn open_db(path: &Path) -> Result<Connection, rusqlite::Error> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| {
            rusqlite::Error::ToSqlConversionFailure(Box::new(std::io::Error::new(
                std::io::ErrorKind::Other,
                format!("create_dir_all failed: {e}"),
            )))
        })?;
    }
    let conn = Connection::open(path)?;
    // WAL: readers don't block writers (and vice versa) — critical for the
    // background queue + on-demand `analyze_track` calls from the UI.
    conn.pragma_update(None, "journal_mode", "WAL")?;
    // 5 s busy timeout: if a write transaction is in flight, callers wait
    // instead of failing with SQLITE_BUSY.
    conn.pragma_update(None, "busy_timeout", 5000)?;
    // Foreign keys are off — we don't have any.
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    Ok(conn)
}

/// Idempotent schema migration. Safe to call on every startup.
pub fn migrate(conn: &Connection) -> Result<(), rusqlite::Error> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS analysis (
            track_path    TEXT PRIMARY KEY,
            mtime_hash    INTEGER NOT NULL,
            bpm           REAL NOT NULL,
            key           TEXT NOT NULL,
            camelot       TEXT NOT NULL,
            beat_offset   REAL NOT NULL DEFAULT 0,
            intro_start   REAL NOT NULL DEFAULT 0,
            energy        REAL NOT NULL DEFAULT 0,
            processed_at  INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS analysis_queue (
            track_path    TEXT PRIMARY KEY,
            mtime_hash    INTEGER NOT NULL,
            enqueued_at   INTEGER NOT NULL,
            discovered_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_queue_discovered
            ON analysis_queue(discovered_at DESC);
        "#,
    )?;
    // Add the columns to a pre-existing `analysis` table (created before these
    // fields existed). SQLite has no "ADD COLUMN IF NOT EXISTS", so we run each
    // ALTER and ignore the "duplicate column" error when it's already there.
    for col in [
        "ALTER TABLE analysis ADD COLUMN beat_offset REAL NOT NULL DEFAULT 0",
        "ALTER TABLE analysis ADD COLUMN intro_start REAL NOT NULL DEFAULT 0",
        "ALTER TABLE analysis ADD COLUMN energy REAL NOT NULL DEFAULT 0",
    ] {
        let _ = conn.execute(col, []);
    }
    Ok(())
}

/// Upsert an analysis result. If the row already exists for `track_path`
/// the values are replaced (idempotent re-analysis on the same path).
pub fn upsert_analysis(conn: &Connection, a: &AnalysisRow) -> Result<(), rusqlite::Error> {
    conn.execute(
        r#"
        INSERT INTO analysis (track_path, mtime_hash, bpm, key, camelot, beat_offset, intro_start, energy, processed_at)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
        ON CONFLICT(track_path) DO UPDATE SET
            mtime_hash   = excluded.mtime_hash,
            bpm          = excluded.bpm,
            key          = excluded.key,
            camelot      = excluded.camelot,
            beat_offset  = excluded.beat_offset,
            intro_start  = excluded.intro_start,
            energy       = excluded.energy,
            processed_at = excluded.processed_at
        "#,
        params![
            a.track_path,
            a.mtime_hash as i64,
            a.bpm,
            a.key,
            a.camelot,
            a.beat_offset,
            a.intro_start,
            a.energy,
            a.processed_at
        ],
    )?;
    Ok(())
}

/// Look up a single analysis row by path. Returns `Ok(None)` when the
/// track hasn't been analysed yet.
pub fn get_analysis(
    conn: &Connection,
    track_path: &str,
) -> Result<Option<AnalysisRow>, rusqlite::Error> {
    conn.query_row(
        r#"
        SELECT track_path, mtime_hash, bpm, key, camelot, beat_offset, intro_start, energy, processed_at
        FROM analysis
        WHERE track_path = ?1
        "#,
        params![track_path],
        row_to_analysis,
    )
    .optional()
}

/// List every analysed row (the full `analysis` cache). Used by the web
/// server's `getAnalysis` endpoint to hand the whole set to the SPA at once.
pub fn list_all_analysis(conn: &Connection) -> Result<Vec<AnalysisRow>, rusqlite::Error> {
    let mut stmt = conn.prepare(
        r#"
        SELECT track_path, mtime_hash, bpm, key, camelot, beat_offset, intro_start, energy, processed_at
        FROM analysis
        "#,
    )?;
    let rows = stmt.query_map([], row_to_analysis)?;
    rows.collect()
}

/// List up to `limit` pending queue rows ordered by `discovered_at`
/// DESC (recency priority — newest file first). Used by the queue
/// worker and by tests that want to assert the ordering.
pub fn list_pending(
    conn: &Connection,
    limit: usize,
) -> Result<Vec<AnalysisRow>, rusqlite::Error> {
    // The queue table only carries `track_path` + mtime_hash; the
    // "AnalysisRow" shape is convenient for callers, so we materialise
    // the rest with empty/default values. The `bpm`/`key`/`camelot`/
    // `processed_at` are placeholders — callers consuming pending rows
    // only need the path/mtime; tests that need the full row should
    // wait for the result via `get_analysis` after `process_one`.
    let mut stmt = conn.prepare(
        r#"
        SELECT track_path, mtime_hash
        FROM analysis_queue
        ORDER BY discovered_at DESC, track_path ASC
        LIMIT ?1
        "#,
    )?;
    let rows = stmt
        .query_map(params![limit as i64], |row| {
            Ok(AnalysisRow {
                track_path: row.get(0)?,
                mtime_hash: row.get::<_, i64>(1)? as u64,
                bpm: 0.0,
                key: String::new(),
                camelot: String::new(),
                beat_offset: 0.0,
                intro_start: 0.0,
                energy: 0.0,
                processed_at: 0,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Mark a queued row as processed by deleting it from `analysis_queue`.
/// The actual result row lives in `analysis` (separate table).
pub fn mark_processed(conn: &Connection, track_path: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "DELETE FROM analysis_queue WHERE track_path = ?1",
        params![track_path],
    )?;
    Ok(())
}

/// Enqueue a track for analysis. If the path is already queued, the row
/// is left untouched (idempotent — calling `enqueue` repeatedly for the
/// same track before it's processed is a no-op).
pub fn enqueue(
    conn: &Connection,
    track_path: &str,
    mtime_hash: u64,
) -> Result<(), rusqlite::Error> {
    let now = now_ms();
    conn.execute(
        r#"
        INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
        VALUES (?1, ?2, ?3, ?3)
        ON CONFLICT(track_path) DO NOTHING
        "#,
        params![track_path, mtime_hash as i64, now],
    )?;
    Ok(())
}

/// Remove a queued row without writing a result (used by the worker
/// when the extractor fails — the row is dropped so a manual
/// re-enqueue from the frontend can pick it up later).
pub fn drop_pending(conn: &Connection, track_path: &str) -> Result<(), rusqlite::Error> {
    conn.execute(
        "DELETE FROM analysis_queue WHERE track_path = ?1",
        params![track_path],
    )?;
    Ok(())
}

/// How many rows are pending in the queue.
pub fn pending_count(conn: &Connection) -> Result<usize, rusqlite::Error> {
    let n: i64 =
        conn.query_row("SELECT COUNT(*) FROM analysis_queue", [], |row| row.get(0))?;
    Ok(n.max(0) as usize)
}

/// How many rows have been analysed (results in the `analysis` table).
pub fn processed_count(conn: &Connection) -> Result<u64, rusqlite::Error> {
    let n: i64 = conn.query_row("SELECT COUNT(*) FROM analysis", [], |row| row.get(0))?;
    Ok(n.max(0) as u64)
}

/// Epoch milliseconds, UTC. Single source of truth for `processed_at` /
/// `enqueued_at` so the tests and the production code agree.
pub fn now_ms() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn row_to_analysis(row: &rusqlite::Row<'_>) -> rusqlite::Result<AnalysisRow> {
    Ok(AnalysisRow {
        track_path: row.get(0)?,
        mtime_hash: row.get::<_, i64>(1)? as u64,
        bpm: row.get(2)?,
        key: row.get(3)?,
        camelot: row.get(4)?,
        beat_offset: row.get(5)?,
        intro_start: row.get(6)?,
        energy: row.get(7)?,
        processed_at: row.get(8)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fresh_db() -> Connection {
        let conn = Connection::open_in_memory().expect("in-memory db");
        migrate(&conn).expect("migrate");
        conn
    }

    #[test]
    fn migrate_is_idempotent() {
        let conn = fresh_db();
        // Calling migrate twice must not fail.
        migrate(&conn).expect("second migrate");
        // Both tables exist.
        let names: Vec<String> = conn
            .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
            .unwrap()
            .query_map([], |row| row.get(0))
            .unwrap()
            .collect::<Result<_, _>>()
            .unwrap();
        assert!(names.iter().any(|n| n == "analysis"));
        assert!(names.iter().any(|n| n == "analysis_queue"));
    }

    #[test]
    fn upsert_then_get_roundtrip() {
        let conn = fresh_db();
        let row = AnalysisRow {
            track_path: "/music/a.flac".to_string(),
            mtime_hash: 42,
            bpm: 128.0,
            key: "Am".to_string(),
            camelot: "8A".to_string(),
            processed_at: 1_700_000_000_000,
            ..Default::default()
        };
        upsert_analysis(&conn, &row).expect("upsert");
        let got = get_analysis(&conn, "/music/a.flac")
            .expect("get")
            .expect("row present");
        assert_eq!(got, row);
    }

    #[test]
    fn upsert_overwrites_on_path_conflict() {
        let conn = fresh_db();
        let row = AnalysisRow {
            track_path: "/music/a.flac".to_string(),
            mtime_hash: 1,
            bpm: 120.0,
            key: "C".to_string(),
            camelot: "8B".to_string(),
            processed_at: 1,
            ..Default::default()
        };
        upsert_analysis(&conn, &row).unwrap();
        let updated = AnalysisRow {
            mtime_hash: 2,
            bpm: 140.0,
            key: "Dm".to_string(),
            camelot: "7A".to_string(),
            processed_at: 2,
            ..row.clone()
        };
        upsert_analysis(&conn, &updated).unwrap();
        let got = get_analysis(&conn, "/music/a.flac")
            .unwrap()
            .expect("row");
        assert_eq!(got, updated);
    }

    #[test]
    fn get_analysis_returns_none_when_absent() {
        let conn = fresh_db();
        let got = get_analysis(&conn, "/music/missing.flac").unwrap();
        assert!(got.is_none());
    }

    #[test]
    fn enqueue_is_idempotent_per_path() {
        let conn = fresh_db();
        enqueue(&conn, "/music/a.flac", 1).unwrap();
        enqueue(&conn, "/music/a.flac", 2).unwrap(); // same path, no-op
        assert_eq!(pending_count(&conn).unwrap(), 1);
    }

    #[test]
    fn list_pending_orders_by_discovered_at_desc_with_path_tiebreak() {
        let conn = fresh_db();
        // Three rows with explicit distinct discovered_at values so the
        // ordering is deterministic. The tiebreak is exercised by the
        // three-equal-discovered_at test below.
        conn.execute(
            "INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
             VALUES (?1, ?2, ?3, ?4)",
            params!["/music/a.flac", 1_i64, 1_i64, 1_000_i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
             VALUES (?1, ?2, ?3, ?4)",
            params!["/music/b.flac", 1_i64, 1_i64, 2_000_i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
             VALUES (?1, ?2, ?3, ?4)",
            params!["/music/c.flac", 1_i64, 1_i64, 3_000_i64],
        )
        .unwrap();
        let pending = list_pending(&conn, 10).unwrap();
        let paths: Vec<&str> = pending.iter().map(|p| p.track_path.as_str()).collect();
        // Newest first.
        assert_eq!(
            paths,
            vec!["/music/c.flac", "/music/b.flac", "/music/a.flac"],
            "queue must be ordered newest-discovered first"
        );
    }

    #[test]
    fn list_pending_breaks_ties_on_path_asc() {
        let conn = fresh_db();
        // Two paths with identical discovered_at — path tiebreak is ASC.
        conn.execute(
            "INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
             VALUES (?1, ?2, ?3, ?4)",
            params!["/music/b.flac", 1_i64, 1_i64, 5_000_i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
             VALUES (?1, ?2, ?3, ?4)",
            params!["/music/a.flac", 1_i64, 1_i64, 5_000_i64],
        )
        .unwrap();
        let pending = list_pending(&conn, 10).unwrap();
        let paths: Vec<&str> = pending.iter().map(|p| p.track_path.as_str()).collect();
        assert_eq!(paths, vec!["/music/a.flac", "/music/b.flac"]);
    }

    #[test]
    fn list_pending_recency_priority_with_explicit_timestamps() {
        // To exercise the discovered_at DESC ordering we need rows with
        // distinct timestamps. We bypass `enqueue()` (which stamps
        // now_ms()) and write directly so the ordering is deterministic.
        let conn = fresh_db();
        conn.execute(
            "INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
             VALUES (?1, ?2, ?3, ?4)",
            params!["/music/old.flac", 1_i64, 1_i64, 1_000_i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
             VALUES (?1, ?2, ?3, ?4)",
            params!["/music/newest.flac", 1_i64, 1_i64, 9_000_i64],
        )
        .unwrap();
        conn.execute(
            "INSERT INTO analysis_queue (track_path, mtime_hash, enqueued_at, discovered_at)
             VALUES (?1, ?2, ?3, ?4)",
            params!["/music/mid.flac", 1_i64, 1_i64, 5_000_i64],
        )
        .unwrap();
        let pending = list_pending(&conn, 10).unwrap();
        let paths: Vec<&str> = pending.iter().map(|p| p.track_path.as_str()).collect();
        assert_eq!(
            paths,
            vec!["/music/newest.flac", "/music/mid.flac", "/music/old.flac"],
            "queue must be ordered newest-discovered first"
        );
    }

    #[test]
    fn mark_processed_removes_from_queue_keeps_analysis_row() {
        let conn = fresh_db();
        let row = AnalysisRow {
            track_path: "/music/a.flac".to_string(),
            mtime_hash: 1,
            bpm: 120.0,
            key: "C".to_string(),
            camelot: "8B".to_string(),
            processed_at: 1,
            ..Default::default()
        };
        upsert_analysis(&conn, &row).unwrap();
        enqueue(&conn, &row.track_path, 1).unwrap();
        assert_eq!(pending_count(&conn).unwrap(), 1);
        mark_processed(&conn, &row.track_path).unwrap();
        assert_eq!(pending_count(&conn).unwrap(), 0);
        assert!(get_analysis(&conn, &row.track_path).unwrap().is_some());
    }

    #[test]
    fn drop_pending_removes_without_writing_result() {
        let conn = fresh_db();
        enqueue(&conn, "/music/a.flac", 1).unwrap();
        drop_pending(&conn, "/music/a.flac").unwrap();
        assert_eq!(pending_count(&conn).unwrap(), 0);
        assert!(get_analysis(&conn, "/music/a.flac").unwrap().is_none());
    }

    #[test]
    fn processed_count_tracks_upserts() {
        let conn = fresh_db();
        assert_eq!(processed_count(&conn).unwrap(), 0);
        let row = AnalysisRow {
            track_path: "/music/a.flac".to_string(),
            mtime_hash: 1,
            bpm: 120.0,
            key: "C".to_string(),
            camelot: "8B".to_string(),
            processed_at: 1,
            ..Default::default()
        };
        upsert_analysis(&conn, &row).unwrap();
        assert_eq!(processed_count(&conn).unwrap(), 1);
        // Overwriting the same path doesn't change the count.
        let updated = AnalysisRow { bpm: 140.0, ..row.clone() };
        upsert_analysis(&conn, &updated).unwrap();
        assert_eq!(processed_count(&conn).unwrap(), 1);
    }

    #[test]
    fn list_pending_limit_is_respected() {
        let conn = fresh_db();
        for i in 0..10 {
            enqueue(&conn, &format!("/music/{i}.flac"), i as u64).unwrap();
        }
        assert_eq!(list_pending(&conn, 3).unwrap().len(), 3);
        assert_eq!(list_pending(&conn, 100).unwrap().len(), 10);
    }

    #[test]
    fn on_disk_db_roundtrips() {
        // Real filesystem path, not in-memory — proves WAL + dir creation.
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("analysis.sqlite");
        let conn = open_db(&path).expect("open");
        migrate(&conn).expect("migrate");
        let row = AnalysisRow {
            track_path: "/music/a.flac".to_string(),
            mtime_hash: 1,
            bpm: 120.0,
            key: "C".to_string(),
            camelot: "8B".to_string(),
            processed_at: 1,
            ..Default::default()
        };
        upsert_analysis(&conn, &row).unwrap();
        drop(conn);

        // Re-open and verify the row is still there.
        let conn2 = open_db(&path).expect("reopen");
        assert_eq!(
            get_analysis(&conn2, "/music/a.flac").unwrap(),
            Some(row)
        );
    }
}