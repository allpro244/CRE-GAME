// Leasing: named tenants, inbound LOIs scaled by demand and the cycle,
// counters, TI/LC signing costs, renewals where the incumbent weighs the
// market against moving costs, and rollover risk that clusters.
// Multifamily skips all of this and runs aggregate occupancy.
import { TRADE_TO_INDUSTRY, INDUSTRY_INDEX, type Floor } from "./industries";
import { flatRollStep } from "./citygov";
import { why, whyTenantBooks } from "./why";
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { Approach, AutoLeaseEntry, BuiltClass, Condition, Credit, DeskDigest, GameState, Holding, LeasingPlan, Listing, LOI, PlanRow, Sector } from "./types";
import { logBooks, accrueToDeed, moveDeposit, monthLabel, serviceSpec, planSpec, SVC_SPEED, SVC_START, SECTOR_CLASSES, cloneState, CREDIT_LABEL, madopt, memoCheck, sameData, sameSupply, supplyStamp, type SupplyStamp, clonePlain } from "./types";
import type { Econ, Tenant } from "./types";
import { rng, rrange, recordDeal, openingVac, CONC_DEPTH, industryStress, industryPull, INDUSTRY_LABEL, noteTenantSfChange, reletMonths, reletLag, labourSlack, RENT_BASE, turnoverYr } from "./market";

const clampL = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Bare clamp so tools/rails.mjs can see the block-premium guards. */
function clamp(v: number, a: number, b: number) { return Math.max(a, Math.min(b, v)); }

/**
 * The package the tenant can get elsewhere, on the concession dial (0 = the
 * comps signed with no package, 1 = the package at CONC_DEPTH): the market
 * tick's `concIdx` (the comps read back), else the comps' own face over
 * effective (`compsPackage`). Undefined when neither has been read.
 */
function signedPackageDial(e: GameState["econ"], k: BuiltClass): number | undefined {
  const c = e.concIdx?.[k];
  if (c !== undefined && Number.isFinite(c)) return c;
  if (!((e.rentIdx?.[k] ?? 0) > 0)) return undefined;
  return Math.min(1, compsPackage(e, k as Comm) / CONC_DEPTH);
}

/**
 * Same tightness the counter path uses — do not invent a second one.
 *
 * The landlord's leverage is the package the comps signed at: none signed
 * (dial 0) and a tenant has no better offer down the street (+0.35); the
 * package at its full depth (dial 1) and every landlord is buying the deal
 * (-0.30). Linear between those two ends, which are the guard range this
 * read always had [K: shape, stated, not tuned]. It hard-coded a "natural"
 * vacancy per class and read vacancy against it (retired 2026-11-07: there is
 * no vacancy norm). No read yet: no lean either way (0).
 */
function vacancyTight(s: GameState, use?: BuiltClass): number {
  const c = signedPackageDial(s.econ, use ?? "office");
  return c === undefined ? 0 : TIGHT_AT_NO_PACKAGE + (TIGHT_AT_FULL_PACKAGE - TIGHT_AT_NO_PACKAGE) * Math.max(0, Math.min(1, c));
}
const TIGHT_AT_NO_PACKAGE = 0.35, TIGHT_AT_FULL_PACKAGE = -0.3;
import { managedRentPsfYr, useRentPsfYr, useOccupancy, resolveRec, opexPsf, locOpexMult, taxRate, recoveryOf,
  condGrade, initialCondIdx, condCeiling, condWear, capPlanBillMo, CONDITION_RENT_MULT, ownedHoldingValue,
  physicalOcc, rentableSf, useRentableSf, holdingValue, isLeasedFee, assetValue, registerRolloverReader, flatsMarkPsf, flatsRollPsf, faceGrossUp, abatedShare, BUYOUT_PREMIUM } from "./value";
import { blendBy, commercialShare, dominantUse, mixOf, uses } from "./mix";
import type { Recovery, Disclosure } from "./value";
import { overallScore, scoreVacOf, swingOf, locBandOf, N_BANDS } from "./value";
import { leaseUpMonthsOf } from "./proforma";
import { recordLease, compsPackage, creditOfSize, leaseShape, paidShare, dealEff, firmWalkAway, searchMonths } from "./tenantMarket";
import type { Comm } from "./tenantMarket";
import { tenantQualityTerms } from "./bands";
import { drawLoc, locRate, locAvailable, spendable, fundableNow, fundAndBook, operatingReserve, drawLineInPlace, parkedOnLine } from "./credit";
import { drawLeaseUpReserve, leaseUpRoom } from "./debt";
import { fundReserve } from "./fund";
import { partnerFunds } from "./jv";
import { recordPropertyEvent, noteTenantMove } from "./history";
import { seekerFirm, releaseSeeker, seekerSigned, playerTenantLeft, offerForPlayer, holdBack, stayOdds } from "./streetRolls";

import { supportableOcc, currentAskPsfYr, currentPackage } from "./absorption";
import { assignTenantFloors, blocksOf, blockIdForSf, placeOnStack, matchBlock, typicalSuiteSf, stackForUse, remnantSf, DEMISE_PSF, BLOCK_PREM_GUARD, BLOCK_DISC_GUARD } from "./plates";
import { money } from "./money";
import { purseOf } from "./vehicles";
import { tenantFin, tickTenantFin, tenantInsolvent, BACKGROUND_FAIL, tenantSqueeze, finGrade } from "./tenantBooks";

/** 0..1, for the net-effective trade in the prospect draw. */
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * A stable 0..1 from a string, same avalanched FNV-1a as demand.ts. Used where
 * an event must be able to fire without drawing from the RNG — a draw here
 * would shift the leasing stream for every seed-pinned number downstream.
 */
function hashChance(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 2246822507);
  h ^= h >>> 13; h = Math.imul(h, 3266489909);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * WHAT A LEASE OF THIS CLASS IS WRITTEN ON: one basis per class, the market's
 * convention (owner, 2026-11-18): office full-service with a base-year stop
 * (the landlord pays the operating bill and the tax, the tenant their growth
 * over the year it signed), shops and sheds triple-net (the tenant pays its
 * share of both), flats gross. It was a draw per lease — office 30% NNN, 58%
 * base-year, 12% gross — and the rent did not depend on it, so an NNN tenant
 * and a gross one signed the same face for the same suite and the gross
 * landlord ate the bill for nothing.
 */
export function leaseBasis(cls: string): Recovery {
  return cls === "office" ? "base" : cls === "multifamily" ? "gross" : "nnn";
}
function rollRecovery(_s: GameState, cls: string): Recovery {
  return leaseBasis(cls);
}

/**
 * A BUILDING'S EXPENSE LOAD on one use, $/sf a year: the market operating bill
 * for the use at its address, and the tax on the building's assessment, per
 * rentable foot — what a triple-net tenant is billed, and what a full-service
 * landlord pays out of the rent (the same reading as the base-year stop).
 */
export function expenseLoadPsf(rec: ParcelRecord, econ: GameState["econ"], cond: Condition, use: BuiltClass, assessed?: number): number {
  const op = opexPsf(use, econ, false) * locOpexMult(rec, econ, use);
  // the year's assessment roll (value.ts annualAppraisals), else the market's figure
  const tax = (assessed ?? econ.assessRoll?.[rec.bbl] ?? assetValue(rec, econ, cond)) * taxRate(econ) / Math.max(1, rentableSf(rec));
  return op + tax;
}

/**
 * WHAT A TENANT PAYS TOWARD THE BUILDING'S BILLS on top of its rent, $/sf a
 * year over the term it signs, by the lease's basis: on triple-net the load
 * itself; on a base-year stop the growth over the stop, averaged over the
 * term (the mean of (1+g)^t - 1 for t in [0, T], g the expected inflation);
 * on gross nothing. A firm choosing a suite prices rent plus this — its
 * occupancy cost — so a dear tax bill makes a triple-net shop dearer to its
 * tenant, and a full-service office's rent carries the bill itself [D].
 */
export function tenantExpensePsfYr(basis: Recovery, loadPsf: number, termM: number, econ: GameState["econ"]): number {
  if (!(loadPsf > 0) || basis === "gross") return 0;
  if (basis === "nnn") return loadPsf;
  const T = Math.max(1, termM / 12), g = Math.max(0, econ.inflExp ?? econ.nat?.inflExp ?? 0.02);
  const growth = g > 1e-6 ? (Math.pow(1 + g, T) - 1) / (T * Math.log(1 + g)) - 1 : 0;
  return loadPsf * growth;
}

/** The expense level frozen into a base-year lease on the day it is signed. */
function stopPsfNow(rec: ParcelRecord, econ: GameState["econ"], h: Holding, use?: BuiltClass): number {
  const tax = (h.assessed ?? h.costBasis) * taxRate(econ) * (1 - abatedShare(h, econ)) / Math.max(1, rentableSf(rec));   // per rentable foot, as recoveries bill it (REAL_ECONOMY_PLAN 2.6)
  const sys = h.programsDone?.systems !== undefined;
  // A shop and an office in the same building do not have the same expense
  // stop — their expense loads are not the same and never were.
  const op = use
    ? opexPsf(use, econ, sys, h.service) * locOpexMult(rec, econ, use)
    : blendBy(rec, (u) => opexPsf(u, econ, sys, h.service) * locOpexMult(rec, econ, u));
  return op + tax;
}


/**
 * ONE NAME, ONE FIRM (2026-10-29). The pool was four or five names a trade
 * for ~2,000 firms on the street, so a city had dozens of "Whitlow Drafting"s
 * that were different firms with different books (the firm screens, #521).
 * Each trade's names are now its patterns over the town's surnames and
 * places — 2,400 to 4,800 a trade, every trade with a two-partner pattern
 * (48 x 47) — in a fixed scrambled order; a new firm
 * takes the first name at or after its draw that no firm in town is using
 * (the street's rolls, the player's buildings, the firms looking). One draw a
 * name, as before, so the leasing stream keeps its pace.
 */
const SURNAMES = [
  "Alden", "Ashe", "Bellamy", "Calder", "Cooper", "Crane", "Daventry", "Ellery", "Fenwick", "Garland", "Hale", "Harrow",
  "Ingram", "Keel", "Larkin", "Lowell", "Marsh", "Merritt", "Norland", "Oakes", "Pell", "Porter", "Quill", "Rowan",
  "Sutter", "Thorne", "Tern", "Vane", "Weir", "Whitlow", "Winslow", "Yardley", "Abbott", "Brook", "Carver", "Dunmore",
  "Everard", "Fairley", "Greer", "Holloway", "Kemble", "Lyle", "Mercer", "Nash", "Orme", "Prentice", "Rigging", "Strand",
];
const PLACES = [
  "Meridian", "Harborline", "Quayside", "Slipway", "Gantry", "Northside", "Pier Four", "Bell Slip", "Kiln Street",
  "Customs House", "Tidewater", "Seawall", "Beacon", "Brightwater", "Spindrift", "Gullwing", "Foundry", "Anchor",
  "Maritime", "Crown", "Cordage", "Saltmarsh", "Wharf Street", "Dockside", "Lantern", "Mooring", "Capstan", "Chandlery",
  "Blue Hull", "Ropewalk", "Lighthouse", "Breakwater", "Ferry Lane", "Water Street", "Old Pier", "Long Wharf",
  "Granary", "Mill Race", "Signal Hill", "Fulton", "Battery", "Bowsprit", "Keystone", "Ledger", "Halyard", "Sextant",
];
const NAME_PATTERNS: Record<Sector, string[]> = {
  finance: ["{P} Capital", "{P} Securities", "{S} & {T}", "{S} Fund Group", "{P} Partners", "{S} Advisors", "{P} Asset Management"],
  law: ["{S} & {T} LLP", "{S} {T}", "{S} Legal", "{P} Law Group", "{S}, {T} & Co."],
  tech: ["{P} Systems", "{P} Labs", "{P} Software", "{P} Analytics", "{S} Digital", "{P} Data", "{S} & {T} Technologies"],
  media: ["The {P} Ledger", "{P} Studios", "{P} Press", "{P} Signal", "{S} Media", "{S} & {T} Media", "{S} Press"],
  insurance: ["{P} Mutual", "{P} Assurance", "{P} Underwriters", "{S} Indemnity", "{S} & {T} Insurance"],
  logistics: ["{P} Freight", "{P} Cargo", "{S} Shipping", "{P} Logistics", "{S} & {T} Forwarding"],
  apparel: ["{P} Trading Co.", "{S} Thread Works", "{P} Outfitters", "{S} & {T} Clothiers", "{P} Mercantile"],
  food: ["The {P} Room", "{P} Provisions", "{P} Roasters", "{P} Market Hall", "{S}'s Kitchen", "{S} & {T} Grocers"],
  medical: ["{P} Medical Group", "{P} Clinic", "{P} Dental", "{S} Diagnostics", "{S} & {T} Physicians"],
  design: ["{S} & {T} Architects", "{S} Studio", "{P} Design", "{S} Drafting", "{S} {T} Engineering"],
};
/** Every name a pattern makes, in an order scrambled by a fixed hash (so neighbours in the list are unalike). */
const NAME_LISTS = new Map<Sector, string[]>();
function namesFor(sector: Sector): string[] {
  let list = NAME_LISTS.get(sector);
  if (list) return list;
  const out = new Set<string>();
  for (const p of NAME_PATTERNS[sector] ?? NAME_PATTERNS.design) {
    if (p.includes("{P}")) { for (const P of PLACES) out.add(p.replace("{P}", P)); continue; }
    for (const S of SURNAMES) {
      if (!p.includes("{T}")) { out.add(p.replace("{S}", S)); continue; }
      for (const T of SURNAMES) if (T !== S) out.add(p.replace("{S}", S).replace("{T}", T));
    }
  }
  const key = (n: string) => { let h = 2166136261; for (let i = 0; i < n.length; i++) { h ^= n.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 13; return Math.imul(h, 0x5bd1e995) >>> 0; };
  list = [...out].sort((a, b) => key(a) - key(b) || (a < b ? -1 : 1));
  NAME_LISTS.set(sector, list);
  return list;
}
/** The names firms in town go by this month — built once a month's state, then kept up as names are taken. */
const NAMES_IN_USE = new WeakMap<object, Set<string>>();
/** Forget the month's names: a copy ticked in place builds the new month's (sim.ts freshMonthViews). */
export function forgetNamesInUse(s: GameState): void {
  if (s.econ) NAMES_IN_USE.delete(s.econ);
}
function namesInUse(s: GameState): Set<string> {
  const key = s.econ as object | undefined;
  if (!key) return new Set(Object.values(s.holdings ?? {}).flatMap((h) => (h.tenants ?? []).map((t) => t.name)));
  let set = NAMES_IN_USE.get(key);
  if (set) return set;
  set = new Set<string>();
  for (const roll of Object.values(s.econ.streetRolls ?? {})) for (const t of roll.t) set.add(t.name);
  for (const h of Object.values(s.holdings ?? {})) for (const t of h.tenants ?? []) set.add(t.name);
  for (const k of s.econ.seekers ?? []) if (k.t) set.add(k.t.name);
  NAMES_IN_USE.set(key, set);
  return set;
}

/**
 * WHO IS ACTUALLY LOOKING FOR SPACE.
 *
 * Not a uniform draw across the trades that can use this class. A booming
 * industry is expanding and touring; one in a bust is handing space back, not
 * taking it. So the mix of prospects at your door tilts toward whoever is
 * hiring — which is also how a landlord ends up concentrated without ever
 * deciding to be.
 */
export function pickSector(s: GameState, cls: string): Sector {
  // One partition, shared with the swan side — see SECTOR_CLASSES in types.ts.
  const arr = SECTOR_CLASSES[cls as BuiltClass] ?? SECTOR_CLASSES.office!;
  // ...and by the town's own mix of traded industries (city plan 19): a trade's
  // pull times its industries' location quotients, at their US weights
  const lq = s.econ.townLQ;
  const lqOf = (k: Sector) => {
    const rows = TRADE_TO_INDUSTRY[cls as Floor]?.[k];
    if (!rows?.length) return 1;
    if (!lq) return cls === "industrial" ? rows.reduce((a, r) => a + r[1], 0) : 1;
    let w = 0, x = 0;
    for (const [id, wt] of rows) { w += wt; x += wt * (lq[INDUSTRY_INDEX[id]] ?? 1); }
    // ON INDUSTRIAL FLOORS, AT THE US WEIGHTS THEMSELVES (2026-11-12): the
    // rows there are all US on-floor employment, so a trade weighs its
    // industries' jobs times their location quotients — logistics' 11.4M
    // against apparel's 0.47M. The average quotient alone gave the three
    // trades near-equal shares whatever their size, and a town with textiles
    // at 3.5x filled 80% of its industrial floors with mills (seed 11: 7,733
    // of ~9,700 heads) whose national jobs fall 3.7% a year — industrial lost
    // a fifth of its occupancy in three years on every seed. (Office and
    // retail rows mix employment with unit weights, so they keep the average.)
    if (cls === "industrial") return x;
    return w > 0 ? x / w : 1;
  };
  const w = arr.map((k) => industryPull(s.econ, k) * lqOf(k));
  let roll = rng(s, "leasing") * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < arr.length; i++) { roll -= w[i]; if (roll <= 0) return arr[i]; }
  return arr[arr.length - 1];
}
export function pickName(s: GameState, sector: Sector): string {
  const arr = namesFor(sector), used = namesInUse(s);
  const i0 = Math.floor(rng(s, "leasing") * arr.length) % arr.length;
  for (let k = 0; k < arr.length; k++) {
    const n = arr[(i0 + k) % arr.length];
    if (!used.has(n)) { used.add(n); return n; }
  }
  return arr[i0];   // every name of the trade taken (thousands of firms in one trade): share one
}

/**
 * THE SHARE OF RENTERS WHO MOVE OUT IN A YEAR IS WHAT THE HOUSEHOLDS DID
 * (households stage 2, 2026-10-29): the island's renter households that left
 * their flats last month, a year, rolled over six months — each having bought,
 * chosen a flat across the water at its renewal rent and commute, left town
 * out of work, been evicted, ended, or moved for family reasons
 * (households.ts). It was a flat 45% (NMHC, Census AHS), which is now what
 * the register is checked against, not what it is told. Before the
 * register's first month, the street's own measured turnover.
 */
const flatTurnover = (e: Econ) => e.eco?.flatMoveOut ?? turnoverYr(e, "multifamily");
/** A fast real lease-up signs ~8% of a building's units a month (20-30 a month on a 300-unit block).
 *  [S~] RealPage 2Q 2024: the average lease-up community signs ~10-11 leases a
 *  month (~3.5% of a 300-unit block); this ceiling is a fast lease-up at about
 *  twice the average. */
const MF_LEASEUP_MAX = 0.08;

export function isCommercial(rec: ParcelRecord): boolean {
  // A block of flats with shops underneath has a commercial rent roll. It also
  // has apartments. Both are true, and the building is managed as both.
  return rec.class !== "land" && commercialShare(rec) > 0.02;
}

/** The commercial part of a building: the square feet with named tenants. */
export function commercialSf(rec: ParcelRecord): number {
  return rentableSf(rec) * commercialShare(rec);
}

/** Which uses in this building lease to named tenants. */
export function leasableUses(rec: ParcelRecord): BuiltClass[] {
  return uses(rec).filter((u) => u !== "multifamily");
}

// ---------------------------------------------------------------- the stack
// A building is not an undivided pile of square feet — it is a fixed number of
// leasable spaces, and that number is the thing a landlord actually manages.
// Everything downstream (the rent roll, inbound LOIs, occupancy on the
// portfolio) is expressed in whole suites, so "3 of 4 leased" is the truth
// rather than a rounding of some square-foot ratio.
//
// Typical suite by class, in sf. Bigger buildings get bigger suites — a
// 400,000 sf tower does not lease in 2,000 ft bites — but never so big that a
// tower becomes a single unit.
/** The smallest space anybody will take on a commercial lease here. */
export const COMMERCIAL_SUITE_MIN = 2_000;

/**
 * THE SMALLEST SPACE THAT IS A TENANCY IN THIS BUILDING — which is not the
 * same number as the smallest space that is a tenancy in this CITY.
 *
 * `COMMERCIAL_SUITE_MIN` was doing both jobs and they are different quantities.
 * As a demise floor it is right: a tower cut into 1,400 ft suites is a market
 * stall, and that is the fault it was raised to fix. As a LETTABILITY floor it
 * condemned every building smaller than itself — a 1,634 ft office building or
 * a 1,397 ft shop at grade has no space above the floor, so the even-cut
 * helper refused to place a tenant in it, and refused for ever.
 *
 * Measured on the shipped island: 203 of 739 commercial legs — 27% of every
 * shopfront and small office in the city — could not have a tenant in any
 * generated roll, in any year. That is a permanent, invisible drag on citywide
 * occupancy, on rent, on the demand surface that counts occupied feet, and on
 * the land under all of it.
 *
 * A shop is the size of the shop. So the floor is the market norm capped by
 * what the building actually is: a whole leg is always lettable, a REMNANT of
 * a bigger leg still has to clear the norm. That is what a floor is for.
 */
export function minLettableSf(rec: ParcelRecord, use: BuiltClass): number {
  if (use === "multifamily") return 450;
  // FLOORED, and it matters. Square footages here are floats — a 37.66% retail
  // share of 3,710 ft is 1,397.186 — while a lease is signed in whole feet. A
  // floor of 1,397.186 against a demise that rounds to 1,397 fails by a fifth
  // of a square foot, and the shop stays dark for the length of the game.
  return Math.floor(Math.min(COMMERCIAL_SUITE_MIN, typicalSuiteSf(rec, use)));
}
/** The building's headline suite size — its dominant leasable use. */
export function suiteSf(rec: ParcelRecord): number {
  return typicalSuiteSf(rec, leasableUses(rec)[0] ?? dominantUse(rec));
}

/**
 * THE AVERAGE FLAT, in square feet.
 *
 * Neither the demise above nor `rec.unitsRes`, and it is worth saying why. The
 * demise is what the building is cut TO; the flat count is that demise rounded
 * to a whole number of apartments, and the flats then occupy the whole
 * residential leg between them — so the average is the leg over the count, and
 * the rounding is the entire difference. Measured across the 522 buildings in
 * New Alden carrying a residential leg, 509 of them land more than a foot off
 * the 900-foot demise, running 840 to 973 feet at the fifth and ninety-fifth
 * percentiles and as low as 706 on a leg small enough that two flats is the
 * whole of it.
 *
 * `unitsRes` is the assessor's count and implies about a thousand feet a flat.
 * Nothing in this engine leases against it — the rent roll, the occupancy and
 * the vacancy on the same screen are all counted off the demise — so printing
 * it would put a number on the record that no other number on the record
 * agrees with.
 */
export function avgUnitSf(rec: ParcelRecord): number {
  const area = useRentableSf(rec, "multifamily");
  if (area <= 0) return 0;
  return area / Math.max(1, Math.round(area / typicalSuiteSf(rec, "multifamily")));
}

// How many leasable spaces the building holds.
export function unitCount(rec: ParcelRecord): number {
  if (!rec.bldgArea) return 0;
  // The sum of the parts. A block of flats over shops has apartments AND
  // shops, and dividing the whole building by one suite size counted neither.
  let n = 0;
  for (const u of uses(rec)) {
    const sf = useRentableSf(rec, u);
    if (sf <= 0) continue;
    n += Math.max(1, Math.round(sf / typicalSuiteSf(rec, u)));
  }
  return Math.max(1, n);
}

// How many of them a given lease occupies.
export function unitsOf(rec: ParcelRecord, sf: number): number {
  return Math.max(1, Math.round(sf / suiteSf(rec)));
}

/** Leased / total spaces, and the sf behind each — the tenancy at a glance. */
export interface UnitRow { use: BuiltClass; total: number; leased: number; vacant: number; notReady: number; sfPer: number }

/** Leased / total spaces per use — a mixed building has more than one answer. */
export function unitStatusByUse(rec: ParcelRecord, h: Holding, month: number): UnitRow[] {
  const out: UnitRow[] = [];
  for (const use of uses(rec)) {
    const sf = useRentableSf(rec, use);
    if (sf <= 0) continue;
    if (use === "multifamily") {
      const sfPer = typicalSuiteSf(rec, use);
      const total = Math.max(1, Math.round(sf / sfPer));
      const leased = Math.min(total, Math.round((h.occ ?? 0) * total));
      out.push({ use, total, leased, vacant: total - leased, notReady: 0, sfPer });
      continue;
    }
    const stack = stackForUse(rec, use);
    const sfPer = stack?.plateSf ?? typicalSuiteSf(rec, use);
    const vacantBlocks = blocksOf(rec, h).filter((b) => b.use === use);
    const leasedN = h.tenants.filter((t) => (t.use ?? dominantUse(rec)) === use).length;
    const total = Math.max(1, leasedN + vacantBlocks.length);
    const leased = leasedN;
    // WHAT IS TURNING IN THIS LEG, ASKED DIRECTLY.
    //
    // This used to take the WHOLE building's make-ready and apportion it across
    // the commercial legs by floor area — while `notReadySf` has always been
    // able to answer per use. Measured over 827 rows sampled while something
    // was turning, the apportioned figure was wrong on 47.4% of them, and the
    // error lands hardest on retail because a retail leg is small: one case
    // showed 1,455 sf of a 4,036 sf shop front as "turning" when NOT ONE FOOT
    // of retail was. That is office space upstairs, smeared onto the shops.
    //
    // The consequence is the one a player reports as a bug in leasing: `vacant`
    // is `total - leased - nr`, so an inflated `nr` eats the row. You sign a
    // shop, the space is genuinely let, and the panel still shows the suite as
    // unavailable — the tenant moved in and the UI could not find them.
    const nr = Math.min(Math.max(0, total - leased), Math.round(notReadySf(h, month, use) / sfPer));
    out.push({ use, total, leased, vacant: Math.max(0, total - leased - nr), notReady: nr, sfPer });
  }
  return out;
}

export function unitStatus(rec: ParcelRecord, h: Holding, month: number): {
  total: number; leased: number; vacant: number; notReady: number; sfPer: number; byUse: UnitRow[];
} {
  const byUse = unitStatusByUse(rec, h, month);
  const sum = (f: (r: UnitRow) => number) => byUse.reduce((a, r) => a + f(r), 0);
  const total = sum((r) => r.total);
  return {
    total, leased: sum((r) => r.leased), vacant: sum((r) => r.vacant),
    notReady: sum((r) => r.notReady), sfPer: suiteSf(rec), byUse,
  };
}

/**
 * Size a requested bite against what is actually free. No even-cut: the
 * building is plates, and a tenant arrives with a size. A remnant under the
 * lettable floor is not space; a leftover that would strand an unlettable
 * sliver is taken with the bite.
 */
export function fitWantSf(rec: ParcelRecord, want: number, cap: number, use?: BuiltClass): number {
  const floor = minLettableSf(rec, use ?? dominantUse(rec));
  if (cap < floor) return 0;
  const take = Math.min(Math.floor(cap), Math.max(floor, Math.round(want)));
  const left = cap - take;
  if (left > 0 && left < floor) return Math.floor(cap);
  return take >= floor ? take : 0;
}

/**
 * THE FEET NO TENANCY CAN BE CUT OUT OF — a loss factor, measured rather than
 * asserted.
 *
 * A leg whose whole remaining vacancy is under `minLettableSf` cannot be let to
 * anybody. The tour gate refuses it, and it refuses for
 * ever, because nothing in the market ever gets larger. Measured on seed 4242
 * after 25 years, 3 of 14 commercial holdings sat permanently short of full for
 * exactly this reason — 1,311 sf against a 2,000 sf floor at one, 1,580 at
 * another, 1,076 at a third — and the owner had no way to know the last two per
 * cent was not a leasing problem.
 *
 * A landlord reports those feet inside the RENTABLE area and calls the building
 * fully leased: rentable minus usable is the loss factor, and it is a fact about
 * the floorplate rather than a failure of the leasing desk. So this is what the
 * surfaces subtract before they quote occupancy — see `occupancyRead`.
 *
 * Make-ready is deliberately not netted out: space that is turning comes back,
 * so a leg is only structurally short when everything it has left is under the
 * floor. Netting it would make the number flicker month to month.
 */
export function unlettableRemainderSf(rec: ParcelRecord, h: Holding, use?: BuiltClass): number {
  // Flats are modelled as an occupancy rate, never as demises, so they have no
  // remainder to name.
  const legs = (use ? [use] : leasableUses(rec)).filter((u) => u !== "multifamily");
  let n = 0;
  for (const u of legs) {
    const free = useVacantSf(rec, h, u);
    if (free > 0 && free < minLettableSf(rec, u)) n += free;
  }
  // A hundred feet is a cupboard, not a loss factor. Leg areas are floats — a
  // mix share of a building area lands on 926.6 sf — so a must-take that clears
  // the remainder leaves fractions behind, and naming them on the panel would
  // be reporting arithmetic noise as an asset.
  return n >= 100 ? Math.round(n) : 0;
}

/** What a building is let to, and what part of the gap nobody can ever fill. */
export interface OccRead {
  /** Feet let over feet built. The appraisal's number — see value.physicalOcc. */
  occ: number;
  /** Feet let over feet that CAN be let. The number a leasing desk can drive to 100%. */
  lettableOcc: number;
  /** Vacant feet under the smallest tenancy this building demises. */
  remainderSf: number;
  /** True when the only thing left of the gap is that remainder. */
  fullyLet: boolean;
}

/**
 * ONE ANSWER FOR THE LEASING SURFACES, and it is not the appraisal's answer
 * because it is not the appraisal's question.
 *
 * `physicalOcc` divides by the feet that were built, which is what an appraiser
 * capitalises and what a buyer is quoted. A leasing desk is asking something
 * else: of the space I can actually let, how much is let? Those differ by the
 * remainder above, and the difference is the loss factor — rentable against
 * usable — not a second opinion on one quantity. The panel that shows a
 * building 92% full and no way to move it was quoting the first number to a
 * player asking the second.
 */
export function occupancyRead(rec: ParcelRecord, h: Holding): OccRead {
  const remainderSf = unlettableRemainderSf(rec, h);
  const occ = physicalOcc(rec, h);
  const lettable = Math.max(1, rentableSf(rec) - remainderSf);
  const leased = h.tenants.reduce((a, t) => a + t.sf, 0) + useRentableSf(rec, "multifamily") * (h.occ ?? 0);
  const lettableOcc = Math.min(1, leased / lettable);
  return { occ, lettableOcc, remainderSf, fullyLet: remainderSf > 0 && lettableOcc >= 0.9995 };
}

/**
 * THE PORTFOLIO'S ONE OCCUPANCY NUMBER — occupancyRead, summed. The figure at
 * the top of the screen and the total on Leasing must be the same answer to
 * the same question, and they were not: the top bar divided rentable tenant
 * feet by GROSS building area with gross residential feet in the numerator
 * (its own haircut, uncapped — a fully-let building could never print 100%),
 * and Leasing's total divided by gross-minus-remainder while its rows quoted
 * lettable. Three answers across two screens is the fault value.ts names:
 * "a panel that computed its own haircut would be a second opinion."
 *
 * Same book as Leasing's rows: operated deeds only — coupon-only ground-leased
 * fees have no roll of yours to count. Null when nothing operated has a
 * lettable foot, so the panel can show an em dash instead of a fake zero.
 */
export function portfolioOccupancy(
  s: GameState, parcels: ParcelTable,
): { leasedSf: number; lettableSf: number; occ: number } | null {
  let leased = 0, lettable = 0;
  for (const h of Object.values(s.holdings)) {
    // An assembled child lot is part of the site's deed; its old building is
    // gone and must not dilute the book's occupancy.
    if (isLeasedFee(h) || s.merged?.[h.bbl]) continue;
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    const or = occupancyRead(rec, h);
    lettable += Math.max(0, rentableSf(rec) - or.remainderSf);
    leased += h.tenants.reduce((a, t) => a + t.sf, 0) + useRentableSf(rec, "multifamily") * (h.occ ?? 0);
  }
  if (lettable <= 0) return null;
  return { leasedSf: Math.round(leased), lettableSf: Math.round(lettable), occ: Math.min(1, leased / lettable) };
}

/**
 * WHAT THE LEASED FEET PAY, ON AVERAGE — $/sf/yr of in-place rent over the same
 * operated deeds `portfolioOccupancy` counts: commercial tenants at their
 * contract rent, flats at the roll they hold (`resRentPsf`; at market where a
 * deed has none yet). Leased feet only, so vacancy does not dilute it — the
 * occupancy readout beside it carries that.
 */
export function portfolioRentPsf(s: GameState, parcels: ParcelTable): number | null {
  let rent = 0, leased = 0;
  for (const h of Object.values(s.holdings)) {
    if (isLeasedFee(h) || s.merged?.[h.bbl]) continue;
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea) continue;
    for (const t of h.tenants) { rent += t.rentPsf * t.sf; leased += t.sf; }
    const resSf = useRentableSf(rec, "multifamily") * (h.occ ?? 0);
    if (resSf > 0) {
      rent += resSf * flatsRollPsf(rec, s.econ, h);
      leased += resSf;
    }
  }
  return leased > 0 ? rent / leased : null;
}

// In-place rent roll at acquisition. Expirations cluster around a couple of
// anchor years — a building with everything rolling at once is a visibly
// riskier asset, and that's the point.
/**
 * THE DISCOUNT HAS TO BUY SOMETHING BROKEN.
 *
 * A distressed listing hit the tape at 72-90% of appraisal and then handed the
 * buyer a rent roll at market occupancy: the discount priced the seller's
 * urgency and the asset carried no corresponding impairment. Measured with a
 * flipper bot over 30 years x 3 seeds: 272 completed flips, median entry at
 * 0.76x appraisal, exit at 1.01x, and 117% of gross flip profit was entry
 * discount alone. That is an ATM, not a strategy.
 *
 * A receiver's building is cheap because the sponsor stopped leasing it a year
 * before he stopped paying, and stopped fixing it a year before that. So a
 * distressed deed now walks into the building that earned the discount: a
 * hole in the rent roll you must lease through this market's absorption
 * (4-166 months), on plant the last owner deferred. The discount is
 * compensation for work, and the 2-5x is earned over the years the work takes.
 */
/**
 * A BUILDING HAS ONE RENT ROLL, AND YOU CAN ALWAYS SEE IT BEFORE YOU BID.
 *
 * In this business nobody offers on a building without knowing the tenancy and
 * the NOI. Not on the tape, and not off-market either — an off-market offer is
 * made subject to diligence, the roll and the operating statements arrive, and
 * if they are not what you were told you retrade or you walk. There is real
 * information asymmetry in real estate and it is about the MARKET: what is
 * coming out of the ground, who else is bidding, what the block will do in ten
 * years. It is not about the subject property's own rent roll.
 *
 * So the roll is DETERMINISTIC PER BUILDING. Same seed, same parcel, same
 * roll — whenever it is asked for, by whichever path, however many times.
 * That makes "what the preview shows" and "what the deed conveys" the same
 * object by construction rather than by two code paths agreeing to be careful.
 *
 * It also closes a real hazard. ONE shared mulberry32 stream drives the whole
 * world (market.ts:15-19), and this function used to draw from it AT THE
 * MOMENT OF PURCHASE — so the century a player got depended on which buildings
 * they happened to buy and when. Rolls now draw from a private stream keyed on
 * the parcel, restored afterwards, and cost the shared stream nothing at all.
 *
 * @param settle  Whether the deposits move cash. TRUE at a closing, where the
 *   in-place deposits come across on the settlement statement. FALSE for a
 *   PREVIEW — that building is not yours, nobody has settled anything, and
 *   crediting the player for deposits on somebody else's tenants is cash out
 *   of thin air. pnpm conserve caught exactly that: 42 months of 4,200.
 */
/**
 * STAMP A LISTING WITH THE ROLL THE DEED WILL CONVEY.
 *
 * Every path that puts a building on the market goes through here, and there
 * are eight of them: refreshListings, the courthouse, the package desk, and
 * five separate places in rivals.ts where a firm sells, is squeezed, or dies.
 * Only ONE of them used to write a roll, so a building that reached the tape
 * via a rival's distress arrived with no disclosed tenancy at all — and the
 * panel then showed a market estimate that the deed did not honour. Measured:
 * 36 of 200 purchases disagreed on NOI, and every one of them came in through
 * a path that was not refreshListings.
 *
 * Centralised so a ninth path cannot forget. Cheap to call: the roll is
 * deterministic per building and drawn from a private stream, so this costs
 * the shared world PRNG nothing.
 */
/**
 * WHAT THE DEED IS WORTH, AS THE DEED CONVEYS IT.
 *
 * The ask on every building in this town was anchored to `assetValue`, which
 * prices at MODEL occupancy and structurally cannot see a rent roll. Measured
 * over 8,750 ordinary listings across 6 seeds x 40 years, bucketed by each
 * building's OWN disclosed occupancy:
 *
 *     roll occupancy      ask / appraisal      going-in cap the buyer gets
 *     0-24% let            0.99x                     -5.4%
 *     50-74% let           0.99x                      3.5%
 *     90-100% let          0.99x                      8.2%
 *
 * The ask is FLAT to the fourth decimal across the whole range, so the entire
 * difference between an empty building and a full one arrived as the buyer's
 * yield rather than as the price. A tenth-let building asked the same ninety-
 * nine cents on the appraisal as a full one, and 20% of ordinary multifamily
 * listings were offered at a NEGATIVE going-in cap. In life a 15%-let office
 * trades as a lease-up story, often near land value, and the buyer prices the
 * years and the capital it takes to fill.
 *
 * This is the same fault as the lender's — `buyQuote` records it, "over 3,195
 * listings that estimate ran 89% occupancy against a real roll of 69%" — and
 * the desk display's, which `shared.tsx` fixed with `goingIn`/`inPlace`. Both
 * were fixed in ONE CONSUMER EACH and the thing that sets the price was never
 * touched.
 *
 * So the ask is struck with `holdingValue` on the roll the deed will actually
 * convey — the SAME function, on the SAME roll, that marks the building once
 * the player owns it. That matters beyond the ask: `refreshListings` carries a
 * long note about the money pump in the other direction (buy at the ask, mark
 * at the appraisal, richer every time). One function on one roll is what closes
 * it, rather than two opinions that have to be kept in step by hand.
 *
 * Free to call: `genRentRoll` is deterministic per parcel and runs on a private
 * stream, so asking for the roll before the listing exists returns exactly the
 * roll `stampListing` will write, and costs the shared world PRNG nothing.
 */
export function conveyedValue(
  s: GameState, rec: ParcelRecord, bbl: string, distress = false,
  grade?: Condition,
): number {
  const w = CONVEYED;
  if (!w || w.s !== s) return conveyedDeed(s, rec, bbl, distress, grade).value;
  const key = `${bbl}|${distress ? 1 : 0}|${grade ?? ""}`;
  const hit = w.by.get(key);
  if (hit && sameData(hit.rec, rec) && sameSupply(hit.sup, s.econ)) {
    if (memoCheck.on) {
      const again = conveyedDeed(s, rec, bbl, distress, grade).value;
      if (!Object.is(again, hit.v)) throw new Error(`MEMO_CHECK conveyedValue ${bbl} month ${s.month}: ${hit.v} remembered, ${again} fresh`);
    }
    return hit.v;
  }
  const v = conveyedDeed(s, rec, bbl, distress, grade).value;
  w.by.set(key, { rec: { ...rec }, v, sup: supplyStamp(s.econ) });
  return v;
}
/**
 * THE CONVEYED VALUE, REMEMBERED FOR A PASS (perf, 2026-12-07). Inside the
 * firms' window of the month and the month's listings (sim.ts tickMonth) the
 * same deed's conveyed value is asked by every firm's book, every pool and
 * every listing, on markets the month has already set. Keyed on the deed's
 * record and its grade; read fresh outside the pass. The harness's check
 * (types.ts memoCheck) works every hit out again and throws on any difference.
 */
let CONVEYED: { s: GameState; by: Map<string, { rec: ParcelRecord; v: number; sup: SupplyStamp }> } | null = null;
export function withConveyedMemo<T>(s: GameState, fn: () => T): T {
  const outer = CONVEYED;
  CONVEYED = outer && outer.s === s ? outer : { s, by: new Map() };
  try { return fn(); } finally { CONVEYED = outer; }
}

/**
 * `conveyedValue` and the vessel it was struck on — the roll, the grade and
 * the index the deed will actually carry. The entity desk (takeprivate.ts)
 * needs the income and the deposits as well as the value, and reading them off
 * a second vessel would be a second opinion about the same deed.
 */
export function conveyedDeed(
  s: GameState, rec: ParcelRecord, bbl: string, distress = false,
  // A RIVAL'S BUILDING CONVEYS THE RIVAL'S GRADE. `assetGrade(r, rec)` is how
  // hard that firm has been running the plant, and it is not the same as the
  // anonymous default — an institution's tower and a merchant's are different
  // deeds. Callers that know the owner pass it; the tape's own listings do not
  // have one and fall back to the building's age-derived grade.
  grade?: Condition,
): { value: number; vessel: Holding } {
  // holdingValue already answers land and unbuilt lots with landValue.
  const base = grade ?? condGrade(initialCondIdx(rec, s.month));
  const idx = Math.max(0.30, initialCondIdx(rec, s.month, grade) - (distress ? 0.10 : 0));
  const cond = distress ? condGrade(idx) : base;
  // THE SELLER PAYS PROPERTY TAX TOO. This vessel had no basis, so
  // `grossTaxYr` read zero and the value the ask was struck on carried no
  // tax at all — a third more income than the building earns, on every
  // listing, and the first of the three appraisals in HANDOFF 0f. The
  // standing assessment is the class-model value: what the assessor's roll
  // says a building like this is worth before anyone pays a new price for it.
  const vessel = { bbl, boughtM: s.month, costBasis: 0, assessed: assetValue(rec, s.econ, cond), loan: null,
    condition: cond, condIdx: idx, tenants: [], cfHistory: [] } as unknown as Holding;
  if (rec.class !== "land" && rec.bldgArea) genRentRoll(s, rec, vessel, distress, false);  // no closing, no settlement
  return { value: holdingValue(rec, s.econ, vessel, s.month), vessel };
}

/**
 * WHAT AN OWNER KNOWS OF ITS OWN BUILDING: the paper the deed would convey
 * (conveyedDeed's vessel: the street roll in it, the flats' occupancy) at the
 * grade and index it keeps it at. A seller hands this over at listing
 * (stampListing writes the same roll), so the owner reads it before it lists:
 * its keep and its read of what buyers pay are struck on the same roll the
 * buyers will read. Without it an owner valued its unlisted deed on the class
 * model (value.ts inPlace with nothing disclosed: today's occupancy at market
 * rent, no lease terms, no lease-up), measured at 0.84 of the conveyed value
 * against 1.00 for the same buildings once listed (seed 550991, months 12-36).
 * Null for dirt.
 */
export function ownerDisclosure(s: GameState, rec: ParcelRecord, bbl: string, grade?: Condition, condIdx?: number,
  /** the conveyed vessel, where the caller has struck it already (conveyedDeed) */
  vessel?: Holding): Disclosure | null {
  if (rec.class === "land" || !(rec.bldgArea > 0)) return null;
  const v = vessel ?? conveyedDeed(s, rec, bbl, false, grade).vessel;
  return {
    roll: v.tenants, cond: v.condition, condIdx: condIdx ?? v.condIdx, resRentPsf: v.resRentPsf,
    ...(v.occ !== undefined ? { occ: v.occ } : {}),
  };
}

/**
 * A STREET OWNER'S BUILDING AS ITS BOOKS RUN IT (a firm's deed: rivals.ts
 * markAsset): the vessel the player's own deeds are run on (value.ts
 * operatingStatement), carrying the leases actually in the building — the
 * street roll's own tenants, by reference, read and never written — and the
 * flats at the occupancy the block's own roll holds, let at the flats' mark
 * (as the deed conveys them: conveyedDeed). Taxed on `assessed`. So the
 * owner collects each lease's contract rent, free rent and recoveries until
 * it ends and the space re-lets at the market, as the player does: one
 * rulebook. Null where the building keeps no street record (no roll to run:
 * the class model stands in, as before).
 */
export function streetVessel(s: GameState, rec: ParcelRecord, cond: Condition, condIdx: number, assessed: number): Holding | null {
  if (rec.class === "land" || !(rec.bldgArea > 0)) return null;
  const street = s.econ.streetRolls?.[rec.bbl];
  const flats = s.econ.flatRolls?.[rec.bbl];
  if (!street && !flats) return null;
  const v = { bbl: rec.bbl, boughtM: s.month, costBasis: 0, assessed, loan: null,
    condition: cond, condIdx, tenants: street?.t ?? [], cfHistory: [] } as unknown as Holding;
  if ((mixOf(rec).multifamily ?? 0) > 0) {
    // the block's own households where it keeps them; else the market's read of it (no draw)
    v.occ = useOccupancy(rec, s.econ, "multifamily");
    v.resRentPsf = flatsMarkPsf(rec, s.econ, v);
  }
  return v;
}

export function stampListing(
  s: GameState, rec: ParcelRecord, li: Listing,
  // A FIRM'S LISTING CONVEYS THE FIRM'S GRADE. A rival strikes its ask on
  // `conveyedValue(..., assetGrade(r, rec))` — how hard it has run the plant —
  // and stamping the anonymous age-derived grade here handed the buyer a
  // better building than the one that was priced: a worn walk-up asked $409K
  // on the worn roll and marked $498K the day it closed as a standard one.
  // Same arithmetic as conveyedDeed, so the ask and the deed are one answer.
  grade?: Condition,
): Listing {
  if (rec.class === "land" || !rec.bldgArea || li.roll) return li;
  const distress = !!li.distress;
  // The grade the deed will convey: today's grade, less the notch a distressed
  // building takes at the closing. See executePurchase.
  const idx = Math.max(0.30, initialCondIdx(rec, s.month, grade) - (distress ? 0.10 : 0));
  const cond = grade && !distress ? grade : condGrade(idx);
  const vessel = { bbl: li.bbl, boughtM: s.month, costBasis: li.ask, assessed: assetValue(rec, s.econ, cond), loan: null,
    condition: cond, condIdx: idx, tenants: [], cfHistory: [] } as unknown as Holding;
  genRentRoll(s, rec, vessel, distress, false);   // no closing, no settlement
  li.cond = cond;
  li.condIdx = idx;
  li.resRentPsf = vessel.resRentPsf;
  li.roll = vessel.tenants;
  if (vessel.occ !== undefined) li.occ = vessel.occ;
  return li;
}

/**
 * STAMP AN OFF-MARKET CONVERSATION WITH THE ROLL THE DEED WILL CONVEY.
 *
 * The twin of `stampListing`, and it exists because an off-market deal is not
 * a blind one. You ring the owner, they take the call, and the rent roll and
 * the trailing twelve cross the table before anybody talks about price — that
 * IS diligence, and no seller who actually wants to trade refuses to send them.
 *
 * The panel used to write this roll at PREVIEW time instead, which looked
 * identical and was not: `genRentRoll` reads `s.month` for every lease start
 * and expiry and `s.econ` for the target occupancy, so previewing a building
 * in month 40 and closing it in month 43 handed over different paper against
 * a different market. That is the same fault the listing path already fixed —
 * 39 of 200 purchases differed on occupancy there and 84 on NOI — and it was
 * still live on every door the player knocked on.
 *
 * A refusal is not stamped: there is no conversation, so there is nothing
 * disclosed. Cheap to call, for the same reason `stampListing` is: the roll is
 * deterministic per building and drawn from a private stream, so it costs the
 * shared world PRNG nothing.
 */
export function stampApproach(s: GameState, rec: ParcelRecord, a: Approach): Approach {
  if (a.refused) return a;
  if (rec.class === "land" || !rec.bldgArea) return a;
  if (a.roll !== undefined || a.occ !== undefined) return a;
  // Nobody is in receivership on an off-market call — that building would be
  // on the tape with a distress flag. This is an ordinary owner and an
  // ordinary roll, which is why the `distressed` reading is not used here.
  const idx = initialCondIdx(rec, s.month);
  const cond = condGrade(idx);
  const vessel = { bbl: rec.bbl, boughtM: s.month, costBasis: a.ask ?? 0, assessed: assetValue(rec, s.econ, cond), loan: null,
    condition: cond, condIdx: idx, tenants: [], cfHistory: [] } as unknown as Holding;
  genRentRoll(s, rec, vessel, false, false);   // no closing, no settlement
  a.cond = cond;
  a.condIdx = idx;
  a.resRentPsf = vessel.resRentPsf;
  a.roll = vessel.tenants;
  if (vessel.occ !== undefined) a.occ = vessel.occ;
  return a;
}

/**
 * The sweep, so a path that opens a conversation cannot forget. `approachOwner`
 * and the broker's call stamp at the moment they write the record; this catches
 * the rest — rivals.ts rings the player about a corner they were beaten on, and
 * that record is written deep inside tickRivals. Same shape and same reasoning
 * as the listing sweep in sim.ts.
 */
export function stampApproaches(s: GameState, parcels: ParcelTable) {
  for (const [bbl, a] of Object.entries(s.approaches ?? {})) {
    if (a.refused || a.roll !== undefined || a.occ !== undefined) continue;
    const rec = resolveRec(parcels, s, bbl);
    if (rec) stampApproach(s, rec, a);
  }
}

export function genRentRoll(s: GameState, rec: ParcelRecord, holding: Holding, distressed = false, settle = true) {
  // The private stream, keyed on the parcel and on whether this is the
  // distressed reading of it — a receiver's building is a different roll, and
  // it has to be a STABLE different roll.
  // THE PRIVATE STREAM HAD STOPPED BEING PRIVATE, AND BOTH CLAIMS ABOVE WERE
  // FALSE WHEN THIS WAS WRITTEN.
  //
  // This saved and restored `s.rng` only. Every draw inside buildRentRoll goes
  // through the NAMED "leasing" channel — rng(s, "leasing"), and the same in
  // pickSector, pickName, rollCredit, rollRecovery and depositFor — and a named
  // draw reads and writes `s.streams[channel]`, never `s.rng`. So the parcel
  // hash seeded a stream nothing in here used, and the restore put back a
  // stream nothing in here had moved.
  //
  // Both documented invariants were therefore untrue. Measured directly:
  // calling genRentRoll twice on the same building in the same month returned
  // two DIFFERENT rolls, and each call advanced `s.streams.leasing` — so
  // asking what is in a building changed the world, and "what the preview
  // shows" and "what the deed conveys" were only ever the same object if
  // nobody looked twice. That is the exact hazard the comment above says this
  // design exists to remove, and it is CLAUDE.md's fake number 3 with a
  // render path for a trigger.
  //
  // Snapshot ALL the streams rather than naming the ones buildRentRoll happens
  // to use today. Enumerating channels correctly is the kind of thing that is
  // right when written and wrong two commits later; a whole-object snapshot is
  // true by construction and stays true when somebody adds a draw.
  const saved = s.rng;
  const savedStreams = s.streams ? { ...s.streams } : undefined;
  let hsh = 2166136261 ^ (s.seed >>> 0);
  const key = rec.bbl + (distressed ? "#d" : "");
  for (let i = 0; i < key.length; i++) { hsh ^= key.charCodeAt(i); hsh = Math.imul(hsh, 16777619); }
  s.rng = hsh >>> 0;
  // Seed the channel the roll actually draws from, so the roll is a function of
  // the parcel and the seed and nothing else.
  if (s.streams) s.streams = { ...s.streams, leasing: (hsh >>> 0) || 1 };
  try {
    buildRentRoll(s, rec, holding, distressed, settle);
  } finally {
    s.rng = saved;
    if (savedStreams) s.streams = savedStreams;
  }
}

function buildRentRoll(s: GameState, rec: ParcelRecord, holding: Holding, distressed: boolean, settle: boolean) {
  if (!rec.bldgArea) return;
  const m = mixOf(rec);
  if ((m.multifamily ?? 0) > 0) {
    // A STANDING BUILDING, NOT A NEW ONE — so it opens near its market and the
    // spread around it is small. The floor here was 0.35 and is 0.12: a
    // receiver's block of flats genuinely can be a tenth full, and refusing to
    // represent that is refusing to represent the only reason it is cheap.
    // It is not zero because a building with nobody in it at all is not a
    // going concern being sold, it is a shell — and that is a different deal.
    // A street block keeps its own households (streetRolls.ts): the paper is
    // what is let in it, as it is for the commercial floors.
    const flats = s.econ.flatRolls?.[rec.bbl] ? useOccupancy(rec, s.econ, "multifamily") : undefined;
    holding.occ = flats !== undefined ? flats : Math.min(0.99, Math.max(0.12,
      useOccupancy(rec, s.econ, "multifamily") + (distressed ? rrange(s, -0.38, -0.16, "leasing") : rrange(s, -0.05, 0.04, "leasing"))));
    // the roll in place opens at today's market; it walks from here — see Holding.resRentPsf.
    // The SAME mark the roll walks toward each month (flatsMarkPsf: what a flat
    // collects, net of the concession gross-up). It opened at the FACE rent
    // (marketRentPsfYr), so since the flats carry concessions (households
    // rewrite, effRentIdx < rentIdx) every block of flats conveyed with a roll
    // ~10% over its own market and lost it over the first year — one
    // quantity, two answers.
    holding.resRentPsf = flatsMarkPsf(rec, s.econ, holding);
  }
  if (!isCommercial(rec)) return;
  // THE STREET KEEPS REAL ROLLS NOW (2026-10-15, streetRolls.ts). A standing
  // building that is not the player's carries its own tenants month to month;
  // what a listing discloses, an appraiser reads and a buyer closes on is
  // that roll, not a fresh draw. Copies, so the street's tenants are not
  // shared with the paper.
  const street = s.econ.streetRolls?.[rec.bbl];
  if (street) {
    for (const t of street.t) {
      // a plain copy (types.ts clonePlain: structuredClone's result on plain data, about twice as fast)
      const c = clonePlain(t);
      holding.tenants.push(c);
      if (settle) moveDeposit(s, holding, c.deposit ?? 0);
    }
    assignTenantFloors(rec, holding.tenants);
    blocksOf(rec, holding);
    return;
  }
  // NO RECORD, NO TENANTS (FORMULA_LEDGER #20). Every standing commercial
  // building the player does not own is on the street from the town's
  // pre-history (streetRolls.ts), so its roll is the firms in it. A building
  // with no street record has no tenants on record: it is empty, and lets
  // through the leasing desk like any empty floor. (This drew a roll — each
  // tenant's size, sector, age and expiry, around the market's occupancy.)
  assignTenantFloors(rec, holding.tenants);
  blocksOf(rec, holding);
}


/**
 * A STREET LEASE SIGNED (streetRolls.ts): a named firm takes `sf` of `use` in
 * a building the player does not own, at `rentMult` x the building's market
 * rent, for `termM` months with `freeM` free. The lease is written the way
 * the player's are — recovery, expense stop, deposit — so a buyer who later
 * inherits it reads the same paper.
 */
export function streetLease(
  s: GameState, rec: ParcelRecord, cond: Condition, condIdx: number, use: BuiltClass, sf: number,
  firm: Pick<Tenant, "name" | "sector" | "credit"> & Partial<Tenant>, rentMult: number, termM: number, freeM: number,
): Tenant {
  const vessel = { condition: cond, condIdx, tenants: [], costBasis: 0, assessed: assetValue(rec, s.econ, cond) } as unknown as Holding;
  const market = useRentPsfYr(rec, s.econ, cond, use, condIdx);
  const rentPsf = +(market * rentMult).toFixed(2);
  const { name, sector, credit, ...rest } = firm;
  // NET IS WHAT THE RECOVERY SAYS. `net` was a second coin (office 75%,
  // else 40%) beside the recovery clause it labels; every reader takes the
  // clause first (value.ts recoveryOf) and reads `net` as "nnn" when there is
  // none, so the flag is now that clause, and the two cannot disagree.
  const recovery = rollRecovery(s, use);
  const stop = stopPsfNow(rec, s.econ, vessel, use);
  return {
    ...rest,
    name, use, sector, credit, sf: Math.round(sf), rentPsf,
    net: recovery === "nnn",
    recovery,
    baseStopPsf: +stop.toFixed(2),
    expPsf: +tenantExpensePsfYr(recovery, stop, termM, s.econ).toFixed(2),
    // FREE RENT IS ADDED TO THE TERM (owner, 2026-12-01: "a 5 year lease with
    // 5 months free is a total of 65 months"): the term is the months rent is
    // paid, and the free months run before it, so the lease ends term + free.
    startM: s.month, endM: s.month + Math.max(12, Math.round(termM)) + Math.max(0, Math.round(freeM)),
    freeUntilM: freeM > 0 ? s.month + Math.round(freeM) : undefined,
    deposit: depositFor(s, rentPsf, sf, credit),
  };
}


export function vacantSf(rec: ParcelRecord, h: Holding): number {
  // Only the commercial part. The flats upstairs are not vacant office space,
  // and counting them as such let a mixed building lease its own apartments to
  // a law firm.
  return Math.max(0, commercialSf(rec) - h.tenants.reduce((sum, t) => sum + t.sf, 0));
}

/**
 * Vacant square feet in one component of a building. Space a departing tenant
 * left is NOT available until it has been turned — letting it twice was how a
 * building came to have more square feet under lease than it had floors.
 */
export function useVacantSf(rec: ParcelRecord, h: Holding, use: BuiltClass, month?: number): number {
  const taken = h.tenants.filter((t) => (t.use ?? dominantUse(rec)) === use).reduce((n, t) => n + t.sf, 0);
  const turning = month === undefined ? 0 : notReadySf(h, month, use);
  return Math.max(0, useRentableSf(rec, use) - taken - turning);
}

// Space a departing tenant just left isn't leasable on day one — it's in
// make-ready (demo, paint, systems, demising) for a few months.
export function notReadySf(h: Holding, month: number, use?: BuiltClass): number {
  // `(m.use ?? use) === use` was the old test, and for an entry with no `use`
  // recorded it reduces to `use === use` — TRUE for every use asked about. One
  // untagged floor in make-ready therefore blocked every leg in the building at
  // once. Every path that writes make-ready today copies the tenant's `use`
  // (see the three writers in this file), so nothing in a fresh game hits it —
  // but a save written before the field existed is full of untagged entries,
  // and the failure is silent and total.
  //
  // An entry whose use is unknown is not evidence about any PARTICULAR leg, so
  // a per-use question does not count it; the building-wide question (no `use`
  // argument) still does. That under-states one leg on a legacy save instead of
  // over-stating all of them, which is the safe direction for a number whose
  // job is to say "you cannot let this yet".
  return (h.makeReady ?? []).reduce(
    (sum, m) => sum + (m.readyM > month && (use === undefined || m.use === use) ? m.sf : 0),
    0,
  );
}

export const MAKE_READY_PSF = 3.9; // turn cost, $/sf before cost inflation

/** Taking a demising wall down when adjacent space frees — same $/sf as a cut. */
function recombinationCost(rec: ParcelRecord, t: Tenant, costIdx: number): number {
  const use = (t.use ?? dominantUse(rec)) as BuiltClass;
  const stack = stackForUse(rec, use);
  if (!stack) return 0;
  const span = Math.max(1, (t.floorHi ?? stack.floorLo) - (t.floorLo ?? stack.floorLo) + 1);
  const per = t.sf / span;
  if (per + 0.5 >= stack.plateSf) return 0;
  return Math.round(DEMISE_PSF * Math.min(per, stack.plateSf - per) * span * costIdx);
}

// Anchor pre-lease for a development: one tenant signed before delivery, on
// the paper its covenant chooses, at a small discount to market for the risk.
/**
 * The anchor who signed before there was a building. They took delivery risk
 * and they priced it — `discount` is what that cost you, and it is locked in
 * for the term they signed.
 */
/** Place a construction pre-let onto the rent roll. Returns false when the
 *  space will not demise — callers must not treat silence as success. */
export function genAnchorTenant(
  s: GameState, rec: ParcelRecord, h: Holding, sfWanted: number, discount = 1, forUse?: BuiltClass,
): boolean {
  if (!isCommercial(rec)) return false;
  // An anchor pre-lets COMMERCIAL space. In a stacked building the flats above
  // are not part of the deal, and letting the anchor take the whole building
  // put more square feet under lease than the building had.
  const use = (forUse && leasableUses(rec).includes(forUse) ? forUse : leasableUses(rec)[0]) ?? "office";
  const vacant = useVacantSf(rec, h, use, s.month);
  const stack = stackForUse(rec, use);
  // Place the size they signed. Do not round a bite up to a pre-cut suite —
  // the building is plates, and a 2,000 ft construction letter is 2,000 ft.
  const sfAnchor = Math.round(Math.min(Math.max(0, sfWanted), vacant));
  if (sfAnchor < 1) return false;
  const floor = minLettableSf(rec, use);
  if (sfAnchor < floor && vacant < floor) return false;
  const sector = pickSector(s, use);
  const credit: Credit = sizeGrade(use, sfAnchor) ?? 1;
  const market = useRentPsfYr(rec, s.econ, h.condition, use, h.condIdx) * discount;
  const t: Tenant = {
    name: pickName(s, sector),
    use,
    sector,
    // its covenant is its size, as on the street (tenantMarket.ts
    // creditOfSize); this was a coin, 60% investment grade and never weak
    credit,
    sf: sfAnchor,
    rentPsf: +(market * rrange(s, 0.9, 0.97, "leasing")).toFixed(2),
    // on the class's basis, like every other lease (leaseBasis): this wrote
    // triple-net for every use, office included
    net: leaseBasis(use) === "nnn",
    recovery: leaseBasis(use),
    baseStopPsf: +stopPsfNow(rec, s.econ, h, use).toFixed(2),
    expPsf: +tenantExpensePsfYr(leaseBasis(use), stopPsfNow(rec, s.econ, h, use), chosenTermM(s.econ, credit, sector), s.econ).toFixed(2),
    startM: s.month,
    // the term its covenant and its trade choose (chosenTermM, the street's
    // rule); this was a draw of ten to fifteen years whoever signed
    endM: s.month + Math.round(chosenTermM(s.econ, credit, sector)),
  };
  if (stack && !placeOnStack(rec, h.tenants, t, stack)) return false;
  h.tenants.push(t);
  blocksOf(rec, h);
  return true;
}

export function walt(h: Holding, q: number): number {
  const tot = h.tenants.reduce((sum, t) => sum + t.sf, 0);
  if (!tot) return 0;
  return h.tenants.reduce((sum, t) => sum + ((t.endM - q) / 12) * t.sf, 0) / tot;
}

/**
 * TENANT IMPROVEMENT, IN DOLLARS PER SQUARE FOOT PER YEAR OF TERM.
 *
 * This was a flat total-dollar band, and the level it produced was broadly
 * right — office asks averaged $37.50/sf against a real US range of $25-90.
 * The SHAPE was backwards. A fit-out is amortised across the lease, so a
 * three-year tenant gets paint and carpet and a twelve-year one gets a real
 * build-out; handing both the same total meant the short deal cost 10.5% of
 * its own lease value and the long one 5.3%. The landlord was paying most for
 * the tenants who were worth least.
 *
 * Per year of term, the arithmetic comes out at roughly 6-7% of lease value
 * across every term length, which is what a leasing agent would recognise.
 */
export const TI_ASK: Record<string, [number, number]> = {
  office: [2.6, 6.0], retail: [1.0, 2.9], industrial: [0.30, 0.95], multifamily: [0, 0.4],
};

/**
 * NO MORE FIT-OUT THAN THE RENT CAN PAY BACK.
 *
 * TI_ASK is dollars × the cost index, whatever the space lets for, and its
 * own claim — "roughly 6-7% of lease value" — only holds near the rents it
 * was measured on (RENT_BASE: office $35.50, where the band's top is 17% of a
 * year's rent per year of term). On a $5-7 floor the same dollars are 40-80%
 * of the rent a year, and by late game the cost index carries them further
 * still: measured (tools/mdga/ti-vs-rent.mjs) the cheapest tenth of offices
 * asked 37% of their rent per year of term at month 12 and 76% at month 600 —
 * a ten-year lease asking seven years of rent in fit-out, and every one of
 * the worst auto-lease deals in tools/mdga/auto-lease-audit.mjs was one.
 *
 * No landlord funds that, and no tenant on a cheap floor expects it: an
 * allowance is paid back out of the rent, and a cheap floor gets a cheaper
 * fit-out. So the band is capped at the same band read as a share of the
 * space's own face rent — TI_ASK over RENT_BASE, office 7-17%, retail and
 * industrial 4-11% a year — and is otherwise exactly what it was. A cap, not
 * a re-pricing: it binds only where dollars outrun the rent, never raises an
 * ask, and leaves every space at or above the base rents untouched. The
 * development reserve, the appraisal's fill cost and build-to-suit keep their
 * dollar figures; on the spaces the cap binds they now reserve more than the
 * letters ask, which errs on the safe side.
 */
export function tiBandPsfYr(s: GameState, rec: ParcelRecord, h: Holding, use: string): [number, number] {
  const [lo, hi] = TI_ASK[use] ?? TI_ASK.office;
  const base = RENT_BASE[use as keyof typeof RENT_BASE] ?? RENT_BASE.office;
  const rent = useRentPsfYr(rec, s.econ, h.condition, use as BuiltClass, h.condIdx) * faceGrossUp(s.econ, use as BuiltClass);
  const c = s.econ.costIdx ?? 1;
  if (!(rent > 0)) return [lo * c, hi * c];
  return [Math.min(lo * c, (lo / base) * rent), Math.min(hi * c, (hi / base) * rent)];
}

/**
 * FIRST-GENERATION SPACE COSTS MORE TO FIT OUT THAN SECOND.
 *
 * TI_ASK is a SECOND-generation allowance: the space a tenant tours has a
 * ceiling grid, lights, a restroom core and somebody's old partitions standing
 * in it, and most of what an allowance pays for is reworking that. Almost
 * every vacant foot in a standing building is that kind of space, which is
 * why the band was right for the book it was measured on. A building you have
 * just delivered is not: its floors are a cold dark shell, and a tenant cannot
 * occupy a shell at any rent. Broker surveys put a first-generation office
 * allowance at roughly 1.6-2x the second-generation one in the same market
 * (CBRE / Cushman TI benchmarks: shell $60-100, second-gen $30-60), shell
 * retail further apart still. 1.7 is the middle of that, and it is the same
 * multiple `planDevelopment` already reserves ($35/sf office first-gen
 * against a ~$20/sf second-gen tour at an ordinary term).
 */
export const FIRST_GEN_TI_MULT = 1.7;

/**
 * HOW MUCH OF A RENEWAL'S ALLOWANCE THE TENANT CAN ASK FOR, from how old their
 * fit-out is. A sitting tenant does not need a build-out — they are already in
 * one — so a renewal allowance is a REFRESH: paint, carpet, some
 * reconfiguration, and the older the space the more of it. Market practice is
 * a quarter or less of a new deal's allowance for a fit-out a few years old,
 * rising to about half once it is a decade old and the space is as tired as
 * anything on the market. Measured before this: renewals asked a flat $2-9/sf
 * whatever the term and whatever the age of the space, so a ten-year renewal
 * of a fifteen-year-old fit-out asked for the same as a three-year renewal of
 * last year's — 0.11 months of rent per year of term, a fifth of the market.
 */
export function renewalRefreshShare(fitAgeYrs: number): number {
  return clamp01(Math.min(0.5, 0.15 + 0.035 * Math.max(0, fitAgeYrs)));
}

/**
 * HOW MUCH OF THE VACANT SPACE IN ONE USE IS STILL SHELL — never fitted out
 * since the building was delivered. Read as a share of what is vacant in that
 * leg, because the tour is shown the leg, not a particular foot of it.
 */
export function shellShare(rec: ParcelRecord, h: Holding, use: string, q: number): number {
  const shell = h.shellSf?.[use as BuiltClass] ?? 0;
  if (!(shell > 0)) return 0;
  const vac = useVacantSf(rec, h, use as BuiltClass, q);
  return vac > 0 ? clamp01(shell / vac) : 0;
}

/** A tenant fitted out some shell — those feet are second-generation now. */
function useUpShell(h: Holding, use: BuiltClass, sf: number) {
  const left = h.shellSf?.[use];
  if (!h.shellSf || !(left !== undefined && left > 0) || !(sf > 0)) return;
  const rest = Math.max(0, Math.round(left - sf));
  if (rest > 0) h.shellSf[use] = rest;
  else delete h.shellSf[use];
  if (!Object.keys(h.shellSf).length) delete h.shellSf;
}

/**
 * HOW HARD A TENANT CAN PUSH, from the state of the market they are in.
 *
 * Concessions used to key off the phase LABEL alone — 0.7 in an expansion,
 * 1.85 in a recession — which meant a class sitting at four per cent vacancy
 * in the middle of a boom still asked for half a year of free rent, because
 * the label said "expansion" and the label knew nothing about that class.
 *
 * Free rent and fit-out are the first things to move when a market turns and
 * they move long before face rents do, so they belong on the package the
 * tenant's OWN class is signing at. Where the comps sign with no package, a
 * tenant takes what is offered and is glad of it; where they sign at the full
 * depth, the landlord is buying the deal.
 *
 * Returns a multiplier on the asking concession: 0.22 where the comps signed
 * no package, 2.1 at the package's full depth.
 */
export function concessionPressure(e: GameState["econ"], use: string): number {
  // ONE SOURCE OF TRUTH (ECONOMY.md): the market tick maintains the
  // concession dial (concIdx, chased at 0.25/mo off the vacancy gap and the
  // phase), the effective rent index is asking x (1 - CONC_DEPTH x concIdx)
  // where CONC_DEPTH is measured against the package this function's own
  // output writes (market.ts, and test/rent-chart.mjs measures it), and
  // this function maps the SAME dial onto its historical 0.22..2.1 output
  // range — so the LOI terms, the tour depth, and the Economy tab can never
  // disagree about how much a tenant can extract this month.
  const k = (use === "office" || use === "retail" || use === "multifamily" || use === "industrial" ? use : "office") as BuiltClass;
  // Before the tick has written the dial, the comps' own face over effective
  // (`compsPackage`) on the same dial; with no read at all, the asking
  // concession as posted (1). It fell back to vacancy against a "normal"
  // vacancy (retired 2026-11-07: there is no vacancy norm).
  const c = signedPackageDial(e, k);
  return c === undefined ? 1 : 0.22 + 1.88 * c;
}

/**
 * HOW FAR THE FIT-OUT MONEY MOVES WITH THE MARKET, which is not as far as
 * free rent does.
 *
 * Free rent doubles in a glut because it costs the landlord nothing today. A
 * fit-out is a construction cost, and the contractor has not heard about the
 * vacancy rate. What actually moves is how much of it the landlord funds
 * rather than the tenant — a much flatter curve. 2.10 becomes 1.55, 0.22
 * becomes 0.40, and 1.00 stays 1.00.
 */
export function tiPressure(concession: number): number {
  return Math.pow(Math.max(0.01, concession), 0.6);
}

/**
 * WHETHER THEY STAY, AND WHY.
 *
 * The renewal gate was one line — `rng(s, "leasing") < industryStress * 0.55` — and
 * industryStress is zero most of the time, so measured over four fifty-year
 * runs a renewal letter arrived essentially every time a lease rolled. 71% of
 * tenants renewed and the other 29% were the player declining. Nothing the
 * owner did to the building had any bearing on whether its tenants stayed,
 * which is the single largest thing an operator actually controls.
 *
 * Every term here is something the player has decided or can read: how the
 * building is run, what state it is in, whether they are over market, what
 * their own trade is doing, whether the space still fits them, their covenant,
 * and how long they have been sitting there. `why` is sorted by how much each
 * one hurt, so the news line and the rent roll can both name the real reason.
 *
 * Neutral settings on an ordinary building land at the 0.96 ceiling, which is
 * where this engine already was — the whole spread is downside, and it is
 * earned.
 */
export interface RenewalRead { p: number; why: string[] }
/**
 * ...AND WHETHER THE STREET HAS BETTER (ONE ECONOMY step 4). Three of the terms
 * below were stand-ins for the comparison a firm makes at its lease's end — a
 * step down when it was paying 4% or 12% over market, a step for the
 * building's address, and a step for a soft market putting better-built space
 * in reach. The street's own firms make that comparison for real
 * (streetRolls.ts, `tickFirms`): their suite at what their landlord posts
 * against their broker's shortlist, net of the move. The player's tenants now
 * make the same one (`stayOdds`): your rent less the market's package, against
 * every street building that could take them. It is read in expectation and
 * draws nothing — this is called by the valuation (`rolloverReserve`) and by
 * the desk's screen, and a read that rolls a die moves the world it reads.
 * What is left here is what the street's comparison does not see: how you run
 * the building and the state of its plant, their trade, whether the space still
 * fits, their covenant and tenure.
 *
 * The comparison's neutral is the street's own renewal rate at market rent
 * (55-75% of expiring space by class, the lease-expiry studies), where the
 * old base was 0.94 and the spread was all downside.
 */
export function renewalIntent(s: GameState, rec: ParcelRecord, h: Holding, t: Tenant, parcels: ParcelTable): RenewalRead {
  const svc = h.svcIdx ?? SVC_START;
  const cond = h.condIdx ?? 0.6;
  const use = t.use ?? (rec.class as BuiltClass);
  const market = Math.max(1, managedRentPsfYr(rec, s.econ, h, use));
  const street = stayOdds(s, parcels, t, use, t.sf, rec, overallScore(rec, s.econ, use, h.condIdx),
    useRentPsfYr(rec, s.econ, h.condition, use, h.condIdx), market * (1 - compsPackage(s.econ, use as "office")), 60);
  const stress = industryStress(s.econ, t.sector);
  const boom = Math.max(0, s.econ.industryMom?.[t.sector] ?? 0);
  const need = t.sf * (t.staff ?? 1);
  const free = useVacantSf(rec, h, use, s.month);
  const fSvc = 0.74 + 0.48 * svc;
  const fCond = 0.84 + 0.30 * cond;
  const fInd = clampL(1 - stress * 0.55 + boom * 5, 0.45, 1.15);
  const fFit = need > t.sf * 1.30 ? (free > COMMERCIAL_SUITE_MIN ? 0.86 : 0.55)
    : need < t.sf * 0.78 ? 0.88 : 1;
  const fCred = t.credit === 2 ? 1.06 : t.credit === 0 ? 0.94 : 1;
  const fTen = 1 + 0.05 * Math.min(2, (s.month - t.startM) / 120);
  // TWO REASONS THAT NEVER COUNTED ARE GONE (2026-11-30). This read listed
  // "rent was a stretch for them" (the building fuller than supportableOcc,
  // fFull) and "their rent relief request was declined" (fStrain, 0.72 for two
  // years) among a leaver's reasons, but neither was ever multiplied into `p`
  // (absent from the product since the repo's first commit, 667695dd), so the
  // desk and the news named reasons that changed nothing. Neither was made to
  // count, because neither belongs in the one rulebook:
  //  - fFull was the exit half of an equilibrium whose entry half was a gate
  //    on arrivals at supportableOcc; that law is deleted (2026-11-11,
  //    absorption.ts: a tour is a firm that chose the building from the
  //    street's own shortlist). Counted now it would shed tenants from the
  //    player's building at a corner where the street's building beside it
  //    sheds none, and charge the address twice (`stayOdds` already weighs the
  //    address in the firm's worth, overallScore), on 1.7 / 0.55 that no
  //    source sets.
  //  - fStrain was a fixed 0.72 of goodwill that no street landlord can incur
  //    (no street tenant writes for relief): the same squeezed firm at full
  //    rent would renew at 72% the odds in the player's building only. What a
  //    decline does is simulated already: the rent stays on the firm's books
  //    (tenantBooks.ts tickTenantFin -> tenantSqueeze, finGrade, insolvency).
  const why: { s: string; w: number }[] = [];
  if (fSvc < 0.95) why.push({ s: "unhappy with building operations", w: 1 - fSvc });
  if (fSvc > 1.10) why.push({ s: "satisfied with building operations", w: fSvc - 1 });
  if (fCond < 0.98) why.push({ s: `the plant is ${h.condition}`, w: 1 - fCond });
  if (street.p < 0.9) why.push({ s: street.altAt ? `${street.altAt} offered them a better deal` : "a better deal down the street", w: 0.9 - street.p });
  if (fInd < 0.95) why.push({ s: `${INDUSTRY_LABEL[t.sector].toLowerCase()} is contracting`, w: 1 - fInd });
  if (fFit < 0.95) why.push({ s: need > t.sf ? "they have outgrown the space and there is nothing to give them" : "they are paying for space they no longer use", w: 1 - fFit });
  why.sort((a, b) => b.w - a.w);
  const p = clampL(street.p * fSvc * fCond * fInd * fFit * fCred * fTen, 0.10, 0.96);
  const whyLines = why.length ? why.map((x) => x.s) : ["they simply moved"];
  return { p, why: whyLines };
}

export function tickLeasing(s: GameState, parcels: ParcelTable) {
  const q = s.month;
  if (planIsLive(s)) rollDeskDigest(s);
  // The paper goes out on every open off-market conversation, including the
  // ones tickRivals opened earlier in this same tick. See stampApproaches.
  stampApproaches(s, parcels);
  // expire stale LOIs and LOIs on parcels no longer owned — and anything that
  // landed on a ground-leased fee. The lessee is the landlord; fee-owner LOIs
  // are not a soft bug, they are the game asking you to manage somebody else's
  // building.
  s.lois = s.lois.filter((l) => {
    const h = s.holdings[l.bbl];
    return l.expiresM > q && !!h && !h.groundLeased;
  });
  // THE TENANTS WHO TOURED ANSWER (respondLOI: a counter held while the firm
  // looked at its other options). The same answer the counter would have had
  // on the day, read now, with the runner-up's space as it stands.
  for (const l of [...s.lois]) {
    if (l.awaitM === undefined || l.awaitM > q || !l.pending) continue;
    const r = respondLOI(s, parcels, l.id, "counter", false, { ...l.pending, due: true });
    if (r.s !== s) Object.assign(s, r.s);
  }

  // A RELIEF ASK YOU LET LAPSE IS AN ANSWER. The tenant asked in writing and
  // heard nothing for three months — that is a no, and it carries the same
  // strain a spoken no carries. Silence is not a way out of the decision.
  if (s.asks?.length) {
    const lapsed = s.asks.filter((a) => {
      const h = s.holdings[a.bbl];
      return a.expiresM <= q || !h || h.groundLeased;
    });
    s.asks = s.asks.filter((a) => {
      const h = s.holdings[a.bbl];
      return a.expiresM > q && !!h && !h.groundLeased;
    });
    for (const a of lapsed) {
      const h = s.holdings[a.bbl];
      const t = h?.tenants.find((x) => x.name === a.name && x.startM === a.tenantStartM);
      if (!t) continue;
      t.strainedM = q;
      const rec = resolveRec(parcels, s, a.bbl);
      s.news.unshift({
        q, kind: "info",
        text: `Rent relief request lapsed unanswered · ${a.name} · ${rec?.address ?? a.bbl}. Lease stays at full rent; credit risk elevated.`,
      });
    }
    if (!s.asks.length) delete s.asks;
  }

  // A LETTER FOR SPACE THAT IS GONE DOES NOT SIT ON YOUR DESK.
  //
  // Every letter is sized against the vacancy on the day it was written, and
  // more than one can be live on the same building at once — the tour sweeps
  // its own members when one signs, but two letters from DIFFERENT tours were
  // never each other's business. So you could sign the first, take the floor
  // down to a sliver, and be left holding a second letter for space that no
  // longer existed. Accepting it ran the clamp in signLoi, found less than a
  // demisable suite left, and returned without signing anything: the letter
  // vanished off the desk and no lease appeared. From the player's chair that
  // is the game quietly eating an input, which is the worst thing software can
  // do, and it is exactly what a playtester hit on a building they had just
  // finished developing.
  //
  // The fix is at the source. A prospect whose space got let while they were
  // deciding does not wait around — they go and look at somebody else's
  // building, and they say so on the way out.
  {
    const gone: LOI[] = [];
    s.lois = s.lois.filter((l) => {
      if (l.kind !== "new" && l.kind !== "expansion") return true;
      const rec = resolveRec(parcels, s, l.bbl);
      const h = s.holdings[l.bbl];
      if (!rec || !h) return true;
      const use = l.use ?? leasableUses(rec)[0] ?? "office";
      const floor = minLettableSf(rec, use);
      if (useVacantSf(rec, h, use, q) >= floor) return true;
      gone.push(l);
      return false;
    });
    for (const l of gone) {
      const rec = resolveRec(parcels, s, l.bbl);
      s.news.unshift({
        q, kind: "info",
        text: `LOI withdrawn · ${l.name} · ${rec?.address ?? "your building"}. `
          + `Their space leased to another tenant; the remainder is below minimum size.`,
      });
    }
  }

  // one relief ask citywide per month — each is a letter, not a queue
  let askIssued = false;
  for (const h of Object.values(s.holdings)) {
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec) continue;
    // ABSOLUTELY NET MEANS YOU DO NOT RUN THE BUILDING. After the lessee's
    // improvement opens, resolveRec correctly returns a tower — and without
    // this gate every landlord path (LOIs, renewals, capital plan, make-ready)
    // treated the fee owner as the operator. Skip the entire holding loop, and
    // strip any operating attachments left on older saves.
    if (h.groundLeased) {
      delete h.broker;
      delete h.leasingHold;
      delete h.specSuites;
      delete h.makeReady;
      delete h.planCutM;
      delete h.program;
      if (h.tenants.length) h.tenants = [];
      delete h.occ;
      continue;
    }

    // The flats in this building — whether it is a block of flats or a block
    // of flats with shops underneath — run on aggregate occupancy.
    const resShare = mixOf(rec).multifamily ?? 0;
    if (resShare > 0) {
      const target = useOccupancy(rec, s.econ, "multifamily");
      // THE FLOOR THAT MADE EVERY APARTMENT BUILDING THE SAME BUILDING.
      //
      // This line used to read Math.max(0.4, ...). No block of flats in this
      // city could be less than 40% let, ever — not a building delivered
      // yesterday, not one in a glut, not one whose owner had stopped paying
      // for two years. Measured over 4 seeds x 15 years, multifamily delivered
      // at 40.0% occupancy at p10, at the median AND at p90: not a
      // distribution, a rail. CLAUDE.md: a clamp the model rests on is
      // load-bearing and therefore a defect.
      //
      // It also made lease-up risk — the thing a residential developer is
      // actually paid for carrying — literally unrepresentable, because a job
      // that delivered at 10% was marked up to 40% the following month.
      //
      // RENTERS ARE A FINITE FLOW, AND A NEW BUILDING HAS TO WIN THEM
      // (2026-10-09). This walked occupancy toward a formula target and
      // floored it at a fixed lease-up curve — a new block opened a fifth let
      // and was full in 1.6 years whatever its size and whoever was looking.
      // Measured: a player building a third the size of the city's whole
      // apartment stock was 23% let in month one and 85% by month 24, while
      // the city's renters grew by a seventh of that over four years. Nobody
      // moved in; they were asserted.
      //
      // Offices, shops and sheds already lease from a finite requirement
      // (absorption.ts). Flats now do too, in aggregate: each month the city
      // has movers (about 45% of renters move a year — US renter turnover,
      // NMHC/Census) plus the new households its own looking pool is
      // absorbing, and they choose among every vacant flat in town. This
      // building wins its share of the vacant flats, weighted by how it
      // stacks up (its location/quality read against the city's, and its
      // asking rent against the market), capped at a real lease-up velocity
      // of ~8% of the building a month; its own renters move out at the same
      // turnover. In equilibrium it sits at the market's occupancy, adjusted
      // for quality — and a building that floods a soft market fills only by
      // emptying everyone else's, slowly.
      const e = s.econ;
      const resSf = useRentableSf(rec, "multifamily");
      const stab = useOccupancy(rec, e, "multifamily", true);
      const now = h.occ ?? (h.deliveredM !== undefined && q - h.deliveredM < 1 ? 0 : target);
      // Quality is this block's stabilised occupancy against the city's flats
      // as they are let today. It read stabilised occupancy against what flats
      // "usually" run at, and a matching friction cut the movers when vacancy
      // ran above that usual -- both retired 2026-11-07 (there is no normal
      // vacancy; in a glut renters find a flat faster, not slower: Wheaton
      // 1990, and the macro tick dropped the same friction 2026-10-09).
      const stockMF = e.stock?.multifamily ?? 0;
      const occCity = e.occupied?.multifamily ?? stockMF * (1 - openingVac("multifamily"));
      const poolMF = e.pool?.multifamily ?? occCity;
      const movers = occCity * flatTurnover(e) / 12 + Math.max(0, (poolMF - occCity) * 0.055);
      const vacantCity = Math.max(1, stockMF - occCity);
      const mine = Math.max(0, resSf * (1 - now));
      const occShare = stockMF > 0 ? occCity / stockMF : 1 - openingVac("multifamily");
      const quality = Math.max(0.3, stab / Math.max(0.01, occShare));
      const askRatio = managedRentPsfYr(rec, e, h, "multifamily")
        / Math.max(0.01, managedRentPsfYr(rec, e, { ...h, stance: 0 }, "multifamily"));
      const weight = quality * Math.pow(Math.max(0.5, askRatio), -3);
      const share = Math.min(1, (mine * weight) / Math.max(mine, vacantCity));
      // "Stop letting" stops the flats too: nobody new moves in, and the
      // building empties at the turnover rate. (It held only the commercial
      // legs, so a block of flats could never be emptied for a redevelopment.)
      const won = h.leasingHold ? 0 : Math.min(movers * share, resSf * MF_LEASEUP_MAX, mine);
      const left = resSf * now * flatTurnover(e) / 12;
      h.occ = Math.min(0.99, Math.max(0, now + (won - left) / Math.max(1, resSf) + rrange(s, -0.002, 0.002, "leasing")));
      // AND THE RENT ROLL TURNS OVER. A twelfth of the leases reach the market
      // each month; the rest pay what they signed. So in-place rent closes a
      // twelfth of its gap to the market a month — loss-to-lease on the way
      // up, the lag that keeps a full building's NOI from tracking the spot
      // index on the way down.
      const mkt = flatsMarkPsf(rec, s.econ, h);
      const inPlace = h.resRentPsf ?? mkt;
      // ...unless the council has stabilised the block: then the renewals are
      // held to the guideline and only the vacancies reprice (citygov.ts).
      h.resRentPsf = +flatRollStep(s.econ, rec.yearBuilt, inPlace, mkt).toFixed(4);
    }
    const renovating = h.renovatingUntilM !== undefined && q < h.renovatingUntilM;

    // --- obsolescence --------------------------------------------------------
    //
    // THIS USED TO BE A COIN FLIP WITH A FLOOR, AND IT SAT BELOW THE COMMERCIAL
    // GUARD, WHICH MEANT APARTMENTS NEVER AGED AT ALL.
    //
    // The old rule: wait 240-320 months since the last capital, then roll a 2%
    // monthly chance of dropping one named grade, and reset the clock. Measured
    // over a 600-month hold that is two steps from `good`, one from `standard`
    // and — because the ladder returned null at the bottom — NONE from `worn`.
    // 55% of this city's built stock starts worn. Half the map was immune to
    // age, and because worn carries a +70bp cap spread it was also the cheapest,
    // highest-yielding half. Buy the best yield on the tape, hold it forever,
    // spend nothing: measured at a $158.9M median over twenty seeds against a
    // $218.4M median for a policy that did everything.
    //
    // The street has always had the right model — tickAssetManagement in
    // rivals.ts decays condIdx every month and arrests it with a capital plan of
    // about 30bps of gross assets a year, and its comment says the firms that
    // skip it "are marked down for it exactly the way the player is". They were
    // not. This is the player's half of that sentence.
    //
    // The plan is automatic and has no control anywhere, because a monthly
    // maintenance prompt is a chore and this is not one: it is debited like tax
    // and overhead, it lands on the `capex` line in the Books, and the only
    // thing that stops it is running out of money — which is exactly the doom
    // loop that should follow being over-levered into a downturn. The DECISION
    // is the capital programme in dev.ts, which the plan cannot substitute for.
    if (!renovating && rec.class !== "land" && rec.bldgArea > 0) {
      h.lastCapM = h.lastCapM ?? h.boughtM;
      if (h.condIdx === undefined) h.condIdx = initialCondIdx(rec, h.boughtM, h.condition);
      const was = h.condition;

      // The bricks go down every month. Old bones go down faster: the same
      // dollar of plan buys less on a 1928 building than on a 2015 one, which
      // is the whole reason a city has to keep rebuilding itself.
      // ...and cheap plant faster still — see specWearMult. The plan bill
      // below scales with this, so a value building's reserve is bigger.
      // (a recession-label 1.2x on wear is gone: deferred maintenance is an
      // owner's capex decision, which is modelled where it is taken.)
      // condWear in value.ts, so the Operations panel quotes the same bill.
      const wear = condWear(rec, q);
      h.condIdx -= wear;

      // THE CAPITAL PLAN. 34bps of gross asset value a year, spent without being
      // asked. It is the first thing that goes when the money is short.
      // HOW THE BUILDING IS RUN, as the tenants experience it — which is not
      // the switch, it is the average of the switch over about three years. A
      // service cut shows up in NOI next month and in the rent roll in 2007.
      const svc = serviceSpec(h.service);
      h.svcIdx = (h.svcIdx ?? SVC_START) + (svc.aim - (h.svcIdx ?? SVC_START)) * SVC_SPEED;

      // THE CAPITAL PLAN, AND IT IS A DECISION NOW. It was a constant charged
      // on every building unconditionally, and this file said so: "the plan is
      // automatic and has no control anywhere". Measured over 1,046 building-
      // years, condition improved 44 times and slipped 9 — the automatic plan
      // out-ran decay on 83% of all movement, so there was no way to run a
      // building well and no way to run one badly except by going broke.
      //
      // Priced against what THIS building consumes, so an old office eats more
      // reserve than a new shed. Defer sets no planCutM: choosing not to spend
      // is not the same as being unable to, and the annual warning in sim.ts
      // is about the second thing.
      const plan = planSpec(h.plan);
      const gav = ownedHoldingValue(s, parcels, h);
      const want = capPlanBillMo(gav, wear, plan.mult);
      // A SWEEP TRAPS PROPERTY CASH FLOW — it does not freeze the firm's
      // chequebook. Charging the plan from firm cash while a deed is swept used
      // to be refused outright, which printed "capital plan went unfunded" on a
      // sponsor sitting on millions and left the bricks to rot for no reason a
      // lender would recognise. The sweep still takes surplus NOI to principal
      // in debt.ts; the reserve cheque is sponsor equity, same as a cure.
      // Fund this month when the firm can pay this month's bill — a 4× cash
      // buffer used to cut the plan while three months of runway were still in
      // the account, which read the same way to the player.
      //
      // AND THE BILL IS PAID OUT OF LIQUIDITY, NOT THE CURRENT ACCOUNT. This
      // is the reserve cheque the owner named out loud: a firm with an open
      // revolver does not let a roof go because the operating balance dipped
      // below thirty-four basis points of one building's value for one month.
      // Deferring maintenance to save the draw is a decision — `plan: defer`
      // is the button for it — and it is not the same thing as being unable to
      // write the cheque. Nothing here is cheaper: the reserve rate, the wear
      // it is scaled by and the lift it buys are all untouched, the draw runs
      // at index+400 until idle cash sweeps it, and `planCutM` still fires
      // (with the warning sim.ts prints off it) when cash AND line are both
      // gone, which is now what "could not fund the plan" actually means.
      //
      // Cash first in the TEST as well as in the payment, and not for taste:
      // `fundableNow` walks the whole book through `netWorth`, and this runs
      // once per building per month. Asking it only when the account is
      // actually short keeps the ordinary case free.
      if (want > 0 && (s.cash >= want || fundableNow(s, parcels) >= want)) {
        partnerFunds(s, h, fundAndBook(s, parcels, want, "capex", { bbl: h.bbl }));
        h.condIdx += wear * plan.lift;
        h.lastCapM = q;
      } else if (want > 0) {
        // A new stretch starts unless last month was cut too.
        if (h.planCutM !== q - 1 || h.planCutSinceM === undefined) h.planCutSinceM = q;
        h.planCutM = q;
      }
      // A building can never be made better than its bones allow — see
      // condCeiling. New construction is the only way to own the top of the
      // scale, which is most of what a developer is buying.
      h.condIdx = Math.max(0.20, Math.min(condCeiling(rec, q), h.condIdx));
      h.condition = condGrade(h.condIdx);
      if (h.condition !== was && CONDITION_RENT_MULT[h.condition] < CONDITION_RENT_MULT[was]) {
        s.news.unshift({
          q, kind: "warn",
          text: h.condition === "obsolete"
            ? `${rec.address} is now obsolete. Building systems at end of life; no new leasing or institutional lending until it is renovated.`
            : `${rec.address} downgraded to ${h.condition} condition. Expect lower rents.`
              + (h.planCutM !== undefined && q - h.planCutM < 24 ? " Capital plan unfunded." : ""),
        });
      }
    }

    if (!isCommercial(rec)) continue;

    // move-outs: leases that reached expiry without a signed renewal.
    // The space goes into make-ready — a turn cost now, leasable in a few months.
    const movedOut = h.tenants.filter((t) => t.endM <= q);
    h.tenants = h.tenants.filter((t) => t.endM > q);
    if (movedOut.length) {
      const outSf = movedOut.reduce((sum, t) => sum + t.sf, 0);
      const mergeCost = movedOut.reduce((n, mo) => n + recombinationCost(rec, mo, s.econ.costIdx), 0);
      const turnCost = Math.round(outSf * MAKE_READY_PSF * s.econ.costIdx) + mergeCost;
      s.cash -= turnCost;
      logBooks(s, "capex", turnCost, h.bbl);
      partnerFunds(s, h, turnCost);
      // THE DEPOSIT GOES BACK. It was never yours: it arrived as cash at
      // signing and sat as a liability against your net worth for the whole
      // term. A tenant who left owing you nothing takes it with them; one who
      // defaulted forfeited it when they went, and is not in this list.
      const returned = movedOut.reduce((sum, t) => sum + (t.deposit ?? 0), 0);
      if (returned > 0) moveDeposit(s, h, -returned);
      // Downtime is the expensive half of rollover and nobody underwrites it
      // honestly. A suite handed back in a soft office market is dark for the
      // better part of a year: demo, demise, permit, market, build out.
      // How long a suite sits dark is how many tenants are looking per vacant
      // foot of its use (reletLag: movers and the unhoused queue over the
      // space actually empty), not the cycle's label and not a gap to any
      // vacancy norm.
      const soft = reletLag(s.econ, dominantUse(rec));
      // Downtime is a property of the SPACE, not the building: a shop relets
      // faster than a floor, and each turns on its own clock.
      const lagFor = (u: BuiltClass | undefined) => reletMonths(u ?? dominantUse(rec));
      const entries = movedOut.map((mo) => ({
        sf: mo.sf,
        use: mo.use,
        readyM: q + Math.max(1, Math.round(lagFor(mo.use ?? dominantUse(rec)) * soft * rrange(s, 0.7, 1.4, "leasing"))),
        blockId: blockIdForSf(rec, h, (mo.use ?? dominantUse(rec)) as BuiltClass, mo.sf),
      }));
      const down = Math.max(...entries.map((e) => e.readyM - q));
      h.makeReady = [...(h.makeReady ?? []), ...entries];
      // WHY: each firm that left at term, largest first, read from its own
      // books — and why it did not renew, when it said. Where it went is
      // written when it signs (streetRolls.ts), caused by this.
      const leftWhy = new Map<Tenant, number>();
      for (const mo of [...movedOut].sort((a, b) => b.sf * b.rentPsf - a.sf * a.rentPsf).slice(0, 4)) {
        leftWhy.set(mo, why(s, {
          k: "tenant.left", a: "tenant", name: mo.name, bbl: rec.bbl,
          n: { sf: mo.sf, rentYr: Math.round(mo.rentPsf * mo.sf) },
          t: `${mo.name} left at lease end · ${(mo.sf / 1000).toFixed(1)}k sf · −$${Math.round(mo.rentPsf * mo.sf / 1000)}k/yr${mo.nonRenewWhy ? ` · ${mo.nonRenewWhy}` : ""}`,
        }, [whyTenantBooks(s, mo, tenantFin(s.econ, { ...mo }))]));
      }
      // City pool: material departures become searchers (or leave-town noise).
      for (const mo of movedOut) {
        noteTenantSfChange(s, (mo.use ?? dominantUse(rec)) as BuiltClass, mo.sf);
        // ...and the firm goes looking, in the same pool the street tours
        // (streetRolls.ts) — where it lands is news when it signs.
        playerTenantLeft(s, mo, rec.bbl, leftWhy.get(mo));
      }
      // THE ONE WORTH NAMING. Most departures leave through this aggregate
      // line, not the earlier "is not renewing" notice — a letter that sat
      // unanswered, a term that just ran out. The square footage is a
      // statistic; the firm that was here nineteen years, and where they
      // went, is the part a landlord actually repeats at dinner.
      const notable = [...movedOut].sort((a, b) =>
        (q - b.startM) * 2 + b.sf / 1000 - ((q - a.startM) * 2 + a.sf / 1000))[0];
      let gone = "";
      if (notable) {
        const yrsIn = Math.floor((q - notable.startM) / 12);
        if (yrsIn >= 8 || notable.sf >= 8000) {
          // Where it goes is not known yet: it is looking (streetRolls.ts),
          // and the paper reports it when it signs somewhere.
          gone = ` ${notable.name}${yrsIn >= 8 ? ` (${yrsIn} years)` : ""} moved out; seeking space elsewhere.`;
        }
      }
      const leftIds = [...leftWhy.values()];
      s.news.unshift({
        q, kind: "info",
        text: `Lease expiry · ${rec.address} · ${(outSf / 1000).toFixed(1)}k sf vacant · $${(turnCost / 1000).toFixed(0)}K make-ready · ${down} months to market.${gone}`,
        why: why(s, {
          k: "building.rollover", a: "player", bbl: rec.bbl,
          n: { sf: outSf, firms: movedOut.length, monthsToMarket: down },
          t: `${rec.address} · ${movedOut.length} lease${movedOut.length === 1 ? "" : "s"} ended · ${(outSf / 1000).toFixed(1)}k sf empty`,
        }, leftIds),
      });
    }
    // finished turns come off the books
    if (h.makeReady) {
      h.makeReady = h.makeReady.filter((m) => m.readyM > q);
      if (!h.makeReady.length) delete h.makeReady;
    }
    // A LEASING EXCLUSIVE IS NOT A RETAINER, and charging one had the
    // economics exactly backwards: the invoice was largest on the building
    // that was emptiest and nothing at all arrived on the day a lease was
    // finally signed. No house in the business works that way. They tour the
    // space for nothing for as long as it takes and are paid a commission at
    // the signing, which is charged where every other leasing commission in
    // this file is charged — inside loiSigningCost, at the rate
    // exclusiveFeeRate returns.
    //
    // The lapse survives the change and matters more without the retainer
    // than it did with one. An exclusive on a building with nothing left to
    // lease has no subject, and a free exclusive left on the file forever
    // would quietly take six points of every renewal in a full building for
    // work nobody did.
    if (h.broker && vacantSf(rec, h) <= 500) delete h.broker;

    // --- credit events ------------------------------------------------------
    // Tenants fail. They fail far more often in a downturn, far more often
    // when they were weak credit to begin with, and the space comes back
    // mid-term with no notice and no termination fee worth collecting. This is
    // the risk a rent roll of unrated startups is actually carrying, and the
    // reason a boring insurance company at a lower rent underwrites better.
    for (let i = h.tenants.length - 1; i >= 0; i--) {
      const t = h.tenants[i];
      if (q - t.startM < 6) continue;                       // give them a quarter to fail
      // THE TENANT'S OWN BOOKS DECIDE (2026-10-15). This was a hazard built
      // from the labour market, the credit grade, the trade's momentum and a
      // refusal multiplier: 0.00035 x cycle x grade x strain x (1 + stress).
      // Now the business carries a revenue line, a fixed rent, its own debt at
      // its own rate, and a cash balance (tenantBooks.ts): it goes dark when
      // its interest cover collapses and its cash runs out. A refused relief
      // letter still hurts — the rent it could not carry is still being
      // charged — but through the cash it drains, not a multiplier.
      const fin = tickTenantFin(s.econ, t, q < (t.freeUntilM ?? -Infinity) ? 0 : t.rentPsf * t.sf, s.econ.creditIdx ?? 1);
      if (!tenantInsolvent(fin) && rng(s, "leasing") >= BACKGROUND_FAIL[t.credit]) continue;
      // FORFEITING A DEPOSIT IS NOT A CASH RECEIPT. It was collected at
      // signing and has been sitting in your account ever since as somebody
      // else's money; what changes on a default is that you stop owing it
      // back. This used to splice the tenant — correctly releasing the
      // liability, which is the whole forfeiture — and then ALSO credit three
      // months of contract rent as if the deposit were arriving now. You were
      // paid twice, and the news reported the phantom number as the deposit.
      const kept = Math.round(t.deposit ?? 0);
      // WHY (why.ts): the books that failed it, read before it leaves the roll.
      const whyBooks = whyTenantBooks(s, t, fin);
      h.tenants.splice(i, 1);
      // ...AND THE FORFEITURE IS INCOME, even though no cash moves.
      //
      // The correction above stopped the double-credit and left the books
      // silent. Releasing the liability IS the gain: the money has been in
      // your account since signing, and the entry that belongs here is against
      // the deposit you no longer owe, not against the bank. Without it a
      // forfeited deposit was a real improvement in net worth that the Books
      // page could not account for.
      //
      // Found by reconciling cash against the ledger every month for fifty
      // years — this was the residue left after the balloon cheque was fixed,
      // and it shows up as money APPEARING, which is the tell for a liability
      // being released rather than an asset arriving.
      // Already in the purse that held it (moveDeposit) — the vehicle for a fund deed.
      if (kept > 0) logBooks(s, "noi", kept, h.bbl, true);
      // The vehicle already holds that cash: the forfeiture is settled where it
      // sits (the right-purse identity, invariants.ts).
      if (kept > 0 && purseOf(s, h) === "fund" && s.fund) s.fund.deedSettled = (s.fund.deedSettled ?? 0) + kept;
      const merge = recombinationCost(rec, t, s.econ.costIdx);
      if (merge > 0) {
        s.cash -= merge;
        logBooks(s, "capex", merge, h.bbl);
        partnerFunds(s, h, merge);
      }
      const down = Math.max(2, Math.round((rec.class === "office" ? 6 : 4) * rrange(s, 0.8, 1.5, "leasing")));
      h.makeReady = [...(h.makeReady ?? []), {
        sf: t.sf, readyM: q + down, use: t.use,
        blockId: blockIdForSf(rec, h, (t.use ?? dominantUse(rec)) as BuiltClass, t.sf),
      }];
      noteTenantSfChange(s, (t.use ?? dominantUse(rec)) as BuiltClass, t.sf);
      // TENURE IS THE STORY. "A tenant failed" is a statistic; "the firm that
      // has been on your fourth floor since 2004 failed" is a month you
      // remember. The engine has always known how long they were there — it
      // just never said so.
      h.wentDark = { q, name: t.name, sf: t.sf, share: t.sf / Math.max(1, rentableSf(rec)) };
      const yrsIn = Math.floor((q - t.startM) / 12);
      const tenure = yrsIn >= 8 ? `, ${yrsIn} years in the building,` : "";
      s.news.unshift({
        q, kind: "warn",
        text: `${t.name}${tenure} filed and went dark at ${rec.address} — ${(t.sf / 1000).toFixed(1)}k sf vacant with ${(t.endM - q) / 12 > 1 ? `${((t.endM - q) / 12).toFixed(1)} years` : `${t.endM - q} months`} left on the lease. Deposit retained: $${(kept / 1000).toFixed(0)}K.`,
        why: why(s, {
          k: "tenant.dark", a: "tenant", name: t.name, bbl: rec.bbl,
          n: { sf: t.sf, rentYr: Math.round(t.rentPsf * t.sf), monthsLeft: t.endM - q },
          t: `${t.name} went dark · ${(t.sf / 1000).toFixed(1)}k sf · rent roll −$${Math.round(t.rentPsf * t.sf / 1000)}k/yr`,
        }, [whyBooks]),
      });
    }

    // --- the tenant who asks --------------------------------------------------
    //
    // Before a weak tenant goes dark, they do the thing real tenants do: they
    // CALL. A firm in a contracting trade, paying over the market, with real
    // term left, asks to reopen the lease — a cut today for years of term
    // tomorrow, the blend-and-extend you could always offer them, proposed
    // from the other side of the table. It arrives as a letter on the desk
    // and a news line, never a pop-up (a thirty-tenant portfolio would be a
    // fire alarm every quarter), it waits three months, and both answers are
    // priced: grant it and the roll keeps its covenant at a lower number;
    // refuse it and the face rent survives while the tenant runs strained —
    // three times the default risk for two years, and they remember it at
    // the renewal. At most one ask arrives citywide per month, because the
    // point is that each one is a real letter from a real tenant, not a queue.
    // THE GIVEBACK. A tenant who has genuinely shrunk does not ask for a rent
    // cut — they are paying for floors nobody sits on, and before they go dark
    // they do the other thing real tenants do: offer the space back. Take it
    // and you have vacancy today plus a tenant who fits what they hold; hold
    // them to the lease and the face rent survives on a business carrying
    // empty floors, which is how defaults are made. Same discipline as the
    // relief letter: one ask citywide per month, a real letter, both answers
    // priced. Gated on a seed hash rather than the RNG so the leasing stream
    // is untouched and every seed-pinned number still reproduces.
    if (!askIssued) {
      for (let i = 0; i < h.tenants.length; i++) {
        const t = h.tenants[i];
        const left = t.endM - q;
        if (left < 12 || left > 60) continue;
        if (t.reliefAskedM !== undefined && q - t.reliefAskedM < 48) continue;
        if ((s.asks ?? []).some((a) => a.bbl === h.bbl && a.name === t.name && a.tenantStartM === t.startM)) continue;
        const needG = t.sf * (t.staff ?? 1);
        if (needG >= t.sf * 0.62) continue;                 // not shrunk enough to give a floor back
        const use = t.use ?? (rec.class as BuiltClass);
        const newSf = Math.max(minLettableSf(rec, use), fitWantSf(rec, needG, t.sf, use) || t.sf);
        const freed = t.sf - newSf;
        if (freed < t.sf * 0.15) continue;                  // nothing that demises cleanly
        if (hashChance(`gb:${s.seed}:${h.bbl}:${t.name}:${t.startM}:${q}`) >= 0.05) continue;
        t.reliefAskedM = q;
        askIssued = true;
        if (!s.asks) s.asks = [];
        const id = s.nextAskId ?? 1;
        s.nextAskId = id + 1;
        s.asks.push({
          id, bbl: h.bbl, name: t.name, tenantStartM: t.startM,
          sf: t.sf, currentPsf: t.rentPsf, askPsf: t.rentPsf, addM: 0,
          arrivedM: q, expiresM: q + 3, kind: "giveback", giveSf: freed,
        });
        const yrsIn = Math.floor((q - t.startM) / 12);
        s.news.unshift({
          q, kind: "warn", bbl: h.bbl,
          text: `${t.name}${yrsIn >= 8 ? `, your tenant of ${yrsIn} years at ${rec.address},` : ` at ${rec.address}`} `
            + `wants to hand back ${(freed / 1000).toFixed(1)}k sf (downsizing). `
            + `Accept the surrender or hold them to the lease. `
            + `Respond by ${monthLabel(q + 3)}.`,
        });
        break;
      }
    }
    if (!askIssued) {
      for (let i = 0; i < h.tenants.length; i++) {
        const t = h.tenants[i];
        const left = t.endM - q;
        if (left < 12 || left > 60) continue;
        if (t.credit === 2) continue;                       // investment grade does not beg
        // A tenant shrunk far enough to hand a floor back offers the floor (the
        // giveback above), not a rent cut — and asking for the cut first would
        // set the 48-month clock and block the giveback it should have made.
        if ((t.staff ?? 1) < 0.62) continue;
        if (t.reliefAskedM !== undefined && q - t.reliefAskedM < 48) continue;
        if ((s.asks ?? []).some((a) => a.bbl === h.bbl && a.name === t.name && a.tenantStartM === t.startM)) continue;
        const use = t.use ?? (rec.class as BuiltClass);
        const market = Math.max(1, managedRentPsfYr(rec, s.econ, h, use));
        const over = t.rentPsf / market;
        // WHAT MAKES A TENANT ASK. Measured over 1,596 tenant-months: a lease
        // materially over market essentially never exists here — escalations
        // run 2.5% against a market compounding faster, so sitting tenants
        // ride further UNDER market every year. The real trigger was never
        // the lease-versus-market spread anyway: a tenant asks for relief
        // when THEIR BUSINESS cannot make the rent — their trade is in a
        // bust, their headcount is shrinking, and the number on the lease is
        // the number they can no longer pay, wherever the market sits. Being
        // over market on top of that just makes them ask sooner and harder.
        const stress = industryStress(s.econ, t.sector);
        // Their books, not the headlines: cover thinning, cash running down.
        const squeeze = tenantSqueeze(tenantFin(s.econ, t)) + Math.max(0, over - 1) * 2;
        if (squeeze <= 0.65) continue;                      // healthy trades honour their paper
        // ...and it writes when its books say it cannot carry the rent: the
        // business is losing money after paying it (margin under nought), or
        // it cannot cover its interest and has under a month of costs in the
        // bank. This was a coin, up to 7% a month on the squeeze.
        const fin = tenantFin(s.econ, t);
        if (!(fin.margin < 0 || (fin.cover < 1 && fin.liqM < 1))) continue;
        t.reliefAskedM = q;
        askIssued = true;
        // The ask is a cut off the rent they PAY — their problem is the
        // cheque, not the comp sheet. If they are under market, granting it
        // means renting below a market you could re-let at... minus the
        // downtime, the fit-out, and the odds this tenant goes dark instead.
        // That arithmetic is the whole decision, and the card shows both numbers.
        const askPsf = +(t.rentPsf * (over > 1.1 || stress > 0.3 ? 0.85 : 0.90)).toFixed(2);
        const addM = Math.round(24 + 24 * Math.min(1, Math.max(0, over - 1)) + 24 * Math.min(1, stress * 2));
        if (!s.asks) s.asks = [];
        const id = s.nextAskId ?? 1;
        s.nextAskId = id + 1;
        s.asks.push({
          id, bbl: h.bbl, name: t.name, tenantStartM: t.startM,
          sf: t.sf, currentPsf: t.rentPsf, askPsf, addM,
          arrivedM: q, expiresM: q + 3,
        });
        const yrsIn = Math.floor((q - t.startM) / 12);
        s.news.unshift({
          q, kind: "warn",
          text: `${t.name}${yrsIn >= 8 ? `, your tenant of ${yrsIn} years at ${rec.address},` : ` at ${rec.address}`} `
            + `requests rent relief (${INDUSTRY_LABEL[t.sector].toLowerCase()} downturn). `
            // to the cent: a 10% cut on a $7 warehouse rent read "$7 vs $7 ... offers $7"
            + `Paying $${t.rentPsf.toFixed(2)}/sf vs $${market.toFixed(2)} market. `
            + `Offers $${askPsf.toFixed(2)}/sf for ${Math.round(addM / 12)} more years of term. `
            + `Respond by ${monthLabel(q + 3)}.`,
        });
        break;
      }
    }

    // contractual escalations — the bump on the paper, defaulting to the old
    // silent 2.5% so pre-negotiation leases keep compounding the same way.
    for (const t of h.tenants) {
      const age = q - t.startM;
      if (age > 0 && age % 12 === 0) {
        t.rentPsf = +(t.rentPsf * (1 + bumpOf(t) / 100)).toFixed(2);
        // AND THE COVENANT MIGRATES. Credit was frozen at signing, so a decade
        // of technology boom never improved a roll and a five-year bust never
        // degraded one — measured at zero credit changes across 163 tenancies.
        // It already drives default odds, deposit size, the renewal discount
        // and the lender's haircut. This is the only wire missing.
        // ...on the tenant's own numbers, rated the way an agency rates: the
        // lower of what its size earns (creditOfSize, the street's covenant
        // rule, on the feet its headcount needs today) and what its interest
        // cover and cash earn (tenantBooks.ts finGrade, S&P's ratio grid).
        // This was a coin: a step up on 15% a year past 5x cover and six
        // months of cash, a step down on 35% under 1.5x or a month of cash.
        const f = tenantFin(s.econ, t);
        const sized = sizeGrade(t.use ?? dominantUse(rec), t.sf * (t.staff ?? 1) / Math.max(0.2, t.staffSign ?? 1));
        t.credit = Math.min(sized ?? t.credit, finGrade(f)) as Credit;
      }
      // HEADCOUNT. Measured, a p95 boom compounds this to 1.65x over two years
      // and a bust runs it back down. Everything else in this block reads it.
      t.staff = clampL((t.staff ?? 1) * (1 + (s.econ.industryMom?.[t.sector] ?? 0) * 1.6 + rrange(s, -0.004, 0.004, "leasing")), 0.40, 2.6);
    }

    // --- the roll grows -----------------------------------------------------
    //
    // A tenant who has outgrown their suite has exactly two futures and you
    // choose which: they take the space next door, or they tour. If there is
    // room, a letter arrives and it is a real decision — the certain covenant
    // coterminous with a lease you already hold, against holding the suite for
    // a full-term tenant at a better number. If there is no room, nothing
    // arrives and renewalIntent quietly halves, which is why keeping a floor of
    // slack in a building with a growing anchor is asset management and not
    // sloppiness.
    for (let i = 0; i < h.tenants.length && !h.leasingHold && !renovating; i++) {
      const t = h.tenants[i];
      const need = t.sf * (t.staff ?? 1);
      if (need < t.sf * 1.30) continue;
      if (t.endM - q < 12) continue;              // inside a year it is a renewal question
      if (t.askedM !== undefined && q - t.askedM < 24) continue;
      if (s.lois.some((l) => l.bbl === h.bbl && l.tenantIdx === i)) continue;
      const use = t.use ?? leasableUses(rec)[0] ?? "office";
      const free = useVacantSf(rec, h, use, q);
      // THE MUST-TAKE — how dead footage actually leaves a building.
      //
      // When a leg's whole leftover is under the smallest tenancy the building
      // demises, that space is not on the market at all: no tour can be shown
      // it, no letter can be minted for it, and it stays dead for ever unless a
      // sitting tenant hands back enough to make a suite of it again. Measured
      // on seed 4242, three of fourteen commercial holdings ended 25 years that
      // way. A landlord's answer is not to relabel the number — it is to put the
      // remnant into the neighbour's lease, whole, at the leg's rent and with no
      // allowance, because a remnant joins an existing demise rather than being
      // fitted out as a suite of its own. That is the same must-take clause the
      // business has always used, and it is the only way these feet can clear.
      //
      // `supportableOcc` is not consulted and cannot be: the ceiling is a
      // statement about how much of this address the MARKET will absorb, and
      // this space is below the size at which the market transacts at all. The
      // exposure is bounded by construction — at most one demise floor per leg.
      //
      // It also does not consume the patience draw below. A must-take is the
      // landlord's move on their own dead footage, not the tenant getting round
      // to a requirement, and a draw here would re-roll the leasing stream for
      // every seed in the repo.
      const dead = unlettableRemainderSf(rec, h, use);
      const remnant = dead > 0 ? Math.floor(Math.min(free, dead)) : 0;
      if (remnant > 0) {
        t.askedM = q;
        const legMarket = managedRentPsfYr(rec, s.econ, h, use);
        s.lois.push({
          id: s.nextLoiId++, arrivedM: q, bbl: h.bbl, kind: "expansion", use,
          name: t.name, sector: t.sector, credit: t.credit, sf: remnant,
          rentPsf: +legMarket.toFixed(2),
          termM: Math.max(24, t.endM - q),        // coterminous with what they hold
          tiPsf: 0,
          freeM: 0,
          bumpPct: bumpOf(t),
          net: t.net, recovery: recoveryOf(t),
          expiresM: q + 3, tenantIdx: i,
        });
        s.news.unshift({
          q, kind: "deal", bbl: h.bbl,
          text: `Expansion request · ${t.name} · ${rec.address} · ${remnant.toLocaleString()} sf remainder next door `
            + `(below the ${minLettableSf(rec, use).toLocaleString()} sf minimum, unleasable otherwise). `
            + `Coterminous with their lease. Awaiting your answer.`,
        });
        continue;
      }
      // A GROWING FIRM ON A WEAK CORNER MOVES; IT DOES NOT DOUBLE DOWN.
      // Expansion was the hole in the occupancy ceiling: it walked straight
      // past supportableOcc, so a fringe building filled itself one sitting
      // tenant at a time. Above what the address supports the space next door
      // stops being the obvious answer and a better building across town
      // starts being it — which is the same conversation fLoc is having at
      // the renewal, one lease earlier.
      const legAll = useRentableSf(rec, use);
      const room = Math.max(0, free - (1 - supportableOcc(s.econ, rec, use)) * legAll);
      if (room < minLettableSf(rec, use)) continue;
      const wantSf = fitWantSf(rec, Math.min(free, room, need - t.sf), free, use);
      if (!wantSf || wantSf > room + typicalSuiteSf(rec, use) * 0.15) continue;
      // No die for "they get round to it" (2026-11-11): a firm that needs the
      // feet and has them next door asks; askedM keeps it from asking twice.
      t.askedM = q;
      // WHAT IT OFFERS FOR THE FEET NEXT DOOR, FROM ITS OWN OPTIONS, as a new
      // letter's tenant does (offerForPlayer) — sitting, so the move is not
      // a cost of taking them — through the one net-effective rule
      // (letterTerms). The rent was the market times a die (0.96-1.06).
      const xTerm = Math.max(24, t.endM - q);   // coterminous with what they hold
      const xPost = letterPost(s, rec, h, use, "expansion");
      const xPostEff = xPost.face * (1 - xPost.pkg);
      const xOffer = offerForPlayer(s, parcels, t, use, wantSf, rec, overallScore(rec, s.econ, use, h.condIdx),
        useRentPsfYr(rec, s.econ, h.condition, use, h.condIdx), xPostEff, xTerm, true);
      // a firm whose most for the feet is nothing does not ask for them
      if (!(xOffer.bid > 0)) continue;
      const xEff = xPostEff * xOffer.bid;
      // THE SPACE NEXT DOOR IS NEW TO THEM: somebody else's old suite (or a
      // shell), so it needs the fit-out a new tenant's would over the same
      // coterminous term (fitOutPsf).
      const xTerms = letterTerms(xPost.face, xEff, fitOutPsf(s, rec, h, use, xTerm, shellShare(rec, h, use, q)), xTerm, use);
      s.lois.push({
        id: s.nextLoiId++, arrivedM: q, bbl: h.bbl, kind: "expansion", use,
        name: t.name, sector: t.sector, credit: t.credit, sf: wantSf,
        rentPsf: xTerms.rentPsf,
        termM: xTerm,
        tiPsf: xTerms.tiPsf,
        freeM: xTerms.freeM,
        // Coterminous paper keeps the escalator they already live under.
        bumpPct: bumpOf(t),
        net: t.net, recovery: recoveryOf(t),
        expiresM: q + 3, tenantIdx: i,
      });
      stampReservation(s.lois[s.lois.length - 1], xEff, xOffer.res, { patienceM: xOffer.patienceM, altBbl: xOffer.alt });
      s.news.unshift({
        q, kind: "deal", bbl: h.bbl,
        text: `${t.name} has grown into their space at ${rec.address} and wants the ${(wantSf / 1000).toFixed(1)}k sf next door, coterminous with the lease they are on.`,
      });
    }

    // renewal talks open six months ahead of expiry — unless you have stopped
    // letting the building, in which case nobody is offered a renewal and the
    // roll simply runs off. That is how a building gets emptied for a
    // demolition, and it is slow and expensive on purpose.
    for (let i = 0; i < h.tenants.length && !h.leasingHold; i++) {
      const t = h.tenants[i];
      if (t.endM !== q + 6) continue;
      if (s.lois.some((l) => l.bbl === h.bbl && l.tenantIdx === i)) continue;
      // WHETHER THEY EVEN WRITE. This was `rng(s, "leasing") < industryStress * 0.55` and
      // industryStress is zero most months, so a renewal letter arrived every
      // time a lease rolled and nothing the owner did to the building had any
      // bearing on it. See renewalIntent: how it is run, what state it is in,
      // what you are charging, what their trade is doing, whether it still
      // fits them. And the notice says which of those it was.
      // A tenant that has already signed for a competitor's build-to-suit
      // does not write a renewal letter: its notice is the other building.
      if (t.leavingFor) {
        t.nonRenewM = q;
        t.nonRenewWhy = t.leavingFor;
        s.news.unshift({
          q, kind: "warn",
          text: `Non-renewal · ${t.name} · ${rec.address} — ${t.leavingFor}. ${(t.sf / 1000).toFixed(1)}k sf available ${monthLabel(t.endM)}.`,
        });
        continue;
      }
      const ri = renewalIntent(s, rec, h, t, parcels);
      if (rng(s, "leasing") > ri.p) {
        t.nonRenewM = q;
        t.nonRenewWhy = ri.why[0];
        // WHERE THEY GO is reported when they sign: at the lease's end the
        // firm joins the town's looking pool (streetRolls.ts) and takes space
        // in somebody's building — or finds nothing and leaves town.
        const yrsIn = Math.floor((q - t.startM) / 12);
        s.news.unshift({
          q, kind: "warn",
          text: `Non-renewal · ${t.name}${yrsIn >= 8 ? ` (${yrsIn} years)` : ""} · ${rec.address} — ${ri.why[0]}. `
            + `${(t.sf / 1000).toFixed(1)}k sf available ${monthLabel(t.endM)}.`,
        });
        continue;
      }
      // THE TENANT'S OWN MARKET, not the building's blended one. A renewal is
      // for the space this tenant is sitting in, and the shop on the ground
      // floor of an office building renews against shop rents. Passing no use
      // fell through to the area-weighted blend of every market in the stack —
      // see managedRentPsfYr, which says so — so the ironmonger under a tower
      // was quoted a renewal off a number that is mostly office.
      const market = managedRentPsfYr(rec, s.econ, h, t.use ?? leasableUses(rec)[0]);
      // WHAT IT OFFERS TO STAY, FROM ITS OWN OPTIONS (ONE ECONOMY step 4,
      // streetRolls.ts offerForPlayer): the space it sits in, at your market
      // rent less the market's package, against its broker's shortlist down
      // the street — every one of which costs it a move. It offers your rent
      // when staying is the better deal and less when the street has better.
      // This replaced a leverage table on how far over market it was paying
      // and a discount on the class's vacancy against a "natural" rate.
      const tUse = (t.use ?? leasableUses(rec)[0] ?? "office") as BuiltClass;
      const rPost = letterPost(s, rec, h, tUse, "renewal");
      const rPostEff = rPost.face * (1 - rPost.pkg);
      const stay = offerForPlayer(s, parcels, t, tUse, t.sf, rec, overallScore(rec, s.econ, tUse, h.condIdx),
        useRentPsfYr(rec, s.econ, h.condition, tUse, h.condIdx), rPostEff, 60, true);
      // THE RENEWAL RENT SPLITS THE MOVE THE TENANT SAVES. Staying spares it
      // the move (its options down the street all cost one; staying does
      // not), so the most it pays to stay (`stay.res`) sits over the market's
      // effective by about that saving, and landlord and tenant split it
      // down the middle (a Nash bargain: neither has the other's outside
      // option to threaten with) — or, where the street is better and it
      // will pay less than the market, it offers its most. This replaced a
      // credit discount (0.97/1.00/1.02), a trade multiplier on rails
      // (0.78-1.18) that counted again what the firm's books already put in
      // its bid, and a floor at 60% of the market.
      // ...AT THE STREET'S RENEWAL DEAL (2026-11-29): the split is between
      // what this book will take from a sitting tenant (`reservation`, the
      // make-ready included) and that most, never over the post — the rule a
      // street tenant renews on (streetRolls.ts renewInPlace at `bargain`),
      // which offerForPlayer already computes (`bid`). The letter split the
      // gap between the post and the most instead, so a firm that would pay
      // over the post opened OVER it, and one the street tempted (its most
      // under the post) opened at its most, keeping nothing back: seed 12007,
      // the inherited book, 60 months, a sitting office tenant's letter at
      // $36.81 effective where the street's deal for the same firm was $30.13
      // (+22%). New letters already open at the street's deal (tourOpen);
      // what the firm keeps back over the opener stays its reservation (resNE).
      // A firm whose most to stay is nothing writes no renewal letter: the
      // roll runs off at expiry and it leaves (offerForPlayer bid 0; the
      // 0.4-of-the-post floor that stood there never reached this rent,
      // which reads `res`, so such a letter carried a rent at or under zero).
      if (!(stay.bid > 0)) continue;
      const stayRes = stay.res ?? rPostEff;
      const renewEff = rPostEff * stay.bid;
      void market;
      // the term the firm chooses (chosenTermM), as the street's renewals do
      // (streetRolls.ts, termOf); this was a draw of three to seven years
      const renewTermM = Math.round(chosenTermM(s.econ, t.credit, t.sector));
      const refresh = renewalRefreshShare((q - (t.fitM ?? t.startM)) / 12);
      const renewTerms = letterTerms(rPost.face, renewEff,
        fitOutPsf(s, rec, h, tUse, renewTermM) * refresh, renewTermM, tUse, refresh);
      // Renewals are cheap to do: no downtime, a fraction of the TI, no free
      // rent worth the name. That gap is why renewal economics beat a new
      // lease at a higher face rent almost every time.
      s.lois.push({
        id: s.nextLoiId++,
        arrivedM: s.month,
        bbl: h.bbl,
        kind: "renewal",
        // A renewal is for the space the tenant is ALREADY in. This carried no
        // use at all, so signing one fell through to the building's dominant
        // use — and in a residential-leaning mixed building that is the flats,
        // which put a named commercial tenant in the housing.
        use: t.use ?? leasableUses(rec)[0] ?? "office",
        name: t.name, sector: t.sector, credit: t.credit,
        // A TENANT WHO HAS SHRUNK RENEWS FOR WHAT THEY NEED. Every renewal in
        // this engine was for exactly the space that was signed, however many
        // people had left in the meantime, so a recession could only ever take
        // whole tenants and never a floor off one. It gives back a suite at a
        // time, and the giveback lands in make-ready like any other vacancy.
        sf: (() => {
          const use = t.use ?? "office";
          const need = t.sf * (t.staff ?? 1);
          // ...AND A TENANT WHO HAS GROWN TAKES THE DEAD REMNANT WITH THEM.
          // The renewal is the other moment a must-take gets written (see the
          // expansion loop above for the whole argument): space under the
          // demise floor can never be let to anybody else, and a firm that
          // needs more room is the only party who can absorb it. Same feet the
          // panel names as unlettable, so the label and the mechanism cannot
          // disagree.
          if (need > t.sf) {
            const dead = unlettableRemainderSf(rec, h, use);
            const ready = useVacantSf(rec, h, use, q);
            const take = Math.floor(Math.min(dead, ready, need - t.sf));
            if (take > 0) return t.sf + take;
            return t.sf;
          }
          if (need >= t.sf * 0.78) return t.sf;
          return Math.max(minLettableSf(rec, use), fitWantSf(rec, need, t.sf, use) || t.sf);
        })(),
        rentPsf: renewTerms.rentPsf,
        termM: renewTermM,
        // A sitting tenant asks for less than a new one — no fit-out, no
        // moving costs to cover — but the same market decides how far they get.
        // It is a REFRESH allowance (see renewalRefreshShare): a share of the
        // new-deal band for the same use, per year of the new term, sized by
        // how old the space they sit in is. Fit-out money is construction, so
        // it moves with the cost index and on the flatter fit-out curve rather
        // than the free-rent one — the same two facts every other allowance in
        // this file obeys.
        // A REFRESH, NOT A BUILD-OUT: the share of a new fit-out the age of
        // the one they sit in calls for (renewalRefreshShare), and free months
        // what is left of the package — the one net-effective rule
        // (letterTerms). Both were formulas on the concession dial, the
        // allowance a die inside the band.
        tiPsf: renewTerms.tiPsf,
        freeM: renewTerms.freeM,
        // Renewals reopen the escalator a notch: incumbents ask to flatten, a
        // soft labour market helps them. The die on it (-0.5 to +0.25) is gone.
        bumpPct: Math.round(clampL(
          bumpOf(t) - Math.min(0.35, 8 * Math.max(0, labourSlack(s.econ))),
          0, 5,
        ) * 4) / 4,
        net: t.net,
        recovery: recoveryOf(t),
        expiresM: t.endM,
        tenantIdx: i,
      });
      stampReservation(s.lois[s.lois.length - 1], renewEff, stayRes, { patienceM: stay.patienceM, altBbl: stay.alt });
    }

    // inbound demand for vacant, market-ready space
    const vac = vacantSf(rec, h) - notReadySf(h, q);
    // THE CLOCK ON EMPTY SPACE. Anything material and unlet ages; a signature
    // of any kind resets it, because a building that just did a deal is a
    // building whose ask the market has just validated. Apartments are exempt
    // and always have been — flats let themselves, and measured over 25 years
    // of a wholly passive owner a 21,397 sf building sat at a stable 62% while
    // the commercial ones went to zero. It is the commercial ask that never
    // moved. Held on the holding rather than derived, because "how long has
    // this been sitting" is a fact about the space and not about the roll:
    // a tenant leaving does not tell you when the FLOOR came free.
    if (vac >= minLettableSf(rec, dominantUse(rec)) && !h.leasingHold && !renovating) {
      h.darkMs = (h.darkMs ?? 0) + 1;
      if (planIsLive(s)) digestOf(s).vacMonths += 1;
    } else if (h.darkMs) {
      h.darkMs = 0;
    }
    // TOURS, NOT LETTERS. Two parties chasing the same suite is ONE decision,
    // not two, so the cap counts conversations rather than envelopes — which
    // keeps the number of live decisions per building exactly where it was.
    const openTours = new Set(
      s.lois.filter((l) => l.bbl === h.bbl && l.kind === "new").map((l) => l.tourId ?? -l.id),
    ).size;
    // a big empty floorplate draws more than one prospect at a time
    const loiCap = vac > rec.bldgArea * 0.5 ? 3 : 2;
    // Same floor on the way in: a building does not go to market with 700 ft
    // of leftover, so nobody turns up asking for it.
    if (!renovating && !h.leasingHold && vac >= minLettableSf(rec, dominantUse(rec)) && openTours < loiCap) {
      // WHERE A LETTER COMES FROM — see absorption.ts. Not a coin flip per
      // building any more: the city has a finite quantity of requirement in the
      // market this month, every vacant foot in town is competing for it, and
      // this building takes its share. Everything that used to be a hand-tuned
      // adjustment on a probability — the phase, the condition, your rent
      // stance, the lobby, the broker, the sector, the jobs number, everyone
      // else's deliveries — is now either a named multiplier the player can
      // read on the panel or a term in the space market itself.
      // WHICH PART of the building is empty decides who walks through the
      // door. A tower with one empty shop at grade and full floors above is
      // being toured by shopkeepers, not law firms — and the shop competes in
      // the retail market, on retail momentum, against retail supply.
      // WHO TOURS IS WHO CHOSE IT (2026-11-11). The parties at the door are
      // the firms whose broker's shortlist put this building first this month
      // (streetRolls.ts shop: the player's space is on the same tour book as
      // the street's, weighted by the same rule). It used to be a separate
      // law — the building's capture of an aggregate requirement accruing on
      // the holding (absorption.ts leasingOdds) — with a seeker pulled to
      // fit. Nobody chose it, nobody tours.
      const picks = (s.econ.playerTours ?? []).filter((x) => x.bbl === h.bbl);
      if (picks.length) s.econ.playerTours = s.econ.playerTours!.filter((x) => x.bbl !== h.bbl);
      for (const pk of picks) {
        if (pk.done) continue;
        pk.done = true;
        const openNow = new Set(s.lois.filter((l) => l.bbl === h.bbl && l.kind === "new").map((l) => l.tourId ?? -l.id)).size;
        if (openNow >= loiCap) { releaseSeeker(s, pk.fid); continue; }
        const use = pk.use;
        const legVac = useVacantSf(rec, h, use, q);
        if (!(legVac > 400)) { releaseSeeker(s, pk.fid); continue; }
        const spec = h.specSuites;
        const specLive = spec !== undefined && spec.use === use && s.month >= spec.readyM;
        const shell = specLive ? 0 : shellShare(rec, h, use, q);
        // Warehouses lease whole: one operator takes the building, or most of
        // it. Offices and shops carve into suites.
        // Prospects ask for spaces, not square feet. Warehouses tend to want
        // the whole shed; offices and shops take one suite or a few.
        // HOW BIG THE REQUIREMENT IS, drawn from the city's own distribution
        // of requirements rather than from the size of your building. A firm
        // looking for eight thousand feet is looking for eight thousand feet
        // whoever owns the floor. Office rarely draws a consolidator above
        // 120k (see OFFICE_WHALE_* in absorption.ts) — still capped here by
        // what this address has left to demise.
        // NO ADDRESS CEILING (2026-11-11). The requirement that tours here is
        // the firm's own need, up to what the leg has free: the firm chose
        // this building over the street, which is the evidence that it has a
        // tenant. The old cap — what was left of an address's "tenant pool"
        // (absorption.ts supportableOcc), with a coin when the pool was short
        // of one suite — was the aggregate law's, not a firm's.
        const poolSf = legVac;
        const floorSf = minLettableSf(rec, use);
        // WHO TURNS UP IS A FIRM THAT IS LOOKING (FORMULA_LEDGER #20). The
        // party at the door is a firm from the town's looking pool — a new
        // firm, an arrival, a firm in town that has outgrown its floor or
        // wants out of it (streetRolls.ts) — whose own need fits what this
        // leg has to let; the size it asks for is that need. It used to be a
        // size drawn from the class's distribution, and when nobody in the
        // pool fitted, a firm made up on the spot. Nobody looking, nobody
        // tours.
        const first = seekerFirm(s, pk.fid, pk.want);
        if (!first) continue;
        const want = Math.min(legVac, poolSf, Math.max(floorSf, Math.round(first.want)));
        const fit = matchBlock(rec, h, use, want);
        if (!fit) { releaseSeeker(s, first.firm.fid); continue; }
        const sf = fit.sf;
        // THE LANDLORD'S OWN FLOOR. Below it, the tour ends at the door —
        // after every draw above, so the rest of the city's stream is the
        // same whatever you choose. A tenant taking the whole remainder is
        // let in even when the remainder is smaller than the floor.
        if (h.minLeaseSf && sf < Math.min(h.minLeaseSf, legVac - 1)) { releaseSeeker(s, first.firm.fid); continue; }
        const lastBlock = fit.block.sf >= legVac - 1;
        if (!lastBlock && sf > poolSf + minLettableSf(rec, use) * 0.15) { releaseSeeker(s, first.firm.fid); continue; }
        const demiseCost = fit.demiseSf > 0
          ? Math.round(DEMISE_PSF * fit.demiseSf * s.econ.costIdx)
          : 0;
        // A TOUR, NOT A LETTER.
        //
        // Measured over 945 arriving letters across four fifty-year runs:
        // 94.4% of them, if signed, IMPROVED the building's cap-rate grade,
        // 99.8% were fundable from cash, and the expected wait for a
        // replacement prospect was 25.3 months. Against a two-year void even a
        // bad lease wins, so Accept was not a decision — it was the only move
        // on the board, and it was 52% of everything the player did.
        //
        // The answer is not to make signing worse. Filling space SHOULD be
        // good. It is to stop offering the space to one person at a time. A
        // vacant suite is being shown to two or three parties, they are not the
        // same shape, and you can have exactly one of them — which turns a
        // button into a choice without adding a single click.
        //
        // How deep the tour goes is the market's answer, not a constant. In a
        // squeeze you get to be picky; in a glut one party turns up and you had
        // better sign them.
        // The depth is the town's seekers per vacant foot, theta
        // (`seekersPerVacantSf`): parties whose need is this suite's size
        // turn up as a Poisson count with mean theta, so a second party comes
        // with P(>= 1 more) = 1 - e^-theta and a third with P(>= 2 more) =
        // 1 - e^-theta (1 + theta). It read a "natural" vacancy over actual
        // (`vacancyPull`, retired 2026-11-07: there is no vacancy norm).
        // Still two draws, so the leasing stream keeps its count.
        // THE PARTY IS EVERY FIRM THAT CHOSE THIS SPACE THIS MONTH (2026-11-11):
        // the other firms whose broker put this building first for the same
        // use. In a squeeze several do and you get to pick; in a glut one
        // does. It was the town's seekers per vacant foot (theta) turned into
        // a party size — an aggregate standing in for the firms themselves.
        const bCond = h.condIdx ?? initialCondIdx(rec, s.month);
        const bScore = overallScore(rec, s.econ, use, bCond);
        const party: Tenant[] = [first.firm];
        // ...each with its own tour: why its broker put this suite first
        const partyTour = [pk];
        for (const o of picks) {
          if (party.length >= 3 || o === pk || o.use !== use || o.done) continue;
          const more = seekerFirm(s, o.fid, o.want);
          if (more) { party.push(more.firm); partyTour.push(o); o.done = true; }
        }
        const nTour = party.length;
        h.tourLog = [...(h.tourLog ?? []).filter((x) => x > s.month - 24), ...party.map(() => s.month)];
        const tourId = s.nextTourId ?? 1;
        s.nextTourId = tourId + 1;
        for (let k = 0; k < nTour; k++) {
        // EACH PARTY IS ITS OWN FIRM (FORMULA_LEDGER #20): its trade, the
        // quality it shops for, and its covenant — its size (tenantMarket.ts
        // creditOfSize), carried from when it formed. The parties used to be
        // three shapes struck off one draw: a covenant tenant one grade up on
        // 1.35x the term, a growth story unrated on 0.6x. Whatever trade-off
        // the tour offers now is between the firms that are actually looking.
        const seeker = party[k];
        const sector = seeker.sector;
        const tQ = seeker.quality ?? bScore;
        const tt = tenantQualityTerms(tQ, bScore);
        const credit = seeker.credit;
        const termBias = tt.term;
        // term first: the free-rent ask is a function of how long they sign for
        // the firm's chosen term (chosenTermM, the street's rule), not a
        // draw across its covenant's band
        const termM = Math.round(
          chosenTermM(s.econ, credit, sector)
          * (sf > typicalSuiteSf(rec, use) * 2.5 ? 1.15 : 1)
          * Math.max(0.8, 1 - 5 * Math.max(0, labourSlack(s.econ))) * termBias,
        );
        // WHAT THIS TENANT IS OFFERING against a fair ask for this space. Drawn
        // once because BOTH the rent and the allowance read it — a prospect
        // that lowballs the rent and asks for a full fit-out anyway is not a
        // negotiation, it is two independent dice. See tiPsf below.
        // ...FROM ITS OWN OPTIONS (ONE ECONOMY step 4, streetRolls.ts
        // offerForPlayer): the firm weighs this space, at what you post, against
        // its broker's shortlist down the street and offers what leaves it as
        // well off — your posted rent when yours is the better deal, less when
        // the street has better. This was a coin flip: three letters in ten at
        // 68-86% of the ask and the rest at 90-110%, whoever the tenant was.
        const postFace = currentAskPsfYr(rec, s.econ, h, use) * (specLive ? 1.05 : 1);
        const firmNow: Tenant = seeker;
        const postEff = postFace * (1 - currentPackage(s.econ, h, use));
        // IT OPENS WHERE THE STREET WOULD HAVE SIGNED IT (2026-11-29). The
        // tour carries why the firm came: the option its broker ranked first
        // (this suite) and its runner-up. The letter opens at the street's
        // deal between them (tenantMarket.ts dealEff: the bargain, never
        // under what this book will take nor over the firm's most) and the
        // firm holds the most it pays here (`firmWalkAway`) as its reservation.
        // It re-shopped the street with a fresh taste for this suite: one
        // average draw against the street's best of SHORTLIST, so the firm
        // forgot why it chose the building, and five letters in twelve opened
        // at 0.45-0.53 of the post (seed 12007, a half-emptied roll) where a
        // street firm never signs under its landlord's reservation. A post
        // that has moved since the tour moves the terms, not what the suite is
        // worth to the firm (`tourOpen`). A tour from an old save carries no
        // option and reads the street afresh (offerForPlayer).
        const tour = partyTour[k];
        const hb = holdBack(s, firmNow, use as "office" | "retail" | "industrial", false);
        const { bid, res, tasteU } = tour?.opt
          ? tourOpen(tour.opt, tour.alt, postEff, hb.share)
          : { ...offerForPlayer(s, parcels, firmNow, use, sf, rec, bScore,
            useRentPsfYr(rec, s.econ, h.condition, use, h.condIdx), postEff, termM), tasteU: undefined };
        // a firm whose most here is nothing writes no letter: it walks
        if (!(bid > 0)) { releaseSeeker(s, seeker.fid); continue; }
        // ONE NET-EFFECTIVE RULE (letterTerms): the tenant pays `offerEff`,
        // effective; the post is the face; the fit-out this suite needs and
        // the free months are the gap, as on the street.
        const offerEff = postEff * bid;
        const terms = letterTerms(postFace, offerEff, fitOutPsf(s, rec, h, use, termM, shell, tt.ti) * (specLive ? 0.12 : 1), termM, use);
        s.lois.push({
          id: s.nextLoiId++,
          arrivedM: s.month,
          tourId,
          bbl: h.bbl,
          use,
          kind: "new",
          quality: Math.round(tQ),
          name: seeker.name,
          ...(seeker.fid !== undefined ? { fid: seeker.fid } : {}),
          ...(tasteU !== undefined ? { tasteU } : {}),
          sector,
          credit,
          sf,
          blockId: fit.block.id,
          demiseSf: fit.demiseSf,
          demiseCost,
          // A wide spread on purpose. If every prospect offers within a few
          // per cent of asking, the accept/counter/pass modal is a formality.
          // Some of these should be worth refusing, and refusing should hurt.
          // Turnkey space is worth a premium and asks for no allowance —
          // the fit-out is already standing there, paid for, in the suite the
          // tenant just walked through.
          // ...and space that has been sitting signs under the market, because
          // the agent cut the ask to move it. See staleDiscount: the same
          // markdown that brought this prospect through the door, seen from the
          // other side, and the reason the arrival factor is not a gift.
          // ...at the market's slack the month the tenant sits down
          // (market.ts dealSlack): in a soft market the offers come in under
          // the index before the index has moved.
          rentPsf: terms.rentPsf,
          // Term length is not random. A credit tenant taking a whole floor
          // signs long paper and expects to be paid for it; a small unrated
          // firm wants three years and an out. WALT is the thing a buyer
          // actually underwrites, and it has to be earned tenant by tenant.
          // Real terms: an investment-grade covenant signs seven to twelve
          // years, a solid mid-market firm five to nine, a small unrated one
          // three to five with a break. The old band ran to fifteen years as a
          // matter of course, which handed the player bond-like income on
          // ordinary space and made WALT a number nobody had to work for.
          termM,
          // Concessions are the first thing to move when a market turns, and
          // they move long before face rents do. A landlord holding headline
          // rent while giving away a year of free rent is the oldest tell in
          // the business.
          // Per year of term, softened against the market, and with a narrower
          // credit spread now that term carries the work the credit multiplier
          // was doing badly.
          // YOU DO NOT GET THE DISCOUNT AND THE FIT-OUT. `bid` is what this
          // tenant is offering against a fair ask for THIS space — the ask
          // already carries the stale markdown and the landlord's own bias, so
          // this is the tenant's own discount and nothing else. A tenant taking
          // space under the market is buying it cheap; the landlord is not also
          // building it out for them. That is the net-effective trade every
          // real negotiation is actually about, and the allowance was being
          // handed over regardless of what was being paid for the space.
          // Full allowance at the ask, nothing at 15% under it, straight line
          // between — so a lowball costs the tenant the fit-out, which is
          // usually the more expensive half of what they were asking for.
          //
          // AS-IS IS A SECOND-GENERATION TRADE. "We'll take it as it stands
          // at eighteen" is the commonest lowball in the business, and it
          // only exists because somebody's fit-out is already standing there.
          // A shell cannot be occupied as-is at any rent, so on first-
          // generation feet the lowball gives up only the premium over an
          // ordinary allowance, never the allowance itself. And the whole
          // thing is construction, so it moves with the cost index the way
          // demising, make-ready and spec suites already do; it did not, and
          // across a long game the allowance shrank against rents for no
          // reason but inflation.
          // ...and the allowance is the fit-out this suite needs (fitOutPsf:
          // shell or second generation, the fit-out this tenant shops for,
          // today's construction cost; a spec suite is already built), the
          // free months what is left of the package (letterTerms). Both were
          // dice inside a band, scaled by an asserted 0.85/0.15 line on the
          // bid, while the street solved the same free months from net
          // effective: one quantity, two answers.
          tiPsf: terms.tiPsf,
          freeM: terms.freeM,
          bumpPct: rollBumpPct(s, credit),
          ...((r) => ({ net: r === "nnn", recovery: r }))(rollRecovery(s, use)),   // net is the clause (see streetLease)
          expiresM: q + 3,
        });
        stampReservation(s.lois[s.lois.length - 1], offerEff, res, { patienceM: hb.patience, altBbl: tour?.alt?.bbl });
        }
        const cover = s.agent
          ? { who: "Your agent" as const }
          : deskCoverage(s, h.bbl);
        // On auto-lease the team's own line (signed / passed / walked) is
        // the news; "check the Deals desk" there sent the owner to a desk
        // the letter never reaches.
        if (h.autoLease && !h.groundLeased) continue;
        s.news.unshift({
          q, kind: "info",
          text: nTour > 1
            ? (cover
              ? `${nTour} LOIs for the same ${(sf / 1000).toFixed(1)}k sf at ${rec.address}; ${cover.who.toLowerCase()} will pick one.`
              : `${nTour} LOIs for the same ${(sf / 1000).toFixed(1)}k sf at ${rec.address}; only one can sign.`)
            : (cover
              ? `LOI received · ${rec.address} · handled by ${cover.who.toLowerCase()}.`
              : `LOI received · ${rec.address}. See Deals.`),
        });
      }
    }
  }

  // Firm agent takes the whole book at 6%. Renewal management is the
  // narrow middle option for renewals. A listing exclusive works the phones
  // and does not sign. "Take leasing back" means the principal owns every
  // letter that is not on the renewal desk.
  if (ensureLeasingPlan(s)) runPlanDesk(s, parcels);
  autoLeaseDesk(s, parcels);
}

/**
 * AUTO-LEASE — ONE RULE (rewritten 2026-12-08; owner: "the auto leasing
 * system probably needs a total revamp, keep it simple").
 *
 * The desk it replaces had five dials that disagreed with each other: a rent
 * posture with its own floors and targets, a firm-wide concession limit, a
 * per-building fit-out cap, a switch that held every letter to the MARKET
 * rent whatever the owner asked, and a score against "a market deal". In the
 * 2026-12-07 playtest an owner cut the ask 15% on an empty shop in default and
 * the desk still judged its only tenant against market, and passed.
 *
 * Now there is one question, asked of every letter in net-effective dollars
 * (face after free rent, fit-out amortised over the term, the bump premium —
 * `loiMandateScore`, the same arithmetic the tenant's own offer is built on):
 *
 *   IS THIS LEASE WORTH MORE THAN WAITING FOR THE NEXT ONE?
 *
 *   take it   the letter's net effective, for its term.
 *   wait      the OWNER'S ASK — the rent the building is posted at, with the
 *             street's package for the space (`marketDealShare` x the ask) —
 *             arriving `T` months from now, discounted at the owner's cost of
 *             money, less what the empty space costs to carry meanwhile.
 *
 * so the lowest net effective it signs is
 *
 *   accept = askNE x (1 + i)^-T  -  carry x A(T) / A(term)
 *
 * with A(n) the n-month annuity factor at i. No schedule and no tuned
 * constant: as the space sits empty with no letters, T grows and the rent it
 * takes falls on its own; an owner in distress discounts harder. A letter at
 * the owner's own ask always clears (T >= 0, carry >= 0). Every input:
 *
 *   T      months to the next letter for this space: the market's clock for
 *          space of this quality (proforma.ts leaseUpMonthsOf on the
 *          building's own score-adjusted vacancy — the clock the appraisal
 *          reads) as the prior, updated by the building's own record of months
 *          dark and letters seen (`autoWaitMonths`).
 *   i      the line's coupon (credit.ts locRate): the money an owner draws to
 *          carry an empty floor. In distress — cash below zero, the line over
 *          its limit, or this deed in a workout — two points more, the
 *          default-interest meter the loans run (debt.ts: rate + 2 points).
 *   carry  the building's bills on the empty feet a tenant would otherwise
 *          pay (tenantExpensePsfYr on the use's lease basis — the whole load
 *          on triple net, the growth over the stop on base-year, none on
 *          gross). Debt service is NOT in it: it is owed whether or not this
 *          suite lets, so leasing it does not save a dollar of it.
 *
 * What it does with a letter:
 *   at or over `accept`  → sign it as written.
 *   under, first time    → counter ONCE at the owner's ask, the tenant's own
 *                          package kept (the rent that brings net effective to
 *                          askNE). The tenant answers as they answer the
 *                          Counter button (`tenantCounterOutcome`).
 *   their answer         → took: sign. Walked: gone. Countered back: sign if
 *                          it clears `accept`, else pass — and the pass says
 *                          what rent it would have taken today.
 *
 * Kept from before, because they are not pricing: a lease of a quarter of the
 * building and 10,000 sf or more goes to the owner; competing letters on one
 * tour go to the one that nets most; a letter the firm cannot fund (cash and
 * line) is passed. Relief asks are granted when the rent they leave is at or
 * over today's accept rent, and give-backs always.
 */
const AUTO_WHO = "Auto-lease";
/** The default-interest meter (debt.ts tickLoan, serviceMezz: rate + 2 points) — what money costs an owner in distress. */
const DISTRESS_ADD_PCT = 2;

/** A standard letter for the space, for reading the rule without one in hand. */
function autoProbeLoi(s: GameState, rec: ParcelRecord, h: Holding, use: BuiltClass): LOI {
  const ask = currentAskPsfYr(rec, s.econ, h, use);
  return {
    id: -1, bbl: h.bbl, name: "", kind: "new", use, sf: Math.max(1, minLettableSf(rec, use)),
    rentPsf: ask, termM: use === "multifamily" ? 12 : 60, tiPsf: 0, freeM: 0, m: s.month,
  } as unknown as LOI;
}

/**
 * Months this space can expect to wait for its next letter. The market's
 * clock for space of this quality is the prior — one letter per `market`
 * months — and the building's own record is added to it: the months it has
 * sat dark and the letters that came in them (the desk's log keeps a year, so
 * a longer spell's count is read at the year's rate). The estimate is the
 * gamma-Poisson posterior mean of the wait, (market + dark) / (1 + seen) [S:
 * the conjugate Poisson-rate update, e.g. Gelman et al., Bayesian Data
 * Analysis 3rd ed., s. 2.6]: fresh, it is the market's clock; dark with no
 * letters, it grows month by month; busy, it shrinks.
 */
export function autoWaitMonths(s: GameState, rec: ParcelRecord, h: Holding, use: BuiltClass): number {
  const market = leaseUpMonthsOf(s.econ, use, 0, 0, scoreVacOf(s.econ, use, overallScore(rec, s.econ, use, h.condIdx)), false);
  const dark = Math.max(0, h.darkMs ?? 0);
  if (!(dark > 0)) return market;
  const window = Math.min(12, dark);
  const inWindow = (s.autoLeaseLog ?? []).filter((x) => x.bbl === h.bbl && s.month - x.m < window).length;
  const seen = inWindow * (dark / window);
  return (market + dark) / (1 + seen);
}

/** The owner's cost of money for carrying an empty floor, % a year. */
function autoRatePct(s: GameState, h: Holding): number {
  const distressed = s.cash < 0 || (s.locOverMs ?? 0) > 0 || !!s.workouts?.[h.bbl];
  return locRate(s) + (distressed ? DISTRESS_ADD_PCT : 0);
}

export interface AutoAccept {
  /** the owner's ask, face $/sf/yr, and its net effective with the street's package */
  askPsf: number; askNE: number;
  /** the lowest net effective the desk signs today, and the face rent that is at the street's package */
  acceptNE: number; acceptPsf: number;
  waitM: number; ratePct: number; carryPsf: number;
}

/** THE RULE, for a letter (or a standard letter for the space): what the desk takes today and why. */
export function autoAccept(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI): AutoAccept {
  const use = (loi.use ?? leasableUses(rec)[0] ?? "office") as BuiltClass;
  const market = loiMarket(s, rec, h, loi);
  const askPsf = currentAskPsfYr(rec, s.econ, h, use);
  const askNE = marketDealShare(s, rec, h, loi) * market;
  const waitM = autoWaitMonths(s, rec, h, use);
  const ratePct = autoRatePct(s, h);
  const im = Math.max(1e-6, ratePct / 100 / 12);
  const annuity = (n: number) => (1 - Math.pow(1 + im, -n)) / im;
  const load = expenseLoadPsf(rec, s.econ, h.condition ?? "standard", use, s.econ.assessRoll?.[rec.bbl]);
  const carryPsf = tenantExpensePsfYr(rollRecovery(s, use), load, loi.termM, s.econ);
  const acceptNE = askNE * Math.pow(1 + im, -waitM) - carryPsf * annuity(waitM) / annuity(Math.max(1, loi.termM));
  return { askPsf, askNE, acceptNE, acceptPsf: askNE > 0 ? Math.max(0, askPsf * acceptNE / askNE) : 0, waitM, ratePct, carryPsf };
}

/** What auto-lease takes on this building's first leasable use today, for the panels. */
export function autoAcceptToday(s: GameState, rec: ParcelRecord, h: Holding, use?: BuiltClass): AutoAccept | null {
  const u = (use ?? leasableUses(rec)[0]) as BuiltClass | undefined;
  if (!u) return null;
  return autoAccept(s, rec, h, autoProbeLoi(s, rec, h, u));
}

/**
 * THE TWO CONCESSION CAPS (owner, 2026-12-08), both in MONTHS OF RENT PER
 * YEAR OF TERM — the unit brokers quote free rent in ("a month a year"), and
 * one that scales a fit-out allowance with the rent and the term together, so
 * a three-year shop gets less than a ten-year office without a table per use.
 *
 *   free rent  at most `free` months per year of term     (0-2, 0.1 steps)
 *   fit-out    at most `ti` months of the letter's face rent per year of term
 *              ($50/sf rent, ten years, 0.5 -> $50/12 x 0.5 x 10 = $20.83/sf)
 *
 * Why caps on top of net effective, which already prices both: fit-out is
 * cash out of the door on day one, sunk if the tenant fails, and free rent is
 * income never collected — owners cap both in their leasing guidelines
 * whatever the net effective says. Off (undefined) means net effective alone
 * decides. Firm-wide, with a per-building override.
 */
export interface AutoCaps { free?: number; ti?: number }
export const AUTO_CAP_MAX = 2;
const capOk = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;
/** The caps that bind on this building: its own where set, else the firm's. */
export function autoCapsOf(s: GameState, h: Holding): AutoCaps {
  const free = capOk(h.autoCaps?.free) ? h.autoCaps!.free : capOk(s.autoCaps?.free) ? s.autoCaps!.free : undefined;
  const ti = capOk(h.autoCaps?.ti) ? h.autoCaps!.ti : capOk(s.autoCaps?.ti) ? s.autoCaps!.ti : undefined;
  return { free, ti };
}
/** The most free rent (months) and fit-out ($/sf) the caps allow on this letter, at its face rent. */
export function autoCapLimits(caps: AutoCaps, loi: LOI): { freeM: number; tiPsf: number } {
  const years = Math.max(1, loi.termM) / 12;
  return {
    freeM: caps.free === undefined ? Infinity : Math.floor(caps.free * years + 1e-9),
    tiPsf: caps.ti === undefined ? Infinity : Math.floor((loi.rentPsf / 12) * caps.ti * years * 100) / 100,
  };
}
/** Why the letter is over a cap, in words; null when it is inside both. */
function autoOverCap(caps: AutoCaps, loi: LOI): string | null {
  const lim = autoCapLimits(caps, loi);
  if ((loi.freeM ?? 0) > lim.freeM) return `they want ${loi.freeM} months free; your cap is ${caps.free!.toFixed(1)} a year of term (${lim.freeM} on ${Math.round(loi.termM / 12)} years)`;
  if ((loi.tiPsf ?? 0) > lim.tiPsf + 0.005) return `they want $${Math.round(loi.tiPsf)}/sf of fit-out; your cap is ${caps.ti!.toFixed(1)} months of rent a year of term ($${lim.tiPsf.toFixed(2)}/sf here)`;
  return null;
}
const round1 = (v: number) => Math.round(Math.min(AUTO_CAP_MAX, Math.max(0, v)) * 10) / 10;
/** Set the firm's caps (undefined lifts one); waiting letters are answered at once. */
export function setAutoCaps(s: GameState, parcels: ParcelTable, caps: AutoCaps): GameState {
  const next: GameState = cloneState(s);
  const c: AutoCaps = {};
  if (capOk(caps.free)) c.free = round1(caps.free);
  if (capOk(caps.ti)) c.ti = round1(caps.ti);
  next.autoCaps = c;
  autoLeaseDesk(next, parcels);
  return next;
}
/** Set one building's caps (undefined falls back to the firm's); waiting letters are answered at once. */
export function setBuildingAutoCaps(s: GameState, parcels: ParcelTable, bbl: string, caps: AutoCaps): GameState {
  if (!s.holdings[bbl]) return s;
  const next: GameState = cloneState(s);
  const c: AutoCaps = {};
  if (capOk(caps.free)) c.free = round1(caps.free);
  if (capOk(caps.ti)) c.ti = round1(caps.ti);
  if (c.free === undefined && c.ti === undefined) delete next.holdings[bbl].autoCaps;
  else next.holdings[bbl].autoCaps = c;
  if (next.holdings[bbl].autoLease) autoLeaseDesk(next, parcels);
  return next;
}

/**
 * WHAT A LETTER IS WRITTEN AGAINST: the face the landlord posts for the
 * space and the package off it (free rent and fit-out, a share of face over
 * the term). A new or expansion letter is written against the building's own
 * ask and book (`currentAskPsfYr`, `currentPackage`); a renewal against the
 * tenant's own market less the comps' package, the street's renewal offer.
 */
export function letterPost(s: GameState, rec: ParcelRecord, h: Holding, use: BuiltClass, kind: LOI["kind"]): { face: number; pkg: number } {
  if (kind === "renewal") return { face: managedRentPsfYr(rec, s.econ, h, use), pkg: compsPackage(s.econ, use as "office") };
  return { face: currentAskPsfYr(rec, s.econ, h, use), pkg: currentPackage(s.econ, h, use) };
}

/**
 * THE STREET'S PACKAGE FOR THIS LETTER: the allowance ($/sf) and free months
 * a market deal for this space carries — a tenant paying the post, effective
 * (`letterPost`), through the one net-effective rule the letters are written
 * by (`letterTerms`):
 *
 *   allowance  the fit-out the space needs (`fitOutPsf`: the middle of the
 *              market's band, per year of term, first-generation on the part
 *              that is still shell; for a renewal the refresh share for the
 *              age of the fit-out they sit in). The top is the band's top.
 *   free rent  what is left of the package after the allowance; the top is
 *              what is left after the band's bottom.
 *
 * Nothing new is asserted. It is the market's own package, read back.
 */
export function streetPackage(
  s: GameState, rec: ParcelRecord, h: Holding, loi: LOI,
): { tiMid: number; tiTop: number; freeMid: number; freeTop: number; faceMid: number } {
  const use = (loi.use ?? leasableUses(rec)[0] ?? "office") as BuiltClass;
  const [lo, hi] = tiBandPsfYr(s, rec, h, use);
  const years = Math.max(1, loi.termM / 12);
  let gen = 1;
  if (loi.kind === "renewal") {
    const t = h.tenants.find((x) => x.name === loi.name && (x.use ?? use) === use);
    gen = t ? renewalRefreshShare((s.month - (t.fitM ?? t.startM)) / 12) : 0.5;
  } else {
    gen = 1 + (FIRST_GEN_TI_MULT - 1) * shellShare(rec, h, use, s.month);
  }
  const { face, pkg } = letterPost(s, rec, h, use, loi.kind);
  const eff = face * (1 - pkg);
  const tiMid = ((lo + hi) / 2) * years * gen, tiTop = hi * years * gen, tiLow = lo * years * gen;
  const freeShare = loi.kind === "renewal" ? gen : 1;
  const mid = letterTerms(face, eff, tiMid, loi.termM, use, freeShare);
  return {
    tiMid, tiTop,
    freeMid: mid.freeM,
    freeTop: letterTerms(face, eff, tiLow, loi.termM, use, freeShare).freeM,
    // the middle deal's face as a share of the post: under 1 where its
    // package is past the most free rent a lease carries (`leaseShape`)
    faceMid: face > 0 ? mid.rentPsf / face : 1,
  };
}

/**
 * WHAT AN ORDINARY MARKET DEAL FOR THIS SPACE NETS, as a share of the ask.
 * The street's package at its middle (`streetPackage`) on this letter's term,
 * at the ask. Nothing new is asserted — it is the street's own deal.
 */
export function marketDealShare(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI): number {
  const pkg = streetPackage(s, rec, h, loi);
  const years = Math.max(1, loi.termM / 12);
  const ref = loiMandateScore({ ...loi, rentPsf: pkg.faceMid, tiPsf: 0, freeM: pkg.freeMid, bumpPct: DEFAULT_BUMP_PCT }, 1)
    - (LANDLORD_TI_COST * pkg.tiMid) / years / Math.max(1, loiMarket(s, rec, h, loi));
  // a guard, not a lever: a market so soft the standard deal nets under a
  // quarter of face is not a reference, it is a market with no price
  return Math.max(0.25, ref);
}
/**
 * The rent that brings this letter's net effective to `target` at the given
 * package. Net effective is linear in face rent (free rent and the bump
 * premium both scale with it), so two readings solve it exactly. Never lower
 * than what they offered; NaN when no rent reaches it.
 */
function autoCounterRent(loi: LOI, market: number, tiPsf: number, freeM: number, target: number): number {
  const at = (r: number) => loiMandateScore({ ...loi, rentPsf: r, tiPsf, freeM }, market);
  const r0 = loi.rentPsf;
  const s0 = at(r0);
  if (s0 >= target) return r0;
  const slope = at(r0 + 1) - s0;
  if (!(slope > 1e-9)) return NaN;
  return Math.ceil((r0 + (target - s0) / slope) * 100) / 100;
}
/** One row on the team's scorecard; the log keeps a year. */
function logAuto(s: GameState, e: AutoLeaseEntry) {
  const keep = (s.autoLeaseLog ?? []).filter((x) => s.month - x.m < 12);
  keep.push(e);
  s.autoLeaseLog = keep.slice(-600);
}
function autoSign(s: GameState, parcels: ParcelTable, rec: ParcelRecord, h: Holding, loi: LOI, rule: AutoAccept): boolean {
  const fee = principalFee(h, loi);
  const cost = loiSigningCash(loi, fee);
  if (vehicleSigns(s, h)) {
    if (vehiclePurse(s) < cost) return false;
  } else {
    // the lease-up reserve pays first (signLoi); only the rest is the firm's
    const own = Math.max(0, cost - leaseUpRoom(h));
    if (Math.max(0, s.cash) + locAvailable(s, parcels) < own) return false;
    const short = Math.ceil(own - s.cash);
    if (short > 0) drawLineInPlace(s, parcels, short);
  }
  // scored before signing: the signing uses up the shell the yardstick reads
  const market = loiMarket(s, rec, h, loi);
  const ne = loiMandateScore(loi, market);
  const deal = rule.askNE > 0 ? (ne * market) / rule.askNE : 1;
  const before = h.tenants.length;
  delete (s as GameState & { _signFailed?: string })._signFailed;
  signLoi(s, rec, h, loi, fee);
  const failed = (s as GameState & { _signFailed?: string })._signFailed
    || (loi.kind === "new" && h.tenants.length <= before);
  delete (s as GameState & { _signFailed?: string })._signFailed;
  if (failed) return false;
  s.lois = s.lois.filter((l) => l.id !== loi.id);
  digestOf(s).signed += 1;
  logAuto(s, { m: s.month, bbl: h.bbl, v: "signed", ne, deal, floor: rule.askNE > 0 ? rule.acceptNE / rule.askNE : undefined, sf: loi.sf });
  s.news.unshift({
    q: s.month, kind: "deal", bbl: h.bbl,
    lease: { name: loi.name, address: rec.address, sf: Math.round(loi.sf), rentPsf: loi.rentPsf, termM: loi.termM, freeM: loi.freeM ?? 0, tiPsf: loi.tiPsf ?? 0, kind: loi.kind },
    text: `${AUTO_WHO} signed ${loi.name} at ${rec.address}: ${Math.round(loi.sf).toLocaleString()} sf at $${loi.rentPsf.toFixed(2)}/sf`
      + `${(loi.tiPsf ?? 0) > 0 ? `, $${Math.round(loi.tiPsf)}/sf fit-out` : ""}`
      + `${(loi.freeM ?? 0) > 0 ? `, ${loi.freeM} mo free` : ""}`
      + `${loi.kind === "renewal" ? " (renewal)" : loi.kind === "expansion" ? " (expansion)" : ""}`
      + ` — nets ${Math.round(deal * 100)}% of your ask.`,
  });
  return true;
}
function autoPass(s: GameState, loi: LOI, rec: ParcelRecord, why: string) {
  digestOf(s).declined += 1;
  logAuto(s, { m: s.month, bbl: loi.bbl, v: "passed", sf: loi.sf });
  s.lois = s.lois.filter((l) => l.id !== loi.id);
  s.news.unshift({ q: s.month, kind: "info", text: `${AUTO_WHO} passed on ${loi.name} at ${rec.address} — ${why}.` });
}
/** Why a letter under the rule is passed, in the player's words: what it nets and what the desk takes today. */
function autoWhy(ne: number, r: AutoAccept): string {
  return `it nets $${ne.toFixed(2)}/sf after free rent and fit-out; auto-lease takes $${r.acceptNE.toFixed(2)}/sf or better today`
    + ` (your ask nets $${r.askNE.toFixed(2)}; about ${Math.round(r.waitM)} months to the next letter, money at ${r.ratePct.toFixed(1)}%)`;
}
/** A quarter of the building's commercial space and at least 10,000 sf — referred to the owner on auto-lease. */
export function isMajorLease(rec: ParcelRecord, loi: LOI): boolean {
  const commercial = leasableUses(rec).reduce((a, u) => a + useRentableSf(rec, u), 0);
  return loi.sf >= 10_000 && loi.sf >= 0.25 * commercial;
}
export function autoLeaseDesk(s: GameState, parcels: ParcelTable) {
  const auto = (bbl: string) => !!s.holdings[bbl]?.autoLease && !s.holdings[bbl]?.groundLeased;
  // competing tours: the letter that nets most takes the space
  const seenTour = new Set<number>();
  for (const loi of [...s.lois]) {
    if (!auto(loi.bbl) || !s.lois.some((l) => l.id === loi.id)) continue;
    const h = s.holdings[loi.bbl];
    const rec = resolveRec(parcels, s, loi.bbl);
    if (!h || !rec) continue;
    let mine = loi;
    if (loi.tourId !== undefined) {
      if (seenTour.has(loi.tourId)) continue;
      seenTour.add(loi.tourId);
      const party = s.lois.filter((l) => l.tourId === loi.tourId);
      if (party.length > 1) {
        party.sort((a, b) => loiMandateScore(b, loiMarket(s, rec, h, b)) - loiMandateScore(a, loiMarket(s, rec, h, a)));
        mine = party[0];
        const lost = new Set(party.slice(1).map((l) => l.id));
        s.lois = s.lois.filter((l) => !lost.has(l.id));
      }
    }
    // A MAJOR LEASE IS THE OWNER'S CALL: a quarter of the building and at
    // least 10,000 sf, the one leasing decision owners keep in practice.
    if (mine.referred) continue;
    if (isMajorLease(rec, mine)) {
      mine.referred = true;
      logAuto(s, { m: s.month, bbl: h.bbl, v: "referred", sf: mine.sf });
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `${AUTO_WHO} referred ${mine.name} at ${rec.address} to you — ${Math.round(mine.sf).toLocaleString()} sf major lease needs owner approval.`,
      });
      continue;
    }
    const rule = autoAccept(s, rec, h, mine);
    const caps = autoCapsOf(s, h);
    const neOf = () => loiMandateScore(mine, loiMarket(s, rec, h, mine)) * Math.max(1, loiMarket(s, rec, h, mine));
    const clears = () => !autoOverCap(caps, mine) && neOf() + 0.005 >= rule.acceptNE;
    const settle = (prefix: string) => {
      const over = autoOverCap(caps, mine);
      if (over) autoPass(s, mine, rec, prefix + over);
      else if (!clears()) autoPass(s, mine, rec, prefix + autoWhy(neOf(), rule));
      else if (!autoSign(s, parcels, rec, h, mine, rule)) autoPass(s, mine, rec, "cash and line cannot cover the fit-out and commission");
    };
    // over the line, or their final word: settle it now
    if (clears() || mine.stage === "countered") { settle(mine.stage === "countered" ? "on their final, " : ""); continue; }
    if (mine.countered) continue;   // countered by hand before auto went on; they are deciding
    // ONE counter, at the owner's ask: their package trimmed to the caps, and
    // the rent that brings it to the ask's net effective (never under theirs)
    const market = loiMarket(s, rec, h, mine);
    const lim = autoCapLimits(caps, mine);
    const tiPsf = Math.min(mine.tiPsf ?? 0, lim.tiPsf), freeM = Math.min(mine.freeM ?? 0, lim.freeM);
    const rentPsf = autoCounterRent(mine, market, tiPsf, freeM, rule.askNE / Math.max(1, market));
    if (!Number.isFinite(rentPsf)) { autoPass(s, mine, rec, autoOverCap(caps, mine) ?? autoWhy(neOf(), rule)); continue; }
    const outcome = tenantCounterOutcome(s, rec, h, mine, {
      rentPsf, tiPsf, freeM, bumpPct: bumpOf(mine),
    });
    if (outcome === "walked") {
      digestOf(s).walked += 1;
      logAuto(s, { m: s.month, bbl: h.bbl, v: "walked", sf: mine.sf });
      s.lois = s.lois.filter((l) => l.id !== mine.id);
      s.news.unshift({
        q: s.month, kind: "info",
        text: `${AUTO_WHO} countered ${mine.name} at ${rec.address} at your ask, $${rentPsf.toFixed(2)}/sf`
          + `${tiPsf < (mine.tiPsf ?? 0) ? ` with $${Math.round(tiPsf)}/sf fit-out` : ""}${freeM < (mine.freeM ?? 0) ? ` and ${freeM} mo free` : ""}, and they walked.`,
      });
      continue;
    }
    // took: at the ask and inside the caps, which always clears. Countered
    // back: signed if it clears.
    settle(outcome === "took" ? "" : "on their counter-back, ");
  }
  // relief and give-back requests from sitting tenants: a give-back is
  // granted; relief is granted when the rent it leaves is at or over what the
  // desk would take for the space today (the same rule, so a desk that would
  // re-let the suite for less does not lose the tenant over the difference)
  for (const a of [...(s.asks ?? [])]) {
    if (!auto(a.bbl)) continue;
    const h = s.holdings[a.bbl];
    const rec = resolveRec(parcels, s, a.bbl);
    if (!h || !rec) continue;
    const r = autoAcceptToday(s, rec, h);
    const grant = a.kind === "giveback" || (r !== null && a.askPsf + 0.005 >= r.acceptPsf);
    const res = answerAsk(s, parcels, a.id, grant ? "grant" : "decline");
    if (res.err) continue;
    // answerAsk drops `asks` when the last one is answered, and Object.assign
    // copies keys without dropping any — hand the state over key by key
    // (the same hand-over applyReliefRule uses).
    for (const k of Object.keys(s) as (keyof GameState)[]) if (!(k in res.s)) delete (s as Partial<GameState>)[k];
    Object.assign(s, res.s);
    madopt(s, res.s);
  }
}

/** Switch auto-lease on or off for a deed; on, the letters already waiting are answered at once. */
export function setAutoLease(s: GameState, parcels: ParcelTable, bbl: string, on: boolean): GameState {
  const h = s.holdings[bbl];
  if (!h || h.groundLeased) return s;
  const next: GameState = cloneState(s);
  // An explicit false, so a building you took off auto stays off at delivery.
  next.holdings[bbl].autoLease = on;
  if (on) autoLeaseDesk(next, parcels);
  return next;
}

/**
 * What a tenant on this use asks for today, $/sf per year of term — the TI_ASK
 * band at the cost index, the fit-out the letters write (`fitOutPsf`). With a
 * holding, the shell premium is blended in for the part of the space still a
 * shell.
 */
export function marketTiPsfYr(s: GameState, use: string, rec?: ParcelRecord, h?: Holding): [number, number] {
  const [lo, hi] = rec && h ? tiBandPsfYr(s, rec, h, use)
    : [(TI_ASK[use] ?? TI_ASK.office)[0] * (s.econ.costIdx ?? 1), (TI_ASK[use] ?? TI_ASK.office)[1] * (s.econ.costIdx ?? 1)];
  const shell = rec && h ? shellShare(rec, h, use, s.month) : 0;
  const m = 1 + (FIRST_GEN_TI_MULT - 1) * shell;
  return [lo * m, hi * m];
}

/** The building's auto-lease rule in one line, for the panels. */
export function autoLeaseRule(s: GameState, h: Holding, rec?: ParcelRecord | null): string {
  const r = rec ? autoAcceptToday(s, rec, h) : null;
  if (!r) return "Signs any letter worth more than waiting for the next one at your ask; one counter at your ask, then sign or pass.";
  const fell = r.acceptPsf < r.askPsf - 0.005;
  return `Signs at your ask ($${r.askPsf.toFixed(2)}/sf)`
    + (fell ? `, or down to $${r.acceptPsf.toFixed(2)}/sf (falls as the space sits empty; about ${Math.round(r.waitM)} months to the next letter)` : "")
    + capsLine(autoCapsOf(s, h))
    + `. Counters once at your ask, then signs or passes.`;
}
function capsLine(c: AutoCaps): string {
  const parts = [
    c.free !== undefined ? `free rent up to ${c.free.toFixed(1)} mo a year of term` : "",
    c.ti !== undefined ? `fit-out up to ${c.ti.toFixed(1)} months' rent a year of term` : "",
  ].filter(Boolean);
  return parts.length ? `; ${parts.join(", ")}` : "";
}

/**
 * THE TEAM'S YEAR, for the Leasing page: what auto-lease signed, passed on,
 * lost and sent up over the last twelve months, and what the signings net.
 * `ne` is the owner's net effective over face market, `deal` over the
 * street's own deal (1.0 = a market deal), both weighted by feet.
 */
export function autoLeaseYear(s: GameState): {
  signed: number; passed: number; walked: number; referred: number;
  ne: number; deal: number; under: number; worst: number;
} {
  const rows = (s.autoLeaseLog ?? []).filter((x) => s.month - x.m < 12);
  const signed = rows.filter((x) => x.v === "signed" && Number.isFinite(x.ne));
  const sf = signed.reduce((a, x) => a + (x.sf ?? 1), 0) || 1;
  return {
    signed: signed.length,
    passed: rows.filter((x) => x.v === "passed").length,
    walked: rows.filter((x) => x.v === "walked").length,
    referred: rows.filter((x) => x.v === "referred").length,
    ne: signed.reduce((a, x) => a + (x.ne ?? 0) * (x.sf ?? 1), 0) / sf,
    deal: signed.reduce((a, x) => a + (x.deal ?? 0) * (x.sf ?? 1), 0) / sf,
    under: signed.filter((x) => (x.deal ?? 1) < 0.9).length,
    worst: signed.reduce((a, x) => Math.min(a, x.ne ?? 1), Infinity),
  };
}

/**
 * THIS MONTH'S DESK TALLY — see GameState.deskMonth.
 * Opens a fresh card when the month rolls so last month's quiet activity is not
 * mistaken for this month's silence.
 */
export function bumpDeskMonth(
  s: GameState,
  key: "signed" | "passed" | "referred" | "walked" | "countered",
) {
  if (!s.deskMonth || s.deskMonth.m !== s.month) {
    s.deskMonth = { m: s.month, signed: 0, passed: 0, referred: 0, walked: 0, countered: 0 };
  }
  s.deskMonth[key]++;
}

/** Live scorecard for the current month, or null if the desk has not acted yet. */
export function deskMonthNow(s: GameState): NonNullable<GameState["deskMonth"]> | null {
  if (!s.deskMonth || s.deskMonth.m !== s.month) return null;
  return s.deskMonth;
}

/**
 * Somebody else holds the pen on at least part of the book — firm agent
 * or renewal management.
 * A listing exclusive is not on this list: they work the phones.
 * Drives mandate UI and the quiet-desk scorecard.
 */
export function deskHoldsPen(s: GameState): boolean {
  return !!(s.agent || s.renewalMgmt);
}

/**
 * SIGNING AUTHORITY — how big a deal the firm's delegations may close.
 *
 * A leasing mandate in life is bounded by the SIZE of the transaction as well
 * as its price: under the limit the desk signs, over it the letter goes to the
 * principal whatever the mandate says about the rent. This is an authority
 * limit on the FIRM, not a setting on one channel, so it sits above every
 * delegation — the firm agent, the team desk, the renewal desk — and it is
 * the same test whether the question is "who signs this" or "does this
 * interrupt me".
 *
 * It moves the pen and nothing else. The commission still follows the mandate
 * that is marketing the space (see `exclusiveFeeRate`): an authority limit that
 * also cut the fee would be a way to buy an exclusive's traffic and decline to
 * pay for it, which is a dominant strategy rather than a control.
 */
export function overDeskAuthority(s: GameState, l: LOI): boolean {
  if (s.signOwnAll) return true;
  const lim = s.deskMaxSf;
  return lim !== undefined && lim > 0 && l.sf > lim;
}

/**
 * Does this letter still need the principal — popup, Deals queue, Skip stop?
 *
 * Referred paper always does, and so does anything over the firm's signing
 * authority. Otherwise the firm agent or (for renewals) management already
 * owns the decision. A listing exclusive
 * does not.
 */
export function loiNeedsPrincipal(s: GameState, l: LOI): boolean {
  // Fee owner is not the landlord — never interrupt for the lessee's paper.
  if (s.holdings[l.bbl]?.groundLeased) return false;
  // standing instructions: answered in the tick, never put in front of you
  // …except a major lease, which auto-lease refers to the owner (autoLeaseDesk)
  if (s.holdings[l.bbl]?.autoLease) return !!l.referred;
  if (l.referred) return true;
  // Above the three delegations, because it overrides all three.
  if (overDeskAuthority(s, l)) return true;
  if (s.holdings[l.bbl]?.principalSigns) return true;
  if (s.agent) return false;
  if (deskCoverage(s, l.bbl)) return false;
  if (s.renewalMgmt && l.kind === "renewal") return false;
  return true;
}

// The leasing agent works the whole book for you: every LOI that clears a
// sane rent bar gets signed, at a 6% commission instead of the 4%/2% you'd
// pay negotiating it yourself. Lowballs still get passed on.
// [S~] Leasing commissions run ~4-6% of aggregate base rent over the term
// (A.CRE glossary "Leasing Commissions"; cove.is glossary, citing CBRE); an
// exclusive agent at 6% is the top of that range.
export const AGENT_FEE = 0.06;

/**
 * WHAT A LEASING EXCLUSIVE COSTS, AND WHEN.
 *
 * A house that takes a building on exclusively is paid the same way the
 * firm-wide agent is paid, because it is the same job done by the same
 * people: six percent of the base rent over the whole term — rentPsf × sf ×
 * termM/12 — handed over at the signing alongside the fit-out, and nothing
 * whatsoever in the months when the space does not move.
 *
 * It REPLACES the in-house rate rather than stacking on top of it. Signing a
 * letter yourself has always paid a commission inside loiSigningCost — 4% on
 * a new lease, 2% on a renewal — so an exclusive that added six on top would
 * be charging you twice for one transaction. The two or four extra points are
 * the entire price of the exclusive, and what they buy is the 45% lift in
 * tenant traffic that absorption.ts pays for it. Cheap to hold on a dead
 * building, expensive precisely when it works, which is the deal a landlord
 * actually signs.
 *
 * IT IS KEYED ON THE MANDATE, NOT ON WHOSE HAND SIGNS, and that is the whole
 * of what an exclusive right to lease says: six points on every lease signed
 * while they hold the file (Holding.broker). Taking the pen back on one letter
 * — because it is over the desk's signing authority, or because you signed the
 * whole book yourself — does not make the fee 4%. If it did, an owner could
 * buy the 45% traffic lift, take every letter to their own desk, and never pay
 * for it: a strictly dominant configuration rather than a control. The letter
 * card says so out loud beside the cash-to-sign line, because a fee you owe
 * whoever signs is only fair if it is not a surprise.
 *
 * The FIRM-WIDE agent is the other shape and is deliberately not the same: it
 * is retained to do deals, it lifts no building's traffic on its own, and it is
 * paid 6% "instead of the 4%/2% you'd pay negotiating it yourself" — so a
 * letter it refers back and you close is an in-house deal at the in-house rate.
 */
export function exclusiveFeeRate(h: Holding | undefined): number | undefined {
  return h?.broker ? AGENT_FEE : undefined;
}

// ------------------------------------------------------------- pre-built space
//
// The single biggest change in how office space has actually been leased in
// the last decade, and the game had no version of it: instead of handing a
// tenant an allowance and six months of drawings, you fit the space out first
// and rent it turnkey. It leases faster, it leases at a premium, and it
// carries the risk that you have just spent eighty dollars a foot on space
// nobody wants.
// What pre-building costs, in today's national dollars (the cost index's
// base; 2026-11-26, it was office 31.5 and retail 17, a shell-space level):
//   office  $95: an owner's spec suite $80-110/sf against $30-50 for shell,
//           Class A CBD (Cushman & Wakefield, "The Rise of Spec Suites in
//           Music City", 2023) [S]; a full tenant fit-out runs $162 hard cost
//           nationally (C&W Office Fit Out Cost Guide Americas 2026) [S],
//           and a generic suite does less of the job;
//   retail  $80: a landlord's vanilla shell in an existing building $70-90/sf
//           (ICSC, March 2023, one broker's estimate) [S~];
//   industrial $5.9: no benchmark found for a speculative shed build-out
//           [K: judgement, no source found].
// The premium over the allowance a tenant would get (TI_ASK) is what you pay
// for speed.
export const SPEC_COST_PSF: Record<string, number> = { office: 95, retail: 80, industrial: 5.9, multifamily: 0 };
export const SPEC_MONTHS = 4;

export function specSuiteQuote(s: GameState, rec: ParcelRecord, h: Holding, use: BuiltClass, sf: number) {
  const psf = SPEC_COST_PSF[use] ?? SPEC_COST_PSF.office;
  if (!psf) return null;
  const open = useVacantSf(rec, h, use, s.month);
  const take = Math.max(0, Math.min(Math.round(sf), Math.round(open)));
  // You cannot pre-build a closet either. 800 was a number from before the
  // floor existed.
  if (take < minLettableSf(rec, use)) return null;
  return { sf: take, cost: Math.round(take * psf * s.econ.costIdx), readyM: s.month + SPEC_MONTHS, use };
}

export function buildSpecSuites(
  s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass, sf: number,
): { s: GameState; err?: string; msg?: string } {
  const h = s.holdings[bbl];
  const rec = h ? resolveRec(parcels, s, bbl) : null;
  if (!h || !rec) return { s, err: "You don't own that." };
  if (h.groundLeased) return { s, err: "The ground lessee controls the building." };
  if (h.specSuites) return { s, err: "Spec suites already under construction here." };
  if (s.developments[bbl]) return { s, err: "Construction is already underway." };
  const q = specSuiteQuote(s, rec, h, use, sf);
  if (!q) return { s, err: "Not enough vacant space for spec suites, or this building type does not support them." };
  // Fit-out is the textbook revolver draw: money out now against rent that
  // signs later, which is the whole reason a landlord keeps a line open. The
  // premium over an allowance, the four-month build and the risk that nobody
  // wants the suite are all exactly as they were — this only stops a sponsor
  // with room on the line being told they cannot fit out their own building.
  const liq = spendable(s, parcels);
  if (liq.total < q.cost) {
    return {
      s,
      err: `Spec suites cost ${money(q.cost)}; available `
        + `${money(liq.total)} (${money(liq.cash)} cash, `
        + `${money(liq.line)} on the line).`,
    };
  }
  const next: GameState = cloneState(s);
  fundAndBook(next, parcels, q.cost, "leasing", { bbl });
  next.holdings[bbl].specSuites = {
    sf: q.sf, readyM: q.readyM, use,
    blockId: blockIdForSf(rec, next.holdings[bbl], use, q.sf),
  };
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Spec suites · ${rec.address} · ${(q.sf / 1000).toFixed(0)}k sf of ${use} · ${money(q.cost)} · ready ${monthLabel(q.readyM)}.`,
  });
  return { s: next, msg: "Spec suites under way." };
}

/**
 * BLEND AND EXTEND.
 *
 * A sitting tenant with three years left is a lease expiry you can do
 * something about today. You go to them early, give up rent now, and take term
 * in exchange — which is either the cheapest WALT you will ever buy or a
 * discount you did not need to give, depending entirely on where their rent
 * sits against the market and what you think the market does next.
 *
 * They will only talk if there is something in it for them, which means a
 * tenant paying under market has no reason to pick up the phone.
 */
/**
 * ANSWER A TENANT'S RELIEF LETTER. Grant: the lease reprices to their number
 * and the term extends — a blend-and-extend signed from their side of the
 * table, with a lawyer's bill and no brokerage, because nobody toured
 * anything. Decline: the paper stands and the rent stays on the tenant's
 * books (tenantBooks.ts), which is its risk of failing. Both outcomes are said
 * out loud.
 */
export function answerAsk(
  s: GameState, parcels: ParcelTable, id: number, action: "grant" | "decline",
): { s: GameState; msg: string; err?: string } {
  const next: GameState = cloneState(s);
  const a = next.asks?.find((x) => x.id === id);
  if (!a) return { s, msg: "", err: "That request has expired." };
  const held = next.holdings[a.bbl];
  if (held?.groundLeased) {
    return { s, msg: "", err: "The ground lessee leases that building; the request is theirs to answer." };
  }
  next.asks = next.asks!.filter((x) => x.id !== id);
  if (!next.asks.length) delete next.asks;
  const h = next.holdings[a.bbl];
  const rec = h ? resolveRec(parcels, next, a.bbl) : null;
  const t = h?.tenants.find((x) => x.name === a.name && x.startM === a.tenantStartM);
  if (!h || !rec || !t) return { s: next, msg: "", err: "That tenant is no longer on the roll." };
  if (a.kind === "giveback") {
    if (action === "decline") {
      t.strainedM = next.month;
      next.news.unshift({
        q: next.month, kind: "info",
        text: `Surrender declined · ${t.name} · ${rec.address}. Lease on all ${(t.sf / 1000).toFixed(1)}k sf `
          + `runs to ${monthLabel(t.endM)}.`,
      });
      return { s: next, msg: "Declined. Lease unchanged." };
    }
    const freed = Math.min(a.giveSf ?? 0, t.sf - 1);
    if (freed <= 0) return { s: next, msg: "", err: "No space to take back." };
    // the lawyer papers the surrender; the space turns like any other giveback
    const legal = Math.max(8_000, Math.round(t.rentPsf * freed * 0.01));
    // Eight thousand dollars of lawyer against a tenancy you are restructuring
    // to keep. A landlord does not lose a covenant over the retainer, and the
    // line pays it like any other professional fee.
    if (fundableNow(next, parcels) < legal) {
      return { s, msg: "", err: `Surrender legal costs $${(legal / 1000).toFixed(0)}K; not enough cash.` };
    }
    fundAndBook(next, parcels, legal, "leasing", { bbl: a.bbl });
    const use = (t.use ?? (rec.class as BuiltClass)) as BuiltClass;
    noteTenantSfChange(next, use, freed);
    const oldSf = t.sf;
    t.sf -= freed;
    h.makeReady = [...(h.makeReady ?? []), {
      sf: freed, readyM: next.month + 3, use: t.use,
      blockId: blockIdForSf(rec, h, use, freed),
    }];
    // they now fit what they hold — the same headcount over less space
    t.staff = Math.min(1.05, (t.staff ?? 1) * oldSf / t.sf);
    delete t.strainedM;
    // and the deposit trues down to the smaller tenancy — cash out, liability down
    const dep = depositFor(next, t.rentPsf, t.sf, t.credit);
    if ((t.deposit ?? 0) > dep) {
      const back = (t.deposit ?? 0) - dep;
      moveDeposit(next, h, -back);
      t.deposit = dep;
    }
    next.news.unshift({
      q: next.month, kind: "deal",
      text: `Surrender signed at ${rec.address}: ${t.name} hands back ${(freed / 1000).toFixed(1)}k sf and keeps `
        + `${(t.sf / 1000).toFixed(1)}k at $${t.rentPsf.toFixed(0)}/sf. Returned space goes to make-ready.`,
    });
    return { s: next, msg: "Space taken back." };
  }
  if (action === "decline") {
    t.strainedM = next.month;
    next.news.unshift({
      q: next.month, kind: "info",
      text: `Relief declined · ${t.name} · ${rec.address}. Rent stays $${t.rentPsf.toFixed(2)}/sf `
        + `to ${monthLabel(t.endM)}; elevated default risk.`,
    });
    return { s: next, msg: "Declined. The rent stands." };
  }
  // the lawyer papers the amendment; there is no broker on a deal nobody toured
  const legal = Math.max(8_000, Math.round(a.askPsf * a.sf * 0.01));
  // Same retainer, same reasoning as the surrender above — a legal fee on a
  // deal that keeps a paying tenant in the building is funded from liquidity.
  if (fundableNow(next, parcels) < legal) {
    return { s, msg: "", err: `Amendment legal costs $${(legal / 1000).toFixed(0)}K; not enough cash.` };
  }
  fundAndBook(next, parcels, legal, "leasing", { bbl: a.bbl });
  const oldRent = t.rentPsf;
  t.rentPsf = a.askPsf;
  t.endM = t.endM + a.addM;
  delete t.strainedM;
  if (recoveryOf(t) === "base") t.baseStopPsf = +stopPsfNow(rec, next.econ, h, t.use).toFixed(2);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Relief granted at ${rec.address}: ${t.name} goes to $${a.askPsf.toFixed(2)}/sf from $${oldRent.toFixed(2)} `
      + `and the lease runs to ${monthLabel(t.endM)}.`,
  });
  return { s: next, msg: "Relief granted." };
}

/**
 * THE RELIEF RULE ANSWERS THE LETTERS IT COVERS, the month they arrive,
 * through `answerAsk` — the same legal fee, the same rent cut and term, the
 * same news line as the principal's own Grant / Decline. Draws nothing.
 * A letter the rule will not grant is declined or left on the desk, as the
 * rule says; a grant the firm cannot fund the legal fee for is left.
 */
export function applyReliefRule(s: GameState, parcels: ParcelTable): void {
  const rule = s.leasingPlan?.reliefRule;
  if (!rule || !s.asks?.length) return;
  for (const a of [...s.asks]) {
    if (a.kind === "giveback" || a.arrivedM !== s.month) continue;
    const h = s.holdings[a.bbl];
    const t = h?.tenants.find((x) => x.name === a.name && x.startM === a.tenantStartM);
    if (!h || !t || h.groundLeased) continue;
    const rec = resolveRec(parcels, s, a.bbl);
    const use = (t.use ?? rec?.class ?? "office") as keyof NonNullable<GameState["econ"]["cityVac"]>;
    const vac = s.econ.cityVac?.[use] ?? 0;
    const cut = 1 - a.askPsf / Math.max(0.01, a.currentPsf);
    const grant = vac >= rule.grantIfVacOver && t.credit >= rule.minCredit && cut <= rule.maxCutPct + 1e-9;
    if (!grant && rule.otherwise === "mine") continue;
    const r = answerAsk(s, parcels, a.id, grant ? "grant" : "decline");
    if (r.err) continue;
    for (const k of Object.keys(s) as (keyof GameState)[]) if (!(k in r.s)) delete (s as Partial<GameState>)[k];
    Object.assign(s, r.s);
    madopt(s, r.s);
    s.news.unshift({
      q: s.month, kind: "info",
      text: `Relief rule ${grant ? "granted" : "declined"} ${a.name}'s request`
        + ` (${use} vacancy ${(vac * 100).toFixed(0)}%, ${CREDIT_LABEL[t.credit]} credit, a ${(cut * 100).toFixed(0)}% cut).`,
    });
  }
}

export function blendExtendQuote(s: GameState, rec: ParcelRecord, h: Holding, idx: number) {
  const t = h.tenants[idx];
  if (!t) return null;
  const left = (t.endM - s.month) / 12;
  if (left <= 0.75 || left > 6) return null;   // too late to be early, too early to be relevant
  const market = managedRentPsfYr(rec, s.econ, h, t.use ?? (rec.class as BuiltClass));
  // What they will accept: a cut off today's rent, deeper the further over
  // market they are, and they want real term for it.
  const over = t.rentPsf / Math.max(1, market);
  // A TENANT PAYING UNDER THE MARKET WILL STILL TAKE MORE TERM AT ITS OWN RENT
  // (2026-11-13). It was refused outright ("already a bargain: they will not
  // reopen it"), so the owner had nothing to offer the tenants it most wants
  // to keep. Such a tenant has no reason to take a new rent and every reason
  // to lock the one it has: the extension is at its current rent, and what
  // the owner gives up is the mark to market it would have had at the expiry.
  const bargain = over < 0.92;
  const newRent = bargain ? t.rentPsf
    : +(Math.max(market * 0.94, t.rentPsf * (over > 1.15 ? 0.88 : over > 1.02 ? 0.94 : 0.975))).toFixed(2);
  const addM = Math.round(clampN(36 + 48 * (over - 0.95), 24, 96));
  const annualGive = Math.round((t.rentPsf - newRent) * t.sf * left);
  return {
    idx, name: t.name, sf: t.sf, current: t.rentPsf, market, newRent,
    addM, newEndM: t.endM + addM,
    // rent forgone: the cut over the remaining term; for a tenant kept at an under-market rent, the mark to market over the added one
    giveUp: bargain ? Math.max(0, Math.round((market - t.rentPsf) * t.sf * addM / 12)) : Math.max(0, annualGive),
    // no fit-out on a renewal in place, but the broker still gets paid
    cost: Math.round(newRent * t.sf * ((left * 12 + addM) / 12) * 0.02),
  };
}

const clampN = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export function blendExtend(
  s: GameState, parcels: ParcelTable, bbl: string, idx: number,
): { s: GameState; err?: string; msg?: string } {
  const h = s.holdings[bbl];
  const rec = h ? resolveRec(parcels, s, bbl) : null;
  if (!h || !rec) return { s, err: "You don't own that." };
  if (h.groundLeased) return { s, err: "The ground lessee leases that building." };
  const q = blendExtendQuote(s, rec, h, idx);
  if (!q) return { s, err: "No blend-and-extend available with that tenant now." };
  // A leasing commission is a signing cost, and signing costs are what a
  // revolver bridges until the rent arrives. The rent given up to buy the term
  // is the price of this trade and it has not moved.
  if (fundableNow(s, parcels) < q.cost) return { s, err: "Not enough cash for the commission." };
  const next: GameState = cloneState(s);
  const t = next.holdings[bbl].tenants[idx];
  fundAndBook(next, parcels, q.cost, "leasing", { bbl });
  t.rentPsf = q.newRent;
  t.endM = q.newEndM;
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Blend and extend at ${rec.address}: ${t.name} goes to $${q.newRent.toFixed(0)}/sf from $${q.current.toFixed(0)} `
      + `and adds ${(q.addM / 12).toFixed(0)} years, out to ${monthLabel(q.newEndM)}.`,
  });
  return { s: next, msg: "Extended." };
}
/**
 * THE MANDATE. What share of the market rent the desk may sign at without
 * coming back to you — the one instruction a principal actually gives a
 * leasing agent, and the one this game was giving on the player's behalf.
 *
 * It was a hardcoded 0.82 in two places, which is a real number for a real
 * instruction (an agent with a broad mandate signs a few points under asking
 * and refers anything materially worse) but it is not the PLAYER'S number, and
 * the whole point of hiring the desk is that you set the terms of the mandate
 * and they exercise judgement inside it. The default is now 0.90 on net
 * effective economics; older saves inherit that policy when the field is absent.
 *
 * The band is what a mandate can sensibly be. Above par the desk would refuse
 * everything the market offers and the mandate would be a way of not leasing;
 * below 0.65 you are not setting a floor, you are removing one.
 */
/**
 * WHAT A DOLLAR OF FIT-OUT ALLOWANCE IS WORTH TO THE TENANT, as a fraction of
 * a dollar of rent. Exported because the counter panel quotes the net
 * effective the tenant is judging, and two answers to one quantity is exactly
 * the fault this file has spent the most time on. See the long note in
 * respondLOI for what it is and why it is not one.
 */
export const TI_VALUE = 0.75;

/**
 * MARKET-STANDARD ANNUAL BUMP. Every lease used to escalate at this rate in
 * silence. It stays the baseline so putting bumps on the letter does not
 * rewrite every mandate score overnight — only a bump ABOVE or BELOW 2.5%
 * moves net effective.
 * [S~] Fixed bumps of 2-3% a year are the most common office/industrial
 * escalation; Manhattan brokers quote ~3% typical (Metro Manhattan Office
 * Space, "How New York City landlords calculate annual commercial rent
 * increases"). 2.5% is mid-range.
 */
export const DEFAULT_BUMP_PCT = 2.5;

export function bumpOf(t: { bumpPct?: number } | null | undefined): number {
  const b = t?.bumpPct;
  return b === undefined || !Number.isFinite(b) ? DEFAULT_BUMP_PCT : b;
}

/** Average contractual face over the term at a constant annual bump. */
export function avgRentWithBump(startPsf: number, bumpPct: number, termM: number): number {
  const years = Math.max(1, termM / 12);
  const r = bumpPct / 100;
  if (Math.abs(r) < 1e-9) return startPsf;
  const full = Math.floor(years + 1e-9);
  const frac = years - full;
  let sum = 0;
  for (let i = 0; i < full; i++) sum += startPsf * Math.pow(1 + r, i);
  if (frac > 0.001) sum += startPsf * Math.pow(1 + r, full) * frac;
  return sum / years;
}

/**
 * What the negotiated bump is worth vs the market-standard 2.5% — positive
 * when the landlord got a steeper escalator, negative when they gave it away.
 */
export function bumpPremiumPsf(rentPsf: number, bumpPct: number, termM: number): number {
  return avgRentWithBump(rentPsf, bumpPct, termM)
    - avgRentWithBump(rentPsf, DEFAULT_BUMP_PCT, termM);
}

/** What a prospect opens at — credit tenants push for flatter paper. */
function rollBumpPct(s: GameState, credit: Credit): number {
  const soft = -Math.min(0.35, 12 * Math.max(0, labourSlack(s.econ)));
  // the middle of its covenant's band (these bands are the old asserted
  // convention, unchanged); it was a draw across the band
  const base = credit === 2 ? 2.0 : credit === 1 ? 2.5 : 2.875;
  // Quarter-point steps so the counter dial and the letter agree.
  return Math.round(clampL(base + soft, 0, 5) * 4) / 4;
}

/**
 * HOW LONG THIS TENANT WANTS TO SIGN FOR, as a band rather than a number.
 *
 * An investment-grade covenant signs seven to twelve years, a solid mid-market
 * firm five to nine, a small unrated one three to five with a break. The
 * prospect draw takes its term out of this band (see tickLeasing) and the
 * negotiation reads the same band back: the WIDTH of a tenant's own band is the
 * natural unit for "how far past their plan did you push them", which is why
 * both live on one function instead of two tables that can drift.
 */
export function termBandM(credit: Credit): { loM: number; hiM: number } {
  return credit === 2 ? { loM: 84, hiM: 144 }
    : credit === 1 ? { loM: 60, hiM: 108 }
    : { loM: 36, hiM: 60 };
}

/**
 * THE TERM A FIRM CHOOSES, one rule for the street's tenants and yours
 * (streetRolls.ts THE TERM IS CHOSEN TOO): the middle of its covenant's band,
 * shorter when its trade is growing fast (a short lease is the option to move
 * when it outgrows the suite) and longer when it is shrinking (Grenadier 1995
 * on the option value in lease term).
 */
export function chosenTermM(e: Econ, credit: Credit, sector: Sector): number {
  const bk = e.firmBooks?.[sector], prevE = e.tradeEmpPrev?.[sector];
  const gTrade = bk && prevE ? Math.pow(bk.emp / Math.max(1e-6, prevE), 12) - 1 : 0;
  const band = termBandM(credit);
  return (band.loM + band.hiM) / 2 * Math.max(0.6, Math.min(1.4, Math.exp(-4 * gTrade)));
}

/** A firm's covenant off its size (tenantMarket.ts creditOfSize); undefined for a use with no size distribution. */
function sizeGrade(use: BuiltClass, sf: number): Credit | undefined {
  return use === "office" || use === "retail" || use === "industrial" ? creditOfSize(use, sf) : undefined;
}

/** The width of the tenant's own term band, in months. Never zero. */
export function termBandWidthM(credit: Credit): number {
  const b = termBandM(credit);
  return Math.max(12, b.hiM - b.loM);
}

/**
 * HOW HARD A TERM COUNTER PUSHES, in units of the tenant's own band.
 *
 * A credit-0 firm that came in on three years and is handed a ten-year lease is
 * 3.5 band-widths past its plan; a covenant on seven years pushed to ten is
 * 0.6. That is the whole scale, and it comes out of the same band the letter's
 * term was drawn from rather than out of a new coefficient. Signed: negative
 * when the landlord shortened the paper.
 */
export function termPushBands(loi: LOI, askTermM: number): number {
  const openTerm = loi.openTermM ?? loi.termM;
  return (askTermM - openTerm) / termBandWidthM(loi.credit);
}

/** fStar cost of one band-width of lengthening — a notch above a mover's SWITCH. */
export const TERM_PUSH_FSTAR = 0.08;
/**
 * ...and the SHORTER side is lighter, because most of a short lease's cost to
 * the tenant is already in the price. `netEffectivePsf` amortises the allowance
 * over the term and `bumpPremiumPsf` shrinks with it, so cutting the term
 * already raises `f` — the landlord's half is priced. What is left is the
 * tenant's own half: fitting out again and moving again sooner, which is real
 * and is smaller than being tied into years they did not plan for.
 */
export const TERM_CUT_FSTAR = 0.04;

/**
 * WHAT MOVING THE TERM DOES TO THE TENANT'S INDIFFERENCE POINT.
 *
 * Added to `fStar` (so it returns a negative number for either direction):
 * a tenant pushed off their own term band will not pay as much for the space,
 * and past two or three band-widths they stop being able to sign at all. It
 * belongs here and nowhere else — `pWalk` is a function of `f`, and a term
 * penalty in both would give "how aggressive was this counter" two answers.
 */
export function termIndifferenceShift(loi: LOI, askTermM: number): number {
  const d = termPushBands(loi, askTermM);
  return -(d >= 0 ? d * TERM_PUSH_FSTAR : -d * TERM_CUT_FSTAR);
}

// TENANT_SWITCH, RENEWAL_STICK and tenantIndifferenceMult are gone
// (2026-11-20): the tenant's indifference point is its own reservation, drawn
// from its options when the letter is written (`resNE`, tenantAnswer), not a
// 6% search cost, a 6% incumbent premium "cut to stop the exploit", and
// asserted steps for tightness, credit and payroll.

/**
 * THE NUMBER THE TENANT IS ACTUALLY DECIDING ON.
 *
 * Face rent paid over the term (free months take a straight-line bite), plus
 * the rent equivalent of whatever allowance you took off them (or added),
 * amortised over the term, plus whatever the annual bump is worth against the
 * market-standard 2.5%. Free rent, TI and the escalator are the same trade as
 * face rent — and the counter desk used to leave free months (and bumps) as
 * display-only while pricing only rent and TI.
 */
export function netEffectivePsf(
  loi: LOI, rentPsf: number, tiPsf: number, freeM?: number, bumpPct?: number,
): number {
  const years = Math.max(1, loi.termM / 12);
  const free = Math.max(0, freeM ?? loi.freeM ?? 0);
  // The term is paid in full after the free months (paidShare). The 45% cap
  // that stood here was an asserted rail: a letter written by the street's
  // own rule (letterTerms, leaseShape) can carry more than that, and the cap
  // then scored it richer than it is.
  const paid = paidShare(loi.termM, free);
  const openTi = loi.openTiPsf ?? loi.tiPsf ?? 0;
  const bump = bumpPct ?? bumpOf(loi);
  return rentPsf * paid
    + (TI_VALUE * (openTi - tiPsf)) / years
    + bumpPremiumPsf(rentPsf, bump, loi.termM);
}

/**
 * THE FIT-OUT A SUITE NEEDS, $/sf over the term: the middle of the market's
 * allowance band for this use (tiBandPsfYr, per year of term, at today's
 * construction cost), for the fit-out the tenant shops for (`qualityTi`,
 * tenantQualityTerms), first-generation where the feet are still shell
 * (FIRST_GEN_TI_MULT). The middle, not a draw across the band: where in the
 * band a deal lands is what the package (below) decides, not a die. The same
 * number the appraiser reserves for a re-let (`rolloverReserve`).
 */
export function fitOutPsf(s: GameState, rec: ParcelRecord, h: Holding, use: string, termM: number, shell = 0, qualityTi = 1): number {
  const [lo, hi] = tiBandPsfYr(s, rec, h, use);
  return ((lo + hi) / 2) * (Math.max(12, termM) / 12) * qualityTi * (1 + (FIRST_GEN_TI_MULT - 1) * clamp01(shell));
}

/**
 * A LETTER'S TERMS FROM ONE NET-EFFECTIVE RULE — the street's (streetRolls.ts
 * signAt). The face is what the landlord posts, or the deal's own rent where
 * that is above it; the gap between the face and what the tenant pays,
 * effective, is the package. The package pays for the fit-out the suite needs
 * first — the allowance is that fit-out, and where the tenant pays more than
 * the post leaves room for, the face carries it — and free months carry the
 * rest up to the most free rent a lease carries, the face the remainder
 * (`leaseShape`, as on the street). So the allowance and the free rent
 * on a letter are one quantity, the tenant's effective rent, read the way the
 * street reads it. They were two dice.
 */
export function letterTerms(postFace: number, eff: number, fitPsf: number, termM: number, use: string, freeShare = 1): { rentPsf: number; tiPsf: number; freeM: number } {
  const yrs = Math.max(1, termM / 12);
  const tiPsf = Math.round(Math.max(0, fitPsf));
  // ...and past the most free rent a lease carries (FREE_MAX_YR), the rest
  // of the package comes off the face (`leaseShape`, the street's rule too)
  const { face, freeM } = leaseShape(Math.max(postFace, eff + tiPsf / yrs), eff, tiPsf / yrs, termM, use, freeShare);
  return { rentPsf: +face.toFixed(2), tiPsf, freeM };
}

/**
 * THE TENANT'S RESERVATION ON A LETTER, in the letter's own net-effective
 * terms: what it opened at, plus whatever it kept back — its reservation from
 * its own options (`res`, streetRolls.ts offerForPlayer) less the effective
 * rent it offered. A firm that offered less than the post offered its most
 * (`res` is its offer), so it keeps nothing back.
 */
/**
 * WHAT A TOURING FIRM OPENS AT, from why it came (Econ.playerTours: the option
 * its broker ranked first, this suite, and its runner-up): the street's deal
 * between the two (`dealEff`) as a share of the post the letter carries now
 * (`bid`), and the most it pays here (`firmWalkAway`). The firm's taste for
 * the suite rides along onto its lease.
 *
 * WHAT THE SUITE IS WORTH TO THE FIRM IS ITS OWN; THE TERMS ARE TODAY'S
 * (2026-11-29). The option's post + joint is the firm's worth of the suite
 * (its surplus at a rent r is post + joint - r), set by its trade, its
 * people and its taste, not by what the landlord asks; the walk-away
 * (`firmWalkAway`) is that worth less what the runner-up leaves it, so it
 * does not move with the player's post. Where the post has moved since the
 * tour (the book reviewed, a spec suite's premium), the option is re-read at
 * today's post with the worth held and the landlord's reservation moved with
 * the post (`reservation` is the post times the expected wait's discount),
 * and the deal struck on that. It scaled the firm's offer AND its walk-away
 * by the moved post, so a landlord raising its post 5% raised the most the
 * firm would pay by 5%. A firm worse off here than with no space at what the
 * book now takes walks (the street's participation test, `shop`). With the
 * post unmoved this is the street's deal on the tour's own numbers exactly.
 */
export function tourOpen(
  opt: { joint: number; post: number; res: number; u?: number },
  alt: { joint: number; post: number; res: number } | undefined,
  postEff: number,
  /** the share of the gap to the landlord's reservation the firm holds back in its first letter (streetRolls.ts holdBack) */
  hold = 0,
): { bid: number; res: number; tasteU: number | undefined } {
  const now = postEff === opt.post ? opt : { post: postEff, res: opt.res * (postEff / opt.post), joint: opt.post + opt.joint - postEff };
  const res = firmWalkAway(now, alt);
  if (now.joint + now.post - now.res < 0) return { bid: 0, res, tasteU: opt.u };
  const settle = dealEff(now, alt);
  const open = settle - Math.max(0, settle - now.res) * hold;
  return { bid: Math.min(1, open / postEff), res, tasteU: opt.u };
}

export function stampReservation(loi: LOI, offerEff: number, res: number | undefined, clock?: { patienceM?: number; altBbl?: string }): void {
  const open = netEffectivePsf(loi, loi.rentPsf, loi.tiPsf, loi.freeM, bumpOf(loi));
  loi.resNE = +(open + Math.max(0, (res ?? offerEff) - offerEff)).toFixed(4);
  if (clock?.patienceM !== undefined) loi.patienceM = Math.round(clock.patienceM);
  if (clock?.altBbl) loi.altBbl = clock.altBbl;
}

/** The runner-up still has space of this use on the market: a street building with its empty space listed (StreetRoll.vac). The player's own buildings write their own letters. */
function runnerUpOpen(s: GameState, bbl: string, use: string): boolean {
  if (s.holdings[bbl]) return false;
  const roll = s.econ.streetRolls?.[bbl];
  return !!roll && (roll.vac as Record<string, number | undefined> | undefined)?.[use] !== undefined;
}

/**
 * HOW A TENANT ANSWERS A COUNTER — a comparison, never a die.
 *
 *   took       the terms you asked come to no more, net effective, than its
 *              reservation (`resNE`)
 *   countered  they do not: it comes back once, final, at the middle of the
 *              two positions or at its reservation, whichever is less, never
 *              under its own offer (with nothing left to give, its offer stands)
 *   walked     you said best-and-final and it does not clear
 *
 * Each answer was a fresh draw (a logit on an asserted indifference multiple,
 * a slope for the walk, a die for the counter-back rent), so a refusal could
 * be fished into a yes by asking again on another letter or another month.
 * The reservation is drawn once, with the firm, when the letter is written.
 * Returns the net effective it counters at (for `countered`).
 */
export function tenantAnswer(loi: LOI, neOpen: number, neAsk: number, bestFinal = false, termCost = 0): { outcome: "took" | "countered" | "walked"; target?: number } {
  // a term pushed off the firm's own band costs it (termIndifferenceShift,
  // $/sf a year here): its reservation on that paper is lower by that much
  const res = (loi.resNE ?? neOpen) - Math.max(0, termCost);
  if (neAsk <= res + 1e-6) return { outcome: "took" };
  if (bestFinal) return { outcome: "walked" };
  // ...AND A TENANT WITH NOTHING LEFT TO GIVE SAYS SO (2026-12-01). One
  // that had opened at its most walked on any counter at all, so asking for a
  // dollar more lost the deal (owner: "they pretty much never accept"; "come
  // back with its best"). A firm that wants the space and cannot go higher
  // tells the landlord its number stands: it comes back, final, at its best,
  // which is never under what it offered. It walks only on a best-and-final it
  // cannot meet, or if it signs elsewhere while it tours (respondLOI).
  const target = Math.max(neOpen, Math.min((neOpen + neAsk) / 2, res));
  return { outcome: "countered", target };
}

/**
 * THE RENT THAT TAKES A LETTER'S OTHER TERMS TO A NET EFFECTIVE. Net
 * effective is linear in face rent (free months a share of it, the bump's
 * premium proportional to it), so two reads solve it.
 */
export function rentForNE(loi: LOI, target: number, tiPsf: number, freeM: number, bumpPct: number): number {
  const at0 = netEffectivePsf(loi, 0, tiPsf, freeM, bumpPct);
  const at1 = netEffectivePsf(loi, 1, tiPsf, freeM, bumpPct);
  const slope = at1 - at0;
  return slope > 1e-9 ? (target - at0) / slope : NaN;
}

/** Fit-out expressed as months of the letter's face rent. */
export function loiTiMonths(loi: LOI): number {
  if (loi.rentPsf <= 0) return 0;
  return (loi.tiPsf / loi.rentPsf) * 12;
}

/** Upfront TI + commission as months of this lease's annual face rent. */
export function loiSigningMonths(loi: LOI, feeRate: number): number {
  if (!(loi.rentPsf > 0) || !(loi.sf > 0)) return Infinity;
  const years = Math.max(1, loi.termM / 12);
  return ((loi.tiPsf / loi.rentPsf) + years * feeRate) * 12;
}

/**
 * Cash the delegated desk may not spend. Six months of contractual debt
 * service, with a $250k operating floor. This is not a concession rule; it is
 * the elementary treasury control that stops a leasing agent from signing a
 * good lease and bankrupting the firm that owns it.
 */
export function agentCashReserve(s: GameState): number {
  return operatingReserve(s);
}

/**
 * WHAT A DOLLAR OF FIT-OUT COSTS THE LANDLORD: a dollar. TI_VALUE is the
 * TENANT'S half of the trade — the 75 cents of rent a tenant will give up for
 * a dollar of allowance — and the landlord's score used to read it too, so
 * every desk in the game believed a $40/sf allowance cost it $30. One
 * quantity, two answers, and the wrong one on the side that writes the
 * cheque: measured on auto-lease (tools/mdga/auto-lease-audit.mjs) the score
 * overstated the owner's net effective by a median 3-6 points and 6-12 at the
 * p90, and the error ran the same way every time — toward the fat package.
 * The gap between the two is the reason "they build it" exists: an allowance
 * is a lossy currency, and rent is the cheaper one to pay in.
 */
export const LANDLORD_TI_COST = 1;

/**
 * Landlord-side score vs market: face after free rent, minus amortised TI.
 * Positive concessions pull the score down so a "market" face with a fat
 * allowance does not clear a tight mandate.
 */
export function loiMandateScore(loi: LOI, market: number): number {
  const years = Math.max(1, loi.termM / 12);
  // (no 45% rail: see netEffectivePsf; a share of the term at most)
  const paid = paidShare(loi.termM, loi.freeM ?? 0);
  const ne = loi.rentPsf * paid
    - (LANDLORD_TI_COST * (loi.tiPsf ?? 0)) / years
    + bumpPremiumPsf(loi.rentPsf, bumpOf(loi), loi.termM);
  return ne / Math.max(1, market);
}

/**
 * THE MARKET A LETTER IS ACTUALLY MEASURED AGAINST.
 *
 * Both desks used to read `managedRentPsfYr(rec, econ, h)` with NO use, which
 * is the area-weighted blend of every market in the building. A letter is
 * always for ONE leg. In a tower with shops underneath, the blend is mostly
 * office, so a perfectly fair shop letter at the shop market read 30-40%
 * "under the market" and the agent binned it with a note saying so — which
 * is exactly the complaint that retail signs miles below market, seen from
 * the other side. The tenant was never the problem: one quantity had two
 * answers, and the desk was reading the wrong one.
 *
 * The other half of the same fault: score against the CURRENT ask, which
 * includes the markdown on space that has been sitting. Letters are generated
 * at `managedRentPsfYr * staleDiscount`. Scoring them against the unmarked
 * number is how a hired desk passed every prospect on a building empty for
 * years — the same ratchet `leasepolicy.mjs` already named for the bots.
 */
function blockShapeMult(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI): number {
  const use = loi.use ?? leasableUses(rec)[0];
  const tight = vacancyTight(s, use);
  const stack = stackForUse(rec, use);
  const plate = stack?.plateSf ?? 0;
  const kind = loi.blockId != null
    ? (h.blocks ?? blocksOf(rec, h)).find((b) => b.id === loi.blockId)?.kind
    : undefined;
  const full = kind === "floors" || (plate > 0 && loi.sf + 0.5 >= plate);
  const odd = kind === "remnant" || (plate > 0 && remnantSf(loi.sf, plate, use));
  // Full-floor premium scales with tightness (block-scarcity at cycle peaks).
  // Remnants clear at a discount. Both ends are guards, not policy.
  return 1 + blockPremAdj(tight, full ? "floors" : odd ? "remnant" : "partial");
}

/**
 * Block-shape rent adjustment before the 1+. Tightening must WIDEN the
 * full-floor premium (scarcity of contiguous plates). If a tighter market
 * narrows it, the wire is backwards. Exported for the Phase 6 audit.
 */
export function blockPremAdj(tight: number, kind: "floors" | "remnant" | "partial"): number {
  let adj = 0;
  if (kind === "floors") adj = 0.05 * (1 + tight);
  else if (kind === "remnant") adj = -0.08 + 0.04 * tight;
  return clamp(adj, -BLOCK_DISC_GUARD, BLOCK_PREM_GUARD);
}

export function loiMarket(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI): number {
  return currentAskPsfYr(rec, s.econ, h, loi.use ?? leasableUses(rec)[0]) * blockShapeMult(s, rec, h, loi);
}

/**
 * IS THIS LETTER A MUST-TAKE — the dead remnant going into the neighbour's
 * lease, rather than an incumbent asking for a suite?
 *
 * The difference decides who signs it. A real expansion is a programming
 * decision (take the covenant coterminously, or hold the suite back for a
 * full-term tenant at a better number) and the principal makes it. A remnant
 * under the demise floor has no alternative use — nobody else can ever lease it
 * — so there is no decision to refer, only housekeeping.
 */
function isMustTake(loi: LOI, rec: ParcelRecord | undefined): boolean {
  if (loi.kind !== "expansion" || !rec) return false;
  return loi.sf < minLettableSf(rec, loi.use ?? dominantUse(rec));
}

/**
 * CASH ONLY, DELIBERATELY, AND IT STAYS THAT WAY.
 *
 * Everything else in this file learned to see the line. This did not, because
 * it is not a funding test — it is a DELEGATION test. A managing agent holding
 * a signing mandate does not get to lever the firm to close their own deal;
 * drawing a corporate revolver is a principal's decision and always has been.
 * The desk's answer when the money is not sitting there is `refer`, not
 * `refuse`, so nothing is lost: the letter lands on the player's desk and the
 * player may sign it on the line in `respondLOI` the same afternoon. Teaching
 * this the revolver would delete the treasury control the doc above describes
 * and let an agent sign the firm into an over-advance nobody authorised.
 */
function agentCanFund(s: GameState, loi: LOI, feeRate: number = AGENT_FEE, parcels?: ParcelTable): boolean {
  const cost = loiSigningCash(loi, feeRate);
  // A VEHICLE DEED'S LEASE IS THE VEHICLE'S CHEQUE, against the vehicle's
  // reserve: the fit-out and commission settle from `fund.cash` and, short,
  // from a call on uncalled commitments (settleVehicleDeedFlow). Testing it
  // against the GP's own account docketed every fund lease the month the GP
  // ran thin while the vehicle sat on the money.
  if (vehicleSigns(s, s.holdings[loi.bbl])) return vehiclePurse(s) - cost >= fundReserve(s);
  const own = Math.max(0, cost - leaseUpRoom(s.holdings[loi.bbl]));
  return s.cash + lineDeskMayDraw(s, parcels) - own >= agentCashReserve(s);
}

/**
 * THE PART OF THE LINE THE PRINCIPAL HAS PUT IN THE MANDATE. Zero unless the
 * sheet says otherwise (`LeasingPlan.lineForFitOut`) — the comment above is
 * still the rule: drawing the revolver is the principal's decision. Writing
 * it into the mandate once IS that decision.
 */
export function lineDeskMayDraw(s: GameState, parcels?: ParcelTable): number {
  // PLUS THE FIRM'S OWN CASH THAT WAS SWEPT ONTO THE LINE. Surplus cash pays
  // the revolver down the month it arrives (sweepLocIdleCash), so the money
  // this desk used to sign from now sits on the line as headroom. Redrawing
  // that much borrows nothing the firm did not have — the delegation rule
  // above is about an agent levering the firm, and this is not that.
  const auth = (s.leasingPlan?.lineForFitOut ?? 0) + parkedOnLine(s);
  if (!(auth > 0) || !parcels) return 0;
  return Math.min(auth, locAvailable(s, parcels));
}

/** Does the vehicle, not the sponsor, pay this deed's signing costs? */
export function vehicleSigns(s: GameState, h: Holding | undefined): boolean {
  return purseOf(s, h) === "fund";
}

/** What the vehicle can put into an existing investment today: its cash and its uncalled commitments. */
export function vehiclePurse(s: GameState): number {
  return s.fund && !s.fund.settled ? Math.max(0, s.fund.cash) + Math.max(0, s.fund.uncalled) : 0;
}

/** The reserve a signing on this letter's deed is tested against, and whose it is. */
export function signingReserve(s: GameState, loi: LOI): { reserve: number; whose: string } {
  return vehicleSigns(s, s.holdings[loi.bbl])
    ? { reserve: fundReserve(s), whose: "the fund's" }
    : { reserve: agentCashReserve(s), whose: "the treasury" };
}

/**
 * PLAYER-EQUIVALENT PLAN — the sheet a patient principal would post: sign
 * nothing under 95% of market net effective, and hold that for eighteen
 * months of vacancy before meeting the street. Authority is unbounded so the
 * desk-vs-principal residual is fees, not a dollar clamp.
 */
export const PLAYER_EQUIVALENT_ROW: PlanRow = { targetNePct: 0.95, patienceM: 18 };

export function playerEquivalentPlan(): LeasingPlan {
  const row = { ...PLAYER_EQUIVALENT_ROW };
  return {
    sheet: { office: row, retail: row, industrial: row },
    authority: 1e15,
  };
}

export const COMMERCIAL_PLAN_USES: BuiltClass[] = ["office", "retail", "industrial"];

/**
 * THE DEFAULT BRIEF, for a desk with no sheet and no record to read: sign
 * within eight points of market net effective and hold it a year before
 * meeting the street. Shape choice, not calibration — it is the ordinary
 * brief a landlord gives an agent who has not been told otherwise, and it is
 * used only when the principal has signed nothing to learn from
 * (`seedPlanFromRecord`).
 */
export const STARTER_PLAN_ROW: PlanRow = { targetNePct: 0.92, patienceM: 12 };

export function starterPlan(row: PlanRow = STARTER_PLAN_ROW): LeasingPlan {
  const sheet: LeasingPlan["sheet"] = {};
  for (const u of COMMERCIAL_PLAN_USES) sheet[u] = { ...row };
  return { sheet, authority: 1e15, seededFrom: "default" };
}

/** How far back the principal's own signings are read, and how many it takes. */
const SEED_LOOKBACK_M = 24;
const SEED_MIN_DEALS = 3;

/**
 * WRITE THE DESK'S SHEET FROM WHAT THE PRINCIPAL HAS BEEN SIGNING.
 *
 * Handing a desk the pen used to hand it the old default mandate — quote 90%,
 * floor 82% — silently. A principal who had been signing at 97% and
 * countering to 102% cut their own rents five to fifteen points the day they
 * hired help, and nothing said so (PLAYTHROUGH_2026-10-06.md). A broker
 * taking over a building asks what the owner has been doing; so does this.
 * Per asset type, the median net effective of the principal's own signings
 * over two years, with three deals the least that says "this is my number".
 * Types with no record keep the default brief.
 */
export function seedPlanFromRecord(s: GameState): LeasingPlan {
  const plan = starterPlan();
  const recent = (s.principalSigned ?? []).filter((x) => s.month - x.m <= SEED_LOOKBACK_M);
  let used = 0;
  for (const u of COMMERCIAL_PLAN_USES) {
    const nes = recent.filter((x) => x.use === u).map((x) => x.ne).sort((a, b) => a - b);
    if (nes.length < SEED_MIN_DEALS) continue;
    const med = nes[Math.floor(nes.length / 2)];
    plan.sheet[u] = { ...STARTER_PLAN_ROW, targetNePct: Math.round(clamp(med, 0.6, 1.2) * 100) / 100 };
    used += nes.length;
  }
  if (used) plan.seededFrom = { m: s.month, deals: used };
  return plan;
}

/** Remember a lease the principal signed, for `seedPlanFromRecord`. */
export function notePrincipalSigned(s: GameState, use: BuiltClass, ne: number) {
  if (!Number.isFinite(ne)) return;
  s.principalSigned = [...(s.principalSigned ?? []), { m: s.month, use, ne }]
    .filter((x) => s.month - x.m <= SEED_LOOKBACK_M)
    .slice(-60);
}

/**
 * Attach a plan when a desk holds the pen and the save has none — written
 * from the principal's own record where there is one.
 * No desk → no plan; letters land on the player as today.
 */
export function ensureLeasingPlan(s: GameState): LeasingPlan | undefined {
  if (s.leasingPlan) return s.leasingPlan;
  if (!deskHoldsPen(s)) return undefined;
  s.leasingPlan = seedPlanFromRecord(s);
  return s.leasingPlan;
}

/** A posted plan is executing — desk holds the pen and a sheet exists. */
export function planIsLive(s: GameState): boolean {
  return !!(s.leasingPlan && deskHoldsPen(s));
}

export function emptyDeskDigest(startM: number): DeskDigest {
  return {
    startM, signed: 0, signedNeSum: 0, walked: 0, declined: 0, referred: 0,
    vacMonths: 0, capitalOut: 0, sheetQuoteSum: 0, sheetQuoteN: 0,
  };
}

export function rollDeskDigest(s: GameState): void {
  const cur = s.deskDigest;
  if (!cur) {
    s.deskDigest = emptyDeskDigest(s.month);
    return;
  }
  if (s.month > 0 && s.month % 3 === 0 && cur.startM < s.month) {
    s.deskDigestPrev = cur;
    s.deskDigest = emptyDeskDigest(s.month);
  }
}

function digestOf(s: GameState): DeskDigest {
  if (!s.deskDigest || s.deskDigest.startM > s.month) s.deskDigest = emptyDeskDigest(s.month);
  return s.deskDigest;
}

export function patchPlanRow(
  s: GameState,
  key: BuiltClass | { bbl: string },
  patch: Partial<PlanRow>,
): void {
  const plan = ensureLeasingPlan(s) ?? (s.leasingPlan = seedPlanFromRecord(s));
  if (typeof key === "string") {
    const row = plan.sheet[key] ?? { ...STARTER_PLAN_ROW };
    plan.sheet[key] = { ...row, ...patch };
    return;
  }
  const use = "office" as BuiltClass;
  const fallback = plan.sheet.byBbl?.[key.bbl] ?? plan.sheet[use] ?? plan.sheet.office
    ?? { ...STARTER_PLAN_ROW };
  plan.sheet.byBbl = { ...(plan.sheet.byBbl ?? {}), [key.bbl]: { ...fallback, ...patch } };
}

/**
 * THE QUARTER'S LEASING REVIEW — the decision that replaces a hundred letters.
 *
 * A head of leasing does not re-price every letter; they look at the quarter
 * and move the number. For each asset type the firm holds, the sheet's
 * number against what the street is signing (`marketClearingPct`) and what
 * the quarter cost in empty months (the digest). Suggested only where they
 * are three points or more apart: over the street with space sitting is
 * buying vacancy with that gap; under it is leaving rent on the table.
 * Pure; the docket shows it with an Apply.
 */
export function sheetReview(s: GameState, parcels: ParcelTable): {
  use: BuiltClass; target: number; street: number; suggest: number;
}[] {
  const plan = s.leasingPlan;
  if (!plan) return [];
  const held = new Set<BuiltClass>();
  for (const h of Object.values(s.holdings)) {
    const rec = resolveRec(parcels, s, h.bbl);
    if (!rec || h.groundLeased || !(rec.bldgArea > 0)) continue;
    for (const u of leasableUses(rec)) if (COMMERCIAL_PLAN_USES.includes(u)) held.add(u);
  }
  const d = s.deskDigestPrev;
  const out: { use: BuiltClass; target: number; street: number; suggest: number }[] = [];
  for (const u of held) {
    const row = plan.sheet[u];
    if (!row) continue;
    const street = marketClearingPct(s, u);
    const gap = row.targetNePct - street;
    if (gap >= 0.03 && (d?.vacMonths ?? 0) > 0) out.push({ use: u, target: row.targetNePct, street, suggest: Math.round(street * 100) / 100 });
    else if (gap <= -0.03) out.push({ use: u, target: row.targetNePct, street, suggest: Math.round(street * 100) / 100 });
  }
  return out;
}

/** Sheet-wide options: the line the desk may draw, and who picks tour winners. */
export function patchPlanOptions(
  s: GameState, patch: Partial<Pick<LeasingPlan, "lineForFitOut" | "tourRule" | "reliefRule">>,
): void {
  const plan = ensureLeasingPlan(s) ?? (s.leasingPlan = seedPlanFromRecord(s));
  Object.assign(plan, patch);
  if (!(plan.lineForFitOut! > 0)) delete plan.lineForFitOut;
  if (plan.tourRule !== "mine") delete plan.tourRule;
  if ("reliefRule" in patch && !patch.reliefRule) delete plan.reliefRule;
}

/** "I sign here" — pin or unpin a building to the principal's pen. */
export function setPrincipalSigns(s: GameState, bbl: string, on: boolean): void {
  const h = s.holdings[bbl];
  if (!h) return;
  if (on) h.principalSigns = true; else delete h.principalSigns;
  // Letters a desk had already referred stay referred; letters it had not
  // touched are the principal's now (loiNeedsPrincipal reads the pin).
}

export function setPlanAuthority(s: GameState, authority: number): void {
  const plan = ensureLeasingPlan(s) ?? (s.leasingPlan = seedPlanFromRecord(s));
  plan.authority = Math.max(0, authority);
}

/** Referred / docketed letters the principal still owns under a live plan. */
export function leaseDocketLois(s: GameState): LOI[] {
  if (!planIsLive(s)) return [];
  return s.lois.filter((l) => l.referred || !!l.docketReason);
}

export function planRowFor(plan: LeasingPlan, loi: LOI): PlanRow | undefined {
  const byBbl = plan.sheet.byBbl?.[loi.bbl];
  if (byBbl) return byBbl;
  const use = loi.use ?? "office";
  return plan.sheet[use] ?? plan.sheet.office;
}

/**
 * WHAT THE STREET IS SIGNING, as a share of asking: the effective/face index
 * for the class, which the market tick keeps (concessions widen it in a glut
 * and close it in a squeeze). After the sheet's patience runs out this is
 * where the desk meets the market. One quantity the Economy tab and the
 * appraisals already read — not a second opinion about the market.
 */
export function marketClearingPct(s: GameState, use: BuiltClass | undefined): number {
  const u = (use ?? "office") as keyof NonNullable<GameState["econ"]["rentIdx"]>;
  const face = s.econ.rentIdx?.[u] ?? 0;
  const eff = s.econ.effRentIdx?.[u] ?? face;
  return face > 0 ? clamp(eff / face, 0.5, 1) : 1;
}

/**
 * THE SHEET'S TWO NUMBERS FOR THIS LETTER, as shares of the letter's market:
 * what the desk ASKS and the
 * FLOOR it signs down to (the target). The ask is what the street is signing
 * or the target, whichever is higher. Once the space has been dark longer
 * than the row's patience, both meet the street (`marketClearingPct`) if the
 * street is under the target. Reads `Holding.darkMs` — no second vacancy clock.
 */
export function planTargets(
  s: GameState, loi: LOI, row: PlanRow, rec: ParcelRecord, h: Holding,
): { ask: number; floor: number; metMarket: boolean } {
  let floor = row.targetNePct;
  const blocks = h.blocks ?? blocksOf(rec, h);
  const block = loi.blockId != null ? blocks.find((b) => b.id === loi.blockId) : undefined;
  if (block?.kind === "floors" && row.bandAdj?.fullFloor) floor += row.bandAdj.fullFloor;
  else if (block?.kind === "remnant" && row.bandAdj?.remnant) floor += row.bandAdj.remnant;
  // The desk asks what the street is signing, or your number if that is
  // higher. Asking face (par) when the street is signing under it would make
  // a low number fill no faster than a high one — the tenant walks away from
  // a counter at face whatever floor the desk would have taken.
  const street = marketClearingPct(s, loi.use);
  if ((h.darkMs ?? 0) > row.patienceM) {
    // Patience spent: meet the street, and sign down to it if the number is
    // over it. A number under the street stays the floor.
    return { ask: street, floor: Math.min(floor, street), metMarket: true };
  }
  return { ask: Math.max(street, floor), floor, metMarket: false };
}

/** The face rent the desk's counter would carry, $/sf/yr — for the cards and the digest. */
export function planQuotePsf(
  s: GameState, loi: LOI, row: PlanRow, rec: ParcelRecord, h: Holding,
): number {
  const market = loiMarket(s, rec, h, loi);
  return planCounterTerms(loi, row, market, planTargets(s, loi, row, rec, h).ask, AGENT_FEE).rentPsf;
}

function planDealValue(loi: LOI, quotePsf: number): number {
  return quotePsf * loi.sf * (Math.max(12, loi.termM) / 12);
}

function holdBlocksConflict(
  s: GameState, loi: LOI, row: PlanRow, rec: ParcelRecord, h: Holding,
): boolean {
  if (!row.holdBlocks?.length) return false;
  const blocks = h.blocks ?? blocksOf(rec, h);
  const block = loi.blockId != null ? blocks.find((b) => b.id === loi.blockId) : undefined;
  if (!block) return false;
  return row.holdBlocks.some((hold) =>
    block.floorLo <= hold.floorHi
    && block.floorHi >= hold.floorLo
    && (hold.untilM == null || s.month < hold.untilM));
}

export type PlanClear = "sign" | "docket" | "decline";

/**
 * ONE CLEARING ENGINE. Desk and principal face the same gates. Does not
 * mutate the letter — the caller signs, dockets, or declines.
 *
 * What it refers is judgement, not arithmetic: an incumbent's expansion, a
 * contiguity hold, a deal over the authority, the treasury reserve. What it
 * does NOT do any more is turn a tenant away for the shape of the package —
 * a long allowance, a short term, more free months than some cap. The tenant
 * prices all of that through net effective, and so does the desk: it keeps
 * the tenant's package and asks for the rent that reaches the sheet.
 *
 * pAccept stays on `rng(s)` (world stream) inside `tenantCounterOutcome`,
 * same as the player path in `respondLOI`. Do not switch that draw to
 * `"leasing"` — it would drop a world roll and re-roll the century.
 */
export function clearAgainstPlan(
  s: GameState,
  loi: LOI,
  plan: LeasingPlan,
  ctx: { rec: ParcelRecord; h: Holding; ignoreTour?: boolean; feeRate?: number; parcels?: ParcelTable;
    /** The principal clearing their own tray: no desk authority applies. */
    principal?: boolean },
): {
  verdict: PlanClear; why?: string; quotePsf: number; row?: PlanRow;
  /** The letter as written, net effective over market. */
  neScore?: number;
  /** The row's signing floor for this letter (after patience). */
  neFloor?: number;
  /** What the desk asks, as a share of market. */
  neAsk?: number;
  /** Whether the letter as written may be signed without a counter. */
  signAsIs?: boolean;
  /** The counter the desk would put: the tenant's package, at the rent that reaches the ask. */
  counter?: CounterTerms;
} {
  const { rec, h } = ctx;
  const row = planRowFor(plan, loi);
  if (!row) return { verdict: "decline", why: "no leasing guidelines for this use", quotePsf: 0 };

  const feeRate = ctx.feeRate ?? AGENT_FEE;
  const market = loiMarket(s, rec, h, loi);
  const { ask, floor } = planTargets(s, loi, row, rec, h);
  const counter = planCounterTerms(loi, row, market, ask, feeRate);
  const quotePsf = counter.rentPsf;
  const neScore = loiMandateScore(loi, market);
  const base = { quotePsf, row, neScore, neFloor: floor, neAsk: ask };

  if (loi.kind === "expansion" && !isMustTake(loi, rec)) {
    return { verdict: "docket", why: "incumbent expansion needs owner approval", ...base };
  }
  if (
    !ctx.ignoreTour
    && loi.tourId !== undefined
    && s.lois.filter((x) => x.tourId === loi.tourId).length > 1
  ) {
    return { verdict: "docket", why: "multiple tenants are competing for the same space; you choose the winner", ...base };
  }
  if (holdBlocksConflict(s, loi, row, rec, h)) {
    return { verdict: "docket", why: "LOI breaks a contiguity hold", ...base };
  }
  if (!ctx.principal && overDeskAuthority(s, loi)) {
    return { verdict: "docket", why: authorityWhy(s, loi), ...base };
  }
  if (!ctx.principal && planDealValue(loi, quotePsf) > plan.authority + 0.5) {
    return { verdict: "docket", why: `lease value exceeds the ${money(plan.authority)} approval limit`, ...base };
  }
  if ((row.minCredit ?? 0) > 0 && loi.credit < (row.minCredit ?? 0) && !((row.minCreditSf ?? 0) > 0 && loi.sf < (row.minCreditSf ?? 0))) {
    return { verdict: "decline", why: `credit below the ${CREDIT_LABEL[row.minCredit ?? 0]} minimum`, ...base };
  }
  const signAsIs = neScore + 0.005 >= ask
    && !((row.maxCashPerDeal ?? 0) > 0 && loiSigningCash(loi, feeRate) > (row.maxCashPerDeal ?? 0) + 0.5);
  const funded = signAsIs ? loi : { ...loi, ...counter };
  if (!agentCanFund(s, funded, feeRate, ctx.parcels)) {
    return {
      verdict: "docket",
      why: `signing would leave less than ${signingReserve(s, loi).whose} ${money(signingReserve(s, loi).reserve)} reserve`
        + ((plan.lineForFitOut ?? 0) > 0 ? "" : " — allow line draws for fit-out in the leasing guidelines to auto-sign these"),
      ...base,
    };
  }
  return { verdict: "sign", ...base, signAsIs, counter: signAsIs ? undefined : counter };
}

type CounterTerms = { rentPsf: number; tiPsf: number; freeM: number; bumpPct: number; termM: number };

/** Commission + fit-out + demising for a set of terms — the cash one signing takes. */
function termsCash(loi: LOI, t: CounterTerms, feeRate: number): number {
  return loiSigningCash({ ...loi, ...t }, feeRate);
}

/**
 * THE RENT THAT REACHES A NET EFFECTIVE, with the rest of the package fixed.
 * `loiMandateScore` is monotone in rent (paid share and bump premium are both
 * positive in it), so a bisection is exact to the cent.
 */
export function rentForNe(loi: LOI, t: Omit<CounterTerms, "rentPsf">, market: number, target: number): number {
  const at = (r: number) => loiMandateScore({ ...loi, ...t, rentPsf: r }, market);
  let lo = 0, hi = Math.max(1, market) * 4;
  if (at(hi) < target) return hi;
  for (let i = 0; i < 50; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) >= target) hi = mid; else lo = mid;
  }
  return Math.ceil(hi * 100) / 100;
}

/**
 * THE DESK'S COUNTER: THE TENANT'S PACKAGE, AT THE RENT THAT REACHES THE ASK.
 *
 * Free months, fit-out, bump and term stay what the tenant asked for — they
 * are what the tenant needs, and the tenant prices them through net
 * effective anyway (`tenantCounterOutcome`), so trimming them buys no better
 * odds than asking the equivalent rent. Rent goes up to reach the ask, and
 * never down: a letter already over the ask is not countered under it.
 *
 * The one exception is cash. If the row caps what one signing may take, the
 * allowance comes down to fit and the rent carries the difference — "they
 * build it" — so a big fit-out is restructured, not refused.
 */
export function planCounterTerms(
  loi: LOI, row: PlanRow, market: number, ask: number, feeRate: number,
): CounterTerms {
  const t: CounterTerms = {
    rentPsf: loi.rentPsf,
    tiPsf: loi.tiPsf ?? 0,
    freeM: loi.freeM ?? 0,
    bumpPct: bumpOf(loi),
    termM: loi.termM,
  };
  const solve = () => { t.rentPsf = +Math.max(loi.rentPsf, rentForNe(loi, t, market, ask)).toFixed(2); };
  solve();
  const cap = row.maxCashPerDeal ?? 0;
  if (cap > 0 && loi.sf > 0) {
    for (let i = 0; i < 4 && termsCash(loi, t, feeRate) > cap + 0.5 && t.tiPsf > 0; i++) {
      const over = termsCash(loi, t, feeRate) - cap;
      t.tiPsf = Math.max(0, Math.floor(t.tiPsf - over / loi.sf - 0.5));
      solve();
    }
  }
  return t;
}

/** The signing floor a row carries, before patience. */
export function neFloorOf(row: PlanRow): number {
  return row.targetNePct;
}
/** The landlord's net effective a set of terms would net, as a share of market. */
export function neScoreAt(loi: LOI, terms: Partial<CounterTerms>, market: number): number {
  return loiMandateScore({
    ...loi,
    rentPsf: terms.rentPsf ?? loi.rentPsf,
    tiPsf: terms.tiPsf ?? loi.tiPsf,
    freeM: terms.freeM ?? loi.freeM,
    bumpPct: terms.bumpPct ?? loi.bumpPct,
    termM: terms.termM ?? loi.termM,
  }, market);
}

/**
 * WHO HOLDS THE PEN ON THIS PASS. The clearing engine is one engine whoever
 * runs it; when the principal runs it over their own tray
 * (`clearTrayAgainstPlan`) an exception is not "referred" — it simply stays
 * on their desk with the reason — and the desk's monthly scorecard is not
 * touched, because no desk acted.
 */
export const PRINCIPAL_PEN = "You";
const deskTally = (s: GameState, who: string, key: Parameters<typeof bumpDeskMonth>[1]) => {
  if (who !== PRINCIPAL_PEN) bumpDeskMonth(s, key);
};

function planDocketLoi(
  s: GameState, loi: LOI, rec: { address?: string }, why: string, who: string,
) {
  loi.docketReason = why;
  if (who === PRINCIPAL_PEN) return;
  digestOf(s).referred += 1;
  agentReferLoi(s, loi, rec, why, who);
}

function planDeclineLoi(
  s: GameState, loi: LOI, rec: { address?: string }, who: string,
) {
  deskTally(s, who, "passed");
  digestOf(s).declined += 1;
  s.lois = s.lois.filter((l) => l.id !== loi.id);
  s.news.unshift({
    q: s.month, kind: "info",
    text: who === PRINCIPAL_PEN
      ? `You passed on ${loi.name} at ${rec.address} — below your terms.`
      : `${who} declined ${loi.name} at ${rec.address} — below the leasing guidelines.`,
  });
}

function planTrySign(
  s: GameState, rec: ParcelRecord, h: Holding, loi: LOI, feeRate: number, who: string, parcels?: ParcelTable,
): boolean {
  if (!agentCanFund(s, loi, feeRate, parcels)) {
    planDocketLoi(s, loi, rec,
      `signing needs ${money(loiSigningCost(loi, feeRate))} against ${signingReserve(s, loi).whose} ${money(signingReserve(s, loi).reserve)} reserve`,
      who);
    return false;
  }
  delete (s as GameState & { _signFailed?: string })._signFailed;
  // The line the mandate authorised, drawn only for what the cheque needs
  // to keep the treasury reserve whole — never more.
  if (parcels && !vehicleSigns(s, h)) {
    const need = loiSigningCash(loi, feeRate) + agentCashReserve(s) - s.cash;
    const draw = Math.min(Math.max(0, Math.ceil(need)), lineDeskMayDraw(s, parcels));
    if (draw > 0) drawLineInPlace(s, parcels, draw);
  }
  const before = h.tenants.length;
  // Scored against the market the letter was decided on — signLoi restarts
  // the vacancy clock, which lifts the stale-space markdown off the ask.
  const marketAtDecision = loiMarket(s, rec, h, loi);
  const sheetAskAtDecision = s.leasingPlan ? (() => {
    const row = planRowFor(s.leasingPlan!, loi);
    return row ? planTargets(s, loi, row, rec, h).ask : undefined;
  })() : undefined;
  signLoi(s, rec, h, loi, feeRate);
  const failed = (s as GameState & { _signFailed?: string })._signFailed
    || (loi.kind === "new" && h.tenants.length <= before);
  delete (s as GameState & { _signFailed?: string })._signFailed;
  if (failed) {
    planDocketLoi(s, loi, rec, "the desk tried to sign and could not demise the space", who);
    return false;
  }
  deskTally(s, who, "signed");
  {
    const d = digestOf(s);
    d.signed += 1;
    d.signedNeSum += loiMandateScore(loi, marketAtDecision);
    if (who === PRINCIPAL_PEN && loi.kind === "new") notePrincipalSigned(s, (loi.use ?? rec.class) as BuiltClass, loiMandateScore(loi, marketAtDecision));
    if (sheetAskAtDecision !== undefined) {
      d.sheetQuoteSum += sheetAskAtDecision;
      d.sheetQuoteN += 1;
    }
    d.capitalOut += loiSigningCost(loi, feeRate) + Math.max(0, Math.round(loi.demiseCost ?? 0));
  }
  s.lois = s.lois.filter((l) => l.id !== loi.id);
  return true;
}

/**
 * Counter to the sheet through the same tenant reaction the player uses,
 * then sign / docket / decline from the outcome.
 */
function executePlanLetter(
  s: GameState, rec: ParcelRecord, h: Holding, loi: LOI,
  plan: LeasingPlan, feeRate: number, who: string,
  ignoreTour?: boolean, parcels?: ParcelTable,
): void {
  const cleared = clearAgainstPlan(s, loi, plan, { rec, h, feeRate, ignoreTour, parcels, principal: who === PRINCIPAL_PEN });
  if (cleared.verdict === "decline") {
    planDeclineLoi(s, loi, rec, who);
    return;
  }
  if (cleared.verdict === "docket" || !cleared.row) {
    planDocketLoi(s, loi, rec, cleared.why ?? "outside the leasing guidelines", who);
    return;
  }
  if (cleared.signAsIs || !cleared.counter) {
    planTrySign(s, rec, h, loi, feeRate, who, parcels);
    return;
  }
  deskTally(s, who, "countered");
  const outcome = tenantCounterOutcome(s, rec, h, loi, cleared.counter);
  if (outcome === "took") {
    planTrySign(s, rec, h, loi, feeRate, who, parcels);
    if (!s.lois.some((l) => l.id === loi.id)) {
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `${who} countered ${loi.name} at ${rec.address} at guideline rent ($${loi.rentPsf.toFixed(2)}/sf); they took it.`,
      });
    }
    return;
  }
  if (outcome === "walked") {
    deskTally(s, who, "walked");
    digestOf(s).walked += 1;
    s.lois = s.lois.filter((l) => l.id !== loi.id);
    s.news.unshift({
      q: s.month, kind: "info",
      text: `${who} held guideline rent at ${rec.address}; ${loi.name} walked.`,
    });
    return;
  }
  // Tenant's final: take it at or above the floor; otherwise it cannot reach
  // the sheet. Docketing every counter-back would hand the book back to the
  // principal and recreate the old referral desk.
  const market = loiMarket(s, rec, h, loi);
  const score = loiMandateScore(loi, market);
  const floor = cleared.neFloor ?? neFloorOf(cleared.row);
  if (score + 0.005 >= floor && agentCanFund(s, loi, feeRate, parcels)) {
    if (planTrySign(s, rec, h, loi, feeRate, who, parcels)) {
      s.news.unshift({
        q: s.month, kind: "deal",
        text: `${who} took ${loi.name}'s final at ${rec.address}: $${loi.rentPsf.toFixed(2)}/sf `
          + `(${(score * 100).toFixed(0)}% of market net effective; floor ${(floor * 100).toFixed(0)}%).`,
      });
    }
    return;
  }
  if (who === PRINCIPAL_PEN) {
    // Your own pass: a final under your number is still a final you may
    // take — it stays on your desk, with what it nets, rather than vanishing.
    loi.docketReason = `final offer nets ${(score * 100).toFixed(0)}% of market, under your ${(floor * 100).toFixed(0)}% floor; accept or pass`;
    return;
  }
  planDeclineLoi(s, loi, rec, who);
}

/** One letter in the principal's tray, as the sheet reads it — for the preview. */
export interface TrayRow {
  loi: LOI;
  /** "sign" as written · "counter" to the sheet · "yours" an exception that stays · "pass" cannot reach it */
  pile: "sign" | "counter" | "yours" | "pass";
  why?: string;
  counter?: { rentPsf: number; tiPsf: number; freeM: number; bumpPct: number; termM: number };
  neScore?: number;
  neFloor?: number;
}

/** The fee the principal pays on their own signing: an exclusive's, else the in-house 4%/2%. */
function principalFee(h: Holding | undefined, loi: LOI): number {
  return exclusiveFeeRate(h) ?? (loi.kind === "new" ? 0.04 : 0.02);
}

/**
 * The sheet the principal's own terms are read from: the posted one, else
 * the default brief. NOT the principal's record — terms read from your own
 * tray passes would feed back into themselves and ratchet with the street.
 * The record briefs a desk once, when it takes the pen; your number is
 * whatever you post.
 */
export function principalPlan(s: GameState): LeasingPlan {
  return s.leasingPlan ?? starterPlan();
}

/**
 * WHAT "CLEAR THE TRAY" WOULD DO, without doing it. Every letter that needs
 * the principal, read against their own terms by the one clearing engine.
 * A competing tour is read the way the sheet's tour rule reads it. Pure.
 */
export function previewTray(s: GameState, parcels: ParcelTable): TrayRow[] {
  const plan = principalPlan(s);
  const out: TrayRow[] = [];
  const mine = s.lois.filter((l) => loiNeedsPrincipal(s, l) && !s.holdings[l.bbl]?.groundLeased);
  const tours = new Map<number, LOI[]>();
  for (const l of mine) if (l.tourId !== undefined) tours.set(l.tourId, [...(tours.get(l.tourId) ?? []), l]);
  for (const l of mine) {
    const h = s.holdings[l.bbl];
    const rec = resolveRec(parcels, s, l.bbl);
    if (!h || !rec) continue;
    if (l.stage === "countered") {
      const market = loiMarket(s, rec, h, l);
      const row = planRowFor(plan, l);
      const sc = loiMandateScore(l, market);
      const fl = row ? planTargets(s, l, row, rec, h).floor : 1;
      out.push({ loi: l, pile: sc + 0.005 >= fl ? "sign" : "yours", why: sc + 0.005 >= fl ? undefined : "final offer below your floor", neScore: sc, neFloor: fl });
      continue;
    }
    const party = l.tourId !== undefined ? tours.get(l.tourId) ?? [] : [];
    if (party.length > 1) {
      const ranked = party.map((x) => ({ x, ne: loiMandateScore(x, loiMarket(s, rec, h, x)) })).sort((a, b) => b.ne - a.ne);
      const deadHeat = ranked[0].ne - ranked[1].ne < 0.02 && ranked[0].x.credit !== ranked[1].x.credit;
      if (plan.tourRule === "mine" || deadHeat) {
        out.push({ loi: l, pile: "yours", why: "competing tenants — you choose" });
        continue;
      }
      if (ranked[0].x.id !== l.id) {
        out.push({ loi: l, pile: "pass", why: `loses the space to ${ranked[0].x.name}` });
        continue;
      }
    }
    const c = clearAgainstPlan(s, l, plan, { rec, h, feeRate: principalFee(h, l), ignoreTour: true, parcels, principal: true });
    out.push({
      loi: l,
      pile: c.verdict === "decline" ? "pass" : c.verdict === "docket" ? "yours" : c.signAsIs ? "sign" : "counter",
      why: c.why, counter: c.counter, neScore: c.neScore, neFloor: c.neFloor,
    });
  }
  return out;
}

/**
 * CLEAR THE TRAY AGAINST MY TERMS — the principal's own pen, in one pass.
 *
 * Every letter waiting on the principal is run through the same clearing
 * engine a desk runs, at the principal's own 4%/2% (or the exclusive's rate),
 * with the same tenant reactions (`tenantCounterOutcome`, the draw the Accept
 * and Counter buttons make). What clears is signed or countered; a tenant's
 * counter-back that meets the number is taken; everything else stays on the
 * desk with its reason. Nothing here is a new economic rule — it is the
 * Accept / Counter / Pass a principal would have clicked, letter by letter,
 * against a number they wrote down once. `skip` holds letters the player
 * unticked in the preview.
 */
export function clearTrayAgainstPlan(
  s0: GameState, parcels: ParcelTable, skip: number[] = [],
): { s: GameState; signed: number; countered: number; walked: number; passed: number; left: number } {
  const s = cloneState(s0);
  const plan = principalPlan(s);
  const preview = previewTray(s, parcels);
  const before = { signed: digestOf(s).signed, walked: digestOf(s).walked, declined: digestOf(s).declined };
  let countered = 0;
  const lostTour = new Set<number>();
  for (const row of preview) {
    if (skip.includes(row.loi.id)) continue;
    const loi = s.lois.find((l) => l.id === row.loi.id);
    if (!loi || lostTour.has(loi.id)) continue;
    const h = s.holdings[loi.bbl];
    const rec = resolveRec(parcels, s, loi.bbl);
    if (!h || !rec) continue;
    if (row.pile === "yours") { loi.docketReason = row.why ?? loi.docketReason; continue; }
    if (row.pile === "pass") {
      // A tour loser goes when the winner signs (below); a letter that cannot
      // reach the number is passed now.
      if (/loses the space/.test(row.why ?? "")) continue;
      planDeclineLoi(s, loi, rec, PRINCIPAL_PEN);
      continue;
    }
    if (loi.stage === "countered") {
      planTrySign(s, rec, h, loi, principalFee(h, loi), PRINCIPAL_PEN, parcels);
    } else {
      if (row.pile === "counter") countered++;
      executePlanLetter(s, rec, h, loi, plan, principalFee(h, loi), PRINCIPAL_PEN, true, parcels);
    }
    // Signed on a tour: the others lost the space.
    if (!s.lois.some((l) => l.id === loi.id) && loi.tourId !== undefined
      && h.tenants.some((t) => t.name === loi.name && t.startM === s.month)) {
      const others = s.lois.filter((l) => l.tourId === loi.tourId && l.id !== loi.id);
      for (const o of others) lostTour.add(o.id);
      s.lois = s.lois.filter((l) => !(l.tourId === loi.tourId && l.id !== loi.id));
    }
  }
  const d = digestOf(s);
  return {
    s,
    signed: d.signed - before.signed,
    countered,
    walked: d.walked - before.walked,
    passed: d.declined - before.declined,
    left: s.lois.filter((l) => loiNeedsPrincipal(s, l)).length,
  };
}

function planCoverOf(
  s: GameState, bbl: string, loi: LOI, onlyDelegated: boolean,
): { kind: "agent" | "exclusive"; who: string } | null {
  if (s.holdings[bbl]?.principalSigns) return null;
  // auto-lease answers its own building's letters (autoLeaseDesk)
  if (s.holdings[bbl]?.autoLease) return null;
  if (!onlyDelegated && s.agent) return { kind: "agent", who: "Your agent" };
  const c = deskCoverage(s, bbl);
  if (c) return c;
  if (s.renewalMgmt && loi.kind === "renewal") return { kind: "exclusive", who: "Management" };
  return null;
}

/**
 * Execute the posted plan on every letter a desk covers. Multi-party tours
 * docket as a group — the principal picks. Renewal management folds in via `planCoverOf` (a cover, not a second engine).
 */
function runPlanDesk(
  s: GameState, parcels: ParcelTable, opts?: { onlyDelegated?: boolean },
) {
  const plan = s.leasingPlan;
  if (!plan) return;
  const onlyDelegated = !!opts?.onlyDelegated;

  const tourIds = [...new Set(
    s.lois.filter((l) => !l.referred && l.tourId !== undefined).map((l) => l.tourId!),
  )];
  for (const tid of tourIds) {
    const party = s.lois.filter((l) => l.tourId === tid && !l.referred);
    if (party.length <= 1) continue;
    const cover = planCoverOf(s, party[0].bbl, party[0], onlyDelegated);
    if (!cover) continue;
    const h = s.holdings[party[0].bbl];
    const rec = resolveRec(parcels, s, party[0].bbl);
    if (!h || !rec) continue;
    // WHO GETS THE SPACE. Competing tours were 46% of everything a desk
    // referred in the fifty-year playthrough, and almost all of them had an
    // obvious answer: the letter that nets more. The desk takes that one. A
    // genuine dead heat — within two points of each other and on different
    // covenants, i.e. rent against credit — is judgement, and stays yours,
    // as does every tour if the sheet says "mine".
    const ranked = party
      .map((l) => ({ l, ne: loiMandateScore(l, loiMarket(s, rec, h, l)) }))
      .sort((a, b) => b.ne - a.ne);
    const deadHeat = ranked[0].ne - ranked[1].ne < 0.02 && ranked[0].l.credit !== ranked[1].l.credit;
    if (plan.tourRule === "mine" || deadHeat) {
      const why = plan.tourRule === "mine"
        ? "multiple tenants are competing for the same space; you choose the winner"
        : `two tenants want the same space within two points of each other — ${CREDIT_LABEL[ranked[0].l.credit]} credit at `
          + `${(ranked[0].ne * 100).toFixed(0)}% against ${CREDIT_LABEL[ranked[1].l.credit]} at ${(ranked[1].ne * 100).toFixed(0)}%; you choose`;
      for (const { l } of ranked) planDocketLoi(s, l, rec, why, cover.who);
      continue;
    }
    const best = ranked[0].l;
    const signedBefore = digestOf(s).signed;
    const feeRate = cover.kind === "exclusive" && best.kind === "renewal"
      ? RENEWAL_SELF_FEE + RENEWAL_MGMT_FEE
      : deskFee(cover.kind, best);
    executePlanLetter(s, rec, h, best, plan, feeRate, cover.who, true, parcels);
    if (digestOf(s).signed > signedBefore) {
      // The space is let; the others lost it.
      const lost = ranked.slice(1).map((x) => x.l.id);
      s.lois = s.lois.filter((l) => !lost.includes(l.id));
      s.news.unshift({
        q: s.month, kind: "info",
        text: `${cover.who} chose ${best.name} at ${rec.address} over ${ranked.slice(1).map((x) => x.l.name).join(" and ")} on net effective rent.`,
      });
    }
  }

  for (const loi of [...s.lois]) {
    if (loi.referred) continue;
    if (
      loi.tourId !== undefined
      && s.lois.filter((x) => x.tourId === loi.tourId).length > 1
    ) continue;
    const cover = planCoverOf(s, loi.bbl, loi, onlyDelegated);
    if (!cover) continue;
    const h = s.holdings[loi.bbl];
    const rec = resolveRec(parcels, s, loi.bbl);
    if (!h || !rec) continue;
    const feeRate = cover.kind === "exclusive" && loi.kind === "renewal"
      ? RENEWAL_SELF_FEE + RENEWAL_MGMT_FEE
      : deskFee(cover.kind, loi);
    executePlanLetter(s, rec, h, loi, plan, feeRate, cover.who, false, parcels);
  }
}

/**
 * Who holds the pen on this deed.
 *
 * Two covers, one model:
 *   1. You (null) — default. Every letter is yours.
 *   2. Firm agent — only after an explicit hire (`agent`)
 *
 * A listing exclusive (`Holding.broker`) works the phones and takes 6% of
 * what you sign. It does not negotiate or sign. Owning a lot of feet, or
 * putting the house on the file, does not take the pen.
 */
export function deskCoverage(
  s: GameState, _bbl: string,
): { kind: "agent" | "exclusive"; who: string } | null {
  if (s.agent) return { kind: "agent", who: "Your agent" };
  return null;
}

function deskFee(_kind: "agent" | "exclusive", _loi?: LOI): number {
  return AGENT_FEE;
}

/**
 * Tenant reaction to a counter — same math as the player path in respondLOI.
 * Does not sign. Mutates `loi` to the asked terms (and to their final
 * counter-back when that is the outcome).
 */
function tenantCounterOutcome(
  s: GameState, rec: ParcelRecord, h: Holding, loi: LOI,
  ask: { rentPsf: number; tiPsf: number; freeM: number; bumpPct: number; termM?: number },
): "took" | "walked" | "countered" {
  if (loi.openRentPsf === undefined) loi.openRentPsf = loi.rentPsf;
  if (loi.openTiPsf === undefined) loi.openTiPsf = loi.tiPsf;
  if (loi.openFreeM === undefined) loi.openFreeM = loi.freeM;
  if (loi.openBumpPct === undefined) loi.openBumpPct = bumpOf(loi);
  if (loi.openTermM === undefined) loi.openTermM = loi.termM;
  const openTi = loi.openTiPsf;
  const openFree = loi.openFreeM;
  const openBump = loi.openBumpPct;
  const openTerm = loi.openTermM;
  const openedAt = loi.openRentPsf;
  const askRent = ask.rentPsf;
  const askTi = ask.tiPsf;
  const askFree = ask.freeM;
  const askBump = ask.bumpPct;
  const askTerm = ask.termM !== undefined ? Math.max(12, Math.round(ask.termM)) : loi.termM;
  const market = managedRentPsfYr(rec, s.econ, h, loi.use);
  // Priced on the COUNTERED term, through the one function that answers "what
  // is the tenant deciding on" — the allowance amortises over the term the
  // paper would actually run for, not the one they walked in with.
  const view: LOI = { ...loi, termM: askTerm };
  const neAsk = netEffectivePsf(view, askRent, askTi, askFree, askBump);
  const neOpen = netEffectivePsf({ ...loi, termM: openTerm }, openedAt, openTi, openFree, openBump);
  const ans = tenantAnswer(loi, neOpen, neAsk, false, -termIndifferenceShift(loi, askTerm) * market);
  loi.countered = true;
  loi.askedRentPsf = askRent;
  loi.askedTiPsf = askTi;
  loi.askedFreeM = askFree;
  loi.askedBumpPct = askBump;
  loi.askedTermM = askTerm;
  loi.rentPsf = askRent;
  loi.tiPsf = askTi;
  loi.freeM = askFree;
  loi.bumpPct = askBump;
  // Writing the term onto the letter IS the plumbing: signLoi reads l.termM for
  // the tenant's end month and leaseCosts reads it for the commission.
  loi.termM = askTerm;
  if (ans.outcome === "took") return "took";
  if (ans.outcome === "walked") {
    loi.rentPsf = openedAt;
    loi.tiPsf = openTi;
    loi.freeM = openFree;
    loi.bumpPct = openBump;
    loi.termM = openTerm;
    return "walked";
  }
  counterBack(loi, ans.target!, { rentPsf: askRent, tiPsf: askTi, freeM: askFree, bumpPct: askBump, termM: askTerm });
  return "countered";
}

/**
 * THE TENANT'S ONE COUNTER-BACK, at the net effective `tenantAnswer` chose:
 * the allowance, free months, bump and term split down the middle of the two
 * positions (whole dollars, months, quarter points and years; the term only
 * when it was on the table), and the face rent that brings those terms to the
 * target (`rentForNE`) — never over what you asked (a smaller allowance than
 * it opened with can take the rent under its opener: the same net effective).
 * It was a die on the market rent.
 */
function counterBack(loi: LOI, target: number, ask: { rentPsf: number; tiPsf: number; freeM: number; bumpPct: number; termM: number }) {
  const openTerm = loi.openTermM ?? loi.termM;
  loi.stage = "countered";
  loi.counterTiPsf = Math.round((ask.tiPsf + (loi.openTiPsf ?? ask.tiPsf)) / 2);
  loi.counterFreeM = Math.round((ask.freeM + (loi.openFreeM ?? ask.freeM)) / 2);
  loi.counterBumpPct = Math.round(((ask.bumpPct + (loi.openBumpPct ?? ask.bumpPct)) / 2) * 4) / 4;
  loi.termM = ask.termM !== openTerm ? 12 * Math.max(1, Math.round((ask.termM + openTerm) / 24)) : ask.termM;
  const r = rentForNE(loi, target, loi.counterTiPsf, loi.counterFreeM, loi.counterBumpPct);
  const open = loi.openRentPsf ?? ask.rentPsf;
  loi.counterRentPsf = +Math.min(ask.rentPsf, Math.max(0, Number.isFinite(r) ? r : open)).toFixed(2);
  loi.rentPsf = loi.counterRentPsf;
  loi.tiPsf = loi.counterTiPsf;
  loi.freeM = loi.counterFreeM;
  loi.bumpPct = loi.counterBumpPct;
}

/** Why a letter came back untouched — the authority limit, in the player's own numbers. */
function authorityWhy(s: GameState, l: LOI): string {
  return s.signOwnAll
    ? "you sign every LOI yourself"
    : `${Math.round(l.sf).toLocaleString()} sf is over the `
      + `${Math.round(s.deskMaxSf ?? 0).toLocaleString()} sf agent signing limit`;
}

function agentReferLoi(
  s: GameState, loi: LOI, rec: { address?: string }, why: string, who = "Your agent",
) {
  bumpDeskMonth(s, "referred");
  loi.referred = true;
  s.news.unshift({
    q: s.month, kind: "warn",
    text: `${who} referred ${loi.name} at ${rec.address} back to you — ${why}.`,
  });
}

/**
 * Work live letters under the player's mandate. Exported so hiring the desk
 * clears the open pile immediately — waiting until next month left every
 * existing LOI still popping.
 *
 * `onlyDelegated`: skip the firm agent and run only the narrower covers
 * (renewal management). A listing exclusive is not a cover — they work the
 * phones.
 */
export function runLeasingAgent(
  s: GameState, parcels: ParcelTable, opts?: { onlyDelegated?: boolean },
) {
  if (ensureLeasingPlan(s)) runPlanDesk(s, parcels, opts);
}

/**
 * Clear live letters under whoever currently holds the pen — hire path.
 * Same logic as the end of tickLeasing, so flipping agent / renewal
 * management does not leave a month of popups on the open pile. Listing a
 * building exclusively does not clear the pile.
 */
export function workLeasingDesk(s: GameState, parcels: ParcelTable) {
  if (ensureLeasingPlan(s)) runPlanDesk(s, parcels);
}

/**
 * PROPERTY MANAGEMENT SIGNS THE RENEWALS — see GameState.renewalMgmt.
 *
 * Only `kind: "renewal"`. A new-lease letter still lands on the player's desk,
 * because that is the decision worth having.
 *
 * WHAT IT COSTS, AND THE REASON THAT IS NOT ZERO. This handed the mandate over
 * at `loiSigningCost(loi)` — the plain in-house rate — and the comment that
 * used to be here said so approvingly: "at whatever leaseCosts already charges
 * for one, which is 2%." So did the button in the UI: "the same 2% a renewal
 * has always cost." Both were describing a service that was FREE. A desk that
 * signs your at-market renewals for you at no incremental cost is not a choice,
 * it is a strictly dominant one, and a dominant strategy is a thing this repo
 * has a harness looking for.
 *
 * A manager is a SECOND party and gets paid like one. The letter still carries
 * the ordinary renewal commission it has always carried, and the manager's
 * mandate is `RENEWAL_MGMT_FEE` of total lease value on top — so handing them
 * over costs exactly the 2% of lease value it says on the tin, and doing it
 * yourself still costs what it always did. Same shape as `AGENT_FEE`: an
 * exclusive that stacked six points on top of four would charge you twice for
 * one transaction, and this does not, because there are two people here.
 *
 * Renewals they cover run through the posted plan (`planCoverOf`), not a
 * second engine. A letter off the sheet still comes back to the principal.
 */
/** The manager's cut of a renewal they sign, on total lease value.
 *  [S~] Renewal commissions are commonly half the new-lease rate (apers.app,
 *  "Leasing commission structures"), i.e. ~2-3% on a 4-6% new-lease scale. */
export const RENEWAL_MGMT_FEE = 0.02;
/** What a renewal letter has always cost to sign — see leaseCosts.
 *  [S~] half the new-lease commission, as RENEWAL_MGMT_FEE. */
const RENEWAL_SELF_FEE = 0.02;
function leaseCosts(loi: LOI, feeRate?: number): { ti: number; lc: number } {
  const ti = loi.tiPsf * loi.sf;
  const rate = feeRate ?? (loi.kind === "new" ? 0.04 : 0.02);
  const lc = loi.rentPsf * loi.sf * (loi.termM / 12) * rate;
  return { ti: Math.round(ti), lc: Math.round(lc) };
}

export function loiSigningCost(loi: LOI, feeRate?: number): number {
  const { ti, lc } = leaseCosts(loi, feeRate);
  return ti + lc;
}

/**
 * THE DEPOSIT COMES IN AT THE SAME TABLE (2026-10-14). A new tenant posts its
 * security deposit when it signs (signLoi: depositFor, cash in), so the cash a
 * signing actually takes is the fit-out and commission LESS the deposit. Every
 * affordability test read the gross cheque, so a firm with little cash could
 * not sign a lease with no free rent and no TI — a lease that, after the
 * deposit, cost it almost nothing. The deposit is the one that credit posts
 * (depositMonths: one month for a name everyone knows, one and a half for an
 * ordinary covenant, two for a start-up). Renewals true up an existing
 * deposit and are not netted.
 */
export function depositAtSigning(loi: LOI): number {
  if (loi.kind !== "new") return 0;
  return Math.max(0, Math.round((loi.rentPsf * loi.sf) / 12 * depositMonths(loi.credit)));
}
/**
 * Cash one signing has to find on the day: the fit-out and the demising walls,
 * less the deposit the tenant posts at signing. The commission is not in it —
 * the broker is paid at signing if the account holds it, and otherwise is owed
 * and paid the first month the cash or the line can cover it
 * (settleLeasingPayables). So a lease with no free rent and no TI costs almost
 * nothing to sign, as it does in life.
 */
export function loiSigningCash(loi: LOI, _feeRate?: number): number {
  return Math.max(0, Math.round(leaseCosts(loi).ti) + Math.max(0, Math.round(loi.demiseCost ?? 0)) - depositAtSigning(loi));
}

/** Commissions the firm still owes its brokers, $. */
export function leasingPayablesOwed(s: GameState): number {
  return (s.leasingPayables ?? []).reduce((a, p) => a + p.amount, 0);
}

/**
 * PAY THE BROKERS WHAT THEY ARE OWED, oldest first, each in full, the first
 * month the account or the line can cover it. Booked as a leasing cost on the
 * deed it was earned on, when it is paid. A JV partner funds its share then.
 */
export function settleLeasingPayables(s: GameState, parcels: ParcelTable) {
  if (!s.leasingPayables?.length) return;
  const keep: NonNullable<GameState["leasingPayables"]> = [];
  for (const p of s.leasingPayables) {
    if (keep.length || fundableNow(s, parcels) < p.amount) { keep.push(p); continue; }
    // A commission owed on a building that has left the book was accrued onto
    // that deed at its exit (settleDeedPayablesAtExit): the cheque settles the
    // accrual and is not booked to a deed whose ledger has closed.
    if (p.accrued) { fundAndBook(s, parcels, p.amount, "leasing", { settlesAccrual: true }); continue; }
    fundAndBook(s, parcels, p.amount, "leasing", { bbl: p.bbl });
    const h = s.holdings[p.bbl];
    if (h) partnerFunds(s, h, p.amount);
  }
  if (keep.length) s.leasingPayables = keep; else delete s.leasingPayables;
}

/**
 * A BUILDING'S BROKERS ARE SETTLED WHEN THE BUILDING LEAVES THE BOOK
 * (2026-11-29). An unpaid leasing commission on a building being sold is the
 * seller's obligation, paid at the closing out of the proceeds. This waited for
 * `settleLeasingPayables`, which paid it a month or more after the deed had
 * gone and booked it to a deed whose ledger had closed: the exit's multiple and
 * IRR missed a cost of the building, and the dollars landed on no exit at all
 * (test/deedledger.mjs: "tagged to deeds after they left the book").
 *
 * Every exit calls this before the deed's ledger closes. If the account or the
 * line covers the commission — at a sale the proceeds are already in — it is
 * paid now, on the deed, with a JV partner funding its share as it would have
 * the month before. If not (a foreclosure hands the firm nothing), the firm
 * still owes its broker: an unsecured claim, paid the first month the cash or
 * the line can cover it, as any commission is. Its cost is accrued onto the
 * deed at the exit, so the exit carries it, and the cheque, when it goes,
 * settles that accrual (`accrued`) instead of reopening a closed deed.
 * `h` is the deed's holding where the caller has already taken it off the book.
 */
export function settleDeedPayablesAtExit(s: GameState, parcels: ParcelTable, bbl: string, h?: Holding) {
  if (!s.leasingPayables?.some((p) => p.bbl === bbl && !p.accrued)) return;
  const keep: NonNullable<GameState["leasingPayables"]> = [];
  for (const p of s.leasingPayables) {
    if (p.bbl !== bbl || p.accrued) { keep.push(p); continue; }
    if (fundableNow(s, parcels) >= p.amount) {
      fundAndBook(s, parcels, p.amount, "leasing", { bbl });
      const held = h ?? s.holdings[bbl];
      if (held) partnerFunds(s, held, p.amount);
      continue;
    }
    accrueToDeed(s, "leasing", p.amount, bbl);
    keep.push({ ...p, accrued: true });
  }
  if (keep.length) s.leasingPayables = keep; else delete s.leasingPayables;
}

// Put a signed lease on the rent roll. Mutates — both the player's own
// response and the agent's automatic signing come through here.
/**
 * WHAT A LANDLORD HOLDS AGAINST THE SPACE.
 *
 * One to two months of rent, and which end of that you get is a credit
 * question: a covenant everybody has heard of writes one month and argues
 * about it, an ordinary covenant a month and a half, a start-up with no
 * history two and is glad to. It is cash in and a liability on the balance
 * sheet, never income — see Tenant.deposit. A fixed schedule by credit, so
 * the deposit a letter will bring is known before it is signed.
 */
export function depositMonths(credit: Credit): number {
  return credit === 2 ? 1.0 : credit === 1 ? 1.5 : 2.0;
}
export function depositFor(_s: GameState, rentPsf: number, sf: number, credit: Credit): number {
  return Math.round((rentPsf * sf) / 12 * depositMonths(credit));
}

/**
 * THE DEPOSITS ON ONE BUILDING, handed to the buyer at the closing table.
 *
 * Deposits arrive as cash and leave as cash, and the one path that had neither
 * was a DISPOSAL: the holding disappeared, the liability with it, and the
 * money stayed in your account. Over fifty years of trading that is a slow,
 * invisible subsidy — and it was worth about three times the competent
 * player's median result before the invariant caught it.
 */
export function depositsOn(h: Holding): number {
  return h.tenants.reduce((a, t) => a + (t.deposit ?? 0), 0);
}

/** Every deposit you are sitting on. Cash you hold and do not own. */
export function depositsHeld(s: GameState): number {
  let n = 0;
  for (const h of Object.values(s.holdings)) {
    for (const t of h.tenants) n += t.deposit ?? 0;
  }
  return n;
}

export function signLoi(s: GameState, rec: ParcelRecord, h: Holding, l: LOI, feeRate?: number) {
  // THE SIGNING IS PAID FOR WHAT SIGNS, AND ONLY IF IT SIGNS. The fit-out,
  // commission and demising were charged before the space was checked, so a
  // letter that lost its suite to the other live one still cost its full TI,
  // and one clamped to the space that was left paid for the feet it was
  // written for. Each branch charges after its own check, pro rata to the
  // feet it actually leases.
  let paid = 0, signedSf = l.sf;
  const charge = (sfSigned: number) => {
    signedSf = sfSigned;
    const scale = l.sf > 0 ? Math.max(0, Math.min(1, sfSigned / l.sf)) : 1;
    const full = Math.round(loiSigningCost(l, feeRate) * scale);
    // Demising walls are construction. $9/sf of the smaller piece × costIdx,
    // booked as capex so conserve can see it.
    const demise = Math.max(0, Math.round((l.demiseCost ?? 0) * scale));
    // A NEW BUILDING'S FIT-OUT COMES FROM ITS LEASE-UP RESERVE FIRST — the
    // lender advances it against this lease (debt.ts drawLeaseUpReserve). A JV
    // partner funds its share only of what the reserve did not cover.
    const drawn = drawLeaseUpReserve(s, h, full + demise);
    // THE BROKER CAN WAIT (settleLeasingPayables). The commission is paid now
    // if the account holds it after the fit-out, the walls and the deposit the
    // tenant posts today; otherwise it is owed, and paid the first month the
    // cash or the line can cover it. A fund deed's cheque is the vehicle's and
    // settles as it always has.
    const lc = Math.round(leaseCosts(l, feeRate).lc * scale);
    const depositIn = l.kind === "new" ? Math.round(depositAtSigning(l) * scale) : 0;
    const owe = !vehicleSigns(s, h) && lc > 0 && s.cash - (full - lc) - demise + depositIn < lc;
    const cost = owe ? full - lc : full;
    if (owe) (s.leasingPayables ??= []).push({ bbl: h.bbl, amount: lc, m: s.month });
    const fromReserveCost = Math.min(cost, drawn);
    paid = cost;
    s.cash -= cost;
    logBooks(s, "leasing", cost, h.bbl);
    partnerFunds(s, h, cost - fromReserveCost);
    if (demise > 0) {
      s.cash -= demise;
      logBooks(s, "capex", demise, h.bbl);
      partnerFunds(s, h, demise - (drawn - fromReserveCost));
    }
  };
  if (l.kind === "expansion" && l.tenantIdx !== undefined && h.tenants[l.tenantIdx]) {
    // THE SPACE NEXT DOOR. The old floor keeps its rent and the new floor takes
    // today's, so what the row shows afterwards is the blend — which is what a
    // rent roll actually shows after an expansion. Same clamp as a new lease:
    // if the other live letter took the suite first, this one lost it.
    const t = h.tenants[l.tenantIdx];
    const use = l.use ?? t.use ?? (rec.class as BuiltClass);
    const add = Math.min(l.sf, Math.max(0, useVacantSf(rec, h, use, s.month)));
    // WHAT AN EXPANSION HAS TO FIND STILL STANDING. A demise floor is a rule
    // about cutting a NEW suite, and an expansion cuts nothing — it adds to a
    // demise that already exists. So the test is not "is what is left a suite",
    // it is "is what the letter was written for still here": a whole-suite
    // letter must still find a suite, and a must-take remnant (written for less
    // than a suite precisely because nobody else can ever take it) must still
    // find the remnant. Without this the must-take could never sign at all.
    if (add < Math.min(l.sf, minLettableSf(rec, use))) {
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `${l.name} lost the expansion space at ${rec.address}: another LOI signed first; remainder below minimum size.`,
      });
      // Same flag as the new-lease branch. An expansion that signs nothing has
      // to come back to the player as an error rather than as silence.
      (s as GameState & { _signFailed?: string })._signFailed =
        `${l.name} lost the expansion space: another LOI signed first; `
        + `the ${Math.round(add).toLocaleString()} sf remainder is below minimum size.`;
      return;
    }
    charge(add);
    t.rentPsf = +(((t.rentPsf * t.sf) + (l.rentPsf * add)) / (t.sf + add)).toFixed(2);
    t.sf += add;
    useUpShell(h, use, add);
    t.staff = Math.min(t.staff ?? 1, 1.05);
    // Expansion keeps one escalator on the blended lease — the letter's rate.
    t.bumpPct = bumpOf(l);
    noteTenantSfChange(s, use, -add);
    const top = depositFor(s, t.rentPsf, t.sf, t.credit) - (t.deposit ?? 0);
    moveDeposit(s, h, top);
    t.deposit = (t.deposit ?? 0) + top;
  } else if (l.kind === "renewal" && l.tenantIdx !== undefined && h.tenants[l.tenantIdx]) {
    const t = h.tenants[l.tenantIdx];
    // RE-MEASURED AT RENEWAL. Saves from before the rentable move carry
    // gross-sized rolls — "Leased 7,504 of 5,986" — and a renewal used to
    // carry the gross feet forward for ever. A landlord re-measures to the
    // rentable standard when the lease is rewritten; the tenant pays on the
    // feet that exist. The difference is not space handed back (it never
    // existed), so it is trimmed here before the giveback branch below.
    {
      const use = (t.use ?? dominantUse(rec)) as BuiltClass;
      const others = h.tenants.reduce((a, x, i) => a + (i !== l.tenantIdx && (x.use ?? dominantUse(rec)) === use ? x.sf : 0), 0);
      const cap = Math.max(minLettableSf(rec, use), useRentableSf(rec, use) - others);
      if (t.sf > cap + 0.5) { t.sf = Math.round(cap); if (l.sf > cap) l.sf = Math.round(cap); }
    }
    // (after the re-measure, which can only shrink the letter)
    charge(l.sf);
    // THEY ARE RENEWING FOR LESS. The space they hand back is space, and it
    // turns like any other giveback before anybody can be shown it.
    if (l.sf < t.sf) {
      const freed = t.sf - l.sf;
      noteTenantSfChange(s, (t.use ?? dominantUse(rec)) as BuiltClass, freed);
      t.sf = l.sf;
      t.staff = Math.min(t.staff ?? 1, 1);
      h.makeReady = [...(h.makeReady ?? []), {
        sf: freed, readyM: s.month + 3, use: t.use,
        blockId: blockIdForSf(rec, h, (t.use ?? dominantUse(rec)) as BuiltClass, freed),
      }];
    } else if (l.sf > t.sf) {
      // A MUST-TAKE ON THE RENEWAL. The only letter that grows a sitting tenant
      // at the roll is the dead-remnant one written in tickLeasing, and it is
      // still bounded by what is actually free on the day it signs — the space
      // may have gone to a live expansion letter while this one sat on the desk.
      // One lease at one rent, which is what a renewed premises is.
      const use = (t.use ?? dominantUse(rec)) as BuiltClass;
      const add = Math.min(l.sf - t.sf, Math.max(0, useVacantSf(rec, h, use, s.month)));
      if (add > 0) {
        t.sf += add;
        t.staff = Math.min(t.staff ?? 1, 1.05);
        noteTenantSfChange(s, use, -add);
      }
    }
    // THE REFRESH TAKES YEARS OFF THE SPACE, in proportion to what was spent.
    // A full refresh allowance (half the new-deal band over the term, at
    // today's cost) makes the suite as good as new; a renewal you countered
    // down to nothing leaves it exactly as tired as it was, and the tenant
    // will ask again next time.
    {
      const use = (t.use ?? dominantUse(rec)) as BuiltClass;
      const [lo, hi] = tiBandPsfYr(s, rec, h, use);
      const full = ((lo + hi) / 2) * 0.5 * (l.termM / 12);
      const share = full > 0 ? clamp01((l.tiPsf ?? 0) / full) : 0;
      const fit = t.fitM ?? t.startM;
      if (share > 0) t.fitM = Math.round(fit + (s.month - fit) * share);
    }
    t.rentPsf = l.rentPsf;
    t.endM = s.month + l.termM + Math.max(0, l.freeM ?? 0);   // the free months on top of the term
    t.bumpPct = bumpOf(l);
    // FREE MONTHS ON A RENEWAL ARE REAL. Letters were generating them and the
    // signing path only stamped freeUntilM on new leases, so a renewal that
    // "won" three months of free rent paid from day one. Same clock as a new
    // deal: base rent is on the roll, NOI waits.
    t.freeUntilM = l.freeM ? s.month + l.freeM : undefined;
    // A renewal RESETS the base year. That is the quiet half of every renewal
    // negotiation: the tenant gives up years of accumulated recovery, and the
    // owner gives up the rent they could have pushed. Rolling the stop forward
    // is often worth more than the spread on the rent.
    if (recoveryOf(t) === "base") t.baseStopPsf = +stopPsfNow(rec, s.econ, h, t.use).toFixed(2);
    // AND THE DEPOSIT IS TRUED UP. It was struck against the rent of the day it
    // was signed and then sat there while the rent escalated for twenty years
    // or got cut in a blend-and-extend — which is how a deposit ends up worth
    // four months of a reduced rent. Every renewal restates it, and the
    // difference moves in cash the way it does at a real renewal.
    const wanted = depositFor(s, t.rentPsf, t.sf, t.credit);
    moveDeposit(s, h, wanted - (t.deposit ?? 0));
    t.deposit = wanted;
  } else {
    // An LOI was sized against the vacancy on the day it was written. Two of
    // them can be live at once, so the second one signs against whatever is
    // left — you cannot lease the same floor twice.
    // Residential is modelled as OCCUPANCY, never as named tenants, so the
    // fallback has to come off the leasable (commercial) uses. dominantUse can
    // return multifamily, and did.
    const use = l.use ?? leasableUses(rec)[0] ?? "office";
    const sf = Math.min(l.sf, Math.max(0, useVacantSf(rec, h, use, s.month)));
    // AND THE FLOOR HOLDS HERE TOO. The clamp above shrinks a signed letter to
    // whatever is actually left after the other live one signed, and it only
    // guarded against zero — so a 4,000 ft letter could quietly become a 900 ft
    // lease against a floor that says 2,000. If what is left is not a suite,
    // the deal died when the other one signed; that is what "you cannot lease
    // the same floor twice" costs.
    const floorSf = minLettableSf(rec, use);
    if (sf < floorSf) {
      // AND IT IS SAID OUT LOUD. A news line scrolls past; what the player
      // needs is the thing they just clicked telling them why it did nothing.
      // signLoi cannot return an error, so it raises a flag the caller turns
      // into one — see respondLOI.
      s.news.unshift({
        q: s.month, kind: "warn",
        text: `${l.name} lost the space at ${rec.address}: another LOI signed first; the remainder `
          + `(${Math.round(sf).toLocaleString()} sf) is under the ${floorSf.toLocaleString()} sf minimum.`,
      });
      (s as GameState & { _signFailed?: string })._signFailed =
        `${l.name} lost the space: another LOI signed first; the `
        + `${Math.round(sf).toLocaleString()} sf remainder is below minimum size.`;
      return;
    }
    charge(sf);
    // A tenant moving into pre-built space USES IT UP. The suite is theirs now;
    // the next prospect tours a shell again unless you build more.
    if (l.kind === "new" && h.specSuites && h.specSuites.use === (l.use ?? rec.class) && s.month >= h.specSuites.readyM) {
      h.specSuites.sf -= sf;
      if (h.specSuites.sf < 800) delete h.specSuites;
    }
    const deposit = depositFor(s, l.rentPsf, sf, l.credit);
    moveDeposit(s, h, deposit);
    // A firm from the town's pool leaves it, and any street suite it held
    // over in, and brings its books and its people (streetRolls.ts).
    const carried = l.fid !== undefined ? seekerSigned(s, l.fid) : null;
    const signed: Tenant = {
      ...(carried ?? {}),
      name: l.name, use, sector: l.sector, credit: l.credit, ...(l.quality !== undefined ? { quality: l.quality } : {}),
      sf, rentPsf: l.rentPsf, bumpPct: bumpOf(l), net: l.net,
      recovery: l.recovery ?? (l.net ? "nnn" : "gross"),
      baseStopPsf: +stopPsfNow(rec, s.econ, h, use).toFixed(2),
      expPsf: +tenantExpensePsfYr(l.recovery ?? (l.net ? "nnn" : "gross"), stopPsfNow(rec, s.econ, h, use), l.termM, s.econ).toFixed(2),
      startM: s.month, endM: s.month + l.termM + Math.max(0, l.freeM ?? 0),   // the free months on top of the term
      freeUntilM: l.freeM ? s.month + l.freeM : undefined,
      deposit,
      // ...on the taste that chose this suite (its renewal reads it, as the street's does)
      ...(l.tasteU !== undefined ? { tasteU: l.tasteU } : {}),
    };
    const stack = stackForUse(rec, use);
    if (stack) placeOnStack(rec, h.tenants, signed, stack);
    h.tenants.push(signed);
    // ...and it is a comp: the street's rents move on what the player signs.
    {
      const mktHere = useRentPsfYr(rec, s.econ, h.condition, use, h.condIdx);
      if (use === "multifamily") recordDeal(s.econ, use, s.month, l.rentPsf / Math.max(0.01, mktHere), sf);
      else {
        const sc = overallScore(rec, s.econ, use, h.condIdx);
        recordLease(s.econ, use, s.month, l.rentPsf, l.rentPsf * paidShare(l.termM, l.freeM ?? 0), mktHere, sf,
          Math.max(0, Math.min(N_BANDS - 1, Math.floor(sc / 10))), swingOf(s.econ, rec, use, sc), l.kind === "renewal", locBandOf(rec, use));
      }
    }
    useUpShell(h, use, sf);
    blocksOf(rec, h);
    noteTenantSfChange(s, use, -sf);
  }
  // THE VACANCY CLOCK RESTARTS ON A SIGNATURE. tickLeasing's own comment
  // says so — "a signature of any kind resets it, because a building that
  // just did a deal is a building whose ask the market has just validated" —
  // and nothing did it: the clock only cleared when the building fell under
  // one lettable suite of vacancy. Measured (test/concessions.mjs, four towns,
  // twenty years): new letters arrived on space the engine believed had sat
  // dark a median 56 months (p75 121), so the stale-space markdown
  // (`staleDiscount`, up to a quarter off) was on almost every letter, and
  // they opened at 76% of market — 66% net effective. That is the "tenants
  // ask for a lot" the owner was reading: not the allowance, which measured
  // at or under the broker-survey bands, but a markdown that belongs to space
  // nobody has wanted for years being applied to a building that signed a
  // lease last quarter.
  h.darkMs = 0;
  // Say what the roll looks like NOW. "Lease signed" with a free-rent period
  // and unchanged NOI was reading as a no-op — the tenant is on the roll and
  // the building is more full, even when the cheque has not started.
  // Leased over lettable, flats included: the number the header and Leasing
  // print (portfolioOccupancy, occupancyRead). This divided tenant feet by
  // GROSS area and left the flats out, so a fully let office read 80% here
  // and 100% at the top of the screen (playtest F18, 2026-11-27).
  const occPct = 100 * occupancyRead(rec, h).lettableOcc;
  const freeNote = l.freeM
    ? ` Free rent through ${monthLabel(s.month + l.freeM)}; not yet in NOI.`
    : "";
  s.news.unshift({
    q: s.month, kind: "deal",
    text: `Signed${feeRate === AGENT_FEE ? " by your agent" : ""}: ${l.name} — ${Math.round(signedSf).toLocaleString()} sf at ${rec.address}, $${l.rentPsf.toFixed(0)}/sf, ${(l.termM / 12).toFixed(0)} yrs, ${bumpOf(l).toFixed(2)}%/yr${l.kind === "renewal" ? " (renewal)" : ""}. `
      + `Building is ${occPct.toFixed(0)}% let. Upfront TI and commission: ${money(paid)}.${freeNote}`,
  });
  if (l.sf >= Math.max(25_000, rec.bldgArea * 0.15)) {
    noteTenantMove(s, { kind: "sign", who: l.name, sf: l.sf, bbl: l.bbl });
    recordPropertyEvent(s, l.bbl, {
      kind: "major-lease",
      party: l.name,
      sf: l.sf,
      amount: Math.round(l.rentPsf * l.sf),
      outcome: `${Math.round(l.termM / 12)}-year ${l.kind}`,
    });
  }
}

export type LOIAction = "accept" | "counter" | "decline";

/**
 * Answer a letter of intent.
 *
 * The shortfall is drawn on the line of credit as part of the same action. It
 * has to happen in here rather than as two calls from the UI: signing a lease
 * you cannot fund is the one path where the player has no move left, and a
 * draw that lands without the signature following it is worse than either.
 *
 * IT USED TO NEED PERMISSION. The draw was gated behind a `fund` flag, so the
 * first click on a letter the firm could easily afford came back "you're
 * short" and the player went to the Debt page, drew, came back, and clicked
 * again — the detour, on the single most frequent action in the game. The line
 * is the firm's money; a landlord signing a lease funds the TI and the
 * commission from whatever the balance sheet has. The flag is still accepted
 * so the store's call signature does not move, and it no longer decides
 * anything. What has NOT changed: if cash and line together cannot cover the
 * cheque, the letter is refused exactly as before, and `drawNote` still tells
 * the player in as many words that they just borrowed to sign it.
 */
export function respondLOI(
  s: GameState, parcels: ParcelTable, id: number, action: LOIAction, _fund = false,
  counter?: {
    rentPsf?: number; tiPsf?: number; freeM?: number; bumpPct?: number;
    /** Months. Absent = leave the term the tenant asked for alone. */
    termM?: number;
    bestFinal?: boolean;
    /** The tenant's answer is due (tickLeasing): it has toured, and answers the counter it was holding. */
    due?: boolean;
  },
): { s: GameState; msg: string; err?: string } {
  const next: GameState = cloneState(s);
  const loi = next.lois.find((l) => l.id === id);
  if (!loi) return { s, msg: "", err: "That LOI has expired." };
  const h = next.holdings[loi.bbl];
  const rec = resolveRec(parcels, next, loi.bbl);
  if (!h || !rec) return { s, msg: "", err: "You no longer control that building." };
  if (h.groundLeased) {
    next.lois = next.lois.filter((l) => l.id !== id);
    return { s: next, msg: "", err: "Ground-leased: the lessee leases the building." };
  }

  let drawn = 0;
  // Whoever holds the file the day the letter is signed is who gets paid, and
  // an exclusive on this building takes six points of the base rent over the
  // term instead of the 4%/2% your own leasing department costs.
  const fee = exclusiveFeeRate(h);
  const sign = (l: LOI): string | null => {
    const cost = loiSigningCash(l, fee);
    // A FUND DEED'S LEASE IS PAID BY THE FUND. The cheque settles through the
    // vehicle (settleVehicleDeedFlow: its cash, then a call on uncalled
    // commitments, which an LPA allows for an existing investment); only what
    // the vehicle cannot raise is the sponsor's, as a GP advance. This used to
    // test the sponsor's cash and line alone and refused the letter — 736
    // refusals on one run, fund occupancy 0.76 → 0.15.
    const own = vehicleSigns(next, next.holdings[l.bbl]) ? Math.max(0, cost - vehiclePurse(next)) : Math.max(0, cost - leaseUpRoom(next.holdings[l.bbl]));
    if (next.cash < own) {
      const short = Math.ceil((own - next.cash) / 1000) * 1000;
      const avail = locAvailable(next, parcels);
      if (short > avail) {
        // Say what would make it signable: most of the cheque is usually the
        // fit-out, and a tenant who builds their own space at a lower rent is
        // the ordinary answer when the landlord cannot write it.
        const ti = Math.round(l.tiPsf * l.sf);
        return `Signing costs ${money(cost)}: short ${money(short)}, line has ${money(avail)} left.`
          + (ti > 0 ? ` TI is ${money(ti)}; counter with "They build it" so the tenant funds TI at a lower rent.` : "");
      }
      const d = drawLoc(next, parcels, short);
      if (d.err) return d.err;
      // drawLoc returns a fresh clone. Assigning it over `next` replaces every
      // holding object — any `h` captured before this line is an orphan. The
      // playtester failure mode: Accept / "they took your counter" toasted a
      // signed lease (signLoi mutated the orphan, occ% was read off it) while
      // the real rent roll stayed empty and new letters kept arriving.
      Object.assign(next, d.s);
      madopt(next, d.s);
      drawn = short;
    }
    const holding = next.holdings[l.bbl];
    if (!holding) return "You no longer control that building.";
    const flagged = next as GameState & { _signFailed?: string };
    delete flagged._signFailed;
    const neSigned = l.kind === "new" ? loiMandateScore(l, loiMarket(next, rec, holding, l)) : NaN;
    signLoi(next, rec, holding, l, fee);
    // signLoi has one path that legitimately signs nothing — the space it was
    // written against went while the letter sat on the desk. That has to come
    // back as an ERROR the player sees, not as silence.
    if (flagged._signFailed) {
      const why = flagged._signFailed;
      delete flagged._signFailed;
      return why;
    }
    // What the principal actually signs is what a desk will be briefed with.
    if (l.kind === "new") notePrincipalSigned(next, (l.use ?? rec.class) as BuiltClass, neSigned);
    return null;
  };
  const drawNote = () => (drawn ? ` Drew ${money(drawn)} on the line to fund it.` : "");

  // TAKING ONE PARTY MEANS LOSING THE OTHERS. Everybody on this tour was
  // chasing the same square feet; the moment it is spoken for, the rest go and
  // look at somebody else's building. This is the cost that Accept never had —
  // not that signing is bad, but that you cannot sign all of them.
  const sweepTour = (l: LOI) => {
    if (l.tourId === undefined) return;
    const lost = next.lois.filter((o) => o.tourId === l.tourId && o.id !== l.id);
    if (!lost.length) return;
    next.lois = next.lois.filter((o) => o.tourId !== l.tourId || o.id === l.id);
    next.news.unshift({
      q: next.month, kind: "info",
      text: `${lost.map((o) => o.name).join(" and ")} lost the space at `
        + `${rec.address} to ${l.name}.`,
    });
  };

  if (action === "accept") {
    // their letter is off the table while they tour with your counter
    if (loi.awaitM !== undefined) return { s, msg: "", err: `They are touring the market with your counter; their answer comes ${monthLabel(loi.awaitM)}.` };
    const err = sign(loi);
    if (err) return { s, msg: "", err };
    sweepTour(loi);
    next.lois = next.lois.filter((l) => l.id !== id);
    const roll = next.holdings[loi.bbl] ?? h;
    // leased over lettable, flats included: the number the header and Leasing
    // print (portfolioOccupancy, occupancyRead) — see signLoi
    const occPct = 100 * occupancyRead(rec, roll).lettableOcc;
    const freeBit = loi.freeM
      ? ` Free rent for ${loi.freeM} month${loi.freeM === 1 ? "" : "s"} — occupancy is up; cash flow waits.`
      : "";
    return {
      s: next,
      msg: `Lease signed — ${rec.address} is ${occPct.toFixed(0)}% let.${freeBit}` + drawNote(),
    };
  }

  if (action === "counter") {
    // Once they have countered back, the number on the table is final —
    // accept it or lose them. No third round; nobody negotiates forever.
    if (loi.stage === "countered") return { s, msg: "", err: "Their counter was final. Accept or pass." };
    const due = counter?.due === true;
    if (loi.countered && !due) return { s, msg: "", err: loi.awaitM !== undefined ? `They are touring the market; their answer comes ${monthLabel(loi.awaitM)}.` : "You already countered; awaiting their reply." };
    loi.countered = true;
    loi.pending = undefined;
    loi.awaitM = undefined;
    // GOING BACK TO ONE PARTY COSTS YOU THE PATIENCE OF THE OTHERS.
    //
    // Everybody on this tour knows they are being shopped. Push the one you
    // want and the fallbacks give you a month, not three — so pushing the
    // covenant for rent can leave you with the covenant gone AND the start-up
    // gone, and a 25-month wait for the next prospect. That wait used to be the
    // only outcome of being fussy; now it is the punishment for being greedy.
    if (!due) for (const o of next.lois) {
      if (o.tourId !== undefined && o.tourId === loi.tourId && o.id !== loi.id) {
        o.expiresM = Math.min(o.expiresM, next.month + 1);
      }
    }
    if (loi.openRentPsf === undefined) loi.openRentPsf = loi.rentPsf;
    if (loi.openTiPsf === undefined) loi.openTiPsf = loi.tiPsf;
    if (loi.openFreeM === undefined) loi.openFreeM = loi.freeM;
    if (loi.openBumpPct === undefined) loi.openBumpPct = bumpOf(loi);
    // THE TERM THEY CAME IN ON. `termM` doubles as "what they want" and "what is
    // on the paper" until the landlord counters the length; after that the
    // opener is the only record of the preference, and the preference is what
    // decides whether they wear the change.
    if (loi.openTermM === undefined) loi.openTermM = loi.termM;
    // YOUR terms off the sliders — rent, TI, free months, the bump and the term.
    // Defaults keep the old harness shape (+6% rent / −30% TI / free and term
    // unchanged).
    const askRent = counter?.rentPsf !== undefined ? +counter.rentPsf.toFixed(2) : +(loi.rentPsf * 1.06).toFixed(2);
    const askTi = counter?.tiPsf !== undefined ? Math.round(counter.tiPsf) : Math.round(loi.tiPsf * 0.7);
    const askFree = counter?.freeM !== undefined
      ? Math.max(0, Math.round(counter.freeM))
      : loi.freeM;
    const askBump = counter?.bumpPct !== undefined
      ? Math.round(clampL(counter.bumpPct, 0, 5) * 4) / 4
      : bumpOf(loi);
    // Whole months, and never under a year: below that it is a licence, not a
    // lease, and nothing downstream (WALT, the roll, the commission) means
    // anything on one.
    const askTerm = counter?.termM !== undefined
      ? Math.max(12, Math.round(counter.termM))
      : loi.termM;
    const market = managedRentPsfYr(rec, next.econ, h, loi.use);
    const openTi = loi.openTiPsf;
    const openFree = loi.openFreeM;
    const openBump = loi.openBumpPct;
    const openTerm = loi.openTermM;
    const openedAt = loi.openRentPsf;
    // NET EFFECTIVE — face after free months, TI delta, and bump vs the 2.5%
    // standard, all of it over the term YOU are asking for. Same quantity the
    // counter card shows, from the same function, so pushing a three-year
    // tenant to ten re-amortises the allowance on the card and in here at once.
    const termView: LOI = { ...loi, termM: askTerm };
    const years = Math.max(1, askTerm / 12);
    const neAsk = netEffectivePsf(termView, askRent, askTi, askFree, askBump);
    // BEST AND FINAL. Saying the number is firm takes away the tenant's move:
    // there is no counter-back, and the answer is a signature or an empty
    // hallway.
    const bestFinal = counter?.bestFinal === true;
    // A TENANT WITH TIME TAKES IT (owner, 2026-12-01: "the tenant can come back
    // right away, or they can take a month or maybe 2 in some cases, to tour
    // the market, see what deal makes the most sense for them"). A firm with a
    // month or less in hand, or nowhere else it was weighing, answers now. One
    // with time tours its other options first and answers next month — two
    // when it has a whole search's months in hand (searchMonths: the class's
    // months on market) [D: its own clock; no constant]. Best and final is
    // answered now: the landlord has said there is nothing to wait for.
    const useK = (loi.use ?? rec.class) as string;
    const searchM = useK === "office" || useK === "retail" || useK === "industrial" ? searchMonths(useK as Comm) : 0;
    const waitM = !due && !bestFinal && !!loi.altBbl && (loi.patienceM ?? 0) > 1
      ? ((loi.patienceM ?? 0) >= searchM && searchM > 0 ? 2 : 1) : 0;
    if (waitM > 0) {
      loi.pending = { rentPsf: askRent, tiPsf: askTi, freeM: askFree, bumpPct: askBump, termM: askTerm };
      loi.awaitM = next.month + waitM;
      loi.expiresM = Math.max(loi.expiresM, loi.awaitM + 1);
      next.news.unshift({
        q: next.month, kind: "info",
        text: `${loi.name} has your counter at ${rec.address} ($${askRent.toFixed(2)}/sf) and is touring the market before it answers: expect a reply ${monthLabel(loi.awaitM)}.`,
      });
      return { s: next, msg: `${loi.name} is touring the market — answer ${monthLabel(loi.awaitM)}.` };
    }
    // THE TENANT'S ANSWER IS A COMPARISON (tenantAnswer): the net effective
    // you asked against its reservation, drawn once with the firm when the
    // letter was written (`resNE`: its opener plus whatever surplus its own
    // options left it). It was a logit on an asserted indifference multiple,
    // re-drawn on every counter, with a die for the walk and another for the
    // counter-back — so the same ask could be refused and then taken.
    const neOpen = netEffectivePsf({ ...loi, termM: openTerm }, openedAt, openTi, openFree, openBump);
    const ans = tenantAnswer(loi, neOpen, neAsk, bestFinal, -termIndifferenceShift(loi, askTerm) * market);
    loi.askedRentPsf = askRent;
    loi.askedTiPsf = askTi;
    loi.askedFreeM = askFree;
    loi.askedBumpPct = askBump;
    loi.askedTermM = askTerm;
    loi.rentPsf = askRent;
    loi.tiPsf = askTi;
    loi.freeM = askFree;
    loi.bumpPct = askBump;
    // AND THE TERM GOES ON THE PAPER. `signLoi` reads `l.termM` for the tenant's
    // end month and `leaseCosts` reads it for the commission, so this one
    // assignment is the whole of the plumbing — the sign path needs no change.
    loi.termM = askTerm;
    // WHAT THEY SAID BACK, kept where you can read it after the card is gone.
    const reply = (
      outcome: "took" | "walked" | "countered",
      theirRent: number, theirTi: number, theirFree: number, theirBump: number,
    ) => {
      if (!next.leaseReplies) next.leaseReplies = [];
      next.leaseReplies.unshift({
        m: next.month, bbl: loi.bbl, address: rec.address, name: loi.name, outcome,
        askedRentPsf: askRent, theirRentPsf: +theirRent.toFixed(2),
        askedTiPsf: askTi, theirTiPsf: theirTi,
        askedFreeM: askFree, theirFreeM: theirFree,
        askedBumpPct: askBump, theirBumpPct: theirBump,
        sf: loi.sf, marketPsf: +market.toFixed(2),
      });
      next.leaseReplies = next.leaseReplies.slice(0, 8);
    };
    // IT SIGNED ELSEWHERE WHILE IT TOURED. A firm that went to look at its
    // other options with your terms over the most it would pay here finds the
    // runner-up better (that is what its most measures, firmWalkAway); if
    // that building still has the space, it takes it there.
    // ...ONLY WHEN YOUR COUNTER WAS NOWHERE NEAR (2026-12-02). Every tenant
    // over its most walked to the runner-up on its answer, so a counter a few
    // per cent over its opener lost the deal (seed 12007: +3% on the rent, 3
    // of 5 letters gone after the tour) — while a firm a little past its most
    // tells the landlord its best and lets it decide (owner, 2026-12-01: "come
    // back with its best"). It takes the other space when your counter asked
    // for more than twice the room it had over its opener: a landlord that
    // far off is not one it expects to meet. Its best is its reservation
    // (`tenantAnswer`'s counter-back), never under what it offered.
    const room = Math.max(0, (loi.resNE ?? neOpen) - neOpen);
    const farOff = neAsk > (loi.resNE ?? neOpen) + room;
    if (due && ans.outcome !== "took" && farOff && loi.altBbl && runnerUpOpen(next, loi.altBbl, useK)) {
      next.lois = next.lois.filter((l) => l.id !== id);
      loi.termM = openTerm;
      reply("walked", openedAt, openTi, openFree, openBump);
      const alt = parcels[loi.altBbl]?.address ?? "another building";
      next.news.unshift({
        q: next.month, kind: "warn",
        text: `${loi.name} toured the market and took space at ${alt} instead of your counter at ${rec.address} ($${askRent.toFixed(2)}/sf).`,
      });
      return { s: next, msg: `${loi.name} signed at ${alt}.` };
    }
    if (ans.outcome === "took") {
      const err = sign(loi);
      if (err) {
        // They said yes — a funding shortfall kills the deal. A same-month
        // space race is not a funding failure; keep the letter (and any LOC
        // draw already on `next`) out of a false "could not fund" funeral.
        if (/lost the space|demise|lost the expansion|no longer control/i.test(err)) {
          return { s: next, msg: "", err };
        }
        next.lois = next.lois.filter((l) => l.id !== id);
        next.news.unshift({ q: next.month, kind: "warn", text: `${loi.name} took your counter at ${rec.address}, but the fit-out could not be funded. Deal dead.` });
        return { s: next, msg: "", err };
      }
      next.lois = next.lois.filter((l) => l.id !== id);
      sweepTour(loi);
      reply("took", askRent, askTi, askFree, askBump);
      const bits: string[] = [];
      if (askRent !== openedAt) bits.push(`${money((askRent - openedAt) * loi.sf)} a year ${askRent > openedAt ? "more" : "less"} face rent`);
      if (openTi !== askTi) bits.push(`${money(Math.abs(openTi - askTi) * loi.sf)} ${askTi < openTi ? "less" : "more"} fit-out`);
      if (openFree !== askFree) bits.push(`${Math.abs(openFree - askFree)} mo ${askFree < openFree ? "less" : "more"} free rent`);
      if (openBump !== askBump) bits.push(`${Math.abs(askBump - openBump).toFixed(2)} pts ${askBump > openBump ? "steeper" : "flatter"} bump`);
      if (openTerm !== askTerm) bits.push(`${(Math.abs(askTerm - openTerm) / 12).toFixed(1)} yrs ${askTerm > openTerm ? "longer" : "shorter"} than they asked`);
      next.news.unshift({
        q: next.month, kind: "deal",
        text: `${loi.name} took your counter at ${rec.address}: $${askRent.toFixed(2)}/sf`
          + (askFree > 0 ? ` with ${askFree} mo free` : "")
          + `, ${askBump.toFixed(2)}%/yr`
          + ` ($${neAsk.toFixed(2)}/sf net effective)`
          + (bits.length ? ` — ${bits.join(", ")}` : ".")
          + `.`,
      });
      return { s: next, msg: `${loi.name} took your counter — $${askRent.toFixed(2)}/sf net effective $${neAsk.toFixed(2)}.` + drawNote() };
    }
    // nothing left to give, or a firm number it cannot meet: it walks
    if (ans.outcome === "walked") {
      next.lois = next.lois.filter((l) => l.id !== id);
      loi.termM = openTerm;
      reply("walked", openedAt, openTi, openFree, openBump);
      next.news.unshift({
        q: next.month, kind: "warn",
        text: `${loi.name} walked on the counter at ${rec.address} — $${askRent.toFixed(2)}/sf`
          + (askFree !== openFree || askTi !== openTi || askBump !== openBump || askTerm !== openTerm
            ? ` ($${neAsk.toFixed(2)}/sf net effective over ${years.toFixed(0)} years)`
            : "")
          + ` vs market ~$${market.toFixed(2)}. `
          + `Their offer was $${openedAt.toFixed(2)}`
          + (openFree > 0 ? ` with ${openFree} mo free` : "")
          + (askTerm !== openTerm
            ? `, ${(openTerm / 12).toFixed(1)} years (you asked ${(askTerm / 12).toFixed(1)})`
            : "")
          + `.`,
      });
      return { s: next, msg: `${loi.name} walked. Asked $${neAsk.toFixed(2)}/sf net effective vs $${market.toFixed(2)} market.` };
    }
    // they counter back once — final — at the middle of the two positions or
    // their reservation, whichever is less (counterBack)
    counterBack(loi, ans.target!, { rentPsf: askRent, tiPsf: askTi, freeM: askFree, bumpPct: askBump, termM: askTerm });
    const counterRentPsf = loi.counterRentPsf!, counterTiPsf = loi.counterTiPsf!, counterFreeM = loi.counterFreeM!, counterBumpPct = loi.counterBumpPct!;
    reply("countered", counterRentPsf, counterTiPsf, counterFreeM, counterBumpPct);
    next.news.unshift({
      q: next.month, kind: "info",
      text: `${loi.name} countered at ${rec.address}: you asked $${askRent.toFixed(2)}/sf`
        + (askFree > 0 || openFree > 0 ? ` / ${askFree} mo free` : "")
        + ` / ${askBump.toFixed(2)}%/yr`
        + (askTerm !== openTerm ? ` / ${(askTerm / 12).toFixed(1)} yrs` : "")
        + `, they came back at $${counterRentPsf.toFixed(2)}/sf with $${counterTiPsf}/sf of TI`
        + (counterFreeM > 0 ? ` and ${counterFreeM} mo free` : "")
        + ` and ${counterBumpPct.toFixed(2)}%/yr`
        + (askTerm !== openTerm ? ` on ${(loi.termM / 12).toFixed(1)} years` : "")
        + `. Final; accept or lose them.`,
    });
    return { s: next, msg: `${loi.name} came back at $${counterRentPsf.toFixed(2)}/sf — final.` };
  }

  next.lois = next.lois.filter((l) => l.id !== id);
  return { s: next, msg: "Passed." };
}

// --------------------------------------------------------------- vacant possession
// BUYING A BUILDING EMPTY: the premium lives beside the appraisal that reads it (value.ts).
export { BUYOUT_PREMIUM };

export function buyoutQuote(s: GameState, bbl: string): {
  cost: number; tenants: number; sf: number; deposits: number;
  rows: { name: string; monthsLeft: number; annual: number; cost: number }[];
} | null {
  const h = s.holdings[bbl];
  if (!h) return null;
  const rows = h.tenants.map((t) => {
    const monthsLeft = Math.max(0, t.endM - s.month);
    const annual = t.rentPsf * t.sf;
    return { name: t.name, monthsLeft, annual, cost: Math.round((annual / 12) * monthsLeft * BUYOUT_PREMIUM) };
  });
  return {
    cost: rows.reduce((a, r) => a + r.cost, 0),
    tenants: h.tenants.length,
    sf: h.tenants.reduce((a, t) => a + t.sf, 0),
    deposits: h.tenants.reduce((a, t) => a + (t.deposit ?? 0), 0),
    rows,
  };
}

export function buyOutTenants(
  s: GameState, parcels: ParcelTable, bbl: string,
): { s: GameState; err?: string; msg?: string } {
  const h0 = s.holdings[bbl];
  if (!h0) return { s, err: "You don't own that." };
  if (h0.groundLeased) return { s, err: "The ground lessee leases that building; no leases of yours to buy out." };
  const rec = resolveRec(parcels, s, bbl);
  if (!rec) return { s, err: "Unknown parcel." };
  const q = buyoutQuote(s, bbl);
  if (!q || (!q.tenants && !(h0.occ ?? 0))) return { s, err: "No tenants to buy out; already vacant." };
  // Flats run on aggregate occupancy rather than named leases, so the cost of
  // clearing them is a year of the residential income at the same premium.
  const resSf = useRentableSf(rec, "multifamily") * (h0.occ ?? 0);
  const resCost = Math.round(resSf * useRentPsfYr(rec, s.econ, h0.condition, "multifamily") * BUYOUT_PREMIUM);
  const total = q.cost + resCost;
  if (total <= 0) return { s, err: "No tenants to buy out; already vacant." };
  // Emptying a building is the first cheque of a redevelopment, and nobody
  // funds a site assembly out of petty cash. The 25% premium over the
  // remaining contracts, the leasing hold and the dark building you are left
  // holding are the price and they have not moved.
  const liq = spendable(s, parcels);
  if (liq.total < total) {
    return { s, err: `Lease buyouts cost ${money(total)}; available ${money(liq.total)}.` };
  }
  const next: GameState = cloneState(s);
  const h = next.holdings[bbl]!;
  fundAndBook(next, parcels, total, "leasing", { bbl });
  // The deposits go back with them; they were never yours — a liability
  // released, not an expense, which is why it books nowhere and shows up in
  // conserve as Δdeposits instead.
  moveDeposit(next, h, -q.deposits);
  const n = h.tenants.length;
  const sf = q.sf + Math.round(resSf);
  h.tenants = [];
  h.occ = 0;
  h.makeReady = [];
  // Nobody is being let in behind them, or the whole exercise is pointless.
  h.leasingHold = true;
  next.lois = next.lois.filter((l) => l.bbl !== bbl);
  next.news.unshift({
    q: next.month, kind: "deal",
    text: `Lease buyouts · ${rec.address} · ${n} tenant${n === 1 ? "" : "s"}, `
      + `${(sf / 1000).toFixed(1)}k sf for ${money(total)}, at ${((BUYOUT_PREMIUM - 1) * 100).toFixed(0)}% over the remaining contracts. `
      + `Building vacant; leasing halted.`,
  });
  return { s: next, msg: `Vacated · ${money(total)}` };
}

/** Stop or restart letting a building — the switch you throw before a demolition. */
/** Set (or clear, with 0) the smallest new tenancy the landlord will sign at this deed. */
export function setMinLeaseSf(s: GameState, bbl: string, sf: number): GameState {
  const h = s.holdings[bbl];
  if (!h || h.groundLeased) return s;
  const next: GameState = cloneState(s);
  const v = Math.max(0, Math.round(sf));
  // From next month's tours on; letters already on the desk are yours to answer.
  next.holdings[bbl].minLeaseSf = v > 0 ? v : undefined;
  return next;
}

/**
 * THE SAME FLOOR ON EVERY BUILDING, AND ON EVERY ONE YOU ADD. A portfolio of
 * office buildings is usually run to one rule — "nothing under a full floor",
 * "no deals under 5,000 feet" — and setting it deed by deed was a chore that
 * grew with the book. This writes the floor to every deed that lets space
 * commercially (ground-leased fee is someone else's building) and keeps it
 * as the house default, so a building bought or delivered later opens on it.
 * Each building can still be set apart on its own desk afterwards. 0 clears
 * the floor everywhere and the default with it.
 */
export function setMinLeaseSfAll(s: GameState, sf: number): GameState {
  const v = Math.max(0, Math.round(sf));
  const next: GameState = cloneState(s);
  for (const h of Object.values(next.holdings)) {
    if (h.groundLeased) continue;
    h.minLeaseSf = v > 0 ? v : undefined;
  }
  next.minLeaseDefault = v > 0 ? v : undefined;
  return next;
}

export function setLeasingHold(s: GameState, bbl: string, on: boolean): GameState {
  const h = s.holdings[bbl];
  if (!h || h.groundLeased) return s;
  const next: GameState = cloneState(s);
  next.holdings[bbl].leasingHold = on || undefined;
  if (on) next.lois = next.lois.filter((l) => l.bbl !== bbl);
  return next;
}

/**
 * WHAT A BUYER TAKES OFF THE PRICE FOR THE ROLL THAT IS ABOUT TO ROLL.
 *
 * An appraiser running a DCF does not capitalise a tenant with nine months
 * left as if they were a bond. They ask whether the tenant renews and, where
 * the answer is probably not, they carry the downtime, the fit-out and the
 * commission it takes to re-let the space. This engine capitalised every
 * contract to its last day and then dropped the mark by a third the month the
 * lease ended — measured 55 one-month moves of more than 35% across three
 * campaigns, most of them a known expiry landing. The reserve is the expected
 * re-letting cost of every commercial lease inside twelve months, weighted by
 * the renewal read the leasing desk already prints (`renewalIntent`): downtime
 * at `reletMonths`, TI at the middle of the market's ask band over an
 * ordinary five-year re-let (the same draw a new letter makes), a 4.5%
 * commission. It fades in over the final year so the mark glides toward the
 * expiry instead of falling off it. Flats are let unit by unit off the roll and
 * carry no such cliff; a tenant already in default is already in the mark.
 */
export function rolloverReserve(s: GameState, rec: ParcelRecord, h: Holding, parcels: ParcelTable): number {
  if (h.groundLeased || !h.tenants.length) return 0;
  let reserve = 0;
  for (const t of h.tenants) {
    if (t.defaulted) continue;
    // A tenant who has served notice is already out of the mark (value.ts).
    if (t.nonRenewM !== undefined || t.leavingFor) continue;
    const left = t.endM - s.month;
    if (left <= 0 || left > 12) continue;
    const use = (t.use ?? rec.class) as BuiltClass;
    if (use === "multifamily") continue;
    const p = clamp(renewalIntent(s, rec, h, t, parcels).p, 0, 1);
    if (p >= 0.999) continue;
    const [lo, hi] = tiBandPsfYr(s, rec, h, use);
    const termYrs = 5;
    const rent = Math.max(t.rentPsf, managedRentPsfYr(rec, s.econ, h, use));
    const downtime = rent * t.sf * (reletMonths(use) / 12);
    // The same allowance a new letter writes for these feet today: second
    // generation (the outgoing tenant's fit-out is what the next one tours),
    // on the fit-out curve, at today's construction cost. This used the raw
    // band in base-year dollars at full pressure, a different number from the
    // one the letter would carry — two answers to one quantity.
    // (fitOutPsf: the middle of the band, as the letter now writes it; the
    // concession market's share is in the package, not the allowance)
    const ti = ((lo + hi) / 2) * termYrs * t.sf;
    const lc = rent * t.sf * termYrs * 0.045;
    const ramp = 0.35 + 0.65 * (1 - left / 12);
    reserve += (1 - p) * (downtime + ti + lc) * ramp;
  }
  return Math.round(reserve);
}
registerRolloverReader(rolloverReserve);

/**
 * WHAT A LETTER IS WORTH, AND WHAT IT LEAVES (ui-revamp/UI_IMPROVEMENTS_PLAN.md
 * §3). Arithmetic on the letter's own terms and the holding's roll, no new
 * model, so the Deals card and anything else read one answer:
 * - `contract`: the rent the paper pays over its term, face rent stepping by
 *   its bump each lease year (bumpOf), nothing in the free months;
 * - `occAfter` / `waltAfter`: the building's lettable occupancy
 *   (occupancyRead) and WALT (walt) with the letter signed. A renewal moves
 *   its tenant's end date; an expansion adds feet to the tenant's lease and
 *   ends with it (coterminous); a new letter adds a lease from this month.
 */
export function loiOutcome(rec: ParcelRecord, h: Holding, loi: LOI, month: number): { contract: number; occAfter: number; waltAfter: number } {
  const bump = bumpOf(loi) / 100;
  let contract = 0;
  for (let m = Math.max(0, loi.freeM); m < loi.termM; m++) contract += (loi.rentPsf * Math.pow(1 + bump, Math.floor(m / 12)) / 12) * loi.sf;
  const tenants = h.tenants.map((t) => ({ ...t }));
  const own = loi.tenantIdx !== undefined ? tenants[loi.tenantIdx] : undefined;
  if (loi.kind === "renewal" && own) own.endM = month + loi.termM;
  else tenants.push({ ...(own ?? tenants[0] ?? {}), name: loi.name, sf: loi.sf, rentPsf: loi.rentPsf, use: loi.use ?? own?.use, endM: loi.kind === "expansion" && own ? own.endM : month + loi.termM } as Holding["tenants"][number]);
  const h2: Holding = { ...h, tenants };
  return { contract, occAfter: occupancyRead(rec, h2).lettableOcc, waltAfter: walt(h2, month) };
}
