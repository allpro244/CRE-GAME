// THE COMMITMENT IS A LAND CONTRACT (step 7 PR 7.12).
//
//   pnpm engine && node test/land-contract.mjs [months]
//
// A firm's plan on a private holder's lot carries a PSA closing at breakM:
// price at today's land basis (or the runner-up's limit), a deposit paid to
// the holder at signing. At breakM the firm closes iff max(B, W, S) >= price -
// deposit, and starts iff B >= max(W, S). Reports contracts signed, starts,
// walks, lots closed and held, and the share of plans that start.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const MONTHS = Number(process.argv[2] ?? 48);
let fails = 0;
const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"}  ${m}`); if (!c) fails++; };
let g = E.firstListings(E.newGame(12007, parcels), parcels, bbls);
const signed = new Map();
let starts = 0, walks = 0, depBad = 0, lastM = -Infinity;
for (let m = 0; m < MONTHS; m++) {
  for (const p of g.cityPlans ?? []) if (p.contract && !signed.has(p.bbl + ":" + p.decidedM)) {
    signed.set(p.bbl + ":" + p.decidedM, p);
    if (p.decidedM > 0 && p.firmId && !(p.contract.deposit > 0)) depBad++;
    if (p.contract.price > p.contract.limit + 1) depBad++;
  }
  g = E.advanceMonth(g, parcels, bbls, adjacency);
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  let top = lastM;
  for (const o of g.econ.planOutcomes ?? []) if (o.m > lastM) { o.started ? starts++ : walks++; top = Math.max(top, o.m); }
  lastM = top;
}
const held = (g.firmLog ?? g.firmlog ?? []).filter?.((x) => /holds it for a later start/.test(x.text)).length ?? "?";
console.log(`      ${MONTHS} months: ${signed.size} contracts signed; ${starts} started, ${walks} not (rho ${(starts / Math.max(1, starts + walks)).toFixed(2)}); held after closing ${held}`);
ok(signed.size > 0, "firms sign land contracts on holders' lots");
ok(depBad === 0, "every firm's contract after the opening carries a deposit, at a price within its limit");
ok(starts > 0, "contracted plans start");
process.exit(fails ? 1 : 0);
