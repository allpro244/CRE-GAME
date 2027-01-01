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
//     and the desk prints that reason on that lender's row.
// Same SSR build as leasing-page: esbuild, the @/ alias, css emptied, the
// browser packages external, window shimmed, and useSyncExternalStore handed
// the live snapshot so pages render the game rather than the start menu.
import { runPage } from "./page-render.mjs";

await runPage("opening-screen", String.raw`
import React from "react";
import { renderToString } from "react-dom/server";
import { MarketsToday } from "@/ui/panels/markets/Today";
import { MarketTab } from "@/ui/panels/markets/MarketTab";
import { MarketPage } from "@/ui/panels/MarketPage";
import { RefiSection } from "@/ui/panels/RefiDesk";
import { sf } from "@/ui/format";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";
import { E, show } from "game";
import { refiQuotes } from "@/iface/gen/debt";
import { resolveRec } from "@/iface/gen/value";
import { loanWords } from "@/ui/panels/purchaseTerms";
import { lentOn } from "@/ui/panels/loanBasis";

const { advanceMonth, executePurchase, firstListings, newGame, normalizeParcels } = E;

const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels;
const bbls = Object.keys(parcels);
const adjacency = built.adjacency;

let fails = 0;
const ok = (name: string, cond: boolean) => { console.log((cond ? "PASS  " : "FAIL  ") + name); if (!cond) fails++; };
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;");
const render = (g: any, el: React.ReactElement) => { show(g, parcels); return renderToString(el); };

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
// its figures sit under "All figures", which is drawn once opened: opened here, as a player who left it open has it
const kept = (globalThis as any).localStorage;
Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: { getItem: (id: string) => (id === "bw:fold:markets:all" ? "1" : null), setItem: noop, removeItem: noop } });
const research = seededRow ? render(g, <MarketTab k={seededRow} openIndustries={noop} openPortfolio={noop} openBanks={noop} />) : "";
Object.defineProperty(globalThis, "localStorage", { configurable: true, writable: true, value: kept });
// the page's own figure: "Under construction" then its value (MarketTab's Fig, in k/M sf)
const fig = /Under construction<\/td><td class="n[^"]*">([^<]*)</.exec(research)?.[1] ?? "";
ok("the " + (seededRow ?? "—") + " page prints a non-zero Under construction figure (" + fig + " against " + (seededRow ? sf(g.econ.pipeline[seededRow]) : "—") + ")",
  !!seededRow && /[1-9]/.test(fig));

// 3. THE MARKETPLACE LEADS WITH THE TAPE.
const market = render(g, <MarketPage />);
const tape = market.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
// (its first tab was "All" until #2217, which gave your own listings a tab beside it)
ok("the tape is on the page, every listing on it", tape.includes("|For sale |" + g.listings.length + "|"));
// (packages of buildings go over it, when there are any)
ok("the tape is the page's first section", (g.portfolios ?? []).length > 0 || tape.startsWith("|For sale |" + g.listings.length + "|"));
if ((g.portfolios ?? []).length === 0) {
  // an empty books desk is no section at all: a zero drops out of the summary line (cleanup plan §3)
  ok("an empty books desk takes no room", !market.includes("mkt-pkg"));
}

// 4. A REFINANCE QUOTE SAYS WHY. The desk gives the reason of the lender it is open on, so that lender's quote is the one
// read, off its own row. Buy on the tape until one desk's lender carries a reason (a rent-roll haircut or an advance below
// the stated rate) and another's cut nothing, in town after town: which buildings are for sale, and which lenders want
// them, moves with every change to the firms.
type Read = { bbl: string; q: any; row: string };
const read = (h: any, bbl: string, quotes: any[]): Read | null => {
  const desk = render(h, <RefiSection bbl={bbl} />).replace(/<!-- -->/g, "");
  const row = desk.split("<tr").find((t) => t.includes('aria-selected="true"'))?.split("</tr>")[0] ?? "";
  const q = quotes.find((x) => x.available && x.maxProceeds > 0 && row.includes(">" + esc(x.lender + ", " + loanWords(x)) + "<"));
  return q ? { bbl, q, row } : null;
};
let found: Read | null = null, at: any = null, desks = 0, unread = 0, uncut = 0, silent = 0;
for (let seed = 9085; seed < 9085 + 17 * 6 && !(found && uncut); seed += 17) {
  let h: any = { ...firstListings(newGame(seed, parcels), parcels, bbls), cash: 80e6 };
  for (let m = 0; m < 24 && !(found && uncut); m++) {
    h = advanceMonth(h, parcels, bbls, adjacency);
    for (const li of [...h.listings]) {
      const rec = resolveRec(parcels, h, li.bbl);
      if (!rec || h.holdings[li.bbl] || rec.class === "land" || !rec.bldgArea) continue;
      const r = executePurchase(h, parcels, li.bbl, li.ask, "cash", false, 1);
      if (r.err) continue;
      h = r.s;
      const { quotes } = refiQuotes(h, parcels, li.bbl);
      if (!quotes.some((x) => x.available && x.maxProceeds > 0)) continue;
      const d = read(h, li.bbl, quotes);
      desks++;
      if (!d) { unread++; continue; }
      if (!d.q.why) { uncut++; if (!/Limited by \S/.test(d.row)) silent++; }
      if (!found && d.q.bindingWhy) { found = d; at = h; }
      if (found && uncut) break;
    }
  }
}
ok("the desk opens on a lender that will lend (" + desks + " desks read)", desks > 0 && unread === 0);
ok("a bought building drew a quote with a reason on it", !!found);
ok("a lender that cut nothing off its loan says what limits it (" + uncut + " desks)", uncut > 0 && silent === 0);
if (found) {
  const { bbl, q, row } = found;
  ok("every haircut is named: haircut ×" + q.haircut.toFixed(2) + (q.haircut < 0.995 ? " and the reason says so" : " (none this time)"),
    q.haircut >= 0.995 || /% less (because|for)/.test(q.bindingWhy));
  // a lender's row prints why its loan is cut and, when it also sized below its stated advance, that reason under it;
  // one with no cut prints what limits it
  const reason = q.why ?? q.bindingWhy;
  ok("the desk prints the reason: " + reason.slice(0, 60) + "…", row.includes(esc(reason)) && (!q.advanceWhy || row.includes(esc(q.advanceWhy))));
  // the loan over what this lender lends on: the appraisal, or what you paid if that is less
  const on = lentOn(at, at.holdings[bbl], q, refiQuotes(at, parcels, bbl).value), share = ((100 * q.maxProceeds) / on).toFixed(0) + "%";
  ok("the Advance column shows the sized rate today (" + share + ")", row.includes(">" + share + "<"));
}
process.exit(fails ? 1 : 0);
`);
