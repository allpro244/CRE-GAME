// THE BUY BOX FILTERS WHAT STOPS THE CLOCK, AND NOTHING ELSE.
//
// A broker's first look used to stop Yr/Skip/Play on anything; with a box set,
// only a first look inside it is a decision. The listing is still on the tape.
//
//   pnpm engine && node test/buybox.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const lookKeys = (g) => E.attentionItems(g, parcels).filter((a) => a.key.startsWith("early-look:") || a.key.startsWith("broker:")).map((a) => a.key);

console.log("\nBUY BOX — only what matches stops the clock\n");
// The world this filter is tested in: deal-by-deal builders raising 90/10, as
// before rivalDealTerms became the default (Oct 2026). On this seed the
// capital-starved street of the new default sells nothing a broker shows
// early inside twenty years, and this file is about the box, not the street.
let g = E.firstListings(E.newGame(31337, parcels, 40_000_000, { rivalDealTerms: false }), parcels, bbls);
// A firm that has closed through the town's brokers. First looks go to the
// buyers a shop has earned fees from (broker.ts EARLY_FEES), and cold calls to
// an idle desk with nothing owned are rare by design (actions.ts
// tickBrokerCalls) — so an idle player with no history may wait decades for
// one. The relationship is seeded as a working firm would have it.
E.creditBrokerFees(g, bbls, E.EARLY_FEES);
let found = null;
for (let m = 0; m < 240 && !found; m++) {
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 40_000_000 };
  if (lookKeys(g).length) found = g;
}
check(!!found, "a broker's first look or off-market file reaches the attention list with no box set");
if (found) {
  const keys = lookKeys(found);
  const tight = { ...found, buyBox: { maxAsk: 1 } };
  check(lookKeys(tight).length === 0, `a box no deal fits silences them (${keys.length} → ${lookKeys(tight).length})`);
  check(tight.listings.length === found.listings.length, "the tape itself is untouched");
  // A price ceiling alone admits every building; dirt is in a box only when
  // land was asked for and the lot pencils (inBuyBox), so the check is read on
  // the standing buildings.
  const built = (k) => { const b = k.split(":")[1]; const r = E.resolveRec(parcels, found, b); return !!r && r.class !== "land" && r.bldgArea > 0; };
  const wide = { ...found, buyBox: { maxAsk: 1e12 } };
  check(lookKeys(wide).filter(built).length === keys.filter(built).length, `a box every building fits changes nothing for buildings (${keys.filter(built).length} → ${lookKeys(wide).filter(built).length})`);
  const li = found.listings[0];
  check(E.inBuyBox({ ...found, buyBox: undefined }, parcels, li.bbl, li.ask), "no box means everything is in it");
  const rec = E.resolveRec(parcels, found, li.bbl);
  const other = ["office", "retail", "multifamily", "industrial"].find((u) => u !== rec.class);
  check(!E.inBuyBox({ ...found, buyBox: { uses: [other] } }, parcels, li.bbl, li.ask), `a ${rec.class} listing is outside a ${other}-only box`);
}

// LAND THAT PENCILS — a lot is in a land box only when its ask plus closing sits
// inside a builder's residual; the same test the Marketplace chip reads.
{
  // Searched across three economies: whether dirt pencils in a given twenty
  // years is the cycle's call (one seed's draw found none after the opening
  // policy rate moved to the bank's rule, Oct 2026), and the test is about
  // the box, not about one town's land market.
  let yes = null, no = null;
  for (const seed of [777, 12007, 550991]) {
    let gl = E.firstListings(E.newGame(seed, parcels, 40_000_000), parcels, bbls);
    for (let m = 0; m < 240 && !(yes && no); m++) {
      gl = E.advanceMonth(gl, parcels, bbls, adjacency);
      if (gl.gameOver) gl = { ...gl, gameOver: null, cash: 40_000_000 };
      E.reading(gl, () => { for (const li of gl.listings) {
        const rec = E.resolveRec(parcels, gl, li.bbl);
        if (rec?.class !== "land" || !(rec.lotArea > 0)) continue;
        const p = E.landPencils(rec, gl.econ, li.ask);
        if (p.pencils && !yes) yes = { g: gl, li };
        if (!p.pencils && !no) no = { g: gl, li };
      } });
    }
    if (yes && no) break;
  }
  check(!!yes && !!no, `the tape shows lots that pencil and lots that do not (${!!yes} / ${!!no})`);
  const box = { land: true };
  if (yes) check(E.inBuyBox({ ...yes.g, buyBox: box }, parcels, yes.li.bbl, yes.li.ask), "a lot that pencils is inside a land box");
  if (no) check(!E.inBuyBox({ ...no.g, buyBox: box }, parcels, no.li.bbl, no.li.ask), "a lot that does not pencil is outside it");
  if (yes) {
    // Hand-check the residual test: at the residual less closing it pencils;
    // two dollars over and it does not. The residual is what a
    // building started this month leaves for the lot (screens.rs built_now):
    // you don't wait behind the lots built before it, which is all the
    // land's own price takes off, so that one is never the higher.
    const rec = E.resolveRec(parcels, yes.g, yes.li.bbl);
    const lr = E.landRead(rec, yes.g.econ), now = E.landPencils(rec, yes.g.econ, yes.li.ask).builderPsf;
    check(now > 0 && now >= lr.builder * (1 - 1e-9), `building now leaves the lot no less than the land's price counts on ($${now.toFixed(2)} and $${lr.builder.toFixed(2)} a foot)`);
    // Closing is a bill for the reports and the lawyer plus a share of the
    // price (closingcost.rs, #2265; it was a flat 2%). closingCosts answers in
    // whole dollars, so the line is known to a dollar or two.
    const pays = now * rec.lotArea, closing = (px) => E.closingCosts(yes.g, px, 1);
    let at = pays;
    for (let i = 0; i < 20; i++) at = pays - closing(at);
    check(closing(at) > 0 && E.landPencils(rec, yes.g.econ, at - 2).pencils && !E.landPencils(rec, yes.g.econ, at + 2).pencils,
      `the line is the builder's residual less its closing costs (${Math.round(at)} of ${Math.round(pays)}, ${closing(at)} to close)`);
    check(!E.inBuyBox({ ...yes.g, buyBox: { uses: ["office"] } }, parcels, yes.li.bbl, yes.li.ask), "a product box without land leaves the dirt out");
    const built = yes.g.listings.find((l) => E.resolveRec(parcels, yes.g, l.bbl)?.class !== "land");
    if (built) check(!E.inBuyBox({ ...yes.g, buyBox: box }, parcels, built.bbl, built.ask), "a land-only box leaves standing buildings out");
  }
}

console.log(bad ? `\n${bad} FAILED` : "\nall clear");
process.exit(bad ? 1 : 0);
