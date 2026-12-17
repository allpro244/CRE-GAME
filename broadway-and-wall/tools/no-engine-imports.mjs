#!/usr/bin/env node
// HOW MUCH OF THE APP STILL IMPORTS THE TYPESCRIPT ENGINE (TS_RETIRE_PLAN.md step 5): every file outside src/engine
// (and the engine's own Rust bridge, src/engine-rs, and the switch's wrappers, src/iface/gen) that imports from
// @/engine/ or ../engine/, counted by kind: type-only imports (`import type`, or every name `type`) and imports of
// values (code that runs). `src/engine/` can go only when both are zero.
//   node tools/no-engine-imports.mjs [--list]
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const APP = join(import.meta.dirname, "..");
const SRC = join(APP, "src");
const SKIP = ["engine", "engine-rs", join("iface", "gen")].map((d) => join(SRC, d) + "/");
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : []; });
const re = /import\s+(type\s+)?(\{[^}]*\}|\*\s+as\s+\w+|\w+)\s+from\s+["'](?:@\/engine\/|(?:\.\.\/)+engine\/)[\w/.-]+["']/g;
const files = { type: new Set(), value: new Set() };
let typeImports = 0, valueImports = 0;
for (const f of walk(SRC)) {
  if (SKIP.some((d) => f.startsWith(d))) continue;
  for (const m of readFileSync(f, "utf8").matchAll(re)) {
    const names = m[2].startsWith("{") ? m[2].slice(1, -1).split(",").map((x) => x.trim()).filter(Boolean) : [m[2]];
    const typeOnly = !!m[1] || names.every((x) => x.startsWith("type "));
    if (typeOnly) { typeImports++; files.type.add(relative(APP, f)); } else { valueImports++; files.value.add(relative(APP, f)); }
  }
}
console.log(`engine imports outside src/engine: ${valueImports} of values in ${files.value.size} files, ${typeImports} type-only in ${files.type.size} files`);
if (process.argv.includes("--list")) for (const f of [...files.value].sort()) console.log(`  value  ${f}`);
