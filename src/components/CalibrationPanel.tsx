import type { MapCalibration, MapId } from "../lib/types";
import { useState } from "react";

interface CalibrationPanelProps {
  mapId: MapId;
  cal: MapCalibration;
  calibrateMode: boolean;
  onCalibrateMode: (v: boolean) => void;
  onPatch: (patch: Partial<MapCalibration>) => void;
  onReset: () => void;
  lastClick: { x: number; y: number; worldX: number; worldY: number } | null;
}

function Num({
  label,
  value,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  step?: number;
  onChange: (n: number) => void;
}) {
  return (
    <label className="calib-field">
      <span>{label}</span>
      <input
        type="number"
        value={Number.isFinite(value) ? value : 0}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  );
}

export function CalibrationPanel({
  mapId,
  cal,
  calibrateMode,
  onCalibrateMode,
  onPatch,
  onReset,
  lastClick,
}: CalibrationPanelProps) {
  const [open, setOpen] = useState(false);

  return (
    <section className="panel calib-panel">
      <button
        type="button"
        className="disclosure-head"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>Advanced calibration</span>
        <span className="chev">{open ? "▾" : "▸"}</span>
      </button>

      {open && (
        <div className="disclosure-body">
          <p className="hint tight">
            Only needed if markers look offset. Base stays DT_WorldMapUIData ({mapId}).
          </p>

          <label className="check-row">
            <input
              type="checkbox"
              checked={calibrateMode}
              onChange={(e) => onCalibrateMode(e.target.checked)}
            />
            Click calibration (set anchor)
          </label>

          {calibrateMode && (
            <p className="hint">
              1) Place a pin at a known location.
              <br />
              2) Enable click calibration and click the same spot on the map.
              <br />
              Offset is calculated from the anchor pin.
            </p>
          )}

          <div className="calib-grid">
            <Num label="Offset X" value={cal.offsetX} step={1} onChange={(n) => onPatch({ offsetX: n })} />
            <Num label="Offset Y" value={cal.offsetY} step={1} onChange={(n) => onPatch({ offsetY: n })} />
            <Num label="Margin L" value={cal.marginLeft} step={1} onChange={(n) => onPatch({ marginLeft: n })} />
            <Num label="Margin T" value={cal.marginTop} step={1} onChange={(n) => onPatch({ marginTop: n })} />
            <Num label="Margin R" value={cal.marginRight} step={1} onChange={(n) => onPatch({ marginRight: n })} />
            <Num label="Margin B" value={cal.marginBottom} step={1} onChange={(n) => onPatch({ marginBottom: n })} />
          </div>

          <div className="row">
            <button type="button" onClick={onReset}>
              Reset
            </button>
          </div>

          {lastClick && (
            <p className="hint">
              Last click px ({lastClick.x.toFixed(1)}, {lastClick.y.toFixed(1)}) to world (
              {lastClick.worldX.toFixed(0)}, {lastClick.worldY.toFixed(0)})
            </p>
          )}
        </div>
      )}
    </section>
  );
}
