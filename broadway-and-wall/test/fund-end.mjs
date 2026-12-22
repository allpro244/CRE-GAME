// A FUND AT THE END OF ITS TERM (step 6.11): a closed-end fund sells against
// its fund's term, paced by its team, and its last four or more buildings go
// out as one package; money called home runs the same clock.
//
//   pnpm engine && node test/fund-end.mjs
//
//   1. keeping a building with a forced sale at the end is worth less than
//      with a patient one (plans.ts PlanOpts exitPx);
//   2. a fund inside its term lists nothing against a clock (the hold clock
//      is gone for closed-end money);
//   3. a fund in its extension with slack left lists only where the market
//      covers keeping (keep reserve <= the broker's value), to its hard end;
//   4. a fund at its hard end puts four or more deeds out as one package
//      where a buyer can close it, or, where nobody can, lists each on
//      forced terms;
//   5. money called home two years ago does the same.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${msg}`); if (!c) bad++; };

let g = E.firstListings(E.newGame(Number(process.env.SEED ?? 12007), parcels), parcels, bbls);
for (let m = 0; m < Number(process.env.MONTHS ?? 3); m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const built = (s, b) => { const rec = E.resolveRec(parcels, s, b); return rec && rec.class !== "land" && rec.bldgArea > 0; };
const closed = g.rivals.filter((r) => r.failedM === undefined && !r.stressMs && r.homeBy === undefined
  && E.mindOf(g, r).horizon.kind === "closed_end" && r.bbls.filter((b) => built(g, b) && !g.holdings[b]).length >= 4);
console.log(`month ${g.month}: ${closed.length} closed-end firms with four or more buildings`);
ok(closed.length >= 1, "the town has a closed-end firm with a book to wind down");
// the firm's fund, `past` months past the end of its term. The opening pins each deed on the fund that bought it
// (deedFundM), so the pins go: every deed is this fund's
const closeFund = (s, x, past) => {
  delete x.deedFundM;
  x.fundM = s.month;
  x.fundM = s.month - (E.deedEndM(s, x, x.bbls[0]) - E.fundVintageM(s, x)) - past;
};

console.log("the forced exit in the keep value");
{
  const r = closed[0];
  const b = r.bbls.find((x) => built(g, x));
  const rec = E.resolveRec(parcels, g, b);
  const v = E.conveyedValue(g, rec, b, false, E.assetGrade(r, rec));
  const view = E.dealView(g, rec, b, v, E.assetGrade(r, rec));
  const at = (px) => E.firmLimit(g, undefined, r, rec, view, { owner: true, income: true, endM: g.month + 12, exitPx: px })?.max ?? 0;
  const full = at(v), half = at(v / 2);
  console.log(`    ${rec.address}: keep with exit at value ${Math.round(full / 1e3)}K, at half ${Math.round(half / 1e3)}K`);
  ok(full > 0 && half < full, "a forced exit at half the value is worth less to keep");
}

// a clone where each chosen firm's fund closed `ago` months ago, then one tickRivals
const runWith = (set) => {
  const s = structuredClone(g);
  for (const [id, f] of set) f(s.rivals.find((r) => r.id === id), s);
  const before = new Set(s.listings.map((l) => `${l.bbl}:${l.listedM}`));
  const pf0 = new Set((s.portfolios ?? []).map((p) => p.id));
  E.tickRivals(s, parcels);
  return { s, fresh: s.listings.filter((l) => !before.has(`${l.bbl}:${l.listedM}`)), pkgs: (s.portfolios ?? []).filter((p) => !pf0.has(p.id)) };
};

console.log("inside its term");
{
  const r = closed[0];
  const { fresh } = runWith([[r.id, (x, s) => { delete x.deedFundM; x.fundM = s.month - 12; }]]);
  const mine = fresh.filter((l) => l.sellerId === r.id && l.reason === "fund-life");
  ok(mine.length === 0, `${r.name}, a year into its fund, lists nothing on a clock (${mine.length})`);
}

console.log("in its extension, with slack left");
{
  const r = closed[0];
  const { s, fresh } = runWith([[r.id, (x, s) => closeFund(s, x, 1)]]);
  const x = s.rivals.find((y) => y.id === r.id);
  const hardM = E.deedEndM(s, x, x.bbls[0] ?? "") + 24;
  const mine = fresh.filter((l) => l.sellerId === r.id);
  console.log(`    ${r.name}: ${mine.length} listed of ${r.bbls.length}, hard end month ${hardM}`);
  ok(mine.length > 0 && mine.every((l) => l.reason === "fund-life"), "it lists, and every listing says fund life");
  ok(mine.every((l) => l.expiresM === hardM), "each runs to the hard end");
  ok(mine.every((l) => {
    const rec = E.resolveRec(parcels, s, l.bbl);
    return l.reserve <= E.conveyedValue(s, rec, l.bbl, false, E.assetGrade(x, rec)) + 1000;
  }), "each lists only where the broker's value covers keeping it");
  ok(!(s.portfolios ?? []).some((p) => p.sellerId === r.id && p.listedM === s.month), "no package while the slack lasts");
}

console.log("at its hard end");
{
  const r = closed[0];
  const n = r.bbls.filter((b) => !g.holdings[b] && !g.listings.some((l) => l.bbl === b && l.sellerId !== r.id)).length;
  // no other package up, and you could fund the whole cheque, so the fund's own ticket is the test
  const { s, fresh, pkgs } = runWith([[r.id, (x, s) => { s.portfolios = []; s.cash = 1e12; closeFund(s, x, 23); }]]);
  const pkg = pkgs.find((p) => p.sellerId === r.id);
  console.log(`    ${r.name}: ${n} deeds; package ${pkg ? `${pkg.bbls.length} at ${Math.round(pkg.ask / 1e3)}K, runs to ${pkg.expiresM}` : "none"}`);
  ok(!!pkg && pkg.bbls.length >= 4, "four or more deeds left at the deadline go out as one package");
  ok(!!pkg && pkg.expiresM === s.month + E.execSellM(), "the package runs at least one sale's time past a passed deadline");
  ok(!!pkg && pkg.reserve <= pkg.ask, "its floor clears the loans and sits under its ask");
  ok(!!pkg && !s.listings.some((l) => l.sellerId === r.id && pkg.bbls.includes(l.bbl)), "its deeds are off the tape, in the package");
  ok(!fresh.some((l) => l.sellerId === r.id && pkg?.bbls.includes(l.bbl)), "nothing in the package is also listed");
  // with nobody who could close a package, it sells deed by deed on forced terms
  const full = runWith([[r.id, (x, s) => {
    s.portfolios = []; s.cash = 0;
    for (const y of s.rivals) if (y !== x) { y.cash = 0; y.uncalled = 0; }
    closeFund(s, x, 23);
  }]]);
  const solo = full.fresh.filter((l) => l.sellerId === r.id);
  console.log(`    nobody to close a package: ${solo.length} listed on their own`);
  ok(!full.pkgs.some((p) => p.sellerId === r.id) && solo.length >= 1 && solo.every((l) => l.reason === "fund-life" && l.expiresM >= full.s.month + E.execSellM()), "no buyer for a package: forced listings, each running at least a sale's time");
  ok(solo.every((l) => {
    const x = full.s.rivals.find((y) => y.id === r.id);
    const rec = E.resolveRec(parcels, full.s, l.bbl);
    return l.reserve === E.sellerTerms(full.s, parcels, x, rec, l.bbl, E.conveyedValue(full.s, rec, l.bbl, false, E.assetGrade(x, rec)), "forced", E.assetGrade(x, rec)).reserve;
  }), "each on forced terms: a reserve that only clears its loan");
}

console.log("money called home");
{
  const r = g.rivals.find((x) => x.failedM === undefined && !x.stressMs && E.mindOf(g, x).horizon.kind !== "closed_end"
    && x.bbls.filter((b) => built(g, b) && !g.holdings[b]).length >= 4);
  if (!r) ok(false, "an evergreen firm with four or more buildings");
  else {
    const { pkgs } = runWith([[r.id, (x, s) => { s.portfolios = []; s.cash = 1e12; x.homeBy = s.month - 23; }]]);
    const pkg = pkgs.find((p) => p.sellerId === r.id);
    console.log(`    ${r.name}: package ${pkg ? pkg.bbls.length : "none"}`);
    ok(!!pkg && /called their money home/.test(pkg.reason), "its book goes out as one package at the deadline");
    const early = runWith([[r.id, (x, s) => { x.homeBy = s.month; }]]);
    const first = early.fresh.filter((l) => l.sellerId === r.id);
    ok(first.length > 0 && first.every((l) => l.reason === "fund-life" && l.expiresM === early.s.month + 24), `called this month: listings run the extension (${first.length} listed)`);
  }
}

console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
