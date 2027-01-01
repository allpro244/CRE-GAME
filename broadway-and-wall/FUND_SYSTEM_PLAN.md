# Investor funds: findings and design

The owner approved all ten picks on 2026-12-23. Steps 1 to 5 are built; 6 to 9 are not. The findings were checked 2026-12-23 on `main` at 63a3944, before any of it was built.

**SAW** = seen in the running game or measured in the engine. **CODE** = read in the engine, not played. **SOURCE** = a published document, linked in part 9. **THINK** = my judgment. **NEW** = does not exist in the game today.

Played as a new player in Tremport, a generated City of 1,159 lots, $2.5M cash, from January 2000 to the fund's end in 2013. It ran the real page and engine without the Godot city, so the map is blank in my screenshots and the marks on the map were read in code, not seen. Pictures are in [`fund-system/`](fund-system/).

## 1. Verdict

The fund's accounting underneath is mostly sound, but the screens call its money, buildings and results yours. The fund pays by default without telling you, calls investors silently, borrows your cash silently, and at the end buys its last buildings with your cash without asking. A second fund can be paid for and then never close while the first is alive. In simulated games a fund plus your own money usually did best, a fund alone barely beat earning interest, and promote was almost never paid. Fix the screens and the bugs first, then add three rules: giving promote back, limits on what a fund may buy, and choosing how a fund ends.

## 2. Problems, worst first

| # | What you see | What really happens | Fix | Kind |
|---|---|---|---|---|
| 1 | At the end, a news line: "You bought 1 building at NAV for $763K" | **SAW** Your cash fell from $3.31M to $2.62M. Nobody asked | A decision card a year ahead: sell, buy it yourself, or hand it to the investors | Rule |
| 2 | "Cash to close $2.49M" on a purchase the fund pays 100% of | **SAW** That is your cash. The fund is named only after signing, at the bottom right | Who pays comes first, on the first screen | Screen |
| 3 | "Yours", "Your equity $591K", "Your cash in $205K" on fund buildings | **SAW** All of it is the fund's | One owner mark. "Yours" only for your share | Screen |
| 4 | Pay down a fund loan: "You need $515,000. You have $20,000" | **SAW** Refused while the fund held $3.9M. Checks read your cash, not the payer's | Check the pot that pays | Bug |
| 5 | Raise the next fund at 75% invested | **SAW** It took $51K for lawyers, then stayed open past its 14 months. It cannot close until the first fund is settled, and nothing says so. **CODE** Competitors' raises do close | Let it close, and run two funds at once | Bug, save change |
| 6 | Early sales win, later ones lose | **SAW** You keep $400K promote while investors get back $3.6M of $9.7M | Give promote back at the end | Rule, NEW |
| 7 | Sell screen: "you pay in $1,441" on a $2.63M sale, and a chart where a higher price costs you more | **SAW** The fund gets the money. The screen shows only your tax | Show the fund's proceeds, then your slice | Screen |
| 8 | "Cash you put in $733K, got back $757K, 1.03x" | **SAW** None of it was yours | Show the fund's result and your fee, share and promote | Screen |
| 9 | Nothing | **SAW** $200K, $134K, $86K and $31K were called from investors without a word | A line for each call and a running total | Screen |
| 10 | Nothing | **SAW** When the fund runs dry your cash is lent to it. Over 15% of its size, the fund defaults and you are removed | Ask first | Rule |
| 11 | Your own lot, moved to the fund at appraised value in one click | **SAW** A lot that cost $71K went over at appraisal with no investor vote. **At or over your ban on selling stakes** | Remove it (decision 1) | Rule |
| 12 | The day the fund closes: no card | **SAW** Only "FUND CASH $681K" in the top bar. $2.5M is shown as "$3M" in the news | A closing card with size, cash, terms and what to do | Screen |
| 13 | "Investors get 12% first, you get 10% above 15%" beside the raise button | **SAW** Those are terms for single deals. The fund's are 8%, 20% and 1.25%, shown only after you raise | Show the fund's own terms before the button | Screen |
| 14 | Idle fund cash | **SAW** $5.0M earned nothing in 6 months while pref grew $200K. My own $6.0M earned $114K. **CODE** Competitors' cash earns too | Pay the fund the same bank rate | Bug |
| 15 | A refinance pays out $195K | **SAW** It called $86K from investors for the fees in the same moment | Take fees from the loan first | Bug |
| 16 | Top bar cash flow drops from -$36K to -$108K when the fund buys a building that earns | **SAW** It leaves out the fund's income and your fee | Show yours only, with the fee in it | Bug |
| 17 | Your $37K deposit on a fund deal | **SAW** Paid by you, returned at closing | The fund pays its own deposit | Bug |
| 18 | "Allocation conflict" for keeping a $70K lot | **SAW** Any deal counts, however small | Skip deals the fund's rules forbid or under 1% of its size | Rule |
| 19 | A $250K reserve | **SAW** 10% of a $2.5M fund, held for 8 years | 5% of the fund, at most $250K | Rule |
| 20 | One slider that decides every later deal | **CODE** It resets to 100% fund when a fund closes | Choose on each deal | Screen |

## 3. Playing one fund from start to end

| Step | What I was asking | Did the screen answer? | Clicks |
|---|---|---|---|
| Raise | What are the terms? What do I pay? | Cost yes, terms no | 4 |
| Close, 14 months later | Did it arrive? How much? | Only a new number in the top bar | 0 |
| First call | Who paid, and when does the clock start? | No. 25% was called on day one | 0 |
| Buy a building, $2.45M | Whose money is this? | Only at the last step, bottom right | 5 from the listing |
| Buy land, $78K | Whose lot is it? | Wrong: "you pay", "is yours" | not counted |
| Develop, $1.26M | Is this my cash or the fund's? | Wrong: "Your cash $466K". The answer was inside "Tenant and partners" | not counted |
| Pay down a loan, $191K | Who pays? | No | not counted |
| Refinance | Who gets the cash? | Two answers: "you take $109K", then "the fund received $195K" | not counted |
| Pay investors $98K | What is my share? | Yes, $7,816. Not why | 2 |
| Sell, $2.25M | What do I make? | Wrong: a loss, and no payout screen | not counted |
| Wind down | Do I have to buy this? | No. It was done for me | 0 |

Result: investors put in $1.06M and got $1.41M (1.34x). I got $238K in fees and no promote. My standing with investors was still Unknown, and the next fund was offered at $2.9M.

| Today: the purchase screen of a fund deal | Today: selling a fund building |
|---|---|
| ![](fund-system/today-buy.jpg) | ![](fund-system/today-sell.jpg) |

**How the engine works (CODE).** One fund at a time. It owns its cash, uncalled promises, pref clock and buildings. Every cost on a fund building passes through your cash for an instant and is paid back from the fund: its cash first, then a call, then a loan from you. Every dollar in goes the other way. That is why the totals balance and why screens and checks that read your cash are wrong.

## 4. How the money moves

![](fund-system/money-flow.jpg)

## 5. One fund, start to finish

A $10.0M fund on today's terms: you put in 3%, fee 1.25%, pref 8%, promote 20%. Prices and rents are chosen for the example. Calls and payouts were run through the game's own engine; pref and fee follow its monthly rule.

| Month | Event | Investors | You |
|---|---|---|---|
| 3 | Buy A with $3.0M equity | -$2.7M | -$300K, all of your 3% |
| 12 | Buy B with $4.2M equity | called as needed | |
| 0 to 84 | Rent pays costs and fees | | **+$704K fees** |
| 48 | Sell A, $5.60M after its loan and costs. Pay out $6.07M: $1.93M pref, $4.13M capital | +$5.80M | +$264K |
| 84 | Sell B, $8.90M after its loan and costs. Pay out $9.46M: $755K pref, $3.15M capital, then 80/20 on $5.56M | +$8.01M | +$344K and **+$1.11M promote** |
| **Total** | $7.28M called, $15.53M paid out | **$6.98M in, $13.81M out. 1.98x, 15.0% IRR** | **$300K in, $608K out, plus $1.11M promote and $704K fees: $2.12M made** |

**When early wins turn to losses.** Same fund, A sells for $5.40M in month 24, B for $900K in month 84.

| | Today | With promote given back (NEW) |
|---|---|---|
| Investors put in | $7.44M | $7.44M |
| Investors get | $5.48M | $5.86M |
| Your promote | $389K | $0 |
| Your fees | $740K | $740K |

## 6. The design

### One funding choice, on every deal

![](fund-system/mock-purchase.jpg)

The same control on a purchase, development, renovation and loan paydown. On a building someone already owns, the owner pays, so the choice is locked and says why. A mix is set at purchase and never changes:

![](fund-system/mock-purchase-mix.jpg)

![](fund-system/mock-development.jpg)

- **Default:** the fund, if it is allowed to buy the deal and can pay for all of it. Otherwise you.
- **A rule that blocks it** shows a red cross and the number, and the button says why.
- **A capital call** is not a separate screen. It is the line "called from investors". You can also call early from the Funds page, and it shows what pref that costs.

### One Funds page

![](fund-system/mock-funds.jpg)

One row for each fund, your own money in the same columns, and a list of decisions. This replaces the Investors page's fund section, not in addition to it. With two funds, picking a row changes the cards below.

### A building's page

![](fund-system/mock-building.jpg)

Shape and color both carry the owner, so it reads without color: ● you, ◆ a fund, ◐ both.

### A sale payout

![](fund-system/mock-sale.jpg)

Mockup figures are examples. The sale matches part 5.

### Rules

| Rule | Today | Proposed | |
|---|---|---|---|
| Promote given back | Never | At the end, if investors are short of capital and pref, you return promote up to that amount | NEW |
| What a fund may buy | Anything | One deal up to 25% of the fund, loans up to 70%, development up to 40%, land up to 10% | NEW |
| Fund type | None | Pick one when raising: Steady, Value add, or Development. It sets those limits and the building types | NEW |
| Terms | Fixed | Keep them fixed at first. Later, trade: lower fee or more of your own money for a larger fund | NEW, later |
| Lending to a fund | Automatic | A card: lend, stop the work, or sell something | Rule |
| End of a fund | You buy what is left | A card at 24 and 12 months: sell, or buy a whole building at appraisal if investors agree. If you do nothing, it goes to the investors, not your cash | Rule |
| Buying again with sale money | Allowed until buying ends, not shown | Show it: up to what the building cost, while the fund can still buy | Screen |
| Two funds | Second cannot close | Allowed at 75% invested. New deals go to the newest fund that is allowed to buy | Bug fix |

All of these apply to competitors' funds too. Step 8 of the build order covers them.

### What makes it fun (THINK)

1. **Which money for which deal.** On the $6.0M example, a 25% gain makes you $1.93M on your own $2.25M, or $259K on the fund's. A 20% fall costs you $641K, or $19K. That is the whole game in one table.
2. **Sell now or hold.** Pref grows every month, so promote is a race.
3. **Trust.** Keeping a good deal costs 10 points of record. Emerging needs 10.
4. **Idle cash.** Pay it out and stop the pref, or hold it for a deal.

Calls, reports, fees and pref run themselves.

## 7. Your questions

### Raising

| Question | Today | Real funds | Pick |
|---|---|---|---|
| Who are they, what do they want? | Friends and family first (up to your opening net worth), then local investors, family offices, endowments and pensions as your standing rises. They judge record and size only | **SOURCE** They look for record, your own money in, and steady pace | Keep. Name them on the raise screen |
| How much do I put in? | 3% in cash | **SOURCE** 1.5 to 2% is most common in private equity, a sizeable group at 5% or more | Keep 3%. Later let more buy a larger fund (NEW) |
| Who sets size, fees and terms? | The game. No choices | **SOURCE** Two real funds: 1.5% fee, 9% pref, 50% catch-up, 20% promote. Large or early investors get lower fees | Show them first. Add fund type. Terms to trade later |
| What if I raise less? | It closes smaller. Under 25% of target it fails | **SOURCE** 48% of property funds that closed in 2025 missed target | Keep. Show it before you start |
| When is the next one? | 75% invested, but it cannot close | **SOURCE** Over 80% of funds allow it at 70 to 75% | Fix |
| How long is a raise? | 14 months | **SOURCE** 25 months average in 2025, 15 in 2020 | Keep |

### The money

| Question | Today | Real funds | Pick |
|---|---|---|---|
| Where is each number? | Spread over the top bar, the Investors page and deal screens | One statement each quarter | Funds page |
| Upfront or when needed? | 25% at close, the rest in the instant it is needed | **SOURCE** When needed, 10 business days' notice in one agreement | Call nothing until the first cost. One month is longer than the notice, so a call never delays a closing |
| Can an investor miss a call? | No | Rare. **SOURCE** Penalties of 50 to 100% of their stake | Leave out |
| Idle cash? | Earns 0% while pref grows at 8% | Earns bank interest | Same rate as your cash |

### Buying and building

| Question | Today | Real funds | Pick |
|---|---|---|---|
| Choose the payer? | A saved slider, seen late | The fund's rules decide | Funding choice on each deal |
| What can it pay for? | Everything except the deposit up front | **SOURCE** Deals, failed deals, loans, legal and audit. Your office and salaries are yours | Everything on its buildings, deposit included |
| Runs out mid project? | A silent call, then your cash | Call, then lenders, or sell | Overruns are set aside at the start. After that, ask |
| Who signs and guarantees? | **CODE** The screen says you guarantee it. A loss is then charged to the fund, then investors, then to you as a loan to the fund | The fund borrows. **SOURCE** The operating partner often guarantees completion | Say "Fund I guarantees it, you guarantee finishing the job" |
| What is not allowed? | Nothing | **SOURCE** One 2007 fund: 20% in one asset, 75% debt, 40% development, 10% land | Limits (NEW) |
| Keep the best for me? | Yes. Minus 10 points each | **SOURCE** The fund gets first look while it is buying | Keep the cost. Show it before you close |
| Move a building across? | Your lot to the fund, at appraisal, no vote. The fund's to you only at the end | **SOURCE** Investors' committee approves, at a fair price | Never you to fund. Fund to you, whole buildings only, at appraisal, if investors agree |

### Owning

| Question | Today | Real funds | Pick |
|---|---|---|---|
| Who owns what? | A small "Fund" label in one list. **CODE** Map marks do not tell them apart | Separate companies | One mark everywhere |
| Where does rent go? | The fund's account. Correct | Same | Show it on the building's page |
| Can money mix by mistake? | Yes: your cash lent, your deposit used | Not allowed | Only when you say so |
| Can one fund cover another? | No, only one exists | No | Never |
| Can I rescue one? | Automatic, at your credit line's rate, up to 15% of its size | A loan investors agree to | Your choice, same terms |

### Getting paid

| Question | Today | Real funds | Pick |
|---|---|---|---|
| What do I earn? | 1.25% fee on size while buying, then on money still invested. Your 3%. 20% promote | **SOURCE** Fee about 1.3 to 1.5%, on the same bases | Keep |
| How does a dollar split? | Pref, capital, 80/20, over the whole fund | **SOURCE** Often with a catch-up that pays you faster after pref | Keep. No catch-up: simpler, and kinder to investors |
| Do I give promote back? | No | **SOURCE** Yes, usually at the end and after tax | Yes (NEW) |
| When to pay out or buy again? | Buttons for half or all. Automatic each quarter after buying ends | **SOURCE** One fund: buy again within 24 months, up to cost | Show both choices with the pref each costs |

### Investors and the end

| Question | Today | Real funds | Pick |
|---|---|---|---|
| What do they see and do? | A yearly vote on pace. 12 months behind ends your buying. Mine did in month 62 | **SOURCE** Quarterly reports. Removal for cause by majority, without cause by two thirds or more | Show the four things they watch, and warn at 6 months behind |
| A crash, a foreclosure, broken rules? | Losses fall on the fund. Your record falls. Over 15% owed to you, you are out | Similar. **SOURCE** A quarter of investors saw a removal in 5 years | Keep. Limits block a deal before it breaks a rule |
| The term ends with buildings left? | 24 more months, then you buy them | **SOURCE** One or two 1 year extensions | A choice (problem 1) |
| Does my record matter? | Yes, but a 13 year fund at 1.34x left me at Unknown | **SOURCE** Past returns drive the next raise | Keep the scoring. Show the points on the payout |

## 8. Balance

A simple scripted player in three generated towns of 883 lots, 170 months each. It buys the highest yielding building at or below appraisal, borrows about half, leases at market, and sells the fund's buildings from its eighth year. One strategy in three towns shows direction, not exact odds.

**Net worth after 14 years, starting with $2.5M (SAW)**

| Town | Do nothing, earn interest | My money only | Fund only | Both |
|---|---|---|---|---|
| 1 | $3.2M | $3.1M | $3.3M | **$4.7M** |
| 2 | $3.4M | $1.7M | $3.6M | **$4.1M** |
| 3 | $2.6M | $2.7M | **$2.8M** | $2.7M |

**Starting with $20M (SAW)**

| Town | Do nothing | My money only | Fund only | Both |
|---|---|---|---|---|
| 1 | $29.7M | $39.5M | $31.0M | **$50.2M** |
| 2 | not run | $40.4M | $31.1M | **$43.1M** |
| 3 | not run | **$26.4M** | $24.5M | $26.2M |

- **Is a fund a real choice?** Yes, but a dull one alone. It beat doing nothing by about $150K over 14 years from $2.5M, and that is the fee. Your own money makes more when it works and loses more when it does not. Both together won 4 of 6.
- **Promote almost never paid.** It was $0 in 9 of the 12 games with a fund, at most $22K from the $2.5M start and $283K from $20M. Investors got 1.0 to 1.7 times their money over 10 to 12 years, which is under the 8% pref. This matters most for fun: the big prize is there and rarely won. The script is not a good player, so test it with better play before touching the terms.

**Exploits**

| Tried | Result | |
|---|---|---|
| Live off fees, invest nothing | Investors close the fund after 12 months. Three funds in 14 years, investors got back 0.95x each time, my standing fell to Toxic and nobody would back me. No gain: $3.16M against $3.20M for doing nothing | Works as it should |
| Endless raises | Same runs. Each new fund was smaller, and lawyers ate most of the fee | Works as it should |
| Keep promote from early wins | $400K kept while investors lost $6.1M | Open. Give it back |
| Put my own lot in at appraisal | Works, in one click, no vote | Open. Remove it |
| Keep the best deals | In town 2 at $20M I kept 12 deals from the fund and ended Blue-chip, the top standing | **Too cheap for a large firm.** Raise the cost when it repeats (NEW, decision 9) |


## 9. Sources

| Source | Year | Used for |
|---|---|---|
| [Crow Holdings Realty Partners X, memo to Rhode Island](https://data.treasury.ri.gov/dataset/49e3a7e4-0e52-478d-8d6b-11579d442262/resource/71bb8b9f-baf1-4277-af09-8f3d39cf336f/download/3b-crow-x-summary-memofinalersri05162022.pdf) | 2022 | 1.5% fee, 9% pref, 50% catch-up, 20% promote |
| [Lubert-Adler VII agreement](https://kyret.ky.gov/Investments/Investments-Library/Investment%20Manager%20Contracts/Lubert-Adler%20Real%20Estate%20Fund%20VII%20L.P.%20-%20LPA%20and%20Side%20Letter%20Redacted.pdf) | about 2014 | Promote returned at the end after tax, first look, buying again, who pays which costs |
| [Thomas Green fund agreement](https://www.sec.gov/Archives/edgar/data/1283709/000119312508059814/dex1036.htm) | 2007 | Limits by deal, debt, development and land; call notice; next fund at 75% |
| [ILPA Principles 3.0](https://ilpa.org/wp-content/uploads/2019/06/ILPA-Principles-3.0_2019.pdf) | 2019 | What investors ask for; not what every fund gives |
| [MJ Hudson fund terms](https://ilpa.org/wp-content/uploads/2017/05/MJ-Hudson-Private-Equity-Fund-Terms-2017-Research-Report.pdf) | 2017 | Your own share. All private equity, not property |
| [PERE fundraising report](https://media.perenews.com/uploads/2026/01/full-year-2025-pere-fundraising-report.pdf) | 2026 | Months to raise, share that missed target |
| [Goodwin on the next fund](https://www.goodwinlaw.com/en/insights/publications/2023/09/insights-otherindustries-pif-how-much-must-managers-deploy) | 2023 | 70 to 75% |

Weaker, read only in search results or without a link kept: average property fund fee of about 1.3% (Cushman and AFIRE, 2026), penalties for missed calls (Mayer Brown, 2024), removals (ILPA survey, 2020), guaranties (a 2016 KBS venture). I found no good current average for a property manager's own share or for deal size limits. The 25%, 70%, 40% and 10% limits are my picks near the 2007 fund's.

**How others show several pots.** Company claims, from their own sites: Juniper Square shows four or five headline numbers and lets you view as an investor; Carta gives one row for each fund with the same columns; AppFolio opens a payout into its steps. All three are in the mockups. Games: in 1830 company money never counts as yours; Railroad Tycoon II keeps your own wealth on its own screen; Capitalism Lab switches between pots, which is easy to forget, so every confirm button here names the payer. Skipped as paperwork: tax forms, subscription papers, notices.

## 10. Build order

Each step ships alone. Money steps run `conserve` first.

| # | Step | Risk | Old saves |
|---|---|---|---|
| 1 | Owner mark everywhere, and "yours" only for your share: buildings, lists, deals, top bar, map | Wide, low danger | No change |
| 2 | Bugs 4, 14, 15, 16, 17: right pot checked, interest, refinance order, cash flow, deposit | Money. Full balance check | Open as they are. A deposit already paid by you comes back to you |
| 3 | Funding choice on purchase and development, then renovation and paydown | Replaces two different screens. One shared control | The saved slider becomes the default for the next deal only |
| 4 | Funds page, terms before raising, closing card, call lines | Low | Calls made before this show as one total |
| 5 | Sell screen and payout | Low | No change |
| 6 | Choices: lend, end of fund, conflict exemptions, reserve | Changes endings | Live funds get the new end card. Nothing already done is undone |
| 7 | Two funds at once | Highest. Every place that says "the fund" | The one fund becomes a list of one. A stuck raise closes |
| 8 | Give promote back and fund limits, for you and competitors (NEW) | Changes difficulty and competitors' games | Funds already raised keep their old terms |
| 9 | Fund type and trading terms (NEW) | Needs balance runs | New funds only |

Month speed: with three or four games running at once, a month took 0.66 to 0.73 s doing nothing, 0.73 to 0.84 s with a small fund, and 0.77 to 1.30 s with my own buildings. The fund is not what costs time; owning more is. Two funds and competitors' limits must be measured again, with every month's result the same on any number of cores.

Built so far, where it differs from the plan:

- Building on a lot no longer counts as keeping a deal from investors. Buying the lot does.
- The choice shows while you bid too, since the deposit is paid the day a price is agreed.
- A payout does not cover your tax first yet (part 12, question 2).
- **Lend** covers the bills due now and stays on until you turn it off on the Funds page.
- When you choose to spend more than the fund has, that choice lends it the rest. Only the month asks first.
- Buying from the fund carries its loans and leases with the building. You pay the closing costs, and tax on your share of the gain.
- A fund that closes owing bills counts as a default on your record.

### Now: make it better

In two changes. Both are approved in part 11. `test/fund-rules.mjs` checks each rule of A.

**A. Your fund**

| What | Before | After |
|---|---|---|
| End of a fund | You had to buy what was left | Sell it, or buy a whole building at appraisal once a broker has offered it and nobody bid more. Whatever is left when the extension ends goes to the investors |
| Building you own together | Your cash bought the fund's part at the end | Only sold whole. If nobody buys, the investors' trust becomes your partner |
| Fund out of money | Your cash was lent without asking | It asks: lend, sell, or stop a job. Unanswered, its bills go unpaid, and at 90 days the investors remove you |
| Promote | Kept while investors lost | Given back at the end, up to what investors are short in capital and pref. It lowers your tax that year |
| Limits | None | One deal 25% of the fund, development 40%, land 10%, loans 70% of its buildings |
| Kept deals | 10 points each | Second within two years 20, third and later 30. Free if a limit stops the fund, or the deal is under 1% of it |
| Reserve | $250K or six months of loan payments | 5% of the fund, at most $250K |

Funds already raised keep their old terms for limits, promote and kept deals. The end and the lending question apply to every live fund.

**B. Competitors**

- The same limits on every fund they raise from now on: one deal 25% (since 2026-12 a manager may hold its fund to 10 or 20%), development 40%, vacant land 10% (not for a fund raised to buy land), loans 70%.
- On two generated towns over ten years they bought about as much as before, and a month took as long.
- Promote and kept deals have no match: a competitor is one pot of money, with no manager paid beside it.

**Later:** two funds at once (step 7), fund types (step 9).

**Checks:** each rule has a test, every dollar balances, and one fund is played from raise to wind-down.

## 11. Decisions, all approved

| # | Decision | My pick |
|---|---|---|
| 1 | Moving your own lot into the fund when you build. It exists today and is selling a stake or a whole lot to investors | **Remove it.** The fund buys its own lots |
| 2 | A mix at purchase: both pay the same price on the same day, the split never changes | **Keep it.** You asked for it, nothing is sold. But it sits near your ban, so I want your yes |
| 3 | The fund's end: you may buy a whole building at appraisal. Investors agree only after it has been on the market and no buyer offered more | **Allow it, whole buildings only.** In a mixed building the only way out is to sell all of it |
| 4 | Buildings nobody bought go to the investors. For a mixed one, this leaves their trust as your partner, the one case your rules already allow | **Keep that case, only as the last resort** |
| 5 | Give promote back, for competitors too | **Yes** |
| 6 | Limits on what a fund may buy, for competitors too | **Yes**, at 25%, 70%, 40% and 10% |
| 7 | Two funds at once | **Yes**, as step 7 |
| 8 | Fund types and trading terms | **Types yes, trading terms later** |
| 9 | A second kept deal within two years costs double, a third triple, for competitors too | **Yes** |
| 10 | Start with steps 1 to 5, which fix what exists and add nothing new | **Yes** |

Left out because they come close to selling stakes: rolling buildings into a follow-on fund, and handing investors shares of a building early.

## 12. What you did not ask

1. **Can I lose more than I put in?** Yes. Today your cash is lent to the fund automatically, up to 15% of its size, and your record takes the loss. Asking first caps it at what you agree to.
2. **Do I pay tax on money I have not received?** Yes. **SAW** Your part of the gain is taxed at the sale while the money sits in the fund. Pick: the payout covers it first, as real funds do (THINK).
3. **Is $2.5M too small for a fund?** Nearly. The fee is about $31K a year and it buys two or three small buildings. Real first funds are far larger. It is a good tutorial, not a living.
4. **Does the fund's debt hurt my own borrowing?** Not checked. Check it in step 2.
5. **Will competitors play worse under limits?** Unknown. Step 8 needs its own runs before you see it.
6. **Can bad deals be dumped on investors?** Not from your own buildings once decision 1 is made. You can still give the fund the worse of two deals and keep the better one, and it costs 10 points each time.

## 13. Not checked

- The marks on the Godot map, seen on screen. Read in code only.
- A real foreclosure on a fund building, a vacancy crash, and renovation costs. Read in code only.
- The game's own test suite was not run, since no code changed.
- My clicks were counted only where the table gives a number.
- News cards were hidden during months 40 to 82 of my game, so the missing alert for the investors' vote may have been my doing.
