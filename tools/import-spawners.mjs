/**
 * Import Palworld spawner DataTables → spawn zones + alpha/sealed pins.
 *
 * Sources (env override or FModel export path or incoming/):
 *   DT_PalSpawnerPlacement.json
 *   DT_PalWildSpawner.json
 *   DT_MapObjectSpawnerDataTable.json (optional)
 *
 * Outputs:
 *   public/data/spawn-zones.json
 *   public/data/pal-catalog.json
 *   public/data/pois.json  (merges alpha_pals + sealed_realm, keeps other layers)
 *   public/data/datatables/* rows + summary
 *   incoming/datatables/ copies
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  alphaDisplayName,
  sealedDisplayName,
  resolvePalName,
  prettyInternalId,
  buildPalNamesJson,
} from "./lib/names.mjs";
import { writeLayerCounts } from "./lib/write-layer-counts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const incoming = path.join(root, "incoming", "datatables");
const outData = path.join(root, "public", "data");
const outDt = path.join(outData, "datatables");

buildPalNamesJson();

const FMODEL_SPAWNER = path.join(
  "C:",
  "Users",
  "jonas",
  "Downloads",
  "d1e7e8da0e5ae397272261ff0e8464d862f81040",
  "Output",
  "Exports",
  "Pal",
  "Content",
  "Pal",
  "DataTable",
);

const TREE = {
  minX: 347351.5,
  maxX: 689148.5,
  minY: -818197.0,
  maxY: -476400.0,
};
const MAIN = {
  minX: -1099400.0,
  maxX: 349400.0,
  minY: -724400.0,
  maxY: 724400.0,
};

const CIRCLE_SEGMENTS = 10;
/** Skip dungeon placements for open-world pal zones. */
const FIELD_PLACEMENT = new Set([
  "EPalSpawnerPlacementType::Field",
  "EPalSpawnerPlacementType::FieldBoss",
  "EPalSpawnerPlacementType::ImprisonmentBoss",
]);

function resolveBest(...candidates) {
  const existing = candidates
    .filter((p) => p && fs.existsSync(p))
    .map((p) => ({ p, bytes: fs.statSync(p).size }))
    .filter((x) => x.bytes > 200)
    .sort((a, b) => b.bytes - a.bytes);
  return existing[0]?.p ?? null;
}

function loadRows(filePath) {
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = Array.isArray(raw) ? raw[0] : raw;
  return table?.Rows ?? {};
}

function enumTail(v) {
  if (typeof v !== "string") return "";
  const i = v.lastIndexOf("::");
  return i >= 0 ? v.slice(i + 2) : v;
}

function inArea(x, y, a) {
  return x >= a.minX && x <= a.maxX && y >= a.minY && y <= a.maxY;
}

function mapIdFor(x, y) {
  if (inArea(x, y, TREE)) return "worldtree";
  if (inArea(x, y, MAIN)) return "palpagos";
  return "palpagos";
}

/** SheepBall → Sheep Ball, Ronin_Dark → Ronin Dark, BOSS_X → Boss X */
function prettyPalId(id) {
  return resolvePalName(id) || prettyInternalId(id);
}

function slug(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

function layerIdForPal(internalId) {
  const base = String(internalId || "")
    .replace(/^BOSS_/i, "")
    .replace(/^Boss_/i, "");
  if (!base || base === "None") return null;
  return `pal_${slug(base)}`;
}

function circlePolygon(cx, cy, radius, segments = CIRCLE_SEGMENTS) {
  const ring = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    ring.push([cx + Math.cos(a) * radius, cy + Math.sin(a) * radius]);
  }
  ring.push(ring[0]);
  return ring;
}

function palsFromWildRows(rows) {
  /** @type {Map<string, {id:string, weight:number, lvMin:number, lvMax:number}>} */
  const byPal = new Map();
  for (const row of rows) {
    const w = Number(row.Weight) || 0;
    for (const i of [1, 2, 3]) {
      const id = row[`Pal_${i}`];
      if (!id || id === "None" || id === "RowName") continue;
      const lvMin = Number(row[`LvMin_${i}`]) || 0;
      const lvMax = Number(row[`LvMax_${i}`]) || 0;
      const prev = byPal.get(id);
      if (!prev || w > prev.weight) {
        byPal.set(id, { id, weight: w, lvMin, lvMax });
      }
    }
  }
  // Weight 0 is usually a template slot, not a real spawn entry.
  return [...byPal.values()]
    .filter((p) => p.weight > 0)
    .sort((a, b) => b.weight - a.weight);
}

const placementPath = resolveBest(
  process.env.SPAWNER_PLACEMENT,
  path.join(FMODEL_SPAWNER, "Spawner", "DT_PalSpawnerPlacement.json"),
  path.join(incoming, "DT_PalSpawnerPlacement.json"),
);
const wildPath = resolveBest(
  process.env.WILD_SPAWNER,
  path.join(FMODEL_SPAWNER, "Spawner", "DT_PalWildSpawner.json"),
  path.join(incoming, "DT_PalWildSpawner.json"),
);
const mapObjPath = resolveBest(
  process.env.MAP_OBJECT,
  path.join(FMODEL_SPAWNER, "MapObject", "DT_MapObjectSpawnerDataTable.json"),
  path.join(incoming, "DT_MapObjectSpawnerDataTable.json"),
);

if (!placementPath || !wildPath) {
  console.error("Missing placement or wild spawner JSON");
  process.exit(2);
}

fs.mkdirSync(incoming, { recursive: true });
fs.mkdirSync(outDt, { recursive: true });

fs.copyFileSync(placementPath, path.join(incoming, "DT_PalSpawnerPlacement.json"));
fs.copyFileSync(wildPath, path.join(incoming, "DT_PalWildSpawner.json"));
if (mapObjPath) {
  fs.copyFileSync(mapObjPath, path.join(incoming, "DT_MapObjectSpawnerDataTable.json"));
}

const placementRows = loadRows(placementPath);
const wildRows = loadRows(wildPath);
const mapObjRows = mapObjPath ? loadRows(mapObjPath) : {};

fs.writeFileSync(
  path.join(outDt, "DT_PalSpawnerPlacement.rows.json"),
  JSON.stringify(placementRows),
);
fs.writeFileSync(path.join(outDt, "DT_PalWildSpawner.rows.json"), JSON.stringify(wildRows));
fs.writeFileSync(
  path.join(outDt, "DT_MapObjectSpawnerDataTable.rows.json"),
  JSON.stringify(mapObjRows, null, 2),
);

/** @type {Map<string, object[]>} */
const wildByName = new Map();
for (const [key, row] of Object.entries(wildRows)) {
  const name = row.SpawnerName || key;
  if (!wildByName.has(name)) wildByName.set(name, []);
  wildByName.get(name).push(row);
}

const zones = [];
const bossPois = [];
const sealedPois = [];
/** @type {Map<string, {id:string, label:string, internalId:string, count:number}>} */
const palCatalog = new Map();
let unmatched = 0;
let zoneCount = 0;

for (const [key, row] of Object.entries(placementRows)) {
  const loc = row.Location;
  if (!loc) continue;
  const x = Number(loc.X);
  const y = Number(loc.Y);
  const z = Number(loc.Z) || 0;
  if (!Number.isFinite(x) || !Number.isFinite(y)) continue;

  const placeType = enumTail(row.PlacementType);
  const spawnType = enumTail(row.SpawnerType);
  const spawnerName = row.SpawnerName || "";
  const recipes = wildByName.get(spawnerName) || [];
  // Fallback: exact wild key
  if (recipes.length === 0 && wildRows[spawnerName]) {
    recipes.push(wildRows[spawnerName]);
  }
  if (recipes.length === 0) {
    unmatched++;
    continue;
  }

  const pals = palsFromWildRows(recipes);
  if (pals.length === 0) continue;

  const mapId = mapIdFor(x, y);
  const radius = Math.max(500, Number(row.StaticRadius) || 15000);
  const primary = pals[0];

  if (spawnType === "FieldBoss" || placeType === "FieldBoss") {
    const label = alphaDisplayName(primary.id) || spawnerName;
    bossPois.push({
      id: `alpha_${key}`,
      name: label,
      layerId: "alpha_pals",
      mapId,
      x,
      y,
      z,
      notes: `${spawnerName} | Lv ${primary.lvMin}-${primary.lvMax}`,
      palId: primary.id,
    });
  }

  if (spawnType === "ImprisonmentBoss" || placeType === "ImprisonmentBoss") {
    const label = sealedDisplayName(primary.id) || spawnerName;
    sealedPois.push({
      id: `sealed_${key}`,
      name: label,
      layerId: "sealed_realm",
      mapId,
      x,
      y,
      z,
      notes: spawnerName,
      palId: primary.id,
    });
  }

  // Open-world spawn circle for every pal in the lottery (not only the top weight).
  // Secondary pals like Anubis on desertisland_1 were previously dropped.
  if (!FIELD_PLACEMENT.has(row.PlacementType)) continue;
  if (placeType === "Dungeon" || placeType === "DungeonBoss") continue;
  // Alpha / sealed already have dedicated pins; zones here would only duplicate them
  // (and their fight companions are not open-world wild spawns).
  if (
    placeType === "FieldBoss" ||
    placeType === "ImprisonmentBoss" ||
    spawnType === "FieldBoss" ||
    spawnType === "ImprisonmentBoss"
  ) {
    continue;
  }

  for (const pal of pals) {
    const layerId = layerIdForPal(pal.id);
    if (!layerId) continue;

    const label = prettyPalId(pal.id);
    const cat = palCatalog.get(layerId) || {
      id: layerId,
      label,
      internalId: pal.id,
      count: 0,
    };
    // Prefer non-boss id / display name when both exist on the same layer.
    if (/^BOSS_/i.test(cat.internalId) && !/^BOSS_/i.test(pal.id) && !/^Boss_/i.test(pal.id)) {
      cat.internalId = pal.id;
      cat.label = label;
    }
    cat.count += 1;
    palCatalog.set(layerId, cat);

    zones.push({
      id: `spawn_${key}_${slug(pal.id)}`,
      layerId,
      name: `${label} (${spawnerName})`,
      mapId,
      polygon: circlePolygon(x, y, radius),
      center: [x, y],
      radius,
      palId: pal.id,
      spawnerName,
      lvMin: pal.lvMin,
      lvMax: pal.lvMax,
    });
    zoneCount++;
  }
}

zones.sort((a, b) => a.layerId.localeCompare(b.layerId) || a.name.localeCompare(b.name));

const catalog = [...palCatalog.values()].sort((a, b) => a.label.localeCompare(b.label));
fs.writeFileSync(path.join(outData, "pal-catalog.json"), JSON.stringify(catalog, null, 2) + "\n");

// Compact circle form (much smaller than full polygons).
const zonesOut = zones.map(({ id, layerId, name, mapId, center, radius }) => ({
  id,
  layerId,
  name,
  mapId,
  x: Math.round(center[0] * 100) / 100,
  y: Math.round(center[1] * 100) / 100,
  radius: Math.round(radius),
}));
fs.writeFileSync(path.join(outData, "spawn-zones.json"), JSON.stringify(zonesOut) + "\n");

// Generated filter list for the sidebar
const genTs = `/* Auto-generated by tools/import-spawners.mjs. Do not edit. */
export interface GeneratedPalLayer {
  id: string;
  label: string;
  internalId: string;
  count: number;
}

export const GENERATED_PAL_LAYERS: GeneratedPalLayer[] = ${JSON.stringify(catalog, null, 2)};
`;
fs.writeFileSync(path.join(root, "src", "lib", "palCatalog.generated.ts"), genTs);

// Merge boss/sealed into pois.json without wiping level-import layers
const poisPath = path.join(outData, "pois.json");
let existing = [];
if (fs.existsSync(poisPath)) {
  existing = JSON.parse(fs.readFileSync(poisPath, "utf8"));
}
const keep = existing.filter(
  (p) => p.layerId !== "alpha_pals" && p.layerId !== "sealed_realm",
);
/** Sealed realms sit on DungeonAreaVolumes; keep only the sealed pin. */
const SEALED_DUNGEON_MERGE_DIST = 1500;
const sealedForDedup = sealedPois;
const dungeonDrop = new Set();
for (const s of sealedForDedup) {
  let best = null;
  for (const d of keep) {
    if (d.layerId !== "dungeon" || d.mapId !== s.mapId) continue;
    const dist = Math.hypot(s.x - d.x, s.y - d.y);
    if (dist <= SEALED_DUNGEON_MERGE_DIST && (!best || dist < best.dist)) {
      best = { id: d.id, dist };
    }
  }
  if (best) dungeonDrop.add(best.id);
}
const keepDeduped = keep.filter(
  (p) => !(p.layerId === "dungeon" && dungeonDrop.has(p.id)),
);
if (dungeonDrop.size) {
  console.log(
    "[dedupe] removed",
    dungeonDrop.size,
    "dungeon pins under sealed realms",
  );
}
const merged = [...keepDeduped, ...bossPois, ...sealedPois];
merged.sort((a, b) => a.layerId.localeCompare(b.layerId) || a.name.localeCompare(b.name));
fs.writeFileSync(poisPath, JSON.stringify(merged, null, 2) + "\n");

const summary = {
  importedAt: new Date().toISOString(),
  sources: { placement: placementPath, wild: wildPath, mapObject: mapObjPath },
  counts: {
    placementRows: Object.keys(placementRows).length,
    wildRows: Object.keys(wildRows).length,
    mapObjectRows: Object.keys(mapObjRows).length,
    spawnZones: zones.length,
    uniquePalLayers: catalog.length,
    alphaPals: bossPois.length,
    sealedRealm: sealedPois.length,
    unmatchedPlacements: unmatched,
    poisTotal: merged.length,
  },
};
fs.writeFileSync(path.join(outDt, "_spawner-import-summary.json"), JSON.stringify(summary, null, 2));
const layerCountMeta = writeLayerCounts(outData);
console.log(JSON.stringify(summary.counts, null, 2));
console.log("[ok] spawn-zones", zones.length, "pal layers", catalog.length);
console.log("[ok] alpha", bossPois.length, "sealed", sealedPois.length);
console.log("[ok] layer-counts", layerCountMeta);
