/**
 * EVERY DEED IN THIS TOWN, AND THE ACCOUNTS BEHIND IT.
 *
 * There were two kinds of owner in this game and they were sealed off from
 * each other. `rivals.ts` held a few dozen OPERATING FIRMS with balance sheets
 * you could open — cash, debt, leverage, dry powder, what they own, what they
 * are worth. `owners.ts` held a register of PRIVATE LANDLORDS with names, a
 * memory of how you had treated them, and no accounts at all. Between them
 * they owned the city, and the split ran straight through the player's view of
 * it: click a tower held by Kestrel Capital and you got a balance sheet; click
 * the identical tower next door and you got a sentence about a family.
 *
 * That is a strange place to draw a line, because it is not a line the
 * business draws. The two brothers who own eleven buildings and no office are
 * not less legible than a fund — they are MORE legible, because everyone on
 * the street knows what they paid, who wrote the paper and roughly when it
 * comes due. What made them opaque here was an implementation detail: one set
 * was simulated and the other was decoration.
 *
 * SO THIS FILE IS THE MERGE, and it is a merge of the STATEMENT rather than of
 * the behaviour. Every named owner in the city — firm or family — now answers
 * the same three questions in the same words:
 *
 *   WHAT DO THEY OWN, marked at the same appraisal the player is shown on the
 *   parcel card. There is no second opinion of value hiding behind a private
 *   owner's door; `assetValue` at `gradeOf` is what the book is worth, exactly
 *   as it is for a rival and for you.
 *
 *   WHAT DO THEY OWE. This is the one quantity that did not exist for a
 *   private holder, and it did not exist as an omission rather than a
 *   decision: `lenders.ts` sizes every desk in town off SYSTEM_LTV, "the
 *   aggregate loan-to-value of a whole commercial property market", so the
 *   mortgages on the private stock have been inside the banks' books since the
 *   first month of every campaign. What was missing was any statement of WHOSE
 *   they were. `holderDebt` below is that statement, and it is derived rather
 *   than stored for the same reason the register itself is.
 *
 *   WHAT DOES IT EARN. One income statement, the same lines the player's own
 *   Books page runs — NOI, leasing, capital, overhead, interest, amortisation
 *   — computed from one set of expressions for firms and families alike. A
 *   competitor whose statement is built differently from yours is not a
 *   competitor you can read.
 *
 * WHAT IS DELIBERATELY NOT MERGED: who is in the market. A firm has appetite,
 * dry powder and a credit window, and it bids; a private holder mostly does
 * not, which is why `owners.ts` warned that conflating the two "would put four
 * hundred more bidders in every auction". Legibility and competition are
 * different things, and this file only unifies the first. `operator` on the
 * view below is the flag that says which side of that a name sits on, and it
 * is a FACT ABOUT THEM rather than a difference in kind — which is the whole
 * point of the merge.
 *
 * NOTHING HERE TOUCHES THE RNG STREAM and nothing here is stored. Every
 * derived quantity is hashed off the deed, so the accounts are identical on
 * every load of the same town and adding a line to this file cannot re-roll
 * anybody's century.
 */
import type { ParcelTable } from "@/data/types";
import type { GameState, Rival, SellerKind } from "./types";
import type { Holder } from "./owners";
import { type CapitalSource } from "./firmMind";
import type { Bidder } from "./propmarket";
import type { ParcelRecord } from "@/data/types";
import type { Condition } from "./types";
/** What an owner is worth, and how much of it is theirs. */
export interface OwnerBalance {
    /** The book, marked at the same appraisal the parcel card shows. */
    assets: number;
    debt: number;
    cash: number;
    /** assets − debt + cash. The number the league table ranks on. */
    equity: number;
    ltv: number;
}
/**
 * WHAT THE BOOK EARNS IN A YEAR AT TODAY'S MARKS — a run-rate, not a history.
 *
 * Said plainly because the distinction matters when you are reading somebody
 * else's accounts: this is what their portfolio produces if nothing changes,
 * which is the statement a broker would put in front of you. It is not what
 * they actually banked last year, and for a firm short of cash the two come
 * apart in a specific and readable way — the capital line is the first thing
 * cut, so a firm whose ACTUAL capex is far under this number is a firm whose
 * buildings are sliding. The street table prints both for exactly that reason.
 */
export interface OwnerIncome {
    /** After operating costs, management and property tax. */
    noi: number;
    leasing: number;
    capex: number;
    ga: number;
    interest: number;
    amort: number;
    /** Free cash flow to the owner, after everything above. */
    net: number;
}
export interface OwnerView {
    id: string;
    name: string;
    /** How they behave at a table — the same kind the negotiation reads. */
    kind: SellerKind;
    /**
     * Present only for an operating firm: its kind of money and its mandate in
     * a line, read off its mind (firmMind.ts) — the same record that decides
     * what it buys, so the card and the firm cannot disagree.
     */
    capital?: CapitalSource;
    mandate?: string;
    /**
     * Do they work the tape? An operator bids, borrows to buy, and can fail; a
     * holder owns. It is a fact about the name, not a different species — both
     * sides of it produce the same two statements below.
     */
    operator: boolean;
    /** Public land the city has taken. Owned, legible, and not for sale. */
    publicOwner?: boolean;
    /** One line a broker would give you in the car on the way over. */
    note: string;
    /** The decade they got into this town. */
    since: number;
    book: string[];
    sheet: OwnerBalance;
    income: OwnerIncome;
    /** Where you stand with them, in words. */
    standing: string;
    /**
     * ...and in counts. A firm files what has passed between you under
     * `s.street` and a family under `s.holderRel`, in different words for the
     * same three events — you traded, they beat you, or you insulted them. One
     * shape here, so a panel does not need to know which register a name came
     * out of to say where you stand with it.
     */
    rel: {
        deals: number;
        offences: number;
        beats: number;
    };
    cold: boolean;
    /** Present for a firm the receiver is winding up. */
    failedM?: number;
    stressed?: boolean;
}
/** Commercial amortisation, in months — the convention the private notes run on. */
export declare const HOLDER_AMORT_M = 300;
/**
 * WHAT A PRIVATE HOLDER'S BUILDINGS PAY BEFORE THE MORTGAGE, a year: NOI less
 * the leasing, the capital plan and the overhead — the statement below, with
 * the debt lines left off, because the debt is what this is measured against.
 * streetLoans.ts reads it to decide whether the payment gets made.
 *
 * `cashCap` is the holder's reserve (holderReserve): what its account keeps
 * against the next twelve months, given its debt service a year (`debtYr`)
 * and its dated needs inside the year (`needs`).
 */
export declare function holderCfads(s: GameState, _h: Holder, deeds: {
    v: number;
    noi: number;
    dirt: boolean;
    up?: DeedUpkeep;
}[], debtYr?: number, needs?: number): {
    cfads: number;
    noi: number;
    cashCap: number;
};
/**
 * THE RESERVE A PRIVATE HOLDER KEEPS (step 8 8.07, design D7): what its
 * buildings will not pay of the next twelve months' uses, plus the dated
 * needs that fall inside them [D]:
 *
 *   reserve_h = max(0, uses12 − noi12) + needs12
 *
 * uses12 is the debt service, the leasing, the capital plan and the overhead
 * over the next year (the property tax is already out of NOI, value.ts
 * noiAfterTaxYr); needs12 is what holderLife.ts datedNeeds dates inside the
 * year: a balloon its takeout will not cover, a buyout owed, an estate's tax.
 * Everything over it is the owners' money and is paid out to them
 * (streetLoans.ts payMonth). A book that carries itself with nothing falling
 * due keeps next to nothing in the account, which is how a family or a
 * partnership runs its buildings: the rent goes out to the owners monthly or
 * quarterly, and an owner's other money (the rest of its net worth) is where
 * a large bill is met (the estate's tax, design D10's apportionment). It
 * replaces CASH_MONTHS, months of outgoings by kind [K].
 */
export declare function holderReserve(uses12: number, noi12: number, needs12?: number): number;
/**
 * WHAT KEEPING A PRIVATE OWNER'S BUILDING COSTS (step 8 8.16, design D16):
 * the same reading every buyer on the street deducts (propmarket.ts upkeepOf)
 * — the re-letting capital its leases need, $/yr, and the capital plan that
 * holds the line, $/yr on its replacement cost — so a holder's cash flow and a
 * firm's underwriting of the same building cannot disagree [D]. It replaced
 * HOLDER_CARE, a kind's leasing and capital "effort" and a kind's admin
 * dollars [K]. Dirt carries neither: no roof on a vacant lot, no space in it
 * to let.
 */
export interface DeedUpkeep {
    leasing: number;
    capex: number;
}
export declare function deedUpkeep(s: GameState, rec: ParcelRecord, v: number, dirt: boolean, grade: Condition): DeedUpkeep;
/**
 * WHAT IT COSTS TO OWN A BUILDING THROUGH AN ENTITY, a year, above the
 * building's own operating statement. The building's administration (the
 * IREM / BOMA "administrative" line: the site office, its accounting, its
 * legal) is already in its operating cost (value.ts opexPsf, out of NOI) and
 * its manager's fee is MGMT_FEE, so what is left for the owner is the entity:
 * its partnership return, its state filing, its books.
 * [S~: a partnership return (Form 1065) prepared by a CPA averages about
 * $1,500-2,500 (NSA Income & Fees of Accountants and Tax Preparers surveys);
 * NY's LLC filing fee IT-204-LL runs $25-$4,500 by income; bookkeeping for a
 * single-asset entity about $1,000/yr] — one entity per building, the way
 * commercial deeds are held (single-purpose LLCs, lender SPE covenants) [S].
 */
export declare const ENTITY_ADMIN_YR = 3000;
/**
 * A PRIVATE HOLDER'S ACCOUNTS, derived from the deeds and nothing else.
 *
 * Cash is the holder's account (streetLoans.ts): its reserve against the
 * year's uses and dated needs (holderReserve), the rest paid out to its
 * owners. It is not a war chest — a private holder is not bidding on
 * anything, which is what `operator: false` says on the view.
 */
/**
 * A PRIVATE HOLDER AS ITS OWN BIDDER: the terms on which it values its own
 * building in use, read by the same law the street's bidders price with
 * (propmarket.ts valueTo), so "is it worth more to me than the street would
 * pay" is one quantity on both sides. Its equity target is the street style
 * its kind invests like [K]: a pension or insurer is core money, an old family
 * or an estate is family money, a private partnership targets value-add
 * returns (pe), a builder is a developer. It borrows at its own leverage
 * target (holderLife.ts holderMind ltvTarget, 8.22), lets at the market's pace, reads no
 * forecast of its own (lean 0); a builder can always tear down.
 */
export declare function holderBidder(s: GameState, h: Holder): Bidder;
export declare function holderAccounts(s: GameState, parcels: ParcelTable, h: Holder, book: string[]): {
    sheet: OwnerBalance;
    income: OwnerIncome;
};
/** A firm's accounts, on the same statement. */
export declare function rivalAccounts(s: GameState, parcels: ParcelTable, r: Rival): {
    sheet: OwnerBalance;
    income: OwnerIncome;
};
interface OwnerIndex {
    books: Map<string, string[]>;
    rivals: Map<string, Rival>;
}
export declare function ownerIndex(s: GameState, parcels: ParcelTable): OwnerIndex;
/**
 * HOW A FIRM SITS ACROSS THE TABLE AS A SELLER — the kind the negotiation
 * reads (acquire.ts sellerOf) and the owner card shows: one rule in one place.
 * It still reads the firm's legacy style row; competitor rebuild step 10.24b
 * moves the seller's side onto the negotiation rulebook and deletes it.
 */
export declare function firmSellerKind(r: Rival): SellerKind;
/**
 * WHO OWNS THIS DEED, with their accounts. Null only when the deed is yours —
 * your own balance sheet is the Books page, and it is the one owner in this
 * city who does not need looking up.
 *
 * There is no other null. That is the contract this file exists to hold: the
 * player can point at any parcel on the map and read the accounts of whoever
 * owns it. (The city, and a lender, trust or receiver selling a building, kind
 * "lender": a name and a note, and no accounts.)
 */
export declare function ownerAt(s: GameState, parcels: ParcelTable, bbl: string): OwnerView | null;
/** One owner by id, firm or family, with everything they hold. */
export declare function ownerById(s: GameState, parcels: ParcelTable, id: string): OwnerView | null;
/**
 * EVERY OWNER IN TOWN, biggest book first — the register the Owners page is.
 *
 * Firms and families in ONE list, which is the visible half of the merge. They
 * were two tables before, sorted separately, and a player who wanted to know
 * who the largest owner in the city actually was had to read both and do the
 * arithmetic themselves. Most of the time the answer is a name that never
 * bids on anything.
 */
export declare function allOwners(s: GameState, parcels: ParcelTable): OwnerView[];
export {};
