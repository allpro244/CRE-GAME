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
4. Type 11, 12, 13, 15, 20. Text inside a page is one step larger: 12, 13, 14, 15, headings 17 and 20. Spacing 4, 8, 12, 16, 24. Radius 3. All from `src/ui/system/tokens.css`.
5. One solid button per decision, the rest outlined. One table style, one input style.
6. Check at 1920x1080 and 1280x720.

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
