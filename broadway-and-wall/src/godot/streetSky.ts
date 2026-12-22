import type { BuildingDesign } from "@/shared/engineTypes";

// The optional kit string already survives drafts, native saves and delivery.
// Only read our version. Legacy renderer kit names retain their old meaning.
// Save stable names in this order, appending any future slots at the end.
const prefix = "ss1:";
export const isSkyKit = (kit?: string) => kit?.startsWith(prefix);
const slots = ["frontage", "awningColor", "metalFinish", "baseStone", "roofMetal", "roofFeature", "frameFinish"] as const;

export const frontageNames = {
  canvas: "Canvas awnings", metal: "Metal canopy", bronze: "Bronze shopfront", steel: "Steel frames",
  glass: "Glass entry", stone: "Stone surround", stoop: "Stoop", portico: "Portico",
};
export const roofFeatures = {
  terrace: "Terrace", garden: "Garden", pool: "Pool", screen: "Equipment screen", tank: "Water tank", solar: "Solar panels",
};
// Absence of a measurement is not a rejection. Only a confirmed obstruction
// or a layout without one continuous roof can invalidate the saved choice.
export function fitsRoofFeature(key: keyof typeof roofFeatures, fits: string[] | null) {
  return !fits?.includes("layout:court") && !fits?.includes("layout:row") && !fits?.includes("blocked:" + key);
}

// sRGB samples of the materials in facades.gd, before daylight and reflections.
export const paints = {
  awningColor: { forest: "2b5547", navy: "253e58", wine: "813b46", cream: "e1cda4", ochre: "bb873d", black: "303337" },
  metalFinish: { bronze: "78553c", black: "292c30", brass: "b29457", aluminum: "a6afb2", graphite: "4b5054" },
  baseStone: { limestone: "d5c7ac", sandstone: "bf9770", granite: "656564", travertine: "e5d6c1", brick: "874e3c" },
  roofMetal: { zinc: "828e95", slate: "444e5b", copper: "578c80", bronze: "79614b", charcoal: "35393b" },
  frameFinish: { black: "2c3034", bronze: "745337", aluminum: "9da4a6", champagne: "c0aa82", white: "dcd8ce" },
};
const palette = { frontage: frontageNames, roofFeature: roofFeatures, ...paints };
export type StreetSky = { [K in typeof slots[number]]?: keyof typeof palette[K] };

export function unpackSky(kit?: string): StreetSky {
  if (!kit?.startsWith(prefix)) return {};
  const names = kit.slice(prefix.length).split(":");
  const choices: Partial<Record<keyof StreetSky, string>> = {};
  slots.forEach((slot, i) => {
    if (names[i] && Object.hasOwn(palette[slot], names[i])) choices[slot] = names[i];
  });
  return choices as StreetSky;
}

export function packSky(choices: StreetSky) {
  const parts = slots.map(k => choices[k] ?? "").join(":").replace(/:+$/, "");
  return parts ? prefix + parts : undefined;
}

export function frontages(d: BuildingDesign, use: string, shops: boolean, floors: number): (keyof typeof frontageNames)[] {
  if (d.base && d.base !== "lobby") return [];
  if (shops) return ["canvas", "metal", "bronze", "steel"];
  if (use === "industrial") return ["steel", "metal"];
  const entries: (keyof typeof frontageNames)[] = ["glass", "stone"];
  if (use !== "multifamily") entries.push("steel");
  if (use === "multifamily" && floors <= 6) entries.push("stoop");
  if (floors >= 5) entries.push("portico");
  return entries;
}

export function skyOptions(d: BuildingDesign, s: StreetSky) {
  const pitched = !!d.roof && ["gable", "hip", "gambrel", "shed", "mansard", "sawtooth"].includes(d.roof);
  return {
    awningColor: s.frontage === "canvas",
    metalFinish: !!s.frontage && s.frontage !== "canvas",
    baseStone: s.frontage === "stone" || s.frontage === "stoop" || s.frontage === "portico",
    frameFinish: !!d.facade,
    roofMetal: pitched,
    roofFeature: !pitched && (!d.crown || d.crown === "none") && d.corner !== "tower",
  };
}

// A change of programme can remove shops without ever opening the tab.
// Strip dependent paints in the same pass and preserve identity on a no-op.
export function fitSky(d: BuildingDesign, use: string, shops: boolean, floors: number, product: boolean): BuildingDesign {
  if (!isSkyKit(d.kit)) return d;
  const s = unpackSky(d.kit);
  if (s.frontage && !frontages(d, use, shops, floors).includes(s.frontage)) delete s.frontage;
  if (s.roofFeature === "pool" && floors < 5) delete s.roofFeature;
  const visible = skyOptions(d, s);
  for (const k of Object.keys(visible) as (keyof typeof visible)[]) if (!visible[k]) delete s[k];
  const kit = product || d.signature ? undefined : packSky(s);
  if (kit === d.kit) return d;
  const next = { ...d };
  if (kit) next.kit = kit;
  else delete next.kit;
  return next;
}
