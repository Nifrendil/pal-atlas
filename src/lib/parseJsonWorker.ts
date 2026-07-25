/** Parse large JSON off the main thread so Leaflet can paint the map image. */
export function parseJsonAsync<T>(text: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("../workers/parseJson.worker.ts", import.meta.url), {
      type: "module",
    });
    const fail = (err: unknown) => {
      worker.terminate();
      reject(err instanceof Error ? err : new Error(String(err)));
    };
    worker.onmessage = (event: MessageEvent<{ ok: true; data: T } | { ok: false; error: string }>) => {
      worker.terminate();
      if (event.data.ok) resolve(event.data.data);
      else reject(new Error(event.data.error));
    };
    worker.onerror = (event) => fail(event.message || "JSON worker failed");
    worker.postMessage(text);
  });
}
