import { AUTO_CAP_MAX, EXCLUSIVE_FEE, TENANT_REP_FEE, DEFAULT_BUMP_PCT } from "@/shared/leasing";
export { AUTO_CAP_MAX, EXCLUSIVE_FEE, TENANT_REP_FEE, DEFAULT_BUMP_PCT };
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { Approach, BuiltClass, Condition, Credit, GameState, Holding, Listing, LOI, Sector } from "./types";
import type { Econ, Tenant } from "./types";
import { BUYOUT_PREMIUM } from "./value";
import type { Recovery, Disclosure } from "./value";
/**
 * ONE MARKET RENT, TWO BASES (playtest M7). The lease card, the Building
 * table, the ask lever, the letter, the docket and the rent roll each read a
 * "market rent", and they read two different numbers under one word:
 * `useRentPsfYr` (EFFECTIVE: where leases sign, net of free rent and fit-out)
 * and `managedRentPsfYr` (FACE: what a letter is written at, the package
 * apart). Both are right; a screen that does not say which is wrong. Every
 * screen asks this one function and names the basis it shows.
 *
 * And an ask is compared on the same basis as the market it is set against:
 * the posted ask is a face rent, so against the effective market it is read
 * net of the package the building posts (`currentPackage`), as the ask lever
 * has always done.
 */
export type RentBasis = "effective" | "face";
export declare function marketRentFor(econ: GameState["econ"], rec: ParcelRecord, h: Holding, use: BuiltClass, basis: RentBasis): number;
/** The building's posted ask for a use, net of its package: comparable with the effective market rent. */
export declare function askNetFor(econ: GameState["econ"], rec: ParcelRecord, h: Holding, use: BuiltClass): number;
/**
 * WHAT A LEASE OF THIS CLASS IS WRITTEN ON: one basis per class, the market's
 * convention (owner, 2026-11-18): office full-service with a base-year stop
 * (the landlord pays the operating bill and the tax, the tenant their growth
 * over the year it signed), shops and sheds triple-net (the tenant pays its
 * share of both), flats gross. It was a draw per lease — office 30% NNN, 58%
 * base-year, 12% gross — and the rent did not depend on it, so an NNN tenant
 * and a gross one signed the same face for the same suite and the gross
 * landlord ate the bill for nothing.
 */
export declare function leaseBasis(cls: string): Recovery;
/**
 * A BUILDING'S EXPENSE LOAD on one use, $/sf a year: the market operating bill
 * for the use at its address, and the tax on the building's assessment, per
 * rentable foot — what a triple-net tenant is billed, and what a full-service
 * landlord pays out of the rent (the same reading as the base-year stop).
 */
export declare function expenseLoadPsf(rec: ParcelRecord, econ: GameState["econ"], cond: Condition, use: BuiltClass, assessed?: number): number;
/**
 * WHAT A TENANT PAYS TOWARD THE BUILDING'S BILLS on top of its rent, $/sf a
 * year over the term it signs, by the lease's basis: on triple-net the load
 * itself; on a base-year stop the growth over the stop, averaged over the
 * term (the mean of (1+g)^t - 1 for t in [0, T], g the expected inflation);
 * on gross nothing. A firm choosing a suite prices rent plus this — its
 * occupancy cost — so a dear tax bill makes a triple-net shop dearer to its
 * tenant, and a full-service office's rent carries the bill itself [D].
 */
export declare function tenantExpensePsfYr(basis: Recovery, loadPsf: number, termM: number, econ: GameState["econ"]): number;
/** Forget the month's names: a copy ticked in place builds the new month's (sim.ts freshMonthViews). */
export declare function forgetNamesInUse(s: GameState): void;
export declare function isCommercial(rec: ParcelRecord): boolean;
/** The commercial part of a building: the square feet with named tenants. */
export declare function commercialSf(rec: ParcelRecord): number;
/** Which uses in this building lease to named tenants. */
export declare function leasableUses(rec: ParcelRecord): BuiltClass[];
/** The smallest space anybody will take on a commercial lease here. */
export declare const COMMERCIAL_SUITE_MIN = 2000;
/**
 * THE SMALLEST SPACE THAT IS A TENANCY IN THIS BUILDING — which is not the
 * same number as the smallest space that is a tenancy in this CITY.
 *
 * `COMMERCIAL_SUITE_MIN` was doing both jobs and they are different quantities.
 * As a demise floor it is right: a tower cut into 1,400 ft suites is a market
 * stall, and that is the fault it was raised to fix. As a LETTABILITY floor it
 * condemned every building smaller than itself — a 1,634 ft office building or
 * a 1,397 ft shop at grade has no space above the floor, so the even-cut
 * helper refused to place a tenant in it, and refused for ever.
 *
 * Measured on the shipped island: 203 of 739 commercial legs — 27% of every
 * shopfront and small office in the city — could not have a tenant in any
 * generated roll, in any year. That is a permanent, invisible drag on citywide
 * occupancy, on rent, on the demand surface that counts occupied feet, and on
 * the land under all of it.
 *
 * A shop is the size of the shop. So the floor is the market norm capped by
 * what the building actually is: a whole leg is always lettable, a REMNANT of
 * a bigger leg still has to clear the norm. That is what a floor is for.
 */
export declare function minLettableSf(rec: ParcelRecord, use: BuiltClass): number;
/** The building's headline suite size — its dominant leasable use. */
export declare function suiteSf(rec: ParcelRecord): number;
/**
 * THE FLAT, in square feet: the one the households let.
 *
 * The residential leg over its count of flats — the assessor's count on a
 * standing building, the drawn count on one delivered here (value.ts
 * resolveBase) — as the household register sizes a flat (streetRolls
 * `flatUnitSf`, floored at 300 ft as the register floors it). This was the
 * leg over the 900-foot demise, rounded, while the households leased against
 * the assessor's count: two flat counts for one building, and the player's
 * "9 of 10 let" counted against neither (2026-12-11).
 */
export declare function avgUnitSf(rec: ParcelRecord): number;
/** The flats in the building: the doors the households let (`avgUnitSf`). */
export declare function flatCount(rec: ParcelRecord): number;
export declare function unitCount(rec: ParcelRecord): number;
export declare function unitsOf(rec: ParcelRecord, sf: number): number;
/** Leased / total spaces, and the sf behind each — the tenancy at a glance. */
export interface UnitRow {
    use: BuiltClass;
    total: number;
    leased: number;
    vacant: number;
    notReady: number;
    sfPer: number;
}
/** Leased / total spaces per use — a mixed building has more than one answer. */
export declare function unitStatusByUse(rec: ParcelRecord, h: Holding, month: number): UnitRow[];
export declare function unitStatus(rec: ParcelRecord, h: Holding, month: number): {
    total: number;
    leased: number;
    vacant: number;
    notReady: number;
    sfPer: number;
    byUse: UnitRow[];
};
/**
 * Size a requested bite against what is actually free. No even-cut: the
 * building is plates, and a tenant arrives with a size. A remnant under the
 * lettable floor is not space; a leftover that would strand an unlettable
 * sliver is taken with the bite.
 */
export declare function fitWantSf(rec: ParcelRecord, want: number, cap: number, use?: BuiltClass): number;
/**
 * THE FEET NO TENANCY CAN BE CUT OUT OF — a loss factor, measured rather than
 * asserted.
 *
 * A leg whose whole remaining vacancy is under `minLettableSf` cannot be let to
 * anybody. The tour gate refuses it, and it refuses for
 * ever, because nothing in the market ever gets larger. Measured on seed 4242
 * after 25 years, 3 of 14 commercial holdings sat permanently short of full for
 * exactly this reason — 1,311 sf against a 2,000 sf floor at one, 1,580 at
 * another, 1,076 at a third — and the owner had no way to know the last two per
 * cent was not a leasing problem.
 *
 * A landlord reports those feet inside the RENTABLE area and calls the building
 * fully leased: rentable minus usable is the loss factor, and it is a fact about
 * the floorplate rather than a failure of the leasing desk. So this is what the
 * surfaces subtract before they quote occupancy — see `occupancyRead`.
 *
 * Make-ready is deliberately not netted out: space that is turning comes back,
 * so a leg is only structurally short when everything it has left is under the
 * floor. Netting it would make the number flicker month to month.
 */
export declare function unlettableRemainderSf(rec: ParcelRecord, h: Holding, use?: BuiltClass): number;
/** What a building is let to, and what part of the gap nobody can ever fill. */
export interface OccRead {
    /** Feet let over feet built. The appraisal's number — see value.physicalOcc. */
    occ: number;
    /** Feet let over feet that CAN be let. The number a leasing desk can drive to 100%. */
    lettableOcc: number;
    /** Vacant feet under the smallest tenancy this building demises. */
    remainderSf: number;
    /** True when the only thing left of the gap is that remainder. */
    fullyLet: boolean;
}
/**
 * ONE ANSWER FOR THE LEASING SURFACES, and it is not the appraisal's answer
 * because it is not the appraisal's question.
 *
 * `physicalOcc` divides by the feet that were built, which is what an appraiser
 * capitalises and what a buyer is quoted. A leasing desk is asking something
 * else: of the space I can actually let, how much is let? Those differ by the
 * remainder above, and the difference is the loss factor — rentable against
 * usable — not a second opinion on one quantity. The panel that shows a
 * building 92% full and no way to move it was quoting the first number to a
 * player asking the second.
 */
export declare function occupancyRead(rec: ParcelRecord, h: Holding): OccRead;
/**
 * THE PORTFOLIO'S ONE OCCUPANCY NUMBER — occupancyRead, summed. The figure at
 * the top of the screen and the total on Leasing must be the same answer to
 * the same question, and they were not: the top bar divided rentable tenant
 * feet by GROSS building area with gross residential feet in the numerator
 * (its own haircut, uncapped — a fully-let building could never print 100%),
 * and Leasing's total divided by gross-minus-remainder while its rows quoted
 * lettable. Three answers across two screens is the fault value.ts names:
 * "a panel that computed its own haircut would be a second opinion."
 *
 * Same book as Leasing's rows: operated deeds only — coupon-only ground-leased
 * fees have no roll of yours to count. Null when nothing operated has a
 * lettable foot, so the panel can show an em dash instead of a fake zero.
 */
export declare function portfolioOccupancy(s: GameState, parcels: ParcelTable): {
    leasedSf: number;
    lettableSf: number;
    occ: number;
} | null;
/**
 * WHAT THE LEASED FEET PAY, ON AVERAGE — $/sf/yr of in-place rent over the same
 * operated deeds `portfolioOccupancy` counts: commercial tenants at their
 * contract rent, flats at the roll they hold (`resRentPsf`; at market where a
 * deed has none yet). Leased feet only, so vacancy does not dilute it — the
 * occupancy readout beside it carries that.
 */
export declare function portfolioRentPsf(s: GameState, parcels: ParcelTable): number | null;
/**
 * THE DISCOUNT HAS TO BUY SOMETHING BROKEN.
 *
 * A distressed listing hit the tape at 72-90% of appraisal and then handed the
 * buyer a rent roll at market occupancy: the discount priced the seller's
 * urgency and the asset carried no corresponding impairment. Measured with a
 * flipper bot over 30 years x 3 seeds: 272 completed flips, median entry at
 * 0.76x appraisal, exit at 1.01x, and 117% of gross flip profit was entry
 * discount alone. That is an ATM, not a strategy.
 *
 * A receiver's building is cheap because the sponsor stopped leasing it a year
 * before he stopped paying, and stopped fixing it a year before that. So a
 * distressed deed now walks into the building that earned the discount: a
 * hole in the rent roll you must lease through this market's absorption
 * (4-166 months), on plant the last owner deferred. The discount is
 * compensation for work, and the 2-5x is earned over the years the work takes.
 */
/**
 * A BUILDING HAS ONE RENT ROLL, AND YOU CAN ALWAYS SEE IT BEFORE YOU BID.
 *
 * In this business nobody offers on a building without knowing the tenancy and
 * the NOI. Not on the tape, and not off-market either — an off-market offer is
 * made subject to diligence, the roll and the operating statements arrive, and
 * if they are not what you were told you retrade or you walk. There is real
 * information asymmetry in real estate and it is about the MARKET: what is
 * coming out of the ground, who else is bidding, what the block will do in ten
 * years. It is not about the subject property's own rent roll.
 *
 * So the roll is DETERMINISTIC PER BUILDING. Same seed, same parcel, same
 * roll — whenever it is asked for, by whichever path, however many times.
 * That makes "what the preview shows" and "what the deed conveys" the same
 * object by construction rather than by two code paths agreeing to be careful.
 *
 * It also closes a real hazard. ONE shared mulberry32 stream drives the whole
 * world (market.ts:15-19), and this function used to draw from it AT THE
 * MOMENT OF PURCHASE — so the century a player got depended on which buildings
 * they happened to buy and when. Rolls now draw from a private stream keyed on
 * the parcel, restored afterwards, and cost the shared stream nothing at all.
 *
 * @param settle  Whether the deposits move cash. TRUE at a closing, where the
 *   in-place deposits come across on the settlement statement. FALSE for a
 *   PREVIEW — that building is not yours, nobody has settled anything, and
 *   crediting the player for deposits on somebody else's tenants is cash out
 *   of thin air. pnpm conserve caught exactly that: 42 months of 4,200.
 */
/**
 * STAMP A LISTING WITH THE ROLL THE DEED WILL CONVEY.
 *
 * Every path that puts a building on the market goes through here, and there
 * are eight of them: refreshListings, the courthouse, the package desk, and
 * five separate places in rivals.ts where a firm sells, is squeezed, or dies.
 * Only ONE of them used to write a roll, so a building that reached the tape
 * via a rival's distress arrived with no disclosed tenancy at all — and the
 * panel then showed a market estimate that the deed did not honour. Measured:
 * 36 of 200 purchases disagreed on NOI, and every one of them came in through
 * a path that was not refreshListings.
 *
 * Centralised so a ninth path cannot forget. Cheap to call: the roll is
 * deterministic per building and drawn from a private stream, so this costs
 * the shared world PRNG nothing.
 */
/**
 * WHAT THE DEED IS WORTH, AS THE DEED CONVEYS IT.
 *
 * The ask on every building in this town was anchored to `assetValue`, which
 * prices at MODEL occupancy and structurally cannot see a rent roll. Measured
 * over 8,750 ordinary listings across 6 seeds x 40 years, bucketed by each
 * building's OWN disclosed occupancy:
 *
 *     roll occupancy      ask / appraisal      going-in cap the buyer gets
 *     0-24% let            0.99x                     -5.4%
 *     50-74% let           0.99x                      3.5%
 *     90-100% let          0.99x                      8.2%
 *
 * The ask is FLAT to the fourth decimal across the whole range, so the entire
 * difference between an empty building and a full one arrived as the buyer's
 * yield rather than as the price. A tenth-let building asked the same ninety-
 * nine cents on the appraisal as a full one, and 20% of ordinary multifamily
 * listings were offered at a NEGATIVE going-in cap. In life a 15%-let office
 * trades as a lease-up story, often near land value, and the buyer prices the
 * years and the capital it takes to fill.
 *
 * This is the same fault as the lender's — `buyQuote` records it, "over 3,195
 * listings that estimate ran 89% occupancy against a real roll of 69%" — and
 * the desk display's, which `shared.tsx` fixed with `goingIn`/`inPlace`. Both
 * were fixed in ONE CONSUMER EACH and the thing that sets the price was never
 * touched.
 *
 * So the ask is struck with `holdingValue` on the roll the deed will actually
 * convey — the SAME function, on the SAME roll, that marks the building once
 * the player owns it. That matters beyond the ask: `refreshListings` carries a
 * long note about the money pump in the other direction (buy at the ask, mark
 * at the appraisal, richer every time). One function on one roll is what closes
 * it, rather than two opinions that have to be kept in step by hand.
 *
 * Free to call: `genRentRoll` is deterministic per parcel and runs on a private
 * stream, so asking for the roll before the listing exists returns exactly the
 * roll `stampListing` will write, and costs the shared world PRNG nothing.
 */
export declare function conveyedValue(s: GameState, rec: ParcelRecord, bbl: string, distress?: boolean, grade?: Condition): number;
export declare function withConveyedMemo<T>(s: GameState, fn: () => T): T;
/**
 * `conveyedValue` and the vessel it was struck on — the roll, the grade and
 * the index the deed will actually carry. The entity desk (takeprivate.ts)
 * needs the income and the deposits as well as the value, and reading them off
 * a second vessel would be a second opinion about the same deed.
 */
export declare function conveyedDeed(s: GameState, rec: ParcelRecord, bbl: string, distress?: boolean, grade?: Condition): {
    value: number;
    vessel: Holding;
};
/**
 * WHAT AN OWNER KNOWS OF ITS OWN BUILDING: the paper the deed would convey
 * (conveyedDeed's vessel: the street roll in it, the flats' occupancy) at the
 * grade and index it keeps it at. A seller hands this over at listing
 * (stampListing writes the same roll), so the owner reads it before it lists:
 * its keep and its read of what buyers pay are struck on the same roll the
 * buyers will read. Without it an owner valued its unlisted deed on the class
 * model (value.ts inPlace with nothing disclosed: today's occupancy at market
 * rent, no lease terms, no lease-up), measured at 0.84 of the conveyed value
 * against 1.00 for the same buildings once listed (seed 550991, months 12-36).
 * Null for dirt.
 */
export declare function ownerDisclosure(s: GameState, rec: ParcelRecord, bbl: string, grade?: Condition, condIdx?: number, 
/** the conveyed vessel, where the caller has struck it already (conveyedDeed) */
vessel?: Holding): Disclosure | null;
/**
 * A STREET OWNER'S BUILDING AS ITS BOOKS RUN IT (a firm's deed: rivals.ts
 * markAsset): the vessel the player's own deeds are run on (value.ts
 * operatingStatement), carrying the leases actually in the building — the
 * street roll's own tenants, by reference, read and never written — and the
 * flats at the occupancy the block's own roll holds, let at the flats' mark
 * (as the deed conveys them: conveyedDeed). Taxed on `assessed`. So the
 * owner collects each lease's contract rent, free rent and recoveries until
 * it ends and the space re-lets at the market, as the player does: one
 * rulebook. Null where the building keeps no street record (no roll to run:
 * the class model stands in, as before).
 */
export declare function streetVessel(s: GameState, rec: ParcelRecord, cond: Condition, condIdx: number, assessed: number): Holding | null;
export declare function stampListing(s: GameState, rec: ParcelRecord, li: Listing, grade?: Condition): Listing;
/**
 * STAMP AN OFF-MARKET CONVERSATION WITH THE ROLL THE DEED WILL CONVEY.
 *
 * The twin of `stampListing`, and it exists because an off-market deal is not
 * a blind one. You ring the owner, they take the call, and the rent roll and
 * the trailing twelve cross the table before anybody talks about price — that
 * IS diligence, and no seller who actually wants to trade refuses to send them.
 *
 * The panel used to write this roll at PREVIEW time instead, which looked
 * identical and was not: `genRentRoll` reads `s.month` for every lease start
 * and expiry and `s.econ` for the target occupancy, so previewing a building
 * in month 40 and closing it in month 43 handed over different paper against
 * a different market. That is the same fault the listing path already fixed —
 * 39 of 200 purchases differed on occupancy there and 84 on NOI — and it was
 * still live on every door the player knocked on.
 *
 * A refusal is not stamped: there is no conversation, so there is nothing
 * disclosed. Cheap to call, for the same reason `stampListing` is: the roll is
 * deterministic per building and drawn from a private stream, so it costs the
 * shared world PRNG nothing.
 */
export declare function stampApproach(s: GameState, rec: ParcelRecord, a: Approach): Approach;
/**
 * The sweep, so a path that opens a conversation cannot forget. `approachOwner`
 * and the broker's call stamp at the moment they write the record; this catches
 * the rest — rivals.ts rings the player about a corner they were beaten on, and
 * that record is written deep inside tickRivals. Same shape and same reasoning
 * as the listing sweep in sim.ts.
 */
export declare function stampApproaches(s: GameState, parcels: ParcelTable): void;
/**
 * THE LISTING COMES WITH THE DEED (2026-12-11): the seller's asking-rent book
 * (StreetRoll.ask), the age of the space it has on offer (vac / vsf) and the
 * suites still being made ready (ready), read off the street's roll that is
 * still standing at the closing, onto the buyer's holding. streetRolls.ts
 * syncStreetRolls carries the player's to the street the same way on a sale.
 * The space has been on the market as long as it has, and is as ready as it
 * is, whoever owns it. Before, a purchase restarted the dark clock and opened
 * the book at the street's asking, and a sale opened the buyer's book at the
 * comps with every suite in make-ready showable at once: measured, a player's
 * office 62% let was 100% let the month after its sale.
 */
export declare function takeStreetListing(s: GameState, rec: ParcelRecord, holding: Holding): void;
export declare function genRentRoll(s: GameState, rec: ParcelRecord, holding: Holding, distressed?: boolean, settle?: boolean): void;
/**
 * A STREET LEASE SIGNED (streetRolls.ts): a named firm takes `sf` of `use` in
 * a building the player does not own, at `rentMult` x the building's market
 * rent, for `termM` months with `freeM` free. The lease is written the way
 * the player's are — recovery, expense stop, deposit — so a buyer who later
 * inherits it reads the same paper.
 */
export declare function streetLease(s: GameState, rec: ParcelRecord, cond: Condition, condIdx: number, use: BuiltClass, sf: number, firm: Pick<Tenant, "name" | "sector" | "credit"> & Partial<Tenant>, rentMult: number, termM: number, freeM: number): Tenant;
export declare function vacantSf(rec: ParcelRecord, h: Holding): number;
/**
 * Vacant square feet in one component of a building. Space a departing tenant
 * left is NOT available until it has been turned — letting it twice was how a
 * building came to have more square feet under lease than it had floors.
 */
export declare function useVacantSf(rec: ParcelRecord, h: Holding, use: BuiltClass, month?: number): number;
export declare function notReadySf(h: Holding, month: number, use?: BuiltClass): number;
export declare const MAKE_READY_PSF = 3.9;
/**
 * The anchor who signed before there was a building. They took delivery risk
 * and they priced it — `discount` is what that cost you, and it is locked in
 * for the term they signed.
 */
/** Place a construction pre-let onto the rent roll. Returns false when the
 *  space will not demise — callers must not treat silence as success. */
export declare function genAnchorTenant(s: GameState, rec: ParcelRecord, h: Holding, sfWanted: number, discount?: number, forUse?: BuiltClass): boolean;
export declare function walt(h: Holding, q: number): number;
/**
 * TENANT IMPROVEMENT, IN DOLLARS PER SQUARE FOOT PER YEAR OF TERM.
 *
 * This was a flat total-dollar band, and the level it produced was broadly
 * right — office asks averaged $37.50/sf against a real US range of $25-90.
 * The SHAPE was backwards. A fit-out is amortised across the lease, so a
 * three-year tenant gets paint and carpet and a twelve-year one gets a real
 * build-out; handing both the same total meant the short deal cost 10.5% of
 * its own lease value and the long one 5.3%. The landlord was paying most for
 * the tenants who were worth least.
 *
 * Per year of term, the arithmetic comes out at roughly 6-7% of lease value
 * across every term length, which is what a leasing agent would recognise.
 */
export declare const TI_ASK: Record<string, [number, number]>;
/**
 * NO MORE FIT-OUT THAN THE RENT CAN PAY BACK.
 *
 * TI_ASK is dollars × the cost index, whatever the space lets for, and its
 * own claim — "roughly 6-7% of lease value" — only holds near the rents it
 * was measured on (RENT_BASE: office $35.50, where the band's top is 17% of a
 * year's rent per year of term). On a $5-7 floor the same dollars are 40-80%
 * of the rent a year, and by late game the cost index carries them further
 * still: measured (tools/mdga/ti-vs-rent.mjs) the cheapest tenth of offices
 * asked 37% of their rent per year of term at month 12 and 76% at month 600 —
 * a ten-year lease asking seven years of rent in fit-out, and every one of
 * the worst auto-lease deals in tools/mdga/auto-lease-audit.mjs was one.
 *
 * No landlord funds that, and no tenant on a cheap floor expects it: an
 * allowance is paid back out of the rent, and a cheap floor gets a cheaper
 * fit-out. So the band is capped at the same band read as a share of the
 * space's own face rent — TI_ASK over RENT_BASE, office 7-17%, retail and
 * industrial 4-11% a year — and is otherwise exactly what it was. A cap, not
 * a re-pricing: it binds only where dollars outrun the rent, never raises an
 * ask, and leaves every space at or above the base rents untouched. The
 * development reserve, the appraisal's fill cost and build-to-suit keep their
 * dollar figures; on the spaces the cap binds they now reserve more than the
 * letters ask, which errs on the safe side.
 */
export declare function tiBandPsfYr(s: GameState, rec: ParcelRecord, h: Holding, use: string): [number, number];
/**
 * FIRST-GENERATION SPACE COSTS MORE TO FIT OUT THAN SECOND.
 *
 * TI_ASK is a SECOND-generation allowance: the space a tenant tours has a
 * ceiling grid, lights, a restroom core and somebody's old partitions standing
 * in it, and most of what an allowance pays for is reworking that. Almost
 * every vacant foot in a standing building is that kind of space, which is
 * why the band was right for the book it was measured on. A building you have
 * just delivered is not: its floors are a cold dark shell, and a tenant cannot
 * occupy a shell at any rent. Broker surveys put a first-generation office
 * allowance at roughly 1.6-2x the second-generation one in the same market
 * (CBRE / Cushman TI benchmarks: shell $60-100, second-gen $30-60), shell
 * retail further apart still. 1.7 is the middle of that, and it is the same
 * multiple `planDevelopment` already reserves ($35/sf office first-gen
 * against a ~$20/sf second-gen tour at an ordinary term).
 */
export declare const FIRST_GEN_TI_MULT = 1.7;
/**
 * HOW MUCH OF A RENEWAL'S ALLOWANCE THE TENANT CAN ASK FOR, from how old their
 * fit-out is. A sitting tenant does not need a build-out — they are already in
 * one — so a renewal allowance is a REFRESH: paint, carpet, some
 * reconfiguration, and the older the space the more of it. Market practice is
 * a quarter or less of a new deal's allowance for a fit-out a few years old,
 * rising to about half once it is a decade old and the space is as tired as
 * anything on the market. Measured before this: renewals asked a flat $2-9/sf
 * whatever the term and whatever the age of the space, so a ten-year renewal
 * of a fifteen-year-old fit-out asked for the same as a three-year renewal of
 * last year's — 0.11 months of rent per year of term, a fifth of the market.
 */
export declare function renewalRefreshShare(fitAgeYrs: number): number;
/**
 * HOW MUCH OF THE VACANT SPACE IN ONE USE IS STILL SHELL — never fitted out
 * since the building was delivered. Read as a share of what is vacant in that
 * leg, because the tour is shown the leg, not a particular foot of it.
 */
export declare function shellShare(rec: ParcelRecord, h: Holding, use: string, q: number): number;
/**
 * HOW HARD A TENANT CAN PUSH, from the state of the market they are in.
 *
 * Concessions used to key off the phase LABEL alone — 0.7 in an expansion,
 * 1.85 in a recession — which meant a class sitting at four per cent vacancy
 * in the middle of a boom still asked for half a year of free rent, because
 * the label said "expansion" and the label knew nothing about that class.
 *
 * Free rent and fit-out are the first things to move when a market turns and
 * they move long before face rents do, so they belong on the package the
 * tenant's OWN class is signing at. Where the comps sign with no package, a
 * tenant takes what is offered and is glad of it; where they sign at the full
 * depth, the landlord is buying the deal.
 *
 * Returns a multiplier on the asking concession: 0.22 where the comps signed
 * no package, 2.1 at the package's full depth.
 */
export declare function concessionPressure(e: GameState["econ"], use: string): number;
/**
 * HOW FAR THE FIT-OUT MONEY MOVES WITH THE MARKET, which is not as far as
 * free rent does.
 *
 * Free rent doubles in a glut because it costs the landlord nothing today. A
 * fit-out is a construction cost, and the contractor has not heard about the
 * vacancy rate. What actually moves is how much of it the landlord funds
 * rather than the tenant — a much flatter curve. 2.10 becomes 1.55, 0.22
 * becomes 0.40, and 1.00 stays 1.00.
 */
export declare function tiPressure(concession: number): number;
/** The odds a tenant renews as things stand today, and what decides it. */
export interface RenewalRead {
    p: number;
    why: string[];
}
/**
 * The comparison the tenant will make at its lease's end, read in expectation (engine-rs month/streetmonth.rs
 * `renewal_for_player`, `stay_odds`): its space at your asking rent less your package, against every street building its
 * broker could show it, net of the move. How you run the building is in what the space is worth to it, at what the
 * service costs to give; its condition is in the rent and the score of the space. Draws nothing: a valuation calls this
 * (`rolloverReserve`), and a read that rolls a die moves the world it reads.
 */
export declare function renewalIntent(s: GameState, rec: ParcelRecord, h: Holding, t: Tenant, parcels: ParcelTable): RenewalRead;
export declare function tickLeasing(s: GameState, parcels: ParcelTable): void;
/**
 * Months this space can expect to wait for its next letter. The market's
 * clock for space of this quality is the prior — the empty feet let once per
 * `market` months — and the building's own record is added to it: the months it has
 * sat dark and the letters that came in them, each as the share of the empty
 * feet it would take (the desk's log keeps a year, so
 * a longer spell's count is read at the year's rate). The estimate is the
 * gamma-Poisson posterior mean of the wait, (market + dark) / (1 + seen) [S:
 * the conjugate Poisson-rate update, e.g. Gelman et al., Bayesian Data
 * Analysis 3rd ed., s. 2.6]: fresh, it is the market's clock; dark with no
 * letters, it grows month by month; busy, it shrinks.
 */
export declare function autoWaitMonths(s: GameState, rec: ParcelRecord, h: Holding, use: BuiltClass): number;
export interface AutoAccept {
    /** the owner's ask, face $/sf/yr, and its net effective with the street's package */
    askPsf: number;
    askNE: number;
    /** the lowest net effective the desk signs today, and the face rent that is at the street's package */
    acceptNE: number;
    acceptPsf: number;
    waitM: number;
    ratePct: number;
    carryPsf: number;
}
/** THE RULE, for a letter (or a standard letter for the space): what the desk takes today and why. */
export declare function autoAccept(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI, ratePctFor?: number): AutoAccept;
/** What auto-lease takes on this building's first leasable use today, for the panels. */
export declare function autoAcceptToday(s: GameState, rec: ParcelRecord, h: Holding, use?: BuiltClass): AutoAccept | null;
/**
 * THE TWO CONCESSION CAPS (owner, 2026-12-08), both in MONTHS OF RENT PER
 * YEAR OF TERM — the unit brokers quote free rent in ("a month a year"), and
 * one that scales a fit-out allowance with the rent and the term together, so
 * a three-year shop gets less than a ten-year office without a table per use.
 *
 *   free rent  at most `free` months per year of term     (0-2, 0.1 steps)
 *   fit-out    at most `ti` months of the letter's face rent per year of term
 *              ($50/sf rent, ten years, 0.5 -> $50/12 x 0.5 x 10 = $20.83/sf)
 *
 * Why caps on top of net effective, which already prices both: fit-out is
 * cash out of the door on day one, sunk if the tenant fails, and free rent is
 * income never collected — owners cap both in their leasing guidelines
 * whatever the net effective says. Off (undefined) means net effective alone
 * decides. Firm-wide, with a per-building override.
 */
/**
 * THE AUTO-LEASE LIMITS. `free` and `ti` cap the package (months per year of
 * term); `mkt` is a rent floor (owner, 2026-12-11): the team never signs a
 * FACE rent under the space's market rent (value.ts managedRentPsfYr, the
 * "market" the letter shows), whatever the letter nets after free rent and
 * fit-out. A letter under it is countered once at market, and passed if the
 * tenant will not come up. `maxSf` is a size limit (owner, 2026-12-11): the
 * team signs only letters for less than this many square feet; a letter for
 * more is referred to you, as a major lease always is.
 */
export interface AutoCaps {
    free?: number;
    ti?: number;
    mkt?: boolean;
    maxSf?: number;
}
/** The caps that bind on this building: its own where set, else the firm's. */
export declare function autoCapsOf(s: GameState, h: Holding): AutoCaps;
/** The most free rent (months) and fit-out ($/sf) the caps allow on this letter, at its face rent. */
export declare function autoCapLimits(caps: AutoCaps, loi: LOI): {
    freeM: number;
    tiPsf: number;
};
/** The market face rent a letter's space lets at: the floor `AutoCaps.mkt` holds the team to. */
export declare function autoMarketFloor(rec: ParcelRecord, s: GameState, h: Holding, loi: LOI): number;
/** Set the firm's caps (undefined lifts one); waiting letters are answered at once. */
export declare function setAutoCaps(s: GameState, parcels: ParcelTable, caps: AutoCaps): GameState;
/** Set one building's caps (undefined falls back to the firm's); waiting letters are answered at once. */
export declare function setBuildingAutoCaps(s: GameState, parcels: ParcelTable, bbl: string, caps: AutoCaps): GameState;
/**
 * WHAT A LETTER IS WRITTEN AGAINST: the face the landlord posts for the
 * space and the package off it (free rent and fit-out, a share of face over
 * the term). Every letter, a renewal's too, is written against the building's
 * own ask and book (`currentAskPsfYr`, `currentPackage`).
 */
export declare function letterPost(s: GameState, rec: ParcelRecord, h: Holding, use: BuiltClass): {
    face: number;
    pkg: number;
};
/**
 * THE STREET'S PACKAGE FOR THIS LETTER: the allowance ($/sf) and free months
 * a market deal for this space carries — a tenant paying the post, effective
 * (`letterPost`), through the one net-effective rule the letters are written
 * by (`letterTerms`):
 *
 *   allowance  the fit-out the space needs (`fitOutPsf`: the middle of the
 *              market's band, per year of term, first-generation on the part
 *              that is still shell; for a renewal the refresh share for the
 *              age of the fit-out they sit in). The top is the band's top.
 *   free rent  what is left of the package after the allowance; the top is
 *              what is left after the band's bottom.
 *
 * Nothing new is asserted. It is the market's own package, read back.
 */
export declare function streetPackage(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI): {
    tiMid: number;
    tiTop: number;
    freeMid: number;
    freeTop: number;
    faceMid: number;
};
/**
 * WHAT AN ORDINARY MARKET DEAL FOR THIS SPACE NETS, as a share of the ask.
 * The street's package at its middle (`streetPackage`) on this letter's term,
 * at the ask. Nothing new is asserted — it is the street's own deal.
 */
export declare function marketDealShare(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI): number;
/** A quarter of the building's commercial space and at least 10,000 sf — referred to the owner on auto-lease. */
export declare function isMajorLease(rec: ParcelRecord, loi: LOI): boolean;
export declare function autoLeaseDesk(s: GameState, parcels: ParcelTable): void;
/** Switch auto-lease on or off for a deed; on, the letters already waiting are answered at once. */
export declare function setAutoLease(s: GameState, parcels: ParcelTable, bbl: string, on: boolean): GameState;
/**
 * What a tenant on this use asks for today, $/sf per year of term — the TI_ASK
 * band at the cost index, the fit-out the letters write (`fitOutPsf`). With a
 * holding, the shell premium is blended in for the part of the space still a
 * shell.
 */
export declare function marketTiPsfYr(s: GameState, use: string, rec?: ParcelRecord, h?: Holding): [number, number];
/** The building's auto-lease rule in one line, for the panels. */
export declare function autoLeaseRule(s: GameState, h: Holding, rec?: ParcelRecord | null): string;
/**
 * THE TEAM'S YEAR, for the Leasing page: what auto-lease signed, passed on,
 * lost and sent up over the last twelve months, and what the signings net.
 * `ne` is the owner's net effective over face market, `deal` over the
 * street's own deal (1.0 = a market deal), both weighted by feet.
 */
export declare function autoLeaseYear(s: GameState): {
    signed: number;
    passed: number;
    walked: number;
    referred: number;
    /** Tenants' requests for a rent cut, or to hand space back, that the team answered. */
    granted: number;
    refused: number;
    ne: number;
    deal: number;
    under: number;
    worst: number;
};
/**
 * What a tenant's request turns on: the lawyer's bill for a yes, its covenant and firm, and the months its money lasts
 * if you decline and if you grant (null: it makes money at that rent), at the most and at the least (`leastM`, `leastYesM`). For a rent cut, the market's rent, what a yes and a
 * no come to over the lease it offers, $/sf a year (each rent while its money lasts, then the space let again), and the
 * months empty (`waitM`) and the cash (`reletCost`) that takes; null for space handed back. Null when the request is gone.
 */
export declare function askRead(s: GameState, id: number): {
    legal: number;
    credit: number;
    fid: number | null;
    lastsM: number | null;
    lastsYesM: number | null;
    leastM: number | null;
    leastYesM: number | null;
    market: number | null;
    yes: number | null;
    no: number | null;
    waitM: number | null;
    reletCost: number | null;
} | null;
/**
 * Does this letter still need the owner — popup, Deals queue, Skip stop?
 *
 * Two hands answer a letter: the building's auto-lease, or the owner. On
 * auto-lease only the letters it refers (a major lease, `isMajorLease`) come
 * up; otherwise every letter does. A listing exclusive markets the space and
 * does not sign. The fee owner of a ground-leased lot is not the landlord.
 */
export declare function loiNeedsPrincipal(s: GameState, l: LOI): boolean;
/**
 * WHAT THE SIX POINTS BUY: REACH (2026-12-11).
 *
 * A looking firm's broker can only shortlist space it knows is on the market.
 * When a suite comes free, the word spreads: the landlord's own desk tells the
 * shops it deals with, the listing services pick it up, and month by month
 * more of the town's tenant reps know. A listing exclusive launches the space
 * to every shop at once (the brochure, the listing, the broker blast) and
 * works the calls. That and its bargaining (brokerRead) are what the fee buys. It does not make
 * the building better, cheaper or more attractive: a firm shown it still
 * weighs it by the same value, post and move, and signs the best suite on its
 * list (streetRolls.ts shop). It only puts the space on more lists sooner.
 *
 * `reachOf` is the share of the town's tenant reps who know a leg's space is
 * on the market, after `ageM` months, and it multiplies that building's
 * weight in the shortlist draw (the chance the broker can put it on the list
 * at all). The same law reads every landlord, the street's and the player's;
 * the street's buildings are let by their owners' own desks.
 *
 *   LISTED_REACH 0.95  the most a listing reaches: 95 percent of the leading
 *     1000 brokerages rely on CoStar's listings (NAREIT, as quoted in D'Lima
 *     & Smith, "Search Frictions and Time to Lease Heterogeneity for Office
 *     Properties", AEA 2023 preliminary draft, section 3) [S]. An exclusive
 *     reaches it the month it takes the file.
 *   DESK_REACH_MO 0.51  the share of the shops still in the dark that the
 *     owner's own desk reaches each month. Calibrated [S] to the same paper's
 *     hazard model (Table 2, column 4, 57,816 CoStar office leases): local
 *     owners lease with a hazard exp(0.0667) = 1.069 times non-local owners',
 *     which the authors read as an informational advantage in the search; a
 *     local listing house is how an owner buys that presence. Over the
 *     median spell, 456 days = 15 months (Table 1), a desk that reaches the
 *     fraction r of the rest each month averages
 *     1 - (1/15) sum_{t=1..15} (1-r)^t of the listing's reach; that is 1/1.069
 *     at r = 0.508 [D]. So over a typical spell an exclusive brings about 7%
 *     more tours, front-loaded: double in the first month, even after four.
 *
 * Read on the age of the space (the street's `vac`, sf-weighted; the
 * holding's `mktSince`, the same bookkeeping), so the reach of a leg is the
 * reach of its average suite [D: an approximation; a suite-by-suite record
 * would be exact].
 */
export declare const LISTED_REACH = 0.95;
/**
 * HOW LONG EACH LEG'S EMPTY SPACE HAS BEEN ON THE MARKET (Holding.mktSince),
 * kept the way the street keeps its own (streetRolls.ts, `vac`/`vsf`): space
 * that comes on is new to the market and brings the average age down by its
 * share; a letting takes space of the average age and leaves it; a leg with
 * nothing lettable left is off the market. Read by `reachOf` through the tour
 * book (streetRolls.ts marketView).
 */
export declare function ageMarketedSpace(rec: ParcelRecord, h: Holding, m: number): void;
/** Months the leg's empty space has been on the market, by its average suite. */
export declare function marketedAgeM(h: Holding, k: BuiltClass, m: number): number;
export declare const DESK_REACH_MO = 0.51;
export declare function reachOf(ageM: number, exclusive: boolean): number;
/**
 * WHAT A LEASING BROKER IS WORTH TO THE PLAYER on a building's biggest empty leg, $ a foot over one lease at the
 * market's term (streetmonth.rs house_read). A broker does two things. It bargains: a firm opens under the rent it
 * would settle at, by more the longer it has left to look (`hold_back`), and a brokered letter arrives halfway
 * there (`brokered_hold`: the two sides meet in the middle). `bargain` reads that off the letters the firms looking today would write
 * (`firms` of those asked could write one). And it reaches every tenant's broker at once: `sooner`, the rent of `soonerM` months.
 * Against them, `extra`: the commission's two extra points. Null with nothing to let.
 */
export declare function brokerRead(s: GameState, parcels: ParcelTable, bbl: string): {
    use: BuiltClass; ageM: number; termM: number; firms: number; bargain: number; soonerM: number; sooner: number; extra: number;
} | null;
/**
 * WHEN AN EXCLUSIVE PAYS, by the reach law above: the months sooner a leg's
 * space starts paying rent with an exclusive than with the owner's desk, from
 * where its space stands now (`ageM` months on the market), at the market's
 * pace (`monthsToLet`, the months to let space every shop knows of). Each
 * month the space lets with a hazard 1/monthsToLet times its reach over the
 * listing's; the gain is the difference in expected months to let [D].
 *
 * It pays when those months of rent are worth more than the exclusive's extra
 * points over the tenant's broker's commission, on the term the space lets
 * for: (EXCLUSIVE_FEE - TENANT_REP_FEE) x termM months of rent. Fresh space
 * gains about a month; space already known gains nearly nothing; so a house
 * is worth hiring on freshly emptied space let on shorter terms, and not on
 * space that has sat. Every firm on the street decides by this rule
 * (rivals.ts), and the player can read the same numbers.
 */
export declare function exclusiveGainM(ageM: number, monthsToLet: number): number;
export declare function exclusivePays(ageM: number, monthsToLet: number, termM: number): boolean;
/**
 * WHAT A LEASING EXCLUSIVE COSTS, AND WHEN.
 *
 * A house that takes a building on exclusively is paid six percent of the
 * base rent over the whole term of each NEW lease signed while it holds the
 * file — rentPsf × sf × termM/12 — at the signing, and nothing in the months
 * the space does not move. There is no retainer.
 *
 * It REPLACES the 4% a new lease always pays rather than stacking on it. That
 * 4% is the tenant's broker's commission, which a landlord pays on a leased
 * deal whether or not it uses a listing house; the owner's own leasing staff
 * are paid through the firm's office (types.ts firmOverheadAnnual) and take
 * no commission. Under an exclusive the six points cover both sides: the
 * listing house pays the tenant rep out of them. So the exclusive costs two
 * extra points on every new lease, including the ones the desk would have
 * signed anyway, which is what keeps it a choice and not free money.
 *
 * Renewals are carved out (the sitting tenant was not found by the house) and
 * stay at the 2% renewal rate [S~: exclusive listing agreements commonly
 * exclude existing tenants or pay a reduced renewal fee].
 *
 * IT IS KEYED ON THE MANDATE, NOT ON WHOSE HAND SIGNS: six points on every new
 * lease signed while the house holds the file (Holding.broker). Otherwise an
 * owner could take the reach and never pay for it.
 */
export declare function exclusiveFeeRate(h: Holding | undefined, loi?: Pick<LOI, "kind">): number | undefined;
export declare const SPEC_COST_PSF: Record<string, number>;
export declare const SPEC_MONTHS = 4;
export declare function specSuiteQuote(s: GameState, rec: ParcelRecord, h: Holding, use: BuiltClass, sf: number): {
    sf: number;
    cost: number;
    readyM: number;
    use: BuiltClass;
} | null;
export declare function buildSpecSuites(s: GameState, parcels: ParcelTable, bbl: string, use: BuiltClass, sf: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * BLEND AND EXTEND.
 *
 * A sitting tenant with three years left is a lease expiry you can do
 * something about today. You go to them early, give up rent now, and take term
 * in exchange — which is either the cheapest WALT you will ever buy or a
 * discount you did not need to give, depending entirely on where their rent
 * sits against the market and what you think the market does next.
 *
 * They will only talk if there is something in it for them, which means a
 * tenant paying under market has no reason to pick up the phone.
 */
/**
 * ANSWER A TENANT'S RELIEF LETTER. Grant: the lease reprices to their number
 * and the term extends — a blend-and-extend signed from their side of the
 * table, with a lawyer's bill and no brokerage, because nobody toured
 * anything. Decline: the paper stands and the rent stays on the tenant's
 * books (tenantBooks.ts), which is its risk of failing. Both outcomes are said
 * out loud.
 */
export declare function answerAsk(s: GameState, parcels: ParcelTable, id: number, action: "grant" | "decline"): {
    s: GameState;
    msg: string;
    err?: string;
};
/** What a household in this building is offered to stay today, $/sf a year (households.rs held_renewal_psf). */
export declare function flatsRenewalPsf(s: GameState, rec: ParcelRecord, h: Holding): number | null;
/** What a tenant could do instead of renewing, as its landlord can see it, net effective $/sf a year: the market rent, what the move would
 * cost a firm of its trade, and the other buildings with room for it, with the least any asks. Near `market + moving` is the most it pays (tenantmkt.rs stay_most). */
export declare function renewalChoices(s: GameState, rec: ParcelRecord, h: Holding, idx: number): { market: number; moving: number; places: number; from: number | null } | null;
/** Why a tenant would sign no early extension today, "" where it would. */
export declare function noExtension(s: GameState, rec: ParcelRecord, h: Holding, idx: number): string;
export declare function blendExtendQuote(s: GameState, rec: ParcelRecord, h: Holding, idx: number): {
    idx: number;
    name: string;
    sf: number;
    current: number;
    market: number;
    /** what a renewal would cost the tenant, after free rent and fit-out */
    renewAt: number;
    newRent: number;
    addM: number;
    newEndM: number;
    giveUp: number;
    cost: number;
} | null;
export declare function blendExtend(s: GameState, parcels: ParcelTable, bbl: string, idx: number): {
    s: GameState;
    err?: string;
    msg?: string;
};
/**
 * WHAT A DOLLAR OF FIT-OUT ALLOWANCE IS WORTH TO THE TENANT, as a fraction of
 * a dollar of rent. Exported because the counter panel quotes the net
 * effective the tenant is judging, and two answers to one quantity is exactly
 * the fault this file has spent the most time on. See the long note in
 * respondLOI for what it is and why it is not one.
 */
export declare const TI_VALUE = 0.75;
export declare function bumpOf(t: {
    bumpPct?: number;
} | null | undefined): number;
/** Average contractual face over the term at a constant annual bump. */
export declare function avgRentWithBump(startPsf: number, bumpPct: number, termM: number): number;
/**
 * What the negotiated bump is worth vs the market-standard 2.5% — positive
 * when the landlord got a steeper escalator, negative when they gave it away.
 */
export declare function bumpPremiumPsf(rentPsf: number, bumpPct: number, termM: number): number;
/**
 * HOW LONG THIS TENANT WANTS TO SIGN FOR, as a band rather than a number.
 *
 * An investment-grade covenant signs seven to twelve years, a solid mid-market
 * firm five to nine, a small unrated one three to five with a break. The
 * prospect draw takes its term out of this band (see tickLeasing) and the
 * negotiation reads the same band back: the WIDTH of a tenant's own band is the
 * natural unit for "how far past their plan did you push them", which is why
 * both live on one function instead of two tables that can drift.
 */
export declare function termBandM(credit: Credit): {
    loM: number;
    hiM: number;
};
/**
 * HOW WELL A TENANT FITS ITS SUITE: its people now over the people it signed
 * for (`staffSign`) — 1 when the suite fits, 1.3 outgrown, 0.6 rattling round.
 * Its people (`staff`) are its business, and its sales run on them
 * (tenantBooks.ts); what changes when it takes or gives back space is what
 * fits, so that is moved by restating `staffSign`, never `staff`
 * (2026-12-08). This read and wrote `staff` itself, so a firm at 1.4 that
 * expanded was set to 1.05 — a quarter of its sales gone on the day it took
 * on more rent — and one that gave space back sold more.
 */
export declare function suiteFit(t: Tenant): number;
/**
 * THE TERM A FIRM CHOOSES, one rule for the street's tenants and yours
 * (leasereads.rs `chosen_term_m`): the length that costs it least a year, the
 * move and the fit-out spread over more years against how far its trade's
 * staff drift from the feet it signed for.
 */
export declare function chosenTermM(e: Econ, credit: Credit, ind?: number, rate?: number): number;
/** The width of the tenant's own term band, in months. Never zero. */
export declare function termBandWidthM(credit: Credit): number;
/**
 * HOW HARD A TERM COUNTER PUSHES, in units of the tenant's own band.
 *
 * A credit-0 firm that came in on three years and is handed a ten-year lease is
 * 3.5 band-widths past its plan; a covenant on seven years pushed to ten is
 * 0.6. That is the whole scale, and it comes out of the same band the letter's
 * term was drawn from rather than out of a new coefficient. Signed: negative
 * when the landlord shortened the paper.
 */
export declare function termPushBands(loi: LOI, askTermM: number): number;
/** fStar cost of one band-width of lengthening — a notch above a mover's SWITCH. */
export declare const TERM_PUSH_FSTAR = 0.08;
/**
 * ...and the SHORTER side is lighter, because most of a short lease's cost to
 * the tenant is already in the price. `netEffectivePsf` amortises the allowance
 * over the term and `bumpPremiumPsf` shrinks with it, so cutting the term
 * already raises `f` — the landlord's half is priced. What is left is the
 * tenant's own half: fitting out again and moving again sooner, which is real
 * and is smaller than being tied into years they did not plan for.
 */
export declare const TERM_CUT_FSTAR = 0.04;
/**
 * WHAT MOVING THE TERM DOES TO THE TENANT'S INDIFFERENCE POINT.
 *
 * Added to `fStar` (so it returns a negative number for either direction):
 * a tenant pushed off their own term band will not pay as much for the space,
 * and past two or three band-widths they stop being able to sign at all. It
 * belongs here and nowhere else — `pWalk` is a function of `f`, and a term
 * penalty in both would give "how aggressive was this counter" two answers.
 */
export declare function termIndifferenceShift(loi: LOI, askTermM: number): number;
/**
 * THE NUMBER THE TENANT IS ACTUALLY DECIDING ON.
 *
 * Face rent paid over the term (free months take a straight-line bite), plus
 * the rent equivalent of whatever allowance you took off them (or added),
 * amortised over the term, plus whatever the annual bump is worth against the
 * market-standard 2.5%. Free rent, TI and the escalator are the same trade as
 * face rent — and the counter desk used to leave free months (and bumps) as
 * display-only while pricing only rent and TI.
 */
export declare function netEffectivePsf(loi: LOI, rentPsf: number, tiPsf: number, freeM?: number, bumpPct?: number): number;
/**
 * The same letter's rent as the owner keeps it: after free months AND the fit-out paid for it. This is the figure to
 * hold against the effective market rent, which is after both. `netEffectivePsf` is the tenant's own scale.
 */
export declare function ownerEffectivePsf(loi: LOI, rentPsf: number, tiPsf: number, freeM?: number, bumpPct?: number): number;
/**
 * THE FIT-OUT A SUITE NEEDS, $/sf over the term: the middle of the market's
 * allowance band for this use (tiBandPsfYr, per year of term, at today's
 * construction cost), for the fit-out the tenant shops for (`qualityTi`,
 * tenantQualityTerms), first-generation where the feet are still shell
 * (FIRST_GEN_TI_MULT). The middle, not a draw across the band: where in the
 * band a deal lands is what the package (below) decides, not a die. The same
 * number the appraiser reserves for a re-let (`rolloverReserve`).
 */
export declare function fitOutPsf(s: GameState, rec: ParcelRecord, h: Holding, use: string, termM: number, shell?: number, qualityTi?: number): number;
/**
 * A LETTER'S TERMS FROM ONE NET-EFFECTIVE RULE — the street's (streetRolls.ts
 * signAt). The face is what the landlord posts, or the deal's own rent where
 * that is above it; the gap between the face and what the tenant pays,
 * effective, is the package. The package pays for the fit-out the suite needs
 * first — the allowance is that fit-out, and where the tenant pays more than
 * the post leaves room for, the face carries it — and free months carry the
 * rest up to the most free rent a lease carries, the face the remainder
 * (`leaseShape`, as on the street). So the allowance and the free rent
 * on a letter are one quantity, the tenant's effective rent, read the way the
 * street reads it. They were two dice.
 */
export declare function letterTerms(postFace: number, eff: number, fitPsf: number, termM: number, use: string, freeShare?: number): {
    rentPsf: number;
    tiPsf: number;
    freeM: number;
};
/**
 * THE TENANT'S RESERVATION ON A LETTER, in the letter's own net-effective
 * terms: what it opened at, plus whatever it kept back — its reservation from
 * its own options (`res`, streetRolls.ts offerForPlayer) less the effective
 * rent it offered. A firm that offered less than the post offered its most
 * (`res` is its offer), so it keeps nothing back.
 */
/**
 * WHAT A TOURING FIRM OPENS AT, from why it came (Econ.playerTours: the option
 * its broker ranked first, this suite, and its runner-up): the street's deal
 * between the two (`dealEff`) as a share of the post the letter carries now
 * (`bid`), and the most it pays here (`firmWalkAway`). The firm's taste for
 * the suite rides along onto its lease.
 *
 * WHAT THE SUITE IS WORTH TO THE FIRM IS ITS OWN; THE TERMS ARE TODAY'S
 * (2026-11-29). The option's post + joint is the firm's worth of the suite
 * (its surplus at a rent r is post + joint - r), set by its trade, its
 * people and its taste, not by what the landlord asks; the walk-away
 * (`firmWalkAway`) is that worth less what the runner-up leaves it, so it
 * does not move with the player's post. Where the post has moved since the
 * tour (the book reviewed, a spec suite's premium), the option is re-read at
 * today's post with the worth held and the landlord's reservation moved with
 * the post (`reservation` is the post times the expected wait's discount),
 * and the deal struck on that. It scaled the firm's offer AND its walk-away
 * by the moved post, so a landlord raising its post 5% raised the most the
 * firm would pay by 5%. A firm worse off here than with no space at what the
 * book now takes walks (the street's participation test, `shop`). With the
 * post unmoved this is the street's deal on the tour's own numbers exactly.
 */
export declare function tourOpen(opt: {
    joint: number;
    post: number;
    res: number;
    u?: number;
    why?: NonNullable<LOI["tourRead"]>["why"];
}, alt: {
    joint: number;
    post: number;
    res: number;
} | undefined, postEff: number, 
/** the share of the gap to the landlord's reservation the firm holds back in its first letter (streetRolls.ts holdBack) */
hold?: number): {
    bid: number;
    res: number;
    tasteU: number | undefined;
    read: NonNullable<LOI["tourRead"]>;
};
export declare function stampReservation(loi: LOI, offerEff: number, res: number | undefined, clock?: {
    patienceM?: number;
    altBbl?: string;
}): void;
/**
 * HOW A TENANT ANSWERS A COUNTER — a comparison, never a die.
 *
 *   took       the terms you asked come to no more, net effective, than its
 *              reservation (`resNE`)
 *   countered  they do not: it comes back once, final, at the middle of the
 *              two positions or at its reservation, whichever is less, never
 *              under its own offer (with nothing left to give, its offer stands)
 *   walked     you said best-and-final and it does not clear
 *
 * Each answer was a fresh draw (a logit on an asserted indifference multiple,
 * a slope for the walk, a die for the counter-back rent), so a refusal could
 * be fished into a yes by asking again on another letter or another month.
 * The reservation is drawn once, with the firm, when the letter is written.
 * Returns the net effective it counters at (for `countered`).
 */
export declare function tenantAnswer(loi: LOI, neOpen: number, neAsk: number, bestFinal?: boolean, termCost?: number): {
    outcome: "took" | "countered" | "walked";
    target?: number;
};
/**
 * THE RENT THAT TAKES A LETTER'S OTHER TERMS TO A NET EFFECTIVE. Net
 * effective is linear in face rent (free months a share of it, the bump's
 * premium proportional to it), so two reads solve it.
 */
export declare function rentForNE(loi: LOI, target: number, tiPsf: number, freeM: number, bumpPct: number): number;
/** Fit-out expressed as months of the letter's face rent. */
export declare function loiTiMonths(loi: LOI): number;
/** Upfront TI + commission as months of this lease's annual face rent. */
export declare function loiSigningMonths(loi: LOI, feeRate: number): number;
/**
 * WHAT A DOLLAR OF FIT-OUT COSTS THE LANDLORD: a dollar. TI_VALUE is the
 * TENANT'S half of the trade — the 75 cents of rent a tenant will give up for
 * a dollar of allowance — and the landlord's score used to read it too, so
 * every desk in the game believed a $40/sf allowance cost it $30. One
 * quantity, two answers, and the wrong one on the side that writes the
 * cheque: measured on auto-lease (tools/mdga/auto-lease-audit.mjs) the score
 * overstated the owner's net effective by a median 3-6 points and 6-12 at the
 * p90, and the error ran the same way every time — toward the fat package.
 * The gap between the two is the reason "they build it" exists: an allowance
 * is a lossy currency, and rent is the cheaper one to pay in.
 */
export declare const LANDLORD_TI_COST = 1;
/**
 * Landlord-side score vs market: face after free rent, minus amortised TI.
 * Positive concessions pull the score down so a "market" face with a fat
 * allowance does not clear a tight mandate.
 */
export declare function loiMandateScore(loi: LOI, market: number): number;
/**
 * Block-shape rent adjustment before the 1+. Tightening must WIDEN the
 * full-floor premium (scarcity of contiguous plates). If a tighter market
 * narrows it, the wire is backwards. Exported for the Phase 6 audit.
 */
export declare function blockPremAdj(tight: number, kind: "floors" | "remnant" | "partial"): number;
export declare function loiMarket(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI): number;
/** Does the vehicle, not the sponsor, pay this deed's signing costs? */
export declare function vehicleSigns(s: GameState, h: Holding | undefined): boolean;
/** What the vehicle can put into an existing investment today: its cash and its uncalled commitments. */
export declare function vehiclePurse(s: GameState): number;
/** What a renewal letter has always cost to sign — see leaseCosts.
 *  [S~] Renewal commissions are commonly half the new-lease rate (apers.app,
 *  "Leasing commission structures"), i.e. ~2-3% on a 4-6% new-lease scale. */
export declare const RENEWAL_SELF_FEE = 0.02;
export declare function loiSigningCost(loi: LOI, feeRate?: number): number;
/**
 * THE DEPOSIT COMES IN AT THE SAME TABLE (2026-10-14). A new tenant posts its
 * security deposit when it signs (signLoi: depositFor, cash in), so the cash a
 * signing actually takes is the fit-out and commission LESS the deposit. Every
 * affordability test read the gross cheque, so a firm with little cash could
 * not sign a lease with no free rent and no TI — a lease that, after the
 * deposit, cost it almost nothing. The deposit is the one that credit posts
 * (depositMonths: one month for a name everyone knows, one and a half for an
 * ordinary covenant, two for a start-up). Renewals true up an existing
 * deposit and are not netted.
 */
export declare function depositAtSigning(loi: LOI): number;
/**
 * Cash one signing has to find on the day: the fit-out and the demising walls,
 * less the deposit the tenant posts at signing. The commission is not in it —
 * the broker is paid at signing if the account holds it, and otherwise is owed
 * and paid the first month the cash or the line can cover it
 * (settleLeasingPayables). So a lease with no free rent and no TI costs almost
 * nothing to sign, as it does in life.
 */
export declare function loiSigningCash(loi: LOI, _feeRate?: number): number;
/** What signing a letter takes from the player's cash, line by line, as signing charges it. */
export interface SigningBill {
    /** Fit-out the owner pays for, $. */
    fitOut: number;
    /** The wall that divides the space off, $. */
    wall: number;
    commission: number;
    /** The deposit that comes in with it, less what the tenant has posted already. */
    deposit: number;
    /** Paid by the lender's lease-up reserve, the deed's partner or the fund: not the player's cash. */
    others: number;
    /** Of `others`, what the fund pays on a deed it owns part of. */
    fundPart: number;
    /** What the player must find today, from cash and then the line, before the letter can be signed. */
    need: number;
    /** The commission, when cash cannot cover it: owed and paid later. */
    later: number;
    /** What leaves the player's cash on the day; below 0, cash comes in. A prelease reads 0: it is paid at delivery. */
    now: number;
    /** The deed is the fund's, and its purse pays. */
    fund: boolean;
}
/** The letter's own terms, or a counter's (pass the letter with the counter's terms on it). */
export declare function loiSigningBill(s: GameState, loi: LOI): SigningBill;
/** What you pay to make a sitting tenant's space ready if it leaves at lease end, less a partner's share, $ at today's costs. */
export declare function moveOutCost(s: GameState, parcels: ParcelTable, t: Tenant): number;
/** Commissions the firm still owes its brokers, $. */
export declare function leasingPayablesOwed(s: GameState): number;
/**
 * PAY THE BROKERS WHAT THEY ARE OWED, oldest first, each in full, the first
 * month the account or the line can cover it. Booked as a leasing cost on the
 * deed it was earned on, when it is paid. A JV partner funds its share then.
 */
export declare function settleLeasingPayables(s: GameState, parcels: ParcelTable): void;
/**
 * A BUILDING'S BROKERS ARE SETTLED WHEN THE BUILDING LEAVES THE BOOK
 * (2026-11-29). An unpaid leasing commission on a building being sold is the
 * seller's obligation, paid at the closing out of the proceeds. This waited for
 * `settleLeasingPayables`, which paid it a month or more after the deed had
 * gone and booked it to a deed whose ledger had closed: the exit's multiple and
 * IRR missed a cost of the building, and the dollars landed on no exit at all
 * (test/deedledger.mjs: "tagged to deeds after they left the book").
 *
 * Every exit calls this before the deed's ledger closes. If the account or the
 * line covers the commission — at a sale the proceeds are already in — it is
 * paid now, on the deed, with a JV partner funding its share as it would have
 * the month before. If not (a foreclosure hands the firm nothing), the firm
 * still owes its broker: an unsecured claim, paid the first month the cash or
 * the line can cover it, as any commission is. Its cost is accrued onto the
 * deed at the exit, so the exit carries it, and the cheque, when it goes,
 * settles that accrual (`accrued`) instead of reopening a closed deed.
 * `h` is the deed's holding where the caller has already taken it off the book.
 */
export declare function settleDeedPayablesAtExit(s: GameState, parcels: ParcelTable, bbl: string, h?: Holding): void;
/**
 * WHAT A LANDLORD HOLDS AGAINST THE SPACE.
 *
 * One to two months of rent, and which end of that you get is a credit
 * question: a covenant everybody has heard of writes one month and argues
 * about it, an ordinary covenant a month and a half, a start-up with no
 * history two and is glad to. It is cash in and a liability on the balance
 * sheet, never income — see Tenant.deposit. A fixed schedule by credit, so
 * the deposit a letter will bring is known before it is signed.
 */
export declare function depositMonths(credit: Credit): number;
export declare function depositFor(_s: GameState, rentPsf: number, sf: number, credit: Credit): number;
/**
 * THE DEPOSITS ON ONE BUILDING, handed to the buyer at the closing table.
 *
 * Deposits arrive as cash and leave as cash, and the one path that had neither
 * was a DISPOSAL: the holding disappeared, the liability with it, and the
 * money stayed in your account. Over fifty years of trading that is a slow,
 * invisible subsidy — and it was worth about three times the competent
 * player's median result before the invariant caught it.
 */
export declare function depositsOn(h: Holding): number;
/** Every deposit you are sitting on. Cash you hold and do not own. */
export declare function depositsHeld(s: GameState): number;
export declare function signLoi(s: GameState, rec: ParcelRecord, h: Holding, l: LOI, feeRate?: number): void;
export type LOIAction = "accept" | "counter" | "decline";
/**
 * Answer a letter of intent.
 *
 * The shortfall is drawn on the line of credit as part of the same action. It
 * has to happen in here rather than as two calls from the UI: signing a lease
 * you cannot fund is the one path where the player has no move left, and a
 * draw that lands without the signature following it is worse than either.
 *
 * IT USED TO NEED PERMISSION. The draw was gated behind a `fund` flag, so the
 * first click on a letter the firm could easily afford came back "you're
 * short" and the player went to the Debt page, drew, came back, and clicked
 * again — the detour, on the single most frequent action in the game. The line
 * is the firm's money; a landlord signing a lease funds the TI and the
 * commission from whatever the balance sheet has. The flag is still accepted
 * so the store's call signature does not move, and it no longer decides
 * anything. What has NOT changed: if cash and line together cannot cover the
 * cheque, the letter is refused exactly as before, and `drawNote` still tells
 * the player in as many words that they just borrowed to sign it.
 */
/**
 * A LETTER FOR SPACE THAT IS GONE IS WITHDRAWN (see tickLeasing). One test,
 * the one signLoi and checkInvariants apply: a new letter needs a demisable
 * suite; an expansion needs what it was written for, up to a suite, which is
 * how a must-take remnant letter (written for less than a suite) can exist.
 *
 * Run by the month AND by respondLOI the moment a letter signs (playtest
 * 2026-12-09): the tick alone left a second letter from a different tour live
 * for the rest of the month after the first took its space. Accepting it
 * returned "lost the space" and left it on the desk, and the engine's own
 * `loi` invariant fired in normal play — landlord bot, seed 550991 month 187
 * and seed 7919 month 172, every flagged letter one the player had just been
 * refused. The tick's copy also tested an expansion against the full demise
 * floor, so it withdrew a must-take letter signLoi would have signed.
 */
export declare function withdrawDeadLetters(s: GameState, parcels: ParcelTable, q: number, onlyBbl?: string): void;
export declare function respondLOI(s: GameState, parcels: ParcelTable, id: number, action: LOIAction, _fund?: boolean, counter?: {
    rentPsf?: number;
    tiPsf?: number;
    freeM?: number;
    bumpPct?: number;
    /** Months. Absent = leave the term the tenant asked for alone. */
    termM?: number;
    bestFinal?: boolean;
    /** The tenant's answer is due (tickLeasing): it has toured, and answers the counter it was holding. */
    due?: boolean;
}): {
    s: GameState;
    msg: string;
    err?: string;
};
export { BUYOUT_PREMIUM };
export declare function buyoutQuote(s: GameState, bbl: string): {
    /** what ending the commercial leases costs */
    cost: number;
    tenants: number;
    sf: number;
    /** the tenants' deposits, handed back */
    deposits: number;
    /** the let apartments: their feet and what ending their leases costs */
    flatsSf: number;
    flatsCost: number;
    /** everything the buyout takes from you: the leases, the apartments and the deposits */
    total: number;
    rows: {
        name: string;
        monthsLeft: number;
        annual: number;
        cost: number;
    }[];
} | null;
export declare function buyOutTenants(s: GameState, parcels: ParcelTable, bbl: string, keepLeasing?: boolean): {
    s: GameState;
    err?: string;
    msg?: string;
};
/** Stop or restart letting a building — the switch you throw before a demolition. */
/** Set (or clear, with 0) the smallest new tenancy the landlord will sign at this deed. */
export declare function setMinLeaseSf(s: GameState, bbl: string, sf: number): GameState;
/**
 * THE SAME FLOOR ON EVERY BUILDING, AND ON EVERY ONE YOU ADD. A portfolio of
 * office buildings is usually run to one rule — "nothing under a full floor",
 * "no deals under 5,000 feet" — and setting it deed by deed was a chore that
 * grew with the book. This writes the floor to every deed that lets space
 * commercially (ground-leased fee is someone else's building) and keeps it
 * as the house default, so a building bought or delivered later opens on it.
 * Each building can still be set apart on its own desk afterwards. 0 clears
 * the floor everywhere and the default with it.
 */
export declare function setMinLeaseSfAll(s: GameState, sf: number): GameState;
export declare function setLeasingHold(s: GameState, bbl: string, on: boolean): GameState;
/**
 * WHAT A BUYER TAKES OFF THE PRICE FOR THE ROLL THAT IS ABOUT TO ROLL.
 *
 * An appraiser running a DCF does not capitalise a tenant with nine months
 * left as if they were a bond. They ask whether the tenant renews and, where
 * the answer is probably not, they carry the downtime, the fit-out and the
 * commission it takes to re-let the space. This engine capitalised every
 * contract to its last day and then dropped the mark by a third the month the
 * lease ended — measured 55 one-month moves of more than 35% across three
 * campaigns, most of them a known expiry landing. The reserve is the expected
 * re-letting cost of every commercial lease inside twelve months, weighted by
 * the renewal read the leasing desk already prints (`renewalIntent`): downtime
 * at `reletMonths`, TI at the middle of the market's ask band over an
 * ordinary five-year re-let (the same draw a new letter makes), a 4.5%
 * commission. It fades in over the final year so the mark glides toward the
 * expiry instead of falling off it. Flats are let unit by unit off the roll and
 * carry no such cliff; a tenant already in default is already in the mark.
 */
export declare function rolloverReserve(s: GameState, rec: ParcelRecord, h: Holding, parcels: ParcelTable): number;
/**
 * WHAT A LETTER IS WORTH, AND WHAT IT LEAVES (ui-revamp/UI_IMPROVEMENTS_PLAN.md
 * §3). Arithmetic on the letter's own terms and the holding's roll, no new
 * model, so the Deals card and anything else read one answer:
 * - `contract`: the rent the paper pays over its term, face rent stepping by
 *   its bump each lease year (bumpOf), nothing in the free months;
 * - `occAfter` / `waltAfter`: the building's lettable occupancy
 *   (occupancyRead) and WALT (walt) with the letter signed. A renewal moves
 *   its tenant's end date; an expansion adds feet to the tenant's lease and
 *   ends with it (coterminous); a new letter adds a lease from this month.
 */
export declare function loiOutcome(rec: ParcelRecord, h: Holding, loi: LOI, month: number): {
    contract: number;
    occAfter: number;
    waltAfter: number;
};
/**
 * TENANTS WHO OFFER TO TAKE A BUILDING BEFORE IT EXISTS (owner, 2026-12-11:
 * "tenants provide LOIs to pre-lease your space, but a lease shouldn't be
 * signed without the player approving it").
 *
 * A frame earns its fair share of the month's lettings, as a standing building
 * does (tickConstructionLeasing: gross lettings x its open feet / the space on
 * offer, standing, sublet and coming) — but only from the tenants who commit
 * that far ahead of the day they move. A firm signing this month for space
 * that opens in k months is one whose move is at least k months away, so the
 * frame's share is taken of the lettings whose signing-to-occupancy lead is k
 * or longer: P(lead >= k) = e^(-k / L), L the class's mean lead
 * (`PRELEASE_LEAD_M`). A standing building (k = 0) gets all of them; a frame
 * two years out, the few who plan that far. That is the mechanism the old
 * per-class ceilings (retail 62%, office 32%, sheds 22%) stood in for: they
 * were a rail every spec job ran into, not a fact about any tenant.
 *
 * What it produces is a letter (`LOI.kind = "prelease"`) on the owner's desk:
 * accept, counter or pass, the same negotiation as any letter. Nothing signs
 * without the owner, its auto-lease desk (the same rule as every other
 * letter), or — for a competitor's job — that firm's own leasing rule, which
 * is the same rule with its own cost of money (PARITY_PLAN).
 */
/**
 * THE MEAN LEAD FROM SIGNING TO MOVING IN, months, by class — the e-folding of
 * how far ahead tenants commit. [K] judgements from broker practice, set
 * before measuring and not tuned:
 *   office      tenants start a search 12-24 months before their expiry and
 *               sign with the design and build-out still to run (CBRE / JLL /
 *               Cushman tenant-rep guides: 12-18 months for 10-50k sf, 18-36
 *               for larger; build-out of shell 4-6 months): ~9 months mean.
 *   retail      a chain commits to a store 12-24 months before it opens (its
 *               opening pipeline; ICSC deal-making), shop tenants 6-12: ~12.
 *   industrial  occupiers lease sheds on short horizons — speculative space
 *               lets mostly within months of completion (CBRE / Prologis
 *               industrial outlooks): ~4 months.
 * Flats take no letters: they lease from a trailer at delivery (dev.ts).
 */
export declare const PRELEASE_LEAD_M: Partial<Record<BuiltClass, number>>;
/** A job going up, as the letter writer reads it: the player's Development or a firm's city job. */
export interface PreleaseJob {
    bbl: string;
    use: string;
    sf: number;
    floors: number;
    startM: number;
    deliverM: number;
    mix?: Partial<Record<BuiltClass, number>>;
    spec?: number;
    anchors?: {
        sf: number;
    }[];
    signed?: import("./types").PreLet[];
    preletAcc?: number;
}
/** The commercial use a job lets first: its largest office, retail or industrial share (flats take no letters). */
export declare function preleaseUse(mix: Partial<Record<BuiltClass, number>>): BuiltClass | null;
/**
 * THE BUILDING A JOB WILL BE, as a record and a vessel holding to price a
 * letter against: its class, floor area, floors and programme, new bones at
 * its spec (condition good, the opening index), every foot shell, nobody in
 * it. The record on the lot is still the dirt. `h0` (the player's deed) lends
 * the owner's own settings — auto-lease and its caps, the broker.
 */
export declare function asBuiltView(base: ParcelRecord, j: PreleaseJob, h0?: Holding): {
    rec: ParcelRecord;
    h: Holding;
};
/** The as-built view for a pre-lease letter on the player's job, or null when the job is gone. */
export declare function letterView(s: GameState, parcels: ParcelTable, loi: LOI): {
    rec: ParcelRecord;
    h: Holding;
} | null;
/** Does the player's job answer pre-lease letters on auto? Its deed's setting, else the firm's default for a new building — the rule delivery will apply (dev.ts deliver, types.ts autoLeaseOnClose). */
export declare function preleaseOnAuto(s: GameState, bbl: string): boolean;
/** The share of the job's letting use spoken for by tenants who have signed. */
export declare function preleasedShare(s: GameState, parcels: ParcelTable, bbl: string): number;
/**
 * THE DELIVERY-RISK DISCOUNT: what a tenant knocks off for signing against a
 * frame and a promise — steep early, nearly gone by the time the scaffolding
 * comes down. [K] the pre-existing judgement (dev.ts, before 2026-12-11): up to
 * 16% over the whole build, never under 1% at the end.
 */
export declare function deliveryRiskDiscount(monthsLeft: number, spanM: number): number;
/**
 * ONE MONTH OF PRE-LETTING ON A JOB: the frame's share of the lettings that
 * commit this far ahead builds up as interest, and when a tenant's worth has
 * built (an average firm's requirement), a firm writes, its size drawn from
 * the class's distribution — who it is, never whether. Returns the
 * letter (not yet on anyone's desk) and the view it was priced on, or null.
 * `pendingSf` is the space already under open letters on the job.
 */
export declare function preleaseStep(s: GameState, base: ParcelRecord, j: PreleaseJob, h0: Holding | undefined, pendingSf: number): {
    loi: LOI;
    rec: ParcelRecord;
    h: Holding;
} | null;
/**
 * THE LETTER: the firm's covenant is its size and its term its own choice (the
 * street's rules, chosenTermM / creditOfSize); it pays the building's market
 * deal, effective, less the delivery-risk discount; the allowance is a shell's
 * first-generation fit-out; free months carry the rest (letterTerms, the one
 * net-effective rule). It opens at its most: the discount is its price for the
 * risk it carries, and a firm pricing a risk does not hand it back for asking.
 */
export declare function writePreleaseLetter(s: GameState, rec: ParcelRecord, h: Holding, bbl: string, use: BuiltClass, sf: number, deliverM: number, spanM: number): LOI;
/**
 * ACCEPTING A PRE-LEASE: the paper goes on the job, and delivery signs it
 * (dev.ts deliver: signLoi on the day, so the fit-out, commission and deposit
 * move then, through the books, as for any lease). Returns an error, or null.
 */
export declare function commitPrelease(s: GameState, loi: LOI, rec: ParcelRecord): string | null;
/**
 * A COMPETITOR'S LEASING RULE ON A PRE-LEASE: the auto-lease desk's, exactly
 * (autoAccept: the ask's net effective discounted over the wait for the next
 * tenant, less the carry, at its own cost of money), with one counter at its
 * ask as the desk makes. A firm has no owner to refer a major lease to: it is
 * the owner.
 */
export declare function firmTakesPrelease(s: GameState, rec: ParcelRecord, h: Holding, loi: LOI, ratePct: number, distressed: boolean): boolean;
