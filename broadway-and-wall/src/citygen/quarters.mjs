// THE NEIGHBOURHOODS OF A TOWN LARGER THAN THE STANDARD ISLAND (city plan 25).
//
// island.mjs draws three to five districts, one to eleven greens and about ten stations before it knows how big the town
// is, and the size setting stretches the drawing. On four times the land that is still five districts, each four times as
// large. A real city that grows gets more neighbourhoods of about the same size, not larger ones, so on a town larger than
// the standard island the counts here follow the land, at the density Manhattan has. The standard island and the smaller
// ones keep what island.mjs draws them.
//
// THE COUNTS, read off New York:
//   neighbourhoods  below 14th Street, 2,763 acres (11.2 km2) carry 10 named neighbourhoods; the whole of Manhattan is 43
//                   names on 12,669 acres (NYC Department of City Planning, table PL-P5 and its list of neighbourhoods).
//   parks, squares  Community Boards 1, 2 and 3 are the same ground. NYC Open Data, Parks Properties (enfh-gkve), files 28
//                   neighbourhood and community parks there and 33 triangles, plazas and small squares.
//   stations        151 subway stations in Manhattan, 121 with a transfer complex counted once (Wikipedia, "List of New York
//                   City Subway stations in Manhattan"), on 58.7 km2 of land.
import * as TM from "./maths.mjs";

export const PER_KM2 = { quarters: 10 / 11.2, parks: 28 / 11.2, squares: 33 / 11.2, stations: 121 / 58.7 };

/** Side of a neighbourhood park, metres: Columbus Park (3.2 acres) to Tompkins Square (10.5 acres). */
export const PARK_M = [114, 206];
/** Side of a small square or triangle, metres. */
export const SQUARE_M = [34, 52];
/** The outlines they are drawn from: a park is nearly always the rectangle its blocks left it, now and then a wedge between
 * two grids, seldom one with its corners cut. A square is as often a wedge: it is what an avenue crossing the grid leaves. */
export const PARK_SHAPES = ["square", "square", "square", "square", "square", "wedge", "wedge", "clipped"];
export const SQUARE_SHAPES = ["square", "square", "square", "wedge", "wedge", "wedge", "clipped"];
/** Stations of one line stand about this far apart, metres: the closest pairs on a Manhattan local. */
export const STATION_GAP_M = 420;

// THE SECOND CENTRE. How tall the second downtown stands beside the first, by the tallest building in each (floors):
// New York, Empire State 102 beside One World Trade 104; Chicago, 875 North Michigan 100 beside Willis 110; Houston,
// Williams Tower 64 beside JPMorgan Chase 75; Los Angeles, Century Plaza 44 beside Wilshire Grand 73. A tower's height
// runs on the square of the ground's heat (citygen.mjs), so the band of heats is those ratios put through that square.
export const SECOND_W = [0.61, 0.98];
// THE THIRD. McMillen, "Employment subcenters in Chicago" (Chicago Fed, 2003), 62 urban areas: each extra million people
// adds about 16% to the count of subcentres. World City fully built holds about 2.75 million more than Great City, which
// is 1.55 subcentres for its one: a second one in 55 towns of 100.
export const THIRD_P = 0.55, THIRD_W = [0.38, 0.6];
/** Half the length of a neighbourhood's own shopping street, metres: a five minute walk end to end. */
export const HIGH_STREET_M = 210;

/**
 * WHAT KINDS OF NEIGHBOURHOOD A CITY IS MADE OF. Each is one real kind of New York ground: its block, its lot, its usual
 * storeys and the years it was built. `at` is where it stands between the centre (0) and the edge of the town (1);
 * `storeys` is the kind's usual building, read against the row house's four.
 *
 *   lofts      SoHo and the Ladies' Mile: five to seven storey loft buildings, 1860s to 1910s
 *   tenements  the Lower East Side: 25 x 100 ft lots, five and six storeys, the acts of 1879 and 1901
 *   crooked    Greenwich Village west of Sixth Avenue: small irregular blocks, three and four storey houses
 *   flats      the Upper West Side: elevator apartment houses, six to fifteen storeys, 1900 to 1930
 *   rows       brownstone Brooklyn and Harlem: 20 ft row houses, four storeys, 1870 to 1905
 *   estate     Stuyvesant Town: postwar towers and slabs on closed superblocks, 1945 to 1970
 *   renewed    Battery Park City: large sites on filled or cleared shore, from 1975
 *   villas     the streetcar suburb: two and three storey houses on wide lots, 1905 to 1940
 */
export const CHARACTERS = [
  { id: "lofts",     at: 0.05, flavor: "old",    way: "fine",    storeys: 6,   maxFloors: 14, yr: [1866, 1912, 0.80, 1950, 1990], pitch: [84, 96],  aspect: [1.5, 2.4],  names: ["The Lofts", "Foundry Row", "The Drygoods", "Printers Row"] },
  { id: "tenements", at: 0.18, flavor: "resi",   way: "row",     storeys: 5.5, maxFloors: 7,  yr: [1879, 1916, 0.80, 1950, 1990], pitch: [76, 84],  aspect: [2.0, 3.2],  names: ["The Bowery", "Lower East", "The Fourth Ward", "Orchard Side"] },
  { id: "crooked",   at: 0.25, flavor: "resi",   way: "burgage", storeys: 4,   maxFloors: 8,  yr: [1840, 1900, 0.75, 1920, 1985], pitch: [66, 78],  aspect: [1.2, 1.8],  names: ["The Village", "The Lanes", "Old Village", "Minetta"] },
  { id: "flats",     at: 0.45, flavor: "resi",   way: "estate",  storeys: 9,   maxFloors: 17, yr: [1900, 1931, 0.75, 1955, 1995], pitch: [79, 84],  aspect: [3.1, 3.9],  names: ["Parkside", "West End", "The Drive", "Cathedral Heights"] },
  { id: "estate",    at: 0.60, flavor: "resi",   way: "estate",  storeys: 11,  maxFloors: 22, yr: [1945, 1970, 0.85, 1970, 2000], pitch: [92, 116], aspect: [1.6, 2.2],  names: ["The Houses", "The Oval", "Peters Field"], once: true },
  { id: "rows",      at: 0.65, flavor: "resi",   way: "row",     storeys: 4,   maxFloors: 6,  yr: [1870, 1905, 0.80, 1950, 1990], pitch: [79, 90],  aspect: [2.2, 3.1],  names: ["The Brownstones", "The Rows", "The Terraces", "Strivers Row"] },
  { id: "renewed",   at: 0.55, flavor: "modern", way: "estate",  storeys: null, maxFloors: 40, yr: null,                           pitch: [88, 112], aspect: [1.2, 1.9],  names: ["The Landfill", "New Quay", "The Esplanade"], shore: true, once: true },
  { id: "villas",    at: 0.95, flavor: "resi",   way: "villa",   storeys: 2.5, maxFloors: 4,  yr: [1905, 1940, 0.70, 1950, 1995], pitch: [84, 100], aspect: [1.9, 2.8],  names: ["The Crescents", "The Gardens", "The Ridge", "Fieldstone"] },
];
const ROW_STOREYS = 4;

/** The kinds for `n` open neighbourhoods, `spots` = [{ t: 0 centre to 1 edge, shore: share of its ground by the water }]. */
export function dealCharacters(spots, D) {
  const used = new Map();
  return spots.map((spot) => {
    // each kind once, until every kind the ground allows is on the map
    const can = CHARACTERS.filter((c) => !(c.shore && spot.shore < 0.25) && !(c.once && used.get(c.id)));
    const least = Math.min(...can.map((c) => used.get(c.id) ?? 0));
    const w = CHARACTERS.map((c) => (can.includes(c) && (used.get(c.id) ?? 0) === least ? TM.exp(-(TM.pow(spot.t - c.at, 2)) / (2 * 0.22 * 0.22)) : 0));
    let r = D.rand() * w.reduce((a, x) => a + x, 0), k = w.length - 1;
    for (let i = 0; i < w.length; i++) { r -= w[i]; if (r <= 0) { k = i; break; } }
    while (!w[k] && k > 0) k--;
    used.set(CHARACTERS[k].id, (used.get(CHARACTERS[k].id) ?? 0) + 1);
    return CHARACTERS[k];
  });
}

/** What a kind changes in its preset (citygen.mjs FLAVOR). */
export const presetOf = (c) => ({
  maxFloors: c.maxFloors, ...(c.yr ? { yr: c.yr } : {}), ...(c.storeys && c.maxFloors > 5 ? { rise: c.storeys / ROW_STOREYS } : {}),
});

/**
 * THE GROUND EACH NEIGHBOURHOOD HOLDS: the seed it lies nearest to, each seed pulling a little more or less than its
 * neighbours, on ground bent by two long waves, so that an edge wanders the way an edge between two real neighbourhoods
 * does. The blocks then take the neighbourhood their own middle falls in, so every edge runs down a street.
 *
 * `quarters` is plain data: { k, seeds: [{ key, xy, pull }], waves: [[kx, ky, phase, ax, ay]] }, drawn at scale 1; `k` is the
 * stretch cities.mjs scaleCity gives it.
 */
export function quarterAt(quarters) {
  const { k = 1, seeds, waves } = quarters;
  return (p) => {
    let x = p[0] / k, y = p[1] / k, dx = 0, dy = 0;
    for (const [kx, ky, ph, ax, ay] of waves) { const s = TM.sin(x * kx + y * ky + ph); dx += ax * s; dy += ay * s; }
    x += dx; y += dy;
    let best = null, bd = Infinity;
    for (const q of seeds) {
      const d = TM.hypot(x - q.xy[0], y - q.xy[1]) / q.pull;
      if (d < bd) { bd = d; best = q.key; }
    }
    return best;
  };
}

/** Two waves a few blocks long, `K` the size the town will be stretched to: edges wander about 70 m either way. */
export function edgeWaves(D, K) {
  return [[540, 62], [230, 26]].map(([len, amp]) => {
    const a = D.f(0, 2 * Math.PI), b = D.f(0, 2 * Math.PI), f = (2 * Math.PI * K) / len;
    return [TM.cos(a) * f, TM.sin(a) * f, D.f(0, 2 * Math.PI), (TM.cos(b) * amp) / K, (TM.sin(b) * amp) / K];
  });
}

/**
 * `n` points spread over `land` ([{ p, edge }]) clear of `taken`: each the best of a handful of draws, the one farthest from
 * what stands already (Mitchell, "Spectrally optimal sampling", SIGGRAPH 1991), which spaces them out without a grid.
 */
export function spread(n, land, taken, D, { clear = 0, draws = 10, want = () => true } = {}) {
  const ground = land.filter((l) => l.edge >= clear && want(l));
  const out = [];
  for (let i = 0; i < n && ground.length; i++) {
    let best = null, bd = -1;
    for (let t = 0; t < draws; t++) {
      const p = ground[Math.floor(D.rand() * ground.length) % ground.length].p;
      let d = Infinity;
      for (const q of taken) d = Math.min(d, TM.hypot(p[0] - q[0], p[1] - q[1]));
      for (const q of out) d = Math.min(d, TM.hypot(p[0] - q[0], p[1] - q[1]));
      if (d > bd) { bd = d; best = p; }
    }
    out.push(best);
  }
  return out;
}

// HOW MUCH DEARER THE MIDDLE OF A BIGGER TOWN IS, and how much taller that makes it.
//
// Until plan 25 the ground at the centre of every town was priced the same, 440 a foot, whether a thousand lots lay round it
// or ten thousand, and a tower's height is drawn on that price: so the tallest building was the same height in every size.
//   price    Combes, Duranton and Gobillon, "The costs of agglomeration" (IZA DP 7027): the price of land at a city's centre
//            rises with its people, elasticity 0.72. Ground at the edge of town is worth no more in a big one.
//   height   Ahlfeldt and McMillen, "Tall buildings and land values: height and construction cost elasticities in Chicago"
//            (Review of Economics and Statistics, 2018): height rises with the price of the land under it, 45% for
//            commercial buildings and 30% for homes.
// The two standing sizes are measured from the standard island, at the same people per acre, so land stands in for people.
export const LAND_BY_PEOPLE = 0.72, HEIGHT_BY_LAND = { work: 0.45, homes: 0.30 };
/** Times the standard island's: what the middle of a town of `K` times its width is worth over the edge's price. */
export const centrePrice = (K) => (K > 1 ? TM.pow(K * K, LAND_BY_PEOPLE) : 1);
/**
 * How far the centre reaches, times the plain stretch. Floor space follows the people, K^2, and the buildings are K^(2 x 0.72
 * x 0.45) taller, so the ground the centre stands on grows by the rest and its radius by the square root of that.
 */
export const centreReach = (K) => (K > 1 ? TM.pow(K, 1 - LAND_BY_PEOPLE * HEIGHT_BY_LAND.work) / K : 1);
