// WHERE A SELLER IS READ TO SETTLE (playtest 2026-12-07: the buy file opened
// at the ask less 6% while every seller countered at full ask). The file now
// opens at the ask, and the tick on its price line is acquire.ts settleRead:
// the seller's line read the way a firm on the street reads it.
//
//   pnpm engine && node test/settle-read.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const k = (v) => `$${Math.round(v / 1000)}K`;

console.log("\nSETTLE READ\n");
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
// A seller with months left to come down in: a counter in the month before its
// last is its price, not a pace (checked at the end). An opening listing can be
// months old already, so look over the towns for one.
let g, li;
for (const seed of [44101, 44102, 44103, 44104, 44105, 44106]) {
  g = E.firstListings(E.newGame(seed, parcels, 5_000_000), parcels, bbls);
  li = (g.listings ?? []).find((l) => l.ask > 0 && l.expiresM - 1 >= g.month + 3);
  if (li) break;
}
check(!!li, `a listing with three months left on it${li ? ` (${li.expiresM - 1 - g.month})` : ""}`);
if (!li) process.exit(1);

check(E.settleRead(g, parcels, "no-such-bbl") === null, "no listing, no read");

// No concession anywhere on the record: the seller is read at its ask.
g.buyerRecord = {};
const r0 = E.settleRead(g, parcels, li.bbl);
check(r0 && r0.c === undefined && r0.G === Math.round(li.ask), `no record: the read is the ask (${k(r0?.G ?? 0)} vs ask ${k(li.ask)})`);

// A street that has come off its asks ~10% on average: the read falls with it.
const c = Math.log(1 / 0.9);
// (concessionRead caches per state and month: a fresh state reads the new record)
const g1 = { ...g, buyerRecord: { "holder:a": { signed: 0, failed: 0, cN: 4, cSum: 4 * c, cSq: 4 * c * c }, "holder:b": { signed: 0, failed: 0, cN: 4, cSum: 4 * c, cSq: 4 * c * c } } };
const r1 = E.settleRead(g1, parcels, li.bbl);
check(r1 && r1.G < li.ask && Math.abs(r1.G / li.ask - 0.9) < 0.02,
  `a street that gives 10% off its asks: the read is ~90% of the ask (${k(r1?.G ?? 0)} of ${k(li.ask)})`);
check(r1 && r1.T >= g.month, "its last month is not in the past");

// The seller's own counter in your talk fixes the line (negotiation.ts readLine).
const id = E.negId(li.bbl, { k: "player" });
const A0 = li.ask, T = li.expiresM - 1;
const said = Math.round(A0 * 0.97);
g.negs = { ...(g.negs ?? {}), [id]: { id, bbl: li.bbl, via: "listing", buyer: { k: "player" }, seller: { k: "holder", id: "x" },
  openedM: g.month, t0: g.month, T, clock: "listing", A0, offers: [{ m: g.month, by: "seller", price: said }], state: "open" } };
const r2 = E.settleRead(g, parcels, li.bbl);
check(r2 && r2.fromWord && !r2.paced && r2.hi <= said && r2.G <= said && r2.G > 0, `after the seller's counter of ${k(said)}, the read is no more than its word (${k(r2?.G ?? 0)})`);
// One counter does not say how low it goes: the read stays as wide as the street's own record.
const spread = { "holder:a": { signed: 0, failed: 0, cN: 2, cSum: 0.2, cSq: 0.04 }, "holder:b": { signed: 0, failed: 0, cN: 2, cSum: 0.4, cSq: 0.1 } };
const r3 = E.settleRead({ ...g, buyerRecord: spread }, parcels, li.bbl);
check(r3 && !r3.paced && r3.lo < r3.hi * 0.97, `one counter leaves a range (${k(r3?.lo ?? 0)} to ${k(r3?.hi ?? 0)})`);
// Counters in two months show its pace, and the line is solved to the target.
const target = A0 * 0.85, at = (m) => A0 - (A0 - target) * ((m + 1 - g.month) / (T - g.month));
const neg2 = { ...g.negs[id], offers: [{ m: g.month, by: "seller", price: at(g.month) }, { m: g.month + 1, by: "seller", price: at(g.month + 1) }] };
const r4 = E.settleRead({ ...g, month: g.month + 1, negs: { ...g.negs, [id]: neg2 } }, parcels, li.bbl);
check(r4 && r4.paced && Math.abs(r4.G - target) < 2 && r4.lo === r4.hi, `two months of counters: the read is the target (${k(r4?.G ?? 0)} of ${k(target)})`);
// A counter in the month before the last is the last price it names: one price, its own. (In its last month it may still take less.)
const late = { ...g, buyerRecord: spread, month: T - 1, negs: { ...g.negs, [id]: { ...g.negs[id], offers: [{ m: T - 1, by: "seller", price: said }] } } };
const r5 = E.settleRead(late, parcels, li.bbl);
check(r5 && r5.paced && r5.lo === said && r5.hi === said && r5.G === said, `a counter in the month before its last is its price (${k(r5?.G ?? 0)} of ${k(said)})`);

console.log(bad ? `\n${bad} FAILED\n` : "\nall OK\n");
process.exit(bad ? 1 : 0);
