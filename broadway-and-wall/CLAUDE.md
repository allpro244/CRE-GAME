# Realism outranks preference, including the owner's

Owner: *"I more so care about realism before my preferences."* A suggestion is a
hypothesis, not a spec. Test it. If it holds, build it; if not, show the
measurement and propose the mechanism that delivers what it was reaching for.
(Worked example in ECONOMY.md: the central bank easing on a downturn.)

# Difficulty is an output, not a dial

No penalty multipliers, shaved returns or hidden difficulty coefficients. The game
is hard because real CRE is hard, for nameable reasons, each modelled honestly:
illiquidity and months-long sales · transaction costs and transfer tax both ends ·
lease-up risk · capital calls on overruns · refinancing cliffs · covenant cash
traps · compounding deferred maintenance · tax on value that no longer exists ·
submarket and tenant-industry concentration · most dirt does not pencil.

A stabilised, unlevered, well-located asset behaving like a boring bond is not a
bug. If the game feels too easy, ask "which real risk is not modelled yet", never
"what should we make worse".

# No fake numbers

The economy is a simulation, not numbers arranged to produce a result. This
governs every real-estate metric and outranks any balance target.

## What a fake number is

1. **A constant chosen to make an outcome come out right.** Fix what it compensates for, upstream.
2. **A number asserted where a mechanism belongs.** Prices are *discovered*: income capitalised, comps observed, cost replaced, residuals solved.
3. **The same quantity with two answers** (e.g. `planDevelopment` vs `holdingValue`). One is fiction.
4. **A game-design choice wearing an economic label** (e.g. a deposit rate held flat "so cash isn't a strategy"). Model the real cost instead.
5. **A rail that hides a fault.** A clamp is fine as a guard, a bug if it binds in normal play.
6. **A dice roll where a mechanism belongs.** Owner (2026-11-20): *"no artificial numbers, no dice rolls, no caps, no rails… it needs to be a perfectly real simulation."*

## Randomness only at the model's boundary

- **Exogenous draws are allowed** (national rate, an industry boom, a hurricane, which firm walks in), each sized from real data with the source in a comment.
- **Draws inside the model are not.** Randomness may choose *who*, never *how much* or *whether* when the model can compute it.
- **Physical bounds are definitions** (vacancy in [0,1], price ≥ 0). One that binds in normal play is a rail: count it, replace it.

Audit of every draw and bound: `RANDOMNESS_AUDIT.md`.

## Not a fake number

Calibrated industry constants (4% management fee, 1.1% tax, 6% brokerage, 39-year
life, hard cost by class) belong hardcoded, with their source in a comment. The
test: **a fact about the world, or a thumb on the scale?** Shape parameters
(decay lengths, elasticities, exponents) are legitimate only when calibrated
against something real; say which in the comment, every time.

## Simulation, not history (owner, 2026-11-10)

*"Everything is simulated and there's no fake numbers; I don't necessarily need it
to reflect what has happened in the real world."* Real numbers go on the INPUT
side, sourced. Outputs (rents, vacancy, land, cycles) are whatever agents produce.
Matching 1980-2024 proves nothing; chasing it is fake number one.

Progress is measured on the mechanism:
- **`pnpm mechanism`** (~0.4 s) counts what is not yet simulated: coins (decisions by dice), other draws, unsourced constants (a [K] judgement still counts), open FORMULA_LEDGER rows. Writes MECHANISM_AUDIT.md.
- **The ratchet:** CI runs `--check` against MECHANISM_BASELINE.json; no PR may raise a count. A PR that lowers one runs `--update` and says by how much.
- **`tools/proof.mjs` is a smoke alarm, not a scoreboard.** A FAIL prompts a look for a broken mechanism or impossible outcome. Never report "PASS n · FAIL m" as progress.

# Enforcement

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

- An identity is only worth the question asked: `A == B` holds trivially at zero. `conserve` once reconciled a bot that owned nothing, because its buy threshold was sized to an old bankroll. So bot thresholds are fractions of opening cash, and the run asserts every ledger category moved (coverage) before passing.
- Check a metric can move before trusting it moved (tests once measured a capped `g.comps.length`).
- **Frozen world:** `advanceQuarter` returns state unchanged once `gameOver` is set. Probes past year ~30 without a player must resurrect: `if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };`
- **Constant cohort:** a trajectory sampled before each firm's death changes population at every offset. Re-run on a fixed cohort before believing a shape.
- **Never tune a bot until the number looks good.** Say whether the strategy is bad or the economy is broken.

## When a fix makes a headline number worse

Say so, keep the honest mechanism, and write down the measurement. Then find what
the incorrect number was propping up (see the operating deficit reserve in
ECONOMY.md: running out of cash had been standing in for underwriting).
