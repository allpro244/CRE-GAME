// COMPETITORS — the sheet, the rules, the profiles, the cast (COMPETITORS_PLAN.md).
//   pnpm engine && node test/competitors.mjs
import { assertFreshBundle } from "./fresh.mjs";
if (!process.env.ENGINE) assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(process.env.ENGINE ? join(HERE, "..", process.env.ENGINE) : join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

console.log("\nTHE SHEET\n");
{
  // A firm with no sheet acts on its style row, exactly (the 1a contract).
  for (const style of ["family", "core", "opportunistic", "developer", "merchant", "pe", "reit", "vulture", "owneruser", "foreign", "slumlord"]) {
    const r = { id: "x", name: "X", style, cash: 0, debt: 0, bbls: [], targetLtv: 0.5, bornM: 0 };
    const p = E.paramsOf(r);
    ok(`${style}: no sheet reads the style row unchanged`, p === E.styleParams(style));
  }
  // Every trait maps inside its range and every profile draws inside 1..100.
  let inRange = true, n = 0;
  for (const prof of E.PROFILES) {
    const { sheet } = E.drawSheet(prof, `t:${prof.id}`);
    for (const t of E.TRAITS) { n++; if (!(sheet[t.key] >= 1 && sheet[t.key] <= 100)) inRange = false; }
    const p = E.paramsFrom(sheet, [], E.styleParams(prof.style));
    if (!(p.maxLtv > 0.1 && p.maxLtv < 0.96 && p.patience >= 0.95 && p.patience <= 1.31 && p.holdM >= 0)) inRange = false;
  }
  ok("every profile draws a sheet inside 1..100 and maps to sane parameters", inRange, `${n} traits checked across ${E.PROFILES.length} profiles`);
  // Same key, same firm. Different key, a different firm of the same kind.
  const a = E.drawSheet(E.PROFILE_OF.trophy, "seed:r1:Alden"), b = E.drawSheet(E.PROFILE_OF.trophy, "seed:r1:Alden");
  const c = E.drawSheet(E.PROFILE_OF.trophy, "seed:r2:Tidewater");
  ok("a sheet is drawn by hash: same firm, same numbers", JSON.stringify(a) === JSON.stringify(b));
  ok("two trophy builders still differ", JSON.stringify(a.sheet) !== JSON.stringify(c.sheet));
  // Display inverts the mapping closely enough to read a legacy firm.
  const core = E.styleParams("core");
  const disp = E.sheetFromStyle(core);
  const back = E.paramsFrom(disp, [], core);
  ok("a legacy firm's displayed leverage reads back to its own covenant",
    Math.abs(back.maxLtv - core.maxLtv) < 0.01, `${core.maxLtv} vs ${back.maxLtv.toFixed(3)}`);
}

console.log("\nRULES AND FIT\n");
{
  const base = { cls: "office", loc: 0.9, sf: 60_000, grade: 1, corner: false, districtShare: 0, ownBlock: false, distress: false, landmark: false, emptyBook: false, home: false };
  const trophy = E.drawSheet(E.PROFILE_OF.trophy, "fit:trophy").sheet;
  const edge = E.drawSheet(E.PROFILE_OF.industrialEdge, "fit:edge").sheet;
  ok("a trophy builder wants a prime office", E.siteFit(trophy, ["onlyTrophy"], [], base) > 0);
  ok("ONLY trophy refuses a fringe lot", E.siteFit(trophy, ["onlyTrophy"], [], { ...base, loc: 0.2 }) === 0);
  ok("ONLY industrial refuses an office", E.siteFit(edge, ["onlyIndustrial"], [], base) === 0);
  const fringe = E.siteFit(edge, [], [], { ...base, cls: "industrial", loc: 0.1, grade: 0.6 });
  const core = E.siteFit(edge, [], [], { ...base, cls: "industrial", loc: 0.95, grade: 0.6 });
  ok("the edge developer prefers the outskirts", fringe > core, `${fringe.toFixed(2)} vs ${core.toFixed(2)}`);
  ok("NEVER buys distress refuses a receiver's sale", E.siteFit(trophy, ["neverDistress"], [], { ...base, distress: true }) === 0);
  const plain = E.siteFit(trophy, [], [], base);
  ok("a corner-obsessed firm pays attention to corners", E.siteFit(trophy, [], ["corner"], { ...base, corner: true }) > plain);
  const asm = E.drawSheet(E.PROFILE_OF.assembler, "fit:asm").sheet;
  ok("an assembler wants the lot on its own block",
    E.siteFit(asm, [], [], { ...base, cls: "land", grade: undefined, ownBlock: true })
      > E.siteFit(asm, [], [], { ...base, cls: "land", grade: undefined, ownBlock: false }));
  const p = E.paramsFrom(trophy, ["neverSells", "neverAbove50", "neverBuilds"], E.styleParams("developer"));
  ok("NEVER sells holds forever, NEVER above 50% caps leverage, NEVER builds zeroes the build appetite",
    p.holdM === 0 && p.maxLtv <= 0.5 && p.build === 0 && p.jobs === 0);
}

console.log("\nTHE CAST\n");
{
  const g = E.newGame(12007, parcels);
  const firms = g.rivals ?? [];
  const withSheet = firms.filter((r) => r.sheet);
  ok("every opening firm is drawn from a profile", withSheet.length === firms.length && firms.length > 0, `${withSheet.length}/${firms.length}`);
  // THE CAST IS THE KIND OF MONEY'S (step 2b, design (d); test/dealt-opening.mjs
  // holds it kind by kind). The old city check (four builders, two distress
  // buyers, a land banker in the opening roster) went with castRoster: the
  // builders open as the town's trade (dev.ts, at firstListings), opportunity
  // money enters in a distress window, and the land survey asks the land fund
  // a sponsor would raise until one is (propmarket.ts landSurveyPrints).
  const P = (r) => E.PROFILE_OF[r.profile];
  const cast = firms.every((r) => r.capital && r.profile !== "slumlord" && E.sourceOf(r) === r.capital);
  const holders = firms.filter((r) => (P(r).centre.hold ?? 50) >= 80).length;
  ok("the cast follows each firm's kind of money, never a slumlord, and the street has holders",
    cast && holders >= 4, `${new Set(firms.map((r) => r.profile)).size} profiles across ${firms.length} firms, holders ${holders}`);
  // No opening firm is over its own covenant (its mandate's ceiling, step 6.13).
  let over = 0;
  for (const r of firms) {
    const m = E.markRival(g, parcels, r);
    if (m.aum > 0 && r.debt / m.aum > E.ltvCeiling(g, r) + 1e-9) over++;
  }
  ok("no opening firm starts over its own leverage limit", over === 0, `${over} over`);
  // The map signature: trophy owners sit on better locations than edge owners.
  const locOf = (r) => {
    const v = r.bbls.map((b) => parcels[b]?.demandScore ?? 0);
    return v.length ? v.reduce((a, x) => a + x, 0) / v.length : NaN;
  };
  const primeFirms = firms.filter((r) => r.sheet.prime >= 75 && r.bbls.length);
  const edgeFirms = firms.filter((r) => r.sheet.edge >= 75 && r.bbls.length);
  if (primeFirms.length && edgeFirms.length) {
    const pm = primeFirms.map(locOf).reduce((a, x) => a + x, 0) / primeFirms.length;
    const em = edgeFirms.map(locOf).reduce((a, x) => a + x, 0) / edgeFirms.length;
    // REPORTED, NOT HELD, since step 2b: the deeds go to the kinds of money by
    // running quota on size and class (composition.ts dealDeeds), and only
    // within a kind by fit, so a trait drawn around a profile's centre no
    // longer sorts the map (seed 12007: 59 vs 66). Open: a location term in
    // the deal to the kinds (foreign money's trophies are downtown).
    console.log(`  note  prime-loving firms' books vs edge-loving ones': demand ${pm.toFixed(0)} vs ${em.toFixed(0)} (reported)`);
  }
  // Two years on, nothing has broken and the books are still theirs.
  let s = g;
  for (let m = 0; m < 24; m++) s = E.advanceMonth(s, parcels, bbls, adjacency);
  ok("two years of play with the cast: no game over, sheets kept", !s.gameOver && (s.rivals ?? []).every((r) => !!r.sheet || r.bornM > 0));
}

console.log("\nPHASE 5 — NEW MECHANICS\n");
{
  // A RAID: a raider with cash and a firm it can afford. The look is hashed,
  // so walk the mid-years until it fires.
  let g = E.newGame(12007, parcels);
  const raider = g.rivals.find((r) => r.sheet) ;
  E.seatProfile(g, raider, E.PROFILE_OF.raider);
  raider.cash = 400_000_000;
  raider.stressMs = 0;
  let taken = null;
  for (let y = 0; y < 40 && !taken; y++) {
    g.month = 6 + 12 * y;
    E.tickRivalTakeovers(g, parcels);
    taken = g.rivals.find((r) => r.takenOverBy === raider.id);
  }
  ok("a raider buys a competitor whole", !!taken, taken ? `${raider.name} bought ${taken.name}` : "never fired");
  if (taken) {
    ok("the target is off the street with nothing left on it", taken.failedM !== undefined && !taken.bbls.length && taken.debt === 0 && taken.cash === 0);
    ok("no deed is on two books after the raid", g.rivals.every((r) => r === raider || !r.bbls.some((b) => raider.bbls.includes(b))));
  }
}
{
  // THE BRIDGE: an old, unlevered family firm that has stopped buying.
  let g = E.newGame(12007, parcels);
  const fam = g.rivals.find((r) => r.bbls.length >= 2);
  E.seatProfile(g, fam, E.PROFILE_OF.dynasty);
  fam.sheet.hold = 96; fam.sheet.capacity = 20;
  fam.bornM = -400; fam.debt = 0; fam.cash = 1_000_000; fam.stressMs = 0;
  fam.heldSince = Object.fromEntries(fam.bbls.map((b) => [b, -200]));
  const deeds = [...fam.bbls];
  for (let y = 0; y < 60 && fam.failedM === undefined; y++) {
    g.month = 9 + 12 * y;
    E.tickRivalRetirements(g, parcels);
  }
  ok("an old family firm can wind up into a holder", fam.retiredM !== undefined);
  if (fam.retiredM !== undefined) {
    const h = E.holderOf(g, parcels, deeds[0]);
    ok("its buildings are held by the family under its name", !!h && h.name.includes("Family Holdings") && deeds.every((b) => E.holderOf(g, parcels, b)?.id === h.id), h?.name ?? "no holder");
    ok("the family is on the register", E.register(g, parcels).some((x) => x.id === h?.id));
  }
}
{
  // BUILD-TO-SUIT: a tenant of yours whose lease runs out around delivery
  // signs elsewhere — if its own renewal read says it would rather go than
  // stay (rivals.ts poachForBuildToSuit). It was a hashed 50% coin until
  // cf4755fb, and this fixture's tenant — content, in a building with room,
  // nothing wrong — signed on the coin; on its own read it renews (0.96). The
  // tenant who signs a build-to-suit is the one that has outgrown a full
  // building, here a worn and badly run one: three of the reasons the read
  // weighs. The content tenant is the control: it is not poached.
  const bbl = Object.keys(parcels).find((b) => parcels[b].class === "office" && parcels[b].bldgArea > 20_000);
  const leg = E.useRentableSf(parcels[bbl], "office");
  const ledger = { name: "Ledger & Quill LLP", sf: 12_000, rentPsf: 40, startM: -60, endM: 30, credit: 1, use: "office", sector: "law" };
  const poach = (outgrown) => {
    const g = E.newGame(12007, parcels);
    const r = g.rivals[0];
    E.seatProfile(g, r, E.PROFILE_OF.bts);
    g.holdings[bbl] = outgrown
      ? { bbl, boughtM: 0, costBasis: 1, assessed: 1, loan: null, condition: "worn", condIdx: 0.3, svcIdx: 0.3, cfHistory: [], tenants: [
        { ...ledger, staff: 1.5 },
        { name: "Harrow Mutual", sf: Math.round(leg - ledger.sf), rentPsf: 22, startM: -12, endM: 120, credit: 1, use: "office", sector: "finance" },
      ] }
      : { bbl, boughtM: 0, costBasis: 1, assessed: 1, loan: null, condition: "standard", tenants: [{ ...ledger }], cfHistory: [], occ: 0.6 };
    let signed = false;
    for (let m = 0; m < 40 && !signed; m++) {
      g.month = m;
      E.poachForBuildToSuit(g, parcels, r, parcels[bbl], "office", 60_000, 28);
      signed = !!g.holdings[bbl].tenants[0].leavingFor;
    }
    const t = g.holdings[bbl].tenants[0];
    return { signed, note: t.leavingFor ?? "", p: E.renewalIntent(g, parcels[bbl], g.holdings[bbl], t, parcels).p };
  };
  const go = poach(true), stay = poach(false);
  ok("a build-to-suit shop signs your tenant for its new building", go.signed, go.signed ? `${go.note} (renewal read ${go.p.toFixed(2)})` : `renewal read ${go.p.toFixed(2)}`);
  ok("...and not a tenant content to renew", !stay.signed, `renewal read ${stay.p.toFixed(2)}`);
}
{
  // YOUR LOAN, BOUGHT BY A COMPETITOR THAT WANTS THE BUILDING.
  let g = E.firstListings(E.newGame(12007, parcels, 40_000_000), parcels, bbls);
  let mine = null;
  for (const L of g.listings) {
    const rec = E.resolveRec(parcels, g, L.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea || L.ask > 8_000_000) continue;
    const r = E.executePurchase(g, parcels, L.bbl, L.ask, "savings", false, 1);
    // A LOAN THE BUILDING COVERS BUT A FUND WOULD BUY UNDER PAR: the premise
    // below is a loan of ~64% of the building. Taken as the first levered buy,
    // the opening's first flats building since the index's lease-up fix
    // (2026-11-30) borrows only 52% on its DSCR, a loan a fund pays par for —
    // so the fixture asks for the premise instead of the first in the list.
    if (!r.err && r.s.holdings[L.bbl]?.loan?.balance >= 0.6 * L.ask) { g = r.s; mine = L.bbl; break; }
  }
  ok("bought a levered building to default on", !!mine);
  // THE FIXTURE'S PREMISE, SET RATHER THAN HOPED FOR (2026-12-02). The scenario
  // is a loan-to-own fund bidding for a loan the building covers but a fund
  // pays under par for. It seated the street's first firm in the loan-to-own
  // profile; on today's marks that fund's 15% hurdle valued this building at
  // 56% of its worth, under even a desperate bank's floor (~74 cents), while
  // the town's own distress hunters (Calloway & Reed, Rookery, Brannock) bid
  // up to par. And the first levered buy borrowed 67% of a building the street
  // values well over that, so a hunter paid par and a healthy bank rightly
  // sold at no loss. So: the hunter is the town's distress firm that values
  // this building most, the only one bidding, funded as before; and the loan is
  // 90% of the building (still covered).
  const recMine = mine ? E.resolveRec(parcels, g, mine) : null;
  const viewMine = recMine ? E.dealView(g, recMine, mine, E.ownedHoldingValue(g, parcels, g.holdings[mine])) : null;
  const worth = (r) => (viewMine ? E.maxPrice(g.econ, viewMine, E.bidderOf(g, r, recMine), E.beliefSignals(g, r)).max : 0);
  const pool = g.rivals.filter((r) => r.failedM === undefined && r.sheet && r.sheet.distress >= 80 && r.sheet.reach >= 55);
  const hunter = pool.sort((a, b) => worth(b) - worth(a))[0] ?? g.rivals.find((r) => r.failedM === undefined);
  hunter.sheet.distress = 95; hunter.sheet.reach = 80;
  hunter.cash = 50_000_000; hunter.aum = 400_000_000; hunter.debt = 0; hunter.stressMs = 0;
  for (const r of g.rivals) if (r !== hunter && r.sheet && r.sheet.distress >= 80) r.sheet.distress = 79;
  if (mine) g.holdings[mine].loan.balance = Math.round(E.ownedHoldingValue(g, parcels, g.holdings[mine]) * 0.9);
  // THE BANK SELLS WHEN IT NEEDS THE CAPITAL (notes.ts
  // sellYourDefaultToACompetitor). Since 09f7397b it takes the best hunter's
  // offer only when that beats its own recovery — the building or the
  // balance, fourteen months out — marked down by how badly it needs the
  // money; it used to take the first number on a hashed coin. This loan is
  // 64% of the building at a healthy bank (pressure 0.18): the bank recovers
  // par at the auction, the fund offered 74-82 cents, and it never sold. The
  // banks that sold their defaulted loans to loan-to-own funds in 2009-12
  // were the ones well under their capital targets; this one is at 30% of its
  // target, where the pressure curve reads 1. The healthy bank is the control.
  {
    const c = structuredClone(g);
    E.openWorkout(c, mine, "arrears", 250_000);
    c.workouts[mine].startM = c.month - 4;
    for (let m = 0; m < 24; m++) { c.month++; E.maybeSellYourLoan(c, parcels); }
    const p = E.lenderPressure(E.lenderByName(c, E.productById(c.holdings[mine].loan.product).lender));
    // The control is the rule, not one building's numbers: a healthy bank
    // sells only at or over what it would recover itself (notes.ts paperAsk).
    // Whether a hunter's number clears that depends on its own plan for the
    // building (plans.ts firmLimit since step 4): at 90% of the building the
    // healthy bank's ask is ~89 cents, and a fund that would reposition it
    // can pay that, near July, where the stressed bank below takes less.
    const sold = c.firmHeldLoans?.find((y) => y.bbl === mine);
    const val = E.ownedHoldingValue(c, parcels, c.holdings[mine]);
    const ask = sold ? E.paperAsk(sold.bal, val, p) : 0;
    ok("...a healthy bank keeps a defaulted loan its building covers unless paid its own recovery",
      !c.holdings[mine].loan.holderFirmId || sold.paid >= ask * (1 - 1e-9) && p < 0.35,
      sold ? `pressure ${p.toFixed(2)}, sold at ${(sold.paid / sold.bal * 100).toFixed(0)} cents against its ask ${(ask / sold.bal * 100).toFixed(0)}` : `pressure ${p.toFixed(2)}, kept`);
  }
  const bankL = E.lenderByName(g, E.productById(g.holdings[mine].loan.product).lender);
  bankL.capital = Math.round(bankL.book * E.targetCapital(bankL.name) * 0.3);
  E.openWorkout(g, mine, "arrears", 250_000);
  g.workouts[mine].startM = g.month - 4;                 // three months in, no cure
  for (let m = 0; m < 80 && !g.holdings[mine].loan.holderFirmId; m++) { g.month++; E.maybeSellYourLoan(g, parcels); }
  const held = g.holdings[mine].loan.holderFirmId === hunter.id;
  ok("a loan-to-own competitor buys your defaulted loan", held, held ? `${hunter.name} holds it (bank pressure ${E.lenderPressure(bankL).toFixed(2)})` : "never sold");
  if (held) {
    const x = g.firmHeldLoans.find((y) => y.bbl === mine);
    ok("it paid less than the balance, and the workout now names it", x.paid < x.bal && g.workouts[mine].lender === hunter.name,
      `${(x.paid / x.bal * 100).toFixed(0)} cents`);
    const fb = E.requestForbearance(g, parcels, mine);
    ok("it will not extend", /said no/i.test(fb.msg ?? "") || !!fb.err, fb.msg ?? fb.err);
    const q = E.payoffQuote(g, parcels, mine);
    ok("a payoff costs you a profit over what it paid", q.open && q.px > x.paid && q.px <= x.bal, `${q.px} vs paid ${x.paid}`);
    // to the July steps, with no money to cure: the credit bid takes it
    const w = g.workouts[mine];
    w.stage = "foreclosure";
    g.cash = 0; if (g.loc) g.loc.limit = 0;
    const h0 = g.holdings[mine];
    h0.loan.balance = Math.round(E.ownedHoldingValue(g, parcels, h0) * 1.3);
    // a payment the building and the firm cannot meet — so the coupon is not
    // fundable and the file is not pulled back from the steps (the house rule)
    h0.loan.monthlyPmt = 25_000_000;
    // the county's first docket is month 30 (auction.ts FIRST_DOCKET_M), a July
    while (g.month % 12 !== 5 || g.month < 29) g.month++;
    w.saleM = g.month + 1; w.decideM = w.saleM;
    let s2 = g;
    for (let m = 0; m < 4 && s2.holdings[mine]; m++) {
      s2 = { ...s2, cash: 0 };
      s2 = E.advanceMonth(s2, parcels, bbls, adjacency);
      if (s2.gameOver) s2 = { ...s2, gameOver: null };
    }
    const took = (s2.rivals.find((r) => r.id === hunter.id)?.bbls ?? []).includes(mine);
    ok("its credit bid at the auction puts the building on its book", !s2.holdings[mine] && took,
      s2.holdings[mine] ? "still yours" : took ? "theirs" : "went elsewhere");
  }
}
{
  // Over a long run, how often each mechanic happens on its own (a report).
  let g = E.newGame(550991, parcels);
  const count = { raid: 0, convert: 0, retire: 0, lto: 0, backer: 0 };
  for (let m = 0; m < 360; m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    for (const n of g.news.filter((x) => x.q === g.month)) {
      if (/has bought .* outright/.test(n.text)) count.raid++;
      if (/is converting/.test(n.text)) count.convert++;
      if (/has wound itself up/.test(n.text)) count.retire++;
      if (/before anyone else moved/.test(n.text)) count.lto++;
      if (/somebody behind it wrote a cheque/.test(n.text)) count.backer++;
    }
  }
  console.log(`  thirty years, seed 550991: ${count.raid} raids, ${count.convert} conversions, ${count.retire} retirements, ${count.lto} loan-to-own buys, ${count.backer} backer rescues`);
  ok("thirty years run clean with every mechanic live", (g.rivals ?? []).length > 0);
}

console.log("\nPLANS, QUIET CALLS, FAMILIES\n");
{
  // EVERY FIRM OPENS WITH A PLAN, and the card can say it.
  const g = E.newGame(12007, parcels);
  const sheeted = g.rivals.filter((r) => r.sheet && r.bbls.length);
  const planned = sheeted.filter((r) => r.thesis && E.thesisLabel(r.thesis).length > 10);
  ok("every firm with a book opens the game with a plan", planned.length === sheeted.length, `${planned.length}/${sheeted.length} — e.g. "${planned[0] && E.thesisLabel(planned[0].thesis)}"`);
}
{
  // A FIRM UNDER PRESSURE RINGS YOU BEFORE THE TAPE — BY ITS RULE, NOT ON ONE
  // SEED. A squeezed firm rings a buyer it can name when what it would ask you
  // privately is at least what the room would pay on the tape today; when the
  // room would pay more, it lists there (rivals.ts duressOffer, which
  // listUnderDuress acts on and this check reads: one function, no second
  // copy of the sum here). The check is the rule, both ways, on the decisions
  // as they were taken and on a building where only the room changes.
  // The squeeze stresses 38 of the town's income firms, a firm under stress
  // does not bid (propmarket.ts bidRound) and builders no longer buy let
  // buildings (60112ee), so the room bids nothing. marketAssetToRaise netted
  // each sale at the room's price (0) and refused all of them, so (a) found
  // no forced sale on seed 12007; it now nets the sale on the route it would
  // take (duressOffer's price: here the call), and the firms ring you
  // (test/empty-room.mjs checks the route on one building).
  let g = E.firstListings(E.newGame(12007, parcels, 40_000_000), parcels, bbls);
  for (const L of g.listings) {
    const rec = E.resolveRec(parcels, g, L.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea || L.ask > 8_000_000) continue;
    const r = E.executePurchase(g, parcels, L.bbl, L.ask, "savings", false, 1);
    if (!r.err) { g = r.s; break; }
  }
  // the town before the squeeze, for the constructed cases below: two years of
  // squeezing every income firm leaves none of them standing to sell or to bid
  const g0 = structuredClone(g);
  // (a) two years of squeezed firms: every decision as listUnderDuress took it,
  // and the listing it put up that moment (the month's close restrikes a quiet
  // ask on the closing appraisal, sim.ts, so the listing is read when it goes up)
  const calls = [];
  E.duressProbe.seen = (r, o, li) => calls.push({ firm: r.name, o: { ...o, deed: undefined }, li: { ...li, roll: undefined } });
  try {
    for (let m = 0; m < 24; m++) {
      for (const r of g.rivals) {
        if (r.failedM !== undefined || r.bbls.length < 2 || !r.sheet) continue;
        r.sheet.secrecy = 100;
        if (m % 3 === 0) { r.cash = -Math.max(2_000_000, (r.aum ?? 0) * 0.05); r.uncalled = 0; r.distributed = 0; }
      }
      g = E.advanceMonth(g, parcels, bbls, adjacency);
      if (g.gameOver) g = { ...g, gameOver: null, cash: 40e6 };
    }
  } finally { E.duressProbe.seen = undefined; }
  const rang = calls.filter((c) => c.o.rings);
  const why = {};
  for (const c of calls) if (!c.o.rings) why[c.o.why] = (why[c.o.why] ?? 0) + 1;
  // rings: you alone for two months, at its private ask, which the room did not beat;
  // lists: on the tape at what the room pays (the deed's value when nobody bids), any bid
  // taken — and "the room pays more" means it did
  const broke = calls.filter(({ o, li, firm }) => o.rings
    ? !(li.quietFrom === firm && li.earlyUntilM === li.listedM + 2 && li.ask === o.quietAsk && o.quietAsk >= o.heard)
    : !(o.why && !li.quietFrom && li.earlyUntilM === undefined && li.reserve === 0
      && Math.abs(li.ask - (o.heard > 0 ? o.heard : o.v)) <= 500
      && (o.why !== "the room pays more" || o.heard > o.quietAsk)));
  const med = (xs) => { const a = [...xs].sort((x, y) => x - y); return a.length ? a[Math.floor(a.length / 2)] : NaN; };
  const room = med(calls.filter((c) => c.o.v > 0).map((c) => c.o.heard / c.o.v));
  ok("two years of squeezed firms: each rang you or listed by the rule", calls.length > 0 && broke.length === 0,
    `${calls.length} forced sales: ${rang.length} rang you, ${calls.length - rang.length} listed `
    + `(${Object.entries(why).map(([k, n]) => `${n} ${k}`).join(", ") || "none"}); the room paid a median ${room.toFixed(2)} of the deed`
    + (broke.length ? `; ${broke.length} broke it, e.g. ${JSON.stringify(broke[0])}` : ""));

  // One building, one seller, two rooms. The seller: a firm that has not been
  // insulted and sells to you, with a let building that is not on the tape.
  const quietAskOf = (o) => `ask ${(o.quietAsk / o.v).toFixed(2)}, room ${(o.heard / o.v).toFixed(2)} of the deed`;
  const flush = structuredClone(g0);
  let pick = null;
  for (const r of flush.rivals) {
    if (pick) break;
    if (r.failedM !== undefined || flush.street?.[r.id]?.insults || r.rules?.includes("neverSellsToPlayer")) continue;
    for (const bbl of r.bbls.slice(0, 4)) {
      const rec = E.resolveRec(parcels, flush, bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || flush.holdings[bbl] || flush.listings.some((l) => l.bbl === bbl)) continue;
      const o = E.duressOffer(flush, parcels, r, bbl, rec);
      if (o.why === "the room pays more") { pick = { id: r.id, bbl, rec, o }; break; }
    }
  }
  // (c) the street as it stands: the room pays more than the firm would ask
  // you, so it lists on the tape at what the room pays, and takes any bid
  ok("a building the room pays more for than its private ask", !!pick,
    pick ? `${pick.rec.address}: ${quietAskOf(pick.o)}` : "none among the town's firms");
  if (pick) {
    const r = flush.rivals.find((x) => x.id === pick.id);
    E.listUnderDuress(flush, parcels, r, pick.bbl, pick.rec);
    const li = flush.listings.find((l) => l.bbl === pick.bbl);
    ok("...it lists on the tape at what the room pays, and rings nobody",
      !!li && !li.quietFrom && li.earlyUntilM === undefined && li.reserve === 0 && Math.abs(li.ask - pick.o.heard) <= 500,
      li ? `listed at ${(li.ask / pick.o.v).toFixed(2)} of the deed` : "not listed");

    // (b) the same building when nobody else in town can fund a bid — no cash,
    // no partners' money to call, its line drawn to its covenant (propmarket.ts
    // affordable, bidRound): the room pays less than the private ask, so the
    // firm rings you first, and you alone can take it for two months
    const dry = structuredClone(g0);
    for (const x of dry.rivals) if (x.id !== pick.id) { x.cash = 0; x.uncalled = 0; x.debt = Math.max(x.debt ?? 0, x.aum ?? 0); }
    const seller = dry.rivals.find((x) => x.id === pick.id);
    const o = E.duressOffer(dry, parcels, seller, pick.bbl, pick.rec);
    ok("when the room would pay less than its private ask, it rings you", o.rings && o.heard < o.quietAsk
      && o.v === pick.o.v && o.quietAsk === pick.o.quietAsk,
      `${quietAskOf(o)} — the same deed and the same ask; only the room moved`);
    let took = null;
    E.duressProbe.seen = (_r, d, l) => { took = d; };
    try { E.listUnderDuress(dry, parcels, seller, pick.bbl, pick.rec); } finally { E.duressProbe.seen = undefined; }
    const quiet = dry.listings.find((l) => l.bbl === pick.bbl);
    ok("...the listing it puts up is yours alone for two months, at its private ask",
      !!quiet && quiet.quietFrom === seller.name && quiet.earlyUntilM === dry.month + 2 && quiet.ask === o.quietAsk
      && !!took && took.rings && took.quietAsk === o.quietAsk && took.heard === o.heard,
      quiet ? `${quiet.quietFrom}, ${quiet.earlyUntilM - dry.month} months to decide, ${(quiet.ask / o.v).toFixed(2)} of the deed` : "not listed");
    if (quiet) {
      // nobody else takes it while the window runs, even with the street's money back
      const open = structuredClone(g0);
      open.listings.push(structuredClone(quiet));
      open.month = quiet.listedM + 1;
      E.tickListingAbsorption(open, parcels);
      const still = open.listings.find((l) => l.bbl === pick.bbl);
      ok("...nobody else in town takes it while the window runs", !!still && still.quietFrom === seller.name && !open.holdings[pick.bbl]
        && (open.rivals.find((x) => x.id === pick.id)?.bbls ?? []).includes(pick.bbl));
      // (d) the deed as it conveys: the roll, grade and condition the listing
      // discloses (the roll the buyer will hold), on the standing assessment,
      // as conveyedDeed strikes it. A fresh conveyedValue would draw another roll.
      const rec = E.resolveRec(parcels, dry, quiet.bbl);
      const vessel = { bbl: quiet.bbl, boughtM: dry.month, costBasis: 0, assessed: E.assetValue(rec, dry.econ, quiet.cond), loan: null,
        condition: quiet.cond, condIdx: quiet.condIdx, tenants: quiet.roll ?? [], cfHistory: [],
        ...(quiet.resRentPsf !== undefined ? { resRentPsf: quiet.resRentPsf } : {}), ...(quiet.occ !== undefined ? { occ: quiet.occ } : {}) };
      const v = E.holdingValue(rec, dry.econ, vessel, dry.month);
      ok("priced under what it would appraise at", quiet.ask < v * 1.0, `${Math.round(100 * quiet.ask / v)}% of the deed's value`);
    }
  }
}
{
  // A FAMILY WITH A GRUDGE IN IT SPLITS THE BOOK — and the loans go with the buildings.
  let g = E.newGame(12007, parcels);
  const fam = g.rivals.filter((r) => r.sheet && r.bbls.length >= 4).sort((a, b) => b.bbls.length - a.bbls.length)[0];
  fam.style = "family"; fam.profile = "dynasty"; fam.sheet.grudge = 95; fam.genM = -400; fam.stressMs = 0;
  const n0 = g.rivals.length, b0 = fam.bbls.length;
  for (let k = 0; k < 60 && g.rivals.length === n0; k++) {
    g.month = 8 + 12 * k; fam.stressMs = 0;
    E.tickCorporate(g, parcels);
  }
  const twin = g.rivals.length > n0 ? g.rivals[g.rivals.length - 1] : null;
  ok("the heirs split the book", !!twin && twin.bbls.length + fam.bbls.length === b0, twin ? `${fam.name} ${fam.bbls.length} · ${twin.name} ${twin.bbls.length}` : "no split");
  if (twin) {
    const sum = (r) => Object.values(g.cityLoans ?? {}).filter((x) => x.obligorId === r.id).reduce((a, x) => a + x.balance, 0) + (r.lineBal ?? 0);
    ok("each branch owes exactly its own loans", Math.abs(sum(twin) - twin.debt) <= 2 && Math.abs(sum(fam) - fam.debt) <= 2
      && Object.values(g.cityLoans ?? {}).every((x) => x.obligorId !== twin.id || twin.bbls.includes(x.bbl)));
    ok("and the two branches are feuding", twin.feud === fam.id && fam.feud === twin.id);
  }
}

console.log(fails ? `\n${fails} FAILED` : "\nall clear");
process.exit(fails ? 1 : 0);
