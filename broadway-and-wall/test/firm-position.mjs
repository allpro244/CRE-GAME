// WHERE A FIRM STANDS, READ WITHOUT TOUCHING IT (position.rs position_of,
// team.rs team_of; competitor rebuild step 6.02).
//
// positionOf is what the firm card shows and what the firm's month reads. It
// must write nothing: the card calls it between months, and a read that wrote
// would play a different game for whoever looked. This
// plays a town and reads every living firm's position after every month. At
// each checkpoint it hashes the whole state and the parcel table before and
// after the reads, and against a twin town played in another process that
// nobody reads (a read that left anything behind that the next month leans
// on, in the state or in the engine's own memory, would part the two).
//
// Nothing is remembered between reads (position.rs works each one out), so
// every read is checked against the same read of a copy of the state; and a
// firm's cash moved in place, a month moved on, or another parcel table shows
// in the next read.
//
// It also checks the arithmetic the card prints: slack = hardM - month -
// exec, the dates tightest first, reserve = max(0, uses12 - noi12),
// deployable >= 0, the team staffed at the sourced rates, and months left to
// invest exactly while the fund can still call (rivalPeriodOpen). No draw.
//
//   pnpm engine && node test/firm-position.mjs        (SEED=7919 MONTHS=12,24)
import { fixtureEngine } from "./fixture-engine.mjs";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await fixtureEngine();
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

const SEED = Number(process.env.SEED ?? 7919);
const MONTHS = (process.env.MONTHS ?? "12,24").split(",").map(Number);
const TWIN = process.env.TWIN === "1";
process.env.BW_SIZE ??= "town";

// THE TWIN, in its own process (no module memory shared with the town read
// below): it plays the same town unread and prints its hashes.
const twin = TWIN ? null : new Promise((done, fail) => {
  const kid = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, TWIN: "1" }, stdio: ["ignore", "pipe", "inherit"] });
  let out = "";
  kid.stdout.on("data", (b) => { out += b; });
  kid.on("error", fail);
  kid.on("close", (code) => code === 0 ? done(new Map(out.trim().split("\n").map((l) => l.split(" ")).map(([m, h]) => [Number(m), h]))) : fail(new Error(`the twin exited ${code}`)));
});

let bad = 0;
const check = (ok, msg) => { if (!ok) { console.log(`  FAIL  ${msg}`); bad++; } return ok; };

// Every bit of the state, in insertion order (tools/perf-identical.mjs feed).
function feed(h, v, seen) {
  if (v === null) return h.update("n");
  if (typeof v === "number") return h.update(Object.is(v, -0) ? "d-0;" : `d${v};`);
  if (typeof v === "string") return h.update(`s${v.length}:${v}`);
  if (typeof v !== "object") return h.update(`${typeof v}:${String(v)};`);
  if (seen.has(v)) return h.update("@");
  seen.add(v);
  if (Array.isArray(v) || ArrayBuffer.isView(v)) { h.update(`[${v.length}`); for (const x of v) feed(h, x, seen); h.update("]"); }
  else if (v instanceof Map) { h.update(`M${v.size}`); for (const [k, x] of v) { feed(h, k, seen); feed(h, x, seen); } }
  else if (v instanceof Set) { h.update(`S${v.size}`); for (const x of v) feed(h, x, seen); }
  else { const ks = Object.keys(v); h.update(`{${ks.length}`); for (const k of ks) { h.update(`k${k}`); feed(h, v[k], seen); } h.update("}"); }
  seen.delete(v);
}
const hashOf = (...vs) => { const h = createHash("sha256"); for (const v of vs) feed(h, v, new Set()); return h.digest("hex").slice(0, 16); };

const C = loadCity(0, E.normalizeParcels), P = C.parcels;
let g = E.firstListings(E.newGame(SEED, P), P, C.bbls);
if (TWIN) {
  for (let m = 0; m < Math.max(...MONTHS); m++) {
    g = E.advanceQuarter(g, P, C.bbls, C.adjacency);
    if (MONTHS.includes(m + 1)) console.log(`${g.month} ${hashOf(g, P)}`);
  }
  process.exit(0);
}

let firms = 0, dates = 0;
function readAll(g) {
  const living = E.livingRivals(g);
  // (the reads run on Rust's copy of the state, so that is the one that must not have moved)
  const held = E.checkpoint(g);
  const reads = E.reading(g, () => living.map((r) => [E.positionOf(g, P, r), E.rivalPeriodOpen(g, r)]));
  check(E.heldText() === held, `month ${g.month}: reading ${living.length} firms' positions wrote nothing to the engine's state`);
  for (const [i, r] of living.entries()) {
    const [p, open] = reads[i], t = p.team, who = `month ${g.month} ${r.name}`;
    firms++; dates += p.deadlines.length;
    for (const d of p.deadlines) check(d.slack === d.hardM - g.month - d.exec, `${who}: ${d.kind} slack ${d.slack} = ${d.hardM} - ${g.month} - ${d.exec}`);
    for (let i = 1; i < p.deadlines.length; i++) check(p.deadlines[i - 1].slack <= p.deadlines[i].slack, `${who}: dates tightest first`);
    check(p.reserve === Math.max(0, p.uses12 - p.noi12), `${who}: reserve ${p.reserve} = max(0, ${p.uses12} - ${p.noi12})`);
    check(p.deployable >= 0 && Number.isFinite(p.deployable), `${who}: deployable ${p.deployable}`);
    check(t.acq === Math.max(1, Math.ceil(t.planned / E.CLOSES_PER_PRO)) && t.N === t.acq * E.CLOSES_PER_PRO, `${who}: ${t.acq} in acquisitions for ${t.planned.toFixed(2)} planned closings`);
    check(t.slots === Math.ceil(t.N * E.DEAL_WORK_M / 12) && t.slots >= 1, `${who}: slots ${t.slots} for N ${t.N}`);
    check(t.L === Math.ceil(t.N * E.LOOKS_PER_CLOSE / 12), `${who}: looks ${t.L}`);
    check(t.am === Math.ceil(r.bbls.length / E.ASSETS_PER_AM), `${who}: asset managers ${t.am} for ${r.bbls.length} deeds`);
    check(Number.isFinite(t.dealEquity) && t.dealEquity >= 0 && Number.isFinite(t.equityYr) && t.equityYr >= 0, `${who}: deal equity ${t.dealEquity}, a year's equity ${t.equityYr}`);
    if (p.clock) {
      check((p.clock.investLeftM > 0) === open && p.deadlines.some((d) => d.kind === "invest_end") === open, `${who}: months left to invest (${p.clock.investLeftM}) and the invest_end date only while it can call (${open})`);
    }
  }
  // After every firm is read: each read is the one a copy of the state gives.
  const fresh = structuredClone(g), again = E.reading(fresh, () => E.livingRivals(fresh).map((r) => E.positionOf(fresh, P, r)));
  for (const [i, r] of living.entries()) check(hashOf(reads[i][0]) === hashOf(again[i]), `month ${g.month} ${r.name}: a second read, on a copy of the state, is the same`);
  return living.length;
}
const hashes = new Map();
for (let m = 0; m < Math.max(...MONTHS); m++) {
  g = E.advanceQuarter(g, P, C.bbls, C.adjacency);
  if (!MONTHS.includes(m + 1)) { readAll(g); continue; }
  const before = hashOf(g, P);
  hashes.set(g.month, before);
  const n = readAll(g);
  check(hashOf(g, P) === before, `month ${g.month}: reading ${n} firms' positions wrote nothing (state and parcel table)`);
  console.log(`  month ${g.month}: ${n} firms read, each equal to the read on a copy, state unchanged`);
}

// Nothing is remembered: the same firm read with its income marked up in place,
// then with the month moved on and its cash moved in place, then with its cash
// moved again inside that month.
{
  const c = structuredClone(g);
  const r = E.livingRivals(c).find((x) => x.bbls.some((b) => P[b]?.bldgArea > 0));
  const p0 = E.positionOf(c, P, r);
  // (the income is the firm's own mark of it, r.markNoi, not worked out again off the parcel table)
  r.markNoi += 12_000;
  check(E.positionOf(c, P, r).noi12 === p0.noi12 + 12_000, `the firm's income marked up is another read`);
  r.markNoi -= 12_000;
  check(hashOf(E.positionOf(c, P, r)) === hashOf(p0), `put back, it reads as it did`);
  c.month++;
  r.cash += 5e6;
  const p1 = E.positionOf(c, P, r);
  check(p1.cash === r.cash && p1.cash === p0.cash + 5e6, `a month moved on reads the firm's cash as it is now (${p1.cash} against ${p0.cash} + 5M)`);
  r.cash += 1e6;
  check(E.positionOf(c, P, r).cash === p1.cash + 1e6, `inside a month no read is remembered`);
  console.log(`  a month moved on, and a mark, are read afresh`);
}

const theirs = await twin;
for (const [m, h] of hashes) check(theirs.get(m) === h, `month ${m}: the town read every month is the town nobody read (${h} / ${theirs.get(m)})`);
console.log(`  months ${[...hashes.keys()].join(", ")}: the same as the unread twin, played in its own process`);
console.log(`\n${firms} firm-reads, ${dates} dates`);
if (bad) { console.log(`FAIL  ${bad} check(s)`); process.exit(1); }
console.log("PASS  positionOf reads every firm every month, changes nothing, and gives the same answer on a copy of the state");
