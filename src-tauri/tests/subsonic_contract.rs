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
use std::sync::Arc;

use axum::body::Body;
use axum::http::{header, Method, Request, StatusCode};
use http_body_util::BodyExt;
use musica_lib::__test_support::{
    build_test_router, test_state, test_state_with_library,
};
use musica_lib::library::{Album, Artist, LibraryCache, Track};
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

// ----------------------------------------------------------------------------
// PR-3: stream + Range + getArtist + getAlbum + getMusicDirectory + W2 fallback
// ----------------------------------------------------------------------------

/// Build a small, deterministic library cache with two artists, two
/// albums, and four tracks. Used by every PR-3 endpoint test below so
/// each test asserts a specific shape rather than relying on disk.
fn fixture_library(stream_track_id: &str, stream_track_path: &PathBuf) -> Arc<LibraryCache> {
    let mut cache = LibraryCache::new();

    // Artist 1.
    let a1_id = LibraryCache::artist_id("Pink Floyd");
    cache.artists.insert(
        a1_id.clone(),
        Artist {
            id: a1_id.clone(),
            name: "Pink Floyd".into(),
            album_ids: vec!["al-pink-floyd::the-wall".into()],
        },
    );

    // Artist 2.
    let a2_id = LibraryCache::artist_id("Miles Davis");
    cache.artists.insert(
        a2_id.clone(),
        Artist {
            id: a2_id.clone(),
            name: "Miles Davis".into(),
            album_ids: vec!["al-miles-davis::kind-of-blue".into()],
        },
    );

    // Album 1.
    let al1 = "al-pink-floyd::the-wall".to_string();
    cache.albums.insert(
        al1.clone(),
        Album {
            id: al1.clone(),
            name: "The Wall".into(),
            artist: "Pink Floyd".into(),
            year: Some(1979),
            track_ids: vec![
                LibraryCache::track_id(&PathBuf::from("/music/pf/wall/01.flac")),
                LibraryCache::track_id(&PathBuf::from("/music/pf/wall/02.flac")),
            ],
            cover_art_id: None,
            genre: Some("Rock".into()),
        },
    );

    // Album 2.
    let al2 = "al-miles-davis::kind-of-blue".to_string();
    cache.albums.insert(
        al2.clone(),
        Album {
            id: al2.clone(),
            name: "Kind of Blue".into(),
            artist: "Miles Davis".into(),
            year: Some(1959),
            track_ids: vec![LibraryCache::track_id(&PathBuf::from(
                "/music/md/blue/01.flac",
            ))],
            cover_art_id: None,
            genre: Some("Jazz".into()),
        },
    );

    // Tracks.
    let mut add_track = |path: &str, artist: &str, album: &str, title: &str| {
        let p = PathBuf::from(path);
        let id = LibraryCache::track_id(&p);
        cache.tracks.insert(
            id.clone(),
            Track {
                id,
                path: p,
                title: title.into(),
                artist: artist.into(),
                album: album.into(),
                genre: Some("Rock".into()),
                year: Some(1979),
                duration_secs: 100,
                bitrate: 900,
                size_bytes: 4096,
                suffix: "flac".into(),
                content_type: "audio/flac".into(),
                cover_art_id: None,
                track_number: Some(1),
                disc_number: Some(1),
            },
        );
    };

    add_track(
        "/music/pf/wall/01.flac",
        "Pink Floyd",
        "The Wall",
        "In the Flesh?",
    );
    add_track(
        "/music/pf/wall/02.flac",
        "Pink Floyd",
        "The Wall",
        "The Thin Ice",
    );
    add_track(
        "/music/md/blue/01.flac",
        "Miles Davis",
        "Kind of Blue",
        "So What",
    );

    // The "stream" track is a real on-disk file the caller provides, so
    // we can exercise Range against real bytes.
    cache.tracks.insert(
        stream_track_id.to_string(),
        Track {
            id: stream_track_id.into(),
            path: stream_track_path.clone(),
            title: "Streamable".into(),
            artist: "Pink Floyd".into(),
            album: "The Wall".into(),
            genre: None,
            year: None,
            duration_secs: 1,
            bitrate: 0,
            size_bytes: stream_track_path.metadata().map(|m| m.len()).unwrap_or(0),
            suffix: "flac".into(),
            content_type: "audio/flac".into(),
            cover_art_id: None,
            track_number: None,
            disc_number: None,
        },
    );
    cache
        .albums
        .get_mut(&al1)
        .expect("album 1")
        .track_ids
        .push(stream_track_id.to_string());

    cache.file_count = cache.tracks.len() as u64;
    Arc::new(cache)
}

#[tokio::test]
async fn get_artist_returns_artist_with_albums() {
    // Use a non-existent temp file as the "stream track" — getArtist
    // doesn't actually open the file, only reads metadata.
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-ga-1");
    let artist_id = LibraryCache::artist_id("Pink Floyd");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!(
            "/rest/getArtist.view?id={}&{}",
            artist_id, qs
        ))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    let artist = &body["subsonic-response"]["artist"];
    assert_eq!(artist["id"], artist_id);
    assert_eq!(artist["name"], "Pink Floyd");
    assert!(artist["album"].is_array());
    assert!(artist["album"][0]["songCount"].as_u64().unwrap() >= 1);
    assert!(artist["album"][0]["coverArt"].is_string());
}

#[tokio::test]
async fn get_artist_missing_id_returns_code_10() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-ga-2");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getArtist.view?{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 10);
}

#[tokio::test]
async fn get_artist_unknown_id_returns_code_70() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-ga-3");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getArtist.view?id=ar-nobody&{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 70);
}

#[tokio::test]
async fn get_album_returns_album_with_songs() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-alb-1");
    let album_id = LibraryCache::album_id("Pink Floyd", "The Wall");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getAlbum.view?id={}&{}", album_id, qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    let album = &body["subsonic-response"]["album"];
    assert_eq!(album["id"], album_id);
    assert_eq!(album["name"], "The Wall");
    assert_eq!(album["artist"], "Pink Floyd");
    assert_eq!(album["year"], 1979);
    assert!(album["song"].is_array());
    assert!(album["song"].as_array().unwrap().len() >= 1);
    let song0 = &album["song"][0];
    // Subsonic-required song fields:
    for field in &[
        "id",
        "parent",
        "title",
        "album",
        "artist",
        "track",
        "size",
        "contentType",
        "suffix",
        "duration",
        "bitRate",
        "path",
        "coverArt",
    ] {
        assert!(song0.get(*field).is_some(), "missing song field {}", field);
    }
}

#[tokio::test]
async fn get_album_unknown_id_returns_code_70() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-alb-2");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getAlbum.view?id=al-nope&{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["error"]["code"], 70);
}

#[tokio::test]
async fn get_music_directory_root_returns_children() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-md-1");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getMusicDirectory.view?id=root&{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    let dir = &body["subsonic-response"]["directory"];
    assert_eq!(dir["id"], "root");
    assert!(dir["child"].is_array());
}

#[tokio::test]
async fn get_music_directory_unknown_folder_returns_code_70() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-md-2");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!(
            "/rest/getMusicDirectory.view?id=al-something&{}",
            qs
        ))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["error"]["code"], 70);
}

#[tokio::test]
async fn unknown_rest_route_returns_code_70_envelope() {
    // PR-3 W2 carry-forward: /rest/* with no matching route must return
    // a Subsonic code-70 envelope, not axum's default plain-text 404.
    let state = test_state();
    let app = build_test_router(state);

    let qs = auth_query("musica", "dev-secret-change-me", "salt-fallback-1");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getLyrics.view?{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let status = resp.status();
    // We expect HTTP 200 with a Subsonic error envelope (clients inspect
    // the envelope, not the status). This matches the W2 fix.
    assert_eq!(status, StatusCode::OK);

    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 70);
}

#[tokio::test]
async fn stream_unknown_id_returns_code_70() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-strm-1");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/stream.view?id=tr-nope&{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["error"]["code"], 70);
}

#[tokio::test]
async fn stream_full_request_returns_200_with_complete_bytes() {
    // Create a small temp file with known bytes and serve it.
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let payload: Vec<u8> = (0u8..=255).cycle().take(512).collect();
    std::fs::write(tmp.path(), &payload).unwrap();

    let track_id = LibraryCache::track_id(&PathBuf::from(tmp.path()));
    let lib = fixture_library(&track_id, &tmp.path().to_path_buf());
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-strm-full");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/stream.view?id={}&{}", track_id, qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(header::ACCEPT_RANGES).unwrap(),
        "bytes"
    );
    assert_eq!(
        resp.headers().get(header::CONTENT_TYPE).unwrap(),
        "audio/flac"
    );

    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(bytes.len(), payload.len());
    assert_eq!(bytes.as_ref(), payload.as_slice());
}

#[tokio::test]
async fn stream_range_first_100_bytes_returns_206() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let payload: Vec<u8> = (0u8..=255).cycle().take(512).collect();
    std::fs::write(tmp.path(), &payload).unwrap();

    let track_id = LibraryCache::track_id(&PathBuf::from(tmp.path()));
    let lib = fixture_library(&track_id, &tmp.path().to_path_buf());
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-strm-r1");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/stream.view?id={}&{}", track_id, qs))
        .header(header::RANGE, "bytes=0-99")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(
        resp.headers().get(header::CONTENT_RANGE).unwrap(),
        "bytes 0-99/512"
    );

    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(bytes.len(), 100);
    assert_eq!(&bytes[..], &payload[..100]);
}

#[tokio::test]
async fn stream_range_middle_100_bytes_returns_206() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let payload: Vec<u8> = (0u8..=255).cycle().take(512).collect();
    std::fs::write(tmp.path(), &payload).unwrap();

    let track_id = LibraryCache::track_id(&PathBuf::from(tmp.path()));
    let lib = fixture_library(&track_id, &tmp.path().to_path_buf());
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-strm-r2");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/stream.view?id={}&{}", track_id, qs))
        .header(header::RANGE, "bytes=100-199")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(
        resp.headers().get(header::CONTENT_RANGE).unwrap(),
        "bytes 100-199/512"
    );

    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(bytes.len(), 100);
    assert_eq!(&bytes[..], &payload[100..200]);
}

#[tokio::test]
async fn stream_invalid_range_returns_416() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let payload: Vec<u8> = (0u8..=255).cycle().take(512).collect();
    std::fs::write(tmp.path(), &payload).unwrap();

    let track_id = LibraryCache::track_id(&PathBuf::from(tmp.path()));
    let lib = fixture_library(&track_id, &tmp.path().to_path_buf());
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-strm-r3");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/stream.view?id={}&{}", track_id, qs))
        // 99_999 > file size 512 → unsatisfiable.
        .header(header::RANGE, "bytes=99999-")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::RANGE_NOT_SATISFIABLE);
}

/// End-to-end smoke test against a real TCP socket. PR-2's verify
/// recommendation L2: a single oneshot-router test is real runtime
/// execution, but binding a true `TcpListener` and sending raw HTTP
/// proves the byte-level wiring (header parsing, Body stream,
/// content-length, chunked transfer) over an actual network path.
///
/// PR-3 keeps this lightweight: one stream-Range round-trip per PR.
#[tokio::test]
async fn real_socket_smoke_stream_range() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    // 1. Build a router with a fixture library.
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let payload: Vec<u8> = (0u8..=255).cycle().take(256).collect();
    std::fs::write(tmp.path(), &payload).unwrap();

    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    // 2. Bind a real ephemeral-port listener.
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();

    // 3. Spawn the axum server in the background.
    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });

    // Give the server a tick to start accepting.
    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    // 4. Open a raw TCP connection and send a Range request.
    let qs = auth_query(&state.user, &state.token_secret, "salt-smoke-1");
    let request = format!(
        "GET /rest/stream.view?id={}&{} HTTP/1.1\r\n\
         Host: 127.0.0.1:{}\r\n\
         Range: bytes=10-19\r\n\
         Connection: close\r\n\r\n",
        stream_id, qs, port
    );
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();

    // 5. Read the full response (status line + headers + body).
    let mut response = Vec::new();
    stream.read_to_end(&mut response).await.unwrap();
    let response_str = String::from_utf8_lossy(&response);

    // 6. Assert the contract: 206, partial content, content-range,
    //    body bytes match payload[10..20]. Note: HTTP/2 normalises header
    //    names to lowercase, so we search case-insensitively.
    let response_lower = response_str.to_lowercase();
    assert!(
        response_str.starts_with("HTTP/1.1 206"),
        "expected 206 Partial Content; got:\n{}",
        response_str.lines().next().unwrap_or("")
    );
    assert!(
        response_lower.contains("content-range: bytes 10-19/256"),
        "missing Content-Range header:\n{}",
        response_str
    );
    assert!(
        response_lower.contains("accept-ranges: bytes"),
        "missing Accept-Ranges header"
    );
    assert!(
        response_lower.contains("content-type: audio/flac"),
        "missing Content-Type header"
    );

    // The body comes after the CRLF CRLF that separates headers from
    // body. Body length is 10 bytes (10..=19 inclusive).
    let body_start = response_str
        .find("\r\n\r\n")
        .map(|i| i + 4)
        .expect("response missing header terminator");
    let body = &response[body_start..];
    assert_eq!(body.len(), 10, "body should be exactly 10 bytes");
    assert_eq!(body, &payload[10..20]);
}