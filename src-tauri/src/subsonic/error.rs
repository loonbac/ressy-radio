// Subsonic error envelope and internal error type.
//
// Per the Subsonic 1.16.1 spec, every error MUST use the standard envelope:
//   { "subsonic-response": { "status":"failed", "version":"1.16.1",
//     "type":"musica", "serverVersion":"0.1.0", "openSubsonic":true,
//     "error": { "code": <int>, "message": "<text>" } } }
//
// See: https://subsonic.org/pages/api.jsp

use serde::Serialize;

/// Standard Subsonic error codes. PR-2 only exercises WrongUsernameOrPassword
/// and MissingParameter; the rest are wired so PR-3+ endpoints can use them
/// without re-deriving the enum.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[allow(dead_code)]
pub enum SubsonicErrorCode {
    /// Generic success (not an error; included for completeness).
    Ok = 0,
    /// Required parameter is missing.
    MissingParameter = 10,
    /// Client must upgrade to a newer protocol version.
    ClientMustUpgrade = 20,
    /// Server must upgrade to a newer protocol version.
    ServerMustUpgrade = 30,
    /// Wrong username or password.
    WrongUsernameOrPassword = 40,
    /// Token authentication not supported by this server.
    TokenAuthNotSupported = 41,
    /// User not authorized for the given operation.
    UserNotAuthorized = 50,
    /// Trial period expired.
    TrialExpired = 60,
    /// Data not found.
    DataNotFound = 70,
}

impl SubsonicErrorCode {
    pub fn as_u32(self) -> u32 {
        self as u32
    }

    /// Default human-readable message for each code, used when callers
    /// don't supply their own.
    pub fn default_message(self) -> &'static str {
        match self {
            SubsonicErrorCode::Ok => "OK",
            SubsonicErrorCode::MissingParameter => "Required parameter is missing.",
            SubsonicErrorCode::ClientMustUpgrade => {
                "Incompatible Subsonic REST protocol version. Client must upgrade."
            }
            SubsonicErrorCode::ServerMustUpgrade => {
                "Incompatible Subsonic REST protocol version. Server must upgrade."
            }
            SubsonicErrorCode::WrongUsernameOrPassword => "Wrong username or password.",
            SubsonicErrorCode::TokenAuthNotSupported => {
                "Token authentication not supported by this server."
            }
            SubsonicErrorCode::UserNotAuthorized => "User not authorized for this operation.",
            SubsonicErrorCode::TrialExpired => "Trial period expired.",
            SubsonicErrorCode::DataNotFound => "Data not found.",
        }
    }
}

/// Internal error type used by handlers. Convertible to the standard
/// Subsonic JSON envelope via [`SubsonicError::into_envelope`].
#[derive(Debug)]
pub struct SubsonicError {
    pub code: SubsonicErrorCode,
    pub message: String,
}

impl SubsonicError {
    pub fn new(code: SubsonicErrorCode, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }

    /// Build the `error` sub-object of the Subsonic envelope.
    fn to_envelope_body(&self) -> ErrorBody {
        ErrorBody {
            code: self.code.as_u32(),
            message: self.message.clone(),
        }
    }
}

/// Convenience constructors for common cases.
#[allow(dead_code)]
impl SubsonicError {
    pub fn missing_parameter(name: &str) -> Self {
        Self::new(
            SubsonicErrorCode::MissingParameter,
            format!("Missing required parameter: {name}"),
        )
    }

    pub fn wrong_credentials() -> Self {
        Self::new(
            SubsonicErrorCode::WrongUsernameOrPassword,
            SubsonicErrorCode::WrongUsernameOrPassword.default_message(),
        )
    }

    pub fn data_not_found(what: &str) -> Self {
        Self::new(
            SubsonicErrorCode::DataNotFound,
            format!("{what} not found"),
        )
    }
}

#[derive(Debug, Serialize)]
struct ErrorBody {
    code: u32,
    message: String,
}

impl std::fmt::Display for SubsonicError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "[{}] {}", self.code.as_u32(), self.message)
    }
}

impl std::error::Error for SubsonicError {}

/// Subsonic REST protocol version implemented by this server.
pub const SUBSONIC_PROTOCOL_VERSION: &str = "1.16.1";

/// Build the full Subsonic envelope for an error response.
pub fn error_envelope(err: &SubsonicError) -> serde_json::Value {
    serde_json::json!({
        "subsonic-response": {
            "status": "failed",
            "version": SUBSONIC_PROTOCOL_VERSION,
            "type": "musica",
            "serverVersion": env!("CARGO_PKG_VERSION"),
            "openSubsonic": true,
            "error": err.to_envelope_body(),
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn envelope_shape_matches_spec() {
        let err = SubsonicError::wrong_credentials();
        let env = error_envelope(&err);
        let resp = &env["subsonic-response"];
        assert_eq!(resp["status"], "failed");
        assert_eq!(resp["version"], "1.16.1");
        assert_eq!(resp["type"], "musica");
        assert_eq!(resp["openSubsonic"], true);
        assert_eq!(resp["error"]["code"], 40);
        assert!(resp["error"]["message"].is_string());
    }

    #[test]
    fn codes_have_documented_values() {
        assert_eq!(SubsonicErrorCode::Ok.as_u32(), 0);
        assert_eq!(SubsonicErrorCode::MissingParameter.as_u32(), 10);
        assert_eq!(SubsonicErrorCode::ClientMustUpgrade.as_u32(), 20);
        assert_eq!(SubsonicErrorCode::ServerMustUpgrade.as_u32(), 30);
        assert_eq!(SubsonicErrorCode::WrongUsernameOrPassword.as_u32(), 40);
        assert_eq!(SubsonicErrorCode::TokenAuthNotSupported.as_u32(), 41);
        assert_eq!(SubsonicErrorCode::UserNotAuthorized.as_u32(), 50);
        assert_eq!(SubsonicErrorCode::TrialExpired.as_u32(), 60);
        assert_eq!(SubsonicErrorCode::DataNotFound.as_u32(), 70);
    }
}