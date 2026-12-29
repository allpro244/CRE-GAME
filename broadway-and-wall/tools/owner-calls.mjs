// WHAT OWNERS SAY WHEN THE PLAYER CALLS, from the lines engine-rs/src/bin/owner-calls.rs writes, over every town in a folder.
//   node tools/owner-calls.mjs <dir> [--month 1] [--under 7]    (--under: appraised at under $7M, what $2.5M in cash buys)
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2], opt = (k) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? null : Number(process.argv[i + 1]); };
if (!dir) { console.error("node tools/owner-calls.mjs <dir> [--month 1] [--under 7]"); process.exit(2); }
const files = readdirSync(dir).filter((f) => f.endsWith(".calls")), month = opt("month"), under = opt("under");
const rows = files.flatMap((f) => readFileSync(join(dir, f), "utf8").trim().split("\n").map((l) => JSON.parse(l))).filter((r) => (month === null || r.m === month) && (under === null || r.v < under * 1e6));
const pc = (n, d) => (d ? `${((100 * n) / d).toFixed(0)}%` : "");
const at = (v, p) => (v.length ? v[Math.min(v.length - 1, Math.floor(p * v.length))].toFixed(2) : "");
const months = [...new Set(rows.map((r) => r.m))].sort((a, b) => a - b);
console.log(`${files.length} towns, ${rows.length} calls\n`);
console.log("| Month | Owner | Calls | Flat no | Names a price | Not selling, says its price | Asks for an offer | Nobody picks up | Lowest over appraisal: 10th, middle, 90th |\n|---|---|---|---|---|---|---|---|---|");
for (const m of months) for (const [name, firm, land] of [["Private, building", false, false], ["Private, lot", false, true], ["Competitor, building", true, false], ["Competitor, lot", true, true]]) {
  const x = rows.filter((r) => r.m === m && r.firm === firm && r.land === land), n = x.length, met = x.filter((r) => !r.err), low = met.filter((r) => r.low > 0).map((r) => r.low / r.v).sort((a, b) => a - b);
  const c = (f) => pc(met.filter(f).length, n);
  console.log(`| ${m} | ${name} | ${n} | ${c((r) => r.refused)} | ${c((r) => !r.refused && r.ask && !r.no)} | ${c((r) => !r.refused && r.ask && r.no)} | ${c((r) => !r.refused && !r.ask)} | ${pc(n - met.length, n)} | ${at(low, 0.1)}, ${at(low, 0.5)}, ${at(low, 0.9)} |`);
}
const count = (v) => Object.entries(v.reduce((a, k) => ((a[k] = (a[k] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);
for (const [name, firm] of [["private", false], ["competitor", true]]) {
  const x = rows.filter((r) => r.firm === firm);
  console.log(`\nFlat no, ${name}: ${count(x.filter((r) => r.refused).map((r) => r.no ?? r.say)).map(([k, n]) => `${k} ${pc(n, x.length)}`).join(", ")}`);
  console.log(`Nobody picks up, ${name}: ${count(x.filter((r) => r.err).map((r) => r.err.replace(/^.*?(will not take your call|not taking your call|under contract|agreed)/i, "$1").slice(0, 70))).slice(0, 5).map(([k, n]) => `${k} ${n}`).join("; ")}`);
}
