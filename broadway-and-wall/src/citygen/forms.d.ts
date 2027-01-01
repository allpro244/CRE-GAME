// Building forms a player can choose (citygen/forms.mjs, FORMS_PLAN.md).
declare module "@/citygen/forms.mjs" {
  import type { MassingTier, Ring } from "@/citygen/massing.mjs";
  export interface PlayerForm { key: string; family: string; name: string; blurb: string; minFloors: number }
  export const PLAYER_FORMS: PlayerForm[];
  export interface FormIn { bbl: string; footprint: Ring; lotRing: Ring | null; hM: number; year: number; klass: string }
  export function schemeFootprint(lot: Ring, cov: number, centre?: [number, number]): Ring;
  export function formTiers(o: FormIn & { form: string; stack?: StackTier[] }): MassingTier[] | null;
  export interface StackTier { floors: number; insetFt: number }
  export const CUSTOM_FORM: "custom";
  export const STACK_MIN_SF: number;
  export function stepIn(ring: Ring, m: number): Ring | null;
  export function miterIn(ring: Ring, m: number): Ring | null;
  export function stackBands(hM: number, stack: StackTier[]): { z0: number; z1: number; d: number }[];
  export function applyStack(tiers: MassingTier[], hM: number, stack: StackTier[]): { tiers: MassingTier[] | null; bad: number };
  export function stackTiers(o: { footprint: Ring; hM: number; stack: StackTier[] }): MassingTier[] | null;
  export interface FloorSpan { wFt: number; dFt: number; sf: number; lo: number }
  export function floorSpans(footprint: Ring, tiers: MassingTier[] | ((z: number) => Ring[]), hM: number, floors: number): FloorSpan[];
  export function fitStack(stack: StackTier[], floors: number): StackTier[];
  export function formMetrics(footprint: Ring, tiers: MassingTier[], hM: number): { retained: number; skin: number };
  export function formsFor(o: FormIn & { floors: number; savedForm?: string }): (PlayerForm & { tiers: MassingTier[]; retained: number; skin: number })[];
}
// Plain geometry in metres (citygen/geom.mjs).
declare module "@/citygen/geom.mjs" {
  export function inRing(p: [number, number], ring: [number, number][]): boolean;
  export function distToRing(p: [number, number], ring: [number, number][]): number;
  /** Each side moved in by its own distance, the shape kept: null where that is too deep for it. */
  export function offsetEdges(ring: [number, number][], d: number | ((angle: number, i: number) => number)): [number, number][] | null;
}
