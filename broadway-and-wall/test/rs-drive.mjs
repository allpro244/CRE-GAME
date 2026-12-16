// THE MONTH DRIVEN BY RUST WHERE IT CAN BE (RUST_PORT_PLAN.md, the switch-on's dry run).
//
// test/rs-shadow.mjs runs each ported step in Rust on a copy and keeps the
// TypeScript result. This keeps RUST'S: at every step wrapped in viaRs (sim.ts)
// the state goes to Rust as JSON and the game continues on what comes back,
// replaced in place (the same GameState object, its contents swapped). The
// same game is also run in TypeScript alone, and after every month the two
// must be identical. A difference here that rs-shadow does not show is the
// month holding on to an object from before a step (a local alias, a cache
// keyed on an object), which the switch-on has to cut.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-drive.mjs --typed <dir> [--months 3] [--seeds 550991] [--skip a,b] [--only a,b] [--levered] [--held] [--why]
//
// --levered: the player opens with a few levered deeds (test/rs-player.mjs), so the holdings loop's steps run.
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";
import { leverPlayer } from "./rs-player.mjs";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-drive: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 3));
const SEEDS = arg("--seeds", "550991").split(",").map(Number);
const SKIP = new Set(arg("--skip", "").split(",").filter(Boolean));
/** --only a,b: drive these steps alone (to find which one a difference comes from) */
const ONLY = arg("--only") ? new Set(arg("--only").split(",")) : null;

const replacer = E.rsReplacer, reviver = E.rsReviver;
/** The first differences between two JSON values. */
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust-driven)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 60)} vs ${JSON.stringify(b)?.slice(0, 60)}`); return; }
  if (a.__ta && b.__ta) { if (a.b64 !== b.b64) out.push(`${path}: typed column differs`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust-driven`);
}

const patchInto = E.patchInto;
const PATCH = !process.argv.includes("--replace");

const city = loadCity(0, E.normalizeParcels);
const { adjacency } = city;
const PARCELS_TEXT = JSON.stringify(city.parcels);
// A SPLIT WRITES THE PARCEL TABLE, which is outside the state (lotsplit.ts tickSplits). Each run plays on its own copy
// of the table and the BBL list, and a split recorded by Rust is put into this run's copy from the state
// (sim.ts restoreCuts, the game's own load path): Rust's table took the same pieces in its own step.
let parcels = JSON.parse(PARCELS_TEXT), bbls = [...city.bbls];
const freshTable = () => { parcels = JSON.parse(PARCELS_TEXT); bbls = [...city.bbls]; };

/**
 * --split: a firm files a two-lot split of one of its deeds at the opening, recorded in month 2 (lotsplit.ts
 * tickSplits), so the months carry a parcel table that changes (RUST_PORT_PLAN.md: the table is outside the state).
 */
function fileSplit(g, table) {
  if (!process.argv.includes("--split")) return g;
  for (const r of g.rivals ?? []) {
    const b = r.bbls.find((q) => table[q] && table[q].lotArea > 4000 && !g.listings.some((l) => l.bbl === q) && !g.developments?.[q] && !g.cityLoans?.[q]);
    if (!b) continue;
    const P = table[b], a = Math.round(P.lotArea / 2);
    const piece = (bbl, area, i) => ({ bbl, a: area, f: (P.lotFront ?? 25) / 2, d: P.lotDepth ?? 100, c: [P.centroid[0] + i * 1e-4, P.centroid[1]] });
    g.splits = [...(g.splits ?? []), { id: 1, parent: b, cuts: [], n: 2, pieces: [piece(b, a, 0), piece(`${b}-s1`, P.lotArea - a, 1)], kind: "minor", filedM: g.month, doneM: g.month + 2, cost: 3e4, odds: 1, by: r.id }];
    return g;
  }
  return g;
}
// --roundtrip: no Rust, the state only read back from its own JSON (what any crossing does to it)
const driven = {};
const roundtrip = (name, s, run) => {
  if (SKIP.has(name) || (ONLY && !ONLY.has(name))) return run();
  const r = run();
  // --keepinf: the round trip carries Infinity and -0 (to tell what plain JSON loses)
  const keep = process.argv.includes("--keepinf");
  const rep = keep ? (k, v) => (v === Infinity ? "__+inf" : v === -Infinity ? "__-inf" : Object.is(v, -0) ? "__-0" : replacer(k, v)) : replacer;
  const rev = keep ? (k, v) => (v === "__+inf" ? Infinity : v === "__-inf" ? -Infinity : v === "__-0" ? -0 : reviver(k, v)) : reviver;
  const next = JSON.parse(JSON.stringify(s, rep), rev);
  if (PATCH) patchInto(s, next); else { for (const k of Object.keys(s)) delete s[k]; Object.assign(s, next); }
  if (process.argv.includes("--migrate")) E.migrateNegs(s);
  driven[name] = (driven[name] ?? 0) + 1;
  return r;
};
// --held: the state stays in Rust across consecutive steps and comes back only where TypeScript runs (sim.ts viaTs
// and monthMark: RUST_PORT_PLAN.md phase 2's held state), as the switch-on will hold it. The hook itself is the
// game's (src/engine/rsDrive.ts: hold, release, the side effects, the loan book), shared with conserve (RS_TYPED)
// and the page (?engine=rs); --why lists where the state crossed.
const HELD = process.argv.includes("--held");
const WHY = {};

let bad = 0;
for (const seed of SEEDS) {
  // --levered: the player with loans (test/rs-player.mjs), so the holdings loop's steps meet a book
  const start = () => {
    freshTable();
    const g0 = fileSplit(E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls), parcels);
    return process.argv.includes("--levered") ? leverPlayer(E, g0, parcels) : g0;
  };
  // the game in TypeScript alone, month by month
  E.monthStepHook.on = null;
  const want = [];
  let g = start();
  let t = performance.now();
  for (let m = 1; m <= MONTHS; m++) { g = E.advanceMonth(g, parcels, bbls, adjacency); want.push(JSON.stringify(g, replacer)); }
  const tsMs = performance.now() - t;
  // the game's table and lot list as TypeScript's month leaves them (a split it recorded cut into them)
  const wantTable = JSON.stringify(parcels), wantBbls = bbls.join();
  // ...and driven by Rust wherever a step is ported
  // the table first (start() takes a fresh copy: --split's baseline run wrote a split into the last one), then the
  // hook, which loads that table into Rust
  g = start();
  let drive = null;
  if (process.argv.includes("--roundtrip")) E.monthStepHook.on = roundtrip;
  else drive = E.installRsDrive(rs, { parcels: () => parcels, bbls: () => bbls }, adjacency, { held: HELD, replace: !PATCH, skip: SKIP, only: ONLY });
  t = performance.now();
  for (let m = 1; m <= MONTHS; m++) {
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    const out = [];
    diff(JSON.parse(want[m - 1]), JSON.parse(JSON.stringify(g, replacer)), "$", out);
    if (out.length) { bad++; console.error(`FAIL  seed ${seed} month ${g.month}: the Rust-driven month differs\n        ${out.join("\n        ")}`); break; }
  }
  let crossings = 0;
  if (drive) {
    drive.release(g); drive.uninstall(); crossings = drive.crossings;
    for (const [k, n] of Object.entries(drive.driven)) driven[k] = (driven[k] ?? 0) + n;
    for (const [k, n] of Object.entries(drive.why)) WHY[k] = (WHY[k] ?? 0) + n;
  }
  E.monthStepHook.on = null;
  // ...and as the Rust-driven month leaves them: filled from Rust's table (rsDrive.ts adoptRet), the same lots in the
  // same order with the same values as JSON keeps them
  if (drive && !bad) {
    const out = [];
    diff(JSON.parse(wantTable), JSON.parse(JSON.stringify(parcels)), "parcels", out);
    if (Object.keys(JSON.parse(wantTable)).join() !== Object.keys(parcels).join()) out.push("parcels: the lots in a different order");
    if (wantBbls !== bbls.join()) out.push(`bbls: a different list (${wantBbls.split(",").length} vs ${bbls.length})`);
    if (out.length) { bad++; console.error(`FAIL  seed ${seed}: the game's table after the Rust-driven months differs\n        ${out.join("\n        ")}`); }
  }
  if (process.argv.includes("--split")) for (const sp of g.splits ?? []) console.log(`      --split: ${sp.parent} ${sp.done ? "recorded" : sp.lapsed ? `lapsed (${sp.lapsed})` : "pending"}, ${sp.pieces.filter((q) => parcels[q.bbl]).length} of ${sp.pieces.length} pieces in the table`);
  console.log(`      seed ${seed}: ${MONTHS} month(s), TypeScript ${(tsMs / 1000).toFixed(1)} s, Rust-driven ${((performance.now() - t) / 1000).toFixed(1)} s (${crossings} crossings of the state as JSON${HELD ? ", held in Rust between steps" : ", at every step"})`);
}
console.log(`      ${Object.keys(driven).length} steps driven by Rust: ${Object.entries(driven).map(([k, n]) => `${k} ${n}`).join(", ")}`);
if (bad) { console.error(`rs-drive: ${bad} seed(s) differ`); process.exit(1); }
if (process.argv.includes("--why")) for (const [k, n] of Object.entries(WHY).sort((a, b) => b[1] - a[1])) console.log(`      ${String(n).padStart(4)}  ${k}`);
console.log("rs-drive: months driven by Rust are the months TypeScript plays");
