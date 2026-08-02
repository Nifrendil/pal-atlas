export type MapId = "palpagos" | "worldtree";

export type LayerGroup =
  | "locations"
  | "collectibles"
  | "npcs"
  | "materials"
  | "pals";

export type LayerKind = "pin" | "zone";

export interface LayerDef {
  id: string;
  group: LayerGroup;
  label: string;
  kind: LayerKind;
  /** Expected marker count from community maps until real data is loaded. */
  expectedCount?: number;
  color: string;
}

export interface MapCalibration {
  id: MapId;
  name: string;
  image: string;
  width: number;
  height: number;
  worldMinX: number;
  worldMaxX: number;
  worldMinY: number;
  worldMaxY: number;
  zHintMin?: number;
  /** palworld-coord / DT_WorldMapUIData */
  translX: number;
  translY: number;
  scale: number;
  paldexMin: number;
  paldexMax: number;
  /** Fine-tune after base transform (pixels). */
  offsetX: number;
  offsetY: number;
  /** Crop if texture has empty margins around the playable map. */
  marginLeft: number;
  marginTop: number;
  marginRight: number;
  marginBottom: number;
}

/** Fixed world pin (Locations / Collectibles / NPCs / Materials). */
export interface Poi {
  id: string;
  name: string;
  /** Matches LayerDef.id e.g. fast_travel, ore, chest */
  layerId: string;
  mapId: MapId;
  x: number;
  y: number;
  z?: number;
  notes?: string;
  /** Optional marker tint (e.g. effigy aura color, or `rainbow`). */
  color?: string;
  /** Fast travel table id (FTPoint* / WorldTree_*), from import */
  ftId?: string;
  /** Save RecordData instance GUID when known (effigies / notes) */
  instanceGuid?: string;
  /** Syndicate tower boss enum from import */
  bossType?: string;
}

/** Pal spawn area as polygon or circle in Unreal world XY. */
export interface SpawnZone {
  id: string;
  /** Matches pal_* LayerDef.id */
  layerId: string;
  name: string;
  mapId: MapId;
  /** Ring of [worldX, worldY]. Optional when x/y/radius are set. */
  polygon?: [number, number][];
  /** Compact circle form (preferred for large imports). */
  x?: number;
  y?: number;
  radius?: number;
}

export interface UserPin {
  id: string;
  name: string;
  mapId: MapId;
  x: number;
  y: number;
  note?: string;
  createdAt: number;
}

export interface PlayerPosition {
  x: number;
  y: number;
  z: number;
  sourceFile: string;
  playerId?: string | null;
  mapHint: string;
  /** "memory" live GWorld chain */
  source?: string;
  updatedMs?: number | null;
}

export type ProgressFilter = "all" | "open" | "done";

/** @deprecated use layer colors from LAYER_BY_ID */
export const CATEGORY_COLORS: Record<string, string> = {
  fast_travel: "#4fc3f7",
  syndicate_tower: "#ef5350",
  custom: "#ce93d8",
};
