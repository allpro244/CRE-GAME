// WHAT BUILDING PAYS, competitors beside a player, from the lines engine-rs/src/bin/projects.rs writes (FINDINGS_BUILDERS.md).
//   node tools/projects.mjs split <dir> [<dir> ...] [--towns t]                  a project's profit by part, a table a folder
//   node tools/projects.mjs against <before,before,...> <after,after,...> [--towns t] [--from 1] [--to 50]
// `against` averages each town over its runs on each side. "luck" is how often random signs on the towns' differences would
// give an average this large. The noise is the same table for one half of the runs before against the other.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const [cmd, ...rest] = process.argv.slice(2);
const opt = (k, d) => { const i = rest.indexOf(`--${k}`); return i < 0 ? d : rest[i + 1]; };
const at = rest.findIndex((x) => x.startsWith("--")), args = at < 0 ? rest : rest.slice(0, at), pre = opt("towns", "t");
const files = (d) => readdirSync(d).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl"));
const rows = (d, f) => readFileSync(join(d, f), "utf8").trim().split("\n").map((l) => JSON.parse(l));
const sum = (a) => a.reduce((x, y) => x + y, 0), mean = (a) => sum(a) / a.length;
const mid = (a) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };
const g = (x, k) => x[k] ?? 0;

/** A finished project's parts, $: sold, or kept and read a year after it opened. None of it is a firm's office or income tax. */
export function parts(x) {
  const you = x.kind === "you", sold = x.end === "sold", tail = sold ? "" : "12";
  const letting = !you && !x.kept ? g(x, "planLeaseUp") : 0;   // (before #2091 a competitor's letting budget went into the works)
  const p = { price: sold ? x.salePx : x.v12, "selling costs": -g(x, "saleCost"), land: -g(x, "land"), works: -(g(x, "cost") - letting), "letting budget spent on nothing": -letting,
    "construction interest": -g(x, "interest"), "lender's fees": -(you ? g(x, "points") : g(x, "fee")), "holding the lot": you ? 0 : -g(x, "interestLot") + g(x, "niBuild") - g(x, "oxBuild") };
  const before = sum(Object.values(p));
  p["rent less interest and letting once open"] = you ? (sold && x.equityOut !== undefined ? x.equityOut - x.equityIn - before : 0)
    : g(x, "ni" + tail) - g(x, "niBuild") - g(x, "ox" + tail) + g(x, "oxBuild") - g(x, sold ? "interestOpen" : "int12");
  const profit = sum(Object.values(p));
  const tax = you ? 0.2 * Math.max(0, g(x, "gain")) : g(x, "saleTax"), partners = sold && x.lpOut ? x.lpOut - g(x, "lp") : 0;
  return { ...p, profit, "tax on the sale": -tax, "partners' gain": -partners, kept: profit - tax - partners };
}
export const cost = (p) => -(p.land + p.works + p["letting budget spent on nothing"] + p["construction interest"] + p["lender's fees"]);
/** The money of the opening year. */
const px = (x) => (x.kind === "you" ? x.price / x.price0 : x.price);
const done = (x) => x.who !== undefined && x.route !== "before" && !x.redev && (x.end === "sold" || (x.end === "opened" && x.v12));
const GROUPS = [["You", (x) => x.kind === "you"], ["Builders, site signed for", (x) => x.kind === "merchant_builder" && x.route === "signed"],
  ["Builders, lot they had", (x) => x.kind === "merchant_builder" && x.route === "own"], ["Other firms that build", (x) => !["you", "merchant_builder"].includes(x.kind)]];

function split(d) {
  const all = files(d).flatMap((f) => rows(d, f)), jobs = all.filter(done);
  const cols = GROUPS.map(([n, f]) => [n, jobs.filter(f).map((x) => ({ x, p: parts(x) }))]).filter(([, a]) => a.length);
  console.log(`\n${d}: ${files(d).length} towns, ${jobs.length} finished projects. $ for each $100 of cost\n| | ${cols.map((c) => c[0]).join(" | ")} |\n|---|${cols.map(() => "---|").join("")}`);
  for (const k of Object.keys(cols[0][1][0].p)) console.log(`| ${k} | ${cols.map(([, a]) => (100 * sum(a.map((z) => z.p[k])) / sum(a.map((z) => cost(z.p)))).toFixed(1)).join(" | ")} |`);
  const line = (n, f) => console.log(`| ${n} | ${cols.map(([, a]) => f(a)).join(" | ")} |`);
  line("projects", (a) => a.length);
  line("average cost, $K of the opening year", (a) => Math.round(mean(a.map((z) => cost(z.p) / px(z.x))) / 1e3));
  line("average profit, $K of the opening year", (a) => Math.round(mean(a.map((z) => z.p.profit / px(z.x))) / 1e3));
  line("average kept after tax and partners, $K", (a) => Math.round(mean(a.map((z) => z.p.kept / px(z.x))) / 1e3));
  line("middle margin on cost, %", (a) => (100 * mid(a.map((z) => z.p.profit / cost(z.p)))).toFixed(0));
  line("that lose money, %", (a) => (100 * a.filter((z) => z.p.profit < 0).length / a.length).toFixed(0));
  line("months from signing to breaking ground", (a) => mid(a.map((z) => z.x.startM - (z.x.signM ?? z.x.startM))));
  line("months to build", (a) => mid(a.map((z) => z.x.openM - z.x.startM)));
  line("months from opening to sale", (a) => mid(a.filter((z) => z.x.end === "sold").map((z) => z.x.endM - z.x.openM)));
  line("let a year after opening, %", (a) => { const v = a.map((z) => z.x.occ12).filter(Number.isFinite); return v.length ? (100 * mean(v)).toFixed(0) : "" ; });
  line("price over the plan's value, %", (a) => (100 * mid(a.map((z) => z.p.price / (z.x.planNoi / (z.x.planYield / 100))))).toFixed(0));
  line("the desk's return over what it asks, %", (a) => (100 * (mid(a.map((z) => z.x.planHurdle)) - 1)).toFixed(0));
  const firms = all.filter((x) => x.who !== undefined && x.kind !== "you" && x.startM > 0);
  console.log(`Of ${firms.length} started by firms: stopped half built ${firms.filter((x) => x.end === "stopped").length}, lost ${firms.filter((x) => x.end === "lost" && !(x.why ?? "").includes("absorbed")).length}. Schemes given up before the ground broke: ${all.filter((x) => x.end === "walked").length} walked from, ${all.filter((x) => ["kept lot", "lot sold"].includes(x.end)).length} lots kept or sold.`);
}

/** What a town's run comes to over the years asked for. */
function town(d, f, from, to) {
  const all = rows(d, f), out = {}, yrs = all.filter((r) => r.town && r.town.year >= from && r.town.year <= to).map((r) => r.town);
  for (const k of new Set(yrs.flatMap((r) => Object.keys(r)))) if (k !== "year") out[k] = sum(yrs.map((r) => r[k] ?? 0)) / yrs.length;
  const last = yrs.at(-1); if (last) for (const k of ["newInTop5", "newShare", "largest"]) out[`${k} at the end`] = last[k];
  const by = new Map(); for (const r of all) if (r.firm && r.m <= to * 12 && r.m >= from * 12 - 12) by.set(r.firm, [...(by.get(r.firm) ?? []), r]);
  for (const [n, want] of [["builders dealt", (r) => r.kind === "merchant_builder" && r.dealt], ["builders founded", (r) => r.kind === "merchant_builder" && !r.dealt], ["other firms that build", (r) => r.kind !== "merchant_builder"]]) {
    const y = [...by.values()].filter((a) => want(a[0])).flatMap((a) => a.slice(1).map((b, i) => [a[i], b]).filter(([p, b]) => b.m - p.m === 12 && p.idx > 0).map(([p, b]) => 100 * (b.idx / p.idx / (b.price / p.price) - 1)));
    if (y.length) { out[`growth, ${n}, middle`] = mid(y); out[`growth, ${n}, average`] = mean(y); }
  }
  const jobs = all.filter((x) => done(x) && x.kind !== "you" && x.openM <= to * 12).map(parts);
  if (jobs.length) { const c = sum(jobs.map(cost)); out["margin on cost, firms' projects"] = 100 * sum(jobs.map((p) => p.profit)) / c; out["kept after tax, firms' projects"] = 100 * sum(jobs.map((p) => p.kept)) / c; out["projects that lose money, %"] = 100 * jobs.filter((p) => p.profit < 0).length / jobs.length; }
  return out;
}
let seed = 7; const coin = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) >> 16) & 1;
function luck(d) { const n = d.length, all = Math.abs(sum(d)), full = 2 ** n <= 20000, N = full ? 2 ** n : 20000; let hit = 0; for (let i = 0; i < N; i++) { let t = 0; for (let j = 0; j < n; j++) t += (full ? (i >> j) & 1 : coin()) ? d[j] : -d[j]; if (Math.abs(t) >= all - 1e-9) hit++; } return 100 * hit / N; }
function against(A, B, from, to) {
  const names = files(A[0]).filter((f) => [...A, ...B].every((d) => existsSync(join(d, f))));
  const of = (ds) => names.map((f) => { const r = ds.map((d) => town(d, f, from, to)), out = {}; for (const k of new Set(r.flatMap((x) => Object.keys(x)))) out[k] = mean(r.map((x) => x[k] ?? 0)); return out; });
  return [names, of(A), of(B)];
}
const show = (x) => (Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));
if (cmd === "split") for (const d of args) split(d);
else if (cmd === "against") {
  const [from, to] = [Number(opt("from", 1)), Number(opt("to", 50))], [A, B] = args.map((x) => x.split(","));
  const [names, a, b] = against(A, B, from, to), noise = A.length > 1 ? against([A[0]], [A[1]], from, to) : null;
  console.log(`${names.length} towns, ${A.length} runs before and ${B.length} after, years ${from} to ${to}\n| | Before | After | Towns up | Luck | Main against itself, one run each |\n|---|---|---|---|---|---|`);
  for (const k of [...new Set(a.flatMap((x) => Object.keys(x)))].sort()) {
    const d = a.map((x, i) => (b[i][k] ?? 0) - (x[k] ?? 0)), m = d.filter((x) => x);
    const n = noise && noise[1].map((x, i) => (noise[2][i][k] ?? 0) - (x[k] ?? 0));
    console.log(`| ${k} | ${show(mean(a.map((x) => x[k] ?? 0)))} | ${show(mean(b.map((x) => x[k] ?? 0)))} | ${m.filter((x) => x > 0).length}/${m.length} | ${luck(d).toFixed(0)}% | ${n ? `${show(mean(n))} (${luck(n).toFixed(0)}%)` : ""} |`);
  }
} else { console.error("node tools/projects.mjs split <dir>... | against <a,a,a> <b,b,b> [--towns t] [--from 1] [--to 50]"); process.exit(2); }
