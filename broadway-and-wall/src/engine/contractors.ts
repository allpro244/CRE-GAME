// NAMED GENERAL CONTRACTORS (ONE_ECONOMY_PLAN.md step 8; FORMULA_LEDGER item 16).
//
// The construction cost index was inputs x (1 + a bid premium), and the
// premium was an equation of the town's crew utilisation: a number set from
// the top. Now a handful of named general contractors hold the town's crews
// between them, each with its own backlog, its own capital and its own
// overhead. Every job that breaks ground — yours, a rival's, the street's —
// goes out to tender, each contractor bids it from its OWN order book and
// the input costs of the day, the lowest bid wins, and the city's cost index
// is the average of the winning bids. A plan is priced on the tender of its
// own job, and the job signs at that bid the day it breaks ground
// (tenderQuote, signContract). One more builder bids every tender from
// outside the town, at a price that does not depend on the town's order
// book (OUT_OF_TOWN): it is what a job too big for the locals is let at. A contractor that won too much in a
// boom carries a crew it cannot feed when the work dries up, bids under cost
// to keep it, loses money and fails; its jobs are re-tendered and its men
// leave the trade.
//
// WHAT A BID IS. Direct cost (the inputs: on-site labour at the town's wage,
// less what the trades learn; materials at the nation's prices and its oil)
// times one plus the contractor's markup:
//
//   markup = OHP + BID_SLOPE x (its utilisation with this job - 1) + its estimate's error
//
//   OHP        0.12  overhead and profit at a fully booked book: GC general
//                    conditions plus fee run 10-15% of direct cost (RSMeans
//                    O&P) [S]
//   BID_SLOPE  0.35  the markup per unit of excess utilisation — the same
//                    calibration the bid premium carried (market.ts, the
//                    2009-11 and 2021-22 anchors: bids 10-15% under cost in a
//                    lull, 15-30% over in a boom) [K, calibrated]
//   BID_SD     0.06  one contractor's estimate against another's on the same
//                    drawings: the coefficient of variation of bids on a
//                    tender is about 6-8% (Skitmore 1991; Ballesteros-Pérez
//                    et al. 2013) [S]
//
// The index is the average winning markup over about eight months (bids
// reprice on every tender; the Turner and Rider Levett Bucknall indices are
// built from a quarter's bids), and each month the contractors also quote one
// standard reference job — the tender an index survey prices — so a month
// with no awards still has a price.
//
// THE MONEY. A contractor earns its winning markup on the work it puts in
// place each month (the contract value spread over the build), the index
// markup on its share of repair and fit-out (45% of construction work,
// dev.ts MAINTENANCE_SHARE), and pays overhead of OVERHEAD on what it bills
// [S: CFMA's annual survey, GC general and administrative ~3-4% of revenue;
// net margins 2-3%]: a contractor that wins work under that loses money. It opens with
// capital of a tenth of a year's capacity [S: surety underwriting, bonding
// capacity 10-20x working capital]. Under nothing, it fails. The player's
// money moves only through the player's own job budget (the change-order
// path, dev.ts), so `conserve` sees every dollar; contractors' books are
// their own, like a rival's.
//
// [S] a fact with a source, [D] derived, [K] a shape parameter (CLAUDE.md).
import type { BuiltClass, DevSetback, Econ, GameState } from "./types";
import { BUILT_CLASSES, mleg } from "./types";
import { HARD_COST_PSF, SOFT_COST, CONTINGENCY, siteSeason } from "./value";
import { pushNewsPublic } from "./market";
import { why, whyNation, whyOnce } from "./why";
import { normCdf } from "./negotiation";

export const OHP = 0.12, BID_SLOPE = 0.35, BID_SD = 0.06;
/** Head-office overhead (general and administrative) on what a contractor bills: CFMA's annual survey, ~3-4% of revenue [S] (not a job's general conditions, which RSMeans puts at 5-15% of cost and which sit in the bid). */
export const OVERHEAD = 0.035;
/** Net margin on repair and service work [S: CFMA, GC net margins 2-3%]. */
export const MAINT_NET = 0.02;
export const CAPITAL_YEARS = 0.10;
/** How fast the index follows its winning bids: an eight-month memory [K]. */
export const INDEX_RHO = 0.12;
/** Crews a contractor's share drifts toward its share of the work over, months [K: crews follow the order book over about three years]. */
export const SHARE_TAU_M = 36;
/** A failed contractor's crews: half find another contractor, half leave the trade (US construction lost ~30% of its workforce 2006-11) [K]. */
export const CREW_LEAVE = 0.5;
/** How many general contractors a town like this carries, and the most a newcomer starts with. */
export const N_GC = 5, ENTRANT_SHARE = 0.08;
/**
 * BONDING CAPACITY. A public or institutional job needs a performance bond,
 * and a surety writes a contractor about 10-20x its working capital in total
 * backlog [S: surety underwriting practice]; 25x here counts its net worth
 * beyond working capital. A contractor whose book would pass that does not
 * bid, which is what stops one firm taking the town's whole order book, and
 * what a loss-making year costs it beyond the loss.
 */
export const BOND_MULT = 25;
/**
 * THE OUT-OF-TOWN BUILDER (2026-12-09). The town's own contractors were the
 * only bidders, so a job they were too booked for had no other price: each
 * bid climbs BID_SLOPE for every unit its book runs past its crews, without
 * limit. Measured on the reference town (seed 12007, eight years): a 26,000
 * sf job bid about at the index, 130,000 sf 23-41% over direct cost, 260,000
 * sf (half the town's whole construction workforce) 34-62%; a 38,600 sf
 * office in a browser game's second month drew a lowest bid of 44%. BID_SLOPE
 * was calibrated on bids 10-15% under cost in a lull and 15-30% over in a
 * boom; 44-62% is the line run past everything it was fitted to.
 *
 * What bounds it in life is that the trade is not closed. A regional or
 * national builder will take a job the locals cannot staff: it brings its
 * crews and pays them to live away from home. Its price does not depend on
 * how booked this town is; it is the same direct cost, the same overhead and
 * profit, plus the travel:
 *
 *   TRAVEL = labour's share of hard cost x per diem / a day's loaded pay
 *          = 0.45 x $178 / (8 h x $50.92) = 0.197
 *
 *   0.45    on-site labour's share of hard cost: the cost index's own
 *           LABOUR_SHARE (market.ts; RSMeans / BLS construction cost shares) [S]
 *   $178    the federal standard per diem for a day away, lodging $110 and
 *           meals $68 (GSA, FY2025 and FY2026 standard CONUS rate); private
 *           contractors pay travelling craft $125-180 a day [S]
 *   $50.92  an hour of construction labour to its employer, wages $35.47 and
 *           benefits $15.45 (BLS Employer Costs for Employee Compensation,
 *           construction, December 2025) [S]
 *
 * A ratio of two prices of the same year, so it holds in any year's dollars.
 * The builder bids every tender, the reference one included, with the same
 * estimating error as anybody (BID_SD), and wins when the lowest local bid is
 * above its own: about 32% over direct cost, just past the top of what the
 * local bids were calibrated on. Its crews are not the town's, so a job it
 * builds loads no local contractor's book and no local crew (dev.ts jobLoad),
 * its margin is earned outside the town (no book here, like the nation's
 * other firms), and it does not fail on this town's cycle. It is not in
 * `firms`; a job it holds carries OUT_OF_TOWN as its contractor.
 */
/** A day away, in days of a site worker's loaded pay: the $178 per diem over 8 h at $50.92 (above) [S]. */
export const PER_DIEM_DAY = 178 / (8 * 50.92);
export const TRAVEL = 0.45 * PER_DIEM_DAY;
/**
 * ...AND ITS SITE TEAM (2026-12-09). The crews are in proportion to the work;
 * the people who run a site are not. A superintendent, a project manager and
 * the site office are a job's general conditions, which run 5-15% of cost
 * (RSMeans, as OVERHEAD above) [S]: on a typical job, the midpoint. Brought
 * from out of town they live away at the same per diem (their pay taken as a
 * site worker's, which understates nothing the per diem does not) [D]. That
 * is a sum per job, not per foot, so as a markup it is this over the job's
 * load in typical jobs: 4.4% on a typical job, 17% on a 6,500 sf one. The
 * out-of-town builder was taking small jobs whenever the town was booked, at
 * the price of a large one; a national builder does not mobilise a site team
 * for a corner shop, and this is why.
 */
export const SITE_TEAM_TRAVEL = 0.10 * PER_DIEM_DAY;
/** The out-of-town builder's id on a job (`gc`), and its name. The town's own contractors are numbered from 1. */
export const OUT_OF_TOWN = -1;
export const OUT_OF_TOWN_NAME = "Continental Builders (out of town)";
const OUTSIDER: Contractor = Object.freeze({ id: OUT_OF_TOWN, name: OUT_OF_TOWN_NAME, share: 0, cash: 0, foundedM: 0, won: 0 });
/** The out-of-town builder's bid on a job of `load` typical jobs: overhead and profit, its crews' travel, its site team's travel spread over the job, and its own estimate's error. */
function outsideBid(key: string, load: number): number { return OHP + TRAVEL + SITE_TEAM_TRAVEL / Math.max(1e-6, load) + estimateError(key); }
/** Who holds a job, by the id on it: one of the town's contractors, or the out-of-town builder. Null for a contractor since gone (the job is out to tender). */
export function contractorName(e: Econ, gc: number | undefined): string | null {
  if (gc === undefined) return null;
  if (gc === OUT_OF_TOWN) return OUT_OF_TOWN_NAME;
  return e.gcs?.firms.find((f) => f.id === gc && f.failedM === undefined)?.name ?? null;
}

/** The floor area of a typical job (dev.ts TYPICAL_SF): one crew-load. */
export const GC_JOB_SF = 26_000;
/** A typical job's months in the ground (BUILD_MONTHS, stock-weighted). */
export const JOB_MONTHS = 24;

export const NAMES = [
  "Halloran Construction", "Brightman & Vane Builders", "Okafor General Contracting", "Castellan Building Co.",
  "Pruitt-Mercer Construction", "Sandoval Brothers", "Northgate Builders", "Whitcombe & Daly",
  "Lindqvist Construction", "Abernathy Structures", "Ferro Brothers Contracting", "Tallis Building Group",
];

export interface Contractor {
  id: number;
  name: string;
  /** its share of the town's construction workforce */
  share: number;
  /** capital, in the town's dollars */
  cash: number;
  foundedM: number;
  failedM?: number;
  /** jobs won, ever */
  won: number;
}
export interface ContractorBook {
  firms: Contractor[];
  /** the index's markup: the average winning bid over direct cost, smoothed */
  idx: number;
  seq: number;
  /** months since the last entrant, so a crowd does not arrive at once */
  lastEntryM: number;
  /** crews that left the trade with a failure this month (read by tickCrews) */
  crewLoss: number;
  /** capital is struck once the trades' workforce is known (tickCrews runs after the first month's index) */
  funded?: boolean;
  /** this month's winning bids, for the page and probes */
  last?: { m: number; bids: { who: string; gc: string; markup: number; sf: number }[] };
  /** contracts signed at a groundbreak since the last month's index was struck (signContract): they are winning bids too, and the index counts them */
  signed?: { who: string; gc: string; markup: number; sf: number; w: number }[];
}
/** A job's own tender, quoted: who would win it today and at what markup over direct cost, and that price against the cost index a plan is otherwise priced at. */
export interface TenderQuote { gc: number; name: string; markup: number; ratio: number }

type Job = { bbl: string; sf: number; startM: number; deliverM: number; use?: string; gc?: number; gcBid?: number; orphaned?: boolean };

/** A deterministic standard normal from a key: no stream is drawn, so tendering moves no other draw. */
function hashNormal(key: string): number {
  let h1 = 2166136261, h2 = 0x9e3779b9;
  for (let i = 0; i < key.length; i++) { const c = key.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 0x85ebca6b); }
  const u1 = ((h1 >>> 0) + 0.5) / 4294967296, u2 = ((h2 >>> 0) + 0.5) / 4294967296;
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}
function hash01(key: string): number { return 0.5 + 0.5 * Math.tanh(hashNormal(key)); }

/** The hard share of an all-in construction budget. A function, not a module-level const: value.ts sits in an import cycle with this module, and reading its constants while the bundle loads threw in the sim worker (2026-11-08). */
const hardShare = () => 1 / ((1 + SOFT_COST) * (1 + CONTINGENCY));

function book(s: GameState): ContractorBook {
  const e = s.econ;
  if (e.gcs) return e.gcs;
  const firms: Contractor[] = [];
  const unit = crewMonthValue(e);
  for (let i = 0; i < N_GC; i++) {
    // Unequal from the start: the biggest builder in a town holds a quarter
    // or so of the work, the smallest a tenth (ENR's top-contractor lists by
    // metro) [K].
    const w = 1 / (i + 1.6);
    firms.push({ id: i + 1, name: NAMES[Math.floor(hash01(`${s.seed}|gc|${i}`) * NAMES.length)], share: w, cash: 0, foundedM: s.month, won: 0 });
  }
  // distinct names
  const used = new Set<string>();
  for (const f of firms) { let k = 0; while (used.has(f.name)) f.name = NAMES[(NAMES.indexOf(f.name) + ++k) % NAMES.length]; used.add(f.name); }
  const tot = firms.reduce((a, f) => a + f.share, 0);
  for (const f of firms) f.share /= tot;
  void unit;
  e.gcs = { firms, idx: NaN, seq: N_GC, lastEntryM: s.month, crewLoss: 0 };
  return e.gcs;
}

/** What one crew bills in a month at direct cost: a typical job's hard cost over its months in the ground. */
function crewMonthValue(e: Econ): number {
  return GC_JOB_SF * HARD_COST_PSF.office * (e.costInputIdx ?? e.costIdx ?? 1) / JOB_MONTHS;
}
/** The town's construction workforce, in crew-loads (dev.ts tickCrews). */
function workforce(e: Econ): number { return Math.max(1, e.crewWorkforce ?? 10); }
/** Work every contractor is pricing against that is not a job of its own: its share of the repair and fit-out load and of the orders queued for a crew (dev.ts tickCrews). */
function steady(e: Econ): number { return Math.max(0, (e.crewSteady ?? 0) + (e.crewOwed ?? 0)); }

function liveJobs(s: GameState): { job: Job; who: "player" | "firm" | "street" }[] {
  const out: { job: Job; who: "player" | "firm" | "street" }[] = [];
  for (const d of Object.values(s.developments ?? {})) out.push({ job: d as unknown as Job, who: "player" });
  for (const j of s.cityJobs ?? []) if (!j.orphaned && j.startM <= s.month) out.push({ job: j as Job, who: (j as { firmId?: string }).firmId ? "firm" : "street" });
  return out;
}
const loadOf = (j: Job) => Math.max(0, j.sf ?? 0) / GC_JOB_SF;

/** Each live contractor's book this month, in crew-loads: its share of the repair work and the queue, plus the jobs it holds. */
function backlogs(s: GameState, B: ContractorBook): Map<number, number> {
  const st = steady(s.econ);
  const m = new Map<number, number>();
  for (const f of B.firms) if (f.failedM === undefined) m.set(f.id, f.share * st);
  for (const { job } of liveJobs(s)) if (job.gc !== undefined && m.has(job.gc)) m.set(job.gc, m.get(job.gc)! + loadOf(job));
  return m;
}

/** One bidder's estimate against another's on the same drawings (BID_SD): one error per bidder per tender, whoever the bidder is. */
function estimateError(key: string): number { return BID_SD * hashNormal(key); }
/**
 * WHOSE ESTIMATE, OF WHAT (2026-12-09). A bidder's error is its reading of
 * the drawings and the site: the takeoff it measured, the subs it called, the
 * ground it priced. Asked again about the same site it gives the same reading.
 * This was keyed on the month, so the same drawings came back with a fresh
 * error every month: a 260,000 sf job's lowest bid swung from 16% to 41% over
 * direct cost on that draw alone, and a player could wait for a lucky month.
 * Keyed now on the site and its season (value.ts siteSeason, the same five-
 * year control period the site's cost draw turns over with) and the bidder.
 * What a bid still moves with month to month is real: the bidder's order book
 * (`markup`) and the inputs (the cost index).
 */
const bidKey = (s: GameState, bbl: string, who: number | "out") => `${s.seed}|bid|${bbl}|${siteSeason(bbl, s.month)}|${who}`;

/** One contractor's markup on a job of `load`, given its book. */
function markup(f: Contractor, booked: number, load: number, cap: number, key: string): number {
  const u = (booked + load) / Math.max(1e-6, f.share * cap);
  return OHP + BID_SLOPE * (u - 1) + estimateError(key);
}

/** The lowest bid on a job of `load` today, each contractor bidding from its own book; a contractor whose bonding the job would pass does not bid. */
function lowestBid(s: GameState, B: ContractorBook, live: Contractor[], booked: Map<number, number>, cap: number, unit: number, bbl: string, load: number): { f: Contractor; m: number } | null {
  let best: Contractor | undefined, bm = Infinity;
  const bondable = B.funded ? live.filter((f) => ((booked.get(f.id) ?? 0) + load) * unit * JOB_MONTHS <= BOND_MULT * Math.max(0, f.cash)) : live;
  // (A job no local contractor could bond used to be bid by all of them
  // anyway, so that it had a bidder at all. It has one now.)
  for (const f of bondable) {
    const m = markup(f, booked.get(f.id) ?? 0, load, cap, bidKey(s, bbl, f.id));
    if (m < bm) { bm = m; best = f; }
  }
  // ...and the out-of-town builder, whose price is not this town's order book
  const out = outsideBid(bidKey(s, bbl, "out"), load);
  if (out < bm) { bm = out; best = OUTSIDER; }
  return best ? { f: best, m: bm } : null;
}

/**
 * THE PRICE A JOB WOULD BE LET AT TODAY (2026-12-09). A developer has the
 * contractor's number before the loan closes: the drawings go out to tender,
 * the bids come back, and the budget and the loan are struck on the one that
 * won. The plan used to be priced at the INDEX, the town's average winning
 * bid, and the contract was then let at this job's own bid a month after
 * ground broke; the difference landed as a change order. The same quantity
 * with two answers (CLAUDE.md, fake number three), and not a small one: a
 * contractor's markup rises with how far the job overbooks its crews, so a
 * job larger than the town usually builds is let well above the average.
 * Measured on two seeds over twenty years (254 awards): under 40,000 sf the
 * contract landed 14% under to 15% over the plan (median 1% under); over
 * 40,000 sf, a median 11% over and up to 27%; a 16-floor office the player
 * drew was let $6.24M over a $23.5M plan, $5.19M of it onto equity.
 *
 * This is that tender, run on the day's books without awarding anything: the
 * same bid function, the same contractors, the same key (so a job that breaks
 * ground the month it is priced signs at exactly this number, signContract).
 * `ratio` is the bid against the index the cost index already carries: a
 * plan's hard cost times it is direct cost times one plus this job's bid.
 * Reads only. Null before the contractors have a book (the opening month),
 * where a plan is priced at the index as before.
 */
export function tenderQuote(s: GameState, bbl: string, sf: number): TenderQuote | null {
  const e = s.econ, B = e.gcs;
  if (!B || !(sf > 0)) return null;
  const live = B.firms.filter((f) => f.failedM === undefined);
  const win = lowestBid(s, B, live, backlogs(s, B), workforce(e), crewMonthValue(e), bbl, sf / GC_JOB_SF);
  if (!win || !Number.isFinite(win.m)) return null;
  // the index a plan's costIdx carries: costIdx = costInputIdx x (1 + index) (market.ts)
  const atIndex = e.costInputIdx !== undefined && e.costInputIdx > 0 ? e.costIdx / e.costInputIdx : 1 + B.idx;
  if (!(atIndex > 0) || !Number.isFinite(atIndex)) return null;
  return { gc: win.f.id, name: win.f.name, markup: win.m, ratio: (1 + win.m) / atIndex };
}

/**
 * A STALLED FRAME, RE-LET (2026-12-09). Whoever takes over a job a sponsor
 * could not finish re-lets what is left to build: the dead sponsor's cost to
 * complete was priced at its own contractor's bid (`wasBid`), and the work
 * left goes out to tender again today, at this job's own bid. The hard share
 * of the cost to complete is repriced by the ratio of the two; the takeover's
 * budget and loan are struck on that, and the job signs at the new bid. It
 * used to start at the dead sponsor's number and be let a month later, the
 * difference landing as a change order. A frame whose contractor is not on
 * record (a save from before this) is repriced against the index, which is
 * what the award did.
 */
export function takeoverPrice(s: GameState, bbl: string, sf: number, costToComplete: number, wasBid: number | undefined): { cost: number; bid?: { gc: number; name: string; markup: number } } {
  const q = tenderQuote(s, bbl, sf);
  const was = wasBid ?? s.econ.gcs?.idx;
  if (!q || was === undefined || !Number.isFinite(was)) return { cost: Math.max(0, Math.round(costToComplete)) };
  const hardLeft = Math.max(0, costToComplete) * hardShare();
  const cost = Math.max(0, Math.round(costToComplete + hardLeft * ((1 + q.markup) / (1 + was) - 1)));
  return { cost, bid: { gc: q.gc, name: q.name, markup: q.markup } };
}

/**
 * THE CONTRACT IS SIGNED AT THE GROUNDBREAK, at the bid the plan was priced
 * on (tenderQuote, carried on the plan). The job has its contractor and its
 * price from day one, so the month's tender passes it by and no award moves
 * its budget; the index still counts the bid (`signed`). A job with no quote
 * on its plan (a takeover of a stalled frame, a save from before this) is
 * tendered in the month's tick as it always was.
 */
export function signContract(s: GameState, job: { bbl: string; sf: number; gc?: number; gcBid?: number }, bid: { gc: number; markup: number } | undefined, who: "player" | "firm"): void {
  const B = s.econ.gcs;
  const f = bid && (bid.gc === OUT_OF_TOWN ? OUTSIDER : B?.firms.find((x) => x.id === bid.gc && x.failedM === undefined));
  if (!B || !bid || !f) return;
  job.gc = f.id; job.gcBid = bid.markup;
  if (f !== OUTSIDER) f.won++;
  (B.signed ??= []).push({ who, gc: f.name, markup: bid.markup, sf: job.sf, w: loadOf(job as Job) });
  if (who !== "player") return;
  const id = why(s, {
    k: "contractor.award", a: "firm", name: f.name, bbl: job.bbl,
    n: { markup: bid.markup, index: B.idx, delta: 0 },
    t: `${f.name} signed your job at ${(bid.markup * 100).toFixed(1)}% over direct cost · index ${(B.idx * 100).toFixed(1)}% · the price in your plan`,
  }, [whyTrades(s)]);
  s.news.unshift({ q: s.month, kind: "info", why: id, text: `Contract signed · ${f.name} is building your job at the price in your plan.` });
}

/**
 * THE MONTH: tender what broke ground, the reference quote, the index, the
 * contractors' books, failures and entrants. Returns the index markup; the
 * cost index is the input index times one plus it (market.ts).
 */
export function tickContractors(s: GameState): number {
  const e = s.econ;
  const B = book(s);
  const cap = workforce(e);
  const live = B.firms.filter((f) => f.failedM === undefined);
  const booked = backlogs(s, B);
  const unit = crewMonthValue(e);
  // contracts signed at a groundbreak since the last index are winning bids too
  const bids: { who: string; gc: string; markup: number; sf: number; w: number }[] = B.signed ?? [];
  delete B.signed;

  // ---- the tenders: every job that broke ground and has no contractor
  for (const { job, who } of liveJobs(s)) {
    if (job.gc === OUT_OF_TOWN || (job.gc !== undefined && live.some((f) => f.id === job.gc))) continue;
    const load = loadOf(job);
    const win = lowestBid(s, B, live, booked, cap, unit, job.bbl, load);
    if (!win) break;
    const best = win.f, bm = win.m;
    const reTender = job.gc !== undefined;
    const prevBid = job.gcBid;
    job.gc = best.id; job.gcBid = bm;
    // (the out-of-town builder's crews are its own: no book here to add the job to)
    if (best !== OUTSIDER) { best.won++; booked.set(best.id, (booked.get(best.id) ?? 0) + load); }
    bids.push({ who, gc: best.name, markup: bm, sf: job.sf, w: load });
    if (who === "player") awardPlayer(s, job as unknown as PlayerJob, best, bm, reTender, prevBid);
    else if (who === "firm") awardFirm(job as Job & { cost?: number; spent?: number }, bm, B.idx, reTender, prevBid);
  }
  // ---- the reference tender: one standard job, quoted, not built
  let ref = Infinity;
  for (const f of live) ref = Math.min(ref, markup(f, booked.get(f.id) ?? 0, 1, cap, `${s.seed}|ref|${s.month}|${f.id}`));
  ref = Math.min(ref, outsideBid(`${s.seed}|ref|${s.month}|out`, 1));
  if (!Number.isFinite(ref)) ref = OHP;
  const wSum = bids.reduce((a, b) => a + b.w, 0) + 1;
  const monthMarkup = (bids.reduce((a, b) => a + b.w * b.markup, 0) + ref) / wSum;
  // THE INDEX OPENS AT THE DAY'S PRICE (2026-12-09). The first month tenders
  // every frame standing at the opening at once, each into books emptier than
  // the last (the order it was let in years ago), so their average was the
  // bid of a town with nothing on: about ten points under what a job is quoted
  // once they are all booked (seed 12007: -4% against +6% for a typical job).
  // The index opened there and took the best part of a year to climb out of
  // it, and with the cost index struck to hold the day's cost, that climb was
  // a 10% rise in every building cost in the first year, from nothing. It
  // opens now at the reference tender quoted against the books as they stand.
  B.idx = Number.isFinite(B.idx) ? B.idx + INDEX_RHO * (monthMarkup - B.idx) : ref;
  B.last = { m: s.month, bids: bids.map(({ w, ...b }) => { void w; return b; }) };

  // ---- the contractors' books: capital struck the first month the workforce is known
  if (!B.funded) {
    if (e.crewWorkforce === undefined) return B.idx;
    for (const f of live) { const c0 = f.cash; f.cash = CAPITAL_YEARS * 12 * f.share * cap * unit; mleg(s, `gc:${f.id}`, "cash", f.cash - c0, "opening", "x:opening"); }
    B.funded = true;
  }
  const work = new Map<number, number>();
  for (const { job } of liveJobs(s)) {
    if (job.gc === undefined) continue;
    const months = Math.max(1, (job.deliverM ?? s.month + JOB_MONTHS) - job.startM);
    // the month's work in place, in crew-months, at the markup it won at
    // the month's work in place, in crew-months, and the markup it earns over overhead
    const wip = loadOf(job) * JOB_MONTHS / months;
    work.set(job.gc, (work.get(job.gc) ?? 0) + wip * ((job.gcBid ?? B.idx) - OVERHEAD));
  }
  let shareWork = 0;
  const tot = [...booked.values()].reduce((a, b) => a + b, 0);
  B.crewLoss = 0;
  for (const f of live) {
    // Overhead follows the work a contractor actually carries (it lays off
    // the crews it has nothing for): a contractor loses money by winning work
    // under its overhead, which is what bidding to keep crews in a lull is.
    // Repair, service and fit-out work is not tendered on hard bid: it is
    // negotiated and largely cost-plus, and it earns an ordinary net margin
    // through a lull (MAINT_NET). New build is where a contractor can lose.
    const profitCrewMonths = (work.get(f.id) ?? 0) + MAINT_NET * f.share * (e.crewSteady ?? 0);
    f.cash += profitCrewMonths * unit;
    mleg(s, `gc:${f.id}`, "cash", profitCrewMonths * unit, "margin", "x:build");
    // Crews follow the work: a contractor winning more than its share hires.
    const want = tot > 0 ? (booked.get(f.id) ?? 0) / tot : f.share;
    f.share += (want - f.share) / SHARE_TAU_M;
    shareWork += f.share;
  }
  for (const f of live) f.share /= Math.max(1e-9, shareWork);
  // ---- failures
  for (const f of live) {
    if (f.cash >= 0) continue;
    fail(s, B, f);
  }
  // ---- an entrant, when the work is there and the town is short a builder
  const alive = B.firms.filter((f) => f.failedM === undefined);
  const util = (tot) / Math.max(1e-6, cap);
  // (A town with no builder left gets one at once: the work does not wait.)
  if (alive.length === 0 || (alive.length < N_GC && util > 0.9 && s.month - B.lastEntryM >= 6)) {
    B.seq++;
    const used = new Set(B.firms.map((f) => f.name));
    let name = NAMES[Math.floor(hash01(`${s.seed}|gcname|${B.seq}`) * NAMES.length)];
    for (let k = 1; used.has(name) && k < NAMES.length; k++) name = NAMES[(NAMES.indexOf(name) + 1) % NAMES.length];
    if (used.has(name)) name = `${name.split(" ")[0]} & Sons ${B.seq}`;
    const nf: Contractor = { id: B.seq, name, share: alive.length ? ENTRANT_SHARE : 1, cash: 0, foundedM: s.month, won: 0 };
    for (const f of alive) f.share *= 1 - ENTRANT_SHARE;
    nf.cash = CAPITAL_YEARS * 12 * nf.share * cap * unit;
    B.firms.push(nf);
    mleg(s, `gc:${nf.id}`, "cash", nf.cash, "founding", "x:founders");
    B.lastEntryM = s.month;
    pushNewsPublic(s, "info", `${name} has opened as a general contractor in town, hiring crews away from a booked-up trade.`,
      why(s, { k: "contractor.entered", a: "firm", name, n: { util }, t: `${name} entered · the trades ${Math.round(util * 100)}% booked` }));
  }
  // keep the book small: drop the long-failed
  B.firms = B.firms.filter((f) => f.failedM === undefined || s.month - f.failedM < 120);
  return B.idx;
}

/**
 * THE TENDER A TYPICAL BUILDER EXPECTS, BY THE JOB'S SIZE (2026-12-11).
 *
 * The land market's residual prices what a typical builder can pay for the
 * dirt, and it priced the hard cost at the cost index: the town's average
 * winning bid. But the bid a job is let at is not the average one. Part of
 * it is the builder's season (each bidder's estimate of this site's drawings,
 * BID_SD, keyed on the site and its season: value.ts siteSeason), which is
 * the builder's and stays on the job. Part of it is not: a contractor's
 * markup rises with how far the job overbooks its crews, and a 50,000 sf job
 * overbooks them twice as far as a 25,000 sf one for whoever builds it.
 * Measured (tools/tender-size.mjs, seeds 550991, 12007 and 11 at months 24,
 * 72, 144 and 216, 400 sites a size): see the table in the PR and in the
 * tool's header.
 *
 * So the residual prices each scheme at the tender its size is expected to
 * draw: the expected LOWEST bid over every bidder's estimate error, each
 * local contractor bidding from its own book (and only those whose bonding
 * the job fits), the out-of-town builder at its own price. One bid function,
 * the same as tenderQuote; only the estimate errors are integrated out
 * instead of read for one site. Struck once a month as the month closes
 * (sim.ts tickMonth, strikeExpectedTenders), on the books the desk quotes
 * against until the next month: struck at the contractors' own tick it missed
 * the month's groundbreaks and crew queue, and sat 3-5% off the desk's
 * tenders at every size in some months (seeds 550991 m216, 12007 m72). At
 * EXP_LOADS job sizes, read by interpolation (expectedTenderRatio), so the
 * residual's hot path reads an array and not the contractors' books.
 *
 * E[min_i X_i] for independent X_i ~ N(a_i, BID_SD^2) is
 * lo + integral from lo of prod_i (1 - Phi((x - a_i)/BID_SD)) dx, with lo far
 * enough under the lowest mean that the survival is 1 there [D].
 */
/** The job sizes the expected tender is struck at, in typical jobs (GC_JOB_SF): 1,300 to 520,000 sf. */
export const EXP_LOADS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 5, 8, 12, 20];
function expectedLowest(means: number[]): number {
  if (!means.length) return NaN;
  const lo = Math.min(...means) - 7 * BID_SD, hi = Math.min(...means) + 7 * BID_SD;
  const N = 140, dx = (hi - lo) / N;
  let area = 0;
  for (let k = 0; k <= N; k++) {
    const x = lo + k * dx;
    let surv = 1;
    for (const a of means) surv *= 1 - normCdf((x - a) / BID_SD);
    area += (k === 0 || k === N ? 0.5 : 1) * surv;
  }
  return lo + area * dx;
}
/** Strike the month's expected tenders onto the economy (`econ.tenderExp`); nothing before the contractors have a book. */
export function strikeExpectedTenders(s: GameState): void {
  const B = s.econ.gcs;
  if (B) s.econ.tenderExp = expectedTenders(s, B);
}
function expectedTenders(s: GameState, B: ContractorBook): { loads: number[]; markup: number[] } {
  const e = s.econ, cap = workforce(e), unit = crewMonthValue(e);
  const live = B.firms.filter((f) => f.failedM === undefined);
  const booked = backlogs(s, B);
  const markup = EXP_LOADS.map((load) => {
    const bondable = B.funded ? live.filter((f) => ((booked.get(f.id) ?? 0) + load) * unit * JOB_MONTHS <= BOND_MULT * Math.max(0, f.cash)) : live;
    const means = bondable.map((f) => OHP + BID_SLOPE * (((booked.get(f.id) ?? 0) + load) / Math.max(1e-6, f.share * cap) - 1));
    means.push(OHP + TRAVEL + SITE_TEAM_TRAVEL / Math.max(1e-6, load));
    return expectedLowest(means);
  });
  return { loads: EXP_LOADS, markup };
}
/**
 * The hard cost a typical builder expects a job of `gsf` gross feet to be let
 * at, against the cost index (`econ.costIdx`, which carries the town's average
 * winning bid): 1 before the contractors have a book. Linear in the log of
 * the size between the struck sizes, flat past the ends.
 */
export function expectedTenderRatio(e: Econ, gsf: number): number {
  const T = e.tenderExp;
  if (!T || !(gsf > 0) || !(e.costInputIdx! > 0) || !(e.costIdx > 0)) return 1;
  const load = gsf / GC_JOB_SF, L = T.loads, M = T.markup;
  let m: number;
  if (load <= L[0]) m = M[0];
  else if (load >= L[L.length - 1]) m = M[M.length - 1];
  else {
    let i = 1;
    while (L[i] < load) i++;
    const t = Math.log(load / L[i - 1]) / Math.log(L[i] / L[i - 1]);
    m = M[i - 1] + t * (M[i] - M[i - 1]);
  }
  const r = (1 + m) / (e.costIdx / e.costInputIdx!);
  return Number.isFinite(r) && r > 0 ? r : 1;
}

type PlayerJob = { bbl: string; hardCost: number; costTotal: number; contingency: number; contingencyUsed: number; equityBudget: number; deliverM: number; startM: number; events?: number; setbackLog?: DevSetback[]; gc?: number; gcBid?: number };

/**
 * YOUR JOB'S PRICE IS ITS OWN BID. A job that broke ground on a plan is
 * signed at the plan's own bid (signContract) and never comes here for its
 * first contract. What does: a RE-TENDER after its contractor failed, priced
 * against the bid it held, on what is left to build; and a job with no quote
 * on its plan (a takeover of a stalled frame, a save from before 2026-12-09),
 * priced against the index. Above the reference, the difference is a change
 * order (contingency first, then your equity); below it, buyout savings go
 * into the contingency, which comes back to you at delivery if unspent. Both
 * move money only through the budget the draws already book.
 */
function awardPlayer(s: GameState, d: PlayerJob, f: Contractor, bm: number, reTender: boolean, prevBid?: number) {
  const ref = reTender ? (prevBid ?? s.econ.gcs!.idx) : s.econ.gcs!.idx;
  const ratio = (1 + bm) / (1 + (Number.isFinite(ref) ? ref : bm)) - 1;
  // A re-tender prices only what is left to build.
  const span = Math.max(1, d.deliverM - d.startM);
  const left = reTender ? Math.max(0, 1 - (s.month - d.startM) / span) : 1;
  const delta = Math.round(d.hardCost * left * ratio);
  if (delta > 0) {
    const fromC = Math.min(Math.max(0, d.contingency - d.contingencyUsed), delta);
    d.contingencyUsed += fromC;
    const over = delta - fromC;
    d.costTotal += over; d.hardCost += over; d.equityBudget += over;
    // on the job's own record, dated, with the other things that cost it (types.ts DevSetback)
    d.events = (d.events ?? 0) + 1;
    d.setbackLog?.push({ m: s.month, kind: reTender ? "retender" : "bid", cost: delta, overrun: over });
  } else if (delta < 0) {
    d.contingency += -delta;
  }
  const id = why(s, {
    k: reTender ? "contractor.retender" : "contractor.award", a: "firm", name: f.name, bbl: d.bbl,
    n: { markup: bm, index: ref, delta },
    t: `${f.name} won your job at ${(bm * 100).toFixed(1)}% over direct cost · index ${(ref * 100).toFixed(1)}% · ${delta >= 0 ? "+" : "−"}$${Math.abs(Math.round(delta / 1000))}k`,
  }, [whyTrades(s)]);
  s.news.unshift({
    q: s.month, kind: delta > 0 ? "warn" : "info", why: id,
    text: reTender
      ? `Re-tendered · ${f.name} takes over the job at ${d.bbl ? "your site" : ""} after its contractor failed · ${delta > 0 ? `$${Math.round(delta / 1000)}k more to finish` : "at no extra cost"}.`
      : `Contract awarded · ${f.name} is building your job, ${delta >= 0 ? `$${Math.round(delta / 1000)}k over` : `$${Math.round(-delta / 1000)}k under`} the estimate (its bid against the market's).`,
  });
}

/**
 * A firm's job is priced at its own bid the same way: its budget moves by the
 * hard-cost difference. AN OVERRUN CALLS ON THE CONTINGENCY FIRST, as the
 * player's does (awardPlayer) (2026-12-05): the budget a firm broke ground
 * on already carries its contingency (proforma.ts, inside costTotal), and an
 * overrun inside it moves nothing. It raised the cost by the whole overrun,
 * past the equity and the loan sized on the budget, so the excess came due
 * as a capital call the sponsor had not planned (seed 73303: frames 11% over
 * their budget orphaned with the facility unspent). A job with no
 * contingency on record (one begun before this) takes it all, as before.
 */
function awardFirm(j: Job & { cost?: number; spent?: number; contingency?: number }, bm: number, idx: number, reTender: boolean, prevBid?: number) {
  if (!(j.cost ?? 0)) return;
  const ref = reTender ? (prevBid ?? idx) : idx;
  if (!Number.isFinite(ref)) return;
  const toFinish = Math.max(0, j.cost! - (j.spent ?? 0));
  const delta = Math.round(toFinish * hardShare() * ((1 + bm) / (1 + ref) - 1));
  if (delta > 0) {
    const fromC = Math.min(Math.max(0, j.contingency ?? 0), delta);
    if (j.contingency !== undefined) j.contingency -= fromC;
    j.cost = Math.round(j.cost! + delta - fromC);
  } else {
    j.cost = Math.round(j.cost! + delta);
  }
}

/** The trades' month as a cause: how booked they are and the index markup. */
export function whyTrades(s: GameState): number {
  const B = s.econ.gcs;
  return whyOnce(s, `trades:${s.month}`, () => ({
    k: "construction.month", a: "trade", name: "construction",
    n: { util: s.econ.crewUtil ?? 1, markup: B?.idx ?? 0, contractors: B?.firms.filter((f) => f.failedM === undefined).length ?? 0 },
    t: `Construction trades ${Math.round((s.econ.crewUtil ?? 1) * 100)}% booked · winning bids ${((B?.idx ?? 0) * 100).toFixed(1)}% over direct cost`,
  }), () => [whyNation(s)]);
}

/** A contractor runs out of capital: its jobs go back out to tender, half its crews leave the trade. */
function fail(s: GameState, B: ContractorBook, f: Contractor) {
  f.failedM = s.month;
  B.crewLoss += f.share * CREW_LEAVE;
  const share = f.share;
  f.share = 0;
  const rest = B.firms.filter((x) => x.failedM === undefined);
  const rs = rest.reduce((a, x) => a + x.share, 0);
  for (const x of rest) x.share = rs > 0 ? x.share / rs : 1 / rest.length;
  const mine: string[] = [];
  for (const { job, who } of liveJobs(s)) {
    if (job.gc !== f.id) continue;
    if (who === "player") {
      // THE SURETY PAYS, THE CALENDAR DOES NOT. A performance bond funds the
      // cost to complete over the contract, but finding and mobilising a
      // completion contractor takes months: two to five here [S: surety
      // industry, takeover after default 60-150 days].
      const d = job as unknown as PlayerJob & { deliverM: number };
      const lateM = 2 + Math.round(3 * hash01(`${s.seed}|gcfail|${f.id}|${job.bbl}`));
      d.deliverM += lateM;
      d.events = (d.events ?? 0) + 1;
      d.setbackLog?.push({ m: s.month, kind: "gc", months: lateM });
      mine.push(job.bbl);
    }
  }
  const id = why(s, {
    k: "contractor.failed", a: "firm", name: f.name,
    n: { share, cash: Math.round(f.cash), workforceLost: share * CREW_LEAVE },
    t: `${f.name} failed · ran out of capital carrying ${Math.round(share * 100)}% of the town's crews`,
  }, [whyTrades(s)]);
  pushNewsPublic(s, mine.length ? "warn" : "info",
    `${f.name}, the general contractor, has failed: it took on crews for a boom and could not feed them once the work dried up. Its jobs go back out to tender${mine.length ? ", yours among them — expect a delay while the surety finds a completion contractor" : ""}.`, id);
}

/** For pages and probes. */
export function contractorsOf(e: Econ): Contractor[] { return (e.gcs?.firms ?? []).filter((f) => f.failedM === undefined); }
export const GC_BUILT: readonly BuiltClass[] = BUILT_CLASSES;
