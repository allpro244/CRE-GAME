# Fifteen years, and what the page did not say

27 December 2026. Four games on the real page (Chromium, native engine, no 3D map, not the Windows app), then the same pages on the new build.

**Played by a script, not by hand.** It clicked the page's own buttons: it bought at the asking price, signed what it could and accepted what it was offered. So it shows what comes up and what the page says, not what a careful player would feel. The year's end, the Record, Books and Standing orders I looked at myself.

| | Town, first | Great City, first | Town, second | Great City, second |
|---|---|---|---|---|
| Start | $2.5M | $10M, 2 buildings | $5M | $10M, 2 buildings |
| Reached | May 2009, broke | February 2015 | February 2015 | February 2015 |
| Net worth | under zero | $6.2M | $10.3M | $20.2M |
| Build | before | before | with the record | with the record |

## When I wanted to know why

| Game, month | What the page showed | What had happened | Now |
|---|---|---|---|
| T1, Jan 2002 | Net worth down $871K | January's appraisals | Books and the top bar: values, by building, with the appraiser's reasons |
| T1, Jan 2004 | Up $1.03M | The same | The same |
| T1, Dec 2006 to Dec 2007 | From $3.12M to $479K, a step at a time | Failed loan tests, then creditors took a building | The year's end names the buildings, and the tests coming |
| G1, Dec 2002 | Down $2.52M the month after an offer was taken | Four buildings sold in one click, for $2.27M less than they had cost | "Sales against appraisal", and each deal from purchase to sale |
| T2, Feb 2015 | Down $1.79M | Three buildings sold for $6.72M, under January's appraisals | The top bar's card says it in one line |

## The same chore again

Great City, first game: 182 letters from tenants in 15 years, the most common card by far.

| Chore | Now |
|---|---|
| Renewals | Signed by a standing order at the share of market you set |
| Parts due | Replaced when due, up to a cost you set |
| Cash swept to the line of credit | It always was. You can now keep more of it back |
| New leases | Auto-lease, which was there. Standing orders shows it and links to it |

## What the standing order on renewals does

Ten leased buildings for five years, Town, seed 12007 (`test/standing-orders.mjs`):

| | Signed | Left to answer |
|---|---|---|
| No order | 0 | 12 |
| At 90% of market | 6 | 9 |
| The same, countering once at market | 7 | 7 |

Many tenants open lower than 90%, so many letters still come. One town and one seed, and the engine of the day before gave 4 and 6 signed: it shows the order works, not how much it saves.

## Still wrong

- A package offer that cannot close comes back for ever: Great City, second game, June 2011, five buildings at $18.86M from Meridian Yield Group. Accept, Close sale, and the same card again, 49 times. Not traced; the offers were outside this work.
- Buildings shared with a fund, a partner or investors: the split adds up, but the part put down to partners or the fund was not checked against another figure. No game here had a shared building.
- The deals leave out sales with no full record of their own (fund buildings, buildings pooled in one loan), and say how many.
- The engine keeps the last 200 sales. A longer career loses its earliest deals.
- A save from before this has no split for the years already played.
- An imported file is named "imported" and its own name, so the message reads "Imported as imported ...".

Pictures: `ui-revamp/shots/career/`, each at 1920 and 1280.

![Record](../ui-revamp/shots/career/record-1920.jpg)
![Year's end](../ui-revamp/shots/career/year-1920.jpg)
![Standing orders](../ui-revamp/shots/career/orders-1280.jpg)
