// RE-RECORD RUST'S REGRESSION GAMES (engine-rs/regress/expected.json) after a change that is MEANT to move them.
//
//   node tools/regress-record.mjs "<PR>: <the rule it changed>"
//
// A red `cargo test --test regress` is a bug until somebody can name the change that moved the saved months. Find that
// change first (play the saves at the commits in between); a speed change, a refactor or a UI change never moves
// them. The reason is kept beside each hash it explains, so the next reader sees why the number is what it is.
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

const why = process.argv[2]?.trim();
if (!why || !/#\d+/.test(why)) { console.error('regress-record: name the pull request that moved the saved months and the rule it changed, e.g. "#1680: in-place leases valued"'); process.exit(2); }
const crate = join(dirname(fileURLToPath(import.meta.url)), "..", "engine-rs"), file = join(crate, "regress", "expected.json");
const games = JSON.parse(readFileSync(file, "utf8")), dir = mkdtempSync(join(tmpdir(), "regress-"));
// FNV-1a 64 of the text's bytes, as engine-rs/tests/regress.rs computes it
const fnv = (bytes) => { let h = 0xcbf29ce484222325n; for (const b of bytes) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn; return h.toString(16).padStart(16, "0"); };
try {
  const run = spawnSync("cargo", ["test", "--profile", "typed", "--locked", "--features", "typed-state", "--test", "regress", "--", "--nocapture"],
    // (one panic setting for the crate and its tests: with two, cargo writes both copies to one file and the link fails
    // whenever the wrong one lands last, cargo issue 6313. It changes no number.)
    {cwd: crate, env: {...process.env, BW_REPLAY_DIR: dir, CARGO_PROFILE_TYPED_PANIC: "unwind"}, encoding: "utf8", maxBuffer: 1 << 28});
  const said = run.stdout + run.stderr;
  // the test may fail only on the hashes; anything else (a build error, a month that stops) is not a recording
  if (run.status !== 0 && !said.includes("a saved month plays differently:")) { console.error(said.slice(-3000)); process.exit(1); }
  let moved = 0;
  for (const [name, was] of Object.entries(games)) {
    const bytes = readFileSync(join(dir, `${name}.json`)), end = JSON.parse(bytes), hash = fnv(bytes);
    if (hash === was.fnv) { console.log(`${name}: unchanged`); continue; }
    moved++;
    console.log(`${name}: ${was.fnv} -> ${hash}, month ${was.month} -> ${end.month}, cash ${was.cash} -> ${end.cash}`);
    games[name] = {...was, fnv: hash, month: end.month, cash: end.cash, why};
  }
  if (moved) writeFileSync(file, JSON.stringify(games, null, 1) + "\n");
  console.log(moved ? `recorded ${moved} of ${Object.keys(games).length}: ${why}` : "nothing moved, nothing recorded");
} finally { rmSync(dir, {recursive: true, force: true}); }
