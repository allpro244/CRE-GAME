// WHOLE DESIGNS FROM RULES (broadway-and-wall/mason): a building whose shape, street level, materials and rooftop were
// drawn to go together. The Build desk writes the choice as one word in BuildingDesign.kit, which the engine carries and
// never prices (engine-rs dev.rs, devmonth.rs), with a wall style of facades.gd beside it for whatever cannot draw one:
//   mason1:<design>:<shape>:<street>:<finish>:<rooftop>
// <design> is "-" for the older walls with a rooftop of their own. <rooftop> is one of ROOFS and the number of its plan
// ("pool", "pool3"), "none" for a bare roof, or "" for what a building like it has. Anything else in `kit` is no design.
import type { BuildingDesign } from "@/shared/engineTypes";

export type Pick3 = 1 | 2 | 3;
export interface Whole {
  /** "" where the older walls stand under the rooftop */
  key: string;
  shape: Pick3; ground: Pick3; finish: Pick3;
  /** as in `kit` above */
  roof: string;
}
/** How Godot has it (mason.gd built and crown). */
export interface MasonItem { key: string; shape?: Pick3; ground?: Pick3; finish?: Pick3; roof?: string }

/** The rooftops a player can choose, with the least roof (metres) each needs, and the plans of each in the order of
 *  mason/src/roofs.rs (PLANS). The colours, paving and planting come from the lot, so two alike never look alike. */
export const ROOFS: { key: string; name: string; blurb: string; side: number; area: number; plans: string[] }[] = [
  { key: "garden", name: "Garden", blurb: "Lawns, beds and trees with a place to sit", side: 7, area: 80,
    plans: ["Big lawn", "Formal beds", "Wild meadow", "Grove", "Timber steps", "Orchard", "Raked gravel", "Ribbons"] },
  { key: "pool", name: "Pool deck", blurb: "A pool with sun beds and shade", side: 11, area: 220,
    plans: ["Lap pool", "Round two sides", "Island pool", "Round pool", "Two levels", "Checkerboard", "Formal pool", "Slanted pool"] },
  { key: "cafe", name: "Sky café", blurb: "Tables in the open, a bar, and shade over them", side: 9, area: 140,
    plans: ["Parasols", "Long bar", "Sails", "Glass room", "Open-air cinema", "Beer garden", "Round bar"] },
  { key: "court", name: "Sports", blurb: "A court or a track in the open", side: 15, area: 420,
    plans: ["Basketball", "Tennis", "Running track", "Bocce", "Soccer", "Playground", "Beach volleyball"] },
  { key: "farm", name: "Rooftop farm", blurb: "Beds, trees or glasshouses that feed the building", side: 8, area: 110,
    plans: ["Raised beds", "Open field", "Glasshouses", "Glass vaults", "Fruit trees", "Vines", "Wheel of beds"] },
  { key: "solar", name: "Solar roof", blurb: "Panels over the roof", side: 6, area: 60,
    plans: ["Rows", "Canopy", "In a meadow", "Arcs", "Checkerboard", "Low tents", "Round a garden"] },
];

/** The wall style that stands in for a design where only facades.gd's walls can be drawn. Each is in the Build desk's book. */
export const STAND_INS: Record<string, string> = {
  mainst: "strip", fold: "strip", vaults: "strip", liner: "streamline", saw: "flex", sheds: "garden", steps: "podium",
  precast: "waffle", bronze: "madison", stone: "parkstone", frames: "recessed", deco: "artdeco", stairs: "postmodern",
  rods: "screen", arches: "vault", gothic: "gothic",
};

const WORD = /^mason1:([a-z][a-z_]*|-):([1-3]):([1-3]):([1-3]):([a-z]*[0-9]?)$/;

/** The design in a building's `kit`, or null. An unknown design or rooftop (a later game's) is none. */
export function readWhole(d: BuildingDesign | undefined): Whole | null {
  const m = typeof d?.kit === "string" ? WORD.exec(d.kit) : null;
  if (!m) return null;
  const key = m[1] === "-" ? "" : m[1];
  const roof = m[5] === "none" || ROOFS.some((r) => r.key === roofKind(m[5])) ? m[5] : "";
  if (key ? !Object.hasOwn(STAND_INS, key) : !roof) return null;
  return { key, shape: +m[2] as Pick3, ground: +m[3] as Pick3, finish: +m[4] as Pick3, roof };
}
/** "pool3" is a "pool". */
export const roofKind = (roof: string) => roof.replace(/[0-9]+$/, "");
export const roofLook = (roof: string) => +(/[0-9]+$/.exec(roof)?.[0] ?? 1);

/** `d` with this whole design (or this rooftop on its own walls): everything the design decides for itself goes, the form
 *  and its floor area with it, so it is priced as the plain block it is drawn on. */
export function writeWhole(d: BuildingDesign, w: Whole): BuildingDesign {
  const kit = `mason1:${w.key || "-"}:${w.shape}:${w.ground}:${w.finish}:${w.roof}`;
  if (!w.key) {
    if (!w.roof) return withoutWhole(d);
    // a rooftop takes the place of the older roofs and tops
    const { roof: _r, crown: _c, ...rest } = d;
    return { ...rest, kit };
  }
  return { facade: STAND_INS[w.key], kit };
}
/** `d` without its whole design or rooftop. */
export function withoutWhole(d: BuildingDesign): BuildingDesign {
  const w = readWhole(d);
  if (!w) return d;
  const { kit: _k, ...rest } = d;
  if (w.key) delete rest.facade;
  return rest;
}
/** What a rooftop needs, on a roof of these sides (metres). */
export const roofFits = (key: string, w: number, d: number) => {
  const r = ROOFS.find((x) => x.key === roofKind(key));
  return !!r && Math.min(w, d) >= r.side && w * d >= r.area;
};

/** For Godot. */
export function masonItem(d: BuildingDesign | undefined): MasonItem | undefined {
  const w = readWhole(d);
  if (!w || d?.signature) return undefined;
  if (d?.form && w.key) return undefined;   // (steps of the player's own are drawn on the stand-in's walls)
  return w.key ? { key: w.key, shape: w.shape, ground: w.ground, finish: w.finish, ...(w.roof && { roof: w.roof }) } : { key: "", roof: w.roof };
}
