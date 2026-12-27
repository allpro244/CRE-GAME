# Why offices were never built (2026-12-27)

**Verdict.** A builder's sum for an office was wrong in two places. Both are cured. Offices now win lots and are started 3.1 times as much in small towns and 1.7 times as much in Great City. Flats still beat them on most sites, because in this economy flats at a good address rent for as much and cost less to build and to let.

## How it was measured

`engine-rs/src/bin/use-sums.rs` plays a town with nobody in it and, on its ten best office sites (the five best empty lots, and the five least built on of the best fifth of addresses, bought at their appraisal and cleared), works out each use at its best height. Four small towns over 24 years and two Great City maps over 8, so good years and bad. `node tools/use-sums.mjs` makes the table. `let-clock.rs` follows every finished building: how much was let when, beside what its builder planned on.

## The sum, part by part, on main (`390fd27`)

2025 dollars, the middle of all looks. Costs are for each gross foot, rents for each rentable foot.

| Great City, a cleared site | Office | Flats | Shops | Sheds | In life |
|---|---|---|---|---|---|
| Best height, floors | 18 | 32 | 2 | 2 | |
| Rentable share | **76%** | 77% | 88% | 88% | Offices over 100% in New York, flats 70 to 75% (1) |
| Rent a year | 88 | 104 | 82 | 38 | Before tenant works and free months a new office asks 64% over the rest (2) |
| Empty when let | 8% | 9% | 18% | 19% | Offices 12.6% |
| Building | 401 | 388 | 261 | 137 | `CONSTRUCTION_COST_FINDINGS.md`: right |
| Fees, clearing, surprises | 93 | 91 | 76 | 48 | |
| Months to let | **22** | 3 | 24 | 20 | See below |
| Letting it: commission, running costs, rent lost | **171** | 22 | 194 | 59 | |
| Loan interest and fees | 37 | 42 | 21 | 8 | |
| Land, with its building | 189 | 120 | 1,406 | 1,348 | |
| Buyers' yield, with property tax | 6.5% | 6.2% | 5.2% | 5.8% | |
| **Earns, of what it must** | **0.76** | 1.16 | 0.48 | 0.20 | |
| Pays, of 90 looks | 15 | 75 | 0 | 1 | |

Tenant works are inside the rent: it is what a lease comes to after them and the free months.

In small towns an office on an empty lot earned 0.53 of what it must and on a cleared site 0.61, flats 0.90 and 0.78.

**What was not wrong.** The rent: new offices sign at 0.72 to 0.89 of the rent planned, so it is not too low (few buildings). Building cost, the loan and the yield are the same rules for every use.

## Fault 1. Offices let against space nobody can rent

A new building was planned to share the town's tenants with all the empty space **and** with the room tenants hold and do not need (`Econ.sublet`). That is 5 to 9% of all offices. In life space offered for sublease averages 1.5% (3), and here no tenant can take any of it. It doubled the time an office was thought to need, and halved the tenants who signed while it was going up.

| Finished offices, 20 small towns, 12 years | Let after 6 months | 12 | 24 | 36 |
|---|---|---|---|---|
| Planned | 17% | 30% | 50% | 63% |
| What happened | 65% | 81% | 83% | 87% |

(15 buildings. The clock for space already standing was right: 16.5 months against 15.5 measured.)

**Cure:** a plan lets against space a tenant can rent. If spare room is ever made rentable (below), it should count again.

## Fault 2. A tower let the British floor at the American rent

An office's rent is for each rentable foot: its tenants pay for their share of the lobbies, corridors and washrooms. The floor was counted the British way, which leaves them out, so a 40 floor tower let 72% of itself. 750 Third Avenue lets 780,000 to 818,000 feet of 761,384 (1).

**Cure:** 15% on the working floor, the least of the 15 to 25% US landlords add (4), and never over the 92% inside the outside walls. A 40 floor tower now lets 81 to 84%. The same rule for a firm, the player and a ground tenant. Buildings that already stand keep the floor they had, so a new office lets a little more of itself than an old one like it.

## What the two cures do

Nobody playing, three runs a map a side, each with every firm's cash moved by $1,000 or $2,000. "Itself" is the range of main's three runs. "First" is fault 1 alone.

| | Main | Itself | First | Both | Change | Luck |
|---|---|---|---|---|---|---|
| **20 small towns, 25 years** | | | | | | |
| **Offices started a year, sq ft** | 1,177 | 984 to 1,461 | 2,013 | **3,613** | +207% | 0% |
| Flats | 61,873 | 59,817 to 63,218 | 62,865 | 60,237 | -2.6% | 29% |
| Shops | 16,411 | 16,086 to 17,060 | 16,624 | 16,124 | -1.7% | 49% |
| Sheds | 28,373 | 27,842 to 28,986 | 29,168 | 30,042 | +5.9% | 2% |
| Offices empty | 8.54% | 8.37 to 8.83 | 8.82% | 8.96% | +0.4 points | 1% |
| Flats, shops, sheds empty | 6.08, 5.02, 5.49% | | 6.05, 5.08, 5.63% | 6.05, 5.11, 5.60% | | 17 to 43% |
| Office rents | $50.6 | 50.3 to 50.8 | $50.3 | $49.9 | -1.4% | 1% |
| Flats, shops, sheds rents | $41.7, 46.2, 12.6 | | $41.7, 45.9, 12.5 | $41.8, 46.1, 12.5 | +0.1, -0.1, -0.8% | |
| Buildings sold, a foot | $272 | 269 to 275 | $270 | $270 | -0.7% | 41% |
| Lots sold, a foot, a town's middle | $33.0 | | -0.1% | -1.0% | | 83% |
| **Empty lots appraised at, a foot** | $69.5 | | +4.2% | | **+7.6%** | 5% |
| Late loans | 0.38% | 0.38 to 0.40 | 0.43% | 0.42% | | 20% |
| Firms failed a year | 2.87 | 2.80 to 2.99 | 2.93 | 2.86 | | 79% |
| **6 Great City maps, 10 years** | | | | | | |
| **Offices started a year, sq ft** | 129,684 | 115,337 to 139,830 | 176,034 | **226,505** | +75% | 3% |
| Flats | 1,180,018 | 1,155,855 to 1,214,728 | 1,225,899 | 1,149,799 | -2.6% | 53% |
| Shops | 162,948 | 159,647 to 166,628 | 156,141 | 158,494 | -2.7% | 41% |
| Sheds | 394,751 | 376,275 to 404,587 | 400,723 | 402,322 | +1.9% | 59% |
| Offices empty | 8.51% | 8.39 to 8.68 | 8.82% | 9.03% | +0.5 points | 3% |
| Office rents | $79.2 | 78.9 to 79.5 | $78.3 | $78.1 | -1.3% | 3% |
| Flats, shops, sheds rents | $48.4, 61.0, 20.0 | | $48.5, 61.1, 20.0 | $48.6, 60.7, 19.9 | +0.3, -0.6, -0.5% | |
| Buildings sold, a foot | $463 | 458 to 466 | $464 | $462 | 0.0% | 94% |
| Empty lots appraised at, a foot | $810 | | +2.4% | | +5.2% | 13% |
| **Late loans** | 0.40% | 0.39 to 0.42 | 0.39% | **0.49%** | | 3% |
| Firms failed a year | 9.74 | 9.55 to 9.88 | 9.54 | 9.59 | -1.5% | 41% |

Six maps cannot show luck under 3%. All 26 maps open byte for byte as on main.

- **How much is built.** Small towns start 0.37% of their offices a year, from 0.12%. Great City starts 1.3%, from 0.7%. In the US 1.3% was the usual amount under construction before 2020 (5), and an office takes about two years, so about 0.7% was started a year. **Great City built offices at about life's pace already and now builds them at nearly twice it.** Small towns were far under and are now at half.
- **When.** In small towns an office is started in 20% of the years when offices are fullest and in 12% of those when they are emptiest (4% in both on main). In Great City the difference is small: 1.3% of the offices either way.
- **On the sites.** Great City: a cleared site earns 0.88 of what it must, from 0.76, and pays on 30 looks of 90, from 15. An empty lot 0.79, from 0.69. Small towns: 0.59 from 0.53, and 0.63 from 0.61.
- `test/class-race.mjs` is green for the first time: offices win 7 lots of about 1,900.
- **Your own tower.** The Build desk uses the same two rules, so your plan lets sooner and lets more floor. A tower that already stands lets exactly as on main (`test/demise.mjs`, the same deals).

## A recession, and letting spare room (one table for the owner)

The recessions work (`FINDINGS_SHOCKS.md`, "Tenants in bad years") built two other cures and left them out: tenants let on what they do not need, and a new company that finds no room goes elsewhere. Here they are with these two. Ten small towns, two runs each, on `d992b74`; "chance" is main against itself.

| | Main | These two cures | Spare room let on, newcomers leave | All four | Chance |
|---|---|---|---|---|---|
| **Calm, 15 years** | | | | | |
| Office rents | $47.7 | $49.0 (+2.6%) | **$45.4 (-4.9%)** | **$45.3 (-5.1%)** | 3.8% |
| Offices empty | 10.2% | 9.6% | 9.4% | 9.3% | 1.0 |
| Spare room counted, of let offices | 8.5% | 8.6% | 4.0% | 3.7% | 0.2 |
| Office tenants that stay at a lease's end | 57% | 56% | 61% | 62% (life 63 to 70%) | 1.8 |
| Offices added in 15 years | 2.1% | **5.7%** | 2.0% | 2.8% | |
| Late loans | 0.49% | 0.47% | 0.55% | 0.50% | 0.13 |
| **Recession, against the same town in calm, years 1, 2, 3** | | | | | |
| Offices empty, points | +0.3, +0.5, +0.9 | +0.4, +0.2, 0.0 | +0.1, +0.7, -0.4 | +0.3, **+1.5**, +0.6 | 2.0 |
| Office rents | -0.1, +0.1, +0.2% | -0.1, -2.5, -2.3% | -0.2, -2.4, -3.1% | -0.1, -1.0, -1.4% | 7.2% |

- The two cures here do not make a recession reach landlords. All four come nearest (1.5 points emptier in year 2), still far under life (12.5 to 17.6% from 2007 to 2010).
- Letting spare room on is truer to life in what tenants do. It costs 5% of calm office rents, which are the owner's hold, and half of the new offices.

## Still wrong

- **Great City now starts offices at nearly twice life's pace**, and they stand 9.0% empty, still under life's 12.6%.
- **Empty lots in small towns are appraised 7.6% higher**, since an office can pay for more of them. Lots do not sell for more.
- **Late loans in Great City rise from 0.40 to 0.49%.** Not traced. In life 1 to 1.8% in ordinary years.
- **Flats win most sites.** At the best addresses a foot of flats rents for more than a foot of offices ($104 against $88 in Great City).
- **A plan counts no tenant signed before the opening,** though finished offices opened 17 to 25% signed.
- **Great City builds nearly as many offices when they stand empty as when they are full.**
- A tower's tenants are few and shops at good addresses stand emptier: `TODO.md`.

## Sources

1. [NYC Comptroller, Office-to-Residential Conversions in NYC, July 2025](https://comptroller.nyc.gov/reports/office-to-residential-conversions-in-nyc-economics-and-fiscal-estimates/): office rentable area "often exceeds gross", usable over 0.73; flats 70 to 75% of gross; notes 14 and 18
2. [GlobeSt, 2022](https://www.globest.com/2022/02/22/new-office-construction-commands-64-rent-premium), headline only [S]
3. [Cushman and Wakefield, third quarter 2026](https://www.cushmanwakefield.com/en/united-states/news/2026/10/q3-2026-us-office-marketbeat), seen in search [S]
4. [Core Commercial on usable and rentable feet](https://www.corecommercial.us/post/usable-vs-rentable-square-feet), 1.15 to 1.25, seen in search [S]
5. [Cushman and Wakefield, February 2022](https://www.cushmanwakefield.com/en/united-states/news/2022/02/office-construction-pipeline-remains-above-historic-average), seen in search [S]
