import { buildPalNamesJson } from "./lib/names.mjs";

const result = buildPalNamesJson();
console.log(`[ok] ${result.count} pal names → ${result.dest}`);
