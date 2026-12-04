// AN INSURED LOSS IS REBUILT ON ITS SOURCE'S TIMING (step 7 PR 7.03).
//
//   pnpm engine && node test/casualty-rebuild.mjs
//
// casualty.ts: a replaced building completes REPLACE_M (46, Comerio & Blecher
// 2010) after the loss. The wait to groundbreak is REPLACE_M less the class's
// middle build time [D], the same for every deed: no hash, no draw. Checks the
// timing on a lost building of every class, that two deeds lost in one month
// break ground together, and that the market's pipeline carries the rebuild.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls } = loadCity(0, E.normalizeParcels);

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`); if (!cond) fails++; };
const REPLACE_M = 46;
const g = E.newGame(12007, parcels);
for (const k of ["office", "retail", "industrial", "multifamily"]) {
  const lots = bbls.filter((b) => { const r = E.resolveRec(parcels, g, b); return r && r.class === k && r.bldgArea > 0 && !g.holdings?.[b]; }).slice(0, 2);
  if (lots.length < 2) { console.log(`skip  ${k}: fewer than two buildings`); continue; }
  const [b0, b1] = E.BUILD_MONTHS[k] ?? [12, 24];
  const buildM = Math.round((b0 + b1) / 2);
  const cs = lots.map((b) => E.casualtyLoss(g, parcels, b));
  ok(cs.every((c) => c && c.groundM === g.month + Math.max(0, REPLACE_M - buildM)), `${k}: groundbreak ${cs[0]?.groundM - g.month} months after the loss (46 - build ${buildM})`);
  ok(cs.every((c) => c.deliverM - g.month === Math.max(REPLACE_M, buildM)), `${k}: rebuilt ${cs[0].deliverM - g.month} months after the loss`);
  ok(cs[0].groundM === cs[1].groundM, `${k}: two deeds lost in one month break ground together`);
  ok(lots.every((b) => (g.cityJobs ?? []).some((j) => j.bbl === b && j.startM === cs[0].groundM)), `${k}: each rebuild is a city job from its groundbreak`);
}
console.log(fails ? `${fails} FAIL` : "casualty-rebuild: all PASS");
process.exit(fails ? 1 : 0);
