// THE HOVER CARD — a building's numbers before you commit to a click.
//
// Everything here is read off the same functions the property panel prints
// (cityAppraisal, goingIn, marketRentPsfYr, ownerAt), so pointing and
// clicking can never disagree about a building. Nothing is computed for the
// card alone. Occupancy is labelled the way the panel labels it: "in place"
// only when the owner has shown a rent roll (or it is yours), otherwise the
// market's estimate — a glance must not leak what a buyer cannot know.
import { historicWord } from "@/ui/kit/Historic";
import { jobTrouble } from "@/iface/gen/jobTrouble";
import type { GameState } from "@/shared/types/engine/types";
import { jobSite } from "@/shared/cityJobs";
import { monthLabel } from "@/shared/types";
import type { ParcelRecord } from "@/data/types";
import { buildTier, cityAppraisal, resolveRec } from "@/iface/gen/value";
import { demandNow } from "@/iface/gen/demand";
import { mixOf } from "@/iface/gen/mix";
import { productOf } from "@/shared/products";
import { apMid, appraisedLabel, goingIn, occRead } from "@/ui/panels/shared";
import { usd } from "@/ui/format";

export const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const row = (k: string, v: string, cls = "") =>
  `<div class="ht-row${cls ? " " + cls : ""}"><span>${esc(k)}</span><b>${esc(v)}</b></div>`;

/**
 * THE FOUR NUMBERS (owner, Oct 2026: "Appraised $, occupancy, building sqft,
 * land acreage. Just those"). Read off the same functions the property panel
 * prints, so the glance and the click agree. Occupancy is null on a vacant
 * lot or a site under construction.
 */
export function hoverBasics(g: GameState, parcels: Record<string, ParcelRecord>, rec0: ParcelRecord) {
  const bbl = rec0.bbl;
  const rec = resolveRec(parcels, g, bbl) ?? rec0;
  const own = g.holdings?.[bbl];
  // January's, at the middle of its range, as the card and the page have it
  const appraised = apMid(bbl, cityAppraisal(g, bbl).v);
  const building = rec.class !== "land" && rec.bldgArea > 0 && !g.developments?.[bbl];
  let occ: number | null = null;
  if (building) {
    if (own) occ = occRead(rec, own).lettableOcc;
    else { const ip = goingIn(g, bbl, appraised); occ = ip.h ? occRead(rec, ip.h).lettableOcc : ip.occ; }
  }
  // the demand score the property desk prints (owner, Oct 2026: "when you hover over a parcel, it should show its demand score")
  const demand = Math.round(demandNow(g, rec));
  // UNDER CONSTRUCTION (owner, Oct 2026): when it delivers, how big, what it is —
  // the city's one delivery queue, whoever is building it
  const proj = (g.econ.deliveryQueue ?? []).find((p) => p.bbl === bbl && p.status !== "cancelled" && p.deliverM > g.month);
  const uc = proj ? {
    deliverM: proj.deliverM,
    sf: Math.round(Object.values(proj.sfByUse).reduce((a, v) => a + (v ?? 0), 0)),
    uses: Object.entries(proj.sfByUse).filter(([, v]) => (v ?? 0) > 0).sort((a, b2) => (b2[1] ?? 0) - (a[1] ?? 0)).map(([k]) => USE_WORD[k] ?? k),
    stalled: proj.status === "stalled",
  } : null;
  // ...AND WHETHER IT IS IN TROUBLE (engine/jobTrouble.ts)
  const job = (g.cityJobs ?? []).find((j) => j.bbl === bbl);
  const trouble = job ? jobTrouble(g, job) : null;
  // A conversion still shows the old building on the map. Read the new plan until delivery.
  const plan = g.developments?.[bbl] ?? job;
  const quality = plan ? buildTier(plan.spec).label : building ? buildTier(rec.buildSpec).label : null;
  const stories = plan ? plan.floors : building ? rec.floors : 0;
  return { address: rec.address, quality, stories, assetClass: (!building && jobSite(g, bbl)) || assetClassOf(rec, building), appraised, occ, demand, uc, trouble, bldgSf: building ? Math.round(rec.bldgArea) : 0, acres: rec.lotArea / 43560 };
}

/**
 * WHAT KIND OF BUILDING IT IS (owner, Dec 2026: "When you hover over a
 * building it should tell you the asset class"): its uses by share of floor
 * area, the largest first (a use under a tenth of the building is a ground
 * floor's corner, not a class), and the product it was built as where it was
 * built as one (products.ts). A lot with no standing building is land.
 */
function assetClassOf(rec: ParcelRecord, building: boolean): string {
  if (!building) return rec.class === "land" || !(rec.bldgArea > 0) ? "Vacant land" : "Land";
  const mix = mixOf(rec);
  const uses = Object.entries(mix).filter(([, v]) => (v ?? 0) >= 0.1).sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0)).map(([k]) => USE_WORD[k] ?? k);
  const word = uses.length ? uses.join(" + ") : (USE_WORD[rec.class] ?? rec.class);
  const prod = productOf(rec.product);
  return prod ? `${word} · ${prod.short}` : word;
}

const USE_WORD: Record<string, string> = { office: "Office", retail: "Retail", multifamily: "Apartments", industrial: "Industrial" };

export const acresText = (ac: number) => (ac >= 10 ? ac.toFixed(0) : ac >= 1 ? ac.toFixed(1) : ac.toFixed(2)) + " ac";

export function tipHtml(g: GameState, parcels: Record<string, ParcelRecord>, rec0: ParcelRecord): string {
  const b = hoverBasics(g, parcels, rec0);
  return [
    `<div class="ht-addr">${esc(b.address)}</div>`,
    ...(historicWord(g, rec0.bbl) ? [`<div class="ht-historic">${esc(historicWord(g, rec0.bbl)!)}</div>`] : []),
    row("Asset class", b.assetClass),
    ...(b.quality ? [row("Build quality", b.quality)] : []),
    ...(b.stories > 0 ? [row("Stories", Math.round(b.stories).toLocaleString())] : []),
    row(appraisedLabel(g, rec0.bbl, "Appraised"), usd(b.appraised)),
    row("Demand", `${b.demand} / 100`),
    ...(b.uc ? [
      row("Building", `${b.uc.uses.join(" + ")} · ${b.uc.sf.toLocaleString()} sf`),
      row(b.uc.stalled ? "Stalled, was due" : "Expected delivery", monthLabel(b.uc.deliverM), b.uc.stalled ? "bad" : ""),
    ] : []),
    ...(b.trouble ? [row("Construction", b.trouble.label, "bad")] : []),
    row("Occupancy", b.occ == null ? "—" : `${Math.round(b.occ * 100)}%`, b.occ != null && b.occ < 0.75 ? "bad" : ""),
    ...(b.uc ? [] : [row("Building", b.bldgSf ? `${b.bldgSf.toLocaleString()} sf` : "—")]),
    row("Land", acresText(b.acres)),
  ].join("");
}
