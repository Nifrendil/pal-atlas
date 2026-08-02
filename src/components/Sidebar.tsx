import { useMemo, useState } from "react";
import type {
  LayerDef,
  LayerGroup,
  MapId,
  PlayerPosition,
  ProgressFilter,
  UserPin,
} from "../lib/types";
import { LAYER_GROUPS, layersForGroup } from "../lib/filterCatalog";
import { eggIconUrl, effigyIconUrl, layerIconUrl } from "../lib/icons";
import { MAPS } from "../lib/coords";
import { VARIANT_LAYERS } from "../lib/variants";

export type VariantFilterMap = Record<string, Set<string>>;

interface SidebarProps {
  mapId: MapId;
  onMapChange: (id: MapId) => void;
  enabledLayers: Set<string>;
  onToggleLayer: (id: string) => void;
  layerCounts: Record<string, number>;
  /** Per-layer set of enabled POI names (variants). Missing key = all. */
  variantFilters: VariantFilterMap;
  onToggleVariant: (layerId: string, variantName: string) => void;
  /** variant name → count on current map */
  variantCounts: Record<string, Record<string, number>>;
  progressFilter: ProgressFilter;
  onProgressFilter: (f: ProgressFilter) => void;
  liveEnabled: boolean;
  onLiveEnabled: (v: boolean) => void;
  liveError: string | null;
  lastUpdate: number | null;
  player: PlayerPosition | null;
  pins: UserPin[];
  onRemovePin: (id: string) => void;
  doneCount: number;
  totalVisible: number;
  /** Total checked markers (all maps / layers), for reset. */
  checkedTotal: number;
  onResetProgress: () => void;
  collapsed: boolean;
  onCollapsed: (v: boolean) => void;
  /** Save sync (Steam world → progress) */
  saveAccounts: { steamId: string; path: string }[];
  saveWorlds: {
    worldId: string;
    worldName: string | null;
    hostPlayerName: string | null;
    hostPlayerLevel: number | null;
    inGameDay: number | null;
    hasLevelSav: boolean;
    hasPlayers: boolean;
    lastWriteMs: number | null;
  }[];
  saveSteamId: string;
  saveWorldId: string;
  onSaveSteamId: (id: string) => void;
  onSaveWorldId: (id: string) => void;
  onSaveRefresh: () => void;
  onSaveSync: () => void;
  saveLoading: boolean;
  saveSyncing: boolean;
  saveError: string | null;
  saveStatus: string | null;
  /** Xbox Game Pass probe (presence only; sync not implemented). */
  saveXbox: { path: string; present: boolean; hasContent: boolean } | null;
  children?: React.ReactNode;
}

function variantIconUrl(layerId: string, variantName: string): string | null {
  if (layerId === "pal_effigy") {
    const byName: Record<string, string> = {
      "Lifmunk Effigy": "#2BFF5C",
      "Lamball Effigy": "#FFF6C8",
      "Pengullet Effigy": "#3D9BFF",
      "Munchill Effigy": "#00F0FF",
      "Rooby Effigy": "#FF2E2E",
      "Herbil Effigy": "#E09945",
      "Tanzee Effigy": "#00F0C8",
      "Depresso Effigy": "#C77BFF",
      "Cattiva Effigy": "#FF6BB5",
      "Lunaris Effigy": "rainbow",
      "Relaxaurus Effigy": "rainbow",
      "Yakumo Effigy": "rainbow",
    };
    return effigyIconUrl(byName[variantName]) ?? "/icons/effigy/green.png";
  }
  if (layerId === "egg") return eggIconUrl(variantName);
  return layerIconUrl(layerId);
}

function LayerButton({
  layer,
  active,
  count,
  onToggle,
  variants,
  variantFilter,
  onToggleVariant,
}: {
  layer: LayerDef;
  active: boolean;
  count: number;
  onToggle: () => void;
  variants: { name: string; count: number }[];
  variantFilter: Set<string> | undefined;
  onToggleVariant: (variantName: string) => void;
}) {
  const hasVariants = VARIANT_LAYERS.has(layer.id) && variants.length > 0;

  const iconUrl =
    layer.id === "pal_effigy"
      ? "/icons/effigy/green.png"
      : layer.id === "egg"
        ? "/icons/egg/any.png"
        : layerIconUrl(layer.id);

  return (
    <div className={`layer-block${hasVariants ? " wide" : ""}`}>
      <button
        type="button"
        className={`layer-btn ${active ? "on" : ""}`}
        onClick={onToggle}
        title={layer.label}
      >
        {iconUrl ? (
          <img
            className="layer-icon"
            src={iconUrl}
            alt=""
            width={18}
            height={16}
            draggable={false}
          />
        ) : (
          <span className="layer-dot" style={{ background: layer.color }} />
        )}
        <span className="layer-label">{layer.label}</span>
        {hasVariants && active && <span className="layer-chev">▾</span>}
        <span className="layer-count">{count}</span>
      </button>

      {hasVariants && active && (
        <div className="layer-variants">
          {variants.map((v) => {
            const on = !variantFilter || variantFilter.has(v.name);
            const vIcon = variantIconUrl(layer.id, v.name);
            return (
              <button
                key={v.name}
                type="button"
                className={`layer-variant-btn ${on ? "on" : ""}`}
                onClick={() => onToggleVariant(v.name)}
                title={v.name}
              >
                {vIcon ? (
                  <img
                    className="layer-icon"
                    src={vIcon}
                    alt=""
                    width={16}
                    height={14}
                    draggable={false}
                  />
                ) : (
                  <span className="layer-dot" style={{ background: layer.color }} />
                )}
                <span className="layer-label">{v.name}</span>
                <span className="layer-count">{v.count}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LayerGrid({
  group,
  enabledLayers,
  layerCounts,
  onToggleLayer,
  search,
  variantFilters,
  variantCounts,
  onToggleVariant,
}: {
  group: LayerGroup;
  enabledLayers: Set<string>;
  layerCounts: Record<string, number>;
  onToggleLayer: (id: string) => void;
  search: string;
  variantFilters: VariantFilterMap;
  variantCounts: Record<string, Record<string, number>>;
  onToggleVariant: (layerId: string, variantName: string) => void;
}) {
  const layers = useMemo(() => {
    const all = layersForGroup(group).filter(
      (l) => (layerCounts[l.id] ?? 0) > 0,
    );
    const q = search.trim().toLowerCase();
    if (!q) return all;
    return all.filter((l) => l.label.toLowerCase().includes(q));
  }, [group, search, layerCounts]);

  if (layers.length === 0) {
    return (
      <p className="hint tight">
        {search.trim() ? "No matches" : "Nothing on this map"}
      </p>
    );
  }

  return (
    <div className="layer-grid">
      {layers.map((layer) => {
        const counts = variantCounts[layer.id] ?? {};
        const variants = Object.entries(counts)
          .map(([name, c]) => ({ name, count: c }))
          .sort((a, b) => {
            // Egg (Any) first, then by count
            if (a.name === "Egg (Any)") return -1;
            if (b.name === "Egg (Any)") return 1;
            return b.count - a.count || a.name.localeCompare(b.name);
          });
        return (
          <LayerButton
            key={layer.id}
            layer={layer}
            active={enabledLayers.has(layer.id)}
            count={layerCounts[layer.id] ?? 0}
            onToggle={() => onToggleLayer(layer.id)}
            variants={variants}
            variantFilter={variantFilters[layer.id]}
            onToggleVariant={(name) => onToggleVariant(layer.id, name)}
          />
        );
      })}
    </div>
  );
}

export function Sidebar(props: SidebarProps) {
  const {
    mapId,
    onMapChange,
    enabledLayers,
    onToggleLayer,
    layerCounts,
    variantFilters,
    onToggleVariant,
    variantCounts,
    progressFilter,
    onProgressFilter,
    liveEnabled,
    onLiveEnabled,
    liveError,
    lastUpdate,
    player,
    pins,
    onRemovePin,
    doneCount,
    totalVisible,
    checkedTotal,
    onResetProgress,
    collapsed,
    onCollapsed,
    saveAccounts,
    saveWorlds,
    saveSteamId,
    saveWorldId,
    onSaveSteamId,
    onSaveWorldId,
    onSaveRefresh,
    onSaveSync,
    saveLoading,
    saveSyncing,
    saveError,
    saveStatus,
    saveXbox,
    children,
  } = props;

  const [palSearch, setPalSearch] = useState("");
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    locations: true,
    collectibles: false,
    npcs: false,
    materials: false,
    pals: false,
  });

  const visibleGroups = useMemo(() => {
    return LAYER_GROUPS.filter((g) =>
      layersForGroup(g.id).some((l) => (layerCounts[l.id] ?? 0) > 0),
    );
  }, [layerCounts]);

  const toggleGroup = (id: string) =>
    setOpenGroups((prev) => ({ ...prev, [id]: !prev[id] }));

  if (collapsed) {
    return (
      <aside className="sidebar sidebar-collapsed" aria-label="Menu collapsed">
        <button
          type="button"
          className="sidebar-rail-btn"
          onClick={() => onCollapsed(false)}
          title="Open menu"
          aria-label="Open menu"
        >
          ▸
        </button>
      </aside>
    );
  }

  return (
    <aside className="sidebar">
      <header className="sidebar-header">
        <div className="sidebar-header-row">
          <div>
            <h1>Pal Atlas</h1>
            <p className="tagline">Dev: Ryexha · Co-Dev: JenAri</p>
          </div>
          <button
            type="button"
            className="sidebar-toggle"
            onClick={() => onCollapsed(true)}
            title="Collapse menu"
            aria-label="Collapse menu"
          >
            ◂
          </button>
        </div>
        <div className="map-tabs">
          {(Object.keys(MAPS) as MapId[]).map((id) => (
            <button
              key={id}
              type="button"
              className={mapId === id ? "active" : ""}
              onClick={() => onMapChange(id)}
            >
              {MAPS[id].name}
            </button>
          ))}
        </div>
      </header>

      <section className="panel">
        <h2>Live position</h2>
        <label className="check-row">
          <input
            type="checkbox"
            checked={liveEnabled}
            onChange={(e) => onLiveEnabled(e.target.checked)}
          />
          Show player on the map
        </label>
        {liveError && <p className="error">{liveError}</p>}
        {player && (
          <p className="hint tight mono">
            X {player.x.toFixed(0)} · Y {player.y.toFixed(0)} · Z {player.z.toFixed(0)}
            {lastUpdate != null && (
              <>
                <br />
                Update {new Date(lastUpdate).toLocaleTimeString()}
              </>
            )}
          </p>
        )}
      </section>

      <section className="panel">
        <h2>World save</h2>
        <p className="hint tight">
          Read-only sync from Steam saves. Marks Fast Travel (and more when mapped).
        </p>
        {saveAccounts.length > 1 && (
          <label className="field-row">
            <span>Steam ID</span>
            <select
              value={saveSteamId}
              onChange={(e) => onSaveSteamId(e.target.value)}
              disabled={saveLoading || saveSyncing}
            >
              {saveAccounts.map((a) => (
                <option key={a.steamId} value={a.steamId}>
                  {a.steamId}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field-row">
          <span>World</span>
          <select
            value={saveWorldId}
            onChange={(e) => onSaveWorldId(e.target.value)}
            disabled={saveLoading || saveSyncing || saveWorlds.length === 0}
          >
            {saveWorlds.length === 0 && <option value="">No worlds found</option>}
            {saveWorlds.map((w) => {
              const label =
                w.worldName ||
                `${w.worldId.slice(0, 8)}…${w.hasLevelSav ? "" : " (client)"}`;
              const meta = [
                w.hostPlayerName,
                w.hostPlayerLevel != null ? `Lv${w.hostPlayerLevel}` : null,
                w.inGameDay != null ? `Day ${w.inGameDay}` : null,
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <option key={w.worldId} value={w.worldId}>
                  {meta ? `${label} (${meta})` : label}
                </option>
              );
            })}
          </select>
        </label>
        <div className="btn-row">
          <button
            type="button"
            className="btn"
            onClick={onSaveRefresh}
            disabled={saveLoading || saveSyncing}
          >
            Refresh
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={onSaveSync}
            disabled={!saveWorldId || saveLoading || saveSyncing}
          >
            {saveSyncing ? "Syncing…" : "Sync from save"}
          </button>
        </div>
        {saveError && <p className="error">{saveError}</p>}
        {saveStatus && <p className="hint tight">{saveStatus}</p>}
        {saveXbox?.present && (
          <p className="hint tight">
            Xbox Game Pass folder found
            {saveXbox.hasContent ? " (has data)" : ""}
            . Sync for Xbox/WGS is not implemented yet.
          </p>
        )}
      </section>

      <section className="panel">
        <h2>Progress</h2>
        <div className="seg">
          {(["all", "open", "done"] as ProgressFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              className={progressFilter === f ? "active" : ""}
              onClick={() => onProgressFilter(f)}
            >
              {f === "all" ? "All" : f === "open" ? "Open" : "Done"}
            </button>
          ))}
        </div>
        <p className="hint">
          Checked (visible): {doneCount}/{totalVisible}
          {checkedTotal > 0 && checkedTotal !== doneCount
            ? ` · total ${checkedTotal}`
            : ""}
        </p>
        <div className="btn-row">
          <button
            type="button"
            className="btn danger"
            disabled={checkedTotal === 0}
            onClick={() => {
              if (
                !window.confirm(
                  `Reset all ${checkedTotal} checked marker${checkedTotal === 1 ? "" : "s"}?`,
                )
              ) {
                return;
              }
              onResetProgress();
            }}
          >
            Reset all checks
          </button>
        </div>
        <p className="hint tight">
          Markers: 1× click = info, 2× click or double-click = check off.
          <br />
          Custom pin: double right-click on the map.
        </p>
        {pins.length > 0 && (
          <ul className="poi-list compact">
            {pins.map((p) => (
              <li key={p.id}>
                <span className="poi-main static">{p.name}</span>
                <button type="button" className="poi-check" onClick={() => onRemovePin(p.id)}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel filters-panel">
        <h2>Marker</h2>

        {visibleGroups
          .filter((g) => g.id !== "pals")
          .map((g) => (
          <div key={g.id} className="filter-group">
            <button
              type="button"
              className="filter-group-head"
              onClick={() => toggleGroup(g.id)}
            >
              <span>{g.label.toUpperCase()}</span>
              <span className="chev">{openGroups[g.id] ? "▾" : "▸"}</span>
            </button>
            {openGroups[g.id] && (
              <LayerGrid
                group={g.id}
                enabledLayers={enabledLayers}
                layerCounts={layerCounts}
                onToggleLayer={onToggleLayer}
                search=""
                variantFilters={variantFilters}
                variantCounts={variantCounts}
                onToggleVariant={onToggleVariant}
              />
            )}
          </div>
        ))}

        {visibleGroups.some((g) => g.id === "pals") && (
        <div className="filter-group">
          <button
            type="button"
            className="filter-group-head"
            onClick={() => toggleGroup("pals")}
          >
            <span>PALS LOCATIONS</span>
            <span className="chev">{openGroups.pals ? "▾" : "▸"}</span>
          </button>
          {openGroups.pals && (
            <>
              <p className="hint tight">
                Spawn zones on the current map. Search filters the list.
              </p>
              <input
                className="search"
                placeholder="Search for Pal"
                value={palSearch}
                onChange={(e) => setPalSearch(e.target.value)}
              />
              <LayerGrid
                group="pals"
                enabledLayers={enabledLayers}
                layerCounts={layerCounts}
                onToggleLayer={onToggleLayer}
                search={palSearch}
                variantFilters={variantFilters}
                variantCounts={variantCounts}
                onToggleVariant={onToggleVariant}
              />
            </>
          )}
        </div>
        )}
      </section>

      {children}
    </aside>
  );
}
