// THE DESKTOP APP'S PAGE MUST OPEN.
//
// From 3a1da0c (2026-10-28) to #557 the one-file playable threw on load —
// "Cannot set properties of undefined (setting 'read')", a module cycle the
// browser bundle initialised out of order — and every check stayed green,
// because none of them opened the page: the engine harnesses load
// test/.engine.mjs, which bundles the same modules in a different order.
// This opens dist/broadway-and-wall.html — the one-file page the Godot window loads
// (pnpm package:onefile; CI builds it first) — in headless Chrome as the Godot
// window does (`?godot`), waits for the setup screen, presses "Break ground"
// (with no native engine here the page must refuse and say why), and fails on
// any uncaught exception.
//
//   node test/page-loads.mjs          # BW_CHROME=<path> to pick a browser
//
// Exit 0 clean, 1 on a page exception or no setup screen, 2 when no browser.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const PAGE = join(HERE, "..", "dist", "broadway-and-wall.html");
if (!existsSync(PAGE)) { console.log("page-loads: no dist/broadway-and-wall.html; run pnpm package:onefile"); process.exit(1); }
const WAIT_MS = Number(process.env.WAIT_MS ?? 20_000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const pwChromes = () => {
  const root = "/opt/pw-browsers";
  if (!existsSync(root)) return [];
  return readdirSync(root).filter((d) => /^chromium-\d+$/.test(d))
    .flatMap((d) => [join(root, d, "chrome-linux64", "chrome"), join(root, d, "chrome-linux", "chrome")]);
};
const CHROME = process.env.BW_CHROME ?? [
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
  ...pwChromes(),
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p) => existsSync(p));
if (!CHROME) { console.log("page-loads: no Chrome found; set BW_CHROME"); process.exit(2); }

const profile = mkdtempSync(join(tmpdir(), "bw-load-"));
const port = 9900 + Math.floor(Math.random() * 90);
const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader",
  "--no-first-run", "--no-default-browser-check", "--window-size=1280,800", `--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, "about:blank"], { stdio: "ignore" });
const done = (code, msg) => {
  console.log(msg);
  chrome.kill();
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* still locked */ }
  process.exit(code);
};

let wsUrl;
// a cold browser on a shared CI runner can take well over 15 s to open its port (seen on GitHub Actions): wait up to a minute
for (let i = 0; i < 400 && !wsUrl; i++) {
  try { wsUrl = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch { /* not up */ }
  if (!wsUrl) await sleep(150);
}
if (!wsUrl) done(2, "page-loads: the browser never opened its DevTools port");
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
const errors = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg.result ?? msg); pending.delete(msg.id); }
  if (msg.method === "Runtime.consoleAPICalled" && /worker failed/i.test(JSON.stringify(msg.params.args ?? []))) {
    errors.push("worker: " + (msg.params.args ?? []).map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200));
  }
  if (msg.method === "Runtime.exceptionThrown") {
    const d = msg.params.exceptionDetails;
    errors.push((d.exception?.description ?? d.text ?? "exception").split("\n").slice(0, 2).join(" | "));
  }
};
const send = (method, params = {}) => new Promise((res) => { const n = ++id; pending.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
const text = async () => (await send("Runtime.evaluate", { expression: "document.body ? document.body.innerText : ''", returnByValue: true }))?.result?.value ?? "";

await send("Runtime.enable");
await send("Page.enable");

// Classic, the interface players get. With no native engine attached (no Godot process here) a new game cannot be
// dealt: the page must say so (loadError) and throw nothing. The month itself is the desktop's (engine-gd).
const results = [];
for (const ui of ["classic"]) {
  errors.length = 0;
  // a fresh start each time: the first run's autosave turns the setup screen into Continue
  await send("Page.navigate", { url: "about:blank" });
  await send("Storage.clearDataForOrigin", { origin: "file://", storageTypes: "all" });
  await sleep(300);
  // as the Godot window opens it (?godot)
  await send("Page.navigate", { url: pathToFileURL(PAGE).href + "?godot" });

  // the setup screen, then a new game asked for on it
  const t0 = Date.now();
  let setup = false;
  while (Date.now() - t0 < WAIT_MS && !errors.length) {
    if (/Break ground/.test(await text())) { setup = true; break; }
    // the title page first (New game is the one solid button there)
    await send("Runtime.evaluate", { expression: `document.querySelector(".title-go")?.click()` });
    await sleep(250);
  }
  if (errors.length) done(1, `page-loads: FAIL (${ui}) — the page threw on load:\n  ${errors.join("\n  ")}`);
  if (!setup) done(1, `page-loads: FAIL (${ui}) — no setup screen after ${WAIT_MS / 1000} s`);
  const setupS = ((Date.now() - t0) / 1000).toFixed(1);
  // Exercise React's input handlers. An invalid edit used to leave the previous value
  // active, so Break ground could start a different town or bankroll than the one shown.
  const edit = async (id, value, blocked) => {
    const response = await send("Runtime.evaluate", { returnByValue: true, awaitPromise: true, expression: `(async () => {
      const input = document.getElementById(${JSON.stringify(id)});
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(value)});
      input.dispatchEvent(new Event("input", { bubbles: true }));
      await new Promise(resolve => setTimeout(resolve, 0));
      return document.querySelector(".start-go").disabled;
    })()` });
    if (response?.result?.value !== blocked) done(1, `page-loads: FAIL — ${id}=${value}, expected blocked=${blocked}`);
  };
  await edit("setup-cash", "7.35", false);
  await edit("setup-cash", "-2", true);
  await edit("setup-seed-in", "0", true);
  await edit("setup-cash", "0.5", true);
  await edit("setup-seed-in", "4294967296", true);
  await edit("setup-seed-in", "1.2", true);
  await edit("setup-seed-in", "4294967295", false);
  await edit("setup-cash", "", true);
  await edit("setup-cash", "20", false);
  await send("Runtime.evaluate", { expression: `[...document.querySelectorAll("button")].find((b) => /Break ground/.test(b.textContent))?.click()` });
  let st = null;
  for (const t1 = Date.now(); Date.now() - t1 < WAIT_MS && !errors.length; await sleep(250)) {
    st = (await send("Runtime.evaluate", { expression: "(() => { const s = window.__store?.getState(); return s ? { phase: s.phase, err: s.loadError } : null; })()", returnByValue: true }))?.result?.value ?? null;
    if (st?.phase === "playing" || st?.err) break;
  }
  if (errors.length) done(1, `page-loads: FAIL (${ui}) — the page threw after Break ground:\n  ${errors.join("\n  ")}`);
  if (!st) done(1, `page-loads: FAIL (${ui}) — no store on the page (window.__store)`);
  if (st.phase !== "playing" && !/native engine/.test(st.err ?? "")) done(1, `page-loads: FAIL (${ui}) — Break ground neither started a game nor said why: ${JSON.stringify(st)}`);
  results.push(`${ui}: setup in ${setupS} s, Break ground ${st.phase === "playing" ? "started a game" : "refused: no native engine"}`);
}
done(0, `page-loads: ok — ${results.join(", ")}; no exception`);
