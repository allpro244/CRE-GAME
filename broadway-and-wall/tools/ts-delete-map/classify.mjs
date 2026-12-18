// Dry run classifier: every import of src/engine left in the app once src/engine/ is deleted, by what replaces it.
// node classify.mjs <app dir> <main's src/engine dir>
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, dirname, resolve } from "node:path";

const APP = process.argv[2], ENG = process.argv[3];
const SRC = join(APP, "src");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? (n === "pkg" ? [] : walk(p)) : /\.(ts|tsx)$/.test(n) && !n.endsWith(".d.ts") ? [p] : []; });

// engine exports by module: fn / value / type
const kind = new Map(); // mod:name -> kind
const reexp = new Map(); // mod:name -> shared module it comes from
for (const f of walk(ENG)) {
  const mod = relative(ENG, f).replace(/\.(ts|tsx)$/, "");
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/^export\s+(?:async\s+)?function\*?\s+(\w+)/gm)) kind.set(`${mod}:${m[1]}`, "fn");
  for (const m of t.matchAll(/^export\s+const\s+(\w+)\s*(?::[^=]+)?=\s*(\(|async\s*\(|function|\w+\s*=>|<)/gm)) kind.set(`${mod}:${m[1]}`, "fn");
  for (const m of t.matchAll(/^export\s+(?:const|let|var|enum|class)\s+(\w+)/gm)) if (!kind.has(`${mod}:${m[1]}`)) kind.set(`${mod}:${m[1]}`, "value");
  for (const m of t.matchAll(/^export\s+(?:type|interface)\s+(\w+)/gm)) kind.set(`${mod}:${m[1]}`, "type");
  for (const m of t.matchAll(/^export\s+(type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/gm))
    for (let p of m[2].split(",")) { p = p.trim(); if (!p) continue; const n = p.replace(/^type\s+/, "").split(/\s+as\s+/).pop().trim(); reexp.set(`${mod}:${n}`, m[3]); if (m[1] || p.startsWith("type ")) kind.set(`${mod}:${n}`, "type"); }
}
// shared exports
const shared = new Map(); // name -> [kind, module]
for (const f of walk(join(SRC, "shared"))) {
  const mod = relative(SRC, f).replace(/\.(ts|tsx)$/, "");
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:function\*?|const|let|var|enum|class|type|interface)\s+(\w+)/gm)) if (!shared.has(m[1])) shared.set(m[1], mod);
  for (const m of t.matchAll(/^export\s+(?:type\s+)?\{([^}]*)\}/gm)) for (let p of m[1].split(",")) { p = p.trim(); if (p) { const n = p.replace(/^type\s+/, "").split(/\s+as\s+/).pop().trim(); if (!shared.has(n)) shared.set(n, mod); } }
}
// wrapped names per gen module
const wrapped = new Map(); // mod -> Set
for (const f of walk(join(SRC, "iface", "gen"))) {
  const mod = relative(join(SRC, "iface", "gen"), f).replace(/\.ts$/, "");
  wrapped.set(mod, new Set([...readFileSync(f, "utf8").matchAll(/^export\s+const\s+(\w+)\s*:[^=]*=\s*via\(/gm)].map((m) => m[1])));
}
// Rust arms
const armsIn = (text) => [
  ...[...text.matchAll(/^\s*((?:"\w+"\s*\|\s*)*"\w+")\s*=>/gm)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])),
  ...[...text.matchAll(/\bname\s*[!=]=\s*"(\w+)"/g)].map((m) => m[1]),
  ...[...text.matchAll(/matches!\(\s*name\s*,\s*((?:"\w+"\s*\|\s*)*"\w+")/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])),
];
const arms = new Set();
const AD = join(APP, "engine-rs", "src", "actions");
for (const n of readdirSync(AD)) if (n.endsWith(".rs")) for (const a of armsIn(readFileSync(join(AD, n), "utf8"))) arms.add(a);

// the month, saves and a new game: native engine entries (TS_RETIRE_PLAN.md "What the UI still imports")
const NATIVE = new Set(("advanceMonth advanceMonthWith advanceUntilAttention advanceUntilAttentionWith restoreCutsHere stopRule " +
  "nativeMonth nativeMonthAhead nativeSpan finishNativeMonth forgetLaneTown helperShards " +
  "initEcon openingPriceLevel openingVac openingEcon normalizeParcels competitorOpeningRange migrateHolderIds migrateNegs newGame " +
  "saveGame loadGame listSaves deleteSave clearAllSaves exportSaveText importSaveText prepareSaveForResume migrateSaveState reviveEconomy").split(" "));
const PLUMB = new Set("installRsDrive useRustEngine engineSwitch rustAsked engineRs".split(" "));
const PLUMB_MODS = new Set(["rsDrive", "landRs", "engineSwitch", "rustSetting"]);

const browserOnly = (f) => /^src\/(map\/|ui\/next\/|engine-rs\/|state\/(simWorker)\.ts)/.test(f);

const rows = []; // {file, mod, name, typeOnly, group, sub}
const genModules = [];
for (const f of walk(SRC)) {
  const rf = relative(APP, f);
  if (rf.startsWith("src/engine/")) continue;
  const t = readFileSync(f, "utf8");
  const re = /(?:import|export)\s+(type\s+)?(\{[^}]*\}|\*\s+as\s+\w+|\*|\w+)\s+from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)\.(\w+)/g;
  for (const m of t.matchAll(re)) {
    const spec = m[3] ?? m[4];
    const abs = spec.startsWith("@/") ? join(SRC, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(f), spec) : null;
    if (!abs || !abs.startsWith(join(SRC, "engine") + "/")) continue;
    const mod = relative(join(SRC, "engine"), abs).replace(/\.(ts|tsx)$/, "");
    if (rf.startsWith("src/iface/gen/")) { if (m[2] === "*" ) genModules.push(mod); continue; }
    const whole = !m[2] || m[2].startsWith("*");
    const names = m[5] ? ["type " + m[5]] : whole ? ["* " + m[2]] : m[2] === "{}" ? [] : m[2].startsWith("{") ? m[2].slice(1, -1).split(",").map((x) => x.trim()).filter(Boolean) : [m[2]];
    for (const raw of names) {
      const typeOnly = !!m[1] || raw.startsWith("type ");
      const name = raw.replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim();
      const k = kind.get(`${mod}:${name}`) ?? (typeOnly ? "type" : "?");
      rows.push({ file: rf, mod, name, typeOnly: typeOnly || k === "type", k });
    }
  }
}
for (const r of rows) {
  const { file, mod, name } = r;
  if (browserOnly(file)) { r.group = "browser"; r.sub = file.startsWith("src/ui/next/") ? "shelved new shell (src/ui/next)" : file.startsWith("src/map/") ? "old browser map (src/map)" : file.startsWith("src/engine-rs/") ? "wasm bridge (src/engine-rs)" : "the browser month worker (src/state/simWorker.ts)"; continue; }
  if (/^src\/state\/(townWorker|platWorker)\.ts$/.test(file) && !r.typeOnly) { r.group = "native"; r.sub = "new game (creation_json; town and setup workers)"; continue; }
  if (name === "loanBookTouched") { r.group = "browser"; r.sub = "TypeScript memo plumbing (goes with the TS engine)"; continue; }
  if (name === "applySplitFeatures") { r.group = "shared"; r.sub = "pure geometry: move to src/shared"; continue; }
  if (PLUMB.has(name) || PLUMB_MODS.has(mod)) { r.group = "browser"; r.sub = "the engine switch's plumbing (rsDrive, landRs, engineSwitch, rustSetting)"; continue; }
  if (r.typeOnly) { r.group = "shared"; r.sub = shared.has(name) ? "type, already in src/shared (repoint)" : "type, declaration moves to src/shared/engineTypes"; continue; }
  if (wrapped.get(mod)?.has(name)) { r.group = "rust"; r.sub = "wrapped today (src/iface/gen via): drop the TypeScript fallback"; continue; }
  if (shared.has(name)) { r.group = "shared"; r.sub = "value already in src/shared (repoint import)"; continue; }
  if (arms.has(name)) { r.group = "rust"; r.sub = "Rust arm exists, no wrapper yet: generate one"; continue; }
  if (NATIVE.has(name) || mod === "nativeMonth" || mod === "save" || (mod === "sim" && /^(advance|restoreCuts|stop)/.test(name))) { r.group = "native"; r.sub = mod === "save" || /Save|save|migrate|revive/.test(name) ? "saves and load" : /opening|initEcon|normalize|competitor|newGame/.test(name) ? "new game (creation_json)" : "the month"; continue; }
  if (r.k === "value") { r.group = "shared"; r.sub = "constant/table/class: move to src/shared"; continue; }
  r.group = "open"; r.sub = r.k === "fn" ? "function with no Rust arm" : "not found in main's engine exports";
}
const out = { rows, genModules: [...new Set(genModules)].sort(), wrappedCount: [...wrapped.values()].reduce((a, s) => a + s.size, 0) };
console.log(JSON.stringify(out));
