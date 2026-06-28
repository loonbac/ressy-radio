// Integration tests for the Subsonic REST 1.16.1 server.
//
// Uses `axum::Router::oneshot` to dispatch synthetic requests against a
// freshly-built router. We assert the JSON envelope shape per the spec:
//   { "subsonic-response": { "status":"ok"|"failed", "version":"1.16.1",
//     "type":"musica", "serverVersion":"0.1.0", "openSubsonic":true,
//     [endpoint payload] | "error": { "code", "message" } } }
//
// Reference: https://subsonic.org/pages/api.jsp

use std::path::PathBuf;
use std::str::FromStr;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use musica_lib::__test_support::{build_test_router, test_state};
use tower::ServiceExt;

const SUBSONIC_VERSION: &str = "1.16.1";

/// Build a query string with the Subsonic auth envelope. Token is
/// precomputed because tests need deterministic input.
fn auth_query(user: &str, secret: &str, salt: &str) -> String {
    use md5::{Digest, Md5};
    let mut hasher = Md5::new();
    hasher.update(secret.as_bytes());
    hasher.update(salt.as_bytes());
    let token = format!("{:x}", hasher.finalize());
    format!(
        "u={}&t={}&s={}&v={}&c=test",
        user, token, salt, SUBSONIC_VERSION
    )
}

#[tokio::test]
async fn ping_returns_ok_envelope() {
    let state = test_state();
    let app = build_test_router(state);

    let req = Request::builder()
        .method(Method::GET)
        .uri("/rest/ping.view?v=1.16.1&c=test")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let body_bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let body: serde_json::Value = serde_json::from_slice(&body_bytes).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    assert_eq!(body["subsonic-response"]["version"], SUBSONIC_VERSION);
    assert_eq!(body["subsonic-response"]["type"], "musica");
    assert_eq!(body["subsonic-response"]["openSubsonic"], true);
}

#[tokio::test]
async fn get_license_returns_valid_license() {
    let state = test_state();
    let app = build_test_router(state);

    let req = Request::builder()
        .method(Method::GET)
        .uri("/rest/getLicense.view?v=1.16.1&c=test")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    assert_eq!(body["subsonic-response"]["license"]["valid"], true);
    assert!(body["subsonic-response"]["license"]["email"].is_string());
    assert!(body["subsonic-response"]["license"]["licenseExpires"].is_string());
}

#[tokio::test]
async fn get_music_folders_with_invalid_creds_returns_code_40() {
    let state = test_state();
    let app = build_test_router(state);

    // Present-but-wrong token must yield code 40 (wrong creds) rather
    // than 10 (missing param) — the params exist, they're just bad.
    let req = Request::builder()
        .method(Method::GET)
        .uri(
            "/rest/getMusicFolders.view?u=musica\
             &t=00000000000000000000000000000000\
             &s=any-salt&v=1.16.1&c=test",
        )
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 40);
    assert!(body["subsonic-response"]["error"]["message"].is_string());
}

#[tokio::test]
async fn get_music_folders_with_missing_params_returns_code_10() {
    let state = test_state();
    let app = build_test_router(state);

    let req = Request::builder()
        .method(Method::GET)
        .uri("/rest/getMusicFolders.view?v=1.16.1&c=test")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 10);
}

#[tokio::test]
async fn get_music_folders_with_valid_auth_returns_folder() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-1");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getMusicFolders.view?{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    assert_eq!(
        body["subsonic-response"]["musicFolders"]["musicFolder"][0]["id"],
        1
    );
    assert!(body["subsonic-response"]["musicFolders"]["musicFolder"][0]["name"]
        .is_string());
}

#[tokio::test]
async fn get_artists_with_valid_auth_returns_index() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-2");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getArtists.view?{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);

    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    let index = &body["subsonic-response"]["artists"]["index"];
    assert!(index.is_array());
    assert!(index[0]["name"].is_string());
    assert!(index[0]["artist"].is_array());
}

#[tokio::test]
async fn error_envelope_shape_matches_spec() {
    let state = test_state();
    let app = build_test_router(state);

    // Send an obvious bad token to trigger code 40.
    let req = Request::builder()
        .method(Method::GET)
        .uri(
            "/rest/getMusicFolders.view?u=musica&t=00000000000000000000000000000000\
             &s=any&v=1.16.1&c=test",
        )
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    let err = &body["subsonic-response"]["error"];
    assert!(err.is_object());
    assert!(err["code"].is_u64());
    assert!(err["message"].is_string());
}

#[tokio::test]
async fn cors_preflight_options_passes_through() {
    // CORS is a layer applied at lib.rs startup. Here we exercise the
    // underlying router (without CORS) — the OPTIONS short-circuit comes
    // from the layer. To verify CORS, we instead build the router WITH
    // the layer using a public re-export.
    let state = test_state();
    let app = musica_lib::__test_support::build_test_router_with_cors(state);

    let req = Request::builder()
        .method(Method::OPTIONS)
        .uri("/rest/ping.view")
        .header(header::ORIGIN, "http://example.com")
        .header(header::ACCESS_CONTROL_REQUEST_METHOD, "GET")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let status = resp.status();
    let allow_origin = resp
        .headers()
        .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
        .map(|v| v.to_str().unwrap().to_string());

    assert!(
        status == StatusCode::OK || status == StatusCode::NO_CONTENT,
        "preflight should succeed, got {}",
        status
    );
    assert_eq!(allow_origin.as_deref(), Some("*"));
}

#[tokio::test]
async fn auth_required_only_on_protected_routes() {
    let state = test_state();
    let app = build_test_router(state);

    // ping is public — succeeds without auth.
    let ping_req = Request::builder()
        .method(Method::GET)
        .uri("/rest/ping.view?v=1.16.1&c=test")
        .body(Body::empty())
        .unwrap();
    let ping_resp = app.clone().oneshot(ping_req).await.unwrap();
    assert_eq!(ping_resp.status(), StatusCode::OK);

    // getLicense is public.
    let lic_req = Request::builder()
        .method(Method::GET)
        .uri("/rest/getLicense.view?v=1.16.1&c=test")
        .body(Body::empty())
        .unwrap();
    let lic_resp = app.oneshot(lic_req).await.unwrap();
    assert_eq!(lic_resp.status(), StatusCode::OK);
}

// Sanity test: FromStr usage kept alive so the helper imports aren't
// flagged as unused in some toolchains.
#[test]
fn http_method_parses() {
    assert!(Method::from_str("GET").is_ok());
}

// Avoid PathBuf unused-import lint in some builds.
#[allow(dead_code)]
fn _path_marker() -> PathBuf {
    PathBuf::from("/tmp")
}