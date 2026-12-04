// THE LEASING RECORD AND THE EDGE (competitor rebuild step 9, PR 9.07; design
// step9-final §6). Each firm's new lettings against the market's, and the
// credibility-weighted edge they earn (letRecord.ts).
//
// Checks: the summed estimator agrees with the listed one; over a few years
// firms' lettings are recorded, every edge is finite and positive, and a firm
// with no record reads 1. Reports the spread of the edges.
//
//   pnpm engine && node test/let-edge.mjs        (SEED=, MONTHS=; defaults 11, 16)
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));
let fails = 0;
const ok = (name, cond, detail = "") => { if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${name}${detail ? " — " + detail : ""}`); };
const q = (xs, p) => { const a = xs.slice().sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(p * a.length))] : NaN; };

{
  const gs = [[1, 2, 3], [5, 6, 7, 9], [2, 2.5]];
  const a = E.credibilityK(gs.map((x) => ({ x, w: x.map(() => 1) })));
  const b = E.credibilityFromSums(gs.map((x) => ({ n: x.length, sx: x.reduce((t, v) => t + v, 0), sxx: x.reduce((t, v) => t + v * v, 0) })));
  ok("sums and lists give the same estimate", Math.abs(a.v - b.v) < 1e-9 && Math.abs(a.a - b.a) < 1e-9 && a.Z.every((z, i) => Math.abs(z - b.Z[i]) < 1e-9), `k ${a.k.toFixed(3)}`);
}

const { parcels, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let g = E.firstListings(E.newGame(+(process.env.SEED ?? 11), parcels), parcels, bbls);
for (let i = 0; i < +(process.env.MONTHS ?? 16); i++) {
  if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
  g = E.advanceQuarter(g, parcels, bbls, adjacency);
}
const live = (g.rivals ?? []).filter((r) => r.failedM === undefined && r.retiredM === undefined);
const rec = live.filter((r) => r.letRec);
ok("lettings are on firms' records", rec.length > 0, `${rec.length}/${live.length} firms`);
const bad = live.filter((r) => r.mind && !(r.mind.edge.leaseMonths > 0 && r.mind.edge.leaseRent > 0 && Number.isFinite(r.mind.edge.leaseMonths) && Number.isFinite(r.mind.edge.leaseRent)));
ok("every edge finite and positive", !bad.length, bad.map((r) => r.id).join(","));
const none = live.filter((r) => !r.letRec && r.mind);
ok("no record: no edge", none.every((r) => r.mind.edge.leaseMonths === 1 && r.mind.edge.leaseRent === 1), `${none.length} firms`);
const lm = rec.map((r) => E.mindOf(g, r).edge.leaseMonths), lr = rec.map((r) => E.mindOf(g, r).edge.leaseRent);
console.log(`m${g.month}: leaseMonths p10/p50/p90 ${[0.1, 0.5, 0.9].map((p) => q(lm, p).toFixed(3)).join("/")}, leaseRent ${[0.1, 0.5, 0.9].map((p) => q(lr, p).toFixed(3)).join("/")}`);
console.log(fails ? `\nlet edge: ${fails} failed` : "\nlet edge: all checks pass");
process.exit(fails ? 1 : 0);
