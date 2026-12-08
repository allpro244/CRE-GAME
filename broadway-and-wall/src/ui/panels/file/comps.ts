/**
 * NEARBY LEASES: the evidence a developer pulls before it guesses its rent
 * (engine/yourStudy.ts). Leases signed in the last two years, nearest first,
 * each with its building's quality, its location's demand and the month it
 * was signed. Raw, as a broker's comp sheet: no average, no suggested rent.
 * A read of the game's rolls; it changes nothing.
 */
import type { BuiltClass, GameState } from "@/engine/types";
import type { ParcelTable } from "@/data/types";
import { buildingScore, resolveRec, type BuildingGrade } from "@/engine/value";
import { farMaxFor } from "@/engine/proforma";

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
  const out: LeaseComp[] = [];
  const add = (b: string, rentPsf: number, sf: number, signedM: number, freeM: number) => {
    if (b === bbl || !(rentPsf > 0) || signedM < from || signedM > m) return;
    const rec = resolveRec(parcels, s, b);
    if (!rec) return;
    const sc = buildingScore(rec, s.holdings[b] ?? null, { month: m, stockVintage: e.tierCtx?.vintage });
    out.push({ bbl: b, address: rec.address, use, rentPsf, sf, signedM, freeM, grade: sc.grade, quality: Math.round(sc.score), demand: Math.round(rec.demandScore ?? 0), km: kmBetween(here.centroid, rec.centroid) });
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
  out.sort((a, b) => a.km - b.km || b.signedM - a.signedM);
  const per = new Map<string, number>();
  return out.filter((c) => { const k = (per.get(c.bbl) ?? 0) + 1; per.set(c.bbl, k); return k <= 2; }).slice(0, n);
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
