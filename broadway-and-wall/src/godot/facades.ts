/**
 * THE FACADES THE GAME DRAWS: the Build desk's catalogue, one entry for each
 * family in Godot's pattern book (prototypes/street-block/godot/facades.gd),
 * and one colourway for each of its variants. The keys come from
 * facades.gen.ts (tools/godot-facades.mjs, checked in CI), so a facade the
 * desk offers is one Godot draws; the names, periods and heights are here.
 * A design's `facade` is the key it saves ("brick", or "brick#hood").
 */
import { GODOT_FACADE_ROWS } from "./facades.gen";

export const FACADE_GROUPS = [
  { key: "street", name: "Row house & walk-up" },
  { key: "ornament", name: "Pre-war ornament" },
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
  clapboard: ["street", "Clapboard", "timber, to 1950", 3, "Painted boards"],
  brick: ["street", "Red brick", "walk-up, 1870-1930", 14, "Common red", { hood: "Hooded lintels", seg: "Segmental arches", key: "Keystones" }],
  buff: ["street", "Buff brick", "1890-1940", 16, "Buff", { key: "Keystones" }],
  brownstone: ["street", "Brownstone", "row house, 1850-1900", 8, "Hooded", { ped: "Pedimented" }],
  georgian: ["street", "Colonial Revival", "1900-1945", 16, "Keystones, green door", { black: "Flat lintels, black door" }],
  tudor: ["street", "Tudor Revival", "1915-1935", 4, "Half-timbered"],
  stucco: ["street", "Spanish Revival", "1915-today", 6, "Stucco"],
  stone: ["ornament", "Limestone", "Beaux-Arts, 1890-1930", 40, "Keystones", { ped: "Pedimented" }],
  deco: ["ornament", "Art deco", "1925-1940", 99, "Piers"],
  decobrick: ["ornament", "Deco brick", "1925-1945", 99, "Brick piers"],
  castiron: ["ornament", "Cast iron", "1850-1890", 8, "Segmental", { arch: "Arched" }],
  gothic: ["ornament", "Victorian Gothic", "1860-1895", 8, "Pointed"],
  romanesque: ["ornament", "Romanesque", "1880-1900", 12, "Paired"],
  terracotta: ["ornament", "Glazed terra cotta", "1890-1930", 60, "Chicago windows"],
  moderne: ["ornament", "Streamline Moderne", "1933-1950", 10, "Bands"],
  industrial: ["works", "Loft / warehouse", "1880-1950", 12, "Factory brick"],
  daylight: ["works", "Daylight factory", "1905-1935", 10, "Concrete frame"],
  shed: ["works", "Metal shed", "1940-today", 3, "Corrugated"],
  modern: ["postwar", "Post-war panel", "1950-1990", 40, "Panel"],
  ribbon: ["postwar", "Ribbon windows", "International Style, 1955-1975", 99, "Bands"],
  grid: ["postwar", "Concrete grid", "1960-1980", 99, "Grid"],
  precast: ["postwar", "White precast", "1975-2000", 60, "Precast"],
  pomo: ["postwar", "Postmodern granite", "1982-1998", 80, "Granite"],
  whitebrick: ["postwar", "White brick", "1945-1970", 30, "White brick"],
  midcentury: ["postwar", "Enamel panel", "1950-1972", 12, "Blue panels", { green: "Green panels", gold: "Gold panels" }],
  brutalist: ["postwar", "Board-formed concrete", "1962-1980", 40, "Concrete"],
  glass: ["glass", "Glass curtain wall", "1960-today", 99, "Blue-grey"],
  blueglass: ["glass", "Blue glass", "1990-today", 99, "Blue"],
  greenglass: ["glass", "Emerald glass", "1985-today", 99, "Green"],
  silverglass: ["glass", "Mirror glass", "1980-today", 99, "Silver"],
  blackglass: ["glass", "Dark tower", "1958-1975", 99, "Black"],
  bronze: ["glass", "Bronze glass", "1970-1990", 99, "Bronze"],
  fins: ["glass", "Vertical fins", "2000-today", 99, "Fins"],
  diagrid: ["glass", "Diagrid", "2005-today", 99, "Diagrid"],
  pixel: ["glass", "Fritted glass", "2010-today", 99, "Frit"],
  newstone: ["new", "New limestone", "2000-today", 70, "Limestone"],
  fibercement: ["new", "Two-tone panel", "2003-today", 7, "Two-tone"],
  metalpanel: ["new", "Metal panel", "2005-today", 30, "Metal"],
  stackbrick: ["new", "Stack-bond brick", "2008-today", 14, "Stack bond"],
  rainscreen: ["new", "Terracotta rainscreen", "2010-today", 40, "Terracotta"],
  timber: ["new", "Mass timber", "2016-today", 18, "Timber"],
};

const rowOf = new Map(GODOT_FACADE_ROWS.map((r) => [r.key, r]));

export const FACADE_STYLES: FacadeStyle[] = Object.entries(BOOK).map(([key, [group, name, era, maxFloors, baseName, vs]]) => {
  const row = (k: string) => { const r = rowOf.get(k); if (!r) throw new Error(`facade ${k} is not drawn by Godot`); return r; };
  const variants = [{ key, name: baseName, ...pick(row(key)) },
    ...Object.entries(vs ?? {}).map(([v, n]) => ({ key: `${key}#${v}`, name: n, ...pick(row(`${key}#${v}`)) }))];
  return { key, group, name, era, maxFloors, variants };
});
function pick(r: { wall: string; trim: string }) { return { wall: r.wall, trim: r.trim }; }

/** The catalogue entry a saved facade belongs to ("brick#hood" is brick's). */
export const styleOf = (facade: string | undefined) => facade ? FACADE_STYLES.find((f) => f.key === facade.split("#")[0]) : undefined;
/** Whether Godot draws this exact facade key. */
export const drawn = (facade: string) => rowOf.has(facade);
