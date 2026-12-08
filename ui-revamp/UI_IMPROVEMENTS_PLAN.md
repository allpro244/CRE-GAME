# UI improvements plan — six pieces of work

Written 2026-12-07, after the property file's tabs got the big panel (Value,
NOI and Debt draw on the stage; PR 967). Read from a real save at 1440×900:
the map with its docket, Portfolio, Market, Deals and the property file.

## The bar every PR has to clear

**The owner's four words: beautiful, creative, intuitive, practical.** All
four, every time. In practice:

- **Beautiful.** It is a calm, finished page in light *and* dark. It follows
  one type scale, the existing tokens (`--ink`, `--ink-dim`, `--teal`,
  `--gold`, `--danger`, `--pf-*`) and one spacing rhythm. Nothing is cramped,
  nothing wraps mid-word, and no row is taller than its neighbours for no
  reason.
- **Creative.** Show the decision, not a form about it. A price is a line you
  drag. What you walk away with is a curve. A loan is a balance falling
  towards its balloon. Before adding another table, ask what picture would
  let a player *see* the answer.
- **Intuitive.** A player who has never read the docs can act. The thing you
  look at is the thing you click. The verb sits next to the number it changes.
  You can see what an action will do before you commit to it.
- **Practical.** Each piece saves clicks or scrolling on a decision a player
  makes often. It is measured before and after, and it ships as small PRs.

## The house rules underneath (from `AGENTS.md`, `CLAUDE.md`, `CLEANUP_PLAN.md` and the owner's notes)

1. **Classic is the interface.** It is the rail in `TopBar.tsx`, the desks in
   `desks.ts` and the pages in `panels/`. `src/ui/next/` is a parts bin, not
   a place to build: `DataTable`, `Inbox`/`inboxData`, `MarketNext`'s
   `ListingRow` and `Figure` are reused from it.
2. **Every figure is the engine's own, and every button is a store action.**
   One quantity has one answer, so the UI never re-estimates. Arithmetic on
   engine figures for display (a sum, a ratio) is fine. A new *model* of
   anything goes into `src/engine/`, so the player, the firms and the UI read
   the same number.
3. **The player sees only what a buyer could know.** An undisclosed rent roll
   stays an estimate. A rival's floor price is never shown (parity and
   realism).
4. **Numbers first.** Explanations go into hover text. Each number appears
   once. An empty section reads "None" or does not render. An action that
   cannot apply is not shown.
5. **Things move only on click or drag, never on hover** (owner, 2026-12-07).
   Hover may *highlight* and *read out*; it never changes a value. A price
   you set and a counter-offer are separate controls.
6. **Colour has a job.** `--danger` (red) means act now: a breach, cash
   short, a deadline this month, a loss. `--gold` means watch. Everything
   else is ink. Charts follow the dataviz rules: one y-axis, a legend for two
   or more series, a hover readout, labels in ink.
7. **Owner decisions stay.** A swan and the Fed always take the screen as a
   modal. "Line left" stays on the top bar. The property file belongs to
   `panels/file/`.
8. **Fast.** Heavy reads go through `derive()` or `useMemo`. Long tables draw
   only the rows in view. `tools/start-probe.mjs` must not get slower.
9. **One small PR at a time.** Each starts from the latest `origin/main`,
   passes the CI smoke steps, and is checked in a real browser in light and
   dark. Each carries before/after screenshots and the
   words/buttons/screens-long measure from `CLEANUP_PLAN.md` §1.

## Order

| # | Work | PRs | Why this position |
|---:|---|---:|---|
| 1 | Market: a search tool, not a list | 3 | Where every purchase starts; the weakest page |
| 2 | The map docket: an inbox you can act from | 2 | Seen every month of every session |
| 4 | Red means act | 1 | Cheap; makes 1, 2 and 3 read correctly |
| 3 | Deals: lease offers you can compare | 2 | The most frequent decision after buying |
| 5 | Portfolio: trends and "needs you" | 2 | The whole book at a glance |
| 6 | Property file follow-ups | 1 | Finishes the big-panel work |

---

## 1. Market: a search tool, not a list

**What a player meets today.** For sale is one table of 137 rows, 6,890 px
tall (7.6 screens). Addresses wrap, so rows are uneven heights. The only
filter is property type. Nothing says which buildings you can afford, and
you cannot compare two buildings without opening each one.

**What it becomes.** One screen with three parts.

- **A filter strip** of chips and range sliders in one row:
  - type (the chips that exist today);
  - price range;
  - **Within reach**: the engine's own cash to close (`buyQuote`) against
    `spendable(game, parcels).total`, the same test the buy file applies;
  - minimum cap rate;
  - neighbourhood;
  - size;
  - "Hot / distressed only".

  A filter that is on shows its count, for example "Within reach · 41".
  Filters are remembered for the session.
- **The table** is `DataTable`: 30 px rows, sticky header, every column
  sorts, only the rows in view are drawn. Its rows are `MarketNext`'s
  `ListingRow`, which reads `inPlace` and `marketAppraisal`, so the figures
  match the buy file. A tag appears only on a sale that is not ordinary.
- **A map inset** on the right. Hovering a row lights its parcel; clicking
  the parcel scrolls to its row. Hover highlights and nothing more (rule 5).
- **Shortlist and compare.** The Watch star sits on the row. Choosing
  "Compare" with 2–3 starred buildings opens a side-by-side drawer: ask, cap
  at ask, NOI, occupancy, WALT, rent against market, cash to close, and the
  location score, all from `readMemo`. Each column has a "Make an offer"
  button that opens the buy file.

**PRs**

- 1a: the table on `DataTable`, keeping today's columns.
- 1b: the filter strip and Within reach.

  *Done together (2026-12-07).* The tape kept its own columns and cells but
  is now drawn in a windowed scroll: rows are 30 px, the header is pinned,
  and only the rows in view are drawn. Each row is read once a month
  (`readTape`). `ownerAt` (~2 ms a parcel) moved out of the draw. Filters are
  type, Within reach (Any / With a loan / All cash), price, cap, neighbourhood,
  size, and hot & forced. They are kept in browser storage and have a Clear
  button. Within reach and the buy file's cash-to-close bar both read
  `ui/afford.ts` `cashToClose`, the lenders' own `buyQuote`s, which replaces
  the old flat "37% at 65% LTV". Measured at 1440×900: a filter change takes
  ~20–30 ms. "With a loan" takes ~75 ms the first time, because it asks every
  lender for a quote. `DataTable` was not used: the tape's cells (chips, buy
  box, feasibility) did not fit its column model.
- 1c: the map inset, shortlist and compare.

**Done when**
- The page is at most 1.2 screens long.
- The Within reach count matches the buy file's own affordable/short verdict
  on every row (a probe checks this).
- Filtering 137 rows takes under 16 ms.

  *Measured 2026-12-08 (production build, 1440×900, click → commit + forced
  layout, city settled):* median 11 ms, p90 15–19 ms, against 14.6 / 28 ms
  before. Three causes were removed: an inline ref read `clientHeight` in
  every commit, the mini map recomputed styles and redrew every parcel on
  each click, and rows ran `landRead`/`inBuyBox` as they came into view. The
  tail left is the 3D city's GC and WebGL uploads behind the page (software
  GL in the probe). The tape also fits its box now: the address column takes
  what the figures leave, 12 px type below 1366 px.

## 2. The map docket: an inbox you can act from

**Today.**
- `Docket.tsx` covers about a third of the map.
- Text is cut off mid-sentence ("3.8 yrs ·…").
- Every item needs a trip to another page before it can be answered.
- A lease offer that lapses next month looks the same as a rollover notice.

**What it becomes.**
- **Two groups.** "Answer by" holds everything with a deadline, soonest
  first, each with a chip counting the months left (red only at 1 month or
  less). "Worth knowing" holds the rest.
- **The verb is on the row** wherever the store can answer it directly:
  - a lease offer: Accept, Counter… (opens the counter box), Pass;
  - a renewal: Accept, Counter…;
  - rent relief: Grant, Decline;
  - a sale offer: Open (never accepted from the docket; the sale
    confirmation stays).

  The verbs come from `inboxData`'s builders, already written for the
  shelved shell.
- **Readable.** Text is clamped at two lines, with the full text on hover
  and the key figures on their own line.
- **Folds to a strip** ("4 to answer · 3 to know") so the map is free. It
  opens again with one click, and the setting is remembered.

**PRs**
- 2a: grouping, deadline chips, no truncation, the fold.
- 2b: verbs on the row.

**Done when**
- Answering a lease offer takes one click from the map. Today it takes
  three.
- No item text is cut off at 1440 px.
- The docket covers at most 25% of the map when open, and is a 40 px strip
  when folded.

## 3. Deals: lease offers you can compare

**Today.** An offer card is about seven lines of small mono-type text
("NE $20.39/sf (−5% vs market ~$21.45)", "to sign $2,018 · expires Oct
2000"). Nothing says what accepting is worth. Two offers for the same space
cannot be laid side by side.

**What it becomes.** A card of figures with the verbs on one line:
- **Rent against market**: one big figure with a small bar.
- **Effective rent** after free rent and fit-out (the engine's net-effective
  figure).
- **What the lease is worth**: contract rent over its term. Arithmetic on
  the engine's lease terms; if the engine has no function for it, one is
  added to `leasing.ts`.
- **Cost to sign**: fit-out and commission.
- **The building after**: occupancy, and WALT with this lease in.
- A **credit chip** for the tenant (C, B, …) and its industry.
- **Accept · Counter… · My terms · Pass.** Counter opens its own box, as on
  the sale side (owner, 2026-12-07: a price you set and a counter are
  separate).
- **Two offers for the same space** sit next to each other with the better
  figure in each row marked, and one Accept.

**PRs**
- 3a: the card.
- 3b: compare.

**Done when**
- Every figure on the card can be traced to an engine function, written in
  the file header.
- At 1440 px a card is no more than 220 px tall.

  *Measured 2026-12-08:* 215 px (was 230, and 248 for a renewal). The
  renewal's change rides on its chip; the tenant line no longer wraps.

## 4. Red means act

**Today.** Red marks routine readings:
- "40% of rent" rolling within 2 years;
- the largest tenant's share;
- a 51% rent-against-market gap;
- a negative-cash-flow vacant building that is meant to be vacant.

When everything is red, a covenant breach does not stand out.

**What it becomes.** One rule, written into `file.css` and the shared
`.neg`/`.pf-bad` classes:
- **Red** for act now: a covenant breach or cash trap, cash short, a
  deadline this month or overdue, a loss on a sale, money you owe.
- **Gold** for watch: within 10% of a covenant, more than 40% of rent
  rolling in 2 years, one tenant over 25% of rent.
- **Ink** for everything else.

Every red that remains carries a word as well as a colour ("breach", "due
Jul"), so colour is never the only signal.

**PR.** One audit of every `pf-bad`, `neg`, `badge-crit` and `--danger` use,
with a before/after count per page.

**Done when.** On a fresh save at month 6, red appears only where the docket
has an "Answer by" item or the books show a loss.

## 5. Portfolio: trends and "needs you"

**Today.** The table is one line per building with today's figures only. The
trend behind each building is invisible from here, and anything that needs
action is spread across pages.

**What it becomes.**
- **Two trend columns:** NOI and occupancy over the hold, drawn as small
  sparklines from `Holding.hist`. There is no new data; the property file
  already draws the NOI one. Hovering reads out the quarter.
- **A "Needs you" column.** One chip per building from the same
  `buildDocket` source the map uses: lease rolling, covenant close, loan due,
  vacant space. Clicking the chip opens the building's file on the tab that
  answers it (`openProperty(bbl, tab)`).
- **A totals row**, and a small stacked bar above the table showing
  where the value sits by type and by neighbourhood (the exposure block,
  drawn).

**PRs**
- 5a: the trends and the totals row.
- 5b: Needs you and the exposure bar.

**Done when**
- Every chip in Needs you matches a docket item.
- The table still fits 7 buildings in 250 px.

  *Measured 2026-12-08:* rows are 35 px, 7 in 245 px. The book also fits
  its card at 1440 and 1280 px (it had clipped Demand and Score): the address
  takes what the figures leave, one Needs-you chip shows with "+n".

## 6. Property file follow-ups

- **The big panel's figures are doors.** On the Debt stage, the Balloon card
  opens Refinance and the Cover card opens Pay down. On the NOI stage, a
  rent-roll year opens the leases ending that year. A click opens the lever;
  hover only highlights.
- **The To do count is on the tab strip** ("To do · 4"), so a player in a
  tab can see there is work without going back.
- **"Raising the building…"** can sit on the 3D view when switching tabs.
  Time it, then either keep the last frame until the new one is ready or
  fall back to the drawn section after a second.
- **Buy file parity.** A building you are buying gets the same big-panel
  treatment where it helps. The price line is already there; add the
  cash-to-you curve's counterpart, which is what the deal leaves in your
  account and on your line.

**PR.** One.

**Done when**
- Every stage figure that has a lever opens it.
- Switching tabs never shows the loading text for more than 1 second.

---

## Decided (owner, 2026-12-07: "answer the questions on your own")

1. **Act from the docket: yes** for lease offers, renewals and rent relief.
   A sale always opens its file and its confirmation.
2. **Market filters are kept across sessions** (browser storage, a per-player
   convenience), with a visible "Clear".
3. **Gold means watch.** It is the same meaning gold already has (look
   here); red stays for act now.
