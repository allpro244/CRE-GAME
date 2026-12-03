# Property file desks: the concept

2026-12-02. For the property file (src/ui/panels/file/; the only file for owned deeds since 2026-12-03). The full list of what the old desks do is `DESKS_CHECKLIST.md`.

Tile names are plain (owner, 2026-12-03): Value, NOI, Occupancy, Rent vs market, Debt, Building; on land, Zoning and Land value.

## The problem

The six desk buttons open the old desks in a drawer over half the screen: one long scroll of small text. It is out of place, overwhelming, and hard to find anything in.

## Three ways to do it

**A. Ask the building a question (picked).**
The six answers across the top are already the six things an owner cares about. Make them the doors. Click an answer and the card beside the building shows the few levers that move that answer. Each lever is one line (its name, where it stands). It opens in place: the control, what the change does before you make it, one button. The building and the calendar react: they recolour for the question, and they light up or sketch what a lever would change. No drawer, no tabs, no desk buttons.

**B. Plan mode.**
One switch turns the whole file into a sandbox. Change anything anywhere, watch the six answers move, then commit the lot. Dropped: most actions cannot be batched honestly (each has its own quote that moves once another is made), and it hides single quick jobs behind a mode.

**C. Command bar.**
Type "raise the ask" or "refinance" and get one small sheet for that job. Fast for someone who knows the game; shows a new player nothing. Dropped as the main way in. Could be added later on top of A.

## Why A

- Nothing new to learn: the questions are already on the page and already loved.
- Each question holds seven levers or fewer, so any control is two clicks away and never a scroll.
- The building stays on screen the whole time, so a change is seen where it lands.
- It shows what a change does before you commit, using the engine's own figures with one setting swapped. It never forecasts: an ask shows what the empty space pays at the ask, not when it lets.

## Where everything goes

| Answer | What opens | Old desk it replaces |
|---|---|---|
| Occupancy | Asking rent, letters of intent, smallest lease, listing broker, ready-built suites, empty floors, empty the building | Rent roll & ops (done) |
| Rent vs market | Asking rent, early renewals | Rent roll & ops (done) |
| NOI | Service level, property tax and appeal, who pays the rent (then the statement) | Rent roll & ops (done), Money |
| Building | Capital plan, one-off works, gut renovation (then convert, build, site, assemble) | Rent roll & ops (done), Convert / build, Site |
| Debt | Refinance, pay down, cure, cap, workout, as steps on the debt | Money |
| Value | Sell as a guided flow: price, list, bids, close. Stakes and leasehold beside it | Sell |

History becomes the past side of the lease calendar.

Things about one tenant or one empty space stay on that tenant or space: click it on the building.

## Order of work

One small PR each: leasing and operations first (the first four rows above), then debt, then selling, then build and site, then history. Until a desk is redone its old drawer stays, reached from its answer and from a plain button.

The build desk is to be the showpiece (owner, 2026-12-03): fascinating and outright cool, and still intuitive and practical. It gets its own short concept note before any code.
