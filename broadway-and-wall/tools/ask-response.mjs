// DOES THE ASK MOVE THE DOOR? The same portfolio, emptied, is posted at several
// asks against the market and run for MONTHS months. Every letter is recorded
// and then declined, so the space stays empty and each arm is measured at the
// same vacancy. Reports, by class: letters a building-year, and what the
// letters offer — net effective against the post and against the market, the
// face against the ask, the firm's most against the post, and how often the
// firm's runner-up was another of the player's own buildings.
//
//   CITY_SEEDS=1 SEEDS=0,1,2 PCTS=-50,-25,0,10,25 MONTHS=12 node tools/ask-response.mjs
//   (without CITY_SEEDS=1 every SEEDS index loads the same reference city)
import * as E from "../test/.engine.mjs";
import { loadCity } from "../test/city.mjs";

const PCTS = (process.env.PCTS ?? "-50,-25,0,25,50,100").split(",").map(Number);
const MONTHS = +(process.env.MONTHS ?? 24);
const SEEDS = (process.env.SEEDS ?? "0,1").split(",").map(Number);
const N = +(process.env.N ?? 12);
const q = (a, p) => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(p * b.length))]; };
const f = (x, d = 2) => Number.isFinite(x) ? x.toFixed(d) : "—";

const rows = {};
for (const seedIx of SEEDS) for (const pct of PCTS) {
  const { parcels, bbls, adjacency, seed } = loadCity(seedIx, E.normalizeParcels);
  let g = E.newGame(seed, parcels);
  g = E.firstListings(g, parcels, bbls);
  g.cash = 5e8;
  const want = { office: 0, retail: 0, industrial: 0 };
  for (const l of [...g.listings]) {
    const r = E.resolveRec(parcels, g, l.bbl);
    if (!r || !(r.class in want) || want[r.class] >= N / 3) continue;
    const b = E.buyListing(g, parcels, l.bbl, "cash", 1);
    if (!b.err) { g = b.s; want[r.class]++; }
  }
  const held = Object.keys(g.holdings);
  for (const bbl of held) { const h = g.holdings[bbl]; h.tenants = []; if (h.occ !== undefined) h.occ = 0; }
  for (const bbl of held) g = E.setStance(g, bbl, E.askStanceOfPct(pct));
  for (let m = 0; m < MONTHS; m++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 5e8 };
    g = E.advanceQuarter(g, parcels, bbls, adjacency);
    const fresh = (g.lois ?? []).filter((l) => l.kind === "new" && l.arrivedM === g.month && held.includes(l.bbl));
    for (const l of fresh) {
      const h = g.holdings[l.bbl], rec = E.resolveRec(parcels, g, l.bbl);
      const face = E.currentAskPsfYr(rec, g.econ, h, l.use);
      const postEff = face * (1 - E.currentPackage(g.econ, h, l.use));
      const mkt = E.useRentPsfYr(rec, g.econ, h.condition, l.use, h.condIdx);
      const ne = E.netEffectivePsf(l, l.rentPsf, l.tiPsf, l.freeM, l.bumpPct ?? 0);
      const key = `${l.use}|${pct}`;
      const r = (rows[key] ??= { n: 0, sf: 0, neOverPost: [], neOverMkt: [], faceOverAsk: [], resOverPost: [] });
      r.ui ??= []; r.detail ??= [];
      const uiMkt = E.managedRentPsfYr(rec, g.econ, h, l.use);
      r.ui.push(ne / uiMkt);
      if (r.detail.length < 4) r.detail.push(`${l.kind} face $${l.rentPsf.toFixed(2)} ti $${l.tiPsf} free ${l.freeM}m term ${l.termM}m · NE $${ne.toFixed(2)} · post face $${face.toFixed(2)} eff $${postEff.toFixed(2)} · mkt(use) $${mkt.toFixed(2)} · mkt(UI) $${uiMkt.toFixed(2)}`);
      r.selfAlt = (r.selfAlt ?? 0) + (l.altBbl && held.includes(l.altBbl) ? 1 : 0);
      r.n++; r.sf += l.sf;
      r.neOverPost.push(ne / postEff); r.neOverMkt.push(ne / mkt); r.faceOverAsk.push(l.rentPsf / face);
      if (l.resNE) r.resOverPost.push(l.resNE / postEff);
    }
    for (const l of [...(g.lois ?? [])]) {
      if (!held.includes(l.bbl)) continue;
      const r = E.respondLOI(g, parcels, l.id, "decline"); if (r && r.s && !r.err) g = r.s;
    }
    // keep the space empty: nothing was signed, but renewals etc. could add tenants
    for (const bbl of held) { const h = g.holdings[bbl]; if (h) { h.tenants = []; if (h.occ !== undefined) h.occ = 0; } }
  }
  for (const k of Object.keys(want)) { const key = `${k}|${pct}`; (rows[key] ??= { n: 0, sf: 0, neOverPost: [], neOverMkt: [], faceOverAsk: [], resOverPost: [] }).bm = (rows[key].bm ?? 0) + want[k] * MONTHS; }
  process.stderr.write(`seed ${seedIx} ask ${pct}% done ${JSON.stringify(want)} cityVac ${JSON.stringify(Object.fromEntries(Object.entries(g.econ.cityVac ?? {}).map(([k, v]) => [k, +(+v).toFixed(3)])))} officeMonthsToLet ${E.leaseUpMonthsOf ? E.leaseUpMonthsOf(g.econ, "office", 0, 0, g.econ.cityVac?.office ?? 0, false).toFixed(1) : "?"}\n`);
}
console.log("class      ask   letters  /bldg-yr   kSF   NE/post p10/p50/p90    NE/market p10/p50/p90   face/ask p50  most/post p50  runner-up=own  UI vs-market p10/p50/p90");
for (const k of ["office", "retail", "industrial"]) for (const pct of PCTS) {
  const r = rows[`${k}|${pct}`]; if (!r) continue;
  console.log(`${k.padEnd(10)} ${String(pct).padStart(4)}% ${String(r.n).padStart(7)} ${f(r.n / (r.bm || 1) * 12).padStart(9)} ${String(Math.round(r.sf / 1e3)).padStart(5)}   ${f(q(r.neOverPost, .1))}/${f(q(r.neOverPost, .5))}/${f(q(r.neOverPost, .9))}        ${f(q(r.neOverMkt, .1))}/${f(q(r.neOverMkt, .5))}/${f(q(r.neOverMkt, .9))}          ${f(q(r.faceOverAsk, .5))}         ${f(q(r.resOverPost, .5))}         ${r.n ? Math.round(100 * (r.selfAlt ?? 0) / r.n) : 0}%   ${f(q(r.ui ?? [], .1))}/${f(q(r.ui ?? [], .5))}/${f(q(r.ui ?? [], .9))}`);
  if (process.env.DETAIL) for (const d of r.detail ?? []) console.log("    " + d);
}
