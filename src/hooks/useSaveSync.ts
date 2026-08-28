import { useCallback, useEffect, useState } from "react";
import { getStore } from "../lib/store";

const STORE_FILE = "save-sync.json";
const KEY_STEAM = "saveSync:steamId";
const KEY_WORLD = "saveSync:worldId";

export type SteamAccountInfo = {
  steamId: string;
  path: string;
};

export type XboxSaveProbe = {
  path: string;
  present: boolean;
  hasContent: boolean;
};

export type WorldSaveInfo = {
  steamId: string;
  worldId: string;
  path: string;
  worldName: string | null;
  hostPlayerName: string | null;
  hostPlayerLevel: number | null;
  inGameDay: number | null;
  hasLevelSav: boolean;
  hasPlayers: boolean;
  lastWriteMs: number | null;
};

export type SaveSyncResult = {
  steamId: string;
  worldId: string;
  worldName: string | null;
  playerFile: string;
  fastTravelGuids: string[];
  relicInstanceGuids: string[];
  noteIds: string[];
  towerBossFlags: string[];
  /** NormalBossDefeatFlag keys = alpha spawner ids */
  alphaDefeatFlags: string[];
  relicPossessNum: number | null;
};

export type FastTravelGuidEntry = {
  ftId: string;
  name?: string;
  x?: number;
  y?: number;
  z?: number;
};

async function invokeSafe<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function useSaveSync() {
  const [accounts, setAccounts] = useState<SteamAccountInfo[]>([]);
  const [xbox, setXbox] = useState<XboxSaveProbe | null>(null);
  const [worlds, setWorlds] = useState<WorldSaveInfo[]>([]);
  const [steamId, setSteamId] = useState<string>("");
  const [worldId, setWorldId] = useState<string>("");
  const [ready, setReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<SaveSyncResult | null>(null);

  const persistSelection = useCallback(async (nextSteam: string, nextWorld: string) => {
    try {
      const store = await getStore(STORE_FILE);
      await store.set(KEY_STEAM, nextSteam);
      await store.set(KEY_WORLD, nextWorld);
      await store.save();
    } catch {
      localStorage.setItem(KEY_STEAM, nextSteam);
      localStorage.setItem(KEY_WORLD, nextWorld);
    }
  }, []);

  const refreshAccounts = useCallback(async () => {
    if (!isTauri()) {
      setError("Save sync needs the desktop app (Tauri).");
      setReady(true);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [list, xboxProbe] = await Promise.all([
        invokeSafe<SteamAccountInfo[]>("list_steam_save_accounts"),
        invokeSafe<XboxSaveProbe>("probe_xbox_saves").catch(() => null),
      ]);
      setAccounts(list);
      setXbox(xboxProbe);
      let savedSteam = "";
      let savedWorld = "";
      try {
        const store = await getStore(STORE_FILE);
        savedSteam = (await store.get<string>(KEY_STEAM)) ?? "";
        savedWorld = (await store.get<string>(KEY_WORLD)) ?? "";
      } catch {
        savedSteam = localStorage.getItem(KEY_STEAM) ?? "";
        savedWorld = localStorage.getItem(KEY_WORLD) ?? "";
      }
      const pick =
        list.find((a) => a.steamId === savedSteam)?.steamId ?? list[0]?.steamId ?? "";
      setSteamId(pick);
      setWorldId(savedWorld);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setAccounts([]);
      setXbox(null);
    } finally {
      setLoading(false);
      setReady(true);
    }
  }, []);

  const refreshWorlds = useCallback(
    async (id: string) => {
      if (!id || !isTauri()) {
        setWorlds([]);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const list = await invokeSafe<WorldSaveInfo[]>("list_world_saves", {
          steamId: id,
        });
        setWorlds(list);
        setWorldId((prev) => {
          if (prev && list.some((w) => w.worldId === prev)) return prev;
          const preferred =
            list.find((w) => w.hasLevelSav && w.hasPlayers) ?? list[0];
          return preferred?.worldId ?? "";
        });
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setWorlds([]);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void refreshAccounts();
  }, [refreshAccounts]);

  useEffect(() => {
    if (!steamId) return;
    void refreshWorlds(steamId);
  }, [steamId, refreshWorlds]);

  useEffect(() => {
    if (!ready) return;
    void persistSelection(steamId, worldId);
  }, [steamId, worldId, ready, persistSelection]);

  const selectSteam = useCallback((id: string) => {
    setSteamId(id);
    setWorldId("");
    setLastResult(null);
  }, []);

  const selectWorld = useCallback((id: string) => {
    setWorldId(id);
    setLastResult(null);
  }, []);

  const getWorldSaveStamp = useCallback(async (): Promise<number | null> => {
    if (!steamId || !worldId || !isTauri()) return null;

  try {
    return await invokeSafe<number | null>("world_save_stamp", {
      steamId,
      worldId,
    });
  } catch {
    return null;
  }
}, [steamId, worldId]);

  const runSync = useCallback(async (): Promise<SaveSyncResult | null> => {
    if (!steamId || !worldId) {
      setError("Pick a Steam account and world first.");
      return null;
    }
    if (!isTauri()) {
      setError("Save sync needs the desktop app (Tauri).");
      return null;
    }
    setSyncing(true);
    setError(null);
    try {
      const result = await invokeSafe<SaveSyncResult>("sync_world_save", {
        steamId,
        worldId,
      });
      setLastResult(result);
      return result;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return null;
    } finally {
      setSyncing(false);
    }
  }, [steamId, worldId]);

  const selectedWorld = worlds.find((w) => w.worldId === worldId) ?? null;

  return {
    accounts,
    xbox,
    worlds,
    steamId,
    worldId,
    selectedWorld,
    ready,
    loading,
    syncing,
    error,
    lastResult,
    selectSteam,
    selectWorld,
    refreshAccounts,
    runSync,
    getWorldSaveStamp,
  };
}

/** Map save unlock GUIDs to Atlas POI ids via ftId catalog. */
export function mapFastTravelGuidsToPoiIds(
  guids: string[],
  catalog: Record<string, FastTravelGuidEntry>,
  pois: { id: string; layerId: string; ftId?: string; name?: string }[],
): { poiIds: string[]; matched: number; unmatchedGuids: string[] } {
  const byFtId = new Map<string, string[]>();
  const byName = new Map<string, string[]>();
  for (const p of pois) {
    if (p.layerId !== "fast_travel") continue;
    if (p.ftId) {
      const list = byFtId.get(p.ftId) ?? [];
      list.push(p.id);
      byFtId.set(p.ftId, list);
    }
    if (p.name) {
      const list = byName.get(p.name) ?? [];
      list.push(p.id);
      byName.set(p.name, list);
    }
  }

  const poiIds = new Set<string>();
  const unmatchedGuids: string[] = [];
  let matched = 0;
  for (const guid of guids) {
    const entry = catalog[guid];
    if (!entry) {
      unmatchedGuids.push(guid);
      continue;
    }
    const hits =
      byFtId.get(entry.ftId) ??
      (entry.name ? byName.get(entry.name) : undefined) ??
      [];
    if (hits.length === 0) {
      unmatchedGuids.push(guid);
      continue;
    }
    matched += 1;
    for (const id of hits) poiIds.add(id);
  }
  return { poiIds: [...poiIds], matched, unmatchedGuids };
}

/** Map instance GUIDs via POI.instanceGuid and/or external catalog. */
export function mapInstanceGuidsToPoiIds(
  guids: string[],
  pois: { id: string; layerId: string; instanceGuid?: string }[],
  layerId: string,
  catalog?: Record<string, { poiId?: string }>,
): string[] {
  const byGuid = new Map<string, string>();
  for (const p of pois) {
    if (p.layerId !== layerId || !p.instanceGuid) continue;
    byGuid.set(p.instanceGuid.toUpperCase(), p.id);
  }
  if (catalog) {
    for (const [guid, entry] of Object.entries(catalog)) {
      if (entry?.poiId) byGuid.set(guid.toUpperCase(), entry.poiId);
    }
  }
  const out: string[] = [];
  for (const g of guids) {
    const id = byGuid.get(g.toUpperCase());
    if (id) out.push(id);
  }
  return out;
}

/**
 * Keep collectible POIs that look explored via unlocked Fast Travel:
 * - within `nearDist` of any unlocked FT, or
 * - inside the axis-aligned bbox of unlocked FTs expanded by `pad`.
 * Blocks distant false positives while allowing corridor collectibles.
 */
export const COLLECTIBLE_BOUNDS_PAD = 150_000;
export const COLLECTIBLE_NEAR_FT_MAX_DIST = 150_000;

export function filterPoiIdsNearAnchors(
  poiIds: string[],
  pois: { id: string; x: number; y: number }[],
  anchors: { x: number; y: number }[],
  pad: number = COLLECTIBLE_BOUNDS_PAD,
  nearDist: number = COLLECTIBLE_NEAR_FT_MAX_DIST,
): { kept: string[]; skipped: string[] } {
  if (poiIds.length === 0) return { kept: [], skipped: [] };
  if (anchors.length === 0) return { kept: [], skipped: [...poiIds] };

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const a of anchors) {
    if (a.x < minX) minX = a.x;
    if (a.x > maxX) maxX = a.x;
    if (a.y < minY) minY = a.y;
    if (a.y > maxY) maxY = a.y;
  }
  minX -= pad;
  maxX += pad;
  minY -= pad;
  maxY += pad;
  const nearDistSq = nearDist * nearDist;

  const byId = new Map(pois.map((p) => [p.id, p]));
  const kept: string[] = [];
  const skipped: string[] = [];

  for (const id of poiIds) {
    const p = byId.get(id);
    if (!p) {
      skipped.push(id);
      continue;
    }
    let ok = p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY;
    if (!ok) {
      for (const a of anchors) {
        const dx = p.x - a.x;
        const dy = p.y - a.y;
        if (dx * dx + dy * dy <= nearDistSq) {
          ok = true;
          break;
        }
      }
    }
    if (ok) kept.push(id);
    else skipped.push(id);
  }
  return { kept, skipped };
}

const TOWER_BOSS_TO_TYPE: Record<string, string> = {
  // Save flag BOSS_BATTLE_NAME_* → POI bossType (must match import names.mjs)
  BOSS_BATTLE_NAME_GrassBoss: "EPalBossType::GrassBoss",
  BOSS_BATTLE_NAME_ForestBoss: "EPalBossType::ForestBoss",
  BOSS_BATTLE_NAME_DesertBoss: "EPalBossType::DesertBoss",
  BOSS_BATTLE_NAME_DessertBoss: "EPalBossType::DesertBoss",
  BOSS_BATTLE_NAME_SnowBoss: "EPalBossType::SnowBoss",
  BOSS_BATTLE_NAME_IceBoss: "EPalBossType::SnowBoss",
  // Eternal Pyre (Axel): game uses ElectricBoss; older saves may still say VolcanoBoss
  BOSS_BATTLE_NAME_ElectricBoss: "EPalBossType::ElectricBoss",
  BOSS_BATTLE_NAME_VoltBoss: "EPalBossType::ElectricBoss",
  BOSS_BATTLE_NAME_VolcanoBoss: "EPalBossType::ElectricBoss",
  BOSS_BATTLE_NAME_SakurajimaBoss: "EPalBossType::SakurajimaBoss",
  BOSS_BATTLE_NAME_SorajimaBoss: "EPalBossType::SorajimaBoss",
  BOSS_BATTLE_NAME_VikingBoss: "EPalBossType::VikingBoss",
  BOSS_BATTLE_NAME_KingWhale: "EPalBossType::KingWhale",
  BOSS_BATTLE_NAME_WorldTreeMiddleBoss1: "EPalBossType::WorldTreeMiddleBoss1",
  BOSS_BATTLE_NAME_WorldTreeMiddleBoss2: "EPalBossType::WorldTreeMiddleBoss2",
  BOSS_BATTLE_NAME_WorldTreeMiddleBoss3: "EPalBossType::WorldTreeMiddleBoss3",
  BOSS_BATTLE_NAME_WorldTreeLastBoss: "EPalBossType::WorldTreeLastBoss",
};

export function mapTowerBossFlagsToPoiIds(
  flags: string[],
  pois: { id: string; layerId: string; bossType?: string }[],
): string[] {
  const wanted = new Set(
    flags.map((f) => TOWER_BOSS_TO_TYPE[f]).filter(Boolean) as string[],
  );
  if (wanted.size === 0) return [];
  // Exact bossType only (never guess ForestBoss from GrassBoss).
  return pois
    .filter(
      (p) =>
        p.layerId === "syndicate_tower" &&
        typeof p.bossType === "string" &&
        wanted.has(p.bossType),
    )
    .map((p) => p.id);
}

/** NormalBossDefeatFlag keys are spawner ids (alpha notes before " | "). */
export function mapAlphaDefeatFlagsToPoiIds(
  flags: string[],
  pois: { id: string; layerId: string; notes?: string }[],
): string[] {
  if (flags.length === 0) return [];
  const wanted = new Set(flags.map((f) => f.trim()).filter(Boolean));
  const out: string[] = [];
  for (const p of pois) {
    if (p.layerId !== "alpha_pals" || !p.notes) continue;
    const spawner = p.notes.split(" | ")[0]?.trim();
    if (spawner && wanted.has(spawner)) out.push(p.id);
  }
  return out;
}
