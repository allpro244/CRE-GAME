// ONE WORLD OF THE ECONOMY SCOREBOARD (tools/scoreboard.mjs).
//
//   node tools/scoreboard-world.mjs <seed> <strategy> <months> <out.json> [--town] [--probe]
//
// A seed, a player strategy and a horizon: the game played month by month by
// a bot that does what a plain player would, with every outcome the player
// feels written to <out.json> for the scoreboard to read. `--town` also
// samples the town itself (vacancy, rents, the tape, starts, the banks) every
// month; `--probe` tests the sale room on a copy of the world every four years
// (see probeSaleRoom). The scoreboard spawns one of these per (seed, strategy)
// so the worlds can run side by side; run alone it is a probe.
//
// THE BOTS are the playtest's strategy bots (2026-11 playtest, PLAYTEST_NOTES),
// kept rule for rule so a reading here can be set beside the playtest's:
//
//   hold      buy let buildings offered at a 6.5%+ in-place cap and no more
//             than 5% over the index value, for cash; lease them; never sell
//   hold_lev  the same picks, financed on the cheapest-equity senior loan whose
//             coupon is under the going-in cap plus a point; refinance at maturity
//   valueadd  buy buildings under 75% let at or under value (financed when the
//             loan is cheap, else cash); lease up; after 18 months at 90%+ let,
//             run a broker campaign at 105% of the mark and take the best bid
//             at 97% of the mark or better
//
// The 6.5%, 105%, 97% and 18 months are the BOT'S rules — a player's taste —
// not the engine's numbers, and they are not tuned to anything here.
//
// Probe rules kept (CLAUDE.md): the bundle must be fresh; the world is
// resurrected on gameOver (a world left dead freezes, and every later month
// copies the month it died in) and the injection — the stake and the negative
// cash it replaces — is netted out of net worth. The scoreboard reads a
// strategy's return and drawdown only up to its first death: what the
// injected stake earns afterwards is not the strategy's.
import { assertFreshBundle } from "../test/fresh.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLASSES = ["office", "retail", "industrial", "multifamily"];
const LEV = new Set(["hold_lev", "valueadd"]);
export const STRATEGIES = ["hold", "hold_lev", "valueadd"];
/** The senior sheets the playtest bot shopped (fixed-rate income loans; floaters, mezz and land loans left out). */
const PRODUCTS = ["agencyFixed", "agencyArm", "pelican", "conduit", "harbor", "savings", "cordage", "ashford", "bowline", "savings25"];
/** What a resurrected world is handed (the probes' convention: test/swanfork.mjs, tools/proof.mjs). Netted out of every return. */
const INJECTION = 6e6;

export async function runWorld({ seed, strat, months, town = false, probe = false, probeEvery = 48, log = () => {} }) {
  assertFreshBundle();
  const E = await import(pathToFileURL(join(HERE, "..", "test", ".engine.mjs")).href);
  const { loadCity } = await import(pathToFileURL(join(HERE, "..", "test", "city.mjs")).href);
  const C = loadCity(0, E.normalizeParcels);
  const bbls = C.bbls, adjacency = C.adjacency;
  let parcels = structuredClone(C.parcels);
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  const adv = (s, p) => E.advanceQuarter(s, p, bbls, adjacency);
  const START = g.cash;
  const products = PRODUCTS.filter((id) => E.PRODUCTS.some((p) => p.id === id));
  const lev = LEV.has(strat);
  const t0 = Date.now();

  // ------------------------------------------------------------ the player's record
  const out = {
    seed, strat, months, start: START, town: null,
    nw: [],            // [{ m, nw, nwExInj, holdings, debt }] each year and at the end
    cash: [],          // [{ m, nw }] the same stake left in the engine's idle-cash yield (computed)
    deaths: [],        // [{ m, why }]
    lost: [],          // [{ m, bbl, levered }] deeds that left involuntarily (exits marked forced)
    sold: 0,
    calls: [],         // [{ m, bbl, src, cls, occ, appr, best, n }] each broker campaign's first bid list
    loans: [],         // [{ m, kind, product, rate, tenY }] senior loans actually written
    stats: { buys: 0, buyFails: 0, refused: 0, refis: 0, lois: 0, listed: 0, probes: 0 },
  };
  let injected = 0, cashNW = START, exitsSeen = g.exits?.length ?? 0;
  const debtOf = (s) => Object.values(s.holdings).reduce((a, h) => a + (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0), 0);
  const val = (s, p, b) => { const r = E.resolveRec(p, s, b); return E.assetValue(r, s.econ, E.initialCondition(r)); };

  // ------------------------------------------------------------ the bot (playtest rules)
  const capOf = (li) => {
    const r = E.resolveRec(parcels, g, li.bbl);
    if (!r || r.class === "land" || !r.bldgArea) return null;
    const ip = E.inPlace(r, g, li.bbl, li.ask);
    return { r, noi: ip.noi, occ: ip.occ, cap: ip.noi / li.ask, v: val(g, parcels, li.bbl) };
  };
  function bestLoanBuy(bbl, price) {
    let best = null;
    for (const p of products) {
      const q = E.buyQuote(g, parcels, bbl, price, p, 1);
      if (!(q.principal > 0)) continue;
      if (!best || q.equity < best.q.equity) best = { p, q };
    }
    return best;
  }
  function tryBuy(li, info) {
    const reserve = START * 0.1 + Object.keys(g.holdings).length * 50_000;
    const avail = E.fundableNow(g, parcels, { allowLoc: false }) - reserve;
    let prod = "cash", q = E.buyQuote(g, parcels, li.bbl, li.ask, "cash");
    if (lev) {
      const b = bestLoanBuy(li.bbl, li.ask);
      if (b && b.q.ratePct / 100 < info.cap + 0.01) { prod = b.p; q = b.q; }
      else if (strat !== "valueadd") return false;
    }
    if (q.equity > avail) return false;
    const r = E.buyListing(g, parcels, li.bbl, prod, 1);
    if (r.err) { out.stats.buyFails++; return false; }
    if (r.refused || !r.s.holdings[li.bbl]) { out.stats.refused++; g = r.s; return false; }
    g = r.s; out.stats.buys++;
    if (prod !== "cash") out.loans.push({ m: g.month, kind: "buy", product: prod, rate: q.ratePct, tenY: g.econ.indexRate });
    return true;
  }
  function leasing() {
    for (const b of Object.keys(g.holdings)) if (g.holdings[b].autoLease === undefined) g = E.setAutoLease(g, parcels, b, true);
    for (const loi of [...g.lois]) {
      const rec = E.resolveRec(parcels, g, loi.bbl), h = g.holdings[loi.bbl];
      if (!rec || !h) continue;
      const ask = E.managedRentPsfYr(rec, g.econ, h, loi.use) * E.staleDiscount(h.darkMs);
      const r = E.respondLOI(g, parcels, loi.id, loi.rentPsf >= ask * 0.9 ? "accept" : "pass");
      if (!r.err) { g = r.s; out.stats.lois++; }
    }
  }
  function debtCare() {
    for (const b of Object.keys(g.holdings)) {
      const h = g.holdings[b];
      if (!h.loan || h.loan.maturityM - g.month > 6 || h.sale) continue;
      // the playtest bot's balloon care: the desk's own order, any quote that refinances
      const rq = E.refiQuotes(g, parcels, b);
      for (const q of rq.quotes) {
        const r = E.refinance(g, parcels, b, q.id, 1);
        if (r.err) continue;
        g = r.s; out.stats.refis++;
        const nl = g.holdings[b]?.loan;
        if (nl) out.loans.push({ m: g.month, kind: "refi", product: nl.product, rate: nl.ratePct ?? nl.rate, tenY: g.econ.indexRate });
        break;
      }
    }
  }
  /** Before the month turns: campaigns whose offer date is still ahead (their first list is read when it lands). */
  const pendingCalls = (s) => Object.keys(s.holdings).filter((b) => s.holdings[b].sale?.mode === "marketed" && s.holdings[b].sale.callM !== undefined);
  function readCalls(s, p, pending, src, sink) {
    const left = [];
    for (const b of pending) {
      const h = s.holdings[b];
      if (!h?.sale) continue;                                   // sold or withdrawn some other way
      if (h.sale.callM !== undefined) { left.push(b); continue; }
      const live = (h.sale.bids ?? []).filter((x) => !x.dropped);
      const rec = E.resolveRec(p, s, b);
      sink.push({
        m: s.month, bbl: b, src, cls: rec?.class, occ: +E.heldOccupancy(rec, s.econ, h).toFixed(3),
        appr: Math.round(E.ownedHoldingValue(s, p, h)), best: live.length ? live[0].price : 0, n: live.length,
      });
    }
    return left;
  }
  function sellLogic(rule) {
    for (const b of Object.keys(g.holdings)) {
      const h = g.holdings[b];
      if (g.developments?.[b]) continue;
      const v = E.ownedHoldingValue(g, parcels, h);
      if (h.sale?.offer && h.sale.offer.price >= v * 0.97) { const r = E.acceptSaleOffer(g, parcels, b); if (!r.err) { g = r.s; continue; } }
      if (h.sale?.bids?.length) {
        const i = h.sale.bids.findIndex((x) => !x.dropped);
        if (i >= 0 && h.sale.bids[i].price >= v * 0.97) { const r = E.acceptBid(g, parcels, b, i, h.sale.bids[i].name); if (!r.err) { g = r.s; continue; } }
      }
      if (!h.sale && rule(h, b)) { const r = E.listForSale(g, parcels, b, Math.round(v * 1.05), "marketed"); if (!r.err) { g = r.s; out.stats.listed++; } }
    }
  }

  /**
   * THE SALE ROOM, ON A COPY. What the player feels when he markets a let
   * building is the best bid against the mark. A hold strategy never sells,
   * so every four years the world is copied, up to three of its let buildings
   * (90%+ let, the biggest marks) are put through a broker campaign at 105%
   * of the mark in the copy only, and the copy is run until the bids are in
   * (the campaign is 2-4 months). The copy is then thrown away: the world the
   * rest of the scoreboard reads never saw the campaign.
   */
  function probeSaleRoom() {
    let fg = structuredClone(g);
    const fp = structuredClone(parcels);
    const let_ = Object.keys(fg.holdings).filter((b) => {
      const h = fg.holdings[b], rec = E.resolveRec(fp, fg, b);
      return rec && rec.class !== "land" && rec.bldgArea > 0 && !h.sale && !fg.developments?.[b] && E.heldOccupancy(rec, fg.econ, h) >= 0.9;
    }).map((b) => [b, E.ownedHoldingValue(fg, fp, fg.holdings[b])]).sort((a, b) => b[1] - a[1]).slice(0, 3);
    let pending = [];
    for (const [b, v] of let_) {
      const r = E.listForSale(fg, fp, b, Math.round(v * 1.05), "marketed");
      if (!r.err) { fg = r.s; pending.push(b); }
    }
    for (let k = 0; k < 6 && pending.length; k++) {
      fg = adv(fg, fp);
      pending = readCalls(fg, fp, pending, "probe", out.calls);
    }
    out.stats.probes++;
  }

  // ------------------------------------------------------------ the town's record
  const T = town ? {
    vac: Object.fromEntries(CLASSES.map((k) => [k, []])),
    rent: Object.fromEntries(CLASSES.map((k) => [k, []])),      // effective (what a lease is struck at), as the UI reads it
    ask: Object.fromEntries(CLASSES.map((k) => [k, []])),       // the asking index
    cap: Object.fromEntries(CLASSES.map((k) => [k, []])),
    tenY: [], jobs: [], rec: [], cpi: [],
    comps: [],     // [m, cls, price, mv, distress, offMarket] buildings only
    odd: [],       // the first prints under half or over twice the index value, with their parties
    years: [],     // a reading per year: stock, starts, the desk on vacant lots, the banks
  } : null;
  let compsSeen = g.compsTotal ?? 0;
  const startSeen = new Set((g.econ.deliveryQueue ?? []).map((p) => p.id));
  let lotSet = null, yearAcc = null;
  const coPrev = Object.fromEntries((g.lenders ?? []).map((l) => [l.name, l.chargeOffsTotal ?? 0]));

  /** The Build desk's answer on every vacant lot, at the owner's asking price (planDevelopment's default basis). */
  function deskOnLots() {
    let lots = 0, desk = 0, townYes = 0, residual = 0;
    const set = new Set();
    for (const b of bbls) {
      const rec = E.resolveRec(parcels, g, b);
      if (!rec || rec.class !== "land" || rec.bldgArea > 0 || rec.lotArea < 1500 || rec.homeLot || g.holdings[b]) continue;
      lots++; set.add(b);
      let best = null;
      for (const use of ["office", "multifamily", "retail", "industrial"]) {
        if (E.zoneUseBar(rec, use, g.econ)) continue;
        const top = Math.min(E.maxFloorsFor(rec, 0.6, use), 12);
        for (const fl of [1, 2, 3, 4, 6, 8, 12].filter((x) => x <= top)) {
          const p = E.planDevelopment(g, parcels, b, use, fl, 0.6, "gmp");
          if (p && p.hurdleRatio > 0 && (!best || p.hurdleRatio > best.p.hurdleRatio)) best = { p, use };
        }
      }
      if (best && best.p.hurdleRatio >= 1) desk++;
      if (best && E.townBuilderRead(g, parcels, b, best.p, best.use).h >= 1) townYes++;
      const rd = E.landRead(rec, g.econ);
      if (rd.builder >= rd.psf) residual++;
    }
    return { lots, desk, townYes, residual, set };
  }
  function sampleTownMonth() {
    const e = g.econ;
    for (const k of CLASSES) {
      T.vac[k].push(+(e.cityVac?.[k] ?? NaN).toFixed(5));
      T.rent[k].push(+(e.effRentIdx?.[k] ?? e.rentIdx[k]).toFixed(4));
      T.ask[k].push(+(e.rentIdx[k]).toFixed(4));
      T.cap[k].push(+(e.capRate?.[k] ?? NaN).toFixed(4));
    }
    T.tenY.push(+(e.indexRate ?? NaN).toFixed(4));
    T.jobs.push(Math.round(e.jobs ?? 0));
    T.rec.push((e.nat?.recM ?? 0) > 0 ? 1 : 0);
    T.cpi.push(+(e.cpi ?? 1).toFixed(5));
    // starts this month, by lot
    for (const p of e.deliveryQueue ?? []) {
      if (startSeen.has(p.id) || p.awaiting || p.startM > g.month) continue;
      startSeen.add(p.id);
      if (p.source === "player") continue;
      yearAcc.startsAll++;
      if (p.bbl && lotSet?.has(p.bbl)) { yearAcc.lotStarts++; lotSet.delete(p.bbl); }
    }
    for (const k of CLASSES) yearAcc.startsSf += e.starts?.[k] ?? 0;
    for (const l of g.lenders ?? []) {
      const c = l.chargeOffsTotal ?? 0;
      yearAcc.chargeOffs += Math.max(0, c - (coPrev[l.name] ?? 0));
      coPrev[l.name] = c;
    }
  }
  /** Every print since the last read: the newest (compsTotal - seen) rows of the rolling sheet. */
  function readComps() {
    const total = g.compsTotal ?? 0, n = total - compsSeen;
    compsSeen = total;
    if (!town || n <= 0) return;
    for (const c of (g.comps ?? []).slice(-n)) {
      if (!(c.sf > 0) || !(c.price > 0) || !(c.mv > 0)) continue;
      // the seventh field: the going-in cap on the price, off the roll that traded (comps.ts), at or under zero
      T.comps.push([c.m, c.cls, c.price, c.mv, c.distress ? 1 : 0, c.offMarket ? 1 : 0, c.capRate <= 0 ? 1 : 0]);
      yearAcc.traded++; yearAcc.tradedValue += c.price;
      const r = c.price / c.mv;
      if ((r < 0.5 || r > 2) && T.odd.length < 40) {
        const rec = E.resolveRec(parcels, g, c.bbl);
        T.odd.push({ m: c.m, bbl: c.bbl, cls: c.cls, price: c.price, mv: c.mv, cap: c.capRate, land: rec ? Math.round(E.landValue(rec, g.econ)) : null, buyer: c.buyer, seller: c.seller, distress: !!c.distress, offMarket: !!c.offMarket, forced: !!c.forced });
      }
    }
  }
  function openYear() {
    const d = deskOnLots();
    lotSet = d.set;
    yearAcc = { m0: g.month, lots: d.lots, desk: d.desk, townYes: d.townYes, residual: d.residual, lotStarts: 0, startsAll: 0, startsSf: 0, traded: 0, tradedValue: 0, chargeOffs: 0 };
  }
  function closeYear() {
    let buildings = 0, value = 0;
    for (const b of bbls) {
      const r = E.resolveRec(parcels, g, b);
      if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
      buildings++; value += E.assetValue(r, g.econ, E.initialCondition(r));
    }
    const stockSf = CLASSES.reduce((a, k) => a + (g.econ.stock?.[k] ?? 0), 0);
    const book = (g.lenders ?? []).reduce((a, l) => a + (l.anonBook ?? 0) + (l.namedBook ?? 0), 0);
    T.years.push({ ...yearAcc, m1: g.month, buildings, stockValue: Math.round(value), stockSf: Math.round(stockSf), book: Math.round(book) });
  }

  // ------------------------------------------------------------ the months
  if (town) openYear();
  for (let m = 0; m < months; m++) {
    const pending = pendingCalls(g);
    g = adv(g, parcels);
    if (g.gameOver) {
      // The world dies with cash below zero (sim.ts: the insolvency clock), and
      // the resurrection SETS cash to the stake: the money that appears is the
      // stake plus the hole it fills, so that whole amount is netted out.
      // Netting only the stake left a dead firm's unpaid bills as net worth.
      out.deaths.push({ m: g.month, cash: Math.round(g.cash), why: String(g.gameOver.reason ?? g.gameOver.cause ?? JSON.stringify(g.gameOver)).slice(0, 160) });
      injected += INJECTION - g.cash;
      g = { ...g, gameOver: null, cash: INJECTION };
    }
    readCalls(g, parcels, pending, strat, out.calls);
    const ex = g.exits ?? [];
    for (const x of ex.slice(exitsSeen)) {
      if (x.forced) out.lost.push({ m: x.soldM, bbl: x.bbl, levered: lev });
      else out.sold++;
    }
    exitsSeen = ex.length;
    cashNW += E.cashInterestMonthly(g, cashNW);
    if (town) sampleTownMonth();

    leasing();
    debtCare();
    const cands = [];
    for (const li of g.listings) {
      if (g.holdings[li.bbl]) continue;
      const info = capOf(li); if (!info || !(info.noi > 0)) continue;
      if (strat === "valueadd") { if (info.occ < 0.75 && li.ask <= info.v) cands.push({ li, info, score: info.v / li.ask }); }
      else if (li.ask <= info.v * 1.05 && info.cap >= 0.065) cands.push({ li, info, score: info.cap });
    }
    cands.sort((a, b) => b.score - a.score);
    for (const c of cands.slice(0, 3)) tryBuy(c.li, c.info);
    if (strat === "valueadd") sellLogic((h, b) => g.month - (h.boughtM ?? 0) >= 18 && E.heldOccupancy(E.resolveRec(parcels, g, b), g.econ, h) >= 0.9);
    if (probe && g.month >= 24 && (g.month - 24) % probeEvery === 0) probeSaleRoom();
    readComps();

    if (g.month % 12 === 0 || m === months - 1) {
      const n = E.netWorth(g, parcels);
      out.nw.push({ m: g.month, nw: Math.round(n), nwExInj: Math.round(n - injected), holdings: Object.keys(g.holdings).length, debt: Math.round(debtOf(g)) });
      out.cash.push({ m: g.month, nw: Math.round(cashNW) });
    }
    if (town && g.month % 12 === 0) { closeYear(); openYear(); }
    if (g.month % 60 === 0) log(`  ${strat} seed ${seed}: month ${g.month}/${months} · ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  }
  out.injected = injected;
  out.town = T;
  out.secs = Math.round((Date.now() - t0) / 1000);
  return out;
}

// ------------------------------------------------------------ CLI
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [seed, strat, months, file] = process.argv.slice(2);
  if (!file || !STRATEGIES.includes(strat)) {
    console.error(`usage: node tools/scoreboard-world.mjs <seed> <${STRATEGIES.join("|")}> <months> <out.json> [--town] [--probe]`);
    process.exit(2);
  }
  const res = await runWorld({
    seed: Number(seed), strat, months: Number(months),
    town: process.argv.includes("--town"), probe: process.argv.includes("--probe"),
    log: (s) => console.error(s),
  });
  writeFileSync(file, JSON.stringify(res));
  console.error(`  ${strat} seed ${seed}: ${months} months in ${(res.secs / 60).toFixed(1)} min -> ${file}`);
}
