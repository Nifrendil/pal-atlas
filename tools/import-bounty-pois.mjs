/**
 * Import Bounty Target pins from community/wiki game-readout coordinates.
 *
 * Source: incoming/localization/bounty-targets.json
 * (Palworld wiki Bounty Targets table; game map readout X/Y)
 *
 * Usage: npm run import:bounty
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { worldToGameReadout } from "./lib/names.mjs";
import { writeLayerCounts } from "./lib/write-layer-counts.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcPath = path.join(root, "incoming", "localization", "bounty-targets.json");
const outPois = path.join(root, "public", "data", "pois.json");
const outMeta = path.join(root, "public", "data", "bounty-import-summary.json");

/** Same as coords.ts GAME_READOUT / paldexToWorld. */
const TRANSL_X = 123930;
const TRANSL_Y = 157935;
const SCALE = 459;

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

function gameToWorld(gx, gy) {
  return {
    x: gy * SCALE - TRANSL_X,
    y: gx * SCALE + TRANSL_Y,
  };
}

function slug(name) {
  return String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

if (!fs.existsSync(srcPath)) {
  console.error("Missing", srcPath);
  process.exit(1);
}

const rows = JSON.parse(fs.readFileSync(srcPath, "utf8"));
if (!Array.isArray(rows) || rows.length === 0) {
  console.error("Empty bounty list");
  process.exit(1);
}

const bountyPois = [];
for (const row of rows) {
  const gx = Number(row.x);
  const gy = Number(row.y);
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue;
  const { x, y } = gameToWorld(gx, gy);
  const level = Number(row.level) || null;
  const title = row.title ? String(row.title) : null;
  const partner = row.partner ? String(row.partner) : null;
  const name = String(row.name || "Bounty Target");
  const notes = [
    title,
    level != null ? `Lv ${level}` : null,
    partner ? `Partner: ${partner}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  bountyPois.push({
    id: `bounty_${slug(name)}`,
    name,
    layerId: "bounty_targets",
    mapId: mapIdFor(x, y),
    x,
    y,
    z: 0,
    notes: notes || undefined,
    bountyTitle: title || undefined,
    level: level ?? undefined,
    partner: partner || undefined,
  });
}

bountyPois.sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.name.localeCompare(b.name));

let existing = [];
if (fs.existsSync(outPois)) {
  existing = JSON.parse(fs.readFileSync(outPois, "utf8"));
}
const kept = existing.filter((p) => p.layerId !== "bounty_targets");
const merged = [...kept, ...bountyPois];
merged.sort((a, b) => a.layerId.localeCompare(b.layerId) || a.name.localeCompare(b.name));

const counts = {};
for (const p of merged) counts[p.layerId] = (counts[p.layerId] || 0) + 1;

// Sanity: Scoot should land near game (-15, -482)
const scoot = bountyPois.find((p) => p.name === "Scoot");
let scootCheck = null;
if (scoot) {
  const g = worldToGameReadout(scoot.x, scoot.y);
  scootCheck = {
    world: { x: scoot.x, y: scoot.y },
    game: { x: +g.x.toFixed(1), y: +g.y.toFixed(1) },
  };
}

fs.mkdirSync(path.dirname(outPois), { recursive: true });
fs.writeFileSync(outPois, JSON.stringify(merged, null, 2) + "\n");
fs.writeFileSync(
  outMeta,
  JSON.stringify(
    {
      source: srcPath,
      importedAt: new Date().toISOString(),
      bountyCount: bountyPois.length,
      totalPois: merged.length,
      counts,
      scootCheck,
      note: "Coords from wiki game readout; converted via paldexToWorld (scale 459).",
    },
    null,
    2,
  ),
);

console.log("[ok] bounty targets", bountyPois.length);
console.log("[ok] total pois", merged.length);
if (scootCheck) console.log("[check] Scoot readout", scootCheck.game);
console.log("counts.bounty_targets", counts.bounty_targets);
console.log("[ok] layer-counts", writeLayerCounts(path.join(root, "public", "data")));
