// `stream` handler with HTTP Range support.
//
// Spec: https://subsonic.org/pages/api.jsp#stream
//
// Request: `GET /rest/stream?id=<track-id>&maxBitRate=&format=`
//   * `id`        — required, track id
//   * `maxBitRate`— accepted, ignored in PR-3 (no transcoding per design)
//   * `format`    — accepted, ignored in PR-3 (native bytes)
//
// Response: raw audio bytes with `Content-Type: audio/flac` (or similar).
//
// Range handling per RFC 7233 §4:
//   * No `Range` header → 200 OK + full file
//   * `Range: bytes=N-M`  → 206 Partial Content, `Content-Range: bytes N-M/TOTAL`
//   * `Range: bytes=N-`   → 206 Partial Content, bytes N..TOTAL-1
//   * `Range: bytes=-M`   → 206 Partial Content, last M bytes
//   * Invalid range (start >= size, unparseable) → 416 Range Not Satisfiable
//
// Why this matters: every modern Subsonic client (Symfonium, DSub,
// play:Sub) issues Range requests when the user scrubs through a track.
// A server that returns 200 + the full body makes the client buffer the
// entire file before playback starts.

use axum::body::Body;
use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio_util::io::ReaderStream;

use crate::subsonic::error::SubsonicError;
use crate::subsonic::response::err;
use crate::subsonic::state::AppState;

#[derive(Debug, Deserialize)]
pub struct StreamParams {
    pub id: Option<String>,
    /// Accepted for spec compliance; ignored (no transcoding in PR-3).
    #[serde(default)]
    #[allow(dead_code)]
    pub max_bit_rate: Option<String>,
    /// Accepted for spec compliance; ignored (serves native format).
    #[serde(default)]
    #[allow(dead_code)]
    pub format: Option<String>,
}

/// `GET /rest/stream.view`
pub async fn stream(
    State(state): State<AppState>,
    Query(params): Query<StreamParams>,
    headers: HeaderMap,
) -> Response {
    let id = match params.id.as_deref() {
        Some(id) if !id.is_empty() => id,
        _ => {
            let envelope = err(&SubsonicError::missing_parameter("id"));
            return (StatusCode::OK, envelope).into_response();
        }
    };

    let library = state.library.load();
    let track = match library.track(id) {
        Some(t) => t,
        None => {
            // Subsonic envelope even on a "binary" endpoint — clients parse
            // JSON regardless of the URL they hit.
            let envelope = err(&SubsonicError::data_not_found("song"));
            return (StatusCode::OK, envelope).into_response();
        }
    };

    let path = track.path.clone();
    let size = match tokio::fs::metadata(&path).await {
        Ok(m) => m.len(),
        Err(e) => {
            tracing::error!("stream: stat {} failed: {}", path.display(), e);
            let envelope = err(&SubsonicError::data_not_found("song"));
            return (StatusCode::OK, envelope).into_response();
        }
    };

    let content_type: HeaderValue = track
        .content_type
        .parse()
        .unwrap_or_else(|_| HeaderValue::from_static("application/octet-stream"));

    let range = parse_range_header(headers.get(header::RANGE).and_then(|v| v.to_str().ok()), size);

    match range {
        RangeResolution::None => {
            // No Range header: serve the full file.
            match tokio::fs::File::open(&path).await {
                Ok(file) => full_response(file, size, content_type),
                Err(e) => {
                    tracing::error!("stream: open {} failed: {}", path.display(), e);
                    let envelope = err(&SubsonicError::data_not_found("song"));
                    (StatusCode::OK, envelope).into_response()
                }
            }
        }
        RangeResolution::Invalid => {
            // Per RFC 7233 §4.4: malformed Range → 416 with Content-Range
            // advertising the full size so the client can recover.
            let mut resp = (
                StatusCode::RANGE_NOT_SATISFIABLE,
                "Requested range not satisfiable",
            )
                .into_response();
            resp.headers_mut().insert(
                header::CONTENT_RANGE,
                HeaderValue::from_str(&format!("bytes */{}", size))
                    .unwrap_or_else(|_| HeaderValue::from_static("bytes */0")),
            );
            resp
        }
        RangeResolution::Range { start, end } => {
            let length = end - start + 1;
            match open_and_seek(&path, start).await {
                Ok(file) => partial_response(file, start, end, length, size, content_type),
                Err(e) => {
                    tracing::error!(
                        "stream: open+seek {} @{} failed: {}",
                        path.display(),
                        start,
                        e
                    );
                    let envelope = err(&SubsonicError::data_not_found("song"));
                    (StatusCode::OK, envelope).into_response()
                }
            }
        }
    }
}

/// Open the file and seek to `start`. Returned file is positioned at
/// `start` so reading N bytes yields the requested slice.
async fn open_and_seek(path: &std::path::Path, start: u64) -> std::io::Result<tokio::fs::File> {
    let mut file = tokio::fs::File::open(path).await?;
    file.seek(std::io::SeekFrom::Start(start)).await?;
    Ok(file)
}

fn full_response(file: tokio::fs::File, size: u64, content_type: HeaderValue) -> Response {
    let stream = ReaderStream::new(file);
    let body = Body::from_stream(stream);
    let mut resp = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, size)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "public, max-age=3600")
        .body(body)
        .expect("static response builder cannot fail");
    // Drop the file handle into the response so it lives as long as the
    // body is streamed. (ReaderStream owns the file; nothing else to do.)
    let _ = resp.headers_mut();
    resp
}

fn partial_response(
    file: tokio::fs::File,
    start: u64,
    end: u64,
    length: u64,
    total: u64,
    content_type: HeaderValue,
) -> Response {
    let stream = ReaderStream::new(file.take(length));
    let body = Body::from_stream(stream);
    let range_header = format!("bytes {}-{}/{}", start, end, total);
    Response::builder()
        .status(StatusCode::PARTIAL_CONTENT)
        .header(header::CONTENT_TYPE, content_type)
        .header(header::CONTENT_LENGTH, length)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CACHE_CONTROL, "public, max-age=3600")
        .header(header::CONTENT_RANGE, range_header)
        .body(body)
        .expect("static response builder cannot fail")
}

/// Result of parsing a `Range` header.
#[derive(Debug, PartialEq, Eq)]
enum RangeResolution {
    /// No Range header (or `Range:` with no bytes spec).
    None,
    /// Range header present and well-formed.
    Range { start: u64, end: u64 },
    /// Range header present but malformed or unsatisfiable.
    Invalid,
}

/// Parse an HTTP `Range:` header value. Returns the byte range to serve,
/// or `Invalid` if the header was present but couldn't be satisfied.
///
/// Supports the common forms per RFC 7233:
///   * `bytes=N-M`  → exact range
///   * `bytes=N-`   → from N to end of file
///   * `bytes=-M`   → last M bytes of the file
///
/// Multi-range (`bytes=N-M,P-Q`) is rejected with `Invalid` — Subsonic
/// clients don't issue it and it complicates the response shape.
fn parse_range_header(raw: Option<&str>, file_size: u64) -> RangeResolution {
    let raw = match raw {
        Some(s) => s,
        None => return RangeResolution::None,
    };
    let raw = raw.trim();
    if raw.is_empty() {
        return RangeResolution::None;
    }
    let rest = match raw.strip_prefix("bytes=") {
        Some(r) => r,
        None => return RangeResolution::Invalid,
    };
    // Only single-range supported.
    if rest.contains(',') {
        return RangeResolution::Invalid;
    }
    let (start_s, end_s) = match rest.split_once('-') {
        Some(pair) => pair,
        None => return RangeResolution::Invalid,
    };
    let start_s = start_s.trim();
    let end_s = end_s.trim();

    // Suffix length: `bytes=-500` → last 500 bytes.
    if start_s.is_empty() {
        let suffix_len: u64 = match end_s.parse() {
            Ok(n) => n,
            Err(_) => return RangeResolution::Invalid,
        };
        if suffix_len == 0 || file_size == 0 {
            return RangeResolution::Invalid;
        }
        let suffix_len = suffix_len.min(file_size);
        let start = file_size - suffix_len;
        let end = file_size - 1;
        return RangeResolution::Range { start, end };
    }

    let start: u64 = match start_s.parse() {
        Ok(n) => n,
        Err(_) => return RangeResolution::Invalid,
    };
    if start >= file_size {
        return RangeResolution::Invalid;
    }
    let end: u64 = if end_s.is_empty() {
        file_size - 1
    } else {
        match end_s.parse::<u64>() {
            Ok(n) => n.min(file_size - 1),
            Err(_) => return RangeResolution::Invalid,
        }
    };
    if end < start {
        return RangeResolution::Invalid;
    }
    RangeResolution::Range { start, end }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn no_header_is_none() {
        assert_eq!(parse_range_header(None, 1000), RangeResolution::None);
        assert_eq!(parse_range_header(Some(""), 1000), RangeResolution::None);
    }

    #[test]
    fn parse_exact_range() {
        assert_eq!(
            parse_range_header(Some("bytes=100-200"), 1000),
            RangeResolution::Range { start: 100, end: 200 }
        );
    }

    #[test]
    fn parse_open_ended_range() {
        assert_eq!(
            parse_range_header(Some("bytes=500-"), 1000),
            RangeResolution::Range { start: 500, end: 999 }
        );
    }

    #[test]
    fn parse_suffix_range() {
        assert_eq!(
            parse_range_header(Some("bytes=-100"), 1000),
            RangeResolution::Range { start: 900, end: 999 }
        );
    }

    #[test]
    fn suffix_range_clamps_to_file_size() {
        // Asking for 5000 bytes from a 1000-byte file → all 1000 bytes.
        assert_eq!(
            parse_range_header(Some("bytes=-5000"), 1000),
            RangeResolution::Range { start: 0, end: 999 }
        );
    }

    #[test]
    fn start_past_end_is_invalid() {
        assert_eq!(
            parse_range_header(Some("bytes=99999-"), 1000),
            RangeResolution::Invalid
        );
    }

    #[test]
    fn malformed_prefix_is_invalid() {
        assert_eq!(
            parse_range_header(Some("bits=0-100"), 1000),
            RangeResolution::Invalid
        );
        assert_eq!(
            parse_range_header(Some("bytes=abc-def"), 1000),
            RangeResolution::Invalid
        );
    }

    #[test]
    fn multi_range_is_invalid() {
        assert_eq!(
            parse_range_header(Some("bytes=0-10,20-30"), 1000),
            RangeResolution::Invalid
        );
    }

    #[test]
    fn end_clamped_to_file_size() {
        // Client asks past EOF → clamp to last byte.
        assert_eq!(
            parse_range_header(Some("bytes=100-99999"), 1000),
            RangeResolution::Range { start: 100, end: 999 }
        );
    }

    // We keep the AsyncReadExt / AsyncSeekExt imports alive even though
    // we use them through `tokio::fs::File` directly — guards against
    // future refactors removing the only usage of these traits.
    #[allow(dead_code)]
    async fn _keep_traits_in_scope() {
        use tokio::io::AsyncReadExt;
        let mut f = tokio::fs::File::open("/dev/null").await.unwrap();
        let mut buf = [0u8; 4];
        let _ = f.read(&mut buf).await;
    }
}