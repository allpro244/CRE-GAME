# Step 6, the firm's month (final design): an order-free month, positions and teams computed from data, deadlines that change values, one comparison of plan values for every action, and 25 small PRs that take the audit from coins 24 · draws 238 · unsourced 250 to coins 23 · draws 215 · unsourced 246

This is the final design for step 6. It starts from the "decision" design, which two of the three judges rated best. That design contributes one comparison of plan values for every own-book action, deadlines that carry a cost and change values, sourced staffing ratios, a closed-end end game, distribution by mandate, and the clock defects it found. Grafted from "engine": an order-free month (the tape assignment is built once at a fixed point), the #834 rule (tape bids are not capped by looks), bit-identical memos first with a MEMO_CHECK mode, a one-time stream partition that sets the noise band, execution leads on deadlines, the remembered reserve for refused holders, and the 79%-list-rate fact. Grafted from "practice": the remaining hold in sellYears, DIRECT_HOLD_Y for evergreen minds, REFI_LEAD_M, LISTING_TERM_M, sale route by fiduciary capital, the GKM funnel, and the econ-keeper rule.

Every must_fix was checked against the worktree at b29655e (step 4 merged with origin/main; `git rev-list HEAD..origin/main` = 0; mechanism-audit --check gives coins 24 · draws 238 · unsourced 250 · ledger 4):
- The line shifts are real (frame noise 7368, misreadPp read 7330, deployPressure read 7363).
- firmMind.ts:269 reads fundEndM, and the cached mind is never refreshed after closeSponsorFund.
- sellerTerms calls firmLimit(s, undefined, …) at propmarket.ts:1087, so converts (plans.ts:656) is never priced for an owner.
- sellYears (plans.ts:390) ignores years held.
- pursuits (propmarket.ts:674) is first built by the non-raw bidRounds at rivals.ts:6302 and 6340.
- REUSE_MEMO (plans.ts:504) is never cleared; advanceUntilAttention (sim.ts:3010) ticks one state for many months.
- Removing the scanner's `*` skip adds exactly one draw (rivals.ts:7368). I confirmed this on a temporary copy, since deleted.
- Firm calls answer on the "owners" stream, which tickHolders also uses (sim.ts:317).
- offend() writes the player's s.holderRel.
- 'estate' is a holder's legal form from day one (owners.ts:662).
- Rival loans carry no prepayment terms.
- The CAPITAL rows' `life` is [investment period, life] and evergreen rows have hold: null.

One new defect was found: opening and entrant leverage is seeded at 0.9 × the style maxLtv (rivals.ts:1950, 4154, 4233, 4324). Core firms therefore start at 0.585 against core_open_end's ltvMax of 0.35. Switching covenant reads to the mind without reseeding would breach a whole class on day one.

Key choices in the final design:
- Builders stay outside team counts until step 7, which owns their capacity.
- The look budget L binds firm-initiated work (doors, own sites). The tape stays open, and an optional last PR caps it only if the #834 58-room test passes.
- The stage-2 canvass is dropped. The broker's opinion of value (BOV) is conveyedValue, and the absorption round is the canvass.
- Lenders compel sales. Mandates only drive voluntary deleveraging.
- Per-deed fund vintage means a successor fund cannot erase the old fund's deadline.
- The start roll goes, but the jobs cap and one start a month stay until step 7.

The work lands as 25 ordered PRs, ending at coins 23 · draws 215 · unsourced 246 · ledger 4 (218 draws if the receivers PR slips to the lenders' step). Expected speed is net −8% to +2% against the 15% budget.

Sources from this session's checks: [WealthManagement.com, "With AUM Growth Slowing, Real Estate Investment Managers Focus on Efficiencies"](https://www.wealthmanagement.com/investment-strategies/aum-growth-slowing-real-estate-investment-managers-focus-efficiencies) (NAREIM/Ferguson 2026: median 16 properties per asset manager, up from 13); [INREV summary of the 2021 Global Management Benchmarking Survey](https://inrev.org/node/13188) (9-14 assets per equity asset manager).

# Step 6 — the firm's month (final design)

Read-only design. Nothing was edited. (One temporary copy of the audit script was made to test the scanner fix and then deleted; `git status` is clean.)

## 0. Basis

**Code checked.** Worktree `/tmp/claude-0/wt-s4/broadway-and-wall` at **b29655e**: step 4 (e0ff0f6) merged with origin/main 9853ee8. `git rev-list --count HEAD..origin/main` = 0. Every file:line below is at b29655e.
- Step 6 branches are cut after step 4 merges to main.
- Re-cite every line on the branch actually cut. Lines after rivals.ts:7011 already sit 33 lines below where the 8fc4a0b designs put them.

**Audit today.** `node tools/mechanism-audit.mjs --check` → **coins 24 · draws 238 · unsourced 250 · ledger 4**.

**Dependencies.**
- Step 4 must be merged.
- Step 5 (negotiation) should land first. Where it has not, each fallback is named: door answers use `ownerAnswersCall` + `loneBid`; the ask is computed by this design.
- Step 2b (population) is not required. The stream partition (6.03) isolates population draws instead.

**Tags.**
- [S] sourced.
- [S~] weak or practitioner source; tagged, so the audit counts it as sourced.
- [D] derived from game numbers.
- [M] mathematical.
- No new tuned constant is introduced. Inline literals that survive are listed with the step that removes them.

**Probe facts used.** From the three designs, re-checked where cheap:
- About 2.0 s per month.
- CPU shares: bidRound 26%, tickListingAbsorption 17-18%, tickRivals 16-17%, lineRoom 7.7% (5.8% through `affordable`), offmarket 3.6-4.9%, startOwnJob 2.3-3%.
- About 100 living firms: 40 sheetless builderProf with `dealRoom = Infinity`.
- About 600-690 deeds.
- Firm listings 46-66 a month.
- **79% of built deeds (419 of 530) would list if reviewed today.** The 1/12 review cadence therefore sets both supply and speed.

## 1. Defects verified, and where they are fixed

| # | defect (verified at b29655e) | fix | PR |
|---|---|---|---|
| D1 | firmMind.ts:269 `endM = r.fundEndM ?? …`. `fundEndM` is the month the LPs ended the **investment period** (rivals.ts:6157). The mind is cached (`r.mind`, firmMind.ts:320/323) and `ensureMinds` only founds a missing one, so `closeSponsorFund` (3891, resets fundM, deletes fundEndM at 3913) leaves a stale horizon. sellYears (plans.ts:390) then floors closed-end holds to 1. | One pure `horizonOf(s, r)` with endM = vintageM + 12·life[1] and investEndM = vintageM + 12·life[0]. Re-derived in closeSponsorFund and in ensureMinds for every closed-end mind (saves included). | 6.05 |
| D2 | A successor fund resets the whole firm's clock, so old deeds lose their fund's deadline. | Per-deed fund vintage `r.deedFundM[bbl]`, stamped at purchase. Default: `r.fundM ?? bornM`. For the opening roster: the min backdated `originM` over the firm's rows (rivalDebt.ts:430) [D]. | 6.05 |
| D3 | FUND_EXTENSION_M is defined twice (rivals.ts:3462, fund.ts:335). | Import fund.ts's; delete 3462. | 6.05 |
| D4 | sellYears (plans.ts:390) ignores years held, so an owner's keep value assumes a fresh full hold. | `sellYears(s, m, heldM = 0, endM = m.horizon.endM)`; N = clamp(round(holdYears − heldM/12), 1, floor((endM − month)/12)). Bids pass heldM 0, so bidding is unchanged. | 6.06 |
| D5 | sellerTerms (propmarket.ts:1079, call at 1087) values the owner with `firmLimit(s, undefined, …)`, and `converts` requires `!!parcels` (plans.ts:656). An owner's keep value never prices a conversion. | sellerTerms takes `parcels` and passes `heldM` and the deed's endM. | 6.06 |
| D6 | `pursuits` (propmarket.ts:674) is built lazily by the first non-raw bidRound. In practice that is the can-wait round (rivals.ts:6302) or the quiet treaty round (6340) inside the per-firm loop, so the month's Gale-Shapley assignment depends on firm order and on what earlier firms did. | Build it once at a fixed point. | 6.04 |
| D7 | REUSE_MEMO (plans.ts:504) is keyed by bbl only and never cleared. advanceUntilAttention (sim.ts:3010) clones once and ticks many months, so conversion schemes go stale. | Key by month, drop it in `forgetMonthViews` (sim.ts:1844). | 6.01 |
| D8 | The audit scanner skips any line starting with `*` (`if (/^\s*\*/.test(line)) return;`). Tested: removing the skip adds exactly one draw, rivals.ts:7368. | Fix in the PR that deletes 7368 (net 0). | 6.15 |
| D9 | misreadPp (competitorTraits.ts:625, a counted draw) double-counts the valuation error that VALUATION_SD already puts in the bid (misreadShare). Its only reader is rivals.ts:7330. | Delete. | 6.15 |
| D10 | Firm calls answer through `ownerAnswersCall(…, "owners")` (offmarket.ts:144 → actions.ts:2185-2210: refusal, markup, keeper and dream draws). "owners" also drives tickHolders' exit hazard (sim.ts:317), so any change in the call count re-rolls which private holders list. | Move firm-call answers to their own channel. | 6.03 |
| D11 | Opening and entrant leverage is seeded at 0.9 × the style maxLtv (rivals.ts:1950, 4154, 4233, 4324). Core firms start at 0.585 against core_open_end ltvMax 0.35 (firmMind.ts CAPITAL). | Reseed at the mind's founding target before any covenant read moves to the mind. | 6.13 |

## 2. Rules for randomness: keep a `void` draw, or accept the re-roll

- **Keeper** (`void rrange(...)`, filed "keeper" by the audit). Used only where a PR swaps a number at a site that still executes the same number of times. The PR's paired diff then shows only that number's effect.
- **Accept the re-roll** where the PR changes which branches run. A keeper there would need the old decision logic kept alive to know whether to draw.
- **Econ and default-stream draws always get a keeper.** That stream drives the whole world.
- **Hashes** (`hash01`) consume no stream. Delete them freely.
- **One-time partition (6.03) before any behaviour PR.** It adds the channels "roster", "starts", "calls" and "reach".
  - Population draws move to "roster", so behaviour re-rolls no longer change who is founded.
  - startOwnJob's draws move to "starts".
  - Firm-call answers move to "calls" (D10).
  - The door pick moves to "reach".
  - The five towns before and after 6.03 set the **noise band** every later re-roll PR is judged against (tools/baseline-paired.mjs, |t| < 2).
  - On old saves a missing channel is seeded from the campaign seed exactly as initStreams does, using the `ensureStream` pattern (citygov.ts:529). It is **not** seeded from `s.streams[ch] ?? s.rng`, which would fork econ's state.
- **Keepers are deleted together** in 6.24 with one re-baseline.

## 3. The month (order-free)

Today, inside `tickRivals` (rivals.ts:5823), each firm runs in this order:
1. paramsOf 5915, tickAssetManagement 5916, tickLandBankSales 5917.
2. **startOwnJob 5919 before markRival 5920**, so it works from last month's marks.
3. Money, G&A and January tax (~5947-6056).
4. tickMaturities 6060.
5. Sales 6213-6516.
6. Trouble 6588-6666, husk 6703.

The tape assignment is built partway through the loop, at the first non-raw bidRound.

New order:

```
tickRivals
 0 STREET   spinouts, maybeNewFirm, maybeSuccessorFunds, maybeLandFund, tickForeignMoney,
            ensureMinds (now also re-derives closed-end horizons, D1), appraiseBooks,
            orphanToTape, rescueOrphan                                    — unchanged otherwise
 1 ASSIGN   pursuits(s, parcels) built once, explicitly, on the tape as it stands (6.04)
 2 RECEIVERS (5849-5913)                                                 — until 6.23
 3 PASS 1, each firm  BOOKS: markRival, then (in 6.16) own sites; service, G&A, January tax;
            tickMaturities (the ladder), upkeep (6.18)
 4 PASS 2, each firm  POSITION (memo) → REVIEWS (queue of own deeds and lots) → CAPITAL
            Every decision is QUEUED: list, quiet offer, start, reposition, convert, pay down, distribute
 5 EXECUTE  the queue in (bbl, firm id) order, each action re-validated against fresh state
sim.ts 862-866 assembly, takeovers, conversions (folded in 6.17), retirements, corporate
sim.ts 867     tickOffMarketCalls: doors (6.14)
sim.ts 938     tickListingAbsorption: bidRound / landBidRound / settleRooms as in step 4
```

Why this order:
- Obligations move cash before the position is read.
- The own book is decided before buying, so `deployable` is honest.
- Every firm reads one assignment.
- Pass-2 actions do not depend on loop order.
- Ties break by bbl, then firm id.
- The only randomness left in the firm's month is who hears first:
  - the tape's premarket shop, `hearsOfListing` (beliefs.ts:254), PREMARKET_M 1 (246), `shopOf` (82), hashed, no stream;
  - door knocks on "reach" (6.14).

## 4. Position and pressure

**One function.** Move `positionOf` / `FirmPosition` from firmCard.ts:20-75 into rivals.ts beside `dealRoom` and `lineRoom`. firmCard re-exports it, so there is no second positionOf and no firmCard ↔ rivals import cycle. Extend it, and memoise it per firm per month in a `WeakMap<GameState, …>` dropped in `forgetMonthViews`. It is **not** stored on `r`, so 6.02 stays bit-identical (perf-identical hashes the whole state).

| field | definition | inputs |
|---|---|---|
| cash, line, committed, callable, debt, maturing, teamRoom, clock | as today | firmCard.ts:41-75: `lineRoom` 4976, `contractedEquity` 7042, `dealCallable` 6919, `rowsOf` |
| noi12 | markRival `noiYr` | 2251 |
| uses12 | 12 × `monthlyService` (rivalDebt.ts:714) + 12 × the month's G&A as tickRivals charges it + next January's tax + equity still owed on its own jobs + Σ over rows maturing within 12 months of max(0, balance − `streetRefiProceeds`(v, noi, ltvMax).principal) | debt.ts:1204 |
| **reserve** | max(0, uses12 − noi12) [D; cross-check S~: rating agencies' 12-month liquidity sources and uses] | — |
| **deployable** | max(0, cash + line + callable − committed − reserve) [D] | — |
| lev, ltvTarget, ltvMax | debt / aum; `mindOf().ltvTarget` / `.ltvMax` (the CAPITAL rows [S]) | firmMind.ts |
| **deadlines[]** | `{kind, bbl?, hardM, exec, slack = hardM − month − exec}` | §4.1 |
| **team** | `teamOf` (§5) | — |

### 4.1 Deadlines — derived, with execution leads

- execSell = PREMARKET_M + 1 + CONTRACT_CLOSE_M = 1 + 1 + 2 = **4 months** [D: beliefs.ts:246; one absorption round; rivals.ts:2957].
- execBuy = DEAL_WORK_M = 3 [S~ rivals.ts:2955].

| kind | hardM | exec | what it changes (no multiplier anywhere) |
|---|---|---|---|
| invest_end (closed-end) | investEndM | execBuy | `deployDiscountPp` (6889 = 100·FUND_MGMT_FEE·deployRamp) stays: the fee credit, derived. Search effort is the team's L, not a factor. `deployPressure` (6893, "1 + 2·ramp, shape") is deleted with its readers offmarket.ts:98 (6.14) and rivals.ts:7363 (6.15). |
| fund_end (per deed) | hardEndM_d = endM_d + FUND_EXTENSION_M, where endM_d = deedFundM_d + 12·life[1] | execSell + DEAL_WORK_M·floor((k−1)/slots), k = rank in least-cost order | K's horizon is clipped at endM_d. An exit after hardEndM_d is priced at `forcedSalePrice` (propmarket.ts:949). At slack ≤ 0 the deed lists on forced terms. Sales are paced by team, not dumped at once. |
| maturity (per row) | maturityM | execSell | From maturityM − REFI_LEAD_M: if refiGap at ltvMax exceeds liquidity − reserve, K exits at maturity at the duress outcome (`shortSaleFloor` 1137 / `forcedSalePrice`), and the deed is a review event. |
| mandate leverage | next quarter end while lev > ltvMax | — | Voluntary least-cost listings (§6.5). No forced terms: lenders compel. |
| called home / heirs | `r.homeBy` (foreign money); `r.sellByM` (corporate.ts:228 heirs, 6.22) | as fund_end | Same pacing as fund_end. |

## 5. Team capacity — replaces `dealsPerYear` (competitorTraits.ts:602)

**Today.** `dealsPerYear = 1 + round(capacity/13)`, read by `teamLoad` 2852-2853 and `notePackage` 2925, and through `dealRoom` 2823, `roomAt` 2828, `roomFreedByClose` 2869 and `packageRoom` 2916. Sheetless firms get Infinity.

**`teamOf(s, parcels, r)`** [D from S/S~], beside teamLoad:

| term | rule | source |
|---|---|---|
| H | `mind.holdYears ?? DIRECT_HOLD_Y` (12) | [S Ghent JFE 2021 / RCA: about a 12-year median direct hold, already cited in the firmMind CAPITAL comment]. Evergreen rows have `hold: null` (firmMind.ts:186-199). |
| equityPerYear, closed-end in period | (fundSize − fundDeployed)⁺ / max(1, (investEndM − month)/12); 0 when fundSize is unset (opening funds are fully invested) | [D] |
| equityPerYear, closed-end after period | 0 (follow-ons go through reviews) | [S~ LPA] |
| equityPerYear, evergreen and syndicator | (aum − debt)⁺ / H + callable | [D] |
| dealEquity | (1) median price × (1 − ltvTarget) over its own closes in 24 months; (2) (aum / bbls)(1 − ltvTarget); (3) the town's 24-month median comp in its box classes (s.comps), pooled if a class is empty; (4) minTicket(r) (729) × (1 − ltvTarget) | [D] |
| sellsPerYear | bbls / H (closed-end: bbls / max(1, years to endM)) | [D] |
| plannedCloses | equityPerYear / dealEquity + sellsPerYear | [D] |
| **P_acq** | max(1, ceil(plannedCloses / CLOSES_PER_PRO)), CLOSES_PER_PRO = 6.5 | [S~ practitioner 5-8 closings a year per acquisitions professional] |
| **N** (closes a year) | P_acq × CLOSES_PER_PRO → `teamLoad` keeps slots = ceil(N·DEAL_WORK_M/12) | [D] |
| **L** (looks a month) | ceil(N × LOOKS_PER_CLOSE / 12), LOOKS_PER_CLOSE = 100/6.1 ≈ 16.4 | [S Gompers, Kaplan & Mukharlyamov, JFE 2016: about 6 of 100 opportunities considered close (private equity, not real estate; cite the table in the PR)]. Cross-check: practitioner 150-200 underwritten a year per professional [S~]. |
| P_am (report only) | ceil(bbls / ASSETS_PER_AM), ASSETS_PER_AM = 16 | [S~ NAREIM/Ferguson Partners 2026 GMS median properties per asset manager, up from 13 (2024), via a secondary summary; cite the table in the PR]. Binds nothing. Cross-check total staff against AUM / about €73M per employee (INREV FMS) [S~]. |

- **Sizing.** Computed at founding, each January and at a fund close. Stored as `r.team = {acq, N, slots, L, sizedM}` from 6.08 on (`notePackage(r, …)` has no `s`). A save without it sizes on first read. Mid-year growth stretches the team until January: that is the hiring lag, with no constant for it.
- **Builders** (sheetless builderProf and every `!r.sheet` branch) are **unchanged until step 7**, which owns builders' capacity ("how often they look follows their own businesses"). Step 7 must also change pursuits' filter (propmarket.ts:682), bidRound's chase checks (822, 878), and the `!r.sheet` branches of dealRoom, roomFreedByClose, packageRoom and notePackage.
- **What L binds.** Firm-initiated work only: door leads and knocks valued (6.14), and own-site build checks beyond events (6.16).
- **Talks carried (2026-12-04, after the rebuild landed).** Tape valuations stay uncapped, but the negotiations a firm keeps open are its team's: at most K = ceil(L × OFFERS_PER_LOOK × CHASE_M) [D], OFFERS_PER_LOOK = 22.5/100 [S GKM 2016 Table 19, mean "Offer term sheet / negotiate detailed terms"], CHASE_M the firm's 12-month horizon (Little's law: offers started a month × the months each can run). Over K, a firm keeps its best-ranked pursuits, (W − a)/a with a the seller's word to it, and walks from the rest for them ("pursuit"); talks on listings whose room it is not in this month go first (firmDeals.ts talkRoom, tapePursuits). Measured (seed 7777, the player idle, months 1-120), before → after: open talks a month median 1,429 → 568, max 3,454 → 873; one firm's open talks, median of the monthly medians 26 → 8, max 252 → 119 (no firm-month over its room); firm talks per listing median 12.1 → 4.2 (a marketed property draws about 6.5 bids, Kallberg, Liu & Nowak [S~]); listings with no firm in talks 9% → 18%; deeds into firms a year 123.8 → 122.0; deeds per buying firm-year median 3 → 3, p90 7 → 7, max 28 → 26; the ten years ran 303 s → 265 s.
- **Tape bids stay uncapped.** #834 (propmarket.ts:604-640) measured that capping bids at a firm's k best listings left 28 of 58 rooms with no bid and put the median best bid at 0.57 of appraisal. Capping tape valuations at L is the optional, gated 6.25.
- **Reviews:** Rv = ceil(bbls/12) a month, plus events [D: annual hold/sell business plan, S~].

## 6. The decisions

### 6.1 Buy — what it hears of: the tape (unchanged mechanism)

- **Today:** bidRound (propmarket.ts:798) admits a firm when `hearsOfListing` (821), `dealRoom` (822), minTicket and courthouse `worn` hold, then `firmLimit` (plans.ts:770). landBidRound is at 2296.
- **Rule:** unchanged (step 4). 6.01 adds an O(1) `boxAdmits(mind, rec)` before firmLimit (class, land, plans: exactly planValues' gate, proven by perf-identical). The room's k = slots from the team (6.08) for sheeted firms.
- **Removed:** nothing.
- **Measure:** bids per marketed room (report against Kallberg, Liu & Nowak 6.5 [S~, unchecked against the paper, propmarket.ts:628-632], never a target); zero-bid room share (must not rise); player's best bid / appraisal (test/visible-buyers.mjs).

### 6.2 Buy — what it pursues

- **Today:** settleRooms (propmarket.ts:723) Gale-Shapley; wouldKeep (751).
- **Rule:** unchanged mechanism. Inputs move: assignment built once (6.04); k = r.team slots − dealsInHand (2882) for sheeted firms.
- **Measure:** deals in hand against slots (team utilisation p50/p90); deals per firm-year by capital (competitor-proof "month").

### 6.3 Buy — closing gates and the frame pick (6.15)

**Today:**
- rivalCanClose (7001) gates on `fitOf ≤ 0` at 7006.
- rivalBuys (7143) gates the preferred buyer on fitOf at 7187.
- Its no-preference pick (reached only by half-built frames, actions.ts:4770 with `winner` undefined) weights firms with `misreadPp` (7330), spite, the 0.15 fade, `deployPressure` (7363) and noise `(0.65 + rng(s,"rivals")·0.7)` (7368, uncounted).

**Rule:**
- Gate = the mind has a plan with limit ≥ price (`firmLimit` non-null and max ≥ price, as step 4's bid).
- Frame pick = argmax(`frameBid` (1784) − price) over firms with a free slot and equity ≤ deployable. Ties by id. This is the rescueOne rule (4462).

**Removed:** fitOf at those two gates (fitOf stays for notes.ts:527/591, portfoliosale.ts:417, claimJob ~1134 until step 10); misreadPp (competitorTraits.ts:625 and its import); spite and the fade in the pick; deployPressure (function deleted, no readers left); the 7368 draw. The scanner fix lands in the same PR.

**Measure:** frame listings cleared; price / frameBid; buyer by capital; gate rejections; rng-audit rivals.ts rng −1.

### 6.4 Buy — off-market doors (6.14)

**Today** (offmarket.ts:85-201):
- rate = min(0.9, CALLS_MO 0.6 (62, unsourced) · appetite · cyc · (0.4 + 1.2·reach) · deployPressure) (98);
- `callAcc` hash phase (99);
- doors = SAMPLE 8 (66, unsourced) × (0.5 + reach) drawn on "rivals" (111), homeTurf share;
- fitOf (125), firmMaxPrice (127), capacity line `max > aum·0.6 + cash·4`, dealRoom → callOwner;
- FISHES style table and `coldHolders = month + rrange(24,60)` (164).
- Measured share of firm buys that close off-market: 20-21%.

**Rule:**
1. **Leads** (facts, built once a month, shared):
   - private deeds whose street loan (`s.streetLoans`, StreetLoan types.ts:6318) matures within REFI_LEAD_M and whose `streetRefiProceeds`(value, noiYr) < balance (recorded mortgage and public value);
   - street loans in `watch` or `default` (notice of default is recorded);
   - listings that expired unsold in the last 12 months (new `s.withdrawn[bbl] = {m, ask}`, written where expiry is enforced, sim.ts:478);
   - **firm-only leads:** deeds adjoining the firm's own lots (adjacency, `adjoinsOwnDirt`), and holders it has dealt with.
   - `estate` and `partnership` are legal forms held from day one (owners.ts:662), **not** events, and are not leads.
2. **Who hears first.** Firm-only leads go to that firm. A public lead is heard in its first month by firms holding a deed in its district (presence = reach), and by every firm whose box admits it from the next month (the PREMARKET_M analogue). No draw.
3. **Knocks.** Door budget left = L − leads valued. Each knock draws a district with probability ∝ (the firm's deeds there + 1) [the +1 is a Laplace prior over the town, M], then a private deed uniformly within it, on channel **"reach"**. This is the one permitted draw: who hears, weighted by reach. The audit files "reach" at this site as allowed ("hears"), with a test that "reach" is drawn nowhere else.
4. **Screen** each lead or knock: `boxAdmits`, minTicket ≤ expected ask ≤ deployable / (1 − ltvTarget), not cold.
5. **Napkin rank** [D]: in-place NOI / expected ask − assetRate (plans.ts:157, exported). Lease-up boxes use stabilised NOI / (ask + catchUpCapex, dev.ts:3508). Expected ask = `anchoredAsk` (propmarket.ts:1177), or the holder's floor once step 5 has one. Then `firmLimit` on at most L, in napkin order, and only where the napkin headroom is > 0.
6. **Call** the best headroom (V − expected ask) > 0 while dealRoom > 0 and equity ≤ deployable. The holder answers through `ownerAnswersCall` on **"calls"** (moved in 6.03). The firm offers the named reserve if ≤ V, else `loneBid(V)` as today; step 5's protocol replaces this.
7. **Memory.** A refusal or no-deal writes the **firm's own** `r.coldHolders[holderId] = {reserve?, m}`: the number the holder named, a fact. It does **not** use owners.ts `offend()`, which writes the player's `s.holderRel` and calls `hangUpWithHolder`. Re-call when the firm's fresh limit ≥ that reserve; a refusal with no number re-calls after REDIAL_M (existing).

**Removed:** CALLS_MO, SAMPLE (unsourced −2), FISHES, styleHunt's appetite/cycle reads here, the phase hash 99, the coldHolders draw 164, deployPressure at 98, the capacity line, fitOf at 125. 111 is reclassified.

**Measure:** off-market share of firm buys against today's 20-21% (band; brokers quote a third to a half [S~, offmarket.ts:57]); leads by kind; knocks and valuations per firm against L; refusals and re-calls that close; offmarket's share of the month against today's 3.6-4.9% (guard: if over 2× today, knocks are limited to leads).

### 6.5 Sell — the own-book review (6.10) and pressure sales (6.11-6.13)

**Today** (rivals.ts):
- hold clock stH 6213-6250, with merchantExitReady 3211 and MERCHANT_MIN_LEASE_M 18 / MERCHANT_MAX_HOLD_M 42 (3209-3210, unsourced);
- recycling 6252-6264;
- can-wait 6290-6310 (non-raw bidRound 6302);
- quiet treaty 6320-6347 (`quietStyle`, non-raw bidRound 6340);
- forced expiries rrange(9,16) at 6361 and 6371;
- prudent deleverage 6424 (`st.maxLtv − (rising ? 0.24 : 0.12)·discipline`), thesis deleverage 6425;
- annual review 6451-6467: hash month 6455, harvest every 3 (6454), test `keep.reserve ≤ vB`;
- `compelled = lev > st.maxLtv` (6447, 6482);
- corner comes back 6489;
- voluntary expiry rrange(6,12) at 6516;
- land banks tickLandBankSales 4361 (`sheet.land ≥ 70`, one lot a month, +9).

**Rule — the review** (pass 2, queued):

- **Queue.** A deed is due when held ≥ 12 months since purchase or since its last review (`r.lastReviewM[bbl]`, initialised from `heldSince ?? rowOn().originM ?? bornM`). The 12 months is the annual business-plan cadence [S~].
  - Events bypass the 12 months:
    - deadline slack ≤ 0;
    - the maturity window (§4.1);
    - the quarter-end mandate test;
    - fund past endM_d (monthly);
    - for build-to-sell minds: delivered and let (the lease_up plan's remaining let-up = 0) or at holdYears;
    - a lot whose landRead scheme changed (6.16).
  - Capacity Rv = ceil(bbls/12) a month plus events. Order: events first, then the oldest lastReviewM, ties by bbl. This replaces the hash month without bunching undated opening deeds.
- **Values, on one net basis.** These fix the double count the judges flagged.
  - Best own plan P* = `bestPlan(s, parcels, r, rec, view, {owner: true, heldM, endM_d})` (plans.ts:754). This is already max{K hold/lease-up, R reposition, C convert, X redevelop}, each net of its own programme or build cost, since a plan value is a price.
  - Keep reserve = `sellerTerms(…, parcels, "voluntary").reserve` = P* − carryCost + gainsTaxOn(P*) + streetSaleCost(P*) (propmarket.ts:1113-1116), a gross price.
  - BOV = `conveyedValue` (leasing.ts:684), a gross price on the roll the deed conveys.
  - Comparing reserve ≤ BOV is S_net ≥ K_net. Prepayment penalty = 0: rival rows carry no prepay terms (`prepayPenalty`, debt.ts:1316, takes a player Loan), until the lenders' step ledgers a penalty leg.
  - **REIT safe harbour** (optional line): for `reit_*` minds a sale within 24 months of purchase is taxed at 100% of the gain [S IRC §857(b)(6), safe harbour (C)/(D)].
- **Act, ties to K.**
  - If P* is reposition, convert or redevelop and beats BOV − costs, and is fundable: queue that action (6.16, 6.17, 6.19).
  - Else if BOV ≥ reserve: list.
  - Else keep.
- **Ask.** max(reserve, BOV), the broker's opinion of value [S~ BOV practice]. Sheet `patience` is dropped unless step 5 has already taken over asks.
- **Listing life.** LISTING_TERM_M = 6 [S~ exclusive listing terms 6-12 months]. Withdrawn earlier when an absorption round fails with the ask already at the reserve (the market has answered). Forced listings expire at their deadline.
- **Route.** Non-fiduciary capital (family_office, private_operator, owner_user, developer_owner, cross_border) may sell quietly: one **raw** bidRound (no pursuits), executed in the after-loop queue; rings the top buyer at the reserve/top split when that is at least the second-best number (today's quiet rule, 6331-6342). Fiduciary capital (core_open_end, pension_sma, reit_*, value_add_fund, opportunity_fund, land_fund, syndicator) markets openly [S~ best execution].
- **Kept:** corner comes back (6489-6508); `neverSells` (sheet rule, step 10).

**Pressure sales:**
- **Fund end (6.11).**
  - From endM_d the deed is reviewed monthly. K is valued to hardEndM_d, with the exit after it at forcedSalePrice, so it lists when the market beats that.
  - Deeds left are ranked by (K_net − S_net) / net proceeds. The k-th lists on forced terms (reserve = clear, propmarket.ts:1094) when its slack ≤ 0; expiry is hardEndM_d.
  - If ≥ 4 deeds are left at the 4th's slack, they go out as one package (portfoliosale.ts §4). This replaces the trigger at 749-751 (sheet holdM + WIND_DOWN_EXT_M and the `windrev` hash). The 3-package cap is kept and flagged for step 9.
  - The extension is used implicitly: between endM and hardEndM the fund sells only when market ≥ keep.
  - Called-home and heirs' deadlines run the same way.
- **Maturity (6.12).** See §4.1. The listing's expiry is maturityM − CONTRACT_CLOSE_M, so it can close before the balloon. Voluntary terms while slack > 0, forced at ≤ 0.
- **Mandate leverage (6.13).**
  - At quarter end [S~ covenant tests are quarterly], when lev > ltvMax: surplus pays down first (`payDown`, rivalDebt.ts:557).
  - Then deeds are listed on **voluntary** terms in least-cost order until projected lev ≤ ltvTarget. No new debt-financed buys while over.
  - Forced terms come only from the lender's ladder (tickMaturities) and arrears. An LPA leverage cap is cured, not fire-sold [S~].

**Removed:**
- 6.10: hold clock for evergreen and build-to-sell minds, merchantExitReady and MERCHANT_* (unsourced −2), recycling, quiet treaty and quietStyle, review hash 6455 and harvest every 3, tickLandBankSales' gate and one-a-month (to 6.16).
- 6.11: closed-end hold clock rest, can-wait, windrev hash.
- 6.13: prudent deleverage, thesis deleverage, `compelled = lev > st.maxLtv`.

**Measure:**
- listing rate per review (today ~79%) and firm listings a month (band 46-66; must neither collapse nor double);
- **median realised hold by capital** against the rows and Ghent (funds about 6 years, direct about 12): a gate in 6.10, so books do not churn in 1-2 years;
- tape length and bidRound share;
- sale / reserve; months on tape; withdrawals at reserve;
- deeds past endM_d and past hardEndM_d (target 0); package rooms;
- leverage by capital against the rows; duress and short sales.

### 6.6 Refinance (6.13)

**Today:** tickMaturities (5583):
- sizing `streetRefiProceeds(s, v, noi, st.maxLtv)` (5604);
- cash-out iff `st.cashOut > 0`, cushion max(0.04, 0.10·discipline) (5632), take > $250K, deskWithRoom;
- ladder: cash → line → `deskWillExtend` 5690 / `extensionMonths` 5698 (econ stream) → callCapital 5729 → listUnderDuress 5764 → listShortSale 5771 → deedInLieu 5780.

**Rule:**
- Size at `mind.ltvMax` [S rows].
- The ladder is unchanged: its order is cost order (stated as the rule).
- **Cash-out at renewal:** take = min(ltvTarget·v, refi.principal) − due, capped by ltvTarget·aum − debt. Taken iff take > 0, the new coupon < the deed's NOI/v (positive leverage [S]), the yield gain over the new term > `streetLoanCost(row, take)` (rivalDebt.ts:471) [D], and deskWithRoom.
- **No early refinancing in step 6.** With no prepayment terms it would be free and churn. It waits for prepay terms on rival rows (lenders).
- The extension stays the lender's decision (workout.ts:95, econ, untouched).

**Leverage from the mind, all at once in 6.13:**
- Every firm-debt `paramsOf(r).maxLtv` / `disciplineCushion` read moves to `mind.ltvMax` / `ltvTarget`: lineRoom 4986 and 4997-4998, dealLtvCap 2431, the acquisition cap at 7029, rivalsWhoCanClose 6767, duress 5322, deedInLieu ratio 5464, maturities 5604/5633, the review, and bidRound's covenant test (propmarket.ts ~889).
- In the same PR, opening and entrant `targetLtv` / `ltv` are seeded at the mind's founding place in its row (firmMind founding draw, TASTE, allowed) instead of 0.9 × style maxLtv (1950, 4154, 4233, 4324) (D11).

**Removed:** st.cashOut, the discipline cushion, the $250K floor, style maxLtv in the firm's own debt.

**Measure:** leverage by capital against the rows (ODCE 22-27%, listed REIT about 35%, value-add 40-65% [S rows]); cash-outs against the rate path; balloon defaults, extensions, short sales, deeds in lieu; money-audit fee legs; bids per room (the covenant gate moved).

### 6.7 Own land, redevelopment, conversion (6.16, 6.17)

**Today:**
- startOwnJob (4535-4702):
  - gates: build (4537), canCarryAnother (4538), sheet jobs cap (4539);
  - draws: 4583 site noise, 4598 redevelopment pick, 4615 useForZone, 4631 size fraction, 4656 startsRoll against gate = 0.055 / 0.12 × build × ci × appetite × fade 1/(1 + (share/0.15)²) (4664-4687), 4696 dead roll;
  - inline: 1.08 × area, aum·0.9 + cash·5, 0.40 day-one, max($400K, 3% cash).
- tickRivalConversions (2670): month % 12 == 3, occupancy < 0.66, hurdle ≥ 1.

**Rule** (lots and redevelopment candidates are review items; lots are events when their landRead scheme changes):
- B = the owner's build plan (`buildPlan` plans.ts:590 over `schemeOnSite` 568: the scheme's use, gsf and years; margin from the firm's own rate, `buildMargin` 410). Forward vacancy is already in the pro forma (`forwardVacancy`).
- W = `holdValueFor(…, waitOnly)` (propmarket.ts:2191; Titman 1985 option).
- S_land = the top bid of a **raw** landBidRound (2296) − streetSaleCost − gainsTaxOn.
- K for buildings.
- **Start** iff B ≥ max(W, S_land, K), the scheme underwrites, `deskWithRoom` (rivalDebt.ts:221) holds for the commitment, and equity at start (plan.equity × `sponsorShareOf`) ≤ deployable.
- Rank by (B − max(W, S_land, K)) per equity dollar, ties bbl. `breakGround` (4709) uses the scheme's use, plan and redevelopment flag.
- **List** the lot iff S_land > max(B, W), on any owner (land ≥ 70 gate gone), expiry LISTING_TERM_M.
- **Kept until step 7:** one start per firm per month and the jobs cap (4539).
- **Removed:** the fade goes with the roll. The concentration brake becomes deskWithRoom's single-name limit (nameLimit 15% of capital [S]) and the jobs cap, measured.
- **Conversions (6.17):** C is in the review's P*. Start when convert is P*, beats S, box.plans has convert, and it is fundable. tickRivalConversions' clock, 0.66 and the sheet gate go.

**Removed:** draws 4583, 4598, 4615, 4631, 4656, 4696 (re-roll accepted, confined to "starts"); the 0.055 and 0.12 gates, ci × appetite, the fade; the inline literals; land ≥ 70; one lot a month; +9 (4384).

**Measure:**
- starts a year by use; under-construction share (report against 2-5%; builders still on the old path);
- **largest owner's share over 50 years**, a gate against the measured $158M → $10B runaway;
- months from purchase to start; lots banked against sold by capital; conversions a decade;
- startOwnJob CPU share.

### 6.8 Upkeep and repositioning (6.18, 6.19)

**Today:** tickAssetManagement (3048): firm-wide condIdx −0.0024 a month, capex 0.003 × aum × CARE.capex, lift 0.0026 × CARE.capex (3106-3127); leasing 0.0018 × CARE.lease; `manageable = 6 + 0.4·capacity` (3071).

**Rule:**
- **6.18 Upkeep.** Spend = Σ over deeds of the keep plan's own capital plan, `upkeepOf(rec, econ, grade, q, month).cx` / 12 (propmarket.ts:221: the upkeep it bid with, one rulebook). condIdx moves by the value-weighted wear and lift of the player's capital-plan law (`condWear` value.ts:2510, `capPlanBillMo` 2519, OPS_PLAN Fund). Defer only when cash cannot pay: the player's "first line cut".
- **6.19 Reposition per deed.** An overlay `r.cond[bbl] = {grade, m}`, read by `assetGrade` (2170) before the firm-wide notch (a save without it uses the notch). When P* is reposition and fundable, spend `programCost` (dev.ts:3490, PROGRAMS 3460) as an mleg "capex" to contractors, with downtime from the plan's inputs.
- **Untouched:** CARE.lease, leaseW and manageable stay for step 10. CARE is read elsewhere.

**Measure:** condition mix of firm stock against the player's on Fund; capex / GAV against CAP_PLAN_RATE × wear; repositions a year; conserve mark drift; money-audit capex leg.

### 6.9 Capital: reserve, pay down, distribute, raise, wind down (6.20, 6.21)

**Today:**
- reserve 6109-6116 (style literals $45M / $30M / $2M, 0.16 / 0.09 / 0.06 / 0.045, `contrarianHold`); bidRound's reserve max($500K, 5% cash) (propmarket.ts ~886);
- distributions 10% of surplus a month (6181-6189);
- maybeSuccessorFunds (3790) with OWN_POOLS by style (3950);
- uncalled share rrange(0.30, 0.50) (4132) and hashes (4225, 4317).

**Rule:**
- **6.20 Reserve.** reserve = §4 [D], used at 6111, at bidRound's line-draw reserve and in starts. surplus = cash − reserve − committed (6181's formula).
- **Pay down.** If lev > ltvTarget, pay down to ltvTarget first (`payDown`).
- **Distribute by mandate:**
  - reit_*: ≥ 90% of taxable income, quarterly [S IRC §857(a)];
  - core_open_end / pension_sma: the quarter's income net of the reserve [S~ ODCE practice];
  - closed-end: none in the period (recycle, as today); all surplus after it [S~ LPA];
  - syndicator, family, private, owner-user, developer, cross-border: quarterly, a quarter of max(0, noi12 − uses12), out of the surplus less the income tax the year has run up since January (`payout.rs`). Cash already piled up and sale or refinancing proceeds stay in the firm;
  - merchant: retain, for its next job.
  - The existing gates (building, swept, stressMs) stay.
- **6.21 Raise.**
  - OWN_POOLS keyed by `mind.capital`: pension_sma, core_open_end and reit_* draw from pension and endowment pools; family_office from family pools.
  - A closed-end sponsor raises its successor when dry ≤ SUCCESSOR_DRY_SHARE (0.25 [S ILPA], 3952) **or** month ≥ investEndM − RAISE_M (14 [S~ Preqin], 3403), so the close lands as the period ends [D].
  - Size = prior × the performance weight (kept; step 9 owns it). There is no team cap: the team resizes at the close.
  - There is no "pipeline lost for money" gate.
  - Uncalled = SUCCESSOR_RESERVE (0.40, 3954) × equity at 4132 (keeper), 4225 and 4317 (hashes deleted).
- **Wind down.** A closed-end fund sells out by hardEndM_d (§6.5). The empty-book wind-up (settleEmptyBook ~6086, husk 6703) is unchanged; step 9 owns its timings.

**Measure:** distributions / NOI by capital; bid depth after REIT distributions; raises a decade; successor timing against investEndM; fund size step-up; dry powder; firm count by capital over 50 years; mortality; money-audit; test/own-pools.mjs.

### 6.10 Receivers (6.23; may slip to the lenders' step without blocking step 6)

**Today:** epilogue month + 24 + rng·48 (5857, a story line); release 1 + floor(rng·2) (5876) at random (5878).

**Rule:**
- The epilogue fires in the month the receiver's book empties.
- Release ceil(n / reoWindow) deeds a month (reoWindow from 6.09). The lowest NOI yield goes first: the costliest to carry [D].
- Re-roll accepted.

**Untouched:** portfoliosale.ts:831 (REO package without a basis, default stream) waits for the lenders' step. A keeper is mandatory there whenever it changes.

### 6.11 Thesis out of the month (6.22)

**Precondition:** 6.15 and 6.16 have landed, so neither `assembledBlock` (4536) nor fitOf steers starts or closings.

**Rule:**
- Delete `reviewThesis` calls (2137, 5925-5934, 6040-6044) and the thesis news (7383).
- corporate.ts:228 (heirs) sets `r.sellByM = month + 48`, a deadline.
- corporate.ts:155, storyline.ts:192 and CompetitorCards.tsx:158-160 show the `bestPlan` label.
- `thesisFit` returns 1.
- Delete `choose()` (strategy.ts:107): **coins 24 → 23**.

## 7. Every draw touched — keeper or re-roll

| site | draw | PR | decision | why |
|---|---|---|---|---|
| rivals.ts:3354, 3356, 3359 coinFirm; 3596; 4055 | rng rivals | 6.03 | move to "roster" (coinFirm takes a channel; the opening fallback at 1940 stays on rivals) | isolates founding from every later re-roll |
| rivals.ts:4583-4696 (6) | rng rivals | 6.03 → 6.16 | move to "starts", then delete, re-roll | per-lot loop with data-dependent count; a keeper would need the old loop |
| actions.ts:2194-2208 via offmarket.ts:144 | rng owners | 6.03 | firm calls pass "calls" | call-count changes stop re-rolling tickHolders (sim.ts:317) |
| offmarket.ts:111 door pick | rng rivals | 6.03 → 6.14 | move to "reach", then reclassify as allowed "hears" | who hears first, weighted by presence |
| offmarket.ts:164 cold timer | rrange rivals | 6.03 ("calls") → 6.14 | delete, re-roll | replaced by the remembered reserve; it is **not** a hearing draw |
| offmarket.ts:99 phase | hash01 | 6.14 | delete | no stream |
| rivals.ts:1834 orphan expiry; 5416 reoWindow; 6361, 6371, 6516 expiries | rrange rivals | 6.09 | **keepers** (deleted in 6.24) | number swaps at sites with unchanged counts |
| rivals.ts:6455 review month | hash01 | 6.10 | delete | no stream |
| portfoliosale.ts:751 windrev | hash01 | 6.11 | delete | no stream |
| competitorTraits.ts:625 misreadPp | hash01 | 6.15 | delete | double-counts VALUATION_SD |
| rivals.ts:7368 frame noise | rng rivals (uncounted) | 6.15 | delete, re-roll; scanner fix same PR (+1 −1) | the pick becomes a deterministic argmax |
| rivals.ts:4132 uncalled | rrange rivals | 6.21 | **keeper** | one draw per entrant at a fixed place |
| rivals.ts:4225, 4317 | hash01 | 6.21 | delete | no stream |
| strategy.ts:107 thesis | hash01 (audit coin) | 6.22 | delete | — |
| rivals.ts:5857, 5876, 5878 | rng rivals | 6.23 | delete, re-roll | the release count changes |
| rivals.ts:1826 existing keeper | void rrange | 6.24 | delete | sweep |
| portfoliosale.ts:831 (default stream), workout.ts:95 (econ), portfolio.ts:931 (default) | — | — | untouched | lenders / step 5 |
| rivals.ts:1911, 1940, 1994, 1995, 2012, 2046 | opening | — | untouched | the opening town (step 2b / 10) |

## 8. Speed (budget: ≤ +15% of a month against the step-4 baseline)

| item | effect |
|---|---|
| 6.01 lineRoom memo. Key: firm, aum, noiYr, landV, r.cash, r.lineBal, **r.debt**, jobs-WIP sum, LOAN_REV, and the line bank's `deskRoom` inputs (its capital, on-desk and this obligor's exposure). LOAN_REV is not bumped on balance changes (rivalDebt.ts:70-76). | −5% (7.7% today) |
| 6.01 firmLimit repeat memo (absorption's second valuation), teamLoad memo, boxAdmits pre-screen | −3 to −5% |
| removed rounds: can-wait 6302, quiet treaty 6340; capped door work | −2% |
| positionOf (one per firm, reuses the line memo) | +1% |
| reviews: Rv ≈ bbls/12 ≈ 50 owner valuations at ~0.63 ms | +1.5% |
| route rounds (non-fiduciary listings, raw) | ≤ +2% |
| land reviews (on scheme-change events) | ≤ +1% |
| **expected net** | **−8% to +2%** |

**Exactness.**
- Every memo is a `WeakMap<GameState, …>` dropped in `forgetMonthViews`, keyed by value on every scalar it reads.
- A **MEMO_CHECK** mode in test/memo-purity.mjs recomputes on every hit and throws on mismatch (36 months × 2 seeds). It is required before 6.01 merges.
- perf-identical (36 months, seeds 550991 and 12007) proves 6.01 and 6.02 bit-identical.

**Gate.** tools/perf-engine.mjs (3 seeds × 120 months) on every PR. Cumulative ≤ +15%. Any single PR over +5% explains itself. If route rounds or land reviews push past budget, they run on events only.

The stage-2 canvass from the decision design is dropped: BOV is conveyedValue and the listing's own absorption round is the canvass. That saves about 4-5% (≈ 35-40 rounds a month at a 79% list rate).

## 9. Measurement

**Every PR:**
- the five 50-year towns (tools/rent-collapse.mjs);
- test/conserve.mjs (7 seeds); test/money-audit.mjs;
- mechanism-audit `--check`, then `--update` when it falls; tools/rng-audit.mjs;
- perf-engine; tools/start-probe.mjs;
- CI smoke; a rebuilt playable.

**By PR type:**
- **Refactor PRs (6.01, 6.02):** perf-identical bit-identical.
- **Re-roll PRs:** baseline-paired.mjs against the 6.03 noise band (|t| < 2 on unchanged metrics).
- **6.04:** a new test/month-order.mjs: reversing livingRivals' order gives the identical PURSUIT assignment. After 6.10 it extends to the identical end-of-month state hash.

**New section "month" in tools/competitor-proof.mjs** (its header already reserves sections for steps 5, 6 and 9):
- per firm-month: position, deadlines and slack, team (P_acq, N, slots, L, P_am);
- door leads, knocks and valuations;
- reviews (P*, reserve, BOV, action);
- capital actions.

**Aggregates and targets:**

| measure | target or comparison |
|---|---|
| bids per marketed room; zero-bid share | report; zero-bid must not rise |
| player's best bid / appraisal | visible-buyers |
| off-market share of firm buys | band around today's 20-21% |
| closes per look | report against GKM 6.1% |
| listing rate per review; firm listings a month | today ~79%; band 46-66 |
| realised hold by capital | rows and Ghent, ~6 / ~12 years (gate in 6.10) |
| deeds past endM / hardEndM | 0 |
| leverage by capital | the rows |
| cash-outs | against rates |
| defaults and short sales | report |
| starts; under-construction share | 2-5% report |
| largest owner's share over 50 years | gate |
| condition mix | report |
| distributions / NOI | report |
| raises, dry powder, firm count, mortality | report |

## 10. New constants (all tagged; no tuned numbers)

| name | value | tag | use |
|---|---|---|---|
| CLOSES_PER_PRO | 6.5 a year | [S~ practitioner 5-8] | P_acq, N |
| LOOKS_PER_CLOSE | 100/6.1 | [S GKM JFE 2016, private equity] | L |
| ASSETS_PER_AM | 16 | [S~ NAREIM/Ferguson 2026, secondary] | report only |
| DIRECT_HOLD_Y | 12 | [S Ghent 2021 / RCA] | evergreen H in teamOf |
| REFI_LEAD_M | 12 | [S~ refinancing planned 12-18 months out] | maturity window |
| LISTING_TERM_M | 6 | [S~ exclusive listing 6-12 months] | voluntary, orphan and REO terms |
| execSell | 4 | [D] PREMARKET_M + 1 + CONTRACT_CLOSE_M | deadline slack |

## 11. Audit path

| after PR | coins | draws | unsourced |
|---|---|---|---|
| 6.01-6.08 | 24 | 238 | 250 |
| 6.09 keepers 1834, 5416, 6361, 6371, 6516 | 24 | 233 | 250 |
| 6.10 hash 6455; MERCHANT_* ×2 | 24 | 232 | 248 |
| 6.11 windrev 751 | 24 | 231 | 248 |
| 6.14 99, 164 deleted; 111 → hears; CALLS_MO, SAMPLE | 24 | 228 | 246 |
| 6.15 misreadPp 625 (7368 and the scanner fix net 0) | 24 | 227 | 246 |
| 6.16 startOwnJob ×6 | 24 | 221 | 246 |
| 6.21 4132 keeper, 4225, 4317 | 24 | 218 | 246 |
| 6.22 strategy.ts:107 | **23** | 218 | 246 |
| 6.23 receivers ×3 | 23 | **215** | 246 |
| 6.24 sweep | 23 | 215 | 246 |

Ledger stays at 4.

## PR split

- **6.01 Exact memos (bit-identical)**: Memoise lineRoom (rivals.ts:4976) per firm per month. The key holds its args, r.cash, r.lineBal, r.debt, the jobs-WIP sum, LOAN_REV and the line bank's deskRoom inputs. Also memoise: the firmLimit repeat in absorption (keyed by firm, bbl, view inputs, ask), teamLoad/dealRoom per firm-month, and an O(1) boxAdmits(mind, rec) before firmLimit in bidRound/landBidRound (exactly planValues' gate). REUSE_MEMO (plans.ts:504) is keyed by month and dropped in forgetMonthViews (sim.ts:1844). Add a MEMO_CHECK mode to test/memo-purity.mjs that recomputes on every hit.
  - measures: perf-identical bit-identical (36 months, seeds 550991 and 12007). MEMO_CHECK clean. New test: advanceUntilAttention over 24 months equals chained advanceMonth. perf-engine expected 8-10% faster. mechanism-audit unchanged 24 / 238 / 250 / 4; rng-audit unchanged.
- **6.02 Position, team and deadlines on the card (read-only)**: Move positionOf/FirmPosition from firmCard.ts:20-75 into rivals.ts (firmCard re-exports it). Extend it with reserve, deployable, lev, ltvTarget/ltvMax, deadlines with slack (execSell = 4 [D]) and teamOf (P_acq, N, slots, L, P_am, dealEquity). Memo in a WeakMap per month, not on r. Add tagged constants CLOSES_PER_PRO, LOOKS_PER_CLOSE, ASSETS_PER_AM, DIRECT_HOLD_Y, REFI_LEAD_M, LISTING_TERM_M. Add a 'month' section to tools/competitor-proof.mjs. Nothing in the engine reads the new fields yet.
  - measures: perf-identical bit-identical. perf-engine under +1%. Card check in the playable. Report P_acq/N/L by capital against today's dealsPerYear (p10/p50/p90 3/6/7). Report total staff against AUM / about EUR 73M per head. mechanism-audit 24 / 238 / 250 / 4 (new constants tagged).
- **6.03 Stream partition (one-time re-roll, noise band)**: Add channels roster, starts, calls and reach to RNG_CHANNELS (market.ts:64). Move coinFirm 3354/3356/3359 (channel argument; the opening fallback at 1940 stays on rivals), 3596 and 4055 to roster. Move startOwnJob 4583-4696 to starts. offmarket.ts passes 'calls' to ownerAnswersCall (144) and for the cold timer (164). The door pick (111) moves to reach. On load, missing channels are seeded from the campaign seed the way initStreams does (citygov.ts:529 ensureStream pattern), never from s.streams[ch] ?? s.rng.
  - measures: Five 50-year towns before and after, recorded as step 6's noise band for baseline-paired.mjs. conserve, money-audit. Save-load test (an old save seeds new channels deterministically). rng-audit baseline regenerated with an RNG-NOTE. mechanism-audit unchanged 24 / 238 / 250 / 4.
- **6.04 Order-free assignment**: Build propmarket.ts pursuits once, explicitly, at the start of tickRivals after the street steps. Before this it was first built by the non-raw bidRounds at rivals.ts:6302 and 6340 in the middle of the loop. Move startOwnJob (5919) after markRival (5920). Pass 2 actions are queued and executed after the loop in (bbl, firm id) order; the queue is the frame later PRs fill.
  - measures: New test/month-order.mjs: reversing livingRivals order gives the identical PURSUIT assignment. Five towns inside the noise band. competitor-proof variety and headroom. conserve, money-audit, perf. Audit unchanged.
- **6.05 Fund clock fixes**: Add a pure horizonOf. firmMind.ts:269 sets endM = vintageM + 12*life[1] and never reads r.fundEndM; investEndM = vintageM + 12*life[0]. Re-derive in closeSponsorFund (3891) and in ensureMinds for every closed-end mind, including saves. Per-deed fund vintage r.deedFundM[bbl], stamped at purchase; the opening roster uses its min backdated originM. Import FUND_EXTENSION_M from fund.ts:335 and delete rivals.ts:3462.
  - measures: Plan exit years and realised hold by capital before and after. Count of closed-end deeds whose sellYears floored to 1 (should fall). Five towns, conserve, money-audit. Audit unchanged.
- **6.06 The owner's keep value**: plans.ts sellYears(s, m, heldM = 0, endM): remaining hold N = clamp(round(holdYears - heldM/12), 1, years to endM); bids pass heldM 0, so bidding is unchanged. sellerTerms (propmarket.ts:1079) takes parcels (fixes the firmLimit(s, undefined, ...) at 1087, so converts at plans.ts:656 is priced) and passes heldM and the deed's endM. Callers updated: rivals.ts reviews, rivalAsk 7582, portfoliosale.
  - measures: Listing rate per review against today's ~79%. Reserve / BOV distribution. Realised hold by capital. Firm listings a month (band 46-66). Five towns, conserve. Audit unchanged.
- **6.07 Investment period from the mind (owner decision)**: rivalPeriodOpen (6851), deployRamp (6875) and the LP review (6153-6162) read the closed-end mind's investEndM (row life[0] [S]) instead of FUND_INVEST_M = 60 (fund.ts:48, a 'Shape'). Raised evergreen vehicles have no period clock. FUND_INVEST_M stays the player's LPA term. If the owner rules for FUND_INVEST_M, this PR becomes investEndM = fundM + FUND_INVEST_M for rivals and positionOf reads that.
  - measures: Dry powder by capital. LP period-ends a decade. Deploy discount usage. Raises. Five towns, conserve, money-audit. Audit unchanged.
- **6.08 Team capacity drives deal slots (sheeted firms)**: Write r.team = {acq, N, slots, L, sizedM} from teamOf at founding, each January and at a fund close (saves size on first read). teamLoad (2852), notePackage (2925), packageRoom (2916) and roomFreedByClose (2869) read N. dealsPerYear is no longer read by the engine (kept for the card until step 10). Builders and every !r.sheet branch are unchanged until step 7. Update test/deal-room.mjs.
  - measures: Slots by capital before and after. Deals per firm-year by capital (competitor-proof month). Share of firm-months where room was 0 while a bid lost to room. Bids per room and zero-bid share must not rise. Five towns, conserve, money-audit. Audit unchanged.
- **6.09 Listing terms (keepers only)**: Voluntary expiry (6516) becomes LISTING_TERM_M, and the listing is withdrawn when an absorption round fails with the ask at the reserve. Fund-life and merchant expiries (6361, 6371) become firstDue + FUND_EXTENSION_M (can-wait's own clock). Orphan expiry (1834) becomes LISTING_TERM_M. reoWindow (5416) becomes LISTING_TERM_M x (2 - lenderPressure). The land-bank +9 (4384) becomes LISTING_TERM_M. Each old draw stays as a void rrange keeper.
  - measures: Paired diff isolates the term change: months on tape, withdrawals at reserve, relistings, tape length and bidRound share. Five towns, conserve, money-audit. mechanism-audit draws 238 -> 233 (24 / 233 / 250 / 4); rng-audit unchanged (keepers).
- **6.10 Own-book review and sale route**: Review queue: Rv = ceil(bbls/12) plus events; held at least 12 months since purchase or last review (r.lastReviewM); events first, then staleness, ties by bbl. Act: P* = bestPlan(owner, parcels, heldM, endM). List iff BOV (conveyedValue) >= sellerTerms voluntary reserve (same net basis); ask = max(reserve, BOV) (patience dropped unless step 5 owns asks); expiry LISTING_TERM_M. Optional REIT 2-year safe-harbour tax. Non-fiduciary capital may sell quietly through one raw bidRound in the after-loop queue; fiduciary capital lists. Delete: the hold clock for evergreen and build-to-sell minds (merchant deeds become events when let or at holdYears), merchantExitReady and MERCHANT_MIN_LEASE_M / MERCHANT_MAX_HOLD_M (3209-3216), recycling (6252-6264), the quiet treaty and quietStyle (6320-6362, with its 6361 keeper; re-roll accepted), the review hash 6455 and the harvest every=3 (6454). Corner comes back is kept. Update test/merchant-exit.mjs and test/quiet-clock.mjs.
  - measures: GATE: median realised hold by capital inside the rows and Ghent (funds ~6y, direct ~12y); no 1-2-year churn. Listing rate per review (today ~79%). Firm listings a month in or near the 46-66 band. Tape length and bidRound share. Sale/reserve. Quiet sales by capital. Five towns, conserve, money-audit, perf (<= +3%). mechanism-audit 24 / 232 / 248 / 4.
- **6.11 Fund end and wind-down packages**: Closed-end deeds hold to endM_d; from endM_d they are reviewed monthly with K valued to hardEndM_d and the exit after it at forcedSalePrice. Pacing: rank by (K-S)/proceeds; the k-th lists on forced terms when hardEndM - month - (4 + DEAL_WORK_M*floor((k-1)/slots)) <= 0. Four or more deeds left at that point go out as one portfoliosale package, replacing the holdM + WIND_DOWN_EXT_M trigger and the windrev hash (portfoliosale.ts:749-751); the 3-package cap is kept and flagged for step 9. Called-home (r.homeBy) uses the same pacing. Delete the closed-end hold clock rest (6213-6250) and can-wait (6290-6310).
  - measures: Deeds held past endM_d and past hardEndM_d (target 0). Forced share of sales. Package rooms and prices. Listings by reason. Five towns, conserve, money-audit. mechanism-audit 24 / 231 / 248 / 4.
- **6.12 Maturity window**: At maturityM - REFI_LEAD_M, refiGap = balance - streetRefiProceeds(v, noi, mind.ltvMax).principal. If it exceeds liquidity - reserve, the deed becomes a review event, K exits at maturity at the duress outcome (shortSaleFloor / forcedSalePrice), and the listing expires at maturityM - CONTRACT_CLOSE_M (voluntary while slack > 0, forced at slack <= 0). The ladder at maturity is unchanged.
  - measures: Balloon defaults, listUnderDuress, short sales and deeds in lieu against before. Listings by reason (maturity). Five towns, conserve, money-audit. Audit unchanged.
- **6.13 Leverage and refinancing from the mind**: Seed opening and entrant targetLtv/ltv at the mind's founding place in its row (rivals.ts:1950, 4154, 4233, 4324), fixing core seeded at 0.585 against ltvMax 0.35. Every firm-debt paramsOf(r).maxLtv / disciplineCushion read moves to mind.ltvMax / ltvTarget: lineRoom 4986 and 4997-4998, dealLtvCap 2431, 7029, 6767, 5322, 5464, tickMaturities 5604/5633, and the bidRound covenant (propmarket.ts ~889). Quarterly mandate test: lev > ltvMax -> pay down from surplus, then list voluntary least-cost deeds to ltvTarget; forced terms only from the lender ladder. Delete prudent deleverage (6424), thesis deleverage (6425) and compelled = lev > st.maxLtv (6447, 6482). Cash-out at renewal: min(ltvTarget*v, refi.principal) - due, capped by book room; iff positive leverage and the yield gain beats streetLoanCost. Delete st.cashOut, the cushion and the $250K floor. No early refinance (rival rows have no prepay terms).
  - measures: Leverage by capital against the rows (ODCE 22-27%, REIT ~35%, value-add 40-65%). Cash-outs against the rate path. Defaults, extensions, short sales. Bids per room and zero-bid share (covenant gate moved). Money-audit fee legs. Five towns, conserve. Audit unchanged.
- **6.14 Off-market doors from leads and reach**: Rewrite tickOffMarketCalls. Leads (facts, shared): street loans maturing within REFI_LEAD_M with a refi shortfall; street loans in watch or default; listings withdrawn unsold in 12 months (new s.withdrawn); firm-only adjacency and prior dealings. A public lead is heard first by firms holding a deed in its district, then by all. The remaining door budget (L - leads) knocks on channel 'reach' (district weight = own deeds there + 1). Screen by box, ticket and deployable; napkin-rank (yield against assetRate, exported); firmLimit on at most L. Call the best headroom while a slot is free. The answer is on 'calls'. r.coldHolders stores the named reserve (firm-only; never owners.ts offend()), re-called when the limit reaches it. Delete CALLS_MO, SAMPLE, FISHES, styleHunt reads, the phase hash 99, the cold draw 164, deployPressure at 98, the capacity line and fitOf at 125. Audit learns 'reach' at this site as allowed 'hears', with a test. Update test/offmarket.mjs.
  - measures: Off-market share of firm buys against today's 20-21% band. Leads by kind. Knocks and valuations per firm against L. Re-calls that close. Offmarket CPU share (guard: <= 2x today's 3.6-4.9%). Paired t-test on five towns, conserve, money-audit. mechanism-audit 24 / 228 / 246 / 4.
- **6.15 Buy closing gates and the frame pick**: rivalCanClose (7006) and rivalBuys' preferred gate (7187) test 'the mind has a plan with limit >= price' instead of fitOf. The no-preference frame pick (7300-7369) becomes argmax(frameBid - price) among firms with a slot and the equity, ties by id. Delete misreadPp (competitorTraits.ts:625, read at 7330), spite and the fade in the pick, deployPressure (6893, last reader 7363) and the noise at 7368. In the same PR, mechanism-audit stops skipping lines that start with '*' (verified: +1, only 7368).
  - measures: Frame listings cleared, price/frameBid, buyer by capital, gate rejections. Five towns, conserve. rng-audit rivals.ts rng -1. mechanism-audit 24 / 227 / 246 / 4 (scanner +1 and 7368 -1 net 0).
- **6.16 Own land and redevelopment from the plan library**: startOwnJob becomes a review of lots (events when the landRead scheme changes) and redevelopment candidates. Start iff B (buildPlan over schemeOnSite at the firm's margin) >= max(W = holdValueFor waitOnly, S_land = raw landBidRound top bid net, K), deskWithRoom holds, and start equity <= deployable. Rank by surplus per equity dollar. breakGround takes the scheme's use and plan. Keep one start a month and the jobs cap until step 7. List the lot iff S_land > max(B, W) for any owner (tickLandBankSales unified: no land >= 70, no one-a-month, expiry LISTING_TERM_M). Delete the six draws (4583, 4598, 4615, 4631, 4656, 4696), the 0.055 / 0.12 gates, ci x appetite, the 0.15 fade and the inline literals.
  - measures: GATE: largest owner's share over 50 years, against the $158M -> $10B runaway. Under-construction share (report against 2-5%; builders still on the old path). Starts a year by use. Months from purchase to start. Lots banked against sold by capital. startOwnJob CPU share. Paired t-test on five towns, conserve, money-audit. mechanism-audit 24 / 221 / 246 / 4.
- **6.17 Conversions in the review**: Convert when the convert plan is P* in the review (parcels passed since 6.06), beats S, is fundable and box.plans includes convert. tickRivalConversions (2670) and its month % 12 == 3 clock, 0.66 occupancy and sheet gate are deleted (sim.ts:864 call removed).
  - measures: Conversions a decade by use. Office vacancy and rents by class (rent-collapse). Five towns, conserve, money-audit, perf. Audit unchanged.
- **6.18 Upkeep from the plan**: tickAssetManagement's capex becomes the sum of upkeepOf(...).cx/12 per deed (propmarket.ts:221, the upkeep the firm bid with). condIdx moves by the value-weighted wear and Fund lift of the player's capital-plan law (condWear value.ts:2510, capPlanBillMo 2519). Defer when cash cannot pay. Delete 0.0024 / 0.003 / 0.0026 x CARE.capex (3106-3127). CARE.lease, leaseW and manageable stay for step 10.
  - measures: condIdx distribution of firm stock against the player's on Fund. Capex/GAV against CAP_PLAN_RATE x wear. Grade notches in bids. conserve mark drift. money-audit capex leg. Five towns. Audit unchanged.
- **6.19 Reposition per deed**: Add r.cond[bbl] = {grade, m}, read by assetGrade (2170) before the firm-wide notch (saves default to the notch). When P* is reposition and fundable, spend programCost (dev.ts:3490, PROGRAMS 3460) as mleg capex to contractors, with downtime from the plan's inputs.
  - measures: Repositions a year by capital. Condition mix. Rent and value lift against plan. conserve, money-audit. Five towns. Audit unchanged.
- **6.20 Reserve and distributions by mandate**: reserve = max(0, uses12 - noi12) [D] replaces 6109-6116 and contrarianHold, bidRound's max($500K, 5% cash) line-draw reserve, and the starts reserve. Surplus first pays down to ltvTarget, then distributes by mandate: REIT >= 90% of taxable income quarterly [S IRC 857(a)]; core/pension quarterly income net of the reserve; closed-end nothing in the period and all after; syndicator, family, private, owner-user, developer and cross-border a quarter of what the year's income leaves after its bills; merchant retains. Replaces the 10% monthly rule (6181-6189).
  - measures: Distributions/NOI by capital. Bid depth and zero-bid share (REIT cash leaves). G&A failures and empty-office wind-ups. money-audit, conserve, five towns. Audit unchanged.
- **6.21 Raise and the uncalled share**: OWN_POOLS (3950) keyed by mind.capital. A closed-end sponsor raises when dry <= SUCCESSOR_DRY_SHARE or month >= investEndM - RAISE_M. Size = prior x performance weight, with no team cap and no pipeline gate. Uncalled = SUCCESSOR_RESERVE: keeper at 4132; hashes at 4225 and 4317 deleted. Update test/own-pools.mjs.
  - measures: Raises a decade by capital. Successor timing against investEndM. Size step-up. Dry powder. Firm count and mortality over 50 years. money-audit, five towns. mechanism-audit 24 / 218 / 246 / 4.
- **6.22 Thesis out of the month**: Precondition: 6.15 and 6.16 have landed. Delete the reviewThesis calls (2137, 5925-5934, 6040-6044) and the thesis news (7383). corporate.ts:228 heirs set r.sellByM = month + 48 as a deadline. corporate.ts:155, storyline.ts:192 and CompetitorCards.tsx:158-160 show the bestPlan label. thesisFit returns 1. Delete strategy.ts choose() (the coin at 107).
  - measures: UI tests; playable loads an old save with r.thesis set. Assembly and starts by builders unchanged within the band. Five towns. mechanism-audit coins 24 -> 23 (23 / 218 / 246 / 4).
- **6.23 Receivers (may slip to the lenders' step)**: The epilogue news fires in the month the receiver's book empties (5857). Release ceil(n / reoWindow) deeds a month (5876), lowest NOI yield first (5878). Re-roll accepted. portfoliosale.ts:831 is left for the lenders' step.
  - measures: Months to clear a failed book. REO price/appraisal. Receiver listings on the tape. money-audit. Paired t-test on five towns and conserve. mechanism-audit 23 / 215 / 246 / 4.
- **6.24 Keeper sweep and re-baseline**: Delete the keepers at 1826, 1834, 5416, 6371, 6516 and 4132, plus any left from earlier PRs. Regenerate tools/rng-baseline.json, perf-identical and BASELINE.json once, with an RNG-NOTE.
  - measures: Five towns, conserve and money-audit as a distribution check against the noise band. Cumulative perf against step 4 <= +15% (expected net negative). start-probe. mechanism-audit unchanged 23 / 215 / 246 / 4 (218 without 6.23).
- **6.25 Optional: tape valuations capped at L (gated)**: Cap each sheeted firm's tape firmLimit calls at L in napkin order, with sticky looks on pursued listings and re-looks on ask cuts. Lands only if the #834 test (24 let buildings offered at months 6, 12, 24, 36; 58 rooms) and the town tape show no rise in zero-bid rooms and no fall in median best bid/appraisal. Otherwise it is not landed and the owner is told why.
  - measures: #834 58-room test: zero-bid rooms (28 before the #834 fix) and best bid/appraisal (0.57 before). Bids per room. Player's sale (visible-buyers). perf-engine. Audit unchanged.

## Open risks

- Staffing figures are weak. CLOSES_PER_PRO 6.5 is a practitioner [S~] figure. LOOKS_PER_CLOSE comes from private-equity data (GKM 2016), not real estate, and the exact table number must be cited in the PR. ASSETS_PER_AM 16 comes from a secondary summary of the NAREIM/Ferguson 2026 survey (13 in 2024; INREV 2021 gives 9-14). Only teamOf's slots and L depend on the first two. If rooms or closings fall outside their bands, the fix must be a better source, not a tuned number.
- Supply and churn. Today about 79% of reviewed built deeds would list. If the remaining-hold fix (6.06) and passing parcels shift the owner's keep value, firms could churn their books or freeze them. 6.10 is gated on realised hold by capital inside the rows and Ghent ranges and on firm listings near 46-66 a month. It must not merge without both.
- Leverage reseeding (6.13) moves core firms from about 0.585 to 0.30-0.35 leverage and makes the mind the covenant everywhere. Core firms will delever and bid with less debt for years. Rooms may thin and the cap read may move. Bids per room and zero-bid share must be checked in that PR.
- Starts without the roll (6.16). Before 2026-10-30 the hazard discarded 307 of 329 redevelopment 'yes' decisions. With only equity, deskWithRoom, one start a month and the jobs cap left, starts can jump. The largest owner's share over 50 years is a gate, and step 7 must replace the jobs cap with a mechanism, not a fade.
- Off-market volume. Doors from facts alone may fall well under today's 20-21%. Reach knocks fill the door budget, but the leads' make-up changes what firms buy off-market. If the share leaves the band, fix the lead set or the door budget's source, not a rate.
- Investment-period clock is an owner decision (6.07). The rows say 3 years for value-add and opportunity funds; FUND_INVEST_M says 60 months and is unsourced. Defaulting rivals to the row shortens their deployment window and moves dry powder and successor timing.
- Builders stay on the old rules until step 7: sheetless builderProf with Infinity slots, no looks, startOwnJob's other paths and assembly via the thesis until 6.22. Parity between builders and other firms is not complete at the end of step 6.
- Step 5 dependency. Door answers, counters and listing asks assume step 5's protocol. Until then, doors use ownerAnswersCall and loneBid, and 6.10 sets ask = max(reserve, BOV). Whichever lands second must reconcile asks without growing two counter systems.
- Memo exactness. lineRoom's key must hold r.debt and the line bank's deskRoom inputs because LOAN_REV is not bumped on balance changes (rivalDebt.ts:70-76). A missed input is a silent stale read, so MEMO_CHECK in test/memo-purity.mjs is mandatory before 6.01 merges.
- Per-deed fund vintage (6.05) for the opening roster is derived from backdated loan originations. Unlevered opening funds fall back to bornM, so their wind-down may cluster around year 9-11. Watch forced sales and package rooms in 6.11.
- Distribution by mandate (6.20) takes REIT and core cash out of the bidding pool. Bid depth must be measured in that PR.
- Saves gain r.team, r.lastReviewM, r.deedFundM, r.cond, s.withdrawn and new RNG channels. Each needs a lazy default, and coldHolders changes from a month to a remembered reserve. The old fields can only go in step 10.
- Line numbers are at b29655e. Any change to step 4 before it merges, or any step 5 commit, moves sites; re-cite on the branch actually cut.
- Speed. Route rounds for non-fiduciary listings and land reviews are new costs, estimated at about +3% together. If the cumulative perf-engine figure nears +15%, both run on events only.
- Remaining unsourced or style reads after step 6, left for steps 7-10: CARE.lease, leaseW and manageable; minTicket's TICKET_PCT; AMORT_SHARE; RECALL; BUILD_APPETITE; the package cap of 3; the husk timers; extensionMonths (econ); portfoliosale.ts:831; the opening draws.
