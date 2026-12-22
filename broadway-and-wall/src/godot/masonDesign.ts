// WHOLE DESIGNS FROM RULES (broadway-and-wall/mason): a building whose shape, street level, materials and rooftop were
// drawn to go together. The Build desk writes the choice as one word in BuildingDesign.kit, which the engine carries and
// never prices (engine-rs dev.rs, devmonth.rs), with a wall style of facades.gd beside it for whatever cannot draw one:
//   mason1:<design>:<shape>:<street>:<finish>:<rooftop>
// <design> is "-" for the older walls with a rooftop of their own. <rooftop> is one of ROOFS and the number of its plan
// ("pool", "pool3"), "none" for a bare roof, or "" for what a building like it has. Anything else in `kit` is no design.
import type { BuildingDesign } from "@/shared/engineTypes";
import { RETIRED } from "./facades.gen";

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

/** What a scheme stands as on its lot (desk_preview.gd _stands, with the desk's pictures): a design with its options and
 *  its largest open roof in metres (none where it finishes every roof itself), a wall style, or a landmark; and the designs
 *  the lot takes at this height, with what is in the way of the others. */
export interface Stands { key?: string; shape?: Pick3; ground?: Pick3; finish?: Pick3; tray?: [number, number]; wall?: string; sig?: boolean; fits: string[]; bars?: Record<string, Bar> }
/** Why a design has no room on a lot (mason.gd _room; an older landmark: deskShapes.ts landmarkBar), with the floors or
 *  metres it would take: "here" where the lot sets the number and not the design (`own`, its least and most floors). */
export type Bar = ["from" | "to" | "width" | "deep" | "large" | "shape" | "long" | "short" | "steps", number];
export function barWhy([rule, n]: Bar, own: [number?, number?] = []): string {
  const ft = Math.round(n * 3.281), count = `${n} ${n === 1 ? "floor" : "floors"}`;
  switch (rule) {
    case "from": return `From ${count}${n === own[0] ? "" : " here"}`;
    case "to": return n < 1 ? "The lot is too narrow for it" : `Up to ${count}${n === own[1] ? "" : " here"}`;
    case "width": return `Needs a building ${ft} ft wide`;
    case "deep": return `Needs a building ${ft} ft deep`;
    case "large": return `Up to ${ft} ft on a side`;
    case "long": return "Needs a squarer lot";
    case "short": return "Needs a longer lot";
    case "steps": return "It cannot take your steps on this lot";
    default: return "The lot's shape leaves too little room";
  }
}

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

/** The designs a player can choose. `standIn` is the wall style of facades.gd they took the place of, which saves carry for
 *  whatever draws only walls; `floors` is the least, the range it looks best in, and the most (mason.gd FITS, TOWERS);
 *  `streets` is the street level it starts with, without shops and with them; `paints` the wall and second colour of each
 *  finish. Every shape, street level and finish goes with every other: they were drawn that way. A landmark (a signature
 *  tower) has one shape and one street level of its own, so it names none, and one or two finishes. */
export interface WholeDesign {
  key: string; name: string; after: string; blurb: string; standIn: string;
  kind: "modern" | "historic" | "landmark";
  uses: string[]; floors: [least: number, from: number, to: number, most: number];
  shapes: string[]; grounds: string[]; streets: [bare: Pick3, shops: Pick3]; finishes: string[]; paints: string[];
}
const HOMES = ["multifamily", "mixed"], WORK = ["office", "mixed"];
/** what every signature tower shares */
const TOWER = { kind: "landmark", uses: ["office", "hotel", ...HOMES], shapes: [], grounds: [], streets: [1, 1] } satisfies Partial<WholeDesign>;
export const WHOLES: WholeDesign[] = [
  { key: "mainst", name: "Main Street shops", after: "Brick shop rows, 1880 to 1930", blurb: "Brick fronts, slate roofs and awnings", standIn: "strip",
    kind: "historic", uses: ["retail", ...HOMES, "office"], floors: [1, 1, 3, 4],
    shapes: ["Shop row", "Corner dome", "Glass arcade"], grounds: ["Shopfronts", "Café tables", "Porch"], streets: [1, 1],
    finishes: ["Red brick", "Buff brick", "Painted pastels"], paints: ["#a4533f/#ddd0b4", "#c9ab7c/#4f7355", "#dba793/#9dbbbd"] },
  { key: "vaults", name: "Vaulted shops", after: "Kimbell Art Museum, Fort Worth, 1972", blurb: "Long shallow vaults with planting between", standIn: "strip",
    kind: "modern", uses: ["retail", "office"], floors: [1, 1, 2, 3],
    shapes: ["Long vaults", "Big and small", "Stepped vaults"], grounds: ["Shops", "Market hall", "Arcade"], streets: [1, 1],
    finishes: ["Pale concrete", "Terracotta brick", "Zinc and timber"], paints: ["#d7d2c7/#aca18d", "#ab765c/#d9cebc", "#a59d8d/#85888a"] },
  { key: "fold", name: "Folded roof shops", after: "Norms, Los Angeles, 1957", blurb: "Thin folded roofs over glass and stone", standIn: "strip",
    kind: "modern", uses: ["retail"], floors: [1, 1, 2, 3],
    shapes: ["Folded roof", "Butterfly wings", "Umbrella roof"], grounds: ["Shop row", "Diner", "Market"], streets: [1, 1],
    finishes: ["Cream and teal", "Mustard and brick", "Coral"], paints: ["#bcb5a5/#368583", "#c0b496/#a07d43", "#a56c5c/#b89786"] },
  { key: "liner", name: "Ocean liner", after: "Aquatic Park Bathhouse, San Francisco, 1939", blurb: "Round corners, long decks and a funnel", standIn: "streamline",
    kind: "historic", uses: ["hotel", "retail", ...HOMES, "office"], floors: [1, 3, 8, 14],
    shapes: ["Stepped decks", "Corner tower", "Twin funnels"], grounds: ["Hotel lobby", "Shops", "Terrace café"], streets: [1, 2],
    finishes: ["White and sea green", "Coral pink", "Yellow and navy"], paints: ["#d9d3c5/#4d9184", "#daa292/#c8705c", "#d9cb96/#2f4f78"] },
  { key: "saw", name: "Sawtooth works", after: "Ford plant, Richmond, 1931", blurb: "A daylight factory whose roof is the design", standIn: "flex",
    kind: "historic", uses: ["industrial", "retail"], floors: [1, 1, 3, 4],
    shapes: ["Sawtooth", "Barrel vaults", "Raised hall"], grounds: ["Loading dock", "Market hall", "Planted offices"], streets: [1, 2],
    finishes: ["Red brick", "Cream brick", "Graphite brick"], paints: ["#9a5743/#346f77", "#bda67c/#a4543c", "#767f84/#c2803a"] },
  { key: "sheds", name: "Garden homes", after: "The Sea Ranch, California, 1965", blurb: "Tall narrow houses round a garden", standIn: "garden",
    kind: "modern", uses: HOMES, floors: [1, 2, 4, 4],
    shapes: ["Garden court", "Street row", "Little village"], grounds: ["Front gardens", "Corner café", "Stoops"], streets: [1, 2],
    finishes: ["Silver boards", "White and red", "Barn red"], paints: ["#91897c/#676e6e", "#d2cdc0/#8d4235", "#8f5141/#425c50"] },
  { key: "steps", name: "Garden steps", after: "Via Verde, the Bronx, 2012", blurb: "Homes that climb in a stair of roof gardens", standIn: "podium",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [4, 5, 9, 10],
    shapes: ["Spiral climb", "Garden court", "Garden stair"], grounds: ["Small shops", "Market corner", "Front doors"], streets: [3, 1],
    finishes: ["White and timber", "Red brick", "Straw and green"], paints: ["#c3c2bb/#a9774a", "#94513e/#c6c0b1", "#dcc998/#7a9b83"] },
  { key: "brown", name: "Brownstones", after: "Row houses, Park Slope, Brooklyn, 1885", blurb: "High stoops, bay fronts and carved stone, on the narrowest lots", standIn: "italianate",
    kind: "historic", uses: [...HOMES, "retail"], floors: [2, 3, 5, 7],
    shapes: ["Stoop house", "Bow front", "Walk-up"], grounds: ["High stoop", "Shop", "Front garden"], streets: [1, 2],
    finishes: ["Brownstone", "Red brick", "Limestone"], paints: ["#6f4c3b/#8d6a52", "#8a4f3d/#c3b597", "#b5a98f/#6d675c"] },
  { key: "ladies", name: "Painted houses", after: "Painted Ladies, San Francisco, 1895", blurb: "Gables, bays and turrets, each house in its own paint", standIn: "queenanne",
    kind: "historic", uses: [...HOMES, "retail"], floors: [2, 2, 4, 5],
    shapes: ["Row", "Turret house", "Mansard terrace"], grounds: ["Porches", "Corner shops", "Tea garden"], streets: [1, 2],
    finishes: ["Soft pastels", "Deep colours", "Greys and blues"], paints: ["#cdbf9a/#9db4bd", "#8f4436/#44604c", "#8d9aa3/#6b8296"] },
  { key: "lofts", name: "Warehouse lofts", after: "Empire Stores, Brooklyn, 1885", blurb: "Arched brick under gables, round a yard or a corner tower", standIn: "ind1",
    kind: "historic", uses: ["industrial", ...WORK, "multifamily", "retail"], floors: [1, 2, 6, 7],
    shapes: ["Gable row", "Yard", "Corner tower"], grounds: ["Loading doors", "Shops", "Yard café"], streets: [1, 2],
    finishes: ["Red brick", "Buff brick", "Plum brick"], paints: ["#8a5342/#b8ab92", "#ae9871/#727e85", "#69433f/#5d7f70"] },
  { key: "flats", name: "Courtyard flats", after: "Astral Apartments, Brooklyn, 1886", blurb: "Brick wings with stone bays, round a court or a corner tower", standIn: "brick",
    kind: "historic", uses: HOMES, floors: [3, 4, 12, 14],
    shapes: ["Front court", "Corner tower", "Stepped terraces"], grounds: ["Front garden", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Red brick", "Buff brick", "Plum brick"], paints: ["#96523f/#4a6656", "#b89f73/#8a5a42", "#64423b/#bfb396"] },
  { key: "mansard", name: "Grand mansard", after: "The Ansonia, New York, 1904", blurb: "Turrets, domes and dormers over a carved stone house", standIn: "beaux",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [4, 5, 19, 24],
    shapes: ["Corner turrets", "Light courts", "High pavilion"], grounds: ["Grand entrance", "Shops", "Winter garden"], streets: [1, 2],
    finishes: ["Pale limestone", "Red brick", "Buff brick"], paints: ["#a59b84/#56616c", "#9d5e49/#627f73", "#a68d64/#7d5945"] },
  { key: "shades", name: "Patchwork terraces", after: "Peabody Terrace, Cambridge, 1964", blurb: "Balconies, screens and painted panels that climb in gardens", standIn: "lincoln",
    kind: "modern", uses: HOMES, floors: [4, 5, 22, 40],
    shapes: ["Climbing terraces", "Pinwheel", "Tower on stilts"], grounds: ["Lobby", "Shops", "Court"], streets: [1, 2],
    finishes: ["Concrete and timber", "Grey and teal", "Sand and rust"], paints: ["#a0978a/#97714c", "#85837f/#3d7c7e", "#ab946f/#8a4f35"] },
  { key: "manor", name: "Garden balconies", after: "Manhattan House, New York, 1951", blurb: "Balconies that turn the corners, gardens between the wings", standIn: "sutton",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [3, 4, 15, 22],
    shapes: ["Wings", "Staggered slabs", "Terraced house"], grounds: ["Lobby garden", "Shops", "Garden flats"], streets: [1, 2],
    finishes: ["Grey and green", "Red and cream", "Sand and ochre"], paints: ["#bcbbb1/#4f8478", "#96543f/#c6ba9c", "#bba685/#b0803d"] },
  { key: "precast", name: "Deep precast", after: "Weaver Building, Washington, 1968", blurb: "Folded window boxes, lifted on sculpted legs", standIn: "waffle",
    kind: "modern", uses: [...WORK, "multifamily", "hotel"], floors: [3, 5, 22, 30],
    shapes: ["Raised block", "Two wings", "Stepped terraces"], grounds: ["Lobby", "Shops", "Open plaza"], streets: [1, 2],
    finishes: ["Warm sand", "White and brick", "Grey and timber"], paints: ["#bda685/#7b6149", "#cfc4ae/#8c5341", "#a9adaa/#b08c57"] },
  { key: "deco", name: "Stepped Art Deco", after: "Empire State Building, New York, 1931", blurb: "Stone piers that climb in steps to a crown", standIn: "artdeco",
    kind: "historic", uses: [...WORK, "multifamily", "hotel"], floors: [9, 12, 60, 90],
    shapes: ["Shoulders", "Wedding cake", "Slab on block"], grounds: ["Grand entrance", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone", "Orange brick", "Turquoise tile"], paints: ["#beb29c/#656c70", "#ab7550/#557363", "#769a92/#a58e58"] },
  { key: "gothic", name: "Gothic office block", after: "American Radiator Building, New York, 1924", blurb: "Piers that rise from the pavement into pinnacles", standIn: "gothic",
    kind: "historic", uses: [...WORK, "hotel", "multifamily"], floors: [9, 12, 40, 60],
    shapes: ["Stepped tower", "Tower with spires", "Two wings"], grounds: ["Grand lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Limestone", "Red brick", "Grey granite"], paints: ["#cbbd9f/#648577", "#a05f48/#d6c8aa", "#9a958b/#545c63"] },
  { key: "bronze", name: "Bronze frame", after: "Seagram Building, New York, 1958", blurb: "Tall bronze bays between pale stone ends", standIn: "madison",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [7, 12, 70, 90],
    shapes: ["Slab and tower", "Stepped slabs", "Raised blocks"], grounds: ["Plaza", "Shops", "Garden pavilion"], streets: [1, 2],
    finishes: ["Warm bronze", "Green bronze", "Pale bronze"], paints: ["#86694a/#cabfab", "#7e8f82/#a7a7a5", "#c0b294/#4a5f52"] },
  { key: "stairs", name: "Granite stairs", after: "One Eleven Congress, Austin, 1987", blurb: "A granite stair of terraces, the whole height", standIn: "postmodern",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [6, 10, 50, 90],
    shapes: ["Two-sided stair", "Corner stair", "Gabled tower"], grounds: ["Portico", "Shops", "Winter garden"], streets: [1, 2],
    finishes: ["Rose granite", "Grey granite", "Sandstone and copper"], paints: ["#967465/#b59d8d", "#858b8a/#4c6b5e", "#a98f72/#7d4c33"] },
  { key: "stone", name: "Limestone house", after: "15 Central Park West, New York, 2008", blurb: "Bay windows, loggias and a top like a hill town", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [7, 9, 45, 90],
    shapes: ["Stepped terraces", "House and tower", "Turrets and bows"], grounds: ["Quiet lobby", "Shops", "Front gardens"], streets: [1, 2],
    finishes: ["Warm limestone", "Red brick", "Cool grey"], paints: ["#bfb092/#6b8577", "#a05e49/#c3b292", "#9b978c/#5d7b6d"] },
  { key: "frames", name: "Offset frames", after: "One South First, Brooklyn, 2019", blurb: "Big frames, three floors tall, that slide past each other", standIn: "recessed",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [5, 6, 45, 60],
    shapes: ["Twin slabs", "Garden steps", "Shifted blocks"], grounds: ["Lobby", "Shops", "Garden court"], streets: [1, 2],
    finishes: ["Warm white", "Terracotta", "Sage green"], paints: ["#bfb4a1/#8f806c", "#8b5a44/#bdb5a6", "#8f9b7e/#9a7a52"] },
  { key: "rods", name: "Rod screens", after: "The New York Times Building, 2007", blurb: "Ceramic screens that float off the glass and past the roof", standIn: "screen",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [6, 8, 60, 90],
    shapes: ["Climbing gardens", "Stepping screens", "Tower and hall"], grounds: ["Lobby", "Shops", "Birch court"], streets: [1, 2],
    finishes: ["White ceramic", "Terracotta", "Celadon green"], paints: ["#b1afa5/#b85a3a", "#9a6048/#c6beb0", "#7d9886/#c2c5ba"] },
  { key: "arches", name: "Tall arches", after: "130 William, New York, 2022", blurb: "Deep arches, two floors tall, up to open loggias", standIn: "vault",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [5, 8, 60, 90],
    shapes: ["Two volumes", "Shoulders", "Twin towers"], grounds: ["Grand arch", "Arched shops", "Arcade"], streets: [1, 2],
    finishes: ["Sand", "Brick red", "Charcoal"], paints: ["#bda588/#d3c3a8", "#8a5c45/#cfbda0", "#78746d/#b08d45"] },
  { key: "spiral", name: "Garden spiral", after: "The Spiral, New York, 2023", blurb: "Dark glass with planted terraces that climb round it", standIn: "terraces",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [12, 18, 65, 80],
    shapes: ["Spiral", "Cascade", "Interlock"], grounds: ["Tall lobby", "Shops", "Garden steps"], streets: [1, 2],
    finishes: ["Pale aluminium", "Bronze", "White and green"], paints: ["#c9c8c1/#5f8a3c", "#8d6a4a/#5f8a3c", "#d6d6cf/#6d8270"] },
  { key: "copper", name: "Copper bends", after: "American Copper Buildings, New York, 2017", blurb: "Metal towers that bend, lean and slope to their gardens", standIn: "sculpted",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [12, 16, 60, 80],
    shapes: ["Bend", "Pair", "Slanted top"], grounds: ["Lobby", "Shops", "Passage"], streets: [1, 2],
    finishes: ["Warm copper", "Aged copper", "Pale zinc"], paints: ["#a3603f/#33424d", "#8b9b88/#33424d", "#b9bab4/#a3603f"] },
  { key: "blades", name: "Glass crown", after: "Frost Bank Tower, Austin, 2003", blurb: "Folded glass that opens into petals, sails or crystals", standIn: "facet",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [12, 18, 65, 80],
    shapes: ["Folded crown", "Sails", "Crystal cluster"], grounds: ["Glass hall", "Shops", "Corner court"], streets: [1, 2],
    finishes: ["Silver blue", "Green bronze", "Smoke grey"], paints: ["#8fb3c2/#d5dadb", "#6f8f7e/#94714d", "#6b7277/#e0e0da"] },
  { key: "ripple", name: "Rippled balconies", after: "Aqua, Chicago, 2009", blurb: "Balconies in long soft waves, no two floors the same", standIn: "sculpted",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [12, 18, 60, 80],
    shapes: ["Hills", "Stems", "Soft terraces"], grounds: ["Porch", "Shops", "Garden pavilion"], streets: [1, 2],
    finishes: ["White concrete", "Warm sand", "Pale terracotta"], paints: ["#d1ccc0/#3a4148", "#cbb693/#75583f", "#c49a7e/#3a4148"] },
  // THE SIGNATURE TOWERS
  { ...TOWER, key: "t_spire", name: "Limestone Spire", after: "Empire State Building, New York, 1931", blurb: "Stone stacked to a point, with a lantern and a mast", standIn: "fluted",
    floors: [20, 32, 90, 100], finishes: ["Limestone and steel", "Tan brick and copper"], paints: ["#c4bbaa/#cdd2d4", "#a9794f/#7fa695"] },
  { ...TOWER, key: "t_gilt", name: "Gilded Crown", after: "American Radiator Building, New York, 1924", blurb: "Dark brick piers that rise to a gold lantern", standIn: "brooklyntower",
    floors: [18, 28, 80, 100], finishes: ["Charcoal and gold", "Green and copper"], paints: ["#66523f/#b8914a", "#44524a/#72a08e"] },
  { ...TOWER, key: "t_lattice", name: "Folding Lattice", after: "", blurb: "A folding frame round glass, with planted ledges and an open crown", standIn: "outrigger",
    floors: [22, 28, 80, 90], finishes: ["White", "Bronze"], paints: ["#d9d5c9/#5f7a45", "#a57c55/#5d7547"] },
  { ...TOWER, key: "t_bronze", name: "Bronze Steps", after: "270 Park Avenue, New York, 2025", blurb: "Bronze slabs that climb in steps, on fans of columns", standIn: "outrigger",
    floors: [30, 40, 90, 100], finishes: ["Bronze"], paints: ["#c09f78/#d3cabb"] },
  { ...TOWER, key: "t_split", name: "Night Split", after: "Pennzoil Place, Houston, 1975", blurb: "Four dark glass shafts split apart, bronze inside", standIn: "harbor",
    floors: [22, 28, 80, 90], finishes: ["Dark glass and bronze"], paints: ["#2f3d48/#c08f5c"] },
  { ...TOWER, key: "t_granite", name: "Granite Steps", after: "Norwest Center, Minneapolis, 1988", blurb: "Stone blades of every height, under three fluted drums", standIn: "fluted",
    floors: [22, 30, 80, 90], finishes: ["Warm granite"], paints: ["#b08a5f/#dacfb8"] },
  { ...TOWER, key: "t_shards", name: "Tapering Shards", after: "One Vanderbilt, New York, 2020", blurb: "Four glass shards that lean in to a pointed top", standIn: "prism",
    floors: [28, 40, 90, 100], finishes: ["Glass and terracotta"], paints: ["#7f9eb0/#d9d2c4"] },
  { ...TOWER, key: "t_woven", name: "Gathered Columns", after: "175 Park Avenue, New York, planned", blurb: "Slim columns that gather at each step and open again above", standIn: "outrigger",
    floors: [30, 40, 90, 100], finishes: ["Pale steel", "Bronze"], paints: ["#d5d3ca/#44525c", "#9a7350/#44525c"] },
  { ...TOWER, key: "t_houses", name: "Stacked Houses", after: "56 Leonard Street, New York, 2017", blurb: "Glass houses piled up, each floor pushed its own way", standIn: "kent",
    floors: [28, 35, 75, 90], finishes: ["Concrete and glass"], paints: ["#c3bfb4/#3f5260"] },
  { ...TOWER, key: "t_feather", name: "Feathered Terracotta", after: "111 West 57th Street, New York, 2021", blurb: "Terracotta ribs that fall away in feathers, thinner to the top", standIn: "fluted",
    floors: [45, 60, 100, 110], finishes: ["Terracotta and bronze"], paints: ["#d8cbb2/#a97b4a"] },
  { ...TOWER, key: "t_petals", name: "Concrete Petals", after: "Marina City, Chicago, 1968", blurb: "Round towers of petal balconies over a spiral of parked cars", standIn: "petal", uses: [...HOMES, "hotel"],
    floors: [22, 35, 80, 90], finishes: ["White concrete"], paints: ["#d6cbb6/#3a4148"] },
];
export const wholeOf = (key: string | undefined) => (key ? WHOLES.find((w) => w.key === key) : undefined);
/** The wall style that stands in for each design. */
export const STAND_INS: Record<string, string> = Object.fromEntries(WHOLES.map((w) => [w.key, w.standIn]));
/** Why a design cannot stand at this height; undefined where it can. */
export function wholeWhy(w: WholeDesign, floors: number): string | undefined {
  const [least, , , most] = w.floors;
  return floors < least ? `From ${least} floors` : floors > most ? `Up to ${most} ${most === 1 ? "floor" : "floors"}` : undefined;
}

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

/** For Godot: nothing of a design that does not go to this height (the street's choice stands there, and the design comes
 *  back with the floors), and only the rooftop where steps of the player's own are drawn on older walls. */
export function masonItem(d: BuildingDesign | undefined, floors: number): MasonItem | undefined {
  const w = readWhole(d);
  if (!w || d?.signature) return undefined;
  if (!w.key || d?.form || wholeWhy(wholeOf(w.key)!, floors)) return w.roof ? { key: "", roof: w.roof } : undefined;
  return { key: w.key, shape: w.shape, ground: w.ground, finish: w.finish, ...(w.roof && { roof: w.roof }) };
}
/** The wall style that takes over from a design where the player's own steps need one. */
export const wallAfter = (key: string) => RETIRED[STAND_INS[key]] ?? STAND_INS[key];
/** The street level that goes with shops, or with none, where the design has one made for each. */
export function withShops(d: BuildingDesign, shops: "auto" | "on" | "off"): BuildingDesign {
  const w = readWhole(d), book = wholeOf(w?.key);
  if (!w || !book || shops === "auto") return d;
  const [bare, trading] = book.streets, ground = shops === "on" ? trading : w.ground === trading ? bare : w.ground;
  return ground === w.ground ? d : writeWhole(d, { ...w, ground });
}
