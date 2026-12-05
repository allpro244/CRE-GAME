// HOW CONTESTED IS A NEW LOAN? (BANKING_COMPETITION_PLAN.md step 2)
//
//   YEARS=30 SEED=1001 node tools/loan-competition.mjs
//
// Reads the contest record the desks keep on the loan tape (rivalDebt.ts
// noteCompetition, folded into s.loanTape[].cmp by lenders.ts): per segment
// and per five years, how many new loans were written, how many only one
// desk would write, how far the winner was under the best other quote, and
// what the winner charged over its own economic cost on the loan. A
// competitive market shows winners' margins no wider than the gap to the
// runner-up; a margin well over that gap is a desk charging what no rival
// forces it to give back. A NEGATIVE gap means a cheaper desk quoted the
// amount but the loan went elsewhere — it had no room for this borrower
// (deskHasRoom / deskRoom), so it was not really in the contest. First read
// (seed 1001, 10 years): income loans won at 0.66-0.89 pts over own cost with
// the runner-up only 0.27-0.56 behind; the bridge fund's gap negative.
// A report, nothing gates. Rebuild the bundle first
// (`pnpm engine`).
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
await import(join(APP, "test", "fresh.mjs"));
const E = await import(process.env.ENGINE ?? join(APP, "test", ".engine.mjs"));
const { loadCity } = await import(join(APP, "test", "city.mjs"));
const SEED = Number(process.env.SEED ?? 1001);
const YEARS = Number(process.env.YEARS ?? 30);
const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(SEED, parcels), parcels, bbls);
const buckets = new Map();   // "seg|yr5" -> sums
let seen = 0;
for (let m = 0; m < YEARS * 12; m++) {
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  const row = g.loanTape?.[g.loanTape.length - 1];
  if (!row?.cmp || row.m < seen) continue;
  seen = row.m + 1;
  const y5 = Math.floor(row.m / 60) * 5;
  for (const [seg, c] of Object.entries(row.cmp)) {
    const k = `${seg}|${y5}`;
    const b = buckets.get(k) ?? { n: 0, sole: 0, gapSum: 0, marginSum: 0 };
    b.n += c.n; b.sole += c.sole; b.gapSum += c.gapSum; b.marginSum += c.marginSum;
    buckets.set(k, b);
  }
}
console.log(`\nLOAN COMPETITION — seed ${SEED}, ${YEARS} years, default city (points a year)\n`);
console.log("segment     years    loans  sole%   gap to runner-up   margin over own cost");
for (const [k, b] of [...buckets.entries()].sort()) {
  const [seg, y5] = k.split("|");
  const contested = b.n - b.sole;
  console.log(`${seg.padEnd(10)}  ${String(y5).padStart(2)}-${String(+y5 + 4).padStart(2)}  ${String(b.n).padStart(6)}  ${(100 * b.sole / Math.max(1, b.n)).toFixed(0).padStart(4)}%  ${(contested ? b.gapSum / contested : NaN).toFixed(2).padStart(17)}  ${(b.marginSum / Math.max(1, b.n)).toFixed(2).padStart(21)}`);
}
if (!buckets.size) { console.log("  no contests recorded — the record is not being written"); process.exit(1); }
