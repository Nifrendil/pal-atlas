mod live;
mod save_sync;

use live::{clear_live_cache, read_live_position as read_live_from_process, PlayerPosition};
use save_sync::{SaveSyncResult, SteamAccountInfo, WorldSaveInfo, XboxSaveProbe};

/// Read-only live XYZ via GWorld pointer chain to RelativeLocation (UE5 doubles).
#[tauri::command]
fn read_live_position() -> Result<PlayerPosition, String> {
    read_live_from_process().map_err(|e| e.to_string())
}

#[tauri::command]
fn clear_live_memory_cache() {
    clear_live_cache();
}

#[tauri::command]
fn list_steam_save_accounts() -> Result<Vec<SteamAccountInfo>, String> {
    save_sync::list_steam_accounts()
}

#[tauri::command]
fn probe_xbox_saves() -> Result<XboxSaveProbe, String> {
    save_sync::probe_xbox_saves()
}

#[tauri::command]
fn list_world_saves(steam_id: String) -> Result<Vec<WorldSaveInfo>, String> {
    save_sync::list_worlds(&steam_id)
}

#[tauri::command]
fn sync_world_save(steam_id: String, world_id: String) -> Result<SaveSyncResult, String> {
    save_sync::sync_world(&steam_id, &world_id)
}

#[tauri::command]
fn world_save_stamp(steam_id: String, world_id: String) -> Result<Option<u64>, String> {
    save_sync::world_save_stamp(&steam_id, &world_id)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            read_live_position,
            clear_live_memory_cache,
            list_steam_save_accounts,
            probe_xbox_saves,
            list_world_saves,
            sync_world_save,
            world_save_stamp
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
