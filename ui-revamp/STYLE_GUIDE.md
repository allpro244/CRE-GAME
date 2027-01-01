# Interface style guide

The interface should read like software a brokerage or REIT uses every day. This page covers every word and every
screen: panels, letters, news, errors, engine text, menus and labels in the city.

**The test for every word: delete it. If the player can still make the decision, it stays deleted.**

## Words

1. Labels are 1 to 3 words. Buttons are a verb, or a verb and a noun: `Sign lease`, `Counter`, `Refinance`.
2. Number first, then its limit: `DSCR 1.18x, min 1.25x`.
3. No subtitle that repeats a title. No explaining a panel, no tips, no verdicts, no restating a figure on screen.
4. A figure appears once per screen, in the table it belongs to.
5. Letters, news and replies sound like the broker, lender or tenant who sent them. Short, specific, no narrator.
6. Never: em or en dashes, emoji, rhetorical questions, "not just X but Y", threes for rhythm, one line drama, vague
   praise (robust, seamless), notes about how the game works.
7. **Never cut** prices, terms, deadlines, penalties, risks, what cannot be undone, or why a button is blocked. Shorten.
8. A hover defines a term or says why a button is disabled. Nothing else. Cut text does not move into a hover.

## Format

| Thing | Write |
|---|---|
| Money | `$12.4M`, `$840K`, `$52.10/sf` |
| Offers, bids and counters | `$1,176,400`, in full: two that round alike can be thousands apart |
| Percent, multiple | `6.25%`, `92% leased`, `1.18x` |
| Rate change | `+25 bps` |
| Date, length | `Mar 2031`, `7 yr`, `18 mo` |
| Area | `48,200 sf`. `GSF` or `RSF` where both appear |
| Range, no value | `5 to 7 yr`, blank cell or `None`. Never a dash |
| Case, spelling | Sentence case. US spelling |

## One term for one thing

| Use | Not |
|---|---|
| LOI | letter |
| TI, LC | fit-out, commission |
| OpEx, real estate taxes | running costs |
| Debt service, DSCR | loan payments, coverage |
| Apartments, units | flats, homes |
| Leased, occupancy, vacancy | let, unlet, fullness |
| Asking rent, market rent, in-place rent | market ask, what it earns |
| Lease expirations, WALT | leases ending, average years left |
| Going-in cap, exit cap, stabilized value | yield today, worth once let |
| Asking price, offer, counter, best and final | sticker, final number |
| Term, amortization, balloon, IO, recourse | paid back over, owed at the end, personally liable |
| Unsolicited, off market | unasked, cold |
| Available credit, cash sweep | line left, spare cash kept |
| Called, uncalled, DPI, TVPI | paid in, left to call, back per $1 |
| Build-to-suit, GMP, GC, anchor | built for one tenant, guaranteed price, the builder, main tenant |
| G&A, portfolio, city, competitors | firm overhead, book, town, rivals |

Names of people, firms, tenants and streets stay as they are. The engine matches on some of them.

## Glossary

One list, `src/ui/Glossary.tsx`, for every screen. An entry is the full name plus the formula or one short line.

> `DSCR` Debt Service Coverage Ratio. NOI / annual debt service.

- Needs a hover: DSCR, LTV, LTC, IRR, cap rate, TI, LC, NNN, CAM, WALT, PSF, GSF, RSF, FAR, OpEx, LOI, IO, GMP, GC,
  DPI, TVPI, NAV, REO, CMBS, SOFR, G&A, debt yield, yield on cost, cash on cash, bps, recourse, balloon.
- No hover: NOI after its first use on a screen, sf, yr, mo, LLC.
- Mark: thin dotted underline, everywhere. No question mark icons. Opens on hover and keyboard focus, above the
  word (below when there is no room), never over its number.

## Look

1. Tables over cards. Numbers right aligned, tabular figures. No card inside a card.
2. Color means gain, loss or warning.
3. No gradients, glows, colored side stripes, pill badges, decorative glyphs, oversized headings or idle space.
   Exception: the red, amber and gray distress tags on the For sale list stay. Their color carries meaning.
4. Five sizes of type and two weights: see Type.
5. One solid button per decision, the rest outlined. One table style, one input style.
6. Check at 1920x1080 and 1280x720.

**Two looks, one switch** (Settings, Look: New or Before; `src/ui/look.ts`). The rules above and the sheets hold for both. The
new one, Late Edition, is `src/ui/system/late.css` alone, every rule of it under `:root[data-look="new"]`, so "Before" stays as
it was; `test/look-switch.mjs` keeps them apart. Build a panel from the tokens and the shared pieces and it is right in both.
What the new one adds: two kinds of surface, the page (flat, light) and ink (the bar, the menu, what stands over the town, the
same in light and dark); a shade in place of an outline for a button; a line over a block in place of a box round it; and the
town, awake under the mouse, beside every page. No printed dots, no imitated paper, metal or wood. The old look goes only when
the owner says the new one stays.

## Type

One face, Inter. Digits are all one width, everywhere, without asking. The new look has two: Public Sans for every figure and
label, Source Serif 4 (`--font-head`, only in `late.css`) for the game's name, a page's name (`--fs-page`, 44) and headings.

| Token | px | Use |
|---|---|---|
| `--fs-small` | 12 | Labels, table heads, the line under a figure |
| `--fs-body` | 14 | What is read and pressed. The rows of every table; 12 only where more than eight columns have to fit a window of 1366 or less |
| `--fs-head` | 16 | A block's heading |
| `--fs-large` | 20 | A figure that leads where 24 does not fit |
| `--fs-title` | 24 | A page's title and its key figures |
| `--fs-note`, `--fs-text` | 12, 14 | Shared pieces that also stand on the map: inside a page they are 14 and 16 |

`--fw` (400) for text, `--fw-strong` (600) for headings, totals, buttons and what is chosen. No third weight, no other size:
set size, color or space apart instead.

## Icons

Lucide thin lines, drawn by `Icon` in `kit/Icon.tsx`. They go in three places and nowhere else:

1. The six desks in the menu.
2. A box that searches: `SearchBox`.
3. A button that opens a list: the arrow, which `Menu` and every `select` carry already. Not "+2", which says what is behind it.

An icon never stands without its word. Not beside a figure, a heading, a warning or an ordinary button, and none on the menu's
foot. A new one is added to `SHAPES` from Lucide, never drawn or taken from another set. The new look's six desks are the filled
shapes of Phosphor (`DeskMark`).

A typeface, icon, package or crate that ships goes on the Credits (`src/ui/TitlePage.tsx`), and `node tools/licenses.mjs`
collects its license.

## Spacing, lines and corners

| Step | Use |
|---|---|
| 1, 2 | A nudge between a figure and its label |
| 4 | Above and below the text of a row, a button or a box to type in |
| 8 | Between things that belong together: two buttons, an icon and its word. The sides of a button |
| 12 | Between two controls that do different things. Inside a card |
| 16 | Between two blocks of one subject |
| 24 | Between two subjects, and the sides of a page |
| 32, 48 | Between the parts of a page |

- A line is 1 px `--border`; 1 px `--border-strong` round what is pressed or typed in; 2 px for what is chosen.
- One corner, `--radius`. A dot is 50%. No pills.
- Small buttons, boxes to type in and lists to pick from are `--control` high, so a row of them is level.
- Space first, then a line, then a box. One box deep.

## Each element

| Element | Class or piece | When |
|---|---|---|
| Main action | `.btn.btn-buy` | One a decision |
| Button | `.btn`, `.btn-sm` in rows and tables | Everything else that acts |
| Selling, ending, what cannot be undone | `.btn-sell`, `.btn-danger` | Names the cost, or asks first |
| Quiet button | `Menu quiet` | The same button on every row: underlined words |
| Menu | `Menu`, `ColumnsMenu` | Rare controls and switches |
| Link | `.tb-link`, `.linkish` | Opens a page or a desk |
| Tabs | `.desk-tab`, then `ViewSwitch` | Two levels at most |
| Key figures | `KeyFigures` | The top of a page, four at most |
| Table | `.tb`; `.tbl` where rows open something | Lists to compare |
| Closed row | `useRows` (`panels/file/rows.tsx`) | What is behind a desk's one answer: shut at first, its own answer in its head |
| Warning | `OneWarning` | One on a row or card, then "+2" |

**What can be pressed looks it:** a box or an underline. Nothing else is underlined, but for a dotted line under a term the
glossary has.

`node tools/css-scale.mjs` (in `smoke`) fails on a value off the scale, a third line width, another corner, and a colour name that
does not exist, or a size, weight or face of type that is not a token. A line that has to stay carries `scale-ok: <why>`.

## Before and after, from the buying page

| Before | After |
|---|---|
| What does it cost? $7.17M agreed price | Price $7.17M |
| How full is it? 100% occupied KNOWN | Occupancy 100% |
| Drag the handle or type to set your price. | *(deleted)* |
| You paid a deposit of $107K. It is not refundable. Choose a loan and pay the rest by May 2001, or the seller keeps it. | Close by May 2001, 2 mo. Deposit at risk $107K |
| 10 year loan, floating rate, interest only for 1 year, then paid down over 30 years | 10 yr floating, 1 yr IO, 30 yr amort |
| 5.42% interest, coverage 1.35x (1.68x while interest only) | Rate 5.42%. DSCR 1.35x, 1.68x IO |
| Fuller than usual (100% let, usually 95%), until leases end in 3.3 years on average | 100% leased, stabilized 95%, 3.3 yr WALT |
| Show 2 loans you cannot get, and why | Show 2 declined |
| What it could earn once full, or what the lot is worth cleared, is for you to judge. | *(deleted)* |

## Before changing a phrase

Search `src`, `engine-rs`, `engine-gd`, `test`, `tools` and `prototypes/street-block` for it. Some code reads the words on
screen: `src/godot/benchClicks.ts`, section jumps in `RightPanel.tsx`, `purchaseTerms.ts`, `tools/playtest.mjs`. Change the
reader in the same PR. Engine text is stored in saves, so it also needs one `pnpm conserve` and re-recorded results.

## The check

`node tools/ui-slop.mjs` (from `broadway-and-wall/`) runs in `smoke`. It fails on dashes, emoji and glyphs, banned
phrases, and acronyms the glossary lacks. Wording from before the check is counted in `tools/ui-slop-known.json`, by
file; `--list <path>` shows it, and `--record` after a clean-up makes the list shorter. A line that has to stay carries
`slop-ok: <why>`.
