// What the map hands the 3D city besides the building volumes: the town's
// ground furniture, water and crossings, and the per-lot outlines. Lifted out
// of the retired classic renderer (ThreeBuildings), which defined it first.
import type { BuildingDesign } from "@/shared/engineTypes";

/** Street furniture arrives with a baked bearing. */
export interface Oriented { p: [number, number]; r: number }

export interface CityCtx {
  trees?: [number, number][];
  /** Parallel to the curbs: per segment, half-street width and footway width (m). */
  curbMeta?: { hw: number[]; sw: number[] }[];
  sidewalks?: { ring: [number, number][]; holes: [number, number][][] }[];
  kerbs?: [number, number][][];
  zebras?: [number, number][][];
  /** Street centre lines, node to node, with the carriageway width citygen measured (m). */
  centerlines?: { pts: [number, number][]; w: number }[];
  /** The harbour's working edge, where the piers go out. */
  quays?: [number, number][][];
  /** Open ground — boulevard malls and the esplanade — where a tree or a bench may stand but no car parks. */
  opens?: [number, number][][][];   // each: outer ring, then holes
  piles?: [number, number][];
  land?: [number, number][];
  benches?: Oriented[];
  rails?: Oriented[];
  parks?: { ring: [number, number][]; holes?: [number, number][][]; flavour?: string }[] | [number, number][][];
  ponds?: [number, number][][];
  /** The shore bands (beach, rock, marsh, seawall) and the flat piers and breakwaters: where the sea stops. */
  shore?: { ring: [number, number][]; kind: string }[];
  /** Creeks, canals and mill ponds — sunk into a channel with banks. */
  streams?: { ring: [number, number][]; water: string }[];
  /** The generator's crossings: footprint, flow bearing, and the widths spanned. */
  bridges?: { ring: [number, number][]; deg: number; w: number; rw: number; cw: number }[];
  /** Streets that cross a channel: the line runs bank to bank plus an abutment each side; w is the street's width. */
  crossings?: { line: [number, number][]; w: number }[];
  paths?: [number, number][][];
  /** The parcel outlines, by BBL — a redevelopment stands on its lot, not on what was knocked down. */
  lots?: Record<string, [number, number][]>;
}

/** A building the player or a rival put up, or is putting up. */
export interface PlayerItem {
  bbl: string;
  cls: string;
  heightM: number;
  floors: number;
  construction: boolean;
  fresh?: boolean;
  cov?: number;
  year?: number;
  /** the developer's chosen look (BuildingDesign); absent means the street decides */
  design?: BuildingDesign;
  /** a trading ground floor (the scheme's mix carries retail); absent: read off cls */
  shops?: boolean;
  /**
   * a job site: the share of its schedule behind it (0 at the groundbreak, 1
   * on delivery day), with heightM then the full height it will stand. Absent:
   * heightM is the height standing, read as that share of floors x 3.55 m.
   */
  prog?: number;
  /** work has stopped on the site (the developer failed, its loan was cut off, the job stalled): the frame stands, the crane is gone */
  stopped?: boolean;
}
