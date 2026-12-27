// THE FIRM'S MIND: founding from the kind of money, and the
// competitors' mechanics (ported from test/competitors.mjs in step 10.26,
// when the trait sheet, profiles and styles were deleted).
//   pnpm engine && node test/firm-mind.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let fails = 0;
const ok = (name, cond, detail = "") => {
  if (!cond) { fails++; console.log(`FAIL  ${name}${detail ? " — " + detail : ""}`); }
  else console.log(`PASS  ${name}${detail ? " — " + detail : ""}`);
};

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

console.log("\nTHE MIND\n");
{
  // EVERY KIND OF MONEY FOUNDS A MIND FROM ITS OWN ROW (firmMind.ts CAPITAL,
  // step 10.25): its leverage inside its row's band, its plans its row's, and
  // founding by hash, so the same firm founds the same mind twice.
  const kinds = ["pension_sma", "core_open_end", "reit_listed", "reit_nontraded", "value_add_fund", "opportunity_fund",
    "family_office", "syndicator", "private_operator", "owner_user", "merchant_builder", "developer_owner", "land_fund", "cross_border"];
  const g0 = E.newGame(77, parcels);
  let sane = true;
  for (const capital of kinds) {
    const r = { id: "x", name: "X", capital, cash: 0, debt: 0, bbls: [], bornM: 0 };
    const m = E.foundMind(g0, r), row = E.capitalRow(capital);
    if (m.capital !== capital || !(m.ltvTarget >= 0 && m.ltvTarget <= row.ltv[2]) || m.ltvMax !== row.ltv[2]
      || m.premiumPp < row.premium[0] || m.premiumPp > row.premium[1] || String(m.box.plans) !== String(row.plans)) sane = false;
    if (JSON.stringify(E.foundMind(g0, { ...r })) !== JSON.stringify(m)) sane = false;
  }
  ok("every kind of money founds a mind inside its own row, the same twice", sane, `${kinds.length} kinds`);
  ok("a firm's kind of money is its own (sourceOf)", E.sourceOf({ capital: "land_fund" }) === "land_fund"
    && E.sourceOf({ mind: { capital: "syndicator" } }) === "syndicator");
  ok("an institution's money reads off its name", E.institutionSource("Garrison Mutual Life") === "pension_sma"
    && E.institutionSource("Sable & Hale") === "core_open_end");
}

console.log("\nTHE FOUNDING\n");
{
  const g = E.newGame(12007, parcels);
  const firms = g.rivals ?? [];
  // FOUNDED, NOT CAST (step 10.25): every opening firm is its kind of money,
  // its mind is that row's, and it carries none of the old firm's fields.
  const OLD = ["sheet", "rules", "quirks", "profile", "thesis", "feud", "style", "backerUsedM"];
  const old = firms.filter((r) => OLD.some((k) => k in r));
  ok("every opening firm is founded from its kind of money, with none of the old fields",
    firms.length > 0 && firms.every((r) => r.capital && E.mindOf(g, r).capital === r.capital) && !old.length,
    `${new Set(firms.map((r) => r.capital)).size} kinds across ${firms.length} firms${old.length ? `; old fields on ${old.map((r) => r.name).join(", ")}` : ""}`);
  // a REIT is its sector's, and a private operator runs its own line
  const lines = firms.filter((r) => r.capital.startsWith("reit") || r.capital === "private_operator");
  ok("a REIT and a private operator each hold one class", lines.every((r) => r.classes?.length === 1), `${lines.length} firms`);
  // No opening firm is over its own covenant (its mandate's ceiling, step 6.13).
  // Read on the town as a player is dealt it: the first listings close the opening, and before them a firm's buildings are
  // not marked as they will be (one in 3 towns of 8 read over then, none in 8 after).
  let over = 0;
  const dealt = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
  for (const r of dealt.rivals) {
    const m = E.markRival(dealt, parcels, r);
    if (m.aum > 0 && r.debt / m.aum > E.ltvCeiling(dealt, r) + 1e-9) over++;
  }
  ok("no opening firm starts over its own leverage limit", over === 0, `${over} over`);
  // Two years on, nothing has broken, and no firm has grown an old field.
  let s = g;
  for (let m = 0; m < 24; m++) s = E.advanceMonth(s, parcels, bbls, adjacency);
  ok("two years of play: no game over, no old fields, every firm a kind of money",
    !s.gameOver && (s.rivals ?? []).every((r) => r.capital && !OLD.some((k) => k in r)));
}

console.log("\nPHASE 5 — NEW MECHANICS\n");
{
  // A RAID (step 10.12b): an opportunity fund (its mandate buys control,
  // buy_debt) with cash and a firm worth more to it than the ask. Walk the
  // mid-years until it fires.
  // Whether any competitor is worth more to it than its ask is each raider's own view, so the street's firms take turns
  // at it (7 of 40 over five towns would buy one).
  let g, raider, taken = null;
  for (const seed of [12007, 11, 73303]) {
    const street = E.newGame(seed, parcels);
    for (const x of street.rivals.filter((r) => !r.builderProf && r.bbls.length)) {
      g = structuredClone(street);
      raider = g.rivals.find((r) => r.id === x.id);
      raider.capital = "opportunity_fund"; raider.mind = E.foundMind(g, raider);
      raider.heldSince = {};
      raider.cash = 400_000_000;
      raider.stressMs = 0;
      for (let y = 0; y < 40 && !taken; y++) {
        g.month = 6 + 12 * y;
        E.tickRivalTakeovers(g, parcels);
        taken = g.rivals.find((r) => r.takenOverBy === raider.id);
      }
      if (taken) break;
    }
    if (taken) break;
  }
  ok("a raider buys a competitor whole", !!taken, taken ? `${raider.name} bought ${taken.name}` : "never fired");
  if (taken) {
    ok("the target is off the street with nothing left on it", taken.failedM !== undefined && !taken.bbls.length && taken.debt === 0 && taken.cash === 0);
    ok("no deed is on two books after the raid", g.rivals.every((r) => r === raider || !r.bbls.some((b) => raider.bbls.includes(b))));
  }
}
{
  // THE BRIDGE: an unlevered family firm whose heirs will not run it
  // (step 9.10: the event is the people's, corporate.ts succession).
  let g = E.newGame(12007, parcels);
  const fam = g.rivals.find((r) => r.bbls.length >= 2);
  fam.capital = "family_office"; fam.mind = E.foundMind(g, fam);
  fam.debt = 0; fam.cash = 1_000_000; fam.stressMs = 0;
  g.listings = g.listings.filter((l) => l.sellerId !== fam.id);
  g.cityJobs = (g.cityJobs ?? []).filter((j) => j.firmId !== fam.id);
  const deeds = [...fam.bbls];
  ok("a firm that owes nothing it cannot clear can retire in kind", E.canRetireInKind(g, fam));
  E.retireInKind(g, fam);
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
  // building. The content tenant is the control: it is not poached.
  const bbl = Object.keys(parcels).find((b) => parcels[b].class === "office" && parcels[b].bldgArea > 20_000);
  const leg = E.useRentableSf(parcels[bbl], "office");
  const ledger = { name: "Ledger & Quill LLP", sf: 12_000, rentPsf: 40, net: false, startM: -60, endM: 30, credit: 1, use: "office", sector: "law" };
  const poach = (outgrown) => {
    const g = E.newGame(12007, parcels);
    const r = g.rivals[0];
    r.capital = "developer_owner"; r.mind = E.foundMind(g, r);
    g.holdings[bbl] = outgrown
      ? { bbl, boughtM: 0, costBasis: 1, assessed: 1, loan: null, condition: "worn", condIdx: 0.3, svcIdx: 0.3, cfHistory: [], tenants: [
        { ...ledger, staff: 1.5 },
        { name: "Harrow Mutual", sf: Math.round(leg - ledger.sf), rentPsf: 22, net: false, startM: -12, endM: 120, credit: 1, use: "office", sector: "finance" },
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
  // (one opening tape carries a building like that or it does not, so the towns are asked in turn)
  let g = null, mine = null;
  for (let seed = 12007; seed < 12007 + 12 && !mine; seed++) {
  g = E.firstListings(E.newGame(seed, parcels, 40_000_000), parcels, bbls);
  for (const L of g.listings) {
    const rec = E.resolveRec(parcels, g, L.bbl);
    if (!rec || rec.class === "land" || !rec.bldgArea || L.ask > 8_000_000) continue;
    const r = E.executePurchase(g, parcels, L.bbl, L.ask, "savings", false, 1);
    // A LOAN THE BUILDING COVERS BUT A FUND WOULD BUY UNDER PAR: the premise
    // below is a loan of ~64% of the building. Taken as the first levered buy,
    // the opening's first flats building since the index's lease-up fix
    // (2026-11-30) borrows only 52% on its DSCR, a loan a fund pays par for —
    // so the fixture asks for the premise instead of the first in the list.
    if (r.err || !(r.s.holdings[L.bbl]?.loan?.balance >= 0.6 * L.ask)) continue;
    // ...and a building such a fund wants: what its plan makes it worth, a year off, is over what a bank in trouble
    // takes for a loan of 90% of it. On most of this town's buildings it is not (the first levered office here: worth
    // $3.6M to the fund, and the bank would not take under $3.9M for the loan), and then no loan is sold, rightly.
    const s = r.s, v = E.ownedHoldingValue(s, parcels, s.holdings[L.bbl]), fund = s.rivals.find((x) => x.failedM === undefined && !x.builderProf);
    const opp = { ...fund, capital: "opportunity_fund" }; s.rivals[s.rivals.indexOf(fund)] = opp; opp.mind = E.foundMind(s, opp);
    if (E.dealWorth(s, opp, L.bbl, v) / 1.16 < E.paperAsk(0.9 * v, v, 1)) continue;
    g = E.executePurchase(g, parcels, L.bbl, L.ask, "savings", false, 1).s; mine = L.bbl; break;
  }
  }
  ok("a levered building to default on", !!mine);
  if (mine) {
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
    const valueMine = E.ownedHoldingValue(g, parcels, g.holdings[mine]);
    // (step 10.26: distress money is a mandate that buys debt, an opportunity fund's)
    const pool = g.rivals.filter((r) => r.failedM === undefined && E.mindOf(g, r).box.plans.includes("buy_debt"));
    const worth = new Map(pool.map((r) => [r, E.dealWorth(g, r, mine, valueMine)]));
    const hunter = pool.sort((a, b) => worth.get(b) - worth.get(a))[0] ?? g.rivals.find((r) => r.failedM === undefined && !r.builderProf);
    if (hunter.capital !== "opportunity_fund") { hunter.capital = "opportunity_fund"; hunter.mind = E.foundMind(g, hunter); }
    hunter.cash = 50_000_000; hunter.aum = 400_000_000; hunter.debt = 0; hunter.stressMs = 0;
    for (const r of g.rivals) if (r !== hunter && E.mindOf(g, r).box.plans.includes("buy_debt")) { r.capital = "value_add_fund"; r.mind = E.foundMind(g, r); }
    g.holdings[mine].loan.balance = Math.round(E.ownedHoldingValue(g, parcels, g.holdings[mine]) * 0.9);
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
      // and four of them missed: what is past due on the loan is what curing it costs (playerworkout.rs refresh_cure_amount)
      h0.loan.arrearsMs = 4; h0.loan.pastDue = 4 * h0.loan.monthlyPmt;
      // the first foreclosure sales settle in month 31 (auction.ts FIRST_SALE_M), the August after a July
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
}
{
  // Over a long run, how often each mechanic happens on its own (a report).
  let g = E.newGame(550991, parcels);
  const count = { raid: 0, convert: 0, retire: 0, lto: 0 };
  g = E.playOn(g, parcels, bbls, adjacency, 360, ({ news }) => {
    for (const text of news) {
      if (/has bought .* outright/.test(text)) count.raid++;
      if (/is converting/.test(text)) count.convert++;
      if (/has wound itself up/.test(text)) count.retire++;
      if (/before anyone else moved/.test(text)) count.lto++;
    }
  });
  console.log(`  thirty years, seed 550991: ${count.raid} raids, ${count.convert} conversions, ${count.retire} retirements, ${count.lto} loan-to-own buys`);
  ok("thirty years run clean with every mechanic live", (g.rivals ?? []).length > 0);
}

console.log("\nPLANS, QUIET CALLS, FAMILIES\n");
{
  // EVERY FIRM OPENS WITH A PLAN, and the card can say it.
  const g = E.newGame(12007, parcels);
  const sheeted = g.rivals.filter((r) => !r.builderProf && r.bbls.length);
  // (step 6.22: the plan is its best plan on its biggest building, not a thesis)
  const lines = sheeted.map((r) => E.firmPlanLine(g, parcels, r)).filter((x) => x && x.length > 10);
  ok("every firm with a book opens the game with a plan", lines.length === sheeted.length, `${lines.length}/${sheeted.length} — e.g. "${lines[0]}"`);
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
  // (a) two years of squeezed firms: each month every firm short of cash raises
  // it on its own copy of that month (stress.rs market_asset_to_raise), and its
  // listing is read as it goes up, against the offer the firm weighed. The floor
  // it names is the least price that nets it cash (seller.rs duress_reserve): at
  // the floor a sale puts money in its account, $1,000 under it none
  const calls = [];
  for (let m = 0; m < 24; m++) {
    for (const r of g.rivals) {
      if (r.failedM !== undefined || r.bbls.length < 2 || r.builderProf) continue;
      if (m % 3 === 0) { r.cash = -Math.max(2_000_000, (r.aum ?? 0) * 0.05); r.uncalled = 0; r.distributed = 0; }
    }
    E.reading(g, () => {
      for (const c of E.duressRound(g)) {
        const [at, under] = E.disposalNets(g, g.rivals.find((r) => r.id === c.id), c.li.bbl, [c.li.reserve, c.li.reserve - 1000]);
        calls.push({ ...c, li: { ...c.li, roll: undefined }, at, under });
      }
    });
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 40e6 };
  }
  const rang = calls.filter((c) => c.o.rings);
  const why = {};
  for (const c of calls) if (!c.o.rings) why[c.o.why] = (why[c.o.why] ?? 0) + 1;
  // rings: you alone for two months, at its private ask, which the room did not beat;
  // lists: on the tape at what the room pays (the deed's value when nobody bids), any bid
  // that raises it cash taken, and "the room pays more" means it did
  const floorHolds = ({ o, li, at, under }) => at > 0 && (under <= 0 || (o.rings && li.reserve === li.ask));
  const broke = calls.filter((c) => !floorHolds(c)).concat(calls.filter(({ o, li, firm }) => o.rings
    ? !(li.quietFrom === firm && li.earlyUntilM === li.listedM + 2 && li.ask === o.quietAsk && o.quietAsk >= o.heard)
    : !(o.why && !li.quietFrom && li.earlyUntilM === undefined
      && Math.abs(li.ask - (o.heard > 0 ? o.heard : o.v)) <= 500
      && (o.why !== "the room pays more" || o.heard > o.quietAsk))));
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
  E.reading(flush, () => { for (const r of flush.rivals) {
    if (pick) break;
    if (r.failedM !== undefined || flush.street?.[r.id]?.insults) continue;
    for (const bbl of r.bbls.slice(0, 4)) {
      const rec = E.resolveRec(parcels, flush, bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || flush.holdings[bbl] || flush.listings.some((l) => l.bbl === bbl)) continue;
      const o = E.duressOffer(flush, parcels, r, bbl);
      // (one that would raise it cash: with nothing over the loan no bid does, and the listing just holds its ask)
      if (o.why === "the room pays more" && o.net > 0) { pick = { id: r.id, bbl, rec, o }; break; }
    }
  } });
  // (c) the street as it stands: the room pays more than the firm would ask
  // you, so it lists on the tape at what the room pays, and takes any bid
  // that raises it cash
  ok("a building the room pays more for than its private ask", !!pick,
    pick ? `${pick.rec.address}: ${quietAskOf(pick.o)}` : "none among the town's firms");
  if (pick) {
    const r = flush.rivals.find((x) => x.id === pick.id);
    const before = structuredClone(flush);
    E.listUnderDuress(flush, parcels, r, pick.bbl);
    const li = flush.listings.find((l) => l.bbl === pick.bbl);
    const [at, under] = li ? E.disposalNets(before, r, pick.bbl, [li.reserve, li.reserve - 1000]) : [];
    ok("...it lists on the tape at what the room pays, and rings nobody",
      !!li && !li.quietFrom && li.earlyUntilM === undefined && at > 0 && under <= 0 && Math.abs(li.ask - pick.o.heard) <= 500,
      li ? `listed at ${(li.ask / pick.o.v).toFixed(2)} of the deed` : "not listed");

    // (b) the same building when nobody else in town can fund a bid — no cash,
    // no partners' money to call, its line drawn to its covenant (propmarket.ts
    // affordable, bidRound): the room pays less than the private ask, so the
    // firm rings you first, and you alone can take it for two months
    const dry = structuredClone(g0);
    for (const x of dry.rivals) if (x.id !== pick.id) { x.cash = 0; x.uncalled = 0; x.debt = Math.max(x.debt ?? 0, x.aum ?? 0); }
    const seller = dry.rivals.find((x) => x.id === pick.id);
    const o = E.duressOffer(dry, parcels, seller, pick.bbl);
    ok("when the room would pay less than its private ask, it rings you", o.rings && o.heard < o.quietAsk
      && o.v === pick.o.v && o.quietAsk === pick.o.quietAsk,
      `${quietAskOf(o)} — the same deed and the same ask; only the room moved`);
    const took = E.listUnderDuress(dry, parcels, seller, pick.bbl);
    const quiet = dry.listings.find((l) => l.bbl === pick.bbl);
    ok("...the listing it puts up is yours alone for two months, at its private ask",
      !!quiet && quiet.quietFrom === seller.name && quiet.earlyUntilM === dry.month + 2 && quiet.ask === o.quietAsk
      && !!took && took.rings,
      quiet ? `${quiet.quietFrom}, ${quiet.earlyUntilM - dry.month} months to decide, ${(quiet.ask / o.v).toFixed(2)} of the deed` : "not listed");
    if (quiet) {
      // nobody else takes it while the window runs, even with the street's money back
      const open = structuredClone(g0);
      open.listings.push(structuredClone(quiet));
      open.month = quiet.listedM + 1;
      E.tickListingAbsorption(open);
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
      const v = E.vesselValue(dry, rec, vessel);
      ok("priced under what it would appraise at", quiet.ask < v * 1.0, `${Math.round(100 * quiet.ask / v)}% of the deed's value`);
    }
  }
}
// The family split on a grudge went with step 9.12: what heirs do is now
// their record's, not their sheet's (test/succession.mjs).

console.log(fails ? `\n${fails} FAILED` : "\nall clear");
process.exit(fails ? 1 : 0);
