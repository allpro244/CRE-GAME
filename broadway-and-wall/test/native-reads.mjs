// THE SCREENS' READS THROUGH THE NATIVE CACHE (TS_RETIRE_PLAN.md step 2b, reads; src/iface/runtime.ts nativeReadsFill,
// src/state/nativeReads.ts). The desktop asks engine-rs in Godot's process by async message; here the typed WebAssembly
// build stands in for it behind the same async call. For every read the rs-action replays cover, on their states: the
// first call misses (TypeScript answers, the read is noted), a fill asks the engine for every noted read, and the
// second call is served from the cache; that answer is compared with TypeScript's own, as the screen sees it (non-finite
// numbers exactly). The run fails on a difference, or if the cache served nothing.
//
//   node tools/engine-rs.mjs --typed-state <dir>
//   node test/native-reads.mjs --typed <dir> [--months 1] [--seeds 550991] [--cases 3] [--actions a,b]
//
// --panels [group,group]: open each Classic panel listed in test/native-panels/*.tsx on the cache instead
// (test/native-panels/run.tsx): its markup from the cache must be TypeScript's, and the reads it still answers in
// TypeScript are counted per panel.
//   node test/native-reads.mjs --typed <dir> --panels
import { createRequire } from "node:module";
import { readdirSync } from "node:fs";
import { buildIfaceBundle, IFACE_BUNDLE } from "./iface-bundle.mjs";

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const TYPED = arg("--typed");
if (!TYPED) { console.error("native-reads: --typed <dir>"); process.exit(2); }
if (process.argv.includes("--panels")) process.exit(await panels());
if (!process.env.RS_ACTION_E) {
  if (!buildIfaceBundle()) process.exit(1);
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, RS_ACTION_E: IFACE_BUNDLE, BW_IFACE: "ts", BW_NATIVE_READS: "1" } });
  process.exit(r.status ?? 1);
}
const { ACTIONS, E, parcels, bbls, adjacency, appWhere, city, reseed, replacer, reviver } = await import("./rs-action/common.mjs");
const HERE = new URL("./rs-action/", import.meta.url);
for (const f of readdirSync(HERE).filter((f) => f.endsWith(".mjs") && f !== "common.mjs").sort()) Object.assign(ACTIONS, (await import(new URL(f, HERE).href)).default);
const rs = createRequire(import.meta.url)(`${TYPED}/engine_rs.js`);
if (!E.nativeReadsOn()) { console.error("native-reads: the bundle did not read BW_NATIVE_READS"); process.exit(1); }

const call = async (c, a = "", b = "", n = 0, read = false) => {
  switch (c) {
    case "state_hold": return rs.state_hold(a);
    case "iface_call": return rs.iface_call(a, b, read);
    case "parcels_load": return rs.parcels_load(a);
    case "adjacency_load": return rs.adjacency_load(a);
    default: throw new Error(`no ${c}`);
  }
};
let townAt = null, held = null;
const lane = {
  async town(p, adj, cuts) {
    if (townAt && townAt.p === p && townAt.adj === adj && townAt.cuts === cuts) return;
    await call("parcels_load", JSON.stringify(p)); await call("adjacency_load", JSON.stringify(adj ?? null));
    townAt = { p, adj, cuts }; held = null;
  },
  held: () => held,
  setHeld: (s) => { held = s; },
};

// as the screen sees it: a non-finite number kept as itself (JSON would write null), key order not compared
const FIN = (_k, v) => (typeof v === "number" && !Number.isFinite(v) ? `\u0000${v}` : v instanceof Map ? [...v] : v);
const seen = (x) => { try { return JSON.parse(JSON.stringify(x, FIN) ?? "null"); } catch { return String(x); } };
function firstDiff(a, b, p) {
  if (a === b) return null;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return `${p}: ${JSON.stringify(a)?.slice(0, 60)} vs ${JSON.stringify(b)?.slice(0, 60)}`;
  for (const k of Object.keys(b)) if (!(k in a)) return `${p}.${k}: only from the cache`;
  for (const k of Object.keys(a)) { if (!(k in b)) return `${p}.${k}: only in TypeScript`; const d = firstDiff(a[k], b[k], `${p}.${k}`); if (d) return d; }
  return null;
}

const ONLY = arg("--actions")?.split(",");
const NAMES = Object.keys(ACTIONS).filter((k) => ACTIONS[k].read && (!ONLY || ONLY.includes(k))).sort();
const CASES = Number(arg("--cases", 3));
const MONTHS = Number(arg("--months", 1));
E.nativeReadsTown(parcels, adjacency ?? null, () => 0);
let n = 0, bad = 0, served = 0, missed = 0;
const byName = {};
for (const seed of arg("--seeds", "550991").split(",").map(Number)) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) g = E.advanceMonth(g, parcels, bbls, adjacency);
    if (g.gameOver) g = { ...g, gameOver: null };
    const base = JSON.stringify(g, replacer);
    for (const name of NAMES) {
      const A = ACTIONS[name];
      { let h = 0x811c9dc5; for (const c of `${name}|${seed}|${m}`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; reseed(h); }
      const x0 = JSON.parse(base); if (A.prep) A.prep(x0);
      // the prepped state as a save reads it back (as test/rs-action.mjs hands it to both engines)
      const x = JSON.parse(JSON.stringify(x0, replacer), reviver);
      // each replay's state is its own screen: the reads noted for another state are not this one's
      E.nativeReadsReset();
      // the state on screen (src/state/nativeReads.ts startNativeReads): a read with no state argument reads on it
      E.ifaceState(x);
      const before = JSON.stringify(x, replacer);
      let cs;
      try { cs = A.cases(x).slice(0, CASES); } catch { continue; }
      // TypeScript's own answers first (the wrappers bypassed), then the screen's first look: a miss, noted
      const want = [];
      E.ifaceBypass(true);
      for (const a of cs) { try { want.push({ ok: true, v: seen(A.ts(x, a)) }); } catch (e) { want.push({ ok: false }); } }
      E.ifaceBypass(false);
      for (const a of cs) { try { A.ts(x, a); } catch { /* TypeScript threw too */ } }
      if (JSON.stringify(x, replacer) !== before) { bad++; console.error(`FAIL  ${name}: a TypeScript read wrote the state it was handed (the fill would hold the written state)`); }
      const s0 = E.nativeReadsStats();
      await E.nativeReadsFill(x, parcels, adjacency ?? null, call, lane);
      for (const [i, a] of cs.entries()) {
        if (!want[i].ok) continue;
        const h0 = E.nativeReadsStats().hits;
        let v;
        try { v = seen(A.ts(x, a)); } catch (e) { bad++; console.error(`FAIL  ${name}(${JSON.stringify(a)}): threw from the cache: ${String(e).slice(0, 80)}`); continue; }
        n++;
        const hit = E.nativeReadsStats().hits > h0;
        (byName[name] ??= { hit: 0, miss: 0 })[hit ? "hit" : "miss"]++;
        if (hit) served++; else missed++;
        const d = firstDiff(want[i].v, v, "return");
        if (d) { bad++; console.error(`FAIL  ${name}(${JSON.stringify(a)}) seed ${seed} month ${m}${hit ? " (cache)" : ""}: ${d}`); }
      }
      void s0;
    }
  }
}
const never = Object.entries(byName).filter(([, c]) => !c.hit).map(([k]) => k);
// why each never came from the cache: no wrapped call (the read's TypeScript ran outside the switch), an argument the
// switch would not send, or Rust refused it at the fill
if (process.argv.includes("--why")) {
  const rep = E.ifaceReport(), refused = E.nativeReadsRefused();
  const why = {};
  for (const k of never) {
    const c = rep[k];
    const r = !c || !c.calls ? "not called through a wrapper" : refused.has(k) ? `rust refused: ${refused.get(k)}` : Object.entries(c.fell).sort((a, b) => b[1] - a[1]).map(([w]) => w).filter((w) => w !== "not filled" && w !== "another state")[0] ?? "noted, never filled";
    (why[r] ??= []).push(k);
  }
  for (const [r, ks] of Object.entries(why).sort((a, b) => b[1].length - a[1].length)) console.log(`      ${ks.length}  ${r}: ${ks.join(", ")}`);
}
console.log(`      reads always answered in TypeScript (an argument that cannot cross, or the arm refused): ${never.length}${never.length ? ` (${never.slice(0, 30).join(", ")}${never.length > 30 ? ", ..." : ""})` : ""}`);
console.log(`      cache: ${served} served after a fill, ${missed} still answered in TypeScript`);
if (!served) { bad++; console.error("FAIL  the cache served nothing: the run proves nothing"); }
console.log(bad ? `native-reads: ${bad} of ${n} differ` : `native-reads: ${n} reads after a fill, ${served} served by the native cache and ${missed} by TypeScript, each as TypeScript answers it`);
process.exit(bad ? 1 : 0);

/**
 * The panels' run: bundle test/native-panels/run.tsx with the listed groups as the app is built (react, the store,
 * and a module outside src/engine importing `@/engine/<m>` gets src/iface/gen/<m>.ts, vite.config.ts ifaceSwitch),
 * then run it with the flag on and the typed build as the native engine.
 */
async function panels() {
  const { existsSync, writeFileSync } = await import("node:fs");
  const { dirname, join, resolve, sep } = await import("node:path");
  const { fileURLToPath } = await import("node:url");
  const { spawnSync } = await import("node:child_process");
  const HERE = dirname(fileURLToPath(import.meta.url));
  const APP = join(HERE, "..");
  const DIR = join(HERE, "native-panels");
  const want = arg("--panels")?.startsWith("--") ? null : arg("--panels")?.split(",");
  const groups = readdirSync(DIR).filter((f) => f.endsWith(".tsx") && f !== "run.tsx").map((f) => f.replace(/\.tsx$/, ""))
    .filter((g) => !want || want.includes(g)).sort();
  const ENTRY = join(HERE, ".native-panels.tsx");
  const OUT = join(HERE, ".native-panels.mjs");
  writeFileSync(ENTRY, [
    `import { run } from "./native-panels/run";`,
    ...groups.map((g, i) => `import g${i} from "./native-panels/${g}";`),
    `process.exit(await run({ ${groups.map((g, i) => `${JSON.stringify(g)}: g${i}`).join(", ")} }));`, "",
  ].join("\n"));
  const src = resolve(APP, "src") + sep, engine = src + "engine" + sep;
  const own = ["engine", "engine-rs", "iface"].map((d) => src + d + sep);
  const { build } = await import("esbuild");
  try {
    await build({
      entryPoints: [ENTRY], bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "error",
      alias: { "@": join(APP, "src") }, loader: { ".css": "empty" },
      external: ["react", "react-dom", "zustand", "maplibre-gl", "three", "pmtiles"],
      banner: { js: "import { createRequire as __cr } from 'node:module'; globalThis.require ??= __cr(import.meta.url); globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.document = globalThis.document ?? { addEventListener() {}, removeEventListener() {}, documentElement: { getAttribute: () => null, setAttribute() {}, style: {}, dataset: {} } }; globalThis.location ??= { search: \"\", href: \"\", hash: \"\" };" },
      outfile: OUT,
      plugins: [{
        name: "iface-switch",
        setup(b) {
          b.onResolve({ filter: /\?worker/ }, (a) => ({ path: a.path, namespace: "worker-stub" }));
          b.onLoad({ filter: /.*/, namespace: "worker-stub" }, () => ({ contents: "export default class {}", loader: "js" }));
          b.onResolve({ filter: /^react$/ }, (a) => (resolve(a.importer).startsWith(src) ? { path: join(DIR, "react.ts") } : null));
          b.onResolve({ filter: /engine/ }, (a) => {
            const from = resolve(a.importer);
            if (!from.startsWith(src) || own.some((d) => from.startsWith(d))) return null;
            const abs = a.path.startsWith("@/engine/") ? src + a.path.slice(2) : a.path.startsWith(".") ? resolve(dirname(from), a.path) : null;
            if (!abs || !abs.startsWith(engine)) return null;
            const gen = join(src, "iface", "gen", abs.slice(engine.length).replace(/\.(tsx?|mjs|js)$/, "") + ".ts");
            return existsSync(gen) ? { path: gen } : null;
          });
        },
      }],
    });
  } catch { return 1; }
  const r = spawnSync(process.execPath, [OUT], { stdio: "inherit", cwd: APP, env: { ...process.env, BW_IFACE: "ts", BW_NATIVE_READS: "1", BW_TYPED: resolve(TYPED) } });
  return r.status ?? 1;
}
