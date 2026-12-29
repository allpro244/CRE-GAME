/**
 * WHAT THE CITY'S VACANT LOTS SAY, BY CLASS: land's price per foot of building, and the lots worth building on. Every
 * lot in the city is asked for its record and every vacant one for its price, so they are read once the desk is painted
 * (ui/readInTurns.ts). Until this month's are in, `late` is true: the desk shows the last ones read, dimmed and with
 * their month, or "…" where there are none.
 */
import type { BuiltClass, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { cityAppraisal, landRead, resolveRec } from "@/iface/gen/value";
import { landPencils, sitesThatPencil, isOpenSite } from "@/iface/gen/buybox";
import { buildNow } from "@/ui/kit/scheme";
import { lateTitle, useReadInTurns } from "@/ui/readInTurns";

const CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];

/** What land costs per foot of building: a vacant lot's appraisal of last January over the floor area of the building it was priced on,
 *  the median over the lots priced on this class, and the middle half. Null where no lot is. */
export type LandByClass = Record<BuiltClass, { psf: number; n: number; lo: number; hi: number } | null>;
export interface VacantLots {
  psf: LandByClass;
  /** One count for the City pages (Land, and Today's "Act on this"). Per class: vacant lots it could go on, and the lots
   *  worth building on, each under its best building. The lots are Market › Land's own (SiteFinder): for sale, a builder
   *  can pay the ask; not for sale, the engine's sitesThatPencil. */
  by: Record<BuiltClass, { lots: number; listed: number; off: number }>;
  vacant: number;
  worth: number;
}

function* read(game: GameState, parcels: ParcelTable, bbls: readonly string[]): Generator<void, VacantLots> {
  const acc: Record<string, number[]> = {};
  const by = Object.fromEntries(CLASSES.map((k) => [k, { lots: 0, listed: 0, off: 0 }])) as VacantLots["by"];
  const asks = new Map(game.listings.map((l) => [l.bbl, l.ask] as const));
  let vacant = 0;
  for (const b of bbls) {
    yield;
    const rec = resolveRec(parcels, game, b);
    if (!rec || rec.class !== "land" || !(rec.lotArea > 0)) continue;
    const lot = landRead(rec, game.econ);
    const fits = (lot.scheme?.all ?? []).filter((u) => (u.scheme?.usable ?? 0) > 0);
    // a lot is priced on one building: its price says nothing of what land for the other uses costs
    const at = cityAppraisal(game, b);
    if (at.land > 0 && at.use && (at.usable ?? 0) > 0) (acc[at.use] ??= []).push(at.land / at.usable!);
    const raw = parcels[b];
    // (a lot for sale whose building was torn down counts, as in SiteFinder: the site test goes by the town as drawn)
    const cleared = raw && asks.has(b) && !(rec.bldgArea > 0) && (raw.class !== "land" || raw.bldgArea > 0);
    if (!raw || (!cleared && (raw.class !== "land" || raw.bldgArea > 0 || !isOpenSite(game, parcels, b)))) continue;
    vacant++;
    for (const u of fits) if (by[u.use]) by[u.use].lots++;
    const ask = asks.get(b), to = buildNow(lot), best = to ? by[to.use] : undefined;
    if (best && ask !== undefined && ask > 0 && landPencils(rec, game.econ, ask).pencils) best.listed++;
  }
  yield;
  for (const x of sitesThatPencil(game, parcels, 999)) if (by[x.use]) by[x.use].off++;
  const psf = {} as LandByClass;
  for (const k of CLASSES) {
    const a = (acc[k] ?? []).sort((x, y) => x - y);
    const q = (p: number) => a[Math.min(a.length - 1, Math.floor((a.length - 1) * p))];
    psf[k] = a.length ? { psf: a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2, n: a.length, lo: q(0.25), hi: q(0.75) } : null;
  }
  return { psf, by, vacant, worth: CLASSES.reduce((a, k) => a + by[k].listed + by[k].off, 0) };
}

export function useVacantLots(game: GameState, parcels: ParcelTable, bbls: readonly string[]): { lots: VacantLots | null; late: boolean; title?: string } {
  const r = useReadInTurns("vacantLots", game, () => read(game, parcels, bbls), [game, parcels, bbls]);
  return { lots: r.got, late: r.late, title: lateTitle(r, "land prices") };
}
