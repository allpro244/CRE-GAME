// HOW BIG A FIRM'S NEXT FUND IS — selection through fundraising (competitor
// rebuild step 9, PR 9.02; design step9-final §2). Capital follows the firm
// record (firmRecord.ts), not the race chart: a capital call is not a gain and
// a distribution is not a loss.
//
//   the law      next fund = prior fund · max(0, P + b_n · (r − r̄))
//                [S: Chung, Sensoy, Stern & Weisbach, "Pay for Performance
//                from Future Fund Flows: The Case of Private Equity", RFS
//                25(11), 2012, Table IV Panel B, real-estate column (1): OLS
//                of fund growth = follow-on size / preceding size − 1 on the
//                preceding fund's IRR (a fraction: the paper reads a 1 pp IRR
//                as a 1.7-2.0 pp change in growth, Table III), its sequence
//                number and their product — IRR 3.899, IRR × sequence −0.708,
//                239 funds. Column (2), with vintage-year fixed effects,
//                reads 3.369 and −0.603: the sensitivity case.]
//   r            the firm's money-weighted return to its partners since its
//                current fund closed, five years at most (recordReturn) —
//                LPs re-up on interim money-weighted returns [S: Brown,
//                Gredil & Kaplan, JFE 2019]; the paper's measure is IRR.
//   r̄            the street's median over the same window, the dead firms in
//                it at what their partners got [S: Brown, Goetzmann,
//                Ibbotson & Ross 1992, survivorship bias].
//   P            the level: the pools the last fund closed on, now against
//                then [D: the paper's constant is a sample mean growth; in
//                the town the money there is to raise grows with its pools].
//   closes       funds closing the same month share each pool pro rata to
//                what each still wants (proRataFill) [D: pro rata allotment
//                of an oversubscribed close; no firm wins by array order].
import type { GameState, Rival } from "./types";
import { deedIrr } from "./types";
import { RECORD_WINDOW_M } from "./firmRecord";
import { investorPool } from "./investors";

/** Fund-growth sensitivity to IRR for a firm's first fund [S: Chung-Sensoy-Stern-Weisbach 2012, Table IV Panel B, real estate (1)]. */
export const CHUNG_B0 = 3.899;
/** ...and its change per fund in the sequence [S: same table and column, IRR × preceding fund sequence number]. */
export const CHUNG_BN = -0.708;
/**
 * The last sequence number the linear interaction is read at [D]: b_n = 3.899
 * − 0.708n crosses zero at n = 5.51, so b_5 = 0.359 is the last positive
 * slope and b_6 would be −0.349 — a better record shrinking the next fund,
 * which neither the paper's learning model (sensitivity falls toward zero as
 * ability is learned, its §II) nor its data (117 real-estate partnerships,
 * 2.13 funds each on average, three at the upper quartile, its Table I)
 * supports. Past five, the fifth fund's slope holds.
 */
export const CHUNG_N_MAX = 5;
/** The shortest record a return is read over: two years, the race chart's old rule (fiveYearReturn) [K]. */
export const RETURN_MIN_M = 24;

/** The paper's slope for a firm whose current fund is its n-th, n clamped to [1, CHUNG_N_MAX]. */
export function chungSlope(n: number | undefined): number {
  const k = Math.min(CHUNG_N_MAX, Math.max(1, Math.floor(n ?? 1) || 1));
  return CHUNG_B0 + CHUNG_BN * k;
}

/** Where a firm's return window starts: its current fund's close, five years back at most. */
export function windowStart(s: GameState, r: Rival): number {
  return Math.max(r.record?.fund?.m ?? -Infinity, s.month - RECORD_WINDOW_M);
}

/**
 * THE FIRM'S RETURN TO ITS PARTNERS over [a, its last close] (design §1.2),
 * annualised. The window opens at the first January row of the record at or
 * after `a` (the street's firms are all read at the same row) and needs
 * RETURN_MIN_M months. The stream: the NAV at the row paid in, every outside
 * flow the record counted after it, and the NAV at the last close — or, for a
 * firm that has ended, what its partners got — paid out. Solved as a monthly
 * IRR (types.ts deedIrr); where no unique rate exists, the chain-linked index
 * over the same months [D]; where every dollar went in and none came back, −1
 * [D]. Undefined with no record, or too short a one.
 */
export function recordReturn(r: Rival, a: number): number | undefined {
  const rec = r.record;
  if (!rec) return undefined;
  const bM = rec.end ? rec.end.m : rec.cm;
  if (bM === undefined) return undefined;
  const yr = rec.yr;
  let k = -1;
  for (let i = 0; i < yr.length; i += 3) if (yr[i] >= a) { k = i; break; }
  if (k < 0) return undefined;
  const aM = yr[k];
  if (bM - aM < RETURN_MIN_M) return undefined;
  const navA = yr[k + 1], idxA = yr[k + 2];
  const navB = rec.end ? Math.max(0, rec.end.v) : rec.nav;
  // Pairs are numbered as they were noted; the row and the last close each
  // remember how many their NAV already held (firmRecord.ts np, cn, yn). A
  // record kept before the count reads them by month instead.
  const half = rec.cf.length / 2;
  const cnA = rec.yn?.[k / 3] ?? -1;
  const counted = rec.np !== undefined && rec.cn !== undefined && cnA >= 0;
  const first = counted ? rec.np! - half : 0;
  const from = counted ? Math.max(0, cnA - first) : 0;
  const to = counted ? Math.min(half, rec.cn! - first) : half;
  const flows = [aM, -navA];
  let pos = false, neg = navA > 0;
  for (let j = from; j < to; j++) {
    const m = rec.cf[2 * j], v = rec.cf[2 * j + 1];
    if (!counted && (m <= aM || m > bM)) continue;
    if (v > 0) pos = true; else if (v < 0) neg = true;
    flows.push(m, v);
  }
  flows.push(bM, navB);
  if (navB > 0) pos = true;
  if (neg && !pos) return -1;
  const irr = deedIrr(flows);
  if (irr !== null) return irr;
  if (idxA > 0) return Math.pow(rec.idx / idxA, 12 / (bM - aM)) - 1;
  return undefined;
}

/** The street's median, cached per state: a window's median is read for each raise in a month. */
const streetMemo = new WeakMap<GameState, Map<string, number | undefined>>();

/**
 * THE STREET'S RETURN over the window from `a`: the median of recordReturn
 * over every firm in the town, living or dead, whose record covers
 * RETURN_MIN_M months of it [S: Brown-Goetzmann-Ibbotson-Ross 1992 — a
 * benchmark of the living alone flatters it]. Undefined when no firm does.
 */
export function streetReturn(s: GameState, a: number): number | undefined {
  const rs = s.rivals ?? [];
  let cmMax = -1;
  for (const x of rs) { const c = x.record?.end?.m ?? x.record?.cm; if (c !== undefined && c > cmMax) cmMax = c; }
  const key = `${s.month}|${a}|${cmMax}|${rs.length}`;
  let m = streetMemo.get(s);
  if (!m) { m = new Map(); streetMemo.set(s, m); }
  if (m.has(key)) return m.get(key);
  const xs: number[] = [];
  for (const x of rs) { const v = recordReturn(x, a); if (v !== undefined && Number.isFinite(v)) xs.push(v); }
  xs.sort((p, q) => p - q);
  const v = xs.length ? xs[Math.floor(xs.length / 2)] : undefined;
  m.set(key, v);
  return v;
}

/** The firm's return and the street's over the firm's window (the street's only read when the firm has one). */
export function recordAndStreet(s: GameState, r: Rival): { own?: number; street?: number } {
  const a = windowStart(s, r);
  const own = recordReturn(r, a);
  return own === undefined ? {} : { own, street: streetReturn(s, a) };
}

/** r − r̄; a firm with no readable record, or a street with none, is read at the street's (r := r̄) [D]. */
export function excessOf(own: number | undefined, street: number | undefined): number {
  return own !== undefined && street !== undefined ? own - street : 0;
}

/** The pools' growth since the firm's last close: what the pools it closed on hold this year over what they held then; 1 with no close on the record [D]. */
export function poolGrowth(s: GameState, r: Rival): number {
  const f = r.record?.fund;
  if (!f || !(f.poolCap > 0)) return 1;
  const cap = investorPool(s).cap;
  return f.ids.reduce((t, id) => t + Math.max(0, cap[id] ?? 0), 0) / f.poolCap;
}

/** A SUCCESSOR FUND'S SIZE over the last one: max(0, P + b_n · (r − r̄)), n the funds the current lead has run (reset at a key-person event, firmMind.ts retirePrincipals; r.funds before the record). */
export function successorMultiple(s: GameState, r: Rival): number {
  const n = r.record?.fund?.n ?? r.funds ?? 1;
  const { own, street } = recordAndStreet(s, r);
  return Math.max(0, poolGrowth(s, r) + chungSlope(n) * excessOf(own, street));
}

/**
 * A FIRST CLOSE over a first-time sponsor's typical raise: max(0, 1 + b_1 ·
 * (r_parent − r̄)) — a spinout carries its parent's record as its team's
 * first; a new name has none (r := r̄). The level is 1: the typical raise is
 * already struck on this year's pools (rivals.ts firstCloseOf) [D].
 */
export function firstCloseMultiple(own: number | undefined, street: number | undefined): number {
  return Math.max(0, 1 + chungSlope(1) * excessOf(own, street));
}

/**
 * FUNDS CLOSING THE SAME MONTH SHARE THE POOLS PRO RATA. For each pool in
 * `order`, every claim open to it gets the pool's remaining money in
 * proportion to what it still wants, all of it when the pool covers them all
 * (so nothing is left over to spread again); then the next pool. Pure:
 * returns each claim's dollars by pool, whole dollars, never more than a pool
 * holds. One claim alone fills pool by pool in order, as a single close
 * always has.
 */
export function proRataFill(wants: readonly number[], idsOf: readonly (readonly string[])[], left: Readonly<Record<string, number>>, order: readonly string[]): Record<string, number>[] {
  const unmet = wants.map((w) => Math.max(0, Math.round(w)));
  const out = wants.map(() => ({} as Record<string, number>));
  for (const id of order) {
    const L = Math.max(0, Math.floor(left[id] ?? 0));
    if (!(L > 0)) continue;
    let tot = 0;
    for (let i = 0; i < unmet.length; i++) if (unmet[i] > 0 && idsOf[i].includes(id)) tot += unmet[i];
    if (!(tot > 0)) continue;
    const f = L >= tot ? 1 : L / tot;
    for (let i = 0; i < unmet.length; i++) {
      if (!(unmet[i] > 0) || !idsOf[i].includes(id)) continue;
      const x = f >= 1 ? unmet[i] : Math.floor(unmet[i] * f);
      if (x > 0) { out[i][id] = x; unmet[i] -= x; }
    }
  }
  return out;
}

// ── THE OPEN-END CORE FUNDS' FLOWS FOLLOW THEIR RANK (step 9.16) ─────────────
//
// An open-end core fund does not raise vintages: it takes subscriptions and
// pays redemptions all the time, and the institutions' new money goes to the
// funds that did best lately. The town's open-end funds took this year's
// allocation of their pools in proportion to the buildings they hold
// (rivals.ts maybeSuccessorFunds, "a firm that IS the money"); now each
// fund's share is tilted by where its trailing return ranks among them:
//
//   weight_i = built_i · max(0, L + 12 · (β_i − β̄))
//
//   β_i   the monthly net flow (a fraction of the fund's size) the paper's
//         piecewise rank regression predicts from the fund's fractional rank
//         on its previous twelve months' return, 0 worst to 1 best
//         [S: Downs, Sebastian, Weistroffer & Woltering, "Real Estate Fund
//         Flows and the Flow-Performance Relationship", JREFE 52(4), 2016,
//         Table 4 model (i): monthly flow = net flow ÷ prior fund size (their
//         eq. 1); Low = min(0.2, rank) −0.013 (t −1.15), Mid = min(0.6, rank −
//         Low) 0.018 (t 5.05), High = rank − Low − Mid 0.043 (t 2.46); 25
//         German open-end direct-property funds, 1990-2010, time fixed
//         effects]. The units were read before coding: the flow is a monthly
//         fraction and the rank a fraction, so 12·β is an annual flow
//         fraction and the law is dimensionless, as the design's fix says.
//   β̄     the mean of β over the funds ranked: the paper's month dummies take
//         out the market's flow, so the rank only moves money between funds.
//   12    months in a year [M]: the pools' allocation is yearly, the
//         paper's flow monthly.
//   L     the level, 1 [D]: the allocation is already struck on this year's
//         pools (pool.cap), so their growth is in it — the same reason the
//         first close's level is 1 (firstCloseMultiple).
//
// The open-end funds' combined share of the pools is kept: the weights are
// normalised so Σ built·factor = Σ built over the funds (the time dummies
// again). REITs, pension accounts and family money stay pro rata to built.

/** The bottom quintile's slope: the paper's −0.013 is not different from zero (t −1.15; "no statistically significant relation"), so 0 [S: Downs et al. 2016 Table 4 (i)]. */
export const DOWNS_LOW = 0;
/** The middle three quintiles' slope, monthly flow per unit of rank [S: Downs et al. 2016 Table 4 (i), 0.018, t 5.05]. */
export const DOWNS_MID = 0.018;
/** The top quintile's slope [S: Downs et al. 2016 Table 4 (i), 0.043, t 2.46]. */
export const DOWNS_HIGH = 0.043;
/** The rank law's level [D: the allocation is struck on this year's pools — see above]. */
export const DOWNS_LEVEL = 1;

/** The paper's monthly flow from a fractional rank (its eq. 5-6, the rank terms only). */
export function downsFlow(rank: number): number {
  const x = Math.max(0, Math.min(1, rank));
  const low = Math.min(0.2, x);
  const mid = Math.min(0.6, x - low);
  const high = x - low - mid;
  return DOWNS_LOW * low + DOWNS_MID * mid + DOWNS_HIGH * high;
}

/**
 * A FUND'S TRAILING RETURN, the paper's ranking variable: the record's
 * chain-linked index (time-weighted, firmRecord.ts) from the last January row
 * at least twelve months before its last close, annualised. The record keeps
 * a row a year, so the window is twelve to twenty-three months [D].
 * Undefined with no such row.
 */
export function trailingReturn(r: Rival): number | undefined {
  const rec = r.record;
  if (!rec || rec.end || rec.cm === undefined || !(rec.idx > 0)) return undefined;
  const yr = rec.yr;
  let k = -1;
  for (let i = 0; i < yr.length; i += 3) if (yr[i] <= rec.cm - 12) k = i;
  if (k < 0 || !(yr[k + 2] > 0)) return undefined;
  const v = Math.pow(rec.idx / yr[k + 2], 12 / (rec.cm - yr[k])) - 1;
  return Number.isFinite(v) ? v : undefined;
}

/**
 * EACH OPEN-END FUND'S FACTOR on its built-weighted share of the pools:
 * max(0, L + 12(β_i − β̄)), normalised so the funds' combined share is kept.
 * A fund with no trailing return, or one of fewer than two ranked, reads at
 * β̄ (factor 1 before normalising). Ties share their mean rank.
 */
export function coreFlowFactors(funds: readonly { r: Rival; built: number }[]): Map<Rival, number> {
  const out = new Map<Rival, number>();
  const ranked = funds.map((f) => ({ f, ret: trailingReturn(f.r) })).filter((x) => x.ret !== undefined) as { f: { r: Rival; built: number }; ret: number }[];
  const beta = new Map<Rival, number>();
  if (ranked.length >= 2) {
    ranked.sort((a, b) => a.ret - b.ret);
    const n = ranked.length;
    for (let i = 0; i < n;) {
      let j = i;
      while (j + 1 < n && ranked[j + 1].ret === ranked[i].ret) j++;
      const rank = ((i + j) / 2) / (n - 1);
      for (let k = i; k <= j; k++) beta.set(ranked[k].f.r, downsFlow(rank));
      i = j + 1;
    }
  }
  let bbar = 0;
  for (const b of beta.values()) bbar += b;
  bbar = beta.size ? bbar / beta.size : 0;
  let sumB = 0, sumW = 0;
  for (const f of funds) {
    const b = beta.get(f.r);
    const w = Math.max(0, DOWNS_LEVEL + 12 * ((b ?? bbar) - bbar));
    out.set(f.r, w);
    sumB += Math.max(0, f.built);
    sumW += Math.max(0, f.built) * w;
  }
  const norm = sumW > 0 ? sumB / sumW : 1;
  for (const [r, w] of out) out.set(r, sumW > 0 ? w * norm : 1);
  return out;
}
