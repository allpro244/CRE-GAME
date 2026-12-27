// HOW FIRMS DIFFER, WHAT THEIR RETURNS OWE TO, AND WHO RISES: read off the lines engine-rs/src/bin/firm-years.rs writes.
//   node tools/firm-figures.mjs <dir> [--towns y-t] [--years 25]   one build
//   node tools/firm-figures.mjs <dir> --against <dir>          two builds side by side, town by town
// 1. ALIKE: the kind of money's share of the spread between firms' prices for one building, and for pairs of one kind the
//    correlation over buildings, the spread of the ratio and the share on the same plan (FIRM_CHARACTER_PLAN.md).
// 2. RETURNS: a firm's yearly return over its own kind's in the same town and ten years, ranked against what it had at the
//    start of them: size, debt, edges, premium and its own last ten years. Spearman, firms with ten years on record.
// 3. RANKS: by net worth, how often the largest changes hands and how many of the top five were founded in play.
// 4. NEW FIRMS: what they start with (year 2000 dollars), and what became of them in ten years.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const dir = process.argv[2], pre = opt("towns", "y-t"), other = opt("against", null), upTo = Number(opt("years", 999));
if (!dir) { console.error("node tools/firm-figures.mjs <dir> [--towns y-t] [--against <dir>]"); process.exit(2); }
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const group = (v, k) => { const m = new Map(); for (const x of v) { const q = k(x); (m.get(q) ?? m.set(q, []).get(q)).push(x); } return m; };
const corr = (a, b) => { const x = mean(a), y = mean(b); let p = 0, q = 0, r = 0; for (let i = 0; i < a.length; i++) { p += (a[i] - x) * (b[i] - y); q += (a[i] - x) ** 2; r += (b[i] - y) ** 2; } return p / Math.sqrt(q * r); };
const rank = (v) => { const o = v.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]), r = Array(v.length); for (let i = 0; i < o.length;) { let j = i; while (j < o.length && o[j][0] === o[i][0]) j++; for (let k = i; k < j; k++) r[o[k][1]] = (i + j - 1) / 2; i = j; } return r; };

function alike(rows) {
  let within = 0, total = 0;
  const pairs = [[], []], sds = [[], []], plans = [[0, 0], [0, 0]];
  for (const at of group(rows, (r) => r.m).values()) {
    for (const b of group(at, (r) => r.b).values()) {
      if (b.length < 3) continue;
      const all = mean(b.map((r) => Math.log(r.x)));
      for (const k of group(b, (r) => r.kind).values()) { const c = mean(k.map((r) => Math.log(r.x))); for (const r of k) { within += (Math.log(r.x) - c) ** 2; total += (Math.log(r.x) - all) ** 2; } }
    }
    const firms = [...group(at, (r) => r.id).values()].map((v) => ({ kind: v[0].kind, by: new Map(v.map((r) => [r.b, r])) }));
    for (let i = 0; i < firms.length; i++) for (let j = i + 1; j < firms.length; j++) {
      const both = [...firms[i].by.keys()].filter((b) => firms[j].by.has(b));
      if (both.length < 8) continue;
      const x = both.map((b) => firms[i].by.get(b)), y = both.map((b) => firms[j].by.get(b)), w = firms[i].kind === firms[j].kind ? 0 : 1;
      const lx = x.map((r) => Math.log(r.x)), ly = y.map((r) => Math.log(r.x)), d = lx.map((v, k) => v - ly[k]), m = mean(d);
      const c = corr(lx, ly); if (Number.isFinite(c)) pairs[w].push(c);
      sds[w].push(Math.sqrt(mean(d.map((v) => (v - m) ** 2))));
      plans[w][0] += both.length; plans[w][1] += x.filter((r, k) => r.plan === y[k].plan).length;
    }
  }
  return { "kind's share of the spread, %": 100 * (1 - within / total), "same kind: correlation": median(pairs[0]), "same kind: spread of the ratio": median(sds[0]), "same kind: same plan, %": 100 * plans[0][1] / plans[0][0], "other kinds: correlation": median(pairs[1]) };
}
const eq = (r) => r.aum - r.debt + r.cash;
const YEARS = [1, 11, 21, 31, 41];
/** One town's ten-year spans: each firm on record at both ends, its return over its kind's median, and what it began with. */
function spans(rows) {
  const by = group(rows.filter((r) => !r.end && Number.isInteger(r.y)), (r) => r.y), out = [];
  for (const y of YEARS) {
    const a = by.get(y), b = new Map((by.get(y + 10) ?? []).map((r) => [r.id, r])), p = new Map((by.get(y - 10) ?? []).map((r) => [r.id, r]));
    if (!a || !b.size) continue;
    const s = a.filter((r) => b.has(r.id) && r.idx > 0 && b.get(r.id).idx > 0 && eq(r) > 0).map((r) => ({ kind: r.kind, ret: 100 * ((b.get(r.id).idx / r.idx) ** 0.1 - 1), size: eq(r), debt: r.aum > 0 ? r.debt / r.aum : 0, premium: r.ltv,
      hood: r.hood, build: r.edge.buildCost, letting: r.edge.leaseMonths, optimism: r.lean.optimism, before: p.get(r.id)?.idx > 0 ? (r.idx / p.get(r.id).idx) ** 0.1 : NaN }));
    for (const k of group(s, (r) => r.kind).values()) { if (k.length < 3) continue; const m = median(k.map((r) => r.ret)); for (const r of k) out.push({ ...r, over: r.ret - m }); }
  }
  return out;
}
function returns(all) {
  const out = { "spans of ten years": all.length, "spread of returns inside a kind (sd), points a year": Math.sqrt(mean(all.map((r) => r.over ** 2))) };
  for (const k of ["size", "debt", "premium", "hood", "build", "letting", "optimism", "before"]) {
    const v = all.filter((r) => Number.isFinite(r[k])), name = { size: "net worth", debt: "debt owed", premium: "debt it aims at", hood: "feet it runs in its districts", build: "its building cost", letting: "its letting time", optimism: "its optimism", before: "its last ten years" }[k];
    if (v.length > 20 && new Set(v.map((r) => r[k])).size > 2) out[`return follows ${name}`] = corr(rank(v.map((r) => r.over)), rank(v.map((r) => r[k])));
  }
  return out;
}
function ranks(rows) {
  const by = group(rows.filter((r) => !r.end && Number.isInteger(r.y)), (r) => r.y), last = Math.max(...by.keys());
  const top = (y, n) => [...(by.get(y) ?? [])].sort((a, b) => eq(b) - eq(a)).slice(0, n);
  let turns = 0; for (let y = 2; y <= last; y++) if (top(y, 1)[0]?.id !== top(y - 1, 1)[0]?.id) turns++;
  const out = { "years with a new largest firm, %": 100 * turns / (last - 1) };
  for (const y of [25, 50]) {
    if (y > last) continue;
    const t = top(y, 5), was = top(1, 5).map((r) => r.id), sum = (by.get(y)).reduce((a, r) => a + Math.max(0, eq(r)), 0);
    out[`year ${y}: the largest led in year 1, %`] = t[0].id === was[0] ? 100 : 0;
    out[`year ${y}: the largest was founded in play, %`] = t[0].born > 0 ? 100 : 0;
    out[`year ${y}: of the top 5, there in year 1`] = t.filter((r) => was.includes(r.id)).length;
    out[`year ${y}: of the top 5, founded in play`] = t.filter((r) => r.born > 0).length;
    out[`year ${y}: the largest's share of net worth, %`] = 100 * eq(t[0]) / sum;
  }
  return out;
}
function newborn(rows) {
  const out = {}, firms = group(rows, (r) => r.id), last = Math.max(...rows.map((r) => r.y));
  for (const [name, f] of [["builders", (r) => r.builder], ["fund firms", (r) => !r.builder && !r.spun && r.kind !== "land_fund"], ["spin-outs", (r) => r.spun]]) {
    const v = [...firms.values()].filter((h) => h[0].born > 0 && h[0].born <= last - 10 && f(h[0]));
    out[`${name} founded`] = v.length;
    if (!v.length) continue;
    out[`${name}: first January's net worth, $M`] = median(v.map((h) => eq(h[0]) / 1e6));
    out[`${name}: never owned a building, %`] = 100 * v.filter((h) => h.every((r) => r.n === 0)).length / v.length;
    out[`${name}: gone in ten years, %`] = 100 * v.filter((h) => h.some((r) => r.end && r.y - h[0].born <= 10)).length / v.length;
    out[`${name}: over the town's median net worth at ten, %`] = 100 * v.filter((h) => { const r = h.find((r) => !r.end && r.y >= h[0].born + 9.5); return r && eq(r) > median(rows.filter((q) => q.y === r.y && !q.end).map(eq)); }).length / v.length;
  }
  return out;
}
const towns = (d) => readdirSync(d).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl")).sort();
const read = (d, f) => { const rows = lines(join(d, f)).filter((r) => r.y <= upTo); return { alike: alike(lines(join(d, f + ".variety"))), ranks: ranks(rows), newborn: newborn(rows), spans: spans(rows) }; };
const show = (x) => (x === undefined || Number.isNaN(x) ? "" : Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(3));
const files = towns(dir).filter((f) => !other || existsSync(join(other, f)));
const sets = [dir, other].filter(Boolean).map((d) => files.map((f) => read(d, f)));
console.log(`${files.length} towns${other ? `: ${dir} against ${other}` : ""}`);
for (const part of ["alike", "ranks", "newborn"]) {
  console.log(`\n| ${part} | ${sets.map((_, i) => (i ? "After" : other ? "Before" : "Mean of the towns")).join(" | ")}${other ? " | Up" : ""} |\n|---|${sets.map(() => "---|").join("")}${other ? "---|" : ""}`);
  for (const k of new Set(sets.flat().flatMap((t) => Object.keys(t[part])))) {
    const v = sets.map((s) => s.map((t) => t[part][k])), ok = (a) => a.filter(Number.isFinite);
    const both = other ? v[0].map((x, i) => v[1][i] - x).filter((d) => Number.isFinite(d) && d !== 0) : [];
    console.log(`| ${k} | ${v.map((a) => show(ok(a).length ? mean(ok(a)) : NaN)).join(" | ")}${other ? ` | ${both.filter((d) => d > 0).length}/${both.length}` : ""} |`);
  }
}
console.log(`\n| returns, all towns together | ${sets.map((_, i) => (i ? "After" : other ? "Before" : "")).join(" | ")} |\n|---|${sets.map(() => "---|").join("")}`);
const r = sets.map((s) => returns(s.flatMap((t) => t.spans)));
for (const k of new Set(r.flatMap(Object.keys))) console.log(`| ${k} | ${r.map((x) => show(x[k])).join(" | ")} |`);
