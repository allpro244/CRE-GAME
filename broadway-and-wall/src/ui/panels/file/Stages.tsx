/**
 * A NEW BUILDING BY STAGE: the land, the construction, the lease-up, each with its length and its cost, and the total.
 * Every figure is the engine's own plan (dev.ts planDevelopment) put under the stage it is spent in, so the three add up
 * to the plan's total cost. The Build desk shows it for the scheme on the desk; the page of a lot for sale for the best
 * building the lot takes (landRead's best), at the price you name.
 */
import type { DevUse, GameState } from "@/shared/engineTypes";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { DevPlan } from "@/shared/types/engine/dev";
import { CONSTRUCTION_LENDER, monthLabel } from "@/shared/types";
import { planDevelopment } from "@/iface/gen/dev";
import { landRead } from "@/iface/gen/value";
import { approvalWait, buildNow } from "@/ui/kit/scheme";
import { usd } from "@/ui/format";

/** The market's months from opening to 95% leased, for a building of this many spaces (engine devplan.rs let_by). */
export const marketLeaseUp = (p: DevPlan) => (p.leaseUpTauM !== undefined ? Math.max(0, Math.round(p.leaseUpTauM * (p.letBy?.mean ?? 3))) : undefined);
/** The months half of such buildings take, "5 to 24", where that is a range at all. */
export function leaseUpRange(p: DevPlan): string | null {
  if (p.leaseUpTauM === undefined || !p.letBy) return null;
  const lo = Math.round(p.leaseUpTauM * p.letBy.lo), hi = Math.round(p.leaseUpTauM * p.letBy.hi);
  return hi > lo ? `${lo} to ${hi}` : null;
}
/** What signing the tenants costs, inside the plan's budget but on no line of its own: TI, commissions and free rent. */
export const tenantCost = (p: DevPlan) => p.costTotal - p.hardCost - p.softCost - p.demo - p.contingency - p.leaseUp;

/** `leaseUpM`: your study's, else the market's. `hedge`: a rate cap or lock bought the day ground breaks. */
export function stagesOf(p: DevPlan, hedge = 0, leaseUpM = marketLeaseUp(p)) {
  const land = p.landBasis + p.landCarry, lease = p.leaseUp + Math.max(0, tenantCost(p)), total = p.basisTotal + hedge;
  return { land, build: total - land - lease, buildM: p.months, lease, leaseM: leaseUpM, total };
}

export function StageTable({ p, hedge, leaseUpM, from, waitM = 0 }: { p: DevPlan; hedge?: number; leaseUpM?: number; /** this month: each stage's end is dated */ from?: number; /** months until the city answers and ground can break */ waitM?: number }) {
  const s = stagesOf(p, hedge, leaseUpM), built = waitM + s.buildM, all = built + (s.leaseM ?? 0);
  const row = (k: string, m: number | undefined, end: number, cost: number | undefined, total = false) => (
    <tr className={total ? "pf-total" : undefined}>
      <td>{k}</td><td className="n">{m === undefined ? "" : `${m} mo`}</td>
      {from !== undefined && <td className="n">{m === undefined ? "" : monthLabel(from + end)}</td>}
      <td className="n">{cost === undefined ? "" : usd(cost)}</td>
    </tr>
  );
  return (
    <table className="tb pf-stages">
      <thead><tr><th>Stage</th><th className="n">Length</th>{from !== undefined && <th className="n">Done</th>}<th className="n">Cost</th></tr></thead>
      <tbody>
        {row("Land, incl. carry", undefined, 0, s.land)}
        {waitM > 0 && row("City approval", waitM, waitM, undefined)}
        {row(p.demo > 0 ? "Demolition, construction" : "Construction", s.buildM, built, s.build)}
        {row("Lease-up to 95%", s.leaseM, all, s.lease)}
        {row("Total", all, all, s.total, true)}
      </tbody>
    </table>
  );
}

/** The best building a lot takes, priced with the land at `price`. Null where none pays. */
export function lotPlan(g: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number): DevPlan | null {
  const s = buildNow(landRead(rec, g.econ));
  return s && planDevelopment(g, parcels, rec.bbl, s.use as DevUse, s.floors, s.coverage, "gmp", undefined,
    { groundRetail: "auto", leadM: approvalWait(g, rec.bbl), ...(s.product ? { product: s.product } : {}) }, CONSTRUCTION_LENDER, 0.5, price);
}
