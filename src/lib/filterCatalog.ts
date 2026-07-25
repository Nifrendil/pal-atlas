import type { LayerDef, LayerGroup } from "./types";
import { GENERATED_PAL_LAYERS } from "./palCatalog.generated";

/** Expected counts from community map UI (placeholder until PAK JSON lands). */
export const LAYER_GROUPS: { id: LayerGroup; label: string }[] = [
  { id: "locations", label: "Locations" },
  { id: "collectibles", label: "Collectibles" },
  { id: "npcs", label: "NPCs" },
  { id: "materials", label: "Materials" },
  { id: "pals", label: "Pals Locations" },
];

const loc = (
  id: string,
  label: string,
  expectedCount: number,
  color: string,
): LayerDef => ({
  id,
  group: "locations",
  label,
  kind: "pin",
  expectedCount,
  color,
});

const col = (
  id: string,
  label: string,
  expectedCount: number,
  color: string,
): LayerDef => ({
  id,
  group: "collectibles",
  label,
  kind: "pin",
  expectedCount,
  color,
});

const npc = (
  id: string,
  label: string,
  expectedCount: number,
  color: string,
): LayerDef => ({
  id,
  group: "npcs",
  label,
  kind: "pin",
  expectedCount,
  color,
});

const mat = (
  id: string,
  label: string,
  expectedCount: number,
  color: string,
): LayerDef => ({
  id,
  group: "materials",
  label,
  kind: "pin",
  expectedCount,
  color,
});

const pal = (id: string, label: string, expectedCount?: number): LayerDef => ({
  id,
  group: "pals",
  label,
  kind: "zone",
  expectedCount,
  color: "#81c784",
});

export const PIN_LAYERS: LayerDef[] = [
  loc("fast_travel", "Fast Travel", 170, "#4fc3f7"),
  loc("syndicate_tower", "Syndicate Tower", 13, "#ef5350"),
  loc("alpha_pals", "Alpha Pals", 72, "#ab47bc"),
  loc("dungeon", "Dungeon", 157, "#8d6e63"),
  loc("sealed_realm", "Sealed Realm", 18, "#7e57c2"),
  loc("bounty_targets", "Bounty Targets", 32, "#ff7043"),

  col("pal_effigy", "Pal Effigy", 407, "#ffca28"),
  col("chest", "Chest", 1610, "#ffa726"),
  col("egg", "Egg", 1816, "#fff176"),
  col("skill_fruit", "Skill Fruit", 43, "#66bb6a"),
  col("note", "Note", 27, "#90caf9"),

  npc("npc", "NPC", 151, "#ce93d8"),
  npc("merchant", "Merchant", 13, "#f48fb1"),
  npc("pal_merchant", "Pal Merchant", 6, "#f06292"),

  mat("ore", "Ore", 1405, "#a1887f"),
  mat("coal", "Coal", 525, "#616161"),
  mat("sulfur", "Sulfur", 261, "#ffee58"),
  mat("pure_quartz", "Pure Quartz", 502, "#e0e0e0"),
  mat("paldium", "Paldium", 1173, "#42a5f5"),
  mat("soralite", "Soralite", 271, "#26a69a"),
  mat("red_berries", "Red Berries", 1939, "#e53935"),
  mat("mushrooms", "Mushrooms", 315, "#ef5350"),
  mat("crude_oil", "Crude Oil", 185, "#37474f"),
];

/** Pal spawn layers from DT import (internal IDs, pretty labels). */
export const PAL_LAYERS: LayerDef[] = GENERATED_PAL_LAYERS.map((p) =>
  pal(p.id, p.label, p.count),
);

export const ALL_LAYERS: LayerDef[] = [...PIN_LAYERS, ...PAL_LAYERS];

export const LAYER_BY_ID: Record<string, LayerDef> = Object.fromEntries(
  ALL_LAYERS.map((l) => [l.id, l]),
);

/** Sensible defaults so the map is not empty but not flooded. */
export const DEFAULT_ENABLED_LAYERS: string[] = [
  "fast_travel",
  "syndicate_tower",
  "alpha_pals",
];

export function layersForGroup(group: LayerGroup): LayerDef[] {
  return ALL_LAYERS.filter((l) => l.group === group);
}
