// location/quality split probe: run M months, print swings; then trophy vs standard at the same address
const E = await import(process.env.ENG ?? new URL("./.engine.mjs", import.meta.url).href);
const { loadCity } = await import(new URL("./city.mjs", import.meta.url).href);
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const SEED = Number(process.env.SEED ?? 12007), M = Number(process.env.M ?? 120);
let g = E.firstListings(E.newGame(SEED, parcels, 5e9), parcels, bbls);
const K = ["office", "retail", "multifamily", "industrial"];
for (let m = 1; m <= M; m++) {
  g = E.advanceMonth(g, parcels, bbls, {}); if (g.gameOver) g = { ...g, gameOver: null, cash: 5e9 };
  if (m % 60 === 0) {
    console.log(`m${m}`);
    for (const k of K) {
      const bk = g.econ.bands?.[k], lb = g.econ.locBands?.[k];
      console.log(`  ${k.padEnd(12)} score ${bk ? bk.rent.map((x, b) => bk.stock[b] > 0 ? x.toFixed(2) : " -  ").join(" ") : "-"}`);
      if (lb) console.log(`  ${"".padEnd(12)} loc   ${lb.rent.map((x, b) => lb.w[b] > 0 ? x.toFixed(2) : " -  ").join(" ")}`);
    }
  }
}
const T = E.BUILD_TIERS;
const USES = { office: 8, multifamily: 6, retail: 2, industrial: 1 };
for (const [use, fl] of Object.entries(USES)) {
  const res = {};
  let n = 0;
  for (let i = 0; i < bbls.length && n < 120; i += 3) {
    const b = bbls[i];
    const rec = E.resolveRec(parcels, g, b); if (!rec || rec.lotArea < 6000 || rec.lotArea > 120000) continue;
    const ps = T.map((t) => { try { return E.planDevelopment(g, parcels, b, use, fl, use === "industrial" ? 0.5 : 0.6, "gmp", undefined, undefined, undefined, t.spec); } catch { return null; } });
    if (ps.some((p) => !p || !(p.exitYield > 0) || !(p.stabNoi > 0))) continue;
    n++;
    const pr = ps.map((p) => E.tierProfit(p));
    const best = T[pr.indexOf(Math.max(...pr))].key;
    const dem = rec.demandScore ?? 50;
    const terc = dem < 40 ? "a <40" : dem < 55 ? "b 40-55" : dem < 70 ? "c 55-70" : "d 70+";
    const r = (res[terc] ??= { value: 0, standard: 0, premium: 0, trophy: 0, n: 0, noi: 0, cap: 0, cost: 0 });
    r[best]++; r.n++;
    r.noi += Math.log(ps[3].stabNoi / ps[1].stabNoi); r.cost += Math.log(ps[3].basisTotal / ps[1].basisTotal); r.cap += ps[3].exitYield - ps[1].exitYield;
  }
  for (const k of Object.keys(res).sort()) { const r = res[k];
    console.log(use.padEnd(12), "dem", k.padEnd(8), "n", String(r.n).padStart(3), `| trophy/std NOI ${((Math.exp(r.noi / r.n) - 1) * 100).toFixed(1)}% cost ${((Math.exp(r.cost / r.n) - 1) * 100).toFixed(1)}% exit cap ${(r.cap / r.n >= 0 ? "+" : "")}${(r.cap / r.n).toFixed(2)}pt | best: V${r.value} S${r.standard} P${r.premium} T${r.trophy}`); }
}
