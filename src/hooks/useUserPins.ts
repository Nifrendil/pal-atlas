import { useCallback, useEffect, useState } from "react";
import { getStore } from "../lib/store";
import type { MapId, UserPin } from "../lib/types";

const STORE_FILE = "user-pins.json";
const KEY = "pins:local";

export function useUserPins() {
  const [pins, setPins] = useState<UserPin[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const store = await getStore(STORE_FILE);
        const saved = (await store.get<UserPin[]>(KEY)) ?? [];
        if (!cancelled) setPins(saved);
      } catch {
        const raw = localStorage.getItem(KEY);
        if (!cancelled) setPins(raw ? JSON.parse(raw) : []);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persist = useCallback(async (next: UserPin[]) => {
    try {
      const store = await getStore(STORE_FILE);
      await store.set(KEY, next);
      await store.save();
    } catch {
      localStorage.setItem(KEY, JSON.stringify(next));
    }
  }, []);

  const addPin = useCallback(
    (pin: Omit<UserPin, "id" | "createdAt">) => {
      const next: UserPin = {
        ...pin,
        id: `pin-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        createdAt: Date.now(),
      };
      setPins((prev) => {
        const list = [...prev, next];
        void persist(list);
        return list;
      });
      return next;
    },
    [persist],
  );

  const removePin = useCallback(
    (id: string) => {
      setPins((prev) => {
        const list = prev.filter((p) => p.id !== id);
        void persist(list);
        return list;
      });
    },
    [persist],
  );

  const pinsForMap = useCallback(
    (mapId: MapId) => pins.filter((p) => p.mapId === mapId),
    [pins],
  );

  return { pins, addPin, removePin, pinsForMap };
}
