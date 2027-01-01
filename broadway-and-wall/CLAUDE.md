# Broadway & Wall: the rules of the simulation

1. **Realism outranks preference, including the owner's.** A suggestion is a hypothesis: test it, and if it fails, show the measurement and the mechanism that gives what it was after. One thing is settled and not up for testing: private owners only sell (`AGENTS.md`).
2. **No fake numbers.** No constant picked to get an outcome, no dice, cap or rail where a mechanism belongs. Real numbers go in, with their source in a comment; whatever the agents produce comes out.
3. **Difficulty is an output, not a dial.** No penalties and no hidden coefficients.
4. **One quantity, one answer**, everywhere it is shown or used.
5. **Money moves through the ledger or it does not move.** Every write to `s.cash` needs its `logBooks` entry; money that anyone else pays or gets needs a row in `tools/qa-postings.mjs`.
6. **When a fix makes a headline number worse**, say so and keep the honest mechanism.

| Doing | Read first |
|---|---|
| Changing a rule, price, rate or chance in the engine | `docs/agents/realism.md` |
| Moving money, adding a metric or a test, or trusting a check's result | `docs/agents/checks.md` |
| Where the work stands | `broadway-and-wall/HANDOFF.md` |
| One topic (land, banks, leasing, firms, buildings) | its plan in `docs/INDEX.md` |

Paths are from the repo root.
