// PRINCIPALS' AGES AND RETIREMENTS (competitor rebuild step 9.10).
//  - a founder's age at founding follows the sourced law (firmMind.ts
//    foundingAge: mean 41.9, sd 11.6, truncated at 21);
//  - the opening roster is part-way through its careers: ages uniform between
//    founding and RETIRE_AGE, so its mean sits between the two;
//  - each January a principal at RETIRE_AGE leaves: the second steps up, a
//    hire fills the seat, and a lead's leaving restarts the fund sequence.
// Usage: node test/principal-ages.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let fails = 0;
const ok = (name, cond, detail = "") => { console.log(`  ${cond ? "OK  " : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); if (!cond) fails++; };

// the law itself
const parcels = structuredClone(P0);
let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
E.sync(g);
const xs = E.foundingAges(Array.from({ length: 2000 }, (_, i) => (i + 0.5) / 2000));
const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
ok("founding ages: truncated at 21", Math.min(...xs) >= 21, `min ${Math.min(...xs).toFixed(1)}`);
// the truncated normal's mean: μ + σ·φ(α)/(1 − Φ(α)), α = (21 − μ)/σ = −1.80 → 42.85 [M]
ok("founding ages: mean at the truncated law's 42.85", Math.abs(mean - 42.85) < 0.1, mean.toFixed(2));

const yr0 = E.START_YEAR;
const ages = g.rivals.flatMap((r) => E.mindOf(g, r).people.map((p) => yr0 - p.born));
const am = ages.reduce((a, b) => a + b, 0) / ages.length;
ok("opening roster: everyone 21 or over", ages.every((a) => a >= 21), `min ${Math.min(...ages)}`);
ok("opening roster: mid-career on average (between the founding mean and 67)", am > 45 && am < 60, `mean ${am.toFixed(1)} of ${ages.length}`);

// two Januaries: who reached 67 has gone, and every seat is filled
const old = new Map(g.rivals.map((r) => [r.id, E.mindOf(g, r).people.filter((p) => yr0 + 1 - p.born >= 67).map((p) => p.name)]));
for (let m = 0; m < 13; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
let gone = 0, stillThere = 0, seatsShort = 0;
for (const r of g.rivals) {
  // a firm bought or closed before January has no seats left to leave: its people stay on its record as they were
  if (r.failedM !== undefined && r.failedM < 12) continue;
  // (a firm founded this very month has its people from its founding, and they go on its record at its first review: mindOf has both)
  const now = E.mindOf(g, r).people.map((p) => p.name);
  if (now.length < 2 && r.failedM === undefined) seatsShort++;
  for (const n of old.get(r.id) ?? []) if (now.includes(n)) stillThere++; else gone++;
}
ok("a principal who reached 67 by January has retired", stillThere === 0 && gone > 0, `${gone} retired, ${stillThere} still seated`);
ok("every living firm's two seats are filled", seatsShort === 0, `${seatsShort} short`);
const reset = g.rivals.filter((r) => (r.record?.fund?.n ?? 9) === 1).length;
console.log(`  info  firms on a lead's first fund: ${reset}; retired in kind: ${g.rivals.filter((r) => r.endReason === "retired").length}`);
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
