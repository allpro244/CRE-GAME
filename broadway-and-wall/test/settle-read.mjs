// WHERE A SELLER IS READ TO SETTLE (playtest 2026-12-07: the buy file opened
// at the ask less 6% while every seller countered at full ask). The file now
// opens at the ask, and the tick on its price line is acquire.ts settleRead:
// the seller's line read the way a firm on the street reads it.
//
//   pnpm engine && node test/settle-read.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const k = (v) => `$${Math.round(v / 1000)}K`;

console.log("\nSETTLE READ\n");
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const g = E.firstListings(E.newGame(44101, parcels, 5_000_000), parcels, bbls);
const li = (g.listings ?? []).find((l) => l.ask > 0 && l.expiresM - 1 > g.month);
check(!!li, "a listing with time left on it");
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
const A0 = li.ask, T = Math.max(g.month + 1, li.expiresM - 1);
const said = Math.round(A0 * 0.97);
g.negs = { ...(g.negs ?? {}), [id]: { id, bbl: li.bbl, via: "listing", buyer: { k: "player" }, seller: { k: "holder", id: "x" },
  openedM: g.month, t0: g.month, T, clock: "listing", A0, offers: [{ m: g.month, by: "seller", price: said }], state: "open" } };
const r2 = E.settleRead(g, parcels, li.bbl);
check(r2 && r2.fromWord && r2.G <= said && r2.G > 0, `after the seller's counter of ${k(said)}, the read comes from its word (${k(r2?.G ?? 0)})`);

console.log(bad ? `\n${bad} FAILED\n` : "\nall OK\n");
process.exit(bad ? 1 : 0);
