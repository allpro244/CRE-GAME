# Handoff — buyers all think alike, and negotiating with them feels scripted

**The plan to build from is `COMPETITORS_REBUILD_PLAN.md`** (what the new
competitor system does, what is removed completely, what is kept, the order).
**Step 0 (the probe) is done — see "Step 0: what the probe found"; step 1,
the data model for the owner to approve, is `COMPETITORS_DATA_MODEL.md`.**
**Step 5 (negotiation) is designed in `COMPETITORS_STEP5_NEGOTIATION.md`;
its baseline is "Step 5 PR0 baseline: the negotiation probe" below.**
This file is the evidence and the owner's words behind it.

**Owner, 2026-12-02:**

> *"I hate when you sell a building it feels like all buyers think the same
> way, there needs to be a ton more variety. Need to dig into how
> buyers/competitors offer on buildings and make sure a lot of them think
> differently. There should be many different personalities and types of
> buyers in the game, but it doesn't really feel like any of them act
> different. Also a massive gripe I have is no matter what you counter with,
> if it's 1% higher, the buyer always, ALWAYS walks away. Negotiating with
> buyers does not feel real at all, feels so fake and artificial and
> scripted."*
>
> *"Can you remove all home builders as buyers, we shouldn't have any home
> builders as competing firms."*
>
> *"Every firm should look at deals completely differently."*

His screenshot: a listing with **six bids, $735K-$736K, all -27% to appraisal,
every one "Financed, but the lender is known"**, from Hollister Homes,
Okonkwo Construction, Brannigan Properties, Ferraro Builders, Brannigan
Homes, Rourke Construction.

Read `CLAUDE.md` first. Realism outranks everything; no dice where a
mechanism belongs (a firm's own taste and beliefs drawn once are allowed —
"agents' own taste draws"), no constant tuned to make a chart look right.
`AGENTS.md` for the workflow (small PRs to main, run the course check).

## Direction (owner, 2026-12-02): start competitors over from scratch

*"There could be a mix of buyers, personalities, traits, so many things. I
think I want to completely start from scratch with how competitors work."*

What that means, as agreed in the conversation:

- **Rebuild from scratch: how a competitor THINKS** — who it is, what it
  believes, how it finds and underwrites a deal, what it bids, how it
  negotiates, builds, holds and sells. Today that is ~11 fixed `style`
  labels driving tables (`paramsOf`, `styleHunt`, `MARGIN_BAND`,
  `SPREAD_BAND`, CARE weights), a few traits on top, and decisions often
  taken on monthly hazards or hashed clocks.
- **Keep: its books and plumbing** — cash, loans and the loan book
  (`s.cityLoans`, BANKING.md), deeds, marks, the money ledger and `mleg`
  legs, the deed tape. That is most of `rivals.ts` (7,605 lines; 27 engine
  files import it), and `conserve` / `money-audit` verify it every month.
  The new mind sits on top of it.
- **It is PARITY_PLAN.md done properly** (owner, 2026-11-06: one rulebook;
  each month a firm lists what it could do, values each option with its own
  beliefs, money and temperament, and acts on the best; "nothing scripted").
- **Order:** (0) the probe below; (1) a design document for the owner to
  approve BEFORE code — every firm a MIX, not one of 11 types: a capital
  source (pension, family money, PE fund, REIT, owner-user, merchant
  builder) x a strategy (lease-up-and-sell, lease-up-and-hold, redevelop,
  land bank, distress) x its own skills (leasing, building, managing) x its
  own beliefs (rents, caps, costs — formed from what it has seen) x its own
  constraints (cash, leverage, fund life, deployment deadline,
  concentration); every decision through that firm's own underwriting of
  its own plan; negotiation answered from its own position; (2) build it
  beside the old, switch decision by decision — bids first, then counters,
  then building, then holding and selling — each switch measured on the five
  50-year towns, `conserve` and `money-audit`, deleting the old style tables
  as each decision moves.

### The trait sheet goes too (owner, 2026-12-02: "I think they're bogus")

The owner's screenshot: **Harbor Point Partners**, profile **"Net-Lease
Buyer"**, with *"The plan: Assembling a block in Bankside to build on,
through 2005"*, and a 1-100 sheet in coloured chips — Prime 53, Edge 55,
Home-turf 79, Office 61, Residential 25, Retail 74, Industrial 75, Land 12,
Build 48, Hold 87, Renovation 24, Distress 30, Assembly 79, Leverage 74,
Cycle 44, Discipline 63, Cash-out 33, Upkeep 83, Capacity 27, Reach 59,
Underwriting 84, Grudge 73, Secrecy 85, Panic ??. It owns 32 industrial, 20
retail, 2 office.

Why it is bogus (`competitorTraits.ts`):
- **Incoherent.** A net-lease buyer (buys leased buildings for the income)
  whose plan is to assemble land and build, with Assembly 79 and Land 12.
  Office 61 on a firm that owns two offices against 52 sheds and shops.
- **Dice, not a business.** `drawSheet` sets each trait to its profile's
  centre plus an INDEPENDENT hash jitter — ±12 where the profile sets it,
  **±40** where it does not — so nothing ties the numbers to each other or
  to what the firm owns, earns or has done; and `paramsFrom` maps many of
  them straight onto behaviour (leverage, hold, class appetite, discipline,
  upkeep, capacity).
- **Video-game stats.** "Upkeep 83", "Secrecy 85" on a 1-100 bar are not
  things a real firm has. A real firm has a mandate, a return target, a
  leverage policy, a hold period, a fund and its life, a track record.

In the rebuild a firm is described by what it IS and DOES, in real units,
and its card shows those: e.g. *"Core-plus industrial and retail fund ·
targets 7% unlevered · up to 55% loan-to-value · 10-year holds · $180M fund,
year 4 of 10 · owns 32 sheds, 20 shops · leased 1.2M sf last year."* Its
skills and beliefs show through its record (how fast it actually leases, what
it actually paid against appraisal), not a number someone rolled. Remove
`TRAITS`/`Sheet`/`drawSheet`/`paramsFrom`/`PROFILES`, the 1-100 card and its
colour chips as the new model replaces each read (see PARITY_PLAN.md and
COMPETITORS_PLAN.md, which introduced them).

## The owner's spec: every buyer prices ITS OWN business plan

**Owner, 2026-12-02:** *"You should have buyers that offer on what they
think they can lease the building up for then sell it. Others that want to
lease it up and hold it forever. Others that will tear it down and build
retail, others that would build a massive office building, etc. Each should
have their own unique way of underwriting and they should all try to be
competitive while still trying to make money. One buyer that will want to
lease it up should think that they can get higher rents than others, I mean
there can be so so many variables."*

So a bid is not a shared valuation with a personal margin on top. Each buyer
looks at the building, picks the plan that is best FOR IT, underwrites that
plan with its own assumptions, and bids what leaves it its own required
return — then shades for the competition it sees, no further than still
making money. The same empty industrial building should draw, for example:

| buyer | its plan | what it underwrites | what it needs |
|---|---|---|---|
| value-add / merchant | lease up, sell stabilised | its own rent (some think they can beat the market), its own months to let, TI and leasing cost, the cap it will sell at, years 2-4 | a levered IRR or profit on cost ~15-20% |
| core-plus / long-term holder | lease up, hold forever | its rent view and growth, lease-up, then a long income stream at its own cost of capital | 6-9% unlevered |
| owner-user | occupy it | what renting equivalent space would cost it, fit with its operations | its cost of space, not a market return |
| retail developer | tear down, build retail | its own scheme: demolition, cost, the rent its anchors pay, its timetable | its margin on cost |
| office developer | tear down, build a big office | its scheme, its height, its pre-leasing belief, cost and time | its margin on cost |
| land banker | hold the site for later | the option value of waiting | its fund's target over its fund life |
| vulture | buy cheap from a forced seller | the worst case, a deep discount | 20%+ |

Variables that should differ by firm (traits drawn once per firm or formed
from what it has seen — not a per-deal dice roll; sourced or [K]-tagged):
its rent belief per class and submarket (optimists and pessimists; some
genuinely better leasing teams — `CARE.lease` exists), months to let, TI and
commission it expects to pay, capex budget, exit cap view, hold period, cost
of equity and debt, leverage, construction cost (its own crews and
contractor relationships), build timetable, preferred uses and building
types, location preferences, portfolio fit and concentration limits, how
much cash it must deploy and by when, how competitive it is (how far it
shades toward its limit when it wants a deal).

Competitive but disciplined: a buyer that wants the deal bids closer to its
limit; none bids past what still earns ITS required return. The spread of
plans and beliefs is what makes rooms differ — and what gives a seller's
counter something to work with.

What exists to build on: `valueTo` / `Bidder` / `maxPrice` (`propmarket.ts`
~343-452) already carries `eqPrem`, `fileSpread`, `lean`, `misShare`,
`ltvCap`, `builds` and the CARE weights; `beliefSignals` (beliefs.ts: each
firm's broker comps); the teardown/redevelopment residual for each use
(`landRead`, `devPencils`, `underwriteDevelopment` with a firm's own
`firmMargin`); the developers' own outlook and momentum traits
(`dev.ts makeDeveloper`, `momentumRead`). Today a builder's alternative plan
collapses to `max(V, v.land)` with one shared land value (see below), and an
operator's lease-up is the market clock for everyone.

## What was measured (2026-12-02, main at 9c4458f + #917)

`tools/buyer-variety.mjs` reproduces all of this (`pnpm engine` first). It
runs a town two years, then puts buildings and vacant lots through the
street's own bid round at their appraisal.

**Who the town's firms are** (metro-0, year 1; `paramsOf(r).build`):
81 living firms, **46 of them builders** — 29 `merchant`, 17 `developer` —
then family 8, core 7, reit 6, pe 4, owner-user 3, vulture 3,
opportunistic 2, slumlord 1, foreign 1. Nearly every style carries
`build > 0`.

**"Home builders" are not homebuilders.** The town's builder firms are named
off `BUILDER_KIND` in `dev.ts:291` ("Development", "Builders", "Building
Co.", "Development Group", "Construction", **"Homes"**, "Properties",
"& Partners"). *Hollister Homes* and *Ferraro Builders* are the same kind of
firm: merchant developers of offices, flats, shops and sheds. The region
map's real homebuilders (`homes.ts`, `BUILDER_WORDS`: "Meadowlark
Homebuilders" etc.) buy subdivision lots and do not bid on the player's
listings. **Open question for the owner** (asked, not yet answered): does
he want (a) builder firms out of the buyer pool for *finished buildings*
only, still bidding on land and teardown sites (recommended — that is a
merchant builder's real business), or (b) out of the buyer list entirely,
land included (then only land-banking funds buy a player's vacant lot)?
Either way, drop "Homes" from `BUILDER_KIND` so the cast does not read as
homebuilders.

**Buildings (116 bid rounds):**
- bidders per round: p25 3, median 4, p75 12
- **their own numbers do differ**: in a room, the top bidder's own value
  over the bottom's is a median **20%** (p25 7.5%, p75 46%)
- **but each bids almost exactly its limit**: walk-away over bid, p10 0.4%,
  median **1.0%**, p75 2.4%, p90 4.1%; **half of all bidders have under 1%
  of room**. Purse binds on under 1% of bidders.
- cause: every bid is the first-price shade `max x (1 - 0.104/n)`
  (`propmarket.ts` SHADE, `shadedBid`; re-shaded by position in
  `bidRound`, ~lines 827-870) — sealed-auction equilibrium. It is applied to
  every sale, including a negotiated private one, and with n = 4-12 it
  leaves 1-3%.

**The owner's screenshot was a vacant industrial BUILDING** (owner,
2026-12-02), so it went through the building round, and the six identical
bids are explained there: in `valueTo` (`propmarket.ts` ~445)
`if (b.builds) V = Math.max(V, v.land)`, and `v.land` is
`landValue(rec, e)` (`dealView`, ~301): the appraiser's land value, struck
once per deal, the same for every bidder — not even each builder's own
residual (`landMaxPrice`). An empty building's income value is low (no rent,
a lease-up ahead), so every firm that builds values it at that one land
number, shades it by the same formula for the same room, and the room prints
$735K-$736K, 27% under an appraisal that values the building. Fix: a builder
that would buy a building for its site values the site its own way (its own
scheme, cost, timetable — the land work in step 2), and a building's value
to an operator who would lease it up comes from that operator's own
lease-up view, not the market clock.

**Who is in a building room** (same 116 rounds): only four styles ever bid —
developer 418 bids, opportunistic 294, vulture 185, pe 4. **Core funds,
REITs, family offices and owner-users appeared in none.** Find why (the
filters in `bidRound`: `fitOf`, `dealRoom`, `pursuits`, the CARE weights,
`rivalsWhoCanClose`) before adding personalities: the cast exists, it is not
in the room.

**Vacant lots (120 rounds, `landBidRound`):**
- **about 59 bidders on every lot** (p25 57, p75 60): nearly every firm in
  town, so the shade `0.104 / n` is under 0.2%;
- walk-away over bid: p10 -0.5% (rounding to $1,000 puts some bids over the
  firm's own number), median 0.2%, p90 0.9%; **91% under 1%**;
- by style: merchant 3,164 · developer 1,543 · opportunistic 380 · vulture
  258 · pe 212 · family 161 · owner-user 48;
- own numbers in a room spread enormously (median top/bottom 4.6x: land
  bankers' hold values against builders' residuals), and none of it reaches
  the seller, because every bid sits on its limit.

The land path itself: `landBidRound`
(`propmarket.ts` ~2240-2275) and `landMaxPrice` (~2003). Every builder
reads **the same scheme** for the lot (`landRead(rec, econ).scheme`: one
value, one cost, one wait — per lot, not per firm); the only per-firm term
is `firmMargin(r)` (`rivals.ts:341`), a fixed hash inside its style's
`MARGIN_BAND`/`SPREAD_BAND`. Same style, same scheme, same shade → the same
number to the thousand dollars.

## Step 0: what the probe found (2026-12-02, main at 18e83a1)

`tools/buyer-personalities.mjs` (read only; `pnpm engine` first). Nine towns
(Town, City, Metropolis x three map seeds), each run 24 months, 745
firm-towns, about 2,900 building bids and 3,000 lot bids. The full output is
written by `MD=... node tools/buyer-personalities.mjs`; the numbers below are
from that run. The design built on them is `COMPETITORS_DATA_MODEL.md`.

**1. Who the firms are.** Builders are most of every town and grow with the
map: merchant 37% and developer 19% of all firms; 59 of 61 firms in a Town
and 100 of 101 in a Metropolis carry `build > 0` (a pension, a REIT and a
family office all "build"). The roster does not scale like a real market: a
Metropolis adds 40 firms over a Town, and 37 of the 40 are merchant builders
and developers; it still has one cross-border firm, six or seven REITs, about
seven core funds. 38 firms are named "... Homes" (Dovecote, Albright,
Okonkwo, Brannigan...). Only 68 of 745 have a fund vehicle.

Inside a style the firms are nearly the same firm. Each style's equity premium
is one number (merchant 10.0 for all 278, developer 9.0, REIT 6.0, family
5.0); merchant leverage is 0.80 for all, holds 3 years for all, leasing 1.00
for all. 94% of merchants and 73% of developers have no trait sheet at all.
What does differ is noise: the outlook lean is a hash spread across -0.1..+0.8
inside one style (merchants, p10-p90).

**The sheet does not describe the firm.** For firms with a sheet and 3+
buildings, the class the sheet likes most is not the class the firm owns most
in **55%** (143 of 260). Harbor Point Partners (core): sheet favours
industrial, owns 5 flats, 3 shops, 1 shed. Thorne & Boyle (family): sheet
favours office, owns 8 flats, 7 sheds, no office.

**2. What each trait does to a bid.** Each of the 26 traits set to 1 and to
100 on every firm with a sheet, on let, half-empty, empty and worn buildings
of each class and on vacant lots:
- **15 of 26 traits move no bid and no room on any tested deal**: prime,
  edge, scale, quality, build (any value over 0 builds), hold, renovation,
  distress, assembly, cashOut, capacity, reach, grudge, secrecy, panic.
  (Some act elsewhere: capacity sets the deal count, hold the sale clock,
  distress the distressed room; none changes what a firm will pay.)
- The class traits switch a firm in or out (a hard floor at 15), and do
  nothing to its price above it.
- **Leverage** moves a firm's number most (p90 28%), then **underwriting**
  (p90 8%), which is the misread: `misreadShare` gives each firm a fresh
  ±8.5% (p10/p90) hash on each building each month. The same firm values the
  same building 8% differently next month for no reason. That is the largest
  source of "variety" in a room, and it is dice.
- Upkeep (= leasing effort) moves a bid p90 2%; discipline under 1%.

**3. Who reaches a building's room.** For every building listed at its
appraisal and every living firm, the first gate of `bidRound` it fails:

| style | class not in mandate | team full (`dealRoom`) | sheet says no (`fitOf`) | can't fund the floor | bids |
|---|---|---|---|---|---|
| merchant | 94% | 4% | — | 2% | 0% |
| developer | 54% | 11% | 2% | 13% | 19% |
| core | 15% | **54%** | 14% | 12% | ~0% |
| family | 16% | **40%** | 18% | 19% | 0% |
| REIT | **71%** | 7% | 9% | 4% | 1% |
| owner-user | 27% | 32% | **39%** | 3% | 0% |
| foreign | 24% | 25% | **46%** | 4% | 0% |
| opportunistic | — | 41% | — | **46%** | 13% |
| vulture | — | 31% | 8% | 24% | 35% |

So the institutional cast exists and is kept out by three things: its deal
count is already used up (a third to a half of core, family, PE and
opportunistic firms are "team full" at month 24, from `capacity` on the
1-100 sheet); a REIT's mandate is one class; the sheet's site fit says no.
The building rooms are **developers 61% of all bids** (1,727 of 2,853), then
vultures, opportunistic, slumlords. Core funds placed **3 bids** in 468
rooms; REITs 50; family offices none.

**4. Which plan each bidder prices.** On the sampled buildings 3.8% of bids
sit on the builder's land floor `max(V, v.land)`, and 11 of 468 rooms are
all on that one shared number. It is rare overall because empty buildings
are rare in the sample (96 bids); the owner's six identical bids were exactly
that case. Everything else prices one plan: hold the income on the market's
lease-up clock. No firm prices lease-up-and-sell, redevelopment of a
building, conversion or occupation. In a room the bids are distinct (median
100% distinct to $1K) only because of the misread hash and the shade.

**5. Bids against limits.** Buildings: walk-away over bid median **1.0%**,
p75 2.1%, p90 4.9%; half of all bidders under 1% (developers 0.6%). Lots:
median **0.0%**, 94% under 1%, with a median 58 bidders on a lot. After best
and final (`finalRound`) the leader is lifted only to the cover, and keeps a
median **4.0%** of room (p75 10%; at zero in 1% of 468 rooms).
Today's `counterBid` answer (raw round, before best and final):

| counter over the bid | top bid: accept / "final" / walk | any bid: accept / "final" / walk |
|---|---|---|
| +1% | 99% / 1% / 0% | 50% / 50% / 0% |
| +3% | 71% / 29% / 0% | 17% / 83% / 0% |
| +5% | 54% / 46% / 0% | 10% / 90% / 0% |
| +10% | 25% / 31% / 44% | 4% / 6% / 90% |
| +20% | 0% / 1% / 98% | 0% / 0% / 100% |

A step function: up to the hidden number it accepts, within 5% it stops at
that number and calls it final, past it walks; once, no counter-offer.

**Not reproduced: "+1% and they ALWAYS walk."** On the street's own rooms a
+1% counter to the top bid is accepted 99% of the time and never walks; to
any bid, half are accepted and half answer "final" at their number. What the
owner saw needs a recording of the sale. Candidates the probe did not cover:
the single offer on a quiet listing (`counterSale`, its own 6% band); a
retrade offer, written with `max: price` (no room at all); or a lower bidder
(developers keep 0.6%) answering "final" at a number 0.5% higher, which
reads like a stop. Either way the rule is a step on one hidden number, and
the rebuild replaces it (§7 of the data model).

**6. Private holders.** About 215 named holders in every town whatever its
size (local 706, partnership 534, estate 354, developer 249, institution 104
over nine towns); a big town just gives each more buildings (a local family
with 159). A holder record is `id, name, kind, tier, since, note` — **no
basis, no debt, no heirs, no deadline, no income need.** Its floor is its
kind's constant (estate 0.87 of ask, institution 0.98, local 0.92...); its
"readiness" and "attachment" are hashes ±25 round its kind's centre; it
sells when a monthly hazard (`EXIT_HAZARD`, 2.6-8% a year by kind) says so.

**What the design takes from this** (`COMPETITORS_DATA_MODEL.md`):
- a firm is a mandate, an edge from its record, beliefs from what it has
  seen, and a position computed from its books — and 15 traits that do
  nothing, and the misread hash, go;
- every firm values every plan its box allows with its own numbers, so a
  room differs by plan and belief, not by a hash;
- room limits come from real things (mandate box, team size from staffing,
  money, concentration), and a firm's capacity is its people, not a trait;
- the population is computed from the town's stock and real ownership
  shares, so a Metropolis gains institutions, not 37 more builders;
- negotiation is a protocol (concession by deadline and carry, terms for
  price), and holders carry a situation with a basis, a tax bill and a date.

## Step 5 PR0 baseline: the negotiation probe (2026-12-03)

The step-5 design is `COMPETITORS_STEP5_NEGOTIATION.md`. Its PR0 records how
today's negotiation answers, before any of it changes, so each later PR is
read against these numbers. Measured on the step-4 tip merged with main
(046e17d) with `tools/negotiation-probe.mjs` (read only: every reading is
taken on a clone of the month's state).

    pnpm engine && MD=negotiation.md node tools/negotiation-probe.mjs

Defaults: one game seed of each size, run 24 months (`CITIES=1
SIZES=town,city,metro MONTHS=24 N=80 BUY_N=12 SEED=7919`); about 6.5 minutes
of one core (382 s). `CITIES=3` is step 0's setting.
`ENGINE=path/to/test/.engine.mjs` measures another build on that build's own
towns. `OUT=path.json` writes the raw rows and every mass point. Repeated
runs give the same tables to the digit. The report ends with one pass / fail
line for each of the design's checks (a) to (d) (§8.1); `CHECK=1` makes a
failed check exit 1. Today (a) and (b) pass, (c) and (d) fail.

**It measures what step 0 measured.** On the step-0 build (18e83a1) at step
0's settings (`CITIES=3`) the probe prints step 0's table above to the per
cent: 468 rooms, 2,853 bids, top bid 99/1/0, 71/29/0, 54/46/0, 25/31/44,
0/1/98; any bid 50/50/0 ... 0/0/100. Every answer in it is now the real
`counterBid`'s, and step 0's reading of the rule agrees with all 14,265.

**1. Selling to firms (`counterBid`).** The same three towns on both builds,
accept / "final" / walk:

| counter over the bid | top bid, step-4 build (169 rooms) | top bid, step-0 build (123) | any bid, step-4 (829) | any bid, step-0 (460) |
|---|---|---|---|---|
| +1% | 99 / 1 / 0 | 99 / 1 / 0 | 71 / 29 / 0 | 78 / 22 / 0 |
| +3% | 91 / 9 / 0 | 78 / 22 / 0 | 43 / 57 / 0 | 25 / 75 / 0 |
| +5% | 76 / 24 / 0 | 62 / 38 / 0 | 29 / 71 / 0 | 17 / 83 / 0 |
| +10% | 46 / 34 / 21 | 48 / 14 / 38 | 13 / 17 / 70 | 13 / 4 / 83 |
| +20% | 5 / 6 / 89 | 0 / 2 / 98 | 2 / 2 / 96 | 0 / 0 / 100 |

Step 4 moved the numbers, not the rule: all 4,145 answers on the step-4
build still follow the same step (accept up to the bidder's hidden
walk-away, "final" at the walk-away up to 5% over it, walk past that; one
counter per bidder). On the list a sale actually shows (firms that can
close, the best six) the top bid takes +3% 71% of the time and +10% 28%.
The quiet listing's single offer (`counterSale`, a 6% band, same rooms):
+1% 94/6/0, +3% 72/28/0, +5% 59/41/0, +10% 29/37/34, +20% 6/8/86; all 700
answers follow its own step (accept to the walk-away, "final" to 6% over it).

**2. Buying from holders (`negotiate`, the real talks path).** 36 named
holders' listings; first answer accept / counter / "final" / walk, then a
buyer who meets the seller halfway each round and takes a final:

| offer under the ask | first answer | how the talks end | offers (median) | price / ask (median) |
|---|---|---|---|---|
| -1% | 86 / 14 / 0 / 0 | deal at your offer 86%, took their final 14% | 1 | 99.0% |
| -3% | 86 / 14 / 0 / 0 | deal 86%, their final 14% | 1 | 97.0% |
| -5% | 83 / 17 / 0 / 0 | deal 86%, their final 14% | 1 | 95.0% |
| -10% | 0 / 100 / 0 / 0 | deal 83%, their final 17% | 2 | 93.6% |
| -20% | 0 / 94 / 0 / 6 | their final 64%, deal 31%, walked (insult line) 6% | 3 | 93.2% |

Most holders (82%) take anything from 92% of the ask on the first offer and
nothing under it, because their floor is `listingReserve`'s 0.92 x ask
fallback. The other listings (18 talked, mostly firms') are harder: 37% of
the 167 carry a firm's reserve equal to the ask, so no offer under the ask is
taken and the halfway buyer pays the ask (median 100%). On the step-0 build,
same seeds, 11% of those talks at -1% ended on the stall coin; on the step-4
build none did.

**3. Thresholds and mass points.** Today every answer is one threshold test,
so the accept share at each level equals 1 minus the CDF of the thresholds
exactly. Design check (b) holds answer by answer: `counterBid` 4,145 of
4,145, `counterSale` 700 of 700, `negotiate`'s first answer 270 of 270.
Check (a) holds too: in all five tables the accept share never rises with
the level.

Design check (c), no mass points, fails as the design writes it (two rooms
on one 4-figure ratio whose inputs differ). The probe lists every such
point; how many there are and how many rooms they hold:

| thresholds | shared ratios | rooms on them |
|---|---|---|
| seller side, top bid | 32 | 104 of 169 (62%) |
| seller side, any bid | 99 | 781 of 829 (94%) |
| quiet offer | 32 | 86 of 140 (61%) |
| buyer side, named holders | 2 | 109 of 127 (86%) |
| buyer side, other listings | 12 | 90 of 167 (54%) |
| the insult line | 16 | 222 of 294 (76%) |

Most seller-side points are hundreds of rooms in a narrow band read to 4
figures. As a reading aid (not a pass rule) the probe marks the points that
chance cannot explain: a Poisson count against the ten bins either side,
under 5% after Bonferroni's correction over the range. Those, by the rule
that sets them:
- buyer side, holders: **0.9200** (the 0.92 x ask fallback) holds 104 of 127
  holder listings (82%); **1.000** (a stamped reserve equal to the ask) 5;
- buyer side, others: **1.000** 37%, a firm asking its own reserve
  (`sellerTerms` asks max(reserve, keep x patience), so a firm with patience
  at or under 1, or whose loan sets the reserve, asks the reserve);
  **0.8800** (the lender fallback) 5%;
- the insult line, all listings: two thirds (197 of 294) sit on six numbers,
  0.8000 (0.80 x a reserve at the ask), 0.7360 (0.80 x 0.92), 0.7728 (0.84 x
  0.92), 0.7544 (0.82 x 0.92), 0.7216 (0.82 x 0.88) and 0.6800 (the ask
  share);
- seller side: **1.116** = 1 / (1 - SHADE), a lone bidder's first-price shade
  (SHADE = sqrt(3) x VALUATION_SD), 15% of top bids (41% on the step-0
  build, same towns); **1.001-1.002**, mostly the lowest bid in a room, which
  keeps only SHADE / n over every firm that heard of the deed, 16% of all
  bids;
- quiet offer: **1.001**, 5 of 140, the offer from a room's lowest bidder
  (the same SHADE / n). The lone bid's 1.116 holds 5 more, within chance.
- Not measured, read from the code: the 5% band (6% on a quiet offer) sits in
  every room, and a credible "best and final" is taken at 0.965 x the
  reservation in every room.

Design check (d), a walk only through a named mechanism (sold elsewhere, a
pursuit needing the cash), fails: of 1,542 walks, 1,370 are counters past
`counterBid`'s 5% band, 169 past `counterSale`'s 6% band and 3 under
`negotiate`'s insult line; none is through a named mechanism.

**4. Live listings, by reason and reserve source.** Listing-months over the
three runs (10,570). A holder is shown by its kind, which says why it left
the market (owners.ts `exitStory`): an institution's hold period ends (a
fund's end), a partnership splits, an estate is settled, a local family
gets out, a developer recycles.

| reason | share | priced by | sellers |
|---|---|---|---|
| (none): the owners' annual review, buildings | 72% | 0.92 x ask 100% | holders: partnership 4,378, developer 1,732, local 739, estate 581, institution 188 |
| voluntary | 14% | stamped 90%, 0.92 x ask 10% | firms 1,346; holders 148: local 60, institution 46, partnership 23, developer 13, estate 6 |
| (none), lot, distress | 9% | 0.92 x ask 99% | holders: local 345, partnership 228, developer 195, estate 136; firms 7 |
| (none), lot | 2% | stamped 100% (the owner's belief) | holders: local 98, partnership 74, developer 43, estate 31 |
| (none), distress | 2% | 0.92 x ask 100% | holders: developer 95, partnership 49, local 13, estate 2 |
| voluntary, distress | 1% | 0.92 x ask 100% | holders: partnership 55 (splits), local 1 |
| estate, distress | 0% | 0.92 x ask 100% | holders: institution 10, estate 9 |
| receiver | 1% | 0.88 x ask 100% | receivers |
| deleverage, merchant | 0% | stamped | firms |

The kind is the deed's holder in the month counted (`holderOf`), which need
not be the holder whose exit listed it. Only an estate's exit stamps
"estate", yet 10 estate listing-months sit on a deed the register gives an
institution; the cause is not traced here. PR2, which reports F by holder
kind, should stamp the exiting holder's kind on the listing.

**84.8% of listing-months are priced by `listingReserve`'s fallback** (84%
at 0.92, 1% at 0.88); at month 24 alone 42.9%, because firms' own sales were
half the tape that month. The step-0 build, same seeds: 74.7%. The holder
floor F does not exist yet; PR2 adds F against 0.92 x ask beside this table.

**What the later PRs must move** (design §9): PR4 takes the fallback share
to 0 and removes the 0.92 and 0.88 points; PR5 removes the 0.965 bar, the
insult line and the stall coin, and the buyer table must stay monotone with
no mass point; PR9 removes the seller side's step (the 5% and 6% bands).

## Selling: the marketed call opens on each firm's line (2026-12-11)

Owner: *"you can barely negotiate with any buyers when you are selling a
building ... the most they negotiate is like 1-2%."* Measured on main
(0454e5f) with `tools/sell-haggle-probe.mjs` (buy a building, list it marketed
at its appraisal, read the bid list): each bidder's walk-away sat a median
**0.6%** over its bid (18 bidders, 0.0-4.1%), because `runCallForOffers` put
the round's sealed first-price shade (`bidRound`) on the list. That is the
last word in a sealed auction with no second round, but the player's sale
has two more (best and final, the private counter), so a counter's only room
was the shade. Six months of 5% counters moved bidders 0-1.3%.

Fix: each firm's bid on a marketed call is its opening on its own line, the
rule the quiet listing (`quietOffer`) and the town's own talks
(`firmDeals.ts readOpening`) already use (`openingOnListing`), and a bidder
on the list knows how many others bid, so `buyerAnswer`'s competitive
acceptance (`roomStill`) reads your counter. Price as a share of the ask,
old -> new (`take` the top bid as it lands; `b&f` best and final; `counter`
every bidder +5% a month for six months):

| seed | take | b&f | counter +5% | counter +20% |
|---|---|---|---|---|
| 1717 | 101.8 -> 97.1 | 98.7 -> 100.7 | 101.8 -> 100.1 | - -> 98.3 |
| 4242 | 121.1 -> 100.0 | 121.1 -> 114.3 | 121.7 -> 116.2 | - -> 120.0 |
| 777 | 117.3 -> 100.0 | 117.3 -> 111.4 | 118.0 -> 116.0 | - -> 111.7 |
| 9001 | 131.6 -> 100.0 | 109.3 -> 111.5 | 131.6 -> 122.0 | - -> 120.0 |

A seller who takes the first number now gets the opening (at or under the
ask); one who runs best and final gets about the second-best walk-away; one
who counters well gets toward the top buyer's own number, and one who
overshoots it waits on the buyer's line. Open: (1) a firm's walk-away can
fall ~10% between bidding and the month's end (seed 9001, Tallow Lane: bid
$1.409M, walk-away $1.434M, re-read $1.292M with its cash at 0 after the
month), so it walks on the first counter or best and final; (2)
`test/sale-offers-surface` fails "listing still live through the book-out"
on main too (a pre-emptive call clears `callM`).

## Why a 1% counter fails

Two paths, both a three-step rule on one hidden number:

- **A bid in the room** — `counterBid` (`actions.ts` ~4967): at or under the
  bidder's `max` (its walk-away) they come up to your number; up to 5% over
  they "split the difference", but for any bid carrying a `max` the split IS
  the max, "final"; past that they walk. One counter per bidder, ever.
- **A single offer on a quiet listing** — `counterSale` (`actions.ts`
  ~4211): the same against `offer.max`, with 6%. A retrade offer is written
  with `max: price` (~3306): no room at all.

With half the bidders at under 1% of room, a 1% counter is past most limits
before anyone reads it. The buyer never counters back, its own position
(other deals, deadline, how many bidders it knows it beat, how far you
pushed) never enters, and every firm answers by the same rule.

## The plan (owner agreed with the direction; scope of step 1 to confirm)

**Owner, 2026-12-02: probe the personalities first and revamp how they work
before anything else.** So step 0 comes before any engine change:

0. **A personality probe** (`tools/buyer-personalities.mjs`, extending
   `tools/buyer-variety.mjs`). Read only; no engine change. It answers:
   - **The inventory.** Every firm in a town (several seeds and sizes): its
     style and every trait that reaches a bid — `paramsOf(r)` (build,
     classes, CARE weights, sheet), `bidderOf` (eqPrem, fileSpread, lean,
     misShare, ltvCap, builds), `firmMargin`, beliefs (beliefs.ts), cash,
     line, purse, fund life. One table: what each style actually is in
     numbers, and how much firms of one style differ from each other.
   - **What each trait does to a bid.** On a fixed set of deals (a full
     building, a half-empty one, an empty one, a teardown, a vacant lot; each
     class), take one firm and move one trait at a time across its range:
     how far its `maxPrice` moves. A trait that moves nothing is decoration.
   - **Who reaches the room, and who is filtered out where.** For each deal,
     every living firm: did it pass `dealRoom`, `fitOf`, `pursuits` /
     `wouldKeep`, `rivalCanClose`, its purse? Why core funds, REITs, family
     offices and owner-users never bid on a building (today they appear in
     none of 116 rooms).
   - **Which plan each firm is pricing** (hold the income, lease up, the
     land floor `max(V, v.land)`), and the share of rooms where every bidder
     is on the same shared number.
   - **How a room's bids sit against each bidder's limit** (today: a median
     1.0% on buildings, 0.2% on lots).
   Write the results here, then design the revamp from them: which
   personalities exist, which should (the owner's table above), and what
   each one's own underwriting is.

1. **Builders out of the building buyer pool** (small PR). Merchant
   builders / developers bid on land and teardown sites only (owner to
   confirm (a) or (b) above). Drop "Homes" from `BUILDER_KIND`. Measure:
   bidders per round and styles in the room, before and after.

2. **Every firm underwrites its own way** (several PRs). Each firm's number
   should come from its own situation, not from one shared read with a small
   margin on top. The pieces exist in part — `valueTo` / `Bidder`
   (`propmarket.ts` ~343-450: `eqPrem`, `fileSpread`, `lean`, `misShare`,
   `ltvCap`, CARE weights), `beliefSignals` / beliefs.ts (each firm's broker
   comps), `competitorTraits.ts` — extend and make them bite:
   - its own rent and exit-cap view, formed from what IT has seen (its
     broker's comps, its own buildings), not the town's index;
   - its own cost of capital by type (a pension's 6% core target is not a
     vulture's 20%), hold period and leverage;
   - what it is buying for: value-add vs stabilised, its classes and
     locations, fit with what it already owns (concentration), a 1031 or
     fund-deployment clock;
   - for land: each builder's own cost (its crews — note the per-site cost
     draw is one per site once the site-cost PR merges), its own build timetable and
     its own preferred use for the site, not `landRead`'s single scheme.
   Rule: these are the firm's own traits and beliefs (drawn once, sourced or
   [K]-tagged), never a per-deal dice roll on the outcome.

3. **Negotiation that behaves like people** (several PRs).
   - First-price shading is for sealed bids. A negotiated or private sale
     opens with room that depends on who the buyer is and how it reads the
     competition (a firm that knows it is the only bidder opens low and
     expects to move).
   - A counter gets a counter: the buyer comes partway, concessions shrink
     each round, until one side stops. More than one round.
   - Whether a buyer walks is computed from its position: its other
     pursuits (`pursuits` / `wouldKeep` already exist), its deployment
     deadline, how hard and how often the seller pushed, whether it knows it
     is the top bid — not a fixed 5%/6% band.
   - Terms, not just price: "we'll come to X if you credit the roof", a
     longer close, a deposit size.
   - Leasing already has a multi-round model worth reusing for its shape
     (`leasing.ts` `tenantAnswer`, `counterBack`, ~3716 and ~4817).

## Rules for this work

- Start from the latest `origin/main`; `pnpm engine` before any probe.
- Measure before and after with `tools/buyer-variety.mjs` (and extend it:
  rounds of a negotiation, outcomes by buyer style).
- Firm behaviour feeds land prices, the cap-rate read (`tickCapRead` reads
  the trades) and construction. After each engine change: the five 50-year
  towns (`tools/rent-collapse.mjs run|compare`, see
  RENT_COLLAPSE_HANDOFF.md), `node test/conserve.mjs` (seven seeds — run
  them in parallel with `SEEDS=<seed>`, ~1 h under load), and CI's smoke
  (tsc, fresh, rng-discipline, playable-fresh/loads, rng-audit,
  `tools/mechanism-audit.mjs --check` — the ratchet: no new coins/draws).
- Rebuild the playable (`pnpm -s package:playable`) after each landed fix and
  send it to the owner. Talk plainly and briefly.

## State at handoff

- Merged today: #908 (rent-collapse probe), #911 (cap read + free rent),
  #915 (households live two years before the game), #917 (opening cranes
  after the households; portfolio table fits).
- On branch `claude/trusting-wozniak-v3zmyf`, not yet merged: **one
  construction-cost draw per site, not per site and use** (`value.ts`
  `siteCostMult`), the owner's "mixed use is a lot cheaper" bug. Its five
  50-year runs (`TAG=fix6`) and `conserve` were running at handoff; the owner
  asked for it to be merged when they pass. Check `tools/out/logs/` and
  `tools/out/rent-collapse/fix6-*.jsonl`; if the container restarted, re-run
  them (`ENGINE=tools/out/engine-fix6.mjs TAG=fix6 node tools/rent-collapse.mjs run <i> <size> 600`).
