//! Read-only Palworld Steam save discovery + RecordData unlock extraction.

use flate2::read::ZlibDecoder;
use oozextract::Extractor;
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const HEADER_LEN: usize = 12;
const MAGIC_ZLIB: &[u8; 3] = b"PlZ";
const MAGIC_OODLE: &[u8; 3] = b"PlM";
const RELIC_GUID_CATALOG: &str = include_str!("../../public/data/relic-instance-guids.json");

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SteamAccountInfo {
    pub steam_id: String,
    pub path: String,
}

/// Background probe for Xbox / MS Store Palworld saves (WGS container).
/// Sync is not implemented yet; presence only.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct XboxSaveProbe {
    pub path: String,
    pub present: bool,
    /// True if the WGS folder exists and has at least one child entry.
    pub has_content: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorldSaveInfo {
    pub steam_id: String,
    pub world_id: String,
    pub path: String,
    pub world_name: Option<String>,
    pub host_player_name: Option<String>,
    pub host_player_level: Option<i32>,
    pub in_game_day: Option<i32>,
    pub has_level_sav: bool,
    pub has_players: bool,
    pub last_write_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SaveSyncResult {
    pub steam_id: String,
    pub world_id: String,
    pub world_name: Option<String>,
    pub player_file: String,
    pub fast_travel_guids: Vec<String>,
    pub relic_instance_guids: Vec<String>,
    pub note_ids: Vec<String>,
    pub tower_boss_flags: Vec<String>,
    pub alpha_defeat_flags: Vec<String>,
    pub relic_possess_num: Option<i32>,
}

fn local_app_data() -> Result<PathBuf, String> {
    // Windows and manually configured environments keep the existing behavior.
    if let Some(path) = std::env::var_os("LOCALAPPDATA") {
        if !path.is_empty() {
            return Ok(PathBuf::from(path));
        }
    }

    #[cfg(target_os = "linux")]
    {
        proton_local_app_data()
    }

    #[cfg(not(target_os = "linux"))]
    {
        Err("LOCALAPPDATA is not set".to_string())
    }
}

#[cfg(target_os = "linux")]
fn proton_local_app_data() -> Result<PathBuf, String> {
    const PALWORLD_APP_ID: &str = "1623730";

    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .ok_or_else(|| "HOME is not set".to_string())?;

    // Common native and Flatpak Steam locations.
    let steam_roots = [
        home.join(".steam/steam"),
        home.join(".steam/debian-installation"),
        home.join(".local/share/Steam"),
        home.join(".var/app/com.valvesoftware.Steam/data/Steam"),
    ];

    let mut libraries: Vec<PathBuf> = Vec::new();

    for root in steam_roots {
        push_unique_path(&mut libraries, root.clone());

        // Steam records additional libraries (other SSDs, drives, etc.) here.
        let library_file = root.join("steamapps/libraryfolders.vdf");
        let Ok(contents) = fs::read_to_string(library_file) else {
            continue;
        };

        for line in contents.lines() {
            if let Some(path) = parse_steam_library_path(line) {
                push_unique_path(&mut libraries, PathBuf::from(path));
            }
        }
    }

    for library in libraries {
        let candidate = library
            .join("steamapps")
            .join("compatdata")
            .join(PALWORLD_APP_ID)
            .join("pfx")
            .join("drive_c")
            .join("users")
            .join("steamuser")
            .join("AppData")
            .join("Local");

        if candidate.is_dir() {
            return Ok(candidate);
        }
    }

    Err(format!(
        "Could not find the Palworld Proton prefix (Steam app {PALWORLD_APP_ID}). \
         Set LOCALAPPDATA manually if Palworld uses a custom Proton prefix."
    ))
}

#[cfg(target_os = "linux")]
fn parse_steam_library_path(line: &str) -> Option<String> {
    let fields: Vec<&str> = line.split('"').collect();

    if fields.len() >= 4 && fields[1] == "path" {
        let path = fields[3].replace("\\\\", "\\");
        if !path.is_empty() {
            return Some(path);
        }
    }

    None
}

#[cfg(target_os = "linux")]
fn push_unique_path(paths: &mut Vec<PathBuf>, path: PathBuf) {
    if !paths.iter().any(|existing| existing == &path) {
        paths.push(path);
    }
}

pub fn save_games_root() -> Result<PathBuf, String> {
    Ok(local_app_data()?.join("Pal").join("Saved").join("SaveGames"))
}

/// SteamID64 folders are always 17 decimal digits.
fn is_steam_id64_folder(name: &str) -> bool {
    name.len() == 17 && name.chars().all(|c| c.is_ascii_digit())
}

/// Xbox / MS Store package family for Palworld (WGS saves).
const XBOX_PALWORLD_PACKAGE: &str = "PocketpairInc.Palworld_ad4psfrxyesvt";

pub fn xbox_wgs_root() -> Result<PathBuf, String> {
    Ok(local_app_data()?
        .join("Packages")
        .join(XBOX_PALWORLD_PACKAGE)
        .join("SystemAppData")
        .join("wgs"))
}

pub fn probe_xbox_saves() -> Result<XboxSaveProbe, String> {
    let path = xbox_wgs_root()?;
    let present = path.is_dir();
    let has_content = if present {
        fs::read_dir(&path)
            .map(|mut it| it.next().is_some())
            .unwrap_or(false)
    } else {
        false
    };
    Ok(XboxSaveProbe {
        path: path.to_string_lossy().into_owned(),
        present,
        has_content,
    })
}

pub fn list_steam_accounts() -> Result<Vec<SteamAccountInfo>, String> {
    let root = save_games_root()?;
    if !root.is_dir() {
        return Err(format!(
            "No Steam save folder at {}. Launch Palworld once on Steam.",
            root.display()
        ));
    }
    let mut out = Vec::new();
    for ent in fs::read_dir(&root).map_err(|e| e.to_string())? {
        let ent = ent.map_err(|e| e.to_string())?;
        if !ent.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let name = ent.file_name().to_string_lossy().into_owned();
        if is_steam_id64_folder(&name) {
            out.push(SteamAccountInfo {
                steam_id: name,
                path: ent.path().to_string_lossy().into_owned(),
            });
        }
    }
    out.sort_by(|a, b| a.steam_id.cmp(&b.steam_id));
    Ok(out)
}

fn system_time_to_ms(t: SystemTime) -> Option<u64> {
    t.duration_since(SystemTime::UNIX_EPOCH)
        .ok()
        .map(|d| d.as_millis() as u64)
}

fn world_last_write_ms(world_dir: &Path) -> Option<u64> {
    let mut latest: Option<SystemTime> = None;

    let mut consider = |path: &Path| {
        let Ok(modified) = fs::metadata(path).and_then(|m| m.modified()) else {
            return;
        };

        if latest.is_none_or(|current| modified > current) {
            latest = Some(modified);
        }
    };

    consider(&world_dir.join("Level.sav"));
    consider(&world_dir.join("LevelMeta.sav"));

    let players = world_dir.join("Players");
    if let Ok(entries) = fs::read_dir(players) {
        for entry in entries.flatten() {
            let path = entry.path();

            if path.extension().and_then(|e| e.to_str()) == Some("sav") {
                consider(&path);
            }
        }
    }

    latest.and_then(system_time_to_ms)
}

pub fn world_save_stamp(steam_id: &str, world_id: &str) -> Result<Option<u64>, String> {
    let world_dir = save_games_root()?.join(steam_id).join(world_id);

    if !world_dir.is_dir() {
        return Err(format!("World folder not found: {}", world_dir.display()));
    }

    Ok(world_last_write_ms(&world_dir))
}
fn read_level_meta(world_dir: &Path) -> (Option<String>, Option<String>, Option<i32>, Option<i32>) {
    let path = world_dir.join("LevelMeta.sav");
    let Ok(bytes) = fs::read(&path) else {
        return (None, None, None, None);
    };
    let Ok(gvas) = decompress_sav(&bytes) else {
        return (None, None, None, None);
    };
    (
        find_str_property(&gvas, b"WorldName"),
        find_str_property(&gvas, b"HostPlayerName"),
        find_int_property(&gvas, b"HostPlayerLevel"),
        find_int_property(&gvas, b"InGameDay"),
    )
}

pub fn list_worlds(steam_id: &str) -> Result<Vec<WorldSaveInfo>, String> {
    let root = save_games_root()?.join(steam_id);
    if !root.is_dir() {
        return Err(format!("Steam save folder not found: {}", root.display()));
    }
    let mut out = Vec::new();
    for ent in fs::read_dir(&root).map_err(|e| e.to_string())? {
        let ent = ent.map_err(|e| e.to_string())?;
        if !ent.file_type().map(|t| t.is_dir()).unwrap_or(false) {
            continue;
        }
        let world_id = ent.file_name().to_string_lossy().into_owned();
        // World IDs are 32-char hex folders
        if world_id.len() != 32 || !world_id.chars().all(|c| c.is_ascii_hexdigit()) {
            continue;
        }
        let path = ent.path();
        let has_level_sav = path.join("Level.sav").is_file();
        let players = path.join("Players");
        let has_players = players.is_dir()
            && fs::read_dir(&players)
                .map(|mut d| d.any(|e| e.map(|x| x.path().extension().is_some_and(|e| e == "sav")).unwrap_or(false)))
                .unwrap_or(false);
        let last_write_ms = world_last_write_ms(&path);
        let (world_name, host_player_name, host_player_level, in_game_day) = read_level_meta(&path);
        out.push(WorldSaveInfo {
            steam_id: steam_id.to_string(),
            world_id,
            path: path.to_string_lossy().into_owned(),
            world_name,
            host_player_name,
            host_player_level,
            in_game_day,
            has_level_sav,
            has_players,
            last_write_ms,
        });
    }
    out.sort_by(|a, b| b.last_write_ms.cmp(&a.last_write_ms));
    Ok(out)
}

fn pick_player_sav(world_dir: &Path) -> Result<PathBuf, String> {
    let players = world_dir.join("Players");
    if !players.is_dir() {
        return Err("World has no Players folder (join a world / play once)".into());
    }
    let host = players.join("00000000000000000000000000000001.sav");
    if host.is_file() {
        return Ok(host);
    }
    let mut best: Option<(SystemTime, PathBuf)> = None;
    for ent in fs::read_dir(&players).map_err(|e| e.to_string())? {
        let ent = ent.map_err(|e| e.to_string())?;
        let path = ent.path();
        if path.extension().and_then(|e| e.to_str()) != Some("sav") {
            continue;
        }
        let modified = ent
            .metadata()
            .and_then(|m| m.modified())
            .unwrap_or(SystemTime::UNIX_EPOCH);
        if best.as_ref().map(|(t, _)| modified > *t).unwrap_or(true) {
            best = Some((modified, path));
        }
    }
    best.map(|(_, p)| p)
        .ok_or_else(|| "No player .sav files found".into())
}

fn scan_known_relic_guids(gvas: &[u8]) -> Vec<String> {
    use std::collections::HashSet;

    let Ok(catalog) =
        serde_json::from_str::<serde_json::Map<String, serde_json::Value>>(RELIC_GUID_CATALOG)
    else {
        return Vec::new();
    };

    let wanted: HashSet<String> = catalog.keys().map(|k| k.to_ascii_uppercase()).collect();

    let mut found = HashSet::new();

    if gvas.len() < 32 {
        return Vec::new();
    }

    for i in 0..=(gvas.len() - 32) {
        let bytes = &gvas[i..i + 32];

        if !bytes.iter().all(|b| b.is_ascii_hexdigit()) {
            continue;
        }

        // Do not take a 32-byte slice from the middle of a longer hex string.
        if i > 0 && gvas[i - 1].is_ascii_hexdigit() {
            continue;
        }

        if i + 32 < gvas.len() && gvas[i + 32].is_ascii_hexdigit() {
            continue;
        }

        if let Ok(s) = std::str::from_utf8(bytes) {
            let guid = s.to_ascii_uppercase();

            if wanted.contains(&guid) {
                found.insert(guid);
            }
        }
    }

    let mut out: Vec<String> = found.into_iter().collect();
    out.sort();
    out
}

pub fn sync_world(steam_id: &str, world_id: &str) -> Result<SaveSyncResult, String> {
    let world_dir = save_games_root()?.join(steam_id).join(world_id);
    if !world_dir.is_dir() {
        return Err(format!("World folder not found: {}", world_dir.display()));
    }
    let player_path = pick_player_sav(&world_dir)?;
    let bytes = fs::read(&player_path).map_err(|e| {
        format!(
            "Could not read {}: {}. Close Palworld and try again.",
            player_path.display(),
            e
        )
    })?;
    let gvas = decompress_sav(&bytes)?;
    let (world_name, _, _, _) = read_level_meta(&world_dir);

    let fast_travel_guids = extract_name_bool_map_true_keys(&gvas, b"FastTravelPointUnlockFlag");
    let mut relic_instance_guids = scan_known_relic_guids(&gvas);

    // Fallback for older saves if the GUID scan does not find anything.
    if relic_instance_guids.is_empty() {
        relic_instance_guids =
            extract_name_bool_map_true_keys(&gvas, b"RelicObtainForInstanceFlag");
    }
    let note_ids = extract_name_bool_map_true_keys(&gvas, b"NoteObtainForInstanceFlag");
    let tower_boss_flags = extract_name_bool_map_true_keys(&gvas, b"TowerBossDefeatFlag");
    // Alpha / field bosses: keys are spawner names (see boss_mapping.json).
    let alpha_defeat_flags = extract_name_bool_map_true_keys(&gvas, b"NormalBossDefeatFlag");
    let relic_possess_num = find_int_property(&gvas, b"RelicPossessNum");

    Ok(SaveSyncResult {
        steam_id: steam_id.to_string(),
        world_id: world_id.to_string(),
        world_name,
        player_file: player_path
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default(),
        fast_travel_guids,
        relic_instance_guids,
        note_ids,
        tower_boss_flags,
        alpha_defeat_flags,
        relic_possess_num,
    })
}

pub fn decompress_sav(bytes: &[u8]) -> Result<Vec<u8>, String> {
    if bytes.len() < HEADER_LEN {
        return Err("Save file too small".into());
    }
    let uncompressed_len = u32::from_le_bytes(bytes[0..4].try_into().unwrap()) as usize;
    let compressed_len = u32::from_le_bytes(bytes[4..8].try_into().unwrap()) as usize;
    let magic = &bytes[8..11];
    let save_type = bytes[11];
    let body = &bytes[HEADER_LEN..];

    // Guard against absurd allocations from corrupt headers
    if uncompressed_len > 512 * 1024 * 1024 {
        return Err("Save uncompressed size looks invalid".into());
    }

    let decompressed = if magic == MAGIC_OODLE {
        if body.len() < compressed_len {
            return Err("Truncated PlM save".into());
        }
        let mut output = vec![0u8; uncompressed_len];
        Extractor::new()
            .read_from_slice(&body[..compressed_len], &mut output)
            .map_err(|e| format!("Oodle decompress failed: {e}"))?;
        output
    } else if magic == MAGIC_ZLIB {
        match save_type {
            0x30 => body.to_vec(),
            0x31 => zlib_decompress(body)?,
            0x32 => {
                let once = zlib_decompress(body)?;
                zlib_decompress(&once)?
            }
            _ => return Err(format!("Unhandled PlZ save type 0x{save_type:02x}")),
        }
    } else {
        return Err(format!(
            "Unknown save magic {:?} (expected PlM or PlZ)",
            String::from_utf8_lossy(magic)
        ));
    };

    if decompressed.len() != uncompressed_len {
        return Err(format!(
            "Decompressed length mismatch ({} vs {})",
            decompressed.len(),
            uncompressed_len
        ));
    }
    Ok(decompressed)
}

fn zlib_decompress(data: &[u8]) -> Result<Vec<u8>, String> {
    let mut decoder = ZlibDecoder::new(data);
    let mut out = Vec::new();
    decoder
        .read_to_end(&mut out)
        .map_err(|e| format!("zlib: {e}"))?;
    Ok(out)
}

/// Find `prop` as an FString value, then parse following MapProperty Name→Bool.
fn extract_name_bool_map_true_keys(gvas: &[u8], prop_name: &[u8]) -> Vec<String> {
    let mut needle = prop_name.to_vec();
    needle.push(0);
    // Property name appears as FString payload: u32 len, then name\0
    let Some(name_at) = find_subslice(gvas, &needle) else {
        return Vec::new();
    };
    if name_at < 4 {
        return Vec::new();
    }
    let declared = u32::from_le_bytes(gvas[name_at - 4..name_at].try_into().unwrap()) as usize;
    if declared != needle.len() {
        return Vec::new();
    }
    let mut i = name_at + needle.len();
    // Next FString is the property type (MapProperty)
    let Some(ty) = read_fstring(gvas, &mut i) else {
        return Vec::new();
    };
    if ty != "MapProperty" {
        return Vec::new();
    }
    // size u64
    if i + 8 > gvas.len() {
        return Vec::new();
    }
    i += 8;
    // key_type / value_type as FStrings
    let Some(key_ty) = read_fstring(gvas, &mut i) else {
        return Vec::new();
    };
    let Some(val_ty) = read_fstring(gvas, &mut i) else {
        return Vec::new();
    };
    if key_ty != "NameProperty" || val_ty != "BoolProperty" {
        return Vec::new();
    }
    // optional_guid: u8 has_guid, then optional 16 bytes
    if i >= gvas.len() {
        return Vec::new();
    }
    let has_guid = gvas[i];
    i += 1;
    if has_guid != 0 {
        if i + 16 > gvas.len() {
            return Vec::new();
        }
        i += 16;
    }
    if i + 8 > gvas.len() {
        return Vec::new();
    }
    i += 4; // unknown u32 (usually 0)
    let count = u32::from_le_bytes(gvas[i..i + 4].try_into().unwrap()) as usize;
    i += 4;
    let mut keys = Vec::with_capacity(count);
    for _ in 0..count {
        let Some(key) = read_fstring(gvas, &mut i) else {
            break;
        };
        if i >= gvas.len() {
            break;
        }
        let val = gvas[i];
        i += 1;
        if val != 0 {
            keys.push(key);
        }
    }
    keys
}

fn find_str_property(gvas: &[u8], prop_name: &[u8]) -> Option<String> {
    let mut needle = prop_name.to_vec();
    needle.push(0);
    let name_at = find_subslice(gvas, &needle)?;
    if name_at < 4 {
        return None;
    }
    let declared = u32::from_le_bytes(gvas[name_at - 4..name_at].try_into().ok()?) as usize;
    if declared != needle.len() {
        return None;
    }
    let mut i = name_at + needle.len();
    let ty = read_fstring(gvas, &mut i)?;
    if ty != "StrProperty" {
        return None;
    }
    // size u64
    if i + 8 > gvas.len() {
        return None;
    }
    i += 8;
    // optional_guid
    if i >= gvas.len() {
        return None;
    }
    let has_guid = gvas[i];
    i += 1;
    if has_guid != 0 {
        if i + 16 > gvas.len() {
            return None;
        }
        i += 16;
    }
    read_fstring(gvas, &mut i)
}

fn find_int_property(gvas: &[u8], prop_name: &[u8]) -> Option<i32> {
    let mut needle = prop_name.to_vec();
    needle.push(0);
    let name_at = find_subslice(gvas, &needle)?;
    if name_at < 4 {
        return None;
    }
    let declared = u32::from_le_bytes(gvas[name_at - 4..name_at].try_into().ok()?) as usize;
    if declared != needle.len() {
        return None;
    }
    let mut i = name_at + needle.len();
    let ty = read_fstring(gvas, &mut i)?;
    if ty != "IntProperty" {
        return None;
    }
    // size u64
    if i + 8 > gvas.len() {
        return None;
    }
    i += 8;
    if i >= gvas.len() {
        return None;
    }
    let has_guid = gvas[i];
    i += 1;
    if has_guid != 0 {
        if i + 16 > gvas.len() {
            return None;
        }
        i += 16;
    }
    if i + 4 > gvas.len() {
        return None;
    }
    Some(i32::from_le_bytes(gvas[i..i + 4].try_into().ok()?))
}

fn read_fstring(data: &[u8], i: &mut usize) -> Option<String> {
    if *i + 4 > data.len() {
        return None;
    }
    let len = i32::from_le_bytes(data[*i..*i + 4].try_into().ok()?);
    *i += 4;
    if len == 0 {
        return Some(String::new());
    }
    if len > 0 {
        let n = len as usize;
        if *i + n > data.len() {
            return None;
        }
        let raw = &data[*i..*i + n];
        *i += n;
        let end = raw.iter().position(|&b| b == 0).unwrap_or(raw.len());
        Some(String::from_utf8_lossy(&raw[..end]).into_owned())
    } else {
        let n = ((-len) as usize) * 2;
        if *i + n > data.len() {
            return None;
        }
        let raw = &data[*i..*i + n];
        *i += n;
        let u16s: Vec<u16> = raw
            .chunks_exact(2)
            .map(|c| u16::from_le_bytes([c[0], c[1]]))
            .take_while(|&c| c != 0)
            .collect();
        Some(String::from_utf16_lossy(&u16s))
    }
}

fn find_subslice(hay: &[u8], needle: &[u8]) -> Option<usize> {
    hay.windows(needle.len()).position(|w| w == needle)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decompress_and_parse_player_host_fixture() {
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("incoming")
            .join("save-re")
            .join("player_host.sav");
        if !path.is_file() {
            eprintln!("skip: fixture missing at {}", path.display());
            return;
        }
        let bytes = fs::read(&path).unwrap();
        let gvas = decompress_sav(&bytes).expect("decompress");
        assert!(gvas.starts_with(b"GVAS"));
        let ft = extract_name_bool_map_true_keys(&gvas, b"FastTravelPointUnlockFlag");
        assert!(ft.len() >= 10, "expected FT unlocks, got {}", ft.len());
        assert!(ft.iter().all(|k| k.len() == 32));
        let relics = extract_name_bool_map_true_keys(&gvas, b"RelicObtainForInstanceFlag");
        assert!(!relics.is_empty());
        let name = find_str_property(
            &decompress_sav(
                &fs::read(
                    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                        .join("..")
                        .join("incoming")
                        .join("save-re")
                        .join("LevelMeta.sav"),
                )
                .unwrap(),
            )
            .unwrap(),
            b"WorldName",
        );
        assert_eq!(name.as_deref(), Some("Degenerates Hood"));
    }

    #[test]
    fn steam_id64_folder_is_17_digits() {
        assert!(is_steam_id64_folder("76561198276893473"));
        assert!(!is_steam_id64_folder("7656119827689347")); // 16
        assert!(!is_steam_id64_folder("765611982768934731")); // 18
        assert!(!is_steam_id64_folder("not-a-steam-id"));
        assert!(!is_steam_id64_folder("0000000000000000")); // 16
    }

    #[test]
    fn list_real_steam_saves_if_present() {
        let Ok(accounts) = list_steam_accounts() else {
            return;
        };
        if accounts.is_empty() {
            return;
        }
        let worlds = list_worlds(&accounts[0].steam_id).unwrap();
        assert!(!worlds.is_empty());
        let full = worlds.iter().find(|w| w.has_level_sav && w.has_players);
        if let Some(w) = full {
            let sync = sync_world(&w.steam_id, &w.world_id).unwrap();
            assert!(!sync.fast_travel_guids.is_empty());
        }
    }
}
