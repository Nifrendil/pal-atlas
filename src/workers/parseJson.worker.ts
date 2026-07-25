/// <reference lib="webworker" />

self.onmessage = (event: MessageEvent<string>) => {
  try {
    const data = JSON.parse(event.data);
    self.postMessage({ ok: true as const, data });
  } catch (err) {
    self.postMessage({ ok: false as const, error: String(err) });
  }
};

export {};
