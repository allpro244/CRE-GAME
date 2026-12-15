// What the real game sends Godot, recorded in a browser, for replaying into a shot
// (godot/shell.gd: --payload-file=<out>/city.json --msgs=<out>/<lens>.json). The page is the game's one-file build with a stand-in
// for godot_wry's window.ipc, so src/godot/bridge.ts runs exactly as in the Godot window:
// menu -> the run starts (Somewhere, seed 12345) -> months played -> each lens opened.
//   node tools/page-msgs.mjs <out dir> [months=12] [lens,lens,...]
// Writes <out>/city.json (the city the page sent) and <out>/<lens>.json: the latest sky, dyn,
// owned, lens and lensdata messages.
// Needs playable/broadway-and-wall.html (pnpm package:playable).
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright");   // the container's own (any directory)
const APP = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const [out = "msgs", months = "12", lensArg = "land,demand,owners,zoning,leases,vacancy,pencils,listings"] = process.argv.slice(2);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on("pageerror", (e) => console.log("PAGE ERROR", e.message));
await page.addInitScript(() => {
  window.__msgs = [];
  window.ipc = { postMessage: (s) => window.__msgs.push(JSON.parse(s)) };
});
await page.goto("file://" + join(APP, "playable/broadway-and-wall.html"));
await page.waitForFunction(() => window.__store?.getState().phase === "playing", null, { timeout: 180000 });
console.log("playing");
for (let i = 0; i < Number(months); i++) {
  await page.evaluate(() => window.__store.getState().advance({ quiet: true }));
}
// buy something on the market, so the lease lens has a book to read
const bought = await page.evaluate(() => {
  const st = window.__store.getState();
  const ls = st.game.listings.filter((x) => st.parcels[x.bbl]?.class !== "land" && (st.parcels[x.bbl]?.bldgArea ?? 0) > 0).sort((a, b) => a.ask - b.ask);
  const l = ls[0] ?? st.game.listings[0];
  if (!l) return null;
  try { st.buy(l.bbl, "cash", 0); } catch (e) { return "failed: " + e.message; }
  return l.bbl;
});
console.log("bought", bought, "holdings", await page.evaluate(() => Object.keys(window.__store.getState().game.holdings).length));
for (let i = 0; i < 4; i++) await page.evaluate(() => window.__store.getState().advance({ quiet: true }));   // the purchase closes

const latest = (msgs, t) => msgs.filter((m) => m.t === t).pop();
writeFileSync(join(out, "city.json"), JSON.stringify(await page.evaluate(() => window.__msgs.filter((m) => m.t === "city").pop()?.city)));
for (const lens of lensArg.split(",")) {
  const t0 = Date.now();
  await page.evaluate((l) => window.__store.getState().setLens(l), lens);
  await page.waitForTimeout(300);
  const msgs = await page.evaluate(() => window.__msgs);
  const ld = latest(msgs, "lensdata");
  const keep = ["sky", "dyn", "owned"].map((t) => latest(msgs, t)).filter(Boolean);
  keep.push({ t: "lens", lens }, ld);
  writeFileSync(join(out, lens + ".json"), JSON.stringify(keep));
  const n = ld ? Object.keys(ld.vals).length : 0;
  console.log(`${lens}: lensdata ${ld?.lens} · ${n} lots valued · ramp ${ld?.ramp.length} · ${(JSON.stringify(ld).length / 1e3).toFixed(0)} kB · ${Date.now() - t0} ms`);
}
await browser.close();
