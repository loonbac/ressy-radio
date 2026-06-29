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
    // PR-12: use a populated library so the handler has real data to project.
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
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

// ----------------------------------------------------------------------------
// PR-4: getSong + getCoverArt + scrobble + setAutoDj
// ----------------------------------------------------------------------------
//
// Tests for the four new endpoints. Each endpoint has a "happy path",
// a "not found / unknown id" path, and a "no auth → code 40" path
// (the S3 carry-forward from PR-3).
//
// `getCoverArt` is special — it returns raw image bytes, not a Subsonic
// envelope, so its tests assert on the body bytes and the Content-Type
// header directly. We seed the cover cache with a known byte sequence
// (a JPEG magic header + padding) so we don't need a real FLAC with
// embedded art to exercise the handler.

/// Fake "JPEG" payload used by getCoverArt tests. Starts with the JPEG
/// magic bytes (`FF D8 FF E0`) so we can assert the Content-Type
/// contract and prove the body bytes round-trip through the cache.
fn fake_jpeg(seed: u8) -> Vec<u8> {
    let mut v = vec![0xFF, 0xD8, 0xFF, 0xE0];
    for i in 0..64 {
        v.push(seed.wrapping_add(i as u8));
    }
    v
}

/// `getSong` happy path: returns the full Subsonic song shape.
#[tokio::test]
async fn get_song_returns_full_song_shape() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-gs-1");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getSong.view?id={}&{}", stream_id, qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    let song = &body["subsonic-response"]["song"];
    assert_eq!(song["id"], stream_id);
    // All required Subsonic song fields:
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
        assert!(song.get(*field).is_some(), "missing song field {}", field);
    }
    // The stream_track uses a temp file but the LibraryCache stores
    // the absolute path; we assert only that the path string is non-empty.
    assert!(!song["path"].as_str().unwrap().is_empty());
}

/// `getSong` with an id that isn't in the library → code 70.
#[tokio::test]
async fn get_song_unknown_id_returns_code_70() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-gs-2");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getSong.view?id=tr-nope&{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 70);
}

/// `getSong` without auth → code 40 (PR-3 S3 carry-forward).
/// Send a *present-but-wrong* token so the middleware hits the
/// "wrong credentials" branch (code 40) rather than the "missing
/// parameter" branch (code 10). This matches how PR-2 verified the
/// auth middleware itself.
#[tokio::test]
async fn get_song_without_auth_returns_code_40() {
    let state = test_state();
    let app = build_test_router(state);

    let req = Request::builder()
        .method(Method::GET)
        .uri(
            "/rest/getSong.view?id=tr-anything\
             &u=musica&t=00000000000000000000000000000000&s=any-salt&v=1.16.1&c=test",
        )
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 40);
}

/// `getSong` full-shape verification: album, artist, year, trackNumber,
/// discNumber, genre are populated from the fixture.
#[tokio::test]
async fn get_song_full_shape_verification() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    // Use the "In the Flesh?" track which has full metadata.
    let track_id = LibraryCache::track_id(&PathBuf::from("/music/pf/wall/01.flac"));
    let qs = auth_query(&state.user, &state.token_secret, "salt-gs-3");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getSong.view?id={}&{}", track_id, qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    let song = &body["subsonic-response"]["song"];
    assert_eq!(song["title"], "In the Flesh?");
    assert_eq!(song["album"], "The Wall");
    assert_eq!(song["artist"], "Pink Floyd");
    assert_eq!(song["year"], 1979);
    assert_eq!(song["track"], 1);
    assert_eq!(song["discNumber"], 1);
    assert_eq!(song["suffix"], "flac");
    assert_eq!(song["contentType"], "audio/flac");
    assert_eq!(song["duration"], 100);
    assert_eq!(song["bitRate"], 900);
    assert_eq!(song["genre"], "Rock");
    // albumId and artistId are deterministic from the fixture names.
    assert_eq!(
        song["albumId"],
        LibraryCache::album_id("Pink Floyd", "The Wall")
    );
    assert_eq!(song["artistId"], LibraryCache::artist_id("Pink Floyd"));
}

/// `getCoverArt` happy path: a cache hit returns the cached bytes with
/// the matching Content-Type. We seed the cache directly because
/// building a real FLAC with embedded art in a test is overkill.
#[tokio::test]
async fn get_cover_art_returns_cached_bytes_with_correct_content_type() {
    let state = test_state();
    let cover_id = "tr-deadbeef";
    let payload = fake_jpeg(0x42);
    state.cover_cache.write().unwrap().insert(
        cover_id.to_string(),
        musica_lib::__test_support::CachedPicture {
            data: payload.clone(),
            mime: "image/jpeg".to_string(),
        },
    );
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-cca-1");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getCoverArt.view?id={}&{}", cover_id, qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(header::CONTENT_TYPE).unwrap(),
        "image/jpeg"
    );
    assert_eq!(
        resp.headers().get(header::CONTENT_LENGTH).unwrap(),
        payload.len().to_string().as_str()
    );

    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(bytes.as_ref(), payload.as_slice());
}

/// `getCoverArt` fallback: a cache miss + no extractable picture →
/// the handler returns the 1x1 transparent PNG placeholder. We
/// exercise this by requesting a cover id that has no entry in either
/// the cache or the library.
#[tokio::test]
async fn get_cover_art_returns_placeholder_when_no_picture_found() {
    let state = test_state();
    let app = build_test_router(state.clone());

    // `tr-zonk` is not in the library cache, so the extraction path
    // returns None and the placeholder is served.
    let qs = auth_query(&state.user, &state.token_secret, "salt-cca-2");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getCoverArt.view?id=tr-zonk&{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(header::CONTENT_TYPE).unwrap(),
        "image/png"
    );

    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    // PNG signature: 89 50 4E 47 0D 0A 1A 0A
    assert_eq!(&bytes[..8], &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    // The placeholder is a fixed 67-byte 1x1 transparent PNG.
    assert_eq!(bytes.len(), 67);
}

/// `getCoverArt` without auth → code 40 (PR-3 S3 carry-forward).
/// Send a present-but-wrong token so the middleware hits the
/// "wrong credentials" branch.
#[tokio::test]
async fn get_cover_art_without_auth_returns_code_40() {
    let state = test_state();
    let app = build_test_router(state);

    let req = Request::builder()
        .method(Method::GET)
        .uri(
            "/rest/getCoverArt.view?id=tr-anything\
             &u=musica&t=00000000000000000000000000000000&s=any-salt&v=1.16.1&c=test",
        )
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 40);
}

/// `scrobble` happy path: a fresh scrobble is recorded (buffer len
/// grows). Returns a Subsonic ok envelope.
#[tokio::test]
async fn scrobble_records_fresh_play() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-scb-1");
    let req = Request::builder()
        .method(Method::POST)
        .uri(format!(
            "/rest/scrobble.view?id={}&submission=true&time=1700000000000&{}",
            stream_id, qs
        ))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "ok");
    assert_eq!(state.scrobble_buffer.len(), 1);
}

/// `scrobble` with `submission=false` is still recorded (the buffer
/// keeps `submission` as a flag). Two different submissions on the
/// same `(track_id, time)` tuple are dedup'd.
#[tokio::test]
async fn scrobble_submission_false_is_recorded() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-scb-2");
    let req = Request::builder()
        .method(Method::POST)
        .uri(format!(
            "/rest/scrobble.view?id={}&submission=false&time=1700000001000&{}",
            stream_id, qs
        ))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["subsonic-response"]["status"], "ok");
    assert_eq!(state.scrobble_buffer.len(), 1);
}

/// Duplicate `(track_id, time)` tuples are deduplicated — the second
/// submit returns ok but doesn't grow the buffer.
#[tokio::test]
async fn scrobble_dedupes_duplicate_tuple() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-scb-3");

    // First submit.
    let req1 = Request::builder()
        .method(Method::POST)
        .uri(format!(
            "/rest/scrobble.view?id={}&submission=true&time=1700000002000&{}",
            stream_id, qs
        ))
        .body(Body::empty())
        .unwrap();
    let _ = app.clone().oneshot(req1).await.unwrap();
    assert_eq!(state.scrobble_buffer.len(), 1);

    // Identical tuple — dedup'd.
    let req2 = Request::builder()
        .method(Method::POST)
        .uri(format!(
            "/rest/scrobble.view?id={}&submission=true&time=1700000002000&{}",
            stream_id, qs
        ))
        .body(Body::empty())
        .unwrap();
    let resp = app.oneshot(req2).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["subsonic-response"]["status"], "ok");
    // Buffer didn't grow.
    assert_eq!(state.scrobble_buffer.len(), 1);
}

/// `scrobble` without auth → code 40 (PR-3 S3 carry-forward).
/// Send a present-but-wrong token so the middleware hits the
/// "wrong credentials" branch.
#[tokio::test]
async fn scrobble_without_auth_returns_code_40() {
    let state = test_state();
    let app = build_test_router(state);

    let req = Request::builder()
        .method(Method::POST)
        .uri(
            "/rest/scrobble.view?id=tr-anything&submission=true\
             &u=musica&t=00000000000000000000000000000000&s=any-salt&v=1.16.1&c=test",
        )
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 40);
}

/// `setAutoDj` enable: POST with `enabled=true` flips the flag.
#[tokio::test]
async fn set_auto_dj_enable_flips_flag() {
    let state = test_state();
    assert!(!*state.auto_dj_enabled.read().unwrap());
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-sadj-1");
    let req = Request::builder()
        .method(Method::POST)
        .uri(format!("/rest/setAutoDj.view?enabled=true&{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["subsonic-response"]["status"], "ok");
    assert!(*state.auto_dj_enabled.read().unwrap());
}

/// `setAutoDj` disable: POST with `enabled=false` flips the flag back.
#[tokio::test]
async fn set_auto_dj_disable_flips_flag() {
    let state = test_state();
    *state.auto_dj_enabled.write().unwrap() = true;
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-sadj-2");
    let req = Request::builder()
        .method(Method::POST)
        .uri(format!("/rest/setAutoDj.view?enabled=false&{}", qs))
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["subsonic-response"]["status"], "ok");
    assert!(!*state.auto_dj_enabled.read().unwrap());
}

/// `setAutoDj` idempotency: two enables in a row both succeed, the
/// flag stays `true`. (This matters because phone clients sometimes
/// retry the same call.)
#[tokio::test]
async fn set_auto_dj_repeat_is_idempotent() {
    let state = test_state();
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-sadj-3");
    let uri = format!("/rest/setAutoDj.view?enabled=true&{}", qs);

    let req1 = Request::builder()
        .method(Method::POST)
        .uri(&uri)
        .body(Body::empty())
        .unwrap();
    let resp1 = app.clone().oneshot(req1).await.unwrap();
    assert_eq!(resp1.status(), StatusCode::OK);

    let req2 = Request::builder()
        .method(Method::POST)
        .uri(&uri)
        .body(Body::empty())
        .unwrap();
    let resp2 = app.oneshot(req2).await.unwrap();
    assert_eq!(resp2.status(), StatusCode::OK);

    assert!(*state.auto_dj_enabled.read().unwrap());
}

/// `setAutoDj` without auth → code 40 (PR-3 S3 carry-forward).
/// Send a present-but-wrong token so the middleware hits the
/// "wrong credentials" branch.
#[tokio::test]
async fn set_auto_dj_without_auth_returns_code_40() {
    let state = test_state();
    let app = build_test_router(state);

    let req = Request::builder()
        .method(Method::POST)
        .uri(
            "/rest/setAutoDj.view?enabled=true\
             &u=musica&t=00000000000000000000000000000000&s=any-salt&v=1.16.1&c=test",
        )
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 40);
}

// ----------------------------------------------------------------------------
// PR-4 carry-forwards: S2 (open-ended + suffix Range forms at the stream
// endpoint) and S3 (no-auth → code 40 for new endpoints). S3 is covered
// by `get_song_without_auth_returns_code_40` etc. above; S2 needs new
// integration tests because the parser was only unit-tested in PR-3.
// ----------------------------------------------------------------------------

/// S2: `Range: bytes=N-` (open-ended) returns 206 with the trailing
/// slice. PR-3 unit-tested the parser but not the end-to-end path.
#[tokio::test]
async fn stream_open_ended_range_returns_206_with_trailing_slice() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let payload: Vec<u8> = (0u8..=255).cycle().take(512).collect();
    std::fs::write(tmp.path(), &payload).unwrap();

    let track_id = LibraryCache::track_id(&PathBuf::from(tmp.path()));
    let lib = fixture_library(&track_id, &tmp.path().to_path_buf());
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-rng-open");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/stream.view?id={}&{}", track_id, qs))
        // Open-ended from byte 100 → bytes 100..=511 (412 bytes).
        .header(header::RANGE, "bytes=100-")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(
        resp.headers().get(header::CONTENT_RANGE).unwrap(),
        "bytes 100-511/512"
    );

    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(bytes.len(), 412);
    assert_eq!(&bytes[..], &payload[100..]);
}

/// S2: `Range: bytes=-M` (suffix, last M bytes) returns 206 with the
/// final M bytes of the file.
#[tokio::test]
async fn stream_suffix_range_returns_206_with_last_m_bytes() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let payload: Vec<u8> = (0u8..=255).cycle().take(512).collect();
    std::fs::write(tmp.path(), &payload).unwrap();

    let track_id = LibraryCache::track_id(&PathBuf::from(tmp.path()));
    let lib = fixture_library(&track_id, &tmp.path().to_path_buf());
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-rng-suffix");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/stream.view?id={}&{}", track_id, qs))
        // Last 50 bytes → bytes 462..=511.
        .header(header::RANGE, "bytes=-50")
        .body(Body::empty())
        .unwrap();

    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(
        resp.headers().get(header::CONTENT_RANGE).unwrap(),
        "bytes 462-511/512"
    );

    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(bytes.len(), 50);
    assert_eq!(&bytes[..], &payload[462..]);
}

/// PR-4 real-socket smoke for `getCoverArt`. PR-3 verify recommended
/// keeping one real-socket smoke per PR for any new endpoint that
/// returns binary bytes; getCoverArt is the natural candidate.
///
/// We seed the cover cache with a known JPEG byte sequence, then
/// dispatch a raw HTTP request over a real `TcpListener` and assert
/// the framing (HTTP/1.1 200 + Content-Type: image/jpeg +
/// Content-Length + body bytes match the cached payload).
#[tokio::test]
async fn real_socket_smoke_get_cover_art() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let state = test_state();
    let cover_id = "tr-smoke-1";
    let payload = fake_jpeg(0xAB);
    state.cover_cache.write().unwrap().insert(
        cover_id.to_string(),
        musica_lib::__test_support::CachedPicture {
            data: payload.clone(),
            mime: "image/jpeg".to_string(),
        },
    );
    let app = build_test_router(state.clone());

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();

    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });

    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    let qs = auth_query(&state.user, &state.token_secret, "salt-cc-smoke");
    let request = format!(
        "GET /rest/getCoverArt.view?id={}&{} HTTP/1.1\r\n\
         Host: 127.0.0.1:{}\r\n\
         Connection: close\r\n\r\n",
        cover_id, qs, port
    );
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();

    let mut response = Vec::new();
    stream.read_to_end(&mut response).await.unwrap();
    let response_str = String::from_utf8_lossy(&response);
    let response_lower = response_str.to_lowercase();

    assert!(
        response_str.starts_with("HTTP/1.1 200"),
        "expected 200 OK; got:\n{}",
        response_str.lines().next().unwrap_or("")
    );
    assert!(
        response_lower.contains("content-type: image/jpeg"),
        "missing Content-Type header:\n{}",
        response_str
    );
    let len_header = format!("content-length: {}", payload.len());
    assert!(
        response_lower.contains(&len_header),
        "missing Content-Length header (expected `{}`):\n{}",
        len_header,
        response_str
    );

    // Body is everything after the CRLF CRLF separator.
    let body_start = response_str
        .find("\r\n\r\n")
        .map(|i| i + 4)
        .expect("response missing header terminator");
    let body = &response[body_start..];
    assert_eq!(body.len(), payload.len());
    assert_eq!(body, payload.as_slice());
}

/// PR-4 real-socket smoke for `setAutoDj` POST. Distinct from the
/// GET smokes above: confirms the POST method is wired correctly at
/// the router level over a real socket.
///
/// Per Subsonic convention, the auth params (u/t/s/v/c) go in the URL
/// query string — even for POST. The action-specific params
/// (`enabled=true`) also go in the query string (Symfonium sends them
/// there). The POST body is technically optional; we send an empty
/// body for symmetry.
#[tokio::test]
async fn real_socket_smoke_set_auto_dj_post() {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    let state = test_state();
    let app = build_test_router(state.clone());

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();

    tokio::spawn(async move {
        axum::serve(listener, app).await.unwrap();
    });

    tokio::time::sleep(std::time::Duration::from_millis(50)).await;

    let qs = auth_query(&state.user, &state.token_secret, "salt-sadj-smoke");
    let request = format!(
        "POST /rest/setAutoDj.view?enabled=true&{} HTTP/1.1\r\n\
         Host: 127.0.0.1:{}\r\n\
         Content-Length: 0\r\n\
         Connection: close\r\n\r\n",
        qs, port
    );
    let mut stream = tokio::net::TcpStream::connect(("127.0.0.1", port))
        .await
        .unwrap();
    stream.write_all(request.as_bytes()).await.unwrap();

    let mut response = Vec::new();
    stream.read_to_end(&mut response).await.unwrap();
    let response_str = String::from_utf8_lossy(&response);
    let response_lower = response_str.to_lowercase();

    assert!(
        response_str.starts_with("HTTP/1.1 200"),
        "expected 200 OK; got:\n{}",
        response_str.lines().next().unwrap_or("")
    );
    assert!(
        response_lower.contains("content-type: application/json"),
        "missing JSON Content-Type:\n{}",
        response_str
    );
    assert!(
        response_lower.contains("\"status\":\"ok\""),
        "expected ok envelope, got:\n{}",
        response_str
    );

    // Confirm the flag flipped on the server side.
    assert!(
        *state.auto_dj_enabled.read().unwrap(),
        "flag should be true after POST setAutoDj"
    );
}

// =============================================================================
// PR-12 regression tests for getArtists + getMusicDirectory.
// Live smoke testing (see SESSION_CHECKPOINT PR-12) revealed:
//   - getArtists used to return a placeholder "Sample Artist" regardless of the
//     real LibraryCache contents — clients never saw actual library artists.
//   - getMusicDirectory used to accept only the literal string "root", so any
//     client probing with the integer id returned by getMusicFolders hit
//     code-70 "directory not found".
// These tests pin both behaviours against a populated LibraryCache.
// =============================================================================

#[tokio::test]
async fn get_artists_with_real_library_returns_actual_artists_not_placeholder() {
    // PR-12 regression: a populated LibraryCache must surface in getArtists.
    // Previously the handler returned a hardcoded "Sample Artist".
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-pr12-1");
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

    let index = body["subsonic-response"]["artists"]["index"]
        .as_array()
        .expect("index array");

    // Collect every artist name across the index groups.
    let mut names: Vec<String> = Vec::new();
    for group in index {
        for artist in group["artist"].as_array().unwrap() {
            names.push(artist["name"].as_str().unwrap().to_string());
        }
    }

    // fixture_library seeds Pink Floyd + Miles Davis. The placeholder
    // "Sample Artist" must NOT appear.
    assert!(
        names.iter().any(|n| n == "Pink Floyd"),
        "Pink Floyd missing from getArtists: {:?}",
        names
    );
    assert!(
        names.iter().any(|n| n == "Miles Davis"),
        "Miles Davis missing from getArtists: {:?}",
        names
    );
    assert!(
        !names.iter().any(|n| n == "Sample Artist"),
        "Placeholder 'Sample Artist' still present in getArtists: {:?}",
        names
    );
}

#[tokio::test]
async fn get_artists_groups_artists_by_letter() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-pr12-2");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getArtists.view?{}", qs))
        .body(Body::empty())
        .unwrap();
    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    let index = body["subsonic-response"]["artists"]["index"]
        .as_array()
        .unwrap();
    // Index groups are keyed by first letter: "M" -> Miles Davis, "P" -> Pink Floyd.
    let letters: Vec<String> = index
        .iter()
        .map(|g| g["name"].as_str().unwrap().to_string())
        .collect();
    assert!(letters.contains(&"M".to_string()), "letters={:?}", letters);
    assert!(letters.contains(&"P".to_string()), "letters={:?}", letters);
}

#[tokio::test]
async fn get_artists_reports_album_count_per_artist() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-pr12-3");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getArtists.view?{}", qs))
        .body(Body::empty())
        .unwrap();
    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();

    let index = body["subsonic-response"]["artists"]["index"]
        .as_array()
        .unwrap();
    let mut found_pf = false;
    for group in index {
        for artist in group["artist"].as_array().unwrap() {
            if artist["name"].as_str() == Some("Pink Floyd") {
                assert_eq!(
                    artist["albumCount"].as_u64().unwrap(),
                    1,
                    "Pink Floyd should have 1 album in fixture_library"
                );
                found_pf = true;
            }
        }
    }
    assert!(found_pf, "Pink Floyd not found");
}

#[tokio::test]
async fn get_music_directory_accepts_integer_id_1() {
    // PR-12 regression: clients probe with the integer id that
    // getMusicFolders returned (1), not the literal "root".
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-pr12-4");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getMusicDirectory.view?id=1&{}", qs))
        .body(Body::empty())
        .unwrap();
    let resp = app.oneshot(req).await.unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(
        body["subsonic-response"]["status"], "ok",
        "expected ok, got: {}",
        body
    );
    let children = body["subsonic-response"]["directory"]["child"]
        .as_array()
        .expect("directory.child array");
    assert!(
        !children.is_empty(),
        "getMusicDirectory?id=1 must return at least one child"
    );
}

#[tokio::test]
async fn get_music_directory_still_accepts_literal_root_id() {
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-pr12-5");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!("/rest/getMusicDirectory.view?id=root&{}", qs))
        .body(Body::empty())
        .unwrap();
    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["subsonic-response"]["status"], "ok");
}

#[tokio::test]
async fn get_music_directory_returns_code_70_for_unknown_alphabetic_id() {
    // Non-root, non-integer ids must still produce code-70.
    let tmp = tempfile::NamedTempFile::new().unwrap();
    let stream_path = tmp.path().to_path_buf();
    let stream_id = LibraryCache::track_id(&stream_path);
    let lib = fixture_library(&stream_id, &stream_path);
    let state = test_state_with_library(lib);
    let app = build_test_router(state.clone());

    let qs = auth_query(&state.user, &state.token_secret, "salt-pr12-6");
    let req = Request::builder()
        .method(Method::GET)
        .uri(format!(
            "/rest/getMusicDirectory.view?id=ar-something&{}",
            qs
        ))
        .body(Body::empty())
        .unwrap();
    let resp = app.oneshot(req).await.unwrap();
    let body: serde_json::Value =
        serde_json::from_slice(&resp.into_body().collect().await.unwrap().to_bytes()).unwrap();
    assert_eq!(body["subsonic-response"]["status"], "failed");
    assert_eq!(body["subsonic-response"]["error"]["code"], 70);
}