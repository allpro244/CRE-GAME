// WHOLE DESIGNS FROM RULES (broadway-and-wall/mason): a building whose shape, street level, materials and rooftop were
// drawn to go together. The Build desk writes the choice as one word in BuildingDesign.kit, which the engine carries and
// never prices (engine-rs dev.rs, devmonth.rs), with a wall style of facades.gd beside it for whatever cannot draw one:
//   mason1:<design>:<shape>:<street>:<finish>:<rooftop>
// <design> is "-" for the older walls with a rooftop of their own. <rooftop> is one of ROOFS and the number of its plan
// ("pool", "pool3"), "none" for a bare roof, or "" for what a building like it has. On the older walls their street front and
// colours follow (streetSky.ts). Anything else in `kit` is no design.
import type { BuildingDesign } from "@/shared/engineTypes";
import { CUSTOM_FORM } from "@/citygen/forms.mjs";
import { RETIRED } from "./facades.gen";
import { skyPart } from "./streetSky";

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
  kind: "modern" | "glass" | "historic" | "landmark";
  uses: string[]; floors: [least: number, from: number, to: number, most: number];
  shapes: string[]; grounds: string[]; streets: [bare: Pick3, shops: Pick3]; finishes: string[]; paints: string[];
}
const HOMES = ["multifamily", "mixed"], WORK = ["office", "mixed"];
/** what every signature tower shares */
const TOWER = { kind: "landmark", uses: ["office", "hotel", ...HOMES], shapes: [], grounds: [], streets: [1, 1] } satisfies Partial<WholeDesign>;
export const WHOLES: WholeDesign[] = [
  { key: "infill", name: "Brick infill", after: "Fourth Avenue, Brooklyn, 2010s", blurb: "Plain dark brick with large windows and steel at the street", standIn: "kent",
    kind: "modern", uses: [...HOMES, "hotel", "office", "retail"], floors: [3, 4, 14, 20],
    shapes: ["Even block", "Metal penthouse", "Corner balconies"], grounds: ["Lobby", "Shops and marquee", "Shops with awnings"], streets: [1, 2],
    finishes: ["Red-brown brick", "Grey brick", "Black brick", "Buff and brown brick", "Dark green brick", "Slate blue and stone"], paints: ["#7d4637/#4b4744", "#a39c90/#57534e", "#4c4442/#6a5138", "#ae9468/#523c31", "#4b554e/#3c3e41", "#525a62/#a39c8e"] },
  { key: "eastend", name: "Grey brick apartments", after: "40 East End Avenue, New York, 2019", blurb: "Charcoal brick with belts of pale stone", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [5, 8, 30, 55],
    shapes: ["Framed top", "Loggia terrace", "Corner windows"], grounds: ["Lobby", "Shops", "Stoops"], streets: [1, 2],
    finishes: ["Charcoal and limestone", "Grey and black", "Brown and buff", "Red brick and limestone", "Cream and bronze", "White and charcoal"], paints: ["#5a5653/#c4baa5", "#98938a/#34363a", "#64493b/#b4a68c", "#84473a/#c0b59e", "#c3b594/#5d4a3a", "#c9c4b6/#404345"] },
  { key: "battery", name: "Stone and brick apartments", after: "Rector Place, Battery Park City, New York, 1987", blurb: "Arched stone base, bay windows, gabled brick crown", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [6, 8, 28, 45],
    shapes: ["Gabled crown", "Copper roof", "Corner bays"], grounds: ["Arched lobby", "Shops", "Tall arcade"], streets: [1, 2],
    finishes: ["Orange red brick", "Buff brick", "Brown brick", "Grey brick and copper", "Plum brick and limestone", "White brick and brownstone"], paints: ["#9c5540/#b7ac96", "#b0966b/#c3b8a3", "#6c4a3c/#a5a197", "#75736e/#537f6d", "#573d3b/#b5a992", "#c6beac/#6a4c3c"] },
  { key: "white", name: "White brick apartments", after: "Imperial House, East 69th Street, New York, 1961", blurb: "Glazed white brick, long window rows and corner windows", standIn: "sutton",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [5, 8, 25, 40],
    shapes: ["Full block", "Stepped penthouses", "Balcony ends"], grounds: ["Granite lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["White glaze", "Grey-blue glaze", "Tan glaze", "Red brick and cream", "Green glaze", "Black glaze, steel trim"], paints: ["#d0c9b8/#2f3133", "#8a9498/#35393d", "#b59c78/#3f322b", "#884838/#bdb39e", "#4b5d52/#8d958b", "#3a3c40/#8d9091"] },
  { key: "laureate", name: "Broadway corner", after: "The Laureate, Broadway, New York, 2008", blurb: "Round stone corner and bay windows", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [5, 8, 22, 40],
    shapes: ["Round corner", "Metal roof", "Bay windows"], grounds: ["Lobby", "Shops", "Arches"], streets: [1, 2],
    finishes: ["Limestone and bronze", "Warm stone and brown", "Buff and black", "Red brick and limestone", "Grey stone and slate", "Dark brick and bronze"], paints: ["#bcb29c/#4a3e32", "#b8a585/#463429", "#a48c69/#292b2d", "#88503f/#b0a48d", "#75746f/#3b4146", "#4e3a35/#5c4a3a"] },
  { key: "fitzroy", name: "Glazed terracotta", after: "The Fitzroy, West 24th Street, New York, 2019", blurb: "Green glazed piers and copper windows", standIn: "kent",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [4, 6, 18, 35],
    shapes: ["Fluted parapet", "Small setbacks", "Stepped middle"], grounds: ["Lobby", "Shops", "Colonnade"], streets: [1, 2],
    finishes: ["Green and copper", "Oxblood and bronze", "Cream and green", "Black and gold", "Slate blue and zinc", "Sand and bronze"], paints: ["#425e52/#8a6047", "#6b3e35/#6a5138", "#c4b99e/#36403b", "#37393b/#957a48", "#58626b/#8a9296", "#b08f62/#5a4635"] },
  { key: "ribbon", name: "Limestone ribbons", after: "Universal Pictures Building, 445 Park Avenue, New York, 1947", blurb: "Bands of limestone and long rows of steel windows, stepped at the top", standIn: "avenue",
    kind: "modern", uses: [...WORK, "hotel"], floors: [5, 8, 30, 45],
    shapes: ["Stepped block", "Round corners", "Sheer block"], grounds: ["Granite lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Limestone", "White brick and black steel", "Tan brick and bronze", "Red brick and steel", "Grey brick", "Charcoal brick"], paints: ["#bbae95/#34302f", "#c1baa8/#262729", "#a39078/#5c4632", "#87452f/#b2ab99", "#87857f/#44494d", "#4a4543/#9a9c9a"] },
  { key: "pyramid", name: "Copper pyramid tower", after: "One Worldwide Plaza, Eighth Avenue, New York, 1989", blurb: "Tan brick on a stone base, tall arches under a steep copper roof", standIn: "postmodern",
    kind: "modern", uses: [...WORK, "hotel"], floors: [12, 24, 55, 70],
    shapes: ["Folded corners", "Cut corners", "Two steps"], grounds: ["Arched lobby", "Shops", "Walk behind arches"], streets: [1, 2],
    finishes: ["Tan brick and aged copper", "Red brick and lead", "Limestone and lead", "Grey granite and copper", "Dark brick and brown copper", "Gold brick and brownstone"], paints: ["#8f7860/#45715f", "#85472f/#bbb097", "#bdb196/#4f5659", "#777470/#487362", "#553c33/#7a4e38", "#a58d66/#7d5d47"] },
  { key: "rosehill", name: "New Art Deco tower", after: "Rose Hill, 30 East 29th Street, New York, 2021", blurb: "Dark brick piers with bronze chevrons between the windows", standIn: "artdeco",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [8, 20, 50, 60],
    shapes: ["Stepped crown", "Sheer tower", "Corner windows"], grounds: ["Lobby", "Shops", "Two-story shops"], streets: [1, 2],
    finishes: ["Charcoal and bronze", "Brown brick", "Grey brick", "Cream brick and bronze", "Red brick and dark metal", "Buff brick"], paints: ["#625852/#94704a", "#5c4034/#4a3526", "#858078/#4e4c49", "#c2b8a1/#6a4f36", "#8c4e3a/#5c4a3c", "#a18c6b/#453a2f"] },
  { key: "corinth", name: "Round bay tower", after: "The Corinthian, East 38th Street, New York, 1988", blurb: "Brick wrapped round rows of curved bays, with windows that follow them", standIn: "sutton",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [7, 16, 50, 60],
    shapes: ["Even bays", "Stepped top", "Round corner"], grounds: ["Canopy lobby", "Shops", "Round columns"], streets: [1, 2],
    finishes: ["Buff brick", "Red brick", "Cream brick", "Grey brick", "Terracotta brown", "Dark brown brick"], paints: ["#a59071/#b9ad94", "#7b4434/#b3a78e", "#c5bba4/#8d8677", "#86827d/#b0ac9f", "#8d5c48/#7c6250", "#564841/#9b907d"] },
  { key: "ford", name: "Granite and steel office", after: "Ford Foundation Building, East 42nd Street, New York, 1967", blurb: "Broad granite piers, rusted steel beams and glass set deep between them", standIn: "exchange",
    kind: "modern", uses: WORK, floors: [3, 6, 14, 22],
    shapes: ["Deep top", "Set-back top", "Open corner"], grounds: ["Tall lobby", "Shops", "Walk behind piers"], streets: [1, 2],
    finishes: ["Brown granite and rusted steel", "Pale stone", "Grey granite", "Red brick and black steel", "Charcoal and bronze", "Buff stone"], paints: ["#826858/#54392c", "#bdb299/#4b3a2d", "#787570/#2c2e30", "#7a4233/#33302e", "#4d4644/#7a5638", "#a08867/#4a3428"] },
  { key: "basket", name: "Woven brick office", after: "515 Seventh Avenue, New York, proposed 2024", blurb: "Brick ribs and bands woven over glass, getting finer toward the top", standIn: "kent",
    kind: "modern", uses: WORK, floors: [6, 14, 40, 60],
    shapes: ["Sheer block", "Stepped top", "Cut corner"], grounds: ["Lobby", "Shops", "Tall showrooms"], streets: [1, 2],
    finishes: ["Tan brick", "Sand brick", "Red brick", "Charcoal brick", "Grey brick", "Brown brick"], paints: ["#8c6747/#9e7856", "#bcae92/#c6b99e", "#71372b/#7f4334", "#55504b/#7e766b", "#8f8e88/#9b9a93", "#5b4334/#694e3c"] },
  { key: "squares", name: "Tall stone grid", after: "415 Madison Avenue, New York, proposed 2021", blurb: "Deep stone squares, each two floors of glass, with an open top row", standIn: "recessed",
    kind: "modern", uses: WORK, floors: [6, 16, 45, 60],
    shapes: ["Sheer grid", "Corner court", "Stepped top"], grounds: ["Open arcade", "Shops", "Arcade with shops"], streets: [1, 2],
    finishes: ["Pale limestone", "Sandstone", "Dark granite", "Red sandstone", "Blue-grey stone", "Brownstone"], paints: ["#b9af9c/#4a5056", "#a48d6d/#5a4836", "#7a7773/#3a3d40", "#805343/#4c3c32", "#939998/#43494d", "#6a5140/#7a6040"] },
  { key: "arched", name: "Arched setback tower", after: "520 Fifth Avenue, New York, 2026", blurb: "Stone tower of arched windows that steps back to a tall arched crown", standIn: "brooklyntower",
    kind: "modern", uses: ["hotel", "office", ...HOMES], floors: [10, 25, 45, 75],
    shapes: ["Three steps", "Sheer shaft", "Cut corners"], grounds: ["Grand lobby", "Shops with awnings", "Open arcade"], streets: [1, 2],
    finishes: ["Cream stone", "Pale limestone", "Terracotta", "Honey sandstone", "Grey green stone", "Brown stone"], paints: ["#b9a78b/#4e3c2a", "#b4b1a6/#3b3d3e", "#8c6755/#38291f", "#8f7652/#372a1d", "#757a74/#2f3536", "#5b4a3f/#2d241d"] },
  { key: "franklin", name: "Brick arch apartments", after: "65 Franklin Street, New York, started 2026", blurb: "Brick block with round arches at the street, the step and the roof", standIn: "vault",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [6, 12, 24, 36],
    shapes: ["One shallow step", "Sheer block", "Cut street corner"], grounds: ["Glass lobby", "Shops with awnings", "Market hall"], streets: [1, 2],
    finishes: ["Tan brick", "Red brick", "Cream brick", "Dark brown brick", "Ochre brick", "Pale grey brick"], paints: ["#977b66/#4c433b", "#7f4433/#473d38", "#b0a38c/#5b5247", "#605851/#413d39", "#8a704e/#4d4337", "#8b8a82/#494a48"] },
  { key: "canal", name: "Fading brick lofts", after: "277 Canal Street, New York, proposed 2026", blurb: "Brick lofts that fade from red to cream under two rows of arches", standIn: "haughwout",
    kind: "modern", uses: [...HOMES, "office"], floors: [5, 10, 24, 30],
    shapes: ["Even block", "Cut corner", "Set back top"], grounds: ["Arched lobby door", "Shops with awnings", "Shops under arches"], streets: [1, 2],
    finishes: ["Red brick", "Buff brick", "Brown brick", "Grey brick", "Oxblood brick", "White brick"], paints: ["#7f4333/#c4b89f", "#8a6846/#c8bb9f", "#4b3228/#a58a6c", "#55585a/#bebab0", "#5f2f27/#a5735c", "#a99b85/#cfc6b3"] },
  { key: "speckle", name: "Speckled brick tower", after: "175 East 82nd Street, New York, due 2027", blurb: "Flecked brick tower with wide corner windows and a broad slotted crown", standIn: "sutton",
    kind: "modern", uses: HOMES, floors: [8, 18, 45, 55],
    shapes: ["Stepped crown", "Straight shaft", "Small steps"], grounds: ["Lobby with canopy", "Shops with awnings", "Two-floor shops"], streets: [1, 2],
    finishes: ["Warm brown brick", "Dark red brick", "Buff brick", "Grey brick", "Brown brick", "White brick"], paints: ["#7f604c/#b59a7c", "#6e3f33/#9b8069", "#aa9673/#c2b496", "#625d59/#9f978a", "#6b5440/#9a8670", "#c0b5a1/#cbc1ae"] },
  { key: "rounded", name: "Round-corner apartments", after: "Bronx Point, the Bronx, New York, proposed 2026", blurb: "Rose brick with round corners, tall soft arches and pale stone bands", standIn: "rivercourt",
    kind: "modern", uses: HOMES, floors: [7, 18, 40, 55],
    shapes: ["One step", "Sheer", "Round corner"], grounds: ["Lobby", "Shops", "Arched shops"], streets: [1, 2],
    finishes: ["Dusty rose brick", "Buff brick", "Grey brick", "Cream brick", "Red brick", "Umber brick"], paints: ["#8b6450/#7c4a34", "#a08867/#765638", "#83827e/#55544f", "#b6ab96/#8d7a62", "#754537/#55342a", "#5b473c/#43362f"] },
  { key: "dome", name: "Copper dome tower", after: "CitySpire, 150 West 56th Street, New York, 1987", blurb: "A slender eight-sided stone tower with bay windows and a green copper dome", standIn: "gothic",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [12, 28, 60, 72],
    shapes: ["Tall dome on a drum", "Low dome behind a parapet", "Square tower, square dome"], grounds: ["Lobby in tall arches", "Shops in arches", "Hotel front with canopy"], streets: [1, 2],
    finishes: ["Cream stone, green copper", "Tan brick, green copper", "Red brick, slate blue", "Pink granite, old gold", "White brick, bronze", "Grey granite, black"], paints: ["#c0b08f/#4d7866", "#8d7454/#48725f", "#83402d/#4b545f", "#946858/#75613d", "#c4bdac/#685038", "#737370/#34383c"] },
  { key: "sweep", name: "Sweeping base office", after: "W. R. Grace Building, 1114 Avenue of the Americas, New York, 1974", blurb: "Stone ribs that sweep up in one curve from the street to a straight shaft", standIn: "avenue",
    kind: "modern", uses: WORK, floors: [14, 24, 50, 60],
    shapes: ["Front and back sweep", "Only the front sweeps", "Gentle sweep all round"], grounds: ["Tall glass lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Travertine", "Warm sand", "Red granite", "Black granite", "Pale grey", "Green granite"], paints: ["#c5bdac/#4d3a28", "#a78159/#4d3a28", "#7e3f33/#4d3a28", "#34363a/#6d5636", "#929a9f/#37434e", "#3f5f4e/#2f3d35"] },
  { key: "pediment", name: "Split pediment tower", after: "550 Madison Avenue, New York, 1984", blurb: "Granite tower with a great arch at its foot and a notched gable on top", standIn: "postmodern",
    kind: "modern", uses: [...WORK, "hotel"], floors: [12, 24, 45, 55],
    shapes: ["Notched gable", "Gable with round window", "Flat top with arches"], grounds: ["Tall lobby", "Shops", "Open walk"], streets: [1, 2],
    finishes: ["Pink granite", "Red brown granite", "Tan stone", "Grey green granite", "Cream limestone", "Dark brown granite"], paints: ["#966e5f/#7e6156", "#6d3a2c/#5b362c", "#a38a64/#5f4c38", "#656f63/#6b8274", "#beb08e/#748a78", "#4e3a30/#43342b"] },
  { key: "cornice", name: "Slender brick tower", after: "Carnegie Hall Tower, 152 West 57th Street, New York, 1990", blurb: "Slim patterned brick tower under a wide open cornice of green metal rods", standIn: "brooklyntower",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [12, 24, 60, 75],
    shapes: ["Straight slab", "One shallow step", "Cut corners"], grounds: ["Lobby", "Shops", "Round arches"], streets: [1, 2],
    finishes: ["Amber brick", "Red brick", "Olive brown brick", "Cream brick", "Plum brick", "Tan brick, green metal"], paints: ["#8b6d44/#2f4a3d", "#84402f/#2b3f35", "#5e5a39/#2a3c30", "#c1b08c/#355846", "#673e3f/#314a3e", "#a08762/#44695c"] },
  { key: "octagon", name: "Eight-sided slab", after: "the former Pan Am Building, 200 Park Avenue, New York, 1963", blurb: "Broad folded slab in a deep stone grid, crossed by two dark floors", standIn: "exchange",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [12, 28, 50, 60],
    shapes: ["Long eight sides", "Stronger fold", "Folded front only"], grounds: ["Tall lobby", "Shops", "Open walk"], streets: [1, 2],
    finishes: ["Rose buff stone", "Cream stone", "Sand and bronze", "Red brown stone", "Blue grey, blue glass", "Dark bronze"], paints: ["#9d785a/#4e3828", "#c4b797/#4a443a", "#97744a/#5e4329", "#7a4736/#40302a", "#67717a/#3a444d", "#4b3a2a/#6a4f33"] },
  { key: "deepgrid", name: "Deep frame apartments", after: "147-27 Archer Avenue, Queens, New York, proposed 2024", blurb: "Deep cream brick grid, big round-cornered openings, dark slatted base", standIn: "waffle",
    kind: "modern", uses: HOMES, floors: [5, 10, 20, 30],
    shapes: ["Recessed middle", "One step", "Cut corner"], grounds: ["Lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Cream brick", "Red brick", "Grey brick", "Tan brick", "Brown brick", "Charcoal brick"], paints: ["#b0a48c/#45433f", "#7d4b3a/#3c3633", "#8b8a86/#3b3d3f", "#998263/#463d34", "#6d5342/#37302b", "#5b5753/#474340"] },
  { key: "townhouse", name: "New townhouses", after: "State Street Townhouses, Brooklyn, 2006", blurb: "A row of new brick houses with wide steel windows", standIn: "federal",
    kind: "modern", uses: HOMES, floors: [2, 3, 4, 6],
    shapes: ["Flat fronts", "Zinc top", "Brick bays"], grounds: ["Stoops", "Small shops", "Garage doors"], streets: [1, 2],
    finishes: ["Red and plum", "Buff and grey", "Limestone and dark", "Brownstone and cream", "White and charcoal", "Orange and slate blue"], paints: ["#854434/#5e4038", "#a68c68/#6a665f", "#b3a78e/#4c4442", "#75513f/#bdb092", "#c7c0b0/#3f4144", "#8d5139/#4e565e"] },
  { key: "ludlow", name: "Steel window hotel", after: "The Ludlow Hotel, New York, 2014", blurb: "Dark brick around very large steel windows", standIn: "kent",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [4, 6, 22, 40],
    shapes: ["Brick parapet", "Roof glasshouse", "Brick corners"], grounds: ["Lobby", "Shops", "Café front"], streets: [1, 2],
    finishes: ["Red-brown brick", "Charcoal brick", "Washed brick", "Buff brick, black steel", "Orange brick, dark steel", "Grey brick, rust steel"], paints: ["#633e32/#6d7273", "#3e3d3f/#8a7b63", "#9f9382/#656a67", "#a68c62/#393b3d", "#874d35/#3b403d", "#6c6a65/#7d4f38"] },
  { key: "manor", name: "Postwar apartments", after: "Manhattan House, East 66th Street, New York, 1951", blurb: "Solid brick slab with even stacks of balconies", standIn: "sutton",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [3, 6, 20, 30],
    shapes: ["Plain slab", "Setback top", "Terraced front"], grounds: ["Canopied lobby", "Awning shops", "Front gardens"], streets: [1, 2],
    finishes: ["Grey and white", "Red and cream", "Buff and bronze", "White brick and black", "Brown and cream", "Slate blue and white"], paints: ["#aba497/#c8c5bb", "#8a4b3a/#c6ba9d", "#ac9168/#5d4a3a", "#c6c0b1/#3a3c3f", "#5f4539/#bfb190", "#626d77/#c2bfb4"] },
  { key: "kips", name: "Concrete grid", after: "Kips Bay Towers, New York, 1963", blurb: "Deep concrete window cells on a colonnade", standIn: "waffle",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [4, 8, 22, 40],
    shapes: ["Pure grid", "Set-back top", "Solid ends"], grounds: ["Open colonnade", "Shops", "Tall lobby"], streets: [1, 2],
    finishes: ["Grey concrete", "Cream concrete", "Brown-pink concrete", "Charcoal concrete", "Dark red concrete", "Blue grey concrete"], paints: ["#a39c90/#33363a", "#c6b99e/#4b3f34", "#8e7361/#2f2b28", "#58595b/#7a5f45", "#6e4438/#2f2b28", "#676e73/#2b3238"] },
  { key: "shades", name: "Brick balcony house", after: "Butterfield House, 37 West 12th Street, New York, 1962", blurb: "Brick piers, stacks of balconies, a stone foot and cornice", standIn: "lincoln",
    kind: "modern", uses: HOMES, floors: [4, 6, 22, 40],
    shapes: ["Plain block", "Set-back top", "Corner balconies"], grounds: ["Lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Red brick and cream", "Grey brick", "Buff brick and bronze", "White brick and charcoal", "Dark brown and cream", "Charcoal and stone"], paints: ["#8a4b3a/#c4b698", "#86837d/#aba69b", "#ab9270/#5d4a3a", "#c5beae/#4b4b49", "#5a4037/#c0b291", "#45464a/#8e8b84"] },
  { key: "market", name: "Corner market", after: "Brick corner stores of Brooklyn and Queens, New York, 1920s", blurb: "Striped awnings under one long sign band, brick parapet", standIn: "strip",
    kind: "modern", uses: ["retail", "mixed", "office"], floors: [1, 1, 3, 4],
    shapes: ["Long band", "Stepped gables", "Glazed lantern"], grounds: ["Large shops", "Small shops", "Open café"], streets: [1, 1],
    finishes: ["Red brick", "Cream and green", "Brown and copper", "White tile and black", "Green tile and cream", "Grey brick and navy"], paints: ["#87483a/#bdb29c", "#b8a783/#38463e", "#5a4037/#5d5143", "#cac5b8/#26282a", "#4e5c53/#c2b799", "#787570/#26364a"] },
  { key: "meat", name: "Market row", after: "Rebuilt market houses of Gansevoort Street, New York, 2010s", blurb: "Steel canopy on rods, arched windows, one long brick wall", standIn: "strip",
    kind: "modern", uses: ["retail", "office", "mixed", "industrial"], floors: [1, 2, 5, 7],
    shapes: ["Brick block", "Glass top", "Wide corner windows"], grounds: ["Steel shopfronts", "Loading doors", "Open café"], streets: [2, 1],
    finishes: ["Red brown brick", "Whitewashed brick", "Dark brown brick", "Buff and brown brick", "Charcoal and white paint", "Orange brick and slate"], paints: ["#743d30/#a2998a", "#aba292/#7d8178", "#523c36/#6f6455", "#ab9166/#654638", "#3e4043/#c3bdae", "#8a4f37/#535c65"] },
  { key: "glassbank", name: "Glass bank", after: "510 Fifth Avenue, New York, 1954", blurb: "A clear glass box in thin metal, with bright floor edges", standIn: "veil",
    kind: "glass", uses: ["retail", "office", "mixed"], floors: [1, 2, 5, 6],
    shapes: ["Set-back top", "Thin roof", "Clock corner"], grounds: ["Banking hall", "Shops", "Open corner"], streets: [1, 2],
    finishes: ["Aluminium and white", "Bronze and travertine", "Dark steel and marble", "Black steel and red brick", "Copper and slate"], paints: ["#a6abab/#c9c7be", "#6b5238/#c4b99f", "#34383b/#bebdb7", "#26282a/#74402f", "#84583f/#565d66"] },
  { key: "flex", name: "Brick warehouse", after: "Brick warehouses of Long Island City, New York, 1930s to 1950s", blurb: "Loading docks, metal canopies and strips of steel windows", standIn: "flex",
    kind: "modern", uses: ["industrial", "office", "retail"], floors: [1, 1, 3, 5],
    shapes: ["Stepped parapet", "Skylights", "Office corner"], grounds: ["Loading docks", "Showrooms", "Office windows"], streets: [1, 2],
    finishes: ["Red brick", "Blond and brown", "Grey and black", "White brick and navy", "Dark brick and rust", "Green paint and cream"], paints: ["#8a4d3b/#454b4e", "#ae9872/#3e342b", "#8f8c86/#26282a", "#c7c1b2/#2a3a4e", "#4a403c/#7d4f36", "#4b564e/#b5ab91"] },
  { key: "pinstripe", name: "Pinstripe tower", after: "1251 Avenue of the Americas, New York, 1971", blurb: "Pale limestone stripes in front of dark glass", standIn: "fluted",
    kind: "modern", uses: ["office", "mixed", "hotel"], floors: [6, 12, 50, 90],
    shapes: ["Sheer block", "Set-back top", "Glass corners"], grounds: ["Tall lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone", "Rose granite", "Grey granite", "Black granite and bronze", "Red granite and black", "Green granite and steel"], paints: ["#b8ac95/#42362b", "#a08a7e/#3b2e29", "#aeaca6/#26282a", "#3b3c40/#6a5138", "#633e34/#26282a", "#4b544e/#8a9296"] },
  { key: "granite", name: "Granite piers", after: "CBS Building, New York, 1965", blurb: "Dark granite piers from the pavement to the sky", standIn: "exchange",
    kind: "modern", uses: ["office", "mixed", "hotel"], floors: [6, 12, 45, 90],
    shapes: ["Sheer block", "Two set-backs", "Cut corners"], grounds: ["Tall lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Black granite", "Brown granite", "Grey granite", "White marble and black", "Rose granite and bronze", "Green granite"], paints: ["#5a595b/#524231", "#5a463c/#6a5138", "#8a857c/#7c7e80", "#cac6bb/#2b2d30", "#937668/#6a5138", "#505a54/#8a8d8e"] },
  { key: "steelskin", name: "Steel panels", after: "Socony-Mobil Building, New York, 1956", blurb: "Pressed steel panels and slim ribs on a dark glass base", standIn: "avenue",
    kind: "modern", uses: ["office", "mixed", "hotel"], floors: [4, 8, 30, 60],
    shapes: ["Steel slab", "Set-back top", "Round corners"], grounds: ["Steel marquee", "Shops", "Tall glass hall"], streets: [1, 2],
    finishes: ["Brushed steel", "Champagne metal", "Dark pewter", "Dark bronze and limestone", "Black steel panels", "Green enamel"], paints: ["#a6abab/#2a3338", "#988d7b/#2b2520", "#5a5f61/#858a8b", "#4d4033/#b3a78f", "#323437/#8b9091", "#44554b/#8d9391"] },
  { key: "radius", name: "Radius glass", after: "", blurb: "Low-iron glass wraps softly rounded corners", standIn: "harbor",
    kind: "glass", uses: [...HOMES, "office", "hotel"], floors: [4, 12, 70, 80],
    shapes: ["Rounded corners", "Set-back top", "Square corners"], grounds: ["Lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Clear silver", "Blue silver", "Champagne", "Green glass", "Graphite", "Pewter"], paints: ["#7c9295/#bcc3bf", "#617888/#b5bdbd", "#7d7062/#b89e7a", "#405f59/#78958b", "#343e46/#646c72", "#50616b/#81919a"] },
  { key: "champagne", name: "Champagne piers", after: "", blurb: "Paired bronze piers frame tall windows", standIn: "exchange",
    kind: "glass", uses: [...HOMES, "office", "hotel"], floors: [4, 10, 55, 80],
    shapes: ["Straight sides", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Champagne", "Burnished bronze", "Warm gray", "Clear silver", "Black steel", "Green glass"], paints: ["#7d7062/#b6a080", "#574235/#966947", "#495056/#988b7e", "#7c9295/#bcc3bf", "#2d3235/#484d50", "#405f59/#78958b"] },
  { key: "graphite", name: "Graphite ribs", after: "", blurb: "Fluted metal piers rise to a stepped crown", standIn: "fluted",
    kind: "glass", uses: [...WORK, "hotel"], floors: [4, 16, 70, 80],
    shapes: ["Straight sides", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Graphite", "Black steel", "Burnished bronze", "Pewter", "Green glass", "Champagne"], paints: ["#343e46/#77818a", "#2d3235/#484d50", "#574235/#966947", "#50616b/#81919a", "#405f59/#78958b", "#7d7062/#b89e7a"] },
  { key: "porcelain", name: "Porcelain fins", after: "", blurb: "Tapered fins deepen in waves across the glass", standIn: "fluted",
    kind: "glass", uses: [...HOMES, "office", "hotel"], floors: [4, 12, 60, 80],
    shapes: ["Straight sides", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Porcelain", "Champagne", "Graphite", "Green glass", "Burnished bronze", "Blue silver"], paints: ["#c8c3b5/#969d9e", "#b89e7a/#8e785e", "#646c72/#3b4148", "#78958b/#435651", "#966947/#654937", "#b5bdbd/#778993"] },
  { key: "stonegrid", name: "Limestone bays", after: "", blurb: "Deep stone frames span several floors", standIn: "recessed",
    kind: "glass", uses: [...HOMES, "office", "hotel"], floors: [4, 8, 45, 80],
    shapes: ["Straight sides", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone", "Porcelain", "Warm gray", "Graphite", "Burnished bronze", "Pewter"], paints: ["#bbb29e/#535956", "#c8c3b5/#969d9e", "#988b7e/#464a4c", "#646c72/#3b4148", "#966947/#654937", "#81919a/#39444a"] },
  { key: "loggia", name: "Terrace apartments", after: "", blurb: "Deep terraces with planted ends", standIn: "terraces",
    kind: "glass", uses: [...HOMES, "hotel"], floors: [4, 8, 60, 80],
    shapes: ["Straight sides", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Travertine", "Porcelain", "Champagne", "Pewter", "Burnished bronze", "Graphite"], paints: ["#c9c3b5/#706e65", "#c8c3b5/#969d9e", "#b89e7a/#8e785e", "#81919a/#39444a", "#966947/#654937", "#646c72/#3b4148"] },
  { key: "pleats", name: "Pleated glass", after: "", blurb: "Folded bays reflect sky and street", standIn: "facet",
    kind: "glass", uses: [...WORK, "hotel"], floors: [4, 18, 75, 80],
    shapes: ["Broad folds", "Set-back top", "Narrow folds"], grounds: ["Lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Blue silver", "Clear silver", "Graphite", "Champagne", "Green glass", "Burnished bronze"], paints: ["#617888/#b5bdbd", "#7c9295/#bcc3bf", "#343e46/#646c72", "#7d7062/#b89e7a", "#405f59/#78958b", "#574235/#966947"] },
  { key: "parkglass", name: "Park Avenue glass", after: "Lever House, Park Avenue, New York, 1952", blurb: "Ribbons of blue-green glass in a fine steel grid, on slim columns", standIn: "harbor",
    kind: "glass", uses: ["office", "mixed", "hotel"], floors: [2, 3, 16, 24],
    shapes: ["Sheer block", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Open columns"], streets: [3, 2],
    finishes: ["Blue-green glass", "Clear glass and grey", "Black glass", "Bronze glass", "Deep blue glass", "White glass, black lines"], paints: ["#3f625f/#a2a8a6", "#8b8f8c/#aaaca8", "#2a2d2f/#4a4b4d", "#4b382b/#b09a78", "#2f485d/#8f979a", "#bdb9ac/#3b3e40"] },
  { key: "whiteframe", name: "White frame apartments", after: "165 Charles Street, New York, 2006", blurb: "Clear glass homes in a white metal frame, with balconies", standIn: "terraces",
    kind: "glass", uses: [...HOMES, "hotel"], floors: [3, 4, 16, 24],
    shapes: ["Sheer block", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Open columns"], streets: [1, 2],
    finishes: ["White frame", "Dark bronze frame", "Charcoal frame", "Sand frame", "Silver frame, blue glass", "Rust red frame"], paints: ["#c9c5b9/#8b9092", "#4c3e33/#ab987a", "#35383b/#6f6f6d", "#bca98a/#6d5a44", "#9aa2a4/#9d9c97", "#6a4335/#a08a70"] },
  { key: "clearglass", name: "Clear glass tower", after: "7 World Trade Center, New York, 2006", blurb: "Very clear, very flat glass over a base of steel blades", standIn: "facet",
    kind: "glass", uses: ["office", "mixed", "hotel"], floors: [8, 14, 60, 80],
    shapes: ["Sheer block", "Cut corner", "Set-back top"], grounds: ["Tall lobby", "Shops", "Open columns"], streets: [1, 2],
    finishes: ["Clear glass and steel", "Blue glass", "Graphite", "Champagne", "Green tint", "Silver"], paints: ["#8d9593/#b3b6b4", "#4a6278/#99a1a4", "#3a3c3e/#58595b", "#8d7a5d/#b5a283", "#566b60/#959c97", "#b1b3ae/#c2bcae"] },
  { key: "bottle", name: "Bottle glass lofts", after: "40 Bond Street, New York, 2007", blurb: "Loft windows in a thick frame of bottle-green glass", standIn: "haughwout",
    kind: "glass", uses: [...HOMES, "office", "hotel"], floors: [3, 4, 11, 16],
    shapes: ["Full block", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Open columns"], streets: [1, 2],
    finishes: ["Bottle green", "Smoke grey", "Frosted white", "Amber", "Deep blue", "Black"], paints: ["#3c594a/#4d4238", "#5b6164/#3a3d3f", "#a9afa7/#8b8f8d", "#6e4e33/#453529", "#334a60/#4a4f54", "#2a2d2f/#5b5c5d"] },
  { key: "greyglass", name: "Grey glass office", after: "500 Park Avenue, New York, 1960", blurb: "Large sheets of grey glass between broad aluminium bands", standIn: "avenue",
    kind: "glass", uses: ["office", "mixed", "retail"], floors: [2, 3, 12, 18],
    shapes: ["Sheer block", "Thin roof", "Set-back top"], grounds: ["Lobby", "Shops", "Open columns"], streets: [3, 2],
    finishes: ["Aluminium and grey glass", "Black bands", "Bronze bands", "White bands", "Slate blue bands", "Champagne bands"], paints: ["#a9acab/#5b6366", "#303234/#5a5b5c", "#604a38/#b19b79", "#c8c4b8/#8f9393", "#5e6c77/#49545d", "#a4906f/#7d6a4e"] },
  { key: "marbleslab", name: "Marble-end slab", after: "United Nations Secretariat, New York, 1952", blurb: "A wall of green glass held between two ends of pale marble", standIn: "harbor",
    kind: "glass", uses: ["office", "mixed", "hotel"], floors: [5, 12, 42, 60],
    shapes: ["Sheer slab", "Set-back top", "Marble frame"], grounds: ["Tall lobby", "Shops", "Open columns"], streets: [1, 2],
    finishes: ["Green glass, white marble", "Blue glass, grey marble", "Black glass and grey stone", "Bronze glass and travertine", "Smoke glass, black granite", "Clear glass and red stone"], paints: ["#4a6157/#c6c0b2", "#31485c/#bbb7ac", "#2b2d2f/#a19f98", "#46352a/#b7a27d", "#4b4e50/#3e4042", "#85857e/#94684f"] },
  { key: "fintower", name: "Vertical fin tower", after: "One Manhattan West, New York, 2019", blurb: "Blue glass, rounded corners and metal fins past the roof", standIn: "facet",
    kind: "glass", uses: ["office", "mixed", "hotel"], floors: [10, 18, 70, 90],
    shapes: ["Round corners", "Set-back top", "Cut corner"], grounds: ["Glass hall", "Shops", "Open columns"], streets: [1, 2],
    finishes: ["Blue and silver", "Silver", "Graphite", "Bronze", "Champagne", "Black glass, silver fins"], paints: ["#3f5a70/#a4aaac", "#a5aaa9/#bab9b2", "#303335/#5f6061", "#594434/#b19b79", "#8b7a5e/#b3a68c", "#1f2224/#8c8f8f"] },
  { key: "bronzeglass", name: "Bronze glass apartments", after: "Olympic Tower, Fifth Avenue, New York, 1975", blurb: "Brown glass in thin bronze lines, with small balconies", standIn: "exchange",
    kind: "glass", uses: [...HOMES, "office", "hotel"], floors: [5, 8, 42, 60],
    shapes: ["Sheer block", "Cut corner", "Set-back top"], grounds: ["Tall lobby", "Shops", "Open columns"], streets: [1, 2],
    finishes: ["Dark bronze", "Champagne", "Black glass", "Warm grey", "Smoke blue", "Copper"], paints: ["#513d2f/#b39e7c", "#8b7758/#c0ae8c", "#2f3032/#6d6d6b", "#767065/#b5ab98", "#465058/#9b9a95", "#6b3f30/#b59d7e"] },
  { key: "blueglass", name: "Blue glass apartments", after: "The Orion, West 42nd Street, New York, 2006", blurb: "Small panes of blue glass and balconies up the corners", standIn: "facet",
    kind: "glass", uses: [...HOMES, "hotel"], floors: [8, 14, 55, 70],
    shapes: ["Sheer tower", "Set-back top", "Cut corner"], grounds: ["Lobby", "Shops", "Open columns"], streets: [1, 2],
    finishes: ["Blue glass", "Clear glass and stone", "Smoke glass", "Bronze glass", "Silver and pale blue", "Soft green glass"], paints: ["#465f74/#b3b1a8", "#a2a199/#bcb5a5", "#33393e/#76767a", "#5a4535/#b19b79", "#5f7484/#c1beb4", "#4a5f56/#a8a393"] },
  { key: "stripeglass", name: "Striped glass apartments", after: "One57, West 57th Street, New York, 2014", blurb: "One smooth wall of glass with faint upright stripes", standIn: "facet",
    kind: "glass", uses: [...HOMES, "hotel"], floors: [10, 18, 70, 90],
    shapes: ["Sheer tower", "Set-back top", "Round corners"], grounds: ["Tall lobby", "Shops", "Open columns"], streets: [1, 2],
    finishes: ["Silver grey", "Smoke and black", "Champagne and bronze", "Clear and silver", "Deep blue", "Clear and graphite"], paints: ["#8a979f/#525a5f", "#41474c/#3a3d40", "#a28f6f/#75634b", "#b5b4aa/#777a76", "#2f475e/#65727b", "#a7a59a/#4a4c4e"] },
  { key: "greenglass", name: "Green glass office", after: "Corning Glass Building, 717 Fifth Avenue, New York, 1959", blurb: "A flat wall of green glass with thin aluminium lines", standIn: "harbor",
    kind: "glass", uses: [...HOMES, "office", "hotel"], floors: [4, 6, 28, 60],
    shapes: ["Sheer box", "Set-back top", "Raised end bay"], grounds: ["Marble lobby", "Shops", "Columns"], streets: [1, 2],
    finishes: ["Sea green", "Smoke black", "Slate blue", "Bronze glass", "White panels, black granite", "Oxblood panels"], paints: ["#465e55/#a2a7a5", "#4b4f50/#2c2e30", "#4f616e/#8f9698", "#4f4034/#5a4635", "#abaca7/#505255", "#6b352e/#2c2e30"] },
  { key: "bronze", name: "Bronze frame", after: "Seagram Building, New York, 1958", blurb: "Tall bronze bays between pale stone ends", standIn: "madison",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [7, 12, 70, 90],
    shapes: ["Slab and spine", "Stepped top", "Tall crown"], grounds: ["Plaza", "Shops", "Garden pavilion"], streets: [1, 2],
    finishes: ["Warm bronze", "Weathered bronze", "Pale bronze", "Aluminium and granite", "Rust steel and concrete", "White frame, dark granite"], paints: ["#86694a/#cabfab", "#7c796d/#a7a7a5", "#c0b294/#4a5f52", "#979c9c/#6b6c6e", "#694535/#b5b0a3", "#c2bdae/#4a4b4e"] },
  { key: "banded", name: "Banded granite", after: "Equitable Center, Seventh Avenue, New York, 1986", blurb: "Bands of pale stone and red granite under a great arch", standIn: "postmodern",
    kind: "modern", uses: ["office", "mixed", "hotel"], floors: [6, 10, 40, 80],
    shapes: ["Arched crown", "Set-back arch", "Full-height arch"], grounds: ["Tall arch", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone and red granite", "Buff and green granite", "Pale grey and black", "Rose granite and black", "Brown granite and cream", "Slate and white"], paints: ["#c4b8a0/#8d5a4c", "#b8a17c/#687063", "#b0aea8/#45464a", "#967b6d/#3c3a3b", "#67523f/#a4977c", "#6c757d/#a9a69c"] },
  { key: "hudson", name: "Brick office block", after: "375 Hudson Street, New York, 1987", blurb: "Warm brick, stone bands and square windows in pairs", standIn: "rivercourt",
    kind: "modern", uses: ["office", "mixed", "industrial", "hotel"], floors: [2, 4, 18, 35],
    shapes: ["Stone top", "Stepped top", "Round corner"], grounds: ["Tall windows", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Buff and cream", "Red and grey", "Grey and white", "Cream and brownstone", "Dark brick and limestone", "Slate blue and cream"], paints: ["#a97e5a/#c9bda5", "#84483a/#aca89f", "#85827c/#ccc7bb", "#c0b08c/#5b4335", "#504a47/#b0a58d", "#59626b/#b3ac97"] },
  { key: "hilton", name: "Folded window hotel", after: "New York Hilton, Avenue of the Americas, New York, 1963", blurb: "Folded glass bays in calm stacks between slim stone piers", standIn: "harbor",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [5, 10, 35, 60],
    shapes: ["Sheer slab", "Stepped top", "Stone frame"], grounds: ["Tall lobby", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone and blue", "Travertine and bronze", "White and black", "Grey granite and slate", "Red brick and cream", "Black granite and bronze"], paints: ["#c2b9a6/#8495a0", "#bda98a/#84694d", "#c6c2b8/#303437", "#74726d/#4b5154", "#8a4e3f/#a1957c", "#3c3d40/#6f5b42"] },
  { key: "steps", name: "Garden steps", after: "Via Verde, the Bronx, New York, 2012", blurb: "Brick block with small terraces climbing its upper half", standIn: "podium",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [4, 6, 14, 22],
    shapes: ["Long steps", "Full block", "Stepped ends"], grounds: ["Small shops", "Corner market", "Front stoops"], streets: [3, 1],
    finishes: ["Red and bronze", "Grey and walnut", "Buff and dark bronze", "White brick, black steel", "Dark brick and bronze", "Slate blue and oak"], paints: ["#864a3b/#4c4038", "#989186/#5d4636", "#ab9067/#3b342c", "#c5beae/#2f3234", "#4f3c36/#5b4c3b", "#4e5459/#7c6146"] },
  { key: "stone", name: "Limestone house", after: "15 Central Park West, New York, 2008", blurb: "Bay windows, loggias and a top like a hill town", standIn: "parkstone",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [7, 9, 45, 90],
    shapes: ["Stepped terraces", "Copper roof", "Turrets and bows"], grounds: ["Quiet lobby", "Shops", "Front gardens"], streets: [1, 2],
    finishes: ["Warm limestone", "Red brick", "Cool grey", "Buff brick and bronze", "Dark brick and limestone", "White brick and slate"], paints: ["#bfb092/#6c7a72", "#a05e49/#c3b292", "#9b978c/#5c6061", "#ab9067/#594839", "#5b463f/#a3977f", "#bfb9aa/#5a646d"] },
  { key: "frames", name: "Stone frames", after: "One South First, Brooklyn, 2019, drawn as a solid New York loft block", blurb: "Deep stone frames, three floors tall, on an arched base", standIn: "recessed",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [5, 6, 24, 60],
    shapes: ["Plain block", "Set-back top", "Clock corner"], grounds: ["Lobby", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Limestone", "Brownstone", "Grey granite", "Black granite and bronze", "Dark terracotta and cream", "Ochre stone and bronze"], paints: ["#b9ad96/#5a4a3b", "#7d5443/#b9ad97", "#928f8a/#55585a", "#3e3f43/#6a5138", "#4f4540/#c0b598", "#b08f62/#5a4733"] },
  { key: "arches", name: "Tall arches", after: "130 William, New York, 2022", blurb: "Great arches at the street, tall arches up to the cornice", standIn: "vault",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [3, 5, 30, 90],
    shapes: ["Solid block", "Stepped back", "Round corner"], grounds: ["Grand entrance", "Arched shops", "Covered arcade"], streets: [1, 2],
    finishes: ["Limestone", "Red brick", "Dark stone", "Buff brick and brownstone", "White terracotta and bronze", "Dark brick and cream"], paints: ["#b8ab92/#5d4a3a", "#8a4b3a/#c2b59c", "#6d6a65/#7a5f3a", "#ab9067/#7a5a46", "#c9c4b5/#50453a", "#59443c/#ab9f83"] },
  { key: "precast", name: "Deep precast", after: "Weaver Building, Washington, 1968", blurb: "Folded window boxes, lifted on sculpted legs", standIn: "waffle",
    kind: "modern", uses: [...HOMES, "office", "hotel"], floors: [3, 5, 22, 30],
    shapes: ["Raised block", "Deep crown", "Set-back front"], grounds: ["Lobby", "Shops", "Open plaza"], streets: [1, 2],
    finishes: ["Warm sand", "Cream", "Cool grey", "Charcoal concrete", "Dark red concrete", "Ochre concrete"], paints: ["#b6ab95/#716a5c", "#c4b79c/#7a7161", "#9b9c97/#60615e", "#5a5b5e/#8a6a4c", "#6b4437/#b09a7c", "#9c7e57/#c0ab86"] },
  { key: "stairs", name: "Granite stairs", after: "One Eleven Congress, Austin, 1987", blurb: "A granite stair of terraces, the whole height", standIn: "postmodern",
    kind: "modern", uses: [...WORK, "hotel", "multifamily"], floors: [6, 10, 50, 90],
    shapes: ["Two-sided stair", "Corner stair", "Gabled block"], grounds: ["Portico", "Shops", "Winter garden"], streets: [1, 2],
    finishes: ["Rose granite", "Grey granite", "Sandstone and copper", "White marble and bronze", "Black granite and brass", "Green granite"], paints: ["#a88572/#c6b19f", "#9b9a96/#4b4e50", "#b59b7d/#7d4c33", "#c7c2b4/#5a4635", "#45474a/#8a7044", "#5b665f/#7d877f"] },
  { key: "copper", name: "Copper block", after: "American Copper Buildings, New York, 2017", blurb: "A solid copper block with windows in pairs and glass ends", standIn: "sculpted",
    kind: "modern", uses: [...HOMES, "hotel", "office"], floors: [12, 16, 60, 80],
    shapes: ["Straight block", "Folded top", "Sloping roof"], grounds: ["Lobby", "Shops", "Passage"], streets: [1, 2],
    finishes: ["Brown copper", "Pale metal, green top", "Dark zinc", "Green copper", "Black steel and bronze", "Old brass"], paints: ["#7f5a46/#4c5658", "#b3a68d/#5c6e60", "#5f6366/#4c5658", "#4f5b54/#383f3a", "#3a3c3f/#6a5138", "#755f3e/#4b4038"] },
  { key: "ripple", name: "Rippled balconies", after: "Aqua, Chicago, 2009", blurb: "Balconies in long soft waves, no two floors the same", standIn: "sculpted",
    kind: "modern", uses: [...HOMES, "hotel"], floors: [12, 18, 60, 80],
    shapes: ["Broad waves", "Soft block", "Set-back top"], grounds: ["Porch", "Shops", "Garden pavilion"], streets: [1, 2],
    finishes: ["White concrete", "Warm sand", "Grey concrete", "Charcoal and timber", "Terracotta edges", "Bronze edges"], paints: ["#d1ccc0/#3a4148", "#c4b698/#7d7467", "#a9a8a3/#3a4148", "#5c5d60/#94744e", "#90563f/#b09a7c", "#6f573d/#a08c6e"] },
  { key: "rods", name: "Rod screens", after: "The New York Times Building, 2007", blurb: "Ceramic screens that float off the glass and past the roof", standIn: "screen",
    kind: "glass", uses: [...WORK, "hotel", "multifamily"], floors: [6, 8, 60, 90],
    shapes: ["Climbing gardens", "Stepping screens", "Broad terrace"], grounds: ["Lobby", "Shops", "Birch court"], streets: [1, 2],
    finishes: ["White ceramic", "Terracotta", "Stone grey ceramic", "Black ceramic", "Slate blue ceramic", "Ochre ceramic"], paints: ["#b1afa5/#b85a3a", "#9a6048/#c6beb0", "#8b877d/#c2c5ba", "#3f4144/#b08d45", "#50606c/#c2c5c6", "#b08a55/#4a4640"] },
  { key: "spiral", name: "Garden spiral", after: "The Spiral, New York, 2023", blurb: "Dark glass with planted terraces that climb round it", standIn: "terraces",
    kind: "glass", uses: [...WORK, "hotel", "multifamily"], floors: [12, 18, 65, 80],
    shapes: ["Spiral", "Cascade", "Set-back block"], grounds: ["Tall lobby", "Shops", "Garden steps"], streets: [1, 2],
    finishes: ["Pale aluminium", "Bronze", "White and charcoal", "Black steel and timber", "Limestone and bronze", "Rust steel"], paints: ["#c9c8c1/#5f8a3c", "#8d6a4a/#5f8a3c", "#d6d6cf/#4b4e50", "#3b3d40/#8a6a48", "#c3b79c/#6a5138", "#8a5138/#8e8a85"] },
  { key: "blades", name: "Glass crown", after: "One Bryant Park, New York, 2009", blurb: "A dark glass tower with a folded crown of pale glass", standIn: "facet",
    kind: "glass", uses: [...HOMES, "office", "hotel"], floors: [12, 18, 65, 80],
    shapes: ["Folded crown", "Slanted crown", "Cut corners"], grounds: ["Glass hall", "Shops", "Corner arcade"], streets: [1, 2],
    finishes: ["Silver", "Bronze", "Smoke grey", "White fins, black glass", "Black and gold", "Deep blue glass"], paints: ["#65747a/#b0b2ae", "#5a4c3f/#6e5644", "#4a5055/#8a8d8d", "#c8c5bb/#2f3336", "#78633f/#2c2e31", "#55626c/#33444f"] },
  { key: "prewar", name: "Pre-war apartments", after: "West End Avenue, New York, 1925", blurb: "Brick over a limestone base, with a deep cornice", standIn: "brick",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [4, 6, 20, 30],
    shapes: ["Full block", "Terraces under the roof", "Cut corner"], grounds: ["Lobby and canopy", "Shops", "Arched base"], streets: [1, 2],
    finishes: ["Red brick", "Buff brick", "Grey brick", "Dark brick and copper", "White brick and slate", "Orange brick and brownstone"], paints: ["#8b5442/#bdb29c", "#ad9268/#c3b8a2", "#8a867e/#b1ab9d", "#5c453e/#57776a", "#c6bfae/#565d66", "#8d5139/#6f4e3d"] },
  { key: "tenement", name: "Tenement", after: "Walk-ups of the Lower East Side, New York, 1890s", blurb: "Brick walk-ups with fire escapes and a pressed metal cornice", standIn: "italianate",
    kind: "historic", uses: [...HOMES, "retail"], floors: [3, 4, 6, 8],
    shapes: ["One front", "Pediments", "Bay windows"], grounds: ["Iron shopfronts", "Shops with awnings", "Arched stone"], streets: [3, 1],
    finishes: ["Red brick", "Buff brick", "Dark brick", "Whitewash and black", "Orange brick and cream", "Slate blue paint"], paints: ["#8c4b3b/#b7a78e", "#b0966b/#8a5d46", "#6a4035/#a69c8a", "#c3bcab/#2e3032", "#8d5139/#c0b18c", "#545d65/#c0bcb0"] },
  { key: "brown", name: "Brownstones", after: "Row houses, Park Slope, Brooklyn, 1885", blurb: "High stoops, bay fronts and carved stone, on the narrowest lots", standIn: "italianate",
    kind: "historic", uses: [...HOMES, "retail"], floors: [2, 3, 5, 7],
    shapes: ["Stoop house", "Bow front", "Walk-up"], grounds: ["High stoop", "Shop", "Front garden"], streets: [1, 2],
    finishes: ["Brownstone", "Red brick", "Limestone", "Mixed row", "Painted brick", "Charcoal and oxblood"], paints: ["#6f4c3b/#8d6a52", "#8a4f3d/#c3b597", "#b5a98f/#6d675c", "#65493b/#8d4c3a", "#c5beae/#5a646c", "#45464a/#6b342c"] },
  { key: "palazzo", name: "Palazzo office", after: "The Cunard Building, 25 Broadway, New York, 1921", blurb: "Giant arches below, columns under a deep cornice", standIn: "beaux",
    kind: "historic", uses: [...HOMES, "office", "hotel"], floors: [5, 8, 24, 50],
    shapes: ["Great cornice", "Columned tier", "End pavilions"], grounds: ["Office lobby", "Arched shops", "Open arches"], streets: [1, 2],
    finishes: ["Pale limestone", "Grey granite", "Warm buff stone", "Red brick and limestone", "Brownstone", "White marble and copper"], paints: ["#b3a68c/#bfb298", "#8b8883/#9a9791", "#ab9270/#baa584", "#86493a/#b3a68c", "#6f4c3b/#4b4032", "#c9c5b8/#505d56"] },
  { key: "whiteloft", name: "White loft building", after: "Loft buildings of lower Fifth Avenue, New York, 1905", blurb: "White terracotta, wide three-part windows and a copper cornice", standIn: "bayard",
    kind: "historic", uses: [...HOMES, "office", "hotel", "industrial"], floors: [4, 6, 16, 32],
    shapes: ["Copper cornice", "Set-back colonnade", "Round corner"], grounds: ["Iron front", "Shops", "Arches"], streets: [1, 2],
    finishes: ["White and copper", "Cream and bronze", "Grey-pink and iron", "Red brick and cream", "Slate grey and iron", "Ochre and brown"], paints: ["#c8c0ae/#578371", "#bdb097/#4b3b2e", "#a3948b/#3b3f42", "#86493a/#c2b697", "#5f6467/#9a9a96", "#a4865f/#4b3428"] },
  { key: "georgian", name: "Georgian hotel", after: "The Barclay Hotel, East 48th Street, New York, 1926", blurb: "Red brick, white stone trim and a white balustrade", standIn: "brick",
    kind: "historic", uses: [...HOMES, "hotel", "office"], floors: [3, 6, 20, 36],
    shapes: ["White balustrade", "Setback top", "Slate roof"], grounds: ["Canopy lobby", "Arched shops", "Columned porch"], streets: [1, 2],
    finishes: ["Red brick", "Rose brown brick", "Tan brick", "White brick and black", "Dark brick and limestone", "Grey brick and white"], paints: ["#8c4838/#cfc9bb", "#80594a/#bdb097", "#a98f68/#cbc1a9", "#c7c0b0/#3f4449", "#523c36/#c0b59d", "#6e6d68/#c5c2b7"] },
  { key: "castiron", name: "Cast-iron front", after: "72 to 76 Greene Street, SoHo, New York, 1873", blurb: "Rows of slim columns and tall windows between them, under a deep cornice", standIn: "haughwout",
    kind: "historic", uses: ["retail", "industrial", ...WORK], floors: [2, 4, 6, 8],
    shapes: ["Pediment", "Arched windows", "Slate mansard"], grounds: ["Showroom windows", "Shops", "Iron canopy"], streets: [1, 2],
    finishes: ["Cream paint", "Dove grey", "Brownstone paint", "Black", "Oxblood", "Tan stone"], paints: ["#bfb7a2/#4c5054", "#8f908b/#4c5054", "#6b4a3a/#7d5a46", "#3c3936/#45484a", "#74392f/#8d6a58", "#94836a/#4c5054"] },
  { key: "puck", name: "Printing house", after: "Puck Building, Lafayette Street, New York, 1886", blurb: "Brick arches that grow narrower floor by floor to a corbelled top", standIn: "brick",
    kind: "historic", uses: ["industrial", "retail", ...WORK], floors: [3, 5, 9, 12],
    shapes: ["Even block", "Corner tower", "Set-back top"], grounds: ["Arched windows", "Shops", "Loading arches"], streets: [1, 2],
    finishes: ["Red brick and brownstone", "Buff brick and terracotta", "Dark brown brick", "Orange brick and limestone", "Cream paint", "Grey brick"], paints: ["#85442f/#8c6b55", "#a48f72/#b7a98d", "#5b3b32/#6b483b", "#8c4a34/#bcb097", "#bdb29b/#98907f", "#6f6a65/#7f7a73"] },
  { key: "chelsea", name: "Victorian hotel", after: "Hotel Chelsea, West 23rd Street, New York, 1884", blurb: "Red brick with long iron balconies, gables and tall chimneys", standIn: "queenanne",
    kind: "historic", uses: ["hotel", ...HOMES], floors: [4, 6, 12, 14],
    shapes: ["Gables and chimneys", "Slate mansard", "Straight cornice"], grounds: ["Canopied lobby", "Shops", "Café awnings"], streets: [1, 2],
    finishes: ["Red brick and stone", "Brown brick", "Terracotta", "Buff brick and slate", "Grey brick and limestone", "Dark plum brick"], paints: ["#87432f/#bbae94", "#6d4a3b/#a99878", "#93553f/#74503e", "#a8957a/#6f5a45", "#7b7871/#b7b3a6", "#533a37/#9c907c"] },
  { key: "tudor", name: "Tudor apartments", after: "Prospect Tower, Tudor City, New York, 1927", blurb: "Brown brick with stone sills, gables and battlements", standIn: "gothic",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [5, 10, 28, 35],
    shapes: ["Gables and battlements", "Setbacks and pinnacles", "Slate roof"], grounds: ["Arched lobby", "Shops", "Garden court"], streets: [1, 2],
    finishes: ["Brown brick", "Red brick and limestone", "Tan brick and brownstone", "Dark brown brick", "Grey brick", "Cream brick and brownstone"], paints: ["#6f4a39/#b8ac93", "#8b4934/#c1b69e", "#a0876a/#8c755a", "#4d3936/#968e7d", "#8a8780/#c0baab", "#b7ab92/#846b57"] },
  { key: "garment", name: "Setback loft building", after: "Garment Center Capitol, Seventh Avenue, New York, 1921", blurb: "Buff brick and wide workroom windows, stepped back at the top", standIn: "bayard",
    kind: "historic", uses: ["industrial", ...WORK], floors: [6, 12, 30, 40],
    shapes: ["Wedding cake", "Sheer block", "Cut corner"], grounds: ["Showroom windows", "Shops", "Loading docks"], streets: [1, 2],
    finishes: ["Buff brick", "Red brick", "Grey brick", "Cream brick", "Dark brown brick", "Terracotta brown"], paints: ["#a69274/#c0b397", "#7e4633/#b7ad96", "#8c8880/#b4afa1", "#c0b69f/#a0998a", "#664b3d/#a99b82", "#8b5b45/#6c5545"] },
  { key: "flats", name: "Brick flats", after: "Astral Apartments, Brooklyn, 1886", blurb: "Bay windows, quoins and arches under stepped gables", standIn: "brick",
    kind: "historic", uses: HOMES, floors: [3, 4, 12, 14],
    shapes: ["Arched recesses", "Corner tower", "Set-back top"], grounds: ["Front garden", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Red brick", "Buff brick", "Plum brick", "Grey brick and limestone", "Dark brownstone", "White brick and limestone"], paints: ["#8a4b3a/#b8ab92", "#b89f73/#8a5a42", "#64423b/#bfb396", "#73716c/#b5afa0", "#5f4537/#523b30", "#c5beae/#b0a898"] },
  { key: "mansard", name: "Grand mansard", after: "The Ansonia and the Dorilton, New York, 1904", blurb: "A slate roof with dormers round a carved stone house", standIn: "beaux",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [4, 5, 19, 24],
    shapes: ["Corner turrets", "Full roof", "High pavilion"], grounds: ["Grand entrance", "Shops", "Winter garden"], streets: [1, 2],
    finishes: ["Pale limestone", "Red brick", "Buff brick", "Brownstone and copper", "Grey granite and black", "Red sandstone and slate"], paints: ["#a59b84/#565d66", "#8a4b3a/#517d6c", "#a9906b/#594a3f", "#6f4c3b/#467261", "#7b7974/#3a3e43", "#7f4437/#4a525b"] },
  { key: "bowed", name: "Ridgewood flats", after: "Mathews Model Flats, Ridgewood, Queens, 1910", blurb: "Round brick bows, stoops and a cornice that waves", standIn: "brick",
    kind: "historic", uses: HOMES, floors: [2, 3, 5, 7],
    shapes: ["Paired bows", "Stepped gables", "Round corner"], grounds: ["Stoops", "Shops", "Door hoods"], streets: [1, 2],
    finishes: ["Yellow brick", "Tan and red", "Red and buff", "Dark brick and buff", "White paint and slate", "Grey and red"], paints: ["#b29363/#8a5234", "#a4947a/#85423a", "#874a3a/#b09468", "#5a4037/#ab9067", "#c4bdac/#84817a", "#74726d/#86493a"] },
  { key: "concourse", name: "Concourse flats", after: "Art Deco apartment houses of the Grand Concourse, the Bronx, 1937", blurb: "Banded brick and steel windows that turn the corners", standIn: "brick",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [3, 5, 8, 16],
    shapes: ["Banded block", "Stepped top", "Round corner"], grounds: ["Stone doorway", "Shops", "Long canopy"], streets: [1, 2],
    finishes: ["Buff and brown", "Orange and cream", "Grey brick", "Brown and buff", "White and charcoal", "Slate blue and cream"], paints: ["#ae926a/#644937", "#94593c/#b29b7c", "#8f8a80/#5b554d", "#62463a/#a98d6a", "#c5beae/#525355", "#545d66/#aaa38d"] },
  { key: "mainst", name: "Main Street shops", after: "Brick shop rows, 1880 to 1930", blurb: "Brick fronts, slate roofs and awnings", standIn: "strip",
    kind: "historic", uses: ["retail", ...HOMES, "office"], floors: [1, 1, 3, 4],
    shapes: ["Shop row", "Corner dome", "Glass arcade"], grounds: ["Shopfronts", "Café tables", "Porch"], streets: [1, 1],
    finishes: ["Red brick", "Buff brick", "Brownstone and grey", "White and grey paint", "Green and cream paint", "Orange and dark brick"], paints: ["#a4533f/#ddd0b4", "#c9ab7c/#5a5147", "#6f4c3b/#8b8780", "#c3bcab/#5f6467", "#47584d/#bfb08b", "#8d5139/#523c36"] },
  { key: "bank", name: "Corner bank", after: "Greenwich Savings Bank, New York, 1924", blurb: "A stone temple for a street corner: giant columns, tall bronze windows and a heavy cornice", standIn: "roman",
    kind: "historic", uses: ["retail", "office", "mixed"], floors: [1, 1, 3, 4],
    shapes: ["Columned hall", "Temple front", "Domed corner"], grounds: ["Bronze doors", "Shops", "Tall arches"], streets: [1, 2],
    finishes: ["Limestone", "Grey granite", "Brown sandstone", "Red brick and marble", "Dark brick and copper", "Black granite and brass"], paints: ["#bdb298/#587a6c", "#8d8c88/#4d685f", "#7a6555/#55756a", "#86493a/#cac6ba", "#523c36/#bdb29a", "#3f4043/#8a7044"] },
  { key: "store", name: "Department store", after: "B. Altman and Company, Fifth Avenue, New York, 1906", blurb: "Two floors of show windows under a stone palace", standIn: "haughwout",
    kind: "historic", uses: ["retail", "office", "mixed", "hotel"], floors: [2, 3, 10, 16],
    shapes: ["Full block", "Clock corner", "Arched hall"], grounds: ["Show windows", "Shops with awnings", "Covered walk"], streets: [3, 1],
    finishes: ["Limestone", "Buff brick and stone", "Red brick and stone", "Grey stone and navy", "White and black", "Dark brick and sandstone"], paints: ["#b6aa93/#5f5143", "#ab9069/#3a3f3a", "#7f4a3a/#c4b89c", "#7a7873/#2a3644", "#cac5b7/#4a4c4e", "#523c36/#a98f6e"] },
  { key: "deco", name: "Stepped Art Deco", after: "Empire State Building, New York, 1931", blurb: "Stone piers that climb in steps to a crown, a lantern or a tank house", standIn: "artdeco",
    kind: "historic", uses: [...WORK, "multifamily", "hotel"], floors: [9, 12, 60, 90],
    shapes: ["Shoulders", "Wedding cake", "Full block"], grounds: ["Grand entrance", "Shops", "Arcade"], streets: [1, 2],
    finishes: ["Limestone", "Tan brick", "Grey stone and gold", "Black brick and steel", "Buff brick and brown", "White brick and charcoal"], paints: ["#beb29c/#656c70", "#9d8062/#513f31", "#8e8b84/#b1935a", "#3b3b3e/#a3a8a6", "#ab9067/#5a4033", "#c7c2b3/#6c7070"] },
  { key: "banker", name: "Stone pyramid tower", after: "Bankers Trust Building, 14 Wall Street, New York, 1912", blurb: "Granite tower with a high colonnade and a great stepped stone pyramid", standIn: "roman",
    kind: "historic", uses: WORK, floors: [12, 20, 42, 55],
    shapes: ["Sheer tower", "One step back", "Tower on a base"], grounds: ["Banking hall", "Shops", "Stone arches"], streets: [1, 2],
    finishes: ["Pale granite", "Limestone", "Grey stone", "White stone", "Buff brick", "Brownstone"], paints: ["#a7a399/#b3afa4", "#b1a68f/#c0b398", "#7d7d7b/#8b8b88", "#c3bdaf/#cac4b6", "#978568/#b9ab8c", "#665247/#a89a86"] },
  { key: "lantern", name: "Temple top tower", after: "Consolidated Edison Building, Irving Place, New York, 1928", blurb: "Limestone tower stepping up to a columned temple, colonnade or dome", standIn: "roman",
    kind: "historic", uses: [...WORK, "hotel"], floors: [12, 18, 36, 50],
    shapes: ["Temple and lantern", "Round colonnade", "Dome cupola"], grounds: ["Lobby arches", "Shops in arches", "Great arches"], streets: [1, 2],
    finishes: ["Limestone", "White stone", "Grey stone", "Buff brick", "Pale grey brick", "Red brick"], paints: ["#b4ab97/#beb5a1", "#beb8aa/#c9c3b5", "#83827e/#92918c", "#9c8b6e/#b9ab8c", "#9d9a93/#b3aea1", "#7c4d3c/#b3a68c"] },
  { key: "wallst", name: "Copper spire tower", after: "40 Wall Street, New York, 1930", blurb: "Pale brick tower with setbacks, stone gables and a steep copper roof", standIn: "fluted",
    kind: "historic", uses: WORK, floors: [18, 26, 60, 85],
    shapes: ["Copper pyramid", "Hipped copper roof", "Eight-sided crown"], grounds: ["Arched lobby", "Shops", "Banking hall"], streets: [1, 2],
    finishes: ["Buff brick and limestone", "Grey brick", "Limestone", "White brick and grey roof", "Dark grey stone", "Red brown brick"], paints: ["#a69c86/#5e8a78", "#8d8a84/#5e8a78", "#c0b7a2/#5e8a78", "#c9c3b4/#666d70", "#6c6b6c/#5e8a78", "#774f41/#5e8a78"] },
  { key: "steeple", name: "Steeple hotel", after: "The Sherry-Netherland, Fifth Avenue, New York, 1927", blurb: "Pale brick on a limestone base, stepping in to a tall copper steeple", standIn: "gothic",
    kind: "historic", uses: ["hotel", ...HOMES], floors: [14, 24, 42, 50],
    shapes: ["Eight-sided steeple", "Steep square roof", "Tall mansard"], grounds: ["Hotel lobby", "Shops", "Dining room"], streets: [1, 2],
    finishes: ["Cream brick and copper", "Grey limestone and slate", "White brick and copper", "Grey brick and slate", "Buff brick and lead", "Red brick and slate"], paints: ["#b8ab91/#5e8a78", "#aeaaa0/#5a5e5f", "#cac3b4/#5a8675", "#7e7c78/#565b5c", "#a09479/#595d59", "#7c5143/#565b5b"] },
  { key: "tankhouse", name: "Tank house apartments", after: "One Fifth Avenue, New York, 1927", blurb: "Pale brick with thin ribs, stepped terraces and a big brick tank house on top", standIn: "sutton",
    kind: "historic", uses: [...HOMES, "hotel"], floors: [10, 16, 34, 42],
    shapes: ["Eight-sided tank house", "Tiled tank house", "Long tank house"], grounds: ["Lobby", "Shops", "Private doors"], streets: [1, 2],
    finishes: ["Cream brick", "Grey brick", "White brick", "Buff brick", "Dark grey brick", "Brown brick"], paints: ["#b4a78c/#b6ae9b", "#85827b/#a39f95", "#cac4b6/#bcb6a8", "#98907c/#b1aa9b", "#63625f/#96938b", "#7a6757/#b4ae9e"] },
  { key: "bluetile", name: "Blue terracotta tower", after: "McGraw-Hill Building, 330 West 42nd Street, New York, 1931", blurb: "Blue green glazed tower with level window bands and a tall ribbed fin", standIn: "artdeco",
    kind: "historic", uses: [...WORK, "hotel"], floors: [8, 20, 40, 60],
    shapes: ["Stepped tower and fin", "Straight tower, square top", "Round corners, ribbed top"], grounds: ["Striped lobby", "Shops", "Two floor showrooms"], streets: [1, 2],
    finishes: ["Blue green tile", "Sea green tile", "Cobalt blue tile", "Cream tile", "Oxblood red tile", "Black tile"], paints: ["#355b62/#4f7b7f", "#496c5e/#658878", "#2c4263/#456084", "#b8ab8a/#c6bb9c", "#602a28/#7f433b", "#34373c/#74633f"] },
  { key: "sunpyre", name: "Colored terracotta lofts", after: "Two Park Avenue, New York, 1927", blurb: "Broad brick loft block with one bold band of stepped tile at each step", standIn: "bayard",
    kind: "historic", uses: [...HOMES, "hotel", "office"], floors: [8, 14, 32, 45],
    shapes: ["One or two steps", "Straight block", "Cut corners"], grounds: ["Bronze lobby", "Shops with awnings", "Showrooms under a canopy"], streets: [1, 2],
    finishes: ["Buff brick", "Red brick", "Tan brick", "Cream brick", "Deep brown brick", "Dark green brick"], paints: ["#a8916c/#3d6862", "#7f4030/#34554c", "#8a6b55/#48676a", "#c0b596/#4b726c", "#57392c/#3c5c59", "#3f5346/#957848"] },
  { key: "telephone", name: "Orange brick ziggurat", after: "Barclay-Vesey Building, 140 West Street, New York, 1926", blurb: "A broad mountain of orange brick, stepping up to one tower with jagged tops", standIn: "artdeco",
    kind: "historic", uses: WORK, floors: [10, 16, 40, 60],
    shapes: ["Stepped corners", "Broad terraces", "Tower on shoulders"], grounds: ["Lobby under stepped brick", "Shops in round arches", "Open arcade and side shops"], streets: [1, 2],
    finishes: ["Orange red brick", "Dark red brick", "Brown brick", "Buff brick", "Pale stone", "Plum brown brick"], paints: ["#9c5d3c/#c9a883", "#6c3a2e/#b39a80", "#6e5036/#b8a180", "#a28a65/#cdbd98", "#b2a68e/#cfc4ad", "#5f3f45/#a8958c"] },
  { key: "clocktower", name: "Clock tower office", after: "Metropolitan Life Tower, One Madison Avenue, New York, 1909", blurb: "A stone tower with a big round clock on every side under a steep roof", standIn: "roman",
    kind: "historic", uses: [...WORK, "hotel"], floors: [12, 24, 45, 55],
    shapes: ["Campanile with pyramid", "Stepped top with globe", "Hipped roof with clocks"], grounds: ["Lobby in tall arches", "Shops in arches", "Great columns"], streets: [1, 2],
    finishes: ["White marble", "Red brick and limestone", "Tan brick", "Pink granite", "Dark brown brick", "Grey granite"], paints: ["#b9b09b/#4a7262", "#87402b/#c3b799", "#a5814f/#46705e", "#946a5a/#94702f", "#5a4030/#9a5a34", "#6f706d/#3c4a4c"] },
  { key: "gothic", name: "Gothic office block", after: "Trinity Building, 111 Broadway, New York, 1905", blurb: "Slim piers, pointed arches and a carved parapet", standIn: "gothic",
    kind: "historic", uses: [...HOMES, "office", "hotel"], floors: [9, 12, 40, 60],
    shapes: ["Corner cupola", "Set-back top", "Great gable"], grounds: ["Great door", "Shops", "Covered walk"], streets: [1, 2],
    finishes: ["Limestone", "Red brick", "Grey granite", "Dark brick and copper", "Buff brick and limestone", "Black brick and gold"], paints: ["#bdb19a/#5a8775", "#8a4f3e/#bcaf94", "#8f8b84/#565d66", "#54403a/#5b8876", "#ab9067/#b8ac93", "#3b3a3c/#7b6643"] },
  { key: "lofts", name: "Warehouse lofts", after: "Empire Stores, Brooklyn, 1885", blurb: "Arched brick, iron shutters, loading doors and a hoist", standIn: "ind1",
    kind: "historic", uses: [...HOMES, "industrial", "office", "retail"], floors: [1, 2, 6, 7],
    shapes: ["Stepped gable", "Carriage arch", "Corner tower"], grounds: ["Loading dock", "Shops", "Arcade café"], streets: [1, 2],
    finishes: ["Red brick", "Brown brick", "Plum brick", "Buff brick, navy shutters", "Whitewash, black shutters", "Grey brick, oxblood shutters"], paints: ["#8a5342/#b8ab92", "#7b5f4b/#4f575c", "#69433f/#5d7f70", "#ab9067/#2f4358", "#c3bcab/#2c2f31", "#706e69/#6b332c"] },
  { key: "daylight", name: "Daylight factory", after: "Bush Terminal, Brooklyn, 1911", blurb: "A concrete frame filled with brick and huge steel windows", standIn: "ind1",
    kind: "historic", uses: [...HOMES, "industrial", "office"], floors: [1, 3, 9, 14],
    shapes: ["Plain block", "Roof lantern", "Stair tower"], grounds: ["Loading docks", "Shops", "Steel windows"], streets: [1, 2],
    finishes: ["Grey concrete, red brick", "Cream concrete, buff brick", "Whitewash and green", "Red brick, black steel", "Dark concrete and rust", "Slate blue paint"], paints: ["#b0a899/#864b3b", "#bcb099/#a3875f", "#c5bfb0/#2d3833", "#8a4d3b/#2b2d2f", "#5c5a57/#684636", "#535d65/#b5b0a1"] },
  { key: "saw", name: "Sawtooth works", after: "Ford plant, Richmond, 1931", blurb: "A daylight factory whose roof is the design", standIn: "flex",
    kind: "historic", uses: ["industrial", "retail"], floors: [1, 1, 3, 4],
    shapes: ["Sawtooth", "Barrel vaults", "Raised hall"], grounds: ["Loading dock", "Market hall", "Planted offices"], streets: [1, 2],
    finishes: ["Red brick", "Cream brick", "Graphite brick", "Whitewash and green", "Dark brick and ochre", "Grey brick and oxblood"], paints: ["#9a5743/#3b4a53", "#bda67c/#a4543c", "#767f84/#c2803a", "#c4bdac/#38483f", "#4f3d37/#8a6d38", "#72706b/#6b2f2a"] },
  { key: "liner", name: "Streamline block", after: "the Starrett-Lehigh Building, New York, 1931", blurb: "Round corners, ribbon windows and bands of brick", standIn: "streamline",
    kind: "historic", uses: [...HOMES, "hotel", "retail", "office"], floors: [1, 3, 14, 20],
    shapes: ["Straight block", "Set-back top", "Stair tower"], grounds: ["Lobby", "Shops", "Loading bays"], streets: [1, 2],
    finishes: ["Red-brown brick", "Buff and black", "Grey brick", "Dark brown and buff", "Slate blue and cream", "Charcoal and stone"], paints: ["#8a4b3a/#c9bd9f", "#b09468/#34383a", "#827e77/#bbae95", "#5a4037/#b59a70", "#505a63/#c2b99f", "#3e4043/#a5a092"] },
  { key: "ladies", name: "Wooden row houses", after: "the frame row houses of Greenpoint and Bushwick, Brooklyn, about 1895", blurb: "Painted clapboard fronts under deep bracketed cornices", standIn: "queenanne",
    kind: "historic", uses: [...HOMES, "retail"], floors: [1, 2, 4, 6],
    shapes: ["Cornice row", "Corner turret", "Slate mansard"], grounds: ["Stoops", "Shops", "Long porch"], streets: [1, 2],
    finishes: ["Muted paint", "Deep paint", "Grey paint", "White paint", "Earth paint", "Blue and green paint"], paints: ["#c0b392/#8a5246", "#6b332c/#3d5244", "#aeada6/#596166", "#c9c3b4/#2f3335", "#8f7350/#74503b", "#46525d/#4c5e52"] },
  // THE SIGNATURE TOWERS
  { ...TOWER, key: "t_spire", name: "Limestone Spire", after: "Empire State Building, New York, 1931", blurb: "Limestone piers, short steps near the top, a steel lantern and mast", standIn: "fluted",
    floors: [20, 32, 90, 100], finishes: ["Limestone and steel", "Red brick and copper", "Dark granite and bronze", "Tan brick and copper"], paints: ["#e5dfd1/#98a2ad", "#9b6758/#6f877c", "#5a5b5e/#a39166", "#b09b83/#72877e"] },
  { ...TOWER, key: "t_sunburst", name: "Steel Sunburst", after: "Chrysler Building, New York, 1930", blurb: "White brick tower under seven steel arches with rays of windows and a needle", standIn: "fluted",
    floors: [28, 50, 85, 100], finishes: ["White brick and steel", "Red brick and copper", "Black brick and gold", "Tan brick and bronze"], paints: ["#c8c2b4/#b4bbbe", "#8a4535/#547a6b", "#3d3d40/#9d8148", "#b0956a/#8a6a42"] },
  { ...TOWER, key: "t_gilt", name: "Gilded Crown", after: "American Radiator Building, New York, 1924", blurb: "Dark brick piers under a small gold crown", standIn: "brooklyntower",
    floors: [18, 28, 80, 100], finishes: ["Black brick and gold", "Cream stone and gold", "Red brown brick and copper", "Green stone and gold"], paints: ["#524d4a/#a58e61", "#dad2c2/#a58e61", "#7c554a/#7d9289", "#66736b/#a58e61"] },
  { ...TOWER, key: "t_lattice", name: "Folding Lattice", after: "Hearst Tower, New York, 2006", blurb: "A net of steel triangles over glass, on a stone base", standIn: "outrigger",
    floors: [22, 28, 80, 90], finishes: ["Pale steel, blue glass", "White steel, grey granite", "Black steel, green panels", "Bronze steel, buff stone"], paints: ["#cfd9de/#e4d8bd", "#e6e0cf/#b7b6b0", "#4c5250/#5c776b", "#b8a07e/#d5c9b3"] },
  { ...TOWER, key: "t_bronze", name: "Bronze Steps", after: "270 Park Avenue, New York, 2025", blurb: "Slim metal fins on fans of columns, stepped at the narrow ends", standIn: "outrigger",
    floors: [30, 40, 90, 100], finishes: ["Warm bronze", "Blue glass and steel", "Charcoal steel", "Green patina"], paints: ["#89725e/#52453a", "#9ba8b1/#515e6b", "#6d7072/#464a4e", "#758782/#495a59"] },
  { ...TOWER, key: "t_split", name: "Night Split", after: "Citigroup Center, New York, 1977", blurb: "A metal and glass shaft on tall columns under one steep sloping roof", standIn: "harbor",
    floors: [22, 28, 80, 90], finishes: ["Dark bronze", "Blue glass and steel", "Silver aluminum", "Green glass"], paints: ["#8b7867/#6c5d4f", "#929ea7/#85868b", "#bec5c9/#9ca3a8", "#657873/#677974"] },
  { ...TOWER, key: "t_granite", name: "Granite Steps", after: "30 Rockefeller Plaza, New York, 1933", blurb: "Close stone piers, shallow steps at the ends and a flat top", standIn: "fluted",
    floors: [22, 30, 80, 90], finishes: ["Pale limestone", "Warm buff stone", "Charcoal granite", "Red brown stone"], paints: ["#d6ceba/#8b7d63", "#b6a383/#877860", "#51545a/#847965", "#8b6e65/#8c6e63"] },
  { ...TOWER, key: "t_shards", name: "Tapering Shards", after: "One Vanderbilt, New York, 2020", blurb: "Banded glass walls that lean in to one slanted top", standIn: "prism",
    floors: [28, 40, 90, 100], finishes: ["Blue glass, cream bands", "All blue", "Deep green", "Bronze and tan"], paints: ["#6a7a86/#f5f1e5", "#647685/#7a93a9", "#58736b/#6e847a", "#83796b/#b39e86"] },
  { ...TOWER, key: "t_woven", name: "Gathered Columns", after: "One Madison and 425 Park Avenue, New York", blurb: "Ribs and bands woven over and under each other, with one set back top", standIn: "outrigger",
    floors: [30, 40, 90, 100], finishes: ["Pale limestone", "Slate blue metal", "Red terracotta", "Bronze"], paints: ["#eee6d4/#c5beaf", "#82929e/#65747e", "#a36655/#875345", "#af9a7f/#776a5b"] },
  { ...TOWER, key: "t_houses", name: "Stacked Houses", after: "56 Leonard Street, New York, 2017", blurb: "Glass homes with rows of balconies, on a stone base under a glass lantern", standIn: "kent",
    floors: [28, 35, 75, 90], finishes: ["Pale concrete, blue glass", "Tan concrete, green glass", "Bronze, blue glass", "Black metal, green glass"], paints: ["#697b87/#ede7db", "#5d7b75/#d5b787", "#697b87/#816951", "#697b75/#3f4545"] },
  { ...TOWER, key: "t_feather", name: "Feathered Terracotta", after: "111 West 57th Street, New York, 2021", blurb: "Fine terracotta ribs that step back near the top and rise to the rear", standIn: "fluted",
    floors: [45, 60, 100, 110], finishes: ["Pale terracotta and bronze", "White terracotta", "Deep bronze", "Grey green terracotta"], paints: ["#ebdec3/#716454", "#f7f5ef/#969fa2", "#7f664e/#5d4d3d", "#94a9a0/#68604d"] },
  { ...TOWER, key: "t_petals", name: "Concrete Petals", after: "The brick balcony towers of New York, 1960s", blurb: "Brick piers round curved corners, a balcony on every floor and a low copper dome", standIn: "petal", uses: [...HOMES, "hotel"],
    floors: [22, 35, 80, 90], finishes: ["Red brown brick, copper roof", "Buff brick, copper roof", "Limestone, green balconies", "White brick, gold roof"], paints: ["#87574b/#6f8d81", "#bdab87/#6f8d81", "#dbcfbd/#638d81", "#e7e1cf/#9f8d63"] },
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
  const m = typeof d?.kit === "string" ? WORD.exec(d.kit.slice(0, d.kit.length - skyPart(d.kit).length)) : null;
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
    return { ...rest, kit: kit + skyPart(d.kit) };
  }
  const out: BuildingDesign = { facade: STAND_INS[w.key], kit };
  if (!d.form || !drawsForm(w.key, d.form)) return out;
  const { form, stack, formRetained, formSkin } = d;
  return { ...out, form, ...(stack && { stack }), ...(formRetained !== undefined && { formRetained }), ...(formSkin !== undefined && { formSkin }) };
}
/** `d` without its whole design or rooftop. An older wall keeps its street front and colours. */
export function withoutWhole(d: BuildingDesign): BuildingDesign {
  const w = readWhole(d);
  if (!w) return d;
  const { kit: _k, ...rest } = d;
  if (w.key) delete rest.facade;
  const kit = w.key ? "" : skyPart(d.kit);
  return kit ? { ...rest, kit } : rest;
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
