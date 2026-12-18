/**
 * WHAT YOU SAID, WHAT IT DID (BUILD_DESK_PLAN Phase 5).
 *
 * The engine keeps what the player said when the ground broke (JobSaid: the
 * budget, the programme, the study and the pro forma on it) with the job and
 * then with the building (GameState.builtRecords). This is the one read that
 * sets the outcome beside it, for the property file and for the firm's record.
 *
 * Every "did" is a fact the engine already holds: the job's final cost and
 * opening month (BuiltRecord), the leases in the building (Holding.tenants,
 * the flats' roll), the deed's own quarterly occupancy (Holding.hist), the
 * appraisal struck the day it opened and the one the deed carries today, the
 * price it sold for (the property log). Nothing is estimated: a pair whose
 * outcome is not known yet says so, and one the record cannot answer is left
 * out.
 *
 * READ ONLY: no state, no dice.
 */
import type { BuiltClass, BuiltRecord, GameState } from "@/shared/engineTypes";
import { BUILT_CLASSES } from "@/shared/types";
import type { ParcelTable } from "@/data/types";
import { flatsRollPsf, heldOccupancy, ownedHoldingValue, resolveRec, useRentableSf } from "@/iface/gen/value";
import { firmShort } from "@/iface/gen/firm";

/** The share let the study's "months to let" is read as reaching (yourStudy.ts: about 95%). */
export const LET_MARK = 0.95;

export interface SaidRent {
  use: BuiltClass;
  /** Your rent, $/sf a year. */
  said: number;
  /** The rent on the leases signed in the building for that use, weighted by feet; null while nothing is let. */
  did: number | null;
  /** Feet let on those leases. */
  letSf: number;
  /** Feet of that use in the building. */
  sf: number;
}

export interface SaidDid {
  r: BuiltRecord;
  /** Still on your books. */
  owned: boolean;
  cost: { said: number; did: number };
  months: { said: number; did: number };
  /** One row per use you wrote a rent for; empty once the deed is sold. */
  rents: SaidRent[];
  /** The lease-up against your months; null if you wrote none or the deed is sold before it filled. */
  letUp: {
    saidM: number;
    /** Months since it opened. */
    sinceM: number;
    /** Share let today (the deed's own occupancy), 0-1; null once sold. */
    share: number | null;
    /** The month the deed's quarterly record first showed it 95% let; null if it has not. */
    reachedM: number | null;
  } | null;
  /** Your worth against the appraiser's; null if your study was unfinished. */
  worth: {
    said: number;
    /** The as-complete appraisal the day it opened. */
    opened: number | null;
    /** The appraisal the deed carries today; null once sold. */
    today: number | null;
    /** What it sold for, if you sold it. */
    sold: { m: number; price: number } | null;
  } | null;
}

/** The record of the building that stands on a lot: the last one built there. */
export function builtRecordOf(game: GameState, bbl: string): BuiltRecord | null {
  const all = game.builtRecords ?? [];
  for (let i = all.length - 1; i >= 0; i--) if (all[i].bbl === bbl) return all[i];
  return null;
}

export function saidDid(game: GameState, parcels: ParcelTable, r: BuiltRecord): SaidDid {
  const next = (game.builtRecords ?? []).find((x) => x.bbl === r.bbl && x.openedM > r.openedM);
  const h = next ? undefined : game.holdings[r.bbl];
  const rec = h ? resolveRec(parcels, game, r.bbl) : null;
  // the deed is this building while it is yours and still stands as built
  const owned = !!h && !!rec && rec.class !== "land" && rec.bldgArea > 0 && !game.developments[r.bbl];
  const study = r.said.study;

  const rents: SaidRent[] = [];
  if (owned && study?.rent) {
    for (const use of BUILT_CLASSES) {
      const said = study.rent[use];
      if (!(said! > 0)) continue;
      const sf = useRentableSf(rec!, use);
      if (!(sf > 0)) continue;
      if (use === "multifamily") {
        const letSf = sf * (h!.occ ?? 0);
        rents.push({ use, said: said!, did: letSf > 0 ? flatsRollPsf(rec!, game.econ, h!) : null, letSf, sf });
        continue;
      }
      let letSf = 0, rentYr = 0;
      for (const t of h!.tenants) {
        if ((t.use ?? rec!.class) !== use) continue;
        letSf += t.sf; rentYr += t.sf * t.rentPsf;
      }
      rents.push({ use, said: said!, did: letSf > 0 ? rentYr / letSf : null, letSf, sf });
    }
  }

  // the first quarter the deed's own record shows it full to the mark; a sale ends the record
  let reachedM: number | null = null;
  if (owned) {
    for (const row of h!.hist ?? []) {
      if (row[0] >= r.openedM && row[1] >= LET_MARK * 1000) { reachedM = row[0]; break; }
    }
  }
  const sale = (game.propertyLog?.[r.bbl] ?? [])
    .filter((e) => e.kind === "trade" && e.m >= r.openedM && (!next || e.m < next.said.startM) && e.otherParty === firmShort(game) && (e.amount ?? 0) > 0)
    .sort((a, b) => a.m - b.m)[0];
  const share = owned ? heldOccupancy(rec!, game.econ, h!) : null;
  const letUp = study?.leaseUpM !== undefined && study.leaseUpM >= 0 && (owned || reachedM !== null)
    ? { saidM: study.leaseUpM, sinceM: Math.max(0, game.month - r.openedM), share, reachedM: reachedM ?? (share !== null && share >= LET_MARK ? game.month : null) }
    : null;

  return {
    r, owned,
    cost: { said: r.said.cost, did: r.cost },
    months: { said: r.said.months, did: r.openedM - r.said.startM },
    rents,
    letUp,
    worth: r.said.yours
      ? {
        said: r.said.yours.value,
        opened: r.appraised ?? null,
        today: owned ? Math.round(ownedHoldingValue(game, parcels, h!)) : null,
        sold: sale ? { m: sale.m, price: sale.amount! } : null,
      }
      : null,
  };
}

// ---------------------------------------------------------------- the lines

export interface SaidLine {
  /** What is being compared. */
  k: string;
  said: string;
  did: string;
  /** The difference in a few words, or what is still to come. */
  note?: string;
  tone?: "bad" | "good";
}

const usdS = (n: number) => {
  const a = Math.abs(n), sign = n < 0 ? "−" : "";
  return a >= 1e9 ? `${sign}$${(a / 1e9).toFixed(2)}B` : a >= 1e6 ? `${sign}$${(a / 1e6).toFixed(2)}M` : a >= 1e3 ? `${sign}$${Math.round(a / 1e3)}K` : `${sign}$${Math.round(a)}`;
};
const mo = (n: number) => `${n} month${n === 1 ? "" : "s"}`;
const pctOf = (d: number, base: number) => (base > 0 ? `${Math.abs(Math.round((d / base) * 100))}%` : "");
const USE_WORD: Record<BuiltClass, string> = { office: "office", retail: "shops", multifamily: "flats", industrial: "industrial" };

/** The pairs, in words and figures: cost, time, each rent, the lease-up, the worth. A pair the record cannot answer is not in the list. */
export function saidLines(x: SaidDid, monthName: (m: number) => string): SaidLine[] {
  const out: SaidLine[] = [];
  {
    const d = x.cost.did - x.cost.said;
    const flat = Math.abs(d) < Math.max(1000, x.cost.said * 0.005);
    out.push({
      k: "Cost", said: usdS(x.cost.said), did: usdS(x.cost.did),
      note: flat ? "on budget" : `${usdS(Math.abs(d))} (${pctOf(d, x.cost.said)}) ${d > 0 ? "over" : "under"}`,
      tone: flat ? undefined : d > 0 ? "bad" : "good",
    });
  }
  {
    const d = x.months.did - x.months.said;
    out.push({
      k: "Time to build", said: mo(x.months.said), did: mo(x.months.did),
      note: d === 0 ? "on programme" : `${mo(Math.abs(d))} ${d > 0 ? "late" : "early"}`,
      tone: d > 0 ? "bad" : d < 0 ? "good" : undefined,
    });
  }
  for (const r of x.rents) {
    const d = r.did === null ? 0 : r.did - r.said;
    const flat = Math.abs(d) < r.said * 0.005;
    out.push({
      k: `Rent, ${USE_WORD[r.use]}`, said: `$${r.said.toFixed(2)}`,
      did: r.did === null ? "nothing let yet" : `$${r.did.toFixed(2)}`,
      note: r.did === null ? undefined
        : `${flat ? "as you said" : `${pctOf(d, r.said)} ${d > 0 ? "above" : "below"}`}, on ${Math.round((r.letSf / Math.max(1, r.sf)) * 100)}% of the space`,
      tone: r.did === null || flat ? undefined : d > 0 ? "good" : "bad",
    });
  }
  if (x.letUp) {
    const u = x.letUp;
    const took = u.reachedM !== null ? Math.max(0, u.reachedM - x.r.openedM) : null;
    out.push({
      k: "95% let", said: `in ${mo(u.saidM)}`,
      did: took !== null ? `within ${mo(took)}` : `${Math.round((u.share ?? 0) * 100)}% after ${mo(u.sinceM)}`,
      note: took !== null ? `by ${monthName(u.reachedM!)}`
        : u.sinceM > u.saidM ? `${mo(u.sinceM - u.saidM)} past your date` : `${mo(u.saidM - u.sinceM)} of your time left`,
      tone: took !== null ? (took <= u.saidM ? "good" : "bad") : u.sinceM > u.saidM ? "bad" : undefined,
    });
  }
  if (x.worth) {
    const w = x.worth;
    const did = w.sold ? w.sold.price : w.today ?? w.opened;
    if (did !== null) {
      const d = did - w.said;
      out.push({
        k: "Worth", said: usdS(w.said),
        did: w.sold ? `sold for ${usdS(w.sold.price)}` : usdS(did),
        note: w.sold ? monthName(w.sold.m)
          : w.today !== null ? `the appraiser today${w.opened !== null ? `; ${usdS(w.opened)} the day it opened` : ""}`
          : "the appraiser, the day it opened",
        tone: Math.abs(d) < w.said * 0.005 ? undefined : d > 0 ? "good" : "bad",
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------- the record across jobs (5.3)

export interface BuilderRecord {
  /** Every building the player has built, newest first, each with its pairs. */
  rows: { x: SaidDid; address: string; lines: SaidLine[] }[];
  /** Sums across them. Each is over the buildings that can answer it (`n`); a sum over none is null. */
  sum: {
    n: number;
    /** All the jobs' costs against all their budgets: +0.06 is six percent over. */
    cost: number;
    /** Buildings that opened later than the programme said, and the months lost in all. */
    late: number; lateMonths: number;
    /** The rent on the leases signed against the rent said, weighted by the feet let; null while nothing is let. */
    rent: { pct: number; n: number } | null;
    /** Of the buildings whose date has come or that have filled: how many were 95% let inside the months said. */
    letUp: { made: number; n: number } | null;
    /** Worth said against the appraiser's figure or the sale price, summed over the buildings with both. */
    worth: { pct: number; n: number } | null;
  };
}

/** The player's record as a forecaster: every building built, what was said and what it did, and the sums. */
export function builderRecord(game: GameState, parcels: ParcelTable, monthName: (m: number) => string): BuilderRecord {
  const rows = [...(game.builtRecords ?? [])].reverse().map((r) => {
    const x = saidDid(game, parcels, r);
    return { x, address: parcels[r.bbl]?.address ?? r.bbl, lines: saidLines(x, monthName) };
  });
  let said = 0, did = 0, late = 0, lateMonths = 0;
  let rentSaid = 0, rentDid = 0, rentN = 0;
  let made = 0, judged = 0;
  let wSaid = 0, wDid = 0, wN = 0;
  for (const { x } of rows) {
    said += x.cost.said; did += x.cost.did;
    const d = x.months.did - x.months.said;
    if (d > 0) { late++; lateMonths += d; }
    let any = false;
    for (const r of x.rents) if (r.did !== null && r.letSf > 0) { rentSaid += r.said * r.letSf; rentDid += r.did * r.letSf; any = true; }
    if (any) rentN++;
    if (x.letUp) {
      const took = x.letUp.reachedM !== null ? x.letUp.reachedM - x.r.openedM : null;
      if (took !== null) { judged++; if (took <= x.letUp.saidM) made++; }
      else if (x.letUp.sinceM > x.letUp.saidM) judged++;
    }
    if (x.worth) {
      const v = x.worth.sold ? x.worth.sold.price : x.worth.today ?? x.worth.opened;
      if (v !== null) { wSaid += x.worth.said; wDid += v; wN++; }
    }
  }
  return {
    rows,
    sum: {
      n: rows.length,
      cost: said > 0 ? did / said - 1 : 0,
      late, lateMonths,
      rent: rentSaid > 0 ? { pct: rentDid / rentSaid - 1, n: rentN } : null,
      letUp: judged > 0 ? { made, n: judged } : null,
      worth: wSaid > 0 ? { pct: wDid / wSaid - 1, n: wN } : null,
    },
  };
}
