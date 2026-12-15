// THE ENGINE'S CONSTANT TABLES IN RUST, GENERATED (RUST_PORT_PLAN.md phase 3).
//
// The month's steps read tables the TypeScript holds as data — the 68
// industries, the trades' map onto them, what households' spending buys.
// Copying them by hand is how a port drifts: this reads them from the engine
// bundle (test/.engine.mjs, `pnpm engine`) and writes them as Rust constants
// in engine-rs/src/month/tables.rs, every number as the shortest decimal that
// reads back to the same double, every object as (key, value) pairs in
// JavaScript's key order.
//
//   node tools/rs-tables.mjs           write tables.rs
//   node tools/rs-tables.mjs --check   fail if tables.rs is not what the engine holds
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "engine-rs/src/month/tables.rs");
const E = await import(join(ROOT, "test/.engine.mjs"));
const { FLOOR_PER_RESIDENT } = await import(join(ROOT, "src/citygen/floorDemand.mjs"));
/** data/openingFirms.json's measured sizes (the entries that are objects), in its key order. */
const OPENING_SIZES = Object.entries(JSON.parse(readFileSync(join(ROOT, "src/data/openingFirms.json"), "utf8"))).filter(([, z]) => typeof z === "object");

/** The tables: a Rust name, and the value (read from the engine). */
const TABLES = [
  ["SECTORS", E.SECTORS],
  // reputation.ts BAND_TERMS: what investors sign, by band, a table per term
  ["BAND_HURDLES", Object.fromEntries(Object.entries(E.BAND_TERMS).map(([b, t]) => [b, t.hurdles]))],
  ["BAND_PROMOTES", Object.fromEntries(Object.entries(E.BAND_TERMS).map(([b, t]) => [b, t.promotes]))],
  ["BAND_DEV_FEE", Object.fromEntries(Object.entries(E.BAND_TERMS).map(([b, t]) => [b, t.devFee]))],
  ["BAND_AM_FEE", Object.fromEntries(Object.entries(E.BAND_TERMS).map(([b, t]) => [b, t.amFee]))],
  ["BAND_INVESTOR", Object.fromEntries(Object.entries(E.BAND_TERMS).map(([b, t]) => [b, t.investor]))],
  ["BAND_GUARANTEE", Object.fromEntries(Object.entries(E.BAND_TERMS).map(([b, t]) => [b, t.guarantee]))],
  ["INDUSTRY_VOL", E.INDUSTRY_VOL],
  ["INDUSTRY_LABEL", E.INDUSTRY_LABEL],
  ["INDUSTRY_IDS", E.INDUSTRY_IDS],
  // what the cause ledger reads of an industry: its label
  ["INDUSTRY_LABELS", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].label)],
  ["TRADE_TO_INDUSTRY", E.TRADE_TO_INDUSTRY],
  ["SPEND_BRIDGE", E.SPEND_BRIDGE],
  ["NAT_TREND_HALF_Y", E.NAT_TREND_HALF_Y],
  // an industry's national trend, by index (INDUSTRY_IDS order), and their mean
  ["NAT_TREND", E.INDUSTRY_IDS.map((id) => E.NAT_TREND[id])],
  ["NAT_TREND_MEAN", E.NAT_TREND_MEAN],
  ["CAT_WORD", E.CAT_WORD],
  ["RENT_BASE", E.RENT_BASE],
  ["WAGE_SHARE", E.WAGE_SHARE],
  ["AGGLOM", E.AGGLOM],
  ["MOM_UNITS", E.MOM_UNITS],
  ["PKG_EASE", E.PKG_EASE],
  ["CREDIT_SHUT", E.CREDIT_SHUT],
  ["APPR_ALPHA_Q", E.APPR_ALPHA_Q],
  ["PLAN_LEAD_M", E.PLAN_LEAD_M],
  ["RUMORS", E.RUMORS],
  ["CYCLE_WIN_M", E.CYCLE_WIN_M],
  ["CYCLE_PHASE_MIN_M", E.CYCLE_PHASE_MIN_M],
  ["RECESSION_DEPTH", E.RECESSION_DEPTH],
  ["SWANS_OFF", E.SWANS_OFF],
  // the trades' books (market.ts FIRM_PROFILE), its numbers; where a trade sits is FIRM_SPACE
  ["FIRM_PROFILE", Object.fromEntries(Object.entries(E.FIRM_PROFILE).map(([k, p]) => [k, Object.fromEntries(Object.entries(p).filter(([, v]) => typeof v === "number"))]))],
  ["FIRM_SPACE", Object.fromEntries(Object.entries(E.FIRM_PROFILE).map(([k, p]) => [k, p.space]))],
  ["LENDER_COVER", E.LENDER_COVER],
  ["SF_PER_JOB", E.SF_PER_JOB],
  // an industry's space, by index (INDUSTRY_IDS order), and what a shed tenant's books read of it
  ["INDUSTRY_SPACE", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].space)],
  ["INDUSTRY_SF_PER_WORKER", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].sfPerWorker)],
  ["INDUSTRY_OUT_PER_WORKER_K", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].outPerWorkerK)],
  ["INDUSTRY_GOS", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].gos)],
  // an industry's oil and refined-fuel input per dollar of output, by index (the Economy page's oil bill, economyByIndustry)
  ["INDUSTRY_OIL", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].exposure.oil)],
  // tenantBooks.ts
  ["SHED_RENT_PSF_2023", E.SHED_RENT_PSF_2023],
  // value.ts / plates.ts: the lot as the city reads it (resolveRec)
  ["DRIFT_LOGIT_PER_PT", E.DRIFT_LOGIT_PER_PT],
  ["CORE_STAIRS_SF", E.CORE_STAIRS_SF],
  ["CORE_LIFT_SF", E.CORE_LIFT_SF],
  ["REF_PLATE_SF", E.REF_PLATE_SF],
  ["SITE_FILL_PREMIUM", E.SITE_FILL.premium],
  ["SITE_FILL_REACH_M", E.SITE_FILL.reachM],
  ["COMP_RADIUS_M", E.COMP_RADIUS_M],
  ["M_PER_DEG_LAT", E.M_PER_DEG_LAT],
  ["CELL_DEG", E.CELL_DEG],
  ["ANCHORED_LOT_MIN_SF", E.ANCHORED_LOT_MIN_SF],
  ["ANCHOR_RADII", E.ANCHOR_RADII],
  ["ANCHOR_NAMES", E.ANCHOR_NAMES],
  ["MARKET_NORM_SF", E.MARKET_NORM_SF],
  // value.ts: a building's rent and occupancy (useRentPsfYr, useOccupancy)
  ["PLATE_RENT_BETA", E.PLATE_RENT_BETA],
  ["SPEC_RENT_SLOPE", E.SPEC_RENT_SLOPE],
  ["SCORE_LOC_WEIGHT", E.SCORE_LOC_WEIGHT],
  ["CONDITION_RENT_MULT", E.CONDITION_RENT_MULT],
  ["COND_CENTRE", E.COND_CENTRE],
  ["COND_BANDS", E.COND_BANDS],
  ["LOC_SPREAD_EXP", Object.fromEntries(Object.entries(E.LOC_RENT_SPREAD).map(([k, v]) => [k, v.exp]))],
  ["LOC_SPREAD_MAX", Object.fromEntries(Object.entries(E.LOC_RENT_SPREAD).map(([k, v]) => [k, v.max]))],
  ["LOC_SPREAD_MIN", Object.fromEntries(Object.entries(E.LOC_RENT_SPREAD).map(([k, v]) => [k, v.min]))],
  ["REF_SHOP_DEPTH_FT", E.REF_SHOP_DEPTH_FT],
  ["SHOP_DEPTH_FT", Object.fromEntries(Object.entries(E.PRODUCT_TYPES).filter(([, p]) => p.shopDepthFt).map(([k, p]) => [k, p.shopDepthFt]))],
  ["PRODUCT_KEYS", E.PRODUCT_KEYS],
  ["DEMAND_GAMMA", E.VALUE_DEMAND_GAMMA],
  // demand.ts (tickDemand) and the city's public works (citygov.ts cityFundsWork)
  ...Object.entries(E.DEMAND_K),
  ["TRADE_AFFINITY", E.TRADE_AFFINITY],
  ["WORK_KIND_LO", Object.fromEntries(Object.entries(E.WORK_KINDS).map(([k, v]) => [k, v.lo]))],
  ["WORK_KIND_SPAN", Object.fromEntries(Object.entries(E.WORK_KINDS).map(([k, v]) => [k, v.span]))],
  ["WORK_KIND_SIGMA", Object.fromEntries(Object.entries(E.WORK_KINDS).map(([k, v]) => [k, v.sigma]))],
  ["WORK_KIND_BUILD_M", Object.fromEntries(Object.entries(E.WORK_KINDS).map(([k, v]) => [k, v.buildM]))],
  ["WORK_COST", E.WORK_COST],
  // beliefs.ts (tickBeliefs)
  ...Object.entries(E.BELIEFS_K),
  ["WORK_CITY_SHARE", E.WORK_CITY_SHARE],
  ["SHED_MARGIN", E.SHED_MARGIN],
  ["Z_RHO", E.Z_RHO],
  ["Z_SIG", E.Z_SIG],
  ["Z_GRADE", E.Z_GRADE],
  ["CASH_KEEP_M", E.CASH_KEEP_M],
  ["GRADE", E.GRADE],
  ["STREET_GRADE_SF", E.STREET_GRADE_SF],
  ["STREET_PER_COHORT", E.STREET_PER_COHORT],
  ["BACKGROUND_FAIL", E.BACKGROUND_FAIL],
  ["SECTOR_CLASSES", E.SECTOR_CLASSES],
  // contractors.ts, and the costs a tender is priced on (value.ts)
  ...["OHP", "BID_SLOPE", "BID_SD", "OVERHEAD", "MAINT_NET", "CAPITAL_YEARS", "INDEX_RHO", "SHARE_TAU_M", "CREW_LEAVE", "N_GC", "ENTRANT_SHARE",
    "BOND_MULT", "TRAVEL", "SITE_TEAM_TRAVEL", "OUT_OF_TOWN", "OUT_OF_TOWN_NAME", "GC_JOB_SF", "JOB_MONTHS", "NAMES", "EXP_LOADS",
    "HARD_COST_PSF", "SOFT_COST", "CONTINGENCY", "SITE_COST_TERM_M"].map((k) => [k, E[k]]),
  // bands.ts tickBands: the street by quality, and the band reads it takes (tenantMarket.ts)
  ["N_BANDS", E.N_BANDS],
  ["DEFAULT_SHARE", E.DEFAULT_SHARE],
  ["BAND_RENT_TAU", E.BAND_RENT_TAU],
  ["GROSS_TURNOVER", E.GROSS_TURNOVER],
  // propmarket.ts: the appraisers' land index (tickLandRead)
  ["TAPE_MONTHS", E.TAPE_MONTHS],
  ["MIN_EVIDENCE", E.MIN_EVIDENCE],
  ["RIDGE", E.RIDGE],
  ["LAND_Q0", E.LAND_Q0],
  ["Q_PRIOR_YRS", E.Q_PRIOR_YRS],
  // propmarket.ts the cap-rate read-out (tickCapRead), value.ts the price of a submarket's risk
  ["CAP_Q0", E.CAP_Q0],
  ["HUBER_K", E.HUBER_K],
  ["HUBER_PSI2", E.HUBER_PSI2],
  ["CAP_REF_X", E.CAP_REF_X],
  ["CAP_CLASS_WORD", E.CLASS_WORD],
  ["LOC_MEMORY_M", E.LOC_MEMORY_M],
  ["LOC_YEAR_M", E.LOC_YEAR_M],
  ["RISK_PRICE", E.RISK_PRICE],
  // economy.ts, the firm books' month (tickEconomy, economyToEngine): each industry's lines, by index
  ["IO_A_FLAT", E.INDUSTRY_IDS.flatMap((id) => [...E.IO_A[id]])],
  ["IO_ROW_SUM", E.INDUSTRY_IDS.map((id) => E.IO_ROW_SUM[id])],
  ["INDUSTRY_PRIMARY", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].primary)],
  ["INDUSTRY_RENT", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].rent)],
  ["INDUSTRY_COMP", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].comp)],
  ["INDUSTRY_PROD_TAX", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].prodTax)],
  ["INDUSTRY_WAGE_REL", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].wageRel)],
  ["INDUSTRY_FOREIGN_IMPORT", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].foreignImport)],
  ["INDUSTRY_WHERE", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].where)],
  ["INDUSTRY_GROUP", E.INDUSTRY_IDS.map((id) => E.INDUSTRIES[id].group)],
  ["INDUSTRY_OFF_FLOOR", E.INDUSTRY_IDS.map((id) => E.OFF_FLOOR[id])],
  ["INDUSTRY_REMOTE", E.INDUSTRY_IDS.map((id) => E.REMOTE[id])],
  ["INDUSTRY_FLOOR", E.INDUSTRY_IDS.map((id) => E.floorOf(id))],
  // industries.ts sfMix on each industry's own floor (1 on any other): its feet a worker over the floor's mean
  // plates.ts SIZE_DIST: each class's requirement distribution, [mu, sigma, floor]
  ["SIZE_DIST", Object.fromEntries(Object.entries(E.SIZE_DIST).map(([k, v]) => [k, [v.mu, v.sigma, v.floor]]))],
  // leasing.ts: the parts a firm's name is made of (namesFor)
  ["FIRM_SURNAMES", E.FIRM_NAME_PARTS.surnames],
  ["FIRM_PLACES", E.FIRM_NAME_PARTS.places],
  ["FIRM_NAME_PATTERNS", E.FIRM_NAME_PARTS.patterns],
  ["INDUSTRY_SF_MIX", E.INDUSTRY_IDS.map((id, i) => E.sfMix(i, E.floorOf(id)))],
  ["INDUSTRY_CYCLE_BETA", E.INDUSTRY_IDS.map((id) => E.CYCLE_BETA[id])],
  // the trade whose books an industry's firms keep ("" for a city department: no lender)
  ["INDUSTRY_FINANCE_LIKE", E.INDUSTRY_IDS.map((id) => E.FINANCE_LIKE[id] ?? "")],
  // the care industries and each one's share of a health dollar, [index, share] in HEALTH_SPLIT's order
  ["IND_HEALTH", Object.entries(E.HEALTH_SPLIT).map(([k, w]) => [E.INDUSTRY_INDEX[k], w])],
  ["IND_GOV", E.INDUSTRY_INDEX[E.IND_ID_GOV]],
  ["IND_CON", E.INDUSTRY_INDEX[E.IND_ID_CON]],
  ["IND_INS", E.INDUSTRY_INDEX[E.IND_ID_INS]],
  ["IND_ONLINE", E.INDUSTRY_INDEX[E.IND_ID_ONLINE]],
  ["IND_RETAIL", E.RETAIL_IDS.map((k) => E.INDUSTRY_INDEX[k])],
  ["SPEND_SHARE", E.SPEND_SHARE],
  ["PAY_SPLIT", E.PAY_SPLIT],
  ["PROD_TAX_LOCAL", E.PROD_TAX_LOCAL],
  ["CORP_TAX", E.CORP_TAX],
  ["LOCAL_OWNER_SHARE", E.LOCAL_OWNER_SHARE],
  ["COMP_PER_WORKER_2023", E.COMP_PER_WORKER_2023],
  ["REPAIR_PER_COMMERCIAL_RENT", E.REPAIR_PER_COMMERCIAL_RENT],
  ["REPAIR_PER_FLAT_RENT", E.REPAIR_PER_FLAT_RENT],
  ["REPAIR_OWNER_PER_VALUE_YR", E.REPAIR_OWNER_PER_VALUE_YR],
  ["OIL_PRICE_2000", E.OIL_PRICE_2000],
  ["FED_HEALTH_PER_PERSON_2023", E.FED_HEALTH_PER_PERSON_2023],
  ["MLR", E.MLR],
  ["NAT_SALES_PER_GAP", E.NAT_SALES_PER_GAP],
  ["WAGE_CURVE", E.WAGE_CURVE],
  ["WAGE_GAP_HALF_M", E.WAGE_GAP_HALF_M],
  ["ECON_CASH_KEEP_M", E.ECON_CASH_KEEP_M],
  ["PAYOUT_M", E.PAYOUT_M],
  ["DEBT_ADJ_M", E.DEBT_ADJ_M],
  ["TENDER_M", E.TENDER_M],
  // the city's firms each month (economy.ts tickFirms): entry, exit, the named links' terms and switching, the off-map sector
  ["ENTRY_YR", E.ENTRY_YR],
  ["ENTRY_PER_LS", E.ENTRY_PER_LS],
  ["EXIT_YR", E.EXIT_YR],
  ["LINK_TERM_LO", E.LINK_TERM_LO],
  ["LINK_TERM_SPAN", E.LINK_TERM_SPAN],
  ["LINKS_PER_FIRM", E.LINKS_PER_FIRM],
  ["OFF_Z_RHO", E.OFF_Z_RHO],
  ["OFF_Z_SIG", E.OFF_Z_SIG],
  ["SWITCH_P", E.SWITCH_P],
  ["SWITCH_DISTRESS", E.SWITCH_DISTRESS],
  ["NO_SEC", E.NO_SEC],
  ["OFF_PER", E.OFF_PER],
  ["NAT_TREND_SD", E.NAT_TREND_SD],
  ["NAT_TREND_TAU_M", E.NAT_TREND_TAU_M],
  ["NAT_LABOUR_FORCE_GROWTH", E.NAT_LABOUR_FORCE_GROWTH],
  ["NAT_EMP_SHARE", E.INDUSTRY_IDS.map((id) => E.NAT_EMP_SHARE[id])],
  ["INDUSTRY_SUBST_ELAST", E.INDUSTRY_IDS.map((id) => E.SUBST_ELAST[id])],
  ["INDUSTRY_OUTSIDE", E.INDUSTRY_IDS.map((id) => (E.INDUSTRIES[id].where === "outside" ? 1 : 0))],
  ["LINK_SHARE", E.LINK_SHARE],
  ["CUSTOMER_CAP", E.CUSTOMER_CAP],
  ["RENT_SHARE", E.RENT_SHARE],
  ["PRICE_DUR_M", E.PRICE_DUR_M],
  ["PRICE_DEMAND", E.PRICE_DEMAND],
  ["COST_PER_HIRE_M", E.COST_PER_HIRE_M],
  ["NAT_OPEN_RATE", E.NAT_OPEN_RATE],
  ["Q_DEP", E.Q_DEP],
  ["AGGLOM_ELAST", E.AGGLOM_ELAST],
  // what building costs (value.ts): a class's hard cost, its construction type at three floors (economy.ts buildingSpend), soft cost and contingency
  ["CONSTRUCTION_TYPE_MULT_3", Object.fromEntries(E.BUILT_CLASSES.map((k) => [k, E.constructionTypeMult(k, 3)]))],
  ["BUILD_MONTHS", E.BUILD_MONTHS],
  // households.ts: the register's codes, its taxes and its unemployment insurance
  ["MATCH_ETA", E.MATCH_ETA],
  ["Q_FILL", E.Q_FILL],
  ["TEN_RENT", E.TEN_RENT],
  ["TEN_OWN", E.TEN_OWN],
  ["TEN_MAINLAND", E.TEN_MAINLAND],
  ["EMP_NONE", E.EMP_NONE],
  ["EMP_UNEMP", E.EMP_UNEMP],
  ["EMP_OTHER", E.EMP_OTHER],
  ["EMP_RETIRED", E.EMP_RETIRED],
  ["EMP_OFF", E.EMP_OFF],
  ["IND_NONE", E.IND_NONE],
  ["UI_REPLACE", E.UI_REPLACE],
  ["UI_MONTHS", E.UI_MONTHS],
  ["STATE_LOCAL_TAX", E.STATE_LOCAL_TAX],
  ["TAX_Z", E.TAX_Z],
  ["TAX_RATES", E.TAX_RATES],
  ["INCOME_SIGMA", E.INCOME_SIGMA],
  ["TAX_INS", E.TAX_INS],
  ["HH_INCOME_REF", E.HH_INCOME_REF],
  // households.ts and homeprice.ts: the rest the register's month reads (tenure, the rent share, a home's feet, the lender, births)
  ...["TEN_DOUBLED", "HH_RENT_SHARE0", "SF_PER_HOME", "DTI", "HH_SIZE", "COMMUTE", "MORTGAGE_SPREAD", "NEW_BUYER_MULT", "ASFR"].map((k) => [k, E[k]]),
  ["REF_HOME_SF", E.REF_HOME.sf],
  ["HOME_DOWN", E.DOWN],
  // the city's month (market.ts tickEcon)
  ...["TFP_SD", "TFP_TAU_M", "CAPITAL_SHARE", "HEADSHIP_TREND", "HEADSHIP_JOBS", "NAT_JOB_TREND", "ONLINE_TECH", "ONLINE_COST",
    "ONLINE_0", "ONLINE_REACH", "ONLINE_REACH_BY", "ONLINE_GROCERY_W", "MANUF_FX", "ONLINE_SHED", "OPENING_UNEMP", "CREDIT_MEMORY_M",
    "LEASE_ROLL", "OPENING_VAC", "CITY_STOCK", "TURNOVER_YR", "SEARCH_AT_PARITY", "MAKE_READY_M", "RENT_Q", "MIN_NEW",
    "RENT_COMP_WINDOW_M", "CONC_DEPTH", "SECTOR_LABEL", "SHED_MOVE", "DEMISABLE", "SUBLET_MAX", "SUBLET_TAU", "DEMAND_FORM_M",
    "MOVE_IN_M", "MOVE_OUT_M", "MATERIALS_OIL", "VOL_WINDOW_M", "VOL_MIN_M", "VOL_OPENING_M"].map((k) => [k, E[k]]),
  // the nation's month (market.ts tickNation, spendNation, tickHouseholds, the bank)
  ...["SUPPLY_SHARE", "WAGE_CHANGE_SD", "EASE_LAG_M", "NAT_U_STAR", "DEFLATION_FLOOR", "CRED_PER_EASY_PT", "CRED_PER_WINDOW",
    "CRED_PER_GAP", "CRED_RECESSION_WRITEOFF", "CRED_TREND_M", "REC_DROP", "CORP_FLOAT", "CORP_LADDER_M", "SPREAD_U",
    "SPREAD_U_MEAN", "OKUN", "U_UP_SPEED", "U_DOWN_SPEED", "CAPACITY_LINEAR", "CAPACITY_CEILING", "HPI_UC_ELAST",
    "HPI_CHASE_M", "FOMC", "INDEX_HORIZON_M", "RULE_GAP_RHO", "RULE_DEV_RHO", "CHAIR_NAMES"].map((k) => [k, E[k]]),
  // the nation's spending and the rest of the world, one constant a field (DEM_C0, ROW_RHO, ...)
  ...Object.entries(E.DEM).map(([k, v]) => [`DEM_${k}`, v]),
  ...Object.entries(E.ROW).map(([k, v]) => [`ROW_${k}`, v]),
  // firmMind.ts: a firm's founding mind (foundMind), the capital table by field (a missing hold or life is [])
  ...["label", "basis", "premium", "ltv", "hold", "life", "build", "plans", "land", "worn", "pool"].map((f) => [`CAPITAL_${f.toUpperCase()}`, Object.fromEntries(Object.entries(E.MIND_K.CAPITAL).map(([k, row]) => [k, row[f] ?? []]))]),
  ...["basis", "premium", "ltv", "hold", "life", "build", "plans", "land", "worn", "pool", "label"].map((f) => [`CAPITAL_${f.toUpperCase()}`, Object.fromEntries(Object.entries(E.MIND_K.CAPITAL).map(([k, row]) => [k, row[f] ?? []]))]),
  ["GC_FEE", E.MIND_K.GC_FEE],
  // workout.ts: an extension's term and its terms by desk kind, healthy then stretched (fee, bump, paydown)
  ["EXTENSION_M", E.EXTENSION_M],
  ["EXT_TERMS", Object.fromEntries(Object.entries(E.EXT_TERMS).map(([k, v]) => [k, [...v.healthy, ...v.stretched]]))],
  // credit.ts LOC_LTV; plans.ts FORECAST_SD_G; forecastRecord.ts FORECAST_PRIOR_N
  ["LOC_LTV", E.LOC_LTV],
  ["FORECAST_SD_G", E.FORECAST_SD_G],
  ["FORECAST_PRIOR_N", E.FORECAST_PRIOR_N],
  // plans.ts: the exit cap's spread among forecasters; value.ts REVAL_YEARS; citygov.ts TRANSFER_TAX; propmarket.ts BUY_CLOSING, LOAN_POINTS
  ["FORECAST_SD_CAP", E.FORECAST_SD_CAP],
  ["REVAL_YEARS", E.REVAL_YEARS],
  ["TRANSFER_TAX", E.TRANSFER_TAX],
  ["BUY_CLOSING", E.BUY_CLOSING],
  ["LOAN_POINTS", E.LOAN_POINTS],
  // rivals.ts REIT_SAFE_HARBOUR_M; fund.ts FUND_PREF, FUND_PROMOTE (a deal's waterfall, jvLpTake); acquire.ts PSA_TAPE_M
  ["REIT_SAFE_HARBOUR_M", E.REIT_SAFE_HARBOUR_M],
  ["FUND_PREF", E.FUND_PREF],
  ["FUND_PROMOTE", E.FUND_PROMOTE],
  // investors.ts PITCH_MULT.conservative: how a firm pitches a deal (rivals.ts dealPitch)
  ["PITCH_CONSERVATIVE", E.PITCH_MULT.conservative],
  // comps.ts MAX_COMPS, SALES_TAPE_M; propmarket.ts TAPE_MAX, YRS_KEPT, LAND_REF_LOT (the comps sheet and the tapes, comps.rs and tape.rs)
  ["MAX_COMPS", E.MAX_COMPS],
  ["SALES_TAPE_M", E.SALES_TAPE_M],
  ["TAPE_MAX", E.TAPE_MAX],
  ["YRS_KEPT", E.YRS_KEPT],
  ["LAND_REF_LOT", E.LAND_REF_LOT],
  // rivals.ts OWN_REVIEW_M (a firm reviews each deed it holds once a year), LISTING_TERM_M (a voluntary listing's term)
  ["OWN_REVIEW_M", E.OWN_REVIEW_M],
  ["LISTING_TERM_M", E.LISTING_TERM_M],
  // the owners' answer to a firm's call and the desk's leads (actions.ts PRIVATE_VALUATION_AGE_M, QUOTE_HALF_M; value.ts OWNER_ERR_SIGMA;
  // propmarket.ts LOSS_AVERSION; offmarket.ts WITHDRAWN_LEAD_M)
  ["PRIVATE_VALUATION_AGE_M", E.PRIVATE_VALUATION_AGE_M],
  ["QUOTE_HALF_M", E.QUOTE_HALF_M],
  ["OWNER_ERR_SIGMA", E.OWNER_ERR_SIGMA],
  ["LOSS_AVERSION", E.LOSS_AVERSION],
  ["WITHDRAWN_LEAD_M", E.WITHDRAWN_LEAD_M],
  ["PSA_TAPE_M", E.PSA_TAPE_M],
  // dev.ts PROGRAMS (id, $/sf, months): one job per part; "roof" is priced a foot of roof (dev.ts programArea); leasing.ts TI_ASK is above
  ["PROGRAMS", E.PROGRAMS.map((p) => [p.id, p.costPsf, p.months])],
  // proforma.ts constructionDesks: each desk's sheet spread (what it quotes with no published price)
  ["CONSTRUCTION_DESK_SPREAD", Object.fromEntries(E.constructionDesks().map((d) => [d.name, d.spread]))],
  // value.ts SITE_COST_SIGMA: the builder's and the season's part of a site's cost (siteCostMult)
  ["SITE_COST_SIGMA", E.SITE_COST_SIGMA],
  // proforma.ts constructionDesks: each desk's advance cap (dev.ts openConstructionDesks)
  ["CONSTRUCTION_DESK_CAP", Object.fromEntries(E.constructionDesks().map((d) => [d.name, d.cap]))],
  // reputation.ts: the record's weights and the band table's outside money per $1 of the sponsor's
  ["REF_EQUITY", E.REF_EQUITY],
  ["SHRINK_K", E.SHRINK_K],
  ["OWN_WEIGHT", E.OWN_WEIGHT],
  ["BAND_PER_OWN", Object.fromEntries(Object.entries(E.BAND_TERMS).map(([k, t]) => [k, t.perOwn]))],
  // rivals.ts SPONSOR_COINVEST: a deal-by-deal sponsor's share before the deal terms
  ["SPONSOR_COINVEST", E.SPONSOR_COINVEST],
  ["MIND_GIVEN", E.MIND_K.GIVEN],
  ["MIND_SURNAME", E.MIND_K.SURNAME],
  ["MIND_ROLES", E.MIND_K.ROLES],
  ["MIND_FROM", E.MIND_K.FROM],
  ["AGE_MIN", E.MIND_K.AGE_MIN],
  ["AGE_MEAN", E.AGE_MEAN],
  ["AGE_SD", E.AGE_SD],
  ["RETIRE_AGE", E.RETIRE_AGE],
  ["FORECAST_H_M", E.FORECAST_H_M],
  ["GAP_CLOSE_YR", E.GAP_CLOSE_YR],
  ["GROUND_FMV_RESET_M", E.GROUND_FMV_RESET_M],
  ["GROUND_TERM_MIN", E.GROUND_TERM_MIN],
  ["GROUND_TOWER_TERM_MIN", E.GROUND_TOWER_TERM_MIN],
  // pricing.ts / lenders.ts: the desks' price law (deskPricing, liveSpread) and the line's coupon (credit.ts locRate)
  ["LENDER_KIND", Object.fromEntries(Object.entries(E.LENDERS_K.KIND).map(([k, v]) => [k, v.kind]))],
  ["LENDER_CAPITAL_RATIO", Object.fromEntries(Object.entries(E.LENDERS_K.KIND).map(([k, v]) => [k, v.capitalRatio]))],
  ["LENDER_WHOLESALE", Object.fromEntries(Object.entries(E.LENDERS_K.KIND).map(([k, v]) => [k, v.wholesale]))],
  ["LENDER_PARENT", Object.fromEntries(Object.entries(E.LENDERS_K.KIND).filter(([, v]) => v.parent !== undefined).map(([k, v]) => [k, v.parent]))],
  // lenders.ts bookShareOf, evaluated: each named desk's share of the town's property debt, and the share by kind
  ["BOOK_SHARE_OF", Object.fromEntries(Object.entries(E.LENDERS_K.KIND).map(([k, v]) => [k, E.bookShareOf(k, v.kind)]))],
  ["BOOK_SHARE_KIND", Object.fromEntries(["conduit", "life", "fund", "bank"].map((k) => [k, E.bookShareOf("", k)]))],
  ["LENDER_UNINSURED", Object.fromEntries(Object.entries(E.LENDERS_K.KIND).filter(([, v]) => v.uninsured !== undefined).map(([k, v]) => [k, v.uninsured]))],
  ["BOOK_SPREAD", E.LENDERS_K.BOOK_SPREAD],
  ["NORMAL_NIM", E.LENDERS_K.NORMAL_NIM],
  ["LENDER_OPEX_PCT", E.LENDERS_K.OPEX_PCT],
  ["EQUITY_BETA", E.LENDERS_K.EQUITY_BETA],
  ["EQUITY_PREMIUM_PTS", E.LENDERS_K.EQUITY_PREMIUM_PTS],
  ["DEPOSIT_LDR", E.LENDERS_K.LDR],
  ["LIQ_TARGET", E.LENDERS_K.LIQ_TARGET],
  ["RATE_PULL", E.LENDERS_K.RATE_PULL],
  ["STICKY", E.LENDERS_K.STICKY],
  ["DE_NOVO_CAPITAL", E.LENDERS_K.DE_NOVO_CAPITAL],
  ["BANK_CRE_SHARE", E.BANK_CRE_SHARE],
  // debt.ts / amortize.ts: a desk's legal limit, the table's fees and a floater's cap (rivalDebt.ts originateRow, streetLoanCost)
  ["LEGAL_LENDING_LIMIT", E.LEGAL_LENDING_LIMIT],
  ["REFI_FEE", E.REFI_FEE],
  ["CAP_PREMIUM_PCT", E.CAP_PREMIUM_PCT],
  ["CAP_TERM_M", E.CAP_TERM_M],
  ["DEFAULT_DPD_M", E.DEFAULT_DPD_M],
  ["PRODUCT_POINTS", Object.fromEntries(E.PRODUCTS.map((p) => [p.id, p.points ?? 0]))],
  // actions.ts MIN_ACQ_LOAN: the smallest cheque any desk writes on a purchase (buyQuote)
  ["MIN_ACQ_LOAN", E.MIN_ACQ_LOAN],
  ["BILL_FUNDS_GAP_PCT", E.BILL_FUNDS_GAP_PCT],
  // the firms' bills (rivals.ts billsOf): the deposit and sweep yields, the planning team's wage, the income tax, the refinancing lead
  ["MMF_EXPENSE_PCT", E.MMF_EXPENSE_PCT],
  ["OPERATING_DISCOUNT_PCT", E.OPERATING_DISCOUNT_PCT],
  ["DEPOSIT_SPREAD_PCT", E.DEPOSIT_SPREAD_PCT],
  ["PM_WAGE_2023", E.PM_WAGE_2023],
  ["PM_WAGE_YEAR", E.PM_WAGE_YEAR],
  ["WAGE_SHARE_OF_COMP", E.WAGE_SHARE_OF_COMP],
  ["INCOME_TAX_RATE", E.INCOME_TAX_RATE],
  ["REFI_LEAD_M", E.REFI_LEAD_M],
  // rivals.ts teamOf: the deal team a plan takes
  ["CLOSES_PER_PRO", E.CLOSES_PER_PRO],
  ["DEAL_WORK_M", E.DEAL_WORK_M],
  // fundSize.ts: the fund-growth law's slopes (corporate.ts nextTeamWeight)
  ["CHUNG_B0", E.CHUNG_B0],
  ["CHUNG_BN", E.CHUNG_BN],
  ["CHUNG_N_MAX", E.CHUNG_N_MAX],
  // rivals.ts firmEntryPitch: the coupon a firm pays, the spread at full leverage, the distress pitch, the deals a year a sponsor deploys
  ["RATE_SPREAD", E.RATE_SPREAD],
  ["SPREAD_FULL", E.SPREAD_FULL],
  ["DISTRESS_PITCH", E.DISTRESS_PITCH],
  ["DEPLOY_YR", E.DEPLOY_YR],
  // rivals.ts who joins the street: the raise's months, the first-timers' share, the
  // commitments a new fund holds back, the names of the wave's funds and of land funds; value.ts an owner's misread
  ["RAISE_M", E.RAISE_M],
  ["FIRST_TIME_SHARE", E.FIRST_TIME_SHARE],
  ["SUCCESSOR_RESERVE", E.SUCCESSOR_RESERVE],
  ["FOREIGN_FUNDS", E.FOREIGN_FUNDS],
  ["LAND_FUNDS", E.LAND_FUNDS],
  // rivals.ts the money a firm that IS the money raises from (OWN_POOLS) and a junior's tenure before it spins out;
  // fundSize.ts the open-end funds' flow on their rank (Downs et al. 2016) and firmRecord.ts the record's window
  ["OWN_POOLS", E.OWN_POOLS],
  ["MIN_TENURE_M", E.MIN_TENURE_M],
  ["SUCCESSOR_DRY_SHARE", E.SUCCESSOR_DRY_SHARE],
  ["DOWNS_LOW", E.DOWNS_LOW],
  ["DOWNS_MID", E.DOWNS_MID],
  ["DOWNS_HIGH", E.DOWNS_HIGH],
  ["DOWNS_LEVEL", E.DOWNS_LEVEL],
  ["RECORD_WINDOW_M", E.RECORD_WINDOW_M],
  // rivals.ts the roster's houses by kind of money, in the opening's order then the spare list's (kindNames; legacySource
  // reads each one's kind), the surnames a spare name is built from (namePool), and the houses' forms
  ["ROSTER_OPENING_KINDS", Object.fromEntries(E.FIRMS.map((f) => [f.name, E.legacySource(f)]))],
  ["ROSTER_SPARE_KINDS", Object.fromEntries(E.NEW_FIRMS.map((f) => [f.name, E.legacySource(f)]))],
  ["NAME_POOL", E.namePool()],
  ["HOUSES", E.HOUSES],
  ["PENSION_HOUSES", E.PENSION_HOUSES],
  ["REIT_HOUSES", E.REIT_HOUSES],
  // beliefs.ts VALUATION_SD (a bid round's shade) and PREMARKET_M (months a listing goes only to its broker's clients)
  ["VALUATION_SD", E.VALUATION_SD],
  ["PREMARKET_M", E.PREMARKET_M],
  // rivals.ts CONTRACT_CLOSE_M: months from taking a bid on a marketed sale to its closing
  ["CONTRACT_CLOSE_M", E.CONTRACT_CLOSE_M],
  // the private owners' books and the court's route (ownership.ts, workout.ts, propmarket.ts courtRecovery)
  ["ENTITY_ADMIN_YR", E.ENTITY_ADMIN_YR],
  ["HOLDER_AMORT_M", E.HOLDER_AMORT_M],
  ["NOTICE_M", E.NOTICE_M],
  ["FORECLOSE_M", E.FORECLOSE_M],
  ["FORECLOSURE_COST", E.FORECLOSURE_COST],
  // holderFloor.ts: the real price of commercial property, the estate tax laws, the executor's commission, the tax rates
  ["CRE_PRICE_YEAR", E.CRE_PRICE.map((x) => x[0])],
  ["CRE_PRICE_VAL", E.CRE_PRICE.map((x) => x[1])],
  ["ESTATE_TAX_YEAR", E.ESTATE_TAX.map((x) => x[0])],
  ["ESTATE_TAX_EXCL", E.ESTATE_TAX.map((x) => x[1])],
  ["ESTATE_TAX_RATE", E.ESTATE_TAX.map((x) => x[2])],
  ["NY_BEA_YEAR", E.NY_BEA.map((x) => x[0])],
  ["NY_BEA_VAL", E.NY_BEA.map((x) => x[1])],
  ["NY_RATES_AT", E.NY_RATES.map((x) => x[0])],
  ["NY_RATES_BASE", E.NY_RATES.map((x) => x[1])],
  ["NY_RATES_RATE", E.NY_RATES.map((x) => x[2])],
  ["SCPA_2307_W", E.SCPA_2307.map((x) => x[0])],
  ["SCPA_2307_R", E.SCPA_2307.map((x) => x[1])],
  // RECAPTURE_RATE is exported twice (actions.ts, holderFloor.ts), so the bundle drops the name: read it off gainRates (no NIIT before 2013)
  ["RECAPTURE_RATE", E.gainRates("individual", 2000).a1],
  ["ESTATE_DUE_M", E.ESTATE_DUE_M],
  ["ESTATE_EXTENSION_M", E.ESTATE_EXTENSION_M],
  // debt.ts prepayPenalty / streetPrepayPenalty: each product's prepayment terms (none is "open"), the open months before a balloon, yield maintenance's floor
  ["PRODUCT_PREPAY", Object.fromEntries(E.PRODUCTS.map((p) => [p.id, p.prepay ?? "open"]))],
  ["PRODUCT_PREPAY_M", Object.fromEntries(E.PRODUCTS.map((p) => [p.id, p.prepayM ?? 0]))],
  ["OPEN_BEFORE_MATURITY_M", E.OPEN_BEFORE_MATURITY_M],
  ["YM_FLOOR", E.YM_FLOOR],
  // tax.ts depreciableBasis: the land share's band
  ["LAND_SHARE_MIN", E.LAND_SHARE_MIN],
  ["LAND_SHARE_MAX", E.LAND_SHARE_MAX],
  ["LAND_SHARE_TYPICAL", E.LAND_SHARE_TYPICAL],
  ["LOOKS_PER_CLOSE", E.LOOKS_PER_CLOSE],
  ["ASSETS_PER_AM", E.ASSETS_PER_AM],
  ["DIRECT_HOLD_Y", E.TEAM_K.DIRECT_HOLD_Y],
  // firmRecord.ts: the performance record's windows
  ["RECORD_CF_M", E.RECORD_CF_M],
  ["RECORD_YR_ROWS", E.RECORD_YR_ROWS],
  ["CPI_U_YEAR", E.CPI_U.map((x) => x[0])],
  ["CPI_U_VAL", E.CPI_U.map((x) => x[1])],
  ["CONSTRUCTION_LENDER", E.CONSTRUCTION_LENDER],
  // debt.ts PRODUCTS, a row each: id, lender, floating, termM, ioM, amortYears, maxLTV, minDSCR, debtYield,
  // minLoan (0 none), maxLoan (0 none), window, bridge, mezz, minCondition ("" none), classes ("," joined, "" any)
  // composition.ts CBP_TIERS (popM, areas, apt, nonres) and rivals.ts FIRM_CEILING_MIN/MAX: the street's seats for firms
  ["CBP_TIERS_ROWS", E.CBP_TIERS.map((t) => [t.popM, t.areas, t.apt, t.nonres])],
  ["FIRM_CEILING_MIN", E.FIRM_CEILING_MIN],
  ["FIRM_CEILING_MAX", E.FIRM_CEILING_MAX],
  // value.ts RENO_COST_PSF and RENO_MONTHS: a renovation's cost by class, and its months (actions.ts startRenovation)
  ["RENO_COST_PSF", E.RENO_COST_PSF],
  ["RENO_MONTHS", E.RENO_MONTHS],
  // rivals.ts competitorOpeningTable's data (data/openingFirms.json, as the engine reads it): each measured size's
  // fields — its firm count and share of the stock (OPENING_ROWS), its firms' equities ascending (OPENING_EQ_ROWS),
  // its kinds of money in FIRM_KINDS order (OPENING_MIX_ROWS) — and setup.ts RIVAL_CAPITAL's multipliers
  ["OPENING_ROWS", OPENING_SIZES.flatMap(([k, z]) => Object.entries(z.fields).map(([f, row]) => [k, f, row.firms, row.firmPctOfStock]))],
  ["OPENING_EQ_ROWS", OPENING_SIZES.flatMap(([k, z]) => Object.entries(z.fields).flatMap(([f, row]) =>
    E.FIRM_KINDS.filter((x) => row.kinds[x]).flatMap((x) => Array(row.kinds[x].seats).fill(row.kinds[x].equityM * 1e6)).sort((a, b) => a - b).map((v) => [k, f, v])))],
  ["OPENING_MIX_ROWS", OPENING_SIZES.flatMap(([k, z]) => Object.entries(z.fields).flatMap(([f, row]) =>
    E.FIRM_KINDS.filter((x) => row.kinds[x]).map((x) => [k, f, x, E.FIRM_KIND_LABEL[x], row.kinds[x].seats, row.kinds[x].pct])))],
  ["RIVAL_CAPITAL_MULT", E.RIVAL_CAPITAL.map((x) => [x.id, x.mult])],
  ["PRODUCT_ROWS", E.PRODUCTS.map((p) => [p.id, p.lender, !!p.floating, p.termM, p.ioM, p.amortYears, p.maxLTV, p.minDSCR, p.debtYield,
    p.minLoan ?? 0, p.maxLoan ?? 0, !!p.window, !!p.bridge, !!p.mezz, p.minCondition ?? "", (p.classes ?? []).join(",")])],
  // debt.ts productById over PRODUCTS then INTERNAL_PRODUCTS (else PRODUCTS[0]): id, lender, ltvMaintenance
  ["LOAN_PRODUCT_ROWS", [...E.PRODUCTS, ...E.INTERNAL_PRODUCTS].map((p) => [p.id, p.lender, !!p.ltvMaintenance])],
  // debt.ts PRODUCTS' closing terms: id, recourse, prepay, prepayM, kicker (-1 none)
  ["PRODUCT_TERMS", E.PRODUCTS.map((p) => [p.id, !!p.recourse, p.prepay, p.prepayM ?? 0, p.kicker ?? -1])],
  // a desk's name as its sheet prints it (debt.ts quote: "<label> lends on … only")
  ["PRODUCT_LABELS", Object.fromEntries(E.PRODUCTS.map((p) => [p.id, p.label.split(" · ")[0]]))],
  // each sheet whole, as debt.ts productById hands it to the interface (PRODUCTS, then INTERNAL_PRODUCTS), as JSON
  ["PRODUCTS_JSON", [...E.PRODUCTS, ...E.INTERNAL_PRODUCTS].map((p) => [p.id, JSON.stringify(p)])],
  // ...and whole, as the refinance and facility desks print it (debt.ts refinance, facility.ts facilityQuotes)
  ["PRODUCT_FULL_LABELS", Object.fromEntries(E.PRODUCTS.map((p) => [p.id, p.label]))],
  // the fields the refinance card copies off a sheet as the sheet has them (a missing one stays missing), as JSON
  // (debt.ts refiQuotes)
  ["PRODUCT_CARD", Object.fromEntries(E.PRODUCTS.map((p) => [p.id, JSON.stringify({ label: p.label, blurb: p.blurb, lender: p.lender, bridge: p.bridge,
    maxLTV: p.maxLTV, ltvMaintenance: p.ltvMaintenance, minDSCR: p.minDSCR, ioM: p.ioM, termM: p.termM, amortYears: p.amortYears, points: p.points,
    recourse: p.recourse, prepay: p.prepay, prepayM: p.prepayM, kicker: p.kicker, floating: p.floating })]))],
  // cityscale.ts sizeAreaScale by declared size (read through debt.ts holdMaxOf on a $1B sheet), and the standard island's lot count
  ["SIZE_AREA_SCALE", Object.fromEntries(["hamlet", "town", "city", "metro", "giant"].map((k) => [k, E.holdMaxOf({ citySize: k, econ: { cpi: 1 } }, { maxLoan: 1e9 }) / 1e9]))],
  ["STANDARD_LOTS", Math.round(2000 / (E.holdMaxOf({ citySize: "none", cityLots: 2000, econ: { cpi: 1 } }, { maxLoan: 1e9 }) / 1e9))],
  // value.ts BUILD_TIERS: key, spec
  ["BUILD_TIERS", E.BUILD_TIERS.map((t) => [t.key, t.spec])],
  ["NATIONAL_PROPERTY_VOL", E.DEBT_K.NATIONAL_PROPERTY_VOL],
  ["RISK_PRIOR_YEARS", E.DEBT_K.PRIOR_YEARS],
  ["RECOVERY", E.DEBT_K.RECOVERY],
  ["IDIO_VOL", E.DEBT_K.IDIO_VOL],
  ["NATIONAL_LAND_VOL", E.DEBT_K.NATIONAL_LAND_VOL],
  ["REPAIRS_HOLDBACK", E.DEBT_K.REPAIRS_HOLDBACK],
  ["CREDIT_PSEUDO", E.DEBT_K.PSEUDO],
  ["LGD_PRIOR", E.LGD_PRIOR],
  ["STAB_LTV", E.STAB_LTV],
  ["ASSESS_RATIO", E.ASSESS_RATIO],
  ["MILL_RATE", E.MILL_RATE],
  ["APT_RESERVE", E.APT_RESERVE],
  ["ASK_STEP", E.ASK_STEP],
  ["ASK_MIN_PCT", E.ASK_MIN_PCT],
  // OPS_SERVICE's operating-cost multiple, by service -1, 0, +1
  ["OPS_SERVICE_OPEX", E.OPS_SERVICE.map((o) => o.opex)],
  ["RENEW_STAB", E.CITYGOV_K.RENEW_STAB],
  ["RENEW_P", E.PROPMARKET_K.RENEW_P],
  ["LC_NEW", E.PROPMARKET_K.LC_NEW],
  ["LC_RENEW", E.PROPMARKET_K.LC_RENEW],
  ["BEND", E.PROPMARKET_K.BEND],
  ["BEND_REF", E.PROPMARKET_K.BEND_REF],
  ["GROWTH_DECAY", E.GROWTH_DECAY],
  ["CONTRACT_BUMP_PCT", E.CONTRACT_BUMP_PCT],
  ["TI_ASK", Object.entries(E.TI_ASK).map(([k, [lo, hi]]) => [k, lo, hi])],
  ["CAP_PLAN_RATE", E.CAP_PLAN_RATE],
  ["COND_DECAY", E.COND_DECAY],
  ["COND_WEAR_REF", E.COND_WEAR_REF],
  ["CATCHUP_TO", E.CATCHUP_TO],
  ["PART_WEIGHT", E.PART_WEIGHT],
  // value.ts PART_LIFE_Y and PART_WEAR: each part's life at standard, and its share of the month's wear
  ["PART_LIFE_Y", E.PART_LIFE_Y],
  ["PART_WEAR", E.PART_WEAR],
  // value.ts GRADE_SHARE: a building's hard cost by part, the weights its one spec is read from (specOfGrades)
  ["GRADE_SHARE", E.GRADE_SHARE],
  ["PART_END", E.PART_END],
  ["PLANT_SAVING", E.PLANT_SAVING],
  ["BUYOUT_PREMIUM", E.BUYOUT_PREMIUM],
  // dev.ts catchUpCapex: the cheapest programme per point of condition it lifts, $/sf
  ["PRODUCT_CAP_SPREAD", Object.entries(E.PRODUCT_TYPES).map(([k, p]) => [k, p.capSpread ?? 0])],
  ["SUBJECT_TERMS", Object.entries(E.SUBJECT_TERMS).map(([k, t]) => [k, t.pb, t.r, t.rho])],
  ["CONDUIT_PRODUCT_LENDER", E.PRODUCTS.find((p) => p.window)?.lender ?? ""],
  ["PRODUCT_LENDER", Object.fromEntries(E.PRODUCTS.map((p) => [p.id, p.lender]))],
  ["LENDER_NAMES", E.lenderNames()],
  // lenders.ts lenderBlurb and lenderConstitution (as JSON), by name, and by kind alone for a name KIND does not know
  ["LENDER_BLURB", Object.fromEntries(Object.entries(E.LENDERS_K.KIND).map(([k, v]) => [k, v.blurb ?? ""]))],
  ["LENDER_CONSTITUTION", [...Object.entries(E.LENDERS_K.KIND).map(([k, v]) => [`${k}|${v.kind}`, JSON.stringify(E.lenderConstitution({ name: k, kind: v.kind }))]),
    ...["bank", "life", "conduit", "fund"].map((kind) => [`|${kind}`, JSON.stringify(E.lenderConstitution({ name: "", kind }))])]],
  ["LENDING_OPEX_PCT", E.LENDERS_K.LENDING_OPEX_PCT],
  ["LENDER_TAX_RATE", E.LENDERS_K.TAX_RATE],
  ["WHOLESALE_SPREAD", E.LENDERS_K.WHOLESALE_SPREAD],
  ["RISK_WEIGHT", E.LENDERS_K.RISK_WEIGHT],
  ["HURDLE", E.LENDERS_K.HURDLE],
  ["PRIOR_EL", E.PRIOR_EL],
  ["HARBOR_LENDER", E.productById("harbor").lender],
  ["SPONSOR_MEMORY_M", E.SPONSOR_MEMORY_M],
  // fund.ts: the player's fund (tickFund)
  ["FUND_BORROW_CAP", E.FUND_BORROW_CAP],
  ["FUND_EXTENSION_M", E.FUND_EXTENSION_M],
  ["FUND_LP_REVIEW_M", E.FUND_LP_REVIEW_M],
  // dealReview.ts: the post-acquisition look-back (reviewDeed)
  ["REVIEW_M", E.REVIEW_M],
  // fundSize.ts: the least window a firm's record return is read on (recordReturn)
  ["RETURN_MIN_M", E.RETURN_MIN_M],
  ["FUND_INVEST_M", E.FUND_INVEST_M],
  ["FUND_MGMT_FEE", E.FUND_MGMT_FEE],
  ["FUND_RESERVE_FLOOR", E.FUND_RESERVE_FLOOR],
  ["TRUST_NOTE_M", E.TRUST_NOTE_M],
  // value.ts: a building's income and value (noiYr, capRateFor, incomeValueAsIs)
  ["OPEX_CONTROLLABLE", E.OPEX_CONTROLLABLE],
  ["OPEX_FIXED", E.OPEX_FIXED],
  ["OPEX_MIX_LABOUR", Object.fromEntries(Object.entries(E.OPEX_MIX).map(([k, v]) => [k, v.labour]))],
  ["OPEX_MIX_ENERGY", Object.fromEntries(Object.entries(E.OPEX_MIX).map(([k, v]) => [k, v.energy]))],
  ["OPEX_MIX_REPAIRS", Object.fromEntries(Object.entries(E.OPEX_MIX).map(([k, v]) => [k, v.repairs]))],
  ["SERVICE_MARKET_OPEX", E.serviceSpec(undefined).opex],
  ["RECOVERY_RATE", E.RECOVERY_RATE],
  ["TAX_RATE", E.TAX_RATE],
  ["MGMT_FEE", E.MGMT_FEE],
  ["LEASE_TERM_M", E.LEASE_TERM_M],
  ["START_YEAR", E.START_YEAR],
  ["OPEX_LOC_ELASTICITY", E.OPEX_LOC_ELASTICITY],
  ["LEASE_UP_YEARS_APT", E.LEASE_UP_YEARS(true)],
  ["LEASE_UP_YEARS_COMM", E.LEASE_UP_YEARS(false)],
  // streetRolls.ts / leasing.ts: the street's sync (syncStreetRolls, streetLease)
  ["FLOOR_DEFAULT", E.FLOOR_DEFAULT],
  ["COMMERCIAL_SUITE_MIN", E.COMMERCIAL_SUITE_MIN],
  ["DEFAULT_BUMP_PCT", E.DEFAULT_BUMP_PCT],
  // lotsplit.ts / lotcode.ts: a recorded split's lots (splitRecords, recordSplit)
  ["SPLIT_CORNER_K", E.CORNER_K],
  ["SPLIT_DEMAND_GAMMA", E.DEMAND_GAMMA],
  ["RELEASE_PREMIUM", E.RELEASE_PREMIUM],
  // actions.ts tickBrokerCalls: the town learns your name; acquire.ts: how long an owner's number holds; beliefs.ts: an owner's room
  ["FIRST_CALL_M", E.FIRST_CALL_M],
  ["CLOSE_WINDOW_M", E.CLOSE_WINDOW_M],
  ["OWNER_ROOM", E.OWNER_ROOM],
  // actions.ts: a sale's costs and tax (saleTaxQuote, saleFeeRate); notes.ts: the legal of filing (shortSaleRelief)
  ["SALE_FRICTION", E.SALE_FRICTION],
  ["SALE_BROKERAGE", E.SALE_BROKERAGE],
  ["CAP_GAINS_RATE", E.CAP_GAINS_RATE],
  ["FILE_COST", E.FILE_COST],
  // actions.ts: the 1031's window (openExchange)
  ["EXCHANGE_WINDOW_M", E.EXCHANGE_WINDOW_M],
  // firmDeals.ts: the longest a firm chases one deal (chaseHorizon)
  ["CHASE_M", E.CHASE_M],
  // acquire.ts: earnest money on a signed contract (the seller weighs a buyer's deposit)
  ["PSA_DEPOSIT_PCT", E.PSA_DEPOSIT_PCT],
  // rivals.ts: the share of the deals a team looks at that it makes an offer on (firmDeals.ts talkRoom)
  ["OFFERS_PER_LOOK", E.OFFERS_PER_LOOK],
  // firmCapital.ts: a firm's tier by name (standing.ts yearReview)
  ["TIER_LABEL", E.TIER_LABEL],
  // firmCapital.ts: the player's named milestones, in order (firmMilestonesHit, nextFirmMilestone)
  ["MILESTONE_LABELS", E.MILESTONE_LABELS],
  // firm.ts: a firm's name parts (generateFirmName)
  ["FIRM_FIRST", E.FIRM_NAME_K.FIRST],
  ["FIRM_SUFFIX", E.FIRM_NAME_K.SUFFIX],
  // firmMind.ts: a plan and a class in words (planWord, mandateLine)
  ["PLAN_WORD", E.MIND_WORDS.PLAN_WORD],
  ["CLASS_WORD", E.MIND_WORDS.CLASS_WORD],
  // the screens' reads (actions/queries.rs, batch 4): a seller kind's words (acquire.ts sellerText: label, blurb, holds)
  ["SELLER_TEXT", Object.fromEntries(["estate", "institution", "partnership", "developer", "local", "lender"].map((k) => { const t = E.sellerText(k); return [k, [t.label, t.blurb, t.holds]]; }))],
  // goals.ts GOALS: id, label, detail, years
  ["GOALS", E.GOALS.map((g) => [g.id, g.label, g.detail, g.years])],
  // types.ts OPS_PLAN: key, label, mult, blurb
  ["OPS_PLAN", E.OPS_PLAN.map((p) => [p.key, p.label, p.mult, p.blurb])],
  // value.ts BUILD_TIERS' words: key, label, blurb
  ["BUILD_TIER_TEXT", E.BUILD_TIERS.map((t) => [t.key, t.label, t.blurb])],
  // dev.ts: the takeout's hedge (takeoutHedgeCost, takeoutHedgeRequired)
  ["TAKEOUT_LOCK_FEE", E.TAKEOUT_LOCK_FEE],
  ["TAKEOUT_HEDGE_LTC", E.TAKEOUT_HEDGE_LTC],
  // mix.ts USE_WORD: a use as a broker names it (mixName, mixLabel)
  ["USE_WORD", E.USE_WORD],
  // a new game (market.ts initEcon and its pieces: citySize, regionSize, densityPriceScales, openingTobinQ, the phase clock)
  ["CAP_BASE", E.CAP_BASE],
  ["PARTICIPATION", E.PARTICIPATION],
  ["PEOPLE_PER_HOME", E.PEOPLE_PER_HOME],
  ["OFF_FLOOR_SHARE_NAT", E.OFF_FLOOR_SHARE_NAT],
  ["REF_CITY_FAR", E.REF_CITY_FAR],
  ["DENSITY_WAGE_ELAST", E.DENSITY_WAGE_ELAST],
  ["DENSITY_RENT_ELAST", E.DENSITY_RENT_ELAST],
  ["Q_V0", E.Q_V0],
  ["Q_ELAST", E.Q_ELAST],
  ["HOLDER_IDS_V", E.HOLDER_IDS_V],
  ["SANDBOX_CASH", E.SANDBOX_CASH],
  // a new game's firms (rivals.ts initRivals; composition.ts: CBECS 2018 4B, Kingsley/RCA, Census CBP; dev.ts openingBuilders)
  ["CBP_TIERS_ALL", E.CBP_TIERS.map((t) => [t.popM, t.areas, t.apt, t.nonres, t.storage, t.other, t.nes])],
  ["CBECS_4B_ROWS", E.CBECS_4B.map((b) => [b.maxSf, b.reit, b.corp, b.indiv])],
  ["KSV9_ROWS", E.KSV9.map((b) => [b.maxV, b.oodl, b.oodn, b.user, b.indiv, b.reit, b.repe, b.inst, b.foreign])],
  ["COMP_NP", E.NP],
  ["OCC_SOME_CORP", E.OCC_SOME.corp],
  ["OCC_SOME_INDIV", E.OCC_SOME.indiv],
  ["CLASS_OCC", E.CLASS_OCC],
  ["REIT_SPLIT", E.REIT_SPLIT],
  ["CORE_OF_INST", E.CORE_OF_INST],
  ["SYNDICATOR_SHARE", E.syndicatorShare()],
  ["CPI_2012_PER_2024", E.CPI_2012_PER_2024],
  ["FIRM_KINDS", E.FIRM_KINDS],
  ["HOLDER_KINDS", E.HOLDER_KINDS],
  ["COMPLETION_SHARE", E.COMPLETION_SHARE],
  ["SF_UC_PER_ESTAB", E.SF_UC_PER_ESTAB],
  ["FIELD_DROP", Object.fromEntries(E.FIELDS.map((f) => [f.id, f.drop.join(",")]))],
  ["PHASE_NEXT_M", Object.fromEntries(Object.entries(E.PHASE_CFG).map(([k, c]) => [k, c.nextM]))],
  // citygen specialty.mjs townLQ: the traded industries' national jobs a resident (floorDemand.mjs FLOOR_PER_RESIDENT)
  ["TRADED_JOBS", Object.fromEntries(FLOOR_PER_RESIDENT.filter((r) => r.traded).map((r) => [r.id, r.jobs]))],
];
for (const [k, v] of TABLES) if (v === undefined) throw new Error(`rs-tables: ${k} is not in the engine bundle`);

/** A double as a Rust literal that reads back to the same double. */
function f64Lit(x) {
  if (Number.isNaN(x)) return "f64::NAN";
  if (x === Infinity) return "f64::INFINITY";
  if (x === -Infinity) return "f64::NEG_INFINITY";
  if (Object.is(x, -0)) return "-0.0";
  let t = String(x).replace("e+", "e");
  if (!/[.e]/.test(t)) t += ".0";
  return t;
}

/** The Rust type of a value, and its literal. Arrays of one type are slices, of mixed types tuples; objects are (key, value) slices. */
function emit(v) {
  if (typeof v === "number") return { ty: "f64", lit: f64Lit(v) };
  if (typeof v === "string") return { ty: "&str", lit: JSON.stringify(v) };
  if (typeof v === "boolean") return { ty: "bool", lit: String(v) };
  if (Array.isArray(v)) {
    const parts = v.map(emit);
    const tys = new Set(parts.map((p) => p.ty));
    if (tys.size > 1) return { ty: `(${parts.map((p) => p.ty).join(", ")})`, lit: `(${parts.map((p) => p.lit).join(", ")})` };
    const ty = parts[0]?.ty ?? "f64";
    return { ty: `&[${ty}]`, lit: `&[${parts.map((p) => p.lit).join(", ")}]` };
  }
  if (v && typeof v === "object") {
    const parts = Object.keys(v).map((k) => ({ k, ...emit(v[k]) }));
    const tys = new Set(parts.map((p) => p.ty));
    if (tys.size > 1) throw new Error(`rs-tables: an object of mixed value types (${[...tys].join(" | ")}): map it to one type in TABLES`);
    const ty = parts[0]?.ty ?? "f64";
    return { ty: `&[(&str, ${ty})]`, lit: `&[${parts.map((p) => `(${JSON.stringify(p.k)}, ${p.lit})`).join(", ")}]` };
  }
  throw new Error(`rs-tables: cannot write ${typeof v}`);
}

const out = [
  "//! GENERATED by tools/rs-tables.mjs from the engine's tables: do not edit.",
  "//! Objects are (key, value) pairs in JavaScript's key order; `get` reads one.",
  "#![allow(dead_code)]",
  "",
  "/// `o[k]` on a generated object.",
  "pub fn get<T: Copy>(o: &[(&str, T)], k: &str) -> Option<T> { o.iter().find(|(x, _)| *x == k).map(|(_, v)| *v) }",
  "",
];
for (const [name, v] of TABLES) {
  const { ty, lit } = emit(v);
  // a slice constant names its lifetime
  out.push(`pub const ${name}: ${ty.replace(/&\[/g, "&'static [").replace(/&str/g, "&'static str")} = ${lit};`);
}
const text = out.join("\n") + "\n";
if (process.argv.includes("--check")) {
  let have = "";
  try { have = readFileSync(OUT, "utf8"); } catch { /* none */ }
  if (have !== text) { console.error("rs-tables: engine-rs/src/month/tables.rs is not what the engine holds (node tools/rs-tables.mjs)"); process.exit(1); }
  console.log(`rs-tables: tables.rs matches the engine (${TABLES.length} tables)`);
} else {
  writeFileSync(OUT, text);
  console.log(`rs-tables: ${TABLES.length} tables -> engine-rs/src/month/tables.rs`);
}
