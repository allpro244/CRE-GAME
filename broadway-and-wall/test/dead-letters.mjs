// A LETTER FOR SPACE THAT IS GONE LEAVES THE DESK THE MOMENT IT GOES.
//
//   pnpm engine && node test/dead-letters.mjs
//
// Playtest 2026-12-09: two letters from different tours for the same suite;
// the player signs the first, and the second stayed live for the rest of the
// month, refused on Accept ("lost the space") and flagged by the engine's own
// `loi` invariant. And a must-take expansion (a remnant under the demise
// floor, offered to the sitting tenant) must NOT be withdrawn: signLoi signs it.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (c, msg) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${msg}`); if (!c) bad++; };

let g = E.firstListings(E.newGame(7919, parcels, 50_000_000), parcels, bbls);
// a built, partly empty building off the tape, bought for cash
let bbl = null;
for (const li of [...g.listings].sort((a, b) => a.ask - b.ask)) {
  const rec = E.resolveRec(parcels, g, li.bbl);
  if (!rec || rec.class === "land" || rec.class === "house" || !(rec.bldgArea > 0)) continue;
  const r = E.executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
  if (r.err) continue;
  const h = r.s.holdings[li.bbl];
  const use = E.leasableUses(rec)[0];
  if (E.useVacantSf(rec, h, use, r.s.month) < 2 * E.minLettableSf(rec, use)) continue;
  g = r.s; bbl = li.bbl; break;
}
check(!!bbl, `bought a building with at least two suites empty (${bbl})`);
const rec = E.resolveRec(parcels, g, bbl);
const use = E.leasableUses(rec)[0];
const vac = E.useVacantSf(rec, g.holdings[bbl], use, g.month);
const floor = E.minLettableSf(rec, use);

// 1. two letters, two tours, each for all but a sliver of the vacancy
const base = { bbl, kind: "new", use, sector: "services", credit: 2, rentPsf: 30, termM: 60, tiPsf: 10, freeM: 0, bumpPct: 2.5, net: false, sf: Math.round(vac - floor / 2), expiresM: g.month + 3, m: g.month };
g = { ...g, lois: [{ ...base, id: 900001, name: "First & Co", tourId: 1 }, { ...base, id: 900002, name: "Second & Co", tourId: 2 }] };
const r = E.respondLOI(g, parcels, 900001, "accept");
check(!r.err, `the first letter signs (${r.err ?? r.msg})`);
const left = (r.s.lois ?? []).filter((l) => l.id === 900002);
check(left.length === 0, "the second letter, from another tour, is withdrawn the moment its space goes");
const v = E.checkInvariants(r.s, parcels, g).filter((x) => x.code === "loi");
check(v.length === 0, `no 'loi' invariant after the signing (${v.map((x) => x.detail).join(" | ").slice(0, 200)})`);

// 2. a must-take expansion: the remnant under the floor stays on the desk
{
  const s2 = r.s;
  const h2 = s2.holdings[bbl];
  const rem = E.useVacantSf(rec, h2, use, s2.month);
  const ti = h2.tenants.findIndex((t) => t.name === "First & Co");
  check(rem > 0 && rem < floor && ti >= 0, `a remnant under the floor is left (${Math.round(rem)} sf < ${floor})`);
  const exp = { ...base, id: 900003, name: "First & Co", kind: "expansion", tenantIdx: ti, sf: Math.round(rem) - 1, tourId: 3 };
  const s3 = { ...s2, lois: [exp] };
  E.withdrawDeadLetters(s3, parcels, s3.month);
  check(s3.lois.length === 1, "a must-take expansion for the remnant is not withdrawn");
  const s4 = { ...s2, lois: [{ ...exp, sf: Math.round(rem) + floor }] };
  E.withdrawDeadLetters(s4, parcels, s4.month);
  check(s4.lois.length === 0, "an expansion for more than is left (and more than a suite) is withdrawn");
}

console.log(bad ? `\ndead-letters: ${bad} FAIL` : "\ndead-letters: ok");
process.exit(bad ? 1 : 0);
