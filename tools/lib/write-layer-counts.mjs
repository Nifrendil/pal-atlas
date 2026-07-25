/**
 * Build compact per-map layer counts from pois + spawn-zones.
 * Used by the sidebar so lists/counters work without loading all spawn zones.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const outData = path.join(root, "public", "data");

/**
 * @param {string} [dataDir]
 */
export function writeLayerCounts(dataDir = outData) {
  const poisPath = path.join(dataDir, "pois.json");
  const zonesPath = path.join(dataDir, "spawn-zones.json");
  /** @type {Record<string, Record<string, number>>} */
  const byMap = { palpagos: {}, worldtree: {} };

  if (fs.existsSync(poisPath)) {
    const pois = JSON.parse(fs.readFileSync(poisPath, "utf8"));
    for (const p of pois) {
      const m = byMap[p.mapId];
      if (!m || !p.layerId) continue;
      m[p.layerId] = (m[p.layerId] ?? 0) + 1;
    }
  }

  if (fs.existsSync(zonesPath)) {
    const zones = JSON.parse(fs.readFileSync(zonesPath, "utf8"));
    for (const z of zones) {
      const m = byMap[z.mapId];
      if (!m || !z.layerId) continue;
      m[z.layerId] = (m[z.layerId] ?? 0) + 1;
    }
  }

  const outPath = path.join(dataDir, "layer-counts.json");
  fs.writeFileSync(outPath, JSON.stringify(byMap) + "\n");
  return {
    outPath,
    palpagos: Object.keys(byMap.palpagos).length,
    worldtree: Object.keys(byMap.worldtree).length,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = writeLayerCounts();
  console.log("[ok] layer-counts", r);
}
