#!/usr/bin/env node
// HOW MUCH OF THE INTERFACE'S ENGINE CALLS RUST ANSWERS (phase 4's meter).
//
// Every value a file outside src/engine imports from src/engine (types
// excluded), split into functions and the rest (constants, tables), and for
// each function whether engine-rs's action entry answers it: a match arm
// `"name" =>` in engine-rs/src/actions/*.rs (debt, leasing, queries, ...).
// Reads the working tree; run it on a branch to count what that branch adds.
//
//   node tools/rs-interface.mjs [--list]   (--list prints the functions still in TypeScript)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(APP, "src");
const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
});

// what each engine module exports, and which of those are functions
const kind = new Map(); // "module:name" -> "fn" | "value"
for (const f of walk(join(SRC, "engine"))) {
  const mod = relative(join(SRC, "engine"), f).replace(/\.(ts|tsx)$/, "");
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/^export\s+(?:async\s+)?function\s+(\w+)/gm)) kind.set(`${mod}:${m[1]}`, "fn");
  for (const m of t.matchAll(/^export\s+const\s+(\w+)\s*(?::[^=]+)?=\s*(\(|async\s*\(|function|\w+\s*=>)/gm)) kind.set(`${mod}:${m[1]}`, "fn");
  for (const m of t.matchAll(/^export\s+(?:const|let|var|enum|class)\s+(\w+)/gm)) if (!kind.has(`${mod}:${m[1]}`)) kind.set(`${mod}:${m[1]}`, "value");
}

// what the interface imports
const used = new Map(); // "module:name" -> files
for (const f of walk(SRC)) {
  if (f.startsWith(join(SRC, "engine") + "/") || f.startsWith(join(SRC, "engine-rs") + "/")) continue;
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+["'](?:@\/engine\/|(?:\.\.\/)+engine\/)([\w/]+)["']/g)) {
    if (m[1]) continue;
    for (let part of m[2].split(",")) {
      part = part.trim();
      if (!part || part.startsWith("type ")) continue;
      const name = part.split(/\s+as\s+/)[0].trim();
      const key = `${m[3]}:${name}`;
      if (!kind.has(key)) continue; // a type, or a re-export this count does not follow
      (used.get(key) ?? used.set(key, new Set()).get(key)).add(relative(APP, f));
    }
  }
}

// what Rust's action entry answers
const arms = new Set();
const actDir = join(APP, "engine-rs", "src", "actions");
for (const n of readdirSync(actDir)) {
  if (!n.endsWith(".rs")) continue;
  for (const m of readFileSync(join(actDir, n), "utf8").matchAll(/^\s*((?:"\w+"\s*\|\s*)*"\w+")\s*=>/gm))
    for (const q of m[1].matchAll(/"(\w+)"/g)) arms.add(q[1]);
}

const fns = [...used.keys()].filter((k) => kind.get(k) === "fn");
const values = [...used.keys()].filter((k) => kind.get(k) === "value");
const inRs = fns.filter((k) => arms.has(k.split(":")[1]));
const left = fns.filter((k) => !arms.has(k.split(":")[1]));
const pct = (a, b) => (b ? ((a / b) * 100).toFixed(0) : "0");
console.log(`rs-interface: the interface imports ${fns.length} engine functions and ${values.length} constants/tables from ${new Set([...used.keys()].map((k) => k.split(":")[0])).size} modules`);
console.log(`rs-interface: Rust's action entry answers ${inRs.length} of the ${fns.length} functions (${pct(inRs.length, fns.length)}%); ${arms.size} arms in engine-rs/src/actions`);
const byMod = {};
for (const k of left) { const m = k.split(":")[0]; byMod[m] = (byMod[m] ?? 0) + 1; }
console.log("rs-interface: still TypeScript, by module: " + Object.entries(byMod).sort((a, b) => b[1] - a[1]).map(([m, n]) => `${m} ${n}`).join(", "));
if (process.argv.includes("--list")) for (const k of left.sort()) console.log(`  ${k}  (${[...used.get(k)].length} files)`);
