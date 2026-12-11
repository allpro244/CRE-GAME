// NAMED COMPETITORS PAY FOR CONSTRUCTION AND FORECLOSURE CURES.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log("\nRIVAL ECONOMIC PARITY\n");

{
  const g = E.newGame(98211, parcels);
  const r = g.rivals[0];
  r.cash = 0;
  r.debt = 100_000;
  g.month = 5;
  g.cityJobs = [{
    bbl: r.bbls[0] ?? Object.keys(parcels)[0],
    use: "office", sf: 20_000, floors: 5, startM: 0, deliverM: 10,
    firmId: r.id, cost: 1_000_000, spent: 0, equityLeft: 0,
    debt: 100_000, commitment: 100_000, ratePct: 8,
  }];
  E.fundJobs(g);
  check(g.cityJobs[0].orphaned === true,
    "rival job stops when commitment is exhausted and sponsor cannot fund the call");
  check((g.cityJobs[0].debt ?? 0) <= (g.cityJobs[0].commitment ?? 0),
    "rival construction debt never exceeds its commitment");
}

{
  const g = E.newGame(98212, parcels);
  const r = g.rivals.find((x) => x.bbls.length) ?? g.rivals[0];
  const bbl = r.bbls[0] ?? Object.keys(parcels)[0];
  if (!r.bbls.includes(bbl)) r.bbls.push(bbl);
  r.cash = 200_000;
  r.stressMs = 0;
  g.lenders = [];
  g.bankFcls = [{
    bbl, lender: "Harbor National", firmId: r.id, firm: r.name,
    debt: 1_000_000, noticedM: 20, saleM: 30,
  }];
  const before = r.cash;
  E.tickBankForeclosures(g, parcels);
  check(!g.bankFcls.some((x) => x.bbl === bbl), "funded rival foreclosure reinstates");
  check(before - r.cash === 80_000, "rival actually pays the 8% cure rather than winning a free lottery");
}

{
  const g = E.newGame(98213, parcels);
  const r = g.rivals[0];
  r.cash = 20_000_000;
  r.debt = 1_000_000;
  g.month = 1;
  g.cityJobs = [{
    bbl: r.bbls[0] ?? Object.keys(parcels)[0],
    use: "office", sf: 200_000, floors: 20, startM: 0, deliverM: 10,
    firmId: r.id, cost: 100_000_000, spent: 0, equityLeft: 0,
    debt: 1_000_000, commitment: 70_000_000, ratePct: 8,
    lender: "Regional Bank", repudiatedM: 0, replaceM: 0,
  }];
  E.fundJobs(g);
  check(g.cityJobs[0].repudiatedM !== undefined,
    "replacement lender refuses a facility whose total sources cannot finish the rival job");
}

{
  const g = E.newGame(98214, parcels);
  const r = g.rivals[0];
  r.mktOcc = 0.88;
  r.occ = 0.72;
  const source = Object.values(parcels).find((x) => x.class !== "land" && x.bldgArea > 0);
  const low = { ...source, demandScore: 12 };
  const high = { ...source, demandScore: 92 };
  const markedLow = E.markAsset(g, r, low);
  const markedHigh = E.markAsset(g, r, high);
  const baseLow = E.assetValue(low, g.econ, E.assetGrade(r, low));
  const baseHigh = E.assetValue(high, g.econ, E.assetGrade(r, high));
  const lowScale = markedLow.v / Math.max(1, baseLow);
  const highScale = markedHigh.v / Math.max(1, baseHigh);
  check(lowScale < highScale,
    "portfolio stress penalizes a weak rival asset more than a strong one");
}

// ONE RULEBOOK FOR IDLE CASH (playtest F6). A competitor's cash earns what
// the player's earns — the operating account at the bank's deposit rate, the
// rest in bills (lenders.ts cashInterestMonthly) — and it pays the same office
// whether or not it owns anything (sim.ts firmOverheadMonthly). The street
// used to earn the bill rate on its whole balance, untaxed, and an empty firm
// paid no overhead, so its $2.5M compounded at ~3.4% while the player's made
// 1.3%.
{
  const emptyFirm = (seed, cash, month) => {
    const g = E.newGame(seed, parcels);
    g.econ.nat.policy = 5;
    const r = g.rivals.find((x) => x.failedM === undefined && !x.builderProf && !(g.cityJobs ?? []).some((j) => j.firmId === x.id));
    for (const [b, l] of Object.entries(g.cityLoans ?? {})) if (l.obligorId === r.id) delete g.cityLoans[b];
    r.bbls = []; r.debt = 0; r.lineBal = 0; r.basis = 0; r.extendedTo = {}; r.stressMs = 0;
    r.cash = cash; g.month = month;
    return { g, r };
  };
  const busy = (g, r) => r.bbls.length > 0 || (g.cityJobs ?? []).some((j) => j.firmId === r.id);
  // An ordinary month, under the distribution floor: the change in the account
  // is the month's interest less the office, to the dollar.
  {
    const { g, r } = emptyFirm(98213, 600_000, 5);
    const c0 = r.cash;
    const office = E.firmOverheadMonthly({ ...g, prevGav: 0 }, parcels);
    const want = Math.round(E.cashInterestMonthly(g, c0)) - office;
    E.tickRivals(g, parcels);
    const on5m = Math.round(E.cashInterestMonthly(g, 5e6));
    check(office > 0 && on5m > 0, `the office and the interest are real numbers ($${office}/mo; $${on5m}/mo on $5M)`);
    check(busy(g, r) || r.cash - c0 === want,
      `an empty firm's month is the player's rule: interest less the office ($${(r.cash - c0).toLocaleString()} against $${want.toLocaleString()})`);
  }
  // A December: the interest is taxed, net of the office, as the player's is
  // (sim.ts: depositInterestYr is ordinary income, last year's G&A deductible).
  {
    const { g, r } = emptyFirm(98213, 3_000_000, 12);
    const c0 = r.cash, t0 = r.taxPaid ?? 0;
    const office = E.firmOverheadMonthly({ ...g, prevGav: 0 }, parcels);
    const want = Math.round((E.cashInterestMonthly(g, c0) * 12 - office * 12) * E.INCOME_TAX_RATE);
    E.tickRivals(g, parcels);
    const paid = (r.taxPaid ?? 0) - t0;
    check(busy(g, r) || (want > 0 && Math.abs(paid - want) <= 1),
      `an empty firm's deposit interest is taxed, net of overhead, like the player's ($${paid.toLocaleString()} paid against $${want.toLocaleString()})`);
  }
  // An empty, debt-free firm that cannot pay next month's office closes it;
  // the office alone must not walk a firm with no creditor through the debt
  // arrears calendar (no "fell behind on its debt", no negative balance).
  {
    const { g, r } = emptyFirm(98213, 1_000, 5);
    r.uncalled = 0;
    E.tickRivals(g, parcels);
    check(busy(g, r) || (r.failedM === g.month && r.endReason === "woundUp" && !(r.stressMs > 0) && r.cash >= 0),
      `an empty firm that cannot pay its office winds up instead of falling into arrears (end ${r.endReason ?? "none"}, arrears ${r.stressMs ?? 0}, cash $${Math.round(r.cash).toLocaleString()})`);
  }
}

// INFORMATION: A FIRM READS YOUR DEED FROM THE STREET UNTIL YOU DISCLOSE IT
// (COMPETITOR_AUDIT.md Q4; value.ts asOutsider). A firm pricing a call on a
// building you have not offered read your true rent roll and condition. Now its
// number cannot move with your roll until you are selling (h.sale), and moves
// with it once the paper has gone over.
{
  const { bbls, adjacency } = loadCity(0, E.normalizeParcels);
  let g = E.firstListings(E.newGame(4242, parcels, 400_000_000), parcels, bbls);
  let mine = null;
  for (const li of [...g.listings].sort((a, b) => b.ask - a.ask)) {
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || rec.class === "multifamily") continue;
    const b = E.buyListing(g, parcels, li.bbl, "cash");
    if (!b.err && b.s.holdings[li.bbl]?.tenants?.length) { g = b.s; mine = li.bbl; break; }
  }
  check(!!mine, `bought a let commercial building to test (${mine ?? "none"})`);
  if (mine) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    const rec = E.resolveRec(parcels, g, mine);
    const firm = E.livingRivals(g).find((r) => E.asOutsider(() => E.firmMaxPrice(g, r, rec, parcels)) > 0);
    check(!!firm, `a firm prices the building from the street (${firm?.name ?? "none"})`);
    if (firm) {
      const h = g.holdings[mine];
      const read = (hold) => { const s2 = structuredClone(g); s2.holdings[mine] = hold; return E.asOutsider(() => E.firmMaxPrice(s2, firm, rec, parcels)); };
      const full = read(h), empty = read({ ...h, tenants: [], condIdx: 0.2 });
      check(full > 0 && full === empty, `before you disclose, its number does not move with your roll or condition (${Math.round(full)} let vs ${Math.round(empty)} empty and worn)`);
      const sale = { ask: Math.round(full), listedM: g.month, mode: "marketed" };
      const fullS = read({ ...h, sale }), emptyS = read({ ...h, tenants: [], condIdx: 0.2, sale });
      check(fullS !== emptyS, `once you are selling, it reads your paper (${Math.round(fullS)} let vs ${Math.round(emptyS)} empty and worn)`);
      // your own desks still read your own building as it is
      const own = E.inPlace(rec, g, mine, full).noi, ownEmpty = E.inPlace(rec, { ...g, holdings: { ...g.holdings, [mine]: { ...h, tenants: [] } } }, mine, full).noi;
      check(own !== ownEmpty, `outside a firm's read, your desk reads your own roll (NOI ${Math.round(own)} let vs ${Math.round(ownEmpty)} empty)`);
    }
  }
}

// ...AND A FUND THAT RINGS ABOUT A SLICE OF YOUR BOOK (portfolio.ts, the
// unsolicited approach) values it the same way: deed by deed on its own
// underwriting, from the street (propmarket.ts packageBids under asOutsider).
// It was your own appraisal times a drawn premium, on deeds picked by your
// true occupancy.
{
  const { bbls, adjacency } = loadCity(0, E.normalizeParcels);
  let g = E.firstListings(E.newGame(4242, parcels, 900_000_000), parcels, bbls);
  const mine = [];
  for (const li of [...g.listings].sort((a, b) => b.ask - a.ask)) {
    if (mine.length >= 3) break;
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || rec.class === "multifamily") continue;
    const b = E.buyListing(g, parcels, li.bbl, "cash");
    if (!b.err && b.s.holdings[li.bbl]?.tenants?.length) { g = b.s; mine.push(li.bbl); }
  }
  check(mine.length >= 2, `bought let commercial buildings for a slice (${mine.length})`);
  if (mine.length >= 2) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    const strip = () => { const s2 = structuredClone(g); for (const b of mine) s2.holdings[b] = { ...s2.holdings[b], tenants: [], condIdx: 0.2 }; return s2; };
    const top = (s2, out = true) => { const f = () => E.packageBids(s2, parcels, mine); return (out ? E.asOutsider(f) : f())[0]; };
    const full = top(g), empty = top(strip());
    check(!!full && full.max > 0, `a firm values the slice from the street (${full ? full.r.name + " " + Math.round(full.max) : "no bid"})`);
    if (full) {
      check(!!empty && empty.r.id === full.r.id && empty.max === full.max, `its number does not move with your rolls (${Math.round(full.max)} let vs ${Math.round(empty?.max ?? 0)} empty and worn)`);
      // can fail: read without the outsider scope, it moves
      const inF = top(g, false), inE = top(strip(), false);
      check(!inF || !inE || inF.max !== inE.max, `the check can fail: inside, the rolls move it (${Math.round(inF?.max ?? 0)} vs ${Math.round(inE?.max ?? 0)})`);
    }
  }
}

// LETTING: A FIRM'S PULL ON TENANTS IS NOT ITS OWN RECORD (rivals.ts leaseW,
// 2026-12-11). Your buildings draw at the market's pace (care 1); a firm's
// drew 1 / edge.leaseMonths, the record of the lettings that draw produced.
// Force every firm's record to "lets in half the market's time" and tick: no
// firm may pull more than the market's pace.
{
  const { bbls, adjacency } = loadCity(0, E.normalizeParcels);
  let g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  for (let i = 0; i < 3; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
  for (const r of E.livingRivals(g)) { const m = E.mindOf(g, r); r.mind = { ...m, edge: { ...m.edge, leaseMonths: 0.5 } }; }
  E.tickRivals(g, parcels);
  const ws = E.livingRivals(g).map((r) => r.leaseW).filter((w) => w !== undefined);
  const top = Math.max(...ws);
  check(ws.length > 0 && top <= 1, `a record of fast letting does not pull more tenants than the market's pace (${ws.length} firms, highest draw ${top.toFixed(2)})`);
}

// CREDIT: IN A SHUT MARKET A FIRM BORROWS WHAT THE DESKS WRITE, LIKE YOU
// (rivals.ts acquisitionLoan / packageFinance, 2026-12-11). The desks already
// size the squeeze (streetRefiProceeds: the windows, the standards, their
// appetite); firms also took a flat 0.82 off their own leverage under
// creditIdx 0.8, which no quote of yours ever did. With credit shut, a firm's
// acquisition loan is the desks' quote at its own covenant, on a deal where
// that covenant binds.
{
  const { bbls, adjacency } = loadCity(0, E.normalizeParcels);
  let g = E.firstListings(E.newGame(4242, parcels), parcels, bbls);
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  g.econ.creditIdx = 0.7;
  let hit = null;
  outer: for (const li of g.listings) {
    const rec = E.resolveRec(parcels, g, li.bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const noi = Math.max(0, E.inPlace(rec, g, li.bbl, li.ask).noi);
    if (!(noi > 0)) continue;
    for (const r of E.livingRivals(g)) {
      const cap = E.dealLtvCap(g, r);
      const q = E.streetRefiProceeds(g, li.ask, noi, cap);
      if (q.binding !== "their own covenant") continue;
      hit = { r, li, q }; break outer;
    }
  }
  check(!!hit, `a deal where a firm's own covenant binds, credit shut (${hit ? hit.r.name : "none"})`);
  if (hit) {
    const { debt } = E.packageFinance(g, parcels, hit.r, [hit.li.bbl], hit.li.ask);
    check(debt === Math.min(hit.li.ask, hit.q.principal), `its loan is the desks' quote at its covenant ($${Math.round(debt).toLocaleString()} vs $${Math.round(hit.q.principal).toLocaleString()})`);
  }
}

console.log("");
process.exit(bad ? 1 : 0);
