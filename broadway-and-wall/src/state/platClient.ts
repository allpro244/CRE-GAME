/**
 * THE PAGE'S SIDE OF THE PLAT PREVIEW (state/platWorker.ts). One worker per
 * drawing, terminated when a newer request replaces it, so clicking New seed
 * five times draws one map, not five. If no worker can be started, the drawing
 * runs on the page. The worker answers twice: the map, then the town's prices
 * (`onPrices`). It then waits with the town it cut, for Break ground
 * (`townDrawn`; the largest town takes seconds to cut).
 */
import PlatWorker from "./platWorker?worker&inline";
import { drawPlat, type PlatReply, type PlatRequest } from "./platWorker";
import type { TownReply } from "./townWorker";

let live: { worker: Worker; req: PlatRequest } | null = null;

/** The map's worker goes, and the town it holds. */
export function dropPlat(): void { live?.worker.terminate(); live = null; }
/** The town of the map on screen, or of the one being drawn, if it is this very one; asked for once. Null: it is another. */
export function townDrawn(req: PlatRequest): Promise<TownReply> | null {
  const w = live && sameTown(live.req, req) ? live.worker : null;
  if (!w) return null;
  live = null;
  return new Promise<TownReply>((ok) => {
    w.addEventListener("message", (e: MessageEvent<TownReply & PlatReply>) => { if (e.data.built || e.data.err) ok(e.data); });
    w.addEventListener("error", (e) => { e.preventDefault?.(); ok({ err: e.message || "the town was lost" }); });
    w.postMessage("town");
  }).finally(() => w.terminate());
}
const sameTown = (a: PlatRequest, b: PlatRequest) => (["island", "seed", "size", "dev", "parks", "streets"] as const).every((k) => a[k] === b[k]);

export function drawPlatOffThread(req: PlatRequest, onPrices?: (p: PlatReply["prices"]) => void): Promise<PlatReply> {
  dropPlat();
  let w: Worker | null = null;
  try { w = new PlatWorker(); } catch { w = null; }
  if (!w) {
    try {
      const r = drawPlat(req, !!onPrices);
      onPrices?.(r.prices);
      return Promise.resolve(r);
    } catch (e) { return Promise.resolve({ err: String((e as Error)?.message ?? e) }); }
  }
  const worker = w;
  live = { worker, req };
  // Two answers: the map, then the town's prices (platWorker.ts).
  let n = 0;
  const done = () => { worker.terminate(); if (live?.worker === worker) live = null; };
  return new Promise<PlatReply>((ok) => {
    worker.onmessage = (e: MessageEvent<PlatReply>) => {
      if (n++ === 0) { ok(e.data); if (e.data.err) done(); return; }
      if (n === 2) onPrices?.(e.data.prices);
    };
    worker.onerror = (e) => { e.preventDefault?.(); ok({ err: e.message || "the map could not be drawn" }); done(); };
    worker.postMessage(req);
  });
}
