#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    octsum_local::launch(tauri::generate_context!());
}
