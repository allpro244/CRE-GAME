# Playtest — Great City · Frontier · $1M (2026-12-07)

Build: `origin/main` 8516547 (PR #976), the one-file playable built fresh from
`src/`, driven in headless Chromium (software GL) through the real UI and the
store. Setup: *Somewhere else* · **Great City** (setup page says "6k lots") ·
**Frontier** (second-least built-up) · **$1.00M** · rivals "Today's street" ·
no goal. Firm: Quayle Trust, Aldmouth. Seed 1167816199-ish (fresh).

Goal set by the owner: get as rich as possible, try to be the richest firm,
and report bugs, oddities, what feels right and what doesn't.

## How the run went (the story)

| When | What I did | Cash | Net worth | Rank |
|---|---|---|---|---|
| Jan 2000 | Start. Largest firm: Garrison Mutual Life, $25.6M equity | $1.00M | $1.00M | 61st / 63 |
| Jan–May 2000 | Bought 2 lots off the Sites list (192 State Ave $130K, 31 Aldmouth Ave $161K), broke ground on a 7-fl apartment block (desk: profit $331K, YoC 9.47%) and a 2-fl retail (profit $200K). Bought a third lot (223 The Parade, $77K) that the Sites list said "pays 1.22×" — nothing pencils on it | $306K | $968K | 63rd |
| Sep 2000 | Recession starts while both are in the ground | | | |
| Oct–Dec 2001 | Both deliver. **Net worth reads $43K, then −$399K, then $885K** (bug 1) | $59K | — | 71st / 71 |
| 2002 | Apartments lease to 94% in ~14 months. **Retail: 0 tours, 0% let** | $13K | $815K | 67th |
| Jan 2003 | Apartments NOI $40K/yr vs the desk's ~$86K. Covenant trap; line cut $131K → $32K | $10K | $651K | 68th |
| Oct 2003 | Cash negative, "insolvent" | −$15K | $598K | |
| Mar 2004 | Lender's insolvency clock ran out: creditors sold the apartments ($706K, $93K surplus to me). Sold the still-empty retail for **$686K** (6 bids, 20% over appraisal) | $389K | ~$510K | 69th / 80 |
| Apr 2004 | Pivot to income: bought 2 older apartment buildings with rents under market (682 Sailmakers Row $572K, 417 N Everett St $304K) at negative leverage | $22K | $511K | 68th |
| 2004–2005 | Flat. Cash-on-cash 1–4%, NW ~$495–513K | ~$0 | $494K | 72nd / 91 |
| Sep 2005 | The lot sold for **$42K** (bought $77K; a $229K bid in 2004 withdrew "before signing"; the line review had it marked at $154K; my script took the top bid unseen) — NW −$114K in one month | $43K | $380K | 74th |
| 2007–2009 | Held the two apartment buildings; January re-appraisals lift NW (+$125K Jan 2007, +$202K Jan 2008) as the cycle turns | ~$0 (line drawn) | **$680K (Jul 2009)** | 72nd / 104 |

Result after 9½ years: **$1.00M → ~$680K, rank ~72nd of 104.** The
leader went from Garrison Mutual Life at $25.6M (2000) to **Selkirk & Sons at
$95.7M** (2007) — the rivals compounded ~4× while I shrank. A lot of that is me
(two speculative builds at the top of a cycle on almost no reserve) — but
several of the things that sank me are bugs or misleading screens, listed
below.


## Bugs (ranked)

### 1. Net worth collapses for months after a building delivers (confirmed, root-caused)
- Seen: delivery month of the 7-fl apartments (Oct 2001) net worth $904K → $43K;
  the retail delivery (Dec 2001) took it to **−$399K** in `nwHistory`; January
  2002 it snapped back to $885K at 16% occupancy. Rank fell to 71st/71, the
  **line of credit vanished** (sized off the same marks), and I could not draw
  on it during the months I most needed it.
- Cause (reproduced headlessly by a probe): `ownedHoldingValueFromRec`
  (`src/engine/value.ts:6322`) returns the January appraisal `h.yrApprV` all
  year. A lot under construction is appraised in January as bare land. On
  delivery, `deliver()` (`src/engine/dev.ts:3241…3539`) deletes the
  development (its CIP equity leaves net worth), puts the takeout loan on the
  holding, and **never re-strikes `yrApprV`** — so the full loan is netted
  against a land-only appraisal until next January. Only January deliveries
  are immune.
- Fix (tested in the probe, not applied): re-strike the appraisal at delivery,
  as the replat code already does at `actions.ts:1094`:
  `h.yrApprV = Math.round(liveHoldingValue(s, brec, h, parcels)); h.yrApprY = Math.floor(s.month / 12);`
  — in `deliver()` once the takeout is on `h`, and at the other
  `delete s.developments` (`dev.ts:2885`). Probe with the patch: no collapse,
  line stays open. Regression test: extend `test/delivery-appraisal.mjs` with a
  non-January delivery.

### 2. Build desk promised 9.47% yield on cost; delivered ~4–5%
- 192 State Ave: desk said YoC 9.47%, profit $331K, "pencils". At 94% let the
  building ran NOI $40K/yr on $1.04M cost (rent roll $88K, opex $30K, tax).
  Valued at $654K, i.e. a $390K loss against cost.
- Part is real (built at the peak, delivered into a recession; market rent fell),
  but rent $13.37 was *over* market at delivery, so the gap is mostly the
  pro-forma, not the cycle. Same quantity, two answers (CLAUDE.md fake #3).
  `tools/mdga/plan-vs-delivered.mjs` exists for exactly this — worth running on
  small MF schemes in Frontier towns.

### 3. Auto-lease rejected the only retail tenant in 26 months
- 31 Aldmouth Ave (new 2-fl retail, Class A) sat at **0 tours / 0% let for 26
  months** while the Leasing lever said "134 firms looking for retail".
- When one letter finally came, auto-lease passed: "on their counter-back,
  they offer $14.87/sf, under the $20.03/sf market rent" — while the building
  was in default and I was insolvent.
- I had cut the ask 15% by hand; the autopilot's policy (`leasing.ts`
  `autoLeaseDesk` → `autoPolicy`/`autoMiss`, ~2934–2975) ignores the
  building's own ask and never relaxes with months vacant. A real leasing agent
  on a building dark two years takes $15.
- Meanwhile 6 buyers bid 20% over appraisal for the same empty box — buyers
  think it is leasable, tenants never tour it.

### 4. Profit chart and Sites list say "pencils" when nothing does
- Sites list: 223 The Parade "builder can pay $94K · pays 1.22× · Industrial 2 fl".
  After buying at $77K: Industrial 2 fl = +$18K on $204K equity ("No builder
  in town would start this"); the default draft (Multifamily 1 fl) −$22K.
- With every height losing money, the chart still labels **"most at 3"**
  (screenshot `BUG-profit-chart-vs-levers.png`). Should read "no height makes
  money / least loss at 3".
- On 192 State Ave the chart said "most at 7" while *Best here* listed
  "Multifamily 6 fl", and the cheque table skipped the 7 fl column (1,3,4,5,6,8,9,10).

### 5. Year built in the future
- 953 Union St is listed as **built 2007** in March 2004 (`parcels[bbl].yearBuilt = 2007`,
  not a development). Citygen stamping years from a later base.

### 6. Credit line cut at the worst moment
- Mar 2003 the line limit dropped $131K → $32K at a line review (the
  review marks read bug 1's stale appraisals and the covenant trap). From then
  the line was fully drawn and cash went negative in Oct 2003.

### 7. Setup page says "Great City · 6k lots"; the town had 4,451
- `GameSetup.tsx lotsAt()` = 1,420 × k². Frontier/natural streets cut far fewer.
  Either compute it from the drawn plat (the preview already draws it) or
  label it "about".

### 8. Smaller ones
- **Two occupancies at once:** Portfolio 38% / Leasing 26.2% / top bar 21.3%
  for the same month (gross vs rentable vs units?). Label the basis.
- **Two market rents for one building:** card "market $19.80"; Asking-rent
  lever "Market = $23.48/sf". The "market" ask was 18% over market.
- **Players table:** for private owner-operators and builders, Assets − Debt ≠
  Net equity (Prentiss: 32.20 − 19.39 = 12.81, shown 15.15). Cash not in Assets?
  Header "Competing firms 68" vs "63 of 69".
- **Portfolio during construction:** jobs listed as "Vacant Land" valued at the
  lot ($133K) with "multiple 0.28× · IRR −73%", while the top bar counts sunk
  equity. Vacant lots also show NOI $6K/yr after the file said "a lot earns
  nothing until it is built on".
- **Land marks above any clearing price:** the lot carried a $154K mark (line
  review) and $127K value on the file; the market paid $42K a year later.
  Same "two answers" pattern as the 1804 Post Office Sq land ($76/sf appraisal
  vs $20/sf builder bid).
- **Distressed listing text:** "Motivated seller: 1804 Post Office Sq listed …
  well under appraisal" — ask was −2.4% vs appraisal; the file says "ask
  anchored to $111K of debt" while asking $382K. Land appraisal $76/sf vs
  builder bid $20/sf on the same screen.
- **Market list and buy file price at "your price" = ask − 6%**, so the cap
  rates I scanned were 6% rosier than any price a seller in this town would
  take (every seller countered at full ask, including a "partnership in
  dispute" and a receiver).
- **Top bar wording:** "LINE LEFT $167 drawn · 9.14% $71K" reads as $71K drawn;
  it means $167 drawn, $71K left.
- **Asking-rent lever moves 1% per click**; getting to market took 16 clicks.
  Add −5% / "to market" / type-in.
- `setDevDraft(bbl, {floors: 7})` resets the use to Office (store API: partial
  drafts lose the use). UI path is fine; tools/bots hit it.
- Unemployment 4.1% → 6.3% in the first six months; Aldmouth ranks worst of 33
  US cities on rent/pay (33%) with the highest two-bed rent ($973 in 2000).

## Performance
- Month advance (headless, software GL, so pessimistic): 2.5–5 s/month in
  2000, 6–9 s in 2003–04, **13–27 s/month by late 2005** on Great City, with
  the 3D map on screen (software GL, so paint is part of it — re-measure on a
  GPU with `tools/start-probe.mjs`/`perf-years.cjs` before reading much into it).
- **The save is 26 MB of JSON by year 8** (Great City), and one `saveTo` takes
  **5.7 s**. During a long stretch of back-to-back advances the autosave fell
  far behind: after playing to Jul 2009 the campaign reopened at **May 2007**
  (26 months lost), earlier ~9 months once. With 40 s idle before closing, the
  save did land (tested). So a player who plays a long session and closes the
  tab can lose years; `pagehide` cannot finish a 6 s async IndexedDB write.
  Medium confidence (headless harness, not a real tab close). Ideas: show
  "saved · Mmm yyyy" in the top bar, flush during the clock every N months not
  only at New Year, shrink the state (households/news/tape history).

## What felt good
- **The buy file is excellent.** "Rent against market +72% · stabilised
  yield 5.03% vs going-in 11.40%" stopped me buying every 11-cap industrial —
  the market's high caps were honest traps and the screen said so.
- **Closing screen** names negative leverage outright ("cheapest 7.28% all-in
  vs 5.62% going-in"), shows DSCR, debt yield, covenant LTV, lender appraisal
  vs price. Real.
- **Selling works and feels alive**: a marketed campaign, 6 bids, a pension
  fund over appraisal, close-now vs 1031, "where the $686K goes".
- **The failure path is honest**: missed payments → notice → cure amount →
  forbearance → insolvency clock → creditors sell, surplus returned. It
  hurt the right way.
- Rivals feel present: 8–15 firms "in talks" on a listing, walking for named
  reasons ("chasing other deals", "past its limit").
- The central bank easing to 0.6% in a 2005 recession, with the news text
  explaining the transmission ("cheaper money reaches refinancing and land
  bids first, rents later"), is great flavour.

## What felt off / design notes
- **$1M in a Great City is a trap with no warning.** The setup page says
  "Same cheque, deeper pond", but the build desk happily lets you put 100%
  of your cash into two jobs with ~$40K of reserve for a two-year build and a
  year of lease-up. A "months of runway after this cheque" line on the
  Break-ground button (overhead + carry + lease-up deficit) would have saved
  the run, and is the real-world check every lender would make.
- **Sellers never negotiate.** Every family owner, receiver and "partnership
  in dispute" countered at 100% of ask. With 8–15 rivals in talks it's
  plausible, but then the "Your price −6%" default and the Market list should
  price at ask.
- **Negative leverage everywhere** from 2003: caps 5.2–5.7%, mortgages 6.9–7.3%
  all-in, while the short rate is under 1%. With the policy rate at 0.6% and the
  10-year at ~4%, a 300 bp spread on stabilised apartments is wide;
  `BANKING_COMPETITION_PLAN.md` already covers this — this run is a data point.
- **No path to "richest" from $1M** that I could find in six years: development
  was the only spread (YoC 9% vs 7% caps in 2000), and it is the strategy that
  bug 1 and the pro-forma gap punish hardest.
