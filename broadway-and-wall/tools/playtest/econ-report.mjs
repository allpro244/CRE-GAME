// Reads tools/out/playtest/<arm>-<seed>.jsonl (econ-run.mjs) and prints the
// economy playtest's tables: per-seed statistics, then the mean, s.e. and
// seeds up/down across seeds. Cyclical numbers are ten-year means.
//
//   node tools/playtest/econ-report.mjs [arm=none] [section...]
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const DIR = process.env.OUTDIR ?? join(HERE, "..", "out", "playtest");
const ARM = process.argv[2] ?? "none";
const ONLY = new Set(process.argv.slice(3));
const K = ["office", "retail", "multifamily", "industrial"];
const mean = (a) => { const b = a.filter(Number.isFinite); return b.length ? b.reduce((x, y) => x + y, 0) / b.length : NaN; };
const sd = (a) => { const b = a.filter(Number.isFinite), m = mean(b); return b.length > 1 ? Math.sqrt(b.reduce((x, y) => x + (y - m) ** 2, 0) / (b.length - 1)) : NaN; };
const se = (a) => sd(a) / Math.sqrt(a.filter(Number.isFinite).length);
const corr = (x, y) => { const p = x.map((v, i) => [v, y[i]]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b)); if (p.length < 5) return NaN; const mx = mean(p.map((q) => q[0])), my = mean(p.map((q) => q[1])); let sxy = 0, sxx = 0, syy = 0; for (const [a, b] of p) { sxy += (a - mx) * (b - my); sxx += (a - mx) ** 2; syy += (b - my) ** 2; } return sxy / Math.sqrt(sxx * syy); };
const ols = (ys, xs) => { // y = b0 + sum b x ; returns coefficients via normal equations
  const rows = ys.map((y, i) => [y, ...xs.map((c) => c[i])]).filter((r) => r.every(Number.isFinite));
  const n = rows.length, p = xs.length + 1; if (n < p + 3) return null;
  const X = rows.map((r) => [1, ...r.slice(1)]), Y = rows.map((r) => r[0]);
  const A = Array.from({ length: p }, (_, i) => Array.from({ length: p }, (_, j) => X.reduce((a, r) => a + r[i] * r[j], 0)));
  const b = Array.from({ length: p }, (_, i) => X.reduce((a, r, k) => a + r[i] * Y[k], 0));
  for (let i = 0; i < p; i++) { let mx = i; for (let r = i + 1; r < p; r++) if (Math.abs(A[r][i]) > Math.abs(A[mx][i])) mx = r; [A[i], A[mx]] = [A[mx], A[i]]; [b[i], b[mx]] = [b[mx], b[i]]; for (let r = 0; r < p; r++) { if (r === i) continue; const f = A[r][i] / A[i][i]; for (let c = i; c < p; c++) A[r][c] -= f * A[i][c]; b[r] -= f * b[i]; } }
  return b.map((v, i) => v / A[i][i]);
};
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "—");
const summ = (vals, d = 2) => { const v = vals.filter(Number.isFinite); const up = v.filter((x) => x > 0).length; return `${f(mean(v), d)} ± ${f(se(v), d)} (n ${v.length}, +${up}/-${v.length - up})`; };

function load(arm) {
  const out = [];
  for (const fn of readdirSync(DIR).filter((x) => x.startsWith(arm + "-") && x.endsWith(".jsonl"))) {
    const lines = readFileSync(join(DIR, fn), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    const head = lines[0], tail = lines.find((l) => l.tail), rows = lines.filter((l) => !l.head && !l.tail);
    out.push({ seed: head.seed, rows, tail });
  }
  return out.sort((a, b) => a.seed - b.seed);
}
const runs = load(ARM).filter((r) => r.rows.length >= Number(process.env.MINM ?? 0));
const minLen = Math.min(...runs.map((r) => r.rows.length));
console.log(`arm ${ARM}: ${runs.length} seeds, months ${minLen}-${Math.max(...runs.map((r) => r.rows.length))} (analysis on the first ${minLen})`);
const yrs = Math.floor(minLen / 12);
const annual = (rows, fn) => { const out = []; for (let y = 0; y < yrs; y++) out.push(mean(rows.slice(y * 12, y * 12 + 12).map(fn))); return out; };
const dec = (arr, d) => mean(arr.slice(d * 10, d * 10 + 10));
const sec = (name) => !ONLY.size || ONLY.has(name);

// ---------------------------------------------------------------- A. rents
if (sec("rents")) {
  console.log(`\n== A. REAL ASKING RENT BY CLASS (ask / cpi), decade means relative to decade 1 ==`);
  for (const k of K) {
    const per = runs.map((r) => { const a = annual(r.rows.slice(0, minLen), (x) => x.k[k].ask / x.cpi); return a.map((v) => v / dec(a, 0)); });
    const ndec = Math.floor(yrs / 10);
    const cols = [];
    for (let d = 1; d < ndec; d++) cols.push(`d${d + 1} ${summ(per.map((a) => Math.log(dec(a, d))), 3)}`);
    console.log(`  ${k.padEnd(12)} log(real rent / decade1): ${cols.join(" | ")}`);
    const worst = runs.map((r) => { const real = r.rows.slice(0, minLen).map((x) => x.k[k].ask / x.cpi); let w = 0; for (let i = 36; i < real.length; i++) { let pk = 0; for (let j = i - 36; j < i; j++) pk = Math.max(pk, real[j]); w = Math.max(w, 1 - real[i] / pk); } return w; });
    const nDrops = runs.map((r) => { const real = r.rows.slice(0, minLen).map((x) => x.k[k].ask / x.cpi); let n = 0, last = -99; for (let i = 36; i < real.length; i++) { let pk = 0; for (let j = i - 36; j < i; j++) pk = Math.max(pk, real[j]); if (1 - real[i] / pk > 0.25 && i - last > 36) { n++; last = i; } } return n; });
    console.log(`  ${"".padEnd(12)} worst 3-yr real fall: mean ${f(mean(worst) * 100, 0)}% (min ${f(Math.min(...worst) * 100, 0)}, max ${f(Math.max(...worst) * 100, 0)}); >25% falls per 50y: ${f(mean(nDrops), 2)}`);
  }
  console.log(`\n  -- what moves real rent? annual OLS per seed: dlog(real ask) on dlog(jobs) [same yr, lag1], dlog(stock) [lag0, lag1], dlog(real renter income) (MF), vacancy prev yr`);
  for (const k of K) {
    const coefs = runs.map((r) => {
      const R = r.rows.slice(0, minLen);
      const rr = annual(R, (x) => Math.log(x.k[k].ask / x.cpi)), jb = annual(R, (x) => Math.log(x.jobs)), st = annual(R, (x) => Math.log(x.k[k].stock)), vc = annual(R, (x) => x.k[k].vac);
      const d = (a) => a.map((v, i) => (i ? v - a[i - 1] : NaN));
      const dr = d(rr), dj = d(jb), ds = d(st);
      const lag = (a) => a.map((v, i) => (i ? a[i - 1] : NaN));
      return ols(dr.slice(2), [dj.slice(2), lag(dj).slice(2), ds.slice(2), lag(ds).slice(2), lag(vc).slice(2)]);
    }).filter(Boolean);
    const c = (i) => summ(coefs.map((b) => b[i]), 2);
    console.log(`  ${k.padEnd(12)} jobs ${c(1)} | jobs(-1) ${c(2)} | stock ${c(3)} | stock(-1) ${c(4)} | vac(-1) ${c(5)}`);
  }
  console.log(`\n  -- correlation of annual vacancy with unemployment rate (per seed), and real-rent growth with vacancy`);
  for (const k of K) {
    const cu = runs.map((r) => { const R = r.rows.slice(0, minLen); return corr(annual(R, (x) => x.k[k].vac), annual(R, (x) => x.unemp)); });
    const cr = runs.map((r) => { const R = r.rows.slice(0, minLen); const rr = annual(R, (x) => Math.log(x.k[k].ask / x.cpi)); const g = rr.map((v, i) => (i ? v - rr[i - 1] : NaN)); return corr(g, annual(R, (x) => x.k[k].vac)); });
    console.log(`  ${k.padEnd(12)} corr(vac, unemp) ${summ(cu)}   corr(real rent growth, vac) ${summ(cr)}`);
  }
}

// ---------------------------------------------------------------- B. signed vs index
if (sec("signed")) {
  console.log(`\n== B. SIGNED vs SHOWN: new-lease face / asking index and effective / eff index, sf-weighted, soft (vac above seed's median) vs tight ==`);
  for (const k of K) {
    const per = runs.map((r) => {
      const R = r.rows.slice(0, minLen);
      const medV = [...R.map((x) => x.k[k].vac)].sort((a, b) => a - b)[Math.floor(R.length / 2)];
      const acc = { soft: [0, 0, 0, 0], hot: [0, 0, 0, 0] };
      for (let i = 1; i < R.length; i++) {
        const x = R[i], prev = R[i - 1], s = x.k[k].sNew; if (!s) continue;
        const b = x.k[k].vac > medV ? acc.soft : acc.hot;
        const face = s.f ?? s.rel, eff = s.e ?? s.rel;
        b[0] += s.sf * face / prev.k[k].ask; b[1] += s.sf; b[2] += s.sf * eff / prev.k[k].eff; b[3] += s.sf;
      }
      return { softF: acc.soft[0] / acc.soft[1], hotF: acc.hot[0] / acc.hot[1], softE: acc.soft[2] / acc.soft[3], hotE: acc.hot[2] / acc.hot[3] };
    });
    const renew = runs.map((r) => { const R = r.rows.slice(0, minLen); let a = 0, w = 0; for (let i = 1; i < R.length; i++) { const s = R[i].k[k].sRen; if (!s) continue; a += s.sf * (s.f ?? s.rel) / R[i - 1].k[k].ask; w += s.sf; } return a / w; });
    const effAsk = runs.map((r) => mean(r.rows.slice(0, minLen).map((x) => x.k[k].eff / x.k[k].ask)));
    console.log(`  ${k.padEnd(12)} face/ask tight ${summ(per.map((p) => p.hotF), 3)} soft ${summ(per.map((p) => p.softF), 3)}`);
    console.log(`  ${"".padEnd(12)} eff/effIdx tight ${summ(per.map((p) => p.hotE), 3)} soft ${summ(per.map((p) => p.softE), 3)} | renewal face/ask ${summ(renew, 3)} | effIdx/askIdx ${summ(effAsk, 3)}`);
  }
}

// ---------------------------------------------------------------- C. vacancy and supply
if (sec("vacancy")) {
  console.log(`\n== C. VACANCY THROUGH THE CYCLE: mean vacancy by phase (pp), and after a supply wave ==`);
  const phases = [...new Set(runs.flatMap((r) => r.rows.map((x) => x.phase)))];
  for (const k of K) {
    const byPh = {};
    for (const ph of phases) byPh[ph] = runs.map((r) => mean(r.rows.slice(0, minLen).filter((x) => x.phase === ph).map((x) => x.k[k].vac * 100)));
    console.log(`  ${k.padEnd(12)} ` + phases.map((ph) => `${ph} ${f(mean(byPh[ph]), 1)}`).join(" | ") + ` | 10y-mean vac ${summ(runs.map((r) => mean(r.rows.slice(minLen - 120, minLen).map((x) => x.k[k].vac * 100))), 1)}`);
  }
  // supply waves: years where stock grew > 2x the seed's median annual growth; vacancy path t-1..t+4
  for (const k of K) {
    const paths = [];
    for (const r of runs) {
      const R = r.rows.slice(0, minLen);
      const st = annual(R, (x) => x.k[k].stock), vc = annual(R, (x) => x.k[k].vac * 100);
      const gr = st.map((v, i) => (i ? v / st[i - 1] - 1 : NaN));
      const med = [...gr.filter(Number.isFinite)].sort((a, b) => a - b)[Math.floor(gr.length / 2)];
      for (let y = 2; y < yrs - 5; y++) if (gr[y] > Math.max(0.02, 2 * med)) paths.push([-1, 0, 1, 2, 3, 4].map((d) => vc[y + d] - vc[y - 1]));
    }
    console.log(`  ${k.padEnd(12)} supply waves (stock +>2% & >2x median): n ${paths.length}; vacancy change vs year before (pp): ` + [0, 1, 2, 3, 4].map((d) => `t+${d} ${f(mean(paths.map((p) => p[d + 1])), 1)}`).join(" "));
  }
  console.log(`\n  -- 50-year stock growth vs job growth (end/start)`);
  for (const k of K) console.log(`  ${k.padEnd(12)} stock ${summ(runs.map((r) => Math.log(r.rows[minLen - 1].k[k].stock / r.rows[0].k[k].stock)), 3)} (log) vs jobs ${summ(runs.map((r) => Math.log(r.rows[minLen - 1].jobs / r.rows[0].jobs)), 3)} pop ${summ(runs.map((r) => Math.log(r.rows[minLen - 1].pop / r.rows[0].pop)), 3)}`);
}

// ---------------------------------------------------------------- D. land
if (sec("land")) {
  console.log(`\n== D. LAND ==`);
  const L = runs.map((r) => r.rows.slice(0, minLen).filter((x) => x.land));
  const realMed = L.map((a) => a.map((x) => x.land.med / x.cpi));
  const ndec = Math.floor(yrs / 10);
  console.log(`  real median land psf, log(decade d / decade 1): ` + Array.from({ length: ndec - 1 }, (_, d) => `d${d + 2} ${summ(realMed.map((a) => Math.log(mean(a.slice((d + 1) * 10, (d + 2) * 10)) / mean(a.slice(0, 10)))), 2)}`).join(" | "));
  console.log(`  p90/median: ` + Array.from({ length: ndec }, (_, d) => `d${d + 1} ${f(mean(L.map((a) => mean(a.slice(d * 10, d * 10 + 10).map((x) => x.land.p90 / x.land.med)))), 2)}`).join(" | "));
  console.log(`  p10/median: ` + Array.from({ length: ndec }, (_, d) => `d${d + 1} ${f(mean(L.map((a) => mean(a.slice(d * 10, d * 10 + 10).map((x) => x.land.p10 / x.land.med)))), 2)}`).join(" | "));
  console.log(`  vacant lots where builder residual >= ask (pencil share), decade means: ` + Array.from({ length: ndec }, (_, d) => `d${d + 1} ${f(mean(L.map((a) => mean(a.slice(d * 10, d * 10 + 10).map((x) => x.land.pencil * 100)))), 1)}%`).join(" | "));
  console.log(`  median vacant lot builder residual / ask: ` + Array.from({ length: ndec }, (_, d) => `d${d + 1} ${f(mean(L.map((a) => mean(a.slice(d * 10, d * 10 + 10).map((x) => x.land.resRatioMed)))), 2)}`).join(" | "));
  // does land fall in a downturn? annual change in real median land vs that year's change in employment, and recession years
  const cj = runs.map((r, i) => { const a = L[i]; const lm = a.map((x) => Math.log(x.land.med / x.cpi)); const jb = a.map((x) => Math.log(x.jobs)); const d = (q) => q.map((v, j) => (j ? v - q[j - 1] : NaN)); return corr(d(lm), d(jb)); });
  const cr = runs.map((r, i) => { const a = L[i]; const lm = a.map((x) => Math.log(x.land.med / x.cpi)); const rt = a.map((x) => x.rate); const d = (q) => q.map((v, j) => (j ? v - q[j - 1] : NaN)); return corr(d(lm), d(rt)); });
  console.log(`  corr(dlog real land med, dlog jobs) ${summ(cj)} | corr(dlog real land, d policy rate) ${summ(cr)}`);
  // per-lot year-over-year: share of lots whose land value changes at all in a year
  const still = runs.map((r, i) => { const a = L[i]; let n = 0, s = 0; for (let y = 1; y < a.length; y++) { const p0 = a[y - 1].land.psf, p1 = a[y].land.psf; for (let j = 0; j < p0.length; j++) if (p0[j] > 0 && p1[j] > 0) { n++; if (Math.abs(p1[j] / p0[j] - 1) < 1e-4) s++; } } return s / n; });
  console.log(`  share of lot-years where a lot's land value did not move at all: ${summ(still.map((x) => x * 100), 1)}%`);
  // recession years: the worst employment year of each seed, land change that year and next
  const rec = runs.map((r, i) => { const a = L[i]; const jb = a.map((x) => x.jobs); let wy = 1, w = 0; for (let y = 1; y < a.length; y++) { const g = jb[y] / jb[y - 1] - 1; if (g < w) { w = g; wy = y; } } const lm = a.map((x) => x.land.med / x.cpi); return { jobs: w, land: lm[Math.min(a.length - 1, wy + 1)] / lm[wy - 1] - 1 }; });
  console.log(`  worst job year per seed: jobs ${summ(rec.map((x) => x.jobs * 100), 1)}% | real median land over that year and the next ${summ(rec.map((x) => x.land * 100), 1)}%`);
}

// ---------------------------------------------------------------- E. caps, rates, cost
if (sec("caps")) {
  console.log(`\n== E. CAP RATES vs POLICY RATE; BUILD COST vs COST INDEX ==`);
  for (const k of K) {
    const lvl = runs.map((r) => mean(r.rows.slice(minLen - 120, minLen).map((x) => x.k[k].cap)));
    const spr = runs.map((r) => mean(r.rows.slice(minLen - 120, minLen).map((x) => x.k[k].cap - x.rate)));
    const c = runs.map((r) => { const R = r.rows.slice(0, minLen); return corr(annual(R, (x) => x.k[k].cap), annual(R, (x) => x.rate)); });
    const cd = runs.map((r) => { const R = r.rows.slice(0, minLen); const a = annual(R, (x) => x.k[k].cap), b = annual(R, (x) => x.rate); const d = (q) => q.map((v, j) => (j ? v - q[j - 1] : NaN)); return corr(d(a), d(b)); });
    const cs = runs.map((r) => { const R = r.rows.slice(0, minLen); return corr(annual(R, (x) => x.k[k].cap), annual(R, (x) => x.bank.spread)); });
    const rng = runs.map((r) => { const c2 = r.rows.slice(0, minLen).map((x) => x.k[k].cap); return [Math.min(...c2), Math.max(...c2)]; });
    const b = runs.map((r) => { const R = r.rows.slice(0, minLen); const a = annual(R, (x) => x.k[k].cap), q = annual(R, (x) => x.rate); return ols(a, [q])?.[1]; });
    console.log(`  ${k.padEnd(12)} cap (last 10y) ${summ(lvl)} | cap-rate ${summ(spr)} | corr levels ${summ(c)} | corr changes ${summ(cd)} | slope on rate ${summ(b)} | corr w/ bank spread ${summ(cs)} | range ${f(Math.min(...rng.map((x) => x[0])), 1)}-${f(Math.max(...rng.map((x) => x[1])), 1)}%`);
  }
  console.log(`  policy rate range: ${f(Math.min(...runs.flatMap((r) => r.rows.map((x) => x.rate))), 1)}-${f(Math.max(...runs.flatMap((r) => r.rows.map((x) => x.rate))), 1)}% ; 10y mean ${summ(runs.map((r) => mean(r.rows.slice(minLen - 120, minLen).map((x) => x.rate))))}`);
  for (const k of K) {
    const real = runs.map((r) => Math.log((r.rows[minLen - 1].k[k].bc / r.rows[minLen - 1].cpi) / (r.rows[0].k[k].bc / r.rows[0].cpi)));
    const vsIdx = runs.map((r) => Math.log((r.rows[minLen - 1].k[k].bc / r.rows[minLen - 1].cost) / (r.rows[0].k[k].bc / r.rows[0].cost)));
    console.log(`  ${k.padEnd(12)} build cost psf: log real change over run ${summ(real, 3)} | log(change vs costIdx) ${summ(vsIdx, 3)}`);
  }
  console.log(`  cost index vs cpi: log(costIdx/cpi) end vs start ${summ(runs.map((r) => Math.log((r.rows[minLen - 1].cost / r.rows[minLen - 1].cpi) / (r.rows[0].cost / r.rows[0].cpi))), 3)} | wageIdx/cpi ${summ(runs.map((r) => Math.log((r.rows[minLen - 1].wage / r.rows[minLen - 1].cpi) / (r.rows[0].wage / r.rows[0].cpi))), 3)}`);
}

// ---------------------------------------------------------------- F. banks
if (sec("banks")) {
  console.log(`\n== F. BANKS AND CREDIT ==`);
  const R = runs.map((r) => r.rows.slice(0, minLen));
  console.log(`  bank failures by end ${summ(R.map((a) => a[a.length - 1].bank.failed))} | resurrections ${summ(runs.map((r) => r.rows[minLen - 1].res))}`);
  console.log(`  credit book: loans ${summ(R.map((a) => a[a.length - 1].cb?.loans))} defaults ${summ(R.map((a) => a[a.length - 1].cb?.defaults))} default rate %/yr ${summ(R.map((a) => { const c = a[a.length - 1].cb; return c ? 100 * c.defaults / (c.termM / 12) * 1 : NaN; }), 3)} (defaults / loan-years) loss/EAD ${summ(R.map((a) => { const c = a[a.length - 1].cb; return c?.ead ? c.loss / c.ead : NaN; }), 3)}`);
  // charge-offs a year from the cumulative total (chargeOffsYr resets each January, so a January sample reads ~0)
  const coRate = (a) => { const out = []; for (let i = 12; i < a.length; i += 12) out.push(100 * (a[i].bank.coTot - a[i - 12].bank.coTot) / Math.max(1, a[i].bank.book)); return out; };
  console.log(`  charge-offs/yr as % of book (from the cumulative total): 10y mean ${summ(R.map((a) => mean(coRate(a.slice(-121)))), 3)} | worst year per seed ${summ(R.map((a) => Math.max(...coRate(a))), 3)} | corr with unemployment ${summ(R.map((a) => { const c = coRate(a); const u = []; for (let i = 12; i < a.length; i += 12) u.push(a[i].unemp); return corr(c, u); }))}`);
  console.log(`  senior spread 10y mean ${summ(R.map((a) => mean(a.slice(-120).map((x) => x.bank.spread))))} | sd over run ${summ(R.map((a) => sd(a.map((x) => x.bank.spread))))}`);
  console.log(`  creditIdx 10y mean ${summ(R.map((a) => mean(a.slice(-120).map((x) => x.credit))))} | sd ${summ(R.map((a) => sd(a.map((x) => x.credit))))} | months at 0.4 rail ${summ(R.map((a) => 100 * a.filter((x) => x.credit <= 0.4001).length / a.length), 1)}% at 1.25 rail ${summ(R.map((a) => 100 * a.filter((x) => x.credit >= 1.2499).length / a.length), 1)}%`);
  console.log(`  corr(spread, unemployment) ${summ(R.map((a) => corr(annual(a, (x) => x.bank.spread), annual(a, (x) => x.unemp))))} | corr(creditIdx, unemp) ${summ(R.map((a) => corr(annual(a, (x) => x.credit), annual(a, (x) => x.unemp))))} | corr(delinq/book, unemp) ${summ(R.map((a) => corr(annual(a, (x) => x.bank.delinq / Math.max(1, x.bank.book)), annual(a, (x) => x.unemp))))}`);
  console.log(`  firm leverage (debt / AUM) 10y mean ${summ(R.map((a) => mean(a.slice(-120).map((x) => x.fDebt / Math.max(1, x.fAum)))))} | corr with creditIdx ${summ(R.map((a) => corr(annual(a, (x) => x.fDebt / Math.max(1, x.fAum)), annual(a, (x) => x.credit))))}`);
  console.log(`  bank foreclosure files open, mean ${summ(R.map((a) => mean(a.map((x) => x.fcl))))} ; auction lots / yr ${summ(R.map((a) => mean(a.filter((x) => x.auc !== null).map((x) => x.auc))))}`);
  // CRUNCH EVENT STUDY: months where the credit index falls >= 0.15 within 12 months, from a local high; prices before/after
  const ev = [];
  for (const a of R) {
    let last = -99;
    for (let i = 12; i < a.length - 24; i++) {
      if (a[i - 12].credit - a[i].credit >= 0.15 && i - last > 36) {
        last = i;
        const pre = a[i - 12], post = a[Math.min(a.length - 1, i + 12)];
        const landPre = a.slice(0, i - 11).reverse().find((x) => x.land), landPost = a.slice(i, i + 24).find((x) => x.land && x.m > a[i].m + 6);
        ev.push({ dcredit: a[i].credit - pre.credit, dspread: post.bank.spread - pre.bank.spread, dcap: K.map((k) => post.k[k].cap - pre.k[k].cap), dland: landPre && landPost ? Math.log((landPost.land.med / landPost.cpi) / (landPre.land.med / landPre.cpi)) : NaN, drate: post.rate - pre.rate, dco: (post.bank.coTot - a[i].bank.coTot) / Math.max(1, post.bank.book) - (a[i].bank.coTot - pre.bank.coTot) / Math.max(1, pre.bank.book) });
      }
    }
  }
  console.log(`  CRUNCHES (creditIdx down >= 0.15 in 12m): ${ev.length} across ${R.length} seeds. From 12m before to 12m after: spread ${summ(ev.map((x) => x.dspread))}pp, rate ${summ(ev.map((x) => x.drate))}pp, ` + K.map((k, j) => `${k} cap ${summ(ev.map((x) => x.dcap[j]))}`).join(", ") + `, real land med log ${summ(ev.map((x) => x.dland))}, charge-off rate ${summ(ev.map((x) => x.dco * 100), 3)}pp`);
}

// ---------------------------------------------------------------- G. rails and two-answer
if (sec("rails")) {
  console.log(`\n== G. RAILS (share of months) and the OCCUPANCY IDENTITY ==`);
  const R = runs.map((r) => r.rows.slice(0, minLen));
  for (const k of K) {
    const sh = (fn) => summ(R.map((a) => 100 * a.filter(fn).length / a.length), 1);
    console.log(`  ${k.padEnd(12)} cap>=11 ${sh((x) => x.k[k].cap >= 10.999)}% | cap<=3.4 ${sh((x) => x.k[k].cap <= 3.401)}% | vac at residence floor ${sh((x) => x.k[k].vac <= x.k[k].resVac * 1.001)}% | vac>=45% ${sh((x) => x.k[k].vac >= 0.4499)}% | occGap(city-bldg) pp ${summ(R.map((a) => mean(a.filter((x) => x.occGap).map((x) => (x.occGap[k] ?? NaN) * 100))), 2)}`);
  }
}

// ---------------------------------------------------------------- H. does supply answer?
if (sec("supply")) {
  console.log(`\n== H. SUPPLY: value of a built foot over its build cost (q = net rent / cap / hard cost psf, land excluded), and building ==`);
  const ndec = Math.floor(yrs / 10);
  for (const k of K) {
    const q = runs.map((r) => annual(r.rows.slice(0, minLen), (x) => (x.k[k].net / (x.k[k].cap / 100)) / x.k[k].bc));
    const st = runs.map((r) => annual(r.rows.slice(0, minLen), (x) => x.k[k].stock));
    const zeroYrs = runs.map((r, i) => { let n = 0; for (let y = 1; y < yrs; y++) if (st[i][y] <= st[i][y - 1] * 1.001) n++; return 100 * n / (yrs - 1); });
    const vac = runs.map((r) => annual(r.rows.slice(0, minLen), (x) => x.k[k].vac));
    // tight years: vacancy under 3% and real rent not rising: the market says "build" and nothing is built
    console.log(`  ${k.padEnd(12)} q by decade: ` + Array.from({ length: ndec }, (_, d) => `d${d + 1} ${f(mean(q.map((a) => dec(a, d))), 2)}`).join(" ") + ` | years with no net new stock ${summ(zeroYrs, 0)}% | log stock growth ${summ(st.map((a) => Math.log(a[yrs - 1] / a[0])), 3)} | years vac<2% ${summ(vac.map((a) => 100 * a.filter((v) => v < 0.02).length / a.length), 0)}%`);
  }
}

// ---------------------------------------------------------------- I. recessions and credit
if (sec("recessions")) {
  console.log(`\n== I. RECESSIONS: every 12-month rise in unemployment of >= 1.5 pp (one per 36 months), from the month it starts to 12 months later ==`);
  const ev = [];
  for (const r of runs) {
    const a = r.rows.slice(0, minLen);
    let last = -99;
    for (let i = 12; i < a.length - 12; i++) {
      if (a[i].unemp - a[i - 12].unemp >= 0.015 && i - last > 36) {
        last = i;
        const s0 = a[i - 12], s1 = a[i + 12];
        const capN = (x) => x.bank.atCap ? Object.values(x.bank.atCap).reduce((p, [c]) => p + c, 0) / Math.max(1, Object.values(x.bank.atCap).reduce((p, [, n]) => p + n, 0)) : NaN;
        const lp = a.slice(0, i - 11).reverse().find((x) => x.land), ln = a.slice(i, i + 24).find((x) => x.land && x.m > a[i].m + 6);
        const co = (x0, x1) => (x1.bank.coTot - x0.bank.coTot) / Math.max(1, x1.bank.book);
        ev.push({ du: (s1.unemp - s0.unemp) * 100, dci: s1.credit - s0.credit, dapp: s1.bank.app - s0.bank.app, dcap: capN(s1) - capN(s0), dsp: s1.bank.spread - s0.bank.spread,
          dcapOff: s1.k.office.cap - s0.k.office.cap, dcapMf: s1.k.multifamily.cap - s0.k.multifamily.cap, dland: lp && ln ? Math.log((ln.land.med / ln.cpi) / (lp.land.med / lp.cpi)) : NaN,
          coBefore: 100 * co(a[i - 12], a[i]), coAfter: 100 * co(a[i], s1), defs: (s1.cb?.defaults ?? 0) - (a[i].cb?.defaults ?? 0), defsBefore: (a[i].cb?.defaults ?? 0) - (s0.cb?.defaults ?? 0), drate: s1.rate - s0.rate });
      }
    }
  }
  const S = (k, d = 2) => summ(ev.map((x) => x[k]), d);
  console.log(`  ${ev.length} episodes across ${runs.length} seeds. Change over the 24 months around the start:`);
  console.log(`  unemployment ${S("du")} pp | policy rate ${S("drate")} pp | credit window ${S("dci", 3)} | desks' mean appetite ${S("dapp", 3)} | share of desks on the 1.15 cap ${S("dcap", 3)} | senior spread ${S("dsp")} pp`);
  console.log(`  office cap ${S("dcapOff")} pp | flats cap ${S("dcapMf")} pp | real median land (log) ${S("dland")} | charge-offs, % of book: the year before ${S("coBefore", 3)} -> the year after ${S("coAfter", 3)} | defaults: the year before ${S("defsBefore", 1)} -> after ${S("defs", 1)}`);
}
