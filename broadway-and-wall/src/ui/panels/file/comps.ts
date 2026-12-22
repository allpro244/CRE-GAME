/**
 * NEARBY LEASES: the evidence a developer pulls before it guesses its rent
 * (engine/yourStudy.ts). Leases signed in the last two years, nearest first,
 * each with its building's quality, its location's demand and the month it
 * was signed. Raw, as a broker's comp sheet: no average, no suggested rent.
 * A read of the game's rolls; it changes nothing.
 */
import type { BuiltClass, GameState } from "@/shared/engineTypes";
import type { ParcelTable } from "@/data/types";
import { buildingScore, resolveRec, streetLetShare, useRentableSf } from "@/iface/gen/value";
import type { BuildingGrade } from "@/shared/types/engine/value";
import { farMaxFor } from "@/iface/gen/proforma";
import { withReadStatus } from "@/iface/runtime";

export interface LeaseComp {
  bbl: string;
  address: string;
  use: BuiltClass;
  rentPsf: number;
  sf: number;
  signedM: number;
  /** months free at the start of the lease (a concession the face rent does not show) */
  freeM: number;
  grade: BuildingGrade;
  quality: number;
  demand: number;
  km: number;
}

/** Leases are signed within this many months to count as comps: a broker's two-year window. */
export const COMP_WINDOW_M = 24;
/** Flats let for a year (households.ts: leaseEnd = month + 12). */
const FLAT_TERM_M = 12;

const kmBetween = (a: [number, number], b: [number, number]) => {
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  const dx = (a[0] - b[0]) * 111.32 * Math.cos(lat), dy = (a[1] - b[1]) * 110.57;
  return Math.hypot(dx, dy);
};

/**
 * Leases of `use` signed nearby in the last two years, nearest first: the
 * street's rolls, the flats' rolls and your own buildings' tenants.
 */
export function leaseComps(s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass, n = 6): LeaseComp[] {
  const here = resolveRec(parcels, s, bbl) ?? parcels[bbl];
  if (!here) return [];
  const e = s.econ, m = s.month, from = m - COMP_WINDOW_M;
  type Signed = { bbl: string; rentPsf: number; sf: number; signedM: number; freeM: number; km: number };
  const signed: Signed[] = [];
  const add = (b: string, rentPsf: number, sf: number, signedM: number, freeM: number) => {
    if (b === bbl || !(rentPsf > 0) || signedM < from || signedM > m) return;
    // (a lot's place never moves: the town's table has it, and a lot cut since is asked of the engine)
    const at = parcels[b]?.centroid ?? resolveRec(parcels, s, b)?.centroid;
    if (at) signed.push({ bbl: b, rentPsf, sf, signedM, freeM, km: kmBetween(here.centroid, at) });
  };
  if (use === "multifamily") {
    for (const [b, roll] of Object.entries(e.flatRolls ?? {})) for (const x of roll.l ?? []) add(b, x.rent, x.sf, x.endM - FLAT_TERM_M, 0);
  } else {
    for (const [b, roll] of Object.entries(e.streetRolls ?? {})) {
      const rec = parcels[b];
      for (const t of roll.t ?? []) if ((t.use ?? rec?.class) === use) add(b, t.rentPsf, t.sf, t.startM, Math.max(0, (t.freeUntilM ?? t.startM) - t.startM));
    }
  }
  for (const h of Object.values(s.holdings)) {
    const rec = parcels[h.bbl];
    for (const t of h.tenants ?? []) if ((t.use ?? rec?.class) === use) add(h.bbl, t.rentPsf, t.sf, t.startM, Math.max(0, (t.freeUntilM ?? t.startM) - t.startM));
  }
  // nearest first; among the same building, the newest, and no more than two a building
  signed.sort((a, b) => a.km - b.km || b.signedM - a.signedM);
  // ONLY THE ROWS SHOWN ARE ASKED OF THE ENGINE (the building as it stands, and its score): a big town signs
  // thousands of leases in two years, and every one of them used to be asked to keep six.
  const per = new Map<string, number>();
  const out: LeaseComp[] = [];
  let shown = 0;
  for (const c of signed) {
    if (shown >= n) break;
    const k = per.get(c.bbl) ?? 0;
    if (k >= 2) continue;
    const { value: rec, placeholder } = withReadStatus(() => resolveRec(parcels, s, c.bbl));
    if (!rec && !placeholder) continue;   // a lot that is no longer one
    per.set(c.bbl, k + 1);
    shown++;
    if (!rec) continue;                   // its answer is on the way: its row comes with it
    const { value: sc, placeholder: unscored } = withReadStatus(() => buildingScore(rec, s.holdings[c.bbl] ?? null, s));
    if (unscored) continue;
    out.push({ bbl: c.bbl, address: rec.address, use, rentPsf: c.rentPsf, sf: c.sf, signedM: c.signedM, freeM: c.freeM, grade: sc.grade, quality: Math.round(sc.score), demand: Math.round(rec.demandScore ?? 0), km: c.km });
  }
  return out;
}

export interface LandSaleComp {
  bbl: string;
  address: string;
  /** $ a foot of lot */
  psf: number;
  price: number;
  lotSf: number;
  zone: string;
  far: number;
  soldM: number;
  demand: number;
  km: number;
  /** sold by a receiver, or by a seller against a deadline: a real price, under compulsion */
  forced: boolean;
  /** never marketed: the price was not tested by a second bidder */
  offMarket: boolean;
}

/** Lot sales count as comps for three years: land trades thinly, and an appraiser reaches back further for it. */
export const LAND_COMP_WINDOW_M = 36;

/**
 * LOTS SOLD NEARBY: the deeds that closed on dirt in the last three years,
 * nearest first, from the street's comps sheet (engine/comps.ts recordComp).
 * Each with what was paid a foot of lot, the lot's zoning and FAR, the month
 * and the location's demand. Raw: no average, no suggested price.
 */
export function landSaleComps(s: GameState, parcels: ParcelTable, bbl: string, n = 6): LandSaleComp[] {
  const here = resolveRec(parcels, s, bbl) ?? parcels[bbl];
  if (!here) return [];
  const from = s.month - LAND_COMP_WINDOW_M;
  const out: LandSaleComp[] = [];
  const seen = new Set<string>();
  // newest first, so a lot sold twice shows its latest price
  for (let i = (s.comps ?? []).length - 1; i >= 0; i--) {
    const c = s.comps![i];
    if (c.cls !== "land" || c.bbl === bbl || c.m < from || !(c.psf > 0) || seen.has(c.bbl)) continue;
    const rec = resolveRec(parcels, s, c.bbl) ?? parcels[c.bbl];
    if (!rec) continue;
    seen.add(c.bbl);
    out.push({
      bbl: c.bbl, address: c.address, psf: c.psf, price: c.price, lotSf: rec.lotArea, zone: rec.zoneDist ?? "",
      far: farMaxFor(rec), soldM: c.m, demand: Math.round(rec.demandScore ?? 0), km: kmBetween(here.centroid, rec.centroid),
      forced: !!(c.distress || c.forced), offMarket: !!c.offMarket,
    });
  }
  return out.sort((a, b) => a.km - b.km || b.soldM - a.soldM).slice(0, n);
}

export interface SaleComp {
  bbl: string;
  address: string;
  use: BuiltClass;
  price: number;
  sf: number;
  /** $ a foot of building */
  psf: number;
  /** the buyer's first-year income after tax over the price paid, %. Zero or less when the building ran at a loss on the roll it sold with: there is no cap to read off such a deed. */
  capRate: number;
  soldM: number;
  km: number;
  /** sold by a receiver: a real price, under compulsion */
  forced: boolean;
  /** never marketed: the price was not tested by a second bidder */
  offMarket: boolean;
}

/**
 * BUILDINGS SOLD NEARBY: the evidence for an exit cap. Every building of one
 * of `uses` on the street's comps sheet (engine/comps.ts recordComp), nearest
 * first, with the price a foot and the cap rate the buyer went in at: its
 * income after tax, on the roll it bought, over the price it paid. That is
 * the figure the study's cap box asks for (engine/yourStudy.ts adds the
 * owner's tax on top). Raw: no average, no suggested cap. The sheet is the
 * city's last 240 deeds, so how far back it reaches depends on how busy the
 * street has been; each row says its month.
 */
export function saleComps(s: GameState, parcels: ParcelTable, bbl: string, uses: BuiltClass[], n = 6): SaleComp[] {
  const here = resolveRec(parcels, s, bbl) ?? parcels[bbl];
  if (!here) return [];
  const out: SaleComp[] = [];
  const seen = new Set<string>();
  // newest first, so a building sold twice shows its latest price
  for (let i = (s.comps ?? []).length - 1; i >= 0; i--) {
    const c = s.comps![i];
    if (c.bbl === bbl || !(c.sf > 0) || !(c.price > 0) || !uses.includes(c.cls as BuiltClass) || seen.has(c.bbl)) continue;
    const rec = resolveRec(parcels, s, c.bbl) ?? parcels[c.bbl];
    if (!rec) continue;
    seen.add(c.bbl);
    out.push({
      bbl: c.bbl, address: c.address, use: c.cls as BuiltClass, price: c.price, sf: c.sf, psf: c.psf, capRate: c.capRate,
      soldM: c.m, km: kmBetween(here.centroid, rec.centroid), forced: !!c.distress, offMarket: !!c.offMarket,
    });
  }
  return out.sort((a, b) => a.km - b.km || b.soldM - a.soldM).slice(0, n);
}

export interface NewBuilding {
  bbl: string;
  address: string;
  use: BuiltClass;
  sf: number;
  floors: number;
  /** the month it opened */
  openedM: number;
  /** share of this use's rentable feet let today, 0-1, from the building's own roll */
  let: number;
  km: number;
}

/** A building counts as new for five years: long enough to see a lease-up finish, or fail to. */
export const NEW_BUILDING_WINDOW_M = 60;

/**
 * NEW BUILDINGS NEARBY: the evidence for the months to let. Every building of
 * one of `uses` that opened in the last five years (the deed's own history,
 * engine/history.ts "delivered"), nearest first, with the month it opened and
 * how much of it is let today on its own roll: the street's rolls
 * (streetRolls, flatRolls) or, for a building of yours, its tenants. A
 * building whose opening month or roll the game does not hold is left out,
 * never estimated. Raw: no average, no typical lease-up.
 */
export function newBuildings(s: GameState, parcels: ParcelTable, bbl: string, uses: BuiltClass[], n = 6): NewBuilding[] {
  const here = resolveRec(parcels, s, bbl) ?? parcels[bbl];
  if (!here) return [];
  const from = s.month - NEW_BUILDING_WINDOW_M;
  const out: NewBuilding[] = [];
  for (const [b, log] of Object.entries(s.propertyLog ?? {})) {
    if (b === bbl) continue;
    let ev: (typeof log)[number] | undefined;
    for (let i = log.length - 1; i >= 0 && !ev; i--) if (log[i].kind === "delivered") ev = log[i];
    if (!ev || ev.m < from || ev.m > s.month) continue;
    const rec = resolveRec(parcels, s, b);
    // the building that opened is still the one standing: same use, not since cleared
    if (!rec || !(rec.bldgArea > 0) || rec.class !== ev.use || !uses.includes(rec.class as BuiltClass)) continue;
    const use = rec.class as BuiltClass;
    const h = s.holdings[b];
    let share: number | undefined;
    if (h) {
      const cap = useRentableSf(rec, use);
      if (use === "multifamily") share = h.occ;
      else if (cap > 0) share = Math.min(1, (h.tenants ?? []).reduce((a, t) => a + ((t.use ?? rec.class) === use ? t.sf : 0), 0) / cap);
    } else share = streetLetShare(rec, s.econ, use);
    if (share === undefined || !Number.isFinite(share)) continue;
    out.push({ bbl: b, address: rec.address, use, sf: rec.bldgArea, floors: rec.floors, openedM: ev.m, let: Math.max(0, Math.min(1, share)), km: kmBetween(here.centroid, rec.centroid) });
  }
  return out.sort((a, b) => a.km - b.km || b.openedM - a.openedM).slice(0, n);
}
