// WHO OWNS THE TOWN: creation/composition.rs holds the numbers of the step-2b
// design (COMPETITORS_REBUILD_PLAN.md §9).
//
//   - the CBP rate and the firm count at the five map sizes (populations and
//     opening builders as measured on seed 7919, city 0, the app's opening),
//     and the count rising with population;
//   - the CBP tiers' mean populations and rates, the employer share at each
//     size and the syndicators' share;
//   - four deeds whose shares were worked by hand from the design's tables
//     (every class, four floor-area bands, four value bands): so a slipped
//     table cell or two kinds swapped fails here, not only a bad sum;
//   - CBECS bands include their top (5,000 sq ft is the first band);
//   - every deed's shares sum to 1, before and after the seats fold them;
//   - largest-remainder seats sum to the count, and the town gets the
//     design's seats (this one moves if the town's opening changes);
//   - the deal's running quotas: the firms together, and each kind of holder,
//     within one deed of their target in every cell; each seated kind within
//     one deed of its share of the firms' deeds town-wide; and the deal does
//     not depend on the order deeds come in.
//
//   node test/town-mix.mjs
import { readFileSync } from "node:fs";
import { fixtureEngine } from "./fixture-engine.mjs";
const E = await fixtureEngine();
const { loadCity } = await import("./city.mjs");

let fail = 0;
const check = (ok, msg) => { console.log(`${ok ? "  ok  " : "  FAIL"}  ${msg}`); if (!ok) fail++; };

// ---- a real town: the app's opening on the town map (every read below is asked of it)
process.env.BW_SIZE = "town";
const c = loadCity(0, E.normalizeParcels);
const g = E.newGame(7919, c.parcels, undefined, undefined, { citySize: "town", cityLots: c.bbls.length });
const near1 = (s) => Math.abs(Object.values(s).reduce((a, x) => a + x, 0) - 1) < 1e-12;

// ---- the count: [population, builders at the opening, CBP rate, N uncapped, N], and the most firms a size carries
const OPENING = JSON.parse(readFileSync(new URL("../src/data/openingFirms.json", import.meta.url), "utf8"));
const MOST = (size) => OPENING[size].most ?? 150;   // playerquote.rs firm_most
const SIZES = {
  hamlet: [25063, 10, "24.80", 6, 6], town: [56820, 21, "26.08", 15, 15], city: [94181, 35, "30.99", 29, 29],
  metro: [204749, 60, "27.09", 55, 55], giant: [401757, 60, "27.21", 109, 90],
  world: [613077, 14, "26.86", 165, 165],
};
for (const [size, [pop, b0, rate, ncbp, n]] of Object.entries(SIZES)) {
  check(E.cbpRate(pop).toFixed(2) === rate, `${size}: CBP rate ${E.cbpRate(pop).toFixed(2)} per 100k (design ${rate})`);
  const free = Math.round(E.cbpRate(pop) * pop / 1e5);
  check(free === ncbp && E.cbpFirms(pop, b0, MOST(size)) === n, `${size}: CBP count ${free}, ${E.cbpFirms(pop, b0, MOST(size))} under the ceiling less ${b0} builders (design ${ncbp} -> ${n})`);
}
let prev = 0, rising = true;
for (let pop = 5e3; pop < 2e7; pop *= 1.01) { const x = E.cbpRate(pop) * pop; if (x < prev) rising = false; prev = x; }
check(rising, "the firm count rises with population (5k to 20M)");
check((100 * E.empShare(20_000)).toFixed(2) === "7.44", `employer share, micropolitan: ${(100 * E.empShare(20_000)).toFixed(2)}% (design 7.44%)`);
const EMP = { hamlet: "7.44", town: "7.67", city: "8.51", metro: "8.57", giant: "8.90", world: "8.78" };
const empAt = Object.entries(SIZES).map(([size, [pop]]) => [size, (100 * E.empShare(pop)).toFixed(2)]);
check(empAt.every(([size, x]) => x === EMP[size]), `employer share by size: ${empAt.map(([, x]) => x).join(" / ")}% (design ${Object.values(EMP).join(" / ")}%)`);
// the design's tier table: mean population (tier people over areas) and CBP rate there
const TIERS = [[52230, 24.8], [83333, 31.9], [160947, 27.0], [360714, 27.3], [739286, 26.7], [1.69e6, 29.3], [3.51e6, 32.0], [8.81e6, 44.8]];
const tiersOk = E.CBP_TIERS.length === TIERS.length && E.CBP_TIERS.every((t, i) => {
  const mean = t.popM * 1e6 / t.areas;
  return Math.abs(mean / TIERS[i][0] - 1) < 0.005 && Math.abs(E.cbpRate(mean) - TIERS[i][1]) < 1e-9;
});
check(tiersOk, "the eight CBP tiers: mean population and rate per 100k as the design's table");
check((100 * E.syndicatorShare()).toFixed(2) === "3.21", `syndicators' share of the stock: ${(100 * E.syndicatorShare()).toFixed(2)}% (design 3.21%)`);

// ---- four deeds worked by hand from the design's tables (to 6 places)
const HAND = [
  [{ k: "office", sf: 15000, v12: 5e6 }, 0.0767, { reit_listed: .033687, reit_nontraded: .002346, pension_sma: .023087, core_open_end: .010194,
    value_add_fund: .005785, cross_border: .005785, syndicator: 0, private_operator: .091862,
    nonprofit: .075305, occupier: .426662, individual: .194424, local_llc: .130864 }],
  [{ k: "multifamily", sf: 3e5, v12: 3e8 }, 0.0767, { reit_listed: .116001, reit_nontraded: .008078, pension_sma: .143842, core_open_end: .063510,
    value_add_fund: .091972, cross_border: .130294, syndicator: 0, private_operator: .178632,
    nonprofit: .075305, occupier: 0, individual: .164059, local_llc: .028306 }],
  [{ k: "industrial", sf: 2e6, v12: 1.5e8 }, 0.0767, { reit_listed: .159181, reit_nontraded: .011085, pension_sma: .119711, core_open_end: .052855,
    value_add_fund: .036434, cross_border: .029809, syndicator: 0, private_operator: .120762,
    nonprofit: .075305, occupier: .338950, individual: .037559, local_llc: .018349 }],
  [{ k: "retail", sf: 4000, v12: 1.5e7 }, 0.0744, { reit_listed: .028942, reit_nontraded: .002016, pension_sma: .023150, core_open_end: .010221,
    value_add_fund: .012233, cross_border: .007340, syndicator: 0, private_operator: .095983,
    nonprofit: .075305, occupier: .396903, individual: .279972, local_llc: .067936 }],
];
for (const [d, emp, want] of HAND) {
  const s = E.shareOf(d, emp);
  const off = E.PARTIES.filter((p) => !(Math.abs(s[p] - want[p]) < 1e-6));
  check(off.length === 0, `hand-worked deed, ${d.k} ${d.sf.toLocaleString()} sq ft at $${d.v12 / 1e6}M (2012 $): ${off.length ? `off on ${off.map((p) => `${p} ${s[p].toFixed(6)} not ${want[p]}`).join(", ")}` : "every share as worked by hand"}`);
}
const cls = ["office", "retail", "industrial"].map((k) => E.CLASS_OCC[k].toFixed(3)).join(" / ");
check(cls === "0.892 / 0.809 / 1.000" && E.CLASS_OCC.multifamily === 0, `class factors office / retail / industrial ${cls}, multifamily ${E.CLASS_OCC.multifamily} (design .892 / .809 / 1.0, 0)`);
check(E.cbecsBand(5000) === 0 && E.cbecsBand(5001) === 1 && E.cbecsBand(1e6) === 7 && E.cbecsBand(1e6 + 1) === 8, "CBECS bands include their top: 5,000 sq ft is band 0, 5,001 band 1, 1M band 7");

// ---- shares on a grid: every band, class, value band and employer share
let gridOk = true, cells = 0;
for (const b of E.CBECS_4B) for (const k of Object.keys(E.CLASS_OCC)) for (const v of E.KSV9) for (const emp of [0, 0.0744, 0.5, 1]) {
  const sf = Math.min(b.maxSf - 1, 2e6), v12 = Math.min(v.maxV - 1, 1e9);
  const s = E.shareOf({ k, sf, v12 }, emp);
  if (!near1(s) || Object.values(s).some((x) => !(x >= 0))) gridOk = false;
  cells++;
}
check(gridOk, `shares sum to 1 and none is negative on ${cells} grid cells`);

// ---- the town's own deeds
const deeds = [];
E.reading(g, () => {
  for (const b of c.bbls) {
    const rec = c.parcels[b];
    if (!rec || !(rec.class in E.CLASS_OCC) || !(rec.bldgArea > 0)) continue;
    const v = E.assetValue(rec, g.econ, E.initialCondition(rec));
    if (v > 0) deeds.push({ id: b, k: rec.class, sf: rec.bldgArea, v });
  }
});
check(deeds.length > 100, `town: ${deeds.length} built deeds to share out`);
const T = E.townTarget(deeds, g.econ.population, E.dollarLevel(g));
check(T.rows.every((r) => near1(r.s)), `town: every deed's shares sum to 1 (${T.rows.length} deeds)`);
const firm = E.FIRM_KINDS.reduce((a, k) => a + T.value[k], 0);
check(Math.abs(T.value.syndicator - E.syndicatorShare() * T.stock) < 1e-6 * T.stock,
  `town: syndicators hold ${(100 * T.value.syndicator / T.stock).toFixed(2)}% of the stock (firms ${(100 * firm / T.stock).toFixed(1)}%)`);

const w = Object.fromEntries(E.FIRM_KINDS.map((k) => [k, T.deeds[k]]));
let sums = true;
for (let n = 0; n <= 150; n++) { const s = E.apportion(n, w); if (Object.values(s).reduce((a, x) => a + x, 0) !== n) sums = false; }
check(sums, "largest-remainder seats sum to the count, for 0 to 150 seats");
const N = E.cbpFirms(g.econ.population, g.builderFirms ? E.openingBuilders(g) : 0);
const seats = E.apportion(N, w);
// what the setup page says such a town deals (measured by tools/town-mix.mjs --write), not a copy of it here
const SEATS = Object.fromEntries(Object.entries(OPENING.town.fields.standard.kinds).map(([k, v]) => [k, v.seats]));
check(N === 15 && E.FIRM_KINDS.every((k) => seats[k] === (SEATS[k] ?? 0)),
  `town: ${N} firms: ${E.FIRM_KINDS.filter((k) => seats[k]).map((k) => `${k} ${seats[k]}`).join(", ")} (the setup page's table: ${E.FIRM_KINDS.filter((k) => SEATS[k]).map((k) => `${k} ${SEATS[k]}`).join(", ")})`);
check(T.rows.every((r) => near1(E.foldShares(r.s, seats))), "town: shares still sum to 1 once unseated kinds fold");

// ---- the deal: the firms together and each holder within one deed per cell,
// each kind within one deed of its share of the firms' deeds town-wide, at every step
const dealt = E.dealDeeds(T.rows, seats);
check(T.rows.every((r) => dealt[r.id]), "every deed is dealt");
const kinds = E.FIRM_KINDS.filter((k) => seats[k]);
const isFirm = (p) => kinds.includes(p);
const byValue = (a, b) => b.v - a.v || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const byCell = new Map();
for (const r of T.rows) { const key = `${E.cbecsBand(r.sf)}:${r.k}`; (byCell.get(key) ?? byCell.set(key, []).get(key)).push(r); }
let worst = 0;
for (const cell of byCell.values()) {
  cell.sort(byValue);
  const top = cell[0].v, exp = {}, got = {};
  for (const r of cell) {
    const s = E.foldShares(r.s, seats);
    const w = { firm: kinds.reduce((a, k) => a + s[k], 0), ...Object.fromEntries(E.HOLDER_KINDS.map((h) => [h, s[h]])) };
    const p = isFirm(dealt[r.id]) ? "firm" : dealt[r.id];
    got[p] = (got[p] ?? 0) + r.v;
    for (const q of Object.keys(w)) {
      exp[q] = (exp[q] ?? 0) + r.v * w[q];
      worst = Math.max(worst, Math.abs((got[q] ?? 0) - exp[q]) / top);
    }
  }
}
check(worst <= 1, `the firms together and each kind of holder within one deed of their target in each of ${byCell.size} cells (worst ${worst.toFixed(2)} of the cell's largest deed)`);
const firmRows = T.rows.filter((r) => isFirm(dealt[r.id])).sort(byValue);
const kexp = {}, kgot = {};
let kworst = 0;
for (const r of firmRows) {
  const s = E.foldShares(r.s, seats), f = kinds.reduce((a, k) => a + s[k], 0);
  kgot[dealt[r.id]] = (kgot[dealt[r.id]] ?? 0) + r.v;
  for (const k of kinds) {
    kexp[k] = (kexp[k] ?? 0) + r.v * s[k] / f;
    kworst = Math.max(kworst, Math.abs((kgot[k] ?? 0) - kexp[k]) / firmRows[0].v);
  }
}
check(kworst <= 1, `each kind within one deed of its share of the firms' ${firmRows.length} deeds, town-wide (worst ${kworst.toFixed(2)} of the largest)`);
const again = E.dealDeeds([...T.rows].reverse(), seats);
check(T.rows.every((r) => again[r.id] === dealt[r.id]), "the deal does not depend on the order the deeds come in");
check(!E.FIRM_KINDS.some((k) => !seats[k] && Object.values(dealt).includes(k)), "no deed goes to a kind without a seat");

// ---- the setup page (step 2b PR5): actions/opening.rs table reads the measured table; a rank is one more than the firms with a bigger stake
const range = (...a) => { const t = E.competitorOpeningTable(...a); return { ...t, rankOf: (cash) => 1 + t.rankBy.filter((x) => x > cash).length }; };
console.log("\nthe setup page:");
// the counts as measured (tools/town-mix.mjs --write), which each size's own check below holds to the count's formula
const SZ = Object.fromEntries(Object.keys(SIZES).map((k) => [k, OPENING[k].fields.standard.firms]));
for (const [sz, n] of Object.entries(SZ)) {
  const cr = range(sz), rich = range(sz, "standard", "vhigh");
  const sum = cr.mix.reduce((a, m) => a + m.pct, 0), seatsOf = cr.mix.reduce((a, m) => a + m.seats, 0);
  check(cr.firms === n && seatsOf === n, `${sz}: ${cr.firms} firms, ${seatsOf} seats in the mix (want ${n})`);
  check(Math.abs(sum - 100) < 0.5, `${sz}: the mix sums to ${sum.toFixed(1)}%`);
  check(cr.lo > 0 && cr.lo <= cr.typical && cr.typical <= cr.hi, `${sz}: a rival brings ${cr.lo}–${cr.hi}, typical ${cr.typical}`);
  check(rich.firms === cr.firms && JSON.stringify(rich.mix) === JSON.stringify(cr.mix) && rich.lo === cr.lo && rich.hi > cr.hi,
    `${sz}: the rivals' money moves the dry powder only (hi ${cr.hi} → ${rich.hi}; count, mix and lo unchanged)`);
  check(cr.rankOf(0) === n + 1 && cr.rankOf(1e12) === 1, `${sz}: no money ranks last, all of it first`);
  const pre = range(sz, "prefunds");
  check(!pre.mix.some((m) => m.kind === "value_add_fund" || m.kind === "opportunity_fund"), `${sz}: before the opportunity funds, none are seated`);
}
check(range("no-such-size").firms === SZ.city, "a size the table does not name reads the measured size nearest it (the standard island: city)");
const OF = OPENING;
for (const sz of Object.keys(SZ)) check(E.cbpFirms(OF[sz].pop, OF[sz].builders0, MOST(sz)) === SZ[sz], `${sz}: the table's count is cbpFirms at its population and builders (${OF[sz].pop}, ${OF[sz].builders0})`);

// ---- the register (step 8 8.23): first.rs register_mix is the holders' shares of this town's deeds
console.log("\nthe register:");
{
  const mix = E.registerMix(g);
  for (const t of ["major", "middle", "small"]) {
    const sum = mix[t].reduce((a, x) => a + x, 0);
    check(Math.abs(sum - 1) < 1e-4 && mix[t].every((x) => x >= 0), `${t}: the kinds sum to 1 (${mix[t].map((x) => (100 * x).toFixed(1)).join(" / ")} institution / local / estate / partnership)`);
    check(mix[t][0] >= E.NP * 0.9, `${t}: nonprofits hold ${(100 * mix[t][0]).toFixed(1)}% of the register's deeds`);
  }
  const ih = E.inheritedShare();
  check(ih > 0.1 && ih < 0.6, `heirs hold ${(100 * ih).toFixed(1)}% of individuals' buildings (a death against a sale)`);
  const kinds = new Set(E.buildRegister(c.parcels, 7919, mix).map((h) => h.kind));
  check(!kinds.has("developer"), "the register opens with no developer holders (builders are firms)");
  check(JSON.stringify(E.registerMix(g)) === JSON.stringify(mix), "the mix is a pure read of the state");
}

console.log(fail ? `\ntown-mix: ${fail} FAILED` : "\ntown-mix: ok");
process.exit(fail ? 1 : 0);
