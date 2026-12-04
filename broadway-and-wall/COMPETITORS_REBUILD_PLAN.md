# The competitor rebuild — smart, hard to beat, unique

**Goal (owner, 2026-12-02):** *"I want these competitors to be very smart,
hard to beat, and unique."* Every firm in the city runs a real business with
its own money, its own plan for every building it looks at, its own beliefs
and its own edge. It plays by exactly the rules the player plays by, sees what
the player could see, learns from what happens to it, and competes hard
without ever paying more than its business can carry. Private holders (who own
most of the city) are rebuilt on the same model. The 1-100 trait sheets, the
style tables, the dice-driven decisions and the scripted negotiation are taken
out completely.

The evidence behind this plan is in `BUYERS_HANDOFF.md`. It completes the
owner's earlier decision in `PARITY_PLAN.md` (one rulebook; each firm scores
its options with its own beliefs, money and temperament; nothing scripted) and
obeys `CLAUDE.md`: inputs are sourced facts; a firm's own character is drawn
once when it is founded (allowed); every outcome is computed; randomness only
decides who hears of what first.

---

## Contents

1. What is wrong today
2. What "smart, hard to beat, unique" means here
3. The firm: what it is, what it can do, what it believes, where it stands
4. The plan library: how a firm values a building
5. The firm's month: finding, ranking, acting
6. Bidding
7. Negotiation
8. Learning, memory and selection
9. The population: who is in a town
10. Private holders
11. What the player sees
12. What is removed completely
13. What is kept
14. Build order, with what "done" means at each step
15. How we prove they are smart and hard to beat
16. Speed, saves and risks
17. The owner's decisions on record
18. Step 7 (building) handoff

---

## 1. What is wrong today

| problem | where | measured |
|---|---|---|
| A firm is a stat sheet: 24 traits on 1-100, each its profile's centre plus an independent random jitter (±12, or ±40 where the profile is silent), mapped straight onto behaviour | `competitorTraits.ts` `drawSheet`, `paramsFrom` | "Net-Lease Buyer" assembling land to build; Office 61 on a firm owning 2 offices against 52 sheds and shops |
| Eleven style labels drive tables underneath | `styleParams`, `paramsOf`, `styleHunt`, `MARGIN_BAND`, `SPREAD_BAND`, CARE weights | — |
| A yearly "thesis" multiplies the sheet's fit | `strategy.ts` | — |
| Decisions are dice | ~28 draws on the rivals stream in `rivals.ts` (which lot, which use, whether a start happens, how much) | — |
| Everyone prices a deal the same way | one shared valuation per deal; builders all read one land value (`valueTo`: `V = max(V, v.land)`) | six identical $735K bids on the owner's vacant shed |
| Bids sit on the limit | sealed-auction shade `0.104 / n` applied to every sale | median 1.0% of room on buildings, 0.2% on lots |
| Selling: a step rule on one hidden number | `counterBid`, `counterSale`: accept / "final" / walk; one counter | "1% higher and they ALWAYS walk" |
| Buying from private holders: a table per kind | `acquire.ts` SELLERS: floor as a share of the ask (estate 0.87, institution 0.98, local 0.92…), 2-4 rounds, a monthly "dawdle" chance; a 1-100 holder sheet (±25 by hash) | owner: "feels so artificial" |
| Holders come to market on a dice roll | `owners.ts` `tickHolders` exit hazard | — |
| The room is narrow | room filters | only developers, opportunistic, vulture and PE ever bid on a building; core, REITs, family offices and owner-users in none of 116 rooms; 46 of 81 firms are builders |
| Big towns build apartments almost without pause (owner, 2026-12-03: "look at the pipeline, still starts like this every time") | ~60 builder firms each look every month (`dev.ts` tickCityGrowth: one `developerLook` per firm), each starting whatever clears its own pro forma on its best site | apartments under construction as a share of the stock, years 5-25: metro-0 7.9%, metro-1 7.0%, metro-2 3.7%, Great City 1.9%, City 2.3% (US: ~3% ordinary, ~5% at the 2023 peak); the opening's 4.2-4.8% in 3 of 8 Metropolises is the same behaviour, not an opening fault (the opening makes fewer looks a month than the live game) |
| Builders named like homebuilders | `dev.ts:291` `BUILDER_KIND` includes "Homes"; "Dovecote Homes" in the opening roster | — |

## 2. What "smart, hard to beat, unique" means here

**Smart** — a firm:
- values every building through the plans it could actually run, with real
  cash flows, not a rule of thumb;
- knows what it knows and what it does not: it reads the tape, its broker's
  comps, its own buildings' leasing, the pipeline under construction, the
  rate curve, and it forms its own forecast — mean-reverting where the
  evidence says rents mean-revert;
- thinks about the other side: how many bidders a sale will draw, who they
  are likely to be, what a seller needs, what the player has done before;
- manages its whole business, not one deal: cash, debt maturities, fund
  clock, concentration, pipeline, people;
- times the cycle with its own read — buys when its own numbers say value is
  cheap, sells when they say it is dear, deleverages before a maturity wall;
- sources deals before they list: calls owners it knows, approaches estates
  and partnerships it hears are under pressure, tracks the player's
  neighbours;
- negotiates: anchors, concedes in shrinking steps, trades terms for price,
  walks when its numbers say walk, and retrades in diligence when it finds
  something.

**Hard to beat** — not by cheating, by being good:
- one rulebook: no firm sees anything the player could not see, no firm gets
  cheaper money or costs than its own situation earns, no firm is handicapped
  either;
- many competent firms with different edges compete away easy profit: a
  deal the player sees as obviously cheap is probably being chased by a firm
  that has the edge for it;
- the player's patterns are learned: a player who always lowballs, always
  counters by the same step, always flips, is read and priced against;
- selection: firms that make money raise bigger funds and grow; firms that
  lose it shrink, sell and fail. Over a long game the survivors are the good
  ones.

**Unique** — no two firms are the same firm:
- each firm is a specific combination of a mandate (whose money, what return,
  what horizon), an edge (cheap capital, a construction arm, a leasing team,
  relationships, patience), beliefs (its own rent, cap and cost views), the
  people who run it (named principals with careers), its history (what it has
  bought, built, sold, lost), and where it stands this month (cash, deadlines,
  maturities);
- the same building draws different plans from different firms — a lease-up
  and sell from one, a forever hold from another, a teardown to retail from a
  third — so prices differ for reasons you can read.

## 3. The firm

A firm record has five parts. Everything is in real units. Ranges are drawn
once at founding from sourced distributions (cited in code) and then move
with the firm's record.

### 3.1 Mandate — what it is

| field | meaning | examples / sources |
|---|---|---|
| `capital` | whose money | separate-account pension or insurer · open-end core fund · REIT (listed / non-traded) · closed-end value-add fund · opportunistic fund · family office · private syndicator · owner-user company · merchant builder · developer-owner · land fund · cross-border / sovereign |
| `target` | the return it prices plans at | core 6-7% unlevered (NCREIF ODCE); core-plus 8-10%; value-add 12-15% levered IRR; opportunistic 18-20%+ (PREA/INREV surveys); family office lower and patient; owner-user its cost of space |
| `leverage` | target and maximum LTV, debt type | core 0-35%; value-add 55-65%; opportunistic to the lender's limit; REITs by policy (NAREIT) |
| `horizon` | how long money can stay | open-end, family, REIT: indefinite; closed-end: 7-10-year life, 3-4-year investment period (Preqin) |
| `fund` | size, called, invested, distributed; fund number; vintage | "$180M Fund III, 2024 vintage, year 4 of 10, 62% invested" |
| `box` | what it may buy | classes, grades, size band, submarkets, stabilised / value-add / development / land, max share of the book in one submarket or tenant industry |

### 3.2 Edge — what it can do better or cheaper (earned, and moving)

| edge | what it changes, mechanically |
|---|---|
| cost of capital | the rate it discounts plans at; insurer and pension money is cheaper than a syndicator's |
| lender relationships | spread and proceeds on its loans (the loan book already prices a borrower's file and history) |
| construction arm | its own hard cost and schedule against a GC's quote; its overrun record |
| development team | the largest and most complex scheme it can run; entitlement speed |
| leasing team | months to let and the rent it signs, by class and submarket (its track record) |
| asset management | its opex and capex discipline, tenant retention |
| sourcing reach | which off-market calls it hears and how early (relationships with holders, brokers) |
| patience | how long it will wait for its price; a fund near its deadline has little |

An edge starts from the firm's type and size and then follows its record: a
firm that leased its last three buildings fast is faster next time; a builder
that overran its last two jobs carries that in its costs and its lender's
terms.

### 3.3 Beliefs — what it thinks will happen (formed, not rolled)

For each class and submarket: rent it can sign, rent growth, months to let,
exit cap, construction cost, and where the cycle is.

- **formed from what it has seen:** its broker's comps, its own rent rolls,
  the deed tape, the pipeline, the rate curve (`beliefs.ts` starts this);
- **with a durable outlook** drawn once at founding — optimist or pessimist,
  trend-follower or contrarian — sized from the real spread of analysts'
  forecasts (allowed: an agent's own disposition);
- **updated by its own results:** forecasts that came true raise its
  confidence (it weights its own view more); misses lower it.

This is where "one buyer thinks it can get higher rents than others" comes
from: its broker showed it the best comps, its own buildings in that
submarket lease well, and it is an optimist.

### 3.4 People — who runs it

Named principals (founder, CIO, head of development) with a career: where
they came from, what they built, how they have behaved in past cycles. They
age, retire and leave; a departure can spin out a new firm with the same
people's habits and the old firm's relationships split. People are the
story; the behaviour comes from §3.1-3.3 and §3.5, not from the names.

### 3.5 Position — where it stands this month

Cash, undrawn line, committed equity, debt by maturity, covenant headroom,
pipeline (jobs under way, deals under contract), deployment and fund-end
clocks, team capacity in use, concentration by submarket and class, recent
wins and losses. Position is what makes the same firm behave differently in
different months — a fund with $40M to deploy in eight months bids harder
than the same fund fully invested.

## 4. The plan library — how a firm values a building

For any building (to buy, or already owned), a firm values each plan its
mandate and edge allow, as a monthly cash-flow model built from the engine's
existing parts (`proforma.ts`, `leaseUpMonths`, `underwriteDevelopment`,
renovation capex, the loan book's terms, the tax code), using **its own**
beliefs and costs.

| plan | the cash flows | which of its own numbers decide it |
|---|---|---|
| hold as is | rent roll, rollover and re-letting, opex, capex reserve, debt service | rent and cap beliefs, cost of capital, asset management |
| lease up and hold | lease-up months, TI, commissions, free rent, then a long hold | leasing team, rent belief, horizon |
| lease up and sell | lease-up, then a sale at its exit cap in 2-4 years | rent belief, exit-cap belief, fund clock |
| reposition | renovation capex and downtime, re-tenanting at a higher grade | asset management, leasing, cost |
| convert | change of use where zoning allows (office to flats, retail to industrial) | conversion cost, the new use's rent belief |
| tear down and build | demolition, its own scheme for each use and scale it can build (retail centre, big office, flats, sheds), entitlement time, construction, lease-up, hold or sell | construction arm, development team, cost and rent beliefs, pre-leasing belief |
| assemble | the building as one lot of a larger site it is putting together | its assembly in progress, the neighbours' prices |
| occupy (owner-user) | the rent it stops paying elsewhere, fit-out, its own space need | its operations, not a market return |
| land bank | the value of waiting to build (an option: Titman 1985) | horizon, fund life, outlook |
| buy the debt / distress | a discounted note, a foreclosure, a receiver sale | distress mandate, legal capacity |

**Its value of the building** = the best plan's value at its own target
return, after its own closing costs and taxes. **Its walk-away price** is that
number. Different firms, different best plans, different numbers, for reasons
the player can read on the bid ("value-add: lease up and sell", "teardown:
retail centre").

The empty-shed example: a value-add fund that believes it can let at $9 and
sell at a 6.5% cap; a pension holding forever at 6.5% unlevered; a retail
developer whose plan is a grocery-anchored centre; a land fund with nine
years left; a sheds operator that wants it for its own logistics — five
numbers, five reasons.

## 5. The firm's month — finding, ranking, acting

Each month every firm:

1. **Hears of opportunities** by its reach: listings on the tape, broker
   calls (off-market, earlier for firms with relationships), holders it knows
   are under pressure (an estate filing, a loan maturing, a partnership
   splitting), jobs it could start on land it owns, its own assets (sell,
   refinance, renovate, hold), capital it could raise.
2. **Screens by its box** (most firms never look at most assets) and values
   the survivors with §4.
3. **Ranks options** by value over cost, against its position: cash and
   line, capacity, deadlines (deploy, fund end, maturities), concentration,
   the competition it expects.
4. **Acts** on the best: bids, approaches an owner, starts a job, lists a
   building, refinances, renovates, raises a fund, or waits.

No monthly coins. The only randomness is who hears of an opportunity first
(and that is weighted by reach).

## 6. Bidding

- **Limit:** its value (§4). Never above it — a firm that wants a deal badly
  bids closer to its limit, not past it.
- **How close to the limit it opens** is computed from the sale and from what
  it knows:
  - **sealed best-and-final:** an auction — it shades for the competition it
    expects (the first-price logic stays, only here), using the broker's
    guidance and the number of firms it believes are in;
  - **negotiated or private sale:** it opens with room, because both sides
    expect to move; how much is set by its pressure (deadline, cash to
    deploy), what it knows of the competition, and what it knows of the
    seller;
  - **pre-emptive offer:** a firm with an edge on a deal (cheap money, the
    best plan by far) may bid high early to take it off the market.
- **It thinks about the winner's curse:** in a crowded room it discounts its
  own optimism (winning against many means it was probably the most
  optimistic).
- **It reads the player:** a player who has lowballed it, retraded it or
  pulled out of deals before is priced and treated accordingly.

## 7. Negotiation — one protocol for everyone

The same protocol for every pair: player selling to a firm, player buying
from a holder or a firm, firms dealing with each other, and later leases and
loan workouts.

**Each side carries:** its limit (from §4, or for a holder §10), its
position (deadline, alternatives, pressure), its read of the other side, and
the round count.

**A round:**
1. The side receiving a number compares it to its limit and its best
   alternative (the next bid in the room; another building; waiting).
2. If acceptable, it accepts — possibly with a term attached.
3. If not, it counters. The size of its move depends on how far apart they
   are, how much room it has left, its pressure (a deadline makes it move
   faster near the end), and the round (moves shrink each round — real
   negotiators converge).
4. It can trade terms for price: a credit for a roof or a vacancy, a longer
   or shorter close, a bigger deposit, seller financing, a leaseback.
5. It walks when the other side's number is past its limit and will not move
   enough, when its patience runs out, or when a better option appears.

**What the other side shows:** its number and its stated reason (a holder's
deadline, a firm's "our plan only works at X"), never its limit.

**Memory:** how a negotiation went is recorded on both sides' records
(lowballs, retrades, walks, reliable closes) and affects the next one.

**Delays have causes**, not a dawdle roll: executors needing court sign-off,
two partners who must both sign, a lender's consent on the loan, a
committee's meeting date. The player can see the cause and the expected time.

**Retrades:** after acceptance a buyer's diligence finds what is really
there (deferred maintenance, a tenant about to leave, a title issue) and may
reprice, by how much its plan's value actually changed.

## 8. Learning, memory and selection

- **Beliefs update** from outcomes (§3.3).
- **Edges move** with the record (§3.2): leasing speed, construction cost,
  lender terms.
- **Memory of counterparties:** every firm keeps a record of each firm and of
  the player — prices paid, retrades, walks, closes — and uses it.
- **Selection:** a firm's results decide its future. Good returns let it
  raise a larger next fund (`maybeSuccessorFunds`, `firmEntryPitch` already
  model raising on a track record); poor ones shrink it, force sales, end it.
  Its people can leave and found new firms.

## 9. The population — who is in a town

- **Composition and count from real ownership by market size** (owner
  decision): the share of CRE owned by institutions, REITs, private
  investors, owner-users and cross-border capital, by metro size
  (MSCI/RCA buyer composition, NCREIF, Census/BLS for owner-users). A
  Metropolis has pensions and REITs; a small town mostly families,
  syndicators and local builders.
- **No home builders** (owner decision): no city firm builds single-family
  homes or is named like a homebuilder.
- **Builders bid on land and teardown sites**, not on finished buildings to
  hold (their business); a developer-owner that builds to hold is a different
  firm (it may buy a building as part of an assembly).
- Entry and exit follow selection (§8): new firms are raised on track records
  and on people leaving; failures and wind-downs remove firms.

### Step 2b, as built (2026-12-04): who owns the town

Step 2b answered the first bullet above with sourced tables, not a roster.
Code: `src/engine/composition.ts` (tables and pure arithmetic, every number
tagged and sourced; listed in FORMULA_LEDGER.md "Initial conditions from
sourced tables"), `rivals.ts` `initRivals` (the dealt opening) and the
entry path (`investorSeats`, `entryProfile`, `foundedLtv`, `kindNames`). Report: `tools/town-mix.mjs`
(opening against target by kind, band and class; `--drift` for years
10/30/50; `--write` for the setup page). Tests: `test/town-mix.mjs`,
`test/dealt-opening.mjs`, `test/entry-kind.mjs`.

- **How many firms.** Census CBP 2023 apartment plus nonresidential lessor
  establishments per head, by size of place (24.8-30.99 per 100k), held
  under the street's ceiling less the builders: hamlet 6, town 15, city 29,
  metro 55, giant 90 (CBP says 109; the 150-record ceiling less 60 builders
  holds it). Builders are counted apart (dev.ts `builderTarget`).
- **Which kinds.** Each built deed's owner shares come from CBECS 2018
  table 4b (owner type by floor area), less nonprofits and occupiers, the
  private part split by the KSV/RCA slide-9 owner mix by value band, REITs
  split listed / non-traded / private (Nareit, Blue Vault), institutions
  split core vs separate account (ODCE over NPI), syndicators carved from
  the private operators by Form D. Seats go to the kinds by largest
  remainder; deeds by running quotas per size-class cell, no dice. Firms
  hold about 27-29% of the stock by value at the opening; holders the rest.
- **Each firm.** Its kind is its `capital`; its leverage its own place in
  its kind's CAPITAL range (`foundedLtv`); its debt what the desks would
  write; its cash its own place under `SUCCESSOR_DRY_SHARE` of its equity,
  times the setup's rivals' money (which scales dry powder only).
- **Entry.** A new firm's kind follows the mechanism that raised it
  (spinout or endowment/pension first close: value-add; distress window:
  opportunity; local savers only: syndicator; successor: its parent's;
  the foreign wave: cross-border). Domestic entry needs a seat under the
  CBP count for the town's population now. The ceiling's base is the
  street the town opened with (`firmLive0`, 100-150) times stock growth.
  `coinFirm` and `peerLtv` are deleted.
- **What the player sees.** The setup page shows the count, the firms'
  share and the mix by kind for the chosen size, and ranks the bankroll
  among the investors (`competitorOpeningRange`, reading
  `src/data/openingFirms.json`, written by `town-mix --write`). The street
  table has a Money column (each firm's kind).
- **Draws removed.** mechanism-audit coins 24 → 22, draws 238 → 220;
  rng-audit rivals.ts 36/25 → 11/6.
- **Open.** Holders never buy yet, so the firms' share drifts up (about 9.5%
  → 79% by year 30 on the old opening) until step 8 rebuilds holders;
  `town-mix --drift` reports it. No family offices or opportunity funds at
  the opening (they arrive through heirs, splits and distress windows).
  Multifamily ownership leans on CBECS, which does not survey apartments;
  KSV is transactions, not standing stock; below RCA's $2.5M floor the first
  value band is carried down. Legacy style readers keep the cast style until
  step 10.

## 10. Private holders

Holders own most of the city (~900 buildings in a City). Today they never
buy, borrow or run their buildings; they come to market on an exit dice roll;
they negotiate off a per-kind floor table with a "dawdle" chance and a 1-100
sheet. The owner: *"Feels so artificial."*

**The rebuild — same mind, smaller plan set (hold, sell, refinance,
renovate):**

- **Each holder is a situation in real units:**
  - an estate: the decedent, heirs and their shares, estate-tax due and its
    date, executors' powers and deadline, whether heirs want income or cash;
  - a partnership: partners, shares, a buy-sell clause, whether they agree;
  - an institution: its fund life, mandate, the sector it is leaving;
  - a local family: its principals' ages, succession, which building is the
    founding one (real attachment), what the buildings pay them;
  - a receiver: the servicer's clock, the lender's recovery target.
- **Its floor** is what keeping the building is worth to it (the "hold as is"
  plan at its own required return) plus the tax and costs of selling —
  capital gains on its basis, recapture, transfer tax, the broker. A family
  that bought in 1984 with a large untaxed gain needs more; heirs who want
  cash need less.
- **Its pressure** is real: an estate's tax date, a partner who wants out, a
  fund's last year, a loan maturity. Pressure lowers the floor and speeds its
  concessions.
- **Its alternative** is named: the best offer a firm would make this month.
- **When it sells** comes from its situation (an estate settling, a fund
  ending, a maturity, a partner's exit, a family deciding it is done), not
  from a monthly hazard.
- **It negotiates on the protocol of §7.**
- **Keep:** the named register by deed, the size banding (a few major holders
  own the towers), and the memory of how the player treated them across their
  whole book.

## 11. What the player sees (owner decision: everything)

**A firm's card:**
> **Harbor Point Partners** — core-plus industrial and retail fund. Targets
> 7.5% unlevered; up to 55% LTV; 10-year holds. Fund III, $180M, 2024
> vintage, year 4 of 10, 62% invested, $68M to deploy by 2027. Owns 32 sheds,
> 20 shops, 2 offices (1.9M sf, 94% let). Leased 1.2M sf last year at 7.5
> months average. Paid 98% of appraisal on its last five buys; walked on
> three. Lenders: Granite Mutual, Harbor Bank. Run by Mara Ellison (founder,
> ex-pension CIO) and Dev Shah (head of acquisitions).
> **Believes:** Bankside industrial rent $11.20 (market $10.40), months to let
> 6 (market 8.5), exit cap 6.1%.
> **Plan:** buying stabilised sheds in Bankside; selling its two offices.

**A bid:** the firm, its price, its plan ("value-add: lease up and sell at
6.4% in 2029"), its financing and certainty, and how it has behaved with you
before.

**A private seller:** *"Estate of R. Calloway · three heirs, two want cash ·
executors must file by Mar 2027 · bought 1984 · about $2.1M tax on a sale ·
best firm offer this month $8.4M."*

## 12. What is removed completely

| what | where |
|---|---|
| the 1-100 trait sheet and everything built on it: `TRAITS`, `TRAIT_OF`, `Sheet`, `drawSheet`, `JITTER`, `WIDE`, `paramsFrom`, `sheetFromStyle`, `PROFILES`, `PROFILE_OF`, `nearestProfile`, `profilesForStyle`, `describeSheet`, rules, quirks, `siteFit`, `misreadPp` / `misreadShare` | `competitorTraits.ts` (the file goes) |
| the style tables: `styleParams`, `paramsOf` as a lookup, `styleHunt`, `MARGIN_BAND`, `SPREAD_BAND`, `firmMargin`, the CARE weights, `NEW_FIRMS` style picks, `RivalStyle` as a driver of behaviour | `rivals.ts`, `propmarket.ts` |
| the yearly thesis: `Thesis`, `thesisFit` | `strategy.ts` (the file goes) |
| decisions on the rivals RNG stream (~28 draws) | `rivals.ts` (`startOwnJob`, roster placement, releases, others) |
| one shared valuation per deal: `valueTo`'s `max(V, v.land)` floor, the single `landRead` scheme for every builder | `propmarket.ts` |
| the sealed-auction shade on every sale (kept only for sealed rounds) | `shadedBid` in `bidRound`, `landBidRound`, `roomForYourSale` |
| the selling step rule: `counterBid`, `counterSale` (accept / "final" / walk, one counter) | `actions.ts` |
| the private sellers' table: `SELLERS` floors, patience, dawdle, `OPEN_ROUNDS`, `RESERVE_KIND_LIFT`, `reserveMidOf`, `closingBand` | `acquire.ts` |
| the holder sheet: `holderSheet`, `KIND_CENTRE`, `READY_TELL`, readiness | `owners.ts` |
| holder exits on a hazard: `EXIT_HAZARD` and the draw in `tickHolders` | `owners.ts` |
| "grudge" as a number (memory becomes a record of facts) | `competitorTraits.ts`, `rivals.ts` `grudgeOf` |
| the 1-100 card and its colour chips | `ui/panels/CompetitorCards.tsx`, sheet reads in `BanksDesk.tsx` |
| "Homes" in builder names; "Dovecote Homes" | `dev.ts` `BUILDER_KIND`, `rivals.ts:168` |
| the suburban house builders and plat flow — separate clean-up after a dependency check | `homes.ts`, `growth.ts` plat sales, the Homes desk (keep anything the households' demand model needs) |

## 13. What is kept (the plumbing the new mind sits on)

| what | where |
|---|---|
| firms' books: cash, line (`lineRoom`, `drawLine`), committed equity, deeds and transfers (`transferDeed`), marks (`markRival`, `appraiseBooks`, `bookAppraisal`) | `rivals.ts` |
| the loan book and lenders: `s.cityLoans`, `acquisitionLoan`, `closingFinance`, `rivalCanClose`, refis, maturities, covenants | `rivals.ts`, `lenders.ts`, BANKING.md |
| the money ledger (`mleg` legs), the deed tape, comps and the cap read | `types.ts`, `comps.ts`, `propmarket.ts` |
| construction execution: `claimJob`, `fundJobs`, `breakGround`, `jobDelivered`, orphans and rescues | `rivals.ts`, `dev.ts` |
| distress mechanics: short sales, duress listings, `deedInLieu`, receivers, `conveyForeclosed`, `settleEstate` | `rivals.ts` |
| fund mechanics: `callCapital`, `returnCapital`, JVs, successor funds, raising on a track record | `rivals.ts` |
| the sale process: listings, rooms, best-and-final, closing, retrades (the venue; the numbers come from the mind) | `actions.ts`, `propmarket.ts` |
| belief formation (extended) | `beliefs.ts` |
| the pro forma, lease-up, development underwriting, renovation (the plan library is built from them) | `proforma.ts`, `value.ts`, `dev.ts` |
| the holders' named register by deed, its size banding, and their memory of the player | `owners.ts` |

## 14. Build order (each step one or a few small PRs)

| step | what | done when |
|---|---|---|
| **0 · Probe** | `tools/buyer-personalities.mjs`, read only: every firm and trait today; what each trait does to a bid; who is filtered out of each room and where; which plan each bidder prices; bid against limit; holders' floors against their situation | results written into BUYERS_HANDOFF.md |
| **1 · Data model** | the types for §3 and §10, the sourced ranges, the plan library's formulas, the negotiation state machine | owner approves |
| **2 · The new firm record** | every firm founded with a mandate, edge, beliefs, people and position; town composition from the real ownership mix; the new card beside the old (flag); behaviour unchanged | a town's roster reads as real firms; composition matches its sources |
| **2b · Who owns the town** | firm count from Census CBP, the kind mix from CBECS + KSV + Nareit + Form D, dealt deed by deed with no dice; entry by mechanism under the CBP count; the setup page shows count and mix (§9, "Step 2b, as built") | done 2026-12-04: opening within one deed of target per cell; draws 238 → 220 |
| **3 · Plan library, read only** | each firm values each plan on any building; shown on bids beside today's number | rooms show different plans and spreads; no behaviour changed |
| **4 · Bidding** | `bidRound`, `landBidRound`, `roomForYourSale` take limits and openings from the mind; builders to land and teardowns; no home builders | rooms hold a real mix of firms; bids differ for readable reasons; 50-year towns, `conserve`, cap read sane |
| **5 · Negotiation** | the §7 protocol, first on **buying from private holders** (owner's biggest gripe), then selling to firms, then firm to firm; holders' floors from §10 | the owner plays it: counters, splits, term trades, walks by position, delays with causes |
| **6 · The firm's month** | §5 for buying, selling, refinancing, renovating, raising; the rivals-stream decision draws removed | `mechanism-audit` draws and coins fall; 50-year towns; `money-audit` |
| **7 · Building** | the anonymous builder trade and `developerLook` become firms' development plans; how many builders there are and how often they look follows their own businesses (capacity, money, pipeline), not one look per firm per month | apartments under construction back inside real ranges (~2-5% of the stock, more only in a genuine shortage); starts and supply cycles re-measured |
| **8 · Holders decide** | §10 holders' own selling, refinancing, renovating from their situations; the exit hazard removed | exits follow situations; the tape's supply measured |
| **9 · Learning and selection** | §8: beliefs and edges move with the record; memory of counterparties; selection through fundraising and failure | firms' realised returns spread; survivors outperform over a century |
| **10 · Remove the old** | everything in §12; saves migrated (a firm becomes the nearest mandate its book and financing imply) | nothing reads a sheet, a style or a kind table |

Every engine step: the five 50-year towns (`tools/rent-collapse.mjs`),
`conserve` (seven seeds in parallel), `money-audit`, CI's smoke (including
`mechanism-audit --check`, which this work should push down), the
start-time probe, and a rebuilt playable for the owner.

## 15. How we prove they are smart and hard to beat

Measured, not asserted. A harness (`tools/competitor-proof.mjs`) reports:

- **Discipline:** across a century, no firm type loses money systematically
  at its own target; firms' realised returns spread around their targets
  (a firm that never misses is not taking risk; one that always misses is
  dumb).
- **Variety:** in a room, the share of distinct plans priced; the spread of
  limits; how often the best plan differs between bidders; the mix of firm
  types per room by class and size.
- **Headroom:** the distribution of opening bids against limits by sale
  type (sealed rounds tight, negotiated sales with room).
- **Negotiation:** for player counters of +1%, +3%, +5%, +10%, +20% over a
  bid, the share of responses that are accept / counter / term trade / walk,
  by firm type and position — never a step function.
- **Exploits (the player's cheap tricks must not print money):**
  - always lowball every listing by 15%;
  - always counter every bid by the same step;
  - buy from estates and flip to firms at market;
  - list everything and take only the top bid;
  - spam best-and-finals;
  - buy where builders cluster and sell them the land.
  Each scripted as a bot strategy in `pnpm stress`'s dominant-strategy test;
  none may beat the street's median firm over 25 years.
  Step 5's bots are in `pnpm exploits` (tools/exploit-bots.mjs): a lowball,
  same-step counters, walk-and-return, relist reset, an estate flip, a
  deposit farm, fishing, bidding against yourself, the x1.06 counter, buying
  at the ask, and an honest control. The rule there: no bot beats the median
  firm of the player's CAPITAL row (a private owner-operator) by more than
  two standard errors across seeds, on Modified Dietz returns over the run.
- **Selection:** over a century, firms in the top quartile of returns raise
  larger next funds and outlive the bottom quartile.

## 16. Speed, saves and risks

- **Speed:** ~138 firms valuing several plans on every opportunity is
  expensive. Screen by box first (most firms never look at most assets), cap
  each firm's monthly looks by its team capacity (real — a firm's people can
  underwrite only so many deals), value plans lazily (a pension never prices a
  teardown), memoise per firm per month. Budget: no more than 15% on a month's
  run time (`tools/perf-*`).
- **Saves:** old saves carry sheets and styles; step 10 migrates a firm to the
  nearest mandate from its book and financing.
- **Everything downstream moves:** firms' bids are the city's prices — land,
  the cap read, construction and rents will all shift. Intended; each switch
  measured and explained in its PR.
- **Scope:** lenders and tenants also negotiate; they join the §7 protocol
  after the competitors and holders.

## 17. The owner's decisions on record (2026-12-02)

1. **No home builders.** *"Home builders should not exist in the city as
   competitors. That's not a developer. HOME BUILDER, key word Home, not
   apartment developer."* and *"In the past I had home builders in the game as
   I was testing making a regional typical suburban American map, that is no
   longer in any plans."*
2. **Firms per town from the real ownership mix by market size: yes.**
3. **The player sees everything** — mandate, record, beliefs and plans.
4. **Private holders rebuilt on the same model.** *"Yes I hate this so much
   with private holders. Feels so artificial."*
5. **Competitors very smart, hard to beat and unique.**
6. **Start from scratch** on how competitors think; keep the books and
   plumbing.

---

## 18. Step 7 (building) handoff (2026-12-04)

Step 7 is built: every construction start in the city is a building firm's
decision (PRs 7.01-7.22, one commit each, design `step7-final`). What changed,
in order:

| PR | what |
|---|---|
| 7.01 | the builders' draws move to the "starts" stream; "dev" is the player's construction alone |
| 7.02 | `devTeam.ts`: a firm's development team (managers, slots, looks; PROJECTS_PER_PM 3 [S~]) and `tools/build-cycle.mjs` (read only) |
| 7.03 | casualty rebuilds wait REPLACE_M less the build [S Comerio & Blecher] |
| 7.04 | the ordinary pipeline share is Census completions x build time (Little's law) |
| 7.05-7.07 | the opening has the last lead's plans on file; plans on file are public (`syncFiledPlans`, planRho); the study reads to the delivery date |
| 7.08 | `plans.ts devScheme`: a firm's own scheme on a lot, assembly as a plan |
| 7.09-7.10 | builders have slots, not Infinity; the development review (`firmDevReview`) replaces the drawn look |
| 7.11 | deal partners sign out of the town's investor pool (the player's sources) |
| 7.12-7.13 | commitment is a land contract (deposit, Vickrey lift, close/start at breakM); the anonymous trade and the claim contest are gone |
| 7.14 | teardowns are redevelopment plans: the building stands, let, until the start |
| 7.15-7.16 | every building firm starts by its team; the team has a payroll (BLS OES 11-9021 / ECEC), the player's too |
| 7.17-7.18 | builders enter on an opening they can raise for and leave on a year with no work; the opening roster is pipeline sf / sf per establishment (UNDCON5, CBP 236116) |
| 7.19 | PLAN_LEAD_M = ENTITLE_MONTHS mean + construction close = 19 months [S] |
| 7.20 | trade-area centres go to the firm with the best B - price |
| 7.21 | equityStretch kept: without it a credit crunch cuts starts less (measured, seeds 11/22) |
| 7.22 | the sweep: builder firms decide on their own mind (`firmHurdle`) everywhere. Gone: `DeveloperProfile`, `developerVerdict`, `spreadFloor`, `momentumRead`, `exitRead`, `ownerBuildMargin`, `streetMargin`, the builder-shop screens in `townBuilderRead`, and every read of `Rival.builderProf`'s habits (spec, bar, floor, outlook, momentum, ltc, maxShare, maxFloors). `builderProf` stays as the builder marker; the old register (`s.builders`, `settleBuilder`, `merchantBook`) stays for saved jobs until step 10. `tools/rng-baseline.json` tightened to the measured counts. |

**Owner decisions taken by realism (recorded in the PRs):** lead parity 7.19
option (b) for now (firms carry the planning period; the player's starts do
not, gap in PARITY_PLAN.md); the player pays the team (7.16); the roster
from the square-feet rule (7.18); plans public (7.06).

**Not yet measured (the lander's run, too long for the build sessions):** the
done-when of `step7-final` section 2 on the five 50-year towns
(`tools/rent-collapse.mjs`, `tools/build-cycle.mjs`): flats under
construction / stock median 2-5%, p90 <= ~8%, above-5% months outside a
shortage <= 25%; the Little's-law ratio against build time; the
start-to-completion lag 15-34 months; starts down >= 50% within 24 months of
four falling quarters; office and industrial reports; demolitions ~0.5% a
year with age stable; builder count against the square-feet rule and CBP;
no firm over its slots; no x:lp leg outside the pool. Then BASELINE.json and
perf-identical are regenerated once with an RNG-NOTE.

**The households question (for the owner, before the band is claimed or
failed):** occupied flats grow 2.4-3.7% a year in the metros at flat
population, because renters and `islandWant` grow with the stock. If the
flats share fails only where net absorption runs at 2%+ a year at flat
population, the cause is demand, not the builders; it is never tuned away
and no starts / stock number becomes an engine gate.

**Left for later steps:** BUILD_APPETITE's buying readers and PRELET (firms
never pre-let: `tickConstructionLeasing` is player-only) — step 10 / the
lenders' step; the board coins; exits with no replacement (step 8); the
interagency construction-concentration test (lenders); region and mainland
supply; the old builder register and `Builder.prof` (step 10 save migration).
The mechanism audit stands at coins 23 / draws 199 / unsourced 240 / ledger 4
(the design's target was 23 / 198 / 238 / 4).
