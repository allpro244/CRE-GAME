/**
 * THE YEAR THE TOWN OPENS IN (owner, 2026-11-10: "make the opening statistics
 * random within a range").
 *
 * A town does not open at an average. Each game draws one year of the US
 * record and takes that year's natural rate of unemployment (CBO's estimate)
 * as the rate its economy reverts to — the structure of its labour market.
 * Where unemployment actually stands on the opening day is not pasted in: the
 * nation's 20-60 years of history are simulated around that natural rate
 * (regime.ts simulateHistory, which also draws the neutral real rate and the
 * bank's credibility), so the opening is wherever that history arrived — the
 * cycle the town walks into. The year's actual unemployment rate is kept for
 * reference (`u`).
 *
 * This is the outside world (the nation), so it is a legitimate draw: the
 * mechanism audit counts this file under OUTSIDE. The draw is hashed off the
 * campaign seed, not taken from a stream, so a saved game rebuilds exactly and
 * no other stream moves.
 *
 * Sources [S]: FRED, read 2026-11-10.
 *   u      BLS civilian unemployment rate (UNRATE, monthly, seasonally
 *          adjusted), annual average of the twelve months; ties rounded half up.
 *   uStar  CBO noncyclical rate of unemployment (NROU, quarterly), annual
 *          average of the four quarters (vintage 2026-02-27).
 */
export declare const OPENING_RECORD: Record<number, {
    u: number;
    uStar: number;
}>;
/** The year a game (by its seed) opens in, and that year's labour market, as shares. */
export declare function openingLabour(seed: number): {
    year: number;
    u: number;
    uStar: number;
};
