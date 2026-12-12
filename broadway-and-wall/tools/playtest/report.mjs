// THE PAIRED READ OF THE PLAYTEST RUNS (PLAYTEST_STRATEGY.md).
//
//   node tools/playtest/report.mjs DIR        DIR holds the run files run.sh writes:
//     S_<bot>_<seed>_<years>.json  strategies.mjs   X_... exploits.mjs   R_... tools/exploit-bots.mjs
//
// Every comparison is paired on the market seed: the same town and the same
// outside world, so what differs is the bot. A 10-year bot reads against the
// first ten years of a 25-year control (its own nwY), which is the same play
// (the engine is deterministic given its inputs). A bankrupt run (gameOver:
// two years of negative cash) is scored at nothing: the creditors took the firm.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
const DIR = process.argv[2];
if (!DIR) { console.error("usage: node tools/playtest/report.mjs DIR"); process.exit(2); }
const mean = (a) => { const b = a.filter(Number.isFinite); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : NaN; };
const sem = (a) => { const b = a.filter(Number.isFinite); if (b.length < 2) return NaN; const m = mean(b); return Math.sqrt(b.reduce((s, v) => s + (v - m) ** 2, 0) / (b.length - 1) / b.length); };
const med = (a) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? (b.length % 2 ? b[(b.length - 1) / 2] : (b[b.length / 2 - 1] + b[b.length / 2]) / 2) : NaN; };
const P = (x) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : "—");

// ---- load
const S = {}, X = {}, R = {};
for (const f of readdirSync(DIR)) {
  const m = f.match(/^([SXR])_(\w+)_(\d+)_(\d+)\.json$/);
  if (!m) continue;
  const j = JSON.parse(readFileSync(join(DIR, f), "utf8"));
  if (m[1] === "R") { for (const [bot, rs] of Object.entries(j.runs)) for (const o of rs) ((R[bot] ??= {})[o.ms] = o); continue; }
  for (const o of j.runs) (((m[1] === "S" ? S : X)[`${o.name}@${m[4]}`] ??= {})[o.ms] = o);
}
/** Net worth at year y of a run (nwY[y]); a run that died before y, or at all by then, is nothing. */
function nwAt(o, y) {
  if (o.deathM && o.deathM <= y * 12) return 0;
  return o.nwY[y];
}
const cagrAt = (o, y) => { const v = nwAt(o, y); return v === undefined ? NaN : v > 0 ? Math.pow(v / o.nw0, 1 / y) - 1 : -1; };
/** All runs of a bot that reach year y (from any horizon), by seed. */
function runsOf(bot, y) {
  const out = {};
  for (const [k, by] of Object.entries({ ...S, ...X })) {
    const [b, h] = k.split("@");
    if (b !== bot || Number(h) < y) continue;
    for (const [ms, o] of Object.entries(by)) if (!out[ms] || Number(h) < out[ms].months / 12) out[ms] = o;
  }
  return out;
}
function row(label, bot, y, ctrl) {
  const a = runsOf(bot, y);
  const seeds = Object.keys(a);
  if (!seeds.length) return;
  const c = ctrl ? runsOf(ctrl, y) : {};
  const v = seeds.map((s) => cagrAt(a[s], y));
  const d = ctrl ? seeds.filter((s) => c[s]).map((s) => cagrAt(a[s], y) - cagrAt(c[s], y)) : [];
  const up = d.filter((x) => x > 0).length, dn = d.filter((x) => x < 0).length;
  const dd = seeds.map((s) => a[s].dd), bk = seeds.filter((s) => a[s].deathM && a[s].deathM <= y * 12).length;
  const mult = seeds.map((s) => (nwAt(a[s], y) ?? NaN) / a[s].nw0);
  const sig = d.length >= 2 ? (Math.abs(mean(d)) > 2 * sem(d) ? (mean(d) > 0 ? " BEATS" : " LOSES") : " within") : "";
  console.log(`${label.padEnd(20)} ${String(seeds.length).padStart(2)}  ${`${P(mean(v))} ±${P(sem(v))}`.padEnd(15)} ${P(med(v)).padEnd(7)} ${mean(mult).toFixed(2).padEnd(5)} ${P(mean(dd)).padEnd(6)} ${`${bk}/${seeds.length}`.padEnd(6)} ${ctrl ? `${`${P(mean(d))} ±${P(sem(d))}`.padEnd(15)} ${`${up}/${dn}`.padEnd(6)} vs ${ctrl}${sig}` : ""}`);
}
const head = (t, y) => { console.log(`\n${t} — ${y}-year horizon: CAGR of net worth at the mark (mean ± s.e.), median, multiple, max drawdown (whole run), bankrupt, paired difference vs control (mean ± s.e.), seeds up/down`); console.log(`${"bot".padEnd(20)}  n  CAGR            median  mult  maxDD  bkrpt  bot - ctrl      up/dn`); };

head("STRATEGIES", 25);
for (const b of ["idle", "holdU_any", "holdL_any", "maxLevShort", "valueAdd", "devHot", "merchantHot", "devCold"]) row(b, b, 25, b === "idle" ? null : "idle");
row("holdL_any vs U", "holdL_any", 25, "holdU_any");
row("maxLevShort vs L", "maxLevShort", 25, "holdL_any");
row("merchant vs devHot", "merchantHot", 25, "devHot");
row("devCold vs devHot", "devCold", 25, "devHot");
head("STRATEGIES AND ASSET CLASSES", 10);
for (const b of ["idle", "holdU_any", "holdL_any", "maxLevShort", "valueAdd", "devHot", "merchantHot", "devCold", "fundHold",
  "holdU_office", "holdU_retail", "holdU_industrial", "holdU_multifamily", "holdL_office", "holdL_retail", "holdL_industrial", "holdL_multifamily"]) row(b, b, 10, b === "idle" ? null : "idle");
for (const c of ["office", "retail", "industrial", "multifamily"]) row(`lev-unlev ${c}`, `holdL_${c}`, 10, `holdU_${c}`);
row("fund vs holdL_any", "fundHold", 10, "holdL_any");
head("EXPLOITS", 10);
row("askHigh", "askHigh", 10, "autoCtrl");
row("askLow", "askLow", 10, "autoCtrl");
row("officeHigh", "officeHigh", 10, "officeCtrl");
row("flatsHigh", "flatsHigh", 10, "flatsCtrl");
row("autoCtrl vs harness", "autoCtrl", 10, "holdL_any");
row("blendAll", "blendAll", 10, "holdL_any");
row("appealAll", "appealAll", 10, "holdL_any");
row("refiYearly", "refiYearly", 10, "holdL_any");
row("landBank", "landBank", 10, "idle");

// ---- what each bot did, and the operating reads
console.log(`\nWHAT EACH BOT DID (summed over seeds, longest horizon) and operating reads (means)`);
const seen = new Set();
for (const k of [...Object.keys(S), ...Object.keys(X)]) {
  const [b] = k.split("@");
  if (seen.has(b)) continue; seen.add(b);
  const hs = Object.keys({ ...S, ...X }).filter((kk) => kk.startsWith(`${b}@`)).map((kk) => Number(kk.split("@")[1]));
  const by = (S[`${b}@${Math.max(...hs)}`] ?? X[`${b}@${Math.max(...hs)}`]);
  const rs = Object.values(by);
  const acts = {};
  for (const o of rs) for (const [kk, v] of Object.entries(o.n)) acts[kk] = (acts[kk] ?? 0) + v;
  const sales = rs.flatMap((o) => o.sales ?? []).filter((d) => d.paid);
  console.log(`  ${b.padEnd(18)} ${rs.length} runs x ${Math.max(...hs)}y | ${Object.entries(acts).map(([kk, v]) => `${kk} ${v}`).join(", ") || "NOTHING"}`
    + ` | occ ${P(mean(rs.map((o) => o.occ)))}, end deeds ${mean(rs.map((o) => o.deeds)).toFixed(1)}, peak LTV ${P(mean(rs.map((o) => o.ltvPeak)))}, neg-cash months ${mean(rs.map((o) => o.negCashM)).toFixed(1)}, deeds lost ${mean(rs.map((o) => o.lost)).toFixed(1)}`
    + (sales.length ? ` | ${sales.length} sales, median px/paid ${med(sales.map((d) => d.px / d.paid)).toFixed(3)}, held ${med(sales.map((d) => d.heldM))}m` : ""));
}
// ---- idle cash against the policy rate
const idle = Object.values(S["idle@25"] ?? {});
if (idle.length) {
  const yrs = idle.map((o) => o.T / 12);
  console.log(`\nIDLE CASH (25y): CAGR ${P(mean(idle.map((o) => o.cagr)))}; mean policy rate ${P(mean(idle.map((o) => o.rate)))}; interest booked / mean cash ${P(mean(idle.map((o, i) => o.interest / o.cashAvg / yrs[i])))}; overhead / mean cash ${P(mean(idle.map((o, i) => o.ga / o.cashAvg / yrs[i])))}; taxes / mean cash ${P(mean(idle.map((o, i) => o.taxes / o.cashAvg / yrs[i])))}`);
  console.log(`  per seed CAGR vs policy rate: ${idle.map((o) => `${o.ms}: ${P(o.cagr)}/${P(o.rate)}`).join("  ")}`);
}
// ---- the comparator firms (parity): the player's 25y CAGR against the median private operator and size-matched firm in the same run
console.log(`\nPARITY: bot CAGR minus the median firm of the player's capital row / of similar opening size, same run (mean ± s.e., seeds up/down)`);
for (const [k, by] of Object.entries({ ...S, ...X })) {
  const rs = Object.values(by);
  const dr = rs.map((o) => o.cagr - o.compRow), ds = rs.map((o) => o.cagr - o.compSize);
  console.log(`  ${k.padEnd(22)} n ${String(rs.length).padStart(2)}  row firms ${P(mean(rs.map((o) => o.compRow)))} (n≈${mean(rs.map((o) => o.compRowN)).toFixed(1)})  bot-row ${P(mean(dr))} ±${P(sem(dr))} ${dr.filter((v) => v > 0).length}/${dr.filter((v) => v < 0).length}  | size-matched ${P(mean(rs.map((o) => o.compSize)))} (n≈${mean(rs.map((o) => o.compSizeN)).toFixed(1)})  bot-size ${P(mean(ds))} ±${P(sem(ds))} | all firms ${P(mean(rs.map((o) => o.compAll)))}, firm failures ${P(mean(rs.map((o) => o.firmFail)))}`);
}
// ---- the red team (tools/exploit-bots.mjs), Modified Dietz over the run, paired on seed
if (Object.keys(R).length) {
  console.log(`\nRED TEAM (tools/exploit-bots.mjs, 10y): return over the run (Modified Dietz) paired vs steady and idle on the same seed`);
  for (const [bot, by] of Object.entries(R)) {
    const seeds = Object.keys(by);
    const vs = (c) => seeds.filter((s) => R[c]?.[s]).map((s) => by[s].R - R[c][s].R);
    const f = (d) => `${P(mean(d))} ±${P(sem(d))} ${d.filter((v) => v > 0).length}/${d.filter((v) => v < 0).length}${d.length >= 2 && mean(d) > 2 * sem(d) ? " BEATS" : ""}`;
    const acts = {}; for (const o of Object.values(by)) for (const [k, v] of Object.entries(o.n)) acts[k] = (acts[k] ?? 0) + v;
    console.log(`  ${bot.padEnd(12)} n ${seeds.length}  R ${P(mean(seeds.map((s) => by[s].R)))}  vs steady ${f(vs("steady"))}  vs idle ${f(vs("idle"))}  vs comparator ${f(seeds.map((s) => by[s].R - by[s].comp))}  died ${seeds.filter((s) => by[s].deathM).length} | ${Object.entries(acts).map(([k, v]) => `${k} ${v}`).join(", ")}`);
  }
}
