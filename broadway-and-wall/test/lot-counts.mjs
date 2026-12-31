// HOW MANY LOTS EACH SIZE HOLDS: what the New Game screen says (cities.mjs `usual`) against new towns cut at that size,
// and the size given in lots (World City) on every seed.
//
//   node test/lot-counts.mjs        SEEDS=15 SIZES=giant,world JOBS=4
//
// The middle of the seeds must be within 5% of what the screen says; a town sized by its lots, within 10% on each one.
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { availableParallelism } from "node:os";
import { makeCity, PROCEDURAL, SIZES, PARK_AMOUNTS } from "../src/citygen/index.mjs";

const cut = ({ size, seed, density, parks }) => {
  const c = makeCity(PROCEDURAL, seed, { size, density, parks, streets: "natural" });
  return { size, seed, density, parks, lots: c.stats.lots, k: c.sizeK };
};
if (isMainThread) await all(); else for (const j of workerData) parentPort.postMessage(cut(j));

async function all() {
const sizes = (process.env.SIZES ?? Object.keys(SIZES).join(",")).split(","), n = Number(process.env.SEEDS ?? 15);
const jobs = [];
for (const size of sizes) for (let i = 0; i < n; i++) {
  // a town sized by its lots is asked at every park setting and both ends of build-out; the rest as a new game opens
  const own = SIZES[size].lots;
  jobs.push({ size, seed: 101 + 37 * i, density: own && i % 2 ? "metropolis" : "village", parks: own ? PARK_AMOUNTS[i % 3].id : "medium" });
}
jobs.sort((a, b) => SIZES[b.size].k - SIZES[a.size].k);
const W = Math.min(Number(process.env.JOBS ?? availableParallelism()), jobs.length), got = [];
await Promise.all(Array.from({ length: W }, (_, w) => new Promise((ok, no) => {
  const x = new Worker(new URL(import.meta.url), { workerData: jobs.filter((_, i) => i % W === w) });
  x.on("message", (m) => got.push(m)); x.on("error", no); x.on("exit", ok);
})));
let bad = got.length !== jobs.length;
if (bad) console.log(`  FAIL  ${got.length} towns of ${jobs.length} were cut`);
for (const size of sizes) {
  const { usual, lots: want } = SIZES[size], mine = got.filter((x) => x.size === size), a = mine.map((x) => x.lots).sort((x, y) => x - y), mid = a[a.length >> 1];
  const off = mine.filter((x) => want && Math.abs(x.lots / want - 1) > 0.1);
  const ok = Math.abs(mid / usual - 1) <= 0.05 && !off.length;
  if (!ok) bad = true;
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${size}: ${a[0]} to ${a.at(-1)} lots, middle ${mid}; the screen says ${usual}${off.length ? `; more than 10% off ${want}: ${JSON.stringify(off)}` : ""}`);
}
process.exit(bad ? 1 : 0);
}
