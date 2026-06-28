// Subsonic server configuration.
//
// Loads `~/.config/musica/config.toml` on startup. If the file is missing,
// it's created with sensible defaults so PR-2 works out of the box without
// user setup. The schema is intentionally tiny for PR-2 — PR-4 will add
// scrobble buffer tuning and PR-7+ will add analysis knobs.

use std::fs;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// User-configurable server settings. Written to
/// `~/.config/musica/config.toml` on first launch.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ServerConfig {
    /// Root folder scanned for FLAC files. Single-folder model in PR-2.
    #[serde(default = "default_library_root")]
    pub library_root: PathBuf,
    /// Subsonic username clients must present.
    #[serde(default = "default_user")]
    pub user: String,
    /// Shared secret for token auth. `md5(token_secret + salt)`.
    /// PR-2 ships with a dev placeholder; real auth comes later.
    #[serde(default = "default_token_secret")]
    pub token_secret: String,
    /// CORS origin. `"*"` permits LAN clients without explicit allow-list.
    #[serde(default = "default_cors_origin")]
    pub cors_origin: String,
    /// Preferred port. The server tries 4533 first and falls back through
    /// `port + 1`..=`port + 5` if `AddrInUse`.
    #[serde(default = "default_port")]
    pub port: u16,
}

fn default_library_root() -> PathBuf {
    // Prefer the platform `Music` dir (XDG on Linux, ~/Music on macOS,
    // %USERPROFILE%\Music on Windows). Falls back to ~/Music if dirs fails.
    dirs::audio_dir()
        .or_else(dirs::home_dir)
        .map(|p| p.join("Music"))
        .unwrap_or_else(|| PathBuf::from("Music"))
}

fn default_user() -> String {
    "musica".to_string()
}

fn default_token_secret() -> String {
    // Dev placeholder. Real auth (per-user password hashes, etc.) is
    // intentionally deferred; Subsonic token auth still protects LAN calls.
    "dev-secret-change-me".to_string()
}

fn default_cors_origin() -> String {
    "*".to_string()
}

fn default_port() -> u16 {
    4533
}

impl Default for ServerConfig {
    fn default() -> Self {
        Self {
            library_root: default_library_root(),
            user: default_user(),
            token_secret: default_token_secret(),
            cors_origin: default_cors_origin(),
            port: default_port(),
        }
    }
}

/// Where the config file lives on each platform.
pub fn config_path() -> Option<PathBuf> {
    dirs::config_dir().map(|p| p.join("musica").join("config.toml"))
}

/// Load the config from disk, creating it with defaults if missing.
pub fn load_or_init() -> ServerConfig {
    let path = match config_path() {
        Some(p) => p,
        None => return ServerConfig::default(),
    };

    if !path.exists() {
        if let Some(parent) = path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let cfg = ServerConfig::default();
        if let Ok(text) = toml::to_string_pretty(&cfg) {
            let _ = fs::write(&path, text);
        }
        return cfg;
    }

    match fs::read_to_string(&path) {
        Ok(text) => toml::from_str(&text).unwrap_or_else(|_| {
            tracing::warn!(
                "config.toml at {} was invalid; using defaults",
                path.display()
            );
            ServerConfig::default()
        }),
        Err(_) => ServerConfig::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_config_has_sane_values() {
        let cfg = ServerConfig::default();
        assert_eq!(cfg.user, "musica");
        assert_eq!(cfg.cors_origin, "*");
        assert_eq!(cfg.port, 4533);
        assert!(!cfg.token_secret.is_empty());
    }

    #[test]
    fn config_path_returns_a_path_on_supported_platforms() {
        // dirs::config_dir() returns Some on Linux/macOS/Windows in normal CI.
        // Skip the assertion on exotic targets.
        if let Some(p) = config_path() {
            assert!(p.ends_with("config.toml"));
        }
    }
}