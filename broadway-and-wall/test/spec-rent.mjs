// BUILD QUALITY MOVES RENT, AND COST STILL MOVES MORE.
//
//   pnpm engine && node test/spec-rent.mjs
//
// The specification slider used to move hard cost ±31% and day-one rent not
// at all, because every new building opened "good". Class A vs B asking-rent
// spreads run 8–15%; spec 0..1 maps onto ±10% around mid-spec. Trophy still
// costs more than it rents — the slight advantage is the rent, a small cap
// tightener, and slower wear, not a YoC win for gold-plated bones.
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));

const { parcels, bbls } = loadCity(0, E.normalizeParcels);
const g = E.firstListings(E.newGame(550991, parcels), parcels, bbls);

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log("\nSPECIFICATION → RENT\n");

for (const k of ["office", "multifamily", "industrial", "retail"]) {
  check(Math.abs(E.specRentMult(0.5, k) - 1) < 1e-9, `${k}: mid-spec is 1.00× rent`);
  const t = E.specRentMult(0.95, k), v = E.specRentMult(0.15, k);
  check(t > 1.1 && t < 1.25 && v < 1 && v > 0.8, `${k}: Trophy ${((t - 1) * 100).toFixed(1)}%, Value ${((v - 1) * 100).toFixed(1)}% over Standard`);
}
check(E.specRentMult(0.95, "office") > E.specRentMult(0.95, "industrial"), "an office's spec is worth more rent than a shed's");

let rec = null;
for (const b of bbls) {
  const r = E.resolveRec(parcels, g, b);
  if (!r || r.class === "land" || !r.lotArea || r.lotArea < 6000) continue;
  rec = r;
  break;
}
if (!rec) throw new Error("need a lot for the spec rent fixture");

const office = (buildSpec) => ({ ...rec, class: "office", mix: undefined, bldgArea: 80_000, floors: 8, buildSpec });
/** the town's rent for the lot when `r` stands on it */
const rentOf = (r, grade) => {
  const was = parcels[rec.bbl];
  parcels[rec.bbl] = r;
  try { return E.marketRentPsfYr(E.resolveRec(parcels, g, rec.bbl), g.econ, grade); } finally { parcels[rec.bbl] = was; }
};
const cheap = office(0.2), mid = office(0.5), trophy = office(0.8);

const rCheap = rentOf(cheap, "good");
const rMid = rentOf(mid, "good");
const rTrophy = rentOf(trophy, "good");
const rentSpread = rTrophy / rCheap;
const costSpread = E.specCostMult(0.8) / E.specCostMult(0.2);
// The cap a trophy trades at is what its bidders pay (propmarket.ts): the same
// firm, underwriting both, pays a lower yield for the bones that need less
// capital plan. (The appraiser's spec adjustment is learned from the prints.)
const firm = (g.rivals ?? []).find((r) => r.capital === "core_open_end") ?? g.rivals[0];
const bidYield = (r) => {
  // nothing disclosed on a made-up deed; one key for the committee's misread.
  // stabilised, so the made-up deed's in-place roll does not enter
  const bid = E.stabilisedBid(g, firm, { ...r, bbl: "fixture" }, "good");
  return { cap: (bid.noiYr / bid.price) * 100, kept: ((bid.noiYr - bid.capexYr) / bid.price) * 100 };
};
const { cap: capCheap, kept: keptCheap } = bidYield(cheap);
const { cap: capTrophy, kept: keptTrophy } = bidYield(trophy);

check(rTrophy > rMid && rMid > rCheap, `rent rises with spec  (${rCheap.toFixed(2)} → ${rMid.toFixed(2)} → ${rTrophy.toFixed(2)})`);
check(rTrophy / rMid > 1.04 && rTrophy / rMid < 1.25, `trophy vs mid is a Class A/B rent band, not a doubling (${((rTrophy / rMid - 1) * 100).toFixed(1)}%)`);
check(costSpread > rentSpread, `cost still moves more than rent  (cost ×${costSpread.toFixed(3)} vs rent ×${rentSpread.toFixed(3)})`);
// (the difference is the capital plan and nothing else. It was held under half a point, but a plan costs dollars a foot, so
// the points it takes go by the town's rents: 0.26 at $19 a foot on 24 December, 0.55 to 0.60 at $15 since #2088. What is
// left to the owner after the plan it buys at one yield)
check(capTrophy < capCheap, `a bidder's yield on trophy bones is a little tighter (${capTrophy.toFixed(2)} vs ${capCheap.toFixed(2)})`);
check(Math.abs(keptTrophy - keptCheap) < 0.1, `and only by the capital plan: after it, one yield for both (${keptTrophy.toFixed(2)} vs ${keptCheap.toFixed(2)})`);

// Existing stock without a spec stamp must not silently reprice.
const raw = { ...rec, buildSpec: undefined };
const stamped = { ...rec, buildSpec: 0.5 };
check(Math.abs(rentOf(raw, "standard") - rentOf(stamped, "standard")) < 1e-9,
  "unstamped stock rents as mid-spec");

console.log("");
process.exit(bad ? 1 : 0);
