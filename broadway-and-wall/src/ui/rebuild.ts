/**
 * WHAT COULD REPLACE A BUILDING YOU OWN. The best building for the lot (landRead.best, the one Best size names)
 * priced by the engine's own build plan on the lot as it stands, demolition included, and against it everything that
 * goes: the building at today's value, its rent while the new one goes up, the leases bought out and the penalty for
 * repaying its loan early. The loan's balance is cash you need, not a cost: today's value is before the loan. In the
 * portfolio facility the building has no loan of its own: its release price is that cash, and the part of it over the
 * building's share of the balance is a cost.
 *
 * The plan is asked with today's value as the price of the land, and its own charge for holding land is left out: the
 * rent the standing building would have paid is that charge, counted here at what it really is.
 */
import type { DevUse, GameState, Holding } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { ProductKey } from "@/shared/types/engine/products";
import type { DevPlan } from "@/shared/types/engine/dev";
import { CONSTRUCTION_LENDER } from "@/shared/types";
import { DEV_MARGIN } from "@/shared/value";
import { landRead, ownedContractNoiYr, ownedHoldingValue, physicalOcc, resolveRec } from "@/iface/gen/value";
import { demolitionCost, devFundingNeed, planDevelopment } from "@/iface/gen/dev";
import { buyoutQuote } from "@/iface/gen/leasing";
import { payOffDue } from "@/iface/gen/debt";
import { allocatedAmount, facilityMetrics, releaseCost } from "@/iface/gen/facility";
import { FACILITY_MIN_ASSETS } from "@/shared/facility";
import { withReadStatus } from "@/iface/runtime";
import { buildNow, coverFor, mixFor } from "@/ui/kit/scheme";

export interface Rebuild {
  bbl: string; rec: ParcelRecord; plan: DevPlan; use: DevUse; floors: number; coverage: number; product?: ProductKey;
  /** The new building's value once let. */
  worth: number;
  build: number; lease: number; today: number; rent: number; buyouts: number; penalty: number;
  cost: number; gain: number;
  /** Value over cost with the margin a builder wants (DEV_MARGIN): 1 or more pays. */
  ratio: number;
  payoff: number; /** Part of `payoff`: what the portfolio facility asks to let the building go. */ release: number; clear: number; equity: number; cash: number;
}

/** What the figures come to. Kept apart from the reads so a test can add them up. */
export function rebuildSum(x: { worth: number; build: number; lease: number; today: number; rent: number; buyouts: number; penalty: number }) {
  const cost = x.build + x.lease + x.today + x.rent + x.buyouts + x.penalty;
  return { cost, gain: x.worth - cost, ratio: cost > 0 ? x.worth / (cost * (1 + DEV_MARGIN)) : 0 };
}

/** What taking a building out of the portfolio facility costs, and how much of that is over its share of the balance. The
 *  lender keeps no facility on fewer than two buildings: the last ones go when the whole balance is repaid. */
export function releaseOf(g: GameState, parcels: ParcelTable, bbl: string): { cash: number; over: number } {
  const f = g.facility;
  if (!f || !(f.balance > 0) || !f.bbls.includes(bbl)) return { cash: 0, over: 0 };
  if (f.bbls.length <= FACILITY_MIN_ASSETS) { const pen = Math.round(facilityMetrics(g, parcels).penalty); return { cash: f.balance + pen, over: pen }; }
  const cash = releaseCost(g, parcels, bbl);
  return { cash, over: Math.max(0, cash - allocatedAmount(g, parcels, bbl)) };
}

/** What it takes to free a building of its leases and its loans: `buyouts` and `penalty` are costs; `payoff` (of it `release`,
 *  the portfolio facility's) and `clear` are the cash paid, with the loan's balance and the tenants' deposits in them. */
export function clearingOf(g: GameState, parcels: ParcelTable, h: Holding) {
  const bq = buyoutQuote(g, h.bbl);
  const liens = [h.loan, h.mezz].flatMap((l) => (l && l.balance > 0 ? [payOffDue(l, g.month, g.econ)] : []));
  const pool = releaseOf(g, parcels, h.bbl);
  return {
    // the deposits handed back were the tenants' money: cash you need, not a cost
    buyouts: (bq?.total ?? 0) - (bq?.deposits ?? 0), penalty: liens.reduce((n, l) => n + l.penalty, 0) + pool.over,
    payoff: liens.reduce((n, l) => n + l.due, 0) + pool.cash, release: pool.cash, clear: bq?.total ?? 0,
  };
}

/** What one press pays to free a building of its loans and its tenants, and to take it down (dev.rs clear_building, demolish).
 *  Tenants in a fifth of it or less are not bought out: they leave with their deposits. */
export function clearBill(g: GameState, parcels: ParcelTable, h: Holding, rec: ParcelRecord) {
  const c = clearingOf(g, parcels, h), deposits = c.clear - c.buyouts;
  const buyouts = physicalOcc(rec, h) > 0.2 ? c.buyouts : 0, demo = demolitionCost(rec, g), loan = c.payoff - c.release;
  const free = c.payoff + buyouts + deposits;
  const rows = ([["Loan payoff", loan, c.release > 0 ? 0 : c.penalty], [g.facility && g.facility.bbls.length <= FACILITY_MIN_ASSETS ? "Facility repaid in full" : "Release from facility", c.release, c.release > 0 ? c.penalty : 0],
    ["Lease buyouts", buyouts, 0], ["Deposits returned", deposits, 0]] as const).filter((r) => r[1] > 0);
  return { rows, buyouts, deposits, penalty: c.penalty, demo, /** all but the demolition */ free, total: free + demo };
}

/** A building that can never come down, or is not yours to take down. */
export const neverRebuilt = (g: GameState, h: Holding): boolean =>
  g.landmarks?.[h.bbl] !== undefined || !!h.groundRentOut || !!h.groundLeased || !!g.developments[h.bbl] || !!g.merged?.[h.bbl];

/** What startDevelopment is asked for to build the study's building, after the lot and its size. */
export const rebuildAsk = (r: Pick<Rebuild, "use" | "floors" | "product">) => ({ groundRetail: "auto" as const, mix: mixFor(r.use, r.floors), ...(r.product ? { product: r.product } : {}) });

/** The study for one building, of the best one for the lot or of the one you choose (`own`); null where it cannot be priced on its lot. */
export function rebuildOf(g: GameState, parcels: ParcelTable, h: Holding, own?: { use: DevUse; floors: number }): Rebuild | null {
  const rec = resolveRec(parcels, g, h.bbl);
  if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || neverRebuilt(g, h)) return null;
  const s = own ? { ...own, coverage: coverFor(rec, own.use, own.floors), product: undefined } : buildNow(landRead(rec, g.econ));
  if (!s) return null;
  const today = ownedHoldingValue(g, parcels, h), use = s.use as DevUse, product = (s.product || undefined) as Rebuild["product"];
  const plan = planDevelopment(g, parcels, h.bbl, use, s.floors, s.coverage, "gmp", undefined, rebuildAsk({ use, floors: s.floors, product }), CONSTRUCTION_LENDER, 0.5, today);
  if (!plan || !(plan.exitYield > 0)) return null;
  const { buyouts, penalty, payoff, release, clear } = clearingOf(g, parcels, h);
  const parts = {
    worth: plan.stabNoi / (plan.exitYield / 100), build: plan.basisTotal - plan.landBasis - plan.landCarry, lease: plan.leaseUpForgone ?? 0, today,
    rent: Math.max(0, ownedContractNoiYr(g, parcels, h)) * plan.months / 12,
    buyouts, penalty,
  };
  // demolition is paid before the construction loan is there to share it
  const equity = devFundingNeed(plan).whole + plan.ltc * plan.demo;
  return { bbl: h.bbl, rec, plan, use, floors: plan.floors, coverage: s.coverage, product, ...parts, ...rebuildSum(parts), payoff, release, clear, equity, cash: payoff + clear + equity };
}

/** Every building of yours, a few at a time (readInTurns.ts); the ones that pay a builder's margin, the largest gain first.
 *  Null while the engine still owes an answer: a study without its buyouts would list buildings that do not pay. */
export function* readRebuilds(g: GameState, parcels: ParcelTable): Generator<void, Rebuild[] | null> {
  const out: Rebuild[] = [];
  let waiting = false;
  for (const h of Object.values(g.holdings)) {
    yield;
    if (h.fundOwned) continue;
    const { value: r, pending } = withReadStatus(() => rebuildOf(g, parcels, h));
    waiting ||= pending;
    if (r && r.ratio >= 1) out.push(r);
  }
  return waiting ? null : out.sort((a, b) => b.gain - a.gain);
}
