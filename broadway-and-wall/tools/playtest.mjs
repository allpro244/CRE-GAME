// THE UI PLAYTEST BOT. Engine tests pass while real screens break: a lot
// valuation once printed $5.3M of phantom net worth on the land desk and was
// only found by hand-clicking it. This drives the one-file page (the desktop app's UI) in
// headless Edge (or Chromium) over the DevTools protocol, the way a player
// does, clicking the real buttons where that is practical and calling a store
// action only where the UI path is not (a map click, a canvas). Every step is
// screenshotted to broadway-and-wall/shots/playtest/ and every screen is checked.
//
//   pnpm playtest                       # build a fresh one-file page from src, then play it
//   node tools/playtest.mjs --only pages,island  # some flows
//   node tools/playtest.mjs --url http://127.0.0.1:8780/broadway-and-wall.html   # a server you run
//
// Flows: start (a town starts in < 10 s), picker (the Build desk's product
// picker on a commercial lot), pages (every place and building-file tab),
// island (Pay ask on a building, take a counter if one comes, run a year),
// studio (Classic, the interface players get: a lot bought, the Build studio
// opened, the roof dragged and timed, the market study filled, ground broken,
// three months of the job read off the file; ui-revamp/BUILD_DESK_PLAN.md).
// (The land flow — a farm bought, platted and sold as lots — went with the
// region map, removed from the game 2026-12-08.)
//
// Every month it plays, the money is checked: the ledger balances (conserve's
// identity: Δcash == books + Δline + Δdeposits), nothing is NaN, and net worth
// does not jump with no cash in.
// A click that takes over 5 s to paint fails; a hung page reports its stack.
//
// The browser uses the machine's GPU: under software GL (--swiftshader, for a
// box without one) the 3D map makes every frame take seconds and the timings
// mean nothing. Developer tools: --profile-steps profiles the slow steps,
// --eval FILE runs a script in the page after the town starts (--profile FILE
// then profiles a second one). --budget S (300) skips flows once over time.
//
// Exit 0 when every flow passes, 1 when any assertion fails, 2 when the bot
// itself could not run. Not a CI gate: it is run by hand after a merge.
// (The app's own `pnpm --dir broadway-and-wall playtest` is the old engine
// playtest, test/playtest.mjs; the root `pnpm playtest` is this.)
import { spawn, execFileSync, execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, readdirSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = resolve(HERE, "..");
const OUT = join(APP, "shots", "playtest");
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const has = (n) => argv.includes("--" + n);
const ALL = ["start", "picker", "pages", "island", "studio"];
const ONLY = (flag("only", "") || ALL.join(",")).split(",").filter(Boolean);
const SEED = Number(flag("seed", 7));
// the picker buys a large lot, so the town opens with $10M (the setup page's Custom cash) rather than $2.5M
const CASH_M = Number(flag("cash", 10));
const W = 1600, H = 1000;
const BUDGET_S = Number(flag("budget", 300));
const T0 = Date.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secs = () => ((Date.now() - T0) / 1000).toFixed(0);
const log = (...a) => console.log(`[${secs().padStart(3)}s]`, ...a);

// ---------------------------------------------------------------- processes
const kids = [];
const profile = mkdtempSync(join(tmpdir(), "playtest-"));
function killAll() {
  for (const k of kids) {
    if (k.exitCode !== null || k.killed) continue;
    try {
      if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(k.pid), "/T", "/F"], { stdio: "ignore", timeout: 10000 });
      else k.kill("SIGKILL");
    } catch { /* gone */ }
  }
  // Edge lets go of its profile a moment after taskkill: retry for ~5 s so no temp profile is left behind
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }); } catch { /* temp */ }
}
let finished = false;
const bail = (code, msg) => { if (msg) console.error(msg); killAll(); process.exit(code); };
process.on("SIGINT", () => bail(2, "interrupted"));
process.on("uncaughtException", (e) => bail(2, "bot crashed: " + (e?.stack ?? e)));
process.on("unhandledRejection", (e) => bail(2, "bot crashed: " + (e?.stack ?? e)));
// THE WHOLE RUN HAS A DEADLINE: a hung page must not hang the bot.
setTimeout(() => { if (!finished) { report(); bail(2, `OVER BUDGET: still running after ${BUDGET_S + 60} s`); } }, (BUDGET_S + 60) * 1000).unref();

// a fresh one-file page from src (seconds)
let url = flag("url", "");
if (!url) {
  log("building a fresh one-file page from src …");
  execSync("pnpm -s exec vite build --logLevel error" + (has("no-minify") ? " --minify false" : ""), { cwd: APP, stdio: "inherit", timeout: 240000 });
  execFileSync("node", ["package/build-onefile.mjs"], { cwd: APP, stdio: "ignore", timeout: 60000 });
  const dir = join(APP, "dist");
  const port = 8700 + Math.floor(Math.random() * 90);
  const srv = spawn(process.execPath, [join(HERE, "serve.mjs"), dir, String(port)], { stdio: "ignore" });
  kids.push(srv);
  url = `http://127.0.0.1:${port}/broadway-and-wall.html`;
  for (let i = 0; i < 40; i++) { try { if ((await fetch(url, { method: "HEAD" })).ok) break; } catch { /* not up */ } await sleep(150); }
}
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith(".png")) try { unlinkSync(join(OUT, f)); } catch { /* locked */ }

const CHROME = process.env.BW_CHROME ?? [
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
  // the cloud box's Playwright Chromium, whatever build it is today
  ...(existsSync("/opt/pw-browsers") ? readdirSync("/opt/pw-browsers").filter((d) => /^chromium-\d+$/.test(d))
    .flatMap((d) => ["chrome-linux64", "chrome-linux"].map((x) => join("/opt/pw-browsers", d, x, "chrome"))) : []),
].find((p) => existsSync(p));
if (!CHROME) bail(2, "no Edge or Chrome found; set BW_CHROME");
const dport = 9300 + Math.floor(Math.random() * 600);
const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--hide-scrollbars", "--mute-audio", ...(has("swiftshader") ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : []),
  "--no-first-run", "--no-default-browser-check", `--window-size=${W},${H}`, `--user-data-dir=${profile}`, `--remote-debugging-port=${dport}`, "about:blank"], { stdio: "ignore" });
kids.push(chrome);

// ---------------------------------------------------------------- DevTools
let wsUrl;
for (let i = 0; i < 100 && !wsUrl; i++) {
  try { wsUrl = (await fetch(`http://127.0.0.1:${dport}/json/list`).then((r) => r.json())).find((t) => t.type === "page")?.webSocketDebuggerUrl; } catch { /* not up */ }
  if (!wsUrl) await sleep(150);
}
if (!wsUrl) bail(2, "the browser never opened its DevTools port");
const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let id = 0;
const pending = new Map();
let pageErrors = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === "Debugger.paused") pausedFrames = msg.params.callFrames;
  if (msg.method === "Runtime.exceptionThrown") {
    const d = msg.params.exceptionDetails;
    pageErrors.push((d.exception?.description ?? d.text ?? "exception").split("\n").slice(0, 3).join(" | "));
  }
};
const send = (method, params = {}, timeoutMs = 30000) => new Promise((res, rej) => {
  const n = ++id;
  const t = setTimeout(() => { pending.delete(n); rej(new Error(`${method} timed out after ${timeoutMs} ms`)); }, timeoutMs);
  pending.set(n, (m) => { clearTimeout(t); res(m.result ?? m); });
  ws.send(JSON.stringify({ id: n, method, params }));
});
// A HUNG PAGE SAYS WHERE IT HUNG: pause the debugger and read the stack.
let pausedFrames = null;
async function hangStack() {
  pausedFrames = null;
  try {
    await send("Debugger.enable", {}, 5000);
    await send("Debugger.pause", {}, 5000);
    for (let i = 0; i < 40 && !pausedFrames; i++) await sleep(100);
    const f = pausedFrames ?? [];
    // minified names say little: show the code around each frame (strings and property names survive)
    const src = new Map();
    const out = [];
    for (const c of f.slice(0, 10)) {
      let code = src.get(c.location.scriptId);
      if (code === undefined) { code = (await send("Debugger.getScriptSource", { scriptId: c.location.scriptId }, 10000).catch(() => ({})))?.scriptSource ?? ""; src.set(c.location.scriptId, code); }
      const line = code.split("\n")[c.location.lineNumber] ?? "";
      out.push(`${c.functionName || "(anon)"}@${c.location.lineNumber + 1}:${c.location.columnNumber} «${line.slice(Math.max(0, c.location.columnNumber - 60), c.location.columnNumber + 80)}»`);
    }
    await send("Debugger.resume", {}, 5000).catch(() => {});
    return "\n      " + out.join("\n      ");
  } catch (e) { return "no stack: " + e.message; }
}
/** Evaluate an async function body in the page; returns its value. */
const js = async (body, timeoutMs = 30000) => {
  let r;
  try {
    r = await send("Runtime.evaluate", { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true }, timeoutMs);
  } catch (e) {
    throw new Error(`${e.message}; the page's thread is busy in: ${await hangStack()}`);
  }
  if (r.exceptionDetails) throw new Error("page eval: " + (r.exceptionDetails.exception?.description ?? r.exceptionDetails.text).split("\n")[0]);
  return r.result?.value;
};
const S = (v) => JSON.stringify(v);
await send("Runtime.enable"); await send("Page.enable");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 1, mobile: false });

// ---------------------------------------------------------------- page helpers
// Helpers installed in the page once per load: find a button by its words, a
// text scan for numbers that are not numbers.
const HELPERS = `
  window.__pt = {
    norm: (s) => (s || "").replace(/\\s+/g, " ").trim(),
    visible: (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; },
    buttons: (root) => [...(root || document).querySelectorAll("button, [role=tab], a.btn")].filter((b) => __pt.visible(b)),
    find: (re, root) => __pt.buttons(root).find((b) => re.test(__pt.norm(b.textContent)) && !b.disabled),
    findAny: (re, root) => __pt.buttons(root).find((b) => re.test(__pt.norm(b.textContent))),
    click: (re, root) => { const b = __pt.find(re, root); if (!b) return null; b.scrollIntoView({ block: "center" }); b.click(); return __pt.norm(b.textContent).slice(0, 80); },
    // NaN, undefined, Infinity as words in what is on screen
    bad: (root) => {
      const t = (root || document.body).innerText || "";
      const out = [];
      for (const m of t.matchAll(/(^|[^A-Za-z])(NaN|undefined|Infinity|\\[object Object\\])(?![A-Za-z])/g)) {
        out.push(t.slice(Math.max(0, m.index - 40), m.index + 50).replace(/\\s+/g, " "));
        if (out.length > 4) break;
      }
      return out;
    },
  };
  return true;`;

let flowName = "", stepN = 0;
const shots = [];
async function shot(name) {
  stepN++;
  const f = join(OUT, `${flowName}-${String(stepN).padStart(2, "0")}-${name}.png`);
  try {
    const s = await send("Page.captureScreenshot", { format: "png" }, 20000);
    writeFileSync(f, Buffer.from(s.data, "base64"));
  } catch (e) { log("screenshot failed:", e.message); }
  shots.push(f);
  return f;
}

// ---------------------------------------------------------------- results
const results = [];
let cur = null;
function check(ok, what, detail = "") {
  if (!cur) return ok;
  cur.checks++;
  if (!ok) {
    const f = shots.at(-1) ?? "";
    cur.fails.push({ what, detail: String(detail).slice(0, 600), shot: f });
    log(`  FAIL ${what}${detail ? " — " + String(detail).slice(0, 300) : ""}`);
  }
  return ok;
}
/** Screenshot, then assert this screen threw nothing and shows no NaN. */
async function screen(name, rootSel) {
  await sleep(250);
  const f = await shot(name);
  const bad = await js(`return __pt.bad(${rootSel ? `document.querySelector(${S(rootSel)})` : "null"});`).catch(() => []);
  check(!bad?.length, `${name}: no NaN/undefined/Infinity on screen`, (bad ?? []).join(" ‖ "));
  if (pageErrors.length) { check(false, `${name}: no page exceptions`, pageErrors.join(" ‖ ")); pageErrors = []; }
  return f;
}
async function flow(name, fn) {
  if (!ONLY.includes(name)) return;
  if ((Date.now() - T0) / 1000 > BUDGET_S) { results.push({ name, checks: 0, fails: [{ what: "skipped: over the time budget", detail: "", shot: "" }], ms: 0, notes: [] }); return; }
  flowName = name; stepN = 0;
  cur = { name, checks: 0, fails: [], ms: 0, notes: [] };
  results.push(cur);
  const t = Date.now();
  log(`== ${name}`);
  try { await fn(); }
  catch (e) { await shot("crash"); check(false, "flow ran to the end", e.message); }
  if (pageErrors.length) { check(false, "no page exceptions", pageErrors.join(" ‖ ")); pageErrors = []; }
  cur.ms = Date.now() - t;
  log(`   ${cur.fails.length ? "FAIL" : "pass"} · ${cur.checks} checks · ${(cur.ms / 1000).toFixed(1)} s`);
  cur = null;
}
const note = (s) => { cur?.notes.push(s); log("  ·", s); };

function report() {
  console.log("\n================ PLAYTEST " + new Date().toISOString().slice(0, 16) + " · " + url);
  for (const r of results) {
    console.log(`${r.fails.length ? "FAIL" : "PASS"}  ${r.name.padEnd(8)} ${String(r.checks).padStart(3)} checks  ${(r.ms / 1000).toFixed(1).padStart(5)} s`);
    for (const n of r.notes) console.log(`        · ${n}`);
    for (const f of r.fails) console.log(`        ✗ ${f.what}${f.detail ? "\n            " + f.detail : ""}${f.shot ? "\n            " + f.shot : ""}`);
  }
  console.log(`screenshots: ${OUT}`);
  console.log(`total ${secs()} s`);
  writeFileSync(join(OUT, "summary.txt"), JSON.stringify(results, null, 1));
}

// ---------------------------------------------------------------- the game
const st = (expr) => js(`const s = window.__store.getState(), g = s.game; return (${expr});`);
async function load(q = "?ui=next") {
  pageErrors = [];
  await send("Page.navigate", { url: url + q });
  for (let i = 0; i < 120; i++) {
    const ok = await js(`return !!window.__store && [...document.querySelectorAll("button")].some((b) => /Break ground|New campaign|New game|Resume/.test(b.textContent));`).catch(() => false);
    if (ok) break;
    await sleep(250);
  }
  await js(HELPERS);
}
/** The start menu to a playing game, through the setup page, as a player would. */
async function newGame(cityName, seed, cashM, q) {
  await load(q);
  // the menu opens the setup page (a first-time player lands on it directly)
  // (the button is disabled while the page boots: keep trying until the setup page is up)
  for (let i = 0; i < 80; i++) {
    if (await js(`return !!__pt.find(/^Break ground/);`)) break;
    await js(`return __pt.click(/^(New campaign|New game)/);`);
    await sleep(250);
  }
  await sleep(300);
  await js(`const el = [...document.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && e.textContent.trim() === ${S(cityName)}).pop(); el?.click(); return !!el;`);
  // typed into the setup page's own inputs (React reads the native setter)
  const type = (sel, v) => js(`const i = document.querySelector(${S(sel)}); if (!i) return false;
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, ${S(String(v))});
      i.dispatchEvent(new Event("input", { bubbles: true })); i.dispatchEvent(new Event("change", { bubbles: true })); i.blur(); return true;`);
  if (seed) { await type("#setup-seed-in", seed); await sleep(150); }
  if (cashM) { await type("#setup-cash", cashM); await sleep(150); }
  await shot("setup");
  await js(`return __pt.click(/^Break ground/);`);
  const t = Date.now();
  let phase = "";
  while (Date.now() - t < 60000) {
    phase = await st(`s.phase`).catch(() => "");
    if (phase === "playing") break;
    const err = await st(`s.loadError`).catch(() => null);
    if (err) throw new Error("start failed: " + err);
    await sleep(200);
  }
  const ms = Date.now() - t;
  if (phase !== "playing") throw new Error(`start hung: ${phase} after 60 s`);
  await js(HELPERS);
  // quiet the cards so a modal does not sit over every screen; decisions stay on the pages
  await js(`const s = window.__store.getState(); s.setPopupsOff?.(true); s.setAlertsOff?.(true); return true;`);
  await sleep(500);
  return ms;
}
/** The player's money, read the way the HUD reads it. */
const money = () => st(`{ month: g.month, cash: g.cash + (g.fund?.cash ?? 0), nw: g.nwHistory?.at(-1) ?? null, nwLen: g.nwHistory?.length ?? 0,
  debt: Object.values(g.holdings).reduce((t, h) => t + (h.loan?.balance ?? 0), 0) }`);
/** Month on by the HUD's own Advance button (store action if the button is not on screen). */
async function advance(n = 1) {
  for (let i = 0; i < n; i++) {
    const m0 = await st(`g.month`);
    const clicked = await js(`return __pt.click(/^\\+1 mo$/, document.querySelector(".nx-hud") ?? undefined);`);
    if (!clicked) await js(`await window.__store.getState().advance({ quiet: true }); return true;`, 60000);
    for (let k = 0; k < 100; k++) { if ((await st(`g.month`)) > m0) break; await sleep(100); }
    // a month can open a card even with cards off (a ceremony, the year in review): close it
    await js(`const s = window.__store.getState(); s.dismissYearReview?.(); s.dismissDeliveryCeremony?.(); s.dismissExitCard?.(); s.dismissAlert?.(); return true;`);
  }
}

/** A developer's tool: profile one step and print where the page's time went (--profile-steps on the slow ones). */
async function profiled(label, fn) {
  await send("Profiler.enable"); await send("Profiler.setSamplingInterval", { interval: 500 }); await send("Profiler.start");
  const t = Date.now();
  try { return await fn(); } finally {
    const { profile } = await send("Profiler.stop", {}, 120000);
    console.log(`profiled ${label}: ${((Date.now() - t) / 1000).toFixed(1)} s`);
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    const parent = new Map();
    for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
    const self = new Map(), incl = new Map();
    const key = (n) => `${n.callFrame.functionName || "(anon)"} ${n.callFrame.url.split("/").slice(-2).join("/")}:${n.callFrame.lineNumber + 1}`;
    const dt = new Map();
    profile.samples.forEach((id, i) => dt.set(id, (dt.get(id) ?? 0) + (profile.timeDeltas[i] ?? 0)));
    for (const [id, us] of dt) {
      const n = byId.get(id); self.set(key(n), (self.get(key(n)) ?? 0) + us);
      const seen = new Set();
      for (let q = id; q !== undefined; q = parent.get(q)) { const k = key(byId.get(q)); if (seen.has(k)) continue; seen.add(k); incl.set(k, (incl.get(k) ?? 0) + us); }
    }
    const top = (m, n) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, us]) => `${(us / 1000).toFixed(0).padStart(7)} ms  ${k}`).join("\n");
    console.log("SELF\n" + top(self, 20) + "\nINCLUSIVE\n" + top(incl, 45));
  }
}
const stepProfile = (label, fn) => (has("profile-steps") ? profiled(label, fn) : fn());
// WHERE THE PAGE'S OWN TIME GOES, script or not: a DevTools trace of the page's
// main thread, summed by kind of work (script, style, layout, paint, GPU
// waits). The CPU profile above calls everything that is not script "(program)".
async function traced(label, fn) {
  const ev = []; let done;
  const fin = new Promise((r) => (done = r));
  const on = (m) => { const msg = JSON.parse(m.data); if (msg.method === "Tracing.dataCollected") ev.push(...msg.params.value); else if (msg.method === "Tracing.tracingComplete") done(); };
  ws.addEventListener("message", on);
  await send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: ["devtools.timeline", "disabled-by-default-devtools.timeline", "gpu", "blink", "v8"] } });
  try { return await fn(); } finally {
    await send("Tracing.end", {}, 120000); await fin; ws.removeEventListener("message", on);
    const main = new Set(ev.filter((e) => e.ph === "M" && e.name === "thread_name" && e.args?.name === "CrRendererMain").map((e) => `${e.pid}:${e.tid}`));
    const by = new Map();
    for (const e of ev) if (e.ph === "X" && main.has(`${e.pid}:${e.tid}`)) { const k = by.get(e.name) ?? { ms: 0, n: 0, max: 0 }; k.ms += e.dur / 1000; k.n++; k.max = Math.max(k.max, e.dur / 1000); by.set(e.name, k); }
    console.log(`traced ${label} (main thread, inclusive)\n` + [...by].sort((a, b) => b[1].ms - a[1].ms).slice(0, 22).map(([k, v]) => `${v.ms.toFixed(0).padStart(7)} ms  ${String(v.n).padStart(5)}×  worst ${v.max.toFixed(0).padStart(5)} ms  ${k}`).join("\n"));
  }
}

// ---------------------------------------------------------------- flows
const TOWN = "Random city";
let townUp = false;
await flow("start", async () => {
  const ms = await newGame(TOWN, SEED, CASH_M);
  townUp = true;
  note(`town started in ${(ms / 1000).toFixed(1)} s · ${await st(`Object.keys(s.parcels).length`)} lots`);
  check(ms < 10000, "town start under 10 s", `${(ms / 1000).toFixed(1)} s`);
  await screen("playing");
  const hud = await js(`return __pt.norm(document.querySelector(".nx-hud, .topbar, header")?.innerText ?? "").slice(0, 400);`);
  check(/\bNW\b|Net worth/i.test(hud ?? ""), "HUD shows net worth", hud);
});

// ------------------------------------------------ helpers: clicks, the file, the money
/** A real mouse click at a page point. */
// A SCREEN THAT TAKES SECONDS TO ANSWER A CLICK IS BROKEN for a player, if not for a test.
const SLOW_MS = 5000;
function timed(what, ms) {
  if (ms > SLOW_MS) check(false, `"${what}" answers within ${SLOW_MS / 1000} s`, `${(ms / 1000).toFixed(1)} s`);
  else if (ms > 1500) note(`slow: "${what}" took ${(ms / 1000).toFixed(1)} s`);
}
const FRAME = "await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));";
async function mouseClick(x, y, what = "a click on the map") {
  const t = Date.now();
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) {
    await send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseMoved" ? 0 : 1, clickCount: 1 }, 90000);
  }
  await js(FRAME, 90000);
  timed(what, Date.now() - t);
}
// the building file is the drawer that is not a place's
const fileDrawer = `[...document.querySelectorAll(".nx-drawer")].find((d) => !["Inbox", "Holdings", "Pipeline", "Marketplace", "Leasing", "Markets", "Capital", "City", "Saves", "Settings"].includes(d.getAttribute("aria-label")))`;
const drawer = (title) => title ? `[...document.querySelectorAll(".nx-drawer")].find((d) => (d.getAttribute("aria-label") || "").startsWith(${S(title)}))` : `document.querySelector(".nx-drawer")`;
/** Click a button by its words inside the open drawer(s) (or the page). Returns its text or null. */
const tap = async (re, scope = "") => {
  const r = await js(`const t = performance.now(); const hit = __pt.click(${re}, ${scope || "null"}); if (hit) { ${FRAME} } return { hit, ms: performance.now() - t };`, 90000);
  if (r.hit) timed(r.hit, r.ms);
  return r.hit;
};
/** The file footer's financing preset (Negotiation.tsx PresetPicker), set through its own select. */
const pickPreset = (v) => js(`const sel = (${fileDrawer})?.querySelector('select[aria-label="Lender"]');
  if (!sel) { window.__nextStore?.getState().setBuyPreset({ product: ${S(v)}, lev: 1 }); return false; }
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value").set.call(sel, ${S(v)});
  sel.dispatchEvent(new Event("change", { bubbles: true })); return true;`);
const errToast = async (since) => st(`s.toast && s.toast.kind !== "ok" && s.toast.at >= ${since} ? s.toast.text : null`).catch(() => null);
/** The ledger and the money, one month: what conserve.mjs checks, plus the net worth tape. */
const LEDGER = `
  const IN = ["noi", "sold", "interest", "borrowed", "lpCalled", "fees"], OUT = ["debtSvc", "leasing", "capex", "dev", "taxes", "bought", "ga", "lpDistributed"];
  let flows = 0; for (const y of g.books ?? []) { for (const k of IN) flows += y[k] ?? 0; for (const k of OUT) flows -= y[k] ?? 0; }
  let dep = 0; for (const h of Object.values(g.holdings ?? {})) for (const t of h.tenants ?? []) dep += t.deposit ?? 0;
  // money turned into property this month (a purchase, works in the ground) and what the firm owes
  let sunk = 0; for (const y of g.books ?? []) sunk += (y.dev ?? 0) + (y.bought ?? 0);
  let debt = (g.facility?.balance ?? 0) + (g.loc?.balance ?? 0); for (const h of Object.values(g.holdings ?? {})) debt += (h.loan?.balance ?? 0) + (h.mezz?.balance ?? 0);
  const nums = [g.cash, g.nwHistory?.at(-1), flows, g.loc?.balance ?? 0, dep, sunk, debt];`;
// The tape's net worth is struck at month end; after a deal mid-month it is stale against live cash.
// `live` reads the HUD's own NW readout instead (the same netWorth, to its three figures).
const snap = (live = false) => js(`const s = window.__store.getState(), g = s.game; ${LEDGER}
  const hud = __pt.norm([...document.querySelectorAll(".nx-ro")].find((e) => /^NW/i.test(__pt.norm(e.querySelector(".nx-ro-label")?.textContent)))?.querySelector(".nx-fig")?.textContent);
  const m = /^([−-])?\\$?([\\d.,]+)([KMB])?/.exec(hud.replace(/\\u2060/g, ""));
  const hudNw = m ? (m[1] ? -1 : 1) * Number(m[2].replace(/,/g, "")) * ({ K: 1e3, M: 1e6, B: 1e9 }[m[3]] ?? 1) : null;
  return { m: g.month, cash: g.cash + (g.fund?.cash ?? 0), nw: ${live} && hudNw !== null ? hudNw : g.nwHistory?.at(-1) ?? null, flows, sunk, debt, loc: g.loc?.balance ?? 0, dep, finite: nums.every(Number.isFinite), hud };`);

/** One month on, and the money checked: the ledger balances, net worth moves with cash and an honest value change. */
async function monthChecked(ctx) {
  const a = ctx.last ?? await snap();
  const t0 = Date.now();
  await advance(1);
  ctx.advMs = (ctx.advMs ?? 0) + (Date.now() - t0); ctx.months = (ctx.months ?? 0) + 1;
  const b = await snap(false);
  ctx.last = b;
  if (ctx.months % 6 === 0) log(`   month ${b.m} · ${((ctx.advMs) / ctx.months / 1000).toFixed(2)} s a month · NW ${(b.nw / 1e6).toFixed(2)}M · cash ${(b.cash / 1e6).toFixed(2)}M`);
  const dCash = b.cash - a.cash, dNw = b.nw - a.nw;
  const resid = dCash - (b.flows - a.flows) - (b.loc - a.loc) - (b.dep - a.dep);
  check(b.finite, `month ${b.m}: cash, net worth and books are finite`, JSON.stringify(b));
  check(Math.abs(resid) < 5, `month ${b.m}: the ledger balances (Δcash == books + Δline + Δdeposits)`, `residual ${resid.toFixed(0)} · Δcash ${dCash.toFixed(0)}`);
  // THE HONEST CHANGE: cash, less what is owed, plus what was paid for property and works (carried at
  // cost). What is left is a re-mark: a building's month — or a pump.
  const nonCash = dNw - (dCash - (b.debt - a.debt)) - (b.sunk - a.sunk);
  ctx.tape.push({ m: b.m, dNw: Math.round(dNw), dCash: Math.round(dCash), dDebt: Math.round(b.debt - a.debt), sunk: Math.round(b.sunk - a.sunk), nonCash: Math.round(nonCash) });
  // THE MONEY PUMP: net worth up with no cash in, past the month's ordinary re-mark
  const cap = Math.max(50000, (ctx.nwShare ?? 0) * Math.abs(b.nw));
  check(!(nonCash > cap), `month ${b.m}: net worth does not jump without cash`,
    `ΔNW ${(dNw / 1e6).toFixed(2)}M · Δcash ${(dCash / 1e6).toFixed(2)}M · Δdebt ${((b.debt - a.debt) / 1e6).toFixed(2)}M · into property ${((b.sunk - a.sunk) / 1e6).toFixed(2)}M · re-mark ${(nonCash / 1e6).toFixed(2)}M`);
  const bad = await js(`return __pt.bad(document.querySelector(".nx-hud"));`);
  check(!bad.length, `month ${b.m}: no NaN in the HUD`, bad.join(" ‖ "));
  if (pageErrors.length) { check(false, `month ${b.m}: no page exceptions`, pageErrors.join(" ‖ ")); pageErrors = []; }
  return b;
}

// ------------------------------------------------ the building file and the places
/** Every tab of the open building file, each checked. */
async function fileTabs(tag) {
  const tabs = await js(`const d = ${fileDrawer}; return d ? [...d.querySelectorAll(".nx-tabs [role=tab]")].map((t) => __pt.norm(t.textContent).replace(/\\d+$/, "")) : [];`);
  check(tabs.length > 0, `${tag}: the building file has tabs`);
  for (const t of tabs) {
    await tap(`/^${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\d*$/`, `${fileDrawer}?.querySelector(".nx-tabs")`);
    await sleep(300);
    await screen(`${tag}-file-${t.toLowerCase().replace(/\W+/g, "")}`);
  }
  return tabs;
}
/** Every place on the rail and every tab in it. */
async function places() {
  const rail = await js(`return [...document.querySelectorAll(".nx-rail .nx-rail-btn")].map((b) => __pt.norm(b.querySelector(".nx-rail-label")?.textContent)).filter((x) => x && x !== "Classic");`);
  const seen = [];
  for (const p of rail) {
    await js(`const b = [...document.querySelectorAll(".nx-rail .nx-rail-btn")].find((x) => __pt.norm(x.querySelector(".nx-rail-label")?.textContent) === ${S(p)}); b?.click(); return !!b;`);
    await sleep(500);
    const tabs = await js(`const d = ${drawer(p)}; return d ? [...d.querySelectorAll(".nx-tabs [role=tab]")].map((t) => __pt.norm(t.textContent).replace(/\\d+$/, "")) : [];`);
    if (!tabs.length) { await screen(`place-${p.toLowerCase()}`); seen.push(p); continue; }
    for (const t of tabs) {
      await tap(`/^${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\d*$/`, `${drawer(p)}?.querySelector(".nx-tabs")`);
      await sleep(400);
      await screen(`place-${p.toLowerCase()}-${t.toLowerCase().replace(/\W+/g, "")}`);
      seen.push(`${p} › ${t}`);
    }
  }
  await js(`window.__store.getState().setPage("none"); return true;`);
  return seen;
}

await flow("picker", async () => {
  if (!townUp) { await newGame(TOWN, SEED, CASH_M); townUp = true; }
  // THE HIGHEST-DEMAND LARGE VACANT COMMERCIAL LOT the player can buy: large enough for the smallest
  // product (a pad, 0.4 ac; products.ts)
  const lots = await st(`Object.values(s.parcels).filter((r) => r.class === "land" && /^C/.test(r.zoneDist ?? "") && r.lotArea >= 17424 && !g.holdings[r.bbl])
    .map((r) => ({ b: r.bbl, d: r.demandScore + (g.blockD?.[r.block] ?? 0), ac: r.lotArea / 43560 })).sort((a, b) => b.d - a.d).slice(0, 8)`);
  check(lots.length > 0, "the town has vacant commercial lots big enough for a product (0.4 ac, a pad)");
  let bbl = null;
  for (const l of lots) {
    await js(`window.__store.getState().approach(${S(l.b)}); return true;`);
    const ap = await st(`g.approaches[${S(l.b)}] ?? null`);
    if (!ap || ap.refused || ap.ask === undefined) continue;
    await js(`window.__store.getState().select(${S(l.b)}); return true;`); await sleep(600);
    // the negotiation panel: "Buy at" sets the dial to their ask, then the same button closes on the preset
    await tap(`/^Buy at /`, fileDrawer); await sleep(300);
    if (!(await tap(`/^Buy at /`, fileDrawer))) continue;
    await sleep(500);
    if (await st(`!!g.holdings[${S(l.b)}]`)) { bbl = l.b; note(`bought ${l.b} (${l.ac.toFixed(1)} ac, demand ${l.d.toFixed(0)}) at ${(ap.ask / 1e6).toFixed(2)}M`); break; }
  }
  if (!check(!!bbl, "bought a large commercial lot through the file")) return;
  await tap(`/^Build$/`, fileDrawer); await sleep(800);
  await screen("build-desk");
  const use = await tap(`/^(Retail|Industrial)$/`, fileDrawer); await sleep(400);
  const prods = await js(`const sec = [...${fileDrawer}.querySelectorAll(".bd-row")].find((x) => __pt.norm(x.querySelector(".bd-k")?.textContent) === "Type");
    return sec ? [...sec.querySelectorAll("button")].map((b) => __pt.norm(b.textContent)).filter((t) => t !== "Street") : [];`);
  note(`${use ?? "no retail or industrial button"}: products ${prods.join(", ") || "none"}`);
  check(prods.length > 0, "the Build desk offers product types on a large commercial lot", use ? `use ${use}` : "no Retail/Industrial use button");
  if (!prods.length) return;
  await tap(`/^${prods[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$/`, fileDrawer); await sleep(600);
  const site = await js(`const det = ${fileDrawer}?.querySelector(".build-desk details"); if (!det) return null; det.setAttribute("open", "");
    const rows = [...det.querySelectorAll(".bd-kv tr")].map((r) => [__pt.norm(r.cells[0].textContent), __pt.norm(r.cells[1].textContent)]);
    return rows.some(([k]) => k === "Site") ? { head: "Site plan", rows } : null;`);
  await screen("site-plan");
  if (!check(!!site, "the site plan renders for the product", prods[0])) return;
  note(`${site.head}: ${site.rows.map(([k, v]) => `${k} ${v}`).join(" · ")}`);
  const blank = site.rows.filter(([, v]) => !v || !/\d/.test(v) || /NaN|undefined|Infinity/.test(v));
  check(site.rows.length >= 3 && !blank.length, "every site-plan row is a number", JSON.stringify(blank));
  // the footer builds the scheme the desk is set to, not the sweep's top row
  const foot = await js(`return __pt.norm(${fileDrawer}?.querySelector(".nx-actions")?.textContent ?? "");`);
  note(`footer: ${foot}`);
  check(foot.includes(prods[0]), "the footer offers the product the desk is set to", foot);
  // the leverage, the tier and the look: each one choice, each repriced
  for (const t of ["Half", "Premium", "Brick"]) { await tap(`/^${t}$/`, fileDrawer); await sleep(400); }
  await screen("build-choices");
});

await flow("pages", async () => {
  if (!townUp) { await newGame(TOWN, SEED, CASH_M); townUp = true; }
  const seen = await places();
  note(`${seen.length} screens: ${seen.join(", ")}`);
  // the building file on a deed you own (the picker's lot) and on one you do not
  const mine = await st(`Object.keys(g.holdings)[0] ?? null`);
  if (mine) { await js(`window.__store.getState().select(${S(mine)}); return true;`); await sleep(600); note(`own deed ${mine}: ${(await fileTabs("own")).join(", ")}`); }
  const other = await st(`Object.values(s.parcels).find((r) => r.bldgArea > 20000 && !g.holdings[r.bbl])?.bbl ?? null`);
  if (other) { await js(`window.__store.getState().select(${S(other)}); return true;`); await sleep(600); note(`other's building ${other}: ${(await fileTabs("other")).join(", ")}`); }
  await js(`window.__store.getState().select(null); return true;`);
});

await flow("island", async () => {
  townUp = false;
  const ms = await newGame(TOWN, SEED);
  note(`island started in ${(ms / 1000).toFixed(1)} s · ${await st(`Object.keys(s.parcels).length`)} lots`);
  await screen("playing");
  // BUY A BUILDING AT ASK: Market, Pay ask on the row, Confirm
  await js(`return __pt.click(/Marketplace$/, document.querySelector(".nx-rail"));`); await sleep(600);
  await tap(`/^For sale$/`, drawer("Marketplace")); await sleep(500);
  await screen("market");
  const cash = await st(`g.cash`);
  // the first row the firm can carry: the table is sorted by yield; take one priced under the cash
  const row = await js(`const d = ${drawer("Marketplace")}; if (!d) return null;
    const btns = [...d.querySelectorAll("button")].filter((b) => __pt.norm(b.textContent) === "Pay ask");
    const ok = btns.find((b) => { const m = /\\$([\\d.]+)([KM])/.exec(b.title || ""); if (!m) return false; const v = Number(m[1]) * (m[2] === "M" ? 1e6 : 1e3); return v < ${cash} * 2.5; });
    if (!ok) return null; ok.scrollIntoView({ block: "center" }); ok.click(); return ok.title;`);
  if (!check(!!row, "Market › For sale has a building the firm can afford with a loan", `cash ${(cash / 1e6).toFixed(2)}M`)) return;
  await sleep(600);
  await screen("agreed");
  const bbl = await st(`s.selectedBBL`);
  const since = Date.now();
  // A SELLER WHO WANTS MORE THAN THE ASK COUNTERS (acquire.ts reservation, a firm market): the
  // negotiation panel says so and its primary move is to take their number
  const countered = await st(`!!g.talks?.[${S(bbl)}] && !g.talks[${S(bbl)}].agreed ? g.talks[${S(bbl)}].theirPrice : 0`);
  if (countered) {
    note(`Pay ask was countered at ${(countered / 1e6).toFixed(2)}M: took it`);
    await screen("countered");
    await tap(`/^Take /`, fileDrawer); await sleep(600);
  }
  await tap(`/^Confirm$/`, fileDrawer); await sleep(800);
  const owned = await st(`!!g.holdings[${S(bbl)}]`);
  await screen("bought");
  if (!check(owned, "bought a building from Market › Pay ask (Take a counter, Confirm)", `${row} · ${await errToast(since) ?? "not on the books"}`)) return;
  note(`bought ${bbl} at ${row}`);
  note(`file tabs: ${(await fileTabs("island")).join(", ")}`);
  await js(`window.__store.getState().select(null); return true;`);
  // A YEAR, month by month
  // a building re-marks every month; more than 3% of net worth in a month with no cash is a jump
  const ctx = { tape: [], nwShare: 0.03 };
  await sleep(400);
  ctx.last = await snap(true);
  for (let i = 0; i < 12; i++) await monthChecked(ctx);
  await screen("year-later");
  check(await st(`!!g.holdings[${S(bbl)}]`), "still owns the building a year on");
  note(`12 months at ${(ctx.advMs / ctx.months / 1000).toFixed(2)} s · NW ${(ctx.last.nw / 1e6).toFixed(2)}M`);
});

// THE BUILD STUDIO IN CLASSIC (ui-revamp/BUILD_DESK_PLAN.md). The other flows
// drive the shelved shell; this is the screen a player gets. A lot is bought
// by the store (the buying file has its own flow), everything after is the
// studio's own controls: its levers, a real mouse on the roof handle, its
// boxes, its button.
await flow("studio", async () => {
  townUp = false;
  await newGame(TOWN, SEED, 25, "");
  const file = `document.querySelector(".pf")`;
  const lots = await st(`Object.values(s.parcels).filter((r) => r.class === "land" && !g.holdings[r.bbl] && r.lotArea >= 12000 && r.lotArea <= 24000 && !/^(R1|AG|A)/.test(r.zoneDist ?? ""))
    .map((r) => ({ b: r.bbl, d: r.demandScore ?? 0 })).sort((a, b) => b.d - a.d).slice(0, 40).map((x) => x.b)`);
  // (a lot of half an acre at most: $25M then carries a building tall enough to step. On a 60,000 sf
  // lot it carried three floors, and every check on steps was skipped without a word: 2026-12-08)
  let bbl = null;
  for (const b of lots) {
    await js(`window.__store.getState().approach(${S(b)}); return true;`);
    const ap = await st(`g.approaches[${S(b)}] ?? null`);
    if (!ap || ap.refused || ap.ask === undefined) continue;
    await js(`window.__store.getState().buyOff(${S(b)}, "cash", undefined, ${ap.ask}); return true;`);
    if (await st(`!!g.holdings[${S(b)}]`)) { bbl = b; break; }
  }
  if (!check(!!bbl, "bought a vacant lot for cash")) return;
  await js(`window.__store.getState().openProperty(${S(bbl)}, "build"); return true;`);
  for (let i = 0; i < 40; i++) { if (await js(`return !!document.querySelector(".pf-studio");`)) break; await sleep(250); }
  await screen("studio-open", ".pf");
  if (!check(await js(`return !!document.querySelector(".pf-studio");`), "the Build studio opens on a lot you own")) return;
  // a lever is its head, not any button that starts with the same word ("Use today's street rents")
  const lever = async (name) => {
    const hit = await js(`const h = [...document.querySelectorAll(".pf-bench .pf-lever-head")].find((b) => __pt.norm(b.textContent).startsWith(${S(name)}));
      if (!h) return false; h.scrollIntoView({ block: "center" }); h.click(); return true;`);
    await sleep(500); return hit;
  };
  const mark = async (re) => {
    const hit = await js(`const b = [...document.querySelectorAll(".pf-bench .pf-amt-mark")].find((x) => !x.disabled && ${re}.test(__pt.norm(x.textContent)));
      if (!b) return null; b.scrollIntoView({ block: "center" }); b.click(); return __pt.norm(b.textContent);`);
    await sleep(700); return hit;
  };
  const inView = (sel) => js(`const e = document.querySelector(${S(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 && r.top >= 0 && r.bottom <= innerHeight;`);
  // an office or a block of flats, whichever the district hosts
  // NOTHING IS PICKED FOR YOU: a lot nothing is drawn on shows the uses, each in its outline, and no scheme
  const first = await js(`return { cards: document.querySelectorAll(".pf-usepick-card").length, scheme: !!document.querySelector(".pf-st-floor"), draft: !!window.__store.getState().game.holdings[${S(bbl)}].devDraft, ground: __pt.norm(document.querySelector(".pf-ground")?.textContent ?? "") };`);
  check(first.cards >= 1 && !first.scheme && !first.draft, "a lot nothing is drawn on picks no use for you", JSON.stringify(first));
  const use = (await mark("/^Office$/")) ?? (await mark("/^Multifamily$/")) ?? (await mark("/^Street building$/")) ?? (await mark("/./"));
  check(await js(`return !!document.querySelector(".pf-st-floor");`), "picking a use draws a scheme");
  if (await js(`return document.querySelector(".pf-bench .pf-lever-head")?.getAttribute("aria-expanded") === "true";`)) await lever("Use");
  check(await inView(".pf-ground") && await inView(".pf-strip-figs"), "the result strip and Break ground are on screen with the studio open");
  // THE CITY ANSWERS FIRST: the button files the plans, then says when ground can break. The answer is brought forward here.
  const groundSays = () => js(`return __pt.norm(document.querySelector(".pf-ground")?.textContent ?? "");`);
  check(await groundSays() === "File plans", "a lot whose plans are not in offers to file them", await groundSays());
  await screen("studio-file-plans", ".pf");
  await js(`document.querySelector(".pf-ground").click(); return true;`); await sleep(900);
  check(/^City answers /.test(await groundSays()), "then it says when the city answers", await groundSays());
  await screen("studio-plans-in", ".pf");
  await js(`const s = window.__store.getState(), g = s.game; g.holdings[${S(bbl)}].plansM = g.month; s.changeGame({ holdings: { ...g.holdings } }); return true;`); await sleep(900);
  note(`use: ${use ?? "the lot's first legal use"}`);
  if (!check(await js(`return !!document.querySelector(".pf-st-h rect");`), "a street building has a roof to drag")) return;

  // THE DRAWING STAYS INSIDE THE ZONING OUTLINE, and its labels inside the drawing
  const stage = () => js(`const svg = document.querySelector(".pf-studio-svg"), env = svg?.querySelector(".pf-st-env"), big = svg?.querySelector(".pf-st-big");
    const fl = [...(svg?.querySelectorAll(".pf-st-floor") ?? [])].map((r) => r.getBBox());
    if (!svg || !fl.length) return null;
    const vb = svg.viewBox.baseVal, bb = big?.getBBox(), eb = env?.getBBox();
    return { floors: fl.length, top: Math.min(...fl.map((b) => b.y)), envTop: eb ? eb.y : null,
      left: Math.min(...fl.map((b) => b.x)), envLeft: eb ? eb.x : null,
      bigIn: bb ? bb.y >= vb.y && bb.x >= vb.x && bb.x + bb.width <= vb.x + vb.width : null };`);
  const inside = async (when) => {
    const g = await stage();
    if (!check(!!g, `${when}: the section draws the scheme`)) return;
    if (g.envTop !== null) check(g.top >= g.envTop - 1 && g.left >= g.envLeft - 1, `${when}: the scheme stands inside the zoning outline`, JSON.stringify(g));
    check(g.bigIn !== false, `${when}: the size label is inside the drawing`, JSON.stringify(g));
  };
  await inside("as opened");

  // THE ROOF, DRAGGED WITH A REAL MOUSE, and how long each move holds the page
  const handle = () => js(`document.querySelector(".pf-studio-svg").scrollIntoView({ block: "center" });
    const r = document.querySelector(".pf-st-h rect").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`);
  const mouse = (type, x, y) => send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 }, 90000);
  const dragRoof0 = async (dy, steps, label) => {
    const h = await handle();
    // which canvases draw while the roof moves (a drag in the section should wake none of them)
    await js(`if (!window.__gl) { window.__gl = {}; for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) for (const k of ["drawElements", "drawArrays", "drawElementsInstanced", "drawArraysInstanced"]) {
        const o = C?.prototype[k]; if (!o) continue;
        C.prototype[k] = function (...a) { const c = this.canvas, n = (c.className || c.parentElement?.className || "canvas").toString().split(" ")[0]; window.__gl[n] = (window.__gl[n] ?? 0) + 1; return o.apply(this, a); };
      } }
      for (const k in window.__gl) delete window.__gl[k]; return true;`);
    await js(`window.__lt = []; window.__lto?.disconnect(); window.__lto = new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration); }); window.__lto.observe({ entryTypes: ["longtask"] }); return true;`);
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: h.x, y: h.y, button: "none", buttons: 0 }, 90000);
    // THE PAGE'S OWN SCRIPT, sampled: what a move costs whatever draws the pixels. Frame
    // times and long tasks in a headless browser are mostly its software renderer.
    const own = !has("profile-drag") && !has("trace-drag");
    // (the map is held still for the measure: in the first minute of a game the city is still
    // coming up behind the file, and its script is not the drag's)
    if (own) {
      await js(`const m = window.__map; if (m && !m.__held) { m.__held = m.triggerRepaint; m.triggerRepaint = () => { m.__asked = true; }; } return true;`);
      await sleep(250);
      await send("Profiler.enable"); await send("Profiler.setSamplingInterval", { interval: 250 }); await send("Profiler.start");
    }
    await mouse("mousePressed", h.x, h.y);
    const reads0 = await js(`return window.__deskReads?.n ?? 0;`);
    const ms = [];
    for (let i = 1; i <= steps; i++) {
      const t = Date.now();
      await mouse("mouseMoved", h.x, h.y + (dy * i) / steps);
      await js(`await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); return true;`, 90000);
      ms.push(Date.now() - t);
    }
    // how many schemes the desk read for these moves (before the release, which keeps one and re-reads the levers)
    const reads = (await js(`return window.__deskReads?.n ?? 0;`)) - reads0;
    let script = null;
    if (own) {
      const { profile } = await send("Profiler.stop", {}, 120000);
      const byId = new Map(profile.nodes.map((n) => [n.id, n]));
      let us = 0;
      profile.samples.forEach((id, i) => { const f = byId.get(id)?.callFrame; if (f && (f.url || f.functionName === "(garbage collector)")) us += profile.timeDeltas[i] ?? 0; });
      script = us / 1000 / steps;
      await js(`const m = window.__map; if (m?.__held) { m.triggerRepaint = m.__held; delete m.__held; if (m.__asked) { m.__asked = false; m.triggerRepaint(); } } return true;`);
    }
    await mouse("mouseReleased", h.x, h.y + dy);
    await sleep(600);
    const busy = await js(`window.__lto?.disconnect(); return window.__lt.reduce((a, b) => a + b, 0);`);
    const med = [...ms].sort((a, b) => a - b)[ms.length >> 1];
    const gl = await js(`return Object.entries(window.__gl).map(([k, n]) => k + " " + n).join(", ");`);
    note(`drag (${label}): ${reads} scheme${reads === 1 ? "" : "s"} read in ${steps} moves · ${script === null ? "" : `${script.toFixed(0)} ms of script a move · `}${med} ms to the next frame · GL draw calls: ${gl || "none"}`);
    return { med, busy: busy / steps, gl, script, schemes: reads, steps };
  };
  // --profile-drag prints where each drag's time goes (use with --no-minify to read the names)
  const dragRoof = (dy, steps, label) => (has("profile-drag") ? profiled(`drag, ${label}`, () => dragRoof0(dy, steps, label)) : has("trace-drag") ? traced(`drag, ${label}`, () => dragRoof0(dy, steps, label)) : dragRoof0(dy, steps, label));
  // (one drag unmeasured first: the first run of any code is the compiler's, not the page's)
  await dragRoof0(-12, 2, "warm-up"); await dragRoof0(12, 2, "warm-up");
  const f0 = (await stage())?.floors ?? 0;
  const d0 = await dragRoof(-90, 8, "levers shut");
  const f1 = (await stage())?.floors ?? 0;
  check(f1 > f0, "dragging the roof up adds floors", `${f0} → ${f1}`);
  await inside("after the drag");
  await screen("studio-dragged", ".pf");
  await lever("Quality"); const d1 = await dragRoof(30, 6, "Quality open"); await lever("Quality");
  await lever("Contract and loan"); const d2 = await dragRoof(-30, 6, "loan open"); await lever("Contract and loan");
  // A DRAG FOLLOWS THE HAND: it reads one scheme a move at most, however many levers are open
  // (it used to read four with Quality open). A count is the same on every machine. The script
  // time is printed, and tested only when asked (--drag-budget 50): on a headless box it is noisy.
  for (const [k, x] of [["levers shut", d0], ["Quality open", d1], ["loan open", d2]]) check(x.schemes <= x.steps, `a roof drag reads one scheme a move at most (${k})`, `${x.schemes} in ${x.steps} moves`);
  check(d0.schemes >= 2, "and the drag does re-price as the building changes", `${d0.schemes} in ${d0.steps} moves`);
  if (has("drag-budget") && d0.script !== null) { const worst = Math.max(d0.script, d1.script, d2.script); check(worst <= Number(flag("drag-budget", 50)), "a roof drag costs under the budget of script each move", `${Math.round(worst)} ms`); }

  // a scheme the purse can carry: bring the roof down until the cheque is covered
  const shortNow = () => js(`const b = document.querySelector(".pf-ground"); return !!b?.disabled && /short/i.test(b.textContent);`);
  for (let i = 0; i < 10 && await shortNow(); i++) await dragRoof0(45, 3, "down to what $25M carries");

  // THE SHAPE IS DRAWN ON THE DRAWING (BUILD_DESK_PLAN Phase 2): three tiers, a
  // step line dragged and a handle moved by the keyboard, with no lever open
  for (let i = 0; i < 80; i++) { if (await js(`return typeof window.__three?.stackOn === "function";`)) break; await sleep(500); }
  const chip = async (name) => {
    const hit = await js(`const b = [...document.querySelectorAll(".pf-shape-chip")].find((x) => !x.disabled && __pt.norm(x.textContent) === ${S(name)});
      if (!b) return false; b.scrollIntoView({ block: "center" }); b.click(); return true;`);
    await sleep(600); return hit;
  };
  const stackNow = () => st(`g.holdings[${S(bbl)}]?.devDraft?.design?.stack ?? []`);
  const floorsNow = () => st(`g.holdings[${S(bbl)}]?.devDraft?.floors ?? 0`);
  const key = async (sel, k) => {
    if (!(await js(`const e = document.querySelector(${S(sel)}); if (!e) return false; e.focus(); return document.activeElement === e;`))) return false;
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code: k, windowsVirtualKeyCode: { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[k] });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code: k, windowsVirtualKeyCode: { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[k] });
    await sleep(600); return true;
  };
  // THE 3D MODEL STANDS BESIDE THE SECTION (row 2.4): no toggle, and it is the kept
  // scheme, so it holds while the roof is dragged and follows when the hand lets go
  {
    const pair = await js(`const a = document.querySelector(".pf-studio-svg")?.getBoundingClientRect(), b = document.querySelector(".pf-studio-model canvas")?.getBoundingClientRect();
      return { both: !!a && !!b && a.width > 0 && b.width > 0, beside: !!a && !!b && b.left >= a.right - 1, toggle: [...document.querySelectorAll(".pf-stage [role=tab]")].some((t) => /3D model/.test(t.textContent)), wide: innerWidth };`);
    check(pair.both && !pair.toggle, "the section and the 3D model are both on the stage, with no toggle", JSON.stringify(pair));
    if (pair.wide >= 1280) check(pair.beside, "side by side on a wide window", JSON.stringify(pair));
    const modelF = () => js(`return window.__store.getState().designPreview?.floors ?? null;`);
    const before = await modelF(), h = await handle(), dy = (await floorsNow()) > 3 ? 40 : -40;
    await mouse("mousePressed", h.x, h.y);
    for (let i = 1; i <= 4; i++) { await mouse("mouseMoved", h.x, h.y + (dy * i) / 4); await sleep(120); }
    const mid = await modelF(), drawn = (await stage())?.floors ?? 0;
    await mouse("mouseReleased", h.x, h.y + dy); await sleep(800);
    const after = await modelF(), kept = await floorsNow();
    check(before !== null && mid === before && drawn !== before, "the model holds the kept scheme while the roof is dragged", `model ${before} → ${mid} floors, drawing at ${drawn}`);
    check(after === kept && kept === drawn, "and follows when the hand lets go", `model ${after}, kept ${kept}`);
  }
  // THE DESIGN PANEL (kit/DesignPicker.tsx): the card is the deal, the design is under the drawing in five choices of
  // pictures, each with what is chosen in it
  {
    const card = await js(`return [...document.querySelectorAll(".pf-bench .pf-lever-head .pf-lever-k")].map((e) => __pt.norm(e.textContent));`);
    check(card.length <= 6 && !card.includes("Look"), "the card holds the deal: no Look lever, six levers at most", card.join(" · "));
    const steps = await js(`return [...document.querySelectorAll(".pf-design .dp-step span")].map((e) => __pt.norm(e.textContent));`);
    check(steps.join("|") === "Design|Shape|Street level|Materials|Rooftop", "the design's five choices are under the drawing", steps.join(" · "));
    const click = async (sel, name, at) => { const hit = await js(`const b = [...document.querySelectorAll(${S(sel)})].find((e) => !e.disabled && __pt.norm((${S(at ?? "")} ? e.querySelector(${S(at ?? "b")}) : e)?.textContent) === ${S(name)}); if (!b) return false; b.click(); return true;`); await sleep(500); return hit; };
    const stepTo = (name) => click(".pf-design .dp-step", name, "span");
    const cards = () => js(`return [...document.querySelectorAll(".pf-design .dp-card")].filter((e) => !e.disabled).map((e) => __pt.norm(e.querySelector("b")?.textContent));`);
    const kept = () => st(`g.holdings[${S(bbl)}]?.devDraft?.design ?? {}`);
    const priced = () => js(`return __pt.norm(document.querySelector(".pf-strip")?.innerText ?? "");`);
    const p0 = await priced();
    const best = await cards();
    check(best.length >= 3 && best[0] === "Picked for you", "Best here opens with the one picked for you and what suits the lot", best.join(" · "));
    for (const g of ["Modern", "Historic"]) { await click(".pf-design .bd-tab", g); check((await cards()).length >= 2, `${g} has designs for this lot`, (await cards()).join(" · ")); }
    await click(".pf-design .bd-tab", "Best here");
    check(await click(".pf-design .dp-card", best[1], "b") && !!(await kept()).facade, "a design is picked by its card", JSON.stringify(await kept()));
    await screen("studio-design", ".pf");
    if ((await kept()).kit) {
      // a whole design: three of each, and any goes with any
      for (const [name, at] of [["Shape", 2], ["Street level", 3], ["Materials", 4]]) {
        await stepTo(name);
        const three = await cards();
        check(three.length === 3, `${name} has three`, three.join(" · "));
        await click(".pf-design .dp-card", three[1], "b");
        check((await kept()).kit?.split(":")[at] === "2", `and the second is kept`, (await kept()).kit);
      }
    }
    await stepTo("Rooftop");
    if (await click(".pf-design .dp-card", "Garden", "b")) {
      check(/garden1$/.test((await kept()).kit ?? ""), "a rooftop is picked by its card", (await kept()).kit);
      await screen("studio-design-rooftop", ".pf");
    } else note("no garden on this roof");
    check((await priced()) === p0, "and none of it changed the price", `${p0} → ${await priced()}`);
    await stepTo("Street level");
    if (/Office|Multifamily/.test(use ?? "")) check((await js(`return document.querySelectorAll(".pf-design .pf-choice").length;`)) === 3, "shops or not is chosen with the street level");
    await stepTo("Design");
    if (await click(".pf-design .bd-chip", "Surprise me")) check(await click(".pf-room-acts button", "↶ Undo"), "a surprise can be undone");
    await click(".pf-design .dp-card", "Picked for you", "b");
    // A LANDMARK: the roof raised by the keys until one stands, one kept, then the street's choice, and the roof back
    const lmN = () => js(`const b = [...document.querySelectorAll(".pf-design .bd-tab")].find((e) => /^Landmarks/.test(__pt.norm(e.textContent))); return !!b && !b.disabled;`);
    const fl0 = await floorsNow();
    for (let i = 0; i < 40 && !(await lmN()); i++) if (!(await key('.pf-st-h[aria-label="Height in floors"]', "ArrowUp"))) break;
    if (await lmN()) {
      await click(".pf-design .bd-tab", "Landmarks"); await sleep(1000);
      const lm = (await cards())[0];
      await click(".pf-design .dp-card", lm, "b");
      check(!!(await kept()).signature, "a landmark is picked by its card", `${lm} → ${(await kept()).signature}`);
      await screen("studio-design-landmark", ".pf");
      await click(".pf-design .bd-tab", "Best here"); await click(".pf-design .dp-card", "Picked for you", "b");
      check(!(await kept()).signature, "and the street's choice takes it off");
      note(`landmark: ${lm} at ${await floorsNow()} floors`);
    } else note(`no landmark fits this lot (raised to ${await floorsNow()} floors)`);
    for (let i = 0; i < 45 && (await floorsNow()) > fl0; i++) await key('.pf-st-h[aria-label="Height in floors"]', "ArrowDown");
    // the forms and the player's own steps are under Shape, and say they are priced
    await stepTo("Shape");
    const names = await js(`return { forms: [...document.querySelectorAll(".pf-shape-form b")].map((e) => __pt.norm(e.textContent)), chips: [...document.querySelectorAll(".pf-shape-chip")].map((e) => __pt.norm(e.textContent)) };`);
    const clash = names.chips.filter((c) => names.forms.some((f) => f.toLowerCase().includes(c.toLowerCase()) || c.toLowerCase().includes(f.toLowerCase())));
    check(names.forms.length >= 1 && !clash.length, "the forms are under Shape, and no starting point for your own steps shares a name with one", clash.join(", "));
  }
  if (check(await floorsNow() >= 4, "the scheme the purse carries is tall enough to step", `${await floorsNow()} floors`) && check(await js(`return !!document.querySelector(".pf-shape-chip");`), "the Shape row is under the drawing")) {
    // (the pointer off the form cards first: one resting on a card tries that form on, and its receipt would stand in for the step's)
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5, button: "none", buttons: 0 }, 90000); await sleep(300);
    await chip("Add a step"); await chip("Add a step");
    // (read at once: a receipt stands four seconds)
    const rcpt = await js(`return __pt.norm(document.querySelector(".pf-rcpt.on")?.innerText ?? "");`);
    const s3 = await stackNow();
    const widths = await js(`return new Set([...document.querySelectorAll(".pf-st-floor")].map((r) => Math.round(r.getBBox().width))).size;`);
    const open = await js(`return [...document.querySelectorAll(".pf-bench .pf-lever-head")].filter((h) => h.getAttribute("aria-expanded") === "true").length;`);
    check(s3.length === 3 && open === 0, "three tiers are drawn without opening a lever", `${JSON.stringify(s3)} · ${open} levers open`);
    check(widths >= 2, "the section draws the steps: storeys of more than one width", `${widths} width(s)`);
    check(/Steps/.test(rcpt), "a step prints its receipt", rcpt);
    await inside("stepped");
    // the lowest step line, dragged down a floor with the mouse
    const line = await js(`document.querySelector(".pf-studio-svg").scrollIntoView({ block: "center" });
      const r = document.querySelector(".pf-st-step .pf-st-grip")?.getBoundingClientRect(), f = document.querySelector(".pf-st-floor")?.getBoundingClientRect();
      return r && f ? { x: r.x + r.width / 2, y: r.y + r.height / 2, per: f.height } : null;`);
    if (check(!!line, "a step line is there to drag") && s3[0]?.floors > 1) {
      await mouse("mousePressed", line.x, line.y);
      for (let i = 1; i <= 4; i++) { await mouse("mouseMoved", line.x, line.y + (i / 4) * Math.max(4, line.per * 1.2)); await sleep(80); }
      await mouse("mouseReleased", line.x, line.y + Math.max(4, line.per * 1.2)); await sleep(600);
      const s4 = await stackNow();
      check(s4.length === 3 && s4[0].floors < s3[0].floors, "dragging a step line down moves the step", `${s3[0].floors} → ${s4[0]?.floors} floors in the base`);
    }
    // THE KEYBOARD: the roof a floor down, the picked tier a foot further back
    const fk = await floorsNow();
    check(await key('.pf-st-h[aria-label="Height in floors"]', "ArrowDown") && (await floorsNow()) === fk - 1, "an arrow key on the roof handle moves it a floor", `${fk} → ${await floorsNow()}`);
    const sk = await stackNow();
    const which = await js(`const m = document.querySelector(".pf-st-h-tier")?.getAttribute("aria-label")?.match(/Tier (\\d+)/); return m ? +m[1] - 1 : -1;`);
    if (which > 0 && await key(".pf-st-h-tier", "ArrowLeft")) {
      const sk2 = await stackNow();
      // (a tier already as far back as the lot lets it go stays where it is)
      check(sk2[which]?.insetFt === sk[which].insetFt + 1 || sk2[which]?.insetFt === sk[which].insetFt, "an arrow key on a tier's handle steps it back a foot", `${sk[which].insetFt} → ${sk2[which]?.insetFt} ft`);
      note(`tier ${which + 1}: back ${sk[which].insetFt} → ${sk2[which]?.insetFt} ft by the keyboard`);
    }
    await inside("after the keyboard");
    // A FORM POINTED AT IS TRIED ON, NOT KEPT: the receipt says what it would do, and
    // moving off (or pressing a key meanwhile) leaves the kept building as it was
    const formNow = () => st(`g.holdings[${S(bbl)}]?.devDraft?.design?.form ?? ""`);
    const fc = await js(`const b = document.querySelectorAll(".pf-shape-form")[1]; if (!b) return null; b.scrollIntoView({ block: "center" });
      const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 };`);
    if (fc) {
      const was = await formNow(), fl0 = await floorsNow();
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: fc.x, y: fc.y, button: "none", buttons: 0 }, 90000); await sleep(700);
      const tried = await js(`return __pt.norm(document.querySelector(".pf-rcpt")?.innerText ?? "");`);
      check(/^Trying: .*Form/.test(tried), "pointing at a form tries it on the drawing", tried);
      await key('.pf-st-h[aria-label="Height in floors"]', "ArrowUp"); await key('.pf-st-h[aria-label="Height in floors"]', "ArrowUp");
      await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 5, y: 5, button: "none", buttons: 0 }, 90000); await sleep(500);
      check((await formNow()) === was, "a form only pointed at is not kept", `${was || "plain"} → ${(await formNow()) || "plain"}`);
      note(`form pointed at: ${tried} · floors ${fl0} → ${await floorsNow()}`);
      for (let i = 0; i < 3 && (await floorsNow()) > fl0; i++) await key('.pf-st-h[aria-label="Height in floors"]', "ArrowDown");
    }
    await screen("studio-stepped", ".pf");
  }
  // (steps give up floor area, and the bank sizes its loan on the building it is shown: the cheque can go up)
  for (let i = 0; i < 10 && await shortNow(); i++) await dragRoof0(45, 3, "down again, stepped");

  // YOUR MARKET STUDY: the street's rents, then your months and your cap
  const typeIn = (label, v) => js(`const i = document.querySelector('input[aria-label="${label}"]'); if (!i) return false; i.scrollIntoView({ block: "center" }); i.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, ${S(String(v))});
    i.dispatchEvent(new Event("input", { bubbles: true })); i.blur(); return true;`);
  // (the study is a lever from Phase 1 on; before it, the form is always open)
  if (!(await js(`return !!document.querySelector('input[aria-label="Months to let"]');`))) await lever("Market study");
  // THE EVIDENCE BESIDE THE BOXES (BUILD_DESK_PLAN Phase 3): the leases of the main use open
  // with the form; the new buildings and the sales open under the months and the cap
  const folds = await js(`return [...document.querySelectorAll(".pf-yours .pf-comps-t")].map((b) => ({ t: __pt.norm(b.textContent), open: b.getAttribute("aria-expanded") === "true" }));`);
  check(folds.filter((f) => /leases signed nearby/.test(f.t) && f.open).length === 1, "one lease sheet is open before a rent is typed", folds.map((f) => f.t).join(" | "));
  for (const name of ["New buildings nearby", "Buildings sold nearby"]) {
    const got = await js(`const b = [...document.querySelectorAll(".pf-yours .pf-comps-t")].find((x) => __pt.norm(x.textContent).includes(${S(name)}));
      if (!b) return null; b.scrollIntoView({ block: "center" }); if (b.getAttribute("aria-expanded") !== "true") b.click();
      await new Promise((r) => setTimeout(r, 400));
      const box = b.closest(".pf-comps"), wrap = box.querySelector(".pf-comps-wrap");
      return { rows: box.querySelectorAll("tbody tr").length, none: __pt.norm(box.querySelector(".pf-fx-note")?.textContent ?? ""), over: wrap ? wrap.scrollWidth - wrap.clientWidth : 0 };`);
    check(!!got && (got.rows > 0 || !!got.none), `"${name}" opens to the record, or says there is none`, got ? `${got.rows} rows ${got.none}` : "no such sheet");
    if (got) { check(got.over <= 1, `"${name}" fits its card`, `${got.over}px over`); note(`${name}: ${got.rows ? got.rows + " rows" : got.none}`); }
  }
  const bank = await js(`return __pt.norm(document.querySelector(".pf-yours-bank")?.innerText ?? "");`);
  if (bank) { check(/^The bank/.test(bank) && /\$[\d.,]+|\d+% let/.test(bank), "the bank's own view is a figure, beside yours", bank); note(`bank: ${bank}`); }
  check(!!(await tap(`/^Use today's street rents/`, file)), "the study offers today's street rents"); await sleep(400);
  check(await typeIn("Months to let", 12) && await typeIn("Exit cap", 6), "the study takes months to let and an exit cap"); await sleep(500);
  const strip = () => js(`return __pt.norm(document.querySelector(".pf-strip-figs")?.innerText ?? "");`);
  const study = await strip();
  check(/Yield on cost \d/.test(study) && /Profit [−$]/.test(study), "the strip shows the returns once the study is in", study);
  // A RECEIPT FOR A CHANGE: step the quality up and read what it did, then put it back
  if (await lever("Quality")) {
    const tierNow = await js(`return __pt.norm(document.querySelector(".pf-bench .pf-choice.on b")?.textContent ?? "");`);
    const other = await js(`const b = [...document.querySelectorAll(".pf-bench .pf-choice")].find((x) => !x.classList.contains("on")); if (!b) return null; b.click(); return __pt.norm(b.querySelector("b")?.textContent ?? "");`);
    await sleep(500);
    const rcpt = await js(`return __pt.norm(document.querySelector(".pf-rcpt.on")?.innerText ?? "");`);
    check(!!other && /Quality: /.test(rcpt) && /cost [+−]\$/.test(rcpt), "a change prints its receipt: what moved and by how much", rcpt);
    note(`receipt: ${rcpt}`);
    await js(`const b = [...document.querySelectorAll(".pf-bench .pf-choice")].find((x) => __pt.norm(x.querySelector("b")?.textContent ?? "") === ${S(tierNow)}); b?.click(); return true;`);
    await sleep(300); await lever("Quality");
  }
  await screen("studio-study", ".pf");

  // BREAK GROUND, with whatever loan the desk quotes
  const plan = await st(`(() => { const d = g.holdings[${S(bbl)}]?.devDraft; return d ? { floors: d.floors, use: d.use, tiers: d.design?.stack?.length ?? 0 } : null; })()`);
  const why = await js(`const b = document.querySelector(".pf-ground"); return b?.disabled ? __pt.norm(b.textContent) : null;`);
  if (!check(!why, "the scheme can break ground with $25M", why ?? "")) return;
  await js(`const b = document.querySelector(".pf-ground"); b.scrollIntoView({ block: "center" }); b.click(); return true;`); await sleep(1200);
  const job = await st(`(() => { const d = g.developments[${S(bbl)}]; return d ? { commitment: d.commitment, floors: d.floors, use: d.use } : null; })()`);
  if (!check(!!job, "ground breaks", await st(`s.toast?.text ?? ""`))) return;
  note(`building ${job.floors} floors of ${job.use} (drawn: ${plan?.floors} of ${plan?.use}) · loan ${(job.commitment / 1e6).toFixed(2)}M`);
  check(!plan || job.floors === plan.floors, "the job is the scheme that was drawn", `${plan?.floors} drawn, ${job.floors} building`);
  const drawnTiers = (await st(`g.developments[${S(bbl)}]?.design?.stack?.length ?? 0`));
  if (plan?.tiers) check(drawnTiers === plan.tiers, "the job keeps the steps that were drawn", `${plan.tiers} drawn, ${drawnTiers} building`);

  // THREE MONTHS OF THE JOB, the money checked, then the file read
  const ctx = { tape: [], nwShare: 0.03 };
  ctx.last = await snap(false);
  for (let i = 0; i < 3; i++) await monthChecked(ctx);
  await js(`window.__store.getState().openProperty(${S(bbl)}, "build"); return true;`); await sleep(1500);
  await screen("studio-job", ".pf");
  const text = await js(`return __pt.norm(${file}?.innerText ?? "");`);
  check(!/Vacant land/.test(text), "a running job is not called vacant land", text.slice(0, 200));
  check(!/Free and clear/.test(text), "a running job is not called free and clear");
  if (job.commitment > 0) check(!/\$0 at \d/.test(text) && /drawn of/.test(text), "the construction loan reads what is drawn of what is committed", (text.match(/Construction loan.{0,80}/) ?? [""])[0]);
  check(/Under construction/.test(text), "the file says the lot is under construction");
  // THE JOB IS A SCREEN (BUILD_DESK_PLAN Phase 4): the bench states the job in four groups, from the
  // record; the calendar marks the groundbreak, today, the delivery and the day the loan falls due
  const bench = await js(`const b = document.querySelector(".pf-job"); if (!b) return null;
    const money = (t) => { const m = /\\$([\\d.,]+)([KM]?)/.exec(t ?? ""); return m ? +m[1].replace(/,/g, "") * (m[2] === "M" ? 1e6 : m[2] === "K" ? 1e3 : 1) : null; };
    const row = (k) => [...b.querySelectorAll(".pf-job-row")].find((r) => __pt.norm(r.querySelector("span")?.textContent ?? "") === k);
    return { heads: [...b.querySelectorAll(".pf-job-h")].map((h) => __pt.norm(h.textContent)), budget: money(row("Budget")?.querySelector("b")?.textContent),
      drawn: money(row("Loan drawn")?.querySelector("b")?.textContent), title: __pt.norm(document.querySelector(".pf-bench-h")?.textContent ?? ""),
      drawer: [...document.querySelectorAll(".pf-job button, .pf-next-bench .btn")].some((x) => /job in full/i.test(x.textContent)),
      setbacks: __pt.norm(row("Delays and changes")?.querySelector("b")?.textContent ?? ""), logged: b.querySelectorAll(".pf-job-log li").length };`);
  const rec = await st(`(() => { const d = g.developments[${S(bbl)}]; return d ? { cost: d.costTotal, owed: d.loanBalance, commitment: d.commitment, start: d.startM, deliver: d.deliverM, events: d.events, log: d.setbackLog ? d.setbackLog.length : null, said: d.said ?? null,
    gc: d.gc ?? null, gcBid: d.gcBid ?? null, kinds: (d.setbackLog ?? []).map((x) => x.kind), over: (d.setbackLog ?? []).reduce((a, x) => a + (x.overrun ?? 0), 0) } : null; })()`);
  if (check(!!bench && !!rec, "a running job has its own bench", bench ? "" : "no .pf-job")) {
    check(bench.heads.filter((h) => h !== "What you said").join() === "Money,Time,People,Space", "the job bench states the money, the time, the people and the space", bench.heads.join());
    check(bench.title === "The job" && !bench.drawer, "the bench is the job, with no drawer behind it", bench.title);
    const near = (a, b) => a !== null && Math.abs(a - b) <= Math.max(6000, Math.abs(b) * 0.006);
    check(near(bench.budget, rec.cost), "the bench's budget is the job's", `${bench.budget} shown, ${rec.cost} on the record`);
    if (rec.commitment > 0) check(near(bench.drawn, rec.owed), "the bench's loan is what the job owes", `${bench.drawn} shown, ${rec.owed} on the record`);
    // row 4.5: every setback is on the record with its date, and the bench lists each one
    check(rec.log === rec.events, "the job's record dates every setback", `${rec.log} dated, ${rec.events} counted`);
    check(bench.logged === rec.events && (rec.events > 0 ? bench.setbacks === `${rec.events} so far` : bench.setbacks === "none so far"),
      "the bench lists each setback the record holds", `${bench.logged} listed, "${bench.setbacks}", ${rec.events} on the record`);
    // THE PLAN'S PRICE IS THE CONTRACT'S (contractors.ts tenderQuote, signContract): the job has its builder from
    // day one, the contract itself is no setback, and the budget is the plan's plus only the dated overruns
    check(rec.gc !== null && rec.gcBid !== null && !rec.kinds.includes("bid"), "the contract was signed at the groundbreak, at the plan's bid", `builder ${rec.gc}, bid ${rec.gcBid}, setbacks ${rec.kinds.join() || "none"}`);
    if (rec.said) check(Math.abs(rec.cost - (rec.said.cost + rec.over)) <= 1, "the job's budget is the plan's, plus only its dated overruns", `${rec.cost} against ${rec.said.cost} + ${rec.over}`);
  }
  // WHAT YOU SAID IS KEPT WITH THE JOB (Phase 5.1): the budget and the programme of the groundbreak, and the study if one was written
  if (check(!!rec?.said && rec.said.startM === rec.start && rec.said.cost > 0 && rec.said.months > 0, "the job keeps the budget and the programme it broke ground on", JSON.stringify(rec?.said ?? null).slice(0, 120))) {
    const group = await js(`const h = [...document.querySelectorAll(".pf-job-h")].find((x) => /What you said/.test(x.textContent)); return h ? __pt.norm(h.parentElement.textContent) : null;`);
    if (rec.said.study) {
      check(!!group && /95% let in/.test(group) === (rec.said.study.leaseUpM !== undefined) && /Exit cap/.test(group) === (rec.said.study.cap !== undefined),
        "the bench shows the study that was kept", (group ?? "no group").slice(0, 140));
      note(`study kept: ${JSON.stringify(rec.said.study)}${rec.said.yours ? ` · worth ${Math.round(rec.said.yours.value / 1e4) / 100}M` : ""}`);
    } else check(group === null, "no study written, none shown", (group ?? "").slice(0, 80));
  }
  // A BUILDING SITE IS NOT A CAR PARK: the file's NOI and its money card drop the takings once ground breaks
  const site = await js(`const tile = [...document.querySelectorAll(".pf-vital, .pf-vitals > *")].find((v) => /^NOI/.test(__pt.norm(v.textContent)));
    const card = [...document.querySelectorAll(".pf-card")].find((c) => /^Income/.test(__pt.norm(c.querySelector(".pf-h")?.textContent ?? "")));
    return { tile: __pt.norm(tile?.textContent ?? ""), card: __pt.norm(card?.textContent ?? "") };`);
  const books = await st(`(() => { const h = g.holdings[${S(bbl)}]; return h ? (h.noi12 ?? []).slice(-1)[0] ?? null : null; })()`);
  check(/building site/.test(site.tile) && !/car park/.test(site.tile), "the NOI tile reads the lot as a building site", site.tile.slice(0, 80));
  check(!/Parking income/.test(site.card) && /Tax and insurance/.test(site.card), "the money card carries the tax and no parking income", site.card.slice(0, 120));
  check(books !== null && books <= 0, "the ledger booked no car park income on the site this month", String(books));
  const cal = await js(`const c = document.querySelector(".pf-jobcal"); if (!c) return null;
    const x = (el) => { const q = el.getBoundingClientRect(), a = c.querySelector(".pf-jobcal-axis").getBoundingClientRect(); return (q.left - a.left) / a.width; };
    return { pins: [...c.querySelectorAll(".pf-pin")].map((p) => ({ t: __pt.norm(p.textContent), x: x(p) })), now: c.querySelector(".pf-jobcal-now") ? x(c.querySelector(".pf-jobcal-now")) : null };`);
  if (check(!!cal, "a running job has its calendar")) {
    const names = cal.pins.map((p) => p.t.split(" · ")[0]);
    check(names.includes("Ground broke") && names.includes("Delivers") && cal.now !== null && (rec.commitment > 0 ? names.includes("Loan due") : true),
      "the calendar marks the groundbreak, today, the delivery and the day the loan falls due", names.join(", "));
    const dl = cal.pins.find((p) => p.t.startsWith("Delivers"));
    check(!!dl && cal.now > 0 && cal.now < dl.x, "today stands between the groundbreak and the delivery", `today ${cal.now?.toFixed(3)}, delivery ${dl?.x.toFixed(3)}`);
  }
});

if (has("eval")) {
  if (!townUp) { await newGame(TOWN, SEED, CASH_M); townUp = true; }
  const { readFileSync } = await import("node:fs");
  console.log(JSON.stringify(await js(readFileSync(flag("eval"), "utf8"), 120000), null, 1));
  await shot("eval");
  // a developer's tool: profile one more script and print where the time went
  if (has("profile")) await profiled("--profile", async () => console.log(JSON.stringify(await js(readFileSync(flag("profile"), "utf8"), 180000), null, 1)));
}

finished = true;
report();
const failed = results.some((r) => r.fails.length);
killAll();
process.exit(failed ? 1 : 0);
