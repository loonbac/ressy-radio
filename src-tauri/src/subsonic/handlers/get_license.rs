// `getLicense` handler — no auth required.
//
// musica is free/libre local software, so the "license" is always valid.
// We return dates far in the future so Subsonic clients (e.g. Symfonium)
// treat the account as active.

use axum::Json;
use serde_json::{json, Value};

use crate::subsonic::response::ok;

/// `GET /rest/getLicense.view`
pub async fn get_license() -> Json<Value> {
    ok(json!({
        "license": {
            "valid": true,
            "email": "musica@local",
            "licenseExpires": "2099-12-31T00:00:00Z",
            "trialExpires": "2099-12-31T00:00:00Z"
        }
    }))
}