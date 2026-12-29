// WHERE THE REPAIR STANDS, read from the pull requests on GitHub (MANY_PLAYERS_FIX_PLAN.md). From the repo root:
//
//   B=broadway-and-wall/docs/many-players/fix/board.mjs
//   node $B               every package, the queue, main's last full check
//   node $B W05           one package, key by key
//   node $B report        what became of each finding, and every Left: line
//   node $B check         the plan against the findings (no network)
//   node $B join 2140     put your pull request in the queue for the recorded games
//   node $B turn 2140     wait until it is first (run it in the background)
//   node $B leave 2140    step out of the queue
//   node $B wait KEY      wait until another worker's finding is fixed on main (in the background)
//
// It reads these lines of a pull request's text:
//   Package: W05
//   Keys: TWO-LETTERS, COUNTER-GONE
//   Closed: DROP-BROKER, gone since #2140: the card says who leads it     (one line for each finding closed with no change)
//   Left: an old letter still names the old suite (signing.rs)            (one line for each thing seen and not cured)
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = "repos/allpro244/CRE-GAME";
const { packages, waits } = JSON.parse(readFileSync(join(HERE, "plan.json"), "utf8")), keysAll = packages.flatMap((p) => p.keys);
const [cmd = "all", arg] = process.argv.slice(2);
const gh = (...a) => execFileSync("gh", ["api", ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
const lines = (body, name) => [...(body ?? "").matchAll(new RegExp(`^${name}:[ \\t]*(.+?)\\s*$`, "gm"))].map((m) => m[1]);
function pulls() {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const some = JSON.parse(gh(`${REPO}/pulls?state=all&sort=created&direction=desc&per_page=100&page=${page}`));
    out.push(...some);
    if (some.length < 100 || some.at(-1).number <= 2129) break;   // the findings landed in 2129: nothing before it is a repair
  }
  return out.filter((p) => p.number > 2129 && (lines(p.body, "Package").length || lines(p.body, "Queue").length))   // a later run's work has no package, but its queue is this one
    .map((p) => ({ n: p.number, open: p.state === "open", merged: !!p.merged_at, sha: p.head.sha, body: p.body, pkg: lines(p.body, "Package")[0]?.slice(0, 3) ?? "",
      keys: lines(p.body, "Keys").flatMap((l) => l.split(/[,\s]+/)).filter(Boolean), closed: lines(p.body, "Closed").map((l) => [l.split(/[,\s]/)[0], l.replace(/^\S+?,?\s+/, "")]), queue: lines(p.body, "Queue")[0] }));
}
const queueOf = (prs) => prs.filter((p) => p.open && p.queue).sort((a, b) => a.queue < b.queue ? -1 : a.queue > b.queue ? 1 : a.n - b.n);
function status(prs) {
  const s = new Map(keysAll.map((k) => [k, { at: "to do" }]));
  for (const p of [...prs].sort((a, b) => a.n - b.n)) {
    for (const k of p.keys) { if (!s.has(k)) s.set(k, { at: "to do" }); if (p.merged) s.set(k, { at: "fixed", n: p.n }); else if (p.open && s.get(k).at === "to do") s.set(k, { at: "open", n: p.n }); }
    for (const [k, why] of p.closed) if (s.has(k) && p.merged) s.set(k, { at: "closed", n: p.n, why });
  }
  return s;
}
const over = (st, k) => /fixed|closed/.test(st.get(k)?.at ?? "");
function checks(sha) {
  const runs = JSON.parse(gh(`${REPO}/commits/${sha}/check-runs?per_page=100`)).check_runs;
  const bad = runs.filter((r) => /failure|timed_out/.test(r.conclusion ?? "")).map((r) => r.name), wait = runs.filter((r) => r.status !== "completed").length;
  // A `changes` job that runs out of time skips the engine's tests and still leaves the pull request mergeable (#2150).
  const ran = runs.some((r) => r.name.startsWith("engine-tests") && r.conclusion === "success");
  return bad.length ? `RED: ${bad.join(", ")}` : wait || !runs.length ? `${wait || "no"} checks running` : ran ? "green" : "engine-tests did not run: re-run the failed jobs before you merge";
}

if (cmd === "check") {
  const found = [...readFileSync(join(HERE, "../FINDINGS_DETAIL.md"), "utf8").matchAll(/^## (\S+)$/gm)].map((m) => m[1]);
  const bad = [...found.filter((k) => keysAll.filter((x) => x === k).length !== 1), ...keysAll.filter((k) => !found.includes(k)), ...Object.entries(waits).flat().filter((k) => !found.includes(k))];
  console.log(bad.length ? `wrong: ${bad.join(" ")}` : `${found.length} findings, each in one of ${packages.length} packages`);
  process.exit(bad.length ? 1 : 0);
}
if (cmd === "join" || cmd === "leave") {
  const body = JSON.parse(gh(`${REPO}/pulls/${arg}`)).body ?? "", rest = body.replace(/^Queue:.*\r?\n?/gm, "");
  if (cmd === "join" && /^Queue:/m.test(body)) { console.log("already in the queue"); process.exit(0); }
  gh("-X", "PATCH", `${REPO}/pulls/${arg}`, "-f", `body=${cmd === "join" ? `Queue: ${new Date().toISOString()}\n${rest}` : rest}`);
  console.log(cmd === "join" ? "in the queue" : "out of the queue"); process.exit(0);
}
if (cmd === "wait" && !keysAll.includes(arg)) { console.error(`no finding ${arg}`); process.exit(2); }
if (cmd === "turn" || cmd === "wait") {
  for (;;) {
    let all; try { all = pulls(); } catch { all = null; }   // GitHub not answering is neither a turn nor an end
    if (all && cmd === "wait" && over(status(all), arg)) { console.log(`${arg} is on main: merge main in`); process.exit(0); }
    if (all && cmd === "turn") {
      const q = queueOf(all), i = q.findIndex((p) => p.n === Number(arg));
      if (i < 0) { console.log(`#${arg} is not in the queue: join first`); process.exit(1); }
      if (!i) { console.log(`#${arg} has the turn: merge main in, record, push, wait for green, merge`); process.exit(0); }
    }
    await new Promise((r) => setTimeout(r, 60000));
  }
}

const prs = pulls(), st = status(prs), at = (w) => [...st].filter(([, x]) => x.at === w);
if (cmd === "report") {
  const left = prs.filter((p) => p.merged).sort((a, b) => a.n - b.n).flatMap((p) => lines(p.body, "Left").map((l) => `- [ ] ${l} (#${p.n})`));
  console.log(`Fixed, ${at("fixed").length}: ${at("fixed").map(([k, x]) => `${k} #${x.n}`).join(", ") || "none"}\n\nClosed with no change, ${at("closed").length}:\n${at("closed").map(([k, x]) => `- ${k}: ${x.why} (#${x.n})`).join("\n") || "- none"}\n\nNot finished: ${[...at("open"), ...at("to do")].map(([k]) => k).join(", ") || "none"}\n\nLeft for TODO.md:\n${left.join("\n") || "- none"}`);
  process.exit(0);
}
const one = packages.find((p) => p.id === cmd);
if (one) { for (const k of one.keys) { const x = st.get(k); console.log(`${k}: ${x.at}${x.n ? ` #${x.n}` : ""}${x.why ? `, ${x.why}` : ""}${waits[k] && !over(st, waits[k]) ? `, waits for ${waits[k]}` : ""}`); } process.exit(0); }
if (cmd !== "all") { console.error(`no such command: ${cmd}`); process.exit(2); }
for (const p of packages) {
  const end = p.keys.filter((k) => over(st, k)).length, open = prs.filter((x) => x.open && x.pkg === p.id).map((x) => `#${x.n} ${checks(x.sha)}`);
  console.log(`${p.id} ${p.name.padEnd(40)} ${String(end).padStart(2)}/${String(p.keys.length).padEnd(3)} ${end === p.keys.length ? "done" : open.join("; ") || "no pull request open"}${p.after ? `  (starts after ${p.after})` : ""}`);
}
const q = queueOf(prs);
console.log(`\nqueue: ${q.length ? q.map((p, i) => `#${p.n} ${p.pkg}${i ? "" : ` has the turn, joined ${Math.round((Date.now() - Date.parse(p.queue)) / 60000)} min ago`}`).join(", ") : "empty"}`);
const run = JSON.parse(gh(`${REPO}/actions/workflows/check.yml/runs?branch=main&event=push&status=completed&per_page=10`)).workflow_runs.find((r) => r.conclusion !== "cancelled");
if (run) { const red = JSON.parse(gh(`${REPO}/actions/runs/${run.id}/jobs?per_page=100`)).jobs.filter((j) => j.conclusion === "failure").map((j) => j.name); console.log(`main's last full check, on ${run.head_sha.slice(0, 7)}: ${red.length ? `RED: ${red.join(", ")}` : "green"}`); }
console.log(`${st.size} findings: ${at("fixed").length} fixed, ${at("closed").length} closed, ${at("open").length} in open pull requests, ${at("to do").length} to do`);
