// A SAVE READ BACK IN RUST, PROVED BY REPLAY (RUST_PORT_PLAN.md group (c), the load path).
//
// A game's months, each one saved as the game exports it (save.ts packSaveState: the household register packed,
// the firm columns cut to the rows in use; typed arrays written as { __ta, b64 }), then read back twice: by
// save.ts migrateSaveState and by Rust (engine-rs creation/load.rs load_save), and the whole state compared.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/rs-load.mjs --typed <dir> [--months 6] [--seeds 550991,12007]
import { assertFreshBundle } from "./fresh.mjs";
import { createRequire } from "node:module";

assertFreshBundle();
const E = await import("./.engine.mjs");
const { loadCity, appWhere } = await import("./city.mjs");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("rs-load: --typed <dir> (node tools/engine-rs.mjs --typed-state <dir>)"); process.exit(2); }
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const MONTHS = Number(arg("--months", 6));
const SEEDS = arg("--seeds", "550991,12007").split(",").map(Number);

function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
const replacer = (_k, v) => ArrayBuffer.isView(v) && !(v instanceof DataView)
  ? { __ta: v.constructor.name, b64: b64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) } : v;
const reviver = (_k, v) => {
  if (v && typeof v === "object" && typeof v.__ta === "string" && typeof v.b64 === "string") {
    const bin = atob(v.b64); const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new globalThis[v.__ta](u8.buffer);
  }
  return v;
};
/** Every difference, keys as sets; a typed column element by element (rs-step's comparer). */
function diff(a, b, path, out, max = 12) {
  if (out.length >= max) return;
  if (a?.__ta && b?.__ta && a.b64 !== b.b64 && a.__ta === b.__ta) {
    const x = reviver("", a), y = reviver("", b);
    if (x.length !== y.length) { out.push(`${path}: length ${x.length} vs ${y.length}`); return; }
    for (let i = 0; i < x.length && out.length < max; i++) if (!Object.is(x[i], y[i])) out.push(`${path}[${i}]: ${x[i]} (TypeScript) vs ${y[i]} (Rust)`);
    return;
  }
  if (typeof a === "number" && typeof b === "number") { if (!Object.is(a, b)) out.push(`${path}: ${a} (TypeScript) vs ${b} (Rust)`); return; }
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") { if (a !== b) out.push(`${path}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`); return; }
  if (Array.isArray(a) !== Array.isArray(b)) { out.push(`${path}: array vs object`); return; }
  if (Array.isArray(a)) {
    if (a.length !== b.length) { out.push(`${path}: length ${a.length} vs ${b.length}`); return; }
    for (let i = 0; i < a.length; i++) diff(a[i], b[i], `${path}[${i}]`, out, max);
    return;
  }
  for (const k of Object.keys(a)) { if (!(k in b)) out.push(`${path}.${k}: only in TypeScript`); else diff(a[k], b[k], `${path}.${k}`, out, max); }
  for (const k of Object.keys(b)) if (!(k in a)) out.push(`${path}.${k}: only in Rust`);
}

const city = loadCity(0, E.normalizeParcels);
const { parcels, bbls, adjacency } = city;
let checked = 0, bad = 0, packedHh = 0, cutCols = 0, mended = 0;
for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) g = E.advanceMonth(g, parcels, bbls, adjacency);
    let saved = JSON.stringify(E.packSaveState(g), replacer);
    // every other save: a register saved before some of its columns (FIELD_DEFAULT, then mendPeople's reading)
    if (m % 2 === 1) {
      const x = JSON.parse(saved);
      if (x.households?.packed) for (const k of ["kOld", "kYoung", "partner", "oAge", "ind3", "emp3", "taste", "disp"]) delete x.households.packed[k];
      saved = JSON.stringify(x);
      mended++;
    }
    const sv = JSON.parse(saved);
    if (sv.households?.packed) packedHh++;
    if (sv.economy && sv.economy.f?.id && reviver("", sv.economy.f.id).length < reviver("", sv.economy.L.slot.cash).length) cutCols++;
    const want = JSON.parse(JSON.stringify(E.migrateSaveState(JSON.parse(saved, reviver)), replacer));
    const got = rs.creation_json("loadSave", "[]", saved);
    if (got.startsWith("error: ")) { console.error(`FAIL  seed ${seed} month ${g.month}: ${got}`); process.exit(1); }
    const out = [];
    diff(want, JSON.parse(got.split("\u0001")[0]), "$", out);
    checked++;
    if (out.length) { bad++; console.error(`FAIL  seed ${seed} month ${g.month} loadSave:\n        ${out.join("\n        ")}`); }
  }
  console.log(`ok    seed ${seed}: ${MONTHS + 1} saves read back`);
}
console.log(`      saves with the register packed: ${packedHh}; with the firm columns cut to the rows in use: ${cutCols}; with columns missing (mended): ${mended}`);
if (!packedHh || !cutCols) { console.error("FAIL  no save carried a packed register and cut columns: the replay proves nothing about them"); bad++; }
console.log(`${bad ? "FAIL" : "ok  "}  rs-load: ${checked} saves, ${bad} failed`);
process.exit(bad ? 1 : 0);
