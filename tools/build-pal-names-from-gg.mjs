/**
 * Build pal-names.json from palworld.gg/pals HTML (dev code in icon → display name).
 * Usage: node tools/build-pal-names-from-gg.mjs
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LOC = path.join(ROOT, "public", "data", "localization", "pal-names.json");
const CAT = path.join(ROOT, "public", "data", "pal-catalog.json");
const GEN = path.join(ROOT, "src", "lib", "palCatalog.generated.ts");
const CACHE = path.join(ROOT, "incoming", "localization", "_pals-page.html");
const OUT_MAP = path.join(ROOT, "incoming", "localization", "palworld-gg-code-names.json");

function parseHtml(html) {
  /** @type {Map<string, string>} */
  const map = new Map();
  // Prefer alt on icon img
  const reAlt =
    /T_([A-Za-z0-9_]+)_icon_normal\.png[^>]*alt="([^"]+)"|alt="([^"]+)"[^>]*T_([A-Za-z0-9_]+)_icon_normal\.png/g;
  let m;
  while ((m = reAlt.exec(html))) {
    const code = m[1] || m[4];
    const name = (m[2] || m[3] || "").trim();
    if (code && name && !name.toLowerCase().includes("element")) map.set(code, name);
  }
  // Fallback: icon then nearby .name
  const reBlock =
    /T_([A-Za-z0-9_]+)_icon_normal\.png[\s\S]{0,400}?class="name">\s*([^<]+?)\s*<span/g;
  while ((m = reBlock.exec(html))) {
    const code = m[1];
    const name = m[2].replace(/\s+/g, " ").trim();
    if (code && name && !map.has(code)) map.set(code, name);
  }
  return map;
}

async function loadHtml() {
  if (fs.existsSync(CACHE) && fs.statSync(CACHE).size > 100_000) {
    return fs.readFileSync(CACHE, "utf8");
  }
  const res = await fetch("https://palworld.gg/pals", {
    headers: { "User-Agent": "Mozilla/5.0 PalAtlasImport/1.0" },
  });
  const html = await res.text();
  fs.mkdirSync(path.dirname(CACHE), { recursive: true });
  fs.writeFileSync(CACHE, html);
  return html;
}

const html = await loadHtml();
const gg = parseHtml(html);
console.log("gg mappings", gg.size);

const existing = JSON.parse(fs.readFileSync(LOC, "utf8"));
let added = 0;
let updated = 0;
for (const [code, name] of gg) {
  if (!(code in existing)) {
    existing[code] = name;
    added++;
  } else if (existing[code] !== name) {
    // Prefer official display name from gg when different
    existing[code] = name;
    updated++;
  }
}

// Case-insensitive aliases: WindChimes → same as Windchimes
const byLower = new Map();
for (const [k, v] of Object.entries(existing)) {
  byLower.set(k.toLowerCase(), { k, v });
}
for (const [code, name] of gg) {
  const hit = byLower.get(code.toLowerCase());
  if (hit && hit.k !== code && !(code in existing)) {
    existing[code] = name;
    added++;
  }
}

const sorted = Object.fromEntries(
  Object.entries(existing).sort((a, b) => a[0].localeCompare(b[0])),
);
fs.writeFileSync(LOC, JSON.stringify(sorted, null, 2) + "\n");
fs.mkdirSync(path.dirname(OUT_MAP), { recursive: true });
fs.writeFileSync(
  OUT_MAP,
  JSON.stringify(Object.fromEntries([...gg.entries()].sort()), null, 2) + "\n",
);
console.log("pal-names.json total", Object.keys(sorted).length, "added", added, "updated", updated);

function resolve(id, map) {
  let s = String(id || "").replace(/^BOSS_/i, "").replace(/^Boss_/i, "");
  const tryIds = [s];
  const parts = s.split("_");
  while (parts.length > 1) {
    parts.pop();
    tryIds.push(parts.join("_"));
  }
  const lower = new Map([...Object.entries(map)].map(([k, v]) => [k.toLowerCase(), v]));
  for (const key of tryIds) {
    const hit = map[key] ?? lower.get(key.toLowerCase());
    if (!hit) continue;
    if (key !== s) {
      const suffix = s.slice(key.length).replace(/^_/, "");
      const known = {
        Dark: "Noct",
        Ice: "Cryst",
        Fire: "Ignis",
        Water: "Aqua",
        Electric: "Lux",
        Ground: "Terra",
        Grass: "Botan",
        Gold: "Gild",
        Thunder: "Lux",
        Neutral: "",
        Flower: "Floral",
      };
      const pretty = known[suffix];
      if (pretty === "") return hit;
      if (pretty) return `${hit} ${pretty}`;
      if (suffix && !hit.toLowerCase().includes(suffix.toLowerCase())) {
        return `${hit} ${suffix}`;
      }
    }
    return hit;
  }
  return null;
}

const catalog = JSON.parse(fs.readFileSync(CAT, "utf8"));
let changed = 0;
const stillBad = [];
for (const row of catalog) {
  const next = resolve(row.internalId, sorted) || resolve(row.id, sorted);
  if (next && next !== row.label) {
    row.label = next;
    changed++;
  }
  const looksDev =
    /[A-Z][a-z]+[A-Z]/.test(row.label) ||
    row.label.includes("_") ||
    /\b(Girl|Boy|Cat|Dog|Bird|Dragon|Ghost|Rabbit|Horse|Turtle|Golem|Fairy|Doll|Fox|Seal|Snail|Ostrich|Puppy|Minotaur|Anglerfish|Narwhal|Manta|Pomeranian|Lizard|Chimes|Clione|Clown|Cactus|Candle|Berry|Blueberry|Dandelion|Fluffy|Feather|Golden|Grass|Ice|Elec|Cube|Brown|Black|Bad|Hood|Grim|Plant)\b/.test(
      row.label,
    );
  const official = gg.get(row.internalId) || gg.get(row.id);
  if (official && row.label !== official) stillBad.push(`${row.id} => ${row.label} (gg:${official})`);
  else if (!official && looksDev) stillBad.push(`${row.id} => ${row.label}`);
}

fs.writeFileSync(CAT, JSON.stringify(catalog, null, 2) + "\n");

const lines = [
  "// Auto-generated by tools/build-pal-names-from-gg.mjs. Do not edit by hand.",
  "export type PalCatalogEntry = { id: string; label: string; internalId: string };",
  "export const PAL_CATALOG: PalCatalogEntry[] = " + JSON.stringify(catalog, null, 2) + ";",
  "",
];
fs.writeFileSync(GEN, lines.join("\n"));
console.log("catalog labels updated", changed, "/", catalog.length);
console.log("suspicious remaining", stillBad.length);
stillBad.slice(0, 80).forEach((s) => console.log(" ", s));
