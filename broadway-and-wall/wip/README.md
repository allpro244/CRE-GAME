# WIP: six portfolio / take-private screen reads (not applied)

Two patches, saved as-is from the corporate session (2026-12-15). Each was written against its PR branch of the time:
- `tp-queries.patch`, against #1393: takePrivateQuote and takePrivateTerms, in `actions/takeprivate.rs` (rs-action: 1964 replays identical).
- `pf-queries.patch`, against #1390: portfolioQuote, portfolioSettlement, onFundBook and streetBookStats, in `actions/portfolio.rs`.

Left to do:
- portfolioQuote's rs-action entry needs `refused: (r) => !r.count`, because its `why` list counts as a refusal.
- streetBookStats should call main's `month/screens.rs in_place` and drop the patch's `room::in_place` (a duplicate).
- The rs-action entries go into test/rs-action/portfolio.mjs and test/rs-action/takeprivate.mjs. They are not in the old single file.
