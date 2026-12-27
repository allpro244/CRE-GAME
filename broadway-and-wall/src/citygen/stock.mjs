import * as TM from "./maths.mjs";
// City plan 22. The map worker runs before the native engine is available.
// Keep these dimensional rules aligned with month/lots.rs and land/value.rs.
export function rentableArea(gross, floors) {
  if (!(gross > 0)) return 0;
  const plate = gross / Math.max(1, floors);
  const lift = floors >= 5 || (floors >= 3 && plate >= 3000);
  const core = floors <= 1 ? 0 : 360 + (lift ? 60 : 0);
  return gross * Math.min(.92, Math.max(.72, .93 - core / Math.max(400, plate)));
}

const premiums = [[4, 1], [13, 1.16], [24.5, 1.48], [40, 1.85], [60, 2]];
function heightCost(floors) {
  for (let i = 1; i < premiums.length; i++) {
    const [x, y] = premiums[i], [a, b] = premiums[i - 1];
    if (floors <= x) return y + (floors - x) * (y - b) / (x - a);
  }
  return premiums.at(-1)[1];
}

// An ordinary tower draw is a proposal. Compare the land and hard cost per
// rentable foot with repeating walkups on equivalent nearby sites. Preserve
// the proposal if it wins. No automatic increase for the hottest parcel.
export function towerFloors(pp, walkup, displacementPsf = 0) {
  const floors = pp.numfloors;
  if (floors <= walkup) return floors;
  const plate = pp.bldgarea / floors;
  const hard = pp.bldgclass.startsWith("O") ? 254 : 300;
  // Building outward also buys out earlier improvements on the extra
  // land. Comparing n floors with n/walkup equivalent sites cancels the
  // acquisition of the first site's improvements on both sides.
  const land = pp.assessland / .45 + pp.lotarea * displacementPsf;
  const cost = n => (land + hard * heightCost(n) * plate * n) / rentableArea(plate * n, n);
  const alternative = cost(walkup);
  // Keep the tallest viable version of this proposal. Looking at every
  // floor avoids artificial bunching at the interpolation breakpoints.
  for (let f = floors; f > walkup; f--) {
    if (cost(f) <= alternative) return f;
  }
  return walkup;
}

// Use the station and mill distance scales from build.mjs. Deposit the
// original employment sites only AFTER scoring all proposals in a decade.
// No tower creates the employment that justifies its own location.
export function settleCohorts(lots, stations, parcels, build) {
  const districts = new Map();
  for (const { properties: p } of parcels) {
    if (!districts.has(p.district)) districts.set(p.district, { land: 0, improvements: 0 });
    districts.get(p.district).land += p.lotarea;
  }
  const reach = 340;
  const cells = new Map();
  const cohorts = new Map();
  for (const b of lots) {
    const period = Math.floor(b.pf.properties.yearbuilt / 10);
    if (!cohorts.has(period)) cohorts.set(period, []);
    cohorts.get(period).push(b);
  }
  const key = (x, y) => x * 100003 + y;
  for (const decade of [...cohorts.keys()].sort((a, b) => a - b)) {
    const cohort = cohorts.get(decade);
    for (const b of cohort) {
      const district = districts.get(b.pf.properties.district);
      build(b, district.improvements / district.land);
      const [x, y] = b.c;
      let transit = 0, jobs = 0, industry = 0;
      for (const { xy: [sx, sy] } of stations) {
        transit = Math.max(transit, TM.exp(-(TM.pow(x - sx, 2) + TM.pow(y - sy, 2)) / (2 * 280 ** 2)));
      }
      const gx = Math.floor(x / reach), gy = Math.floor(y / reach);
      for (let i = gx - 1; i <= gx + 1; i++) for (let j = gy - 1; j <= gy + 1; j++) {
        const cell = cells.get(key(i, j));
        if (!cell) continue;
        const d = TM.hypot(x - cell.x / cell.jobs, y - cell.y / cell.jobs);
        const weight = TM.exp(-d / reach);
        jobs += weight * cell.jobs;
        industry += weight * cell.industry;
      }
      b.access = { transit, jobs, industry };
    }
    for (const b of cohort) {
      const p = b.pf.properties, letter = p.bldgclass[0];
      // Earlier surviving improvements per square foot of district land,
      // including open sites at zero. All values in opening dollars.
      districts.get(p.district).improvements += (p.assesstot - p.assessland) / .45;
      const perJob = { O: 230, K: 400, E: 550 }[letter];
      if (!perJob) continue;
      const jobs = rentableArea(p.bldgarea, p.numfloors) / perJob;
      const [x, y] = b.c, k = key(Math.floor(x / reach), Math.floor(y / reach));
      if (!cells.has(k)) cells.set(k, { jobs: 0, industry: 0, x: 0, y: 0 });
      const cell = cells.get(k);
      cell.jobs += jobs;
      if (letter === "E") cell.industry += jobs;
      cell.x += x * jobs;
      cell.y += y * jobs;
    }
  }
}
