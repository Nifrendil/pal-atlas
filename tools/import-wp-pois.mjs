/**
 * Import collectible / material / NPC pins from World Partition cell JSON.
 *
 * Default source (FModel export):
 *   …/Maps/MainWorld_5/PL_MainWorld5/_Generated_
 *
 * Usage:
 *   npm run import:wp
 *   WP_ROOT=path/to/_Generated_ node tools/import-wp-pois.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { layerDisplayName, resolvePalName, prettyInternalId } from "./lib/names.mjs";
import { eggPoolForActor } from "./lib/egg-pools.mjs";
import { writeLayerCounts } from "./lib/write-layer-counts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outPois = path.join(root, "public", "data", "pois.json");
const outMeta = path.join(root, "public", "data", "wp-import-summary.json");

const FMODEL_WP =
  "C:\\Users\\jonas\\Downloads\\d1e7e8da0e5ae397272261ff0e8464d862f81040\\Output\\Exports\\Pal\\Content\\Pal\\Maps\\MainWorld_5\\PL_MainWorld5\\_Generated_";
const DESKTOP_WP =
  "C:\\Users\\jonas\\Desktop\\Assets\\Maps\\MainWorld_5\\PL_MainWorld5\\_Generated_";

const wpRoot =
  process.env.WP_ROOT ||
  (fs.existsSync(FMODEL_WP) ? FMODEL_WP : DESKTOP_WP);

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

function actorFromOuter(outerName) {
  const m = /PersistentLevel\.([^.'"]+)/.exec(outerName || "");
  return m ? m[1] : null;
}

/** Layers owned by this import (replaced on each run). */
const WP_LAYERS = [
  {
    id: "pal_effigy",
    re: /BP_LevelObject_Relic(_[A-Za-z0-9]+)?_C_UAID|BP_RelicObject_C_UAID/i,
  },
  {
    id: "chest",
    // Classic chests only. VisibleContent_* are ground loot piles (~8k extras).
    re: /PalMapObjectSpawner_Treasure_|PalMapObjectSpawnerTreasureBox(?!_VisibleContent)|OilrigTreasureBoxSpawner/i,
  },
  {
    id: "egg",
    re: /palmapobjectspawner_palegg_/i,
  },
  {
    id: "skill_fruit",
    re: /PalMapObjectSpawner_SkillFruits_|PalMapObjectSpawner_Lotus_/i,
  },
  {
    id: "note",
    re: /BP_LevelObject_Note_C_UAID/i,
  },
  {
    id: "ore",
    re: /PalMapObjectSpawner_RockCopper|BoxPlacementTool_Copper/i,
  },
  {
    id: "coal",
    re: /PalMapObjectSpawner_RockCoal|BoxPlacementTool_Coal/i,
  },
  {
    id: "sulfur",
    re: /PalMapObjectSpawner_Sulfur|BoxPlacementTool_Sulfur/i,
  },
  {
    id: "pure_quartz",
    re: /PalMapObjectSpawner_RockQuartz|BoxPlacementTool_Quartz/i,
  },
  {
    id: "paldium",
    re: /PalMapObjectSpawner_PalCrystal/i,
  },
  {
    id: "soralite",
    re: /PalMapObjectSpawner_NightStone/i,
  },
  {
    id: "red_berries",
    re: /PalMapObjectSpawner_RedBerry/i,
  },
  {
    id: "mushrooms",
    re: /PalMapObjectSpawner_Mushroom|PalMapObjectSpawner_CaveMushroom/i,
  },
  {
    id: "crude_oil",
    re: /BP_LevelObject_OilField_C_UAID/i,
  },
  {
    id: "pal_merchant",
    re: /PalMerchant|PalShop|MonoNPCSpawner_.*PalDealer/i,
  },
  {
    id: "merchant",
    re: /MonoNPCSpawner_MedalTrader|MonoNPCSpawnerBossBase_.*Trader|MonoNPCSpawner_.*Merchant/i,
  },
  {
    id: "npc",
    re: /BP_MonoNPCSpawner(?!_MedalTrader|_.*Trader|_.*Merchant|_PalShop)/i,
  },
];

const WP_LAYER_IDS = new Set(WP_LAYERS.map((l) => l.id));

/** Skip underground dungeon instance placements. */
const MIN_Z = -12000;

/**
 * Classify by HumanName first (generic MonoNPCSpawner uses this for shop type),
 * then by actor blueprint name.
 * @param {string} actor
 * @param {{ humanName?: string, actorLabel?: string }} [meta]
 */
function layerFor(actor, meta = {}) {
  const human = String(meta.humanName || "");
  if (/^PalDealer/i.test(human)) return "pal_merchant";
  // Secondary stall variants (…2) sit next to the primary SalesPerson and clutter the map.
  if (/^SalesPerson.+\d+$/i.test(human)) return null;
  if (/^SalesPerson/i.test(human)) return "merchant";
  if (/^NPC_Dungeon_Shop/i.test(human)) return "merchant";

  const label = `${actor} ${meta.actorLabel || ""}`;
  for (const layer of WP_LAYERS) {
    if (layer.re.test(label)) return layer.id;
  }
  return null;
}

/** Statue of Power bonuses per Relic blueprint suffix (1.0). */
const EFFIGY_STATS = {
  Carbunclo: "Capture Power",
  SheepBall: "Satiety Duration",
  Penguin: "Swimming",
  IceCrocodile: "Food Freshness",
  FlameBambi: "Jump Height",
  LeafMomonga: "Gliding",
  Monkey: "Climbing",
  NegativeKoala: "Status Resistance",
  PinkCat: "Mount Sprint Stamina",
  Mutant: "Sphere Tracking",
  LazyDragon: "Experience Gain",
  GuardianDog: "Passive Skill Chance",
};

/** In-game aura colors from MI_RelicObjectAura_* / NS_CrystalGlow_* (map-tuned). */
const EFFIGY_COLORS = {
  Carbunclo: "#2BFF5C", // Green, punched up
  SheepBall: "#FFF6C8", // Warm off-white (reads better than pure white)
  Penguin: "#3D9BFF", // Blue
  IceCrocodile: "#00F0FF", // Cyan
  FlameBambi: "#FF2E2E", // Red
  LeafMomonga: "#E09945", // Brown, warmer
  Monkey: "#00F0C8", // Turquoise
  NegativeKoala: "#C77BFF", // Purple
  PinkCat: "#FF6BB5", // Pink
  Mutant: "rainbow",
  LazyDragon: "rainbow",
  GuardianDog: "rainbow",
};

function effigyCode(actor) {
  const m = /BP_LevelObject_Relic(?:_([A-Za-z0-9]+))?_C/i.exec(actor);
  return m?.[1] || "Carbunclo";
}

function prettyName(actor, layerId, meta = {}) {
  if (layerId === "egg") {
    return eggPoolForActor(actor).variant;
  }
  if (layerId === "chest") {
    const m = /Treasure[_]?([A-Za-z0-9]+)/i.exec(actor);
    if (m && m[1] && m[1].toLowerCase() !== "box") return `Chest (${m[1]})`;
    return "Chest";
  }
  if (layerId === "skill_fruit") {
    const m = /SkillFruits_([A-Za-z0-9]+)|Lotus_([A-Za-z0-9]+)/i.exec(actor);
    if (m) return `Skill Fruit (${m[1] || m[2]})`;
  }
  if (layerId === "pal_effigy") {
    const code = effigyCode(actor);
    const pal = resolvePalName(code) || prettyInternalId(code);
    return `${pal} Effigy`;
  }
  if (layerId === "pal_merchant") {
    const human = String(meta.humanName || "");
    if (/Volcano/i.test(human)) return "Pal Merchant (Volcano)";
    if (/Desert/i.test(human)) return "Pal Merchant (Desert)";
    return "Pal Merchant";
  }
  if (layerId === "merchant") {
    const human = String(meta.humanName || "");
    if (/^SalesPerson/i.test(human)) return "Wandering Merchant";
    if (/Dungeon_Shop/i.test(human)) return "Dungeon Shop";
    if (/MedalTrader/i.test(actor)) return "Medal Merchant";
    return layerDisplayName(layerId) || "Merchant";
  }
  return (
    layerDisplayName(layerId) ||
    LAYER_LABEL[layerId] ||
    actor.replace(/_C_UAID_.+$/i, "").replace(/^BP_/i, "").replace(/_/g, " ")
  );
}

function poiNotes(actor, layerId, meta = {}) {
  if (layerId === "pal_effigy") {
    const code = effigyCode(actor);
    const stat = EFFIGY_STATS[code];
    return stat ? `Stat = ${stat}` : undefined;
  }
  if (layerId === "egg") {
    const pool = eggPoolForActor(actor);
    const m = /palegg_([A-Za-z0-9]+)_grade_(\d+)/i.exec(actor);
    const region = m ? `${m[1]} G${Number(m[2])}` : null;
    return [pool.notes, region ? `Spawner: ${region}` : null].filter(Boolean).join(" · ");
  }
  if (layerId === "pal_merchant" || layerId === "merchant") {
    const bits = [];
    if (meta.humanName) bits.push(`NPC: ${meta.humanName}`);
    if (meta.level != null) bits.push(`Lv ${meta.level}`);
    return bits.length ? bits.join(" · ") : undefined;
  }
  return undefined;
}

function poiColor(actor, layerId) {
  if (layerId === "pal_effigy") return EFFIGY_COLORS[effigyCode(actor)];
  if (layerId === "egg") return eggPoolForActor(actor).color;
  return undefined;
}

const LAYER_LABEL = Object.fromEntries(
  WP_LAYERS.map((l) => [l.id, l.id.replace(/_/g, " ")]),
);

function pickLoc(entries) {
  const root = entries.find((e) => e.name === "Root" || e.name === "DefaultSceneRoot");
  if (root && Math.abs(root.x) + Math.abs(root.y) > 5000) return root;
  return entries.reduce((a, b) =>
    Math.abs(a.x) + Math.abs(a.y) > Math.abs(b.x) + Math.abs(b.y) ? a : b,
  );
}

function shouldSkipFile(name) {
  if (!name.endsWith(".json")) return true;
  if (/HLOD|Landscape|BuiltData|Foliage/i.test(name)) return true;
  return false;
}

if (!fs.existsSync(wpRoot)) {
  console.error("WP root missing:", wpRoot);
  process.exit(1);
}

console.log("Scanning", wpRoot);
const files = fs.readdirSync(wpRoot).filter((f) => !shouldSkipFile(f));
console.log("cell files", files.length);

/** @type {Map<string, {name:string,x:number,y:number,z:number}[]>} */
const byActor = new Map();
/** @type {Map<string, { humanName?: string, actorLabel?: string, level?: number }>} */
const actorMeta = new Map();
let filesRead = 0;
let skippedDungeonItem = 0;

for (const file of files) {
  const full = path.join(wpRoot, file);
  const size = fs.statSync(full).size;
  // Skip empty-ish
  if (size < 500) continue;
  filesRead++;
  if (filesRead % 500 === 0) {
    console.log(`… ${filesRead}/${files.length} files, actors ${byActor.size}`);
  }

  let data;
  try {
    data = JSON.parse(fs.readFileSync(full, "utf8"));
  } catch {
    console.warn("skip corrupt", file);
    continue;
  }
  if (!Array.isArray(data)) continue;

  // Pass 1: HumanName / ActorLabel on NPC spawners (often no RelativeLocation here).
  // Also capture LevelObjectInstanceId on Relic (and other obtainable) actors.
  for (const obj of data) {
    const props = obj.Properties || {};
    const selfName = obj.Name || "";
    const iid = props.LevelObjectInstanceId;
    if (iid && /Relic/i.test(selfName + (obj.Type || ""))) {
      const guid = String(iid).replace(/[^0-9a-fA-F]/g, "").toUpperCase();
      if (guid.length === 32) {
        const prev = actorMeta.get(selfName) || {};
        actorMeta.set(selfName, { ...prev, instanceGuid: guid });
      }
    }
    const human = props.HumanName?.Key;
    const label = props.ActorLabel;
    if (!human && !label) continue;
    if (!/MonoNPCSpawner/i.test(selfName) && !/MonoNPCSpawner/i.test(obj.Type || "")) {
      continue;
    }
    const prev = actorMeta.get(selfName) || {};
    actorMeta.set(selfName, {
      ...prev,
      ...(human ? { humanName: human } : {}),
      ...(label ? { actorLabel: label } : {}),
      ...(props.Level != null ? { level: props.Level } : {}),
    });
  }

  // Pass 2: locations on components.
  for (const obj of data) {
    const loc = obj.Properties?.RelativeLocation;
    if (!loc) continue;
    const actor = actorFromOuter(obj.Outer?.ObjectName);
    if (!actor) continue;
    const meta = actorMeta.get(actor) || {};
    if (!layerFor(actor, meta)) continue;

    // Dungeon-interior item points (wrong for overworld map)
    const typ = `${obj.Type || ""} ${obj.Class || ""}`;
    if (/DungeonItemSpawner/i.test(typ)) {
      skippedDungeonItem++;
      continue;
    }

    const x = loc.X ?? 0;
    const y = loc.Y ?? 0;
    const z = loc.Z ?? 0;
    if (!byActor.has(actor)) byActor.set(actor, []);
    byActor.get(actor).push({ name: obj.Name || "", x, y, z });
  }
}

console.log("unique actors matched", byActor.size);
console.log(
  "npc meta",
  [...actorMeta.values()].filter((m) => m.humanName).length,
  "with HumanName",
);

const pois = [];
const counts = {};
let skippedZ = 0;

for (const [actor, entries] of byActor) {
  const meta = actorMeta.get(actor) || {};
  const layerId = layerFor(actor, meta);
  if (!layerId) continue;
  const loc = pickLoc(entries);
  if (loc.z < MIN_Z) {
    skippedZ++;
    continue;
  }
  if (Math.abs(loc.x) < 100 && Math.abs(loc.y) < 100) continue;

  counts[layerId] = (counts[layerId] || 0) + 1;
  const notes = poiNotes(actor, layerId, meta);
  const color = poiColor(actor, layerId);
  pois.push({
    id: actor,
    name: prettyName(actor, layerId, meta),
    layerId,
    mapId: mapIdFor(loc.x, loc.y),
    x: loc.x,
    y: loc.y,
    z: loc.z,
    ...(notes ? { notes } : {}),
    ...(color ? { color } : {}),
    ...(meta.instanceGuid ? { instanceGuid: meta.instanceGuid } : {}),
  });
}

console.log("pois after filters", pois.length, "skippedZ", skippedZ, "skippedDungeonItemRefs", skippedDungeonItem);
console.log("counts", counts);

let existing = [];
if (fs.existsSync(outPois)) {
  existing = JSON.parse(fs.readFileSync(outPois, "utf8"));
}
const kept = existing.filter((p) => !WP_LAYER_IDS.has(p.layerId));
const merged = [...kept, ...pois];
merged.sort(
  (a, b) => a.layerId.localeCompare(b.layerId) || a.name.localeCompare(b.name),
);

const mergedCounts = {};
for (const p of merged) mergedCounts[p.layerId] = (mergedCounts[p.layerId] || 0) + 1;

fs.writeFileSync(outPois, JSON.stringify(merged, null, 2) + "\n");
fs.writeFileSync(
  outMeta,
  JSON.stringify(
    {
      source: wpRoot,
      importedAt: new Date().toISOString(),
      filesScanned: filesRead,
      wpPois: pois.length,
      counts,
      skippedZ,
      mergedTotal: merged.length,
      mergedCounts,
      note: "World Partition cell import. DungeonItem spawners and Z < -12000 skipped.",
    },
    null,
    2,
  ),
);

console.log("Wrote", outPois);
console.log("merged counts", mergedCounts);
console.log("total", merged.length);
console.log("[ok] layer-counts", writeLayerCounts(path.join(root, "public", "data")));
