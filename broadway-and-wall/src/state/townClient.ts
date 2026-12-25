/**
 * THE PAGE'S SIDE OF THE TOWN WORKER (state/townWorker.ts).
 *
 * One worker per town, terminated as soon as the town comes back: it holds a
 * full copy of the city while it works, and on a big map that copy is
 * hundreds of megabytes nobody needs once the page has its own.
 *
 * If a worker cannot be started, or dies (an old browser, a locked-down page,
 * out of memory), the same call runs here instead, as it always did: a town is
 * never lost to the worker, only built with the page held while it is.
 */
import TownWorker from "./townWorker?worker&inline";
import { CITY_PLAN, FIXED_MATHS_PLAN, MANHATTAN, loadManhattanPlat } from "@/citygen/index.mjs";
import { dropPlat, townDrawn } from "./platClient";
import { cutTown, type TownReply, type TownRequest } from "./townWorker";

type Town = ReturnType<typeof cutTown>;
/** The same town, asked for in the same words. */
const nameOf = (r: TownRequest) => JSON.stringify([r.island, r.seed, r.size, r.dev, r.plan ?? CITY_PLAN, r.parks ?? null, r.streets ?? null]);
/**
 * THE TOWN CUT WHILE THE PLAYER IS STILL ON THE MENU: the one Continue would open, or the new game's as it is set. The
 * largest takes seconds, on a core with nothing else to do. One at a time: another asked for, or cut in earnest,
 * ends it, and it is handed out once (a game cuts lots in its table).
 */
let ahead: { name: string; town: Promise<TownReply>; stop: () => void } | null = null;
export function cutTownAhead(req: TownRequest | null): void {
  if (req && ahead?.name === nameOf(req)) return;
  ahead?.stop();
  ahead = null;
  // (an old town takes the maths its save kept, and Manhattan its plat: those are cut when they are asked for)
  if (!req || req.maths || req.island === MANHATTAN || (req.plan ?? CITY_PLAN) < FIXED_MATHS_PLAN) return;
  const cutting = inWorker(req);
  if (cutting) ahead = { name: nameOf(req), town: cutting.reply, stop: cutting.stop };
}
/** That town, once it is cut (null: none is being). It stays there for the game that takes it. */
export const townAhead = (): Promise<TownReply> | null => ahead?.town ?? null;
function inWorker(req: TownRequest): { reply: Promise<TownReply>; stop: () => void } | null {
  let worker: Worker;
  try { worker = new TownWorker(); } catch { return null; }
  let stop = () => {};
  const reply = new Promise<TownReply>((ok) => {
    stop = () => { worker.terminate(); ok({ err: "not wanted any more" }); };
    worker.onmessage = (e: MessageEvent<TownReply>) => ok(e.data);
    worker.onerror = (e) => { e.preventDefault?.(); ok({ err: e.message || "the town worker failed to start" }); };
    worker.postMessage(req);
  }).finally(() => worker.terminate());
  return { reply, stop };
}

export async function cutTownOffThread(req: TownRequest): Promise<Town> {
  const mine = !req.maths && ahead?.name === nameOf(req) ? ahead : null;
  if (mine) ahead = null; else cutTownAhead(null);
  // (the setup page's map was drawn from the very town the game is to be played on)
  const drawn = mine || req.maths || req.island === MANHATTAN || (req.plan ?? CITY_PLAN) !== CITY_PLAN ? null : townDrawn(req);
  if (!drawn) dropPlat();
  const cut = await (mine?.town ?? drawn);
  if (cut?.built) return { built: cut.built };
  const plat = req.island === MANHATTAN ? await loadManhattanPlat() : undefined;
  const r = await inWorker({ ...req, plat })?.reply;
  if (r?.built) return { built: r.built, game: r.game };
  // a worker error is not trusted as the verdict: the page tries the same
  // call, and says so, because the page is held while it does
  if (r) console.warn(`Town worker failed; building the town on the page instead. ${r.err ?? ""}`);
  return cutTown(req);
}
