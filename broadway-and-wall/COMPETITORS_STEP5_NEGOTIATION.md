# Step 5 (final): one negotiation rulebook. Holders' sourced floors land first, then alternating-offer talks with deadlines and no dice

This is the final design for step 5. Every sale in the city, whether a holder, firm, lender or the player is on either side, moves to one alternating-offers protocol in a pure module with no RNG (negotiation.ts). One offer per side per month, and a counter cancels the earlier offer (Restatement §39). The seller's asks fall in a straight line from the posted ask to a target G = max(L*, ρ) by its deadline. It accepts an offer at or above its next ask (AC_next). In its last month it takes any offer at or above its walk-away L* = max(F, O+δ) (Binmore–Shaked–Sutton). It never walks because an offer is low, so the insult and stall dice and the 0.965 credible-final bar go. The floor F comes from each holder's real situation: the after-tax keep value with §1(h)/§1250/§1411 rates by year, §1031 exchange, §1014 step-up, the estate-tax clock and liquidity (§2001(c)/§2010(c), §6075/§6161, interest at the §6621 rate), tax-exempt holders, and receivers through a generalized shortSaleFloor. It replaces listingReserve's unsourced 0.92/0.88×ask fallback and the review rule keep×(1+BUY_CLOSING). The first engine PR is the holder floors in read-only form, after two PRs that only add measuring tools. The talks protocol fixes the price at L*. If talks were wired first, the 0.92×ask placeholder would become the price of every holder listing, every harness reading would measure that placeholder, and the floors change and the protocol change would need two re-baselines that could not be told apart. The player sees every offer, the clock, the seller's situation and a rounded read of the floor worked out only from public facts. They never see L*, F, G or W. The harness has three checks. Accept curves at +1/+3/+5/+10/+20% must equal 1 minus the CDF of acceptance thresholds, with no mass point. No bot may ever buy below L*. Exploit bots (a 15% lowball, same-step counters, estate flips, walk-and-return, deposit farming, relist reset, fishing) must not beat the firm-return comparator by more than 2 SE across seeds. There are 13 small PRs, and every PR that needs a new baseline lands alone with one cause.

# Step 5: negotiation protocol (final design)

Working tree: /tmp/claude-0/wt-s4/broadway-and-wall. Line numbers below are as checked. Tags: [S] means a source, [D] means derived from [S] values or from data in the engine, and [K] means an existing judgement constant that this step deletes.

## 0. Decision: the holders' floors come before the listings protocol

The first engine PR is **holder floors, read-only** (PR2), after two tool-only PRs that record today's numbers. The pure protocol module (PR3) is inert and can land in parallel. Talks wiring (PR5) waits for floors to be live (PR4). Why:

1. The protocol fixes the price at the seller's walk-away L*. Today that walk-away, for holder listings, is `listingReserve` (propmarket.ts:1200): `li.reserve ?? li.ask * (lenderSale ? 0.88 : 0.92)`. `listHolderExit` (sim.ts:316) stamps no reserve, so the 0.92 [K] **is** the holder's floor. The monthly review (sim.ts:refreshListings, about line 609) uses a second, unrelated rule: `best - streetSaleCost(best) <= keep*(1+BUY_CLOSING)`. That rule treats a buy-side closing cost as a seller cost and ignores tax. Wiring a time-concession protocol onto these rules makes the placeholder the market price. Every harness table would then measure the 0.92, and the accept CDF would keep its mass point at -8%, the step that BUYERS_HANDOFF.md:327-333 shows.
2. Floors in read-only form are bit-identical on all seeds. PR2 measures F against 0.92×ask for each holder kind and listing reason before anything changes.
3. Floors live (PR4) and protocol live (PR5) then each re-baseline for one cause. PR5 touches only the player's path, so firm-only seeds stay bit-identical.

## 1. State shape (types.ts)

```ts
export type PartyRef =
  | { k: "player" }
  | { k: "firm"; id: string }      // Rival.id
  | { k: "holder"; id: string }    // Holder.id (owners.ts)
  | { k: "lender"; id: string };   // receiver / REO seller (Listing.receiverFor, sellerLender)

export interface NegOffer {
  m: number;                        // s.month the offer stood
  by: "buyer" | "seller";
  price: number;                    // whole dollars
  final?: true;                     // seller's offer for month T (or the firm buyer's at Tb)
  terms?: { deposit: number; closeByM: number };   // PR7
}

export interface Negotiation {
  id: string;                       // `${bbl}|${partyKey(buyer)}`: one live talk per buyer per deed
  bbl: string;
  via: "listing" | "approach" | "sale" | "quiet";
  buyer: PartyRef;
  seller: PartyRef;
  openedM: number;
  t0: number;                       // schedule start = Listing.listedM, NOT openedM (anti-farm)
  T: number;                        // seller's last month (section 3.4)
  clock: "listing" | "estate" | "fund" | "receiver" | "owner";
  A0: number;                       // posted opening ask (Listing.ask at t0; anchoredAsk)
  offers: NegOffer[];               // append-only; the last offer per side stands (§39)
  state: "open" | "psa" | "closed" | "sold-elsewhere" | "expired" | "walked";
  psa?: { price: number; deposit: number; signedM: number; closeByM: number; consentByM?: number };
  // PRIVATE. Recomputed every month, persisted only for audit tests, never in negView().
  priv?: { F: number; L: number; G: number; W?: number; Tb?: number };
}
// GameState: negs?: Record<string, Negotiation>     (optional; defaults to {})
// Listing: read?: number   (rho, section 3.3; deterministic, stamped at list)
```

`Talks` (types.ts:5841) stays as the UI's **mirror**. `mirrorTalk` writes it from the Negotiation each month, so the existing readers (AcquireDesk.tsx 978/1066, DealsPage.tsx 253/385/534, ui/next/deal.ts 48-201, PipelineNext.tsx 60, store.ts 1761-1788/2429/2447) keep working:
- `round` is the number of buyer offers.
- `maxRounds` is `round + max(0, T - s.month)` (months left).
- `final` is whether the last seller offer is final.
- `theirPrice` and `yourPrice` are the last offer from each side.
- `stalls` is deleted in PR5; its only reader, `stallRisk`, is removed.

`negView(n, s)` is the only object the UI gets. It is built from public fields alone.

## 2. Save migration (talks in flight)

There is no SAVE_VERSION bump (it stays 40). All new fields are optional. `ensureNegs(s)` runs at the end of `migrateSaveState` (save.ts:365), is idempotent, and is also called lazily by `mirrorTalk`. For each `[bbl, t]` of `s.talks` with no `s.negs[id]`:
- **listing gone and not agreed or offMarket**: delete the talk (today's behaviour).
- **open**: `offers = [{m: li.listedM, seller, li.ask}, {m: t.openedM, buyer, t.yourPrice}, {m: s.month, seller, t.theirPrice}]`. Then `A0 = max(li.ask, t.theirPrice)`, `t0 = li.listedM`, `T` as in section 3.4. The seller's standing counter is honoured: every later counter is `min(t.theirPrice, A(t+1))`, so nothing is withdrawn by the update.
- **final**: as above, with the last seller offer `final`. The player may still accept it in the next month.
- **agreed**: `state "psa"`, `psa = {price: agreedPrice, deposit: deposit ?? 0, signedM: closeByM - CLOSE_WINDOW_M, closeByM}`. The deposit already left the player's cash when it was posted, so nothing moves.
- **offMarket**: `via "approach"`, `clock "owner"`.
- **dropped state**: the `lowballMs` insult shut-out months (types.ts:4409) no longer block talks. The field stays readable until PR8 folds it into memory. `stalls` is dropped.

Fixture test (PR5): v40 saves with one talk of each kind (open, final, agreed with deposit, offMarket, package) load, resume and close deterministically. Running the migration twice is a no-op.

## 3. Formulas

### 3.1 Holder floor F (holderFloor.ts, new, rng-free)

Inputs:
- K = the holder's **keep value**, from `propmarket.ts:valueTo(s.econ, view, bidder).V`. The bidder is **rebuilt on the firm model**: its cost of capital and leverage come from the firmMind.ts `CAPITAL` row for the holder's capital type, through `mindOf`-style construction. It replaces the [K] tables HOLDER_STYLE/holderBidder (ownership.ts:418-430). This needs `assetRate` exported (plans.ts:157) and `rate?` added to `PlanOpts` (plans.ts:86).
- c = sale cost: `rivals.ts:streetSaleCost(P, s)/P` (STREET_SALE_COST + transferTaxRate). It replaces the duplicate OWNER_SELL_COSTS 0.03 (streetLoans.ts:157).
- B = adjusted basis: purchase price and month from the register (`owners.ts:holderOf`/`register`, the public deed), plus capex, minus accumulated depreciation D. D comes from `tax.ts:depreciableBasis` × years / `deprLifeYrs` (27.5/39 [S: IRC §168(c)]).

**Tax on a sale at price P** [S: IRC §1(h), §1(h)(1)(E), §1411]:
`G(P) = P(1-c) - B`
`T(P) = τ1250(y)·min(max(G,0), D) + τg(y)·max(G - D, 0) + niit(y)·max(G,0)`
- τg(y) is 20% for 2000 to May 2003, 15% to 2012, and 20% from 2013.
- τ1250 is 25%.
- niit is 3.8% from 2013, individuals only [S].

N(P) = P(1-c) - T(P) is piecewise linear and increasing, so its inverse N⁻¹ is closed-form on each segment.

**Lock-in (deferred tax a keeper might never pay)** [D: present value of a tax paid at the first sale arrival and forgiven at death, constant hazards, §1014]:
`Tdef = T(K)·λs/(λs + λd + r)`
- λd is the holder's death or exit hazard (`owners.ts:EXIT_HAZARD`, line 669).
- λs is its voluntary-sale hazard (same table).
- r is from its CAPITAL row.

**Floors:**
- F_tax = N⁻¹(K - Tdef).
- F_exch = (K - Tdef)/(1 - c - c_buy) [S: §1031(a)(3), 45/180 days, from 1984; c_buy = BUY_CLOSING, propmarket.ts]. It applies only if a replacement listing in the holder's size band exists in `s.listings`. That is a mechanism, not a draw.
- **F = min(F_tax, F_exch).** The holder sells if either route beats keeping.
- Exempt holders (§501(a) pension, endowment or church; §857 REIT distributing gains) have T ≡ 0, so F = K/(1-c) [S].
- Partnership holders (if the Holder record carries more than one partner) use F = max over partners of their per-share floors [S: RUPA §401(j), unanimity outside the ordinary course].

**Estate** (`types.ts:holderExit`, line 4745, set in `owners.ts:tickHolders` at 827/850): the basis is stepped up to fair value (§1014), so T is about 0.
- Gross estate GE = `holdingsOf` (owners.ts:432) at `value.ts:marketAppraisal`, plus cash from `ownership.ts:holderAccounts` (line 446).
- Tax E = τest(y)·max(0, GE - X(y)), using the §2001(c) top rate and the §2010(c) exclusion by year [S]: 2000 $675k at 55%, 2002 $1M at 50%, 2004 $1.5M at 48%, 2006 $2M at 46%, 2009 $3.5M at 45%, 2011 $5M at 35%, 2013 $5.25M at 40%, 2018 $11.18M, ... 2026 $15M (OBBBA), then indexed by `market.ts:dollarLevel` (CPI-U [S: BLS]).
- Shortfall S = max(0, E - cash).
- C_wait = S·r6621·m_sell/12, where r6621 = federal short-term rate + 3pp [S: §6621(a)(2); short rate from `market.ts:shortIndexOf`] and m_sell = 1/h (section 3.4).
- **F_estate = (K - C_wait)/(1-c).**
- The executor sells without a court [S: NY EPTL 11-1.1(b)(5)].

**Receiver or lender sales**: `recoveryFloor(debtor)` is `propmarket.ts:shortSaleFloor` (line 1137) generalized. It replaces `rowOn(rival)` with the loan row of any debtor (StreetTie, types.ts:3807). The formula is unchanged and no new numbers are added. It replaces the 0.88 fallback.

**Firm as seller**: F_firm solves `disposalNet(P)` (rivals.ts) = the firm's best hold value (`plans.ts:planValues`/`bestPlan`). It uses `gainsTaxOn`, which is flat 25% until PR11, when it moves onto the same tables as above.

### 3.2 Walk-away L* [S: Binmore–Shaked–Sutton 1989, outside option]

`L*(t) = max(F(t), O(t) + δ)`
- O is the best standing rival bid on the deed this month.
- δ is the engine's price rounding unit ($1k, the existing tick [D]).
- L* is recomputed every month, because K moves with the market and O moves with bids.

### 3.3 Seller's target and posted path [S: Faratin–Sierra–Jennings 1998, linear tactic β=1; β=1 is the only member of the family with no free parameter]

- ρ = the seller's read of market value, set at list as `Listing.read`. For holders it is `ownersView` (actions.ts:2005) **without** its noise term: `value × r^STICKY`. No new draw, so the "sales" stream is untouched. For firms it is their `marketAppraisal`.
- `G = max(L*, ρ)`: the seller does not concede its posted asks below what it believes the market pays.
- `A(t) = G + (A0 - G)·(1 - (t - t0)/(T - t0))` for t0 ≤ t ≤ T. A0 is `anchoredAsk` (propmarket.ts:1177).

If the clock is public, a buyer can work out G from two asks. L* stays hidden unless L* ≥ ρ, which means a locked-in seller, whose final really is its bottom.

### 3.4 Clock and hazard

- Listing: T = `Listing.expiresM` (drawn at list from LISTING_LIFE_M [6,12], sim.ts:76/340; an exogenous contract term that is kept).
- Estate: T = min(expiresM, death month + 9) [S: §6075(a)]. Add +12 if S > 0 [S: §6161, Treas. Reg. 20.6161-1(a)(1), illiquid estate]. §6166 is off for passive rentals [S: Rev. Rul. 2006-34].
- Fund: T = the firmMind Horizon `closed_end` endM. `fundEndM` (types.ts:3547) is the LP **vote** month and is shown publicly. It is not the deadline.
- Receiver: the court sale date.
- Owner approach: T = ∞, so the path is flat at A0. The off-market rule stays `ownerFloor`/`OWNER_ROOM` (actions.ts:2149-2153, already draw-free), with ownerFloor's base switched to F in PR10.
- Tape hazard: `h = (comps in class over the last 12 months / 12) / (live listings in class)`. This is the inverse of months of supply [S: NAR months-of-supply definition] from `s.comps` (comps.ts) and `s.listings`. Classes with no comps fall back to the citywide h.

### 3.5 Seller's answer (each month, in one review per listing)

All standing offers on the deed are collected: rivals' bids from `bidRound` (propmarket.ts:798) and the player's from `s.negs`. They are ranked by expected value `EV(b) = (1-p_fail)·b + p_fail·(deposit + A(t+1))`. Until PR8, p_fail = 0.

1. **Accept** the best b if `b ≥ A(t+1)` [S: AC_next, Baarslag et al. 2014], or if `t = T` and `b ≥ L*(T)`. Anything above the walk-away beats expiry, and the deadline effect is emergent [S: Roth–Murnighan–Schoumaker 1988].
2. **Counter** every other buyer with `A(t+1)`, marked `final` when t+1 = T. A counter never rises above that buyer's standing counter, which rules out reneging.
3. **End** only when the deed is sold to someone else, the clock expires (the seller keeps the property; F is the keep-equivalent), or the situation changes (death starts the estate clock with a new T and F). Each is announced. **There is no walk for a low offer.**

### 3.6 Firm as buyer (PR9 for the player's sales, PR12 for firm↔holder/firm)

- W = `plans.ts:firmLimit` (line 770, capped by `dealLtvCap`).
- Opening on a listing: today's `bidRound` bid, `max·(1-SHADE)` with SHADE = √3·VALUATION_SD [D, existing].
- Opening on a quiet sale or approach with no posted ask [S: Riley–Zeckhauser 1983 and Myerson 1981, posted-price optimum]: `b0 = argmax_b (W - b)·Φ((ln b - ln R̂)/VALUATION_SD)`, solved by bisection. R̂ = the firm's read of the seller's floor (marketAppraisal, adjusted by the public situation card, section 5).
- Path: `b(t) = b0 + (min(W, ρ_f) - b0)·(t - t0)/(Tb - t0)`, rising to W only at Tb. Tb is the firm's **private** horizon: its next pursuit commitment month (`propmarket.ts:pursuits`, line 674, exported) or Horizon endM, whichever is first. Because Tb is private, the player cannot work out W from the firm's path.
- Accept the seller's ask a [S: BRW 1986 one-sided breakdown; κ = e^{-h} is the chance the deed is still there next month] if `a ≤ b(t+1)` or `(W - a) ≥ κ·(W - b(t+1))`.
- Walk only at Tb with a > W, or when a pursuit with more surplus needs the same cash (a mechanism through `pursuits`).
- `walkOf` (559) and `finalRound` (587) are deleted in PR12.

### 3.7 Memory (PR8) [S: Laplace's rule of succession, generalized to a prior centred on the street]

`p_fail(buyer) = (fails + 2·r̄)/(signed + 2)`
- r̄ is the street's PSA fail rate (signed PSAs that failed, trailing 60 months; a counter on the tape added in PR7).
- With no history, p_fail = r̄.
- The same record (talks, walks, closes, fails, lowballs) replaces `lowballMs`. Its readers are `quietFeeRate` (actions.ts:2871) and actions.ts:4006.
- Memory never lowers F, G or L*. It only ranks competing offers. This is the anti-farm property.
- A failed contract leaves the seller its building back, worth F, and no more (2027-01): the deposit it keeps pays for the months and the second marketing the failure cost it (liquidated damages). Counted as a gain, it let a buyer who fails beat one who closes on any offer within 1.5% of F.

### 3.8 PSA and terms (PR7)

- `forfeitDeposit` (acquire.ts:778) today pays nobody. It will pay the **seller** [S: PSA liquidated damages]: the holder's account (`holderAccounts`) or the firm's cash, with an mleg entry.
- The CMBS servicer is deemed to consent after 10 business days [S: standard PSA], which fits inside the month round.
- A retrade is a new offer under §3.5 and is recorded in memory.
- MAX_TALKS=4 [K] (acquire.ts:719) is deleted. You can only sign what you can post.
- DEPOSIT_PCT=0.015 and CLOSE_WINDOW_M=3 become buyer-chosen terms valued by the seller through EV. They need sources (see risks).

## 4. Engine inputs (file:function)

- **owners.ts**: holderOf 387, register 324, holdingsOf 432, tickHolders (holderExit 827/850, holderPend 866), EXIT_HAZARD 669, HolderRel 453.
- **ownership.ts**: holderAccounts 446, CASH_MONTHS, holderBidder 421 (replaced).
- **firmMind.ts**: CAPITAL, mindOf 323, Horizon endM, `founding` (hash01 taste; also used for holders' taste).
- **propmarket.ts**: valueTo 441, walkOf 559, finalRound 587, pursuits 674, bidRound 798, sellerTerms 1079, shortSaleFloor 1137, sellerBasis 1172, anchoredAsk 1177, purseFloor 1195, listingReserve 1200, SHADE, BUY_CLOSING.
- **plans.ts**: PlanOpts 86, assetRate 157, planValues 612, bestPlan 754, firmLimit 770.
- **rivals.ts**: gainsTaxOn 4421, streetSaleCost 7635, disposalNet, dealLtvCap 2429, spreadAdj 2517.
- **streetLoans.ts**: OWNER_SELL_COSTS 157, ownerCloses 171 (no gains tax today).
- **tax.ts**: depreciableBasis 215, deprLifeYrs 228, INCOME_TAX_RATE 158.
- **market.ts**: shortIndexOf 479, dollarLevel 779.
- **value.ts**: marketAppraisal 4607.
- **comps.ts**: s.comps.
- **competitorTraits.ts**: VALUATION_SD 616.
- **actions.ts**: buyListing 710, ownersView 2005, ownerFloor 2153, ownerAnswersCall 2185, approachOwner 2215, counterOffMarket 2664, quietFeeRate 2871, roomForYourSale 2915, quietOffer 2967, bestAndFinal 3190, saleTaxQuote 3429, counterSale 4213, tickListingAbsorption 4601, counterBid 4968.
- **acquire.ts**: reservationOf 334, CLOSE_WINDOW_M 701, MAX_TALKS 719, DEPOSIT_PCT 726, forfeitDeposit 778.
- **sim.ts**: LISTING_LIFE_M 76, listHolderExit 316, refreshListings 356 (review about 609), month order 867 → 933/938/943 → 1766/1769.
- **offmarket.ts**: callOwner 140-170.
- **save.ts**: SAVE_VERSION 99, migrateSaveState 365.

## 5. What the player sees each round

The view is `negView`, rendered in OfferDesk (AcquireDesk.tsx:895). It **never** contains L*, F, G, W, Tb or a share. A unit test asserts that no number in the view equals any `priv` value.

- **Situation card** (public records):
  - seller name and kind;
  - purchase month and price (the deed);
  - years held;
  - tax status (taxable, exempt, REIT, estate);
  - estate: date of death, due date, whether an extension applies;
  - fund: the LP vote month;
  - receiver: the court;
  - months on market and the listing's term.
- **Ladder**: every offer by both sides with its month, the seller's current ask, and how much it moved. The last month shows FINAL.
- **Competition**: the number of other parties in talks and the best standing bid (O).
- **Your read**: F worked out from the card alone across the ends of the basis-bucket range. It is shown as a band rounded to two significant figures and labelled as an estimate from public facts.
- **Actions**:
  - Offer, one per month. It replaces your standing offer, with a §39 notice: "countering withdraws your right to take their $X".
  - Accept their standing ask.
  - Walk.
- **Month tick**: one of accepted (go to the PSA screen), countered (with the amount moved), final, sold to another buyer at $Z, expired (seller keeps it), or situation changed (for example "owner died; executor must pay by M").
- **PSA screen**: price, deposit posted, close-by date, consent status, financing. The forfeit wording says the seller is paid.
- **Selling** (Sale.tsx; AcquireDesk 406/532/549):
  - the firm's bid ladder;
  - the firm's card (capital type, fund vote month, how many deeds it is chasing);
  - the counter input defaults to its latest bid. The ×1.06 default (Sale.tsx:361/408) is removed as [K].
  - The firm's answer each month is accept, counter b(t+1), final at Tb, or walk with its reason.

## 6. RNG

- **Removed**, both on the player-only path, in PR5:
  - the insult shut-out `rrange(next, rival?18:10, rival?30:18)` (acquire.ts:566, econ);
  - the stall coin `rrange(next,0,1) < stallRisk` (acquire.ts:620, econ).
  - Firm-only seeds stay **bit-identical**.
  - Played games: the econ stream counter is saved, so a loaded save diverges from the first removed draw onward, and its future re-rolls. We accept this; there are no burn draws, because a dead draw would be a keeper in the mechanism audit. Shut-outs already stored are dropped at migration. Scripted-player traces (playable smoke) re-baseline in PR5.
- **Removed in PR12**, landed alone and re-baselined: callOwner's FISHES `rrange(s,24,60,"rivals")` (offmarket.ts:164) and its 0.9×reserve band. Removing these shifts the rivals stream, so firm-only seeds change.
- **Kept** (exogenous boundary draws): LISTING_LIFE_M (the contract term), ownersView's OPINION_SD noise for off-market owners [S: Goodman & Ittner 1992], EXIT_HAZARD deaths, bidder valuation noise (VALUATION_SD).
- **New guard**: tools/rng-discipline.mjs has no list of files that must stay RNG-free today. PR1 adds `RNG_FREE = ["src/engine/negotiation.ts", "src/engine/holderFloor.ts"]`, which fails if either file imports rng, rrange, gauss or hash01.
- **Mechanism audit** (tools/mechanism-audit.mjs) baseline: entries are deleted as each draw or constant goes. The taste class (`founding` hash01) is reused for holders.

## 7. Removals

- `listingReserve` 0.92/0.88 fallback (after PR4 every listing creator stamps `reserve`, and a tool asserts there are no unstamped live listings).
- The review rule `keep*(1+BUY_CLOSING)` (sim.ts about line 609).
- HOLDER_STYLE [K].
- OWNER_SELL_COSTS duplicate.
- `reservationOf`'s `repFloorMult`/`soured` terms (acquire.ts:334) and the credible-final `recentLowballs<2`/`0.965` bar.
- The insult and stall draws.
- MAX_TALKS.
- The ×1.06 UI defaults.
- The flat 25% `gainsTaxOn` (PR11).
- `walkOf`/`finalRound`/FISHES/the 0.9 band (PR12).
- econstress H28 thresholds `edge>4`/`winRate>0.7` [K].
- `ownerAnswersCall`'s early return (actions.ts:2185) is fixed so the keeper plan K is always evaluated (PR10).

## 8. Tests and harness

1. **tools/negotiation-probe.mjs** (PR0; rerun in every PR):
   - Player as seller: counters at +1/+3/+5/+10/+20% over the top bid and over any bid. Accept, counter and walk shares (the BUYERS_HANDOFF table).
   - Player as buyer: offers at -1/-3/-5/-10/-20% of the ask.
   - Threshold CDF for each room.
   - **Pass, with no tuned numbers**:
     - (a) the accept share is monotone in the level;
     - (b) the accept share at each level **equals** 1 - CDF of the acceptance thresholds the probe works out from engine internals (exact, since the engine is deterministic);
     - (c) the threshold distribution has no mass point: no two rooms share a threshold ratio unless their inputs are identical (today's 0.92 and 5% band are mass points);
     - (d) a walk before the party's deadline happens only through a named mechanism (sold elsewhere, a pursuit needing the cash).
2. **Invariant** (exact, every bot, every seed): no purchase price is below the seller's L* that month. An estate flip's profit per deed is at most C_wait minus round-trip costs (BUY_CLOSING + streetSaleCost).
3. **Exploit bots** (econstress STRATS, PR1): lowball 15% every month; same-step counters (N per month); walk-and-return; relist reset (wait out expiry); estate flip (buy from estates, resell at once); deposit farm (sign and forfeit); fishing (approach every owner); bid against yourself; sell counter at ×1.06; buy at ask (today's `executePurchase`); and an honest baseline.
   - **Pass**: each bot's Modified Dietz return on the money ledger (mleg), over 20 years and 8 seeds, is at most the **firm-return comparator** (the median firm of the matched CAPITAL row on the same seeds) plus 2 SE across seeds. This is a statistical bound, not a tuned one.
4. **Unit tests** (test/negotiation.test.mjs, PR3):
   - asks never rise for a given buyer;
   - AC_next;
   - the deadline accept at or above L*;
   - §39 (only the last offer stands);
   - t0 is fixed by the listing;
   - the view has no leak;
   - G and L* cannot be recovered from the view before T when L* < ρ;
   - N⁻¹ round-trips on every tax segment;
   - the estate tables by year.
5. **Saves**: the fixture tests from section 2.
6. **Re-baseline PRs** (4, 11, 12): a 50-year run (RENT_COLLAPSE_HANDOFF) for prices, rents and turnover; firm returns; the exploit suite; tools/start-probe.mjs.
7. **CI smoke** (check.yml, about 35 s) must pass on every PR. The full `pnpm check` runs nightly.

## 9. PR split (order)

- **PR0** (tools): today's probe tables and the F-gap placeholders.
- **PR1** (tools): exploit bots, the comparator, the CI rule and RNG_FREE.
- **PR2**: holderFloor.ts read-only, holder mind from CAPITAL, tax tables and the situation card. Bit-identical.
- **PR3**: negotiation.ts, pure and inert, with unit tests. Bit-identical.
- **PR4**: floors live. The review uses L*, every listing creator stamps reserves, and the fallback is deleted. **Re-baseline.**
- **PR5**: listing talks on the protocol, the single review, the migration, the UI ladder, and removal of the insult and stall draws. Firm-only seeds stay bit-identical.
- **PR6**: `buyListing` becomes a funded offer at the ask, decided in the same review as rival bids.
- **PR7**: terms and PSA states: deposit to the seller, deemed consent, MAX_TALKS removed, the fail-rate tape.
- **PR8**: memory and p_fail. The `lowballMs` readers move.
- **PR9**: selling to firms on the protocol: the Myerson quiet opening and the ×1.06 removed.
- **PR10**: off-market approaches use F, and `ownerAnswersCall` is fixed.
- **PR11**: firm parity tax. **Re-baseline.**
- **PR12**: firm↔holder and firm↔firm on the protocol; FISHES and the 0.9 band removed. **Re-baseline, landed alone.**

Each PR merges main first and runs its targeted tests plus the probe.


## PR split

- **PR0 tools: measure today**: tools/negotiation-probe.mjs. It records the counter table for the player as seller (+1/+3/+5/+10/+20% over the top bid and over any bid), the buyer table (-1 to -20% of the ask), the threshold CDF and its mass points for each room, and the listing reasons and reserve sources (stamped, 0.92 or 0.88 fallback). No engine change.
  - measures: A baseline that reproduces BUYERS_HANDOFF.md:327-333. Mass points at today's 0.92/0.88/0.965/5%-band constants. The share of live listings priced by the listingReserve fallback.
- **PR1 tools: exploit bots + comparator + RNG_FREE**: Adds the econstress STRATS bots (lowball 15%, same-step counters, walk-and-return, relist reset, estate flip, deposit farm, fishing, bid against yourself, ×1.06 counter, buy at ask, honest baseline). Adds the firm-return comparator (Modified Dietz on mleg against the median matched CAPITAL-row firm, 8 seeds, 20 years) and the pass rule bot ≤ comparator + 2 SE, which replaces H28's edge>4/winRate>0.7. Adds the RNG_FREE list to rng-discipline.mjs.
  - measures: Today's exploit returns: which bots print money now (expected candidates: the 0.92 floor and the insult/stall dice), as the baseline every later PR is compared to.
- **PR2 holder floors, read-only**: holderFloor.ts (no RNG): F_tax via piecewise N⁻¹ with §1(h)/§1250/§1411 rates by year, F_exch (§1031), exempt holders (§501(a)/§857), the estate (§1014, §2001(c)/§2010(c) table with CPI indexing, §6075/§6161, interest at the §6621 rate), and recoveryFloor generalized from shortSaleFloor. The holder bidder is built from firmMind CAPITAL rows (assetRate exported, PlanOpts.rate added). The UI gets a read-only situation card. Behaviour unchanged.
  - measures: Bit-identical on all seeds. The distribution of F/(0.92×ask) by holder kind and listing reason, the share of holders with F > ask, estate shortfall S > 0 shares, and the cost of floors per month (performance).
- **PR3 protocol module, inert**: negotiation.ts (pure, no RNG): the Negotiation/NegOffer types, L* = max(F, O+δ), G = max(L*, ρ), the linear FSJ path, AC_next, the deadline accept, §39, firm-buyer path with κ = e^{-h}, the Myerson opening, tape hazard h, and negView. Unit tests. Nothing calls it.
  - measures: Bit-identical. Unit properties: asks never rise, no reneging, t0 fixed by the listing, no leak in the view, N⁻¹ round-trips, G and L* cannot be recovered before T when L* < ρ.
- **PR4 floors live (re-baseline)**: The refreshListings review accepts at or above L*, not keep×(1+BUY_CLOSING). listHolderExit, distress and receiver creators stamp li.reserve. listingReserve's 0.92/0.88 fallback is deleted. OWNER_SELL_COSTS is folded into streetSaleCost. Mechanism-audit baseline updated.
  - measures: 50-year run (prices, rents, holder turnover, time on market, price/appraisal at sale), firm returns, probe mass points gone, exploit suite against the PR1 baseline.
- **PR5 listing talks on the protocol**: Player talks on listings run on negotiation.ts in a single monthly review together with rival bids. The insult and stall econ draws are removed, as are reservationOf's soured/repFloorMult terms and the 0.965 credible bar. The Talks mirror is kept via mirrorTalk, plus the ensureNegs migration with no version bump. The OfferDesk round UI (ladder, card, read band, §39 notice).
  - measures: Firm-only seeds bit-identical. Scripted-player traces re-baselined. Buyer-side probe passes (monotone, equals threshold CDF, no mass points). The lowball, same-step, walk-and-return and relist bots stay within the comparator. The never-below-L* invariant holds. v40 fixtures load and resume.
- **PR6 buyListing as a funded offer**: buyListing (actions.ts:710) becomes an offer at the ask that must be funded (cash plus a committed loan). It is decided in the same review as rival bids (a higher rival the same month wins). It no longer bypasses the seller.
  - measures: The buy-at-ask bot (old H28 executePurchase) against the comparator. Player-at-ask vs rival-above-ask outcomes. Firm-only seeds identical.
- **PR7 terms and PSA states**: forfeitDeposit pays the seller (holder account or firm cash, with an mleg entry). Deposit and close date become buyer terms valued through EV. CMBS deemed consent fits in the month. A retrade counts as a new offer. MAX_TALKS removed. A tape counter for PSA fails.
  - measures: The deposit-farm bot cannot profit. Money conservation (the ledger balances when a deposit is forfeited). Street PSA fail rate r̄ recorded.
- **PR8 memory**: Laplace memory per counterparty with p_fail = (fails + 2r̄)/(signed + 2). Used only to rank competing offers by EV. lowballMs is folded in; its readers quietFeeRate (actions.ts:2871) and actions.ts:4006 move to memory.
  - measures: Ranking flips when offers compete. A check that memory never moves F, G or L*. The fishing and deposit-farm bots rerun.
- **PR9 selling to firms**: counterSale, counterBid, bestAndFinal, quietOffer and roomForYourSale run on the protocol, with the firm as a buyer conceding toward W by a private Tb and accepting under κ. The quiet-sale opening is the Myerson posted price. The ×1.06 defaults are removed from Sale.tsx and AcquireDesk.
  - measures: The seller-side BUYERS_HANDOFF table has no step: accept share equals 1 - CDF of the firm thresholds, and walks happen only at Tb or for a pursuit. The ×1.06 bot stays within the comparator. Firm-only seeds identical.
- **PR10 off-market player approaches**: approachOwner, ownerAnswersCall (early return fixed so the keeper plan always runs) and counterOffMarket use F. ownerFloor's base switches to F.
  - measures: Approach acceptance against F. The fishing bot against the comparator. The invariant that no off-market sale is below F.
- **PR11 firm parity tax (re-baseline)**: gainsTaxOn moves from a flat 25% to the PR2 tables by entity (REIT/pension exempt, taxable pass-through at individual rates). ownerCloses adds gains tax for holder sales.
  - measures: Firm disposal frequency and returns, 50-year run, comparator re-baselined.
- **PR12 firm↔holder and firm↔firm on the protocol (re-baseline, alone)**: bidRound, pursuits, walkOf and finalRound are replaced by the protocol for firm buyers. callOwner's FISHES rivals-stream draw and its 0.9×reserve band are removed. Mechanism-audit and rng baselines updated.
  - measures: Full re-baseline (firm-only seeds change by design): 50-year prices, rents and turnover, firm returns and spread, the full exploit suite, and the probe on firm-to-holder rooms.

## Open risks

- Holder kinds may not all have a sourced firmMind CAPITAL row (family, estate, church). Building holders on the firm model needs those rows sourced in PR2, or the missing kinds keep HOLDER_STYLE flagged [K] until they are.
- Only federal tax is modelled. NYS/NYC personal income tax on gains and the New York estate tax (with its cliff) are not in tax.ts, so floors understate lock-in for New York individuals until a sourced table is added.
- Pre-2000 holder purchases have a synthetic history. Their basis and accumulated depreciation use today's 27.5/39-year lives, which only approximates older ACRS/MACRS history.
- The §6161 extension is discretionary. Treating it as available for illiquid estates is a reading of Treas. Reg. 20.6161-1, not a certainty. §6166 is excluded for passive rentals under Rev. Rul. 2006-34.
- With a public deadline and a linear path, a buyer can work out the target G from two asks, and L* too when the seller is locked in (L* ≥ ρ). This is accepted as realistic. If the owner disagrees, hide Listing.expiresM, which is a private listing term.
- Played saves re-roll the econ stream from the first removed draw, and scripted-player traces need a new baseline in PR5. No burn draws are used.
- Moving the player's answer into the single monthly review must leave firm-only seeds bit-identical in PR5. If the shared review code changes rival outcomes, the reorder has to move into PR4's re-baseline.
- Adding GameState.negs without bumping SAVE_VERSION assumes the save.ts policy allows optional additions. If the header requires a bump, use 41 with the same idempotent migration.
- DEPOSIT_PCT 0.015 and CLOSE_WINDOW_M 3 are unsourced. PR7 needs a source for New York commercial PSA practice, or they stay buyer-chosen terms with no default.
- The tape hazard h can be zero in thin classes, which makes κ = 1 and Tb unbounded. The fallback to the citywide h must be checked in the probe.
- Holder floors reprice every listing every month (valueTo per holder) and may cost start-probe time. A cache for each month is likely needed.
- Higher sourced floors may cut holder turnover and interact with the rent-collapse investigation. PR4 must be read against the 50-year run before PR5 lands.
- PR12 changes firm-only seeds by design (the FISHES rivals-stream draw). It must land alone so any drift has a single cause.

## Amendments of 2026-12-05 (firm IQ: negotiation)

Measured with tools/firm-iq.mjs (quick: town, 3 seeds x 20 years) against the
negotiation test (scorecard 5) and bidding discipline (scorecard 2). Each
change is a mechanism; none adds a tuned number.

1. **Honest limits, both sides.** A firm's walk-away W is its number and its
   cheque today (`firmW`), never floored at its opening or its standing
   offer (the "PR9 convention" is gone). Bids still never fall, but for one
   reason: the firm's own number fell under the offer it has standing; it then
   re-trades under its number (`firmMove`; Restatement (Second) of Contracts
   §42, an offer is revocable until accepted). Approaches and quiet talks
   re-read W every month, not only at an accept or the horizon. A seller's
   standing counter under its floor F is withdrawn (`sellerAnswer`); a
   buyer's record only ranks offers, so the deadline accept also needs
   price ≥ F (§3.7 said so; the EV test let a deposit carry a price under F).
   A firm that goes quiet and walks at its horizon records the W it has that
   day. The firm's own number at the close: 0 of the closings in a 36-month
   probe were above firmLimit at the price on the state it closed on.
2. **The market met the ask.** A voluntary listing at its reserve is not
   withdrawn in a month in which a buyer's offer met it and only settle
   dropped it for capacity (a pursuit, free to come back).
3. **The buyer's line ends at its final offer, not at the appraisal**
   (§3.6 amended). `bidAt` ran from b0 to min(W, ρ_f): every firm's line
   stopped at the game's appraisal whatever its own number, and at the
   seller's last month it stood there. Now the line runs to `top`, the
   posted-price optimum (Riley–Zeckhauser 1983; Myerson 1981, the design's
   own opening formula) against the firm's read R̂ of the seller's walk-away
   to it. On a listing R̂ is the seller's word to it today, and never under
   the best other standing offer O plus a tick (public; the seller's
   walk-away is max(F, O + δ)); off the tape it is the opening's read (the
   owner's number less its room; the quiet seller's ask less its record).
   A firm well over the seller's word reaches it and takes it; one close to
   it offers under it and the seller's last month decides; against a rival
   it jumps over the rival's offer by what its surplus makes worth the risk,
   so a contested price climbs toward the second-highest number instead of a
   tick a month. Its acceptance (κ test) still reaches W. The player's sale
   (firmAnswer, quietOffer) uses the same top. Tried first with R̂ = the
   posted ask less the street's concession record: holders, whose line is
   flat at their ask, were read as conceding like firm sellers and holder
   listings sold 45% less often (firm-iq quick, 325 → 178 buys).

Tried and dropped: a seller's breakdown-risk accept before T
(b − L* ≥ κ_b (A(t+1) − L*), κ_b the street's monthly renewal rate of
standing offers). Firm-iq quick: firm buys fell 5% more and talks lost with
a zone rose 53% → 57%; more simultaneous accepts per firm only fed settle's
capacity drops.

Not changed, and why: the seller's posted line still ends at G = max(L*, ρ),
so its floor is not readable from two asks (§3.3's choice; ending it at L*
would hand a patient lone buyer the floor). No winner's-curse markdown of W
by bidder count: the measured curse is about 0.1% per extra bidder, and a
Milgrom–Weber correction at VALUATION_SD (6%) would be ten times that; the
firms' valuation spread in the engine is mostly private (plans, capital), not
common-value error. Left as an open item.

Measured (firm-iq quick, same seeds, iq-base → this change): seller's surplus
share median 0.35 → 0.58 (holder listings 0.15 → 0.38, fund sales
0.01 → 0.33); buys over the firm's own number beyond the month's drift
9.1% → 5.6%; closed outside [F, W] 368 of 1829 → 210 of 1522; shading slope
on bidder count −0.001 → +0.010; firm buys 2668 → 2513; median PME of buys
1.020 → 0.995. Still failing: 20% of closes at the buyer's limit, and 56% of
talks with a zone lost (the largest cause is now walked/pursuit, settle's
capacity, not the protocol). firm-iq reads closed talks' F and W from the
month before (closed talks are pruned the same tick), so part of "outside"
is the instrument.

Open: a crowded room still settles by alternating offers a month at a time.
Clearing it within the month as an English auction (second-highest number
plus a tick) belongs in `sellerAnswer`; the firm-side fix in iq-act (a firm
that is outbid posts its sealed shaded bid, capped at its number) merges with
this change (one textual conflict in firmMove/firmOnListing, resolved by
keeping both: the honest re-trade floor and the outbid branch).

## Amendments of 2026-12-05 (hard to play against: the red team's leaks)

The red team's bots (tools/exploit-bots.mjs, tools/red-team-tape.mjs) read
per-deal leaks; each is closed by a mechanism, not a constant.

1. **The room, not the class.** buyerAnswer's κ is roomStill when anyone else
   is in talks (the other firms in the room this month, the player's open
   talk): each rival read as the firm's own W with spread σ√2, κ = (1−P)^m
   [D; Riley-Zeckhauser 1983, Bulow-Klemperer 1996]. Alone, the class's tape
   pace as before. The desk shows which firms have an offer in, not the amount;
   firms no longer read other buyers' standing offers (finalOffer drops O)
   [S: NAR Code of Ethics SoP 1-15].
2. **Offers stand.** repriceListing no longer drops a standing offer or a bid
   when the new ask passes its walk-away (Restatement (Second) §§36, 42).
3. **Private deadlines, final offers.** chaseEnds is t0 + 12·left/N (the deals
   left in the firm's rolling count over its closing rate; rivals.ts
   yearLeft), clamped to [1, CHASE_M], re-read monthly, private. At its
   horizon a firm offers `top` (its posted-price optimum), marked final; it
   takes a seller's final word (the seller's last month) inside W. Past W at
   its horizon it stands at its final offer instead of walking.
4. **Stalling has a price.** On the player's sale the firm reads the player's
   floor from the player's concession record (BuyerBook.seller), so waiting is
   worth κ·p·(W − b(t+1)); when that is under the surplus of the best tape
   pursuit it let go for want of a place (Rival.forgone, forgoneOf) it walks
   ("pursuit").
5. **Capacity.** Each firm moves in its rooms best-ranked first and says yes
   only while dealRoom has places; accepts the settle cannot carry, full teams
   on approaches/quiet sales and at the horizon leave the talk standing; idle
   talks are dropped worst-first.
6. **Assemblage.** Any firm holding a lot touching the player's deed whose plan
   library redevelops prices the block (assemblageGain); the one to whom it is
   worth most rings, opening at postedOpening(gain, value), walk-away = gain.

## Amendments of 2026-12-05 (evening: talks with a zone, bargains seen late)

The owner's read (2026-12-05): about 2.5% of buildings changing hands a year
is realistic; the talks and the bargain spotting were not. Each fix is a
mechanism, applied to the player's talks by the same functions.

1. **The instrument first.** firm-iq read a firm's talk the month before it
   ended (a talk that ends is pruned the tick it ends), and scored a walk for
   a pursuit as lost the month it was seen, though most such talks resumed and
   many closed. `talkProbe` (firmDeals.ts, test-only, read-only) hands the
   audit each firm talk as it is let go, with that month's F and W. Section 5
   now splits the talks lost with a zone into those where the buyer was still
   at the table (it bid in the last live month) and those it left for an
   outside option (a walk, a pursuit, no bid in the last month). It grades the
   first: leaving for a better deal is the outside option of Binmore,
   Rubinstein & Wolinsky (1986), not a failure of the protocol.
2. **The buyer reads the seller's line.** buyerAnswer weighed waiting as
   κ·p·(W − b(t+1)) with p = 1 on a public line: it never asked what the seller
   would ask next month. A seller's asks are public and its line is linear from
   A0 to G by T (§3.3), so two points read it: `readLine` solves the line
   through A0 and the seller's word this month for G
   (G = (c − A0(1 − f))/f, f = (m + 1 − t0)/(T − t0)) [D: the time-dependent
   tactic, Faratin, Sierra & Jennings 1998; a seller's concessions as a signal,
   Cramton 1992]; before any word, the street's concession record of the seller
   (concessionRead) stands in. `waitOnLine` is the reservation rule of search
   (McCall 1970; with a deadline, Ma & Manove 1993): the best over the months
   left of the chance the deal is still there (roomStill against the room, the
   tape hazard alone) times W − a(k). A flat line (a holder at its ask) is taken
   now; a steep one in a quiet market is countered. Same function on your
   sale and your purchase.
3. **Best and final.** When two or more firms' offers in one month meet the
   seller's word to them, the listing broker asks each for its highest and
   best by the review instead of countering all a tick up and waiting a month
   (NAR multiple-offer practice; the others' terms are not disclosed, SoP 1-15).
   Each answers with its sealed shaded bid (Vickrey 1961, propmarket.ts),
   never over its W and never under its standing offer: the bid it made a
   month later before. `callForBest` (reviewTape A). It does not run while
   your talk is open on the deed: you answer a seller once a month, so the
   round waits for you.
4. **No cap of one yes per place** (amends the red-team amendment 5). Firms
   say yes to every ask they would take, as buyers put letters on more deals
   than they close (3.7 offers a close [S: GKM 2016 Table 19; rivals.ts OFFERS_PER_LOOK]); the settle keeps the
   accepts each firm's places and equity carry, by surplus, and every seller
   it drops answers again without it (deferred acceptance, Gale & Shapley
   1962). The cap made a firm spend its place on the deal it ranked first even
   when a rival won that deal, and stand under the ask on the next. The count
   it was set on (3,102 of 6,407 lost) was the instrument's (item 1).

Tried and dropped: a posted-price seller target (G the seller's optimum
against the buyers' spread, not max(L*, ρ)). With L* near ρ it put G over ρ
and slowed sales that were already fast.

Measured (firm-iq quick, town, 3 seeds x 20 years, the same tool on base and
change): firm buys 1882 → 2177, firm sales 960 → 1212; seller's surplus
share median 0.42 → 0.56 (holder listings 0.35 → 0.52); talks lost with a
zone with the buyer still at the table 30% of 4507 → 29% of 5000 (all lost
with a zone 42% → 42%; most are now expired/situation, the seller's clock
running out with the buyer under its word); covered listings bought by the
next month 17% → 46%, median 2 → 1 months, never sold off that listing
45% → 41%; closed outside [F, W] 15 → 13. Cost: the winner's-curse slope
(realised − underwritten return per extra bidder) −0.13% → −0.27% ± 0.05%,
so scorecard 2 is weak, not pass: a crowded room now clears near the bids,
and W carries no Milgrom–Weber markdown for the room (left open above); the
mean realised − underwritten stays +2.3% and +1.3% in rooms of 7 or more.
Firm failures 1.06% → 1.88% a firm-year (scorecard 7 still passes).
Exploit bots (3 seeds x 6 years,
town, before and after): none beats the comparator, the control (steady) or
idle by more than 2 SE, before or after (frontRun −44.7% → −51.8%, ratchet
18.4% → 28.3%, stallSell −49.1% → −23.3% over the run, against comparators
of 64-77%).

Open: capacity (dealRoom: N = 6.5 closings a professional a year binds; a
concurrency cap did not); the opening year's listing flood (12 months of the
tape priced at once, most of the slow bargains); holders' floors F that move
month to month with their cost of capital, so a zone opens and shuts; the
winner's curse in crowded rooms (no markdown of W by bidder count).
