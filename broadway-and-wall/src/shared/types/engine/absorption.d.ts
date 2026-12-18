import type { ParcelRecord } from "@/data/types";
import type { BuiltClass, Econ, Holding } from "./types";
/** The occupancy this ADDRESS can hold. The pool of tenants who will take a
 *  given corner is finite and thins with the corner: a fringe building runs
 *  out of willing names in the high 70s, a prime one in the high 90s. Both
 *  the arrival odds and the size of the requirement that walks in are gated
 *  on it — pace was always graded by location; this is what grades the
 *  DESTINATION. */
export declare function supportableOcc(econ: Econ, rec: ParcelRecord, use?: BuiltClass): number;
/**
 * WHAT STALE SPACE SIGNS AT — the other half of the "Stale space" factor in
 * `leaseFactors`, and the half that makes it a cost rather than a gift.
 *
 * A floor that has been dark for years does not let at the same number as one
 * that came free last quarter. The agent cut the ask to move it, and the tenant
 * knows exactly how long that lobby has been empty. Same two-year half-life as
 * the arrival factor, because it is the same markdown seen from the other side,
 * bottoming a quarter under market — the observed 15-30% range for space that
 * has sat three years or more once free rent and allowances are counted.
 *
 * This is where passivity is actually paid for: the building fills, and it
 * fills at a rent it keeps for the whole of a ten-year term.
 */
export declare function staleDiscount(darkMs: number | undefined): number;
/**
 * THE ASK A NEW LEASE ACTUALLY SIGNS AGAINST.
 *
 * `managedRentPsfYr` is the undamaged number — stance, lobby, landmark.
 * Letters arrive at that times `staleDiscount`, because a floor that has
 * been dark for years does not let at last year's ask. The desk, the
 * parcel card and the letting panel all have to quote this one, or a
 * hired agent scores a marked-down letter against an unmarked ask and
 * passes every prospect on a building that has been empty for years.
 */
export declare function currentAskPsfYr(rec: ParcelRecord, econ: Econ, h: Holding, use?: BuiltClass): number;
/** The package (free rent and fit-out, as a share of face over the term) the building posts: its book's, else the town's comps. */
export declare function currentPackage(econ: Econ, h: Holding, use: BuiltClass): number;
