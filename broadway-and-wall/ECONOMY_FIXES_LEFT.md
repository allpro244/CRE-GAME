# Economy fixes not merged yet (2026-12-22)

The rows are those of `ECONOMY_REALISM_AUDIT.md`. Every branch below is pushed. None has a pull request except 1826. Merge `main` in first, then measure, re-record the saved months and run the gate. The programs that play the towns with and without one change are on `claude/econ-measure` (never merge that branch).

| Row | Branch | Proved | Still needs |
|---|---|---|---|
| 1 Shed jobs | `claude/econ-shed-jobs-short`, pull request 1826 (open) | Tests pass. 8 small towns: unmet shed demand 8.7, 18.1, 22.1% falls to 0.5, 2.4, 4.2% by decade | Main merged in, saved months, gate, a largest city run |
| 2 Shed and shop rents, part 1 | `claude/econ-sales-one-index` (on row 1) | Nothing. An earlier trial raised shed rents 0.7 and shop rents 0.5 points a year | A build, tests, measuring |
| 2, part 2 | `claude/econ-rent-from-own-books` (on part 1) | Nothing. A draft with three versions behind a switch | A build, tests, and the owner must see what it does to rents before any merge |
| 3 Funding only | `claude/econ-builders-funded` (on row 13) | Its tests fail without the change | Refitting on the land session's change (1830), measuring |
| 4 Teardowns pay tenants | `claude/econ-teardowns-pay-tenants` | Reviewed. 8 small towns: teardowns a decade 4.3, 6.9, 17.9 fall to 1.4, 4.8, 14.9 | A clash with 1830 in `firmreview.rs`, gate |
| 5 Rank sites per dollar | `claude/econ-rank-per-dollar` | New test fails on the old order | The test run again with the fix, measuring |
| 6 Banks against funds | `claude/econ-bank-floaters-compete`, `claude/econ-fund-capital-cost` | The fund part passed its tests before the last edits | A build of both, measuring |
| 7 Sold tenants stay | `claude/econ-sold-tenants-stay` | Test passes with the change | The test run on the old source, gate |
| 8 Final bid honoured | `claude/econ-final-bid-honoured`, `claude/econ-loan-fee-in-bid` | Tests pass on the first branch | Measuring. The fee branch clashes with main |
| 11 Owners borrow more | `claude/econ-owners-relever` | Tests pass, and fail on the old source | Measuring |
| 12 Player's renewals | `claude/econ-player-renewals-chosen` | Test passes | The easy win check, and a clash in `streetmonth.rs` |
| 13 Land planned at purchase | `claude/econ-land-planned-at-purchase` | Three tests fail without it. One town: starts 20 on main, 8 with it, 12 with the funding part too | Refitting on 1830, measuring |
| 14, 15 Quarterly tax, trust dividends | `claude/econ-quarterly-tax`, `claude/econ-reit-dividends` | Trials only | 14 has not been built since it was fitted to today's main |
| 16, 17, 19 | `claude/econ-estate-floor`, `claude/econ-private-payouts`, `claude/econ-player-back-in-line` | Trials only | Review. 17 must fit 14 and has not been built since its last edits. 16 clashes with main |
| Rent index | `claude/econ-index-new-leases` | Tests fail without it. A trial of the same change moved 20 year office growth by 0.0 points | Gate |
| 23 to 26, 28, firms' condition | `claude/econ-comp-condition`, `claude/econ-assessment-condition`, `claude/econ-private-deed-condition`, `claude/econ-approach-condition`, `claude/econ-firm-condition` | Tests written | Review and a build on today's main. The private deed branch clashes in `listings.rs` |
| 31 The 60 firm limit | `claude/econ-new-firms-no-stop` (on row 1) | Its test passes, and fails on the old source. The largest city's opening office rent goes from $33.97 to $38.29 (+13%) | Row 1 first, then measuring and a decision on the opening rent |
| Clear empty buildings only | `claude/econ-clear-empty-only` | A draft: the holder also pays the wrecker | Review. Part of it is in row 4 |

## One open question

When a bank writes off a loan, its own capital falls by 27% of the loss (`BANK_CRE_SHARE`, `rivaldebt.rs`). The other 73% goes nowhere. On main most of the 27% comes back the next month too; row 21 (pull request 1843) stops that, so a bank loses about ten times more capital a loss than on main. Should a bank bear the whole loss instead? Not touched here.
