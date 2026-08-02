/**
 * Bake Relic LevelObjectInstanceId → POI id map from World Partition JSON.
 *
 * Reads FModel WP exports, finds BP_*Relic* actors with LevelObjectInstanceId,
 * writes public/data/relic-instance-guids.json and patches pois.json instanceGuid.
 *
 * Usage:
 *   node tools/bake-relic-instance-guids.mjs
 *   WP_ROOT=path/to/_Generated_ node tools/bake-relic-instance-guids.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outCatalog = path.join(root, "public", "data", "relic-instance-guids.json");
const poisPath = path.join(root, "public", "data", "pois.json");

const FMODEL_WP =
  "C:\\Users\\jonas\\Downloads\\d1e7e8da0e5ae397272261ff0e8464d862f81040\\Output\\Exports\\Pal\\Content\\Pal\\Maps\\MainWorld_5\\PL_MainWorld5\\_Generated_";
const DESKTOP_WP =
  "C:\\Users\\jonas\\Desktop\\Assets\\Maps\\MainWorld_5\\PL_MainWorld5\\_Generated_";

const wpRoot =
  process.env.WP_ROOT ||
  (fs.existsSync(FMODEL_WP) ? FMODEL_WP : DESKTOP_WP);

function normGuid(g) {
  return String(g || "")
    .replace(/[^0-9a-fA-F]/g, "")
    .toUpperCase();
}

function walkJsonFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) walkJsonFiles(full, out);
    else if (ent.isFile() && ent.name.toLowerCase().endsWith(".json")) out.push(full);
  }
  return out;
}

function isRelicActor(name, type) {
  const s = `${name || ""} ${type || ""}`;
  return /BP_LevelObject_Relic|BP_RelicObject/i.test(s);
}

const catalog = {};
const actorToGuid = new Map();
let files = 0;
let relics = 0;

if (!fs.existsSync(wpRoot)) {
  console.error("WP root not found:", wpRoot);
  process.exit(1);
}

for (const file of walkJsonFiles(wpRoot)) {
  files += 1;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    continue;
  }
  if (!Array.isArray(data)) continue;
  for (const o of data) {
    if (!o || typeof o !== "object") continue;
    const name = o.Name || "";
    const type = o.Type || "";
    if (!isRelicActor(name, type)) continue;
    const iid = o.Properties?.LevelObjectInstanceId;
    if (!iid) continue;
    const guid = normGuid(iid);
    if (guid.length !== 32) continue;
    relics += 1;
    catalog[guid] = { poiId: name, actor: name };
    actorToGuid.set(name, guid);
  }
}

fs.writeFileSync(outCatalog, JSON.stringify(catalog, null, 2));
console.log(`[ok] scanned ${files} json files, ${relics} relics with LevelObjectInstanceId`);
console.log(`[ok] wrote ${outCatalog} (${Object.keys(catalog).length} guids)`);

if (fs.existsSync(poisPath)) {
  const pois = JSON.parse(fs.readFileSync(poisPath, "utf8"));
  let patched = 0;
  for (const p of pois) {
    if (p.layerId !== "pal_effigy") continue;
    const g = actorToGuid.get(p.id);
    if (!g) continue;
    if (p.instanceGuid !== g) {
      p.instanceGuid = g;
      patched += 1;
    }
  }
  fs.writeFileSync(poisPath, JSON.stringify(pois, null, 2));
  console.log(`[ok] patched instanceGuid on ${patched} pal_effigy POIs`);
}
