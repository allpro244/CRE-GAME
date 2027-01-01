// WHAT WORKS ON A BUILDING COST AND BRING (FINDINGS_RENOVATIONS.md). The same buildings of one town are bought three times
// over at their appraisal, their tenants bought out: left as they stand, with the four parts replaced one after another, with
// only the parts the page says will pay, and with a full renovation. All are let by auto-lease. Report only: nothing here is part of the game.
//   node tools/renovation-looks.mjs <market seed> <map seed> [size=town] [month bought=12] [buildings=8] [months held=60]
// One line of JSON a building: what each part of the sum came to, what was read before the work and what happened after.
import { rsEngine } from "../test/rs-engine.mjs";
import { makeCity } from "../src/citygen/index.mjs";
const [econ, city, size = "town", from = "12", want = "8", hold = "60"] = process.argv.slice(2);
const E = await rsEngine();
const c = makeCity("somewhere", +city, { size, density: "village", streets: "natural", parks: "medium" });
const P = c.parcels, B = Object.keys(P); E.normalizeParcels(P);
let g0 = E.firstListings(E.newGame(+econ, P, 2.5e6, undefined, { citySize: size, cityLots: B.length }), P, B); E.loadTown(P, c.adjacency);
for (let m = 0; m < +from; m++) g0 = E.advanceMonth(g0, P, B, c.adjacency);
g0 = structuredClone(g0); g0.cash = 5e8; g0.gameOver = null; E.touched(g0);
const rec = (g, b) => E.resolveRec(P, g, b);
// every standing building of an ordinary size, in turn by use and by condition (worst, middle, best third of its use)
const all = B.map((b) => rec(g0, b)).filter((r) => r && r.class !== "land" && r.bldgArea >= 3000 && r.bldgArea <= (size === "giant" || size === "world" ? 150000 : 60000) && !g0.landmarks?.[r.bbl]);
const cond = (r) => E.unrecordedCondIdx ? E.unrecordedCondIdx(r, g0.month) : 0;
const pick = [], used = new Set();
const uses = ["office", "retail", "multifamily", "industrial"].map((u) => all.filter((r) => r.class === u).sort((a, b) => a.yearBuilt - b.yearBuilt || (a.bbl < b.bbl ? -1 : 1)));
for (let i = 0; pick.length < 4 * +want && i < 60; i++) {
  const l = uses[i % 4]; if (!l.length) continue;
  const at = [0.08, 0.5, 0.3, 0.75, 0.18, 0.62, 0.4][Math.floor(i / 4) % 7], r = l[Math.min(l.length - 1, Math.floor(at * l.length) + Math.floor(i / 28))];
  if (!used.has(r.bbl)) { used.add(r.bbl); pick.push(r.bbl); }
}
const PART = { systems: "mech", facade: "facade", lobby: "lobby", roof: "roof" };
const JOBS = ["systems", "facade", "lobby", "roof"];
const bought = [];
{ let g = g0;
  for (const b of pick) {
    if (bought.length >= +want) break;
    const px = Math.round(E.marketAppraisal(g, rec(g, b), b, undefined, P)); if (!(px > 0)) continue;
    let x = E.executePurchase(g, P, b, px, "cash", true, 1); if (x.err) { if (process.env.WHY) console.error(b, x.err); continue; }
    let s = x.s;
    if (s.holdings[b].tenants.length) { x = E.buyOutTenants(s, P, b); if (x.err) { if (process.env.WHY) console.error(b, x.err); continue; } s = x.s; }
    if (s.holdings[b].tenants.length) continue;
    g = E.setLeasingHold(E.setAutoLease(s, P, b, true), b, false); bought.push(b);
  }
  g0 = structuredClone(g); E.touched(g0); }
const mean = (a) => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const read = (g, b) => { const h = g.holdings[b], r = rec(g, b); const sf = E.rentableSf(r), flats = E.useRentableSf(r, "multifamily");
  const let_ = h.tenants.reduce((a, t) => a + t.sf, 0) + flats * (h.occ ?? 0), rent = h.tenants.reduce((a, t) => a + t.sf * t.rentPsf, 0) + flats * (h.occ ?? 0) * (h.resRentPsf ?? 0);
  return { value: Math.round(E.ownedHoldingValue(g, P, h)), stands: E.renovationFunding(r, g)?.now,  noi: Math.round(E.ownedHoldingNoiYr(g, P, h)), occ: +(let_ / sf).toFixed(3), rent: +(let_ ? rent / let_ : 0).toFixed(2), mkt: +E.marketRentPsfYr(r, g.econ, h.condition, h.condIdx).toFixed(2), q: +(h.condIdx ?? 0).toFixed(3), spec: +(r.buildSpec ?? 0.5).toFixed(3) }; };
// (every dollar the deed took or gave, month by month: fund.rs tag_deed)
const flow = (g, b) => (g.deedCf?.[b]?.cf ?? []).reduce((a, v, i) => a + (i % 2 ? v : 0), 0);
const run = (arm) => {
  let g = g0; const out = {}, n0 = {};
  for (const b of bought) { const h = g.holdings[b]; n0[b] = flow(g, b); out[b] = { at0: read(g, b), spent: 0, back: null, firstLet: null }; }
  if (arm === "gut") for (const b of bought) { const f = E.renovationFunding(rec(g, b), g); const x = E.startRenovation(g, P, b); if (x.err) out[b].err = x.err; else { g = x.s; out[b].spent = f.work + f.buyout; } }
  // empty offices, shops and sheds wait for the works, so that nobody signs for years at the worn rent
  const wait = arm === "said" && !process.env.LET;
  if (wait) for (const b of bought) if (rec(g, b).class !== "multifamily") g = E.setLeasingHold(g, b, true);
  for (let m = 1; m <= +hold; m++) {
    // "said": the jobs the page says leave something, best first, asked again as each is done
    if (arm === "said" && m <= 24) for (const b of bought) { const h = g.holdings[b]; if (!h || h.program || out[b].done) continue; const r = rec(g, b);
      const best = JOBS.map((id) => [id, E.programEffect(g, r, h, { id, part: PART[id] })]).filter(([, e]) => e.left > 0 && e.partTo - e.partFrom > 0.005).sort((x, y) => y[1].left - x[1].left)[0];
      if (!best) { out[b].done = true; if (wait) g = E.setLeasingHold(g, b, false); continue; }
      const c0 = g.cash, x = E.startPrograms(g, P, b, [{ id: best[0] }]); if (x.err) { out[b].done = true; if (wait) g = E.setLeasingHold(g, b, false); continue; } g = x.s; out[b].spent += c0 - g.cash; (out[b].did ??= []).push(best[0]); out[b].saidLeft = (out[b].saidLeft ?? 0) + best[1].left; }
    if (arm === "jobs") for (const b of bought) { const h = g.holdings[b]; if (!h || h.program || out[b].q?.length === 0) continue; out[b].q ??= JOBS.slice();
      while (out[b].q.length) { const id = out[b].q.shift(), c0 = g.cash, x = E.startPrograms(g, P, b, [{ id }]); if (!x.err) { g = x.s; out[b].spent += c0 - g.cash; break; } } }
    g = E.advanceMonth(g, P, B, c.adjacency); if (g.gameOver) { g = { ...g, gameOver: null }; }
    for (const l of [...g.lois]) if (out[l.bbl] && E.loiNeedsPrincipal(g, l)) { const x = E.respondLOI(g, P, l.id, "accept", true); if (!x.err) g = x.s; }
    for (const b of bought) { const h = g.holdings[b]; if (!h) continue; const o = out[b];
      const occ = h.tenants.length || (h.occ ?? 0) > 0.3; if (occ && !o.firstLet) o.firstLet = m; if (m % 12 === 0) o["y" + m / 12] = read(g, b); }
  }
  for (const b of bought) { const h = g.holdings[b]; if (!h) continue; out[b].cash = Math.round(flow(g, b) - n0[b]); delete out[b].q; }
  return out;
};
// what the page says before the work starts (null on an engine that does not say)
const said = Object.fromEntries(bought.map((b) => { const r = rec(g0, b), h = g0.holdings[b], f = E.renovationFunding(r, g0);
  return [b, { full: f && { cost: f.total, months: f.months, rentNow: f.rentNow, rent: f.rent, left: f.left }, jobs: JOBS.map((id) => { const e = E.programEffect(g0, r, h, { id, part: PART[id] }); return { id, rentNow: e.rentNow, rent: e.rent, left: e.left, rentPct: e.rentPct }; }) }]; }));
const arms = {}; for (const a of (process.env.ARMS ?? "left,jobs,said,gut").split(",")) arms[a] = run(a);
for (const b of bought) { const r = rec(g0, b), h = g0.holdings[b];
  const good = E.marketAppraisal(g0, r, b, "good", P);
  console.log(JSON.stringify({ econ: +econ, size, m: g0.month, b, use: r.class, sf: r.bldgArea, fl: r.floors, year: r.yearBuilt, dem: Math.round(r.demandScore), costIdx: +g0.econ.costIdx.toFixed(3), cap: +(g0.econ.capRate[r.class] ?? 0).toFixed(2), vac: +(g0.econ.cityVac[r.class] ?? 0).toFixed(3), good: Math.round(good), said: said[b], arms: Object.fromEntries(Object.entries(arms).map(([k, v]) => [k, v[b]])) })); }
process.exit(0);
