// a state at month N (seed 550991, the test town), its parcels and adjacency, as JSON for the native bench; and
// TypeScript's own times: a month, and the screens' most called reads
import { writeFileSync } from "node:fs";
const E = await import("../../test/.engine.mjs");
const { loadCity, appWhere } = await import("../../test/city.mjs");
const { replacer } = await import("../../test/rs-action/common.mjs");
const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
const N = Number(process.argv[2] ?? 12), OUT = process.argv[3];
let g = E.firstListings(E.newGame(550991, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
const ms = [];
for (let m = 1; m <= N; m++) { const t = performance.now(); g = E.advanceMonth(g, parcels, bbls, adjacency); ms.push(performance.now() - t); if (g.gameOver) g = { ...g, gameOver: null }; }
const text = JSON.stringify(g, replacer);
writeFileSync(`${OUT}/state.json`, text); writeFileSync(`${OUT}/parcels.json`, JSON.stringify(parcels)); writeFileSync(`${OUT}/adjacency.json`, JSON.stringify(adjacency ?? null));
// the screens' reads, TypeScript (the probe's most called): useSf, uses, demandNow, districtLabel, scoreParts
const sample = Object.keys(g.holdings).concat(g.listings.map((l) => l.bbl)).slice(0, 40);
const recs = sample.map((b) => E.resolveRec(parcels, g, b)).filter(Boolean);
let t = performance.now(), k = 0;
for (let i = 0; i < 50; i++) for (const r of recs) { E.useSf(r, "office"); E.uses(r); E.demandNow(g, r); E.districtLabel(r); E.scoreParts(r, g.econ); k += 5; }
const tsRead = (performance.now() - t) / k;
t = performance.now(); for (let i = 0; i < 5; i++) JSON.stringify(g, replacer); const ser = (performance.now() - t) / 5;
t = performance.now(); for (let i = 0; i < 5; i++) JSON.parse(text); const par = (performance.now() - t) / 5;
console.log(JSON.stringify({ month: g.month, stateMB: +(text.length / 1e6).toFixed(1), holdings: Object.keys(g.holdings).length, monthMs: ms.map(Math.round), tsReadUs: +(tsRead * 1000).toFixed(2), stringifyMs: Math.round(ser), parseMs: Math.round(par), sample }));
