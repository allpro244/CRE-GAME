#!/usr/bin/env node
// THE CLICK TEST WITHOUT WINDOWS (src/godot/benchClicks.ts, godot/bench.gd; the owner's PC runs tools/bench.ps1).
// Godot and the one-file page run as in godot-web.mjs, over the dev bridge; this answers each click the
// page asks for with Chromium's own mouse input and writes the same <out>.clicks.csv the Windows launcher writes, so
// the page, Godot, the engine and the report are the real ones and only the mouse is not.
// It proves the test runs and compares one build with another. Its times are not the owner's PC.
//
//   node tools/clicks-web.mjs --project=/tmp/godot-dev --out=/tmp/clicks/run [--size=giant] [--dev=metropolis]
//
// --project  a dev project made by tools/shell-dev.sh, with engine-gd in addons/engine_gd
// --page     the one-file build (default broadway-and-wall/dist/broadway-and-wall.html)
// --draw     let Godot draw the city (software Vulkan, needs Xvfb on $DISPLAY); without it Godot runs headless
// --only     only these parts of the test, comma-separated (benchClicks.ts)
// --slow     slow the page's processor by this factor (Chromium's CPU throttling)
// --reads    who answers the screens' reads. "page" (default): the page's own engine, as the desktop app ships it
//            (iface/runtime.ts modeAsked; needs public/engine-rs-typed, `node tools/engine-rs.mjs --typed-web`).
//            "godot": the engine in Godot's process, by message
import { spawn } from "node:child_process";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createServer } from "node:http";
const { chromium } = createRequire(import.meta.url)("playwright");

const HERE = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(process.argv.slice(2).map((a) => {
  const [k, ...v] = a.replace(/^--/, "").split("=");
  return [k, v.length ? v.join("=") : "1"];
}));
const W = Number(args.w ?? 2560), H = Number(args.h ?? 1440), PORT = Number(args.port ?? 8766);
const out = resolve(args.out ?? "/tmp/clicks/run");
const json = `${out}.json`, ask = `${json}.click`, csv = `${out}.clicks.csv`;
mkdirSync(dirname(out), { recursive: true });
for (const f of [json, ask]) rmSync(f, { force: true });
writeFileSync(csv, "id,down_ms,up_ms,status\n");

const cfg = { town: args.town ?? "", size: args.size ?? "giant", dev: args.dev ?? "metropolis", seed: args.seed ?? "20261216", secs: "30", cam: args.cam ?? "clicks", years: args.years ?? "0", runseed: "777", q: args.only ?? "", parts: args.parts ?? "graphics,months,clicks" };
const log = [];
const note = (l) => { log.push(l); if (args.v || /BENCH|SCRIPT ERROR|PAGE ERROR/.test(l)) console.log(l.slice(0, process.env.STACK ? 9000 : 220)); };
const godot = spawn("godot", ["--gpu-profile", ...(args.draw ? ["--resolution", `${W}x${H}`, "--position", "0,0"] : ["--headless"]), "--path", resolve(args.project ?? "/tmp/godot-dev"), "--",
  `--ws-bridge=${PORT}`, "--pcbench", `--pcbench-out=${json}`, ...Object.entries(cfg).map(([k, v]) => `--pcbench-${k}=${v}`)], { stdio: ["ignore", "pipe", "pipe"] });
let godotGone = false;
godot.on("exit", () => { godotGone = true; });
const sink = (b) => { for (const l of String(b).split("\n")) if (l.trim()) note(l); };
godot.stdout.on("data", sink); godot.stderr.on("data", sink);

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 360 && !log.some((l) => /BENCH on/.test(l)); i++) await wait(250);
await wait(1000);

// stopped from outside: Godot and the browser go too
let browser;
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { godot.kill("SIGKILL"); void browser?.close().finally(() => process.exit(1)); setTimeout(() => process.exit(1), 3000); });
browser = await chromium.launch({ handleSIGTERM: false, handleSIGINT: false, args: ["--js-flags=--max-old-space-size=6000"] });
const page = await browser.newPage({ viewport: { width: W, height: H } });
if (process.env.STACK) await page.addInitScript(() => { Error.stackTraceLimit = 60; });
page.on("console", (m) => note(`PAGE ${m.type()}: ${m.text()}`));
page.on("pageerror", (e) => note(`PAGE ERROR: ${e.message} ${process.env.STACK ? String(e.stack).replace(/\n/g, " ") : ""}`));
page.on("crash", () => note("PAGE ERROR: the page crashed"));
const cdp = await page.context().newCDPSession(page);
if (args.slow) await cdp.send("Emulation.setCPUThrottlingRate", { rate: Number(args.slow) });
if (args.profile) { await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 500 }); }
// the page and, as the app has it, its engine beside it (package-engine-gd.sh: ui/index.html, ui/engine-rs-typed/)
const APP = resolve(HERE, "../../.."), html = resolve(args.page ?? join(APP, "dist/broadway-and-wall.html")), typed = resolve(args.typed ?? join(APP, "public/engine-rs-typed"));
const own = (args.reads ?? "page") === "page";
if (own && !existsSync(join(typed, "engine_rs_bg.wasm"))) { console.log(`No page engine in ${typed}: node tools/engine-rs.mjs --typed-web, or --reads=godot`); godot.kill(); process.exit(1); }
const web = createServer((req, res) => {
  const name = new URL(req.url, "http://x").pathname, f = name === "/index.html" ? html : own && /^\/engine-rs-typed\/[\w.]+$/.test(name) ? join(typed, name.slice(17)) : null;
  if (!f || !existsSync(f)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : "application/wasm" }).end(readFileSync(f));
}).listen(0, "127.0.0.1");
await new Promise((r) => web.once("listening", r));
const q = new URLSearchParams({ ...(own ? { iface: "rs" } : {}), godot: `ws://127.0.0.1:${PORT}`, bench: "1", ...Object.fromEntries(Object.entries(cfg).map(([k, v]) => [`b${k}`, v])) });
await page.goto(`http://127.0.0.1:${web.address().port}/index.html?${q}`);

const now = () => performance.timeOrigin + performance.now();
// sent, not awaited: the page answers a press only when it is free, and the button must come up regardless
const mouse = (type, x, y, more = {}) => { void cdp.send("Input.dispatchMouseEvent", { type, x, y, timestamp: now() / 1000, ...more }).catch(() => {}); };
let ok = false;
if (args.steps) {
  // a probe of its own instead of the test
  try {
    const store = (expr) => page.evaluate((e) => Function("s", `return (${e})`)(window.__bw.getState()), expr);
    await (await import(pathToFileURL(resolve(args.steps)).href)).default({ page, cdp, mouse, store, wait, now, log, args });
    ok = true;
  } catch (e) { console.error("STEPS FAILED:", e); }
} else {
  const end = Date.now() + Number(args.min ?? 25) * 60000;
  while (Date.now() < end && !godotGone) {
    await wait(5);
    if (!existsSync(ask)) {
      if (/"finished":\s*true/.test(existsSync(json) ? readFileSync(json, "utf8").slice(0, 400) : "")) break;
      continue;
    }
    const [id, , , ms, fx, fy] = readFileSync(ask, "utf8").trim().split(" ").map(Number);
    rmSync(ask, { force: true });
    const x = fx * W, y = fy * H;
    mouse("mouseMoved", x, y);
    await wait(80 + ms);
    const down = now();
    mouse("mousePressed", x, y, { button: "left", buttons: 1, clickCount: 1 });
    await wait(50);
    const up = now();
    mouse("mouseReleased", x, y, { button: "left", buttons: 0, clickCount: 1 });
    appendFileSync(csv, `${id},${down.toFixed(1)},${up.toFixed(1)},ok\n`);
  }
  try {
    const r = JSON.parse(readFileSync(json, "utf8"));
    ok = !!r.finished && !r.page.error;
    if (r.page.error) console.log("FAILED:", r.page.error);
  } catch (e) { console.log("no results:", e.message); }
}
writeFileSync(`${out}.log`, log.join("\n"));
await browser.close();
web.close();
if (!godotGone) godot.kill();
const bad = log.filter((l) => /SCRIPT ERROR|PAGE ERROR|Parse Error/.test(l));
if (bad.length) console.log(`PROBLEMS:\n${[...new Set(bad)].slice(0, 20).join("\n")}`);
console.log(ok ? "FINISHED" : "NOT FINISHED", `(${out}.json, .clicks.csv, .log)`);
process.exit(ok ? 0 : 1);
