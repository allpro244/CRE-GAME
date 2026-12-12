// MONTHS WITH THE RUST ENGINE ON, EVERY RUST NUMBER STRUCK AGAIN (RUST_PORT_PLAN.md).
//
// Runs a new game with the switch on (BW_ENGINE=rs) and MEMO_CHECK on, so
// every land price Rust gives (value.ts landPsfNow, one lot at a time) and
// every pro forma line it hands the land residual (value.ts residualCoreOf)
// is worked out again in TypeScript and a difference throws. Fails, too, if
// Rust priced nothing, tried a scheme TypeScript did not, or anything fell
// back to TypeScript.
//
//   BW_ENGINE=rs node test/rs-month.mjs [--months 2]
import { assertFreshBundle } from "./fresh.mjs";

assertFreshBundle();
if (process.env.BW_ENGINE !== "rs") { console.error("rs-month: run with BW_ENGINE=rs"); process.exit(2); }
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const MONTHS = Number(arg("--months", 2));
E.memoCheck.on = true;
const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
let g = E.firstListings(E.newGame(550991, parcels, undefined, undefined, appWhere(city)), parcels, bbls);
for (let m = 0; m < MONTHS; m++) g = E.advanceMonth(g, parcels, bbls, adjacency);
const st = E.landRsStats, sc = E.landSchemeStats;
console.log(`rs-month: ${MONTHS} month(s), ${st.one} land prices and ${sc.rs} schemes' pro formas from Rust on ${st.markets} markets, each worked out again in TypeScript: identical`);
if (!(st.one > 0) || !(sc.rs > 0)) { console.error("rs-month: Rust priced nothing (is the switch on?)"); process.exit(1); }
if (sc.miss) { console.error(`rs-month: Rust tried another scheme than TypeScript on ${sc.miss} lot(s)`); process.exit(1); }
if (st.marketFallbacks || st.lotFallbacks) { console.error(`rs-month: fell back to TypeScript: ${JSON.stringify(st)}`); process.exit(1); }
