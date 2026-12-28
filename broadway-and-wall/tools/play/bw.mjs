// PLAY THE REAL PAGE FROM THE COMMAND LINE: the page a player sees, with the game's own native engine behind it, as the
// desktop app runs it. One browser per name, kept open between commands. README.md beside this file says how.
//   node tools/play/bw.mjs <your name> <command> [args]
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url)), DIST = path.join(HERE, "../../dist");
const ROOT = process.env.BW_PLAY ?? path.join(HERE, "../out/play");   // tools/out/ is ignored by git
const NATIVE = path.join(HERE, "native/target/release/bw_native");
const SITE = "https://bw.test/";   // answered from dist/ below, so saves keep one address and no server runs
const [who, cmd, ...args] = process.argv.slice(2);
if (!who || !cmd) { console.log("usage: node bw.mjs <your name> <command> [args]  (see README.md)"); process.exit(2); }
for (const [f, how] of [[path.join(DIST, "broadway-and-wall.html"), "pnpm --dir broadway-and-wall run package:onefile"], [NATIVE, "bash broadway-and-wall/tools/play/setup.sh"]])
  if (cmd === "open" && !fs.existsSync(f)) { console.log(`${f} is not built. Run: ${how}`); process.exit(2); }
const DIR = path.join(ROOT, who); fs.mkdirSync(path.join(DIR, "shots"), { recursive: true }); fs.mkdirSync(path.join(DIR, "saves"), { recursive: true });
const PTR = path.join(DIR, ".sockname");
const SOCK = cmd === "__daemon" ? path.join(DIR, ".s" + process.pid) : cmd === "open" ? "" : (() => { try { return fs.readFileSync(PTR, "utf8"); } catch { return path.join(DIR, ".none"); } })();

if (cmd === "__daemon") await daemon();
else {
  let sock = SOCK;
  const call = (c, a, ms = 580000) => new Promise((res, rej) => {
    const rq = http.request({ socketPath: sock, method: "POST", path: "/", timeout: ms }, (r) => { let b = ""; r.on("data", (d) => b += d); r.on("end", () => res(JSON.parse(b))); });
    rq.on("error", rej); rq.on("timeout", () => rq.destroy(new Error("command timed out"))); rq.end(JSON.stringify({ c, a }));
  });
  const up = async () => { try { return (await call("ping", [], 3000)).ok; } catch { return false; } };
  if (cmd === "open") {
    try { sock = fs.readFileSync(PTR, "utf8"); } catch {}
    if (sock && await up()) { await call("quit", []).catch(() => {}); for (let i = 0; i < 40 && await up(); i++) await new Promise((r) => setTimeout(r, 250)); await new Promise((r) => setTimeout(r, 1500)); }
    try { fs.unlinkSync(PTR); } catch {}
    const out = fs.openSync(path.join(DIR, "daemon.log"), "a");
    spawn(process.execPath, [fileURLToPath(import.meta.url), who, "__daemon", ...args], { detached: true, stdio: ["ignore", out, out] }).unref();
    for (let i = 0; i < 120; i++) { try { sock = fs.readFileSync(PTR, "utf8"); } catch {} if (fs.existsSync(PTR) && await up()) break; await new Promise((r) => setTimeout(r, 500)); }
  }
  try { const r = await call(cmd === "open" ? "look" : cmd, cmd === "open" ? [] : args); console.log(r.out ?? ""); if (!r.ok) process.exitCode = 1; }
  catch (e) { if (cmd === "quit") console.log("closed"); else { console.log("ERROR: " + e.message + " (is the browser open? run: open)"); process.exitCode = 1; } }
}

async function daemon() {
  const { chromium } = require("playwright");
  const { createInterface } = await import("node:readline");
  const opt = Object.fromEntries(args.map((a) => a.split("=")).filter((a) => a.length > 1));
  const [w, h] = (opt.size ?? "1600x900").split("x").map(Number);
  // the game's own native engine, as the desktop app runs it behind the page
  const eng = spawn(NATIVE, [], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, RAYON_NUM_THREADS: "2" } });
  const ctx = await chromium.launchPersistentContext(path.join(DIR, "profile"), { viewport: { width: w, height: h }, deviceScaleFactor: 1, acceptDownloads: true, args: ["--mute-audio"] });
  const browser = { close: async () => { await ctx.close(); eng.kill(); } };
  const page = ctx.pages()[0] ?? await ctx.newPage();
  const errs = []; page.on("pageerror", (e) => errs.push("PAGE ERROR: " + String(e.message).slice(0, 300)));
  page.on("console", (m) => { if (m.type() === "error") errs.push("console error: " + m.text().slice(0, 200)); });
  page.on("dialog", async (d) => { errs.push(`browser dialog (${d.type()}): ${d.message()} -> accepted`); await d.accept().catch(() => {}); });
  let dl = null; page.on("download", (d) => { dl = d; });
  eng.stderr.on("data", (d) => { fs.appendFileSync(path.join(DIR, "daemon.log"), String(d)); if (/PANIC/.test(String(d))) errs.push("ENGINE " + String(d).slice(0, 300)); });
  eng.on("exit", (c) => errs.push("the engine process ended, code " + c));
  const reply = (s) => page.evaluate((d) => document.dispatchEvent(new CustomEvent("message", { detail: d })), s).catch(() => {});
  let chain = Promise.resolve();
  createInterface({ input: eng.stdout, crlfDelay: Infinity }).on("line", (l) => { chain = chain.then(() => reply(l)); });
  const write = (x) => eng.stdin.write(String(x).replace(/[\r\n]/g, " ") + "\n");
  await page.exposeFunction("__toEngine", (s) => {
    const m = JSON.parse(s);
    if (m.t === "eng-hello" || m.t === "ready") reply(JSON.stringify({ t: "eng-ready", on: true, batchReads: true }));
    else if (m.t === "city-up?") reply(JSON.stringify({ t: "city-up" }));
    else if (m.t === "eng") write(s);
    else if (m.t === "eng-reads") for (const c of m.calls) write(c);
  });
  await page.addInitScript((market) => {
    window.ipc = { postMessage: (s) => window.__toEngine(s) };
    // the game draws its market seed at random when a game starts: pinned, so a run can be repeated
    if (market) { const real = crypto.getRandomValues.bind(crypto); crypto.getRandomValues = (a) => { if (a instanceof Uint32Array && a.length === 1) { a[0] = market; return a; } return real(a); }; }
  }, Number(opt.market ?? 0));
  const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".wasm": "application/wasm", ".json": "application/json", ".png": "image/png", ".css": "text/css" };
  await ctx.route(SITE + "**", (r) => { const f = path.join(DIST, path.normalize(decodeURIComponent(new URL(r.request().url()).pathname))); return f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile() ? r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f)] ?? "application/octet-stream" }) : r.fulfill({ status: 404, body: "not found" }); });
  await page.goto(SITE + "broadway-and-wall.html"); await page.waitForTimeout(1500);
  let last = Date.now();
  const SEL = 'button,a[href],[role=button],[role=tab],[role=menuitem],[role=option],[role=switch],[role=checkbox],[role=radio],input,select,textarea,summary,[tabindex="0"],tr[class*=click],.clickable';
  const month = () => page.evaluate(() => { const g = window.__store?.getState?.().game; return g ? g.month : null; }).catch(() => null);
  const settle = async (ms = 300) => { await page.waitForTimeout(ms); };
  async function look(scope) {
    const r = await page.evaluate(({ SEL, scope, full }) => {
      const vis = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 1 && r.height > 1 && c.visibility !== "hidden" && c.display !== "none" && Number(c.opacity) > 0.02; };
      const root = (scope && document.querySelector(scope)) || document.body;
      document.querySelectorAll("[data-bw]").forEach((e) => e.removeAttribute("data-bw"));
      let n = 0; const seen = new Set();
      const els = [...new Set([...root.querySelectorAll(SEL), ...[...root.querySelectorAll("tr,li,div,span,td,h3,h4")].filter((e) => getComputedStyle(e).cursor === "pointer" && getComputedStyle(e.parentElement ?? e).cursor !== "pointer")])].filter(vis);
      els.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));
      for (const e of els) e.setAttribute("data-bw", String(++n));
      const out = [];
      const block = /^(block|flex|grid|table|table-row|list-item)$/;
      const walk = (e, d) => {
        if (e.nodeType === 3) { const t = e.textContent.replace(/\s+/g, " "); if (t.trim()) out.push(t); return; }
        if (e.nodeType !== 1 || /^(SCRIPT|STYLE|SVG|CANVAS|NOSCRIPT)$/i.test(e.tagName)) { if (/^svg$/i.test(e.tagName ?? "") && e.getAttribute("aria-label")) out.push(`(chart: ${e.getAttribute("aria-label").slice(0, 160)})`); return; }
        if (!full && e.matches("nav.siderail")) { out.push("\n(left menu, click by name: " + [...e.querySelectorAll("button")].map((b) => b.textContent.replace(/\s+/g, " ").trim()).join(", ") + ")\n"); return; }
        const c = getComputedStyle(e); if (c.display === "none" || c.visibility === "hidden") return;
        const id = e.getAttribute("data-bw");
        const bl = block.test(c.display) && !(c.display === "flex" && e.childElementCount === 0);
        if (bl) out.push("\n"); if (c.display === "table-cell") out.push(" | ");
        if (id) {
          const r = e.getBoundingClientRect(), off = r.bottom < 0 || r.top > innerHeight;
          const cx = Math.min(innerWidth - 1, Math.max(0, r.x + r.width / 2)), cy = Math.min(innerHeight - 1, Math.max(0, r.y + r.height / 2));
          const top = off ? null : document.elementFromPoint(cx, cy); const cov = top && !e.contains(top) && !top.contains(e);
          out.push(` [${id}${e.disabled || e.getAttribute("aria-disabled") === "true" ? " off" : ""}${cov ? " covered" : ""}${off ? " scroll" : ""}${e.getAttribute("aria-selected") === "true" || e.getAttribute("aria-pressed") === "true" || e.checked ? " *" : ""}${/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) ? ` ${e.tagName.toLowerCase()} ${e.type ?? ""} ${e.getAttribute("aria-label") ?? e.placeholder ?? ""}=${e.tagName === "SELECT" ? JSON.stringify([...e.options].map((o) => (o.selected ? "*" : "") + o.text)) : JSON.stringify(e.value)}` : ""}${!e.textContent.trim() && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.tagName) ? " " + (e.getAttribute("aria-label") ?? e.title ?? "") : ""}: `);
        }
        if (e.tagName !== "SELECT") for (const k of e.childNodes) walk(k, d + 1);
        if (id) out.push("]"); if (bl) out.push("\n");
      };
      walk(root, 0);
      return out.join("").replace(/[ \t]+/g, " ").replace(/ *\n[\s\n]*/g, "\n").replace(/\n\]/g, "]").replace(/: \n/g, ": ").replace(/:\n/g, ": ").replace(/\u2060/g, "").trim();
    }, { SEL, scope, full: scope === "nav.siderail" });
    return r;
  }
  const find = async (t) => {
    if (/^\d+$/.test(t)) { const l = page.locator(`[data-bw="${t}"]`); if (await l.count()) return l.first(); throw new Error(`no element ${t} on the page now: look again (numbers change after every click)`); }
    const got = await page.evaluate(({ SEL, t }) => {
      const nm = (e) => (e.textContent.trim() || e.getAttribute("aria-label") || e.title || "").replace(/\s+/g, " ").trim();
      const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(e).visibility !== "hidden"; };
      const all = [...document.querySelectorAll(SEL)].filter(vis); const lo = t.toLowerCase();
      const m = [(e) => nm(e).toLowerCase() === lo, (e) => nm(e).toLowerCase().startsWith(lo), (e) => nm(e).toLowerCase().includes(lo)].map((f) => all.filter(f)).find((x) => x.length) ?? [];
      document.querySelectorAll("[data-bwt]").forEach((e) => e.removeAttribute("data-bwt")); m[0]?.setAttribute("data-bwt", "1");
      return { n: m.length, first: m[0] ? nm(m[0]).slice(0, 90) : null };
    }, { SEL, t });
    if (!got.n) throw new Error(`nothing to click says "${t}"`);
    const l = page.locator("[data-bwt]"); l.__note = got.n > 1 ? ` (${got.n} matched, took the first: "${got.first}")` : ""; return l;
  };
  const tail = () => { const e = errs.splice(0); return e.length ? "\n!! " + [...new Set(e)].slice(0, 6).join("\n!! ") : ""; };
  const cut = (s, n = 9000) => s.length > n ? s.slice(0, n) + `\n... (${s.length - n} more characters: use look all, or look <css>)` : s;
  const cmds = {
    ping: async () => "up",
    async look(a) { const all = a[0] === "all"; const t = await look(all ? a[1] : a[0]); return `month ${await month()}\n` + (all ? t.slice(0, 28000) : cut(t)); },
    async click(a) { const t = a.join(" "); const l = await find(t); const m0 = await month(); await l.scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {}); await l.click({ timeout: 6000 }); await settle(450); const m1 = await month(); return `clicked${l.__note ?? ""}${m1 !== m0 ? ` · month ${m0} -> ${m1}` : ""}`; },
    async tap(a) { const o = await cmds.click(a); return o + "\n" + cut(await look()); },
    async dbl(a) { const l = await find(a.join(" ")); await l.dblclick({ timeout: 6000, delay: 20 }); await settle(500); return "double clicked"; },
    async clickxy(a) { await page.mouse.click(Number(a[0]), Number(a[1])); await settle(450); return "clicked at " + a.join(","); },
    async drag(a) { const [x1, y1, x2, y2] = a.map(Number); await page.mouse.move(x1, y1); await page.mouse.down(); await page.mouse.move(x2, y2, { steps: 12 }); await page.mouse.up(); await settle(450); return "dragged"; },
    async hover(a) { const l = await find(a.join(" ")); await l.hover({ timeout: 5000 }); await settle(700); const t = await page.evaluate(() => [...document.querySelectorAll('[role=tooltip],[class*=tooltip],[class*=popover]')].filter((e) => e.getBoundingClientRect().width > 1).map((e) => e.innerText).join("\n")); return "hovering. " + (t || "title: " + (await l.getAttribute("title") ?? "none")); },
    async type(a) { const l = await find(a[0]); const v = a.slice(1).join(" "); const tag = await l.evaluate((e) => e.tagName + ":" + e.type); if (/range/.test(tag)) { await l.evaluate((e, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v); } else { await l.click({ clickCount: 3, timeout: 5000 }); await page.keyboard.press("Control+A"); await page.keyboard.type(v, { delay: 25 }); } await settle(400); return `typed; the box now reads "${await l.inputValue().catch(() => "?")}"`; },
    async pick(a) { const l = await find(a[0]); await l.selectOption({ label: a.slice(1).join(" ") }, { timeout: 5000 }); await settle(400); return "picked"; },
    async key(a) { await page.keyboard.press(a[0]); await settle(500); return "pressed " + a[0]; },
    async scroll(a) { await page.evaluate(({ s, y }) => { const e = document.querySelector(s); if (e) e.scrollTop += y; }, { s: a[0], y: Number(a[1]) }); await settle(200); return "scrolled"; },
    async shot(a) { const f = path.join(DIR, "shots", `${a[0] ?? "shot"}.jpg`); await page.screenshot({ path: f, type: "jpeg", quality: 72, timeout: 60000 }); return f; },
    async size(a) { const [w, h] = a[0].split("x").map(Number); await page.setViewportSize({ width: w, height: h }); await settle(600); return "window is " + a[0]; },
    async errors() { return tail() || "none"; },
    // Skip quiet months: presses the page's own +1 mo button until n months pass or anything opens on top
    async months(a) {
      for (let k = 0; k < 120 && (await month()) === null; k++) await page.waitForTimeout(250);   // a town just begun or loaded is still being built
      const n = Number(a[0] ?? 1), m0 = await month(), seen = [];
      for (let i = 0; i < n; i++) {
        const m = await month();
        const b = page.locator("button", { hasText: STEP }).first();
        if (!(await b.count()) || !(await b.isVisible())) { seen.push("no month button to press"); break; }
        const cov = await b.evaluate((e) => { const r = e.getBoundingClientRect(), t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(t && (e.contains(t) || t.contains(e))); });
        if (cov) { seen.push("a card is on top of the month button: deal with it first"); break; }
        await b.click({ timeout: 5000 }).catch((e) => seen.push(e.message.split("\n")[0]));
        for (let k = 0; k < 600 && (await month()) === m; k++) await page.waitForTimeout(100);
        await settle(250);
        if ((await month()) === m) { seen.push("the month did not move"); break; }
        const card = await page.evaluate(() => [...document.querySelectorAll('[role=dialog],[role=alertdialog],[class*=modal]')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 200 && r.height > 80; }).map((e) => e.innerText.replace(/\s+/g, " ").slice(0, 400))[0] ?? "");
        if (card && i < n - 1) { seen.push("stopped, a card opened: " + card); break; }
      }
      return `month ${m0} -> ${await month()}${seen.length ? "\n" + seen.join("\n") : ""}`;
    },
    async save(a) { // the real saved game, as the Saves page's own download writes it
      return await SAVE(a[0] ?? "save");
    },
    async load(a) { return await LOAD(path.resolve(a[0])); },
    async peek(a) { const v = await page.evaluate((x) => { const s = window.__store.getState(), g = s.game; const r = eval(x); return JSON.stringify(r, null, 1); }, a.join(" ")); return cut(String(v), 6000); },
    async quit() { setTimeout(async () => { await browser.close().catch(() => {}); process.exit(0); }, 50); return "closed"; },
  };
  const STEP = /^\s*Advance/;
  async function SAVE(n) {
    if (!(await page.locator("button:visible", { hasText: "Export game" }).count())) { const b = page.locator("button:visible", { hasText: /^\s*Saves\s*$/ }).first(); await b.click({ timeout: 5000 }); await settle(700); }
    dl = null; await page.locator("button:visible", { hasText: "Export game" }).first().click({ timeout: 5000 });
    for (let i = 0; i < 100 && !dl; i++) await page.waitForTimeout(100);
    if (!dl) throw new Error("no file was downloaded");
    const f = path.join(DIR, "saves", n.replace(/[^\w-]/g, "_") + ".bwsave.json"); await dl.saveAs(f);
    return `${f} (${(fs.statSync(f).size / 1e6).toFixed(1)} MB). You are on the Saves page now.`;
  }
  async function LOAD(f) {
    if (!(await page.locator('input[type=file]').count())) { const b = page.locator("button:visible", { hasText: /^\s*(Saves|Load( game)?)\s*$/ }).first(); await b.click({ timeout: 5000 }); await settle(900); }
    const old = await page.evaluate(() => window.__store.getState().game?.month ?? null);
    if (f.endsWith(".gz")) { const t = path.join(DIR, "saves", path.basename(f, ".gz")); fs.writeFileSync(t, gunzipSync(fs.readFileSync(f))); f = t; }
    await page.locator('input[type=file]').first().setInputFiles(f);
    const slot = "imported " + path.basename(f).replace(/\.bwsave\.json$|\.json$/, "");
    const row = page.locator("tr", { hasText: slot.slice(0, 56) }).last(); await row.waitFor({ timeout: 60000 });
    await row.locator("button", { hasText: /^Load$/ }).click(); await settle(1000);
    const sure = page.locator("button:visible", { hasText: /^(Leave|Load|Load it|Load anyway|Continue)/ });
    return `imported as "${slot}" and pressed Load. Now look: a question may be up, and the town takes some seconds. (was month ${old})`;
  }
  let q = Promise.resolve();
  http.createServer((rq, rs) => { let b = ""; rq.on("data", (d) => b += d); rq.on("end", () => { const { c, a } = JSON.parse(b); last = Date.now();
    const run = async () => { let r; try { if (!cmds[c]) throw new Error("no such command: " + c + ". Commands: " + Object.keys(cmds).join(" ")); r = { ok: true, out: (await cmds[c](a)) + (c === "errors" ? "" : tail()) }; } catch (e) { r = { ok: false, out: "ERROR: " + String(e.message).split("\n").slice(0, 4).join(" ") + tail() }; }
      fs.appendFileSync(path.join(DIR, "clicks.log"), `${new Date().toISOString().slice(11, 19)} m${await month()} ${c} ${a.join(" ").slice(0, 160)}${r.ok ? "" : " -> " + r.out.slice(0, 160)}\n`);
      rs.end(JSON.stringify(r)); last = Date.now(); };
    q = c === "ping" ? (rs.end(JSON.stringify({ ok: true })), q) : q.then(run, run); }); }).listen(SOCK, () => fs.writeFileSync(PTR, SOCK));
  setInterval(() => { if (Date.now() - last > 40 * 60000) process.exit(0); }, 60000);   // nobody has used it for 40 minutes
}
