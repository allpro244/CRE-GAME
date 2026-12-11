// THE PREMIUM A PURCHASE REVEALS (holderFloor.ts revealPremium; the
// competitor rebuild, step 8 PR 8.04).
//
// 1. On deeds of a fresh town, priced at a range of prices: the revealed
//    premium is the highest in the holder's row whose keep covers the price
//    and its closing; and the churn invariant holds — the floor of a deed
//    just bought is never under P(1 + BUY_CLOSING)/(1 − c) unless the buyer
//    overpaid (its keep at the row's lowest premium does not cover it), or
//    it is an estate's (its floor is its keep less the tax carry).
// 2. In play: a change of hands the register reads stores a premium, and
//    the same invariant holds at that read.
//
//   pnpm engine && node test/revealed-premium.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const c = loadCity(0, E.normalizeParcels);
const P = c.parcels;

/** Floor against the gross-up of what was paid, for one deed and its stored premium. */
function invariant(g, h, bbl, px) {
  const rec = E.resolveRec(P, g, bbl);
  const hv = E.holderView(g, rec, bbl, h?.id);
  const f = hv ? E.holderFloor(g, P, h, rec, bbl, hv.view, hv.value) : null;
  if (!f) return null;
  const cost = E.streetSaleCost(1_000_000, g) / 1_000_000;
  const need = px * (1 + E.BUY_CLOSING) / (1 - cost);
  return { ok: f.F >= need * (1 - 1e-9), F: f.F, need, route: f.route };
}

{
  const g = E.firstListings(E.newGame(7919, P), P, c.bbls);
  let n = 0, viol = 0, over = 0, top = 0, inside = 0, bis = 0;
  for (const bbl of c.bbls.filter((_, i) => i % 7 === 0)) {
    const rec = E.resolveRec(P, g, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
    const h = E.holderOf(g, P, bbl);
    if (!h || h.kind === "lender") continue;
    const hv = E.holderView(g, rec, bbl, h.id);
    if (!hv) continue;
    for (const k of [0.8, 0.95, 1.05, 1.2]) {
      const px = Math.round(hv.value * k);
      const r = E.revealPremium(g, h, bbl, hv.view, px);
      if (!r) continue;
      n++;
      if (r.overpaid) { over++; continue; }
      const [lo, hi] = E.capitalRow(E.holderCapital(g, h)).premium;
      const K = (p) => E.holderKeep(g, h, hv.view, undefined, p).K;
      const want = px * (1 + E.BUY_CLOSING);
      if (r.pp >= hi) top++;
      else {
        inside++;
        // the highest premium whose keep covers the price: a hair above it does not
        if (K(r.pp) >= want && K(Math.min(hi, r.pp + (hi - lo) / 128)) < want) bis++;
      }
      if (h.kind === "estate") continue;
      const iv = invariant(g, h, bbl, px);
      if (iv && !iv.ok) viol++;
    }
    delete g.holderPrem?.[bbl];
  }
  console.log(`  ${n} reads: ${top} at the row's top, ${inside} inside it, ${over} overpaid`);
  check(n > 100 && inside > 10 && bis >= inside * 0.95, `the premium is the highest whose keep covers the price (${bis}/${inside} pinned within 1/128 of the range)`);
  check(viol === 0, `churn invariant: F ≥ P(1+c_buy)/(1−c) on every purchase not overpaid (${viol} violations)`);
}

{
  // Firms rarely sell to the market in a town's first years, so the test
  // makes the changes of hands itself: twenty private buildings resold off the
  // tape (owners.ts deedSalt draws the register's new holder) at their value,
  // the price noted as a market sale would note it (noteRegisterBuy).
  let g = E.firstListings(E.newGame(4243, P), P, c.bbls);
  g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
  const sold = [];
  for (const bbl of c.bbls) {
    if (sold.length >= 20) break;
    const rec = E.resolveRec(P, g, bbl);
    if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || g.listings.some((l) => l.bbl === bbl)) continue;
    const h = E.holderOf(g, P, bbl);
    const v = g.streetDeedValue?.[bbl];
    if (!h || h.kind === "lender" || !(v > 0)) continue;
    (g.deedSalt ??= {})[bbl] = g.month;
    E.noteRegisterBuy(g, bbl, Math.round(v * 0.9), "x:test");
    sold.push(bbl);
  }
  const m0 = g.month;
  // stop at the month the register reads them, so the floor is read at the
  // purchase (a premium the opening read for the old holder is not that read)
  while (g.month < m0 + 4 && !sold.some((b) => (g.holderPrem?.[b]?.m ?? -1) >= m0)) g = E.advanceQuarter(g, P, c.bbls, c.adjacency);
  let reads = 0, viol = 0, over = 0, est = 0;
  for (const bbl of sold) {
    const r = g.holderPrem?.[bbl];
    const h = E.holderOf(g, P, bbl);
    if (!r || !h || h.id !== r.holderId) continue;
    reads++;
    if (r.overpaid) { over++; continue; }
    if (h.kind === "estate") { est++; continue; }
    const iv = invariant(g, h, bbl, r.px);
    if (iv && !iv.ok) { viol++; if (viol <= 3) console.log(`    ${bbl} ${h.kind}: F ${Math.round(iv.F)} < ${Math.round(iv.need)} (${iv.route})`); }
  }
  console.log(`  ${sold.length} resales: ${reads} premiums read at the change of hands, ${over} overpaid, ${est} estates`);
  check(reads >= sold.length * 0.8, "the register stores a revealed premium at a change of hands");
  check(viol === 0, `in play, the floor at the purchase covers the price paid grossed up (${viol} violations)`);
}

// 3. WHAT HOLDING REVEALS (revealHolding): a holder of record found holding a
//    deed at the opening bought it in its in-service year at that year's
//    market, the US commercial property index over CPI-U (realCreLevel), so
//    the price its premium is read on is today's value at that level, and
//    its tax basis is the same price in that year's dollars.
{
  check(E.realCreLevel(2000) === 1 && E.realCreLevel(1993) < 0.8 && E.realCreLevel(1989) > 1.05 && E.realCreLevel(1980) > 1.1,
    `the real level: 1980 ${E.realCreLevel(1980).toFixed(2)}, 1989 ${E.realCreLevel(1989).toFixed(2)}, 1993 ${E.realCreLevel(1993).toFixed(2)}, 2000 1.00`);
  const g = E.firstListings(E.newGame(7919, P), P, c.bbls);
  let n = 0, off = 0, basisOff = 0, under = 0, overp = 0;
  for (const [bbl, r] of Object.entries(g.holderPrem ?? {})) {
    if (!r.held || r.m !== 0) continue;
    const h = E.holderOf(g, P, bbl);
    const rec = E.resolveRec(P, g, bbl);
    if (!h || h.id !== r.holderId || !rec) continue;
    const hv = E.holderView(g, rec, bbl, h.id);
    if (!hv) continue;
    const b = E.holderBasis(g, rec, bbl, h, hv.value);
    if (b.boughtM !== null || b.inServiceY >= 2000) continue;
    n++;
    const want = hv.value * E.realCreLevel(b.inServiceY);
    if (Math.abs(r.px / want - 1) > 0.01) off++;
    if (Math.abs(b.B / (want * E.cpiAt(b.inServiceY) / E.cpiAt(2000)) - 1) > 0.01) basisOff++;
    if (want < hv.value * 0.98) under++; else if (want > hv.value * 1.02) overp++;
  }
  check(n > 50 && off === 0, `${n} holdings read at the opening: each on today's value at its in-service year's real level (${off} off)`);
  check(basisOff === 0, `and its tax basis is the same price in that year's dollars (${basisOff} off)`);
  check(under > 0 && overp > 0, `bought under today's level ${under}, over it ${overp}: the holders differ by when they bought`);
}

if (bad) { console.log(`\nrevealed-premium: ${bad} FAILED`); process.exit(1); }
console.log("\nrevealed-premium: all clear");
