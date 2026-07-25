/**
 * Bake egg icons for pool categories (Any + restricted element pairs).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcIcon = path.join(root, "public", "icons", "egg.png");
const outDir = path.join(root, "public", "icons", "egg");

const VARIANTS = [
  { id: "any", fill: [240, 230, 168] },
  { id: "scorching-dragon", fill: [255, 77, 46] },
  { id: "frozen-dark", fill: [123, 140, 255] },
  { id: "frozen-scorching", fill: [255, 138, 101] },
];

const OUTLINE = [12, 14, 20];
const PAD = 2;
const OUTLINE_RADIUS = 1;
const ALPHA_CUTOFF = 40;

function dilateAlpha(alpha, w, h, radius) {
  const out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let max = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy > radius * radius + 0.5) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          max = Math.max(max, alpha[ny * w + nx]);
        }
      }
      out[y * w + x] = max;
    }
  }
  return out;
}

async function bakeOne(id, fillRgb, baseAlpha, bw, bh) {
  const w = bw + PAD * 2;
  const h = bh + PAD * 2;
  const alpha = Buffer.alloc(w * h);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const a = baseAlpha[y * bw + x];
      alpha[(y + PAD) * w + (x + PAD)] = a >= ALPHA_CUTOFF ? 255 : 0;
    }
  }
  const dilated = dilateAlpha(alpha, w, h, OUTLINE_RADIUS);
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (alpha[i] > 0) {
      rgba[o] = fillRgb[0];
      rgba[o + 1] = fillRgb[1];
      rgba[o + 2] = fillRgb[2];
      rgba[o + 3] = 255;
    } else if (dilated[i] > 0) {
      rgba[o] = OUTLINE[0];
      rgba[o + 1] = OUTLINE[1];
      rgba[o + 2] = OUTLINE[2];
      rgba[o + 3] = 200;
    }
  }
  const outPath = path.join(outDir, `${id}.png`);
  await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toFile(outPath);
  return outPath;
}

fs.mkdirSync(outDir, { recursive: true });
const { data, info } = await sharp(srcIcon).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const baseAlpha = Buffer.alloc(info.width * info.height);
for (let i = 0, p = 0; i < data.length; i += 4, p++) baseAlpha[p] = data[i + 3];

for (const v of VARIANTS) {
  console.log("wrote", path.relative(root, await bakeOne(v.id, v.fill, baseAlpha, info.width, info.height)));
}
console.log("done");
