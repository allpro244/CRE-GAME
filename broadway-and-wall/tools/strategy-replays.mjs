// WHICH STRATEGIES PAY, over many seeds (FINDINGS_STRATEGIES.md). Report only: nothing here is part of the game.
//
//   OUT=<dir> node tools/strategy-replays.mjs                            the small town, ten seeds, every strategy, 20 years
//   OUT=<dir> SIZE=giant SEEDS=6 STRATS=idle,hold60 node tools/strategy-replays.mjs
//   JOBS=4 YEARS=20 ...                                                  runs side by side; a run already in OUT is skipped
//
// Each run writes one JSON file into OUT: net worth by year, every purchase, start, opening, loan and sale with the
// numbers the screens showed that day, and one row a month for each building held.
//
// THE BOTS USE THE PLAYER'S ACTIONS AND THE NUMBERS A SCREEN SHOWS: the for-sale list and Offer page (asking price,
// appraisal, disclosed NOI, rent roll, loan quotes), Building sites (asking price against residual, and the scheme), the
// Build desk (cost, profit, worth, equity), the bids list, the refinance desk. Never a seller's reserve or a bidder's
// limit, though the state holds both. They click faster than a person.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { rsEngine, typedDir, parsed, replacer } from "../test/rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";

// market seed / map seed. The first three are PLAYTEST_RICHES.md's.
export const PAIRS = [[12007, 7], [4242, 11], [31337, 23], [777, 31], [90210, 41], [5150, 53], [8088, 61], [1492, 71], [2718, 83], [6502, 97],
  [1717, 101], [9001, 113], [550991, 127], [7919, 131], [2024, 149], [86, 151]];
export const STRATS = {
  idle: {},
  // buy whatever earns money and is asked furthest under its appraisal, auto-lease on, hold
  hold0: { hold: { ltv: 0 } }, hold40: { hold: { ltv: 0.4 } }, hold60: { hold: { ltv: 0.6 } },
  // the plain holder with one switch on: each part replaced when it is due
  repair0: { hold: { ltv: 0, repair: true } },
  // a careful owner: income in hand, staggered leases and loans, a year of payments in cash
  care0: { hold: { ltv: 0, care: true, repair: true } },
  // the same careful buying and reserves, with no parts replaced
  pick0: { hold: { ltv: 0, care: true } },
  care40: { hold: { ltv: 0.4, care: true, repair: true } },
  // buy part-empty buildings on 70% debt, let them, take cash out, repeat
  refi: { hold: { ltv: 0.7, empty: true, cashOut: true } },
  sellOpen: { build: { exit: "open" } }, sellLet: { build: { exit: "let" } }, keep: { build: { exit: "keep", jobs: 3 } },
  // the same builder with no construction loan: what the margin is without the debt
  sellOpenCash: { build: { exit: "open", ltc: 0 } },
  lots: { lots: true },
  fund: { build: { exit: "open" }, fund: true },
};
const size = process.env.SIZE ?? "town", YEARS = Number(process.env.YEARS ?? 20), OPEN = 2_500_000;

if (process.env.REPLAY) { await play(JSON.parse(process.env.REPLAY)); process.exit(0); }
if (process.argv[1] === fileURLToPath(import.meta.url)) await parent();

async function parent() {
  const OUT = process.env.OUT;
  if (!OUT) throw Error("OUT=<dir> to save the runs in");
  mkdirSync(OUT, { recursive: true });
  typedDir();
  const pairs = PAIRS.slice(Number(process.env.FROM ?? 0), Number(process.env.FROM ?? 0) + Number(process.env.SEEDS ?? 10));
  const strats = (process.env.STRATS ?? Object.keys(STRATS).join(",")).split(",");
  const queue = [];
  for (const [econ, city] of pairs) for (const strat of strats) {
    if (!STRATS[strat]) throw Error(`no strategy ${strat}`);
    const file = join(OUT, `${size}-${econ}-${strat}.json.gz`);
    if (!existsSync(file)) queue.push({ econ, city, strat, size, file });
  }
  console.log(`${queue.length} runs of ${YEARS} years, ${size}`);
  await Promise.all(Array.from({ length: Number(process.env.JOBS ?? availableParallelism()) }, async () => {
    while (queue.length) {
      const run = queue.shift();
      const code = await new Promise((res) => spawn(process.execPath, ["--max-old-space-size=3500", fileURLToPath(import.meta.url)],
        { env: { ...process.env, REPLAY: JSON.stringify(run) }, stdio: ["ignore", "inherit", "inherit"] }).on("close", res));
      if (code) console.log(`${run.econ} ${run.strat}: exit ${code}`);
    }
  }));
}

async function play(run) {
  const t0 = Date.now(), cfg = STRATS[run.strat];
  const E = await rsEngine();
  const c = makeCity("somewhere", run.city, { size: run.size, density: "village", streets: "natural", parks: "medium" });
  const P = c.parcels, B = Object.keys(P), ADJ = c.adjacency;
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run.econ, P, OPEN, { v: 1, field: "standard", inherit: 0, home: "any", sandbox: false, rivalCapital: "medium" },
    { citySize: run.size, cityLots: B.length }), P, B);
  E.loadTown(P, ADJ);
  g.autoLeaseNew = true;                      // Leasing page: auto-lease every building bought from now on
  E.touched(g); E.hold(g);

  // An action crosses as the fields it changed (engine-rs iface_act), put into the state in place: Rust holds the same.
  const did = {}, no = {};
  const put = (o, p) => {
    const keep = new Set(p.keys);
    for (const k of Object.keys(o)) if (!keep.has(k)) delete o[k];
    Object.assign(o, p.set);
    for (const [k, q] of Object.entries(p.in ?? {})) put(o[k], q);
  };
  const act = (name, ...args) => {
    while (args.length && args.at(-1) === undefined) args.pop();
    E.hold(g);
    const got = E.rs.iface_act(name, JSON.stringify(args.map((x) => x === undefined ? null : x)));
    if (got.startsWith("error: ")) throw Error(`${name}: ${got.slice(0, 200)}`);
    const [head, ret, after] = got.split("\u0001");
    if (after) put(g, parsed(after));
    const r = { ...JSON.parse(head), ...(parsed(ret) ?? {}) };
    if (process.env.CHECK) { const a = JSON.stringify(g, replacer), b = JSON.stringify(parsed(E.rs.state_held()), replacer); if (a.length !== b.length) { const x = JSON.parse(a), y = JSON.parse(b); throw Error(`${name}: the state here is not the one Rust holds: ${Object.keys({ ...x, ...y }).filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]))}`); } }
    if (r.err) { const k = `${name}: ${String(r.err).replace(/[\d$,.]+/g, "#").slice(0, 70)}`; no[k] = (no[k] ?? 0) + 1; } else did[name] = (did[name] ?? 0) + 1;
    return r;
  };

  // ------------------------------------------------------------------ what the screens show
  const log = [], months = [], years = [];
  const note = (k, d) => log.push({ m: g.month, k, ...d });
  const rec = (b) => E.resolveRec(P, g, b);
  const own = () => Object.values(g.holdings);
  const built = (r) => !!r && r.class !== "land" && r.bldgArea > 0;
  const val = (h) => E.ownedHoldingValue(g, P, h);
  const occ = (h) => E.physicalOcc(rec(h.bbl), h);
  const mine = (h) => !g.developments[h.bbl];
  /** Years left on the leases, weighted by rent (the Offer page's WALT). */
  const walt0 = (ts) => ts.reduce((a, t) => a + t.sf * t.rentPsf * Math.max(0, t.endM - g.month) / 12, 0) / Math.max(1, ts.reduce((a, t) => a + t.sf * t.rentPsf, 0));
  const DESKS = ["harbor", "savings", "cordage", "alden"];
  const debtSvcMo = () => own().reduce((a, h) => a + (h.loan?.monthlyPmt ?? 0), 0);
  const committed = () => Object.values(g.developments).reduce((a, d) => a + Math.max(0, (d.equityBudget ?? 0) - (d.equitySpent ?? 0)), 0);
  const inFund = () => g.fund && !g.fund.settled;
  /** What the purse that would pay can spend now. */
  const purse = () => g.cash - committed() + (inFund() && g.month < g.fund.investEndM ? g.fund.cash + g.fund.uncalled : 0);

  /** The loan nearest `ltv` of the price among today's lenders: the cheapest of those that lend at least most of it. */
  const loanFor = (b, price, ltv) => {
    const cash = { desk: "cash", lev: 1, q: E.buyQuote(g, P, b, price, "cash", 1) };
    if (!(ltv > 0)) return cash;
    const got = DESKS.map((desk) => {
      const q1 = E.buyQuote(g, P, b, price, desk, 1);
      if (!(q1.principal > 0)) return null;
      const lev = Math.min(1, ltv * price / q1.principal);
      const q = lev < 1 ? E.buyQuote(g, P, b, price, desk, lev) : q1;
      return q.principal > 0 ? { desk, lev, q, share: q.principal / price } : null;
    }).filter(Boolean);
    const near = got.filter((x) => x.share >= ltv * 0.85).sort((a, b) => a.q.allInPct - b.q.allInPct)[0];
    return near ?? got.filter((x) => x.share >= ltv * 0.5).sort((a, b) => b.share - a.share)[0] ?? cash;
  };
  /** The Offer page's button: buy at the asking price. A seller who wants more says so, and the counter is taken up to 3% over. */
  const buy = (b, price, f, why, off) => {
    const r = off ? act("buyOffMarket", b, f.desk, f.lev) : act("buyListing", b, f.desk, f.lev);
    if (g.holdings[b]) { bought(b, price, f, why); return true; }
    if (!r.err && g.talks?.[b]) pend[b] = { price, f, why };
    return false;
  };
  const pend = {};
  const bought = (b, price, f, why) => { note("buy", { b, price, desk: f.desk, loan: Math.round(g.holdings[b].loan?.balance ?? 0), rate: g.holdings[b].loan?.ratePct, basis: g.holdings[b].costBasis, fundPart: g.holdings[b].fundShare ?? (g.holdings[b].fundOwned ? 1 : 0), ...why }); };
  const talks = () => {
    for (const [b, p] of Object.entries(pend)) {
      const t = g.talks?.[b];
      if (!t || g.holdings[b]) { delete pend[b]; continue; }
      if (!t.agreed && t.theirPrice <= p.price * 1.03) act("acceptCounter", b);
      const u = g.talks?.[b];
      if (u?.agreed) { act("closeDeal", b, p.f.desk, p.f.lev); if (g.holdings[b]) bought(b, u.agreedPrice, p.f, p.why); else if (g.talks?.[b]) act("walkAway", b); delete pend[b]; }
      else if (u) { act("walkAway", b); delete pend[b]; }
    }
  };

  // ------------------------------------------------------------------ selling: list, hear bids, take the best one
  const want = {};                            // bbl -> { why, ask share of value, floor(months on sale) }
  const sellAt = (h, why, over = 1) => {
    if (h.sale && h.sale.mode === "marketed") return;
    if (h.sale) { act("delist", h.bbl); h = g.holdings[h.bbl]; if (!h) return; }
    const v = val(h);
    act("listForSale", h.bbl, Math.max(1, Math.round(v * over)), "marketed");
    if (g.holdings[h.bbl]?.sale) want[h.bbl] = { why, over, since: want[h.bbl]?.since ?? g.month };
  };
  const close = (h, price, n) => {
    const v = val(h), w = want[h.bbl], r = rec(h.bbl), d = { b: h.bbl, price, value: Math.round(v), basis: Math.round(h.costBasis), occ: built(r) ? +occ(h).toFixed(2) : null, use: r.class, sf: r.bldgArea, bids: n,
      loan: Math.round(h.loan?.balance ?? 0), net: Math.round(E.sellerCashAtClose(g, P, h, price)), fundPart: h.fundShare ?? (h.fundOwned ? 1 : 0), deliveredM: h.deliveredM, boughtM: h.boughtM, why: w?.why, waited: w ? g.month - w.since : null };
    const r2 = act("acceptSaleOffer", h.bbl);
    if (!g.holdings[h.bbl]) { note("sell", d); delete want[h.bbl]; return true; }
    return !r2.err && false;
  };
  /** The least share of today's value taken: near it at first, less the longer nobody pays it. Forced sales take what there is. */
  const least = (h) => {
    const w = want[h.bbl]; if (!w) return Infinity;
    const t = g.month - w.since;
    if (w.why === "lot") return t < 18 ? 1.12 : t < 30 ? 1 : 0.85;
    if (w.why === "cash") return t < 3 ? 0.85 : 0.5;
    return t < 4 ? 0.92 : t < 8 ? 0.85 : t < 14 ? 0.78 : 0.65;
  };
  const sales = () => {
    for (const b of Object.keys(want)) {
      let h = g.holdings[b];
      if (!h) { delete want[b]; continue; }
      if (!h.sale) { const w = want[b]; sellAt(h, w.why, w.over); continue; }
      const floor = least(h) * val(h), pay = (px) => E.sellerCashAtClose(g, P, h, px) + Math.max(0, g.cash) >= 0;
      if (h.sale.offer) {
        const px = h.sale.offer.price;
        if (px >= floor * 0.97 && pay(px)) { if (close(h, px, h.sale.bids?.length ?? 1)) continue; }
        else act("declineSaleOffer", b);
        h = g.holdings[b]; if (!h?.sale) continue;
      }
      for (let tries = 0; tries < 4; tries++) {
        const live = (h.sale?.bids ?? []).map((x, i) => ({ ...x, i })).filter((x) => !x.dropped).sort((a, z) => z.price - a.price);
        if (!live.length || live[0].price < floor || !pay(live[0].price)) break;
        want[b].first ??= live[0].price;
        act("acceptBid", b, live[0].i, live[0].name);
        h = g.holdings[b];
        if (h?.sale?.offer) { if (h.sale.offer.price >= floor * 0.97) close(h, h.sale.offer.price, live.length); else act("declineSaleOffer", b); break; }
        if (!h?.sale) break;
      }
      h = g.holdings[b];
      // no bids after half a year: the ask follows the value down, 5% a step
      if (h?.sale && !h.sale.offer && !(h.sale.bids ?? []).some((x) => !x.dropped) && (g.month - want[b].since) % 6 === 5) { want[b].over = Math.max(0.8, want[b].over * 0.95); act("repriceListing", b, Math.max(1, Math.round(val(h) * want[b].over))); }
    }
  };

  // ------------------------------------------------------------------ running what is owned
  const care = cfg.hold?.care;
  // Auto-lease signs small leases and passes the owner the large ones (10,000 sf and a quarter of the building): the best
  // letter for the space is signed at 92% of today's ask, less in its last month, and only when the cash is there.
  const letters = () => {
    const due = g.lois.filter((l) => g.holdings[l.bbl] && E.loiNeedsPrincipal(g, l)).sort((a, z) => z.rentPsf * z.termM - a.rentPsf * a.termM);
    for (const l of due) {
      const h = g.holdings[l.bbl]; if (!h || !g.lois.some((x) => x.id === l.id)) continue;
      const r = rec(l.bbl); if (!built(r)) { act("respondLOI", l.id, l.kind === "prelease" ? "accept" : "pass", true); continue; }
      const ask = E.managedRentPsfYr(r, g.econ, h, l.use) * E.staleDiscount(h.darkMs), last = l.expiresM <= g.month + 1;
      if (l.rentPsf < ask * 0.92 && !l.countered && l.stage !== "countered" && !last) { act("respondLOI", l.id, "counter", true, { rentPsf: +(ask * 0.98).toFixed(2) }); continue; }
      if (l.rentPsf >= ask * (last ? 0.8 : 0.92)) { const x = act("respondLOI", l.id, "accept", true); if (!x.err) note("bigLease", { b: l.bbl, kind: l.kind, sf: l.sf, rent: +l.rentPsf.toFixed(2), ask: +ask.toFixed(2), termM: l.termM }); }
    }
  };
  const run1 = () => {
    letters();
    for (const h of own()) {
      const b = h.bbl, r = rec(b);
      if (!built(r) || !mine(h)) continue;
      const o = occ(h);
      if (o < 0.85 && !h.broker) act("setBroker", b, true); else if (o > 0.95 && g.holdings[b].broker) act("setBroker", b, false);
      if (!g.holdings[b].autoLease) act("setAutoLease", b, true);
      if (cfg.hold?.repair && !g.holdings[b].autoReplace) act("setOps", b, { autoReplace: true });
      if (care) for (const [i, t] of (g.holdings[b].tenants ?? []).entries()) if (t.endM - g.month === 18) { act("blendExtend", b, i); break; }
    }
    // a loan in its last year is refinanced with whoever covers it, cheapest first; short of that, paid down from spare cash, or the building goes on the market
    for (const h of own()) {
      if (!h.loan || !mine(h) || g.developments[h.bbl]) continue;
      const due = h.loan.maturityM - g.month, stable = built(rec(h.bbl)) && occ(h) > 0.85;
      const out = cfg.hold?.cashOut && stable && g.month - (lastRefi[h.bbl] ?? h.boughtM) >= 12;
      if (due > 12 && !out) continue;
      const { quotes, payoff, value } = E.refiQuotes(g, P, h.bbl);
      const ok = (quotes ?? []).filter((q) => q.available && q.maxProceeds > 0 && q.id !== "land");
      const aim = out ? Math.max(payoff, cfg.hold.ltv * value) : payoff;
      const fit = ok.filter((q) => q.maxProceeds >= aim * 1.02).sort((a, z) => a.allInPct - z.allInPct)[0] ?? (due <= 12 ? ok.filter((q) => q.maxProceeds + g.cash * 0.5 >= payoff * 1.02).sort((a, z) => z.maxProceeds - a.maxProceeds)[0] : null);
      if (fit && (due <= 12 || aim > payoff * 1.15)) {
        const x = act("refinance", h.bbl, fit.id, Math.min(1, aim * 1.03 / fit.maxProceeds));
        if (!x.err) { lastRefi[h.bbl] = g.month; note("refi", { b: h.bbl, desk: fit.id, payoff: Math.round(payoff), loan: Math.round(g.holdings[h.bbl]?.loan?.balance ?? 0), rate: fit.ratePct, value }); continue; }
      }
      if (due <= 5 && !want[h.bbl]) { note("noRefi", { b: h.bbl, payoff: Math.round(payoff), best: Math.round(Math.max(0, ...ok.map((q) => q.maxProceeds))), value, occ: +occ(h).toFixed(2) }); sellAt(g.holdings[h.bbl], "cash", 1); }
    }
    // short of cash: three months of the last half-year's losses in hand, or the weakest building is for sale
    const mo = (g.booksMonthly ?? []).slice(-6), burn = -mo.reduce((a, x) => a + x.noi + x.interest - x.debtSvc - x.leasing - x.capex - x.ga - x.taxes, 0) / Math.max(1, mo.length);
    if (g.cash < Math.max(20_000, 3 * burn) && !Object.values(want).some((w) => w.why === "cash")) {
      const h = own().filter((x) => mine(x) && !want[x.bbl] && E.sellerCashAtClose(g, P, x, val(x) * 0.85) > 0).sort((a, z) => (E.ownedHoldingNoiYr(g, P, a) - 12 * (a.loan?.monthlyPmt ?? 0)) / val(a) - (E.ownedHoldingNoiYr(g, P, z) - 12 * (z.loan?.monthlyPmt ?? 0)) / val(z))[0];
      if (h) { note("short", { b: h.bbl, cash: Math.round(g.cash), burn: Math.round(burn) }); sellAt(h, "cash", 1); }
    }
  };
  const lastRefi = {};

  // ------------------------------------------------------------------ buying buildings
  const buyBuildings = () => {
    const k = cfg.hold, spare = () => g.cash - (care ? 12 * debtSvcMo() + 0.05 * own().reduce((a, h) => a + val(h), 0) : 0);
    if (Object.keys(pend).length || spare() < 0.15 * OPEN) return;
    const seen = [];
    for (const l of g.listings) {
      const r = rec(l.bbl);
      if (!built(r) || l.halfBuilt || g.holdings[l.bbl] || l.earlyUntilM > g.month || l.ask > spare() / (1 - Math.max(0, k.ltv)) * 1.05) continue;
      const appr = E.marketAppraisal(g, r, l.bbl, l.cond ?? E.initialCondition(r), P);
      if (l.ask > appr) continue;
      const ip = E.inPlace(r, g, l.bbl, l.ask), h = ip.h, o = ip.occ;
      if (k.empty ? o > 0.8 || !(E.proFormaNOIYr(r, g.econ, h.condition, l.ask) > 0) : !(ip.noi > 0)) continue;
      const cap = (k.empty ? E.proFormaNOIYr(r, g.econ, h.condition, l.ask) : ip.noi) / l.ask;
      const walt = h.tenants.length ? walt0(h.tenants) : null, flats = r.class === "multifamily";
      const why = { cap: +(100 * cap).toFixed(2), noi: Math.round(ip.noi), appr: Math.round(appr), occ: +o.toFixed(2), walt: walt === null ? null : +walt.toFixed(1), use: r.class, sf: r.bldgArea, year: r.yearBuilt, cond: h.condition, condIdx: h.condIdx, tenants: h.tenants.length };
      if (care) {
        // no one building over 40% of what the firm is worth
        if (l.ask * (1 - k.ltv) > 0.4 * E.netWorth(g, P)) continue;
        const top = Math.max(0, ...h.tenants.map((t) => t.sf * t.rentPsf)) / Math.max(1, h.tenants.reduce((a, t) => a + t.sf * t.rentPsf, 0));
        if (o < 0.85 || h.condition === "obsolete" || h.condition === "worn" || (!flats && (walt < 3 || (top > 0.6 && walt < 5)))) continue;
        // no more than a third of the rent roll ending inside one year, once there are four buildings
        const roll = own().flatMap((x) => x.tenants).concat(h.tenants), all = roll.reduce((a, t) => a + t.sf * t.rentPsf, 0);
        if (own().length >= 4 && h.tenants.some((t) => roll.filter((u) => Math.abs(u.endM - t.endM) <= 6).reduce((a, u) => a + u.sf * u.rentPsf, 0) > all / 3)) continue;
      }
      seen.push({ l, cap, why });
    }
    seen.sort((a, z) => (care || k.empty) ? z.cap - a.cap : a.l.ask / a.why.appr - z.l.ask / z.why.appr);
    for (const { l, why } of seen.slice(0, 6)) {
      const f = loanFor(l.bbl, l.ask, k.ltv);
      if (care && f.desk !== "cash") {
        const pay = f.q.principal * (f.q.ratePct / 100 + 0.012);
        if (why.noi < 1.4 * pay) continue;
        if (own().some((h) => h.loan && Math.abs(h.loan.maturityM - (g.month + 60)) < 6)) { /* one lender term is 5 years: a second purchase waits half a year */ continue; }
      }
      const keep = care ? f.q.principal * 0.1 + l.ask * 0.1 : l.ask * 0.05 + 25_000;
      if (f.q.equity + keep > spare()) continue;
      buy(l.bbl, l.ask, f, why);
      return;
    }
  };

  // ------------------------------------------------------------------ building
  /** The best scheme the Build desk shows for a lot: the one it opens on and shorter ones, any use, that clears the desk's "worth building" line. */
  const scheme = (b, price, budget) => {
    const r = rec(b), lr = E.landRead(r, g.econ), s0 = lr.scheme;
    if (!s0) return null;
    const tried = new Set();
    let best = null;
    const opts = [];
    for (const s of [s0, ...(s0.all ?? []).filter((x) => x.scheme && x.psf > 0).map((x) => x.scheme && { use: x.use, ...x.scheme })])
      for (const fl of [s.floors, Math.ceil(s.floors / 2), 2, 1]) if (fl <= s.floors) opts.push({ use: s.use, fl, cov: s.coverage, product: s.product });
    for (const o of opts) {
      const key = o.use + o.fl + (o.product ?? ""); if (tried.has(key)) continue; tried.add(key);
      const custom = o.product ? { groundRetail: "auto", product: o.product } : { groundRetail: "auto" };
      const p0 = E.planDevelopment(g, P, b, o.use, o.fl, o.cov, "gmp", undefined, custom, undefined, 0.5, price);
      if (!p0) continue;
      const ltc = cfg.build.ltc !== undefined ? cfg.build.ltc * p0.ltcMax : undefined;
      const p = ltc === undefined ? p0 : E.planDevelopment(g, P, b, o.use, o.fl, o.cov, "gmp", ltc, custom, undefined, 0.5, price);
      if (!p || !(p.stabNoi > 0) || p.hurdleRatio < 1) continue;
      const need = E.devFundingNeed(p, 0).whole;
      if (need > budget) continue;
      const worth = p.stabNoi / (p.exitYield / 100), profit = worth - p.basisTotal - (p.leaseUpForgone ?? 0);
      if (!best || profit > best.profit) best = { ...o, custom, ltc, p, need, worth, profit };
    }
    return best;
  };
  const start = (b, budget, price) => {
    const s = scheme(b, undefined, budget);
    if (!s) return false;
    const r = act("startDevelopment", b, s.use, s.fl, s.cov, "gmp", s.ltc, s.custom, undefined, 0.5);
    if (!g.developments[b]) return false;
    const p = s.p, rr = rec(b), lr = E.landRead(rr, g.econ);
    note("start", { b, use: s.use, fl: s.fl, sf: p.sf, land: Math.round(g.holdings[b].costBasis), landPrice: price, cost: Math.round(p.costTotal), hard: Math.round(p.hardCost), soft: Math.round(p.softCost), leaseUp: Math.round(p.leaseUp), reserve: Math.round(p.interestReserve), basisAll: Math.round(p.basisTotal), forgone: Math.round(p.leaseUpForgone ?? 0),
      worth: Math.round(s.worth), profit: Math.round(s.profit), noi: Math.round(p.stabNoi), cap: +p.marketCap.toFixed(2), yoc: +p.yieldOnCost.toFixed(2), hurdle: +p.hurdleRatio.toFixed(2), equity: Math.round(p.equity), loan: Math.round(p.commitment), rate: p.ratePct, months: p.months, tau: p.leaseUpTauM, residual: Math.round((lr.builder ?? 0) * rr.lotArea), lot: rr.lotArea, idx: g.econ.costIndex });
    return !r.err;
  };
  const jobsMax = cfg.build?.jobs ?? (run.size === "giant" ? 16 : 8);
  const opened = new Set();
  const build = () => {
    const keep = () => 60_000 + 0.03 * Object.values(g.developments).reduce((a, d) => a + d.costTotal, 0);
    const jobs = () => Object.keys(g.developments).length;
    for (const h of own()) {
      const b = h.bbl, r = rec(b);
      if (built(r) && h.deliveredM !== undefined && !opened.has(b)) { opened.add(b); note("open", { b, value: Math.round(val(h)), basis: Math.round(h.costBasis), occ: +occ(h).toFixed(2), loan: Math.round(h.loan?.balance ?? 0), sf: r.bldgArea, use: r.class }); }
      if (built(r) && h.deliveredM !== undefined && !want[b]) {
        const age = g.month - h.deliveredM;
        if (cfg.build.exit === "open" || (cfg.build.exit === "let" && ((age >= 6 && occ(h) >= 0.85) || age >= 18))) sellAt(h, "built", 1);
      }
      // a lot in hand that no longer pays to build on goes back on the market after two years
      if (r.class === "land" && mine(h) && !want[b]) { if (jobs() < jobsMax) start(b, purse() - keep(), h.costBasis); if (!g.developments[b] && g.month - h.boughtM > 24) sellAt(g.holdings[b], "dead lot", 1); }
    }
    const open = own().filter((h) => mine(h) && rec(h.bbl).class === "land").length + Object.keys(pend).length;
    if (jobs() + open >= jobsMax || open >= 2) return;
    const tape = new Map(g.listings.map((l) => [l.bbl, l]));
    const cand = [];
    for (const l of g.listings) {
      const r = rec(l.bbl);
      if (!r || r.class !== "land" || l.halfBuilt || g.holdings[l.bbl] || l.earlyUntilM > g.month || !E.landPencils(r, g.econ, l.ask).pencils) continue;
      cand.push({ b: l.bbl, price: l.ask, k: (E.landRead(r, g.econ).builder * r.lotArea) / Math.max(1, l.ask) });
    }
    if (g.month % 3 === 0) for (const p of E.sitesThatPencil(g, P, 999).slice(0, 12)) if (!tape.has(p.bbl) && !g.holdings[p.bbl] && !g.approaches?.[p.bbl]) cand.push({ b: p.bbl, price: p.value, off: true, k: p.builderPsf * p.lotArea / Math.max(1, p.value) });
    let calls = 0, best = null;
    for (const x of cand.sort((a, z) => z.k - a.k).slice(0, 25)) {
      const budget = purse() - keep() - x.price * 1.03;
      if (budget <= 0) continue;
      const s = scheme(x.b, x.price * 1.02, budget);
      if (s && (!best || s.profit > best.s.profit)) best = { ...x, s };
    }
    if (!best) return;
    if (!best.off) { buy(best.b, best.price, { desk: "cash", lev: 1 }, { use: "land", appr: Math.round(E.marketAppraisal(g, rec(best.b), best.b, undefined, P)), ratio: +best.k.toFixed(2), plan: Math.round(best.s.profit) }); }
    else if (calls++ < 3) {
      act("approachOwner", best.b);
      const a = g.approaches?.[best.b];
      if (a?.ask && a.ask <= best.price * 1.5) { const s = scheme(best.b, a.ask * 1.02, purse() - keep() - a.ask * 1.03); if (s) buy(best.b, a.ask, { desk: "cash", lev: 1 }, { use: "land", off: true, appr: Math.round(best.price), ratio: +best.k.toFixed(2), plan: Math.round(s.profit) }, true); }
    }
    if (g.holdings[best.b] && jobs() < jobsMax) start(best.b, purse() - keep(), g.holdings[best.b].costBasis);
  };
  const buyLots = () => {
    for (const h of own()) if (rec(h.bbl).class === "land" && !want[h.bbl]) sellAt(h, "lot", 1.6);
    if (Object.keys(pend).length) return;
    let n = 0;
    for (const l of [...g.listings].sort((a, z) => z.ask - a.ask)) {   // the dearest it can pay for, up to a third of its cash each
      const r = rec(l.bbl);
      if (!r || r.class !== "land" || l.halfBuilt || g.holdings[l.bbl] || l.earlyUntilM > g.month || l.ask > g.cash / 3 || g.cash < 100_000) continue;
      const appr = E.marketAppraisal(g, r, l.bbl, undefined, P);
      if (l.ask > 1.1 * appr || l.ask < 3000) continue;
      buy(l.bbl, l.ask, { desk: "cash", lev: 1 }, { use: "land", appr: Math.round(appr) });
      if (++n >= 4) break;
    }
  };
  const fund = () => {
    if (!inFund() && !g.fundRaise && E.fundRaiseQuote(g).ok) { const q = E.fundRaiseQuote(g); const r = act("raiseFund"); if (!r.err) note("raise", { size: q.size, own: q.own }); }
    if (inFund() && g.fund.cash > 50_000 && g.month > g.fund.investEndM && !own().some((h) => (h.fundOwned || h.fundShare) && g.developments[h.bbl])) { const amt = Math.floor(g.fund.cash * 0.95); const r = act("distributeFund", amt); if (!r.err) note("payout", { amt }); }
  };

  // ------------------------------------------------------------------ twenty years
  let broke = null;
  const asked = {};   // TRACE: what the to-do list still asked for after the bot's month
  for (let m = 1; m <= YEARS * 12; m++) {
    g = E.advanceMonth(g, P, B, ADJ);
    if (g.gameOver) { broke = { m: g.month, kind: g.gameOver.kind, cause: g.gameOver.cause }; }
    if (!broke) {
      talks(); sales(); run1();
      if (cfg.fund) fund();
      if (cfg.build) build();
      if (cfg.hold) buyBuildings();
      if (cfg.lots) buyLots();
    }
    // TRACE=1: every lease letter, lease and rent on the buildings held, for taking one run apart (TRACE_TO: stop there)
    if (process.env.TRACE) for (const h of own()) { const r = rec(h.bbl); if (built(r)) note("trace", { b: h.bbl, ask: h.ask, mkt: +E.marketRentPsfYr(r, g.econ, h.condition, h.condIdx).toFixed(2), rents: h.tenants.map((t) => [t.name, t.sf, +t.rentPsf.toFixed(2), t.endM - g.month]), lois: g.lois.filter((l) => l.bbl === h.bbl).map((l) => [l.kind, l.sf, +l.rentPsf.toFixed(2), l.termM]), occ: +occ(h).toFixed(2), dark: h.darkMs, vac: +(g.econ.cityVac?.[r.class] ?? 0).toFixed(3), tours: h.tourLog?.slice(-3), flat: h.resRentPsf, value: Math.round(val(h)), due: E.partSchedule(g, r, h, 1).filter((x) => x.m <= g.month).map((x) => [x.part, Math.round(x.cost)]), cond: h.condIdx, st: E.operatingStatement(r, g.econ, h, g.month) }); }
    if (m >= Number(process.env.TRACE_TO ?? 1e9)) break;
    if (process.env.TRACE) for (const it of E.attentionItems(g, P)) { const k = String(it.title ?? it.label ?? it.text ?? it.head ?? JSON.stringify(it).slice(0, 80)).replace(/[$\d][\d,.KM%]*/g, "#").slice(0, 50); asked[k] = (asked[k] ?? 0) + 1; }
    const bm = g.booksMonthly?.at(-1);
    months.push({ m: g.month, cash: Math.round(g.cash), nw: Math.round(E.netWorth(g, P)), loc: Math.round(g.loc?.balance ?? 0), phase: g.econ.phase, idx: g.econ.baseRate ?? g.econ.rate, bm,
      h: own().map((h) => { const r = rec(h.bbl), b1 = built(r); return [h.bbl, r.class, Math.round(val(h)), b1 ? Math.round(E.ownedHoldingNoiYr(g, P, h)) : 0, b1 ? +occ(h).toFixed(2) : 0, Math.round(h.loan?.balance ?? 0), Math.round(h.loan?.monthlyPmt ?? 0), h.loan?.ratePct ?? 0, h.loan?.maturityM ?? 0, +(h.condIdx ?? 0).toFixed(2), Math.min(999, ...h.tenants.map((t) => t.endM - g.month)), g.developments[h.bbl] ? 1 : 0]; }) });
    if (m % 12 === 0 || broke) {
      const debt = own().reduce((a, h) => a + (h.loan?.balance ?? 0), 0) + (g.loc?.balance ?? 0) + Object.values(g.developments).reduce((a, d) => a + (d.loanDrawn ?? d.drawn ?? 0), 0);
      const vac = g.econ.cityVac, cs = g.econ.costIndex;
      years.push({ y: m / 12, nw: broke ? 0 : Math.round(E.netWorth(g, P)), cash: Math.round(g.cash), debt: Math.round(debt), n: own().length, jobs: Object.keys(g.developments).length, value: Math.round(own().reduce((a, h) => a + val(h), 0)), phase: g.econ.phase, vac, cost: cs });
    }
    if (broke) break;
  }
  const last = years.at(-1) ?? { nw: 0, cash: 0, debt: 0 };
  const res = { run: { ...run, file: undefined }, years: YEARS, broke, end: broke ? 0 : last.nw, cash: last.cash, debt: last.debt, did, no, log, yearly: years, months, pnl: g.pnl, asked, sec: Math.round((Date.now() - t0) / 1000) };
  writeFileSync(run.file + ".part", gzipSync(JSON.stringify(res)));
  renameSync(run.file + ".part", run.file);
  const M = (x) => `$${(x / 1e6).toFixed(2)}M`;
  console.log(`${run.size} ${run.econ}/${run.city} ${run.strat.padEnd(12)} ${broke ? `BANKRUPT m${broke.m}` : M(res.end)} cash ${M(last.cash)} debt ${M(last.debt)} bought ${log.filter((x) => x.k === "buy").length} built ${log.filter((x) => x.k === "open").length} sold ${log.filter((x) => x.k === "sell").length} (${res.sec}s)`);
}
