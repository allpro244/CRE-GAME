import { helperShards, MILESTONES } from "@/shared/sim";
export { helperShards, MILESTONES };
import type { ParcelRecord, ParcelTable } from "@/data/types";
import type { Econ, GameState } from "./types";
import { type GameSetup } from "./setup";
/**
 * HOW LONG AN OFF-MARKET CONVERSATION STAYS ON THE BOOKS.
 *
 * Twelve months, and this is the ONLY place it is written down. The sweep in
 * `advanceMonth` below reads it; so does the countdown the panel prints on a
 * broker's call. It used to be a literal `12` here and a second literal `12` in
 * the parcel panel, which is one quantity with two answers waiting to happen —
 * the row would have gone on counting down to a date the engine had stopped
 * using the moment anybody touched either number.
 *
 * The figure itself is the shelf life of an owner's willingness to talk, not of
 * their price: the ask is repriced or withdrawn much sooner (see the sweep —
 * six months on the number, and immediately if the ground under it moves). A
 * year is how long a principal stays warm to a buyer they have already spoken
 * to before the conversation has to start again from a cold call.
 *
 * It now bounds only a REFUSAL's record. An open number lapses on its own
 * window (acquire.ts approachLastM) and the sweep drops it then; keeping it
 * the full year left a dead price on the desk for nine months.
 */
export declare const APPROACH_LIFE_M = 12;
/**
 * HANG UP ON ONE FILE, without hanging up on the street.
 *
 * "Stop calling me" is a switch on the whole channel — `brokersOff` silences
 * every phone in town — and "Not now" does nothing to the file at all. Neither
 * of those is the ordinary move, which is telling a broker that THIS building
 * is not for you and to ring again with the next one. Without it the only way
 * to clear a call you have already decided against was to wait out the year, so
 * the page carried dead rows and `attentionItems` kept stopping auto-advance on
 * a decision the player had made months earlier.
 *
 * This is exactly the transition the clock performs — the same `delete` the
 * lapse sweep does, up to twelve months early — which is why it needs no new
 * state and no new field. Three things it deliberately does NOT do:
 *
 *   - It does not set `refused`. That flag means the OWNER turned YOU away, and
 *     `acquire.ts` reads it as such. Writing it from a hang-up would put a
 *     refusal on a conversation the owner never had.
 *   - It does not touch `soured` or `insultedUntilM`, the two things that
 *     actually damage a relationship. It cannot: `tickBrokerCalls` skips any
 *     parcel that already carries an approach record, so a building the phone
 *     rings about has no prior memory on it to lose.
 *   - It does not reach past inbound calls. A number YOU went and asked for is
 *     yours to keep until it lapses; there is no broker on the other end of it
 *     to hang up on.
 *
 * The broker may ring about the same building again afterwards, on the same
 * hazard as any other parcel, because the record that was suppressing that is
 * the record you just closed. That is the honest consequence of an early lapse
 * and not a leak: it is what a natural lapse does too.
 */
export declare function hangUpOnCall(s: GameState, bbl: string): GameState;
/**
 * EACH STEP OF A NEW GAME, NAMED (RUST_PORT_PLAN.md group (c), creation). In
 * the game the hook is off and the step runs as written. test/rs-newgame.mjs
 * turns it on to see the state before and after each step and replay the
 * step in Rust (engine-rs creation/). The name is the step's in engine-rs.
 */
export declare const newGameStepHook: {
    on: null | ((name: string, s: GameState, run: () => void) => void);
};
/**
 * A NEW FIRM. `cash0` is the opening bankroll the player chose on the start
 * screen — see START_CASH_CHOICES. It defaults so every existing caller,
 * harness and probe keeps working unchanged.
 */
export declare function newGame(seed: number, parcels?: ParcelTable, cash0?: number, 
/**
 * THE SETUP PAGE'S WORLD (setup.ts). Absent means "no setup was asked
 * for"; DEFAULT_SETUP is bit-identical to it apart from the recorded
 * `s.setup` itself — test/setup.mjs holds that with a state hash.
 */
setupIn?: Partial<GameSetup>, 
/**
 * The map's size preset and lot count, set before the rivals are dealt so
 * `sizeAreaScale` sees the real market (2026-10-13). The app used to set
 * these on the state AFTER newGame, so a Great City opened with a
 * standard island's roster and the opening text called it the standard
 * island. Harnesses pass nothing and keep the unscaled opening.
 */
where?: {
    citySize?: string;
    cityLots?: number;
}): GameState;
/** newGame's two opening lines: the bankroll and the town, then what money costs. */
export declare function openingNews(s: GameState, cash0: number, parcels?: ParcelTable): void;
export declare function listHolderExit(s: GameState, parcels: ParcelTable): void;
/**
 * THE TAPE AS IT STANDS, RE-READ EACH MONTH (refreshListings): what is on it
 * before anybody new comes to market.
 */
export declare function repriceTape(s: GameState, parcels: ParcelTable): void;
/**
 * THE DEFAULTS' LISTINGS (refreshListings): a firm's loan past its cure
 * period sold by its lender, a private owner in default selling ahead of the
 * court.
 */
export declare function listDefaults(s: GameState, parcels: ParcelTable): void;
/**
 * THE OWNERS' REVIEWS (refreshListings): the maturity window's sales ahead of
 * the balloon, the holders' works delivered, what holdings reveal, and each
 * private owner's review of its buildings.
 */
export declare function listReviews(s: GameState, parcels: ParcelTable, bbls: string[], opening: boolean): void;
/** THE DENOMINATOR EFFECT'S SALES (refreshListings; holderAlloc.ts rebalanceSales), the month's. */
export declare function listRebalance(s: GameState, parcels: ParcelTable, bbls: string[]): void;
export declare function refreshListings(s: GameState, parcels: ParcelTable, bbls: string[], opening?: boolean): void;
export declare function landSales(s: GameState, parcels: ParcelTable, bbls: string[], listed: Set<string>): void;
/**
 * PUT THE CUT LOTS BACK: every recorded split into the parcel table and the BBL list, in place, IN THE ORDER
 * THEY WERE CUT (s.cutOrder). Idempotent and a pure function of the state.
 *
 * The order is the point. The BBL list is the order every loop in the engine
 * walks the town, and for a BBL past 2^32 (all cut lots) the parcel table's
 * own key order is its insertion order too. A live game appends each plat's
 * lots the month its streets finish; the per-kind materializers walk their
 * records in the order they were FILED. (Measured on the 100-year runs of the
 * removed region map: a reload that rebuilt the same parcels in a different
 * order diverged within twelve months.) Saves from before the log replay by
 * kind, as before.
 */
/**
 * A LOAD PATH'S CUTS (the page's load, a save resumed, the worker's table): by the Rust engine where one is installed
 * (engineSwitch.cuts: Rust's table is the table of record and this one is filled from it), else by `restoreCuts`.
 */
export declare function restoreCutsHere(s: GameState, parcels: ParcelTable, bbls?: string[]): string[];
export declare function restoreCuts(s: GameState, parcels: ParcelTable, bbls?: string[]): string[];
/**
 * CORES BESIDE THE MONTH'S OWN (option 2 step 1, ENGINE_SPEED_OPTIONS.md).
 * The engine never talks to a worker: whoever runs the month hands it this,
 * and the month asks it for work whose answer it would otherwise compute
 * itself, the same numbers either way. `n` helpers; `landPrices` prices a
 * shard of lots on a copy of the land market (value.ts landPricesFor) and
 * resolves null if the helper cannot answer (the lots are then priced when
 * read, as without helpers). state/simWorker.ts is the browser's;
 * tools/month-helpers.mjs is the harnesses'.
 */
export type MonthHelpers = {
    n: number;
    landPrices(i: number, recs: ParcelRecord[], econ: Econ): Promise<Float64Array | null>;
};
export declare function closeExchanges(s: GameState): void;
/** The firm's own month: its overhead, the mid-year notice of a plan unfunded, and what its cash costs or earns. */
export declare function chargeFirmMonth(s: GameState, parcels: ParcelTable): void;
/** Stale off-market asks lapse, on time and on price. */
export declare function expireApproaches(s: GameState, parcels: ParcelTable): void;
/** January: the desks' loan scale, the assessor's roll on the firm's deeds, and last year's income tax. */
export declare function yearEndTax(s: GameState, parcels: ParcelTable): void;
/** The month's mark: GAV for next month's overhead, the net worth on the record (portfolioMark). */
export declare function markMonth(s: GameState, parcels: ParcelTable): number;
/** How long since anybody was at the door, and the century passed. */
export declare function quietDeskAndCentury(s: GameState): void;
/** The month's news trimmed, and deeds that left the book take what was tied to them: a leased fee, an assembled site's lots, a workout file, the deed's ledger. */
export declare function closeDeedsMonth(s: GameState): void;
/** The insolvency clock: the months underwater, the creditors' seizures from six months, the end at two years (not in a sandbox). */
export declare function insolvencyMonth(s: GameState, parcels: ParcelTable): void;
/** Liquidity, not solvency: twice a year, cash and line too thin to sign the leases waiting on empty floors. */
export declare function liquidityNotice(s: GameState, parcels: ParcelTable): void;
/**
 * EACH MONTH STEP THAT HAS A RUST PORT, NAMED (RUST_PORT_PLAN.md phase 3). In
 * the game the hook is off and the step runs as written. test/rs-shadow.mjs
 * turns it on to run every such step in Rust too, on the state the step
 * really meets in the month, and to say at which step the two first differ.
 * The name is the step's in engine-rs (month/mod.rs).
 */
export declare const monthStepHook: {
    on: null | ((name: string, s: GameState, run: () => unknown, args?: () => unknown) => unknown);
};
/**
 * THE PLAYER'S DEEDS, ONE MONTH: each building's income, its loans (tickLoan), the books, the lease-up reserve, a
 * partner's share, the quarter's report on the asset, and the month's cash into the account. One step of the month
 * (RUST_PORT_PLAN.md: every block of tickMonthSteps a named step).
 */
export declare function holdingsMonth(s: GameState, parcels: ParcelTable): void;
/**
 * AFTER THE DEEDS: the facility's month, the line covering a negative account, and the one notice that the line is
 * paying the notes. `drawnAtOpen` is what the line had drawn as the month opened.
 */
export declare function debtClaims(s: GameState, parcels: ParcelTable, drawnAtOpen: number): void;
/**
 * WHERE THE MONTH IS STILL TYPESCRIPT (RUST_PORT_PLAN.md phase 2: the state lives in Rust between ported steps).
 * A month driven by Rust keeps the state in Rust across consecutive viaRs steps and hands it back only where
 * TypeScript runs: inside viaTs, and between monthMark(s, "ts") and monthMark(s, "rs"). So every line of the
 * month that reads or writes the state outside a viaRs step must sit in one of those, or it reads a stale
 * state (test/rs-gaps.mjs fails on a change between two steps that no mark covers). When a stretch is ported,
 * its viaTs becomes a viaRs and its marks go.
 */
export declare const monthMarkHook: {
    ts: null | ((name: string, s: GameState, run: () => unknown) => unknown);
    mark: null | ((s: GameState, at: "rs" | "ts") => void);
};
export declare function viaTs<T>(name: string, s: GameState, run: () => T): T;
export declare function advanceMonth(prev: GameState, parcels: ParcelTable, bbls: string[], adjacency?: Record<string, string[]> | null): GameState;
/**
 * THE MONTH IN THE NATIVE ENGINE (RUST_PORT_PLAN.md phase 6; engine/nativeMonth.ts): the page's part of a month the
 * desktop app's native engine runs. The whole month is Rust now (runner.rs MONTH: the prologue, the set-up, every
 * step), so the page keeps only its own module memory: `openMonthNative` points the firms' views at the town's
 * adjacency (setRivalAdjacency, as the month's set-up does in TypeScript), and `closeMonthNative` drops the month's
 * views on the state that comes back. Null: the game is over and the month does not run.
 */
export declare function openMonthNative(prev: GameState, adjacency: Record<string, string[]> | null): GameState | null;
export declare function closeMonthNative(s: GameState): void;
/**
 * `advanceMonth` with helpers (MonthHelpers): the same month. `owned`: the
 * caller hands the state over and never reads it again (the sim worker's copy,
 * fresh off postMessage), so the month runs on it in place instead of on a
 * copy of it — the copy is ~3.5% of a late giant month and changes no number,
 * as a run of months on one copy (advanceUntilAttention) shows.
 */
export declare function advanceMonthWith(prev: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, h: MonthHelpers | null, owned?: boolean): Promise<GameState>;
/**
 * A MONTH STARTS WITH NO VIEWS (competitor rebuild step 6.01). A Month click
 * ticks a fresh copy of the state, so nothing kept on the last copy reaches
 * the new month; a Year or Skip click (advanceUntilAttention) ticks one copy
 * in place, where a view built after the last month closed (the stop rule
 * reads the town) or kept on the copy for longer than its month would. Two
 * were: the names firms in town go by (leasing.ts namesInUse, kept on the
 * economy and only ever added to, so a span still counted the names of firms
 * that had left: seed 12007, month 10, a new firm took another name than
 * ten Month clicks gave it) and the blocks' skyline (value.ts corniceDatum,
 * the first month's for the whole span). On a fresh copy each drop finds
 * nothing, so a Month click is unchanged (test/span-months.mjs).
 */
export declare function freshMonthViews(s: GameState): void;
/** freshMonthViews' module memory alone (no value of the state): what a driver that runs the step in Rust still drops here (rsDrive.ts). */
export declare function forgetMonthMemory(s: GameState): void;
export declare function checkMilestones(s: GameState, nw: number): void;
/**
 * YOUR BOOK, NOT THE CITY'S CYCLE.
 *
 * Market phase is a city fact. A firm can drown in an expansion — measured in
 * playthroughs as hundreds of months labelled boom while the LOC ate the
 * firm. The HUD must not rename the cycle; it must say the book is in trouble
 * next to it.
 */
export declare function firmBookStress(s: GameState): {
    label: string;
    bad: boolean;
    title: string;
};
/**
 * Cash movement on the Advance toast. The printed grain is $0.01M; a $1k
 * cutoff still rounded to "−$0.00M" for any quiet month that moved $1k–$5k.
 */
export declare function monthCashBit(dCash: number): string;
/**
 * An item the principal has to look at. `lastM`, when set, is the LAST MONTH
 * THE PLAYER CAN STILL ACT on it — a letter lapses the month its `expiresM`
 * arrives, an offer is good through its `expiresM`. Items with a deadline stop
 * Year / Skip in that month rather than the month they arrive; see
 * `shouldStopFor`.
 */
export type AttentionItem = {
    key: string;
    label: string;
    lastM?: number;
    /** Worth seeing on the docket, but not a decision: never stops the clock. */
    soft?: boolean;
    /**
     * SOMETHING YOU OWN IS BEING TAKEN. A lender has filed or wants a cure, a
     * payment is missed, a balloon is close with no takeout, the facility is
     * called, the account is under water. These stop the clock in every mode,
     * sort first, and get their own alarm in the UI — a foreclosure must never
     * read like a broker's call.
     */
    critical?: boolean;
    /** What it costs, $, for a list that adds several up (parts due), and how much of that is for jobs that do not earn it back. */
    cost?: number;
    lose?: number;
    /** A loan that renews by itself: the rate it would sign today, and the cash that takes. */
    renews?: { ratePct: number; cash: number };
};
export declare function attentionItems(s: GameState, parcels?: ParcelTable | null): AttentionItem[];
/**
 * THE END OF THE EXTENSION. Whatever the vehicle still owns is bought in by
 * the sponsor at NAV — the building's mark less its debt, the same equity
 * portfolioMark counts — which is what a GP-led continuation is: the LPs are
 * cashed out at a value, not handed a building. The price goes into the
 * vehicle and out through the waterfall, so the sponsor's net worth moves by
 * exactly the share of the LPs' capital it had not earned, not by the whole of
 * the LPs' buildings (the fault this closes: settlement used to leave the
 * vehicle's deeds on the sponsor's books at 100% and pay the LPs from cash
 * alone — measured $5.00M → $10.72M of sponsor net worth in one month).
 *
 * A deed the sponsor cannot pay for, from cash and the line, goes to a
 * liquidating trust in kind: the LPs take it with its mortgage, it leaves the
 * book, and the GP's promote on it is waived — which is how a sponsor who
 * cannot finish closes a fund.
 */
export declare function windDownFund(s: GameState, parcels: ParcelTable): void;
/** Exported for the UI's continuous play, which must stop on exactly what Yr / Skip stop on. */
/**
 * The attention keys that are someone OFFERING the firm something rather
 * than something the firm already owns coming due. See stopRule.
 */
export declare const OPPORTUNITY_KEYS: Set<string>;
export declare function opportunitiesStop(s: GameState): boolean;
/**
 * THE STOP RULE AS DATA (RUST_PORT_PLAN phase 5): everything the rule keeps from the month the run began, so the
 * rule can be saved, handed across, and evaluated by Rust (engine-rs attention.rs `stop_at`) as well as here.
 */
export interface StopRuleData {
    /** The cards already seen and put off (absent: none given). */
    seen?: string[];
    /** The docket's keys when the run began. */
    before: string[];
    /** The dated items already due when the run began. */
    dueAtStart: string[];
    /** GameState.clockStops when the run began. */
    mode?: GameState["clockStops"];
    /** The alerts that stop the clock (a swan, the Fed, `Alert.stops`) already raised when the run began. */
    swansBefore: number[];
    /** Contracts to buy with a deposit down: the building, and the month the deposit goes if it has not closed. */
    deposits?: [string, number][];
    /** Tax-free swaps with a tax at risk worth a card: the building sold, and the month the tax is taken. */
    swaps?: [string, number][];
}
export declare function stopRuleData(s: GameState, parcels: ParcelTable, seen?: ReadonlySet<string> | readonly string[]): StopRuleData;
/**
 * What stops the run in the month `cur` reached, on the rule's data.
 *
 * WHAT STOPS THE CLOCK (GameState.clockStops). Absent (and the retired
 * "money") is the standard rule: only items where not answering costs the
 * firm something it already has — a balloon, a sweep, a lapsing tenant, a
 * capital call, a workout. The opportunities (a listing, a first look, a
 * broker's call, a bid, a book for sale, a loan for sale) wait on the
 * docket; missing one costs nothing you own, and stopping for them buried
 * the stops that did. "opportunities" lets those stop it too; "everything"
 * adds the soft notices. A critical item stops it in every mode.
 */
export declare function stopAt(rule: StopRuleData, cur: GameState, parcels: ParcelTable): AttentionItem | undefined;
/**
 * `seen`: attention keys the player has already been shown on a card and put
 * off ("Not now" on a tenant's letter). The card was the interruption; the
 * clock does not stop a second time for the same letter at its deadline. The
 * item stays on the docket, in Next due and on the map. Critical items stop
 * regardless. (The rule is data, `stopRuleData`; this is it evaluated by `stopAt`.)
 */
export declare function stopRule(s: GameState, parcels: ParcelTable, seen?: ReadonlySet<string> | readonly string[]): (cur: GameState) => AttentionItem | undefined;
export declare function advanceUntilAttention(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number, seen?: readonly string[]): {
    s: GameState;
    months: number;
    reason: string | null;
    key?: string;
    critical?: boolean;
};
/**
 * Same as `advanceUntilAttention`, but yields to the browser between months so
 * a Year / Skip click cannot freeze the tab for the whole run. Harnesses keep
 * using the sync form.
 */
/** `advanceUntilAttention` with helpers (MonthHelpers): the same months, the same stop. `owned` as advanceMonthWith. */
export declare function advanceUntilAttentionWith(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number, seen: readonly string[] | undefined, h: MonthHelpers | null, owned?: boolean): Promise<{
    s: GameState;
    months: number;
    reason: string | null;
    key?: string;
    critical?: boolean;
}>;
export declare function advanceUntilAttentionAsync(s: GameState, parcels: ParcelTable, bbls: string[], adjacency: Record<string, string[]> | null, cap: number, yieldEvery?: number): Promise<{
    s: GameState;
    months: number;
    reason: string | null;
    key?: string;
    critical?: boolean;
}>;
/**
 * PROPERTY CASH FLOW / MONTH — deeds only.
 *
 * Ground rent on a leased fee is deed income (see `ownedMonthlyNoi`). Mortgages
 * on those deeds are deducted. Construction interest, the portfolio facility
 * and the revolver are firm capital costs and live in `portfolioMonthlyCF`.
 */
export declare function portfolioPropertyMonthlyCF(s: GameState, parcels: ParcelTable): number;
/**
 * FIRM CASH FLOW / MONTH — property CF less construction interest, facility
 * and the revolver. The header annualises this. Name used to say "quarterly";
 * the tick has always been monthly.
 */
/**
 * THE OFFICE, BY THE MONTH: a fixed base plus ~30bps of gross asset value. The
 * one number `advanceMonth` charges as G&A and the top bar subtracts — see the
 * long note where the tick charges it.
 */
/** The closing costs of `n` buildings (or lots) bought together at this price: the reports and the lawyer on each, and title insurance (closingcost.rs). */
export declare function closingCosts(s: GameState, price: number, n: number): number;
/** What a building bought at this price adds to the firm's own G&A, a year, before the staff it takes (nextBuildingStaffYr). */
export declare function gaAddedYr(price: number): number;
/** What your asset managers cost a year for one more building, whatever its size: 0 while you look after them yourself (staff.rs). */
export declare function nextBuildingStaffYr(s: GameState, parcels: ParcelTable): number;
/** What one more closing costs in your buying staff's time: 0 for the first few in twelve months, which are your own work (staff.rs). */
export declare function nextClosingStaff(s: GameState, parcels: ParcelTable): number;
/** What starting one more construction job adds to your staff cost a year. */
export declare function jobStaffYr(s: GameState): number;
/** What a building takes off your G&A a year by standing in a district where you run others: one you have, or would buy. */
export declare function gaSavedYr(s: GameState, parcels: ParcelTable, bbl: string): number;
export declare function firmOverheadMonthly(s: GameState, parcels: ParcelTable): number;
export declare function portfolioMonthlyCF(s: GameState, parcels: ParcelTable): number;
/** The free rent in this month's cash flow, your share: `mo` what the month is short by, `left` the rent still to be let off, `until` the month it all ends. */
export declare function portfolioFreeRent(s: GameState, parcels: ParcelTable): { mo: number; left: number; until: number };
/** @deprecated Name lied — returns a monthly figure. Prefer `portfolioMonthlyCF`. */
export declare const portfolioQuarterlyCF: typeof portfolioMonthlyCF;
/** @deprecated Name lied — the tick is monthly. Prefer `advanceMonth`. */
export declare const advanceQuarter: typeof advanceMonth;
export declare function firstListings(s: GameState, parcels: ParcelTable, bbls: string[]): GameState;
export type { ParcelRecord };
/**
 * THE CITY'S STOCK BY VINTAGE, once a year: the sf-weighted mean year built
 * of every standing building, per use, with the deliveries on `s.built`
 * read over the static table. What the building score's competitiveness is
 * measured against — Class A is relative, and a new tower next door moves
 * everybody else down. BUILD_CLASS_PLAN.md.
 */
export declare function stampStockVintage(s: GameState, parcels: ParcelTable): void;
/** A FORECLOSURE WAVE IS NEWS (2026-10-15): a quarter in which the desks take back a run of buildings is said once (the month's step, sim.ts). Mutates `s`. */
export declare function distressWaveNews(s: GameState): void;
/**
 * THE PLAYER'S TENANTS ARE THE CITY'S TENANTS (2026-10-14). The city's
 * occupied space is one finite pool of space users per class, and the
 * player's buildings are part of the stock it fills — but the player's
 * tenants lived in a second ledger: a signing only dented the looking pool,
 * the dent refilled in six to nine months, and after two years the player's
 * leasing sat ON TOP of the city's occupancy instead of being taken from it.
 * Measured: 138k sf of office signed by the player took 9.6k sf from the
 * street; flats, pre-lets and build-to-suit anchors took nothing at all; and
 * the city model went on counting the player's empty floors as let at the
 * market rate. So each month the player's actual occupied space by class —
 * named suites, and the flats' occupancy — is counted here, and tickEcon
 * moves the city total by its change and keeps the street out of the
 * player's empty floors. A tenant who signs with the player is one the
 * street does not get; one who leaves is a searcher again.
 */
export declare function playerSpace(s: GameState, parcels: ParcelTable): NonNullable<GameState["econ"]["playerNow"]>;
