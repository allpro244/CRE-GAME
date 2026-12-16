// THE RUNNER'S TABLE IS THE MONTH'S ORDER (RUST_PORT_PLAN.md phase 4, the phase-4 runner).
//
// engine-rs month/runner.rs MONTH lists sim.ts tickMonthSteps in order: each viaRs step as a Rust entry, each viaTs
// as a TypeScript entry of the same name, and each stretch between monthMark(s, "ts") and monthMark(s, "rs") (and
// the month's set-up before its first step, unless the month opens with monthMark(s, "rs")) as one TypeScript
// entry; advanceMonth's steps after its own monthMark(s, "rs") come first (the prologue, When::Prologue). A PR that moves a step into Rust flips its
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
const want = [];
// advanceMonth's prologue (a Month click's first entries, runner.rs When::Prologue): its steps after its monthMark rs
const pro = sim.indexOf("export function advanceMonth(");
if (pro >= 0) {
  const pbody = sim.slice(pro, sim.indexOf("\n}\n", pro));
  const at = pbody.indexOf('monthMark(s, "rs")');
  if (at >= 0) for (const m of pbody.slice(at).matchAll(/via(Rs|Ts)\("([A-Za-z]+)"/g)) want.push({ k: m[1] === "Rs" ? "rs" : "ts", n: m[2] });
}
// the month's set-up, before its first step, is a TypeScript stretch when it runs anything: a statement before the
// first step or mark other than the game-over return and a local read (the line drawn, the month this is)
const TOK = /via(Rs|Ts)\("([A-Za-z]+)"|monthMark\(s, "(ts|rs)"\)/;
const lead = body.slice(body.indexOf("{", body.indexOf(")")) + 1, body.search(TOK)).replace(/\/\/[^\n]*/g, "");
const runs = lead.split(";").map((x) => x.trim()).filter((x) => x && !/^if \(s\.gameOver\) return$/.test(x) && !/^const \w+ = /.test(x));
// "setup" (a TypeScript set-up, ended by the first step or mark), "bare" (none), "mark" (ended by monthMark rs), or null
let region = runs.length ? "setup" : "bare";
for (const m of body.matchAll(/via(Rs|Ts)\("([A-Za-z]+)"|monthMark\(s, "(ts|rs)"\)/g)) {
  if (m[3]) {
    if (m[3] === "ts" && (region === null || region === "bare")) { region = "mark"; want.push({ k: "ts", n: "*" }); }
    else if (m[3] === "rs" && region === "setup") { want.push({ k: "ts", n: "*" }); region = null; }
    else if (m[3] === "rs" && region) region = null;
    continue;
  }
  if (region === "setup") want.push({ k: "ts", n: "*" });
  if (region === "bare") region = null;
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
