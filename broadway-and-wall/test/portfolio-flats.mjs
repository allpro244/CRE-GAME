// THE PORTFOLIO'S EXPOSURE COUNTS THE FLATS (playtest 2026-12-17).
//
//   node test/portfolio-flats.mjs
//
// Owning one apartment house with a clothier on the ground floor, Portfolio
// printed "Largest tenant ... 100% of rent" beside a $289K rent roll the shop
// paid $52K of: the shares divided by the lease roll alone. This renders the
// page on such a building and fails if the shop is called all the rent.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const ENTRY = join(HERE, ".portfolio-flats.tsx");
const OUT = join(HERE, ".portfolio-flats.mjs");

writeFileSync(ENTRY, String.raw`
import React from "react";
import { renderToString } from "react-dom/server";
import { useStore } from "@/state/store";
import { PortfolioPage } from "@/ui/panels/PortfolioPage";
import { newGame, advanceMonth, firstListings } from "@/engine/sim";
import { executePurchase } from "@/engine/actions";
import { normalizeParcels } from "@/engine/mix";
import { resolveRec } from "@/engine/value";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";

const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels, bbls = Object.keys(parcels);
let g = firstListings(newGame(550991, parcels), parcels, bbls);
g = { ...g, cash: 80e6 };
const origUses = React.useSyncExternalStore;
(React as any).useSyncExternalStore = (sub: any, get: any) => origUses(sub, get, get);
let fails = 0;
const ok = (name: string, cond: boolean) => { console.log((cond ? "PASS  " : "FAIL  ") + name); if (!cond) fails++; };
const text = (h: string) => h.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");
let bought = "";
for (let m = 0; m < 48 && !bought; m++) {
  for (const li of g.listings) {
    const rec = resolveRec(parcels, g, li.bbl);
    if (!rec || rec.class !== "multifamily" || !rec.bldgArea) continue;
    const r = executePurchase(g, parcels, li.bbl, li.ask, "cash", false, 1);
    if (r.err) continue;
    const h = r.s.holdings[li.bbl];
    if (h.tenants.length && (h.occ ?? 0) > 0.5) { g = r.s; bought = li.bbl; break; }
  }
  if (!bought) g = advanceMonth(g, parcels, bbls, built.adjacency);
}
ok("own an apartment house with flats let and a shop on the roll", !!bought);
if (bought) {
  useStore.setState({ game: g, parcels } as any);
  const page = text(renderToString(<PortfolioPage />));
  const m = page.match(/Largest tenant (.+?) · (\d+)% of rent/);
  console.log("Portfolio: " + (m ? m[0] : "(no largest-tenant row)"));
  ok("the shop is not called all the rent", !!m && Number(m[2]) < 100);
}
process.exit(fails ? 1 : 0);
`);

// The API rather than the CLI, for one plugin: Vite's `?worker&inline`
// imports (the sim and town workers) mean nothing to esbuild, and the page
// never starts a worker under renderToString, so each resolves to an empty
// class. The CLI cannot express that; it failed the whole harness instead.
const { build } = await import("esbuild");
try {
  await build({
    entryPoints: [ENTRY], bundle: true, format: "esm", platform: "node", jsx: "automatic", logLevel: "warning",
    alias: { "@": join(APP, "src") }, loader: { ".css": "empty" },
    external: ["react", "react-dom", "zustand", "maplibre-gl", "three", "pmtiles"],
    banner: { js: "globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.document = globalThis.document ?? { addEventListener() {}, removeEventListener() {} }; globalThis.location ??= { search: \"\", href: \"\", hash: \"\" };" },
    outfile: OUT,
    plugins: [{
      name: "vite-worker-stub",
      setup(b) {
        b.onResolve({ filter: /\?worker/ }, (a) => ({ path: a.path, namespace: "worker-stub" }));
        b.onLoad({ filter: /.*/, namespace: "worker-stub" }, () => ({ contents: "export default class {}", loader: "js" }));
      },
    }],
  });
} catch { process.exit(1); }
const run = spawnSync(process.execPath, [OUT], { stdio: "inherit", cwd: APP });
process.exit(run.status ?? 1);
