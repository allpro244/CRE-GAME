// A CITY, FROM A NUMBER.
//
// `makeCity("somewhere", 481923)` is the whole content pipeline in one call:
// generate the geometry, turn it into the game's substrate, hand back the
// parcel table, the adjacency graph, the map layers and the skyline. About
// 350ms, no network, no files.
//
// Every island is generated. island.mjs draws the coast, the cores, the
// district plan, the parks, the piers, the railway and every name on the map
// from the run's seed, and hands back a config of exactly the shape the
// generator expects. Nothing below this line knows or cares that the config
// was computed rather than written down — the same scaleCity scales it, the
// same generateCity cuts it, the same buildCityData tabulates it.
//
// The seed is the address. A city is `(island, seed, size, build-out)` and
// every one of those has to survive a reload, or a deed in a save points at a
// parcel that no longer exists. Roll the seed and you get a different coast
// AND a different town on it; keep it and you get the same island back on
// every reload, forever, down to the byte.
import { generateCity } from "./citygen.mjs";
import { landingPoint, coastBearingAt } from "./natural.mjs";
import { buildCityData } from "./build.mjs";
import { SIZES, DEFAULT_SIZE, scaleCity } from "./cities.mjs";
import { islandConfig, islandName } from "./island.mjs";
import { ISLAND, ISLAND_NAME, manhattanIslandConfig } from "./manhattanIsland.mjs";
import { MANHATTAN, manhattanConfig, manhattanName, EXTENTS, DEFAULT_EXTENT, extentList, loadManhattanPlat, setManhattanPlat } from "./manhattan.mjs";
import * as TM from "./maths.mjs";
import { withMaths } from "./maths.mjs";

export { SIZES, DEFAULT_SIZE };
export { ISLAND };
export { MANHATTAN, EXTENTS, DEFAULT_EXTENT, extentList };
// for the town worker, which cannot fetch the plat itself from the single-file build
export { loadManhattanPlat, setManhattanPlat };

/**
 * Fetch whatever a city needs before `makeCity` can build it synchronously.
 * A generated island needs nothing; Manhattan needs its baked plat, which is
 * kept out of the main bundle (see manhattan.mjs). Idempotent.
 */
export async function preloadCity(cityId) {
  if (cityId === MANHATTAN) await loadManhattanPlat();
}

/** The sizes an island can be built at, for the picker. */
export function sizeList() {
  return Object.entries(SIZES).map(([id, s]) => ({ id, ...s }));
}

/**
 * HOW BUILT-UP THE TOWN IS ON DAY ONE, for the picker.
 *
 * A subset of DENSITY in citygen.mjs — that table has nine entries and some of
 * them are historical calibration points rather than places anyone would
 * choose to play. These are the ones that read as different towns. `village`
 * is the default and is exactly the town the game has always shipped; every
 * other entry is a stated move away from it in BOTH height and build-out,
 * because a town that has not been built up yet is not merely shorter, it has
 * gaps in it.
 *
 * The economic test for towers and the available land vary by seed.
 */
export const DEVELOPMENT = [
  { id: "landing",    name: "Landing",     note: "Mostly open land with a small harbour settlement." },
  { id: "frontier",   name: "Frontier",    note: "Scattered low buildings with room to expand." },
  { id: "village",    name: "Young town",  note: "The standard opening. Low-rise blocks with plenty of vacant lots." },
  { id: "town1900",   name: "Working town", note: "Development around the harbour, with gaps farther out." },
  { id: "provincial", name: "Provincial",  note: "A busier downtown with taller buildings on suitable sites." },
  { id: "harbour",    name: "Established", note: "An established centre with fewer sites left for new construction." },
  { id: "spiky",      name: "Boomtown",    note: "Low-rise blocks with scattered sites for towers." },
  { id: "capital",    name: "Dense",     note: "A dense centre where redevelopment plays a larger role." },
  { id: "metropolis", name: "Fully built",  note: "The most built-up setting. Few open lots. Tower heights vary by site." },
];
export const DEFAULT_DEVELOPMENT = "village";

export function developmentList() {
  return DEVELOPMENT.map((d) => ({ ...d }));
}

/**
 * THE GENERATED ISLAND.
 *
 * This is an id like any other as far as everything downstream is concerned —
 * the autosave slot is `auto@somewhere`, the seed lives at `bw:seed:somewhere`,
 * and `makeCity("somewhere", seed, …)` is a pure function of its arguments.
 * The config it builds from is computed from the seed instead of written down.
 */
export const PROCEDURAL = "somewhere";

/** Fixed reference seed for harnesses and BASELINE.json — a stable town, not a special island. */
export const REFERENCE_SEED = 1;

/**
 * The cities a new game can be cut on: a generated island, or the handmade Manhattan (manhattanIsland.mjs). The older
 * Manhattan (manhattan.mjs, the city's own tax lots) is no longer offered; makeCity still builds it for its saves.
 */
export function cityList() {
  return [
    {
      id: PROCEDURAL,
      name: "Random city",
      tagline: "An island nobody has drawn. The coast, the districts, the parks and every street name come out of your seed.",
    },
    {
      id: ISLAND,
      name: ISLAND_NAME,
      tagline: "The real shape, streets, parks and density. The lots, the buildings and their owners come out of your seed.",
    },
  ];
}

/**
 * What the island at a given seed is CALLED, without building it.
 *
 * The picker cannot show this before the run starts — the seed is rolled when
 * Break ground is pressed — but a saved campaign carries its seed, so the
 * Continue row can name the town instead of saying "Random city" about a
 * place the player has lived in for twenty years.
 */
export function cityName(cityId, seed, opts) {
  if (cityId === PROCEDURAL) return islandName(seed);
  if (cityId === ISLAND) return ISLAND_NAME;
  if (cityId === MANHATTAN) return manhattanName(opts?.size);
  return cityId;
}

/**
 * A seed that is a real number in the JS sense and a plausible one in the
 * game's: unsigned 32-bit, never zero (mulberry32 with a zero seed is a
 * perfectly fine sequence but a zero in a save reads like a missing value).
 */
export function randomSeed() {
  return ((Math.random() * 0xffffffff) >>> 0) || 1;
}

const LEGACY_DRAWN = new Set(["newalden", "kestrel"]);

/**
 * The generator's street plan for new towns. 1 cut the old quarters block by
 * block; 2 lays their streets first (citygen.mjs streetsFirst) — continuous
 * streets and four-sided blocks instead of a field of shards. A save records
 * the plan its town was built with, and a save without one is a plan-1 town,
 * so every campaign started before plan 2 rebuilds the streets it was played
 * on.
 *
 * What plan 2 does to the economy, measured (12 seeds): regular blocks put
 * the same lot area under ~4% more floor area on average — slightly larger,
 * squarer plates draw a few more towers (the run-to-run spread from merely
 * reshuffling the dice is about ±10%) — and with that extra stock meeting
 * the same opening demand, the first decade starts somewhat fewer projects.
 * That is the mechanism, not a fault to tune away: a denser town has less
 * pent-up demand. The baseline move is recorded in BASELINE.json.
 *
 * Plan 3 keeps plan 2's streets and moves WHERE the vacant lots are: by each
 * block's settlement order (distance from the founding point, ground heat,
 * corridor access, a later-platted district's lag, a block's luck) past a
 * frontier solved so the preset's expected vacant area is unchanged — young
 * towns empty on their outskirts and in late neighbourhoods, in whole blocks,
 * instead of salt and pepper over the centre. See WHERE A YOUNG TOWN IS EMPTY
 * in citygen.mjs.
 *
 * Plan 4 is the FRONTAGE PLAT (citygen.mjs THE FRONTAGE PLAT). Blocks are the
 * size real surveyed blocks are (island.mjs), and each is cut the way a
 * surveyor cuts one: two rows of street-facing lots back to back (or onto a
 * 16 ft alley, in the districts surveyed with one), ends turned to the short
 * street on a long block, every lot one frontage wide and the full depth of
 * its row, assembled sites as runs of adjacent lots. Lots carry their
 * frontage and depth, buildings stand on the street line with their yards
 * behind, a corner is a lot where the street turns, and transit demand reads
 * each lot's own platform rather than a sum over every station in range.
 * Measured on the harness seeds: median lot aspect 1.4 -> 2.4, near-square
 * lots 35% -> 11%, corner lots 40-60% -> about a third (organic quarters,
 * which really are small-blocked, still half), lot count +7% on average.
 * Plan-3 towns rebuild byte-identical; every change is behind the plan.
 *
 * Plan 5 insets a NOTCHED lot along its own shape (citygen.mjs offsetEdges).
 * The footprint step clipped a lot by one half-plane per edge, exact for a
 * convex lot and destructive for an L-shaped one: the edge beside the inside
 * corner cut a whole wing away, so opening-day buildings stood in one corner
 * of their lot behind a forecourt nobody built. Measured on Manhattan below
 * 14th Street (real tax lots, a sixth of those over 5,000 sf are notched):
 * the worst tenth of buildings covered 37% of their lot, now 61%; buildings
 * under 35% coverage on lots over 5,000 sf 239 -> 14. Generated towns cut
 * only convex lots, so plan 5 is byte-identical to plan 4 there.
 *
 * Plan 6 finishes it: a notched lot never falls back to the half-plane clip
 * in the middle of the coverage solve. Plan 5 dropped to `erode` at any
 * setback too deep for the shape — exactly the depth a tower asks for — so
 * a tall building on a notched lot still came out a sliver (130 Greenwich
 * St: 6% of its lot; now 60%). Generated towns unchanged (hashed).
 *
 * Plan 7 builds a tower by its era (citygen.mjs THE PREWAR TOWER). Every
 * tower stood on 42-58% of its lot, the 1961 plaza building, whatever year
 * it went up; a tower before 1961 now rises off 82-92% of its lot and the
 * 1916 setbacks shape it above the base, as in the real Financial District.
 * Commercial courtyard and light-court buildings stand on a solid one- or
 * two-storey base (massing.mjs courtBase). Manhattan below 14th Street:
 * towers of 10-19 floors on lots over 10,000 sf, ground coverage median
 * 53% -> 69%, tenth percentile 34% -> 49%. Floor area +1-3% a town.
 *
 * Plan 8 tones the row-house grain down a notch at the owner's request: the
 * narrowest frontage 30 ft (was 26), the narrow bands a foot or two wider, no
 * lot cut past 4:1 (was 5:1). See citygen.mjs PLAN 8: A NOTCH WIDER.
 *
 * Plan 9 moves the great park off-centre in half the towns that have one
 * (island.mjs NOT EVERY TOWN PUT ITS GREAT PARK IN THE MIDDLE): by a later
 * core or on open ground away from the middle, instead of always between
 * downtown and the housing. Every other draw is unchanged.
 *
 * Plan 10 zones Manhattan below Chambers Street as a business core instead of
 * an old town (manhattan.mjs THE FINANCIAL DISTRICT IS A CBD): the old-town
 * ceiling held the Financial District to 14 floors, and on Metropolis its
 * tallest building was 20. The district is flagged `assembled`, which turns
 * on a tower roll calibrated to MapPLUTO's pre-2000 stock below Chambers
 * (citygen.mjs TOWER_P_CORE_*, TOWER_H_CORE), drops the corridor retail
 * boost on sites over ~13,000 sf, and lets its prewar towers keep their
 * height. Buildings at 20/30/40/50+ floors, three seeds on Metropolis:
 * 130/77/32/13 against MapPLUTO's 150/72/26/12 (plus the World Trade Center
 * towers PLUTO no longer carries); was 0 at 30+. Generated islands and
 * Midtown are unchanged.
 *
 * Plan 11 untangles the water from the streets and squares (island.mjs PLAN
 * 11). A stream that ran along inside a boulevard's reservation and came out
 * on the far side got one stone deck the whole length of the run — up to 93 m
 * on a Metropolis, a walled slab down the middle of the road and across the
 * circus beyond it; 21 of 28 Metropolis islands had a "bridge" over 50 m. A
 * deck is now only laid where the stream crosses (the roadway's width at the
 * crossing angle); a grazing run is culverted under the road. And a stream is
 * culverted under a market square, a battery and a circus rather than laid
 * across the setts and the circus carriageway. Towns without water are
 * byte-identical; plan-10 saves rebuild the town they were cut with.
 *
 * Plan 12 holds a building to a plate it can stand on (citygen.mjs A PLATE
 * HAS TO HOLD A CORE). Towers of 40-50 m were going up on footprints 7 m
 * wide; plan 11 saves rebuild the town they were cut with.
 *
 * Plan 13: the plate is a lettable one (citygen.mjs PLATE_MIN_M): above six
 * floors an office needs 12 m across and anything else 11 m, not the 10 m a
 * lift alone needs; and a massing form whose tiers break 1:8 slenderness or
 * that plate falls back to the plain building (massing.mjs done()). Plan 12
 * saves rebuild their own town.
 *
 * Plan 14: every building covers at least 60% of its lot at grade
 * (citygen.mjs MIN_COVER). A tower drew 42-58% and lost more as it climbed,
 * down to ~30%: a thin shaft on an empty lot, which New York's base and
 * street-wall rules do not build. Plan 13 saves rebuild their own town.
 *
 * Plans 15-17 were the region map's (a 6 km country map, removed from the
 * game 2026-12-08). No island rule reads them: islands are byte-identical
 * across plans 14-17.
 */
/**
 * HOW MUCH OF THE TOWN IS PARK, from the setup page. A generated town draws a
 * park programme and a count (island.mjs WHAT KIND OF PARK CITY THIS IS);
 * this moves the odds of the programmes and stretches or cuts the count. It
 * is part of the town's identity like its size and build-out — a save stores
 * it and rebuilds the same town. Manhattan's parks are real and ignore it.
 */
export const PARK_AMOUNTS = [
  { id: "low", name: "Few", note: "A dense port that never set the ground aside: most often one or two greens, sometimes none worth the name." },
  { id: "medium", name: "Usual", note: "The town as it comes: a great park, a set of squares, commons or a few greens, as the seed draws them." },
  { id: "high", name: "Many", note: "A leafy town: squares, commons or a great park far more often, and half as many parks again." },
];
export const DEFAULT_PARKS = "medium";

/**
 * WHICH STREET GENERATOR CUTS THE TOWN, from the setup page. Classic lays
 * each district out under its own template and survey; Natural grows one
 * street network over the whole island from the shore, the landing and the
 * surveys (natural.mjs, CITYGEN_NEXT_PLAN.md). Part of the town's identity:
 * a save stores it and rebuilds the same town; absent is classic.
 */
export const STREET_PLANS = [
  { id: "classic", name: "Classic", note: "Each district laid out on its own survey and template, meeting its neighbours at straight seams." },
  { id: "natural", name: "Natural", note: "One street network grown from the shore and the old landing outward, the surveys bending into each other." },
];
// Every new town is Natural (owner, 2026-11-12); Classic stays only so a save
// cut on it rebuilds the same town (a save without `streets` is Classic).
export const DEFAULT_STREETS = "natural";

export const CITY_PLAN = 25;   // 25: a town larger than the standard island is made of more neighbourhoods and centres, and builds taller (quarters.mjs)
/** The first plan cut with the town's own maths. An older one is cut with the browser's, and its save keeps what that said. */
export const FIXED_MATHS_PLAN = 24;
// 23: mixed-use plates and freight yards after use assignment
// 21: the tallest tower keeps the coverage floor every other building has (citygen.mjs THE PEAK); 20: fewer, smaller big parks (island.mjs PARK_PROGRAMMES); 19: each town's own mix of traded industries (specialty.mjs); 18: each building's use set by its metro's demand (demand.mjs); 15-17: the removed region map's

/**
 * THE NATURAL TOWN'S CONFIG: the classic island minus its survey seams, plus
 * where the town started and the square it started round.
 *
 * THE LANDING SQUARE. Every old port grew out of an open place at the
 * landing — Boston's Dock Square, the Strand at New Amsterdam, every market
 * square at the head of a harbour — and it is also what a street network
 * needs at the point all its oldest roads converge on: without it the radial
 * old town ties itself into a knot of wedges there. 60 x 44 m, Dock Square's
 * order of size (set by eye against it), squared to the shore, flavour
 * "market" (setts, not lawn). Skipped where a programmed park already sits
 * within 150 m.
 */
function naturalConfig(cfg0, k) {
  const harbour = cfg0.plan?.harbour ? cfg0.plan.harbour.map((v) => v * k) : null;   // scaleCity leaves `plan` unscaled
  const core = cfg0.cores?.[0]?.xy ?? [0, 0];
  const founding = landingPoint(cfg0.coast, harbour, core, 120 + (cfg0.esplanade ?? 26));
  const parks = [...(cfg0.parks ?? [])];
  if (!parks.some((p) => TM.hypot(p.cx - founding[0], p.cy - founding[1]) < 150)) {
    parks.push({
      cx: Math.round(founding[0]), cy: Math.round(founding[1]), w: 60, h: 44,
      deg: +coastBearingAt(cfg0.coast, founding).toFixed(1),
      name: "Market Square", shape: "square", flavour: "market",
    });
  }
  return {
    ...cfg0, streetPlan: "natural", founding, parks,
    diagonals: (cfg0.diagonals ?? []).slice(cfg0.plan?.seams ?? 0),
  };
}

/**
 * Build a whole city. Deterministic: the same id and seed give byte-identical
 * output, which is what lets a save store six digits instead of two megabytes.
 *
 * `opts.maths` says whose sines (maths.mjs): "fixed" from plan 24, "browser" before it, or a list a save kept. A town
 * cut with the browser's comes back with its own list as `mathsDiffs`.
 */
export function makeCity(cityId, seed, opts) {
  const maths = opts?.maths ?? ((opts?.planV ?? CITY_PLAN) >= FIXED_MATHS_PLAN ? "fixed" : "browser");
  const { town, diffs } = withMaths(maths, () => cutCity(cityId, seed, opts));
  if (diffs) town.mathsDiffs = diffs;
  return town;
}
/**
 * HOW FAR A SEED'S ISLAND IS STRETCHED TO HOLD A NUMBER OF LOTS.
 *
 * Lots go as the land, and the land as the square of the stretch, but how many
 * lots a square kilometre holds is the seed's own (its blocks, its lot ways,
 * its parks). So the same island is cut once at two thirds of the stretch, only
 * to count its lots, and the count says how far to go. A town's lots per square
 * kilometre move by up to 4% between the two on most seeds and by 10% on a few
 * (1 in 15), so a town that comes out more than NEAR off is stretched again
 * from its own count. Everything here comes from the town's own address, so a
 * save rebuilds the same stretch.
 */
const TRIAL = 2 / 3, NEAR = 0.08, TRIES = 3;
const nearer = (size, k, lots) => Math.round(1e4 * k * Math.sqrt(size.lots / lots)) / 1e4;
function stretchFor(size, island, cut) {
  const k = size.k * TRIAL;
  const { lots } = generateCity({ ...island(k), ...cut, countOnly: true });
  return nearer(size, k, lots);
}
function cutCity(cityId, seed, opts) {
  if (LEGACY_DRAWN.has(cityId)) {
    throw new Error(`removed city: ${cityId} — all islands are generated from a seed now`);
  }
  if (cityId !== PROCEDURAL && cityId !== MANHATTAN && cityId !== ISLAND) throw new Error(`unknown city: ${cityId}`);
  // A WRITTEN-DOWN CITY DOES NOT TAKE A SIZE, it takes an extent. `scaleCity`
  // multiplies every position and extent, and doing that to a traced Manhattan
  // gives a fictional island shaped like a shrunken one with real-sized blocks
  // in it — Central Park at a third of its acreage. So the `size` slot carries
  // the extent id for this city, which is what the picker writes into it, and
  // the same field still identifies the town in a save.
  const manhattan = cityId === MANHATTAN;
  // the handmade island has one size: the one it is drawn at (manhattanIsland.mjs)
  const drawn = cityId === ISLAND;
  const sizeId = drawn ? "island" : manhattan
    ? (opts?.size && EXTENTS[opts.size] ? opts.size : DEFAULT_EXTENT)
    : (opts?.size && SIZES[opts.size] ? opts.size : DEFAULT_SIZE);
  const planV = opts?.planV ?? CITY_PLAN;
  const cut = { seed: seed >>> 0, density: opts?.density, planV };
  // NATURAL STREETS (beta): the same island, coast, parks, boulevards and
  // names, with one street network grown over it instead of a template per
  // district (natural.mjs). The survey SEAMS go — they are the hard lines the
  // natural network exists to remove; the boulevards stay.
  // (one drawing for every stretch it is tried at: scaleCity copies what it stretches)
  let drawing = null;
  const island = (k) => {
    if (!drawing || !TM.plain) drawing = islandConfig(seed, { planV, parks: opts?.parks, streets: opts?.streets, k: SIZES[sizeId]?.k });
    const cfg = scaleCity(drawing, k);
    return opts?.streets === "natural" ? naturalConfig(cfg, k) : cfg;
  };
  let sizeK = manhattan || drawn ? 0 : SIZES[sizeId].lots ? stretchFor(SIZES[sizeId], island, cut) : SIZES[sizeId].k;
  let cfg = drawn ? manhattanIslandConfig(seed) : manhattan ? manhattanConfig(seed, { extent: sizeId, planV }) : island(sizeK);
  // The street plan: the current one unless a save asks for the plan its
  // town was cut with (see CITY_PLAN and GameState.cityPlan).
  let city = generateCity({ ...cfg, ...cut });
  const want = manhattan || drawn ? 0 : SIZES[sizeId].lots;
  for (let go = 1; want && go < TRIES && Math.abs(city.stats.lots / want - 1) > NEAR; go++) {
    sizeK = nearer(SIZES[sizeId], sizeK, city.stats.lots);
    cfg = island(sizeK);
    city = generateCity({ ...cfg, ...cut });
  }
  const data = buildCityData({
    planV,
    rawParcels: city.parcels,
    rawBuildings: city.buildings,
    rawStations: city.stations,
    manifest: { ...city.manifest, seed: seed >>> 0 },
    employment: city.employment ?? null,
    parks: city.parks ?? [],
  });
  return {
    id: cityId,
    seed: seed >>> 0,
    size: sizeId,
    sizeK,
    name: cfg.name,
    parcels: data.parcels,
    adjacency: data.adjacency,
    stations: data.stations,
    manifest: data.manifest,
    parcelFeatures: data.tileParcels,
    buildingFeatures: data.tileBuildings,
    context: city.context,
    buildings3d: data.buildings3d,
    stats: { ...data.stats, blocks: city.stats?.blocks ?? 0, coverage: city.stats?.coverage?.pct ?? 0, ...(drawn ? { handHeld: city.stats.handHeld } : {}) },
  };
}
