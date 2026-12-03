// WHERE A FIRM STANDS, READ WITHOUT TOUCHING IT (rivals.ts positionOf and
// teamOf; competitor rebuild step 6.02).
//
// positionOf is what the firm card shows and, from later step-6 PRs, what the
// firm's month reads. Nothing in the engine reads it yet, so it must write
// nothing: the card and tools/competitor-proof.mjs call it between months,
// and a read that wrote would play a different game for whoever looked. This
// plays a town and reads every living firm's position after every month; at
// each checkpoint it hashes the whole state and the parcel table before and
// after the reads, and against a twin town played beside it that nobody reads
// (a read that left a cache the next month leans on would part the two). It also checks
// the arithmetic the card prints: slack = hardM - month - exec, the dates
// tightest first, reserve = max(0, uses12 - noi12), deployable >= 0, and the
// team staffed at the sourced rates. No draw.
//
//   pnpm engine && node test/firm-position.mjs        (SEED=7919 MONTHS=12,24)
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);

const SEED = Number(process.env.SEED ?? 7919);
const MONTHS = (process.env.MONTHS ?? "12,24").split(",").map(Number);
process.env.BW_SIZE ??= "town";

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

const C = loadCity(0, E.normalizeParcels), C2 = loadCity(0, E.normalizeParcels);
const P = C.parcels, P2 = C2.parcels;   // the engine writes the parcel table: one each
let g = E.firstListings(E.newGame(SEED, P), P, C.bbls);
let g2 = E.firstListings(E.newGame(SEED, P2), P2, C2.bbls);
let firms = 0, dates = 0;
function readAll(g) {
  const living = E.livingRivals(g);
  for (const r of living) {
    const p = E.positionOf(g, P, r), t = p.team, who = `month ${g.month} ${r.name}`;
    firms++; dates += p.deadlines.length;
    check(E.positionOf(g, P, r) === p, `${who}: a second read this month is the same read`);
    for (const d of p.deadlines) check(d.slack === d.hardM - g.month - d.exec, `${who}: ${d.kind} slack ${d.slack} = ${d.hardM} - ${g.month} - ${d.exec}`);
    for (let i = 1; i < p.deadlines.length; i++) check(p.deadlines[i - 1].slack <= p.deadlines[i].slack, `${who}: dates tightest first`);
    check(p.reserve === Math.max(0, p.uses12 - p.noi12), `${who}: reserve ${p.reserve} = max(0, ${p.uses12} - ${p.noi12})`);
    check(p.deployable >= 0 && Number.isFinite(p.deployable), `${who}: deployable ${p.deployable}`);
    check(t.acq === Math.max(1, Math.ceil(t.planned / E.CLOSES_PER_PRO)) && t.N === t.acq * E.CLOSES_PER_PRO, `${who}: ${t.acq} in acquisitions for ${t.planned.toFixed(2)} planned closings`);
    check(t.slots === Math.ceil(t.N * E.DEAL_WORK_M / 12) && t.slots >= 1, `${who}: slots ${t.slots} for N ${t.N}`);
    check(t.L === Math.ceil(t.N * E.LOOKS_PER_CLOSE / 12), `${who}: looks ${t.L}`);
    check(t.am === Math.ceil(r.bbls.length / E.ASSETS_PER_AM), `${who}: asset managers ${t.am} for ${r.bbls.length} deeds`);
    check(Number.isFinite(t.dealEquity) && t.dealEquity >= 0 && Number.isFinite(t.equityYr) && t.equityYr >= 0, `${who}: deal equity ${t.dealEquity}, a year's equity ${t.equityYr}`);
  }
  return living.length;
}
for (let m = 0; m < Math.max(...MONTHS); m++) {
  g = E.advanceQuarter(g, P, C.bbls, C.adjacency);
  g2 = E.advanceQuarter(g2, P2, C2.bbls, C2.adjacency);
  if (!MONTHS.includes(m + 1)) { readAll(g); continue; }
  const before = hashOf(g, P);
  check(before === hashOf(g2, P2), `month ${g.month}: the town read every month is the town nobody read`);
  const n = readAll(g);
  check(hashOf(g, P) === before, `month ${g.month}: reading ${n} firms' positions wrote nothing (state and parcel table)`);
  console.log(`  month ${g.month}: ${n} firms read, state unchanged, same as the unread twin`);
}
console.log(`\n${firms} firm-reads, ${dates} dates`);
if (bad) { console.log(`FAIL  ${bad} check(s)`); process.exit(1); }
console.log("PASS  positionOf reads every firm every month and changes nothing");
