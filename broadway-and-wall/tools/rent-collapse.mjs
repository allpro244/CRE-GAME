// RENT COLLAPSE PROBE (RENT_COLLAPSE_HANDOFF.md).
//
// Fifty years with nobody playing, one city per run, and every month for each
// class: the asking and effective rent indices, the city's vacancy, the cap
// rate, the stock, and the rents actually SIGNED that month (new leases and
// renewals apart), next to the rate, the phase, employment and the renters.
// The index and the signed rents can disagree; if they do that is a finding.
//
//   node tools/rent-collapse.mjs run  <runIndex> [size] [months]   → writes tools/out/rent-collapse/<tag>.jsonl
//   node tools/rent-collapse.mjs report [files...]                 → tables + every drop
//
// A run resurrects on game over (CLAUDE.md "frozen world"). Each run uses a
// different town (CITY_SEEDS=1) and a different market seed. The town opens as
// the game opens it, with the map's size passed (test/city.mjs appWhere);
// WHERE=0 runs the old harness path, to set beside runs made before 2026-12-03.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, appendFileSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import { recordBuild } from "./build-cycle.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const OUT = join(HERE, "out", "rent-collapse");
const K = ["office", "retail", "multifamily", "industrial"];
const r4 = (x) => (Number.isFinite(x) ? +x.toFixed(4) : null);

const [mode, ...rest] = process.argv.slice(2);

if (mode === "run") {
  const ri = Number(rest[0] ?? 0);
  const size = rest[1] ?? "city";
  const months = Number(rest[2] ?? 600);
  process.env.CITY_SEEDS = "1";
  process.env.BW_SIZE = size;
  // ENGINE=path runs another bundle (a before/after pair built from two trees)
  const E = await import(process.env.ENGINE ? join(process.cwd(), process.env.ENGINE) : join(ROOT, "test", ".engine.mjs"));
  const { loadCity, appWhere } = await import(join(ROOT, "test", "city.mjs"));
  const c = loadCity(ri, E.normalizeParcels);
  const tag = process.env.TAG ? `${process.env.TAG}-${size}-${ri}` : `${size}-${ri}`;
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `${tag}.jsonl`);
  writeFileSync(file, JSON.stringify({ head: true, size, ri, citySeed: c.seed, lots: c.bbls.length, where: !!appWhere(c) }) + "\n");
  let g = E.firstListings(E.newGame((ri + 1) * 7919, c.parcels, undefined, undefined, appWhere(c)), c.parcels, c.bbls);
  let resurrections = 0;
  // the build record (starts, plans, deliveries, demolitions, the trade) that tools/build-cycle.mjs reports
  const build = recordBuild(E);
  const t0 = Date.now();
  for (let i = 0; i < months; i++) {
    if (g.gameOver) { g = { ...g, gameOver: null, cash: 6e6 }; resurrections++; }
    g = E.advanceQuarter(g, c.parcels, c.bbls, c.adjacency);
    const e = g.econ, m = g.month;
    const row = { m, i, rate: r4(e.indexRate), phase: e.phase, emp: r4(e.employIdx), pop: e.population ?? null,
      cpi: r4(e.cpi), cost: r4(e.costIdx), wage: r4(e.wageIdx),
      renters: e.eco?.renters ?? null, hh: e.eco?.households ?? null, islandWant: e.eco?.islandWant ?? null, unemp: r4(e.eco?.unemp),
      firms: (g.rivals ?? []).length, res: resurrections,
      // the mainland's going rent a month (island budgets are anchored to it) and the island renters' income over the town's
      mainRent: r4(g.households?.mainRent), renterInc: r4(g.households?.renterInc), k: {} };
    for (const k of K) {
      const o = { ask: r4(e.rentIdx?.[k]), eff: r4(e.effRentIdx?.[k]), vac: r4(e.cityVac?.[k]), cap: r4(e.capRate?.[k]),
        stock: Math.round(e.stock?.[k] ?? 0), conc: r4(e.concIdx?.[k]), pkg: r4(e.postedPkg?.[k]),
        // what the Economy page shows as "Effective (landlord's net)": effective less the opex and tax the landlord pays
        // the cap read's evidence: the deals alone, how many, the window, buyers' debt cost (propmarket.ts tickCapRead)
        capRaw: r4(e.capRead?.[k]?.raw), capN: e.capRead?.[k]?.n ?? null, capWin: e.capRead?.[k]?.win ?? null, capDebt: r4(e.capRead?.[k]?.debt), capTrades: e.capRead?.[k]?.trades ?? null,
        // what a builder reads: the feet under way, the demand trend it extrapolates (a share a month), the vacancy it forecasts at delivery
        pipe: Math.round(e.pipeline?.[k] ?? 0), trend: e.classDrvTrend?.[k] !== undefined ? +e.classDrvTrend[k].toFixed(5) : null,
        fwd: E.forwardVacancy ? r4(E.forwardVacancy(e, k)) : null,
        net: r4(E.netEquivalentRent(e, k, e.effRentIdx?.[k] ?? e.rentIdx?.[k])), opex: r4(E.classExpensePsf(e, k, e.effRentIdx?.[k] ?? e.rentIdx?.[k]).total) };
      // what was SIGNED this month
      if (k === "multifamily") {
        const d = (e.deals?.[k] ?? []).filter((x) => x.m === m);
        const agg = (arr) => { const w = arr.reduce((a, x) => a + x.sf, 0); return w > 0 ? { n: arr.length, sf: Math.round(w), rel: r4(arr.reduce((a, x) => a + Math.exp(x.c) * x.sf, 0) / w) } : null; };
        o.sNew = agg(d.filter((x) => !x.r)); o.sRen = agg(d.filter((x) => x.r));
      } else {
        const d = (e.comps?.[k] ?? []).filter((x) => x.m === m);
        const agg = (arr) => { const w = arr.reduce((a, x) => a + x.sf, 0); return w > 0 ? { n: arr.length, sf: Math.round(w), f: r4(arr.reduce((a, x) => a + x.f * x.sf, 0) / w), e: r4(arr.reduce((a, x) => a + x.e * x.sf, 0) / w) } : null; };
        o.sNew = agg(d.filter((x) => !x.r)); o.sRen = agg(d.filter((x) => x.r));
      }
      row.k[k] = o;
    }
    row.b = build(g, c.parcels, c.bbls);
    appendFileSync(file, JSON.stringify(row) + "\n");
    if (i % 60 === 59) console.error(`${tag} y${(i + 1) / 12} ${((Date.now() - t0) / 1000 / (i + 1)).toFixed(2)}s/mo pop ${e.population} mf ${e.rentIdx.multifamily.toFixed(2)} vac ${(e.cityVac.multifamily * 100).toFixed(1)}%`);
  }
  console.error(`${tag} done ${((Date.now() - t0) / 60000).toFixed(1)} min`);
} else if (mode === "compare") {
  // compare <tagA|base> <tagB> [runs...]: each run's numbers over the months both have
  const [ta, tb, ...runs] = rest;
  const name = (t, r) => join(OUT, `${t === "base" ? "" : t + "-"}${r}.jsonl`);
  const list = runs.length ? runs : ["city-4", "metro-0", "metro-1", "metro-2", "giant-3"];
  console.log(`| run | yrs | class | ${ta}: cap range | ${tb}: cap range | ${ta}: worst 3-yr real fall | ${tb}: worst 3-yr real fall | ${ta}: real rent, end/start | ${tb}: real rent, end/start |`);
  console.log("|---|---|---|---|---|---|---|---|---|");
  for (const r of list) {
    let A, B;
    try { A = readFileSync(name(ta, r), "utf8").trim().split("\n").slice(1).map((l) => JSON.parse(l)); B = readFileSync(name(tb, r), "utf8").trim().split("\n").slice(1).map((l) => JSON.parse(l)); } catch { continue; }
    const n = Math.min(A.length, B.length);
    if (n < 24) continue;
    for (const k of K) {
      const st = (rows) => {
        rows = rows.slice(0, n);
        const real = rows.map((x) => x.k[k].ask / (x.cpi / rows[0].cpi));
        let worst = 0;
        for (let i = 0; i < n; i++) for (let j = Math.max(0, i - 36); j < i; j++) worst = Math.max(worst, 1 - real[i] / real[j]);
        const c = rows.map((x) => x.k[k].cap);
        return { cap: `${Math.min(...c).toFixed(1)}-${Math.max(...c).toFixed(1)}%`, worst: `-${(worst * 100).toFixed(0)}%`, end: (real[n - 1] / real[0]).toFixed(2) };
      };
      const x = st(A), y = st(B);
      console.log(`| ${r} | ${(n / 12).toFixed(0)} | ${k} | ${x.cap} | ${y.cap} | ${x.worst} | ${y.worst} | ${x.end} | ${y.end} |`);
    }
  }
} else if (mode === "report") {
  const files = rest.length ? rest : readdirSync(OUT).filter((f) => f.endsWith(".jsonl")).map((f) => join(OUT, f));
  for (const f of files) report(f);
} else {
  console.error("usage: rent-collapse.mjs run <runIndex> [size] [months] | report [files] | compare <tagA|base> <tagB> [runs]");
  process.exit(1);
}

function report(file) {
  const lines = readFileSync(file, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  const head = lines[0], rows = lines.slice(1);
  if (!rows.length) return;
  console.log(`\n=== ${file.split("/").pop()} · city seed ${head.citySeed} · ${head.lots} lots · ${rows.length} months ===`);
  const cpi0 = rows[0].cpi || 1;
  const yr = (y) => rows.slice(y * 12, y * 12 + 12);
  const years = Math.floor(rows.length / 12);
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
  const yearAgg = [];
  for (let y = 0; y < years; y++) {
    const ys = yr(y), last = ys[ys.length - 1];
    const a = { y: y + 1, pop: last.pop, rate: mean(ys.map((r) => r.rate)), emp: last.emp, cpi: last.cpi / cpi0, renters: last.renters, firms: last.firms, k: {} };
    for (const k of K) {
      const sig = (sel) => { let w = 0, f = 0, e = 0; for (const r of ys) { const s = r.k[k][sel]; if (s) { w += s.sf; f += (s.f ?? s.rel) * s.sf; e += (s.e ?? s.rel) * s.sf; } } return w > 0 ? { f: f / w, e: e / w, sf: w } : null; };
      a.k[k] = { ask: last.k[k].ask, eff: last.k[k].eff, real: last.k[k].ask / (last.cpi / cpi0), vac: mean(ys.map((r) => r.k[k].vac)), cap: last.k[k].cap, stock: last.k[k].stock, sNew: sig("sNew"), sRen: sig("sRen") };
    }
    yearAgg.push(a);
  }
  console.log(`  yr   pop     rate  emp   cpi  renters firms`);
  for (const a of yearAgg) if (a.y % 5 === 0 || a.y === 1) console.log(`  ${String(a.y).padStart(2)} ${String(Math.round((a.pop ?? 0) / 1000)).padStart(5)}k  ${a.rate?.toFixed(1).padStart(4)}  ${a.emp?.toFixed(2)}  ${a.cpi.toFixed(2)}  ${String(Math.round(a.renters ?? 0)).padStart(7)} ${a.firms}`);
  for (const k of K) {
    console.log(`  ${k}: yr  ask   eff   real  vac%  cap%  stock(Msf)  signedNew f/e (MF: rel)  signedRen`);
    for (const a of yearAgg) {
      if (!(a.y % 5 === 0 || a.y === 1)) continue;
      const o = a.k[k];
      const s = (x) => (x ? (k === "multifamily" ? x.f.toFixed(2) : `${x.f.toFixed(1)}/${x.e.toFixed(1)}`) : "  -  ");
      console.log(`    ${String(a.y).padStart(2)} ${o.ask.toFixed(1).padStart(5)} ${o.eff.toFixed(1).padStart(5)} ${o.real.toFixed(1).padStart(5)} ${(o.vac * 100).toFixed(1).padStart(5)} ${o.cap.toFixed(2).padStart(5)} ${(o.stock / 1e6).toFixed(2).padStart(7)}   ${s(o.sNew).padStart(11)}  ${s(o.sRen).padStart(11)}`);
    }
  }
  // DROPS: real rent down >25% inside 36 months, or effective < half asking
  console.log("  DROPS (real asking down >25% within 36 mo, or eff < 0.5 ask):");
  let nd = 0;
  for (const k of K) {
    let lastHit = -999;
    for (let i = 1; i < rows.length; i++) {
      const realAt = (j) => rows[j].k[k].ask / ((rows[j].cpi || cpi0) / cpi0);
      let peakJ = Math.max(0, i - 36); for (let j = peakJ; j < i; j++) if (realAt(j) > realAt(peakJ)) peakJ = j;
      const fall = 1 - realAt(i) / realAt(peakJ);
      const effHalf = rows[i].k[k].eff < 0.5 * rows[i].k[k].ask;
      if ((fall > 0.25 || effHalf) && i - lastHit > 36) {
        // walk on to the trough of this fall
        while (i + 1 < rows.length && realAt(i + 1) <= realAt(i)) i++;
        const fallT = 1 - realAt(i) / realAt(peakJ);
        lastHit = i; nd++;
        const p = rows[peakJ], r = rows[i];
        const pre = rows.slice(Math.max(0, i - 24), i + 1);
        console.log(`    ${k} y${(i / 12).toFixed(1)}: real ask ${realAt(peakJ).toFixed(1)}→${realAt(i).toFixed(1)} (-${(fallT * 100).toFixed(0)}%) from y${(peakJ / 12).toFixed(1)}; vac ${(p.k[k].vac * 100).toFixed(1)}→${(r.k[k].vac * 100).toFixed(1)}%; stock ${(p.k[k].stock / 1e6).toFixed(2)}→${(r.k[k].stock / 1e6).toFixed(2)}M; emp ${p.emp}→${r.emp}; rate ${pre[0].rate}→${r.rate}; cap ${p.k[k].cap}→${r.k[k].cap}; eff/ask ${(r.k[k].eff / r.k[k].ask).toFixed(2)}; renters ${Math.round(p.renters)}→${Math.round(r.renters)}; nominal ${p.k[k].ask}→${r.k[k].ask}${effHalf ? " [EFF<HALF]" : ""}`);
      }
    }
  }
  if (!nd) console.log("    none");
}
