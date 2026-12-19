# Replaying a career

Run `pnpm stress` from the repository root with the same dependencies as `pnpm conserve`. It uses the typed Rust engine. The default campaign starts in a generated Hamlet with four inherited properties, $20 million before opening adjustments, market seed 22 and city seed 22. The first build takes several minutes. The local gate runs 24 months and the nightly check runs 120.

To reproduce a failure, use the seed, city, size and duration from the first line of the failure report. For example, run `SEED=4242 BW_SEED=4242 BW_SIZE=hamlet HZ=180 pnpm stress`. Keep the revision, city generator and density settings the same. Each history entry contains the month, engine action and arguments. The positive facility control restores the opening state before the campaign. To try a century, set `HZ=1200`. A bankruptcy can end a campaign early. Check the reported month reached.

The opening checks exercise the lower-level closing action directly. A malformed input accepted there does not prove that a player can enter it through the desktop UI. They also try to pledge one parcel repeatedly, mix in an unowned parcel and originate a mortgage with a missing or subordinate product. A valid facility is opened when an eligible quote exists.

The campaign attempts four decisions per month. It checks ownership across the player and rival books, debt balances, collateral, occupancy, construction and purchase settlement. Cash is reconciled after actions and months using the same $1,000 alert threshold as conserve. The summary records the largest absolute residual even below that threshold. Counts of accepted actions include successful calls that return a counter or refusal message. They are not counts of completed trades.

The first month and every 24th month thereafter are replayed from Rust's exact state text. The test compares the entire next state, skipping months that split lots because the parcel table changes. A checkpoint covers engine state only. Desktop storage, rendering, AI valuation quality and the ownership of anonymous private inventory require other checks.

## Sweeping multiple cities

Run `pnpm stress:100` at the repository root to repeat the mixed-length sweep across 100 market and city seed pairs. It runs three 15-year campaigns, twelve four-year campaigns and 85 two-year campaigns. It builds once and defaults to at most three workers. Set `JOBS` to adjust concurrency, `CAREERS` to run a prefix and `HZ` to override the horizon for every campaign. A century across all cities is a long offline job. Redirect stdout to a JSON Lines file and stderr to a log to retain summaries and failing input sequences. The command returns a nonzero status if any campaign fails.
