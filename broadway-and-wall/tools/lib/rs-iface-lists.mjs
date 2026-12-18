// THE INTERFACE'S ENGINE CALLS AND RUST'S ARMS, the two lists tools/rs-interface.mjs counts and tools/rs-iface-gen.mjs
// wraps (RUST_PORT_PLAN.md, the interface switch): every value a file outside src/engine imports from src/engine
// (types excluded), each marked a function or a value, and every name a match arm in engine-rs/src/actions/*.rs answers.
// src/iface is the switch itself and is not the interface.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const APP = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const SRC = join(APP, "src");
const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
});

/** The engine's declarations (TS_RETIRE_PLAN.md step 5): one .d.ts per engine module. */
export const DECL = join(SRC, "shared", "types", "engine");
/** `kind`: "module:name" -> "fn" | "value" for each export of an engine module (its declaration); `used`: "module:name" -> the files outside it importing it. */
export function interfaceCalls() {
  const kind = new Map();
  for (const f of readdirSync(DECL).filter((n) => n.endsWith(".d.ts")).map((n) => join(DECL, n))) {
    const mod = relative(DECL, f).replace(/\.d\.ts$/, "");
    let t = readFileSync(f, "utf8");
    // a module moved to src/shared whole (`export * from "@/shared/products"`): its exports are still the engine module's
    for (const m of [...t.matchAll(/^export\s+\*\s+from\s+["']@\/shared\/([\w/]+)["']/gm)]) t += "\n" + readFileSync(join(SRC, "shared", `${m[1]}.ts`), "utf8");
    for (const m of t.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?function\s+(\w+)/gm)) kind.set(`${mod}:${m[1]}`, "fn");
    for (const m of t.matchAll(/^export\s+(?:declare\s+)?const\s+(\w+)\s*(?::\s*(?:\(|<)[^=]*=>|(?::[^=]+)?=\s*(\(|async\s*\(|function|\w+\s*=>))/gm)) kind.set(`${mod}:${m[1]}`, "fn");
    for (const m of t.matchAll(/^export\s+(?:declare\s+)?(?:const|let|var|enum|class)\s+(\w+)/gm)) if (!kind.has(`${mod}:${m[1]}`)) kind.set(`${mod}:${m[1]}`, "value");
  }
  const used = new Map();
  const skip = ["engine", "engine-rs", "iface"].map((d) => join(SRC, d) + "/");
  for (const f of walk(SRC)) {
    if (skip.some((d) => f.startsWith(d))) continue;
    const t = readFileSync(f, "utf8");
    for (const m of t.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+["'](?:@\/engine\/|@\/iface\/gen\/|(?:\.\.\/)+engine\/)([\w/]+)["']/g)) {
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
  return { kind, used };
}

/** The names a Rust file's match arms answer: `"name" =>`, `"a" | "b" =>`, `name == "x"` / `name != "x"`, `matches!(name, "a" | "b")`. */
export const armsIn = (text) => [
  ...[...text.matchAll(/^\s*((?:"\w+"\s*\|\s*)*"\w+")\s*=>/gm)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])),
  ...[...text.matchAll(/\bname\s*[!=]=\s*"(\w+)"/g)].map((m) => m[1]),
  ...[...text.matchAll(/matches!\(\s*name\s*,\s*((?:"\w+"\s*\|\s*)*"\w+")/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])),
];
/** Every name Rust's action entry answers (engine-rs/src/actions/*.rs). */
export function rustArms(dir = join(APP, "engine-rs", "src", "actions")) {
  const arms = new Set();
  for (const n of readdirSync(dir)) if (n.endsWith(".rs")) for (const a of armsIn(readFileSync(join(dir, n), "utf8"))) arms.add(a);
  return arms;
}
