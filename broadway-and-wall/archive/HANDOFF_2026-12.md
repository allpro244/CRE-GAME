> **History, not instructions** (archived 2026-12-21). It describes the TypeScript engine, which is deleted. What is still true is in `../HANDOFF.md`.

# HANDOFF

State of `claude/phase-1-implementation-v4c2az` at commit `8480967`. Written to
be picked up cold, by a person or a model with none of the conversation behind
it.

**Read `CLAUDE.md` first.** It is the standard everything here is measured
against, it is short, and most of the items below exist only because it was
applied. This file is the practical companion: what is where, what will bite
you, and what I would do next.

One rule that governs this document as much as the code: **re-measure before
you believe anything written here, including this sentence.** The previous
version of this file asserted two things that were false at the time it was
written, both because they described a measurement nobody had re-run.

---

## 1. RUNNING IT

```bash
cd broadway-and-wall          # the game is HERE, not at the repo root
pnpm install
pnpm dev                      # vite, localhost:5173
pnpm package:onefile          # dist/broadway-and-wall.html — self-contained, opens from file://
```

Node 22, pnpm 10. Point your editor at `broadway-and-wall/` — that is the
entire game. Do not look for or restore any other product tree in this repo.

The city is **generated at runtime** (`src/citygen/`) from a seed — there is no
data pipeline to run for normal development. `pipeline/` is audit material and
its outputs are gitignored.

---

## 2. THE SHAPE OF THE CODE

```
src/engine/     pure functions over JSON state. No DOM, no store.
                advanceMonth(g, parcels, bbls, adjacency) is the monthly tick
                (advanceQuarter is a deprecated alias — the name always lied).
src/citygen/    generates the town from a seed. Deterministic.
src/state/      zustand store. The only mutable thing in the app.
src/ui/         RightPanel.tsx is a thin GamePanels shell (~180 lines). Pages live
                under src/ui/panels/ (ParcelDesk shell + AcquireDesk / RefiDesk /
                DevelopDesk for property desks; DebtPage, EconomyPage, etc.).
                TopBar.tsx has the tab bar. StaffPage/StartMenu/Chart/Slider are separate.
test/           harnesses. Each is a standalone node script behind a pnpm script.
tools/          baseline, rails, audits, stress.
```

**The engine is pure and must stay pure.** Functions take state and return
state; nothing in `src/engine` may touch the DOM, the store, or `Date.now()`.
A reader that mutates the state it was handed is a bug even when it works —
see §4, the register memo.

Key files by weight: `market.ts` (3.1k lines — the economy, the cycle, the
national block, the labour market), `dev.ts` (development and the capital
programme), `rivals.ts` (competing firms), `value.ts` (every valuation and rent
function), `leasing.ts`, `debt.ts`, `actions.ts` (buy/sell/approach).

Recent additions worth knowing about:
- `facility.ts` — the portfolio loan (cross-collateralised, one loan many deeds).
- `owners.ts` — the register of named private holders.
- `notes.ts`, `auction.ts`, `workout.ts` — distress machinery.

---

## 3. THE HARNESSES, IN COST ORDER

| command | cost | catches |
|---|---|---|
| `pnpm check` | ~20s | a moved standing number, a broken ledger, a stale bundle |
| `pnpm gate` | ~3 min | a violated identity, a broken city invariant. **Must pass before committing anything that moves money.** |
| `pnpm baseline:check` | ~17 min (4 cores) | a standing number that moved without anybody noticing |
| `pnpm report` | 10–30 min | the lettered tests A–M. Report, not gate — the owner's explicit call, twice. Do not re-promote them. |
| `pnpm playtest` | ~6 min | the economy from the player's chair: what an empty building costs, whether the ask reads the roll, whether anything stabilises, whether the labour market has a cycle |
| `pnpm inflation` | ~2 min | the price level and real rent growth against observed bands. **Two of its bands fail today and did before the Aug-2026 work — see PLAYTEST_FIX_PLAN §"what is left".** |
| `pnpm facility` | ~2 min | the portfolio loan, both sides — it must work AND it must bite |
| `pnpm covenant` | ~2 min | a rich sponsor must never lose a building; a thin one still must |
| `pnpm legmatch` | ~10s | per-leg vs blended rent — one quantity, two answers |
| `pnpm refi-strong` | ~40s | a stabilised building refinances to the sheet or to coverage; the haircut is a notch, never on the flats. In `pnpm check`. |
| `pnpm delivered-condition` | ~60s | a ground-up delivery opens at the top of the condition scale and rents like it; a conversion keeps its bones. In `pnpm check`. |
| `pnpm balloon-holdover` | ~20s | a serviced balloon file is extended once by a desk with capital or filed on; never extended twice; a receiver files. In `pnpm check`. |
| `pnpm insolvency-sale` | ~15s | at the twelfth insolvent month with no line and nothing unfiled left, a filed building is sold through the waterfall and the run continues; the line is drawn first; an unfiled building goes first. In `pnpm check`. |
| `pnpm deepplay` | ~4 min/seed | a thirty-year playthrough through every desk's own action, invariants and a non-finite walk every month, ratios every year, every refusal counted in the engine's words. Report, not gate; `archive/PLAYTHROUGH_2026-09.md` is what it found first. |
| `pnpm glut` | ~90s | the pencil reads vacancy; a local slump does not bleed jobs; seed 20603 keeps its people. In `pnpm check`. |
| `pnpm appraisal` | ~60s | one appraisal: continuous condition, taxed vessels, the tape/desk/lender/deed agree, flats' income turns over. In `pnpm check`. |
| `pnpm advance` | ~15s | the sheet moves: standards, class, condition, your file, the fund's own margin. In `pnpm check`. |
| `pnpm ltvdist` | ~10 min | what advance the market actually offers, every desk on every live listing, cut every way. Report, not gate. |
| `pnpm shortage` | ~2 min | shortage-side mirror of `glut`/`vacdist`: growing vs declining seeds, jobs-shock overshoot. Report, not gate. |
| `pnpm test` | ~22 min | states the engine should never reach |

`pnpm engine` rebuilds `test/.engine.mjs`. **Do it before every probe.**

---

## 4. THE TRAPS. THIS IS THE SECTION THAT SAVES YOU DAYS

**The stale bundle.** `test/.engine.mjs` is gitignored and built by hand. A
container restart once left one nineteen hours stale; the obvious control —
stash, re-run, compare — CONFIRMED THE WRONG CONCLUSION because both runs
loaded the same stale bundle. `test/fresh.mjs` now refuses, but rebuild
explicitly anyway.

**The RNG stream re-roll. This is the big one.** Changing the NUMBER of `rng()`
calls anywhere re-rolls the entire century. Same code, different world. It
looks exactly like a catastrophic regression: I chased a "49% fall in the
office rent index and 72% fall in land" that was entirely a re-roll from a
commit that changed how a rival's opening debt was sized. Measured either side
over six seeds, individual moves ran +60% to −56% in both directions with a
26% difference in means. **Scale thresholds; never change the draw count** — and
if you must, re-roll before you diagnose. Rule of thumb: `rentIdx` and `land`
have a 3.4× spread ACROSS SEEDS, so a six-seed median cannot resolve anything
smaller than a factor of two.

**A PRIVATE STREAM THAT ONLY GUARDS `s.rng` IS NOT PRIVATE.** This one is new
and it is the same shape as the re-roll above, wearing a fix as a disguise.
`genRentRoll` swapped `s.rng` for a parcel-keyed hash and restored it in a
`finally`, and its comment claimed two invariants: the roll is deterministic per
building, and asking for one costs the shared world PRNG nothing. **Both were
false.** Every draw inside it goes through a NAMED channel — `rng(s, "leasing")`
— and a named draw reads and writes `s.streams[channel]`, never `s.rng`. So the
hash seeded a stream nothing used and the restore put back a stream nothing had
moved. Measured: two calls on the same building in the same month returned two
different rolls, and each call advanced `s.streams.leasing`, so a render path
that peeked at a building moved the world.

If you wrap anything in a private stream, snapshot **`s.streams` as a whole**,
not the channels you believe the callee uses. Enumerating them is right when
written and wrong two commits later. And when you read a comment asserting an
invariant, test the invariant — that is how this was found.

**The frozen world.** `advanceMonth` returns state UNCHANGED once `gameOver`
is set. Any probe running past ~year 30 without a player must resurrect:
`if (g.gameOver) g = { ...g, gameOver: null, cash: 6e6 };` A measured "plateau"
in how many firms a city supports turned out to be the game being over.

**The conservation identity and debt principal.** `pnpm conserve` asserts
`Δcash == books + Δloc.balance + Δdeposits`, and `borrowed` is a books
inflow for cash-out refinance and facility draws. Voluntary paydowns book to
`debtSvc`. The conserve bot buys at half Harbor's advance and cash-out
refinances after the stepdown so `borrowed` is in REQUIRED, not a silent
exemption. Purchase still books equity only (`bought`) — the loan goes to
the seller at closing.

**One quantity, two answers.** The most productive bug class in this repo.
`managedRentPsfYr(rec, econ, h)` with no `use` returns the area-weighted BLEND
of every market in a building; with a `use` it returns that leg. Four places
asked the blended question and judged a one-leg answer against it, which is why
retail "signed 30% under market" for an unknown number of commits. `pnpm
legmatch` exists to catch the next one. Before adding a metric, ask what else
computes the same quantity.

**A test that cannot fail is itself a fake.** Three tests once measured
`g.comps.length`, which is capped, so they reported the cap. My own not-ready
invariant ran clean against the broken engine. Check that a metric can MOVE
before trusting that it did.

**And a harness whose subject is a bot has a second failure mode: the bot
stopping.** `conserve` spent an unknown number of commits reconciling a player
who owned nothing, printing "every dollar came from somewhere" the whole time.
It asserts its own coverage now.

**Measure on a constant cohort.** A trajectory sampled at fixed offsets before
each firm's death changes population at every offset. That artefact produced a
dramatic "AUM collapse" that was half composition.

**`test/entry.mjs` MODULES.** Harnesses import from a bundle built off this
list. A module missing from it is invisible to every probe, silently. `staff`
was missing once; `facility` and `owners` are in it now.

**The register memo is module-level on purpose.** `owners.register()` caches in
a module `Map`, not on `s`. The first cut cached to `s.holders`, which meant
`holderOf` — called from `sellerOf` and six render paths — mutated the state it
was handed. Keep readers pure.

**START_YEAR is 2000 (types.ts) and there are no stray copies of it.** There were
seventeen hardcoded `2000 + Math.floor(month/12)` in seven files while the
constant said 2024, so the game printed one year and aged its stock from
another. Grep before you add another.

---

## 5. WHAT SHIPPED RECENTLY (last ten commits)

- **The old firm is removed** (step 10 of the competitor rebuild, Dec 2026;
  record in COMPETITORS_REBUILD_PLAN.md §19, economy in ECONOMY.md "NO
  SHEETS, NO STYLES"). `competitorTraits.ts`, `competitorReads.ts` and
  `strategy.ts` are deleted, and so are the Rival fields sheet, rules,
  quirks, profile, thesis, style, feud, backerUsedM and reads. Firms are
  founded from their kind of money (`foundMind`) and decide from the mind,
  the book and the loan book. Traps: `tools/old-readers.mjs --check` (CI)
  fails on any new read of an old name outside
  `tools/old-readers.allow.json`; `migrateFirmsOnly` strips the old fields
  on every load and `migrateFirmMinds` re-papers a v1 mind only on hard
  facts; a new save in an old build is unsupported. Mechanism audit coins
  13, draws 156, unsourced 213, ledger 4.
- **Who owns the town, from the data** (step 2b of the competitor rebuild,
  Dec 2026; record in COMPETITORS_REBUILD_PLAN.md §9 "Step 2b, as built").
  The opening roster is no longer drawn. `composition.ts` holds the sourced
  tables (CBECS 2018 owner type by size, KSV/RCA owner mix by value, Nareit
  and Blue Vault REIT split, NCREIF core share, Form D syndicators, Census
  CBP/NES lessors per head; each listed with its tag in FORMULA_LEDGER.md),
  and `initRivals` deals each built deed to a kind of money by running
  quotas: hamlet 6 investor firms, town 15, city 29, metro 55, giant 90
  (builders counted apart). New firms take their kind from how they were
  raised, and domestic entry stops at the CBP count (`investorSeats`).
  The setup page shows the count and mix (`competitorOpeningRange` reads
  `src/data/openingFirms.json`; regenerate it with
  `node tools/town-mix.mjs --write=src/data/openingFirms.json` after any
  change to the tables, the dealing or a map size). The street table shows
  each firm's kind (Money). Traps: holders never buy yet, so the firms'
  share drifts (`town-mix --drift`) until step 8; `firmLive0` is the
  ceiling's base and older saves read 100; `rivalCapital` scales only the
  opening firms' dry powder. Tests: `test/town-mix.mjs`,
  `test/dealt-opening.mjs`, `test/entry-kind.mjs`. Draws: mechanism-audit
  coins 24 → 22, draws 238 → 220; rng-audit rivals.ts 11/6.

- **A deep playthrough, and what it found** (Sep 2026). Three seeds ×
  thirty years played through the engine's own actions (buy, letters, refi,
  appeal, renovate, build, sell, line, staff, facility, notes, off-market,
  ground lease, variance, conversion), invariants and a non-finite walk
  every month, ratios every year; plus a twelve-year campaign in the
  playable with every desk photographed and the DOM scanned. Report:
  `archive/PLAYTHROUGH_2026-09.md`. Fixed: (1) every ground-up delivery was clamped
  to condIdx 0.58 for life — `condCeiling` read the STATIC land record's
  `yearBuilt 0` — while the word said "good" and the plan had priced the
  scheme at "good"; delivery now reads the record it just wrote (a
  conversion keeps its bones). The one scheme that cleared its hurdle went
  from 55% of basis at delivery to 80%, NOI at stabilisation +37%.
  `pnpm delivered-condition`, in `check`; an invariant flags a fresh
  delivery under 0.85. (2) A balloon nobody would take out sat past
  maturity forever, serviced, "still waiting on a takeout" — 61
  building-months of it. `workout.ts holdoverDecision`: after twelve
  serviced months a desk with capital documents the extension (fee, bump,
  sweep, `Loan.extensions`, once), anybody else files; a file of any cause
  open at maturity becomes a balloon file; the extension's own maturity
  closes the file so the ladder quotes fresh. Two balloon invariants;
  `pnpm balloon-holdover`, in `check`. (3) Marketed bids were drawn 86–109%
  of a mark that already carried the boom — accepted bids ran 108% of
  appraisal at the median; now 88–106%, median 105%. (4) "In-place NOI" was
  the cash month — a tenant in free rent read as zero and the desks, the
  lender and Portfolio moved with it (56 one-month NOI moves over 50%);
  `contractNoiYr` / `ownedContractNoiYr` read the contract, the cash tick
  stays cash. (5) The mark now carries a rollover reserve for commercial
  leases inside a year (`leasing.ts rolloverReserve`, registered into
  `ownedHoldingValue`, capped at a quarter of the mark) — a glide, not a
  cure: the 55/45 in-place/stabilised blend still cliffs a third of the
  value when a big tenant leaves, and the appraiser's fix (stabilised less
  lease-up cost, what `leaseUpMark` does for a first lease-up) is the next
  cut and a BASELINE move. (6) The playable campaign ended on "the creditors
  took everything" with a building still owned and $887K of net worth on the
  same card — a covenant file kept the deed off the twelfth-month seizure
  list while the line sat over-advanced; `sim.ts` now runs a filed building
  through the same waterfall when there is nothing else to take and no line
  to draw, and the run ends only with nothing saleable left.
  `pnpm insolvency-sale`, in `check`. Left, measured: empty-for-years buildings were
  the bot's unfunded fit-outs; a 30% district rent fall on one seed wants
  its own re-run; land floors swing 3×; a lease-up bridge at negative
  coverage is a bridge.
- **The desks answer first; the long rooms got a rail** (Sep 2026). UI only,
  no engine change. Asked "where does the UI feel good and bad", the honest
  answer was: good wherever it reads like a document, bad wherever it has to
  act like a tool. So: (1) `Verdict` (`ui/panels/shared`) — one large number
  per decision desk with the sentence that says which way it cuts: yield on
  cost against the hurdle on Build, coverage after the refinance and the
  all-in cost on Refinance, all-in cost against the going-in cap on the
  acquisition stack. (2) The map card no longer hosts the whole build or
  refinance desk in a column a third of the screen wide: `DevelopGlance` and
  `RefiGlance` price the scheme / name the best money and open the Property
  page on that tab (`openProperty(bbl, tab)`, `propertyTab` in the store).
  (3) `SectionNav` (`ui/RightPanel`): a sticky chip rail built from each
  page's own headings (`.page-section-head`, `.deal-head`, the bare
  `.page-section` labels Debt uses), the one in view lit, shown at three
  sections or more; `setPage(page, jump)` lands on a named section, which is
  how Capital → Refinance opens Debt on "Loan by loan". Two traps, both
  measured: the scan must be a passive effect (the parent's ref is attached
  after a child's layout effect), and a sticky `top` inside `.page-backdrop`
  counts from its content edge, so `top: 0` is directly under the top bar.
  (4) The card's value column: a value past a line's worth (`v-long`) drops
  under its label instead of wrapping three lines ragged right; the card is
  362px. (5) Docket subjects wrap rather than truncate; slider marks sit under
  their place on the track; Draw/Repay no longer read "$0" when nothing is
  set; a gold halo (`bw-select-halo`) marks the selected lot from altitude;
  and the map's animation clock pauses under an open desk
  (`RealCityLayer.setPaused`) so a page and an Advance under it are not
  sharing the GPU with walkers nobody can see.
- **Shops at grade are the owner's call** (Sep 2026). `DevDraft.groundRetail`
  ("auto" | "on" | "off") on the develop desk's Programme tab for office and
  apartment schemes; `withStreetRetail(..., force)` and `planDevelopment`'s
  `custom.groundRetail`. "on" programmes the geometry's share whatever the
  street says (the market lets it or not); "off" is a lobby. `pnpm
  ground-retail` gates it, in `check`.
- **The facades stopped being one biscuit** (Sep 2026). The pre-war stone
  ladder had two pale stones in 42% of the hat and the era term pushed
  everything after 1910 into them; brick's tan/buff/whitewash was 36%. Nine
  stones (red sandstone, olive greywacke, dark granite added) with the pale
  share at a third; ten bricks (iron-spot, orange common, yellow stock,
  blue-grey engineering added) with the pale share at 22%; mill, ribbon,
  moderne, civic, balcony, precast, stucco and postwar-slab families each
  gained real material colourways (no pinks, no purples — the deco "pink
  granite" is Chanin tapestry brick now); the highlight split-tone in
  `grade()` is half as warm so a red wall in sun reads red. Map only.

- **A lot with a crane on it is not for sale as dirt** (Sep 2026). The
  tape listed lots with a live city job and the builder bot bought one; the
  job stayed in `cityJobs`, `reconcileSupplyQueue` cancelled its row, the
  buyer's own development queued a second date on the same parcel ("live
  city job missing from deliveryQueue" / "city deliverM 116 ≠ queue 124",
  builder bot seed 4106). `refreshListings` skips such lots and
  `executePurchase` refuses them; half-built receiver sales (orphaned jobs)
  keep their own path.
- **Gross rolls re-measure at renewal** (Sep 2026, closes the old-save
  note in §6). A renewal trims the tenant to the rentable feet the leg has
  left (`signLoi`), so a save from before the rentable move stops reading
  "Leased 7,504 of 5,986" as its leases roll, without cutting a signed
  tenant mid-term.

- **A glut is a property event, not a depression** (Sep 2026). Seed
  20603 sat in "depression" twelve years, lost 28% of its jobs and 22% of
  its people while the nation expanded, and took 78 deliveries into 30%
  vacancy. `jobDrift` for the local recession/depression phases runs at
  less than half its rate outside a national recession; `devPencils` reads
  the market's vacancy (untouched to 1.5× natural, half at 3×). 24 seeds:
  worst jobs drawdown median 8% → 5%, p90 16% → 14%. `pnpm glut` gates it,
  in `check`. ECONOMY.md "A glut is a property event".
- **One reservation, two doors** (Sep 2026, #33 Phase 4.3). `reservationOf`
  now reads `reserveMidOf` + `phaseShift` like the tape's `bidOdds`; the
  off-market counter prints the closing band. `pnpm seller-stats` green.

- **All-in cost, the desk's advice, and the guarantor** (Sep 2026).
  `allInCostPct` (coupon + points + cap premium over the hold) on every
  quote; the refinance table has an All-in column and `deskAdvice` under it
  (cheapest permanent desk that clears the payoff; the price of bridge money
  on a let building); the acquisition chooser orders desks by it. Recourse
  desks cap the loan at 2× the guarantor's net worth (`guarantorCap`,
  `Guarantor` on `quote`; `buyQuote.bind = "guarantor"`, refi binding "your
  guarantee") and price a name worth 3× the paper 10bp tighter. `pnpm
  advance` gates both. ECONOMY.md "What the money costs, and who is signing
  for it".

- **The desks' minimums are written for this town** (Sep 2026). Regional
  quoted 9% of the opening tape, life company 0%, conduit 0% in a city whose
  median building is $1M. `loanScale` (median built value / $4M, yearly),
  `loanMin` with floors, Pelican takes standard buildings at +25bp
  (`conditionOk`). After: 47% / 18% / 7%. ECONOMY.md "Three of five desks
  were furniture".

- **One building, one appraisal** (Sep 2026, closes §6 0f). Rent and cap
  read the condition GRADE as a step, so a 0.0005 drift over a band edge
  moved a full block of flats +53% in a month; the ask vessel paid no
  property tax; the desk, the tape and the lender appraised with the class
  model while the ask and the deed used the roll; apartment income read the
  spot index. Now `condMultAt`/`qualSpreadAt` interpolate on `condIdx`,
  every vessel carries `assessed` (standing assessment), `condIdx` and
  `resRentPsf`, `marketAppraisal` is the one reader (parcel desk, tape,
  broker, acquisition default, `buyQuote.appraised`), and the flats' roll
  walks a twelfth a month (`Holding.resRentPsf`). Asks sit at p50 1.02 of
  the appraisal (p10 0.93, p90 1.12). `pnpm appraisal` gates it, in `check`.
  ECONOMY.md "One building, three appraisals in six months".

- **A cash-flowing asset borrows like one** (Sep 2026). The owner: "the
  best loan I can get is a 2.2 DSCR". Reproduced: full buildings refinanced
  at 2-7.5x and 24-52% of the mark. Four stacked cuts, fixed: the credit
  window was counted twice (my own standards band on top of the old
  `0.30 × tight` in `advanceFactor` — the factor is appetite-only now, the
  window lives in `statedLtv` once); `collateralHaircut` took up to half the
  loan and graded a block of flats by its two shops (now weighted by the
  commercial share, flats never graded, single-name 10/5/0 by credit and
  term, rollover 10 past half the roll, trade test needs four names or a
  contracting trade, floor 0.75); `concentrationRoom`'s class cap is now the
  town's own mix × 1.25 or the kind's floor; the debt-yield floor on flats
  is 85%. Coverage/DY move on standards both ways (1.40x / 11.25% shut).
  `dscrAtMax` is on the amortising payment (`dscrIoAtMax` for the holiday);
  the refi desk prints both. `pnpm refi-strong` gates it, in `pnpm check`.
  BASELINE.json regenerated: 36 seeds on both engines put the city means a
  few per cent lower (pop −5.6%, starts −17%) under ±20-75% per-seed
  re-roll swings — the street borrows to the sheet once too, and carries
  it. ECONOMY.md "A wonderful cash-flowing asset borrowed like a project".

- **The leasing mandate folds per asset type** (Sep 2026). Three sheets of
  seven sliders stacked was a wall. `PlanSheet` now renders one drop-down per
  class (office, retail, industrial — `COMMERCIAL_PLAN_USES`, exported): the
  head prints the posted line (ask, NE floor, free, TI) and what you hold in
  the class (buildings, rentable feet, letters in); it opens on click and
  remembers per class in localStorage, starting folded for a class you own
  nothing in. A note says apartments have no sheet (flats let off the roll).
  UI only; no engine change.
- **The sheet moves — underwriting standards, class, condition, your file**
  (Sep 2026). The owner: "you always get to borrow the same LTV". Measured
  exact: `pnpm ltvdist` (new report, six seeds × 30 years, every desk on
  every live listing) had the best senior advance at 53-62% between the
  quartiles in EVERY cut — window open or shut, boom or bust, every class.
  Three causes: product `ltv` was a brochure constant; `advanceFactor` could
  only cut (credit index above 1 did nothing); and the debt fund was funded
  at index + 1.1 but earned a BANK's index + 1.9 on its book, so its margin
  factor sat on the floor forever (appetite median 0.31, flush) and the 80%
  desk wrote 53%. Now `underwritingStandards` (−1…+1 from `creditIdx` and
  `bankApp`) moves every desk's sheet inside its own band (`ADVANCE_BAND`,
  up less than down), `statedLtv` adds class (+5 MF, +2 industrial, −2
  retail), the engineer's report (−3 worn/obsolete) and your file (+4 max,
  `relAdvance`), `sizeRest` loosens DSCR/DY at the top only, and lenders
  carry `BOOK_SPREAD`/`NORMAL_NIM` per kind (banks numerically unchanged).
  `buyQuote.ltvCap` is the sheet TODAY and carries `sheetWhy`/`advanceWhy`;
  the acquisition card, refi desk and The Banks ("Sheet today" column,
  standards word) print it. After: best permanent desk p50 60% open → 42%
  shut; fund p50 0.97. `pnpm advance` gates it and is in `pnpm check`.
  BASELINE.json regenerated: the six-seed check read pop −6% / land −29%,
  a re-roll — twelve seeds on both engines give the same city distributions
  (pop +1.8%, land +2%, buildings equal); what moved one way is the street's
  own leverage (+5 pts) and failures (8.3 → 10.3 per 25 years), which is the
  mechanism. ECONOMY.md "You always got to borrow the same LTV".

- **A standing roll lets a suite, not the vacancy fraction** (Sep 2026).
  The rentable move exposed a gap in `buildRentRoll`: on a multi-plate leg
  the fill target is `legSf × targetOcc`, and when that target came in under
  the demise floor the "whole leg under the norm is the shop" branch wrote a
  tenancy the size of the TARGET — a 1,953 ft tenant on a 4,110 ft two-plate
  shop leg at a 47% target, under the 2,000 ft floor nothing else in the
  engine will let. `pnpm test` caught four of them across 8 seeds × 5 bots
  (`[tenancy] ... under the 1999 sf floor`). The branch now lets one suite
  (`min(legSf, floorSf)`) and the roll runs a shade over target rather than
  writing a closet. RNG draw order is unchanged, so this does not re-roll.
- **A ground lessee obeys the massing cap** — `groundLesseeBuildableSf`
  carried its own floor table (industrial 4) beside `MAX_FLOORS_BY_USE`
  (industrial 2); the massing invariant caught a lessee's four-storey shed at
  month 229 of the builder bot. One table now.
- **A refinance quote says why** — the owner's A7 note ("LTV maxes out at 23%
  with 5.0x DSCR at 2% — why can't I leverage more?") was the card labelling
  a loan "advance rate" / "debt yield" beside a cheque that matched neither
  leg. Two things were silent: the effective advance (stated rate × credit
  window × lender appetite × your standing × their book, `advanceFactor` and
  friends in `quote`) and the rent-roll haircut `refiQuotes` takes AFTER the
  three tests (`collateralHaircut` — concentration, rollover, one trade; the
  harness case was ×0.52 for "100% of the income is media"). `Quote` now
  carries `advanceLtvToday` + `advanceWhy`; `RefiQuote` carries
  `bindingWhy`, `advanceToday`, `haircut`; RefiDesk prints the reason under
  "What caps it", the Advance column shows the rate the desk sized at today
  (stated rate on hover), and `pnpm refi-bind` asserts the identity
  proceeds = min(legs) × haircut and that the reason line names the haircut
  whenever it bit.
- **The era is on screen** — `regime.ts` opens a quarter of new games (by
  weight: Great Inflation 13, "the morning after" 11 of 100) at an 8-17%
  base rate under a calendar that says January 2000, and nothing in the UI
  ever printed `eraLabel`/`eraBlurb`. The playtest screenshot read "JAN 2000
  · BASE RATE 17.24%" with no explanation, which is what the owner's "does
  the base rate match" question was really about. Now: an opening news item
  names the era and the opening rate, the date tile's tooltip carries it,
  a drop-3 "Era" tile sits beside Market, and the Economy strip has an Era
  tile. The calendar is unchanged (building ages read off START_YEAR).
- **The leasing mandate has a net-effective floor** (owner's ask, Sep 2026:
  "your team automatically leases buildings and you set the least effective
  rent you will take, with a cap on free rent"). The posted plan already
  carried an ask, a hold-then-step-down, a free-rent cap, a TI cap, a term
  band, a credit floor and signing authority — but its only floor was on
  FACE rent, enforced on a tenant's final, so a letter at the ask with six
  free months on a three-year term and $60 of TI signed at two-thirds of
  market net effective. `PlanRow.minNePct` is the signing floor: face after
  free rent, less TI amortised over the term, plus the bump premium
  (`loiMandateScore`), as a share of the letter's market. `clearAgainstPlan`
  signs as written only when the letter nets it; otherwise `trimToNeFloor`
  builds the counter — ask, concessions capped, then free months off one at
  a time, then TI in $5 steps — and a floor the sheet's own ask cannot net
  dockets with the reason. Rows written before the field read `floorPct`
  (what the old "walk-away floor" label promised); starter 0.82,
  player-equivalent 0.90. The plan sheet now leads with "Lowest net
  effective" (with the $/sf it means on today's index), free-rent cap and
  TI cap, then the ask; "Walk-away floor" is "Lowest ask". The editor shows
  before a desk holds the pen, so the mandate is written first and the pen
  handed second. `pnpm plan-desk` asserts the gate, the trim, the docket and
  the whole-book monotonicity; measured on six seeds × 96 months of a
  ~100-suite book: a 72% floor signs 42.8 deals at 86% net effective (the
  harness's blended measure) and the desk's own ledger reads 90.9%; a 95%
  floor signs 21.2 at 91%, ledger 100.3% — the desk never averages under
  its floor on its own measure. Baseline unmoved (the reference bots never
  hand the pen to a desk).
- **A cheap building is cheaper to run** — opex was one flat number per
  class for every address, so apartments ran a 3.6x fringe-to-prime rent
  spread into a 13.9x value spread ($36 to $502 a gross foot; half the flats
  in a $77 bin; a fringe block at 73% let earning less than nothing).
  `locOpexMult` in value.ts scales operating cost with the building's
  station at an elasticity of one half (NAA/IREM class A vs C), through the
  same location multiplier the rent reads and pivoted on the city mean, at
  every parcel-level site. After: apartments 7.3x, office 4.9x, retail
  16.7x (its own footfall gradient). Full note in ECONOMY.md. This moves
  every value, pro forma and loan size on the fringe and the prime, so the
  baseline moves — and moves a lot: land median +56%, office rent index
  +38%, population +7.5%, floor area +7% (25-year, 6-seed medians). Traced
  on seed 550991 against the previous engine: identical for six years, then
  more sites pencil at the fringe, more cranes (9 vs 1 live at year 10), more
  jobs (+9.5%), more residents, tighter housing, and the office rent index
  runs 12-28% higher through years 10-20 while vacancy sits on the same
  friction floor in both. That is the city's own growth loop answering a
  viable fringe, not a wire moving the wrong way; `pnpm playtest` §A2 now
  has asks tracking rolls harder (a 30pp-better roll asks 1.25x the model,
  was 1.02x), which is the direction that section says it wants. The
  remaining apartment spread is the rent gradient — MEASURED, and left
  alone: on the reference city 3% of offices and 10% of flats sit on
  `LOC_SPREAD`'s floor, none on the ceiling, and the p10-p90 raw multiplier
  runs 3.1x office, 2.8x apartments, 4.3x retail, 1.9x industrial, which is
  the business as the comment states it. `econ:report` A's 5.2x is the
  single worst building against the single best, and the 7.3x above is the
  0-19 bin (n=180) against the 80-99 bin (n=12); the 20-39 against 60-79
  bins run 3.8x. `pnpm facility` needed its firms restricted to
  pool-worthy buildings they can pay for (asks $400K+, under 60% of cash):
  once fringe buildings were priced on their own cost, the thin firm's eight
  cheapest deeds summed to a $4M base against the desks' $5M documentation
  floor and it papered nothing.
- **No negative cap rates on the tape** — an empty 1941 office with a tax
  bill printed "−14.80%" in the Marketplace's Cap rate column and on the
  parcel desk's "Going-in cap" row. A yield needs income; both print a dash
  with the reason ("no income to capitalise") when NOI is at or under zero.
- **`pnpm leaseup` measured a unit count, not a lease-up** — its 85% bar
  was `unitStatus` leased-over-total, and the total is the leg divided by the
  class's norm suite; a building demised into five real tenancies against a
  six-unit norm read 5 of 6 = 83% and "still empty after 20 years" with 100%
  of its feet let. Measured on that bar: 6 of 16 filled, 10 "empty" — and of
  those ten, four were at or above 95% of their area and only one under 65%.
  On rentable feet: 16 of 16 reach 85% let, min 11 months, median 41, p75
  82, max 153 (a demand-38 corner). The "fringe lease-up feel" fault in §6
  was mostly this harness; what remains is that a fringe building takes 7-13
  years to stabilise, which the letter model's tenant-pool ceiling (high 70s
  to low 90s by address) and location gradient produce by design.
- **The opening screen is asserted** — `pnpm opening-screen` renders the
  top bar, Economy, Research, Marketplace and the refinance desk against a
  real month-zero game (same SSR build as `pnpm leasing-page`) and fails if
  the era is not named, the Research "Under construction" column reads 0 sf
  on a seed that seeded jobs, the shops ledger precedes the tape, or a
  quote's reason is missing from the desk. Two faults it caught on its first
  run: `econ.pipeline` is refreshed once a month by design, so the opening
  screen read 0 sf over nine live frames (seedOpeningPipeline now refreshes
  the view once, before the first tick); and a desk whose `why` already
  named the rent-roll haircut dropped the credit-window half of the reason
  (`RefiQuote.advanceWhy`, printed on a second line of the desk table).
- **The cranes were already up** — every city opened with nothing under
  construction (Economy page: 0 sf in all four sectors, every era, a boom
  included; measured 8 seeds: 0 jobs at month 0, 0-1 at twelve, 0-6 at
  thirty-six). `seedOpeningPipeline` (dev.ts, called from `firstListings`)
  now starts jobs through the SAME door the growth loop uses — the city's
  groundbreak is factored into `startCityJob`: site contest, cornice, use
  cap, the shared pro forma — with the crew count from `crewCapacity`, the
  utilisation the loop reads off slack, and each start backdated a random
  way into its build with ledger (`spent`/`equityLeft`/`debt` along the
  S-curve fundJobs draws on) and delivery queue stamped as of that month.
  Named firms do not claim backdated starts. Measured after, 8 seeds: 0 to
  9 jobs at the bell (0 to 3.5% of stock); four of eight still open at zero
  because the pro forma clears nothing on those seeds — that is §6's
  "development barely pencils" fault showing at month 0, not the seed. This
  re-rolls the century (opening jobs occupy lots, deliver space, draw the
  city pool), so the baseline moves. The `[history]` invariant now allows a
  `build-start` event up to 60 months before month zero — no other kind is
  written into the past — and `monthLabel` already prints "Aug 1999" for it.
- **One cap-rate rail** — the era opener clamped caps to 3.2..14 and the
  monthly walk to 3.4..11, so a dear-money game could open at 12.5% and
  slide to 11.0% over its first months with nothing having moved. `CAP_RAIL`
  in `regime.ts` is read by both. Measured bind share by era (30 seeds × 30
  years): long expansion 1%, disinflation/morning-after 3-4%, Great
  Inflation 10% — a guard everywhere but the top of an inflation, which is
  where 1981's transaction caps sat. Baseline unmoved.
- **The primer offer retires itself** — it sat in the corner six months and
  two closed purchases into a playthrough. Advancing the clock or owning a
  deed dismisses it; the Primer stays in the header.
- **The Marketplace leads with the tape** — the four live listings were
  under an empty "Books for sale" explainer, the distress pipeline and the
  three-shop broker ledger. Empty books is one line (explainer on hover);
  the shops ledger moved below the tape; broker calls stay above it because
  they expire.
- **Rent rolls fit their buildings** (Sep 2026). The floorplate layer —
  stacks, suites, vacant blocks and the roll target `buildRentRoll` fills
  toward — was sized on `useSf` (GROSS) while occupancy, vacancy, rent and
  value read `useRentableSf`. The readers were moved to rentable in 1b and
  the writer never was, so a roll could be let up to the gross figure: the
  owner's Leasing page printed "Leased 7,504 sf of 5,986 sf" on a
  five-storey office at 72% efficiency, occupancy pinned at 100% with a suite
  still empty, rent arriving on 1,518 phantom feet. One basis now, in
  `plates.ts`, `leasing.ts`, `absorption.ts`, `dev.ts`, `portfolio.ts`,
  `space.ts` and the `overleased` invariant (which measured against gross and
  so could not see it). `pnpm suite-occ` / `pnpm plates-blocks` assert the
  identity on rentable; a 3-city probe finds 0 of 1,945 listing legs over
  rentable. This changes the leasing draw count, so it re-rolls every century
  (§4) and moves the baseline: rolls are 8-28% smaller, as they should be.
  It also un-broke `pnpm leaseup`: on the old engine 16 of 16 empty office
  buildings were "still empty after 20yr" because the 85%-of-units bar was
  counted on gross-sized units that rentable-sized tenants could never fill;
  now 10 of 16 fill (median 115 months) and the six that do not are fringe
  buildings in a 13% vacancy market whose `leasingOdds` readout says so
  (loiOdds 0.4%/month, share of market 0.03%). That slowness is the
  demand-pool model, not the plates, and it is open as a feel question.
  SAVES FROM BEFORE THIS carry gross-sized rolls: a loaded building can read
  "Leased 7,504 of 5,986" until those leases roll (1-8 years). No migration
  trims them — cutting a signed tenant's feet is cutting the player's rent.
  `pnpm playtest` §B after the change: office rolls 3pp under the market
  model, retail 17pp, industrial 10pp — the Layer-1/Layer-2 seam is open for
  retail and industrial (single-floor legs are let-or-empty in
  `buildRentRoll`; suspect that and the -14/+5pp draw).
- **A standing building is not "Dirt"** — the parcel desk headed every owned
  building using under 75% of its FAR envelope "Dirt — nothing pencils today ·
  Holder bid $0/sf wins the auction", which with tower-legal envelopes on the
  core is most of the town, fully-let buildings included. Built lots now read
  "Underbuilt / Redevelopment pencils · N% of the envelope unused" with both
  bids named — and "pencils" on a built lot means the builder's residual for
  the CLEARED dirt beats the standing building's appraisal per foot of lot,
  not the holder's bid for the same dirt (the first cut called a 99%-let
  corner a redevelopment on $238 against $464, neither of them the building).
- **Standing rolls no longer leave slivers.** `buildRentRoll` let a 3,000 ft
  shop as 2,500 ft plus a 500 ft remnant, a five-floor office as four floors
  and an unlettable strip; when what a draw would leave cannot be let, the
  tenant takes it. `pnpm playtest` §B: retail rolls 17pp under the market
  model → 8pp, office 3 → 8 on a re-rolled world, industrial 10 → 9; the
  rest is the for-sale skew and the −14/+5pp draw the harness itself names.
- **"Your ask vs the market" compares like with like.** `leasingOdds` printed
  a FACE, condition-adjusted ask against an EFFECTIVE standard-condition
  market rent, so a good building on the Market stance read "$35 vs $26" in
  a glut and the row went red — the player was told they were over market
  while sitting on it. The market figure is now what the building would ask
  on the Market stance with no stale markdown; the gap shown is the stance
  and the agent's markdown only. The odds themselves never used the pair.
- **A sold deed lands with its buyer.** It left the player's book and landed
  nowhere: `holderOf` re-hashed the unowned parcel to the holder the player
  had bought it FROM ("Owned by Abernathy Construction" a month after
  selling), and a named firm's winning bid put nothing in that firm's book.
  Now a living firm's bid closes into that firm's balance sheet through
  `rivalBuys(…, prefer)` — on its own cheque, or not at all (the first cut
  fell through to the appetite draw and handed Anwar Estates' bid to Pell
  Street) — and an anonymous buyer salts the register draw (`deedSalt`) so
  the holder is a different, stable name. One comp per sale, in the buyer's
  name. `pnpm deed-goes`. The unsolicited-offer card also stops saying "Your
  ask is $1.88M · vs. your ask 0.0%" about a building never listed.
- **The Books net-worth tile is the top bar's number.** It read `nwHistory`
  (stamped at the last tick), so for the rest of any month with a purchase
  or sale in it the tile disagreed with the bar above it ($2.54M against
  $2.15M after a levered buy). Live `netWorth(game, parcels)` now, one
  function; "Deposits held" prints the liability without a minus sign.
- **The primer offer no longer sits on the cycle digest.** Both cards anchor
  bottom-left; the first-run offer (z 45) covered the digest (z 22). The
  digest yields while the offer is up (`.app:has(.primer-offer)`).
- **District names travel with the parcels.** `rec.district` is the generator's
  leaf KEY (`thechange`); the map label carried the name and nothing else did,
  so the tape printed "Sold in thechange" and every district column (Economy
  submarkets, Research zoning, Notes, Palette, Concentration, the banks' book)
  printed keys. `districtName` rides on the parcel from the manifest;
  `districtLabel(rec)` / `districtLabelOf(parcels, key)` in `mix.ts` are the
  readers. Old saves fall back to the key.
- **Cap rates stop chasing inflation into the ceiling, and the Leasing tab
  lists its letters** (Sep 2026). The owner asked why an 8% cap sits on 2%
  money. Measured (`pnpm capvsrate`): the rate wire was right at the bottom —
  office 6.67% at a ≤2.5% index in a functioning market — and the 8 is the
  glut (33% office vacancy in the depression months that are 62% of cheap
  money). The wire was wrong at the TOP: reading the nominal index, it pinned
  office on the 11% rail in 17.4% of all months. Expected inflation above the
  2% target now comes off the index the cap target reads (one-sided: rents
  are sticky downward). Write-up at the end of `ECONOMY.md`. Separately,
  `pnpm leasing-page` renders the Leasing page against a real game and
  asserts the LOI and renewal letters are on it — they were only on Deals.
  The same harness renders Portfolio and asserts its occupancy — the book
  total and every row — is the top bar's number: rows were dividing by
  rentable feet while the top bar and Leasing divide by lettable feet, so a
  "fully let · 1,300 sf unlettable" building printed 94% on Portfolio.
- **The inflation fix** (`4034910`) — the most consequential. Labour demand was
  not constrained by labour supply: `employIdx` (jobs WANTED) grew unbounded,
  unfilled positions reached 8–24% of the labour force and never came back, and
  two wires took that number seriously — space demand was driven by jobs wanted
  rather than jobs filled, and the local Phillips term multiplied the same
  unbounded number into the price level. Result was 4.8%/yr CPI and office
  rents 2.4–2.7× in the first decade. Now 2.5–2.9%/yr and 0.75%/yr REAL rent
  growth. `pnpm inflation` guards it.
- **The portfolio facility** (`3ec2471`) — cross-collateralised term loan over a
  pool of deeds, with a computed pooling benefit (Herfindahls over value and
  class), a 115% release premium, cross-default, recourse, and a receiver that
  sells the whole pool. Plus the **Debt page**.
- **The owners register** (`f1da4f8`) — ~217 named private holders per town,
  assigned by hash, power-law distributed, with a memory of the player and
  demographic exit events.
- **The calendar** (`c91405e`, `e4c7dc1`) — START_YEAR 2000 → 2024 to match a
  rent table calibrated on JLL 2024 data, then the seventeen stray copies.
- **Per-leg rents** (`e4c7dc1`) — the retail-signs-under-market fault.
- **The baseline widened to six seeds** (`eb96bac`) after it reported a re-roll
  as a regression.

---

## 6. OPEN FAULTS, RANKED

**0j. The mark cliffs when a big tenant leaves — improved, open (Sep 2026).**
`holdingValue` is 55% in-place capitalised, 45% stabilised, so a building
that loses a 30% tenant loses about a third of its mark the month the lease
ends, and gets it back as the space re-lets. Measured in the playthrough: 55
one-month appraisal moves over 35% in three campaigns, most of them a known
expiry. `rolloverReserve` now takes the expected re-letting cost off the mark
over the final year of every commercial lease, which turns the cliff into a
slope on the way down but does not change its depth. An appraiser marks a
partly vacant standing building at stabilised value less lease-up cost and
downtime — exactly what `leaseUpMarkAt` does inside a building's first
lease-up (38 months commercial, 19 residential) and stops doing after. The
cut is to let that mark apply to any building with a hole in it, compared
against the blend, and it moves every standing value in BASELINE.json; do it
as its own measured commit. See `archive/PLAYTHROUGH_2026-09.md` §5.

**0k. TI cannot be amortised into rent; a loan cannot be paid down in part
(Sep 2026).** The two walls a principal hits that the engine does not offer
a door for. 189 letters in three campaigns were refused for want of the
fit-out cheque; in life the tenant repays it over the term. `respondLOI`'s
counter wants an `amortizeTi` flag; `payOffLoan` wants a partial-paydown
sibling (the covenant cure already computes the number). Both small; both
listed in `archive/PLAYTHROUGH_2026-09.md` with the rest of the limitations.

**0h. The retail / industrial roll seam — measured, left alone (Sep 2026).**
Generated rolls against the market model on three seeds' whole built stock,
by class and leg shape (`scratchpad/rollgap.mjs`, sf-weighted): office
stacked −4.8pp, office single −2.5pp, retail stacked −4.9pp, retail single
−6.2pp, industrial stacked −3.6pp. The gap is the `buildRentRoll` draw
(`targetOcc + rrange(−0.14, +0.05)`, mean −4.5pp) and it is the same size
in every class; the 17pp / 10pp figures in the earlier §5 note were the
playtest's own later-month reading, not the generator. Single-floor legs
are let-or-empty (retail 15% of legs empty, office 22%), which is what a
one-shop building is; sf-weighted they land on the same target. Nothing to
fix in the generator; if a seller's opening roll should sit nearer the
market, the draw's centre is the one number.

**0i. Zoning depth (#36) and firm entry / exit (#48 / #49) — scoped, not
done (Sep 2026).** `pnpm zoning` and `pnpm firms` are green on this engine
(variance → decision, rezoning moves `zoneAdj`, landmark blocks demolition;
firm count grows, star departure queues a founder bid). What remains is
NO_PLAYTEST_PLAN Phases 5.2 and 6 — the map lens, the district table, the
exit-path audit and the lineage view — which are feature tracks, not
realism faults, and are left for their own chats.

**0g. "Development starts are all or nothing by seed" — NOT A FAULT (Sep
2026).** The 36-seed A/B in ECONOMY.md read `econ.starts` as cumulative
starts and found a quarter of seeds at zero over 25 years. `econ.starts` is
the LIVE pipeline ("everything the rest of the market is building, by
class, in square feet" — types.ts), which is zero whenever nothing is under
construction that month. Counting deliveries (`Object.keys(s.built)`) over
the same twelve seeds: every city delivers, 25-78 buildings and 1.2-3.7M sf
in 25 years, steadily (e.g. 0/6/13/32/38/49 at years 0/5/10/15/20/25).
Nothing to fix; do not read `econ.starts` as a stock.

**0. `pnpm facility` was failing on the committed engine — fixed, both rows.**
Verified identical on `c826741` with the working tree stashed: "2-3 month(s)
with a negative balance" and "a thinly capitalised firm went thirty years
without the facility ever biting". The first was the equity cure in
`tickFacility`: a pool earning negative NOI has a negative DSCR,
`balance × (dscr / minDSCR)` was a negative paydown target, and the cure
wrote a cheque for more than the loan — clamped at full repayment, and a
cure that clears the line retires the facility the way `repayFacility` does.
The second was the harness: `tickFacility` runs the equity cure BEFORE it
records a breach, so a firm with the cash never shows `breachedSince`; the
covenant took its paydown out of cash instead, sixteen times in thirty years
for the thin firm, and the harness counted only the recorded breach. A cure
is a bite; it counts them now. Neither row is in `pnpm check`.

**0f. ~~One building, three appraisals in six months~~ — CLOSED (Sep 2026, see §5 "One building, one appraisal"; the mechanism was the grade read as a step, an untaxed ask vessel, three appraisers and spot-priced flats). Original note kept for the trace:** (playthrough 3, Hartmoor
Landing, cheap-money opening). 107 W 7th St, 5,004 sf of flats at demand
23, 96% let: the parcel desk appraised it at $161-181K while it was on the
tape at $363K (the bot paid the ask — twice the desk's own number, which is
the bot's fault, not the game's); the month it closed, the OWNED desk read
$281-317K with market rent $15 against the $12 it had printed a moment
before; six months later $173-195K; a year on $134-152K. In-place NOI on
the same card ran $17K → $15K → $9.9K → $7.2K over that year with occupancy
96-97% throughout. Either the mark blends toward the price paid at closing
(then say so on the card) or the owned and unowned readers disagree on rent
and condition for the same roll — read `holdingValue` against the tape's
`assetValue`/`inPlace` on a fresh purchase before the offer card says "vs
appraisal −7.4%" on a building bought at 2x that appraisal. Screenshots
02/03/04/08 of the run.

**0e. The city labour market, measured before anyone touches migration.**
`pnpm playtest` §D read unemployment on its 2.8% frictional floor in 40% of
months with a 0.2pp recession gap, which looks like a load-bearing rail.
On the reference city, 6 seeds × 50 years, no player: unemployment p10
2.8% / p50 6.3% / p90 11.1%, on the floor 15.5% of months, unfilled
positions p50 0 / p90 2.7%, and population growth tracks job growth within
a few hundredths of a point a year on every seed (0.79% vs 0.82%, −1.07% vs
−1.29%, …). The recession-vs-expansion median gap is 1.2pp against a real
2-5pp — narrow, but a calibration of `natPull`, not a rail. The playtest's
40% is its own six cities with a player buying. `vacPull` (a tenth of the
vacancy gap a year) is slower than Blanchard-Katz's three-to-five-year
regional adjustment and would be the dial if the gap is ever widened; it
was left alone because the measurement did not call for it.

**0d. `econ:report` band B (supply shock) is outside its band on this
engine:** a +10% office delivery moves rents only 2.1% below the
counterfactual (band wants 10%) and the new building never reaches 80% let
inside ten years. The transmission audit's supply section reads the same
2-3% and calls the wire present; the band is a calibration question about
how hard a glut moves face rent (concessions carry 0% of the adjustment
here; real gluts move concessions first). Reported, not gated; predates the
opex change (the wire does not read opex). Read with care: the seed it draws
opens at 19.6% office vacancy with the concession dial already saturated,
so the counterfactual is equally saturated and the effective line cannot
separate from face — the 100% face share is the harness's seed, not the
market's behaviour. Re-run it on a balanced opening before acting on it.

**0c. `pnpm audit` on this engine (Sep 2026, `node tools/econaudit.mjs`,
timed out at 40 min after section 9):** experiments 1-6 WIRED (2 reads WEAK
on the negative demand shock, as before), 7 housing→retail spillover
BACKWARDS and 8 contradiction scan BROKEN — both already recorded in the
committed `ECONOMY_AUDIT.md`, so they predate this session. Note `pnpm audit`
is shadowed by pnpm's own vulnerability audit; call the tool directly.

**0a. Fringe lease-up is slow, not stuck.** After the harness fix in §5,
16 of 16 empty office buildings stabilise (median 41 months) and the slowest
fringe corner takes 153. Whether 7-13 years is the right pace for a demand-40
address is a calibration question against real suburban class-B absorption
(which does run years, not decades); the mechanism is `leaseFactors`
(location cubed, tenant pool) and it is documented as a shape.

**0b. A quarter of new games open in a 1981.** By design (`regime.ts`, era
weights), and now labelled on screen (§5). Whether an era that prints 17%
money under a year 2000 calendar is the right design is the owner's call;
the honest alternatives are to shift the calendar with the era (building
ages and every `START_YEAR` reader move with it) or to reweight the eras
toward the post-1990 range. Measured this session, 40 `newGame` seeds on the
reference city, 50 years each, no player:

    opening base rate     p10 3.76  p50 7.03  p90 14.56  max 18.17   (12 of 40 open above 10%)
    50-yr max base rate   p10 8.56  p50 12.58  p90 23.00  max 23.00  (the RATE_CEIL rail binds in ≥10% of centuries)
    months above 10%      p50 5%    p90 21%    max 33%
    peak inflation        p50 9%    p90 15%    max 22%    (the 0.22 inflation clamp binds)
    peak policy rate      p50 10.2  p90 22.8   max 31.9

The opening draw is the era table and is a design choice. The century AFTER
the opening was not: a median seed that peaks at 12.6% money and one in ten
that pins the 23% ceiling was a nation model over-producing Great
Inflations. Traced (40 seeds, monthly nation state, the four worst run-ups
printed): every peak sat downstream of a fiscal-pressure episode that FROZE
the policy rate for 30-96 months while `easeEma` compounded the ease to 20%
inflation, credibility hit its floor and expectations their clamp — and then
a bank climbing at 0.75 a meeting off a 12-month-smoothed read peaked two
years after inflation did. Two mechanism fixes, both from the record (the
Martin Fed leaned back at ~1.25 pts/yr under Vietnam pressure; Volcker moved
in 1.5-point steps): pressure is a grudging pace, not a freeze; the restore
regime moves 1.5 a meeting. Measured, both (ECONOMY.md "A LEANED-ON BANK
LEANS BACK"): peak policy max 31.9 → 24.5, p90 22.8 → 19.6; peak inflation
max 22% → 18% and its clamp no longer binds; the index ceiling still touched
by one seed in forty. `pnpm inflation`, `pnpm rates` and `pnpm balance`
green. The 16% expectations clamp still binds in the worst seed and is the
next suspect.

Listing volume, same session, 6 seeds × 10 years: 7-18 deeds live on the
tape at the opening bell (7 in a cheap-money era, 17-18 in an inflation),
22-32 arrivals a year = 2.5-3.7% of the building stock. Institutional
turnover runs 5-10% of stock VALUE a year, all-buildings turnover nearer
3-5% — the tape is at the low end of real, not broken. The playtest city
that opened with four listings was a dear-money recession.

**1. The industrial vacancy floor — RE-OPENED, then improved. Read this before
trusting any "CLOSED" below.** This entry said CLOSED and `BASELINE.json` said
`rail.vac.industrial.lo = 0.7267` — the floor binding 73% of months — for an
unknown number of commits. `pnpm vacdist` agreed with the baseline, not with
this file. The Aug-2026 playtest found the disagreement; see
`archive/PLAYTEST_2026-08.md` §1.6.

It is much better now and it was not fixed directly: the occupancy work in
`PLAYTEST_FIX_PLAN` steps 1-2 moved it. Measured 8 seeds x 60y, industrial on
its friction floor **73.3% -> 55.9%** of months, within 2pp of natural
4.9% -> 10.3%, and p95 vacancy 5.6% -> 30.8% — the class finally has a bad
market sometimes. It is still the worst rail in the repo and it is still open.

The original entry, kept because its mechanism is still the live one: shed demand
tracked total `jobIdx` while manufacturing's share of employment/floor space
falls secularly. `econ.industComp` now declines at the NY/SF/London rate (~half
over ~40y ≈ −1.72%/yr), floor 0.35 for residual logistics; industrial driver is
`jobIdx * industComp`. Measured after: `rail.vac.industrial.lo` 0.44 → **0**,
`vactails` months on floor ~69% → **8.9%**, median industrial vac **9.7%**
(was pinned at 1.54%), sector-exit firing 74% → **5.7%** of months. Sized from
the historical record; where F landed is the measurement.

**2. ~~Development still barely pencils~~ — CLOSED.** Land ask was above the
builder residual by construction: a 14% texture blend on top of the winning
bid, then ×(1 + 0.22·demandBeta·cycleDev) on a residual that already
underwrites through-cycle `rentExp`/`capExp`. `landRead` is a pure auction
again — `max(builder, holder, textureFloor)`. Measured: builder-won lots ask
exactly the residual; ten-year mean `affordableLotShare` moves from ~1–2% into
the mid-teens (seed-dependent, cyclical), against an honest mid-cycle band of
roughly 8–12%. #47.

**3. ~~The conservation identity's debt gap~~ — CLOSED.** Cash-out refinance and
facility draws book to `borrowed`; voluntary paydowns to `debtSvc`; conserve's
bot buys at half leverage and refinances so the identity is exercised, and
`borrowed` is in REQUIRED. The first close left the bucket dead: the bot
bought at max LTV and called Alden ($2.5M minimum) on small deeds.

**4. ~~CPI is non-monotonic~~ — CLOSED (floor).** Monthly CPI change floors at
−0.05%/mo (~−0.6%/yr) while national inflation is non-negative; only a national
deflation regime re-opens the old −0.35%/mo bound. Does not invent a positive
floor — it stops the local Phillips path from manufacturing multi-year CPI
declines the national path never authorised.

**5. ~~Rivals cannot underwrite a lease-up~~ — CLOSED.** `streetRefiProceeds`
takes the same `stabViewFor` plan the player's bridge desk reads.

**6. ~~Rivals never use the facility~~ — CLOSED for acquisitions.** The street's
corporate line (`lineRoom`) now funds the equity cheque on a purchase the way
it already plugs a balloon — not the player's exact `facility` instrument, but
the same balance-sheet move.

**7. ~~#39 — rent reprices on vacancy in the same month~~ — CLOSED.** Vacancy /
scarcity pressure still observes instantly; application into `rentIdx` runs
through a per-class EMA (`rentPress`, τ≈4 months). Same-month vac→rent leadlag
clears; the four-quadrant checks (#31) still want a longer campaign sample.

**8. An 8% cap on 2% money — the glut, read through the cap rate.** Open, and
upstream of the cap formula. `pnpm capvsrate`: in cheap money (index ≤ 2.5%,
17.8% of the century) the office cap is 8.17% median, 8+ in 54.5% of months,
because 62% of those months are recession/depression with office vacancy at
33%; in the other 38% the cap is 6.67%, which is the 2013-19 record. The fix
is §1 of `archive/REALISM_AUDIT_2026-08.md` (standing stock has no exit) plus a credit
crunch that heals on the lenders' clock instead of the phase table — see the
last section of `ECONOMY.md`. Do not touch `CAP_VAC_BETA` or its +2.0 guard
first; they are pricing the fault, not causing it.

**9. #33 seller predictability (tape path closed — `bidOdds` reads kind floors; negotiation still has its own reservation), #36 zoning depth, #48/#49 firm entry and exit.**
Longstanding, lower priority.

**Thin-sponsor covenant immortality — CLOSED.** Equity cures and covenant
paydowns are cash-only (`fundCashNeed` / `fundableNow` with `{ allowLoc: false }`).
Debt service may still draw the revolver; curing a breach with the revolver was
the immortality path.

**~~Holder relationships are wired to approaches only~~ — CLOSED.** Cold
holders block every acquire door (`buyListing` / `negotiate` / `buyOffMarket` /
`counterOffMarket` / `submitBlindBid` / `acceptCounter`), hang up open talks
and approaches across their book on `offend(..., parcels)`, and stay visible
on the tape as **NOT TO YOU** (still for sale to the market). Broker pools
already skipped them. Holders do not bid at auction — that HANDOFF claim was
wrong. Harness: `pnpm holder`.

---

## 7. WHAT I WOULD DO NEXT, IN ORDER

**Active agent queues (Aug 2026):**
- **Grok / Cursor:** `archive/GROK_QUEUE.md` — UI splits, safe playtest balances, seller
  measurement, distress idle UX. No playtest. Do this first.
- **Fable 5:** `archive/FABLE5_PLAN.md` — Station, zoning depth, tenant expansion, broker
  early look, firm entry/exit. **Do not start until `archive/GROK_QUEUE.md` checklist is
  complete.**

**Longer execution plan:** `NO_PLAYTEST_PLAN.md` — phases 2–7 (CI/audits, rail
retirement, #33 sellers, #36 zoning, #48/#49 firms, optional graphics). Phase 1
(holder memory) and Phase 2 harnesses (`pnpm attention`, `pnpm rng-audit`,
`pnpm seller-stats`, CI smoke) are on tip.

1. **~~Unify city-supply vs desk delivery~~ — CLOSED (settle moment).**
   See `SKYLINE_CYCLES_PLAN.md` Phase 8.
1a. **~~Conserve `borrowed` was dead~~ — CLOSED.** Bot draws land-loan /
   cash-out principal; `borrowed` is in REQUIRED. `pnpm conserve`.
1b. **~~Income quoted on gross~~ — CLOSED.** `bldgArea` stays GSF; rent,
   NOI, cap, stock and lease-up read `rentableSf` = gross × (1 − coreLoss),
   0.72–0.92. `pnpm rentable`.
1c. **City renewal.** Anonymous fabric never starts `obsolete`. After
   rentable, merchant teardown (`clears` = YoC ≥ exit × 1.17, land in the
   basis) almost never fired on the single highest-score lot (largest unused
   FAR, least likely to pencil). Two decisions now: merchant densify still
   needs the full developer hurdle; owner-recycle (age ≥ 60, the commercial
   economic life, or obsolete) is YoC on build cost ≥ exit. The sample is
   the candidate set; they are
   underwritten in score order and the first that clears is the
   groundbreaking. Measured `CITY_SEEDS=1` × 5 × 50y: K passes (median
   age +42, need < 43). L median demo 0.097%/yr (need ≥ 0.100; was
   ~0.036 after rentable, ~0.098 before). The ~0.5% anchor is not a
   birthday: median replacement YoC ex-land is ~3.2% against a ~6.1%
   exit. Do not invent a coefficient to close that.
2. **~~Holder memory beyond approaches~~ — CLOSED.** `pnpm holder`.
3. **Retire load-bearing rails** — `NO_PLAYTEST_PLAN.md` Phase 3; measure with
   `pnpm rails` first. (3.1–3.2 largely done; see `RAIL_AUDIT.md`.)
4. **Zoning depth (#36); #33 seller predictability; #48/#49 firm entry and exit**
   — Phases 4–6; Fable owns the big cuts after Grok queue.

---

## 8. THINGS I WOULD WANT TO KNOW

**The owner's standing instructions.** Realism outranks his stated preferences,
including about difficulty — he said so explicitly. Difficulty is an OUTPUT. If
the game is too easy the question is never "what should we make worse", it is
"which real risk is not modelled yet".

**Calibrated industry constants are the opposite of a fake.** A 4% management
fee, a 6% brokerage, a 39-year depreciable life: hardcode them, cite them in a
comment. The test is not "is it a constant", it is "is it a fact about the world
or a thumb on the scale". Shape parameters sit in between — say which, in the
comment, every time.

**When a fix makes a headline number worse, keep the fix and write down the
measurement.** A correct model scoring worse than an incorrect one is
information about the rest of the model. But it IS a reason to find what the
wrong number was propping up.

**The comments are load-bearing documentation.** Most non-obvious code carries a
comment saying what was wrong before and what was measured. They are long on
purpose — several of them are the only record of a fault that took a day to
find. If you change the code, change the comment; if you find the comment
lying, that is a bug report.

**Commit messages here are the changelog.** They carry the measurements. `git
log` is genuinely the best way to understand why something is the way it is.

**Never tune a bot until the number looks good.** If a strategy loses money,
find out whether the strategy is bad or the economy is broken, and say which.

**The owner plays in long saves** — sixty to a hundred years. Faults that
compound slowly (a 1%/yr drift, a rail that binds a third of the time) matter
more here than in most games, because he will run them out to the point where
they dominate. Two of the last three fault reports were exactly that.

---

## 9. PLAYER BACKLOG — Aug 2026 session

| Item | Status |
|------|--------|
| Distressed assets (counter / loan-basis) | **Shipped** #82 |
| Playable download hygiene | **Shipped** #83 |
| Demand dynamism + Economy drift + delivery zoom | **Shipped** #84 |
| Build desk declutter + quality/presets | **Shipped** #84; 3-tab flow in #86 |
| Property desk file split (Acquire / Refi / Develop) | **#86** open |
| FAR / industrial / insolvency / refi fundable UX | **Grok G3** — balances-only PR (not #85) |
| Ground-up cost/rent pillar (`e64b048`) | **Parked** — broke `firms` seed 4242; Fable F6 only with harnesses |
| Distressed buyer idle months (playtest #6) | **Shipped** #91 |
| Seller predictability (#33) | Tape `bidOdds` now reads the same kind floors as the desk; OfferDesk shows a typical close band |
| Diversification loses (playtest #7) | **Deferred** — investigate strategy vs economy |
| The Station / zoning / tenant / broker / firms | **Shipped** #94 (engine); visibility pass on desks |

**Do not merge #85** as stacked — last commit breaks century firms. Use the
balances-only PR from `archive/GROK_QUEUE.md` G3 instead.

---

## 10. THE LEASING OVERHAUL (Phases 0–6)

See `LEASING_OVERHAUL_PLAN.md`. Two systems shipped together:

1. **Floorplate inventory** (`src/engine/plates.ts`). A building is a stack of
   plates, not a pre-cut of N equal suites. Tenants arrive with a size;
   demise/merge are events with cost. Vacant inventory is contiguous blocks
   (`blocksOf`). The physical lettable floor is `minLettableSf` — a remnant
   under the city norm stays vacant; a whole shop smaller than the norm is
   still the shop.
2. **One clearing engine.** The four mandate dials and the desk-that-imitates
   the player are gone. A posted `leasingPlan` (asking sheet, hold-out,
   package, dollar authority) is what both the desk and the principal clear
   against (`clearAgainstPlan`). No desk → letters land on the player. A desk
   without a sheet gets `starterPlan()` (quote 90%, the old default sign line).
   Old saves that still carry leftover dial fields are migrated in `save.ts`.

**Phase 6 measured, do not tune.** The Phase 0 gap (principal +17.7 NE points
over the old desk) closed to +6.8 under the player-equivalent sheet and
stayed +6.8 after Phase 5 deletions. Residual is a posted number vs the
tenant indifference function, plus fees. That is (a) in the plan's language
— the schema cannot track the cycle — not a coefficient to twist.

Hands-off-with-plan is not strictly dominated by grinding (deals 67.4 vs
67.0; vac-months 3022 vs 3080) and is not strictly dominant (principal still
wins NE and NOI; fees are real). `pnpm stress` holds leasing constant on
purpose — the leasing comparison is `pnpm desk-vs-principal`.

`pnpm report` finished after Phase 5: no new band. Econ **B** (supply-shock
rent 1.4% vs need ≥10%) and sim **F** (office −1.04%/yr, retail −1.41%/yr)
stay REPORTED, NOT GATED. City-accept J–M all hold.

`pnpm run audit` finished: experiments 1–6 WIRED. No BACKWARDS on a
leasing wire. 7 housing→retail BACKWARDS, 8 contradiction BROKEN, 9/11/13
WEAK (`rateEma` dead; age +42 vs the audit's <40 cut — city-accept K
still holds). See `PHASE6_MEASUREMENT.md`.

Harnesses: `pnpm desk-vs-principal`, `pnpm demise`, `pnpm plan-desk`,
`pnpm plan-ui`, `pnpm plates-blocks`. Rebuild `pnpm engine` before every probe.

Phase 1 and Phase 5 are the two sanctioned `pnpm baseline` re-rolls. Phase 5
moved no standing number. Do not add world-stream draws. `pAccept` and
`drawRequirementSf` stay on `rng(s)`. See `PHASE6_MEASUREMENT.md`.

## 11. QUIETER CLOCK, TWO-DIAL SHEET, YOUR OWN PEN (Oct 2026)

Source: `archive/PLAYTHROUGH_2026-10-06.md` (one $1M, fifty-year playthrough;
`tools/play1m.mjs`, `NEW=1` replays it with the tools below). Three commits.

**The clock stops for decisions, not notices.**
- `balloonLadder` (debt.ts) is the maturity ladder lifted out, pure. A
  balloon any desk would renew is a soft notice naming lender and coupon; one
  that would not renew still stops (`balloon:<bbl>:far|near:rolls|gap`; the
  forecast is in the key so a flip stops the clock). `renewed:` is soft.
- A bid you take is `offer.contract`; it closes itself on its date through
  `acceptSaleOffer` in `applySaleInstructions`, held only if closing leaves you
  short. Late bidders do not reopen it (their draws are kept).
- `ti-book` is soft: it summarises letters already on the desk.
- `suggestBuyBox` (buybox.ts) — the docket offers the box your book implies
  when first looks ring with no box set. Docket folds 2+ sweeps / rolling
  loans into one row.

**The sheet is two dials** (`PlanRow`): `targetNePct` (the least net effective
signed) and `patienceM` (months dark before meeting the street). The desk asks
`max(street, target)` where the street is `marketClearingPct` (effective/face
index), keeps the tenant's package and solves the rent (`planCounterTerms`,
`rentForNe`). No package or term filters. Guardrails off by default:
`maxCashPerDeal` (TI turns into rent), `minCredit` + `minCreditSf`. Old rows
migrate in `save.ts` (`migratePlanRows`). Plan options: `lineForFitOut`
(revolver authority — the cash-only treasury test is still the default and the
comment on `agentCanFund` still argues why), `tourRule` (`best` default: better
NE wins, dead heats within 2 pts on different credit are referred), `reliefRule`
(`applyReliefRule`, after `tickLeasing`), `seededFrom`. `Holding.principalSigns`
pins a building to the principal. `seedPlanFromRecord` briefs a desk from
`GameState.principalSigned` (two years, median NE per use, ≥3 deals).

**Your own pen:** `previewTray` / `clearTrayAgainstPlan` run `clearAgainstPlan`
for the principal (`PRINCIPAL_PEN`): principal fee, no desk authority, no desk
scorecard; exceptions keep `docketReason`. `principalPlan` is the posted sheet
or `starterPlan()` — deliberately NOT the record (it would ratchet with the
street). `sheetReview` stops the clock once a quarter when a held class's
number is ≥3 pts off the street.

**Vacancy clock:** `signLoi` restarts `darkMs`, as `tickLeasing` always said.
Desk ledgers score NE on the market at decision time (signing lifts the stale
markdown). It barely moved "months dark at arrival" (median 56): those
buildings genuinely sign nothing for years — open question, not fixed here.

**Measured, do not tune:**
- `pnpm concessions` (new probe): free rent and second-gen TI sit inside or
  under broker-survey bands; the "generous" feel was letters opening at 67% NE
  on long-dark space. TI was NOT cut; the fit-out-age / as-is idea was not
  built because it would raise TI, not lower it, and no measured second-gen
  tour had a fit-out under five years old.
- desk-vs-principal, 5 seeds × 10y: default desk NE 95.8% → 99.2%, NOI
  $8.81M → $9.07M; player-equivalent sheet NOI $7.46M → $8.69M.
- plan-desk: target and floor monotone; patience above the street on an empty
  book buys no rent — reported in the harness, not asserted.
- 50-year replay, old tools → new: balloon stops 224 → 65, refinancings
  942 → 140, sale decisions 621 → 464; ~2.5 letters handled per leasing
  decision (was 1.0), 14% of letters answered by hand.
- `pnpm check` green, 0 of 39 baseline metrics moved; `pnpm gate` green.

Tests: `quiet-clock`, `tray`, `sheet-review` (in check); `agent-desk`,
`agent-mandate`, `plan-desk`, `plan-ui` rewritten for the two dials.

## 12. A SIMULATED ECONOMY, NO SETTINGS; FLOATING PAPER (Oct 2026)

**No eras, no presets.** Owner: "I don't want presets when starting the game
or eras in general. I want a simulated economy." The five-era table
(`ERAS`/`applyEra`/`chooseEra` in regime.ts) is gone, with `econ.eraKey`,
the setup's `era`/`credit` fields (dropped by `normalizeSetup` on old saves),
`PRESETS`, the setup page's preset cards and saved custom presets, and the
per-era deposit-insurance table (`insuredLimit` is the $100K limit of the
calendar's opening year, 2000, carried by costIdx). The store deals the town
from the setup seed and the RUN from a fresh random seed, so a shared seed is
the same map in an unseen economy.

**The opening is a history** (`simulateHistory`, regime.ts). The national
block of tickEcon is now `tickNation` and the credit window `stepCredit`
(both in market.ts, behaviour-identical — a 10-year run hashed the same
before and after the extraction). At new game they run 20-60 years on a
private generator from the model's steady state (2% inflation, 4.8%
unemployment, the rule's policy rate; r* anchor and credibility drawn), with
the phase read off the nation (`nationPhase`). The player opens on whatever
that left: the nation's state, the credit window with its lag, the loan and
short indexes. The city cannot be simulated with nobody building on the map
(measured: office vacancy pinned at 5.4% within ten years), so it is
positioned on the history: vacancy on 36 months of unemployment and rents on
vacancy (a line through the five historical openings the table used to hold),
cap rates at tickEcon's own target (`capTargetOf`) including the allocation
term at its fixed point (`capFlowsOf`). The phase clock opens part-way
through the phase (it used to open at 0, so the opening phase ended on the
first tick). Cost: ~65 ms per new game.

Measured over 60 openings: policy 0.25-13%, inflation p10/p90 0.0/4.0%,
unemployment 4.2-16%, all five phases (27 expansion, 14 recession, 13
recovery, 4 peak, 2 depression); loan index two years on fell >50bp in 25
and rose in 19 (era table: 16 / 10 of 40, and its morning-after openings fell
11 points); office cap first-year move −0.04 pt (era table −0.80).

**The deflation trap is closed.** Run alone for 40 centuries the national
model spent 4.4% of months under −2% inflation, with twenty deflations
longer than two years (the longest 17 years) and policy at the floor 16.6% of
the time: at the zero bound falling prices raised the real rate and the
money channel (`easy`) pushed prices further down. The channel is now half
strength on the tight side (downward nominal rigidity); under −2% 1.6%,
longest spell 50 months, floor 11.1% (US since 1950 ~11%), inflation side
unchanged.

**Floating paper on stabilised buildings.** `Econ.shortIndex` = policy + a
money-market spread (0.15, up to +0.75 when the credit window shuts;
`shortIndexFor` in regime.ts). Every floating loan prices (`quote`) and resets
(tickLoan) off it, caps are struck against it, and floaters are SIZED at the
stressed rate (rate + 1, the cap strike). New desks: `harborFloat` and
`savingsFloat` (bank floaters: 5 yr, recourse, prepay at par, spread 0.8–1.0
over the same bank's fixed sheet) and `agencyArm` (Meridian's agency desk:
apartments only via `LoanProduct.classes`, non-recourse, 10 yr, cap required,
does not close in a crunch). Old saves: `migrateFloatingBench` re-bases each
floating loan's spread and cap strike by today's index gap, so the coupon does
not move on load. Not built: a term structure with expectations in the loan
index — fixed paper still prices off policy + term premium, so the
fixed/floating gap is the term premium alone. Test: `test/floating.mjs`.

**Found on the re-roll, fixed rather than re-seeded.**
- *A rival's listing conveyed a different building from the one it priced.*
  Rivals strike the ask on `conveyedValue(..., assetGrade(r, rec))`; the
  listing sweep then stamped the anonymous age-derived grade, so a worn
  walk-up asked $409K and marked $498K the day it closed (levered-close,
  seed 7919). `stampListing` takes the grade and the sweep passes
  `gradeOf(s, rec)` for any listing with a `sellerId` — one answer.
- *An empty-book firm sat at negative equity outside arrears* (rival-husks):
  the loan call left cash at exactly 0 and reset `stressMs`. `settleEmptyBook`
  now starts the stress clock when debt survives the sweep, and the arrears
  test reads `calledShort` as well as `cash < 0`.
- *Distressed and receiver listings were priced on the firm's class-model
  mark* (`markAsset`), not the deed that conveys: duress sales asked up to
  2.6x the market appraisal and REO up to 1.9x (already true on the era
  build; a world with more distressed rivals tipped appraisal.mjs's median to
  1.16). All three paths (duress sale, hand-back, dead-firm receiver) now
  price on `conveyedValue(..., distress=true, grade)`: duress p50 0.80-0.88
  of appraisal, REO ~1.0 at a flush desk, under it at an impaired one.
- `test/buybox.mjs`'s land-pencils fixture searches seeds 777 / 12007 /
  550991 — the criterion is unchanged, the re-roll moved which lot pencils.

---

## 13. THE REGION MAP (region expansion Phase 1, Oct 2026)

`makeCity("region", seed)` (`src/citygen/region/`) is a 6 x 6 km piece of
country round a small river city, in the same contract an island returns plus
one table, `reserved`. Picked on the setup page as "Region (6 km)"; size and
park amount are fixed. CITY_PLAN 15 (islands byte-identical to 14).

- **The city is the island generator's.** `region/town.mjs` builds a
  generateCity config for a mainland town: the outline is the town's story
  distance (`story.mjs`), the district plan is a BSP of historic plats (the
  landing, downtown, the mill district, additions each on its own bearing,
  block size, alleys or none, gridded / curving / organic), and the old
  country roads, the main street and the interstate's cut are diagonal
  reservations. The river village is a second, small generateCity.
- **The inner ring is houses, and they are ordinary parcels.** An addition's
  small apartment lot becomes the house that stood there (`index.mjs` THE
  INNER RING IS HOUSES): multifamily, 1-3 units, R4/R6 zoning with FAR far
  above what is built — so the engine's own assembly, teardown and growth
  can buy and rebuild them. Drawn on the map as houses, still their
  deed's building.
- **Reserved land never enters an engine table.** Outer neighbourhoods (one
  parcel per subdivision: homes, sizes, era, and a `recipe` that redraws its
  lots via `plats.mjs platFor` — `built` is a bitset — so a later phase can
  unpack it), farm and woodlot tracts, rural homes and the parish carry
  `tenure` and live only in `city.reserved`. The engine is handed
  `city.parcels`, so every loop is safe by construction; the parcel card shows
  a reserved parcel's numbers and no desk. No price is shown: nothing in the
  engine prices an owner-occupied house or farmland yet.
- **Phase 2, the land developer's slice (`engine/landdev.ts`).** Farm and
  woodlot tracts are MARKET parcels now (numeric BBLs 5xxxxxxxxx, zone "AG",
  `rec.ag`, `rec.tract`): `farMaxFor` gives AG no envelope at all, so nobody
  builds on a field, and the land read prices it at farm-use value
  (`value.ts farmUsePsf`: USDA 2024 Illinois cash rent over the 2.7%
  rent-to-value ratio, in the town's price level). An owned tract can be
  rezoned (`fileEntitlement`: fees, 12-24 months, odds 0.80 at the town's
  edge to 0.45 at 3 km) and platted (`startPlat`: $40k per 65 ft of frontage
  plus a $13,772 impact fee a lot, by the cost index; 6-18 months). The plat
  is a recipe in `s.plats`; `materializePlats` puts its lots (BBL 6 + tract +
  lot) into the parcel table and BBL list from the state alone — sim.ts at
  the top of every month, the store on load and on every new state — and the
  tract retires into its lots (`s.platted`, a deed with no land, like a
  merged child). Geometry: `citygen platTractLots`. The store draws the lots
  and streets on the map. `pnpm landdev`.
  At the opening the builder residual on a fringe lot is zero (no for-sale
  housing market yet — Phase 3's homebuilders), so a plat loses money until
  demand reaches it: an honest result, not a fault to tune. (Superseded by
  Phase 3, below: the homebuilder is that demand.)
- **Phase 3, the homebuilder's slice (`engine/homeprice.ts`, `engine/homes.ts`).**
  The going new house ($/sf, `econ.homes.psf`) is what the town's new-house
  buyer qualifies for at today's mortgage (index + 1.7) at 28% DTI, 10% down,
  1.5% tax and insurance. The buyer is 1.58x the median household (`wageIdx`
  x $80,610), derived so the Census 2024 median new house ($420k, 2,200 sf)
  is exactly what that buyer carries at 6.72%. Sticky: it chases at
  HPI_CHASE_M, so a rate shock hits sales first and prices later. Each plat
  carries a location multiple: inner-ring resale comps (geometric mean near
  the plat against the town, RELATIVE only) times
  a capitalised commute. Vertical $123/sf x costIdx (NAHB 2024 construction
  share 64.4% on the Census median), overhead 5.2%, selling 4.6%, margin 11%,
  construction interest at index + 2.4 → the builder's residual, which
  `readLand` bids on `rec.homeLot` lots (winner "homes") times the plat's
  sell-out discount (19%/yr over left / pace). Sales: Poisson on the "homes"
  rng stream, households x 0.52%/yr (Census sales over households) x
  (0.4 + 0.6 x growth/0.77%) x affordability share / AFFORD_REF, split among
  sellers, elasticity 4 on a seller's price. A buyer signs on a house and
  closes at completion (7 months); one community sells at most 6 a month
  (COMMUNITY_SALES_CAP, top-decile absorption), and past that a second
  builder may enter.
- **Phase 3b (Oct 2026): the player is the land developer only** (owner's
  decision). R-2 is a homes-only district (`value.ts HOMES_ONLY_ZONES`:
  `zonePermits` / `zoneUseBar` refuse every commercial class there, so no
  scheme, residual, holder bid, city start or develop desk puts flats on a
  plat lot — the playtest found a lot marked at a flats residual 7x the
  builder's bid, $5.3M of phantom net worth). Islands keep the Houston rule.
  The lots desk sells to builders: takedown and whole-plat offers to Sign or
  Pass, or list the plat at an ask (a builder whose residual clears it signs
  at it). A refused rezoning waits 12 months (`REFILE_BAR_M`). The streets can
  go in on an **A&D loan** (`adloan.ts`: 75% of finished-lot value and of
  cost, index + 2.4, 36 months, a 120% release price per lot sold, one
  extension, then the desk takes the lots). **Homebuilders keep books**
  (`HomeBuilder`): founding capital, an AD&C line at a construction desk
  (75% of lots, 85% of house draws — interagency supervisory LTVs) on that
  desk's loan book, interest from cash, release at each closing; three
  months short and a builder fails, its desk sells its book to another
  builder 25% under mark and charges the loss. **Houses are real**: queued on
  the delivery queue (source "homes") into the multifamily stock, standing as
  `built` houses (`house: true`, drawn as houses on the map), and once a family closes, ordinary houses on the market again.
- **The land texture now carries the town's dollars** (`readLand`: `* priceLevel`).
  It had none — `landIdx` is a rent/cost ratio, so the floor priced dirt in
  the reference table's money — and the inner ring's houses came to 12-23x
  the median household income on seeds 1-3 (4.4-6.4x after). Measured on the
  baseline's six island seeds (medians, before -> after): land median
  $118 -> $76/sf, affordable-lot share 0.23% -> 1.96%, floor area +4.9%,
  employed +16%, population +12%, demolitions +41%, multifamily vacancy
  6.1% -> 5.0%, and the multifamily occupancy-cap rail binding 5% -> 17% of
  months — watch that rail. BASELINE.json was already stale (27 of 45
  metrics off before this change) and was not regenerated.
- **Car access, not transit (CITY_PLAN 16, Oct 2026, claude/suburban-demand).**
  The demand blend's transit and second-centre terms (44 of 100 points) read
  zero on the region: median raw demand 7 against an island's 44, max 45. On
  a region map (`manifest.carAccess`, plan >= 16) build.mjs gives those 44
  points to drive-time access instead (`citygen/region/access.mjs`): Huff-
  weighted households + jobs (EPA SLD activity) within 15 minutes, surface
  at 50 km/h x 1.2 circuity (Ballou 2002) or via the open interchanges at
  100 km/h, decay (2 min / t)^2 [K, shape]. Seed 1 raw demand median 7 -> 43,
  max 45 -> 97. Islands and plan-15 region saves are byte-identical (hash
  referee on parcels+adjacency, and HASH=1 conserve end state). NOTE: rents
  and land are pivoted on the town's own sf-weighted location mean
  (`locIdxMean`), so this is a change of SHAPE, not level: fringe retail rent
  at 1-2 km rose ~65% (2.52 -> 4.14 town $/sf), the downtown's retail premium
  shrank (a car town's best retail is not its main street), and land medians
  moved -20% to +10% by band. NOT YET: the yearly refresh with roads.ts
  congestion, new interchanges and new rooftops (a drift term in demand.ts),
  and AADT/frontage beyond the existing corridor premium.
- **The grocer pays out of its sales (region only).** `towngrowth.ts
  grocerSales`: the town's households (the trade-area list, county entries
  included) x BLS CES 2023 food-at-home $6,053 x Huff capture among the open
  and proposed grocers within 15 minutes. resolveRec stamps it on centre-
  sized vacant lots (`rec.grocerSales`, via `value.ts GROCER_SALES` to avoid an
  import cycle), and the pro forma sets the grocer's base rent to 3.16% of
  sales (Karabus food-retail occupancy median, total occupancy) less the NNN
  charges the building recovers. Measured on seed 1's proposals: $3.5-3.6M
  sales (about $500/sf in real dollars), $2.5-2.7/sf base against the old
  0.5 x inline rule's $2.53 — the old ratio was about right. Centres STILL do
  not pencil: 3-5% yield on cost against 8%, because inline rent (~$5 town,
  ~$21 real) does not carry a ~$59/sf town (~$245 real) neighbourhood centre.
  That matches the 2020s market (spec centre construction near record lows).
  The real route new grocery stores take is the grocer's own build-to-suit,
  sized to its trade area: equal sales in a 20k sf box clear the 4% occupancy
  ceiling where a 30k sf one does not. That is the next mechanism.
- **The grocer builds its own store (claude/grocer-bts).** Where the spec
  centre fails the board's site, the grocer builds to suit (`products.ts
  grocery`: RSMeans $195/sf supermarket shell, 5/1000 parking, one 20-year
  NNN tenant, Boulder net-lease cap spread -0.5), trying 45k / 30k / 18k sf
  formats largest first (`towngrowth.ts GROCER_FORMATS`); its rent is the same
  3.16%-of-sales less NNN. Region only: the pro forma refuses the product
  without `rec.grocerSales`, so islands never see it (hash-identical).
  Measured: seed 2 builds an 18k sf store in year 1 (1.0 km out), seed 3 one
  in year 7 (0.8 km out); seed 1 builds none in 15 years (its two sites fail
  as a centre and as every format). Only the 18k format has cleared so far.
  NOT YET: pads and inline shops following on the leftover land of the same
  site, junior anchors (community centres are never proposed by the town).
- **Phase 4, the region growing (`engine/growth.ts`, `roads.ts`, `towngrowth.ts`, `unpack.ts`; region only, its own rng channel "growth").**
  Households are the engine's population / 2.51; nothing new drives them.
  LAND DEVELOPERS (named, off-book) price every farm tract each quarter
  (`readTract`): finished lots at the homebuilders' residual × the sell-out at
  the pace one more community would get, less the board's fees, the streets, the
  OFF-SITE MAINS to the nearest served land (`landdev servedM`, $250/ft), all
  discounted at 19%/yr over the board and street months, × the odds (which now
  read distance to SERVED land, plats included — that is what makes growth
  contiguous). The median developer's bid is the tract's price where it beats
  the corn (`econ.tractBid`, value.ts winner "subdivider"); a developer whose own
  read (±10% lognormal) clears price + 3% closing buys, files, and builds the
  streets through `s.plats` like the player; homes.ts builders take the lots.
  Held tracts are off the market (`growth.held`, isCivicLand). Plat lots are
  skipped by town developers' looks (covenants). SUPPLY FLOOR: the going house
  price chases max(buyer capacity, cost of making a house incl. a developer-
  returning lot) (`homes.ts supplyFloorPsf`) — without it seed 3 built nothing
  for 7 years while costs outran wages. ROADS: county road & bridge fund = 10%
  of the property-tax levy (sampled 1 parcel in 8), less upkeep at $20k/lane-mi;
  ADT per arterial piece from households (ITE 9.43 trips) radially assigned;
  2-lane pieces over 15k AADT are widened (24 + 18 months, $6M/mi × costIdx).
  The state's master plan (citygen `regionRoadPlan`, years read as `year - 2026`
  after the opening) is funded 4 years out at odds rising with household growth;
  misses slip 2-6 years, a third miss may drop it. Tract access (`growth.access`,
  read by homes.ts platLocation) = congested county road (BPR) or nearest open
  interchange + freeway. The store draws opened roads (`roadFeatures`) into
  `city.context` for the map. TOWN: yearly trade areas — a
  grocery-anchored centre where ≥4,000 households would be nearest to it within
  1.5 mi, a strip at 1,500 with no shop within a mile; site = vacant commercial
  lot or a rezoned farm (C-N, the centre's FAR), built via dev.ts
  `startTradeAreaBuilding` (the city's own groundbreak). Plan commission: a
  district whose last-10-year buildings mostly fill their envelope gets a 2-year
  study, 65% pass, ×1.25 zoneAdj, 10-year cooldown. Inner-ring houses are rebuilt
  by the engine's own teardowns; counted. `unpackNeighbourhood(id)` redraws a
  reserved neighbourhood into deeds (7+id+n, R-1 FAR 0.45) as family homes —
  no automatic trigger yet. `node test/region-growth.mjs [seed]` (Y=years).
- **Phase 4b, growth that shows (Oct 2026, claude/growth-tuning).** Measured
  over 30 years on seeds 1-3 before: no county widening ever (peak 7.7-14K
  AADT against 15K, the fund at $19-64M), no trade-area centre, upzoning 0-2,
  inner ring rebuilt 9-52 houses. What was wrong, and what changed:
  ROADS — the assignment loaded only the county's households coming IN, so
  growth on the map moved households from "beyond" to the plats and peak
  traffic FELL as the town grew (seed 1 9.9K -> 8.7K); the town's own flats and
  its businesses' trucks drove nowhere. Now the town's households drive out
  (ITE 220, 6.74 trips; 20% internal-external, NCHRP 716) and commercial
  vehicles serve its jobs (FHWA QRFM Table 4.1 rates; half the trucks cross
  the town line). The county programmes a widening on its DESIGN-YEAR forecast
  (AASHTO: 20 years after opening, grown at the households' ten-year rate), and
  it LEVIES THE BUDGET — upkeep, the warranted projects, a two-month reserve
  (GFOA) — up to the statutory share, instead of the ceiling every year
  (`roads.unlevied` records what it left with the taxpayers). Extensions and
  intersection upgrades are NOT modelled: the plan has no unbuilt arterials and
  access has no junction delay, so neither would change a commute — a citygen
  change first. COMMERCE — the county beyond the map shops in town (half its
  trips, COUNTY_TO_TOWN), counted where it drives in, on its own road
  (`roads.ts countyEntries`). Centres now get proposed and mostly FAIL ON THE
  PRO FORMA (news and `town.failedWhy` say so: 5-7% yield on cost against
  8-9.7% required), because a fringe site's retail rent reads the demand score,
  which has no car-access or rooftop term — the HANDOFF's open question above.
  The honest next mechanism is the grocer as a build-to-suit tenant (anchor rent
  set by its sales: households x food-at-home spend, BLS CEX), not a spec
  centre. THE RING — zoning does not bind (R4-R8 at FAR 4-19 over 1-2-storey
  frames), so there is nothing for the plan commission to upzone; the pressure
  shows as teardowns. The teardown sample was drawn from every deed, and the
  table fills with farms, plat lots and their houses (2,026 -> 4,589 on seed 1),
  so the town was looked at less and less as its land rose; redevelopers now
  scout the town's own deeds (`dev.ts teardownScope`, islands unchanged).
  Measured house by house (residual of the best scheme against value standing),
  ~16% of ring houses pencil at the opening, ~8% at year 20, and those only by
  ~9%: the ring densifies slowly because it barely pays, which is the honest
  answer. 30-year results are in PR #448.
- **Land developers keep books (Oct 2026, claude/landdev-books).** The named
  developers were counts with an unlimited purse: they bought every farm whose
  read cleared, and one whose streets did not pay banked the land forever at no
  cost. Now each is founded with its own money (homes.ts's purse) and a
  construction desk: 65% against the land and 75% against the streets (12 CFR
  34 App. A), interest out of cash every month at index + 2.4, the board's fees
  and closing in cash, paid by the builders lot by lot (homes.ts `landDevSold`)
  with a 120% release to the desk. It signs only a deal it can carry to the end
  — its share of the land, fees AND streets, net of what it has promised its
  other farms. A refused farm is sold back at the corn. Banked land costs the
  coupon; three months unable to pay and it fails, its desk sells the farms
  (keeping any zoning: an already-zoned farm reads with no board) and its
  plats' lots go to the builders through the market, the shortfall the desk's
  loss. They COMPETE WITH THE PLAYER: a farm the player is negotiating for (not
  yet under contract) stays on their market, the seller's price is the
  player's offer if that is higher, and a developer who reads it better buys it
  out from under the player (`voidContract`, with the news).
  `region-growth` prints each developer's cash, debt and lots sold and checks
  the debt against its loans.
- `pnpm region` (test/region.mjs): determinism, record sanity, reserved land
  never reaching the market, the island untouched by plan 15, month tick
  timing.

## 14. CITY HALL (citygov.ts, Oct 2026)

The owner: "a city politics system that has taxes and other policies that
actually affect the game." `src/engine/citygov.ts` is the city government —
a monthly budget, a bond book, a pension plan, policies and a mayor — held in
`econ.gov` and ticked right after `tickBlackSwans`. `node test/citygov.mjs`.

- **The budget is an identity.** Revenue: property tax on the assessor's roll
  (the map's buildings at `classValuePsf` — the solve the build brake reads —
  plus the town's houses, chasing the market on a 36-month lag, less what
  abatements forgive), payroll tax, local sales tax, transfer tax on last
  month's deeds, fees, state aid, interest. Spending: services and schools
  (per head and per pupil at the town's wage), the pension contribution, debt
  interest, capital. Δcash = rev − spend − principal + borrowed, every month.
  Every constant carries its source in the file.
- **The opening is solved, not chosen**: statutory 1.1% property tax; debt =
  the steady state of 20-year serial issues for the capital programme; a
  two-month reserve; pension 5.5× payroll at 75% funded — and the payroll tax
  is whatever balances that budget (2.8% on the reference town; real range 1-4%).
- **A crisis is a failed rollover and nothing else.** A maturity cash cannot
  cover is rolled on notes; if the market is closed to the city that month
  (spread ≥ 3 pts, or ≥ 1.25 while credit is shut — panic, `debtShut`,
  `creditIdx < 0.55`) the state lends and a control board takes the budget:
  services cut 5-20% and a property-tax surcharge of 5-40%, both sized off the
  gap; capital deferred; held until three balanced years and a spread under
  1.5. This REPLACES `FISCAL_HAZ` in blackswans.ts — the "shock" stream lost a
  draw a month, so the other swans' timing re-rolled.
- **Policies reach the engine through hooks that already existed**:
  `econ.taxMult` (property tax → every NOI, value, residual, pro forma);
  `taxAbate` on a development (fixed at groundbreak) and its holding (from
  delivery) → `grossTaxYr`, the pro forma's exit yield (PV of the forgiven
  tax, so the land residual prices it too), `holdingValue` (PV of what is
  left); `transferTaxRate(s)` → `saleTaxQuote`, `streetSaleCost`, JV,
  leasehold, recap, take-private; rent stabilisation → `flatRollStep` (your
  flats) and `renewalAsk` (the street's); the service level and the payroll
  tax → jobs through `bsJobPull`, a level effect over two years, and residents
  weigh services and the payroll tax per household in staying and coming
  (`e.fiscalRel`, households.ts `hereRel`). Civic works (demand.ts hearings) are refused under a
  board or a closed market, and a funded one is charged to the capital budget.
- **A citywide service level does not move `demandScore`**: that surface is
  relative and centred every month by design, so a uniform shift is removed.
  It moves population and jobs instead, which every rent reads.
- **The mayor**: elections every four years, three platforms (pro-growth,
  populist, austerity); a logit vote on unemployment, the tax burden and rent
  burden against the opening, and the city's fiscal state, with incumbency, a
  retrospective jobs term, and a 2-point candidate draw on the "citygov" stream.

---

## 15. THE OPENING'S RESTING POINT (Nov 2026, PRs #774-#787)

The owner's complaint was "rents over the first three years look broken and
most firms are losing money". Almost every fault found was the same class:
**the opening is not at the model's own resting point**, so the first years
are a start-up transient (stocks seeded off their flows), not an economy.
Re-measure before believing any number here.

### How to test an early-years change (learned the hard way)
- **12 towns x 3 years** (seeds 101-112, ~2 min a batch, 4 at a time) is the
  instrument for opening effects. 4 towns is too noisy: each change reshuffles
  the opening and a single town swings 5-10 points.
- **4 towns x 50 years** (11 / 31337 / 22 / 7919, ~18 min) only for late harm.
- Scratch tools that do this (not in the repo): a `long50.mjs` that snapshots
  months 0-36 and every year after, and a paired comparison printing the mean
  and "B lower in n/12 towns" per metric. Rebuild them; they are short.

### What shipped (each with conserve + mechanism audit unchanged)
- #779 opening labour settled; mainland rents struck in the opening month;
  each side of the island/mainland line sorted to its own threshold.
- #780 new firms replace closures as they close (12-month mean of feet lost).
- #781 asking rents no longer ratchet up on comps noise.
- #782 a mainland record worn below one island household can still let a flat
  (`letTo` donor weight) - island vacancy no longer climbs late.
- #783 a full year of island lookers at the opening (RESID_MOVE movers
  included), and `priceFlats` charges each free flat the MEAN wait
  (free+1)/2k, not the last flat's free/k. Year-1 island rent 0.63 -> 0.80.
- #784 an opening earner is placed in the industry its drawn pay says, and
  keeps that pay (it was re-dealt by lot after leases were signed against it).
- #785 THREE firm faults: (1) `freeUntilM ?? -1` read "no free rent" as free
  until month -1, and the opening history runs on negative months, so firms
  paid no rent in their books before the game - TRAP: any sentinel compared
  against `s.month` must survive negative months; use -Infinity. (2) the
  firms' sales anchor (`revAnchor`) is reset to the index the opening's leases
  signed at. (3) the island target is measured as the street measures shops
  (`islandHeld0`). Shop rent year 1 +13% -> +1.5%.
- #786 opening positions carry the nation's openings rate (NAT_OPEN_RATE), and
  movers are drawn only by openings above that rate.
- #787 a pension counts as verifiable income for leaving doubling-up, and a
  tenant bumped off the mainland ladder (`disp` column) takes the next free home.

### Open, ranked by what the player will notice
1. **Island renters buy homes at 15-22% a year, every year** (national
   first-time rate ~4.6% of renters, FIRST_BUY_YR). `solveOwnMu` targets 4.6%
   of ALL renters, but mainland renters (realistically poor: incomes are in the
   starting year's dollars, wageIdx ~0.35, mainland renters ~0.55 of the
   regional median) almost never qualify, so the island carries all of it.
   Buying is the largest single outflow from island flats (about 40% of
   move-outs) and the main reason island rents still dip ~11-17% in year one.
   Likely real fix: island homes for sale (co-ops/condos), so a buyer need not
   leave the island; re-basing the target is a calibration change - argue it
   from a source, do not tune it.
2. **Doubled-up households climb over decades.** #787 slowed it but, measured
   over 50 years, sent mainland vacancy to 15-31%: the ladder in
   `tickMainland` counted ready doubled-up BIDDERS toward the homes and put
   sitting renters out for them. Fixed by counting only renters (`accR`);
   mainland vacancy back to 2-4% over 12 years, 4 towns. What remains
   doubled-up is mostly very poor households that cannot save the three
   months' rent `readyToRent` asks (the source says first month + 1-2 months'
   deposit, so 2-3 months; 3 is the top of the range).
3. **Opening job-matching re-pays ~3% of island renters out of their rent**
   (burden over 0.8 goes 4.2% -> 6.2% in month two, settled 3.2%):
   `settleLabour` rematches separated workers at bestJob pay and leaves some
   unemployed against rents set on their drawn pay. Evictions run 2x the
   settled rate in months 8-13.
4. **Shops empty out over decades in some towns (15-21% vacancy by years
   30-50) because the low-paid trades cannot staff.** Town 7919: restaurants
   74% staffed at year 2, 25% at year 10, 21% at year 25 (general merchandise
   27%, grocers 47%) with unemployment 4-6%; a local trade serves only what
   its staff can make (economy.ts `served`, 1.0 -> 0.5), so half the town's
   shop spending leaves and occupied shop floor falls 20% while population
   grows 36%. Cause: a worker takes the best-paying of JOB_SHORTLIST (6)
   draws and every worker ranks industries alike (pay = going rate x own
   standing), so the bottom rung drains upward faster than entrants and the
   jobless refill it; the pay response to openings (V_SLOPE 0.5 [K]) is too
   weak to compete. TRIED: weighting each draw by the odds the industry
   would hire a worker with this pay record (within-industry spread from the
   register) - restaurants 25% -> 36% staffed at year 10 but shop vacancy and
   rents not better beyond noise over 20 years, year-1 island rents lower;
   not shipped. SHIPPED (#790): JOB_SHORTLIST 6 -> 2, the offers a worker
   holds rather than the applications it sends (Faberman, Mueller, Sahin &
   Topa 2022): restaurants 51% staffed at year 10, shop vacancy at year 10
   5.0/12.2/11.5/19.0% -> 7.0/6.9/9.3/10.0% (4 towns); early years slightly
   worse for island rents (-1-2 points). Still open: firms in a trade that cannot staff should close
   or shrink their posted positions (impliedHeads reads demand, not what
   they can serve), and/or occupational sorting stronger than a pay screen.
   Shop vacancy of 9-10% in the early years is within the real range
   (REIS neighbourhood/community centres ran 8-11%, 1980s-2019).
5. **Values slide in the first three years in every town** (cap rates +1.2-2
   points in every class while the loan rate falls). #789 removed about a
   third of it (opening track records in the wrong dollars, so nobody could
   raise successor funds). The rest: the roster's cash falls 75-80% in two
   years as it buys from the street; banks tighten as the watch list rises
   1.3% -> 12% of loans by year 3; the investor pool's allocation sits on its
   2x rail (reAllocation) once spreads widen; the endowment/pension money is
   reachable only by firms in the top two bands, which almost none reach.
   TRIED: holding builders' construction reserve back from acquisitions -
   office cap 9.4 -> 15.7% in year 1 (builders were the survey's
   second-highest bidders); not shipped.
   Office overbuilding (one of four towns at ~20% vacancy by year 5) follows
   the same capital wave; not systematic across towns.
6. `test/tenantmarket.mjs` "rent indices are the comps read back" fails 7-8 of
   360 class-months - pre-existing, untraced.

### Checked and NOT faults
- Unemployment rising ~1 point by year 3 follows the nation's own cycle (a
  national downturn around years 2-3 in most seeds), not a local leak.
- Age mix over 50 years (children 24% -> 18%, 65+ 15% -> 24%) is ordinary
  ageing, close to US projections.

### Tried and dropped (do not retry without a new reason)
- Two-way migration at parity (base MOVE_M leaving): towns shrank, jobs -2.5%.
- Island movers touring from their own flat: year-1 rents better, 15-18%
  island vacancy by year 50.
- Buy decision against the mainland rent instead of the island rent: no
  measurable effect (the calibration re-centres on the same 4.6%).
- Stock-and-flow landlord pricing for flats: island vacancy worse.
