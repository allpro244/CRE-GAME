// THE INTERFACE SWITCH (RUST_PORT_PLAN.md, the interface switch; src/iface): the wrappers the interface imports
// through vite.config.ts's plugin, proved on the engine itself.
//
//   (a) src/iface/gen is what tools/rs-iface-gen.mjs writes from the engine's signatures and Rust's arms;
//   (c) off (`ts`, the default): every wrapper IS the engine's function, so the game runs exactly as before;
//   (d) on with no engine: every call falls through to TypeScript and answers what TypeScript answers, counted.
//       Run through every rs-action case (test/rs-action/<module>.mjs): each case's `ts` lambda calls `E.f(...)` as
//       a screen does, once on the engine (the bypass) and once through the switch, on copies of the same state.
//
// The bundle is the harness's engine (test/.entry.ts) with the wrappers exported over it, one engine instance.
//
//   node test/rs-iface.mjs [--months 1] [--seeds 550991]
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const GEN = join(APP, "src", "iface", "gen");
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const BUNDLE = join(HERE, ".engine-iface.mjs");

if (!process.env.RS_IFACE_CHILD) {
  // (a)
  const g = spawnSync(process.execPath, [join(APP, "tools", "rs-iface-gen.mjs"), "--check"], { stdio: "inherit" });
  if (g.status) process.exit(1);
  // the bundle: the engine, the wrappers over it, the switch's own calls
  const wrapped = readdirSync(GEN).map((f) => {
    const names = [...readFileSync(join(GEN, f), "utf8").matchAll(/^export const (\w+):/gm)].map((m) => m[1]);
    return `export { ${names.join(", ")} } from "../src/iface/gen/${f.replace(/\.ts$/, "")}";`;
  });
  writeFileSync(join(HERE, ".entry-iface.ts"), [
    `export * from "./.entry";`,
    `import * as RAW from "./.entry";`,
    `export { RAW as __ts };`,
    ...wrapped,
    `export { ifaceMode, ifaceReport, ifaceReset, ifaceBypass, install } from "../src/iface/runtime";`,
    "",
  ].join("\n"));
  const WIN = process.platform === "win32";
  const b = spawnSync(join(APP, "node_modules", ".bin", WIN ? "esbuild.cmd" : "esbuild"),
    [join(HERE, ".entry-iface.ts"), "--bundle", "--format=esm", "--platform=node", "--log-level=warning", `--outfile=${BUNDLE}`], { stdio: "inherit", shell: WIN });
  if (b.status) process.exit(1);
  // each mode in its own process: the switch reads its mode once, as the page does
  let bad = 0;
  for (const mode of ["ts", "rs"]) {
    const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: "inherit", env: { ...process.env, RS_IFACE_CHILD: mode, BW_IFACE: mode, RS_ACTION_E: BUNDLE } });
    if (r.status) bad++;
  }
  console.log(bad ? "rs-iface: FAILED" : "rs-iface: the interface switch is the engine when off, and TypeScript's answer when nothing answers in Rust");
  process.exit(bad ? 1 : 0);
}

// ---- in the child: RS_IFACE_CHILD is the mode ----
const MODE = process.env.RS_IFACE_CHILD;
const { ACTIONS, E, parcels, bbls, adjacency, appWhere, city, reseed, replacer, reviver } = await import("./rs-action/common.mjs");
if (E.ifaceMode() !== MODE) { console.error(`FAIL  the switch reads mode ${E.ifaceMode()}, asked ${MODE}`); process.exit(1); }
const NAMES = readdirSync(GEN).flatMap((f) => [...readFileSync(join(GEN, f), "utf8").matchAll(/^export const (\w+):/gm)].map((m) => m[1]));

if (MODE === "ts") {
  // (c)
  const not = NAMES.filter((n) => E[n] !== E.__ts[n]);
  if (not.length) { console.error(`FAIL  off, ${not.length} wrapper(s) are not the engine's function: ${not.slice(0, 8).join(", ")}`); process.exit(1); }
  console.log(`ok    off: all ${NAMES.length} wrappers are the engine's own functions`);
  process.exit(0);
}

// (d): every rs-action case, through the switch with no engine installed, against the engine itself
const MODULES = readdirSync(join(HERE, "rs-action")).filter((f) => f.endsWith(".mjs") && f !== "common.mjs");
for (const m of MODULES) Object.assign(ACTIONS, (await import(`./rs-action/${m}`)).default);
const MONTHS = Number(arg("--months", 1));
const SEEDS = arg("--seeds", "550991").split(",").map(Number);
// a value as the screen gets it: Infinity, -0, NaN and undefined told apart from null and 0
const shown = (v) => JSON.stringify(v, (k, x) => {
  if (typeof x === "number" && !Number.isFinite(x)) return `#${x}`;
  if (Object.is(x, -0)) return "#-0";
  if (x === undefined) return "#undefined";
  return replacer(k, x);
});
let checked = 0, bad = 0;
for (const seed of SEEDS) {
  let g = E.firstListings(E.newGame(seed, parcels, 40_000_000, undefined, appWhere(city)), parcels, bbls);
  for (let m = 0; m <= MONTHS; m++) {
    if (m > 0) { E.ifaceBypass(true); g = E.advanceMonth(g, parcels, bbls, adjacency); E.ifaceBypass(false); }
    const text = JSON.stringify(g, replacer);
    for (const [name, A] of Object.entries(ACTIONS)) {
      if (!A.ts) continue;
      { let h = 0x811c9dc5; for (const c of `${name}|${seed}|${g.month}|0`) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0; reseed(h); }
      E.ifaceBypass(true);
      let cs;
      try { cs = A.cases(JSON.parse(text, reviver)).slice(0, 3); } catch { cs = []; }
      E.ifaceBypass(false);
      for (const args of cs) {
        const run = (bypass) => {
          E.ifaceBypass(bypass);
          try { return { v: A.ts(JSON.parse(text, reviver), args) }; } catch (e) { return { e: String(e?.message ?? e) }; } finally { E.ifaceBypass(false); }
        };
        const want = shown(run(true)), got = shown(run(false));
        checked++;
        if (want !== got) { bad++; console.error(`FAIL  seed ${seed} month ${g.month} ${name}(${JSON.stringify(args).slice(0, 60)}): through the switch ${got.slice(0, 120)} where the engine gave ${want.slice(0, 120)}`); }
      }
    }
  }
}
// every call through the switch counted, and fell through for want of an engine
const rep = E.ifaceReport();
const calls = Object.values(rep).reduce((a, c) => a + c.calls, 0);
const fellOther = Object.entries(rep).filter(([, c]) => Object.keys(c.fell).some((k) => k !== "no engine"));
if (!calls) { bad++; console.error("FAIL  no call went through the switch: the replay measured nothing"); }
if (fellOther.length) { bad++; console.error(`FAIL  calls fell through for another reason: ${fellOther.map(([n, c]) => `${n} ${JSON.stringify(c.fell)}`).join("; ")}`); }
const leak = Object.keys(rep).filter((n) => !NAMES.includes(n));
if (leak.length) { bad++; console.error(`FAIL  the report names functions the switch does not wrap: ${leak.join(", ")}`); }
console.log(`${bad ? "FAIL" : "ok  "}  on, no engine: ${checked} cases through the switch answer as the engine does; ${calls} calls to ${Object.keys(rep).length} of the ${NAMES.length} wrapped functions, each counted "no engine"`);
process.exit(bad ? 1 : 0);
