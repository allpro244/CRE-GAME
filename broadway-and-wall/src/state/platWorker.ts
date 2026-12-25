/**
 * THE SEED'S MAP, OFF THE MAIN THREAD — the plat preview on the setup screen.
 *
 * makeCity is a pure function of its arguments (see townWorker.ts), so the
 * preview cuts exactly the town Break ground will cut for the same island,
 * size, build-out, parks and seed, and draws it as a plat. A second or so on
 * a standard island, longer on a big one; the setup screen stays live while
 * it runs. See state/platClient.ts.
 */
import { makeCity, type GeneratedCity } from "@/citygen/index.mjs";
import { platPreviewSVG } from "@/citygen/platPreview.mjs";
import { finishTown } from "@/state/townKeep";
import type { TownReply } from "@/state/townWorker";

export type PlatRequest = { island: string; seed: number; size: string; dev: string; parks?: string; streets?: string };
/** This town's opening prices at one price level: office rent $/sf a year, and the median built lot at the street's value. */
export type TownPrices = { officePsf: number; building: number };
export type PlatReply = {
  svg?: string; lots?: number; name?: string; err?: string;
  /** The town's opening prices at the median dollar and at the 1-in-10 cheap and dear ones (see townPrices). */
  prices?: { lo: TownPrices; mid: TownPrices; hi: TownPrices };
};

/**
 * The map, and (`withPrices`) the town's prices. The worker answers twice —
 * the map first, then the prices — so the plat is not held back by the half
 * second the prices take; the page's own fallback asks for both at once.
 */
export function drawPlat(r: PlatRequest, withPrices = false): PlatReply {
  const { reply, prices } = cutPlat(r);
  if (withPrices) reply.prices = prices();
  return reply;
}
function cutPlat(r: PlatRequest): { city: GeneratedCity; reply: PlatReply; prices: () => PlatReply["prices"] } {
  const city = makeCity(r.island, r.seed, { size: r.size, density: r.dev, parks: r.parks, streets: r.streets });
  const reply: PlatReply = platPreviewSVG(city);
  // THE TOWN'S OPENING PRICES (the engine's initEcon at three run seeds, priced by assetValue) were TypeScript's,
  // run here in the worker; the worker holds no engine now (TS_RETIRE_PLAN.md step 5), so the setup screen shows the
  // map without them until Rust's opening pieces (openingPriceLevel, openingEcon) answer on the page
  const prices = (): PlatReply["prices"] => undefined;
  return { city, reply, prices };
}

if (typeof document === "undefined" && typeof self !== "undefined") {
  // the town the map is of, kept for a game started on it (platClient.ts townDrawn): it is not cut a second time
  let city: GeneratedCity | null = null;
  self.onmessage = (e: MessageEvent<PlatRequest | "town">) => {
    const post = (r: PlatReply | TownReply) => (self as unknown as Worker).postMessage(r);
    if (e.data === "town") {
      try { post(city ? { built: finishTown(city) } : { err: "no town was cut" }); } catch (err) { post({ err: String((err as Error)?.stack ?? err) }); }
      return;
    }
    // two answers: the map, then its prices ({ prices } alone, possibly undefined)
    try {
      const { reply, prices, ...cut } = cutPlat(e.data);
      city = cut.city;
      post(reply);
      post({ prices: prices() });   // the second answer: { prices } alone, possibly undefined
    } catch (err) { post({ err: String((err as Error)?.message ?? err) }); }
  };
}
