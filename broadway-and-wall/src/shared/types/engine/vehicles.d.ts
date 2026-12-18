/**
 * WHO OWNS THE EQUITY INSIDE ONE OF YOUR DEEDS (CAPITAL_RAISING_PLAN.md §12.1a).
 *
 * `ownership.ts` answers "who owns this deed?" for the whole city. This file
 * answers the question inside the player's own deeds: of the equity in this
 * building, how much is the sponsor's and how much belongs to a vehicle — the
 * fund (`fund.ts`) or a JV partner (`jv.ts`), and later deal-by-deal
 * syndications.
 *
 * Today that question is asked by hand in about twenty files, as
 * `h.fundOwned && s.fund && !s.fund.settled` in some and bare `h.fundOwned`
 * in others, and as `h.jv` / `jvShare` / `jvConsent` elsewhere. Those agree
 * today only because a fund settles once it owns no deeds (`tickFund`) and
 * the wind-down clears the flag on buy-in. Every new kind of vehicle would
 * multiply those branches, and one missed exit path means investors silently
 * unpaid. So the six questions get one answer each, here:
 *
 *   vehicleOf      is this deed in a live vehicle, and which
 *   sponsorShare   what share of its equity is the sponsor's own
 *   consentFor     can the sponsor act alone, and if not why
 *   purseOf        which cash account takes this deed's money
 *   routeProceeds  who gets what at an exit
 *   taxShare       what share of its taxable income is the sponsor's
 *
 * MIGRATION. This module is implemented on today's flags and nothing calls it
 * yet. Call sites move to it file by file, each move proven to change nothing
 * (same seeds, same end state); only then does the data model change.
 */
import type { GameState, Holding, Syndication } from "./types";
/** The refusal a JV partner gives on a major decision. Re-exported by jv.ts. */
export declare const JV_CONSENT = "Your partner has consent on that \u2014 buy them out first.";
export type VehicleRef = {
    kind: "fund";
} | {
    kind: "syn";
    deal: Syndication;
} | {
    kind: "jv";
    share: number;
    partner: string;
} | {
    kind: "co";
    fundShare: number;
};
/** The refusal a syndicate's investors give on a change to the deal they bought. */
export declare const SYN_CONSENT = "Your investors bought this business plan \u2014 that needs their consent, and they will not give it.";
/** The live vehicle this deed sits in, or null when it is wholly the sponsor's. */
export declare function vehicleOf(s: GameState, h: Holding | undefined | null): VehicleRef | null;
/**
 * The share of this deed's equity that counts directly in the sponsor's own
 * net worth. A fund deed counts 0 here: the sponsor's interest in the vehicle
 * is read once, at the fund level, through the waterfall (`gpInterestInFund`).
 */
export declare function sponsorShare(s: GameState, h: Holding | undefined | null): number;
/**
 * The share of this deed's equity the live fund owns: 1 on a fund deed, its
 * co-invest share on a co-owned one, 0 otherwise. What the vehicle's NAV
 * carries of the deed, and what its deed-ledger settlement moves.
 */
export declare function fundShareOf(s: GameState, h: Holding | undefined | null): number;
/**
 * The share of this deed's equity a JV partner owns (0 when there is none).
 * Read directly rather than as `1 − sponsorShare`: in floating point
 * `1 − (1 − x)` is not always `x`, and the migration must change nothing.
 */
export declare function partnerShare(s: GameState, h: Holding | undefined | null): number;
/**
 * THE REPLACEMENT A 1031 MUST BUY to defer all of the gain: the owner's share
 * of the relinquished price. A JV partner's share of the sale is the
 * partner's, not the exchanger's (§1031 runs taxpayer by taxpayer). One
 * function, so the engine's target (acceptSaleOffer) and the buttons that
 * quote it give one answer.
 */
export declare function exchangeMinPrice(s: GameState, h: Holding | undefined | null, price: number): number;
/** The big decisions a vehicle can veto. */
export type ConsentAction = "debt" | "redevelop" | "assemble" | "groundLease" | "pledge" | "stake" | "exchange";
/**
 * Can the sponsor take `action` on this deed alone? Null when it can; the
 * refusal, in the words the engine already uses, when it cannot.
 */
export declare function consentFor(s: GameState, h: Holding | undefined | null, action: ConsentAction): string | null;
/**
 * Which cash account takes this deed's money. A co-owned deed's cheques run
 * through the sponsor's account, the managing owner's, and the fund's share
 * settles through the deed ledger (types.ts settleVehicleDeedFlow).
 */
export declare function purseOf(s: GameState, h: Holding | undefined | null): "sponsor" | "fund";
/**
 * Who gets what when `toOwners` reaches the equity at an exit. A fund deed's
 * proceeds go to the vehicle whole; a JV partner takes its share of the
 * owners' amount WHICHEVER ITS SIGN. A surplus is distributed pro rata; a
 * shortfall at the closing table — the sale nets less than the payoffs — is a
 * required capital contribution, called pro rata to the members' interests,
 * because the company owes the lender and a sale is the managing member's
 * call, not a consent action (consentFor). It is the rule the deed's monthly
 * cash already follows: `splitMonthCf` (jv.ts) calls the partner's share of a
 * negative month [M: a JV operating agreement calls required capital pro rata
 * to percentage interests; the engine's own monthly rule]. A shortfall used to
 * stay wholly with the sponsor — one quantity, the partner's share of the
 * deed's cash, with two answers (jv.mjs, 2026-11-28: a $972K sale netting
 * −$203K to the owners charged the partner $0K). The partner's leg never
 * enters the sponsor's account either way: only `toSponsor` moves its cash.
 */
export declare function routeProceeds(s: GameState, h: Holding | undefined | null, toOwners: number): {
    toSponsor: number;
    toVehicle: number;
    toPartner: number;
};
/**
 * The share of this deed's taxable income and gains the sponsor reports. A
 * pass-through vehicle allocates to its partners: a fund deed's to the
 * sponsor at its co-invest share (`gpCapitalShare`), a JV deed's at the
 * sponsor's own share.
 */
export declare function taxShare(s: GameState, h: Holding | undefined | null): number;
