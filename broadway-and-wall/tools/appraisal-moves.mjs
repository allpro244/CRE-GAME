// WHICH PART OF THE APPRAISAL MOVED, from the lines engine-rs/src/bin/appraisal-moves.rs writes: every building nobody touched
// whose appraisal moved 30% or more in a month.   node tools/appraisal-moves.mjs <dir> [--towns t] [--list 10]
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2], opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const pre = opt("towns", "t"), rows = [], sold = []; let readings = 0, towns = 0, unread = [];
for (const f of readdirSync(dir).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl"))) {
  let end = false;
  for (const l of readFileSync(join(dir, f), "utf8").split("\n").filter(Boolean)) { let x; try { x = JSON.parse(l); } catch { continue; } if (x.readings) { readings += x.readings; towns++; end = true; } else if (x.sale) sold.push(x); else rows.push({ ...x, town: f.replace(".jsonl", "") }); }
  if (!end) unread.push(f);
}
/** The appraisal put together again from its parts, and what each does to it: the average of putting it in first and last. */
const PARTS = {
  "sales factor": ["adj"], "rate": ["y"], "market income": ["income"], "rents signed over or under the market": ["over"], "the wait for a tenant": ["wait"],
  "what buyers ask for filling it": ["unlet"], "works and free rent": ["bills"],
};
const inParts = (w) => ({ adj: w.adj, y: w.y, income: w.stab * w.y, over: w.blended - w.stab + w.vacCost + (w.firstUp - w.blended), wait: w.vacCost, unlet: w.firstUp > 0 ? 1 - (w.marked + w.works + w.catchUp) / w.firstUp : 0, bills: w.works + w.catchUp + w.abate });
const total = (p) => Math.max(1, ((p.income / p.y + p.over - p.wait) * (1 - p.unlet) - p.bills) * p.adj);
export function part({ was: a, now: b }) {
  const on = (w) => (w.floor >= w.raw * 0.999 ? "site" : "income");
  if (on(a) === "site" && on(b) === "site") return a.adj && Math.abs(Math.log(b.adj / a.adj)) > Math.abs(Math.log(b.raw / a.raw)) ? "sales factor" : "site value";
  if (on(a) !== on(b)) return `from ${on(a)} to ${on(b)}`;
  const x = inParts(a), y = inParts(b), up = Math.sign(b.v - a.v);
  const does = Object.entries(PARTS).map(([name, ks]) => {
    const f = { ...x }, l = { ...y }; for (const k of ks) { f[k] = y[k]; l[k] = x[k]; }
    return [name, (Math.log(total(f) / total(x)) + Math.log(total(y) / total(l))) / 2 * up];
  });
  return does.sort((p, q) => q[1] - p[1])[0][0];
}
const by = new Map();
for (const r of rows) {
  r.part = part(r); r.tenants = Math.abs(r.was.let - r.now.let) >= 1 ? "a tenant came or went" : "same tenants"; r.sold = r.was.owner !== r.now.owner;
  const k = `${r.part} | ${r.tenants}`; if (!by.has(k)) by.set(k, []); by.get(k).push(r);
}
console.log(`${towns} towns${unread.length ? ` (unfinished: ${unread.join(" ")})` : ""}, ${readings} building months, ${rows.length} moves of 30% or more (${((1e6 * rows.length) / readings).toFixed(0)} in a million), ${new Set(rows.map((r) => r.town + r.bbl)).size} buildings`);
console.log("\n| Part | Tenants | Moves | Buildings | Up | Sold that month |\n|---|---|---|---|---|---|");
for (const [k, v] of [...by].sort((a, b) => b[1].length - a[1].length)) console.log(`| ${k} | ${v.length} | ${new Set(v.map((r) => r.town + r.bbl)).size} | ${v.filter((r) => r.r > 1).length} | ${v.filter((r) => r.sold).length} |`);
const mid = (v, p = 0.5) => [...v].sort((a, b) => a - b)[Math.floor(p * v.length)]?.toFixed(2);
console.log("\n| Price over the appraisal a month before | Sales | Low quarter | Middle | High quarter | Prices over appraisals |\n|---|---|---|---|---|---|");
for (const [name, lo, hi] of [["Full", 0.97, 9], ["75% to 97% let", 0.75, 0.97], ["25% to 75% let", 0.25, 0.75], ["Under 25% let", 0.0001, 0.25], ["Empty", -1, 0.0001]]) {
  const x = sold.filter((s) => !s.forced && s.ap > 0 && s.let >= lo && s.let < hi), r = x.map((s) => s.sale / s.ap), sum = (k) => x.reduce((a, s) => a + s[k], 0);
  console.log(`| ${name} | ${x.length} | ${mid(r, 0.25)} | ${mid(r)} | ${mid(r, 0.75)} | ${(sum("sale") / sum("ap")).toFixed(2)} |`);
}
const n = Number(opt("list", 0)), want = opt("part", ""), K = (x) => `${Math.round(x / 1e3)}K`;
for (const r of rows.filter((r) => `${r.part} | ${r.tenants}`.includes(want)).sort((a, b) => Math.abs(Math.log(b.r)) - Math.abs(Math.log(a.r))).slice(0, n))
  console.log(`${r.town} m${r.m} ${r.bbl} ${r.cls} ${r.sf}sf ${r.built} x${r.r.toFixed(2)} [${r.part}, ${r.tenants}${r.sold ? ", sold" : ""}] ` + ["v", "adj", "noi", "stab", "y", "cap", "firstUp", "blended", "marked", "works", "catchUp", "floor", "runOff", "vacCost", "let", "q", "gapC", "Dc", "signed", "abate"].map((k) => `${k} ${r.was[k] > 999 || r.was[k] < -999 ? `${K(r.was[k])}>${K(r.now[k])}` : `${+r.was[k].toFixed(4)}>${+r.now[k].toFixed(4)}`}`).join(" "));
