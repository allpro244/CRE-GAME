// WHAT THE PLAYER SEES OF A FIRM (COMPETITORS_REBUILD_PLAN.md §11): its
// mandate, its money and clocks, its book, what it believes against the
// market, and who runs it. Every line is read off the engine's own state —
// the books (rivals.ts), the loan record (rivalDebt.ts), the firm's beliefs
// (beliefs.ts) and its mind (firmMind.ts). Display only: nothing here can
// move the economy, and nothing here draws.
//
// The one thing never shown is the firm's walk-away on a deal
// (COMPETITORS_DATA_MODEL.md, decision 3): everything it is made of is.
import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, GameState, Rival } from "./types";
import { BUILT_CLASSES, START_YEAR } from "./types";
import { mindOf, mandateLine, capitalLabel, planWord, type FirmMind } from "./firmMind";
import { lineRoom, contractedEquity, dealCallable, dealRoom } from "./rivals";
import { rowsOf } from "./rivalDebt";
import { beliefOf } from "./beliefs";

type Parcels = Record<string, ParcelRecord>;

export interface FirmPosition {
  cash: number;
  /** What it could still draw on its corporate line. */
  line: number;
  /** Equity already promised to deals under contract. */
  committed: number;
  /** Capital its investors have promised and it has not yet called. */
  uncalled: number;
  debt: number;
  /** Loans maturing in the next two years: how many and how much. */
  maturing: { n: number; balance: number; firstM?: number };
  /** Deals its team can still take on now (Infinity for a firm the old roster held to no count). */
  teamRoom: number;
  /** The largest share of its book in one district, and the district. */
  topDistrict?: { key: string; share: number };
  /** Its book by class, deeds. */
  book: Partial<Record<BuiltClass | "land", number>>;
  /** Months to the end of the investment period and of the fund (closed-end vehicles). */
  clock?: { investLeftM: number; lifeLeftM: number };
}

export function positionOf(s: GameState, parcels: Parcels | null | undefined, r: Rival): FirmPosition {
  const m = mindOf(s, r);
  const rows = rowsOf(s, r);
  let n = 0, bal = 0, firstM: number | undefined;
  for (const x of rows) {
    if (x.maturityM - s.month > 24 || !(x.balance > 0)) continue;
    n++; bal += x.balance;
    firstM = firstM === undefined ? x.maturityM : Math.min(firstM, x.maturityM);
  }
  const book: FirmPosition["book"] = {};
  const byD = new Map<string, number>();
  for (const b of r.bbls) {
    const rec = parcels?.[b];
    if (!rec) continue;
    const k = rec.class === "land" || !rec.bldgArea ? "land" : (rec.class as BuiltClass);
    book[k] = (book[k] ?? 0) + 1;
    if (rec.district) byD.set(rec.district, (byD.get(rec.district) ?? 0) + 1);
  }
  let topDistrict: FirmPosition["topDistrict"];
  for (const [key, c] of byD) if (!topDistrict || c > topDistrict.share) topDistrict = { key, share: c };
  if (topDistrict) topDistrict.share = topDistrict.share / Math.max(1, r.bbls.length);
  const clock = m.horizon.kind === "closed_end"
    ? { investLeftM: m.horizon.investEndM - s.month, lifeLeftM: m.horizon.endM - s.month }
    : undefined;
  return {
    cash: r.cash,
    line: parcels ? Math.max(0, lineRoom(s, r, r.aum ?? 0, r.markNoi ?? 0, r.markLand ?? 0)) : 0,
    committed: parcels ? contractedEquity(s, parcels, r) : 0,
    uncalled: dealCallable(s, r),
    debt: r.debt,
    maturing: { n, balance: bal, firstM },
    teamRoom: dealRoom(s, r),
    topDistrict, book, clock,
  };
}

/** What the firm believes of each class against what the published survey says (the town's anonymous trade). */
export function beliefRows(s: GameState, r: Rival): { k: BuiltClass; g: number; gStreet: number; vac: number; vacStreet: number; cap: number; capStreet: number; comps: number }[] {
  return BUILT_CLASSES.map((k) => {
    const b = beliefOf(s, r, k), st = beliefOf(s, null, k);
    return { k, g: b.g, gStreet: st.g, vac: b.vac, vacStreet: st.vac, cap: b.cap, capStreet: st.cap, comps: b.nC };
  });
}

/** The card's headline lines, in plain words. */
export function cardLines(s: GameState, r: Rival): { mandate: string; fund?: string; edge: string; plans: string; people: string[] } {
  const m: FirmMind = mindOf(s, r);
  const fund = r.fundSize
    ? `Fund ${r.funds ?? 1}, $${(r.fundSize / 1e6).toFixed(0)}M, ${START_YEAR + Math.floor((r.fundM ?? r.bornM) / 12)} vintage`
      + (m.horizon.kind === "closed_end" ? ` · ends ${START_YEAR + Math.floor(m.horizon.endM / 12)}` : "")
      + (r.fundDeployed !== undefined ? ` · ${Math.round(100 * r.fundDeployed / r.fundSize)}% invested` : "")
    : m.horizon.kind === "closed_end" ? `A closed-end vehicle ending ${START_YEAR + Math.floor(m.horizon.endM / 12)}` : undefined;
  const edge = [
    m.edge.buildCost < 1 ? `its own crews (builds at ${Math.round(100 * m.edge.buildCost)}% of a contractor's price)` : "",
    m.edge.leaseMonths !== 1 ? `lets space in ${Math.round(100 * m.edge.leaseMonths)}% of the market's time` : "",
  ].filter(Boolean).join(" · ") || "no edge on its record yet";
  return {
    mandate: mandateLine(m, s.econ.indexRate),
    fund,
    edge,
    plans: m.box.plans.map(planWord).join(", "),
    people: m.people.map((p) => `${p.name}, ${p.role.toLowerCase()} — ${p.from}`),
  };
}

export { capitalLabel };
