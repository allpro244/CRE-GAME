// LAND, TWO BUILDS SIDE BY SIDE on the same towns, three runs a town on each side: how far the reading of its sales strays,
// how appraisals move, and how they stand against the price the lot then fetches.
//   node tools/land-figures.mjs <before dir> <after dir> [--towns t]
// Each folder holds r0, r1, r2 (the town as dealt, and with $1,000 and $2,000 more for one firm), and in each the files
// engine-rs/src/bin/town-figures.rs writes: <town>.jsonl and <town>.lands. "Main alone" is the before side's three averages:
// what chance does by itself. "Luck" is how often random signs on the towns' differences would give one this large.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const [a, b] = process.argv.slice(2), at = process.argv.indexOf("--towns"), pre = at < 0 ? "t" : process.argv[at + 1];
const q = (v, p) => { if (!v.length) return NaN; const s = Float64Array.from(v).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const share = (v, f) => (v.length ? (100 * v.filter(f).length) / v.length : NaN), mean = (v) => v.reduce((x, y) => x + y, 0) / v.length;
const lines = (f) => readFileSync(f, "utf8").trim().split("\n").map((l) => JSON.parse(l));
function town(dir, name) {
  const o = {}, L = lines(join(dir, `${name}.lands`)), Y = lines(join(dir, `${name}.jsonl`));
  const reads = new Map(), last = new Map();
  for (const x of L) if (x.t === "read") { if (!reads.has(x.bbl)) reads.set(x.bbl, new Map()); reads.get(x.bbl).set(x.m, x); }
  const all = [...reads.values()].flatMap((r) => [...r.values()]).filter((x) => x.sales > 0 && x.inc > 0);
  o["Sales reading over the lot's own sum: over 3 times, % of readings"] = share(all, (x) => x.sales > 3 * x.inc);
  o["Sales reading over 3 times what the lot is carried at, %"] = share(all, (x) => x.sales > 3 * x.kept);
  o["  highest, times"] = all.reduce((m, x) => Math.max(m, x.sales / x.kept), 0);
  const moves = [], jumps = [];
  for (const r of reads.values()) for (const [m, x] of r) { const y = r.get(m + 12); if (!y || y.lot !== x.lot) continue; if (x.kept > 0) moves.push(y.kept / x.kept); if (x.sales > 0 && y.sales > 0) jumps.push(y.sales / x.sales); }
  o["Sales reading more than doubles or halves in a year, %"] = share(jumps, (v) => v > 2 || v < 0.5);
  o["Land appraisal moves over 30% in a year, %"] = share(moves, (v) => v > 1.3 || v < 1 / 1.3);
  o["  more than doubles or halves, %"] = share(moves, (v) => v > 2 || v < 0.5);
  o["  biggest rise, times"] = moves.reduce((m, v) => Math.max(m, v), 0);
  const lots = L.filter((x) => x.t === "lot" && !x.forced && x.mark > 0), gap = (v) => mean(v.map((x) => Math.abs(Math.log(x)))) * 100;
  const ap = lots.map((x) => x.mark / x.psf);
  o["Lot appraisal against its price: average gap, %"] = gap(ap); o["  middle, times"] = q(ap, 0.5); o["  over twice the price, %"] = share(ap, (v) => v > 2);
  // (whose site, as a builder and as lots sell, comes to well over what the building earns: the same buildings whichever build appraises them)
  const sheds = L.filter((x) => x.t === "bldg" && x.was?.ap > 0 && x.was.earns < 0.6 * Math.min(x.was.site, x.was.kept * x.was.lot));
  for (const [t, f] of [["Building on its site, nobody forced", false], ["Building on its site, forced sale", true]]) {
    const v = sheds.filter((x) => x.forced === f).map((x) => x.was.ap / x.px);
    o[`${t}: appraisal over price, middle`] = q(v, 0.5); o[`  over twice the price, % (${f ? "forced" : "free"})`] = share(v, (x) => x > 2); o[`  how many a year (${f ? "forced" : "free"})`] = v.length / Y.length;
  }
  const every = L.filter((x) => x.t === "bldg" && x.was?.ap > 0 && !x.forced).map((x) => x.was.ap / x.px);
  o["All buildings, nobody forced: average gap, %"] = gap(every);
  o["Land sold, $ a foot"] = q(lots.map((x) => x.psf), 0.5); o["Empty lots carried at, $ a foot"] = q([...reads.values()].flatMap((r) => [...r.values()].map((x) => x.kept)), 0.5);
  const loans = L.filter((x) => x.t === "loans");
  o["Loans on land, $M"] = mean(loans.map((x) => x.bal / 1e6)); o["  how many"] = mean(loans.map((x) => x.n)); o["  late, % of them"] = (100 * loans.reduce((m, x) => m + x.late, 0)) / Math.max(1, loans.reduce((m, x) => m + x.bal, 0));
  for (const [k, t] of [["starts", "Buildings started a year"], ["startSf", "Feet started a year"], ["landSales", "Lots sold a year"], ["sales", "Buildings sold a year"], ["forced", "Forced sales a year"], ["psf", "Sale price of buildings, $ a foot"], ["late", "Late loans, % of all"], ["founded", "New firms a year"], ["failed", "Firms failed a year"]]) { const v = Y.map((y) => y[k]).filter(Number.isFinite); o[t] = v.length ? mean(v) : NaN; }
  return o;
}
const runs = ["r0", "r1", "r2"].filter((r) => existsSync(join(a, r)) && existsSync(join(b, r)));
const ok = (d, n) => runs.every((r) => existsSync(join(d, r, `${n}.done`)));
const names = [...new Set(readdirSync(join(a, "r0")).filter((f) => f.startsWith(pre) && f.endsWith(".done")).map((f) => f.slice(0, -5)))].filter((n) => ok(a, n) && ok(b, n));
const A = names.map((n) => runs.map((r) => town(join(a, r), n))), B = names.map((n) => runs.map((r) => town(join(b, r), n)));
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 1;
const luck = (d) => {
  const n = d.length, sum = Math.abs(d.reduce((x, y) => x + y, 0)), full = 2 ** n <= 20000, N = full ? 2 ** n : 20000;
  let hit = 0;
  for (let i = 0; i < N; i++) { let t = 0; for (let j = 0; j < n; j++) t += (full ? (i >> j) & 1 : rnd()) ? d[j] : -d[j]; if (Math.abs(t) >= sum - 1e-9) hit++; }
  return hit / N;
};
const avg = (v) => { const x = v.filter(Number.isFinite); return x.length ? mean(x) : NaN; };
const show = (x) => (!Number.isFinite(x) ? "." : Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));
console.log(`${names.length} towns, ${runs.length} runs each side\n\n| | Main | Main alone, run by run | This branch | Up in | Luck |\n|---|---|---|---|---|---|`);
for (const k of Object.keys(A[0][0])) {
  const x = A.map((t) => avg(t.map((r) => r[k]))), y = B.map((t) => avg(t.map((r) => r[k])));
  const d = x.map((v, i) => y[i] - v).filter(Number.isFinite), by = runs.map((_, r) => avg(A.map((t) => t[r][k])));
  console.log(`| ${k.replace(/^ {2}/, "&nbsp;&nbsp;").replace(/ \((free|forced)\)$/, "")} | ${show(avg(x))} | ${by.map(show).join(", ")} | ${show(avg(y))} | ${d.filter((v) => v > 0).length} of ${d.filter((v) => v !== 0).length} | ${(100 * luck(d)).toFixed(0)}% |`);
}
