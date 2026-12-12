// LAND PRICES, RUST AGAINST TYPESCRIPT, LOT BY LOT (RUST_PORT_PLAN.md phase 1).
//
// Prices every lot of a town both ways — `landPricesFor` (value.ts) and
// `landPricesRs` (landRs.ts, engine-rs/src/land) — on the same lots and the
// same market, and fails on the first lot whose price differs in a single
// bit. Fallbacks (a lot or a market Rust was not handed) are reported, and a
// run where nothing reached Rust fails: a parity test that compared nothing
// would pass for the wrong reason.
//
//   node test/rs-land.mjs                       default map: new game, then each of --months months
//   BW_SIZE=giant node test/rs-land.mjs         the giant map
//   node test/rs-land.mjs --save <file>         a saved game (tools/perf-engine.mjs --save writes them)
//   node test/rs-land.mjs --captures <file>     (recs, market) pairs written by a capture script
//   ... --dump <dir>                             also write each town for the native build to check:
//                                                (cd engine-rs && cargo run --release --bin land-check -- <dir>)
//
// Each town is priced at the state a month ends with, and at the firms'
// pause inside the month (the market the helper cores are handed).
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { deserialize } from "node:v8";
import { assertFreshBundle } from "./fresh.mjs";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const MONTHS = Number(arg("--months", 2));
const SEED = Number(arg("--seed", 550991));
const DUMP = arg("--dump");
if (DUMP) mkdirSync(DUMP, { recursive: true });

let compared = 0, towns = 0;
const bits = (x) => { const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x); return b.getBigUint64(0).toString(16).padStart(16, "0"); };

function same(a, b) { return Object.is(a, b) || (Number.isNaN(a) && Number.isNaN(b)); }

/** Prices `recs` in `econ` both ways; exits on the first difference. */
function check(label, recs, econ) {
  const before = { ...E.landRsStats };
  const t0 = performance.now();
  const ts = E.landPricesFor(recs, econ);
  const t1 = performance.now();
  const rs = E.landPricesRs(recs, econ);
  const t2 = performance.now();
  const fellBack = E.landRsStats.lotFallbacks - before.lotFallbacks;
  const marketBack = E.landRsStats.marketFallbacks - before.marketFallbacks;
  for (let i = 0; i < recs.length; i++) {
    if (!same(ts[i], rs[i])) {
      console.error(`FAIL  ${label}: lot ${i} (${recs[i].bbl}, ${recs[i].class}, ${recs[i].lotArea} sf)`);
      console.error(`      TypeScript ${ts[i]} (${bits(ts[i])})`);
      console.error(`      Rust       ${rs[i]} (${bits(rs[i])})`);
      process.exit(1);
    }
  }
  if (marketBack) { console.error(`FAIL  ${label}: the market did not cross to Rust (a null, NaN or infinity in a field the land path reads)`); process.exit(1); }
  if (DUMP) {
    // the town as Rust is handed it, and TypeScript's prices (engine-rs/src/bin/land-check.rs)
    const buf = new Float64Array(recs.length * E.REC_STRIDE), sent = new Uint8Array(recs.length);
    for (let i = 0; i < recs.length; i++) sent[i] = E.landRecRs(recs[i], econ, buf, i * E.REC_STRIDE) ? 1 : 0;
    const f = `${DUMP}/${String(towns).padStart(3, "0")}`;
    writeFileSync(`${f}.market.json`, E.landMarketRs(econ));
    writeFileSync(`${f}.recs.f64`, buf);
    writeFileSync(`${f}.sent.u8`, sent);
    writeFileSync(`${f}.ts.f64`, ts);
  }
  compared += recs.length - fellBack; towns++;
  console.log(`ok    ${label.padEnd(34)} ${String(recs.length).padStart(6)} lots identical` +
    `${fellBack ? ` (${fellBack} priced in TypeScript: a field Rust is not handed)` : ""}  ts ${(t1 - t0).toFixed(0)} ms, rs ${(t2 - t1).toFixed(0)} ms`);
}

function allLots(g, parcels, bbls) {
  const recs = [];
  for (const b of bbls) { const r = E.resolveRec(parcels, g, b); if (r) recs.push(r); }
  return recs;
}

const captures = arg("--captures");
if (captures) {
  for (const c of deserialize(readFileSync(captures))) check(`capture, month ${c.month}`, c.recs, c.econ);
} else {
  const city = loadCity(0, E.normalizeParcels);
  const { parcels, bbls, adjacency } = city;
  let g;
  const save = arg("--save");
  if (save) g = deserialize(readFileSync(save));
  else g = E.firstListings(E.newGame(SEED, parcels, undefined, undefined, appWhere(city)), parcels, bbls);
  check(`${save ? "save" : "new game"}, month ${g.month}`, allLots(g, parcels, bbls), E.landMarketCopy(g.econ));
  // a helper that is handed the shard and checks it, then prices it in TypeScript
  const h = { n: 1, landPrices(_i, recs, econ) { check(`firms' pause, month ${g.month + 1}`, recs, econ); return Promise.resolve(E.landPricesFor(recs, econ)); }, close() {} };
  for (let m = 0; m < MONTHS; m++) {
    g = await E.advanceMonthWith(g, parcels, bbls, adjacency, h);
    check(`month ${g.month} closed`, allLots(g, parcels, bbls), E.landMarketCopy(g.econ));
  }
}
if (compared === 0) { console.error("FAIL  no lot was priced in Rust"); process.exit(1); }
console.log(`Rust's land prices are TypeScript's on ${compared.toLocaleString("en-US")} lots in ${towns} towns, bit for bit`);
