import { useEffect, useRef, useState } from "react";
import {
  MapContainer,
  ImageOverlay,
  Marker,
  Popup,
  Polygon,
  useMap,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { worldToMap, mapToWorld, imageBounds } from "../lib/coords";
import { poiIcon, pinIcon, playerIcon } from "../lib/icons";
import { LAYER_BY_ID } from "../lib/filterCatalog";
import type { MapCalibration, MapId, Poi, PlayerPosition, SpawnZone, UserPin } from "../lib/types";

const SECOND_CLICK_MS = 280;
const DOUBLE_RIGHT_MS = 450;
const ZONE_CIRCLE_SEGMENTS = 10;

function zoneWorldRing(zone: SpawnZone): [number, number][] {
  if (zone.polygon && zone.polygon.length >= 3) return zone.polygon;
  const cx = zone.x ?? 0;
  const cy = zone.y ?? 0;
  const r = zone.radius ?? 15000;
  const ring: [number, number][] = [];
  for (let i = 0; i < ZONE_CIRCLE_SEGMENTS; i++) {
    const a = (i / ZONE_CIRCLE_SEGMENTS) * Math.PI * 2;
    ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  ring.push(ring[0]);
  return ring;
}

function FitBounds({ cal }: { cal: MapCalibration }) {
  const map = useMap();
  useEffect(() => {
    const image = L.latLngBounds(imageBounds(cal));
    // Slight pad so fitBounds padding still works; viscosity locks free infinity-pan.
    map.setMaxBounds(image.pad(0.02));
    map.options.maxBoundsViscosity = 1;
    map.fitBounds(image, { padding: [12, 12], animate: false });
  }, [map, cal.width, cal.height]);
  return null;
}

/** Leaflet must remeasure after the sidebar collapses/expands. */
function InvalidateOnResize({ tick }: { tick: number }) {
  const map = useMap();
  useEffect(() => {
    const id = window.setTimeout(() => {
      map.invalidateSize({ animate: false });
    }, 220);
    return () => window.clearTimeout(id);
  }, [map, tick]);
  return null;
}

function FocusPoi({
  pois,
  focusPoiId,
  cal,
}: {
  pois: Poi[];
  focusPoiId: string | null;
  cal: MapCalibration;
}) {
  const map = useMap();
  useEffect(() => {
    if (!focusPoiId) return;
    const poi = pois.find((p) => p.id === focusPoiId);
    if (!poi) return;
    const pt = worldToMap(poi.x, poi.y, cal);
    map.flyTo([pt.y, pt.x], Math.max(map.getZoom(), 1), { duration: 0.6 });
  }, [focusPoiId, pois, map, cal]);
  return null;
}

function MapClickHandler({
  cal,
  calibrateMode,
  onAddPin,
  onCalibrateClick,
}: {
  cal: MapCalibration;
  calibrateMode: boolean;
  onAddPin: (worldX: number, worldY: number) => void;
  onCalibrateClick: (pixelX: number, pixelY: number) => void;
}) {
  const lastRight = useRef(0);

  useMapEvents({
    click(e) {
      if (!calibrateMode) return;
      onCalibrateClick(e.latlng.lng, e.latlng.lat);
    },
    contextmenu(e) {
      const oe = e.originalEvent;
      oe.preventDefault();
      oe.stopPropagation();
      if (calibrateMode) return;

      const now = Date.now();
      if (now - lastRight.current <= DOUBLE_RIGHT_MS) {
        lastRight.current = 0;
        const world = mapToWorld(e.latlng.lng, e.latlng.lat, cal);
        onAddPin(world.x, world.y);
      } else {
        lastRight.current = now;
      }
    },
  });
  return null;
}

function MapStatus({ url }: { url: string }) {
  const [status, setStatus] = useState<"loading" | "slow" | "ok" | "error">("loading");

  useEffect(() => {
    setStatus("loading");
    const img = new Image();
    let settled = false;
    const slowTimer = window.setTimeout(() => {
      if (!settled) setStatus("slow");
    }, 4000);
    img.onload = () => {
      settled = true;
      window.clearTimeout(slowTimer);
      setStatus("ok");
    };
    img.onerror = () => {
      settled = true;
      window.clearTimeout(slowTimer);
      setStatus("error");
    };
    img.src = url;
    return () => {
      window.clearTimeout(slowTimer);
      img.onload = null;
      img.onerror = null;
    };
  }, [url]);

  if (status === "ok") return null;
  return (
    <div className="map-status">
      {status === "error"
        ? `Map failed to load: ${url}`
        : status === "slow"
          ? "Map still loading (large texture)…"
          : "Loading map…"}
    </div>
  );
}

function PoiMarker({
  poi,
  cal,
  done,
  dimmed,
  calibrateMode,
  active,
  onActivate,
  onToggle,
}: {
  poi: Poi;
  cal: MapCalibration;
  done: boolean;
  dimmed: boolean;
  calibrateMode: boolean;
  active: boolean;
  onActivate: (id: string | null) => void;
  onToggle: (id: string) => void;
}) {
  const pt = worldToMap(poi.x, poi.y, cal);
  const layerLabel = LAYER_BY_ID[poi.layerId]?.label ?? poi.layerId;
  const pendingToggle = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pendingToggle.current != null) window.clearTimeout(pendingToggle.current);
    };
  }, []);

  const clearPending = () => {
    if (pendingToggle.current != null) {
      window.clearTimeout(pendingToggle.current);
      pendingToggle.current = null;
    }
  };

  return (
    <Marker
      position={[pt.y, pt.x]}
      icon={poiIcon(poi.layerId, done, poi.color, poi.name)}
      opacity={dimmed ? 0.35 : 1}
      eventHandlers={{
        click: () => {
          if (calibrateMode) return;
          if (!active) {
            clearPending();
            onActivate(poi.id);
            return;
          }
          // Already open: wait so a double-click does not toggle twice.
          clearPending();
          pendingToggle.current = window.setTimeout(() => {
            pendingToggle.current = null;
            onToggle(poi.id);
          }, SECOND_CLICK_MS);
        },
        dblclick: (e) => {
          L.DomEvent.stop(e);
          if (calibrateMode) return;
          clearPending();
          onActivate(poi.id);
          onToggle(poi.id);
        },
        popupclose: () => {
          clearPending();
          if (active) onActivate(null);
        },
      }}
    >
      <Popup>
        <strong>{poi.name}</strong>
        <div className="popup-meta">{layerLabel}</div>
        <div className="popup-notes">
          World {poi.x.toFixed(0)}, {poi.y.toFixed(0)}
        </div>
        {poi.notes && <div className="popup-notes">{poi.notes}</div>}
        <p className="hint tight">Click again or double-click to check off</p>
        <button type="button" className="popup-btn" onClick={() => onToggle(poi.id)}>
          {done ? "Mark as open" : "Mark as found"}
        </button>
      </Popup>
    </Marker>
  );
}

interface MapViewProps {
  mapId: MapId;
  cal: MapCalibration;
  calibVersion: number;
  pois: Poi[];
  zones: SpawnZone[];
  pins: UserPin[];
  isChecked: (id: string) => boolean;
  onToggle: (id: string) => void;
  onRemovePin: (id: string) => void;
  player: PlayerPosition | null;
  calibrateMode: boolean;
  onAddPin: (worldX: number, worldY: number) => void;
  onCalibrateClick: (pixelX: number, pixelY: number) => void;
  focusPoiId: string | null;
  layoutTick?: number;
}

export function MapView({
  mapId,
  cal,
  calibVersion,
  pois,
  zones,
  pins,
  isChecked,
  onToggle,
  onRemovePin,
  player,
  calibrateMode,
  onAddPin,
  onCalibrateClick,
  focusPoiId,
  layoutTick = 0,
}: MapViewProps) {
  const bounds = imageBounds(cal);
  const maxBounds = L.latLngBounds(bounds).pad(0.02);
  void calibVersion;
  const [activePoiId, setActivePoiId] = useState<string | null>(null);

  const playerPoint =
    player && (player.mapHint === "worldtree" ? "worldtree" : "palpagos") === mapId
      ? worldToMap(player.x, player.y, cal)
      : null;

  return (
    <div
      className={`map-wrap ${calibrateMode ? "calibrating" : ""}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <MapStatus url={cal.image} />
      <MapContainer
        key={mapId}
        crs={L.CRS.Simple}
        center={[cal.height / 2, cal.width / 2]}
        zoom={-2}
        minZoom={-5}
        maxZoom={2}
        maxBounds={maxBounds}
        maxBoundsViscosity={1}
        attributionControl={false}
        className="map-root"
        style={{
          height: "100%",
          width: "100%",
          background: "#0a1620",
          cursor: calibrateMode ? "crosshair" : undefined,
        }}
      >
        <ImageOverlay url={cal.image} bounds={bounds} opacity={1} zIndex={1} />
        <FitBounds cal={cal} />
        <InvalidateOnResize tick={layoutTick} />
        <FocusPoi pois={pois} focusPoiId={focusPoiId} cal={cal} />
        <MapClickHandler
          cal={cal}
          calibrateMode={calibrateMode}
          onAddPin={onAddPin}
          onCalibrateClick={onCalibrateClick}
        />

        {zones.map((zone) => {
          const color = LAYER_BY_ID[zone.layerId]?.color ?? "#81c784";
          const latlngs = zoneWorldRing(zone).map(([wx, wy]) => {
            const pt = worldToMap(wx, wy, cal);
            return [pt.y, pt.x] as [number, number];
          });
          if (latlngs.length < 3) return null;
          return (
            <Polygon
              key={zone.id}
              positions={latlngs}
              pathOptions={{
                color,
                weight: 2,
                fillColor: color,
                fillOpacity: 0.22,
              }}
            >
              <Popup>
                <strong>{zone.name}</strong>
                <div className="popup-meta">Spawn zone</div>
              </Popup>
            </Polygon>
          );
        })}

        {pois.map((poi) => (
          <PoiMarker
            key={poi.id}
            poi={poi}
            cal={cal}
            done={isChecked(poi.id)}
            dimmed={!!focusPoiId && focusPoiId !== poi.id}
            calibrateMode={calibrateMode}
            active={activePoiId === poi.id}
            onActivate={setActivePoiId}
            onToggle={onToggle}
          />
        ))}

        {pins.map((pin) => {
          const pt = worldToMap(pin.x, pin.y, cal);
          return (
            <Marker key={pin.id} position={[pt.y, pt.x]} icon={pinIcon()}>
              <Popup>
                <strong>{pin.name}</strong>
                {pin.note && <div className="popup-notes">{pin.note}</div>}
                <button
                  type="button"
                  className="popup-btn danger"
                  onClick={() => onRemovePin(pin.id)}
                >
                  Remove pin
                </button>
              </Popup>
            </Marker>
          );
        })}

        {playerPoint && player && (
          <Marker
            position={[playerPoint.y, playerPoint.x]}
            icon={playerIcon()}
            zIndexOffset={1000}
          >
            <Popup>
              <strong>Player (live)</strong>
              <div className="popup-meta">
                X {player.x.toFixed(0)} / Y {player.y.toFixed(0)} / Z {player.z.toFixed(0)}
              </div>
            </Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  );
}
