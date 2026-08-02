import { useCallback, useEffect, useState } from "react";
import { getStore } from "../lib/store";

const STORE_FILE = "progress.json";
const KEY = "progress:local";

export function useProgress() {
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const store = await getStore(STORE_FILE);
        const saved = (await store.get<string[]>(KEY)) ?? [];
        if (!cancelled) {
          setChecked(new Set(saved));
          setReady(true);
        }
      } catch {
        const raw = localStorage.getItem(KEY);
        const saved: string[] = raw ? JSON.parse(raw) : [];
        if (!cancelled) {
          setChecked(new Set(saved));
          setReady(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const persist = useCallback(async (next: Set<string>) => {
    const arr = [...next];
    try {
      const store = await getStore(STORE_FILE);
      await store.set(KEY, arr);
      await store.save();
    } catch {
      localStorage.setItem(KEY, JSON.stringify(arr));
    }
  }, []);

  const toggle = useCallback(
    (poiId: string) => {
      setChecked((prev) => {
        const next = new Set(prev);
        if (next.has(poiId)) next.delete(poiId);
        else next.add(poiId);
        void persist(next);
        return next;
      });
    },
    [persist],
  );

  const mergeChecked = useCallback(
    (poiIds: string[]) => {
      if (poiIds.length === 0) return 0;
      let added = 0;
      setChecked((prev) => {
        const next = new Set(prev);
        added = 0;
        for (const id of poiIds) {
          if (!next.has(id)) {
            next.add(id);
            added += 1;
          }
        }
        if (added > 0) void persist(next);
        return added > 0 ? next : prev;
      });
      return added;
    },
    [persist],
  );

  const clearAll = useCallback(() => {
    setChecked((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      void persist(next);
      return next;
    });
  }, [persist]);

  const isChecked = useCallback((poiId: string) => checked.has(poiId), [checked]);

  return { checked, toggle, mergeChecked, clearAll, isChecked, ready };
}
