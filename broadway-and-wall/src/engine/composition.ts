// WHO OWNS THE TOWN — the sourced ownership tables and the pure arithmetic on
// them (COMPETITORS_REBUILD_PLAN.md §9, step 2b of the competitor rebuild).
//
// For each built deed the tables say what share of it each kind of owner
// holds: REITs, pensions and core funds, value-add funds, foreign money,
// syndicators and private operators (the firms), and the nonprofits,
// occupiers, individual landlords and one-building LLCs (the holders). The
// count of firms comes from Census CBP establishments per head. Seats go to
// the kinds by largest remainder, and deeds are dealt by running quotas.
//
// Pure: no RNG, no state, no draws. The opening deals the town's firms from
// it (rivals.ts initRivals).
// tools/town-mix.mjs prints it per map size, and test/town-mix.mjs holds its
// numbers.
//
// Tags: [S] sourced, [S~] sourced but approximate, [D] derived from sourced
// numbers (the sum is shown), [E] an engine constant (cited), [J] a stated
// judgement with no number of its own. [S] values are from the research note
// behind step 2b ("Who owns US commercial real estate", 2026-12-03), section
// given each time, or from the primary source named beside them.
import type { BuiltClass } from "./types";
import { capitalRow, type CapitalSource } from "./firmMind";
import { FIRM_CEILING_MAX } from "./rivals";

// ------------------------------------------------------------------ parties

/** The kinds of money that get a seat at the opening. */
export type FirmKind = Extract<CapitalSource,
  "reit_listed" | "reit_nontraded" | "pension_sma" | "core_open_end"
  | "value_add_fund" | "cross_border" | "syndicator" | "private_operator">;
/** Who holds the rest: they stay in the owners.ts register until step 8. */
export type HolderKind = "nonprofit" | "occupier" | "individual" | "local_llc";
export type Party = FirmKind | HolderKind;
export type Shares = Record<Party, number>;

export const FIRM_KINDS: FirmKind[] = ["reit_listed", "reit_nontraded", "pension_sma", "core_open_end",
  "value_add_fund", "cross_border", "syndicator", "private_operator"];
export const HOLDER_KINDS: HolderKind[] = ["nonprofit", "occupier", "individual", "local_llc"];
/** Every party, in the order ties go. */
export const PARTIES: Party[] = (FIRM_KINDS as Party[]).concat(HOLDER_KINDS);

/** Kinds of the same money: a kind with no seat folds into a seated one of its own family. */
const FAMILY: Record<FirmKind, string> = {
  reit_listed: "reit", reit_nontraded: "reit", pension_sma: "inst", core_open_end: "inst",
  value_add_fund: "repe", cross_border: "foreign", syndicator: "private", private_operator: "private",
};

// ------------------------------------------------------------------ tables

/**
 * OWNER TYPE BY BUILDING SIZE, % of floorspace: REIT, corporation /
 * partnership / LLC, individual. CBECS 2018 microdata, table 4b of the
 * research note [S]. A band runs up to and includes `maxSf`, as CBECS's do
 * ("1,001 to 5,000 square feet"). Government is the rest of each row and is
 * left out: it is not investable stock.
 */
export const CBECS_4B: { maxSf: number; reit: number; corp: number; indiv: number }[] = [
  { maxSf: 5e3, reit: 4, corp: 26, indiv: 41 },
  { maxSf: 1e4, reit: 4, corp: 26, indiv: 35 },
  { maxSf: 2.5e4, reit: 4, corp: 30, indiv: 27 },
  { maxSf: 5e4, reit: 5, corp: 33, indiv: 23 },
  { maxSf: 1e5, reit: 6, corp: 30, indiv: 13 },
  { maxSf: 2e5, reit: 9, corp: 32, indiv: 14 },
  { maxSf: 5e5, reit: 14, corp: 37, indiv: 11 },
  { maxSf: 1e6, reit: 15, corp: 45, indiv: 7 },
  { maxSf: Infinity, reit: 22, corp: 42, indiv: 7 },
];

/**
 * NONPROFIT SHARE of private investable floorspace: nonprofit / religious /
 * academic 6.8% over the 90.3% that is not government (CBECS 2018, table 1a)
 * [D] = 7.53%.
 */
export const NP = 6.8 / (100 - 9.7);

/**
 * HOW MUCH OF ITS OWN BUILDING AN OWNER OCCUPIES, by owner type: "owner
 * occupies some space" over the type's floorspace (CBECS 2018, table 1a):
 * corporations 22.7 / 43.5, individuals 17.0 / 28.9 [D].
 */
export const OCC_SOME = { corp: 22.7 / 43.5, indiv: 17.0 / 28.9 };

/** Private owners' occupied share of investable floorspace: (3.1 + 22.7 + 17.0) / (11.0 + 43.5 + 28.9) (CBECS 2018, table 1a) [D] = .5132. */
const PRIVATE_OCC = (3.1 + 22.7 + 17.0) / (11.0 + 43.5 + 28.9);

/**
 * THE CLASS FACTOR on occupancy: the class's private-owner occupied share
 * (CBECS 2018, table 4a, private column: office 45.8%, retail 41.5%,
 * warehouse 51.3%) [S] over the private aggregate [D]. CBECS counts no
 * apartments. Their tenants are households, not the owner, so multifamily
 * is taken as 0 [J]: no sourced number gives it.
 */
export const CLASS_OCC: Record<BuiltClass, number> = {
  office: 45.8 / 100 / PRIVATE_OCC,
  retail: 41.5 / 100 / PRIVATE_OCC,
  industrial: 51.3 / 100 / PRIVATE_OCC,
  multifamily: 0,
};

/**
 * WHAT KIND OF REIT. Nareit, REITs by the Numbers (2026): all REITs hold
 * $4.5T gross, public REITs $2.5T [S]; Blue Vault: non-traded REITs $174.1B
 * (Sep 2025) [S~]. Private REITs are the rest [D]; they go to the
 * institutional kinds [J].
 */
export const REIT_SPLIT = { listed: 2.5 / 4.5, nontraded: 0.1741 / 4.5, private: (4.5 - 2.5 - 0.1741) / 4.5 };

/**
 * CORE FUNDS' SHARE OF INSTITUTIONAL MONEY: NCREIF ODCE $277.5B gross (4Q
 * 2025) over the NCREIF NPI universe $906B (1Q 2026) [D] = .306. The rest is
 * separate accounts (pension_sma).
 */
export const CORE_OF_INST = 277.5 / 906;

/**
 * WHO OWNS WHAT, BY ASSET SIZE: MSCI RCA 2001-2023, Koijen, Shah & Van
 * Nieuwerburgh, ABFER 2025 slide 9, read off the chart to about a point
 * [S~]. Bands run up to `maxV` (exclusive) in 2012 dollars (RCA's
 * mid-sample). Columns: local and national owner-operators, users,
 * individuals, REITs, private-equity funds, institutions, foreign. Below
 * RCA's $2.5M floor the first row is carried down [J].
 */
export const KSV9: { maxV: number; oodl: number; oodn: number; user: number; indiv: number; reit: number; repe: number; inst: number; foreign: number }[] = [
  { maxV: 10e6, oodl: 49, oodn: 28, user: 9, indiv: 4, reit: 3, repe: 2, inst: 3, foreign: 2 },
  { maxV: 25e6, oodl: 30, oodn: 37, user: 11, indiv: 3, reit: 6, repe: 5, inst: 5, foreign: 3 },
  { maxV: 50e6, oodl: 18, oodn: 44, user: 8, indiv: 4, reit: 8, repe: 7, inst: 8, foreign: 4 },
  { maxV: 100e6, oodl: 11, oodn: 45, user: 6, indiv: 4, reit: 8, repe: 9, inst: 11, foreign: 6 },
  { maxV: 250e6, oodl: 6, oodn: 36, user: 6, indiv: 3, reit: 13, repe: 11, inst: 17, foreign: 9 },
  { maxV: Infinity, oodl: 4, oodn: 23, user: 9, indiv: 1, reit: 17, repe: 12, inst: 16, foreign: 17 },
];

/**
 * PROPERTY LESSORS PER 100,000 PEOPLE, by size of place: Census County
 * Business Patterns 2023 (employer establishments, NAICS 531110 apartments,
 * 531120 nonresidential, 531130 storage, 531190 other) and Nonemployer
 * Statistics 2023 (NES 5311), pooled over each tier's areas, on Vintage 2024
 * CBSA population [S]. `popM` is the tier's people in millions and `areas`
 * its number of places; a tier sits at its mean, popM / areas [D].
 */
export const CBP_TIERS: { tier: string; popM: number; areas: number; apt: number; nonres: number; storage: number; other: number; nes: number }[] = [
  { tier: "micropolitan", popM: 28.1, areas: 538, apt: 17.9, nonres: 6.9, storage: 3.0, other: 2.2, nes: 373 },
  { tier: "metro <100k", popM: 2.0, areas: 24, apt: 21.1, nonres: 10.8, storage: 5.2, other: 3.1, nes: 431 },
  { tier: "100-250k", popM: 27.2, areas: 169, apt: 18.5, nonres: 8.5, storage: 5.0, other: 3.4, nes: 385 },
  { tier: "250-500k", popM: 30.3, areas: 84, apt: 18.3, nonres: 9.0, storage: 5.8, other: 3.1, nes: 369 },
  { tier: "500k-1M", popM: 41.4, areas: 56, apt: 17.8, nonres: 8.9, storage: 6.1, other: 2.6, nes: 370 },
  { tier: "1-2.5M", popM: 49.0, areas: 29, apt: 20.0, nonres: 9.3, storage: 5.9, other: 2.1, nes: 363 },
  { tier: "2.5-5M", popM: 52.7, areas: 15, apt: 21.8, nonres: 10.2, storage: 5.9, other: 2.8, nes: 360 },
  { tier: "5M+", popM: 88.1, areas: 10, apt: 30.7, nonres: 14.1, storage: 5.8, other: 2.2, nes: 485 },
];

/**
 * SYNDICATIONS: SEC Form D 2025, new real-estate notices: 4,038 a year
 * [S]; median target $5.3M and median sold at filing $2.5M [S~]. The four
 * classes' stock (Nareit, Q2 2021, as the Real Estate Roundtable printed it
 * in 2024): multifamily 3.8, office 3.2, retail 2.9, industrial 2.4 $T [S~].
 * Nareit has put out no later total, so a 2025 flow sits over a 2021 stock.
 */
export const FORM_D_2025 = { offerings: 4038, medianTargetM: 5.3, medianSoldM: 2.5 };
export const FOUR_CLASS_STOCK_T = 3.8 + 3.2 + 2.9 + 2.4;

/**
 * THE SYNDICATORS' SHARE OF THE STOCK: a year's raises × the years a deal is
 * held, grossed up by its debt, over the stock [D]. Hold and leverage are the
 * middle of the syndicator row in firmMind.ts CAPITAL (hold 5-7 years, ltv
 * .60-.75) [E]. With the median target: 4,038 × 6 × $5.3M / (1 - .675) /
 * $12.3T = 3.21% [S~][D]; with the median sold, 1.52% (the low end).
 *
 * A function, not a module constant: it reads firmMind.ts CAPITAL, and the
 * worker bundle's import cycle runs this module before firmMind's (a module-
 * level call threw in the playable's town worker).
 */
export function syndicatorShare(raiseM: number = FORM_D_2025.medianTargetM): number {
  const row = capitalRow("syndicator");
  const hold = (row.hold![0] + row.hold![1]) / 2;
  const ltv = (row.ltv[0] + row.ltv[1]) / 2;
  return FORM_D_2025.offerings * hold * raiseM / (1 - ltv) / (FOUR_CLASS_STOCK_T * 1e6);
}

/**
 * TOWN DOLLARS TO RCA DOLLARS: the engine's reference dollars are table
 * (2024) dollars, as value.ts reads them; RCA's bands are near 2012. CPI-U
 * annual average 229.6 (2012) over 313.7 (2024), BLS [S]: the same figures
 * value.ts uses for its table dollars (value.ts:4065).
 */
export const CPI_2012_PER_2024 = 229.6 / 313.7;

// ------------------------------------------------------------- the count

/** A CBP column at this population: through every tier's mean, straight in ln(pop) [D]; clamped at both ends. */
function tierRead(pop: number, col: (t: (typeof CBP_TIERS)[number]) => number): number {
  const mean = (t: (typeof CBP_TIERS)[number]) => t.popM * 1e6 / t.areas;
  const T = CBP_TIERS;
  if (pop <= mean(T[0])) return col(T[0]);
  for (let i = 1; i < T.length; i++) {
    if (pop > mean(T[i])) continue;
    const u = Math.log(pop / mean(T[i - 1])) / Math.log(mean(T[i]) / mean(T[i - 1]));
    return col(T[i - 1]) + u * (col(T[i]) - col(T[i - 1]));
  }
  return col(T[T.length - 1]);
}

/** Investor firms per 100,000 people: CBP apartment plus nonresidential lessors (531110 + 531120) [D]. */
export const cbpRate = (pop: number): number => tierRead(pop, (t) => t.apt + t.nonres);

/**
 * THE EMPLOYER SHARE of lessor businesses: CBP 5311 over CBP 5311 plus NES
 * 5311 [D]. It splits local owner-operators into firms (employers) and
 * one-building LLCs (holders). A count share used as a value share [J].
 */
export function empShare(pop: number): number {
  const cbp = tierRead(pop, (t) => t.apt + t.nonres + t.storage + t.other);
  return cbp / (cbp + tierRead(pop, (t) => t.nes));
}

/** Nonemployer lessors this town would have (NES 5311 per head) [D]. Reported, not enforced. */
export const nesLessors = (pop: number): number => tierRead(pop, (t) => t.nes) * pop / 1e5;

/**
 * HOW MANY INVESTOR FIRMS: CBP's count for the town, held under the street's
 * ceiling less the builders the town opens with (rivals.ts FIRM_CEILING_MAX
 * [E]; builders from dev.ts `openingBuilders`, which CBP 5311 does not count).
 */
export function cbpFirms(pop: number, builders0: number): number {
  return Math.min(Math.round(cbpRate(pop) * pop / 1e5), FIRM_CEILING_MAX - builders0);
}

// ------------------------------------------------------------- the deed

/** The CBECS floor-area band a building falls in. */
export const cbecsBand = (sf: number): number => CBECS_4B.findIndex((b) => sf <= b.maxSf);
/** The KSV value band, for a value in 2012 dollars. */
export const ksvBand = (v12: number): number => KSV9.findIndex((b) => v12 < b.maxV);
/** A town-dollar value in RCA's 2012 dollars. */
export const rcaDollars = (v: number, dollarLevel: number): number => v / dollarLevel * CPI_2012_PER_2024;

/**
 * WHO OWNS THIS DEED, as shares that sum to 1. `v12` is its value in 2012
 * dollars, `emp` the town's employer share. Syndicators are 0 here: their
 * share is carved out of the private operators town-wide (`townTarget`).
 * `repe` false is the street before the opportunity funds (setup.ts FIELDS
 * "prefunds"): KSV's private-equity column is dropped and the row
 * renormalised over the rest [J].
 */
export function shareOf(d: { k: BuiltClass; sf: number; v12: number }, emp: number, repe = true): Shares {
  const b = CBECS_4B[cbecsBand(d.sf)];
  const rci = b.reit + b.corp + b.indiv;
  const pR = (1 - NP) * b.reit / rci, pC = (1 - NP) * b.corp / rci, pI = (1 - NP) * b.indiv / rci;
  const occC = Math.min(1, OCC_SOME.corp * CLASS_OCC[d.k]);
  const occI = Math.min(1, OCC_SOME.indiv * CLASS_OCC[d.k]);
  // the corporate space leased to others, split by who owns that size of asset;
  // users, individuals and REITs are dropped: CBECS already counts them [J]
  const pCL = pC * (1 - occC);
  const r = KSV9[ksvBand(d.v12)];
  const pe = repe ? r.repe : 0;
  const t = r.oodl + r.oodn + pe + r.inst + r.foreign;
  const inst = pR * REIT_SPLIT.private + pCL * r.inst / t;
  return {
    reit_listed: pR * REIT_SPLIT.listed,
    reit_nontraded: pR * REIT_SPLIT.nontraded,
    pension_sma: inst * (1 - CORE_OF_INST),
    core_open_end: inst * CORE_OF_INST,
    value_add_fund: pCL * pe / t,
    cross_border: pCL * r.foreign / t,
    syndicator: 0,
    private_operator: pCL * (r.oodn + r.oodl * emp) / t,
    nonprofit: NP,
    occupier: pC * occC + pI * occI,
    individual: pI * (1 - occI),
    local_llc: pCL * r.oodl * (1 - emp) / t,
  };
}

// ------------------------------------------------------------- the town

export interface TownDeed { id: string; k: BuiltClass; sf: number; v: number }
export interface ShareRow extends TownDeed { s: Shares }
export interface TownTarget {
  emp: number;
  /** The built stock, town $. */
  stock: number;
  /** The syndicators' cut of the private operators' share, the same on every deed. */
  synCut: number;
  /** Expected value per party, town $. */
  value: Shares;
  /** Expected deeds per party: the sum of its shares (what seats are apportioned on). */
  deeds: Shares;
  rows: ShareRow[];
}

const zeros = (): Shares => Object.fromEntries(PARTIES.map((p) => [p, 0])) as Shares;

/**
 * THE TOWN'S TARGET: every deed's shares, then the syndicators' slice of
 * the stock (syndicatorShare(), never more than the private operators hold)
 * carved pro rata out of the private operators on every deed. `repe` as in
 * `shareOf`.
 */
export function townTarget(deeds: TownDeed[], pop: number, dollarLevel: number, repe = true): TownTarget {
  const emp = empShare(pop);
  const rows: ShareRow[] = deeds.map((d) => ({ ...d, s: shareOf({ k: d.k, sf: d.sf, v12: rcaDollars(d.v, dollarLevel) }, emp, repe) }));
  let stock = 0, po = 0;
  for (const r of rows) { stock += r.v; po += r.v * r.s.private_operator; }
  const synCut = po > 0 ? Math.min(po, syndicatorShare() * stock) / po : 0;
  const value = zeros(), count = zeros();
  for (const r of rows) {
    r.s.syndicator = r.s.private_operator * synCut;
    r.s.private_operator -= r.s.syndicator;
    for (const p of PARTIES) { value[p] += r.v * r.s[p]; count[p] += r.s[p]; }
  }
  return { emp, stock, synCut, value, deeds: count, rows };
}

/**
 * SEATS BY LARGEST REMAINDER (Hamilton): each key its whole quota, then one
 * more seat to the largest fractions until `n` are given. Ties go to the
 * larger weight, then in the order given.
 */
export function apportion<K extends string>(n: number, w: Record<K, number>): Record<K, number> {
  const keys = Object.keys(w) as K[];
  const tot = keys.reduce((a, k) => a + w[k], 0);
  const out = Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  if (!(tot > 0) || n <= 0) return out;
  const q = (k: K) => n * w[k] / tot;
  for (const k of keys) out[k] = Math.floor(q(k));
  let left = n - keys.reduce((a, k) => a + out[k], 0);
  const frac = (k: K) => q(k) - Math.floor(q(k));
  for (const k of [...keys].sort((a, b) => frac(b) - frac(a) || w[b] - w[a])) {
    if (left <= 0) break;
    out[k]++; left--;
  }
  return out;
}

/**
 * A DEED'S SHARES ONCE THE SEATS ARE KNOWN. A kind with no seat hands its
 * share to a seated kind of the same money (the first in FIRM_KINDS order).
 * With none, its share stays with the holders, pro rata to theirs [J].
 */
export function foldShares(s: Shares, seats: Partial<Record<FirmKind, number>>): Shares {
  const o = { ...s };
  for (const k of FIRM_KINDS) {
    if ((seats[k] ?? 0) > 0 || !(o[k] > 0)) continue;
    const sib = FIRM_KINDS.find((j) => j !== k && FAMILY[j] === FAMILY[k] && (seats[j] ?? 0) > 0);
    if (sib) o[sib] += o[k];
    else {
      const h = HOLDER_KINDS.reduce((a, j) => a + o[j], 0);
      for (const j of HOLDER_KINDS) o[j] += o[k] * o[j] / h;
    }
    o[k] = 0;
  }
  return o;
}

/**
 * A RUNNING QUOTA: each item, in the order given, to the key furthest behind,
 * the most expected value (this item included) not yet dealt to it. A key
 * with no share in an item never takes it. Ties go in `keys` order. Each key
 * stays within one item of its expected value at every step.
 */
function runningQuota<K extends string>(items: { v: number; s: Record<K, number> }[], keys: K[]): K[] {
  const exp = Object.fromEntries(keys.map((k) => [k, 0])) as Record<K, number>;
  const got = { ...exp };
  return items.map(({ v, s }) => {
    let best = keys[0], gap = -Infinity;
    for (const k of keys) {
      if (!(s[k] > 0)) continue;
      const g = exp[k] + v * s[k] - got[k];
      if (g > gap) { gap = g; best = k; }
    }
    got[best] += v;
    for (const k of keys) exp[k] += v * s[k];
    return best;
  });
}

/**
 * DEAL THE DEEDS, NO DICE: two running quotas. Deeds go largest first, ties
 * by id.
 *
 * First, whether the firms hold a deed or which kind of holder does. Deeds
 * are grouped in cells (CBECS floor-area band x class) and dealt cell by
 * cell, so the firms together, and each kind of holder, end every cell within
 * one deed of their target: the firms own the big buildings the data says
 * they own.
 *
 * Then which kind of firm: the firms' deeds, town-wide, each to the seated
 * kind furthest behind on its share of the firms' part of the deed. So each
 * kind ends within one deed of its share of the town. Dealt per cell instead,
 * a kind with a seat or two is owed a part of a deed in most cells and the
 * largest kind takes what is left over: on the town, private operators held
 * 62.5% of the firms' value against a target of 45.5% (seed 7919) [J].
 *
 * Returns the party for each deed id.
 */
export function dealDeeds(rows: ShareRow[], seats: Partial<Record<FirmKind, number>>): Record<string, Party> {
  const kinds = FIRM_KINDS.filter((k) => (seats[k] ?? 0) > 0);
  const byValue = (a: ShareRow, b: ShareRow) => b.v - a.v || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  const cells = new Map<string, ShareRow[]>();
  for (const r of rows) {
    const key = `${cbecsBand(r.sf)}:${r.k}`;
    const c = cells.get(key);
    if (c) c.push(r); else cells.set(key, [r]);
  }
  const out: Record<string, Party> = {};
  const firmRows: { r: ShareRow; s: Shares; firm: number }[] = [];
  for (const cell of cells.values()) {
    const items = cell.sort(byValue).map((r) => {
      const s = foldShares(r.s, seats);
      return { r, s, firm: kinds.reduce((a, k) => a + s[k], 0) };
    });
    const who = runningQuota(items.map(({ r, s, firm }) => ({ v: r.v, s: { ...s, firm } })), ["firm" as const, ...HOLDER_KINDS]);
    who.forEach((p, i) => { if (p === "firm") firmRows.push(items[i]); else out[items[i].r.id] = p; });
  }
  firmRows.sort((a, b) => byValue(a.r, b.r));
  const kind = runningQuota(firmRows.map(({ r, s, firm }) => ({
    v: r.v, s: Object.fromEntries(kinds.map((k) => [k, s[k] / firm])) as Record<FirmKind, number>,
  })), kinds);
  kind.forEach((k, i) => { out[firmRows[i].r.id] = k; });
  return out;
}
