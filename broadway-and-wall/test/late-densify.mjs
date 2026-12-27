// Late-century office shortage must still densify — pin on the frictional
// rail with a live startOwed book cannot freeze the wrecking ball for decades.
//
//   pnpm engine && pnpm exec node test/late-densify.mjs
import { nullTown } from "./qa/null-town.mjs";

const SEEDS = [11, 42, 12007];

async function run(seed) {
  const { rows: town } = await nullTown(seed, 1200);
  let pinLate = 0;
  let pipeMonths = 0;
  for (const e of town.slice(601)) {
    if ((e.cityVac.office ?? 1) <= e.residenceVac.office + 0.005) pinLate++;
    if (e.pipelineOffice > 5_000 || e.officeWork) pipeMonths++;
  }
  return {
    seed,
    demLate: town[1200].demolished - town[600].demolished,
    pinLatePct: pinLate / 600,
    pipeMonths,
    ST: town[1200].structTightOffice,
  };
}

let bad = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`);
  if (!ok) bad++;
};

console.log("\nLATE-CENTURY OFFICE DENSIFY\n");
const rows = [];
for (const seed of SEEDS) rows.push(await run(seed));
for (const r of rows) {
  console.log(`  seed ${r.seed}: demLate=${r.demLate}  pin=${(r.pinLatePct * 100).toFixed(0)}%  `
    + `pipeMonths=${r.pipeMonths}  ST100=${r.ST.toFixed(3)}`);
}
console.log("");

const med = (xs) => {
  const a = [...xs].sort((x, y) => x - y);
  return a[Math.floor(a.length / 2)];
};

check(med(rows.map((r) => r.demLate)) >= 40,
  `median demolitions in years 50–100 ≥ 40 (got ${med(rows.map((r) => r.demLate))})`);
check(rows.every((r) => r.demLate >= 12 || r.pipeMonths >= 240),
  "no hot seed freezes both densify and the office pipeline");
check(med(rows.map((r) => r.pipeMonths)) >= 240,
  `median months with office pipeline/live work in y50–100 ≥ 240 (got ${med(rows.map((r) => r.pipeMonths))})`);

console.log("");
process.exit(bad ? 1 : 0);
