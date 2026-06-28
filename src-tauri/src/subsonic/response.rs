// Subsonic response envelope builders.
//
// Every Subsonic endpoint returns a JSON document shaped as:
//   { "subsonic-response": { "status":"ok"|"failed", "version":"1.16.1",
//     "type":"musica", "serverVersion":"0.1.0", "openSubsonic":true, ... } }
//
// The `ok` envelope adds the endpoint payload as additional fields of
// the `subsonic-response` object (e.g. `license`, `musicFolders`, ...).
// The `err` envelope adds `error: { code, message }`.

use axum::Json;
use serde::Serialize;
use serde_json::{Map, Value};

use crate::subsonic::error::{error_envelope, SubsonicError, SUBSONIC_PROTOCOL_VERSION};

/// Marker identifying this server implementation to Subsonic clients.
const SERVER_TYPE: &str = "musica";

/// Build the success envelope by merging `payload` into the standard
/// `subsonic-response` object. The payload's top-level keys become
/// siblings of `status` / `version` / `type` / `serverVersion` /
/// `openSubsonic` — that's the spec shape for endpoint data.
pub fn ok<T: Serialize>(payload: T) -> Json<Value> {
    let mut response = Map::new();
    response.insert("status".into(), Value::String("ok".into()));
    response.insert("version".into(), Value::String(SUBSONIC_PROTOCOL_VERSION.into()));
    response.insert("type".into(), Value::String(SERVER_TYPE.into()));
    response.insert(
        "serverVersion".into(),
        Value::String(env!("CARGO_PKG_VERSION").into()),
    );
    response.insert("openSubsonic".into(), Value::Bool(true));

    // Merge serialized payload fields directly into the response object.
    if let Ok(Value::Object(extra)) = serde_json::to_value(payload) {
        for (k, v) in extra {
            response.insert(k, v);
        }
    }

    let mut envelope = Map::new();
    envelope.insert("subsonic-response".into(), Value::Object(response));
    Json(Value::Object(envelope))
}

/// Build the error envelope from a [`SubsonicError`].
pub fn err(error: &SubsonicError) -> Json<Value> {
    Json(error_envelope(error))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn ok_envelope_includes_required_top_level_fields() {
        let envelope = ok(json!({"license": {"valid": true}}));
        let resp = &envelope.0["subsonic-response"];
        assert_eq!(resp["status"], "ok");
        assert_eq!(resp["version"], "1.16.1");
        assert_eq!(resp["type"], "musica");
        assert_eq!(resp["openSubsonic"], true);
        assert_eq!(resp["license"]["valid"], true);
    }

    #[test]
    fn err_envelope_wraps_error_with_code_and_message() {
        let error = SubsonicError::wrong_credentials();
        let envelope = err(&error);
        let resp = &envelope.0["subsonic-response"];
        assert_eq!(resp["status"], "failed");
        assert_eq!(resp["error"]["code"], 40);
        assert!(resp["error"]["message"].is_string());
    }
}