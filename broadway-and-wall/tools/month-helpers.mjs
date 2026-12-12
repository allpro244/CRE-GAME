// HELPER CORES FOR A HARNESS (option 2 step 1, ENGINE_SPEED_OPTIONS.md).
//
//   const h = await monthHelpers(enginePath, 7);   // MonthHelpers, sim.ts
//   g = await E.advanceMonthWith(g, parcels, bbls, adjacency, h);
//   h.close();
//
// The browser's helpers are sim workers (state/simWorker.ts, "helper"); these
// are worker_threads running the same engine bundle, answering the same ask:
// a shard of lots priced on a copy of the land market (value.ts landPricesFor).
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";

if (!isMainThread && workerData?.monthHelper) {
  const E = await import(workerData.engine);
  parentPort.on("message", ({ id, recs, econ }) => {
    const psf = (E.engineSwitch.landPrices ?? E.landPricesFor)(recs, econ);
    parentPort.postMessage({ id, psf }, [psf.buffer]);
  });
}

/** `n` helpers on the engine bundle at `engine` (a file path). */
export async function monthHelpers(engine, n) {
  const ws = Array.from({ length: n }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { monthHelper: true, engine } }));
  const waiting = new Map();
  let seq = 0;
  for (const w of ws) w.on("message", ({ id, psf }) => { const p = waiting.get(id); waiting.delete(id); p?.(psf); });
  return {
    n,
    landPrices(i, recs, econ) {
      const id = ++seq;
      return new Promise((ok) => { waiting.set(id, ok); ws[i % n].postMessage({ id, recs, econ }); });
    },
    close() { for (const w of ws) w.terminate(); },
  };
}
