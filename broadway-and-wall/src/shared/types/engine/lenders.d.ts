import type { GameState } from "./types";
import type { DeskPx, LossClass } from "./pricing";
export type LenderKind = "bank" | "life" | "agency" | "conduit" | "fund";
/**
 * WHOSE DEPOSITS THESE ARE — the liability side, which this model did not have.
 *
 * A bank in this game had a loan book and no depositors. It failed AT NOBODY:
 * the regulator walked in on a Friday, the paper went to a receiver, and not
 * one person in the city noticed. That is the half that was missing, and it is
 * the half the owner asked for.
 *
 * `uninsuredShare` is the fact that decides how much a failure hurts, and it is
 * a fact about WHO BANKS THERE rather than about the bank's size. A thrift full
 * of household savings is almost entirely insured and its failure travels by
 * the credit channel — the small businesses who cannot get a working-capital
 * line. A commercial bank full of business operating accounts is badly
 * uninsured, and when it fails payroll does not get made. Silicon Valley Bank
 * was ~94% uninsured in 2023, which is why a bank nobody had heard of nearly
 * took the payroll of half an industry with it; a community thrift runs nearer
 * a third.
 */
export interface Deposits {
    /** Household and business money on the books, in today's dollars. */
    total: number;
    /** Share of it above the insurance limit — see insuredLimit. */
    uninsuredShare: number;
    /** The rate this bank posts for deposits, % a year — what it competes on. See tickDeposits. */
    rate?: number;
    /** Borrowed money funding what deposits do not: FHLB advances, brokered CDs, repo. */
    wholesale?: number;
    /** Cash and securities held against withdrawals. */
    liquid?: number;
    /** Net deposit flow over the last twelve months, as a share of deposits a year ago. */
    flowYr?: number;
    /** Deposits twelve months ago, for flowYr. */
    hist?: number[];
}
/** One charge-off: whose loan, on what, and how it ended. */
export interface LossEntry {
    m: number;
    /** The borrower's name ("You" for the player). */
    borrower: string;
    /** "player", a firm's id, "h:<holder>" for a private owner. */
    id?: string;
    bbl?: string;
    cls: LossClass;
    amount: number;
    how?: string;
}
export interface LenderIncome {
    interest: number;
    funding: number;
    /** Charge-offs less recoveries, at the share this capital bears (a bank's: BANK_CRE_SHARE of each); the whole of them is chargeOffsYr and lossLog. */
    losses: number;
    /** A bank's losses on its loans that are not on property, over a normal year's (under it in a good year: below nought). */
    others?: number;
    opex: number;
    tax: number;
    /** Named loans resolved at a loss (a deed in lieu, the auction, a street failure) — straight to capital. */
    writeOffs?: number;
}
export interface Lender {
    id: string;
    name: string;
    kind: LenderKind;
    /**
     * Everything they have lent, to you and to everyone else: every loan on
     * the record (loanbook.ts — yours, the firms', the private owners', the
     * cranes). Recomputed every month as their sum.
     */
    book: number;
    /**
     * THE OLD ANONYMOUS BOOK, on saves from before the private owners'
     * mortgages were on the record (streetLoans.ts). Retired on the first tick
     * that has them; nothing reads it after.
     */
    anonBook?: number;
    anonDelinq?: number;
    /** The book is the named loans and nothing else (set on the first tick with the private mortgages on the record). */
    namedOnly?: boolean;
    /**
     * LOSS EXPERIENCE BY LOAN TYPE, for pricing: smoothed losses and smoothed
     * balance (36-month), so the rate is losses over balance across a cycle
     * rather than one bad month over a thin book. `lossM` collects this
     * month's charge-offs, less its recoveries, as they are booked (whole, not
     * a bank's share of them).
     */
    lossEw?: Partial<Record<LossClass, number>>;
    balEw?: Partial<Record<LossClass, number>>;
    /** The same two over the last twelve months: every lender's outlook reads them. */
    lossYr?: Partial<Record<LossClass, number>>;
    balYr?: Partial<Record<LossClass, number>>;
    lossM?: Partial<Record<LossClass, number>>;
    /** Every charge-off, against whom, newest first (the last forty). */
    lossLog?: LossEntry[];
    /** The book by loan type, last month: balance, in default, on watch, count. */
    typeBook?: Partial<Record<LossClass, {
        bal: number;
        def: number;
        watch: number;
        n: number;
    }>>;
    /** Its share of the town's new term lending over the last twelve months (a reading, not a price input). */
    wonShare?: number;
    /** This desk's live pricing, as published on econ.deskPx. */
    px?: DeskPx;
    /** The pitch (its price over its sheet) last written to the cause ledger, and that event. */
    pitchNoted?: number;
    pitchWhy?: number;
    /** The cause-ledger event of its most recent charge-off. */
    lossWhy?: number;
    /** Named dollars out, and of them not paying — last month's count, for the statement. */
    namedBook?: number;
    namedDefault?: number;
    /** The equity behind it. Losses come out of here. */
    capital: number;
    /** Share of the book that has stopped paying. */
    delinquent: number;
    /** Realised losses this year, and over the life of the firm. */
    chargeOffsYr: number;
    chargeOffsTotal: number;
    /** Interest earned less funding cost less losses, this year. */
    netIncomeYr: number;
    /** How much they want to lend right now, 0-1. Everything above decides it. */
    appetite: number;
    /** It has been reported as making no new loans (creditnews.rs), until it lends again. */
    shutNoted?: boolean;
    /** Out of the market entirely, and the month it happened. */
    /**
     * The panic surcharge on this desk's funding today, in points, while another
     * desk in town is in receivership. Zero the rest of the time. Stored rather
     * than recomputed so the Research page can show a player exactly what a
     * neighbour's failure is costing the desk they borrow from.
     */
    panicBps?: number;
    failedM?: number;
    /** Months until the franchise lends again under new owners (a bank: a P&A, days to weeks). */
    reopenM?: number;
    /** The month a bank first read critically undercapitalised (12 CFR 6.4: tangible equity 2% of assets or less); cleared when it recovers. */
    criticalM?: number;
    /** The receiver keeps the failed desk's bad paper and sells it down until this month (notes.ts). */
    receiverUntilM?: number;
    /** What they have lent to YOU — the part of the book you are. */
    yours: number;
    /** What it has promised on buildings going up and not yet paid out, its own part of it. */
    promised?: number;
    /** What you owed it and it had promised you, the day its month was struck. */
    youAt?: number;
    /** What it has lent and promised firms and private owners since then, its own part, less what it got back of the loans those paid off. */
    wrote?: number;
    /** What the standing book yields — written over years, repricing only as loans roll. */
    bookYield?: number;
    /** What the money costs THIS month. Deposits lag the index; hot money does not. */
    fundCost?: number;
    /** Capital returned to the owners this year — a bank manages to a ratio, not a pile. */
    divYr?: number;
    /**
     * A NATIONAL DESK'S CALL ON ITS PARENT (parentOf): this month's loans it
     * quoted under the winner's coupon for the whole amount and lost only for
     * want of room, in dollars short. Cleared when the parent answers.
     */
    parentCall?: number;
    /** Capital the parent put in this year. */
    parentYr?: number;
    /**
     * THE INCOME STATEMENT, line by line, this calendar year and the last full
     * one — what the Banks page prints. Net income alone said whether a desk
     * was earning; these say why: interest on the performing book, what the
     * money cost, the losses it booked, the cost of running it, and the tax.
     */
    incYr?: LenderIncome;
    incPrevYr?: LenderIncome & {
        netIncome: number;
        dividends: number;
        chargeOffs: number;
    };
    /** What it earned past its dividends in the year before incPrevYr: a bank's dividends are held to three years' profit. */
    keptPrev2?: number;
    /** Capital ratio, sampled quarterly. The statement's history. */
    capHist?: number[];
    /** What this desk holds against this town, by asset class. Rebuilt monthly by ledger.ts. */
    classBook?: Record<string, number>;
    /** The liability side. See Deposits. */
    dep?: Deposits;
    /** Where the PLAYER's cash sits, if it sits here. */
    playerDeposits?: number;
    /**
     * THE APARTMENT AGENCY'S YEAR: the most it may lend, what it has lent from January to the
     * month's opening and since then, the whole town's lending on apartments,
     * the town's apartment lending in the last six calendar years with inflation out, oldest first, and what the limit
     * running short adds to its rates, in points (engine-rs month/aptcap.rs).
     */
    yearCap?: { cap: number; made: number; since: number; town: number; years: number[]; near: number };
}
/** Who writes construction paper in this town. Defined in types.ts, which
 * imports nothing, so the pro forma (proforma.ts, under value.ts) can name the
 * volume desk without pulling this module into its import cycle. */
import { CONSTRUCTION_LENDER } from "./types";
export { CONSTRUCTION_LENDER };
/**
 * WHAT KIND OF INSTITUTION THIS IS — the constants behind its behaviour, for
 * the Banks page: how it is funded, how much hot money it carries, what it
 * runs at, what it costs to run, what it is taxed, and what it normally earns.
 * Nothing here is new; it is the table every tick already reads, shown.
 */
export declare function lenderConstitution(l: Lender): {
    target: number;
    wholesale: number;
    brittle: number;
    adc: number;
    opexPct: number;
    taxRate: number;
    bookSpread: number;
    normalNim: number;
};
export declare function lenderBlurb(name: string): string;
/** Every distinct lender named on a loan product, in the order they appear. */
export declare function lenderNames(): string[];
/** A desk's ordinary share of the town's property debt (the weights above). */
export declare function bookShareOf(name: string, kind: LenderKind): number;
export declare function initLenders(stock?: Record<string, number>, priceLevel?: number): Lender[];
/**
 * The capital ratio this kind of institution is supposed to run at. A life
 * company at 12% is in trouble and a conduit at 12% is having its best year —
 * so "is this desk impaired" is only answerable against its own target.
 */
export declare function targetCapital(name: string): number;
/**
 * WHO STANDS BEHIND A NATIONAL DESK (2026-12-05), or undefined for a desk
 * whose capital is all there is. The money-centre bank's town desk is one
 * line of a national bank, and the conduit's is a shelf the bond market
 * funds; the game carries only their slice of this town. A slice measured on
 * its own fell into a state it could never leave — its capital paid down with
 * a running-off book until it had no room for one loan, so it wrote none, so
 * its book ran off further (Bowline from month 1, the conduit from year 16,
 * BANKING_COMPETITION_PLAN.md). A parent does not run a line that way: it
 * allocates capital to the loans the line can write at its hurdle and takes
 * back what the line is not using (risk-based capital allocation, RAROC
 * practice at US money-centre banks; CMBS shelves are funded deal by deal).
 * The money-audit counterparty for that capital.
 */
export declare function parentOf(name: string): string | undefined;
export declare function capitalFloor(name: string, kind: LenderKind, priceLevel: number): number;
/**
 * HOW BADLY THIS DESK NEEDS THE MONEY, 0 to 1.
 *
 * Zero at 1.15x their target — comfortable, and they will sell you nothing at
 * a price worth paying. One at 0.30x — the regulator is in the building and
 * they are shrinking the book by any means available, which is where the note
 * desk gets its inventory. Measured over 24,000 lender-months: below target
 * 25.4% of the time, below 0.7x target 5.5%, in receivership 3.1%.
 */
export declare function lenderPressure(l: Lender | undefined): number;
/**
 * A DESK'S PRICE PARTS, published or worked out now: what priceDesks wrote
 * this month, or — for a desk that has not priced yet (a save from before the
 * desks published, a state built without them) — its costs read off its
 * books today with no competitive margin. A desk this town does not have is
 * read off the reference island's.
 */
export declare function deskPxOf(s: GameState, name: string): DeskPx;
export declare function lenderByName(s: GameState, name: string): Lender | undefined;
/**
 * WHAT A LENDER ASKS FOR A BUILDING IT DID NOT WANT.
 *
 * It markets at the mark, and the room's bids find what a forced sale fetches
 * (`bidRound`, a distress listing). It used to interpolate, by the desk's
 * pressure, from the mark toward the LOAN BASIS — which only ever moved the
 * ask when the loan was smaller than the building: an underwater loan's
 * basis is above the mark, so it asked the mark anyway, while a desk owed
 * $128K on an $8.5M block of flats listed it at $128K (measured: lender
 * listings at caps of 39-483%, below the land under them). A lender is owed
 * its debt, not a discount to it; what a building fetches is the buyers'
 * call. (`basis` and `lender` are kept for the callers' loss accounting.)
 */
export declare function reoAsk(_s: GameState, mark: number, _basis: number, _lender: string): number;
/** Capital over book — the one number that decides whether a desk is open. */
/**
 * WHERE YOUR MONEY SITS, AND WHAT HAPPENS WHEN THE DOOR IS PADLOCKED.
 *
 * The firm's cash used to be one abstract number that lived nowhere. It sits
 * at a bank now, and a bank is a thing that can fail — which turns "who do I
 * bank with" from flavour into a decision a real treasurer makes every week.
 *
 * Above the insurance limit you are an UNSECURED CREDITOR of the receiver.
 * You do not lose it all: the receiver sells the assets and pays out over a
 * year or two, historically 60-90 cents on the dollar for uninsured
 * depositors, with an advance dividend early and the rest when the book is
 * cleared. What you lose immediately is the USE of it, which for a developer
 * with a capital call due next month is frequently worse than the haircut.
 *
 * THE REWARD FOR SPREADING DEPOSITS IS AVOIDED LOSS, NEVER YIELD. Every desk
 * pays the same operating-account rate (`depositApy`: the policy rate less
 * DEPOSIT_SPREAD_PCT, the earnings-credit gap commercial balances actually
 * get), so splitting your balance across desks earns nothing extra; it only
 * means a Friday afternoon does not take all of it. That is exactly the trade a real treasurer makes, and it is
 * free until the one week it is not.
 */
export declare function insuredLimit(s: GameState): number;
/** Commercial operating balances price ~100-200bp under fed funds: commercial MMDA 4.01% against a 5.25-5.50% target in May 2024 (Curinos, "Commercial: How To Deal With Declining NIB Deposits", 2024) [S~: MMDA; operating checking and earnings-credit accounts sit 2-4.5pp under]; 150bp, floored at zero. */
export declare const DEPOSIT_SPREAD_PCT = 1.5;
export declare const OPERATING_DISCOUNT_PCT = 0.5;
export declare function depositApy(econ: {
    nat?: {
        policy?: number;
    };
} | undefined, bank?: Lender): number;
export interface CashSplit {
    bank?: Lender;
    sweep: boolean;
    keep: number;
    atBank: number;
    inBills: number;
    insured: number;
    exposed: number;
}
/** Where the firm's cash is today: at the bank (insured / exposed) and in Treasury bills. */
export declare function cashSplit(s: GameState): CashSplit;
/**
 * A MONTH'S INTEREST ON A FIRM'S CASH, and it is one rule for every firm: the
 * operating account (up to the insured limit) at its bank's deposit rate, the
 * rest in Treasury bills through a money fund at sweepApy — the split
 * cashSplit draws, priced. The player's tick books it (sim.ts, logBooks
 * "interest") and every competitor's tick pays it (rivals.ts), so neither side
 * holds idle cash on better terms than the other.
 *
 * The cash is the firm's, not any bank's funding: a bank's deposits are sized
 * off its own book (tickDeposits), so where this money sits moves no bank's
 * balance sheet and no ledger but the firm's own.
 */
export declare function cashInterestMonthly(s: GameState, cash: number, bank?: Lender | undefined): number;
/** Which desk the firm banks with, defaulting to its deepest relationship. */
export declare function bankOf(s: GameState): Lender | undefined;
/**
 * THE ENGINE SAYING "THIS ONE" — re-exported, not reimplemented.
 *
 * There used to be a copy of this here and a byte-identical private copy in
 * swans.ts, each carrying a comment asking for the other to be deleted. The one
 * implementation now sits next to the `Alert` interface in types.ts, which is
 * where both comments said it belonged. This line keeps the existing importers
 * working and is the only thing left of the duplicate.
 */
export { raiseAlert } from "./types";
/**
 * The receiver pays out, eventually. Called once a month from tickLenders.
 *
 * The haircut was booked as `ga` on the Friday and the claim the receiver
 * owes as `bought` (an asset exchanged for cash — see seizeDeposits), so the
 * dividend arriving here is that claim redeemed: `sold`, a balance-sheet
 * movement, not income. Claims from saves made before the claim was booked as
 * an asset have no `seizedM` and still come back as `interest`, which is how
 * they went out, so those books keep closing.
 */
export declare function tickReceivership(s: GameState): void;
export declare function capitalRatio(l: Lender): number;
/** In words, for the panel. `econ` lets a conduit say its bond window is shut. */
export declare function lenderHealth(l: Lender, econ?: {
    creditIdx?: number;
    phase?: string;
}): {
    word: string;
    bad: boolean;
};
/**
 * WHAT THIS DESK WILL DO FOR YOU TODAY, as a multiplier on the advance rate.
 *
 * This is the whole payoff of giving them books. A lender whose capital is
 * intact lends at its stated terms; one that has just eaten losses cuts the
 * advance rate for everybody, and one that is genuinely broken quotes nothing
 * at all. It is not a hidden index — you can read exactly this on Research a
 * quarter before it bites.
 */
/**
 * STAYING POWER, IN ONE WORD — will this desk still be there in a crunch, and
 * still be funding your job when it is half built? Read off the same numbers
 * as lenderHealth (capital against the desk's own target, the share of its
 * book not paying, whether it is quoting at all), collapsed to four words a
 * borrower can choose by. The point is the trade it exposes: the cheapest
 * construction money in a boom often comes from the desk with the least
 * behind it.
 */
export type StayingPower = "solid" | "stretched" | "at risk" | "closed";
export declare function stayingPower(s: GameState, l: Lender): {
    word: StayingPower;
    why: string;
};
export declare function lenderAppetite(s: GameState, name: string): number;
/** The deposit-weighted rate the town's banks are posting — what a depositor shops against. */
export declare function marketDepositRate(s: GameState): number | undefined;
export declare function tickLenders(s: GameState): void;
/**
 * YOUR DEFAULT IS THEIR LOSS.
 *
 * Handing back a building is not a private event — it lands on a specific
 * desk, eats a specific pot of capital, and that desk remembers. A big enough
 * hole moves their capital, their appetite and, if you are large enough
 * relative to them, whether they are still in business.
 *
 * It no longer bumps the delinquency line: a named loan's delinquency is
 * COUNTED off the loan book every month (loanbook.ts) — it was delinquent
 * while it sat in workout, and once it is resolved it is a realised loss,
 * not a delinquent loan. Adding a guessed share on top counted it twice.
 */
export declare function chargeLenderLoss(s: GameState, lender: string, loss: number, who?: {
    borrower: string;
    id?: string;
    bbl?: string;
    cls?: LossClass;
    how?: string;
    why?: number;
}): void;
/**
 * A RECOVERY ON A LOSS ALREADY CHARGED (2026-11-30): money a failed
 * borrower's estate pays a desk after the desk charged the loan off. It comes
 * back into capital the way the loss went out of it (a bank's CRE slice is
 * BANK_CRE_SHARE of the whole bank, as in chargeLenderLoss), and through the
 * month's statement as a loss in reverse, so it pays back the tax the loss
 * saved. The desk's loss experience is net of a recovery in the month of the
 * loss. Returns what the desk took.
 */
export declare function creditLenderRecovery(s: GameState, lender: string, amt: number, from: string, cls?: LossClass): number;
export declare function settleReoSale(s: GameState, li: {
    bbl: string;
    receiverFor?: string;
    reoBook?: number;
    reoLoss?: number;
    reoShare?: number;
} | undefined, price: number): void;
/**
 * THE LONG-RUN LOSS RATE BY LOAN TYPE, % of balance a year — what a desk
 * with no experience of its own prices against, and a third of what every
 * desk prices against. Federal Reserve charge-off rates on bank CRE loans
 * (1991-2019) and FDIC Quarterly Banking Profile series by type: income
 * property ~0.3-0.4% a year through the cycle (peaks near 2% in 1991 and
 * 2010); construction and development ~1% (peak ~5-6% in 2009-10); land worse
 * than construction; mezzanine and transitional bridge paper behind or
 * ahead of the senior book ~1.5% (Trepp/CRE CLO loss histories).
 */
export declare const PRIOR_EL: Record<LossClass, number>;
/** For the Rust port (tools/rs-tables.mjs): the desks' constants, read where they are defined. */
export declare const LENDERS_K: {
    KIND: Record<string, {
        kind: LenderKind;
        capitalRatio: number;
        brittle: number;
        wholesale: number;
        adc: number;
        uninsured?: number;
        parent?: string;
        blurb: string;
    }>;
    LENDING_OPEX_PCT: Record<LenderKind, number>;
    TAX_RATE: Record<LenderKind, number>;
    WHOLESALE_SPREAD: number;
    RISK_WEIGHT: Record<LossClass, number>;
    HURDLE: Record<LenderKind, number>;
    BOOK_SPREAD: Record<LenderKind, number>;
    NORMAL_NIM: Record<LenderKind, number>;
    OPEX_PCT: Record<LenderKind, number>;
    EQUITY_BETA: Record<LenderKind, number>;
    EQUITY_PREMIUM_PTS: number;
    LDR: number;
    LIQ_TARGET: number;
    RATE_PULL: number;
    STICKY: number;
    DE_NOVO_CAPITAL: number;
};
/**
 * ONE DESK'S PRICE PARTS. Funding is measured against the market rate the
 * desk's money is priced off — the short index for a deposit bank (its
 * transfer price: what a dollar of its own funding costs against what the
 * money market charges), the long index for the insurers and the fund — and
 * the part that passes into the quote is its funding against what its OWN
 * mix costs when nothing is wrong, so the rate cycle's effect on every
 * bank's deposits is not a reason for one bank to quote differently from
 * another, and paying up for money, leaning on brokered CDs or a panic
 * surcharge is.
 */
export declare function deskPricing(s: GameState, l: Lender): DeskPx;
/**
 * THE COMPETITIVE HALF OF THE PRICE. Each desk has a share of the town's new
 * term lending it is built to write — its usual share of the market
 * (bookShareOf), which is its origination budget — and it reads two things
 * every month: the share it has actually won over the last twelve months
 * (s.loanTape, counted off the record), and where its rivals are pitching
 * (their price against their sheets, their own costs included).
 *
 *   behind its share  it prices under its rivals, by up to a quarter point
 *                     the further behind it is — the 2005-07 pencil
 *                     sharpening, when every desk was behind on volume —
 *                     BUT ONLY FOR THE LOANS IT CAN CARRY: the undercut is
 *                     scaled by how much of the volume it is short of its
 *                     capital headroom would fund (capital over target, less
 *                     the book it has). Winning uses the headroom up, so the
 *                     undercut fades on its own as the desk fills;
 *   ahead of it       it prices over them as its headroom runs out — a desk
 *                     with capital to spare is happy to grow, one that is
 *                     filling its balance sheet slows itself down;
 *   in between        it holds.
 *
 * And it never pitches below its own ECONOMIC cost on its flagship paper:
 * funding, expected loss, the return its capital needs and its running cost.
 * A desk with dear money cannot buy share with somebody else's cheap money;
 * its pitch stops where its own costs do. (pricing.ts's floor — cash cost
 * without the return on capital — is the harder limit underneath, for a
 * desk rationing its way out of trouble.)
 *
 * A desk short of capital or deposits rations by QUANTITY, not by a price
 * surcharge: its room (capital at target less its book) runs out, it writes
 * nothing it has no room for, and the borrower pays the next desk's price
 * (BANKING_COMPETITION_PLAN.md, "the last dial").
 */
/**
 * THE OPENING PRICES: each desk's costs read off its books, no competitive
 * margin yet — nobody has lent, so nobody is ahead or behind. newGame calls
 * this so the opening's own deals are priced off the desks; it must not touch
 * the usual shares, which are set once the opening book is named (below).
 */
export declare function publishOpeningPrices(s: GameState): void;
export declare function priceDesks(s: GameState): void;
