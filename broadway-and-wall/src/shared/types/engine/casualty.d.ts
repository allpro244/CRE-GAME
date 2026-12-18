/**
 * A BUILDING LOST TO FIRE OR STORM IS AN INSURED LOSS, AND IT IS REBUILT (2026-11-07).
 *
 * Owners carry replacement-cost property cover (ISO CP 00 10 with the
 * replacement-cost option; lenders require it under the mortgage clause), and
 * this engine already bills that cover as an operating cost (inputs.ts
 * opexIdx.ins). A replacement-cost policy pays the full cost to rebuild only
 * when the owner rebuilds (otherwise actual cash value), and the mortgagee,
 * named loss payee, releases the proceeds for restoration with its loan left
 * on the rebuilt building. So a loss is a reconstruction: the improvements come
 * down, the insurer funds the same building on the same lot, the owner keeps
 * the deed and the loan, and the space is off the market for the build.
 *
 * Without it a loss confiscated the owner's building and left the mortgage on
 * an empty lot: the supply-loss shocks wiped $67-142M of builder capital per
 * seed and office starts FELL after a fifth of the stock was lost (battery
 * triage, verified). Paying the claim as cash instead (an earlier cut) turned
 * flats starts backwards: owners kept the money and an empty lot.
 *
 * WHEN IT IS REBUILT. Comerio & Blecher (2010, Earthquake Spectra 26(4)),
 * from about 4,900 permit records after Loma Prieta and Northridge: a typical
 * repair took two years and a replacement almost four. So a replacement here
 * completes REPLACE_M after the loss: the building goes up on the class's own
 * build time (BUILD_MONTHS, its middle) after a wait for the adjuster, the
 * design and the permit of REPLACE_M less that build time [D] (step 7 PR 7.03:
 * the source gives the typical span, so the wait is its remainder, not a hash
 * of the deed; the earlier hash was uniform from none to twice this wait, so
 * its mean is unchanged). Lost buildings of one class lost in one month break
 * ground together; the crews (crewCapacity) and the market see them as one
 * wave, as after a real storm. The market knows of each from the day of the
 * loss (it is in the pipeline); it is a construction start, and holds a crew,
 * from its groundbreak. Business-interruption cover for the lost
 * rent is not modelled; the owner carries its loan through the rebuild. The
 * insurers' capital index (opexIdx.insCap) is a share of a national insured
 * base one town's loss does not move. The player's own buildings are not
 * handled here.
 */
import type { ParcelTable } from "@/data/types";
import type { GameState } from "./types";
export interface CasualtyClaim {
    bbl: string;
    paid: number;
    lostSf: number;
    groundM: number;
    deliverM: number;
}
export declare function casualtyLoss(s: GameState, parcels: ParcelTable, bbl: string): CasualtyClaim | null;
