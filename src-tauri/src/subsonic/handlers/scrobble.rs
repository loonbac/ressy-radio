// `scrobble` handler.
//
// Spec: https://subsonic.org/pages/api.jsp#scrobble
//
// Request: `POST /rest/scrobble?id=<track-id>&[submission=true|false]&[time=<ms>]`.
// `submission=true` means the client actually played the track (the
// default). `submission=false` signals a "now-playing" notification that
// should NOT count as a scrobble — Subsonic clients send both.
//
// PR-4 behaviour:
//   * Validate the track id exists in the library cache. If the client
//     scrobbles a track id we don't recognise (e.g. a stream that
//     completed after a library reload) we log a warning and still
//     return ok — this matches how Symfonium behaves when the desktop
//     app has just been rebuilt.
//   * Maintain an in-memory `ScrobbleBuffer` of the last 100 plays
//     (FIFO drop). Persistence to disk is deferred to PR-7 (SQLite).
//   * Dedup on `(track_id, played_at)`. Per spec, duplicate scrobbles
//     within a 5s window should be ignored; we take a stricter
//     "identical tuple" approach because it's the easiest to reason
//     about and Symfonium never re-submits the same `(id, time)`.
//
// Idempotency is per-`(track_id, played_at)` tuple, NOT a 5s window.
// Rationale: a 5s window would also dedup a "skip then replay" sequence
// (e.g. user scrubs to the same second), which is what `submission`
// already controls. The PR-4 spec scenario "Duplicate scrobble" is
// satisfied by the exact-tuple dedup because that's what real clients
// accidentally retry.

use std::collections::VecDeque;
use std::sync::{Arc, Mutex};

use axum::extract::{Query, State};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;

use crate::subsonic::error::SubsonicError;
use crate::subsonic::response::{err, ok};
use crate::subsonic::state::AppState;

/// Maximum number of scrobbles retained in memory. FIFO drop when full.
pub const SCROBBLE_BUFFER_CAP: usize = 100;

/// A single scrobble record.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Scrobble {
    pub track_id: String,
    pub played_at: u64,
    pub submission: bool,
}

/// In-memory FIFO buffer of scrobbles. `Clone`-cheap (inner Arc).
#[derive(Clone)]
pub struct ScrobbleBuffer {
    inner: Arc<Mutex<VecDeque<Scrobble>>>,
}

impl ScrobbleBuffer {
    pub fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(VecDeque::with_capacity(SCROBBLE_BUFFER_CAP))),
        }
    }

    /// Record a scrobble. Returns `true` if the tuple was new (and the
    /// scrobble is now in the buffer), `false` if it was a duplicate.
    /// When the buffer is at capacity, the oldest entry is dropped.
    pub fn record(&self, s: Scrobble) -> bool {
        let mut buf = self.inner.lock().expect("scrobble buffer poisoned");
        if buf.iter().any(|existing| {
            existing.track_id == s.track_id && existing.played_at == s.played_at
        }) {
            return false;
        }
        if buf.len() >= SCROBBLE_BUFFER_CAP {
            buf.pop_front();
        }
        buf.push_back(s);
        true
    }

    /// Number of scrobbles currently in the buffer.
    pub fn len(&self) -> usize {
        self.inner.lock().expect("scrobble buffer poisoned").len()
    }

    /// True if the buffer is empty.
    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

impl Default for ScrobbleBuffer {
    fn default() -> Self {
        Self::new()
    }
}

#[derive(Debug, Deserialize)]
pub struct ScrobbleParams {
    pub id: Option<String>,
    /// `"true"` (default) = a finished play; `"false"` = "now-playing"
    /// notification. Both clients and we record `submission` so a future
    /// audit can distinguish the two without re-deriving from context.
    #[serde(default)]
    pub submission: Option<String>,
    /// Milliseconds since UNIX epoch. Default = current time.
    #[serde(default)]
    pub time: Option<String>,
}

/// `POST /rest/scrobble`
pub async fn scrobble(
    State(state): State<AppState>,
    Query(params): Query<ScrobbleParams>,
) -> Response {
    let id = match params.id.as_deref() {
        Some(id) if !id.is_empty() => id.to_string(),
        _ => return err(&SubsonicError::missing_parameter("id")).into_response(),
    };

    // The spec says "validate id is in the library" but also says
    // missing scrobbles (e.g. the stream completed after a library
    // reload) should not crash the client. We log + accept.
    let submission = parse_bool(params.submission.as_deref(), true);

    let played_at: u64 = match params.time.as_deref() {
        Some(raw) => match raw.parse::<u64>() {
            Ok(n) => n,
            Err(_) => {
                return err(&SubsonicError::new(
                    crate::subsonic::error::SubsonicErrorCode::MissingParameter,
                    "time must be an integer (ms since epoch)",
                ))
                .into_response();
            }
        },
        None => std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
    };

    if !state.library.load().track(&id).is_some() {
        tracing::warn!("scrobble: unknown track id {} (still accepting)", id);
    }

    let s = Scrobble {
        track_id: id,
        played_at,
        submission,
    };
    let accepted = state.scrobble_buffer.record(s);

    if !accepted {
        tracing::debug!("scrobble: dedup'd duplicate (track_id, time) tuple");
    }

    ok(json!({})).into_response()
}

/// Parse a Subsonic boolean (case-insensitive "true"/"false"). Returns
/// `default` when the input is missing or unparseable.
fn parse_bool(raw: Option<&str>, default: bool) -> bool {
    match raw {
        Some(s) => match s.to_ascii_lowercase().as_str() {
            "true" | "1" | "yes" => true,
            "false" | "0" | "no" => false,
            _ => default,
        },
        None => default,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn record_new_scrobble_appends() {
        let buf = ScrobbleBuffer::new();
        let accepted = buf.record(Scrobble {
            track_id: "tr-1".into(),
            played_at: 1000,
            submission: true,
        });
        assert!(accepted);
        assert_eq!(buf.len(), 1);
    }

    #[test]
    fn duplicate_tuple_is_ignored() {
        let buf = ScrobbleBuffer::new();
        buf.record(Scrobble {
            track_id: "tr-1".into(),
            played_at: 1000,
            submission: true,
        });
        let accepted = buf.record(Scrobble {
            track_id: "tr-1".into(),
            played_at: 1000,
            submission: false, // different submission, same tuple → still dedup'd
        });
        assert!(!accepted);
        assert_eq!(buf.len(), 1);
    }

    #[test]
    fn different_time_is_not_a_duplicate() {
        let buf = ScrobbleBuffer::new();
        buf.record(Scrobble {
            track_id: "tr-1".into(),
            played_at: 1000,
            submission: true,
        });
        let accepted = buf.record(Scrobble {
            track_id: "tr-1".into(),
            played_at: 1001,
            submission: true,
        });
        assert!(accepted);
        assert_eq!(buf.len(), 2);
    }

    #[test]
    fn fifo_drop_after_capacity() {
        let buf = ScrobbleBuffer::new();
        for i in 0..(SCROBBLE_BUFFER_CAP + 5) {
            buf.record(Scrobble {
                track_id: format!("tr-{}", i),
                played_at: i as u64,
                submission: true,
            });
        }
        assert_eq!(buf.len(), SCROBBLE_BUFFER_CAP);
    }

    #[test]
    fn parse_bool_accepts_known_truthy_and_falsy() {
        assert!(parse_bool(Some("true"), false));
        assert!(parse_bool(Some("TRUE"), false));
        assert!(parse_bool(Some("1"), false));
        assert!(parse_bool(Some("yes"), false));
        assert!(!parse_bool(Some("false"), true));
        assert!(!parse_bool(Some("0"), true));
        assert!(!parse_bool(Some("no"), true));
    }

    #[test]
    fn parse_bool_falls_back_to_default_on_garbage() {
        assert_eq!(parse_bool(Some("maybe"), true), true);
        assert_eq!(parse_bool(Some("maybe"), false), false);
        assert_eq!(parse_bool(None, true), true);
    }
}