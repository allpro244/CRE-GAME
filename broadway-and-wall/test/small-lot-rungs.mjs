// THE LAND MARKET SEES THE LOW-RISE SCHEMES THE DESK CAN DRAW.
//
// On a small fringe lot the building that pencils, if any does, is a one-
// storey box or a walk-up: no lift below five storeys on a small plate, no
// stair at all on one (land/value.rs `vertical_core_sf`). The Develop desk could
// always draw those; the land residual only asked 8 / 14 / envelope storeys
// of office and flats and the two-storey cap of shops and sheds. So on 41 of
// 721 vacant 3-8k sf lots (two seeds, year 10, tools/smalllot-lines.mjs) the
// desk found a scheme with a positive residual where the tape said no
// builder would bid — one quantity, two answers, CLAUDE.md fake #3.
//
// This asks the desk, at the residual's own coverage and envelope, for every
// use at 1, 2 and 4 storeys, and requires the engine's builder
// bid to be at least what the best of them can pay for the dirt.
//
//   node test/small-lot-rungs.mjs
import { fixtureEngine } from "./fixture-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(join(HERE, "city.mjs"));
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);

const SEEDS = (process.env.SEEDS ?? "550991,12007").split(",").map(Number);
const MONTHS = (process.env.MONTHS ?? "0,72").split(",").map(Number);
const USES = ["office", "multifamily", "retail", "industrial"];

console.log("\nSMALL-LOT RUNGS — the residual prices the one-to-four storey schemes the desk can build\n");
let lots = 0, lowWins = 0, bad = 0, worst = { gap: 0, what: "" };
for (const seed of SEEDS) {
  const parcels = JSON.parse(JSON.stringify(P0));
  let g = E.firstListings(E.newGame(seed, parcels), parcels, bbls);
  let m = 0;
  for (const M of MONTHS) {
    g = E.playMonths(g, parcels, bbls, adjacency, M - m); m = M;
    const carried = new Map(), carry = (n) => carried.get(n) ?? carried.set(n, E.landCarryFactor(g, n)).get(n);
    const asked = [];   // the lots a low-rise scheme can pay for, and the best of them
    E.reading(g, () => { for (const bbl of bbls) {
      const rec = E.resolveRec(parcels, g, bbl);
      if (!rec || rec.class !== "land" || !(rec.lotArea > 0) || rec.lotArea > 8_000 || g.developments?.[bbl]) continue;
      const far = E.farMaxFor(rec) * E.envelopeRealisation(g, rec) * Math.min(1, Math.max(0.15, g.econ.infillShare ?? 1));
      let desk = -Infinity, deskWhat = "";
      for (const use of USES) {
        for (const fl of [1, 2, 4]) {
          if ((use === "retail" || use === "industrial") && fl > 2) continue;
          // The use's own coverage limit — the one the desk and the residual share.
          const cov = Math.min(far, fl * E.MAX_COVERAGE[use]) / fl;
          if (!(cov > 0)) continue;
          // At the site's own cost — since #822 (d89972c9) the land market
          // prices each lot at its site's construction draw, the same one the
          // desk books by default (see residual-recon.mjs, "AT THE SITE'S OWN
          // COST"). It used to pin { costMult: 1 } (the town's median bid).
          const p = E.planDevelopment(g, parcels, bbl, use, fl, cov, "gmp", undefined, {}, undefined, 0.5, 0);
          if (!p || !(p.requiredYield > 0) || p.floors !== fl) continue;
          const nonLand = p.basisTotal - p.landBasis - p.landCarry;
          // The residual's own formula (value.ts nowTotal): the income the
          // lease-up gives up is a cost of the scheme the dirt is priced on
          // (c5c390b5, #830, proforma.ts leaseUpForgone).
          const psf = (p.stabNoi / (p.requiredYield / 100) - nonLand - (p.leaseUpForgone ?? 0)) / (1 + carry(p.months)) / rec.lotArea;
          if (psf > desk) { desk = psf; deskWhat = `${use} ${fl}fl @${(cov * 100).toFixed(0)}%`; }
        }
      }
      if (desk > 0) asked.push({ bbl, rec, desk, deskWhat });
    } });
    {
      // The build-now residual: the desk prices building TODAY, so the tape is
      // asked the same question with the redevelopment queue's positions
      // emptied (its absorption rate kept) — see residual-recon.mjs.
      // Both queue reads are emptied — this year's and the one it is gliding
      // from (value.ts queueFactor blends them over the year); emptying only
      // this year's left last year's wait on a few big office schemes.
      const emptyQ = (Q) => Object.fromEntries(Object.entries(Q ?? {}).map(([u, q]) => [u, { ...q, psf: [], ahead: [] }]));
      const nowEcon = { ...g.econ, landQueue: emptyQ(g.econ.landQueue), landQueuePrev: emptyQ(g.econ.landQueuePrev) };
      const now = { ...g, econ: nowEcon };
      E.reading(now, () => { for (const { bbl, rec, desk, deskWhat } of asked) {
      lots++;
      const read = E.landRead(E.resolveRec(parcels, now, bbl), nowEcon);
      if (read.scheme && read.scheme.floors <= 4) lowWins++;
      // The desk quotes its own lender file; the residual the market's. ±3% is
      // the tolerance residual-recon already holds the two to.
      const gap = desk - Math.max(0, read.builder) * 1.03;
      if (gap > 0.5) {
        bad++;
        if (gap > worst.gap) worst = { gap, what: `seed ${seed} m${M} ${bbl} lot ${rec.lotArea} ${rec.zoneDist}: desk ${deskWhat} pays $${desk.toFixed(0)}/sf, tape's builder bids $${read.builder.toFixed(0)}/sf` };
      }
      } });
    }
  }
}
console.log(`  ${lots} small lots where a one-to-four storey scheme can pay for its dirt; the residual's own winner is low-rise on ${lowWins}`);
if (worst.what) console.log(`  worst: ${worst.what}`);
if (lots < 20) { console.log(`  FAIL  only ${lots} lots sampled — the identity is being asked of nobody`); process.exit(1); }
if (bad) { console.log(`  FAIL  on ${bad} of them the tape's builder bids less than the desk's low-rise scheme can pay`); process.exit(1); }
console.log("  OK    the tape prices every low-rise scheme the desk can draw\n");
