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
