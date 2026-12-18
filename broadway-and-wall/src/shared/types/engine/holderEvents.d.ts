/**
 * WHAT HAPPENS TO A HOLDER WHEN ITS PEOPLE DIE (competitor rebuild step 8,
 * design D8-D11).
 *
 * holderLife.ts founds each private holder's people and dates their deaths
 * (life.ts, the SSA table scaled to wealthy mortality). This file applies
 * those deaths in the month they fall, by the law the holding is in:
 *
 *   A COUPLE'S FIRST DEATH (8.08): everything passes to the survivor under
 *     the will [K: will form], so the §2056 marital deduction leaves no tax;
 *     the decedent's half steps up (§2040(b)) [K: joint form]; the unused
 *     exclusion ports to the survivor (§2010(c)(4), DSUE) [K: portability
 *     elected]. The survivor reviews the book.
 *   AN LLC MEMBER'S DEATH (8.08): the estate takes the interest as an
 *     assignee; the company does not dissolve [S: NY LLC Law §608, §701] and
 *     the member's share of the inside basis steps up [S: §743(b), with the
 *     §754 election made, K]. The surviving members review the book.
 *   THE LAST DEATH (8.10): an estate opens on its statutory clock — letters
 *     about three months on, the §6075(a) return at nine, distribution once
 *     SCPA 1802's seven months after letters have run and the return is in.
 *     Every deed's basis steps up (§1014). THE ESTATE'S BILL (8.09): New
 *     York's tax and the federal tax on the book (levyEstate), the SCPA 2307
 *     commission on what the executors collect and sell, paid from a ladder —
 *     the account, then a Graegin loan against the book, then the deeds
 *     whose sale gives up least — with §6161's extension on what waits for
 *     a sale.
 *   A DAY-ONE TRUST ENDS (8.10) at its life beneficiary's death: the marital
 *     (A) share is in her estate (§2044) and steps up; the bypass (B) share,
 *     the first decedent's exclusion over the estate then (formula clause, K),
 *     does not.
 *   DISTRIBUTION IN KIND (8.10): title vests in the heirs (a new generation
 *     on the same name). Each heir weighs keeping (its best plan on its own
 *     kind of money, plans.ts) against its share of a sale at the stepped-up
 *     basis. Keepers buy the sellers out at value — from the estate's cash,
 *     then their own borrowing against the book — or sell the deeds that cost
 *     them least to give up until the buyout is funded; with no keeper, or
 *     nothing that funds it, the book is sold (a partition, RPAPL Art. 9).
 *     The first keeper by birth order succeeds [K]. Heirs who keep a book big
 *     enough for a family office, while the street has a seat for a firm,
 *     become one: the deeds go in kind and the notes are assumed.
 *   A GENERAL PARTNER'S DEATH (8.11) dissolves the partnership [S: NY
 *     Partnership Law §62(4)]; the survivors carry on [K: continuation
 *     agreement] and owe the estate the value of the interest at the
 *     dissolution with the legal rate on it [S: §73; CPLR 5004, 9%], or the
 *     profits attributable to it, at the estate's option — it takes the
 *     larger [D]. Appreciation after the dissolution is not the estate's
 *     [S: Breidbart v Wiesenthal]. It is due at the decedent's §6075 date, or
 *     at once where the partnership's money costs less than 9%; it is met
 *     from the account and the survivors' own borrowing, else by least-cost
 *     sales ("buyout"), else by winding the partnership up ("windup"). A
 *     partnership down to one partner is that partner's.
 *
 * Nothing here reads or advances an RNG stream (test/rng-discipline.mjs
 * RNG_FREE): a death is a pure function of the seed and the holder
 * (holderLife.ts livesOf), and what follows from it is law and arithmetic.
 */
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { GameState } from "./types";
import { type Holder } from "./owners";
import { type HolderLifeState } from "./holderLife";
/** A deed's basis after a step-up: the new cost basis and the depreciation still carried on the share that did not step up. */
export interface SteppedBasis {
    m: number;
    B: number;
    Dc: number;
}
/** The holder's event record, created on first need. */
export declare function lifeState(s: GameState, id: string): HolderLifeState;
/** The deed's value at a death: the register's last appraisal (annual, streetLoans.ts readHolders), else today's. */
export declare function deedValueNow(s: GameState, rec: ParcelRecord, bbl: string): number;
/**
 * A STEP-UP ON `share` OF THE HOLDER'S BASIS IN EACH DEED (§1014(a)): that
 * share takes the deed's value at the death; the rest keeps its adjusted
 * basis, and the depreciation taken on it is still recaptured at a sale [D].
 */
export declare function stepUp(s: GameState, parcels: ParcelTable, h: Holder, book: string[], share: number): number;
export interface HolderEventListing {
    bbl: string;
    reason: "estate" | "buyout" | "windup" | "trust" | "divorce";
    distress: boolean;
}
/**
 * ONE MONTH OF DEATHS ON THE REGISTER. Returns the deeds the month's events
 * put on the market (8.10 on) and marks the holders whose book is reviewed
 * this month (`reviewM`: sim.ts refreshListings reviews their deeds whatever
 * the hold clock says). Idempotent within a month.
 */
export declare function tickHolderLives(s: GameState, parcels: ParcelTable): HolderEventListing[];
/** The deeds whose holders review their books this month on an event (a death, 8.08 on): the review runs whatever the hold clock says. */
export declare function eventReviews(s: GameState, parcels: ParcelTable): Set<string>;
