/**
 * Import Palworld DataTables (FModel JSON) into app-friendly files.
 *
 * Expects in incoming/datatables/ (or env overrides):
 *   DT_WorldMapUIData.json
 *   DT_PalWildSpawner.json
 *   DT_MapObjectSpawnerDataTable.json
 *
 * WORLD_MAP_UI=... WILD_SPAWNER=... MAP_OBJECT=... node tools/import-datatables.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const incoming = path.join(root, "incoming", "datatables");
const outDir = path.join(root, "public", "data", "datatables");
const calibOut = path.join(root, "public", "data", "calibration.json");

const FMODEL_DT = path.join(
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

function loadTable(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return null;
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8"));
  const table = Array.isArray(raw) ? raw[0] : raw;
  const rows = table?.Rows ?? {};
  const count = Object.keys(rows).length;
  return { table, rows, count, source: filePath, bytes: fs.statSync(filePath).size };
}

function resolveInput(envKey, fileName, fmodelRel) {
  if (process.env[envKey] && fs.existsSync(process.env[envKey])) {
    return process.env[envKey];
  }
  const local = path.join(incoming, fileName);
  if (fs.existsSync(local) && fs.statSync(local).size > 600) return local;
  const fmodel = path.join(FMODEL_DT, fmodelRel);
  if (fs.existsSync(fmodel)) return fmodel;
  return fs.existsSync(local) ? local : fmodel;
}

/** Prefer the export with more Rows / larger file. */
function pickBest(...candidates) {
  const loaded = candidates
    .filter((p) => p && fs.existsSync(p))
    .map((p) => loadTable(p))
    .filter(Boolean);
  loaded.sort((a, b) => b.count - a.count || b.bytes - a.bytes);
  return loaded[0] ?? null;
}

function vec2(v) {
  if (!v || typeof v !== "object") return null;
  const x = Number(v.X ?? v.x);
  const y = Number(v.Y ?? v.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function extractWorldMapCalibration(rows) {
  const maps = {};
  const rowList = [];

  for (const [key, row] of Object.entries(rows)) {
    rowList.push({ key, row });
    const min = vec2(row.landScapeRealPositionMin);
    const max = vec2(row.landScapeRealPositionMax);
    if (!min || !max) continue;

    const tex =
      row.textureDataMap?.[0]?.Value?.Texture?.AssetPathName ??
      row.textureDataMap?.[0]?.Value?.Texture ??
      null;

    const appId =
      key === "MainMap" || /main|palpagos|mw5/i.test(key)
        ? "palpagos"
        : key === "Tree" || /tree|worldtree|feybreak/i.test(key)
          ? "worldtree"
          : key.toLowerCase();

    maps[appId] = {
      rowKey: key,
      worldMinX: min.x,
      worldMaxX: max.x,
      worldMinY: min.y,
      worldMaxY: max.y,
      textureSize: vec2(row.minMapTextureBlockSize),
      maskTextureSize: vec2(row.MaskTextureSize),
      worldMapPriority: row.WorldMapPriority ?? 0,
      texture: tex,
    };
  }

  return { maps, rowList };
}

const worldMapPath = resolveInput(
  "WORLD_MAP_UI",
  "DT_WorldMapUIData.json",
  path.join("WorldMapUIData", "DT_WorldMapUIData.json"),
);
const wildPath = resolveInput(
  "WILD_SPAWNER",
  "DT_PalWildSpawner.json",
  path.join("Spawner", "DT_PalWildSpawner.json"),
);
const mapObjPath = resolveInput(
  "MAP_OBJECT",
  "DT_MapObjectSpawnerDataTable.json",
  path.join("MapObject", "DT_MapObjectSpawnerDataTable.json"),
);

fs.mkdirSync(outDir, { recursive: true });
fs.mkdirSync(incoming, { recursive: true });

const worldMap = pickBest(worldMapPath, path.join(incoming, "DT_WorldMapUIData.json"));
const wild = pickBest(wildPath, path.join(incoming, "DT_PalWildSpawner.json"));
const mapObj = pickBest(mapObjPath, path.join(incoming, "DT_MapObjectSpawnerDataTable.json"));

const summary = {
  importedAt: new Date().toISOString(),
  sources: {
    worldMapUI: worldMap?.source ?? worldMapPath,
    wildSpawner: wild?.source ?? wildPath,
    mapObjectSpawner: mapObj?.source ?? mapObjPath,
  },
  rowCounts: {
    worldMapUI: worldMap?.count ?? 0,
    wildSpawner: wild?.count ?? 0,
    mapObjectSpawner: mapObj?.count ?? 0,
  },
  ok: false,
  notes: [],
  calibration: null,
};

function writeJson(name, data) {
  const dest = path.join(outDir, name);
  fs.writeFileSync(dest, JSON.stringify(data, null, 2));
  console.log(`[ok] ${dest}`);
}

if (worldMap) {
  // Keep a copy in incoming for the repo pipeline
  fs.copyFileSync(worldMap.source, path.join(incoming, "DT_WorldMapUIData.json"));
  writeJson("DT_WorldMapUIData.rows.json", worldMap.rows);

  const { maps, rowList } = extractWorldMapCalibration(worldMap.rows);
  writeJson("worldmap-ui-rows.json", rowList);
  summary.calibration = maps;

  if (worldMap.count === 0) {
    summary.notes.push(
      "DT_WorldMapUIData has empty Rows. Re-export with a matching .usmap for your Palworld version.",
    );
  } else {
    const calibDoc = {
      version: 2,
      notes:
        "Pixel placement uses landScapeRealPositionMin/Max from DT_WorldMapUIData. Code: src/lib/coords.ts",
      source: worldMap.source,
      maps: {
        palpagos: maps.palpagos
          ? {
              worldMinX: maps.palpagos.worldMinX,
              worldMaxX: maps.palpagos.worldMaxX,
              worldMinY: maps.palpagos.worldMinY,
              worldMaxY: maps.palpagos.worldMaxY,
              texture: maps.palpagos.texture,
              worldMapPriority: maps.palpagos.worldMapPriority,
            }
          : undefined,
        worldtree: maps.worldtree
          ? {
              worldMinX: maps.worldtree.worldMinX,
              worldMaxX: maps.worldtree.worldMaxX,
              worldMinY: maps.worldtree.worldMinY,
              worldMaxY: maps.worldtree.worldMaxY,
              texture: maps.worldtree.texture,
              worldMapPriority: maps.worldtree.worldMapPriority,
            }
          : undefined,
      },
      gameReadout: {
        translX: 123930,
        translY: 157935,
        scale: 459,
        note: "In-game map numbers only; not used for pin pixels.",
      },
    };
    fs.writeFileSync(calibOut, JSON.stringify(calibDoc, null, 2) + "\n");
    console.log(`[ok] ${calibOut}`);

    // Sanity: compare with hardcoded DEFAULT_MAPS constants
    const expected = {
      palpagos: { worldMinX: -1099400, worldMaxX: 349400, worldMinY: -724400, worldMaxY: 724400 },
      worldtree: {
        worldMinX: 347351.5,
        worldMaxX: 689148.5,
        worldMinY: -818197,
        worldMaxY: -476400,
      },
    };
    for (const id of Object.keys(expected)) {
      const got = maps[id];
      const exp = expected[id];
      if (!got) {
        summary.notes.push(`Missing calibration row for ${id}`);
        continue;
      }
      for (const k of Object.keys(exp)) {
        if (Math.abs(got[k] - exp[k]) > 0.01) {
          summary.notes.push(`${id}.${k} differs: code=${exp[k]} dt=${got[k]} (update coords.ts)`);
        }
      }
    }
    if (!summary.notes.some((n) => n.includes("differs"))) {
      summary.notes.push("DT_WorldMapUIData bounds match src/lib/coords.ts.");
    }
  }
} else {
  summary.notes.push("DT_WorldMapUIData.json not found.");
}

if (wild) {
  fs.copyFileSync(wild.source, path.join(incoming, "DT_PalWildSpawner.json"));
  writeJson("DT_PalWildSpawner.rows.json", wild.rows);
  if (wild.count === 0) {
    summary.notes.push("DT_PalWildSpawner has empty Rows. Re-open + Save Properties in FModel with current usmap.");
  }
} else {
  summary.notes.push("DT_PalWildSpawner.json not found.");
}

if (mapObj) {
  fs.copyFileSync(mapObj.source, path.join(incoming, "DT_MapObjectSpawnerDataTable.json"));
  writeJson("DT_MapObjectSpawnerDataTable.rows.json", mapObj.rows);
  if (mapObj.count === 0) {
    summary.notes.push(
      "DT_MapObjectSpawnerDataTable has empty Rows. Re-open + Save Properties in FModel with current usmap.",
    );
  }
} else {
  summary.notes.push("DT_MapObjectSpawnerDataTable.json not found.");
}

summary.ok = (worldMap?.count ?? 0) > 0 || (wild?.count ?? 0) > 0 || (mapObj?.count ?? 0) > 0;

writeJson("_import-summary.json", summary);
console.log(JSON.stringify(summary.rowCounts, null, 2));
for (const n of summary.notes) console.warn("[note]", n);

process.exitCode = summary.ok ? 0 : 2;
