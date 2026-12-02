# The competitor rebuild — every firm runs its own business

**Owner, 2026-12-02:** buyers "all think the same way"; "no matter what you
counter with, if it's 1% higher, the buyer always walks"; "negotiating with
buyers does not feel real at all"; "every firm should look at deals
completely differently"; "buyers that offer on what they think they can
lease the building up for then sell it, others that want to lease it up and
hold it forever, others that will tear it down and build retail, others that
would build a massive office building … one buyer that will want to lease it
up should think it can get higher rents than others"; the 1-100 trait sheets
are "bogus"; "I want to completely start from scratch with how competitors
work."

This plan says what the new system does, what is removed completely, what is
kept, and in what order it is built. The evidence behind it is in
`BUYERS_HANDOFF.md`. It is the full version of the owner's earlier decision
in `PARITY_PLAN.md` (one rulebook; each firm scores its options with its own
beliefs, money and temperament; nothing scripted), and it obeys `CLAUDE.md`:
inputs are sourced facts, a firm's own traits are drawn once and allowed,
every outcome is computed, dice only choose *who*.

---

## 1. What is wrong today (short)

- **A firm is a stat sheet, not a business.** 24 traits on 1-100, each its
  profile's centre plus an independent hash jitter (±12, or ±40 where the
  profile is silent), mapped straight onto behaviour (`competitorTraits.ts`
  `drawSheet`, `paramsFrom`). Nothing ties the numbers to each other or to
  what the firm owns: a "Net-Lease Buyer" assembling land to build, Office 61
  on a firm with 2 offices and 52 sheds and shops.
- **Eleven style labels still drive the tables** behind it (`styleParams`,
  `paramsOf`, `styleHunt`, `MARGIN_BAND`, `SPREAD_BAND`, CARE weights), and a
  yearly "thesis" multiplies the sheet's fit (`strategy.ts`).
- **Decisions are often dice:** about 28 draws on the rivals stream in
  `rivals.ts` choose which lot, which use, whether a start happens, how much.
- **Everyone prices the same deal the same way.** One shared valuation per
  deal with a personal margin on top; an empty building's builders all read
  one shared land value (`valueTo`: `V = max(V, v.land)`) — six identical
  $735K bids on the owner's vacant shed.
- **Bids sit on the limit** (first-price shade `0.104/n` on every sale,
  negotiated ones included): median 1.0% of room on buildings, 0.2% on lots.
- **Negotiation is a step function** on one hidden number (`counterBid`,
  `counterSale`): accept / "final" / walk, one counter, no counter back.
- **The room is narrow:** only developers, opportunistic, vulture and PE
  funds ever bid on a building; core funds, REITs, family offices and
  owner-users appeared in none of 116 rooms. 46 of 81 firms are builders.

## 2. The new model: a firm is a business with a book, a plan library and a mind

### 2.1 What a firm IS — its mandate (in real units, set when it is founded)

| field | what it is | examples |
|---|---|---|
| **capital source** | whose money, which sets everything below | pension / insurance separate account, open-end core fund, non-traded or listed REIT, closed-end value-add fund, opportunistic fund, family office, private syndicator, owner-user company, merchant builder, developer-owner, land fund, foreign sovereign / cross-border |
| **return target** | the hurdle it prices every plan at | core 6-7% unlevered; value-add 12-15% levered IRR; opportunistic 18-20%+; family office lower and patient; owner-user its cost of space |
| **leverage policy** | how much it borrows and on what terms | core 0-35% LTV; value-add 55-65%; opportunistic up to its lender's max |
| **hold horizon** | how long its money can stay | open-end and family: indefinite; closed-end: fund life (7-10 years) with a deployment period (3-4) |
| **fund size and clock** | equity raised, deployed, and the deadlines | $180M, year 4 of 10, 60% deployed — must deploy or return, must sell by year 8-10 |
| **mandate box** | what it may buy | classes, quality, size range, locations, stabilised vs value-add vs development, max share of the book in one submarket |

Ranges come from published sources (NCREIF ODCE, PREA/INREV fund
surveys, NAREIT, ULI/PwC Emerging Trends, Preqin fund-life data), cited in
the code. A town's population of firms is drawn from the real composition of
CRE ownership by investor type for a market of its size (MSCI/RCA buyer-type
shares, Census/NCREIF for owner-users), so a Metropolis has pensions and
REITs and a small town mostly families, syndicators and local builders.

### 2.2 What a firm CAN DO — its capabilities (real, and earned)

- **teams:** a leasing team (sets how fast IT lets space and what it signs),
  an asset-management team (opex, capex discipline), a construction arm or
  none (its own cost per sf and schedule vs hiring a GC), a development team
  (can it run a ground-up job, of what scale);
- **relationships:** lenders it borrows from and at what spread (the loan
  book already prices a borrower's file), brokers it hears from first
  (off-market reach), capital partners it can raise from;
- **capacity:** how many deals and jobs its people can run at once.

Capabilities start from its type and size and then **move with its record**:
a firm that leases fast gets known for it and does it again; a builder that
overran its last two jobs carries that cost. They are what the card shows as
a record ("leased 1.2M sf last year, 7.5 months average to let"), not stars.

### 2.3 What a firm BELIEVES — formed, not rolled

Per class and submarket: the rent it thinks it can sign, rent growth, the
months to let, the exit cap, construction cost, and the cycle. Beliefs are
formed from what that firm has seen (`beliefs.ts` already starts this: its
broker's comps, its own rolls, a survey two quarters old) plus a durable
**outlook** drawn once (optimist / pessimist, by the sourced spread of
analysts' forecasts — allowed as the agent's own taste). Two firms with
different brokers, books and outlooks see the same building differently, and
a firm that has been right gains a little confidence, one that has been wrong
loses some.

### 2.4 What a firm can DO WITH A BUILDING — the plan library

For any asset it might buy (or already owns) a firm values every plan its
mandate and capabilities allow, each as a cash-flow model built from the
engine's existing parts (`proforma.ts`, `leaseUpMonths`, `underwriteDevelopment`,
the renovation capex, the loan book's terms):

| plan | cash flows it models | uses its own |
|---|---|---|
| **hold as is** | the rent roll, rollover, re-letting, capex | rent and cap beliefs, cost of capital |
| **lease up and hold** | lease-up months, TI and commissions, then a long hold | leasing team's speed and rent, hold horizon |
| **lease up and sell** | lease-up, then a sale at its exit cap in 2-4 years | rent belief, exit cap view, fund clock |
| **reposition** | renovation capex, re-tenanting at a higher grade | asset-management and leasing teams |
| **convert** | change of use (office to flats, etc.) where zoning allows | its cost and the new use's rent |
| **tear down and build** | demolition, its own scheme per use and scale (retail, a big office, flats, sheds), its timetable, lease-up, then hold or sell | construction arm, development team, cost and rent beliefs |
| **occupy** (owner-user) | the rent it no longer pays elsewhere, fit with its operations | its own space need |
| **land bank** | the option of waiting (Titman 1985) | its fund life and patience |
| **buy the debt / the distress** | a discounted note, a foreclosure, a receiver sale | its vulture mandate |

**Its maximum price is the best plan's value at its own return target**, net
of its own costs to close. The *best plan* is the firm's, so the same empty
shed draws a lease-up-and-sell bid from a value-add fund that thinks it can
let it at $9, a hold bid from a pension at its 6.5%, a teardown bid from a
retail developer that has the anchor, and a land-bank bid from a fund with
nine years left — five different numbers for five different reasons.

### 2.5 How a firm DECIDES each month — options, not hazards

Each month a firm lists what it could do: the listings and calls it has
heard of (by its reach), the jobs it could start, the assets it could sell,
refinance, renovate or hold, the capital it could raise. It values each with
§2.4, ranks by value over cost against its capacity, cash and deadlines
(deployment clock, fund end, maturities), and acts on the best. Nothing
happens on a monthly coin. Randomness is left only for who walks in the door
(which firm hears of which deal first).

### 2.6 How a firm BIDS

- **Limit:** its best plan's value at its hurdle; never above it.
- **Opening number:** set by the sale's process and what it knows. A
  sealed best-and-final round is an auction (shade toward the limit by the
  competition it expects — the first-price logic stays, but only here). A
  negotiated or private sale opens with room, because both sides expect to
  move; how much room depends on the firm (a fund that must deploy opens
  closer; a patient family opens lower) and on what the broker's guidance
  tells it about the competition (it never sees the other bids).
- **Competitive but disciplined:** a firm that wants the deal (mandate fit,
  deployment pressure, no alternatives) bids closer to its limit; none bids
  past it.

### 2.7 How a firm NEGOTIATES (sales, and later leases and loans)

A multi-round protocol, one rulebook for every firm and the player:
- Each side has a limit and a position: its other options (the
  buyer's pipeline, the seller's other bids), its deadline, how far apart the
  two are, how many rounds have passed.
- A counter gets a counter: the buyer moves part of the way, by an amount
  that shrinks each round and depends on its room and urgency (the leasing
  desk's `tenantAnswer` / `counterBack` is the shape to reuse).
- It can trade terms for price: "$X if you credit the roof", a faster close,
  a bigger deposit, a seller financing piece.
- It walks when your number passes its limit, when its patience runs out, or
  when a better option appears — not at a fixed 5-6% band. A firm you jerked
  around remembers it as a fact on its record (the old "grudge" number goes).

### 2.8 What the player sees

The firm card in real terms: *"Core-plus industrial and retail fund ·
targets 7% unlevered · up to 55% LTV · 10-year holds · $180M fund, year 4 of
10, 60% invested · owns 32 sheds, 20 shops, 2 offices · leased 1.2M sf last
year at 7.5 months average · paid 98% of appraisal on its last five buys ·
plan: buying stabilised sheds in Bankside."* What it believes is private,
read from its behaviour; a bid shows which plan it is pricing
("value-add: lease-up and sell", "teardown to retail").

## 3. What is REMOVED completely

| what | where | why |
|---|---|---|
| the 1-100 trait sheet: `TRAITS`, `TRAIT_OF`, `Sheet`, `drawSheet`, `JITTER`/`WIDE`, `paramsFrom`, `sheetFromStyle`, `PROFILES`/`PROFILE_OF`/`nearestProfile`/`profilesForStyle`, `describeSheet`, rules and quirks, `siteFit` | `competitorTraits.ts` | dice dressed as personality; replaced by §2.1-2.3 |
| the style tables: `styleParams`, `paramsOf` as a lookup, `styleHunt`, `MARGIN_BAND`, `SPREAD_BAND`, `firmMargin` (a hashed margin), the CARE weights, `NEW_FIRMS` style picks | `rivals.ts`, `competitorTraits.ts`, `propmarket.ts` | a label standing in for a mandate |
| the yearly thesis: `Thesis`, `thesisFit` | `strategy.ts` | replaced by the firm's ranked options (§2.5) |
| decisions on the rivals RNG stream (~28 draws: which lot, which use, whether a start happens, how much) | `rivals.ts` (`startOwnJob`, `initRivals` placement, epilogue/release, others) | outcomes are computed; dice only choose who (CLAUDE.md fake #6); the mechanism ratchet must fall |
| one shared valuation per deal: `valueTo`'s `max(V, v.land)` floor, the single `landRead` scheme every builder bids | `propmarket.ts` | each firm values its own plans (§2.4) |
| the sealed-auction shade on every sale | `propmarket.ts` `shadedBid` in `bidRound`/`landBidRound`, `roomForYourSale` | kept only for sealed rounds (§2.6) |
| the counter step rule: accept / "final" / walk, one counter | `actions.ts` `counterBid`, `counterSale` | replaced by §2.7 |
| the 1-100 card and its colour chips | `ui/panels/CompetitorCards.tsx` (and the sheet reads in `BanksDesk.tsx`) | replaced by §2.8 |
| "Homes" in the builders' names | `dev.ts` `BUILDER_KIND` | the cast should not read as homebuilders |
| `misreadPp` / `misreadShare` as a random per-firm error | `competitorTraits.ts` | a firm's error comes from its beliefs and information, not a hash |

## 4. What is KEPT (the plumbing the new mind sits on)

| what | where | why it stays |
|---|---|---|
| a firm's books: cash, line (`lineRoom`, `drawLine`), committed equity, deeds and transfers (`transferDeed`), marks (`markRival`, `appraiseBooks`, `bookAppraisal`) | `rivals.ts` | correct, ledgered, verified by `conserve` / `money-audit` every month |
| the loan book and lenders: `s.cityLoans`, `acquisitionLoan`, `closingFinance`, `rivalCanClose`, refis, maturities (`tickMaturities`), covenants | `rivals.ts`, `lenders.ts`, BANKING.md | the price of debt is already a mechanism; the new mind chooses, the book executes |
| the money ledger (`mleg` legs) and the deed tape / comps / cap read | `types.ts`, `comps.ts`, `propmarket.ts` | identities and price discovery |
| construction execution: `claimJob`, `fundJobs`, `breakGround`, `jobDelivered`, orphans and rescues | `rivals.ts`, `dev.ts` | how a building gets built and paid for; WHICH job to start moves to the mind |
| distress mechanics: `listShortSale`, `listUnderDuress`, `deedInLieu`, receivers, `conveyForeclosed`, `settleEstate` | `rivals.ts` | what happens when a firm fails; WHEN to sell under pressure moves to the mind |
| fund mechanics: `callCapital`, `returnCapital`, JVs (`jvFund`, `takeJv`), successor funds, `maybeNewFirm` / `firmEntryPitch` (raising on a track record) | `rivals.ts` | how money arrives and leaves; who raises becomes the mandate |
| the sale process: listings, rooms, best-and-final, closing, retrades | `actions.ts`, `propmarket.ts` | the venue stays; the bids and answers come from the mind |
| beliefs formation | `beliefs.ts` | the start of §2.3; extended, not replaced |
| the pro forma, lease-up, development underwriting, renovation | `proforma.ts`, `value.ts`, `dev.ts` | the plan library is built FROM these |
| private holders (the "Private holders" tab) | `owners.ts` | out of scope for phase 1; they get the same mind later |

## 5. Order of work (each step a small PR, measured)

| step | what | done when |
|---|---|---|
| **0. Probe** | `tools/buyer-personalities.mjs` (read only): the inventory of every firm and trait; what each trait does to a bid; who is filtered out of each room and where; which plan each bidder prices; bid vs limit | results written into BUYERS_HANDOFF.md |
| **1. Design approval** | this plan turned into the data model (types), the mandate table with sources, the plan library's formulas | **the owner approves before code** |
| **2. The new firm record** | mandate, capabilities, beliefs, fund clock on every firm, drawn at founding; new card in the UI beside the old (flag); no behaviour reads it yet | a town's roster shows real mandates; composition matches the sources |
| **3. The plan library, read only** | each firm's value of each plan on any asset; compared against today's `maxPrice` in the probe | rooms show different plans and spreads; no engine behaviour changed |
| **4. Bidding switch** | `bidRound`, `landBidRound`, `roomForYourSale` take limits and openings from the mind; builders bid on sites and teardowns (owner to confirm: land too, or gone) | probe: room composition across types, room for a counter; 50-year towns; `conserve`; cap read sane |
| **5. Negotiation** | the multi-round protocol for the player's sales (then rivals' sales to each other) | a seller's counters produce counters, splits, term trades and walks by position; the owner plays it |
| **6. Monthly decisions** | options ranked per firm (buy, build, sell, refinance, renovate, hold); the rivals-stream decision draws removed | mechanism ratchet down; 50-year towns; `money-audit` |
| **7. Build / redevelop** | the anonymous builder trade and `developerLook` become firms' development plans | starts and supply cycles re-measured |
| **8. Remove the old** | delete §3's list as each read is replaced; migrate saves | nothing reads a sheet or a style; UI shows only §2.8 |

Every engine step: the five 50-year towns (`tools/rent-collapse.mjs`),
`conserve` (seven seeds, run in parallel), `money-audit`, CI's smoke
(including `mechanism-audit --check`, which this work should push DOWN), the
start-time probe, and a rebuilt playable for the owner.

## 6. Risks and how to handle them

- **Speed.** 138 firms each valuing several plans on every listing is
  expensive. Screen first by mandate box (most firms never look at most
  assets), memoise per firm per month, value plans lazily (a pension never
  prices a teardown).
- **Everything downstream moves.** Firms' bids are the market's prices: land
  values, the cap read, construction and rents all shift. That is intended;
  measure each switch and say in the PR what moved and why.
- **Saves.** Old saves carry sheets and styles; step 8 migrates a firm to the
  nearest mandate from its book (what it owns and how it is financed).
- **Scope.** Private holders, lenders and tenants also negotiate; they come
  after the competitors work, on the same protocol.

## 7. The owner's decisions (2026-12-02)

1. **No home builders among the city's competitors.** *"Home builders should
   not exist in the city as competitors. That's not a developer. HOME
   BUILDER, key word Home, not apartment developer."* Investigated: the
   single-family house builders (`homes.ts`, `s.homes.builders`) live only on
   the region map's plats, buying finished lots, and are not in the city's
   firm roster; the city's "Homes" firms are commercial builders named off
   `BUILDER_KIND` (`dev.ts:291`, which includes "Homes") and one hand-named
   opening firm (`rivals.ts:168` "Dovecote Homes", a family landlord). So:
   no city competitor may be or be named as a home builder — "Homes" leaves
   the builder names and Dovecote is renamed; no firm's mandate is
   single-family homebuilding. **The region map's house builders go too**
   (owner, 2026-12-02: *"In the past I had home builders in the game as I was
   testing making a regional typical suburban American map, that is no longer
   in any plans"*). Removing the suburban machinery — `homes.ts` (house
   builders, plats' lot sales, houses), the player-as-land-developer plat
   flow (`growth.ts`), the Homes desk — is its own clean-up task, scoped
   separately and done after a dependency check: the households' owner-
   occupied market (`homeprice.ts`, `households.ts` buying and selling homes)
   may be part of the demand model even where nobody builds houses, and the
   region map itself (`src/citygen`) is still developed (AGENTS.md). Builders in the city keep bidding on
   land and teardown sites (their business), not on finished buildings.
2. **Firms per town from the real ownership mix by market size: yes.**
3. **The player can see everything** — a firm's mandate, record AND
   beliefs (its rent, cap and cost views, its plans for a building).
4. **Private holders: rebuild them too, second.** Investigated (below, §8).

## 8. Private holders (owners.ts, acquire.ts)

**How they work today.** Most of the city (~900 buildings in a City against
the firms' few hundred) belongs to a register of named holders derived by
hash from the deeds — estate, institution, partnership in dispute,
developer, local family, lender's receiver — banded by size so the towers
sit on a few major holders (a power law; good). They:
- never buy, never borrow on their own account, and do not run their
  buildings (the street's building-level landlord model does);
- come to market on a dice roll: one holder a month is tested against an
  exit hazard by kind, scaled by a hashed 1-100 "readiness"
  (`tickHolders`);
- carry a 1-100 sheet — attachment, ask premium, memory, readiness — each
  the kind's centre ±25 by hash (`holderSheet`);
- negotiate a sale to the player off a hard-coded table per kind
  (`acquire.ts` SELLERS: floor as a share of the ask — estate 0.87,
  institution 0.98, local 0.92 …; 2-4 rounds; a monthly "dawdle" chance),
  capped by the best bid a firm would make (their outside option, named —
  good); the rounds converge, which is better than selling to firms today;
- remember the player across their whole book (`offend`, `credit`,
  `relMult`) — good.

**The rebuild (after the competitors' bidding and negotiation).** Same mind,
smaller plan set (hold, sell, refinance, renovate):
- Each holder is a situation in real units, not a kind and a sheet: an
  estate has heirs, an estate-tax bill and executors with a deadline; a
  partnership two partners and a buy-sell clause; an institution a fund life
  and a mandate; a family its principals' ages, succession and attachment; a
  receiver a servicer's clock. Reasons to sell come from that — an estate
  settling, a fund ending, a loan maturing, a partner wanting out — computed,
  not a monthly hazard.
- Their reservation is their own value of keeping the building (the "hold as
  is" plan, §2.4) plus the tax and costs of selling; attachment is a real
  premium only where the holder has a reason for one (a family's founding
  building). The SELLERS floor table and the 1-100 holder sheet go.
- One negotiation protocol for everyone (§2.7): the player selling to a
  firm, the player buying from a family, firms dealing with each other.
- Keep: the named register by deed, the size banding, and the memory of how
  the player treated them.
- Order: holders as SELLERS move with step 5 (the negotiation protocol —
  they are the other side of most deals); their own decisions (when to sell,
  refinance, renovate) after step 6.
