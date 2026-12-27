import type { BuildingDesign } from "@/shared/engineTypes";
import { skyPart } from "./streetSky";
import { styleOf, secondaryFacade, facadeAllowed } from "./facades";
import { drawsForm, readWhole, wallAfter, wholeOf, withoutWhole, writeWhole } from "./masonDesign";

// THE HEIGHTS A TOP IS OFFERED AT (owner, 2026-12-08: "a lot of these don't
// work really any time"). They used to be gable and hip to 4 floors, mansard to
// 12 and every crown from 15, which left a 5-14 storey building with Auto, Flat
// and Mansard. Built practice is wider: pitched roofs on 6-8 storey walk-ups
// and mansion blocks, mansards on 18-20 storey Beaux-Arts hotels (the Plaza,
// 1907, 19 storeys), and a penthouse setback, a mast or a spire on a mid-rise
// deco or office block. Looks only: nothing priced reads a roof or a crown.
// The turntable uses the Blender triangles shipped with the desktop game.
// Regenerate deskCrowns.json with blender/desk_crowns.py after a kit change.
export const DECKS = {
  membrane: "White membrane",
  gravel: "Gravel",
  tar: "Dark tar",
  green: "Green roof",
  pavers: "Terrace pavers",
} as const;
export const isDeck = (roof: BuildingDesign["roof"]): roof is keyof typeof DECKS =>
  !!roof && Object.hasOwn(DECKS, roof);
export const SKYLINE = [
  { key: "breuerSummit", part: "BreuerSummit", name: "Stepped summit", minFloors: 18, halfX: 20, halfY: 8 },
  { key: "offsetPlant", part: "OffsetPlant", name: "Offset lift house", minFloors: 4, halfX: 12, halfY: 5.5 },
  { key: "highPlant", part: "HighPlant", name: "Twin cooling decks", minFloors: 12, halfX: 20, halfY: 10 },
  { key: "wafflePenthouse", part: "WafflePenthouse", name: "Precast penthouse", minFloors: 8, halfX: 20, halfY: 10 },
  { key: "harborCrown", part: "HarborCrown", name: "Harbor screen", minFloors: 10, halfX: 10, halfY: 10 },
  { key: "avenueLantern", part: "AvenueLantern", name: "Slender lantern", minFloors: 8, halfX: 8, halfY: 3.5 },
  { key: "skylineCrown", part: "SkylineCrown", name: "Deco pinnacle", minFloors: 12, halfX: 10, halfY: 10 },
  { key: "skylineLantern", part: "SkylineLantern", name: "Square lantern", minFloors: 8, halfX: 10, halfY: 10 },
] as const;

export const ROOF_CHOICES: { key: NonNullable<BuildingDesign["roof"]>; name: string; maxFloors: number }[] = [
  { key: "flat", name: "Flat", maxFloors: 999 },
  { key: "gable", name: "Gable", maxFloors: 8 },
  { key: "hip", name: "Hipped", maxFloors: 8 },
  { key: "mansard", name: "Mansard", maxFloors: 20 },
  // (owner, 2026-12-15: "a few more roof styles") the barn and Dutch Colonial
  // gambrel, the lean-to shed of a modern house or a mill, and the factory's
  // north-light sawtooth, which the city already drew on its own mills
  { key: "gambrel", name: "Gambrel", maxFloors: 6 },
  { key: "shed", name: "Shed (single slope)", maxFloors: 8 },
  { key: "sawtooth", name: "Sawtooth", maxFloors: 6 },
];
export const CROWN_CHOICES: { key: NonNullable<BuildingDesign["crown"]>; name: string; minFloors: number }[] = [
  ...SKYLINE,
  { key: "none", name: "None", minFloors: 1 },
  { key: "setback", name: "Setback", minFloors: 6 },
  { key: "mast", name: "Crown and mast", minFloors: 6 },
  { key: "spire", name: "Spire", minFloors: 8 },
  // the crowns the city draws on its own towers (towerTop), named: above the
  // priced height, as the street's own crowns stand
  { key: "lantern", name: "Glass lantern", minFloors: 10 },
  { key: "slant", name: "Sloped top", minFloors: 12 },
  { key: "helipad", name: "Helipad", minFloors: 20 },
  { key: "ziggurat", name: "Stepped ziggurat", minFloors: 10 },
  { key: "chateau", name: "Château roof", minFloors: 8 },
  { key: "pinnacles", name: "Gothic pinnacles", minFloors: 8 },
];
/** The fewest floors any crown is offered from. */
export const CROWN_MIN_FLOORS = Math.min(...CROWN_CHOICES.map((c) => c.minFloors));
/** Whether a building of `floors` takes the named crown. */
export const crownFits = (crown: string | undefined, floors: number) => {
  const c = CROWN_CHOICES.find((x) => x.key === crown);
  return !!c && floors >= c.minFloors;
};

// A top band replaces the last two floors in world.gd. Its material, not
// a second finish at street level or between bays, meets the roof.
export function roofFacade(d: BuildingDesign, family?: string) {
  const front = d.facade ?? family;
  if (d.second?.at === "top" && styleOf(front)?.group !== "glass")
    return secondaryFacade(d.second.facade) ?? front;
  return front;
}

// Match the city's architectural families (_skyline_profile in world.gd).
// Until a lot resolves what the street would pick, defer the style check to fitPlate.
export function topMatches(key: string, facade?: string): boolean {
  const style = styleOf(facade);
  if (!style) return true;
  const { group, key: family } = style;
  const historic = group === "ornament" || group === "street";
  const glazed = group === "glass" || ["fluted","sculpted","veil","madison","avenue","terraces"].includes(family);
  switch (key) {
    case "breuerSummit": return family === "breuer";
    case "offsetPlant": return ["waffle","breuer","madison","avenue","lincoln","recessed"].includes(family) || group === "works";
    case "highPlant":
    case "wafflePenthouse": return family === "waffle" || family === "recessed";
    case "harborCrown": return group === "glass";
    case "avenueLantern": return family === "avenue";
    case "skylineCrown": return ["artdeco","gothic","brooklyntower"].includes(family);
    case "skylineLantern":
    case "lantern":
    case "slant": return glazed;
    case "pinnacles": return family === "gothic" || family === "roman";
    case "ziggurat": return ["artdeco","gothic","brooklyntower","fluted","parkstone"].includes(family);
    case "chateau":
    case "mansard": return historic || family === "parkstone";
    case "gambrel": return group === "street";
    case "gable":
    case "hip": return historic || group === "works" || ["sutton","rivercourt","kent"].includes(family);
    case "sawtooth": return group === "works" || family === "kent";
    case "shed": return !historic;
    default: return true; // Flat finishes and neutral silhouettes work across periods.
  }
}

function fitTop(d: BuildingDesign, family?: string) {
  const facade = roofFacade(d, family);
  if (d.roof && !topMatches(d.roof, facade)) delete d.roof;
  if (d.crown && !topMatches(d.crown, facade)) delete d.crown;
}

// This pass touches only unpriced finishes. Preserve object identity when
// nothing changed because the studio persists refitted designs by reference.
export function fitFinishes(input: BuildingDesign, use: string, floors: number, product: boolean): BuildingDesign {
  const whole = readWhole(input);
  // a landmark stands in place of a whole design. So does a form it is not drawn in, on the wall it left, and its rooftop
  // stays with that.
  if (whole && input.signature) return fitFinishes(withoutWhole(input), use, floors, product);
  if (whole?.key && !drawsForm(whole.key, input.form)) {
    const d = { ...withoutWhole(input), facade: wallAfter(whole.key) };
    return fitFinishes(whole.roof ? writeWhole(d, { ...whole, key: "" }) : d, use, floors, product);
  }
  if (whole?.key) {
    // (one made for other uses goes, as a wall does; its rooftop stays)
    if (wholeOf(whole.key)!.uses.includes(use)) return input;
    return whole.roof ? writeWhole(withoutWhole(input), { ...whole, key: "" }) : withoutWhole(input);
  }
  const d = { ...input };
  const style = styleOf(d.facade);
  if (!facadeAllowed(d.facade, use) || (style && floors > style.maxFloors)) {
    delete d.facade;
    if (!whole) {
      const sky = skyPart(d.kit);
      if (sky) d.kit = sky;
      else delete d.kit;
    }
    delete d.kitColour;
    delete d.ground;
    delete d.top;
    delete d.bays;
  }
  if (product || d.signature) {
    delete d.roof;
    delete d.crown;
    delete d.corner;
    delete d.second;
    delete d.base;
    delete d.depth;
    delete d.depthAdd;
    delete d.trim;
  }
  if (whole) {
    delete d.roof;
    delete d.crown;
  }
  if (d.roof && !isDeck(d.roof)) {
    if (!ROOF_CHOICES.some(r => r.key === d.roof && floors <= r.maxFloors)) delete d.roof;
    else if (d.roof !== "flat") {
      delete d.crown;
      const family = styleOf(d.facade);
      const rounded = d.corner ? ["round","chamfer"].includes(d.corner) : ["harbor","parksouth"].includes(family?.key ?? "");
      if (d.roof === "mansard" ? family?.group === "glass" : rounded) delete d.roof;
    }
  }
  if (!crownFits(d.crown, floors)) delete d.crown;
  if (d.corner === "tower" && floors < 3) delete d.corner;
  if (d.base && floors < (d.base === "plain" ? 1 : d.base === "arcade" ? 2 : 3)) delete d.base;
  if (d.second) {
    const facade = secondaryFacade(d.second.facade);
    const front = styleOf(d.facade);
    if (!facade || !facadeAllowed(facade, use) || front?.group === "glass" || front?.key === facade.split("#")[0]
      || floors < (d.second.at === "top" ? 4 : 2)) delete d.second;
    else if (facade !== d.second.facade) d.second = { ...d.second, facade };
  }
  fitTop(d);
  const minimum = { flat: 1, frames: 1, bands: 2, balconies: 2, grid: 2, loggias: 3, bays: 4 };
  if (d.depth && floors < minimum[d.depth]) delete d.depth;
  if (d.depthAdd) {
    const adds = d.depthAdd.filter(key => floors >= minimum[key] &&
      !(key === "balconies" && (d.depth === "loggias" || d.depth === "bays" || d.depthAdd!.includes("bays"))));
    if (!adds.length) delete d.depthAdd;
    else if (adds.length !== d.depthAdd.length) d.depthAdd = adds;
  }
  return (Object.keys(input) as (keyof BuildingDesign)[]).some(key => d[key] !== input[key]) ? d : input;
}

// Check the final plate after setbacks, including when the player is on Shape
// and the controls for these finishes are unmounted.
export function fitPlate(input: BuildingDesign, fits: string[]): BuildingDesign {
  if (readWhole(input)?.key) return input;
  const d = { ...input };
  if (d.roof && !isDeck(d.roof) && d.roof !== "flat" &&
      (d.roof === "mansard" ? d.second?.at !== "top" && !fits.includes("front:masonry") : !fits.includes("roof:" + d.roof))) delete d.roof;
  if (d.corner === "tower" && !fits.includes("corner:tower")) delete d.corner;
  if (d.second && (fits.includes("front:glass") ||
      (d.second.at !== "top" && !fits.includes("second:bays")))) delete d.second;
  fitTop(d, fits.find(f => f.startsWith("fam:"))?.slice(4));
  return d.crown === input.crown && d.roof === input.roof && d.corner === input.corner && d.second === input.second ? input : d;
}
