// DEEP PLAYTEST 1 — THE ECONOMY (PLAYTEST_ECONOMY.md).
//
// One city, one market seed, N months, nobody playing (ARM=none) or a passive
// player (ARM=passive: buys the cheapest stabilised listing for cash in month 1
// and holds it). Every month it writes one row: the macro (rate, phase, jobs,
// wages, prices, credit), per class (asking / effective rent, vacancy, cap,
// stock, pipeline, build cost, the rents SIGNED that month), the banks (book,
// capital, delinquency, charge-offs, appetite, senior spread, failures), the
// town's credit book (loans, defaults), the firms' leverage, and the rails the
// baseline counts. Every January it adds the land distribution, builder
// residual vs ask, and the occupancy identity (city vacancy vs the buildings).
//
//   SEED=550991 MONTHS=600 ARM=none node tools/playtest/econ-run.mjs  → tools/out/playtest/<arm>-<seed>.jsonl
//   node tools/playtest/econ-batch.mjs   runs many seeds in parallel
//
// Resurrects on game over (CLAUDE.md "frozen world") and counts it.
import { mkdirSync, writeFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const E = await import(pathToFileURL(process.env.ENGINE ?? join(ROOT, "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);

const SEED = Number(process.env.SEED ?? 550991);
const MONTHS = Number(process.env.MONTHS ?? 600);
const ARM = process.env.ARM ?? "none";
const OUT = process.env.OUTDIR ?? join(ROOT, "tools", "out", "playtest");
const K = ["office", "retail", "multifamily", "industrial"];
const r4 = (x) => (Number.isFinite(x) ? +x.toFixed(4) : null);
const pct = (a, p) => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };

const built = makeCity("somewhere", 1, {});
E.normalizeParcels(built.parcels);
const parcels = built.parcels, adjacency = built.adjacency, bbls = Object.keys(parcels);
let g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere({ size: built.size, parcels, adjacency, bbls })), parcels, bbls);

mkdirSync(OUT, { recursive: true });
const file = join(OUT, `${ARM}-${SEED}.jsonl`);
writeFileSync(file, JSON.stringify({ head: true, seed: SEED, arm: ARM, months: MONTHS, lots: bbls.length }) + "\n");

let res = 0, bought = null;
const t0 = Date.now();
const prevComp = { n: 0 };
for (let i = 0; i < MONTHS; i++) {
  if (ARM === "passive" && !bought && i >= 1) {
    // the cheapest listed building the player can pay cash for: a passive holder
    const ls = (g.listings ?? []).filter((l) => l.ask > 0 && l.ask < g.cash * 0.9 && (E.resolveRec(parcels, g, l.bbl)?.bldgArea ?? 0) > 0).sort((a, b) => a.ask - b.ask);
    for (const l of ls.slice(0, 5)) {
      const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
      if (!b.err && b.s.holdings?.[l.bbl]) { g = b.s; bought = l.bbl; break; }
      if (!b.err) g = b.s;
    }
  }
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
  if (g.gameOver) { g = { ...g, gameOver: null, cash: Math.max(g.cash, 6e6) }; res++; }
  const e = g.econ, m = g.month;
  const lend = (g.lenders ?? []);
  const live = lend.filter((l) => l.failedM === undefined);
  let w = 0, sp = 0;
  if (E.liveSpread) for (const l of live) {
    const px = e.deskPx?.[l.name]; if (!px) continue;
    const p = E.PRODUCTS.find((x) => x.lender === l.name && E.lossClassOf(x) === "income" && !x.floating);
    if (!p) continue;
    const s = E.liveSpread(px, "income");
    if (!Number.isFinite(s)) continue;
    w += Math.max(1, l.book); sp += Math.max(1, l.book) * s;
  }
  const rv = g.rivals ?? [];
  const row = {
    m, i, res, rate: r4(e.indexRate), phase: e.phase, emp: r4(e.employIdx), jobs: e.jobs ?? null, pop: e.population ?? null,
    unemp: r4(e.unemployment ?? e.eco?.unemp), wage: r4(e.wageIdx), cpi: r4(e.cpi), cost: r4(e.costIdx), out: r4(e.outputIdx),
    credit: r4(e.creditIdx), landIdx: r4(e.landIdx),
    renters: g.households?.renters ?? e.eco?.renters ?? null, renterInc: r4(g.households?.renterInc), mainRent: r4(g.households?.mainRent),
    bank: {
      n: live.length, failed: lend.length - live.length,
      book: Math.round(lend.reduce((a, l) => a + Math.max(0, l.book ?? 0), 0)),
      cap: Math.round(lend.reduce((a, l) => a + (l.capital ?? 0), 0)),
      delinq: Math.round(lend.reduce((a, l) => a + (l.delinquent ?? 0), 0)),
      coYr: Math.round(lend.reduce((a, l) => a + (l.chargeOffsYr ?? 0), 0)),
      coTot: Math.round(lend.reduce((a, l) => a + (l.chargeOffsTotal ?? 0), 0)),
      app: r4(live.length ? live.reduce((a, l) => a + (l.appetite ?? 0), 0) / live.length : NaN),
      // desks resting on the 1.15 appetite cap (lenders.ts), by kind: "bank:2/3"
      atCap: Object.fromEntries([...new Set(live.map((l) => l.kind))].map((k) => [k, [live.filter((l) => l.kind === k && l.appetite >= 1.1499).length, live.filter((l) => l.kind === k).length]])),
      spread: r4(w > 0 ? sp / w : NaN),
    },
    cb: g.creditBook ? { ...g.creditBook } : null,
    fcl: (g.bankFcls ?? []).length, auc: g.auction?.m === m ? g.auction.lots.length : null,
    firms: rv.length, fDebt: Math.round(rv.reduce((a, r) => a + (r.debt ?? 0), 0)), fAum: Math.round(rv.reduce((a, r) => a + (r.aum ?? 0), 0)),
    fCash: Math.round(rv.reduce((a, r) => a + (r.cash ?? 0), 0)),
    listings: (g.listings ?? []).length, distress: (g.listings ?? []).filter((l) => l.distress).length,
    pCash: Math.round(g.cash), pHold: Object.keys(g.holdings ?? {}).length,
    k: {},
  };
  for (const k of K) {
    const o = {
      ask: r4(e.rentIdx?.[k]), eff: r4(e.effRentIdx?.[k]), vac: r4(e.cityVac?.[k]), cap: r4(e.capRate?.[k]),
      stock: Math.round(e.stock?.[k] ?? 0), pipe: Math.round(e.pipeline?.[k] ?? 0), starts: r4(e.starts?.[k]),
      bc: r4(E.classBuildCostPsf(e, k)), resVac: r4(E.residenceVac(e, k)),
      capRaw: r4(e.capRead?.[k]?.raw), capN: e.capRead?.[k]?.n ?? null, capDebt: r4(e.capRead?.[k]?.debt),
      net: r4(E.netEquivalentRent(e, k, e.effRentIdx?.[k] ?? e.rentIdx?.[k])),
      fwd: E.forwardVacancy ? r4(E.forwardVacancy(e, k)) : null,
    };
    if (k === "multifamily") {
      const d = (e.deals?.[k] ?? []).filter((x) => x.m === m);
      const agg = (arr) => { const W = arr.reduce((a, x) => a + x.sf, 0); return W > 0 ? { n: arr.length, sf: Math.round(W), rel: r4(arr.reduce((a, x) => a + Math.exp(x.c) * x.sf, 0) / W) } : null; };
      o.sNew = agg(d.filter((x) => !x.r)); o.sRen = agg(d.filter((x) => x.r));
    } else {
      const d = (e.comps?.[k] ?? []).filter((x) => x.m === m);
      const agg = (arr) => { const W = arr.reduce((a, x) => a + x.sf, 0); return W > 0 ? { n: arr.length, sf: Math.round(W), f: r4(arr.reduce((a, x) => a + x.f * x.sf, 0) / W), e: r4(arr.reduce((a, x) => a + x.e * x.sf, 0) / W) } : null; };
      o.sNew = agg(d.filter((x) => !x.r)); o.sRen = agg(d.filter((x) => x.r));
    }
    row.k[k] = o;
  }
  // land trades this month (the tape): what land actually changed hands at
  const tape = (g.landTape ?? []).filter((t) => t.m === m);
  row.tape = tape.length ? tape.map((t) => ({ L: r4(t.L), w: r4(t.w), kind: t.kind, x: t.x })) : null;
  // every January: the land distribution, builder residual vs ask, the occupancy identity
  if (m % 12 === 0) {
    const psf = [], res2 = [];
    let ok = 0, n = 0;
    const acc = {};
    for (const b of bbls) {
      const r = E.resolveRec(parcels, g, b);
      if (!r?.lotArea) { psf.push(NaN); continue; }
      const v = E.landValue(r, e) / r.lotArea; psf.push(v);
      if (!(r.bldgArea > 0)) {
        const rd = E.landRead(r, e); n++;
        if (rd.builder >= rd.psf) ok++;
        res2.push(rd.builder / Math.max(1e-9, rd.psf));
      } else for (const u of Object.keys(E.mixOf(r))) {
        const leg = E.useSf(r, u); if (leg < 400) continue;
        (acc[u] ??= { sf: 0, occ: 0 }); acc[u].sf += leg; acc[u].occ += leg * E.useOccupancy(r, e, u, true);
      }
    }
    row.land = { p10: r4(pct(psf, 0.1)), med: r4(pct(psf, 0.5)), p90: r4(pct(psf, 0.9)), p99: r4(pct(psf, 0.99)),
      pencil: r4(ok / Math.max(1, n)), resRatioMed: r4(pct(res2, 0.5)), vacantLots: n,
      psf: psf.map((x) => (Number.isFinite(x) ? +x.toFixed(2) : null)) };
    row.occGap = {};
    for (const k of K) if (acc[k]?.sf) row.occGap[k] = r4((1 - (e.cityVac?.[k] ?? 0)) - acc[k].occ / acc[k].sf);
  }
  appendFileSync(file, JSON.stringify(row) + "\n");
  if (i % 60 === 59) console.error(`${ARM}-${SEED} y${(i + 1) / 12} ${((Date.now() - t0) / 1000 / (i + 1)).toFixed(2)}s/mo res ${res}`);
}
// parcel coordinates once, for the neighbour-learning analysis
const xy = {};
for (const b of bbls) { const p = parcels[b]; const c = p?.centroid ?? p?.c ?? (p?.x !== undefined ? [p.x, p.y] : null); if (c) xy[b] = c; }
appendFileSync(file, JSON.stringify({ tail: true, bbls, xy, bought, res, min: +((Date.now() - t0) / 60000).toFixed(1) }) + "\n");
console.error(`${ARM}-${SEED} done ${((Date.now() - t0) / 60000).toFixed(1)} min`);
