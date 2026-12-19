// THE STANDING NUMBERS.
//
// This exists because of a bug that lived in the engine for an unknown number
// of commits and that no harness in the repo could see: 27% of the city's
// commercial legs — every shopfront and small office below the suite floor —
// could not hold a tenant in any generated rent roll, in any year. Nothing was
// broken in a way a test could catch. Occupancy was simply, quietly, wrong
// everywhere, and every number downstream of it was wrong by the same amount.
//
// A gate catches a violated identity. A report catches a band being breached.
// NEITHER CATCHES A NUMBER THAT HAS ALWAYS BEEN WRONG, because there is nothing
// to compare it to. That is what this is: a committed record of what the engine
// measured at a known-good commit, so the next change can be diffed against it
// rather than against a memory.
//
//   pnpm baseline          write BASELINE.json from the current tree
//   pnpm baseline:check    measure now, diff against the committed file
//
// The check is a REPORT, not a gate, with one exception: metrics tagged `id`
// are identities and a move in them exits 1. Everything else prints its delta
// and leaves the judgement to a person. A baseline that fails on every honest
// improvement gets regenerated without being read, and then it is furniture.
//
// TWO RULES FOR ADDING A METRIC HERE.
//
//   It must be able to move. A metric pinned at a cap or a clamp measures the
//   cap. Before adding one, perturb something upstream and check that it
//   responds — CLAUDE.md documents three checks in this repo that could not
//   fail and printed reassuring output for weeks.
//
//   It must be CHEAP. This has to be runnable on every change or it will not
//   be run on any. Target is under a minute in total. The expensive sweeps
//   stay where they are.
//
//   IT IS NOT, ANY MORE (2026-12-09), and that is recorded rather than hidden.
//   It ran in seventeen seconds when it was written. The engine it measures
//   now takes about 1.7 s a month, so six seeds of 300 months one after
//   another came to about fifty minutes, and a run that long was stopped
//   rather than read. Each seed now runs in its own process, as many at once
//   as the machine has cores (BASELINE_JOBS= to change it), which is the
//   longest seed's time when there are cores enough: about 11 minutes on six
//   cores, 17 on four. The seeds and the months are not cut to make it
//   quicker: they are the measurement (see below). What would make it quick
//   again is a faster engine (OPTIMIZATION_HANDOFF.md).
//
// AND IT MUST NOT MEASURE THE CLOCK. The first cut of this sampled everything
// at month 300 and reported lot affordability as ZERO — which looked like a
// catastrophic regression and was nothing of the kind. Affordability is
// CYCLICAL: 8-12% of lots pencil mid-cycle and almost none do at the turns, so
// a one-month snapshot reports the phase of the cycle rather than the level of
// anything. Every cyclical quantity here is therefore a MEAN OVER THE LAST TEN
// YEARS, sampled annually. Only genuine stocks — buildings standing, floor
// area, cumulative demolitions — are read at the end, because those are the
// numbers a point-in-time reading actually describes.
//
// AND IT MUST NOT MEASURE THE SEED, which is the same fault one level up and
// cost a whole investigation to find. Three seeds recorded a 49% fall in the
// office rent index and a 72% fall in median land value against the previous
// commit — the exact signature of a real regression, and the exact size of one
// this file was written after. It was neither. The commit under suspicion
// changed how a rival firm's opening debt is sized, which changed the NUMBER
// of rng() draws, which re-rolls the century: same code, different world.
//
// Six seeds, measured either side of that commit, ten-year means:
//
//   before   219.3  178.2   80.7  169.0  276.5  117.6
//   after     96.1  284.1   83.9   88.6  162.5   56.7
//
// Two seeds up, four down, individual moves of +60% to -56%, and a difference
// in means of 26% against a cross-seed spread of 3.4x. The dispersion IS the
// measurement: with a five-fold spread between cities, a three-seed median
// cannot resolve anything smaller than a factor of two, so every re-roll
// reads as a catastrophe and a genuine halving would read as one seed being
// unlucky. Six seeds is the compromise the minute-long budget allows — still
// noisy on rent and land, honest about it here, and enough that a real level
// shift moves the median in the same direction as the mean.
//
// If you are chasing a move in rentIdx or land after a commit that touched
// anything stochastic, RE-ROLL BEFORE YOU DIAGNOSE. Run both builds over a
// wider seed set and compare the distributions, not the medians.
import { unlinkSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execSync, spawn } from "node:child_process";
import { availableParallelism, cpus, tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..");
const FILE = join(ROOT, "BASELINE.json");

// PAIRED ATTRIBUTION. `RS_QA=/abs/qa-build` measures another build and
// `SEEDS=a,b,...` another seed set; `DUMP=out.json` writes every seed's row
// rather than the median, and neither touches BASELINE.json. Two dumps on the
// same seeds are what tools/baseline-paired.mjs compares.
import { qaEngine } from "../test/qa-engine.mjs";
const E = await qaEngine();
const { makeCity } = await import(pathToFileURL(join(ROOT, "src", "citygen", "index.mjs")).href);
const { appWhere } = await import(pathToFileURL(join(ROOT, "test", "city.mjs")).href);
// Build RS_QA with node tools/engine-rs.mjs --typed-state <dir> --qa.

const med = (a) => { const s = [...a].filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : NaN; };
const pct = (a, p) => { const s = [...a].filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[Math.floor(p * (s.length - 1))] : NaN; };

// ---------------------------------------------------------------- the probes
//
// Each returns { key: value } and says, in its comment, what going wrong looks
// like. `id` in the name marks an identity: it is not allowed to move at all.
// `CITY_SEED` and `PLAN` measure another town or street plan (attribution
// only; the committed baseline is the reference town at the current plan).
const CITY = "somewhere", CITY_SEED = Number(process.env.CITY_SEED ?? 1);
const PLAN = process.env.PLAN ? Number(process.env.PLAN) : undefined;
const SEEDS = process.env.SEEDS ? process.env.SEEDS.split(",").map(Number) : [550991, 12007, 73303, 4242, 91117, 20603];

function freshCity() {
  const built = makeCity(CITY, CITY_SEED, PLAN ? { planV: PLAN } : {});
  E.normalizeParcels(built.parcels);
  return { size: built.size, parcels: built.parcels, adjacency: built.adjacency, bbls: Object.keys(built.parcels) };
}

/**
 * THE ONE THAT WOULD HAVE CAUGHT IT. Generate a rent roll for every standing
 * commercial building and ask what share of legs got no tenant at all, and
 * what the city's commercial occupancy comes to. A leg that cannot be let is
 * invisible to every other harness: nothing is out of balance, no band is
 * breached, the city just runs permanently emptier than it should.
 */
function rolls(g, base) {
  let zero = 0, tot = 0, sf = 0, let_ = 0;
  for (const bbl of base.bbls) {
    const r = E.resolveRec(base.parcels, g, bbl);
    if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
    const h = { bbl, tenants: [], occ: 0, condition: E.initialCondition(r), boughtM: g.month, costBasis: 0, programsDone: {} };
    E.genRentRoll(g, r, h);
    for (const u of Object.keys(E.mixOf(r))) {
      if (u === "multifamily") continue;
      // RENTABLE feet, the same basis the roll is now let on. Dividing a
      // rentable roll by gross feet read 0.65 for a stock that was 80% let.
      const leg = E.useRentableSf(r, u);
      if (leg < 400) continue;
      tot++;
      const leased = h.tenants.filter((t) => (t.use ?? u) === u).reduce((a, t) => a + t.sf, 0);
      if (leased === 0) zero++;
      sf += leg; let_ += leased;
    }
  }
  return {
    "roll.deadLegShare": +(zero / Math.max(1, tot)).toFixed(4),
    "roll.commercialOcc": +(let_ / Math.max(1, sf)).toFixed(4),
  };
}

/**
 * THE ONE THAT WOULD HAVE CAUGHT THE 2026-08 PLAYTEST FAULT.
 *
 * How full this city's buildings are has two answers in this engine and nothing
 * ever asked them to agree. `econ.cityVac[k]` is a city-level scalar with its
 * own absorption process; `useOccupancy(rec, econ, use)` is what every valuation
 * — assetValue, noiYr, the ask on every listing — believes about an individual
 * building. They are the same quantity, and CLAUDE.md fake number 3 says one of
 * two answers to it is fiction.
 *
 * Measured when this was added, sf-weighted over the built stock: the building
 * model ran 9-16pp under `1 - cityVac` depending on class and seed. Nothing was
 * out of balance, no band moved, `pnpm gate` was green, and the city was simply
 * quietly wrong everywhere — which is the exact fault class the header of this
 * file describes and the reason it exists.
 *
 * Reported as the GAP in points, stabilised so the lease-up calendar is not in
 * it: a building mid-lease-up is honestly emptier than the market and that is
 * not a disagreement. Near zero is the identity holding.
 */
function occIdentity(g, base) {
  const acc = {};
  for (const bbl of base.bbls) {
    const r = E.resolveRec(base.parcels, g, bbl);
    if (!r || r.class === "land" || !(r.bldgArea > 0)) continue;
    for (const u of Object.keys(E.mixOf(r))) {
      const leg = E.useSf(r, u);
      if (leg < 400) continue;
      (acc[u] ??= { sf: 0, occ: 0 });
      acc[u].sf += leg;
      acc[u].occ += leg * E.useOccupancy(r, g.econ, u, true);
    }
  }
  const out = {};
  for (const k of ["office", "retail", "multifamily", "industrial"]) {
    const a = acc[k];
    if (!a || !a.sf) continue;
    const city = 1 - (g.econ.cityVac?.[k] ?? 0);
    out[`occGap.${k}`] = +((city - a.occ / a.sf) * 100).toFixed(2);
  }
  return out;
}

/** Land, across the whole city. A distribution, not a mean — the spread is the story. */
function land(g, base) {
  const psf = base.bbls.map((b) => {
    const r = E.resolveRec(base.parcels, g, b);
    return r?.lotArea ? E.landValue(r, g.econ) / r.lotArea : NaN;
  });
  return {
    "land.p10": +pct(psf, 0.10).toFixed(2),
    "land.med": +med(psf).toFixed(2),
    "land.p90": +pct(psf, 0.90).toFixed(2),
  };
}

/**
 * CAN A BUILDER PAY THE ASKING PRICE? This ran at ZERO — not few, zero — for an
 * entire era of this engine, because land was priced strictly above every
 * builder's residual by construction. A market where nothing pencils is a
 * market with no development in it, and the number that says so is this one.
 */
function pencils(g, base) {
  let ok = 0, n = 0;
  for (const b of base.bbls) {
    const r = E.resolveRec(base.parcels, g, b);
    if (!r?.lotArea || (r.bldgArea > 0)) continue;
    const read = E.landRead(r, g.econ);
    n++;
    if (read.builder >= read.psf) ok++;
  }
  return { "dev.affordableLotShare": +(ok / Math.max(1, n)).toFixed(4) };
}

/** The space market, by class: where vacancy actually sits. */
function space(g) {
  const out = {};
  for (const k of ["office", "retail", "multifamily", "industrial"]) {
    out[`vac.${k}`] = +(g.econ.cityVac?.[k] ?? NaN).toFixed(4);
    out[`rentIdx.${k}`] = +(g.econ.rentIdx?.[k] ?? NaN).toFixed(4);
  }
  return out;
}

/** The city itself: does it still build and still tear down. */
function city(g, base) {
  let standing = 0, area = 0;
  for (const b of base.bbls) {
    const r = E.resolveRec(base.parcels, g, b);
    if (r && r.class !== "land" && r.bldgArea > 0) { standing++; area += r.bldgArea; }
  }
  return {
    "city.buildings": standing,
    "city.floorAreaM": +(area / 1e6).toFixed(3),
    "city.demolished": g.demolished ?? 0,
    "city.employed": g.econ.jobs ?? 0,
    "city.population": g.econ.population ?? 0,
    // desks closed by their regulator over the run (a stock: failures to date)
    "bank.failures": (g.bankFails ?? []).length,
  };
}

/**
 * HOW OFTEN THE MODEL IS RESTING ON A RAIL.
 *
 * CLAUDE.md, fault five: "A clamp that stops a number going somewhere absurd
 * is fine as a guard and is a bug when it is LOAD-BEARING. If a variable rests
 * against its rail in normal play, the rail is holding up the model."
 *
 * That is not something you notice by reading. It is something you notice by
 * counting, and until this existed nobody counted. The regression that made
 * this file necessary ended at exactly such a rail: the office cap rate went
 * from binding its 11% ceiling in 1.8% of months to 7.0%, and once it was
 * pinned there the land residual collapsed to zero and the entire land market
 * came to rest on the generator's static texture. Every gate in the repo was
 * green the whole time, because nothing had ever asked the question.
 *
 * These are the rails that carry prices. A number here climbing is the model
 * losing a degree of freedom, whatever else the run looks like.
 */
function rails(g, acc) {
  for (const k of ["office", "retail", "multifamily", "industrial"]) {
    const c = g.econ.capRate?.[k];
    if (Number.isFinite(c)) {
      if (c >= 10.999) acc[`rail.cap.${k}.hi`] = (acc[`rail.cap.${k}.hi`] ?? 0) + 1;   // the 11% ceiling
      if (c <= 3.401) acc[`rail.cap.${k}.lo`] = (acc[`rail.cap.${k}.lo`] ?? 0) + 1;    // the 3.4% floor
    }
    const v = g.econ.cityVac?.[k];
    // market.ts caps citywide vacancy at 45%; test H already notes that AT the
    // clamp this number stops being a measurement
    if (Number.isFinite(v) && v >= 0.4499) acc[`rail.vac.${k}.hi`] = (acc[`rail.vac.${k}.hi`] ?? 0) + 1;
    // AND THE FLOOR, WHICH IS THE ONE THAT ACTUALLY BINDS.
    //
    // Twelve rails were watched here and the frictional vacancy floor was not
    // among them — only the 45% ceiling, which never binds. So the file counted
    // eleven rails that do nothing and missed the one holding up the model.
    // Measured over 600 months, industrial vacancy takes 157 distinct values in
    // town 0 and its minimum is 1.5400% in every town, which is
    // `NATURAL_VAC.industrial * 0.22` to the digit. market.ts already carries
    // the scars — line 1943 records office resting on this same rail 26.9% of
    // all months, and line 2285 a class "pinned at its absolute frictional
    // floor" — so this has been found by hand, twice, and then lost again
    // because nothing counted it.
    //
    // The floor itself is defensible: some share of every market is empty
    // because tenants are moving. A market that RESTS on it is not, because
    // then the floor is setting the vacancy rather than bounding it, and every
    // rent, cap rate and appraisal downstream is reading a constant.
    // Read from the engine, never mirrored. The floor was `frictionFloor`, a
    // share of a vacancy norm, retired 2026-11-07 (there is no such norm):
    // it is the residence vacancy now, the mechanism's own floor.
    const fr = E.residenceVac(g.econ, k);
    if (Number.isFinite(v) && v <= fr * 1.001) acc[`rail.vac.${k}.lo`] = (acc[`rail.vac.${k}.lo`] ?? 0) + 1;
    // THE CAPACITY CLAMP (MDGA F1). Not the frictional floor: the point where
    // every suite that can be let IS let and occupied is held at housable
    // minus the suites between tenants. Vacancy resting here means demand is
    // queued against a city that is not building — the floor-area shortage
    // the frictional rail cannot see, because it sits above it.
    const rv = E.residenceVac(g.econ, k);
    if (Number.isFinite(v) && Number.isFinite(rv) && v <= rv + 0.0005) acc[`rail.occ.${k}.cap`] = (acc[`rail.occ.${k}.cap`] ?? 0) + 1;
  }
  // THE CREDIT WINDOW AND THE DESKS' PRICES (ONE_ECONOMY_PLAN.md step 5).
  // The window is the desks' capital-weighted appetite now, mapped onto its
  // old 0.4-1.25 scale and clamped to it as a guard: if it rests on either
  // end the clamp is doing the work. A desk's quote is floored at its own
  // cash cost (pricing.ts costFloor) — an economic floor, counted so it can be
  // seen. (The competitive pitch has no band: it is limited by the desk's
  // capital headroom and its economic cost, lenders.ts priceDesks.)
  const ci = g.econ.creditIdx;
  if (Number.isFinite(ci) && ci <= 0.4001) acc["rail.credit.lo"] = (acc["rail.credit.lo"] ?? 0) + 1;
  if (Number.isFinite(ci) && ci >= 1.2499) acc["rail.credit.hi"] = (acc["rail.credit.hi"] ?? 0) + 1;
  // (an engine from before the desks priced themselves has none of this: an
  // ENGINE= paired run against it reads these as absent, not as a crash)
  if (E.liveSpread) for (const l of g.lenders ?? []) {
    if (l.failedM !== undefined) continue;
    const px = g.econ.deskPx?.[l.name];
    if (!px) continue;
    acc.__desk = (acc.__desk ?? 0) + 1;
    const p = E.PRODUCTS.find((x) => x.lender === l.name && E.lossClassOf(x) === "income");
    if (p && incomeSpread(px, p, l.name) <= E.costFloor(px, "income") + 1e-9) acc["rail.bank.floor"] = (acc["rail.bank.floor"] ?? 0) + 1;
  }
  acc.__n = (acc.__n ?? 0) + 1;
}

/**
 * A desk's live spread on income paper. liveSpread(px, cls, el) since
 * badb235d (no spread sheet); calling it with the old (px, sheet, cls) shape
 * put the sheet in `cls` and "income" in `ease`, so every spread read NaN —
 * bank.seniorSpread sat at null in BASELINE.json and rail.bank.floor (which
 * also needed the deleted `p.spread`) could never count. An ENGINE= paired
 * run against an engine from before badb235d still has the sheet and the
 * old shape, so it is called that way there.
 */
function incomeSpread(px, p, key) {
  return p.spread !== undefined ? E.liveSpread(key, p.spread, "income") : E.liveSpread(key, "income");
}

/**
 * THE BANKS (ONE_ECONOMY_PLAN.md step 5), ten-year means: the credit window,
 * the town's senior spread over the ten-year (each open desk's flagship
 * income-property sheet at its live price, book-weighted), and the desks'
 * charge-offs as a share of their book, a year.
 */
function banks(g) {
  if (!E.liveSpread) return { "credit.idx": +(g.econ.creditIdx ?? NaN).toFixed(4) };
  const live = (g.lenders ?? []).filter((l) => l.failedM === undefined && g.econ.deskPx?.[l.name]);
  let w = 0, sp = 0;
  for (const l of live) {
    const p = E.PRODUCTS.find((x) => x.lender === l.name && E.lossClassOf(x) === "income" && !x.floating);
    if (!p) continue;
    w += Math.max(1, l.book); sp += Math.max(1, l.book) * incomeSpread(g.econ.deskPx[l.name], p, l.name);
  }
  const book = (g.lenders ?? []).reduce((a, l) => a + Math.max(0, l.book), 0);
  const co = (g.lenders ?? []).reduce((a, l) => a + (l.incPrevYr?.chargeOffs ?? 0), 0);
  return {
    "credit.idx": +(g.econ.creditIdx ?? NaN).toFixed(4),
    "bank.seniorSpread": +(w > 0 ? sp / w : NaN).toFixed(3),
    "bank.chargeOffPct": +(book > 0 ? 100 * co / book : NaN).toFixed(3),
  };
}

// ---------------------------------------------------------------- run it
const MONTHS = Number(process.env.MONTHS ?? 300);   // twenty-five years (MONTHS= for a paired run)
const WINDOW = 120;          // the last ten of them, which is more than a cycle

function measure() {
  const out = {};
  for (const seed of SEEDS) {
    const base = freshCity();
    // As the game opens a town (test/city.mjs appWhere). The reference town is
    // the standard city, where passing its size changes nothing; WHERE=0 skips it.
    let g = E.firstListings(E.newGame(seed, base.parcels, undefined, undefined, appWhere(base)), base.parcels, base.bbls);
    const samples = {};
    let failures=0, bankNet=0;
    const failed=new Set();
    const railAcc = {};
    const start = { floor: city(g, base)["city.floorAreaM"], jobs: g.econ.jobs ?? 0 };
    for (let m = 0; m < MONTHS; m++) {
      g = E.advanceQuarter(g, base.parcels, base.bbls, base.adjacency);
      if(g.month!==m+1) throw Error(`seed ${seed} frozen at ${g.month}`);
      if(g.gameOver) failures++;
      for(const r of g.rivals) if(r.failedM!=null) failed.add(r.id);
      if(g.month%12===11) for(const bank of g.lenders) bankNet+=bank.netIncomeYr;
      // every month, not annually — a rail that binds for a quarter and lets go
      // is exactly the thing an annual sample would miss
      rails(g, railAcc);
      // The frozen world: advanceQuarter returns state UNCHANGED once gameOver
      // is set, so an un-resurrected probe silently stops and every later month
      // is a copy of the month it died in. See CLAUDE.md.
      if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
      // Annually across the last ten years: enough samples to average a cycle
      // out, few enough that regenerating every rent roll in the city stays
      // cheap.
      if (m >= MONTHS - WINDOW && (MONTHS - 1 - m) % 12 === 0) {
        const row = { ...rolls(g, base), ...land(g, base), ...pencils(g, base), ...space(g), ...occIdentity(g, base), ...banks(g) };
        for (const [k, v] of Object.entries(row)) (samples[k] ??= []).push(v);
      }
    }
    // cyclical quantities: the mean of their own trajectory. stocks: the end.
    const row = {};
    for (const [k, vals] of Object.entries(samples)) {
      row[k] = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
    }
    Object.assign(row, city(g, base));
    row["player.terminalEvents"]=failures;
    row["firms.failed"]=failed.size;
    row["firms.debt"]=g.rivals.reduce((t,r)=>t+r.debt,0);
    row["bank.netIncomeThroughNovember"]=bankNet;
    row["construction.open"]=g.cityJobs?.length??0;
    // rails as a SHARE OF MONTHS, and every rail we watch is reported even when
    // it never bound — a metric that only appears once it goes wrong is a
    // metric nobody can see going wrong.
    const n = railAcc.__n || 1;
    for (const k of ["office", "retail", "multifamily", "industrial"]) {
      row[`rail.cap.${k}.hi`] = +((railAcc[`rail.cap.${k}.hi`] ?? 0) / n).toFixed(4);
      row[`rail.cap.${k}.lo`] = +((railAcc[`rail.cap.${k}.lo`] ?? 0) / n).toFixed(4);
      row[`rail.vac.${k}.hi`] = +((railAcc[`rail.vac.${k}.hi`] ?? 0) / n).toFixed(4);
      row[`rail.vac.${k}.lo`] = +((railAcc[`rail.vac.${k}.lo`] ?? 0) / n).toFixed(4);
      row[`rail.occ.${k}.cap`] = +((railAcc[`rail.occ.${k}.cap`] ?? 0) / n).toFixed(4);
    }
    row["rail.credit.lo"] = +((railAcc["rail.credit.lo"] ?? 0) / n).toFixed(4);
    row["rail.credit.hi"] = +((railAcc["rail.credit.hi"] ?? 0) / n).toFixed(4);
    const nd = railAcc.__desk || 1;
    row["rail.bank.floor"] = +((railAcc["rail.bank.floor"] ?? 0) / nd).toFixed(4);
    // DOES THE CITY GROW INTO ITS DEMAND (MDGA F1): floor area against jobs
    // over the whole run, as end/start ratios. A city whose jobs grow 60%
    // while its floor area grows 20% is queueing tenants, not housing them.
    row["city.floorGrowth"] = +(row["city.floorAreaM"] / Math.max(1e-9, start.floor)).toFixed(4);
    row["city.jobGrowth"] = +((g.econ.jobs ?? 0) / Math.max(1, start.jobs)).toFixed(4);
    for (const [k, v] of Object.entries(row)) {
      if(!Number.isFinite(v)) throw Error(`invalid baseline metric ${k}, seed ${seed}`);
      (out[k] ??= []).push(v);
    }
  }
  return out;
}

/**
 * ONE PROCESS A SEED. The seeds do not share anything, so each runs in a
 * child of its own (this file, one seed, its rows dumped to a file) and the
 * rows are put back together in seed order. A child is this script with
 * BASELINE_CHILD set, which measures and dumps and does nothing else.
 */
async function measureAll() {
  if (process.env.BASELINE_CHILD || SEEDS.length < 2) return measure();
  const jobs = Math.max(1, Math.min(SEEDS.length, Number(process.env.BASELINE_JOBS ?? Math.min(2,availableParallelism?.() ?? cpus().length))));
  const self = fileURLToPath(import.meta.url);
  const dumps = SEEDS.map((seed) => join(tmpdir(), `baseline-${process.pid}-${seed}.json`));
  const t0 = Date.now();
  console.log(`  ${SEEDS.length} seeds x ${MONTHS} months, ${jobs} at a time`);
  let next = 0;
  const one = () => new Promise((resolve, reject) => {
    const i = next++;
    if (i >= SEEDS.length) return resolve();
    const t1 = Date.now();
    const child = spawn(process.execPath, [self], {
      stdio: ["ignore", "ignore", "inherit"],
      env: { ...process.env, SEEDS: String(SEEDS[i]), DUMP: dumps[i], BASELINE_CHILD: "1" },
    });
    child.on("error", reject);
    child.on("exit", (code,signal) => {
      if (code !== 0) return reject(new Error(`seed ${SEEDS[i]} exited ${signal ?? code}`));
      console.log(`  seed ${SEEDS[i]} done in ${((Date.now() - t1) / 60000).toFixed(1)} min`);
      one().then(resolve, reject);
    });
  });
  await Promise.all(Array.from({ length: jobs }, one));
  const out = {};
  for (const f of dumps) {
    const { rows } = JSON.parse(readFileSync(f, "utf8"));
    unlinkSync(f);
    for (const [k, v] of Object.entries(rows)) (out[k] ??= []).push(...v);
  }
  console.log(`  measured in ${((Date.now() - t0) / 60000).toFixed(1)} min`);
  return out;
}

if(!Number.isSafeInteger(MONTHS)||MONTHS<1||new Set(SEEDS).size!==SEEDS.length||SEEDS.some(x=>!Number.isInteger(x)||x<=0||x>0xffffffff)) throw Error("invalid horizon or seeds");
if(process.env.BASELINE_JOBS && !(Number.isSafeInteger(+process.env.BASELINE_JOBS)&&+process.env.BASELINE_JOBS>0)) throw Error("invalid BASELINE_JOBS");
const rows = await measureAll();
if(!Object.keys(rows).length || Object.values(rows).some(a=>a.length!==SEEDS.length||!a.every(Number.isFinite))) throw Error("incomplete measurements");
if (process.env.DUMP) {
  writeFileSync(process.env.DUMP, JSON.stringify({ seeds: SEEDS, scenario:{city:CITY,citySeed:CITY_SEED,plan:PLAN??null,months:MONTHS,where:process.env.WHERE!=="0"}, rows }) + "\n");
  if (!process.env.BASELINE_CHILD) console.log(`  wrote ${process.env.DUMP}`);
  process.exit(0);
}
// the median across seeds, so one unlucky city cannot move the record
const now = {};
for (const [k, vals] of Object.entries(rows)) now[k] = +med(vals).toFixed(4);
const mode = process.argv[2] === "--check" ? "check" : "write";
let commit = "unknown";
try { commit = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim(); } catch { /* not a repo */ }

if (mode === "write") {
  if(process.argv.length>2 || process.env.SEEDS || process.env.MONTHS || process.env.PLAN || process.env.CITY_SEED) throw Error("custom runs must use DUMP or --check");
  if (existsSync(FILE)) throw Error("historical baseline protected. Export a separate DUMP for review");
  writeFileSync(FILE, JSON.stringify({ commit, city: CITY, citySeed: CITY_SEED, seeds: SEEDS, months: MONTHS, metrics: now }, null, 2) + "\n");
  console.log(`\n  wrote BASELINE.json at ${commit} — ${Object.keys(now).length} metrics\n`);
  for (const [k, v] of Object.entries(now)) console.log(`  ${k.padEnd(28)}${String(v).padStart(14)}`);
  console.log("");
  process.exit(0);
}

if (!existsSync(FILE)) {
  console.error("  No BASELINE.json. Run `pnpm baseline` on a commit you trust first.");
  process.exit(1);
}
const was = JSON.parse(readFileSync(FILE, "utf8"));
const comparable=was.months===MONTHS && was.citySeed===CITY_SEED && was.city===CITY && !PLAN && JSON.stringify(SEEDS)===JSON.stringify(was.seeds);
if(!comparable || process.env.WHERE==="0") { console.warn("DIAGNOSTIC ONLY: inputs differ from historical baseline"); process.exitCode=1; }
console.log(`\n  BASELINE ${was.commit} -> now ${commit}\n`);
console.log(`  ${"metric".padEnd(28)}${"baseline".padStart(14)}${"now".padStart(14)}${"change".padStart(11)}`);
const moved = [];
for (const k of Object.keys({ ...was.metrics, ...now })) {
  const a = was.metrics[k], b = now[k];
  if (a === undefined) { console.log(`  ${k.padEnd(28)}${"—".padStart(14)}${String(b).padStart(14)}${"NEW".padStart(11)}`); continue; }
  if (b === undefined) { process.exitCode=1; console.log(`  ${k.padEnd(28)}${String(a).padStart(14)}${"—".padStart(14)}${"GONE".padStart(11)}`); moved.push(k); continue; }
  if(!Number.isFinite(a)) throw Error("invalid historical observation "+k);
  const d = a === 0 ? (b === 0 ? 0 : Infinity) : (b - a) / Math.abs(a);
  const flag = Math.abs(d) < 0.005 ? "" : `${(d * 100).toFixed(1)}%`;
  console.log(`  ${k.padEnd(28)}${String(a).padStart(14)}${String(b).padStart(14)}${flag.padStart(11)}`);
  if (Math.abs(d) >= 0.005) moved.push(k);
}
console.log(`\n  ${moved.length} of ${Object.keys(was.metrics).length} metrics moved by more than half a per cent.`);
console.log(`  This is a REPORT. Movement is not failure — a fix that improves the world`);
console.log(`  moves numbers, and that is the point. What it is for is making sure nobody`);
console.log(`  moves one WITHOUT NOTICING.\n`);
