import type { MapCalibration, MapId } from "./types";

/**
 * Palworld 1.0 world → map texture projection.
 * Bounds from DT_WorldMapUIData via palworld-save-pal / palworld-server-manager.
 * Horizontal axis = world +Y, vertical = world X (north = +X → smaller pixel Y).
 */

/** Native map texture size from T_WorldMap / T_TreeMap. */
export const MAP_TEXTURE_SIZE = 8192;

/** Served from public/maps (4096 WebP stretched into 8192 CRS). */
const MAP_URLS: Record<MapId, string> = {
  palpagos: "/maps/palpagos.webp",
  worldtree: "/maps/worldtree.webp",
};

/** In-game map readout (tooltips), not used for pixel placement. */
export const GAME_READOUT = {
  translX: 123930,
  translY: 157935,
  scale: 459,
} as const;

/** Legacy name kept for callers that still speak "paldex". */
export const PALDEX = {
  translX: GAME_READOUT.translX,
  translY: GAME_READOUT.translY,
  scale: GAME_READOUT.scale,
  min: -1000,
  max: 1000,
} as const;

/** Persist key version: ignore pre-bounds calibrations. */
export const CALIBRATION_VERSION = 2;

function baseCal(
  partial: Omit<
    MapCalibration,
    | "offsetX"
    | "offsetY"
    | "marginLeft"
    | "marginTop"
    | "marginRight"
    | "marginBottom"
    | "translX"
    | "translY"
    | "scale"
    | "paldexMin"
    | "paldexMax"
  >,
): MapCalibration {
  return {
    ...partial,
    translX: GAME_READOUT.translX,
    translY: GAME_READOUT.translY,
    scale: GAME_READOUT.scale,
    paldexMin: PALDEX.min,
    paldexMax: PALDEX.max,
    offsetX: 0,
    offsetY: 0,
    marginLeft: 0,
    marginTop: 0,
    marginRight: 0,
    marginBottom: 0,
  };
}

export const DEFAULT_MAPS: Record<MapId, MapCalibration> = {
  palpagos: baseCal({
    id: "palpagos",
    name: "Palpagos Islands",
    image: MAP_URLS.palpagos,
    width: MAP_TEXTURE_SIZE,
    height: MAP_TEXTURE_SIZE,
    worldMinX: -1_099_400,
    worldMaxX: 349_400,
    worldMinY: -724_400,
    worldMaxY: 724_400,
  }),
  worldtree: baseCal({
    id: "worldtree",
    name: "World Tree",
    image: MAP_URLS.worldtree,
    width: MAP_TEXTURE_SIZE,
    height: MAP_TEXTURE_SIZE,
    worldMinX: 347_351.5,
    worldMaxX: 689_148.5,
    worldMinY: -818_197,
    worldMaxY: -476_400,
  }),
};

/** Mutable working copy (fine-tuned in UI, persisted). */
export let MAPS: Record<MapId, MapCalibration> = structuredClone(DEFAULT_MAPS);

export function setMapCalibration(id: MapId, patch: Partial<MapCalibration>) {
  MAPS = {
    ...MAPS,
    [id]: { ...MAPS[id], ...patch, id, image: MAPS[id].image },
  };
  return MAPS[id];
}

export function resetMapCalibration(id: MapId) {
  MAPS = { ...MAPS, [id]: structuredClone(DEFAULT_MAPS[id]) };
  return MAPS[id];
}

export interface MapPoint {
  x: number;
  y: number;
}

function usableSize(cal: MapCalibration): { usableW: number; usableH: number } {
  return {
    usableW: Math.max(1, cal.width - cal.marginLeft - cal.marginRight),
    usableH: Math.max(1, cal.height - cal.marginTop - cal.marginBottom),
  };
}

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

/**
 * World XY → UV on the area texture (u west→east, v north→south / top→bottom).
 * Matches palworld-save-pal `worldToUv`.
 */
export function worldToUv(worldX: number, worldY: number, cal: MapCalibration): MapPoint {
  const spanX = cal.worldMaxX - cal.worldMinX;
  const spanY = cal.worldMaxY - cal.worldMinY;
  const u = (worldY - cal.worldMinY) / spanY;
  const v = 1 - (worldX - cal.worldMinX) / spanX;
  return { x: clamp01(u), y: clamp01(v) };
}

/** UV → image pixels (top-left origin), with optional margins/offsets. */
export function uvToPixel(u: number, v: number, cal: MapCalibration): MapPoint {
  const { usableW, usableH } = usableSize(cal);
  return {
    x: cal.marginLeft + u * usableW + cal.offsetX,
    y: cal.marginTop + v * usableH + cal.offsetY,
  };
}

/**
 * Image pixel (top-left) → Leaflet CRS.Simple point.
 * CRS.Simple has Y increasing upward; PNG/image Y increases downward.
 */
export function imageToLeaflet(pixelX: number, pixelY: number, cal: MapCalibration): MapPoint {
  return { x: pixelX, y: cal.height - pixelY };
}

export function leafletToImage(leafX: number, leafY: number, cal: MapCalibration): MapPoint {
  return { x: leafX, y: cal.height - leafY };
}

export function pixelToUv(pixelX: number, pixelY: number, cal: MapCalibration): MapPoint {
  const { usableW, usableH } = usableSize(cal);
  return {
    x: (pixelX - cal.offsetX - cal.marginLeft) / usableW,
    y: (pixelY - cal.offsetY - cal.marginTop) / usableH,
  };
}

/** Unreal world XY → Leaflet CRS.Simple point (for Marker / Polygon). */
export function worldToMap(worldX: number, worldY: number, cal: MapCalibration): MapPoint {
  const uv = worldToUv(worldX, worldY, cal);
  const img = uvToPixel(uv.x, uv.y, cal);
  return imageToLeaflet(img.x, img.y, cal);
}

/** Leaflet CRS.Simple point → Unreal world XY. */
export function mapToWorld(mapX: number, mapY: number, cal: MapCalibration): { x: number; y: number } {
  const img = leafletToImage(mapX, mapY, cal);
  const uv = pixelToUv(img.x, img.y, cal);
  const spanX = cal.worldMaxX - cal.worldMinX;
  const spanY = cal.worldMaxY - cal.worldMinY;
  return {
    x: cal.worldMinX + (1 - uv.y) * spanX,
    y: cal.worldMinY + uv.x * spanY,
  };
}

/** Sav → in-game map readout numbers (not pixels). */
export function worldToPaldex(
  worldX: number,
  worldY: number,
  cal: MapCalibration = MAPS.palpagos,
): MapPoint {
  return {
    x: (worldY - cal.translY) / cal.scale,
    y: (worldX + cal.translX) / cal.scale,
  };
}

export function paldexToWorld(
  paldexX: number,
  paldexY: number,
  cal: MapCalibration = MAPS.palpagos,
): MapPoint {
  return {
    x: paldexY * cal.scale - cal.translX,
    y: paldexX * cal.scale + cal.translY,
  };
}

/** @deprecated Prefer worldToMap; kept for older call sites. */
export function paldexToPixel(paldexX: number, paldexY: number, cal: MapCalibration): MapPoint {
  const world = paldexToWorld(paldexX, paldexY, cal);
  return worldToMap(world.x, world.y, cal);
}

export function pixelToPaldex(pixelX: number, pixelY: number, cal: MapCalibration): MapPoint {
  const world = mapToWorld(pixelX, pixelY, cal);
  return worldToPaldex(world.x, world.y, cal);
}

export function imageBounds(cal: MapCalibration): [[number, number], [number, number]] {
  // CRS.Simple: [south, west], [north, east]. Y increases upward.
  // Image top row sits at y = height (north).
  return [
    [0, 0],
    [cal.height, cal.width],
  ];
}

export function savToPaldex(x: number, y: number): { x: number; y: number } {
  return worldToPaldex(x, y, DEFAULT_MAPS.palpagos);
}

function inBounds(worldX: number, worldY: number, cal: MapCalibration): boolean {
  return (
    worldX >= cal.worldMinX &&
    worldX <= cal.worldMaxX &&
    worldY >= cal.worldMinY &&
    worldY <= cal.worldMaxY
  );
}

/** World Tree first (game priority), then Palpagos. */
export function guessMapId(worldX: number, worldY: number, _z?: number): MapId {
  if (inBounds(worldX, worldY, DEFAULT_MAPS.worldtree)) return "worldtree";
  if (inBounds(worldX, worldY, DEFAULT_MAPS.palpagos)) return "palpagos";
  return "palpagos";
}

/**
 * Given a known world point that should sit on leaflet click (leafX, leafY),
 * compute offsetX/offsetY (image-space) so worldToMap matches that click.
 */
export function offsetForAnchor(
  worldX: number,
  worldY: number,
  leafX: number,
  leafY: number,
  cal: MapCalibration,
): { offsetX: number; offsetY: number } {
  const without = { ...cal, offsetX: 0, offsetY: 0 };
  const predictedLeaf = worldToMap(worldX, worldY, without);
  const predictedImg = leafletToImage(predictedLeaf.x, predictedLeaf.y, without);
  const clickImg = leafletToImage(leafX, leafY, cal);
  return {
    offsetX: clickImg.x - predictedImg.x,
    offsetY: clickImg.y - predictedImg.y,
  };
}
