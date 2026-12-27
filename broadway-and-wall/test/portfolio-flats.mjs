// THE PORTFOLIO'S EXPOSURE COUNTS THE FLATS (playtest 2026-12-17).
//
//   node test/portfolio-flats.mjs
//
// Owning one apartment house with a clothier on the ground floor, Portfolio
// printed "Largest tenant ... 100% of rent" beside a $289K rent roll the shop
// paid $52K of: the shares divided by the lease roll alone. This renders the
// page on such a building and fails if the shop is called all the rent.
import { runPage } from "./page-render.mjs";

await runPage("portfolio-flats", String.raw`
import React from "react";
import { renderToString } from "react-dom/server";
import { PortfolioPage } from "@/ui/panels/PortfolioPage";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";
import { E, show } from "game";
import { resolveRec } from "@/iface/gen/value";

const { advanceMonth, executePurchase, firstListings, newGame, normalizeParcels } = E;

const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels, bbls = Object.keys(parcels);
let g = firstListings(newGame(550991, parcels), parcels, bbls);
g = { ...g, cash: 80e6 };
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
  show(g, parcels);
  const page = text(renderToString(<PortfolioPage />));
  const m = page.match(/Largest tenant (.+?), (\d+)% of rent/);
  console.log("Portfolio: " + (m ? m[0] : "(no largest-tenant row)"));
  ok("the shop is not called all the rent", !!m && Number(m[2]) < 100);
}
process.exit(fails ? 1 : 0);
`);
