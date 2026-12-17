// Moved from src/engine/facility.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

/**
 * WHAT A RELEASE COSTS, as a multiple of the released building's allocated
 * share of the balance. 115% is the ordinary release price on a crossed pool —
 * the lender takes back more than the asset's share so that every sale
 * IMPROVES the coverage on what remains, which is the entire reason the clause
 * exists. It is also the number that makes a facility a decision rather than a
 * free upgrade: your book is no longer something you can sell one building at
 * a time without thinking about it.
 *
 * [S~: release prices run 110-125% of the allocated loan amount — CMBS
 * portfolio loans tier 105-125% (Academy Securities CMBS credit note), land
 * and construction loans 115-125%. 1.15 is the middle.]
 */
export const RELEASE_PREMIUM = 1.15;

/**
 * The smallest pool anybody will paper as a facility: two buildings. There
 * is no dollar minimum (owner, 2026-11-12): it was a flat $5M for every desk,
 * from no source, and shut every small sponsor out of pooling (ten
 * buildings, a $2.9M base, no quote).
 */
export const FACILITY_MIN_ASSETS = 2;
