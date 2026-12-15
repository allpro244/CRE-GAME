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
//   node tools/rs-interface.mjs --open     (each function still in TypeScript, and the open PRs whose actions
//                                           answer it already: check before porting one, so nobody ports it twice)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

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
/**
 * The names a file of actions answers: match arms (`"name" =>`, `"a" | "b" =>`), and the dispatch written as
 * comparisons on the action's name (`if name == "a"`, `if name != "a" && name != "b" { return None; }`,
 * `matches!(name, "a" | "b")`).
 */
const armsIn = (text) => [
  ...[...text.matchAll(/^\s*((?:"\w+"\s*\|\s*)*"\w+")\s*=>/gm)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])),
  ...[...text.matchAll(/\bname\s*[!=]=\s*"(\w+)"/g)].map((m) => m[1]),
  ...[...text.matchAll(/matches!\(\s*name\s*,\s*((?:"\w+"\s*\|\s*)*"\w+")/g)].flatMap((m) => [...m[1].matchAll(/"(\w+)"/g)].map((q) => q[1])),
];
const arms = new Set();
const actDir = join(APP, "engine-rs", "src", "actions");
for (const n of readdirSync(actDir)) {
  if (!n.endsWith(".rs")) continue;
  for (const a of armsIn(readFileSync(join(actDir, n), "utf8"))) arms.add(a);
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

// WHAT THE OPEN PRs ALREADY ANSWER (--open): every open pull request's head fetched, and the arms in its
// engine-rs/src/actions/*.rs read; a function still in TypeScript here that a PR answers is that PR's to land, not
// a port to start. Needs `gh` (REST) and the remote; the repository is origin's unless RS_INTERFACE_REPO names it.
if (process.argv.includes("--open")) {
  const git = (...a) => execFileSync("git", a, { cwd: APP, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  const repo = process.env.RS_INTERFACE_REPO ?? git("remote", "get-url", "origin").trim().match(/([^/:]+\/[^/]+?)(?:\.git)?$/)[1];
  const prefix = git("rev-parse", "--show-prefix").trim();
  const prs = [];
  for (let page = 1; ; page++) {
    const got = JSON.parse(execFileSync("gh", ["api", `repos/${repo}/pulls?state=open&per_page=100&page=${page}`], { encoding: "utf8" }));
    prs.push(...got);
    if (got.length < 100) break;
  }
  // each PR's arms; a PR stacked on another open PR (that PR's head is an ancestor of its own) is credited only with
  // the arms it adds, and an arm two PRs share through a merge (the same commit wrote it) counts once, so two answers
  // mean two PRs ported the same function
  const heads = [];
  for (const pr of prs.sort((a, b) => a.number - b.number)) {
    const ref = pr.head.ref, at = `refs/remotes/origin/${ref}`;
    try { git("fetch", "-q", "origin", `+refs/heads/${ref}:${at}`); } catch { console.error(`rs-interface: could not fetch ${ref} (#${pr.number})`); continue; }
    let files = [];
    try { files = git("ls-tree", "-r", "--full-tree", "--name-only", at, "--", `${prefix}engine-rs/src/actions/`).split("\n").filter((p) => p.endsWith(".rs")); } catch { /* no actions there */ }
    const names = new Set(), fileOf = new Map();
    for (const p of files) for (const a of armsIn(git("show", `${at}:${p}`))) { names.add(a); fileOf.set(a, p); }
    heads.push({ pr, ref, at, names, fileOf });
  }
  const isAncestor = (a, b) => { try { git("merge-base", "--is-ancestor", a, b); return true; } catch { return false; } };
  const by = new Map(); // name -> ["#n (branch)"]
  for (const h of heads) {
    const below = heads.filter((o) => o !== h && o.at !== h.at && isAncestor(o.at, h.at));
    for (const n of h.names) {
      if (arms.has(n) || below.some((o) => o.names.has(n))) continue;
      (by.get(n) ?? by.set(n, []).get(n)).push(h);
    }
  }
  // the same arm reached through a merge (a PR built on another's branch without being its descendant) is the same
  // port: the commit that first wrote `"name"` into the file is the same commit on both branches
  const introOf = (h, n) => {
    try { return git("log", "--format=%H", "--reverse", `-S"${n}"`, h.at, "--", `:(top)${h.fileOf.get(n)}`).split("\n")[0] || null; } catch { return null; }
  };
  for (const [n, hs] of by) {
    if (hs.length < 2) continue;
    const seen = new Map();
    for (const h of hs) { const c = introOf(h, n) ?? `#${h.pr.number}`; if (!seen.has(c)) seen.set(c, h); }
    by.set(n, [...seen.values()]);
  }
  for (const [n, hs] of by) by.set(n, hs.map((h) => `#${h.pr.number} (${h.ref})`));
  let taken = 0;
  console.log(`rs-interface: ${prs.length} open PRs read; for each function still in TypeScript here, the open PRs that answer it`);
  for (const k of left.sort()) {
    const who = by.get(k.split(":")[1]);
    if (who) taken++;
    console.log(`  ${k}  ${who ? `answered in ${who.join(", ")}${who.length > 1 ? "  (more than one: a duplicate)" : ""}` : "— nobody yet"}`);
  }
  console.log(`rs-interface: ${taken} of the ${left.length} are answered in an open PR; ${left.length - taken} are free to take`);
}
