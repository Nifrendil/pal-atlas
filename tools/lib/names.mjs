/**
 * Shared display-name helpers for POI imports.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");

const TRANSL_X = 123930;
const TRANSL_Y = 157935;
const SCALE = 459;
const FT_MATCH_MAX_DIST = 25;

/** @type {Map<string, string> | null} */
let palNameMap = null;
/** @type {{ name: string, x: number, y: number }[] | null} */
let ftCoords = null;

const TOWER_NAMES = {
  ForestBoss: "Lily & Lyleen Tower",
  GrassBoss: "Zoe & Grizzbolt Tower",
  ElectricBoss: "Axel & Orserk Tower",
  VolcanoBoss: "Axel & Orserk Tower",
  DesertBoss: "Marcus & Faleris Tower",
  DessertBoss: "Marcus & Faleris Tower",
  SnowBoss: "Victor & Shadowbeak Tower",
  IceBoss: "Victor & Shadowbeak Tower",
  SakurajimaBoss: "Saya & Selyne Tower",
  SorajimaBoss: "Azure Covenant Tower",
  VikingBoss: "Bjorn & Bastagor Tower",
  KingWhale: "Xenolord Tower",
  WorldTreeMiddleBoss1: "Rotmist Root Tower",
  WorldTreeMiddleBoss2: "Shinespore Root Tower",
  WorldTreeMiddleBoss3: "Forbidden Laboratory Tower",
  WorldTreeLastBoss: "Within the Seal Tower",
};

/** Level exports sometimes store BossType as a raw enum ordinal. */
export const EPAL_BOSS_TYPE_BY_ORDINAL = {
  7: "VikingBoss",
  8: "SorajimaBoss",
  10: "WorldTreeMiddleBoss1",
  11: "WorldTreeMiddleBoss2",
  12: "WorldTreeMiddleBoss3",
  13: "WorldTreeLastBoss",
};

export function normalizeBossType(bossType) {
  const raw = String(bossType || "");
  const key = raw.replace(/^EPalBossType::/, "").replace(/^EPalBossType_/, "");
  if (EPAL_BOSS_TYPE_BY_ORDINAL[key] != null) {
    return `EPalBossType::${EPAL_BOSS_TYPE_BY_ORDINAL[key]}`;
  }
  if (/^\d+$/.test(key) && EPAL_BOSS_TYPE_BY_ORDINAL[Number(key)]) {
    return `EPalBossType::${EPAL_BOSS_TYPE_BY_ORDINAL[Number(key)]}`;
  }
  if (!key || key === "MAX" || key === "EPalBossType_MAX") return null;
  return raw.startsWith("EPalBossType::") ? raw : `EPalBossType::${key}`;
}

const LAYER_LABELS = {
  chest: "Chest",
  ore: "Ore",
  coal: "Coal",
  sulfur: "Sulfur",
  pure_quartz: "Pure Quartz",
  paldium: "Paldium",
  soralite: "Soralite",
  red_berries: "Red Berries",
  mushrooms: "Mushrooms",
  crude_oil: "Crude Oil",
  note: "Note",
  npc: "NPC",
  merchant: "Merchant",
  pal_merchant: "Pal Merchant",
  pal_effigy: "Pal Effigy",
};

function loadPalNames() {
  if (palNameMap) return palNameMap;
  palNameMap = new Map();
  const jsonPath = path.join(root, "public", "data", "localization", "pal-names.json");
  const txtPath = path.join(root, "incoming", "localization", "pal-code-names.txt");
  if (fs.existsSync(jsonPath)) {
    const obj = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
    for (const [k, v] of Object.entries(obj)) palNameMap.set(k, v);
    return palNameMap;
  }
  if (fs.existsSync(txtPath)) {
    const text = fs.readFileSync(txtPath, "utf8");
    const re =
      /Pal Name:\s*(.+?)\s*[\r\n]+Code Name:\s*(\S+)/gi;
    let m;
    while ((m = re.exec(text))) {
      const name = m[1].trim();
      const code = m[2].trim();
      if (!name || name.toLowerCase() === "en_text") continue;
      palNameMap.set(code, name);
    }
  }
  return palNameMap;
}

function loadFtCoords() {
  if (ftCoords) return ftCoords;
  const p = path.join(root, "incoming", "localization", "fast-travel-coords.json");
  ftCoords = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : [];
  return ftCoords;
}

/** Fallback: CamelCase / underscore → spaced words. */
export function prettyInternalId(id) {
  return String(id || "")
    .replace(/^BOSS_/i, "")
    .replace(/^Boss_/i, "")
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolve internal pal / boss id to in-game display name.
 * @param {string} palId
 */
export function resolvePalName(palId) {
  const map = loadPalNames();
  /** Case-insensitive lookup (game ids sometimes differ in casing, e.g. WindChimes vs Windchimes). */
  const lower = new Map();
  for (const [k, v] of map) lower.set(k.toLowerCase(), v);

  let id = String(palId || "").trim();
  if (!id) return null;
  id = id.replace(/^BOSS_/i, "").replace(/^Boss_/i, "");

  const tryIds = [id];
  // AmaterasuWolf_Dark → AmaterasuWolf, then Dark as suffix hint
  const parts = id.split("_");
  while (parts.length > 1) {
    parts.pop();
    tryIds.push(parts.join("_"));
  }

  for (const key of tryIds) {
    const hit = map.get(key) ?? lower.get(key.toLowerCase());
    if (hit) {
      if (key !== id) {
        const suffix = id.slice(key.length).replace(/^_/, "").replace(/_/g, " ");
        // Known subspecies often already have full names (e.g. Incineram Noct).
        // If we only matched the base, append a short qualifier when useful.
        if (suffix && !hit.toLowerCase().includes(suffix.toLowerCase())) {
          const known = {
            Dark: "Noct",
            Ice: "Cryst",
            Fire: "Ignis",
            Water: "Aqua",
            Electric: "Lux",
            Ground: "Terra",
            Grass: "Botan",
            Gold: "Gild",
            Thunder: "Lux",
            Neutral: "",
            Flower: "Floral",
          };
          if (Object.prototype.hasOwnProperty.call(known, suffix)) {
            const pretty = known[suffix];
            return pretty ? `${hit} ${pretty}` : hit;
          }
          return `${hit} ${suffix}`;
        }
      }
      return hit;
    }
  }
  return null;
}

export function alphaDisplayName(palId) {
  const n = resolvePalName(palId);
  return n ? `Alpha ${n}` : `Alpha ${prettyInternalId(palId)}`;
}

export function sealedDisplayName(palId) {
  const n = resolvePalName(palId);
  return n ? `Sealed Realm (${n})` : `Sealed Realm (${prettyInternalId(palId)})`;
}

export function towerDisplayName(bossType) {
  const key = String(bossType || "")
    .replace(/^EPalBossType::/, "")
    .replace(/^EPalBossType_/, "");
  const normalized = EPAL_BOSS_TYPE_BY_ORDINAL[key] || EPAL_BOSS_TYPE_BY_ORDINAL[Number(key)] || key;
  if (TOWER_NAMES[normalized]) return TOWER_NAMES[normalized];
  if (!normalized || normalized === "MAX" || /^\d+$/.test(normalized)) return "Syndicate Tower";
  return `${prettyInternalId(normalized)} Tower`;
}

export function worldToGameReadout(worldX, worldY) {
  return {
    x: (worldY - TRANSL_Y) / SCALE,
    y: (worldX + TRANSL_X) / SCALE,
  };
}

export function resolveFastTravelName(ftId, worldX, worldY) {
  const id = String(ftId || "");
  if (/^Boss_/i.test(id)) {
    const boss = id.replace(/^Boss_/i, "");
    const key = /Boss$/i.test(boss) ? boss : `${boss}Boss`;
    const tower = towerDisplayName(key);
    if (tower !== "Syndicate Tower") return `${tower} Entrance`;
    return `${prettyInternalId(boss)} Tower Entrance`;
  }

  const list = loadFtCoords();
  if (list.length && Number.isFinite(worldX) && Number.isFinite(worldY)) {
    const g = worldToGameReadout(worldX, worldY);
    let best = null;
    for (const row of list) {
      const d = Math.hypot(row.x - g.x, row.y - g.y);
      if (!best || d < best.d) best = { d, name: row.name };
    }
    if (best && best.d <= FT_MATCH_MAX_DIST) return best.name;
  }

  if (id.startsWith("FTPoint")) return `Great Eagle Statue (${id.replace("FTPoint", "#")})`;
  if (id.startsWith("WorldTree")) return `World Tree (${prettyInternalId(id.replace(/^WorldTree_?/i, "") || "Statue")})`;
  if (id.startsWith("SkyIsland")) return `Sky Island (${prettyInternalId(id.replace(/^SkyIsland_?/i, ""))})`;
  if (id.startsWith("WatchTower")) return `Watchtower (${id.replace(/^WatchTower_?/i, "")})`;
  if (id.startsWith("New_SmallIsland")) return `Small Island (${id.replace(/^New_SmallIsland/i, "")})`;
  return prettyInternalId(id) || "Fast Travel";
}

export function layerDisplayName(layerId) {
  return LAYER_LABELS[layerId] || null;
}

/** Write public/data/localization/pal-names.json from the downloaded txt. */
export function buildPalNamesJson() {
  const map = loadPalNames();
  const outDir = path.join(root, "public", "data", "localization");
  fs.mkdirSync(outDir, { recursive: true });
  const obj = Object.fromEntries([...map.entries()].sort((a, b) => a[0].localeCompare(b[0])));
  const dest = path.join(outDir, "pal-names.json");
  fs.writeFileSync(dest, JSON.stringify(obj, null, 2) + "\n");
  return { dest, count: map.size };
}
