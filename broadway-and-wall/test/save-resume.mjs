// SAVE → LOAD → CONTINUE EQUALS CONTINUE, AND THE SAVE STAYS SMALL.
//
// IndexedDB is not in Node, so this runs the path every save takes around it:
// packSaveState (what saveGame puts), a structured clone (what IndexedDB
// stores — node:v8 writes the same format), then prepareSaveForResume /
// migrateSaveState (what Continue and Load run). The resumed campaign must
// close its next months to exactly the state the uninterrupted one does.
//
//   node test/save-resume.mjs            (the test city, ~2 min)
//   MONTHS=36 node test/save-resume.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import v8 from "node:v8";
import { readFileSync } from "node:fs";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(pathToFileURL(join(HERE, ".engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(HERE, "city.mjs")).href);
const { parcels, adjacency, bbls, seed } = loadCity(0, E.normalizeParcels);

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };
const MB = (b) => (b / 1e6).toFixed(2) + " MB";
const time = (f) => { const t = performance.now(); const r = f(); return [r, performance.now() - t]; };

console.log("\nSAVE → LOAD → CONTINUE\n");

const MONTHS = Number(process.env.MONTHS ?? 24);
let g = E.firstListings(E.newGame(seed, parcels, 1_000_000), parcels, bbls);
Object.assign(g, { citySeed: seed, cityIsland: "somewhere", citySize: "standard", cityDev: "established" });
for (let i = 0; i < MONTHS && !g.gameOver; i++) g = E.advanceMonth(g, parcels, bbls, adjacency);
console.log(`  grown ${MONTHS} months on the test city (${bbls.length} lots)`);

// ---- the pack leaves the running game alone
const liveF = g.economy?.f.id.length ?? 0;
const [packed, packMs] = time(() => E.packSaveState(g));
check(!!g.households?.a && g.economy?.f.id.length === liveF, "packing does not touch the running game (households' arrays, the firm columns' capacity)");
const nF = g.economy?.L.slot.n ?? 0;
check(!g.economy || packed.economy.f.id.length === nF, `the save carries the firm columns' ${nF} rows in use, not the ${liveF} of capacity`);

// ---- what IndexedDB stores, and what it costs
const [bin, serMs] = time(() => v8.serialize(packed));
const [, cloneMs] = time(() => structuredClone(packed));
const [json, jsonMs] = time(() => JSON.stringify(packed));
const [, parseMs] = time(() => JSON.parse(json));
const before = v8.serialize(E.packHouseholdsForSave(g)).length;   // the save as it was packed before the firm columns were trimmed
console.log(`  save: ${MB(bin.length)} structured clone (was ${MB(before)}) · ${MB(json.length)} JSON`);
console.log(`  cost: pack ${packMs.toFixed(0)} ms · structuredClone ${cloneMs.toFixed(0)} ms · v8 serialize ${serMs.toFixed(0)} ms · JSON stringify ${jsonMs.toFixed(0)} ms + parse ${parseMs.toFixed(0)} ms`);
check(bin.length < before, `trimming the firm columns makes the save smaller (${MB(before)} → ${MB(bin.length)})`);
// THE BUDGET. Measured on the test city at 24 months when this test was
// written (2026-12-08): 5.24 MB. The ceiling is that measurement plus a
// quarter [K: room for the city to grow before this test asks why], so a
// change that makes the save balloon — a log nobody caps — trips it, and one
// that holds it does not. Scale it with MONTHS rather than loosen it.
const BUDGET = 6.55e6 * Math.max(1, MONTHS / 24);
check(bin.length <= BUDGET, `the save is within its budget (${MB(bin.length)} ≤ ${MB(BUDGET)})`);

// ---- load: through IndexedDB's clone, and through JSON (an exported file, a harness's deep copy)
const prep = E.prepareSaveForResume(v8.deserialize(bin));
check(prep.ok === true, `the stored save prepares for resume${prep.ok ? "" : `: ${prep.reason}`}`);
const resumed = prep.state;
check(resumed.economy?.f.id.length === liveF && resumed.economy.f.id instanceof Float64Array, "the firm columns come back at the ledger's capacity, typed");
check(!!resumed.households?.a && !resumed.households.packed, "the household register comes back as arrays");
const viaJson = E.migrateSaveState(JSON.parse(json));
check(viaJson.economy?.f.id.length === liveF && viaJson.economy.f.id instanceof Float64Array, "a save read back from JSON regrows its firm columns too");

// ---- continue: the resumed campaign and the uninterrupted one close the same months
const fp = (s) => JSON.stringify(E.packSaveState(s));
const nwOf = (s) => Math.round(E.netWorth(s, parcels));
// a save written before this change (firm columns at full capacity) still opens
const oldPrep = E.prepareSaveForResume(v8.deserialize(v8.serialize(E.packHouseholdsForSave(g))));
check(oldPrep.ok === true, "a save packed the old way (firm columns at capacity) still prepares for resume");
let twin = structuredClone(g), back = resumed, fromJson = viaJson, fromOld = oldPrep.state;
const AHEAD = 3;
for (let i = 0; i < AHEAD; i++) {
  twin = E.advanceMonth(twin, parcels, bbls, adjacency);
  back = E.advanceMonth(back, parcels, bbls, adjacency);
  fromJson = E.advanceMonth(fromJson, parcels, bbls, adjacency);
  fromOld = E.advanceMonth(fromOld, parcels, bbls, adjacency);
}
const a = fp(twin), b = fp(back), c = fp(fromJson);
check(fp(fromOld) === a, "…and resumes to the same state as the uninterrupted campaign");
check(a === b, `save → load → ${AHEAD} months is the whole state of ${AHEAD} months uninterrupted (month ${twin.month}, cash ${Math.round(twin.cash)} vs ${Math.round(back.cash)})`);
const diff = (p, q) => {
  const x = JSON.parse(p), y = JSON.parse(q);
  for (const k of Object.keys(x)) if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) console.log(`        differs: ${k}`);
};
if (a !== b) diff(a, b);
// JSON is not the save's format (IndexedDB stores the structured clone), but
// an exported file and the harnesses' deep copies go through it: it must
// resume and keep the books — the same campaign's month, cash and net worth.
check(fromJson.month === twin.month && Math.round(fromJson.cash) === Math.round(twin.cash)
  && (!E.netWorth || nwOf(fromJson) === nwOf(twin)), `…and through JSON: same month, cash and net worth`);
if (process.env.VERBOSE && a !== c) diff(a, c);
if (E.netWorth) check(nwOf(twin) === nwOf(back), `net worth after ${AHEAD} months: ${nwOf(twin)} uninterrupted, ${nwOf(back)} resumed`);

// ---- the autosave's cadence under a running clock (src/state/autosave.ts, pure: run as written)
const { transformSync } = await import("esbuild");
const src = readFileSync(join(HERE, "..", "src", "state", "autosave.ts"), "utf8");
const A = await import("data:text/javascript;base64," + Buffer.from(transformSync(src, { loader: "ts", format: "esm" }).code).toString("base64"));
check(A.autosaveEvery(null, 1000) === 1, "before any write is timed, the autosave writes every month");
check(A.autosaveEvery(150, 1000) === 3, "a 150 ms write and a 1 s month: every 3 months (5% of play time)");
check(A.autosaveEvery(30, 1000) === 1, "a cheap write: every month");
check(A.autosaveEvery(5700, 500) === 12, "the playtest's 5.7 s write: never less often than once a year");

console.log("");
process.exit(bad ? 1 : 0);
