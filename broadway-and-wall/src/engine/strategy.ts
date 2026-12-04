// WHAT A FIRM SAYS IT IS DOING — read off what it does, not chosen by a coin.
//
// A firm used to carry a "thesis" (accumulate / assemble / harvest /
// deleverage / contrarian ...) picked once a year from its sheet, a few
// hashed coins and the market, which bent its bids through a multiplier and
// its sales through a quarterly harvest. Step 6.22 took it out of the month:
// every decision a firm makes now comes from its mind (firmMind.ts) and its
// plan library (plans.ts) — what it buys is what its best plan is worth,
// what it sells is what its own-book review finds the market pays over
// keeping, a deadline (a fund's term, money called home, heirs selling up)
// paces its exits, and leverage over its mandate is cured by least-cost
// sales. Nothing is left for a thesis to steer.
//
// What the card and "what's coming" show is the firm's own plan for the
// biggest building it owns: the label of its best plan there (plans.ts
// bestPlan), the business plan it reports to its investors for the asset
// that matters most to them. No draw, no hash.
import type { ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { bestPlan } from "./plans";
import { resolveRec } from "./value";

/**
 * The firm's plan, in a line: its best plan on the biggest building it owns
 * that its mandate has a plan for (floor area; dirt by its lot), or null when
 * it owns nothing it has a plan for. Read-only.
 */
export function firmPlanLine(s: GameState, parcels: ParcelTable, r: Rival): string | null {
  if (!r.sheet || r.failedM !== undefined || !r.bbls.length) return null;
  // biggest first; a deed its mandate has no plan for (bought before a change of hands) is passed over
  const order = r.bbls.filter((b) => parcels[b])
    .map((b) => ({ b, sf: parcels[b].bldgArea > 0 ? parcels[b].bldgArea : parcels[b].lotArea ?? 0 }))
    .sort((x, y) => y.sf - x.sf || (x.b < y.b ? -1 : x.b > y.b ? 1 : 0));
  for (const { b } of order) {
    const rec = resolveRec(parcels, s, b);
    const p = rec ? bestPlan(s, parcels, r, rec) : null;
    if (rec && p) return `At ${rec.address ?? b}: ${p.label}`;
  }
  return null;
}
