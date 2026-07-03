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

/// Validate the Subsonic token presented by the client. Returns
/// `Ok(())` on success or `Err(SubsonicError)` with the appropriate
/// error code on failure (40 for credentials, 10 for missing params).
pub fn validate(state: &AppState, params: &AuthParams) -> Result<(), SubsonicError> {
    let user = params.u.as_deref().ok_or_else(|| {
        SubsonicError::missing_parameter("u")
    })?;
    let token = params.t.as_deref().ok_or_else(|| {
        SubsonicError::missing_parameter("t")
    })?;
    let salt = params.s.as_deref().ok_or_else(|| {
        SubsonicError::missing_parameter("s")
    })?;

    if user != state.user {
        return Err(SubsonicError::wrong_credentials());
    }

    let expected = compute_token(&state.token_secret, salt);
    if !constant_time_eq(expected.as_bytes(), token.as_bytes()) {
        return Err(SubsonicError::wrong_credentials());
    }

    Ok(())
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
        }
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

    #[test]
    fn validate_accepts_correct_token() {
        let state = make_state();
        let salt = "saltsalt";
        let token = compute_token(&state.token_secret, salt);
        let params = AuthParams {
            u: Some("musica".into()),
            t: Some(token),
            s: Some(salt.into()),
            _v: None,
            _c: None,
        };
        assert!(validate(&state, &params).is_ok());
    }

    #[test]
    fn validate_rejects_wrong_user() {
        let state = make_state();
        let params = AuthParams {
            u: Some("intruder".into()),
            t: Some("00000000000000000000000000000000".into()),
            s: Some("salt".into()),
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
            _v: None,
            _c: None,
        };
        let err = validate(&state, &params).unwrap_err();
        assert_eq!(err.code as u32, 10);
    }
}