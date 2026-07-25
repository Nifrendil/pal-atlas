mod live;

use live::{clear_live_cache, read_live_position as read_live_from_process, PlayerPosition};

/// Read-only live XYZ via GWorld pointer chain to RelativeLocation (UE5 doubles).
#[tauri::command]
fn read_live_position() -> Result<PlayerPosition, String> {
    read_live_from_process().map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_live_memory_cache() {
    clear_live_cache();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            read_live_position,
            clear_live_memory_cache
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
