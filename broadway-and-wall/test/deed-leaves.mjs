// WHAT A DEED CARRIES WHEN IT LEAVES AN OWNER (2026-12-10).
//
// 1. A bank's repossession that runs out unsold is still the bank's
//    (sim.ts refreshListings). The REO is held on nothing but its listing
//    (receiverFor), so a lapse dropped the bank's title with it and the next
//    buyer paid nobody (money-audit "x:owner": seed 22, month 90, a desk's REO
//    listed m78, lapsed m89, bought m90). The listing is renewed for the
//    desk's term; an ordinary owner's lapsed listing still leaves the tape.
// 2. The player's deed leaves in the condition it was kept in (value.ts
//    leaveDeedCond), on the street's record, as a firm's does (rivals.ts
//    forgetDeed): the street reads the index the player's plan kept, not the
//    deed's age estimate.
// 3. A firm winds up and its family keeps the building. The register opens
//    the family's account at its next read; a sale before that paid nobody
//    (money-audit "x:owner": seed 11 month 36, seed 22 month 98).
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const clone = (x) => structuredClone(x);

const g0 = E.firstListings(E.newGame(12007, parcels), parcels, bbls);

// ---- 1. a lapsed REO listing stays the bank's
{
  const built = (b) => { const r = E.resolveRec(parcels, g0, b); return r && r.class !== "land" && r.bldgArea > 0; };
  const free = E.reading(g0, () => bbls.filter((b) => built(b) && !g0.holdings[b] && !E.ownerOf(g0, b) && !g0.listings.some((l) => l.bbl === b)));
  const desk = g0.lenders[0].name;
  const [a, b] = free;
  const g = clone(g0);
  const lapse = g.month + 1;   // runs out the month the tape is next reviewed
  g.listings.push({ bbl: a, ask: 1_000_000, listedM: g.month - 11, expiresM: lapse, distress: true, receiverFor: desk, reason: "receiver", reoBook: 1_000_000, reoLoss: 0, reserve: 900_000 });
  g.listings.push({ bbl: b, ask: 1_000_000, listedM: g.month - 11, expiresM: lapse, reason: "review", reserve: 900_000 });
  const x = E.advanceMonth(g, parcels, bbls, adjacency);
  const reo = x.listings.find((l) => l.bbl === a);
  check(!!reo && reo.receiverFor === desk && reo.expiresM > x.month, `the desk's REO that ran out unsold is relisted by the desk (${reo ? `to month ${reo.expiresM}` : "dropped"})`);
  check(!!reo && reo.reoBook === 1_000_000, "on the book it was carried at");
  check(!x.listings.some((l) => l.bbl === b), "an ordinary owner's lapsed listing leaves the tape");
}

// ---- 2. the player's deed leaves in the condition it was kept in
{
  let g = clone(g0);
  const cand = g.listings.filter((l) => { const r = E.resolveRec(parcels, g, l.bbl); return r && r.class !== "land" && r.bldgArea > 4000 && l.ask > 400_000 && l.ask < 4_000_000; });
  let bbl = null;
  for (const l of cand) {
    if (!((E.buyQuote(g, parcels, l.bbl, l.ask, "harbor", 1).principal ?? 0) > 0)) continue;
    const r = E.executePurchase(g, parcels, l.bbl, l.ask, "harbor", false, 1);
    if (!r.err && r.s.holdings[l.bbl]?.loan) { g = r.s; bbl = l.bbl; break; }
  }
  check(!!bbl, `bought a building on a note (${bbl})`);
  if (bbl) {
    const rec = E.resolveRec(parcels, g, bbl);
    const kept = 0.517;   // under the building's ceiling (condCeiling), so the street reads it unclamped
    g.holdings[bbl].condIdx = kept;
    E.openWorkout(g, bbl, "arrears", g.holdings[bbl].loan.monthlyPmt);
    const r = E.deedInLieu(g, parcels, bbl);
    check(!r.err && !r.s.holdings[bbl], `handed back with the keys${r.err ? ` (${r.err})` : ""}`);
    if (!r.err) {
      const q = E.streetCondIdx(r.s, rec);
      check(r.s.deedCond?.[bbl]?.q === kept && q !== null && Math.abs(q - kept) < 1e-9, `the street reads the index it was kept at (${q?.toFixed(3)}, kept ${kept})`);
    }
  }
}

// ---- 3. a firm winds up and its family keeps the building: sold before the register's next read, the family is paid
{
  const g = clone(g0);
  const l = g.listings.find((l) => { const r = E.resolveRec(parcels, g, l.bbl); return r && r.class !== "land" && l.ask > 400_000 && l.ask * 1.05 < g.cash /* bought for cash, with its closing costs */ && !l.receiverFor && !l.sellerId && !E.ownerOf(g, l.bbl); });
  check(!!l, "a building for sale by its private owner");
  delete g.streetDeedHolder?.[l.bbl]; delete g.streetLoans?.[l.bbl];
  (g.retiredHolders ??= []).push({ id: "xr1", name: "Test Family Holdings", kind: "local", tier: "middle", since: 2000, note: "" });
  (g.deedHolder ??= {})[l.bbl] = { id: "xr1", m: g.month };
  const r = E.executePurchase(g, parcels, l.bbl, l.ask, "cash", false, 1);
  const got = r.err ? 0 : (r.s.holderCash?.xr1 ?? 0) + (r.s.holderSaved?.xr1?.usd ?? 0);   // (what it puts by for its next building is its money too)
  check(!r.err && got > 0.5 * l.ask && got <= l.ask, `the family gets the price less its costs and tax (${r.err ?? `$${Math.round(got).toLocaleString()} of $${l.ask.toLocaleString()}`})`);
}

console.log(bad ? `\n${bad} FAILED\n` : "\nPASS — a deed leaves with its owner's title and its condition\n");
process.exit(bad ? 1 : 0);
