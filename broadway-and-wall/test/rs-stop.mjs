// THE STOP RULE AS DATA, PROVED IN RUST (RUST_PORT_PLAN.md phase 5; engine-rs attention.rs).
//
// A played game (a player who buys buildings, on cash and on loans, stars listings and picks a clock setting), and
// every month: the docket (sim.ts attentionItems, with and without the parcel table) read by TypeScript and by Rust;
// the stop rule's data (stopRuleData) taken at the start of a run; and what stops the run (stopAt) in each month of
// it, by both. Every answer must be the same JSON, and TypeScript's reads must leave the state as it was.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-stop.mjs --typed <dir> [--seeds 550991,12007] [--months 48]
//
// It fails when a kind of docket item never came up in the run (the replay proved nothing about it is reported, and
// too few kinds fail it) or when no run stopped.
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-stop: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);
const MONTHS = Number(arg("--months", "48"));

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
const call = (name, args, text) => {
  const got = rs.attention_json(name, JSON.stringify(args), text);
  if (got.startsWith("error: ")) { console.error(`FAIL  ${name}: ${got}`); process.exit(1); }
  return got;
};

let checked = 0, bad = 0, stops = 0;
const kinds = {};
const fail = (what, a, b) => { bad++; console.error(`FAIL  ${what}:\n        TypeScript ${a.slice(0, 600)}\n        Rust       ${b.slice(0, 600)}`); if (bad > 8) process.exit(1); };
/** JSON with each object's keys sorted: an item's key order means nothing (its fields are read by name). */
const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x));
const same = (what, ts, rsText) => {
  checked++;
  const a = canon(ts ?? null), b = canon(JSON.parse(rsText));
  if (a !== b) fail(what, a, b);
};
const MODES = [undefined, "opportunities", "everything"];

const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  g = { ...g, clockStops: MODES[seed % 3] };
  let run = null;
  for (let m = 0; m < MONTHS; m++) {
    // the player: two buildings a quarter, on cash and on a bridge loan (a balloon in the first years), a star on
    // the next listings, and the clock setting turned every year
    if (m % 3 === 0) {
      const lis = g.listings.filter((l) => { const r = E.resolveRec(parcels, g, l.bbl); return r && r.class !== "land" && r.bldgArea > 0 && l.ask < g.cash * 0.12; }).slice(0, 2);
      lis.forEach((l, i) => {
        for (const product of i ? ["cordage", "bowline", "cash"] : ["cash"]) {
          const pr = E.executePurchase(g, parcels, l.bbl, l.ask, product, false, 1);
          if (!pr.err) { g = pr.s; break; }
        }
      });
      g = { ...g, watch: g.listings.slice(0, 3).map((l) => l.bbl) };
    }
    // ...and a building on the market every half year, quiet and marketed in turn, with no standing instruction,
    // so offers and bid lists wait on the docket
    if (m % 6 === 5) {
      const b = Object.keys(g.holdings).find((x) => !g.holdings[x].sale);
      if (b) { const r = E.listForSale(g, parcels, b, Math.round(g.holdings[b].costBasis * 1.05), m % 12 === 5 ? "quiet" : "marketed"); if (!r.err) g = r.s; }
    }
    if (m % 12 === 6) g = { ...g, clockStops: MODES[(seed + m) % 3], brokerStops: m % 24 === 6 ? "never" : undefined };
    rs.parcels_load(JSON.stringify(parcels));
    const text = JSON.stringify(g, replacer);
    // the docket, with the table and without
    const items = E.attentionItems(g, parcels);
    for (const a of items) kinds[a.key.split(":")[0]] = (kinds[a.key.split(":")[0]] ?? 0) + 1;
    same(`seed ${seed} month ${g.month} attentionItems`, items, call("attentionItems", [true], text));
    same(`seed ${seed} month ${g.month} attentionItems (no table)`, E.attentionItems(g, null), call("attentionItems", [false], text));
    if (JSON.stringify(g, replacer) !== text) { bad++; console.error(`FAIL  seed ${seed} month ${g.month}: TypeScript's attentionItems wrote the state`); }
    // a run starts every four months, with the cards seen at its start (every other run)
    if (m % 4 === 0) {
      const seen = m % 8 === 0 ? items.slice(0, 2).map((a) => a.key) : undefined;
      const rule = E.stopRuleData(g, parcels, seen);
      same(`seed ${seed} month ${g.month} stopRuleData`, rule, call("stopRule", [true, seen ?? null], text));
      run = rule;
    }
    g = E.advanceMonth(g, parcels, bbls, adjacency);
    rs.parcels_load(JSON.stringify(parcels));
    const after = JSON.stringify(g, replacer);
    const want = E.stopAt(run, g, parcels);
    if (JSON.stringify(g, replacer) !== after) { bad++; console.error(`FAIL  seed ${seed} month ${g.month}: TypeScript's stopAt wrote the state`); }
    same(`seed ${seed} month ${g.month} stopAt`, want, call("stopAt", [true, run], after));
    if (want) stops++;
  }
  console.log(`ok    seed ${seed}: ${MONTHS} months, ${Object.keys(g.holdings).length} buildings held at the end`);
}
const seenKinds = Object.entries(kinds).sort((a, b) => b[1] - a[1]);
console.log(`      docket kinds seen: ${seenKinds.map(([k, n]) => `${k} ${n}`).join(", ")}`);
console.log(`      runs stopped in ${stops} months`);
if (seenKinds.length < 6) { console.error(`FAIL  only ${seenKinds.length} kinds of docket item came up: the replay proves little`); bad++; }
if (!stops) { console.error("FAIL  no month stopped a run: stopAt's answer was never an item"); bad++; }
console.log(`${bad ? "FAIL" : "ok  "}  rs-stop: ${checked} checks, ${bad} failed`);
process.exit(bad ? 1 : 0);
