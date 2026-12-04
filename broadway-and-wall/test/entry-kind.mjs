// A NEW FIRM'S KIND OF MONEY IS THE MECHANISM THAT RAISED IT, AND THE TOWN
// HOLDS AS MANY BUILDING LESSORS AS CENSUS CBP COUNTS (step 2b PR4).
//   pnpm engine && node test/entry-kind.mjs
//
// A first close from the town's savers is a syndicator, one the institutions
// wrote into or a spinout is a value-add fund, a distress window raises
// opportunity funds; never a builder's profile. Its leverage is its kind's
// (CAPITAL ltv), its uncalled reserve 30-50% of what it raised. A domestic
// investor (a first close, a spinout, an heir, a family split) enters only
// while the town has a seat under the CBP count (investorSeats), and the
// street's ceiling starts from the street the town opened with (firmLive0).
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, bbls, adjacency } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (c, m) => { console.log(`  ${c ? "OK  " : "FAIL"}  ${m}`); if (!c) fails++; };
const RAISED = new Set(["syndicator", "value_add_fund", "opportunity_fund"]);
const domestic = (r) => !r.builderProf && !r.wave && E.sourceOf(r) !== "land_fund";

const months = Number(process.env.MONTHS ?? 36);
for (const seed of [7101]) {
  console.log(`\nseed ${seed}, ${months} months`);
  const parcels = JSON.parse(JSON.stringify(P0));
  let g = E.firstListings(E.newGame(seed, parcels, 2_500_000), parcels, bbls);
  const live0 = g.rivals.filter((r) => r.failedM === undefined && r.retiredM === undefined).length;
  ok(g.firmLive0 === live0, `the street opens with ${live0} firms and builders, the ceiling's base (firmLive0 ${g.firmLive0})`);
  ok(E.firmCeiling(g) >= Math.min(150, Math.max(100, live0)), `the ceiling (${E.firmCeiling(g)}) is not under the street it opened with`);
  let overCap = 0, entered = 0, reserveBad = 0;
  for (let m = 0; m < months; m++) {
    const seats = E.investorSeats(g);
    const n0 = g.rivals.length;
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    const born = g.rivals.slice(n0).filter(domestic);
    entered += born.length;
    if (born.length && seats <= 0) overCap++;
    // the reserve: each fund's own place in 30-50% of its first close (founding "uncalled"); calls only burn it
    for (const r of born) if (r.fundSize > 0 && !((r.uncalled ?? 0) <= Math.round(r.fundSize * (0.30 + 0.20 * E.founding(g, r.id, "uncalled"))) + 1)) reserveBad++;
  }
  ok(overCap === 0, `no domestic investor entered without a seat under the CBP count (${entered} entered)`);
  ok(reserveBad === 0, "a new fund's uncalled is its own place in 30-50% of its first close");
  // the first closes and spinouts this run raised (heirs and family splits raise nothing)
  const raised = g.rivals.filter((r) => r.bornM > 0 && domestic(r) && r.fundSize > 0);
  const kinds = {};
  let badKind = 0, badLtv = 0, builderShape = 0;
  for (const r of raised) {
    kinds[r.capital] = (kinds[r.capital] ?? 0) + 1;
    if (!RAISED.has(r.capital)) badKind++;
    const [lo, hi] = E.capitalRow(r.capital ?? "syndicator").ltv;
    if (!(r.targetLtv >= lo - 1e-9 && r.targetLtv <= hi + 1e-9)) badLtv++;
    if (r.builderProf || E.capitalRow(r.capital ?? "syndicator").build !== "none" && r.capital !== "value_add_fund" && r.capital !== "opportunity_fund") builderShape++;
  }
  console.log(`  raised firms by kind: ${JSON.stringify(kinds)}`);
  ok(badKind === 0, "every first close is a syndicator, a value-add fund or an opportunity fund");
  ok(badLtv === 0, "every new fund's leverage is inside its kind's range");
  ok(builderShape === 0, "no investor entry is cast as a builder");
  const wave = g.rivals.filter((r) => r.wave);
  ok(wave.every((r) => r.capital === "cross_border"), `the capital wave's funds are cross-border money (${wave.length})`);
}

console.log(fails ? `\n${fails} FAIL` : "\nentry-kind: all OK");
process.exit(fails ? 1 : 0);
