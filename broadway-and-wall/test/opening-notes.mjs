// THE OPENING DEBT BOOK IS DERIVED (step 8 8.22, design D22): each private
// deed's note comes from its holder's leverage target and its basis month
// (streetLoans.ts openingNote), with no coin or hash. Prints the opening LTV
// by holder kind and the clear share, and checks the book is consistent:
// no note over its holder's target, none on a lender's book, some deeds
// amortised clear, and the year-one defaults are counted.
//
//   pnpm engine && node test/opening-notes.mjs [months]
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const MONTHS = Number(process.argv[2] ?? 12);
const loaded = loadCity(0, E.normalizeParcels);
const P = loaded.parcels;
let g = E.firstListings(E.newGame(7919, P), P, loaded.bbls);
// the desks seed the book at the register's first read, in the first month
g = E.advanceMonth(g, P, loaded.bbls);
const L = g.streetLoans ?? {};
const by = {};
let over = 0, onLender = 0, deeds = 0, clear = 0, debt = 0, value = 0;
for (const bbl of loaded.bbls) {
  const h = E.holderOf(g, P, bbl);
  if (!h) continue;
  const rec = E.resolveRec(P, g, bbl);
  if (!rec) continue;
  const v = E.assetValue(rec, g.econ, E.gradeOf(g, rec));
  if (!(v > 0)) continue;
  const x = L[bbl] && L[bbl].holderId === h.id ? L[bbl] : null;
  const k = (by[h.kind] ??= { n: 0, clear: 0, debt: 0, value: 0 });
  k.n++; k.value += v; deeds++; value += v;
  if (!x) { k.clear++; clear++; continue; }
  k.debt += x.balance; debt += x.balance;
  if (h.kind === "lender") onLender++;
  if (x.balance > E.holderMind(g, h).ltvTarget * x.value * 1.001 + 1) over++;
}
console.log("\nOPENING BOOK BY HOLDER KIND\n");
for (const [kind, k] of Object.entries(by)) console.log(`  ${kind.padEnd(12)} deeds ${String(k.n).padStart(5)}  clear ${(100 * k.clear / k.n).toFixed(0).padStart(3)}%  LTV ${(100 * k.debt / Math.max(1, k.value)).toFixed(1)}%`);
console.log(`  all          deeds ${deeds}  clear ${(100 * clear / Math.max(1, deeds)).toFixed(0)}%  LTV ${(100 * debt / Math.max(1, value)).toFixed(1)}%\n`);
check(deeds > 0 && debt > 0, "the register opens with a debt book");
check(over === 0, `no opening note over its holder's leverage target (${over})`);
check(onLender === 0, "no note on a lender's own book");
check(clear > 0 && clear < deeds, "some deeds are clear, and not all");
let defaults = 0;
for (let m = 1; m < MONTHS; m++) {
  g = E.advanceMonth(g, P, loaded.bbls);
  for (const x of Object.values(g.streetLoans ?? {})) if (x.status !== "current" && x.arrearsMs === 1) defaults++;
}
console.log(`  missed first payments over ${MONTHS} months: ${defaults}`);
console.log(bad ? `\n${bad} FAILED` : "\nall OK");
process.exit(bad ? 1 : 0);
