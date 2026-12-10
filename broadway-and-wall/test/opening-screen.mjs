// THE OPENING SCREEN: THE CRANES ARE UP, THE TAPE LEADS, A QUOTE SAYS WHY.
//
//   pnpm opening-screen
//
// Three things put on screen, rendered against a real month-zero
// game and asserted in the markup, the way test/leasing-page.mjs does it:
//   - Markets → Today prints the base rate, and a market's own page prints
//     a non-zero "Under construction" figure on a seed where the opening
//     pipeline seeded jobs (City → Pulse, which carried both, was replaced by
//     the Markets revamp: markets/Today.tsx and markets/MarketTab.tsx);
//   - the Marketplace leads with the live tape: "On the market" comes before
//     every other section, and an empty books desk takes no room;
//   - a refinance quote whose cheque is smaller than its three legs says why,
//     and the desk prints that reason under "Binding constraint".
// Same SSR build as leasing-page: esbuild, the @/ alias, css emptied, the
// browser packages external, window shimmed, and useSyncExternalStore handed
// the live snapshot so pages render the game rather than the start menu.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const APP = join(HERE, "..");
const ENTRY = join(HERE, ".opening-screen.tsx");
const OUT = join(HERE, ".opening-screen.mjs");

writeFileSync(ENTRY, String.raw`
import React from "react";
import { renderToString } from "react-dom/server";
import { useStore } from "@/state/store";
import { MarketsToday } from "@/ui/panels/markets/Today";
import { MarketTab } from "@/ui/panels/markets/MarketTab";
import { MarketPage } from "@/ui/panels/MarketPage";
import { RefiSection } from "@/ui/panels/RefiDesk";
import { sf } from "@/ui/format";
import { newGame, advanceMonth, firstListings } from "@/engine/sim";
import { executePurchase } from "@/engine/actions";
import { refiQuotes } from "@/engine/debt";
import { normalizeParcels } from "@/engine/mix";
import { resolveRec } from "@/engine/value";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";

const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels;
const bbls = Object.keys(parcels);
const adjacency = built.adjacency;

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log((cond ? "PASS  " : "FAIL  ") + name); if (!cond) fails++; };
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const origUses = React.useSyncExternalStore;
(React as any).useSyncExternalStore = (sub: any, get: any) => origUses(sub, get, get);
const render = (g: any, el: React.ReactElement) => { useStore.setState({ game: g, parcels, bbls } as any); return renderToString(el); };

// A SEED THAT SEEDS. Walk the seeds until the opening pipeline put at least
// one job up, so the pipeline assertion measures the screen, not the pro
// forma's mood on one seed (on half the seeds it clears nothing — HANDOFF §6).
let g: any = null;
for (let seed = 9085; seed < 9085 + 17 * 12 && !g; seed += 17) {
  const cand = firstListings(newGame(seed, parcels), parcels, bbls);
  if ((cand.cityJobs ?? []).length > 0) g = cand;
}
ok("some opening seed carries a construction pipeline at month zero", !!g);
if (!g) process.exit(1);

// 1. (The era label on the top bar and the Economy strip went with
// econ.eraLabel, which the engine no longer carries.)
const noop = () => {};
ok("Markets → Today prints the base rate", render(g, <MarketsToday openClass={noop} openRates={noop} openCity={noop} openBanks={noop} />).includes(g.econ.indexRate.toFixed(2) + "%"));

// 2. THE CRANES ARE UP on the market's own page (Markets → that class).
const pipeSf = Object.values(g.econ.pipeline ?? {}).reduce((a: number, v: any) => a + (v ?? 0), 0) as number;
ok("the economy's pipeline view carries the seeded jobs (" + sf(pipeSf) + ")", pipeSf > 0);
const seededRow = (["office", "retail", "multifamily", "industrial"] as const).find((k) => (g.econ.pipeline?.[k] ?? 0) > 0);
const research = seededRow ? render(g, <MarketTab k={seededRow} openIndustries={noop} openPortfolio={noop} openBanks={noop} />) : "";
// the page's own figure: "Under construction" then its value (MarketTab's Fig, in k/M sf)
const fig = /Under construction<\/span><span class="mq-v">([^<]*)</.exec(research)?.[1] ?? "";
ok("the " + (seededRow ?? "—") + " page prints a non-zero Under construction figure (" + fig + " against " + (seededRow ? sf(g.econ.pipeline[seededRow]) : "—") + ")",
  !!seededRow && /[1-9]/.test(fig));

// 3. THE MARKETPLACE LEADS WITH THE TAPE.
const market = render(g, <MarketPage />);
const iTape = market.indexOf("On the market ·");
// the shops' ledger moved to its own Brokers tab (MarketPage.tsx BrokersPage),
// so what leads is read off the page's own section heads: the tape is the first
const iFirst = market.indexOf('class="page-section"');
ok("the tape is on the page", iTape >= 0);
ok("the tape is the page's first section", iTape >= 0 && market.lastIndexOf('class="page-section"', iTape) === iFirst);
if ((g.portfolios ?? []).length === 0) {
  // an empty books desk is no section at all: a zero drops out of the summary line (cleanup plan §3)
  ok("an empty books desk takes no room", !market.includes("Books for sale ·") && !market.includes("books for sale"));
}

// 4. A REFINANCE QUOTE SAYS WHY. Buy on the tape until a desk's cheque carries
// a reason (a rent-roll haircut or an advance below the stated rate).
let h = { ...g, cash: 80e6 };
let found: { bbl: string; q: any } | null = null;
for (let m = 0; m < 48 && !found; m++) {
  h = advanceMonth(h, parcels, bbls, adjacency);
  for (const li of [...h.listings]) {
    const rec = resolveRec(parcels, h, li.bbl);
    if (!rec || h.holdings[li.bbl] || rec.class === "land" || !rec.bldgArea) continue;
    const r = executePurchase(h, parcels, li.bbl, li.ask, "cash", false, 1);
    if (r.err) continue;
    h = r.s;
    const { quotes } = refiQuotes(h, parcels, li.bbl);
    const q = quotes.find((x) => x.available && x.maxProceeds > 0 && x.bindingWhy);
    if (q) { found = { bbl: li.bbl, q }; break; }
  }
}
ok("a bought building drew a quote with a reason on it", !!found);
if (found) {
  const { bbl, q } = found;
  ok("every haircut is named: haircut ×" + q.haircut.toFixed(2) + (q.haircut < 0.995 ? " and the reason says so" : " (none this time)"),
    q.haircut >= 0.995 || /off for the roll/.test(q.bindingWhy));
  const desk = render(h, <RefiSection bbl={bbl} />);
  ok("the desk prints its Binding constraint", desk.includes("Binding constraint"));
  // The selected desk prints bindingWhy under "Binding constraint"; every other
  // desk's row prints its haircut sentence (why) and, when it also sized
  // below its stated advance, the advance reason on a second line.
  const reason = q.advanceWhy ?? q.bindingWhy;
  ok("the desk prints the reason: " + reason.slice(0, 60) + "…", desk.includes(esc(reason)));
  ok("the Advance column shows the sized rate today (" + (q.advanceToday * 100).toFixed(0) + "%)", desk.includes((q.advanceToday * 100).toFixed(0) + "%"));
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
    banner: { js: "globalThis.window = globalThis; globalThis.addEventListener ??= () => {}; globalThis.removeEventListener ??= () => {}; globalThis.document = globalThis.document ?? { addEventListener() {}, removeEventListener() {}, documentElement: { getAttribute() { return null; } } };" },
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
