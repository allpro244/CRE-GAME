// THE STREET FRONT, WINDOW FRAMES AND ROOF METAL an older wall can carry (a whole design brings its own). They ride at the
// end of BuildingDesign.kit, after any rooftop: "+street1:<frontage>:<awning>:<metal>:<stone>:<roof metal>:<frame>". The
// engine carries the word and never prices it. Names are kept in this order; a later one goes at the end.
import type { BuildingDesign } from "@/shared/engineTypes";

const MARK = "+street1:";
const SLOTS = ["frontage", "awningColor", "metalFinish", "baseStone", "roofMetal", "frameFinish"] as const;
export const FRONTAGES = {
  canvas: "Canvas awnings", metal: "Metal canopy", bronze: "Bronze shopfront", steel: "Steel frames",
  glass: "Glass canopy", stone: "Stone surround", stoop: "Stoop", portico: "Portico",
};
export type Frontage = keyof typeof FRONTAGES;
/** As the materials of facades.gd (the check there compares the two). */
export const PAINTS = {
  awningColor: { forest: "2b5547", navy: "253e58", wine: "813b46", cream: "e1cda4", ochre: "bb873d", black: "303337" },
  metalFinish: { bronze: "78553c", black: "292c30", brass: "b29457", aluminum: "a6afb2", graphite: "4b5054" },
  baseStone: { limestone: "d5c7ac", sandstone: "bf9770", granite: "656564", travertine: "e5d6c1", brick: "874e3c" },
  roofMetal: { zinc: "828e95", slate: "444e5b", copper: "578c80", bronze: "79614b", charcoal: "35393b" },
  frameFinish: { black: "2c3034", bronze: "745337", aluminum: "9da4a6", champagne: "c0aa82", white: "dcd8ce" },
};
export type Paint = keyof typeof PAINTS;
const CHOICES = { frontage: FRONTAGES, ...PAINTS };
export type StreetSky = { [K in (typeof SLOTS)[number]]?: keyof (typeof CHOICES)[K] };

/** The part of `kit` that is these choices, "" where there is none. */
export const skyPart = (kit?: string) => { const at = kit?.indexOf(MARK) ?? -1; return at < 0 ? "" : kit!.slice(at); };
export function readSky(kit?: string): StreetSky {
  const names = skyPart(kit).slice(MARK.length).split(":");
  return Object.fromEntries(SLOTS.flatMap((slot, i) => (names[i] && Object.hasOwn(CHOICES[slot], names[i]) ? [[slot, names[i]]] : []))) as StreetSky;
}
/** `d` with these choices in place of the ones it had. */
export function writeSky(d: BuildingDesign, sky: StreetSky): BuildingDesign {
  const words = SLOTS.map((k) => sky[k] ?? "").join(":").replace(/:+$/, "");
  const { kit: was = "", ...rest } = d;
  const kit = was.slice(0, was.length - skyPart(was).length) + (words && MARK + words);
  return kit === was ? d : kit ? { ...rest, kit } : rest;
}

/** The street fronts that suit a building. `use` is the class it opens as. */
export function frontages(d: BuildingDesign, use: string, shops: boolean, floors: number): Frontage[] {
  // (a chosen base is the street front, but shops keep theirs over a stone, plain or lobby one)
  if (d.signature || (d.base && d.base !== "lobby" && !(shops && (d.base === "stone" || d.base === "plain")))) return [];
  if (shops || use === "retail") return ["canvas", "metal", "bronze", "steel"];
  if (use === "industrial") return ["steel", "metal"];
  const homes = use === "multifamily" || use === "residential";
  return ["glass", "stone", ...(homes ? [] : ["steel" as const]), ...(homes && floors <= 6 ? ["stoop" as const] : []), ...(floors >= 5 ? ["portico" as const] : [])];
}
const PITCHED = ["gable", "hip", "gambrel", "shed", "mansard", "sawtooth"];
/** Walls with window parts of their own colour over the frames. */
const PLAIN_FRAMES = ["sutton", "civic", "lincoln"];
/** The colours that have something to show on. */
export const paintsOf = (d: BuildingDesign, front?: Frontage): Record<Paint, boolean> => ({
  awningColor: front === "canvas",
  metalFinish: !!front && front !== "canvas",
  baseStone: front === "stone" || front === "stoop" || front === "portico",
  roofMetal: !!d.roof && PITCHED.includes(d.roof),
  frameFinish: !!d.facade && !PLAIN_FRAMES.includes(d.facade.split("#")[0]),
});
/** What of the choices this building can show. The stored design keeps the rest, so they come back with the floors or the shops. */
export function fitSky(d: BuildingDesign, use: string, shops: boolean, floors: number): StreetSky {
  const sky = readSky(d.kit);
  if (sky.frontage && !frontages(d, use, shops, floors).includes(sky.frontage)) delete sky.frontage;
  const show = paintsOf(d, sky.frontage);
  for (const k of Object.keys(show) as Paint[]) if (!show[k]) delete sky[k];
  return sky;
}
