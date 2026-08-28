import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MapView } from "./components/MapView";
import { Sidebar } from "./components/Sidebar";
import { CalibrationPanel } from "./components/CalibrationPanel";
import { useProgress } from "./hooks/useProgress";
import { useUserPins } from "./hooks/useUserPins";
import { useCalibration } from "./hooks/useCalibration";
import { useLivePlayer } from "./hooks/useLivePlayer";
import {
  mapFastTravelGuidsToPoiIds,
  mapInstanceGuidsToPoiIds,
  mapTowerBossFlagsToPoiIds,
  mapAlphaDefeatFlagsToPoiIds,
  filterPoiIdsNearAnchors,
  useSaveSync,
  type FastTravelGuidEntry,
} from "./hooks/useSaveSync";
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

  const { checked, toggle, mergeChecked, clearAll, isChecked } = useProgress();
  const { addPin, removePin, pinsForMap } = useUserPins();
  const {
    position: player,
    error: liveError,
    lastUpdate,
  } = useLivePlayer(liveEnabled);
  const saveSync = useSaveSync();
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [ftGuidCatalog, setFtGuidCatalog] = useState<
    Record<string, FastTravelGuidEntry>
  >({});
  const [relicGuidCatalog, setRelicGuidCatalog] = useState<
    Record<string, { poiId?: string }>
  >({});

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      fetch("/data/fast-travel-guids.json").then((r) => (r.ok ? r.json() : {})),
      fetch("/data/relic-instance-guids.json").then((r) =>
        r.ok ? r.json() : {},
      ),
    ])
      .then(([ft, relics]) => {
        if (cancelled) return;
        setFtGuidCatalog(ft ?? {});
        setRelicGuidCatalog(relics ?? {});
      })
      .catch(() => {
        if (cancelled) return;
        setFtGuidCatalog({});
        setRelicGuidCatalog({});
      });
    return () => {
      cancelled = true;
    };
  }, []);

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

  const handleSaveSync = useCallback(async () => {
    setSaveStatus(null);
    const result = await saveSync.runSync();
    if (!result) return;

    const ft = mapFastTravelGuidsToPoiIds(
      result.fastTravelGuids,
      ftGuidCatalog,
      pois,
    );
    const unlockedFtPois = pois.filter(
      (p) => p.layerId === "fast_travel" && ft.poiIds.includes(p.id),
    );

    const relicMapped = mapInstanceGuidsToPoiIds(
      result.relicInstanceGuids,
      pois,
      "pal_effigy",
      relicGuidCatalog,
    );
    // Only trust collectibles near unlocked Fast Travel (blocks far false positives).
    const relicFilter = filterPoiIdsNearAnchors(
      relicMapped,
      pois,
      unlockedFtPois,
    );
    const relics = relicFilter.kept;

    const noteMapped = mapInstanceGuidsToPoiIds(result.noteIds, pois, "note");
    const noteFilter = filterPoiIdsNearAnchors(
      noteMapped,
      pois,
      unlockedFtPois,
    );
    const notes = noteFilter.kept;

    const towers = mapTowerBossFlagsToPoiIds(result.towerBossFlags, pois);
    const alphaMapped = mapAlphaDefeatFlagsToPoiIds(
      result.alphaDefeatFlags ?? [],
      pois,
    );
    const alphaFilter = filterPoiIdsNearAnchors(
      alphaMapped,
      pois,
      unlockedFtPois,
    );
    const alphas = alphaFilter.kept;

    const allIds = [
      ...new Set([...ft.poiIds, ...relics, ...notes, ...towers, ...alphas]),
    ];
    const added = mergeChecked(allIds);
    const relicUnknown = Math.max(
      0,
      result.relicInstanceGuids.length - relicMapped.length,
    );
    const relicFar = relicFilter.skipped.length;
    const alphaFar = alphaFilter.skipped.length;
    const alphaUnknown = Math.max(
      0,
      (result.alphaDefeatFlags?.length ?? 0) - alphaMapped.length,
    );

    const bits = [
      `FT ${ft.matched}/${result.fastTravelGuids.length}`,
      result.relicInstanceGuids.length
        ? `Effigy ${relics.length}/${result.relicInstanceGuids.length}${
            relicUnknown || relicFar
              ? ` (${[
                  relicUnknown ? `${relicUnknown} unknown id` : null,
                  relicFar ? `${relicFar} outside FT area` : null,
                ]
                  .filter(Boolean)
                  .join(", ")})`
              : ""
          }`
        : null,
      notes.length ? `Notes ${notes.length}` : null,
      towers.length ? `Towers ${towers.length}` : null,
      (result.alphaDefeatFlags?.length ?? 0) > 0
        ? `Alpha ${alphas.length}/${result.alphaDefeatFlags.length}${
            alphaUnknown || alphaFar
              ? ` (${[
                  alphaUnknown ? `${alphaUnknown} unknown spawner` : null,
                  alphaFar ? `${alphaFar} outside FT area` : null,
                ]
                  .filter(Boolean)
                  .join(", ")})`
              : ""
          }`
        : null,
      result.relicPossessNum != null
        ? `Inventory ${result.relicPossessNum}`
        : null,
      `+${added} marked`,
    ].filter(Boolean);
    setSaveStatus(
      `${result.worldName ?? result.worldId.slice(0, 8)}: ${bits.join(" · ")}`,
    );
  }, [saveSync, ftGuidCatalog, relicGuidCatalog, pois, mergeChecked]);

   const autoSaveSyncRef = useRef(handleSaveSync);
const lastSaveStampRef = useRef<number | null>(null);
const autoSyncBusyRef = useRef(false);

useEffect(() => {
  autoSaveSyncRef.current = handleSaveSync;
}, [handleSaveSync]);

useEffect(() => {
  if (!saveSync.steamId || !saveSync.worldId) {
    lastSaveStampRef.current = null;
    return;
  }

  let cancelled = false;

  const checkSave = async () => {
    if (cancelled || autoSyncBusyRef.current) return;

    const stamp = await saveSync.getWorldSaveStamp();

    if (cancelled || stamp == null) return;

    if (lastSaveStampRef.current === null) {
      lastSaveStampRef.current = stamp;

      autoSyncBusyRef.current = true;
      try {
        await autoSaveSyncRef.current();
      } finally {
        autoSyncBusyRef.current = false;
      }

      return;
    }

    if (stamp === lastSaveStampRef.current) return;

    lastSaveStampRef.current = stamp;

    autoSyncBusyRef.current = true;
    try {
      await autoSaveSyncRef.current();
    } finally {
      autoSyncBusyRef.current = false;
    }
  };

  void checkSave();

  const timer = window.setInterval(() => {
    void checkSave();
  }, 2500);

  return () => {
    cancelled = true;
    window.clearInterval(timer);
  };
}, [
  saveSync.steamId,
  saveSync.worldId,
  saveSync.getWorldSaveStamp,
]);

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
        checkedTotal={checked.size}
        onResetProgress={clearAll}
        collapsed={sidebarCollapsed}
        onCollapsed={setCollapsed}
        saveAccounts={saveSync.accounts}
        saveWorlds={saveSync.worlds}
        saveSteamId={saveSync.steamId}
        saveWorldId={saveSync.worldId}
        onSaveSteamId={saveSync.selectSteam}
        onSaveWorldId={saveSync.selectWorld}
        onSaveRefresh={saveSync.refreshAccounts}
        onSaveSync={() => {
          void handleSaveSync();
        }}
        saveLoading={saveSync.loading}
        saveSyncing={saveSync.syncing}
        saveError={saveSync.error}
        saveStatus={saveStatus}
        saveXbox={saveSync.xbox}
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
