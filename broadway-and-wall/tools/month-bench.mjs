// THE BENCHMARK CITY FOR THE NATIVE MONTH (engine-rs/src/bin/month-bench): the town the PC benchmark plays (Great City,
// Metropolis, map seed 20261216, economy seed 777; src/godot/bench.ts), cut as the page cuts it (state/store.ts
// startRun, state/townWorker.ts cutTown) and written as the files the month-bench binary reads.
//
//   node tools/month-bench.mjs <dir> [--size giant] [--dev metropolis] [--seed 20261216] [--run 777]
//   cd engine-rs && cargo run --release --features typed-state --bin month-bench -- new <dir>
//   ... -- play <dir> <dir>/m000.json 12 --steps --fp before.txt
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CITY_PLAN, makeCity } from "../src/citygen/index.mjs";
import { normalizeParcels } from "../src/shared/parcels.ts";

const dir = process.argv[2];
const opt = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
if (!dir || dir.startsWith("--")) { console.error("node tools/month-bench.mjs <dir> [--size ...] [--dev ...] [--seed ...] [--run ...]"); process.exit(2); }
const island = "somewhere", size = opt("size", "giant"), dev = opt("dev", "metropolis");
const seed = Number(opt("seed", 20261216)) >>> 0, runSeed = Number(opt("run", 777)) >>> 0, money = 2_500_000;

const built = makeCity(island, seed, { size, density: dev, streets: "natural" });
const parcels = normalizeParcels(built.parcels);
const lots = Object.keys(parcels).length;
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "parcels.json"), JSON.stringify(parcels));
writeFileSync(join(dir, "adjacency.json"), JSON.stringify(built.adjacency ?? null));
writeFileSync(join(dir, "deal.json"), JSON.stringify({
  seed, runSeed, money, setup: { island, size, dev, cash0: money, goal: null }, where: { citySize: size, cityLots: lots },
  stamp: { cityIsland: island, citySeed: seed, citySize: size, cityDev: dev, cityPlan: CITY_PLAN, cityParks: "medium", cityStreets: "natural", cityLots: lots },
}));
console.log(`${size} / ${dev}, seed ${seed}: ${lots} lots, written to ${dir}`);
