// THE DENOMINATOR EFFECT (step 8 8.24, holderAlloc.ts): an institution on
// the register holds its buildings inside a portfolio with a real-estate
// target. Its liquid book follows the equity index (eqIndex, off the town's
// own economy); when the index falls and the buildings are still carried at
// their appraisals, real estate runs over its range and the institution
// lists the excess. With the index flat it lists nothing.
//
//   pnpm engine && node test/holder-alloc.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const loaded = loadCity(0, E.normalizeParcels);
const P = loaded.parcels;
const g0 = E.firstListings(E.newGame(7919, P), P, loaded.bbls);

const e = g0.econ;
const base = E.eqIndex(e);
check(E.eqIndex({ ...e, outputIdx: (e.outputIdx ?? 1) * 0.8 }) < base, "the index falls with output");
check(E.eqIndex({ ...e, indexRate: (e.indexRate ?? 0) + 2 }) < base, "the index falls when real rates rise");

const at = (g, m) => ({ ...g, month: m, listings: [...g.listings] });
const g = at(g0, E.ALLOC_REVIEW_MONTH);
check(E.rebalanceSales(at(g0, E.ALLOC_REVIEW_MONTH + 1), P, loaded.bbls).length === 0, "nothing off its review month");
const first = E.rebalanceSales(g, P, loaded.bbls);
const n = Object.keys(g.holderAlloc ?? {}).length;
check(first.length === 0 && n > 0, `the first review anchors ${n} institutions on target and sells nothing`);
const flat = { ...g, month: g.month + 12 };
check(E.rebalanceSales(flat, P, loaded.bbls).length === 0, "a flat year sells nothing");
const crash = { ...flat, month: flat.month + 12, econ: { ...flat.econ, outputIdx: (flat.econ.outputIdx ?? 1) * 0.9, indexRate: (flat.econ.indexRate ?? 0) + 3 } };
const sold = E.rebalanceSales(crash, P, loaded.bbls);
const ratio = E.eqIndex(crash.econ) / E.eqIndex(flat.econ);
check(sold.length > 0, `after the index falls to ${(100 * ratio).toFixed(0)}%, institutions list ${sold.length} buildings`);
const holders = new Set(sold.map((x) => x.holder));
check([...holders].every((id) => E.holderOf(crash, P, sold.find((x) => x.holder === id).bbl)?.kind === "institution"), "only institutions rebalance");
console.log(bad ? `\n${bad} FAILED` : "\nall OK");
process.exit(bad ? 1 : 0);
