// THE PLAYER'S ACTIONS IN RUST, the city's small reads: City Hall's budget and debt, the central bank's chair, a
// block's and a district's keys, months of supply, a deed's concession package and supportable occupancy, the city's
// land (engine-rs actions/city.rs): this module's entries in test/rs-action.mjs's ACTIONS, with their states' preps.
import { bbls, E, held, OTHER, parcels, rand } from "./common.mjs";

const USES = ["office", "retail", "industrial", "multifamily"];
/** States for the city reads: a fiscal year closed or not, bonds of each kind, lots taken by the city, a market's stock thin. */
function cityState(x) {
  const g = x.econ.gov;
  if (g && rand() < 0.4) delete g.lastFy;
  if (g && rand() < 0.4) g.bonds = [...(g.bonds ?? []), { face: Math.round(2e7 * rand()), coupon: 0.04, matM: x.month + 12, kind: "note" }];
  for (const b of bbls.filter((_, i) => i % 211 === 7).slice(0, 3)) if (rand() < 0.5) (x.civicLand ??= {})[b] = { kind: "park", fromM: x.month - 2 };
  if (rand() < 0.3) for (const k of USES) if (x.econ.stock?.[k] !== undefined && rand() < 0.4) x.econ.stock[k] = 0;
}
/** cityState, and a register with no mainland market, or none at all (an old save). */
function hhState(x) {
  cityState(x);
  if (x.households && rand() < 0.4) delete x.households.mk;
  else if (rand() < 0.12) delete x.households;
}
const civic = (s) => [...Object.keys(s.civicLand ?? {}).slice(0, 3), ...held(s).slice(0, 2), ...OTHER];

export default {
  revTotal: { read: true, refused: (r) => r === null, ts: (s, [k]) => (s.econ.gov?.[k] ? E.revTotal(s.econ.gov[k]) : null), prep: cityState, cases: () => [["lastFy"], ["mo"], ["fy"], ["none"]] },
  opSpend: { read: true, refused: (r) => r === null, ts: (s, [k]) => (s.econ.gov?.[k] ? E.opSpend(s.econ.gov[k]) : null), prep: cityState, cases: () => [["lastFy"], ["mo"], ["fy"], ["none"]] },
  cityDebt: { read: true, noWhy: true, ts: (s, a) => (s.econ.gov ? E.cityDebt(s.econ.gov, ...a) : null), prep: cityState, cases: () => [[], ["note"], ["state"], ["bond"]] },
  chairStance: { read: true, noWhy: true, ts: (s, [r]) => E.chairStance(r), cases: () => [0.5, 0.8, 0.79, 1, 1.25, 1.26, 2, NaN].map((r) => [r]) },
  blockKey: { read: true, noWhy: true, ts: (s, [r]) => E.blockKey(r), cases: () => [...bbls.filter((_, i) => i % 401 === 3).slice(0, 4).map((b) => [{ district: parcels[b].district, block: parcels[b].block }]), [{ block: "12" }], [{ district: "", block: "9" }]] },
  legDemand: { read: true, noWhy: true, ts: (s, [l]) => E.legDemand(l), cases: () => [[{ sf: 0, occSf: 0, rentSum: 0, demandSum: 5, lots: 0 }], [{ sf: 1e5, occSf: 8e4, rentSum: 3e6, demandSum: 6.2e6, lots: 4 }], [{ sf: -1, demandSum: 3 }]] },
  monthsOfSupply: { read: true, refused: (r) => r === null, ts: (s, [k]) => E.monthsOfSupply(s.econ, k), prep: cityState, cases: () => USES.map((k) => [k]) },
  currentPackage: { read: true, refused: (r) => r === null, ts: (s, [b, u]) => (s.holdings[b] ? E.currentPackage(s.econ, s.holdings[b], u) : null), prep: cityState,
    cases: (s) => [...held(s), "0-none"].flatMap((b) => USES.map((u) => [b, u])) },
  supportableOcc: { read: true, refused: (r) => r === null, ts: (s, [b, u]) => { const r = E.resolveRec(parcels, s, b); return r ? E.supportableOcc(s.econ, r, u) : null; }, prep: cityState,
    cases: (s) => [...held(s), ...OTHER, "0-none"].flatMap((b) => [[b], ...USES.map((u) => [b, u])]) },
  payInDollars: { read: true, refused: (r) => r === null, ts: (s) => E.payInDollars(s), prep: hhState, cases: () => [[]] },
  mainlandStats: { read: true, refused: (r) => r === null, ts: (s) => E.mainlandStats(s), prep: hhState, cases: () => [[]] },
  blockReport: { read: true, refused: (r) => r === null, ts: (s, [b]) => E.blockReport(s, parcels, b), prep: cityState,
    cases: (s) => [...new Set([...held(s), ...OTHER, ...bbls.filter((_, i) => i % 97 === 3).slice(0, 8)].map((b) => parcels[b]?.block).filter(Boolean)), "no-such-block"].map((k) => [k]) },
  economyByIndustry: { read: true, refused: (r) => r === null, ts: (s) => E.economyByIndustry(s), cases: () => [[]] },
  firmBooks: { read: true, refused: (r) => r === null, ts: (s, [id]) => E.firmBooks(s, id),
    cases: (s) => { const ids = s.economy?.f?.id ? [...s.economy.f.id].filter((x) => x >= 0).slice(0, 6) : []; return [...ids, -12345].map((id) => [id]); } },
  firmLinks: { read: true, refused: (r) => !r.customers.length && !r.suppliers.length, ts: (s, [id]) => E.firmLinks(s, id),
    cases: (s) => { const lk = s.economy?.lk; const ids = lk?.s ? [...new Set([...lk.s].slice(0, 4).concat([...lk.c].slice(0, 4)))] : []; return [...ids, -12345].map((id) => [id]); } },
  isCivicLand: { read: true, refused: (r) => !r, ts: (s, [b]) => E.isCivicLand(s, b), prep: cityState, cases: (s) => civic(s).map((b) => [b]) },
};
