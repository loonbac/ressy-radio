fn main() {
    // Only run the Tauri build codegen when building the desktop shell.
    // The headless `musica-server` (built with `--no-default-features`) does
    // not need it and must not require the Tauri toolchain.
    if std::env::var("CARGO_FEATURE_TAURI").is_ok() {
        tauri_build::build();
    }
}
