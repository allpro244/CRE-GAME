/**
 * THE FACADES THE GAME DRAWS: the Build desk's catalogue, one entry for each
 * family in Godot's pattern book (prototypes/street-block/godot/facades.gd),
 * and one colourway for each of its variants. The keys come from
 * facades.gen.ts (tools/godot-facades.mjs, checked in CI), so a facade the
 * desk offers is one Godot draws; the names, periods and heights are here.
 * A design's `facade` is the key it saves ("brick", or "brick#tan").
 */
import { FIT, PRODUCTS, specialists, GODOT_FACADE_ROWS } from "./facades.gen";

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
export const NOT_ON_DESK = new Set(["concrete","deck"]);

type Entry = [group: FacadeGroup, name: string, era: string, maxFloors: number, base: string, variants?: Record<string, string>];
const BOOK: Record<string, Entry> = {
  strip: ["new", "Retail Parade", "Tenant signs and continuous shade", Infinity, "Original", { warm: "Warm trim" }],
  garden: ["postwar", "Garden Apartments", "Shared stair and paired windows", Infinity, "Original", { warm: "Warm trim" }],
  flex: ["works", "Trade Court", "Glazed workshop and dispatch", Infinity, "Original", { warm: "Warm trim" }],
  distribution: ["works", "Distribution Hall", "Tilt panels and high dock band", Infinity, "Original", { warm: "Warm trim" }],
  podium: ["new", "Main Street Podium", "Grouped apartments over a retail base", Infinity, "Original", { warm: "Warm trim" }],
  motel: ["postwar", "Motor Inn", "Exterior galleries and railings", Infinity, "Original", { warm: "Warm trim" }],
  postmodern: ["postwar", "Stepped Portico", "Twin pylons and stepped coping", Infinity, "Original", { warm: "Warm trim" }],
  clinic: ["new", "Health Centre", "Finned entry and drop off canopy", Infinity, "Original", { warm: "Warm trim" }],
  streamline: ["ornament", "Ocean Liner", "Continuous brows and a vertical blade", Infinity, "Original", { warm: "Warm trim" }],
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
  civic: ["postwar", "Civic Arcade", "Flared concrete piers and recessed glass", Infinity, "Sandstone", { ash: "Ash Gray" }],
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
  oriel: ["ornament", "Oriel Exchange", "Canted metal bays in masonry", Infinity, "Chestnut", { buff: "Buff & Patina" }],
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
export function streetFacade(bbl: string, cls: string, year: number, floors: number, product?: string): string {
  const preferred = product && PRODUCTS[product];
  if (preferred && FIT[preferred][6].includes(cls) && floors <= FIT[preferred][3]) return preferred;
  const pool: string[] = [];
  let best = Infinity;
  for (const [key, [min, lo, hi, max, start, end, uses]] of Object.entries(FIT)) {
    if (!uses.includes(cls) || !automaticUse(key, cls)) continue;
    const distance = Math.max(min - floors, floors - max, 0);
    const gap = Math.max(start - year, year - end, 0);
    const cost = distance * 10000 + Math.ceil(Math.max(0, gap - 8) / 15);
    if (cost > best) continue;
    if (cost < best) pool.length = 0;
    best = cost;
    const weight = floors >= lo && floors <= hi ? 4 : 1;
    for (let i = 0; i < weight; i++) pool.push(key);
  }
  const front = /^\d{10}$/.test(bbl)
    ? (roll(bbl.slice(0, 6) + ":front") + Number(bbl.slice(6)) * 0.381966) % 1
    : roll(bbl + ":front");
  return pool[Math.floor(front * pool.length)] ?? "brick";
}

export function shapeAdvice(key: string, runs?: { longest: number; row: boolean; narrowestPlate: number }) {
  if (!runs) return;
  if (["italianate", "queenanne", "federal"].includes(key) && !runs.row) return "Best with a 6–10 m house front";
  if (["flex", "distribution", "ind4"].includes(key) && runs.longest < 13.8) return "No straight 13.8 m loading face";
  if (key === "prism" && runs.narrowestPlate < 10) return "A tier is too narrow for a full diamond";
  if (key === "outrigger" && runs.narrowestPlate < 7) return "A tier lacks room for a braced bay";
  if (key === "podium" && runs.longest < 15.75) return "A longer frontage shows the grouped upper bays";
  if (key === "oriel" && runs.longest < 9.3) return "Canted bays need a 9.3 m frontage";
  if (key === "civic" && runs.longest < 8.55) return "Flared piers need an 8.55 m frontage";
  if (key === "clinic" && runs.longest < 7.2) return "No 7.2 m drop-off frontage";
}

function automaticUse(key: string, use: string) {
  return !specialists.has(key) && (key !== "streamline" || use === "retail");
}

export function preferredFacade(key: string, floors: number, use: string, year: number) {
  const [, lo, hi, , start, end, uses] = FIT[key];
  return automaticUse(key, use) && uses.includes(use) && floors >= lo && floors <= hi && year >= start && year <= end;
}

export function fitNote(key: string, floors: number, use: string, year: number) {
  const [min, lo, hi, max, start, end, uses] = FIT[key];
  const advice = floors < min || floors > max ? "Outside usual height"
    : !uses.includes(use) ? "Unusual use" : year < start || year > end ? "Outside period"
    : floors >= lo && floors <= hi ? "Preferred height" : "Within range";
  return `${advice} · best at ${lo}–${hi} floors`;
}

function roll(value: string) {
  let h = 5381;
  for (const c of value) h = (Math.imul(h, 33) + c.codePointAt(0)!) >>> 0;
  for (let i = 0; i < 2; i++) h = Math.imul((h >>> 16) ^ h, 0x45d9f3b);
  return (((h >>> 16) ^ h) >>> 0) % 10000 / 10000;
}
