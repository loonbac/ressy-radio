// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

#[cfg(feature = "tauri")]
fn main() {
    musica_lib::run()
}

#[cfg(not(feature = "tauri"))]
fn main() {
    eprintln!("This binary was built without the `tauri` feature. Use `musica-server` instead.");
    std::process::exit(1);
}
