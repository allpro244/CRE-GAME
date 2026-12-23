/**
 * HOW MUCH WORK A MONTH IS, counted, not timed: the machine instructions one month of a fixed saved game takes on one
 * core (valgrind's callgrind), against the number recorded in engine-rs/regress/work.json. The same build counts the same
 * on any machine, within a fraction of a percent, so a change that makes months slower shows on its own pull request.
 *
 *   node tools/month-work.mjs            compare; fails where a month takes over 3% more work than recorded
 *   node tools/month-work.mjs --record "why"   write today's count down, with what made it move
 *
 * Over the limit: look for the work first (the functions listed are where it went). Where the feature is worth it, record
 * the new number with its reason, in the same pull request. A speedup records its lower number the same way.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";

const ENGINE = resolve(dirname(fileURLToPath(import.meta.url)), "../engine-rs"), REGRESS = join(ENGINE, "regress"), BOOK = join(REGRESS, "work.json");
const LIMIT = 0.03, TOP = 12;
const why = process.argv[2] === "--record" ? process.argv[3] : null;
if (process.argv[2] === "--record" && !why) { console.error('--record "what made it move"'); process.exit(2); }
const book = JSON.parse(readFileSync(BOOK, "utf8"));

if (spawnSync("valgrind", ["--version"]).status !== 0) { console.error("needs valgrind (apt-get install valgrind)"); process.exit(2); }
// names kept for the count, and the engine compiled as one lot whatever else is: the same code every time
const env = { ...process.env, CARGO_PROFILE_RELEASE_DEBUG: "line-tables-only", CARGO_PROFILE_RELEASE_STRIP: "false", CARGO_PROFILE_RELEASE_LTO: "off", CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "16" };
const target = resolve(ENGINE, process.env.CARGO_TARGET_DIR ?? "target", "work");
execFileSync("cargo", ["build", "--release", "--locked", "--features", "typed-state", "--bin", "month-bench", "--target-dir", target], { cwd: ENGINE, env, stdio: "inherit" });

const dir = mkdtempSync(join(tmpdir(), "month-work-"));
let over = false;
try {
  for (const [game, was] of Object.entries(book)) {
    const town = JSON.parse(readFileSync(join(REGRESS, "expected.json"), "utf8"))[game];
    const put = (from, to) => writeFileSync(join(dir, to), gunzipSync(readFileSync(join(REGRESS, from))));
    put(town.parcels, "parcels.json"); put(town.adjacency, "adjacency.json"); put(`${game}.state.json.gz`, "state.json");
    // the month alone: not reading the save, nor writing it out
    const out = join(dir, "callgrind.out");
    const run = spawnSync("valgrind", ["--tool=callgrind", "--toggle-collect=*month::run_step", `--callgrind-out-file=${out}`, join(target, "release/month-bench"), "play", dir, join(dir, "state.json"), "1"],
      { env: { ...env, BW_LANES: "1" }, encoding: "utf8", maxBuffer: 1 << 26 });
    const count = Number(/Collected : (\d+)/.exec(run.stderr)?.[1]);
    if (run.status !== 0 || !(count > 1e7)) { console.error(run.stdout, run.stderr); throw Error(`${game}: no count`); }
    const more = count / was.instructions - 1, by = functions(readFileSync(out, "utf8"));
    console.log(`${game}: ${(count / 1e6).toFixed(0)} million instructions a month, ${(was.instructions / 1e6).toFixed(0)} recorded (${more >= 0 ? "+" : ""}${(100 * more).toFixed(1)}%)`);
    if (why) {
      book[game] = { instructions: count, why, top: Object.fromEntries(by.slice(0, 40).map(([k, n]) => [k, Math.round(n / 1e5) / 10])) };
      continue;
    }
    if (more <= LIMIT) continue;
    over = true;
    console.log("  where it went, millions more in the function itself:");
    const least = Math.min(...Object.values(was.top));   // (one too small to be written down had at most this)
    for (const [k, n] of by.map(([k, n]) => [k, n / 1e6 - (was.top[k] ?? least)]).sort((a, b) => b[1] - a[1]).slice(0, TOP)) console.log(`    ${n.toFixed(1).padStart(8)}  ${k}`);
  }
} finally { rmSync(dir, { recursive: true, force: true }); }
if (why) writeFileSync(BOOK, JSON.stringify(book, null, 1) + "\n");
if (over) {
  console.log(`A month takes over ${100 * LIMIT}% more work than recorded. Look for what repeats first; where it is worth it, record it: node tools/month-work.mjs --record "why"`);
  process.exit(1);
}

/** callgrind's own count for each function (not what it calls), most first. */
function functions(text) {
  const names = new Map(), sum = new Map();
  let fn = "", called = false;
  for (const line of text.split("\n")) {
    const named = /^(c?fn)=\((\d+)\)(?: (.*))?$/.exec(line);
    if (named) {
      if (named[3]) names.set(named[2], named[3].replace(/::h[0-9a-f]{16}$/, "").replace(/'\d+$/, ""));
      if (named[1] === "fn") fn = names.get(named[2]);
    } else if (line.startsWith("calls=")) called = true;   // (the next line is the cost of the call)
    else if (/^[+\-*\d]/.test(line)) {
      if (!called) sum.set(fn, (sum.get(fn) ?? 0) + Number(line.split(" ")[1] ?? 0));
      called = false;
    }
  }
  return [...sum].sort((a, b) => b[1] - a[1]);
}
