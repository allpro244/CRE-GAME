// THE BUILDING CARD, RENDERED AND PHOTOGRAPHED (BUILDING_QUALITY_PLAN.md).
//
//   node tools/card-shot.mjs [out.png]
//
// Buys an office building in a real game, runs a few years, renders the
// building's score card (ui/panels/file/ScoreCard.tsx) with react-dom/server
// and the property file's own stylesheets, and screenshots it with the
// pre-installed Chromium. Same esbuild shim as test/leasing-page.mjs.
import { writeFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const ENTRY = join(APP, "test", ".card-shot.tsx");
const OUT = join(APP, "test", ".card-shot.mjs");
const HTML = join(APP, "test", ".card-shot.html");
const PNG = process.argv[2] ?? join(APP, "test", ".card-shot.png");

writeFileSync(ENTRY, String.raw`
import React from "react";
import { renderToString } from "react-dom/server";
import { writeFileSync } from "node:fs";
import { ScoreBreakdown } from "@/ui/panels/file/ScoreCard";
import { newGame, advanceMonth, firstListings } from "@/engine/sim";
import { executePurchase } from "@/engine/actions";
import { normalizeParcels } from "@/engine/mix";
import { resolveRec } from "@/engine/value";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";
const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels, bbls = Object.keys(parcels), adjacency = built.adjacency;
let g = firstListings(newGame(550991, parcels), parcels, bbls);
g = { ...g, cash: 80e6 };
let bbl = "";
for (let m = 0; m < 60 && !bbl; m++) {
  g = advanceMonth(g, parcels, bbls, adjacency);
  for (const li of [...g.listings]) {
    const rec = resolveRec(parcels, g, li.bbl);
    if (!rec || g.holdings[li.bbl] || rec.class !== "office" || !rec.bldgArea) continue;
    const r = executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
    if (!r.err) { g = r.s; bbl = li.bbl; break; }
  }
}
for (let m = 0; m < 24; m++) g = advanceMonth(g, parcels, bbls, adjacency);
const rec = resolveRec(parcels, g, bbl)!;
writeFileSync(process.argv[2], renderToString(<div className="pf"><div className="pf-card" style={{ width: 460 }}>
  <div className="pf-h">{rec.address}</div>
  <ScoreBreakdown rec={rec} h={g.holdings[bbl]} game={g} /></div></div>));
`);
const { build } = await import("esbuild");
await build({
  entryPoints: [ENTRY], bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "warning",
  alias: { "@": join(APP, "src") }, loader: { ".css": "empty" },
  external: ["react", "react-dom", "zustand", "maplibre-gl", "three", "pmtiles"],
  banner: { js: "globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.document = globalThis.document ?? { addEventListener() {}, removeEventListener() {} };" },
  outfile: OUT,
  plugins: [{ name: "vite-worker-stub", setup(b) {
    b.onResolve({ filter: /\?worker/ }, (a) => ({ path: a.path, namespace: "worker-stub" }));
    b.onLoad({ filter: /.*/, namespace: "worker-stub" }, () => ({ contents: "export default class {}", loader: "js" }));
  } }],
});
const frag = join(APP, "test", ".card-shot.frag");
const run = spawnSync(process.execPath, [OUT, frag], { stdio: "inherit", cwd: APP });
if (run.status) process.exit(run.status);
const css = ["src/ui/system/tokens.css", "src/ui/panels/file/file.css"].map((f) => readFileSync(join(APP, f), "utf8")).join("\n");
writeFileSync(HTML, `<!doctype html><html><head><style>${css}\nbody{margin:16px;background:#fff;font-family:system-ui,sans-serif}</style></head><body>${readFileSync(frag, "utf8")}</body></html>`);
// Playwright is not a dependency of the app; the cloud image carries it globally.
const pw = await import("playwright").catch(() => import(join(spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim(), "playwright", "index.js")));
const { chromium } = pw.default ?? pw;
const br = await chromium.launch();
const pg = await br.newPage({ deviceScaleFactor: 2, viewport: { width: 520, height: 400 } });
await pg.goto("file://" + HTML);
await pg.locator(".pf-card").screenshot({ path: PNG });
await br.close();
console.log(PNG);
