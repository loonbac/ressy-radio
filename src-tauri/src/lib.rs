// musica_lib — Tauri shell entrypoint.
//
// PR-1 establishes the Rust runtime that hosts the Vite SPA inside the Tauri
// WebView and (in later PRs) will own the Subsonic REST server. For now this
// is a minimal `tauri::Builder` so `cargo check` and `pnpm tauri dev` succeed.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|_app| Ok(()))
        .run(tauri::generate_context!())
        .expect("error while running musica");
}
