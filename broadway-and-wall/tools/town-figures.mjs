// TWO BUILDS OF THE FIRMS SIDE BY SIDE on the same towns, from the lines engine-rs/src/bin/town-figures.rs writes.
//   node tools/town-figures.mjs <before dir> <after dir> [--towns t] [--from 1] [--to 25]
// Each measure is averaged over the years for each town. "up" is the towns that rose of those that moved. "luck" is how
// often random signs on the differences would give an average this large (every sign pattern, or 20,000 of them).
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const [a, b] = process.argv.slice(2);
const opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
if (!a || !b) { console.error("node tools/town-figures.mjs <before dir> <after dir> [--towns t] [--from 1] [--to 25]"); process.exit(2); }
const [pre, from, to] = [opt("towns", "t"), Number(opt("from", 1)), Number(opt("to", 25))];
const read = (d, f) => {
  const rows = readFileSync(join(d, f), "utf8").trim().split("\n").map((l) => JSON.parse(l)).filter((r) => r.year >= from && r.year <= to), out = {};
  for (const r of rows) r.unempGap = r.unemp - r.natUnemp;
  for (const k of new Set(rows.flatMap((r) => Object.keys(r)))) { const v = rows.map((r) => (/^(own|largestIs)\./.test(k) ? r[k] ?? 0 : r[k])).filter(Number.isFinite); out[k] = v.reduce((x, y) => x + y, 0) / v.length; }
  return out;
};
const files = readdirSync(a).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl") && existsSync(join(b, f)));
const rows = files.map((f) => [read(a, f), read(b, f)]);
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 1;
const luck = (d) => {
  const n = d.length, all = Math.abs(d.reduce((x, y) => x + y, 0)), full = 2 ** n <= 20000, N = full ? 2 ** n : 20000;
  let hit = 0;
  for (let i = 0; i < N; i++) { let t = 0; for (let j = 0; j < n; j++) t += (full ? (i >> j) & 1 : rnd()) ? d[j] : -d[j]; if (Math.abs(t) >= all - 1e-9) hit++; }
  return hit / N;
};
const show = (x) => (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));
console.log(`${files.length} towns, years ${from} to ${to}`);
console.log("| Measure | Before | After | Up | Luck |\n|---|---|---|---|---|");
for (const k of [...new Set(rows.flatMap(([x]) => Object.keys(x)))].filter((k) => k !== "year").sort()) {
  const p = rows.map(([x, y]) => [x[k] ?? 0, y[k] ?? 0]), d = p.map(([x, y]) => y - x), m = d.filter((x) => x !== 0);
  const mean = (i) => p.reduce((s, x) => s + x[i], 0) / p.length;
  console.log(`| ${k} | ${show(mean(0))} | ${show(mean(1))} | ${m.filter((x) => x > 0).length}/${m.length} | ${(100 * luck(d)).toFixed(0)}% |`);
}
