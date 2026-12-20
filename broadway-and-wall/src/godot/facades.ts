/**
 * THE FACADES THE GAME DRAWS: the Build desk's catalogue, one entry for each
 * family in Godot's pattern book (prototypes/street-block/godot/facades.gd),
 * and one colourway for each of its variants. The keys come from
 * facades.gen.ts (tools/godot-facades.mjs, checked in CI), so a facade the
 * desk offers is one Godot draws; the names, periods and heights are here.
 * A design's `facade` is the key it saves ("brick", or "brick#tan").
 */
import { GODOT_FACADE_ROWS } from "./facades.gen";

export const FACADE_GROUPS = [
  { key: "street", name: "Row house & walk-up" },
  { key: "ornament", name: "Ornate Masonry" },
  { key: "works", name: "Industrial" },
  { key: "postwar", name: "Post-war" },
  { key: "glass", name: "Glass" },
  { key: "new", name: "Contemporary" },
] as const;
export type FacadeGroup = (typeof FACADE_GROUPS)[number]["key"];

export interface FacadeVariant { key: string; name: string; wall: string; trim: string }
export interface FacadeStyle { key: string; group: FacadeGroup; name: string; era: string; maxFloors: number; variants: FacadeVariant[] }

/** Godot rows that are parts, not fronts: drawn on landmark forms, never offered on the desk. */
export const NOT_ON_DESK = new Set(["concrete"]);

type Entry = [group: FacadeGroup, name: string, era: string, maxFloors: number, base: string, variants?: Record<string, string>];
const BOOK: Record<string, Entry> = {
  bayard: ["ornament", "Sullivan Terracotta", "Paired windows and glazed floral reliefs", Infinity, "Ivory Glaze", { celadon: "Warm Gray" }],
  haughwout: ["ornament", "SoHo Cast Iron", "Round arches and fluted iron columns", Infinity, "Warm Cream", { iron: "Charcoal Iron" }],
  lincoln: ["postwar", "Lincoln Colonnade", "Paired stone fins and bronze reveals", Infinity, "Ivory Travertine", { pewter: "Pewter Limestone" }],
  rivercourt: ["postwar", "River Court", "Brick with double-height loggias", Infinity, "Hudson Brick", { buff: "Buff Brick" }],
  screen: ["glass", "Ceramic Screen", "Suspended porcelain sunshades", Infinity, "Porcelain White", { graphite: "Graphite Mist" }],
  outrigger: ["glass", "Outrigger Frame", "Paired steel piers and chevron trusses", Infinity, "Nickel Silver", { titanium: "Blue Titanium" }],
  brooklyntower: ["new", "Brooklyn Terracotta", "Stepped ceramic shafts and metal inlays", Infinity, "Obsidian & Brass", { pearl: "Pearl & Zinc" }],
  kent: ["new", "Kent Avenue Loft", "Two-storey steel windows in brick", Infinity, "Russet & Steel", { smoke: "Smoked Brick & Nickel" }],
  parksouth: ["postwar", "Park South Terraces", "Curved wraparound balconies", Infinity, "Travertine & Bronze", { slate: "Slate & Nickel" }],
  sutton: ["postwar", "Sutton House", "Brick with projecting balconies", Infinity, "White Brick", { slate: "Slate Brick" }],
  avenue: ["postwar", "Sixth Avenue Ribbon", "Continuous aluminum window bands", Infinity, "Satin Silver", { blue: "Blue Enamel" }],
  madison: ["postwar", "Madison Plaza", "Exposed steel mullions", Infinity, "Black Steel", { bronze: "Bronze Aluminum" }],
  waffle: ["postwar", "Sculpted Precast", "Chamfered concrete surrounds", Infinity, "Pale Aggregate", { ash: "Ash Gray" }],
  breuer: ["postwar", "Board-Form Concrete", "Deep horizontal sunshades", Infinity, "Natural Cement", { graphite: "Graphite" }],
  ind1: ["works", "DUMBO Warehouse", "Segmental brick hoods", Infinity, "Fired Red", { umber: "Weathered Umber" }],
  ind2: ["works", "Bush Terminal", "Daylight factory windows", Infinity, "Portland Gray", { sand: "Sand Aggregate" }],
  ind3: ["works", "Navy Yard Workshop", "Riveted steel frames", Infinity, "Oxidized Steel", { zinc: "Zinc Panels" }],
  ind4: ["works", "Hunts Point Depot", "High clerestory bands", Infinity, "Silver Cladding", { blue: "Marine Blue" }],
  terraces: ["new", "Stacked Terraces", "Cantilevered glass balconies", Infinity, "Concrete & Oak", { zinc: "Charcoal & Zinc" }],
  recessed: ["new", "Recessed Grid", "Deep square openings", Infinity, "Chalk & Silver", { basalt: "Basalt & Pewter" }],
  parkstone: ["new", "Park Avenue Limestone", "Paired lights and stone beltcourses", Infinity, "Ivory & Bronze", { pearl: "Pearl & Graphite" }],
  fluted: ["new", "Fluted Piers", "Bundled vertical fins", Infinity, "Bone & Bronze", { steel: "Graphite & Brushed Steel" }],
  sculpted: ["new", "Sculpted Bays", "Shifting folded window bays", Infinity, "Silver & Slate", { porcelain: "Porcelain & Blue" }],
  harbor: ["glass", "Rounded Curtain Wall", "Curved corners and ribbon glazing", Infinity, "Harbor & Platinum", { smoke: "Smoke & Champagne" }],
  veil: ["new", "Metal Screens", "Suspended brise soleil", Infinity, "Copper & Iron", { aluminum: "Aluminum & Coal" }],
  facet: ["glass", "Faceted Glass", "Folded planes and knife edges", Infinity, "Sky & Steel", { pewter: "Pewter & Graphite" }],
  vault: ["new", "William Street Arches", "Rounded reveals in cast stone", Infinity, "Charcoal & Bronze", { ash: "Pumice & Nickel" }],
  petal: ["new", "Porcelain Oriel", "Folded glazed terracotta surrounds", Infinity, "Porcelain & Pewter", { jade: "Pewter & Zinc" }],
  exchange: ["glass", "Park Avenue Bronze", "Recessed glass and bronze mullions", Infinity, "Smoked Bronze", { carbon: "Carbon & Nickel" }],
  prism: ["glass", "Diamond Lattice", "Eight-storey steel diagrid", Infinity, "Silver & Glacier", { ink: "Pewter & Ink" }],
  italianate: ["street", "Italianate Brownstone", "1850–1890", 7, "Chestnut", { limestone: "Limestone" }],
  federal: ["street", "Federal Townhouse", "1790–1850", 6, "Beacon Hill", { ivory: "West Village" }],
  queenanne: ["street", "Queen Anne Victorian", "1880–1910", 7, "Brooklyn Heritage", { gold: "Back Bay Gold" }],
  brick: ["street", "Renaissance Revival", "1890–1930", 12, "SoHo Russet", { tan: "Upper West Side" }],
  roman: ["ornament", "Romanesque Revival", "Round arches and carved stone", Infinity, "Oxblood", { buff: "Buff Sandstone" }],
  beaux: ["ornament", "Beaux-Arts", "Iron balconies and mansard dormers", Infinity, "Parisian Ivory", { park: "Park Avenue" }],
  gothic: ["ornament", "Gothic Revival", "Pointed arches and tracery", Infinity, "Cathedral Gray", { red: "Chestnut & Stone" }],
  artdeco: ["ornament", "Art Deco", "Fluted piers and stepped metal grilles", Infinity, "Champagne", { midnight: "Midnight" }],
};

const rowOf = new Map(GODOT_FACADE_ROWS.map((r) => [r.key, r]));

export const FACADE_STYLES: FacadeStyle[] = Object.entries(BOOK).map(([key, [group, name, era, maxFloors, baseName, vs]]) => {
  const row = (k: string) => { const r = rowOf.get(k); if (!r) throw new Error(`facade ${k} is not drawn by Godot`); return r; };
  const variants = [{ key, name: baseName, ...pick(row(key)) },
    ...Object.entries(vs ?? {}).map(([v, n]) => ({ key: `${key}#${v}`, name: n, ...pick(row(`${key}#${v}`)) }))];
  return { key, group, name, era, maxFloors, variants };
});
function pick(r: { wall: string; trim: string }) { return { wall: r.wall, trim: r.trim }; }

/** Retired keys display the same fallback as the Godot renderer. */
export function styleOf(facade: string | undefined) {
  if (!facade) return undefined;
  const family = facade.split("#")[0];
  return FACADE_STYLES.find((f) => f.key === family) ?? FACADE_STYLES.find((f) => f.key === "brick");
}
/** Whether Godot draws this exact facade key. */
export const drawn = (facade: string) => rowOf.has(facade);

/** Use the selected project use, even when the preview has a different dominant tenant. */
export function groupsForUse(use: string) {
  return FACADE_GROUPS.filter((g) => g.key !== "works" || use === "industrial");
}

export function facadeAllowed(key: string | undefined, use: string) {
  return use === "industrial" || styleOf(key)?.group !== "works";
}

// Old saves named the turntable material. New designs name the actual city
// elevation, including its colourway. Keep the reverse lookup for the viewer.
export const SECONDARY_MATERIALS = [
  { legacy: "glass", key: "harbor", name: "Blue glass" },
  { legacy: "blackglass", key: "exchange#carbon", name: "Dark glass" },
  { legacy: "metalpanel", key: "veil#aluminum", name: "Aluminum" },
  { legacy: "stackbrick", key: "kent", name: "Brick" },
  { legacy: "newstone", key: "parkstone", name: "Limestone" },
  { legacy: "timber", key: "terraces", name: "Concrete and oak" },
  { legacy: "fibercement", key: "recessed", name: "Recessed panels" },
];
export function secondaryFacade(key: string): string | undefined {
  return drawn(key) ? key : SECONDARY_MATERIALS.find(m => m.legacy === key)?.key;
}
export function previewSecondaryFacade(key: string): string {
  return SECONDARY_MATERIALS.find(m => m.key === key)?.legacy ?? key;
}

// Keep the desk's automatic selection in lockstep with world.gd _family and
// _h. The renderer chooses a colourway separately, which does not affect fit.
export function streetFacade(bbl: string, cls: string, year: number, floors: number): string {
  const home = ["residential", "multifamily", "mixed"].includes(cls);
  let pool: string[];
  if (cls === "industrial") {
    if (year < 1930) pool = ["ind1","ind1","ind2"];
    else if (year < 1960) pool = ["ind1","ind2","ind3"];
    else if (floors <= 3) pool = ["ind1","ind3","ind4","ind4"];
    else pool = ["ind1","ind2","ind3","ind4"];
  } else if (home && floors <= 7 && year < 1946) {
    if (year < 1850) pool = ["federal"];
    else if (year < 1880) pool = ["federal","italianate"];
    else pool = ["italianate","queenanne","brick","brick","roman"];
  } else if (year < 1946) {
    if (year < 1900) pool = ["roman","beaux","gothic","haughwout"];
    else if (floors > 12) pool = ["gothic","artdeco","artdeco","beaux"];
    else pool = ["beaux","roman","gothic","artdeco","bayard"];
  } else if (year < 1980) {
    if (home) pool = floors < 7 ? ["sutton","sutton","waffle","brick"] : ["sutton","parksouth","waffle","rivercourt"];
    else if (floors <= 4) pool = ["breuer","waffle","avenue"];
    else pool = ["madison","avenue","waffle","breuer","exchange","lincoln"];
  } else if (home) {
    pool = ["sutton","terraces","recessed","parkstone","petal","vault","kent"];
    if (floors >= 8) pool.push("parksouth","harbor","sculpted","brooklyntower");
  } else if (floors <= 4) pool = ["veil","recessed","vault","avenue","waffle"];
  else {
    pool = ["exchange","harbor","facet","fluted","parkstone","madison","avenue","screen"];
    if (floors >= 12) pool.push("prism","sculpted","facet","exchange","outrigger");
  }
  let h = 5381;
  for (const c of bbl + ":front") h = (Math.imul(h, 33) + c.codePointAt(0)!) >>> 0;
  for (let i = 0; i < 2; i++) h = Math.imul((h >>> 16) ^ h, 0x45d9f3b);
  const roll = (((h >>> 16) ^ h) >>> 0) % 10000 / 10000;
  return pool[Math.floor(roll * pool.length)];
}
