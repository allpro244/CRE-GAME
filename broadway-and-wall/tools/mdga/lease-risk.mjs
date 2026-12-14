// MDGA instrument — WHAT IS SIGNED INCOME WORTH OVER HOPED-FOR INCOME?
//
// Today every reader (the street's bidders, propmarket.ts valueTo; the
// appraiser, value.ts holdingValue / leaseUpMark; the firms, plans.ts) prices
// a building's income at ONE required yield, whether it is a lease signed for
// nine years or a floor nobody has let. This measures, from the engine's own
// history, what a split-rate valuation would charge instead, and what it does
// to an empty building, an ordinary one and a fully let one.
//
// 1. THE RISK OF MARKET INCOME. Every month, per class, income a foot =
//    effective rent index x (1 - city vacancy). Its annual log change has a
//    standard deviation: what un-contracted income swings by in a year.
//    A signed lease does not move with that index for its term.
// 2. THE RISK OF THE CLOCK. Every month the market's months-to-let
//    (proforma.ts leaseUpMonthsOf) is the forecast a buyer reads. The probe
//    lets a block of empty space from that month at the hazard the REAL later
//    clocks give, and compares the realised mean time to let with the forecast.
// 3. THE PRICE. RISK_PRICE (value.ts, 0.4: NCREIF's Sharpe ratio, sourced
//    there) x volatility is the yield premium the engine already charges a
//    submarket's swing. Contract income is discounted at the speculative rate
//    less RISK_PRICE x sigma; the speculative rate is set so the ORDINARY
//    building (leases spread evenly over their term, the class's stabilised
//    occupancy) keeps exactly today's value: the cap index is struck on
//    ordinary buildings, and the premium must centre on them.
//
//   pnpm engine && node tools/mdga/lease-risk.mjs        SEED=7919 YEARS=20
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, "..", "..", "test", ".engine.mjs"));
const { loadCity } = await import(join(HERE, "..", "..", "test", "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 7919);
const YEARS = Number(process.env.YEARS ?? 20);
const K = ["office", "retail", "industrial", "multifamily"];
const RISK_PRICE = E.RISK_PRICE ?? 0.4;

let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const ser = Object.fromEntries(K.map((k) => [k, { inc: [], rent: [], clock: [], cap: [], vac: [] }]));
for (let m = 0; m < YEARS * 12; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  const e = g.econ;
  for (const k of K) {
    const rent = e.effRentIdx?.[k] ?? e.rentIdx?.[k] ?? 0, vac = e.cityVac?.[k] ?? 0;
    ser[k].rent.push(rent); ser[k].vac.push(vac); ser[k].inc.push(rent * (1 - vac));
    ser[k].clock.push(E.leaseUpMonthsOf(e, k, 0, 0, vac, false));
    ser[k].cap.push(e.capRate?.[k] ?? NaN);
  }
}
const sd = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1)); };
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const W = 24;   // skip the opening two years: the town is still settling

// realised time to let a block of space from month t, at hazard 1/clock(s) each later month
function realised(clock, t) {
  let left = 1, T = 0;
  for (let s = t; s < clock.length && left > 1e-3; s++) { const h = 1 / Math.max(1, clock[s]); T += left; left *= 1 - h; }
  return left > 1e-3 ? null : T;   // runs past the record: unknown
}

// ------------------------------------------------------------ the valuation model (annual, NOI at stabilised = 1)
// A building is: share `let` of its stabilised roll under leases with `yrs` years
// left (at market rent, to isolate risk from rent level), the rest empty and
// letting over the market's clock (mean Tl years, exponential). After a lease
// ends its space is market income for good. Growth g on market income; a
// lease's rent is fixed (the engine's bumps track growth roughly; set flat here
// so the contract leg is the safe one it is in life).
function value(b, ys, yc, g, H = 80) {
  let v = 0;
  for (let t = 1; t <= H; t++) {
    const G = Math.pow(1 + g, t - 1);
    // contract leg: each lease pays until it ends
    let contract = 0, market = 0;
    for (const l of b.leases) {
      const inT = Math.max(0, Math.min(1, l.yrs - (t - 1)));
      contract += l.w * inT;
      // after the lease, the space is market income (one clock of downtime on re-let)
      const after = 1 - inT;
      market += l.w * after * G * (1 - b.relet);
    }
    // the empty share lets over the clock
    const letBy = 1 - Math.exp(-t / Math.max(0.01, b.Tl));
    market += b.empty * letBy * G * (1 - b.relet);
    v += contract / Math.pow(1 + yc, t) + market / Math.pow(1 + ys, t);
  }
  return v;
}
function ordinary(occ, term) {
  // leases spread evenly over their term: n tranches, remaining 0..term
  const n = 12, leases = [];
  for (let i = 0; i < n; i++) leases.push({ w: occ / n, yrs: ((i + 0.5) / n) * term });
  return { leases, empty: 0, Tl: 1, relet: 0 };
}

console.log(`seed ${SEED}, ${YEARS} years, months ${W}+ (town size ${process.env.BW_SIZE ?? "default"})\n`);
console.log(`class        income swing/yr   rent swing/yr   clock: mean  realised/forecast  sd(log ratio)   cap`);
const res = {};
for (const k of K) {
  const s = ser[k];
  const dl = [], dr = [];
  for (let t = W + 12; t < s.inc.length; t++) {
    if (s.inc[t] > 0 && s.inc[t - 12] > 0) dl.push(Math.log(s.inc[t] / s.inc[t - 12]));
    if (s.rent[t] > 0 && s.rent[t - 12] > 0) dr.push(Math.log(s.rent[t] / s.rent[t - 12]));
  }
  const ratios = [];
  for (let t = W; t < s.clock.length; t++) { const r = realised(s.clock, t); if (r) ratios.push(Math.log(r / Math.max(1, s.clock[t]))); }
  res[k] = { sInc: sd(dl), sRent: sd(dr), clockM: mean(s.clock.slice(W)), rr: Math.exp(mean(ratios)), sClock: sd(ratios), cap: mean(s.cap.slice(W)) / 100, n: ratios.length };
  const r = res[k];
  console.log(`${k.padEnd(12)} ${(r.sInc * 100).toFixed(1).padStart(8)}%        ${(r.sRent * 100).toFixed(1).padStart(6)}%       ${r.clockM.toFixed(1).padStart(6)}m   ${r.rr.toFixed(2).padStart(6)}x            ${r.sClock.toFixed(2).padStart(5)}        ${(r.cap * 100).toFixed(2)}%`);
}

console.log(`\nVALUE under a split rate, as a share of today's single-rate value (same buildings, same cash flows)`);
console.log(`contract income at the speculative rate less RISK_PRICE (${RISK_PRICE}) x the income swing; speculative rate set so the ORDINARY building is unchanged`);
console.log(`class        prem pts   empty new bldg   ordinary   let 10y WALT   let 3y WALT  | empty: +clock risk  | LC on first fill (yrs of NOI)`);
for (const k of K) {
  const r = res[k];
  const g = 0.02, y0 = r.cap;   // capitalisation: value of stabilised NOI 1 = 1 / cap, growth g; required return y0 + g
  const R0 = y0 + g;
  const term = E.LEASE_TERM_M[k] / 12;
  const occ = 1;
  const prem = RISK_PRICE * r.sInc;
  // solve ys so the ordinary building keeps its single-rate value
  const ord = ordinary(occ, term);
  const v0ord = value(ord, R0, R0, g);
  let lo = R0, hi = R0 + 0.1;
  for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; (value(ord, mid, mid - prem, g) > v0ord ? (lo = mid) : (hi = mid)); }
  const ys = (lo + hi) / 2, yc = ys - prem;
  const Tl = r.clockM / 12;
  const empty = { leases: [], empty: occ, Tl, relet: 0 };
  const let10 = { leases: [{ w: occ, yrs: Math.min(10, term * 1.25) }], empty: 0, Tl, relet: 0 };
  const let10b = { leases: [{ w: occ, yrs: 10 }], empty: 0, Tl, relet: 0 };
  const let3 = { leases: [{ w: occ, yrs: 3 }], empty: 0, Tl, relet: 0 };
  const rat = (b) => value(b, ys, yc, g) / value(b, R0, R0, g);
  // the clock's own risk on an empty building: its lease-up income swings with
  // the realised time to let as well as the rent; charge RISK_PRICE x sd(clock)
  // on the speculative rate for the years of the lease-up (a first-cut: the
  // whole empty building at ys + RISK_PRICE x sd(log clock ratio) / sqrt(Tl))
  const ysE = ys + RISK_PRICE * r.sClock / Math.max(1, Math.sqrt(Math.max(1, Tl)));
  const ratE2 = value(empty, ysE, yc, g) / value(empty, R0, R0, g);
  const lcYrs = k === "multifamily" ? 0 : 0.06 * term;   // EXCLUSIVE_FEE x lease term, on face ~ NOI
  console.log(`${k.padEnd(12)} ${(prem * 100).toFixed(2).padStart(6)}   ${rat(empty).toFixed(3).padStart(12)}   ${rat(ord).toFixed(3).padStart(8)}   ${rat(k === "multifamily" ? let3 : let10b).toFixed(3).padStart(10)}   ${rat(let3).toFixed(3).padStart(10)}    | ${ratE2.toFixed(3).padStart(10)}       | ${lcYrs.toFixed(2)} (= ${(lcYrs * y0 * 100).toFixed(1)}% of value)`);
}
