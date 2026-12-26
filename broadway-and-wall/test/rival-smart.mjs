// RIVAL INTELLIGENCE — the street is credit-smart; these gates keep it
// bid-smart and capital-structure-smart too.
//
//   1. New funds: cash + uncalled = raise (not cash = raise AND uncalled).
//   2. Boom cash-out cannot invent debt beyond the mandate's ceiling.
//   3. Core money buys at a high going-in yield and refuses a thin one.
//   4. Voluntary listings carry a sellerId.
//
// Run: node test/rival-smart.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const clone = () => structuredClone(parcels);

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log("\nRIVAL SMART — credit was fixed; bidding and capital structure catch up\n");

// ---------------------------------------------------------------------------
// 1. A new firm's money on its first day (firmentry.rs maybe_new_firm), read
//    before the firm has spent any of it. A fund's investors commit and it calls
//    their money as it buys; a syndicator's pay in all of it, for one building
//    (syndicators.rs).
// ---------------------------------------------------------------------------
{
  const fund = [], syndicator = [];
  for (const seed of [44101, 44102, 44103, 44104]) {
    const p = clone();
    let g = E.firstListings(E.newGame(seed, p), p, bbls);
    for (let m = 0; m < 180 && !(fund.length && syndicator.length); m++) {
      for (const r of E.newFirms(g).filter((r) => !r.builderProf)) (r.capital === "syndicator" && !r.spawnedFrom ? syndicator : fund).push(r);
      g = E.advanceMonth(g, p, bbls, adjacency);
      if (g.gameOver) g = { ...g, gameOver: null, cash: Math.max(g.cash, 5e6) };
    }
    if (fund.length && syndicator.length) break;
  }
  check(syndicator.length > 0, `syndicators founded (${syndicator.length})`);
  for (const r of syndicator) check(r.cash > 0 && !r.uncalled && r.cash === r.fundSize, `${r.name} has its whole raise in cash (${r.cash} of ${r.fundSize})`);
  check(fund.length > 0, `funds founded (${fund.length})`);
  for (const r of fund) {
    const called = r.cash, uncalled = r.uncalled ?? 0;
    check(uncalled > 0, `${r.name} holds uncalled commitments (${(uncalled / 1e6).toFixed(1)}M)`);
    check(called > 0, `${r.name} has called cash (${(called / 1e6).toFixed(1)}M)`);
    check(called + uncalled === r.fundSize, `cash (${called}) + uncalled (${uncalled}) = raise (${r.fundSize})`);
    // called is well below the raise when 30-50% of it is uncalled
    check(called <= 0.75 * r.fundSize, `called cash ${called} is not the whole raise (uncalled reserved)`);
  }
}

// ---------------------------------------------------------------------------
// 2. Cash-out is desk-capped: through two years of hot credit no fund's
//    leverage passes its mandate's ceiling at the mark.
// ---------------------------------------------------------------------------
{
  const p = clone();
  let g = E.firstListings(E.newGame(550991, p), p, bbls);
  g.econ.creditIdx = 1.15;
  g.econ.phase = "expansion";
  const FUNDS = ["opportunity_fund", "value_add_fund"];
  const watched = g.rivals.filter((r) => FUNDS.includes(r.capital) && r.bbls.length > 2).map((r) => r.id);
  check(watched.length > 0, `have funds to watch (${watched.length})`);
  // Run a few months of hot credit: cash-outs may or may not fire.
  for (let m = 0; m < 24; m++) {
    g = E.advanceMonth(g, p, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: Math.max(g.cash, 5e6) };
  }
  const live = g.rivals.filter((r) => watched.includes(r.id) && r.failedM === undefined);
  check(live.length > 0, `${live.length} of them still on the street`);
  for (const r of live) {
    const mk = E.markRival(g, p, r);
    const lev = mk.aum > 0 ? r.debt / mk.aum : 0;
    const cap = E.ltvCeiling(g, r);   // its mandate's ceiling (step 6.13)
    check(lev <= cap + 0.02,
      `${r.name}: leverage ${(lev * 100).toFixed(0)}% stays near its mandate's ceiling ${(cap * 100).toFixed(0)}% (cash-out at renewal only to its target)`);
  }
}

// ---------------------------------------------------------------------------
// 3. Bid preference: disciplined capital takes a building at a high yield and
//    refuses the same building at a thin one.
// ---------------------------------------------------------------------------
{
  const p = clone();
  const g = E.firstListings(E.newGame(12007, p), p, bbls);
  g.econ.creditIdx = 1.0;
  const offices = bbls.map((b) => p[b]).filter((r) => r && r.class === "office" && r.bldgArea > 40_000 && r.bldgArea < 90_000);
  const site = offices.sort((a, b) => b.demandScore - a.demandScore)[0];
  check(!!site, "have an office site for bid test");
  if (site) {
    const core = g.rivals.filter((r) => r.failedM === undefined && !r.bbls.includes(site.bbl)
      && ["core_open_end", "pension_sma", "family_office", "reit_listed", "reit_nontraded"].includes(r.capital));
    for (const r of core) r.cash = Math.max(r.cash, 40_000_000);
    // Cheap price: high yield; rich price: thin yield.
    const v = E.assetValue(site, g.econ, E.initialCondition(site));
    const richHits = E.wouldBuy(g, site, Math.round(v * 0.72), core).length;
    const thinHits = E.wouldBuy(g, site, Math.round(v * 1.35), core).length;
    check(richHits > thinHits,
      `disciplined styles take high-yield tickets more than thin ones (${richHits} vs ${thinHits} of ${core.length})`);
  }
}

// ---------------------------------------------------------------------------
// 4. Voluntary listings from the street carry a sellerId.
// ---------------------------------------------------------------------------
{
  const p = clone();
  let g = E.firstListings(E.newGame(22, p), p, bbls);
  let named = 0, voluntary = 0;
  for (let m = 0; m < 60; m++) {
    g = E.advanceMonth(g, p, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: Math.max(g.cash, 5e6) };
    for (const l of g.listings ?? []) {
      if (l.reason !== "voluntary") continue;
      voluntary++;
      if (l.sellerId) named++;
    }
  }
  check(voluntary > 0 && named / voluntary >= 0.95,
    `voluntary listings name a seller (${named}/${voluntary})`);
}

console.log("");
process.exit(bad ? 1 : 0);
