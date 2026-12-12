# Deep playtest 2 of 3: playing to win (2026-12-12)

Strategies, exploits and rival parity. This is a proven report, not a set of fixes:
every finding has the command that reproduces it, the numbers, the
real-world reason it should or should not work, the code responsible, and
the mechanism that would fix it.

Base: `origin/main` at 7076629 (HEAD..origin/main = 0), engine rebuilt
(`pnpm engine`). Town size (886 lots), opening cash $2.5M, the standard
test city (`loadCity(0)`). The bots play only through the player's own
actions (buyListing, negotiate, closeDeal, startDevelopment,
startRenovation, refinance, listForSale, acceptSaleOffer, setStance,
setAutoLease, blendExtend, raiseFund) and never edit the state.

## The instruments (all in `tools/playtest/`)

| file | what it does |
|---|---|
| `strategies.mjs` | the strategy bots; per run: monthly net worth at the mark, CAGR, multiple, max drawdown, bankruptcy (`gameOver`), months of negative cash, deeds lost without a sale, a liquidation read (mark less 2.1% selling costs), the median comparator firm (the player's capital row, and firms within 0.5x-2x its opening equity), and **the ledger identity of `test/conserve.mjs` checked every month of every run** |
| `exploits.mjs` | the exploit bots on the same harness |
| `report.mjs` | the paired read: every comparison on the same market seed, mean ± s.e., seeds up/down; a 10-year bot is read against the first ten years of the 25-year control (the engine is deterministic) |
| `ask-mark-probe.mjs` | does the owner's asking rent move the appraisal or the loan |
| `blend-probe.mjs` | what blend-and-extend does to value and income on one state |
| `buy-mark-probe.mjs` | price paid vs the lender's appraisal vs the owner's mark after closing |
| `seller-read-probe.mjs` | private holders' own value against the appraisal, by building type |
| `mark-swing-probe.mjs` | an unlevered book's mark month by month: value, income, caps |

Reproduce everything (four processes at once, one run each; about four
hours on four cores):

```
pnpm engine
# one run:   SEED_LIST=11 YEARS=25 BOTS=holdL_any OUT=a.json node tools/playtest/strategies.mjs
#            SEED_LIST=11 YEARS=10 BOTS=blendAll  OUT=b.json node tools/playtest/exploits.mjs
# the paired report over a directory of S_<bot>_<seed>_<years>.json / X_... files:
node tools/playtest/report.mjs DIR
```

The 16 market seeds: 550991 12007 73303 11 22 4242 90210 313 777 2468 101
202 303 404 505 606 (`strategies.mjs ALL_SEEDS`).

RESULTS_PLACEHOLDER
