// Per-user Subsonic credentials, configured from the web app's Settings.
//
// Each Discord-authenticated user sets ONE credential for mobile apps. The
// username is COMPOSED: `<discord-name>@<user-chosen-suffix>` (the prefix is
// derived from their Discord display name, so credentials are recognizable
// and collisions across users are practically impossible). The password is
// the user's choice and can be changed at any time from Settings.
//
// Passwords are stored ENCRYPTED at rest (AES-256-GCM, key derived via
// SHA-256 from `MUSICA_CREDS_KEY` or `SESSION_SECRET`). Encryption — not
// hashing — because Subsonic token auth requires the server to recover the
// plaintext (`t = md5(password + salt)`); a hash would break every client.
// The API never returns the password: forgot it → just set a new one.

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use rusqlite::Connection;

/// A user's Subsonic credential row (password is never exposed here).
#[derive(Debug, Clone)]
pub struct SubsonicCreds {
    pub username: String,
}

/// Errors from `set` that the API layer maps to HTTP statuses.
#[derive(Debug, PartialEq, Eq)]
pub enum SetError {
    /// Another Discord user already owns this username.
    UsernameTaken,
    Db(String),
}

// ---------------------------------------------------------------------------
// Password encryption (at rest)
// ---------------------------------------------------------------------------

mod crypto {
    use aes_gcm::aead::Aead;
    use aes_gcm::{Aes256Gcm, KeyInit, Nonce};
    use rand::rngs::OsRng;
    use rand::RngCore;
    use sha2::{Digest, Sha256};

    const PREFIX: &str = "enc1:";

    fn cipher() -> Aes256Gcm {
        let secret = std::env::var("MUSICA_CREDS_KEY")
            .or_else(|_| std::env::var("SESSION_SECRET"))
            .unwrap_or_else(|_| "dev-creds-key-change-me".to_string());
        let digest = Sha256::digest(secret.as_bytes());
        Aes256Gcm::new_from_slice(&digest).expect("SHA-256 digest is a valid 32-byte key")
    }

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn unhex(s: &str) -> Option<Vec<u8>> {
        if s.len() % 2 != 0 {
            return None;
        }
        (0..s.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok())
            .collect()
    }

    /// Encrypt a plaintext password → `enc1:<hex(nonce || ciphertext)>`.
    pub fn encrypt(plain: &str) -> String {
        let mut nonce = [0u8; 12];
        OsRng.fill_bytes(&mut nonce);
        let ct = cipher()
            .encrypt(Nonce::from_slice(&nonce), plain.as_bytes())
            .expect("AES-GCM encryption cannot fail with a valid key/nonce");
        let mut buf = Vec::with_capacity(12 + ct.len());
        buf.extend_from_slice(&nonce);
        buf.extend_from_slice(&ct);
        format!("{PREFIX}{}", hex(&buf))
    }

    /// Decrypt a stored value. Values without the `enc1:` prefix are legacy
    /// plaintext rows and are returned as-is (re-saving encrypts them).
    pub fn decrypt(stored: &str) -> Option<String> {
        let Some(hexpart) = stored.strip_prefix(PREFIX) else {
            return Some(stored.to_string());
        };
        let raw = unhex(hexpart)?;
        if raw.len() <= 12 {
            return None;
        }
        let (nonce, ct) = raw.split_at(12);
        let plain = cipher().decrypt(Nonce::from_slice(nonce), ct).ok()?;
        String::from_utf8(plain).ok()
    }
}

// ---------------------------------------------------------------------------
// Composed username helpers
// ---------------------------------------------------------------------------

/// Derive the fixed username prefix from a Discord display name: lowercase,
/// spaces → `-`, only `[a-z0-9._-]` kept, max 24 chars. Falls back to
/// `user<last-4-of-id>` when nothing usable remains (e.g. emoji-only names).
pub fn sanitize_prefix(display_name: &str, discord_id: &str) -> String {
    let mut out: String = display_name
        .to_lowercase()
        .chars()
        .filter_map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                Some(c)
            } else if c == ' ' {
                Some('-')
            } else {
                None
            }
        })
        .collect();
    out.truncate(24);
    if out.len() < 2 {
        let tail: String = discord_id
            .chars()
            .rev()
            .take(4)
            .collect::<String>()
            .chars()
            .rev()
            .collect();
        out = format!("user{tail}");
    }
    out
}

/// Whether a user-chosen suffix is acceptable: 2-24 chars of `[a-z0-9._-]`
/// (validated after lowercasing).
pub fn valid_suffix(suffix: &str) -> bool {
    (2..=24).contains(&suffix.len())
        && suffix
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '-'))
}

#[derive(Clone)]
pub struct SubsonicUsersDb {
    conn: Arc<Mutex<Connection>>,
}

impl SubsonicUsersDb {
    /// Open (or create) `~/.config/musica/subsonic_users.sqlite`.
    pub fn open() -> Result<Self, String> {
        let path = dirs::config_dir()
            .map(|p| p.join("musica").join("subsonic_users.sqlite"))
            .ok_or("no config dir for subsonic_users.sqlite")?;
        Self::open_at(path)
    }

    /// Open (or create) the DB at an explicit path (tests use a temp dir).
    pub fn open_at(path: PathBuf) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        let conn = Connection::open(&path).map_err(|e| format!("open subsonic users db: {e}"))?;
        conn.execute(
            "CREATE TABLE IF NOT EXISTS subsonic_users (
                discord_id TEXT PRIMARY KEY,
                username   TEXT NOT NULL COLLATE NOCASE UNIQUE,
                password   TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            )",
            [],
        )
        .map_err(|e| format!("migrate subsonic users db: {e}"))?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    /// The credential configured by a Discord user (username only), if any.
    pub fn get_by_discord(&self, discord_id: &str) -> Option<SubsonicCreds> {
        let conn = self.conn.lock().ok()?;
        conn.query_row(
            "SELECT username FROM subsonic_users WHERE discord_id = ?1",
            [discord_id],
            |row| Ok(SubsonicCreds { username: row.get(0)? }),
        )
        .ok()
    }

    /// Look up + decrypt the password for a Subsonic username
    /// (case-insensitive). This is the hot path `/rest` auth calls.
    pub fn find_password(&self, username: &str) -> Option<String> {
        let stored: String = {
            let conn = self.conn.lock().ok()?;
            conn.query_row(
                "SELECT password FROM subsonic_users WHERE username = ?1 COLLATE NOCASE",
                [username],
                |row| row.get(0),
            )
            .ok()?
        };
        crypto::decrypt(&stored)
    }

    /// Create or replace the calling user's credentials (password is
    /// encrypted before it touches disk). Fails with `UsernameTaken` when a
    /// DIFFERENT Discord user owns the username.
    pub fn set(&self, discord_id: &str, username: &str, password: &str) -> Result<(), SetError> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let encrypted = crypto::encrypt(password);
        let conn = self.conn.lock().map_err(|_| SetError::Db("db poisoned".into()))?;

        // Reject usernames owned by someone else (own row may be renamed).
        let owner: Option<String> = conn
            .query_row(
                "SELECT discord_id FROM subsonic_users WHERE username = ?1 COLLATE NOCASE",
                [username],
                |row| row.get(0),
            )
            .ok();
        if let Some(owner_id) = owner {
            if owner_id != discord_id {
                return Err(SetError::UsernameTaken);
            }
        }

        conn.execute(
            "INSERT INTO subsonic_users (discord_id, username, password, updated_at)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(discord_id) DO UPDATE SET
               username = excluded.username,
               password = excluded.password,
               updated_at = excluded.updated_at",
            rusqlite::params![discord_id, username, encrypted, now],
        )
        .map_err(|e| SetError::Db(format!("save subsonic creds: {e}")))?;
        Ok(())
    }

    /// Remove the calling user's credentials (revokes mobile access).
    pub fn delete(&self, discord_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "db poisoned")?;
        conn.execute(
            "DELETE FROM subsonic_users WHERE discord_id = ?1",
            [discord_id],
        )
        .map_err(|e| format!("delete subsonic creds: {e}"))?;
        Ok(())
    }
}

// ---------------------------------------------------------------------------
// Web API — `/api/subsonic-creds`, gated by the Discord web session. The SPA's
// Settings panel is the only consumer.
// ---------------------------------------------------------------------------

pub mod web {
    use std::sync::Arc;

    use axum::extract::Extension;
    use axum::http::StatusCode;
    use axum::response::{IntoResponse, Response};
    use axum_extra::extract::cookie::CookieJar;

    use super::{sanitize_prefix, valid_suffix, SetError, SubsonicUsersDb};
    use crate::auth::{self, AuthCtx};

    /// Build the `/api/subsonic-creds` router with the DB wired as an
    /// extension. The caller layers `Extension(AuthCtx)` at the app level.
    pub fn router(db: SubsonicUsersDb) -> axum::Router {
        axum::Router::new()
            .route(
                "/api/subsonic-creds",
                axum::routing::get(get_creds).put(put_creds).delete(delete_creds),
            )
            .layer(Extension(db))
    }

    /// `GET` — `{ configured, prefix, username? }`. `prefix` is the fixed
    /// Discord-derived part the UI shows before the `@`; `username` is the
    /// full composed login when configured. The password is NEVER returned —
    /// forgot it → set a new one with PUT.
    async fn get_creds(
        Extension(ctx): Extension<Arc<AuthCtx>>,
        Extension(db): Extension<SubsonicUsersDb>,
        jar: CookieJar,
    ) -> Response {
        let Some(user) = auth::current_user(&ctx, &jar) else {
            return StatusCode::UNAUTHORIZED.into_response();
        };
        let prefix = sanitize_prefix(&user.name, &user.sub);
        let body = match db.get_by_discord(&user.sub) {
            Some(creds) => serde_json::json!({
                "configured": true,
                "prefix": prefix,
                "username": creds.username,
            }),
            None => serde_json::json!({ "configured": false, "prefix": prefix }),
        };
        axum::Json(body).into_response()
    }

    #[derive(serde::Deserialize)]
    struct CredsBody {
        /// The user-chosen part after the `@`. Empty when only changing the
        /// password of an existing credential (suffix is kept).
        #[serde(default)]
        suffix: String,
        password: String,
    }

    /// `PUT` — create the credential (`suffix` + `password`) or change the
    /// password of an existing one (empty `suffix`). The full username is
    /// composed server-side as `<discord-prefix>@<suffix>`. 409 when another
    /// user already owns the composed username.
    async fn put_creds(
        Extension(ctx): Extension<Arc<AuthCtx>>,
        Extension(db): Extension<SubsonicUsersDb>,
        jar: CookieJar,
        axum::Json(body): axum::Json<CredsBody>,
    ) -> Response {
        let Some(user) = auth::current_user(&ctx, &jar) else {
            return StatusCode::UNAUTHORIZED.into_response();
        };
        if !(6..=128).contains(&body.password.len()) {
            return (
                StatusCode::BAD_REQUEST,
                "contraseña inválida: mínimo 6 caracteres",
            )
                .into_response();
        }

        let username = if body.suffix.is_empty() {
            // Password change: keep the existing composed username.
            match db.get_by_discord(&user.sub) {
                Some(creds) => creds.username,
                None => {
                    return (
                        StatusCode::BAD_REQUEST,
                        "no hay credencial que actualizar: elige primero un usuario",
                    )
                        .into_response();
                }
            }
        } else {
            let suffix = body.suffix.trim().to_lowercase();
            if !valid_suffix(&suffix) {
                return (
                    StatusCode::BAD_REQUEST,
                    "usuario inválido: 2-24 caracteres, solo letras, números, . _ -",
                )
                    .into_response();
            }
            format!("{}@{}", sanitize_prefix(&user.name, &user.sub), suffix)
        };

        match db.set(&user.sub, &username, &body.password) {
            Ok(()) => axum::Json(serde_json::json!({ "username": username })).into_response(),
            Err(SetError::UsernameTaken) => (
                StatusCode::CONFLICT,
                "ese usuario ya está en uso, elige otro",
            )
                .into_response(),
            Err(SetError::Db(e)) => (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
        }
    }

    /// `DELETE` — remove the caller's credentials (revokes any phone app
    /// using them).
    async fn delete_creds(
        Extension(ctx): Extension<Arc<AuthCtx>>,
        Extension(db): Extension<SubsonicUsersDb>,
        jar: CookieJar,
    ) -> Response {
        let Some(user) = auth::current_user(&ctx, &jar) else {
            return StatusCode::UNAUTHORIZED.into_response();
        };
        match db.delete(&user.sub) {
            Ok(()) => StatusCode::NO_CONTENT.into_response(),
            Err(e) => (StatusCode::INTERNAL_SERVER_ERROR, e).into_response(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_db() -> SubsonicUsersDb {
        let dir = std::env::temp_dir().join(format!(
            "musica-subsonic-users-test-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        SubsonicUsersDb::open_at(dir.join("subsonic_users.sqlite")).unwrap()
    }

    #[test]
    fn set_then_lookup_roundtrip_with_encryption() {
        let db = temp_db();
        db.set("discord-1", "pepe@radio", "secret123").unwrap();
        // The decrypted password round-trips…
        assert_eq!(db.find_password("pepe@radio").as_deref(), Some("secret123"));
        // …case-insensitively (mobile apps may capitalize)…
        assert_eq!(db.find_password("PePe@Radio").as_deref(), Some("secret123"));
        // …and the username is exposed without the password.
        let creds = db.get_by_discord("discord-1").unwrap();
        assert_eq!(creds.username, "pepe@radio");
    }

    #[test]
    fn password_is_not_stored_in_plaintext() {
        let db = temp_db();
        db.set("discord-1", "pepe@radio", "super-secreta").unwrap();
        let raw: String = db
            .conn
            .lock()
            .unwrap()
            .query_row(
                "SELECT password FROM subsonic_users WHERE discord_id = 'discord-1'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert!(raw.starts_with("enc1:"), "stored value must be encrypted: {raw}");
        assert!(!raw.contains("super-secreta"));
    }

    #[test]
    fn legacy_plaintext_rows_still_authenticate() {
        let db = temp_db();
        db.conn
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO subsonic_users (discord_id, username, password, updated_at)
                 VALUES ('d1', 'viejo', 'clave-plana', 0)",
                [],
            )
            .unwrap();
        assert_eq!(db.find_password("viejo").as_deref(), Some("clave-plana"));
    }

    #[test]
    fn set_updates_own_row_and_frees_old_username() {
        let db = temp_db();
        db.set("discord-1", "pepe@a", "a-password").unwrap();
        db.set("discord-1", "pepe@b", "otra-clave").unwrap();
        assert_eq!(db.find_password("pepe@a"), None);
        assert_eq!(db.find_password("pepe@b").as_deref(), Some("otra-clave"));
    }

    #[test]
    fn username_taken_by_other_user_is_rejected() {
        let db = temp_db();
        db.set("discord-1", "pepe@radio", "clave1").unwrap();
        let err = db.set("discord-2", "PEPE@RADIO", "clave2").unwrap_err();
        assert_eq!(err, SetError::UsernameTaken);
        assert_eq!(db.find_password("pepe@radio").as_deref(), Some("clave1"));
    }

    #[test]
    fn delete_revokes_access() {
        let db = temp_db();
        db.set("discord-1", "pepe@radio", "clave1").unwrap();
        db.delete("discord-1").unwrap();
        assert_eq!(db.find_password("pepe@radio"), None);
        assert!(db.get_by_discord("discord-1").is_none());
    }

    #[test]
    fn sanitize_prefix_normalizes_discord_names() {
        assert_eq!(sanitize_prefix("LoonBac", "1"), "loonbac");
        assert_eq!(sanitize_prefix("Pepe García", "1"), "pepe-garca");
        assert_eq!(sanitize_prefix("🎵🎵", "123456789"), "user6789");
        assert_eq!(
            sanitize_prefix("nombre.muy_largo-de-discord-que-excede", "1"),
            "nombre.muy_largo-de-disc"
        );
    }

    #[test]
    fn valid_suffix_rules() {
        assert!(valid_suffix("radio"));
        assert!(valid_suffix("mi_tel.2"));
        assert!(!valid_suffix("a")); // too short
        assert!(!valid_suffix("con espacios"));
        assert!(!valid_suffix("Mayus")); // validated post-lowercase
    }
}
