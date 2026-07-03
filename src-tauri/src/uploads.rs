// User uploads + admin approval.
//
// Any signed-in user can upload FLAC files; they land in a staging area
// (`/srv/music/pending`) with status `pending`. Admins review the queue and
// either approve (the file is moved into the live library, where the folder
// watcher indexes + analyses it and it shows up under Albums) or reject (the
// staged file is deleted). Files are stored verbatim — no transcoding — so the
// original FLAC quality is preserved.

use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use rusqlite::{params, Connection};
use serde::Serialize;

#[derive(Clone)]
pub struct UploadsDb {
    conn: Arc<Mutex<Connection>>,
    staging_dir: PathBuf,
    library_dir: PathBuf,
}

/// One row of the uploads queue, as returned to the SPA.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UploadRow {
    pub id: String,
    pub uploader_id: String,
    pub uploader_name: String,
    pub filename: String,
    pub size: i64,
    pub status: String,
    pub created_at: i64,
    /// Admin's reason when rejected (shown to the uploader). `None` otherwise.
    pub reason: Option<String>,
}

fn now_ms() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// True if the bytes start with the FLAC stream marker `fLaC`.
pub fn is_flac(bytes: &[u8]) -> bool {
    bytes.len() >= 4 && &bytes[0..4] == b"fLaC"
}

/// Keep only safe filename characters (no path separators / control chars).
fn sanitize_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("upload.flac");
    let cleaned: String = base
        .chars()
        .map(|c| if c.is_control() || "/\\:*?\"<>|".contains(c) { '_' } else { c })
        .collect();
    let cleaned = cleaned.trim().trim_matches('.').to_string();
    if cleaned.is_empty() {
        "upload.flac".to_string()
    } else {
        cleaned
    }
}

impl UploadsDb {
    pub fn open(library_dir: PathBuf) -> Result<Self, String> {
        let staging_dir = library_dir
            .parent()
            .map(|p| p.join("pending"))
            .unwrap_or_else(|| library_dir.join("pending"));
        std::fs::create_dir_all(&staging_dir).map_err(|e| format!("staging dir: {e}"))?;

        let db_path = dirs::config_dir()
            .map(|p| p.join("musica").join("uploads.sqlite"))
            .ok_or("no config dir for uploads.sqlite")?;
        if let Some(parent) = db_path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(&db_path).map_err(|e| format!("open uploads db: {e}"))?;
        conn.execute(
            "CREATE TABLE IF NOT EXISTS uploads (
                id            TEXT PRIMARY KEY,
                uploader_id   TEXT NOT NULL,
                uploader_name TEXT NOT NULL,
                filename      TEXT NOT NULL,
                size          INTEGER NOT NULL,
                status        TEXT NOT NULL,
                staged_path   TEXT NOT NULL,
                created_at    INTEGER NOT NULL,
                reviewed_by   TEXT,
                reviewed_at   INTEGER,
                reason        TEXT
            )",
            [],
        )
        .map_err(|e| format!("migrate uploads db: {e}"))?;
        // Add `reason` to a pre-existing table (ignore duplicate-column error).
        let _ = conn.execute("ALTER TABLE uploads ADD COLUMN reason TEXT", []);

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            staging_dir,
            library_dir,
        })
    }

    /// Stage a new upload: write the bytes into the pending area and record it.
    /// Returns the new row id.
    pub fn stage(
        &self,
        uploader_id: &str,
        uploader_name: &str,
        filename: &str,
        bytes: &[u8],
    ) -> Result<String, String> {
        let id = format!("up-{:016x}", {
            // Cheap unique id from time + a hash of the name (no rng needed).
            let mut h: u64 = 1469598103934665603;
            for b in filename.bytes().chain(now_ms().to_le_bytes()) {
                h ^= u64::from(b);
                h = h.wrapping_mul(1099511628211);
            }
            h
        });
        let safe = sanitize_filename(filename);
        let staged = self.staging_dir.join(format!("{id}__{safe}"));
        std::fs::write(&staged, bytes).map_err(|e| format!("write staged file: {e}"))?;

        let conn = self.conn.lock().map_err(|_| "uploads db poisoned")?;
        conn.execute(
            "INSERT INTO uploads
                (id, uploader_id, uploader_name, filename, size, status, staged_path, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, 'pending', ?6, ?7)",
            params![
                id,
                uploader_id,
                uploader_name,
                safe,
                bytes.len() as i64,
                staged.to_string_lossy(),
                now_ms(),
            ],
        )
        .map_err(|e| format!("insert upload: {e}"))?;
        Ok(id)
    }

    /// Pending uploads (admin review queue).
    pub fn list_pending(&self) -> Vec<UploadRow> {
        self.query("SELECT id, uploader_id, uploader_name, filename, size, status, created_at, reason
                    FROM uploads WHERE status = 'pending' ORDER BY created_at ASC", None)
    }

    /// A user's own uploads (any status).
    pub fn list_by_uploader(&self, uploader_id: &str) -> Vec<UploadRow> {
        self.query(
            "SELECT id, uploader_id, uploader_name, filename, size, status, created_at, reason
             FROM uploads WHERE uploader_id = ?1 ORDER BY created_at DESC",
            Some(uploader_id),
        )
    }

    fn query(&self, sql: &str, arg: Option<&str>) -> Vec<UploadRow> {
        let Ok(conn) = self.conn.lock() else {
            return Vec::new();
        };
        let Ok(mut stmt) = conn.prepare(sql) else {
            return Vec::new();
        };
        let map = |r: &rusqlite::Row<'_>| {
            Ok(UploadRow {
                id: r.get(0)?,
                uploader_id: r.get(1)?,
                uploader_name: r.get(2)?,
                filename: r.get(3)?,
                size: r.get(4)?,
                status: r.get(5)?,
                created_at: r.get(6)?,
                reason: r.get(7)?,
            })
        };
        let rows = match arg {
            Some(a) => stmt.query_map(params![a], map),
            None => stmt.query_map([], map),
        };
        rows.map(|r| r.filter_map(|x| x.ok()).collect())
            .unwrap_or_default()
    }

    /// Approve an upload: move the staged file into the live library and mark it
    /// approved. The folder watcher then indexes + analyses it.
    pub fn approve(&self, id: &str, reviewer: &str) -> Result<(), String> {
        let staged = self.staged_path(id, "pending")?;
        let name = staged
            .file_name()
            .and_then(|n| n.to_str())
            // Drop the `<id>__` prefix so the library gets a clean filename.
            .and_then(|n| n.split_once("__").map(|(_, rest)| rest.to_string()))
            .unwrap_or_else(|| format!("{id}.flac"));
        let mut dest = self.library_dir.join(&name);
        // Avoid clobbering an existing file with the same name.
        if dest.exists() {
            dest = self.library_dir.join(format!("{id}__{name}"));
        }
        // Try a rename first (fast, same filesystem); fall back to copy+remove.
        if std::fs::rename(&staged, &dest).is_err() {
            std::fs::copy(&staged, &dest).map_err(|e| format!("copy to library: {e}"))?;
            let _ = std::fs::remove_file(&staged);
        }
        self.set_status(id, "approved", reviewer, None)
    }

    /// Reject an upload: delete the staged file and mark it rejected, recording
    /// the admin's reason so the uploader can see why.
    pub fn reject(&self, id: &str, reviewer: &str, reason: Option<&str>) -> Result<(), String> {
        if let Ok(staged) = self.staged_path(id, "pending") {
            let _ = std::fs::remove_file(&staged);
        }
        self.set_status(id, "rejected", reviewer, reason)
    }

    fn staged_path(&self, id: &str, expect_status: &str) -> Result<PathBuf, String> {
        let conn = self.conn.lock().map_err(|_| "uploads db poisoned")?;
        let (path, status): (String, String) = conn
            .query_row(
                "SELECT staged_path, status FROM uploads WHERE id = ?1",
                params![id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(|_| "upload not found".to_string())?;
        if status != expect_status {
            return Err(format!("upload is not {expect_status} (is {status})"));
        }
        Ok(PathBuf::from(path))
    }

    fn set_status(
        &self,
        id: &str,
        status: &str,
        reviewer: &str,
        reason: Option<&str>,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "uploads db poisoned")?;
        conn.execute(
            "UPDATE uploads SET status = ?2, reviewed_by = ?3, reviewed_at = ?4, reason = ?5 WHERE id = ?1",
            params![id, status, reviewer, now_ms(), reason],
        )
        .map_err(|e| format!("update status: {e}"))?;
        Ok(())
    }
}
