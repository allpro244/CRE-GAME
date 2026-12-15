// THE RUNNER'S TABLE IS THE MONTH'S ORDER (RUST_PORT_PLAN.md phase 4, the phase-4 runner).
//
// engine-rs month/runner.rs MONTH lists sim.ts tickMonthSteps in order: each viaRs step as a Rust entry, each viaTs
// as a TypeScript entry of the same name, and each stretch between monthMark(s, "ts") and monthMark(s, "rs") (and
// the month's set-up before its first step) as one TypeScript entry. A PR that moves a step into Rust flips its
// entry in the same PR; this fails, naming the step, when the two have drifted. Text only: no build (~0.1 s).
//
//   node tools/runner-table.mjs --check
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const sim = readFileSync(join(ROOT, "src/engine/sim.ts"), "utf8");
const rs = readFileSync(join(ROOT, "engine-rs/src/month/runner.rs"), "utf8");

// the month, as sim.ts runs it: "rs X", "ts X" (a viaTs), or "ts *" (a marked stretch, or the set-up)
const start = sim.indexOf("function* tickMonthSteps(");
if (start < 0) { console.error("runner-table: no tickMonthSteps in sim.ts"); process.exit(2); }
const body = sim.slice(start, sim.indexOf("\n}\n", start));
const want = [{ k: "ts", n: "*" }];
let region = "setup"; // "setup" (ended by the first step), "mark" (ended by monthMark rs), or null
for (const m of body.matchAll(/via(Rs|Ts)\("([A-Za-z]+)"|monthMark\(s, "(ts|rs)"\)/g)) {
  if (m[3]) {
    if (m[3] === "ts" && region === null) { region = "mark"; want.push({ k: "ts", n: "*" }); }
    else if (m[3] === "rs" && region) region = null;
    continue;
  }
  if (region === "mark") continue;          // a step inside a TypeScript stretch is part of it
  region = null;
  want.push({ k: m[1] === "Rs" ? "rs" : "ts", n: m[2] });
}
// the month's last mark opens no stretch: nothing runs after it
if (want.at(-1).n === "*") want.pop();

// ...and as the table has it
const tbl = rs.slice(rs.indexOf("pub const MONTH"), rs.indexOf("];", rs.indexOf("pub const MONTH")));
const have = [...tbl.matchAll(/\b(rs|rs_if|ts)\("([A-Za-z]+)"/g)].map((m) => ({ k: m[1] === "ts" ? "ts" : "rs", n: m[2] }));

let bad = "";
const L = Math.max(want.length, have.length);
for (let i = 0; i < L && !bad; i++) {
  const w = want[i], h = have[i];
  if (!w) bad = `the table has ${h.k} ${h.n} at entry ${i} after the month's last step`;
  else if (!h) bad = `the month runs ${w.k === "rs" ? "viaRs" : "TypeScript"} ${w.n === "*" ? "(a marked stretch)" : w.n} after the table's last entry`;
  else if (w.n === "*" ? h.k !== "ts" : w.k !== h.k || w.n !== h.n) {
    const says = w.n === "*" ? "a marked TypeScript stretch" : `${w.k === "rs" ? "viaRs" : "viaTs"} ${w.n}`;
    bad = `entry ${i}: sim.ts has ${says}, runner.rs MONTH has ${h.k}("${h.n}")`
      + (w.n === h.n ? ` — flip it to ${w.k}("${w.n}") in the PR that moved it` : "");
  }
}
if (bad) { console.error(`runner-table: engine-rs/src/month/runner.rs MONTH is not sim.ts tickMonthSteps: ${bad}`); process.exit(1); }
console.log(`runner-table: runner.rs MONTH is sim.ts's month (${have.length} entries, ${have.filter((e) => e.k === "ts").length} still TypeScript)`);
