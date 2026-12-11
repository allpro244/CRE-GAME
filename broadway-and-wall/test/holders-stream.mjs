// THE HOLDERS' STREAM (step 8 PR 8.01, market.ts RNG_CHANNELS). A new game
// seeds "holders" and "calls" from the campaign seed like every channel; an
// old save without them gets the same seeds at load (never a fork of econ's
// state), and loading twice changes nothing. In play firms' cold calls draw
// on "calls"; "owners" has nothing left to draw for, and since 8.12 (the
// holders' exit dice removed, market.ts RNG_CHANNELS) neither has "holders". Their listings run a
// fixed term (8.02).
//
//   pnpm engine && node test/holders-stream.mjs
import { assertFreshBundle } from "./fresh.mjs";
assertFreshBundle();
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
const HERE = dirname(fileURLToPath(import.meta.url));
const E = await import(join(HERE, ".engine.mjs"));
const { loadCity } = await import(join(HERE, "city.mjs"));

let bad = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "OK  " : "FAIL"}  ${msg}`); if (!ok) bad++; };

process.env.BW_SIZE = "town";
const c = loadCity(0, E.normalizeParcels);
const P = c.parcels;
const SEED = 7919;
let g = E.firstListings(E.newGame(SEED, P), P, c.bbls);
const fresh = E.initStreams(SEED);
check(fresh.holders === E.channelSeed(SEED, "holders") && fresh.calls === E.channelSeed(SEED, "calls"), "a new game seeds holders and calls from the campaign seed");
check(new Set(Object.values(fresh)).size === Object.keys(fresh).length, "every channel's seed is distinct");

// an old save: written before the two channels existed
const old = structuredClone(g);
delete old.streams.holders;
delete old.streams.calls;
const back = E.migrateSaveState(structuredClone(old));
check(back.streams.holders === fresh.holders && back.streams.calls === fresh.calls, "an old save gets the same seeds at load");
check(back.streams.holders !== back.rng && back.streams.calls !== back.rng, "not a fork of econ's state");
const twice = E.migrateSaveState(structuredClone(back));
check(JSON.stringify(twice.streams) === JSON.stringify(back.streams), "loading twice changes nothing");

// in play
const owners0 = g.streams.owners, holders0 = g.streams.holders;
for (let m = 0; m < 6; m++) g = E.advanceMonth(g, P, c.bbls, {});
check(g.streams.holders === holders0, "nothing draws on holders (the exit dice went in 8.12; the channel stays so a save's streams keep one shape)");
check(g.streams.owners === owners0, "owners has no consumer left");

// step 8 8.02: a register holder's listing runs the listing agreement's term,
// not a 6-12 month roll (rivals.ts LISTING_TERM_M)
const held = g.listings.filter((l) => l.holder && !l.sellerId);
check(held.length > 0, `holders have listings on the tape (${held.length})`);
// (a sale ahead of a balloon runs until the contract must be signed to close by it, not a term: sim.ts, reason "maturity")
check(held.filter((l) => l.reason !== "maturity").every((l) => l.expiresM - l.listedM === E.LISTING_TERM_M), `each runs LISTING_TERM_M = ${E.LISTING_TERM_M} months`);

if (bad) { console.log(`\n${bad} failed`); process.exit(1); }
console.log("\nholders-stream: pass");
