/**
 * Compress map textures → public/maps/*.webp
 *
 * Display size is 4096 (Leaflet stretches to 8192 CRS). Much faster decode
 * than full 8K in WebView2; coordinate math stays on MAP_TEXTURE_SIZE=8192.
 *
 * Looks for source PNGs in:
 *   incoming/map-textures/{id}.png
 *   public/maps/{id}.png
 *
 * Usage: npm run compress:maps
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicMaps = path.join(root, "public", "maps");
const incomingMaps = path.join(root, "incoming", "map-textures");
const assetMaps = path.join(root, "src", "assets", "maps");

const TARGETS = ["palpagos", "worldtree"];
const DISPLAY_SIZE = 4096;
const WEBP_QUALITY = 78;

function findPng(id) {
  const candidates = [
    path.join(incomingMaps, `${id}.png`),
    path.join(publicMaps, `${id}.png`),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

async function convert(id) {
  const png = findPng(id);
  const webp = path.join(publicMaps, `${id}.webp`);
  if (!png) {
    console.warn("[skip] missing PNG for", id);
    return;
  }
  fs.mkdirSync(publicMaps, { recursive: true });
  const before = fs.statSync(png).size;
  await sharp(png)
    .resize(DISPLAY_SIZE, DISPLAY_SIZE, { fit: "fill" })
    .webp({ quality: WEBP_QUALITY, effort: 4 })
    .toFile(webp);
  const after = fs.statSync(webp).size;
  console.log(
    `[ok] ${id}.webp  ${(before / 1e6).toFixed(1)}MB png → ${(after / 1e6).toFixed(1)}MB webp @ ${DISPLAY_SIZE}px  (from ${path.relative(root, png)})`,
  );

  // Keep public/ free of huge PNG masters (serve WebP only).
  const publicPng = path.join(publicMaps, `${id}.png`);
  if (fs.existsSync(publicPng) && path.resolve(png) === path.resolve(publicPng)) {
    fs.mkdirSync(incomingMaps, { recursive: true });
    const dest = path.join(incomingMaps, `${id}.png`);
    fs.renameSync(publicPng, dest);
    console.log(`[ok] moved master PNG → ${path.relative(root, dest)}`);
  } else if (fs.existsSync(publicPng)) {
    fs.unlinkSync(publicPng);
    console.log(`[ok] removed duplicate public PNG for ${id}`);
  }
}

for (const id of TARGETS) {
  await convert(id);
}

if (fs.existsSync(assetMaps)) {
  fs.rmSync(assetMaps, { recursive: true, force: true });
  console.log("[ok] removed duplicate", path.relative(root, assetMaps));
}
