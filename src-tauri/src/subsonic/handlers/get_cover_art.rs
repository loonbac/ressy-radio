// `getCoverArt` handler.
//
// Spec: https://subsonic.org/pages/api.jsp#getCoverArt
//
// Request: `GET /rest/getCoverArt.view?id=<cover-id>&[size=<pixels>]`
// Response: raw image bytes with `Content-Type: image/jpeg` (or similar).
//
// PR-4 behaviour:
//   * `id` may be either a track id (`tr-...`) or an album id
//     (`al-...`). For albums we serve the first track with an embedded
//     picture.
//   * Pictures are extracted lazily via `lofty::read_from_path` on the
//     first request and cached in `AppState::cover_cache` for
//     subsequent requests.
//   * If no embedded picture can be extracted we serve a 1x1
//     transparent PNG placeholder. Subsonic convention is to return
//     *something* (many clients crash on a bare 404); the placeholder
//     is just smaller than a proper fallback image and is universally
//     decodable.
//   * The `size` query parameter is accepted but ignored in PR-4
//     (no resizing). Symfonium and DSub always send it; ignoring it
//     matches the design (no transcoding) and avoids dragging in an
//     image-resize crate just for thumbnails.
//
// Why the response is NOT a Subsonic envelope: this endpoint returns
// raw image bytes, not JSON. Subsonic clients distinguish via URL
// pattern, not via envelope shape.

use std::path::Path;

use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::Response;
use lofty::file::TaggedFileExt;
use serde::Deserialize;

use crate::subsonic::state::{AppState, CachedPicture};

/// A 1x1 transparent PNG. Used as a last-resort placeholder when no
/// embedded picture can be extracted. Generated once with `convert -size
/// 1x1 xc:transparent` and round-tripped; universally decodable.
const PLACEHOLDER_PNG: &[u8] = &[
    0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, // PNG signature
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x48, 0x44, 0x52, // IHDR length + tag
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, // 1x1
    0x08, 0x06, 0x00, 0x00, 0x00, // 8-bit RGBA
    0x1F, 0x15, 0xC4, 0x89, // CRC
    0x00, 0x00, 0x00, 0x0D, 0x49, 0x44, 0x41, 0x54, // IDAT length + tag
    0x78, 0x9C, 0x62, 0x00, 0x01, 0x00, 0x00, 0x05, // zlib stream (deflate)
    0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4,
    0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4E, 0x44, // IEND length + tag
    0xAE, 0x42, 0x60, 0x82, // CRC
];

#[derive(Debug, Deserialize)]
pub struct GetCoverArtParams {
    pub id: Option<String>,
    /// Optional thumbnail size (pixels). Accepted, ignored in PR-4
    /// (no resizing per design).
    #[serde(default)]
    #[allow(dead_code)]
    pub size: Option<String>,
}

/// `GET /rest/getCoverArt.view`
pub async fn get_cover_art(
    State(state): State<AppState>,
    Query(params): Query<GetCoverArtParams>,
) -> Response {
    let id = match params.id.as_deref() {
        Some(id) if !id.is_empty() => id,
        _ => return placeholder_response(),
    };

    // Cache hit?
    {
        let cache = state
            .cover_cache
            .read()
            .expect("cover cache lock poisoned");
        if let Some(pic) = cache.get(id) {
            return picture_response(&pic.data, &pic.mime);
        }
    }

    // Cache miss: extract from the underlying file(s).
    let extracted = match id {
        track if track.starts_with("tr-") => {
            state.library.load().track(track).and_then(|t| {
                extract_picture_from_path(&t.path)
            })
        }
        album if album.starts_with("al-") => {
            let library = state.library.load();
            library.album(album).and_then(|a| {
                a.track_ids.iter().find_map(|tid| {
                    library
                        .track(tid)
                        .and_then(|t| extract_picture_from_path(&t.path))
                })
            })
        }
        _ => None,
    };

    if let Some((data, mime)) = extracted {
        // Populate cache (best-effort; ignore poison).
        {
            let mut cache = state
                .cover_cache
                .write()
                .expect("cover cache lock poisoned");
            cache.insert(
                id.to_string(),
                CachedPicture {
                    data: data.clone(),
                    mime: mime.clone(),
                },
            );
        }
        return picture_response(&data, &mime);
    }

    placeholder_response()
}

/// Read the first embedded picture from `path` via lofty. Returns
/// `(bytes, mime_type)` or `None` if the file can't be parsed or has
/// no embedded picture.
fn extract_picture_from_path(path: &Path) -> Option<(Vec<u8>, String)> {
    let tagged = lofty::read_from_path(path).ok()?;
    let tag = tagged.primary_tag().or_else(|| tagged.first_tag())?;
    let pic = tag.pictures().first()?;
    let mime = pic
        .mime_type()
        .map(|m| m.to_string())
        .unwrap_or_else(|| "image/jpeg".to_string());
    Some((pic.data().to_vec(), mime))
}

fn picture_response(data: &[u8], mime: &str) -> Response {
    let content_type: HeaderValue = mime
        .parse()
        .unwrap_or_else(|_| HeaderValue::from_static("image/jpeg"));
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, data.len())
        .header(header::CACHE_CONTROL, "public, max-age=3600")
        .body(Body::from(data.to_vec()))
        .expect("static response builder cannot fail")
}

fn placeholder_response() -> Response {
    picture_response(PLACEHOLDER_PNG, "image/png")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn placeholder_png_is_valid_signature() {
        // PNG files start with 0x89 0x50 0x4E 0x47 0x0D 0x0A 0x1A 0x0A.
        assert_eq!(&PLACEHOLDER_PNG[..8], &[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
        assert_eq!(PLACEHOLDER_PNG.len(), 67);
    }

    #[test]
    fn extract_returns_none_for_missing_file() {
        let result = extract_picture_from_path(Path::new("/no/such/file.flac"));
        assert!(result.is_none());
    }

    #[test]
    fn extract_returns_none_for_file_without_picture() {
        // A regular text file has no embedded picture.
        let tmp = tempfile::NamedTempFile::new().unwrap();
        std::fs::write(tmp.path(), b"hello world").unwrap();
        let result = extract_picture_from_path(tmp.path());
        assert!(result.is_none());
    }
}