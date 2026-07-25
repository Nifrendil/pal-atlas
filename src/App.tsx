import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapView } from "./components/MapView";
import { Sidebar } from "./components/Sidebar";
import { CalibrationPanel } from "./components/CalibrationPanel";
import { useProgress } from "./hooks/useProgress";
import { useUserPins } from "./hooks/useUserPins";
import { useCalibration } from "./hooks/useCalibration";
import { useLivePlayer } from "./hooks/useLivePlayer";
import { mapToWorld, offsetForAnchor, MAPS, guessMapId } from "./lib/coords";
import { DEFAULT_ENABLED_LAYERS, LAYER_BY_ID } from "./lib/filterCatalog";
import { parseJsonAsync } from "./lib/parseJsonWorker";
import { VARIANT_LAYERS } from "./lib/variants";
import type { MapId, Poi, ProgressFilter, SpawnZone } from "./lib/types";
import "./App.css";

function App() {
  const [mapId, setMapId] = useState<MapId>("palpagos");
  const [pois, setPois] = useState<Poi[]>([]);
  const [zones, setZones] = useState<SpawnZone[]>([]);
  const [countsByMap, setCountsByMap] = useState<
    Partial<Record<MapId, Record<string, number>>>
  >({});
  const [enabledLayers, setEnabledLayers] = useState<Set<string>>(
    () => new Set(DEFAULT_ENABLED_LAYERS),
  );
  const [variantFilters, setVariantFilters] = useState<Record<string, Set<string>>>(
    {},
  );
  const [progressFilter, setProgressFilter] = useState<ProgressFilter>("all");
  const [liveEnabled, setLiveEnabled] = useState(false);
  const [calibrateMode, setCalibrateMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem("ui:sidebarCollapsed") === "1";
    } catch {
      return false;
    }
  });
  const [focusPoiId] = useState<string | null>(null);
  const [calibVersion, setCalibVersion] = useState(0);
  const [lastClick, setLastClick] = useState<{
    x: number;
    y: number;
    worldX: number;
    worldY: number;
  } | null>(null);
  const zonesLoaded = useRef(false);

  const bumpCalib = useCallback(() => setCalibVersion((v) => v + 1), []);
  const { cal, patch, reset } = useCalibration(mapId, bumpCalib);

  const { toggle, isChecked } = useProgress();
  const { addPin, removePin, pinsForMap } = useUserPins();
  const {
    position: player,
    error: liveError,
    lastUpdate,
  } = useLivePlayer(liveEnabled);

  useEffect(() => {
    if (!player || !liveEnabled) return;
    const hint = guessMapId(player.x, player.y, player.z);
    setMapId((prev) => (prev === hint ? prev : hint));
  }, [player?.x, player?.y, player?.z, liveEnabled]);

  const needsSpawnZones = useMemo(
    () => [...enabledLayers].some((id) => LAYER_BY_ID[id]?.group === "pals"),
    [enabledLayers],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // Let Leaflet start decoding the map texture before heavy JSON work.
      await new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      );
      const [poisRes, countsRes] = await Promise.all([
        fetch("/data/pois.json"),
        fetch("/data/layer-counts.json"),
      ]);
      const poisText = await poisRes.text();
      const data = await parseJsonAsync<Poi[]>(poisText);
      if (!cancelled) setPois(Array.isArray(data) ? data : []);
      if (countsRes.ok) {
        const counts = (await countsRes.json()) as Partial<
          Record<MapId, Record<string, number>>
        >;
        if (!cancelled) setCountsByMap(counts ?? {});
      }
    })().catch(console.error);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!needsSpawnZones || zonesLoaded.current) return;
    zonesLoaded.current = true;
    let cancelled = false;
    (async () => {
      await new Promise<void>((r) =>
        requestAnimationFrame(() => requestAnimationFrame(() => r())),
      );
      const res = await fetch("/data/spawn-zones.json");
      const text = await res.text();
      const data = await parseJsonAsync<SpawnZone[]>(text);
      if (!cancelled) setZones(Array.isArray(data) ? data : []);
    })().catch(() => {
      zonesLoaded.current = false;
      if (!cancelled) setZones([]);
    });
    return () => {
      cancelled = true;
    };
  }, [needsSpawnZones]);

  const mapPins = useMemo(() => pinsForMap(mapId), [pinsForMap, mapId]);

  const layerCounts = useMemo(() => {
    // Prefer precomputed per-map counts so pals show before spawn-zones load.
    const preset = countsByMap[mapId];
    if (preset && Object.keys(preset).length > 0) return preset;

    const counts: Record<string, number> = {};
    for (const p of pois) {
      if (p.mapId !== mapId) continue;
      counts[p.layerId] = (counts[p.layerId] ?? 0) + 1;
    }
    for (const z of zones) {
      if (z.mapId !== mapId) continue;
      counts[z.layerId] = (counts[z.layerId] ?? 0) + 1;
    }
    return counts;
  }, [countsByMap, pois, zones, mapId]);

  const variantCounts = useMemo(() => {
    const out: Record<string, Record<string, number>> = {};
    for (const p of pois) {
      if (p.mapId !== mapId) continue;
      if (!VARIANT_LAYERS.has(p.layerId)) continue;
      if (!out[p.layerId]) out[p.layerId] = {};
      out[p.layerId][p.name] = (out[p.layerId][p.name] ?? 0) + 1;
    }
    return out;
  }, [pois, mapId]);

  const filteredPois = useMemo(() => {
    return pois.filter((p) => {
      if (p.mapId !== mapId) return false;
      if (!enabledLayers.has(p.layerId)) return false;
      if (VARIANT_LAYERS.has(p.layerId)) {
        const vf = variantFilters[p.layerId];
        if (vf && !vf.has(p.name)) return false;
      }
      const done = isChecked(p.id);
      if (progressFilter === "open" && done) return false;
      if (progressFilter === "done" && !done) return false;
      return true;
    });
  }, [pois, mapId, enabledLayers, variantFilters, progressFilter, isChecked]);

  const filteredZones = useMemo(() => {
    if (!needsSpawnZones) return [];
    return zones.filter((z) => z.mapId === mapId && enabledLayers.has(z.layerId));
  }, [zones, mapId, enabledLayers, needsSpawnZones]);

  const toggleLayer = useCallback(
    (id: string) => {
      setEnabledLayers((prev) => {
        const next = new Set(prev);
        if (next.has(id)) {
          next.delete(id);
          if (VARIANT_LAYERS.has(id)) {
            setVariantFilters((vf) => {
              const copy = { ...vf };
              delete copy[id];
              return copy;
            });
          }
        } else {
          next.add(id);
          if (VARIANT_LAYERS.has(id)) {
            const names = Object.keys(variantCounts[id] ?? {});
            setVariantFilters((vf) => ({
              ...vf,
              [id]: new Set(names),
            }));
          }
        }
        return next;
      });
    },
    [variantCounts],
  );

  const toggleVariant = useCallback((layerId: string, variantName: string) => {
    setVariantFilters((prev) => {
      const current =
        prev[layerId] ?? new Set(Object.keys(variantCounts[layerId] ?? {}));
      const next = new Set(current);
      if (next.has(variantName)) next.delete(variantName);
      else next.add(variantName);
      return { ...prev, [layerId]: next };
    });
    setEnabledLayers((prev) => {
      if (prev.has(layerId)) return prev;
      const next = new Set(prev);
      next.add(layerId);
      return next;
    });
  }, [variantCounts]);

  // If a variant layer was enabled before counts existed, fill all variants once.
  useEffect(() => {
    setVariantFilters((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const id of VARIANT_LAYERS) {
        if (!enabledLayers.has(id)) continue;
        const names = Object.keys(variantCounts[id] ?? {});
        if (!names.length) continue;
        if (!next[id]) {
          next[id] = new Set(names);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [variantCounts, enabledLayers]);

  const handleAddPin = useCallback(
    (x: number, y: number) => {
      const name = window.prompt("Pin name", "My pin");
      if (!name) return;
      addPin({ name, mapId, x, y });
    },
    [addPin, mapId],
  );

  /** Click-calibrate against the newest user pin on this map (optional). */
  const handleCalibrateClick = useCallback(
    (pixelX: number, pixelY: number) => {
      const current = MAPS[mapId];
      const worldFromClick = mapToWorld(pixelX, pixelY, current);
      setLastClick({
        x: pixelX,
        y: pixelY,
        worldX: worldFromClick.x,
        worldY: worldFromClick.y,
      });

      if (!mapPins.length) {
        window.alert(
          "No pin to use as anchor. Place a pin at a known location first, then try click calibration again.",
        );
        return;
      }
      const newest = [...mapPins].sort((a, b) => b.createdAt - a.createdAt)[0];
      const { offsetX, offsetY } = offsetForAnchor(
        newest.x,
        newest.y,
        pixelX,
        pixelY,
        current,
      );
      patch({ offsetX, offsetY });
      setCalibrateMode(false);
    },
    [mapId, mapPins, patch],
  );

  const doneCount = filteredPois.filter((p) => isChecked(p.id)).length;

  const setCollapsed = useCallback((v: boolean) => {
    setSidebarCollapsed(v);
    try {
      localStorage.setItem("ui:sidebarCollapsed", v ? "1" : "0");
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <div className={`app ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}>
      <Sidebar
        mapId={mapId}
        onMapChange={setMapId}
        enabledLayers={enabledLayers}
        onToggleLayer={toggleLayer}
        layerCounts={layerCounts}
        variantFilters={variantFilters}
        onToggleVariant={toggleVariant}
        variantCounts={variantCounts}
        progressFilter={progressFilter}
        onProgressFilter={setProgressFilter}
        liveEnabled={liveEnabled}
        onLiveEnabled={setLiveEnabled}
        liveError={liveError}
        lastUpdate={lastUpdate}
        player={player}
        pins={mapPins}
        onRemovePin={removePin}
        doneCount={doneCount}
        totalVisible={filteredPois.length}
        collapsed={sidebarCollapsed}
        onCollapsed={setCollapsed}
      >
        <CalibrationPanel
          mapId={mapId}
          cal={cal}
          calibrateMode={calibrateMode}
          onCalibrateMode={(v) => {
            setCalibrateMode(v);
          }}
          onPatch={patch}
          onReset={reset}
          lastClick={lastClick}
        />
      </Sidebar>
      <main className="map-pane">
        <MapView
          mapId={mapId}
          cal={cal}
          calibVersion={calibVersion}
          pois={filteredPois}
          zones={filteredZones}
          pins={mapPins}
          isChecked={isChecked}
          onToggle={toggle}
          onRemovePin={removePin}
          player={player}
          calibrateMode={calibrateMode}
          onAddPin={handleAddPin}
          onCalibrateClick={handleCalibrateClick}
          focusPoiId={focusPoiId}
          layoutTick={sidebarCollapsed ? 1 : 0}
        />
      </main>
    </div>
  );
}

export default App;
