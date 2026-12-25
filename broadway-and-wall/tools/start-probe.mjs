// HOW LONG THE GAME TAKES TO OPEN, START, SAVE, LOAD AND GO BACK, and what moves meanwhile: the real page (the one-file
// build) in Chromium, the real engine and the real city builder in Godot, over the dev bridge (as tools/clicks-web.mjs of
// the prototype runs them). Godot draws nothing here, so there is no first picture in it, and the times are this machine's:
// compare one build with another. The saves stay in --saves, so a long game is played once and opened often.
//
//   node tools/start-probe.mjs --saves=/tmp/saves --do=new,save,menu,continue,load [--size=giant] [--dev=metropolis]
//
// --do       in this order: new (a new game), years:30 (play on), save (under a name), auto (one automatic save),
//            play:20 (the clock left running so many months), menu (back to the menu: the page opens again), continue (from the menu), load (the named save, in play),
//            kill (the browser killed in the middle of an automatic save, and opened again)
// --project  a dev project made by tools/shell-dev.sh, with engine-gd in addons/engine_gd (default /tmp/godot-dev)
// --page     the one-file build (default dist/broadway-and-wall.html), its engine from public/engine-rs-typed
// --json     write every event to this file
// --cpu      write a CPU profile of the page for each wait: <this>-<wait>.cpuprofile
// --tape     write the page's messages to Godot but the engine's to this file, one a line (prototypes/street-block/tools/
//            check-raise.gd builds the town from them alone)
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright");

const APP = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, ...v] = a.replace(/^--/, "").split("="); return [k, v.join("=") || "1"]; }));
// (the browser keeps saves by address: a profile is opened at the one --web it was made at)
const PORT = Number(args.port ?? 8790), WEB = Number(args.web ?? 8791);
const profile = resolve(args.saves ?? "/tmp/start-probe"), html = resolve(args.page ?? join(APP, "dist/broadway-and-wall.html"));
const typed = resolve(args.typed ?? join(APP, "public/engine-rs-typed"));
mkdirSync(profile, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const log = [];
const godot = spawn("godot", ["--headless", "--path", resolve(args.project ?? "/tmp/godot-dev"), "--", `--ws-bridge=${PORT}`], { stdio: ["ignore", "pipe", "pipe"] });
for (const s of [godot.stdout, godot.stderr]) s.on("data", (b) => { for (const l of String(b).split("\n")) if (l.trim()) { log.push(`${Date.now()} ${l}`); if (args.v) console.log(l); } });
const rss = (pid) => { try { return Math.round(Number(/VmHWM:\s+(\d+)/.exec(readFileSync(`/proc/${pid}/status`, "utf8"))[1]) / 1024); } catch { return 0; } };
const web = createServer((q, r) => {
  const n = new URL(q.url, "http://x").pathname, f = n === "/index.html" ? html : /^\/engine-rs-typed\/[\w.]+$/.test(n) ? join(typed, n.slice(17)) : null;
  if (!f || !existsSync(f)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".js") ? "text/javascript" : "application/wasm" }).end(readFileSync(f));
}).listen(WEB, "127.0.0.1");
let ctx, page;
const stop = async (code) => { await ctx?.close().catch(() => {}); godot.kill("SIGKILL"); web.close(); process.exit(code); };
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => void stop(1));
for (let i = 0; i < 240 && !log.some((l) => /ENGINE: native engine/.test(l)); i++) await wait(250);
if (!log.some((l) => /native engine ON/.test(l))) { console.log("Godot has no native engine:", log.slice(-5).join("\n")); await stop(1); }
await wait(500);

/** In the page, before its own code: every message, stored record, worker and long task, with the time it took. */
function tap() {
  const w = window, now = () => performance.timeOrigin + performance.now();
  const ev = w.__ev = JSON.parse(sessionStorage.getItem("__ev") ?? "[]");
  const add = (k, name, n, d) => ev.push({ t: Math.round(now()), k, name, n, d: d === undefined ? undefined : Math.round(d * 10) / 10 });
  add("page", "opens");
  addEventListener("pagehide", () => { add("page", "leaves"); try { sessionStorage.setItem("__ev", JSON.stringify(ev)); } catch { /* full */ } });
  const name = (s) => { const h = s.slice(0, 200), t = /"t":"([\w-]+)"/.exec(h)?.[1] ?? "?"; return t === "eng" ? /"call":"(\w+)"/.exec(h)?.[1] + (/"call":"\w+","a":"(\w+)/.exec(h)?.[1] ? " " + /"call":"\w+","a":"(\w+)/.exec(h)[1] : "") : t; };
  const calls = new Map(), WS = w.WebSocket;
  w.WebSocket = class extends WS {
    constructor(...a) {
      super(...a);
      this.addEventListener("message", (e) => {
        const s = String(e.data), h = s.slice(0, 200), id = Number(/"id":(\d+)/.exec(h)?.[1] ?? /"id":(\d+)/.exec(s.slice(-60))?.[1]);
        if (h.includes('"city-rising"')) { const at = /"town":\["([^"]+)"/.exec(h)?.[1]; if (at && at !== w.__at) { w.__at = at; add("rise", at); } return; }
        const c = calls.get(id);
        if (c && /"t":"eng-(r|part)"/.test(h)) { c.n += s.length; if (h.includes('"eng-r"') || Number(/"k":(\d+)/.exec(h)?.[1]) + 1 === Number(/"of":(\d+)/.exec(h)?.[1])) { calls.delete(id); add("answer", c.name, c.n, now() - c.t); } }
        else if (!/"t":"(eng-|fps|proj)/.test(h)) add("in", name(s), s.length);
      });
    }
    send(s) {
      const nm = name(s), id = Number(/"id":(\d+)/.exec(s.slice(0, 60))?.[1]);
      if (s.startsWith('{"t":"eng","id"')) calls.set(id, { t: now(), n: 0, name: nm });
      if (w.__tape && !/^\{"t":"(eng|ptr|ui|game|typing)/.test(s)) w.__tape(s);
      if (s.length > 20000 || !/^(iface_call|ptr|ui|game)/.test(nm)) add("out", nm, s.length);
      super.send(s);
    }
  };
  const size = (v) => { if (typeof v === "string") return v.length; if (v === null || typeof v !== "object") return 8; if (ArrayBuffer.isView(v)) return v.byteLength; let n = 8; for (const k in v) n += k.length * +!Array.isArray(v) + size(v[k]); return n; };
  const S = IDBObjectStore.prototype;
  for (const m of ["put", "get", "getAll"]) {
    const was = S[m];
    S[m] = function (...a) {
      const t = now(), r = was.apply(this, a), key = m === "put" ? a[1] : a[0], d = now() - t;
      if (this.name !== "saves") return r;
      if (m === "put") { const k = Array.isArray(key) ? key[0] : key; add("put", String(k), w.__weigh ? size(a[0]) : 0, d); }
      else r.addEventListener("success", () => { const got = now(), v = r.result, read = now() - got; add(m, String(key?.lower ?? key), v && w.__weigh ? size(v) : 0, got - t + read); });
      return r;
    };
  }
  const W = w.Worker;
  w.Worker = class extends W {
    constructor(...a) { super(...a); add("worker", "starts"); this.addEventListener("message", (e) => { const t = now(); void e.data; add("worker", "answers", 0, now() - t); }); }
    postMessage(...a) { add("worker", "asked"); super.postMessage(...a); }
  };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) ev.push({ t: Math.round(performance.timeOrigin + e.startTime), k: "long", d: Math.round(e.duration) }); }).observe({ entryTypes: ["longtask"] });
  const watch = setInterval(() => { if (!w.__bw?.getState) return; clearInterval(watch); add("phase", w.__bw.getState().phase); w.__bw.subscribe((s, p) => { if (s.phase !== p.phase) add("phase", s.phase); if (s.autosave !== p.autosave) add("saved", String(s.autosave.month ?? s.autosave.err)); }); }, 5);
}
async function open() {
  ctx = await chromium.launchPersistentContext(profile, { viewport: { width: 1600, height: 900 }, args: ["--js-flags=--max-old-space-size=6000"] });
  page = ctx.pages()[0] ?? await ctx.newPage();
  page.on("pageerror", (e) => { console.log("PAGE ERROR", e.message); log.push("PAGE ERROR " + e.message); });
  page.on("console", (m) => { if (args.v || m.type() === "error") console.log("PAGE", m.text().slice(0, 300)); });
  if (args.tape) { writeFileSync(args.tape, ""); await page.exposeFunction("__tape", (s) => appendFileSync(args.tape, s + "\n")); }
  await page.addInitScript(tap);
  await page.goto(`http://127.0.0.1:${WEB}/index.html?iface=rs&godot=ws://127.0.0.1:${PORT}`);
}
const st = (e) => page.evaluate((x) => Function("s", `return (${x})`)(window.__bw.getState()), e);
const until = async (e, ms = 900000) => {
  for (const end = Date.now() + ms; Date.now() < end; await wait(50)) { try { if (await st(e)) return; } catch { /* the page is opening */ } }
  throw new Error(`never: ${e}`);
};
const events = () => page.evaluate(() => window.__ev);
const all = [], sum = [];
/** One wait: from `go` until `ready`, and what happened in it, one line a kind. */
async function timed(name, go, ready) {
  await page.evaluate(() => { window.__ev.length = 0; window.__at = ""; });
  const prof = args.cpu ? await ctx.newCDPSession(page) : null;
  if (prof) { await prof.send("Profiler.enable"); await prof.send("Profiler.setSamplingInterval", { interval: 1000 }); await prof.send("Profiler.start"); }
  const t0 = Date.now();
  await go();
  await ready();
  const took = Date.now() - t0;
  if (prof) { writeFileSync(`${args.cpu}-${name.replace(/\W+/g, "-")}.cpuprofile`, JSON.stringify(Object.values(await prof.send("Profiler.stop"))[0])); await prof.detach(); }
  await wait(1500);
  const ev = (await events()).map((e) => ({ ...e, t: e.t - t0 }));
  all.push({ name, took, ev });
  const mine = ev.filter((e) => e.t <= took + 50), long = mine.filter((e) => e.k === "long");
  const pages = await ctx.newCDPSession(page).then(async (c) => { const m = await c.send("Runtime.getHeapUsage"); await c.detach(); return Math.round(m.usedSize / 1e6); });
  console.log(`\n== ${name}: ${took} ms; the page's thread held ${long.reduce((a, e) => a + e.d, 0)} ms, ${Math.max(0, ...long.map((e) => e.d))} at once; its heap ${pages} MB; Godot at most ${rss(godot.pid)} MB`);
  sum.push([name, took]);
  const rows = [];
  for (const e of ev) {
    if (e.k === "long" && e.d < 100) continue;
    const last = rows.at(-1);
    if (last && last.k === e.k && last.name === e.name && e.k !== "long") { last.x++; last.n += e.n ?? 0; last.d += e.d ?? 0; last.to = e.t; }
    else rows.push({ ...e, n: e.n ?? 0, d: e.d ?? 0, x: 1, to: e.t });
  }
  for (const r of rows) if (r.n > 20000 || r.d > 20 || !["answer", "out", "in"].includes(r.k)) console.log(`${String(r.t).padStart(7)} ${r.k.padEnd(7)} ${(r.name ?? "").slice(0, 44).padEnd(44)} ${r.x > 1 ? `x${r.x}, to ${r.to}` : ""} ${r.n ? `${(r.n / 1e6).toFixed(2)} MB` : ""} ${r.d ? `${Math.round(r.d)} ms` : ""}`);
}
const settled = () => until("s.phase === 'playing' && !!s.game");
const menu = () => until("s.phase === 'menu'");
const quiet = () => wait(Number(args.quiet ?? 9000));

try {
  const at = Date.now();
  await open(); await menu();
  sum.push(["open the page to the menu", Date.now() - at]);
  console.log(`== the page opens to the menu: ${Date.now() - at} ms`);
  console.log((await events()).filter((e) => e.k !== "out" && (e.k !== "long" || e.d > 99)).map((e) => `${e.t - at} ${e.k} ${e.name ?? ""} ${e.d ?? ""}`).join("; "));
  if (args.weigh) await page.evaluate(() => { window.__weigh = true; });
  for (const step of (args.do ?? "new,save,menu,continue,load").split(",")) {
    const [what, n] = step.split(":");
    if (what === "new") {
      for (let i = 0; i < 100 && !(await page.evaluate(() => !!window.__bw.getState())); i++) await wait(50);
      await timed(`a new ${args.size ?? "giant"} ${args.dev ?? "metropolis"}`, () => page.evaluate(([size, dev, seed]) => { void window.__bw.getState().startRun("somewhere", size, dev, undefined, {}, seed); }, [args.size ?? "giant", args.dev ?? "metropolis", Number(args.seed ?? 20261216)]), settled);
      await quiet();
    } else if (what === "years") {
      const to = (await st("s.game.month")) + Number(n) * 12;
      console.log(`playing to month ${to}`);
      while ((await st("s.game.month")) < to) {
        const m = await st("s.game.month");
        await page.evaluate((k) => { const s = window.__bw.getState(); void (k > 1 ? s.advanceUntil() : s.advance()); }, to - m);
        await wait(100);
        await until(`!s.ticking && !s.advancing`);
        if ((await st("s.game.month")) === m) { await page.evaluate(() => window.__bw.getState().advance()); await until("!s.ticking && !s.advancing"); }
        if (await st("!!s.game.gameOver")) throw new Error("the game ended");
      }
      await quiet();
    } else if (what === "save") {
      await timed("save under a name", () => page.evaluate(() => window.__bw.getState().saveTo("probe")), () => Promise.resolve());
    } else if (what === "auto") {
      await timed("an automatic save", () => page.evaluate(() => { const b = Object.keys(window.__bw.getState().parcels)[5]; window.__bw.getState().toggleWatch(b); }), () => page.waitForFunction(() => window.__ev.some((e) => e.k === "saved"), undefined, { timeout: 60000 }));
    } else if (what === "play") {
      // the clock left running for so many months: each automatic save, and how long the page was held in it
      const to = (await st("s.game.month")) + Number(n);
      // (it stops for whatever needs the player: pressed again)
      const press = () => page.evaluate(() => { const s = window.__bw.getState(); s.setAlertsOff(true); window.__bw.setState({ yearReviewY: null, yearReviewOpen: false, deliveryCeremony: null, deliveriesWaiting: [], milestoneFlash: null, exitCards: [], fundCard: false, goalCard: null }); document.querySelector(".modal-backdrop [data-esc], .modal-backdrop button")?.click(); if (!s.autoplay && !s.ticking) s.setAutoplay(2); });
      await timed(`play ${n} months`, press, async () => { for (const end = Date.now() + 300000; (await st("s.game.month")) < to && Date.now() < end; await wait(200)) await press(); await page.evaluate(() => window.__bw.getState().setAutoplay(0)); });
      const { ev } = all.at(-1), saves = [];
      for (const e of ev) if (e.k === "put" && e.name === "auto") { const l = saves.at(-1); if (l && e.t - l.to < 1500) { l.to = e.t; l.most = Math.max(l.most, e.d); l.sum += e.d; l.n++; } else saves.push({ from: e.t, to: e.t, most: e.d, sum: e.d, n: 1 }); }
      for (const s of saves) console.log(`  a save from ${s.from} to ${s.to}: ${s.n} pieces, ${Math.round(s.sum)} ms, ${s.most} at most; the page held ${ev.filter((e) => e.k === "long" && e.t < s.to && e.t + e.d > s.from - 5).map((e) => `${e.d} from ${e.t}`).join(", ") || "never over 50 ms"}`);
    } else if (what === "menu") {
      await timed("back to the menu", () => page.evaluate(() => { location.reload(); }), async () => { await wait(300); await menu(); });
    } else if (what === "continue") {
      await timed("continue from the menu", () => page.evaluate(() => { void window.__bw.getState().continueRun(); }), settled);
      await quiet();
    } else if (what === "load") {
      await timed("load a named save in play", () => page.evaluate(() => { window.__left = false; void window.__bw.getState().loadFrom("probe"); }), async () => {
        await page.waitForFunction(() => /Loaded/.test(window.__bw?.getState().toast?.text ?? "") || window.__left === undefined, undefined, { timeout: 600000 }).catch(() => {});
        await settled();
      });
      await quiet();
    }
  }
} catch (e) { console.log("FAILED", e); console.log(log.slice(-15).join("\n")); await stop(1); }
if (args.json) writeFileSync(args.json, JSON.stringify({ all, log }));
console.log("\n" + sum.map(([a, b]) => `${a}: ${b} ms`).join("\n"));
const bad = log.filter((l) => /SCRIPT ERROR|PAGE ERROR/.test(l));
if (bad.length) console.log(`PROBLEMS\n${[...new Set(bad)].slice(0, 10).join("\n")}`);
await stop(bad.length ? 1 : 0);
