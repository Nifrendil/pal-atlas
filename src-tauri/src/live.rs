//! Read-only live player XYZ from Palworld, driven by the CE cheat table.
//!
//! Source of truth: `src-tauri/ce/Palworld-Win64-Shipping.CT`
//! (Player Location AOB + pointer offsets only. Teleport / God Mode are ignored.)
//!
//! UE5.1 FVector = doubles. No memory writes.

use serde::Serialize;
use std::sync::Mutex;

#[derive(Debug, thiserror::Error)]
pub enum LiveError {
    #[error("Palworld process not found (start the game first)")]
    ProcessNotFound,
    #[error("Cannot open Palworld process: {0}")]
    OpenProcess(String),
    #[error("GWorld AOB not found in module (game update may have moved it)")]
    AobNotFound,
    #[error("Pointer chain broken at {0}")]
    ChainBroken(&'static str),
    #[error("Player coordinates look invalid: {0},{1},{2}")]
    InvalidCoords(f64, f64, f64),
    #[error("Live tracking is only supported on Windows and Linux/Proton")]
    #[allow(dead_code)]
    UnsupportedOs,
    #[error("Cheat table parse failed: {0}")]
    CtParse(String),
    #[error("{0}")]
    Other(String),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerPosition {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub source_file: String,
    pub player_id: Option<String>,
    pub map_hint: String,
    pub source: String,
    pub updated_ms: Option<u64>,
}

/// Embedded CE table (location script only is used).
const CT_XML: &str = include_str!("../ce/Palworld-Win64-Shipping.CT");

struct CtLiveConfig {
    /// AOB with `None` = wildcard byte.
    aob: Vec<Option<u8>>,
    /// Pointer offsets from UWorld* toward RootComponent (CE list reversed, drop final).
    /// CE lists final-first: [relX, root, pawn, pc, lp0, lpData, gi]
    chain: Vec<usize>,
    /// Final add on RootComponent for RelativeLocation.X (Y=+8, Z=+16).
    rel_loc: usize,
}

struct LiveCache {
    pid: u32,
    gworld_addr: usize,
}

static CACHE: Mutex<Option<LiveCache>> = Mutex::new(None);
static CT_CFG: Mutex<Option<CtLiveConfig>> = Mutex::new(None);

fn ct_config() -> Result<CtLiveConfig, LiveError> {
    let mut slot = CT_CFG.lock().map_err(|e| LiveError::Other(e.to_string()))?;
    if slot.is_none() {
        *slot = Some(parse_ct(CT_XML)?);
    }
    // Clone out
    let cfg = slot.as_ref().unwrap();
    Ok(CtLiveConfig {
        aob: cfg.aob.clone(),
        chain: cfg.chain.clone(),
        rel_loc: cfg.rel_loc,
    })
}

/// Parse AOB + Player X offsets from the CE table XML/AA script.
fn parse_ct(xml: &str) -> Result<CtLiveConfig, LiveError> {
    // aobscanmodule(name,module,AA BB ?? ...)
    let aob_re = regex_lite_aob(xml).ok_or_else(|| {
        LiveError::CtParse("aobscanmodule(...) for GWorld not found in CT".into())
    })?;

    // Prefer the "Player X" entry offsets (Double + Description contains Player X)
    let offsets = parse_player_x_offsets(xml)
        .ok_or_else(|| LiveError::CtParse("Player X offsets not found in CT".into()))?;

    if offsets.len() < 2 {
        return Err(LiveError::CtParse("offset chain too short".into()));
    }

    // CE lists final offset first. Last offset is first deref from [GWorld].
    // chain walks: UWorld* + off_n -> + off_n-1 -> ... -> Root*; then + rel_loc for X.
    let rel_loc = offsets[0];
    let mut chain: Vec<usize> = offsets[1..].to_vec();
    chain.reverse();

    Ok(CtLiveConfig {
        aob: aob_re,
        chain,
        rel_loc,
    })
}

fn regex_lite_aob(xml: &str) -> Option<Vec<Option<u8>>> {
    // Find: aobscanmodule(...,...,BYTES)
    let key = "aobscanmodule(";
    let start = xml.find(key)?;
    let rest = &xml[start + key.len()..];
    // third argument after two commas
    let mut commas = 0usize;
    let mut bytes_start = None;
    for (i, c) in rest.char_indices() {
        if c == ',' {
            commas += 1;
            if commas == 2 {
                bytes_start = Some(i + 1);
                break;
            }
        }
    }
    let bs = bytes_start?;
    let after = rest[bs..].trim_start();
    let end = after.find(')')?;
    let hex = after[..end].trim();
    parse_aob_bytes(hex)
}

fn parse_aob_bytes(hex: &str) -> Option<Vec<Option<u8>>> {
    let mut out = Vec::new();
    for tok in hex.split_whitespace() {
        if tok == "??" || tok == "?" {
            out.push(None);
        } else {
            out.push(Some(u8::from_str_radix(tok, 16).ok()?));
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn parse_player_x_offsets(xml: &str) -> Option<Vec<usize>> {
    // Find Description containing Player X, then nearest <Offsets> block
    let lower = xml.to_ascii_lowercase();
    let marker = "player x";
    let mut search_from = 0usize;
    while let Some(rel) = lower[search_from..].find(marker) {
        let abs = search_from + rel;
        // look ahead for Offsets
        let window = &xml[abs..abs.saturating_add(800).min(xml.len())];
        if let Some(off_rel) = window.find("<Offsets>") {
            let off_abs = abs + off_rel;
            let end = xml[off_abs..].find("</Offsets>")? + off_abs;
            let block = &xml[off_abs..end];
            let mut offsets = Vec::new();
            for part in block.split("<Offset>").skip(1) {
                let hex = part.split('<').next()?.trim();
                offsets.push(usize::from_str_radix(hex, 16).ok()?);
            }
            if !offsets.is_empty() {
                return Some(offsets);
            }
        }
        search_from = abs + marker.len();
    }
    None
}

fn map_hint(x: f64, y: f64) -> &'static str {
    const WT: (f64, f64, f64, f64) = (347351.5, 689148.5, -818197.0, -476400.0);
    if x >= WT.0 && x <= WT.1 && y >= WT.2 && y <= WT.3 {
        return "worldtree";
    }
    "palpagos"
}

fn find_aob(hay: &[u8], needle: &[Option<u8>]) -> Option<usize> {
    if needle.is_empty() || hay.len() < needle.len() {
        return None;
    }

    'outer: for i in 0..=hay.len() - needle.len() {
        for (j, want) in needle.iter().enumerate() {
            if let Some(want) = want {
                if hay[i + j] != *want {
                    continue 'outer;
                }
            }
        }

        return Some(i);
    }

    None
}

pub fn read_live_position() -> Result<PlayerPosition, LiveError> {
    #[cfg(windows)]
    {
        return win::read_live_windows();
    }

    #[cfg(target_os = "linux")]
    {
        return linux::read_live_linux();
    }

    #[cfg(not(any(windows, target_os = "linux")))]
    {
        Err(LiveError::UnsupportedOs)
    }
}

pub fn clear_live_cache() {
    if let Ok(mut g) = CACHE.lock() {
        *g = None;
    }
}

#[cfg(target_os = "linux")]
mod linux;

#[cfg(windows)]
mod win {
    use super::*;
    use std::mem::{size_of, zeroed};
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::Diagnostics::Debug::ReadProcessMemory;
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Module32FirstW, Module32NextW, Process32FirstW, Process32NextW,
        MODULEENTRY32W, PROCESSENTRY32W, TH32CS_SNAPMODULE, TH32CS_SNAPMODULE32,
        TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::Memory::{VirtualQueryEx, MEMORY_BASIC_INFORMATION, MEM_COMMIT};
    use windows::Win32::System::Threading::{
        OpenProcess, PROCESS_QUERY_INFORMATION, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_VM_READ,
    };

    /// Game binary only. Never attach to the Steam launcher `Palworld.exe`.
    const SHIPPING_EXE: &str = "Palworld-Win64-Shipping.exe";

    pub fn read_live_windows() -> Result<PlayerPosition, LiveError> {
        let cfg = ct_config()?;
        let pid = find_pid()?;
        let handle = open_process(pid)?;

        let result = (|| {
            let gworld_addr = resolve_gworld(handle, pid, &cfg.aob)?;
            let mut addr =
                read_ptr(handle, gworld_addr)?.ok_or(LiveError::ChainBroken("GWorld"))?;

            // Walk CE pointer chain (same as CT / teleport locAddr, without writes).
            for (i, &off) in cfg.chain.iter().enumerate() {
                let next = read_ptr(handle, addr + off)?.ok_or_else(|| {
                    let step = match i {
                        0 => "OwningGameInstance",
                        1 => "LocalPlayers.Data",
                        2 => "LocalPlayers[0]",
                        3 => "PlayerController",
                        4 => "AcknowledgedPawn",
                        5 => "RootComponent",
                        _ => "pointer",
                    };
                    LiveError::ChainBroken(step)
                })?;
                addr = next;
            }

            let x = read_f64(handle, addr + cfg.rel_loc)?;
            let y = read_f64(handle, addr + cfg.rel_loc + 8)?;
            let z = read_f64(handle, addr + cfg.rel_loc + 16)?;

            if !x.is_finite() || !y.is_finite() || !z.is_finite() {
                return Err(LiveError::InvalidCoords(x, y, z));
            }
            if x.abs() > 2_500_000.0 || y.abs() > 2_500_000.0 || z.abs() > 500_000.0 {
                return Err(LiveError::InvalidCoords(x, y, z));
            }

            let updated_ms = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .ok()
                .map(|d| d.as_millis() as u64);

            Ok(PlayerPosition {
                x,
                y,
                z,
                source_file: "CE CT AOB / pGWorld / RelativeLocation".into(),
                player_id: Some("local".into()),
                map_hint: map_hint(x, y).into(),
                source: "memory".into(),
                updated_ms,
            })
        })();

        unsafe {
            let _ = CloseHandle(handle);
        }
        result
    }

    fn find_pid() -> Result<u32, LiveError> {
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0)
                .map_err(|e| LiveError::Other(e.to_string()))?;
            let mut entry: PROCESSENTRY32W = zeroed();
            entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
            let mut ok = Process32FirstW(snap, &mut entry);
            while ok.is_ok() {
                let name = wchar_to_string(&entry.szExeFile);
                if name.eq_ignore_ascii_case(SHIPPING_EXE) {
                    let pid = entry.th32ProcessID;
                    let _ = CloseHandle(snap);
                    return Ok(pid);
                }
                ok = Process32NextW(snap, &mut entry);
            }
            let _ = CloseHandle(snap);
        }
        Err(LiveError::ProcessNotFound)
    }

    fn open_process(pid: u32) -> Result<HANDLE, LiveError> {
        unsafe {
            OpenProcess(PROCESS_VM_READ | PROCESS_QUERY_INFORMATION, false, pid)
                .or_else(|_| {
                    OpenProcess(
                        PROCESS_VM_READ | PROCESS_QUERY_LIMITED_INFORMATION,
                        false,
                        pid,
                    )
                })
                .map_err(|e| LiveError::OpenProcess(e.to_string()))
        }
    }

    fn region_readable(protect: windows::Win32::System::Memory::PAGE_PROTECTION_FLAGS) -> bool {
        // Strip PAGE_GUARD / PAGE_NOCACHE / PAGE_WRITECOMBINE modifiers.
        matches!(protect.0 & 0xFF, 0x02 | 0x04 | 0x08 | 0x20 | 0x40 | 0x80)
    }

    fn resolve_gworld(handle: HANDLE, pid: u32, aob: &[Option<u8>]) -> Result<usize, LiveError> {
        {
            let cache = CACHE.lock().map_err(|e| LiveError::Other(e.to_string()))?;
            if let Some(c) = cache.as_ref() {
                if c.pid == pid {
                    return Ok(c.gworld_addr);
                }
            }
        }

        let (base, size) = module_info(pid)?;
        let hit_off =
            scan_aob_in_process(handle, base, size, aob)?.ok_or(LiveError::AobNotFound)?;
        let abs_hit = base + hit_off;
        let mut disp_buf = [0u8; 4];
        read_into(handle, abs_hit + 3, &mut disp_buf)?;
        let disp = i32::from_le_bytes(disp_buf);
        let gworld_addr = (abs_hit + 7).wrapping_add(disp as isize as usize);

        let mut cache = CACHE.lock().map_err(|e| LiveError::Other(e.to_string()))?;
        *cache = Some(LiveCache { pid, gworld_addr });
        Ok(gworld_addr)
    }

    fn module_info(pid: u32) -> Result<(usize, usize), LiveError> {
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPMODULE | TH32CS_SNAPMODULE32, pid)
                .map_err(|e| LiveError::Other(e.to_string()))?;
            let mut entry: MODULEENTRY32W = zeroed();
            entry.dwSize = size_of::<MODULEENTRY32W>() as u32;
            let mut ok = Module32FirstW(snap, &mut entry);
            while ok.is_ok() {
                let name = wchar_to_string(&entry.szModule);
                if name.eq_ignore_ascii_case(SHIPPING_EXE) {
                    let base = entry.modBaseAddr as usize;
                    let size = entry.modBaseSize as usize;
                    let _ = CloseHandle(snap);
                    return Ok((base, size));
                }
                ok = Module32NextW(snap, &mut entry);
            }
            let _ = CloseHandle(snap);
        }
        Err(LiveError::Other(format!("{SHIPPING_EXE} module not found")))
    }

    fn scan_aob_in_process(
        handle: HANDLE,
        base: usize,
        size: usize,
        needle: &[Option<u8>],
    ) -> Result<Option<usize>, LiveError> {
        let nlen = needle.len();
        if nlen == 0 || size == 0 {
            return Ok(None);
        }
        let end = base.saturating_add(size);
        let overlap = nlen.saturating_sub(1);
        let mut addr = base;
        let mut prev_tail: Vec<u8> = Vec::new();

        while addr < end {
            let mut mbi = MEMORY_BASIC_INFORMATION::default();
            let queried = unsafe {
                VirtualQueryEx(
                    handle,
                    Some(addr as *const _),
                    &mut mbi,
                    size_of::<MEMORY_BASIC_INFORMATION>(),
                )
            };
            if queried == 0 {
                addr = addr.saturating_add(0x1000);
                prev_tail.clear();
                continue;
            }

            let region_base = mbi.BaseAddress as usize;
            let region_end = region_base.saturating_add(mbi.RegionSize).min(end);
            if region_end <= addr {
                addr = addr.saturating_add(0x1000);
                prev_tail.clear();
                continue;
            }

            let readable = mbi.State == MEM_COMMIT && region_readable(mbi.Protect);
            if !readable {
                addr = region_end;
                prev_tail.clear();
                continue;
            }

            let mut offset = addr.max(region_base);
            while offset < region_end {
                let take = (region_end - offset).min(2 * 1024 * 1024);
                let mut buf = vec![0u8; take];
                let mut read = 0usize;
                let ok = unsafe {
                    ReadProcessMemory(
                        handle,
                        offset as *const _,
                        buf.as_mut_ptr() as *mut _,
                        buf.len(),
                        Some(&mut read),
                    )
                };
                if ok.is_err() || read == 0 {
                    offset = offset.saturating_add(0x1000);
                    prev_tail.clear();
                    continue;
                }
                buf.truncate(read);

                let mut hay = Vec::with_capacity(prev_tail.len() + buf.len());
                hay.extend_from_slice(&prev_tail);
                hay.extend_from_slice(&buf);

                if let Some(rel) = find_aob(&hay, needle) {
                    let abs = offset + rel - prev_tail.len();
                    return Ok(Some(abs - base));
                }

                if hay.len() >= overlap {
                    prev_tail = hay[hay.len() - overlap..].to_vec();
                } else {
                    prev_tail = hay;
                }
                offset += read;
            }
            addr = region_end;
        }
        Ok(None)
    }

    fn read_ptr(handle: HANDLE, addr: usize) -> Result<Option<usize>, LiveError> {
        let mut buf = [0u8; 8];
        read_into(handle, addr, &mut buf)?;
        let p = u64::from_le_bytes(buf) as usize;
        Ok(if p == 0 { None } else { Some(p) })
    }

    fn read_f64(handle: HANDLE, addr: usize) -> Result<f64, LiveError> {
        let mut buf = [0u8; 8];
        read_into(handle, addr, &mut buf)?;
        Ok(f64::from_le_bytes(buf))
    }

    fn read_into(handle: HANDLE, addr: usize, buf: &mut [u8]) -> Result<(), LiveError> {
        let mut read = 0usize;
        unsafe {
            ReadProcessMemory(
                handle,
                addr as *const _,
                buf.as_mut_ptr() as *mut _,
                buf.len(),
                Some(&mut read),
            )
            .map_err(|e| LiveError::Other(format!("RPM @ {addr:#x}: {e}")))?;
        }
        if read != buf.len() {
            return Err(LiveError::Other(format!(
                "short read @ {addr:#x}: {read}/{}",
                buf.len()
            )));
        }
        Ok(())
    }

    fn find_aob(hay: &[u8], needle: &[Option<u8>]) -> Option<usize> {
        if needle.is_empty() || hay.len() < needle.len() {
            return None;
        }
        let first = match needle[0] {
            Some(b) => b,
            None => {
                'outer: for i in 0..=hay.len() - needle.len() {
                    for (j, b) in needle.iter().enumerate() {
                        if let Some(want) = b {
                            if hay[i + j] != *want {
                                continue 'outer;
                            }
                        }
                    }
                    return Some(i);
                }
                return None;
            }
        };
        let mut i = 0;
        while i + needle.len() <= hay.len() {
            if hay[i] != first {
                i += 1;
                continue;
            }
            let mut ok = true;
            for (j, b) in needle.iter().enumerate() {
                if let Some(want) = b {
                    if hay[i + j] != *want {
                        ok = false;
                        break;
                    }
                }
            }
            if ok {
                return Some(i);
            }
            i += 1;
        }
        None
    }

    fn wchar_to_string(buf: &[u16]) -> String {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..len])
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_ct_aob_and_offsets() {
        let cfg = parse_ct(CT_XML).expect("parse CT");
        assert_eq!(cfg.aob.len(), 16);
        assert_eq!(cfg.aob[0], Some(0x48));
        assert_eq!(cfg.aob[3], None);
        assert_eq!(cfg.rel_loc, 0x128);
        // CE: 1B8,38,0,30,338,198 after reverse of [198,338,30,0,38,1B8]
        assert_eq!(cfg.chain, vec![0x1B8, 0x38, 0x0, 0x30, 0x338, 0x198]);
    }

    #[test]
    #[cfg(windows)]
    fn live_scan_against_running_game() {
        match read_live_position() {
            Ok(p) => {
                eprintln!("live ok x={} y={} z={}", p.x, p.y, p.z);
                assert!(p.x.is_finite() && p.y.is_finite());
            }
            Err(LiveError::ProcessNotFound) => {
                eprintln!("skip: game not running");
            }
            Err(e) => panic!("live scan failed: {e}"),
        }
    }
}
