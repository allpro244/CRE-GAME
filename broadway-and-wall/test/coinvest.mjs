// ONE DEED, TWO OWNERS — the fund co-invests with the sponsor (coinvest, 2026-12).
//   pnpm engine && node test/coinvest.mjs
//
// The player sets the fund's share of a deal's equity per purchase (and per
// job). A split deed is held pari passu: same price, same debt, and every
// owner-side dollar booked to it settles by share through the deed ledger
// (types.ts settleVehicleDeedFlow). Asserted, on a fund raised through the
// real road:
//   1. a 60/40 purchase: each source writes its own cheque — the fund from
//      its cash plus a call, the sponsor from cash and line;
//   2. 24 months: each month the fund's purse takes 60% of the deed's net
//      owner-side cash (+ or −), the sponsor keeps 40%;
//   3. net worth counts 40% of the deed's equity directly, the fund's 60%
//      through the GP's interest in the fund;
//   4. a sale routes 60/40;
//   5. 100% and 0% reproduce the old all-fund / all-sponsor paths exactly
//      (the retired `fundPay` flag against the new split, same seed, same
//      end state); with BASE_ENGINE=<path to a pre-coinvest bundle> the old
//      engine's own toggle is compared too;
//   6. a mandate deal bought below the fund's entitlement records an
//      allocation conflict and lowers the sponsor's standing (reputation);
//   7. a 60/40 build: the fund takes 60% of the site at the mark, the day-one
//      cheque, every equity draw and any overrun call split by share through
//      delivery, and the delivered deed is co-owned and splits its cash.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { throughRoad } = await import(join(HERE, "fund-road.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (c, m) => { console.log((c ? "OK    " : "FAIL  ") + m); if (!c) bad++; };
const K = (n) => `$${Math.round(n / 1000).toLocaleString()}K`;
const SPLIT = 0.6;
const pin = (x) => { x.reputation = { band: "Institutional", score: 45, rank: 2, of: 30, m: x.month }; x.sponsor ??= { events: [] }; };

// A fund raised the real way: 12007 is the seed the fund tests raise on.
let g0 = E.firstListings(E.newGame(12007, parcels, 20_000_000), parcels, bbls);
g0.econ.phase = "expansion"; g0.econ.creditIdx = 1;
pin(g0);
{ const r = E.raiseFund(g0); if (r.err) throw new Error(r.err); g0 = throughRoad(E, r.s, parcels, bbls, pin); }
ok(!!g0.fund && !g0.fund.settled && E.fundSplitOf(g0) === 1, `a fund closed: ${K(g0.fund.size)}, ${K(g0.fund.cash)} cash, ${K(g0.fund.uncalled)} uncalled; split defaults to 100%`);

/** An income building on the tape whose equity both purses can carry at 60/40, with a lender, else cash. */
function pickDeal(g) {
  for (const L of g.listings ?? []) {
    const rec = E.resolveRec(parcels, g, L.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea || L.ask < 1_500_000 || L.ask > 10_000_000) continue;
    for (const [prod, lev] of [["savings", 1], ["cash", 1]]) {
      const bq = E.buyQuote(g, parcels, L.bbl, L.ask, prod, lev);
      if (prod !== "cash" && !(bq.principal > 0)) continue;
      const sq = E.splitCheques(g, bq.equity, SPLIT, E.fundableNow(g, parcels));
      if (!sq.fundShort && !sq.sponsorShort) return { L, prod, lev, bq, sq };
    }
  }
  return null;
}
const net = (books, keys) => keys.reduce((a, k) => a + (books?.[k] ?? 0), 0);

// ---------------------------------------------------------------------------
// 1. THE CHEQUES
let g = structuredClone(g0);
let deal = null;
for (let m = 0; m < 12 && !deal; m++) { deal = pickDeal(g); if (!deal) { pin(g); g = E.advanceMonth(g, parcels, bbls, adjacency); } }
if (!deal) { ok(false, "no deal on the tape both purses could carry at 60/40"); process.exit(1); }
const base = structuredClone(g);   // the state the split purchase is made from — reused for 5.
const bbl = deal.L.bbl;
g.fundSplit = SPLIT;
const f0 = { cash: g.fund.cash, uncalled: g.fund.uncalled, purchase: g.fund.flows?.purchase ?? 0 };
const liq0 = g.cash - (g.loc?.balance ?? 0);
const rBuy = E.executePurchase(g, parcels, bbl, deal.L.ask, deal.prod, false, deal.lev);
ok(!rBuy.err && rBuy.s.holdings[bbl]?.fundShare === SPLIT && !rBuy.s.holdings[bbl]?.fundOwned,
  `bought ${E.resolveRec(parcels, g, bbl).address} at ${K(deal.L.ask)} (${deal.prod}) 60/40 — the deed is co-owned (${rBuy.err ?? "fundShare " + rBuy.s.holdings[bbl]?.fundShare})`);
if (rBuy.err) process.exit(1);
g = rBuy.s;
const eq = deal.bq.equity;
const fundPart = Math.round(eq * SPLIT);
const called = f0.uncalled - g.fund.uncalled;
const fromCash = f0.cash + called - g.fund.cash;
ok(fromCash === fundPart && Math.round(-(g.fund.flows.purchase - f0.purchase)) === fundPart,
  `the fund's cheque is 60% of the ${K(eq)} equity: ${K(fundPart)} = ${K(fundPart - called)} of its cash + ${K(called)} called (quoted ${K(deal.sq.fromFundCash)} + ${K(deal.sq.fundCall)})`);
ok(called === deal.sq.fundCall, `the call from LPs matches the quote (${K(called)} vs ${K(deal.sq.fundCall)})`);
const dLiq = liq0 - (g.cash - (g.loc?.balance ?? 0));
const deposits = E.depositsOn(g.holdings[bbl]);
// The sponsor's cash and line: its 40% of the equity, less the tenants' deposits that came over in cash.
ok(Math.abs(dLiq - (eq - fundPart) + (deposits - (deal.bq.deposits ?? 0))) <= 2,
  `the sponsor's cheque is the other 40%: ${K(dLiq)} from cash and line (equity ${K(eq - fundPart)}, net of ${K(deposits - (deal.bq.deposits ?? 0))} of deposits)`);
ok(E.vehicleOf(g, g.holdings[bbl])?.kind === "co" && E.fundShareOf(g, g.holdings[bbl]) === SPLIT && E.taxShare(g, g.holdings[bbl]) < 1,
  `vehicles.ts reads it as co-owned: fund share ${E.fundShareOf(g, g.holdings[bbl])}, tax share ${E.taxShare(g, g.holdings[bbl]).toFixed(3)}`);
ok(!!E.consentFor(g, g.holdings[bbl], "stake") && !!E.consentFor(g, g.holdings[bbl], "pledge") && !E.consentFor(g, g.holdings[bbl], "debt"),
  "the fund's consent: no stake, no pledge to the sponsor's facility; debt as on a fund deed");

// 6 (part). THE CONFLICT — the fund had the cash for the whole deal and got 60%.
{
  const c = g.fundConflicts ?? [];
  ok(c.length === 1 && c[0].bbl === bbl && Math.abs(c[0].fundShare - SPLIT) < 1e-9 && c[0].entitled === 1,
    `a 60% allocation of a deal the fund could fund whole is on the LPs' record (${c.length} conflict, entitled ${c[0]?.entitled})`);
  const withC = E.scoreOf(E.playerEvidence(g), g.month).score;
  const without = structuredClone(g); delete without.fundConflicts;
  const withoutC = E.scoreOf(E.playerEvidence(without), g.month).score;
  ok(withC < withoutC - 1, `...and it lowers the sponsor's standing: score ${withoutC.toFixed(1)} → ${withC.toFixed(1)}`);
  // 100% of the same deal is not a conflict.
  const all = E.executePurchase({ ...structuredClone(base), fundSplit: 1 }, parcels, bbl, deal.L.ask, deal.prod, false, deal.lev);
  ok(!all.err && !(all.s.fundConflicts?.length), "the same deal at 100% fund records nothing");
}

// ---------------------------------------------------------------------------
// 2. 24 MONTHS OF CASH, SPLIT BY SHARE
{
  let months = 0, worst = 0, seen = 0, sumX = 0, sumFund = 0;
  for (let m = 0; m < 24 && g.holdings[bbl] && !g.gameOver; m++) {
    const prev = g;
    pin(g);
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (!g.holdings[bbl] || g.fund.settled) break;
    const l = g.deedCf?.[bbl]?.cf ?? [];
    const X = l.length >= 2 && l[l.length - 2] === g.month ? l[l.length - 1] : 0;
    const dTag = (g.fund.deedTagged ?? 0) - (prev.fund.deedTagged ?? 0);
    const dSet = (g.fund.deedSettled ?? 0) - (prev.fund.deedSettled ?? 0);
    const dDeed = (g.fund.flows.deed ?? 0) - (prev.fund.flows.deed ?? 0);
    const dAdv = (g.fund.gpAdvance ?? 0) - (prev.fund.gpAdvance ?? 0);
    // The fund's share of the month, + or −, reaches its purse (or, short, a GP advance).
    // (With no GP advance moving, the settlement is all purse: flows.deed.)
    const err = Math.max(Math.abs(dTag - SPLIT * X), Math.abs(dSet - dTag), dAdv === 0 ? Math.abs(dDeed - dSet) : 0);
    worst = Math.max(worst, err);
    months++; if (X) seen++;
    sumX += X; sumFund += dDeed;
    for (const v of E.checkInvariants(g, parcels, prev)) if (v.code === "vehicle") { ok(false, `m${g.month} vehicle invariant: ${v.detail}`); break; }
  }
  ok(months === 24 && seen >= 20, `${months} months held, ${seen} with cash on the deed`);
  // Each month's split is within the rounding of its bookings (a dollar each).
  ok(worst <= 12, `every month the fund took 60% of the deed's owner-side cash (worst gap $${worst.toFixed(2)})`);
  ok(Math.abs(sumFund - SPLIT * sumX) <= 24 && Math.abs(sumX) > 1000,
    `over 24 months: deed ${K(sumX)}, the fund's purse ${K(sumFund)} (60%), the sponsor's ${K(sumX - sumFund)} (40%)`);
}

// ---------------------------------------------------------------------------
// 3. NET WORTH — 40% directly, 60% through the fund interest.
{
  const h = g.holdings[bbl];
  const v = E.ownedHoldingValue(g, parcels, h);
  const deq = v - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0);
  const nwA = E.netWorth(g, parcels);
  const g2 = structuredClone(g); delete g2.holdings[bbl];
  const nwB = E.netWorth(g2, parcels);
  const navNo = g.fund.cash;             // the fund owns nothing else (and holds no deposits)
  const gpWith = E.gpInterestInFund(g.fund, navNo + SPLIT * deq), gpWithout = E.gpInterestInFund(g.fund, navNo);
  const expect = (1 - SPLIT) * deq - E.depositsOn(h) + (gpWith - gpWithout);
  ok(Math.abs((nwA - nwB) - expect) <= 2,
    `net worth carries ${K((1 - SPLIT) * deq)} (40% of ${K(deq)}) directly and ${K(gpWith - gpWithout)} through the fund: Δ ${K(nwA - nwB)} vs ${K(expect)}`);
  const sheet = E.buildBalanceSheet(g, parcels);
  ok(Math.abs(sheet.equity - sheet.nwEngine) <= 2, `the balance sheet agrees with net worth (${K(sheet.equity)} vs ${K(sheet.nwEngine)})`);
}

// ---------------------------------------------------------------------------
// 3b. THE WIND-DOWN SETTLES THE FUND'S SHARE: the sponsor buys it in at the
// mark, or (when it cannot pay) it passes to the LPs' trust as a partner.
{
  const w = structuredClone(g);
  const h = w.holdings[bbl];
  const deq = E.ownedHoldingValue(w, parcels, h) - (h.loan?.balance ?? 0) - (h.mezz?.balance ?? 0);
  w.fund.investEndM = Math.min(w.fund.investEndM, w.month - 1);
  w.fund.lifeEndM = w.month - 24; w.fund.extendedTo = w.month;
  const buyIn0 = w.fund.flows.buyIn ?? 0;
  E.windDownFund(w, parcels);
  const paid = (w.fund.flows.buyIn ?? 0) - buyIn0;
  ok(w.fund.settled && !w.holdings[bbl].fundShare && !w.holdings[bbl].jv && Math.abs(paid - Math.round(deq * SPLIT)) <= 1,
    `wind-down: the sponsor bought the fund's 60% in at the mark for ${K(paid)} (60% of ${K(deq)}), the fund settled, the deed is the sponsor's`);
  const p = structuredClone(g);
  p.cash = -1e9; p.loc = undefined;   // a sponsor with nothing to pay with
  p.fund.investEndM = Math.min(p.fund.investEndM, p.month - 1);
  p.fund.lifeEndM = p.month - 24; p.fund.extendedTo = p.month;
  E.windDownFund(p, parcels);
  ok(p.fund.settled && p.holdings[bbl]?.jv?.share === SPLIT && !p.holdings[bbl].fundShare,
    `...and a sponsor who cannot pay hands the share to the LPs' trust as a ${Math.round((p.holdings[bbl]?.jv?.share ?? 0) * 100)}% partner`);
}

// ---------------------------------------------------------------------------
// 4. A SALE ROUTES 60/40
{
  const l = E.listForSale(g, parcels, bbl, 1, "quiet");
  ok(!l.err, `listed (${l.err ?? "ok"})`);
  const t = l.s;
  const rec = E.resolveRec(parcels, t, bbl);
  const price = Math.round(E.ownedHoldingValue(t, parcels, t.holdings[bbl]));
  const firm = E.livingRivals(t).find((r) => !r.stressMs && E.rivalCanClose(t, parcels, { ...r, cash: r.cash + 1e9 }, rec, price));
  if (firm) firm.cash += 1e9;
  t.holdings[bbl].sale.offer = { price, expiresM: t.month + 2, from: firm?.name ?? "X", firmId: firm?.id };
  const px = E.saleProceedsToSeller(t, parcels, t.holdings[bbl], price);
  const rp = E.routeProceeds(t, t.holdings[bbl], px.toSeller);
  const dep = E.depositsOn(t.holdings[bbl]);
  const fc0 = t.fund.cash, sc0 = t.cash, adv0 = t.fund.gpAdvance ?? 0;
  const mine = E.sellerCashAtClose(t, parcels, t.holdings[bbl], price);
  const a = E.acceptSaleOffer(t, parcels, bbl);
  ok(!a.err && !a.s.holdings[bbl], `sold at ${K(price)} (${a.err ?? "closed"})`);
  if (!a.err) {
    const dFund = a.s.fund.cash - fc0 + Math.max(0, adv0 - (a.s.fund.gpAdvance ?? 0));
    ok(rp.toVehicle === Math.round(px.toSeller * SPLIT) && Math.abs(dFund - rp.toVehicle) <= 2,
      `${K(px.toSeller)} to the owners: the fund took ${K(dFund)} (60% = ${K(rp.toVehicle)})`);
    const dSponsor = a.s.cash - sc0 + ((t.loc?.balance ?? 0) - (a.s.loc?.balance ?? 0));
    ok(Math.abs(dSponsor - (rp.toSponsor - px.tax - dep)) <= 3 && Math.abs(mine - (rp.toSponsor - px.tax)) <= 3,
      `the sponsor kept ${K(dSponsor)}: its 40% ${K(rp.toSponsor)} less ${K(px.tax)} tax on its own share and ${K(dep)} of deposits handed over (desk quoted ${K(mine)})`);
    ok(px.tax < E.saleTaxQuote(t.holdings[bbl], price, t).tax || px.tax === 0, `the sponsor is taxed on its share only (${K(px.tax)} of a whole-deed ${K(E.saleTaxQuote(t.holdings[bbl], price, t).tax)})`);
  }
}

// ---------------------------------------------------------------------------
// 5. 100% AND 0% ARE THE OLD PATHS
{
  const run = (Eng, s, edit) => {
    let x = structuredClone(s); edit(x);
    const r = Eng.executePurchase(x, parcels, bbl, deal.L.ask, deal.prod, false, deal.lev);
    if (r.err) return { err: r.err };
    x = r.s;
    for (let m = 0; m < 12 && !x.gameOver; m++) { pin(x); x = Eng.advanceMonth(x, parcels, bbls, adjacency); }
    delete x.fundPay; delete x.fundSplit; delete x.fundConflicts;
    // The conflict's news line is the one thing a 0% split adds by design.
    x.news = x.news.filter((n) => !/Allocation conflict/.test(n.text));
    return { x };
  };
  const strip = (s) => { const c = structuredClone(s); delete c.fundSplit; delete c.fundPay; return c; };
  const same = (a, b) => JSON.stringify(a.x) === JSON.stringify(b.x);
  const legacy1 = run(E, strip(base), (x) => { x.fundPay = true; });
  const new1 = run(E, strip(base), (x) => { x.fundSplit = 1; });
  ok(!legacy1.err && !new1.err && new1.x.holdings[bbl]?.fundOwned && same(legacy1, new1), "100%: the retired fundPay flag and the new split reach the same end state after 12 months, a fund deed");
  const legacy0 = run(E, strip(base), (x) => { x.fundPay = false; });
  const new0 = run(E, strip(base), (x) => { x.fundSplit = 0; });
  ok(!legacy0.err && !new0.err && !new0.x.holdings[bbl]?.fundOwned && !new0.x.holdings[bbl]?.fundShare && same(legacy0, new0), "0%: the same, a sponsor deed");
  if (process.env.BASE_ENGINE) {
    const B = await import(resolve(process.env.BASE_ENGINE));
    // The pre-coinvest engine knows only the toggle and no conflicts; its reputation pass never saw one.
    const old1 = run(B, strip(base), (x) => { x.fundPay = true; });
    const old0 = run(B, strip(base), (x) => { x.fundPay = false; });
    ok(same(old1, new1), "100%: the pre-coinvest engine's fundPay=true and today's 100% split reach the same end state");
    // At 0% today's engine records an allocation conflict; strip it and the reputation it moves to compare the rest.
    // (the reputation pass prints the moved score as news: that line is the conflict's consequence, nothing else)
    const deRep = (r) => { const c = structuredClone(r.x); delete c.reputation; delete c.sponsor; c.news = c.news.filter((n) => !/^Reputation /.test(n.text)); return { x: c }; };
    const agree = same(deRep(old0), deRep(new0));
    if (!agree) {
      const a = deRep(old0).x, b = deRep(new0).x;
      const diff = Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
      console.log("      keys that differ: " + diff.join(", "));
      if (diff.includes("news")) {
        const ta = new Set(a.news.map((n) => n.text)), tb = new Set(b.news.map((n) => n.text));
        for (const t of ta) if (!tb.has(t)) console.log("      old only: " + t.slice(0, 160));
        for (const t of tb) if (!ta.has(t)) console.log("      new only: " + t.slice(0, 160));
      }
    }
    ok(agree, "0%: the pre-coinvest engine's fundPay=false and today's 0% split agree outside the record of the conflict");
  }
}

// ---------------------------------------------------------------------------
// 7. A 60/40 BUILD
{
  let d = structuredClone(g0);
  d.fundSplit = 0;
  let lot = null;
  for (let m = 0; m < 24 && !lot; m++) {
    for (const L of d.listings) {
      const rec = E.resolveRec(parcels, d, L.bbl);
      if (!rec || rec.class !== "land" || L.ask > 3e6 || rec.lotArea < 4000) continue;
      const r = E.executePurchase(d, parcels, L.bbl, L.ask, "cash", false, 1);
      if (!r.err && r.s.holdings[L.bbl]) { d = r.s; lot = L.bbl; break; }
    }
    if (!lot) { pin(d); d = E.advanceMonth(d, parcels, bbls, adjacency); }
  }
  ok(!!lot, `bought a lot on the sponsor's own account (${lot})`);
  if (lot) {
    const q = E.siteShareQuote(d, parcels, lot, SPLIT);
    const t = E.fundTakesSiteShare(d, parcels, lot, SPLIT);
    ok(!t.err && t.s.holdings[lot].fundShare === SPLIT && Math.abs((d.fund.cash + d.fund.uncalled) - (t.s.fund.cash + t.s.fund.uncalled) - q.price) <= 1,
      `the fund bought 60% of the site at the mark: ${K(q.price)} of ${K(q.equity)} equity (${t.err ?? "co-owned"})`);
    d = t.s;
    let best = null;
    for (const u of ["multifamily", "office", "retail"]) for (const fl of [3, 5, 8, 12]) {
      const p = E.planDevelopment(d, parcels, lot, u, fl, 0.6, "gmp");
      if (p && p.equity > 0 && p.equity < 0.5 * (d.fund.cash + d.fund.uncalled) && (!best || p.costTotal > best.p.costTotal)) best = { u, fl, p };
    }
    ok(!!best, `a job plans on the lot (${best ? `${best.u} ${best.fl} fl, equity ${K(best.p.equity)}` : "none"})`);
    if (best) {
      const pre = d;
      const r = E.startDevelopment(d, parcels, lot, best.u, best.fl, 0.6, "gmp");
      ok(!r.err, `ground broken on the co-owned lot (${r.err ?? "ok"})`);
      if (!r.err) {
        d = r.s;
        // The month's entry on the deed's ledger, before and after the close
        // (the lot may have been bought earlier the same month).
        const entry = (st) => { const l = st.deedCf?.[lot]?.cf ?? []; return l.length >= 2 && l[l.length - 2] === d.month ? l[l.length - 1] : 0; };
        const Xc = entry(d) - entry(pre);
        const dTag = (d.fund.deedTagged ?? 0) - (pre.fund.deedTagged ?? 0);
        ok(Xc < 0 && Math.abs(dTag - SPLIT * Xc) <= 6, `the day-one cheque splits: ${K(-Xc)} at close, the fund's ${K(-dTag)} (60%)`);
        let months = 0, worst = 0, draws = 0, drawFund = 0, delivered = -1, after = 0, afterX = 0, afterFund = 0;
        for (let m = 0; m < 60 && !d.gameOver && d.holdings[lot] && after < 12; m++) {
          const prev = d;
          pin(d);
          d = E.advanceMonth(d, parcels, bbls, adjacency);
          if (!d.holdings[lot] || d.fund.settled) break;
          const l = d.deedCf?.[lot]?.cf ?? [];
          const X = l.length >= 2 && l[l.length - 2] === d.month ? l[l.length - 1] : 0;
          const dT = (d.fund.deedTagged ?? 0) - (prev.fund.deedTagged ?? 0);
          worst = Math.max(worst, Math.abs(dT - SPLIT * X));
          months++;
          const building = !!prev.developments?.[lot];
          if (building && X < 0) { draws += -X; drawFund += -dT; }
          if (building && !d.developments?.[lot]) delivered = d.month;
          if (!building && !d.developments?.[lot]) { after++; afterX += X; afterFund += dT; }
          for (const v of E.checkInvariants(d, parcels, prev)) if (v.code === "vehicle") { ok(false, `m${d.month} vehicle invariant: ${v.detail}`); break; }
        }
        ok(delivered >= 0, `delivered at month ${delivered} after ${months} months`);
        ok(draws > 0 && Math.abs(drawFund - SPLIT * draws) <= months * 6, `equity draws and calls through delivery: ${K(draws)}, the fund's ${K(drawFund)} (60%)`);
        ok(worst <= 12, `every month of the job split 60/40 (worst gap $${worst.toFixed(2)})`);
        ok(d.holdings[lot]?.fundShare === SPLIT, `the delivered deed is co-owned at 60% (${d.holdings[lot]?.fundShare})`);
        ok(after >= 6 && Math.abs(afterFund - SPLIT * afterX) <= after * 6, `${after} months after delivery: deed ${K(afterX)}, the fund's ${K(afterFund)} (60%)`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// A save from before the split loads with the slider where the switch was.
{
  const on = E.migrateSaveState({ ...structuredClone(g0), fundSplit: undefined, fundPay: true });
  const off = E.migrateSaveState({ ...structuredClone(g0), fundSplit: undefined, fundPay: false });
  ok(on.fundSplit === 1 && off.fundSplit === 0 && on.fundPay === undefined, "an old save's fundPay on loads as 100%, off as 0%");
}

console.log(bad ? `\nFAIL — ${bad}` : "\nPASS — the fund and the sponsor co-own a deed pari passu, and the LPs see the allocation");
process.exit(bad ? 1 : 0);
