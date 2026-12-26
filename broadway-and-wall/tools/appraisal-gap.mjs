// HOW FAR APPRAISALS STAND FROM WHAT FIRMS WOULD PAY AND FROM WHAT BUILDINGS SOLD FOR, from the lines
// engine-rs/src/bin/appraisal-gap.rs writes.   node tools/appraisal-gap.mjs <dir> [--towns t] [--from 1] [--to 25]
import { createReadStream, readdirSync } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
const dir = process.argv[2];
const opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const [pre, from, to] = [opt("towns", "t"), Number(opt("from", 1)), Number(opt("to", 25))];
const deeds = [], sales = [];
for (const f of readdirSync(dir).filter((f) => f.startsWith(pre) && f.endsWith(".jsonl"))) {
  for await (const l of createInterface({ input: createReadStream(join(dir, f)) })) {
    const x = JSON.parse(l), y = x.t === "sale" ? Math.ceil(x.m / 12) : x.y;
    if (y >= from && y <= to) { x.town = f; (x.t === "sale" ? sales : deeds).push(x); }
  }
}
const q = (v, p) => { if (!v.length) return NaN; const s = Float64Array.from(v).sort(); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const pct = (a, b) => (b ? `${((100 * a) / b).toFixed(1)}%` : ".");
const row = (name, d) => {
  const at = d.filter((x) => x.ap > 0), r = at.map((x) => x.best / x.ap), n = r.length;
  if (!n) return;
  const sum = (k) => d.reduce((a, x) => a + x[k], 0), share = (f) => pct(r.filter(f).length, n);
  const low = at.filter((x) => x.best < 0.5 * x.ap);
  console.log(`| ${name} | ${n} | ${q(r, 0.1).toFixed(2)} | ${q(r, 0.5).toFixed(2)} | ${q(r, 0.9).toFixed(2)} | ${share((x) => x === 0)} | ${share((x) => x < 0.5)} | ${share((x) => x < 0.8)} | ${share((x) => x > 1.2)} | ${pct(sum("best"), sum("ap"))} | ${pct(low.filter((x) => x.any >= 0.8 * x.ap).length, low.length)} |`);
};
const by = (t, d, f) => {
  console.log(`\n**${t}**\n\n| | Readings | Best bid over appraisal: low tenth | Middle | High tenth | Nobody bids | Under half | Under 80% | Over 120% | All bids over all appraisals | Of those under half, a firm would pay 80% with the money |\n|---|---|---|---|---|---|---|---|---|---|---|`);
  const m = new Map();
  for (const x of d) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  for (const k of [...m.keys()].sort()) row(k.replace(/^\d\. /, ""), m.get(k));
};
const built = deeds.filter((x) => x.cls !== "land");
const on = (x) => x.ap > x.earns * 1.001 && x.floor >= x.ap * 0.98;
console.log(`${new Set(deeds.map((x) => x.town)).size} towns, ${built.length} building readings, ${deeds.length - built.length} lot readings`);
by("By type", deeds, (x) => x.cls);
by("Buildings by age", built, (x) => (x.age < 10 ? "0. Under 10 years" : x.age < 30 ? "1. 10 to 30" : x.age < 60 ? "2. 30 to 60" : "3. Over 60"));
by("Let or empty", built, (x) => (x.occ <= 0.05 ? "0. Empty" : x.occ < 0.5 ? "1. Under half let" : x.occ < 0.85 ? "2. Half to 85%" : "3. Over 85%"));
by("How built up: the building's feet over those of the best new building", built, (x) => (!(x.gsf > 0) ? "9. Nothing pays to build" : x.sf < 0.1 * x.gsf ? "0. Under a tenth" : x.sf < 0.25 * x.gsf ? "1. A tenth to a quarter" : x.sf < 0.5 * x.gsf ? "2. A quarter to half" : x.sf < x.gsf ? "3. Half to all" : "4. More than that"));
by("What the appraisal rests on", built, (x) => (on(x) ? "Its site" : "Its income"));
by("On its site, let or empty", built.filter(on), (x) => (x.occ <= 0.05 ? "0. Empty" : "1. Let"));
const mid = (d, f) => q(d.map(f).filter(Number.isFinite), 0.5).toFixed(2);
for (const [t, d] of [["All buildings on their site", built.filter(on)], ["Of them, bid under half", built.filter((x) => on(x) && x.best < 0.5 * x.ap)], ["Buildings on their income, bid under half", built.filter((x) => !on(x) && x.best < 0.5 * x.ap)], ["Lots", deeds.filter((x) => x.cls === "land")], ["Lots bid under half", deeds.filter((x) => x.cls === "land" && x.best < 0.5 * x.ap)]]) {
  console.log(`\n${t}: ${d.length}. Middle of: builder's price today over the kept one ${mid(d, (x) => x.builder / (x.site || x.land))}; best teardown plan over appraisal ${mid(d, (x) => x.wreck / x.ap)}; best plan of any firm, money aside, over appraisal ${mid(d, (x) => x.any / x.ap)}; firms with a teardown plan ${mid(d, (x) => x.builders)}. No firm has one: ${pct(d.filter((x) => !(x.builders > 0)).length, d.length)}. The keenest lacks the money: ${pct(d.filter((x) => x.builders > 0 && x.spare < x.wreck * 0.3).length, d.length)}. Nothing pays to build today: ${pct(d.filter((x) => !(x.builder > 0)).length, d.length)}`);
}
const over = built.filter((x) => x.loan > x.best), top = over.reduce((a, x) => Math.max(a, (x.loan - x.best) / x.cpi / 1e6), 0);
console.log(`\nThe most a lender's tests allow passes the best bid: ${over.length} of ${built.length} (${pct(over.length, built.length)}); on their site ${over.filter(on).length}; nobody bids ${over.filter((x) => !x.best).length}; by the middle one $${mid(over, (x) => (x.loan - x.best) / x.cpi / 1e3)}K, worst $${top.toFixed(2)}M`);
console.log("\n**Sales against the appraisal that month**\n\n| | Sales | Middle price over appraisal | Average gap either way | Average gap, signed |\n|---|---|---|---|---|");
for (const [t, f] of [["Buildings, nobody forced", (x) => x.cls !== "land" && x.now !== "land" && !x.forced], ["Buildings, forced", (x) => x.cls !== "land" && x.now !== "land" && x.forced], ["Lots", (x) => x.cls === "land"]]) {
  const r = sales.filter((x) => f(x) && x.ap > 0).map((x) => x.px / x.ap), a = (g) => ((100 * r.reduce((s, x) => s + g(x), 0)) / r.length).toFixed(1);
  if (r.length) console.log(`| ${t} | ${r.length} | ${q(r, 0.5).toFixed(2)} | ${a((x) => Math.abs(x - 1))}% | ${a((x) => x - 1)}% |`);
}
