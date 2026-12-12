// Reads tools/out/playtest/credit-<seed>.jsonl (credit-why.mjs) and prints why
// the desks' appetite sits where it does: the capital curve against the cap,
// what takes them off it, parent top-ups and dividends, the loan book's
// status, balloons, and loan-to-value. Per seed, then mean ± s.e.
//   node tools/playtest/credit-report.mjs
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "out", "playtest");
const mean = (a) => { const b = a.filter(Number.isFinite); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : NaN; };
const se = (a) => { const b = a.filter(Number.isFinite), m = mean(b); return b.length > 1 ? Math.sqrt(b.reduce((x, y) => x + (y - m) ** 2, 0) / (b.length - 1) / b.length) : NaN; };
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "—");
const S = (a, d = 2) => `${f(mean(a), d)} ± ${f(se(a), d)} (n ${a.filter(Number.isFinite).length})`;
const corr = (x, y) => { const p = x.map((v, i) => [v, y[i]]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b)); if (p.length < 5) return NaN; const mx = mean(p.map((q) => q[0])), my = mean(p.map((q) => q[1])); let a = 0, b = 0, c = 0; for (const [u, v] of p) { a += (u - mx) * (v - my); b += (u - mx) ** 2; c += (v - my) ** 2; } return a / Math.sqrt(b * c); };
const runs = readdirSync(DIR).filter((x) => /^credit-\d+\.jsonl$/.test(x)).map((fn) => ({ fn, rows: readFileSync(join(DIR, fn), "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) }));
const n = Math.min(...runs.map((r) => r.rows.length));
console.log(`${runs.length} seeds, ${n} months each (shortest)`);
const KINDS = ["bank", "life", "conduit", "fund"];
const per = {};
for (const r of runs) {
  const R = r.rows.slice(0, n);
  for (const k of KINDS) {
    let dm = 0, cap = 0, curveOver = 0, offByFac = 0, offByCap = 0, crSum = 0, below = 0, under07 = 0, parentM = 0, failed = 0;
    for (const x of R) for (const d of x.desks) {
      if (d.k !== k) continue;
      if (d.f) { failed++; continue; }
      if (d.book <= 0) continue;
      dm++; crSum += d.cr;
      if (d.app >= 1.1499) cap++;
      if (d.curve >= 1.15) curveOver++;
      if (d.app < 1.1499) { if (d.curve >= 1.15) offByFac++; else offByCap++; }
      if (d.cr < 1) below++;
      if (d.cr < 0.7) under07++;
    }
    (per[k] ??= []).push({ cap: cap / dm, curveOver: curveOver / dm, offByFac: offByFac / dm, offByCap: offByCap / dm, cr: crSum / dm, below: below / dm, under07: under07 / dm, failed });
  }
}
console.log(`\n== the capital curve and the cap, share of live desk-months with a book ==`);
for (const k of KINDS) {
  const a = per[k];
  console.log(`  ${k.padEnd(8)} on the cap ${S(a.map((x) => 100 * x.cap), 1)}% | capital curve alone over 1.15 ${S(a.map((x) => 100 * x.curveOver), 1)}% | off the cap because margin/watch/deposits cut it ${S(a.map((x) => 100 * x.offByFac), 1)}% | off because capital is short ${S(a.map((x) => 100 * x.offByCap), 1)}% | capital/target mean ${S(a.map((x) => x.cr), 2)} | below target ${S(a.map((x) => 100 * x.below), 1)}% | below 0.7x ${S(a.map((x) => 100 * x.under07), 1)}% | failed desk-months ${S(a.map((x) => x.failed), 0)}`);
}
console.log(`\n== what parents put in and what desks paid out, $M a year over the run ==`);
for (const k of KINDS) {
  const par = [], div = [];
  for (const r of runs) {
    const R = r.rows.slice(0, n);
    let p = 0, d = 0;
    for (const x of R) if (x.m % 12 === 11) for (const q of x.desks) if (q.k === k) { p += q.par; d += q.div; }
    par.push(p / 1e6 / (n / 12)); div.push(d / 1e6 / (n / 12));
  }
  console.log(`  ${k.padEnd(8)} parent in ${S(par)} | dividends out ${S(div)}`);
}
console.log(`\n== the town's loan book ==`);
const watch = [], dflt = [], dueSh = [], ltv50 = [], ltv90 = [], o80 = [], o100 = [], cw = [], cd = [];
for (const r of runs) {
  const R = r.rows.slice(0, n);
  const tot = (x) => Object.values(x.st).reduce((a, b) => a + b, 0);
  const sh = (x, pre) => Object.entries(x.st).filter(([k2]) => k2.endsWith(pre)).reduce((a, [, v]) => a + v, 0) / Math.max(1, tot(x));
  watch.push(100 * mean(R.map((x) => sh(x, "/watch")))); dflt.push(100 * mean(R.map((x) => sh(x, "/default"))));
  dueSh.push(100 * mean(R.map((x) => x.due12 / Math.max(1, tot(x)))));
  const L = R.filter((x) => x.ltv);
  ltv50.push(mean(L.map((x) => x.ltv.p50))); ltv90.push(mean(L.map((x) => x.ltv.p90))); o80.push(100 * mean(L.map((x) => x.ltv.over80))); o100.push(100 * mean(L.map((x) => x.ltv.over100)));
  const yr = R.filter((x) => x.m % 12 === 0);
  cw.push(corr(yr.map((x) => sh(x, "/watch")), yr.map((x) => x.unemp)));
  cd.push(corr(yr.map((x) => x.desks.filter((d) => !d.f && d.book > 0 && d.k === "bank").reduce((a, d) => a + d.app, 0) / Math.max(1, x.desks.filter((d) => !d.f && d.book > 0 && d.k === "bank").length)), yr.map((x) => x.unemp)));
}
console.log(`  on watch ${S(watch)}% of balances | in default ${S(dflt, 3)}% | balloons due in 12m ${S(dueSh)}% of balances`);
console.log(`  senior LTV on today's value: median ${S(ltv50)} | p90 ${S(ltv90)} | over 80% ${S(o80)}% of loans | over 100% ${S(o100)}%`);
console.log(`  corr(watch share, unemployment) ${S(cw)} | corr(banks' mean appetite, unemployment) ${S(cd)}`);
