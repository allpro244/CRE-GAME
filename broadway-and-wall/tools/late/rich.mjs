// THE LATE GAME, MEASURED. One player who builds and sells until it is rich, then builds, buys and keeps, for up to 60
// years. Only actions the screens offer, at the terms the screens show. Saves the game at years 20, 35 and 50 in the file
// format the Saves page loads, and writes one row a year. FINDINGS_LATE_GAME.md reads these.
//
//   SIZE=town ECON=12007 YEARS=60 OUT=/tmp/late node --max-old-space-size=8192 tools/late/rich.mjs
//   PLAN=idle   the same town with a player who does nothing
//   FROM=<save> goes on from a save written here
import { mkdirSync, writeFileSync, appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
process.env.BW_SIZE = process.env.SIZE ?? "town";
process.env.BW_DENSITY = process.env.DENSITY ?? "village";   // the setup page's own default, "Young town"
process.env.BW_SEED ??= "7";
// The household and tenant firm registers (half the state) are never read here: they stay in Rust, and are cut from the
// text before it is parsed. A save is written from the whole text (`whole`).
let whole = true;   // until the first month: the opening state is handed to Rust again once
const parse0 = JSON.parse;
function cut(t, key) {
  const i = t.indexOf(`"${key}":{`); if (i < 0) return t;
  let d = 0, k = i + key.length + 3, q = false;
  for (; k < t.length; k++) { const c = t.charCodeAt(k); if (q) { if (c === 92) k++; else if (c === 34) q = false; } else if (c === 34) q = true; else if (c === 123) d++; else if (c === 125 && --d === 0) break; }
  return t.slice(0, i) + `"${key}":null` + t.slice(k + 1);
}
JSON.parse = (t, r) => {
  if (whole || process.env.WHOLE === "1" || typeof t !== "string" || t.length < 3e6) return parse0(t, r);
  const c = cut(cut(t, "households"), "economy");
  return parse0(c, c.includes('"__ta"') || c.includes("\\u0000") ? r : undefined);
};
const { rsEngine, replacer, reviver } = await import("../../test/rs-engine.mjs");
const { loadCity, appWhere } = await import("../../test/city.mjs");
const { CITY_PLAN } = await import("../../src/citygen/index.mjs");
const E = await rsEngine();
const ECON = Number(process.env.ECON ?? 12007), YEARS = Number(process.env.YEARS ?? 60), PLAN = process.env.PLAN ?? "rich";
const START = Number(process.env.START ?? 2.5) * 1e6;   // the setup page offers $1M to $20M
const OUT = process.env.OUT ?? "/tmp/late"; mkdirSync(OUT, { recursive: true });
const name = process.env.NAME ?? `${process.env.BW_SIZE}-${ECON}-${PLAN}`, rowsF = join(OUT, name + ".jsonl"), logF = join(OUT, name + ".log");
const city = loadCity(0, E.normalizeParcels), { parcels: P, bbls: B, adjacency: A } = city;
const M = (n) => `${n < 0 ? "-" : ""}$${(Math.abs(n) / 1e6).toFixed(1)}M`;
let g;
if (process.env.FROM) g = JSON.parse(readFileSync(process.env.FROM, "utf8"), reviver).state;
else {
  g = E.firstListings(E.newGame(ECON, P, START, undefined, appWhere(city)), P, B);
  g = { ...g, cityIsland: city.city, citySeed: city.seed, citySize: city.size, cityDev: process.env.BW_DENSITY, cityPlan: CITY_PLAN,
    cityParks: "medium", cityStreets: "natural", cityLots: B.length, autoLeaseNew: true };
  writeFileSync(rowsF, ""); writeFileSync(logF, "");
}
E.loadTown(P, A); E.touched(g);
const did = {}, no = {}, mem = { sold: 0, tried: {} };
const act = (fn, ...a) => {
  const r = E[fn](g, P, ...a);
  if (r?.err) { const k = `${fn}: ${String(r.err).replace(/[\d$,.]+/g, "#").slice(0, 70)}`; no[k] = (no[k] ?? 0) + 1; return false; }
  g = r.s ?? r; did[fn] = (did[fn] ?? 0) + 1; return true;
};
const log = (s) => appendFileSync(logF, `m${g.month} ${s}\n`);
const recOf = (b) => { const r = { ...P[b], ...(g.built[b] ?? {}) }; return r; };
const own = () => Object.values(g.holdings);
const isLand = (b) => recOf(b).class === "land" || !(recOf(b).bldgArea > 0);
const debt = () => own().reduce((t, h) => t + (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0), 0) + (g.loc?.balance ?? 0) + (g.facility?.balance ?? 0);
const nw = () => g.nwHistory.at(-1) ?? g.cash;
const jobs = () => Object.values(g.developments);
const committed = () => jobs().reduce((t, d) => t + Math.max(0, (d.equityBudget ?? 0) - (d.equitySpent ?? 0)), 0);
const spare = () => g.cash - committed() - 0.05 * debt() - 0.1 * Math.min(2.5e6, nw());

/** the scheme that clears its hurdle by most, in what the cheque can fund */
function scheme(b, basis, budget) {
  const rec = recOf(b); let best = null;
  for (const use of ["multifamily", "office", "industrial", "retail"]) {
    const cov = E.maxCoverageFor(use) >= 0.7 ? 0.7 : E.maxCoverageFor(use);
    const top = E.maxFloorsFor(rec, cov, use);
    for (const fl of [40, 25, 16, 10, 6, 4, 2, 1].filter((f) => f <= top)) {
      const p = E.planDevelopment(g, P, b, use, fl, cov, "gmp", undefined, undefined, undefined, undefined, basis);
      if (!p || !Number.isFinite(p.hurdleRatio) || p.hurdleRatio < 1.05) continue;
      if (p.equity + p.pointsCost + p.costTotal * 0.05 > budget) continue;
      // dollars made, not the ratio: a rich builder wants the big one
      const gain = nw() < 10e6 ? p.hurdleRatio : p.costTotal * (p.hurdleRatio - 1);
      if (!best || gain > best.gain) best = { use, fl, cov, gain, h: p.hurdleRatio, eq: p.equity, cost: p.costTotal };
    }
  }
  return best;
}
function build(b, s) {
  if (!act("startDevelopment", b, s.use, s.fl, s.cov, "gmp") || !g.developments[b]) return false;
  log(`BUILD ${s.use} ${s.fl} floors cost ${M(s.cost)} equity ${M(s.eq)} hurdle ${s.h.toFixed(2)}`); return true;
}
const maxJobs = () => Math.min(16, 3 + Math.floor(nw() / 5e6));

function month() {
  // letters auto-lease left to the owner: the harness's one leasing rule
  for (const l of [...g.lois]) {
    const h = g.holdings[l.bbl]; if (!h || g.developments[l.bbl] || !g.lois.some((x) => x.id === l.id)) continue;
    const rec = E.resolveRec(P, g, l.bbl); if (!rec || h.autoLease && g.month % 2) continue;
    const ask = E.managedRentPsfYr(rec, g.econ, h, l.use) * E.staleDiscount(h.darkMs);
    act("respondLOI", l.id, l.rentPsf >= ask * 0.88 ? "accept" : "pass", true);
  }
  for (const h of own()) if (!h.autoLease && !g.developments[h.bbl] && !isLand(h.bbl)) act("setAutoLease", h.bbl, true);
  if (g.month % 12 === 1 && own().length) act("setBrokerAll", true);
  // bids: the best one at 92% of value or better
  for (const h of own()) if (h.sale) {
    const v = E.ownedHoldingValue(g, P, h), bids = h.sale.bids ?? [];
    let k = -1; bids.forEach((x, i) => { if (k < 0 || x.price > bids[k].price) k = i; });
    const floor = h.sale.unsolicited ? 1.1 : (mem.squeeze ? 0.75 : 0.92);
    if (k >= 0 && bids[k].price >= v * floor) act("acceptBid", h.bbl, k, bids[k].name);
    else if (h.sale.offer && h.sale.offer.price >= v * floor) act("acceptSaleOffer", h.bbl);
  }
  // loans in their last year are rolled at the best desk, at 60% of value at most
  for (const h of own()) if (h.loan && !g.developments[h.bbl] && h.loan.maturityM - g.month <= 12 && !h.sale && !(g.month % 3)) {
    const v = E.ownedHoldingValue(g, P, h), q = (E.refiQuotes(g, P, h.bbl)?.quotes ?? []).filter((x) => x.maxProceeds > 0);
    const want = Math.max(h.loan.balance, 0.55 * v);
    const c = q.filter((x) => x.maxProceeds >= h.loan.balance).sort((a, b) => a.allInPct - b.allInPct)[0];
    if (c) act("refinance", h.bbl, c.id, Math.min(1, want / c.maxProceeds));
    else if (h.loan.maturityM - g.month <= 6 && spare() > h.loan.balance) act("payOffLoan", h.bbl);
  }
  mem.squeeze = g.cash < 0.02 * debt() || g.cash < 0;
  const rich = nw() > 40e6;
  // what to sell: a new building seasoned a year while small; when rich, only the oldest and the ones needed for cash
  for (const h of own()) {
    if (h.sale || g.developments[h.bbl] || isLand(h.bbl) || h.fundOwned) continue;
    const age = g.month - (h.deliveredM ?? h.boughtM);
    if ((!rich && h.deliveredM !== undefined && age > 6) || mem.squeeze && own().filter((x) => x.sale).length < 3) act("listForSale", h.bbl, Math.round(E.ownedHoldingValue(g, P, h) * 1.02), "marketed");
  }
  if (g.gameOver) return;
  // sites it owns
  for (const h of own()) if (isLand(h.bbl) && !g.developments[h.bbl] && !h.sale && jobs().length < maxJobs() && !(g.month % 3)) {
    const s = scheme(h.bbl, undefined, spare()); if (s) build(h.bbl, s);
    else if (g.month - h.boughtM > 36) act("listForSale", h.bbl, Math.round(E.ownedHoldingValue(g, P, h)), "marketed");
  }
  // listed lots, and once a quarter owners of lots, dearest first once rich
  if (jobs().length < maxJobs() && spare() > 0.15e6) {
    const lots = g.listings.filter((l) => !g.holdings[l.bbl] && !l.halfBuilt && isLand(l.bbl) && l.ask < spare() * 0.6 && (mem.tried[l.bbl] ?? -99) < g.month - 6).sort((a, b) => b.ask - a.ask).slice(0, 14);
    for (const l of lots) {
      if (jobs().length >= maxJobs()) break;
      mem.tried[l.bbl] = g.month;
      const s = scheme(l.bbl, l.ask * 1.03, spare() - l.ask * 1.03); if (!s) continue;
      if (act("buyListing", l.bbl, "cash", 1) && g.holdings[l.bbl]) { log(`LOT ${M(l.ask)}`); const t = scheme(l.bbl, undefined, spare()); if (t) build(l.bbl, t); }
    }
    if (g.month % 2 === 0) {
      const listed = new Set(g.listings.map((l) => l.bbl));
      const wide = B.length < 2000 ? 6 : 2;
      const cand = B.filter((b) => !g.holdings[b] && !listed.has(b) && isLand(b) && P[b].lotArea > (rich ? 6000 : 2000) && (mem.tried[b] ?? -99) < g.month - 24 && !g.developments[b] && !g.merged?.[b]).filter((b, i, all) => all.length < 40 || (i * 7919 + g.month * 104729) % all.length < 40).map((b) => { const lr = E.landRead(P[b], g.econ); return [b, lr.builder > lr.psf ? lr.builder * P[b].lotArea : 0]; }).filter((x) => x[1] > 0 && x[1] < spare()).sort((a, b) => b[1] - a[1]).slice(0, wide).map((x) => x[0]);
      for (const b of cand) {
        mem.tried[b] = g.month;
        const r = E.approachOwner(g, P, A, b); if (r.err) continue;
        g = r.s; did.approachOwner = (did.approachOwner ?? 0) + 1;
        if (!r.ask || r.ask > spare() * 0.6) continue;
        const s = scheme(b, r.ask * 1.03, spare() - r.ask * 1.03); if (!s) continue;
        if (act("buyOffMarket", b, "cash", 1) && g.holdings[b]) { log(`LOT off market ${M(r.ask)}`); const t = scheme(b, undefined, spare()); if (t) build(b, t); }
      }
    }
  }
  // REBUILD=1: tear down what it owns where a new building clears its hurdle by 15% with today's value as the land's cost
  if (process.env.REBUILD === "1" && rich && g.month % 3 === 1 && jobs().length < maxJobs()) {
    let n = 0;
    for (const h of own().filter((h) => !h.sale && !g.developments[h.bbl] && !isLand(h.bbl) && !(g.facility?.bbls ?? []).includes(h.bbl) && (mem.tried[h.bbl] ?? -99) < g.month - 24)) {
      if (n >= 2) break;
      mem.tried[h.bbl] = g.month;
      const v = E.ownedHoldingValue(g, P, h), s = scheme(h.bbl, v, spare() - (h.loan?.balance ?? 0)); if (!s || s.h < 1.15) continue;
      if (h.loan && !act("payOffLoan", h.bbl)) continue;
      if (h.tenants.length) act("buyOutTenants", h.bbl);
      if (g.holdings[h.bbl] && act("demolish", h.bbl)) { n++; mem.razed = (mem.razed ?? 0) + 1; log(`RAZED ${recOf(h.bbl).address} worth ${M(v)} for ${s.use} ${s.fl} floors, cost ${M(s.cost)}, hurdle ${s.h.toFixed(2)}`); const t = scheme(h.bbl, undefined, spare()); if (t) build(h.bbl, t); }
    }
  }
  // rich: buildings at or under their appraisal, the biggest it can carry first, up to four a month
  // (from $8M on when cash sits idle: a third of net worth uninvested)
  if (rich || nw() > 8e6 && spare() > 0.25 * nw()) {
    let n = 0;
    const c = g.listings.filter((l) => !g.holdings[l.bbl] && !l.halfBuilt && !isLand(l.bbl) && l.ask * 0.5 < spare() && l.ask > 0.0005 * nw()).sort((a, b) => b.ask - a.ask).slice(0, 14);
    for (const l of c) {
      if (n >= 4) break;
      const rec = E.resolveRec(P, g, l.bbl); if (!rec) continue;
      const v = E.buyQuote(g, P, l.bbl, l.ask, "harbor", 1).appraised; if (!(l.ask <= v)) continue;
      const q = ["harbor", "savings", "cordage", "alden"].map((d) => [d, E.buyQuote(g, P, l.bbl, l.ask, d, 1)]).filter(([, q]) => q.principal > 0.2 * l.ask).sort((a, b) => a[1].allInPct - b[1].allInPct)[0];
      if (q && q[1].stabNoi / l.ask < 0.045) continue;
      let ok = false;
      if (q) { const lev = Math.min(1, 0.55 * l.ask / q[1].principal); if (E.buyQuote(g, P, l.bbl, l.ask, q[0], lev).equity < spare()) ok = act("buyListing", l.bbl, q[0], lev); }
      else if (l.ask * 1.03 < spare()) ok = act("buyListing", l.bbl, "cash", 1);
      if (ok && g.holdings[l.bbl]) { n++; mem.bought = (mem.bought ?? 0) + 1; log(`BUY ${rec.class} ${rec.bldgArea} sf ${M(l.ask)}`); }
    }
  }
}

const sfOf = (b) => { const r = recOf(b); return r.class === "land" ? 0 : r.bldgArea ?? 0; };
let kinds = {}, seen = 0, letters = 0, worst = 0;
function count() {
  let it = []; try { it = E.attentionItems(g, P) ?? []; } catch { /* */ }
  for (const x of it) { const k = x.kind ?? x.what ?? "?"; kinds[k] = (kinds[k] ?? 0) + 1; }
  seen += it.length; letters += g.lois.length;
}
function row() {
  const st = E.streetStanding(g, P), e = g.econ, live = g.rivals.filter((r) => r.failedM === undefined);
  let tot = 0, tall = 0, hi = 0, n = 0; for (const b of Object.keys(P)) { const f = sfOf(b); if (f && !g.merged?.[b]) { tot += f; n++; const k = recOf(b).floors ?? 0; if (k > hi) hi = k; if (k >= 15) tall++; } }
  const mine = own().reduce((t, h) => t + sfOf(h.bbl), 0);
  const firms = live.map((r) => ({ n: r.name, aum: r.aum ?? 0, eq: (r.aum ?? 0) - r.debt + r.cash, k: r.bbls.length, sf: r.bbls.reduce((t, b) => t + sfOf(b), 0), cash: r.cash })).sort((a, b) => b.eq - a.eq);
  const bl = g.listings.filter((l) => !g.holdings[l.bbl]), pl = E.positiveLeverage(g, P);
  const bk = g.books.find((x) => x.yr === Math.floor(g.month / 12) - 1);   // the year just closed
  const r = { razed: mem.razed ?? 0, comps: g.compsTotal, y: g.month / 12, nw: st.equity, cash: g.cash, debt: debt(), rank: st.rank, of: st.of, leader: st.leader, mine, n: own().length, jobs: jobs().length, tot, bldgs: n, hi, tall, firms: live.length,
    top: firms.slice(0, 5), top5sf: firms.slice(0, 5).reduce((t, f) => t + f.sf, 0), firmSf: firms.reduce((t, f) => t + f.sf, 0),
    lists: bl.length, listVal: bl.reduce((t, l) => t + l.ask, 0), listMax: Math.max(0, ...bl.map((l) => l.ask)), listWorth: bl.filter((l) => l.ask > 0.01 * st.equity).length, pos: pl.count, posOf: pl.of,
    rent: e.rentIdx, cap: e.capRate, vac: e.cityVac, cost: e.costIdx, cpi: e.cpi, price: e.priceLevel, rate: e.indexRate, pop: e.population, jobsN: e.jobs, wage: e.wageIdx, phase: e.phase, land: e.landIdx, stock: e.stock, un: e.unemployment,
    books: bk, taxes: g.taxesPaid, exits: g.exits.length, forced: g.exits.filter((x) => x.forced).length, delivered: g.delivered ?? 0, kinds, seen, letters, goals: E.goalsOpen(g, P).map((x) => x.id), ms: Object.keys(g.milestones).length, mb: E.heldText().length / 1e6, overhead: E.firmOverheadMonthly(g, P), rep: E.reputationNow(g)?.band, did: { ...did } };
  appendFileSync(rowsF, JSON.stringify(r) + "\n"); kinds = {}; seen = 0; letters = 0;
  console.log(`${name} y${r.y} nw ${M(r.nw)} cash ${M(r.cash)} debt ${M(r.debt)} rank ${r.rank}/${r.of} n ${r.n} jobs ${r.jobs} sf ${(100 * mine / tot).toFixed(1)}% firms ${r.firms} lists ${r.lists}`);
}
const save = (y) => { const t = E.heldText(); whole = true; const state = JSON.parse(t, reviver); whole = false;
  writeFileSync(join(OUT, `${name}-y${y}.json`), JSON.stringify({ kind: "broadway-and-wall-save", v: 1, exportedAt: 0, state }, replacer)); };
while (g.month < YEARS * 12 && !g.gameOver) {
  g = E.advanceMonth(g, P, B, A); whole = false;
  if (g.gameOver) break;
  count();
  if (PLAN !== "idle") { const t = g.cash; month(); }
  if (g.month % 12 === 0) row();
  if ([240, 420, 600, 720].includes(g.month)) save(g.month / 12);
}
if (g.gameOver) { console.log(name, "GAME OVER", g.month, JSON.stringify(g.gameOver)); row(); }
writeFileSync(join(OUT, name + ".end.json"), JSON.stringify({ did, no, exits: g.exits, yearMarks: g.yearMarks, milestones: g.milestones, swans: g.swanLog, nwHistory: g.nwHistory, over: g.gameOver }));
console.log(name, JSON.stringify(did), JSON.stringify(no, null, 1));
