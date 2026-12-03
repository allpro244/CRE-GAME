// WHERE A FIRM STANDS, READ WITHOUT TOUCHING IT (rivals.ts positionOf and
// teamOf; competitor rebuild step 6.02).
//
// positionOf is what the firm card shows and, from later step-6 PRs, what the
// firm's month reads. Nothing in the engine reads it yet, so it must write
// nothing: the card and tools/competitor-proof.mjs call it between months,
// and a read that wrote would play a different game for whoever looked. This
// plays a town and reads every living firm's position after every month. At
// each checkpoint it hashes the whole state and the parcel table before and
// after the reads, and against a twin town played in another process that
// nobody reads (a read that left anything behind that the next month leans
// on, in the state or in the engine's own memory, would part the two).
//
// The position is remembered only on a closed month (rivals.ts POSITION), so
// every remembered read is checked against one worked out fresh (a copy of
// the state has no closed month and is read afresh); and a state whose month
// has moved on (the tick moves it first), or another parcel table, is read
// afresh: a firm's cash moved in place shows in the read.
//
// It also checks the arithmetic the card prints: slack = hardM - month -
// exec, the dates tightest first, reserve = max(0, uses12 - noi12),
// deployable >= 0, the team staffed at the sourced rates, and months left to
// invest exactly while the fund can still call (rivalPeriodOpen). No draw.
//
//   pnpm engine && node test/firm-position.mjs        (SEED=7919 MONTHS=12,24)
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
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
  for (const r of living) {
    const p = E.positionOf(g, P, r), t = p.team, who = `month ${g.month} ${r.name}`;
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
      const open = E.rivalPeriodOpen(g, r);
      check((p.clock.investLeftM > 0) === open && p.deadlines.some((d) => d.kind === "invest_end") === open, `${who}: months left to invest (${p.clock.investLeftM}) and the invest_end date only while it can call (${open})`);
    }
  }
  // After every firm is read: each remembered read is the one worked out
  // fresh now (a copy of the state is a new key, with no closed month).
  const fresh = { ...g };
  for (const r of living) {
    const p = E.positionOf(g, P, r);
    check(E.positionOf(g, P, r) === p, `month ${g.month} ${r.name}: on a closed month a second read is the remembered one`);
    check(hashOf(p) === hashOf(E.positionOf(fresh, P, r)), `month ${g.month} ${r.name}: the remembered read is the read worked out fresh`);
  }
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
  console.log(`  month ${g.month}: ${n} firms read, each remembered read equal to a fresh one, state unchanged`);
}

// Read afresh where nothing may be remembered: a copy whose month closed and
// then moved on (as the tick moves it first), with a firm's cash moved in
// place; and the closed month asked with another parcel table.
{
  const c = structuredClone(g);
  E.forgetRivalViews(c);   // its month closes
  const r = E.livingRivals(c).find((x) => x.bbls.length > 0);
  const p0 = E.positionOf(c, P, r);
  check(E.positionOf(c, P, r) === p0, `a closed copy remembers its read`);
  check(E.positionOf(c, { ...P }, r) !== p0, `another parcel table is another read`);
  c.month++;
  r.cash += 5e6;
  const p1 = E.positionOf(c, P, r);
  check(p1 !== p0 && p1.cash === r.cash && p1.cash === p0.cash + 5e6, `a month moved on reads the firm's cash as it is now (${p1.cash} against ${p0.cash} + 5M)`);
  check(E.positionOf(c, P, r) !== p1, `inside a month no read is remembered`);
  console.log(`  a month moved on, and another parcel table, are read afresh`);
}

const theirs = await twin;
for (const [m, h] of hashes) check(theirs.get(m) === h, `month ${m}: the town read every month is the town nobody read (${h} / ${theirs.get(m)})`);
console.log(`  months ${[...hashes.keys()].join(", ")}: the same as the unread twin, played in its own process`);
console.log(`\n${firms} firm-reads, ${dates} dates`);
if (bad) { console.log(`FAIL  ${bad} check(s)`); process.exit(1); }
console.log("PASS  positionOf reads every firm every month, changes nothing, and remembers only what a fresh read gives");
