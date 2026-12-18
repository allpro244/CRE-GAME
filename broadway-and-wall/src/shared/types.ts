// Moved from src/engine/types.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { BuiltClass, StartCash } from "@/shared/engineTypes";

export const BUILT_CLASSES: BuiltClass[] = ["office", "retail", "multifamily", "industrial"];

 // C, B, A
export const CREDIT_LABEL = ["C", "B", "A"];

/**
 * WHAT YOU START WITH, AND IT IS A CHOICE NOW.
 *
 * The game shipped one number, $6M, which made the opening the same opening
 * every time. These three are different games rather than three difficulty
 * settings, which is the distinction CLAUDE.md draws: the money does not scale
 * anything, it decides how many mistakes you get before overhead eats you.
 *
 * The scale that makes them mean something: firm overhead measured $57K/yr at
 * the start and $131K by year seventeen, and a small building trades around
 * $0.5-2.5M. So $1M is one building outright or two levered with almost no
 * reserve; $5M is a real first fund with room to be wrong once. $10M and $20M
 * are institutional openings: enough to begin with a diversified book, but
 * still finite capital rather than a sandbox. An idle firm with $6M went
 * insolvent in year fifteen on overhead alone — at $1M it has closer to five,
 * which is why this is a starting choice and not a slider.
 *
 * [K: judgement, no source found — the player's opening bankroll is a game
 * setup choice, not a fact about the world.]
 */
export const START_CASH_CHOICES = [
  1_000_000,
  2_500_000,
  5_000_000,
  10_000_000,
  20_000_000,
] as const;

/** [K: judgement, no source found — the default of the game setup choice above.] */
export const DEFAULT_START_CASH: StartCash = 2_500_000;

/**
 * THE CALENDAR HAS TO AGREE WITH THE PRICE TABLE.
 *
 * Reported: office rents reaching $2,000/sf by 2060. Measured over five seeds
 * at year 60 the quoted office rent runs $258-721 median and $386-1,122 at the
 * top — so $2,000 is the tail rather than the middle, but the direction of the
 * complaint is right and the reason is not the rent model.
 *
 * IN REAL TERMS THE MODEL IS CORRECT. Deflated by the engine's own CPI, the
 * dearest office in town at year 60 runs $111-220/sf across those seeds, which
 * is exactly where prime office sits in life. Real growth is about 1.2% a year
 * and inflation is 2-3%. Neither is aggressive; sixty years of compounding is.
 *
 * Every constant in this engine is calibrated against OBSERVED 2024 data and
 * says so — RENT_BASE cites JLL 2024 and Providence Class A asks, HARD_COST
 * cites current build costs. The campaign clock nevertheless opens in January
 * 2000: that is the fiction the game is written in (a century from the
 * millennium, the package README, the century harnesses). Nominal dollars are
 * therefore today's market wearing a 2000 date — a known labelling tension,
 * kept because the owner wants the century to read 2000→2100 and every stray
 * `2000 + month/12` copy in the tree agrees. Age maths and the month label
 * both read this single constant.
 *
 * Saved games carry a month index, not a year, so they reopen fine — the same
 * month simply prints against whatever START_YEAR is now.
 */
export const START_YEAR = 2000;

/** Money-market fund expense ratio: 0.22%, the asset-weighted average for 2023 (ICI Research Perspective vol. 30 no. 2, "Trends in the Expenses and Fees of Funds, 2023", March 2024; 10th-90th percentile 0.12-0.70%) [S]. */
export const MMF_EXPENSE_PCT = 0.22;

/**
 * THE SERVICE LEVEL, and why it is a decision rather than a chore.
 *
 * One choice per building, never asked about again. `opex` multiplies the
 * CONTROLLABLE half of the operating bill only — the fixed half (insurance,
 * the rates, the lift contract) does not care how well you run the place.
 * Measured against the actual owned book that is -1.2% of NOI at Lean and
 * +2.1% at Institutional: almost nothing.
 *
 * `aim` is where svcIdx settles, and svcIdx is where the money actually goes —
 * into whether tenants renew. A landlord who takes a point of NOI back off the
 * cleaning contract and loses a floor to it has made the oldest mistake in
 * this business, and until now the game could not represent it.
 *
 * [K: judgement, no source found — the opex multipliers and the service aims
 * are set by eye; Market at 1.00 is the definition of the sheet.]
 */
export const OPS_SERVICE = [
  { key: -1 as const, label: "Lean", opex: 0.90, aim: 0.22,
    blurb: "the lease minimum and no more — a point of NOI back, and the tenants notice within three years" },
  { key: 0 as const, label: "Market", opex: 1.00, aim: 0.55,
    blurb: "what a competent third-party manager delivers" },
  { key: 1 as const, label: "Institutional", opex: 1.12, aim: 0.90,
    blurb: "staffed, answered and immaculate — two points of NOI, and it keeps the covenants you want" },
];

export function serviceSpec(v?: -1 | 0 | 1) { return OPS_SERVICE[(v ?? 0) + 1]; }

/**
 * UPKEEP: MAINTAIN OR DEFER (BUILDING_QUALITY_PLAN.md §4.3, PR 6).
 *
 * Two settings, one meaning each. MAINTAIN pays the reserve (CAP_PLAN_RATE,
 * sourced) and each of the four parts ages at its rated life (value.ts
 * PART_LIFE_Y, which is a life UNDER routine upkeep: that is how useful-life
 * tables are written). DEFER pays nothing and the parts age at the building's
 * full wear (condWear), which on the town's stock comes to roughly twice the
 * rated pace: a deferred roof lasts about half as long. Nothing in either
 * setting raises a part; putting quality back is what works are for (dev.ts
 * PROGRAMS).
 *
 * The three-way dial this replaced (Defer / Fund / Reposition) carried two
 * lift multipliers set by eye ([K] 1.15 and 1.75 of the month's wear);
 * they are gone. A save on Reposition loads as Maintain (save.ts).
 *
 * Deferring is free and sometimes right: a three-year flip, a building you
 * are emptying to knock down, a month when the bank is on you. Over a long
 * hold it is ruinous. *
 * [D: definitions. Defer spends nothing; Maintain spends the sourced reserve;
 * what each does to the parts is read from the sourced lives and the wear.]
 */
export const OPS_PLAN = [
  { key: 0 as const, label: "Defer", mult: 0,
    blurb: "no upkeep: cash today, and every part wears out about twice as fast" },
  { key: 1 as const, label: "Maintain", mult: 1,
    blurb: "routine upkeep: each part lasts its rated life" },
];

/** Where a building's service index starts: OPS_SERVICE's Market aim. [K: judgement — equal to that aim, itself a judgement.] */
export const SVC_START = 0.55;

const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthLabel(m: number): string {
  return `${MONTH_NAMES[((m % 12) + 12) % 12]} ${START_YEAR + Math.floor(m / 12)}`;
}

/** Who writes construction paper in this town — the volume desk (lenders.ts re-exports it). */
export const CONSTRUCTION_LENDER = "Alden Savings & Trust";
