# A newcomer's ten years, twice

26 December 2026. Two games played on the real page by clicking only, knowing nothing beyond what the screen said. The page's faults are fixed in #2074 and the PR that adds this file. Engine faults are in `TODO.md`.

**Short answer.** The buying page and the lease card are clear. What lost me came after a decision: a building that took my last dollar with no word of it, a loan test with two answers, and buttons that led to a page with nothing on it.

## The games

| | Small town (T) | Mid sized town (M) |
|---|---|---|
| Town | Hamlet, New Chadwold, map 31 | City, Cedmouth, map 32 |
| Market seed | 4747 | 8181 |
| Start | $1M, the smallest amount with a button | $2.5M |
| Window | 1280x720 | 1920x1080 |
| Played | January 2000 to October 2010 | January 2000 to September 2010 |
| Ended with | $6.05M | $3.19M |
| Done | 5 purchases, 1 building put up, 1 sale, 8 renewals | 2 purchases, 1 sale, 2 bankrupt tenants, a refinancing |

Chromium with the native engine behind it, no 3D map, not the Windows app. From 2005 on I answered renewals and pressed Next decision, so those years were looked at less closely.

## The ten moments that lost me, worst first

| # | When | What I thought | What was true | Now |
|---|---|---|---|---|
| 1 | T, June 2003. First building put up | "$80K left after" and "$779K today" meant I could afford it | I had $345K in cash. The rest came off the credit line at about 14%, which the page never named. Cash went to $1 and a red banner said "At risk" | Under the button, before the press: "Takes all $782K of your cash and $573K from your credit line at 10.29%" |
| 2 | M, August 2002. First loan test | The building's To do said the December test takes "about $4,115" | Open items said $540K for the same test. The small figure was today's, not December's | One figure, the one for the test's own date |
| 3 | T, March 2000. The month after the first purchase | "Lobby past due, $69K to replace" would show me the lobby | It opened a building whose To do said "None". The buying page had said "due now" in red | The notice opens at the parts. To do says "Lobby due now, $69K" |
| 4 | M, September 2002. First sale | There was no way to list the building | The List button was at the end of a box that scrolled with no sign of it, on a 1920x1080 screen too | It stays in sight |
| 5 | M, December 2004 | I should save $615K for a loan test in December 2005 | That loan was due in February 2005, so the test could never happen. The card for the bankrupt tenant that caused it came second | Tests after the loan is due are not announced. The tenant comes first, then the loan |
| 6 | M, February 2005. Letters for an empty shop | Two tenants wanted two spaces | They wanted the same one. A counter to the first cut the second's deadline from April to that month | "Same space wanted by Marigold Grill, has your counter" |
| 7 | M, February 2005 | An $11.48 rent beat the $11.41 market | The card also said "13% under market" and "Counter at market, $13.15". One is after free rent and TI, the other before | "13% under market net effective ($11.41)" and "Counter at $13.15 rent" |
| 8 | M, June 2002. First empty building | Its To do would say how to fill it | It named only the loan. The space was being cleared for two months and nothing said so | "14,880 sf retail being cleared, ready to lease" and the month |
| 9 | T, January 2000. The first screen | The start card's "Open Market" would show something to buy | "No listings", and nothing else | "None for sale this month", with a link to every building |
| 10 | T, February 2003. Looking for a lot | "0 pencil at asking" was about pencils | It means no lot is worth building on at its price | "None worth building on at asking" |

![Build, before](../ui-revamp/shots/newcomer/build-before.jpg)
![Build, after](../ui-revamp/shots/newcomer/build-after.jpg)
![Parts due, before](../ui-revamp/shots/newcomer/parts-before.jpg)
![Parts due, after](../ui-revamp/shots/newcomer/parts-after.jpg)
![Sell, before](../ui-revamp/shots/newcomer/sell-before.jpg)
![Sell, after](../ui-revamp/shots/newcomer/sell-after.jpg)

## Smaller, also fixed

- I offered the asking price and read "The seller declined $2,833,000 and wants $2,833,000", gap $0 (M, February 2000). It now says the seller will take it, and to press Accept. The engine still answers that way.
- Available credit left the top bar at 1280 wide just when it was paying the bills. Cash flow goes first now.
- "Close" on the Deals page meant finish the purchase. It says "Choose financing", and a contract in Open items opens at its closing.
- A bid showed net proceeds of $237K and not the $728K I had put in. It shows equity invested and the multiple.
- "Stopped: action needed at 205 Cortland St" names the action.
- "Seller's loan is due" on the buying page. "Motivated seller" beside a LOAN DUE tag read as a loan I would take on.
- The lot tile says which use its best size is for. Finished apartments no longer say that LOIs need a signature.
- The start card no longer shows through behind an open page.

## The seven left over from the twenty years

| Left over | Now |
|---|---|
| A new job's staff | "Adds $X/yr of staff until it opens" on the Build page, from the engine |
| Asking rent beside market rent | The net effective stands between them. The Leasing column is "Market rent, net" |
| A loan of 4% of the price | Loans under 10% of the price are behind the link with the declined ones |
| "N more waiting" over the messages, "First purchase" over a card | The count is at the foot of the window. A milestone waits until the cards are gone |
| Lot names cut | A lot's tag stands in the income columns it has no figures for |
| A lost deposit the fund paid | "Paid by your fund" |
| "about $0.4M", "the Jessamine Estate" | "$400K", "The Jessamine Estate" |

## Left as it is

- **Next decision passes years with money idle.** In M it ran 27, 26, 21 and 31 months with $0.5M to $1.3M in cash. Ten years held fewer than 20 decisions. It was the dullest part, and a reminder of idle cash was taken out on purpose earlier.
- **Three limits in one line of loan terms** (71% in the table, "Max LTV 79%, then 10% less", covenant 82%). All three are true. I read it three times.
- **The replacement rows** ("Condition 50 to 96, building 45 to 52. rent +5%, due Dec 2003, 3 mo") take practice.

**Worked well:** the lease card, the sale result, the refinancing table, the market study with "Use market figures", and the best and final round.
