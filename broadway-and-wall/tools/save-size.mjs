// HOW BIG IS THE SAVE, AND WHAT IS IN IT — measured on a grown Great City.
//
// The playtest of 2026-12-07 (Great City, Frontier, $1M) found the autosave at
// 26 MB by year 8 and one write at 5.7 s. This grows the same kind of campaign
// headless and breaks the packed save (exactly what saveGame puts in
// IndexedDB, engine/save.ts packSaveState) down by top-level GameState key and
// by the biggest nested collections, so a cut is aimed at bytes that exist.
//
//   node tools/save-size.mjs [--years 8] [--seed 20261] [--top 40] [--cache f.v8] [--out f.json]
//
// The grown state is cached each game year (--cache, default the OS temp dir)
// so a re-run that only wants the breakdown does not re-grow eight years.
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import v8 from "node:v8";
const HERE = dirname(fileURLToPath(import.meta.url));
const { assertFreshBundle } = await import(pathToFileURL(join(HERE, "..", "test", "fresh.mjs")).href);
assertFreshBundle();
const E = await import(pathToFileURL(join(HERE, "..", "test", ".engine.mjs")).href);
const { makeCity } = await import(pathToFileURL(join(HERE, "..", "src", "citygen", "index.mjs")).href);

/** The store's Great City, Frontier, $1M campaign (store.ts startGame), dealt headless. */
export function growGreatCity(seed, months, log = () => {}, onYear = () => {}) {
  const built = makeCity("somewhere", seed, { size: "giant", density: "frontier", streets: "natural" });
  const parcels = E.normalizeParcels(built.parcels);
  const bbls = Object.keys(parcels);
  let g = E.firstListings(E.newGame(seed ^ 0x5eed, parcels, 1_000_000,
    { island: "somewhere", size: "giant", dev: "frontier", cash0: 1_000_000 },
    { citySize: "giant", cityLots: bbls.length }), parcels, bbls);
  Object.assign(g, { cityIsland: "somewhere", citySeed: seed, citySize: "giant", cityDev: "frontier", cityStreets: "natural", cityLots: bbls.length, autoRentFloor: true });
  const t0 = performance.now();
  for (let i = 0; i < months; i++) {
    if (g.gameOver) g = { ...g, gameOver: null, cash: 1_000_000 };
    g = E.advanceMonth(g, parcels, bbls, built.adjacency);
    if ((i + 1) % 12 === 0) { log(`  year ${(i + 1) / 12}: ${((performance.now() - t0) / 1000).toFixed(0)} s`); onYear(g); }
  }
  return { g, parcels, bbls, adjacency: built.adjacency };
}

/**
 * Bytes as IndexedDB stores them: the structured-clone wire format, which
 * node:v8 writes with the same serializer Chrome's IndexedDB uses. JSON is
 * the wrong ruler for this save — a Float64Array column JSON-encodes as an
 * object of "index": value pairs, several times its real size — but it is
 * what an exported file costs, so the total is reported both ways.
 */
export const cloneBytes = (v) => (v === undefined ? 0 : v8.serialize(v).length);
export const jsonBytes = (v) => { const s = JSON.stringify(v); return s === undefined ? 0 : s.length; };

/** Every array or object below the top level worth a line: path, bytes, length. */
function walk(v, path, out, depth) {
  if (!v || typeof v !== "object" || depth > 4) return;
  if (ArrayBuffer.isView(v)) return;
  const b = cloneBytes(v);
  if (b < 50_000) return;
  out.push({ path, bytes: b, n: Array.isArray(v) ? v.length : Object.keys(v).length });
  if (Array.isArray(v)) {
    // an array of records: sum each field across the elements
    const per = {};
    for (const el of v) if (el && typeof el === "object" && !Array.isArray(el)) for (const k of Object.keys(el)) per[k] = (per[k] ?? 0) + cloneBytes(el[k]) + k.length + 2;
    for (const [k, bb] of Object.entries(per)) if (bb >= 50_000) out.push({ path: `${path}[].${k}`, bytes: bb, n: v.length });
    return;
  }
  // a record of records (holdings by bbl, negs by id): sum each field across the values too
  const vals = Object.values(v);
  if (vals.length > 20 && vals.every((x) => x && typeof x === "object" && !Array.isArray(x) && !ArrayBuffer.isView(x))) {
    const per = {};
    for (const el of vals) for (const k of Object.keys(el)) per[k] = (per[k] ?? 0) + cloneBytes(el[k]) + k.length + 2;
    for (const [k, bb] of Object.entries(per)) if (bb >= 50_000) out.push({ path: `${path}{}.${k}`, bytes: bb, n: vals.length });
    return;
  }
  for (const [k, x] of Object.entries(v)) walk(x, `${path}.${k}`, out, depth + 1);
}

export function breakdown(packed) {
  const total = cloneBytes(packed);
  const json = jsonBytes(packed);
  const top = Object.keys(packed).map((k) => ({ key: k, bytes: cloneBytes(packed[k]) })).sort((a, b) => b.bytes - a.bytes);
  const nested = [];
  for (const k of Object.keys(packed)) walk(packed[k], k, nested, 0);
  nested.sort((a, b) => b.bytes - a.bytes);
  return { total, json, top, nested };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
  const YEARS = Number(flag("years", 8)), SEED = Number(flag("seed", 20261)), TOP = Number(flag("top", 40));
  const CACHE = flag("cache", join(tmpdir(), `bw-save-size-${SEED}-${YEARS}y.v8`));
  const OUT = flag("out", "");
  let g;
  if (existsSync(CACHE)) {
    console.log(`(cached grown state: ${CACHE})`);
    g = E.migrateSaveState(v8.deserialize(readFileSync(CACHE)));
  } else {
    console.log(`growing a Great City (Frontier, $1M, seed ${SEED}) for ${YEARS} years…`);
    // each year: the save's size so far, and the state cached so a killed run is not lost
    g = growGreatCity(SEED, YEARS * 12, console.log, (y) => {
      const bin = v8.serialize(E.packSaveState(y));
      console.log(`    save ${(bin.length / 1e6).toFixed(2)} MB (structured clone) at month ${y.month}`);
      writeFileSync(CACHE, bin);
    }).g;
  }
  const tPack = performance.now();
  const packed = E.packSaveState(g);
  const packMs = performance.now() - tPack;
  const tJ = performance.now();
  JSON.stringify(packed);
  const jsonMs = performance.now() - tJ;
  const tC = performance.now();
  structuredClone(packed);
  const cloneMs = performance.now() - tC;
  const { total, json, top, nested } = breakdown(packed);
  const MB = (b) => (b / 1e6).toFixed(2) + " MB";
  console.log(`\nSAVE AT month ${g.month} (year ${(g.month / 12).toFixed(1)}): ${MB(total)} structured clone · ${MB(json)} JSON · pack ${packMs.toFixed(0)} ms · stringify ${jsonMs.toFixed(0)} ms · structuredClone ${cloneMs.toFixed(0)} ms\n`);
  console.log("TOP-LEVEL KEYS (structured-clone bytes)");
  for (const t of top.slice(0, TOP)) console.log(`  ${MB(t.bytes).padStart(10)}  ${(100 * t.bytes / total).toFixed(1).padStart(5)}%  ${t.key}`);
  console.log("\nBIGGEST NESTED");
  for (const n of nested.slice(0, TOP)) console.log(`  ${MB(n.bytes).padStart(10)}  n=${String(n.n).padStart(7)}  ${n.path}`);
  if (OUT) writeFileSync(OUT, JSON.stringify({ month: g.month, total, json, packMs, jsonMs, cloneMs, top, nested: nested.slice(0, 200) }, null, 1));
}
