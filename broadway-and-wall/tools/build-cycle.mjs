// THE BUILD-CYCLE REPORT (step 7, PR 7.02; COMPETITORS_REBUILD_PLAN.md step 7).
// Read only: it reads the rent-collapse outputs (tools/rent-collapse.mjs run)
// and reports how the town builds, against the real ranges in the step 7
// design (§2). Nothing here is an engine rule: no number below may become a
// gate on starts.
//
//   node tools/build-cycle.mjs report [files...]   (default: tools/out/rent-collapse/*.jsonl)
//   FROM=60 TO=300                                  the window in months (default: years 5-25, then 5-50)
//   OUT=tools/out/build-cycle.md
//
// From every rent-collapse row (any run): the share under construction by
// class, the months above 5% outside a shortage at the decision month, Little's
// law (pipeline over trailing net absorption against Census SOC build time),
// and office excess-vacancy years. From the `b` block rent-collapse writes
// since 7.02 (recordBuild below; older runs say "not recorded"): starts and
// completions, plans pending, the starts cycle, where starts come from (plans,
// teardowns, other), demolitions and building age, builders against the CBP
// cross-check, the largest owner, the realised record by kind of money,
// unfunded openings and looks a month.
import { readFileSync, readdirSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const K = ["office", "retail", "multifamily", "industrial"];

// ---------------------------------------------------------------- recording
/**
 * One month's build record for a rent-collapse row (the `b` block). Keeps the
 * previous month's plans and jobs to tell a start's path and a delivery.
 * Reads only. Usage: const rec = recordBuild(E); row.b = rec(g, parcels, bbls).
 */
export function recordBuild(E) {
  let prevPlans = new Set(), prevJobs = new Map(), prevDemo = null;
  const classOf = (j) => E.dominantOf(j.mix ?? E.devMix(j.use));
  const live = (r) => r.failedM === undefined && r.retiredM === undefined;
  return (g, P, bbls) => {
    const m = g.month, z = () => Object.fromEntries(K.map((k) => [k, 0]));
    const st = z(), done = z(), plans = z(), via = { plan: 0, tear: 0, other: 0 };
    const jobs = new Map();
    for (const j of g.cityJobs ?? []) {
      const k = classOf(j), key = `${j.bbl}|${j.startM}`;
      jobs.set(key, { sf: j.sf ?? 0, k, deliverM: j.deliverM });
      if (j.startM !== m) continue;
      if (K.includes(k)) st[k] += j.sf ?? 0;
      // the path: a plan decided before this month, a lot cleared this month (tickTeardowns' marker), or another start
      const cleared = g.built?.[j.bbl] && !(g.built[j.bbl].bldgArea > 0);
      via[prevPlans.has(j.bbl) ? "plan" : cleared ? "tear" : "other"] += j.sf ?? 0;
    }
    for (const [key, x] of prevJobs) if (!jobs.has(key) && x.deliverM <= m && K.includes(x.k)) done[x.k] += x.sf;
    for (const p of g.cityPlans ?? []) { const k = p.lead ?? E.dominantOf(E.devMix(p.use)); if (K.includes(k)) plans[k] += p.sf ?? 0; }
    const demo = (g.demolished ?? 0) - (prevDemo ?? (g.demolished ?? 0));
    prevPlans = new Set((g.cityPlans ?? []).map((p) => p.bbl)); prevJobs = jobs; prevDemo = g.demolished ?? 0;
    const rivals = g.rivals ?? [];
    const builders = rivals.filter((r) => r.builderProf);
    const street = rivals.filter(live).reduce((a, r) => a + Math.max(0, r.aum ?? 0), 0);
    const top = rivals.filter(live).reduce((a, r) => Math.max(a, Math.max(0, r.aum ?? 0)), 0);
    // deeds realised this month by the firms that build (mind.build != none), by kind of money: how many, how many
    // lost to a lender, and the deal investors' multiple on a syndicated one (rivals.ts noteRealised: an own-money sale carries none)
    const mult = {};
    for (const r of rivals) {
      const mind = E.mindOf(g, r);
      if (mind.build === "none") continue;
      for (const x of r.realised ?? []) {
        if (x.m !== m) continue;
        const o = (mult[mind.capital] ??= { n: 0, lost: 0, lp: [] });
        o.n++;
        if (x.mult === 0) o.lost++;
        if (x.lp && Number.isFinite(x.mult)) o.lp.push(x.mult);
      }
    }
    const nb = builders.filter(live).length;
    const b = {
      st, done, plans, nPlans: (g.cityPlans ?? []).length, via, demo,
      bld: nb, bIn: builders.filter((r) => r.bornM === m).length, bOut: builders.filter((r) => (r.failedM ?? r.retiredM) === m).length,
      // today's looks: one a living builder firm, one by the region's trade when none is left (dev.ts tickCityGrowth)
      looks: g.builderFirms ? Math.max(1, nb) : Math.max(1, (g.builders ?? []).filter((x) => x.failedM === undefined).length),
      open: (g.builderOpenings ?? []).length,
      top: street > 0 ? +(top / street).toFixed(4) : null,
      mult,
    };
    // once a year: built lots and their mean age (the deed's year built against the calendar)
    if (m % 12 === 0 && P && bbls) {
      const yr = E.START_YEAR + Math.floor(m / 12);
      let n = 0, age = 0;
      for (const bbl of bbls) {
        const rec = E.resolveRec(P, g, bbl);
        if (!rec || rec.class === "land" || !(rec.bldgArea > 0) || !(rec.yearBuilt > 1600)) continue;
        n++; age += yr - rec.yearBuilt;
      }
      b.lots = n; b.age = n ? +(age / n).toFixed(2) : null;
    }
    return b;
  };
}

// ---------------------------------------------------------------- the report
/** Census SOC: about 17 months from start to completion for 5+ unit buildings (NAHB's reading of the Survey of Construction) [S]. */
const T_BUILD_Y = 17 / 12;
/** Today's lead from decision to start, by class (dev.ts PLAN_LEAD_M, read from the engine): the decision month is the month less this. */
let LEAD;
/** Long-run US office availability, the CBRE / CoStar national series (market.ts OPENING_VAC, read from the engine) [S]: a year above it is an excess-vacancy year. */
let OFFICE_NATURAL;
/** Builders per 100k people by tier: CBP 2023 NAICS 236116 + 236220 with 20+ employees, interpolated in ln(population) (step 7 design §2) [S]. */
const CBP_PER_100K = { hamlet: 0.1, town: 0.3, city: 0.8, metro: 4.4, giant: 10.6 };

const q = (a, p) => { const b = a.filter(Number.isFinite).sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(p * b.length))] : NaN; };
const mean = (a) => { const b = a.filter(Number.isFinite); return b.length ? b.reduce((s, v) => s + v, 0) / b.length : NaN; };
const pc = (x, d = 1) => Number.isFinite(x) ? (100 * x).toFixed(d) + "%" : "—";
const f2 = (x) => Number.isFinite(x) ? x.toFixed(2) : "—";
const sum = (a) => a.reduce((s, v) => s + v, 0);

function load(file) {
  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const head = lines.find((r) => r.head) ?? {};
  return { head, rows: lines.filter((r) => !r.head), tag: basename(file, ".jsonl") };
}

/** Correlation of two equal-length series. */
function corr(a, b) {
  const n = a.length; if (n < 3) return NaN;
  const ma = mean(a), mb = mean(b);
  let sab = 0, saa = 0, sbb = 0;
  for (let i = 0; i < n; i++) { sab += (a[i] - ma) * (b[i] - mb); saa += (a[i] - ma) ** 2; sbb += (b[i] - mb) ** 2; }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : NaN;
}

function townReport(t, from, to) {
  const byM = new Map(t.rows.map((r) => [r.m, r]));
  const win = t.rows.filter((r) => r.m >= from && r.m <= to);
  const hasB = win.some((r) => r.b);
  const out = { tag: t.tag, size: t.head.size, months: win.length, hasB, k: {} };
  for (const k of K) {
    const o = (out.k[k] = {});
    const share = win.map((r) => r.k[k].pipe / Math.max(1, r.k[k].stock));
    o.mean = mean(share); o.p50 = q(share, 0.5); o.p75 = q(share, 0.75); o.p90 = q(share, 0.9);
    // above 5%, and whether the decision month was a shortage: vacancy under its own trailing 10-year median and real rent up over 12 months
    let above = 0, notShort = 0;
    for (const r of win) {
      if (!(r.k[k].pipe / Math.max(1, r.k[k].stock) > 0.05)) continue;
      above++;
      const d = byM.get(r.m - LEAD[k]), d12 = byM.get(r.m - LEAD[k] - 12);
      if (!d || !d12) { notShort++; continue; }
      const vacs = []; for (let x = d.m - 119; x <= d.m; x++) { const y = byM.get(x); if (y) vacs.push(y.k[k].vac); }
      const real = (y) => (y.k[k].eff ?? y.k[k].ask) / (y.cpi || 1);
      const short = d.k[k].vac < q(vacs, 0.5) && real(d) > real(d12);
      if (!short) notShort++;
    }
    o.above = above / Math.max(1, win.length); o.aboveNotShort = above ? notShort / above : NaN;
    // Little's law: pipeline over trailing twelve-month net absorption of occupied space
    const yrs = [], absr = [];
    for (const r of win) {
      const p = byM.get(r.m - 12); if (!p) continue;
      const occ = r.k[k].stock * (1 - r.k[k].vac), occ0 = p.k[k].stock * (1 - p.k[k].vac), ab = occ - occ0;
      absr.push(ab / Math.max(1, occ0));
      if (ab > 0) yrs.push(r.k[k].pipe / ab);
    }
    o.absorb = mean(absr); o.pipeYears = q(yrs, 0.5); o.excessYears = o.pipeYears - T_BUILD_Y;
    if (!hasB) continue;
    const bw = win.filter((r) => r.b);
    const starts = bw.map((r) => r.b.st[k]), dones = bw.map((r) => r.b.done[k]);
    o.plansShare = mean(bw.map((r) => r.b.plans[k] / Math.max(1, r.k[k].stock)));
    o.startsYr = sum(starts) / Math.max(1, bw.length / 12) / Math.max(1, mean(bw.map((r) => r.k[k].stock)));
    // clustering: the busiest tenth of six-month bins' share of the starts (an even spread is 10%)
    const bins = []; for (let i = 0; i + 6 <= starts.length; i += 6) bins.push(sum(starts.slice(i, i + 6)));
    const sorted = [...bins].sort((a, b) => b - a), top = sorted.slice(0, Math.max(1, Math.round(bins.length / 10)));
    o.cluster6 = sum(bins) > 0 ? sum(top) / sum(bins) : NaN;
    // the lag at which starts best predict completions (three-month sums, lags 0-48)
    const s3 = (a) => a.map((_, i) => i >= 2 ? a[i] + a[i - 1] + a[i - 2] : NaN);
    const S3 = s3(starts), C3 = s3(dones);
    let bestLag = NaN, bestC = -Infinity;
    for (let lag = 0; lag <= 48; lag++) {
      const a = [], b = [];
      for (let i = 2; i + lag < S3.length; i++) { if (Number.isFinite(S3[i]) && Number.isFinite(C3[i + lag])) { a.push(S3[i]); b.push(C3[i + lag]); } }
      const c = corr(a, b);
      if (c > bestC) { bestC = c; bestLag = lag; }
    }
    o.lag = bestLag; o.lagCorr = bestC;
    // the starts cycle: trailing twelve-month starts, peak over trough, and the dominant period (autocorrelation peak, 2-25 years)
    const t12 = starts.map((_, i) => i >= 11 ? sum(starts.slice(i - 11, i + 1)) : NaN).filter(Number.isFinite);
    o.peakTrough = t12.length ? (Math.max(...t12) > 0 ? 1 - Math.min(...t12) / Math.max(...t12) : NaN) : NaN;
    const ann = []; for (let i = 0; i + 12 <= starts.length; i += 12) ann.push(sum(starts.slice(i, i + 12)));
    let per = NaN, pc0 = -Infinity;
    for (let L = 2; L <= Math.min(25, ann.length - 3); L++) { const c = corr(ann.slice(0, -L), ann.slice(L)); if (c > pc0) { pc0 = c; per = L; } }
    o.period = per;
    // after four or more quarters of falling occupied space, starts over the next 24 months against the year before
    const qocc = []; for (let i = 0; i + 3 <= bw.length; i += 3) qocc.push({ i, occ: bw[i + 2].k[k].stock * (1 - bw[i + 2].k[k].vac) });
    const falls = [];
    let run = 0;
    for (let j = 1; j < qocc.length; j++) {
      run = qocc[j].occ < qocc[j - 1].occ ? run + 1 : 0;
      if (run !== 4) continue;
      const at = qocc[j].i + 2, before = sum(starts.slice(Math.max(0, at - 11), at + 1));
      let lo = Infinity; for (let x = at + 1; x <= Math.min(starts.length - 1, at + 24); x++) if (x >= 11) lo = Math.min(lo, sum(starts.slice(x - 11, x + 1)));
      if (before > 0 && Number.isFinite(lo)) falls.push(1 - lo / before);
    }
    o.downturns = falls.length; o.downFell50 = falls.length ? falls.filter((x) => x >= 0.5).length / falls.length : NaN;
  }
  // office excess-vacancy years
  const years = new Map();
  for (const r of win) { const y = Math.floor((r.m - 1) / 12); (years.get(y) ?? years.set(y, []).get(y)).push(r.k.office.vac); }
  const full = [...years.values()].filter((a) => a.length === 12);
  out.officeExcess = full.length ? full.filter((a) => mean(a) > OFFICE_NATURAL).length / full.length : NaN;
  out.popYr = mean(win.map((r) => { const p = byM.get(r.m - 12); return p?.pop && r.pop ? r.pop / p.pop - 1 : NaN; }));
  if (hasB) {
    const bw = win.filter((r) => r.b);
    const via = { plan: 0, tear: 0, other: 0 };
    for (const r of bw) for (const x of Object.keys(via)) via[x] += r.b.via[x];
    const tot = sum(Object.values(via));
    out.via = Object.fromEntries(Object.entries(via).map(([x, v]) => [x, tot > 0 ? v / tot : NaN]));
    const aged = bw.filter((r) => r.b.lots);
    out.demoYr = mean(aged.map((r) => {
      const yr = bw.filter((x) => x.m > r.m - 12 && x.m <= r.m);
      return sum(yr.map((x) => x.b.demo)) / r.b.lots;
    }));
    out.age = aged.map((r) => [r.m, r.b.age]);
    out.builders = mean(bw.map((r) => r.b.bld));
    out.buildersPer100k = mean(bw.map((r) => (r.pop > 0 ? r.b.bld / (r.pop / 1e5) : NaN)));
    out.cbp = CBP_PER_100K[t.head.size];
    out.entriesYr = sum(bw.map((r) => r.b.bIn)) / Math.max(1, bw.length / 12) / Math.max(1, out.builders);
    out.exitsYr = sum(bw.map((r) => r.b.bOut)) / Math.max(1, bw.length / 12) / Math.max(1, out.builders);
    out.top = [q(bw.map((r) => r.b.top), 0.5), Math.max(...bw.map((r) => r.b.top ?? 0))];
    out.mult = {};
    for (const r of bw) for (const [cap, x] of Object.entries(r.b.mult ?? {})) {
      const o = (out.mult[cap] ??= { n: 0, lost: 0, lp: [] });
      o.n += x.n; o.lost += x.lost; o.lp.push(...x.lp);
    }
    out.open = [mean(bw.map((r) => r.b.open)), q(bw.map((r) => r.b.open), 0.9)];
    out.looks = mean(bw.map((r) => r.b.looks));
  }
  return out;
}

function render(reps, from, to) {
  const L = [];
  const yr = (m) => (m / 12).toFixed(0);
  L.push(`## Years ${yr(from)}-${yr(to)} (months ${from}-${to})`, "");
  L.push("### Flats under construction ÷ stock, and Little's law (design §1.1)", "",
    `Pipeline ÷ trailing 12-month net absorption of occupied flats, median years, against Census SOC's ${T_BUILD_Y.toFixed(2)} years start to completion; excess = the difference. Done-when: median 2-5%, p90 at most about 8%, months above 5% not in a shortage at the decision month (month − ${LEAD.multifamily}) at most 25% of them.`, "",
    "| town | mean | p50 | p75 | p90 | months above 5% | of those, not a shortage | net absorption %/yr | pipeline ÷ absorption, years | excess years | population %/yr |", "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of reps) { const o = r.k.multifamily; L.push(`| ${r.tag} | ${pc(o.mean)} | ${pc(o.p50)} | ${pc(o.p75)} | ${pc(o.p90)} | ${pc(o.above, 0)} | ${pc(o.aboveNotShort, 0)} | ${f2(100 * o.absorb)} | ${f2(o.pipeYears)} | ${f2(o.excessYears)} | ${f2(100 * r.popYr)} |`); }
  L.push("", "### Under construction ÷ stock by class, p50 / p75 / p90", "", "| town | office | retail | flats | industrial |", "|---|---|---|---|---|");
  for (const r of reps) L.push(`| ${r.tag} | ${K.map((k) => `${pc(r.k[k].p50)} / ${pc(r.k[k].p75)} / ${pc(r.k[k].p90)}`).join(" | ")} |`);
  L.push("", `### Office excess-vacancy years (yearly mean above the ${pc(OFFICE_NATURAL)} long-run US availability), against about 40-50% for US office since 1985 (dev.ts's yardstick)`, "",
    "| town | share of years |", "|---|---|");
  for (const r of reps) L.push(`| ${r.tag} | ${pc(r.officeExcess, 0)} |`);
  const withB = reps.filter((r) => r.hasB);
  if (!withB.length) { L.push("", "_The rest of the report needs the build record (`b`), which rent-collapse runs write from PR 7.02 on; these runs predate it._", ""); return L; }
  if (withB.length < reps.length) L.push("", `_Build record present in ${withB.map((r) => r.tag).join(", ")} only._`);
  L.push("", "### The starts cycle by class (flats first): plans pending ÷ stock, starts a year ÷ stock, clustering, lag, cycle, downturns", "",
    "Done-when: the lag of peak correlation 15-34 months; after 4+ quarters of falling demand starts fall at least 50% within 24 months. HOUST5F: 5+ starts fell about 65-70% (1973-76, 2008-10), peaks 10-20 years apart. Clustering: the busiest tenth of six-month bins' share of starts (an even spread is 10%).", "",
    "| town · class | plans ÷ stock | starts ÷ stock a year | clustering | lag, months (corr) | peak-to-trough fall | dominant period, years | downturns (share where starts fell 50%+) |", "|---|---|---|---|---|---|---|---|");
  for (const r of withB) for (const k of ["multifamily", "office", "retail", "industrial"]) {
    const o = r.k[k];
    L.push(`| ${r.tag} · ${k} | ${pc(o.plansShare, 2)} | ${pc(o.startsYr, 2)} | ${pc(o.cluster6, 0)} | ${Number.isFinite(o.lag) ? o.lag : "—"} (${f2(o.lagCorr)}) | ${pc(o.peakTrough, 0)} | ${Number.isFinite(o.period) ? o.period : "—"} | ${o.downturns} (${pc(o.downFell50, 0)}) |`);
  }
  L.push("", "### Where the floor area started came from, the stock's turnover, the trade", "",
    "Plans: a site decided before the month it started (developerLook's committed plans). Teardowns: a lot cleared the month it started (tickTeardowns). Other: the opening, firms' own land, trade-area centres, rebuilds. dev.ts's comment says teardowns are 96% of all floor area. Demolitions: about 0.5% of buildings a year (dev.ts's anchor). CBP: builders per 100k people for the town's tier.", "",
    "| town | plans | teardowns | other | demolitions ÷ buildings a year | mean building age (first → last) | builders (per 100k; CBP) | entries / exits a year | largest owner (p50 / max) | unfunded openings a month (mean / p90) | looks a month |", "|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of withB) {
    const a = r.age.filter(([, v]) => Number.isFinite(v));
    L.push(`| ${r.tag} | ${pc(r.via.plan, 0)} | ${pc(r.via.tear, 0)} | ${pc(r.via.other, 0)} | ${pc(r.demoYr, 2)} | ${a.length ? `${a[0][1].toFixed(1)} → ${a[a.length - 1][1].toFixed(1)}` : "—"} | ${f2(r.builders)} (${f2(r.buildersPer100k)}; ${r.cbp ?? "—"}) | ${pc(r.entriesYr, 0)} / ${pc(r.exitsYr, 0)} | ${pc(r.top[0], 0)} / ${pc(r.top[1], 0)} | ${f2(r.open[0])} / ${f2(r.open[1])} | ${f2(r.looks)} |`);
  }
  L.push("", "### The realised record by kind of money (firms that build; every deed that left their books, not only their developments)", "",
    "rivals.ts noteRealised: an own-money sale records no multiple; a syndicated deed records its deal investors' multiple; a deed lost to its lender records 0.", "",
    "| town · kind of money | deeds | lost to a lender | syndicated: investors' multiple p10 / median / p90 (deeds) |", "|---|---|---|---|");
  for (const r of withB) for (const [cap, o] of Object.entries(r.mult).sort((x, y) => y[1].n - x[1].n))
    L.push(`| ${r.tag} · ${cap} | ${o.n} | ${pc(o.lost / Math.max(1, o.n), 0)} | ${f2(q(o.lp, 0.1))} / ${f2(q(o.lp, 0.5))} / ${f2(q(o.lp, 0.9))} (${o.lp.length}) |`);
  L.push("");
  return L;
}

const HERE = dirname(fileURLToPath(import.meta.url));
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [mode, ...files] = process.argv.slice(2);
  if (mode !== "report") { console.error("usage: node tools/build-cycle.mjs report [files...]"); process.exit(2); }
  const dir = join(HERE, "out", "rent-collapse");
  const list = files.length ? files : existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".jsonl")).map((f) => join(dir, f)) : [];
  if (!list.length) { console.error("no rent-collapse outputs: run node tools/rent-collapse.mjs run <i> [size] first"); process.exit(1); }
  const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(HERE, "..", "test", ".engine.mjs"));
  LEAD = E.PLAN_LEAD_M; OFFICE_NATURAL = E.OPENING_VAC.office;
  const towns = list.map(load);
  const windows = process.env.FROM ? [[Number(process.env.FROM), Number(process.env.TO ?? 600)]] : [[60, 300], [60, 600]];
  const L = [`# Build cycle (${towns.map((t) => t.tag).join(", ")})`, ""];
  for (const [from, to] of windows) L.push(...render(towns.map((t) => townReport(t, from, to)), from, to));
  const md = L.join("\n") + "\n";
  const OUT = process.env.OUT ?? join(HERE, "out", "build-cycle.md");
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, md);
  console.log(md);
}
