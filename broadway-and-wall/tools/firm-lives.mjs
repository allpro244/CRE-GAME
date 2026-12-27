// WHO THE FIRMS ARE AND WHO RISES, as a player sees them: read off the lines engine-rs/src/bin/firm-years.rs writes.
//   node tools/firm-lives.mjs <dir> [--towns t] [--years 25] [--names] [--against <dir>]
// What a firm does in a year by kind, how far its buys keep to one district and one use, who leads at each fifth year and
// whether they were founded in play, and how firms grow by the size they began the decade with.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
const opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const dir = process.argv[2], pre = opt("towns", "t"), upTo = Number(opt("years", 25)), other = opt("against", null);
if (!dir) { console.error("node tools/firm-lives.mjs <dir> [--towns t] [--years 25] [--against <dir>]"); process.exit(2); }
const lines = (f) => (existsSync(f) ? readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const mean = (v) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[s.length >> 1] : NaN; };
const eq = (r) => r.aum - r.debt + r.cash;
const SIZES = [["under $3M", 0, 3e6], ["$3M to $10M", 3e6, 1e7], ["$10M to $30M", 1e7, 3e7], ["over $30M", 3e7, Infinity]];

/** One town's figures: the same names for every town, so two builds can be put side by side. */
export function town(rows, moves) {
  const out = {}, put = (k, v) => { if (Number.isFinite(v)) out[k] = v; };
  const live = rows.filter((r) => !r.end && Number.isInteger(r.y) && r.y <= upTo), at = (y) => live.filter((r) => r.y === y);
  const firmYears = live.length;
  for (const k of ["buy", "sell", "build", "open", "event"]) put(`a firm's ${k}s a year`, moves.filter((m) => m.k === k && m.m <= upTo * 12).length / firmYears);
  // how far a firm keeps to one place and one use: the share of its buys in its commonest one, firms with 4 buys or more
  const by = new Map();
  for (const m of moves) if (m.k === "buy" && m.b && m.m <= upTo * 12) (by.get(m.id) ?? by.set(m.id, []).get(m.id)).push(m);
  const top = (v, f) => { const n = {}; for (const x of v) n[f(x)] = (n[f(x)] ?? 0) + 1; return Math.max(...Object.values(n)) / v.length; };
  const busy = [...by.values()].filter((v) => v.length >= 4);
  put("share of a firm's buys in its main district, %", 100 * mean(busy.map((v) => top(v, (x) => x.d))));
  put("share of a firm's buys in its main use, %", 100 * mean(busy.map((v) => top(v, (x) => x.cls))));
  const first = at(1);
  for (const y of [5, 10, 15, 20, 25]) {
    const all = at(y).sort((a, b) => eq(b) - eq(a));
    if (!all.length || y > upTo) continue;
    const five = all.slice(0, 5), start = new Set([...first].sort((a, b) => eq(b) - eq(a)).slice(0, 5).map((r) => r.id));
    put(`year ${y}: founded in play, of the top five`, five.filter((r) => r.born > 0).length);
    put(`year ${y}: founded in play, of the top ten`, all.slice(0, 10).filter((r) => r.born > 0).length);
    put(`year ${y}: of year 1's top five still in it`, five.filter((r) => start.has(r.id)).length);
    put(`year ${y}: largest firm's share, %`, 100 * Math.max(0, eq(all[0])) / all.reduce((a, r) => a + Math.max(0, eq(r)), 0));
    put(`year ${y}: best rank of a firm founded in play`, all.findIndex((r) => r.born > 0) + 1 || NaN);
  }
  for (const [name, lo, hi] of SIZES) {
    const g = [], ret = []; let n = 0, gone = 0;
    for (const y of [1, 11, 15].filter((y) => y + 10 <= upTo && (y !== 15 || upTo === 25))) {
      const then = new Map(at(y + 10).map((r) => [r.id, r]));
      for (const r of at(y)) if (eq(r) >= lo && eq(r) < hi) { n++; const z = then.get(r.id); if (!z) { gone++; continue; } if (eq(z) > 0 && eq(r) > 0) g.push(100 * ((eq(z) / eq(r)) ** 0.1 - 1)); if (r.idx > 0 && z.idx > 0) ret.push(100 * ((z.idx / r.idx) ** 0.1 - 1)); }
    }
    if (n) { put(`${name}: gone in ten years, %`, 100 * gone / n); put(`${name}: return a year, %`, mean(ret)); put(`${name}: growth a year, %`, mean(g)); }
  }
  return out;
}
const read = (d) => readdirSync(d).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl")).map((f) => [f, lines(join(d, f)), lines(join(d, f + ".moves"))]);
const show = (x) => (!Number.isFinite(x) ? "" : Math.abs(x) >= 100 ? x.toFixed(0) : Math.abs(x) >= 10 ? x.toFixed(1) : x.toFixed(2));
const tables = [dir, ...(other ? [other] : [])].map((d) => new Map(read(d).map(([f, r, m]) => [f, town(r, m)])));
const files = [...tables[0].keys()].filter((f) => tables.every((t) => t.has(f)));
console.log(`${files.length} runs, to year ${upTo}\n| Measure |${other ? " Before | After |" : " Average |"}\n|---|${other ? "---|---|" : "---|"}`);
for (const k of new Set(tables.flatMap((t) => [...t.values()].flatMap((x) => Object.keys(x))))) console.log(`| ${k} |${tables.map((t) => ` ${show(mean(files.map((f) => t.get(f)[k]).filter(Number.isFinite)))} |`).join("")}`);
if (process.argv.includes("--names")) for (const [f, rows] of read(dir)) {
  console.log(`\n${f}`);
  for (const y of [1, 10, 20, 25]) console.log(`  ${y}: ` + rows.filter((r) => !r.end && r.y === y).sort((a, b) => eq(b) - eq(a)).slice(0, 5).map((r) => `${r.id} ${r.kind}${r.born > 0 ? "*" : ""} ${(eq(r) / 1e6).toFixed(1)}M n${r.n}`).join("; "));
}
