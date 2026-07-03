// Discord OAuth login + web session (multi-user gate).
//
// Flow (browser):
//   1. GET /auth/discord/login       → 302 to Discord authorize (scope
//      `identify guilds`), with a signed `oauth_state` cookie.
//   2. GET /auth/discord/callback    → verify state, exchange the code for a
//      token, fetch the user + their guilds, and require membership of
//      `DISCORD_GUILD_ID`. On success, set a signed-JWT `session` cookie and
//      redirect to `/`; otherwise redirect to `/?login=denied`.
//   3. GET /auth/me                  → 200 { id, name } if the session is valid,
//      401 otherwise. The SPA calls this on load to decide login vs app.
//   4. POST /auth/logout             → clear the session cookie.
//
// Everything is env-configured (`AuthConfig::from_env`); with no Discord config
// the endpoints return 503 so the rest of the server still boots in dev.

use std::sync::Arc;

use axum::{
    extract::{Extension, Query, Request},
    http::{header, StatusCode},
    middleware::Next,
    response::{Html, IntoResponse, Redirect, Response},
    routing::{get, post},
    Json, Router,
};
use axum_extra::extract::cookie::{Cookie, CookieJar, SameSite};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};

const SESSION_COOKIE: &str = "musica_session";
const STATE_COOKIE: &str = "musica_oauth_state";
/// Web session lifetime (seconds). 7 days.
const SESSION_TTL_SECS: i64 = 7 * 24 * 60 * 60;

/// App mascot, embedded so the login page renders before any session exists
/// (static SPA assets are behind the gate; `/auth/*` is not).
const CHARACTER_PNG: &[u8] = include_bytes!("../../../src/assets/app-character.png");

/// Branded login/intro page. Shown to unauthenticated visitors instead of an
/// immediate bounce to Discord — the user clicks "Entrar con Discord" when ready.
const LOGIN_PAGE: &str = r#"<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ressy-Radio</title>
<style>
  :root{--bg:#121212;--surface:#1c1c1c;--text:#fff;--muted:#b3b3b3;--accent:#66ffcc;--discord:#5865f2}
  *{box-sizing:border-box}
  html,body{margin:0;height:100%}
  body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
    background:radial-gradient(1100px 560px at 50% -10%,#1d2b27 0%,var(--bg) 62%);
    color:var(--text);display:flex;align-items:center;justify-content:center;padding:1.5rem}
  .card{width:100%;max-width:400px;text-align:center;
    background:rgba(28,28,28,.72);backdrop-filter:blur(14px);
    border:1px solid rgba(255,255,255,.08);border-radius:22px;
    padding:2.4rem 2rem;box-shadow:0 24px 70px rgba(0,0,0,.5)}
  .mascot{width:148px;height:148px;object-fit:contain;margin:0 auto .75rem;
    filter:drop-shadow(0 10px 26px rgba(102,255,204,.28))}
  h1{margin:0 0 .2rem;font-size:1.85rem;letter-spacing:-.02em;font-weight:700}
  h1 span{color:var(--accent)}
  .subtitle{margin:0 0 1.15rem;color:var(--muted);font-size:.92rem}
  .intro{color:var(--muted);font-size:.9rem;line-height:1.55;margin:0 0 1.6rem}
  .btn{display:inline-flex;align-items:center;justify-content:center;gap:.6rem;width:100%;
    padding:.85rem 1rem;border-radius:13px;text-decoration:none;background:var(--discord);
    color:#fff;font-weight:600;font-size:1rem;transition:transform .12s ease,filter .12s ease}
  .btn:hover{filter:brightness(1.09);transform:translateY(-1px)}
  .btn svg{width:22px;height:22px}
  .note{margin:1.2rem 0 0;font-size:.76rem;color:#7d7d7d;line-height:1.5}
</style>
</head>
<body>
  <main class="card">
    <img class="mascot" src="/auth/character.png" alt="Ressy">
    <h1>Ressy<span>-Radio</span></h1>
    <p class="subtitle">Reproductor de música</p>
    <p class="intro">Este es un servidor privado. Inicia sesión con Discord para entrar &mdash; necesitas ser miembro del servidor autorizado.</p>
    <a class="btn" href="/auth/discord/login">
      <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"/></svg>
      Entrar con Discord
    </a>
    <p class="note">Al continuar aceptas verificar tu membresía en Discord.</p>
  </main>
</body>
</html>"#;

/// Auth configuration, loaded from the environment. `None` fields mean Discord
/// login is not configured and the routes report 503.
#[derive(Clone)]
pub struct AuthConfig {
    pub client_id: String,
    pub client_secret: String,
    pub guild_id: String,
    pub redirect_uri: String,
    pub session_secret: String,
    /// Where to send the browser after a successful/failed login (the SPA root).
    pub public_url: String,
    /// Optional cookie `Domain` (e.g. `.loonbac-dev.moe`) so the session is
    /// shared across subdomains — the player on `radio.*` and the OAuth
    /// callback on `oauth.*`. `None` → host-only cookie.
    pub cookie_domain: Option<String>,
}

impl AuthConfig {
    /// Read config from env. Returns `None` when the required Discord vars are
    /// missing so the server can still run without login in development.
    pub fn from_env() -> Option<Self> {
        let client_id = std::env::var("DISCORD_CLIENT_ID").ok()?;
        let client_secret = std::env::var("DISCORD_CLIENT_SECRET").ok()?;
        let guild_id = std::env::var("DISCORD_GUILD_ID").ok()?;
        if client_id.is_empty() || client_secret.is_empty() || guild_id.is_empty() {
            return None;
        }
        let public_url =
            std::env::var("PUBLIC_URL").unwrap_or_else(|_| "http://localhost:4533".to_string());
        let redirect_uri = std::env::var("DISCORD_REDIRECT_URI")
            .unwrap_or_else(|_| format!("{}/auth/discord/callback", public_url.trim_end_matches('/')));
        let session_secret = std::env::var("SESSION_SECRET")
            .unwrap_or_else(|_| "dev-session-secret-change-me".to_string());
        let cookie_domain = std::env::var("COOKIE_DOMAIN").ok().filter(|s| !s.is_empty());
        Some(Self {
            client_id,
            client_secret,
            guild_id,
            redirect_uri,
            session_secret,
            public_url,
            cookie_domain,
        })
    }
}

/// Shared auth context: config + a reused HTTP client. `config` is `None` when
/// Discord login isn't configured.
#[derive(Clone)]
pub struct AuthCtx {
    pub config: Option<AuthConfig>,
    pub http: reqwest::Client,
}

impl AuthCtx {
    pub fn from_env() -> Arc<Self> {
        Arc::new(Self {
            config: AuthConfig::from_env(),
            http: reqwest::Client::new(),
        })
    }
}

/// JWT session claims. `sub` = Discord user id, `name` = display name.
#[derive(Debug, Serialize, Deserialize)]
pub struct Claims {
    pub sub: String,
    pub name: String,
    pub exp: i64,
}

fn now_secs() -> i64 {
    use std::time::{SystemTime, UNIX_EPOCH};
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn encode_session(secret: &str, sub: &str, name: &str) -> Result<String, String> {
    let claims = Claims {
        sub: sub.to_string(),
        name: name.to_string(),
        exp: now_secs() + SESSION_TTL_SECS,
    };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(secret.as_bytes()),
    )
    .map_err(|e| e.to_string())
}

/// Decode + validate a session JWT. Returns the claims on success.
pub fn decode_session(secret: &str, token: &str) -> Option<Claims> {
    decode::<Claims>(
        token,
        &DecodingKey::from_secret(secret.as_bytes()),
        &Validation::default(),
    )
    .ok()
    .map(|data| data.claims)
}

/// Whether a Discord user id is an admin (reviews/approves uploads). Configured
/// via `ADMIN_DISCORD_IDS` (comma-separated), defaulting to the two admins.
pub fn is_admin(user_id: &str) -> bool {
    let ids = std::env::var("ADMIN_DISCORD_IDS")
        .unwrap_or_else(|_| "569517681435344896,1443091982170849423".to_string());
    ids.split(',').map(|s| s.trim()).any(|id| !id.is_empty() && id == user_id)
}

/// Extract the current authenticated user from the session cookie, if any.
pub fn current_user(ctx: &AuthCtx, jar: &CookieJar) -> Option<Claims> {
    let config = ctx.config.as_ref()?;
    let token = jar.get(SESSION_COOKIE)?.value().to_string();
    decode_session(&config.session_secret, &token)
}

fn build_cookie(
    name: &'static str,
    value: String,
    max_age_secs: i64,
    domain: Option<&str>,
) -> Cookie<'static> {
    let mut c = Cookie::new(name, value);
    c.set_http_only(true);
    c.set_path("/");
    c.set_same_site(SameSite::Lax);
    c.set_max_age(time::Duration::seconds(max_age_secs));
    if let Some(d) = domain {
        c.set_domain(d.to_string());
    }
    c
}

/// A removal cookie that matches `build_cookie`'s path/domain so the browser
/// actually clears a domain-scoped cookie (a bare name won't clear one that was
/// set with `Domain=`).
fn removal_cookie(name: &'static str, domain: Option<&str>) -> Cookie<'static> {
    let mut c = Cookie::new(name, "");
    c.set_path("/");
    if let Some(d) = domain {
        c.set_domain(d.to_string());
    }
    c
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

fn urlencode(s: &str) -> String {
    // Minimal percent-encoding for query values (RFC 3986 unreserved kept).
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char)
            }
            _ => out.push_str(&format!("%{:02X}", b)),
        }
    }
    out
}

/// GET /auth/login — the branded intro/login page.
async fn login_page() -> Response {
    Html(LOGIN_PAGE).into_response()
}

/// GET /auth/character.png — the mascot, embedded so it renders pre-auth.
async fn character_png() -> Response {
    (
        [
            (header::CONTENT_TYPE, "image/png"),
            (header::CACHE_CONTROL, "public, max-age=86400"),
        ],
        CHARACTER_PNG,
    )
        .into_response()
}

/// GET /auth/discord/login — redirect to Discord's authorize screen.
async fn login(Extension(ctx): Extension<Arc<AuthCtx>>, jar: CookieJar) -> Response {
    let Some(config) = ctx.config.as_ref() else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Discord login not configured").into_response();
    };
    // Random anti-CSRF state, echoed back on the callback.
    let state: String = {
        use rand::Rng;
        let mut rng = rand::thread_rng();
        (0..32)
            .map(|_| char::from(b"abcdefghijklmnopqrstuvwxyz0123456789"[rng.gen_range(0..36)]))
            .collect()
    };
    let url = format!(
        "https://discord.com/oauth2/authorize?response_type=code&client_id={}&scope={}&state={}&redirect_uri={}",
        urlencode(&config.client_id),
        urlencode("identify guilds"),
        urlencode(&state),
        urlencode(&config.redirect_uri),
    );
    let jar = jar.add(build_cookie(
        STATE_COOKIE,
        state,
        600,
        config.cookie_domain.as_deref(),
    ));
    (jar, Redirect::to(&url)).into_response()
}

#[derive(Debug, Deserialize)]
struct CallbackQuery {
    code: Option<String>,
    state: Option<String>,
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
}

#[derive(Debug, Deserialize)]
struct DiscordUser {
    id: String,
    username: String,
    #[serde(default)]
    global_name: Option<String>,
}

#[derive(Debug, Deserialize)]
struct DiscordGuild {
    id: String,
}

/// GET /auth/discord/callback — exchange code, verify guild, set session.
async fn callback(
    Extension(ctx): Extension<Arc<AuthCtx>>,
    jar: CookieJar,
    Query(q): Query<CallbackQuery>,
) -> Response {
    let Some(config) = ctx.config.as_ref() else {
        return (StatusCode::SERVICE_UNAVAILABLE, "Discord login not configured").into_response();
    };

    // Verify anti-CSRF state.
    let expected = jar.get(STATE_COOKIE).map(|c| c.value().to_string());
    let jar = jar.remove(removal_cookie(STATE_COOKIE, config.cookie_domain.as_deref()));
    match (&q.state, &expected) {
        (Some(s), Some(e)) if s == e => {}
        _ => return (StatusCode::BAD_REQUEST, "invalid oauth state").into_response(),
    }
    let Some(code) = q.code.as_ref() else {
        return (StatusCode::BAD_REQUEST, "missing code").into_response();
    };

    // Exchange the authorization code for an access token.
    let token: TokenResponse = match ctx
        .http
        .post("https://discord.com/api/oauth2/token")
        .form(&[
            ("client_id", config.client_id.as_str()),
            ("client_secret", config.client_secret.as_str()),
            ("grant_type", "authorization_code"),
            ("code", code.as_str()),
            ("redirect_uri", config.redirect_uri.as_str()),
        ])
        .send()
        .await
        .and_then(|r| r.error_for_status())
    {
        Ok(resp) => match resp.json().await {
            Ok(t) => t,
            Err(e) => return (StatusCode::BAD_GATEWAY, format!("token parse: {e}")).into_response(),
        },
        Err(e) => return (StatusCode::BAD_GATEWAY, format!("token exchange: {e}")).into_response(),
    };

    // Who is this user?
    let user: DiscordUser = match ctx
        .http
        .get("https://discord.com/api/users/@me")
        .bearer_auth(&token.access_token)
        .send()
        .await
        .and_then(|r| r.error_for_status())
    {
        Ok(resp) => match resp.json().await {
            Ok(u) => u,
            Err(e) => return (StatusCode::BAD_GATEWAY, format!("user parse: {e}")).into_response(),
        },
        Err(e) => return (StatusCode::BAD_GATEWAY, format!("user fetch: {e}")).into_response(),
    };

    // Is the user a member of the required guild?
    let guilds: Vec<DiscordGuild> = match ctx
        .http
        .get("https://discord.com/api/users/@me/guilds")
        .bearer_auth(&token.access_token)
        .send()
        .await
        .and_then(|r| r.error_for_status())
    {
        Ok(resp) => resp.json().await.unwrap_or_default(),
        Err(e) => return (StatusCode::BAD_GATEWAY, format!("guilds fetch: {e}")).into_response(),
    };
    let is_member = guilds.iter().any(|g| g.id == config.guild_id);
    if !is_member {
        // Serve a terminal 403 page (NOT a redirect to `/`, which the gate
        // would bounce back to login → infinite loop).
        let html = "<!doctype html><meta charset=\"utf-8\">\
            <body style=\"font-family:sans-serif;background:#121212;color:#ededed;text-align:center;padding:4rem\">\
            <h1>Acceso denegado</h1>\
            <p>Tu cuenta de Discord no está en el servidor autorizado.</p>\
            <p><a style=\"color:#22d3ee\" href=\"/auth/discord/login\">Reintentar</a></p>\
            </body>";
        return (StatusCode::FORBIDDEN, jar, Html(html)).into_response();
    }

    // Issue the web session.
    let display = user.global_name.unwrap_or(user.username);
    let session = match encode_session(&config.session_secret, &user.id, &display) {
        Ok(t) => t,
        Err(e) => return (StatusCode::INTERNAL_SERVER_ERROR, format!("session: {e}")).into_response(),
    };
    let jar = jar.add(build_cookie(
        SESSION_COOKIE,
        session,
        SESSION_TTL_SECS,
        config.cookie_domain.as_deref(),
    ));
    let url = format!("{}/", config.public_url.trim_end_matches('/'));
    (jar, Redirect::to(&url)).into_response()
}

#[derive(Serialize)]
struct MeResponse {
    id: String,
    name: String,
    #[serde(rename = "isAdmin")]
    is_admin: bool,
}

/// GET /auth/me — current user or 401.
async fn me(Extension(ctx): Extension<Arc<AuthCtx>>, jar: CookieJar) -> Response {
    match current_user(&ctx, &jar) {
        Some(claims) => {
            let admin = is_admin(&claims.sub);
            Json(MeResponse {
                id: claims.sub,
                name: claims.name,
                is_admin: admin,
            })
            .into_response()
        }
        None => StatusCode::UNAUTHORIZED.into_response(),
    }
}

/// POST /auth/logout — clear the session cookie.
async fn logout(Extension(ctx): Extension<Arc<AuthCtx>>, jar: CookieJar) -> Response {
    let domain = ctx
        .config
        .as_ref()
        .and_then(|c| c.cookie_domain.as_deref());
    let jar = jar.remove(removal_cookie(SESSION_COOKIE, domain));
    (jar, StatusCode::NO_CONTENT).into_response()
}

/// Middleware that gates the web app behind a valid Discord session.
///
/// Exempt: `/auth/*` (login flow) and `/rest/*` (Subsonic API, which has its
/// own token auth for phone clients). For everything else, an unauthenticated
/// page request (Accept: text/html) is redirected to the Discord login and any
/// other request gets 401. No-op when Discord login isn't configured.
pub async fn gate(
    Extension(ctx): Extension<Arc<AuthCtx>>,
    jar: CookieJar,
    req: Request,
    next: Next,
) -> Response {
    let path = req.uri().path();
    let exempt = path.starts_with("/auth/") || path.starts_with("/rest/");
    if exempt || ctx.config.is_none() || current_user(&ctx, &jar).is_some() {
        return next.run(req).await;
    }
    let wants_html = req
        .headers()
        .get(header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .map(|a| a.contains("text/html"))
        .unwrap_or(false);
    if wants_html {
        // Serve the branded intro/login page inline (keeps the clean URL and
        // lets the visitor start the Discord flow when they choose to).
        Html(LOGIN_PAGE).into_response()
    } else {
        StatusCode::UNAUTHORIZED.into_response()
    }
}

/// Build the `/auth/*` router. Wire `Extension(AuthCtx)` at the app level.
pub fn auth_router() -> Router {
    Router::new()
        .route("/auth/login", get(login_page))
        .route("/auth/character.png", get(character_png))
        .route("/auth/discord/login", get(login))
        .route("/auth/discord/callback", get(callback))
        .route("/auth/me", get(me))
        .route("/auth/logout", post(logout))
}
