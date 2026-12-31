// EVERY BUILDING FILLS ITS LOT (src/godot/fillLots.ts): a town as Godot gets it covers nearly all of its built land, no
// building stands past its lot line or loses ground it had, the only thing that moved is the outline on the ground, and the
// open ground that belongs to a building stays: a planned shop's car park, a low house's garden, a low warehouse's yard.
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";

const HERE = dirname(fileURLToPath(import.meta.url)), SRC = join(HERE, "../src");
const load = (f) => import("data:text/javascript;base64," + Buffer.from(buildSync({ entryPoints: [join(SRC, f)], bundle: true, format: "esm", write: false, platform: "node", alias: { "@": SRC } }).outputFiles[0].text).toString("base64"));
const { makeCity, PROCEDURAL } = await import(join(SRC, "citygen/index.mjs"));
const { inRing, distToRing } = await import(join(SRC, "citygen/geom.mjs"));
const { cityPayload } = await load("godot/cityPayload.ts");
const { fillLot } = await load("godot/fillLots.ts");

let fails = 0;
const fail = (...a) => { if (++fails < 20) console.error("FAIL", ...a); };
const area = (r) => Math.abs(r.reduce((s, p, i) => s + p[0] * r[(i + 1) % r.length][1] - r[(i + 1) % r.length][0] * p[1], 0) / 2);
const box = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];

// one lot at a time: 20 by 40 m, the street along y = 0
const lot = box(0, 0, 20, 40), at = (walls, kept) => { const r = fillLot(lot, [walls], kept); return r && [Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1]))]; };
const street = ([, y]) => y < 1;
const is = (got, a, b, why) => { if (!got || Math.abs(got[0] - a) > 0.02 || Math.abs(got[1] - b) > 0.02) fail(why, got); };
is(at(box(0.1, 0.3, 19.9, 28)), 0.3, 39.85, "a building runs back to its lot line, and its street wall does not move");
is(at(box(0.1, 6, 19.9, 28), { house: true, street }), 6, 39.85, "a low house keeps its front garden");
is(at(box(0.1, 11, 19.9, 28), { house: true, street }), 7, 39.85, "but no more than 7 m of it");
is(at(box(0.1, 3, 19.9, 28), { house: true, street }), 0.15, 39.85, "a strip too thin for a garden is built on");
is(at(box(0.1, 0.3, 19.9, 26), { court: true }), 0.3, 26, "a low warehouse keeps a yard a truck can turn in");
if (fillLot(lot, [box(0, 0, 21, 30)])) fail("a building that stands past its lot is left as it is");
const ell = [[0, 0], [30, 0], [30, 15], [12, 15], [12, 40], [0, 40]], filled = fillLot(ell, [box(1, 1, 29, 14)]);
if (!filled || area(filled) < 0.95 * area(ell)) fail("an L is filled along its own shape", filled && area(filled) / area(ell));

for (const [size, density, seed] of [["city", "village", 20261216], ["city", "metropolis", 7]]) {
  const city = makeCity(PROCEDURAL, seed, { size, density });
  const town = cityPayload(city), why = `${size} ${density}`;
  if (JSON.stringify(cityPayload(city)) !== JSON.stringify(town)) fail(why, "is not the same twice");
  const lots = new Map(town.parcels.map((p) => [p.bbl, p])), on = new Map();
  for (const b of town.buildings) if (b.bbl && !b.deco && b.base < 0.5) (on.get(b.bbl) ?? on.set(b.bbl, []).get(b.bbl)).push(b);
  let land = 0, built = 0, before = 0;
  for (const [bbl, all] of on) {
    const p = lots.get(bbl), one = all[0].fill ?? all[0].ring;
    if (p.product) { if (all.some((b) => b.was || b.fill)) fail(why, bbl, "a planned shop lost its car park"); continue; }
    if (all.some((b) => b.fill && JSON.stringify(b.fill) !== JSON.stringify(all[0].fill))) fail(why, bbl, "its blocks fill different lots");
    if (all[0].was || all[0].fill) for (const q of one) if (!inRing(q, p.ring) && distToRing(q, p.ring) > 0.05) fail(why, bbl, "stands past its lot line", distToRing(q, p.ring));
    const was = all[0].was ? area(all[0].was) : Math.min(area(p.ring), all.reduce((s, b) => s + area(b.ring), 0));
    if (all[0].was && area(one) < was - 1) fail(why, bbl, "covers less than before", was, area(one));
    land += area(p.ring); before += was; built += Math.max(was, area(one));
  }
  if (!(built / land > 0.94)) fail(why, "covers", built / land, "of its built land");
  console.log(`godot-fill: ${why}: ${on.size} lots, ${(100 * before / land).toFixed(1)}% of the land covered before, ${(100 * built / land).toFixed(1)}% now`);
}
if (fails) { console.error(`godot-fill: ${fails} failures`); process.exit(1); }
console.log("godot-fill: ok");
