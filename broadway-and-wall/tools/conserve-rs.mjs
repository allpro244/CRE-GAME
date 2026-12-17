#!/usr/bin/env node
// THE MONEY CHECK ON RUST (TS_RETIRE_PLAN.md step 3). Runs `pnpm conserve` twice on the same seeds: the TypeScript
// engine, and the game on Rust (RS_TYPED + RS_IFACE: the month held in Rust, the bot's calls answered by Rust). Both
// must reconcile every dollar, and each seed's end state must match (HASH=save: keys sorted, -0 as 0, as a save
// writes it). Exit 1 on any difference.
//
//   node tools/conserve-rs.mjs                 builds the typed Rust engine into a temp dir (~3 min cold), 3 seeds x 20 years
//   RS_TYPED=<dir> HZ=60 SEEDS=550991 node tools/conserve-rs.mjs   reuse a build, a shorter run
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let typed = process.env.RS_TYPED;
if (!typed) {
  typed = mkdtempSync(join(tmpdir(), "bw-typed-"));
  execFileSync("node", ["tools/engine-rs.mjs", "--typed-state", typed], { cwd: ROOT, stdio: "inherit" });
}
const run = (label, extra) => new Promise((res) => {
  const p = spawn("node", ["test/conserve.mjs"], { cwd: ROOT, env: { ...process.env, RS_TYPED: "", ...extra, HASH: "save" } });
  let out = "";
  p.stdout.on("data", (d) => { out += d; });
  p.stderr.on("data", (d) => { out += d; });
  p.on("close", (code) => {
    const hashes = Object.fromEntries([...out.matchAll(/^HASH conserve seed (\d+) (\w+)/gm)].map((m) => [m[1], m[2]]));
    console.log(`${label}: conserve ${code === 0 ? "passed" : `FAILED (exit ${code})`}`);
    if (code !== 0) console.log(out.split("\n").slice(-25).join("\n"));
    res({ code, hashes });
  });
});
const env = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
const [ts, rs] = await Promise.all([run("TypeScript", env({})), run("Rust", { RS_TYPED: typed, RS_IFACE: "1" })]);
let bad = ts.code !== 0 || rs.code !== 0;
const seeds = Object.keys(ts.hashes);
if (!seeds.length) { console.log("no end-state hashes printed"); bad = true; }
for (const s of seeds) {
  const same = ts.hashes[s] === rs.hashes[s];
  if (!same) bad = true;
  console.log(`seed ${s}: TypeScript ${ts.hashes[s]}  Rust ${rs.hashes[s] ?? "none"}  ${same ? "same game" : "DIFFERENT"}`);
}
process.exit(bad ? 1 : 0);
