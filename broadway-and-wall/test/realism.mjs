// THE ECONOMY AGAINST THE WORLD IT IMITATES (2026-12-01).
//
// Every check in this repo could pass while the town drifted somewhere no
// real market goes: apartment rents fell 47% behind inflation over twenty
// years in a full market, the Metropolis island stood 39% empty for two
// decades, homeowners thinned by a quarter in ten years. Each was found by a
// probe written after the owner saw it in play. This is that probe, standing:
// it plays the town for YEARS with no player and checks the outcomes a real
// market keeps inside wide, sourced bands. A FAIL is a smoke alarm (CLAUDE.md:
// "a prompt to look for a broken mechanism, never a target"); the bands are
// deliberately loose so a healthy cycle passes and a broken wire does not.
//
//   SEEDS=12007,4242,22,550991 YEARS=10 node test/realism.mjs      (BW_SIZE=metro for the big map)
//
// Bands, each a fact about real markets:
//  - FLATS RENT TRACKS INCOMES: over ten years asking rent growth within
//    ±35 points of wage growth. US rents and incomes moved together to within
//    a few points a decade, 1985-2019 (Harvard JCHS, State of the Nation's
//    Housing; rent-to-income ~26-31%) [S]; 35 points is a wide alarm.
//  - NO ONE-YEAR MOVE OVER 30% in flats or office asking rent after year 1.
//    The largest US annual apartment rent change on record was ~15% (2021,
//    Apartment List / CoStar); office effective rents fell ~20% a year at worst
//    (Houston 1983-87) [S]. 30% is an alarm, not a goal.
//  - RENT FALLS WHEN VACANCY RISES: the slope of yearly asking-rent growth on
//    vacancy must be negative for flats and office (Wheaton & Torto 1988:
//    −2 to −3 points per vacancy point) [S].
//  - VACANCY STAYS IN A REAL RANGE: flats under 15% after year 2 (US
//    rental vacancy 1956-2023: 5-11%, Census HVS) [S]; office under 30%.
//  - OWNERSHIP HOLDS: owner households within −15% over ten years (US
//    homeownership moved 63-69% over 1965-2023, HVS) [S].
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
const SEEDS = (process.env.SEEDS ?? "12007,4242,22,550991").split(",").map(Number);
const YEARS = Number(process.env.YEARS ?? 10);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const pct = (x) => `${(x * 100).toFixed(1)}%`;
const owners = (g) => { const st = E.mainlandStats(g); return st ? st.owners : NaN; };

const pts = { mf: [], off: [] };
const slope = (xy) => xy.reduce((a, [x, y]) => a + x * y, 0) / xy.reduce((a, [x]) => a + x * x, 0);
for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  let p = parcels;
  const step = () => { const r = E.advanceMonth(g, p, bbls, adjacency); g = r.game ?? r.state ?? r; if (r.parcels) p = r.parcels; if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 }; };
  step(); step();
  const w0 = g.econ.wageIdx ?? 1, own0 = owners(g);
  const rows = [];
  let prev = { mf: g.econ.rentIdx.multifamily, off: g.econ.rentIdx.office };
  for (let m = 3; m <= YEARS * 12; m++) {
    step();
    if (m % 12) continue;
    const e = g.econ;
    rows.push({
      y: m / 12,
      mfG: e.rentIdx.multifamily / prev.mf - 1, offG: e.rentIdx.office / prev.off - 1,
      mfV: E.availability(e, "multifamily"), offV: E.availability(e, "office"),
    });
    prev = { mf: e.rentIdx.multifamily, off: e.rentIdx.office };
  }
  const e = g.econ;
  console.log(`seed ${seed}, ${YEARS} years${process.env.BW_SIZE ? ` (${process.env.BW_SIZE})` : ""}`);
  const mfGrowth = rows.reduce((a, r) => a * (1 + r.mfG), 1) - 1, wageGrowth = (e.wageIdx ?? 1) / w0 - 1;
  check(Math.abs(mfGrowth - wageGrowth) <= 0.35, `flats rent ${pct(mfGrowth)} against wages ${pct(wageGrowth)} over the run (within 35 points)`);
  const later = rows.filter((r) => r.y >= 2);
  const mfMax = Math.max(...later.map((r) => Math.abs(r.mfG))), offMax = Math.max(...later.map((r) => Math.abs(r.offG)));
  check(mfMax <= 0.30, `flats' largest yearly move after year 1: ${pct(mfMax)} (≤ 30%)`);
  check(offMax <= 0.30, `office's largest yearly move after year 1: ${pct(offMax)} (≤ 30%)`);
  // a town's ten years are ten points, each off that town's own average
  const own = (k, v) => { const mean = (f) => rows.reduce((a, r) => a + f(r), 0) / rows.length, mv = mean((r) => r[v]), mg = mean((r) => r[k]); return rows.map((r) => [r[v] - mv, r[k] - mg]); };
  const mfPts = own("mfG", "mfV"), offPts = own("offG", "offV");
  pts.mf.push(...mfPts); pts.off.push(...offPts);
  console.log(`  ..    rent on vacancy here: flats ${slope(mfPts).toFixed(2)}, office ${slope(offPts).toFixed(2)}`);
  const mfVmax = Math.max(...later.map((r) => r.mfV)), offVmax = Math.max(...later.map((r) => r.offV));
  check(mfVmax < 0.15, `flats vacancy after year 2 peaks at ${pct(mfVmax)} (< 15%)`);
  check(offVmax < 0.30, `office vacancy after year 2 peaks at ${pct(offVmax)} (< 30%)`);
  const ownCh = owners(g) / own0 - 1;
  check(Number.isFinite(ownCh) && ownCh > -0.15, `owner households ${pct(ownCh)} over the run (> −15%)`);
}
// judged over the towns together: ten yearly points of one town are too few to say (seed 4242's offices read +0.11 one night,
// -2.00 the night before; the ten other towns played with it read -0.70 to -3.99)
console.log("the towns together");
check(slope(pts.mf) < 0, `flats rent falls as vacancy rises (slope ${slope(pts.mf).toFixed(2)})`);
check(slope(pts.off) < 0, `office rent falls as vacancy rises (slope ${slope(pts.off).toFixed(2)})`);
console.log(bad ? `\nFAIL — ${bad} outcome(s) outside what real markets do` : "\nPASS — the town stays inside what real markets do");
process.exit(bad ? 1 : 0);
