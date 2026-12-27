// A SAVE IS NEVER LOST TO THE GAME BEING KILLED WHILE IT SAVES (src/state/saves.ts). In a real browser on a profile of its
// own: a campaign is saved, another is saved over it, and every process of the browser is killed in the middle of that;
// what the next start finds in the slot is one of the two, whole. At several points of the write, and after it.
//
//   node test/save-kill.mjs          # ~20 s; BW_CHROME=<path> to pick a browser
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { build } from "esbuild";

const pw = "/opt/pw-browsers";
const chrome = process.env.BW_CHROME ?? ["/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ...(existsSync(pw) ? readdirSync(pw).filter((d) => /^chromium-\d+$/.test(d)).flatMap((d) => [join(pw, d, "chrome-linux64", "chrome"), join(pw, d, "chrome-linux", "chrome")]) : [])].find((p) => existsSync(p));
if (!chrome) { console.log("save-kill: no Chrome found; set BW_CHROME"); process.exit(2); }
const code = (await build({ entryPoints: ["src/state/saves.ts"], bundle: true, format: "iife", globalName: "saves", write: false, logLevel: "error", alias: { "@": "./src" } })).outputFiles[0].text;
const fixture = (m) => gunzipSync(readFileSync(`engine-rs/regress/conserve-550991-${m}.state.json.gz`));
const page = `<script src="/saves.js"></script><script>
  const say = (what, body) => fetch("/said?" + what, { method: "POST", body: body ?? "" });
  (async () => {
    const [step, at] = location.hash.slice(1).split(",");
    const game = async (m) => (await fetch("/" + m)).json();
    if (step === "first") { await saves.saveGame("auto", await game("m012")); return say("done"); }
    if (step === "over") {
      const next = await game("m120"), put = IDBObjectStore.prototype.put;
      let n = 0;
      // (the harness kills the browser when it hears of this piece: the write is held up here, so it is in the middle of it)
      IDBObjectStore.prototype.put = function (...a) { const r = put.apply(this, a); if (n++ === Number(at)) { const x = new XMLHttpRequest(); x.open("POST", "/said?kill", false); x.send(); } return r; };
      await saves.saveGame("auto", next);
      return say(Number(at) >= n ? "written" : "late");
    }
    const list = await saves.listSaves(), read = await saves.loadSave("auto"), all = await saves.peekSave("auto");
    await say("read", JSON.stringify({ list, peek: !!all, state: read?.state }));
  })().catch((e) => say("failed", String(e?.stack ?? e)));
</script>`;
let hear = () => {};
const server = createServer((q, r) => {
  const u = new URL(q.url, "http://x");
  if (u.pathname === "/said") { let d = ""; q.setEncoding("utf8").on("data", (s) => { d += s; }).on("end", () => { hear(u.search.slice(1), d); if (u.search !== "?kill") r.end(); }); return; }
  if (/^\/m\d+$/.test(u.pathname)) { r.end(fixture(u.pathname.slice(1))); return; }
  r.writeHead(200, { "content-type": u.pathname === "/saves.js" ? "text/javascript" : "text/html" }).end(u.pathname === "/saves.js" ? code : page);
}).listen(0, "127.0.0.1");
await once(server, "listening");
const profile = mkdtempSync(join(tmpdir(), "bw-kill-"));
/** The browser opened on `step`, killed whole as soon as it has said anything: what it said. */
async function run(step) {
  const child = spawn(chrome, ["--headless=new", "--no-sandbox", "--no-first-run", "--disable-background-networking", `--user-data-dir=${profile}`, `http://127.0.0.1:${server.address().port}/#${step}`], { stdio: "ignore", detached: true });
  const gone = once(child, "exit");
  try {
    return await new Promise((ok, no) => {
      hear = (what, body) => { ok([what, body]); };
      setTimeout(() => no(new Error(`${step}: nothing heard`)), 60000).unref();
    });
  } finally { process.kill(-child.pid, "SIGKILL"); await gone; }
}
const was = JSON.parse(fixture("m012")), next = JSON.parse(fixture("m120"));
const seen = [];
try {
  for (const at of [0, 3, 20, 1e9]) {
    assert.equal((await run("first"))[0], "done");
    const [said, why] = await run(`over,${at}`);
    assert.equal(said, at === 1e9 ? "written" : "kill", why);
    const [what, body] = await run("read");
    assert.equal(what, "read", body);
    const { list, peek, state } = JSON.parse(body);
    assert.ok(peek && state, `killed at piece ${at}: the save is gone`);
    const kept = state.month === was.month ? was : next;
    assert.deepEqual(state, kept, `killed at piece ${at}: the save is neither the one before nor the new one`);
    assert.equal(list.find((m) => m.slot === "auto").month, state.month, "the list names another month than the save holds");
    seen.push(state.month);
    if (at === 1e9) assert.equal(state.month, next.month, "a save that was written is not there");
    else assert.equal(state.month, was.month);
  }
} finally { server.close(); server.closeAllConnections(); rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); }
console.log(`save-kill: OK, killed at the first piece, in the middle twice and once written, the slot held months ${seen.join(", ")}, each whole`);
process.exit(0);
