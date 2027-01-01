#!/usr/bin/env node
// DEV BRIDGE: the game in the Godot window where the desktop web view cannot run (godot_wry needs
// GTK set up from Rust on Linux, which Godot never does). Godot runs under Xvfb with
// --ws-bridge=PORT; the real page (the one-file build) runs in Playwright's Chromium with
// ?godot=ws://127.0.0.1:PORT, so both sides trade exactly the messages the desktop app trades.
// Each shot is the Godot window with the page (transparent where the map shows) laid over it.
//
//   DISPLAY=:77 node tools/godot-web.mjs --project=/tmp/gw --out=/tmp/shots/run [--steps=steps.mjs]
//
// --project  a dev project made by tools/shell-dev.sh
// --page     the one-file build (default broadway-and-wall/dist/broadway-and-wall.html)
// --renderer forward_plus (default, as shipped) or gl_compatibility: far lighter, for runs that test and do not look
// --graphics the game's Graphics setting (low to ultra) the page starts with
// --steps    a module exporting `default async ({ page, shot, store, wait }) => {}`; without it the
//            run waits for play to start and takes one shot
// --live prints the log as it comes
// Needs: Xvfb on $DISPLAY, ImageMagick (import, composite), Playwright's Chromium.
import { spawn, execFileSync } from "node:child_process";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
// (the container's own Playwright, found as a CommonJS module wherever this runs)
const { chromium } = createRequire(import.meta.url)("playwright");

const HERE = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, "").split("=");
  return [k, v.length ? v.join("=") : "1"];
}));
const W = Number(args.w ?? 1600), H = Number(args.h ?? 900);
const PORT = Number(args.port ?? 8765);
const project = resolve(args.project ?? "/tmp/gw");
const pageFile = resolve(args.page ?? resolve(HERE, "../../../dist/broadway-and-wall.html"));
const out = resolve(args.out ?? "/tmp/godot-web/shot");
mkdirSync(dirname(out), { recursive: true });
if (!process.env.DISPLAY) throw new Error("set DISPLAY (Xvfb)");

const log = [];
if (args.live) log.push = function (...l) { for (const x of l) console.log(x); return Array.prototype.push.apply(this, l); };
const godot = spawn("godot", [...(args.renderer ? ["--rendering-method", args.renderer] : []), "--path", project, "--resolution", `${W}x${H}`, "--position", "0,0", "--", `--ws-bridge=${PORT}`, "--ipc-log"],
  { stdio: ["ignore", "pipe", "pipe"] });
const sink = (b) => { for (const l of String(b).split("\n")) if (l.trim()) log.push(l); };
godot.stdout.on("data", sink); godot.stderr.on("data", sink);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 120000, step = 250) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await f()) return true; await wait(step); }
  return false;
};
// Godot listens once its scene is ready
await until(() => log.some((l) => l.includes("CITY loaded") || l.includes("SCRIPT ERROR")), 90000);

const browser = await chromium.launch({ channel: "chromium" });   // (the slim headless build reports false mouse steps while the cursor is held)
const page = await browser.newPage({ viewport: { width: W, height: H } });
page.on("console", (m) => log.push(`PAGE ${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => log.push(`PAGE ERROR: ${e.message}`));
// the page and, as the app has it, its engine beside it (`node tools/engine-rs.mjs --typed-web` makes it)
const typed = resolve(HERE, "../../../public/engine-rs-typed"), own = existsSync(resolve(typed, "engine_rs_bg.wasm"));
const web = createServer((req, res) => {
  const name = new URL(req.url, "http://x").pathname;
  const f = name === "/index.html" ? pageFile : /^\/engine-rs-typed\/[\w.]+$/.test(name) ? resolve(typed, name.slice(17)) : "";
  if (!f || !existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : "application/wasm" }).end(readFileSync(f));
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
if (args.graphics) await page.addInitScript((g) => { try { localStorage.setItem("bw:graphics", g); } catch { /* none */ } }, args.graphics);
// a first start stands on the title page: a step that asks for the setup page is taken through it
await page.addLocatorHandler(page.locator(".title-go", { hasText: "New game" }), (go) => go.click());
await page.goto(`http://127.0.0.1:${web.address().port}/index.html?${own ? "iface=rs&" : ""}godot=ws://127.0.0.1:${PORT}`);

const store = (expr) => page.evaluate((e) => {
  // eslint-disable-next-line no-new-func
  return Function("s", `return (${e})`)(window.__bw.getState());
}, expr);
let n = 0;
const shot = async (name = `${++n}`) => {
  await wait(Number(args.settle ?? 1500));
  const pg = `${out}_${name}.page.png`, gd = `${out}_${name}.godot.png`, both = `${out}_${name}.png`;
  await page.screenshot({ path: pg, omitBackground: true });
  // Godot's own frame (a grab of the X screen goes stale under Xvfb's software Vulkan)
  const done = page.evaluate((p) => new Promise((res) => {
    const on = (ev) => { const m = JSON.parse(ev.detail); if (m.t === "_shot_done") { document.removeEventListener("message", on); res(true); } };
    document.addEventListener("message", on);
    window.__godotDev(JSON.stringify({ t: "_shot", path: p }));
  }), gd);
  const t0 = Date.now();
  const got = await Promise.race([done, wait(90000).then(() => false)]);
  log.push(`HARNESS godot frame ${got ? "saved" : "TIMED OUT"} in ${Date.now() - t0} ms`);
  if (!got) throw new Error("Godot did not save its frame");
  execFileSync("composite", [pg, gd, both]);
  console.log("SHOT", both);
  return both;
};

let ok = true;
try {
  if (args.steps) {
    const steps = (await import(pathToFileURL(resolve(args.steps)).href)).default;
    await steps({ page, shot, store, wait, until, log });
  } else {
    ok = await until(async () => (await store("s.phase")) === "playing", 180000, 1000);
    await wait(8000);
    await shot("playing");
  }
} catch (e) {
  ok = false;
  console.error("STEPS FAILED:", e);
} finally {
  writeFileSync(`${out}.log`, log.join("\n"));
  await browser.close();
  web.close();
  godot.kill();
}
const bad = log.filter((l) => /SCRIPT ERROR|PAGE ERROR|Parse Error/.test(l));
console.log(bad.length ? `PROBLEMS:\n${bad.slice(0, 20).join("\n")}` : "no script or page errors", `(log: ${out}.log)`);
process.exit(ok && !bad.length ? 0 : 1);
