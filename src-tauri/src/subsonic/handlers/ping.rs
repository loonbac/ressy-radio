// `ping` handler — no auth required.
//
// Subsonic clients use this to test connectivity. The spec mandates an
// empty ok envelope on success.

use axum::Json;
use serde_json::{json, Value};

use crate::subsonic::response::ok;

/// `GET /rest/ping.view`
pub async fn ping() -> Json<Value> {
    // The envelope builder already emits status/version/type/serverVersion/
    // openSubsonic. `ping` has no additional payload per spec, so we pass
    // an empty object.
    ok(json!({}))
}