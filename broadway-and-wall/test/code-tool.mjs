/**
 * tools/code.mjs answers from text, so it is only worth trusting while its answers match the text. Checked against
 * `git grep` and the files themselves. A few seconds.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const run = (...a) => execFileSync("node", ["broadway-and-wall/tools/code.mjs", ...a], { cwd: root, encoding: "utf8", maxBuffer: 1 << 24 });

// Every engine file that calls the ledger is in the answer.
{
  const said = run("log_books"), src = "broadway-and-wall/engine-rs/src";
  const callers = execFileSync("git", ["grep", "-lE", "^[^/]*[^_a-z]log_books\\(", "--", src], { cwd: root, encoding: "utf8" }).trim().split("\n");
  assert.ok(callers.length > 10, "the ledger is called from many files");
  assert.deepEqual(callers.filter((f) => !said.includes(f.split("/").at(-1))), [], "log_books: callers left out");
}
// A definition's printed range opens on its name and closes its block.
for (const n of ["reach_of", "renewal_intent", "_plan_trees"]) {
  const m = /^\S+ \S+ {2}(\S+):(\d+)-(\d+)/.exec(run(n));
  assert.ok(m, `${n}: found with a range`);
  const lines = readFileSync(root + m[1], "utf8").split("\n");
  assert.ok(lines[m[2] - 1].includes(n), `${n}: starts on its own line`);
  if (m[1].endsWith(".rs")) assert.equal(lines[m[3] - 1].trimEnd(), "}", `${n}: ends on its brace`);
}
// Either spelling finds the same function; a subject finds its function; a name nobody has says so and offers others.
assert.equal(run("reachOf").split("\n")[0], run("reach_of").split("\n")[0]);
assert.match(run("find", "renew", "a", "lease"), /renewal_intent/);
assert.match(run("find", "street", "trees"), /_plan_trees/);
assert.match(run("impact", "reach_of"), /stay_odds/);
assert.match(run("map", "streets.gd"), /_plan_trees/);
assert.match(run("renewal_intention_zz"), /Closest:/);
// Your work against main, in a small repository of its own: the change, its callers, and a name left behind.
{
  const dir = mkdtempSync(join(tmpdir(), "code-tool-")), src = join(dir, "broadway-and-wall/engine-rs/src"), tool = join(dir, "broadway-and-wall/tools");
  const git = (...a) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", ...a], { cwd: dir, encoding: "utf8" });
  try {
    mkdirSync(src, { recursive: true }); mkdirSync(tool, { recursive: true });
    cpSync(`${root}broadway-and-wall/tools/code.mjs`, join(tool, "code.mjs"));
    writeFileSync(join(src, "rent.rs"), "pub fn rent_of(a: f64) -> f64 {\n    a * 2.0\n}\n\npub fn old_rent(a: f64) -> f64 {\n    a\n}\n");
    writeFileSync(join(src, "books.rs"), "use crate::rent::{old_rent, rent_of};\n\npub fn collect() -> f64 {\n    rent_of(1.0)\n        + old_rent(1.0)\n}\n");
    git("init", "-q"); git("add", "-A"); git("commit", "-qm", "a");
    writeFileSync(join(src, "rent.rs"), "pub fn rent_of(a: f64) -> f64 {\n    a * 3.0\n}\n");
    const said = execFileSync("node", [join(tool, "code.mjs"), "changed", "HEAD"], { cwd: dir, encoding: "utf8" });
    assert.match(said, /fn rent_of:1, 1 line\. Used by: books\.rs collect:4/);
    assert.match(said, /removed old_rent, STILL NAMED at engine-rs\/src\/books\.rs:5/);
    assert.match(said, /cargo test/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
console.log("code-tool: ok");
