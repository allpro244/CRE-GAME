// THE PLAYER'S ACTIONS IN RUST, value.ts's reads of a building's quality (engine-rs actions/valuereads.rs): its
// score, card and letter, its condition and wear, its parts' lives, its rentable feet and a renovation's cost.
// This module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { bbls, E, H, held, OTHER, parcels, pick, rand, rec, someBbls } from "./common.mjs";

const SAMPLE = bbls.filter((_, i) => i % 97 === 5).slice(0, 8);
const PARTS = ["roof", "facade", "mech", "lobby"];
const GRADES = [undefined, "good", "standard", "worn", "obsolete"];
/** The buildings asked about: the player's, a few listings and nobody's, and one not in the table. */
const asked = (s) => [...new Set([...someBbls(s), ...SAMPLE])];
/**
 * The shapes a building's quality turns on: a holding's recorded condition or none, the street's record of a
 * deed (aged since), buildings delivered at each spec (value to trophy) and of each age, the town's stock
 * vintages, the tier context or none.
 */
function prepQuality(x) {
  for (const h of Object.values(x.holdings ?? {})) { const v = rand(); if (v < 0.3) delete h.condIdx; else if (v < 0.6) h.condIdx = 0.2 + 0.78 * rand(); }
  x.deedCond ??= {};
  for (const b of SAMPLE) {
    const v = rand();
    if (v < 0.3) x.deedCond[b] = { q: 0.3 + 0.6 * rand(), m: Math.max(0, x.month - Math.floor(rand() * 60)) };
    else if (v < 0.55 && parcels[b].class !== "land") x.built[b] = { class: parcels[b].class === "land" ? "office" : parcels[b].class, bldgArea: 2e4 + 3e5 * rand(), floors: pick([1, 2, 4, 9, 30]), yearBuilt: pick([1890, 1950, 1999, 2000, 2010]), buildSpec: pick([0.25, 0.5, 0.75, 0.95, 0.6]) };
  }
  const v = rand();
  if (v < 0.25) delete x.stockVintage; else if (v < 0.5) x.stockVintage = { office: 1970 + 40 * rand(), retail: 1960, multifamily: 1985 + 20 * rand(), industrial: 1975 };
  if (rand() < 0.2) delete x.econ.tierCtx; else if (rand() < 0.3 && x.econ.tierCtx) x.econ.tierCtx = { month: x.month, vintage: { office: 1990, multifamily: 2001.6 } };
}
const q = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep: prepQuality, ...extra });
const condOf = (s, b) => H(s, b)?.condIdx;

/**
 * The book's shapes the marks turn on: deeds let on a ground lease (a fee with rent, one with none), a lot under
 * a lease, a deed with its year's appraisal struck, one bought since the last January, a recorded condition.
 */
function prepMarks(x) {
  prepQuality(x);
  for (const [i, b] of Object.keys(x.holdings ?? {}).entries()) {
    const h = x.holdings[b];
    const v = rand();
    if (i === 0 || v < 0.3) {
      h.groundLeased = true;
      (x.groundLeases ??= {})[b] = { bbl: b, startM: x.month - 24, endM: x.month + 12 * 60, rentYr: rand() < 0.2 ? 0 : 1e5 + 9e5 * rand(), stepPct: 0.1, stepEveryM: 60, lastStepM: x.month - 24, tenant: "a lessee", ...(rand() < 0.5 ? { sf: 5e4 } : {}) };
    }
    const w = rand();
    if (w < 0.3) { h.yrApprY = Math.floor(x.month / 12); h.yrApprV = 1e6 + 2e7 * rand(); } else if (w < 0.6) { delete h.yrApprY; } else h.yrApprY = Math.floor(x.month / 12) - 1;
  }
  if (rand() < 0.3) x.cash *= 0.2;
}
const m = (ts, cases, extra = {}) => q(ts, cases, { prep: prepMarks, ...extra });

export default {
  buildingGrade: q((s, [x]) => E.buildingGrade(x), () => [0, 49.99, 50, 71, 72, 89.5, 90, 100, NaN].map((x) => [x])),
  // as the property file asks it: the holding's condition, or the street's read of the deed
  buildingScore: q((s, [b, c]) => E.buildingScore(rec(s, b), c === undefined ? null : { condIdx: c }, s),
    (s) => asked(s).flatMap((b) => [[b, condOf(s, b)], [b, undefined], [b, 0.31]]), { tag: (r) => r.grade }),
  condScore100: q((s, [x]) => E.condScore100(x), () => [0, 0.2, 0.5, 0.97, 1.2].map((x) => [x])),
  scoreCard: q((s, [b, u, c]) => E.scoreCard(rec(s, b), s.econ, u, c),
    (s) => asked(s).flatMap((b) => [[b, undefined, condOf(s, b)], [b, "retail", undefined], [b, "multifamily", 0.6]]),
    { tag: (r) => (r.building ? `building ${r.building.grade}${r.building.stockYear === null ? ", no vintage" : ""}` : "no building") }),
  condIdxOf: q((s, [b, m, c, h]) => E.condIdxOf(rec(s, b), m, c, h === undefined ? undefined : { condIdx: h }),
    (s) => asked(s).flatMap((b) => [[b, s.month, undefined, condOf(s, b)], [b, s.month, pick(GRADES.slice(1)), undefined], [b, s.month + 120, undefined, undefined]])),
  condWear: q((s, [b, m]) => E.condWear(rec(s, b), m), (s) => asked(s).flatMap((b) => [[b, s.month], [b, s.month + 600]])),
  gradesAt: q((s, [x]) => E.gradesAt(x), () => [[0.25], [0.5], [0.95]]),
  initialCondIdx: q((s, [b, m, g]) => E.initialCondIdx(rec(s, b), m, g),
    (s) => asked(s).flatMap((b) => [[b, undefined, undefined], [b, s.month, "good"], [b, s.month + 300, "worn"], [b, s.month, "standard"]])),
  partDueM: q((s, [b, k, i, m]) => E.partDueM(rec(s, b), k, i, m), (s) => asked(s).flatMap((b) => PARTS.map((k) => [b, k, 0.3 + 0.6 * rand(), s.month]))),
  partEffAgeM: q((s, [b, k, i, m]) => E.partEffAgeM(rec(s, b), k, i, m), (s) => asked(s).flatMap((b) => PARTS.map((k) => [b, k, pick([0.2, 0.52, 0.8, 0.99]), s.month]))),
  partLifeM: q((s, [k, sp]) => E.partLifeM(k, sp), () => PARTS.flatMap((k) => [[k], [k, 0.25], [k, 0.95]])),
  roofLeaking: q((s, [p]) => E.roofLeaking(p), () => [[{ roof: 0.4, facade: 0.7, mech: 0.7, lobby: 0.7 }], [{ roof: 0.52, facade: 0.1, mech: 0.1, lobby: 0.1 }], [{ roof: 0.9, facade: 0.5, mech: 0.5, lobby: 0.5 }]]),
  specOfGrades: q((s, [g]) => E.specOfGrades(g), () => [[E.gradesAt(0.5)], [E.gradesAt(0.95)], [{ bones: 0.75, roof: 0.25, facade: 0.5, mech: 0.95, lobby: 0.5 }]]),
  capPlanBillMo: q((s, [r, w, m]) => E.capPlanBillMo(r, w, m), () => [[1e7, 0.0024, 1], [3.3e7, 0.004, 0.8], [0, 0.003, 1.2], [5e6, 0, 1]]),
  renovationCost: q((s, [b]) => E.renovationCost(rec(s, b), s.econ), (s) => asked(s).map((b) => [b]),
    { prep: (x) => { prepQuality(x); x.econ.costIdx *= 0.7 + 0.6 * rand(); } }),
  plateEfficiency: q((s, [p]) => E.plateEfficiency(p), () => [[300], [2500], [12000], [25000], [60000]].map(([p]) => [p])),
  rentableRatio: q((s, [p, f]) => E.rentableRatio(p, f), () => [[300], [2500, 1], [12000, 4], [12000, 9], [25000, 40], [60000], [4000, 3]]),
  rentableSf: q((s, [b]) => E.rentableSf(rec(s, b)), (s) => asked(s).map((b) => [b])),
  // ---- the land, the marks and the net worth
  resolveRec: m((s, [b]) => E.resolveRec(parcels, s, b), (s) => [...asked(s), "9999999999"].map((b) => [b])),
  bareLandRec: m((s, [b]) => E.bareLandRec(parcels, s, b), (s) => [...asked(s), "9999999999"].map((b) => [b])),
  landPsfNow: m((s, [b]) => E.landPsfNow(rec(s, b), s.econ), (s) => asked(s).map((b) => [b])),
  // the whole read: lots and buildings, with the district's land comps there or not and the seed's weight moved
  landRead: m((s, [b]) => E.landRead(rec(s, b), s.econ), (s) => [...new Set([...asked(s), ...bbls.filter((b, i) => i % 211 === 7 && parcels[b].class === "land").slice(0, 6)])].map((b) => [b]),
    { prep: (x) => { prepMarks(x); const v = rand(); if (v < 0.15) delete x.econ.landComps; else if (v < 0.85) { x.econ.landComps ??= {}; for (const d of new Set(bbls.map((b) => parcels[b].district ?? "—"))) x.econ.landComps[d] = { r: 0.6 + 0.8 * rand(), w: rand() < 0.5 ? 3 * rand() : 20 + 80 * rand(), n: 1 + Math.floor(rand() * 9) }; } if (rand() < 0.3) x.econ.landSeedW = rand() * 2; },
      copies: 3, tag: (r) => (r ? `${r.winner}${r.scheme ? ` ${r.scheme.use}${r.scheme.product ? " product" : ""}` : ", no scheme"}${r.option ? (r.option.exercise ? ", ripe" : ", waiting") : ""}` : "null") }),
  landPricesFor: m((s, [bs]) => E.landPricesFor(bs.map((b) => rec(s, b)), s.econ), (s) => [[asked(s)], [OTHER], [[]]]),
  collateralAsIs: m((s, [b, o]) => E.collateralAsIs(rec(s, b), s.econ, o), (s) => asked(s).flatMap((b) => [[b, 0], [b, 0.55], [b, 0.95], [b, 1.4]])),
  isVacantLandLoanCollateral: m((s, [b]) => E.isVacantLandLoanCollateral(s, H(s, b), rec(s, b)), (s) => held(s).map((b) => [b])),
  leasedFeeValue: m((s, [b, mo, sf]) => E.leasedFeeValue(s.groundLeases[b], E.bareLandRec(parcels, s, b), s.econ, mo, sf),
    (s) => Object.keys(s.groundLeases ?? {}).filter((b) => rec(s, b)).flatMap((b) => [[b, s.month], [b, s.month + 300, 8e4], [b, s.month, undefined]])),
  netWorth: m((s) => E.netWorth(s, parcels), () => [[]], { copies: 3 }),
  portfolioMark: m((s) => E.portfolioMark(s, parcels), () => [[]], { copies: 3 }),
  ownedHoldingValue: m((s, [b]) => E.ownedHoldingValue(s, parcels, H(s, b)), (s) => held(s).map((b) => [b])),
  // the bridges: each owned deed (a leased fee, a lot, a building in lease-up, tenants leaving); every building asked
  // about, disclosed or not, at its grade or none
  valueBridge: m((s, [b]) => E.valueBridge(s, rec(s, b), H(s, b), parcels), (s) => held(s).map((b) => [b]),
    { prep: (x) => { prepMarks(x); for (const h of Object.values(x.holdings ?? {})) { if (rand() < 0.3) h.deliveredM = x.month - Math.floor(rand() * 24); for (const t of h.tenants ?? []) if (rand() < 0.15) t.nonRenewM = x.month; } },
      tag: (r) => (r ? `bridge ${r.steps.length} steps${r.steps.some((x) => x.key === "other") ? ", other" : ""}` : "null") }),
  marketValueBridge: m((s, [b, g]) => E.marketValueBridge(s, rec(s, b), b, g, parcels),
    (s) => [...new Set([...(s.listings ?? []).slice(0, 8).map((l) => l.bbl), ...asked(s)])].flatMap((b) => [[b, undefined], [b, pick(GRADES.slice(1))]]),
    { tag: (r) => (r ? (r.parts.noi > 0 ? "income" : "stabilised") : "null") }),
  propertyTaxYr: m((s, [b]) => E.propertyTaxYr(rec(s, b), H(s, b), s.econ), (s) => held(s).map((b) => [b])),
  rentableFromSpec: q((s, [g, f]) => E.rentableFromSpec(g, f), () => [[0, 3], [-5, 1], [1e5, 1], [3e5, 12], [8e5, 0], [2e4, 3]]),
};
