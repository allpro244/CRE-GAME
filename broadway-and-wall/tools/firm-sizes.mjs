// WHAT THE BIG FIRMS OWN AND BUY, AND WHO HOLDS THE SMALL BUILDINGS: read off the lines engine-rs/src/bin/firm-years.rs
// writes (<town>.jsonl with its .sales and .town).
//   node tools/firm-sizes.mjs <dir> [<after dir>] [--towns t] [--from 26] [--to 30]
// The top five are the firms with the most net assets that January. A small firm is one in the lower half of the town's
// firms that own a building. Deal sizes and sales are over the years named; the rest is read in the last of them.
// Money is in dollars of the year 2000's prices. Each town's own figure first, then the mean over the towns.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const args = process.argv.slice(2), dirs = args.filter((x, i) => !x.startsWith("--") && !args[i - 1]?.startsWith("--"));
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; };
if (!dirs.length) { console.error("node tools/firm-sizes.mjs <dir> [<after dir>] [--towns t] [--from 26] [--to 30]"); process.exit(2); }
const pre = opt("towns", "t"), from = Number(opt("from", 26)), to = Number(opt("to", 30));
const lines = (f) => readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
const mean = (v) => { const w = v.filter(Number.isFinite); return w.length ? w.reduce((a, b) => a + b, 0) / w.length : NaN; };
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const nav = (r) => r.aum - r.debt + r.cash;
const BANDS = [["under 5,000 sf", 0, 5e3], ["5,000 to 20,000 sf", 5e3, 2e4], ["20,000 to 100,000 sf", 2e4, 1e5], ["over 100,000 sf", 1e5, Infinity]];

function read(dir, f) {
  const rows = lines(join(dir, f)), sales = lines(join(dir, `${f}.sales`)), town = lines(join(dir, `${f}.town`)), out = {};
  const at = (y) => rows.filter((r) => !r.end && r.y === y).sort((a, b) => nav(b) - nav(a));
  const now = at(to), five = now.slice(0, 5), own = now.filter((r) => r.nb > 0), low = own.slice(Math.ceil(own.length / 2)), t = town.find((x) => x.y === to);
  const share = (a, b) => 100 * a / b, sum = (v, k) => v.reduce((a, r) => a + r[k], 0);
  out["Top 5 firms: buildings owned"] = sum(five, "nb");
  out["Top 5 firms: share of the town's buildings, %"] = share(sum(five, "nb"), t.all);
  out["Top 5 firms: share of the town's floor area, %"] = share(sum(five, "sf"), t.sf);
  out["Most buildings one firm owns"] = Math.max(0, ...now.map((r) => r.nb));
  out["Top 5 firms: median building, sf"] = mean(five.filter((r) => r.nb > 0).map((r) => r.sfMid));
  out["Small firms: median building, sf"] = median(low.map((r) => r.sfMid));
  // what each bought over the years, by what it was that January
  const buys = [[], []];
  for (let y = from; y <= to; y++) {
    const a = at(y - 1), o = a.filter((r) => r.nb > 0), top = new Set(a.slice(0, 5).map((r) => r.id)), lo = new Set(o.slice(Math.ceil(o.length / 2)).map((r) => r.id));
    for (const c of sales.filter((c) => c.m > 12 * (y - 1) && c.m <= 12 * y)) { if (top.has(c.to)) buys[0].push(c); else if (lo.has(c.to)) buys[1].push(c); }
  }
  out["Top 5 firms: median purchase, sf"] = median(buys[0].map((c) => c.sf));
  out["Top 5 firms: median purchase, $M"] = median(buys[0].map((c) => c.px)) / 1e6;
  out["Top 5 firms: purchases a year"] = buys[0].length / (to - from + 1);
  out["Small firms: median purchase, sf"] = median(buys[1].map((c) => c.sf));
  out["Small firms: median purchase, $M"] = median(buys[1].map((c) => c.px)) / 1e6;
  out["Top 5 firms: share of buildings under 20,000 sf, %"] = mean(five.filter((r) => r.nb > 0).map((r) => share(r.small, r.nb)));
  out["Town: share of buildings under 20,000 sf, %"] = share(t.small, t.all);
  out["Buildings private owners hold, %"] = share(t.private, t.all);
  out["Buildings over 100,000 sf the top 5 hold, %"] = share(sum(five, "big"), t.big);
  for (const [name, a, b] of BANDS) out[`Sales a year, ${name}`] = sales.filter((c) => c.m > 12 * (from - 1) && c.m <= 12 * to && c.sf >= a && c.sf < b).length / (to - from + 1);
  out["Sales a year to private owners"] = sales.filter((c) => c.m > 12 * (from - 1) && c.m <= 12 * to && c.to === "private").length / (to - from + 1);
  out["Top 5 firms: cash, % of what they own"] = share(sum(five, "cash"), sum(five, "aum") + sum(five, "cash"));
  out["Net assets of the largest firm, $M"] = nav(now[0]) / 1e6;
  out["Net assets of the fifth, $M"] = nav(now[4]) / 1e6;
  out["Net assets of the top 5, $M"] = five.reduce((a, r) => a + nav(r), 0) / 1e6;
  // (each January's five, over the years named: a big firm has a project some years and none the next)
  const each = Array.from({ length: to - from + 1 }, (_, i) => at(from + i).slice(0, 5)).flat(), jobs = sum(each, "jobs");
  out["Top 5 firms: projects under way"] = jobs / (to - from + 1);
  out["Top 5 firms: cost of a project, $M"] = jobs ? sum(each, "jobCost") / jobs / 1e6 : NaN;
  const ends = rows.filter((r) => r.end && r.y <= to);
  const merged = ends.filter((r) => r.end === "absorbed").length;
  out["Firms at the end"] = now.length;
  out["Firms that closed, a year"] = (ends.length - merged) / to;
  out["Firms merged or bought, a year"] = merged / to;
  return out;
}
const show = (x) => (!Number.isFinite(x) ? "" : Math.abs(x) >= 1000 ? Math.round(x).toLocaleString("en-US") : Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));
const files = readdirSync(dirs[0]).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl") && dirs.every((d) => existsSync(join(d, `${f}.town`)) && lines(join(d, `${f}.town`)).some((x) => x.y === to)));
const got = dirs.map((d) => files.map((f) => read(d, f)));
console.log(`${files.length} towns, years ${from} to ${to}\n| Measure | ${dirs.map((_, i) => (dirs.length < 2 ? "Mean" : i ? "After" : "Before")).join(" | ")} |${dirs.length > 1 ? " Rose in |" : ""}\n|---|${dirs.map(() => "---|").join("")}${dirs.length > 1 ? "---|" : ""}`);
for (const k of Object.keys(got[0][0])) {
  const d = dirs.length > 1 ? files.map((_, i) => got[1][i][k] - got[0][i][k]).filter((x) => Number.isFinite(x) && x !== 0) : [];
  console.log(`| ${k} | ${got.map((g) => show(mean(g.map((x) => x[k])))).join(" | ")} |${dirs.length > 1 ? ` ${d.filter((x) => x > 0).length}/${d.length} |` : ""}`);
}
