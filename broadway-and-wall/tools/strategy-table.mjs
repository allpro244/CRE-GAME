// THE TABLE OVER tools/strategy-replays.mjs's RUNS (FINDINGS_STRATEGIES.md).
//   node tools/strategy-table.mjs <dir> [--size town] [--start 1] [--against idle] [--deals]
// Per strategy, over its seeds: net worth after 5, 10 and 20 years (middle), yearly return of the middle run and of the
// worst and best, the middle and the worst of each run's worst year, how many went broke (counted as $0), and against
// `--against` on the same seeds: the middle gap, how many won, and how often random signs on the gaps give an average as
// large ("luck"; on log net worth, so one huge run does not carry it). The competitors are read off the `idle` runs: the
// firms there on day one, their own money after what partners put in or took out (Modified Dietz a year, chained).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
const dir = process.argv[2], opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
if (!dir) { console.error("node tools/strategy-table.mjs <dir> [--size town] [--start 1] [--against idle] [--deals]"); process.exit(2); }
const size = opt("size", "town"), start = Number(opt("start", 2.5)), base = opt("against", "idle");
const runs = {};
for (const f of readdirSync(dir).filter((x) => x.startsWith(`${size}-`) && x.endsWith(`-${start}.json.gz`))) { const r = JSON.parse(gunzipSync(readFileSync(join(dir, f)))); (runs[r.run.strat] ??= {})[r.run.econ] = r; }
export const med = (v) => { const s = [...v].sort((a, b) => a - b), n = s.length; return n ? (s[(n - 1) >> 1] + s[n >> 1]) / 2 : NaN; };
const M = (x) => (Math.abs(x) < 5e3 ? "$0" : `${x < 0 ? "-" : ""}$${(Math.abs(x) / 1e6).toFixed(Math.abs(x) >= 1e8 ? 0 : Math.abs(x) >= 1e7 ? 1 : 2)}M`), P = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(1)}%` : "none");
const at = (r, y) => (r.broke && r.broke.m <= y * 12 ? 0 : r.yearly.find((x) => x.y === y)?.nw ?? NaN);
const cagr = (r, y = r.years) => { const e = at(r, y); return e > 0 ? (e / r.start) ** (1 / y) - 1 : -1; };
const worst = (r) => { let w = Infinity, was = r.start; for (const x of r.yearly) { const now = r.broke && x === r.yearly.at(-1) ? 0 : x.nw; w = Math.min(w, was > 0 ? Math.max(-1, now / was - 1) : 0); was = now; } return w; };
/** How often random signs on the differences give an average this large. */
export const luck = (d) => { const n = d.length, all = Math.abs(d.reduce((a, b) => a + b, 0)); let hit = 0; for (let i = 0; i < 2 ** n; i++) { let t = 0; for (let j = 0; j < n; j++) t += (i >> j) & 1 ? d[j] : -d[j]; if (Math.abs(t) >= all - 1e-9) hit++; } return hit / 2 ** n; };
const lg = (x) => Math.log(Math.max(x, 0.02e6));

console.log(`${size}, from ${M(start * 1e6)}`);
console.log(`| Strategy | Year 5 | Year 10 | Year 20 | If sold up | A year | Worst run | Best run | Worst year, middle | Worst year of all | Broke | Against ${base} | Won | Luck |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|`);
const rows = Object.entries(runs).map(([k, by]) => {
  const v = Object.values(by), Y = v[0].years, e = v.map((r) => at(r, Y));
  const pairs = Object.keys(by).filter((s) => runs[base]?.[s]).map((s) => [at(by[s], Y), at(runs[base][s], Y)]);
  return { k, n: v.length, end: med(e), line: [k, M(med(v.map((r) => at(r, 5)))), M(med(v.map((r) => at(r, 10)))), M(med(e)), M(med(v.map((r) => (r.broke ? 0 : r.yearly.at(-1).out ?? NaN)))), P(med(v.map((r) => cagr(r)))), M(Math.min(...e)), M(Math.max(...e)), P(med(v.map(worst))), P(Math.min(...v.map(worst))), `${v.filter((r) => r.broke).length} of ${v.length}`,
    k === base ? "" : M(med(pairs.map(([a, b]) => a - b))), k === base ? "" : `${pairs.filter(([a, b]) => a > b).length} of ${pairs.length}`, k === base ? "" : `${(100 * luck(pairs.map(([a, b]) => lg(a) - lg(b)))).toFixed(1)}%`] };
});
for (const r of rows.sort((a, b) => b.end - a.end)) console.log(`| ${r.line.join(" | ")} |`);

// ---- the competitors
const firms = [], best = [], mids = [];
for (const r of Object.values(runs.idle ?? {})) {
  const here = [];
  for (const f of r.firms ?? []) {
    if (!(f.v[0] > 0)) continue;
    let g = 1, w = 0, y = 0;
    for (; y < f.flow.length; y++) { const a = f.v[y], b = f.v[y + 1], F = f.flow[y], base = a + F / 2, x = base > 0.05e6 ? Math.max(-1, (b - a - F) / base) : 0; if (f.end && y === f.flow.length - 1 && f.end.why !== undefined && !/^(failed|insolv|bankrupt)/i.test(f.end.why)) break; g *= 1 + x; w = Math.min(w, x); if (g <= 0) break; }
    here.push({ kind: f.kind, name: f.name, V0: f.v[0], V: f.v.at(-1), y, r: g > 0 ? g ** (1 / Math.max(1, y)) - 1 : -1, w, alive: !f.end, end: f.end?.why });
  }
  firms.push(...here);
  const live = here.filter((f) => f.alive).sort((a, b) => b.r - a.r);
  best.push(live[0]?.r ?? NaN); mids.push(med(live.map((f) => f.r)));
}
if (firms.length) {
  const live = firms.filter((f) => f.alive);
  console.log(`\nCompetitors there on day one: ${firms.length}, still here after the run ${live.length}. Yearly return on their own money, survivors: middle of the towns' middles ${P(med(mids))}, middle of the towns' best ${P(med(best))}, best of all ${P(Math.max(...best))}. Worst year, middle survivor ${P(med(live.map((f) => f.w)))}.`);
  const why = {}; for (const f of firms) if (!f.alive) why[f.end] = (why[f.end] ?? 0) + 1; console.log(`How the others ended: ${JSON.stringify(why)}`);
  const kinds = {}; for (const f of live) (kinds[f.kind] ??= []).push(f.r); console.log(Object.entries(kinds).map(([k, v]) => `${k} ${P(med(v))} (${v.length})`).join(", "));
  const cpi = Object.values(runs.idle).map((r) => (r.yearly.at(-1).cpi / r.yearly[0].cpi) ** (1 / (r.years - 1)) - 1); console.log(`Prices in general rose ${P(med(cpi))} a year.`);
}
// ---- the deals, and clicks that made money from nothing
if (process.argv.includes("--deals")) for (const [k, by] of Object.entries(runs)) {
  const v = Object.values(by), all = v.flatMap((r) => r.log.filter((x) => x.k === "sell")), buys = v.flatMap((r) => r.log.filter((x) => x.k === "buy")), t = {};
  for (const r of v) for (const [n, a] of Object.entries(r.acts)) { const x = (t[n] ??= { n: 0, up: 0, down: 0 }); x.n += a.n; x.up += a.up; x.down += a.down; }
  // a 1031 exchange takes the last sale's gain off a building's cost for tax, so its cost is never less than the price paid
  const paid = new Map(v.flatMap((r) => r.log.filter((x) => x.k === "buy").map((x) => [`${r.run.econ} ${x.b} ${x.m}`, x.price])));
  const pay = v.flatMap((r) => r.log.filter((x) => x.k === "sell").map((x) => x.price * 0.97 / Math.max(x.basis, paid.get(`${r.run.econ} ${x.b} ${x.boughtM}`) ?? 0) - 1));
  console.log(`\n${k}: ${buys.length} bought at ${P(med(buys.filter((x) => x.appr > 0).map((x) => x.price / x.appr)))} of appraisal; ${all.length} sold, middle profit on cost ${P(med(pay))}, at a loss ${P(pay.filter((x) => x < 0).length / pay.length)}, months held ${med(all.map((x) => x.m - x.boughtM))}`);
  console.log("  net worth moved by a click: " + Object.entries(t).filter(([, a]) => a.up - a.down > 1e5).map(([n, a]) => `${n} ${a.n}x ${M(a.up / v.length)}/${M(a.down / v.length)}`).join(", "));
  for (const j of v.flatMap((r) => r.jumps.map((j) => ({ s: r.run.econ, ...j }))).sort((a, b) => b.d - a.d).slice(0, 3)) console.log(`  jump: seed ${j.s} month ${j.m} ${j.name} ${JSON.stringify(j.a)} +${M(j.d)} on ${M(j.nw)}`);
}
