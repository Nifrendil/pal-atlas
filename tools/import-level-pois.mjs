/**
 * Extract map pins from exported level JSON (no usmap needed).
 *
 * Source default:
 *   C:\Users\jonas\Desktop\Assets\Maps\MainWorld_5\PL_MainWorld5.json
 *
 * Usage:
 *   node tools/import-level-pois.mjs
 *   LEVEL_JSON=path/to/level.json node tools/import-level-pois.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveFastTravelName, towerDisplayName, normalizeBossType } from "./lib/names.mjs";
import { writeLayerCounts } from "./lib/write-layer-counts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const levelJson =
  process.env.LEVEL_JSON ||
  "C:\\Users\\jonas\\Desktop\\Assets\\Maps\\MainWorld_5\\PL_MainWorld5.json";

const outPois = path.join(root, "public", "data", "pois.json");
const outMeta = path.join(root, "public", "data", "level-import-summary.json");

const AREAS = {
  worldtree: {
    minX: 347351.5,
    maxX: 689148.5,
    minY: -818197.0,
    maxY: -476400.0,
  },
  palpagos: {
    minX: -1099400.0,
    maxX: 349400.0,
    minY: -724400.0,
    maxY: 724400.0,
  },
};

function inArea(x, y, area) {
  return x >= area.minX && x <= area.maxX && y >= area.minY && y <= area.maxY;
}

function mapIdFor(x, y) {
  if (inArea(x, y, AREAS.worldtree)) return "worldtree";
  if (inArea(x, y, AREAS.palpagos)) return "palpagos";
  return "palpagos";
}

const LAYERS = [
  {
    id: "fast_travel",
    re: /FastTravel|RespawnPoint|DimensionWarpPoint/i,
  },
  {
    id: "syndicate_tower",
    re: /PalBossTower/i,
  },
  {
    id: "dungeon",
    re: /DungeonPortalMarker|DungeonEntrance|DungeonGate/i,
  },
  {
    id: "bounty_targets",
    re: /Bounty|Wanted/i,
  },
];

function actorFromOuter(outerName) {
  const m = /PersistentLevel\.([^.'"]+)/.exec(outerName || "");
  return m ? m[1] : null;
}

function actorKey(obj) {
  const fromOuter = actorFromOuter(obj.Outer?.ObjectName);
  if (fromOuter) return fromOuter;
  if (obj.Name && /UAID|_C$/.test(obj.Name)) return obj.Name;
  return null;
}

function pickLoc(entries) {
  const rootEntry = entries.find((e) => e.name === "Root" || /Root$/i.test(e.name));
  if (rootEntry && Math.abs(rootEntry.x) + Math.abs(rootEntry.y) > 5000) return rootEntry;
  return entries.reduce((a, b) =>
    Math.abs(a.x) + Math.abs(a.y) > Math.abs(b.x) + Math.abs(b.y) ? a : b,
  );
}

function layerFor(actor) {
  for (const layer of LAYERS) {
    if (layer.re.test(actor)) return layer.id;
  }
  return null;
}

function biomeDungeonName(actor) {
  const m = /DungeonPortalMarker_([A-Za-z0-9]+)/i.exec(actor);
  if (m) return `Dungeon (${m[1]})`;
  return null;
}

console.log("Reading", levelJson);
const data = JSON.parse(fs.readFileSync(levelJson, "utf8"));
console.log("Objects", data.length);

/** @type {Map<string, { locs: {name:string,x:number,y:number,z:number}[], props: Record<string, unknown> }>} */
const byActor = new Map();

for (const obj of data) {
  const actor = actorKey(obj);
  if (!actor) continue;
  if (!byActor.has(actor)) byActor.set(actor, { locs: [], props: {} });
  const entry = byActor.get(actor);
  if (obj.Properties) Object.assign(entry.props, obj.Properties);
  if (obj.Properties?.RelativeLocation) {
    const { X: x = 0, Y: y = 0, Z: z = 0 } = obj.Properties.RelativeLocation;
    entry.locs.push({ name: obj.Name || "", x, y, z });
  }
}

const pois = [];
const counts = {};
let ftResolved = 0;

for (const [actor, entry] of byActor) {
  const layerId = layerFor(actor);
  if (!layerId) continue;
  if (!entry.locs.length) continue;
  const loc = pickLoc(entry.locs);
  if (Math.abs(loc.x) < 5000 && Math.abs(loc.y) < 5000) continue;

  const finalMap = mapIdFor(loc.x, loc.y);
  counts[layerId] = (counts[layerId] || 0) + 1;

  let name;
  /** @type {Record<string, unknown>} */
  const extra = {};

  if (layerId === "fast_travel") {
    const ftId = entry.props.FastTravelPointID;
    if (typeof ftId === "string" && ftId) {
      extra.ftId = ftId;
      name = resolveFastTravelName(ftId, loc.x, loc.y);
      if (
        !String(name).startsWith("Great Eagle Statue (#)") &&
        name !== "Fast Travel"
      ) {
        ftResolved++;
      }
    } else if (/DimensionWarp/i.test(actor)) {
      name = "Dimension Warp";
    } else if (/RespawnPoint|StaticRespawn/i.test(actor)) {
      name = "Respawn Point";
    } else {
      name = "Fast Travel";
    }
  } else if (layerId === "syndicate_tower") {
    const bossType = entry.props.BossType;
    if (typeof bossType === "string") {
      const normalized = normalizeBossType(bossType);
      if (normalized) {
        extra.bossType = normalized;
        name = towerDisplayName(normalized);
      } else {
        name = towerDisplayName(bossType);
      }
    }
    // KingWhale tower actors may omit BossType in the export.
    if (!extra.bossType && /KingWhale/i.test(actor)) {
      extra.bossType = "EPalBossType::KingWhale";
      name = towerDisplayName(extra.bossType);
    } else {
      name = "Syndicate Tower";
    }
  } else if (layerId === "dungeon") {
    name = biomeDungeonName(actor) || "Dungeon";
  } else {
    name = actor
      .replace(/_C_UAID_.+$/, "")
      .replace(/^BP_/, "")
      .replace(/_/g, " ");
  }

  pois.push({
    id: actor,
    name,
    layerId,
    mapId: finalMap,
    x: loc.x,
    y: loc.y,
    z: loc.z,
    ...extra,
  });
}

/** If both sealed + dungeon exist at same spot, keep sealed only (sealed from spawners). */
const SEALED_DUNGEON_MERGE_DIST = 1500;
let existing = [];
if (fs.existsSync(outPois)) {
  existing = JSON.parse(fs.readFileSync(outPois, "utf8"));
}
const sealed = existing.filter((p) => p.layerId === "sealed_realm");
const dungeonDrop = new Set();
for (const s of sealed) {
  let best = null;
  for (const d of pois) {
    if (d.layerId !== "dungeon" || d.mapId !== s.mapId) continue;
    const dist = Math.hypot(s.x - d.x, s.y - d.y);
    if (dist <= SEALED_DUNGEON_MERGE_DIST && (!best || dist < best.dist)) {
      best = { id: d.id, dist };
    }
  }
  if (best) dungeonDrop.add(best.id);
}
let levelPois = pois.filter((p) => !(p.layerId === "dungeon" && dungeonDrop.has(p.id)));
if (dungeonDrop.size) {
  console.log("dedupe: dropped", dungeonDrop.size, "dungeons under sealed realms");
  counts.dungeon = (counts.dungeon || 0) - dungeonDrop.size;
}

const LEVEL_LAYERS = new Set([
  "fast_travel",
  "syndicate_tower",
  "dungeon",
  "bounty_targets",
]);
const kept = existing.filter((p) => !LEVEL_LAYERS.has(p.layerId));
const merged = [...kept, ...levelPois];
merged.sort((a, b) => a.layerId.localeCompare(b.layerId) || a.name.localeCompare(b.name));

const mergedCounts = {};
for (const p of merged) mergedCounts[p.layerId] = (mergedCounts[p.layerId] || 0) + 1;

fs.mkdirSync(path.dirname(outPois), { recursive: true });
fs.writeFileSync(outPois, JSON.stringify(merged, null, 2) + "\n");
fs.writeFileSync(
  outMeta,
  JSON.stringify(
    {
      source: levelJson,
      importedAt: new Date().toISOString(),
      totalPois: merged.length,
      counts: mergedCounts,
      levelLayers: counts,
      fastTravelNamed: ftResolved,
      palpagos: merged.filter((p) => p.mapId === "palpagos").length,
      worldtree: merged.filter((p) => p.mapId === "worldtree").length,
      note: "FT names matched via game readout coords + community list; towers via BossType.",
    },
    null,
    2,
  ),
);

console.log("Wrote", outPois);
console.log("level counts", counts);
console.log("fast travel named", ftResolved, "/", counts.fast_travel || 0);
console.log("merged counts", mergedCounts);
console.log("[ok] layer-counts", writeLayerCounts(path.join(root, "public", "data")));
