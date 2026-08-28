use super::*;

use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};

const SHIPPING_EXE: &str = "Palworld-Win64-Shipping.exe";
const MODULE_SCAN_LIMIT: usize = 512 * 1024 * 1024;
const SCAN_CHUNK_SIZE: usize = 2 * 1024 * 1024;

#[derive(Debug)]
struct MapRegion {
    start: usize,
    end: usize,
    offset: usize,
    readable: bool,
    executable: bool,
    path: Option<String>,
}

pub fn read_live_linux() -> Result<PlayerPosition, LiveError> {
    let cfg = ct_config()?;
    let pid = find_pid()?;
    let mut mem = open_process_mem(pid)?;

    let gworld_addr = resolve_gworld(&mut mem, pid, &cfg.aob)?;

    let mut addr = read_ptr(&mut mem, gworld_addr)?.ok_or(LiveError::ChainBroken("GWorld"))?;

    // Same CE pointer chain as the Windows implementation.
    for (i, &off) in cfg.chain.iter().enumerate() {
        let next = read_ptr(&mut mem, addr + off)?.ok_or_else(|| {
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

    let x = read_f64(&mut mem, addr + cfg.rel_loc)?;
    let y = read_f64(&mut mem, addr + cfg.rel_loc + 8)?;
    let z = read_f64(&mut mem, addr + cfg.rel_loc + 16)?;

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
        source_file: format!("/proc/{pid}/mem / pGWorld / RelativeLocation"),
        player_id: Some("local".into()),
        map_hint: map_hint(x, y).into(),
        source: "memory".into(),
        updated_ms,
    })
}

fn find_pid() -> Result<u32, LiveError> {
    let entries =
        fs::read_dir("/proc").map_err(|e| LiveError::Other(format!("Cannot read /proc: {e}")))?;

    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };

        let Ok(pid) = name.parse::<u32>() else {
            continue;
        };

        let cmdline_path = format!("/proc/{pid}/cmdline");
        let Ok(cmdline) = fs::read(&cmdline_path) else {
            continue;
        };

        let text = String::from_utf8_lossy(&cmdline);

        if text
            .to_ascii_lowercase()
            .contains(&SHIPPING_EXE.to_ascii_lowercase())
        {
            return Ok(pid);
        }
    }

    Err(LiveError::ProcessNotFound)
}

fn open_process_mem(pid: u32) -> Result<File, LiveError> {
    File::open(format!("/proc/{pid}/mem")).map_err(|e| {
        LiveError::OpenProcess(format!(
            "/proc/{pid}/mem: {e}. \
             Ensure Pal Atlas runs as the same user as Palworld and Linux ptrace permissions allow process memory access"
        ))
    })
}

fn parse_maps(pid: u32) -> Result<Vec<MapRegion>, LiveError> {
    let maps = fs::read_to_string(format!("/proc/{pid}/maps"))
        .map_err(|e| LiveError::Other(format!("Cannot read /proc/{pid}/maps: {e}")))?;

    let mut out = Vec::new();

    for line in maps.lines() {
        let mut parts = line.split_whitespace();

        let Some(range) = parts.next() else {
            continue;
        };
        let Some(perms) = parts.next() else {
            continue;
        };
        let Some(offset_hex) = parts.next() else {
            continue;
        };

        // dev + inode
        let _ = parts.next();
        let _ = parts.next();

        let path = {
            let rest: Vec<&str> = parts.collect();
            if rest.is_empty() {
                None
            } else {
                Some(rest.join(" "))
            }
        };

        let Some((start_hex, end_hex)) = range.split_once('-') else {
            continue;
        };

        let Ok(start) = usize::from_str_radix(start_hex, 16) else {
            continue;
        };
        let Ok(end) = usize::from_str_radix(end_hex, 16) else {
            continue;
        };
        let Ok(offset) = usize::from_str_radix(offset_hex, 16) else {
            continue;
        };

        out.push(MapRegion {
            start,
            end,
            offset,
            readable: perms.as_bytes().first() == Some(&b'r'),
            executable: perms.as_bytes().get(2) == Some(&b'x'),
            path,
        });
    }

    Ok(out)
}

fn executable_module_regions(pid: u32) -> Result<Vec<(usize, usize)>, LiveError> {
    let maps = parse_maps(pid)?;

    // Wine/Proton usually exposes at least one PE mapping containing the
    // Windows executable path. Use that mapping to determine the PE base.
    let base = maps
        .iter()
        .filter(|m| {
            m.path
                .as_deref()
                .map(|p| {
                    p.to_ascii_lowercase()
                        .contains(&SHIPPING_EXE.to_ascii_lowercase())
                })
                .unwrap_or(false)
        })
        .map(|m| m.start.saturating_sub(m.offset))
        .min()
        .ok_or_else(|| {
            LiveError::Other(format!(
                "{SHIPPING_EXE} module mapping not found in /proc/{pid}/maps"
            ))
        })?;

    let max_addr = base.saturating_add(MODULE_SCAN_LIMIT);

    let mut regions: Vec<(usize, usize)> = maps
        .iter()
        .filter(|m| {
            m.readable && m.executable && m.start >= base && m.start < max_addr && m.end > m.start
        })
        .map(|m| (m.start, m.end))
        .collect();

    regions.sort_unstable_by_key(|(start, _)| *start);

    if regions.is_empty() {
        return Err(LiveError::Other(format!(
            "No readable executable Palworld regions found for PID {pid}"
        )));
    }

    Ok(regions)
}

fn resolve_gworld(mem: &mut File, pid: u32, aob: &[Option<u8>]) -> Result<usize, LiveError> {
    {
        let cache = CACHE.lock().map_err(|e| LiveError::Other(e.to_string()))?;

        if let Some(cached) = cache.as_ref() {
            if cached.pid == pid {
                return Ok(cached.gworld_addr);
            }
        }
    }

    let regions = executable_module_regions(pid)?;

    let abs_hit = scan_aob(mem, &regions, aob)?.ok_or(LiveError::AobNotFound)?;

    // AOB instruction is:
    //   48 8B 1D xx xx xx xx
    //
    // pGWorld = instruction_end + signed RIP-relative displacement.
    let mut disp_buf = [0u8; 4];
    read_into(mem, abs_hit + 3, &mut disp_buf)?;

    let disp = i32::from_le_bytes(disp_buf);

    let instruction_end = abs_hit + 7;

    let gworld_addr = if disp >= 0 {
        instruction_end.saturating_add(disp as usize)
    } else {
        instruction_end.saturating_sub((-disp) as usize)
    };

    let mut cache = CACHE.lock().map_err(|e| LiveError::Other(e.to_string()))?;

    *cache = Some(LiveCache { pid, gworld_addr });

    Ok(gworld_addr)
}

fn scan_aob(
    mem: &mut File,
    regions: &[(usize, usize)],
    needle: &[Option<u8>],
) -> Result<Option<usize>, LiveError> {
    if needle.is_empty() {
        return Ok(None);
    }

    let overlap = needle.len().saturating_sub(1);

    for &(start, end) in regions {
        let mut pos = start;
        let mut tail: Vec<u8> = Vec::new();

        while pos < end {
            let take = (end - pos).min(SCAN_CHUNK_SIZE);

            let mut buf = vec![0u8; take];
            read_into(mem, pos, &mut buf)?;

            let mut hay = Vec::with_capacity(tail.len() + buf.len());
            hay.extend_from_slice(&tail);
            hay.extend_from_slice(&buf);

            if let Some(rel) = find_aob(&hay, needle) {
                let absolute = pos.saturating_sub(tail.len()).saturating_add(rel);

                return Ok(Some(absolute));
            }

            if overlap > 0 {
                let keep = hay.len().min(overlap);
                tail = hay[hay.len() - keep..].to_vec();
            } else {
                tail.clear();
            }

            pos += take;
        }
    }

    Ok(None)
}

fn read_ptr(mem: &mut File, addr: usize) -> Result<Option<usize>, LiveError> {
    let mut buf = [0u8; 8];
    read_into(mem, addr, &mut buf)?;

    let ptr = u64::from_le_bytes(buf) as usize;

    Ok(if ptr == 0 { None } else { Some(ptr) })
}

fn read_f64(mem: &mut File, addr: usize) -> Result<f64, LiveError> {
    let mut buf = [0u8; 8];
    read_into(mem, addr, &mut buf)?;

    Ok(f64::from_le_bytes(buf))
}

fn read_into(mem: &mut File, addr: usize, buf: &mut [u8]) -> Result<(), LiveError> {
    mem.seek(SeekFrom::Start(addr as u64))
        .map_err(|e| LiveError::Other(format!("seek @ {addr:#x}: {e}")))?;

    mem.read_exact(buf)
        .map_err(|e| LiveError::Other(format!("read @ {addr:#x}: {e}")))?;

    Ok(())
}
