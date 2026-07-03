// Per-user preferences, persisted server-side (SQLite) and keyed by the Discord
// user id from the session. The SPA mirrors its `localStorage` prefs here so a
// user's config (Auto-DJ, crossfade, normalizer, zoom, theme, accent, volume…)
// follows them across devices/reloads instead of living only in one browser.
//
// The stored value is an opaque JSON blob owned by the frontend — the server
// doesn't interpret it, it just stores/returns the latest per user.

use std::sync::{Arc, Mutex};

use rusqlite::Connection;

#[derive(Clone)]
pub struct PrefsDb {
    conn: Arc<Mutex<Connection>>,
}

impl PrefsDb {
    /// Open (or create) `~/.config/musica/prefs.sqlite` and ensure the schema.
    pub fn open() -> Result<Self, String> {
        let path = dirs::config_dir()
            .map(|p| p.join("musica").join("prefs.sqlite"))
            .ok_or("no config dir for prefs.sqlite")?;
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(&path).map_err(|e| format!("open prefs db: {e}"))?;
        conn.execute(
            "CREATE TABLE IF NOT EXISTS user_prefs (
                user_id    TEXT PRIMARY KEY,
                data       TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )",
            [],
        )
        .map_err(|e| format!("migrate prefs db: {e}"))?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    /// Read a user's stored prefs blob, or `None` if they have none yet.
    pub fn get(&self, user_id: &str) -> Option<String> {
        let conn = self.conn.lock().ok()?;
        conn.query_row(
            "SELECT data FROM user_prefs WHERE user_id = ?1",
            [user_id],
            |row| row.get::<_, String>(0),
        )
        .ok()
    }

    /// Upsert a user's prefs blob.
    pub fn set(&self, user_id: &str, data: &str) -> Result<(), String> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let conn = self.conn.lock().map_err(|_| "prefs db poisoned")?;
        conn.execute(
            "INSERT INTO user_prefs (user_id, data, updated_at) VALUES (?1, ?2, ?3)
             ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
            rusqlite::params![user_id, data, now],
        )
        .map_err(|e| format!("save prefs: {e}"))?;
        Ok(())
    }
}
