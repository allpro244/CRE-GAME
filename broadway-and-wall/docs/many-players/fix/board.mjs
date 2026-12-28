// WHERE THE REPAIR STANDS, read from the pull requests on GitHub, and the queue for the two files only one pull request
// at a time can change. MANY_PLAYERS_FIX_PLAN.md says how both are used. From the repo root:
//
//   node broadway-and-wall/docs/many-players/fix/board.mjs              every package, the queue, main's last checks
//   node broadway-and-wall/docs/many-players/fix/board.mjs W05          one package, key by key
//   node broadway-and-wall/docs/many-players/fix/board.mjs todo         the keys nobody has finished
//   node broadway-and-wall/docs/many-players/fix/board.mjs report       what became of each finding, and every Left: line
//   node broadway-and-wall/docs/many-players/fix/board.mjs check        the plan against itself (no network)
//   node broadway-and-wall/docs/many-players/fix/board.mjs join 2140    put your pull request in the queue
//   node broadway-and-wall/docs/many-players/fix/board.mjs turn 2140    wait until it is first; run it in the background
//   node broadway-and-wall/docs/many-players/fix/board.mjs leave 2140   step out of the queue
//   node broadway-and-wall/docs/many-players/fix/board.mjs wait W04.1   wait until that planned pull request is on main; in the background
//
// It reads these lines of a pull request's text:
//   Package: W05
//   Keys: TWO-LETTERS, COUNTER-GONE
//   Closed: DROP-BROKER, not a fault any more: the page already says it     (one line for each finding closed with no change)
//   Left: a letter older than a year still names the old suite              (one line for each thing seen and not cured)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)), REPO = "repos/allpro244/CRE-GAME";
const plan = JSON.parse(readFileSync(join(HERE, "plan.json"), "utf8")).packages;
const ofKey = new Map(plan.flatMap((p) => p.prs.flatMap((r) => r.keys.map((k) => [k, p.id]))));
const [cmd = "all", arg] = process.argv.slice(2);
const gh = (...a) => execFileSync("gh", ["api", ...a], { encoding: "utf8", maxBuffer: 1 << 28 });
const lines = (body, name) => [...(body ?? "").matchAll(new RegExp(`^${name}:[ \\t]*(.+?)\\s*$`, "gm"))].map((m) => m[1]);

function pulls() {
  const out = [];
  for (let page = 1; page <= 10; page++) {
    const some = JSON.parse(gh(`${REPO}/pulls?state=all&sort=created&direction=desc&per_page=100&page=${page}`));
    out.push(...some);
    if (some.length < 100 || some.at(-1).number <= 2129) break;   // the findings landed in 2129: nothing before it can be a repair
  }
  return out.filter((p) => p.number > 2129 && lines(p.body, "Package").length)
    .map((p) => ({ n: p.number, open: p.state === "open", merged: !!p.merged_at, title: p.title, sha: p.head.sha, body: p.body,
      pkg: lines(p.body, "Package")[0].slice(0, 3), keys: lines(p.body, "Keys").flatMap((l) => l.split(/[,\s]+/)).filter(Boolean),
      closed: lines(p.body, "Closed").map((l) => [l.split(/[,\s]/)[0], l.replace(/^\S+?,?\s+/, "")]), queue: lines(p.body, "Queue")[0] }));
}
const queueOf = (prs) => prs.filter((p) => p.open && p.queue).sort((a, b) => a.queue < b.queue ? -1 : a.queue > b.queue ? 1 : a.n - b.n);
function status(prs) {
  const s = new Map([...ofKey.keys()].map((k) => [k, { at: "to do" }]));
  for (const p of [...prs].sort((a, b) => a.n - b.n)) {
    for (const k of p.keys) if (s.has(k)) { if (p.merged) s.set(k, { at: "fixed", n: p.n }); else if (p.open && s.get(k).at === "to do") s.set(k, { at: "open", n: p.n }); }
    for (const [k, why] of p.closed) if (s.has(k) && p.merged) s.set(k, { at: "closed", n: p.n, why });
  }
  return s;
}
function checks(sha) {
  const runs = JSON.parse(gh(`${REPO}/commits/${sha}/check-runs?per_page=100`)).check_runs;
  const bad = runs.filter((r) => /failure|timed_out/.test(r.conclusion ?? "")).map((r) => r.name), wait = runs.filter((r) => r.status !== "completed").length;
  return bad.length ? `RED: ${bad.join(", ")}` : wait || !runs.length ? `${wait || "no"} checks running` : "green";
}
const minutes = (t) => Math.round((Date.now() - Date.parse(t)) / 60000);

if (cmd === "check") {
  const found = [...readFileSync(join(HERE, "../FINDINGS_DETAIL.md"), "utf8").matchAll(/^## (\S+)$/gm)].map((m) => m[1]);
  const all = plan.flatMap((p) => p.prs.flatMap((r) => r.keys)), bad = [];
  for (const k of found) { const n = all.filter((x) => x === k).length; if (n !== 1) bad.push(`${k} is in ${n} pull requests`); }
  for (const k of all) if (!found.includes(k) && !/^GOAL-/.test(k)) bad.push(`${k} is not a finding`);
  const ids = new Set(plan.map((p) => p.id)), waits = new Map(plan.flatMap((p) => p.prs.map((r, i) => [`${p.id}.${i + 1}`, [...(r.after ?? []), ...(i ? [`${p.id}.${i}`] : [])]])));
  for (const [id, w] of waits) for (const x of w) if (!waits.has(x)) bad.push(`${id} waits for ${x}, which is not there`);
  const seen = new Map(), walk = (id, path) => { if (path.includes(id)) { bad.push(`a circle: ${[...path, id].join(" > ")}`); return; } if (seen.has(id)) return; for (const x of waits.get(id) ?? []) walk(x, [...path, id]); seen.set(id, 1); };
  for (const id of waits.keys()) walk(id, []);
  for (const p of plan) {
    const f = join(HERE, `${p.id}.md`);
    if (!existsSync(f)) { bad.push(`${p.id}.md is missing`); continue; }
    const text = readFileSync(f, "utf8");
    for (const r of p.prs) for (const k of r.keys) if (!new RegExp(`^### ${k}\\b`, "m").test(text)) bad.push(`${p.id}.md says nothing of ${k}`);
  }
  console.log(bad.length ? bad.join("\n") : `${found.length} findings, each in one pull request; ${ids.size} packages, ${waits.size} pull requests, no circles`);
  process.exit(bad.length ? 1 : 0);
}
if (cmd === "join" || cmd === "leave") {
  const body = JSON.parse(gh(`${REPO}/pulls/${arg}`)).body ?? "", rest = body.replace(/^Queue:.*\r?\n?/gm, "");
  if (cmd === "join" && /^Queue:/m.test(body)) { console.log("already in the queue"); process.exit(0); }
  gh("-X", "PATCH", `${REPO}/pulls/${arg}`, "-f", `body=${cmd === "join" ? `Queue: ${new Date().toISOString()}\n${rest}` : rest}`);
  console.log(cmd === "join" ? "in the queue" : "out of the queue"); process.exit(0);
}
const planned = new Map(plan.flatMap((p) => p.prs.map((r, i) => [`${p.id}.${i + 1}`, r])));
const finished = (st, id) => planned.get(id).keys.every((k) => /fixed|closed/.test(st.get(k).at));
if (cmd === "wait" && !planned.has(arg)) { console.error(`no planned pull request ${arg}`); process.exit(2); }
if (cmd === "turn" || cmd === "wait") {
  for (;;) {
    let all; try { all = pulls(); } catch { all = null; }   // GitHub not answering is neither a turn nor an end
    if (all && cmd === "wait" && finished(status(all), arg)) { console.log(`${arg} is on main: merge main in`); process.exit(0); }
    if (all && cmd === "turn") {
      const q = queueOf(all), i = q.findIndex((p) => p.n === Number(arg));
      if (i < 0) { console.log(`#${arg} is not in the queue: join first`); process.exit(1); }
      if (!i) { console.log(`#${arg} has the turn: merge main in, record, push, wait for green, merge`); process.exit(0); }
    }
    await new Promise((r) => setTimeout(r, 60000));
  }
}

const prs = pulls(), st = status(prs), count = (at) => [...st.values()].filter((x) => x.at === at).length;
if (cmd === "todo") { for (const p of plan) { const l = p.prs.flatMap((r) => r.keys).filter((k) => !/fixed|closed/.test(st.get(k).at)); if (l.length) console.log(`${p.id} ${l.join(" ")}`); } process.exit(0); }
if (cmd === "report") {
  const at = (w) => [...st].filter(([, x]) => x.at === w), left = prs.filter((p) => p.merged).sort((a, b) => a.n - b.n).flatMap((p) => lines(p.body, "Left").map((l) => `- [ ] ${l} (#${p.n})`));
  console.log(`Fixed, ${at("fixed").length}: ${at("fixed").map(([k, x]) => `${k} #${x.n}`).join(", ") || "none"}\n\nClosed with no change, ${at("closed").length}:\n${at("closed").map(([k, x]) => `- ${k}: ${x.why} (#${x.n})`).join("\n") || "- none"}\n\nNot finished: ${[...at("open"), ...at("to do")].map(([k]) => k).join(", ") || "none"}\n\nLeft for TODO.md:\n${left.join("\n") || "- none"}`);
  process.exit(0);
}
const one = plan.find((p) => p.id === cmd);
if (one) {
  for (const [i, r] of one.prs.entries()) { console.log(`${one.id}.${i + 1} ${r.title} (${r.lane}${r.after?.length ? `, after ${r.after.map((a) => `${a}${finished(st, a) ? ", which is in" : ", not in yet"}`).join("; ")}` : ""})`); for (const k of r.keys) { const x = st.get(k); console.log(`   ${k}: ${x.at}${x.n ? ` #${x.n}` : ""}${x.why ? `, ${x.why}` : ""}`); } }
  process.exit(0);
}
if (cmd !== "all") { console.error(`no such command: ${cmd}`); process.exit(2); }
for (const p of plan) {
  const keys = p.prs.flatMap((r) => r.keys), end = keys.filter((k) => /fixed|closed/.test(st.get(k).at)).length;
  const open = prs.filter((x) => x.open && x.pkg === p.id).map((x) => `#${x.n} ${checks(x.sha)}`);
  const next = p.prs.map((_, i) => `${p.id}.${i + 1}`).find((id) => !finished(st, id)), waits = next ? (planned.get(next).after ?? []).filter((a) => !finished(st, a)) : [];
  console.log(`${p.id} ${p.name.padEnd(40)} ${String(end).padStart(2)}/${String(keys.length).padEnd(3)} ${end === keys.length ? "done" : open.length ? open.join("; ") : `none open, next ${next}${waits.length ? `, waits for ${waits.join(" ")}` : ""}`}`);
}
const q = queueOf(prs);
console.log(`\nqueue: ${q.length ? q.map((p, i) => `#${p.n} ${p.pkg}${i ? "" : ` has the turn, joined ${minutes(p.queue)} min ago`}`).join(", ") : "empty"}`);
const run = JSON.parse(gh(`${REPO}/actions/workflows/check.yml/runs?branch=main&event=push&status=completed&per_page=10`)).workflow_runs.find((r) => r.conclusion !== "cancelled");
if (run) { const red = JSON.parse(gh(`${REPO}/actions/runs/${run.id}/jobs?per_page=100`)).jobs.filter((j) => j.conclusion === "failure").map((j) => j.name); console.log(`main's last full check, on ${run.head_sha.slice(0, 7)}: ${red.length ? `RED: ${red.join(", ")}` : "green"}`); }
console.log(`${st.size} keys: ${count("fixed")} fixed, ${count("closed")} closed, ${count("open")} in open pull requests, ${count("to do")} to do`);
