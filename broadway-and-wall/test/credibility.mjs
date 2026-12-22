// CREDIBILITY FROM THE DATA (competitor rebuild step 9, PR 9.06; design
// step9-final §5): the Bühlmann-Straub estimators on hand-built groups.
//   pnpm engine && node test/credibility.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
let fails = 0;
const ok = (name, cond, detail = "") => { if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const near = (a, b, t = 1e-9) => Math.abs(a - b) <= t;
// Pure sums, but the engine answers only with a game held.
const { loadCity } = await import(join(HERE, "city.mjs"));
E.sync(E.newGame(12007, loadCity(0, E.normalizeParcels).parcels));

// Two groups, unit weights: means 2 and 6, within variance 1 each.
{
  const c = E.credibilityK([{ x: [1, 2, 3], w: [1, 1, 1] }, { x: [5, 6, 7], w: [1, 1, 1] }]);
  // v = (2 + 2) / (2 + 2) = 1; between: 3·4 + 3·4 = 24, minus (r−1)v = 23, over w − Σw²/w = 6 − 3 = 3
  ok("within variance", near(c.v, 1), `v ${c.v}`);
  ok("between variance (unbiased)", near(c.a, 23 / 3), `a ${c.a}`);
  ok("k = v / a", near(c.k, 3 / 23), `k ${c.k}`);
  ok("Z = w / (w + k)", near(c.Z[0], 3 / (3 + 3 / 23)));
}
// Groups that do not differ beyond their noise: a = 0, no credibility.
{
  const c = E.credibilityK([{ x: [1, 3], w: [1, 1] }, { x: [1, 3], w: [1, 1] }]);
  ok("no between-group spread: a = 0, k infinite, Z = 0", c.a === 0 && c.k === Infinity && c.Z.every((z) => z === 0));
}
// The plain variance ratio and the weight.
{
  ok("σ²/τ²", near(E.varianceRatioK(0.04, 0.01), 4));
  ok("nothing moved: the survey is the truth", E.varianceRatioK(0.04, 0) === Infinity && E.credWeight(10, Infinity) === 0);
  ok("n / (n + k)", near(E.credWeight(4, 4), 0.5) && E.credWeight(0, 1) === 0);
}
console.log(fails ? `\ncredibility: ${fails} failed` : "\ncredibility: all checks pass");
process.exit(fails ? 1 : 0);
