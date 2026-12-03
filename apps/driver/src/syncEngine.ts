import { listPending, remove } from "./offlineQueue.js";
import { api, ApiError } from "./api.js";

let syncing = false;

export async function flushQueue(onCountChange?: (count: number) => void): Promise<void> {
  if (syncing) return;
  syncing = true;
  try {
    const pending = await listPending();
    for (const item of pending) {
      try {
        await api(item.path, { method: "POST", body: JSON.stringify(item.body) });
        await remove(item.id);
      } catch (err) {
        if (err instanceof ApiError) {
          // server actively rejected it (e.g. the trip ended) — drop it rather than retrying forever
          await remove(item.id);
          continue;
        }
        break; // still offline — stop and retry the rest later
      }
    }
    onCountChange?.((await listPending()).length);
  } finally {
    syncing = false;
  }
}

export function startAutoSync(onCountChange: (count: number) => void): () => void {
  const run = () => flushQueue(onCountChange);
  window.addEventListener("online", run);
  const interval = setInterval(run, 15000);
  run();
  return () => {
    window.removeEventListener("online", run);
    clearInterval(interval);
  };
}
