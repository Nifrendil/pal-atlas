import { DivIcon } from "leaflet";
import { LAYER_BY_ID } from "./filterCatalog";
import { eggIconIdForName } from "./variants";

const poiCache = new Map<string, DivIcon>();
let pinCached: DivIcon | null = null;

/** layerId `fast_travel` → `/icons/fast-travel.png` when file exists in the set. */
const LAYER_ICONS = new Set([
  "alpha_pals",
  "bounty_targets",
  "chest",
  "coal",
  "crude_oil",
  "dungeon",
  "egg",
  "fast_travel",
  "merchant",
  "mushrooms",
  "note",
  "npc",
  "ore",
  "pal_effigy",
  "pal_merchant",
  "paldium",
  "pure_quartz",
  "red_berries",
  "sealed_realm",
  "skill_fruit",
  "soralite",
  "sulfur",
  "syndicate_tower",
]);

const MAP_ICON_W = 28;
const MAP_ICON_H = 25;

/** POI color value → pre-baked `/icons/effigy/*.png` (outline included). */
const EFFIGY_ICON_BY_COLOR: Record<string, string> = {
  "#2BFF5C": "green",
  "#FFF6C8": "cream",
  "#3D9BFF": "blue",
  "#00F0FF": "cyan",
  "#FF2E2E": "red",
  "#E09945": "brown",
  "#00F0C8": "turquoise",
  "#C77BFF": "purple",
  "#FF6BB5": "pink",
  rainbow: "rainbow",
};

export function layerIconUrl(layerId: string): string | null {
  if (!LAYER_ICONS.has(layerId)) return null;
  return `/icons/${layerId.replace(/_/g, "-")}.png`;
}

export function effigyIconUrl(color?: string): string | null {
  if (!color) return null;
  const id = EFFIGY_ICON_BY_COLOR[color];
  return id ? `/icons/effigy/${id}.png` : null;
}

export function eggIconUrl(poiName?: string): string | null {
  const id = poiName ? eggIconIdForName(poiName) : null;
  return id ? `/icons/egg/${id}.png` : "/icons/egg/any.png";
}

export function poiIcon(
  layerId: string,
  done: boolean,
  color?: string,
  poiName?: string,
): DivIcon {
  const key = `${layerId}:${done ? 1 : 0}:${color ?? ""}:${poiName ?? ""}`;
  const hit = poiCache.get(key);
  if (hit) return hit;

  let url: string | null = null;
  if (layerId === "pal_effigy") url = effigyIconUrl(color);
  else if (layerId === "egg") url = eggIconUrl(poiName);
  if (!url) url = layerIconUrl(layerId);

  const layerColor = LAYER_BY_ID[layerId]?.color ?? "#90caf9";

  let html: string;
  if (url) {
    html = `<div class="poi-icon${done ? " done" : ""}" style="width:${MAP_ICON_W}px;height:${MAP_ICON_H}px">
      <img src="${url}" alt="" width="${MAP_ICON_W}" height="${MAP_ICON_H}" draggable="false" />
      ${done ? '<span class="poi-icon-check">✓</span>' : ""}
    </div>`;
  } else {
    const opacity = done ? 0.45 : 1;
    const check = done ? "✓" : "";
    html = `<div style="
      width:14px;height:14px;border-radius:50%;
      background:${layerColor};opacity:${opacity};
      border:2px solid #0d1117;box-shadow:0 0 0 1px ${layerColor};
      display:flex;align-items:center;justify-content:center;
      font-size:9px;color:#0d1117;font-weight:700;
    ">${check}</div>`;
  }

  const size: [number, number] = url ? [MAP_ICON_W, MAP_ICON_H] : [14, 14];
  const icon = new DivIcon({
    className: "poi-marker",
    html,
    iconSize: size,
    iconAnchor: [size[0] / 2, size[1] / 2],
  });
  poiCache.set(key, icon);
  return icon;
}

export function pinIcon(): DivIcon {
  if (pinCached) return pinCached;
  pinCached = new DivIcon({
    className: "user-pin-marker",
    html: `<div style="
      width:0;height:0;
      border-left:8px solid transparent;
      border-right:8px solid transparent;
      border-bottom:16px solid #ce93d8;
      filter: drop-shadow(0 1px 2px #0008);
    "></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 16],
  });
  return pinCached;
}

let playerCached: DivIcon | null = null;

export function playerIcon(): DivIcon {
  if (playerCached) return playerCached;
  playerCached = new DivIcon({
    className: "player-marker",
    html: `<div class="player-dot"></div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
  return playerCached;
}
