# The competitor rebuild — step 1: the data model (for the owner to approve)

**Status: a design for approval. No engine code is written against it yet.**
It implements `COMPETITORS_REBUILD_PLAN.md` §3-§10. The evidence is in
`BUYERS_HANDOFF.md` ("Step 0: what the probe found"), and each part below says
which finding it answers. Rules (`CLAUDE.md`): inputs are sourced facts; a
firm's or holder's own character is drawn once when it is founded (allowed:
an agent's own taste); every outcome is computed; randomness picks only *who*
hears of something first. Once you approve it, step 2 adds the record beside
the old one behind a flag.

The decisions it needs from you are in §9, at the end.

---

## 0. The shape in one picture

```
Firm ─┬─ Mandate    what it is        (capital source, target return, leverage policy, horizon, box)
      ├─ Edge       what it does well (cost of capital, crews, leasing, asset mgmt, reach, patience) ← its record
      ├─ Beliefs    what it expects   (rent, growth, months to let, exit cap, cost; per class x submarket) ← what it has seen
      ├─ People     who runs it       (named principals; the story, not the behaviour)
      ├─ Record     what it has done  (buys, sells, builds, leases, forecasts against outcomes, counterparties)
      └─ Position   where it stands   (computed each month from its books; never stored as a number someone chose)

Plan library: value(firm, building, plan) -> monthly cash flows -> NPV at the firm's own target
Negotiation:  one state machine for every pair (player, firm, holder; later tenants and lenders)
Holder:       a Situation (estate, partnership, institution, family, receiver) + the same Beliefs/Plan/Negotiation, smaller plan set
```

Everything in the old trait sheet maps to one of these, or is removed (§8).

## 1. Mandate — what the firm is

```ts
type CapitalSource =
  | "pension_sma"      // separate account for a pension or insurer
  | "core_open_end"    // open-end core fund (NCREIF ODCE type)
  | "reit_listed" | "reit_nontraded"
  | "value_add_fund"   // closed-end
  | "opportunity_fund" // closed-end
  | "family_office"
  | "syndicator"       // private syndicator (deal-by-deal LP money)
  | "owner_user"       // a company buying its own premises
  | "merchant_builder" // builds to sell (no homes)
  | "developer_owner"  // builds to hold
  | "land_fund"
  | "cross_border";    // sovereign or offshore pension

interface Mandate {
  capital: CapitalSource;
  /** The return its plans are priced at. Basis says which: unlevered (core, pension, REIT),
   *  levered IRR (closed-end funds, syndicators, builders), or cost of space (owner-user). */
  target: { basis: "unlevered" | "levered_irr" | "cost_of_space"; spreadPp: number };
  /** Target and ceiling LTV; what kind of debt it uses. */
  leverage: { target: number; max: number; kind: "none" | "perm" | "bridge" | "balance_sheet" | "construction" };
  /** Indefinite (open-end, REIT, family, owner-user) or a closed-end life. */
  horizon: { kind: "indefinite" } | { kind: "closed_end"; vintageM: number; investPeriodM: number; lifeM: number };
  /** The fund vehicle, if any (rivals.ts already carries fundSize/fundM/fundDeployed/fundEndM/uncalled). */
  fund?: { number: number; sizeUsd: number; calledUsd: number; investedUsd: number; distributedUsd: number };
  box: Box;
}
interface Box {
  classes: BuiltClass[];             // what it may own
  land: "never" | "to_build" | "to_bank";
  strategies: PlanKind[];            // §4: the plans its mandate allows
  grades: Grade[];                   // e.g. core: standard/good only
  ticketUsd: [number, number];       // smallest and largest single deal (a share of its equity)
  maxShareSubmarket: number;         // concentration limits
  maxShareTenantIndustry: number;
}
```

**Sources (one row per capital source, cited in code in step 2):**

| capital | target | leverage target / max | horizon | source |
|---|---|---|---|---|
| pension SMA / insurer | 5.5-7% unlevered | 0-30% / 35% | indefinite | NCREIF NPI/ODCE returns; PREA Investor Intentions |
| core open-end | 6-7.5% unlevered | 20-25% / 35% | indefinite | ODCE fund leverage disclosures (NCREIF) |
| REIT listed | implied cost of capital ~7-9% (Green Street) | 30-40% debt/assets / covenant 60% | indefinite | Nareit T-Tracker leverage |
| value-add fund | 12-15% levered IRR | 55-65% / 70% | 7-10 yr life, 3-4 yr investment | PREA / Preqin fund terms |
| opportunity fund | 17-20%+ levered IRR | 65-75% / lender's limit | 7-10 yr life | same |
| family office | 6-9% unlevered, patient | 0-40% / 50% | indefinite | UBS/Campden Global Family Office Report |
| syndicator | 14-18% levered IRR (LP pref 7-8% + promote) | 65-75% | 5-7 yr deal hold | syndication offering terms [S~] |
| owner-user | its cost of space (rent avoided) | 0-60% (SBA 504 to 90%) | indefinite | SBA 504 program terms |
| merchant builder | 15-25% profit on cost; 18-20%+ levered IRR | construction 55-70% LTC | to sale | today's MARGIN_BAND sources move here |
| developer-owner | yield on cost 100-200 bp over exit cap | 55-65% LTC | indefinite | development spread surveys (today's SPREAD_BAND sources) |
| land fund | 15-20% levered over fund life | 0-35% | 8-12 yr | land fund offering terms [S~] |
| cross-border | 4.5-6.5% unlevered (buying safety) | 0-40% | indefinite | MSCI RCA cross-border reports |

Within a row, each firm's number is drawn **once at founding** from the row's
range (allowed: its own mandate), then moves only with its record (§6).
`EQUITY_PREMIUM`, `MARGIN_BAND`, `SPREAD_BAND`, `BUILD_LTC_CAP`, `TICKET_PCT`
all collapse into this one table.

## 2. Edge — what it can do better or cheaper

```ts
interface Edge {
  /** Its own cost of equity against the row's centre, pp: cheap insurer money is negative. */
  equityCostPp: number;
  /** Already real: the loan book prices each borrower's file and history (lenders.ts, fileSpread). Not duplicated here. */
  construction: { own: boolean; costMult: number; scheduleMult: number; overruns: number[] } | null;
  development: { maxGsf: number; entitlementMult: number } | null;
  /** Its leasing team's measured record, by class: months to let and rent signed, each against the market's. */
  leasing: Partial<Record<BuiltClass, { monthsMult: number; rentMult: number; sf: number }>>;
  assetMgmt: { opexMult: number; capexMult: number; retention: number };
  /** Which listing shops know it (beliefs.ts shopOf already) and which holders it has dealt with. */
  reach: { shops: string[]; holders: string[] };
  /** Months it will wait for its price; falls as a deadline nears (computed from Position, not stored). */
}
```

- **Start:** from the capital source and size (a big pension has cheap
  money and no crews; a merchant builder has crews and dear money). One draw
  at founding inside each source's spread.
- **Then the record decides it** (§6): a leasing multiplier is the firm's
  own signed months and rents against the market's, weighted toward the last
  few years; a builder's costMult is its delivered cost against its budgets.
- Answers probe §2: 15 of 26 traits move no bid (capacity, reach and the
  rest are rolled and inert), and upkeep — the only "leasing skill" — moves a
  bid at most ~2%.

## 3. Beliefs — what it expects

```ts
interface Beliefs {
  /** Drawn once at founding: optimism (level, pp of rent) and extrapolation (-1 contrarian .. +1 trend-follower). */
  outlook: { optimism: number; extrapolation: number };
  /** Per class x submarket, formed monthly from what it has seen. */
  view: Record<string /* class:submarket */, {
    rentPsf: number; growth: number; monthsToLet: number; exitCap: number; hardCostPsf: number;
    /** precision it puts on its own view against the street survey (§6) */
    confidence: number;
  }>;
}
```

- **Formed from what it has seen** — `beliefs.ts` already gives each firm
  its broker's comps, its own rolls, and a lagged survey. Extended to exit
  caps (its broker's cap prints) and hard cost (its own jobs, its GC's
  quotes).
- **Outlook drawn once**, sized from the real spread of forecasters: the
  dispersion of rent-growth and cap-rate forecasts across respondents in the
  PwC/RERC/ULI surveys (step 2 cites the exact spread). Today `firmOutlook`
  hashes a lean from the id and tilts it by style; that becomes this.
- **Confidence** is the inverse of the firm's own squared forecast error,
  against the street survey's: a firm whose forecasts came true weights its
  own view more.
- Replaces `misreadShare` (a fresh hash on every deed every month, p10/p90
  ±8.5% — probe §2: the largest source of "variety" in a room, and dice). A firm's error is now its beliefs being wrong, which is the same
  for every building it looks at and visible on its card.

## 4. The plan library — how a firm values a building

```ts
type PlanKind = "hold" | "lease_up_hold" | "lease_up_sell" | "reposition" | "convert"
  | "redevelop" | "assemble" | "occupy" | "land_bank" | "buy_debt";

interface PlanValue {
  plan: PlanKind; firmId: string; bbl: string;
  /** Monthly: rent, vacancy, opex, capex, TI/LC, debt service, construction draws, sale proceeds. */
  flows: Float64Array;
  /** NPV at the firm's own target after its own closing costs, loan points and the tax code. */
  value: number;
  /** What it says on the bid: "value-add: lease up and sell at 6.4% in 2029". */
  label: string;
  /** The inputs that decided it, for the card and the bid (its rent, months, exit cap, cost, rate). */
  inputs: Record<string, number>;
}
```

The cash flows come from functions the engine already has, called with the
firm's own beliefs and edge instead of the market's:

| plan | built from | the firm's own numbers |
|---|---|---|
| hold | `dealView` / `valueTo` (Gordon on its own capital stack, roll gaps on the leases' own terms) | rent and cap beliefs, equity cost, asset mgmt |
| lease up & hold | the above + `leaseUpMonthsOf` x its leasing edge, TI_ASK, LC_NEW | leasing months and rent mult, horizon |
| lease up & sell | the above, then a sale at its exit cap at its fund clock, less `streetSaleCost` | exit-cap belief, fund end |
| reposition | `catchUpCapex` + renovation programmes (dev.ts) + downtime | capex mult, rent at the new grade |
| convert | zoning.ts use test + conversion cost + the new use's rent | its belief in the new use |
| redevelop | `underwriteDevelopment` / `landRead` schemes **per firm**: each use and scale it can build, its own cost and schedule | construction edge, cost and rent beliefs, target |
| assemble | its assembly in progress (blocks it owns) + the neighbours' asks | the site's value once whole |
| occupy | the rent it stops paying + fit-out, against its own cost of capital | space need, cost of space |
| land bank | `holdValueFor` (the option to wait, Titman 1985) at its fund life | horizon, outlook |
| buy debt | `notes.ts` / courthouse steps | distress mandate |

**Its value** = the best allowed plan's value. **Its walk-away** = that value.
A pension never prices a teardown (its box says so), so plans are valued
lazily and memoised per firm per month (§16 of the plan: ≤15% on a month).

This answers probe §4 (builders price an empty building at one shared land
number) and the owner's "every buyer prices its own business plan".

## 5. Position — computed, never chosen

Each month, from the books that exist: cash, undrawn line (`lineRoom`),
committed equity (`contractedEquity`), uncalled capital (`dealCallable`),
debt by maturity (the loan book), covenant headroom, jobs under way, deals
under contract (`dealsInHand`), deployment and fund-end clocks, team load,
concentration by submarket and class.

**Team capacity** replaces the sheet's `capacity -> dealsPerYear`: an
acquisitions team of `people` underwrites a measured number of deals a year
(industry staffing ratios, step 2 cites), and a firm's people scale with its
equity. Probe §3: "team full" keeps 54% of core and 40% of family firm-deal pairs
out of the room today, from a deal count drawn off a 1-100 trait.

**Pressure** is derived: months to the next hard date (fund investment end,
fund end, a maturity, a covenant test) and the cost of missing it. It sets
how fast it concedes (§7) and how close to its walk-away it opens.

## 6. Record, learning and memory

```ts
interface FirmRecord {
  deals: { m: number; bbl: string; side: "buy" | "sell"; price: number; appraisal: number; plan: PlanKind; counterparty: string }[];
  forecasts: { m: number; key: string; said: number; came: number }[];  // beliefs scored
  leasing: { m: number; cls: BuiltClass; sf: number; months: number; rent: number; market: number }[];
  jobs: { m: number; budget: number; cost: number; months: number; planned: number }[];
  returns: { yr: number; equity: number; irr: number }[];
}
interface CounterpartyMemory {   // one per counterparty: each firm, each holder, the player
  deals: number; closes: number; walks: number; retrades: number;
  lowballs: number;   // opened under 85% of this side's eventual number
  lastStep: number[]; // the counter steps it used, for reading a pattern
}
```

- **Beliefs** update from forecasts (§3). **Edges** from leasing and jobs (§2).
- **Memory** replaces `grudge` (a 1-100 number) with facts. How a firm
  treats a counterparty is computed from them: a party that retraded 2 of 3
  closes gets a larger deposit asked and a smaller first move.
- **Selection** (already in the engine: `maybeSuccessorFunds`,
  `firmEntryPitch`): next fund size from realised returns against target; a
  firm under water sells, shrinks, fails. People can leave and found a firm.

## 7. Negotiation — one state machine

```ts
interface Negotiation {
  id: string; item: { kind: "sale" | "lease" | "loan"; bbl: string };
  sides: [Stance, Stance];       // buyer, seller
  rounds: { by: 0 | 1; price: number; terms: Terms; reason: string; m: number }[];
  state: "open" | "agreed" | "walked" | "expired" | "in_diligence" | "closed";
  delay?: { cause: DelayCause; untilM: number };
}
interface Stance {
  party: string;                 // firm id, holder id, "player"
  limit: number;                 // its walk-away: §4 for a firm, §10 for a holder, never shown
  alternative: number;           // the next-best thing it can do instead (next bid in the room, another deal, waiting)
  carryPerMonth: number;         // what a month of delay costs it (carry, deadline value)
  deadlineM?: number;            // the hard date behind its pressure, shown with its cause
  read: { otherLimitEst: number; sd: number };  // what it thinks the other side's limit is (from memory, comps, the bids it has seen)
}
interface Terms { closeM: number; depositPct: number; credits: number; sellerFinance?: { pct: number; rate: number; termM: number }; leaseback?: { months: number; rent: number } }
type DelayCause = "probate_court" | "two_partners_sign" | "lender_consent" | "committee_date" | "servicer_approval";
```

**The rules (each a published model, not a tuned table):**

- **Opening.** A sealed best-and-final keeps the first-price shade (it is an
  auction). In a negotiated sale each side opens at its estimate of the
  other's limit, shaded toward its own by how much it fears losing the deal
  to the alternative — the bargaining range is [seller limit, buyer limit]
  and each anchors at the far end of what it believes the other will take.
- **Concession.** The size of each move is time-dependent: a side moves
  from its opening toward its limit as `(t / T)^(1/β)` of the way, where `T`
  is its deadline in rounds and `β` comes from its carry against the
  other's (Faratin, Sierra & Jennings 1998, "Negotiation decision functions
  for autonomous agents"). The split the two converge to follows the
  alternating-offers result: the side whose delay costs less keeps more of
  the range (Rubinstein 1982). Moves shrink each round by construction.
- **Accept** when the offer is at least what it expects from continuing
  (the next round's expected value less a round's carry) or at least its
  alternative.
- **Walk** when the other side's last number is past its limit and the
  other's concession rate says it will not cross in the time left, or when
  its alternative beats continuing. Not a fixed 5%/6% band.
- **Terms for price.** A side short of cash trades a lower price for a
  quicker close; a buyer worried about a roof asks a credit equal to its own
  capex estimate; an owner-user offers a leaseback; a seller with a large
  gain may take seller financing (installment sale defers the tax). Each
  term is valued in both sides' cash flows, so a trade happens when it is
  worth more to one than it costs the other.
- **Retrade** after acceptance only for what diligence finds (deferred
  maintenance, a tenant leaving, a title issue): the repricing is the change
  in the buyer's plan value, shown with its reason.
- **Delays have causes** with durations sourced in step 5 (probate
  timelines, partnership consent, lender consent periods, a committee's
  monthly calendar). The player sees the cause and expected date.

Replaces `counterBid`, `counterSale`, `SELLERS` floors/patience/dawdle,
`OPEN_ROUNDS`, `closingBand`. Leasing (`tenantAnswer`, `counterBack`) and
loan workouts join later.

## 8. The population — who is in a town

**Firm count and mix are an output of the town's stock**, not a roster:

```
firms of source c = (investable stock of the town x c's share of ownership) / (c's typical book in a market this size)
```

- **Shares of ownership by owner type and market size**: Fed Z.1 Financial
  Accounts (holdings by sector), NCREIF/ODCE (institutional AUM), Nareit
  (REIT-owned stock), MSCI RCA buyer composition (private / institutional /
  listed / cross-border / user, by market tier), Census Business Patterns
  and CBECS (owner-occupied share). **I could not pin the exact shares in
  this session**; step 2 cites each one before any number is used. The
  shape everyone reports: private capital the majority of deals, more so in
  secondary and tertiary markets; institutions and REITs concentrated in
  large metros; cross-border almost only in gateway markets.
- **Typical book by market size**: from the same sources (median holdings
  per owner type), so a Hamlet gets a few families, syndicators, owner-users
  and a local builder; a Metropolis gets pensions, REITs and cross-border
  money.
- **No home builders.** Builder names come from a list without "Homes";
  "Dovecote Homes" goes. `homes.ts` and the plat flow are removed in their
  own PR after a dependency check (§12 of the plan).
- **Builders bid on land and teardown sites**, through the redevelop and
  land-bank plans; a merchant builder's box holds no stabilised buildings.
  A developer-owner may hold what it builds.
- Entry and exit by selection (§6).

## 9. Private holders — same mind, smaller plan set

```ts
type Situation =
  | { kind: "estate"; diedM: number; heirs: { share: number; wants: "income" | "cash" }[]; taxDueM: number; taxUsd: number; executorDeadlineM: number }
  | { kind: "partnership"; partners: { share: number; wantsOut: boolean }[]; buySell: boolean }
  | { kind: "institution"; fundEndM: number; exitingSector: boolean }
  | { kind: "family"; principals: { born: number }[]; successor: boolean; founding: string /* bbl it will not sell */; incomeNeed: number }
  | { kind: "receiver"; servicerDeadlineM: number; recoveryTarget: number };

interface HolderMind {
  situation: Situation;
  basis: Record<string, { price: number; m: number; depreciated: number }>;  // per deed: what it paid, when, depreciation taken
  debt: string[];                // its loans (streetLoans.ts already holds owners' mortgages)
  requiredReturn: number;        // from its kind (an estate's heirs' cost of capital; a family's patience)
  memory: Record<string, CounterpartyMemory>;  // across its whole book (owners.ts relOf, made of facts)
}
```

- **Floor** = its "hold as is" value at its required return + the tax and
  cost of selling (capital gains on basis, depreciation recapture, transfer
  tax, broker) − what pressure costs it (an estate's tax date, a partner who
  wants out, a maturity it cannot refinance).
- **When it sells** comes from its situation: an estate's executors list to
  meet the tax date; a fund in its last year sells; a partner exercises the
  buy-sell; a maturity it cannot refinance forces a sale; a family with no
  successor sells when the principal retires.
- **Basis** is set when the register is built from the deed's history (year
  built, `since`) and the period's prices, then follows real trades.
- Replaces `SELLERS`, `holderSheet`, `KIND_CENTRE`, `READY_TELL`,
  `EXIT_HAZARD` and its draw (probe §6: a holder record today has no basis,
  debt, heirs or deadline; its floor is its kind's constant).

## 10. What the player sees

Everything except the walk-away itself (§9 question 3): the card in the
plan's §11 (mandate, fund and clock, book, leasing record, what it paid
against appraisal, its lenders, its people, its beliefs against the market's,
its current plan), each bid's plan, financing and certainty, and each holder's
situation, its tax on a sale, and the best firm offer this month.

## 11. Saves

An old firm migrates to the nearest mandate its book and financing imply:
its style picks the capital source (pe -> value-add fund, core -> core
open-end, family -> family office, owneruser -> owner-user, developer ->
developer-owner, merchant -> merchant builder, vulture/opportunistic ->
opportunity fund, reit -> REIT, foreign -> cross-border, slumlord ->
syndicator), its realised leverage sets its leverage target, its book's
classes set its box, and its record starts from its deed history. Beliefs
start from what it has seen (beliefs.ts already stores it). Holders get a
situation from their kind and a basis from their deeds.

## 12. How step 2 is checked

The roster reads as real firms on the card; the composition by size matches
its sources (printed with the source beside each share); behaviour is
unchanged (the old code still decides; `conserve` and the five 50-year towns
bit-identical with the flag off and on).

---

## Decisions for the owner

1. **Approve the shape** (§0-§9): mandate, edge, beliefs, people, record,
   position; the plan library; the one negotiation protocol; the holder
   situations.
2. **Deaths and retirements of holders.** An estate exists because somebody
   died, and a family sells when its principal retires. Nothing inside the
   city can compute a death, so I propose the one remaining draw be the
   actuarial one: each named principal's death from the SSA period life
   table at their age, an exogenous draw sized from real data (allowed under
   CLAUDE.md, "randomness at the boundary"). Retirement follows the
   principal's age and whether there is a successor (computed, no draw).
   This replaces today's flat exit hazard. Yes / no?
3. **"The player sees everything" and the walk-away.** I propose showing
   every input — the firm's target, beliefs, plan, position — but not its
   walk-away number itself, because no real buyer tells you its limit and a
   shown limit would end every negotiation at it. A skilled player can work
   it out from the inputs, which is how it is done in life. Show the number
   anyway?
4. **The mix of firms by town size.** I propose computing it from the
   town's stock and the sourced ownership shares (§8), so a Hamlet may have
   no pension fund at all and a Metropolis many. Fine, even though small
   towns will have fewer, smaller rivals than today (today a Town has
   61-65 firms, a City 80-95, a Metropolis ~100 — and the Metropolis's extra
   firms are almost all merchant builders and developers)?
