// WHAT THE PLAYER SEES OF A FIRM (COMPETITORS_REBUILD_PLAN.md §11): its
// mandate, its money and clocks, its book, what it believes against the
// market, and who runs it. Every line is read off the engine's own state —
// the books (rivals.ts), the loan record (rivalDebt.ts), the firm's beliefs
// (beliefs.ts) and its mind (firmMind.ts). Display only: nothing here can
// move the economy, and nothing here draws.
//
// The one thing never shown is the firm's walk-away on a deal
// (COMPETITORS_DATA_MODEL.md, decision 3): everything it is made of is.
import type { BuiltClass, GameState, Rival } from "./types";
import { BUILT_CLASSES, START_YEAR } from "./types";
import { mindOf, mandateLine, capitalLabel, planWord, type FirmMind } from "./firmMind";
import { beliefOf } from "./beliefs";
import { bestPlan, FORECAST_SD_G, FORECAST_SD_CAP } from "./plans";
import { movesOf } from "./firmLog";
import type { ParcelTable } from "@/data/types";

// Where a firm stands lives beside the deal room and the line it reads
// (rivals.ts), so the engine and the card read one position; re-exported here
// for the card.
export { positionOf, type FirmPosition, type Deadline, type Team } from "./rivals";

/** What the firm believes of each class against what the published survey says (the town's anonymous trade). */
export function beliefRows(s: GameState, r: Rival): { k: BuiltClass; g: number; gStreet: number; vac: number; vacStreet: number; cap: number; capStreet: number; comps: number }[] {
  return BUILT_CLASSES.map((k) => {
    const b = beliefOf(s, r, k), st = beliefOf(s, null, k);
    return { k, g: b.g, gStreet: st.g, vac: b.vac, vacStreet: st.vac, cap: b.cap, capStreet: st.cap, comps: b.nC };
  });
}

/** The card's headline lines, in plain words. */
export function cardLines(s: GameState, r: Rival): { mandate: string; fund?: string; edge: string; plans: string; box: string; outlook: string; people: string[] } {
  const m: FirmMind = mindOf(s, r);
  const fund = r.fundSize
    ? `Fund ${r.funds ?? 1}, $${(r.fundSize / 1e6).toFixed(0)}M, ${START_YEAR + Math.floor((r.fundM ?? r.bornM) / 12)} vintage`
      + (m.horizon.kind === "closed_end" ? ` · ends ${START_YEAR + Math.floor(m.horizon.endM / 12)}` : "")
      + (r.fundDeployed !== undefined ? ` · ${Math.round(100 * r.fundDeployed / r.fundSize)}% invested` : "")
    : m.horizon.kind === "closed_end" ? `A closed-end vehicle ending ${START_YEAR + Math.floor(m.horizon.endM / 12)}` : undefined;
  const edge = [
    m.edge.buildCost < 1 ? `its own crews (builds at ${Math.round(100 * m.edge.buildCost)}% of a contractor's price)` : "",
    m.edge.leaseMonths !== 1 ? `lets space in ${Math.round(100 * m.edge.leaseMonths)}% of the market's time` : "",
    m.edge.leaseRent !== 1 ? `signs ${Math.round(100 * m.edge.leaseRent)}% of the market's rent` : "",
  ].filter(Boolean).join(" · ") || "no edge on its record yet";
  return {
    mandate: mandateLine(m, s.econ.indexRate),
    fund,
    edge,
    plans: m.box.plans.map(planWord).join(", "),
    box: boxLine(m),
    outlook: outlookLine(m),
    people: m.people.map((p) => `${p.name}, ${p.role.toLowerCase()} — ${p.from}`),
  };
}

export { capitalLabel };

/** What its mandate lets it own, past the classes the mandate line names. */
function boxLine(m: FirmMind): string {
  const land = m.box.land === "never" ? "no land" : m.box.land === "to_build" ? "land only to build on" : "land to bank for the builders";
  const worn = m.box.worn ? "worn and obsolete buildings too" : "standard buildings and better, nothing worn";
  const build = m.build === "to_sell" ? "builds to sell" : m.build === "to_hold" ? "builds to hold" : m.build === "own_use" ? "builds for its own use" : "does not build";
  return `${land} · ${worn} · ${build}`;
}

/**
 * HOW IT READS THE MARKET (plans.ts growthBelief / exit cap): its place in the
 * spread of published forecasters, in the units the plan arithmetic moves —
 * points of real rent growth a year and points on the exit cap — and how much
 * of the trend it has seen it carries forward.
 */
function outlookLine(m: FirmMind): string {
  const o = m.outlook;
  const g = o.optimism * FORECAST_SD_G * 100, c = o.optimism * FORECAST_SD_CAP * 100;
  const sgn = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(x).toFixed(2);
  const lean = `reads rent growth ${sgn(g)} points a year against the survey and exit caps ${sgn(-c)} points`;
  // extrapolation runs -1 .. +1; the words split it in thirds [M: display only]
  const trend = o.extrapolation > 1 / 3 ? "follows the trend it has seen" : o.extrapolation < -1 / 3 ? "leans against the trend, expecting it to revert"
    : "carries little of the recent trend forward";
  return `${lean} · ${trend}`;
}

/**
 * WHAT IT MEANS TO DO WITH ITS LATEST BUY: the plan its own arithmetic picks
 * for that building today (plans.ts bestPlan), on the latest deed it bought
 * and still owns. Null when it has bought nothing it still holds.
 */
export function latestPlan(s: GameState, parcels: ParcelTable | null | undefined, r: Rival): { bbl: string; address: string; plan: string } | null {
  if (!parcels) return null;
  const own = new Set(r.bbls);
  for (const x of movesOf(s, r.id, Infinity)) {
    if (x.kind !== "buy" || !x.bbl || !own.has(x.bbl)) continue;
    const rec = parcels[x.bbl];
    if (!rec) return null;
    let p: ReturnType<typeof bestPlan> = null;
    try { p = bestPlan(s, parcels, r, rec); } catch { p = null; }
    return p ? { bbl: x.bbl, address: rec.address ?? x.bbl, plan: planWord(p.plan) } : null;
  }
  return null;
}
