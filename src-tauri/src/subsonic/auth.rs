// Subsonic 1.16.1 token authentication.
//
// Per spec: clients send `?u=<user>&t=<token>&s=<salt>&v=<ver>&c=<client>`.
// The server validates `t == md5(token_secret + salt)`. PR-2 uses a single
// hardcoded user + token_secret from config; PR-4+ replaces this with a
// real per-user password store.

use axum::extract::{Query, Request, State};
use axum::middleware::Next;
use axum::response::Response;
use md5::{Digest, Md5};
use serde::Deserialize;

use crate::subsonic::error::SubsonicError;
use crate::subsonic::state::AppState;

/// Query parameters required for Subsonic auth. Both GET (query string)
/// and POST (form body) clients are supported by Subsonic clients.
#[derive(Debug, Deserialize)]
pub struct AuthParams {
    pub u: Option<String>,
    pub t: Option<String>,
    pub s: Option<String>,
    /// Legacy password auth: plaintext or `enc:<hex>`. Some clients (and the
    /// Subsonic spec pre-1.13) send this instead of the `t`/`s` token pair.
    pub p: Option<String>,
    #[serde(rename = "v")]
    pub _v: Option<String>,
    #[serde(rename = "c")]
    pub _c: Option<String>,
}

/// Compute the Subsonic token for a given salt.
pub fn compute_token(token_secret: &str, salt: &str) -> String {
    let mut hasher = Md5::new();
    hasher.update(token_secret.as_bytes());
    hasher.update(salt.as_bytes());
    let digest = hasher.finalize();
    format!("{:x}", digest)
}

/// Decode a Subsonic `p=` password parameter: either plaintext or
/// `enc:<hex>` (each byte hex-encoded) per the legacy spec.
fn decode_password_param(p: &str) -> Option<String> {
    let Some(hex) = p.strip_prefix("enc:") else {
        return Some(p.to_string());
    };
    if hex.len() % 2 != 0 {
        return None;
    }
    let mut bytes = Vec::with_capacity(hex.len() / 2);
    for i in (0..hex.len()).step_by(2) {
        bytes.push(u8::from_str_radix(&hex[i..i + 2], 16).ok()?);
    }
    String::from_utf8(bytes).ok()
}

/// Validate the credentials presented by the client. Returns `Ok(())` on
/// success or `Err(SubsonicError)` with the appropriate error code on
/// failure (40 for credentials, 10 for missing params).
///
/// The presented username resolves to a secret in one of two places:
///   * the config user (`state.user` + `state.token_secret`) — the legacy
///     single hardcoded account;
///   * a per-user credential configured from the web app's Settings
///     (`state.subsonic_users`), where the secret is the user's password.
///
/// Either token auth (`t = md5(secret + salt)`, with `s`) or password auth
/// (`p`, plaintext or `enc:` hex) is accepted — clients pick one.
pub fn validate(state: &AppState, params: &AuthParams) -> Result<(), SubsonicError> {
    let user = params.u.as_deref().ok_or_else(|| {
        SubsonicError::missing_parameter("u")
    })?;

    let secret = if user == state.user {
        Some(state.token_secret.clone())
    } else {
        state
            .subsonic_users
            .as_ref()
            .and_then(|db| db.find_password(user))
    };
    let Some(secret) = secret else {
        return Err(SubsonicError::wrong_credentials());
    };

    // Token auth (preferred; modern clients).
    if let (Some(token), Some(salt)) = (params.t.as_deref(), params.s.as_deref()) {
        let expected = compute_token(&secret, salt);
        if !constant_time_eq(expected.as_bytes(), token.as_bytes()) {
            return Err(SubsonicError::wrong_credentials());
        }
        return Ok(());
    }

    // Password auth (legacy clients): `p=` plaintext or `enc:` hex.
    if let Some(p) = params.p.as_deref() {
        let presented = decode_password_param(p).unwrap_or_default();
        if !constant_time_eq(presented.as_bytes(), secret.as_bytes()) {
            return Err(SubsonicError::wrong_credentials());
        }
        return Ok(());
    }

    Err(SubsonicError::missing_parameter("t"))
}

/// Constant-time byte slice comparison. Avoids leaking token match
/// progress via timing differences.
fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut acc = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        acc |= x ^ y;
    }
    acc == 0
}

/// axum middleware: validate Subsonic auth before delegating to `next`.
/// On failure, respond with the standard error envelope.
///
/// Web bridge: before checking the Subsonic token, we accept a valid Discord
/// session cookie. That lets the browser SPA (authenticated via the OAuth gate)
/// call the Subsonic API on the same origin without carrying separate Subsonic
/// credentials. Phone apps still authenticate with `u/t/s` token params. The
/// bridge is a no-op when the `AuthCtx` extension isn't present (e.g. the Tauri
/// embedded server) or when no valid session cookie is sent.
pub async fn require_auth(
    State(state): State<AppState>,
    Query(params): Query<AuthParams>,
    req: Request,
    next: Next,
) -> Response {
    if let Some(ctx) = req
        .extensions()
        .get::<std::sync::Arc<crate::auth::AuthCtx>>()
    {
        let jar = axum_extra::extract::cookie::CookieJar::from_headers(req.headers());
        if crate::auth::current_user(ctx, &jar).is_some() {
            return next.run(req).await;
        }
    }

    match validate(&state, &params) {
        Ok(()) => next.run(req).await,
        Err(err) => {
            let body = crate::subsonic::response::err(&err);
            axum::response::IntoResponse::into_response(body)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::{Arc, RwLock};

    use crate::library::LibraryCache;
    use crate::subsonic::handlers::scrobble::ScrobbleBuffer;

    fn make_state() -> AppState {
        AppState {
            library_root: PathBuf::from("/tmp"),
            user: "musica".into(),
            token_secret: "dev-secret-change-me".into(),
            cors_origin: "*".into(),
            library: Arc::new(arc_swap::ArcSwap::from_pointee(LibraryCache::empty())),
            scrobble_buffer: ScrobbleBuffer::new(),
            auto_dj_enabled: Arc::new(RwLock::new(false)),
            cover_cache: Arc::new(RwLock::new(std::collections::HashMap::new())),
            app_handle: None,
            subsonic_users: None,
        }
    }

    fn make_state_with_users() -> AppState {
        let dir = std::env::temp_dir().join(format!(
            "musica-subsonic-auth-test-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = std::fs::remove_dir_all(&dir);
        let db =
            crate::subsonic_users::SubsonicUsersDb::open_at(dir.join("users.sqlite")).unwrap();
        db.set("discord-1", "pepe", "mi-clave-movil").unwrap();
        let mut state = make_state();
        state.subsonic_users = Some(db);
        state
    }

    #[test]
    fn token_equals_md5_of_secret_plus_salt() {
        // Compute reference md5 directly to avoid drifting from the impl.
        let mut hasher = Md5::new();
        hasher.update(b"dev-secret-change-me");
        hasher.update(b"abc");
        let expected = format!("{:x}", hasher.finalize());

        let actual = compute_token("dev-secret-change-me", "abc");
        assert_eq!(actual, expected);
        assert_eq!(actual.len(), 32);
        assert!(actual.chars().all(|c| c.is_ascii_hexdigit()));
    }

    fn token_params(user: &str, secret: &str, salt: &str) -> AuthParams {
        AuthParams {
            u: Some(user.into()),
            t: Some(compute_token(secret, salt)),
            s: Some(salt.into()),
            p: None,
            _v: None,
            _c: None,
        }
    }

    #[test]
    fn validate_accepts_correct_token() {
        let state = make_state();
        let params = token_params("musica", &state.token_secret, "saltsalt");
        assert!(validate(&state, &params).is_ok());
    }

    #[test]
    fn validate_rejects_wrong_user() {
        let state = make_state();
        let params = AuthParams {
            u: Some("intruder".into()),
            t: Some("00000000000000000000000000000000".into()),
            s: Some("salt".into()),
            p: None,
            _v: None,
            _c: None,
        };
        let err = validate(&state, &params).unwrap_err();
        assert_eq!(err.code as u32, 40);
    }

    #[test]
    fn validate_rejects_missing_params() {
        let state = make_state();
        let params = AuthParams {
            u: None,
            t: Some("00".into()),
            s: Some("salt".into()),
            p: None,
            _v: None,
            _c: None,
        };
        let err = validate(&state, &params).unwrap_err();
        assert_eq!(err.code as u32, 10);
    }

    #[test]
    fn validate_accepts_configured_user_token_auth() {
        let state = make_state_with_users();
        let params = token_params("pepe", "mi-clave-movil", "abcdef");
        assert!(validate(&state, &params).is_ok());
    }

    #[test]
    fn validate_accepts_configured_user_case_insensitive() {
        let state = make_state_with_users();
        let params = token_params("PePe", "mi-clave-movil", "abcdef");
        assert!(validate(&state, &params).is_ok());
    }

    #[test]
    fn validate_rejects_configured_user_wrong_password() {
        let state = make_state_with_users();
        let params = token_params("pepe", "clave-incorrecta", "abcdef");
        let err = validate(&state, &params).unwrap_err();
        assert_eq!(err.code as u32, 40);
    }

    #[test]
    fn validate_accepts_plain_password_auth() {
        let state = make_state_with_users();
        let params = AuthParams {
            u: Some("pepe".into()),
            t: None,
            s: None,
            p: Some("mi-clave-movil".into()),
            _v: None,
            _c: None,
        };
        assert!(validate(&state, &params).is_ok());
    }

    #[test]
    fn validate_accepts_enc_hex_password_auth() {
        let state = make_state_with_users();
        let hex: String = "mi-clave-movil".bytes().map(|b| format!("{:02x}", b)).collect();
        let params = AuthParams {
            u: Some("pepe".into()),
            t: None,
            s: None,
            p: Some(format!("enc:{hex}")),
            _v: None,
            _c: None,
        };
        assert!(validate(&state, &params).is_ok());
    }

    #[test]
    fn validate_rejects_wrong_password_auth() {
        let state = make_state_with_users();
        let params = AuthParams {
            u: Some("pepe".into()),
            t: None,
            s: None,
            p: Some("nope".into()),
            _v: None,
            _c: None,
        };
        let err = validate(&state, &params).unwrap_err();
        assert_eq!(err.code as u32, 40);
    }
}