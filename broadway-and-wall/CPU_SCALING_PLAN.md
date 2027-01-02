# Every PC, from average to powerful (the owner's standing plan, 2026-12-17)

Owner: *"I want to consider this game being used on average CPUs by other people in the future while maximizing the
usage for powerful CPUs."* Every change to the engine, the month, the desktop app or its graphics follows this.
Measurements behind it: `CPU_USE_REPORT.md`.

## The rule

**The same game on every PC, only faster or slower.** A month is byte-for-byte the same on 4 cores and on 16, so a
save, a replay or a seed never depends on the machine. The simulation never does less work on a weak PC.
Graphics may scale freely: they are pictures, not the game.

## How

1. **Waste first, on one core.** An average CPU has a fraction of a big one's cores but nearly its speed on one.
   Every waste removed helps every player equally, so it comes before any threading. Profile the native month
   (`month-bench`, `CPU_USE_REPORT.md` section 13) and remove lookups that walk lists, rebuilt indexes and needless
   copies. No game number changes: `cargo test --release --features typed-state --test regress` and 12 or more months
   of the Great City, fingerprint for fingerprint against the main you branched from, prove it.
2. **One worker pool, sized to the machine.** The engine reads the core count at start-up and runs parallel work in
   many small pieces (Rust: a pool such as `rayon`; each engine thread keeps its own `thread_local!` state). Pieces are
   combined in a fixed order, so the answer is identical whatever the pool's size. Every parallel step gets a proof
   that runs it on 1 thread and on N and compares the bytes.
3. **Leave room for the rest.** The pool leaves one core for Godot's drawing and one for the panels (WebView2), so a
   4-core PC does not stutter while a month runs. The month played ahead (lane 1, `simClient.ts primeNativeAhead`)
   runs only when a core is spare.
4. **Graphics adapt.** First start: a short test picks the quality level; the player can change it. Traffic and
   crowd counts follow the level. The live city is capped at the screen's refresh (`shell.gd _apply_pause`).
5. **Measure both ends.** `bench.ps1` gains a flag that holds the game to 4 cores (Windows processor affinity), so
   one run on the owner's PC measures an average machine as well as the full one.

## The order (update as each lands)

| step | state |
|---|---|
| Fixes 1-5 of `CPU_USE_REPORT.md` (frame cap, two slow steps, month ahead, JSON off Godot's thread, state kept held) | done, PR #1528 |
| Single-core clean-up round 2: string compares (~14% of the month) and `JsMap::set`'s index walk (~8%) | done: ~8% off the month (desks' lead districts and owner set, `JsMap::set` place by binary search) |
| Round 3: a late state profiled (the native month holds from year 5); broker remembered, households on FxHash | done, ~8% (report section 10) |
| Round 4: city loans indexed by obligor (`holder_of`, `desk_sums`, `rows_of`), `bills_of`, `pow`/`exp`/`log` | done (report section 12) |
| Round 5: owner of a deed looked up, not searched for; leaner key index; remembered bands and powers | done, about a quarter off an early month and a sixth off a late one (report section 13) |
| Round 6: the worker pool (`month/lanes.rs`), bids, reviews, desks, marks and the household sums shared out over it, 1 core = N by test | done, an early month 60% shorter than round 4's on 4 cores (report section 14) |
| A new city's opening (the twelve years before the player and the opening market): the street search keeps what it read of a building until that building's roll changes, the firm reviews read each firm's room and reserve once | done, #1768 and the PR after it: Great City about 120 s to 13 s on a 4-core cloud machine, same state to the byte |
| Round 7: work done twice inside a month: loans, plans and jobs by firm; a desk's sheet and its quotes; the land market; the household register, the tape's review and small firms' months on the lanes | done, a month at year 5 about 30% shorter than round 6's on 4 cores (report section 18) |
| The page's side of a month: big fields of the state parsed when first read, the street's signs sent after the paint | done, a month played ahead lands in 55 to 82 ms instead of 185 to 251 (report section 19) |
| A Year or Skip click starts from the months the engine played while the player read (up to its stop, 12 at most) | done (report section 20) |
| No month ahead is played twice: each waits in the engine until it is on screen, and a third thread writes the texts | done (report section 21) |
| Round 8, first part: what every height tried on a lot reads alike is worked out once a lot | done, a land price takes about half the time (report section 22) |
| Round 8, second part: the firms' turn, the household register, the tape's review, the street's month and the city's growth read on all cores and write in order | done, the part one core plays alone about half as long (report section 23) |
| The Windows engine's own allocator, and instructions of any PC Godot runs on | done, a month about 15% shorter (report section 24) |
| Round 9: bids that ask only what settles them, the street's rolls, the household register, the firms' reviews and the land market with less work; lanes stay awake for the next batch | done, a month about a fifth shorter (report section 25) |
| The Windows engine laid out by a recording of played months | tried and dropped: the compiler never got through one unit; on Linux it gains 7% on one core and 3% on four (report section 26) |
| The lenders' work of PR 1917 won back, and a count of a month's work on every engine PR | done, #1920, #1934, #1951, #1954: a quarter less work a month (report sections 27 to 29) |
| The page's share of a month: a month's big fields cross when they are read | done, #1947: a third less of the page's thread |
| A firm's loans found without walking the city's book | done, 4% on four cores (report section 30) |
| A long game's late months: a firm handing one building back asks from the weakest up, not all of them | done, 12% at year 40 (report section 31) |
| A July with firms looking for one to buy: every board's quote worked out once, on all cores | done, one such month from about 6 s to 1.3 (report section 32) |
| Loan quotes tested once at the limit that decides them; a lot's land price and best scheme worked out once a month; rounding without the long sum | done, 13% to 14% less work a month at year 5 of the largest town (report section 33) |
| The page's share of a click: a decision brings back the records it changed, one order for many buildings is one message | done, #2017: a purchase 30 KB back, not 5.3 MB (report section 34) |
| The next month read by the page, and asked what the open page asks, before its click | done: a month click in the largest town about a third of what it was (report section 35) |
| Opening a save and starting a town: nothing sent, read, cut or built twice, the town cut while the menu shows | done: a 30-year Great City opens in little more than half the time (report section 36) |
| Godot builds the town on three threads, split by kind: streets, buildings, and the scene on the main one | done: about a third less time, the same city on 1, 2 and 4 cores (report section 37) |
| The economy changes of December 25 won back: a broker's question stops at the first buyer, buyers' money read once for a firm's sales | done, #2050 and the change after it: a quarter less work than before them, level with December 24 on one core, 3% to 5% over it on eight (report section 38) |
| Lot, borrower and lender names packed into numbers; the city's loans indexed by borrower in a second map; a talk's sides as an enum; only a month's text differences sent to the page; one codegen unit with fat LTO; the lender that could lend the most asked first | tried and left out: nothing beyond the noise, or more work than saved (report sections 28, 30 and 31) |
| A late game's wait on one core: settling the tape copied its own list for each seller, private credit appraised the town alone | done, #2059: a month at year 30 is 9% shorter on one core, 14% on four and 7% on eight; a new town is where it was (report section 39) |
| A lot's heights judged on five numbers, renters' looks and loan tails several numbers at a time, the register's columns typed, a building's income read once for all its conditions | done: 14% to 18% less work a month (report section 40) |
| What Market asks of the rows in view, asked of every listing of the next month before its click | done: a click with Market open draws in about 0.2 s, not 0.3 to 0.4, at year 21 of a Great City (report section 41) |
| The start of a big town: every building's asking price added up each lender's loans again, and a copied lot table counted the town again for each building asked about; what is on each lender's desk is added up once a pass, the lot table is read where it stands | done: on 4 cores a 10,000 lot town opens in 48 s, not 79, a Great City in 16, not 20; a month 11% shorter on a Great City, 19% on 10,000 lots; the same game byte for byte |
| A broker's price for a building: the second best bid is found with an early stop, not by asking every firm its bid in full | done: 5% less work a month at year 1 of a Great City, nothing gained by year 30 (from f5b879c) |
| A month's work cut again after the loan, closing and large-buyer changes: a loan sized from two sides, a building's cap rate place read once, the year's sales listed once, a plan's years four at a time, a sale's yearly return in a seventh of the looks, renters' looks that stop early, private buyers' facts worked out once, own sites read without listing the tape, a signed deal looked up and not looked for, and smaller ones | done: 31%, 26% and 24% less work a month at years 1, 10 and 30, 13% to 14% less time on four cores (from f5b879c, report section 42) |
| News put away as a month lands, or a news card closed: kept beside the game, not taken out of it, so the months played ahead stay good | done: that click drew in 0.13 s, not 10.3 s, at year 30 in the cloud's browser (report section 42) |
| Firms' appraisals kept from step to step; the year's sales kept while the cap tape stands still; a site read in full only where clearing pays; a renter's later looks from a list kept up to date; a fund raise reading only the savers it reaches; the scheme a lot would carry kept beside its price (#2306); the buildings a firm plans to rebuild appraised on every core; rent rolls read on the page before the click | no: under 2%, or the key costs as much as the work (report section 42) |
| A star, a buying rule or a Build desk step keeps the months played ahead, since no month reads them | open |
| What one core still plays alone is spread thin (report sections 39 and 42 have the list): the household register, the month's closings one after another, the firms' turn | open |
| January appraisal reads, loan screening, rental searches and bridge encoding | [Great City replay and allocation guard](LATE_MONTHS.md) |
| `bench.ps1 -Cores 4` | next |
| Graphics quality picked by measurement | later |
| Firms decide at the same time (`ENGINE_SPEED_OPTIONS.md` option 2; ~1.5x on many cores) | no (owner, 2026-12-22): it changes how games play out |

## Measured on the owner's PC (9800X3D, RTX 5070 Ti; bench.ps1, 2026-12-17; before PR #1528's fixes)

Great City x Metropolis, native engine, run seed 777. **The month slows as the game ages:**

| stretch | per month |
|---|---|
| first months | 10.0, 7.1, 7.0 s |
| a year (7 months) | ~6.8 s |
| a 36-month skip | ~7.0 s |
| the next two years | ~8.0 then ~8.4 s, still climbing |

- While a month runs the city draws at 11-15 fps; the worst frames were 450-630 ms a month (1,585 ms in the year
  run): the state's JSON on Godot's thread, removed by PR #1528 (fix 4).
- The page's `signs` message grows with the buildings and shops: 22-29 ms of Godot's time at first, 58 ms after a
  year, 124 ms after the skip.
- WebView2 memory climbs from ~0.5 GB to 4-5 GB within a few months, then garbage collection drops it to ~1.3-1.6 GB,
  and it climbs again: the page's per-month state copies (cut by fix 5, the state kept held).
- Godot's process: ~7.5 GB once the city is built, 10-10.8 GB at ultra, steady during months.

So the costs that grow with the game's age come first: profile a late state (year 10+), not only year 1, and re-run
`bench.ps1` after PR #1528 to see what fixes 2, 4 and 5 removed.

## Not done, and why

- Land prices on helper threads: measured at ~2% of the native month (Rust prices land far faster than TypeScript
  did). Not worth a thread.
