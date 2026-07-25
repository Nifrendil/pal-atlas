/**
 * Bake tinted Pal Effigy map icons with a light outline (no runtime CSS filters).
 * Usage: node tools/bake-effigy-icons.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcMask = path.join(root, "public", "icons", "pal-effigy.png");
const outDir = path.join(root, "public", "icons", "effigy");

/** Map-tuned aura colors (must match import-wp-pois EFFIGY_COLORS). */
const VARIANTS = [
  { id: "green", fill: [43, 255, 92] },
  { id: "cream", fill: [255, 246, 200] },
  { id: "blue", fill: [61, 155, 255] },
  { id: "cyan", fill: [0, 240, 255] },
  { id: "red", fill: [255, 46, 46] },
  { id: "brown", fill: [224, 153, 69] },
  { id: "turquoise", fill: [0, 240, 200] },
  { id: "purple", fill: [199, 123, 255] },
  { id: "pink", fill: [255, 107, 181] },
  { id: "rainbow", fill: null },
];

const OUTLINE = [12, 14, 20];
const PAD = 2;
const OUTLINE_RADIUS = 1;
/** Harder silhouette so outline stays a thin ring, not a soft halo. */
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

function rainbowAt(x, w) {
  const t = w <= 1 ? 0 : x / (w - 1);
  const stops = [
    [255, 59, 59],
    [255, 214, 0],
    [0, 230, 118],
    [0, 176, 255],
    [224, 64, 251],
  ];
  const f = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(f));
  const u = f - i;
  const a = stops[i];
  const b = stops[i + 1];
  return [
    Math.round(a[0] + (b[0] - a[0]) * u),
    Math.round(a[1] + (b[1] - a[1]) * u),
    Math.round(a[2] + (b[2] - a[2]) * u),
  ];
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

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const fillA = alpha[i];
      const outA = dilated[i];
      const o = i * 4;
      if (fillA > 0) {
        const [r, g, b] = fillRgb ?? rainbowAt(x, w);
        rgba[o] = r;
        rgba[o + 1] = g;
        rgba[o + 2] = b;
        rgba[o + 3] = 255;
      } else if (outA > 0) {
        rgba[o] = OUTLINE[0];
        rgba[o + 1] = OUTLINE[1];
        rgba[o + 2] = OUTLINE[2];
        rgba[o + 3] = 200;
      } else {
        rgba[o + 3] = 0;
      }
    }
  }

  const outPath = path.join(outDir, `${id}.png`);
  await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toFile(outPath);
  return outPath;
}

fs.mkdirSync(outDir, { recursive: true });

const { data, info } = await sharp(srcMask)
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });

const baseAlpha = Buffer.alloc(info.width * info.height);
for (let i = 0, p = 0; i < data.length; i += 4, p++) {
  baseAlpha[p] = data[i + 3];
}

for (const v of VARIANTS) {
  const p = await bakeOne(v.id, v.fill, baseAlpha, info.width, info.height);
  console.log("wrote", path.relative(root, p));
}

console.log("done");
