// Moved from src/engine/proforma.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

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
