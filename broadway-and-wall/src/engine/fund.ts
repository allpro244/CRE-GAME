/**
 * THE FUND — LP capital that is not yours.
 *
 * Second cash account: `s.fund.cash` is vehicle cash; `s.cash` remains GP
 * liquidity. The promote is a transfer between them (combined Δcash = 0), so
 * conserve on (cash + fund.cash) stays honest. See PRINCIPAL_CALLS.md #4 and
 * HANDOFF_PRINCIPAL.md §7.
 *
 * Calibrated industry constants (cited):
 *   pref 8% — typical closed-end CRE preferred return
 *   promote 20% — standard promote over pref
 *   investment period 5y / life 10y — common closed-end shape
 */
import type { GameState } from "./types";
import { cloneState, coShareOn, logBooks, monthLabel, moveFundCash, pnlAdd, repayAdvance, mleg } from "./types";
// Circular (credit -> value -> fund); called only at runtime, after both modules load.
import { locRate } from "./credit";
import { markSponsor } from "./sponsor";
import { money } from "./money";
import { playerTerms } from "./reputation";
import { poolLeft, investorPool, commitLocal, openSources, raiseLegalCost, payRaiseLegal, SOURCE_LABEL } from "./investors";
import { ffAvailable, ffNetwork } from "./syndicate";
// Circular (rivals -> ... -> fund); called only at runtime, after both modules load.
import { firmEntryPitch, RAISE_M, SUCCESSOR_DRY_SHARE } from "./rivals";

/**
 * THE MANAGEMENT FEE (CAPITAL_RAISING_PLAN.md §5.3): 1–1.5% a year of
 * commitments through the investment period, then of the capital still
 * invested. Industry convention; 1.25% here [S: Preqin, real estate funds'
 * mean management fee 1.31% in 2024 (1.54% for 2022/23 vintages, 2023)].
 * It is how a fund sponsor
 * survives the J-curve before the promote ever pays — GP income, taxed.
 */
export const FUND_MGMT_FEE = 0.0125;

/**
 * Preferred return — annual, accrued on contributed capital. [S~: 8% is the
 * modal hurdle in closed-end private funds (Goodwin, fund-terms survey 2024:
 * ~80% of PE funds at 8%, but only 29% of real estate funds); real estate
 * strategies run ~6.5% (debt) to ~8.7% (opportunistic) (AFIRE 2026).]
 */
export const FUND_PREF = 0.08;

/** Promote over pref — GP catch-up share of profits. [S: 20% is the industry-standard carried interest (Preqin Private Capital Fund Terms Advisor 2017: 6% of funds above it, 12% below; Altus Group, real estate fund structures).] */
export const FUND_PROMOTE = 0.20;

/** Investment period (months) of the player's own LPA. Shape: typical closed-end CRE. Competitors' closed-end funds run their mind's period instead (CAPITAL row life[0] [S], rivals.ts rivalPeriodOpen, step 6.07). */
export const FUND_INVEST_M = 60;

/** Fund life (months). [S~: closed-end real estate funds usually run about ten years (Altus Group, "How are real estate funds structured"); IREI sponsor report 2026 puts wind-down at 5-12 years.] */
export const FUND_LIFE_M = 120;

/** GP co-invest as share of commitments: 3.5% average across 1,503 private-equity funds (UNC Institute for Private Capital, "Do GP Commitments Matter?") [S~: private equity, no real-estate-specific figure found; 2-5% practice]. */
export const FUND_GP_COINVEST = 0.03;

/**
 * THE LPs' ANNUAL REVIEW (months). A closed-end fund reports to its LPs at an
 * annual meeting and its advisory committee sits at least once a year, and
 * ILPA's governance principles give a simple majority in interest of the LPs
 * the right to suspend or end the investment period without cause
 * [S: ILPA Principles 3.0 (2019), "Fund governance" — no-fault early
 * termination or suspension of the investment period by a simple majority in
 * interest; ILPA Model LPA (2019)]. The review is once a year, so the vote
 * can come at most once a year. A fund that raised and sat collected five
 * years of fees on commitments before anything looked at it, and was found
 * out only at its year-ten settlement (F10, 2026-11-27: $2,604 a month on a
 * $2.5M fund that bought nothing).
 */
export const FUND_LP_REVIEW_M = 12;

/**
 * HOW FAR THE FUND HAS PUT ITS MONEY TO WORK, as the LPs read it at a review.
 * `deployed` is the equity the vehicle has written into buildings — purchase
 * and construction cheques, recycled proceeds included — off its own ledger:
 * the purchase and day-one build flows, plus the construction draws that
 * settle through the deed ledger (`deedInvested`). Without those a job's
 * draws after day one — about 45% of its equity (dev.ts equityAtClose) — read
 * as not invested, and a fund building out its commitments looked idle.
 * `behindM` is how many months the fund trails an even pace through its
 * investment period: the period is, by definition, the window to commit the
 * fund, so an even pace is the least it can ask [M]. Real pacing is faster —
 * about a quarter of commitments called in year one and half by year two
 * (Takahashi & Alexander, Yale, 2002) — so this reads lenient. The period is
 * this fund's own (`investEndM` − `raisedM`), meaningful until a vote moves
 * `investEndM`. Pure: the desk and the engine read one answer.
 */
export function fundDeployment(f: PlayerFund, month: number): { deployed: number; behindM: number; nextReviewM: number } {
  const fl = f.flows ?? {};
  const deployed = Math.max(0, -(fl.purchase ?? 0) - (fl.build ?? 0) + (f.deedInvested ?? 0));
  return { deployed, ...deploymentPace(f.raisedM, f.investEndM, f.size, deployed, month) };
}

/**
 * THE PACE ARITHMETIC, for any closed-end vehicle — the player's fund and a
 * competitor's (one rulebook, PARITY_PLAN.md §3: the same LPs on the same
 * LPA). `behindM`: months behind an even pace through the period
 * [raisedM, investEndM) at `deployed` of `size`; `nextReviewM`: the next
 * annual review after `month`. Pure.
 */
export function deploymentPace(raisedM: number, investEndM: number, size: number, deployed: number, month: number): { behindM: number; nextReviewM: number } {
  const elapsed = month - raisedM;
  const period = Math.max(1, investEndM - raisedM);
  const behindM = elapsed - period * deployed / Math.max(1, size);
  const nextReviewM = raisedM + FUND_LP_REVIEW_M * (Math.floor(Math.max(0, elapsed) / FUND_LP_REVIEW_M) + 1);
  return { behindM, nextReviewM };
}

/** Would the LPs end a period running at this pace at a review in `month`? A full review cycle behind (lpWouldEndPeriod), inside the period. Pure. */
export function lpWouldEndPace(raisedM: number, investEndM: number, size: number, deployed: number, month: number): boolean {
  if (month >= investEndM) return false;
  return deploymentPace(raisedM, investEndM, size, deployed, month).behindM >= FUND_LP_REVIEW_M;
}

/**
 * WOULD THE LPs VOTE THE INVESTMENT PERIOD OFF AT THIS REVIEW? A full review
 * cycle behind an even pace — the fund has not reached where an even pace
 * would have put it at the LPs' LAST meeting — so the review threshold is the
 * review cadence itself, not a tuned margin. In year one that is a fund that
 * has bought nothing; by year two, under a fifth of a five-year fund. Only a
 * fund still inside its period, with its own ledger (an old save without
 * `flows` cannot say what it deployed), and not already voted.
 */
export function lpWouldEndPeriod(f: PlayerFund, month: number): boolean {
  if (!f.flows || f.deployUnmeasured || f.settled || f.lpEndedM !== undefined) return false;
  return lpWouldEndPace(f.raisedM, f.investEndM, f.size, fundDeployment(f, month).deployed, month);
}

/**
 * THE FUND'S BORROWING CAP — all fund-level borrowing, guarantees and
 * indebtedness, as a share of total commitments [S: ILPA Model LPA (Whole of
 * Fund) term sheet, July 2020, "Borrowing and Guarantees": "the aggregate
 * liability of the Fund with respect to all borrowing, guarantees and
 * indebtedness shall not exceed the lesser of (A) [15]% of the total
 * Commitments and (B) the aggregate amount of Remaining Commitments";
 * Mayer Brown, Fund Finance Market Review (Jan 2020): many strategies run
 * 25-35%, so 15% is the LP-friendly end]. A GP's protective advance is a loan
 * to the partnership — fund indebtedness — so it sits under this cap.
 *
 * Leg (A) only, stated: ILPA's leg (B), remaining commitments, secures a
 * bridge to drawdowns of under six months. The protective advance is repaid
 * from operations and sales ahead of distributions, not from drawdowns, and
 * the vehicle calls every uncalled dollar before it advances (types.ts
 * vehiclePay), so leg (B) would be zero by construction and abolish the
 * advance the owner chose (F19: cash, then a call, then the GP's advance).
 * Property mortgages sit at the deed and are outside the cap, as asset-level
 * non-recourse debt is in real estate LPAs.
 *
 * It was uncapped (2026-11-28): seed 12007's bot fund ran the sponsor's
 * account as its credit line to $2.54M of advances on a $2.5M fund — 101% of
 * commitments — paying its deeds' balloon gaps, and the sponsor's cash fell
 * from $2.46M to $28K. A fund is funded or it defaults (owner, F19): past the
 * cap the vehicle defaults at the month's close (tickFund).
 */
export const FUND_BORROW_CAP = 0.15;

/** The most the vehicle may owe its GP, interest included — FUND_BORROW_CAP of commitments. Pure: the desk, the docket and the engine read one answer. */
export function fundAdvanceCap(f: Pick<PlayerFund, "size">): number {
  return Math.round(FUND_BORROW_CAP * f.size);
}

/** What the GP may still advance before the vehicle reaches its cap. */
export function fundAdvanceRoom(f: Pick<PlayerFund, "size" | "gpAdvance">): number {
  return Math.max(0, fundAdvanceCap(f) - (f.gpAdvance ?? 0));
}

/**
 * A DISCRETIONARY ACTION CANNOT TAKE THE VEHICLE PAST ITS CAP. The LPA forbids
 * the GP to lend the fund more than FUND_BORROW_CAP, so a refinance with a
 * paydown, a payoff, a renovation or a groundbreak on a fund deed that would
 * need a GP advance beyond it is refused. Obligatory bills — debt service, a
 * balloon, a cure, a deposit handed back — are not refused; they take the
 * vehicle to default at the next close. Null when `after` is within the cap or
 * the advance did not rise.
 */
export function advanceCapRefusal(before: GameState, after: GameState): string | null {
  const f = after.fund;
  if (!f || f.settled) return null;
  const was = before.fund && !before.fund.settled ? (before.fund.gpAdvance ?? 0) : 0;
  const now = f.gpAdvance ?? 0;
  const cap = fundAdvanceCap(f);
  if (!(now > cap) || !(now > was)) return null;
  return `The fund cannot pay this: its GP advance would reach ${money(now)} against the ${money(cap)} its LPA allows `
    + `(${Math.round(FUND_BORROW_CAP * 100)}% of commitments). Sell a fund building or call capital first.`;
}

/** An action's result, refused when it would take the vehicle past its cap (advanceCapRefusal). */
export function withinAdvanceCap<R extends { s: GameState; err?: string }>(before: GameState, r: R): R {
  if (r.err || r.s === before) return r;
  const why = advanceCapRefusal(before, r.s);
  return why ? { ...r, s: before, err: why } : r;
}

export interface PlayerFund {
  /** Vintage month. */
  raisedM: number;
  /** Total LP + GP commitments. */
  size: number;
  /** Still uncalled. */
  uncalled: number;
  /** Vehicle cash — second account. */
  cash: number;
  /** Cumulative capital called (LP + GP). */
  called: number;
  /** Cumulative distributions to LPs (ex-promote). */
  distributed: number;
  /** Promote paid to GP to date. */
  promotePaid: number;
  /** Pref accrued unpaid (simplified). */
  prefAccrued: number;
  /** Contributed capital already returned, LP and GP alike. Promote waits for all of it. */
  capReturned?: number;
  investEndM: number;
  lifeEndM: number;
  pref: number;
  promote: number;
  gpCommit: number;
  /** The friends-and-family share of LP commitments: tied up in the vehicle until it settles (syndicate.ts ffAvailable). */
  ffCommit?: number;
  /** Life settled — remaining cash distributed, outcome recorded. */
  settled?: boolean;
  /** True when LPs did not get their capital back. Blocks the next raise. */
  failed?: boolean;
  /**
   * THE EXTENSION. A fund whose life ends with buildings still in it does not
   * vanish on the date: LPAs grant the GP extensions to sell out (two one-year
   * extensions is the market norm). Until this month the vehicle keeps
   * operating and selling; at it, whatever is left is bought in by the sponsor
   * at NAV (see windDownFund in sim.ts).
   */
  extendedTo?: number;
  /**
   * GP ADVANCES OUTSTANDING, interest included. What the sponsor paid for the
   * vehicle's buildings when the vehicle had neither cash nor commitments left
   * to call — an LPA lets the GP advance to protect an investment, and repays
   * it ahead of any distribution. The sponsor's receivable, the vehicle's
   * liability. It bears interest at the sponsor's own line rate (credit.ts
   * locRate), accrued monthly into the balance (tickFund): the price of the
   * money the sponsor puts up, which is its cost of funds. LPAs price a
   * partner's advance at an arm's-length bank rate or the GP's cost of funds
   * [S: Wells Real Estate Fund XII/XIII LP, S-11 (1999): partner loans at a
   * rate no higher than unrelated banks charge for comparable loans; LPA
   * clause sampled by Law Insider, "Loans to the Partnership": the greater of
   * the GP's actual cost of funds or WSJ prime + 200 bp, reset monthly]. It
   * was carried at cost with no interest, which handed the sponsor's money to
   * the LPs and hid what a levered vehicle cost to run (F19, 2026-11-27: a
   * $1.45M advance on a $2.5M fund, free). A rival's vehicle covers the same
   * hole from its own line (rivals.ts), priced by the same arithmetic
   * (rivalDebt.ts lineRatePct), so one rule. See settleVehicleDeedFlow and
   * vehiclePay in types.ts.
   */
  gpAdvance?: number;
  /** The part of `gpAdvance` that is interest accrued and not yet paid — repaid first (types.ts repayAdvance). */
  advInterest?: number;
  /** Interest ever accrued on GP advances, paid or not — the vehicle's cost of the sponsor's money. */
  advInterestTotal?: number;
  /**
   * The month the LPs voted to end the investment period because the fund
   * was not investing (tickFund, FUND_LP_REVIEW_M). Unset while the period
   * runs its course.
   */
  lpEndedM?: number;
  /**
   * The month the vehicle DEFAULTED: its GP advance passed the LPA's borrowing
   * cap (FUND_BORROW_CAP) with no cash and nothing left to call. The LPs
   * removed the GP and wound the fund up; it settles failed (settleFund).
   * Unset on every fund that did not default (and on old saves: one already
   * past the cap defaults at its first close, announced).
   */
  defaultM?: number;
  /**
   * Equity the vehicle put into its buildings through the deed ledger rather
   * than its own purchase and build flows: a job's construction draws after
   * the day-one cheque, and any purchase consideration settled through the
   * sponsor's account (types.ts settleVehicleDeedFlow). Those reach `flows`
   * only as "deed", mixed with rents and repairs, so `fundDeployment` reads
   * them here. Zero at the raise; unset only on a save from before it was kept.
   */
  deedInvested?: number;
  /**
   * THE LEDGER CANNOT SAY WHAT THIS FUND DEPLOYED: a fund saved before
   * `deedInvested` (or before `flows`) that had already put money out. Its
   * construction draws after each day-one cheque went unrecorded, and a
   * finished job leaves no record to rebuild them from, so `fundDeployment`
   * would read a building fund as idle and the LPs' review would end a period
   * that was on pace. Set once by save.ts; the review then leaves that fund
   * alone (an unmeasurable pace is not a slow one). A fund that had deployed
   * nothing is measurable, zero, and keeps its review.
   */
  deployUnmeasured?: boolean;
  /** Last month the vehicle made a scheduled distribution. */
  lastDistM?: number;
  /**
   * Deeds that went to the LPs' liquidating trust in kind at the wind-down —
   * the sponsor could not buy them in. A fund that ends that way was not
   * "raised and returned", whatever its DPI reads.
   */
  inKind?: number;
  /**
   * THE VEHICLE'S OWN LEDGER (2026-10, CAPITAL_RAISING_PLAN.md §0.5). Every
   * dollar into or out of `cash`, by kind, written by `moveFundCash` at the
   * one place each movement happens. `invariants.ts` holds `cash` to the sum:
   * a write that bypasses it is money in the vehicle nobody can account for.
   * Absent on saves written before it; the check skips those.
   */
  flows?: Partial<Record<import("./types").FundFlowKind, number>>;
  /**
   * THE RIGHT-PURSE IDENTITY. `deedTagged` is every owner-side dollar booked
   * against a live fund deed (`logBooks`, signed: + into the owner, − out);
   * `deedSettled` is what the vehicle actually settled for those bookings
   * (`vehicleCollect` / `vehicleReimburse`, GP advances included) and the
   * `purchase` / `sale` flows callers moved directly. They must agree: a
   * fund deed's money landing in the sponsor's account, or the sponsor paying
   * the LPs' bills, shows up as the gap.
   */
  deedTagged?: number;
  deedSettled?: number;
  /** The management fee the LPA signed (a year, FUND_MGMT_FEE at the raise), and what it has paid the sponsor. */
  mgmtFee?: number;
  feesPaid?: number;
}

/**
 * THE SPONSOR'S NOTE ON THE LIQUIDATING TRUST. What the waterfall paid the
 * GP out of an in-kind distribution — the advance (senior), the co-invest's
 * pro-rata share and any promote — is a claim on the trust, not cash: the
 * trust pays it as it sells the buildings. Carried at face in net worth
 * (the trust's assets were marked at NAV the day it was formed) and paid in
 * equal monthly instalments over TRUST_NOTE_M months — a stated
 * simplification of a trust's sell-down, not a calibrated schedule.
 */
export interface TrustNote { balance: number; monthly: number; fromM: number }
export const TRUST_NOTE_M = 12;

/** Two one-year extensions — the common LPA term for a closed-end real estate fund. */
export const FUND_EXTENSION_M = 24;

/** Live vehicle still inside its life (not yet settled). */
export function fundIsLive(s: GameState): boolean {
  return !!s.fund && !s.fund.settled && s.month < s.fund.lifeEndM;
}

/**
 * THE FUND'S SHARE OF THE NEXT PURCHASE (coinvest, 2026-12): the split the
 * player set on the buy screen, 0-1, offered only while the vehicle is live
 * and in its investment period — the test the purchase itself applies. A save
 * from before the split reads the retired `fundPay` flag as 100% or 0%.
 */
export function fundSplitOf(s: GameState): number {
  if (!s.fund || s.fund.settled || s.month > s.fund.investEndM) return 0;
  const v = s.fundSplit ?? (s.fundPay ? 1 : 0);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0;
}

/**
 * THE CHEQUES A SPLIT PURCHASE WRITES. `equity` is the closing equity; the
 * fund's part comes from its cash and then a call on uncalled commitments,
 * the sponsor's from its cash and line (credit.ts fundableNow — the caller
 * passes it). Each source is refused only when it cannot fund its own part.
 */
export function splitCheques(s: GameState, equity: number, split: number, sponsorCanRaise: number): {
  fundPart: number; fromFundCash: number; fundCall: number; sponsorPart: number;
  fundShort: boolean; sponsorShort: boolean; entitled: number;
} {
  const f = s.fund;
  const fundPart = split >= 1 ? equity : split > 0 ? Math.round(equity * split) : 0;
  const cash = f?.cash ?? 0, uncalled = f?.uncalled ?? 0;
  const fundCall = Math.max(0, Math.min(uncalled, fundPart - cash));
  const fromFundCash = Math.max(0, Math.min(fundPart, cash));
  const sponsorPart = equity - fundPart;
  return {
    fundPart, fromFundCash, fundCall, sponsorPart,
    fundShort: fundPart > 0 && cash + uncalled < fundPart,
    sponsorShort: sponsorPart > 0 && sponsorCanRaise < sponsorPart,
    entitled: fundEntitlement(s, equity),
  };
}

/**
 * THE FUND'S FIRST CALL ON A DEAL — the share of a purchase's equity an LP
 * would say was the fund's. A closed-end real-estate fund's LPA gives the
 * vehicle every deal inside its investment mandate while it is investing;
 * the GP may invest its own money in such a deal only alongside the fund,
 * pari passu, and only in what the fund cannot take [S: ILPA Principles 3.0
 * (2019), §2 "Conflicts of interest" — allocation of investment
 * opportunities and GP co-investment disclosed and made pari passu; standard
 * LPA allocation clause, e.g. the ILPA Model LPA (2020) §7.4 "Allocation of
 * investment opportunities"]. The game's fund has no narrower strategy
 * field, so its mandate is every deed the purchase screen would let it fund
 * — any class, any size it can pay for — and its entitlement is the whole
 * deal, less only what its cash and uncalled commitments cannot cover. No
 * negotiated co-invest carve-out is sourced well enough to use, so none is
 * assumed: the GP's commitment already sits inside the fund (gpCommit).
 */
export function fundEntitlement(s: GameState, equity: number): number {
  const f = s.fund;
  if (!f || f.settled || s.month > f.investEndM || !(equity > 0)) return 0;
  return Math.max(0, Math.min(1, (Math.max(0, f.cash) + Math.max(0, f.uncalled)) / equity));
}

/**
 * THE LPs SEE THE ALLOCATION. A purchase in the fund's investment period
 * that gave the vehicle less than its entitlement (fundEntitlement) is a
 * conflict of interest on the record: never a refusal — the GP is free to
 * buy — but a consequence (reputation.ts reads `s.fundConflicts`). Mutates `s`.
 * `entitled` is read before the closing moved any money (fundEntitlement).
 * Returns whether a conflict was recorded.
 */
export function recordAllocation(s: GameState, bbl: string, address: string, equity: number, fundShare: number, entitled: number): boolean {
  // Within a dollar of the entitlement is the entitlement: a split rounded to
  // the slider's step is not a breach.
  if (!(entitled > 0) || fundShare * equity >= entitled * equity - 1) return false;
  (s.fundConflicts ??= []).push({ m: s.month, bbl, address, fundShare, entitled, equity: Math.round(equity) });
  s.news.unshift({
    q: s.month, kind: "warn",
    text: `Allocation conflict · ${address}: your fund was entitled to ${Math.round(entitled * 100)}% of this deal and got ${Math.round(fundShare * 100)}%. `
      + `Its LPs see it in the next report — a GP taking a mandate deal for itself is the conflict ILPA's principles name first.`,
  });
  return true;
}

/** Purchases may draw vehicle cash during the investment period. */
export function fundCanBuy(s: GameState): boolean {
  // Cash in the vehicle or commitments still to call — deals call capital as they close.
  return !!s.fund && !s.fund.settled && s.month <= s.fund.investEndM && s.fund.cash + s.fund.uncalled > 0;
}

/**
 * THE SUCCESSOR-FUND CLAUSE, read on the player's live vehicle — the same
 * clause every competitor's fund signs (rivals.ts maybeSuccessorFunds): no
 * new fund until the current one has invested 75% of its commitments
 * (1 − SUCCESSOR_DRY_SHARE) or its investment period has ended
 * [S: ILPA Principles 3.0 (2019); Proskauer, "Successor Funds" (2021)].
 * `deployed` is the fund's own ledger (fundDeployment), as a rival's is its
 * `fundDeployed`. A fund whose deployment the ledger cannot say
 * (deployUnmeasured) is held to its period. Returns the refusal, or null when
 * the clause lets a successor go on the road. Pure.
 */
export function successorBar(f: PlayerFund, month: number): string | null {
  if (f.settled) return null;
  if (month > f.investEndM) return null;
  const { deployed } = fundDeployment(f, month);
  if (!f.deployUnmeasured && deployed >= (1 - SUCCESSOR_DRY_SHARE) * f.size) return null;
  const need = Math.round((1 - SUCCESSOR_DRY_SHARE) * 100);
  return `Your fund's agreement holds a successor until it is ${need}% invested or its investment period ends (${monthLabel(f.investEndM)})`
    + (f.deployUnmeasured ? "." : ` — it has ${money(deployed)} of ${money(f.size)} in buildings (${Math.floor(100 * deployed / Math.max(1, f.size))}%).`)
    + " Every competitor's fund signs the same clause.";
}

/**
 * WHAT THE INVESTORS THE RECORD OPENS WOULD COMMIT TODAY: friends and family
 * first — the first fund of most emerging managers — then each investor type
 * the band opens (investors.ts openSources), the sponsor's own co-invest on
 * top. Rounded down: the LPs cannot commit more than the sources hold.
 */
function fundSizeNow(s: GameState): { size: number; band: ReturnType<typeof playerTerms>["band"]; sources: ReturnType<typeof openSources> } {
  const band = playerTerms(s).band;
  const sources = openSources(s, band, ffAvailable(s));
  let open = 0;
  for (const src of sources) open += src.left;
  return { size: Math.floor(open / (1 - FUND_GP_COINVEST) / 100_000) * 100_000, band, sources };
}

/**
 * Can the street back a first/next fund? Earned, never a menu — standing,
 * phase, and a minimum track record of realised exits. A yes sends the fund
 * ON THE ROAD (raiseFund); it closes RAISE_M months later (tickFundRaise).
 */
export function fundRaiseQuote(s: GameState): {
  ok: boolean;
  size: number;
  reason: string;
} {
  if (s.fundRaise) {
    return { ok: false, size: 0, reason: `Your fund is on the road: a ${money(s.fundRaise.target)} target, closing ${monthLabel(s.fundRaise.m + RAISE_M)} at what its investors have to commit then.` };
  }
  // A LIVE FUND HOLDS ITS SUCCESSOR BY ITS LPA's CLAUSE (successorBar), as a
  // competitor's does — not until it is wound up.
  if (s.fund && !s.fund.settled) {
    const bar = successorBar(s.fund, s.month);
    if (bar) return { ok: false, size: 0, reason: bar };
  }
  // ONE RULEBOOK (PARITY_PLAN.md): the street takes a fund sponsor's meeting
  // on the same test it applies to a competitor's raise (rivals.ts
  // maybeNewFirm) — there is product to buy, and either levered money pencils
  // or the window belongs to distress capital. No credit-index threshold: the
  // pitch already reads the coupon against the return.
  const street = firmEntryPitch(s);
  if (!(street.product > 0 && street.pitch > 0)) {
    return { ok: false, size: 0, reason: street.product > 0
      ? "Nobody is raising real estate funds here right now: the coupon is over what buildings return, and distress money is not yet in. Competitors cannot raise either."
      : "Nothing has traded here in the last year to put a fund's money into. Competitors cannot raise either." };
  }
  // WHO TAKES THE MEETING IS WHO THE BAND OPENS (fundSizeNow). A failed fund
  // is on the record (reputation.ts) and the network shrinks by what it lost
  // (settleFund).
  const { size, band, sources } = fundSizeNow(s);
  if (!(size > 0)) {
    return { ok: false, size: 0, reason: sources.length === 0
      ? `Nobody backs a blind pool from a sponsor the street reads as ${band}.`
      : `The investors who would back you (${sources.map((x) => SOURCE_LABEL[x.id].toLowerCase()).join(", ")}) have nothing left to put to work this year. Next year's money opens in January.` };
  }
  const prev = s.fund?.settled && !s.fund.failed ? s.fund : undefined;
  const prevDpi = prev && prev.called > 0 ? prev.distributed / prev.called : 0;
  const nth = (s.fundsRaised ?? (s.fund?.settled ? 1 : 0)) + 1;
  // THE QUOTE CARRIES THE CHEQUE. The close refuses without the GP
  // co-invest in cash (a revolver cannot fund a ten-year commitment), and
  // the quote used to say yes regardless — the button lit, the raise failed
  // (81–274 times a run for one bot). Say it here, with the number.
  const gpNeed = Math.round(size * FUND_GP_COINVEST);
  const legal = raiseLegalCost(s, size);
  if (s.cash < gpNeed + legal) {
    return { ok: false, size, reason: `LPs would back a ${money(size)} fund, but the GP co-invest is ${money(gpNeed)} and fund counsel ${money(legal)}, in cash — the line cannot fund a ten-year commitment — and you hold ${money(Math.max(0, s.cash))}.` };
  }
  const road = ` It goes on the road for ${RAISE_M} months (counsel ${money(legal)} now) and closes about ${monthLabel(s.month + RAISE_M)} at what these investors have to commit then, up to ${money(size)}.`;
  return {
    ok: true, size,
    reason: prev
      ? `Fund ${nth}: your last vehicle returned ${prevDpi.toFixed(2)}x, and investors would back ${money(size)} today.${road}`
      : `Investors would back a ${money(size)} fund today.${road}`,
  };
}

/**
 * PUT A FUND ON THE ROAD — one rulebook with a competitor's successor fund
 * (rivals.ts maybeSuccessorFunds). Fund counsel (the LPA, the offering
 * memorandum) is paid now: it is the work that goes on the road. Nothing is
 * committed until the close (tickFundRaise), RAISE_M months on, the time a
 * closed-end real estate fund takes to reach a final close [S~: Preqin Real
 * Estate Spotlight, Aug 2015: 14.2-19.8 months, 2010-2015]. Before
 * (2026-11-30) the player's fund closed the day it was pressed, at the size
 * quoted that day, while every competitor's sponsor spent RAISE_M months on
 * the road and closed at what the pools held then.
 */
export function raiseFund(s: GameState): { s: GameState; err?: string } {
  const q = fundRaiseQuote(s);
  if (!q.ok) return { s, err: q.reason };
  const next = cloneState(s);
  payRaiseLegal(next, raiseLegalCost(s, q.size));
  next.fundRaise = { m: next.month, target: q.size };
  const nth = (s.fundsRaised ?? (s.fund?.settled ? 1 : 0)) + 1;
  next.news.unshift({
    q: next.month, kind: "event",
    text: `You are on the road raising your Fund ${nth}, a ${money(q.size)} target. It closes in ${monthLabel(next.month + RAISE_M)} at what your investors have to commit then.`,
  });
  return { s: next };
}

/**
 * THE ROAD, a month at a time (sim.ts, beside tickFund). A raise in flight
 * dies with the window, as a competitor's does (maybeSuccessorFunds): the
 * LPs who leaned in while buildings out-earned the money do not close once
 * they stop doing so. RAISE_M months after launch it closes (closeFundRaise)
 * at what the open sources hold then, up to the target, or comes off the
 * road without a fund when that is under a quarter of the last fund (the
 * founders' quarter-of-a-close rule rivals.ts closeSponsorFund applies; the
 * target itself for a first fund). THE ENGINE HOLDS ONE PLAYER VEHICLE: a
 * close that falls due while the predecessor is still unwound waits for it
 * to settle (open issue: a second concurrent vehicle needs the vehicles.ts
 * data-model migration). Mutates `s`.
 */
export function tickFundRaise(s: GameState): void {
  const r = s.fundRaise;
  if (!r) return;
  const street = firmEntryPitch(s);
  if (!(street.product > 0 && street.pitch > 0)) {
    delete s.fundRaise;
    s.news.unshift({ q: s.month, kind: "warn", text: "You have shelved your fund raise: the street is not backing real estate funds right now." });
    return;
  }
  if (s.month - r.m < RAISE_M) return;
  if (s.fund && !s.fund.settled) return;
  closeFundRaise(s);
}

/** A FUND COMES OFF THE ROAD (tickFundRaise): commitments, the GP co-invest cheque, the uncalled reserve. Mutates `s`. */
function closeFundRaise(s: GameState): void {
  const target = s.fundRaise!.target;
  delete s.fundRaise;
  const prior = s.fundHistory?.length ? s.fundHistory[s.fundHistory.length - 1].size : target;
  const size = Math.min(target, fundSizeNow(s).size);
  const gpCommit = Math.round(size * FUND_GP_COINVEST);
  if (!(size > 0) || size < 0.25 * prior) {
    s.news.unshift({ q: s.month, kind: "warn", text: `You came off the road without a fund: your investors had committed elsewhere (${money(Math.max(0, size))} against a ${money(target)} target).` });
    return;
  }
  // CASH ONLY, AND ON PURPOSE. Nothing is spent here — the co-invest moves
  // from `s.cash` into `s.fund.cash`, so this is not a cost the revolver can
  // bridge, it is liquidity being CONVERTED into a ten-year locked commitment
  // in a vehicle the GP cannot unwind. A revolver is callable at the bank's
  // option and shrinks with net worth in exactly the quarter a fund is
  // underwater; funding a decade of illiquidity out of it is the duration
  // mismatch that ends firms, and it would let a sponsor with no capital at
  // all raise a vehicle on borrowed skin. Two clean exits and real cash in the
  // account is what the LPs are buying. The vehicle's own purchases are
  // likewise fenced to `fund.cash` in `executePurchase`, for the same reason
  // from the other side.
  if (s.cash < gpCommit) {
    s.news.unshift({ q: s.month, kind: "warn", text: `Your fund did not close: the GP co-invest is ${money(gpCommit)} in cash and you hold ${money(Math.max(0, s.cash))}.` });
    return;
  }
  // First close: call GP co-invest + a quarter of LP immediately into the
  // vehicle; rest sits uncalled.
  const lpCommit = size - gpCommit;
  // CAPITAL IS CALLED AS DEALS CLOSE, NOT PARKED. This called 60% of LP
  // commitments on day one; the vehicle then sat on $30-35M for years while
  // the pref accrued on money that was doing nothing — measured $25.0M of pref
  // owed on one run, and a "success" that returned 1.04x over ten years. A
  // quarter at first close covers fees and the first deal's deposit; every
  // vehicle purchase calls what it needs from the rest (executePurchase). The
  // quarter is a shape choice, not calibrated.
  const uncalledShare = 0.75;
  const lpCalled0 = Math.round(lpCommit * (1 - uncalledShare));
  const gpCalled0 = gpCommit; // GP funds at close
  s.cash -= gpCalled0;
  logBooks(s, "lpCalled", lpCalled0); // LP equity in — not income
  // GP co-invest is a transfer from GP cash into the vehicle — combined
  // liquidity unchanged for the GP chip, but fund.cash rises. Book the LP
  // call only as lpCalled; GP move is cash→fund.cash with no income bucket.
  const fundCash = lpCalled0 + gpCalled0;
  const wasSettled = !!s.fund?.settled;
  s.fund = {
    mgmtFee: FUND_MGMT_FEE,
    raisedM: s.month,
    size,
    uncalled: lpCommit - lpCalled0,
    cash: fundCash,
    flows: { call: fundCash },
    deedTagged: 0,
    deedSettled: 0,
    deedInvested: 0,
    called: lpCalled0 + gpCalled0,
    distributed: 0,
    promotePaid: 0,
    prefAccrued: 0,
    investEndM: s.month + FUND_INVEST_M,
    lifeEndM: s.month + FUND_LIFE_M,
    pref: FUND_PREF,
    promote: FUND_PROMOTE,
    gpCommit,
  };
  // The vehicle's opening balances, legged (money-audit): the LPs' first call
  // and the sponsor's co-invest into its cash, the rest of the LPs'
  // commitments into uncalled. The close now runs inside the month (sim.ts),
  // where the audit reads it, not between months as a button press did.
  mleg(s.fund, "fund", "cash", lpCalled0, "call", "x:lp");
  mleg(s.fund, "fund", "cash", gpCalled0, "call", "x:sponsor");
  mleg(s.fund, "fund", "uncalled", lpCommit - lpCalled0, "commit", "x:lp");
  s.fundsRaised = (s.fundsRaised ?? (wasSettled ? 1 : 0)) + 1;
  // The LPs' commitments come from the sources the band opens, in its order:
  // the network first, then each type's pool. A big sponsor's reach beyond the
  // city (openSources, scaleMult) is national money; only the city's own share
  // is drawn from this year's pool.
  {
    const pool = investorPool(s);
    const band = playerTerms(s).band;
    let rest = lpCommit;
    let ff = 0;
    for (const src of openSources(s, band, ffAvailable(s))) {
      if (rest <= 0) break;
      const take = Math.min(rest, Math.floor(src.left));
      if (take <= 0) continue;
      if (src.id === "ff") ff = take;
      else {
        const city = Math.min(take, poolLeft(s, src.id));
        pool.used[src.id] = (pool.used[src.id] ?? 0) + city;
        if (src.id === "local") commitLocal(s, city);
      }
      rest -= take;
    }
    s.fund.ffCommit = ff;
  }
  // A new vintage buys from the vehicle by default: every mandate deal is the
  // fund's while it invests (fundEntitlement).
  s.fundSplit = 1;
  delete s.fundPay;
  s.news.unshift({
    q: s.month, kind: "event",
    text: `You have closed a $${(size / 1e6).toFixed(0)}M fund — vintage ${monthLabel(s.month)}${size < target ? `, short of its ${money(target)} target` : ""}. `
      + `$${(fundCash / 1e6).toFixed(1)}M is called; $${((lpCommit - lpCalled0) / 1e6).toFixed(1)}M sits uncalled. `
      + `The promote is ${(FUND_PROMOTE * 100).toFixed(0)}% over an ${(FUND_PREF * 100).toFixed(0)}% pref.`,
  });
}

/** Call more LP capital into the vehicle. */
export function callFundCapital(s: GameState, amount: number): { s: GameState; err?: string } {
  if (!s.fund || s.fund.settled) return { s, err: "No fund." };
  const want = Math.round(Math.min(amount, s.fund.uncalled));
  if (want <= 0) return { s, err: "Nothing left to call." };
  const next = cloneState(s);
  const f = next.fund!;
  f.uncalled -= want;
  moveFundCash(f, want, "call");
  f.called += want;
  logBooks(next, "lpCalled", want);
  return { s: next };
}

/**
 * THE WATERFALL, IN THE ORDER EVERY LPA WRITES IT: the pref, then the capital
 * back, and only then the promote on what is left. Pure — what an `amount`
 * would pay each side today, given the fund's state.
 *
 * This used to take the promote on everything after the pref, the LPs' own
 * returned capital included: a fund that sold its first building at cost paid
 * the sponsor 20% of the investors' money back to them. The GP's co-invest is
 * capital like any other and takes its pro-rata share of every tier below the
 * promote.
 */
export function waterfall(f: PlayerFund, amount: number): { pref: number; capital: number; split: number; promote: number; toGpCoinvest: number; toLp: number } {
  let rest = Math.max(0, Math.round(amount));
  const pref = Math.min(rest, Math.max(0, Math.round(f.prefAccrued)));
  rest -= pref;
  const capital = Math.min(rest, Math.max(0, f.called - (f.capReturned ?? 0)));
  rest -= capital;
  const promote = Math.round(rest * f.promote);
  const split = rest - promote;
  const gpFrac = gpCapitalShare(f);
  const toGpCoinvest = Math.round((pref + capital + split) * gpFrac);
  return { pref, capital, split, promote, toGpCoinvest, toLp: pref + capital + split - toGpCoinvest };
}

/**
 * THE SPONSOR'S SHARE OF THE VEHICLE'S CAPITAL — its co-invest over all the
 * capital called. The waterfall pays the co-invest pro rata on every tier
 * below the promote at this fraction, and a pass-through vehicle allocates
 * its taxable income and gains to the sponsor at the same fraction (the
 * LPs' shares are taxed on their own returns, off this book).
 */
export function gpCapitalShare(f: PlayerFund | undefined): number {
  if (!f || !(f.called > 0)) return 0;
  return Math.min(1, f.gpCommit / f.called);
}

/**
 * Distribute through the waterfall. Mutates `s` in place. Returns LP dollars
 * booked to `lpDistributed`; the promote and the co-invest's share move from
 * the vehicle to GP cash, which is a transfer inside the firm.
 */
export function applyDistribute(s: GameState, amount: number): number {
  const f = s.fund;
  if (!f || f.settled) return 0;
  let want = Math.round(Math.min(amount, f.cash));
  if (want <= 0) return 0;
  // A GP advance is repaid before the waterfall sees a dollar — it was a loan
  // to the vehicle, not capital in it.
  const adv = Math.min(want, Math.max(0, Math.round(f.gpAdvance ?? 0)));
  if (adv > 0) {
    repayAdvance(s, f, adv); // interest first, then principal
    moveFundCash(f, -adv, "advRepay");
    s.cash += adv;
    want -= adv;
    if (want <= 0) return 0;
  }
  const w = waterfall(f, want);
  moveFundCash(f, -want, "dist");
  f.prefAccrued -= w.pref;
  f.capReturned = (f.capReturned ?? 0) + w.capital;
  // `distributed` is every dollar to the capital accounts — LP and co-invest —
  // so DPI and the pref base stay on the same footing as `called`.
  f.distributed += w.pref + w.capital + w.split;
  f.promotePaid += w.promote;
  s.cash += w.promote + w.toGpCoinvest;
  // CARRIED INTEREST IS THE SPONSOR'S INCOME WHEN IT IS PAID. The co-invest
  // leg is capital coming home (its share of the income was taxed as the
  // vehicle earned it — sim.ts, January); the promote is new money to the GP
  // and goes on its return for the year. Taxed with the rest of the sponsor's
  // income, where a banked loss can reach it as it would on a real return.
  if (w.promote > 0) s.promoteIncomeYr = (s.promoteIncomeYr ?? 0) + w.promote;
  if (w.toLp > 0) logBooks(s, "lpDistributed", w.toLp);
  return w.toLp;
}

/**
 * AN IN-KIND DISTRIBUTION, THROUGH THE WATERFALL. `nav` is the equity of the
 * deeds the LPs' liquidating trust just took. The GP advance comes back first
 * (it was a loan to the vehicle, not capital in it); the rest runs the
 * waterfall exactly as cash would — pref, capital, then the promote, which a
 * trust that does not clear the pref and the capital simply never reaches.
 * The GP's legs (advance, co-invest share, promote) become a note on the
 * trust; the LPs' legs are booked as distributed. No cash moves here, so
 * nothing is booked to the ledger — the note pays in cash later
 * (`tickTrustNote`). An advance larger than the trust is written off.
 * Mutates `s`.
 */
export function distributeInKind(s: GameState, nav: number): { advance: number; coinvest: number; promote: number; writtenOff: number; total: number } {
  const f = s.fund;
  const out = { advance: 0, coinvest: 0, promote: 0, writtenOff: 0, total: 0 };
  if (!f || f.settled) return out;
  let rest = Math.max(0, Math.round(nav));
  const owed = Math.max(0, Math.round(f.gpAdvance ?? 0));
  out.advance = Math.min(rest, owed);
  rest -= out.advance;
  // Repaid (as a note on the trust), interest first; what the trust cannot
  // cover is written off, interest with it.
  repayAdvance(s, f, out.advance);
  f.gpAdvance = 0;
  f.advInterest = 0;
  out.writtenOff = owed - out.advance;
  if (rest > 0) {
    const w = waterfall(f, rest);
    f.prefAccrued -= w.pref;
    f.capReturned = (f.capReturned ?? 0) + w.capital;
    f.distributed += w.pref + w.capital + w.split;
    f.promotePaid += w.promote;
    out.coinvest = w.toGpCoinvest;
    out.promote = w.promote;
    if (w.promote > 0) s.promoteIncomeYr = (s.promoteIncomeYr ?? 0) + w.promote;
  }
  out.total = out.advance + out.coinvest + out.promote;
  if (out.total > 0) {
    const bal = (s.trustNote?.balance ?? 0) + out.total;
    s.trustNote = { balance: bal, monthly: Math.ceil(bal / TRUST_NOTE_M), fromM: s.month };
  }
  return out;
}

/**
 * THE TRUST PAYS ITS NOTE as it sells. Cash in from outside the firm —
 * the trust's sale proceeds — booked to `sold` (it is real estate sold, by
 * the trust, for the sponsor's account). Mutates `s`.
 */
export function tickTrustNote(s: GameState): void {
  const n = s.trustNote;
  if (!n || !(n.balance > 0) || s.month <= n.fromM) return;
  const pay = Math.min(n.balance, n.monthly);
  n.balance -= pay;
  s.cash += pay;
  logBooks(s, "sold", pay);
  if (n.balance <= 0) {
    s.trustNote = null;
    s.news.unshift({ q: s.month, kind: "info", text: "The fund's liquidating trust has paid off your note — its last building is sold." });
  }
}

/**
 * WHAT THE GP OWNS OF THE FUND TODAY: what the co-invest and the promote would
 * take if the vehicle were wound up at `nav` — the waterfall, applied to the
 * whole of it. This, not the buildings at 100%, is the sponsor's net worth in
 * a vehicle that is mostly other people's money.
 */
export function gpInterestInFund(f: PlayerFund | undefined, nav: number): number {
  if (!f || f.settled || !(nav > 0)) return 0;
  // The GP advance comes back first — the sponsor's receivable, as far as the
  // vehicle's NAV reaches — and the waterfall runs on what is left.
  const adv = Math.min(nav, Math.max(0, f.gpAdvance ?? 0));
  const rest = nav - adv;
  if (!(rest > 0)) return adv;
  const w = waterfall(f, rest);
  return adv + w.promote + w.toGpCoinvest;
}

/** The floor under the vehicle's reserve — the same $250K float as `LOC_CASH_RESERVE` in credit.ts. */
export const FUND_RESERVE_FLOOR = 250_000;

/**
 * THE VEHICLE'S WORKING-CAPITAL RESERVE. What a distribution leaves behind so
 * the fund can pay its own buildings' bills without a call: six months of debt
 * service on its deeds, never under the $250K float — the sponsor treasury's
 * own rule (`operatingReserve`, credit.ts) applied to the other purse. Nothing
 * once the vehicle owns nothing.
 */
export function fundReserve(s: GameState): number {
  let pmt = 0, deeds = 0;
  for (const h of Object.values(s.holdings)) {
    // A co-owned deed's debt service is the vehicle's at its share.
    const share = h.fundOwned ? 1 : coShareOn(s, h);
    if (!(share > 0)) continue;
    deeds++;
    pmt += share * ((h.loan?.monthlyPmt ?? 0) + (h.mezz?.monthlyPmt ?? 0));
  }
  return deeds ? Math.max(FUND_RESERVE_FLOOR, Math.round(6 * pmt)) : 0;
}

/**
 * SCHEDULED DISTRIBUTIONS. A closed-end LPA recycles proceeds only during the
 * investment period; after it, the GP distributes sale proceeds and excess
 * operating cash, quarterly being the ordinary cadence. This was manual only,
 * so a vehicle past its investment period sat on its sale proceeds for years
 * while the pref accrued on capital that had already come home. Mutates `s`.
 * Returns the dollars sent through the waterfall (0 when nothing was due).
 */
export function scheduledDistribution(s: GameState): number {
  const f = s.fund;
  if (!f || f.settled || s.month <= f.investEndM) return 0;
  if ((s.month - f.raisedM) % 3 !== 0) return 0;
  const excess = Math.floor(f.cash - fundReserve(s));
  if (excess <= 0) return 0;
  const before = f.distributed + f.promotePaid;
  applyDistribute(s, excess);
  f.lastDistM = s.month;
  const out = f.distributed + f.promotePaid - before;
  if (out >= 100_000) {
    s.news.unshift({
      q: s.month, kind: "info",
      text: `The fund distributed $${(out / 1e6).toFixed(2)}M to its partners this quarter, as its LPA requires after the `
        + `investment period; $${(Math.max(0, f.cash) / 1e6).toFixed(2)}M stays in the vehicle as its reserve.`,
    });
  }
  return excess;
}

/**
 * Distribute to LPs from fund cash. Pref first, then promote crystallises to
 * GP cash on profits over pref.
 */
export function distributeFund(s: GameState, amount: number): { s: GameState; err?: string } {
  if (!s.fund || s.fund.settled) return { s, err: "No fund." };
  const want = Math.round(Math.min(amount, s.fund.cash));
  if (want <= 0) return { s, err: "The vehicle has no cash to distribute." };
  const next = cloneState(s);
  applyDistribute(next, want);
  return { s: next };
}

/** Charge equity from the vehicle. Mutates `s`. */
export function chargeFundEquity(s: GameState, amount: number): { err?: string } {
  if (!fundCanBuy(s)) {
    return { err: "The vehicle is not buying — investment period closed or no cash." };
  }
  const want = Math.round(amount);
  if ((s.fund?.cash ?? 0) < want) {
    return { err: `The vehicle is short ${money((want - (s.fund?.cash ?? 0)))}.` };
  }
  moveFundCash(s.fund!, -want, "purchase");
  return {};
}

/** Sale / operating proceeds into the vehicle. Mutates `s`. */
export function creditFundCash(s: GameState, amount: number, kind: import("./types").FundFlowKind = "sale"): void {
  if (!s.fund || s.fund.settled) return;
  moveFundCash(s.fund, Math.round(amount), kind);
}

/**
 * Monthly pref accrual, the GP advance's interest, the management fee and the
 * LPs' annual review; at life end, settle remaining cash and record whether
 * LPs got their capital back. A failed vehicle is the second death — you
 * survive, and nobody will back you again.
 */
export function tickFund(s: GameState): void {
  const f = s.fund;
  if (!f || f.settled) return;
  // Pref on net contributed capital still outstanding.
  const netOut = Math.max(0, f.called - f.distributed);
  f.prefAccrued += netOut * (f.pref / 12);
  // THE GP'S ADVANCE CARRIES ITS PRICE: a month of interest at the sponsor's
  // line rate on what the vehicle owes it, added to the balance (unpaid
  // interest compounds, as on any drawn line). See PlayerFund.gpAdvance.
  const owed = f.gpAdvance ?? 0;
  if (owed > 0) {
    const i = Math.round(owed * locRate(s) / 1200);
    if (i > 0) {
      f.gpAdvance = owed + i;
      f.advInterest = (f.advInterest ?? 0) + i;
      f.advInterestTotal = (f.advInterestTotal ?? 0) + i;
    }
  }
  // ...AND THE VEHICLE'S SPARE CASH REPAYS IT. An LPA repays a partner's
  // advance out of the partnership's first available cash, ahead of any
  // distribution: a GP that left its own priced receivable outstanding while
  // the vehicle sat on cash would be charging its LPs for money they did not
  // need. Spare is cash over the vehicle's working reserve (fundReserve) —
  // sale proceeds or a call, since every bill already takes cash first.
  {
    const due = Math.round(f.gpAdvance ?? 0);
    const spare = Math.floor(f.cash - fundReserve(s));
    if (due > 0 && spare > 0) {
      const r = Math.min(due, spare);
      repayAdvance(s, f, r);
      moveFundCash(f, -r, "advRepay");
      s.cash += r;
    }
  }
  // A FUND IS FUNDED OR IT DEFAULTS (owner, F19). What the vehicle owes its GP
  // — interest included, because unpaid interest is indebtedness too — past
  // the LPA's borrowing cap (FUND_BORROW_CAP), after its spare cash has repaid
  // what it can: the vehicle has no cash, nothing left to call, and its GP may
  // not lend it more. It has defaulted. The LPs remove the GP as manager and
  // wind the fund up now — no new deals, no fee to a removed manager (ILPA's
  // model LPA ends the fee at the appointment of a liquidator other than the
  // GP), and the wind-down (sim.ts windDownFund, this same month) takes every
  // deed in kind to the LPs' liquidating trust: the advance is repaid from the
  // trust as far as its NAV reaches and the rest is written off. No grace
  // constant: the test runs at the monthly close, the engine's cadence for
  // every insolvency test, so the advance overshoots by at most one month of
  // obligatory bills. A breach is cured first from whatever the vehicle still
  // has — its cash below the working reserve, then any commitment still
  // uncalled (an LPA's drawdown may repay fund indebtedness) — so a vehicle
  // defaults only when it truly cannot pay its GP down to the cap.
  {
    const over = Math.ceil((f.gpAdvance ?? 0) - fundAdvanceCap(f));
    if (over > 0) {
      const short = over - Math.max(0, f.cash);
      if (short > 0 && f.uncalled > 0) {
        const call = Math.min(short, f.uncalled);
        f.uncalled -= call;
        f.called += call;
        moveFundCash(f, call, "call");
        logBooks(s, "lpCalled", call);
      }
      const r = Math.min(over, Math.max(0, Math.floor(f.cash)));
      if (r > 0) {
        repayAdvance(s, f, r);
        moveFundCash(f, -r, "advRepay");
        s.cash += r;
      }
    }
  }
  if ((f.gpAdvance ?? 0) > fundAdvanceCap(f)) {
    const owed = Math.round(f.gpAdvance ?? 0), cap = fundAdvanceCap(f);
    f.defaultM = s.month;
    f.investEndM = Math.min(f.investEndM, s.month - 1);
    f.extendedTo = s.month;
    s.fundSplit = 0;
    delete s.fundPay;
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `Your fund has defaulted: it owes you ${money(owed)} in GP advances against the ${money(cap)} `
        + `(${Math.round(FUND_BORROW_CAP * 100)}% of commitments) its LPA allows, with no cash and nothing left to call. `
        + `Its LPs have removed you as manager and are winding it up.`,
    });
    return;
  }
  // THE MANAGEMENT FEE, a month of it: on commitments through the investment
  // period, then on the capital still invested. Paid from the vehicle's cash,
  // called from the LPs when the cash is short; the sponsor's income. Within
  // the firm's two purses no cash enters or leaves, so it is on the income
  // statement, not the cash books (conserve reconciles the two purses together).
  // The rate is a term of the fund's agreement, signed at the raise; a fund
  // raised before fees were modelled (an old save) agreed none.
  if (f.mgmtFee && f.mgmtFee > 0) {
    const base = s.month <= f.investEndM ? f.size : netOut;
    const fee = Math.round(base * f.mgmtFee / 12);
    if (fee > 0) {
      const short = fee - Math.max(0, f.cash);
      if (short > 0 && f.uncalled > 0) {
        const call = Math.min(short, f.uncalled);
        f.uncalled -= call;
        f.called += call;
        moveFundCash(f, call, "call");
        logBooks(s, "lpCalled", call);
      }
      const pay = Math.min(fee, Math.max(0, f.cash));
      if (pay > 0) {
        moveFundCash(f, -pay, "fee");
        s.cash += pay;
        // The sponsor's co-invest pays its own share of the fee: what it earns
        // (and is taxed on) is the LPs' share.
        const lpPart = Math.round(pay * (1 - gpCapitalShare(f)));
        pnlAdd(s, "fees", lpPart);
        s.feeIncomeYr = (s.feeIncomeYr ?? 0) + lpPart;
        f.feesPaid = (f.feesPaid ?? 0) + pay;
      }
    }
  }
  // THE LPs' REVIEW (FUND_LP_REVIEW_M). Once a year the LPs look at what the
  // fund has put to work; a full review cycle behind an even pace and a
  // majority ends the investment period (ILPA's no-fault right). From then on
  // the vehicle makes no new deals, the fee runs on capital still invested
  // (the post-period base above), spare cash goes back each quarter
  // (scheduledDistribution), and uncalled commitments stay callable only for
  // what it already owns — the ordinary end of a period, a few years early.
  // A vehicle that owns nothing is wound up on the spot, through the same
  // settlement that stamps a fund failed when it did not return its capital.
  const age = s.month - f.raisedM;
  if (age > 0 && age % FUND_LP_REVIEW_M === 0 && lpWouldEndPeriod(f, s.month)) {
    const d = fundDeployment(f, s.month);
    f.lpEndedM = s.month;
    f.investEndM = s.month - 1; // no new deal from the month of the vote
    const held = Object.values(s.holdings).some((h) => h.fundOwned || coShareOn(s, h) > 0);
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `Your LPs voted to end the fund's investment period: ${money(d.deployed)} of a ${money(f.size)} fund invested in ${age} months, `
        + `${Math.round(d.behindM)} months behind an even pace. No new deals; `
        + (held
          ? `the fee now runs on the capital still invested, and spare cash goes back to the partners each quarter.`
          : `it owns nothing, so it is wound up now.`),
    });
    if (!held) { settleFund(s); return; }
  }
  scheduledDistribution(s);

  const deeds = Object.values(s.holdings).filter((h) => h.fundOwned || coShareOn(s, h) > 0).length;
  // The LPs' calendar, told ahead: two years and one year out from the end of
  // life, with the buildings still to sell.
  if (deeds > 0 && (s.month === f.lifeEndM - 24 || s.month === f.lifeEndM - 12)) {
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `Your fund's life ends ${monthLabel(f.lifeEndM)} with ${deeds} building${deeds === 1 ? "" : "s"} still in the vehicle. `
        + `LPs are paid from sales; anything unsold after any extension you buy at NAV.`,
    });
  }
  if (s.month === f.lifeEndM) {
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `Your fund has reached the end of its life. Remaining vehicle cash is ${money(f.cash)}; `
        + (deeds > 0
          ? `${deeds} building${deeds === 1 ? "" : "s"} still to sell — the LPs grant a ${FUND_EXTENSION_M}-month extension, and anything unsold by ${monthLabel(f.lifeEndM + FUND_EXTENSION_M)} is bought in by you at NAV.`
          : `LPs expect distributions.`),
    });
  }

  if (s.month >= f.lifeEndM) {
    // A vehicle with buildings in it cannot settle on cash alone — that was
    // how the LPs' buildings stayed on the sponsor's books at 100% the day the
    // fund closed. It runs into its extension; sim.ts buys in what is left.
    if (deeds === 0) settleFund(s);
    else if (f.extendedTo === undefined) f.extendedTo = f.lifeEndM + FUND_EXTENSION_M;
  }
}

/** Wind the vehicle: distribute remaining cash, stamp success or the second death. */
export function settleFund(s: GameState): void {
  const f = s.fund;
  if (!f || f.settled) return;
  if (f.cash > 0) applyDistribute(s, f.cash);
  f.settled = true;
  // Commitments not called by the end of its life are released back to the
  // LPs; a wound-up vehicle has nothing left to call.
  mleg(f, "fund", "uncalled", -f.uncalled, "release", "x:lp");
  f.uncalled = 0;
  s.fundSplit = 0;
  delete s.fundPay;
  // DPI on contributed capital. Below 1.0x means LPs lost principal — failed.
  const dpi = f.called > 0 ? f.distributed / f.called : 1;
  // ON THE RECORD (reputation.ts): a realised fund is investor evidence, and
  // Blue-chip needs one.
  (s.fundHistory ??= []).push({ raisedM: f.raisedM, closedM: s.month, size: f.size, called: f.called, distributed: f.distributed, gpCommit: f.gpCommit });
  // The friends and family in the fund keep what it made, and most of those
  // who lost leave (the same rule as syndicate.ts closeSyndication).
  if (f.ffCommit && f.ffCommit > 0) {
    const ffShare = f.ffCommit / Math.max(1, f.size - f.gpCommit);
    const lpCalled = Math.max(0, f.called - f.gpCommit);
    const net = ffNetwork(s);
    if (f.distributed >= lpCalled) net.cap += Math.round(ffShare * (f.distributed - lpCalled));
    else net.cap = Math.max(0, net.cap - Math.round(0.7 * ffShare * lpCalled));
  }
  // A FUND THAT DEFAULTED FAILED, whatever its DPI reads: a vehicle its GP
  // could not fund within its LPA lost its manager, and an in-kind trust's
  // paper NAV is not capital returned. The next raise reads it off the record
  // as it reads every realised vehicle (reputation.ts: the fund's multiple,
  // plus this one credit event), and fundRaiseQuote no longer cites it as the
  // sponsor's last fund. It does not bar a raise by itself (TODO.md).
  const defaulted = f.defaultM !== undefined;
  if (dpi < 1.0 || defaulted) {
    f.failed = true;
    s.fundFailedM = s.month;
    markSponsor(s, "forced", defaulted ? "fund default" : "fund wind-down", Math.max(0, f.called - f.distributed));
    s.news.unshift({
      q: s.month, kind: "warn",
      text: `The fund returned ${money(f.distributed)} against ${money(f.called)} called `
        + `(${(dpi * 100).toFixed(0)}¢ on the dollar)${defaulted ? ` after defaulting on its LPA's borrowing cap in ${monthLabel(f.defaultM!)}` : ""}. `
        + `Recorded on your investor track record.`,
    });
  } else {
    s.news.unshift({
      q: s.month, kind: "deal",
      text: `Fund wound down — LPs received ${money(f.distributed)} on ${money(f.called)} called `
        + `(${dpi.toFixed(2)}x). Promote to the house: ${money(f.promotePaid)}.`,
    });
  }
}

/** Combined liquidity for conserve — GP cash + vehicle cash. */
export function totalLiquidity(s: GameState): number {
  return s.cash + (s.fund?.cash ?? 0);
}
