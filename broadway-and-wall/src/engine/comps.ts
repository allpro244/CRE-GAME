// THE COMPS SHEET.
//
// The game could tell you what the city's vacancy was doing and what your own
// buildings were worth, and it could not tell you what anything had actually
// traded for. That is backwards. An appraisal is an opinion; a closed sale is
// a fact, and forming a view out of facts is most of what this job is.
//
// Every deed that moves is recorded here — price, price per foot, the going-in
// cap rate on the price actually paid, who bought and who sold. Two things
// come out of it that nothing else in the game provides:
//
//   • A read on the market that is not the engine telling you the answer. If
//     office is trading at 5.1% this year and traded at 6.4% three years ago,
//     you can see the repricing in the prints rather than in a stat block.
//   • A read on the other firms. A shop that has bought nine buildings in
//     eighteen months is levering into the top and you can watch them do it;
//     one that has printed four sales in a row is getting out.
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { Condition, GameState, Sector } from "./types";
import type { Disclosure } from "./value";
import type { PlanKind } from "./firmMind";
import { initialCondition, noiAfterTaxYr, holdingNOIYr, asIfOwned, disclosureFor, landPsfNow, landRead, resolveRec, assetValue, LAND_CREDIBILITY } from "./value";
import { industryStress } from "./market";
import { recordPropertyEvent } from "./history";
import { printTrade, printLandTrade } from "./propmarket";

export interface Comp {
  m: number;            // month it closed
  bbl: string;
  address: string;
  cls: string;
  price: number;
  sf: number;           // building area; 0 for dirt
  psf: number;          // $/sf of building, or of LAND when there is no building
  capRate: number;      // going-in on the price actually paid; 0 for land
  buyer: string;
  seller: string;
  distress?: boolean;
  /**
   * NEVER EXPOSED TO THE MARKET. A deed is a deed and this one is real, but
   * the price was never tested — no marketing, no second bidder, no evidence
   * anybody else would have paid it. An appraiser takes an off-market print
   * and weights it down for exactly that reason; they do not throw it away,
   * because it is still somebody's money. See `tickLandComps`.
   */
  offMarket?: boolean;
  /**
   * THE APPRAISAL THIS LOT CARRIED ON THE DAY IT CLOSED — dirt only.
   *
   * A comp is a price at a date. Comparing it to an appraisal at a DIFFERENT
   * date measures the months in between and calls the answer location. See
   * `tickLandComps`, which divided by it and got the sign backwards for it.
   */
  mark?: number;
  /**
   * SOLD BY A SELLER AGAINST A DEADLINE — dirt only (2026-11-21): the listing's
   * reason was a fund's life, a merchant builder's exit, a non-core disposal,
   * an estate or a deleveraging (anything but "voluntary"; a receiver's sale is
   * `distress`). A real price under compulsion: evidence, adjusted and
   * down-weighted by what the tape shows such sales do (landForcedRead).
   */
  forced?: boolean;
  /**
   * WHAT THE INCOME APPROACH SAID THIS LOT WAS WORTH ON THE DAY IT CLOSED,
   * $/sf of land — dirt only (2026-12-08): the builder's residual where it
   * would build, else the holder's car park and option (value.ts readLand,
   * LandRead.income). The comps desk reads a land print as its price over
   * this; see `tickLandComps`.
   */
  inc?: number;
  /**
   * WHAT THE INDEX SAID IT WAS WORTH, AND THE INDEX, on the day it closed —
   * buildings only (2026-10-16). The cap-rate index follows where the
   * market's sales actually clear (market.ts): a print under the model's
   * value is the market saying yields are higher than the index thinks.
   */
  mv?: number; capAt?: number;
}

export const MAX_COMPS = 240;
/** The sales tape's window: this year's twelve months and last year's, for a year-on-year read. [D: two years is what a Y/Y change needs] */
export const SALES_TAPE_M = 24;

/**
 * Record a closed sale. Called from every path where a deed moves — the
 * player buying, the player selling, and the street trading with itself —
 * because a comps sheet with only some of the trades in it is worse than none.
 */
export function recordComp(
  s: GameState, parcels: ParcelTable, rec: ParcelRecord, price: number,
  buyer: string, seller: string, distress?: boolean, condition?: Condition,
  offMarket?: boolean,
  /** the plan a firm bought it for (rivals.ts rivalBuys): a price for another use is no cap print (propmarket.ts printTrade) */
  plan?: PlanKind,
) {
  if (!rec || price <= 0) return;
  recordPropertyEvent(s, rec.bbl, {
    kind: "trade",
    party: buyer,
    otherParty: seller,
    amount: Math.round(price),
    outcome: distress ? "distress sale" : offMarket ? "off-market" : "marketed",
  });
  if (!s.comps) s.comps = [];
  const built = rec.class !== "land" && rec.bldgArea > 0;
  const cond = condition ?? initialCondition(rec);
  // A COMP IS A FACT, AND SO IS THE CAP RATE ON IT.
  //
  // "The going-in cap rate on the price actually paid" was half a promise: the
  // price was real and the income was the class model's guess, computed from a
  // ParcelRecord that cannot see a rent roll. Measured over 3,195 buildings,
  // that guess ran 89% occupancy against real rolls at 69% — so the comps
  // sheet, the only place in this game that reports facts rather than
  // opinions, was printing a market whose yields nobody had earned.
  //
  // The roll comes from whichever side of the trade has it: the deed that just
  // moved, or the offering memorandum it moved out of. Either way it is
  // re-assessed at the price actually paid, because a sale reassesses — which
  // is what makes this the GOING-IN cap and not the seller's in-place cap.
  const h = s.holdings[rec.bbl];
  const d: Disclosure | null = h
    ? { roll: h.tenants, occ: h.occ, cond: condition ?? h.condition }
    : disclosureFor(s, rec.bbl);
  const noi = !built ? 0
    : d ? holdingNOIYr(rec, s.econ, asIfOwned(s, rec.bbl, price, d, rec), s.month)
    : noiAfterTaxYr(rec, s.econ, cond, price);
  const px = Math.round(price);
  // a lot sold against a deadline: the listing it sold out of says so
  const li = built || distress ? undefined : s.listings?.find((l) => l.bbl === rec.bbl);
  const forced = !!li?.reason && li.reason !== "voluntary";
  s.comps.push({
    m: s.month,
    bbl: rec.bbl,
    address: rec.address,
    cls: rec.class,
    price: px,
    sf: built ? rec.bldgArea : 0,
    psf: built ? price / Math.max(1, rec.bldgArea) : price / Math.max(1, rec.lotArea),
    capRate: built && price > 0 ? +((noi / price) * 100).toFixed(2) : 0,
    buyer, seller,
    distress: distress || undefined,
    offMarket: offMarket || undefined,
    ...(forced ? { forced: true } : {}),
    // Stamped here because here is the only place that knows the date. Every
    // one of the twelve callers hands in a resolveRec'd record, so this is
    // bit-for-bit the number `tickLandComps` would have computed for this lot
    // this month — and unlike that one, it does not keep moving afterwards.
    mark: built ? undefined : landPsfNow(rec, s.econ) || undefined,
    inc: built ? undefined : +landRead(rec, s.econ).income.toPrecision(6) || undefined,
    ...(built ? { mv: Math.round(assetValue(rec, s.econ, cond)), capAt: +(s.econ.capRate?.[rec.class as "office"] ?? 0).toFixed(3) } : {}),
  });
  // Rolling sheet vs century volume. The buffer stays short for the UI; the
  // counters keep every print that ever closed so a long-horizon report is not
  // capped at MAX_COMPS (a fake ceiling on street activity — CLAUDE.md).
  // ...AND IT IS THE MARKET'S CAP RATE: every building that closes is a
  // print on the cap tape the class read is taken from (propmarket.ts).
  if (built) printTrade(s, parcels, rec, price, buyer, seller, cond, distress, offMarket, plan);
  // ...AND EVERY LAND PRINT IS ON THE LAND INDEX'S TAPE, weighted by the same
  // rule the comps desk reads it by (landEvidenceWeight): one tape, one answer.
  else {
    const c = s.comps[s.comps.length - 1];
    printLandTrade(s, rec, price * landEvidenceAdj(c, s.econ), buyer, landEvidenceWeight(c, s.econ));
  }
  s.compsTotal = (s.compsTotal ?? 0) + 1;
  s.compsVolume = (s.compsVolume ?? 0) + px;
  // THE SALES YEAR (Markets › Today, 2026-12-08): every building that closed
  // in the last two years, kept by AGE, never by count, so a twelve-month
  // read of the market (salesYear) cannot report the comps sheet's cap. Land
  // trades too, as k "land" with sf the LOT (Markets › Land, M8).
  if (built || rec.lotArea > 0) {
    const t = (s.salesTape ??= []);
    t.push({ m: s.month, k: built ? rec.class : "land", price: px, sf: built ? rec.bldgArea : rec.lotArea, ...(distress ? { d: 1 as const } : {}) });
    const cut = s.month - SALES_TAPE_M;
    let i = 0;
    while (i < t.length && t[i].m <= cut) i++;
    if (i > 0) t.splice(0, i);
  }
  if (s.comps.length > MAX_COMPS) s.comps.splice(0, s.comps.length - MAX_COMPS);
}

/**
 * What the market has actually been paying for a class, over a window of
 * months. Returns null when there are too few prints to say anything — which
 * is itself the answer, and far more honest than averaging two trades and
 * calling it a market.
 */
export function compStats(s: GameState, cls: string, months = 36) {
  const since = s.month - months;
  // Dirt trades far more often than buildings do in a town still filling in,
  // and a comps sheet that silently dropped every land sale was hiding most
  // of the market. Land has no cap rate; it has a price per foot of LOT, and
  // that is exactly the number a developer is trying to read.
  const land = cls === "land";
  const rows = (s.comps ?? []).filter((c) => c.m >= since && c.cls === cls && (land ? c.sf === 0 : c.sf > 0));
  if (rows.length < 3) return null;
  const caps = rows.map((c) => c.capRate).filter((x) => x > 0).sort((a, b) => a - b);
  const psfs = rows.map((c) => c.psf).sort((a, b) => a - b);
  const mid = (a: number[]) => (a.length ? a[Math.floor(a.length / 2)] : 0);
  return {
    n: rows.length,
    medCap: mid(caps),
    medPsf: mid(psfs),
    volume: rows.reduce((a, c) => a + c.price, 0),
    distressShare: rows.filter((c) => c.distress).length / rows.length,
  };
}

/**
 * THE BUILDING SALES MARKET OVER TWELVE MONTHS: trades, dollar volume, the
 * median price per foot and its change on the twelve months before, and the
 * share sold by a receiver. Read from `salesTape`, which is kept by age, so
 * the count is the market's and never the comps sheet's 240-print cap.
 * `since` is the first month the tape covers (a save older than the tape
 * starts it the month it loaded); a window that starts after month−12 is
 * reported as partial by the caller.
 */
export function salesYear(s: GameState, k?: string): { n: number; vol: number; medPsf: number; medPsfPrev: number | null; distShare: number; since: number } {
  // with no class asked for, buildings only: land is read as k "land"
  const t = (s.salesTape ?? []).filter((c) => (k ? c.k === k : c.k !== "land"));
  const now = t.filter((c) => c.m > s.month - 12), prev = t.filter((c) => c.m <= s.month - 12);
  const med = (xs: typeof t) => {
    const a = xs.filter((c) => c.sf > 0).map((c) => c.price / c.sf).sort((x, y) => x - y);
    return a.length ? (a.length % 2 ? a[a.length >> 1] : (a[a.length / 2 - 1] + a[a.length / 2]) / 2) : 0;
  };
  return {
    n: now.length,
    vol: now.reduce((a, c) => a + c.price, 0),
    medPsf: med(now),
    medPsfPrev: prev.length >= 3 ? med(prev) : null,
    distShare: now.length ? now.filter((c) => c.d).length / now.length : 0,
    since: s.salesTapeFrom ?? 0,
  };
}

/**
 * Who has been buying and who has been selling, over a window.
 *
 * NAMED PARTICIPANTS ONLY. Half the counterparties in the ledger are
 * placeholders — "a private owner", "a listed seller", "a distressed buyer" —
 * and aggregating them produced a row for the anonymous public reading
 * "getting out, ask why before you buy what they are selling", which is
 * nonsense dressed as insight. A read on a firm is only worth having when
 * there is a firm to read.
 */
export function compFlows(s: GameState, months = 36) {
  const named = new Set<string>([s.firm?.short ?? "You", ...(s.rivals ?? []).map((r) => r.name)]);
  const since = s.month - months;
  const by = new Map<string, { bought: number; sold: number; boughtN: number; soldN: number }>();
  const at = (k: string) => {
    let e = by.get(k);
    if (!e) { e = { bought: 0, sold: 0, boughtN: 0, soldN: 0 }; by.set(k, e); }
    return e;
  };
  for (const c of s.comps ?? []) {
    if (c.m < since) continue;
    if (named.has(c.buyer)) { const e = at(c.buyer); e.bought += c.price; e.boughtN++; }
    if (named.has(c.seller)) { const e = at(c.seller); e.sold += c.price; e.soldN++; }
  }
  return [...by.entries()]
    .map(([name, v]) => ({ name, ...v, net: v.bought - v.sold }))
    .sort((a, b) => (b.bought + b.sold) - (a.bought + a.sold));
}

/**
 * WHAT YOUR RENT ROLL DOES FOR A LIVING, across the whole book.
 *
 * The single most important number a landlord can know about themselves and
 * the game had no way to compute it. Concentration is not a per-building
 * property: you can own twelve diversified buildings and still be sixty per
 * cent finance, and when finance turns you find that out all at once.
 */
export function portfolioIndustries(s: GameState) {
  const by = new Map<Sector, { income: number; sf: number; tenants: number }>();
  let total = 0;
  for (const h of Object.values(s.holdings)) {
    for (const t of h.tenants) {
      const annual = t.rentPsf * t.sf;
      total += annual;
      const e = by.get(t.sector) ?? { income: 0, sf: 0, tenants: 0 };
      e.income += annual; e.sf += t.sf; e.tenants++;
      by.set(t.sector, e);
    }
  }
  const rows = [...by.entries()]
    .map(([sector, v]) => ({
      sector,
      ...v,
      share: total > 0 ? v.income / total : 0,
      stress: industryStress(s.econ, sector),
      mom: s.econ.industryMom?.[sector] ?? 0,
      phase: s.econ.industryPhase?.[sector] ?? "steady",
    }))
    .sort((a, b) => b.income - a.income);
  // The share of your income sitting in trades that are currently contracting
  // — the number that says how bad the next two years are going to be.
  const atRisk = rows.reduce((a, r) => a + r.share * r.stress, 0);
  return { rows, total, top: rows[0] ?? null, atRisk };
}

/**
 * WHAT THE STREET IS ACTUALLY PAYING FOR DIRT — the comparable land sales.
 *
 * Dirt has no income of its own worth the name and no replacement cost; what
 * anybody knows about a lot's price is what can be built on it (the residual,
 * value.ts) and what the lots around it have been fetching. This is the
 * second half: every arm's-length land print in a district, read the way an
 * appraiser reads a land comp sheet, published for value.ts readLand to
 * reconcile with the residual (LAND_CREDIBILITY).
 *
 *   - THE UNIT IS THE LOT'S OWN INCOME APPROACH (2026-12-08). A print is
 *     read as its price over what the income approach said that lot was
 *     worth the day it closed (Comp.inc: the builder's residual where it
 *     would build, else the car park and the option), and a lot is priced at
 *     the district's ratio times its own income approach (value.ts readLand).
 *     So the sales say how the street's money stands against the residual,
 *     and the residual says which lots are like which: an appraiser adjusts a
 *     comparable for its highest and best use before carrying it to the
 *     subject (The Appraisal of Real Estate, 15th ed., ch. 17-18: land sales
 *     comparison, adjustments for use and development potential). It was
 *     price per foot of zoned envelope, which adjusts for density and not for
 *     whether anything pencils: the lots that sell are the ones a builder can
 *     use, and their price per buildable foot was carried to every lot in
 *     the district. Measured on a Great City / Frontier career (seed 20051,
 *     years 1-6): by year four 119-125 of ~120 sampled vacant lots were
 *     priced off the sales, at a median 2.6-3.0x the most the keenest firm in
 *     each lot's own land room would pay and 5-12x its builder's residual,
 *     off fifteen marketed sales in six years.
 *   - THE RATIO NEEDS NO CPI: price and income are of the same day.
 *     Old prints fade: each is weighted by its age at a
 *     one-year half-life: lenders' appraisal rules want comparables closed
 *     inside twelve months and older ones explained (Fannie Mae Selling
 *     Guide B4-1.3-08). Past five years a print carries 3% of its weight and
 *     is dropped. So a district whose buyers have walked away loses its comps
 *     as they age and its dirt drifts to what the residual and the holder say
 *     — the old no-bid decay and the holders' capitulation were two halves of
 *     that, and neither reached a lot nobody could build on.
 *   - WHAT IS NOT A PRINT (landEvidenceWeight). A distress sale is the
 *     price of the compulsion (USPAP market value: neither party under
 *     compulsion). An off-market
 *     deed counts at reduced weight — most of it when it paid over the
 *     appraisal (an assembler's premium leaks), a third when it paid under
 *     (a favour, an estate).
 *
 * The median, weighted, so one assemblage premium or one wild print cannot set
 * a district's price; no clamp on it. It draws no random numbers.
 *
 * THE OPENING SEED. Before any dirt has traded, the opening survey read at
 * the map's location texture stands in as one district's worth of prints
 * (LAND_CREDIBILITY) dated at the opening, ageing like any print
 * (`econ.landSeedW`). It is evidence, never a floor, and it is gone in a few
 * years.
 *
 * This replaced a per-district multiplier on the generator's stamped land
 * price (`landAdj`, clamped [0.25, 4]) under a floor at 0.30 x that stamp,
 * which priced 59% of the vacant lots; the variance multiplier (x1.22) and
 * the holders' capitulation wrote the same multiplier. `landAdj` is no longer
 * written; an old save's values only scale its opening seed.
 */
const LAND_HALF_LIFE_M = 12;   // Fannie Mae B4-1.3-08: comparables closed inside twelve months
const LAND_MAX_AGE_M = 60;     // five half-lives: 3% of a print's weight
export function tickLandComps(s: GameState, parcels: Record<string, ParcelRecord>) {
  // Appraisals are quarterly work. Nobody re-marks a book every month.
  if (s.month % 3 !== 0) return;
  const e = s.econ;
  // the opening seed ages from the first quarter this desk sits
  if (e.landSeedM === undefined) e.landSeedM = s.month;
  const seedAge = s.month - e.landSeedM;
  e.landSeedW = seedAge > LAND_MAX_AGE_M ? 0 : +(LAND_CREDIBILITY * Math.pow(0.5, seedAge / LAND_HALF_LIFE_M)).toPrecision(6);

  e.landForced = landForcedRead(s);
  const byDist = new Map<string, { v: number; w: number }[]>();
  for (const c of s.comps ?? []) {
    const age = s.month - c.m;
    if (c.sf !== 0 || age < 0 || age > LAND_MAX_AGE_M || !(c.price > 0)) continue;
    const kind = landEvidenceWeight(c, e);
    if (!(kind > 0)) continue;
    const rec = resolveRec(parcels, s, c.bbl);
    if (!rec || !(rec.lotArea > 0)) continue;
    // a print from before the comps desk stamped the income approach is not read
    if (!(c.inc !== undefined && c.inc > 0)) continue;
    const r = c.price * landEvidenceAdj(c, e) / (c.inc * rec.lotArea);
    if (!(r > 0) || !Number.isFinite(r)) continue;
    const w = kind * Math.pow(0.5, age / LAND_HALF_LIFE_M);
    const d = rec.district ?? "—";
    let g = byDist.get(d);
    if (!g) { g = []; byDist.set(d, g); }
    g.push({ v: r, w });
  }
  const out: NonNullable<typeof e.landComps> = {};
  for (const [d, g] of byDist) {
    const w = g.reduce((a, x) => a + x.w, 0);
    if (!(w > 0)) continue;
    out[d] = { r: +weightedMedian(g).toPrecision(6), w: +w.toPrecision(4), n: g.length };
  }
  e.landComps = out;
}

/**
 * WHAT A DEADLINE DOES TO A LAND PRICE, read off the town's own tape, quarterly.
 *
 * Market value assumes neither party under compulsion (USPAP, Definitions;
 * IVS 104 market value: "without compulsion"), so a sale against a deadline is
 * not market value as it stands. Appraisers do not throw such a sale away when
 * the market is thin: they adjust it to market terms and give it less weight
 * in the reconciliation (The Appraisal of Real Estate, 15th ed., ch. 18-19,
 * conditions-of-sale adjustment; Interagency Appraisal and Evaluation
 * Guidelines 2010 on distressed comparables). Both numbers here are measured,
 * not asserted, on the arm's-length land prints of the last five years, each
 * as its price over the appraisal on the day it closed (`mark`):
 *
 *   - THE ADJUSTMENT is the conditions-of-sale gap: the median marketed print's
 *     price/appraisal over the median forced one's. A forced print is restated
 *     by it, as an appraiser restates a comp to the subject's terms.
 *   - THE WEIGHT is its precision against a marketed print's: the scatter of
 *     marketed prints over the scatter of forced ones (inverse-variance
 *     weighting; each scatter a robust one, 1.4826 x the median absolute
 *     deviation of log price/appraisal). Bounded at 1 by definition: a sale
 *     under compulsion cannot be better evidence of market value than a free one.
 *
 * Until the tape holds LAND_CREDIBILITY prints of each kind there is nothing
 * to adjust a forced sale by, and it carries no weight — an appraiser does not
 * use a distressed comp it cannot adjust. Measured on two seeds' first ten
 * years (this change, 2026-11-21): forced land sales (merchant exits, fund lives, non-core) closed
 * at a median 0.56-0.85 of appraisal against 1.10-1.13 for marketed ones.
 */
function landForcedRead(s: GameState): { adj: number; w: number; nF: number; nM: number } | undefined {
  const free: number[] = [], forced: number[] = [];
  for (const c of s.comps ?? []) {
    const age = s.month - c.m;
    if (c.sf !== 0 || c.distress || c.offMarket || age < 0 || age > LAND_MAX_AGE_M) continue;
    if (!(c.price > 0) || !(c.mark && c.mark > 0) || !(c.psf > 0)) continue;
    (c.forced ? forced : free).push(Math.log(c.psf / c.mark));
  }
  if (free.length < LAND_CREDIBILITY || forced.length < LAND_CREDIBILITY) return undefined;
  const med = (a: number[]) => { const x = [...a].sort((p, q) => p - q); const n = x.length; return n % 2 ? x[(n - 1) / 2] : (x[n / 2 - 1] + x[n / 2]) / 2; };
  const scale = (a: number[]) => { const m = med(a); return 1.4826 * med(a.map((v) => Math.abs(v - m))); };
  const sF = scale(forced), sM = scale(free);
  const adj = Math.exp(med(free) - med(forced));
  const w = sF > 0 ? Math.min(1, (sM * sM) / (sF * sF)) : 1;
  if (!Number.isFinite(adj) || !Number.isFinite(w)) return undefined;
  return { adj: +adj.toPrecision(4), w: +w.toPrecision(4), nF: forced.length, nM: free.length };
}

/** A land print's price restated to market terms: a forced sale by the tape's conditions-of-sale gap (landForcedRead), anything else as it closed. */
export function landEvidenceAdj(c: Pick<Comp, "forced" | "distress">, e: { landForced?: { adj: number } }): number {
  return c.forced && !c.distress ? e.landForced?.adj ?? 1 : 1;
}

/**
 * HOW MUCH A LAND PRINT IS WORTH AS EVIDENCE — the one rule for the comps desk
 * (tickLandComps, what value.ts reconciles with the residual) and the land
 * index's tape (propmarket.ts printLandTrade), so the two read land off the
 * same prints at the same weights.
 *
 *   - A distress sale is the price of the compulsion, not of the land
 *     (USPAP market value: neither party under compulsion). Weight 0.
 *   - An off-market deed is a real price nobody tested: most of its weight
 *     when it paid over the appraisal (an assembler's premium leaks), a third
 *     when under (a favour, an estate). [K: stated weights, as before]
 *   - A sale against a deadline (`forced`): the weight the tape measures for
 *     it (landForcedRead), 0 until it can; its price is restated
 *     (landEvidenceAdj).
 *   - Anything else, marketed and closed: 1.
 */
export function landEvidenceWeight(c: Pick<Comp, "distress" | "offMarket" | "psf" | "mark" | "forced">, e: { landForced?: { w: number } }): number {
  if (c.distress) return 0;
  if (c.forced) return e.landForced?.w ?? 0;
  if (!c.offMarket) return 1;
  const ratio = c.mark && c.mark > 0 ? c.psf / c.mark : 1;
  return ratio >= 1 ? 0.75 : 0.35;
}

/** The weighted median: the value at which half the weight lies on each side. */
function weightedMedian(xs: { v: number; w: number }[]): number {
  const s = [...xs].sort((a, b) => a.v - b.v);
  const half = s.reduce((a, x) => a + x.w, 0) / 2;
  let acc = 0;
  for (const x of s) { acc += x.w; if (acc >= half) return x.v; }
  return s[s.length - 1]?.v ?? NaN;
}
