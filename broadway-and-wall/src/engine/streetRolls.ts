/**
 * THE TOWN'S FIRMS, AND WHERE THEY SIT (2026-10-16).
 *
 * Every standing commercial building the player does not own keeps a real rent
 * roll — named tenants with leases, covenants and the same hidden books the
 * player's tenants keep (tenantBooks.ts). Each tenant is a FIRM: it keeps its
 * id, name and books when it moves, and it is the unit the street's demand is
 * built from.
 *
 * Each month:
 *
 *   sync       buildings join and leave the street: a fresh delivery opens
 *              empty; a building the player sells carries its tenants over;
 *              one the player buys, or that comes down, leaves.
 *   firms      every firm's headcount follows its trade's payroll; its books
 *              run and it fails off them. The space it needs is its heads
 *              times its industry's feet a worker (tenantMarket.ts
 *              `tenantHeads`), an office's feet a worker set at its last lease
 *              by the real rent then (SPACE_RENT_ELAST); what it holds beyond
 *              that it sublets. Rent is also what it shops, starts and fails on.
 *              A class's demand is the sum of its firms' needs (FORMULA_LEDGER
 *              #10), and a move in it is written down firm by firm (why.ts).
 *   expiries   at the end of a lease a firm renews in place, resized to what
 *              it needs if the building has the room; or it goes looking —
 *              because it has outgrown the building, because it can now afford
 *              better (flight to quality), because it must cut its rent, or
 *              for the ordinary reasons a fraction of every roll moves — while
 *              it holds over; or, in a town with more firms than work, it
 *              leaves.
 *   formation  new firms form, and arrive from outside, at the pace the town's
 *              industries' heads call for more than its firms already employ
 *              (economy.ts `target`, at each industry's feet a worker) — and
 *              stop forming when they do not.
 *   search     every firm looking tours the empty suites in town — the street's
 *              and the player's (leasing.ts pulls its prospects from this same
 *              pool) — and signs where the building's quality is closest to
 *              what it shops for, the space is there, and the price is right.
 *              A firm that finds nothing in its patience leaves town.
 *
 * So the street's vacancy is no longer set by the city's aggregate and shared
 * out: it is what is left when every firm in town has done what it needs to.
 * The city's space market (market.ts) reads the result. Draws run on a private
 * stream, so the rest of the world's dice do not move with the street.
 */
import { noteLet } from "./letRecord";
import { dominantUse } from "./mix";
import { renewalAsk } from "./citygov";
import type { ParcelTable, ParcelRecord } from "@/data/types";
import type { BuiltClass, Condition, Credit, Econ, GameState, Holding, PreLet, Tenant } from "./types";
import { START_YEAR, mleg, rk } from "./types";
import { resolveRec, useRentableSf, flatsAskPsf, overallScore, initialCondIdx, condIdxForGrade, useRentPsfYr, useOccupancy, N_BANDS, swingOf, locBandOf, locScoreOf, locationRentMult, openingCondIdx } from "./value";
import { renewalRefreshShare, isCommercial, bumpOf, minLettableSf, streetLease, expenseLoadPsf, tenantExpensePsfYr, leaseBasis, pickSector, pickName, termBandM, depositFor, chosenTermM, useVacantSf, vacantSf, reachOf, marketedAgeM, EXCLUSIVE_FEE, TENANT_REP_FEE, RENEWAL_SELF_FEE } from "./leasing";
import { noteRivalOpex } from "./rivalLedger";
import { gradeOf } from "./rivals";
import { tickTenantFin, tenantInsolvent, BACKGROUND_FAIL, entrantMargin, rentCapacity, finGrade, revAnchor } from "./tenantBooks";
import { rng, rrange, makeReadyMonths, recordDeal, FIRM_PROFILE, turnoverYr, priceLevel12, CONC_DEPTH, SECTOR_LABEL, SF_PER_JOB } from "./market";
import { staleDiscount, currentAskPsfYr, currentPackage } from "./absorption";
import { leaseUpMonthsOf } from "./proforma";
import { tenantQualityTerms } from "./bands";
import { drawTenantSf, sizeScale } from "./plates";
import { noteTenantMove } from "./history";
import { INDUSTRY_IDS, N_IND, TRADE_TO_INDUSTRY, INDUSTRY_INDEX, INDUSTRIES, FLOOR_DEFAULT, floorOf, sfMix } from "./industries";
import { demandModel } from "./demand";
import { whyFirmDark, whyIndustry } from "./economy";
import { why, whyTenantBooks } from "./why";
import { tenantFin } from "./tenantBooks";
import {
  type LandlordAsk, type Option, SHORTLIST, TASTE, KEEN_POW, goingRent, askOf, postedEff, compsFace, compsPackage, reviewAsk, noteLetting, reservation, locCtx, posOf, hourCost,
  placeCost, worthOf, footFactor, moveCostPsfYr, bargain, dealEff, bidCeiling, contestPrice, noteContest, leaseShape, paidShare, gumbel, recordLease, movedLine, fmtPct, creditOfSize, readOut, tenantHeads, searchMonths,
} from "./tenantMarket";

export interface StreetRoll {
  t: Tenant[];
  /** Month each use's empty space came on the market, if it has any. */
  vac?: Partial<Record<BuiltClass, number>>;
  /** The feet of each use on the market when its age (`vac`) was last brought up to date. */
  vsf?: Partial<Record<BuiltClass, number>>;
  /** Space handed back and being made ready — not yet showable. */
  ready?: { use: BuiltClass; sf: number; readyM: number }[];
  /** The landlord's asking rent and what it has learned, by use (tenantMarket.ts). */
  ask?: Partial<Record<Comm, LandlordAsk>>;
  /** A listing exclusive its owner (a firm) has signed: the space reaches every shop at once (leasing.ts reachOf), and each new letting pays the house its points (rivals.ts tickFirmBrokers). */
  broker?: true;
}

type Comm = "office" | "retail" | "industrial";
const COMM: Comm[] = ["office", "retail", "industrial"];

/** A firm looking for space. Housed movers stay in their roll (`from`) until they sign. */
export interface Seeker {
  fid: number;
  use: Comm;
  /** sf it wants */
  want: number;
  since: number;
  why: "new" | "grow" | "move" | "trade";
  /** the street building it holds over in while it looks */
  from?: string;
  /** an unhoused firm: the firm itself */
  t?: Tenant;
  /** the month a player's building last toured it — it is in talks there */
  tourM?: number;
  /** the player's building it left, if it came from one */
  fromPlayer?: string;
  /** what it paid where it was, for the line its move writes */
  was?: { rent: number };
  /** the cause-ledger event of its going to market */
  whyId?: number;
  /** a sitting firm that outgrew its suite mid-lease and went looking (it can give up and stay) */
  midLease?: boolean;
}

/** Months a looking firm takes to find and sign space, on average (market.ts MOVE_IN_M). Office [S~: broker guides put a straightforward office search at 3-6 months from first tour to signed lease (Partners Real Estate; LoopNet leasing timeline)]; retail and industrial [K: judgement, no source found]. */
const SEARCH_M: Record<Comm, number> = { office: 6, retail: 4, industrial: 3 };
/** How long a new or arriving firm keeps looking before it settles elsewhere. */
const PATIENCE_M: Record<Comm, number> = { office: 15, retail: 10, industrial: 9 };
/** Holdover: how long a firm whose lease has ended stays while it looks. */
const HOLDOVER_M = 6;
/** Of the sheds' leases that end, the share whose tenants relocate within the region rather than renew. */
export const SHED_MOVE = 0.3;
/** Months for the town's want of space to turn into firms looking for it (market.ts DEMAND_FORM_M). */
const FORM_M: Record<Comm, number> = { office: 9, retail: 6, industrial: 6 };
/**
 * THE LEAST OF ITS REQUIREMENT A FIRM WILL TOUR, by class. An office firm's
 * people need their feet: it can crowd them, but not by much — the densest
 * planning standards run about a fifth under the norm (North American office
 * space per worker 225 sf in 2010 against 176 in 2012 and a projected ~150 in
 * open-plan fit-outs; CoreNet Global 2012) — so a suite under about 80% of
 * what it needs is not on its broker's list [K~, shape parameter: that fifth].
 * It was half, for every class, unsourced. A firm that signed at half its need
 * kept its heads (`hcRef` is what it wanted), so it had outgrown the suite the
 * day it moved in: measured on seed 11 (2026-11-10), 21-25% of let office feet
 * were signed under 80% of need, and moves for growth were the office's
 * largest source of new lettings (5.6% of the stock a year of 10.4%; the
 * record's ~6.7% for all causes). Shops and sheds keep the half: a shop's
 * floor is its format and its staff flex with its sales, and no source here
 * yet says how far a shed's racking packs.
 */
const REQ_FIT: Record<Comm, number> = { office: 0.8, retail: 0.5, industrial: 0.5 };
/** Score points between the space a firm shops for and a building, per e-fold of its interest. */
const FIT_W = 12;

/**
 * HOW MUCH OF A SHOP'S TRADE IS ITS WALKING CATCHMENT: half. A shop sells to
 * the people who work and live within a walk of it (demand.ts `blockFoot`, a
 * few hundred metres) and to everyone else who comes; convenience retail and
 * restaurants draw most of their sales from a primary trade area of a few
 * blocks to a mile, so a neighbourhood's share of a shop's sales is about
 * half [K, shape parameter: the ICSC / Huff trade-area convention that the
 * primary area is 50-70% of a centre's sales]. A shop's staff move with its
 * catchment's share of the town's people at this elasticity, on top of its
 * industry's employment — so a factory that closes takes trade from the shops
 * around it (step 2), and the town's spending as a whole stays the industry's.
 */
const CATCHMENT = 0.5;

/** A uniform [0,1) from a key — the same tenant in the same month always draws the same number. */
function hashU(seed: number, key: string): number {
  let h = 2166136261 ^ (seed >>> 0);
  for (let i = 0; i < key.length; i++) { h ^= key.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/**
 * WHICH WORK A NEW FIRM IS FORMED FOR (ONE ECONOMY step 2): an industry with
 * room on this floor, by the size of its gap, and a trade on the street that
 * does that work (industries.ts TRADE_TO_INDUSTRY, by US employment); any
 * office trade for a headquarters (a shed mover: by the off-map firms' heads).
 * With no gap anywhere (the opening's fill,
 * a region with no off-map heads), the trade the street would have drawn. Two draws
 * either way.
 */
export function formFor(s: GameState, k: Comm, gap: Float64Array): { sector: Tenant["sector"]; ind?: number } {
  const u1 = rng(s, "leasing"), u2 = rng(s, "leasing");
  let tot = 0;
  for (let i = 0; i < N_IND; i++) tot += gap[i];
  if (!(tot > 0)) return { sector: pickSector(s, k) };
  let x = u1 * tot, ind = N_IND - 1;
  for (let i = 0; i < N_IND; i++) { x -= gap[i]; if (x < 0) { ind = i; break; } }
  const id = INDUSTRY_IDS[ind];
  const opts: [Tenant["sector"], number][] = [];
  for (const [sec, list] of Object.entries(TRADE_TO_INDUSTRY[k]) as [Tenant["sector"], readonly [string, number][]][]) {
    const tw = list.reduce((a, [, w]) => a + w, 0);
    for (const [j, w] of list) if (j === id) opts.push([sec, w / Math.max(1e-9, tw)]);
  }
  if (!opts.length) return { sector: pickSector(s, k), ind };
  const ot = opts.reduce((a, [, w]) => a + w, 0);
  let y = u2 * ot;
  for (const [sec, w] of opts) { y -= w; if (y < 0) return { sector: sec, ind }; }
  return { sector: opts[opts.length - 1][0], ind };
}

/** Run `fn` on a private "leasing" stream seeded from the key; the world's streams are restored after. */
function privately<T>(s: GameState, key: string, fn: () => T): T {
  const saved = s.rng;
  const savedStreams = s.streams ? { ...s.streams } : undefined;
  const seed = Math.max(1, Math.floor(hashU(s.seed, key) * 4294967295));
  s.rng = seed;
  if (s.streams) s.streams = { ...s.streams, leasing: seed };
  try { return fn(); } finally { s.rng = saved; if (savedStreams) s.streams = savedStreams; }
}

function eligible(s: GameState, parcels: ParcelTable, bbl: string) {
  if (s.holdings[bbl]) return null;
  const rec = resolveRec(parcels, s, bbl);
  if (!rec || rec.class === "land" || rec.class === "house" || !(rec.bldgArea > 0) || !isCommercial(rec)) return null;
  return rec;
}

const useOf = (t: Tenant) => (t.use ?? "office") as Comm;

/**
 * THE SPACE A WORKER TAKES, AGAINST THE OPENING'S (FORMULA_LEDGER #10).
 * A firm's need is its heads times its industry's feet a worker — for an
 * office, read at its last lease event against the real rent then
 * (SPACE_RENT_ELAST, below); otherwise the rent works through the firm's own
 * choices (which building it shops, whether it starts, whether its books
 * carry it: tenantMarket.ts, tenantBooks.ts). No town-wide income term. What moves the
 * feet a worker for every firm on a class's floor is a structural level a
 * swan sets — remote work after a pandemic (market.ts `spaceLvl`, swans.ts) —
 * and its ratio to the opening's is read here.
 */
function lvlNow(s: GameState, k: Comm): number {
  const l = s.econ.spaceLvl?.[k];
  if (l === undefined) return 1;
  const l0 = ((s.econ.spaceLvl0 ??= {})[k] ??= l);
  return Math.max(0.2, l / Math.max(1e-6, l0));
}

/**
 * Each firm's industry as the city's books hold it, this month: set by the
 * month's firm roll (tickFirms) for the state it ticks, read by ensureFirm on
 * that state until the month closes (forgetStreetViews). It was a bare module
 * variable holding whichever table this module instance last ticked, so a
 * firm with no industry yet took last month's book in the instance that ran
 * the months, read before the roll or after the month, and its trade's in a
 * fresh one (the page's thread, a reloaded save), and a new game in the same
 * page took the previous game's. Keyed on the state and the month, every
 * instance gives one answer: the book when this month's roll has read it,
 * the trade's otherwise.
 */
const IND_VIEW = new WeakMap<GameState, { m: number; ind: Map<number, number> }>();
function indNow(s: GameState): Map<number, number> | undefined {
  const hit = IND_VIEW.get(s);
  return hit && hit.m === s.month ? hit.ind : undefined;
}

/** A firm with no industry yet takes its trade's, drawn by the US weights on a hash of its id (economy.ts `assign` honours it). */
function indOfTrade(s: GameState, t: Tenant): number {
  const k = useOf(t);
  const opts = TRADE_TO_INDUSTRY[k]?.[t.sector];
  if (!opts || !opts.length) return INDUSTRY_INDEX[FLOOR_DEFAULT[k]];
  // ...weighted by the town's own mix of traded industries (city plan 19, `econ.townLQ`)
  const lq = s.econ.townLQ;
  const wOf = (id: string, w: number) => w * (lq?.[INDUSTRY_INDEX[id as keyof typeof INDUSTRY_INDEX]] ?? 1);
  const tot = opts.reduce((a, o) => a + wOf(o[0], o[1]), 0);
  let x = hashU(s.seed, `ind|${t.fid}`) * tot;
  for (const [id, w] of opts) { x -= wOf(id, w); if (x < 0) return INDUSTRY_INDEX[id as keyof typeof INDUSTRY_INDEX]; }
  return INDUSTRY_INDEX[opts[opts.length - 1][0] as keyof typeof INDUSTRY_INDEX];
}

/** Give a tenant its firm identity if it has none (opening rolls, old saves, the player's tenants). */
function ensureFirm(s: GameState, t: Tenant) {
  const e = s.econ;
  if (t.fid === undefined) t.fid = (e.nextFid = (e.nextFid ?? 1) + 1);
  // its industry first: its heads are its feet over its industry's feet a worker
  if (t.ind === undefined && t.use !== "multifamily") t.ind = indNow(s)?.get(t.fid) ?? indOfTrade(s, t);
  t.staffSign ??= t.staff ?? 1;
  t.hcRef ??= t.sf / lvlNow(s, useOf(t));
}

/**
 * FEET A WORKER ANSWER THE RENT (2026-11-10). A firm that pays more for its
 * floor plans its people tighter; one in a cheap market spreads out. The
 * long-run price elasticity of office space demand, with employment held
 * fixed, is −0.55 in Stockholm 1977-2002 (Englund, Gunnelin, Hendershott &
 * Söderberg 2005, NBER WP 11345, Table 4: 1 / the lnS coefficient −1.803,
 * p. 11) and −0.24 in London (Hendershott, Matysiak & Lizieri 1999, cited
 * there); this is their mean [S]. Employment's elasticity in the same
 * equations is about one (1.04, 0.92), so it is space per worker that moves.
 * Read on the class's real effective rent against the opening's, the rent
 * the feet a worker (SF_PER_JOB) are set at. A firm resizes only at a lease
 * event — signing, renewing — as the record's long-run response comes
 * through the leases rolling (the same papers' adjustment equations); in
 * between it holds what it signed for. Offices only: no coefficient for
 * shops or sheds was found.
 */
const SPACE_RENT_ELAST: Partial<Record<Comm, number>> = { office: -(0.55 + 0.24) / 2 };
function rentSpw(s: GameState, k: Comm): number {
  const el = SPACE_RENT_ELAST[k];
  if (!el) return 1;
  const e = s.econ;
  const r = (e.effRentIdx?.[k] ?? e.rentIdx?.[k] ?? 0) / Math.max(0.05, e.cpi ?? 1);
  if (!(r > 0)) return 1;
  const r0 = ((e.spwRent0 ??= {})[k] ??= r);
  return Math.pow(r / Math.max(1e-6, r0), el);
}

/** The space this firm needs now: its heads, at its industry's feet a worker (tenantMarket.ts `tenantHeads`) — the floor it signed for, moved by its staff since. */
export function firmNeed(s: GameState, t: Tenant): number {
  ensureFirm(s, t);
  return firmHc(t) * lvlNow(s, useOf(t)) * (t.spw ?? 1);
}
/** ...and what it would sign for today, at a lease event: its feet a worker read again at today's rent. */
function firmNeedNow(s: GameState, t: Tenant): number {
  ensureFirm(s, t);
  return firmHc(t) * lvlNow(s, useOf(t)) * rentSpw(s, useOf(t));
}

/**
 * WHY A CLASS'S DEMAND MOVED (why.ts). The class's demand is its firms'
 * needs, so a move is written down in their terms — the firm whose heads
 * moved most and the industries whose heads did — once it is two per cent
 * from where it was last written, or a year has passed and it has moved at
 * all (half a per cent). Records; decides nothing. True when it wrote.
 */
const DEMAND_NOTE_MOVE = 0.02, DEMAND_NOTE_YEAR = 0.005;
const CLASS_NAME: Record<Comm, string> = { office: "Office", retail: "Shop", industrial: "Shed" };
function noteDemand(s: GameState, k: Comm, sf: number, heads: Float64Array, mover: { t: Tenant; d: number } | undefined): boolean {
  const e = s.econ;
  const note = (e.demandNote ??= {})[k];
  const fresh = () => { e.demandNote![k] = { m: s.month, sf: Math.round(sf), ind: Array.from(heads, (v) => +v.toFixed(1)) }; return true; };
  if (!note || note.ind.length !== N_IND) return fresh();
  const ch = sf / Math.max(1, note.sf) - 1;
  if (!(Math.abs(ch) >= DEMAND_NOTE_MOVE || (s.month - note.m >= 12 && Math.abs(ch) >= DEMAND_NOTE_YEAR))) return false;
  const dInd = Array.from(heads, (v, i) => ({ i, d: v - (note.ind[i] ?? 0) })).filter((x) => Math.abs(x.d) >= 1)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 3);
  const sg = (x: number) => (x >= 0 ? "+" : "−") + Math.abs(Math.round(x)).toLocaleString("en-US");
  const dSf = sf - note.sf;
  const parts: string[] = [];
  if (mover && Math.abs(mover.d) >= 1) parts.push(`${mover.t.name} ${sg(mover.d)} heads`);
  if (dInd.length) parts.push(dInd.map((x) => `${INDUSTRIES[INDUSTRY_IDS[x.i]].label.toLowerCase()} ${sg(x.d)}`).join(", "));
  why(s, {
    k: "demand.class", a: "city", aid: k, name: `${CLASS_NAME[k]} demand`,
    n: { sf: Math.round(sf), dSf: Math.round(dSf), pct: +(ch * 100).toFixed(2), months: s.month - note.m,
      ...(mover ? { moverHeads: Math.round(mover.d) } : {}) },
    t: `${CLASS_NAME[k]} demand ${sg(dSf / 1000)}k sf (${ch >= 0 ? "+" : "−"}${Math.abs(ch * 100).toFixed(1)}%) in ${s.month - note.m} months${parts.length ? `: ${parts.join(" · ")}` : ""}`,
  }, dInd.slice(0, 2).map((x) => whyIndustry(s, x.i)));
  return fresh();
}

/** Feet a head of this industry takes on this floor (market.ts SF_PER_JOB × industries.ts `sfMix`). */
function sfHead(i: number | undefined, k: Comm): number {
  return SF_PER_JOB[k] * sfMix(i, k);
}

/**
 * EACH FIRM'S INDUSTRY (ONE ECONOMY step 2): the one it was formed in, else
 * the one the city's books put it in (economy.ts `assign`). Read once a
 * month off the books' columns. Pure.
 */
function industryMap(s: GameState): Map<number, number> {
  const out = new Map<number, number>();
  const E = s.economy;
  if (!E?.f || !E.L?.slot) return out;
  const n = E.L.slot.n, id = E.f.id as unknown as ArrayLike<number>, ind = E.f.ind as unknown as ArrayLike<number>;
  for (let k = 0; k < n; k++) if (id[k] >= 0) out.set(id[k], ind[k]);
  return out;
}

/**
 * ONE MONTH OF A FIRM'S HEADCOUNT — THE SAME RULE IN EVERY BUILDING
 * (2026-12-08). The street's firms (tickFirms below) and the player's tenants
 * (leasing.ts) staff by this one rule. The player's tenants had their own:
 * staff x (1 + 1.6 x the trade's momentum + a draw of +-0.4%) a month, held
 * in [0.4, 2.6]. Momentum is a growth-against-trend clock in units of its
 * own, up to 5% a month, so a firm in the player's building swung three to
 * four times its industry's employment: measured, seed 11, logistics tenants
 * -42% with the industry -14% over eight years, apparel -37% against -10% at
 * year four, law +36% against +9%. Sales follow staff (tenantBooks.ts), so a
 * trade that softened a little failed the player's tenants while the same
 * firms across the street hardly noticed. `c` is the building's walking
 * catchment's share of the town (shops only); returns the firm's change in
 * its own fortune this month, which the street's month averages by trade.
 *
 * How a firm's staff answers its own run of sales (`fz` below): heads move by
 * exp(0.7 x its sales surprise against its trade's) — the same 0.7 in the
 * trade's mean (`dzBar`, tickFirms), or the luck does not net out.
 * LUCK NETS OUT IN HEADS, NOT IN LOGS (2026-12-11). The trade's mean surprise
 * (`dzBar`) was the heads-weighted mean of the surprises, so the luck summed
 * to zero in logs; but heads move by exp() of it, and the mean of exp(x) over
 * an x with mean zero is over one (Jensen). Every month the town's firms
 * hired about a quarter of the surprises' variance more heads than their
 * trades employ. Measured, town 0 seed 31: in the opening's twelve years,
 * an economy held still, office staff rose 13% and office occupancy ran
 * from its 95.3% target to 97.9%, so the game opened on 2.1% office vacancy
 * and office rents rose for a decade while the space worked off. `dzBar` is
 * now the surprise at which the heads-weighted mean of exp(0.7 x)
 * is one: what one firm wins from its rivals, another loses, in heads.
 */
export function staffMonth(s: GameState, t: Tenant, k: BuiltClass, c?: number, indOf?: Map<number, number>): number {
  const e = s.econ, eco = e.eco;
  indOf ??= indNow(s) ?? industryMap(s);
  const ind = t.ind ?? (t.fid !== undefined ? indOf.get(t.fid) : undefined);
  const iEmp = ind !== undefined ? eco?.emp?.[ind] : undefined;
  const known = iEmp !== undefined && iEmp > 0;
  const emp = known ? iEmp : 1;
  const prev = known ? (t.empInd ?? emp) : 1;
  if (known) t.empInd = emp;
  // a shop: and its walking catchment's share of the town's people
  let catchR = 1;
  if (k === "retail" && c !== undefined && c > 0) { if (t.catch !== undefined && t.catch > 0) catchR = Math.pow(c / t.catch, CATCHMENT); t.catch = c; }
  const zNow = t.fin?.z ?? 0;
  const dz = zNow - (t.zSeen ?? zNow);
  t.zSeen = zNow;
  // ...AND WHERE THE ISLAND HOLDS MORE OF ITS INDUSTRY THAN THE
  // INDUSTRY'S WORK SUPPORTS (step 2: its share of the industry's
  // employment at the opening, `islandFill` last month), its firms shed
  // the excess at the pace new firms fill a shortfall (FORM_M). Half of a
  // swing is the sitting firms', half new firms' or closures', in both
  // directions; without this a shrinking industry's sitting firms kept
  // staff its sales no longer paid for, since no entrant was there to
  // take the other half. (A first cut took the whole fall on the sitting
  // firms and a square root of the rise, which ratcheted every firm down
  // in an industry whose employment merely wobbled: measured, a tech
  // tenant's sales -58% since signing with its industry -1% on its year.)
  const r = emp / Math.max(1e-6, prev);
  const over = ind !== undefined ? Math.max(1, e.islandFill?.[ind] ?? 1) : 1;
  const shed = over > 1 && COMM.includes(k as Comm) ? Math.pow(over, -1 / FORM_M[k as Comm]) : 1;
  const fz = Math.exp(0.7 * (dz - (e.dzBar?.[t.sector] ?? 0)));
  t.staff = Math.max(0.05, Math.min(60, (t.staff ?? 1) * Math.sqrt(r) * shed * catchR * fz));
  // the heads its own fortune hired or shed, which its sales already carry (tenantBooks.ts `staffZ`)
  if (t.fin) t.fin.staffZ = (t.fin.staffZ ?? 1) * fz;
  return dz;
}

/**
 * A building's walking catchment's share of the town's people this month
 * (demand.ts `blockFoot`), as the street's month reads it (marketView
 * `catchOf`): for the player's shops, which staff by the same rule.
 */
const FOOT_TOT = new WeakMap<object, number>();
export function catchShareOf(s: GameState, parcels: ParcelTable, bbl: string): number | undefined {
  const foot = s.blockFoot;
  if (!foot) return undefined;
  let tot = FOOT_TOT.get(foot);
  if (tot === undefined) { tot = 0; for (const v of Object.values(foot)) tot += v; FOOT_TOT.set(foot, tot); }
  const id = demandModel(parcels).ofBbl.get(bbl);
  const v = id !== undefined ? foot[id] : undefined;
  return v !== undefined && tot > 0 ? v / tot : undefined;
}

/** Headcount in reference feet — what the firm counts for against the town's demand. */
function firmHc(t: Tenant): number {
  return (t.hcRef ?? t.sf) * (t.staff ?? 1) / Math.max(0.2, t.staffSign ?? 1);
}

/**
 * A FIRM'S PRE-LETS TAKE POSSESSION: each accepted letter becomes a street
 * lease on its own face rent, term, free months and bump, from today, up to
 * the rentable feet of its use (a physical bound). A street lease carries no
 * cash allowance (signAt: the package is free months), and neither does this.
 */
function movePreleasedIn(s: GameState, rec: ParcelRecord, pre: PreLet[]): Tenant[] {
  const out: Tenant[] = [];
  const condIdx = openingCondIdx(rec.buildSpec ?? 0.5);
  for (const p of pre) {
    const l = p.loi;
    const use = (l?.use ?? p.use) as BuiltClass;
    if (!l || use === "multifamily") continue;
    const left = useRentableSf(rec, use) - out.reduce((a, t) => a + (t.use === use ? t.sf : 0), 0);
    const sf = Math.min(l.sf, left);
    if (sf < Math.min(l.sf, minLettableSf(rec, use))) continue;
    const mkt = useRentPsfYr(rec, s.econ, "good", use, condIdx);
    const t = streetLease(s, rec, "good", condIdx, use, sf, { name: l.name, sector: l.sector, credit: l.credit }, mkt > 0 ? l.rentPsf / mkt : 1, l.termM, l.freeM);
    t.bumpPct = bumpOf(l);
    out.push(t);
  }
  return out;
}

/** Buildings join and leave the street. */
export function syncStreetRolls(s: GameState, parcels: ParcelTable, bbls: string[]) {
  const e = s.econ;
  const opening = !e.streetRolls;
  e.streetRolls ??= {};
  for (const bbl of bbls) {
    const rec = eligible(s, parcels, bbl);
    const has = e.streetRolls[bbl];
    if (!rec || has) { if (e.preleased?.[bbl]) delete e.preleased[bbl]; }
    if (!rec) {
      if (has) {
        // Its firms are not demolished with it: the ones mid-lease go looking.
        // A building the player has bought is not demolished: its tenants
        // came with the deed (leasing.ts genRentRoll copies them), and sending
        // the street's copies looking put every one of them in town twice.
        if (!s.holdings[bbl]) for (const t of has.t) if (t.endM > s.month) toSeekers(s, t, "move", undefined);
        delete e.streetRolls[bbl];
      }
      continue;
    }
    if (has) continue;
    // A building the player has just sold keeps the tenants it had, books and all.
    // ...AND ITS LISTING (2026-12-11): the asking-rent book and how long its
    // space has sat on offer go with the deed, as they come with it on a
    // purchase (leasing.ts genRentRoll). The space has been on the market as
    // long as it has, whoever owns it, and the one rule (tenantMarket.ts
    // reviewAsk: space dark past the market's months follows the comps down)
    // prices it from there. The buyer's book used to open fresh at the comps
    // while the seller's had opened at the street's asking (about 1.2x the
    // market) with its dark clock restarted at purchase: measured, a player's
    // office 81% empty asking 1.28x the market for eight months drew one tour,
    // and the month after the sale it was 80% let at the comps.
    const sold = e.heldTenants?.[bbl];
    if (sold) {
      const book = e.heldBooks?.[bbl];
      e.streetRolls[bbl] = {
        t: structuredClone(sold).filter((t) => t.use !== "multifamily"),
        ...(book?.ask ? { ask: structuredClone(book.ask) } : {}),
        ...(book?.vac ? { vac: { ...book.vac } } : {}),
        ...(book?.vsf ? { vsf: { ...book.vsf } } : {}),
        // the suites still being made ready: not showable for the new owner either
        ...(book?.ready?.length ? { ready: book.ready.filter((r) => r.readyM > s.month).map((r) => ({ use: r.use ?? dominantUse(rec), sf: r.sf, readyM: r.readyM })) } : {}),
      };
      continue;
    }
    // A delivery opens empty and leases up through the street's search below
    // — AND SO DOES EVERY BUILDING AT THE START OF THE TOWN'S PRE-HISTORY
    // (FORMULA_LEDGER #20). The opening street was a drawn roll per building
    // (each lease's age and expiry rolled, its rent today's taken back over
    // the age) that four years of pre-history then shuffled. Now the town's
    // firms form and sign through the street's own search from an empty
    // street, OPENING_YEARS before the game: every lease a player meets on
    // the first day — when it started, how long it runs, what it pays — is
    // one a firm signed at the market of the month it signed.
    // ...UNLESS ITS FIRM PRE-LET IT (leasing.ts firmTakesPrelease): the
    // tenants it signed while it went up move in on the paper they signed.
    const pre = e.preleased?.[bbl];
    if (pre) delete e.preleased![bbl];
    e.streetRolls[bbl] = { t: pre ? movePreleasedIn(s, rec, pre) : [] };
  }
  if (e.preleased && !Object.keys(e.preleased).length) delete e.preleased;
  // A seeker holding over in a building that has left the street goes with it (it was looking anyway).
  if (e.seekers) e.seekers = e.seekers.filter((k) => !k.from || !!e.streetRolls![k.from]);
  syncFlats(s, parcels, bbls, opening);
  // What the player holds today, so a sale next month can carry it to the street.
  // A COPY, NOT THE HOLDING'S OWN OBJECTS (2026-12-15). These held the live
  // tenant array and asking book, so whatever the month did to them after
  // this line (the leasing desk's staff and credit, the street's head-count
  // note) showed through here too, until a save and reload cut the link and
  // the same game played on from a different street. Measured with the Rust
  // port's shadow, a levered player: tenants' hdNote, staff and fin differed
  // from the first month. Today's tenants, as the line says.
  e.heldTenants = Object.fromEntries(Object.entries(s.holdings).map(([b, h]) => [b, structuredClone(h.tenants ?? [])]));
  e.heldBooks = Object.fromEntries(Object.entries(s.holdings).filter(([, h]) => h.ask || h.askVac || h.makeReady?.length).map(([b, h]) => {
    const ready = (h.makeReady ?? []).filter((r) => r.readyM > s.month).map((r) => ({ ...(r.use ? { use: r.use as BuiltClass } : {}), sf: r.sf, readyM: r.readyM }));
    return [b, { ...(h.ask ? { ask: structuredClone(h.ask) } : {}), ...(h.askVac ? { vac: { ...h.askVac } } : {}), ...(h.askVsf ? { vsf: { ...h.askVsf } } : {}), ...(ready.length ? { ready } : {}) }];
  }));
  if (opening) growOpeningStreet(s, parcels);
}

/** Put a firm into the looking pool (unhoused). */
function toSeekers(s: GameState, t: Tenant, why: Seeker["why"], fromPlayer: string | undefined) {
  const e = s.econ;
  const use = useOf(t);
  if (!COMM.includes(use)) return;
  ensureFirm(s, t);
  const firm: Tenant = { ...structuredClone(t), freeUntilM: undefined, deposit: 0 };
  (e.seekers ??= []).push({ fid: t.fid!, use, want: Math.round(firmNeedNow(s, firm)), since: s.month, why, t: firm,
    ...(fromPlayer ? { fromPlayer, was: { rent: t.rentPsf } } : {}) });
}

interface Bld {
  bbl: string; rec: ParcelRecord; cond: Condition; condIdx: number; care: number; stressed: boolean;
  /** where it is (metres), and its market rent by use this month (the read-out, value.ts useRentPsfYr) */
  pos: [number, number] | null; mkt: Partial<Record<Comm, number>>;
  sc: Partial<Record<Comm, number>>; cap: Partial<Record<Comm, number>>;
  /** minLettableSf(rec, k), worked out once: the record is resolved once a month and never written. */
  min?: Partial<Record<Comm, number>>;
  /** its expense load by use, $/sf a year (leasing.ts expenseLoadPsf), worked out once a month */
  load?: Partial<Record<Comm, number>>;
}
function minSfOf(b: Bld, k: Comm): number {
  const m = (b.min ??= {});
  let v = m[k];
  if (v === undefined) { v = minLettableSf(b.rec, k); m[k] = v; }
  return v;
}

/**
 * The town's firms live a month — see the head of this file. Run before the
 * city's space market (market.ts reads `streetSpace`).
 */
export function tickStreetRolls(s: GameState, parcels: ParcelTable) {
  const e = s.econ;
  if (!e.streetRolls) return;
  privately(s, `streetfirms|${s.month}`, () => tickFirms(s, parcels, growing));
}
/** True while the opening street is being grown (growOpeningStreet). */
let growing = false;
/** The opening space market's reference demand by class, while the opening street is grown. */
let openingRef: Partial<Record<Comm, number>> | undefined;

/**
 * THE STREET AS A FIRM SHOPPING IT SEES IT, this month: its buildings, what
 * each has free, what each landlord posts, and the broker's shortlist
 * (tenantMarket.ts). One view, read by the street's month (tickFirms) and by
 * the player's leasing desk, where a firm touring the player's floors weighs
 * them against the same street.
 */
function marketView(s: GameState, parcels: ParcelTable, memo = true) {
  const e = s.econ;
  const R = e.streetRolls ?? {};
  const m = s.month;
  const owners = new Map<string, NonNullable<GameState["rivals"]>[number]>();
  for (const r of s.rivals ?? []) for (const b of r.bbls) owners.set(b, r);
  const blds = new Map<string, Bld>();
  const bld = (bbl: string): Bld | null => {
    let b = blds.get(bbl);
    if (b) return b;
    const rec = resolveRec(parcels, s, bbl);
    if (!rec) return null;
    const cond = gradeOf(s, rec);
    const condIdx = owners.has(bbl) ? initialCondIdx(rec, m, cond) : condIdxForGrade({ month: m, deedCond: s.deedCond }, rec, cond);
    const owner = owners.get(bbl);
    const care = owner ? owner.leaseW ?? 1 : 1;
    // AN OWNER UNDER PRESSURE: a firm under water, or a private holder whose
    // mortgage is behind (streetLoans.ts) — it needs the rent now.
    const loan = s.streetLoans?.[bbl];
    const stressed = !!owner?.stressMs || (!!loan && loan.status !== "current");
    b = { bbl, rec, cond, condIdx, care, stressed, sc: {}, cap: {}, pos: posOf(rec), mkt: {} };
    for (const k of COMM) {
      const c = useRentableSf(rec, k);
      if (c > 0) { b.cap[k] = c; b.sc[k] = overallScore(rec, e, k, condIdx); b.mkt[k] = useRentPsfYr(rec, e, cond, k, condIdx); }
    }
    blds.set(bbl, b);
    return b;
  };
  // (indexed loops, the same sums in the same order — pure performance; changes no number)
  const letOf = (roll: StreetRoll, k: Comm) => {
    const ts = roll.t;
    let a = 0;
    for (let i = 0; i < ts.length; i++) { const t = ts[i]; a = a + (useOf(t) === k ? t.sf : 0); }
    return a;
  };
  const notReady = (roll: StreetRoll, k: Comm) => {
    const rs = roll.ready;
    let a = 0;
    if (rs) for (let i = 0; i < rs.length; i++) { const r = rs[i]; a = a + (r.use === k && r.readyM > m ? r.sf : 0); }
    return a;
  };
  // whole feet: a leg's area is a float and a lease is not, and 1,999.7 free feet against a 2,000-foot floor is a suite
  const availOf = (b: Bld, roll: StreetRoll, k: Comm) => Math.max(0, Math.round((b.cap[k] ?? 0) - letOf(roll, k) - notReady(roll, k)));
  // each street building's block and its catchment's share of the town's people now
  const foot = s.blockFoot, ofBbl = foot ? demandModel(parcels).ofBbl : undefined;
  let footTot = 0;
  if (foot) for (const v of Object.values(foot)) footTot += v;
  const catchOf = (bbl: string) => {
    const id = ofBbl?.get(bbl);
    const v = id !== undefined ? foot?.[id] : undefined;
    return v !== undefined && footTot > 0 ? v / footTot : undefined;
  };
  // ---- THE TENANT MARKET (tenantMarket.ts): a firm's shortlist, valued from its own books
  const recOf = (bbl: string) => resolveRec(parcels, s, bbl);
  const ctx = locCtx(s, recOf, memo);
  // THE TRIPS A SHOP SELLS TO (ONE ECONOMY §6c-B, as far as location needs it):
  // the people working and living within a walk of each retail building this
  // month (demand.ts `blockFoot`) against the street's average shop — net of
  // what the address's rent already prices (value.ts locationRentMult, which
  // reads the slow neighbourhood score), so a shop weighs only the walk-ins
  // its address's rent does not already charge it for.
  let catchW = 0, catchV = 0, locV = 0;
  const locOf = new Map<string, number>();
  if (foot) for (const bbl of Object.keys(R)) {
    const c = catchOf(bbl);
    const b = bld(bbl);
    const cap = b?.cap.retail ?? 0;
    if (c === undefined || !(cap > 0) || !b) continue;
    const l = locationRentMult(b.rec, e, "retail");
    locOf.set(bbl, l);
    catchW += cap; catchV += cap * c; locV += cap * l;
  }
  const catchMean = catchW > 0 ? catchV / catchW : 0, locMean = catchW > 0 ? locV / catchW : 0;
  const footRel = (bbl: string) => {
    const c = catchOf(bbl), l = locOf.get(bbl);
    return c !== undefined && l !== undefined && catchMean > 0 && locMean > 0 && l > 0 ? (c / catchMean) / (l / locMean) : undefined;
  };
  const vacShare = (b: Bld, roll: StreetRoll, k: Comm) => Math.max(0, 1 - letOf(roll, k) / Math.max(1, b.cap[k] ?? 1));
  const bookOf = (b: Bld, roll: StreetRoll, k: Comm) => askOf((roll.ask ??= {}), k, e, b.mkt[k] ?? 0, vacShare(b, roll, k), m);
  // THE MARKET'S CLOCK: the months a suite at the going rent takes to let —
  // the space on offer over the lettings a month (proforma.ts leaseUpMonthsOf,
  // a standing building's). What every landlord prices its months dark on.
  const mtlMemo: Partial<Record<Comm, number>> = {};
  const monthsToLet = (k: Comm) => (mtlMemo[k] ??= leaseUpMonthsOf(e, k, 0, 0, e.cityVac?.[k] ?? 0, false));
  // THE GOING POST, office: the town's posted effective rents over their
  // addresses' market rents (the comps), feet-weighted in logs over the books
  // open this month. A firm's taste is scaled by the going post, not the comps
  // (tenantMarket.ts goingRent); shops and sheds keep the market rent.
  // THE BILLS A TENANT PAYS ON TOP OF ITS RENT (2026-11-18): a building's
  // expense load on a use, what the lease's basis passes to the tenant over
  // the term, and the town's typical load (the feet-weighted mean over the
  // street's buildings with that use). A firm ranks a suite on rent plus its
  // share of that building's bills, against what the space is worth to it
  // plus the typical share — so a building whose bills run over the town's
  // is that much dearer to its tenant, on any basis (leasing.ts
  // tenantExpensePsfYr), and a full-service office and a triple-net one cost
  // the firm the same when the rent differs by the bill.
  const loadOf = (b: Bld, k: Comm): number => {
    const m0 = (b.load ??= {});
    let v = m0[k];
    if (v === undefined) { v = expenseLoadPsf(b.rec, e, b.cond, k); m0[k] = v; }
    return v;
  };
  const typMemo: Partial<Record<Comm, number>> = {};
  const typLoad = (k: Comm): number => {
    const hit = typMemo[k];
    if (hit !== undefined) return hit;
    let w = 0, v = 0;
    for (const [bbl] of rollList) {
      const b = blds.get(bbl) ?? bld(bbl);
      const c = b?.cap[k] ?? 0;
      if (!b || !(c > 0)) continue;
      w += c; v += c * loadOf(b, k);
    }
    return (typMemo[k] = w > 0 ? v / w : 0);
  };
  const expOf = (k: Comm, load: number, termM: number) => tenantExpensePsfYr(leaseBasis(k), load, termM, e);
  const goingMemo: Partial<Record<Comm, number>> = {};
  const going = (k: Comm): number => {
    const hit = goingMemo[k];
    if (hit !== undefined) return hit;
    let w = 0, v = 0;
    if (k === "office") for (const [bbl, roll] of rollList) {
      const L = roll.ask?.[k];
      if (!L || !(L.a > 0)) continue;
      const b = blds.get(bbl) ?? bld(bbl);
      const mkt = b?.mkt[k] ?? 0, cap = b?.cap[k] ?? 0;
      const post = L.a * (1 - L.c);
      if (!(mkt > 0) || !(cap > 0) || !(post > 0)) continue;
      w += cap; v += cap * Math.log(post / mkt);
    }
    return (goingMemo[k] = w > 0 ? Math.exp(v / w) : 1);
  };
  // WHAT THE STREET IS ASKING, by class: the posted effective rent of the
  // street's books with space to let over their addresses' market rents,
  // feet-weighted in logs (as `going`, over the listings a broker would show).
  // A player's space coming back to market is listed here (below).
  const askingMemo: Partial<Record<Comm, number>> = {};
  const asking = (k: Comm): number | undefined => {
    if (k in askingMemo) return askingMemo[k];
    let w = 0, v = 0;
    for (const [bbl, roll] of rollList) {
      const L = roll.ask?.[k];
      if (!L || !(L.a > 0) || roll.vac?.[k] === undefined) continue;
      const b = blds.get(bbl) ?? bld(bbl);
      const mkt = b?.mkt[k] ?? 0, cap = b?.cap[k] ?? 0;
      const post = L.a * (1 - L.c);
      if (!(mkt > 0) || !(cap > 0) || !(post > 0)) continue;
      w += cap; v += cap * Math.log(post / mkt);
    }
    return (askingMemo[k] = w > 0 ? Math.exp(v / w) : undefined);
  };
  // each trade's payroll, this month against last: the term a firm signs reads it (see THE TERM IS CHOSEN TOO)
  const gTradeOf = (sec: string) => {
    const bk = e.firmBooks?.[sec as Tenant["sector"]], prevE = e.tradeEmpPrev?.[sec];
    return bk && prevE ? Math.pow(bk.emp / Math.max(1e-6, prevE), 12) - 1 : 0;
  };
  // one rule with the player's tenants (leasing.ts chosenTermM)
  const termOf = (firm: Tenant) => chosenTermM(e, firm.credit, firm.sector);
  /**
   * What `firm` would make of `take` feet of `k` in this building: what it is
   * worth to the firm, what the landlord will take, the move, its taste.
   */
  const value = (firm: Tenant, k: Comm, b: Bld, roll: StreetRoll, take: number, termM: number, stay: boolean, moving: boolean): Option => {
    const mkt = b.mkt[k] ?? 0;
    const L = bookOf(b, roll, k);
    const post = postedEff(L, e, k, mkt, stay);
    const res = reservation(L, k, post, termM, stay, b.stressed, monthsToLet(k), e);
    const pc = placeCost(firm.fid !== undefined ? ctx.pts.get(firm.fid) : undefined, b.pos, hourCost(firm));
    const worth = worthOf(firm, k, mkt, b.sc[k] ?? 50, take, pc.cost, k === "retail" ? footRel(b.bbl) : undefined, rentCapacity(s.econ, firm, k));
    const move = !stay && moving ? moveCostPsfYr(e, k, termM, firm) : 0;
    // THE MATCH PERSISTS (2026-11-11). A sitting tenant weighs its own suite
    // with the taste it signed on (Tenant.tasteU): whatever made it choose
    // this suite over the others it was shown — its layout, its light, the
    // walk from the station — is a fact of the match, not redrawn at the
    // renewal (job-matching's persistent match quality, Jovanovic 1979). A
    // fresh draw regressed every incumbent's liking to the mean, so firms
    // "discovered" at the roll that their own floor was not worth keeping.
    const u = stay && firm.tasteU !== undefined ? firm.tasteU : gumbel(rng(s, "leasing"));
    if (stay && firm.tasteU === undefined) firm.tasteU = +u.toFixed(4);   // a tenant from before the match was kept: its first read is its taste from here
    const joint = worth + expOf(k, typLoad(k), termM) - post - expOf(k, loadOf(b, k), termM) - move + TASTE[k] * goingRent(k, mkt, going(k)) * u;
    // a sitting tenant is offered its landlord's ask, like anyone (tenantMarket.ts postedEff)
    const ask = L.a;
    const ff = footFactor(k, k === "retail" ? footRel(b.bbl) : undefined);
    return { bbl: b.bbl, take, mkt, ff, ask, post, res, worth, move, joint, u, dLink: pc.dLink, dWork: pc.dWork, ...(stay ? { stay: true } : {}) };
  };
  // The street's buildings, listed once: the search lets space and moves
  // tenants inside rolls, and never adds, removes or replaces a roll.
  const rollList = Object.entries(R);
  // Each roll's empty space by use, remembered while its tenant list and its
  // make-ready list are the arrays they were at the same lengths: in this
  // month a roll changes only by a lease pushed on, a tenant filtered off
  // (a new array) or a suite put to make-ready (pushed), or a tenant's feet
  // changed at a renewal (which `noteRoll` forgets), never otherwise in place.
  type AvailMemo = { t: Tenant[]; tl: number; r: StreetRoll["ready"]; rl: number; v: Partial<Record<Comm, number>>; dead: boolean };
  const availMemo = new Map<StreetRoll, AvailMemo>();
  /** The roll's live memo: the one on file if it still holds, else a fresh one (the old one marked dead). */
  const memoFor = (roll: StreetRoll, rl: number): AvailMemo => {
    let am = availMemo.get(roll);
    if (!am || am.t !== roll.t || am.tl !== roll.t.length || am.r !== roll.ready || am.rl !== rl) {
      if (am) am.dead = true;
      am = { t: roll.t, tl: roll.t.length, r: roll.ready, rl, v: {}, dead: false };
      availMemo.set(roll, am);
    }
    return am;
  };
  const availIn = (b: Bld, roll: StreetRoll, k: Comm) => {
    const am = memoFor(roll, roll.ready ? roll.ready.length : -1);
    let v = am.v[k];
    if (v === undefined) { v = availOf(b, roll, k); am.v[k] = v; }
    return v;
  };
  const noteRoll = (roll: StreetRoll) => {
    const am = availMemo.get(roll);
    if (am) am.dead = true;
    availMemo.delete(roll);
  };
  // THE STREET'S BUILDINGS WITH A LEG OF EACH KIND, listed once per view —
  // pure performance; changes no number. A broker's search walked all of
  // `rollList` for every firm, looking each building up by bbl and reading
  // its legs out of per-use dictionaries, only to drop the two thirds without
  // the kind of space it wants. A building's legs (`cap`, `sc`, `mkt`) are
  // fixed for the month and no roll is added or replaced, so each kind's list
  // keeps `rollList`'s order, drops only those, and carries the leg's numbers
  // on one flat record; a lot that did not resolve (`b` null) stays on the
  // list and is asked again, as before. Its free feet are `availIn`'s, held
  // on the record against the same memo (`availC`).
  type StreetCand = {
    bbl: string; roll: StreetRoll; b: Bld | null;
    cap: number; sc: number; mkt: number; floor: number; am: AvailMemo | null; av: number;
  };
  const fillCand = (c: StreetCand, b: Bld, k: Comm) => {
    c.b = b; c.cap = b.cap[k]!; c.sc = b.sc[k] ?? 50; c.mkt = b.mkt[k] ?? 0;
  };
  const byUse: Partial<Record<Comm, StreetCand[]>> = {};
  const streetOf = (k: Comm): StreetCand[] => {
    let list = byUse[k];
    if (!list) {
      list = [];
      for (const [bbl, roll] of rollList) {
        const b = blds.get(bbl) ?? bld(bbl);
        if (b && !b.cap[k]) continue;
        const c: StreetCand = { bbl, roll, b: null, cap: 0, sc: 50, mkt: 0, floor: -1, am: null, av: 0 };
        if (b) fillCand(c, b, k);
        list.push(c);
      }
      byUse[k] = list;
    }
    return list;
  };
  /** The candidate's building with a `k` leg, resolving a lot that had none yet; null to skip it. */
  const candBld = (c: StreetCand, k: Comm): Bld | null => {
    if (c.b) return c.b;
    const b = bld(c.bbl);
    if (!b || !b.cap[k]) return null;
    fillCand(c, b, k);
    return b;
  };
  /** `minSfOf(b, k)`, held on the candidate. */
  const candFloor = (c: StreetCand, b: Bld, k: Comm): number => (c.floor >= 0 ? c.floor : (c.floor = minSfOf(b, k)));
  /** `availIn(b, c.roll, k)`, held on the candidate while the roll's memo holds. */
  const availC = (c: StreetCand, b: Bld, k: Comm): number => {
    const roll = c.roll;
    const rl = roll.ready ? roll.ready.length : -1;
    const am0 = c.am;
    if (am0 && !am0.dead && am0.t === roll.t && am0.tl === roll.t.length && am0.r === roll.ready && am0.rl === rl) return c.av;
    const am = memoFor(roll, rl);
    let v = am.v[k];
    if (v === undefined) { v = availOf(b, roll, k); am.v[k] = v; }
    c.am = am; c.av = v;
    return v;
  };
  /**
   * THE BROKER'S SHORTLIST: up to SHORTLIST street buildings with room for
   * the firm, drawn by how close each is to the quality it shops for, how much
   * room it has, how hard its owner lets and how dark its lobby is; each
   * valued, with the firm's own suite (when it has one to renew) beside them.
   * Best first. For shops and sheds the draw also weighs how keen the post is
   * against the market, by (market / post)^KEEN_POW (the old stale-space
   * weight's cube). For office it does not: the firm weighs price once, in
   * its choice among what it is shown (`value`, TASTE); the cube counted it
   * twice and made a building's lettings answer its post about 2.5 times as
   * hard as the record says (tenantMarket.ts TASTE, 2026-11-09).
   */
  // THE PLAYER'S BUILDINGS ARE ON THE SAME TOUR BOOK (2026-11-11). Every
  // vacant, market-ready leg the player has — not renovating, not held off
  // the market, with room for a lettable suite and a free slot on the
  // leasing desk — is shown to a looking firm by the same broker, weighted by
  // the same rule as a street building: its room, its fit with the quality
  // the firm shops for, how keen its post is against the market (shops and
  // sheds), how much of it is already let. The landlord is the player, who
  // works the space at the desk's own pace (care 1). Its weight is also the
  // share of the town's tenant reps who know the space is on the market
  // (leasing.ts reachOf, the same law as a street building's): the word
  // spreads month by month from the owner's desk, or all at once from a
  // listing exclusive (Holding.broker). Its post is what the
  // player's desk asks, effective. It used to be a separate law —
  // absorption.ts leasingOdds, the building's capture of an aggregate
  // requirement — run beside the street's search.
  type PCand = { bbl: string; rec: ParcelRecord; avail: number; sc: number; mkt: number; post: number; load: number; letShare: number; pos: ReturnType<typeof posOf>; book?: LandlordAsk; care: number };
  const playerCands: Partial<Record<Comm, PCand[]>> = {};
  for (const k of COMM) {
    const list: PCand[] = [];
    for (const h of Object.values(s.holdings ?? {})) {
      if (h.leasingHold || (h.renovatingUntilM !== undefined && m < h.renovatingUntilM)) continue;
      const rec = resolveRec(parcels, s, h.bbl);
      if (!rec || !(useRentableSf(rec, k) > 0)) continue;
      const tours = new Set((s.lois ?? []).filter((l) => l.bbl === h.bbl && l.kind === "new").map((l) => l.tourId ?? -l.id)).size;
      if (tours >= (vacantSf(rec, h) > rec.bldgArea * 0.5 ? 3 : 2)) continue;
      const avail = Math.max(0, Math.round(useVacantSf(rec, h, k, m)));
      if (avail < minLettableSf(rec, k)) continue;
      const condIdx = h.condIdx ?? initialCondIdx(rec, m);
      const mkt = useRentPsfYr(rec, e, h.condition, k, condIdx);
      const post = currentAskPsfYr(rec, e, h, k) * (1 - currentPackage(e, h, k));
      if (!(mkt > 0) || !(post > 0)) continue;
      list.push({ bbl: h.bbl, rec, avail, sc: overallScore(rec, e, k, condIdx), mkt, post, load: expenseLoadPsf(rec, e, h.condition, k, h.assessed), letShare: 1 - avail / Math.max(1, useRentableSf(rec, k)), pos: posOf(rec), book: h.ask?.[k], care: reachOf(marketedAgeM(h, k, m), !!h.broker) });
    }
    playerCands[k] = list;
  }
  const shop = (firm: Tenant, k: Comm, want: number, from: string | undefined, stay: Option | null, moving: boolean, street = false): Option[] => {
    const q = firm.quality ?? 50;
    const termM = termOf(firm);
    const cands: { b?: Bld; roll?: StreetRoll; p?: PCand; avail: number; w: number }[] = [];
    let tot = 0;
    if (!street) for (const p of playerCands[k] ?? []) {
      if (p.bbl === from || p.avail < Math.min(want * REQ_FIT[k], p.avail + 1)) continue;
      const keen = KEEN_POW[k] ? Math.min(4, Math.pow(p.mkt / Math.max(0.01, p.post), KEEN_POW[k])) : 1;
      const w = Math.sqrt(p.avail) * Math.exp(-Math.abs(p.sc - q) / FIT_W) * keen * p.care * (0.85 + 0.15 * p.letShare);
      if (w > 0) { cands.push({ p, avail: p.avail, w }); tot += w; }
    }
    // (the street's buildings with a `k` leg, `streetOf` — pure performance; changes no number)
    const onStreet = streetOf(k);
    const reqFit = want * REQ_FIT[k];
    for (let i = 0; i < onStreet.length; i++) {
      const c = onStreet[i];
      const bbl = c.bbl;
      if (bbl === from) continue;
      const b = candBld(c, k);
      if (!b) continue;
      const roll = c.roll;
      const avail = availC(c, b, k);
      const floor = candFloor(c, b, k);
      if (avail < Math.max(floor, Math.min(reqFit, avail + 1))) continue;
      const letShare = 1 - avail / c.cap;
      const mkt = c.mkt;
      const keen = mkt > 0 && KEEN_POW[k] ? Math.min(4, Math.pow(mkt / Math.max(0.01, postedEff(bookOf(b, roll, k), e, k, mkt, false)), KEEN_POW[k])) : 1;
      // ...times the share of the town's tenant reps who know its space is
      // on the market (leasing.ts reachOf: its owner's desk spreads the word)
      const reach = reachOf(roll.vac?.[k] === undefined ? 0 : m - roll.vac[k]!, !!roll.broker);
      const w = Math.sqrt(avail) * Math.exp(-Math.abs(c.sc - q) / FIT_W) * keen * b.care * reach * (0.85 + 0.15 * letShare);
      if (!(w > 0)) continue;
      cands.push({ b, roll, avail, w }); tot += w;
    }
    const out: Option[] = stay ? [stay] : [];
    for (let n = 0; n < SHORTLIST && tot > 1e-12 && cands.length; n++) {
      let u = rng(s, "leasing") * tot, at = cands.length - 1;
      for (let i = 0; i < cands.length; i++) { u -= cands[i].w; if (u <= 0) { at = i; break; } }
      const c = cands[at];
      tot -= c.w; cands[at] = cands[cands.length - 1]; cands.pop();
      if (c.p) {
        // the player's space, valued the way the firm values a street suite
        const p = c.p;
        const take = Math.min(want, p.avail);
        const pc = placeCost(firm.fid !== undefined ? ctx.pts.get(firm.fid) : undefined, p.pos, hourCost(firm));
        const cap = rentCapacity(s.econ, firm, k);
        const worth = worthOf(firm, k, p.mkt, p.sc, take, pc.cost, k === "retail" ? footRel(p.bbl) : undefined, cap);
        const move = moving ? moveCostPsfYr(e, k, termM, firm) : 0;
        const u = gumbel(rng(s, "leasing"));
        const exp = expOf(k, typLoad(k), termM) - expOf(k, p.load, termM), taste = TASTE[k] * goingRent(k, p.mkt, going(k)) * u;
        const joint = worth + exp - p.post - move + taste;
        // THE SAME PARTICIPATION TEST AS THE STREET'S (below, 2026-11-21). A
        // firm keeps a suite on its list when it is better off there at the
        // LANDLORD'S RESERVATION — the least the book will take, its post less
        // the expected wait for the next tenant over the term (tenantMarket.ts
        // reservation) — and the rent is then bargained between the two. The
        // player's space was held to its full post instead (res = post), so a
        // building whose post sat above what firms valued it at was dropped
        // from every list while the street's equivalent was toured and let:
        // measured on seed 550991 (14 buildings given to the player, 24
        // months at the market stance), a prime 1,829 sf shop drew 0 letters —
        // all 5 shortlistings failed at full post (worth $32.3 vs post $40.4).
        // The player's book is the street's book (absorption.ts
        // currentAskPsfYr), so it has the same reservation; a building whose
        // book has not opened yet keeps its post.
        const res = p.book && p.book.a > 0 ? reservation(p.book, k, p.post, termM, false, false, monthsToLet(k), e) : p.post;
        if (joint + p.post - res < 0) continue;   // no lease at a loss, the street's test (below)
        out.push({ bbl: p.bbl, take, mkt: p.mkt, ff: footFactor(k, k === "retail" ? footRel(p.bbl) : undefined), ask: p.post, post: p.post, res, worth, move, joint, u, dLink: pc.dLink, dWork: pc.dWork, player: true,
          parts: { cap, fit: tenantQualityTerms(firm.quality ?? p.sc, p.sc).rent, dist: pc.cost / Math.max(1, take), exp, taste } });
        continue;
      }
      const b = c.b!, roll = c.roll!;
      const floor = minSfOf(b, k);
      let take = Math.min(want, c.avail);
      if (c.avail - take < floor) take = c.avail <= want * 1.4 ? c.avail : Math.max(floor, c.avail - floor);
      if (take < floor) continue;
      // NO LEASE AT A LOSS (2026-11-08). A firm's surplus in a suite at rent r
      // is joint + post - r (`bargain`); the least the landlord will take is
      // its reservation, res. If even that leaves the firm worse off than not
      // signing, the suite is not an option: a firm's alternative is always to
      // sign nothing (the participation constraint every bargaining model in
      // tenantMarket.ts assumes, `bidCeiling`, and the signing step never
      // applied). Without it 96-100% of the shops' signings were above the
      // firm's own value of the space every year, so rents never answered what
      // shops could pay: the asking index rose 52 -> 74 while retail vacancy
      // went 12% -> 37% (seed 11, years 31-41), shops' occupancy cost reached
      // ~43% of sales (ICSC/NRF: 8-12% is what shops sustain), new shops
      // stopped forming for a decade and a decade's backlog then formed in a
      // year (vacancy 33% -> 7% in twelve months).
      const o = value(firm, k, b, roll, take, termM, false, moving);
      // Every class (2026-11-08): it first applied to shops alone, since on
      // offices and sheds it took office vacancy to 4-5% and doubled firm
      // entry and exit — because their firms' value of space was read 16%
      // low (tenantBooks.ts rentCapacity, the effective anchor), not because
      // the constraint does not hold for them.
      if (o.joint + o.post - o.res < 0) continue;
      out.push(o);
    }
    out.sort((a, b) => b.joint - a.joint);
    return out;
  };
  return { R, m, owners, blds, bld, letOf, notReady, availOf, catchOf, foot, ctx, recOf, footRel, vacShare, bookOf, monthsToLet, going, asking, loadOf, typLoad, expOf, gTradeOf, termOf, value, shop, availIn, noteRoll, rollList, streetOf, candBld, candFloor, availC };
}
/** The street as the player's leasing desk's prospects see it this month (one view a month). */
const DESK_VIEW = new WeakMap<GameState, { m: number; v: ReturnType<typeof marketView> }>();
function deskView(s: GameState, parcels: ParcelTable) {
  const hit = DESK_VIEW.get(s);
  if (hit && hit.m === s.month) return hit.v;
  const v = marketView(s, parcels);
  DESK_VIEW.set(s, { m: s.month, v });
  return v;
}

/**
 * WHAT A FIRM TOURING ONE OF THE PLAYER'S FLOORS OFFERS (ONE ECONOMY step 4).
 * The firm weighs the player's space against its broker's shortlist on the
 * street — what each is worth to it (tenantMarket.ts worthOf: the market rent
 * for the address, its fit with the quality the firm shops for, its distance
 * from the firm's partners and people, a shop's walk-ins) and what each
 * landlord posts. It offers the player's posted rent when the player's space
 * is the better deal, and otherwise the most it can pay and still do as well
 * as on the street — where the runner-up's landlord would go to its own
 * reservation. A firm with nowhere else to go offers the posted rent.
 *
 * `postEff` is what the player posts, effective (face less the market's
 * package); returns the offer over it (at most 1), and the street building it
 * was weighed against. This replaced a coin flip: three letters in ten offered
 * 68-86% of the ask and the rest 90-110%, whoever the tenant was.
 */
/**
 * HOW MUCH OF THE GAP A FIRM HOLDS BACK IN ITS FIRST LETTER (see
 * offerForPlayer): its time in hand P — a sitting tenant's months to its lease
 * end, a firm looking an ordinary search (searchMonths) less the months it has
 * looked — against a search's months M, as P / (P + M). One rule for every
 * letter: a tour's (leasing.ts, tourOpen), a renewal's and an expansion's.
 */
export function holdBack(s: GameState, firm: Tenant, k: Comm, sitting: boolean): { patience: number; share: number } {
  const M = searchMonths(k);
  const seeker = firm.fid !== undefined ? s.econ.seekers?.find((x) => x.fid === firm.fid) : undefined;
  const patience = sitting
    ? Math.max(0, (firm.endM ?? s.month) - s.month)
    : Math.max(0, M - (s.month - (seeker?.since ?? s.month)));
  // (a class with no months-on-market figure — flats — holds nothing back)
  return { patience, share: M > 0 ? patience / (patience + M) : 0 };
}

export function offerForPlayer(s: GameState, parcels: ParcelTable, firm: Tenant, use: BuiltClass, sf: number, rec: ParcelRecord, score: number, mktHere: number, postEff: number, termM: number, sitting = false): { bid: number; alt?: string; res?: number; patienceM?: number } {
  if (!COMM.includes(use as Comm) || !(postEff > 0) || !(mktHere > 0)) return { bid: 1 };
  const k = use as Comm;
  const V = deskView(s, parcels);
  const from = firm.fid !== undefined ? s.econ.seekers?.find((x) => x.fid === firm.fid)?.from : undefined;
  const opts = V.shop(firm, k, sf, from, null, true, true);
  const c = opts[0];
  if (!c) return { bid: 1 };
  const pc = placeCost(firm.fid !== undefined ? V.ctx.pts.get(firm.fid) : undefined, posOf(rec), hourCost(firm));
  const worth = worthOf(firm, k, mktHere, score, sf, pc.cost, k === "retail" ? V.footRel(rec.bbl) : undefined, rentCapacity(s.econ, firm, k));
  // A SITTING TENANT WEIGHS ITS OWN SUITE WITH THE TASTE IT SIGNED ON
  // (Tenant.tasteU), as a street tenant does at its renewal (`value`, THE
  // MATCH PERSISTS); one from before the match was kept takes its first read
  // as its taste from here. A firm touring new space draws its taste for it.
  const u = sitting && firm.tasteU !== undefined ? firm.tasteU : gumbel(rng(s, "leasing"));
  if (sitting && firm.tasteU === undefined) firm.tasteU = +u.toFixed(4);
  const taste = TASTE[k] * goingRent(k, mktHere, V.going(k)) * u;
  // a sitting tenant renewing does not move; every street option costs it the move
  const hh = s.holdings[rec.bbl];
  const loadHere = expenseLoadPsf(rec, s.econ, hh?.condition ?? "standard", k, hh?.assessed);
  const rMax = worth + V.expOf(k, V.typLoad(k), termM) - V.expOf(k, loadHere, termM) - (sitting ? 0 : moveCostPsfYr(s.econ, k, termM, firm)) + taste - c.joint - (c.post - c.res);
  // `res` is that most, effective $/sf a year: the firm's RESERVATION here,
  // drawn once with its taste (the one exogenous draw: who this firm is). Its
  // answers to a counter are comparisons against it (leasing.ts tenantAnswer).
  //
  // IT OPENS WHERE THE STREET'S BARGAIN LANDS, NOT AT ITS MOST (2026-11-21).
  // It offered rMax whenever the street had better, so 31 letters in 34 kept
  // nothing back and any raise walked. A street firm signs at `bargain`: the
  // middle of its ceiling and what the landlord will go to (`reservation`:
  // the post less the months it expects to wait for the next tenant, plus the
  // make-ready when a sitting tenant would leave, over the term), never over
  // the post. The player's tenants open there by the same rule. A firm whose
  // most is under what the landlord would go to offers its most.
  const L = hh?.ask?.[k];
  const resL = reservation({ a: L?.a ?? postEff, c: L?.c ?? 0, t: L?.t ?? searchMonths(k), m: L?.m ?? s.month } as LandlordAsk, k, postEff, termM, sitting, false, V.monthsToLet(k), s.econ);
  const settle = rMax >= resL ? Math.max(resL, Math.min(postEff, (resL + rMax) / 2)) : rMax;
  // ...AND A FIRM WITH TIME OPENS UNDER IT (2026-12-01). The letter opened at
  // the settle point itself, so it left nothing to negotiate: half of new
  // letters and every renewal had no room over their offer (seed 12007), and
  // a counter of any size was refused (owner: "tenants reject a lot of your
  // counters"; "some tenants are obviously willing to negotiate more than
  // others"). In alternating offers the party that can wait longer keeps more
  // of the surplus (Rubinstein 1982): a firm whose lease ends next month
  // writes the number it will sign at, one that has a search's worth of
  // months in hand opens toward what the landlord would go to and lets the
  // landlord come up. Its time in hand (`patience`): a sitting tenant's months
  // to its lease end; a firm looking, an ordinary search (searchMonths, the
  // class's months on market) less the months it has looked. It holds back
  // that share of a search's months of the gap between the settle point and
  // the landlord's reservation, P / (P + M) [D: its own clock against the
  // class's; no constant]. Its most (`res`) does not move.
  const { patience, share } = holdBack(s, firm, k, sitting);
  const open = rMax >= resL ? settle - (settle - resL) * share : rMax;
  // A firm whose most is nothing writes no letter (bid 0: the caller reads it
  // as the tenant walking). There was a floor at 0.4 of the post here, a rail
  // that wrote letters at 0.45-0.53 of the post for firms the street would
  // never have signed (a street firm signs at or over its landlord's
  // reservation, `bargain`).
  return { bid: open > 0 ? Math.min(1, open / postEff) : 0, alt: c.bbl, res: rMax, patienceM: patience };
}

/**
 * THE ODDS A FIRM STAYS IN ONE OF THE PLAYER'S BUILDINGS AT ITS LEASE'S END,
 * from the same comparison a street firm makes when it shops its renewal
 * (`tickFirms`): the space it sits in at what the player posts, against every
 * street building its broker could show it — each at what its landlord posts,
 * what it is worth to this firm (its address, its fit, its distance from the
 * firm's partners and people, a shop's walk-ins) and the cost of the move.
 *
 * In expectation, so that it draws nothing: the firm's taste for each
 * building is the same Gumbel the street draws (TASTE), which makes the
 * choice a logit, and the broker's shortlist of SHORTLIST is each building's
 * chance of being on it (its weight in the draw, `shop`). So the odds are
 * 1 / (1 + Σ_j π_j exp((V_j - V_stay) / σ)), with V the firm's worth less the
 * posted rent less the move and σ the taste's scale at its own address.
 *
 * Reads the street as it stands and writes nothing: no landlord's book is
 * opened (a building without one posts the comps), and the location context is
 * built for this read alone. Read by `renewalIntent`, which a valuation calls.
 */
export function stayOdds(s: GameState, parcels: ParcelTable, firm: Tenant, use: BuiltClass, sf: number, rec: ParcelRecord, score: number, mktHere: number, postEff: number, termM: number): StayOdds {
  // THE STREET IS HANDED IN, NEVER REMEMBERED (2026-11-28). A read handed no
  // table used to fall back to the table this module last ticked, so the same
  // deed in the same state renewed on the street in the instance that ran the
  // month (the sim worker) and on no street at all (p = 1) in a fresh one (the
  // page's thread, a reloaded save): seed 12007, m1, one retail lease, a
  // rollover reserve of $18,921 against $1,168 and a mark $17,753 apart
  // (test/memo-purity.mjs). One state, one answer: every caller passes it.
  const P = parcels;
  if (!COMM.includes(use as Comm) || !(mktHere > 0) || !s.econ.streetRolls) return { p: 1 };
  const k = use as Comm;
  let hit = STAY_VIEW.get(s);
  if (!hit || hit.m !== s.month) { hit = { m: s.month, v: marketView(s, P, false), memo: new Map() }; STAY_VIEW.set(s, hit); }
  const key = `${rec.bbl}|${firm.fid ?? firm.name}|${k}|${Math.round(sf)}|${postEff.toFixed(2)}`;
  const was = hit.memo.get(key);
  if (was) return was;
  const V = hit.v, e = s.econ;
  const sigma = TASTE[k] * goingRent(k, mktHere, V.going(k));
  const pts = firm.fid !== undefined ? V.ctx.pts.get(firm.fid) : undefined;
  const hour = hourCost(firm);
  const here = placeCost(pts, posOf(rec), hour);
  const hs = s.holdings[rec.bbl];
  const typ = V.expOf(k, V.typLoad(k), termM);
  const vStay = worthOf(firm, k, mktHere, score, sf, here.cost, k === "retail" ? V.footRel(rec.bbl) : undefined, rentCapacity(e, firm, k)) + typ
    - postEff - V.expOf(k, expenseLoadPsf(rec, e, hs?.condition ?? "standard", k, hs?.assessed), termM);
  const q = firm.quality ?? score;
  const move = moveCostPsfYr(e, k, termM, firm);
  const cands: { w: number; v: number; bbl: string }[] = [];
  let tot = 0;
  // (the street's buildings with a `k` leg, `streetOf` — pure performance; changes no number)
  const street = V.streetOf(k);
  const reqFit = sf * REQ_FIT[k];
  for (let i = 0; i < street.length; i++) {
    const c = street[i];
    const bbl = c.bbl;
    if (bbl === rec.bbl) continue;
    const b = V.candBld(c, k);
    if (!b) continue;
    const roll = c.roll;
    const avail = V.availC(c, b, k);
    const floor = V.candFloor(c, b, k);
    if (avail < Math.max(floor, Math.min(reqFit, avail + 1))) continue;
    const mkt = c.mkt;
    if (!(mkt > 0)) continue;
    // the landlord's post, or — with no book yet — the comps, read and not opened
    const L = roll.ask?.[k];
    const post = L && L.a > 0 ? postedEff(L, e, k, mkt, false) : compsFace(e, mkt, k) * (1 - compsPackage(e, k));
    const keen = KEEN_POW[k] ? Math.min(4, Math.pow(mkt / Math.max(0.01, post), KEEN_POW[k])) : 1;
    const letShare = 1 - avail / c.cap;
    // the share of tenant reps who know it is on the market, as `shop` reads it
    const reach = reachOf(roll.vac?.[k] === undefined ? 0 : s.month - roll.vac[k]!, !!roll.broker);
    const w = Math.sqrt(avail) * Math.exp(-Math.abs(c.sc - q) / FIT_W) * keen * b.care * reach * (0.85 + 0.15 * letShare);
    if (!(w > 0)) continue;
    let take = Math.min(sf, avail);
    if (avail - take < floor) take = avail <= sf * 1.4 ? avail : Math.max(floor, avail - floor);
    if (take < floor) continue;
    const pc = placeCost(pts, b.pos, hour);
    const worth = worthOf(firm, k, mkt, c.sc, take, pc.cost, k === "retail" ? V.footRel(bbl) : undefined, rentCapacity(e, firm, k));
    cands.push({ w, v: worth + typ - post - V.expOf(k, V.loadOf(b, k), termM) - move, bbl });
    tot += w;
  }
  let sum = 0, best: string | undefined, bestV = -Infinity;
  for (const c of cands) {
    const pi = Math.min(1, SHORTLIST * c.w / tot);
    sum += pi * Math.exp(Math.max(-50, Math.min(50, (c.v - vStay) / Math.max(1e-6, sigma))));
    if (c.v > bestV) { bestV = c.v; best = c.bbl; }
  }
  const altAt = best ? V.blds.get(best)?.rec.address : undefined;
  const out = { p: 1 / (1 + sum), ...(best ? { alt: best } : {}), ...(altAt ? { altAt } : {}) };
  hit.memo.set(key, out);
  return out;
}
/** The street as a valuation's renewal read sees it, built apart from the month's own views (`stayOdds`). */
const STAY_VIEW = new WeakMap<GameState, { m: number; v: ReturnType<typeof marketView>; memo: Map<string, StayOdds> }>();
/**
 * THE MONTH'S VIEWS DIE WITH THE MONTH (2026-11-28). STAY_VIEW and DESK_VIEW
 * are keyed on the state object, and the tick mutates that one object in
 * place for the whole month (sim.ts tickMonth). A view first built by a
 * read partway through the tick (a loan test, the net-worth history) is a
 * view of the half-finished month, and it stayed on the returned state: every
 * read after the month in the instance that ran it reused it, while a fresh
 * instance (the page's thread, a reloaded save) built it from the month as it
 * ended — seed 12007, m4, one deed marked $4,929,162 against $4,929,140
 * (test/memo-purity.mjs). They are dropped as the month closes (sim.ts
 * tickMonth). This cannot change a tick: the next one starts a new month on a
 * clone (a new key) or on the same copy, where a view keyed to the old month
 * is rebuilt anyway.
 */
export function forgetStreetViews(s: GameState): void {
  STAY_VIEW.delete(s);
  DESK_VIEW.delete(s);
  IND_VIEW.delete(s);
}
/** The odds a firm stays, and the street building it would most likely go to (its bbl and address). */
export interface StayOdds { p: number; alt?: string; altAt?: string }

function tickFirms(s: GameState, parcels: ParcelTable, opening: boolean) {

  // THE REGION'S EMPTY SHED FLOOR OFF THE MAP, as a share of all its empty
  // shed floor: where a relocating shed tenant finds room (read once a month).
  let shedOff: number | undefined;
  const shedOffShare = (): number => {
    if (shedOff !== undefined) return shedOff;
    const e0 = s.econ, k0 = "industrial";
    let mapCap = 0, letMap = 0;
    for (const [bbl0, roll0] of Object.entries(e0.streetRolls ?? {})) {
      const rec0 = resolveRec(parcels, s, bbl0);
      if (rec0) mapCap += useRentableSf(rec0, k0);
      for (const t0 of roll0.t) if (useOf(t0) === k0) letMap += t0.sf;
    }
    const pCap = e0.playerNow?.sf?.[k0] ?? 0, pLet = e0.playerNow?.occ?.[k0] ?? 0;
    const offCap = Math.max(0, (e0.stock?.[k0] ?? 0) - mapCap - pCap);
    const offOcc = Math.max(0, (e0.occupied?.[k0] ?? 0) - letMap - pLet);
    const avMap = Math.max(0, mapCap + pCap - letMap - pLet), avOff = Math.max(0, offCap - offOcc);
    shedOff = avMap + avOff > 0 ? avOff / (avMap + avOff) : 0;
    return shedOff;
  };  const e = s.econ;
  const R = e.streetRolls!;
  const m = s.month;
  e.seekers ??= [];
  const V = marketView(s, parcels);
  const { owners, blds, bld, letOf, availOf, catchOf, ctx, recOf, bookOf, termOf, value, shop, noteRoll, rollList } = V;
  // (`rollList` is `Object.entries(R)` as the view was built: no roll joins or leaves the street
  // inside the month's tick (syncStreetRolls does that, between months), so every pass below
  // walks the same rolls in the same order without listing them again — pure performance;
  // changes no number.)
  const seeking = new Map<number, Seeker>();
  for (const k of e.seekers) seeking.set(k.fid, k);
  const ratio = (k: Comm) => e.streetSpace?.[k] && (e.streetSpace[k] as { ratio?: number }).ratio || 1;
  const handed: Record<string, number> = { office: 0, retail: 0, industrial: 0 };
  const vacate = (roll: StreetRoll, t: Tenant, sf = t.sf) => {
    const k = useOf(t);
    handed[k] = (handed[k] ?? 0) + sf;
    (roll.ready ??= []).push({ use: k, sf, readyM: m + makeReadyMonths(k) });
  };
  // A FIRM THAT RENEWS FOR LESS FLOOR HANDS THE REST BACK (2026-11-19): feet
  // its landlord has to make ready and let like any other, and lettings the
  // market will have to make. They were dropped from the roll without being
  // counted: the town's turnover (`turnMeas`, the gross lettings the months
  // to let are read on, proforma.ts grossLettingsMo) left them out, and the
  // feet were on offer the same month. Measured, seeds 31337 / 12007 / 550991
  // over 50 years: 0.5-1.2% of let office space a year handed back this way,
  // a fifth to a third of everything handed back in the tight years (2.2-3.6%
  // a year by failures and moves), so the office clock read 22-23 months to
  // let at 5% vacancy where the lettings actually made say about 15.
  // THE RENEWAL COMMISSION, the player's law (leasing.ts principalFee): a
  // firm's sitting tenant renewing costs its landlord RENEWAL_SELF_FEE of the
  // base rent over the new term, as every renewal letter the player signs
  // does. The street paid nothing per renewal; a flat leasing budget on the
  // firm's book (rivals.ts, 0.18% of AUM a year when behind the market) stood
  // in for every commission (playtest parity, 2026-12-12).
  const renewed = (roll: StreetRoll, t: Tenant, gaveBack: number, bbl?: string) => {
    if (gaveBack > 0 && !opening) vacate(roll, t, gaveBack);
    const lord = bbl !== undefined && !opening ? owners.get(bbl) : undefined;
    if (lord) {
      const freeM = t.freeUntilM !== undefined ? Math.max(0, t.freeUntilM - m) : 0;
      const termM = Math.max(0, t.endM - m - freeM);
      const fee = Math.round(t.rentPsf * t.sf * (termM / 12) * RENEWAL_SELF_FEE);
      if (fee > 0) { lord.cash -= fee; mleg(s, rk(lord), "cash", -fee, "leasing", "x:brokers"); noteRivalOpex(s, lord, "leasing", fee); }
    }
  };

  // Headcount that closed or left town this month, by class — what new firms replace.
  const lost: Record<string, number> = { office: 0, retail: 0, industrial: 0 };
  const eco = e.eco, indOf = industryMap(s);
  IND_VIEW.set(s, { m: s.month, ind: indOf });
  const dzAcc: Record<string, [number, number]> = {};

  /** What the firm would renew for in its own building (`premises`). */
  const renewTake = (b: Bld, roll: StreetRoll, t: Tenant, need: number) => premises(b, roll, t, need);
  /**
   * A FIRM SIGNS where its shortlist says it is best off, at the rent it
   * bargained (`bargain`: the landlord has to beat the runner-up): the
   * landlord's asking rent on the face, the rest as free months. Writes the
   * comp, teaches the landlord, and — for a firm that moved — the line that
   * says why. Returns the lease.
   */
  const signAt = (firm: Tenant, k: Comm, pick: Option, second: Option | undefined, want: number, fromBbl: string | undefined, fromPlayer: string | undefined, was: Seeker["was"], cause?: number, contest?: { eff: number; turned: number }): Tenant | null => {
    const b = blds.get(pick.bbl) ?? bld(pick.bbl);
    const roll = R[pick.bbl];
    if (!b || !roll) return null;
    const sc = b.sc[k] ?? 50;
    const qt = tenantQualityTerms(firm.quality ?? sc, sc);
    const band = termBandM(firm.credit);
    // THE TERM IS CHOSEN TOO (2026-10-16): within its covenant's band, a firm
    // in a trade that is growing fast signs shorter — it expects to outgrow
    // the suite, and a short lease is the option to move — and one in a
    // shrinking trade signs longer at today's rent (Grenadier 1995 on the
    // option value in lease term; the covenant bands stay, since they are
    // what landlords and their lenders will take from each grade).
    // The middle of the band, tilted by the trade (leasing.ts chosenTermM — the
    // player's tenants choose by the same rule); it was a draw across the band.
    void band;
    const termM = chosenTermM(e, firm.credit, firm.sector) * qt.term;
    // a contested suite signs at the price its best-and-final set (`contestPrice`),
    // on the face when that is above the ask: no free months then
    // ...and never above the most the firm would pay (its surplus at zero,
    // post + joint), nor below what the landlord will take
    const eff = contest ? Math.max(pick.res, Math.min(contest.eff, pick.post + pick.joint)) : dealEff(pick, second);
    // the face is the ask (or the deal's rent over it), the gap free months
    // up to the most a lease carries, and past that a lower face (`leaseShape`)
    const { face, freeM } = leaseShape(Math.max(pick.ask, eff), eff, 0, termM, k);
    const carry: Partial<Tenant> = {
      fid: firm.fid, quality: firm.quality, staff: firm.staff, empRef: firm.empRef, fin: firm.fin,
      ...(firm.ind !== undefined ? { ind: firm.ind } : {}), ...(firm.empInd !== undefined ? { empInd: firm.empInd } : {}),
    };
    const lease = streetLease(s, b.rec, b.cond, b.condIdx, k, pick.take, { name: firm.name, sector: firm.sector, credit: firm.credit, ...carry },
      face / Math.max(0.01, pick.mkt), termM, freeM);
    // Signed for the people it has now, at today's rent — and on the taste that chose this suite.
    lease.staffSign = firm.staff ?? 1;
    if (pick.u !== undefined) lease.tasteU = +pick.u.toFixed(4);
    const spw = rentSpw(s, k);
    lease.hcRef = want / (lvlNow(s, k) * spw);
    if (spw !== 1) lease.spw = spw;
    roll.t.push(lease);
    noteRoll(roll);
    const effSigned = face * paidShare(termM, freeM);
    // the comp, normalised to an ordinary building — a shop's walk-ins taken out with its address
    recordLease(e, k, m, face, effSigned, pick.mkt * pick.ff, pick.take, Math.max(0, Math.min(N_BANDS - 1, Math.floor(sc / 10))), swingOf(e, b.rec, k, sc), false, locBandOf(b.rec, k));
    const since = roll.vac?.[k];
    const left = availOf(b, roll, k);
    const full = left < minSfOf(b, k);
    // what the letting took of what it had to let: all of it, when it filled the building
    noteLetting(bookOf(b, roll, k), k, since === undefined ? 0 : Math.max(0, m - since), full ? 1 : pick.take / Math.max(1, pick.take + left), V.monthsToLet(k), opening);
    // THE OWNER'S LEASING RECORD (letRecord.ts, step 9.07): a new letting of a
    // firm's space, its months dark against the market's months to let and
    // the rent signed against the building's market rent
    const lord = owners.get(pick.bbl);
    // THE COMMISSION IS PAID AT THE SIGNING, the player's law (leasing.ts
    // principalFee): a listing exclusive's EXCLUSIVE_FEE, else the tenant's
    // broker's TENANT_REP_FEE, on the base rent over the term. The street paid
    // only an exclusive's extra points, with a flat leasing budget on the
    // firm's book standing in for the rest (playtest parity, 2026-12-12).
    if (lord && !opening) {
      const fee = Math.round(face * pick.take * (termM / 12) * (roll.broker ? EXCLUSIVE_FEE : TENANT_REP_FEE));
      if (fee > 0) { lord.cash -= fee; mleg(s, rk(lord), "cash", -fee, "leasing", "x:brokers"); noteRivalOpex(s, lord, "leasing", fee); }
    }
    if (lord && !opening) {
      const mtl = V.monthsToLet(k);
      if (mtl > 0) noteLet(s, lord, "ms", (since === undefined ? 0 : Math.max(0, m - since)) / mtl);
      const mk = pick.mkt * pick.ff;
      if (mk > 0) noteLet(s, lord, "rent", effSigned / mk);
    }
    // ...and, when it turned firms away, from what the space fetched (tenantMarket.ts noteContest)
    if (contest && contest.turned > 0) noteContest(bookOf(b, roll, k), effSigned, opening);
    if (full) { roll.vac ??= {}; delete roll.vac[k]; if (roll.vsf) delete roll.vsf[k]; }
    // WHY IT MOVED: where it went, what it pays against what it paid, and how much nearer its partners and people it is.
    if ((fromBbl || fromPlayer) && !opening) {
      const oldRec = recOf((fromBbl ?? fromPlayer)!);
      const old = placeCost(firm.fid !== undefined ? ctx.pts.get(firm.fid) : undefined, oldRec ? posOf(oldRec) : null, 1);
      const rentCh = was?.rent ? effSigned / was.rent - 1 : NaN;
      const grew = pick.take > firm.sf * 1.2 ? ` · ${(firm.sf / 1000).toFixed(1)}k → ${(pick.take / 1000).toFixed(1)}k sf` : "";
      const line = movedLine(b.rec.address, rentCh, old.dLink, pick.dLink, old.dWork, pick.dWork) + grew;
      const whyId = why(s, {
        k: "tenant.moved", a: "tenant", aid: firm.fid !== undefined ? String(firm.fid) : undefined, name: firm.name, bbl: fromBbl ?? fromPlayer,
        n: { sf: pick.take, rentPsf: +effSigned.toFixed(2), ...(Number.isFinite(rentCh) ? { rentCh: +rentCh.toFixed(3) } : {}),
          ...(Number.isFinite(old.dLink - pick.dLink) ? { closerM: Math.round(old.dLink - pick.dLink) } : {}) },
        t: `${firm.name} ${line}`,
      }, [cause]);
      if (fromBbl) {
        (e.streetFailed ??= []).push({ m, bbl: fromBbl, name: firm.name, sf: firm.sf, use: k, why: "left", to: b.rec.address, whyId });
        if (firm.sf >= 8000) noteTenantMove(s, { kind: "leave", who: firm.name, sf: firm.sf, bbl: fromBbl, to: b.rec.address });
      } else if (fromPlayer) {
        // One of the player's old tenants has landed — and where is news.
        if (pick.take >= 8000) noteTenantMove(s, { kind: "leave", who: firm.name, sf: pick.take, bbl: fromPlayer, to: b.rec.address });
        const owner = owners.get(b.bbl);
        s.news.unshift({ q: m, kind: "info", why: whyId,
          text: `${firm.name}, who left your building at ${oldRec?.address ?? "one of your buildings"}, has signed for ${(pick.take / 1000).toFixed(1)}k sf at ${b.rec.address}${owner ? ` — ${owner.name}'s building` : ""} · rent ${Number.isFinite(rentCh) ? fmtPct(rentCh) : "—"} against what it paid you.` });
      }
    }
    return lease;
  };
  // ---- 1. the firms in the street's buildings: books, failures, expiries
  for (const [bbl, roll] of rollList) {
    const b = bld(bbl);
    if (!b) continue;
    if (roll.ready) { roll.ready = roll.ready.filter((r) => r.readyM > m); if (!roll.ready.length) delete roll.ready; }
    const keep: Tenant[] = [];
    for (const t of roll.t) {
      const k = useOf(t);
      ensureFirm(s, t);
      // HEADCOUNT IS THE FIRM'S OWN DECISION: half of its trade's swing in
      // demand (new entrants carry the other half — see formation below),
      // and its own run of sales against its trade's (luck is relative: what
      // one firm wins from its rivals another loses, so the firm-specific part
      // nets out across the trade — survivors growing must not add jobs the
      // trade does not have).
      // ...ITS INDUSTRY'S, NOT ITS TRADE'S (2026-10-28, ONE ECONOMY step 2):
      // the employment the city's books say its industry staffs to (economy.ts
      // `staff`), month on month; a firm the books have not met yet keeps its
      // staff for the month.
      const za = (dzAcc[t.sector] ??= [0, 0]), hw = firmHc(t);
      const dz = staffMonth(s, t, k, k === "retail" ? catchOf(bbl) : undefined, indOf);
      za[0] += hw * Math.exp(0.7 * dz); za[1] += hw;   // 0.7: staffMonth's own (fz)
      // The contractual bump on each anniversary — NOT IN THE PRE-HISTORY
      // (2026-12-01). The opening's years run at today's prices: nothing in
      // them inflates, so the market a firm signs at in year -12 is today's.
      // A bump is the lease keeping pace with rents that rise (about inflation:
      // 2.5-3%), and applied over a history where rents did not rise it
      // compounded the opening's rolls above the market they open on —
      // measured, opening leases at a median 1.14-1.56x the market rent
      // against 1.0-1.1x for the leases the street signs in its first years,
      // so a building's income fell at every expiry for a reason the town's
      // own market never produced (owner: "the city starts with higher rents
      // than it should").
      const age = m - t.startM;
      if (!growing && age > 0 && age % 12 === 0) t.rentPsf = +(t.rentPsf * (1 + bumpOf(t) / 100)).toFixed(2);
      // A LEASE WITH NO FREE MONTHS PAYS RENT IN EVERY MONTH, THE OPENING'S
      // INCLUDED (2026-11-13). "No free rent" was read as free until month -1,
      // and the opening's history runs on months below zero: through all of
      // it every firm without a free-rent date paid no rent in its books.
      // Measured, town 103 shops: 370 of 510 firms in a "free" month every
      // month of the history, 7% losing money; the month before the game the
      // rent arrived, 26% were losing money, and insolvencies ran four to
      // five times the history's for the game's first year — the floors they
      // left, the catch-up wave of new firms and the bidding for what was
      // left are the first years' vacancy swing and rent run in every class.
      const f = tickTenantFin(e, t, m < (t.freeUntilM ?? -Infinity) ? 0 : t.rentPsf * t.sf, e.creditIdx ?? 1);
      if (tenantInsolvent(f) || rng(s, "leasing") < BACKGROUND_FAIL[t.credit]) {
        if (k in lost) lost[k] += firmHc(t);
        // WHY (why.ts): a firm the size of an anchor (rivals.ts reads them) writes what failed it
        const whyId = t.sf >= 8000 ? whyFirmDark(s, t, f, bbl) : undefined;
        (e.streetFailed ??= []).push({ m, bbl, name: t.name, fid: t.fid, sf: t.sf, use: k, why: "dark", credit: t.credit, ...(whyId ? { whyId } : {}) });
        (e.failedSf ??= { office: 0, retail: 0, multifamily: 0, industrial: 0 })[k] += t.sf;
        seeking.delete(t.fid!);
        vacate(roll, t);
        continue;                                   // went dark: the suite is empty
      }
      if (!COMM.includes(k)) { keep.push(t); continue; }
      const mine = seeking.get(t.fid!);
      // at a lease event the firm sizes to today's rent; between them it holds what it signed for
      const need = mine || t.endM <= m ? firmNeedNow(s, t) : firmNeed(s, t);
      if (mine) {
        // Holding over while it looks. When the holdover runs out it takes the
        // best it has been shown — its own suite included, on a fresh lease
        // sized to what the building can give it.
        mine.want = Math.round(need);
        if (t.endM <= m) {
          seeking.delete(t.fid!);
          const kk = k as Comm;
          const room = availOf(b, roll, kk);
          const outgrown = need > t.sf * 1.25 && room < need - t.sf;
          const stayOpt = outgrown ? null : value(t, kk, b, roll, renewTake(b, roll, t, need), termOf(t), true, true);
          // out of time: it signs on the street (a tour at the player's desk takes months)
          const opts = shop(t, kk, Math.round(need), bbl, stayOpt, true, true);
          const best = opts[0];
          if (best && !best.stay) {
            const lease = signAt(t, kk, best, opts[1], Math.round(need), bbl, undefined, mine.was, mine.whyId);
            if (lease) { vacate(roll, t); continue; }
          }
          renewed(roll, t, renewInPlace(s, b, roll, t, need, stayOpt ? { face: stayOpt.ask, eff: bargain(stayOpt, opts.find((o) => !o.stay)), ff: stayOpt.ff } : undefined, bookOf(b, roll, kk)), bbl);
          noteRoll(roll);
        }
        keep.push(t);
        continue;
      }
      if (t.endM <= m) {
        // AN OFFICE OR A SHOP CLOSES OR LEAVES TOWN WHEN NOTHING HERE PAYS
        // (2026-11-11): neither renewing its own suite (at the landlord's
        // reservation, on the taste it signed on) nor any suite its broker can
        // show it leaves it better off than signing nothing — the participation
        // test every new lease on the street passes (`shop`). A firm whose trade
        // has more firms than work loses staff and sales first (above), so it is
        // that trade's firms that fail the test. It was a die on EXIT_BASE ×
        // (firms per payroll)^4, and a firm that failed the test renewed anyway,
        // at a loss. A firm that has OUTGROWN its suite is not choosing to
        // close: it goes to market and holds over while it looks (below). Sheds
        // keep their regional move (SHED_MOVE): the off-map region they
        // relocate to is not modelled building by building.
        //
        // A SHED TENANT ON THE MOVE GOES WHERE THE EMPTY FLOOR IS (2026-11-11).
        // Of the sheds' expiring leases, SHED_MOVE are tenants relocating within
        // the region; each takes empty floor where the region has it — off the
        // map in proportion to the region's empty floor off it, otherwise on the
        // map, where it goes looking like any mover. It used to leave the map on
        // a die whatever the region had (a town whose region was empty lost
        // three in ten expiring sheds to nowhere), scaled by (firms per
        // payroll)^4. A shed tenant that is not on the move decides as an
        // office or a shop does: it leaves only when nothing pays.
        const kx = k as Comm;
        let leaves = false;
        let mover = false;
        if (kx === "industrial" && rng(s, "leasing") < SHED_MOVE) {
          mover = true;
          // where it goes, as a flow: the region's share of the movers builds
          // up month to month, and a mover leaves the map each time a whole
          // one has (no die on the destination)
          e.shedOffAcc = (e.shedOffAcc ?? 0) + shedOffShare();
          leaves = e.shedOffAcc >= 1;
          if (leaves) e.shedOffAcc -= 1;
        }
        if (!mover) {
          const room0 = availOf(b, roll, kx);
          const outgrown0 = need > t.sf * 1.25 && room0 < need - t.sf;
          const stay0 = outgrown0 ? null : value(t, kx, b, roll, renewTake(b, roll, t, need), termOf(t), true, true);
          const pays = (o: Option) => o.joint + o.post - o.res >= 0;
          leaves = !outgrown0 && !(stay0 && pays(stay0)) && !shop(t, kx, Math.round(need), bbl, null, true, true).length;
        }
        if (leaves) {
          lost[k] += firmHc(t);
          // WHY: a firm of size that left town writes its books as they stood
          const whyId = t.sf >= 5000 && !opening ? why(s, {
            k: "tenant.leftTown", a: "tenant", aid: String(t.fid), name: t.name, bbl,
            n: { sf: t.sf, rentYr: Math.round(t.rentPsf * t.sf), firmsPerWork: +ratio(k).toFixed(2) },
            t: `${t.name} left town at lease end · ${(t.sf / 1000).toFixed(1)}k sf${ratio(k) > 1.05 ? ` · its trade has ${Math.round((ratio(k) - 1) * 100)}% more firms here than work` : ""}`,
          }, [whyTenantBooks(s, t, f)]) : undefined;
          (e.streetFailed ??= []).push({ m, bbl, name: t.name, fid: t.fid, sf: t.sf, use: k, why: "left", ...(mover ? { reloc: true } : {}), ...(whyId ? { whyId } : {}) });
          vacate(roll, t);
          continue;
        }
        // THE FIRM SHOPS ITS RENEWAL (tenantMarket.ts): its own suite, at
        // what its landlord will take from a sitting tenant, against the
        // broker's shortlist, net of what moving costs. It renews in place
        // when that is best and goes to market when it is not — or when it has
        // outgrown a building with no room to give it.
        const kk = k as Comm;
        const room = availOf(b, roll, kk);
        const outgrown = need > t.sf * 1.25 && room < need - t.sf;
        const stayOpt = outgrown ? null : value(t, kk, b, roll, renewTake(b, roll, t, need), termOf(t), true, true);
        const opts = shop(t, kk, Math.round(need), bbl, stayOpt, true);
        const best = opts[0];
        if (outgrown || mover || (best && !best.stay)) {
          const sk: Seeker = { fid: t.fid!, use: kk, want: Math.round(need), since: m, why: outgrown ? "grow" : "move", from: bbl,
            was: { rent: t.rentPsf } };
          e.seekers.push(sk);
          seeking.set(t.fid!, sk);
          t.endM = m + HOLDOVER_M;
        } else {
          const renewEff = stayOpt ? bargain(stayOpt, opts.find((o) => !o.stay)) : undefined;
          renewed(roll, t, renewInPlace(s, b, roll, t, need, stayOpt ? { face: stayOpt.ask, eff: renewEff!, ff: stayOpt.ff } : undefined, bookOf(b, roll, kk)), bbl);
          noteRoll(roll);
          // A SITTING TENANT THAT RENEWS AT THE ASK is the landlord's read of
          // a tight market: no building its broker could show it was close
          // enough to bargain the rent down (bargain: the post stands unless
          // the runner-up's landlord is hungrier). The landlord learns what a
          // letting at once teaches — the package back, then the face up
          // (tenantMarket.ts noteLetting) — when it has nothing else of the kind
          // to let. It learned this only when the tenant had nowhere else at
          // all (2026-11-18): in a town whose office tenants renew ~85% of the
          // time and seldom move, the few vacancies that let fast were then the
          // only way up, and office rent kept inflation at 2-3% vacancy and no
          // more for decades. A renewal bargained down teaches nothing upward.
          if (stayOpt && renewEff !== undefined && renewEff >= stayOpt.post * 0.995 && availOf(b, roll, kk) < minSfOf(b, kk)) noteLetting(bookOf(b, roll, kk), kk, 0, 1, V.monthsToLet(kk), opening);
        }
      } else if (need > t.sf * 1.5) {   // half again its feet: it acts (no monthly die, 2026-11-11) [K]
        // Outgrown mid-lease: next door if the building has it, else go looking.
        const room = availOf(b, roll, k);
        if (room >= need - t.sf) { t.sf = premises(b, roll, t, need); noteRoll(roll); }
        // ...GO LOOKING ONLY IF IT HAS GROWN SINCE IT SIGNED (2026-11-19). A
        // shop or a shed signs for as little as half the floor it wants
        // (REQ_FIT 0.5; an office 0.8), so a firm that took a suite at half
        // its want was "half again over its feet" the day it moved in and
        // went straight back to market, mid-lease, every time. Measured, seed
        // 31337, years 1-5: 22% of shops and 26% of sheds over the line at
        // any month against 2% of offices; firms holding 34% of the let shop
        // floor and 50% of the shed floor went looking mid-lease each year
        // and 12% and 18% of it moved (office 2.4%), which is most of why
        // shops and sheds handed back 17-25% of their floor a year against
        // about 5% from the retention the studies report (market.ts
        // TURNOVER_YR). A firm that took less than it wanted knew it when it
        // signed, and has the lease to live with it: it takes more floor in
        // its own building when there is some (above) and shops for its full
        // need at the lease's end. What sends it to market mid-lease is the
        // same half again, of its own staff since it signed.
        else if ((t.staff ?? 1) > Math.max(0.2, t.staffSign ?? 1) * 1.5) {
          e.seekers.push({ fid: t.fid!, use: k, want: Math.round(need), since: m, why: "grow", from: bbl, midLease: true });
          seeking.set(t.fid!, e.seekers[e.seekers.length - 1]);
        }
      }
      keep.push(t);
    }
    roll.t = keep;
  }
  // Seekers whose firm is gone; new firms that ran out of patience (they settle elsewhere).
  // A firm that had been trading here and gave up looking has left town, and
  // a new one replaces it like any other exit. A START-UP that never found a
  // floor never traded here: replacing it as a closure kept the queue of
  // the unhoused topped up for ever — measured, 400k sf of searchers beside
  // 360k sf of empty shops, read as a shortage, rents up 70% at 25% vacancy.
  for (const k of e.seekers) if (k.t && !k.from && k.why !== "new" && m - k.since > PATIENCE_M[k.use]) lost[k.use] += firmHc(k.t);
  e.seekers = e.seekers.filter((k) => seeking.get(k.fid) === k
    && (k.from ? !!R[k.from]?.t.some((t) => t.fid === k.fid) : !!k.t)
    && ((k.from && !k.midLease) || m - k.since <= PATIENCE_M[k.use]));
  for (const k of e.seekers) if (k.t) { k.want = Math.round(firmNeedNow(s, k.t)); k.t.spw = rentSpw(s, k.use); }

  // ---- 2. space and headcount by class, and the firms that form
  const space: NonNullable<GameState["econ"]["streetSpace"]> = {};
  const scores: Record<Comm, { sc: number; cap: number }[]> = { office: [], retail: [], industrial: [] };
  for (const k of COMM) space[k] = { let: 0, cap: 0, seek: 0, byBand: { stock: new Array(N_BANDS).fill(0), occ: new Array(N_BANDS).fill(0) } };
  for (const [bbl, roll] of rollList) {
    const b = bld(bbl);
    if (!b) continue;
    for (const k of COMM) {
      const c = b.cap[k];
      if (!c) continue;
      const l = letOf(roll, k);
      const band = Math.max(0, Math.min(N_BANDS - 1, Math.floor((b.sc[k] ?? 50) / 10)));
      const sp = space[k]!;
      sp.cap += c; sp.let += l;
      sp.byBand!.stock[band] += c; sp.byBand!.occ[band] += Math.min(c, l);
      scores[k].push({ sc: b.sc[k] ?? 50, cap: c });
    }
  }
  for (const h of Object.values(s.holdings)) for (const t of h.tenants ?? []) if (COMM.includes(useOf(t))) ensureFirm(s, t);
  for (const sk of e.seekers) if (sk.t) space[sk.use]!.seek += sk.want;
  e.dzBar = Object.fromEntries(Object.entries(dzAcc).map(([sec, [a, w]]) => [sec, w > 0 && a > 0 ? Math.log(a / w) / 0.7 : 0]));
  // each trade's payroll this month against last (its industries', economy.ts): the term a signing firm chooses reads it
  const tradeR: Record<string, number> = {};
  for (const [sec, b] of Object.entries(e.firmBooks ?? {})) tradeR[sec] = b.emp / Math.max(1e-6, e.tradeEmpPrev?.[sec] ?? b.emp);
  e.tradeEmpPrev = Object.fromEntries(Object.entries(e.firmBooks ?? {}).map(([sec, b]) => [sec, b.emp]));
  const secW: Partial<Record<Comm, Partial<Record<string, number>>>> = {};
  // THE ISLAND'S FIRMS BY INDUSTRY AND FLOOR, in heads (ONE ECONOMY step 2):
  // what new firms are formed against.
  const named: Record<Comm, Float64Array> = { office: new Float64Array(N_IND), retail: new Float64Array(N_IND), industrial: new Float64Array(N_IND) };
  // EVERY FOOT DEMANDED IS A NAMED FIRM'S (FORMULA_LEDGER #10): the class's
  // demand is the sum of its firms' needs — heads × their industry's feet a
  // worker — and what they hold beyond it is what they put on the sublet
  // market (market.ts `sublet`), firm by firm.
  const needSf: Record<Comm, number> = { office: 0, retail: 0, industrial: 0 };
  const movers: Record<Comm, { t: Tenant; d: number } | undefined> = { office: undefined, retail: undefined, industrial: undefined };
  let jobs = 0;
  const tradeAdd = (t: Tenant, holds: boolean) => {
    const k = useOf(t);
    if (!(k in named)) return;
    const h = firmHc(t), heads = tenantHeads(t);
    const ws = (secW[k] ??= {});
    ws[t.sector] = (ws[t.sector] ?? 0) + h;
    const ind = t.ind ?? indOf.get(t.fid!);
    const need = firmNeed(s, t);
    // A SHOP GROWS BY OPENING ANOTHER SHOP (2026-10-30). A store's floor is
    // set by its format and its staff flex with its sales; a trade's growth
    // in shop jobs comes as more stores (County Business Patterns: retail and
    // food-service establishments ~5.4 per 1,000 people, about level for
    // decades while their payrolls grew). Counted at its full heads, a shop
    // that took on staff in a full building met its industry's island heads
    // by itself, so no new shop formed and the ones that closed were not
    // replaced. Measured, seed 22, 70 years: the shop industries' island
    // heads +61%, their shops 477 -> 273, the feet they held 1.47M -> 1.32M
    // against 2.35M their heads need, shop vacancy 14% -> 34%. A shop that
    // holds its premises counts the heads its floor holds; the rest is a gap
    // a new shop forms into.
    const held = holds && k === "retail" && need > 0 ? Math.min(1, t.sf / need) : 1;
    if (ind !== undefined) named[k as Comm][ind] += heads * held;
    jobs += heads;
    needSf[k as Comm] += need;
    if (holds) space[k]!.excess = (space[k]!.excess ?? 0) + Math.max(0, t.sf - need);
    const d = heads - (t.hdNote ?? 0), mv = movers[k as Comm];
    if (!mv || Math.abs(d) > Math.abs(mv.d)) movers[k as Comm] = { t, d };
  };
  for (const [, roll] of rollList) for (const t of roll.t) tradeAdd(t, true);
  for (const h of Object.values(s.holdings)) for (const t of h.tenants ?? []) tradeAdd(t, true);
  for (const sk of e.seekers) if (sk.t) tradeAdd(sk.t, false);
  e.firmJobs = Math.round(jobs);
  if (!opening && !growing) for (const k of COMM) {
    if (!noteDemand(s, k, needSf[k], named[k], movers[k])) continue;
    const mark = (t: Tenant) => { if (useOf(t) === k) t.hdNote = +tenantHeads(t).toFixed(2); };
    for (const [, roll] of rollList) roll.t.forEach(mark);
    for (const h of Object.values(s.holdings)) (h.tenants ?? []).forEach(mark);
    for (const sk of e.seekers) if (sk.t) mark(sk.t);
  }
  // WHAT EACH INDUSTRY WANTS OF THE ISLAND'S FLOORS: its employment times
  // the island's share of it at the opening (economy.ts `sigma`), shared over
  // the floors its named firms sit on (its own floor when it has none), less
  // what the island's firms already employ. New firms form into that gap at
  // the pace demand becomes a search (FORM_M); a town holding more firms than
  // its industries support loses more at each lease's end (`ratio`, EXIT_BASE).
  const gap: Record<Comm, Float64Array> = { office: new Float64Array(N_IND), retail: new Float64Array(N_IND), industrial: new Float64Array(N_IND) };
  const want: Record<Comm, number> = { office: 0, retail: 0, industrial: 0 };
  const tgt = eco?.target;
  const fill: number[] = [];
  // THE TARGET IN THE STREET'S OWN MEASURE (2026-11-13). The books' island
  // share is every named firm's heads over its industry's (economy.ts
  // `sigma`); the street counts a shop at the heads its floor holds (`held`,
  // above). So the day the books opened, the shop industries' "island heads"
  // were a quarter more than the street counted its shops as having —
  // measured, town 103: the shops' heads need 2.15M ft at their industries'
  // feet a worker, they hold 1.71M, and the whole class is 1.89M — and that
  // quarter read as a gap new shops formed into from the third month: 36,
  // 64, 90 firms looking, vacancy 11% to 3%, the rent index up a quarter in
  // a year. The same quantity with two answers. What the island's floors
  // held of the target the first month it is read is the opening's own
  // condition (`islandHeld0`), and the gap is what opens after it.
  if (tgt && !e.islandHeld0) {
    e.islandHeld0 = Array.from(tgt, (v, i) => {
      let tot = 0;
      for (const k of COMM) tot += named[k][i];
      return v > 0 && tot > 0 ? +Math.min(1, tot / v).toFixed(4) : 1;
    });
  }
  if (tgt) for (let i = 0; i < N_IND; i++) {
    let tot = 0;
    for (const k of COMM) tot += named[k][i];
    const want0 = tgt[i] * (e.islandHeld0?.[i] ?? 1);
    fill.push(want0 > 0 ? tot / want0 : 1);
    for (const k of COMM) {
      const split = tot > 0 ? named[k][i] / tot : (floorOf(INDUSTRY_IDS[i]) === k ? 1 : 0);
      const t = want0 * split;
      want[k] += t;
      gap[k][i] = Math.max(0, t - named[k][i]);
    }
  }
  if (tgt) e.islandFill = fill;
  // The suites on the market now, for firms sized by what is on offer.
  const suites: Record<Comm, { avail: number; sc: number }[]> = { office: [], retail: [], industrial: [] };
  for (const [bbl, roll] of rollList) {
    const b = blds.get(bbl);
    if (!b) continue;
    for (const k of COMM) {
      if (!b.cap[k]) continue;
      const a = availOf(b, roll, k);
      if (a >= minSfOf(b, k)) suites[k].push({ avail: a, sc: b.sc[k] ?? 50 });
    }
  }
  for (const k of COMM) {
    const ref = openingRef?.[k];
    const sp = space[k]! as NonNullable<typeof space[Comm]> & { ratio?: number };
    let have = 0;
    for (let i = 0; i < N_IND; i++) have += named[k][i];
    sp.ratio = tgt && want[k] > 0 ? have / want[k] : 1;
    if (!scores[k].length) continue;
    // THE OPENING ONLY (growOpeningStreet): before the game the town is grown
    // to the size its opening space market says it is (an initial
    // condition) — the feet its firms
    // hold and are looking for, against the feet the opening's market says
    // are held. (It read the firms' headcount in reference feet, which is
    // what they NEED: a firm that formed wanting 40,000 ft and signed the
    // 25,000 ft suite there was counted at 40,000, and the street grown from
    // empty stopped filling at 87% of its offices and 59% of its sheds.)
    let fill = 0;
    if (opening && ref !== undefined) {
      const pCap = e.playerNow?.sf?.[k] ?? 0;
      const share = Math.min(1, (sp.cap + pCap) / Math.max(1, e.stock[k]));
      fill = Math.max(0, ref * share - sp.let - sp.seek) / FORM_M[k];
    }
    // SHEDS ARE A REGIONAL MARKET, AND ITS FIRMS CHOOSE WHERE TO BE
    // (2026-10-16). Most of the class's floor is off the map; its tenants are
    // the region's distributors. Each month some of them are on the move —
    // the share of the region's let floor whose leases end and who relocate
    // (SHED_MOVE of each year's expiries, on five-year leases), the sheds on
    // the map whose tenants leave or close, and the region's net new demand —
    // and each mover takes the empty floor it finds: the map's sheds get the
    // movers in proportion to their share of the region's empty floor. That
    // is a matching market, not a quota: the map fills when it has the space
    // and the region is tight, and empties when the region has better to offer.
    // (It replaced a fill toward the map's share of regional demand, itself
    // there because firms formed only from the town's own trades left new
    // sheds empty — 45% vacancy and rents tripling on four of eight runs.)
    // ...and the region's net new demand is the off-map firms' own: their
    // heads × their industries' feet a worker, month on month (market.ts
    // `offWant`, FORMULA_LEDGER #10).
    let shedMovers = 0;
    const offWant = e.offWant?.[k];
    if (!opening && k === "industrial" && offWant !== undefined) {
      const pCap = e.playerNow?.sf?.[k] ?? 0, pLet = e.playerNow?.occ?.[k] ?? 0;
      let letMap = 0;
      for (const [, roll] of rollList) for (const t of roll.t) if (useOf(t) === k) letMap += t.sf;
      const mapCap = sp.cap + pCap, occAll = e.occupied?.[k] ?? 0;
      const offCap = Math.max(0, (e.stock?.[k] ?? 0) - mapCap), offOcc = Math.max(0, occAll - letMap - pLet);
      const avMap = Math.max(0, mapCap - letMap - pLet), avOff = Math.max(0, offCap - offOcc);
      const growth = Math.max(0, offWant - (e.shedRefPrev ?? offWant));
      e.shedRefPrev = offWant;
      // The region's movers: its own relocating tenants and its net new demand.
      // The map's own closures are replaced by the town's trades (the gap,
      // below), not by the region a second time.
      const pool = offOcc * SHED_MOVE / 60 + growth;
      shedMovers = pool * avMap / Math.max(1, avMap + avOff) / lvlNow(s, k);
    }
    // NEW FIRMS REPLACE THE ONES THAT CLOSE — fewer of them while the trades
    // they would join are shrinking — AND CARRY HALF OF WHAT THE TRADES ADD
    // (incumbents' own hiring carries the other half). US establishment
    // births and deaths each run ~8-10% a year and track each other; about
    // half of net job creation is new firms (Census BDS; Haltiwanger, Jarmin
    // & Miranda 2013). Nothing here reads the old space-demand equation: the
    // town's firms grow as their trades and their own books let them.
    // ...AND START WHERE A START PAYS. Entry follows what a new firm in the
    // town's trades would clear here today — its trade's normal margin less
    // what today's rent takes of a head's sales (tenantBooks entrantMargin),
    // at the feet its heads need (no rent response of its own: the rent is
    // what the start weighs) — against the trade's normal
    // margin: half the starts where a start earns half the usual margin, none
    // where it would lose money, more where space is cheap against what is
    // sold (Hopenhayn 1992: entry until the expected value of a start covers
    // its cost). Without an entry decision, closures driven out by rent were
    // replaced one for one at the same rent, and shop rents tripled in real
    // terms over twenty-five years at 3-7% vacancy (measured).
    // (Every class, sheds included, 2026-11-11: a town's own distributors and
    // makers start where a start pays, as its offices and shops do. And no
    // ceiling on it — where space is cheap against what is sold, more start.)
    let entry = 1;
    {
      let mg = 0, mg0 = 0;
      for (const [sec, w] of Object.entries(secW[k] ?? {})) {
        mg += w! * entrantMargin(e, sec as Tenant["sector"], k, 1);
        mg0 += w! * FIRM_PROFILE[sec as Tenant["sector"]].margin;
      }
      if (mg0 > 0) entry = Math.max(0, mg / mg0);
    }
    // the gap in heads, at each industry's feet a worker
    let gapSf = 0;
    for (let i = 0; i < N_IND; i++) gapSf += gap[k][i] * sfHead(i, k);
    // SHEDS FORM FROM THE TOWN'S OWN TRADES TOO (2026-11-11): the gap in
    // heads its industries want on shed floor, as for every other class, plus
    // the region's movers. Sheds formed from the region alone, so a town whose
    // region was empty never housed its own growth: industrial employment up
    // 14-23% over fifty years while its shed firms fell by a third and shed
    // vacancy reached 18-29% (Frontier towns, 2026-11-11).
    // NEW FIRMS REPLACE THE ONES THAT CLOSE, AS THEY CLOSE (2026-11-13). In the
    // game a firm formed only into the gap between what the town's industries
    // want of the island and what its firms hold — a gap that is nothing until
    // a firm has closed, and then takes FORM_M to become a firm looking and
    // SEARCH_M more to become a lease. So every closure left its floor empty
    // for fifteen months (offices), and with a tenth of the tenants closing or
    // leaving a year the street rested about a tenth emptier than it opened:
    // measured, seed 22, twenty months, the town's jobs flat — offices 4.4% to
    // 11.5% empty, sheds 7.8% to 13.2%, the firms formed a month a tenth of
    // the feet lost. Firms are born at about the rate they die, year in and
    // year out (Census Business Dynamics Statistics: establishment births
    // 9.8% and deaths 8.9% of establishments a year, 2010-19) [S]: the year's
    // closures (a twelve-month running mean of the feet lost, `exitAvg`) form
    // again where a start pays (`entry`), and the gap term does what is left —
    // the town growing into, or out of, what its firms hold.
    // ...A MEAN OF THE YEAR, NOT OF ONE MONTH (2026-11-30). The mean opened
    // on the game's first month alone (`ex = lost`), and a month's count
    // entered it at 1/12 every month after: so the first month's closures
    // weighed twelve times any other's, and were formed again about twelve
    // times over. One firm is lumpy: measured, seed 12007, one 39k ft office
    // firm left town at its lease end in month 1 (46k ft of need, against
    // 0-5k a month after and ~2k a month in the opening's twelve years); the
    // mean opened at 49k and took two years to decay, new office firms formed
    // into 0.23M ft of seekers on flat office jobs, office vacancy went 8.9%
    // to 0.4% in a year and its effective rent +36%. The mean now runs
    // through the opening's history too (the twelve years `growOpeningStreet`
    // ticks), so the game opens on the town's own trailing year of closures
    // and every month counts once. [D: the running mean's own weights.]
    const ex = (e.exitAvg ??= {});
    ex[k] = ex[k] === undefined ? lost[k] : ex[k]! + (lost[k] - ex[k]!) / 12;
    let form = (k === "industrial" && !opening ? shedMovers : 0)
      // (before the books' first target is read — the game's first two
      // months — the closures are still replaced)
      + (tgt ? (gapSf / FORM_M[k] + (ex[k] ?? 0)) * entry + fill : fill + (opening ? 0 : (ex[k] ?? 0) * entry));
    if (!(form > 0)) continue;
    // A shed firm moving onto the map from the region is one of the region's
    // shed firms: its industry is drawn by the heads each industry has on a
    // shed floor (economy.ts `floorHeads`), not by the nation's mix of the
    // trade — a region with two hundred textile workers does not send a
    // 400-head textile mill.
    let pickW = gap[k];
    if (k === "industrial" && !opening && eco?.floorHeads?.length === N_IND) {
      pickW = new Float64Array(N_IND);
      for (let i = 0; i < N_IND; i++) if (floorOf(INDUSTRY_IDS[i]) === k) pickW[i] = eco.floorHeads[i];
    }
    // New firms, sized off the city's distribution of requirements, shopping
    // for space across the quality the town has.
    const capAll = scores[k].reduce((a, x) => a + x.cap, 0);
    for (let guard = 0; guard < 60 && form > 0; guard++) {
      let u = rng(s, "leasing") * capAll, q = 50;
      for (const x of scores[k]) { u -= x.cap; if (u <= 0) { q = x.sc; break; } }
      q = Math.max(1, Math.min(100, q + rrange(s, -6, 6, "leasing")));
      const spw = rentSpw(s, k);
      let want = Math.round(drawTenantSf(s, k, 40_000, 120_000, sizeScale(q)) * lvlNow(s, k) * spw);
      // Half the new firms are sized by the space on offer: a start-up takes
      // the small suite that is there, not the one it might have drawn up.
      if (suites[k].length && rng(s, "leasing") < 0.5) {
        const pickS = suites[k][Math.floor(rng(s, "leasing") * suites[k].length)];
        want = Math.min(want, pickS.avail);
        q = Math.max(1, Math.min(100, pickS.sc + rrange(s, -4, 4, "leasing")));
      }
      if (!(want > 0)) break;
      // A firm the size of the gap's remainder forms only in proportion.
      if (want > form && rng(s, "leasing") > form / want) break;
      const { sector, ind } = formFor(s, k, pickW);
      const credit: Credit = creditOfSize(k, want);
      const t: Tenant = {
        name: pickName(s, sector), use: k, sector, credit, quality: Math.round(q), sf: want, rentPsf: 0,
        net: false, startM: m, endM: m, staff: 1, staffSign: 1, hcRef: want / (lvlNow(s, k) * spw), ...(spw !== 1 ? { spw } : {}),
        ...(ind !== undefined ? { ind } : {}),
      } as Tenant;
      ensureFirm(s, t);
      e.seekers.push({ fid: t.fid!, use: k, want, since: m, why: "new", t });
      sp.seek += want;
      form -= want / (lvlNow(s, k) * spw);
    }
  }

  // ---- 3. the search: every looking firm takes its broker's shortlist and signs where it is best off
  const pool = [...e.seekers];
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rng(s, "leasing") * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  const signed = new Set<number>();
  // A FIRM WHOSE BEST OPTION IS ONE OF THE PLAYER'S BUILDINGS TOURS IT: it
  // goes to the player's desk (leasing.ts reads e.playerTours this month) and
  // is in talks there for three months (`tourM`). Otherwise the player's
  // space is off its list for the street's contest — the player is not a
  // street landlord bidding in it.
  e.playerTours = (e.playerTours ?? []).filter((x) => x.m >= m - 1);
  const toPlayer = (sk: Seeker, opts: Option[]): Option[] => {
    if (opts[0]?.player) {
      // ...carrying why it chose it: the option it ranked first and its
      // runner-up, so the letter opens at the street's bargain between them
      // (leasing.ts). It threw them away, and the letter re-shopped the street
      // with a fresh taste for the suite — one average draw against the
      // street's best of SHORTLIST, so the firm forgot why it came and five
      // letters in twelve opened at 0.45-0.53 of the post (seed 12007).
      // ...AND ITS RUNNER-UP IS ANOTHER LANDLORD'S (2026-12-08). The runner-up
      // is the firm's outside option, read as that landlord going to its own
      // reservation to win it (tenantMarket.ts firmWalkAway). A second
      // building of the player's is no such option: the player does not bid
      // against itself. Measured (tools/ask-response.mjs, seeds 0-1, a
      // portfolio emptied and posted 25-50% under market): 26-54% of tours
      // named another of the player's buildings as the runner-up, and an
      // office firm's most came out under a half-price post (0.93x it).
      const o = opts[0], a = opts.slice(1).find((x) => !x.player);
      e.playerTours!.push({
        fid: sk.fid, bbl: o.bbl, use: sk.use, want: o.take, m,
        opt: { joint: o.joint, post: o.post, res: o.res, ...(o.u !== undefined ? { u: o.u } : {}),
          ...(o.parts ? { why: { mkt: o.mkt, ff: o.ff, worth: o.worth, move: o.move, ...o.parts } } : {}) },
        ...(a ? { alt: { joint: a.joint, post: a.post, res: a.res, bbl: a.bbl } } : {}),
      });
      sk.tourM = m;
      return [];
    }
    return opts.filter((o) => !o.player);
  };
  // proposals the street's landlords turned away this month, by class (the brokers' "multiple offers" count)
  const turnedAway: Record<string, number> = {};
  const landed = (sk: Seeker, firm: Tenant) => {
    // ...and the space it leaves behind.
    if (sk.from) {
      const old = R[sk.from];
      if (old) {
        old.t = old.t.filter((t) => t.fid !== sk.fid);
        vacate(old, firm);
        noteRoll(old);
      }
    }
    signed.add(sk.fid);
  };
  if (opening) {
    // The opening's years grow the town on its opening economy held still: firms sign one by one, as found.
    for (const sk of pool) {
      if (sk.tourM !== undefined && m - sk.tourM < 3) continue;          // in talks at one of the player's buildings
      if (m - sk.since + 1 < SEARCH_M[sk.use]) continue;                 // still touring: a search takes its months (SEARCH_M), not a die
      const k = sk.use;
      const firm = sk.from ? R[sk.from]?.t.find((t) => t.fid === sk.fid) : sk.t;
      if (!firm) continue;
      const opts = toPlayer(sk, shop(firm, k, sk.want, sk.from, null, !!(sk.from || sk.fromPlayer)));
      if (!opts.length) continue;
      if (signAt(firm, k, opts[0], opts[1], sk.want, sk.from, sk.fromPlayer, sk.was, sk.whyId)) landed(sk, firm);
    }
  } else {
    // THE TOURS, THEN THE PROPOSALS (2026-11-03). Every firm that looks this
    // month takes its broker's tour book on the market as it stands — so in a
    // tight market several firms tour the same suite — and puts a proposal to
    // the landlord of the one it likes best. A landlord with more proposals
    // than room takes the best (`bidCeiling`: the most each would pay before
    // its next-best option wins), and the firm it signs pays enough to beat
    // the best it turned away (`contestPrice`); the landlord learns its space
    // fetches that (`noteContest`). A firm turned away goes to the next suite
    // on its list that still has room, the same month, as tenants who lose a
    // space do. It used to be first come, first served: the first firm to
    // reach a suite paid the post, and a queue of firms a suite could not hold
    // showed the landlord nothing (shock tests, retail -20%: 500k sf of firms
    // after 50k sf of space, rent +0.6% in a year).
    type Bidder = { sk: Seeker; firm: Tenant; k: Comm; opts: Option[]; at: number };
    for (const k of COMM) turnedAway[k] = 0;
    let live: Bidder[] = [];
    for (const sk of pool) {
      if (sk.tourM !== undefined && m - sk.tourM < 3) continue;          // in talks at one of the player's buildings
      if (m - sk.since + 1 < SEARCH_M[sk.use]) continue;                 // still touring: a search takes its months (SEARCH_M), not a die
      const k = sk.use;
      const firm = sk.from ? R[sk.from]?.t.find((t) => t.fid === sk.fid) : sk.t;
      if (!firm) continue;
      const opts = toPlayer(sk, shop(firm, k, sk.want, sk.from, null, !!(sk.from || sk.fromPlayer)));
      if (opts.length) live.push({ sk, firm, k, opts, at: 0 });
    }
    const roomFor = (o: Option, k: Comm) => {
      const b = blds.get(o.bbl), roll = R[o.bbl];
      return b && roll ? availOf(b, roll, k) : 0;
    };
    while (live.length) {
      type Bid = { bd: Bidder; o: Option; alt?: Option; offer: number; ceil: number };
      const at = new Map<string, Bid[]>();
      for (const bd of live) {
        // its best option that still has room for what it would take there
        while (bd.at < bd.opts.length && roomFor(bd.opts[bd.at], bd.k) < bd.opts[bd.at].take) bd.at++;
        if (bd.at >= bd.opts.length) continue;                              // nothing left on its list: it keeps looking
        const o = bd.opts[bd.at];
        let alt: Option | undefined;
        for (let j = bd.at + 1; j < bd.opts.length; j++) if (roomFor(bd.opts[j], bd.k) >= bd.opts[j].take) { alt = bd.opts[j]; break; }
        const offer = bargain(o, alt);
        const key = `${o.bbl}|${bd.k}`;
        let g = at.get(key);
        if (!g) { g = []; at.set(key, g); }
        g.push({ bd, o, alt, offer, ceil: bidCeiling(o, alt, offer) });
      }
      const next: Bidder[] = [];
      for (const g of at.values()) {
        // the landlord takes the best proposals its room holds; the rest it turns away
        g.sort((a, b) => b.ceil - a.ceil);
        let room = roomFor(g[0].o, g[0].bd.k);
        const win: Bid[] = [], lose: Bid[] = [];
        for (const p of g) { if (p.o.take <= room) { win.push(p); room -= p.o.take; } else lose.push(p); }
        const turned = lose.length ? Math.max(...lose.map((p) => p.ceil)) : 0;
        turnedAway[g[0].bd.k] += lose.length;
        for (const p of win) {
          const contest = lose.length ? { eff: contestPrice(p.offer, p.ceil, turned), turned: lose.length } : undefined;
          if (signAt(p.bd.firm, p.bd.k, p.o, p.alt, p.bd.sk.want, p.bd.sk.from, p.bd.sk.fromPlayer, p.bd.sk.was, p.bd.sk.whyId, contest)) landed(p.bd.sk, p.bd.firm);
        }
        for (const p of lose) { p.bd.at++; next.push(p.bd); }
      }
      live = next;
    }
  }
  if (signed.size) e.seekers = e.seekers.filter((k) => !signed.has(k.fid));
  // Where the street's empty space began, for the markdown it signs at.
  for (const [bbl, roll] of rollList) {
    const b = blds.get(bbl);
    if (!b) continue;
    for (const k of COMM) {
      if (!b.cap[k]) continue;
      const a = availOf(b, roll, k);
      const vacNow = a >= minSfOf(b, k);
      roll.vac ??= {};
      roll.vsf ??= {};
      if (vacNow && roll.vac[k] === undefined) { roll.vac[k] = m; roll.vsf[k] = Math.round(a); }
      else if (!vacNow) { delete roll.vac[k]; delete roll.vsf[k]; }
      else {
        // HOW LONG ITS SPACE HAS BEEN ON THE MARKET is the age of the space,
        // not of the building's last full month. Space that comes on (a
        // tenant gone, a suite made ready) is new to the market and brings
        // the average age down by its share; a letting takes space of the
        // average age and leaves it. A clock that started when the building
        // was last full counted a tower letting a suite a month off a floor
        // that never quite emptied as dark for years: its landlord cut, and
        // its lettings were never "fast".
        const prev = roll.vsf[k] ?? Math.round(a);
        if (a > prev) roll.vac[k] = +(roll.vac[k]! + (m - roll.vac[k]!) * (a - prev) / a).toFixed(2);
        roll.vsf[k] = Math.round(a);
      }
    }
    if (roll.vac && !Object.keys(roll.vac).length) delete roll.vac;
    if (roll.vsf && !Object.keys(roll.vsf).length) delete roll.vsf;
  }
  // THE LANDLORDS PRICE (tenantMarket.ts reviewAsk): each street owner reviews
  // its ask on each kind of space it has, from its own empty floors, how long
  // they have sat against how long it expected, its mortgage, and the comps.
  // In the opening's years the town is grown on its opening economy held
  // still, demand and all: the landlords sweeten their packages for space
  // that sits, but do not cut faces against a demand that cannot answer —
  // that would only ever cut.
  {
    const h12 = e.history?.length >= 12 ? e.history[e.history.length - 12] : undefined;
    const infl12 = h12?.cpiXS ? (e.cpiXS ?? 1) / h12.cpiXS - 1 : h12?.cpi ? (e.cpi ?? 1) / h12.cpi - 1 : (e.inflExp ?? 0.02);
    // THE PACKAGES ON OFFER, over every landlord with space to let, by its
    // available feet (market.ts reads the effective rent through it).
    const pkgW: Record<Comm, number> = { office: 0, retail: 0, industrial: 0 }, pkgX: Record<Comm, number> = { office: 0, retail: 0, industrial: 0 };
    for (const [bbl, roll] of rollList) {
      const b = blds.get(bbl);
      if (!b) continue;
      for (const k of COMM) {
        if (!b.cap[k] || !(b.mkt[k]! > 0)) continue;
        const since = roll.vac?.[k];
        const L = bookOf(b, roll, k);
        reviewAsk(L, e, k, b.mkt[k]!, { m, monthsToLet: V.monthsToLet(k), darkM: since === undefined ? undefined : m - since, stressed: b.stressed, infl12, holdFace: opening, going: V.going(k) });
        const av = availOf(b, roll, k);
        if (av > 0 && Number.isFinite(L.c)) { pkgW[k] += av; pkgX[k] += av * L.c; }
      }
    }
    // THE PLAYER IS A LANDLORD ON THE SAME BOOK (PARITY_PLAN.md). Its asking
    // rent answered its own empty floors only through a stale-space markdown
    // (absorption.ts staleDiscount: a year's wait, then at most a quarter off,
    // unsourced) — measured in a glut of its own making, 85-100% vacant, its
    // post held at 0.92-1.0x the market while street books cut 17% in two
    // years and 45% in eight. Now each kind of space keeps the street's
    // LandlordAsk, aged the street's way, priced by the same trade.
    for (const h of Object.values(s.holdings ?? {})) {
      const rec = resolveRec(parcels, s, h.bbl);
      if (!rec) continue;
      for (const k of COMM) {
        if (!(useRentableSf(rec, k) > 0)) { if (h.ask?.[k]) delete h.ask[k]; continue; }
        const mkt = useRentPsfYr(rec, e, h.condition, k, h.condIdx);
        if (!(mkt > 0)) continue;
        const L = askOf((h.ask ??= {}), k, e, mkt, 0, m);
        const a = Math.max(0, Math.round(useVacantSf(rec, h, k, m)));
        const vacNow = a >= minLettableSf(rec, k);
        h.askVac ??= {}; h.askVsf ??= {};
        if (vacNow && h.askVac[k] === undefined) {
          h.askVac[k] = m; h.askVsf[k] = a;
          // SPACE BACK ON THE MARKET IS LISTED AT WHAT THE STREET IS ASKING
          // (2026-12-08). A full building's book learns nothing from the
          // market (no vacancy to review, `reviewAskByPatience`), so the
          // player's book sat where its last letting left it and went back to
          // market years stale. Measured (3 cities, five years, a player
          // signing every letter): its shops' posted effective rent went
          // 1.07x the address's market in year 1 to 0.70x in year 4 — one
          // book moved $22.09 to $23.84 in four years while its market rose
          // a quarter — and the letters, which open near the post, came in at
          // a median -33% against the market the letter card shows. The
          // street's own books posted 1.15-1.26x through the same years.
          // The listing opens at the street's asking (`asking`: what its
          // landlords post for space to let, over their market), the package
          // the street's going one; the player's ask sits on it (askPremium)
          // and the book's own evidence moves it from there. Not the comps:
          // a deal signs at or under its post, so a listing at the comps
          // would ratchet every relisting down.
          const ratio = s.month > 0 && !opening ? V.asking(k) : undefined;
          if (ratio !== undefined && Number.isFinite(ratio)) {
            const c = compsPackage(e, k);
            L.c = c;
            L.a = +Math.max(0.01, ratio * mkt / Math.max(0.05, 1 - c)).toFixed(2);
          }
        }
        else if (!vacNow) { delete h.askVac[k]; delete h.askVsf[k]; }
        else {
          const prev = h.askVsf[k] ?? a;
          if (a > prev) h.askVac[k] = +(h.askVac[k]! + (m - h.askVac[k]!) * (a - prev) / a).toFixed(2);
          h.askVsf[k] = a;
        }
        const since = h.askVac[k];
        // under pressure: the firm is out of cash, or this building's loan is behind
        const stressed = s.cash < 0 || (h.loan?.arrearsMs ?? 0) > 0;
        reviewAsk(L, e, k, mkt, { m, monthsToLet: V.monthsToLet(k), darkM: since === undefined ? undefined : m - since, stressed, infl12, holdFace: opening, going: V.going(k) });
        // THE PLAYER'S BOOK STAYS AT THE MARKET'S ASKING (owner, 2026-12-12: "it
        // should always try to stay at the market rate"). On the street's month-dark
        // trade alone the player's book walked down with its own empty floors, and the
        // ask lever priced off the walked-down book, so "+0%" meant whatever the book
        // had drifted to. Measured (tools/appraisal-ask-probe.mjs, 3 seeds x 20 years):
        // 22 and 28 building-months 40%+ under market on two seeds; playtest 3 saw a
        // dark building's book at 14% of market and letters at -86%. Now the book is
        // re-marked each month to what the street's landlords post (`asking`, posted
        // effective over market, ~1.15-1.26x, the going package of concessions on top;
        // the 2026-12-08 relisting rule above, every month instead of once), and any
        // move off it is the player's own, by the ask lever (askPremium). Holding an
        // ask at market while space sits dark is a landlord's choice the street also
        // has; its cost is the vacancy. Street landlords keep the trade.
        if (!opening && s.month > 0) {
          const ratio = V.asking(k) ?? V.going(k);
          if (ratio !== undefined && Number.isFinite(ratio) && ratio > 0) {
            const c = compsPackage(e, k);
            L.c = c;
            L.a = +Math.max(0.01, ratio * mkt / Math.max(0.05, 1 - c)).toFixed(2);
          }
        }
        if (vacNow && Number.isFinite(L.c)) { pkgW[k] += a; pkgX[k] += a * L.c; }
      }
    }
    const posted: Partial<Record<Comm, number>> = {};
    for (const k of COMM) if (pkgW[k] > 0) posted[k] = +(pkgX[k] / pkgW[k]).toFixed(4);
    e.postedPkg = posted;
  }
  // The month's totals, after the signings.
  for (const k of COMM) {
    const sp = space[k]!;
    sp.let = 0; sp.seek = 0;
    sp.byBand!.occ.fill(0);
  }
  for (const [bbl, roll] of rollList) {
    const b = blds.get(bbl);
    if (!b) continue;
    for (const k of COMM) {
      const c = b.cap[k];
      if (!c) continue;
      const l = Math.min(c, letOf(roll, k));
      space[k]!.let += l;
      space[k]!.byBand!.occ[Math.max(0, Math.min(N_BANDS - 1, Math.floor((b.sc[k] ?? 50) / 10)))] += l;
    }
  }
  for (const sk of e.seekers) if (sk.t) space[sk.use]!.seek += sk.want;
  // What the street's tenants handed back this month, against what is let, a
  // year's rate over a two-year memory (market.ts turnoverYr).
  if (!opening) for (const k of COMM) {
    const l = space[k]!.let;
    if (l > 0) { const tm = (e.turnMeas ??= {}); const was = tm[k] ?? turnoverYr(e, k); tm[k] = was + (12 * handed[k] / l - was) / 24; }
  }
  for (const k of COMM) if (turnedAway[k] !== undefined) space[k]!.turned = turnedAway[k];
  e.streetSpace = space;
  if (e.streetFailed && e.streetFailed.length > 600) e.streetFailed = e.streetFailed.slice(-600);
}

/**
 * THE PREMISES A FIRM RENEWS FOR, OR GROWS INTO, in its own building: what it
 * needs, if the building has the room — and never leaving beside it a piece of
 * the leg too small to let on its own (under `minSfOf`). A landlord demises its
 * floor into suites a tenant can take; a firm giving back space gives back a
 * suite or keeps the piece it cannot, and a firm growing takes the sliver left
 * beside it with it (the player's renewals already take the dead remnant —
 * leasing.ts `unlettableRemainderSf`). Without this the street's shops shrank
 * and grew a few hundred feet at a time and left the pieces dark for good:
 * measured, 6-8% of the street's shop space, a remnant under the suite floor
 * that no firm could sign for in any year.
 */
function premises(b: Bld, roll: StreetRoll, t: Tenant, need: number): number {
  const k = useOf(t) as Comm;
  const cap = b.cap[k] ?? 0;
  const others = roll.t.reduce((a, x) => a + (x !== t && useOf(x) === k ? x.sf : 0), 0);
  const free = Math.max(0, cap - others - t.sf);
  let take = need < t.sf ? Math.max(Math.min(t.sf, minSfOf(b, k)), need) : t.sf + Math.min(need - t.sf, free);
  const rest = cap - others - take;
  if (rest > 0 && rest < minSfOf(b, k) - 0.5) take += rest;
  return Math.max(1, Math.round(take));
}

/**
 * A firm stays: a fresh lease sized to what it needs if the building has the
 * room, at what it bargained against its runner-up (`eff`, $/sf/yr effective;
 * the landlord's ask on the face and the difference as free months). With no
 * bargain to hand — the opening's years, an old save — it pays the ask.
 */
function renewInPlace(s: GameState, b: Bld, roll: StreetRoll, t: Tenant, need: number, deal?: { face: number; eff: number; ff?: number }, L?: LandlordAsk): number {
  const k = useOf(t) as Comm;
  const m = s.month;
  const mkt = b.mkt[k] ?? useRentPsfYr(b.rec, s.econ, b.cond, k, b.condIdx);
  // with no bargain to hand, the landlord's renewal offer: its ask, its package off it
  const face0 = deal?.face ?? (L ? L.a : mkt);
  const eff = deal?.eff ?? face0 * (1 - (L?.c ?? 0));
  // The renewal term is chosen as a new lease's is: within the covenant's
  // band, shorter for a firm whose trade is growing fast (see THE TERM IS
  // CHOSEN TOO).
  // ...AND THE GRADE IS READ AGAIN AT THE RENEWAL, as the player's tenants'
  // is on its anniversary (leasing.ts): the lower of the street's covenant rule
  // on the feet it needs and what its own interest cover and cash earn
  // (tenantBooks.ts finGrade). A street firm kept the grade it was born with.
  {
    const sized = creditOfSize(k as Comm, need);
    t.credit = Math.min(sized, finGrade(tenantFin(s.econ, t))) as Credit;
  }
  const termM = Math.round(chosenTermM(s.econ, t.credit, t.sector));
  // a renewal's free rent: the share of a fit-out it refreshes (tenantMarket.ts leaseShape)
  const { face, freeM } = leaseShape(face0, eff, 0, termM, k, renewalRefreshShare((m - (t.fitM ?? t.startM)) / 12));
  t.rentPsf = +face.toFixed(2);
  t.endM = m + termM + Math.max(0, freeM);   // the free months on top of the term
  t.freeUntilM = freeM > 0 ? m + freeM : undefined;
  const was = t.sf;
  t.sf = premises(b, roll, t, need);
  // WHY: a firm of size that renewed for much less space says so, with the books that shrank it.
  if (was >= 5000 && t.sf < was * 0.85 && t.fin && !growing) {
    why(s, {
      k: "tenant.downsized", a: "tenant", aid: t.fid !== undefined ? String(t.fid) : undefined, name: t.name, bbl: b.bbl,
      n: { sfWas: was, sf: t.sf, staffCh: +((t.staff ?? 1) / Math.max(0.05, t.staffSign ?? 1) - 1).toFixed(3) },
      t: `${t.name} renewed smaller · ${(was / 1000).toFixed(1)}k → ${(t.sf / 1000).toFixed(1)}k sf · staff ${fmtPct((t.staff ?? 1) / Math.max(0.05, t.staffSign ?? 1) - 1)} since it signed`,
    }, [whyTenantBooks(s, t, tenantFin(s.econ, t))]);
  }
  t.staffSign = t.staff ?? 1;
  const spw = rentSpw(s, k);
  t.hcRef = need / (lvlNow(s, k) * spw);
  if (spw !== 1) t.spw = spw; else delete t.spw;
  // A fresh lease takes a fresh deposit, sized to the rent and floor it is
  // for: it kept the old one, so a renewal at less rent or on less floor left
  // a deposit of four months' rent with the firm (invariants, seed 4000).
  t.deposit = depositFor(s, t.rentPsf, t.sf, t.credit);
  const sc = b.sc[k] ?? 50;
  recordLease(s.econ, k, m, face, face * paidShare(termM, freeM), mkt * (deal?.ff ?? 1), t.sf,
    Math.max(0, Math.min(N_BANDS - 1, Math.floor(sc / 10))), swingOf(s.econ, b.rec, k, sc), true, locBandOf(b.rec, k));
  return Math.max(0, was - t.sf);
}

// ------------------------------------------------------- the player's buildings
//
// ONE POOL OF FIRMS. The player's leasing desk (leasing.ts tickLeasing) shows
// its floors to the same firms the street does: a prospect at the player's door
// is a firm from this pool, and if the player does not sign it, it may sign
// down the street. A tenant who leaves a player's building goes looking.

/** The firms in town looking for space of this use right now, and the feet they need between them. */
export function lookingFor(s: GameState, use: BuiltClass): { firms: number; sf: number } {
  let firms = 0, sf = 0;
  for (const k of s.econ.seekers ?? []) if (k.use === use) { firms++; sf += k.want; }
  return { firms, sf };
}

/** Who of the firms looking could take one of the player's empty legs, and why the rest do not (`leaseOutlook`). */
export interface LeaseOutlook {
  /** every firm in town looking for this kind of space (`lookingFor`) */
  looking: number;
  /** of them, the ones whose need this space can hold: what the broker shows them (`shop`, REQ_FIT) */
  fit: number;
  /** of those, how many would sign here rather than nothing at the least this landlord takes: the sum of each firm's chance over its taste */
  would: number;
  /** medians over the firms that fit, $/sf/yr: what the space is worth to them, the least you take, their move, the bills over the town's typical */
  worth: number; res: number; move: number; bills: number;
  /** median of what the firm's trade can pay against the market rent (tenantBooks.ts rentCapacity), and the market rent here */
  capacity: number; mkt: number;
}

/**
 * WHY NOBODY TOURS (playtest 2026-12-07). The lever read "134 firms looking
 * for retail" over a new shop that drew no tour in 26 months: the count was
 * every firm in town looking, whatever its size and whatever the space was
 * worth to it. A firm tours the player's space only when its broker shows it
 * (its need fits: `shop`'s REQ_FIT) and it would rather sign there, at the
 * least this landlord's book takes (its reservation), than sign nothing — the
 * participation test `shop` applies to the player's space and the street's
 * alike. This reads that test for every firm looking, with the same numbers
 * `shop` uses (worthOf, the move, the bills against the town's, the book's
 * reservation), so the screen says how many could take the space and what
 * stands between them and it. The firm's own taste is not known until it
 * tours, so each firm counts its chance over the logit taste `shop` draws
 * (standard Gumbel, TASTE): P(u >= -surplus / (TASTE * rent)) = 1 - exp(-exp(surplus / (TASTE * rent))) [D: the
 * Gumbel tail, no new number]. Reads only; draws nothing.
 */
export function leaseOutlook(s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass): LeaseOutlook | null {
  if (!COMM.includes(use as Comm)) return null;
  const k = use as Comm;
  const h = s.holdings[bbl], rec = resolveRec(parcels, s, bbl);
  if (!h || !rec) return null;
  const e = s.econ, m = s.month;
  const avail = Math.max(0, Math.round(useVacantSf(rec, h, k, m)));
  const condIdx = h.condIdx ?? initialCondIdx(rec, m);
  const mkt = useRentPsfYr(rec, e, h.condition, k, condIdx);
  const post = currentAskPsfYr(rec, e, h, k) * (1 - currentPackage(e, h, k));
  if (!(avail > 0) || !(mkt > 0) || !(post > 0)) return null;
  const V = deskView(s, parcels);
  const sc = overallScore(rec, e, k, condIdx), load = expenseLoadPsf(rec, e, h.condition, k, h.assessed), pos = posOf(rec), book = h.ask?.[k];
  const ff = k === "retail" ? V.footRel(bbl) : undefined;
  const scale = TASTE[k] * goingRent(k, mkt, V.going(k));
  let looking = 0, fit = 0, would = 0;
  const W: number[] = [], Rs: number[] = [], Mv: number[] = [], B: number[] = [], C: number[] = [];
  for (const sk of e.seekers ?? []) {
    if (sk.use !== k) continue;
    looking++;
    if (sk.from === bbl || avail < sk.want * REQ_FIT[k]) continue;
    const firm = firmOf(s, sk);
    if (!firm) continue;
    fit++;
    const termM = V.termOf(firm);
    const take = Math.min(sk.want, avail);
    const cap = rentCapacity(e, firm, k);
    const pc = placeCost(firm.fid !== undefined ? V.ctx.pts.get(firm.fid) : undefined, pos, hourCost(firm));
    const worth = worthOf(firm, k, mkt, sc, take, pc.cost, ff, cap);
    const move = sk.from || sk.fromPlayer ? moveCostPsfYr(e, k, termM, firm) : 0;
    const res = book && book.a > 0 ? reservation(book, k, post, termM, false, false, V.monthsToLet(k), s.econ) : post;
    const bills = V.expOf(k, load, termM) - V.expOf(k, V.typLoad(k), termM);
    const surplus = worth - bills - move - res;
    would += scale > 0 ? 1 - Math.exp(-Math.exp(surplus / scale)) : surplus >= 0 ? 1 : 0;
    W.push(worth); Rs.push(res); Mv.push(move); B.push(bills); C.push(cap);
  }
  const med = (a: number[]) => {
    if (!a.length) return 0;
    const b = [...a].sort((x, y) => x - y), i = b.length >> 1;
    return b.length % 2 ? b[i] : (b[i - 1] + b[i]) / 2;
  };
  return { looking, fit, would, worth: med(W), res: med(Rs), move: med(Mv), bills: med(B), capacity: med(C), mkt };
}

/** The firm a player's-desk tour is for (it chose the building: shop → e.playerTours): in talks there from now. */
export function seekerFirm(s: GameState, fid: number, want: number): { firm: Tenant; want: number } | null {
  const k = s.econ.seekers?.find((x) => x.fid === fid);
  if (!k) return null;
  const firm = firmOf(s, k);
  if (!firm) return null;
  k.tourM = s.month;
  return { firm, want };
}

/** A firm pulled for a tour that never happened (the suite would not demise for it) is free to look again. */
export function releaseSeeker(s: GameState, fid: number | undefined) {
  const k = fid === undefined ? undefined : s.econ.seekers?.find((x) => x.fid === fid);
  if (k) k.tourM = undefined;
}

function firmOf(s: GameState, k: Seeker): Tenant | null {
  if (k.t) return k.t;
  if (!k.from) return null;
  return s.econ.streetRolls?.[k.from]?.t.find((t) => t.fid === k.fid) ?? null;
}

/**
 * A firm from the pool has signed at one of the player's buildings: it leaves
 * the pool, and the street suite it held over in. Returns what it carries —
 * its books and its people.
 */
export function seekerSigned(s: GameState, fid: number): Partial<Tenant> | null {
  const e = s.econ;
  const at = e.seekers?.findIndex((k) => k.fid === fid) ?? -1;
  if (at < 0) return null;
  const k = e.seekers![at];
  const firm = firmOf(s, k);
  e.seekers!.splice(at, 1);
  if (k.from && e.streetRolls?.[k.from] && firm) {
    const roll = e.streetRolls[k.from];
    roll.t = roll.t.filter((t) => t.fid !== fid);
    (roll.ready ??= []).push({ use: k.use, sf: firm.sf, readyM: s.month + makeReadyMonths(k.use) });
    (e.streetFailed ??= []).push({ m: s.month, bbl: k.from, name: firm.name, fid: firm.fid, sf: firm.sf, use: k.use, why: "left" });
  }
  if (!firm) return null;
  return { fid, quality: firm.quality, staff: firm.staff, empRef: firm.empRef, fin: firm.fin };
}

/** A tenant leaving one of the player's buildings, on its own feet, goes looking. */
export function playerTenantLeft(s: GameState, t: Tenant, bbl: string, whyId?: number) {
  if (t.defaulted) return;
  toSeekers(s, t, "move", bbl);
  const sk = s.econ.seekers?.[s.econ.seekers.length - 1];
  if (whyId && sk && sk.fid === t.fid) sk.whyId = whyId;
}

// ---------------------------------------------------------------- the flats
//
// EVERY BLOCK OF FLATS HAS ITS OWN HOUSEHOLDS (2026-10-16). A street building's
// occupancy was the market's plus a fixed hash for its character. Now each
// keeps the flats actually let: about 45% of renters move in a year (NMHC,
// Census AHS); movers and new households pick a building by how good it is,
// how keen its rent is (space that has sat is marked down, as the commercial
// floors are) and how hard its owner lets; a new block leases up at most ~8%
// of its units a month. How many households the town houses is the city's
// household and tenure arithmetic (market.ts) — households are people, not
// firms with books — and where they live is these flows.

/**
 * A block of flats' roll: what is let, and the leases that let it — cohorts of
 * flats signed the same month at the same rent ($/sf/yr), each on a one-year
 * lease. `occ` is always the sum of the leases.
 */
/** A block's let flats: their feet, the month it fell vacant, its leases, and its asking rent this month ($/sf a year, for the households choosing where to live). */
export interface FlatRoll { occ: number; vac?: number; l?: { sf: number; rent: number; endM: number }[]; mkt?: number;
  /** the weeks of free rent it posts on a new lease (`freeWeeksFor`; a player's block: the owner's choice), and the rent its households were let off this month, $ (`frM`: that month) */
  fw?: number; fr?: number; frM?: number;
  /** the block's draw on movers (score, staleness, its owner's care) and its month's letting limit, sf (households.ts reads them) */
  w?: number; lim?: number; ask?: number;
  /** its landlord's ask over the flats' market rent for the block (log), set on its own guest cards (`priceFlats`) */
  px?: number;
  /** the leads that toured its listed flats last month (0 when it marked to the street's comps instead) */
  ld?: number;
  /** the landlord's earlier months of cards, compressed: the rent index then, how many came, their budgets' quantiles (`priceFlats`) */
  cq?: { i: number; n: number; q: number[] }[];
  /** the months a flat it lets out waits for a signer at its ask, on its own cards (0 when it has nothing listed) */
  fm?: number }

/**
 * A BLOCK'S LANDLORD PRICES ITS FLATS ON ITS OWN GUEST CARDS (2026-10-30).
 *
 * This was a revenue-management gain (2.5%/yr per point) on the block's
 * vacancy against a vacancy it had learned to expect, held to five points
 * either side, plus the price level passed on and a waiting list shared out
 * by draw — four rules standing in for the one thing a landlord actually
 * does. Taught that full was normal, the island's flats sat full for fifty
 * years while their real rent halved (PROOF run 2 #1); given the list, they
 * overshot to 12% vacant (run 3).
 *
 * What a landlord knows is what came to its door: the leads that toured its
 * listed flats this month and the most each said it would pay (the guest
 * card's budget, households.ts `budgetOf`), and how many flats it had to
 * let. It sets next month's ask to the rent that earns most over a lease:
 * at an ask p, the leads that would sign are the k whose budgets reach it,
 * a free flat waits about free/k months for one, and earns p for the rest of
 * the year — so it picks the budget that maximises p·(LEASE_M − free/k).
 * No gain, no vacancy yardstick, no bound and no price level: a shortage is a
 * door with more budgets above the ask than flats, a glut one with fewer,
 * and inflation arrives in the budgets (the households' pay and the
 * mainland's rents). Where even every lead would leave a flat empty longer
 * than a lease, it prices to the lowest budget that came.
 *
 * A block with nothing listed, or that nobody toured, has no door to read:
 * it marks to the street — what new lettings signed at over the last six
 * months against their own blocks' market rents (the comps a landlord pulls
 * for a renewal, `e.deals`) — and keeps its ask when nothing has let.
 */
const LEASE_M = 12; // a flat's lease (households.ts: leaseEnd = month + 12) [S]
/**
 * HOW FAR BACK A LANDLORD READS ITS CARDS: a quarter. Revenue-management
 * systems size demand on the trailing 60-90 days of leads and the units
 * "exposed" over the same window (RealPage YieldStar / LRO practice) [S~] — not
 * on one month's traffic, which on a small block is a handful of people. The
 * older cards are carried as a few weighted points each (quantiles of the
 * month's budgets) and re-expressed against today's market rent, since each
 * was written against its own month's.
 */
const FLAT_LOOKBACK_M = 3;
const CARD_Q = 16;
/**
 * HOW LONG A FREE FLAT WAITS FOR ITS SIGNER, ON AVERAGE (2026-11-13). With k
 * signers a month the first of `free` flats lets after 1/k months, the second
 * after 2/k, the last after free/k: the mean is (free + 1) / 2k. The rule
 * charged every flat the LAST one's wait (free/k), so a block with ten flats
 * to let reckoned its vacancy at nearly twice what it would be and cut to the
 * lowest budgets at its door: measured, seed 11 months 4-12, two blocks in
 * three set their asks 5-13% over their market rent while the index (the asks
 * by their feet) fell 4-6% a month — the big blocks, cutting by a quarter.
 * [D: the arithmetic of the rule's own sequence of lettings; no constant.]
 */
const waitM = (free: number, k: number) => (free + 1) / (2 * k);
/**
 * HOW LONG A FLAT IS ON THE MARKET BEFORE IT LETS, months: about a month
 * (Zillow Observed Rental Days on Market, ~30 days in the 2020s; RealPage and
 * Yardi Matrix days vacant per turn, 30-40 with the make-ready) [S~]. A
 * block's lettings then answer its ask with MF_EPS = 1 + LEASE_M / that
 * (a landlord trading rent against months dark lets at LEASE_M / (eps - 1)
 * months, tenantMarket.ts `bestMonthsToLet`), and that is the months each
 * landlord steers its ask toward (MF_BEST_M). households.ts sizes the
 * renters' taste from the same eps. [D]
 */
export const MF_MONTHS_ON_MARKET = 1;
export const MF_EPS = 1 + LEASE_M / MF_MONTHS_ON_MARKET;
const MF_BEST_M = LEASE_M / (MF_EPS - 1);
/**
 * FREE WEEKS ON A NEW LEASE (FLATS_SEARCH_PLAN.md step 6). A landlord's ask
 * (`priceFlats`) is what a new household pays over its first year. When that
 * falls below the rent its sitting tenants pay (the roll's face, in place),
 * it can post the lower rent as a lower face, which every renewal and every
 * appraisal then reads, or hold the face and give the difference as weeks
 * free on the first year, which only the new lease reads. Landlords in a soft
 * market hold the face and concede (RealPage and Yardi concession surveys:
 * "a month free" is the common unit, two months the deep end) [S~], so it
 * holds the face at what is in place and gives the gap in whole weeks, to
 * FREE_WEEKS_MAX; past that the face itself falls. The cost comes due at the
 * first renewal: the household is then offered the face, and weighs it
 * against the street (households.ts). Nothing when the ask is at or over the
 * face in place: there is no face to protect. [D: the gap; the option set's
 * bound is the owner's (2026-12-14: 0-12 weeks).]
 */
export const FREE_WEEKS_MAX = 12;
export function freeWeeksFor(askPsf: number, inPlacePsf: number | undefined): number {
  if (!(askPsf > 0) || inPlacePsf === undefined || !(inPlacePsf > askPsf)) return 0;
  return Math.min(FREE_WEEKS_MAX, Math.round(52 * (1 - askPsf / inPlacePsf)));
}
/** A roll's face rent in place, $/sf/yr: its leases by their feet (undefined with none). */
export function inPlacePsf(l: { sf: number; rent: number }[] | undefined): number | undefined {
  let sf = 0, r = 0;
  for (const x of l ?? []) { sf += x.sf; r += x.sf * x.rent; }
  return sf > 0 ? r / sf : undefined;
}
export function priceFlats(roll: FlatRoll, cards: number[] | undefined, free: number, comp: number | undefined, idxNow = 1, clock?: number, readyM = 0, fresh = 1): void {
  const now = cards?.length ? cards.slice().sort((p, q) => q - p) : [];
  // this month's cards, compressed for the months after it
  const hist = (roll.cq ?? []).slice(-(FLAT_LOOKBACK_M - 1));
  const pts: { x: number; w: number }[] = now.map((x) => ({ x, w: 1 }));
  for (const h of hist) {
    const shift = Math.log(Math.max(1e-9, h.i) / Math.max(1e-9, idxNow));
    for (const x of h.q) pts.push({ x: x + shift, w: h.n / h.q.length });
  }
  roll.cq = FLAT_LOOKBACK_M > 1 && now.length
    ? [...hist, { i: +idxNow.toFixed(4), n: now.length, q: Array.from({ length: Math.min(CARD_Q, now.length) }, (_, j) => +now[Math.floor((j + 0.5) * now.length / Math.min(CARD_Q, now.length))].toFixed(4)) }].slice(-(FLAT_LOOKBACK_M - 1))
    : hist;
  if (!roll.cq.length) delete roll.cq;
  const px0 = roll.px !== undefined && Number.isFinite(roll.px) ? roll.px : (comp ?? 0);
  if (free > 0 && clock !== undefined) {
    // THE TRADE OF RENT AGAINST MONTHS DARK, AS OFFICE LANDLORDS MAKE IT
    // (2026-12-14, FLATS_SEARCH_PLAN.md). It jumped each month to the ask
    // that would have earned most on its cards. Once households valued each
    // block for themselves (households.ts `flatValue`), every landlord's
    // cards showed a demand curve and they jumped together, and the street's
    // asks (which are the market each block is read against, `readFlats`)
    // swung 10% either side of the mainland's rents on a two-year cycle with
    // vacancy hardly moving (seed 1, months 1-48). Read off its own cards
    // instead, a block's months to let ran long (a few leads a month against
    // the flats coming free on notice) while the town let in days, and the
    // asks fell 14% in three years at 3% vacancy. So it reads the town's
    // clock (`clock`: how long a flat stands empty between households, from the
    // town's empty flats and lettings), at its own ask over the going one
    // (eps: a block asking more is chosen less, so it lets slower), and
    // steps toward the months that pay best by ln(Mbest / M) / eps. This is
    // tenantMarket.ts `darkCostStep`, with the flats' own elasticity (MF_EPS)
    // and best months (MF_BEST_M). [D: no constant.]
    //
    // NOT YET ITS OWN MONTHS DARK. The office rule also reads a book's own
    // time dark as evidence (the max of the two). Read for a block of flats
    // as the months since it last let while a flat stood empty, it is a count
    // of a few lettings that runs up across the town's small blocks together
    // in every lull — the news the clock already carries, taken at its
    // noisiest — and the index swung 0.76-1.95x on a two-year cycle (seeds 0
    // and 1, eight years). Without it, seed 1's index rose with the
    // mainland's (1.45 against 1.52 at month 60), a few points a month at
    // most, vacancy 3-7%. A block's own evidence comes back with the
    // renters' notices (FLATS_SEARCH_PLAN.md steps 4-5), when the flats
    // coming free are known two months ahead rather than averaged.
    //
    // A FLAT'S WHOLE TIME EMPTY, MAKE-READY INCLUDED. The clock is a freed
    // flat's whole time empty, the month it is made ready (`readyM`) with its
    // time on the market; only the second answers the ask. Read as time on the market alone, the clock in a
    // tight town fell to days, ln(Mbest/M) ran to a third and more, every
    // landlord raised a fifth in a month together, and the index swung
    // 0.8-2.2x the mainland's rents on a two-year cycle while vacancy went
    // 2-11% (seed 1, months 1-60). Steered on the whole time empty toward the
    // best time on the market plus the make-ready (the same rent: the whole
    // is best when its marketed part is), a landlord in a town letting at
    // once raises by ln((Mbest + R)/R)/eps a month at most, and the index
    // rose and fell 0.99-1.40 with the mainland's 0.93-1.41, a few points a
    // month, vacancy 3-7% (seed 1, months 1-60). [D: no constant.]
    //
    // THE CLOCK READ AT THE RENTS THAT MADE IT (2026-12-15). The clock is six
    // months of lettings, signed at the asks of their months (`comp`: what
    // they signed for over today's market, log). Read as if measured at
    // today's ask, a landlord that had raised forgot it had: in a town letting
    // quickly every block raised again each month on the same stale lettings,
    // and the index ran 5% a month to 1.6x the mainland's rents in a year and
    // a half before the empty flats caught up (seed 1). Its own ask is set
    // against the rents the clock was measured at. [D: no constant.]
    //
    // ...BY WHAT IS NEW IN IT (2026-12-15). The clock is the mean of `seen`
    // months of lettings, and in a month one of them is new (`fresh`, 1 /
    // seen). Every landlord took the whole step the clock asked for each
    // month, so each re-priced on lettings it had already priced on, five
    // months in six of them, all together: the asks ran a two-to-three-year
    // cycle of 10-20% either side (seed 12007 with the renters' affordable
    // search: 26.5 -> 20.0 at 12% vacancy -> 28.8 at 9% -> 26.2 -> 30.0;
    // seed 7919 29.1 -> 25.4 -> 35.7 -> 32.9 -> 40.0), landlords raising
    // at 8-9% vacancy, and the game opened wherever the 24-month history left
    // the swing. Stepped by the new month's share, the asks follow the town
    // (12007: 23.0 -> 29.2 in six years, vacancy 4.5-10.7%; 7919: 26.8 ->
    // 37.8, 4.9-9.4%). A step of a half was worse than the whole (slower,
    // larger swings): the share is the window's, not a damping chosen to
    // look smooth. [D: the clock's own window; no constant.]
    const post = clock !== undefined ? readyM + Math.max(0, clock - readyM) * Math.exp(MF_EPS * (px0 - (comp ?? 0))) : 0;
    roll.px = +(post > 0 ? px0 + fresh * Math.log((MF_BEST_M + readyM) / post) / MF_EPS : px0).toFixed(5);
  } else if (free > 0 && pts.length) roll.px = +px0.toFixed(5);
  if (pts.length && free > 0) {
    // its own read of how long a flat waits for a signer at that ask, on its cards (renewals price against it, households.ts)
    // (a card is kept to four places, so a lead who said yes at the ask reads up to 0.00005 under it)
    const months = 1 + hist.length;
    let Wb = 0;
    for (const p of pts) if (p.x >= (roll.px ?? 0) - 1e-4) Wb += p.w;
    // ONE WAIT, THE ONE IT PRICES ON (2026-12-15). Its renewals price a turn
    // against `fm`; it was read off the block's own cards while its ask was
    // read off the town's clock — the reading the comment above sets aside
    // because a few leads a month make a long wait out of a town letting in
    // days. A block whose cards showed no lead at its ask read twelve months
    // (the rail), the renewal less a turn came to nothing, an offer of 0
    // read as "not yet answered", and the household that had chosen to stay
    // was moved out at its lease end: 40% of the answers, about a third of
    // the island's moves (seed 0, year 5). Now the wait is the clock's, at
    // the block's own ask: the same months the ask was stepped on. [D]
    roll.fm = +(clock !== undefined ? clockWaitAt(clock, readyM, roll.px ?? px0, comp) : Math.min(LEASE_M, waitM(free, Math.max(1e-9, Wb / months)))).toFixed(2);
    roll.ld = now.length;
    return;
  }
  roll.ld = 0;
  roll.fm = free > 0 && clock !== undefined ? +clockWaitAt(clock, readyM, roll.px ?? px0, comp).toFixed(2) : 0;
  if (free > 0 && clock !== undefined) return;
  if (comp !== undefined) roll.px = +comp.toFixed(5);
}
/**
 * HOW LONG A FLAT WAITS AT A GIVEN ASK, on a block's own cards (the months a
 * flat it lets out stands empty before a lead who would pay `x` — log, over
 * the block's market rent — signs). `priceFlats` reads this at the ask it
 * chooses; a landlord who sets its own ask (the player) waits at that one.
 * Read after `priceFlats` has filed this month's cards. LEASE_M when nobody
 * at that rent came.
 */
/** The months a flat stands empty past its make-ready at ask `x` (log, over the going rents `comp`), read off the town's clock as `priceFlats` steps on it. */
export function clockWaitAt(clock: number, readyM: number, x: number, comp: number | undefined): number {
  return Math.max(0, clock - readyM) * Math.exp(MF_EPS * (x - (comp ?? 0)));
}
export function flatWaitAt(roll: FlatRoll, free: number, x: number, idxNow = 1): number {
  // (as `priceFlats`: nothing listed, or nobody ever at the door, is no wait it can read)
  const hist = roll.cq ?? [];
  if (!hist.length || !(free > 0)) return 0;
  let W = 0;
  for (const h of hist) {
    const shift = Math.log(Math.max(1e-9, h.i) / Math.max(1e-9, idxNow));
    for (const q of h.q) if (q + shift >= x - 1e-9) W += h.n / h.q.length;
  }
  return W > 0 ? Math.min(LEASE_M, waitM(free, W / hist.length)) : LEASE_M;
}
/** The street's comps for a flat: the log of what new lettings signed at over their blocks' market rents, over the last six months, by their feet (undefined when none let). */
export function flatComps(e: Econ, m: number): number | undefined {
  let sf = 0, c = 0;
  const now = e.rentIdx.multifamily;
  for (const d of e.deals?.multifamily ?? []) if (!d.r && d.m > m - 6) { sf += d.sf; c += dealRelNow(d, now) * d.sf; }
  return sf > 0 ? c / sf : undefined;
}
/**
 * A LETTING AGAINST TODAY'S MARKET, not the one it signed against
 * (2026-11-12). Each deal is kept as its rent over its block's market rent
 * at the time; read months later as if against today's, a letting 20% under
 * a market that has since fallen 20% read as 20% under again, the blocks that
 * mark to the comps cut again, the index fell again — compounding: the
 * flats' asking index lost 10% a month in the opening's first half-year
 * (seed 31337, months 4-9: new lettings 0.78-0.89 of market, re-read each
 * month) while vacancy was still 4-9%. The same fault, in the office index,
 * was fixed by reading what each lease signed for (tenantMarket.ts).
 */
function dealRelNow(d: { c: number; i?: number }, now: number): number {
  return d.c + (d.i && now > 0 ? Math.log(d.i / now) : 0);
}
/**
 * THE FLATS' RENTS, READ OFF THE BLOCKS (FORMULA_LEDGER #4/#5). The asking
 * index is the blocks' asks, averaged over their rentable feet (a survey of
 * asking rents): it moves by the average re-mark, which every block's own
 * ask then carries, so no ask moves when the index does. The effective index
 * is what the last six months' lettings signed at against their blocks'
 * market rent (renewals too when fewer than three new lettings signed), and
 * the concession level the gap between them.
 */
function readFlats(s: GameState, fs: { roll: FlatRoll; cap: number; mkt: number }[], esc: number): void {
  const e = s.econ;
  let w = 0, x = 0;
  for (const f of fs) { w += f.cap; x += f.cap * (f.roll.px ?? 0); }
  if (!(w > 0) || !(e.rentIdx.multifamily > 0)) return;
  const mu = x / w, g = Math.exp(mu);
  const before = e.rentIdx.multifamily;
  e.rentIdx.multifamily = +(before * g).toFixed(4);
  for (const f of fs) { f.roll.px = +((f.roll.px ?? 0) - mu).toFixed(5); f.mkt *= g; f.roll.mkt = +f.mkt.toFixed(2); }
  const list = e.deals?.multifamily ?? [];
  while (list.length && list[0].m < s.month - 6) list.shift();
  let nNew = 0;
  for (const d of list) if (!d.r) nNew += d.n ?? 1;
  let sf = 0, c = 0;
  const face = e.rentIdx.multifamily;
  for (const d of list) { if (nNew >= 3 && d.r) continue; sf += d.sf; c += dealRelNow(d, face) * d.sf; }
  const eff = sf > 0 ? face * Math.exp(c / sf) : face;
  e.effRentIdx = { ...(e.effRentIdx ?? e.rentIdx), multifamily: +eff.toFixed(4) };
  (e.concIdx ??= { office: 0, retail: 0, multifamily: 0, industrial: 0 }).multifamily = +Math.max(0, Math.min(1, (1 - eff / face) / CONC_DEPTH)).toFixed(4);
  const nomCh = face / before - 1;
  e.rentPath ??= {} as NonNullable<typeof e.rentPath>;
  e.rentPath.multifamily = { escalation: esc, drift: mu, nomCh };
  if (Math.abs(nomCh) >= 0.006) {
    const line = `${SECTOR_LABEL.multifamily} asking rents ${nomCh < 0 ? "fell" : "rose"} ${Math.abs(nomCh * 100).toFixed(1)}% this month — ${fs.length} blocks re-marked their asks on their own lettings; flats let at $${eff.toFixed(2)} over the last six months.`;
    e.rentWhy = { ...(e.rentWhy ?? {}), multifamily: line };
    why(s, {
      k: "market.rent", a: "trade", aid: "multifamily", name: SECTOR_LABEL.multifamily,
      n: { rent: face, eff, ch: nomCh, leases: list.length, sf },
      t: `${SECTOR_LABEL.multifamily} asking rent $${face.toFixed(2)}/sf, ${nomCh >= 0 ? "+" : "−"}${Math.abs(nomCh * 100).toFixed(1)}% this month · ${fs.length} blocks re-marked their asks · $${eff.toFixed(2)} let over six months`,
    });
  }
}

/**
 * A BLOCK OF THE PLAYER'S, AS THE HOUSEHOLDS SEE IT (2026-12-11): the same
 * door a street block shows them — its draw on movers (its score, how long
 * it has stood empty), its leasing office's pace and its market rent — with
 * the player's own ask on it (value.ts `flatsAskPsf`: its leasing office's
 * read of the cards, or the market for the block, times the ask the player set). "Stop letting"
 * (`leasingHold`) signs nobody. The owner's care is the street's default
 * (1): the player's leasing effort on flats is its ask, nothing else yet.
 */
export function heldFlatsDoor(s: GameState, rec: ParcelRecord, h: Holding, cap: number, _unit: number): { w: number; lim: number; ask: number; mkt: number } {
  const e = s.econ;
  const mkt = useRentPsfYr(rec, e, h.condition, "multifamily", h.condIdx);
  const ask = flatsAskPsf(rec, e, h);
  const stale = staleDiscount(h.flats?.vac === undefined ? 0 : s.month - h.flats.vac);
  // (its score drew tours here too, exp((sc - 55)/25), an unsourced weight
  // that leased a good block faster by fiat; since 2026-12-14 a household
  // values the block's place and finish itself, households.ts `flatValue`)
  const w = Math.pow(1 / stale, 2);
  // what it can sign a month: every flat it has (households.ts `room`: those ready to show), nothing while it holds
  const lim = h.leasingHold ? 0 : cap;
  return { w, lim, ask, mkt };
}

/**
 * The most of a new block's flats that let in one month — BEFORE THE
 * HOUSEHOLDS CHOOSE ONLY (the opening's grown street and an old save's first
 * months, below). Once the households let the flats there is no such pace:
 * they sign what is ready to the leads who come (households.ts `room`).
 * [S~: Census Survey of Market Absorption — about 86% of new apartments
 * absorbed within 12 months (Q1-2020 completions, NAHB 2021), ~7%/month;
 * an outcome, kept here only as the scaffold's pace.]
 */
const MF_LEASEUP = 0.08;

function flatsEligible(s: GameState, parcels: ParcelTable, bbl: string) {
  if (s.holdings[bbl]) return null;
  const rec = resolveRec(parcels, s, bbl);
  if (!rec || rec.class === "land" || rec.class === "house" || !(rec.bldgArea > 0)) return null;
  return useRentableSf(rec, "multifamily") > 0 ? rec : null;
}

/** Blocks of flats join and leave the street (called from syncStreetRolls). */
function syncFlats(s: GameState, parcels: ParcelTable, bbls: string[], opening: boolean) {
  const e = s.econ;
  e.flatRolls ??= {};
  const year = START_YEAR + Math.floor(s.month / 12);
  for (const bbl of bbls) {
    const rec = flatsEligible(s, parcels, bbl);
    const has = e.flatRolls[bbl];
    if (!rec) { if (has) delete e.flatRolls[bbl]; continue; }
    if (has) continue;
    const cap = useRentableSf(rec, "multifamily");
    const sold = e.heldFlats?.[bbl];
    if (sold !== undefined) { e.flatRolls[bbl] = { occ: Math.round(cap * sold) }; continue; }
    if (!opening && year - (rec.yearBuilt || 1900) <= 1) { e.flatRolls[bbl] = { occ: 0 }; continue; }
    // The standing block opens at the market's read on it; the opening's own
    // years of moves (growOpeningStreet) spread the blocks out from there.
    e.flatRolls[bbl] = { occ: Math.round(cap * useOccupancy(rec, e, "multifamily", true)) };
  }
  e.heldFlats = Object.fromEntries(Object.entries(s.holdings).filter(([, h]) => h.occ !== undefined).map(([b, h]) => [b, h.occ!]));
}

/**
 * A month of moves in the street's blocks of flats, to the town's housed
 * households (market.ts `occupied.multifamily`, less the player's). Run after
 * the city's space market.
 */
export function tickStreetFlats(s: GameState, parcels: ParcelTable, housed?: number) {
  const e = s.econ;
  if (!e.flatRolls) return;
  privately(s, `streetflats|${s.month}`, () => {
    const m = s.month;
    // THE HOUSEHOLDS LET THE FLATS (households stage 2, 2026-10-29). Once the
    // household register has made its first choices, each block's leases are
    // its households' — who renewed, who left, who chose it from across the
    // water (households.ts writes the rolls) — and this only prices the
    // blocks and measures them. Before then (and while the opening street is
    // grown) the street's own renewals and lettings below.
    const byHouseholds = !growing && s.households?.locMu !== undefined;
    // each landlord set its block's ask at the end of last month, on its own guest cards (households.ts → `priceFlats`)
    const esc = priceLevel12(e) / 12;
    // The town's jobs about a year ago (a twelve-month memory), for job moves.
    e.jobsPrevYr = (e.jobsPrevYr ?? e.jobs ?? 1) + ((e.jobs ?? 1) - (e.jobsPrevYr ?? e.jobs ?? 1)) / 12;
    const owners = new Map<string, NonNullable<GameState["rivals"]>[number]>();
    for (const r of s.rivals ?? []) for (const b of r.bbls) owners.set(b, r);
    type F = { roll: FlatRoll; cap: number; w: number; unit: number; intake: number; lim: number; mkt: number; sc: number; ls: number; bbl?: string };
    const fs: F[] = [];
    let after = 0, flatOut = 0;
    for (const [bbl, roll] of Object.entries(e.flatRolls!)) {
      const rec = resolveRec(parcels, s, bbl);
      if (!rec) continue;
      const cap = useRentableSf(rec, "multifamily");
      if (!(cap > 0)) continue;
      roll.occ = Math.min(cap, roll.occ);
      const mkt = useRentPsfYr(rec, e, gradeOf(s, rec), "multifamily");
      roll.mkt = +mkt.toFixed(2);
      const own = Math.exp(roll.px ?? 0);
      // The roll's leases (an old save, or a block that has just joined the
      // street, carries only a count: its flats were let over the last year
      // at about today's rent).
      if (!roll.l) {
        roll.l = [];
        for (let i = 1; i <= 12; i++) if (roll.occ > 0) roll.l.push({ sf: roll.occ / 12, rent: +(mkt * rrange(s, 0.93, 1.01, "leasing")).toFixed(2), endM: m + i });
      }
      if (byHouseholds) {
        const owner = owners.get(bbl);
        const care = owner ? owner.leaseW ?? 1 : 1;
        const stale = staleDiscount(roll.vac === undefined ? 0 : m - roll.vac);
        const sc = overallScore(rec, e, "multifamily");
        const unit = Math.max(300, flatUnitSf(rec, cap));
        // (no score term since 2026-12-14: households value the block themselves, households.ts `flatValue`)
        roll.w = +(Math.pow(1 / stale, 2) * care).toFixed(4);
        // what a flat here lets for this month: its landlord's ask (an empty block's cut is in it: it saw its own thin traffic)
        roll.ask = +(mkt * own).toFixed(2);
        // (no leasing office pace: households.ts lets what is ready to show to the leads who come)
        roll.lim = Math.round(cap);
        fs.push({ roll, cap, w: roll.w, unit, intake: 0, lim: roll.lim, mkt, sc, ls: locScoreOf(rec, "multifamily") });
        continue;
      }
      // THE MONTH'S EXPIRIES (2026-10-16). Each lease ending this month either
      // renews — at its landlord's ask for the block (`priceFlats`), less
      // the discount a landlord gives a sitting tenant — or moves out. About 55% of US renters
      // renew (NMHC/RealPage retention), and a renter whose lease has fallen
      // well under the market stays more often; one asked for much more goes.
      // Each renewal and each new letting below is a deal the market reads.
      const keep: NonNullable<FlatRoll["l"]> = [];
      // WHY RENTERS MOVE OUT: THE HOUSEHOLDS DECIDE (households stage 2,
      // 2026-10-29). This was 0.22 + out-migration + a buying rate + a job
      // term, and before that a flat 45%. The street's renewals now follow the
      // renter households themselves: the share of the island's ending leases
      // that ended in a move last month (households.ts — each household buys,
      // chooses a flat across the water at the renewal rent and its commute,
      // leaves town out of work, or moves for family reasons), rolled over six
      // months. Before the register's first month, the street's own measured
      // turnover (market.ts turnoverYr).
      const moveOut = Math.min(0.85, e.eco?.flatLeaseMove ?? turnoverYr(e, "multifamily"));
      for (const x of roll.l) {
        if (x.endM > m) { keep.push(x); continue; }
        // A stabilised block (citygov.ts) asks its sitting tenants no more than the guideline.
        const ask = renewalAsk(e, rec.yearBuilt, mkt * own * 0.97, x.rent);
        // (the renewal rent is in the households' own choice now — a rent the
        // household will not pay is a household that chose the mainland)
        const pRenew = Math.max(0.1, Math.min(0.9, 1 - moveOut));
        const stay = x.sf * pRenew * rrange(s, 0.85, 1.15, "leasing");
        flatOut += Math.max(0, x.sf - Math.max(0, stay));
        if (stay > 1) {
          const rent = +Math.max(x.rent * 0.97, ask).toFixed(2);
          keep.push({ sf: stay, rent, endM: m + 12 });
          recordDeal(e, "multifamily", m, rent / Math.max(0.01, mkt), stay, true);
        }
      }
      roll.l = keep;
      roll.occ = keep.reduce((a, x) => a + x.sf, 0);
      const owner = owners.get(bbl);
      const care = owner ? owner.leaseW ?? 1 : 1;
      const stale = staleDiscount(roll.vac === undefined ? 0 : m - roll.vac);
      const sc = overallScore(rec, e, "multifamily");
      const w = Math.exp((sc - 55) / 25) * Math.pow(1 / stale, 2) * care;
      const unit = Math.max(300, flatUnitSf(rec, cap));
      // A month's lettings: ~8% of the units of a big block, two flats of a small one.
      fs.push({ roll, cap, w, unit, intake: 0, lim: Math.max(cap * MF_LEASEUP, unit * 2), mkt, sc, ls: locScoreOf(rec, "multifamily"), bbl });
      after += roll.occ;
    }
    if (!fs.length) return;
    if (!growing) readFlats(s, fs, esc);
    if (byHouseholds) { measureFlatBands(e, fs); return; }
    if (!growing && after + flatOut > 0) {
      const r = 12 * flatOut / (after + flatOut), tm = (e.turnMeas ??= {});
      const was = tm.multifamily ?? turnoverYr(e, "multifamily");
      tm.multifamily = was + (r - was) / 24;
    }
    const target = housed ?? Math.max(0, (e.occupied?.multifamily ?? 0) - (e.playerNow?.occ?.multifamily ?? 0));
    let gap = target - after;
    if (gap < 0) {
      // Fewer households than last month: the extra leavers come out of the
      // least wanted blocks first.
      const tot = fs.reduce((a, f) => a + f.roll.occ / f.w, 0);
      if (tot > 0) for (const f of fs) {
        const occ = Math.max(0, f.roll.occ + gap * (f.roll.occ / f.w) / tot);
        const k = f.roll.occ > 0 ? occ / f.roll.occ : 0;
        for (const x of f.roll.l ?? []) x.sf *= k;
        f.roll.occ = occ;
      }
      gap = 0;
    }
    // Movers and new households take the empty flats.
    // Each block's weight in the draw, kept per block: a draw changes only the
    // block it picks, so only that block's weight is worked out again — the
    // same numbers, summed and walked in the same order, as recomputing every
    // block every draw. (Two blocks sharing one roll would both move; then
    // every weight is recomputed, as before.)
    const nF = fs.length;
    // (The sum counts a block when v > half a unit; the walk skips it only when
    // v <= half a unit — the same blocks unless v is not a number.)
    const inTot = new Uint8Array(nF), inPick = new Uint8Array(nF), termF = new Float64Array(nF);
    const setTerm = (i: number) => {
      const f = fs[i];
      const v = Math.min(f.cap - f.roll.occ, f.lim - f.intake);
      const half = f.unit * 0.5;
      inTot[i] = v > half ? 1 : 0;
      inPick[i] = v <= half ? 0 : 1;
      termF[i] = v * f.w;
    };
    const sharedRoll = new Set(fs.map((f) => f.roll)).size !== nF;
    for (let i = 0; i < nF; i++) setTerm(i);
    for (let guard = 0; guard < 2000 && gap > 1; guard++) {
      if (sharedRoll) for (let i = 0; i < nF; i++) setTerm(i);
      let tot = 0;
      for (let i = 0; i < nF; i++) if (inTot[i]) tot += termF[i];
      if (!(tot > 0)) break;
      let u = rng(s, "leasing") * tot, pick = fs[0], pickI = 0;
      for (let i = 0; i < nF; i++) { if (!inPick[i]) continue; u -= termF[i]; if (u <= 0) { pick = fs[i]; pickI = i; break; } }
      const take = Math.min(gap, pick.cap - pick.roll.occ, pick.unit * 4, pick.lim - pick.intake);
      if (!(take > 0)) break;
      pick.roll.occ += take; pick.intake += take; gap -= take;
      setTerm(pickI);
      // A new letting at the block's landlord's ask, less the concession a block that has stood empty gives.
      const rent = +(pick.mkt * Math.exp(pick.roll.px ?? 0) * staleDiscount(pick.roll.vac === undefined ? 0 : m - pick.roll.vac)).toFixed(2);
      (pick.roll.l ??= []).push({ sf: take, rent, endM: m + 12 });
      recordDeal(e, "multifamily", m, rent / Math.max(0.01, pick.mkt), take);
    }
    // THE OWNERS' LEASING RECORD (letRecord.ts, step 9.07): each firm's
    // intake over its vacant feet this month against the class's (not the
    // opening fill: no landlord's team let those)
    if (!growing) {
      let inC = 0, vacC = 0;
      const byFirm = new Map<NonNullable<GameState["rivals"]>[number], [number, number]>();
      for (const f of fs) {
        const vac0 = Math.max(0, f.cap - (f.roll.occ - f.intake));
        if (!(vac0 > f.unit)) continue;
        inC += f.intake; vacC += vac0;
        const o = f.bbl ? owners.get(f.bbl) : undefined;
        if (!o) continue;
        const t = byFirm.get(o) ?? [0, 0];
        t[0] += f.intake; t[1] += vac0;
        byFirm.set(o, t);
      }
      const rate = vacC > 0 ? inC / vacC : 0;
      if (rate > 0) for (const [o, [i, v]] of byFirm) noteLet(s, o, "fl", i / v / rate);
    }
    for (const f of fs) {
      // Same-month cohorts at one rent are one lease line; tiny remnants fold in.
      if (f.roll.l) {
        // (keyed on the end month, then the rent among that month's lines, in
        // first-seen order: the same lines, sums and order as a string key
        // `${endM}|${rent}` — two numbers print alike exactly when they are
        // equal, NaN with NaN and -0 with 0 — without building a string per
        // line; each line copied once and its feet rounded in place. Pure
        // performance; changes no number.)
        type Line = { sf: number; rent: number; endM: number };
        const byEnd = new Map<number, Line[]>();
        const out: Line[] = [];
        for (const x of f.roll.l) {
          if (!(x.sf > 0.5)) continue;
          const same = byEnd.get(x.endM);
          let y: Line | undefined;
          if (same) for (let i = 0; i < same.length; i++) {
            const r = same[i].rent;
            if (r === x.rent || (r !== r && x.rent !== x.rent)) { y = same[i]; break; }
          }
          if (y) { y.sf += x.sf; continue; }
          y = { ...x };
          out.push(y);
          if (same) same.push(y); else byEnd.set(x.endM, [y]);
        }
        let occ = 0;
        for (let i = 0; i < out.length; i++) { const y = out[i]; y.sf = Math.round(y.sf); occ += y.sf; }
        f.roll.l = out;
        f.roll.occ = occ;
      }
      f.roll.occ = Math.round(f.roll.occ);
      const vacant = f.cap - f.roll.occ > f.unit;
      if (vacant && f.roll.vac === undefined) f.roll.vac = m;
      else if (!vacant) delete f.roll.vac;
    }
    // THE FLATS BY QUALITY, MEASURED OFF THE BLOCKS (2026-10-17), as the
    // offices' and shops' bands are (bands.ts reads it). The bands used to
    // be bookkeeping: new floor parked empty in the top band and the
    // households spread by room, so a band of new blocks that were 95% let
    // read 30% empty, its rent swing fell to 0.26 and every new block
    // priced off it let at a third of what its desk had planned.
    measureFlatBands(e, fs);
  });
}
function measureFlatBands(e: GameState["econ"], fs: { roll: FlatRoll; cap: number; sc: number; ls: number }[]) {
  const byBand: NonNullable<GameState["econ"]["flatBands"]> = { stock: new Array(N_BANDS).fill(0), occ: new Array(N_BANDS).fill(0) };
  // ...and what each band's landlords ask over its market rent (the log of
  // ask / market, by rentable feet: a survey of asking rents by quality), the
  // band's rent swing follows (bands.ts tickBands) as the class index follows
  // the same survey over every block (`readFlats`); 0 for a band with no block.
  const pxW = new Array(N_BANDS).fill(0);
  for (const f of fs) {
    const b = Math.max(0, Math.min(N_BANDS - 1, Math.floor(f.sc / 10)));
    byBand.stock[b] += f.cap; byBand.occ[b] += Math.min(f.cap, f.roll.occ);
    pxW[b] += f.cap * (f.roll.px ?? 0);
  }
  byBand.px = byBand.stock.map((st, b) => (st > 0 ? +(pxW[b] / st).toFixed(5) : 0));
  // ...and by ADDRESS, what is left once each block's quality band is taken
  // out (2026-12-05): the location swing (bands.ts `locBands`) follows it, so
  // an address the table misprices is corrected at the address and not in
  // the quality band its buildings mostly score into.
  const wL = new Array(N_BANDS).fill(0), xL = new Array(N_BANDS).fill(0);
  for (const f of fs) {
    const b = Math.max(0, Math.min(N_BANDS - 1, Math.floor(f.sc / 10)));
    const lb = Math.max(0, Math.min(N_BANDS - 1, Math.floor(f.ls / 10)));
    wL[lb] += f.cap; xL[lb] += f.cap * ((f.roll.px ?? 0) - byBand.px[b]);
  }
  byBand.pxL = wL.map((w, b) => (w > 0 ? +(xL[b] / w).toFixed(5) : 0));
  byBand.wL = wL.map((w) => Math.round(w));
  e.flatBands = byBand;
}

/** A flat's size in this block: its residential feet over its units (households.ts reads the same). */
export function flatUnitSf(rec: ParcelRecord, cap: number): number {
  const units = Math.max(1, rec.unitsRes || Math.round(cap / 850));
  return cap / units;
}

// --------------------------------------------------------- the opening street
//
// THE OPENING STREET IS GROWN, NOT DRAWN (2026-10-16). The rolls a game opens
// on were a fresh draw per building around the market's read of it. Now the
// town's firms and households live four years before the game starts — on the
// opening economy, held still — so the street a player opens on is the result
// of moves, renewals, failures and new firms: which buildings are full and
// which are struggling is something that happened.
/**
 * The town's pre-history, in years: the longest lease a firm signs
 * (leasing.ts termBandM, 144 months for the best covenant), so every lease in
 * place on the first day was signed in it.
 */
const OPENING_YEARS = 12;

/**
 * EACH MONTH OF THE OPENING STREET, NAMED (RUST_PORT_PLAN.md group (c)). In the game the hook is off. A harness
 * turns it on to replay each grown month in Rust on the state the month met (test/rs-newgame.mjs RS_STREET=1), with
 * the opening's reference demand and the housed households the month reads.
 */
export const openingStreetHook: { on: null | ((name: string, s: GameState, run: () => void, ref: Partial<Record<Comm, number>>, housed: number) => void) } = { on: null };

function growOpeningStreet(s: GameState, parcels: ParcelTable) {
  const e = s.econ;
  const m0 = s.month, em0 = e.m;
  // the opening's space market, an initial condition (OPENING_VAC), sizes the street it grows
  // The town at its opening size: firms form to replace what fails and leaves.
  const ref: Partial<Record<Comm, number>> = {};
  for (const k of COMM) {
    let hc = 0, cap = 0;
    for (const [bbl, roll] of Object.entries(e.streetRolls ?? {})) {
      const rec = resolveRec(parcels, s, bbl);
      if (rec) cap += useRentableSf(rec, k);
      for (const t of roll.t) if (useOf(t) === k) { ensureFirm(s, t); hc += firmHc(t); }
    }
    for (const h of Object.values(s.holdings)) for (const t of h.tenants ?? []) if (useOf(t) === k) { ensureFirm(s, t); hc += firmHc(t); }
    const share = Math.min(1, (cap + (e.playerNow?.sf?.[k] ?? 0)) / Math.max(1, e.stock?.[k] ?? cap));
    // The town at the size its space market opens at: the firms that hold
    // what the city's opening occupancy says is held, plus the few per cent
    // that are always between suites.
    const held = (e.occupied?.[k] ?? 0) * share;
    const want = held > 0 ? held * 1.03 : hc;
    if (want > 0 && share > 0) ref[k] = want / share;
  }
  openingRef = ref;
  const housed = Object.values(e.flatRolls ?? {}).reduce((a, f) => a + f.occ, 0);
  growing = true;
  try {
    for (let i = 0; i < OPENING_YEARS * 12; i++) {
      s.month = m0 - OPENING_YEARS * 12 + i;
      e.m = s.month;
      if (openingStreetHook.on) {
        openingStreetHook.on("openingStreetRolls", s, () => tickStreetRolls(s, parcels), ref, housed);
        openingStreetHook.on("openingStreetFlats", s, () => tickStreetFlats(s, parcels, housed), ref, housed);
      } else {
        tickStreetRolls(s, parcels);
        tickStreetFlats(s, parcels, housed);
      }
    }
  } finally {
    growing = false;
    s.month = m0;
    e.m = em0;
    openingRef = undefined;
    // What happened before the game is history, not this month's news — or
    // this month's comps.
    e.streetFailed = [];
    e.deals = undefined;
    // ...but its leases are the comps the town's rents open on (tenantMarket.ts
    // readOut): the asking and effective indices and the package between them
    // are what the street signed in the opening's last six months, so the
    // game's first months restate nothing the street had not already done.
    // The landlords keep their books.
    for (const k of COMM) {
      const ro = readOut(e, k, m0 - 1);
      if (!ro || !e.effRentIdx || !e.concIdx) continue;
      e.rentIdx[k] = +ro.face.toFixed(4);
      // ...the effective rent the way every month after reads it: the asking
      // rent less the packages on offer (tenantMarket.ts filteredReadOut), so
      // the first month does not restate it (seed 11 office opened at half
      // its asking rent off the opening's comps, and jumped in month one).
      // (2026-11-21: what the window's leases signed at, as filteredReadOut now
      // reads it; the posts' package left the index over what space lets for.)
      const eff = ro.face * (1 - Math.max(0, Math.min(0.35, 1 - ro.eff / Math.max(1e-9, ro.face))));
      e.effRentIdx[k] = +eff.toFixed(4);
      e.concIdx[k] = +Math.max(0, Math.min(1, (1 - eff / Math.max(1e-9, ro.face)) / CONC_DEPTH)).toFixed(4);
      // ...AND WHAT THE FIRMS SELL IS MEASURED FROM THE SAME RENTS (2026-11-13).
      // A firm's sales per head are sized from the opening's rent (tenantBooks.ts
      // `revAnchor`: its trade's rent share of them is that rent), and what it
      // will pay for space is that capacity over today's index — "exactly 1 at
      // the opening" (`rentCapacity`). But the anchor was taken at the seed
      // index, before the opening's history signed a lease, and the index is
      // restated here to what those leases signed at: measured over ten towns,
      // the game opened with office rents 11-30% over the anchor, shops 18-23%,
      // sheds 10-16%. So every firm formed or re-sized in the game sold that
      // much less against its rent than the firms of the opening beside it,
      // a start paid 14-25% less than its trade's margin (`entrantMargin`),
      // and a quarter of the shops were losing money on the first day. The
      // anchor is the opening's rents as its leases left them.
      const A = revAnchor(e);
      A.rent[k] = e.rentIdx[k];
      (A.eff ??= {})[k] = e.effRentIdx[k];
    }
    // ...and the market opens on what the firms hold, so its first month
    // does not restate the city's occupancy in one step.
    for (const k of ["office", "retail"] as const) {
      const sp = e.streetSpace?.[k];
      if (!sp || !e.occupied || !e.stock?.[k]) continue;
      const pOcc = e.playerNow?.occ?.[k] ?? 0;
      e.occupied[k] = Math.min(e.stock[k], sp.let + pOcc);
      if (e.cityVac) e.cityVac[k] = Math.max(0, Math.min(0.45, 1 - e.occupied[k] / e.stock[k]));
      if (e.streetVac) e.streetVac[k] = Math.max(0, Math.min(0.45, 1 - sp.let / Math.max(1, sp.cap)));
      if (e.pool) e.pool[k] = e.occupied[k] + sp.seek;
    }
    e.streetSpace = undefined;
  }
}
