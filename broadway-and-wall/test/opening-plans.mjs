// THE OPENING HAS THE SITES SIGNED FOR IN ITS LAST THREE MONTHS (step 7 PR 7.05).
//
//   node test/opening-plans.mjs
//
// seedOpeningPipeline seeds the schemes decided in the last 3 months and not yet
// started, so the first months have ground to break (before: plans went
// 4 -> 31 over the first year and flats under construction fell from 2.63%
// to 0.24% before the wave).
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
const g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
const plans0 = g.cityPlans ?? [];
ok(plans0.length > 0, `the town opens with ${plans0.length} plans on file`);
ok(plans0.every((p) => p.decidedM <= 0 && p.breakM >= 1), "each was decided before the opening and breaks ground after it");
const breaks = plans0.map((p) => p.breakM).sort((a, b) => a - b);
ok(breaks.length < 2 || breaks[breaks.length - 1] > breaks[0], `ground-breaks staggered over the contracts (months ${breaks[0]}..${breaks[breaks.length - 1]})`);
process.exit(fails ? 1 : 0);
