/** Layers that expose per-name variant dropdowns in Collectibles. */
export const VARIANT_LAYERS = new Set(["pal_effigy", "egg"]);

/** Egg display name → baked icon id */
export const EGG_VARIANT_ICONS: Record<string, string> = {
  "Egg (Any)": "any",
  "Egg (Scorching / Dragon)": "scorching-dragon",
  "Egg (Frozen / Dark)": "frozen-dark",
  "Egg (Frozen / Scorching)": "frozen-scorching",
};

export function eggIconIdForName(name: string): string | null {
  return EGG_VARIANT_ICONS[name] ?? null;
}
