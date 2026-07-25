import { useEffect, useState } from "react";
import { getStore } from "../lib/store";
import type { MapCalibration, MapId } from "../lib/types";
import {
  CALIBRATION_VERSION,
  DEFAULT_MAPS,
  MAPS,
  resetMapCalibration,
  setMapCalibration,
} from "../lib/coords";

const STORE_FILE = "calibration.json";

type CalibPatch = Partial<
  Pick<
    MapCalibration,
    | "offsetX"
    | "offsetY"
    | "marginLeft"
    | "marginTop"
    | "marginRight"
    | "marginBottom"
  >
> & { version?: number };

function storeKey(id: MapId) {
  return `cal:v${CALIBRATION_VERSION}:${id}`;
}

export function useCalibration(mapId: MapId, onChange: () => void) {
  const [ready, setReady] = useState(false);
  const [cal, setCal] = useState<MapCalibration>(MAPS[mapId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let touched = false;
      try {
        const store = await getStore(STORE_FILE);
        for (const id of Object.keys(DEFAULT_MAPS) as MapId[]) {
          const saved = await store.get<CalibPatch>(storeKey(id));
          if (saved && saved.version === CALIBRATION_VERSION) {
            const { version: _v, ...patch } = saved;
            setMapCalibration(id, patch);
            touched = true;
          }
        }
      } catch {
        for (const id of Object.keys(DEFAULT_MAPS) as MapId[]) {
          const raw = localStorage.getItem(storeKey(id));
          if (!raw) continue;
          const saved = JSON.parse(raw) as CalibPatch;
          if (saved.version === CALIBRATION_VERSION) {
            const { version: _v, ...patch } = saved;
            setMapCalibration(id, patch);
            touched = true;
          }
        }
      }
      if (!cancelled) {
        setCal({ ...MAPS[mapId] });
        setReady(true);
        if (touched) onChange();
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setCal({ ...MAPS[mapId] });
  }, [mapId]);

  const persist = async (id: MapId, next: MapCalibration) => {
    const patch: CalibPatch = {
      version: CALIBRATION_VERSION,
      offsetX: next.offsetX,
      offsetY: next.offsetY,
      marginLeft: next.marginLeft,
      marginTop: next.marginTop,
      marginRight: next.marginRight,
      marginBottom: next.marginBottom,
    };
    try {
      const store = await getStore(STORE_FILE);
      await store.set(storeKey(id), patch);
      await store.save();
    } catch {
      localStorage.setItem(storeKey(id), JSON.stringify(patch));
    }
  };

  const patch = (partial: CalibPatch) => {
    const next = setMapCalibration(mapId, partial);
    setCal({ ...next });
    void persist(mapId, next);
    onChange();
  };

  const reset = () => {
    const next = resetMapCalibration(mapId);
    setCal({ ...next });
    void persist(mapId, next);
    onChange();
  };

  return { cal, ready, patch, reset };
}
