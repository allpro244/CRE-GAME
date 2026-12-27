# What each check catches, and how to trust it

| Command | Time | Catches |
|---|---|---|
| `pnpm gate` | minutes | a violated identity (`conserve`), a broken city invariant; must pass before committing anything that moves money |
| `pnpm conserve` | ~7 min | a dollar moved with no ledger entry; run after ANY money change (`conserve:full`: 7 seeds x 50 years, nightly) |
| `pnpm money-audit` | | the same for firms, banks, owners, builders, City Hall, the fund |
| `pnpm baseline:check` | ~17 min, 4 cores | a standing number that silently moved; start it in the background before a long change |
| `pnpm report` · `stress` · `audit` | 10-30 min | breached bands, dominant strategies, money pumps, backwards wires |
| `pnpm test` | ~22 min | unreachable states |
| `pnpm check` | 1-2 h | everything; nightly only |
| `pnpm quality` · `rates` · `devyield` · `playdev` | | single channels end to end |

The engine is Rust (engine-rs); the TypeScript engine and its bundle (`pnpm engine`,
`test/.engine.mjs`) were deleted (TS_RETIRE_PLAN.md step 5). Harnesses run on the typed
Rust build (`test/rs-engine.mjs`, `ENGINE=rs RS_TYPED=<dir>`); one not yet ported fails.

**BASELINE.json** (~31 standing numbers) is a report, not a gate: movement is not
failure, but nobody moves a number without noticing. Regenerate with
`pnpm baseline` once a move is judged correct, and say why in the commit. A gate
catches a violated identity and a report a breached band; neither catches a number
that is simply wrong (land value once fell 71% in one commit, all checks green).
Rules for a new metric:
- **It must be able to move.** A metric pinned at a cap measures the cap.
- **It must not measure the clock.** Cyclical quantities are ten-year means; only stocks are read at the end.
- **It must be cheap**, or nobody runs it.
- **Count the rails:** rail-bind rates are sampled monthly and always reported, even at zero.

**Lettered acceptance tests** (`econ:accept` A-E, `sim:accept` F-I, `city:accept`
J-M) are reports, not gates, by the owner's decision (several bands measured their
own noise). Do not re-promote them, and do not weaken what any of them COMPUTES:
loosening a band was policy; falsifying a measurement is not.

## Money moves through the ledger or it does not move

Every write to `s.cash` needs a matching `logBooks` entry; the revolver and tenant
deposits show in `s.loc.balance` or `tenants[].deposit`. `pnpm conserve` asserts:

    Dcash == (noi + sold + interest + borrowed)
           - (debtSvc + leasing + capex + dev + taxes + bought + ga)
           + Dloc.balance + Ddeposits

Money disappearing = a payment nobody booked. Money appearing = a liability
released without booking the gain. A new line of Rust that moves anyone else's balance
(firm, bank, owner, builder, contractor, City Hall, fund) needs a row in
`tools/qa-postings.mjs`: what for, and who is on the other side. Without one `money-audit`
fails naming the line.

## A test that cannot fail is a fake

- **Know your noise before you believe a before and after.** Add $1,000 to every firm's cash in the dealt town (`rivals[].cash` in `m000.json`) and run main against itself, three runs a town on each side.
  Not to one firm's: on four of six Great City maps that changed no decision in ten years, so the three runs were the same and the noise read far too small. Check that the runs differ (#2094).
  One run a town is not enough, over 40 towns: main alone gave late loans of 0.30, 0.32 and 0.38%, and a change with no effect read as "up in 25 of 40, luck 6%" (#2079).
- An identity is only worth the question asked: `A == B` holds trivially at zero. `conserve` once reconciled a bot that owned nothing, because its buy threshold was sized to an old bankroll. So bot thresholds are fractions of opening cash, and the run asserts every ledger category moved (coverage) before passing.
- Check a metric can move before trusting it moved (tests once measured a capped `g.comps.length`).
- **Frozen world:** `advanceQuarter` returns state unchanged once `gameOver` is set. Probes past year ~30 without a player must resurrect: `if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };`
- **Constant cohort:** a trajectory sampled before each firm's death changes population at every offset. Re-run on a fixed cohort before believing a shape.
- **Never tune a bot until the number looks good.** Say whether the strategy is bad or the economy is broken.

## When a fix makes a headline number worse

Say so, keep the honest mechanism, and write down the measurement. Then find what
the incorrect number was propping up (see the operating deficit reserve in
ECONOMY.md: running out of cash had been standing in for underwriting).
