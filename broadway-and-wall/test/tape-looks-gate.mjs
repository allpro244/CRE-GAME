// STEP 6.25'S GATE: DOES CAPPING TAPE VALUATIONS AT A TEAM'S LOOKS EMPTY ROOMS?
//
// propmarket.ts tapeLook caps each sheeted firm's valuations of marketed
// listings at its team's looks a month (teamOf L), sticky on listings it has
// read, re-read on a price cut. It lands (tapeLooks.on = true) only if, against
// the uncapped tape, the rooms without a bid do not rise and the median best
// bid over appraisal does not fall (the #834 test). This runs the same town
// with the cap off and on and prints both, for re-measuring when the town's
// listing volume moves.
//
//   pnpm engine && node test/tape-looks-gate.mjs [seed] [months]
//
// Each snapshot month the room of every building on the tape is struck on a
// copy of the state, at the start of that firm's month of looks.
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels, bbls, adjacency } = loadCity(0, E.normalizeParcels);
const seed = Number(process.argv[2] ?? 12007);
const months = Number(process.argv[3] ?? 36);
const SNAP = [6, 12, 24, 36].filter((m) => m <= months);

function run(on) {
  E.tapeLooks.on = on;
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  const tape = []; let rooms = 0, zero = 0; const ratio = [];
  for (let m = 1; m <= months; m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (!SNAP.includes(m)) continue;
    const c = structuredClone(g);
    for (const r of c.rivals) if (r.looks) r.looks.m = -1;
    tape.push(c.listings.length);
    for (const li of c.listings) {
      const rec = E.resolveRec(parcels, c, li.bbl);
      if (!rec || rec.class === "land" || !(rec.bldgArea > 0)) continue;
      const rd = E.bidRound(c, parcels, rec, { ...li, tape: true });
      rooms++;
      if (!rd.bids.length) { zero++; continue; }
      const appr = E.marketAppraisal(c, rec, li.bbl, E.gradeOf(c, rec), parcels);
      if (appr > 0) ratio.push(Math.max(...rd.bids.map((b) => b.bid)) / appr);
    }
  }
  ratio.sort((a, b) => a - b);
  return { rooms, zero, zeroShare: zero / Math.max(1, rooms), med: ratio[ratio.length >> 1] ?? 0, tape };
}

const off = run(false), on = run(true);
E.tapeLooks.on = false;
const line = (k, x) => console.log(`  ${k}  rooms ${x.rooms}, no bid ${x.zero} (${(100 * x.zeroShare).toFixed(1)}%), median best bid / appraisal ${x.med.toFixed(2)}, listings on the tape ${x.tape.join(" / ")}`);
console.log(`seed ${seed}, months ${SNAP.join("/")}`);
line("off", off);
line("on ", on);
const pass = on.zeroShare <= off.zeroShare && on.med >= off.med;
console.log(pass ? "GATE PASSES: the cap may land (tapeLooks.on = true)" : "GATE FAILS: the cap stays off");
