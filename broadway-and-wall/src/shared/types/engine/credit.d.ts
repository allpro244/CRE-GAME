import type { ParcelTable } from "@/data/types";
import type { BooksYear, GameState } from "./types";
import type { Lender } from "./lenders";
/**
 * THE TOTAL-LEVERAGE COVENANT the line is written under.
 *
 * This read "60% of net worth", citing the REIT total-leverage covenant — but
 * that covenant is TOTAL debt over TOTAL asset value, and net worth is equity
 * after the mortgages, so the line stacked on top of every one of them: a book
 * at 78% leverage still had a line worth 60% of its equity (playtest
 * 2026-11-27, F14: $7.84M of mortgages on $10.88M of assets and a $0.71M
 * limit). It now measures what it cites. Mortgages, mezz, construction loans,
 * the facility and the line together stay within this share of gross asset
 * value, and the line is what is left under it. Rivals size their lines
 * against the same ceiling on the same base (rivals.ts lineRoom). The
 * over-advance path in tickLoc is what makes it a decision rather than a
 * gift: when values fall the room shrinks and the bank calls the excess.
 */
export declare const LOC_LTV = 0.6;
export declare const LOC_SPREAD = 4;
/** The line's floor over the LOAN index: a commercial bank's five-year fixed mortgage spread (debt.ts product sheet, 1.55). */
/**
 * Operating float left on hand when idle cash pays the revolver.
 * Everything above this goes to the most expensive money first.
 */
export declare const LOC_CASH_RESERVE = 250000;
/** Default interest margin on an over-advanced revolver, per year — a loan-agreement term (commonly 2–5%). */
export declare const LOC_DEFAULT_MARGIN = 0.05;
/**
 * THE OPERATING RESERVE — one figure for the treasury. Six months of debt
 * service (mortgages, facility, the line itself), never under the float
 * above. The attention list alarms below it; the sweep used to pay the line
 * down to $250K regardless, so any levered firm with a drawn line sat
 * permanently under its own reserve. Now the sweep keeps it.
 */
export declare function operatingReserve(s: GameState): number;
/**
 * THE FIRM'S OWN CASH, PARKED ON THE LINE. Debt service is paid first, then
 * every dollar above next month's cheque goes to the revolver (sweepLocIdleCash)
 * — which leaves the operating reserve held as undrawn line rather than as a
 * deposit. Redrawing up to this much borrows nothing the firm did not already
 * have: it is where the cash went. Any draw spends it first; it never exceeds
 * what is drawn.
 */
export declare function parkedOnLine(s: GameState): number;
/**
 * ONE MONTH OF SCHEDULED DEBT SERVICE — every mortgage payment, every mezz
 * coupon, the facility's interest and the line's own interest. This is the
 * cheque the firm must be able to write next month whatever else happens.
 */
export declare function monthlyDebtService(s: GameState): number;
/**
 * THE BANK THAT WRITES THE LINE.
 *
 * The revolver belonged to nobody: sized off net worth and the credit index,
 * priced at a constant over the index, on no lender's book, untouched when the
 * bank that would have written it was rationing or padlocked. A revolver is
 * the most bank-shaped product there is, so it is a bank's now — the firm's
 * operating bank by default (a life company, a conduit and a fund do not
 * write corporate revolvers), pinned the first month it is drawn so that a
 * line does not wander between desks with the deposit account. A line repaid
 * to zero at a failed bank is released, and the next draw is written by
 * whoever the firm banks with then.
 */
export declare function lineLender(s: GameState): Lender | undefined;
/**
 * THE LINE'S COUPON — the short index plus the line spread, through the one
 * price law every desk reads (pricing.ts): wider when the credit window shuts,
 * dearer at a bank short of capital, dearer for a sponsor with a record.
 *
 * It floats off the SHORT index: a revolver is SOFR/prime paper and has no
 * term premium in it. It was priced off the loan index — the term rate fixed
 * mortgages price off — and at a constant 400bp whatever its bank was doing,
 * so the line cost the same at a flush bank in a boom and a broken one in a
 * panic.
 */
export declare function locRate(s: GameState): number;
/**
 * DEBT SERVICE FIRST, THEN THE LINE. Whatever cash is left above next month's
 * scheduled debt service (every mortgage, mezz coupon, the facility and the
 * line's own interest) pays the revolver down.
 *
 * This used to hold back SIX months of debt service, never under $250K, before
 * a dollar reached the line — so a drawn revolver ran at index+400 against a
 * pile of idle cash earning the deposit rate. No treasurer runs a revolver
 * that way: the line can be redrawn tomorrow, so the undrawn commitment IS the
 * liquidity reserve, and cash held against it is pure negative carry. The
 * reserve still exists; it is now held as headroom (parkedOnLine), and the
 * desks that test against it read that headroom.
 *
 * Month-end does this inside `tickLoc`, after every loan has been paid; a sale
 * (or any other cash inflow) calls it at once. Returns dollars repaid.
 */
export declare function sweepLocIdleCash(s: GameState, opts?: {
    announce?: boolean;
}): number;
/**
 * The line is not a constant. A bank sizes a revolver to its covenant AND to
 * its own appetite, and its appetite disappears in exactly the quarter you
 * need the money. Cutting the advance with the credit cycle is what turns a
 * downturn from an inconvenience into a doom loop: values fall, so the room
 * under the leverage covenant falls, so the over-advance gets called, so you
 * sell into the bid you least wanted to hit.
 *
 * This is the single most important thing a levered owner has to survive, and
 * without it the whole game had no way to lose.
 */
/**
 * The line's three sizes, for the screen (playtest M4): `room` under the
 * leverage covenant, `serviceable` what income after the mortgages carries,
 * `floor` the share of equity the relationship floor guarantees. The limit is
 * the lesser of the first two or the floor, whichever is greater; `binding`
 * names which of them set it.
 */
export interface LineSizes {
    room: number;
    serviceable: number;
    floor: number;
    floorShare: number;
    /** What `serviceable` is made of: a year's cash flow after debt service, the line's rate as a fraction, equity in buildings outside the facility, land, and how much of it the bank writes today. */
    free: number;
    rate: number;
    equity: number;
    land: number;
    appetite: number;
}
/** The line's limit — see lineSizing. */
export declare function locLimit(s: GameState, parcels: ParcelTable): number;
/**
 * THE COVENANT, FOR THE SCREEN: gross asset value, the debt ahead of the line,
 * the leverage ceiling today, the limit, and total leverage with the line as
 * drawn — (debt + line) ÷ assets, the ratio the covenant is written on.
 */
export declare function lineCovenant(s: GameState, parcels: ParcelTable): {
    gav: number;
    debt: number;
    lev: number;
    cut: number;
    limit: number;
    leverage: number;
    binding: "leverage" | "cash flow" | "property equity" | "receiver" | "equity";
    sizes: LineSizes | null;
};
/**
 * THE MEMO CROSSES WITH A STEP (RUST_PORT_PLAN.md, the month in Rust). It is module memory, outside the state, and
 * it does not forget a deed's value moving: one deed's tickLoan can leave it for the next deed's. A step run in Rust
 * is handed it and hands back the one it leaves (test/rs-shadow.mjs, test/rs-drive.mjs). [month, cash, line, room]
 * when it is this state's, else null. No rule reads these.
 */
export declare function locMemoOf(s: GameState): [number, number, number, number] | null;
export declare function setLocMemo(s: GameState, m: readonly [number, number, number, number] | null): void;
export declare function locAvailable(s: GameState, parcels: ParcelTable): number;
/**
 * DRAW THE LINE TO COVER A CASH NEED, THEN TAKE THE MONEY.
 *
 * Debt service and shortfalls used to look only at `s.cash`. A firm with an
 * undrawn revolver and a weak building therefore walked into foreclosure with
 * the line sitting unused — the exact wrong-number the owner reported (huge
 * cash flow / liquidity, one property filed on over a payment the firm could
 * trivially fund).
 *
 * Order is the real one: operating cash first, then the line (when allowed),
 * then whatever is still unpaid is unpaid. Workout cures (including covenant
 * equity cures) may draw the line — a sponsor who can reinstate from the
 * revolver does not lose the building. Pass `allowLoc: false` only for true
 * cash-only calls that are not about keeping a deed. LOC draws are NOT booked
 * to `borrowed` — that bucket is mortgage/facility principal; conserve already
 * sees the revolver through `Δloc.balance`. Returns the dollars successfully
 * funded (and already deducted from cash).
 */
export declare function fundCashNeed(s: GameState, parcels: ParcelTable, amount: number, opts?: {
    allowLoc?: boolean;
}): number;
/**
 * WHAT THE FIRM CAN WRITE A CHEQUE FOR TODAY, split into the two places the
 * money comes from.
 *
 * A revolver IS working capital. A sponsor with an undrawn line does not
 * decline to fix a roof, pay a broker, or file a tax appeal because the
 * operating account is thin that month — they draw, they spend, and idle cash
 * sweeps it back down (`sweepLocIdleCash`). Thirty engine actions refused on
 * `s.cash` alone while the line sat open, which is not a difficulty setting: it
 * is the model failing to know its own balance sheet. The risk stays exactly
 * where it was — the draw costs index+400 every month it is out, it shrinks the
 * room left for the next emergency, and an over-advance when values fall is
 * still a default (`tickLoc`). What goes away is a refusal that no real
 * principal would accept.
 *
 * REFUSE with this. SPEND with `fundCashNeed`/`fundAndBook`. Never both for the
 * same dollars in one action — `fundCashNeed` takes the money as a side effect.
 */
export declare function spendable(s: GameState, parcels: ParcelTable, opts?: {
    allowLoc?: boolean;
}): {
    cash: number;
    line: number;
    total: number;
};
/**
 * HOW THE NEXT CHEQUE SPLITS between cash and the line.
 *
 * Same order as `fundCashNeed`: operating cash first, then the revolver, then
 * a shortfall. The desks quote this so a close that draws the line says so
 * before the button is pressed — "you can afford it" is not the same sentence
 * as "you will be $X into the revolver at index+400".
 */
export declare function locDrawFor(s: GameState, parcels: ParcelTable, need: number, opts?: {
    allowLoc?: boolean;
}): {
    cash: number;
    draw: number;
    short: number;
    rate: number;
};
/** How much the firm can fund right now (cash, plus undrawn line when allowed). */
export declare function fundableNow(s: GameState, parcels: ParcelTable, opts?: {
    allowLoc?: boolean;
    /** What can be paid on this building, from the pot that pays for it: the fund's on the fund's. */
    bbl?: string;
}): number;
/**
 * SPEND IT AND BOOK IT, in that order, from cash then the line.
 *
 * `fundCashNeed` moves the money; every dollar it moves still needs a ledger
 * entry or `pnpm conserve` calls it a vanishing. Pairing the two here is what
 * stops a converted refusal site from paying a fee off the books — which is
 * exactly how the balloon-gap cheque stayed invisible for years. Returns the
 * dollars that actually cleared, which is what a caller should amortise,
 * credit or announce; a partial payment books partially and no more.
 */
export declare function fundAndBook(s: GameState, parcels: ParcelTable, amount: number, cat: keyof Omit<BooksYear, "yr">, opts?: {
    allowLoc?: boolean;
    bbl?: string;
    settlesAccrual?: boolean;
}): number;
/** Cover a negative cash balance from the line — same draw tickLoc used to do alone at month-end. */
/**
 * Draw the revolver into cash, in place, up to what is available. Returns
 * the amount drawn. For engine paths that already hold a mutable state (the
 * leasing desk drawing the line its mandate authorised).
 */
export declare function drawLineInPlace(s: GameState, parcels: ParcelTable, amount: number): number;
export declare function coverCashShortfall(s: GameState, parcels: ParcelTable): number;
export declare function drawLoc(s: GameState, parcels: ParcelTable, amount: number): {
    s: GameState;
    err?: string;
};
export declare function repayLoc(s: GameState, amount: number): {
    s: GameState;
    err?: string;
};
export declare function tickLoc(s: GameState, parcels: ParcelTable): void;
