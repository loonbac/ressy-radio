// `musica-server` — headless Subsonic server binary.
//
// Runs the same axum server the Tauri shell hosts, but without the
// WebView / event loop. Intended for:
//
//   * Headless deployments (NAS, home server, Raspberry Pi).
//   * Smoke tests against a real TCP socket in CI (no GTK required).
//   * Users who only want to share their music library with phone
//     clients (Symfonium, DSub, Substreamer) and don't need the GUI.
//
// PR-11 added this entrypoint + `musica_lib::run_server_only()` so the
// E2E smoke test can hit a real socket on systems where the Tauri
// GUI can't initialise (e.g. headless CI runners without an X server).
//
// Usage:
//   cargo run --bin musica-server
//
// Then point any Subsonic client at `http://<host>:4533/rest/` with
// username `musica` and password = `token_secret` from
// `~/.config/musica/config.toml`.

#[tokio::main]
async fn main() -> Result<(), String> {
    musica_lib::run_server_only().await
}