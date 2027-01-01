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
  // PLAIN: buy whatever earns money and is asked furthest under its appraisal, auto-lease on, hold
  hold0: { hold: { ltv: 0 } }, hold60: { hold: { ltv: 0.6 } },
  // CAREFUL: income in hand, sound buildings, staggered leases and loans, a year of payments in cash, parts replaced when due
  care0: { hold: { ltv: 0, care: true, repair: true } },
  care40: { hold: { ltv: 0.4, care: true, repair: true } },
  care60: { hold: { ltv: 0.6, care: true, repair: true } },
  // the careful owner who also bargains: a low first offer, up a step a month, and a best-and-final round when selling
  bargain40: { hold: { ltv: 0.4, care: true, repair: true }, bargain: true },
  // the careful owner in one district only
  district40: { hold: { ltv: 0.4, care: true, repair: true, district: true } },
  // TAKES WHAT IS OFFERED: the first building on the list it can pay for, at the ask, on the most the first lender gives
  taker: { hold: { ltv: 0.8, take: true } },
  // part-empty buildings, with the works the page says leave something, let, then kept or sold
  fix: { hold: { ltv: 0.4, empty: true, repair: true, fix: true } },
  fixSell: { hold: { ltv: 0.4, empty: true, repair: true, fix: true, sellLet: true } },
  // part-empty buildings on 70% debt, cash taken out once let, repeat
  refi: { hold: { ltv: 0.7, empty: true, cashOut: true } },
  // buildings asked 7% or more under their appraisal, back on the market the next month
  flip: { hold: { ltv: 0, under: 0.93, flip: true } },
  // only from sellers the list marks as forced or motivated: kept, or sold again at once
  forced40: { hold: { ltv: 0.4, repair: true, forced: true, reserve: true } },
  forcedFlip: { hold: { ltv: 0, forced: true, under: 0.93, flip: true } },
  // cash until a recession, careful buying in it, sold at the next peak
  crash: { hold: { ltv: 0.4, care: true, repair: true, crash: true } },
  sellOpen: { build: { exit: "open" } }, sellLet: { build: { exit: "let" } }, keep: { build: { exit: "keep", jobs: 3 } },
  sellOpenCash: { build: { exit: "open", ltc: 0 } },
  buildBargain: { build: { exit: "open" }, bargain: true },
  // builds the scheme the Build desk opens on, on the first lot listed that it can pay for, and takes the first fair bid
  buildTaker: { build: { exit: "open", take: true } },
  lots: { lots: true },
  fund: { build: { exit: "open" }, fund: true }, fundHold: { hold: { ltv: 0.4, care: true, repair: true }, fund: true }, fundIdle: { fund: true },
  // whole firms, bought at the board's price when that is under what they own; kept, or sold building by building
  takeover: { take: "keep", hold: { ltv: 0, never: true, repair: true } }, takeStrip: { take: "strip", hold: { ltv: 0, never: true } },
  // THE SAME CHOICES PLAYED WITH JUDGEMENT. A loan only where its rate is under what the building earns, a year of payments in cash.
  lever: { hold: { ltv: 0.5, pos: true, reserve: true } },
  // the same bids, and nothing but whole firms: the takeover plan played with judgement
  judgeOnly: { take: "judge", hold: { ltv: 0, never: true } },
  // the plain owner who bargains for every building
  bargain0: { hold: { ltv: 0 }, bargain: true },
  // cash until rents over cap rates are 10% under their best of five years, then buying as the plain owner does, and keeping
  crashIn: { hold: { ltv: 0, crash: "price" } },
  // a fund beside a firm that puts all its own money to work
  fundPlain: { hold: { ltv: 0 }, fund: true },
  // the plain owner who also bids for whole firms: what selling up would leave their owners, and a fifth off the buildings in a default
  judge: { take: "judge", hold: { ltv: 0 } },
  // private loans up to 70% of value and loans other lenders sell
  lender: { lend: true },
};
const size = process.env.SIZE ?? "town", YEARS = Number(process.env.YEARS ?? 20), OPEN = Number(process.env.START ?? 2.5) * 1e6;   // the setup page offers $1M to $20M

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
    const file = join(OUT, `${size}-${econ}-${strat}-${OPEN / 1e6}.json.gz`);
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

/** A firm's own money: its book at the mark, less its debt, plus its cash. */
function eqOf(r) { return (r.aum ?? 0) - r.debt + r.cash; }

async function play(run) {
  const t0 = Date.now(), cfg = STRATS[run.strat];
  const E = await rsEngine();
  globalThis.__bwSmall = false;   // (a native build of the engine reads it: the state without its household register)
  const c = makeCity("somewhere", run.city, { size: run.size, density: "village", streets: "natural", parks: "medium" });
  const P = c.parcels, B = Object.keys(P), ADJ = c.adjacency;
  E.normalizeParcels(P);
  let g = E.firstListings(E.newGame(run.econ, P, OPEN, { v: 1, field: "standard", inherit: 0, home: "any", sandbox: false, rivalCapital: "medium" },
    { citySize: run.size, cityLots: B.length }), P, B);
  E.loadTown(P, ADJ);
  g.autoLeaseNew = true;                      // Leasing page: auto-lease every building bought from now on
  E.touched(g); E.hold(g);
  globalThis.__bwSmall = !process.env.CHECK;

  // An action crosses as the fields it changed (engine-rs iface_act), put into the state in place: Rust holds the same.
  const did = {}, no = {}, acts = {}, jumps = [];
  const QUIET = new Set(["respondLOI", "setBroker", "setAutoLease", "setOps", "repriceListing", "delist", "declineSaleOffer", "blendExtend"]);
  // (a list as stretches of the old one and new records, a book as what went and what changed: runtime.ts `parted`)
  const parted = (old, p) => {
    if ("list" in p) return p.list.flatMap((x) => "put" in x ? x.put : old.slice(x[0], x[1]));
    if ("map" in p) { const n = { ...old }; for (const k of p.map.drop) delete n[k]; return Object.assign(n, p.map.set); }
    const n = { ...old, next: p.next }; for (const [k, q] of Object.entries(p.of)) n[k] = parted(old[k], q); return n;
  };
  const put = (o, p) => {
    const keep = new Set(p.keys);
    for (const k of Object.keys(o)) if (!keep.has(k)) delete o[k];
    Object.assign(o, p.set);
    for (const [k, q] of Object.entries(p.part ?? {})) o[k] = parted(o[k], q);
    for (const [k, q] of Object.entries(p.in ?? {})) put(o[k], q);
  };
  const act = (name, ...args) => {
    while (args.length && args.at(-1) === undefined) args.pop();
    E.hold(g);
    const watch = !QUIET.has(name), nw0 = watch ? E.netWorth(g, P) : 0, cash0 = g.cash;
    const got = E.rs.iface_act(name, JSON.stringify(args.map((x) => x === undefined ? null : x)));
    if (got.startsWith("error: ")) throw Error(`${name}: ${got.slice(0, 200)}`);
    const [head, ret, after] = got.split("\u0001");
    if (after) put(g, parsed(after));
    const r = { ...JSON.parse(head), ...(parsed(ret) ?? {}) };
    if (process.env.CHECK) { const a = JSON.stringify(g, replacer), b = JSON.stringify(parsed(E.rs.state_held()), replacer); if (a.length !== b.length) { const x = JSON.parse(a), y = JSON.parse(b); throw Error(`${name}: the state here is not the one Rust holds: ${Object.keys({ ...x, ...y }).filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]))}`); } }
    if (r.err) { const k = `${name}: ${String(r.err).replace(/[\d$,.]+/g, "#").slice(0, 70)}`; no[k] = (no[k] ?? 0) + 1; } else {
      did[name] = (did[name] ?? 0) + 1;
      // what one click did to net worth: money from nothing would show here
      if (watch) { const d = E.netWorth(g, P) - nw0, t = (acts[name] ??= { n: 0, up: 0, down: 0 }); t.n++; if (d > 0) t.up += d; else t.down += d; if (d > 0.03 * Math.max(1e6, nw0)) jumps.push({ m: g.month, name, a: args.slice(0, 2), d: Math.round(d), nw: Math.round(nw0), cash: Math.round(g.cash - cash0) }); }
    }
    return r;
  };

  // ------------------------------------------------------------------ what the screens show
  const log = [], months = [], years = [];
  const note = (k, d) => log.push({ m: g.month, k, ...d });
  const rec = (b) => E.resolveRec(P, g, b);
  const own = () => Object.values(g.holdings);
  const built = (r) => !!r && r.class !== "land" && r.bldgArea > 0;
  const now = (h) => g.holdings[h.bbl] ?? h;   // (an action replaces the records it changes: read today's, never one picked up before it)
  const val = (h) => E.ownedHoldingValue(g, P, now(h));
  const occ = (h) => E.physicalOcc(rec(h.bbl), now(h));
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
    if (cfg.bargain && !off) {
      const bid = Math.round(price * 0.88), r = act("negotiate", b, bid);
      if (g.talks?.[b]?.agreed) return seal(b, f, why, price);
      if (!r.err && g.talks?.[b]) pend[b] = { price, f, why, bid, since: g.month };
      return false;
    }
    const r = off ? act("buyOffMarket", b, f.desk, f.lev) : act("buyListing", b, f.desk, f.lev);
    if (g.holdings[b]) { bought(b, price, f, why); return true; }
    if (!r.err && g.talks?.[b]) pend[b] = { price, f, why };
    return false;
  };
  const pend = {};
  const bought = (b, price, f, why) => { note("buy", { b, price, desk: f.desk, loan: Math.round(g.holdings[b].loan?.balance ?? 0), rate: g.holdings[b].loan?.ratePct, basis: g.holdings[b].costBasis, fundPart: g.holdings[b].fundShare ?? (g.holdings[b].fundOwned ? 1 : 0), ...why }); };
  const seal = (b, f, why, price) => { act("closeDeal", b, f.desk, f.lev); const u = g.talks?.[b]; if (g.holdings[b]) { bought(b, u?.agreedPrice ?? price, f, { ...why, asked: price }); return true; } if (u) act("walkAway", b); return false; };
  const talks = () => {
    for (const [b, p] of Object.entries(pend)) {
      const t = g.talks?.[b];
      if (!t || g.holdings[b]) { delete pend[b]; continue; }
      if (p.bid) {
        // up a step a month toward their price; taken when they are close, or have said their last word, or after five months
        if (!t.agreed) {
          if (t.theirPrice <= p.price * 1.02 && (t.final || t.theirPrice <= p.bid * 1.03 || g.month - p.since >= 5)) act("acceptCounter", b);
          else if (g.month - p.since >= 5) { act("walkAway", b); delete pend[b]; continue; }
          else { p.bid = Math.round((p.bid + Math.min(t.theirPrice, p.price)) / 2); act("negotiate", b, p.bid); }
        }
        const u = g.talks?.[b];
        if (u?.agreed) { const px = u.agreedPrice; act("closeDeal", b, p.f.desk, p.f.lev); if (g.holdings[b]) bought(b, px, p.f, { ...p.why, asked: p.price }); else if (g.talks?.[b]) act("walkAway", b); delete pend[b]; }
        continue;
      }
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
      loan: Math.round(h.loan?.balance ?? 0), net: Math.round(E.sellerCashAtClose(g, P, now(h), price)), fundPart: h.fundShare ?? (h.fundOwned ? 1 : 0), deliveredM: h.deliveredM, boughtM: h.boughtM, why: w?.why, waited: w ? g.month - w.since : null };
    const nw0 = E.netWorth(g, P), r2 = act("acceptSaleOffer", h.bbl);
    // (signed is sold: it closes on its own month)
    if (!g.holdings[h.bbl] || g.holdings[h.bbl].sale?.offer?.contract) { note("sell", { ...d, nwChange: Math.round(E.netWorth(g, P) - nw0) }); delete want[h.bbl]; return true; }
    return !r2.err && false;
  };
  /** The least share of today's value taken: near it at first, less the longer nobody pays it. Forced sales take what there is. */
  const least = (h) => {
    const w = want[h.bbl]; if (!w) return Infinity;
    const t = g.month - w.since;
    if (w.why === "lot") return t < 18 ? 1.12 : t < 30 ? 1 : 0.85;
    if (w.why === "flip") return t < 9 ? 1 : t < 18 ? 0.93 : 0.8;
    if (cfg.build?.take || cfg.hold?.take) return 0.85;
    if (w.why === "cash") return t < 3 ? 0.85 : 0.5;
    return t < 4 ? 0.92 : t < 8 ? 0.85 : t < 14 ? 0.78 : 0.65;
  };
  const sales = () => {
    for (const b of Object.keys(want)) {
      let h = g.holdings[b];
      if (!h) { delete want[b]; continue; }
      if (!h.sale) { const w = want[b]; sellAt(h, w.why, w.over); continue; }
      const floor = least(h) * val(h), pay = (px) => E.sellerCashAtClose(g, P, now(h), px) + Math.max(0, g.cash) >= 0;
      if (h.sale.offer) {
        const px = h.sale.offer.price;
        if (px >= floor * 0.97 && pay(px)) { if (close(h, px, h.sale.bids?.length ?? 1)) continue; }
        else act("declineSaleOffer", b);
        h = g.holdings[b]; if (!h?.sale) continue;
      }
      if (cfg.bargain && !want[b].bf && (h.sale.bids ?? []).filter((x) => !x.dropped).length >= 2) { want[b].bf = true; act("bestAndFinal", b); h = g.holdings[b]; }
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
  const looked = new Set();
  /** What the page says works leave once paid for: each part, and a full renovation where it may start. The best of them. */
  const PART = { systems: "mech", facade: "facade", lobby: "lobby", roof: "roof" };
  const bestWork = (b, r, h) => {
    const jobs = Object.keys(PART).map((id) => ({ id, left: E.programEffect(g, r, h, { id, part: PART[id] }).left, cost: E.programCost(r, g, { id, part: PART[id] }) }));
    const f = h.condition === "good" || (r.class !== "multifamily" && occ(h) > 0.35) ? null : E.renovationFunding(r, g);
    if (f) jobs.push({ id: "full", left: f.left, cost: f.total });
    return jobs.filter((x) => x.left > 0 && x.cost < g.cash * 0.7).sort((x, y) => y.left - x.left)[0];
  };
  const run1 = () => {
    letters();
    for (const h of own()) {
      const b = h.bbl, r = rec(b);
      if (!built(r) || !mine(h)) continue;
      const o = occ(h);
      if (o < 0.85 && !h.broker) act("setBroker", b, true); else if (o > 0.95 && g.holdings[b].broker) act("setBroker", b, false);
      if (!g.holdings[b].autoLease) act("setAutoLease", b, true);
      if (cfg.hold?.fix && !want[b] && !h.program && h.renovatingUntilM === undefined && g.month % 3 === 0) {
        const x = bestWork(b, r, h); if (!looked.has(b)) { looked.add(b); note("fixLook", { b, gain: Math.round(x?.left ?? 0), value: Math.round(val(h)), occ: +o.toFixed(2), cond: h.condition }); }
        if (x && (x.id === "full" ? act("startRenovation", b) : act("startProgram", b, x.id)).err === undefined) { note("reno", { b, id: x.id, gain: Math.round(x.left), cost: Math.round(x.cost) }); if (x.id === "full") continue; }
      }
      if (cfg.hold?.sellLet && o >= 0.9 && g.month - h.boughtM >= 12 && !want[b]) sellAt(g.holdings[b], "built", 1.03);
      if (cfg.hold?.flip && !want[b]) sellAt(g.holdings[b], "flip", 1.06);
      if (cfg.hold?.crash === true && g.econ.phase === "peak" && g.month - h.boughtM >= 24 && !want[b]) sellAt(g.holdings[b], "built", 1.03);
      if (!g.holdings[b]) continue;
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
      const h = own().filter((x) => mine(x) && !want[x.bbl] && E.sellerCashAtClose(g, P, now(x), val(x) * 0.85) > 0).sort((a, z) => (E.ownedHoldingNoiYr(g, P, now(a)) - 12 * (a.loan?.monthlyPmt ?? 0)) / val(a) - (E.ownedHoldingNoiYr(g, P, now(z)) - 12 * (z.loan?.monthlyPmt ?? 0)) / val(z))[0];
      if (h) { note("short", { b: h.bbl, cash: Math.round(g.cash), burn: Math.round(burn) }); sellAt(h, "cash", 1); }
    }
  };
  const lastRefi = {};

  // ------------------------------------------------------------------ buying buildings
  let home = null;
  const FORCED = new Set(["deleverage", "receiver", "fund-life", "maturity"]);   // MarketPage.tsx underPressure: the Distressed tab
  const buyBuildings = () => {
    const k = cfg.hold, spare = () => (cfg.fund ? purse() : g.cash) - (care || k.reserve ? 12 * debtSvcMo() + 0.05 * own().reduce((a, h) => a + val(h), 0) : 0);
    if (Object.keys(pend).length || spare() < 0.15 * OPEN) return;
    if (k.never || (k.crash === "price" ? !fell : k.crash && !["recession", "depression"].includes(g.econ.phase))) return;
    if (k.take) {
      for (const l of g.listings) {
        const r = rec(l.bbl);
        if (!built(r) || l.halfBuilt || g.holdings[l.bbl] || l.earlyUntilM > g.month) continue;
        const f = loanFor(l.bbl, l.ask, 0.8);
        if (f.q.equity + 25_000 > g.cash) continue;
        buy(l.bbl, l.ask, f, { appr: Math.round(E.marketAppraisal(g, r, l.bbl, l.cond ?? E.initialCondition(r), P)), use: r.class });
        return;
      }
      return;
    }
    if (k.district && !home) { const n = {}; for (const b of B) { const r = P[b]; if (built(r)) n[r.districtName] = (n[r.districtName] ?? 0) + r.bldgArea; } home = Object.entries(n).sort((a, z) => z[1] - a[1])[0][0]; note("home", { home }); }
    const seen = [];
    for (const l of g.listings) {
      const r = rec(l.bbl);
      if (!built(r) || l.halfBuilt || g.holdings[l.bbl] || l.earlyUntilM > g.month || l.ask > spare() / (1 - Math.max(0, k.ltv)) * 1.05) continue;
      const appr = E.marketAppraisal(g, r, l.bbl, l.cond ?? E.initialCondition(r), P);
      if (l.ask > appr * (k.under ?? 1)) continue;
      if (k.forced && !(l.distress || FORCED.has(l.reason))) continue;
      if (k.district && r.districtName !== home) continue;
      const ip = E.inPlace(r, g, l.bbl, l.ask), h = ip.h, o = ip.occ;
      if (k.empty ? o > 0.8 || !(E.proFormaNOIYr(r, g.econ, h.condition, l.ask) > 0) : !(ip.noi > 0)) continue;
      const cap = (k.empty ? E.proFormaNOIYr(r, g.econ, h.condition, l.ask) : ip.noi) / l.ask;
      const walt = h.tenants.length ? walt0(h.tenants) : null, flats = r.class === "multifamily";
      const why = { cap: +(100 * cap).toFixed(2), noi: Math.round(ip.noi), appr: Math.round(appr), occ: +o.toFixed(2), walt: walt === null ? null : +walt.toFixed(1), use: r.class, sf: r.bldgArea, year: r.yearBuilt, cond: h.condition, condIdx: h.condIdx, tenants: h.tenants.length, reason: l.reason, distress: l.distress || undefined, phase: g.econ.phase };
      if (care) {
        // no one building over 40% of what the firm is worth, once it owns one (with the least money no first building would pass)
        if (l.ask * (1 - k.ltv) > (own().length ? 0.4 : 0.8) * E.netWorth(g, P)) continue;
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
      let f = loanFor(l.bbl, l.ask, k.ltv);
      if (k.pos && f.desk !== "cash" && !(f.q.ratePct < why.cap)) f = loanFor(l.bbl, l.ask, 0);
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

  // rent over cap rate against its five-year high, as the Markets page has it (Today.tsx offHigh), the middle of the four uses
  let fell = false;
  const prices = () => {
    const e = g.econ, off = ["office", "retail", "multifamily", "industrial"].map((k) => {
      const h = (e.history ?? []).slice(-60).map((x) => (x.effRent?.[k] ?? x.rent?.[k] ?? NaN) / (x.cap?.[k] ?? NaN)).filter((v) => v > 0);
      return h.length < 13 ? 0 : Math.min(0, (e.effRentIdx?.[k] ?? e.rentIdx[k]) / e.capRate[k] / Math.max(...h) - 1);
    }).sort((x, y) => x - y);
    fell = (off[1] + off[2]) / 2 <= -0.1;
    if (fell !== was) { was = fell; note("prices", { fell, off: off.map((x) => +x.toFixed(2)) }); }
  };
  let was = false;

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
    if (cfg.build.take) opts.length = 1;
    for (const o of opts) {
      const key = o.use + o.fl + (o.product ?? ""); if (tried.has(key)) continue; tried.add(key);
      const custom = o.product ? { groundRetail: "auto", product: o.product } : { groundRetail: "auto" };
      const p0 = E.planDevelopment(g, P, b, o.use, o.fl, o.cov, "gmp", undefined, custom, undefined, 0.5, price);
      if (!p0) continue;
      const ltc = cfg.build.ltc !== undefined ? cfg.build.ltc * p0.ltcMax : undefined;
      const p = ltc === undefined ? p0 : E.planDevelopment(g, P, b, o.use, o.fl, o.cov, "gmp", ltc, custom, undefined, 0.5, price);
      if (!p || !(p.stabNoi > 0) || p.hurdleRatio < 1 && !cfg.build.take) continue;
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
  const jobsMax = cfg.build?.jobs ?? (run.size === "giant" || run.size === "world" ? 16 : 8);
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
    if (cfg.build.take) {
      for (const l of g.listings) {
        const r = rec(l.bbl); if (!r || r.class !== "land" || l.halfBuilt || g.holdings[l.bbl] || l.earlyUntilM > g.month || l.ask > g.cash * 0.6) continue;
        const s = scheme(l.bbl, l.ask * 1.02, purse() - keep() - l.ask * 1.03); if (!s) continue;
        buy(l.bbl, l.ask, { desk: "cash", lev: 1 }, { use: "land", plan: Math.round(s.profit) });
        if (g.holdings[l.bbl]) start(l.bbl, purse() - keep(), g.holdings[l.bbl].costBasis);
        return;
      }
      return;
    }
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
    if (!inFund() && !g.fundRaise && E.fundRaiseQuote(g).ok) { const q0 = E.fundRaiseQuote(g), q = E.fundRaiseQuote(g, Math.max(q0.least, Math.min(q0.most, (q0.covers ?? q0.most) * 0.8))); const r = act("raiseFund", q.size); if (!r.err) note("raise", { size: q.size, own: q.own }); }
    if (inFund() && g.fund.cash > 50_000 && g.month > g.fund.investEndM && !own().some((h) => (h.fundOwned || h.fundShare) && g.developments[h.bbl])) { const amt = Math.floor(g.fund.cash * 0.95); const r = act("distributeFund", amt); if (!r.err) note("payout", { amt }); }
  };

  // ------------------------------------------------------------------ whole firms, and lending
  const takeovers = () => {
    if (cfg.take === "strip") for (const h of own()) if (mine(h) && !want[h.bbl]) sellAt(h, "flip", 1.04);
    if (g.month % 3 || g.cash < 100_000) return;
    const c = [];
    for (const f of g.rivals) {
      if (f.failedM !== undefined || !f.bbls.length) continue;
      const q = E.takePrivateQuote(g, P, f.id);
      if (!q?.available || q.ask > q.nav * 1.02 || q.propertyEquity * 0.3 > g.cash || q.gross < 0.1 * E.netWorth(g, P) || q.noi < 0.055 * q.gross) continue;   // (one that is worth the trouble, and earns)
      c.push(q);
    }
    offers += c.length;
    for (const q of c.sort((a, z) => z.noi / z.gross - a.noi / a.gross).slice(0, 5)) for (const how of ["debt", "cash"]) {
      const t = E.takePrivateTerms(g, P, q, q.ask, how);
      if (!t || t.blocked || t.short > 0 || t.need > g.cash * 0.6 || (how === "debt" && q.noi < 1.2 * t.loans * 0.075)) continue;
      const nw0 = E.netWorth(g, P), x = act("offerTakePrivate", q.firmId, q.ask, how);
      if (!x.err && !x.refused) { note("firm", { name: q.name, sit: q.situation, how, ask: Math.round(q.ask), nav: Math.round(q.nav), gross: Math.round(q.gross), debt: Math.round(q.debt), noi: Math.round(q.noi), n: q.deeds.length, need: Math.round(t.need), nw0: Math.round(nw0), nw1: Math.round(E.netWorth(g, P)) }); return; }
    }
  };
  /** Whole firms for less than they are worth: one offer a quarter, on the best of them after the parts it would have to replace. */
  const judge = () => {
    if (g.month % 3 || g.cash < 100_000) return;
    const c = [];
    for (const f of g.rivals) {
      if (f.failedM !== undefined || !f.bbls.length) continue;
      const q = E.takePrivateQuote(g, P, f.id);
      if (!q?.available || q.gross < 0.03 * E.netWorth(g, P) || !(q.noi > 0)) continue;
      // (a build from before boards took less than net worth has no `apart`: there the ask is the only price)
      const bid = Math.round(q.apart === undefined ? q.ask : q.situation === "distressed" ? 0.8 * q.gross - q.debt + q.cash : q.apart + 1000);
      if (!(bid > 0) || bid > q.ask || bid - q.cash + q.debt + 0.026 * q.gross > g.cash * 0.95) continue;
      c.push({ q, bid, gain: q.apart === undefined ? (q.ask <= 1.02 * q.nav ? q.noi : 0) : q.nav - bid - 0.026 * q.gross - Math.max(0, q.partsDue - 0.03 * q.gross) });
    }
    offers += c.length;
    for (const { q, bid } of c.filter((x) => x.gain > 0).sort((a, z) => z.gain / z.q.gross - a.gain / a.q.gross).slice(0, 3)) {
      const t = E.takePrivateTerms(g, P, q, bid, "cash");
      if (!t || t.blocked || t.short > 0 || t.need > g.cash * 0.95) continue;
      const nw0 = E.netWorth(g, P), x = act("offerTakePrivate", q.firmId, bid, "cash");
      if (x.err) continue;
      if (x.refused) { note("firmNo", { name: q.name, sit: q.situation, bid, nav: Math.round(q.nav) }); return; }
      note("firm", { name: q.name, sit: q.situation, how: "cash", ask: bid, nav: Math.round(q.nav), gross: Math.round(q.gross), debt: Math.round(q.debt), noi: Math.round(q.noi), n: q.deeds.length, due: Math.round(q.partsDue), need: Math.round(t.need), nw0: Math.round(nw0), nw1: Math.round(E.netWorth(g, P)) }); return;
    }
  };
  let offers = 0;
  const seenAsk = new Set();
  const lend = () => {
    for (const h of own()) if (!want[h.bbl]) sellAt(h, "flip", 1.02);
    for (const a of [...(g.privateAsks ?? [])]) {
      const v = E.marketAppraisal(g, rec(a.bbl), a.bbl, undefined, P); if (!seenAsk.has(a.id)) { seenAsk.add(a.id); note("ask", { face: a.face, rate: a.ratePct, pts: a.points, term: a.termM, ltv: +(a.face / v).toFixed(2) }); }
      if (a.face <= 0.7 * v) { const x = act("fundPrivateAsk", a.id); if (!x.err) note("lend", { b: a.bbl, face: a.face, rate: a.ratePct, ltv: +(a.face / v).toFixed(2) }); }
    }
    for (const o of [...(g.noteOffers ?? [])]) {
      const v = E.marketAppraisal(g, rec(o.bbl), o.bbl, undefined, P), px = o.face * o.askPct;
      if (!seenAsk.has(o.id)) { seenAsk.add(o.id); note("noteOffer", { face: o.face, px: o.askPct, perf: o.perf, ltv: +(o.face / v).toFixed(2), rate: o.ratePct }); }
      if (px < g.cash * 0.6 && (o.perf === "performing" ? px < 0.75 * v && o.askPct < 1 : px < 0.7 * v)) { const x = act("buyNote", o.id); if (!x.err) note("noteBuy", { b: o.bbl, face: o.face, px: Math.round(px), perf: o.perf, value: Math.round(v) }); }
    }
    for (const n of [...(g.notes ?? [])]) if (n.perf === "nonperforming" && n.filedM === undefined && !(g.month % 3)) act("fileOnNote", n.id);
  };

  // ------------------------------------------------------------------ the competitors, for the same twenty years
  const cohort = new Map(g.rivals.filter((f) => f.failedM === undefined).map((f) => [f.id, { name: f.name, kind: f.capital ?? E.mindOf(g, f)?.capital, v: [eqOf(f)], flow: [] }]));
  const firmsYear = (from) => {
    const by = new Map(g.rivals.map((f) => [f.id, f]));
    for (const [id, c] of cohort) {
      if (c.end) continue;
      const f = by.get(id);
      if (!f) { c.end = { m: g.month, why: "gone" }; continue; }
      const rc = f.record, sum = (a = []) => { let v = 0; for (let k = 0; k < a.length; k += 2) if (a[k] > from && a[k] <= g.month) v += a[k + 1]; return v; };
      c.flow.push(Math.round(rc ? -(sum(rc.cf) - sum(rc.ik)) : 0)); c.v.push(Math.round(eqOf(f)));
      if (f.failedM !== undefined) c.end = { m: f.failedM, why: f.endReason ?? rc?.end?.why, v: rc?.end?.v };
    }
  };

  /** Cash in hand if every building went at its value today: after its loan, the seller's costs and the tax its page shows. */
  const soldOut = () => {
    let t = g.cash - (g.loc?.balance ?? 0) - (g.exchanges ?? []).reduce((a, x) => a + E.exchangeTaxAtRisk(x), 0);
    for (const h of own()) if (mine(h)) { const px = val(h), q = E.saleProceedsToSeller(g, P, now(h), px), in1031 = q.tax > 0 && !h.fundOwned && !h.fundShare; t += E.sellerCashAtClose(g, P, now(h), px) - (in1031 ? q.tax : 0); }
    return Math.round(t);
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
      if (cfg.hold?.crash === "price") prices();
      if (cfg.take === "judge") judge();
      if (cfg.hold) buyBuildings();
      if (cfg.lots) buyLots();
      if (cfg.take && cfg.take !== "judge") takeovers();
      if (cfg.lend) lend();
    }
    // TRACE=1: every lease letter, lease and rent on the buildings held, for taking one run apart (TRACE_TO: stop there)
    if (process.env.TRACE) for (const h of own()) { const r = rec(h.bbl); if (built(r)) note("trace", { b: h.bbl, ask: h.ask, mkt: +E.marketRentPsfYr(r, g.econ, h.condition, h.condIdx).toFixed(2), rents: h.tenants.map((t) => [t.name, t.sf, +t.rentPsf.toFixed(2), t.endM - g.month]), lois: g.lois.filter((l) => l.bbl === h.bbl).map((l) => [l.kind, l.sf, +l.rentPsf.toFixed(2), l.termM]), occ: +occ(h).toFixed(2), dark: h.darkMs, vac: +(g.econ.cityVac?.[r.class] ?? 0).toFixed(3), tours: h.tourLog?.slice(-3), flat: h.resRentPsf, value: Math.round(val(h)), due: E.partSchedule(g, r, h, 1).filter((x) => x.m <= g.month).map((x) => [x.part, Math.round(x.cost)]), cond: h.condIdx, st: E.operatingStatement(r, g.econ, h, g.month) }); }
    if (m >= Number(process.env.TRACE_TO ?? 1e9)) break;
    if (process.env.TRACE) for (const it of E.attentionItems(g, P)) { const k = String(it.title ?? it.label ?? it.text ?? it.head ?? JSON.stringify(it).slice(0, 80)).replace(/[$\d][\d,.KM%]*/g, "#").slice(0, 50); asked[k] = (asked[k] ?? 0) + 1; }
    const bm = g.booksMonthly?.at(-1);
    const lean = process.env.FULL ? own() : [];
    months.push({ m: g.month, cash: Math.round(g.cash), nw: Math.round(E.netWorth(g, P)), loc: Math.round(g.loc?.balance ?? 0), phase: g.econ.phase, idx: g.econ.baseRate ?? g.econ.rate, bm: process.env.FULL ? bm : undefined,
      h: lean.map((h) => { const r = rec(h.bbl), b1 = built(r); return [h.bbl, r.class, Math.round(val(h)), b1 ? Math.round(E.ownedHoldingNoiYr(g, P, now(h))) : 0, b1 ? +occ(h).toFixed(2) : 0, Math.round(h.loan?.balance ?? 0), Math.round(h.loan?.monthlyPmt ?? 0), h.loan?.ratePct ?? 0, h.loan?.maturityM ?? 0, +(h.condIdx ?? 0).toFixed(2), Math.min(999, ...h.tenants.map((t) => t.endM - g.month)), g.developments[h.bbl] ? 1 : 0]; }) });
    if (m % 12 === 0 && run.strat === "idle") firmsYear(g.month - 12);
    if (m % 12 === 0 || broke) {
      const debt = own().reduce((a, h) => a + (h.loan?.balance ?? 0), 0) + (g.loc?.balance ?? 0) + Object.values(g.developments).reduce((a, d) => a + (d.loanDrawn ?? d.drawn ?? 0), 0);
      const vac = g.econ.cityVac, cs = g.econ.costIndex;
      years.push({ y: m / 12, nw: broke ? 0 : Math.round(E.netWorth(g, P)), cash: Math.round(g.cash), debt: Math.round(debt), n: own().length, jobs: Object.keys(g.developments).length, value: Math.round(own().reduce((a, h) => a + val(h), 0)), phase: g.econ.phase, vac, cost: cs, cpi: g.econ.cpi ?? g.econ.priceLevel, ten: g.econ.indexRate, fund: inFund() ? 1 : 0, ga: Math.round(E.firmOverheadMonthly(g, P)), out: broke ? 0 : soldOut(), tax: Math.round(g.taxesPaid ?? 0), rep: E.reputationNow(g)?.band });
    }
    if (broke) break;
  }
  const last = years.at(-1) ?? { nw: 0, cash: 0, debt: 0 };
  const res = { run: { ...run, file: undefined }, start: OPEN, years: YEARS, broke, end: broke ? 0 : last.nw, cash: last.cash, debt: last.debt, did, no, acts, jumps, offers, firms: run.strat === "idle" ? [...cohort.values()] : undefined, log, yearly: years, months, pnl: g.pnl, asked, sec: Math.round((Date.now() - t0) / 1000) };
  writeFileSync(run.file + ".part", gzipSync(JSON.stringify(res)));
  renameSync(run.file + ".part", run.file);
  const M = (x) => `$${(x / 1e6).toFixed(2)}M`;
  console.log(`${run.size} ${run.econ}/${run.city} ${run.strat.padEnd(12)} from ${OPEN / 1e6}M ${broke ? `BANKRUPT m${broke.m}` : M(res.end)} cash ${M(last.cash)} debt ${M(last.debt)} bought ${log.filter((x) => x.k === "buy").length} built ${log.filter((x) => x.k === "open").length} sold ${log.filter((x) => x.k === "sell").length} (${res.sec}s)`);
}
