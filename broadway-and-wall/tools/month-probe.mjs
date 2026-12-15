// HOW LONG A MONTH TAKES IN A REAL BROWSER, and which engine ran it (RUST_PORT_PLAN.md phase 4, the switch-on):
// headless Chromium opens the page, breaks ground on the first city, plays N months through the store (the sim
// worker closes each), and reports each month's time (store.lastMonthMs) and the worker's engine (__sim.engine()).
// With `?engine=rs` and the typed build beside the page (pnpm engine:rs --typed-web), the month's ported steps run
// in Rust, held between steps (engine/rsDrive.ts).
//
//   node tools/month-probe.mjs http://127.0.0.1:5173/ [--months 6] [--rs] [--limit 120]
import { createRequire } from "node:module";
// the preinstalled Playwright resolves through require (NODE_PATH), not ESM import
const { chromium } = createRequire(import.meta.url)("playwright");

const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const base = argv[0] ?? "http://127.0.0.1:5173/";
const months = Number(flag("months", 6)), limit = Number(flag("limit", 120)), rs = argv.includes("--rs");
const url = base + (base.includes("?") ? "&" : "?") + (rs ? "engine=rs" : "engine=ts");

const browser = await chromium.launch();
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(String(e.message ?? e)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
await page.goto(url);
await page.waitForFunction(() => !!window.__store && [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Break ground")), null, { timeout: limit * 1000 });
await page.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Break ground"))?.click());
await page.waitForFunction(() => window.__store.getState().phase === "playing", null, { timeout: limit * 1000 });
const started = (Date.now() - t0) / 1000;
const ms = [];
for (let m = 0; m < months; m++) {
  const r = await page.evaluate(async () => {
    const st = window.__store.getState();
    await st.advance({ quiet: true });
    const s = window.__store.getState();
    return { ms: s.lastMonthMs, month: s.game?.month, engine: window.__sim?.engine?.() };
  });
  ms.push(r);
  await sleep(50);
}
await browser.close();
const times = ms.map((r) => r.ms);
const mean = times.reduce((a, b) => a + b, 0) / Math.max(1, times.length);
console.log(`month-probe: ${url}`);
console.log(`  started in ${started.toFixed(1)} s; engine: ${ms.at(-1)?.engine ?? "?"}`);
console.log(`  months ${ms.map((r) => r.month).join(", ")}: ${times.join(", ")} ms (mean ${mean.toFixed(0)} ms)`);
if (errors.length) console.log(`  page errors: ${errors.slice(0, 5).join(" | ")}`);
