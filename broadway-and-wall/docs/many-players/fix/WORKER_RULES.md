# Rules for every repair worker

You fix one package of what 24 players found in Broadway & Wall. `node broadway-and-wall/docs/many-players/fix/board.mjs W05` lists your findings, worst first. Each one's steps, seeds, picture, saved game, code notes and suggested fix are in `docs/many-players/FINDINGS_DETAIL.md` under `## KEY`. Others are doing the same in their own checkouts, so what you may touch, and when, matters as much as the fix.

## Before the first change

1. Work from today's main: `git fetch origin main && git merge origin/main`.
2. Build in the background while you read your findings: `bash broadway-and-wall/tools/play/setup.sh`, and in `broadway-and-wall/engine-rs/`: `CARGO_PROFILE_TYPED_PANIC=unwind cargo test --profile typed --locked --features typed-state --test regress`.
3. See your first findings on the real page with `broadway-and-wall/tools/play/README.md`.
4. Not there any more on today's main? Try two more seeds, then close it with a `Closed:` line. Don't build a cure for a fault that is gone.

## Each pull request

One open pull request at a time, always from your one branch. Put findings with one cause together, two to five in each, worst first.

1. **Test first** when the engine is at fault: it fails on main and passes with your change. Say so in the pull request.
2. **Cure the cause.** The report's fix is a suggestion: trust the code, and write down why if you do something else.
3. **See it on the page**, before and after, at 1920x1080 and at 1280x720.
4. **Read your own diff** with the `code-review` skill at medium. Fix what it finds.
5. **Run the checks** (next table). `node broadway-and-wall/tools/code.mjs changed` names the tests that touch what you touched.
6. **Commit, push, open the pull request** with the lines below. Watch it with `subscribe_pr_activity` and end your turn. Never poll.
7. **Green: merge it yourself**, with the command in `docs/agents/merging.md`. Red: fix it. Never skip, weaken or delete a test to get green.
8. `git fetch origin main && git merge origin/main`, then the next one.

While you wait for checks, build the next pull request in local commits. Push them only once the open one is merged.

The pull request's text starts with these lines, exactly as written, because a script reads them:

```
Package: W05
Keys: TWO-LETTERS, COUNTER-GONE
Closed: DROP-BROKER, gone since #2140: the card says who leads it
Left: a letter older than 12 months still names the old suite (signing.rs, sign_loi)
```

`Closed:` is one line for each finding that needs no change, with the reason. `Left:` is one line for each thing you saw and did not cure. Leave out the lines you don't need. Then, short: what was wrong, what a player sees now, before and after figures, and the test that fails on main.

## Checks

| You changed | Before the pull request | Before the merge |
|---|---|---|
| Only `src/ui`, `src/map`, css | `pnpm --dir broadway-and-wall exec tsc -b`, `node broadway-and-wall/tools/ui-slop.mjs`, the page seen at both sizes | `smoke` green |
| Rust, and `--test regress` stays green | your new test, the tests `code.mjs changed` names, and from `broadway-and-wall/`: `node tools/mechanism-audit.mjs --check`, `node tools/rng-audit.mjs`, `node test/rng-discipline.mjs` | `smoke`, both `engine-tests` and `month-work` green. One `pnpm conserve` if a dollar moved |
| Rust, and `--test regress` goes red | the same, and the queue below | the same, always with `pnpm conserve`, on the code you merge |

- **`regress` decides, not your opinion.** Red means five saved months play out differently. If your change was not meant to move the town, that is a bug in it: find it. If it was, name the rule that moved them.
- **A change that moves the town is measured:** the same towns before and after, and main against itself for the noise, as `docs/agents/checks.md` says. A headline number that gets worse goes in the pull request with its reason.
- **Your pull request's own checks leave some out.** The three audits above, `conserve`, `invariants`, `vehicles`, `controls`, `settlements`, `bank-seizure`, `fund-default`, `fund-size`, `owner-contracts` and `city` run on GitHub only after the merge. Run the one or two near your change first.
- After a change under `engine-rs/src/land/`, or in its shared helpers (`fmath`, `fmt`, `rng`, `lib.rs`), run `pnpm engine:rs` and commit `src/engine-rs/pkg/`. That needs the queue too.

## The queue

Two things can be changed by one open pull request at a time: the recorded games (`expected.json` and `work.json` in `engine-rs/regress/`) and the page's own engine (`src/engine-rs/pkg/`). If yours changes neither, skip this.

1. Finish everything else first: code, tests, measurement, review. Open the pull request without the recording.
2. `node broadway-and-wall/docs/many-players/fix/board.mjs join <your pull request>`.
3. Run `node broadway-and-wall/docs/many-players/fix/board.mjs turn <your pull request>` in the background, with the longest timeout. It ends when it is your turn. Start it again if it times out. Build your next change meanwhile.
4. Your turn: merge main in, then from `broadway-and-wall/`: `node tools/regress-record.mjs "#<your pull request>: <the rule that changed>"`. Push. Run `pnpm conserve` while GitHub checks.
5. Green: merge. The queue moves on by itself.
6. Something is wrong and it is not a quick fix: `board.mjs leave <your pull request>` at once. Join again when it is right. Nobody else can merge while you hold the turn.

## Whose file is it

| Files | Whose |
|---|---|
| `month/respond.rs`, `month/signing.rs`, `month/leasingmonth.rs`, `actions/leasing.rs` | W05 first; W06 and W07 start after it and keep to their own functions |
| The leasing pages | W08 |
| Debt and loan pages | W03 |
| `month/insolvency.rs`, `month/maturities.rs`, `month/facility.rs` | W11 |
| Competitors' pages | W14, except `TakePrivateDesk.tsx`, which is W13's with both `takeprivate.rs` |
| The clock, Open items, the top bar | W01, then W16 |
| The Primer (`MiscPages.tsx`) | everyone, only the lines about their own rule |

Anything else goes to whoever's findings name it. You need someone else's file for more than a few lines: ask the manager. In a shared file stay inside your function, add new lines beside the ones they belong with (never at the end of a list), and don't reformat, rename or move code you did not have to change.

Never edit these; the manager does: `TODO.md`, `docs/INDEX.md`, `FINDINGS_MANY_PLAYERS.md`, everything in `docs/many-players/`.

## House rules that decide what a fix may be

Read `broadway-and-wall/CLAUDE.md` first, and `docs/agents/realism.md` before any rule, price or chance.

- No floor, cap, waiting period, dice roll or number picked to get an outcome. The report suggests one for SEIZE-FREE, LENDER-LOT, EXTEND, LANDSALE, TAKEOVER-PRICE-a, NEWSHOPS-a, NEWSHOPS-b, RELIEF-FEE-a and BESTBID-b: build the mechanism that gives the same result (who else would bid, what the other side could do instead).
- A new constant needs its source in a comment, or `mechanism-audit` fails.
- One figure has one source. If two pages disagree, both read the same engine answer afterwards.
- Every dollar goes through the ledger, on both sides.
- The same month on every PC. Anything done several at a time gives the same bytes on any number of cores.
- Months stay as fast as they are. `month-work` fails at 3% more work: look for what repeats before you record a higher number.
- Words on the page follow `ui-revamp/STYLE_GUIDE.md`. Replace a line before you add one. Terms, deadlines and risks are never cut.
- Old saves must load. A new field in `state/types.rs` has a serde default that means "as it was before", stays out of the save while it holds it (`skip_serializing_if`), and has its type in `src/shared/types/engine/types.d.ts`.

**On hold by the owner, not to be changed even if your fix would be easier:** the level of opening rents, sale prices against appraisals, opening land prices, dear offices, "the game is too easy". Telling the player the truth about one of them is fine.

**Never:** selling part of a building, a Manhattan map, new tenant industries, night or lamp light, heirs or ageing, fires or floods, hostile bids for the player, changes to building facades, firms deciding at the same time, anything that must run on the owner's PC.

**Don't break what players liked best:** best and final on your own sale; the Build desk showing what each floor adds or loses; a loan test that warns months ahead with the exact sum; the default page with every way out side by side; several tenants after one space, with their books a click away.

## Traps everyone meets

- One added or removed random draw re-rolls the whole town and looks like a big change. A new draw gets its own stream in `RNG_CHANNELS`.
- Rents, costs and values are written twice: `month/rent.rs`, `month/value.rs`, `month/tables.rs`, and `land/value.rs`. Change one and land is priced on the old rule.
- Competitors and the player share most rules. Check who else calls a function before you change it: `code.mjs <name>`.
- Letters, news and errors the engine writes are stored in saves, and some code reads the words. Search `src`, `engine-rs`, `engine-gd`, `test` and `tools` for a phrase before you change it.
- `RS_TYPED` and `RS_QA` point tests at an engine built earlier and say nothing when it is old. Leave them unset, or build again.
- After editing a state object in a test script, call `E.touched(g)`.
- A plain `cargo test` skips every file in `engine-rs/tests/`.
- `HANDOFF.md` has the rest. Read its section 4 before your first engine change.

## Message the manager only for these

Use `send_message` with the session id from your first message. One short message each time.

- Your package is finished.
- You need a file or a function another worker owns.
- An honest fix would break a hold or a house rule, and you found no mechanism that avoids it.
- A check is red for a reason that is not yours, or something has run twice as long as it should.

Everything else: decide, and write the reason in the pull request. Don't ask the owner anything.

## Finished

When your last pull request is merged, check your keys with `board.mjs W05`, stop every program you started, and send the manager one message: what is fixed, what is closed, what is left. Then stop. Don't start other agents, don't look for more work, and don't wait for the others.
