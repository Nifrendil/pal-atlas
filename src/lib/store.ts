import { Store } from "@tauri-apps/plugin-store";

/** One Store instance per file; avoids repeated disk open/parse on every save. */
const cache = new Map<string, Promise<Store>>();

export function getStore(file: string): Promise<Store> {
  let pending = cache.get(file);
  if (!pending) {
    pending = Store.load(file);
    cache.set(file, pending);
  }
  return pending;
}
