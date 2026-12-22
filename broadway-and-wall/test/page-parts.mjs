// THE PAGE MUST LET GO OF THE STATES IT IS SENT.
//
// Godot hands the page each 1 MB part of a long answer (a whole state is ~35 MB) as a script, and Chrome keeps the
// scripts it compiled, text and all, through several collections. Every purchase and month left ~70 MB behind: the
// page grew to 4 GB over 50 purchases and died, with ~100 MB of it in use. shell.gd turns that cache off.
// This sends 300 parts into an empty page exactly as shell.gd writes them, in a browser started with the arguments
// shell.gd gives the web view, and fails when the page holds them (600 MB with the cache on, under 100 without).
//
//   node test/page-parts.mjs          # ~10 s; BW_CHROME=<path> to pick a browser
//
// Exit 0 clean, 1 when the page keeps the parts, 2 when no browser.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const PARTS = 300, LIMIT_MB = 200;
const shell = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../prototypes/street-block/godot/shell.gd"), "utf8");
const flags = shell.match(/set_environment\("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS".*?" (--[^"]+)"/)?.[1].split(" ") ?? [];
const wrap = shell.match(/web\.call\("eval", "([^"]+)" \+ s \+ "([^"]+)"\)/);
if (!wrap) { console.log("page-parts: FAIL, shell.gd no longer sends a part with web.call(\"eval\", ...): bring this test up to date"); process.exit(1); }

const root = "/opt/pw-browsers";
const CHROME = process.env.BW_CHROME ?? [
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ...(existsSync(root) ? readdirSync(root).filter((d) => /^chromium-\d+$/.test(d)).flatMap((d) => [join(root, d, "chrome-linux64", "chrome"), join(root, d, "chrome-linux", "chrome")]) : []),
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p) => existsSync(p));
if (!CHROME) { console.log("page-parts: no Chrome found; set BW_CHROME"); process.exit(2); }

const profile = mkdtempSync(join(tmpdir(), "bw-parts-")), port = 9800 + Math.floor(Math.random() * 90);
const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--enable-precise-memory-info",
  `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, ...flags, "about:blank"], { stdio: "ignore" });
const done = (code, msg) => {
  console.log(msg);
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ }
  process.exit(code);
};
let url;
for (let i = 0; i < 400 && !url; i++) {
  try { url = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch { /* not up */ }
  if (!url) await new Promise((r) => setTimeout(r, 150));
}
if (!url) done(2, "page-parts: the browser never opened its DevTools port");
const ws = new WebSocket(url);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const waiting = new Map();
ws.onmessage = (m) => { const r = JSON.parse(m.data); waiting.get(r.id)?.(r.result?.result?.value); waiting.delete(r.id); };
const run = (expression) => new Promise((res) => { waiting.set(++id, res); ws.send(JSON.stringify({ id, method: "Runtime.evaluate", params: { expression, returnByValue: true } })); });

await run("window.got = 0; document.addEventListener('message', (e) => { window.got += e.detail.s.length; }); 0");
const text = "x".repeat(1 << 20);
let peak = 0;
for (let k = 0; k < PARTS; k++) {
  await run(wrap[1] + JSON.stringify({ t: "eng-part", id: k, s: k + text }) + wrap[2] + "; 0");
  if (k % 10 === 9) peak = Math.max(peak, await run("performance.memory.usedJSHeapSize / 1048576"));
}
const got = await run("window.got / 1048576");
if (Math.round(got) !== PARTS) done(1, `page-parts: FAIL, the page got ${Math.round(got)} MB of ${PARTS}`);
if (peak > LIMIT_MB) done(1, `page-parts: FAIL, the page held ${Math.round(peak)} MB after ${PARTS} parts of 1 MB (limit ${LIMIT_MB}): it keeps the states it is sent`);
done(0, `page-parts: ok, ${PARTS} parts of 1 MB, at most ${Math.round(peak)} MB held (${flags.join(" ") || "no arguments"})`);
