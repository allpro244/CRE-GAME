#!/usr/bin/env node
// ONE ARM A NAME: no action the interface calls is answered by two of engine-rs's action modules.
//
// actions/mod.rs's RUNS asks its modules in order and takes the first answer, so a second module's arm for the same
// name is dead code that can drift from the live one unseen (2026-12-16: 39 names were answered twice after the
// merge trains). This reads each module RUNS lists, and the modules a module dispatches to (`super::<m>::read` /
// `super::<m>::run`), takes its arms the way tools/rs-interface.mjs counts them (`"name" =>`, `name == "name"`,
// `matches!(name, …)`), keeps those that are functions src/engine exports (an inner `"office" =>` is not an
// action), and fails naming every action answered by more than one of them.
//
//   node test/rs-arms.mjs
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const ACT = join(APP, "engine-rs", "src", "actions");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; });

// every function the engine declares (src/shared/types/engine/*.d.ts, the declarations src/engine left behind)
const fns = new Set();
for (const f of walk(join(APP, "src", "shared", "types", "engine"))) {
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?function\s+(\w+)/gm)) fns.add(m[1]);
  for (const m of t.matchAll(/^export\s+(?:declare\s+)?const\s+(\w+)\s*:\s*(?:\(|<)/gm)) fns.add(m[1]);
}
const armsIn = (text) => [
  ...[...text.matchAll(/^\s*((?:"\w+"\s*\|\s*)*"\w+")\s*=>/gm)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])),
  ...[...text.matchAll(/\bname\s*[!=]=\s*"(\w+)"/g)].map((m) => m[1]),
  ...[...text.matchAll(/matches!\(\s*name\s*,\s*((?:"\w+"\s*\|\s*)*"\w+")/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])),
];
const src = (m) => readFileSync(join(ACT, `${m}.rs`), "utf8");
const mod = src("mod");
const runs = [...mod.slice(mod.indexOf("const RUNS")).matchAll(/^\s+(\w+)::run,/gm)].map((m) => m[1]);
if (runs.length < 10) { console.error(`rs-arms: read only ${runs.length} modules from RUNS; has actions/mod.rs changed shape?`); process.exit(1); }
/** A file's top-level functions: name -> body (from its `fn` line to the next top-level item). */
const FILES = new Map();
function fnsOf(m) {
  if (FILES.has(m)) return FILES.get(m);
  const out = new Map();
  const lines = src(m).split("\n");
  let cur = null;
  for (const l of lines) {
    const f = /^(?:pub(?:\([\w:]+\))?\s+)?fn\s+(\w+)/.exec(l);
    if (f) { cur = f[1]; out.set(cur, ""); }
    else if (/^(?:pub|const|static|struct|enum|impl|use|mod|type|#\[|\/\/)/.test(l)) cur = null;
    if (cur) out.set(cur, out.get(cur) + l + "\n");
  }
  FILES.set(m, out);
  return out;
}
/**
 * The arms the function `f` of module `m` reaches: its own, those of the functions of its file it calls, and those of
 * another module's function it hands the name on to (`super::<m>::<f>(name`).
 */
function reach(m, f, seen = new Set()) {
  const key = `${m}::${f}`;
  if (seen.has(key)) return [];
  seen.add(key);
  const body = fnsOf(m).get(f);
  if (body === undefined) return [];
  const local = [...fnsOf(m).keys()].filter((g) => g !== f && new RegExp(`(?<![\\w:])${g}\\(`).test(body));
  const sub = [...body.matchAll(/super::(\w+)::(\w+)\(\s*name\b/g)];
  return [...armsIn(body), ...local.flatMap((g) => reach(m, g, seen)), ...sub.flatMap((x) => reach(x[1], x[2], seen))];
}
const owners = new Map();
for (const m of runs) for (const a of new Set(reach(m, "run"))) if (fns.has(a)) (owners.get(a) ?? owners.set(a, []).get(a)).push(m);
const twice = [...owners].filter(([, ms]) => ms.length > 1);
if (twice.length) {
  console.error(`rs-arms: ${twice.length} action(s) answered by more than one module (RUNS takes the first; delete the later copy):`);
  for (const [a, ms] of twice) console.error(`  ${a}: ${ms.join(", ")}`);
  process.exit(1);
}
console.log(`rs-arms: ${owners.size} actions, each answered by one module (${runs.length} modules in RUNS)`);
