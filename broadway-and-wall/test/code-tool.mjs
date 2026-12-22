/**
 * tools/code.mjs answers from text, so it is only worth trusting while its answers match the text. Checked against
 * `git grep` and the files themselves. A few seconds.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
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
console.log("code-tool: ok");
