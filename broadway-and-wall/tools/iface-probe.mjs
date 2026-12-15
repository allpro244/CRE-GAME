#!/usr/bin/env node
// THE INTERFACE SWITCH IN A REAL BROWSER (RUST_PORT_PLAN.md, the interface switch, PR 4): headless Chromium opens the
// page under `?iface=shadow` (or rs), breaks ground, waits for the typed engine, then plays months and opens every
// desk after each, so the screens make the engine calls they make in play. It prints the switch's report: calls,
// answered by Rust, the same, differing, the TypeScript reads that wrote the state, and why calls fell through.
// Fails on a difference, a read that wrote, or an engine that never loaded.
//
// Needs the dev server and the typed build beside the page:
//   node tools/engine-rs.mjs --typed-web && pnpm dev --port 5173 &
//   node tools/iface-probe.mjs http://localhost:5173/ [--mode shadow|rs] [--months 6] [--limit 120]
import { createRequire } from "node:module";

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const base = argv[0] && !argv[0].startsWith("--") ? argv[0] : "http://localhost:5173/";
const mode = flag("mode", "shadow"), months = Number(flag("months", 6)), limit = Number(flag("limit", 120));
const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
const errors = [], warned = [];
page.on("pageerror", (e) => errors.push(String(e.message ?? e)));
page.on("console", (m) => { if (m.text().startsWith("iface")) warned.push(m.text()); });
const done = async (code, msg) => { console.log(msg); await browser.close(); process.exit(code); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const step = (s) => console.log(`      ${new Date().toISOString().slice(11, 19)} ${s}`);
step("opening the page");
await page.goto(`${base}${base.includes("?") ? "&" : "?"}iface=${mode}`);
await page.waitForFunction(() => !!window.__store && [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Break ground")), null, { timeout: limit * 1000 });
step("breaking ground");
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Break ground"))?.click());
await page.waitForFunction(() => window.__store.getState().phase === "playing", null, { timeout: limit * 1000 });
step("playing; waiting for the engine");
await page.waitForFunction(() => window.__iface?.totals().engine, null, { timeout: limit * 1000 }).catch(() => null);
if (!(await page.evaluate(() => window.__iface?.totals().engine))) await done(1, `FAIL  no engine installed (is public/engine-rs-typed/ built?) ${warned.join(" | ")}`);
const desks = ["1", "2", "3", "4", "5", "6"];
for (let m = 0; m <= months; m++) {
  if (m > 0) { step(`month ${m}`); await page.evaluate(() => window.__store.getState().advance({ quiet: true })); }
  for (const k of desks) { await page.keyboard.press(k); await sleep(400); }
  const t = await page.evaluate(() => window.__iface.totals());
  console.log(`month ${m}: ${t.calls} calls, ${t.rs} answered by Rust, ${t.same} same, ${t.ulp} within 4 ulp (the browser's Math), ${t.differ} differ, ${t.wrote} wrote, ${t.crossings} crossings`);
}
const t = await page.evaluate(() => window.__iface.totals());
const rep = await page.evaluate(() => window.__iface.report());
for (const [k, n] of Object.entries(t.fell).sort((a, b) => b[1] - a[1])) console.log(`      fell through, ${k}: ${n}`);
for (const [n, c] of Object.entries(rep).filter(([, c]) => c.differ || c.wrote || c.ulp))
  console.log(`      ${n}: ${c.differ} differ, ${c.ulp} within 4 ulp, ${c.wrote} wrote: ${c.diffs.map((d) => `${d.path} ts ${d.ts} rs ${d.rs}`).join("; ").slice(0, 400)}`);
const top = Object.entries(rep).sort((a, b) => b[1].calls - a[1].calls).slice(0, 12).map(([n, c]) => `${n} ${c.calls}`);
console.log(`      most called: ${top.join(", ")}`);
console.log(`      time: TypeScript ${(t.tsMs / 1000).toFixed(2)} s, Rust ${(t.rsMs / 1000).toFixed(2)} s with its crossings${errors.length ? `; page errors: ${errors.slice(0, 3).join(" | ")}` : ""}`);
const bad = t.differ || t.wrote || !t.rs;
await done(bad ? 1 : 0, `${bad ? "FAIL" : "ok  "}  iface ${mode}: ${t.calls} calls over ${months} months and every desk, ${t.rs} answered by Rust, ${t.ulp} within 4 ulp of the browser's Math, ${t.differ} differ, ${t.wrote} TypeScript reads wrote the state`);
