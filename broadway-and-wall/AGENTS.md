# Broadway & Wall — agent brief

This directory is the game. There is no other game in this repository.

## Standing rules (required reading)

Read and follow **`CLAUDE.md`** in this directory before changing the economy,
engine, or anything that moves money. Short version:

- Realism outranks preference — including difficulty preferences.
- Difficulty is an output of honest risk, not a dial or penalty multiplier.
- No fake numbers: no coefficients chosen to make a median look right; prices
  are discovered by mechanism; one quantity cannot have two answers.
- `pnpm gate` must pass before committing anything that moves money.
- If a baseline metric moves, say why in the commit message. Do not run `pnpm check` (1 to 2 hours, nightly only) unless asked.

Before engine work also read **`HANDOFF.md`**: the traps in the Rust engine, then the open faults. Re-measure before
believing a number in it.
Do not open pull requests unless the owner asks.

## Harness (gitignored — rebuild on every fresh clone)

```bash
pnpm install
pnpm gate            # conserve + extleak + city invariants
pnpm check           # the nightly suite (many harnesses still need porting to Rust)
```

The TypeScript engine and its bundle (`test/.engine.mjs`, `pnpm engine`) are gone (TS_RETIRE_PLAN.md step 5):
harnesses run on the typed Rust build through `test/rs-engine.mjs` (`ENGINE=rs RS_TYPED=<dir>`).

## Ownership

Work lands on `main` by pull request. Cut every branch from the latest
`origin/main`; Cursor is no longer used, and the `cursor/*` branches are
history rather than working tips.
