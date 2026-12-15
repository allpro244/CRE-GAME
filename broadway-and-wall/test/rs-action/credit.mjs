// THE PLAYER'S ACTIONS IN RUST, the money screens' small reads: the line, the facility's pool, the desks' pricing and
// condition, the sponsor's record, the private book (engine-rs actions/credit.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps.
import { ACTIONS, E, parcels, rand } from "./common.mjs";

/**
 * States for the money reads: a live facility (debt's facilityState), the line drawn or pinned at a failed bank, the
 * sponsor's record marked (a deficiency, a seizure, a payoff at a discount, a forced sale; fresh or a decade old),
 * privately written notes (debt's privateState), a deed's loan in interest-only or amortising.
 */
function creditState(x) {
  if (rand() < 0.5) ACTIONS.facilityState(x);
  if (rand() < 0.4) ACTIONS.privateState(x);
  const m = x.month;
  const kinds = ["deficiency", "seized", "dpo", "forced"];
  const n = Math.floor(rand() * 4);
  x.sponsor = { ...(x.sponsor ?? {}), events: [...(x.sponsor?.events ?? [])] };
  for (let i = 0; i < n; i++) x.sponsor.events.push({ m: m - Math.floor(rand() * 140), kind: kinds[Math.floor(rand() * 4)], address: `${i} Record Row`, amount: Math.round(3e6 * rand()) });
  if (rand() < 0.3) x.loc = { ...(x.loc ?? {}), balance: Math.round(5e6 * rand()) };
  const banks = (x.lenders ?? []).filter((l) => l.kind === "bank");
  if (banks.length && rand() < 0.3) x.loc = { ...(x.loc ?? {}), lender: banks[Math.floor(rand() * banks.length)].name };
  if (banks.length > 1 && rand() < 0.2) banks[0].failedM = m - 2;
  // every bank failed and the line pinned to none: no desk writes it
  if (rand() < 0.15) { for (const l of banks) l.failedM = m - 3; if (x.loc) delete x.loc.lender; }
  for (const h of Object.values(x.holdings ?? {})) if (h.loan && rand() < 0.4) h.loan.ioUntilM = m + Math.floor(rand() * 24) - 6;
}
const held = (s) => Object.keys(s.holdings ?? {});
const pool = (s) => [...new Set([...(s.facility?.bbls ?? []), ...held(s).slice(0, 2), "0-none"])];

export default {
  cityLoanBook: { read: true, noWhy: true, ts: (s) => E.cityLoanBook(s, parcels), prep: (x) => { creditState(x); if (rand() < 0.5) ACTIONS.workoutState(x); }, cases: () => [[]] },
  fundableNow: { read: true, noWhy: true, ts: (s, a) => E.fundableNow(s, parcels, ...a), prep: creditState, cases: () => [[], [{ allowLoc: false }], [{ allowLoc: true }]] },
  lineCovenant: { read: true, noWhy: true, ts: (s) => E.lineCovenant(s, parcels), prep: creditState, cases: () => [[]] },
  lineLender: { read: true, refused: (r) => r === null, ts: (s) => E.lineLender(s) ?? null, prep: creditState, cases: () => [[]] },
  allocatedAmount: { read: true, noWhy: true, ts: (s, [b]) => E.allocatedAmount(s, parcels, b), prep: creditState, cases: (s) => pool(s).map((b) => [b]) },
  releaseCost: { read: true, noWhy: true, ts: (s, [b]) => E.releaseCost(s, parcels, b), prep: creditState, cases: (s) => pool(s).map((b) => [b]) },
  pledged: { read: true, refused: (r) => !r, ts: (s, [b]) => E.pledged(s, b), prep: creditState, cases: (s) => pool(s).map((b) => [b]) },
  appetiteAdvance: { read: true, noWhy: true, ts: (s, [x]) => E.appetiteAdvance(x), cases: () => [0, 0.3, 0.9, 1, 1.2, -0.5].map((x) => [x]) },
  costFloor: { read: true, refused: (r) => r === null, ts: (s, [k, c, el]) => (s.econ.deskPx?.[k] ? E.costFloor(s.econ.deskPx[k], c, el) : null),
    cases: (s) => [...Object.keys(s.econ.deskPx ?? {}).slice(0, 3), "Nobody"].flatMap((k) => ["income", "construction", "land", "junior"].flatMap((c) => [[k, c], [k, c, 0.4]])) },
  lossClassOf: { read: true, noWhy: true, ts: (s, [p]) => E.lossClassOf(p), cases: () => [...E.PRODUCTS.map((p) => [{ id: p.id, mezz: p.mezz, bridge: p.bridge }]), [{ id: "tideLand" }], [{ id: "x", mezz: 1 }], [{ id: "x", bridge: 0 }]] },
  recastPayment: { read: true, refused: (r) => r === null, ts: (s, [b, m]) => { const l = s.holdings[b]?.loan; return l ? E.recastPayment({ ...l }, m) : null; }, prep: creditState,
    cases: (s) => [...held(s), "0-none"].flatMap((b) => [[b, s.month], [b, s.month + 30]]) },
  privateBookFace: { read: true, noWhy: true, ts: (s) => E.privateBookFace(s), prep: creditState, cases: () => [[]] },
  deskCondition: { read: true, refused: (r) => r === null, ts: (s, [n]) => { const l = (s.lenders ?? []).find((x) => x.name === n); return l ? E.deskCondition(l) : null; }, prep: creditState,
    cases: (s) => [...(s.lenders ?? []).map((l) => l.name), "Nobody"].map((n) => [n]) },
  sponsorStanding: { read: true, noWhy: true, ts: (s) => E.sponsorStanding(s), prep: creditState, cases: () => [[]] },
};
