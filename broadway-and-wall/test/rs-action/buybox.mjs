// THE PLAYER'S ACTIONS IN RUST, the buy box (buybox.ts; engine-rs actions/buybox.rs): this module's entries in
// test/rs-action.mjs's ACTIONS, with their states' preps. Read only.
import { bbls, E, held, OTHER, parcels, rand, rec } from "./common.mjs";

const LAND = bbls.filter((b) => parcels[b].class === "land" && !(parcels[b].bldgArea > 0)).filter((_, i) => i % 37 === 4).slice(0, 8);
const BOXES = [undefined, {}, { uses: [] }, { uses: ["office"] }, { uses: ["retail", "multifamily"], minCap: 6 }, { minCap: 4.5 }, { maxAsk: 5e6 }, { land: true }, { land: true, uses: ["industrial"] }, { maxAsk: 0, minCap: 0 }];
// THE BUY-BOX STATES: a box of each kind (none, uses, a yield floor, a ticket ceiling, land only, land and a use); a lot
// with a crane on it, the city's dirt, a landmarked lot
function boxPrep(x) {
  const b = BOXES[Math.floor(rand() * BOXES.length)];
  if (b) x.buyBox = b; else delete x.buyBox;
  if (rand() < 0.3) (x.cityJobs ??= []).push({ bbl: LAND[0], use: "office", sf: 1e4, floors: 3, startM: x.month - 1, deliverM: x.month + 9 });
  if (rand() < 0.3) (x.civicLand ??= {})[LAND[1]] = { kind: "park", fromM: x.month - 5 };
  if (rand() < 0.3) (x.landmarks ??= {})[LAND[2]] = x.month - 2;
}
const asks = (s) => [...s.listings.slice(0, 8).map((l) => [l.bbl, l.ask]), ...LAND.flatMap((b) => [[b, 1e5], [b, 2e6], [b, 2e7]]), ...held(s).slice(0, 2).map((b) => [b, 3e6])];
const q = (ts, cases, extra = {}) => ({ read: true, noWhy: true, ts, cases, prep: boxPrep, ...extra });

export default {
  buyBoxSet: q((_s, [b]) => E.buyBoxSet(b), () => BOXES.map((b) => [b])),
  inBuyBox: q((s, a) => E.inBuyBox(s, parcels, ...a), asks),
  suggestBuyBox: q((s) => E.suggestBuyBox(s, parcels), () => [[]]),
  isOpenSite: q((s, a) => E.isOpenSite(s, parcels, ...a), (s) => [...LAND, ...held(s).slice(0, 2), ...OTHER, s.listings[0]?.bbl].filter(Boolean).map((b) => [b])),
  landPencils: q((s, [b, ask]) => E.landPencils(rec(s, b), s.econ, ask), () => LAND.flatMap((b) => [[b, 0], [b, 1e5], [b, 1.5e6], [b, 2e7]])),
  sitesThatPencil: q((s, a) => E.sitesThatPencil(s, parcels, ...a), () => [[], [3]]),
};
