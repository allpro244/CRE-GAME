import type { ParcelTable } from "@/data/types";
import type { GameState, Rival } from "./types";
import { type CapitalSource } from "./firmMind";
/**
 * THE DATE HEIRS SELLING UP GIVE THEMSELVES [D]: the time the firm's own team
 * needs to sell the book (execSellM for the last deal, DEAL_WORK_M for each
 * batch of `slots` before it, as windDown paces a fund), plus the allowance
 * a fund's investors grant for an orderly sale (FUND_EXTENSION_M [S: two
 * one-year extensions, ILPA / Preqin fund terms]). No constant of its own.
 */
export declare function heirsSellByM(s: GameState, r: Rival): number;
/** A family firm hands over to the next generation (successions): family money. */
export declare const familyFirm: (r: Rival) => boolean;
/**
 * THE SUCCESSION CASE: every principal who founded the firm's current
 * generation has gone (at RETIRE_AGE, or removed from the seats). A seat
 * filled after the generation began does not hold the case off.
 */
export declare function foundersGone(s: GameState, r: Rival): boolean;
/**
 * THE INSTITUTION THAT WOULD BUY A PLATFORM (step 10.22): the next name on the
 * list after the last platform sale (s.platformSales, round-robin), its kind
 * of money read off its name (firmMind.ts institutionSource: a pension's separate
 * account), its own place in each range founded off the firm's id and the
 * month (no RNG), and the platform's sector.
 */
export declare function institutionFor(s: GameState, r: Rival): {
    buyer: string;
    capital: CapitalSource;
    inst: Rival;
};
/**
 * GAIN FROM TRADE (step 10.22): the institution values the book deed by deed
 * at its own plans (plans.ts firmLimit: a deed its mandate has no plan for is
 * worth nothing to it), less what moving the entity costs; the founders value
 * it at what keeping it is worth to them (takeprivate.ts takePrivateQuote's
 * keep: each deed at the least the firm would sell it for on its own terms).
 * The debt is assumed and the cash comes across on both sides, so the two
 * sums compare the real estate.
 *
 * THE ENTITY TRANSFER COST: the transfer tax on the real estate, which a
 * controlling-interest transfer pays as a deed would (NY Tax Law §1401(b);
 * citygov.ts transferTaxRate) [S]; the street's 2% closing (advisers,
 * lawyers, title) and the lenders' 1% assumption fee on the paper, as a
 * raider pays (takeprivate.ts tickRivalTakeovers) [S~].
 */
export declare function gainFromTrade(s: GameState, parcels: ParcelTable, r: Rival, inst: Rival): boolean;
/**
 * WHAT THE NEXT PARTNERS COULD RAISE, over the last fund: the fund-growth
 * law (fundSize.ts, step 9.02) at a new team's first fund, P + b_1 · (r −
 * r̄), on the ten-year record they inherit against the street's [S: Chung,
 * Sensoy, Stern & Weisbach 2012; the sequence restarts with the principals,
 * design §2.1]. A firm or street with no record reads r := r̄.
 */
export declare function nextTeamWeight(s: GameState, r: Rival): number;
/**
 * THE SUCCESSION CASE, decided (see the header). Called when the last of a
 * generation's founding principals leaves; a firm already running off or
 * gone has nothing left to decide.
 */
export declare function succession(s: GameState, parcels: ParcelTable, r: Rival): void;
/**
 * The year's retirements come in January (RETIRE_AGE is reached over the
 * year just ended): each firm whose founding principals have now all gone
 * faces its succession. An event, not a cadence: a firm whose people are
 * still in their seats is not looked at again.
 */
export declare function tickCorporate(s: GameState, parcels: ParcelTable): void;
