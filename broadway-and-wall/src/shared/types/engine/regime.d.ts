/**
 * THE ECONOMY YOU WALK INTO HAS A PAST.
 *
 * Every game of this once opened on exactly the same board, and the first fix
 * was a table: five "eras" of American property history, one drawn per game,
 * each a box of ranges for inflation, policy, vacancy, rents and caps. That
 * was variety without a mechanism. The opening was an ARRANGEMENT of numbers
 * — inflation drawn from one range, the policy rate from another, so the
 * bank's first meetings spent two years walking a rate it would never have
 * set back to its own rule; and a player who had seen five openings had seen
 * all of them.
 *
 * So there is no table. The national model in market.ts (`tickNation`: the
 * business cycle, the Phillips curve, unanchored expectations, a central bank
 * that misjudges full employment, supply shocks that cluster, governments that
 * lean on the bank) runs for twenty to sixty years before month one, on a
 * private generator, from a neutral long-run state. The credit window runs
 * beside it on the same equation tickEcon uses (`stepCredit`). Whatever that
 * history produced — a bank still earning back its word after an inflation, a
 * labour market two years into a deep recession, a credit window that slammed
 * shut eighteen months ago and is reopening at its usual crawl — is where the
 * player stands. Nothing about it is named or shown; the player reads it off
 * the tape like everyone else.
 *
 * TWO RULES GOVERN THIS FILE.
 *
 * 1. THE OPENING IS AN OUTPUT. Every macro number the player inherits is
 *    state the engine's own equations left behind, and every number the city
 *    opens with is positioned FROM that state — never drawn beside it.
 *
 * 2. IT IS NOT A DIFFICULTY SETTING. A history that ends in a deep recession
 *    is cheap to buy into and impossible to borrow in; one that ends at the
 *    top of a long expansion is easy money with nothing worth owning. Neither
 *    is tuned to score like the other.
 *
 * WHY THE CITY IS NOT SIMULATED TOO. The city's space market is a function of
 * the map: its stock grows only when somebody builds on a real parcel, so a
 * city run for forty years with nobody developing it runs out of space
 * (measured: office vacancy pinned at 5.4% within ten years, against the
 * 11.5% US office has averaged). So the city opens positioned on the nation's recent history —
 * vacancy on the last three years of unemployment, rents on that vacancy,
 * cap rates at the target tickEcon itself chases — and from month one the
 * full model runs both.
 */
import type { Econ, MarketPhase } from "./types";
/**
 * THE NATION'S CYCLE IN THE CITY'S VOCABULARY. Before month one there is no
 * city phase machine to consult — it reads the city's vacancy, and the city
 * has not opened — so the credit window in the pre-history reads the phase
 * the nation is in: in a recession (a deep one is a depression), recovering
 * for two years after, at the top once an expansion is past eight years with
 * the labour market tight, and otherwise expanding. Post-war US expansions
 * averaged about five years; eight is where they start being called old.
 */
export declare function nationPhase(n: NonNullable<Econ["nat"]>): MarketPhase;
/** Opening vacancy as a multiple of each class's long-run US average (OPENING_VAC), on three years' mean national unemployment (calibration in simulateHistory). */
export declare function vacMultOf(uTrail: number): number;
/** Rent against the long-run base at that vacancy multiple (the same five openings: ~0.55 of rent per unit of multiple). */
export declare function rentMultOf(vacMult: number): number;
export interface History {
    months: number;
    /** national unemployment, mean over the last 36 months */
    uTrail: number;
}
/**
 * RUN THE NATION FORWARD TO THE DAY THE PLAYER ARRIVES, and position the city
 * on it. Called from initEcon after the long-run baseline is laid down.
 *
 * Where the history STARTS is the model's own steady state: inflation at a 2%
 * target, unemployment at the natural rate of the year the town opens in
 * (opening.ts: CBO's estimate for a year of the 1990-2024 record, 4.42-5.73%),
 * policy where the rule sits there. Two slow variables are drawn because nothing in a twenty-year
 * window would move them far enough to forget a fixed start: the neutral real
 * rate's anchor (anywhere inside the 0.4-3.2% band market.ts lets it wander —
 * Laubach-Williams puts r* near 3.5% in the 1960s and 0.5% after 2010) and how
 * far the public believes the bank (0.45-0.95; credibility is earned and
 * spent by the model from there). The length of the history is drawn too, so
 * the same start does not always arrive at the same point in its own cycle.
 */
export declare function simulateHistory(econ: Econ, seed: number, longRun: Record<string, number>): History;
/**
 * THE TARGET IS NOT A CONSTANT OF NATURE.
 *
 * Called once a month from tickEcon. A credible bank's target barely moves —
 * that is what credibility IS. A bank that has lost the public drifts toward
 * whatever inflation has actually been running, which is the mechanism behind
 * every real inflation that got away: the target follows the outcome instead
 * of the outcome following the target.
 *
 * Bounded 1.2% to 6%. The floor is the modern world; the ceiling is roughly
 * where the United States actually got to before somebody decided to stop it,
 * and the engine's existing Volcker restore term is what stops it here too.
 */
export declare function driftInflTarget(econ: Econ, rnd: number): void;
/**
 * THE SHORT INDEX, from the policy rate. A money-market benchmark sits a
 * little over the policy rate — 10-25bp in calm years (SOFR/LIBOR against
 * fed funds) — and blows out when banks stop trusting each other: three-month
 * LIBOR ran 3.6 points over the funds rate in October 2008. 0.15 calm and up
 * to 0.75 more at a shut window is that range; it moves with the same
 * creditIdx the loan index's term premium reads, so the two indexes agree
 * about how frightened the market is. No noise of its own: a short benchmark
 * follows the committee, it does not trade like a ten-year.
 */
export declare function shortIndexFor(policy: number, creditIdx: number): number;
