/**
 * Import background maps from FModel texture exports (prefer largest PNG).
 *
 * Primary source:
 *   …/Output/Exports/Pal/Content/Pal/Texture/UI/Map/T_WorldMap.png
 *   …/Output/Exports/Pal/Content/Pal/Texture/UI/Map/T_TreeMap.png
 *
 * Also checks Desktop Assets + incoming/pak-exports/.
 *
 * Writes:
 *   public/maps/{palpagos,worldtree}.png   (served at runtime)
 *   src/assets/maps/…                      (dev fallback copy)
 *   public/data/pak-map-meta.json
 *
 * Usage: node tools/import-pak-maps.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicMaps = path.join(root, "public", "maps");
const assetMaps = path.join(root, "src", "assets", "maps");
const metaOut = path.join(root, "public", "data", "pak-map-meta.json");

const FMODEL_TEX = path.join(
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
  "Texture",
  "UI",
  "Map",
);

const SOURCES = [
  {
    id: "palpagos",
    names: ["T_WorldMap", "WorldMap", "palpagos"],
    folders: [
      FMODEL_TEX,
      path.join("C:", "Users", "jonas", "Desktop", "Assets", "Texture", "UI", "Map"),
      path.join(root, "incoming", "pak-exports", "palpagos"),
      path.join(root, "incoming", "pak-exports"),
    ],
  },
  {
    id: "worldtree",
    names: ["T_TreeMap", "TreeMap", "worldtree"],
    folders: [
      FMODEL_TEX,
      path.join("C:", "Users", "jonas", "Desktop", "Assets", "Texture", "UI", "Map"),
      path.join(root, "incoming", "pak-exports", "worldtree"),
      path.join(root, "incoming", "pak-exports"),
    ],
  },
];

const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".webp"];

function pngSize(filePath) {
  const fd = fs.openSync(filePath, "r");
  const buf = Buffer.alloc(24);
  fs.readSync(fd, buf, 0, 24, 0);
  fs.closeSync(fd);
  if (buf.subarray(0, 8).toString("binary") !== "\u0089PNG\r\n\u001a\n") {
    // fallback: unknown
    return { width: null, height: null };
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

/** Prefer exact name match, then largest file among fuzzy matches. */
function findBestImage(folders, names) {
  /** @type {{ path: string, bytes: number }[]} */
  const candidates = [];
  for (const folder of folders) {
    if (!fs.existsSync(folder)) continue;
    const files = fs.readdirSync(folder);
    for (const file of files) {
      const ext = path.extname(file).toLowerCase();
      if (!IMAGE_EXTS.includes(ext)) continue;
      const base = path.basename(file, ext);
      const hit = names.some(
        (n) => base.toLowerCase() === n.toLowerCase() || base.toLowerCase().includes(n.toLowerCase()),
      );
      if (!hit) continue;
      const full = path.join(folder, file);
      candidates.push({ path: full, bytes: fs.statSync(full).size });
    }
  }
  candidates.sort((a, b) => b.bytes - a.bytes);
  return candidates[0]?.path ?? null;
}

function findJson(folders, names) {
  for (const folder of folders) {
    if (!fs.existsSync(folder)) continue;
    const files = fs.readdirSync(folder);
    for (const name of names) {
      const hit = files.find((f) => f.toLowerCase() === `${name.toLowerCase()}.json`);
      if (hit) return path.join(folder, hit);
    }
  }
  return null;
}

fs.mkdirSync(publicMaps, { recursive: true });
fs.mkdirSync(assetMaps, { recursive: true });

const result = {
  engine: "GAME_UE5_1",
  importedAt: new Date().toISOString(),
  maps: {},
  notes: [],
};

for (const src of SOURCES) {
  const png = findBestImage(src.folders, src.names);
  const jsonPath = findJson(src.folders, src.names);
  const entry = { id: src.id, sourcePng: png, sourceJson: jsonPath };

  if (jsonPath) {
    try {
      const meta = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
      const tex = Array.isArray(meta) ? meta[0] : meta;
      entry.metaSizeX = tex.SizeX ?? tex.Properties?.ImportedSize?.X;
      entry.metaSizeY = tex.SizeY ?? tex.Properties?.ImportedSize?.Y;
      entry.pixelFormat = tex.PixelFormat;
      entry.package = tex.Package;
    } catch (e) {
      entry.jsonError = String(e);
    }
  }

  if (png) {
    const size = pngSize(png);
    entry.width = size.width;
    entry.height = size.height;
    entry.bytes = fs.statSync(png).size;

    const destPublic = path.join(publicMaps, `${src.id}.png`);
    const destAsset = path.join(assetMaps, `${src.id}.png`);
    const destIncoming = path.join(root, "incoming", "pak-exports", src.id, `T_${src.id === "palpagos" ? "WorldMap" : "TreeMap"}.png`);
    fs.mkdirSync(path.dirname(destIncoming), { recursive: true });

    fs.copyFileSync(png, destPublic);
    fs.copyFileSync(png, destAsset);
    fs.copyFileSync(png, destIncoming);

    entry.destPublic = destPublic;
    entry.destAsset = destAsset;
    entry.url = `/maps/${src.id}.png`;
    console.log(
      `[ok] ${src.id} ${entry.width}x${entry.height} (${(entry.bytes / 1e6).toFixed(1)} MB) <- ${png}`,
    );

    if (entry.width && entry.width < 4000) {
      result.notes.push(
        `${src.id}: imported ${entry.width}x${entry.height}; expected 8192. Re-export Save Texture from FModel at full res.`,
      );
    }
  } else {
    const msg = `[missing] ${src.id}: no PNG for ${src.names.join("/")}. In FModel: Save Texture (.png) for T_WorldMap / T_TreeMap.`;
    console.warn(msg);
    result.notes.push(msg);
  }

  result.maps[src.id] = entry;
}

fs.writeFileSync(metaOut, JSON.stringify(result, null, 2));
console.log(`Wrote ${metaOut}`);

try {
  const { spawnSync } = await import("node:child_process");
  console.log("Compressing maps to WebP…");
  const r = spawnSync(process.execPath, [path.join(root, "tools", "compress-maps.mjs")], {
    cwd: root,
    stdio: "inherit",
  });
  if (r.status) process.exitCode = r.status;
} catch (e) {
  console.warn("compress:maps skipped:", e);
}

const missing = Object.values(result.maps).filter((m) => !m.destPublic).length;
if (!process.exitCode) process.exitCode = missing ? 1 : 0;
