import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { PlayerPosition } from "../lib/types";

const POLL_MS = 750;

export function useLivePlayer(enabled: boolean) {
  const [position, setPosition] = useState<PlayerPosition | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdate, setLastUpdate] = useState<number | null>(null);
  const timer = useRef<number | null>(null);

  const poll = useCallback(async () => {
    try {
      const pos = await invoke<PlayerPosition>("read_live_position");
      setPosition(pos);
      setError(null);
      setLastUpdate(pos.updatedMs ?? Date.now());
    } catch (e) {
      setError(String(e));
      // keep last good position briefly so the marker does not flicker
    }
  }, []);

  useEffect(() => {
    if (!enabled) {
      if (timer.current != null) window.clearInterval(timer.current);
      timer.current = null;
      setPosition(null);
      setError(null);
      setLastUpdate(null);
      void invoke("clear_live_memory_cache").catch(() => {});
      return;
    }

    void poll();
    timer.current = window.setInterval(() => {
      void poll();
    }, POLL_MS);

    return () => {
      if (timer.current != null) window.clearInterval(timer.current);
      timer.current = null;
    };
  }, [enabled, poll]);

  return { position, error, lastUpdate, reload: poll };
}
