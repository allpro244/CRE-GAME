const E = await import(new URL("./.engine.mjs", import.meta.url).href);
const { loadCity } = await import(new URL("./city.mjs", import.meta.url).href);
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007), M = Number(process.env.M ?? 120), K = process.env.K ?? "industrial";
let g = E.firstListings(E.newGame(SEED, parcels, 5e9), parcels, bbls);
const acc = Array.from({ length: 10 }, () => ({ n: 0, nNew: 0, sf: 0, y: 0, yNew: 0, yRen: 0, nRen: 0, face: 0 }));
for (let m = 1; m <= M; m++) {
  g = E.advanceMonth(g, parcels, bbls, {}); if (g.gameOver) g = { ...g, gameOver: null, cash: 5e9 };
  const idx = g.econ.effRentIdx?.[K];
  if (m > 24) for (const c of g.econ.comps?.[K] ?? []) { if (c.m !== g.month) continue; const a = acc[c.b];
    const y = Math.log(c.nb / idx); a.n++; a.sf += c.sf; a.y += y; a.face += Math.log(c.f / c.e);
    if (c.r) { a.yRen += y; a.nRen++; } else { a.yNew += y; a.nNew++; } }
  if (m % 24 === 0) { const bk = g.econ.bands[K], ss = g.econ.streetSpace?.[K]?.byBand;
    console.log(`m${m} rent ${bk.rent.map((x) => x.toFixed(2)).join(" ")}\n     stock% ${bk.stock.map((x) => (100 * x / bk.stock.reduce((a, v) => a + v, 0)).toFixed(1)).join(" ")}\n     occ% ${bk.stock.map((x, b) => x > 0 ? (100 * bk.occ[b] / x).toFixed(0) : "-").join(" ")}\n     prem ${bk.prem.map((x) => x.toFixed(2)).join(" ")}\n     read ${(bk.read ?? []).map((x) => x.toFixed(2)).join(" ")}\n     P ${(g.econ.rentFilt?.[K]?.bP ?? []).map((x) => x.toFixed(4)).join(" ")}`); }
}
console.log("band  comps  new  ren  mean y(all)  y(new)  y(ren)  face/eff");
acc.forEach((a, b) => a.n && console.log(b, String(a.n).padStart(6), String(a.nNew).padStart(4), String(a.nRen).padStart(4), (a.y / a.n).toFixed(3).padStart(10), (a.nNew ? a.yNew / a.nNew : NaN).toFixed(3).padStart(7), (a.nRen ? a.yRen / a.nRen : NaN).toFixed(3).padStart(7), Math.exp(a.face / a.n).toFixed(3)));
// which buildings are in band 8 at the end
const rows = [];
for (const b of bbls) { const r = E.resolveRec(parcels, g, b); if (!r || r.class !== K || !r.bldgArea) continue;
  const idx = E.initialCondIdx(r, g.month); const sc = E.overallScore(r, g.econ, K, idx);
  rows.push({ b, sc, loc: E.locScoreOf(r, K), yb: r.yearBuilt, spec: r.buildSpec ?? 0.5, sf: r.bldgArea, own: g.holdings[b] ? "P" : "" }); }
for (let band = 6; band <= 9; band++) { const rs = rows.filter((r) => Math.floor(r.sc / 10) === band);
  console.log(`band ${band}: ${rs.length} sheds, ${(rs.reduce((a, r) => a + r.sf, 0) / 1e6).toFixed(2)}M sf; loc med ${rs.map((r) => r.loc).sort((a, b) => a - b)[rs.length >> 1]?.toFixed(0)}; built ${rs.map((r) => r.yb).sort()[0]}-${rs.map((r) => r.yb).sort().at(-1)}; spec ${[...new Set(rs.map((r) => r.spec))].join(",")}`); }
