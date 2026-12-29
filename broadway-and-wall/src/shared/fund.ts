// Moved from src/engine/fund.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.

/**
 * THE MANAGEMENT FEE (CAPITAL_RAISING_PLAN.md §5.3): 1–1.5% a year of
 * commitments through the investment period, then of the capital still
 * invested. Industry convention; 1.25% here [S: Preqin, real estate funds'
 * mean management fee 1.31% in 2024 (1.54% for 2022/23 vintages, 2023)].
 * It is how a fund sponsor
 * survives the J-curve before the promote ever pays — GP income, taxed.
 */
export const FUND_MGMT_FEE = 0.0125;

/** Your own part of a fund, due at its closing (engine-rs month/fundraise.rs FUND_GP_COINVEST). */
export const FUND_GP_COINVEST = 0.03;

/**
 * Preferred return — annual, accrued on contributed capital. [S~: 8% is the
 * modal hurdle in closed-end private funds (Goodwin, fund-terms survey 2024:
 * ~80% of PE funds at 8%, but only 29% of real estate funds); real estate
 * strategies run ~6.5% (debt) to ~8.7% (opportunistic) (AFIRE 2026).]
 */
export const FUND_PREF = 0.08;

/** Promote over pref — GP catch-up share of profits. [S: 20% is the industry-standard carried interest (Preqin Private Capital Fund Terms Advisor 2017: 6% of funds above it, 12% below; Altus Group, real estate fund structures).] */
export const FUND_PROMOTE = 0.20;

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
