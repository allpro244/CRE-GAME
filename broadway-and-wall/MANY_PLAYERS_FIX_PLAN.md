# Fixing what 24 players found

The plan for the one session that manages it (28 December 2026). 169 findings (`FINDINGS_MANY_PLAYERS.md`), 18 packages, one worker for each in its own cloud session. The manager writes no game code.

## Who does what, and who goes first

**First, 12 together:**

| Package | What | Findings | Worst first |
|---|---|---|---|
| W01 | Clock and Open items | 12 | Next decision runs years past letters, notices and recessions |
| W02 | The buying page | 11 | the loan page hides the lender's minimum and opens on the dearest loan |
| W03 | Loan pages | 14 | a double click takes a second loan; a foreclosure's bill is never explained |
| W04 | Selling a building | 12 | the broker's best bid can be wildly wrong |
| W05 | Renewal letters | 7 | when a tenant leaves, open letters point at the wrong tenant |
| W09 | Repairs, cost and tax | 8 | a renovation's gain never shows in Value; losses never lower tax |
| W10 | The Build desk | 7 | opening dates leave out 19 months of approval; Best size names losers |
| W11 | Lenders and creditors | 8 | creditors take a debt-free building for 1% to 4% of its appraisal |
| W12 | Funds and your record | 11 | a fund raise that fails at closing just vanishes |
| W13 | Buying whole firms | 9 | a firm one month late on its loans sells for 5% of its price |
| W14 | Competitors' pages | 9 | firms that paid out, merged or retired all read "Failed" |
| W15 | Owners, sellers and competitors' money | 11 | main's red check first (`invariants`: a lot asked at half its value), then best and final that ends nothing |

**Then, as places free up:**

| Package | What | Findings | Starts after |
|---|---|---|---|
| W06 | Renewal bargaining and flats | 8 | W05, same files |
| W07 | Tenants in trouble | 8 | W05, same files |
| W08 | Leasing pages | 11 | W05 |
| W16 | Books, top bar and market pages | 17 | W01, same bar |
| W18 | Long goals and the January review | 1 | W01 |
| W17 | Small screens and setup | 5 | W01 |

`docs/many-players/fix/plan.json` holds every package's findings and branch. One finding waits for another across packages: APPRAISAL-GAP-a (W02) and APPRAISAL-GAP-b (W13) come after BESTBID-a (W04).

**At once: 12, never more than 14.** GitHub runs 20 checks at a time and an engine change takes 5, so more workers would only queue.

## Starting a worker

`create_session` with title `Repair W05 Renewal letters`, `source_url` this repository, `outcome_branch` from `plan.json`, tag `repair`, and this prompt:

```
You are repair worker W05, Renewal letters, on Broadway & Wall.
Read broadway-and-wall/docs/many-players/fix/WORKER_RULES.md and do your package: node broadway-and-wall/docs/many-players/fix/board.mjs W05 lists it.
Your branch is claude/fix-w05-renewal-letters. Open your pull requests on allpro244/CRE-GAME against main and merge each one yourself once its checks are green: the owner's rule is that agents merge their own. Merge nobody else's.
Decide what you can and write the reason in the pull request. Ask the owner nothing. Your manager is session <id>.
When your last pull request is merged, send the manager one message and stop.
```

Look at the usage first (`get_session`, `rate_limit_info`): start people only while it says `allowed`.

## While they run

A worker's message, a failed worker or a 45 minute reminder (`send_later`) wakes the manager. Then: `node broadway-and-wall/docs/many-players/fix/board.mjs`, act, start the next package if a place is free, end the turn.

| It shows | Do |
|---|---|
| A package done | archive that session; never wake it again |
| Main's full check red | before anything new: the worker whose change did it cures or reverts it |
| Nothing open and the worker idle | one message; idle again at the next look: replace it on the same package, with a new branch |
| Someone holds the queue for over an hour | one message, then `board.mjs leave` for it |
| A worker wants a file that isn't its own | yes for a few lines, else it waits for the owner of the file |
| A worker wants to break a hold or a house rule | no: it closes the finding with the measurement |

Changes that move the town take turns by themselves (`board.mjs join`, `turn`, `leave`), because all of them rewrite the same recorded games.

## Checked by someone else

When a package is done, a tester who fixed nothing tries every finding again on the page, on two new towns. One tester for three packages, so six in all. What is not cured goes back as one more pull request.

## Finished when

1. Every finding is fixed on main, or closed with a reason, and tried again by a tester.
2. Main's full check is green and months are no slower (`month-work`).
3. `board.mjs report` is written into `FINDINGS_MANY_PLAYERS.md` and `TODO.md`.
4. Every worker and tester is archived. The owner gets one short message: what a player will notice, what was left and why.

Until then the owner hears only of a decision that is really theirs.
