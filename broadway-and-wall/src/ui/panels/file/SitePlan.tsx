/**
 * A PRODUCT'S SITE PLAN, FROM ABOVE (BUILD_DESK_PLAN 6.2). A strip centre or
 * a warehouse is one storey on a site plan, so a section says nothing about
 * it: what decides it is how much of the lot the building gets once its car
 * park, its truck court and the open ground are on it. That layout is the
 * engine's (products.ts layoutProduct, carried on the plan as
 * `plan.product.site`): the building's feet, the stalls, the doors, and the
 * feet each takes. This draws it.
 *
 * WHAT IS TO SCALE AND WHAT IS NOT. Every band's AREA is the engine's, drawn
 * to scale on a lot of the lot's own area, and the stalls and doors are
 * counted out one by one. The ARRANGEMENT is a diagram: bands across a lot
 * drawn a little deeper than it is wide (the drawing's box is about square
 * and the labels take a column of it), the truck court behind the building,
 * the car park in front, the open ground on the street. The engine prices areas and
 * counts, not a drawing, so nothing here claims the lot's real outline.
 */
import type { ProductSite } from "@/shared/engineTypes";
import { sf } from "@/ui/format";

export type PlanKind = "excess" | "court" | "building" | "parking" | "open";
/** One band of the plan, in feet from the lot's rear-left corner. */
export interface PlanBand { k: PlanKind; sf: number; y: number; d: number }
export interface SitePlanRead { wFt: number; dFt: number; bands: PlanBand[] }

/** The lot drawn five wide to six deep: what fills the drawing's box beside a column of labels. */
const ASPECT = 5 / 6;
/** Rear to street. */
const ORDER: PlanKind[] = ["excess", "court", "building", "parking", "open"];

/** The plan's bands: each the engine's own area, as a strip across the lot, rear to street. They add up to the lot. */
export function sitePlanOf(site: ProductSite, lotSf: number): SitePlanRead {
  const wFt = Math.sqrt(Math.max(1, lotSf) * ASPECT), dFt = Math.max(1, lotSf) / wFt;
  const area: Record<PlanKind, number> = { excess: site.excessSf, court: site.courtSf, building: site.gsf, parking: site.parkingSf, open: site.openSf };
  const bands: PlanBand[] = [];
  let y = 0;
  for (const k of ORDER) {
    if (!(area[k] > 0)) continue;
    const d = area[k] / wFt;
    bands.push({ k, sf: area[k], y, d });
    y += d;
  }
  return { wFt, dFt, bands };
}

/** Where each stall's tick goes: double rows either side of an aisle, `stalls` of them exactly. Fractions of the car park's band. */
export function stallMarks(stalls: number, bandDepthFt: number): { x: number; y0: number; y1: number }[] {
  if (!(stalls > 0)) return [];
  // a parking module: a stall, a two-way aisle, a stall, about 60 ft [ULI, Dimensions of Parking: 18 + 24 + 18]
  const modules = Math.max(1, Math.round(bandDepthFt / 60));
  const rows = modules * 2, perRow = Math.ceil(stalls / rows);
  const out: { x: number; y0: number; y1: number }[] = [];
  const mod = 1 / modules, len = mod * 0.3;
  for (let r = 0; r < rows && out.length < stalls; r++) {
    const top = Math.floor(r / 2) * mod;
    const [y0, y1] = r % 2 === 0 ? [top + mod * 0.04, top + mod * 0.04 + len] : [top + mod * 0.96 - len, top + mod * 0.96];
    for (let i = 0; i < perRow && out.length < stalls; i++) out.push({ x: (i + 0.5) / perRow, y0, y1 });
  }
  return out;
}

/** About how wide a label of `n` characters is at the label size (10.5 px, the UI sans). */
const labelW = (n: number) => n * 5.6;
const LABEL: Record<PlanKind, (s: ProductSite, short: string) => string> = {
  building: (s, short) => `${short} · ${sf(s.gsf)}`,
  parking: (s) => `${s.stalls.toLocaleString()} stall${s.stalls === 1 ? "" : "s"} · ${sf(s.parkingSf)}`,
  court: (s) => `${s.doors} door${s.doors === 1 ? "" : "s"} · truck court ${sf(s.courtSf)}`,
  open: (s) => `open ground · ${sf(s.openSf)}`,
  excess: (s) => `land left over · ${sf(s.excessSf)}`,
};

export function SitePlan({ site, lotSf, short, color, caption, viewBox }: {
  site: ProductSite; lotSf: number;
  /** The product's short name. */
  short: string;
  /** The use's colour, for the building. */
  color: string;
  /** The line under the lot (the section's own: lot, district, FAR). */
  caption: string;
  viewBox: string;
}) {
  const plan = sitePlanOf(site, lotSf);
  // THE LOT AS LARGE AS THE BOX TAKES IT: the box is the section's (so the two
  // stages stand the same height beside the model), the title above, the
  // street and the caption below, and a column of labels to the right
  const [vx, , vw, vh] = viewBox.split(/\s+/).map(Number);
  const longest = Math.max(...plan.bands.map((b) => LABEL[b.k](site, short).length));
  const LT = 74, foot = 50, margin = 16;
  const LW = Math.max(80, Math.min(vw - 2 * margin - 11 - labelW(longest), (vh - LT - foot) * ASPECT));
  const LX = vx + margin + Math.max(0, (vw - 2 * margin - 11 - labelW(longest) - LW) / 2);
  const k = LW / plan.wFt, LH = plan.dFt * k;
  const park = plan.bands.find((b) => b.k === "parking");
  const bld = plan.bands.find((b) => b.k === "building");
  const court = plan.bands.find((b) => b.k === "court");
  // labels to the right of the lot, each beside its band, never closer than a line apart
  let last = -Infinity;
  const labels = plan.bands.map((b) => {
    const mid = LT + (b.y + b.d / 2) * k;
    const y = Math.max(mid, last + 13);
    last = y;
    return { b, mid, y };
  });
  const doorW = bld && site.doors > 0 ? Math.min(7, (LW / site.doors) * 0.6) : 0;
  return (
    <svg viewBox={viewBox} className="pf-studio-svg pf-plan" role="img"
      aria-label={`Site plan from above: ${short}, ${sf(site.gsf)} on a ${sf(lotSf)} lot, ${site.stalls} parking stalls${site.doors ? `, ${site.doors} dock doors` : ""}`}>
      <text x={LX + LW / 2} y={LT - 34} textAnchor="middle" className="pf-st-big">1 floor · {sf(site.gsf)}</text>
      <text x={LX + LW / 2} y={LT - 18} textAnchor="middle" className="pf-st-note">{Math.round(site.coverage * 100)}% of the lot under roof · seen from above</text>
      {plan.bands.map((b) => (
        <rect key={b.k} x={LX} y={LT + b.y * k} width={LW} height={Math.max(0.5, b.d * k)} className={"pf-plan-" + b.k}
          style={b.k === "building" ? { fill: color } : undefined} />
      ))}
      {/* every stall, counted out */}
      {park && stallMarks(site.stalls, park.d).map((m, i) => (
        <line key={i} className="pf-plan-stall" x1={LX + m.x * LW} x2={LX + m.x * LW} y1={LT + (park.y + m.y0 * park.d) * k} y2={LT + (park.y + m.y1 * park.d) * k} />
      ))}
      {/* every door, on the wall that faces the truck court */}
      {bld && court && Array.from({ length: site.doors }, (_, i) => (
        <rect key={i} className="pf-plan-door" x={LX + ((i + 0.5) / site.doors) * LW - doorW / 2} y={LT + bld.y * k - 1.5} width={doorW} height={3} />
      ))}
      <rect x={LX} y={LT} width={LW} height={LH} className="pf-plan-lot" />
      <line x1={LX - 12} x2={LX + LW + 12} y1={LT + LH + 7} y2={LT + LH + 7} className="pf-st-ground" />
      <text x={LX + LW / 2} y={LT + LH + 20} textAnchor="middle" className="pf-st-note">the street</text>
      {labels.map(({ b, mid, y }) => (
        <g key={b.k}>
          <line className="pf-plan-lead" x1={LX + LW} x2={LX + LW + 8} y1={mid} y2={y} />
          <text x={LX + LW + 11} y={y + 3.5} className={"pf-plan-lab" + (b.k === "building" ? " strong" : "")}>{LABEL[b.k](site, short)}</text>
        </g>
      ))}
      <text x={LX + LW / 2} y={LT + LH + 38} textAnchor="middle" className="pf-st-cap">{caption}</text>
    </svg>
  );
}
