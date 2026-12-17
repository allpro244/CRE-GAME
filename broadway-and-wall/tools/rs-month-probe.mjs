#!/usr/bin/env node
// ONE MONTH, TYPESCRIPT AGAINST RUST, FROM A CONSERVE GAME (TS_RETIRE_PLAN.md). Plays `pnpm conserve`'s bot game in
// TypeScript to month index AT, then runs the next month twice from copies of that state: TypeScript alone, and
// driven by Rust (held). Prints every field that differs. Exit 1 on a difference.
//   node tools/engine-rs.mjs --typed-state <dir>
//   RS_TYPED=<dir> SEED=22 AT=36 node tools/rs-month-probe.mjs
import { pathToFileURL } from "node:url"; import { join } from "node:path"; import { createRequire } from "node:module"; import fs from "node:fs";
const ROOT = process.cwd();
const E = await import(pathToFileURL(join(ROOT, "test/.engine.mjs")).href);
const { loadCity } = await import(pathToFileURL(join(ROOT, "test/city.mjs")).href);
const { makeConserveBot } = await import(pathToFileURL(join(ROOT, "test/conserve-bot.mjs")).href);
const RS = createRequire(import.meta.url)(join(process.env.RS_TYPED, "engine_rs.js"));
const seed = +process.env.SEED, AT = +process.env.AT;
const { parcels: P0, adjacency, bbls } = loadCity(0, E.normalizeParcels);
let parcels = JSON.parse(JSON.stringify(P0));
let g = E.firstListings(E.newGame(seed, parcels, undefined, undefined), parcels, bbls);
const bot = makeConserveBot(E, { seed, START: g.cash });
for (let m = 0; m < AT; m++) { g = E.advanceQuarter(g, parcels, bbls, adjacency); g = bot.step(g, parcels, m); }
const canon = (x) => typeof x === "number" ? (Number.isFinite(x) ? (Object.is(x,-0)?0:x) : `#${x}`) : !x || typeof x !== "object" ? x : ArrayBuffer.isView(x) ? [x.constructor.name, ...x] : Array.isArray(x) ? x.map(canon) : Object.fromEntries(Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => [k, canon(x[k])]));
const sj = g, pj = parcels;
const pa = structuredClone(pj); const a = E.advanceQuarter(structuredClone(sj), pa, bbls, adjacency);
const pb = structuredClone(pj); const drive = E.installRsDrive(RS, { parcels: () => pb, bbls: () => bbls }, adjacency, { held: !process.env.CROSS });
let b = E.advanceQuarter(structuredClone(sj), pb, bbls, adjacency); drive.release?.(b); drive.uninstall();
const diff = [];
const walk = (x, y, p) => {
  if (typeof x !== typeof y || !x || !y || typeof x !== "object") { if (JSON.stringify(x) !== JSON.stringify(y)) diff.push(`${p}: ts ${JSON.stringify(x)} rs ${JSON.stringify(y)}`); return; }
  for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) walk(x[k], y[k], `${p}.${k}`);
};
walk(canon(a), canon(b), "state"); walk(canon(pa), canon(pb), "parcels");
console.log(`seed ${seed}, month after index ${AT} (game month ${g.month + 1}): ${diff.length} fields differ`);
for (const d of diff.slice(0, 40)) console.log("  " + d.slice(0, 200));
process.exit(diff.length ? 1 : 0);
