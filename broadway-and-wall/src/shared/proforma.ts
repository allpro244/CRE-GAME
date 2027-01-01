// Moved from src/engine/proforma.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import { RETAIL_FLOORS_MAX } from "./value";

/**
 * AND THE LEAST: 60% of the lot (owner, Oct 2026, repeatedly). The desk let a
 * new building take 8%, and its "Tower" preset drew 32% — a shaft on an empty
 * lot that New York does not build: its towers stand on bases brought out to
 * the street (the street-wall rules of the contextual and tower-on-base
 * districts), and the tower-in-a-plaza of the 1961 bonus was retired in 1975.
 * There is no minimum by that name in the Zoning Resolution; this is the base
 * those rules produce. A slender tower is a FORM on top of such a base
 * (citygen/forms.mjs), not a narrow plate. A structure already standing
 * (a reuse, a takeover) keeps the footprint it has.
 */
export const MIN_COVERAGE = 0.6;
/** The most of its lot a new building of each use may take (engine-rs/src/land/value.rs MAX_COVERAGE), here for the drawing:
 *  the desk's own limits come from the engine (maxCoverageFor). */
export const MAX_COVERAGE: Record<import("@/shared/engineTypes").BuiltClass, number> = { office: 0.80, retail: 0.85, multifamily: 0.70, industrial: 0.85 };

/**
 * THE SAME CAP, STATED AS A SHARE, so the dial and the planner cannot hold
 * two opinions about it. Two floor plates of shops is the whole allowance, so
 * in a building of any height the shops are 2/n of it — a quarter of an eight
 * storey stack, eight per cent of a twenty-five storey one. `capRetail`
 * enforces it on the programme after the fact; the development card reads it
 * to bound the dial before the fact, because a slider that offered 95% shops
 * on a twenty-five storey stack was describing a building — 88,730 sf of
 * retail on a 4,218 sf lot, twenty-one FAR of shops — that the planner then
 * quietly rebuilt as 7,472 sf under an office tower.
 */
export function maxRetailShare(floors: number): number {
  return floors > 0 ? Math.min(1, RETAIL_FLOORS_MAX / floors) : 1;
}

/** The mixed programme's default stack (moved from engine/proforma.ts MIXED_STACK). */
const MIXED_STACK_SHARED: import("@/shared/engineTypes").UseMix = { retail: 0.15, office: 0.45, multifamily: 0.40 };
/**
 * A programme's mix (moved from engine/proforma.ts devMix and normalizeMix, no game state): one use is a mix of one;
 * "mixed" is the custom split, normalised and floored (a leg under 3% is a lobby, not a use), or the default stack.
 */
export function devMix(use: import("@/shared/engineTypes").DevUse, custom?: import("@/shared/engineTypes").UseMix): import("@/shared/engineTypes").UseMix {
  if (use !== "mixed") return { [use]: 1 };
  if (!custom) return { ...MIXED_STACK_SHARED };
  type K = keyof typeof custom;
  const keys = (Object.keys(custom) as K[]).filter((k) => (custom[k] ?? 0) >= 0.03);
  const tot = keys.reduce((a, k) => a + (custom[k] ?? 0), 0);
  if (!keys.length || tot <= 0) return { ...MIXED_STACK_SHARED };
  const out: typeof custom = {};
  for (const k of keys) out[k] = +((custom[k] ?? 0) / tot).toFixed(4);
  return out;
}
