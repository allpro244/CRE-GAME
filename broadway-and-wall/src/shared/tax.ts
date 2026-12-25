// Moved from src/engine/tax.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

// ─────────────────────────── INCOME TAX ───────────────────────────

/**
 * THE RATE THE SPONSOR PAYS, BLENDED — not a corporate rate.
 *
 * Commercial real estate is overwhelmingly held in pass-throughs, LLCs and
 * LPs, so there is no entity-level tax sitting between the building and the
 * owner and nothing here can be restructured away by changing the wrapper.
 * The income lands on the sponsor's personal return: ordinary brackets, less
 * the §199A deduction where the activity qualifies, plus state income tax and
 * the 3.8% net investment income tax on the passive share. 25% is what that
 * stack blends to for a sponsor at this scale.
 *
 * Deliberately ONE number. A full bracket model would add arithmetic without
 * adding a decision, because nothing the player can do moves a bracket — the
 * choices that actually change the bill are the ones already modelled: when to
 * sell, whether to exchange, and how much depreciation the basis allocation
 * lets you take.
 *
 * [S: Tax Foundation 2024 — the 21% federal rate plus the average state top
 * rate is a combined 25.6%; 0.25 is that, rounded.]
 */
export const INCOME_TAX_RATE = 0.25;

/**
 * §172(a), as amended by the TCJA: a post-2017 net operating loss carries
 * forward INDEFINITELY — there is no expiry to model — but it can only offset
 * 80% of the taxable income of the year it is used in. That cap is the one
 * real limit and it is worth having, because it is why a developer sitting on
 * a decade of paper losses still writes a cheque in a good year.
 */
export const NOL_SHELTER_CAP = 0.80;

/**
 * What a 1031 exchange owes if its window closes today: the deferred tax on the part of the gain not carried into a
 * replacement (engine-rs month/sale.rs exchange_tax_at_risk; test/money-warnings.mjs holds the two to one figure). For a
 * window that has already closed: the engine no longer holds it to be asked.
 */
export const swapTaxLeft = (ex: { deferredTax: number; rolledGain: number; rolled?: number }): number =>
  ex.rolledGain > 0 ? Math.round((ex.deferredTax * Math.max(0, ex.rolledGain - (ex.rolled ?? 0))) / ex.rolledGain) : 0;
