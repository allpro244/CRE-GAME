// THE HOUSEHOLD REGISTER: DETERMINISTIC, SAVABLE, AND IT ADDS UP.
//
//   node test/households.mjs          (pnpm households:test)
//
// The household micro-simulation (engine-rs month/households.rs), and what can
// go wrong with it:
//   - the same seed gives the same register, month for month;
//   - its stream is mulberry32, step for step the engine's (rng.rs), and draws
//     on its own channel only (every other stream is where it would have been);
//   - a save, its columns as the game holds them or packed in base64 as older
//     saves stored them, loads back to the same register, and the loaded games
//     and the running one stay identical for a year;
//   - since ONE ECONOMY step 2 it IS the town's people: the engine's
//     population, unemployment and participation are the register's of the
//     month before, exactly; it opens with the labour force the opening's
//     jobs need; its island renters are the flats the street has let; its
//     jobless rate is its own flows' (guarded to 2.5-15%: a town opens in its
//     nation's cycle, and 2009-10 put many metros over 10%, BLS LAUS).
import { fixtureEngine } from "./fixture-engine.mjs";
import { replacer } from "./rs-engine.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import v8 from "node:v8";
import { isDeepStrictEqual } from "node:util";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { makeCity } = await import(pathToFileURL(join(HERE, "..", "src", "citygen", "index.mjs")).href);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const sha = (x) => createHash("sha256").update(x).digest("hex").slice(0, 16);
const regHash = (g) => sha(JSON.stringify(g.households, replacer));
const stateHash = (g) => sha(E.checkpoint(g));
/** What the register adds up to, weighted, by the engine's own reads. */
const register = (g) => E.reading(g, () => {
  const lab = E.registerLabour(g), r = g.households;
  return { lab, agents: r.n, wIsland: r.wIsland, islandRenters: lab.islandRenters, unemployment: lab.unemployed / lab.lf, medianBurden: E.mainlandStats(g).islandBurden, letFlats: E.islandRenterHouseholds(g) };
});

const city = makeCity("somewhere", 1);
E.normalizeParcels(city.parcels);
const bbls = Object.keys(city.parcels);
const SEED = 550991, MONTHS = Number(process.env.MONTHS ?? 18);
const start = () => E.firstListings(E.newGame(SEED, city.parcels), city.parcels, bbls);
const tick = (g) => { g = E.advanceQuarter(g, city.parcels, bbls, city.adjacency); return g.gameOver ? { ...g, gameOver: null, cash: 6e6 } : g; };

console.log("\nHOUSEHOLD REGISTER\n");

// two runs, same seed
let a = start(), b = start();
// the stream is the engine's PRNG
{
  const { own, engine } = E.streamDraws(a, "households", 12345, 1000);
  check(own.length === 1000 && own.every((x, k) => x === engine[k]), "the households stream is mulberry32, step for step the engine's (rng.rs)");
}

const hashesA = [], hashesB = [];
let lifeB = 0, lifeD = 0, lifeP = 0;
let stats0 = null, sumsOk = true, worst = "", booksFrom = 1, prevLab = null, lf0 = NaN, jobs0 = NaN, uNow = NaN;
for (let m = 1; m <= MONTHS; m++) {
  a = tick(a); b = tick(b);
  hashesA.push(regHash(a)); hashesB.push(regHash(b));
  const st = register(a), lab = st.lab;
  if (m === 1) stats0 = st;
  // the register's sums against the engine's aggregates, every month
  const dR = Math.abs(st.islandRenters / Math.max(1, st.letFlats) - 1);
  if (m === 1) { lf0 = lab.lf; jobs0 = a.econ.jobs; }
  const books = a.economy?.cur?.m === a.month;
  if (!books) booksFrom = m + 1;
  // the engine read LAST month's register: its people, its jobless rate, its participation
  const readOk = !prevLab || (a.econ.population === Math.round(prevLab.persons)
    && Math.abs(a.econ.unemployment - (prevLab.lf > 0 ? prevLab.unemployed / prevLab.lf : 0)) < 1e-9
    && Math.abs(a.econ.participation - prevLab.lf / prevLab.persons) < 1e-9);
  uNow = st.unemployment;
  lifeB += a.households.flow.births ?? 0; lifeD += a.households.flow.deaths ?? 0; lifeP += lab.persons;
  const uBad = !(st.unemployment >= 0.025 && st.unemployment <= 0.15);
  if (!readOk || dR > 0.03 || uBad) { sumsOk = false; worst ||= `month ${m}: population ${a.econ.population} (register a month ago ${prevLab ? Math.round(prevLab.persons) : "-"}), renters ${(100 * dR).toFixed(2)}% off the flats, unemployment ${(100 * st.unemployment).toFixed(2)}%`; }
  prevLab = lab;
}
check(hashesA.every((h, i) => h === hashesB[i]), `deterministic: ${MONTHS} months, the same register from the same seed (${hashesA.at(-1)})`);
check(new Set(hashesA).size === hashesA.length, "and it moves: no two months' registers alike");
check(sumsOk, `every month the engine's population, unemployment and participation are the register's of the month before, its island renter households are the street's let flats (within 3%), and its jobless rate is in 2.5-15% (now ${(100 * uNow).toFixed(1)}%; the books open month ${booksFrom})${worst ? " — " + worst : ""}`);
check(Math.abs(lf0 * (1 - stats0.unemployment) / jobs0 - 1) < 0.03, `it opens with the labour force the opening's jobs need: ${Math.round(lf0)} in it at ${(100 * stats0.unemployment).toFixed(1)}% jobless for ${jobs0} jobs`);
check(stats0.agents > 3000 && stats0.wIsland === 1, `island renters one for one at the opening: ${stats0.agents} agents (${Math.round(stats0.islandRenters)} island renters + the region's ${stats0.agents - Math.round(stats0.islandRenters)})`);
check(stats0.medianBurden > 0.25 && stats0.medianBurden < 0.36, `the opening's median rent burden ${(100 * stats0.medianBurden).toFixed(1)}% (the engine's flats are built on 30%)`);
check(Math.round(E.registerLabour(a).persons) > 0 && a.econ.population > 0, `the town's population is the register's people: ${Math.round(a.econ.population)}`);

// HOUSEHOLDS STAGE 2: the households decide, and the engine reads what they decided
{
  const r = a.households, st = register(a), lab = st.lab;
  const lfHh = lab.lf / lab.households, empP = lab.employed / lab.persons;
  // BLS/Census: ~1.28 in the labour force per household, ~0.48 employed per person (2023)
  check(lfHh > 1.05 && lfHh < 1.45 && empP > 0.40 && empP < 0.55, `participation: ${lfHh.toFixed(2)} in the labour force a household, ${empP.toFixed(3)} employed a person (US ~1.28, ~0.48)`);
  check(r.locMu !== undefined && r.ownMu !== undefined && a.econ.eco?.islandWant === r.islandWant && a.econ.eco0?.islandWant > 0,
    `the flats' demand is the households that want an island flat: ${Math.round(r.islandWant)} now against ${Math.round(a.econ.eco0?.islandWant ?? 0)} at the opening (${Math.round(st.islandRenters)} island renter households)`);
  const out = r.flow.out ?? {};
  const reasons = Object.keys(out).filter((k) => out[k] > 0);
  check(r.leaseMoveRate > 0.15 && r.leaseMoveRate < 0.75 && r.moveOutYr > 0.15 && r.moveOutYr < 0.9,
    `island leases ending in a move ${(100 * r.leaseMoveRate).toFixed(0)}%, move-outs ${(100 * r.moveOutYr).toFixed(0)}% of renters a year (NMHC/AHS ~45%); this month's reasons: ${reasons.map((k) => `${k} ${out[k].toFixed(0)}`).join(", ")}`);
  check(a.econ.eco?.flatMoveOut === r.moveOutYr && a.econ.eco?.flatLeaseMove === r.leaseMoveRate, "the street's renewals and the player's flats read the households' own move-out rates");
  const bw = (r.buyers ?? []).reduce((t, x) => t + x.w, 0);
  check(bw > 0 && (r.buyers ?? []).every((x) => x.m > a.month - 12 && x.inc > 0), `the builders sell to the register's buyers: ${Math.round(bw)} households bought in the last year`);
}

// HOUSEHOLDS STAGES 4-5: life by the record's rates, and spending by category
{
  const r = a.households, f = r.flow, lab = E.registerLabour(a);
  const { kids, work, old } = lab.ages, byAge = kids + work + old;
  check(kids > 0 && work > 0 && old > 0 && Math.abs(byAge / lab.persons - 1) < 1e-6, `its children, working-age adults and over-65s are the register's people: ${Math.round(byAge)} by age against ${Math.round(lab.persons)}`);
  // over the run (a month of weighted agents is noisy): CDC NCHS 2023, 10.7 births and 9.2 deaths a year per 1,000 people
  const yr = (x) => (12000 * x) / lifeP;
  check(yr(lifeB) > 5 && yr(lifeB) < 18 && yr(lifeD) > 4 && yr(lifeD) < 18,
    `over ${MONTHS} months, births ${yr(lifeB).toFixed(1)} and deaths ${yr(lifeD).toFixed(1)} a year per 1,000 people (US 10.7, 9.2)`);
  const cat = f.spendCat ?? {}, ct = Object.values(cat).reduce((t, x) => t + x, 0);
  check(f.spend > 0 && Math.abs(ct / f.spend - 1) < 1e-6, `the households' spending by category adds up to their spending: $${Math.round(ct).toLocaleString("en-US")} a month`);
  const hm = E.householdMoney(a);
  check(hm.spend === f.spend && isDeepStrictEqual(hm.spendCat, cat), "the economy's household demand reads the categories the households spent on (householdMoney.spendCat)");
}

// it reads the world and never writes it: a month of the register on a copy of
// the state changes nothing but the register and its own stream
{
  // (since households stage 2 it also lets the street's flats: the rolls, the space it reports, the deals and the turnover are its to write;
  // and it reads what its renters pay for shelter, the CPI's shelter, `shelter12`)
  const strip = (g) => { const { households, streams, why, econ, ...rest } = g; void households; void why; const { households: _h, ...st } = streams ?? {}; void _h;
    const { flatRolls, flatSpace, deals, turnMeas, shelter12, ...ec } = econ; void flatRolls; void flatSpace; void deals; void turnMeas; void shelter12;
    return JSON.stringify({ ...rest, econ: ec, streams: st }); };
  const copy = structuredClone(a);
  const before = strip(copy);
  const s0 = copy.streams.households;
  E.tickHouseholdRegister(copy, city.parcels);
  check(strip(copy) === before, "a month of the register writes nothing in the world it reads but the street's flats it lets");
  check(typeof copy.streams.households === "number" && copy.streams.households !== s0, "it draws on its own channel, s.streams.households");
}

// save and load: back to the same register, and the loaded games and the running one play on identically
{
  // A save is the state as the game holds it (src/state/saves.ts), stored by
  // structured clone (v8 serialize here), and the engine reads it back
  // (creation/load.rs load_save). Saves of the same version written before the
  // Rust engine carry the register's columns packed: each column's rows in use, in base64.
  const { a: columns, ...rest } = a.households;
  const rows = (v) => Buffer.from(v.buffer, v.byteOffset, a.households.n * v.BYTES_PER_ELEMENT).toString("base64");
  const packed = { ...a, households: { ...rest, packed: Object.fromEntries(Object.entries(columns).map(([k, v]) => [k, rows(v)])) } };
  const kb = JSON.stringify(packed.households).length / 1024;
  // (850 KB since households stage 4: four one-byte columns more: the children's ages, the partner, the other adults' age;
  // 950 KB since stage 6: a household that moves joins only an agent alike in age and make-up (`alike`), so fewer merge;
  // 1,100 KB since 2026-12-01: the register keeps the homes for sale (resale), its settled state and the co-invest
  // fields, and saves at ~984 KB. A tripwire on accidental growth, not a storage limit: saves go to IndexedDB.)
  // 1,200 KB since 2026-12-02: the register lives the 24 months before the game (sim.ts
  // growOpeningHouseholds), so at the same game month it is two years older and holds the agents
  // two more years of splits and arrivals make (7,233 against 6,423; the households they stand for
  // are the same: 40,199 at the opening against main's 40,341 two years in).
  check(kb < 1200, `the register's rows in use take ${kb.toFixed(0)} KB of a save (${a.households.n} households)`);
  let c = E.migrateSaveState(v8.deserialize(v8.serialize(a)));
  check(regHash(c) === regHash(a), "loaded, the register is the one saved");
  let d = E.migrateSaveState(v8.deserialize(v8.serialize(packed)));
  check(!d.households.packed && regHash(d) === regHash(a), "and so is one saved with its columns packed");
  let ok = true;
  for (let m = 0; m < 12 && ok; m++) {
    a = tick(a); c = tick(c); d = tick(d);
    for (const [how, x] of [["the save", c], ["the packed save", d]]) {
      if (stateHash(a) === stateHash(x)) continue;
      ok = false;
      const differ = (p, q) => Object.keys(p).filter((k) => JSON.stringify(p[k], replacer) !== JSON.stringify(q[k], replacer));
      const keys = differ(a, x);
      console.log(`    ${how} diverged at month +${m + 1}: ${keys.join(", ")} ${keys.includes("econ") ? "econ." + differ(a.econ, x.econ).join(", econ.") : ""}`);
    }
  }
  check(ok, "the loaded games and the running one stay identical for a year");
}

console.log("");
process.exit(bad ? 1 : 0);
