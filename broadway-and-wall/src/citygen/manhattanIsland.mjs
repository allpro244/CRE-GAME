// THE HANDMADE MANHATTAN: the whole island, drawn, at about a third of its lots.
//
// The outline, the avenues, Broadway, the parks, the downtown lanes and the
// neighbourhoods are a DRAWING (pipeline/manhattan-island/draw.py): the same in
// every game. Lots, buildings, ages, uses and owners come from the run's seed.
// Two earlier drawn islands were deleted because every game on them was the
// same game; here the seed deals the plat and the stock, not only the prices.
//
// FEWER BLOCKS, NOT SMALLER ONES. Blocks, streets and lots keep the 1811 plan's
// real dimensions; the island is a bit over half as long and as wide.
//
// WHAT STANDS ON IT is read off the city's tax roll by neighbourhood
// (pipeline/manhattan-island/stock.py, PLUTO): how wide lots are, how often one
// runs through the block, and, for a lot of a given size, which of the real
// buildings of that size and place stands there. No height, density or age here
// is set to make a picture come out.
import PLAN from "./data/manhattan-island.mjs";
import { STOCK, BINS_SF, SHOP_SF, RHO } from "./data/manhattan-stock.mjs";
import * as TM from "./maths.mjs";

export const ISLAND = "manhattan-island";
export const ISLAND_NAME = "Manhattan";
const CENTER = [-73.9712, 40.7831];

const ring = (flat) => {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i] * PLAN.unit, flat[i + 1] * PLAN.unit]);
  return out;
};
// the drawing's own frame (pipeline draw.py): metres east of Fifth and north of 59th, 29 degrees off north
const TH = (29 * Math.PI) / 180;
const uv = (u, v) => [u * TM.cos(TH) + v * TM.sin(TH), -u * TM.sin(TH) + v * TM.cos(TH)];

/**
 * The value centres, at their places on the drawing. Weights and the order of
 * reach are manhattan.mjs CORES_LL's (its note says how they were judged);
 * reaches carry the island's reduction, as cities.mjs scaleCity does for a
 * smaller town. cores[0] is where the city was founded.
 */
const CORES = [
  [300, -4110, 0.70, 380, "Wall Street"], [260, -760, 0.98, 725, "Grand Central"],
  [-275, -700, 0.90, 520, "Times Square"], [60, -60, 0.86, 490, "Plaza District"],
  [-20, -3900, 0.44, 300, "World Trade Center"], [-150, -1140, 0.68, 405, "Herald Square"],
  [-900, -1100, 0.45, 320, "Hudson Yards"], [40, -1640, 0.52, 405, "Flatiron"],
  [-549, 0, 0.44, 320, "Columbus Circle"], [400, 200, 0.34, 405, "Upper East Side"],
  [-200, 3081, 0.28, 405, "125th Street"], [-824, 560, 0.26, 435, "Upper West Side"],
  [560, -3880, 0.32, 200, "Seaport"], [200, -2850, 0.44, 210, "SoHo"], [230, -2010, 0.42, 220, "Union Square"],
  [330, -3600, 0.24, 190, "Civic Center"], [0, -2440, 0.38, 220, "Greenwich Village"], [-110, -3400, 0.30, 210, "Tribeca"],
  [560, -3150, 0.28, 190, "Chinatown"], [-300, -2950, 0.32, 220, "Hudson Square"], [394, -2320, 0.30, 200, "Astor Place"],
  [-690, -2130, 0.28, 210, "Meatpacking"], [900, -2850, 0.24, 215, "Lower East Side"], [900, -2300, 0.22, 210, "East Village"],
  [420, -1500, 0.30, 220, "Gramercy"], [-549, -1629, 0.30, 220, "Chelsea"], [762, -1400, 0.24, 210, "Kips Bay"],
  [-1005, 2700, 0.22, 220, "Morningside Heights"], [-1030, 5575, 0.22, 260, "Washington Heights"], [-862, 6700, 0.18, 220, "Inwood"],
];

// Census 2000: New York County 1,537,195 people of the New York metropolitan area's
// 18,323,002 (Census 2000 PHC-T-29, 2003 metro definition).
const REGION = { metro: "5M", people: 1537195, regionPeople: 18323002 };

/** The island's config. Everything here is the drawing; the seed is the generator's. Built for each town and not kept:
 *  an old town's save counts the maths calls (maths.mjs), and a second town on one page would have made fewer. */
export function manhattanIslandConfig(seed = 1) {
  const blocks = PLAN.blocks.map((b) => ({ cell: ring(b.c), outline: b.o ? ring(b.o) : null, district: b.d, oneRow: b.h === 1 }));
  const parks = PLAN.parks.map((p) => {
    const r = ring(p.o);
    const xs = r.map((q) => q[0]), ys = r.map((q) => q[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    return {
      name: p.n, ring: r, real: true, flavour: p.k === "battery" ? "battery" : "park", deg: -29,
      cx: Math.round((x0 + x1) / 2), cy: Math.round((y0 + y1) / 2), w: Math.round(x1 - x0), h: Math.round(y1 - y0),
    };
  });
  const streets = PLAN.streets.map((s) => ({ name: s.n, w: s.w, arterial: s.a === 1, pts: ring(s.p) }));
  const districts = {}, districtNames = {}, pools = { default: ["Broadway"] };
  for (const [k, [name, flavor]] of Object.entries(PLAN.districts)) {
    // lotWay "row": built to the street line, wall to wall, as the island is
    districts[k] = { flavor, kind: "lattice", bearingDeg: -29, numbered: false, fullBlockP: 0, streetW: 18.3, aveW: 30.5, lotWay: "row" };
    districtNames[k] = name;
  }
  const cores = CORES.map(([u, v, w, r, role]) => ({ xy: uv(u, v).map(Math.round), w, r, role }));
  return {
    seed: seed >>> 0, name: ISLAND_NAME, district: "manhattan", abbr: "MN", center: CENTER,
    coast: ring(PLAN.coast), coastAmp: 0, smooth: 0, esplanade: PLAN.esplanade, lighthouse: false,
    plat: { blocks, parkCells: PLAN.parkCells.map(ring) },
    handmade: { stock: STOCK, bins: BINS_SF, shopSf: SHOP_SF, rho: RHO, streets, region: REGION },
    frontagePlat: true, cores, partition: Object.keys(districts)[0], districts, districtNames, parks,
    diagonals: [], corridors: streets.filter((s) => s.arterial).map((s) => ({ name: s.name, w: s.w, line: s.pts })),
    streams: PLAN.ponds.map((p) => ({ name: p.n, kind: "pond", ring: uvRing(p.o) })), bridges: [], breakwaters: [],
    stations: PLAN.stations.map((s) => ({ xy: s.p.map((c) => Math.round(c * PLAN.unit)), name: s.n, lines: s.l, weight: s.w })),
    labels: [
      ...cores.map((c) => ({ xy: c.xy, name: c.role, labelKind: "district" })),
      ...parks.filter((p) => p.w * p.h > 20000).map((p) => ({ xy: [p.cx, p.cy], name: p.name, labelKind: "park" })),
    ],
    avenues: ["Broadway"], streets: pools,
    plan: { landmark: "none", harbour: uv(200, -4560), seams: 0 },
  };
}
const uvRing = ring;
