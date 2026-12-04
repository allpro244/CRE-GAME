// LEVERAGE FROM THE MIND (step 6.13): a firm's leverage is its mandate's.
//
//   pnpm engine && node test/mandate-leverage.mjs
//
//   1. every firm opens at its own place in its kind of money's range, under
//      its mandate's ceiling (an open-end core fund was dealt 0.52-0.585
//      against a 35% ceiling);
//   2. a deal is levered at the mandate's target (dealLtvCap);
//   3. a book over its ceiling at the quarter's end pays debt down from its
//      surplus, then lists on VOLUNTARY terms (never "deleverage", never
//      forced): the lender's ladder is the only forced seller.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const ok = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${msg}`); if (!c) bad++; };

let g = E.firstListings(E.newGame(Number(process.env.SEED ?? 12007), parcels), parcels, bbls);
console.log("the opening");
{
  const firms = E.livingRivals(g);
  // (a builder's dealt figure is its loan-to-cost, step 7's; its mind caps it)
  const over = firms.filter((r) => (r.builderProf ? E.mindOf(g, r).ltvTarget : r.targetLtv) > E.mindOf(g, r).ltvMax + 1e-9);
  ok(!over.length, `every firm's target is under its mandate's ceiling (${over.length} of ${firms.length} over${over.length ? ": " + over.slice(0, 3).map((r) => `${r.name} ${r.targetLtv} > ${E.mindOf(g, r).ltvMax}`).join(", ") : ""})`);
  const core = firms.filter((r) => E.mindOf(g, r).capital === "core_open_end");
  ok(core.every((r) => r.targetLtv <= 0.35), `open-end core funds open at or under 35% (${core.map((r) => r.targetLtv).join(", ") || "none on this seed"})`);
  ok(firms.every((r) => Math.abs(E.dealLtvCap(g, r) - Math.min(E.mindOf(g, r).ltvTarget, E.mindOf(g, r).ltvMax)) < 1e-12), "a deal is levered at the mandate's target");
  const lev = (r) => (r.aum ?? 0) > 0 ? r.debt / r.aum : 0;
  const book = firms.filter((r) => (r.aum ?? 0) > 0);
  const openOver = book.filter((r) => lev(r) > E.mindOf(g, r).ltvMax + 0.02);
  console.log(`    opening books over their ceiling by more than two points: ${openOver.length} of ${book.length}`);
  ok(openOver.length <= Math.ceil(book.length * 0.1), "the opening books are levered inside their mandates");
}

for (let m = 0; m < 2; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
console.log(`month ${g.month}: the quarter's end`);
{
  const s = structuredClone(g);
  // a firm with let buildings and loans, pushed over its ceiling
  const r = E.livingRivals(s).find((x) => !x.stressMs && !x.rules?.includes("neverSells") && x.bbls.length >= 4
    && E.rowsOf(s, x).filter((y) => y.balance > 0).length >= 2 && (x.aum ?? 0) > 0);
  ok(!!r, "the town has a levered firm with a book");
  if (r) {
    const ceiling = E.mindOf(s, r).ltvMax;
    const rows = E.rowsOf(s, r).filter((y) => y.balance > 0);
    const want = (ceiling + 0.1) * r.aum;
    const k = want / Math.max(1, r.debt);
    for (const y of rows) y.balance = Math.round(y.balance * k);
    E.syncDebt(s, r);
    r.cash = 0; r.uncalled = 0;
    const before = s.listings.filter((l) => l.sellerId === r.id).length;
    const debt0 = r.debt;
    console.log(`    ${r.name} (${E.mindOf(s, r).capital}): leverage ${(r.debt / r.aum).toFixed(2)} against ${ceiling}`);
    E.tickRivals(s, parcels);
    const mine = s.listings.filter((l) => l.sellerId === r.id && l.listedM === s.month);
    console.log(`    listed this month: ${mine.length} (${mine.map((l) => l.reason).join(", ")}); before ${before}`);
    ok(!mine.some((l) => l.reason === "deleverage"), "no listing is a forced 'deleverage'");
    ok(mine.length > 0 || r.debt < debt0, `it moves to cure: lists or pays down (debt ${Math.round(debt0 / 1e3)}K -> ${Math.round(r.debt / 1e3)}K)`);
    ok(mine.every((l) => l.reason === "voluntary" || l.reason === "maturity" || l.reason === "fund-life"), "a mandate's cure sells on voluntary terms");
  }
  ok(!s.listings.some((l) => l.reason === "deleverage" && l.listedM === s.month), "no firm in the town lists as a compelled 'deleverage' seller");
}

console.log(bad ? `\n${bad} failed` : "\nall passed");
process.exit(bad ? 1 : 0);
