// THE HOUSEHOLD REGISTER — STAGE 1, A SHADOW (2026-10-28).
//
// The town's housing demand is an aggregate: `hhIdx` (adults against the
// opening), `tenureIdx` (renting against owning), a budget share and a
// minimum flat (market.ts, the multifamily branch of `affordRaw`). Every one
// of those is a statement about households that no household in the engine
// ever made. This file holds the households themselves: every renter
// household on the island one for one, and a sample of the region's other
// households (owners, renters across the water, families doubled up) each
// standing for `wRegion` of its kind. Each has an age, a family, a home and a
// lease or a mortgage, up to two earners with an employer and a wage, savings,
// card debt at its own rate, and a credit record that remembers arrears.
//
// STAGE 1 WAS A SHADOW (it followed the engine's aggregates). SINCE ONE
// ECONOMY STEP 2 (2026-10-28) THE REGISTER IS THE TOWN'S PEOPLE: its earners
// in work are the town's jobs, its jobless its unemployment, its households'
// members its population and age mix, its renter households what the flats'
// demand reads (economy.ts `economyToEngine`, read by market.ts a month on).
// The island's renters are one for one with the flats the street's rolls have
// let, drawn from — and returned to — the region's renter households across
// the water; households buy and sell homes (`tickTenure`); they arrive for the
// work the town's own people did not take and leave when out of it. It draws
// on its own random stream (`s.streams.households`).
//
// STAGE 2 (2026-10-29): THE HOUSEHOLDS DECIDE. Each renter household chooses
// an island flat or one across the water by rent, commute, pay and its own
// taste, and the flats' demand is the households that choose the island
// (`islandWant`, read by market.ts) — not the region's renters; at its lease
// end each decides to renew, buy (`buyCheck`: the cash, the payment, owning
// against renting), take a flat across the water, or move for the reasons
// the register does not model; the builders' sales are its buyers; grown
// children work and leave home to form households; evictions follow dollars
// owed, not a month a dollar short; and each move-out from the player's
// flats is written to the cause ledger (why.ts) with its reason.
//
// STAGES 4-5 (2026-10-29): LIFE AND SPENDING. Every person dies at its age's
// rate (CDC life table), children are born at their mother's age's rate (CDC
// NVSS) and come of age at eighteen, singles move in together and couples
// part at the record's rates by age, a widow keeps the larger pension; the
// age pyramid is what those and the people the work brings make
// (`registerPyramid`, tools/households-life.mjs). Each household's spending
// goes to the categories households of its income buy (BLS CE by quintile,
// `bookSpend`), and the firms' household sales are those categories' sum
// (economy.ts `spendVector`); SNAP and the EITC reach the households whose
// means qualify them (`fedTransfers`). A category's spending falling with job
// losses is written to the cause ledger (`rollSpendYear`, `whyHouseholdSpend`).
//
// STAGE 6 (2026-10-29): WHO LIVES WITH WHOM, AND SAVING TO BUY. A young adult
// at home joins the labour force as its age's participation rises
// (`YOUNG_LF`) and leaves home at the CPS rate over all of them — to a
// partner, a roommate or alone, each only if it can (`formFromChild`); a
// household that moves joins only an agent alike in age and make-up
// (`alike`); singles meet partners by households, not agents (`unite`); a
// renter that plans to buy saves for the down payment (`DOWN_SAVE`); the
// opening's owners are drawn by age band (OWN_BY_AGE); SNAP and the EITC
// reach the share of the eligible that claim them (`takesUp`). Measured over
// thirty years (tools/households-life.mjs, seed 550991): living alone 20% ->
// 34% (was -> 38%; CPS 28%), adults a household 1.93 (1.95), 18-34-year-olds
// 20% of people (was 17%; Census 22.6%). Ownership still falls, 65% -> 56%:
// the down payment is not what binds (two in five renters 25-44 hold it; one
// in four passes the lender's payment test; see DOWN_SAVE).
//
// STORAGE is struct-of-arrays (typed arrays, one per field), so a month over
// ten thousand households is a few milliseconds and a save is a few hundred
// kilobytes. A save carries the arrays as base64 (`packHouseholdsForSave`);
// `migrateSaveState` unpacks them.
//
// Constants carry [S] when they are a measured fact with a source and [K] when
// they are a shape parameter, stated as such (CLAUDE.md).
import type { ParcelTable } from "@/data/types";
import type { Econ, GameState } from "./types";
import { logBooks } from "./types";
import { HH_RENT_SHARE0, shortIndexOf, recordDeal, OPENING_VAC, SF_PER_HOME } from "./market";
import { resolveRecBare, useRentableSf, M_PER_DEG_LAT, HARD_COST_PSF, constructionTypeMult, SOFT_COST, CONTINGENCY } from "./value";
import { LAND_SHARE_TYPICAL } from "./tax";
import { flatUnitSf, priceFlats, flatComps, flatWaitAt, clockWaitAt, heldFlatsDoor, freeWeeksFor, inPlacePsf, MF_EPS, type FlatRoll } from "./streetRolls";
import { HH_SIZE, INCOME_SIGMA, TAX_INS, DTI, COMMUTE, REF_HOME, medianIncome, mortgageRate, fundamentalHomePsf } from "./homeprice";
import { hash01 } from "./hash";
import { gumbel } from "./tenantMarket";
import { why, whyOnce, whyAt } from "./why";
import { RE_ALLOC, SAVERS } from "./investors";
import { whyIndustry, whyFirmLoss, firmNamesOf, whyTown, NAT_OPEN_RATE } from "./economy";
import { INDUSTRIES, INDUSTRY_IDS, N_IND, COMP_PER_WORKER_2023, PAY_SPLIT, type SpendCategory } from "./industries";

// STAGE 1b (2026-10-28): THE REGISTER'S EARNERS ARE THE FIRMS' PAYROLL.
// Once the city's firm books exist (economy.ts), every working earner works
// for one of them — a named street firm or one of the off-map sample — in its
// industry, at its industry's pay (BEA compensation per worker, the cash
// part) times the earner's own standing. The firms' heads are the labour
// DEMAND: each month the register lays off where an industry has more of its
// earners than heads, places the earners who arrived with work and hires the
// jobless into the vacancies at the CPS finding rate; the vacancies the town's
// own people cannot fill are filled by households arriving for them, and a
// household whose earners have been out of work past their insurance may
// leave. So the register's employed ARE the firms' heads, and an industry's
// payroll in the firms' books IS its earners' pay (economy.ts reads
// `registerPayroll`). The register no longer re-weights itself to the
// engine's population: its households are who came for the work, and
// `tools/households.mjs` reports the gap.

// ---------------------------------------------------------------- codes
/** Tenure. [M: codes, not quantities — labels in a typed array.] */
export const TEN_RENT = 0;      // renting a flat on the island (a block in `blocks`)
export const TEN_OWN = 1;       // owning, somewhere in the region
export const TEN_DOUBLED = 2;   // doubled up with family or friends: no rent of its own
export const TEN_MAINLAND = 3;  // renting across the water
/** An earner slot's employer. A firm's id (`Tenant.fid`) is >= 0. [M: codes, not quantities — negative sentinels below every firm id.] */
export const EMP_NONE = -1;     // no earner in this slot
export const EMP_UNEMP = -2;    // in the labour force, out of work
export const EMP_OTHER = -3;    // working, but not yet placed with one of the city's firms (a household that arrived with a job, or the register before the firm books open)
export const EMP_RETIRED = -4;  // a pension (Social Security), not a wage
/** An off-map firm of the books (economy.ts ids -1, -2, ...) is employer EMP_OFF + id: -17, -18, ... [M: a code offset, not a quantity.] */
export const EMP_OFF = -16;
/** Working for one of the city's firms (named or off-map). */
export const isPlaced = (x: number) => x >= 0 || x < EMP_OFF;
/** In work: placed, or not yet placed. */
export const isWorking = (x: number) => isPlaced(x) || x === EMP_OTHER;
/** An earner slot's industry before it has one. [M: a sentinel code — the largest Uint8.] */
export const IND_NONE = 255;

// ---------------------------------------------------------------- the facts
/** The region's sample: about 2,000 households, each standing for its share of the rest. */
export const REGION_N = 2000;
/** Over this many agents in all, the island's renters are kept two to an agent. [K: judgement, no source found — a compute budget, not a fact about the world.] */
export const MAX_AGENTS = 10_000;
/** Share of owner households with a mortgage: 62% (ACS 2023, B25081). [S] */
const MORTGAGED = 0.62;
/**
 * RENEW OR MOVE (households stage 2, 2026-10-29). A renter whose lease ends
 * decides: it buys if it can (`tryBuy`), it leaves the island if the flat no
 * longer beats a flat across the water at the renewal rent and its commute
 * (`islandPull`), it leaves town when out of work (`matchJobs`), and it moves
 * for the reasons this register does not model at RESID_MOVE. The CPS ASEC
 * reasons for moving (2019, all movers): other family reasons ~12%, wanted a
 * new or better home ~15%, a better neighbourhood ~4%, other housing reasons
 * ~8%, other ~12% — about 51% of all moves, none of them a choice this
 * register makes — of the ~45% of renter households that move in a year
 * (NMHC; Census AHS) = 0.23 [S~]. (A change in marital status, ~5% more, was
 * in it until households stage 4: unions and splits are the register's own.) Such a mover
 * still wants an island flat, so most of these are moves from one island flat
 * to another (turnover without a household less). Replaces leasing.ts
 * MF_TURNOVER and the street's 0.22 + out + buy + jobs (FORMULA_LEDGER #11).
 *
 * (2026-12-14, FLATS_SEARCH_PLAN step 4.) The housing reasons — a new or
 * better home, a better neighbourhood, other housing reasons, 27 of the 51
 * points — are now the household's own choice at its renewal: its flat
 * against the street's, net of its move (`moveLogOf`). Only family and
 * other reasons (24 points) are still drawn: nothing in the register makes
 * them. RESID_MOVE = 0.24 x 0.45.
 */
const RESID_MOVE = 0.24 * 0.45;
/**
 * OWNERS WHO MOVE: about 5% of owner households a year (CPS ASEC geographic
 * mobility 2015-19), and about a third of those movers rent where they land:
 * 1.7% a year sell and rent again; the other 3.3% buy again — repeat buyers,
 * who are no change of tenure but are half the market a builder sells into
 * (`buyers`, homeprice.ts salesPace). [S~]
 *
 * BY THE HOUSEHOLDER'S AGE (households stage 4): owners' moves fall with age
 * as everyone's do — CPS ASEC 2019 movers by householder's age, <25 ~35%,
 * 25-34 ~22%, 35-44 ~12%, 45-54 ~8%, 55-64 ~6%, 65+ ~4% of households — so
 * each band's owners move at that profile, scaled to average 5% over the
 * nation's owners by age (ACS 2023: <25 2%, 25-34 9%, 35-44 16%, 45-54 18%,
 * 55-64 22%, 65+ 33%) [S~]. One rate for every age (stage 2) moved an owner of
 * 70 out of owning as often as one of 30 while nobody past working age could
 * buy: measured, the 65+ ownership rate fell from 83% to 56% in forty years
 * against the HVS's steady 79%.
 */
const OWN_MOVE_YR = (() => {
  const prof = [0.35, 0.22, 0.12, 0.08, 0.06, 0.04], mix = [0.02, 0.09, 0.16, 0.18, 0.22, 0.33];
  const avg = prof.reduce((t, p, k) => t + p * mix[k], 0);
  return prof.map((p) => (0.05 * p) / avg);
})();
const SELL_SHARE = 0.017 / 0.05;
/**
 * WHAT A FIRST HOME TAKES (households stage 2, replaces the tenure index and
 * its hazard, FORMULA_LEDGER #12). A renter with work buys at a decision (its
 * lease end; a renter across the water on its lease's anniversary) when it
 * can: the cash for the down payment and the closing (FHA's 3.5% minimum, the
 * common first-time loan; closing costs about 3% — ClosingCorp, CFPB) [S],
 * a payment inside the lender's front-end ratio (DTI, homeprice.ts) on a
 * starter home — the bottom tier of the region's houses, about 60% of the
 * standard new house (Zillow ZHVI bottom tier against the middle, 2015-24)
 * [S~] — and a credit record a lender will take (band 3, deep subprime, is
 * under FHA's 580 floor). Then it compares what owning costs a month (the
 * mortgage rate, tax and insurance, upkeep at 1% a year — the AHS puts
 * routine maintenance near 1-1.5% of value — less the price gain it expects:
 * inflation plus a third of the last three years' real house-price growth,
 * the national block's own user cost, market.ts) with its rent, and buys if
 * owning is no dearer than its taste for owning allows: a draw at each
 * decision, spread OWN_SIGMA, centred where the opening's buyers replace the
 * owners who leave (solved once, `ownMu`, as the opening's steady state). The
 * spread is the ACS's spread of housing-cost shares among households of one
 * income (interquartile 22-42% at the median: 0.48 log points) [S~].
 */
const STARTER = 0.60, DOWN_FIRST = 0.035, CLOSING = 0.03, MAINT = 0.01, OWN_SIGMA = 0.5;
/**
 * THE TASTE FOR OWNING IS A HOUSEHOLD'S OWN, AND IT DRIFTS (2026-12-01). It
 * was drawn afresh at every decision, so nothing about a renter's taste
 * outlived the year — and the opening's renters, never sorted on it, held
 * every renter a settled town's would already have lost to a purchase: island
 * renters bought at 9.9% a year in year one against 1.5-2.3% once settled,
 * and the flats lost 15% of their rent in the flush (OFFICE_VACANCY_FINDINGS
 * _2026-12.md). Held fixed for good it over-corrected — the sorted renters
 * then never bought. So it is persistent and drifts: an AR(1) in OWN_SIGMA
 * units, `OWN_RHO` from one decision (about a year) to the next, the same
 * spread every year. Preferences for owning are stable within a household
 * but move with its life (a partner, a child, a job) [K: a shape parameter;
 * PSID tenure-intention panels show strong but imperfect year-on-year
 * persistence]. At the opening a renter is a household that has not bought
 * at today's prices, so its taste is drawn from below its threshold
 * (`settleOwnTaste`).
 */
const OWN_RHO = 0.8;
function ownTaste(R: Rand, a: HouseholdArrays, i: number): number {
  const z0 = a.own[i];
  const z = Number.isFinite(z0) ? OWN_RHO * z0 + Math.sqrt(1 - OWN_RHO * OWN_RHO) * R.n() : R.n();
  a.own[i] = z;
  return z;
}
/** Homeownership by the householder's age, <25 .. 65+ (Census HVS 2023: 26 / 39 / 62 / 70 / 75 / 79%). [S] */
const OWN_BY_AGE = [0.26, 0.39, 0.62, 0.70, 0.75, 0.79];
/**
 * What an owner moving for work brings from the house it sold, in years of its
 * pay: a house at about 3.2 years of an owner's income (ACS 2023: median value
 * $303k on a median owner income of ~$96k) of which about half is its own
 * (working-age owners; the Fed's Z.1 puts all owners' equity near 70%), less
 * the 6% of selling it. [S~]
 */
const EQUITY_PAY = 3.2 * 0.5 * 0.94;
/**
 * WHERE A RENTER LIVES (households stage 2, replaces the flats' location
 * margin and their budget-share demand, FORMULA_LEDGER #10). Each renter
 * household weighs an island flat at the island's going rent against a flat
 * across the water at the mainland's, plus its commute: every earner who
 * works for one of the island's firms crosses the water each working day from
 * the mainland, and every one who works off the map crosses it from the
 * island — CROSS_KM each way, at the engine's commute costs (homeprice.ts
 * COMMUTE: AAA running cost, half the wage for the time, US DOT). CROSS_KM is
 * the drive from the island's middle to the near suburbs across the water, a
 * shape parameter [K]. Beyond rent and commute, a household's taste for the
 * island is its own (a draw it keeps), spread LOC_SIGMA — the same ACS spread
 * of housing-cost shares at one income [S~] — and centred where the opening's
 * island renters are the households that want the island (`locMu`, solved
 * once). The households that want an island flat ARE the flats' demand
 * (market.ts reads `islandWant`): when the island fills, its rents rise and
 * the marginal household chooses the mainland.
 */
const LOC_SIGMA = 0.5, CROSS_KM = 8;
/**
 * WHAT A MOVE COSTS, in log points of a year's rent: about a month and a half
 * of rent — a local move with movers runs ~$1,250-2,000 (American Moving &
 * Storage Association), plus application fees, a deposit tied up and the days
 * off — over the twelve months of a lease. [S~]
 */
const MOVE_LOG = 1.5 / 12;
/** A flat's lease, months (leaseEnd = month + 12) [S]. */
const LEASE_M = 12;
/** A flat between tenants is made ready for a month before it is shown again (the street's own turn rule below: a freed flat is not listed the month it frees) [S~: industry make-ready 1-3 weeks plus marketing]. */
const MAKE_READY_M = 1;
/**
 * WORKERS (ONE ECONOMY step 3, 2026-10-29). A worker looking for a job sees a
 * shortlist of JOB_SHORTLIST openings — drawn by where the openings are, and
 * within an industry by which firms are adding heads — and takes the one worth
 * most to it: the pay, less what crossing the water to it costs from where the
 * household lives (homeprice.ts COMMUTE, CROSS_KM), less SWITCH_PAY for a
 * worker leaving the industry it knows (Neal 1995: displaced workers who
 * change industry lose about 5% more of their pay than those who stay) [S~].
 * ...THE OFFERS IN HAND, NOT THE APPLICATIONS SENT (2026-11-16). This was
 * six, read off the applications job seekers send (one or two a week,
 * Faberman & Kudlyak 2019); but a worker chooses among the offers it holds,
 * and offers are a small fraction of applications: the unemployed receive
 * well under one offer a month and rarely hold more than one at a time
 * (Faberman, Mueller, Sahin & Topa 2022, Econometrica, "Job Search Behavior
 * among the Employed and Non-Employed") [S~]. The month's finding rate
 * (UE_RATE, MATCH_ETA) already says whether a search ends in a job. Choosing
 * the best of six let every worker climb out of the lowest-paid trades at
 * once: measured, town 7919, restaurants 74% staffed at year 2 and 21% at
 * year 25 with unemployment 4-6%, so half the town's shop spending left town
 * (economy.ts `served`) and its shops went 15-20% empty. Two: the offer it
 * took, and sometimes a second.
 */
const JOB_SHORTLIST = 2, SWITCH_PAY = 0.95;
/**
 * ON-THE-JOB SEARCH: an employed worker looks each month at OJS_M and moves
 * when an opening beats its job by QUIT_GAIN after the commute — a quit, and
 * an opening at the firm it left. 5% a month looking and a 5% hurdle are shape
 * parameters [K]; what they produce is checked against the record (BLS JOLTS
 * quits ~2.0-2.5% of employment a month, 2015-19; job-to-job flows ~2%,
 * Fujita, Moscarini & Postel-Vinay), not fitted to it.
 */
const OJS_M = 0.05, QUIT_GAIN = 0.05;
/**
 * THE MATCH: what one opening pays one worker, around its industry's going
 * rate at the worker's standing — a lognormal spread of 0.15, the size of the
 * gain a job change brings (Topel & Ward 1992: job changes average ~10% pay
 * gains early in a career and account for a third of its wage growth) [S~].
 * It is what makes a quit worth taking; the going rate (step 5 below) keeps
 * each industry's average where its books pay it.
 */
const MATCH_SD = 0.15;
/** The blocks a household looking for a flat sees: a broker's shortlist, about half a dozen (NMHC/Zillow renter surveys: renters tour a median of 4-6 homes before signing). [S~] */
const SHORTLIST = 6;
/**
 * A LANDLORD PRICES ITS EXPOSURE, NOT ONLY WHAT STANDS EMPTY TODAY: the flats
 * vacant plus those whose tenants have given notice to leave (RealPage
 * YieldStar / LRO "exposure"; the usual US lease asks 30-60 days' notice, so
 * two months ahead). An on-notice flat is listed "available soon", so it draws
 * tours and guest cards before it falls empty [S~].
 */
const NOTICE_M = 2;
/**
 * WORKING PAST SIXTY: the share of each age still in the labour force over
 * the prime-age rate (BLS CPS 2023 annual averages: 25-54 83.4%, 55-59 ~72%,
 * 60-61 ~64%, 62-64 ~51%, 65-69 ~33%, 70-74 ~19%, 75+ ~8%), log-linear between
 * the bands' midpoints. Each earner retires on its birthday at the hazard the
 * curve falls by. (It was everyone at 67 and nobody past it.) [S]
 */
const LF_AGE: [number, number][] = [[52, 1], [57, 0.86], [60.5, 0.77], [63, 0.61], [67, 0.40], [72, 0.23], [80, 0.10], [90, 0.03]];
function lfAge(age: number): number {
  if (age <= LF_AGE[0][0]) return 1;
  for (let k = 1; k < LF_AGE.length; k++) {
    const [a1, v1] = LF_AGE[k], [a0, v0] = LF_AGE[k - 1];
    if (age <= a1) return v0 * Math.pow(v1 / v0, (age - a0) / (a1 - a0));
  }
  return LF_AGE[LF_AGE.length - 1][1];
}
/**
 * THE OTHER ADULTS: a third adult in a household (a grown child, a relative,
 * a roommate — CPS: about a fifth of households have three or more adults) is
 * in the labour force at the US rate for everyone over 16, 62.6% (BLS 2023):
 * mostly young adults at home, above it, and older relatives, below. [S~]
 * (Stage 1 gave a household two earner slots, so these adults never worked:
 * 1.1 earners a household against the 1.28 in the labour force per US
 * household, BLS/Census, and 0.41 employed per person against 0.48.)
 */
const OTHER_LF = 0.626;
/**
 * A YOUNG ADULT AT HOME JOINS THE LABOUR FORCE AS IT AGES (households stage
 * 6): participation by age, BLS CPS 2023 annual averages — 18-19 about 50%
 * (16-19 37%, 16-17 about a quarter), 20-24 71%, 25-34 83% — log-linear
 * between the bands' middles [S~]. A child comes of age in the labour force
 * at eighteen's rate, and one still out of it (in school, most of them)
 * joins on each birthday at the hazard the curve rises by. Stages 4-5 gave a
 * child of eighteen one draw at the rate for everyone over 16 (OTHER_LF) and
 * none after: the 37% who drew "out" stayed out, and at home, for life —
 * measured, the share of 18-34-year-olds living with their parents rose
 * from 42% to 61% in ten years against the CPS's ~33%, and only 46% of them
 * worked.
 */
const YOUNG_LF: [number, number][] = [[18.5, 0.50], [22, 0.713], [29.5, 0.83]];
function youngLf(age: number): number {
  const L = YOUNG_LF;
  if (age <= L[0][0]) return L[0][1];
  for (let k = 1; k < L.length; k++) {
    const [a1, v1] = L[k], [a0, v0] = L[k - 1];
    if (age <= a1) return v0 * Math.pow(v1 / v0, (age - a0) / (a1 - a0));
  }
  return L[L.length - 1][1];
}
/** A young adult at home enters the labour force, looking for work. */
function enterLabourForce(a: HouseholdArrays, i: number, e: Econ) {
  a.emp3[i] = EMP_UNEMP; a.un3[i] = UI_MONTHS + 1; a.ind3[i] = IND_NONE;   // a new entrant draws no insurance
  // a young worker earns about two thirds of the median (BLS: median weekly earnings 20-24 ~64% of all full-time workers', 2023) [S]
  a.wage3[i] = 0.64 * medianIncome(e) * payShare(a, i, 2);
}
/**
 * A GROWN CHILD LEAVES HOME: about 13% a year of the young adults living with
 * their parents (Census CPS: ~55% of 18-24-year-olds live with parents and
 * ~17% of 25-34 — ln(55/17) over the ~8.5 years between the bands' middles =
 * 0.138 a year) [S~] — when it can go where it would (`formFromChild`: a
 * partner's home, a shared flat, or its own). The ones who cannot afford it
 * stay at home, which is why household formation falls in a slump. (Stages
 * 2-5 drew this rate only among those with work whose pay carried a flat of
 * their own, a third of the young at home, though it is the rate over all of
 * them: the share of 18-34-year-olds at home rose from 42% to 61% in ten
 * years, and the young households the town's ages need never formed.)
 */
const FORM_M = 0.138 / 12;
/**
 * THE MONTH'S FLOWS BETWEEN WORK AND UNEMPLOYMENT, from the CPS gross flows
 * (BLS, seasonally adjusted; FRED LNS17400000 employed-to-unemployed over
 * last month's employed, CE16OV; LNS17100000 unemployed-to-employed over last
 * month's unemployed, UNEMPLOY), 2001-2019 means [S]:
 *
 * SEP_RATE: 1.32% of the employed become unemployed in a month (1.06% in
 * 2015-19, 1.32% in 2001-07). It is the E-to-U flow only. The register has
 * no flows out of the labour force but retirement and moving away, and its
 * entrants (a child of eighteen, an arrival's other adult) come in looking
 * for work, so the CPS's N-to-U (1.5% of employment a month) and U-to-N
 * (22% of the unemployed) are left out both ways — at the 2001-19 mean
 * unemployment they nearly cancel (net 0.11% of employment a month
 * into unemployment). UE_RATE: 23.8% of the jobless find
 * work in a month (26.2% in 2015-19), when there is a vacancy to take.
 *
 * The window is 2001-2019, the full cycle the rest of the labour market is
 * calibrated on (Q_FILL, the JOLTS openings rate), because both rates are the
 * town's at its normal tightness, `thetaRef`, a twenty-year mean (MATCH_ETA,
 * SEP_ETA). This was 1.4% and 25% labelled "2015-19": the E-to-U flow in
 * those years was 1.06%. The steady state s / (s + f) is 5.3% either way
 * (the 2001-19 mean unemployment rate was 6.0%).
 */
const SEP_RATE = 0.0132;
const UE_RATE = 0.238;
/**
 * ...AND THE RATE FALLS WHEN THE OPENINGS DO (2026-10-30). A jobless worker's
 * odds of a job in a month follow the openings per jobless worker, θ = V/U,
 * through a matching function: f = UE_RATE x (θ / θ_ref)^MATCH_ETA, with
 * MATCH_ETA about 0.3 (Shimer 2005, AER: 0.28 on CPS flows and the help-
 * wanted index; Petrongolo & Pissarides 2001, JEL, survey 0.3-0.5) [S], and
 * θ_ref the town's own long-run labour-market tightness, learned over twenty
 * years (THETA_MEMORY_RATE) — the long-run mean the finding rate is
 * calibrated at, as Shimer calibrates his. Before this the rate was 0.25
 * whenever there was an opening at all, so a town whose firms cut their heads
 * only took the openings away from the households that would have moved in:
 * measured (seed 550991, 30 years), the labour force fell 0.7% per point of
 * the nation's unemployment rise and the town's own rate rose 0.12 points.
 */
export const MATCH_ETA = 0.3;
/**
 * The labour market's memory of its own tightness: the monthly weight θ_ref
 * puts on this month's openings per jobless worker, a twenty-year half-life
 * (the span Shimer's calibration averages over). [K: a stated shape
 * parameter, not tuned.]
 */
const THETA_MEMORY_RATE = 1 - Math.exp(-Math.LN2 / 240);
/**
 * ...AND FEWER LOSE THEIR JOB WHEN THE OPENINGS ARE MANY (2026-11-08). The
 * E-to-U rate moves with the market against the finding rate: regressed on
 * openings per unemployed (JOLTS JTSJOL over UNEMPLOY), the log of the CPS
 * E-to-U rate (SEP_RATE's series) has an elasticity of -0.30 over 2001-2019
 * (r = -0.92; -0.20 in 2001-07, -0.40 in 2015-19), the mirror of the finding
 * rate's +0.30 on the same data [S] — the "ins" of cyclical unemployment,
 * which account for about a third to a half of its swings (Fujita & Ramey
 * 2009, IER; Elsby, Michaels & Solon 2009, AEJ Macro). So the month's
 * separations are SEP_RATE x (θ / θ_ref)^-SEP_ETA, on last month's θ and the
 * same normal θ_ref as the finding rate. Before this the rate was fixed, and
 * the town's jobless answered the nation's cycle only through the finding
 * rate: measured (12-month changes on the 12-month change in the nation's
 * output gap, seeds 11/22/33, 30 years) the town's unemployment moved -0.16
 * points per point of gap (-0.12 to -0.22; US metros about -0.3 to -0.5),
 * and -0.28 with it (-0.24 to -0.36); its slope on the nation's rate rose
 * from 0.58 to 1.04. Payrolls barely moved with it (0.13% -> 0.17% a point,
 * against 0.5-0.7%): that fault is in the labour force, which does not grow
 * with a national boom (arrivals, participation), and is open. A firm that
 * cuts its heads lays people off as well (matchJobs step 1): those layoffs
 * are the net contraction, this the churn around it.
 */
const SEP_ETA = 0.3;
/**
 * AN OPENING TAKES ABOUT A MONTH TO FILL (2026-11-07). JOLTS counts the
 * positions open on the last business day of the month and every hire made
 * in it; their ratio is the rate an opening is filled at, q: hires over
 * openings, 1.107 a month over 2001-2019 (FRED JTSHIL / JTSJOL, the sums of
 * the monthly levels; 1.28 in 2001-07, 0.87 in 2015-19) [S] — a mean vacancy
 * duration of about 0.9 of a month.
 *
 * The month here is one step: an opening open as the month's search begins
 * is filled in it with odds p, and what is left is the month-end stock, so
 * hires over the month-end openings is p / (1 - p) — set equal to q,
 * p = q / (1 + q) = 0.525. Every hire draws on it, the jobless, the workers
 * moving up, and the households moving in, so the openings left at the
 * month's end are JOLTS's openings, like for like. Before this the month's
 * matching filled whatever the searchers could reach: measured (seed 11, 30
 * years), the openings left at a month's end ran 0.35-0.5% of positions
 * after year 15 against JOLTS's 3.13% (FRED JTSJOR, 2001-2019), and the
 * town's V/U ran 0.05 against the nation's 0.49 (JTSJOL over UNEMPLOY).
 *
 * q is held at its 2001-2019 mean. In the record it falls as the market
 * tightens, with θ^(MATCH_ETA - 1) on the same matching function as the
 * finding rate (2001-07 to 2015-19: V/U 0.52 -> 0.90, q 1.28 -> 0.87, which
 * -0.7 predicts). Tried with this change (2026-11-07), not kept: against
 * the town's own twenty-year normal (the
 * finding rate's `thetaRef`) it ran away, the normal starting from the old
 * near-empty openings; against the record's (both rates anchored at the
 * nation's V/U, 0.49 over 2001-19 or 0.90 over 2015-19) the town's
 * unemployment and growth were set by a migration side that does not answer
 * openings — 8.4% and growing 1.0%/yr on one anchor, 4.9% and shrinking on
 * the other (seed 11, 60 years). The elastic q waits on that.
 */
export const Q_FILL = 1.107;
/**
 * A household whose earners are all out of work leaves the region at about 5%
 * a year: interstate migration ran about 2.5% a year through the 2000s (Census
 * CPS; Molloy, Smith & Wozniak 2011, JEP), and the jobless move about twice as
 * often as the employed — the doubling is [K]. From the month the job goes
 * (2026-11-03): a displaced worker's search is national from the start, and
 * the move follows the job loss within a year or two (Huttunen, Moen &
 * Salvanes 2018, JOLE: displaced Norwegian workers' odds of leaving the region
 * rise in the year of the layoff); unemployment insurance goes with a claimant
 * who moves (the liable state pays, US DOL Interstate Benefit Payment Plan).
 * It waited for the insurance to run out, six months, by when four in five of
 * the laid off had found work (UE_RATE), so a closure sent almost nobody away
 * (shock test demand-employer-leaves: population +0.3%).
 */
const LEAVE_JOBLESS_M = 0.05 / 12;
/**
 * WORKERS CAN MOVE, SO REAL PAY IS WHAT A TOWN COMPETES ON (§6c-D). Pay here
 * is set by the town's firms (economy.ts `postPayAndPrices`), and nothing in
 * it reads the town's prices. What ties a metro's pay to its cost of living is
 * that its workers compare what their pay buys here with what it buys
 * elsewhere (Rosen 1979, Roback 1982): where it buys less, households leave
 * and fewer come, the openings stay open and its firms bid pay up, and its
 * rents fall with the households; where it buys more, they come, looking for
 * work, and the slack holds pay down.
 *
 * `realRel` is the town's pay against the nation's over its prices against the
 * nation's, both against the opening (the town starts where its people chose
 * to live). A household's odds of being here go with realRel^MOVE_ELAST: the
 * elasticity of a city's workforce to its real wage, low single digits in the
 * spatial-equilibrium literature (Diamond 2016 AER estimates city labour
 * supply elasticities of about 2-4 by skill; Moretti 2011, Handbook of Labor
 * Economics, surveys) — 3 is taken [S~]. The households that reconsider where
 * they live in a month are the interstate movers, about 2.5% a year (Census
 * CPS; Molloy, Smith & Wozniak 2011) [S]. Every household re-chooses at that
 * rate, and this town is a sliver of the places it weighs, so the rate is
 * its outflow; the nation's movers choose it with odds (realRel x the odds
 * of work)^MOVE_ELAST, so at parity as many come as go (FORMULA_LEDGER #33).
 */
const MOVE_M = 0.025 / 12, MOVE_ELAST = 3;
/**
 * WHO MOVES AWAY: OWNERS FAR LESS THAN RENTERS (2026-12-01). Interstate
 * moves run 1.0% a year among owners and 4.3% among renters (Census P20-565,
 * Table 1, ACS 2009) [S] — a mortgage, a house to sell and roots hold owners
 * in place. Every household left at the one rate, so owners left four times
 * too fast and renters too slowly, and the region's ownership drained (owner
 * households -16 to -24% in fifty years, OFFICE_VACANCY_FINDINGS_2026-12.md).
 * The two rates keep the movers' total (MOVE_M) at the nation's mix of 65%
 * owners (Census HVS 2023) [S]: owner x 1.0 / 2.15, renter x 4.3 / 2.15.
 */
const MOVE_OWN_M = MOVE_M * 1.0 / (0.65 * 1.0 + 0.35 * 4.3);
const MOVE_RENT_M = MOVE_M * 4.3 / (0.65 * 1.0 + 0.35 * 4.3);
/**
 * THE REGION'S HOUSING SUPPLY ELASTICITY: how much more housing a metro builds
 * per point its price rises. Saiz (2010, QJE, "The Geographic Determinants of
 * Housing Supply"): about 1.75 for the population-weighted average US metro,
 * from under 1 (Miami, Los Angeles, San Francisco) to over 4 (flat, open
 * metros) [S]. The mainland — where most of the region's renters live — was
 * let at what it costs to build, at any size: a region that grew fivefold
 * housed its people at the opening's real rent, its prices fell against the
 * nation's as the nation's rent rose with its pay, and its real pay rose for
 * it (measured, tools/proof.mjs seed 11: prices 0.83 of the nation's, real pay
 * 1.2, jobs x5.7 in a century and accelerating). Now the mainland's rent moves
 * with the region's households to the power 1/1.75 as well as with the cost of
 * building: what housing more people costs is in what a household pays to
 * live here, and so in the town's prices and in where people choose to live.
 */
const HOUSING_SUPPLY_ELAST = 1.75;
/**
 * WHAT THE REGION'S RENTERS PAY FOR SHELTER (the CPI's shelter, market.ts): a
 * chained index of the island's flats (the street's rent index) and the
 * mainland's rent, at their shares of the rent the register's renters pay.
 * Its change over the last year is set on the economy once it has a year.
 */
function shelterRead(r: HouseholdRegister, e: Econ): void {
  const a = r.a!, mf = e.rentIdx?.multifamily ?? 1;
  let isl = 0, main = 0;
  for (let i = 0; i < r.n; i++) {
    if (a.ten[i] === TEN_RENT) isl += a.wt[i] * a.rent[i];
    else if (a.ten[i] === TEN_MAINLAND) main += a.wt[i] * a.rent[i];
  }
  const s = isl + main > 0 ? isl / (isl + main) : 1;
  const h = (r.shelterIdx ??= [1]);
  const last = h[h.length - 1];
  const dMf = r.mfRef && r.mfRef > 0 && mf > 0 ? Math.log(mf / r.mfRef) : 0;
  // the mainland's part is the rent its renters pay (what CPI shelter samples: sitting tenants), not the asking rent
  let wM = 0;
  for (let i = 0; i < r.n; i++) if (a.ten[i] === TEN_MAINLAND) wM += a.wt[i];
  const paid = wM > 0 ? main / wM : r.mainRent;
  const dMain = r.mainRefS && r.mainRefS > 0 ? Math.log(paid / r.mainRefS) : 0;
  r.mfRef = mf; r.mainRefS = paid;
  h.push(last * Math.exp(s * dMf + (1 - s) * dMain));
  if (h.length > 13) h.shift();
  e.shelter12 = h.length === 13 ? h[12] / h[0] - 1 : undefined;
}
/** What pay buys here against elsewhere (MOVE_ELAST above), from the engine's own indices. */
export function realPayRel(e: Econ): number {
  const pay = (e.wageIdx ?? 1) / Math.max(1e-9, e.natWageIdx ?? e.wageIdx ?? 1);
  const px = (e.cpi ?? 1) / Math.max(1e-9, e.natCpi ?? e.cpi ?? 1);
  return pay / Math.max(1e-9, px);
}
/**
 * What living here pays against elsewhere: real pay, times what the city's
 * services and payroll tax are worth to a household against the opening's
 * (citygov.ts SERVICE_WTP, `e.fiscalRel` — Tiebout: better services draw,
 * cuts and higher taxes push out). The odds of staying and of coming
 * (MOVE_ELAST) are read off this.
 */
export function hereRel(e: Econ): number {
  return realPayRel(e) * (e.fiscalRel ?? 1);
}
/**
 * A job seeker's odds of work here against elsewhere: the town's employed
 * share of its labour force over the nation's (last month's published rates,
 * as a mover reads them). Harris & Todaro (1970): a mover without a job
 * weighs a place's pay by the chance of getting it.
 */
export function workOdds(e: Econ): number {
  const uN = Math.min(0.9, Math.max(0, e.nat?.unemp ?? 0.05)), uL = Math.min(0.9, Math.max(0, e.unemployment ?? uN));
  return (1 - uL) / (1 - uN);
}
/**
 * THE NATION'S LABOUR-MARKET TIGHTNESS, V/U: JOLTS's openings rate (NAT_OPEN_RATE,
 * of positions) restated over the unemployed at the nation's current rate.
 * At the 2001-19 means it is about 0.5 (JTSJOL / UNEMPLOY 0.49) [S].
 */
export function thetaNat(e: Econ): number {
  const uN = Math.min(0.5, Math.max(0.01, e.nat?.unemp ?? 0.0586));
  return NAT_OPEN_RATE / (1 - NAT_OPEN_RATE) * (1 - uN) / uN;
}
/**
 * A month in which the city's services and taxes, not pay, tipped who came or
 * went: the movers they account for, cited to the council's last budget —
 * one event a year.
 */
function whyFiscal(s: GameState, e: Econ, moved: number, dir: "left" | "came") {
  const f = e.fiscalRel ?? 1;
  if (!(moved > 0) || Math.abs(f - 1) < 0.005) return;
  whyOnce(s, `hhfiscal:${dir}:${Math.floor(s.month / 12)}`, () => ({
    k: "households.fiscal", a: "household",
    n: { fiscalRel: +f.toFixed(4), realPay: +realPayRel(e).toFixed(4), moved },
    t: dir === "left"
      ? `Households left town: the city's services and taxes are worth ${((1 - f) * 100).toFixed(1)}% of pay less to a household than at the opening`
      : `Households moved to town: the city's services and taxes are worth ${((f - 1) * 100).toFixed(1)}% of pay more to a household than at the opening`,
  }), () => [whyAt(s, "tax"), whyAt(s, "city:mayor")]);
}
/**
 * The spread of pay round an industry's average: lognormal, sigma from the
 * mean over the median of all US wages, OEWS May 2023 ($65,470 mean, $23.11 an
 * hour = $48,069 median: sigma = sqrt(2 ln(mean/median)) = 0.79). That is the
 * spread across all jobs, so an upper bound within one industry [D].
 */
const WAGE_SIGMA = Math.sqrt(2 * Math.log(65470 / 48069));
/** Cash pay a year in an industry at the town's wage index: BEA compensation per worker x the cash share (industries.ts PAY_SPLIT; economy.ts pays the same). */
export function industryCashPay(ind: number, wageIdx: number): number {
  return COMP_PER_WORKER_2023 * INDUSTRIES[INDUSTRY_IDS[ind]].wageRel * wageIdx * PAY_SPLIT.cash;
}
/** Unemployment insurance: about 45% of the lost wage for 26 weeks (US DOL, average replacement rate). [S] */
const UI_REPLACE = 0.45, UI_MONTHS = 6;
/** Social Security replaces about 40% of a medium earner's pay (SSA, scheduled benefits). [S] */
const SS_REPLACE = 0.40;
/** Card minimum payment: interest plus 1% of the balance (the standard issuer formula, CFPB). [S] */
const MIN_PRINCIPAL = 0.01;
/**
 * Card APR over the short index by credit band, excellent to poor: prime-based
 * variable rates run about 8 to 24 points over the policy rate (Fed G.19 and
 * CFPB card agreements, 2023-24). [S]
 */
const CARD_SPREAD = [0.08, 0.13, 0.19, 0.24];
/** A card limit as a share of annual income by band (CFPB card-market report: prime about 30%, deep subprime a few points). [S] */
const CARD_LIMIT = [0.35, 0.25, 0.12, 0.03];
/**
 * BUFFER-STOCK SPENDING (Carroll 1997). A household spends its permanent
 * income less what housing and its card minimum take, plus KAPPA of whatever
 * it holds over a target buffer of some months of that income, never less
 * than the subsistence floor. A monthly KAPPA of 0.05 is an annual MPC out of
 * excess cash near a half (Parker et al. 2013 put rebate MPCs at 0.5-0.9).
 * The buffer is two months of income for a young household (the SCF's median
 * renter liquid holding) rising to six by 65, as liquid saving rises with age
 * in the SCF. Both [K].
 */
const KAPPA = 0.05;
const bufferMonths = (age: number) => 2 + 4 * Math.max(0, Math.min(1, (age - 35) / 30));
/**
 * THE BUFFER THIS HOUSEHOLD KEEPS, months of its permanent income (2026-11-13).
 * A household holds the savings it was drawn with (`fillMoney`: the SCF's
 * liquid holdings, a lognormal round 1.5 months of income for renters and 3
 * for owners, wide), and that is the buffer it keeps: what a household holds
 * is its choice, so the SCF's spread is a spread of tastes for a buffer
 * (Carroll, Slacalek, Tokuoka & White 2017: the wealth distribution needs
 * households that differ in patience). Against one age rule for everybody
 * ([K] above) half the town's savings were "excess" and spent at KAPPA a
 * month: measured on seed 11 with permanent income already at the pay
 * (`openPermIncome`), $370M over the rule of $632M held, $18M a month of
 * spending — a fifth of it — that ran off over the first years. The age rule
 * is kept only for a save from before the column.
 */
function bufferOf(a: HouseholdArrays, i: number): number {
  const b = a.bufM[i];
  return Number.isFinite(b) && b >= 0 ? b : bufferMonths(a.age[i]);
}
/** How fast permanent income learns from this month's: a two-year average. [K] */
const PERM_ROLL = 1 / 24;
/**
 * PERMANENT INCOME OPENS AT WHAT THE HOUSEHOLD IS PAID (2026-11-13): its
 * earners' pay and pensions in a normal month (one out of work at the pay it
 * works for), after tax. The opening's was left at the income each household
 * was drawn with (`fillMoney`) while its retired head was moved to Social
 * Security on that pay and, a month on, every earner was placed with a firm
 * at that firm's pay (`matchJobs`): measured on seed 11, the town's households
 * opened believing in $115M a month of income on $94M received — the retired
 * at 1.3-1.8 times their pensions — spent the difference out of savings ($735M
 * to $445M in fifteen months), and the firms' opening books were calibrated
 * on that spending (economy.ts, x = S). As it ran off, spending fell 19% in a
 * year, the firms shed 9% of their heads and unemployment went from 6% to 14%.
 * One quantity, two answers; this is the pay's.
 */
function openPermIncome(a: HouseholdArrays, i: number, e: Econ): void {
  const pay = (x: number, wage: number) => x === EMP_NONE ? 0 : wage / 12;
  const g = pay(a.emp1[i], a.wage1[i]) + pay(a.emp2[i], a.wage2[i]) + pay(a.emp3[i], a.wage3[i]);
  a.yperm[i] = g * (1 - taxRate(g * 12, e));
  // ...and the buffer it holds against that income is the buffer it keeps (`bufferOf`)
  a.bufM[i] = a.yperm[i] > 0 ? a.sav[i] / a.yperm[i] : NaN;
}
/** The 2024 HHS poverty guideline, one person and each further one, in dollars of the reference table. [S] */
const POVERTY_1 = 15_060, POVERTY_ADD = 5_380;
/** The non-housing share of a poverty budget, about 65% (the Orshansky food-multiplier line less shelter, BLS CE). [S] */
const SUBSIST_SHARE = 0.65;
/**
 * EVICTION FROM ARREARS IN DOLLARS (households stage 2). A household that pays
 * part of the rent owes the rest (`owed`) and pays it back first out of what
 * it has over a month's subsistence. A landlord files once a full month's
 * rent is owed — the median eviction filing claims about a month's rent
 * (Eviction Lab, filings 2000-18) — and the household is out when a full
 * month is still owed EVICT_M months into the arrears (the notice and the
 * court, about two months). A mortgage forecloses at FORECLOSE_M months with
 * three payments owed (ATTOM average ~ 9 months to REO in a fast state). [S]
 * Stage 1 counted any month a dollar short as a month behind, so a household
 * paying 95% of its rent was evicted in a quarter.
 */
const EVICT_M = 3, EVICT_OWED = 1, FORECLOSE_M = 9, FORECLOSE_OWED = 3;
/**
 * LIFE (households stage 4, 2026-10-29). Every person in the register dies at
 * its age's rate, a child is born at its mother's age's rate, a child comes of
 * age at eighteen, singles move in together and couples part — each at the
 * rate the record gives for its age, nothing aimed at a pyramid. The shape the
 * town's ages take is what those rates and the people the work brings make.
 *
 * DEATHS: the probability of dying within the year at each age, US period life
 * table 2019, both sexes (CDC NCHS, NVSR 70-19, qx rounded), log-linear between
 * the ages listed [S~]. Stage 1-3 had only a head past 65 die (Gompertz fitted
 * to the same table from 65), so nobody under 65 died, and a couple lost a
 * member at a single person's rate.
 */
const LIFE_Q: [number, number][] = [
  [0, 0.0056], [1, 0.0004], [5, 0.00012], [10, 0.0001], [15, 0.0003], [20, 0.0009], [25, 0.0011], [30, 0.0013],
  [35, 0.0016], [40, 0.0021], [45, 0.0029], [50, 0.0041], [55, 0.0063], [60, 0.0091], [65, 0.0128], [70, 0.0190],
  [75, 0.0300], [80, 0.0485], [85, 0.083], [90, 0.143], [95, 0.24], [100, 0.36],
];
/** The chance a person of this age dies this month. */
export function deathM(age: number): number {
  const L = LIFE_Q;
  if (age <= 0) return L[0][1] / 12;
  for (let k = 1; k < L.length; k++) {
    const r1 = L[k], r0 = L[k - 1];
    const a1 = r1[0], q1 = r1[1], a0 = r0[0], q0 = r0[1];
    if (age <= a1) return q0 * Math.pow(q1 / q0, (age - a0) / (a1 - a0)) / 12;
  }
  return Math.min(0.6, L[L.length - 1][1] * Math.exp(0.08 * (age - 100))) / 12;
}
/**
 * BIRTHS per 1,000 women a year by the mother's age, 15-19 .. 45+ (CDC NVSS,
 * Births: Final Data for 2023 — total fertility 1.62) [S]. A household's woman
 * of childbearing age is its head's age (a householder and partner are within
 * a couple of years of each other, Census); a couple's household has one, a
 * householder without a partner half of one (about half of one-adult households are a
 * woman's, CPS); each other adult is half a woman at the other adults' age
 * (a grown daughter or a relative: about one birth in eight is to a mother
 * living in her parents' home, Census CPS), her child one of the household's. [S~]
 */
export const ASFR = [12.7, 55.4, 91.0, 95.1, 54.5, 12.5, 1.1];
const asfrM = (age: number) => age < 15 || age >= 50 ? 0 : ASFR[Math.min(6, Math.floor((age - 15) / 5))] / 1000 / 12;
function birthM(a: HouseholdArrays, i: number): number {
  return (a.partner[i] === 1 ? 1 : 0.5) * asfrM(a.age[i]) + 0.5 * othersOf(a, i) * asfrM(a.oAge[i]);
}
/** A child comes of age at eighteen: an adult at home, with a place in the labour force (OTHER_LF). [S] */
const ADULT_AT = 18;
/** The usual gap between siblings: about two and a half to three years (CDC NSFG, median interbirth interval ~ 30 months). [S~] */
const SIB_GAP = 2.5;
/**
 * UNIONS: a single adult's household moves in with another's, a year, by age
 * <25 / 25-34 / 35-44 / 45-54 / 55-64 / 65+ — the rate at which single adults
 * start living with a partner, married or not: about a tenth a year in the
 * twenties and early thirties, falling with age (NSFG 2011-19 union formation
 * among unmarried, non-cohabiting women; NCFMR remarriage rates past 45) [S~].
 * (The first cut used the marriage rate per unmarried woman alone, NCFMR 2022
 * — 31 per 1,000 — but ~70% of first unions begin as cohabitation (NSFG), and
 * moving in is when two households become one: measured, the share of
 * households living alone climbed from 20% to 37% in thirty years against
 * the CPS's steady 28%.)
 */
const UNION_YR = [0.09, 0.11, 0.07, 0.045, 0.025, 0.008];
/**
 * SPLITS: a couple parts, a year, by the householder's age, same bands — the
 * divorce rate per 1,000 married women (NCFMR 2022: 14.6 overall, about 3x
 * that under 25 and a third of it past 65), with the cohabiting couples' far
 * higher break-ups (about a tenth a year, NSFG; ~12% of couples cohabit, CPS)
 * blended in [S~]. The partner leaves to rent on its own; the children stay
 * (custody goes to the mother in ~80% of cases, Census CPS; the register
 * does not know which adult is the mother).
 */
const SPLIT_YR = [0.06, 0.04, 0.03, 0.02, 0.012, 0.005];
/**
 * AVERAGE TAX RATES BY INCOME QUINTILE — CBO, The Distribution of Household
 * Income 2019: federal (income, payroll, excise) 0.6 / 6.9 / 13.0 / 17.4 /
 * 25.7%, plus about 4% of state and local income and sales taxes (ITEP) — read
 * at each quintile's midpoint of the lognormal income spread. [S]
 */
const TAX_RATES = [0.046, 0.109, 0.170, 0.214, 0.297];
/**
 * The state-and-local income and sales tax inside every TAX_RATES row (ITEP, above): the part the town's government collects.
 * ITEP, Who Pays? 7th ed. (January 2024), U.S. average: state and local
 * sales & excise plus income taxes are 6.8 / 7.1 / 7.2 / 7.0% of income for
 * the four lower quintiles and 6.3 / 5.5 / 5.1% for the next 15% / next 4% /
 * top 1% (property taxes excluded) — about 7% [S]. It read 4%.
 */
const STATE_LOCAL_TAX = 0.07;
/** [M: standard normal quantiles at 10/30/50/70/90% — the midpoints of the income quintiles.] */
const TAX_Z = [-1.2816, -0.5244, 0, 0.5244, 1.2816];
/**
 * WHAT A HOUSEHOLD BUYS, BY ITS INCOME (households stage 5, 2026-10-29). Its
 * spending (the buffer-stock rule above: its own income, savings and card)
 * goes to the six categories the economy bridges to industries
 * (industries.ts SPEND_BRIDGE) in the shares households of its income spend
 * on them: BLS Consumer Expenditure Survey 2022-23, Table 1101 (quintiles of
 * income before taxes), grouped as industries.ts CE_2023 groups the all-units
 * column — groceries (food at home, alcohol at home, tobacco), goods
 * (apparel, furnishings, supplies, vehicles, gasoline, entertainment goods,
 * personal-care products, reading), eating out, services (utilities,
 * household operations, other vehicle expenses, public transport,
 * entertainment fees, personal-care services, miscellaneous), health care,
 * education — dollars a year, rounded [S~] (the quintile means average to
 * within ~5% of CE_2023's all-units column). Read at each quintile's midpoint
 * of the lognormal income spread and interpolated, as the tax rates are. A
 * poorer household's dollar goes more to groceries, health and the bills; a
 * richer one's more to goods, eating out and school.
 */
const CE_Q: Record<SpendCategory, readonly number[]> = {
  groceries: [4280, 5300, 5970, 7070, 9250],
  goods: [6900, 10700, 14000, 18000, 27000],
  eatingOut: [1850, 2680, 3500, 4580, 7560],
  services: [8230, 10960, 13550, 16970, 25400],
  health: [3300, 4800, 5700, 6800, 8800],
  education: [700, 650, 900, 1500, 4200],
};
export const SPEND_CATS = Object.keys(CE_Q) as SpendCategory[];
const N_CAT = SPEND_CATS.length;
/** Each quintile's shares, in SPEND_CATS order. */
const CE_SHARE: number[][] = [0, 1, 2, 3, 4].map((q) => {
  const tot = SPEND_CATS.reduce((t, c) => t + CE_Q[c][q], 0);
  return SPEND_CATS.map((c) => CE_Q[c][q] / tot);
});
/** A household's spending shares at its pay a year (into `out`, SPEND_CATS order). */
function spendShares(gross: number, med: number, out: Float64Array): Float64Array {
  const z = gross > 0 ? Math.log(gross / Math.max(1, med)) / INCOME_SIGMA : TAX_Z[0];
  let q = 0, t = 0;
  if (z <= TAX_Z[0]) { q = 0; t = 0; } else if (z >= TAX_Z[4]) { q = 3; t = 1; } else { while (z > TAX_Z[q + 1]) q++; t = (z - TAX_Z[q]) / (TAX_Z[q + 1] - TAX_Z[q]); }
  for (let c = 0; c < N_CAT; c++) out[c] = CE_SHARE[q][c] + (CE_SHARE[Math.min(4, q + 1)][c] - CE_SHARE[q][c]) * t;
  return out;
}
const SHARES = new Float64Array(6);
/** Book a household's month of spending to the categories. */
function bookSpend(r: HouseholdRegister, a: HouseholdArrays, i: number, spend: number, med: number) {
  const cat = (r.flow.spendCat ??= zeroCat());
  spendShares(payOf(a, i), med, SHARES);
  const ws = a.wt[i] * spend;
  for (let c = 0; c < N_CAT; c++) cat[SPEND_CATS[c]] += ws * SHARES[c];
}
const zeroCat = (): Record<SpendCategory, number> => ({ groceries: 0, goods: 0, eatingOut: 0, services: 0, health: 0, education: 0 });
/** Renter head's age band (<25, 25-34, 35-44, 45-54, 55-64, 65+): ACS 2023 renter-occupied units by householder age. [S] */
const AGE_RENT = [0.11, 0.27, 0.20, 0.15, 0.13, 0.14];
/** All households, same bands (ACS 2023). [S] */
const AGE_ALL = [0.05, 0.16, 0.17, 0.17, 0.19, 0.26];
const AGE_LO = [19, 25, 35, 45, 55, 65], AGE_HI = [24, 34, 44, 54, 64, 85];
/** Adults per household 1/2/3+ (CPS 2024: 28% live alone; about 1.95 adults per household, 3+ adults — grown children, relatives, roommates — about a fifth). [S] */
const ADULTS = [0.28, 0.52, 0.20];
/** Children per household headed by someone 20-59, 0/1/2/3 (CPS 2024: ~0.56 children under 18 per household overall). [S] */
const KIDS = [0.50, 0.20, 0.19, 0.11];

// ---------------------------------------------------------------- the arrays
const FIELDS = {
  id: Uint32Array,
  wt: Float32Array,       // households this agent stands for
  age: Uint8Array,        // head's age, years (its band is ageBand)
  adults: Uint8Array,
  kids: Uint8Array,
  ten: Uint8Array,        // TEN_*
  blk: Int32Array,        // index into `blocks` for an island renter, else -1
  rent: Float32Array,     // a month, town dollars (renters)
  leaseEnd: Int32Array,   // month the lease ends (island renters)
  emp1: Int32Array, wage1: Float32Array, un1: Uint16Array,  // employer, annual wage (or pension, or the lost wage), months unemployed
  emp2: Int32Array, wage2: Float32Array, un2: Uint16Array,
  sav: Float32Array,      // liquid savings
  debt: Float32Array,     // card and other consumer debt
  debtRate: Float32Array, // its APR
  mort: Float32Array,     // mortgage balance
  mortRate: Float32Array,
  mortPmt: Float32Array,  // principal and interest, a month
  hval: Float32Array,     // the house's value (owners)
  arrears: Uint8Array,    // consecutive months short on housing
  credit: Uint8Array,     // band 0 excellent .. 3 poor
  clean: Uint8Array,      // months since the last missed payment (capped)
  yperm: Float32Array,    // permanent net income, a month
  ind1: Uint8Array, ind2: Uint8Array,  // each earner's industry (INDUSTRY_IDS index; IND_NONE before the firm books place it) — kept through a spell out of work
  // households stage 2
  emp3: Int32Array, wage3: Float32Array, un3: Uint16Array, ind3: Uint8Array,  // the other adults' earner (a grown child, a relative): OTHER_LF
  taste: Float32Array,    // its taste for the island, log points (LOC_SIGMA; NaN until drawn)
  owed: Float32Array,     // housing payments owed, dollars
  // households stage 4: the children's ages — the oldest and the youngest, the rest spaced between (KID_UNKNOWN before they are drawn);
  // whether the second adult is a partner (else every adult past the householder is an other adult), and the other adults' eldest's age
  kOld: Uint8Array, kYoung: Uint8Array, partner: Uint8Array, oAge: Uint8Array,
  // the buffer it keeps, in months of its permanent income (NaN: the age rule, `bufferOf`)
  bufM: Float32Array,
  // 1: it lost its home across the water for want of a home, not of money (the ladder's last rung), and takes the next one free (`readyToRent`)
  disp: Uint8Array,
  // its taste for owning, in OWN_SIGMA units about `ownMu` (NaN until drawn): persistent, drifting a little each decision (`ownTaste`)
  own: Float32Array,
  // FLATS_SEARCH_PLAN step 3: what a sitting island renter answered NOTICE_M before its lease ends — the renewal rent it
  // accepted (> 0), or −1: it gave notice and goes at the lease's end; 0 until it answers (a new lease, a save from before)
  renew: Float32Array,
  // its taste for the block it lives in (a standard Gumbel, `tasteOf`), kept from the look it signed on: what staying is worth to it at a renewal (step 4); NaN until known (`keptTaste`)
  tasteB: Float32Array,
  // FLATS_SEARCH_PLAN step 6: the months of its lease's rent still free (the landlord's posted free weeks, from the first month billed)
  free: Float32Array,
} as const;
/** A child's age the register has not drawn yet (a save from before stage 4). [M: a sentinel code — the largest Uint8.] */
const KID_UNKNOWN = 255;
/** Columns a save from before them does not carry, and what they hold then. [M: the sentinel codes above, not quantities.] */
const FIELD_DEFAULT: Partial<Record<keyof typeof FIELDS, number>> = { ind1: IND_NONE, ind2: IND_NONE, emp3: EMP_NONE, ind3: IND_NONE, taste: NaN, kOld: 255, kYoung: 255, partner: 255, oAge: 255, bufM: NaN, disp: 0, own: NaN, renew: 0, tasteB: NaN };
type FieldName = keyof typeof FIELDS;
export type HouseholdArrays = { [K in FieldName]: InstanceType<(typeof FIELDS)[K]> };
const FIELD_NAMES = Object.keys(FIELDS) as FieldName[];

export interface HouseholdFlows {
  /** Households (weighted) that left an island flat this month: moved, evicted, dissolved. */
  movedOut: number; movedIn: number;
  evictions: number; foreclosures: number;
  /** of the evictions, island renters', and households with nobody in work */
  evictIsland?: number; evictJobless?: number;
  /** Weighted spending and net income, a month — what stage 2 hands the shops. */
  spend: number; income: number;
  /** Households (weighted) that came to the region for work, and that left it out of work (stage 1b). */
  arrived?: number; left?: number;
  /** Households (weighted) that bought a home, and that sold and went back to renting (step 2). */
  bought?: number; sold?: number;
  /**
   * HOUSEHOLDS STAGE 2. Why island renter households left their flats this
   * month (weighted; MOVE_REASONS), the island leases that ended and how many
   * of them ended in a move, the households grown children formed, and the
   * owners who moved and bought again.
   */
  out?: Record<MoveReason, number>;
  leaseEnds?: number; leaseMoves?: number;
  formed?: number; rebought?: number;
  /** WORKERS (step 3): earners hired (from out of work or arriving), who quit for a better job, and who were laid off (weighted). */
  hires?: number; quits?: number; layoffs?: number;
  /** Positions filled this month by anyone — the jobless, a worker moving up, a household moving in (weighted): JOLTS's hires (Q_FILL). */
  filled?: number;
  /** LIFE (stage 4): people born and died, households that moved in together and couples that parted (weighted). */
  births?: number; deaths?: number; unions?: number; splits?: number;
  /** What Washington paid the households this month by their means: SNAP and the EITC (weighted; `fedTransfers`). */
  transfers?: number;
  /** SPENDING BY CATEGORY (stage 5): what the households spent this month on each (weighted; sums to `spend`). */
  spendCat?: Record<SpendCategory, number>;
}

/** Why a household left its island flat. */
export const MOVE_REASONS = ["rent", "afford", "job", "buy", "jobloss", "evict", "other", "ended"] as const;
export type MoveReason = (typeof MOVE_REASONS)[number];
const zeroOut = (): Record<MoveReason, number> => ({ rent: 0, afford: 0, job: 0, buy: 0, jobloss: 0, evict: 0, other: 0, ended: 0 });
/** One recent buyer, for the builders' sales (homeprice.ts salesPace): its month, gross pay a year and weight. */
export interface HomeBuyer { m: number; inc: number; w: number }

export interface HouseholdRegister {
  v: 1;
  /** Agents in use, the arrays' capacity, and the next id to issue. */
  n: number; cap: number; nextId: number;
  /** Weight of an island renter agent (1, or 2 in a town too big to hold one for one) and of a regional agent. */
  wIsland: number; wRegion: number;
  /** The indices last month, so incomes, rents and house values move with the town. */
  wageRef: number; costRef: number; homeRef: number;
  /** each industry's posted pay last month (economy.ts), what its earners' pay is indexed by */
  payRef?: number[];
  /** households a town that pays more than its prices has drawn, short of a whole one of the region's weight (MOVE_ELAST) */
  drawAcc?: number;
  /** ids of the households that came to the region last month: each looks at the island's flats in its first month, not on a lease's anniversary (FLATS_SEARCH_PLAN step 3) */
  fresh?: number[];
  /** The island renters' median income over the town's median, fixed at the opening. */
  renterInc: number;
  /** The flats' effective rent index and the wage index at the opening: the engine's own burden is 30% moved by their ratio. */
  rent0: number; wage0: number;
  /** A mainland flat's rent, a month, today: indexed by construction cost (the mainland's rent anchor, market.ts `locEff`). */
  mainRent: number;
  /**
   * THE MAINLAND'S RENTAL MARKET (REAL_ECONOMY_PLAN 5c, 2a; `tickMainland`):
   * its homes (weighted households' worth), the opening's homes, going rent,
   * flats' cap rate and cost index (the builders' pencil reads against them),
   * the renters there last month, its landlords' pricing state, the homes its
   * builders have started and when they finish, and this month's guest cards
   * (log of each looking household's budget over the going rent) and the
   * weight that signed. Absent until the first month a save runs it.
   */
  mk?: { homes: number; homes0: number; ask0: number; cap0: number; cost0: number; occ: number; roll: FlatRoll; pipe: { m: number; n: number }[]; cards: number[]; signed: number; ask12?: number[]; turn?: number[]; idle?: number; homesB?: number; askB?: number; askB0?: number; homeValue?: number; homeCost?: number; pencil?: number;
    /** the builders' pencil the month the mainland opened: the point its supply curve passes through (`tickMainland`) */
    pencil0?: number;
    /** the older tiers' homes the month the mainland opened: with homes0, the stock the supply curve passes through */
    homesB0?: number;
    /** movers with a job offer turned away for want of a home, still looking: their month, weight and bid (`tickMainland` ladder) */
    queue?: { m: number; w: number; bid: number }[];
    /** the older stock in vintage tiers, newest first (OLDER_TIERS): homes, going rent and opening rent of each */
    hB?: number[]; aB?: number[]; aB0?: number[] };
  /** Each island block of flats an agent can point at (bbl), append-only. */
  blocks: string[];
  /** Each street block's flat size: [sf, month read, month last seen] (see blockUnitSf). */
  unitMemo?: Record<string, number[]>;
  /** The month's flows. */
  flow: HouseholdFlows;
  /**
   * TENURE (step 2): renters' monthly hazard of buying at the opening — solved
   * so the opening's owners are a steady state (`tickTenure`) — the own-or-rent
   * cost the opening chose at (log), and the plats' houses already sold.
   */
  hBuy0?: number; tenRef?: number; homesSeen?: number;
  /**
   * HOUSEHOLDS STAGE 2: the centre of the households' taste for owning
   * (`ownMu`) and for the island (`locMu`), each solved once at the opening's
   * books (the opening's steady state); the households that want an island
   * flat this month (weighted: the flats' demand); the share of ending island
   * leases that end in a move, and the island renters' move-out rate a year,
   * each rolled over six months (the street's renewals and the player's flats
   * read them); the last twelve months' home buyers.
   */
  ownMu?: number; locMu?: number; islandWant?: number;
  /** Homes for sale in the region, households' worth: the ones owners left (sold up, died out), not yet bought (`tickTenure`). */
  resale?: number;
  /** the households across the water that wanted an island flat last month and found none empty (the street's waiting list) */
  unmet?: number;
  leaseMoveRate?: number; moveOutYr?: number;
  buyers?: HomeBuyer[];
  /** WORKERS (step 3): each firm's heads last month (employer code -> heads), and this month's layoff events by firm (code -> why id). */
  firmHc?: Record<number, number>; layoffWhy?: Record<number, number>;
  /** Each industry's openings still unfilled at the end of last month's matching: what a household may move to the region for. */
  vacLeft?: number[];
  /** the vacancies the town's firms posted this month (search and matching, matchJobs) */
  vacPosted?: number;
  /** The town's normal labour-market tightness (last month's month-end openings per jobless at the month's matching), learned over twenty years (MATCH_ETA). */
  thetaRef?: number;
  /** Set once `thetaRef` reads the month-end openings (JOLTS's count; matchJobs 3b): a register saved before learned it on the openings at the search. */
  thetaJolts?: 1;
  /** Last month's openings per jobless worker at the matching (SEP_ETA). */
  theta?: number;
  /** The nation's consumption mood (market.ts dem.cMood) the register opened in: its households' spending moves with the mood against it. */
  mood0?: number;
  /** The region's households (weighted) last month, what the mainland's rent moves with (HOUSING_SUPPLY_ELAST). */
  hhRef?: number;
  /** The region's renters' shelter index, chained, the last thirteen months (`shelterRead`), and the island flats' rent index last month. */
  shelterIdx?: number[]; mfRef?: number; mainRefS?: number;
  /** This month's move-outs from the player's blocks: the cause-ledger event per block (bbl -> why id). */
  flatWhy?: Record<string, number>;
  /** THE HOUSEHOLDS' YEAR (stage 5), rolled for the cause ledger: spending by category, net income, layoffs, the jobless rate and the wage index; the month each category's fall was last written. */
  yr?: { cat: Partial<Record<SpendCategory, number>>; income: number; layoffs: number; unemp: number; wage?: number; hh?: number; noted: Partial<Record<SpendCategory, number>> };
  /** The arrays (in memory), or their base64 (in a save). */
  a?: HouseholdArrays;
  packed?: Partial<Record<FieldName, string>>;
}

function alloc(cap: number): HouseholdArrays {
  const a = {} as Record<FieldName, unknown>;
  for (const k of FIELD_NAMES) a[k] = new FIELDS[k](cap);
  return a as HouseholdArrays;
}

function ensureCap(r: HouseholdRegister, need: number) {
  if (need <= r.cap) return;
  let cap = Math.max(64, r.cap);
  while (cap < need) cap *= 2;
  const a = alloc(cap), old = r.a!;
  for (const k of FIELD_NAMES) (a[k] as Uint8Array).set((old[k] as Uint8Array).subarray(0, r.n));
  r.a = a; r.cap = cap;
}

// ---------------------------------------------------------------- the stream
/** The households' stream, seeded from the campaign seed the way initStreams seeds every channel. */
function streamSeed(seed: number): number {
  let h = (2166136261 ^ (seed >>> 0)) >>> 0;
  const ch = "households";
  for (let i = 0; i < ch.length; i++) { h ^= ch.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) || 1;
}
type Rand = { u: () => number; n: () => number; done: () => void };
/** A draw on `s.streams.households` only — never `s.rng` or any other channel. */
function stream(s: GameState): Rand {
  let st = (s.streams?.households ?? streamSeed(s.seed ?? 1)) | 0;
  // mulberry32, step for step market.ts `mulberry32Step` (test/households.mjs
  // holds them equal), inlined so a month's ~50k draws allocate nothing
  const u = () => {
    st = (st + 0x6d2b79f5) | 0;
    let t = Math.imul(st ^ (st >>> 15), 1 | st);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = () => { const a = Math.max(1e-12, u()), b = u(); return Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b); };
  return { u, n, done: () => { if (s.streams) s.streams.households = st; } };
}
/** The stream's step, exported for the harness that holds it equal to market.ts mulberry32Step. */
export function householdStreamStep(st: number): number {
  const R = stream({ streams: { households: st }, seed: 1 } as unknown as GameState);
  return R.u();
}
const pick = (R: Rand, p: readonly number[]) => { let x = R.u(); for (let i = 0; i < p.length; i++) { x -= p[i]; if (x < 0) return i; } return p.length - 1; };

// ---------------------------------------------------------------- readers
export const ageBand = (age: number) => age < 25 ? 0 : age < 35 ? 1 : age < 45 ? 2 : age < 55 ? 3 : age < 65 ? 4 : 5;

/** The average tax rate on a household's gross income, interpolated across the quintiles. */
export function taxRate(gross: number, e: Econ): number {
  if (!(gross > 0)) return 0;
  const z = Math.log(gross / Math.max(1, medianIncome(e))) / INCOME_SIGMA;
  const zs = TAX_Z;
  if (z <= zs[0]) return TAX_RATES[0];
  if (z >= zs[4]) return TAX_RATES[4];
  let i = 0; while (z > zs[i + 1]) i++;
  return TAX_RATES[i] + (TAX_RATES[i + 1] - TAX_RATES[i]) * (z - zs[i]) / (zs[i + 1] - zs[i]);
}

/**
 * WHAT WASHINGTON PAYS A HOUSEHOLD OF ITS MEANS, a month (households stage 5,
 * 2026-10-29): the two federal programmes that reach most low-income working
 * households in cash or near-cash, at FY2024 rules, in dollars of the
 * reference table moved with the town's prices as the poverty line is.
 *   SNAP (USDA FNS, FY2024, 48 states): a household under 130% of the poverty
 *     line (gross) gets the maximum allotment for its size less 30% of its net
 *     income — gross less 20% of earnings, the standard deduction ($198) and
 *     the shelter cost over half of what is left (capped at $672). [S]
 *   EITC (IRS Rev. Proc. 2023-34, tax year 2024): on the couple's earnings, by
 *     its children (0 / 1 / 2 / 3+): phase-in 7.65 / 34 / 40 / 45% to a
 *     maximum of $632 / $4,213 / $6,960 / $7,830, phased out at 7.65 / 15.98 /
 *     21.06 / 21.06% from $10,330 / $22,720 (a single filer; $17,250 / $29,640
 *     a couple); none for a childless filer under 25 or past 64. Paid with the
 *     refund in spring; spread over the year here. [S]
 * NOT EVERY ELIGIBLE HOUSEHOLD TAKES THEM (households stage 6): SNAP reaches
 * about 82% of the eligible (USDA FNS, Reaching Those in Need, FY2018-19) and
 * the EITC about 78% (IRS, EITC participation rate, tax year 2020) [S]. Who
 * does not is a household's own and lasting (not knowing, the stigma, the
 * paperwork), so each household draws it once, from its id (`takesUp`), and
 * keeps it. (Non-takers are somewhat more often those due least — USDA — so
 * the share of the dollars left unclaimed is under this; the draw is even.)
 * Stages 4-5 paid both to every eligible household. The
 * register had neither: CBO's tax rates (TAX_RATES) count refundable credits
 * as transfers, not as negative tax, so the bottom fifth's EITC was missing,
 * and a family of four at the screen's limit fell short of its rent and its
 * food every month (households 4-5: island evictions ran ~11% in the opening
 * year against Eviction Lab's ~2.3%).
 */
const SNAP_MAX = [291, 535, 766, 973, 1155, 1386, 1532, 1751], SNAP_ADD = 219, SNAP_STD = 198, SNAP_SHELTER_CAP = 672;
const EITC = [[0.0765, 632, 0.0765, 10_330], [0.34, 4213, 0.1598, 22_720], [0.40, 6960, 0.2106, 22_720], [0.45, 7830, 0.2106, 22_720]];
const EITC_MARRIED_ADD = [17_250 - 10_330, 29_640 - 22_720, 29_640 - 22_720, 29_640 - 22_720];
const SNAP_TAKEUP = 0.82, EITC_TAKEUP = 0.78;
/** A household's lasting draw for whether it claims a programme: a fixed fraction from its id, one per programme. */
const takesUp = (id: number, salt: number, rate: number) => {
  let h = Math.imul((id | 0) ^ Math.imul(salt, 0x9e3779b9), 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296 < rate;
};
function fedTransfers(a: HouseholdArrays, i: number, e: Econ, grossMo: number, housing: number): number {
  const px = (e.priceLevel ?? 1) * (e.cpi ?? 1);
  const size = a.adults[i] + a.kids[i];
  // SNAP
  let snap = 0;
  const poverty = (POVERTY_1 + POVERTY_ADD * Math.max(0, size - 1)) * px / 12;
  if (grossMo <= 1.3 * poverty && takesUp(a.id[i], 1, SNAP_TAKEUP)) {
    const earned = slotEarn(a.emp1[i], a.wage1[i]) + slotEarn(a.emp2[i], a.wage2[i]) + slotEarn(a.emp3[i], a.wage3[i]);
    const adj = Math.max(0, grossMo - 0.2 * earned - SNAP_STD * px);
    const shelter = Math.min(SNAP_SHELTER_CAP * px, Math.max(0, housing - 0.5 * adj));
    const max = (size <= 8 ? SNAP_MAX[Math.max(1, size) - 1] : SNAP_MAX[7] + SNAP_ADD * (size - 8)) * px;
    snap = Math.max(0, max - 0.3 * Math.max(0, adj - shelter));
  }
  // the EITC, on the couple's earnings a year
  const kidsK = Math.min(3, a.kids[i]);
  let eitc = 0;
  if ((kidsK > 0 || (a.age[i] >= 25 && a.age[i] < 65)) && takesUp(a.id[i], 2, EITC_TAKEUP)) {
    const earnYr = 12 * (slotEarn(a.emp1[i], a.wage1[i]) + slotEarn(a.emp2[i], a.wage2[i])) / px;
    const [rate, max, out, start] = EITC[kidsK];
    const from = start + (a.partner[i] === 1 ? EITC_MARRIED_ADD[kidsK] : 0);
    eitc = Math.max(0, Math.min(rate * earnYr, max) - out * Math.max(0, earnYr - from)) * px / 12;
  }
  return snap + eitc;
}
/** A slot's earnings this month (a wage, not a pension or insurance). */
const slotEarn = (x: number, wage: number) => isWorking(x) ? wage / 12 : 0;

/** Non-housing subsistence, a month, at the town's prices. */
function subsistence(e: Econ, persons: number): number {
  return SUBSIST_SHARE * (POVERTY_1 + POVERTY_ADD * Math.max(0, persons - 1)) * (e.priceLevel ?? 1) * (e.cpi ?? 1) / 12;
}

type Block = { idx: number; target: number; let: number; unitSf: number;
  /** a street block (its households let it, stage 2): its flats, its draw on movers and its month's letting limit, in flats */
  street?: boolean; capU?: number; w?: number; limU?: number; rel?: number;
  /** its landlord's own estimate of the months a flat it lets out would stand empty at its ask (streetRolls.ts `priceFlats`) */
  fm?: number;
  /** what one of its flats is worth against the island's typical flat: its market rent a flat (`let` over `rel`) over the island's
   *  (the flats' geometric mean, by households) — the flat of like quality a household weighs it against (`wantsIsland`) */
  q?: number;
  /** a block of the player's, let by its households as a street block is (2026-12-11); `cut`: the households it may still hold
   *  when its owner emptied flats elsewhere (a buyout) or it holds more than its flats; `ins`: the flats it let this month */
  mine?: boolean; cut?: number; ins?: number;
  /** its posted terms beyond the ask (step 6): weeks free on a new lease (`let` is then the face less them), and a renewal at the face (`ra`) rather than less a turn */
  fw?: number; ra?: boolean };
/** The face a block posts: what a new lease is written at, its weeks free on top (`let` is what the first year pays). */
const faceOf = (b: Block) => b.let / (1 - (b.fw ?? 0) / 52);
/** The months of a new lease's rent its free weeks forgive. */
const freeMonthsOf = (b: Block) => ((b.fw ?? 0) * 12) / 52;

/**
 * THE ISLAND'S FLATS, AS HOUSEHOLDS: every street block's let flats (its roll,
 * streetRolls.ts) and every flat in the player's blocks (`Holding.occ`), each
 * block's flat size the street's own (`flatUnitSf`), and each block's rent for
 * a flat let this month — its newest lease cohort, or the street's average for
 * a block that has none. Pure: it reads the parcels and the state.
 */
type RawBlock = { bbl: string; units: number; unitSf: number; psf: number | null; street?: boolean; capU?: number; w?: number; limU?: number; rel?: number;
  /** its landlord's own estimate of the months a flat it lets out would stand empty at its ask (streetRolls.ts `priceFlats`) */
  fm?: number; mine?: boolean; cut?: number; fw?: number; ra?: boolean };
/**
 * A street block's flat size, through the register's memo when it has one.
 * Resolving 2,000 records a month was most of a region month's cost, and a
 * block's flat size changes only when the building does — which takes its
 * roll off the street while it is rebuilt — so a size is re-read when a block
 * was not on the street last month, and otherwise once a year (staggered).
 */
type UnitMemo = Record<string, number[]>;   // bbl -> [flat sf, month read, month last seen]
function blockUnitSf(s: GameState, parcels: ParcelTable, bbl: string, memo?: UnitMemo): number {
  const m = s.month, hit = memo?.[bbl];
  if (hit && hit[2] === m - 1 && m - hit[1] < 12 && hit.length > 3) { hit[2] = m; return hit[0]; }
  const rec = resolveRecBare(parcels, s, bbl);
  const cap = rec ? useRentableSf(rec, "multifamily") : 0;
  const unitSf = rec && cap > 0 ? Math.max(300, flatUnitSf(rec, cap)) : 0;
  if (memo) {
    // stagger the yearly re-reads across the months by the block's name
    let h = 0;
    for (let i = 0; i < bbl.length; i++) h = (h * 31 + bbl.charCodeAt(i)) | 0;
    memo[bbl] = [unitSf, hit ? m : m - (Math.abs(h) % 12), m, cap];
  }
  return unitSf;
}

function rawBlocks(s: GameState, parcels: ParcelTable, memo?: UnitMemo, all = false): { raw: RawBlock[]; psfAvg: number } {
  const e = s.econ;
  const raw: RawBlock[] = [];
  let rs = 0, sf = 0;
  for (const [bbl, roll] of Object.entries(e.flatRolls ?? {})) {
    if (!(roll.occ > 0) && !all) continue;
    const unitSf = blockUnitSf(s, parcels, bbl, memo);
    if (!(unitSf > 0)) continue;
    // the rent a flat lets for this month: the block's asking rent (streetRolls), else its newest lease
    let newest: { rent: number; endM: number } | null = null;
    for (const x of roll.l ?? []) if (!newest || x.endM > newest.endM) newest = x;
    const psf = roll.ask ?? roll.mkt ?? (newest ? newest.rent : null);
    // its free weeks, by the street's rule, against the face its sitting tenants pay (streetRolls.ts `freeWeeksFor`)
    const fw = psf !== null ? freeWeeksFor(psf, inPlacePsf(roll.l)) : 0;
    if (psf !== null) { rs += psf * roll.occ; sf += roll.occ; }
    const capSf = memo?.[bbl]?.[3] ?? 0;
    if (all && psf === null) continue;   // a block not yet priced by the street: next month
    raw.push(all
      ? { bbl, units: roll.occ / unitSf, unitSf, psf, street: true, capU: capSf / unitSf, w: roll.w ?? 1, limU: (roll.lim ?? 2 * unitSf) / unitSf, rel: roll.ask && roll.mkt ? roll.ask / roll.mkt : 1, fm: roll.fm, fw }
      : { bbl, units: roll.occ / unitSf, unitSf, psf });
  }
  const psfAvg = sf > 0 ? rs / sf : 0;
  for (const h of Object.values(s.holdings)) {
    // THE PLAYER'S FLATS ARE LET BY THE HOUSEHOLDS (2026-12-11). They were a
    // share of the building (leasing.ts) that the register followed: each
    // month a slice of the city's movers in square feet — 2 ft one month,
    // −6 the next, 9.69 of 10 flats paying — with move-outs a flat 45% a
    // year of whoever was in, a month after they signed a twelve-month
    // lease, and the register adding and dropping households at random to
    // match. Every street block's flats were already let by households that
    // chose them (stage 2), so the player played by a rulebook nobody else
    // did (PARITY_PLAN.md). Now a block of the player's is a door like any
    // other: households tour it, sign a year's lease at its ask, renew or
    // leave at the lease's end for their own reasons, and its occupancy and
    // roll are written from them (writeRolls). In the months before the
    // households first choose (`all` false) it is followed as before.
    if (all) {
      if (s.developments?.[h.bbl] || h.groundLeased) continue;
      const rec = resolveRecBare(parcels, s, h.bbl);
      if (!rec || rec.class === "land" || rec.class === "house" || !(rec.bldgArea > 0)) continue;
      const cap = useRentableSf(rec, "multifamily");
      if (!(cap > 0)) continue;
      const unitSf = Math.max(300, flatUnitSf(rec, cap));
      const capU = cap / unitSf;
      const units = (h.occ ?? 0) * capU;
      const d = heldFlatsDoor(s, rec, h, cap, unitSf);
      // a cut made since the households last wrote the block (a buyout, a
      // foreclosure's roll), or more households than it has flats (its flats
      // were re-counted): those over it leave
      const cutByOwner = h.flats !== undefined && (h.occ ?? 0) < h.flats.at - 1e-9;
      // its posted terms (step 6): the owner's free weeks on its ask as the
      // face; or, on the leasing office, the street's rule on the office's ask
      const own = h.flatsFreeW;
      const fw = own !== undefined ? Math.max(0, Math.min(12, Math.round(own))) : h.flatsPricing === "office" ? freeWeeksFor(d.ask, inPlacePsf(h.flats?.l)) : 0;
      const ask = own !== undefined ? d.ask * (1 - fw / 52) : d.ask;
      raw.push({
        bbl: h.bbl, units, unitSf, psf: ask, mine: true, capU, w: d.w, limU: d.lim / unitSf,
        rel: d.mkt > 0 ? ask / d.mkt : 1, fm: h.flats?.fm, cut: cutByOwner ? units : undefined, fw, ra: h.flatsRenew === "ask",
      });
      continue;
    }
    if (h.occ === undefined || !(h.occ > 0)) continue;
    const rec = resolveRecBare(parcels, s, h.bbl);
    if (!rec) continue;
    const cap = useRentableSf(rec, "multifamily");
    if (!(cap > 0)) continue;
    const unitSf = Math.max(300, flatUnitSf(rec, cap));
    raw.push({ bbl: h.bbl, units: h.occ * cap / unitSf, unitSf, psf: null });
  }
  return { raw, psfAvg };
}

/** The island's renter households as the engine's flats count them: every block's let feet over its flat size. Pure. */
export function islandRenterHouseholds(s: GameState, parcels: ParcelTable): number {
  return rawBlocks(s, parcels).raw.reduce((t, x) => t + x.units, 0);
}

function readBlocks(s: GameState, parcels: ParcelTable, r: HouseholdRegister, byHH = false): { list: Block[]; byIdx: Map<number, Block>; psfAvg: number } {
  const ix = new Map<string, number>();
  r.blocks.forEach((b, i) => ix.set(b, i));
  const idxOf = (bbl: string) => { let i = ix.get(bbl); if (i === undefined) { i = r.blocks.length; r.blocks.push(bbl); ix.set(bbl, i); } return i; };
  const memo = (r.unitMemo ??= {});
  const { raw, psfAvg } = rawBlocks(s, parcels, memo, byHH);
  for (const k in memo) if (memo[k][2] < s.month) delete memo[k];   // off the street, or let to nobody
  const list: Block[] = [];
  const byIdx = new Map<number, Block>();
  // Each block's households in agents: its let flats over the agent weight,
  // rounded on the running total so the town's sum is exact (rounding block
  // by block lost 8% of a weight-2 region's renters in its one-flat blocks).
  let cum = 0, done = 0;
  for (const x of raw) {
    const psf = x.psf ?? psfAvg;
    if (x.mine) {
      // its households are counted, not rounded into the town's running total
      const b: Block = { idx: idxOf(x.bbl), target: Math.round(x.units / r.wIsland), let: (psf * x.unitSf) / 12, unitSf: x.unitSf, mine: true, capU: x.capU, w: x.w, limU: x.limU, rel: x.rel, fm: x.fm, ins: 0, fw: x.fw, ra: x.ra,
        cut: x.cut !== undefined ? x.cut : (x.capU !== undefined ? Math.floor(x.capU + 1e-6) : undefined) };
      list.push(b); byIdx.set(b.idx, b);
      continue;
    }
    cum += x.units / r.wIsland;
    const target = Math.round(cum) - done;
    done += target;
    const b: Block = { idx: idxOf(x.bbl), target, let: (psf * x.unitSf) / 12, unitSf: x.unitSf, street: x.street, capU: x.capU, w: x.w, limU: x.limU, rel: x.rel, fm: x.fm, fw: x.fw };
    list.push(b); byIdx.set(b.idx, b);
  }
  // EACH FLAT AGAINST THE ISLAND'S TYPICAL FLAT (2026-12-14): its market rent
  // a flat over the geometric mean of every block's, weighed by households
  // (`q`). A household weighs a flat against a home of like quality across the
  // water (`wantsIsland`); the rent survey that gives the mainland's going
  // rent is for one standard home.
  let qW = 0, qS = 0;
  for (const b of list) { const mu = b.let / (b.rel ?? 1); if (mu > 0 && b.target > 0) { qW += b.target; qS += b.target * Math.log(mu); } }
  if (qW > 0) { const ref = qS / qW; for (const b of list) { const mu = b.let / (b.rel ?? 1); if (mu > 0) b.q = Math.exp(Math.log(mu) - ref); } }
  return { list, byIdx, psfAvg };
}

/**
 * THE LABOUR DEMAND: the city's firms this month (economy.ts `tickFirms`, run
 * before the register), each with its register employer code, industry and
 * heads, and each industry's heads and cash pay. Null before the books open,
 * or in a month they did not run. Pure.
 */
type Demand = { heads: Float64Array; codes: Int32Array[]; cum: Float64Array[]; live: Set<number>; pay: Float64Array;
  /** each firm's posted pay against its industry's average (economy.ts `postPayAndPrices`), by register employer code */
  rel: Map<number, number>;
  /** each firm's heads this month, by register employer code (workers: who is hiring and who is cutting) */
  hc: Map<number, number> };
function readDemand(s: GameState): Demand | null {
  const E = s.economy;
  if (!E || !E.cur || E.cur.m !== s.month) return null;
  const f = E.f, n = E.L.slot.n;
  const lists: { code: number; hc: number }[][] = Array.from({ length: N_IND }, () => []);
  const live = new Set<number>();
  const hc = new Map<number, number>(), rel = new Map<number, number>();
  const post = E.posted?.payIdx;
  for (let k = 0; k < n; k++) {
    const id = f.id[k], code = id >= 0 ? id : EMP_OFF + id;
    live.add(code); hc.set(code, f.hc[k]);
    if (post && f.pay[k] > 0 && post[f.ind[k]] > 0) rel.set(code, f.pay[k] / post[f.ind[k]]);
    if (f.hc[k] > 0) lists[f.ind[k]].push({ code, hc: f.hc[k] });
  }
  const codes = lists.map((l) => Int32Array.from(l, (x) => x.code));
  const cum = lists.map((l) => { let t = 0; return Float64Array.from(l, (x) => (t += x.hc)); });
  // an industry's going rate: what its firms posted (published a month on,
  // as the engine reads every economy number); a firm's own pay is that times
  // where its post stands in its industry this month (`rel`)
  const w = s.econ.wageIdx ?? 1, pub = s.econ.eco?.payIdx;
  const pay = new Float64Array(N_IND);
  for (let i = 0; i < N_IND; i++) pay[i] = industryCashPay(i, pub?.length === N_IND ? pub[i] : w);
  return { heads: Float64Array.from(E.cur.heads), codes, cum, live, pay, rel, hc };
}
/** What a firm pays a worker at its industry's average standing, a year: its industry's going rate x its own post. */
function firmPay(D: Demand, ind: number, code: number): number {
  return D.pay[ind] * (D.rel.get(code) ?? 1);
}
/** A firm of an industry, by its heads (one draw). */
function drawFirm(R: Rand, D: Demand, ind: number): number {
  const c = D.cum[ind], n = c.length, x = R.u() * (n ? c[n - 1] : 0);
  if (!n) return EMP_OTHER;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (c[mid] < x) lo = mid + 1; else hi = mid; }
  return D.codes[ind][lo];
}

// ---------------------------------------------------------------- one household
function addAgent(r: HouseholdRegister): number {
  ensureCap(r, r.n + 1);
  const i = r.n++;
  const a = r.a!;
  for (const k of FIELD_NAMES) (a[k] as Uint8Array)[i] = 0;
  a.id[i] = r.nextId++;
  a.blk[i] = -1; a.emp1[i] = EMP_NONE; a.emp2[i] = EMP_NONE; a.emp3[i] = EMP_NONE;
  a.ind1[i] = IND_NONE; a.ind2[i] = IND_NONE; a.ind3[i] = IND_NONE; a.taste[i] = NaN; a.bufM[i] = NaN; a.own[i] = NaN; a.tasteB[i] = NaN;
  return i;
}

/**
 * A household's people and pay. `income` is its market income in a normal
 * year (both earners' pay, or the pension). A head under 65 is in the labour
 * force, a second adult is with 70% odds (BLS: about 70% of married-couple
 * families have both spouses in the labour force when the head is of working
 * age); past 65 the household draws a pension.
 */
function fillPeople(R: Rand, a: HouseholdArrays, i: number, ageP: readonly number[], income: number, e: Econ, unemp: number, pension = 1) {
  const band = pick(R, ageP);
  a.age[i] = AGE_LO[band] + Math.floor(R.u() * (AGE_HI[band] - AGE_LO[band] + 1));
  a.adults[i] = 1 + pick(R, ADULTS);
  drawPartner(R, a, i);
  a.kids[i] = a.age[i] >= 20 && a.age[i] < 60 ? pick(R, KIDS) : 0;
  drawKidAges(R, a, i);
  const job = (emp: Int32Array, un: Uint16Array) => {
    emp[i] = R.u() < unemp ? EMP_UNEMP : EMP_OTHER;
    if (emp[i] === EMP_UNEMP) un[i] = 1 + Math.floor(R.u() * 10);
  };
  // the head works at its age's rate (LF_AGE); a head who does not draws the pension
  const works = R.u() < lfAge(a.age[i]);
  const other = othersOf(a, i) > 0 && R.u() < OTHER_LF;
  if (!works) {
    a.emp1[i] = EMP_RETIRED; a.wage1[i] = income * pension;
    if (other) { a.wage3[i] = income * 0.4; job(a.emp3, a.un3); }
    return;
  }
  const two = a.partner[i] === 1 && R.u() < 0.70 * lfAge(a.age[i]);
  if (two) { job(a.emp2, a.un2); }
  if (other) { job(a.emp3, a.un3); }
  job(a.emp1, a.un1);
  a.wage1[i] = income * payShare(a, i, 0); a.wage2[i] = two ? income * payShare(a, i, 1) : 0; a.wage3[i] = other ? income * payShare(a, i, 2) : 0;
  void e;
}
/**
 * WHO THE ADULTS ARE (households stage 4): a household of two or more adults
 * has a partner with 75% odds — CPS 2023: married couples 47% and unmarried
 * partners 7% of households, against the 72% with two or more adults [S~] —
 * and the rest are its other adults: past 38, a grown child born to a parent
 * of 20-32; younger, a relative or a roommate within a few years of the
 * householder (their eldest's age, `oAge`).
 */
function drawPartner(R: Rand, a: HouseholdArrays, i: number) {
  a.partner[i] = a.adults[i] >= 2 && R.u() < 0.75 ? 1 : 0;
  const age = a.age[i];
  a.oAge[i] = othersOf(a, i) > 0 ? (age >= 38 ? Math.max(18, age - 20 - Math.floor(R.u() * 13)) : Math.max(18, age - 3 + Math.floor(R.u() * 7))) : 0;
}
/** The adults who are neither the householder nor its partner. */
const othersOf = (a: HouseholdArrays, i: number) => Math.max(0, a.adults[i] - 1 - (a.partner[i] === 1 ? 1 : 0));
/**
 * A household's children's ages, drawn when the household is (the opening, an
 * arrival): the oldest at any age its head could have had it from eighteen,
 * under ADULT_AT, the others SIB_GAP apart below it.
 */
function drawKidAges(R: Rand, a: HouseholdArrays, i: number) {
  if (!(a.kids[i] > 0)) { a.kOld[i] = 0; a.kYoung[i] = 0; return; }
  const span = Math.max(0, Math.min(ADULT_AT - 1, a.age[i] - 18));
  a.kOld[i] = Math.floor(R.u() * (span + 1));
  a.kYoung[i] = Math.max(0, Math.round(a.kOld[i] - SIB_GAP * (a.kids[i] - 1)));
}
/**
 * An earner's share of its household's pay, as the opening draws it: head and
 * partner 60/40 (BLS: the wife's share of a dual-earner couple's pay ~ 38%),
 * and another adult — a grown child, most often — about a fifth of a couple's
 * pay or a third of a single head's. [S~]
 */
function payShare(a: HouseholdArrays, i: number, k: number): number {
  const two = a.emp2[i] !== EMP_NONE && a.emp2[i] !== EMP_RETIRED, other = a.emp3[i] !== EMP_NONE && a.emp3[i] !== EMP_RETIRED;
  const w = [1, two ? 0.667 : 0, other ? (two ? 0.4 : 0.5) : 0];
  const t = w[0] + w[1] + w[2];
  return w[k] / t;
}

/** Money at the opening: savings and card debt (SCF 2022: median renter liquid ~ 1.5 months of income, owners several; about half carry a card balance, ~15% of income at the median). [S] */
function fillMoney(R: Rand, a: HouseholdArrays, i: number, income: number, owner: boolean, e: Econ) {
  const mo = income / 12;
  a.sav[i] = mo * Math.exp(Math.log(owner ? 3 : 1.5) + 1.1 * R.n());
  a.credit[i] = Math.max(0, Math.min(3, Math.floor((owner ? 0.8 : 1.4) + 1.1 * R.u() + 0.5 * R.n())));
  a.debt[i] = R.u() < 0.5 ? income * 0.15 * Math.exp(0.8 * R.n()) : 0;
  a.debt[i] = Math.min(a.debt[i], CARD_LIMIT[a.credit[i]] * income * 1.2);
  a.debtRate[i] = shortIndexOf(e) / 100 + CARD_SPREAD[a.credit[i]];
  a.clean[i] = Math.floor(R.u() * 36);
  a.yperm[i] = mo * (1 - taxRate(income, e));
  a.bufM[i] = a.yperm[i] > 0 ? a.sav[i] / a.yperm[i] : NaN;
}

// ---------------------------------------------------------------- seeding
/**
 * THE OPENING. The island's renters one for one, block by block, at the rent
 * each block's leases carry; their incomes lognormal at INCOME_SIGMA round a
 * median set so the median household pays HH_RENT_SHARE0 of its income in
 * rent (the one level the engine's flats branch is built on). The region's
 * other households: the sample of REGION_N at the town's median income and
 * the same spread; the richest by a noisy rank own, enough of them that the
 * region's ownership rate is the nation's; the rest rent across the water.
 */
export function seedHouseholdRegister(s: GameState, parcels: ParcelTable): HouseholdRegister {
  const e = s.econ;
  const r: HouseholdRegister = {
    v: 1, n: 0, cap: 0, nextId: 1, wIsland: 1, wRegion: 1,
    wageRef: e.wageIdx ?? 1, costRef: e.costIdx ?? 1, homeRef: e.wageIdx ?? 1,
    renterInc: 1, mainRent: 0, blocks: [],
    rent0: e.effRentIdx?.multifamily ?? e.rentIdx?.multifamily ?? 1, wage0: e.wageIdx ?? 1,
    flow: { movedOut: 0, movedIn: 0, evictions: 0, foreclosures: 0, spend: 0, income: 0 },
  };
  r.a = alloc(0);
  const R = stream(s);
  const u0 = e.unemployment ?? 0.05;
  let B = readBlocks(s, parcels, r);
  const units = B.list.reduce((t, b) => t + b.target, 0);
  if (units + REGION_N > MAX_AGENTS) { r.wIsland = 2; B = readBlocks(s, parcels, r); }
  // the island's renters: rents first, so the income median can be read off them
  const rents: number[] = [];
  for (const b of B.list) for (let k = 0; k < b.target; k++) {
    const i = addAgent(r);
    const a = r.a!;
    a.wt[i] = r.wIsland; a.ten[i] = TEN_RENT; a.blk[i] = b.idx;
    // leases signed over the last year, at about the block's rent then
    a.rent[i] = b.let * Math.exp(0.06 * R.n());
    a.leaseEnd[i] = s.month + 1 + Math.floor(R.u() * 12);
    rents.push(a.rent[i]);
  }
  const sorted = [...rents].sort((x, y) => x - y);
  const rentMed = sorted.length ? sorted[sorted.length >> 1] : (B.psfAvg * 850) / 12;
  // THE INCOME MEDIAN THAT PUTS THE MEDIAN HOUSEHOLD AT HH_RENT_SHARE0, AFTER
  // THE LANDLORD'S SCREEN. Every island renter got past a screen (see
  // `screened`), so the opening's renters are drawn through the same one that
  // every later mover meets — otherwise the register opens on households no
  // landlord would have let to and drifts off its own opening as they move
  // out. The median is solved for, by bisection on fixed draws, so that the
  // screened households' median burden is the engine's 30%.
  const zs = Array.from({ length: r.n * SCREEN_TRIES }, () => R.n());
  const burdenMed = (med: number) => {
    const b = new Float64Array(r.n);
    for (let i = 0; i < r.n; i++) b[i] = (12 * r.a!.rent[i]) / screened(med, r.a!.rent[i], (k) => zs[i * SCREEN_TRIES + k]);
    b.sort();
    return b.length ? b[b.length >> 1] : HH_RENT_SHARE0;
  };
  let lo = (12 * rentMed) / HH_RENT_SHARE0 / 4, hi = (12 * rentMed) / HH_RENT_SHARE0 * 4;
  for (let it = 0; it < 40; it++) { const mid = Math.sqrt(lo * hi); if (burdenMed(mid) > HH_RENT_SHARE0) lo = mid; else hi = mid; }
  const incMed = Math.sqrt(lo * hi);
  r.renterInc = incMed / Math.max(1, medianIncome(e));
  r.mainRent = rentMed;
  for (let i = 0; i < r.n; i++) {
    const income = screened(incMed, r.a!.rent[i], (k) => zs[i * SCREEN_TRIES + k]);
    fillPeople(R, r.a!, i, AGE_RENT, income, e, u0);
    fillMoney(R, r.a!, i, income, false, e);
  }
  // THE REGION'S OTHER HOUSEHOLDS, AS MANY AS THE OPENING'S JOBS NEED
  // (2026-10-28, step 2). The register is the town's people now, so the
  // region holds the households whose earners the town's jobs employ at the
  // opening's jobless rate: the sample is drawn first, and each agent weighs
  // what puts its labour force at the jobs over one less that rate. (It was
  // the engine's population over the average household, which at the
  // register's ~1.1 earners a household is about a quarter short of workers:
  // the first year's arrivals made up the difference.)
  const lfOf = (i: number) => [r.a!.emp1[i], r.a!.emp2[i], r.a!.emp3[i]].filter((x) => x !== EMP_NONE && x !== EMP_RETIRED).length;
  let islandLf = 0;
  for (let i = 0; i < r.n; i++) islandLf += r.wIsland * lfOf(i);
  const first = r.n;
  const score: number[] = [];
  const inc: number[] = [];
  let sampleLf = 0;
  for (let k = 0; k < REGION_N; k++) {
    const i = addAgent(r);
    const income = medianIncome(e) * Math.exp(INCOME_SIGMA * R.n());
    inc.push(income);
    // a head past working draws Social Security on the pay its draw stands for (SS_REPLACE), as every
    // later retirement does (2026-11-12: it drew the whole draw, and the opening's retired households
    // had a median income of $59,700 against $38,600 for one earner in work)
    fillPeople(R, r.a!, i, AGE_ALL, income, e, u0, SS_REPLACE);
    sampleLf += lfOf(i);
    // within an age, ownership rises with income (Census HVS by income)
    score.push(Math.log(income / medianIncome(e)) + 0.8 * R.n());
  }
  const lfNeed = (e.jobs ?? 0) / Math.max(0.5, 1 - u0);
  r.wRegion = Math.max(0.01, (lfNeed - islandLf) / Math.max(1, sampleLf));
  for (let k = 0; k < REGION_N; k++) r.a!.wt[first + k] = r.wRegion;
  // WHO OWNS, BY AGE (households stage 6): in each band of the householder's
  // age, the richest of the region's sample by a noisy rank own, enough that
  // the band's ownership — the island's renters of that age counted — is the
  // HVS's for the age (OWN_BY_AGE), which at the nation's mix of ages is the
  // nation's 65.6%. (It was one cut over all ages with a made-up lean to age:
  // the opening came out 36 / 44 / 55 / 62 / 76 / 84% by age against the
  // HVS's 26 / 39 / 62 / 70 / 75 / 79.)
  const islB = [0, 0, 0, 0, 0, 0], regB = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < first; i++) islB[ageBand(r.a!.age[i])] += r.wIsland;
  const byBand: number[][] = [[], [], [], [], [], []];
  for (let k = 0; k < REGION_N; k++) { const b = ageBand(r.a!.age[first + k]); regB[b] += r.wRegion; byBand[b].push(score[k]); }
  const cutB = byBand.map((l, b) => {
    const own = OWN_BY_AGE[b] * (islB[b] + regB[b]), nOwn = Math.min(l.length, Math.round(own / r.wRegion));
    return nOwn <= 0 ? Infinity : [...l].sort((x, y) => y - x)[nOwn - 1];
  });
  const mRate = mortgageRate(e);
  for (let k = 0; k < REGION_N; k++) {
    const i = first + k, a = r.a!, income = inc[k];
    const owner = score[k] >= cutB[ageBand(a.age[i])];
    fillMoney(R, a, i, income, owner, e);
    if (owner) {
      a.ten[i] = TEN_OWN;
      if (R.u() < MORTGAGED) {
        // the payment a household took on, about a fifth of its income (AHS
        // 2023 median mortgage payment to income ~ 17-20%), at the rate of the
        // year it bought — the book's rates sit under today's on average
        const rate = Math.max(0.025, Math.min(0.12, mRate - 0.01 + 0.01 * R.n()));
        const left = 24 + Math.floor(R.u() * 312);
        const pmt = 0.20 * (income / 12) * Math.exp(0.25 * R.n());
        const m = rate / 12;
        a.mortRate[i] = rate; a.mortPmt[i] = pmt;
        a.mort[i] = (pmt * (1 - Math.pow(1 + m, -left))) / m;
        a.hval[i] = a.mort[i] / (0.35 + 0.5 * R.u());
      } else {
        a.hval[i] = 4 * income * Math.exp(0.3 * R.n());
      }
    } else {
      a.ten[i] = TEN_MAINLAND;
      // the opening's mainland renters at the going rent, or a cheaper flat their pay carries
      const pay = payOf(a, i);
      a.rent[i] = pay > 0 ? Math.min(rentMed, (SCREEN * pay) / 12) : rentMed;
    }
  }
  // each household's permanent income, on the pay and pensions it opens with
  for (let i = 0; i < r.n; i++) openPermIncome(r.a!, i, e);
  R.done();
  return r;
}

// ---------------------------------------------------------------- the month
/**
 * THE LANDLORD'S SCREEN. A renter household applying for a flat whose rent
 * would take more than SCREEN of its income is turned away and the flat goes
 * to the next applicant; after SCREEN_TRIES applicants with none passing, it
 * goes to the strongest of them — a landlord picks its best applicant, not
 * its last (2026-11-12: it was the last, and the opening let 15% of the
 * island's flats to households paying over 70% of their income, who fell
 * behind and were evicted in months 4-9: 40-66 evictions a month, the first
 * year's 17% vacancy and halved rents on every seed). Landlords' income tests run from 2.5 to 3 times the rent (33-40%);
 * 50% allows for guarantors, vouchers and savings shown in lieu (NMHC/NAA
 * screening surveys) — a fact about the trade, not a fit. [S]
 */
const SCREEN = 0.5, SCREEN_TRIES = 3;
function screened(median: number, rentMo: number, z: (k: number) => number): number {
  let best = 0;
  for (let k = 0; k < SCREEN_TRIES; k++) {
    const income = median * Math.exp(INCOME_SIGMA * z(k));
    if ((12 * rentMo) / income <= SCREEN) return income;
    best = Math.max(best, income);
  }
  return best;
}

/** A household's pay a year: every slot's wage, pension or lost wage (what it spends from and expects to earn). */
const payOf = (a: HouseholdArrays, i: number) => a.wage1[i] + a.wage2[i] + a.wage3[i];
/**
 * THE INCOME A LANDLORD CAN VERIFY, a year (2026-11-07): a working wage, a
 * pension, and unemployment insurance only while it runs (grossOf). The move-in
 * screens read payOf, which keeps a jobless earner's lost wage, so a household
 * with no pay at all passed a 2.5-3x-income test on money it did not have: in
 * a wave of arrivals the newcomers signed island flats, ran through about a
 * month and a half of savings and were evicted in a cascade (island evictions
 * 4-6x the control in years 2-3), so vacancy ROSE when demand arrived (the
 * +30% population shock, BACKWARDS on three seeds). Screening practice checks
 * current, documented income (NMHC/NAA, the surveys SCREEN already cites).
 * Sitting tenants are not screened again at renewal, and spending still reads
 * payOf.
 */
const verifiedPay = (a: HouseholdArrays, i: number) => 12 * grossOf(a, i);

// ---------------------------------------------------------------- where a renter lives (stage 2)
/** One earner's cost a month of crossing the water to work and back (homeprice.ts COMMUTE), at its pay. */
function crossCostMo(e: Econ, wage: number): number {
  const km = 2 * 1.3 * 250 * CROSS_KM;   // a year: there and back, on the road, each working day
  return (km * (COMMUTE.perKm * (e.wageIdx ?? 1) + (COMMUTE.vot * (wage / 2080)) / COMMUTE.kmh)) / 12;
}
/** What living on the island saves this household a month in commuting (negative: it costs). */
function commuteSaving(a: HouseholdArrays, i: number, e: Econ): number {
  let s = 0;
  const E = [a.emp1[i], a.emp2[i], a.emp3[i]], W = [a.wage1[i], a.wage2[i], a.wage3[i]];
  for (let k = 0; k < 3; k++) {
    if (E[k] >= 0) s += crossCostMo(e, W[k]);              // works for one of the island's firms
    else if (E[k] < EMP_OFF) s -= crossCostMo(e, W[k]);    // works off the map, across the water
  }
  return s;
}
function ensureTaste(R: Rand, a: HouseholdArrays, i: number) {
  if (Number.isNaN(a.taste[i])) a.taste[i] = LOC_SIGMA * R.n();
}
/** The month's island rents and economy, for the matching a move does (set for the length of a tick). */
let CTX: { e: Econ; letAvg: number; q?: Map<number, number> } | null = null;
/**
 * How far over the mainland's rent (log) this household would pay to live on
 * the island: its taste, the island's amenity centre and its commute saving
 * over the mainland rent. It wants an island flat at `rentIsl` when the log of
 * that over the mainland's going rent is no more than this — and it passes the
 * landlord's screen there.
 */
function islandPull(r: HouseholdRegister, a: HouseholdArrays, i: number, e: Econ): number {
  return a.taste[i] + (r.locMu ?? 0) + commuteSaving(a, i, e) / Math.max(1, r.mainRent);
}
/**
 * Does it want an island flat at `rentIsl`? `move` is what moving costs it in
 * the same log terms (MOVE_LOG): a sitting tenant stays unless the mainland
 * beats its flat by more than the move (+MOVE_LOG), a household across the
 * water comes only if the island beats the mainland by more than it
 * (-MOVE_LOG). Without it, a tenant left over a rent a point too dear and the
 * island's renters turned over 73% a year.
 */
/*
 * ...AGAINST A HOME OF LIKE QUALITY (2026-12-14). `rentIsl` is the rent of a
 * flat of quality `q` (Block.q: its market rent against the island's typical
 * flat's), and the household weighs it against the rent of a home like it
 * across the water — `q` times the mainland's going rent for the standard
 * home — not against the standard home whatever the flat. Weighed against the
 * standard home, a larger or better-placed flat was dearer than the mainland
 * by exactly its premium to every household, however rich: the guest cards at
 * the island's best blocks read under their market, their landlords cut to
 * them every month, and the flats' prime band's rent swing fell from 1.0 to
 * 0.22-0.35 of its premium in twenty years (seeds 7919, 12007; tools/mdga/
 * flat-bands.mjs) — buyers read it as the prime flats' rents growing 2-5% a
 * year slower than the class's and priced every prime block for it. What a
 * household can pay still binds in dollars: the landlord's screen is on the
 * rent itself, so the dearest flats go to the households that can carry them
 * (sorting by income, Rosen 1974 hedonic pricing). [D: no constant.]
 */
function wantsIsland(r: HouseholdRegister, a: HouseholdArrays, i: number, e: Econ, rentIsl: number, move = 0, q = 1): boolean {
  if (r.locMu === undefined) return true;   // before the opening's books, nobody has chosen yet
  // the landlord's screen is for a household moving in: a sitting tenant is
  // not screened again at renewal (a quarter of US renters pay over half
  // their income in rent, Harvard JCHS) — it stays while it can pay
  const inc = verifiedPay(a, i);
  if (move <= 0 && (!(inc > 0) || (12 * rentIsl) / inc > SCREEN)) return false;
  return Math.log(rentIsl / (Math.max(1, r.mainRent) * q)) <= islandPull(r, a, i, e) + move;
}

/**
 * THE MOST IT WOULD PAY for an island flat, a month — what it writes on a
 * block's guest card: the island's pull on it over the mainland's rent, less
 * the move (`wantsIsland` for a household across the water, solved for the
 * rent), and no more than the landlord's income screen lets it sign for.
 * Undefined before the opening's books, when nobody has chosen yet.
 */
function budgetOf(r: HouseholdRegister, a: HouseholdArrays, i: number, e: Econ, move = MOVE_LOG, q = 1): number | undefined {
  if (r.locMu === undefined) return undefined;
  const inc = verifiedPay(a, i);
  if (!(inc > 0)) return 0;
  return Math.min(Math.max(1, r.mainRent) * q * Math.exp(islandPull(r, a, i, e) - move), (SCREEN * inc) / 12);
}
// ---------------------------------------------------------------- what a flat is worth to a household (FLATS_SEARCH_PLAN.md step 2)
/**
 * HOW MUCH MORE A RICHER HOUSEHOLD SPENDS ON ITS HOME: the income elasticity
 * of renters' housing demand, about 0.4-0.7 in the US (Mayo 1981, a survey of
 * the estimates; Albouy, Ehrlich & Liu 2016, ~0.6 within metros) [S~]. Two
 * things scale with it here: what a household will pay for a block's place
 * and finish over the typical flat's (a richer one values a dear address or a
 * fine building more), and how much a dollar of rent matters to it against
 * its taste for a place (Bayer, Ferreira & McMillan 2007: the price
 * coefficient falls with income) — each measured against the town's average
 * renter, who values every block at its market rent.
 */
const HOUSING_INC_ELAST = 0.5;
/**
 * A HOUSEHOLD'S TASTE FOR A PLACE, as a share of its rent (the scale of a
 * Gumbel; the logit of discrete-choice housing models). Derived as office's
 * TASTE is (tenantMarket.ts): a flat on the market about a month means a
 * block's lettings answer its ask with eps = 1 + 12/1 = 13 (streetRolls.ts
 * MF_EPS), and the scale is (S/(S+1)) / eps with a shortlist of S. At that, a block 10% over
 * its market gets about a quarter of the households it would at the market,
 * not none. [D: from the months on market and the shortlist; no constant.]
 */
const MF_TASTE = (SHORTLIST / (SHORTLIST + 1)) / MF_EPS;
/** The mean of a standard Gumbel (Euler-Mascheroni), for the expected best of a shortlist [D]. */
const EULER = 0.5772156649015329;

/**
 * WHERE ITS PEOPLE WORK (FLATS_SEARCH_PLAN.md step 2b). An earner placed with
 * one of the island's named firms (employer code = the firm's id, Tenant.fid)
 * works in that firm's building: the street's roll or a holding that houses
 * it (the largest floor it holds, when it has more than one). Its commute
 * from a block is the crow-flies distance to that building, on the road and
 * back each working day (homeprice.ts COMMUTE: 1.3 on the road per crow km,
 * 250 days), at the running cost of a car and half its wage for the time —
 * the same facts as the crossing (`crossCostMo`). Each household weighs the
 * blocks by its own trips over the average renter household's: a block's
 * market rent already prices what the typical household's trips cost from
 * there (P1), so only the difference is this household's own. An earner
 * across the water or not yet placed has no island workplace here (the
 * crossing is in `islandPull`). [D: no constant.]
 */
type JobGeo = {
  /** each firm's building (km east and north of the town's first block) and its trips' mean distance from the town's flats */
  fx: Map<number, number>; fy: Map<number, number>; dbar: Map<number, number>;
  /** each block's position (km), by block index (NaN: no record) */
  bx: Float64Array; by: Float64Array;
  /** at each block, the average renter household's trips over their own mean ($ a month) */
  rel: Float64Array };
/** An earner's commute, $ a month for each crow-flies km between its flat and its work (homeprice.ts COMMUTE, as `crossCostMo`). */
function commuteRate(e: Econ, wage: number): number {
  return (2 * 1.3 * 250 * (COMMUTE.perKm * (e.wageIdx ?? 1) + (COMMUTE.vot * (wage / 2080)) / COMMUTE.kmh)) / 12;
}
const kmApart = (x0: number, y0: number, x1: number, y1: number) => Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0));
function jobGeo(s: GameState, parcels: ParcelTable, r: HouseholdRegister, a: HouseholdArrays, e: Econ, list: Block[], byHH: boolean): JobGeo | undefined {
  if (!byHH || !r.blocks.length) return undefined;
  const c0 = parcels[r.blocks[0]]?.centroid;
  if (!c0) return undefined;
  const kmLat = M_PER_DEG_LAT / 1000, kmLon = kmLat * Math.cos((c0[1] * Math.PI) / 180);
  const at = (bbl: string): [number, number] | undefined => {
    const c = parcels[bbl]?.centroid;
    return c ? [(c[0] - c0[0]) * kmLon, (c[1] - c0[1]) * kmLat] : undefined;
  };
  // each firm's building: the largest floor it holds (ties: the lower lot code)
  const best = new Map<number, { sf: number; bbl: string }>();
  const see = (bbl: string, ts: { fid?: number; sf: number }[] | undefined) => {
    for (const t of ts ?? []) {
      if (t.fid === undefined || !(t.sf > 0)) continue;
      const o = best.get(t.fid);
      if (!o || t.sf > o.sf || (t.sf === o.sf && bbl < o.bbl)) best.set(t.fid, { sf: t.sf, bbl });
    }
  };
  for (const [bbl, roll] of Object.entries(s.econ.streetRolls ?? {})) see(bbl, roll.t);
  for (const [bbl, h] of Object.entries(s.holdings)) see(bbl, h.tenants);
  const fx = new Map<number, number>(), fy = new Map<number, number>();
  for (const [fid, o] of best) { const p = at(o.bbl); if (p) { fx.set(fid, p[0]); fy.set(fid, p[1]); } }
  const nB = r.blocks.length, bx = new Float64Array(nB).fill(NaN), by = new Float64Array(nB).fill(NaN);
  for (let k = 0; k < nB; k++) { const p = at(r.blocks[k]); if (p) { bx[k] = p[0]; by[k] = p[1]; } }
  // the town's flats, by the households they hold
  const flats: { k: number; w: number }[] = [];
  let wF = 0;
  for (const b of list) if ((b.street || b.mine) && (b.capU ?? 0) > 0 && Number.isFinite(bx[b.idx])) { flats.push({ k: b.idx, w: b.capU! }); wF += b.capU!; }
  if (!(wF > 0)) return undefined;
  // the renters' trips, by firm ($ a month a km, by weight), in the order the register first names each firm
  const trips = new Map<number, number>();
  let hh = 0;
  for (let i = 0; i < r.n; i++) {
    if (a.ten[i] !== TEN_RENT) continue;
    hh += a.wt[i];
    for (const [f, w] of [[a.emp1[i], a.wage1[i]], [a.emp2[i], a.wage2[i]], [a.emp3[i], a.wage3[i]]]) {
      if (f >= 0 && fx.has(f)) trips.set(f, (trips.get(f) ?? 0) + a.wt[i] * commuteRate(e, w));
    }
  }
  const dbar = new Map<number, number>();
  for (const [f, x] of fx) {
    const y = fy.get(f)!;
    let d = 0;
    for (const q of flats) d += q.w * kmApart(bx[q.k], by[q.k], x, y);
    dbar.set(f, d / wF);
  }
  const rel = new Float64Array(nB);
  if (hh > 0) for (const q of flats) {
    let c = 0;
    for (const [f, t] of trips) c += t * (kmApart(bx[q.k], by[q.k], fx.get(f)!, fy.get(f)!) - dbar.get(f)!);
    rel[q.k] = c / hh;
  }
  return { fx, fy, dbar, bx, by, rel };
}
/**
 * WHAT A HOUSEHOLD NEEDS IN SPACE, against the average renter's: its persons
 * on the scale of the HHS poverty guideline (POVERTY_1 and POVERTY_ADD a
 * person after the first), the government's own measure of how a household's
 * needs grow with its size. A flat bigger than the typical one is worth that
 * much more to a household that needs more room, and less to one alone. [D]
 */
const needOf = (a: HouseholdArrays, i: number) => POVERTY_1 + POVERTY_ADD * Math.max(0, a.adults[i] + a.kids[i] - 1);
/** The month's references for valuing flats: the median pay, the average renter's pay term and needs, the typical flat's market rent, $/sf and size (log), and where the town works. */
type FlatValueCtx = { yRef: number; yBar: number; nBar: number; lnM: number; lnP: number; lnS: number; geo?: JobGeo };
function flatValueCtx(r: HouseholdRegister, a: HouseholdArrays, e: Econ, list: Block[], byHH: boolean, geo?: JobGeo): FlatValueCtx {
  const yRef = Math.max(1, medianIncome(e));
  let ys = 0, yw = 0, ns = 0;
  for (let i = 0; i < r.n; i++) if (a.ten[i] === TEN_RENT) { ys += a.wt[i] * Math.pow(Math.max(0, verifiedPay(a, i)) / yRef, HOUSING_INC_ELAST); ns += a.wt[i] * needOf(a, i); yw += a.wt[i]; }
  let w = 0, mu = 0, ps = 0, ss = 0;
  for (const b of list) {
    if (!(byHH && (b.street || b.mine))) continue;
    const cap = b.capU ?? 0, mkt = b.let / (b.rel ?? 1);
    if (!(cap > 0) || !(mkt > 0) || !(b.unitSf > 0)) continue;
    w += cap; mu += cap * Math.log(mkt); ps += cap * Math.log(mkt / b.unitSf); ss += cap * Math.log(b.unitSf);
  }
  return { yRef, yBar: yw > 0 && ys > 0 ? ys / yw : 1, nBar: yw > 0 ? ns / yw : POVERTY_1, lnM: w > 0 ? mu / w : 0, lnP: w > 0 ? ps / w : 0, lnS: w > 0 ? ss / w : 0, geo };
}
/** A household as it values flats this month (`flatValue`); built only for one with pay (a budget over zero). */
type HouseholdView = { lnPull: number; kq: number; kn: number; sig: number; screen: number;
  /** its earners at the island's firms: firm id and $ a month a km, in pairs */
  jobs: number[] };
function householdView(r: HouseholdRegister, a: HouseholdArrays, i: number, e: Econ, V: FlatValueCtx, move: number): HouseholdView {
  const pay = verifiedPay(a, i);
  // its pay against the town's average renter's, in the housing-demand term (1 for the average renter)
  const y = Math.pow(Math.max(0, pay) / V.yRef, HOUSING_INC_ELAST) / V.yBar;
  const jobs: number[] = [];
  if (V.geo) for (const [f, w] of [[a.emp1[i], a.wage1[i]], [a.emp2[i], a.wage2[i]], [a.emp3[i], a.wage3[i]]]) {
    if (f >= 0 && V.geo.fx.has(f)) jobs.push(f, commuteRate(e, w));
  }
  return {
    // the most it would pay for the typical island flat over staying across the water (`wantsIsland` solved for the rent), log
    lnPull: Math.log(Math.max(1, r.mainRent)) + islandPull(r, a, i, e) - move,
    kq: y - 1,
    // its needs in space against the average renter's (`needOf`)
    kn: needOf(a, i) / V.nBar - 1,
    sig: MF_TASTE * y,
    // the landlord's income screen: the most it may sign for (a fact about the trade, SCREEN)
    screen: (SCREEN * pay) / 12,
    jobs,
  };
}
/**
 * WHAT A FLAT IS WORTH TO THIS HOUSEHOLD OVER WHAT IS ASKED, log of the
 * rent: the most it would pay for the typical flat (its pull to the island),
 * scaled by this flat's market rent over the typical flat's (its size, its
 * block, its street, as the market prices them), with this block's $/sf over
 * the typical worth more to a household that spends more on its home than
 * the average renter and less to one that spends less — over the block's
 * ask. Zero: it would just as soon stay where it is.
 */
function flatValue(hv: HouseholdView, b: Block, V: FlatValueCtx): number {
  const mkt = b.let / (b.rel ?? 1);
  let v = hv.lnPull - V.lnM + hv.kq * (Math.log(mkt / b.unitSf) - V.lnP) + hv.kn * (Math.log(b.unitSf) - V.lnS) - Math.log(b.rel ?? 1);
  // its own trips from here, over the average renter's (`jobGeo`), as a share of the flat's market rent
  const g = V.geo;
  if (g && Number.isFinite(g.bx[b.idx]) && mkt > 0) {
    let c = 0;
    for (let k = 0; k < hv.jobs.length; k += 2) {
      const f = hv.jobs[k];
      c += hv.jobs[k + 1] * (kmApart(g.bx[b.idx], g.by[b.idx], g.fx.get(f)!, g.fy.get(f)!) - g.dbar.get(f)!);
    }
    v -= (c - g.rel[b.idx]) / mkt;
  }
  return v;
}
/**
 * ITS TASTE FOR ONE BLOCK: a standard Gumbel from a hash of who it is (the
 * record's id, which of its households) and which block — the same every time
 * that household looks at that block, and no random stream advanced. Random
 * utility: who this household is, not a roll of whether it signs. [D]
 */
function tasteOf(id: number, h: number, blockIdx: number): number {
  return gumbel(hash01(`fl:${id}:${h}:${blockIdx}`));
}
/**
 * AN ISLAND RENTER'S TASTE FOR ITS OWN BLOCK (step 4): the one it signed on,
 * kept. A household found in its flat with none kept (the opening's renters,
 * a save from before) chose that block as the best of a shortlist, so its
 * taste is the best of SHORTLIST of its tastes for the block. Read as an
 * average taste, the opening's renters valued their own flats below any the
 * street showed, and four in five moved in the first year (seeds 0-1).
 * [D: the shortlist's best; no constant.]
 */
function keptTaste(a: HouseholdArrays, i: number): number {
  if (Number.isNaN(a.tasteB[i])) {
    let t = -Infinity;
    for (let k = 1; k <= SHORTLIST; k++) t = Math.max(t, tasteOf(a.id[i], k, a.blk[i]));
    a.tasteB[i] = t;
  }
  return a.tasteB[i];
}
/**
 * WHAT LOOKING ON IS WORTH, by the looks left before its deadline (index 0:
 * none left — staying where it is, worth 0). With a Gumbel taste for each
 * place the expected best of a shortlist of S is the logsum of the flats it
 * could take, sig·(γ + ln(S · mean exp(v/sig))) over this month's listings as
 * a shortlist draws them; one more look is worth the better of that and the
 * looks after it (McCall 1970's reservation, with a deadline). It signs a
 * flat that beats the value of looking on, so it is choosy with weeks in hand
 * and takes what it can at the end — and no rent over any line is "never".
 * (The hours a look takes — half a dozen tours at half the wage, USDOT — come
 * to about 1% of a year's rent, and are left out.) [D: no constant.]
 */
function reserveOf(hv: HouseholdView, rooms: { b: Block; room: number }[], listW: (x: any) => number, need: number, V: FlatValueCtx, looks = NOTICE_M): number[] {
  const vs = rooms.map((x) => (x.room >= need && faceOf(x.b) <= hv.screen && listW(x) > 0 ? flatValue(hv, x.b, V) : -Infinity));
  // its shortlists are drawn from the listings it can carry (the seekers' loop), so the mean is over those
  let wTot = 0;
  for (const x of rooms) if (faceOf(x.b) <= hv.screen) wTot += listW(x);
  let mx = -Infinity;
  for (const v of vs) if (v > mx) mx = v;
  let sum = 0;
  if (mx > -Infinity) for (let k = 0; k < rooms.length; k++) if (vs[k] > -Infinity) sum += listW(rooms[k]) * Math.exp((vs[k] - mx) / hv.sig);
  // ln of S times the mean of exp(v/sig) over the listings (a full block or one it cannot pay for adds nothing)
  const lnS = sum > 0 && wTot > 0 ? Math.log(SHORTLIST) + mx / hv.sig + Math.log(sum / wTot) : -Infinity;
  const res = [0];
  for (let j = 1; j < looks; j++) {
    // (with nothing on the market it could take, a look is worth no more than the looks after it)
    if (lnS === -Infinity) { res.push(res[j - 1]); continue; }
    const z = res[j - 1] / hv.sig;
    const lse = Math.max(z, lnS) + Math.log(1 + Math.exp(-Math.abs(z - lnS)));
    res.push(hv.sig * (EULER + lse));
  }
  return res;
}

/**
 * WHAT BREAKING A FLAT'S LEASE COSTS: the rent to the lease's end, at most
 * BREAK_FEE_M months of it. A residential lease's early-termination fee is
 * commonly one to two months' rent, and where none is written the tenant owes
 * the rent until the flat is re-let, which the landlord must try to do
 * (the duty to mitigate, in most states). [S~: lease-break fees in standard
 * US apartment leases; NOTICE_M's sources.]
 */
const BREAK_FEE_M = 2;
/**
 * AN ISLAND RENTER THAT LEAVES ITS FLAT BEFORE ITS LEASE ENDS PAYS TO BREAK
 * IT (2026-12-14, FLATS_SEARCH_PLAN step 3). It walked away owing nothing,
 * and the landlord lost the rest of the lease. It pays from its savings what
 * it has, up to the fee (the rest goes unpaid). A block of the player's takes
 * it as rent, through the books.
 */
function breakLease(s: GameState, r: HouseholdRegister, a: HouseholdArrays, i: number): void {
  const left = a.leaseEnd[i] - s.month;
  if (!(left > 0)) return;
  const paid = Math.max(0, Math.min(a.rent[i] * Math.min(left, BREAK_FEE_M), a.sav[i]));
  if (!(paid > 0)) return;
  a.sav[i] -= paid;
  const bbl = a.blk[i] >= 0 ? r.blocks[a.blk[i]] : undefined;
  if (bbl !== undefined && s.holdings[bbl]) {
    const amt = paid * a.wt[i];
    s.cash += amt;
    logBooks(s, "noi", amt, bbl);
  }
}
/**
 * WHAT A MOVE COSTS THIS HOUSEHOLD, in log points of a year's rent at `rent`
 * (step 4). The movers: a local move with movers runs ~$1,250 for a single
 * person's things to ~$2,000 for a family's (American Moving & Storage
 * Association, as MOVE_LOG), so $250 a person past the first, to four. The
 * days off: each earner loses MOVE_DAYS working days, at half its wage (the
 * value of personal time, US DOT, as the commute: homeprice.ts COMMUTE). Over
 * the twelve months of a lease. A family moves less readily than a single
 * renter, and a well-paid one less than a poor one, by the same dollars that
 * make it so in life.
 */
const MOVERS_1 = 1250, MOVERS_ADD = 250;
/** Working days a local move takes, packing and moving [S~: the common guidance, a day to pack and a day to move]. */
const MOVE_DAYS = 2;
function moveLogOf(a: HouseholdArrays, i: number, rent: number, e: Econ): number {
  const persons = a.adults[i] + a.kids[i];
  const movers = (MOVERS_1 + MOVERS_ADD * Math.min(3, Math.max(0, persons - 1))) * (e.priceLevel ?? 1) * (e.cpi ?? 1);
  const days = MOVE_DAYS * 8 * COMMUTE.vot * (slotEarn(a.emp1[i], a.wage1[i]) + slotEarn(a.emp2[i], a.wage2[i]) + slotEarn(a.emp3[i], a.wage3[i])) * 12 / 2080;
  return (movers + days) / Math.max(1, 12 * rent);
}
/**
 * THE RENEWAL A SITTING TENANT IS OFFERED: the new-lease ask less what a turn
 * would cost the landlord spread over the lease (a month made ready and the
 * months the town's clock says a flat waits for a signer at its ask, `fm`):
 * the rent a month that keeping the flat let pays as much as a turn does —
 * a turn's months dark, then a lease at the ask — so
 * face x LEASE_M / (LEASE_M + turnM). (It was face x (1 - turnM/LEASE_M),
 * a year's rent against a year's: that counts the turn's dark months but
 * not the lease the turn buys, and came to nothing at a twelve-month wait.)
 * It follows the
 * street down as well as up: renewal rents fell with new-lease rents in the
 * soft markets of 2009-10 and 2020 (RealPage and Yardi trade-outs) [S~]. It
 * was held at 97% of the rent paid; once households weighed a renewal
 * against the street (step 4), that floor kept sitting tenants a fifth over
 * the asks after a fall, and three in four of the opening's renters left in
 * the first year (seed 0: 75%; without it, 40%). (FLATS_SEARCH_PLAN.md step 4.)
 */
function renewalOffer(b: Block): number {
  // (the face, not the first year's rent: free weeks are a new lease's, step 6; or the face itself where its owner offers that, `ra`)
  if (b.ra) return faceOf(b);
  const turnM = MAKE_READY_M + Math.max(0, b.fm ?? 0);
  return faceOf(b) * LEASE_M / (LEASE_M + turnM);
}
/**
 * An island household moving for family or other reasons signs another
 * island flat (RESID_MOVE): it leaves its own (already counted out of its
 * block) and takes this one, at its rent, on a new year's lease. Turnover
 * without a household less.
 */
function moveWithin(r: HouseholdRegister, b: Block, i: number, m: number): boolean {
  const a = r.a!;
  a.blk[i] = b.idx; a.rent[i] = faceOf(b); a.free[i] = freeMonthsOf(b); a.leaseEnd[i] = m + 12; a.renew[i] = 0;
  r.flow.movedIn += a.wt[i];
  return true;
}
/** This month's guest cards, by block index: each lead's budget over the block's market rent for a flat (log), and the flats it listed (writeRolls hands them to the rolls). Not saved: it lives one month. */
let DOORS: Map<number, { x: number[]; u: number; h: number[]; a: number }> | null = null;
/** The rent each block's households were let off this month by their leases' free weeks, $, by block index (step 6; writeRolls files it). Not saved. */
const FREED = new Map<number, number>();
/**
 * WHAT A LANDLORD CAN LEARN AT ITS DOOR (2026-11-13). Every card carried the
 * most its household would pay — its true limit — so a landlord knew each
 * lead's reservation rent and priced an empty flat at the richest visitor of
 * the quarter: measured, seed 22 month 3, a six-flat block with one flat
 * empty and eleven cards (one at +33% over the market, the next at +1%)
 * asked +33% and waited for the next such household. Each block held a flat
 * or two for its best lead in every twenty, and the island stood 11-24% empty
 * by year 50 at rents that kept rising. Nobody tells a landlord their limit.
 * A lead with another flat on its list says what that one costs (the card as
 * it was); one for whom the rent is too dear says so, and what it could pay;
 * one that would take the flat at its rent, with nowhere else to go, says
 * only yes — unless more of them say yes than there are flats, and then they
 * bid against each other and the landlord learns what the best applicant it
 * turns away would have paid (the runner-up's price of an auction; Vickrey
 * 1961). `h` holds the limits of the leads that said yes, `a` the rent they
 * said yes to (both log, over the block's market rent); `settleDoors` turns
 * them into cards. [D: an information rule, no constant.]
 */
function settleDoors(): void {
  if (!DOORS) return;
  for (const d of DOORS.values()) {
    if (!d.h.length) continue;
    d.h.sort((p, q) => q - p);
    // (A POSTED PRICE WAS TRIED, 2026-12-01, and reverted the same day: with
    // the landlord learning only "yes" at its ask, nothing ever told it to
    // raise one, and in a full market (2.5-4% vacant, seed 12007) the flats'
    // rent fell 10% in twenty years while prices rose 69% and pay 142%. With
    // the builders reading the pipeline and owners not selling into the
    // street, the runner-up's limit keeps rents with incomes: +53% in ten
    // years against pay +56%, the largest year 20-25%.)
    const flats = Math.max(1, Math.ceil(d.u));
    const top = d.h.length > flats ? Math.max(d.a, d.h[flats]) : d.a;
    for (const b of d.h) d.x.push(+Math.min(b, top).toFixed(4));
    d.h = [];
  }
}

// ---------------------------------------------------------------- owning (stage 2)
type HomeMkt = { std: number; starter: number; rate: number; amort: number; ucMo: number };
/** The region's homes this month: the standard house, the starter, the mortgage, and what owning the starter costs a month. */
function homeMarket(e: Econ): HomeMkt {
  const std = fundamentalHomePsf(e) * REF_HOME.sf;
  const starter = STARTER * std, rate = mortgageRate(e), mo = rate / 12;
  const amort = mo > 0 ? mo / (1 - Math.pow(1 + mo, -360)) : 1 / 360;
  // the expected gain: inflation plus a third of the last three years' real price growth (market.ts hhUserCost)
  const gExp = (e.nat?.inflExp ?? 0.02) + 0.3 * Math.max(-0.03, Math.min(0.05, e.nat?.hpiG3 ?? 0));
  const uc = Math.max(0.035, rate + TAX_INS + MAINT - gExp);
  return { std, starter, rate, amort, ucMo: (starter * uc) / 12 };
}
/** Pay a lender counts: the couple's earnings and pensions (not a grown child's). */
function lendPay(a: HouseholdArrays, i: number): number {
  // ...and a pension: a lender counts Social Security and pension income that continues (Fannie Mae Selling Guide B3-3.1-09) [S]
  const k = (x: number) => isWorking(x) || x === EMP_RETIRED;
  return (k(a.emp1[i]) ? a.wage1[i] : 0) + (k(a.emp2[i]) ? a.wage2[i] : 0);
}
/**
 * Can this renter household buy, and if so how owning the starter compares
 * with its rent (log of the cost over the rent). Null when it cannot: no work,
 * a record no lender takes, rent owed, past 75, the payment over the
 * front-end ratio or the cash short of the down payment and closing.
 */
function buyCheck(a: HouseholdArrays, i: number, H: HomeMkt, rentMo: number): number | null {
  if (!lenderTakes(a, i, H)) return null;
  if (a.sav[i] < (DOWN_FIRST + CLOSING) * H.starter) return null;
  return Math.log(H.ucMo / Math.max(1, rentMo));
}
/**
 * THE RENT A FIRST HOME IS WEIGHED AGAINST (2026-12-01). The starter home is
 * across the water, so an island renter that buys gives up the island — its
 * taste for it and the commute it saves (`islandPull`, the most over the
 * mainland's rent it would pay to live there). It buys when owning beats the
 * better of its two ways of renting: its island flat less what the island is
 * worth to it, R·e^-pull, or a flat across the water at the rent it would
 * sign there (`mainRentFor`). Weighed against its island rent alone, an
 * island renter found the starter a quarter cheaper than a renter across the
 * water did: measured, seed 12007, island renters bought at ~16% a year (50 a
 * month of 3,700) against ~3% across the water, the largest of the island's
 * move-outs, and island rents fell 32% in twenty months until buying stopped
 * paying. Before the island's tastes are sorted (`locMu`) the margin stands
 * in: the mainland's rent.
 */
/** The quality of an island renter's flat (Block.q), 1 for a household across the water or outside a month's tick. */
function qOf(a: HouseholdArrays, i: number): number {
  return a.ten[i] === TEN_RENT ? CTX?.q?.get(a.blk[i]) ?? 1 : 1;
}
function buyRent(r: HouseholdRegister, a: HouseholdArrays, i: number, rentMo: number): number {
  if (a.ten[i] !== TEN_RENT || !(r.mainRent > 0)) return rentMo;
  const main = Math.min(rentMo, mainRentFor(r, a, i));
  if (r.locMu === undefined || Number.isNaN(a.taste[i]) || !CTX) return main;
  // (its flat against the standard home the starter is: a flat of quality q at the rent of q standard ones)
  return Math.min(main, (rentMo / qOf(a, i)) * Math.exp(-islandPull(r, a, i, CTX.e)));
}
/** Everything a lender asks of a first-time buyer but the cash: work or a pension, a record it takes, no rent owed, under 75, the starter's payment inside the front-end ratio. */
function lenderTakes(a: HouseholdArrays, i: number, H: HomeMkt): boolean {
  if (a.age[i] >= 75 || a.credit[i] >= 3 || a.owed[i] > 0) return false;
  const inc = lendPay(a, i);
  if (!(inc > 0)) return false;
  const P = H.starter;
  return P * (1 - DOWN_FIRST) * H.amort + (TAX_INS / 12) * P <= (DTI * inc) / 12;
}
/**
 * SAVING FOR A FIRST HOME (households stage 6). A renter that plans to buy
 * saves for the down payment and the closing on top of its buffer: one a
 * lender would take on the starter's payment (`lenderTakes`) for which
 * owning costs no more than renting at the centre of the taste for owning
 * (`ownMu`) — the household that would buy at its next decision if it had
 * the cash. It aims at what first-time buyers actually put down, a median 6%
 * (NAR Profile of Home Buyers and Sellers 2019, the year FIRST_BUY_YR is read
 * from; 5-7% through 2015-19) [S], plus the closing (CLOSING), and moves
 * toward it as it moves toward its buffer, KAPPA of the gap a month [K, the
 * buffer-stock rule's own speed]. Stages 2-5 had renters spend everything
 * over a buffer of a few months (`bufferMonths`), so a renter reached the
 * cash for a home only by the luck of its opening draw: buyers thinned as the
 * opening's savers bought, and ownership fell 66% to 56% in thirty years with
 * every age band under the HVS's.
 *
 * MEASURED (stage 6, seed 550991): that was not the fault. Among renters of
 * 25-44, about 40% already held the down payment and closing on the starter
 * through the first twenty years, while about 25% passed the lender's payment
 * test (`lenderTakes`) and about 10% planned to buy; renters 25-34 bought at
 * ~10% a year and 35-44 at ~6%. The saving is kept because households who mean
 * to buy do save for it, but ownership still drifts to ~56% in thirty years:
 * what tightens is the payment, as the starter's price rose ~80% in twenty
 * years against ~60% for renters' pay (homeprice.ts), not the cash.
 */
const DOWN_SAVE = 0.06;
function plansToBuy(r: HouseholdRegister, a: HouseholdArrays, i: number, H: HomeMkt): boolean {
  const t = a.ten[i];
  if ((t !== TEN_RENT && t !== TEN_MAINLAND) || r.ownMu === undefined || !lenderTakes(a, i, H)) return false;
  return Math.log(H.ucMo / Math.max(1, buyRent(r, a, i, a.rent[i]))) <= r.ownMu;
}
/** The household buys: the most house its pay and cash carry, from the starter up to the standard house. */
function buyHome(r: HouseholdRegister, a: HouseholdArrays, i: number, H: HomeMkt, m: number) {
  const inc = lendPay(a, i);
  const byPay = ((DTI * inc) / 12) / ((1 - DOWN_FIRST) * H.amort + TAX_INS / 12);
  const P = Math.max(H.starter, Math.min(H.std, byPay, a.sav[i] / (DOWN_FIRST + CLOSING)));
  (r.buyers ??= []).push({ m, inc, w: a.wt[i] });
  r.resale = Math.max(0, (r.resale ?? 0) - a.wt[i]);
  a.sav[i] -= (DOWN_FIRST + CLOSING) * P;
  a.ten[i] = TEN_OWN; a.rent[i] = 0; a.blk[i] = -1;
  a.mort[i] = P * (1 - DOWN_FIRST); a.mortRate[i] = H.rate; a.mortPmt[i] = a.mort[i] * H.amort; a.hval[i] = P;
}
const erf = (x: number) => {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
};
const normCdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));
/**
 * THE CENTRE OF THE TASTE FOR OWNING, solved once: where the renters'
 * expected buying at the opening (one decision a year each, at its rent) is
 * the nation's rate of first-time buying — about 2.0 million first-time buyers
 * a year (NAR Profile of Home Buyers and Sellers 2019: 33% of ~5.3 million
 * existing and ~0.7 million new homes sold) out of ~43 million renter
 * households (Census HVS 2019): 4.6% of renters a year [S~].
 *
 * (Stage 2 solved it so the opening's buyers only replaced the owners who
 * sell and the owners who die — the opening's ownership a steady state of its
 * owners' exits alone. But every household that forms — a grown child leaving
 * home, a couple parting, a family arriving for work — forms renting, so the
 * buyers that balance only the exits let ownership fall for ever: measured,
 * 66% to 54% in thirty years, with every age band under the HVS's. It came to
 * renters buying at ~3% a year against the record's 4.6%.)
 */
const FIRST_BUY_YR = 2.0 / 43;
/**
 * HOW LONG A HOME ON THE MARKET TAKES TO SELL: existing-home inventory runs
 * about five months of sales in a balanced US market (NAR months' supply,
 * 2010s: 4-7; "balanced" 5-6) [S].
 */
const RESALE_MONTHS = 5;
/** The standard normal quantile, by bisection on normCdf (once per renter at the opening). */
function normInv(p: number): number {
  if (!(p > 0)) return -8;
  if (!(p < 1)) return 8;
  let lo = -8, hi = 8;
  for (let it = 0; it < 48; it++) { const mid = (lo + hi) / 2; if (normCdf(mid) < p) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
/**
 * THE OPENING'S RENTERS HAVE NOT BOUGHT (see OWN_RHO). A renter who could buy
 * today is one whose taste has so far kept it renting: its taste is drawn
 * from below its threshold at the opening's prices. Every other household
 * draws its taste at its first decision.
 */
function settleOwnTaste(R: Rand, r: HouseholdRegister, e: Econ) {
  const a = r.a!, H = homeMarket(e), mu = r.ownMu;
  if (mu === undefined) return;
  for (let i = 0; i < r.n; i++) {
    const t = a.ten[i];
    if (t !== TEN_RENT && t !== TEN_MAINLAND) continue;
    const c = buyCheck(a, i, H, buyRent(r, a, i, a.rent[i]));
    if (c === null) continue;
    const top = normCdf((c - mu) / OWN_SIGMA);
    a.own[i] = normInv(R.u() * top);
  }
}
function solveOwnMu(r: HouseholdRegister, e: Econ): number {
  const a = r.a!, H = homeMarket(e);
  let renters = 0;
  const cs: number[] = [], ws: number[] = [];
  for (let i = 0; i < r.n; i++) {
    const w = a.wt[i], t = a.ten[i];
    if (t !== TEN_RENT && t !== TEN_MAINLAND) continue;
    renters += w;
    const c = buyCheck(a, i, H, buyRent(r, a, i, a.rent[i]));
    if (c !== null) { cs.push(c); ws.push(w); }
  }
  const out = (FIRST_BUY_YR / 12) * renters;
  const buys = (mu: number) => cs.reduce((t, c, k) => t + ws[k] * normCdf((mu - c) / OWN_SIGMA), 0) / 12;
  let lo = -6, hi = 6;
  if (buys(hi) < out) return hi;
  for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; if (buys(mid) < out) lo = mid; else hi = mid; }
  return (lo + hi) / 2;
}
/**
 * THE CENTRE OF THE TASTE FOR THE ISLAND, solved once, at the first month the
 * books place the households' jobs (their commutes): where the households that
 * want an island flat at the going rents are the island's renter households.
 */
function solveLocMu(r: HouseholdRegister, e: Econ, letOf: (i: number) => number): number {
  const a = r.a!;
  const xs: { x: number; w: number }[] = [];
  let island = 0;
  for (let i = 0; i < r.n; i++) {
    const t = a.ten[i];
    if (t !== TEN_RENT && t !== TEN_MAINLAND) continue;
    if (t === TEN_RENT) island += a.wt[i];
    const rent = letOf(i), inc = verifiedPay(a, i);
    if (t === TEN_MAINLAND && (!(inc > 0) || (12 * rent) / inc > SCREEN)) continue;
    xs.push({ x: Math.log(rent / Math.max(1, r.mainRent)) - a.taste[i] - commuteSaving(a, i, e) / Math.max(1, r.mainRent), w: a.wt[i] });
  }
  xs.sort((p, q) => p.x - q.x);
  let acc = 0;
  for (const { x, w } of xs) { acc += w; if (acc >= island) return x; }
  return xs.length ? xs[xs.length - 1].x : 0;
}

/**
 * THE OPENING IS SORTED. The opening's island renters were placed one for one
 * with the let flats, with tastes drawn at random — but the households living
 * on an island are the ones who chose it. Once the centre is solved, each
 * renter's taste is drawn again from the side of its own threshold it lives
 * on (an island renter's from the tastes that want the island at its rent,
 * a renter across the water's from those that do not), so the opening is a
 * sorted city and nobody is half-way through a move the day the game starts.
 * The spread of tastes stays LOC_SIGMA within each side.
 */
function sortOpening(R: Rand, r: HouseholdRegister, e: Econ, letOf: (i: number) => number) {
  const a = r.a!;
  for (let i = 0; i < r.n; i++) {
    const t = a.ten[i];
    if (t !== TEN_RENT && t !== TEN_MAINLAND) continue;
    const cut = Math.log(letOf(i) / Math.max(1, r.mainRent)) - (r.locMu ?? 0) - commuteSaving(a, i, e) / Math.max(1, r.mainRent);
    const island = t === TEN_RENT;
    // EACH SIDE OF ITS OWN THRESHOLD, WHICH IS NOT THE SAME LINE (2026-11-13).
    // A household moves only when the other side beats its own by the cost of
    // a move (MOVE_LOG, `wantsIsland`): an island renter stays down to
    // cut - MOVE_LOG, a renter across the water comes only over cut +
    // MOVE_LOG. Both sides were sorted at `cut`, so the opening had nobody in
    // the band between: every renter across the water was at least a move's
    // cost short of coming, and island rents had to fall an eighth before the
    // first household answered (the flats went 4.8% empty to 15% in the
    // opening's first eight months, seed 11). A settled city has households on
    // both sides all through the band; each side is drawn up to its own line.
    const line = cut + (island ? -MOVE_LOG : MOVE_LOG);
    let x = a.taste[i];
    for (let k = 0; k < 64 && (island ? x < line : x >= line); k++) x = LOC_SIGMA * R.n();
    if (island ? x < line : x >= line) x = line + (island ? 0.01 : -0.01);
    a.taste[i] = x;
  }
  // ...AND THE HOUSEHOLDS ALREADY ON THEIR WAY (2026-11-13). The sort above
  // leaves nobody across the water who would take an island flat today, yet
  // the island's renters leave it every month for reasons that have nothing
  // to do with its rent (they buy, they are evicted, a household ends): in a
  // settled city the households that replace them are already looking. Each
  // looks once a year (the touring loop), so the pipeline standing at any
  // time is a year of those replacements: the renters who move in a year
  // (NMHC, 45%) less the ones who only change flats on the island
  // (RESID_MOVE) [D, from the two sourced rates]. The renters across the
  // water nearest to wanting the island, whose pay passes its landlords'
  // screen, are that pipeline: their tastes are drawn over their line.
  let islandW = 0;
  for (let i = 0; i < r.n; i++) if (a.ten[i] === TEN_RENT) islandW += a.wt[i];
  // ...THE WHOLE YEAR'S LETTINGS, THE MOVERS' INCLUDED (2026-11-13). This
  // was the 45% less RESID_MOVE, on the reading that a household moving for
  // family or other reasons only changes flats on the island. In this
  // register it crosses the water first (`toMainland`, still wanting the
  // island) and comes back through the same once-a-year touring loop as
  // anyone else, so at rest about a year of those movers is standing across
  // the water too, and the flats they left wait for a looker like any other.
  // Without them the island let 75-90 flats a month against 100-150 emptied
  // from the opening's fourth month (seed 11), and its rents fell by a third.
  // [D: NMHC's 45% of renters moving a year, whole.]
  const need = 0.45 * islandW;
  const cand: { i: number; gap: number }[] = [];
  for (let i = 0; i < r.n; i++) {
    if (a.ten[i] !== TEN_MAINLAND) continue;
    const rent = letOf(i), inc = verifiedPay(a, i);
    if (!(inc > 0) || (12 * rent) / inc > SCREEN) continue;
    const line = Math.log(rent / Math.max(1, r.mainRent)) - (r.locMu ?? 0) - commuteSaving(a, i, e) / Math.max(1, r.mainRent) + MOVE_LOG;
    cand.push({ i, gap: line - a.taste[i] });
  }
  cand.sort((p, q) => p.gap - q.gap);
  let got = 0;
  for (const c of cand) {
    if (got >= need) break;
    const line = a.taste[c.i] + c.gap;
    let x = LOC_SIGMA * R.n();
    for (let k = 0; k < 64 && x < line; k++) x = LOC_SIGMA * R.n();
    a.taste[c.i] = x < line ? line + 0.01 : x;
    got += a.wt[c.i];
  }
}

// ---------------------------------------------------------------- why a flat emptied (cause ledger)
type OutNote = { i: number; reason: MoveReason; n: Record<string, number>; t: string; cause?: number };
/** This month's move-outs from the player's blocks, by block (set for the length of a tick). */
let OUTS: Map<string, OutNote[]> | null = null;
let MINE: Set<string> | null = null;
/** An island household left its flat: count it, and if the flat is the player's, note why. */
function noteOut(r: HouseholdRegister, i: number, reason: MoveReason, detail?: () => Omit<OutNote, "i" | "reason">) {
  const a = r.a!, w = a.wt[i];
  (r.flow.out ??= zeroOut())[reason] += w;
  const bbl = a.blk[i] >= 0 ? r.blocks[a.blk[i]] : undefined;
  if (!bbl || !MINE?.has(bbl) || !OUTS) return;
  let l = OUTS.get(bbl);
  if (!l) { l = []; OUTS.set(bbl, l); }
  if (l.length < 6) l.push({ i, reason, ...(detail ? detail() : { n: {}, t: "A household moved out" }) });
  else l.push({ i, reason, n: {}, t: "" });
}
const REASON_WORD: Record<MoveReason, string> = {
  rent: "rent up", afford: "could not carry the rent", job: "closer to work", buy: "bought a home", jobloss: "left town after a job loss",
  evict: "evicted", other: "family or other reasons", ended: "household ended",
};
function writeOutWhy(s: GameState, parcels: ParcelTable, r: HouseholdRegister) {
  r.flatWhy = {};
  if (!OUTS) return;
  for (const [bbl, l] of OUTS) {
    const ids = l.filter((x) => x.t).slice(0, 4).map((x) => why(s, { k: `household.${x.reason}`, a: "household", bbl, n: x.n, t: x.t }, [x.cause]));
    const by = zeroOut();
    for (const x of l) by[x.reason] += 1;
    const parts = MOVE_REASONS.filter((k) => by[k] > 0).sort((p, q) => by[q] - by[p]).map((k) => `${by[k]} ${REASON_WORD[k]}`);
    const addr = resolveRecBare(parcels, s, bbl)?.address ?? bbl;
    r.flatWhy[bbl] = why(s, {
      k: "flats.out", a: "household", bbl, n: { households: l.length, ...by },
      t: `${l.length} household${l.length === 1 ? "" : "s"} left ${addr} · ${parts.join(" · ")}`,
    }, ids);
  }
}

/**
 * A NEW ISLAND HOUSEHOLD TAKING A FLAT (step 2): a renter from across the
 * water — since households stage 2 one that wants an island flat (`want`,
 * `wantsIsland`), else any; the first of SCREEN_TRIES applicants who can carry
 * the rent (the landlord's screen), else the last — which moves its household
 * (and its weight) onto the island. So the region's renters are one pool and
 * the island's flats are where some of them live: a flat let on the island is
 * a renter household fewer across the water, not a household more in the
 * region. With nobody across the water, a household arrives from outside, at
 * the island renters' income.
 */
function moveIn(R: Rand, r: HouseholdRegister, b: Block, e: Econ, m: number, pool: number[], want: number[], gone: Uint8Array) {
  const w = r.wIsland;
  let j = -1;
  // first, a household that wants THIS flat at its rent (a searcher's choice is a block, not the island's average)
  for (let k = 0; k < 16 && want.length; k++) {
    const c = want[Math.floor(R.u() * want.length)];
    const A = r.a!;
    if ((c < gone.length && gone[c]) || A.ten[c] !== TEN_MAINLAND || A.wt[c] < w) continue;
    if (wantsIsland(r, A, c, e, b.let, -MOVE_LOG, b.q)) { j = c; break; }
  }
  // else the first of SCREEN_TRIES applicants from across the water who can carry it, else the strongest of them
  let bestC = -1, bestInc = -1;
  for (let k = 0; j < 0 && k < SCREEN_TRIES && pool.length; k++) {
    const c = pool[Math.floor(R.u() * pool.length)];
    const A = r.a!;
    if ((c < gone.length && gone[c]) || A.ten[c] !== TEN_MAINLAND || A.wt[c] < w) continue;
    const inc = verifiedPay(A, c);
    if (inc > 0 && (12 * b.let) / inc <= SCREEN) j = c;
    else if (inc > bestInc) { bestInc = inc; bestC = c; }
  }
  if (j < 0) j = bestC;
  const i = addAgent(r), a = r.a!;
  if (j >= 0) {
    for (const k of FIELD_NAMES) (a[k] as Uint8Array)[i] = (a[k] as Uint8Array)[j];
    a.id[i] = r.nextId++;
    a.wt[j] -= w;
    if (a.wt[j] < 1e-6 && j < gone.length) gone[j] = 1;
  } else {
    const income = screened(r.renterInc * medianIncome(e), b.let, () => R.n());
    fillPeople(R, a, i, AGE_RENT, income, e, e.unemployment ?? 0.05);
    fillMoney(R, a, i, income, false, e);
  }
  a.wt[i] = w; a.ten[i] = TEN_RENT; a.blk[i] = b.idx;
  a.rent[i] = faceOf(b); a.free[i] = freeMonthsOf(b); a.leaseEnd[i] = m + 12; a.renew[i] = 0; a.owed[i] = 0; a.arrears[i] = 0;
  r.flow.movedIn += w;
}

/**
 * A STREET FLAT LET TO A HOUSEHOLD THAT CHOOSES IT (stage 2): one from across
 * the water that wants this block at its rent, else nobody — the flat stands
 * empty, and its rent answers. (A flat let to whoever was there left at the
 * next renewal: the island's renters turned over 80% a year.)
 */
function letTo(R: Rand, r: HouseholdRegister, b: Block, e: Econ, m: number, want: number[], gone: Uint8Array, w = r.wIsland): boolean {
  const A = r.a!;
  for (let k = 0; k < 16 && want.length; k++) {
    const c = want[Math.floor(R.u() * want.length)];
    if ((c < gone.length && gone[c]) || !(A.ten[c] === TEN_MAINLAND || readyToRent(r, A, c))) continue;
    if (!wantsIsland(r, A, c, e, b.let, -MOVE_LOG, b.q)) continue;
    // A RECORD WORN DOWN TO A FRACTION OF A HOUSEHOLD STILL MOVES A WHOLE ONE
    // (2026-11-13). A record across the water stands for many households and
    // loses weight each time one of them moves, buys or leaves; one worn under
    // a single island household's weight was refused here, though the touring
    // loop had counted it due, shown it a flat it wanted and could pay for.
    // Measured, seed 22: 1 household a month refused this way at year 5, 9 at
    // year 20, 98 at year 40 (against 171 signing) — the island's flats going
    // 5% to 15-29% empty over the late decades with thousands wanting one.
    // The rest of the household comes from a record like it (`alike`), so the
    // people moved are one household of the kind that looked. [M: a sampling
    // artefact of the weighted register, not a fact about households.]
    let donor = -1;
    if (A.wt[c] < w) {
      const short = w - A.wt[c], n = r.n, start = (A.id[c] * 7919) % Math.max(1, n);
      let any = -1;
      for (let q = 0; q < n; q++) {
        const j = (start + q) % n;
        if (j === c || (j < gone.length && gone[j]) || A.ten[j] !== TEN_MAINLAND || A.wt[j] < short + w) continue;
        if (alike(A, c, j)) { donor = j; break; }
        if (any < 0) any = j;
      }
      if (donor < 0) donor = any;
      if (donor < 0) continue;
    }
    const i = addAgent(r), a = r.a!;
    for (const f of FIELD_NAMES) (a[f] as Uint8Array)[i] = (a[f] as Uint8Array)[c];
    a.id[i] = r.nextId++;
    if (donor >= 0) { a.wt[donor] -= w - a.wt[c]; a.wt[c] = w; }
    a.wt[c] -= w;
    if (a.wt[c] < 1e-6 && c < gone.length) gone[c] = 1;
    a.wt[i] = w; a.ten[i] = TEN_RENT; a.blk[i] = b.idx;
    a.rent[i] = faceOf(b); a.free[i] = freeMonthsOf(b); a.leaseEnd[i] = m + 12; a.renew[i] = 0; a.owed[i] = 0; a.arrears[i] = 0;
    r.flow.movedIn += w;
    return true;
  }
  return false;
}

/**
 * An island household that leaves its flat for the region's rented homes:
 * its weight goes back to the pool across the water — onto a household like
 * it (its first earner's industry, else its status: in work, retired, out of
 * work), since it keeps its jobs when it moves. Joining whoever came first
 * moved working households' weight onto jobless ones a few at a time, which
 * over decades is a leak of jobs into joblessness.
 */
/**
 * TWO HOUSEHOLDS ALIKE IN WHO THEY ARE (households stage 6): a householder
 * within five years of the other's age, as many adults, a partner or not,
 * children or not. A household that joins another agent's weight becomes that
 * agent's household — its people take that agent's ages and make-up — so a
 * join must be to one alike, or every move rewrites the town's people.
 * (Stages 2-5 joined an island household leaving for the mainland, or buying,
 * to any household with its earner's kind of work: the island's young renters,
 * nearly half of whom move each year, were handed in their thousands to
 * households of any age — measured, the under-35 householders fell from 21%
 * of households to 12% in ten years, and the 65+ rose from 27% to 35%, with
 * ownership and living alone moving by age with them.)
 */
const alike = (a: HouseholdArrays, i: number, j: number) =>
  Math.abs(a.age[i] - a.age[j]) <= 5 && a.adults[i] === a.adults[j] && a.partner[i] === a.partner[j] && (a.kids[i] > 0) === (a.kids[j] > 0);
function toMainland(R: Rand, r: HouseholdRegister, i: number, pool: number[], gone: Uint8Array, wants?: boolean) {
  const a = r.a!;
  gone[i] = 1; r.flow.movedOut += a.wt[i];
  const kindOf = (x: number, ind: number) => x === EMP_RETIRED ? "r" : x === EMP_UNEMP ? "u" : x === EMP_NONE ? "n" : `w${ind}`;
  const mine = kindOf(a.emp1[i], a.ind1[i]);
  // ...AND OF ITS MIND (stage 2): a household that left because it no longer
  // wants the island joins one across the water that does not want it either,
  // and one that moved for other reasons (and still wants it) joins one that
  // does — else every move would hand its weight a stranger's taste, and the
  // city would never stay sorted.
  const side = (j: number) => wants === undefined || !CTX || (Number.isNaN(a.taste[j]) ? !wants : wantsIsland(r, a, j, CTX.e, CTX.letAvg, -MOVE_LOG) === wants);
  // the best of a draw of households alike: its own work and mind first, then its kind of work (`alike` always)
  let best = -1, rank = 9;
  for (let k = 0; k < 128 && pool.length && rank > 0; k++) {
    const j = pool[Math.floor(R.u() * pool.length)];
    if ((j < gone.length && gone[j]) || a.ten[j] !== TEN_MAINLAND || !alike(a, i, j)) continue;
    const theirs = kindOf(a.emp1[j], a.ind1[j]);
    if (theirs[0] !== mine[0]) continue;
    const q = (theirs === mine ? 0 : 1) + (side(j) ? 0 : 2);
    if (q < rank) { best = j; rank = q; }
  }
  // (joining a household like it across the water is renting a home there too: only if one is free, and counted)
  if (best >= 0 && mainHasRoom(r, a, i)) {
    if (r.mk) r.mk.signed += a.wt[i];
    a.wt[best] += a.wt[i];
    return;
  }
  // nobody across the water to join: the household itself rents there
  gone[i] = 0; rentOrDouble(r, a, i);
}

/**
 * OWN OR RENT (households stage 2). Owners sell and rent again at SELL_SHARE of
 * their age's moves and move to another home they buy at the rest (repeat buyers: no change of
 * tenure, but buyers a builder sells to); renters across the water decide on
 * their lease's anniversary whether to buy (`buyCheck`, the taste for owning
 * drawn at the decision) — island renters decide at their lease end, in the
 * blocks below. Replaces the buying hazard moved by the tenure index
 * (FORMULA_LEDGER #12) and the plats' houses sold to renters on top of it:
 * those houses' buyers are these buyers (homeprice.ts salesPace).
 *
 * WHOLE HOUSEHOLDS MOVE, KEEPING WHO THEY ARE (step 2's note): a regional
 * agent stands for ~20 households, so the renter count moves in steps of 20;
 * an island renter who buys puts its weight on an owner of its own kind.
 */
function tickTenure(R: Rand, r: HouseholdRegister, e: Econ, gone: Uint8Array, H: HomeMkt, m: number) {
  const a = r.a!, n = gone.length;

  if (r.ownMu === undefined) r.ownMu = solveOwnMu(r, e);
  let bought = 0, sold = 0, rebought = 0;
  for (let i = 0; i < n; i++) {
    if (gone[i]) continue;
    const t = a.ten[i];
    if (t === TEN_OWN) {
      const u = R.u(), mv = OWN_MOVE_YR[ageBand(a.age[i])] / 12, sellM = SELL_SHARE * mv, rebuyM = mv - sellM;
      // NOBODY SELLS UP TO DOUBLE UP (2026-12-01). An owner selling to rent
      // sold whether or not a rental was free, and doubled up displaced: it
      // then bid the region's rents at its own pay, from the top of the
      // ladder. Measured, seed 12007, 24 months: 1,236 owners went to doubled
      // up (361 by foreclosure), ready-to-rent households rose 174 -> 1,946,
      // and the mainland rent rose 47% with incomes up 7% — the flats'
      // budgets with it (one-year moves of 24-44%). A household that means
      // to rent lines the rental up before it lists the house; with none
      // free it keeps the house and the move waits.
      if (u < sellM && mainHasRoom(r, a, i)) {
        a.sav[i] += Math.max(0, a.hval[i] - a.mort[i]) * 0.94;   // less the agent's 6%
        a.mort[i] = 0; a.mortPmt[i] = 0; a.hval[i] = 0;
        rentOrDouble(r, a, i);
        sold += a.wt[i];
        r.resale = (r.resale ?? 0) + a.wt[i];
      } else if (u >= sellM && u < sellM + rebuyM) {
        const inc = lendPay(a, i) || payOf(a, i);
        if (inc > 0) { (r.buyers ??= []).push({ m, inc, w: a.wt[i] }); rebought += a.wt[i]; }
      }
      continue;
    }
    if (t !== TEN_MAINLAND || (m + a.id[i]) % 12 !== 0) continue;
    const c = buyCheck(a, i, H, a.rent[i]);
    if (c !== null && r.ownMu + OWN_SIGMA * ownTaste(R, a, i) >= c) { buyHome(r, a, i, H, m); bought += a.wt[i]; continue; }
    // ...or, if its pay no longer carries its rent (a job lost, a retirement), it moves to a flat it can carry
    const pay = payOf(a, i);
    if (pay > 0 && (12 * a.rent[i]) / pay > SCREEN) a.rent[i] = signMainland(r, a, i);
  }
  // HOMES THAT COME ON THE MARKET SELL (2026-12-01). A house an owner left —
  // sold up, or an estate's — went nowhere: nobody bought it, the owners
  // thinned by deaths and departures (measured, seed 12007: -670 a year of
  // owner households against +244 a year of tenure moves), every household
  // that formed went to the fixed stock of rentals, and the region's rent rose
  // 47% in thirty months on incomes up 7%. Now it is listed, and sells over
  // RESALE_MONTHS to the renters a lender takes with the cash for it, those
  // for whom owning costs least against their rent first (`buyCheck`). No
  // draw: the order is the households' own numbers.
  const listed = r.resale ?? 0;
  if (listed > 0) {
    let toSell = listed / RESALE_MONTHS;
    const cand: { i: number; c: number }[] = [];
    for (let i = 0; i < n; i++) {
      if (gone[i] || a.ten[i] !== TEN_MAINLAND) continue;
      const c = buyCheck(a, i, H, a.rent[i]);
      if (c !== null && c <= 0) cand.push({ i, c });
    }
    cand.sort((x, y) => x.c - y.c);
    for (const { i } of cand) {
      if (toSell <= 0) break;
      toSell -= a.wt[i];
      buyHome(r, a, i, H, m); bought += a.wt[i];
    }
    // ...AND WHAT NO OWNER BUYS, A LANDLORD DOES (2026-12-01). A house that
    // does not sell to a household in its months on the market is bought to
    // let: single-family rentals are a third of the US rental stock (ACS
    // 2022: ~35% of renter households in 1-4 unit structures) and investors
    // bought ~25% of homes sold in 2021-22 (Redfin, CoreLogic) [S~]. Left on
    // the market, owners thinned 26% in ten years (seed 12007) while the
    // houses they left housed nobody and the region's rent rose 60%. The
    // month's unsold share goes to the region's older rental stock.
    if (toSell > 0 && r.mk?.hB?.length) {
      const let_ = Math.min(toSell, r.resale ?? 0);
      r.resale = Math.max(0, (r.resale ?? 0) - let_);
      r.mk.hB[0] += let_;
    }
  }
  r.flow.bought = (r.flow.bought ?? 0) + bought;
  r.flow.sold = (r.flow.sold ?? 0) + sold;
  r.flow.rebought = (r.flow.rebought ?? 0) + rebought;
}
/** An owner household alike (`alike`), of its first earner's industry if one is found, drawn at random; -1 if none. */
function ownerLike(R: Rand, r: HouseholdRegister, i: number, gone: Uint8Array): number {
  const a = r.a!, kind = a.ind1[i];
  let best = -1;
  for (let k = 0; k < 192; k++) {
    const j = Math.floor(R.u() * r.n);
    if ((j < gone.length && gone[j]) || a.ten[j] !== TEN_OWN || a.wt[j] < 1 || !alike(a, i, j)) continue;
    if (a.ind1[j] === kind) return j;
    if (best < 0) best = j;
  }
  return best;
}

/**
 * What a household would pay a month for a mainland flat: the most the
 * landlord's income screen lets it sign for, and no more than an island flat
 * at the going rent is worth to it over there (the island's rent less its
 * pull to the island, `islandPull`) — undefined with no verified pay.
 */
function mainWill(r: HouseholdRegister, a: HouseholdArrays, i: number): number | undefined {
  const inc = verifiedPay(a, i);
  if (!(inc > 0)) return undefined;
  // WHAT IT WOULD PAY IS WHAT RENTERS SPEND ON RENT (2026-11-13). It bid the
  // landlord's screen, half its pay (SCREEN), capped at what an island flat
  // would cost it (the island's average rent less its pull to the island).
  // Half its pay is no household's own limit, so the island cap was the bid
  // that struck the rent — for every household at once, though the island
  // never has more than a few hundred flats empty for the eleven thousand
  // households across the water. And the island's budgets are the mainland's
  // rent times a taste (`budgetOf`): each market priced off the other with
  // nothing under either. Measured, seed 11: the island's asks slipped 16% in
  // the opening's fourth month, the standard home followed from $962 to $570
  // in six more, and the island's budgets with it — island rents at half
  // their opening inside a year, on every seed. A household that takes an
  // island flat leaves this ladder; the ones on it bid what renters spend,
  // three tenths of income in every metro and every decade (Davis &
  // Ortalo-Magné 2011, RED: a constant expenditure share; the ACS median the
  // opening's incomes are solved to, HH_RENT_SHARE0) [S]. The screen stays
  // the landlord's limit where a lease is signed.
  void r;
  return (HH_RENT_SHARE0 * inc) / 12;
}
/** The rent a household signs or renews a mainland flat at: the standard's going rent if it is among those the standard homes go to, else the older stock's, at what its pay carries. */
function mainRentFor(r: HouseholdRegister, a: HouseholdArrays, i: number): number {
  const mk = r.mk, pay = payOf(a, i);
  const w = mainWill(r, a, i) ?? 0;
  let going = r.mainRent;
  if (mk && w < r.mainRent) {
    // the best of the older tiers its budget reaches, else the cheapest
    if (mk.aB?.length) {
      going = mk.aB[mk.aB.length - 1];
      for (const x of mk.aB) if (x <= w) { going = x; break; }
    } else if (mk.askB) going = mk.askB;
  }
  return pay > 0 ? Math.min(going, (SCREEN * pay) / 12) : going;
}
function signMainland(r: HouseholdRegister, a: HouseholdArrays, i: number): number {
  if (r.mk) r.mk.signed += a.wt[i];
  return mainRentFor(r, a, i);
}
/**
 * A HOME ACROSS THE WATER IF ONE IS FREE, ELSE DOUBLED UP (2026-11-25). The
 * mainland's homes are a stock: a household signs one only if one is free
 * (`mainHasRoom`), as grown children (`formFromChild`) and arrivals with work
 * (`matchJobs`) already did. Four paths signed regardless: an island
 * household leaving for the mainland, an owner selling up, an arrival that
 * meant to buy and did not, and the job seekers a town's pay draws. Measured
 * (tools/econprobe/identities.mjs, town 0, 24 months) the mainland held more
 * households than homes in 20 of 24 months, worst by 148; the next month's
 * ladder put the surplus out to double up, after a month in homes that did
 * not exist. Now the surplus doubles up at once, displaced: it takes the
 * next home free (`readyToRent`).
 */
function rentOrDouble(r: HouseholdRegister, a: HouseholdArrays, i: number): boolean {
  if (mainHasRoom(r, a, i)) { a.ten[i] = TEN_MAINLAND; a.blk[i] = -1; a.rent[i] = signMainland(r, a, i); return true; }
  a.ten[i] = TEN_DOUBLED; a.rent[i] = 0; a.blk[i] = -1; a.disp[i] = 1;
  return false;
}
/** Is there a flat ready to let on the mainland? */
/**
 * What a doubled-up household in work saves toward leaving, in months of the
 * region's rent: first month's rent, a security deposit of one to two months
 * and fees [S~: typical US move-in costs, first month + 1-2 months' deposit
 * (state deposit caps commonly 1-2 months)] — a little over the three months
 * a landlord's move-in takes (readyToRent), since savings approach a target
 * from below.
 */
const MOVE_IN_SAVE = 4;
/** A doubled-up household with work and a deposit — three months of the rent it would sign (mainRentFor), the older homes' going rent if that is the stock its budget reaches (2026-11-12: it was three months of the standard home's rent, ~$6,000 against $400 homes, so households who would fill the cheap stock never looked while it stood empty on its running-cost floor): ready for a place of its own. */
/**
 * ...OR A PENSION (2026-11-13). Leaving a doubled-up home asked for someone in
 * work, so a retired household with Social Security or a pension and the
 * deposit saved could never take a flat again, and an evicted one with a
 * pension doubled up at once: measured, seed 11 at year 5, 41% of the
 * doubled-up households were 65 or over. A landlord verifies income that
 * continues, as a lender does (Social Security and pensions: Fannie Mae
 * Selling Guide B3-3.1-09, `lendPay`) [S].
 */
function readyToRent(r: HouseholdRegister, a: HouseholdArrays, i: number): boolean {
  // ...AND A TENANT WHO LOST ITS HOME FOR WANT OF A HOME TAKES THE NEXT ONE
  // (2026-11-13). In a month with more renters than homes across the water
  // the ladder's lowest bidders double up — sitting tenants, paying their
  // rent — and coming back asked what a first move-in asks, three months'
  // rent in hand. The register never took a deposit from them, so they had
  // none to get back: measured, town 104 at year 8, 5,400 mainland renters
  // had been through doubling up, 61% of those in it earned under $6,000 a
  // year and half held under $100, with 9% of the homes standing empty. A
  // tenant put out with its rent paid is a tenant with its deposit.
  return a.ten[i] === TEN_DOUBLED && lendPay(a, i) > 0 && (a.disp[i] === 1 || a.sav[i] > 3 * mainRentFor(r, a, i));
}
function mainHasRoom(r: HouseholdRegister, a: HouseholdArrays, i: number): boolean {
  return mainRoomFor(r, a.wt[i]);
}
/** Is there a home free on the mainland for `w` households this month? */
function mainRoomFor(r: HouseholdRegister, w: number): boolean {
  const mk = r.mk;
  if (!mk) return true;
  // THE HOMES ACTUALLY HELD, NOT THE MONTH'S TALLY (2026-11-26). `occ` is the
  // count at the ladder and `signed` adds every signing since, but nothing took
  // off the households that left during the month, so the tally ran over the
  // homes held and the region read full with homes standing empty: measured
  // (harness TRACE, town 0, years 9-13) 112-225 homes free while 1,100-3,200
  // movers with offers were turned away and the town shrank. The register's
  // renters across the water are counted as they stand.
  // (counted once a month — the month's flows are a fresh object — and the
  // signings since added on: a recount on every call cost a third of the run)
  const a = r.a;
  let base = HELD.get(r.flow);
  if (!base) {
    // (2026-12-14: the `else` here bound to the inner `if`, so every row that
    // was not a renter across the water set the count back to the ladder's
    // tally — the count was the tally plus the mainland renters after the
    // register's last other row; found by the Rust port, RUST_PORT_PLAN.md)
    let held = 0;
    if (a) { for (let i = 0; i < r.n; i++) if (a.ten[i] === TEN_MAINLAND) held += a.wt[i]; }
    else held = mk.occ;
    base = { held, signed: mk.signed };
    HELD.set(r.flow, base);
  }
  return base.held + (mk.signed - base.signed) + w <= mk.homes + (mk.homesB ?? 0) - (mk.idle ?? 0);
}
/** The renters across the water as counted at the month's first room check, keyed by the month's flows (`mainRoomFor`). */
const HELD = new WeakMap<object, { held: number; signed: number }>();

/** Census Survey of Construction 2023: months from start to completion, buildings of 5+ units, about 18 [S~]. */
const MAIN_BUILD_M = 18;
/** Renter households that move in a year: ~20% (Census CPS ASEC 2019-2022 one-year mover rate of renters) [S~]. */
const RENTER_MOVE_YR = 0.20;
/**
 * A home made ready is then on the market about a month before the next
 * household signs: apartment listings run ~30 days on market [S~: RentCafe /
 * Zillow rental days-on-market, typically 25-40]. Homes in that month are
 * between tenants, not a surplus: the landlords price with them in hand.
 */
const MARKET_M = 1;
/** An apartment's operating cost, taxes and insurance over its potential rent: NAA Survey of Operating Income & Expenses 2023, ~42% [S~]. */
const MAIN_OPEX = 0.42;
/**
 * How fast a standard home becomes an older one: rental housing filters down
 * ~1.9% a year (Rosenthal 2014, AER, "Are Private Markets and Filtering a
 * Viable Source of Low-Income Housing?": the real income of a unit's
 * occupants falls that much a year as it ages) [S~] — here the share of the
 * standard stock that joins the older each year.
 */
const FILTER_YR = 0.019;
/**
 * THE OLDER STOCK IN VINTAGE TIERS (2026-11-12). One going rent for all the
 * older homes was struck by the last household on the ladder, the poorest
 * renter in the region, so ~7,500 older homes let at the running-cost floor
 * while their median tenant would pay ~$1,000 (seed 31337). Older housing is
 * a ladder of its own — a twenty-year-old building lets above a sixty-year-old
 * one — so the older stock is held in vintage tiers, each filtering into the
 * next at the same pace as standard homes filter into the first (FILTER_YR),
 * each with its own going rent struck at its own marginal household. Only the
 * oldest tier meets the poorest bidders. Three tiers: the resolution of a
 * shape, not a fitted quantity [M].
 */
const OLDER_TIERS = 3;

/**
 * THE MAINLAND'S HOUSING MARKET, a month (REAL_ECONOMY_PLAN 5c, 2a): a
 * FILTERING LADDER that clears.
 *
 * Two stocks: the standard homes and the older, cheaper ones the standard
 * filter down into as they age (FILTER_YR). Every household renting across
 * the water, and every doubled-up household with work and a deposit looking
 * for a flat, would pay up to what it can sign for and what the island is
 * worth to it (`mainWill`). The region's many landlords compete, so the
 * homes go down the ladder by what households would pay: the standard homes
 * ready to let to the households that would pay most, and the standard's
 * going rent is what the last of them would pay; the older homes to the next,
 * at what the last of those would pay; the rest double up with family or
 * friends, the lowest bidders first (and keep looking). No index, no gain on
 * vacancy, no draw: the rents are the marginal households' own budgets, so
 * they move with the region's pay, its people and its homes. A landlord never
 * lets under what a flat costs to run (MAIN_OPEX).
 *
 * TURNOVER: the flats the month's movers left — those leaving the mainland's
 * rented stock and those moving within it (RENTER_MOVE_YR, a share of every
 * agent's weight) — stand empty their make-ready month: the turnover vacancy
 * a market runs at.
 *
 * BUILDERS start the standard homes that pencil — the standard going rent at
 * the flats' cap rate over the construction cost index, against the opening's
 * — up the region's supply curve at Saiz's (2010) 1.75 [S], on the year's
 * rents (lenders size on trailing rents), started over a build's length and
 * let MAIN_BUILD_M later.
 */
function tickMainland(r: HouseholdRegister, e: Econ, m: number): void {
  const a = r.a!;
  let opening = false;
  const cost = e.costIdx ?? 1, cap = e.capRate?.multifamily ?? 1;
  let occ = 0;
  for (let i = 0; i < r.n; i++) if (a.ten[i] === TEN_MAINLAND) occ += a.wt[i];
  if (!r.mk) {
    // the opening: renters whose pay carries the going rent hold the standard homes, the rest the older
    let occA = 0, occB = 0;
    const older: { rent: number; w: number }[] = [];
    for (let i = 0; i < r.n; i++) {
      if (a.ten[i] !== TEN_MAINLAND) continue;
      if (a.rent[i] < r.mainRent * 0.999) { occB += a.wt[i]; older.push({ rent: a.rent[i], w: a.wt[i] }); } else occA += a.wt[i];
    }
    // the older renters by what they pay, in OLDER_TIERS equal shares: each
    // tier's going rent is its middle renter's, and the tier lets at it, as the
    // ladder lets it every month after — a renter whose pay carries more pays
    // the going rent, not its own most (2026-11-12: the opening had each
    // older-home renter at SCREEN, half its pay, and the mainland opened at a
    // 43% median burden the ladder then took a year of renewals to unwind)
    const byRent: { i: number; rent: number; w: number }[] = [];
    for (let i = 0; i < r.n; i++) if (a.ten[i] === TEN_MAINLAND && a.rent[i] < r.mainRent * 0.999) byRent.push({ i, rent: a.rent[i], w: a.wt[i] });
    byRent.sort((p, q) => q.rent - p.rent);
    const v = 1 - OPENING_VAC.multifamily;
    const hB: number[] = [], aB: number[] = [];
    let acc = 0, k = 0;
    for (let tr = 0; tr < OLDER_TIERS; tr++) {
      const lo = k, cut = occB * (tr + 1) / OLDER_TIERS;
      let w = 0;
      while (k < byRent.length && (acc < cut || tr === OLDER_TIERS - 1)) { acc += byRent[k].w; w += byRent[k].w; k++; }
      let mid = lo, wm = 0;
      while (mid < k - 1 && wm + byRent[mid].w < w / 2) { wm += byRent[mid].w; mid++; }
      const ask = k > lo ? byRent[mid].rent : (aB[tr - 1] ?? r.mainRent);
      for (let j = lo; j < k; j++) if (a.rent[byRent[j].i] > ask) a.rent[byRent[j].i] = ask;
      hB.push(w / v); aB.push(ask);
    }
    r.mk = { homes: occA / v, homes0: occA / v, ask0: r.mainRent, cap0: cap, cost0: cost, occ, roll: { occ: 0 }, pipe: [], cards: [], signed: 0, homesB: occB / v, askB: aB[1] ?? aB[0], askB0: aB[1] ?? aB[0], hB, aB, aB0: [...aB] };
    // THE OPENING'S RENTS ARE THE LADDER'S OWN (2026-11-13). The opening
    // stopped here, on the rents the register was seeded with, and the ladder
    // below struck its first rents a month later (the standard home $962 to
    // $829, the older tiers by a quarter to a half, seed 11): the island's
    // tastes had been solved against the seeded rent the month before
    // (`solveLocMu`), and the households sorted to want an island flat no
    // longer did. One quantity, one answer: the ladder strikes in the opening
    // month too, before the island is sorted against it, and every sitting
    // renter pays the going rent of the home its bid reaches.
    opening = true;
  }
  const mk = r.mk;
  mk.homesB ??= 0; mk.askB ??= r.mainRent * 0.6; mk.askB0 ??= mk.ask0 * 0.6;
  // a save from before the tiers: its older stock in equal tiers at its one rent, which the ladder re-strikes this month
  if (!mk.hB || mk.hB.length !== OLDER_TIERS) {
    mk.hB = Array(OLDER_TIERS).fill(mk.homesB / OLDER_TIERS);
    mk.aB = Array(OLDER_TIERS).fill(mk.askB);
    mk.aB0 = Array(OLDER_TIERS).fill(mk.askB0);
  }
  const hB = mk.hB, aB = mk.aB!, aB0 = mk.aB0!;
  while (mk.pipe.length && mk.pipe[0].m <= m) mk.homes += mk.pipe.shift()!.n;
  // each stock filters into the next older one at the same pace (FILTER_YR)
  for (let tr = OLDER_TIERS - 1; tr >= 0; tr--) {
    const from = tr === 0 ? mk.homes : hB[tr - 1];
    const f = from * FILTER_YR / 12;
    if (tr === 0) mk.homes -= f; else hB[tr - 1] -= f;
    hB[tr] += f;
  }
  mk.homesB = hB.reduce((x, y) => x + y, 0);
  // turnover: the flats standing empty their make-ready month
  const out = Math.max(0, mk.occ + mk.signed - occ);
  const turning = (mk.turn ??= []);
  turning.push(out + occ * RENTER_MOVE_YR / 12);
  while (turning.length > Math.ceil(MAKE_READY_M + MARKET_M) + 1) turning.shift();
  let idle = 0, onMarket = 0;
  for (let k = 0; k < turning.length; k++) {
    const t = turning[turning.length - 1 - k];
    idle += t * Math.max(0, Math.min(1, MAKE_READY_M - k));
    onMarket += t * Math.max(0, Math.min(1, MAKE_READY_M + MARKET_M - k));
  }
  mk.idle = idle;
  const all = mk.homes + mk.homesB;
  const roomA = Math.max(0, mk.homes - idle * mk.homes / Math.max(1, all));
  const roomB = Math.max(0, mk.homesB - idle * mk.homesB / Math.max(1, all));
  // WHERE THE RENTS ARE STRUCK (2026-11-12): the homes let once the ones on
  // the market (made ready, not yet signed: MARKET_M) are set aside. The
  // ladder struck them at full occupancy, so the ordinary vacancy of homes
  // between tenants read as a surplus, the last rung was the lowest bidder
  // and the older homes sat on their running-cost floor from the third month
  // on (seed 31337: $729 to $308, then the floor for decades, at 3% vacancy).
  // Who doubles up still reads the homes standing (roomA, roomB).
  const priceA = Math.max(0, mk.homes - onMarket * mk.homes / Math.max(1, all));
  const priceT = hB.map((h) => Math.max(0, h - onMarket * h / Math.max(1, all)));
  // the ladder: renters and looking households by what they would pay
  const bid: { i: number; w: number; wt: number; renter: boolean }[] = [];
  for (let i = 0; i < r.n; i++) {
    const t = a.ten[i];
    const renter = t === TEN_MAINLAND;
    if (!renter && !readyToRent(r, a, i)) continue;
    const w = mainWill(r, a, i);
    if (w === undefined) { if (renter) bid.push({ i, w: 0, wt: a.wt[i], renter }); continue; }
    bid.push({ i, w, wt: a.wt[i], renter });
  }
  // the applicants turned away this search (`matchJobs`): bidders who hold no home and take none here
  mk.queue = (mk.queue ?? []).filter((q) => m - q.m <= Math.max(1, Math.ceil(MARKET_M)));
  // (turned away after last month's ladder: they bid on this one, for a search's length)
  for (const q of mk.queue) bid.push({ i: -1, w: q.bid, wt: q.w, renter: false });
  bid.sort((p, q) => q.w - p.w);
  let acc = 0, pA = -1;
  const pT = Array(OLDER_TIERS).fill(-1) as number[];
  const cumT: number[] = [];
  { let c = priceA; for (const x of priceT) { c += x; cumT.push(c); } }
  const floorA = MAIN_OPEX * mk.ask0 * (cost / mk.cost0);
  // A SITTING TENANT WITH NO PAY HOLDS ITS HOME BUT DOES NOT PRICE ONE
  // (2026-11-12): it is on the ladder at a bid of nothing so that it keeps its
  // place, and it sorts last — so once more than the homes on the market's
  // share of renters had no verified pay, the rung that struck the older
  // homes' rent was a household bidding $0 and the rent sat on the
  // running-cost floor (seed 31337, every month from the third). The rent is
  // the lowest bid of a household that is bidding.
  let lastPos = 0, accR = 0, accIn = 0;
  for (const b of bid) {
    acc += b.wt;
    if (b.renter) accR += b.wt;
    if (b.i >= 0) accIn += b.wt;
    if (b.w > 0) lastPos = b.w;
    if (pA < 0 && acc >= priceA) pA = b.w > 0 ? b.w : lastPos;
    for (let tr = 0; tr < OLDER_TIERS; tr++) if (pT[tr] < 0 && acc >= cumT[tr]) pT[tr] = b.w > 0 ? b.w : lastPos;
    // past the ladder's last rung: a renter with no flat ready doubles up
    // ...COUNTING THE RENTERS WHO HOLD A HOME, NOT THE ONES STILL LOOKING
    // (2026-11-16). A doubled-up household ready to rent bids on the ladder —
    // it is demand, and the rents are struck on it — but it takes a home only
    // where one is free (`mainHasRoom`, below). Counting it toward the homes
    // put sitting tenants out for bidders who never moved in: with more
    // households ready (pensions, the bumped: `readyToRent`), measured over
    // four towns, 50 years, the mainland's homes went 6-10% empty to 15-31%
    // while the doubled-up fell only 2-5 points.
    // ...AND A HOME GOES TO WHOEVER BIDS FOR IT WHEN ITS LEASE COMES UP
    // (2026-11-26). Counting only sitting renters, a household already in the
    // region with work and a deposit could set the price but never take a home
    // from one paying less: measured (town 0, year 16) 1,831 doubled-up
    // households ready to rent, median pay $61k, waited while the cheapest
    // homes let at $518 a month (10% of their pay). The renters ranked past
    // the homes among everyone here ready to rent (`accIn`: not the movers
    // still elsewhere, the queue) give way at renewal; the ready doubled-up
    // take the homes they leave (step 2, `readyToRent`), which the room count
    // now sees (HELD is re-read after the ladder: counted before it, the homes
    // it freed read as held and stood empty — the 15-31% the note above
    // records).
    if (accIn > roomA + roomB && b.renter) { a.ten[b.i] = TEN_DOUBLED; a.rent[b.i] = 0; a.blk[b.i] = -1; a.disp[b.i] = 1; occ -= b.wt; }
  }
  HELD.delete(r.flow);
  // fewer bidders than homes: the last bid sets the rent, down to the running-cost floor
  const last = lastPos;
  r.mainRent = Math.max(floorA, pA >= 0 ? pA : last);
  // each older tier at its own marginal household, never over the tier above it, never under its running cost
  for (let tr = 0; tr < OLDER_TIERS; tr++) {
    const floorT = MAIN_OPEX * aB0[tr] * (cost / mk.cost0);
    aB[tr] = Math.min(tr === 0 ? r.mainRent : aB[tr - 1], Math.max(floorT, pT[tr] >= 0 ? pT[tr] : last));
  }
  mk.askB = aB[Math.floor(OLDER_TIERS / 2)];
  // THE OPENING'S RENTS ARE THE ONES THE LADDER STRUCK (2026-11-29). Each
  // stock's running-cost floor is MAIN_OPEX of its potential rent, and the
  // opening rent it was recorded at (`ask0`, `aB0`) was the register's seed:
  // for the standard home, the ISLAND's median flat rent (r.mainRent before
  // this strike, seed 12007 $2,081), which the mainland never let at — its
  // first strike was $1,346 — and the Markets page showed it as the
  // mainland's opening rent. One quantity, one answer: where a household set
  // the strike (above the floor) it is the stock's opening rent. Where the
  // strike fell to the floor, the floor priced it, not a household, so it
  // says nothing of the stock's potential rent and the seeded rent stays
  // (seed 12007: the two older tiers strike on their floors from the first
  // month — the last rungs reach the lowest bidders; see TODO, the region's
  // housing market). No floor binds the standard home in normal play, so
  // this moves the anchor and the read-out, not the rents.
  if (opening) {
    if (r.mainRent > floorA) mk.ask0 = r.mainRent;
    for (let tr = 0; tr < OLDER_TIERS; tr++) if (aB[tr] > MAIN_OPEX * aB0[tr] * (cost / mk.cost0)) aB0[tr] = aB[tr];
    mk.askB0 = aB0[Math.floor(OLDER_TIERS / 2)];
  }
  if (opening) for (let i = 0; i < r.n; i++) if (a.ten[i] === TEN_MAINLAND) a.rent[i] = mainRentFor(r, a, i);
  mk.occ = occ; mk.signed = 0; mk.cards = [];
  (mk.ask12 ??= []).push(r.mainRent);
  if (mk.ask12.length > 12) mk.ask12.shift();
  const ask = mk.ask12.reduce((x, y) => x + y, 0) / mk.ask12.length;
  // WHAT A NEW HOME IS WORTH AGAINST WHAT IT COSTS TO BUILD (2026-11-12),
  // on today's numbers: its rent less its running costs (MAIN_OPEX) at the
  // flats' cap rate, with land taking its typical share of value
  // (tax.ts LAND_SHARE_TYPICAL), against the island builders' own cost of a
  // flat (value.ts HARD_COST_PSF x the cost index, soft costs, contingency).
  // Saiz's long-run elasticity shapes how far supply follows the margin
  // (HOUSING_SUPPLY_ELAST).
  // A BUILDER PRICES THE HOME AT THE RENT IT WILL LET AT, NOT TODAY'S
  // (2026-12-01). It read the last year's rent, so every start answered the
  // shortage the homes already in the ground were about to end: measured,
  // seed 12007, the standard rent rose $1,224 -> $1,972 by month 54, 4,887
  // homes stood under construction (46% of the stock), the stock rose 64%
  // and the rent fell to $753 by month 78. A builder checks the pipeline
  // before it breaks ground: the rent is the ladder's own bid at the
  // standard homes plus everything under way (the household that would take
  // the last of them), down to the running-cost floor. No constant: the
  // same ladder, read at the stock that will stand.
  let pipedNow = 0;
  for (const p of mk.pipe) pipedNow += p.n;
  let accX = 0, atStock = -1, lastX = 0;
  for (const b of bid) { accX += b.wt; if (b.w > 0) lastX = b.w; if (accX >= priceA + pipedNow) { atStock = b.w > 0 ? b.w : lastX; break; } }
  const letAt = Math.max(floorA, atStock >= 0 ? atStock : lastX);
  const homeValue = (12 * Math.min(ask, letAt) * (1 - MAIN_OPEX)) / Math.max(0.01, cap / 100);
  const homeCost = SF_PER_HOME * HARD_COST_PSF.multifamily * constructionTypeMult("multifamily", 3) * cost * (1 + SOFT_COST) * (1 + CONTINGENCY);
  const pencil = (homeValue * (1 - LAND_SHARE_TYPICAL)) / Math.max(1, homeCost);
  // kept for the Markets page, so it shows the builders' own sum
  mk.homeValue = homeValue; mk.homeCost = homeCost; mk.pencil = pencil;
  // THE SUPPLY CURVE PASSES THROUGH THE REGION AS IT STANDS (2026-11-20).
  // Saiz (2010) is an elasticity: how far the stock moves when the price of
  // a home moves, d ln Q = 1.75 d ln P [S]. It says nothing about the stock
  // at a pencil of 1. The rule read `homes0 x pencil^1.75`, which asserted
  // that the opening's standard homes are exactly what the region holds when
  // a new home is worth its cost; the pencil opens at 0.28-0.32 (seed 12007:
  // the flats' 7.3-7.8% opening cap against a 2024 cost table, a standard
  // rent struck at the 30% budget of its marginal household), so the curve
  // asked for about a tenth of the homes that stand and no builder started a
  // home. Measured on main, seed 12007, years 1-4: no start, the standard
  // homes filtering away at 1.9% a year, doubled-up households 113 -> 783,
  // the standard rent +18% real; over fifty years (seeds 12007 / 550991)
  // the mainland's homes +13% / +8%, doubled-up 2,120 / 2,501 and its real
  // rent +148% / +151%. The opening is the one point on
  // the region's supply curve that is observed — the homes standing at the
  // price they stand at — so the curve goes through it: builders add homes
  // as the pencil rises over the opening's, and fewer as it falls under.
  // The pencil's level stays on the Markets page; that it disagrees with the
  // island's two other reads of the same question (the opening's q solve,
  // `devPencils` at CAP_BASE with no property tax; the site pro forma at the
  // town's cap, tax-loaded, with land at its ask) is open in
  // REAL_ECONOMY_PLAN ("three pencils").
  mk.pencil0 ??= pencil;
  // ...AND IT IS THE REGION'S WHOLE STOCK THAT FOLLOWS IT (2026-11-25). Saiz's
  // elasticity is the housing stock's: d ln Q = 1.75 d ln P, Q every home in
  // the metro. The curve was drawn through the standard tier alone (homes0,
  // the new homes the opening held: 1,226 of ~10,000 on town 1), so a pencil
  // 23% over the opening's asked for ~540 more homes where the region's
  // stock asks for ~4,400. Measured (town 1, 20 years) the mainland was full
  // in every month, every mover who would have taken an opening was turned
  // away, and the openings rose to 19% of the town's jobs while the rent rose
  // x2.5. The older tiers are the same stock a vintage on (they filter down
  // from the standard one), so both count: target and standing.
  mk.homesB0 ??= mk.homesB ?? 0;
  let piped = 0;
  for (const p of mk.pipe) piped += p.n;
  const start = (mk.homes0 + mk.homesB0) * Math.pow(pencil / Math.max(1e-6, mk.pencil0), HOUSING_SUPPLY_ELAST) - mk.homes - (mk.homesB ?? 0) - piped;
  // The gap is started over a build's length, so each month starts an
  // eighteenth of what is still owed and the homes already in the ground
  // count against it. (NO 2%-A-YEAR CEILING, 2026-11-20: starts were held
  // under MAX_STARTS_YR, the NATION's peak share of its stock started in a
  // year (Census, 2005 and the early 1970s). A nation's peak is not a
  // region's limit — growing metros start several times that share in a
  // boom — and once the curve went through the opening it bound in 13 of
  // the first 20 years on seed 12007, holding up the doubled-up queue
  // (118 -> 1,373) and the rent (+49% real) it was meant to answer.)
  if (start > 0) mk.pipe.push({ m: m + MAIN_BUILD_M, n: start / MAIN_BUILD_M });
}

/**
 * A GROWN CHILD LEAVES HOME (households stage 2; where it goes, stage 6). It
 * leaves with its job (and industry and pay) to live with a partner, with a
 * roommate, or on its own, at the shares young adults living apart from their
 * parents live each way: CPS ASEC 2023, 25-34-year-olds — about 17% live with
 * their parents; of the rest, about 55% with a spouse or partner
 * (COUPLE_SHARE), about one in seven alone (one-person households headed by a
 * 25-34-year-old, ~4.5 million, against ~37 million of the age not living
 * with parents), and the other ~30% with roommates or relatives
 * (ROOMMATE_SHARE) [S~]. The partner or roommate is another unpartnered young
 * adult of about its age (within five years), drawn from where they are: a
 * single adult's household (the child moves in, as its partner or its other
 * adult), or another young adult still at home — and then the two leave home
 * together and a new household is formed. An agent stands for many
 * households, so a pairing is as many of each as the smaller agent stands
 * for, as two singles moving in together are (`unite`). Living alone, it rents
 * across the water at a rent its pay carries, and from there may choose an
 * island flat like any renter; an island household's child (an agent standing
 * for one household) joins a young single renter like it across the water, as
 * an island household that leaves does (`toMainland`), so the register does
 * not fill with agents of weight one. It goes only if it can: to a single's
 * home, which already carries itself; to share a flat if its pay carries half
 * the cheap end of the mainland's rents at the screen (two leaving together:
 * if their pay carries all of it); alone if its pay carries all of it. When
 * it cannot, it stays at home this month — which is why household formation
 * falls in a slump.
 *
 * (Stages 2-5 sent nearly every child out on its own — the half that left as
 * a couple had to find another child leaving the same month at the same
 * weight — though the union rates (UNION_YR) are the rates for the young
 * adults who live on their own. Measured, the share of households living
 * alone climbed from 21% to 32% in ten years, half of the under-25
 * households alone, against the CPS's steady 28%.)
 */
const COUPLE_SHARE = 0.55, ROOMMATE_SHARE = 0.30;
function formFromChild(R: Rand, r: HouseholdRegister, i: number, e: Econ, pool: number[], singles: number[], atHome: number[], gone: Uint8Array): boolean {
  let a = r.a!, w = a.wt[i];
  const emp = a.emp3[i], wage = a.wage3[i], pay = isWorking(emp) ? wage : 0, age = Math.max(18, a.oAge[i]);
  const cheap = 12 * r.mainRent * Math.exp(-0.674 * 0.25);
  const u = R.u(), together = u < COUPLE_SHARE + ROOMMATE_SHARE, couple = u < COUPLE_SHARE;
  let j = -1, k = -1;
  if (together) {
    // where the other is: on its own, or at home, as many of each as there are
    if (R.u() * (singles.length + atHome.length) < singles.length) {
      if (couple || cheap / 2 <= SCREEN * pay) j = findMate(R, r, couple, couple ? singles : pool, gone, age);
    } else k = findHomeMate(R, r, atHome, gone, i, w, age, cheap, pay);
  }
  // A HOME TO GO TO (2026-11-12): a grown child who would need a place of its
  // own leaves only when one is free; otherwise it stays at home and looks
  // again. Young adults' household formation falls when housing is tight
  // (Paciorek 2016, J. Urban Econ. 93: supply constraints lower headship of
  // the young) [S~]. It left whatever the market held and was signed to a
  // mainland flat that did not exist, then pushed to doubled up by the
  // ladder: seed 31337, 3,300 doubled-up households from none in five years.
  // Moving in with a partner who has a home needs no new one.
  // ...AND ONE WHO STAYS CAN STILL WORK (2026-11-25). The register keeps one
  // earner slot for a household's other adults, so the second grown child at
  // home had nowhere to hold a job. As housing tightened they piled up:
  // measured (town 1, 20 years), working-age adults with no earner slot rose
  // 1,644 -> 7,787 while the town's unfilled openings rose 1,781 -> 7,452 and
  // working-age participation FELL 80% -> 73%. An adult child at home who is
  // not the householder or partner is a doubled-up household member by the
  // Census's own definition (Census, "Doubled-up households": an additional
  // adult 18+ not in school who is not the householder, spouse or partner)
  // [S]. So when the slot is contested and no home is free, the eldest stays
  // in the same home as a doubled-up household of its own: no rent, its own
  // earner slots, and it looks for a home of its own as every doubled-up
  // household does (`readyToRent`).
  const blocked = (j < 0 && k < 0 && !(cheap <= SCREEN * pay)) || (j < 0 && !mainHasRoom(r, a, i));
  if (blocked) {
    if (!(othersOf(a, i) > 1)) return false;
    const un0 = a.un3[i], ind0 = a.ind3[i];
    leaveHome(R, r, i, e);
    const n = addAgent(r), b = r.a!;
    b.wt[n] = w; b.age[n] = age; b.adults[n] = 1; b.kids[n] = 0;
    b.emp1[n] = emp; b.wage1[n] = wage; b.un1[n] = un0; b.ind1[n] = ind0;
    fillMoney(R, b, n, wage, false, e);
    b.ten[n] = TEN_DOUBLED; b.rent[n] = 0; b.blk[n] = -1; b.disp[n] = 0;
    return true;
  }
  // as many leave as the other agent stands for (all of this one, or part): the rest of this one stay at home as they were
  a = r.a!;
  const m = j >= 0 ? Math.min(w, a.wt[j]) : k >= 0 ? Math.min(w, a.wt[k]) : w;
  if (w > m + 1e-6) {
    const c = addAgent(r); a = r.a!;
    for (const f of FIELD_NAMES) (a[f] as Uint8Array)[c] = (a[f] as Uint8Array)[i];
    a.id[c] = r.nextId++; a.wt[c] = w - m; a.wt[i] = m; w = m;
  }
  const un = a.un3[i], ind = a.ind3[i];
  const sav = j >= 0 ? Math.min(1.5 * wage / 12, Math.max(0, a.sav[i]) / 2) : 0;
  a.sav[i] -= sav;
  leaveHome(R, r, i, e);
  if (j >= 0) { moveInWith(r, j, couple, e, w, age, emp, wage, un, ind, sav); return true; }
  if (k >= 0) {
    // the two leave home together: a new household across the water
    const b0 = r.a!;
    const emp2 = b0.emp3[k], wage2 = b0.wage3[k], un2 = b0.un3[k], ind2 = b0.ind3[k], age2 = Math.max(18, b0.oAge[k]);
    leaveHome(R, r, k, e);
    const n = addAgent(r), b = r.a!;
    b.wt[n] = w; b.age[n] = age; b.adults[n] = 2; b.kids[n] = 0;
    b.emp1[n] = emp; b.wage1[n] = wage; b.un1[n] = un; b.ind1[n] = ind;
    if (couple) {
      b.partner[n] = 1; b.emp2[n] = emp2; b.wage2[n] = wage2; b.un2[n] = un2; b.ind2[n] = ind2;
      r.flow.unions = (r.flow.unions ?? 0) + w;
    } else {
      b.emp3[n] = emp2; b.wage3[n] = wage2; b.un3[n] = un2; b.ind3[n] = ind2; b.oAge[n] = age2;
    }
    fillMoney(R, b, n, wage + wage2, false, e);
    b.ten[n] = TEN_MAINLAND; b.rent[n] = signMainland(r, b, n);
    return true;
  }
  if (w < 0.5 * r.wRegion) {
    for (let t = 0; t < 24 && pool.length; t++) {
      const q = pool[Math.floor(R.u() * pool.length)];
      if ((q < gone.length && gone[q]) || a.ten[q] !== TEN_MAINLAND || a.adults[q] !== 1 || a.kids[q] > 0 || Math.abs(a.age[q] - age) > 5) continue;
      if (t < 16 && a.ind1[q] !== ind) continue;
      if (r.mk) r.mk.signed += w;
      a.wt[q] += w;
      return true;
    }
  }
  const n = addAgent(r), b = r.a!;
  b.wt[n] = w; b.age[n] = age; b.adults[n] = 1; b.kids[n] = 0;
  b.emp1[n] = emp; b.wage1[n] = wage; b.un1[n] = un; b.ind1[n] = ind;
  fillMoney(R, b, n, wage, false, e);
  b.ten[n] = TEN_MAINLAND; b.rent[n] = signMainland(r, b, n);
  return true;
}
/** The eldest adult at home leaves: the next is the eldest now, and in the labour force at its age's rate (the register keeps one earner slot for the adults at home). */
function leaveHome(R: Rand, r: HouseholdRegister, i: number, e: Econ) {
  const a = r.a!;
  a.adults[i]--; a.emp3[i] = EMP_NONE; a.wage3[i] = 0; a.un3[i] = 0; a.ind3[i] = IND_NONE;
  a.oAge[i] = othersOf(a, i) > 0 ? Math.max(18, a.oAge[i] - SIB_GAP) : 0;
  if (othersOf(a, i) > 0 && a.oAge[i] < 35 && R.u() < youngLf(a.oAge[i])) enterLabourForce(a, i, e);
  r.flow.formed = (r.flow.formed ?? 0) + a.wt[i];
}
/** A single adult's household of about this age (within five years) that can take in a partner (any) or a roommate (a childless renter across the water). */
function findMate(R: Rand, r: HouseholdRegister, couple: boolean, list: number[], gone: Uint8Array, age: number): number {
  const a = r.a!;
  for (let k = 0; k < 24 && list.length; k++) {
    const j = list[Math.floor(R.u() * list.length)];
    if ((j < gone.length && gone[j]) || a.adults[j] !== 1 || a.partner[j] !== 0 || a.age[j] < 18 || Math.abs(a.age[j] - age) > 5) continue;
    if (!couple && (a.kids[j] > 0 || a.ten[j] !== TEN_MAINLAND)) continue;
    return j;
  }
  return -1;
}
/**
 * Another young adult at home, of about this age, in another household, who
 * leaves with it; the two of them must carry a flat at the screen. A larger
 * agent is split so that as many of its households as this one stands for
 * lose their young adult (the rest stay as they were).
 */
function findHomeMate(R: Rand, r: HouseholdRegister, list: number[], gone: Uint8Array, i: number, w: number, age: number, cheap: number, pay: number): number {
  for (let t = 0; t < 24 && list.length; t++) {
    const a = r.a!, k = list[Math.floor(R.u() * list.length)];
    if (k === i || (k < gone.length && gone[k]) || othersOf(a, k) <= 0 || Math.abs(Math.max(18, a.oAge[k]) - age) > 5) continue;
    if (cheap > SCREEN * (pay + (isWorking(a.emp3[k]) ? a.wage3[k] : 0))) continue;
    if (a.wt[k] > w + 1e-6) {
      const c = addAgent(r), b = r.a!;
      for (const f of FIELD_NAMES) (b[f] as Uint8Array)[c] = (b[f] as Uint8Array)[k];
      b.id[c] = r.nextId++; b.wt[c] = b.wt[k] - w; b.wt[k] = w;
    }
    return k;
  }
  return -1;
}
/**
 * The young adult moves in with that single's household as its partner or
 * its roommate (its other adult), bringing its pay and, from its parents'
 * savings, up to a month and a half of it (the SCF's median renter liquid
 * holding, `fillMoney`). The singles of the larger agent who take nobody in
 * stay as they were (a copy of it, lighter).
 */
function moveInWith(r: HouseholdRegister, j: number, couple: boolean, e: Econ,
  w: number, age: number, emp: number, wage: number, un: number, ind: number, sav: number): void {
  const wj = r.a!.wt[j];
  if (wj > w + 1e-6) {
    const c = addAgent(r), b = r.a!;
    for (const f of FIELD_NAMES) (b[f] as Uint8Array)[c] = (b[f] as Uint8Array)[j];
    b.id[c] = r.nextId++; b.wt[c] = wj - w;
  }
  const b = r.a!;
  b.wt[j] = w; b.adults[j] = 2;
  if (couple) {
    b.partner[j] = 1; b.emp2[j] = emp; b.wage2[j] = wage; b.un2[j] = un; b.ind2[j] = ind;
    r.flow.unions = (r.flow.unions ?? 0) + w;
  } else {
    b.emp3[j] = emp; b.wage3[j] = wage; b.un3[j] = un; b.ind3[j] = ind; b.oAge[j] = age;
  }
  b.sav[j] += sav;
  b.yperm[j] += (wage / 12) * (1 - taxRate(wage, e));
}

/**
 * TWO SINGLES MOVE IN TOGETHER (households stage 4): a single adult's
 * household and another's within eight years of its age (about three couples
 * in four are within five years, Census CPS 2022) [S~], both on the island or
 * both not. They live in the home that is owned if either owns (the
 * other's equity, if both do, is sold into their savings), else the first's;
 * the partner's earner, money, debts and children join the household. Two
 * households become one: an agent stands for many households, so the couple
 * is as many of each as the smaller agent stands for, and the rest of the
 * larger stay single (a copy of the first, or the partner's agent, lighter) —
 * the people are kept exactly. An island partner moving out leaves a flat
 * empty, which the street lets again.
 *
 * WHO MEETS WHOM IS BY HOUSEHOLDS (stage 6): the partner is drawn in
 * proportion to the households an agent stands for, and the singles of a
 * larger agent left unpaired go on looking. Each single starts a union at
 * half its age's rate and is chosen at about the other half only if the
 * choosing is by households; drawn by agents, a regional agent of twenty
 * singles met one partner where it should have met twenty, and a pairing of
 * an agent of twenty with one of one paired one of the twenty. Measured,
 * unions ran ~6 a year per 1,000 people against the ~11-12 at which US
 * couples start living together (~2 million marriages, ~70% of first ones
 * after cohabiting, and ~3 million cohabitations begun a year: CDC NSFG,
 * NCFMR), and the share living alone climbed from 20% to 43% in thirty years.
 */
function unite(R: Rand, r: HouseholdRegister, i: number, list: number[], cum: Float64Array, gone: Uint8Array) {
  let a = r.a!, wi = a.wt[i];
  const isl = a.ten[i] === TEN_RENT, tot = list.length ? cum[list.length - 1] : 0;
  for (let k = 0; k < 16 && list.length; k++) {
    // a partner drawn by households, not by agents (an agent of twenty households is twenty singles to meet)
    const x = R.u() * tot;
    let lo = 0, hi = list.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] > x) hi = mid; else lo = mid + 1; }
    const j = list[lo];
    if (j === i || gone[j] || a.adults[j] !== 1 || a.partner[j] !== 0 || Math.abs(a.age[j] - a.age[i]) > 8) continue;
    if ((a.ten[j] === TEN_RENT) !== isl) continue;
    const wj = a.wt[j], m = Math.min(wi, wj);
    // the singles of the larger agent who do not pair stay as they were — and go on looking
    let rest = -1;
    if (wi > m + 1e-6) {
      rest = addAgent(r); a = r.a!;
      for (const f of FIELD_NAMES) (a[f] as Uint8Array)[rest] = (a[f] as Uint8Array)[i];
      a.id[rest] = r.nextId++; a.wt[rest] = wi - m;
    }
    if (a.ten[j] === TEN_RENT) {
      r.flow.movedOut += m;
      noteOut(r, j, "other", () => ({ n: {}, t: "A household moved in with a partner" }));
    }
    // the home
    if (a.ten[i] === TEN_OWN && a.ten[j] === TEN_OWN) a.sav[i] += 0.94 * Math.max(0, a.hval[j] - a.mort[j]);
    else if (a.ten[j] === TEN_OWN || (a.ten[i] === TEN_DOUBLED && a.ten[j] === TEN_MAINLAND)) {
      a.ten[i] = a.ten[j]; a.rent[i] = a.rent[j]; a.blk[i] = a.blk[j]; a.leaseEnd[i] = a.leaseEnd[j]; a.renew[i] = a.renew[j]; a.free[i] = a.free[j];
      a.mort[i] = a.mort[j]; a.mortRate[i] = a.mortRate[j]; a.mortPmt[i] = a.mortPmt[j]; a.hval[i] = a.hval[j];
    }
    // the partner's earner
    a.emp2[i] = a.emp1[j]; a.wage2[i] = a.wage1[j]; a.un2[i] = a.un1[j]; a.ind2[i] = a.ind1[j];
    a.adults[i]++; a.partner[i] = 1;
    // the children
    if (a.kids[j] > 0) {
      const had = a.kids[i] > 0;
      a.kids[i] = Math.min(8, a.kids[i] + a.kids[j]);
      a.kOld[i] = had ? Math.max(a.kOld[i], a.kOld[j]) : a.kOld[j];
      a.kYoung[i] = had ? Math.min(a.kYoung[i], a.kYoung[j]) : a.kYoung[j];
    }
    // the money
    const d = a.debt[i] + a.debt[j];
    a.debtRate[i] = d > 0 ? (a.debt[i] * a.debtRate[i] + a.debt[j] * a.debtRate[j]) / d : a.debtRate[i];
    // (the buffer the two keep together: each one's, by its income)
    { const y = a.yperm[i] + a.yperm[j]; if (y > 0) a.bufM[i] = (bufferOf(a, i) * a.yperm[i] + bufferOf(a, j) * a.yperm[j]) / y; }
    a.debt[i] = d; a.sav[i] += a.sav[j]; a.owed[i] += a.owed[j]; a.yperm[i] += a.yperm[j];
    a.arrears[i] = Math.max(a.arrears[i], a.arrears[j]);
    a.credit[i] = Math.max(a.credit[i], a.credit[j]); a.clean[i] = Math.min(a.clean[i], a.clean[j]);
    a.wt[i] = m;
    if (wj > m + 1e-6) a.wt[j] = wj - m; else gone[j] = 1;
    r.flow.unions! += m;
    if (rest < 0) return;
    i = rest; wi = a.wt[i];
  }
}

/**
 * A COUPLE PARTS (households stage 4): the partner leaves with its earner, half
 * the savings and half the card, to rent across the water at a rent its pay
 * carries; the children and the home stay with the householder. A partner who
 * was not in the labour force looks for work at the pay the opening's second
 * earners draw against their householder's (`payShare`: two thirds), or past
 * 62 draws the spousal benefit, half the householder's (SSA) [S]. An island
 * household's partner (one household) joins a single renter like it across
 * the water, as a grown child leaving home does.
 */
function part(R: Rand, r: HouseholdRegister, i: number, e: Econ, pool: number[], gone: Uint8Array) {
  const a = r.a!, w = a.wt[i];
  let emp = a.emp2[i], wage = a.wage2[i], un = a.un2[i];
  const ind = a.ind2[i];
  if (emp === EMP_NONE) {
    if (a.age[i] >= 62) { emp = EMP_RETIRED; wage = 0.5 * (a.emp1[i] === EMP_RETIRED ? a.wage1[i] : SS_REPLACE * a.wage1[i]); }
    else { emp = EMP_UNEMP; un = UI_MONTHS + 1; wage = 0.667 * a.wage1[i]; }
  }
  const sav = Math.max(0, a.sav[i]) / 2, debt = a.debt[i] / 2;
  a.sav[i] -= sav; a.debt[i] -= debt;
  a.adults[i]--; a.partner[i] = 0;
  a.emp2[i] = EMP_NONE; a.wage2[i] = 0; a.un2[i] = 0; a.ind2[i] = IND_NONE;
  r.flow.splits! += w;
  if (w < 0.5 * r.wRegion) {
    for (let k = 0; k < 24 && pool.length; k++) {
      const j = pool[Math.floor(R.u() * pool.length)];
      if ((j < gone.length && gone[j]) || a.ten[j] !== TEN_MAINLAND || a.adults[j] !== 1 || a.kids[j] > 0 || Math.abs(a.age[j] - a.age[i]) > 5) continue;
      if (k < 16 && a.ind1[j] !== ind) continue;
      a.wt[j] += w;
      return;
    }
  }
  const j = addAgent(r), b = r.a!;
  b.wt[j] = w; b.age[j] = a.age[i]; b.adults[j] = 1; b.kids[j] = 0;
  b.emp1[j] = emp; b.wage1[j] = wage; b.un1[j] = un; b.ind1[j] = ind;
  b.sav[j] = sav; b.debt[j] = debt; b.debtRate[j] = a.debtRate[i]; b.credit[j] = a.credit[i]; b.clean[j] = a.clean[i];
  b.yperm[j] = (wage / 12) * (1 - taxRate(wage, e));
  b.bufM[j] = a.bufM[i];
  rentOrDouble(r, b, j);
}

/** One earner slot's gross pay this month: a wage, a pension, or unemployment insurance for its first UI_MONTHS. */
function slotIncome(x: number, wage: number, un: number): number {
  if (x === EMP_NONE) return 0;
  if (x === EMP_UNEMP) return un <= UI_MONTHS ? (UI_REPLACE * wage) / 12 : 0;
  return wage / 12;
}
const grossOf = (a: HouseholdArrays, i: number) =>
  slotIncome(a.emp1[i], a.wage1[i], a.un1[i]) + slotIncome(a.emp2[i], a.wage2[i], a.un2[i]) + slotIncome(a.emp3[i], a.wage3[i], a.un3[i]);
/** An unemployed earner finds work at this month's rate; a returning worker takes a small cut in pay (job-loss scarring, Jacobson-LaLonde-Sullivan 1993). [S] */
function findWork(R: Rand, find: number, emp: Int32Array, wg: Float32Array, un: Uint16Array, i: number) {
  if (R.u() < find) { emp[i] = EMP_OTHER; wg[i] *= Math.exp(-0.03 + 0.08 * R.n()); un[i] = 0; }
  else if (un[i] < 65535) un[i]++;
}
function retire(emp: Int32Array, wg: Float32Array, i: number) {
  if (emp[i] !== EMP_NONE && emp[i] !== EMP_RETIRED) { emp[i] = EMP_RETIRED; wg[i] *= SS_REPLACE; }
}

/**
 * THE MONTH'S LABOUR MARKET, against the firms' heads (stage 1b). In order:
 *   0. a working household that would rather be where its pay buys more
 *      (MOVE_ELAST) leaves first, its jobs this month's openings;
 *   1. layoffs: an industry with more of the register's earners than heads
 *      lets the difference go, earners drawn at random;
 *   2. the earners who arrived with work (EMP_OTHER) are placed in the
 *      industries with vacancies, by vacancy, and are jobless if there are none;
 *   3. the jobless take vacancies at the CPS finding rate (UE_RATE), with the
 *      scarring a return to work carries;
 *   4. what is still open is filled by households arriving for the work:
 *      working-age, renting across the water, one earner in the vacancy and a
 *      second adult who looks for work like anyone else;
 *   5. each industry's earners are paid its going rate on average (below);
 *   6. a household with nobody in work may leave
 *      (LEAVE_JOBLESS_M); returned, with step 0's, for the caller to drop.
 * An earner's industry is the employer's; its pay is the industry's cash pay
 * times its own standing — kept, in proportion, through a move between
 * industries (economy.ts pays the same rate, so an industry's payroll is its
 * earners' pay). The register is weighted, so an industry is filled to within
 * half an agent's weight; an island household (weight 1) fills what a
 * regional one (weight wRegion) would overshoot.
 */
/**
 * THE OPENING'S LABOUR MARKET, SETTLED (2026-11-13). The register opened with
 * every position filled: no opening posted anywhere, while about one worker
 * in fifty leaves a job every month (SEP_RATE, the quits) and an opening takes
 * a month or more to fill (Q_FILL). So the standing stock of openings every
 * labour market carries had to be built out of the opening's payrolls:
 * measured, seed 22, positions 39,412 flat while the openings went 0 to 1,100
 * (2.7%) over five months, filled jobs fell 3.3% and unemployment went from
 * 4.0% to 7.1% — in every town, the first-year "recession" the phase clock
 * then dated, with the lettings, evictions and rents that follow a jobless
 * rate up three points. The opening is now the market's own resting point:
 * the month the earners are first placed, the separations, quits and
 * matches are run with everything else held (nobody arrives or leaves town,
 * no firm changes its positions) until the stock of openings stops rising —
 * the months the market would have spent getting there. [D: the model's own
 * flows; no constant.] `SETTLING` holds migration out of those months.
 */
let SETTLING = false;
function settleLabour(s: GameState, R: Rand, r: HouseholdRegister, D: Demand, e: Econ): void {
  const a = () => r.a!;
  const openings = () => {
    let emp = 0, pos = 0;
    for (let i = 0; i < r.n; i++) for (const x of [a().emp1[i], a().emp2[i], a().emp3[i]]) if (isWorking(x)) emp += a().wt[i];
    for (const h of D.heads) pos += h;
    return pos - emp;
  };
  const keep = { ...r.flow, out: r.flow.out ? { ...r.flow.out } : undefined, spendCat: r.flow.spendCat ? { ...r.flow.spendCat } : undefined };
  SETTLING = true;
  let was = openings(), flat = 0;
  // (a guard on the count: the stock rises for five or six months and levels)
  for (let k = 0; k < 60; k++) {
    const sep = r.theta !== undefined && r.thetaRef !== undefined && r.theta > 0 && r.thetaRef > 0 ? SEP_RATE * Math.pow(r.theta / r.thetaRef, -SEP_ETA) : SEP_RATE;
    for (let i = 0; i < r.n; i++) for (const [emp, un] of [[a().emp1, a().un1], [a().emp2, a().un2], [a().emp3, a().un3]] as const) {
      const x = emp[i];
      if (x === EMP_NONE || x === EMP_RETIRED || x === EMP_UNEMP) continue;
      if (R.u() < sep) { emp[i] = EMP_UNEMP; un[i] = 0; }
    }
    matchJobs(s, R, r, D, e, r.n);
    const now = openings();
    // level: two months in which the stock did not rise (one is a month's noise)
    if (now <= was && ++flat >= 2) break;
    was = Math.max(was, now);
  }
  SETTLING = false;
  r.flow = keep as typeof r.flow;
}
function matchJobs(s: GameState, R: Rand, r: HouseholdRegister, D: Demand, e: Econ, n0: number): number[] {
  const a = r.a!;
  const N = new Float64Array(N_IND);
  const members: number[][] = Array.from({ length: N_IND }, () => []);
  // a slot is agent i's first earner (3i), second (3i+1) or other adult (3i+2)
  // the three slots' columns, as one triple per column set: rebuilt only when the register's arrays are
  // (a household added grows them), not on every read — it was an array a read, millions a month
  type Reg = NonNullable<typeof r.a>;
  const cols = <T>(x: (A: Reg) => T, y: (A: Reg) => T, z: (A: Reg) => T) => {
    let t: T[] | null = null;
    return () => {
      const A = r.a!;
      if (!t || t[0] !== x(A) || t[1] !== y(A) || t[2] !== z(A)) t = [x(A), y(A), z(A)];
      return t;
    };
  };
  const EMP = cols((A) => A.emp1, (A) => A.emp2, (A) => A.emp3), IND = cols((A) => A.ind1, (A) => A.ind2, (A) => A.ind3);
  const WAGE = cols((A) => A.wage1, (A) => A.wage2, (A) => A.wage3), UN = cols((A) => A.un1, (A) => A.un2, (A) => A.un3);
  // 0. EVERY HOUSEHOLD RE-CHOOSES WHERE TO LIVE at the movers' rate (MOVE_M,
  // FORMULA_LEDGER #33): this town is a sliver of the places it weighs, so
  // what draws movers here works on arrivals (`draw`, after the market), and
  // gross outflow rates are the steadiest across places (Coen-Pirani 2010,
  // JME 57(7)) [S]. It leaves BEFORE the month's market, so the jobs it held are
  // this month's openings, there for the jobless and the arrivals like any
  // other. Deciding it after the market (as the jobless leavers in step 6 are
  // decided: they hold no job) took earners out of an industry already filled
  // to its heads, a regional household's weight short every time.
  const pull = Math.pow(Math.max(0.01, hereRel(e)), MOVE_ELAST);
  const leave: number[] = [];
  if (!SETTLING) {
    for (let i = 0; i < n0; i++) {
      if (!(R.u() < (a.ten[i] === TEN_OWN ? MOVE_OWN_M : MOVE_RENT_M))) continue;
      leave.push(i); r.flow.left = (r.flow.left ?? 0) + a.wt[i];
      for (let k = 0; k < 3; k++) if (EMP()[k][i] !== EMP_NONE) { EMP()[k][i] = EMP_NONE; IND()[k][i] = IND_NONE; WAGE()[k][i] = 0; UN()[k][i] = 0; }
      if (a.ten[i] === TEN_RENT) {
        breakLease(s, r, a, i);
        r.flow.movedOut += a.wt[i];
        noteOut(r, i, "other", () => ({
          n: { here: +pull.toFixed(3), realPay: +realPayRel(e).toFixed(3), fiscalRel: +(e.fiscalRel ?? 1).toFixed(3) },
          t: `A household left town for elsewhere: ${[
            realPayRel(e) < 1 ? `pay here buys ${((1 - realPayRel(e)) * 100).toFixed(0)}% less than in the nation` : "",
            (e.fiscalRel ?? 1) < 1 ? `the city's services and taxes are worth ${((1 - (e.fiscalRel ?? 1)) * 100).toFixed(1)}% of pay less than at the opening` : "",
          ].filter(Boolean).join("; ")}`,
        }));
      }
    }
    if ((e.fiscalRel ?? 1) < 1) whyFiscal(s, e, leave.reduce((t, i) => t + a.wt[i], 0), "left");
  }
  const leaving = new Uint8Array(n0);
  for (const i of leave) leaving[i] = 1;
  for (let i = 0; i < r.n; i++) for (let k = 0; k < 3; k++) {
    if (!isPlaced(EMP()[k][i]) || IND()[k][i] === IND_NONE) continue;
    N[IND()[k][i]] += a.wt[i]; members[IND()[k][i]].push(3 * i + k);
  }
  const shuffle = (l: number[]) => { for (let j = l.length - 1; j > 0; j--) { const q = Math.floor(R.u() * (j + 1)); const t = l[j]; l[j] = l[q]; l[q] = t; } return l; };
  // each firm's change in heads since last month: who is cutting and who is hiring
  const prev = r.firmHc ?? {};
  const grow = (code: number) => { const h = D.hc.get(code) ?? 0, p = prev[code] ?? h; return { h, p }; };
  const shrinkFrac = (code: number) => { const { h, p } = grow(code); return p > 0 ? Math.max(0, (p - h) / p) : 0; };
  // 1. LAYOFFS, BY THE FIRMS THAT CUT. An industry with more of the register's
  // earners than heads lets the difference go, and the earners go from the
  // firms that cut their heads this month, the most from the firms that cut
  // the most (a member's draw weighs 1 + 20 x its firm's cut); the firm's
  // name and why it cut are written to the cause ledger (below).
  // ...AND A CUT LAYS PEOPLE OFF EVEN WHERE THE INDUSTRY HAS OPENINGS
  // (2026-11-07). An industry's earners were let go only when they outnumbered
  // its positions, so a cut was netted first against the openings it had
  // posted and not filled: in a downturn the openings closed (3.4% of
  // positions to 0.3%, seed 22, months 89-101, the nation's unemployment 4.3%
  // to 8.7%) and step 1 laid off 0.12% of heads a year. In the record the
  // openings sit at the growing establishments and the layoffs at the
  // shrinking ones (Davis, Faberman & Haltiwanger 2006, JEP; 2013, QJE), and
  // both move: in 2008-09 the openings rate fell from 3.3% to 1.7% while
  // layoffs rose and payrolls fell 6.3% (BLS JOLTS, CES). So when the heads of
  // an industry's live firms fall from last month, that share of its earners
  // goes (`cutTo`), openings or not; what is left open is what its firms
  // still post.
  const cutTo = Float64Array.from(D.heads);
  if (s.economy) {
    const f = s.economy.f, nS = s.economy.L.slot.n, pH = new Float64Array(N_IND), nH = new Float64Array(N_IND);
    for (let k = 0; k < nS; k++) {
      const id = f.id[k], code = id >= 0 ? id : EMP_OFF + id, h = f.hc[k];
      nH[f.ind[k]] += h; pH[f.ind[k]] += prev[code] ?? h;
    }
    for (let ind = 0; ind < N_IND; ind++) if (pH[ind] > nH[ind] && pH[ind] > 0) cutTo[ind] = Math.min(D.heads[ind], N[ind] * nH[ind] / pH[ind]);
  }
  const laid = new Map<number, number>();
  for (let ind = 0; ind < N_IND; ind++) {
    if (!(N[ind] > cutTo[ind])) continue;
    const order = members[ind].map((sl) => ({ sl, key: Math.pow(R.u(), 1 / (1 + 20 * shrinkFrac(EMP()[sl % 3][(sl / 3) | 0]))) })).sort((p, q) => q.key - p.key);
    for (const { sl } of order) {
      const i = (sl / 3) | 0, k = sl % 3, w = a.wt[i];
      if (N[ind] - cutTo[ind] < w / 2) continue;
      const code = EMP()[k][i];
      laid.set(code, (laid.get(code) ?? 0) + w);
      EMP()[k][i] = EMP_UNEMP; UN()[k][i] = 0; N[ind] -= w;
      r.flow.layoffs = (r.flow.layoffs ?? 0) + w;
    }
  }
  const V = Float64Array.from(D.heads, (h, i) => h - N[i]);
  // SEARCH AND MATCHING (2026-11-25; REALISM_FIX_PLAN Phase D step 2). A firm
  // posts a vacancy while a filled job is worth what keeping the post open
  // costs (free entry, Pissarides 2000): c = q(θ)·J. With the filling rate
  // q(θ) = Q_FILL·(θ/θ_nat)^-(1 - MATCH_ETA), on the matching function the
  // register already uses, and c set by free entry at the nation's tightness
  // with the opening's job value, an industry posts at tightness
  // θ* = θ_nat·(J/J0)^(1/(1 - MATCH_ETA)) against the town's searchers (the
  // jobless here and the month's movers), never more than its staffing gap.
  // Before this every head the orders called for was an opening, whatever
  // keeping it open cost: measured (4 towns x 30 years) openings ran 12-16%
  // of the labour force, restaurants 35% staffed at year 20, and orders the
  // town could not staff were posted as openings for ever. What a firm does
  // not post it does not make: those orders go unserved (economy.ts `served`).
  let searchW = 0;
  for (let i = 0; i < r.n; i++) for (let k = 0; k < 3; k++) if (EMP()[k][i] === EMP_UNEMP) searchW += a.wt[i];
  const thN = thetaNat(e), jr = s.economy?.posted?.jr, Hsum = D.heads.reduce((t, h) => t + h, 0);
  let vPosted = 0;
  // Free entry fixes how many vacancies the town's market carries, θ*·(the
  // searchers); they are posted where the hires are wanted, in proportion to
  // each industry's staffing gap (weighted by its job value), never past it.
  // (Split by each industry's share of the town's heads instead, the
  // industries short of hands got the smallest slices and the rest went
  // unused: measured, 4 towns x 30 years, jobs -27% to -32% at a flat job value.)
  if (!SETTLING && Hsum > 0) {
    let cap = 0, want = 0;
    const g = new Float64Array(N_IND);
    for (let ind = 0; ind < N_IND; ind++) {
      const j = Math.max(0, jr?.[ind] ?? 1);
      // θ is JOLTS's tightness: the openings LEFT at the month's end over the
      // jobless. The month's search starts on the stock before it fills, at
      // odds p = q/(1+q) (Q_FILL, below): the starting stock is the month-end
      // one over (1 - p), that is x (1 + q). Capping the start at the month-end
      // figure held hires to ~1.6% of jobs a month against JOLTS's ~3.7%.
      cap += thN * Math.pow(j, 1 / (1 - MATCH_ETA)) * searchW * D.heads[ind] / Hsum * (1 + Q_FILL);
      g[ind] = Math.max(0, V[ind]) * j; want += g[ind];
    }
    if (want > 0) for (let ind = 0; ind < N_IND; ind++) V[ind] = Math.min(V[ind], cap * g[ind] / want);
  }
  for (let ind = 0; ind < N_IND; ind++) vPosted += Math.max(0, V[ind]);
  r.vacPosted = vPosted;
  // each industry's fills left this month (Q_FILL; set once the earners already in work are placed, step 2)
  let F: Float64Array | null = null, Fu: Float64Array | null = null;
  // the filling rate falls as the town's market tightens (MATCH_ETA's mirror; Shimer 2005: -0.72)
  const qNow = !SETTLING && searchW > 0 && thN > 0 ? Q_FILL * Math.pow(Math.max(1e-3, vPosted / searchW) / thN, -(1 - MATCH_ETA)) : Q_FILL;
  const pFill = qNow / (1 + qNow);
  const room = (ind: number, w: number) => V[ind] >= w / 2 && (!F || F[ind] >= w * Fu![ind]);
  const take = (ind: number, w: number) => { V[ind] -= w; if (F) { F[ind] -= w; r.flow.filled = (r.flow.filled ?? 0) + w; } };
  // an industry with room for an earner of weight w, by its vacancies (one draw)
  const pickInd = (w: number) => {
    let t = 0;
    for (let i = 0; i < N_IND; i++) if (room(i, w)) t += V[i];
    let x = R.u() * t;
    if (!(t > 0)) return -1;
    for (let i = 0; i < N_IND; i++) if (room(i, w)) { x -= V[i]; if (x < 0) return i; }
    for (let i = N_IND - 1; i >= 0; i--) if (room(i, w)) return i;
    return -1;
  };
  const med = Math.max(1, medianIncome(e));
  // an earner's standing, for one who has never had an industry: from the
  // household income its pay was drawn as part of (fillPeople, payShare)
  const standing = (i: number, k: number) => {
    const share = payShare(r.a!, i, k) || 1;
    const z = Math.log(Math.max(1, WAGE()[k][i] / share) / med) / INCOME_SIGMA;
    return Math.exp(WAGE_SIGMA * z - WAGE_SIGMA * WAGE_SIGMA / 2);
  };
  // WHERE THE HOUSEHOLD LIVES, AND WHAT A JOB IS WORTH TO IT: the pay (its
  // industry's going rate at the worker's standing, less SWITCH_PAY to change
  // industry), less a year of crossing the water when the firm is on the
  // other side (an island firm from the mainland, an off-map one from the island)
  const onIsland = (i: number) => r.a!.ten[i] === TEN_RENT;
  const cross = (i: number, code: number, wage: number) => (code >= 0) !== onIsland(i) && (code >= 0 || code < EMP_OFF) ? 12 * crossCostMo(e, wage) : 0;
  const payAt = (i: number, k: number, ind: number, code: number) => {
    const old = IND()[k][i], wg = WAGE()[k][i], here = firmPay(D, ind, code);
    const base = old === IND_NONE ? here * standing(i, k) : wg * here / Math.max(1e-9, firmPay(D, old, EMP()[k][i]));
    return old !== IND_NONE && old !== ind ? base * SWITCH_PAY : base;
  };
  // a firm of an industry, by its heads, more for the firms adding heads (one draw)
  const firmIn = (ind: number) => {
    let c = drawFirm(R, D, ind);
    const { h, p } = grow(c);
    if (!(h > p) && D.codes[ind].length > 1) { const c2 = drawFirm(R, D, ind), g2 = grow(c2); if (g2.h > g2.p) c = c2; }
    return c;
  };
  // the best of a shortlist of openings for this earner, or null
  const bestJob = (i: number, k: number, only?: number) => {
    let best: { ind: number; code: number; pay: number; value: number } | null = null;
    for (let t = 0; t < JOB_SHORTLIST; t++) {
      const ind = only ?? pickInd(r.a!.wt[i]);
      if (ind < 0) break;
      // ...and the match: the same job pays one worker more than another (MATCH_SD)
      const code = firmIn(ind), pay = payAt(i, k, ind, code) * Math.exp(MATCH_SD * R.n() - MATCH_SD * MATCH_SD / 2), value = pay - cross(i, code, pay);
      if (!best || value > best.value) best = { ind, code, pay, value };
      if (only !== undefined && t >= 1) break;
    }
    return best;
  };
  const place = (i: number, k: number, job: { ind: number; code: number; pay: number }) => {
    WAGE()[k][i] = job.pay;
    EMP()[k][i] = job.code; IND()[k][i] = job.ind; UN()[k][i] = 0;
    take(job.ind, r.a!.wt[i]);
    r.flow.hires = (r.flow.hires ?? 0) + r.a!.wt[i];
  };
  // 2. the earners who came with work
  const seekers: number[] = [];
  for (let i = 0; i < r.n; i++) for (let k = 0; k < 3; k++) if (EMP()[k][i] === EMP_OTHER) seekers.push(3 * i + k);
  // AN EARNER WHO CAME WITH WORK IS IN THE INDUSTRY ITS PAY SAYS (2026-11-13).
  // The register draws each earner's pay with its household (the incomes the
  // rents and the homes are set against); the firms' books then gave it an
  // industry by lot and paid it that industry's rate at its standing — so a
  // $60,000 earner drawn into restaurants was a $23,000 one from the second
  // month, on a lease signed against the first. Measured, seed 11: island
  // households paying over 60% of net income in rent went 585 to 1,012 of
  // 3,420 the month the earners were placed, 378 of them owing more rent than
  // they earned; they ran through their savings and cards, and from the
  // fourth month 20-40 working households a month were evicted (2-3 times the
  // settled rate) — a third of the flats that emptied in the opening's first
  // year. An earner's industry is drawn from those with room, at the odds
  // that one of its workers earns what this one does: the industry's going
  // rate, with the spread round it the register's own pay has left once the
  // spread between the industries' rates is taken out [D: Var(ln pay) less
  // the between-industry part; no constant]. It keeps the pay it came with
  // (step 5 holds each industry's average at its going rate).
  let s2w = 0;
  if (seekers.length) {
    let n = 0, m1 = 0, m2 = 0;
    for (const sl of seekers) { const W = WAGE()[sl % 3][(sl / 3) | 0], w = r.a!.wt[(sl / 3) | 0]; if (W > 0) { const l = Math.log(W); n += w; m1 += w * l; m2 += w * l * l; } }
    let h = 0, p1 = 0, p2 = 0;
    for (let ind = 0; ind < N_IND; ind++) if (V[ind] > 0 && D.pay[ind] > 0) { const l = Math.log(D.pay[ind]); h += V[ind]; p1 += V[ind] * l; p2 += V[ind] * l * l; }
    const varW = n > 0 ? m2 / n - (m1 / n) ** 2 : 0, varB = h > 0 ? p2 / h - (p1 / h) ** 2 : 0;
    s2w = Math.max(1e-3, varW - varB);
  }
  const indFor = (w: number, W: number) => {
    const wt = new Float64Array(N_IND);
    let t = 0;
    for (let ind = 0; ind < N_IND; ind++) {
      if (!room(ind, w) || !(D.pay[ind] > 0)) continue;
      const z = Math.log(W / D.pay[ind]) + s2w / 2;
      wt[ind] = V[ind] * Math.exp(-0.5 * z * z / s2w); t += wt[ind];
    }
    if (!(t > 0)) return pickInd(w);
    let x = R.u() * t;
    for (let ind = 0; ind < N_IND; ind++) if (wt[ind] > 0) { x -= wt[ind]; if (x < 0) return ind; }
    return pickInd(w);
  };
  for (const sl of shuffle(seekers)) {
    const i = (sl / 3) | 0, k = sl % 3, W = WAGE()[k][i];
    if (W > 0 && IND()[k][i] === IND_NONE) {
      const ind = indFor(r.a!.wt[i], W);
      if (ind >= 0) { place(i, k, { ind, code: firmIn(ind), pay: W }); continue; }
    }
    const job = bestJob(i, k);
    if (job) place(i, k, job);
    else { EMP()[k][i] = EMP_UNEMP; UN()[k][i] = 1; }
  }
  // EACH INDUSTRY'S OPENINGS THAT CAN BE FILLED THIS MONTH, p of those open
  // (Q_FILL), drawn whole: a hire of weight w goes ahead while what is left
  // covers w times the industry's draw for the month, so the hires an
  // industry makes average p of its openings at any weight. (The earners
  // placed in step 2 were already in work — the register before the firm
  // books open, or a household that came with a job — so they are not the
  // month's hires and draw nothing from it.)
  F = Float64Array.from(V, (v) => pFill * Math.max(0, v));
  Fu = Float64Array.from(V, () => R.u());
  // 3. QUITS (before the jobless: the employed look at the same openings): a worker who looks this month (OJS_M) and finds an opening
  // worth QUIT_GAIN more than its job after the commute moves; the job it
  // left is an opening (filled by the next searcher, or by an arrival)
  const working: number[] = [];
  for (let i = 0; i < r.n; i++) for (let k = 0; k < 3; k++) if (isPlaced(EMP()[k][i]) && IND()[k][i] !== IND_NONE) working.push(3 * i + k);
  for (const sl of shuffle(working)) {
    if (!(R.u() < OJS_M)) continue;
    const i = (sl / 3) | 0, k = sl % 3;
    const cur = WAGE()[k][i] - cross(i, EMP()[k][i], WAGE()[k][i]);
    const job = bestJob(i, k);
    if (!job || !(job.value > cur * (1 + QUIT_GAIN))) continue;
    const old = IND()[k][i];
    // the job it left is posted this month, and fills at the month's odds like any other (Q_FILL)
    V[old] += r.a!.wt[i]; F[old] += pFill * r.a!.wt[i];
    place(i, k, job);
    r.flow.hires = (r.flow.hires ?? 0) - r.a!.wt[i];
    r.flow.quits = (r.flow.quits ?? 0) + r.a!.wt[i];
  }
  // 3b. the jobless, at the finding rate, where there is a vacancy; the rest a month longer out
  // ...BUT NOT THE ONES WHO LOST THEIR JOB THIS MONTH (2026-11-03). The CPS
  // flows SEP_RATE and UE_RATE are month-to-month: a worker in work last
  // month and out of it this month is the E-to-U flow, unemployed when the
  // month is counted, and the finding rate is the odds of the jobless being
  // in work a month on. A worker let go this month (a separation, a layoff
  // in step 1: months out still 0) is counted out of work this month and
  // searches from the next. Letting it search the month it was let go
  // counted a within-month spell the survey never sees, and with the sweep
  // below it took every separation back in the same month: measured (seed
  // 22, policy held at 0.25% from year 10), unemployment 0.0-0.1% for years.
  const jobless: number[] = [];
  for (let i = 0; i < r.n; i++) for (let k = 0; k < 3; k++) if (EMP()[k][i] === EMP_UNEMP) {
    if (UN()[k][i] === 0) { UN()[k][i] = 1; continue; }
    jobless.push(3 * i + k);
  }
  // the finding rate at this month's openings per jobless worker (MATCH_ETA)
  // ...COUNTED AS JOLTS COUNTS THEM (2026-11-09): the openings in θ are the
  // ones still open at the end of last month (`vacLeft`, the month-end stock
  // JOLTS reports — "positions open on the last business day of the month",
  // FRED JTSJOL — and the stock MATCH_ETA and SEP_ETA were estimated on, over
  // the unemployed, UNEMPLOY), not the ones open as this month's search
  // begins, which still hold every opening the month will fill. The two
  // move differently: the month's fills out of unemployment are f x U, not
  // a share of the openings, so in a boom, as the jobless thin out, more of
  // the openings are left at the month's end. Measured (walk probe, seeds
  // 11/33, 30 years, 12-month changes per point of the national gap), the
  // month-end stock moved 8.1% / 5.7% a point and the stock at the search
  // 6.1% / 4.6%: read on the latter, the town's θ moved 8-12% a point
  // against the record's ~20% (FRED 2001-19: JTSJOL/UNEMPLOY falls about
  // 30% per point of unemployment, and the nation's rate here moves about
  // 0.7 a point), and its unemployment fell 0.24-0.44 points a point of gap
  // where the nation's fell 0.7. Read on the month-end stock (seeds
  // 11/22/33): local unemployment -0.35/-0.44/-0.24 -> -0.44/-0.47/-0.27
  // points a point of gap; its slope on the nation's rate 0.52/0.67/0.43 ->
  // 0.64/0.74/0.48; the share of a change in heads that is filled (12-month
  // log changes) 0.76/0.82/0.81 -> 0.83/0.83/0.93. (A month with no
  // openings left at last month's end reads the openings at the search.)
  let uW = 0, vW = 0;
  for (const sl of jobless) uW += a.wt[(sl / 3) | 0];
  if (r.vacLeft?.length === N_IND) for (let ind = 0; ind < N_IND; ind++) vW += r.vacLeft[ind];
  const atSearch = !(vW > 0);
  if (atSearch) for (let ind = 0; ind < N_IND; ind++) vW += Math.max(0, V[ind]);
  let find = UE_RATE;
  // (the books' first month has no month-end count yet: the finding rate is the normal one, and the normal is learned from the next)
  if (uW > 0 && vW > 0 && !(atSearch && r.thetaRef === undefined)) {
    const theta = vW / uW;
    // a register whose normal was learned on the openings at the search
    // (saved before 2026-11-09) has it carried over to the month-end count
    // once, by this month's ratio of the two, so the switch is not read as a slump
    if (!atSearch && r.thetaRef !== undefined && !r.thetaJolts) {
      let v0 = 0;
      for (let ind = 0; ind < N_IND; ind++) v0 += Math.max(0, V[ind]);
      if (v0 > 0) r.thetaRef *= vW / v0;
    }
    if (!atSearch) r.thetaJolts = 1;
    r.thetaRef = r.thetaRef === undefined ? theta : r.thetaRef + (theta - r.thetaRef) * THETA_MEMORY_RATE;
    find = Math.min(1, UE_RATE * Math.pow(theta / r.thetaRef, MATCH_ETA));
    r.theta = theta;
  }
  // THE MONTH'S HIRES OUT OF UNEMPLOYMENT ARE THE MATCHING FUNCTION'S: the
  // finding rate times the jobless looking. A jobless worker passed over
  // below (its draw, or no opening on its shortlist its household's weight
  // can take) may still reach a month-old opening (steps 4 and 4b), but only
  // while the month's hires are short of that flow (`budget`).
  let budget = find * uW;
  for (const sl of shuffle(jobless)) {
    const i = (sl / 3) | 0, k = sl % 3;
    const hire = R.u() < find, scar = R.n();
    const job = hire ? bestJob(i, k) : null;
    // a returning worker takes a small cut in pay (job-loss scarring, Jacobson-LaLonde-Sullivan 1993) [S]
    if (job) { place(i, k, job); budget -= a.wt[i]; WAGE()[k][i] *= Math.exp(-0.03 + 0.08 * scar); }
    else if (UN()[k][i] < 65535) UN()[k][i]++;
  }
  // the town's jobless still looking, in the order they searched: step 4's first claim
  const still = jobless.filter((sl) => EMP()[sl % 3][(sl / 3) | 0] === EMP_UNEMP);
  let stillAt = 0;
  // 4. NO HOUSEHOLD ARRIVES HERE FOR AN OPENING (FORMULA_LEDGER #33, 2026-11-26).
  // Movers come from the nation's pool by the same choice households make to
  // leave (after the month's market, `draw`): they land looking for work and
  // search beside the town's own jobless in next month's matching. Before
  // this an opening still open a month on was offered to a quota of movers
  // (MOVE_M x min(1, pull) of the town's households), above the nation's rate
  // of openings only, to the outsiders' share of applicants (a formula on
  // relative unemployment, [K]), and only where a home stood free: a stack of
  // gates that shrank a town at parity (REALISM_FIX_PLAN, A2).
  const open = Float64Array.from(V, (v, i) => Math.max(0, Math.min(v, r.vacLeft?.[i] ?? v)));
  // ...AND A MONTH-OLD OPENING GOES TO THE TOWN'S JOBLESS STILL LOOKING (PROOF.md
  // #4). An opening a month old that this month's movers did not fill is
  // still posted, and the town's jobless still looking apply for it: the
  // ones step 3b passed over take the openings left, an industry's in
  // proportion to what it has left (each worker the best of its shortlist
  // among them). Before this a local reached a month-old opening only beside
  // a mover (the loop above stops when the movers run out), so once the
  // movers were spent the openings sat with thousands of the town's jobless
  // beside them. Measured (seed 550991, year 20): 2,850 jobless left after
  // the month's search and 310 openings still open, 85% of them in
  // restaurants — the bottom rung of every vacancy chain (a quit up from it
  // leaves its opening behind; QUIT_GAIN) — so restaurants ran 13-51% short
  // at full employment and soaked up every layoff in a slump. A trade stays
  // short only when the town has nobody left looking.
  // ...UP TO THE MONTH'S MATCHES (`budget`, 2026-11-03). Where the openings
  // outnumber the jobless, this took every one of them every month — a
  // finding rate of one, whatever the matching function said — and the
  // town's unemployment sat at 0.0% through an overheated decade (seed 22,
  // policy held at 0.25%: 3b hired ~550 of ~1,150 looking, at 0.47, and this
  // the other ~600). A real labour market never empties: search takes time
  // even with jobs to spare (US unemployment has not gone under 3.4% since
  // 1969, with JOLTS layoffs ~1.1% and quits ~2.3% of jobs a month).
  const left = Float64Array.from(open, (o, ind) => Math.min(V[ind], o));
  const pickLeft = (w: number) => {
    let t = 0;
    for (let ind = 0; ind < N_IND; ind++) if (left[ind] >= w / 2 && room(ind, w)) t += left[ind];
    if (!(t > 0)) return -1;
    let x = R.u() * t;
    for (let ind = 0; ind < N_IND; ind++) if (left[ind] >= w / 2 && room(ind, w)) { x -= left[ind]; if (x < 0) return ind; }
    return -1;
  };
  for (; stillAt < still.length; stillAt++) {
    const sl = still[stillAt], i = (sl / 3) | 0, k = sl % 3, w = r.a!.wt[i];
    if (EMP()[k][i] !== EMP_UNEMP) continue;
    if (budget < w / 2) break;
    let job: ReturnType<typeof bestJob> = null;
    for (let t = 0; t < JOB_SHORTLIST; t++) {
      const ind = pickLeft(w);
      if (ind < 0) break;
      const c = bestJob(i, k, ind);
      if (c && (!job || c.value > job.value)) job = c;
    }
    if (!job) { let any = false; for (let ind = 0; ind < N_IND; ind++) if (left[ind] >= 0.5 && F[ind] > 0) { any = true; break; } if (!any) break; continue; }
    place(i, k, job); left[job.ind] -= w; budget -= w;
    WAGE()[k][i] *= Math.exp(-0.03 + 0.08 * R.n());
  }
  r.vacLeft = Array.from(V, (v) => +Math.max(0, v).toFixed(2));
  // 5. THE GOING RATE. An industry's pay bill is its going rate (BEA pay at
  // what its firms posted, D.pay) times its earners; who gets which share of
  // it is each earner's standing. Standing moves — a returning worker's
  // scarring, a household's draw — but the register keeps no tenure profile,
  // so without this the scar compounds spell on spell into industries that
  // pay well under their own going rate (measured, tools/economy.mjs: EBITDA
  // margins 5-20 points over the BEA's by year 30) — the same quantity with
  // two answers. Standing is kept relative: each
  // industry's earners are scaled to average its going rate.
  {
    const c = r.a!, sw = new Float64Array(N_IND), sn = new Float64Array(N_IND);
    const EMPc = [c.emp1, c.emp2, c.emp3], INDc = [c.ind1, c.ind2, c.ind3], WAGEc = [c.wage1, c.wage2, c.wage3];
    for (let i = 0; i < r.n; i++) for (let k = 0; k < 3; k++) {
      const ind = INDc[k][i];
      if (!isPlaced(EMPc[k][i]) || ind === IND_NONE) continue;
      sw[ind] += c.wt[i] * WAGEc[k][i]; sn[ind] += c.wt[i];
    }
    const scale = Float64Array.from(sw, (v, ind) => v > 0 ? D.pay[ind] * sn[ind] / v : 1);
    for (let i = 0; i < r.n; i++) for (let k = 0; k < 3; k++) {
      const ind = INDc[k][i];
      if (isPlaced(EMPc[k][i]) && ind !== IND_NONE) WAGEc[k][i] *= scale[ind];
    }
  }
  // the firms that cut, to the cause ledger: the island's named firms that let
  // the most go this month (at most a dozen), each caused by the customer it
  // lost (economy.ts whyFirmLoss) or else its industry's month
  if (laid.size) {
    const names = firmNamesOf(s);
    const top = [...laid.entries()].filter(([c, w]) => c >= 0 && w >= 1 && grow(c).h < grow(c).p).sort((p, q) => q[1] - p[1]).slice(0, 12);
    const ids: Record<number, number> = {};
    for (const [code, w] of top) {
      const name = names.get(code) ?? "A firm";
      const indOf = D.codes.findIndex((l) => l.includes(code));
      const { h, p } = grow(code);
      ids[code] = why(s, {
        k: "firm.layoff", a: "firm", aid: String(code), name,
        n: { workers: Math.round(w), headsBefore: Math.round(p), heads: Math.round(h) },
        t: `${name} laid off ${Math.round(w)} worker${Math.round(w) === 1 ? "" : "s"} · heads ${Math.round(p)} → ${Math.round(h)}`,
      }, [whyFirmLoss(s, code) ?? (indOf >= 0 ? whyIndustry(s, indOf) : undefined)]);
    }
    r.layoffWhy = ids;
  } else r.layoffWhy = {};
  const nowHc: Record<number, number> = {};
  for (const [c, h] of D.hc) nowHc[c] = +h.toFixed(2);
  r.firmHc = nowHc;
  // 6. who leaves: nobody in work (LEAVE_JOBLESS_M) — an island renter too
  // (households stage 2: its flat empties and is let again from across the
  // water). A jobless other adult past six months out leaves on its own.
  if (SETTLING) return leave;
  const c = r.a!;
  for (let i = 0; i < n0; i++) {
    if (leaving[i]) continue;
    const e1 = c.emp1[i], e2 = c.emp2[i], e3 = c.emp3[i];
    if (e3 === EMP_UNEMP && c.un3[i] > UI_MONTHS && R.u() < LEAVE_JOBLESS_M) {
      if (othersOf(c, i) > 0) { c.adults[i]--; c.oAge[i] = othersOf(c, i) > 0 ? Math.max(18, c.oAge[i] - SIB_GAP) : 0; }
      c.emp3[i] = EMP_NONE; c.wage3[i] = 0; c.un3[i] = 0; c.ind3[i] = IND_NONE;
    }
    if (isWorking(e1) || isWorking(e2) || isWorking(c.emp3[i])) continue;
    const out = e1 === EMP_UNEMP || e2 === EMP_UNEMP;
    if (out && R.u() < LEAVE_JOBLESS_M) {
      leave.push(i); r.flow.left = (r.flow.left ?? 0) + c.wt[i];
      if (c.ten[i] === TEN_RENT) {
        breakLease(s, r, c, i);
        r.flow.movedOut += c.wt[i];
        const ind = c.ind1[i];
        noteOut(r, i, "jobloss", () => ({
          n: { monthsOut: c.un1[i] },
          t: `A household left town after ${c.un1[i]} months out of work${ind !== IND_NONE ? ` (${INDUSTRIES[INDUSTRY_IDS[ind]].label.toLowerCase()})` : ""}`,
          cause: ind !== IND_NONE ? whyIndustry(s, ind) : undefined,
        }));
      }
    }
  }
  return leave;
}

/**
 * ONE MONTH FOR EVERY HOUSEHOLD. In order: pay moves with the town's wage
 * index, rents across the water with construction cost, houses with the new-
 * house market; jobs are lost at the CPS separation rate (and with the firm,
 * when a firm closes); then the month's labour market against the firms'
 * heads (`matchJobs`; before the firm books open, the old rule: jobs found
 * at the rate that holds the register's jobless share at the town's); then
 * income less tax, the rent or mortgage, the card, spending on the
 * buffer-stock rule, a shortfall borrowed up to the card limit and what is
 * left unpaid counted as arrears; evictions and foreclosures; birthdays,
 * births, children leaving, households ending. Last, the island's blocks:
 * leases end in a move or a renewal, and each block's households are brought
 * to the flats its roll says are let.
 */
export function tickHouseholdRegister(s: GameState, parcels: ParcelTable): void {
  if (!s.econ) return;
  if (!s.households) { s.households = seedHouseholdRegister(s, parcels); return; }
  const r = s.households;
  FREED.clear();
  if (!r.a) unpackHouseholds(r);
  else reviveColumns(r);
  const e = s.econ, m = s.month;
  const R = stream(s);
  const D = readDemand(s);
  // THE HOUSEHOLDS LET THE STREET'S FLATS (stage 2): once they have made their
  // first choices, a street block's flats are let to the households that
  // choose it and empty when they leave; the rolls are written from them
  const byHH = !!D && r.locMu !== undefined && !!e_flatRolls(s);
  const B = readBlocks(s, parcels, r, byHH);
  r.flow = {
    movedOut: 0, movedIn: 0, evictions: 0, foreclosures: 0, spend: 0, income: 0, arrived: 0, left: 0, bought: 0, sold: 0,
    out: zeroOut(), leaseEnds: 0, leaseMoves: 0, formed: 0, rebought: 0, hires: 0, quits: 0, layoffs: 0, filled: 0,
    births: 0, deaths: 0, unions: 0, splits: 0, spendCat: zeroCat(), transfers: 0,
  };
  const med = medianIncome(e);
  MINE = new Set(Object.keys(s.holdings ?? {}));
  OUTS = new Map();
  const wage = e.wageIdx ?? 1, cost = e.costIdx ?? 1, home = wage;
  const gW = wage / Math.max(1e-9, r.wageRef), gH = home / Math.max(1e-9, r.homeRef);
  r.wageRef = wage; r.costRef = cost; r.homeRef = home;
  // an earner's pay moves with what its industry's firms post (economy.ts `postPayAndPrices`, read a month on)
  const payIdx = e.eco?.payIdx;
  const gInd = payIdx && r.payRef?.length === payIdx.length ? payIdx.map((v, i) => v / Math.max(1e-9, r.payRef![i])) : null;
  if (payIdx) r.payRef = payIdx.slice();
  // THE MAINLAND'S RENT MOVES WITH WHAT IT COSTS TO BUILD AND WITH HOW MANY
  // LIVE THERE: a region that adds households builds out to dearer land and
  // longer commutes (HOUSING_SUPPLY_ELAST)
  let hhNow = 0;
  for (let i = 0; i < r.n; i++) hhNow += r.a!.wt[i];
  r.hhRef = hhNow;
  shelterRead(r, e);
  const short = shortIndexOf(e) / 100;
  const n0 = r.n;

  // THE EARNERS MEET THE FIRMS BEFORE THE OPENING'S FIRST MONTH IS LIVED
  // (2026-11-13). The first month the books ran, the households spent on the
  // pay they were drawn with and were placed with the firms, at the firms'
  // pay, at the month's end: the firms' opening books were calibrated on a
  // month's spending ($70.4M, seed 11) that the next month's pay ($66.4M) did
  // not repeat. They are placed first, the labour market settled
  // (`settleLabour`), and the month is lived on the pay they have.
  if (D && r.firmHc === undefined) {
    SETTLING = true;
    matchJobs(s, R, r, D, e, r.n);
    SETTLING = false;
    settleLabour(s, R, r, D, e);
    for (let i = 0; i < r.n; i++) openPermIncome(r.a!, i, e);
  }
  // ---- jobs: indexation and separations
  let lf = 0, un = 0;
  {
    const a = r.a!;
    // the month's separation rate at last month's tightness (SEP_ETA)
    const sep = r.theta !== undefined && r.thetaRef !== undefined && r.theta > 0 && r.thetaRef > 0 ? SEP_RATE * Math.pow(r.theta / r.thetaRef, -SEP_ETA) : SEP_RATE;
    const lose = (emp: Int32Array, un_: Uint16Array, i: number) => {
      const x = emp[i];
      if (x === EMP_NONE || x === EMP_RETIRED) return;
      if (x !== EMP_UNEMP && ((D && isPlaced(x) && !D.live.has(x)) || R.u() < sep)) { emp[i] = EMP_UNEMP; un_[i] = 0; r.flow.layoffs! += a.wt[i]; }
      lf += a.wt[i];
      if (emp[i] === EMP_UNEMP) un += a.wt[i];
    };
    for (let i = 0; i < n0; i++) {
      a.wage1[i] *= gInd && a.ind1[i] !== IND_NONE ? gInd[a.ind1[i]] : gW;
      a.wage2[i] *= gInd && a.ind2[i] !== IND_NONE ? gInd[a.ind2[i]] : gW;
      a.wage3[i] *= gInd && a.ind3[i] !== IND_NONE ? gInd[a.ind3[i]] : gW;
      a.yperm[i] *= gW;
      // a sitting mainland tenant renews to the going rent on its lease's anniversary (one-year leases), at what its pay carries
      if (a.ten[i] === TEN_MAINLAND && (s.month + a.id[i]) % 12 === 0) a.rent[i] = mainRentFor(r, a, i);
      if (a.ten[i] === TEN_OWN) a.hval[i] *= gH;
      lose(a.emp1, a.un1, i); lose(a.emp2, a.un2, i); lose(a.emp3, a.un3, i);
    }
  }
  // ---- finding work before the firm books open: the rate that holds the town's jobless share
  // (once they are open, the month's labour market runs last: matchJobs, below)
  // (room for the households the month forms — a grown child, a partner who
  // leaves — so the columns the loop below holds are not reallocated under it)
  ensureCap(r, r.n + 64 + (r.n >> 4));
  const a = r.a!;
  const n1 = n0;
  const gone = new Uint8Array(n1);
  if (!D) {
    const target = (e.unemployment ?? 0.05) * lf;
    const find = un > 0 ? Math.max(0, Math.min(1, (un - target) / un)) : 0;
    for (let i = 0; i < n0; i++) {
      if (a.emp1[i] === EMP_UNEMP) findWork(R, find, a.emp1, a.wage1, a.un1, i);
      if (a.emp2[i] === EMP_UNEMP) findWork(R, find, a.emp2, a.wage2, a.un2, i);
      if (a.emp3[i] === EMP_UNEMP) findWork(R, find, a.emp3, a.wage3, a.un3, i);
    }
  }

  const persons = (i: number) => a.adults[i] + a.kids[i];
  // against the mood the register opened in, as the town's exports read the
  // nation's gap against the opening's (economy.ts exportHeads, gap0): the
  // opening's spending is what the town's books were calibrated on
  const mood = e.nat?.dem?.cMood ?? 0;
  r.mood0 ??= mood;
  const moodX = Math.exp(mood - r.mood0);
  const enterLf = (i: number) => enterLabourForce(a, i, e);
  const H = homeMarket(e);
  const atStart = new Map<number, number>();
  for (let i = 0; i < n1; i++) if (a.ten[i] === TEN_RENT) atStart.set(a.blk[i], (atStart.get(a.blk[i]) ?? 0) + a.wt[i]);
  let letSum = 0, letN = 0;
  for (const b of B.list) { letSum += b.target * b.let; letN += b.target; }
  const letAvg = letN > 0 ? letSum / letN : r.mainRent;
  const qBy = new Map<number, number>();
  for (const b of B.list) if (b.q !== undefined) qBy.set(b.idx, b.q);
  CTX = { e, letAvg, q: qBy };
  tickMainland(r, e, s.month);
  const fmt = (x: number) => Math.round(x).toLocaleString("en-US");
  // the region's renter households across the water: where the island's movers come from and go back to
  const pool: number[] = [];
  for (let i = 0; i < n1; i++) if (!gone[i] && a.ten[i] === TEN_MAINLAND) pool.push(i);
  // the single adults' households, on the island and off it: who a single moves in with (`unite`)
  const singlesIsl: number[] = [], singlesReg: number[] = [];
  for (let i = 0; i < n1; i++) if (a.adults[i] === 1 && a.age[i] >= 18) (a.ten[i] === TEN_RENT ? singlesIsl : singlesReg).push(i);
  const cumOf = (l: number[]) => { const c = new Float64Array(l.length); let t = 0; l.forEach((j, k) => { t += a.wt[j]; c[k] = t; }); return c; };
  const cumIsl = cumOf(singlesIsl), cumReg = cumOf(singlesReg);
  // the young adults at home: who a young adult leaving home may leave with (`formFromChild`)
  const atHome: number[] = [];
  for (let i = 0; i < n1; i++) if (othersOf(a, i) > 0 && a.oAge[i] < 40) atHome.push(i);
  for (let i = 0; i < n1; i++) {
    if (gone[i]) continue;
    const w = a.wt[i];
    // housing
    const ten = a.ten[i];
    let housing = 0;
    if (ten === TEN_RENT || ten === TEN_MAINLAND) housing = a.rent[i];
    else if (ten === TEN_OWN) housing = a.mortPmt[i] + (TAX_INS / 12) * a.hval[i];
    // its lease's free weeks, from the first month billed (step 6): the rent it is let off goes on its landlord's books (writeRolls)
    if (ten === TEN_RENT && a.free[i] > 0) {
      const off = housing * Math.min(1, a.free[i]);
      housing -= off;
      a.free[i] = Math.max(0, a.free[i] - 1);
      if (a.blk[i] >= 0) FREED.set(a.blk[i], (FREED.get(a.blk[i]) ?? 0) + w * off);
    }
    // income: pay less tax, and what Washington pays a household of its means (SNAP, the EITC)
    const gross = grossOf(a, i);
    const xfer = fedTransfers(a, i, e, gross, housing);
    const net = gross * (1 - taxRate(gross * 12, e)) + xfer;
    r.flow.transfers! += w * xfer;
    a.yperm[i] += PERM_ROLL * (net - a.yperm[i]);
    // the card: interest accrues at its floating rate, the minimum is due
    a.debtRate[i] = short + CARD_SPREAD[a.credit[i]];
    if (a.debt[i] > 0) a.debt[i] *= 1 + a.debtRate[i] / 12;
    const minPay = a.debt[i] > 25 ? a.debt[i] * (a.debtRate[i] / 12 + MIN_PRINCIPAL) : a.debt[i];
    // spending on the buffer-stock rule
    // ...and a renter that plans to buy saves for the down payment too (DOWN_SAVE)
    // ...and a doubled-up household in work saves for a place of its own: the
    // move-in costs (MOVE_IN_SAVE) on top of its buffer. It spent the rent it
    // was not paying and almost never held the deposit it needs to leave —
    // measured, 66-124 of ~3,700 doubled-up households at year 5.
    const target = bufferOf(a, i) * a.yperm[i] + (plansToBuy(r, a, i, H) ? (DOWN_SAVE + CLOSING) * H.starter : 0)
      + (a.ten[i] === TEN_DOUBLED && lendPay(a, i) > 0 ? MOVE_IN_SAVE * Math.max(1, mainRentFor(r, a, i)) : 0);
    // ...BUT THE RENT IS PAID FIRST (2026-10-28, step 2). A household short
    // of money cuts what it buys before it misses the rent or the mortgage —
    // down to the subsistence floor, drawing on its savings and its card —
    // and falls behind only when even that is not enough (Gerardi, Herkenhoff,
    // Ohanian & Willen 2018: households facing a shortfall cut consumption
    // first; most who default have no liquid assets left). The subsistence
    // floor holds while there is money for it after the rent; under it, a
    // household lives on what is left (and on what the register does not yet
    // carry: SNAP, the food bank, family) and falls behind only when the rent
    // itself cannot be met.
    const room0 = Math.max(0, CARD_LIMIT[a.credit[i]] * 12 * Math.max(0, a.yperm[i]) - Math.max(0, a.debt[i] - minPay));
    const can = a.sav[i] + net - minPay - housing + room0;
    const sub = subsistence(e, persons(i));
    // ...AT THE NATION'S MOOD (2026-10-30): what households everywhere spend
    // of their income moves with confidence, the real rate, a panic and a
    // national swan (market.ts spendNation, `cMood`), and the town's
    // households are the nation's. On what is left after the rent and the
    // card, which are owed whatever the mood. Before this the town's spending
    // followed only its own pay, so the national cycle reached the town
    // through its exports alone.
    const free = a.yperm[i] - housing - minPay;
    const want = Math.max(sub, free + Math.max(0, free) * (moodX - 1) + KAPPA * (a.sav[i] - target));
    const spend = can < 0 ? sub : Math.min(want, can);
    let cash = a.sav[i] + net - spend - minPay - housing;
    a.debt[i] = Math.max(0, a.debt[i] - minPay);
    if (cash < 0) {
      const room = Math.max(0, CARD_LIMIT[a.credit[i]] * 12 * Math.max(0, a.yperm[i]) - a.debt[i]);
      const b = Math.min(-cash, room);
      a.debt[i] += b; cash += b;
    }
    // WHAT IS OWED, IN DOLLARS (stage 2): the part of the rent or the payment
    // that could not be met is owed, and is paid back first out of what is
    // left over a month's subsistence.
    let unpaid = 0;
    if (cash < -1) { unpaid = housing > 0 ? Math.min(housing, -cash) : 0; cash = 0; }
    else if (a.owed[i] > 0) { const p = Math.min(a.owed[i], Math.max(0, cash - sub)); a.owed[i] -= p; cash -= p; if (a.owed[i] < 1) a.owed[i] = 0; }
    else if (cash > 1.5 * target && a.debt[i] > 0) { const p = Math.min(a.debt[i], cash - target); a.debt[i] -= p; cash -= p; }
    a.owed[i] += unpaid;
    a.sav[i] = cash;
    r.flow.spend += w * spend; r.flow.income += w * net;
    bookSpend(r, a, i, spend, med);
    // the mortgage amortises on a month paid
    if (ten === TEN_OWN && a.mort[i] > 0 && !(unpaid > 0)) {
      const princ = a.mortPmt[i] - (a.mort[i] * a.mortRate[i]) / 12;
      a.mort[i] = Math.max(0, a.mort[i] - Math.max(0, princ));
      if (a.mort[i] <= 1) { a.mort[i] = 0; a.mortPmt[i] = 0; }
    }
    // arrears (months with something owed) and the credit record
    if (a.owed[i] > 0) { if (a.arrears[i] < 255) a.arrears[i]++; } else a.arrears[i] = 0;
    if (unpaid > 0) {
      if (a.arrears[i] === 2 && a.credit[i] < 3) a.credit[i]++;
      a.clean[i] = 0;
    } else if (!(a.owed[i] > 0)) {
      if (a.clean[i] < 255) a.clean[i]++;
      if (a.clean[i] >= 36 && a.credit[i] > 0) { a.credit[i]--; a.clean[i] = 0; }
    }
    if ((ten === TEN_RENT || ten === TEN_MAINLAND) && a.arrears[i] >= EVICT_M && a.owed[i] >= EVICT_OWED * a.rent[i]) {
      r.flow.evictions += w;
      if (ten === TEN_RENT) r.flow.evictIsland = (r.flow.evictIsland ?? 0) + w;
      if (!(isWorking(a.emp1[i]) || isWorking(a.emp2[i]) || isWorking(a.emp3[i]))) r.flow.evictJobless = (r.flow.evictJobless ?? 0) + w;
      const owed = a.owed[i], months = a.arrears[i];
      // the landlord writes the arrears off: most eviction judgments are never collected (Desmond 2016)
      a.owed[i] = 0; a.arrears[i] = 0;
      if (ten === TEN_RENT) {
        r.flow.movedOut += w;
        noteOut(r, i, "evict", () => ({ n: { owed, months }, t: `A household was evicted · $${fmt(owed)} owed after ${months} months behind` }));
      }
      // AN EVICTED HOUSEHOLD THAT STILL HAS AN INCOME RENTS AGAIN, CHEAPER
      // (step 2): most evicted families move to worse and cheaper housing in
      // the same region; doubling up is what the ones with nothing coming in
      // do (Desmond 2016, Milwaukee Area Renters Study) — here, a flat across
      // the water at the rent its pay can carry at the median burden (30%,
      // HH_RENT_SHARE0).
      // (pay a landlord verifies: work or a pension — `readyToRent`)
      const pay = lendPay(a, i);
      if (gross > 0 && pay > 0) {
        if (ten === TEN_RENT) { r.flow.movedOut -= w; toMainland(R, r, i, pool, gone, false); continue; }
        a.rent[i] = Math.min(a.rent[i], (HH_RENT_SHARE0 * pay) / 12);
      } else { a.ten[i] = TEN_DOUBLED; a.rent[i] = 0; a.blk[i] = -1; }
    } else if (ten === TEN_OWN && a.arrears[i] >= FORECLOSE_M && a.owed[i] >= FORECLOSE_OWED * Math.max(1, housing)) {
      r.flow.foreclosures += w;
      // ...and the lender sells the house it took back (REO: ATTOM puts most
      // bank-owned homes back on the market within months) [S~]. It vanished
      // with the household's tenure: measured, seed 12007, 200-450 owner
      // households a year by year three, their houses housing nobody.
      r.resale = (r.resale ?? 0) + w;
      a.owed[i] = 0; a.arrears[i] = 0; a.ten[i] = TEN_DOUBLED; a.mort[i] = 0; a.mortPmt[i] = 0; a.hval[i] = 0;
    } else if (readyToRent(r, a, i)) {
      // a doubled-up household with work and a deposit takes its own flat
      // across the water — if one is free; if not it is still at the doors,
      // a guest card every month it looks (the demand a full market hides)
      if (mainHasRoom(r, a, i)) { a.ten[i] = TEN_MAINLAND; a.rent[i] = signMainland(r, a, i); a.disp[i] = 0; }
    }
    // a year older on its month — and past fifty, at its age's rate, retired (LF_AGE)
    if ((m + a.id[i]) % 12 === 0 && a.age[i] < 110) {
      a.age[i]++;
      if (a.kids[i] > 0) { a.kOld[i]++; a.kYoung[i]++; }
      if (othersOf(a, i) > 0 && a.oAge[i] < 110) {
        a.oAge[i]++;
        // a young adult at home still out of the labour force joins it at the hazard its age's participation rises by (YOUNG_LF)
        const o = a.oAge[i];
        if (a.emp3[i] === EMP_NONE && o > ADULT_AT && o < 35) {
          const p0 = youngLf(o - 1), p1 = youngLf(o);
          if (p1 > p0 && R.u() < (p1 - p0) / (1 - p0)) enterLf(i);
        }
      }
      if (a.age[i] > LF_AGE[0][0]) {
        const h = 1 - lfAge(a.age[i]) / lfAge(a.age[i] - 1);
        if (R.u() < h) retire(a.emp1, a.wage1, i);
        if (R.u() < h) retire(a.emp2, a.wage2, i);
      }
    }
    // LIFE (stage 4): a birth at the mother's age's rate (ASFR)
    if (a.kids[i] < 8 && R.u() < birthM(a, i)) {
      if (a.kids[i] === 0) a.kOld[i] = 0;
      a.kids[i]++; a.kYoung[i] = 0;
      r.flow.births! += w;
    }
    // a child comes of age at eighteen: an adult at home, looking for work at the rate for everyone over 16
    if (a.kids[i] > 0 && a.kOld[i] >= ADULT_AT) {
      const k0 = a.kids[i];
      a.kids[i]--;
      if (a.kids[i] === 0) { a.kOld[i] = 0; a.kYoung[i] = 0; }
      else a.kOld[i] = a.kids[i] === 1 ? a.kYoung[i] : Math.round(a.kOld[i] - (a.kOld[i] - a.kYoung[i]) / (k0 - 1));
      if (othersOf(a, i) === 0) a.oAge[i] = ADULT_AT;
      if (a.adults[i] < 250) a.adults[i]++;
      if (a.emp3[i] === EMP_NONE && R.u() < youngLf(ADULT_AT)) enterLf(i);
    }
    // a young adult at home (or an older one with work) leaves — to a partner, to roommates, or alone — if it can (FORM_M, formFromChild)
    // (each of them at the rate: the eldest, with the household's earner slot for its adults, goes first)
    if (othersOf(a, i) > 0 && (a.oAge[i] < 35 || isWorking(a.emp3[i])) && R.u() < Math.min(1, othersOf(a, i) * FORM_M)) {
      formFromChild(R, r, i, e, pool, singlesReg, atHome, gone);
    }
    // a single adult moves in with a partner; a couple parts (UNION_YR, SPLIT_YR)
    {
      const band = ageBand(a.age[i]);
      if (a.partner[i] === 0 && a.age[i] >= 18) {
        // each union is two singles: each starts one at half the rate and is chosen by another at about the other half
        if (R.u() < UNION_YR[band] / 24) unite(R, r, i, a.ten[i] === TEN_RENT ? singlesIsl : singlesReg, a.ten[i] === TEN_RENT ? cumIsl : cumReg, gone);
      } else if (a.partner[i] === 1 && R.u() < SPLIT_YR[band] / 12) {
        part(R, r, i, e, pool, gone);
      }
    }
    // DEATHS (LIFE_Q): each adult and child at its age's rate. The household
    // ends with its last adult; a partner who survives heads it and keeps the
    // larger pension (Social Security pays a widow or widower the larger of
    // the two benefits, SSA) [S]; else the eldest other adult heads it.
    {
      const age = a.age[i], qA = deathM(age), others = othersOf(a, i);
      if (a.kids[i] > 0) {
        const qK = a.kids[i] * deathM((a.kOld[i] + a.kYoung[i]) / 2) + (a.kYoung[i] === 0 ? deathM(0) : 0);
        if (R.u() < qK) {
          a.kids[i]--; r.flow.deaths! += w;
          if (a.kids[i] <= 1) a.kYoung[i] = a.kOld[i];
          if (a.kids[i] === 0) { a.kOld[i] = 0; a.kYoung[i] = 0; }
        }
      }
      if (others > 0 && R.u() < others * deathM(a.oAge[i])) {
        a.adults[i]--; r.flow.deaths! += w;
        if (others === 1) { a.emp3[i] = EMP_NONE; a.wage3[i] = 0; a.un3[i] = 0; a.ind3[i] = IND_NONE; a.oAge[i] = 0; }
      }
      const headDies = R.u() < qA, partnerDies = a.partner[i] === 1 && R.u() < qA;
      if (headDies || partnerDies) {
        r.flow.deaths! += w * ((headDies ? 1 : 0) + (partnerDies ? 1 : 0));
        const pen = Math.max(a.emp1[i] === EMP_RETIRED ? a.wage1[i] : 0, a.emp2[i] === EMP_RETIRED ? a.wage2[i] : 0);
        const survivor = (headDies && a.partner[i] === 1 && !partnerDies) || (!headDies && partnerDies);
        if (survivor) {
          // the couple is one: the survivor heads it
          if (headDies) { a.emp1[i] = a.emp2[i]; a.wage1[i] = a.wage2[i]; a.un1[i] = a.un2[i]; a.ind1[i] = a.ind2[i]; }
          a.emp2[i] = EMP_NONE; a.wage2[i] = 0; a.un2[i] = 0; a.ind2[i] = IND_NONE;
          a.adults[i]--; a.partner[i] = 0;
          if (pen > 0 && (a.emp1[i] === EMP_RETIRED || a.emp1[i] === EMP_NONE)) {
            const own = a.emp1[i] === EMP_RETIRED ? a.wage1[i] : 0;
            a.emp1[i] = EMP_RETIRED; a.wage1[i] = Math.max(pen, own);
          }
        } else if (othersOf(a, i) > 0) {
          // nobody of the couple left: the eldest other adult heads it, with the children
          a.adults[i] -= 1 + a.partner[i]; a.partner[i] = 0;
          a.emp1[i] = a.emp3[i]; a.wage1[i] = a.wage3[i]; a.un1[i] = a.un3[i]; a.ind1[i] = a.ind3[i];
          a.emp2[i] = EMP_NONE; a.wage2[i] = 0; a.un2[i] = 0; a.ind2[i] = IND_NONE;
          a.emp3[i] = EMP_NONE; a.wage3[i] = 0; a.un3[i] = 0; a.ind3[i] = IND_NONE;
          a.age[i] = Math.max(18, a.oAge[i]);
          a.oAge[i] = othersOf(a, i) > 0 ? Math.max(18, a.oAge[i] - SIB_GAP) : 0;
          if (a.emp1[i] === EMP_NONE && a.age[i] < 65) { a.emp1[i] = EMP_UNEMP; a.un1[i] = UI_MONTHS + 1; a.wage1[i] = 0.64 * medianIncome(e); }
        } else {
          if (a.ten[i] === TEN_RENT) {
            r.flow.movedOut += w;
            noteOut(r, i, "ended", () => ({ n: { age }, t: `A household ended · its last member died at ${age}` }));
          }
          // an owner's estate sells the house
          if (a.ten[i] === TEN_OWN) r.resale = (r.resale ?? 0) + w;
          gone[i] = 1;
        }
      }
    }
  }

  // ---- who owns and who rents (stage 2), then the island's blocks: leases
  // ending in a decision, then each block to the flats its roll has let —
  // its movers in from across the water and out to it (`moveIn`, `toMainland`)
  if (D) tickTenure(R, r, e, gone, H, m);
  // the renters across the water who want an island flat at the going rent: who a flat let goes to first
  const want: number[] = [];
  for (const i of pool) {
    if (gone[i] || a.ten[i] !== TEN_MAINLAND) continue;
    ensureTaste(R, a, i);
    if (r.locMu !== undefined && wantsIsland(r, a, i, e, letAvg, -MOVE_LOG)) want.push(i);
  }
  // A BLOCK OF THE PLAYER'S THAT ITS OWNER EMPTIED (a buyout of the leases,
  // a roll cut at a foreclosure) or that holds more households than it has
  // flats: those over it leave, drawn from its households, before anyone's
  // lease is read this month (2026-12-11).
  {
    const over = B.list.filter((b) => b.mine && b.cut !== undefined);
    if (over.length) {
      const members = new Map<number, number[]>();
      for (const b of over) members.set(b.idx, []);
      for (let i = 0; i < n1; i++) if (a.ten[i] === TEN_RENT && !gone[i]) members.get(a.blk[i])?.push(i);
      for (const b of over) {
        const l = members.get(b.idx)!;
        let occW = 0;
        for (const i of l) occW += a.wt[i];
        while (occW > b.cut! + 1e-6 && l.length) {
          const k = Math.floor(R.u() * l.length);
          const i = l[k]; l[k] = l[l.length - 1]; l.pop();
          noteOut(r, i, "other", () => ({ n: {}, t: "A household gave up its flat to the landlord" }));
          occW -= a.wt[i];
          toMainland(R, r, i, pool, gone, true);
        }
      }
    }
  }
  // WHAT THE STREET OFFERS A SITTING TENANT AS IT ANSWERS ITS RENEWAL (step
  // 4): the flats empty at the month's start in the blocks letting them,
  // each block drawing tours as the seekers' shortlists do (`listW`), valued
  // by the household as it values any flat (`flatValue`, `reserveOf`).
  const GEO = jobGeo(s, parcels, r, a, e, B.list, byHH);
  const V0 = flatValueCtx(r, a, e, B.list, byHH, GEO);
  const street0: { b: Block; room: number; free: number }[] = [];
  if (byHH) for (const b of B.list) {
    if (!(b.street || b.mine) || b.limU === 0) continue;
    const room = Math.floor(b.capU ?? 0) - (atStart.get(b.idx) ?? 0);
    if (room > 0) street0.push({ b, room, free: room / r.wIsland });
  }
  const listW0 = (x: { b: Block; free: number }) => (x.b.w ?? 1) * Math.max(0, x.free);
  const inBlock = new Map<number, number[]>();
  // island households moving for family or other reasons, looking for their next island flat this month
  const residMovers: number[] = [];
  for (let i = 0; i < n1; i++) {
    if (a.ten[i] !== TEN_RENT || gone[i]) continue;
    const w = a.wt[i];
    const b = B.byIdx.get(a.blk[i]);
    if (!b) { noteOut(r, i, "other", () => ({ n: {}, t: "A household moved out of a block being emptied" })); toMainland(R, r, i, pool, gone); continue; }
    ensureTaste(R, a, i);
    // ITS ANSWER, GIVEN NOTICE_M BEFORE ITS LEASE ENDS (2026-12-14,
    // FLATS_SEARCH_PLAN.md step 3). A renter is offered its renewal and
    // answers it — signs, or gives notice — weeks before the lease ends, and
    // the landlord lists a flat on notice before it falls empty. The answer
    // was taken in the month the lease ended, so a landlord's flats "coming
    // free" were the town's average share of its lease ends (`leaseMoveRate`,
    // a six-month mean of last year's), not the notices it had: a dear town's
    // move-outs reached the landlords only as empty flats. The same choice
    // (buy, the mainland at the offer, another reason to move), taken then;
    // the renewal it signs starts when the lease ends. [D: NOTICE_M, sourced.]
    if (a.leaseEnd[i] <= m + NOTICE_M && a.renew[i] === 0) {
      const offer = renewalOffer(b);
      const c = D && r.ownMu !== undefined ? buyCheck(a, i, H, buyRent(r, a, i, offer)) : null;
      // (family and other reasons it moves for, which the register does not make: RESID_MOVE)
      let goes = (c !== null && r.ownMu! + OWN_SIGMA * ownTaste(R, a, i) >= c) || R.u() < RESID_MOVE;
      if (!goes) {
        // RENEWAL AGAINST THE STREET (2026-12-14, FLATS_SEARCH_PLAN step 4).
        // It weighed its renewal only against the mainland, and then a coin
        // (RESID_MOVE, then 0.51 x 0.45: 85% of the island's moves) sent a
        // share of the rest away at random, the housing reasons with the
        // family ones. Now it
        // weighs three things. Its own flat at the offer: what the flat is
        // worth to it, its kept taste for the place, and the move it saves.
        // The island's other flats: the value of its notice weeks' looks
        // (`reserveOf`). And the mainland, which is the floor of that search,
        // worth 0. It goes when looking is worth more than staying. Nothing
        // is drawn; who moves is who would gain by it, net of its own
        // move's cost (`moveLogOf`).
        const budget = budgetOf(r, a, i, e, 0);
        if (byHH && (b.street || b.mine) && budget !== undefined && budget > 0) {
          const hv = householdView(r, a, i, e, V0, 0);
          const stay = flatValue(hv, b, V0) + Math.log(Math.max(1, b.let) / Math.max(1, offer)) + hv.sig * keptTaste(a, i) + moveLogOf(a, i, offer, e);
          const look = reserveOf(hv, street0, listW0, a.wt[i], V0, NOTICE_M + 1)[NOTICE_M];
          goes = look > stay;
        } else goes = !wantsIsland(r, a, i, e, offer, MOVE_LOG, b.q);
      }
      a.renew[i] = goes ? -1 : offer;
    }
    if (a.leaseEnd[i] <= m && a.renew[i] > 0) {
      // it signed its renewal at notice: the new lease starts
      r.flow.leaseEnds! += w;
      a.rent[i] = a.renew[i];
      a.renew[i] = 0;
      // the renewal runs from the day the old lease ended, not from the month
      // its end was seen: the opening's leases that ended at month 0 (a month
      // the register does not run) were renewed at month 1 to month 13 with
      // that month's own, and every year after, 15% of the island's leases
      // ended in one month and none in the month before it (seed 1)
      a.leaseEnd[i] += LEASE_M;
      if (byHH && (b.street || b.mine)) recordDeal(e, "multifamily", m, (b.rel ?? 1) * a.rent[i] / Math.max(1, b.let), b.unitSf * w, true);
    } else if (a.leaseEnd[i] <= m) {
      // IT GAVE NOTICE, AND GOES (stage 2): it buys, takes the mainland at the renewal rent, or moves for another reason
      r.flow.leaseEnds! += w;
      a.renew[i] = 0;
      // A RENEWAL IS PRICED AGAINST WHAT TURNOVER COSTS (2026-11-03). Lose
      // this tenant and the flat takes a month to make ready and then stands
      // empty for as long as the landlord's own cards say a flat waits for a
      // signer at its ask (`fm`, priceFlats) — rent the landlord forgoes. So
      // it offers the sitting tenant the new-lease ask less that cost spread
      // over the lease (revenue-management renewal pricing weighs exactly
      // this: the cost of a move-out against the increase), and rarely cuts a
      // sitting tenant's rent by more than a few per cent. Until this a
      // renewal followed the new-lease ask at 0.97: in a rising market every
      // sitting tenant got the newcomers' raise and moved out (measured:
      // flats vacancy +2.1-2.8pp after a +30% arrivals wave, +0.4-0.7pp with
      // renewals held), so vacancy rose BECAUSE rents rose.
      const renew = renewalOffer(b);
      const c = D && r.ownMu !== undefined ? buyCheck(a, i, H, buyRent(r, a, i, renew)) : null;
      if (c !== null && r.ownMu! + OWN_SIGMA * ownTaste(R, a, i) >= c) {
        const j = ownerLike(R, r, i, gone);
        noteOut(r, i, "buy", () => ({ n: { price: H.starter, rate: H.rate }, t: `A household bought a home · starter homes from $${fmt(H.starter)} at ${(100 * H.rate).toFixed(1)}%` }));
        r.flow.movedOut += w; r.flow.bought! += w; r.flow.leaseMoves! += w;
        if (j >= 0) {
          (r.buyers ??= []).push({ m, inc: lendPay(a, i), w });
          a.wt[j] += w; gone[i] = 1;
          r.resale = Math.max(0, (r.resale ?? 0) - w);
        } else buyHome(r, a, i, H, m);   // no owner like it to join: it buys as itself
        continue;
      }
      if (!wantsIsland(r, a, i, e, renew, MOVE_LOG, b.q)) {
        const up = renew / Math.max(1, a.rent[i]) - 1, sav = commuteSaving(a, i, e), pay = payOf(a, i);
        const priced = !(pay > 0) || (12 * renew) / pay > SCREEN;
        const reason: MoveReason = priced ? "afford" : sav < 0 && up < 0.03 ? "job" : "rent";
        noteOut(r, i, reason, (): Omit<OutNote, "i" | "reason"> => reason === "job"
          ? { n: { commute: -sav }, t: `A household moved closer to work across the water · the crossing cost it $${fmt(-sav)} a month` }
          : reason === "afford"
            ? { n: { rent: renew, pay }, t: `A household could no longer carry the rent · $${fmt(renew)} a month on $${fmt(pay)} a year` }
            : { n: { rentUp: up, rent: renew }, t: `A household left at renewal · rent ${up >= 0 ? "up" : "down"} ${Math.abs(100 * up).toFixed(0)}% to $${fmt(renew)} a month, dearer than across the water` });
        r.flow.leaseMoves! += w;
        toMainland(R, r, i, pool, gone, false);
        continue;
      }
      {
        noteOut(r, i, "other", () => ({ n: {}, t: "A household moved, for a flat it liked better or for family reasons" }));
        r.flow.leaseMoves! += w;
        // ...AND LOOKS FOR ITS NEXT FLAT ON THE ISLAND FIRST (2026-11-29).
        // Such a mover still wants an island flat (RESID_MOVE: most of these
        // are moves from one island flat to another), but it was sent across
        // the water at once — to a household like it there, or, with no home
        // free there, doubled up — and came back only when it next looked,
        // a year on. Measured, seed 12007: ~55 island households a month
        // went from their flat to doubled up in the first two years (the
        // doubled-up 0 -> 1,400 by month 24), the island's flats went 3.8%
        // -> 14.2% empty in eleven months, and their let rents fell 25%.
        // It leaves its flat (made ready, so not on offer this month) and
        // tours the island's listings with this month's movers (below); it
        // crosses the water only if nothing there is for it.
        r.flow.movedOut += w;
        residMovers.push(i);
        continue;
      }
    }
    const l = inBlock.get(b.idx);
    if (l) l.push(i); else inBlock.set(b.idx, [i]);
  }
  // THE STREET'S EMPTY FLATS, AND THE HOUSEHOLDS LOOKING FOR ONE (stage 2).
  // A block that shrank (rebuilt smaller) gives notice to the households it
  // can no longer hold; then each household across the water that wants an
  // island flat looks, as a mover with a broker does, at a shortlist of the
  // blocks with flats empty since before this month (a freed flat is made
  // ready first) — drawn by how well each draws movers (its score, how long
  // it has stood empty, its owner's care: streetRolls) — and takes the first
  // it would pay for, up to each block's letting pace. A flat nobody chooses
  // stands empty, and its rent answers.
  const rooms: { b: Block; room: number; free: number; empty: number }[] = [];
  for (const b of B.list) {
    if (!(byHH && (b.street || b.mine))) continue;
    const l = inBlock.get(b.idx) ?? [];
    // ITS FLATS ARE COUNTED IN HOUSEHOLDS, NOT RECORDS (2026-12-01). A block's
    // capacity was its flats over the record weight, floored: on a weight-2
    // island a block of an odd number of flats could hold one flat fewer than
    // it has, for ever (measured, seed 12007 metro: 447 of 8,471 flats, 5.3%).
    // Its households are what its records weigh; the odd flat is let to a
    // record of one household (`letTo`'s weight). On a weight-1 island this is
    // the count it was.
    const cap = Math.floor(b.capU ?? 0);
    let occW = 0;
    for (const i of l) occW += a.wt[i];
    let extra = occW - cap;
    while (extra > 0) {
      const k = Math.floor(R.u() * l.length);
      const i = l[k]; l[k] = l[l.length - 1]; l.pop();
      noteOut(r, i, "other", () => ({ n: {}, t: "A household moved out of a block being rebuilt" }));
      extra -= a.wt[i]; occW -= a.wt[i];
      toMainland(R, r, i, pool, gone, true);
    }
    // WHAT A BLOCK CAN SIGN THIS MONTH IS ITS FLATS READY TO SHOW (2026-12-11):
    // every flat empty since before the month (one freed this month is made
    // ready first, MAKE_READY_M). It was also held to a leasing office's
    // pace — 8% of the block or two flats a month, whichever was more
    // (streetRolls MF_LEASEUP) — and that pace was the Census's measured
    // ABSORPTION (86% of new apartments let within a year) used as a
    // ceiling: an outcome of demand written in as a limit on it. It bound
    // every month of a lease-up while leads were waiting (measured on a
    // ten-flat block of the player's: two signed a month for five months
    // with more at the door), so a block's lease-up was its size, not who
    // came. The leads are the limit now: households tour on their own
    // clocks (once a year across the water, `seekers`), each signs only a
    // flat it wants at the ask, and a block delivered into a soft market
    // waits for them. "Stop letting" (`leasingHold`, limU 0) signs nobody.
    const room = b.limU === 0 ? 0 : Math.max(0, Math.min(cap - (atStart.get(b.idx) ?? 0), cap - occW));
    // `room` is what the block can sign this month (its flats ready to show); `free` is its exposure, which is what its landlord prices against:
    // every flat standing empty and the ones expected on notice (NOTICE_M).
    //
    // A FULL BLOCK STILL HAS A DOOR (2026-11-07). Only blocks with a flat
    // empty took guest cards, so a town let to the last flat had no door
    // anywhere: no cards, no new lettings to comp against, and every ask held
    // still in a shortage — measured after a fifth of the flats burned, 0.0%
    // vacancy for two years and asks −3 to −5% against the control (#641's
    // battery). A block whose flats are all let lists those coming free and
    // reads the cards of the movers who tour them.
    let soon = 0;
    // (the notices it holds: households that answered their renewal by going, step 3)
    for (const i of l) if (a.renew[i] < 0 && a.leaseEnd[i] > m && a.leaseEnd[i] <= m + NOTICE_M) soon += a.wt[i] / r.wIsland;
    // (the exposure in records, as the cards are: one a look)
    const free = Math.max(room, cap - occW) / r.wIsland + soon;
    if (room > 0 || free > 0) rooms.push({ b, room, free, empty: cap - occW });
  }
  // WHO IS LOOKING THIS MONTH, AND WHAT EACH LANDLORD SEES AT ITS DOOR
  // (2026-10-30). This was every household across the water that wanted an
  // island flat at the street's average rent, every month: the stock of
  // interest shopping twelve times a year, and nobody who would pay a little
  // less than the average ever at a door, so no landlord could learn that its
  // rent was too high. A renter shops when its lease ends: each household
  // across the water looks once a year (a twelfth of each record's weight a
  // month, phased by its id so no draw is spent on it), whatever it thinks of
  // the island's rents. It tours a shortlist of the blocks listing flats,
  // drawn by their draw on movers; at each it fills in the guest card — the
  // most it would pay (`budgetOf`) — and takes the first it can pay for.
  // Each block keeps its cards (writeRolls → streetRolls.ts `priceFlats`):
  // its landlord prices next month on them. A listing that lets out keeps
  // taking cards this month (the leads still come; it has nothing left to
  // show them), so a block that fills fast knows it was cheap.
  DOORS = null;
  // the households that came last month look once, this month (below), with a flat to look at or not
  const fresh = new Set(r.fresh ?? []);
  delete r.fresh;
  let unmet = 0;
  if (!rooms.length && byHH) for (const c of want) unmet += Math.floor(r.a!.wt[c] / r.wIsland) * r.wIsland;
  if (rooms.length) {
    // A RENTER TOURS LISTINGS, NOT BUILDINGS (2026-12-12). Each block's draw
    // on movers (`w`: its score, how long it has stood empty, its owner's
    // care) is a draw per flat it lists, so a block is on a shortlist in
    // proportion to the flats it shows (`free`: those empty and those coming
    // free on notice) — a hundred empty flats in one block are a hundred
    // listings, one flat in a walk-up is one. It was drawn per block: a block
    // with a hundred flats to let was toured as often as a walk-up with one,
    // so the walk-ups' doors saw many leads a flat and the big blocks few, and
    // the rent a flat let at hung on the size of its building — the street's
    // landlords pricing on their own cards asked 1.1x the market in blocks of
    // under 30 flats and 0.66-0.82x in blocks of a hundred or more (seeds 0-1,
    // month 36), while the market rent the engine reads for a block has no
    // term for its size. [D: the listing count is the block's own; no constant.]
    const listW = (x: (typeof rooms)[number]) => (x.b.w ?? 1) * Math.max(0, x.free);
    const pickFrom = (list: typeof rooms, w: number) => { let u = R.u() * w; for (const x of list) { u -= listW(x); if (u <= 0) return x; } return list[list.length - 1]; };
    const doors = (DOORS = new Map<number, { x: number[]; u: number; h: number[]; a: number }>());
    for (const x of rooms) doors.set(x.b.idx, { x: [], u: x.free, h: [], a: Math.log(Math.max(1e-6, x.b.rel ?? 1)) });
    const seekers: { c: number; n: number }[] = [];
    const ready: number[] = [];
    for (let i = 0; i < r.n; i++) if (!(i < gone.length && gone[i]) && readyToRent(r, a, i)) ready.push(i);
    // WHO LOOKS THIS MONTH (2026-12-14, FLATS_SEARCH_PLAN step 3). A renter
    // across the water looks when its lease there comes up, once a year (its
    // anniversary, phased by its id). A household with no lease to wait out
    // looks at once: one that came to the region last month, in its first
    // month (it took a home across the water on arrival; it was shopping the
    // whole region), and a doubled-up household ready for its own place,
    // every month until it has one. Both waited for an anniversary: a
    // newcomer up to a year, and of the doubled-up only a twelfth looked a
    // month. [D: no constant.]
    for (const c of pool.concat(ready)) {
      // A DOUBLED-UP HOUSEHOLD READY FOR ITS OWN PLACE LOOKS HERE TOO
      // (2026-11-12): with work and a deposit it hunts the whole region, the
      // island's flats as well as the mainland's (the exit at the year's end
      // below). It could only take a mainland flat, and only when one was
      // free: measured on seed 31337, doubled-up households rose 3,700 ->
      // 9,500 over thirty years while the island's flats stood 10% empty,
      // and no island landlord ever saw that demand at its door.
      if (gone[c] || !(a.ten[c] === TEN_MAINLAND || readyToRent(r, a, c))) continue;
      const W = a.wt[c] / r.wIsland, ph = a.id[c] % 12;
      const n = a.ten[c] === TEN_DOUBLED || fresh.has(a.id[c]) ? Math.max(1, Math.floor(W))
        : Math.floor(((m + ph + 1) * W) / 12) - Math.floor(((m + ph) * W) / 12);
      if (n > 0) seekers.push({ c, n });
    }
    // ...and the island's own households moving for family or other reasons
    // (RESID_MOVE, above), each once, with the month's movers
    for (const c of residMovers) seekers.push({ c, n: 1 });
    for (let j = seekers.length - 1; j > 0; j--) { const q = Math.floor(R.u() * (j + 1)); const t = seekers[j]; seekers[j] = seekers[q]; seekers[q] = t; }
    // THE RENTER'S CHOICE (2026-12-14, FLATS_SEARCH_PLAN.md step 2). Every
    // renter used to rank the flats it toured the same way, by rent over the
    // block's market rent, and would never pay more over the going rate than
    // a month's rent (`searchCap`, 2026-12-12). So one block's demand was a
    // step: measured (tools/flats-ask.mjs, seeds 0-1, 36 months), a block of
    // the player's at +15% over its market had 16-33 households tour it every
    // month and not one would pay; at the market it filled on the first
    // tours; and renters of every income lived in the same buildings at
    // nearly the same rent (the top income fifth 8-10x the bottom's pay, 1.2x
    // its rent). Now each household values each flat for itself
    // (`flatValue`): what the flat is worth to it against what is asked, its
    // own taste for the place, and a search with a deadline (`reserveOf`).
    // Nothing caps what a household may pay but its means (the landlord's
    // income screen, SCREEN).
    const V = flatValueCtx(r, a, e, B.list, byHH, GEO);
    for (const { c, n } of seekers) {
      // an island household moving anyway pays the move wherever it goes, so
      // the island is not weighed against the mainland less the move
      const within = a.ten[c] === TEN_RENT;
      const budget = budgetOf(r, a, c, e, within ? 0 : MOVE_LOG);
      const need = within ? a.wt[c] : 1;
      const hv = budget !== undefined && budget > 0 ? householdView(r, a, c, e, V, within ? 0 : MOVE_LOG) : undefined;
      // A RENTER TOURS WHAT IT CAN CARRY (2026-12-15, with the lease-risk
      // session). Real renters filter a search by price before they tour.
      // Every household toured by listing weight whatever its income, so the
      // ones that could not pass a prime block's income screen still stood at
      // its door and wrote cards capped at their means, and the block priced
      // on them as its demand: measured (tools/mdga/flat-bands.mjs, seeds 7919
      // and 12007, 20 years, on main's search) the prime band's rent swing fell
      // to 0.46-0.67 of its premium, and buyers priced prime flats for rents
      // growing slower than the class. Its shortlist, the flats ready now it
      // falls back on, and the value of looking on (`reserveOf`) are now drawn
      // from the listings whose face passes the landlord's screen for it
      // (SCREEN, a fact about the trade); with none, it tours nothing and
      // writes no card. [D: no constant.]
      const tour = hv ? rooms.filter((x) => faceOf(x.b) <= hv.screen) : rooms;
      const wTour = tour.reduce((t, x) => t + listW(x), 0);
      const tourNow = tour.filter((x) => x.room > 0);
      const wTourNow = tourNow.reduce((t, x) => t + listW(x), 0);
      if (!(wTour > 0)) continue;
      // what one more look is worth to it, by the looks it has left before its deadline (`reserveOf`)
      const res = hv ? reserveOf(hv, rooms, listW, need, V) : undefined;
      // each whole household the agent stands for looks
      for (let h = n; h > 0 && !(c < gone.length && gone[c]); h--) {
        let signed = false;
        // A SEARCH WITH A DEADLINE (step 2): it has the weeks of its notice,
        // NOTICE_M looks, each a fresh shortlist; it signs the best flat on a
        // list if that beats what its remaining looks are worth, and at the
        // last look, if it beats staying where it is. (The looks are taken
        // in the month its lease ends; FLATS_SEARCH_PLAN step 3 spreads them
        // over the months of its notice.)
        for (let left = (hv ? NOTICE_M : 1) - 1; left >= 0 && !signed; left--) {
          // the shortlist, toured whole: a renter compares before it signs
          const seen: typeof rooms = [];
          for (let k = 0; k < SHORTLIST; k++) { const x = pickFrom(tour, wTour); if (!seen.includes(x)) seen.push(x); }
          if (tourNow.length && !seen.some((x) => x.room > 0)) for (let k = 0; k < SHORTLIST; k++) { const x = pickFrom(tourNow, wTourNow); if (!seen.includes(x)) seen.push(x); }
          let pick: (typeof rooms)[number] | undefined;
          if (!hv) {
            // before the opening's books nobody has a budget: the best value on the list
            for (const x of seen) if (x.room >= need && (budget === undefined || x.b.let <= budget) && (!pick || (x.b.rel ?? 1) < (pick.b.rel ?? 1))) pick = x;
          } else {
            // what each flat on the list is worth to it over its rent, its taste for the place in it
            const u = seen.map((x) => flatValue(hv, x.b, V) + hv.sig * tasteOf(a.id[c], h, x.b.idx));
            // (the landlord screens on the face it writes the lease at, step 6)
            const can = seen.map((x) => x.room >= need && faceOf(x.b) <= hv.screen);
            let best = -1;
            for (let k = 0; k < seen.length; k++) if (can[k] && (best < 0 || u[k] > u[best])) best = k;
            const bar = res![left];
            // EACH DOOR'S CARD (2026-11-12, 2026-12-14): the most it would pay
            // HERE having seen the rest of its list — the rent at which this
            // flat is worth no more to it than the best other flat it could
            // take, or than looking on (`bar`) — and never over its means. A
            // block with flats empty but none ready to show takes no cards
            // (2026-11-12: it read the leads it could not sign as its own).
            // One that would sign here at the ask says only yes, and the yeses
            // bid against each other (`settleDoors`).
            if (budget! > 0) for (let k = 0; k < seen.length; k++) {
              const x = seen[k];
              if (x.room === 0 && x.empty > 0) continue;
              const mktUnit = x.b.let / (x.b.rel ?? 1);
              if (!(mktUnit > 0)) continue;
              let other = bar;
              for (let j = 0; j < seen.length; j++) if (j !== k && can[j] && u[j] > other) other = u[j];
              const most = Math.min(x.b.let * Math.exp(u[k] - other), hv.screen * x.b.let / faceOf(x.b));
              const d = doors.get(x.b.idx)!;
              if (k === best && u[k] >= bar && most >= x.b.let) d.h.push(Math.log(most / mktUnit));
              else d.x.push(+Math.log(Math.max(1e-9, most) / mktUnit).toFixed(4));
            }
            if (best >= 0 && u[best] >= bar) pick = seen[best];
          }
          if (!pick) continue;
          const wSign = within ? a.wt[c] : Math.min(r.wIsland, pick.room);
          if (!(within ? moveWithin(r, pick.b, c, m) : letTo(R, r, pick.b, e, m, [c], gone, wSign))) break;
          // the household keeps its taste for the place it chose (a renewal weighs staying on it, step 4)
          r.a!.tasteB[within ? c : r.n - 1] = hv ? tasteOf(a.id[c], h, pick.b.idx) : 0;
          recordDeal(e, "multifamily", m, pick.b.rel ?? 1, pick.b.unitSf * wSign);
          if (pick.b.mine) pick.b.ins = (pick.b.ins ?? 0) + wSign;
          pick.room -= wSign;
          signed = true;
        }
      }
    }
  }
  // a mover that found nothing on the island crosses the water (a household
  // like it there, a home if one is free, else doubled up), as all of them did
  for (const i of residMovers) if (a.ten[i] === TEN_RENT && a.leaseEnd[i] <= m) { r.flow.movedOut -= a.wt[i]; toMainland(R, r, i, pool, gone, true); }
  settleDoors();
  r.unmet = unmet;
  for (const b of B.list) {
    if (byHH && (b.street || b.mine)) continue;
    const l = inBlock.get(b.idx) ?? [];
    let extra = l.length - b.target;
    // fewer households than the roll: those leaving are drawn at random
    while (extra > 0) {
      const k = Math.floor(R.u() * l.length);
      const i = l[k]; l[k] = l[l.length - 1]; l.pop();
      toMainland(R, r, i, pool, gone, false); extra--;
    }
    for (let k = 0; k < -extra; k++) moveIn(R, r, b, e, m, pool, want, gone);
  }
  compact(r, gone);
  if (r.n > MERGE_AT * MAX_AGENTS) consolidate(r);
  // the region's households: what the island's renters do not account for —
  // until the firm books open. From then the region's households are the
  // ones the work brought and kept (matchJobs), each standing for the weight
  // it had then: re-weighting them to the engine's population every month
  // would undo every arrival and departure.
  if (!D) {
    const Hh = (e.population ?? 0) / HH_SIZE;
    let islandW = 0, nReg = 0;
    const A = r.a!;
    for (let i = 0; i < r.n; i++) if (A.ten[i] === TEN_RENT) islandW += A.wt[i]; else nReg++;
    r.wRegion = Math.max(0.01, (Hh - islandW) / Math.max(1, nReg));
    for (let i = 0; i < r.n; i++) if (A.ten[i] !== TEN_RENT) A.wt[i] = r.wRegion;
  }
  // ---- THE MONTH'S LABOUR MARKET, last, so that the register the month
  // leaves behind is the one the firms employ: every job vacated this month
  // (a separation, a retirement, a household that moved off the island or
  // ended) is filled or left open against the heads, and the movers-in and
  // new households are placed. Hiring lands at the month's end: a household
  // already here spends on last month's pay; one that arrived for the work
  // spends its first month's (firstMonth).
  if (D) {
    const nOld = r.n;
    // the month the register's earners are first placed with the firms, at the firms' pay (`openPermIncome`)
    const firstPlacing = r.firmHc === undefined;
    const leaving = matchJobs(s, R, r, D, e, nOld);
    void firstPlacing;
    for (let i = nOld; i < r.n; i++) firstMonth(r, i, e);
    const out = new Uint8Array(r.n);
    // A HOUSEHOLD THAT LEAVES TOWN SELLS THE HOUSE IT OWNED (2026-12-01).
    // It left the register and its house with it: nobody bought it, as an
    // estate's or a seller's is (`tickTenure`, RESALE_MONTHS). Measured, seed
    // 12007, years 1-3: 600-780 owner households a year left town against
    // 370-710 first-time and repeat buys, and owners fell 24,000 -> 17,500 in
    // ten years while every household the town formed or drew in rented a
    // fixed stock of flats (the region's rent +72%). An owner moving away
    // lists the house — sold to a household here, or let by a landlord when
    // none buys (single-family rentals: a third of the US rental stock, ACS).
    for (const i of leaving) {
      out[i] = 1;
      if (r.a!.ten[i] === TEN_OWN) r.resale = (r.resale ?? 0) + r.a!.wt[i];
    }
    compact(r, out);
  }
  // A WAVE OF NEWCOMERS (blackswans.ts `bsMigPull`, a share of the people a
  // month) lands as households renting across the water, looking for work —
  // it does not wait for a vacancy or a flat (step 2: the register is the
  // town's people, so this is where the wave lands).
  // THE NATION'S MOVERS CHOOSE THIS TOWN (FORMULA_LEDGER #33, 2026-11-26): the
  // movers' rate of its households (MOVE_M), times its odds against the
  // nation (MOVE_ELAST) — at parity as many come as leave (step 0) —
  // carried month to month until it makes a whole household of the region's
  // weight. (This was only the excess over parity, beside a quota of movers
  // who came for a month-old opening; one flow now.)
  // ...AT THE ODDS OF FINDING THE WORK (2026-11-03). These movers come with
  // no job, so what the town's pay is worth to them is that pay times their
  // odds of being paid it: the share of the town's labour force in work
  // against the nation's (Harris & Todaro 1970, expected income; Blanchard &
  // Katz 1992: gross in-migration falls with a region's relative
  // unemployment), at the same elasticity as the pay (MOVE_ELAST) [S~].
  // Read on pay alone, the draw ignored the town's jobless rate: after an
  // arrivals wave left a quarter of its labour force out of work (shock test
  // demand-arrivals-30) it drew job seekers on its pay as before.
  const draw = D && !SETTLING ? MOVE_M * Math.pow(Math.max(0.01, hereRel(e) * workOdds(e)), MOVE_ELAST) : 0;
  const wave = e.bsMigPull ?? 0;
  const bsIsland = wave > 0 && e.bsArrivals ? e.bsArrivals.island * Math.min(1, e.bsArrivals.monthly / wave) : 0;
  if ((wave > 0 || draw > 0) && D) {
    let ppl = 0;
    for (let i = 0; i < r.n; i++) ppl += r.a!.wt[i] * (r.a!.adults[i] + r.a!.kids[i]);
    let hh = 0;
    for (let i = 0; i < r.n; i++) hh += r.a!.wt[i];
    r.drawAcc = (r.drawAcc ?? 0) + (hh * draw) / Math.max(0.01, r.wRegion);
    const drawn = Math.floor(r.drawAcc);
    r.drawAcc -= drawn;
    if ((e.fiscalRel ?? 1) > 1) whyFiscal(s, e, drawn * r.wRegion, "came");
    const agents = Math.round((ppl * wave) / HH_SIZE / Math.max(0.01, r.wRegion)) + drawn;
    for (let k = 0; k < agents; k++) {
      const i = addAgent(r), b = r.a!;
      const income = r.renterInc * medianIncome(e) * Math.exp(INCOME_SIGMA * R.n());
      fillPeople(R, b, i, AGE_RENT.slice(0, 5).map((x) => x / 0.86).concat([0]), income, e, 1);
      // AN ARRIVAL HAS NO CLAIM HERE (2026-11-07). fillPeople draws the opening's
      // jobless a spell of 1-10 months, insured for the first UI_MONTHS; drawn
      // for a mover, about 60% of them collected insurance on pay never earned
      // in town (UI +$5.5M a month at the arrivals shock's month 24). A worker
      // who quits to move has left work voluntarily, which disqualifies under
      // every state's law without good cause connected with the work (US DOL,
      // Comparison of State Unemployment Insurance Laws, "Nonmonetary
      // Eligibility": voluntary leaving), and an immigrant has no base-period
      // wages. Not modelled [K]: the few movers laid off elsewhere who carry a
      // claim from the liable state, and the states that pay a trailing spouse.
      if (b.emp1[i] === EMP_UNEMP) b.un1[i] = UI_MONTHS + 1;
      if (b.emp2[i] === EMP_UNEMP) b.un2[i] = UI_MONTHS + 1;
      if (b.emp3[i] === EMP_UNEMP) b.un3[i] = UI_MONTHS + 1;
      fillMoney(R, b, i, income, false, e);
      b.wt[i] = r.wRegion; rentOrDouble(r, b, i);
      (r.fresh ??= []).push(b.id[i]);
      r.flow.arrived = (r.flow.arrived ?? 0) + r.wRegion;
      // A MOVER MAY HAVE OWNED WHERE IT CAME FROM (households stage 2): at the
      // nation's ownership for its age (OWN_BY_AGE), it sold and brings the
      // equity, and decides here as any renter does (`buyCheck`, the taste
      // for owning). Without it a growing region's ownership fell for ever
      // (measured, 65.6% -> 54% in fifteen years). The arrivals swan's
      // newcomers (the wave, the first agents) come from abroad and own nothing here.
      if (k >= agents - drawn && R.u() < OWN_BY_AGE[ageBand(b.age[i])]) {
        b.sav[i] += EQUITY_PAY * income;
        if (r.ownMu !== undefined) {
          const Hm = homeMarket(e);
          const c = buyCheck(b, i, Hm, b.ten[i] === TEN_MAINLAND ? b.rent[i] : mainRentFor(r, b, i));
          if (c !== null && r.ownMu + OWN_SIGMA * ownTaste(R, b, i) >= c) { buyHome(r, b, i, Hm, s.month); r.flow.bought = (r.flow.bought ?? 0) + r.wRegion; }
        }
      }
      // THE ARRIVALS SWAN'S NEWCOMERS GO WHERE THEIR COMMUNITY IS (blackswans.ts
      // ARRIVALS_CORE): that share of the swan's part of the wave arrives with
      // a taste for the island that wants a flat there at the going rent, net
      // of the move — the flats' demand from the month they land
      if (bsIsland > 0 && r.locMu !== undefined && R.u() < bsIsland) {
        const cut = Math.log(letAvg / Math.max(1, r.mainRent)) - r.locMu - commuteSaving(b, i, e) / Math.max(1, r.mainRent) + MOVE_LOG;
        let x = LOC_SIGMA * R.n();
        for (let t = 0; t < 64 && x < cut; t++) x = LOC_SIGMA * R.n();
        b.taste[i] = x < cut ? cut + 0.01 : x;
      }
    }
  }
  // ---- THE FLATS' DEMAND (stage 2): the renter households that want an
  // island flat — an island renter at its own block's going rent, a renter
  // across the water at the island's average — read by market.ts next month.
  {
    const A = r.a!;
    const letById = new Map<number, number>();
    for (const b of B.list) letById.set(b.idx, b.let);
    // (an island renter's flat at the rent of the standard home like it, `q`: the opening is sorted on like for like, as `wantsIsland` weighs)
    const letOf = (i: number) => (A.ten[i] === TEN_RENT ? (letById.get(A.blk[i]) ?? letAvg) / qOf(A, i) : letAvg);
    let island = 0;
    for (let i = 0; i < r.n; i++) {
      if (A.ten[i] !== TEN_RENT && A.ten[i] !== TEN_MAINLAND) continue;
      ensureTaste(R, A, i);
      if (A.ten[i] === TEN_RENT) island += A.wt[i];
    }
    // (the taste for owning is solved again on the sorted opening: an island renter weighs buying against the island's pull on it, `buyRent`)
    if (D && r.locMu === undefined && letN > 0) { r.locMu = solveLocMu(r, e, letOf); sortOpening(R, r, e, letOf); r.ownMu = solveOwnMu(r, e); settleOwnTaste(R, r, e); }
    // An island renter is demand while it would stay at the rent its lease
    // holds it to (moving out costs it MOVE_LOG) — the asking rent reaches it
    // only at its renewal, where it decides again; reading the asking rent
    // for every sitting tenant made demand jump with each repricing and the
    // flats ran 28% empty and 2% empty by turns. A renter across the water while it
    // would move in at the island's (moving in costs the same). Counting every
    // sitting tenant as demand whatever it thought of its rent was tried: the
    // flats the market held let then went to whoever was across the water,
    // wanting the island or not, who left at the next renewal — the island's
    // renters turned over 80% a year and its demand never fell.
    let seekW = 0;
    if (r.locMu !== undefined) {
      let wantW = 0;
      for (let i = 0; i < r.n; i++) {
        const t = A.ten[i];
        if (t === TEN_RENT ? wantsIsland(r, A, i, e, A.rent[i], MOVE_LOG, qOf(A, i)) : t === TEN_MAINLAND && wantsIsland(r, A, i, e, letAvg, -MOVE_LOG)) {
          wantW += A.wt[i];
          if (t === TEN_MAINLAND) seekW += A.wt[i];
        }
      }
      r.islandWant = wantW;
    }
    if (byHH) writeRolls(s, r, B, seekW);
    // the renewals and the turnover, as the street's rolls and the player's flats read them (rolled over six months)
    const fl = r.flow;
    if ((fl.leaseEnds ?? 0) > 0) {
      const x = fl.leaseMoves! / fl.leaseEnds!;
      r.leaseMoveRate = r.leaseMoveRate === undefined ? x : r.leaseMoveRate + (x - r.leaseMoveRate) / 6;
    }
    if (island > 0) {
      const decided = MOVE_REASONS.reduce((t, k) => t + (fl.out?.[k] ?? 0), 0);
      const y = (12 * decided) / island;
      r.moveOutYr = r.moveOutYr === undefined ? y : r.moveOutYr + (y - r.moveOutYr) / 6;
    }
    if (r.buyers) r.buyers = r.buyers.filter((x) => x.m > m - 12);
  }
  writeOutWhy(s, parcels, r);
  if (D) rollSpendYear(s, r);
  OUTS = null; MINE = null; CTX = null;
  R.done();
}

/**
 * THE STREET'S ROLLS, AS ITS HOUSEHOLDS HOLD THEM (stage 2): each street
 * block's leases are its households' (feet, rent a foot a year, the month the
 * lease ends), and the street's let, its capacity and the feet the households
 * across the water are looking for go to the space market (market.ts reads
 * `flatSpace` as it reads the firms' `streetSpace`).
 */
function writeRolls(s: GameState, r: HouseholdRegister, B: { list: Block[] }, seekW: number) {
  const e = s.econ, a = r.a!, rolls = e.flatRolls!;
  const cohorts = new Map<number, Map<string, { sf: number; rent: number; endM: number }>>();
  const byIdx = new Map<number, Block>(), mine = new Map<number, Block>();
  for (const b of B.list) if (b.street) byIdx.set(b.idx, b); else if (b.mine) mine.set(b.idx, b);
  for (let i = 0; i < r.n; i++) {
    if (a.ten[i] !== TEN_RENT) continue;
    const b = byIdx.get(a.blk[i]) ?? mine.get(a.blk[i]);
    if (!b) continue;
    const rent = +((12 * a.rent[i]) / b.unitSf).toFixed(2), key = `${a.leaseEnd[i]}|${rent}`;
    let c = cohorts.get(b.idx);
    if (!c) { c = new Map(); cohorts.set(b.idx, c); }
    const x = c.get(key);
    if (x) x.sf += a.wt[i] * b.unitSf; else c.set(key, { sf: a.wt[i] * b.unitSf, rent, endM: a.leaseEnd[i] });
  }
  let let_ = 0, cap = 0, unit = 0;
  // the waiting list, to the blocks its households asked at: each asks where
  // it would have looked (a block's draw on movers, streetRolls `w`)
  // each landlord prices next month on this month's guest cards, or on the street's comps (streetRolls.ts `priceFlats`)
  const comp = flatComps(e, s.month);
  // THE TOWN'S CLOCK (2026-12-14): how long a flat stands empty between
  // households — the island's empty flats last month over the flats let a
  // month in the last six, the month a freed flat is made ready
  // (MAKE_READY_M) included. Each landlord reads it at its own ask
  // (streetRolls.ts `priceFlats`). [D]
  // (Over the months of lettings it has: the first month of play has one.)
  let newSf = 0, first = s.month;
  for (const d of e.deals?.multifamily ?? []) if (!d.r && d.m > s.month - 6) { newSf += d.sf; first = Math.min(first, d.m); }
  const fsPrev = e.flatSpace;
  const seen = s.month - first + 1;
  const clock = fsPrev && fsPrev.cap > 0 && newSf > 0 ? (fsPrev.cap - fsPrev.let) / (newSf / seen) : undefined;
  for (const b of byIdx.values()) {
    const roll = rolls[r.blocks[b.idx]];
    if (!roll) continue;
    const door = DOORS?.get(b.idx);
    priceFlats(roll, door?.x, door?.u ?? 0, comp, e.rentIdx.multifamily, clock, MAKE_READY_M, 1 / seen);
    const l = [...(cohorts.get(b.idx)?.values() ?? [])].map((x) => ({ ...x, sf: Math.round(x.sf) }));
    roll.l = l;
    if (b.fw) roll.fw = b.fw; else delete roll.fw;
    roll.occ = l.reduce((t, x) => t + x.sf, 0);
    const capSf = (b.capU ?? 0) * b.unitSf;
    const vacant = capSf - roll.occ > b.unitSf;
    if (vacant && roll.vac === undefined) roll.vac = s.month;
    else if (!vacant) delete roll.vac;
    let_ += roll.occ; cap += capSf; unit += capSf / Math.max(1, b.capU ?? 1);
  }
  // THE PLAYER'S BLOCKS, WRITTEN FROM THEIR HOUSEHOLDS (2026-12-11): the
  // leases, the door, what the leasing office reads off its cards — and the
  // occupancy and the roll the books bill (Holding.occ, resRentPsf), so the
  // flats pay for the households in them, whole flats, at the rents signed.
  for (const b of mine.values()) {
    const bbl = r.blocks[b.idx];
    const h = s.holdings[bbl];
    if (!h) continue;
    const l = [...(cohorts.get(b.idx)?.values() ?? [])].map((x) => ({ ...x, sf: Math.round(x.sf) }));
    const occSf = l.reduce((t, x) => t + x.sf, 0);
    const capSf = (b.capU ?? 0) * b.unitSf;
    const door = DOORS?.get(b.idx);
    const prev = h.flats;
    const f: NonNullable<typeof h.flats> = {
      occ: occSf, l, m: s.month, at: 0, in: b.ins ?? 0, out: OUTS?.get(bbl)?.length ?? 0, yes: 0,
      ...(prev?.vac !== undefined ? { vac: prev.vac } : {}), ...(prev?.cq ? { cq: prev.cq } : {}),
    };
    // the leasing office files the month's cards and reads the ask that would earn most over a lease (`px`, shown, not taken)
    priceFlats(f, door?.x, door?.u ?? 0, comp, e.rentIdx.multifamily, clock, MAKE_READY_M, 1 / seen);
    const rel = Math.log(Math.max(1e-6, b.rel ?? 1));
    f.ld = door?.x.length ?? 0;
    for (const x of door?.x ?? []) if (x >= rel - 1e-9) f.yes++;
    // ...and how long a flat waits for a signer at the ask the player set (its renewals are priced against it)
    // (the town's clock at its ask, as the street's blocks read it, streetRolls.ts `priceFlats`; its own cards before the town has let a flat)
    f.fm = +(clock !== undefined && (door?.u ?? 0) > 0 ? clockWaitAt(clock, MAKE_READY_M, rel, comp) : flatWaitAt(f, door?.u ?? 0, rel, e.rentIdx.multifamily)).toFixed(2);
    f.ask = +((12 * b.let) / Math.max(1, b.unitSf)).toFixed(2);
    f.mkt = +(f.ask / Math.max(1e-6, b.rel ?? 1)).toFixed(2);
    // its posted free weeks, and the rent they let its households off this month (on the books: value.ts operatingStatement)
    if (b.fw) f.fw = b.fw;
    const freed = FREED.get(b.idx) ?? 0;
    if (freed > 0) { f.fr = +freed.toFixed(2); f.frM = s.month; }
    const vacant = capSf - occSf > b.unitSf - 0.5;
    if (vacant && f.vac === undefined) f.vac = s.month;
    else if (!vacant) delete f.vac;
    const occ = capSf > 0 ? Math.min(1, occSf / capSf) : 0;
    f.at = occ;
    h.flats = f;
    h.occ = occ;
    if (occSf > 0) h.resRentPsf = +(l.reduce((t, x) => t + x.sf * x.rent, 0) / occSf).toFixed(4);
  }
  const avgUnit = byIdx.size ? unit / byIdx.size : 850;
  e.flatSpace = { let: let_, cap, seek: seekW * avgUnit };
  // ...and the street's turnover is theirs (market.ts turnoverYr: the flats between tenants)
  if (r.moveOutYr !== undefined) (e.turnMeas ??= {}).multifamily = r.moveOutYr;
}

function e_flatRolls(s: GameState) { return s.econ.flatRolls && Object.keys(s.econ.flatRolls).length > 0; }

/** Drop the households marked gone, keep the order, and zero the tail so a save round-trips exactly. */
/**
 * RECORDS ALIKE ARE MERGED NEAR THE CAP (households stage 6). A household
 * that moves now joins only a record alike (`alike`), so records multiply
 * (measured: ~5,700 at the opening, ~9,000 by year 10, ~12,000 by year 20).
 * When the register passes MERGE_AT of MAX_AGENTS, records off the island
 * that are the same household to within the register's resolution are
 * merged into one standing for both: the same tenure, the same employers in
 * every earner slot (so every firm's heads are kept), the same adults,
 * partner, children and credit band, the householder's age within the same
 * five years, and pay and savings each within the same quarter of a log
 * point (so the spread of savings that decides who can buy, and who is
 * evicted, is kept). Every dollar field is the weighted mean, so the
 * households' pay, savings, debts, rents and homes add up to what they did;
 * people are kept exactly. Merging stops at MERGE_TO of the cap. [K: a
 * storage rule, not economics]
 */
const MERGE_AT = 0.85, MERGE_TO = 0.7;
const MEAN_FIELDS = ["rent", "wage1", "wage2", "wage3", "sav", "debt", "debtRate", "mort", "mortRate", "mortPmt", "hval", "yperm", "owed"] as const;
function consolidate(r: HouseholdRegister): void {
  const a = r.a!, n = r.n, gone = new Uint8Array(n);
  const lq = (x: number) => (x > 1 ? Math.round(4 * Math.log(x)) : -99);
  const groups = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    if (a.ten[i] === TEN_RENT) continue;
    const key = [a.ten[i], a.emp1[i], a.emp2[i], a.emp3[i], a.ind1[i], a.ind2[i], a.ind3[i], a.adults[i], a.kids[i], a.partner[i], a.credit[i],
      a.age[i] / 5 | 0, a.kids[i] > 0 ? a.kOld[i] / 5 | 0 : 0, othersOf(a, i) > 0 ? a.oAge[i] / 5 | 0 : 0,
      lq(a.wage1[i] + a.wage2[i] + a.wage3[i]), lq(a.sav[i]), Number.isNaN(a.taste[i]) ? "n" : a.taste[i] > 0 ? "+" : "-"].join(",");
    let g = groups.get(key);
    if (!g) groups.set(key, g = []);
    g.push(i);
  }
  let left = n;
  const target = MERGE_TO * MAX_AGENTS;
  for (const g of groups.values()) {
    if (left <= target) break;
    for (let k = 1; k < g.length && left > target; k++) {
      const i = g[0], j = g[k], wi = a.wt[i], wj = a.wt[j], t = wi + wj;
      for (const f of MEAN_FIELDS) { const c = a[f] as Float32Array; c[i] = (c[i] * wi + c[j] * wj) / t; }
      a.age[i] = Math.round((a.age[i] * wi + a.age[j] * wj) / t);
      a.taste[i] = Number.isNaN(a.taste[i]) ? a.taste[j] : Number.isNaN(a.taste[j]) ? a.taste[i] : (a.taste[i] * wi + a.taste[j] * wj) / t;
      a.wt[i] = t; gone[j] = 1; left--;
    }
  }
  compact(r, gone);
}
function compact(r: HouseholdRegister, gone: Uint8Array): void {
  const C = r.a!, nG = gone.length;
  // (in runs of kept agents, a native copyWithin per column: an element-wise
  // copy across 28 kinds of typed array is megamorphic and cost ~40 ms a month)
  let j = 0;
  for (let i = 0; i < r.n;) {
    if (i < nG && gone[i]) { i++; continue; }
    let end = i + 1;
    while (end < r.n && !(end < nG && gone[end])) end++;
    if (j !== i) for (const k of FIELD_NAMES) (C[k] as Uint8Array).copyWithin(j, i, end);
    j += end - i; i = end;
  }
  for (const k of FIELD_NAMES) (C[k] as Uint8Array).fill(0, j, r.n);
  r.n = j;
}

/** A household that arrived for work this month: its first pay, its rent, and what it spends on the buffer-stock rule. */
function firstMonth(r: HouseholdRegister, i: number, e: Econ): void {
  const a = r.a!, w = a.wt[i];
  const gross = grossOf(a, i);
  const housing = a.rent[i];
  const xfer = fedTransfers(a, i, e, gross, housing);
  const net = gross * (1 - taxRate(gross * 12, e)) + xfer;
  r.flow.transfers = (r.flow.transfers ?? 0) + w * xfer;
  const target = bufferOf(a, i) * a.yperm[i];
  const spend = Math.max(subsistence(e, a.adults[i] + a.kids[i]), a.yperm[i] - housing + KAPPA * (a.sav[i] - target));
  a.sav[i] = Math.max(0, a.sav[i] + net - spend - housing);
  r.flow.spend += w * spend; r.flow.income += w * net;
  bookSpend(r, a, i, spend, medianIncome(e));
}

// ---------------------------------------------------------------- why the shops' month moved (stage 5)
export const CAT_WORD: Record<SpendCategory, string> = {
  groceries: "groceries", goods: "goods", eatingOut: "eating out", services: "services", health: "health care", education: "education",
};
/** A category's fall on its year that is worth a line of its own: a real fall a household (after the year's pay growth) the size of a recession's — real consumer spending fell 1.6% from 2007 to 2009 while households grew ~0.8%, ~2.4% a household (BEA NIPA T1.1.6, Census HVS). [S~] */
const SPEND_NOTE = 0.02;
/**
 * THE HOUSEHOLDS' YEAR, rolled (households stage 5): each category's spending,
 * the households' net income, the layoffs and the jobless rate over the past
 * twelve months (a one-year exponential roll, as the firm books roll theirs),
 * for the cause ledger. And when a category's spending falls SPEND_NOTE on
 * its year while the town's households are losing work or income, a line
 * saying so, at most once a year a category, caused by the month's largest
 * layoffs and the town's month.
 */
function rollSpendYear(s: GameState, r: HouseholdRegister) {
  const f = r.flow, cat = f.spendCat ?? zeroCat(), k = 1 / 12;
  const roll = (prev: number | undefined, x: number) => prev === undefined ? x : prev + k * (x - prev);
  let hh = 0;
  for (let i = 0; i < r.n; i++) hh += r.a!.wt[i];
  const y = (r.yr ??= { cat: {}, income: f.income, layoffs: f.layoffs ?? 0, unemp: s.econ.unemployment ?? 0, wage: r.wageRef, hh, noted: {} });
  const lab = { u: s.econ.unemployment ?? 0 };
  for (const c of SPEND_CATS) {
    const prev = y.cat[c];
    const chg = prev ? cat[c] / prev - 1 : 0;
    // a fall a household, after the pay growth of the year (the wage index's), with work or income lost
    const real = (1 + chg) * ((y.hh ?? hh) / Math.max(1, hh)) * (y.wage ?? r.wageRef) / Math.max(1e-9, r.wageRef) - 1;
    const hurt = (f.layoffs ?? 0) > 1.2 * y.layoffs || f.income < (1 - SPEND_NOTE) * y.income || lab.u > y.unemp + 0.005;
    if (prev && real < -SPEND_NOTE && hurt && !(s.month - (y.noted[c] ?? -99) < 12)) {
      y.noted[c] = s.month;
      why(s, {
        k: "households.spend", a: "household", aid: c, name: CAT_WORD[c],
        n: { spend: cat[c], spendYear: chg, real, income: f.income / Math.max(1, y.income) - 1, layoffs: f.layoffs ?? 0, layoffsYear: 12 * y.layoffs, unemp: lab.u, unempYear: lab.u - y.unemp },
        t: `Households spent ${(100 * -real).toFixed(1)}% less each on ${CAT_WORD[c]} than over the past year, after pay growth · ${Math.round(12 * y.layoffs).toLocaleString("en-US")} laid off in the year · ${(100 * lab.u).toFixed(1)}% jobless`,
      }, [...Object.values(r.layoffWhy ?? {}).slice(0, 3), whyTown(s)]);
    }
    y.cat[c] = roll(prev, cat[c]);
  }
  y.income = roll(y.income, f.income);
  y.layoffs = roll(y.layoffs, f.layoffs ?? 0);
  y.unemp = roll(y.unemp, lab.u);
  y.wage = roll(y.wage, r.wageRef);
  y.hh = roll(y.hh, hh);
}

/**
 * THE HOUSEHOLDS' MONTH IN ONE CATEGORY, on demand (why.ts): what they spent
 * on it against the past year, their income, the layoffs and the jobless rate
 * — what an industry's month cites when its household sales moved most
 * (economy.ts `whyIndustry`). Caused by the month's largest layoffs, else the
 * town's month.
 */
export function whyHouseholdSpend(s: GameState, c: SpendCategory): number | undefined {
  const r = s.households, y = r?.yr;
  if (!r || !y || !r.flow.spendCat) return undefined;
  return whyOnce(s, `hhspend:${c}:${s.month}`, () => {
    const now = r.flow.spendCat![c], chg = y.cat[c] ? now / y.cat[c] - 1 : 0;
    return {
      k: "households.month", a: "household", aid: c, name: CAT_WORD[c],
      n: { spend: now, spendYear: chg, income: r.flow.income / Math.max(1, y.income) - 1, layoffsYear: 12 * y.layoffs, unemp: s.econ.unemployment ?? 0 },
      t: `Households · ${CAT_WORD[c]} ${chg >= 0 ? "+" : ""}${(100 * chg).toFixed(1)}% on the year · income ${(100 * (r.flow.income / Math.max(1, y.income) - 1)).toFixed(1)}% · ${Math.round(12 * y.layoffs).toLocaleString("en-US")} laid off in the year`,
    };
  }, () => [...Object.values(r.layoffWhy ?? {}).slice(0, 2), whyTown(s)]);
}

// ---------------------------------------------------------------- reading it
const wq = (v: number[], w: number[], q: number) => {
  const ix = v.map((_, i) => i).sort((x, y) => v[x] - v[y]);
  const tot = w.reduce((t, x) => t + x, 0);
  let acc = 0;
  for (const i of ix) { acc += w[i]; if (acc >= q * tot) return v[i]; }
  return NaN;
};

/**
 * A slot's income over the last twelve months, the income a rent burden is
 * measured on (ACS: gross rent over household income in the past 12 months):
 * pay for the months worked, unemployment insurance for the months it ran.
 */
function incomeYear(x: number, wage: number, un: number): number {
  if (x === EMP_NONE) return 0;
  if (x !== EMP_UNEMP) return wage;
  const out = Math.min(12, un);
  return wage * (12 - out) / 12 + UI_REPLACE * wage * Math.min(out, UI_MONTHS) / 12;
}

/** What the register adds up to, weighted. Pure. */
export function householdStats(s: GameState) {
  const r = s.households;
  if (!r) return null;
  if (!r.a) unpackHouseholds(r);
  const a = r.a!, e = s.econ;
  let employed = 0, hh = 0, persons = 0, island = 0, main = 0, own = 0, dbl = 0, lf = 0, un = 0, arrears = 0, withDebt = 0;
  const burden: number[] = [], bw: number[] = [], sav: number[] = [], debt: number[] = [], ww: number[] = [], sm: number[] = [];
  for (let i = 0; i < r.n; i++) {
    const w = a.wt[i];
    hh += w; persons += w * (a.adults[i] + a.kids[i]);
    const t = a.ten[i];
    if (t === TEN_RENT) island += w; else if (t === TEN_MAINLAND) main += w; else if (t === TEN_OWN) own += w; else dbl += w;
    for (const emp of [a.emp1, a.emp2, a.emp3]) { const x = emp[i]; if (x !== EMP_NONE && x !== EMP_RETIRED) { lf += w; if (x === EMP_UNEMP) un += w; else employed += w; } }
    if (a.arrears[i] > 0) arrears += w;
    if (a.debt[i] > 0) withDebt += w;
    const inc = incomeYear(a.emp1[i], a.wage1[i], a.un1[i]) + incomeYear(a.emp2[i], a.wage2[i], a.un2[i]) + incomeYear(a.emp3[i], a.wage3[i], a.un3[i]);
    if (t === TEN_RENT) { burden.push(inc > 0 ? 12 * a.rent[i] / inc : 9.99); bw.push(w); }
    sav.push(a.sav[i]); debt.push(a.debt[i]); ww.push(w);
    sm.push(a.yperm[i] > 0 ? a.sav[i] / a.yperm[i] : 0);
  }
  return {
    agents: r.n, wIsland: r.wIsland, wRegion: r.wRegion,
    households: hh, persons, islandRenters: island, mainlandRenters: main, owners: own, doubledUp: dbl,
    unemployment: lf > 0 ? un / lf : 0,
    /** earners in work (weighted): once the firm books open, the firms' heads */
    employed, laborForce: lf,
    medianBurden: burden.length ? wq(burden, bw, 0.5) : NaN,
    costBurdened: burden.length ? burden.filter((b) => b > 0.3).length / burden.length : NaN,
    arrearsRate: hh > 0 ? arrears / hh : 0,
    debtShare: hh > 0 ? withDebt / hh : 0,
    savP10: wq(sav, ww, 0.1), savP50: wq(sav, ww, 0.5), savP90: wq(sav, ww, 0.9),
    savMonthsP50: wq(sm, ww, 0.5),
    debtP50: wq(debt, ww, 0.5), debtP90: wq(debt, ww, 0.9),
    medianIncome: medianIncome(e),
    /** the engine's households: the region's people over the average household (homeprice HH_SIZE) */
    engineHouseholds: (e.population ?? 0) / HH_SIZE,
    /** the engine's burden: the opening's HH_RENT_SHARE0 moved by the flats' effective rent over the wage index since */
    engineBurden: HH_RENT_SHARE0 * ((e.effRentIdx?.multifamily ?? e.rentIdx?.multifamily ?? 1) / (r.rent0 || 1)) / ((e.wageIdx ?? 1) / (r.wage0 || 1)),
    flow: { ...r.flow },
  };
}

/**
 * PAY IN DOLLARS (Markets page): the average salary of everyone in work, a
 * year, and the median household's income (wages, pensions, unemployment
 * pay), read off the register in today's dollars. Pure.
 */
export function payInDollars(s: GameState): { avgSalary: number; medianHhIncome: number; meanHhIncome: number; earners: number } | null {
  const r = s.households;
  if (!r) return null;
  if (!r.a) unpackHouseholds(r);
  const a = r.a!;
  let pay = 0, n = 0;
  const inc: number[] = [], ww: number[] = [];
  for (let i = 0; i < r.n; i++) {
    const w = a.wt[i];
    if (isWorking(a.emp1[i])) { pay += w * a.wage1[i]; n += w; }
    if (isWorking(a.emp2[i])) { pay += w * a.wage2[i]; n += w; }
    if (isWorking(a.emp3[i])) { pay += w * a.wage3[i]; n += w; }
    inc.push(incomeYear(a.emp1[i], a.wage1[i], a.un1[i]) + incomeYear(a.emp2[i], a.wage2[i], a.un2[i]) + incomeYear(a.emp3[i], a.wage3[i], a.un3[i]));
    ww.push(w);
  }
  let hw = 0, hs = 0;
  for (let j = 0; j < inc.length; j++) { hw += ww[j]; hs += ww[j] * inc[j]; }
  return { avgSalary: n > 0 ? pay / n : 0, medianHhIncome: inc.length ? wq(inc, ww, 0.5) : 0, meanHhIncome: hw > 0 ? hs / hw : 0, earners: n };
}

/**
 * THE MAINLAND AT A GLANCE (Markets page): its homes and how full they are,
 * the going rent and what it was a year ago, what its builders have under way
 * and the sum they build on (`tickMainland` keeps it), and who lives where,
 * with the mainland renters' median rent burden. Pure, read off the register.
 */
export function mainlandStats(s: GameState) {
  const r = s.households, mk = r?.mk;
  if (!r || !mk) return null;
  if (!r.a) unpackHouseholds(r);
  const a = r.a!;
  let islandR = 0, mainR = 0, own = 0, dbl = 0, ready = 0;
  // rent over the year's income (wages, pensions, unemployment insurance), island and mainland renters
  const burden: number[] = [], bw: number[] = [], bI: number[] = [], wI: number[] = [];
  let over = 0, overI = 0, rentM = 0, incM = 0, rentI = 0, incI = 0;
  for (let i = 0; i < r.n; i++) {
    const w = a.wt[i], t = a.ten[i];
    if (t === TEN_OWN) own += w;
    else if (t === TEN_DOUBLED) { dbl += w; if (readyToRent(r, a, i)) ready += w; }
    else if (t === TEN_MAINLAND || t === TEN_RENT) {
      const inc = incomeYear(a.emp1[i], a.wage1[i], a.un1[i]) + incomeYear(a.emp2[i], a.wage2[i], a.un2[i]) + incomeYear(a.emp3[i], a.wage3[i], a.un3[i]);
      const b = inc > 0 ? 12 * a.rent[i] / inc : 9.99;
      if (t === TEN_MAINLAND) { mainR += w; burden.push(b); bw.push(w); if (b > 0.3) over += w; rentM += w * 12 * a.rent[i]; incM += w * inc; }
      else { islandR += w; bI.push(b); wI.push(w); if (b > 0.3) overI += w; rentI += w * 12 * a.rent[i]; incI += w * inc; }
    }
  }
  const homes = mk.homes + (mk.homesB ?? 0);
  let building = 0, due12 = 0;
  for (const p of mk.pipe) { building += p.n; if (p.m <= s.month + 12) due12 += p.n; }
  return {
    homes, homesStd: mk.homes, homesOlder: mk.homesB ?? 0,
    // the register's own count of the households in those homes, not the
    // ladder's tally `mk.occ`, which is struck once a month before the month's
    // moves (measured, seed 12007: it read 18% empty while the register's
    // mainland renters filled ~96% of the homes)
    occupied: mainR, idle: mk.idle ?? 0,
    vacancy: homes > 0 ? Math.max(0, 1 - mainR / homes) : 0,
    rent: r.mainRent, rentOlder: mk.askB ?? r.mainRent,
    rentTiers: mk.aB ? [...mk.aB] : [mk.askB ?? r.mainRent], homesTiers: mk.hB ? [...mk.hB] : [mk.homesB ?? 0],
    rentYearAgo: mk.ask12?.length ? mk.ask12[0] : r.mainRent,
    rentOpen: mk.ask0,
    building, due12,
    homeValue: mk.homeValue, homeCost: mk.homeCost, pencil: mk.pencil, pencil0: mk.pencil0,
    households: islandR + mainR + own + dbl, islandRenters: islandR, mainlandRenters: mainR, owners: own, doubledUp: dbl, doubledReady: ready,
    medianBurden: burden.length ? wq(burden, bw, 0.5) : NaN,
    /** the share of mainland renters paying over 30% of income in rent (HUD's cost-burdened line) */
    overBurden: mainR > 0 ? over / mainR : NaN,
    islandBurden: bI.length ? wq(bI, wI, 0.5) : NaN,
    islandOverBurden: islandR > 0 ? overI / islandR : NaN,
    /** the average share: all renters' rent over all their income (the aggregate ratio, which a household with no income cannot run to infinity) */
    avgBurden: incM > 0 ? rentM / incM : NaN,
    islandAvgBurden: incI > 0 ? rentI / incI : NaN,
    flow: { arrived: r.flow.arrived ?? 0, left: r.flow.left ?? 0, formed: r.flow.formed ?? 0, bought: r.flow.bought ?? 0, evictions: r.flow.evictions ?? 0, foreclosures: r.flow.foreclosures ?? 0 },
  };
}

/**
 * THE REGISTER'S MONTH IN MONEY, weighted, read off its state after the tick:
 * what its households earn (pay, pensions, unemployment insurance), pay in
 * tax, pay for their homes (rent; a mortgage's principal and interest; the
 * owner's property tax and insurance, TAX_INS) and spend on everything else
 * (`flow.spend`). The economy's ledger (economy.ts) books these; nothing here
 * writes. Pure.
 */
export function householdMoney(s: GameState): {
  wages: number; pensions: number; ui: number; tax: number; taxLocal: number;
  rent: number; mortgage: number; propertyTax: number; homeInsurance: number; spend: number; households: number;
  persons: number; ownerValue: number;
  /** the month's spending by category (stage 5): the sum of what each household spent on each */
  spendCat: Record<SpendCategory, number>;
  /** what Washington paid them by their means this month (SNAP, the EITC) */
  transfers: number;
} | null {
  const r = s.households;
  if (!r || !s.econ) return null;
  if (!r.a) unpackHouseholds(r);
  const a = r.a!, e = s.econ;
  // once the firm books run, an earner not yet placed with one of their firms
  // (a household that moved in after this month's hiring) is paid from next month
  const books = s.economy?.cur?.m === s.month;
  let wages = 0, pensions = 0, ui = 0, tax = 0, taxLocal = 0, rent = 0, mortgage = 0, ownerCost = 0, hh = 0, persons = 0, ownerValue = 0;
  const slot = (x: number, wage: number, un: number, w: number) => {
    if (x === EMP_NONE || (books && x === EMP_OTHER)) return 0;
    if (x === EMP_RETIRED) { pensions += w * wage / 12; return wage / 12; }
    if (x === EMP_UNEMP) { const v = un <= UI_MONTHS ? (UI_REPLACE * wage) / 12 : 0; ui += w * v; return v; }
    wages += w * wage / 12; return wage / 12;
  };
  for (let i = 0; i < r.n; i++) {
    const w = a.wt[i];
    hh += w; persons += w * (a.adults[i] + a.kids[i]);
    const gross = slot(a.emp1[i], a.wage1[i], a.un1[i], w) + slot(a.emp2[i], a.wage2[i], a.un2[i], w) + slot(a.emp3[i], a.wage3[i], a.un3[i], w);
    const t = taxRate(gross * 12, e);
    tax += w * gross * t;
    // The state-and-local part of TAX_RATES. It was written Math.min(t, 0.04),
    // which every rate exceeds (the lowest is 4.6%), so it read as a rail at
    // its bound in 98.6% of calls (rail audit #1) while being a constant.
    taxLocal += w * gross * STATE_LOCAL_TAX;
    const ten = a.ten[i];
    if (ten === TEN_RENT || ten === TEN_MAINLAND) rent += w * a.rent[i];
    else if (ten === TEN_OWN) { if (a.mort[i] > 0) mortgage += w * a.mortPmt[i]; ownerCost += w * (TAX_INS / 12) * a.hval[i]; ownerValue += w * a.hval[i]; }
  }
  // TAX_INS is ~0.9 points of property tax and ~0.5 of insurance (homeprice.ts)
  return { wages, pensions, ui, tax, taxLocal, rent, mortgage, propertyTax: ownerCost * (0.9 / 1.4), homeInsurance: ownerCost * (0.5 / 1.4), spend: r.flow.spend, households: hh, persons, ownerValue,
    spendCat: r.flow.spendCat ?? zeroCat(), transfers: r.flow.transfers ?? 0 };
}

/**
 * WHAT THE TOWN'S SAVERS HAVE TO INVEST (FORMULA_LEDGER #21): each
 * household's savings over its goal — the buffer it keeps (bufferMonths of
 * its income) and, for a renter that plans to buy, the down payment it is
 * saving for (the same target its spending rule holds, above). What is over
 * the goal is money the household does not need to keep liquid; it is what a
 * saver can commit to a fund. Weighted dollars, and the households (weighted)
 * that have any. Pure.
 */
export function investableSurplus(s: GameState): { dollars: number; savers: number } | null {
  const r = s.households;
  if (!r || !s.econ) return null;
  if (!r.a) unpackHouseholds(r);
  const a = r.a!, H = homeMarket(s.econ);
  let dollars = 0, savers = 0;
  for (let i = 0; i < r.n; i++) {
    const over = a.sav[i] - goalOf(r, a, i, H);
    if (over > 0) { dollars += a.wt[i] * over; savers += a.wt[i]; }
  }
  return { dollars, savers };
}
function goalOf(r: HouseholdRegister, a: HouseholdArrays, i: number, H: HomeMkt): number {
  return bufferOf(a, i) * Math.max(0, a.yperm[i]) + (plansToBuy(r, a, i, H) ? (DOWN_SAVE + CLOSING) * H.starter : 0);
}

/**
 * SAVERS COMMIT `amount` TO A FUND: each saver puts in up to its allocation
 * (`alloc`, investors.ts reAllocation) of what it holds over its goal, the largest surpluses first — a
 * private fund is sold to the people with money to spare, not a dollar from
 * every account. The money leaves those households' savings, so what a firm
 * raises locally is money that was in the town's accounts and is not there to
 * spend or to raise twice. Returns the dollars taken and the households
 * (weighted) that put money in. Mutates `s.households`.
 */
export function commitSavings(s: GameState, amount: number, alloc = RE_ALLOC): { taken: number; savers: number } {
  const r = s.households;
  if (!r || !s.econ || !(amount > 0)) return { taken: 0, savers: 0 };
  if (!r.a) unpackHouseholds(r);
  const a = r.a!, H = homeMarket(s.econ);
  const over: [number, number][] = [];
  for (let i = 0; i < r.n; i++) {
    const x = a.sav[i] - goalOf(r, a, i, H);
    if (x > 0) over.push([i, x]);
  }
  over.sort((p, q) => q[1] - p[1]);
  let rest = amount, taken = 0, savers = 0;
  for (const [i, x] of over) {
    if (rest <= 0) break;
    const w = a.wt[i];
    const each = alloc * x;
    if (!(each > 0)) continue;
    const put = Math.min(each, rest / w);
    a.sav[i] -= put;
    taken += w * put; rest -= w * put;
    savers += w * (put / each);
  }
  return { taken, savers };
}

SAVERS.surplus = investableSurplus;
SAVERS.commit = commitSavings;

/**
 * EACH INDUSTRY'S PAYROLL, AS ITS EARNERS ARE PAID: the register's working
 * earners' pay a month (cash, weighted) and their number, by the industry
 * of the firm they work for. economy.ts pays its firms' wages out of exactly
 * this, so the firms' payroll and the households' wages are one number.
 * Earners not yet placed with a firm (the register before the books open)
 * are not in it. Pure.
 */
export interface RegisterLabour {
  /** earners in work (placed with a firm, or arrived with work not yet placed), out of work, and both */
  employed: number; unemployed: number; lf: number;
  persons: number; households: number;
  /** children; adults in households headed under 65; adults in households headed 65 and over */
  ages: { kids: number; work: number; old: number };
  /** renter households: on the island, and across the water; owners; doubled up */
  islandRenters: number; mainlandRenters: number; owners: number; doubled: number;
  /** the people and children in the island's flats (the island renters' households) */
  islandPersons: number; islandKids: number;
}
/**
 * THE REGISTER'S PEOPLE AND ITS LABOUR FORCE, weighted (step 2): what the
 * engine's labour block reads as the town's employment, unemployment,
 * participation, population and age mix (economy.ts `economyToEngine`).
 * One pass, no sorting. Pure.
 */
export function registerLabour(s: GameState): RegisterLabour | null {
  const r = s.households;
  if (!r) return null;
  if (!r.a) unpackHouseholds(r);
  const a = r.a!;
  const out: RegisterLabour = { employed: 0, unemployed: 0, lf: 0, persons: 0, households: 0, ages: { kids: 0, work: 0, old: 0 }, islandRenters: 0, mainlandRenters: 0, owners: 0, doubled: 0, islandPersons: 0, islandKids: 0 };
  for (let i = 0; i < r.n; i++) {
    const w = a.wt[i];
    out.households += w;
    out.persons += w * (a.adults[i] + a.kids[i]);
    out.ages.kids += w * a.kids[i];
    // the householder and partner at the householder's age, the other adults at theirs (stage 4)
    const couple = Math.min(a.adults[i], a.partner[i] === 1 ? 2 : 1), oth = a.adults[i] - couple;
    if (a.age[i] >= 65) out.ages.old += w * couple; else out.ages.work += w * couple;
    if (a.oAge[i] >= 65) out.ages.old += w * oth; else out.ages.work += w * oth;
    const t = a.ten[i];
    if (t === TEN_RENT) { out.islandRenters += w; out.islandPersons += w * (a.adults[i] + a.kids[i]); out.islandKids += w * a.kids[i]; } else if (t === TEN_MAINLAND) out.mainlandRenters += w; else if (t === TEN_OWN) out.owners += w; else out.doubled += w;
    for (const x of [a.emp1[i], a.emp2[i], a.emp3[i]]) {
      if (x === EMP_NONE || x === EMP_RETIRED) continue;
      if (x === EMP_UNEMP) out.unemployed += w; else out.employed += w;
    }
  }
  out.lf = out.employed + out.unemployed;
  return out;
}

/**
 * THE REGISTER'S PEOPLE BY AGE (households stage 4), weighted, one entry a
 * year of age to 100+: each householder and partner at the householder's age,
 * other adults at their eldest's, the children spread evenly from the
 * youngest to the oldest. Pure.
 */
export function registerPyramid(s: GameState): number[] | null {
  const r = s.households;
  if (!r) return null;
  if (!r.a) unpackHouseholds(r);
  const a = r.a!, out = new Array(101).fill(0);
  const add = (age: number, w: number) => { out[Math.max(0, Math.min(100, Math.round(age)))] += w; };
  for (let i = 0; i < r.n; i++) {
    const w = a.wt[i], age = a.age[i], ad = a.adults[i], k = a.kids[i];
    const couple = a.partner[i] === 1 ? 2 : 1;
    add(age, w * Math.min(couple, ad));
    if (ad > couple) add(a.oAge[i], w * (ad - couple));
    if (k > 0) {
      const o = a.kOld[i], y = a.kYoung[i];
      for (let c = 0; c < k; c++) add(k === 1 ? o : y + (o - y) * c / (k - 1), w);
    }
  }
  return out;
}

export function registerPayroll(s: GameState): { wages: Float64Array; earners: Float64Array } | null {
  const r = s.households;
  if (!r) return null;
  if (!r.a) unpackHouseholds(r);
  const a = r.a!;
  const wages = new Float64Array(N_IND), earners = new Float64Array(N_IND);
  for (let i = 0; i < r.n; i++) {
    const w = a.wt[i];
    if (isPlaced(a.emp1[i]) && a.ind1[i] !== IND_NONE) { wages[a.ind1[i]] += w * a.wage1[i] / 12; earners[a.ind1[i]] += w; }
    if (isPlaced(a.emp2[i]) && a.ind2[i] !== IND_NONE) { wages[a.ind2[i]] += w * a.wage2[i] / 12; earners[a.ind2[i]] += w; }
    if (isPlaced(a.emp3[i]) && a.ind3[i] !== IND_NONE) { wages[a.ind3[i]] += w * a.wage3[i] / 12; earners[a.ind3[i]] += w; }
  }
  return { wages, earners };
}

// ---------------------------------------------------------------- saves
function toB64(u8: Uint8Array): string {
  let out = "";
  for (let i = 0; i < u8.length; i += 0x8000) out += String.fromCharCode.apply(null, Array.from(u8.subarray(i, i + 0x8000)));
  return btoa(out);
}
function fromB64(str: string): Uint8Array {
  const bin = atob(str);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

/** The register as a save carries it: the first `n` of each array as base64, nothing else changed. */
export function packHouseholds(r: HouseholdRegister): HouseholdRegister {
  if (!r.a) return r;
  const packed: Partial<Record<FieldName, string>> = {};
  for (const k of FIELD_NAMES) {
    const arr = r.a[k];
    packed[k] = toB64(new Uint8Array(arr.buffer, arr.byteOffset, r.n * arr.BYTES_PER_ELEMENT));
  }
  const { a: _a, ...rest } = r;
  void _a;
  return { ...rest, flow: { ...r.flow }, blocks: [...r.blocks], ...(r.unitMemo ? { unitMemo: structuredClone(r.unitMemo) } : {}), packed };
}

/** Back to arrays, in place, at the register's own capacity (the tail zero, as the running register keeps it). */
/**
 * A STATE THAT WENT THROUGH JSON (a harness's deep copy, an old save path)
 * comes back with each typed column as a plain {"0": v, ...} object. Put the
 * numbers back in typed columns of the register's capacity.
 */
function reviveColumns(r: HouseholdRegister): void {
  const cur = r.a as unknown as Record<string, unknown>;
  if (FIELD_NAMES.every((k) => ArrayBuffer.isView(cur[k]))) return;
  const a = alloc(r.cap);
  for (const k of FIELD_NAMES) {
    const v = cur[k];
    if (ArrayBuffer.isView(v)) { (a[k] as Uint8Array).set((v as Uint8Array).subarray(0, r.cap)); continue; }
    if (v === undefined && FIELD_DEFAULT[k] !== undefined) { (a[k] as Uint8Array).fill(FIELD_DEFAULT[k]!, 0, r.n); continue; }
    // JSON writes a non-finite number as null. In a float column that is a
    // NaN sentinel (taste is NaN until drawn), and a null stored into a
    // Float32Array becomes 0: every household that had not drawn its taste
    // came back from a JSON copy (the shock harness's snapshots) with a taste
    // of exactly zero instead of a draw.
    const isFloat = a[k] instanceof Float32Array || a[k] instanceof Float64Array;
    if (v && typeof v === "object") for (const [i, x] of Object.entries(v as Record<string, number | null>)) {
      const j = +i;
      if (j >= 0 && j < r.cap) (a[k] as Uint8Array)[j] = x === null ? (isFloat ? NaN : 0) : x;
    }
  }
  r.a = a;
  mendPeople(r);
}

export function unpackHouseholds(r: HouseholdRegister): void {
  if (r.a || !r.packed) { if (!r.a) r.a = alloc(r.cap); return; }
  const a = alloc(r.cap);
  for (const k of FIELD_NAMES) {
    const b64 = r.packed[k];
    if (!b64) { if (FIELD_DEFAULT[k] !== undefined) (a[k] as Uint8Array).fill(FIELD_DEFAULT[k]!, 0, r.n); continue; }   // a save from before the column
    const u8 = fromB64(b64);
    new Uint8Array(a[k].buffer).set(u8.subarray(0, Math.min(u8.length, r.cap * a[k].BYTES_PER_ELEMENT)));
  }
  r.a = a;
  delete r.packed;
  mendPeople(r);
}
/**
 * A register saved before households stage 4 has no children's ages, partner
 * flags or other adults' ages: read them as stage 3 did — a second adult is a
 * partner, an adult child is the householder's age less 28 once past 45, the
 * eldest child 28 years younger than the householder (under 18), the rest
 * SIB_GAP apart.
 */
function mendPeople(r: HouseholdRegister): void {
  const a = r.a!;
  for (let i = 0; i < r.n; i++) {
    if (a.partner[i] === 255) a.partner[i] = a.adults[i] >= 2 ? 1 : 0;
    if (a.oAge[i] === 255) a.oAge[i] = othersOf(a, i) > 0 ? Math.max(18, a.age[i] >= 46 ? a.age[i] - 28 : a.age[i]) : 0;
    if (a.kOld[i] === KID_UNKNOWN || a.kYoung[i] === KID_UNKNOWN) {
      a.kOld[i] = a.kids[i] > 0 ? Math.max(0, Math.min(ADULT_AT - 1, a.age[i] - 28)) : 0;
      a.kYoung[i] = a.kids[i] > 0 ? Math.max(0, Math.round(a.kOld[i] - SIB_GAP * (a.kids[i] - 1))) : 0;
    }
  }
}

/** A state ready for a save: the register packed, nothing else touched (a shallow copy). */
export function packHouseholdsForSave<T extends { households?: HouseholdRegister }>(state: T): T {
  if (!state.households?.a) return state;
  return { ...state, households: packHouseholds(state.households) };
}

// For the Rust port's generated tables (tools/rs-tables.mjs): read, not changed.
export { UI_REPLACE, UI_MONTHS, STATE_LOCAL_TAX, TAX_Z, TAX_RATES };
