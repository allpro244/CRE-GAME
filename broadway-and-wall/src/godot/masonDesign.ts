// WHOLE DESIGNS FROM RULES (broadway-and-wall/mason): a building whose shape, street level, materials and rooftop were
// drawn to go together. The Build desk writes the choice as one word in BuildingDesign.kit, which the engine carries and
// never prices (engine-rs dev.rs, devmonth.rs), with a wall style of facades.gd beside it for whatever cannot draw one:
//   mason1:<design>:<shape>:<street>:<finish>:<rooftop>
// <design> is "-" for the older walls with a rooftop of their own. <rooftop> is one of ROOFS and the number of its plan
// ("pool", "pool3"), "none" for a bare roof, or "" for what a building like it has. Anything else in `kit` is no design.
import type { BuildingDesign } from "@/shared/engineTypes";
import { CUSTOM_FORM } from "@/citygen/forms.mjs";
import { RETIRED } from "./facades.gen";

export type Pick3 = 1 | 2 | 3;
/** A design's materials: up to six (mason/mats/<design>.txt has a block for each). */
export type Finish = 1 | 2 | 3 | 4 | 5 | 6;
export interface Whole {
  /** "" where the older walls stand under the rooftop */
  key: string;
  shape: Pick3; ground: Pick3; finish: Finish;
  /** as in `kit` above */
  roof: string;
}
/** How Godot has it (mason.gd built and crown). */
export interface MasonItem { key: string; shape?: Pick3; ground?: Pick3; finish?: Finish; roof?: string }

/** What a scheme stands as on its lot (desk_preview.gd _stands, with the desk's pictures): a design with its options and
 *  its largest open roof in metres (none where it finishes every roof itself), a wall style, or a landmark; and the designs
 *  the lot takes at this height, with what is in the way of the others. */
export interface Stands { key?: string; shape?: Pick3; ground?: Pick3; finish?: Finish; tray?: [number, number]; wall?: string; sig?: boolean; fits: string[]; bars?: Record<string, Bar> }
/** Why a design has no room on a lot (mason.gd _bar; an older landmark: deskShapes.ts landmarkBar), with the floors or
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
  { key: "infill", name: "Brick infill", after: "Fourth Avenue, Brooklyn, 2010s", blurb: "Plain dark brick with large windows and steel at the street", standIn: "kent",
    kind: "modern", uses: [...HOMES, "hotel", "office", "retail"], floors: [3, 4, 14, 20],
    shapes: ["Even block", "Metal penthouse", "Glazed corner"], grounds: ["Lobby", "Shops and marquee", "Shops with awnings"], streets: [1, 2],
    finishes: ["Red-brown brick", "Grey brick", "Black brick"], paints: ["#7d4637/#4b4744", "#a39c90/#57534e", "#4c4442/#6a5138"] },
  { key: "eastend", name: "Grey brick apartments", after: "40 East End Avenue, New York, 2019", blurb: "Charcoal brick with frames of pale stone", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [5, 8, 30, 55],
    shapes: ["Framed top", "Loggia terrace", "Stone corner"], grounds: ["Lobby", "Shops", "Stoops"], streets: [1, 2],
    finishes: ["Charcoal and limestone", "Grey and black", "Brown and buff"], paints: ["#5a5653/#c4baa5", "#98938a/#34363a", "#64493b/#b4a68c"] },
  { key: "battery", name: "Stone and brick apartments", after: "Rector Place, Battery Park City, New York, 1987", blurb: "Arched stone base, metal bay windows, gabled brick crown", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [6, 8, 28, 45],
    shapes: ["Gabled crown", "Copper roof", "Corner bays"], grounds: ["Arched lobby", "Shops", "Tall arcade"], streets: [1, 2],
    finishes: ["Orange red brick", "Buff brick", "Brown brick"], paints: ["#9c5540/#b7ac96", "#b0966b/#c3b8a3", "#6c4a3c/#a5a197"] },
  { key: "white", name: "White brick apartments", after: "Imperial House, East 69th Street, New York, 1961", blurb: "Glazed white brick, long window rows and corner windows", standIn: "sutton",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [5, 8, 25, 40],
    shapes: ["Full block", "Stepped penthouses", "Balcony ends"], grounds: ["Granite lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["White glaze", "Grey-blue glaze", "Tan glaze"], paints: ["#d0c9b8/#2f3133", "#8a9498/#35393d", "#b59c78/#3f322b"] },
  { key: "laureate", name: "Broadway corner", after: "The Laureate, Broadway, New York, 2008", blurb: "Round stone corner with bronze bay windows", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [5, 8, 22, 40],
    shapes: ["Round corner", "Metal roof", "Bay windows"], grounds: ["Lobby", "Shops", "Arches"], streets: [1, 2],
    finishes: ["Limestone and bronze", "Stone and green", "Buff and black"], paints: ["#bcb29c/#4a3e32", "#b8a585/#34473e", "#a48c69/#292b2d"] },
  { key: "fitzroy", name: "Green terracotta", after: "The Fitzroy, West 24th Street, New York, 2019", blurb: "Green glazed piers and copper windows", standIn: "kent",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [4, 6, 18, 35],
    shapes: ["Fluted parapet", "Small setbacks", "Stepped middle"], grounds: ["Lobby", "Shops", "Colonnade"], streets: [1, 2],
    finishes: ["Green and copper", "Oxblood and bronze", "Cream and green"], paints: ["#364c41/#76503b", "#57312b/#6a5138", "#c4b99e/#37503f"] },
  { key: "townhouse", name: "New townhouses", after: "State Street Townhouses, Brooklyn, 2006", blurb: "A row of new brick houses with wide steel windows", standIn: "federal",
    kind: "modern", uses: HOMES, floors: [2, 3, 4, 6],
    shapes: ["Flat fronts", "Zinc top", "Metal bays"], grounds: ["Stoops", "Small shops", "Garage doors"], streets: [1, 2],
    finishes: ["Red and plum", "Buff and grey", "Limestone and dark"], paints: ["#854434/#5e4038", "#a68c68/#84705a", "#b3a78e/#4c4442"] },
  { key: "ludlow", name: "Steel window hotel", after: "The Ludlow Hotel, New York, 2014", blurb: "Dark brick around very large steel windows", standIn: "kent",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [4, 6, 22, 40],
    shapes: ["Brick parapet", "Roof glasshouse", "Brick corners"], grounds: ["Lobby", "Shops", "Café front"], streets: [1, 2],
    finishes: ["Red-brown brick", "Charcoal brick", "Washed brick"], paints: ["#633e32/#6d7273", "#3e3d3f/#8a7b63", "#9f9382/#5f7067"] },
  { key: "manor", name: "Postwar apartments", after: "Manhattan House, East 66th Street, New York, 1951", blurb: "Solid brick slab with even stacks of balconies", standIn: "sutton",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [3, 6, 20, 30],
    shapes: ["Plain slab", "Setback top", "Terraced front"], grounds: ["Canopied lobby", "Awning shops", "Front gardens"], streets: [1, 2],
    finishes: ["Grey and white", "Red and cream", "Buff and bronze"], paints: ["#9c9a94/#c8c5bb", "#8a4b3a/#c6ba9d", "#ac9168/#5d4a3a"] },
  { key: "kips", name: "Concrete grid", after: "Kips Bay Towers, New York, 1963", blurb: "Deep concrete window cells on a colonnade", standIn: "waffle",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [4, 8, 22, 40],
    shapes: ["Pure grid", "Set-back top", "Solid ends"], grounds: ["Open colonnade", "Shops", "Tall lobby"], streets: [1, 2],
    finishes: ["Grey concrete", "Cream concrete", "Brown-pink concrete"], paints: ["#a39c90/#33363a", "#c6b99e/#4b3f34", "#8e7361/#2f2b28"] },
  { key: "shades", name: "Brick balcony house", after: "Butterfield House, 37 West 12th Street, New York, 1962", blurb: "Brick piers, stacks of balconies, a stone foot and cornice", standIn: "lincoln",
    kind: "modern", uses: HOMES, floors: [4, 6, 22, 40],
    shapes: ["Plain block", "Set-back top", "Corner balconies"], grounds: ["Lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Red brick and cream", "Grey brick", "Buff brick and bronze"], paints: ["#8a4b3a/#c4b698", "#86837d/#aba69b", "#ab9270/#5d4a3a"] },
  { key: "market", name: "Corner market", after: "Brick corner stores of Brooklyn and Queens, New York, 1920s", blurb: "Striped awnings under one long sign band, brick parapet", standIn: "strip",
    kind: "modern", uses: ["retail", "mixed", "office"], floors: [1, 1, 3, 4],
    shapes: ["Long band", "Stepped gables", "Glazed lantern"], grounds: ["Large shops", "Small shops", "Open café"], streets: [1, 1],
    finishes: ["Red brick", "Cream and green", "Brown and copper"], paints: ["#87483a/#bdb29c", "#b8a783/#3a5546", "#5a4037/#566454"] },
  { key: "meat", name: "Market row", after: "Rebuilt market houses of Gansevoort Street, New York, 2010s", blurb: "Steel canopy on rods, arched windows, old and new brick", standIn: "strip",
    kind: "modern", uses: ["retail", "office", "mixed", "industrial"], floors: [1, 2, 5, 7],
    shapes: ["Brick block", "Glass top", "Steel corner"], grounds: ["Steel shopfronts", "Loading doors", "Open café"], streets: [2, 1],
    finishes: ["Red brown brick", "Whitewashed brick", "Dark brown brick"], paints: ["#743d30/#a2998a", "#aba292/#7d8178", "#523c36/#5e6258"] },
  { key: "glassbank", name: "Glass bank", after: "510 Fifth Avenue, New York, 1954", blurb: "A clear glass box in thin metal, with stone at its end", standIn: "veil",
    kind: "modern", uses: ["retail", "office", "mixed"], floors: [1, 2, 5, 6],
    shapes: ["Set-back top", "Thin roof", "Stone corner"], grounds: ["Banking hall", "Shops", "Open corner"], streets: [1, 2],
    finishes: ["Aluminium and granite", "Bronze and travertine", "Dark steel and marble"], paints: ["#a6abab/#2b2c2f", "#6b5238/#b5a78c", "#34383b/#c2c1bb"] },
  { key: "flex", name: "Brick warehouse", after: "Brick warehouses of Long Island City, New York, 1930s to 1950s", blurb: "Loading docks, metal canopies and strips of steel windows", standIn: "flex",
    kind: "modern", uses: ["industrial", "office", "retail"], floors: [1, 1, 3, 5],
    shapes: ["Stepped parapet", "Skylights", "Office corner"], grounds: ["Loading docks", "Showrooms", "Office windows"], streets: [1, 2],
    finishes: ["Red brick", "Blond and green", "Grey and black"], paints: ["#8a4d3b/#454b4e", "#ae9872/#2f4a3c", "#8f8c86/#26282a"] },
  { key: "pinstripe", name: "Pinstripe tower", after: "1251 Avenue of the Americas, New York, 1971", blurb: "Pale limestone stripes in front of dark glass", standIn: "fluted",
    kind: "modern", uses: ["office", "mixed", "hotel"], floors: [6, 12, 50, 90],
    shapes: ["Sheer block", "Set-back top", "Glass corners"], grounds: ["Tall lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone", "Rose granite", "Grey granite"], paints: ["#b8ac95/#42362b", "#a08a7e/#3b2e29", "#aeaca6/#26282a"] },
  { key: "granite", name: "Black granite piers", after: "CBS Building, New York, 1965", blurb: "Dark granite piers from the pavement to the sky", standIn: "exchange",
    kind: "modern", uses: ["office", "mixed", "hotel"], floors: [6, 12, 45, 90],
    shapes: ["Sheer block", "Two set-backs", "Cut corners"], grounds: ["Tall lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Black granite", "Brown granite", "Grey granite"], paints: ["#5e5c5e/#524231", "#5a463c/#6a5138", "#8a857c/#7c7e80"] },
  { key: "steelskin", name: "Steel panels", after: "Socony-Mobil Building, New York, 1956", blurb: "Pressed steel panels and slim ribs on a dark glass base", standIn: "avenue",
    kind: "modern", uses: ["office", "mixed", "hotel"], floors: [4, 8, 30, 60],
    shapes: ["Steel slab", "Set-back top", "Round corners"], grounds: ["Steel marquee", "Shops", "Tall glass hall"], streets: [1, 2],
    finishes: ["Brushed steel", "Champagne metal", "Dark pewter"], paints: ["#969b9c/#1f2a35", "#988d7b/#2b2520", "#5a5f61/#858a8b"] },
  { key: "greenglass", name: "Green glass office", after: "Corning Glass Building, 717 Fifth Avenue, New York, 1959", blurb: "A flat wall of green glass with thin aluminium lines", standIn: "harbor",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [4, 6, 28, 60],
    shapes: ["Sheer box", "Set-back top", "Marble end"], grounds: ["Marble lobby", "Shops", "Columns"], streets: [1, 2],
    finishes: ["Sea green", "Smoke black", "Slate blue"], paints: ["#465e55/#a2a7a5", "#4b4f50/#2c2e30", "#4f616e/#8f9698"] },
  { key: "bronze", name: "Bronze frame", after: "Seagram Building, New York, 1958", blurb: "Tall bronze bays between pale stone ends", standIn: "madison",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [7, 12, 70, 90],
    shapes: ["Slab and spine", "Stepped top", "Tall crown"], grounds: ["Plaza", "Shops", "Garden pavilion"], streets: [1, 2],
    finishes: ["Warm bronze", "Green bronze", "Pale bronze"], paints: ["#86694a/#cabfab", "#7e8f82/#a7a7a5", "#c0b294/#4a5f52"] },
  { key: "banded", name: "Banded granite", after: "Equitable Center, Seventh Avenue, New York, 1986", blurb: "Bands of pale stone and red granite under a great arch", standIn: "postmodern",
    kind: "modern", uses: ["office", "mixed", "hotel"], floors: [6, 10, 40, 80],
    shapes: ["Arched crown", "Set-back arch", "Glazed bay"], grounds: ["Tall arch", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone and red granite", "Buff and green granite", "Pale grey and black"], paints: ["#b9ad96/#7c4e42", "#b8a17c/#687063", "#b0aea8/#45464a"] },
  { key: "hudson", name: "Brick office block", after: "375 Hudson Street, New York, 1987", blurb: "Warm brick, stone bands and square windows in pairs", standIn: "rivercourt",
    kind: "modern", uses: ["office", "mixed", "industrial", "hotel"], floors: [2, 4, 18, 35],
    shapes: ["Stone top", "Stepped top", "Round corner"], grounds: ["Tall windows", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Buff and cream", "Red and grey", "Grey and white"], paints: ["#a97e5a/#c9bda5", "#84483a/#aca89f", "#85827c/#ccc7bb"] },
  { key: "hilton", name: "Folded window hotel", after: "New York Hilton, Avenue of the Americas, New York, 1963", blurb: "Folded glass bays in calm stacks between slim stone piers", standIn: "harbor",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [5, 10, 35, 60],
    shapes: ["Sheer slab", "Stepped top", "Stone frame"], grounds: ["Tall lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone and blue", "Travertine and bronze", "White and black"], paints: ["#c2b9a6/#6c7e8b", "#bda98a/#745a41", "#c6c2b8/#303437"] },
  { key: "steps", name: "Garden steps", after: "Via Verde, the Bronx, New York, 2012", blurb: "Brick block with small terraces climbing its upper half", standIn: "podium",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [4, 6, 14, 22],
    shapes: ["Long steps", "Full block", "Stepped ends"], grounds: ["Small shops", "Corner market", "Front stoops"], streets: [3, 1],
    finishes: ["Red and bronze", "Grey and walnut", "Buff and green"], paints: ["#864a3b/#4c4038", "#989186/#5d4636", "#ab9067/#303d36"] },
  { key: "stone", name: "Limestone house", after: "15 Central Park West, New York, 2008", blurb: "Bay windows, loggias and a top like a hill town", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [7, 9, 45, 90],
    shapes: ["Stepped terraces", "Copper roof", "Turrets and bows"], grounds: ["Quiet lobby", "Shops", "Front gardens"], streets: [1, 2],
    finishes: ["Warm limestone", "Red brick", "Cool grey"], paints: ["#bfb092/#6b8577", "#a05e49/#c3b292", "#9b978c/#5d7b6d"] },
  { key: "frames", name: "Stone frames", after: "One South First, Brooklyn, 2019, drawn as a solid New York loft block", blurb: "Deep stone frames, three floors tall, on an arched base", standIn: "recessed",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [5, 6, 24, 60],
    shapes: ["Plain block", "Set-back top", "Clock corner"], grounds: ["Lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Limestone", "Brownstone", "Grey granite"], paints: ["#b9ad96/#5a4a3b", "#7d5443/#b9ad97", "#928f8a/#4b6459"] },
  { key: "arches", name: "Tall arches", after: "130 William, New York, 2022", blurb: "Great arches at the street, tall arches up to the cornice", standIn: "vault",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [3, 5, 30, 90],
    shapes: ["Solid block", "Stepped back", "Round corner"], grounds: ["Grand entrance", "Arched shops", "Covered arcade"], streets: [1, 2],
    finishes: ["Limestone", "Red brick", "Dark stone"], paints: ["#b8ab92/#5d4a3a", "#8a4b3a/#c2b59c", "#6d6a65/#7a5f3a"] },
  { key: "precast", name: "Deep precast", after: "Weaver Building, Washington, 1968", blurb: "Folded window boxes, lifted on sculpted legs", standIn: "waffle",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [3, 5, 22, 30],
    shapes: ["Raised block", "Deep crown", "Set-back front"], grounds: ["Lobby", "Shops", "Open plaza"], streets: [1, 2],
    finishes: ["Warm sand", "Cream", "Cool grey"], paints: ["#b6ab95/#716a5c", "#c4b79c/#7a7161", "#9b9c97/#60615e"] },
  { key: "stairs", name: "Granite stairs", after: "One Eleven Congress, Austin, 1987", blurb: "A granite stair of terraces, the whole height", standIn: "postmodern",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [6, 10, 50, 90],
    shapes: ["Two-sided stair", "Corner stair", "Gabled block"], grounds: ["Portico", "Shops", "Winter garden"], streets: [1, 2],
    finishes: ["Rose granite", "Grey granite", "Sandstone and copper"], paints: ["#967465/#b59d8d", "#858b8a/#4c6b5e", "#a98f72/#7d4c33"] },
  { key: "copper", name: "Copper block", after: "American Copper Buildings, New York, 2017", blurb: "A solid copper block with windows in pairs and glass ends", standIn: "sculpted",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [12, 16, 60, 80],
    shapes: ["Straight block", "Folded top", "Sloping roof"], grounds: ["Lobby", "Shops", "Passage"], streets: [1, 2],
    finishes: ["Brown copper", "Pale metal, green top", "Dark zinc"], paints: ["#7f5a46/#4c5658", "#b3a68d/#5c6e60", "#5f6366/#4c5658"] },
  { key: "ripple", name: "Rippled balconies", after: "Aqua, Chicago, 2009", blurb: "Balconies in long soft waves, no two floors the same", standIn: "sculpted",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [12, 18, 60, 80],
    shapes: ["Broad waves", "Soft block", "Set-back top"], grounds: ["Porch", "Shops", "Garden pavilion"], streets: [1, 2],
    finishes: ["White concrete", "Warm sand", "Grey concrete"], paints: ["#d1ccc0/#3a4148", "#c4b698/#7d7467", "#a9a8a3/#3a4148"] },
  { key: "rods", name: "Rod screens", after: "The New York Times Building, 2007", blurb: "Ceramic screens that float off the glass and past the roof", standIn: "screen",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [6, 8, 60, 90],
    shapes: ["Climbing gardens", "Stepping screens", "Broad terrace"], grounds: ["Lobby", "Shops", "Birch court"], streets: [1, 2],
    finishes: ["White ceramic", "Terracotta", "Celadon green"], paints: ["#b1afa5/#b85a3a", "#9a6048/#c6beb0", "#7d9886/#c2c5ba"] },
  { key: "spiral", name: "Garden spiral", after: "The Spiral, New York, 2023", blurb: "Dark glass with planted terraces that climb round it", standIn: "terraces",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [12, 18, 65, 80],
    shapes: ["Spiral", "Cascade", "Set-back block"], grounds: ["Tall lobby", "Shops", "Garden steps"], streets: [1, 2],
    finishes: ["Pale aluminium", "Bronze", "White and green"], paints: ["#c9c8c1/#5f8a3c", "#8d6a4a/#5f8a3c", "#d6d6cf/#6d8270"] },
  { key: "blades", name: "Glass crown", after: "One Bryant Park, New York, 2009", blurb: "A dark glass tower with a folded crown of pale glass", standIn: "facet",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [12, 18, 65, 80],
    shapes: ["Folded crown", "Slanted crown", "Cut corners"], grounds: ["Glass hall", "Shops", "Corner arcade"], streets: [1, 2],
    finishes: ["Silver", "Bronze", "Smoke grey"], paints: ["#65747a/#b0b2ae", "#56695e/#6e5644", "#4a5055/#8a8d8d"] },
  { key: "prewar", name: "Pre-war apartments", after: "West End Avenue, New York, 1925", blurb: "Brick over a limestone base, with a deep cornice", standIn: "brick",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [4, 6, 20, 30],
    shapes: ["Full block", "Terraces under the roof", "Stone corner"], grounds: ["Lobby and canopy", "Shops", "Arched base"], streets: [1, 2],
    finishes: ["Red brick", "Buff brick", "Grey brick"], paints: ["#8b5442/#bdb29c", "#ad9268/#c3b8a2", "#8a867e/#b1ab9d"] },
  { key: "tenement", name: "Tenement", after: "Walk-ups of the Lower East Side, New York, 1890s", blurb: "Brick walk-ups with fire escapes and a pressed metal cornice", standIn: "italianate",
    kind: "historic", uses: [...HOMES, "retail"], floors: [3, 4, 6, 8],
    shapes: ["One front", "Pediments", "Bay windows"], grounds: ["Iron shopfronts", "Shops with awnings", "Arched stone"], streets: [3, 1],
    finishes: ["Red brick", "Buff brick", "Dark brick"], paints: ["#8c4b3b/#b7a78e", "#b0966b/#8a5d46", "#6a4035/#a69c8a"] },
  { key: "brown", name: "Brownstones", after: "Row houses, Park Slope, Brooklyn, 1885", blurb: "High stoops, bay fronts and carved stone, on the narrowest lots", standIn: "italianate",
    kind: "historic", uses: [...HOMES, "retail"], floors: [2, 3, 5, 7],
    shapes: ["Stoop house", "Bow front", "Walk-up"], grounds: ["High stoop", "Shop", "Front garden"], streets: [1, 2],
    finishes: ["Brownstone", "Red brick", "Limestone"], paints: ["#6f4c3b/#8d6a52", "#8a4f3d/#c3b597", "#b5a98f/#6d675c"] },
  { key: "palazzo", name: "Palazzo office", after: "The Cunard Building, 25 Broadway, New York, 1921", blurb: "Giant arches below, columns under a deep cornice", standIn: "beaux",
    kind: "historic", uses: [...HOMES, "office", "hotel"], floors: [5, 8, 24, 50],
    shapes: ["Great cornice", "Columned tier", "End pavilions"], grounds: ["Office lobby", "Arched shops", "Open arches"], streets: [1, 2],
    finishes: ["Pale limestone", "Grey granite", "Warm buff stone"], paints: ["#b3a68c/#bfb298", "#8b8883/#9a9791", "#ab9270/#baa584"] },
  { key: "whiteloft", name: "White loft building", after: "Loft buildings of lower Fifth Avenue, New York, 1905", blurb: "White terracotta, wide three-part windows and a copper cornice", standIn: "bayard",
    kind: "historic", uses: [...HOMES, "office", "hotel", "industrial"], floors: [4, 6, 16, 32],
    shapes: ["Copper cornice", "Set-back colonnade", "Round corner"], grounds: ["Iron front", "Shops", "Arches"], streets: [1, 2],
    finishes: ["White and copper", "Cream and bronze", "Grey-pink and iron"], paints: ["#c8c0ae/#6a9080", "#bdb097/#4b3b2e", "#a3948b/#3b3f42"] },
  { key: "georgian", name: "Georgian hotel", after: "The Barclay Hotel, East 48th Street, New York, 1926", blurb: "Red brick, white stone trim and a white balustrade", standIn: "brick",
    kind: "historic", uses: [...HOMES, "hotel", "office"], floors: [3, 6, 20, 36],
    shapes: ["White balustrade", "Setback top", "Slate roof"], grounds: ["Canopy lobby", "Arched shops", "Columned porch"], streets: [1, 2],
    finishes: ["Red brick", "Rose brown brick", "Tan brick"], paints: ["#8c4838/#cfc9bb", "#80594a/#bdb097", "#a98f68/#cbc1a9"] },
  { key: "flats", name: "Brick flats", after: "Astral Apartments, Brooklyn, 1886", blurb: "Bay windows, quoins and arches under stepped gables", standIn: "brick",
    kind: "historic", uses: HOMES, floors: [3, 4, 12, 14],
    shapes: ["Arched recesses", "Corner tower", "Set-back top"], grounds: ["Front garden", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Red brick", "Buff brick", "Plum brick"], paints: ["#8a4b3a/#b8ab92", "#b89f73/#8a5a42", "#64423b/#bfb396"] },
  { key: "mansard", name: "Grand mansard", after: "The Ansonia and the Dorilton, New York, 1904", blurb: "A slate roof with dormers round a carved stone house", standIn: "beaux",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [4, 5, 19, 24],
    shapes: ["Corner turrets", "Full roof", "High pavilion"], grounds: ["Grand entrance", "Shops", "Winter garden"], streets: [1, 2],
    finishes: ["Pale limestone", "Red brick", "Buff brick"], paints: ["#a59b84/#56616c", "#9d5e49/#627f73", "#a68d64/#7d5945"] },
  { key: "bowed", name: "Ridgewood flats", after: "Mathews Model Flats, Ridgewood, Queens, 1910", blurb: "Round brick bows, stoops and a cornice that waves", standIn: "brick",
    kind: "historic", uses: HOMES, floors: [2, 3, 5, 7],
    shapes: ["Paired bows", "Stepped gables", "Round corner"], grounds: ["Stoops", "Shops", "Door hoods"], streets: [1, 2],
    finishes: ["Yellow brick", "Tan and red", "Red and buff"], paints: ["#b29363/#8a5234", "#a4947a/#85423a", "#874a3a/#b09468"] },
  { key: "concourse", name: "Concourse flats", after: "Art Deco apartment houses of the Grand Concourse, the Bronx, 1937", blurb: "Banded brick and steel windows that turn the corners", standIn: "brick",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [3, 5, 8, 16],
    shapes: ["Banded block", "Stepped top", "Round corner"], grounds: ["Stone doorway", "Shops", "Long canopy"], streets: [1, 2],
    finishes: ["Buff and brown", "Orange and cream", "Grey brick"], paints: ["#ae926a/#54392c", "#94593c/#b8a98a", "#8f8a80/#5b554d"] },
  { key: "mainst", name: "Main Street shops", after: "Brick shop rows, 1880 to 1930", blurb: "Brick fronts, slate roofs and awnings", standIn: "strip",
    kind: "historic", uses: ["retail", ...HOMES, "office"], floors: [1, 1, 3, 4],
    shapes: ["Shop row", "Corner dome", "Glass arcade"], grounds: ["Shopfronts", "Café tables", "Porch"], streets: [1, 1],
    finishes: ["Red brick", "Buff brick", "Brownstone and grey"], paints: ["#a4533f/#ddd0b4", "#c9ab7c/#4f7355", "#6f4c3b/#8b8780"] },
  { key: "bank", name: "Corner bank", after: "Greenwich Savings Bank, New York, 1924", blurb: "A stone temple for a street corner: giant columns, tall bronze windows and a heavy cornice", standIn: "roman",
    kind: "historic", uses: ["retail", "office", "mixed"], floors: [1, 1, 3, 4],
    shapes: ["Columned hall", "Temple front", "Domed corner"], grounds: ["Bronze doors", "Shops", "Tall arches"], streets: [1, 2],
    finishes: ["Limestone", "Grey granite", "Brown sandstone"], paints: ["#bdb298/#587a6c", "#8d8c88/#4d685f", "#7a6555/#55756a"] },
  { key: "store", name: "Department store", after: "B. Altman and Company, Fifth Avenue, New York, 1906", blurb: "Two floors of show windows under a stone palace", standIn: "haughwout",
    kind: "historic", uses: ["retail", "office", "mixed", "hotel"], floors: [2, 3, 10, 16],
    shapes: ["Full block", "Clock corner", "Arched hall"], grounds: ["Show windows", "Shops with awnings", "Covered walk"], streets: [3, 1],
    finishes: ["Limestone", "Buff brick and stone", "Red brick and stone"], paints: ["#b6aa93/#5f5143", "#ab9069/#3a3f3a", "#7f4a3a/#c4b89c"] },
  { key: "deco", name: "Stepped Art Deco", after: "Empire State Building, New York, 1931", blurb: "Stone piers that climb in steps to a crown", standIn: "artdeco",
    kind: "historic", uses: [...WORK, "multifamily", "hotel"], floors: [9, 12, 60, 90],
    shapes: ["Shoulders", "Wedding cake", "Full block"], grounds: ["Grand entrance", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone", "Orange brick", "Grey stone and gold"], paints: ["#beb29c/#656c70", "#ab7550/#557363", "#8e8b84/#b1935a"] },
  { key: "gothic", name: "Gothic office block", after: "Trinity Building, 111 Broadway, New York, 1905", blurb: "Slim piers, pointed arches and a carved parapet", standIn: "gothic",
    kind: "historic", uses: [...HOMES, "office", "hotel"], floors: [9, 12, 40, 60],
    shapes: ["Corner cupola", "Set-back top", "Great gable"], grounds: ["Great door", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Limestone", "Red brick", "Grey granite"], paints: ["#bdb19a/#55756a", "#8a4f3e/#bcaf94", "#8f8b84/#565d66"] },
  { key: "lofts", name: "Warehouse lofts", after: "Empire Stores, Brooklyn, 1885", blurb: "Arched brick, iron shutters, loading doors and a hoist", standIn: "ind1",
    kind: "historic", uses: [...HOMES, "industrial", "office", "retail"], floors: [1, 2, 6, 7],
    shapes: ["Stepped gable", "Carriage arch", "Corner tower"], grounds: ["Loading dock", "Shops", "Arcade café"], streets: [1, 2],
    finishes: ["Red brick", "Brown brick", "Plum brick"], paints: ["#8a5342/#b8ab92", "#7b5f4b/#4f575c", "#69433f/#5d7f70"] },
  { key: "daylight", name: "Daylight factory", after: "Bush Terminal, Brooklyn, 1911", blurb: "A concrete frame filled with brick and huge steel windows", standIn: "ind1",
    kind: "historic", uses: [...HOMES, "industrial", "office"], floors: [1, 3, 9, 14],
    shapes: ["Plain block", "Roof lantern", "Stair tower"], grounds: ["Loading docks", "Shops", "Steel windows"], streets: [1, 2],
    finishes: ["Grey concrete, red brick", "Cream concrete, buff brick", "Whitewash and green"], paints: ["#a39c8e/#7d4638", "#bcb099/#a3875f", "#c5bfb0/#2c4439"] },
  { key: "saw", name: "Sawtooth works", after: "Ford plant, Richmond, 1931", blurb: "A daylight factory whose roof is the design", standIn: "flex",
    kind: "historic", uses: ["industrial", "retail"], floors: [1, 1, 3, 4],
    shapes: ["Sawtooth", "Barrel vaults", "Raised hall"], grounds: ["Loading dock", "Market hall", "Planted offices"], streets: [1, 2],
    finishes: ["Red brick", "Cream brick", "Graphite brick"], paints: ["#9a5743/#346f77", "#bda67c/#a4543c", "#767f84/#c2803a"] },
  { key: "liner", name: "Streamline block", after: "the Starrett-Lehigh Building, New York, 1931", blurb: "Round corners, ribbon windows and bands of brick", standIn: "streamline",
    kind: "historic", uses: [...HOMES, "hotel", "retail", "office"], floors: [1, 3, 14, 20],
    shapes: ["Straight block", "Set-back top", "Stair tower"], grounds: ["Lobby", "Shops", "Loading bays"], streets: [1, 2],
    finishes: ["Red-brown brick", "Buff and black", "Grey brick"], paints: ["#8a4b3a/#c9bd9f", "#b09468/#34383a", "#827e77/#bbae95"] },
  { key: "ladies", name: "Wooden row houses", after: "the frame row houses of Greenpoint and Bushwick, Brooklyn, about 1895", blurb: "Painted clapboard fronts under deep bracketed cornices", standIn: "queenanne",
    kind: "historic", uses: [...HOMES, "retail"], floors: [1, 2, 4, 6],
    shapes: ["Cornice row", "Corner turret", "Slate mansard"], grounds: ["Stoops", "Shops", "Long porch"], streets: [1, 2],
    finishes: ["Muted paint", "Deep paint", "Grey paint"], paints: ["#c0b392/#8a5246", "#6b332c/#3d5244", "#aeada6/#596166"] },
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

/** Designs that left the game (owner, 2026-12-22), and the one a building saved in it stands in now: the same shape, street
 *  level and finish by number, and no figure moves. */
const GONE: Record<string, string> = { vaults: "market", fold: "market", sheds: "townhouse" };
const WORD = /^mason1:([a-z][a-z_]*|-):([1-3]):([1-3]):([1-6]):([a-z]*[0-9]?)$/;

/** The design in a building's `kit`, or null. An unknown design or rooftop (a later game's) is none. */
export function readWhole(d: BuildingDesign | undefined): Whole | null {
  const m = typeof d?.kit === "string" ? WORD.exec(d.kit) : null;
  if (!m) return null;
  const key = m[1] === "-" ? "" : GONE[m[1]] ?? m[1];
  const roof = m[5] === "none" || ROOFS.some((r) => r.key === roofKind(m[5])) ? m[5] : "";
  if (key ? !Object.hasOwn(STAND_INS, key) : !roof) return null;
  // (a design may have fewer materials than another game's: its last then)
  return { key, shape: +m[2] as Pick3, ground: +m[3] as Pick3, finish: Math.min(+m[4], wholeOf(key)?.finishes.length ?? 6) as Finish, roof };
}
/** "pool3" is a "pool". */
export const roofKind = (roof: string) => roof.replace(/[0-9]+$/, "");
export const roofLook = (roof: string) => +(/[0-9]+$/.exec(roof)?.[0] ?? 1);

/** The forms a design is drawn in, each step on its own plan (mason/src/stack.rs): the player's own steps, and those of the
 *  desk's forms whose parts stand on one another. */
const STEPPED = new Set([CUSTOM_FORM, "base", "step", "cake", "terrace", "zigzag", "quarter", "stepterrace", "obelisk"]);
/** Does a design stand in this form? A signature tower has only its own. */
export const drawsForm = (key: string, form: string | undefined) => !form || (STEPPED.has(form) && wholeOf(key)?.kind !== "landmark");

/** `d` with this whole design (or this rooftop on its own walls): everything the design decides for itself goes. The form or
 *  the steps it is drawn in stay with their floor area; any other goes with it, so the price is that of what is drawn. */
export function writeWhole(d: BuildingDesign, w: Whole): BuildingDesign {
  const kit = `mason1:${w.key || "-"}:${w.shape}:${w.ground}:${w.finish}:${w.roof}`;
  if (!w.key) {
    if (!w.roof) return withoutWhole(d);
    // a rooftop takes the place of the older roofs and tops
    const { roof: _r, crown: _c, ...rest } = d;
    return { ...rest, kit };
  }
  const out: BuildingDesign = { facade: STAND_INS[w.key], kit };
  if (!d.form || !drawsForm(w.key, d.form)) return out;
  const { form, stack, formRetained, formSkin } = d;
  return { ...out, form, ...(stack && { stack }), ...(formRetained !== undefined && { formRetained }), ...(formSkin !== undefined && { formSkin }) };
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
 *  back with the floors), and only the rooftop where it has a form no design is drawn in. */
export function masonItem(d: BuildingDesign | undefined, floors: number): MasonItem | undefined {
  const w = readWhole(d);
  if (!w || d?.signature) return undefined;
  if (!w.key || !drawsForm(w.key, d?.form) || wholeWhy(wholeOf(w.key)!, floors)) return w.roof ? { key: "", roof: w.roof } : undefined;
  return { key: w.key, shape: w.shape, ground: w.ground, finish: w.finish, ...(w.roof && { roof: w.roof }) };
}
/** The wall style that takes over from a design in a form it is not drawn in. */
export const wallAfter = (key: string) => RETIRED[STAND_INS[key]] ?? STAND_INS[key];
/** The street level that goes with shops, or with none, where the design has one made for each. */
export function withShops(d: BuildingDesign, shops: "auto" | "on" | "off"): BuildingDesign {
  const w = readWhole(d), book = wholeOf(w?.key);
  if (!w || !book || shops === "auto") return d;
  const [bare, trading] = book.streets, ground = shops === "on" ? trading : w.ground === trading ? bare : w.ground;
  return ground === w.ground ? d : writeWhole(d, { ...w, ground });
}
