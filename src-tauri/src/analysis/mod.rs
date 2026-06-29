// Tauri command bridge for offline audio analysis.
//
// PR-6 scope: this is the *stub* of the `analyze_track` command that the SPA
// will invoke when it wants the host process to persist a BPM/key result to
// SQLite. The real implementation comes in PR-7 (`rusqlite` schema +
// background queue + recency ordering + per-track persistence). For now the
// command exists in the `invoke_handler!` registry so the frontend can wire
// its analysis UI without a follow-up CLI/Rust rebuild, and so the contract
// (`Result<AnalysisResult, String>`) is stable end-to-end.
//
// Frontend contract (see `src/services/analysis/loader.ts`):
//   `invoke<AnalysisResult>('analyze_track', { path })` -> Promise.
//   - On PR-6 the promise ALWAYS rejects with the documented message below.
//   - On PR-7+ it resolves with the persisted row (or rejects with the
//     I/O error).
//
// The stub is intentionally cheap: no FS scan, no Tokio task, no panic path.
// It's only here to anchor the contract.
//
// ---
// Delete this stub when PR-7 lands the real implementation.

use serde::{Deserialize, Serialize};

/// Result shape the SPA expects. PR-7 will populate every field from SQLite;
/// for now the stub returns an error so the Promise rejects uniformly and the
/// UI surfaces a single "analysis unavailable" message.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct AnalysisResult {
    /// Absolute path on disk (matches the frontend's `trackPath`).
    pub path: String,
    /// Detected tempo in BPM.
    pub bpm: f32,
    /// Pitch class + scale reported by essentia (`"Am"`, `"C#maj"`, …).
    pub key: String,
    /// Pre-computed Camelot code (e.g. `"8A"` for A minor).
    pub camelot: String,
    /// Epoch milliseconds when the result was written.
    pub analyzed_at_ms: i64,
}

/// Tauri command stub. PR-6 just signals the unimplemented status; PR-7
/// will rewrite the body to:
///   1. Hash `path` + mtime into a stable cache key.
///   2. Read the existing SQLite row (if any) and return it on no-change.
///   3. Otherwise enqueue a Tokio task that runs the essentia pipeline and
///      writes the new row.
///   4. Emit `analysis:updated` with the new payload so the SPA's
///      `djStore.updateAnalysisProgress` picks it up.
///
/// Until then, every invocation fails with the documented message — the
/// frontend treats that as "analysis is offline, hide the BPM row".
#[tauri::command]
pub async fn analyze_track(path: String) -> Result<AnalysisResult, String> {
    Err(format!(
        "analyze_track is not yet wired to the background queue (PR-7); \
         requested for path: {}",
        path
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The stub command MUST reject with the documented message so the
    /// frontend can distinguish "not implemented yet" from a generic IO
    /// error. PR-7 will replace this assertion (it'll return Ok).
    #[tokio::test]
    async fn stub_returns_documented_error_message() {
        let err = analyze_track("/music/example.flac".to_string())
            .await
            .expect_err("analyze_track is a PR-6 stub and must fail");
        assert!(
            err.contains("analyze_track is not yet wired to the background queue (PR-7)"),
            "unexpected error message: {err}"
        );
        assert!(err.contains("/music/example.flac"), "path must be in the error: {err}");
    }

    /// The result type signature MUST be `Result<AnalysisResult, String>`
    /// (the SPA's contract). We assert it by constructing the success path
    /// with a buildable record; the assert is the type check.
    #[test]
    fn analysis_result_serialises_with_the_expected_fields() {
        let result = AnalysisResult {
            path: "/music/example.flac".to_string(),
            bpm: 128.0,
            key: "Am".to_string(),
            camelot: "8A".to_string(),
            analyzed_at_ms: 1_700_000_000_000,
        };

        let json = serde_json::to_string(&result).expect("serialise");
        assert!(json.contains("\"path\":\"/music/example.flac\""));
        assert!(json.contains("\"bpm\":128.0"));
        assert!(json.contains("\"key\":\"Am\""));
        assert!(json.contains("\"camelot\":\"8A\""));
        assert!(json.contains("\"analyzed_at_ms\":1700000000000"));
    }
}
