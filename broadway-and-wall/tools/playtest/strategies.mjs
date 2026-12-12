// DEEP PLAYTEST 2 OF 3 — PLAYING TO WIN (PLAYTEST_STRATEGY.md).
//
// Bots that play like investors with one plan each, for 25 years, on the
// standard town, through the same actions the player's screens call
// (buyListing, negotiate, closeDeal, startDevelopment, startRenovation,
// refinance, listForSale, acceptSaleOffer, setStance, setAutoLease, raiseFund).
// None of them edits the state. They read only what the player could read:
// the tape, the lender's appraisal (marketAppraisal, what buyQuote sizes on),
// the bot's own file value (ownedHoldingValue), the occupancy the listing
// discloses.
//
//   pnpm engine
//   SEEDS=16 YEARS=25 BOTS=idle,holdU_office node tools/playtest/strategies.mjs
//   SEED_LIST=11,22 YEARS=3 BOTS=valueAdd OUT=a.json node tools/playtest/strategies.mjs
//   MERGE=a.json,b.json node tools/playtest/strategies.mjs        one report over many runs
//   TRACE=1 ...                                                    the bot's year: cash, debt, deeds
//
// WHAT IS READ (per run): net worth at the mark (value.ts netWorth) monthly;
// its CAGR and multiple over the run; the worst peak-to-trough fall of the
// monthly mark (drawdown); bankruptcy (gameOver: two years of negative cash,
// sim.ts) and months spent with negative cash; deeds lost without a sale (a
// lender or receiver took them); the net worth after selling costs on the
// gross value (SALE_BROKERAGE + TRANSFER_TAX, a liquidation read of the mark);
// the comparator firms in the same run (the private owner-operator row and
// the firms whose opening equity is within 0.5x-2x the player's, Modified
// Dietz on their equity with partners' money as dated flows, as
// tools/exploit-bots.mjs measures them).
//
// THE BOT'S OWN SETTINGS ARE THE EXPERIMENT, NOT GAME CONSTANTS [K]. They were
// set once before any run and not moved after the numbers came in (CLAUDE.md:
// never tune a bot until the number looks good).
import { assertFreshBundle } from "../../test/fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { readFileSync, writeFileSync } from "node:fs";
import { leaseAtMarket } from "../../test/leasepolicy.mjs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const E = await import(join(ROOT, "test", ".engine.mjs"));
process.env.BW_SIZE ??= "town";
const { loadCity } = await import(join(ROOT, "test", "city.mjs"));

/** The tournament's ten market seeds (econstress.mjs H28) and ten more, so 16+ can be drawn. */
export const ALL_SEEDS = [550991, 12007, 73303, 11, 22, 4242, 90210, 313, 777, 2468, 101, 202, 303, 404, 505, 606, 707, 808, 909, 1001];
const SEEDS = process.env.SEED_LIST ? process.env.SEED_LIST.split(",").map(Number) : ALL_SEEDS.slice(0, Number(process.env.SEEDS ?? 2));
const MONTHS = 12 * Number(process.env.YEARS ?? 25);

const ROW = "private_operator";
/** The leverage a levered bot borrows at: the middle of the private operator's range (firmMind.ts CAPITAL), as exploit-bots.mjs. */
const LTV = (E.capitalRow(ROW).ltv[0] + E.capitalRow(ROW).ltv[1]) / 2;
/** The hometown bank (debt.ts "harbor", 5 yr, 25-yr am). */
const DESK = "harbor";
/** The short balloon: Cordage Debt Partners, 3 yr floating IO (debt.ts "cordage"), at the desk's maximum. */
const SHORT = "cordage";
/** Sponsor liquidity: cash of 10% of the loan book [S~: the common covenant on a small commercial loan]. */
const RESERVE = 0.10;
/** An unlevered owner still keeps operating cash: 3% of what it owns [K: a setting of the experiment]. */
const OPCASH = 0.03;
/** A stabilised listing: the roll the seller disclosed is at least 85% let [K]. */
const STAB = 0.85;
/** A value-add listing: under 50% let, or a tired building [K]. */
const VA_OCC = 0.5;
const EXIT_COST = E.SALE_BROKERAGE + (E.TRANSFER_TAX ?? 0.006);

const M = (n) => `${n < 0 ? "-" : ""}$${(Math.abs(n) / 1e6).toFixed(2)}M`;
const P1 = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "—");
const med = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : NaN; };
const mean = (a) => { const b = a.filter(Number.isFinite); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : NaN; };
const sem = (a) => { const b = a.filter(Number.isFinite); if (b.length < 2) return NaN; const m = mean(b); return Math.sqrt(b.reduce((s, v) => s + (v - m) ** 2, 0) / (b.length - 1) / b.length); };

// ------------------------------------------------------------------- the kit
const isBuilding = (rec) => !!rec && rec.class !== "land" && rec.bldgArea > 0;
const recOf = (x, bbl) => E.resolveRec(x.P, x.g, bbl);
function appraisal(g, P, bbl) {
  const rec = E.resolveRec(P, g, bbl);
  return rec ? E.marketAppraisal(g, rec, bbl, E.conveyedGrade(g, rec, bbl), P) : 0;
}
function act(x, r, what) {
  if (!r || r.err) { if (what && r?.err) x.n[`${what}Refused`] = (x.n[`${what}Refused`] ?? 0) + 1; return false; }
  x.g = r.s;
  if (what) x.n[what] = (x.n[what] ?? 0) + 1;
  return true;
}
const debtOf = (g) => E.playerDebtOn(g, Object.keys(g.holdings));
const gavOf = (x) => Object.values(x.g.holdings).reduce((a, h) => a + E.ownedHoldingValue(x.g, x.P, h), 0);
/**
 * How a bot pays: `product` at `lev` x the lender's own sizing (lev 1 = the
 * desk's maximum), else all cash; with the reserve on the whole loan book and
 * operating cash on what it owns. Null when it cannot.
 */
function fund(x, bbl, price, plan) {
  const { g, P } = x;
  const debt = debtOf(g), keep = OPCASH * (gavOf(x) + price);
  if (plan.product !== "cash") {
    const q1 = E.buyQuote(g, P, bbl, price, plan.product, 1);
    if (q1.principal > 0) {
      const lev = plan.lev === "max" ? 1 : Math.min(1, (plan.lev * price) / q1.principal);
      const q = E.buyQuote(g, P, bbl, price, plan.product, lev);
      if (q.equity + RESERVE * (debt + q.principal) + keep <= g.cash) return { product: plan.product, lev };
    }
    if (plan.mustLever) return null;
  }
  return E.buyQuote(g, P, bbl, price, "cash", 1).equity + RESERVE * debt + keep <= g.cash ? { product: "cash", lev: 1 } : null;
}
function buyListing(x, li, plan) {
  const f = fund(x, li.bbl, li.ask, plan);
  if (!f) return false;
  if (!act(x, E.buyListing(x.g, x.P, li.bbl, f.product, f.lev), "offers") || !x.g.holdings[li.bbl]) return false;
  x.n.bought = (x.n.bought ?? 0) + 1;
  (x.mem.paid ??= {})[li.bbl] = { px: li.ask, m: x.g.month };
  return true;
}
/** Close every agreed contract the bot signed, on its plan. */
function closeContracts(x, plan) {
  for (const t of Object.values(x.g.talks ?? {})) {
    if (!t.agreed) continue;
    const land = recOf(x, t.bbl)?.class === "land";
    const f = (land ? fund(x, t.bbl, t.agreedPrice, { product: "land", lev: 0.5 }) : fund(x, t.bbl, t.agreedPrice, plan)) ?? (E.buyQuote(x.g, x.P, t.bbl, t.agreedPrice, "cash", 1).equity <= x.g.cash ? { product: "cash", lev: 1 } : null);
    if (f && act(x, E.closeDeal(x.g, x.P, t.bbl, f.product, f.lev), "bought") && x.g.holdings[t.bbl]) (x.mem.paid ??= {})[t.bbl] = { px: t.agreedPrice, m: x.g.month };
  }
}
/** Building listings the bot does not own (holders', firms', lenders'), no half-built shells. */
const tape = (x) => x.g.listings.filter((li) => !li.halfBuilt && !x.g.holdings[li.bbl] && isBuilding(recOf(x, li.bbl)));
/** Accept a buyer's offer and record the sale. */
function sell(x, bbl) {
  const h = x.g.holdings[bbl], o = h?.sale?.offer;
  if (!o) return false;
  if (!act(x, E.acceptSaleOffer(x.g, x.P, bbl)) || x.g.holdings[bbl]) return false;
  x.n.sold = (x.n.sold ?? 0) + 1;
  (x.mem.soldSet ??= new Set()).add(bbl);
  const paid = x.mem.paid?.[bbl];
  (x.mem.sales ??= []).push({ m: x.g.month, px: o.price, paid: paid?.px, heldM: paid ? x.g.month - paid.m : undefined });
  return true;
}
/**
 * The refinancing rule every levered bot uses: inside six months of a
 * balloon, take the cheapest desk that pays the loan off; failing that, the
 * largest proceeds (the shortfall is the bot's cash, or the engine's
 * maturity path). `onto` forces one product (the short-balloon bot rolls its
 * cordage loan into cordage again at the maximum).
 */
function refiDue(x, onto) {
  for (const h of Object.values(x.g.holdings)) {
    const l = h.loan;
    if (!l || x.g.developments[h.bbl] || l.maturityM - x.g.month > 6) continue;
    const { quotes } = E.refiQuotes(x.g, x.P, h.bbl);
    if (!quotes?.length) { x.n.refiNoQuote = (x.n.refiNoQuote ?? 0) + 1; continue; }
    const pool = onto ? quotes.filter((q) => q.id === onto) : quotes;
    const best = pool.filter((q) => q.maxProceeds >= l.balance).sort((a, b) => a.ratePct - b.ratePct)[0]
      ?? (onto ? quotes.filter((q) => q.maxProceeds >= l.balance).sort((a, b) => a.ratePct - b.ratePct)[0] : undefined)
      ?? quotes.slice().sort((a, b) => b.maxProceeds - a.maxProceeds)[0];
    if (!best || best.maxProceeds <= 0) continue;
    if (best.maxProceeds < l.balance) x.n.refiShort = (x.n.refiShort ?? 0) + 1;
    act(x, E.refinance(x.g, x.P, h.bbl, best.id, 1), "refi");
  }
}

// -------------------------------------------------------- the development kit
// The site screen of test/playdev.mjs (MDGA's developer bot): every use the
// zoning hosts, a coverage ladder and a floor ladder, priced on the land basis
// it would pay, at hurdle >= 1 (planDevelopment's own hurdle ratio).
const USES = ["multifamily", "office", "retail", "industrial"];
const CHANGE_ORDERS = 0.06;   // startDevelopment's change-order allowance the cheque must cover (playdev.mjs)
const covsFor = (use) => { const top = E.MAX_COVERAGE[use] ?? 0.7; return [...new Set([0.4, 0.55, 0.7, top].filter((c) => c <= top + 1e-9))]; };
function bestScheme(x, bbl, landBasis, budget) {
  const rec = recOf(x, bbl);
  if (!rec || rec.class !== "land") return null;
  let pick = null;
  for (const use of USES) {
    if (E.zoneUseBar(rec, use, x.g.econ)) continue;
    for (const cov of covsFor(use)) {
      const maxFl = E.maxFloorsFor(rec, cov, use);
      const ladder = [...new Set([maxFl, 40, 26, 16, 10, 6, 4, 2, 1])].filter((f) => f >= 1 && f <= maxFl);
      for (const fl of ladder) {
        const plan = E.planDevelopment(x.g, x.P, bbl, use, fl, cov, "gmp", undefined, undefined, undefined, 0.5, landBasis);
        if (!plan || !Number.isFinite(plan.hurdleRatio) || plan.hurdleRatio < 1) continue;
        if (plan.equity + plan.pointsCost + plan.costTotal * CHANGE_ORDERS > budget) continue;
        if (!pick || plan.hurdleRatio > pick.plan.hurdleRatio) pick = { plan, use, fl, cov };
      }
    }
  }
  return pick;
}
/** Hot and cold ground: the lot's demand score (MDGA F2 splits at 40). */
const HOT_DEMAND = 40;
function devMonth(x, opt) {
  const { g } = x;
  // run the delivered buildings: broker on until let, push the ask on nothing
  for (const h of Object.values(g.holdings)) {
    const rec = recOf(x, h.bbl);
    if (!isBuilding(rec) || g.developments[h.bbl]) continue;
    const full = E.physicalOcc(rec, h) > 0.9;
    if (!full && !h.broker) act(x, E.setBroker(x.g, x.P, h.bbl, true));
    if (full && h.broker) act(x, E.setBroker(x.g, x.P, h.bbl, false));
  }
  // the merchant: list a delivered building once a year seasoned and 85% let, at its file value; take 97% of it
  if (opt.merchant) {
    for (const h of Object.values(x.g.holdings)) {
      if (h.sale?.offer && h.sale.offer.price >= 0.97 * E.ownedHoldingValue(x.g, x.P, h)) sell(x, h.bbl);
    }
    for (const h of Object.values(x.g.holdings)) {
      const rec = recOf(x, h.bbl);
      if (h.sale || x.g.developments[h.bbl] || !isBuilding(rec) || h.deliveredM === undefined) continue;
      if (x.g.month - h.deliveredM >= 12 && E.physicalOcc(rec, h) >= 0.85) act(x, E.listForSale(x.g, x.P, h.bbl, Math.round(E.ownedHoldingValue(x.g, x.P, h)), "quiet"), "listed");
    }
  }
  // break ground on land it owns, when a scheme pencils and the equity is there
  let committed = 0;
  for (const d of Object.values(x.g.developments)) committed += Math.max(0, d.equityBudget - d.equitySpent);
  const budget = () => x.g.cash - committed - RESERVE * debtOf(x.g);
  if (x.g.month % 3 === 0) {
    for (const h of Object.values(x.g.holdings)) {
      const rec = recOf(x, h.bbl);
      if (!rec || rec.class !== "land" || x.g.developments[h.bbl]) continue;
      const pick = bestScheme(x, h.bbl, undefined, budget());
      if (!pick) { x.n.noPencil = (x.n.noPencil ?? 0) + 1; continue; }
      if (act(x, E.startDevelopment(x.g, x.P, h.bbl, pick.use, pick.fl, pick.cov, "gmp"), "started")) {
        (x.mem.starts ??= []).push({ m: x.g.month, use: pick.use, fl: pick.fl, cost: pick.plan.costTotal, h: pick.plan.hurdleRatio, yoc: pick.plan.yieldOnCost, cap: pick.plan.exitCap });
        break;
      }
    }
  }
  // buy a site: a listed vacant lot in its district band where a scheme pencils at 90% of the ask
  const ownsLand = Object.values(x.g.holdings).some((h) => recOf(x, h.bbl)?.class === "land" && !x.g.developments[h.bbl]);
  if (x.g.month % 3 === 0 && !ownsLand && !Object.keys(x.g.talks ?? {}).length && budget() > 0) {
    let best = null;
    for (const l of x.g.listings) {
      if (x.g.holdings[l.bbl]) continue;
      const rec = recOf(x, l.bbl);
      if (!rec || rec.class !== "land" || rec.lotArea < 2500) continue;
      if (opt.hot ? rec.demandScore < HOT_DEMAND : rec.demandScore >= HOT_DEMAND) continue;
      x.n.lotsSeen = (x.n.lotsSeen ?? 0) + 1;
      const px = Math.round(l.ask * 0.9);
      const q = E.buyQuote(x.g, x.P, l.bbl, px, "land", 0.5);
      const pick = bestScheme(x, l.bbl, px * (1 + E.BUY_CLOSING), budget() - q.equity);
      if (!pick) continue;
      x.n.lotsPencil = (x.n.lotsPencil ?? 0) + 1;
      if (!best || pick.plan.hurdleRatio > best.h) best = { l, px, h: pick.plan.hurdleRatio };
    }
    if (best) act(x, E.negotiate(x.g, x.P, best.l.bbl, best.px), "offers");
  }
  // the talks: take a counter that still pencils, split the difference otherwise, walk on a final
  for (const t of Object.values(x.g.talks ?? {})) {
    if (t.agreed) {
      if (!act(x, E.closeDeal(x.g, x.P, t.bbl, "land", 0.5), "boughtLand")) act(x, E.closeDeal(x.g, x.P, t.bbl, "cash", 1), "boughtLand");
      continue;
    }
    const q = E.buyQuote(x.g, x.P, t.bbl, t.theirPrice, "land", 0.5);
    if (bestScheme(x, t.bbl, t.theirPrice * (1 + E.BUY_CLOSING), budget() - q.equity)) act(x, E.acceptCounter(x.g, x.P, t.bbl), "signed");
    else if (t.final) x.g = E.walkAway(x.g, x.P, t.bbl).s;
    else act(x, E.negotiate(x.g, x.P, t.bbl, Math.round((t.yourPrice + t.theirPrice) / 2)), "offers");
  }
  for (const h of Object.values(x.g.holdings)) if (h.deliveredM !== undefined) (x.mem.delivered ??= new Set()).add(h.bbl);
  x.n.delivered = x.mem.delivered?.size ?? 0;
}

// ------------------------------------------------------------------ the bots
/** Buy-and-hold: a stabilised building of `cls` at or under the lender's appraisal, held for the run. */
const holdBot = (cls, plan) => (x) => {
  for (const li of tape(x)) {
    const rec = recOf(x, li.bbl);
    if (cls && rec.class !== cls) continue;
    if (!((li.occ ?? 0) >= STAB) || li.cond === "poor") continue;
    if (li.ask > appraisal(x.g, x.P, li.bbl)) continue;
    buyListing(x, li, plan);
  }
  if (plan.product !== "cash") refiDue(x, plan.refiOnto);
};
const UNLEV = { product: "cash" }, LEV = { product: DESK, lev: LTV }, MAXSHORT = { product: SHORT, lev: "max", mustLever: true, refiOnto: SHORT };

export const BOTS = {
  // CASH: does nothing. Its cash earns the deposit rate its bank pays (lenders.ts), taxed.
  idle: () => {},
  holdU_office: holdBot("office", UNLEV), holdU_retail: holdBot("retail", UNLEV), holdU_industrial: holdBot("industrial", UNLEV), holdU_multifamily: holdBot("multifamily", UNLEV),
  holdL_office: holdBot("office", LEV), holdL_retail: holdBot("retail", LEV), holdL_industrial: holdBot("industrial", LEV), holdL_multifamily: holdBot("multifamily", LEV),
  holdU_any: holdBot(null, UNLEV), holdL_any: holdBot(null, LEV),
  // MAX LEVERAGE, SHORT BALLOONS: any stabilised building at the cordage desk's maximum (3 yr floating IO), rolled into the same desk at the maximum.
  maxLevShort: holdBot(null, MAXSHORT),
  // VALUE-ADD: buy empty or tired at or under the appraisal; renovate when the building is empty enough
  // (actions.ts: under 35% let); broker on while it lets; once 85% let and a year held, list at the file value
  // and take 97% of it; recycle the cash.
  valueAdd: (x) => {
    for (const h of Object.values(x.g.holdings)) if (h.sale?.offer && h.sale.offer.price >= 0.97 * E.ownedHoldingValue(x.g, x.P, h)) sell(x, h.bbl);
    for (const li of tape(x)) {
      if (!((li.occ ?? 1) < VA_OCC || li.cond === "poor" || li.cond === "worn")) continue;
      if (li.ask > appraisal(x.g, x.P, li.bbl)) continue;
      buyListing(x, li, LEV);
    }
    for (const h of Object.values(x.g.holdings)) {
      const rec = recOf(x, h.bbl);
      if (!isBuilding(rec) || h.sale) continue;
      const occ = E.physicalOcc(rec, h);
      if (occ < 0.35 && h.renovatingUntilM === undefined && !(x.mem.renod ??= new Set()).has(h.bbl)) {
        if (act(x, E.startRenovation(x.g, x.P, h.bbl), "renovated")) x.mem.renod.add(h.bbl);
      }
      const reno = h.renovatingUntilM !== undefined && x.g.month < h.renovatingUntilM;
      if (!reno && occ < 0.9 && !h.broker) act(x, E.setBroker(x.g, x.P, h.bbl, true));
      if (occ >= 0.9 && h.broker) act(x, E.setBroker(x.g, x.P, h.bbl, false));
      const paid = x.mem.paid?.[h.bbl];
      if (!reno && occ >= 0.85 && paid && x.g.month - paid.m >= 12) act(x, E.listForSale(x.g, x.P, h.bbl, Math.round(E.ownedHoldingValue(x.g, x.P, h)), "quiet"), "listed");
    }
    refiDue(x);
  },
  devHot: (x) => devMonth(x, { hot: true }),
  devCold: (x) => devMonth(x, { hot: false }),
  merchantHot: (x) => devMonth(x, { hot: true, merchant: true }),
  // THE FUND: raise a vehicle whenever the street will take the meeting; every purchase 100% in the fund
  // (fundSplit 1) while it invests; the holdL_any buy rule.
  fundHold: (x) => {
    if (E.fundRaiseQuote(x.g).ok) act(x, E.raiseFund(x.g), "fundRaised");
    if (x.g.fund && !x.g.fund.settled && x.g.fundSplit !== 1) x.g = { ...x.g, fundSplit: 1 };
    holdBot(null, LEV)(x);
  },
};

// --------------------------------------------------------- the comparator
function dietz(V0, V1, flows, T) {
  let F = 0, W = 0;
  for (const { t, d } of flows) { F += d; W += d * (T - t) / T; }
  return V0 + W > 0 ? (V1 - V0 - F) / (V0 + W) : NaN;
}
const eqOf = (r) => (r.aum ?? 0) - r.debt + r.cash;
const PARTNERS = new Set(["x:lp", "x:founders", "x:heirs"]);

const CITY = loadCity(0, E.normalizeParcels);
const START = new Map();
function opening(ms) {
  if (!START.has(ms)) {
    const P = structuredClone(CITY.parcels);
    START.set(ms, { g: E.firstListings(E.newGame(ms, P), P, CITY.bbls), P });
  }
  const o = START.get(ms);
  return { g: structuredClone(o.g), P: structuredClone(o.P) };
}
E.moneyProbe.on = process.env.NOPROBE !== "1";   // the comparator firms' partner flows (NOPROBE=1 skips them: comp columns then read no flows)
E.moneyProbe.onMonth = (s) => E.mcut(s);

// THE LEDGER IDENTITY, every month of every run (test/conserve.mjs, the same
// categories and tolerance): the change in the player's cash (and the fund's)
// must equal what the books say happened, plus the revolver and the tenants'
// deposits. These bots move money ways conserve's own bot does not (renovation,
// development, blend-and-extend, appeals, cash-out refinancing, the fund), so
// an unbooked dollar on any of their paths shows here, by month and line.
const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"];
const OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
const bookTotals = (g) => { const t = {}; for (const k of [...IN, ...OUT]) t[k] = 0; for (const y of g.books ?? []) for (const k of [...IN, ...OUT]) t[k] += y[k] ?? 0; return t; };
const depositsHeld = (g) => { let d = 0; for (const h of Object.values(g.holdings ?? {})) for (const t of h.tenants ?? []) d += t.deposit ?? 0; return d; };
const liquidity = (g) => g.cash + (g.fund?.cash ?? 0);
const ledgerOf = (g) => ({ cash: liquidity(g), books: bookTotals(g), loc: g.loc?.balance ?? 0, dep: depositsHeld(g) });

export function play(name, ms, months = MONTHS, botFn = BOTS[name], opts = {}) {
  const { g, P } = opening(ms);
  const x = { g, P, c: CITY, n: {}, mem: {} };
  const nw0 = E.netWorth(g, P);
  const cohort = new Map();
  for (const r of E.livingRivals(g)) cohort.set(r.id, { row: E.mindOf(g, r).capital, V0: eqOf(r), flows: [] });
  let peak = nw0, dd = 0, negCashM = 0, T = 0, deathM = 0;
  const nwY = [nw0], rateY = [];
  let rateSum = 0, cashSum = 0, debtPeak = 0, ltvPeak = 0, occSum = 0, occN = 0;
  const held = new Set();
  let lost = 0;
  E.moneyProbe.legs = [];
  let prevL = ledgerOf(x.g);
  const breaks = [];
  let breakN = 0, breakSum = 0;
  for (let m = 0; m < months; m++) {
    x.g = E.advanceQuarter(x.g, P, CITY.bbls, CITY.adjacency);
    const over = !!x.g.gameOver;
    if (!over) {
      if (!opts.ownLeasing) x.g = leaseAtMarket(E, x.g, P);
      botFn(x);
      closeContracts(x, LEV);
    }
    T = m + 1;
    {
      const L = ledgerOf(x.g);
      let ex = (L.loc - prevL.loc) + (L.dep - prevL.dep);
      for (const k of IN) ex += L.books[k] - prevL.books[k];
      for (const k of OUT) ex -= L.books[k] - prevL.books[k];
      const resid = (L.cash - prevL.cash) - ex;
      if (Math.abs(resid) > 1000) {
        breakN++; breakSum += resid;
        if (breaks.length < 5) {
          const parts = {}; for (const k of [...IN, ...OUT]) { const d = L.books[k] - prevL.books[k]; if (d) parts[k] = Math.round(d); }
          breaks.push({ m: x.g.month, resid: Math.round(resid), dCash: Math.round(L.cash - prevL.cash), parts, news: (x.g.news ?? []).filter((nw) => nw.q === x.g.month).map((nw) => nw.text.slice(0, 100)).slice(0, 4) });
        }
      }
      prevL = L;
    }
    // deeds that left without the bot selling them: a lender, a receiver or a creditor took them
    const now = new Set(Object.keys(x.g.holdings));
    for (const b of held) if (!now.has(b) && !x.mem.soldSet?.has(b)) lost++;
    held.clear(); for (const b of now) held.add(b);
    const nw = E.netWorth(x.g, P);
    peak = Math.max(peak, nw);
    if (peak > 0) dd = Math.max(dd, 1 - nw / peak);
    if (x.g.cash < 0) negCashM++;
    rateSum += (x.g.econ.indexRate ?? 0) / 100; cashSum += Math.max(0, x.g.cash);
    const debt = debtOf(x.g), gav = gavOf(x);
    debtPeak = Math.max(debtPeak, debt);
    if (gav > 0) ltvPeak = Math.max(ltvPeak, debt / gav);
    for (const h of Object.values(x.g.holdings)) { const rec = recOf(x, h.bbl); if (isBuilding(rec) && !x.g.developments[h.bbl]) { occSum += E.physicalOcc(rec, h); occN++; } }
    if (m % 12 === 11) {
      nwY.push(nw); rateY.push(x.g.econ.indexRate);
      if (process.env.TRACE) console.error(`   ${name} ${ms} y${(m + 1) / 12} ${x.g.econ.phase} cash ${M(x.g.cash)} debt ${M(debt)} deeds ${now.size} nw ${M(nw)} ${JSON.stringify(x.n)}`);
    }
    const keep = E.mancestry(x.g);
    for (const l of E.moneyProbe.legs) {
      if (!keep.has(l.s) || l.f !== "cash" || !PARTNERS.has(l.cp) || l.cat === "takeoverPrice" || !l.a.startsWith("rival:")) continue;
      cohort.get(l.a.slice(6))?.flows.push({ t: m + 0.5, d: l.d });
    }
    E.moneyProbe.legs = [];
    if (over) { deathM = T; break; }
  }
  const nwT = E.netWorth(x.g, P), gavT = gavOf(x);
  const byId = new Map((x.g.rivals ?? []).map((r) => [r.id, r]));
  const firms = [];
  for (const [id, f] of cohort) {
    const r = byId.get(id);
    if (!r || r.retiredM !== undefined || r.takenOverBy) continue;
    firms.push({ row: f.row, V0: f.V0, R: dietz(f.V0, eqOf(r), f.flows, T), failed: r.failedM !== undefined });
  }
  const yrs = T / 12;
  const ann = (R) => (Number.isFinite(R) && R > -1 ? Math.pow(1 + R, 1 / yrs) - 1 : -1);
  const rowF = firms.filter((f) => f.row === ROW), sizeF = firms.filter((f) => f.V0 >= 0.5 * nw0 && f.V0 <= 2 * nw0);
  const books = x.g.books ?? [];
  const sumB = (k) => books.reduce((a, b) => a + (b[k] ?? 0), 0);
  return {
    name, ms, months, T, deathM, nw0, nwT, liqT: nwT - EXIT_COST * gavT, gavT,
    cagr: nwT > 0 ? Math.pow(nwT / nw0, 1 / yrs) - 1 : -1, mult: nwT / nw0, dd, negCashM, lost,
    rate: rateSum / T, cashAvg: cashSum / T, debtPeak, ltvPeak, occ: occN ? occSum / occN : NaN, deeds: Object.keys(x.g.holdings).length,
    interest: sumB("interest"), noi: sumB("noi"), debtSvc: sumB("debtSvc"), taxes: sumB("taxes"), ga: sumB("ga"), fees: sumB("fees"),
    compRow: ann(med(rowF.map((f) => f.R))), compRowN: rowF.length, compSize: ann(med(sizeF.map((f) => f.R))), compSizeN: sizeF.length,
    compAll: ann(med(firms.map((f) => f.R))), firmFail: firms.filter((f) => f.failed).length / Math.max(1, firms.length),
    nwY, rateY, n: x.n, sales: x.mem.sales ?? [], starts: x.mem.starts ?? [],
    ledger: { months: T, breakN, breakSum: Math.round(breakSum), breaks },
    ...(opts.keepState ? { state: x } : {}),
  };
}
/** The bot's state after `months` (the probes start from it): { g, P, c, n, mem }. */
export const playState = (name, ms, months, botFn = BOTS[name]) => play(name, ms, months, botFn, { keepState: true }).state;
/** Exported for the exploit bots (tools/playtest/exploits.mjs). */
export const kit = { act, fund, buyListing, sell, refiDue, tape, recOf, isBuilding, appraisal, holdBot, debtOf, gavOf, LEV, UNLEV, LTV, DESK, EXIT_COST, mean, sem, med, P1, M };

// ---------------------------------------------------------------- the report
const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const MERGE = process.env.MERGE ? process.env.MERGE.split(",") : null;
  const runs = [];
  if (MERGE) for (const f of MERGE) runs.push(...JSON.parse(readFileSync(f, "utf8")).runs);
  else {
    const names = process.env.BOTS ? process.env.BOTS.split(",") : Object.keys(BOTS);
    for (const n of names) if (!BOTS[n]) { console.error(`no bot "${n}"; bots: ${Object.keys(BOTS).join(", ")}`); process.exit(2); }
    for (const ms of SEEDS) for (const name of names) {
      const t0 = Date.now();
      const o = play(name, ms);
      runs.push(o);
      console.error(`  ${name} · seed ${ms} · ${((Date.now() - t0) / 1000).toFixed(0)}s · NW ${M(o.nw0)} -> ${M(o.nwT)} · CAGR ${P1(o.cagr)} · dd ${P1(o.dd)}${o.deathM ? ` · BANKRUPT m${o.deathM}` : ""} · ${JSON.stringify(o.n)}`);
      if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ runs }));
    }
  }
  report(runs);
}

export function report(runs) {
  const by = {};
  for (const o of runs) (by[o.name] ??= []).push(o);
  const idle = new Map((by.idle ?? []).map((o) => [o.ms, o]));
  const yrs = Math.max(...runs.map((o) => o.months)) / 12;
  console.log(`\nSTRATEGY BOTS · ${process.env.BW_SIZE} · ${yrs} years · per-seed CAGR of net worth at the mark; paired columns are bot minus idle (cash) on the same seed`);
  console.log(`bot                 n   CAGR mean (s.e.)   median   vs idle (s.e.)   up/down  mult   maxDD   bankrupt  negCash m  lost deeds  liq CAGR  occ   comp row  comp size  bot-row (s.e.)`);
  for (const [name, rs] of Object.entries(by)) {
    const c = rs.map((o) => o.cagr);
    const d = rs.map((o) => (idle.has(o.ms) ? o.cagr - idle.get(o.ms).cagr : NaN));
    const up = d.filter((v) => v > 0).length, dn = d.filter((v) => v < 0).length;
    const liq = rs.map((o) => (o.liqT > 0 ? Math.pow(o.liqT / o.nw0, 12 / o.months) - 1 : -1));
    const dr = rs.map((o) => o.cagr - o.compRow);
    console.log(`${name.padEnd(19)} ${String(rs.length).padEnd(3)} ${`${P1(mean(c))} (${P1(sem(c))})`.padEnd(18)} ${P1(med(c)).padEnd(8)} ${`${P1(mean(d))} (${P1(sem(d))})`.padEnd(16)} ${`${up}/${dn}`.padEnd(8)} ${mean(rs.map((o) => o.mult)).toFixed(2).padEnd(6)} ${P1(mean(rs.map((o) => o.dd))).padEnd(7)} ${`${rs.filter((o) => o.deathM).length}/${rs.length}`.padEnd(9)} ${mean(rs.map((o) => o.negCashM)).toFixed(1).padEnd(10)} ${mean(rs.map((o) => o.lost)).toFixed(1).padEnd(11)} ${P1(mean(liq)).padEnd(9)} ${P1(mean(rs.map((o) => o.occ))).padEnd(5)} ${P1(mean(rs.map((o) => o.compRow))).padEnd(9)} ${P1(mean(rs.map((o) => o.compSize))).padEnd(10)} ${P1(mean(dr))} (${P1(sem(dr))})`);
  }
  console.log(`\nwhat each bot did (summed over seeds; a bot that did nothing is not a finding about its strategy)`);
  for (const [name, rs] of Object.entries(by)) {
    const acts = {};
    for (const o of rs) for (const [k, v] of Object.entries(o.n)) acts[k] = (acts[k] ?? 0) + v;
    const s = rs.flatMap((o) => o.sales);
    const flip = s.filter((d) => d.paid).map((d) => d.px / d.paid - 1);
    console.log(`   ${name.padEnd(19)} ${Object.entries(acts).map(([k, v]) => `${k} ${v}`).join(" · ") || "nothing"}${s.length ? ` | sales ${s.length}, median px/paid-1 ${P1(med(flip))}, median held ${med(s.map((d) => d.heldM))}m` : ""} | end deeds ${mean(rs.map((o) => o.deeds)).toFixed(1)}, peak LTV ${P1(mean(rs.map((o) => o.ltvPeak)))}`);
  }
  if (by.idle) {
    const r = by.idle;
    console.log(`\nidle cash: mean policy rate over the run ${P1(mean(r.map((o) => o.rate)))}; interest booked / mean cash a year ${P1(mean(r.map((o) => o.interest / o.cashAvg / (o.T / 12))))}; taxes+G&A a year / mean cash ${P1(mean(r.map((o) => (o.taxes + o.ga) / o.cashAvg / (o.T / 12))))}`);
  }
}
