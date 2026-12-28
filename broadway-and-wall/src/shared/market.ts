// Moved from src/engine/market.ts (TS_RETIRE_PLAN.md step 5): pure constants and helpers the interface reads.
// The engine module re-exports them; nothing here reads a game state.
import type { BuiltClass, Sector } from "@/shared/engineTypes";

/** The typical lease term by class, months — eight years of office paper,
 *  seven of retail, six of industrial, one of housing.
 *  [S~] Office: Avison Young, US office leases 2023 averaged 74 months new /
 *  60 renewal nationally; CompStak gateway-market renewals 94.1 months
 *  (Q2 2024) — 96 sits at the gateway end, which is this city. Industrial:
 *  CompStak, deals of 200k+ sf averaged 80.2 months (Q1 2026). Retail is
 *  still a judgement; twelve months is the standard residential lease. */
export const LEASE_TERM_M: Record<BuiltClass, number> = { office: 96, retail: 84, industrial: 72, multifamily: 12 };

/**
 * INDUSTRIAL EMPLOYMENT SHARE — SECULAR DECLINE.
 *
 * New York, San Francisco and London each lost roughly half their manufacturing
 * floor space between 1970 and 2010. That is ≈ −1.72%/yr, or a monthly factor of
 * 0.5^(1/480). The demand driver for sheds reads `jobIdx * industComp`, so total
 * jobs can still grow while the industrial claim on them shrinks.
 *
 * Sized from that historical record, not from a vacancy target. Where test F
 * (industrial vacancy rails) lands after this is a MEASUREMENT, not a knob.
 *
 * The floor is the residual logistics / last-mile / food-distribution share a
 * dense city keeps after manufacturing has left — not a balance rail. Without
 * it the index drifts toward zero over a long century and the class vanishes
 * as a modelling artefact rather than as a city that still needs warehouses.
 */
// INDUST_COMP_MONTH retired: the -1.72%/yr exodus rate lives on as one era in
// the secular menu (see the SECULAR DEMAND ERAS block), no longer a constant.

/**
 * HOW HARD EACH TRADE SWINGS.
 *
 * Not every industry has the same cycle. Technology and media boom and bust on
 * a five-year clock and take their landlords with them; insurance and medical
 * barely notice a recession. This single number scales both the depth of an
 * industry's cycle and how often it turns — which is what makes a rent roll of
 * law firms a bond and a rent roll of startups a bet.
 */
export const SECTORS: Sector[] = [
  "finance", "law", "tech", "media", "insurance",
  "logistics", "apparel", "food", "medical", "design",
];

export const INDUSTRY_LABEL: Record<Sector, string> = {
  finance: "Finance", law: "Law", tech: "Technology", media: "Media",
  insurance: "Insurance", logistics: "Factories and logistics", apparel: "Apparel and retail trade",
  food: "Food and hospitality", medical: "Medical", design: "Consulting, accounting and design",
};

/** The middle draw of the price level a game opens on [D: the 0.45 in engine-rs/src/creation/econ.rs opening_price_level, the median of its lognormal draw]. */
const PRICE_LEVEL_MEDIAN = 0.45;
/** This game's dollar against the usual game's: rents, prices, construction and pay all scale by it, starting cash does not. */
export const priceLevelVsUsual = (e: { priceLevel?: number }): number | undefined =>
  e.priceLevel ? e.priceLevel / PRICE_LEVEL_MEDIAN : undefined;

// Rough citywide inventory by class, in sf — the denominator that turns other
// people's construction into a rent effect you can feel.
// Fallback only. The real inventory is COUNTED off the parcels at newGame —
// see stockFromParcels. These numbers described a city seven times the size of
// the one that exists, which meant a 200,000 sf tower you delivered moved
// citywide office vacancy by seven hundredths of a point: "your building is
// supply too" was true in the code and invisible in the game.
// [K: a fallback, no source.]
export const CITY_STOCK = { office: 5e6, retail: 2e6, multifamily: 7e6, industrial: 1.5e6 } as const;

export const SECTOR_LABEL = { office: "Office", retail: "Retail", multifamily: "Apartments", industrial: "Industrial" } as const;

/**
 * WHERE A TOWN'S MARKETS OPEN (moved from engine/market.ts): availability by class as US markets have run it over the
 * long run (CBRE / CoStar national series: office ~11.5%, shops ~8.5%, flats ~4.5%, sheds ~7%) [S]. An initial
 * condition, never a yardstick.
 */
export const OPENING_VAC = { office: 0.115, retail: 0.085, multifamily: 0.045, industrial: 0.07 } as const;
/** The opening state for a class whose measured vacancy is not yet on the record. */
export function openingVac(k: BuiltClass): number { return OPENING_VAC[k]; }
