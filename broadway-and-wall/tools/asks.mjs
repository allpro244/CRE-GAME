// WHAT BUILDINGS PUT UP FOR SALE BY CHOICE ASK, two builds side by side, from the .asks lines engine-rs/src/bin/town-figures.rs
// writes: against their appraisal, and against what the town's firms would pay and can.
//   node tools/asks.mjs <before dir> <after dir> [--towns t]
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dirs = process.argv.slice(2, 4), i = process.argv.indexOf("--towns"), pre = i < 0 ? "t" : process.argv[i + 1];
const files = readdirSync(dirs[0]).filter((f) => f.startsWith(pre) && f.endsWith(".asks") && existsSync(join(dirs[1], f)));
const sides = dirs.map((d) => files.map((f) => readFileSync(join(d, f), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.ap > 0)));
const mid = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const share = (f) => (d) => (100 * d.filter(f).length) / d.length;
const fresh = (x) => x.listed === x.m, sold = (x) => fresh(x) && x.best > 0;
const LINES = [
  ["Middle first ask, % of appraisal", fresh, (d) => 100 * mid(d.map((x) => x.ask / x.ap))],
  ["Middle first ask, % of the best buyer's price", sold, (d) => 100 * mid(d.map((x) => x.ask / x.best))],
  ["Middle best buyer's price, % of appraisal", sold, (d) => 100 * mid(d.map((x) => x.best / x.ap))],
  ["First asks under the second best buyer's price, %", sold, share((x) => x.ask < x.next * 0.999)],
  ["First asks 10% or more under the best buyer's price, %", sold, share((x) => x.ask <= 0.9 * x.best)],
  ["First asks 25% or more under it, %", sold, share((x) => x.ask <= 0.75 * x.best)],
  ["On the market in a month, asking 10% or more under appraisal, %", () => true, share((x) => x.ask <= 0.9 * x.ap)],
  ["On the market in a month, asking 25% or more under appraisal, %", () => true, share((x) => x.ask <= 0.75 * x.ap)],
  ["On the market in a month, asking 40% or more under appraisal, %", () => true, share((x) => x.ask <= 0.6 * x.ap)],
];
console.log(`${files.length} towns\n| Buildings for sale by choice | Before | After | Up |\n|---|---|---|---|`);
for (const [name, pick, f] of LINES) {
  const per = sides.map((towns) => towns.map((t) => f(t.filter(pick)))), all = sides.map((towns) => f(towns.flat().filter(pick)));
  const d = per[1].map((x, k) => x - per[0][k]).filter((x) => Number.isFinite(x) && x !== 0);
  console.log(`| ${name} | ${all[0].toFixed(1)} | ${all[1].toFixed(1)} | ${d.filter((x) => x > 0).length}/${d.length} |`);
}
console.log(`First asks read: ${sides.map((t) => t.flat().filter(fresh).length).join(" and ")}`);
