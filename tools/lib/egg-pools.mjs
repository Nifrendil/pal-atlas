/**
 * Egg pool classification from spawner lottery weights (primary element).
 * Restricted = firmly 1–2 egg shells; everything else = Any.
 */
export const EGG_POOL_BY_SPAWNER = {
  // Mt. Obsidian style: almost only Scorching, occasional Dragon (Relaxaurus etc.)
  volcanic_grade_01: {
    variant: "Egg (Scorching / Dragon)",
    color: "#FF4D2E",
    icon: "scorching-dragon",
    notes: "Pool: Scorching + Dragon",
  },
  // High glacier pool: Frozen + Dark dominate
  glacier_grade_02: {
    variant: "Egg (Frozen / Dark)",
    color: "#7B8CFF",
    icon: "frozen-dark",
    notes: "Pool: Frozen + Dark",
  },
  // High grass / cold-fire mix
  grass_grade_04: {
    variant: "Egg (Frozen / Scorching)",
    color: "#FF8A65",
    icon: "frozen-scorching",
    notes: "Pool: Frozen + Scorching",
  },
};

export const EGG_ANY = {
  variant: "Egg (Any)",
  color: "#F0E6A8",
  icon: "any",
  notes: "Pool: any element",
};

/** Parse actor id → `volcanic_grade_01` */
export function eggSpawnerKey(actor) {
  const m = /palegg_([A-Za-z0-9]+)_grade_(\d+)/i.exec(actor);
  if (!m) return null;
  return `${m[1]}_grade_${String(Number(m[2])).padStart(2, "0")}`;
}

export function eggPoolForActor(actor) {
  const key = eggSpawnerKey(actor);
  if (!key) return EGG_ANY;
  return EGG_POOL_BY_SPAWNER[key] || EGG_ANY;
}
