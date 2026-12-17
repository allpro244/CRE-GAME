// A SAVE RESUMED THROUGH THE NATIVE PATH (TS_RETIRE_PLAN.md step 2b, the load path; src/iface/runtime.ts
// nativeResume, src/state/nativeLoad.ts). Each save is packed as the game writes it (save.ts packSaveState) and read
// back as IndexedDB hands it over (its typed columns as arrays again), then resumed twice: by TypeScript's
// prepareSaveForResume and through the native path, with the typed WebAssembly build standing in for the engine in
// Godot's process. The resumed state (as it crosses, a save's text) or the refusal must be the same. A save Rust does
// not take (an older version) must come back unanswered, so the page migrates it in TypeScript.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/native-load.mjs --typed <dir> [--months 24] [--seeds 550991,12007]
import { createRequire } from "node:module";
import { buildIfaceBundle, IFACE_BUNDLE } from "./iface-bundle.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("native-load: --typed <dir>"); process.exit(2); }
if (!process.env.RS_ACTION_E) {
  if (!buildIfaceBundle()) process.exit(1);
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, RS_ACTION_E: IFACE_BUNDLE, BW_IFACE: "ts" } });
  process.exit(r.status ?? 1);
}
const { E, parcels, bbls, adjacency, appWhere, city, replacer, reviver } = await import("./rs-action/common.mjs");
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
const call = async (c, a = "", b = "", n = 0, read = false) => {
  if (c === "state_hold") return rs.state_hold(a);
  if (c === "iface_call") return rs.iface_call(a, b, read);
  throw new Error(`no ${c}`);
};
let held = null;
const lane = { town: async () => {}, held: () => held, setHeld: (s) => { held = s; } };
const MONTHS = Number(arg("--months", 24));
const AT = new Set([0, 1, 6, 12, MONTHS]);
const crossed = (x) => JSON.stringify(x, replacer);
let n = 0, bad = 0, fell = 0;
const fail = (m) => { bad++; console.error(`FAIL  ${m}`); };
/** A save as loadGame hands it back: packed, then its typed columns read back as arrays. */
const saved = (g) => JSON.parse(JSON.stringify(E.packSaveState(structuredClone(g)), replacer), reviver);
async function check(label, raw, wantNative) {
  n++;
  const want = E.prepareSaveForResume(structuredClone(raw));
  const got = await E.nativeResume(structuredClone(raw), call, lane);
  if (!("v" in got)) {
    if (wantNative) fail(`${label}: not answered natively: ${got.why}`); else fell++;
    return;
  }
  if (!wantNative) return fail(`${label}: answered natively, which only TypeScript migrates`);
  const v = got.v;
  if (want.ok !== v.ok) return fail(`${label}: ok ${want.ok} vs ${v.ok}`);
  if (!want.ok) { if (want.reason !== v.reason) fail(`${label}: reason ${want.reason} vs ${v.reason}`); return; }
  const a = crossed(want.state), b = crossed(v.state);
  if (a !== b) {
    const x = JSON.parse(a), y = JSON.parse(b);
    const k = [...new Set([...Object.keys(x), ...Object.keys(y)])].find((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
    fail(`${label}: the resumed state differs${k ? ` at ${k}` : " in key order"}`);
  }
}
for (const seed of arg("--seeds", "550991,12007").split(",").map(Number)) {
  let g = E.firstListings(E.newGame(seed, parcels, 2_500_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };
    if (!AT.has(m)) continue;
    const raw = saved(g);
    await check(`seed ${seed} month ${m}`, raw, true);
    // the refusals: an island no longer drawn, one this build lacks, no city seed, the region map
    await check(`seed ${seed} month ${m}, a hand-drawn island`, { ...raw, cityIsland: "newalden" }, true);
    await check(`seed ${seed} month ${m}, a newer build's island`, { ...raw, cityIsland: "atlantis" }, true);
    await check(`seed ${seed} month ${m}, no city seed`, (({ citySeed, ...r }) => r)(raw), true);
    await check(`seed ${seed} month ${m}, the region map`, { ...raw, cityIsland: "region" }, true);
    // an older version migrates in TypeScript: unanswered here
    await check(`seed ${seed} month ${m}, version 39`, { ...raw, v: 39 }, false);
  }
}
console.log(bad ? `native-load: ${bad} of ${n} differ` : `native-load: ${n} saves resumed through the native path as TypeScript resumes them (${fell} older ones left to TypeScript, as they must be)`);
process.exit(bad ? 1 : 0);
