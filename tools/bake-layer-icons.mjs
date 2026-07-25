/**
 * Bake map icons from pale UI sources:
 * - Most: boost original colors (sat/contrast) + dark outline
 * - Special tints: syndicate (red), alpha (dark red), fast travel (cyan)
 * - Collectibles/NPCs: solid vivid fills
 * - Detail icons (bounty, crude oil): original art, sharpened + contrast
 *
 * Sources: incoming/icons-src/*.png → public/icons/*.png
 * Usage: node tools/bake-layer-icons.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(root, "incoming", "icons-src");
const outDir = path.join(root, "public", "icons");

const OUTLINE = [12, 14, 20];
const PAD = 2;
const OUTLINE_RADIUS = 1;
const ALPHA_CUTOFF = 28;

/** Leave as-is (user approved current look). */
const SKIP = new Set(["dungeon", "sealed-realm"]);

/**
 * @typedef {'enhance' | 'tint' | 'solid'} Mode
 * @type {{ file: string, mode: Mode, tint?: number[], sat?: number, contrast?: number, lift?: number, scale?: number, sharpen?: number }[]}
 */
const LAYERS = [
  { file: "fast-travel", mode: "tint", tint: [64, 196, 255], contrast: 1.15 },
  { file: "syndicate-tower", mode: "tint", tint: [230, 48, 48], contrast: 1.2 },
  { file: "alpha-pals", mode: "tint", tint: [140, 22, 28], contrast: 1.3 },
  {
    file: "bounty-targets",
    mode: "enhance",
    sat: 1.35,
    contrast: 1.65,
    lift: 1.15,
    scale: 2,
    sharpen: 1.4,
  },

  { file: "chest", mode: "solid", tint: [255, 152, 0] },
  { file: "skill-fruit", mode: "solid", tint: [0, 230, 118] },
  { file: "note", mode: "solid", tint: [64, 196, 255] },

  { file: "npc", mode: "solid", tint: [224, 64, 251] },
  { file: "merchant", mode: "solid", tint: [255, 64, 129] },
  { file: "pal-merchant", mode: "solid", tint: [255, 64, 129] },

  { file: "ore", mode: "enhance", sat: 1.5, contrast: 1.3, lift: 1.08 },
  { file: "coal", mode: "enhance", sat: 1.25, contrast: 1.35, lift: 1.15 },
  { file: "sulfur", mode: "enhance", sat: 1.45, contrast: 1.25, lift: 1.06 },
  { file: "pure-quartz", mode: "enhance", sat: 1.3, contrast: 1.3, lift: 1.12 },
  { file: "paldium", mode: "enhance", sat: 1.45, contrast: 1.3, lift: 1.08 },
  { file: "soralite", mode: "enhance", sat: 1.45, contrast: 1.3, lift: 1.08 },
  {
    file: "red-berries",
    mode: "enhance",
    sat: 1.5,
    contrast: 1.2,
    lift: 1.08,
    outlineRadius: 0,
  },
  {
    file: "mushrooms",
    mode: "enhance",
    sat: 1.45,
    contrast: 1.2,
    lift: 1.08,
    outlineRadius: 0,
  },
  {
    file: "crude-oil",
    mode: "enhance",
    sat: 1.15,
    contrast: 1.75,
    lift: 1.25,
    scale: 2,
    sharpen: 1.5,
  },
];

function clamp(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function dilateAlpha(alpha, w, h, radius, orthoOnly = false) {
  const out = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let max = 0;
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (orthoOnly) {
            if (Math.abs(dx) + Math.abs(dy) > radius) continue;
          } else if (dx * dx + dy * dy > radius * radius + 0.5) {
            continue;
          }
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

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
        break;
      case g:
        h = ((b - r) / d + 2) / 6;
        break;
      default:
        h = ((r - g) / d + 4) / 6;
        break;
    }
  }
  return [h, s, l];
}

function hslToRgb(h, s, l) {
  if (s === 0) {
    const v = clamp(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    clamp(hue2rgb(p, q, h + 1 / 3) * 255),
    clamp(hue2rgb(p, q, h) * 255),
    clamp(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function enhancePixel(r, g, b, sat, contrast, lift) {
  let [h, s, l] = rgbToHsl(r, g, b);
  s = Math.min(1, s * sat);
  l = Math.min(1, l * lift);
  l = 0.5 + (l - 0.5) * contrast;
  l = Math.max(0.06, Math.min(0.94, l));
  return hslToRgb(h, s, l);
}

function tintPixel(r, g, b, tint, contrast) {
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  let t = 0.35 + 0.65 * lum;
  t = 0.5 + (t - 0.5) * contrast;
  t = Math.max(0.25, Math.min(1, t));
  return [clamp(tint[0] * t), clamp(tint[1] * t), clamp(tint[2] * t)];
}

function solidPixel(r, g, b, tint) {
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const shade = 0.55 + 0.45 * lum;
  return [
    clamp(tint[0] * shade),
    clamp(tint[1] * shade),
    clamp(tint[2] * shade),
  ];
}

/** Unsharp-style pass so hood edges / barrel ridges stay visible. */
function sharpenRgba(data, w, h, amount) {
  if (!amount || amount <= 0) return data;
  const out = Buffer.from(data);
  const at = (x, y, c) => {
    if (x < 0) x = 0;
    if (y < 0) y = 0;
    if (x >= w) x = w - 1;
    if (y >= h) y = h - 1;
    return data[(y * w + x) * 4 + c];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (data[i + 3] < ALPHA_CUTOFF) continue;
      for (let c = 0; c < 3; c++) {
        const center = data[i + c];
        const blur =
          (at(x - 1, y, c) + at(x + 1, y, c) + at(x, y - 1, c) + at(x, y + 1, c)) / 4;
        out[i + c] = clamp(center + (center - blur) * amount);
      }
    }
  }
  return out;
}

async function loadSource(file, scale = 1) {
  const srcPath = path.join(srcDir, `${file}.png`);
  if (!fs.existsSync(srcPath)) throw new Error(`missing ${srcPath}`);
  let pipeline = sharp(srcPath).ensureAlpha();
  if (scale > 1) {
    const meta = await sharp(srcPath).metadata();
    pipeline = pipeline.resize({
      width: (meta.width || 1) * scale,
      height: (meta.height || 1) * scale,
      kernel: sharp.kernel.nearest,
    });
  }
  const { data, info } = await pipeline.raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

function withOutline(fillRgba, fw, fh, opts = {}) {
  const radius = opts.radius ?? OUTLINE_RADIUS;
  const orthoOnly = opts.orthoOnly ?? false;
  const outlineAlpha = opts.outlineAlpha ?? 220;
  const pad = Math.max(PAD, radius + 1);
  const w = fw + pad * 2;
  const h = fh + pad * 2;
  const alpha = Buffer.alloc(w * h);
  const rgb = Buffer.alloc(w * h * 3);
  for (let y = 0; y < fh; y++) {
    for (let x = 0; x < fw; x++) {
      const si = (y * fw + x) * 4;
      const di = (y + pad) * w + (x + pad);
      if (fillRgba[si + 3] >= ALPHA_CUTOFF) {
        alpha[di] = 255;
        rgb[di * 3] = fillRgba[si];
        rgb[di * 3 + 1] = fillRgba[si + 1];
        rgb[di * 3 + 2] = fillRgba[si + 2];
      }
    }
  }
  const dilated = dilateAlpha(alpha, w, h, radius, orthoOnly);
  const out = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (alpha[i] > 0) {
      out[o] = rgb[i * 3];
      out[o + 1] = rgb[i * 3 + 1];
      out[o + 2] = rgb[i * 3 + 2];
      out[o + 3] = 255;
    } else if (dilated[i] > 0) {
      out[o] = OUTLINE[0];
      out[o + 1] = OUTLINE[1];
      out[o + 2] = OUTLINE[2];
      out[o + 3] = outlineAlpha;
    }
  }
  return { rgba: out, w, h };
}

async function bakeLayer(layer) {
  const scale = layer.scale ?? 1;
  let { data, w, h } = await loadSource(layer.file, scale);
  data = sharpenRgba(data, w, h, layer.sharpen ?? 0);

  const sat = layer.sat ?? 1.35;
  const contrast = layer.contrast ?? 1.25;
  const lift = layer.lift ?? 1.05;
  const fill = Buffer.alloc(w * h * 4);

  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    fill[i + 3] = a;
    if (a < ALPHA_CUTOFF) continue;
    let rgb;
    if (layer.mode === "solid") {
      rgb = solidPixel(data[i], data[i + 1], data[i + 2], layer.tint);
    } else if (layer.mode === "tint") {
      rgb = tintPixel(data[i], data[i + 1], data[i + 2], layer.tint, contrast);
    } else {
      rgb = enhancePixel(data[i], data[i + 1], data[i + 2], sat, contrast, lift);
    }
    fill[i] = rgb[0];
    fill[i + 1] = rgb[1];
    fill[i + 2] = rgb[2];
  }
  return withOutline(fill, w, h, {
    radius: layer.outlineRadius ?? OUTLINE_RADIUS,
    orthoOnly: layer.outlineOrtho ?? false,
    outlineAlpha: layer.outlineAlpha ?? 220,
  });
}

async function writePng(file, rgba, w, h) {
  const outPath = path.join(outDir, `${file}.png`);
  await sharp(rgba, { raw: { width: w, height: h, channels: 4 } }).png().toFile(outPath);
  return outPath;
}

if (!fs.existsSync(srcDir)) {
  console.error("Missing", srcDir);
  process.exit(1);
}
fs.mkdirSync(outDir, { recursive: true });

for (const layer of LAYERS) {
  if (SKIP.has(layer.file)) {
    console.log("skip", layer.file);
    continue;
  }
  const baked = await bakeLayer(layer);
  const p = await writePng(layer.file, baked.rgba, baked.w, baked.h);
  console.log("wrote", path.relative(root, p), `(${layer.mode})`);
}
console.log("done");
