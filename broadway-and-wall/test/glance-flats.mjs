// AN APARTMENT HOUSE FOR SALE READS THE SAME ON EVERY LINE (playtest 2026-12-17).
//
//   node test/glance-flats.mjs
//
// The side card of a listed apartment building printed "$16.11/sf avg rent" in
// its header and "rent $11.70/sf avg" two lines down, and "100% occupancy"
// above "12,709 sf vacant". The header reads the flats (readMemo); the glance
// line and the offer desk's leasing outlook read the lease roll alone, which for
// flats holds only the ground-floor shop. This renders both against a listed
// apartment building with flats and fails if either line ignores them.
// Harness built the way test/leasing-page.mjs builds its own.
import { runPage } from "./page-render.mjs";

await runPage("glance-flats", String.raw`
import React from "react";
import { renderToString } from "react-dom/server";
import { useStore } from "@/state/store";
import { GlanceCard } from "@/ui/panels/GlanceCard";
import { OfferDesk } from "@/ui/panels/AcquireDesk";
import { readMemo } from "@/ui/panels/PropertyOverview";
import { makeCity, PROCEDURAL, REFERENCE_SEED } from "@/citygen/index.mjs";
import { E, show } from "game";
import { resolveRec, inPlace } from "@/iface/gen/value";

const { advanceMonth, firstListings, newGame, normalizeParcels } = E;

const built = makeCity(PROCEDURAL, REFERENCE_SEED, {});
normalizeParcels(built.parcels);
const parcels = built.parcels, bbls = Object.keys(parcels);
let g = firstListings(newGame(550991, parcels), parcels, bbls);
let fails = 0;
const ok = (name: string, cond: boolean) => { console.log((cond ? "PASS  " : "FAIL  ") + name); if (!cond) fails++; };
const text = (h: string) => h.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
let found = null as any;
for (let m = 0; m < 36 && !found; m++) {
  for (const li of g.listings) {
    const rec = resolveRec(parcels, g, li.bbl);
    if (!rec || rec.class !== "multifamily" || !rec.bldgArea) continue;
    const ip = inPlace(rec, g, li.bbl, li.ask);
    if (ip.h && (ip.h.occ ?? 0) > 0.5) { found = { li, rec }; break; }
  }
  if (!found) g = advanceMonth(g, parcels, bbls, built.adjacency);
}
ok("a listed apartment building with flats let", !!found);
if (found) {
  const { li, rec } = found;
  useStore.setState({ game: g, parcels, selectedBBL: li.bbl } as any);
  const memo = readMemo(g, parcels, rec, li.bbl);
  const glance = text(renderToString(<GlanceCard game={g} parcels={parcels} rec={rec} bbl={li.bbl} value={li.ask} />));
  const shown = glance.match(/In-place rent \$([\d.]+)\/sf/)?.[1];
  console.log("header avg rent " + memo.inPlaceRent?.toFixed(2) + " · glance line " + shown);
  ok("the glance line's avg rent is the header's", shown === memo.inPlaceRent?.toFixed(2));
  const offer = text(renderToString(<OfferDesk bbl={li.bbl} price={li.ask} />));
  const vac = offer.match(/Leasing outlook ([\d,]+) sf/)?.[1];
  const flatsEmpty = (rec.bldgArea) * (1 - memo.occ);
  console.log("occupancy " + (memo.occ * 100).toFixed(0) + "% · outlook " + (vac ?? "none") + " sf");
  ok("the leasing outlook does not count let flats as vacant", !vac || Number(vac.replace(/,/g, "")) <= flatsEmpty + 1);
}
process.exit(fails ? 1 : 0);
`);
