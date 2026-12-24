// The real screens in a browser with the desktop's engine behind them (tools/breakage/native). Test script only.
//   const u = await openUi(); await u.newGame(...); u.page is a Playwright page.
// Needs: dist/broadway-and-wall.html (vite build, package/build-onefile.mjs), dist/engine-rs-typed (wasm-bindgen --target web),
// and BW_NATIVE=<path of the bw_native program>. window.ipc is given to the page as the desktop's web view gives it.
import { spawn } from "node:child_process"; import { createServer } from "node:http"; import { readFileSync, existsSync } from "node:fs"; import { createRequire } from "node:module"; import { join, extname } from "node:path"; import { fileURLToPath } from "node:url"; import { createInterface } from "node:readline";
const DIST = join(fileURLToPath(new URL("../../dist/", import.meta.url)));
const { chromium } = createRequire(import.meta.url)(process.env.PW ?? "/opt/node-tools/node_modules/playwright");
/** `slow`: milliseconds every engine answer is held back, to act while one is out. */
export async function openUi({ slow = 0, query = "" } = {}) {
  const eng = spawn(process.env.BW_NATIVE, [], { stdio: ["pipe", "pipe", "pipe"] });
  const u = { errors: [], panics: [], calls: [], slow, eng };
  eng.stderr.on("data", (d) => { if (!String(d).startsWith("thread")) u.panics.push(String(d).slice(0, 400)); else u.panics.push(String(d).slice(0, 400)); });
  const srv = createServer((q, r) => { const p = join(DIST, decodeURIComponent(new URL(q.url, "http://x").pathname)); if (!p.startsWith(DIST) || !existsSync(p)) return r.writeHead(404).end(); r.writeHead(200, { "Content-Type": { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".css": "text/css" }[extname(p)] ?? "application/octet-stream" }).end(readFileSync(p)); });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on("crash", () => u.errors.push("page crashed")); page.on("close", () => { u.gone = true; }); browser.on("disconnected", () => { u.gone = "browser"; });
  page.on("pageerror", (e) => u.errors.push(String(e.stack ?? e).slice(0, 500)));
  page.on("console", (m) => { if (m.type() === "error" && !/404|Failed to load/.test(m.text())) u.errors.push("console: " + m.text().slice(0, 400)); });
  const reply = (s) => page.evaluate((d) => document.dispatchEvent(new CustomEvent("message", { detail: d })), s).catch(() => {});
  let chain = Promise.resolve();
  createInterface({ input: eng.stdout, crlfDelay: Infinity }).on("line", (l) => { chain = chain.then(async () => { if (u.slow) await new Promise((r) => setTimeout(r, u.slow)); await reply(l); }); });
  await page.exposeFunction("__toEngine", (s) => {
    const m = JSON.parse(s);
    if (m.t === "eng-hello" || m.t === "ready") reply(JSON.stringify({ t: "eng-ready", on: true, batchReads: false }));
    else if (m.t === "city-up?") reply(JSON.stringify({ t: "city-up" }));
    else if (m.t === "eng") { if (!m.read) u.calls.push(m.call + " " + String(m.a).slice(0, 40)); eng.stdin.write(s.replace(/[\r\n]/g, " ") + "\n"); }
    else if (m.t === "eng-reads") for (const c of m.calls) eng.stdin.write(c + "\n");
  });
  await page.addInitScript(() => { window.ipc = { postMessage: (s) => window.__toEngine(s) }; });
  u.page = page; u.url = `http://127.0.0.1:${srv.address().port}/broadway-and-wall.html${query}`;
  u.st = (f, a) => page.evaluate(([src, a]) => (0, eval)("(" + src + ")")(window.__store.getState(), a), [f.toString(), a]);
  u.close = async () => { await browser.close().catch(() => {}); srv.close(); eng.kill(); };
  await page.goto(u.url);
  return u;
}
/** The setup page to a playing game, as a player does it. `opts`: the setup buttons to press by their words. */
export async function newGame(u, { opts = ["Hamlet"], seed = 7, cash = "" } = {}) {
  const p = u.page;
  await p.waitForSelector("button:has-text('Break ground')", { timeout: 60000 }); await p.waitForTimeout(1200);
  for (const o of opts) await p.locator("button", { hasText: new RegExp("^" + o.replace(/[$.]/g, "\\$&")) }).first().click();
  if (cash) { await p.fill("#setup-cash", String(cash)); await p.locator("#setup-cash").blur(); }
  if (await p.locator("#setup-seed-in").count()) { await p.fill("#setup-seed-in", String(seed)); await p.locator("#setup-seed-in").blur(); }
  await p.waitForTimeout(300); await p.locator("button", { hasText: "Break ground" }).first().click();
  await p.waitForFunction(() => window.__store.getState().phase === "playing" && !!window.__store.getState().game, null, { timeout: 90000 });
}
export const month = async (u, n = 1) => { for (let i = 0; i < n; i++) { await u.page.evaluate(async () => { const s = window.__store.getState(); await s.advance({ quiet: true }); }); await quiet(u); } };
/** Nothing out in the engine, nothing waiting. */
export const quiet = (u) => u.page.waitForFunction(() => { const s = window.__store.getState(); return !s.ticking && !s.advancing; }, null, { timeout: 60000 });
export const save = (u, f) => u.page.screenshot({ path: f });
/** Letters and calls are left for later until none covers the page. */
export async function later(u) { for (let i = 0; i < 14; i++) { const b = u.page.locator("button:visible", { hasText: /^(Decide later|Later|Close|Not now|Dismiss|OK|Got it)$/ }); if (!await b.count()) return; await b.first().click({ timeout: 700 }).catch(() => {}); await u.page.waitForTimeout(120); } }
