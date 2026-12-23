# Tenant study (2026-12-22)

Part 1 of the owner's tenant task: study only, no game code changed. The owner picks what gets built.
Counted on main at `9f7a87724` (after the seven economy fixes) with the typed Rust build in the browser form. The two
newest merges change speed only, so the counts still stand.

| Town counted | Lots | Years counted |
|---|---|---|
| Great City A, map seed 20261216, economy 777 | 4,404 | opening, 1, 5, 10 |
| Great City B, map seed 1 | 6,212 | opening, 5 |
| City, map seed 20261216, economy 777 | 1,082 | opening, 1, 5, 10, 15, saved every month |
| City, map seed 5, economy 778 | 1,051 | 5 |

## 1. Who rents

**Office, Great City A at year 5, share of leased feet**

| Industry | Game | What this town's own jobs imply | Typical large US metro |
|---|---|---|---|
| Insurance | 39% | 20% | 7% (highest 13%; Hartford 30%) |
| Banks and lenders | 21% | 20% | 7% |
| Broadcasting and telecoms | 12% | 4% | 3% |
| Law firms | 8% | 3% | 4% |
| Accounting, consulting, design, research | 4% | 7% | 18% |
| Company headquarters | **0** | 3% | 13% (probably high) |
| Doctors and clinics | **0** | 24% (whole metro, far less downtown) | 21% (whole metro) |
| Staffing and other office support | **0** | 6% | 5% |
| Federal offices and private schools | **0** | 4% | not counted |

- Metro column: 26 metros with 0.7 to 2.0 million private jobs, [Census County Business Patterns 2023](https://www2.census.gov/programs-surveys/cbp/datasets/2023/),
  jobs times the game's own feet a worker, with guards, cleaners, temps and home health staff taken out because they work elsewhere.
  It is an estimate from jobs, not measured floor.
- Great City B is a law town: law holds 29% of its offices. No US metro with over 300,000 jobs passes about 9% by the same count.

**Causes, checked in the code**
1. The industries that would fill 46% of this town's office floor can never become an office tenant (headquarters, doctors,
   staffing, schools, federal offices). The city still builds the floor for them, so the other eleven fill it. This is about two
   thirds of insurance's excess.
2. The six office trades and the three shop trades are each drawn with equal weight at the opening (`month/draws.rs`,
   `pick_sector`). Sheds had the same fault and were fixed. This is the last third.
3. After the opening, new firms replace what was there, so the mix stays. An industry with nobody at the opening never appears.
4. Doctors are one of three shop trades, so they take a third of all shops. The economy counts the same doctors as office demand.

**Shops, Great City A at year 5**

| Kind | Game | Town's own jobs imply |
|---|---|---|
| Doctors and clinics | 36% | 0 by the game's tables; 4 to 7% of New York storefronts |
| Clothing, home and other shops | 18% | 23% |
| Restaurants and bars | 17% | 18% |
| Repair and personal care | 8% | 14% |
| Department stores and supercentres | 8% | 13% |
| Car dealers and parts | 5% | 12% |
| Grocers | 5% | 9% |
| Gyms and amusements | 2% | 9% |
| Childcare | 0 | 3% |

Storefront source: [NYC storefront registry](https://data.cityofnewyork.us/resource/92iy-9c3n), owner reported, 2019 to 2023
filings only (later filings have scrambled codes). It is a share of storefronts, not of feet.

**Industrial, Great City A at year 5:** wholesale 60% (jobs imply 45%), warehousing 13% (10%), food plants 8% (5%), all other
factories 8% (26%). Opening sheds can hold only seven industries. Factories arrive later under a borrowed trade and name.

**Names:** 87 to 92% have an "&". 1,349 shops are called "Grocers"; 194 of them are grocers and 707 are restaurants. The name is
picked from ten trades and never sees the industry. No firm holds two leases.

## 2. How big

| | Office, Great City A year 5 | Real |
|---|---|---|
| Tenants in 19.6m sf | 3,234 | about 1,300, scaled from downtown Houston 2018 |
| Largest tenant | 68,000 sf | 500,000 sf and more |
| Tenants of 100,000 sf or more | 0 | 36 scaled (49 of 1,800) |
| 18 largest tenants hold | 3.6% | 25% |
| Median | 4,440 sf | 5,040 sf, all leases, seven metros |

| | Shops, Great City A year 5 | Real |
|---|---|---|
| Median | 3,113 sf | Manhattan 1,300 sf (the game's 2,000 sf minimum is the owner's choice) |
| Median grocer, largest | 3,153 sf, 23,684 sf | US supermarket average 42,272 sf; a Manhattan chain averaged 9,700 |
| Chain stores | 0 | San Francisco 12% of shops, 31% of space |

| | Industrial, Great City A year 5 | Real |
|---|---|---|
| Median | 6,850 sf | 5,000 to 10,000 sf (Rexford, Southern California) |
| 100,000 sf or more | 0 | 8% of leases, 49% of space (Rexford); New York sheds average about 18,000 sf |

- The middle is right. The top is missing.
- The other towns say the same: 100,000 sf office tenants numbered 1 in Great City B and none in either City by year 5.
- Limits: 33 office buildings in Great City A have 100,000 sf or more let, holding 37% of the space, so expect fewer giants than
  Houston. One building must hold 80% of an office firm's need. The empty blocks are the real limit: none of 50,000 sf at the
  opening, 5 at year 5.
- What sets size in the code: one bell curve per use, a cap of 120,000 sf with no source, and a coin flip that cuts half of firms
  to one random vacancy, all **before** the industry is picked.
- History: on 2026-08-11 (`16e8fca06`) 1.2% of office needs were 120,000 to 500,000 sf. On 2026-08-22 (`e3f50ba81`) another change
  kept calling that draw but threw its answer away (`leasing.ts:1876` at that commit). It looks like an accident.
- Growth: over 15 years in the City, 851 office firms, 19 ever doubled, none tripled. No firm of any use under 10,000 sf ever
  reached 25,000. A firm's luck always drifts back to average.

## 3. How a tenant lives

| Step | What happens |
|---|---|
| Forms | To replace a closed firm or fill a gap. Space need first, then industry, then name |
| Looks | Office 6 months, shop 4, shed 3 before it signs. Tours up to 6 buildings |
| Compares | Rent, building quality, foot traffic (shops), staff travel, moving cost, and a random taste that is the largest difference between two similar offices (about $10 a foot at $41 rents) |
| Signs | Length from its credit grade and the building. The grade comes from its size |
| Gives up | A firm with no home that finds nothing in 15, 10 or 9 months vanishes with no news |
| Grows | Needs 1.5 times its space in mid lease, or 1.25 times at the end |
| Renews | Elsewhere it compares real buildings. In the player's buildings it rolls once, six months out, with odds of 10 to 96% |
| Fails | When its hidden cash runs out |

**A shop.** "Everard & Tern Grocers" (City, really a restaurant). Month 14 forms, wants 2,614 sf. Month 17 signs 2,000 sf at 565 Bay
Ave, $23.12, four months free. Month 35 takes the space next door, 3,706 sf. Sales peak near $700,000 at month 48. Loses money from
month 53. Month 70 renews to month 123 at $30.24, up 19%, with under a month of cash. Month 73 closes.

**An office.** "Larkin & Cooper Media" (City). Month 25 forms, wants 2,138 sf. Month 30 signs 2,581 sf at 251 Liberty St, $27.55, six
months free. Month 62 has outgrown it. Month 67 moves to 516 Bridge St, 5,019 sf at $51.14: rent goes from about $77,000 to $257,000 a
year on sales of $1.6 million. Losing money by month 79. Closes at month 118.

**How common that is (City, 15 years, other landlords' buildings):**

| | Office | Shop | Shed |
|---|---|---|---|
| Losing money when it renewed | 8% | 16% | 26% |
| Under one month of cash when it renewed | 2% | 9% | 14% |
| Rent bill up over 1.5 times when it moved | 30% | 37% | 23% |
| Renewed rather than moved, of those who signed | 82% | 78% | 77% |

Real renewal rates: office 58.5% of leases, from 52% under 5,000 sf to 79% over 20,000
([one landlord, 1997 to 2004](https://brokerhq.io/resources/office-renewal-rate-myth), second hand);
shops about 90% ([Kimco](https://s1.q4cdn.com/944058265/files/doc_financials/2024/ar/441211-1_3_Kimco-AR_WR.pdf)).

## 4. Do kinds differ?

Share of the difference between tenants explained by the industry, Great City A year 5:

| | Rent | Size | Lease length | Building quality |
|---|---|---|---|---|
| Office | 0.2% | 0% | 0% | 0% |
| Shop | 0% | 0% | 1.3% | 0% |
| Shed | 0.5% | 2.6% | 8.0% | 0.2% |

The building explains 58% of office rent and 96% of shop rent. A cafe and a supermarket can always pay the same.

| Real difference | | |
|---|---|---|
| Rent a foot in the same landlord's centres | Starbucks $55, Chase $53, Chipotle $50 | CVS $22, Kroger $8 |
| Manhattan office moves | law $162, 130 months | tech $103, 86 months |
| Rent as a share of sales, IRS | restaurants 6.5%, law 3.9% | grocers 1.7% |
| The same in the game (hidden books) | restaurants 9.6%, law 11.8% | grocers 10.3% |

**What does depend on the tenant today:** credit grade (length, deposit, yearly increase, renewal odds), the trade's wages and margins
(so grocers and gyms close 5.5% a year, doctors 1.5%, insurers 0.4%), its trade's hiring, its staff count, and shops' foot traffic.

**Two sets of books.** The hidden set, which decides who fails, works sales backwards from the rent. The economy's set is what the
business page shows.

| Sales per worker | Hidden books | Economy |
|---|---|---|
| Law | $105,000 | $376,000 |
| Banks | $118,000 | $524,000 |
| Insurance | $180,000 | $467,000 |
| Restaurants | $40,000 | $105,000 |
| Department stores | $138,000 | $100,000 |

So any lease starts out affordable, and no firm's own sales or cash decide what it signs. At year 5 in the City 392 of 2,113 firms
show zero cash on the business page while they trade normally.

## 5. Faults found on the way

| Fault | Where |
|---|---|
| Hiring trend is always zero for new leases elsewhere: last month's jobs are overwritten just before signing | `streetmonth.rs`, `tradeEmpPrev` |
| A failing firm that moves keeps its old credit grade | `streetmonth.rs`, `sign_at` |
| Moving cost is weighed but never paid from the firm's cash | `streetmonth.rs` |
| Fit-out money the player pays never reaches the tenant's books | `signing.rs` |
| A tenant that will leave gets no letter and no reason, the lease just ends | `leasingmonth.rs` |
| Bank and pharmacy pads are booked as food businesses | `actions/dev.rs`, `name_anchors` |
| "Quality N/100" says how well the business is doing; it is the building quality the firm shops for | `modals.tsx:785` |
| The reasons a firm wants the space (`tourRead`) and its second choice (`altBbl`) are saved on new letters and never shown | `src/ui` |

`tourRead` adds up to the tenant's top price, so show it in words and ranks, never as numbers.

## 6. Ranked improvements

| # | Improvement | Depends on | Moves rents or vacancy? |
|---|---|---|---|
| 1 | Right companies, right names | nothing | yes, show first |
| 2 | Right sizes, large needs may start a building | 1 | yes, show first |
| 3 | One real set of books per company | 1, 2 | through who fails; overlaps row 2 of `ECONOMY_REALISM_AUDIT.md` |
| 4 | Say why they want your space, true labels | nothing | no |
| 5 | Your renewals chosen, not rolled (approved as row 12; branch `claude/econ-player-renewals-chosen` unfinished) | nothing | barely |
| 6 | Deals that fit the business | 3 | yes |
| 7 | Rent from their own sales | 3 | yes, the most |
| 8 | Winners and losers | 2, 3 | yes |

**Notes for whoever builds them**
- 1: move 72% of staffing jobs (temps, guards, cleaners) to clients' sites first, or the town fills with staffing firms. Leave some
  doctors in shops (4 to 7% of storefronts). Pre-leases and build-to-suits must use the same draw. An industry missing from an old
  save has a target of zero, so old saves keep their old mix.
- 2: Census counts are mostly sites of under 10 staff that cannot fill 2,000 sf; draw only from those that can. Carry the unused
  monthly budget forward instead of stopping. Reset the credit cut-offs. The limit of 60 new firms a month binds in the Great City;
  lifting it raised the opening office rent 13% in an earlier test (`claude/econ-new-firms-no-stop`).
- 7: the bid is what is left after wages, goods and normal profit, never a set percentage.
- 8: growth should come from profit put back into hiring, not a bigger dice roll.
- Weighed and dropped: law firms gathering near clients. Being near three clients is worth about $0.03 a foot a year.
- `test/tenantmarket.mjs` fails a use whose renewals fall outside 35 to 90%.
- Open work on the same files: [pull request 1826](https://github.com/allpro244/CRE-GAME/pull/1826) (shed firms) and
  [1897](https://github.com/allpro244/CRE-GAME/pull/1897) (land).

**New mechanics, for the owner to decide:** renewal and expansion rights (32% of one landlord's leases had a renewal right), chains
(12% of shops, 31% of space), government leases that can end early, coworking (2 to 3% of offices), percentage rent (about 1% of rent
outside malls), exclusives and co-tenancy (no reliable figure), suites under 2,000 sf.

## 7. Not tested

- Nothing was built, so every effect on rents, vacancy and month speed is a judgement, not a measurement.
- No month time of our own. The repo's last measurement has the tenants' month at 3.7% of a Great City month
  (`CPU_USE_REPORT.md` section 23) and a month at 1.33 s on a 4 core cloud host
  ([pull request 1898](https://github.com/allpro244/CRE-GAME/pull/1898)).
- One economy seed per town. Verdicts on a change need eight or more.
- The town's implied shares use the game's own jobs, which are themselves modelled.

## 8. Sources

| What | Source | Strength |
|---|---|---|
| Office tenant sizes | [Downtown Houston 2018](https://ctycms.com/tx-houston/docs/2019-cbd-story.pdf) | Good, but top grade towers in an energy town |
| Lease length, suite median 5,040 sf | [CompStak study, 127,822 leases](https://sites.socsci.uci.edu/~jkbrueck/Lease_Risk.pdf) | Strong; all uses together |
| Manhattan rent and length by trade | [Avison Young Q3 2026](https://www.avisonyoung.us/documents/d/us/manhattan-office-report-q3-2026) | Good; weighted to large leases |
| Hartford insurance jobs, 34% of office type jobs | [BLS county data](https://data.bls.gov/cew/data/api/2022/a/industry/524.csv) | Strong; jobs, not space |
| Insurers 2 to 6% of large Manhattan landlords | [Paramount](https://www.annualreports.com/HostedData/AnnualReports/PDF/NYSE_PGRE_2024.pdf), [Vornado](https://pdf.dfcfw.com/pdf/H2_AN202504091653513339_1.pdf) | Strong |
| Rent by shop name | [Brixmor 4Q24](https://investors.brixmor.com/_assets/_2017c39f23bafbf45aa97bc06d6373d5/brixmor/db/3482/33095/supplemental_disclosure/BRX-4Q24-Supplemental-Disclosure.pdf) | Strong; suburban centres, use the ratios |
| Shop sizes, Manhattan | [NYC Finance](https://data.cityofnewyork.us/resource/dxru-eun8) | Strong; owner reported |
| Supermarket average | [FMI](https://www.fmi.org/our-research/food-industry-facts) | Strong; mostly suburban |
| Chains | [San Francisco 2014](https://default.sfplanning.org/legislative_changes/form_retail/Final_Formula_Retail_Report_06-06-14.pdf), [New York 2024](https://nycfuture.org/pdf/CUF_StateoftheChains_2024.pdf) | Fair; 2012 data, and that city limits chains |
| Rent as a share of sales | [IRS 2023](https://www.irs.gov/pub/irs-soi/23co51ccr.xlsx) | Strong; includes owners, so renters pay more |
| Shed leases | [Rexford 10-K 2024](https://ir.rexfordindustrial.com/financial-info/sec-filings/content/0001571283-25-000006/0001571283-25-000006.pdf) | Strong; one landlord |
| Closures by size and age | [Census business dynamics](https://www2.census.gov/programs-surveys/bds/tables/time-series/2023/bds2023_ea_iez.csv) | Strong; all workplaces, not only tenants |
| Renewal and other rights | [Fisher and Ciochetti](https://www.reri.org/research/article_pdf/wp133.pdf) | Weak; one landlord, 2001 to 2005, read in excerpt |
| Tenants high in towers: law 20% of all, 43% above floor 40 | [Vertical City, 2016 draft](https://www.clevelandfed.org/-/media/project/clevelandfedtenant/clevelandfedsite/events/2016/2016workshoponpureconomics/2016-the-vertical-city-rent-gradients-and-spatial-structure-pdf.pdf) | Good; counts firms, not feet |
