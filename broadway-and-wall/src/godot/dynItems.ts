// Every lot the game has changed since the city was generated, as Godot draws it (world.gd
// set_dyn). The same three sources the old map reads (MapView.tsx, the player-buildings effect):
// the player's own jobs, everyone else's jobs, and buildings delivered or cleared since.
//
// THE PLAYER'S OWN DESIGN (BuildingDesign) goes with their jobs and the buildings they delivered:
// the facade, the roof and the crown they named, shops at grade, and the form. The form is solved
// here, as the Build desk does (citygen/forms.mjs formTiers, the player's custom stack included);
// `fp` is the footprint it stands on. That is drawn out to the lot (fillLots.ts), wider than the
// one the pro forma prices. A building delivered in the last three months flies opening bunting.
import { siteOutline } from "@/map/siteRing";
import { drawnShare, standOn } from "./fillLots";
import { finish } from "./finishes";
import { siteDetails } from "./siteDetails";
import { secondaryFacade } from "./facades";
import type { DesignPreview } from "@/state/store";
import { jobTrouble } from "@/iface/gen/jobTrouble";
import { stoppedShare, workShare } from "@/shared/cityJobs";
export { jobSite } from "@/shared/cityJobs";
import type { BuildingDesign, BuiltClass, BuiltOverride, GameState } from "@/shared/types/engine/types";
import { START_YEAR } from "@/shared/types";
import { CUSTOM_FORM, formTiers, schemeFootprint, stackBands } from "@/citygen/forms.mjs";
import { signatureParts, type Landmark } from "./landmarks";
import { fitSky, type StreetSky } from "./streetSky";
import { masonItem, readWhole, type MasonItem } from "./masonDesign";

const FLOOR_M = 3.55;   // MapView: one storey, the city's
type LL = [number, number];
/** The design fields Godot reads (world.gd _dyn_building). */
export type DynDesign = Pick<BuildingDesign, "facade" | "roof" | "crown" | "base" | "depth" | "depthAdd" | "second" | "corner" | "trim"> & StreetSky;
export interface DynItem {
  product?: string; stalls?: number;
  finish?: ReturnType<typeof finish>;
  bbl: string; cls: string; h: number; floors: number; year: number;
  cons?: boolean; prog?: number; stopped?: boolean; cov?: number;
  /** how much of its lot it is drawn on, where that is not all of it (fillLots.ts drawnShare) */
  fill?: number;
  /** a picture of the building that stands there now: Godot knows it (desk_preview.gd _standing) */
  stands?: boolean;
  /** the player's design, as drawn */
  design?: DynDesign;
  /** shops at grade (the scheme's retail share) */
  shops?: boolean;
  /** delivered in the last three months: opening bunting */
  fresh?: boolean;
  /** the footprint (payload metres) and the form's tiers on it, where the design names a form */
  fp?: LL[];
  /** Outer boundary on the surviving deed. Folded deeds only clear the original scenery. */
  site?: LL[];
  foldedInto?: string;
  tiers?: { ring: LL[]; base: number; top: number; /** the player's own steps: how far in from the footprint, every side */ inset?: number }[];
  /** a landmark form the player picked (design.signature): its parts, drawn in place of the block */
  sig?: Landmark;
  /** a whole design from rules, or a rooftop for the older walls (masonDesign.ts) */
  mason?: MasonItem;
}

/** The lots in the payload's metres (cityPayload parcels[].ring), by bbl. */
export type LotRings = Map<string, LL[]>;

/** Dissolve only assembled parcels, in the same metre frame as the city.
 * Never overwrite the deed map. Loading another save can undo an assembly. */
export function assembledSites(merged: GameState["merged"], lots?: LotRings): LotRings {
  const groups = new Map<string, LL[][]>();
  if (lots && merged) for (const [child, root] of Object.entries(merged)) {
    const parent = lots.get(root), part = lots.get(child);
    if (!parent || !part || child === root) continue;
    if (!groups.has(root)) groups.set(root, [parent]);
    groups.get(root)!.push(part);
  }
  const result: LotRings = new Map();
  for (const [root, rings] of groups) {
    const ring = siteOutline(rings);
    if (ring) result.set(root, ring);
  }
  return result;
}

function designed(it: DynItem, d: BuildingDesign | undefined, lots: LotRings | undefined, cov: number | undefined, klass: string, seed: number): DynItem {
  if (!d && !it.site) return it;
  // (a planned shop or shed keeps to its plan, which has a car park in it)
  const priced = (lot: LL[]) => schemeFootprint(lot, Math.min(1, Math.max(0.3, cov ?? 0.78))) as LL[];
  const ground = (lot: LL[]) => it.product ? priced(lot).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100] as LL) : standOn(lot, it.fill);
  if (it.site && it.h > 0) it.fp = ground(it.site);
  if (!d) return it;
  // (what suits it as it stands: its use, floors and shops can change without the desk)
  const pick: DynDesign = readWhole(d)?.key || d.signature || it.product ? {} : fitSky(d, klass, it.shops ?? klass === "retail", it.floors);
  const whole = masonItem(d, it.floors);
  // (a whole design that does not go to this height leaves the street's choice, not the style it stands in for)
  if (d.facade && (whole?.key || !readWhole(d)?.key)) pick.facade = d.facade;
  if (d.roof) pick.roof = d.roof;
  if (d.crown) pick.crown = d.crown;
  if (d.base) pick.base = d.base;
  if (d.depth) pick.depth = d.depth;
  if (d.depthAdd?.length) pick.depthAdd = d.depthAdd;
  if (d.trim !== undefined) pick.trim = d.trim;
  if (d.second) {
    const facade = secondaryFacade(d.second.facade);
    if (facade) pick.second = { ...d.second, facade };
  }
  if (d.corner) pick.corner = d.corner;
  if (Object.keys(pick).length) it.design = pick;
  const lot = it.site ?? lots?.get(it.bbl);
  if (whole) {
    it.mason = whole;
    if (lot && lot.length >= 3) it.fp ??= ground(lot);
  }
  // a design measured before every form stood on the footprint (formRetained > 1) stands as the
  // plain block it was priced as (RealCity's rule)
  const form = d.form && !((d.formRetained ?? 1) > 1) ? d.form : undefined;
  // a landmark form replaces the massing and the crown (RealCity's rule)
  if (lot && lot.length >= 3 && d.signature) {
    // (a form that does not go so wide stands on the ground it was priced on)
    const sig = [it.fp ?? ground(lot), priced(lot)].map((fp) => () => signatureParts(it.bbl, fp, it.h, klass, it.year, d, seed)).reduce<Landmark | null>((a, solve) => a ?? solve(), null);
    if (sig) { it.sig = sig; return it; }
  }
  if (lot && lot.length >= 3 && form) {
    const solve = (footprint: LL[]) => formTiers({ bbl: it.bbl, footprint, lotRing: lot, hM: it.h, year: it.year, klass, form, stack: d.stack });
    let fp = it.fp ?? ground(lot), t = solve(fp);
    if (!t?.length) t = solve(fp = priced(lot));
    if (t && t.length) {
      const r2 = (v: number) => Math.round(v * 100) / 100;
      it.fp = fp.map(([x, y]) => [r2(x), r2(y)]);
      const own = form === CUSTOM_FORM ? stackBands(it.h, d.stack!) as { z0: number; d: number }[] : [];
      it.tiers = t.map((x) => {
        const step = own.find((b) => Math.abs(b.z0 - x.base) < 0.01);
        return { ring: (x.ring as LL[]).map(([a, b]) => [r2(a), r2(b)] as LL), base: r2(x.base), top: r2(x.top), ...(step && { inset: r2(step.d) }) };
      });
    }
  }
  return it;
}

/** The use with the most floor area, by the engine's rule (dominantOf): the class a building opens as. Worked out here
 *  because the engine answers a moment later, and until then every scheme would be drawn as offices. */
export function mainUse(mix: Partial<Record<BuiltClass, number>>): BuiltClass {
  return (Object.entries(mix) as [BuiltClass, number][]).reduce((a, b) => (b[1] > a[1] ? b : a), ["office", -Infinity] as [BuiltClass, number])[0];
}
/** The share of its lot it is drawn on, where that is not all of it. */
const drawn = (...a: Parameters<typeof drawnShare>) => { const fill = drawnShare(...a); return fill === undefined ? {} : { fill }; };
/** What a job goes up as is what it opens as: its main use, and shops or none at the street. */
const opensAs = (j: { use: string; mix?: Partial<Record<BuiltClass, number>> }) =>
  ({ cls: j.mix ? mainUse(j.mix) : j.use === "mixed" ? "office" : j.use, ...(j.mix && { shops: (j.mix.retail ?? 0) > 0.001 }) });

/** Same shape solver and design serialization as a delivered building. */
export function deskItem(p: DesignPreview, lots: LotRings, seed: number, month: number, site?: LL[]): DynItem {
  const cls = p.cls ?? p.use;
  if (p.stands) return { bbl: p.bbl, stands: true, cls, h: p.floors * FLOOR_M, floors: p.floors, year: p.year ?? START_YEAR };
  // The delivered footprint follows the actual stacked uses, including an office with shops.
  // Before a plan exists only the project use is known.
  const footprintClass = !p.mix && p.use === "mixed" ? "mixed" : cls;
  return designed({ ...siteDetails(p), ...(site && { site }), bbl: p.bbl, finish: finish(p.spec, p.grades), cls, floors: p.floors, h: p.floors * FLOOR_M,
    year: p.year ?? START_YEAR + Math.floor(month / 12), cov: p.cov, ...drawn(p.cov, footprintClass, p.mix, p.product), shops: p.shops },
    p.design, lots, p.cov, cls, seed);
}

/**
 * A job is drawn as a site until it opens. Godot draws the finished building from 0.95 (world.gd `_open_site`), and a job in
 * its last months, or one whose opening kept slipping, stood there complete on a lot the pages still called land.
 */
const STILL_A_SITE = 0.94;

export function dynItems(game: GameState, lots?: LotRings): DynItem[] {
  const out: DynItem[] = [];
  const nowYear = START_YEAR + Math.floor(game.month / 12);
  const seed = (game.citySeed ?? 1) >>> 0;
  const assembled = assembledSites(game.merged, lots);
  const sites = new Set<string>();
  function add(it: DynItem, design?: BuildingDesign) {
    const site = assembled.get(it.bbl);
    if (site) {
      it.site = site;
      assembled.delete(it.bbl);
    }
    out.push(it.h > 0 ? designed(it, design, lots, it.cov, it.cls, seed) : it);
  }
  // A folded lot can be naturally vacant (absent from built), or have a teardown
  // record. Suppress both its original scenery and any separate pick volume.
  for (const [child, root] of Object.entries(game.merged ?? {})) {
    if (!assembled.has(root) || !lots?.has(child) || child === root) continue;
    out.push({ bbl: child, foldedInto: root, h: 0, cls: "land", floors: 0, year: 0 });
    sites.add(child);
  }
  // A finished building. A conversion works inside one that stands, so what is drawn there, during the works and after
  // them, is that building as it was (`shell`): null is the town's own, which Godot draws itself.
  function stand(bbl: string, b: BuiltOverride | null) {
    if (!b) return;
    // bunting for the first three months after delivery: a grand opening (MapView's rule)
    const dM = game.holdings[bbl]?.deliveredM;
    const fresh = dM !== undefined && game.month - dM <= 3;
    // a teardown leaves {bldgArea: 0}: an empty lot, drawn as nothing on it
    const it: DynItem = { ...siteDetails(b), bbl, cls: b.class, h: (b.bldgArea ?? 1) > 0 ? b.floors * FLOOR_M : 0, floors: b.floors, year: b.yearBuilt || nowYear, cov: b.cov, ...drawn(b.cov, b.class, b.mix, b.product) };
    if (fresh) it.fresh = true;
    if (b.mix) it.shops = (b.mix.retail ?? 0) > 0.001;
    add(it, b.design);
  }
  for (const d of Object.values(game.developments ?? {})) {
    if (sites.has(d.bbl)) continue;
    if (d.shell !== undefined) { stand(d.bbl, d.shell); sites.add(d.bbl); continue; }
    const prog = Math.min(STILL_A_SITE, workShare(d, game.month, 1));
    add({ ...siteDetails(d), bbl: d.bbl, ...opensAs(d), h: d.floors * FLOOR_M, floors: d.floors, year: START_YEAR + Math.floor(d.deliverM / 12), cons: true, prog, cov: d.coverage, ...drawn(d.coverage, d.use, d.mix, d.product) }, d.design);
    sites.add(d.bbl);
  }
  for (const j of game.cityJobs ?? []) {
    if (sites.has(j.bbl) || (game.built?.[j.bbl]?.bldgArea ?? 0) > 0 || game.developments?.[j.bbl]) continue;
    if (j.shell !== undefined) { stand(j.bbl, j.shell); sites.add(j.bbl); continue; }
    const prog = Math.min(STILL_A_SITE, j.orphaned ? stoppedShare(j) : workShare(j, game.month, 1));
    const tr = jobTrouble(game, j);
    const stopped = !!tr && (tr.label.startsWith("Stalled") || tr.label === "Loan cut off");
    add({ bbl: j.bbl, ...opensAs(j), h: j.floors * FLOOR_M, floors: j.floors, year: START_YEAR + Math.floor(j.deliverM / 12), cons: true, prog, stopped, cov: (j as { coverage?: number }).coverage, ...drawn((j as { coverage?: number }).coverage, j.use, j.mix, j.product) });
    sites.add(j.bbl);
  }
  for (const [bbl, b] of Object.entries(game.built ?? {})) {
    // a job site stands on the cleared lot: the site is what is there (Godot keys items by bbl)
    if (!sites.has(bbl)) stand(bbl, b.shell === undefined ? b : b.shell);
  }
  for (const [bbl, site] of assembled) {
    out.push({ bbl, site, h: 0, cls: "land", floors: 0, year: 0 });
  }
  return out;
}
