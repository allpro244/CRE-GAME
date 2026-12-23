# Build desk plan: the showpiece

2026-12-08. The concept note `DESKS_CONCEPT.md` asks for before any build-desk
code ("fascinating and outright cool, and still intuitive and practical",
owner, 2026-12-03). It covers the Build studio on a lot you own
(`broadway-and-wall/src/ui/panels/file/Build.tsx`), the step editor
(`src/ui/next/StackEditor.tsx`) and the job after ground breaks.

## 1. Where it should end up

One job, five moments, one screen each time you look at it:

| Moment | The player | The screen |
|---|---|---|
| Draw | shapes the building by hand | one drawing you drag: roof, sides and step lines, with the 3D model beside it |
| Underwrite | writes their own market study | every blank has the evidence beside it; the bank's view sits next to theirs |
| Fund | picks contract, lender, loan, hedge | the cheque and Break ground never leave the screen |
| Build | watches the job and its money | budget, draws, contingency, schedule, pre-lets, and the building rising |
| Open | sees how good their study was | "you said / it did" at delivery and once let |

Done means:

- A new player breaks ground without scrolling to find the button.
- Height, width and steps are all drawn on the same picture.
- Each of the four market figures has real prints next to it.
- A running job never reads "Vacant land" or "Free and clear", and shows
  everything the Deals row shows and more.
- At delivery the file shows the study against the outcome.
- A drag follows the pointer (budget: 50 ms a move on a machine with a GPU).

## 2. What was measured

Played 2026-12-08 in the committed playable (main `e4386f9`), Classic, 1440×900,
headless Chromium: lot bought, scheme drawn, study filled, ground broken, four
months run. Screens seen, not read from source.

**The studio**

1. The right-hand card is a 560 px scroller holding 767 px with every lever
   shut. Break ground is at the bottom, off screen when the studio opens.
2. Open Quality or the loan and the cost, equity and returns scroll away. The
   line under the stage keeps cost, yield and cheque, but not profit.
3. The market study is first, before a use is chosen. A fresh lot opens on the
   first legal use at 60% of its height (`scheme.ts:119`): an R8 lot whose
   Zoning tile says 103,600 sf opened as a two-floor industrial shed.
4. Rent has "leases signed nearby" (`file/comps.ts leaseComps`). Months to let
   and exit cap have nothing beside them. Closed sales with cap rates exist
   (`game.comps`, `CompsSheet.tsx`) but only on the Market desk, city-wide.
5. The thing you drag is a flat section. The 3D model is behind a toggle and
   takes no input. Below the section half the stage panel is empty.
6. The Zoning tile says "up to 9 floors" (`maxBuildable`, the floors of the
   biggest building) while the stage let me draw 10 (the tallest slim one).
   Both are true; the tile reads as a height limit.
7. The drawn scheme stood above the dashed zoning outline at 10 floors. The
   size label is cut off at the top of the drawing, and the "zoning allows up
   to N floors" note sits under the "taller" handle.

**Your own steps** (merged 2026-12-08, works)

8. It is three levels down: Look, past 14 form chips, Steps, "Your own steps".
9. Pyramid, Wedding cake and Tower on base presets work; dragging a tier's
   side took the top from 3 ft to 15 ft back; a 5-step pyramid on a 13-floor
   office kept 79% of the block's floor area and added 12% facade per sf.
10. The main section still draws a plain block after steps are applied. Only
    the small editor shows them.
11. Steps are priced, and by a lot: a plain 23-floor office at $37.20M total
    cost read $21.75M with the first steps on and $28.08M as a five-step
    pyramid (71% of the floor area kept). The only notice is the small
    "Keeps N% of the plain block's floor area" line inside the editor.
12. Tier labels on the editor's right edge are cut off ("back 3 f").

**The job**

13. The bench shows five rows and "17% of the way through the build". "The job
    in full" opens a drawer with the same five rows.
14. "Construction loan $0 at 8.84%" on a job with $4.23M committed (it prints
    the drawn balance). The debt card says "Free and clear". The header says
    "Vacant land". The NOI tile says "$22K a year, as a car park".
15. The Deals page's job row (`DealsPage.tsx DevJobs`) already shows budget,
    spent, contingency, interest reserve, completion, pre-let and contractor.
    The file shows less than the list it is opened from.
16. The engine keeps much more on `Development` (`types.ts:1074`): commitment
    and drawn, equity budget and spent, reserve used, contingency used, the
    schedule at groundbreak (`baseMonths`) against `deliverM`, setbacks
    (`events`), the last capital call, the contractor and its bid, the hedge,
    pre-lets by name, a lender that failed mid-job.
17. The stage shows a wireframe box, not the building that was designed.
18. Nothing records the study once ground breaks, so nothing can compare it
    with what happened.

**Speed and tests**

19. `planDevelopment` costs 0.03 ms a call in node (580 real plans). Pricing is
    not the cost of a drag.
20. In the headless browser a roof drag took 1.9 s a move at first and 5.3 s
    later in the session, against a 0.8 s idle frame. That browser renders in
    software, so the absolute figures mean nothing; the threefold rise does.
    Each pointer move re-reads the whole scheme with no frame throttle
    (`Build.tsx:155`). Cause found 2026-12-08 (row 0.6 in Progress): the rise
    was the map behind the file, which never stopped redrawing.
21. No bot plays the Classic studio. `tools/playtest.mjs` loads `?ui=next` and
    its picker flow drives the shelved shell's desk.

## 3. Rules this plan keeps

- The studio does not say what a scheme makes. The player writes the market;
  the game writes the costs (owner, 2026-12-08). No verdict, no "best schemes".
- Height changes only on a drag (owner, 2026-12-07).
- The player draws the steps: which floors step back and how far (owner,
  2026-12-08), on every form and landmark that can take them.
- Every option the engine has is reachable (owner, Nov 2026), and the page is
  simple (owner, Oct 2026): options live in levers, one open at a time.
- No fake numbers (`broadway-and-wall/CLAUDE.md`). Every figure is the
  engine's own. If the engine does not keep a figure, the row is dropped or the
  figure is recorded at its source in its own PR. Nothing is estimated in UI.
- Evidence is prints: what was signed, sold or delivered. Never a forecast.
- Concept A (`DESKS_CONCEPT.md`): the building stays on screen, a lever shows
  what it changes before you commit, seven levers or fewer.
- Red means act (`UI_IMPROVEMENTS_PLAN.md`).
- Classic only. Small PRs to main, each with a targeted test.

## 4. The work, in order

One PR per line. Paths are under `broadway-and-wall/src/` unless they start
with `tools/` or `test/`.

### Phase 0: make today's screen true (do first)

| PR | What | Where | Done when |
|---|---|---|---|
| 0.1 | A studio flow for the playtest bot in Classic: buy a lot, open Build, drag the roof, fill the study, break ground, run 3 months, read the tiles. It records ms per drag move. | `tools/playtest.mjs` | `--only studio` passes on main and prints the drag timings |
| 0.2 | A running job tells the truth: header "Under construction", NOI tile and debt card read the job, loan reads "$X drawn of $Y at Z%". | `ui/panels/file/PropertyFile.tsx`, `file/read.ts`, `file/Build.tsx` | the bot asserts none of "Vacant land", "Free and clear", "$0 at" on a job with a loan |
| 0.3 | The scheme never draws outside the zoning outline; the size label and the outline note are not clipped or covered. | `file/Build.tsx BuildStage` | a unit test over 50 lots × 5 uses: outline height at the scheme's width ≥ its floors |
| 0.4 | Zoning tile reads "biggest 78,400 sf at 9 floors · taller if slimmer". | `file/PropertyFile.tsx:528` | text check |
| 0.5 | Step editor labels fit. | `ui/next/StackEditor.tsx`, `desks.css` | screenshot at 1366 px |
| 0.6 | Profile the drag on a GPU machine (`--profile-steps`), then fix what it shows. Candidates: coalesce pointer moves to one a frame; do not re-read the other tiers and lenders while trying; rebuild the 3D preview on release only. | `file/Build.tsx`, `ui/next/scheme.ts` | 0.1's drag timing under 50 ms a move, each lever open |

### Phase 1: the result never leaves the screen

| PR | What | Done when |
|---|---|---|
| 1.1 | A strip pinned under the bench, outside its scroller: total cost, yield on cost and profit (your figures, "—" until the study is in), your cheque (red when short), Break ground. The "As drawn" sentence under the stage goes. | Break ground is visible at 1366×768 with any lever open |
| 1.2 | A receipt on every change, for four seconds: "Premium: cost +$1.2M · cheque +$480K · yield −0.3 pt". It is the old scheme against the new, nothing else. | changing quality, loan, use or shape each shows one |
| 1.3 | Levers in a developer's order: Use, Quality, Market study, Contract and loan, Tenant and partners, Look, Pro forma. Market study is a lever like the rest, marked until it is filled. | order check; the mark clears when the last figure is in |
| 1.4 | A fresh lot opens on Use, with each legal use drawn as its zoning outline (floors, feet, footprint). No use is picked for the player. Zoning facts only, no prices. | a lot with no draft shows the choice, not a scheme |

### Phase 2: one drawing you shape

| PR | What | Done when |
|---|---|---|
| 2.1 | The section draws the building as the map will: floor by floor from `measureStack`, so steps, forms and landmarks show. | a pyramid looks like a pyramid on the main stage |
| 2.2 | Step lines and tier sides drag on the main section. The presets (Pyramid, Wedding cake, Tower on base), "Add a step" and the exact floor and feet controls sit in one "Shape" row under the drawing. Steps leave the Look lever. | the bot draws a three-tier building without opening a lever |
| 2.3 | Forms move to the same Shape row as small silhouettes drawn from their own geometry, each with its floor area kept. Pointing at one tries it on the drawing. | 14 chips become one row |
| 2.4 | Section and 3D model side by side (stacked under 1280 px). The model loads when the studio opens, shows a "Raising the building" card until it is ready, and lights the tier being dragged. | no toggle at 1440 px; the model follows a drag on release |
| 2.5 | Handles take the keyboard: focus one, arrows move it a floor or a foot. | every drag has a key path |

### Phase 3: a market study with evidence

| PR | What | Done when |
|---|---|---|
| 3.1 | "Sales nearby" beside Exit cap: closed sales of this use from `game.comps`, nearest and newest first, with price, cap rate, size, date, distance. Same raw sheet as lease comps. | `saleComps` in `file/comps.ts` with a test; the sheet opens under the cap box |
| 3.2 | "New buildings nearby" beside Months to let: buildings of this use delivered in the last five years, with the month opened and the share let today. If the engine cannot say when a building opened or how full it is for an owner who is not you, that row is left out. | sheet opens under the months box; no computed "typical" figure anywhere |
| 3.3 | The bank's view beside yours. The lender already says which test sized its loan (`plan.ltcSizedBy`): its appraisal of the finished building, or the share it expects let at takeout. Print it next to "Worth when let". | "Bank appraises $X · you say $Y" when the value test binds; the takeout line when that binds |
| 3.4 | Lease comps open by default for the first use. | the first sheet is open on a fresh study |

### Phase 4: the job is a screen

| PR | What | Done when |
|---|---|---|
| 4.1 | One read of a job, `jobRead(dev)`, used by the file and by Deals so they cannot disagree. | Deals' table renders from it, unchanged |
| 4.2 | The job bench. Money: budget, spent, your equity in of its budget, loan drawn of commitment, interest reserve left, contingency left. Time: started, delivers, the date first promised if it slipped, setbacks so far. People: contractor and its bid, contract and who carries overruns, lender, hedge. Space: pre-lets by tenant, feet and discount. Last capital call if one came. | every `Development` field in §2 item 16 is on the bench; "The job in full" drawer is deleted |
| 4.3 | The stage shows the designed building (form, steps, facade) built to the share of the schedule done, with the rest in outline. | a stepped building rises stepped |
| 4.4 | The calendar strip shows groundbreak, today, delivery and the loan's takeout date. | four marks on a new job |
| 4.5 | A dated list of what went wrong on the job (today the engine keeps only a count). Engine state, no money, no draws. | separate small engine PR; `pnpm mechanism --check` unchanged |

The engine takes no orders on a running job today. Decisions mid-job (a change
of contractor, a pause, a change order) would be engine work and are not here.

### Phase 5: close the loop

| PR | What | Done when |
|---|---|---|
| 5.1 | Keep the study with the job: at groundbreak copy the study and the plan's cost, months and your returns onto the job, and onto the deed at delivery. Read by no firm, moves no money, rolls no dice. | save round-trips; `pnpm conserve` and `pnpm mechanism --check` unchanged |
| 5.2 | "You said / it did" on the delivery card and in History: cost against budget, months against schedule, your rent against the leases signed, share let against your months, the appraiser's mark against your worth. Updated each month until the building is let. | a delivered job shows five pairs |
| 5.3 | Your record as a forecaster across jobs, on City → Record. | after two deliveries |

### Phase 6: the same studio for the other two cases

| PR | What |
|---|---|
| 6.1 | Converting a standing building uses the same strip, study evidence and receipts. |
| 6.2 | A product (strip centre, warehouse) draws its site plan from above (stalls, doors, building) instead of the sentence "one storey on its own site plan". |

## 5. Order and size

Phase 0 (six small PRs) then Phase 1 (four) change the feel most for the least
work and touch no engine code. Phase 2 is the showpiece and the largest UI
piece. Phase 3 is independent of 2 and can run beside it. Phase 4 needs only
0.2. Phase 5 needs 4.2 and has the plan's two engine changes (4.5, 5.1).

Each PR: `tsc`, the unit test named in its row, `node tools/playtest.mjs --only
studio`, and a screenshot at 1440×900 and 1366×768 in the PR.

## 6. Not doing

- No verdict, hurdle, "pencils" colour or best-scheme chips.
- No slider or number box for height.
- No estimate where the engine has no figure.
- No change to how anything is priced. This plan is screens and two records.
- Nothing in the shelved shell (`?ui=next`), except the shared pieces Classic
  already imports from `ui/next/`.

## 7. Decided (owner, 2026-12-08)

1. Section and 3D model **side by side** (2.4).
2. **No "if you are wrong" lines**: "no hand holding". The studio prints the
   returns on the player's figures once and nothing more. (Was 3.4; removed.)
3. A fresh lot opens with **no use picked** (1.4).
4. **Arrow keys** move a focused handle (2.5).
5. **The study is kept with the job** (5.1).

Go-ahead given the same day for every phase, in order, starting with Phase 0.

## 8. Progress

Tick a row here when its PR merges. Rows that touch the same lines may land in
one PR; the PR says which rows it covers.

- [x] Phase 0
  - [x] 0.6 the drag. What the profile found, and it was not the pricing:
    (a) the map behind the file never came to rest at High graphics, so the
    whole city was redrawn every 130 ms under any open desk (`map/real/post.ts`:
    the occlusion pass waited on a target only it could make); (b) every
    pointer move re-read the scheme whether or not the building changed, and
    with Quality open re-priced three more. Script per move with Quality open
    94 ms -> 47 ms; the bot now fails a drag over 50 ms of script a move.
    Frame times in the headless browser are its software renderer: printed,
    not tested.
  - [x] 0.1 the studio flow (`node tools/playtest.mjs --only studio`; add
    `--trace-drag` or `--profile-drag` to see where a drag's time goes)
  - [x] 0.2 a running job reads true (header, Debt tile, debt card, loan row).
    The NOI tile still says "as a car park" because the engine still books the
    car park while the lot is a building site; that is an engine fault, to be
    fixed with the job screen (Phase 4), not papered over here.
  - [x] 0.3 the drawing is the building priced (`pnpm build-studio`, 1,916
    schemes on 50 lots). Cause: the footprint for a height was found by adding
    0.01 in floating point, so it could pass at 0.6500000001 and be kept as
    0.65, where a storey fewer fits: the desk drew 9 floors, the engine priced
    8 (135 of 16,387 schemes on 400 lots). One envelope now
    (`proforma.ts zoningEnvelope`), in whole percents.
  - [x] 0.4 Zoning tile: "at 13 floors · up to 15 if slimmer"
  - [x] 0.5 step editor labels fit
- [x] Phase 1 · 1.1 · 1.2 · 1.3 · 1.4. The bot checks each: the strip and
  Break ground on screen with the studio open, a receipt for a quality change,
  no use and no draft on a lot nothing is drawn on. A receipt names what the
  player changed, not what moved with it (the loan re-sizes with every change;
  the receipt says "Loan" only when the share asked for changed).
- [x] Phase 2
  - [x] 2.1 · 2.2 · 2.3 · 2.5 the Shape PR. The section draws every storey
    from the city's own measure (`RealCity.stackOn`), so a pyramid is a
    pyramid; step lines and tier sides drag on it; the forms are a row of
    pictures under it that try themselves on when pointed at; the presets, "Add
    a step" and the exact controls sit beside them; every handle takes the
    arrow keys. Found on the way: (a) a form or steps were only re-measured
    while the Look lever was open, so a roof drag with it shut priced the old
    shape: the studio now re-fits the design on every read
    (`StackEditor.tsx refit`, `Build.tsx useStudio`); (b) a preset pressed
    twice sized itself on the already-stepped building and shrank to "back 0
    ft": presets measure the building without steps, and a step of no depth is
    dropped (`presetOn`, `tidied`); (c) a form only pointed at could be kept by
    the next unrelated change: pointing is a `peek`, which `set` never pins;
    (d) forms that fill the lot were labelled "+32% floor area", which the
    engine never prices (`proforma.ts formKept` stops at the block's): the row
    says "same area". `pnpm build-studio` now draws 900 stepped schemes too.
  - [x] 2.4 the section and the 3D model stand side by side where the file is
    1,000 px wide or more (a 1,280 px window) and one under the other below
    that; the Section / 3D model toggle is gone. The model is the kept scheme:
    it holds while a handle is dragged and follows on release, stops its
    turntable while a drag is in hand, says "Raising the building…" until its
    first model stands, and lights the picked tier. To give the building the
    width, the drawing is now only the lot and its handles (420 wide, was 640);
    "zoning allows up to N floors" moved from the drawing to the legend.
- [x] Phase 3 · 3.1 · 3.2 · 3.3 · 3.4 (`pnpm study-evidence`). Under the months
  to let: every building of the scheme's uses that opened in the last five
  years, the month it opened and the share of it let today on its own roll
  (`comps.ts newBuildings`; one whose opening or roll the game does not hold is
  left out). Under the exit cap: the buildings on the city's sheet of sales,
  with the cap each buyer went in at (`saleComps`). Measured on the way: 34 of
  227 building deeds in a 30-month run were bought at a loss-making income, so
  the deed has no cap to read; those rows say "none · ran at a loss" and keep
  the price. The bank's own view stands beside "Worth when let" when it is what
  sized the loan (its appraisal, or the share it expects let 24 months after
  opening). The lease sheet of the scheme's largest use opens with the form.
  Distance moved under each address and the tables give way in the address
  column, so no sheet scrolls sideways in the 316 px card at 1366.
- [x] Phase 4
  - [x] 4.1 · 4.2 · 4.3 · 4.4 the job screen. A building site's file opens on
    its job. One read of a job (`file/job.ts jobRead`) feeds Deals' table and
    the file's job bench: money (budget, paid to the builder, equity in, loan
    drawn, interest reserve and contingency left, the last capital call), time
    (ground broke, delivers, the date first promised if it slipped, setbacks),
    people (contractor and its bid, the contract and who carries what, lender,
    rate hedge), space (build-to-suit, anchors, each pre-let). "The job in
    full" and its drawer tab are gone. The stage draws the building that was
    designed, in the studio's own section, filled to the share of the schedule
    behind it with the rest in outline, and the finished building in 3D beside
    it (`file/JobStage.tsx`): a pyramid rises as a pyramid. The calendar
    (`file/JobCalendar.tsx`) runs from the groundbreak to the day the takeout
    falls due, with today on it; the takeout's months are now named in the
    engine (`dev.ts MINI_PERM_IO_M`, `MINI_PERM_TERM_M`), no number moved.
    Found on the way: a contractor's bid can be under its direct cost, so the
    bench says "under" rather than a negative markup; and the studio bot had
    been skipping every check on steps without a word when $25M carried only
    three floors on a large lot: it now buys a smaller lot and fails if the
    scheme cannot step. `pnpm build-studio` checks the read, the marks and the
    stage on a job written out by hand.
  - [x] 4.5 a dated list of setbacks. The job keeps each one as it happens
    (`Development.setbackLog`: the month, the kind, what it cost, the part the
    contingency did not cover, the months it added), written at the four
    places a setback already happened (three in `dev.ts`, the contractor's
    failure in `contractors.ts`). A record only: no money, no draw, no firm
    reads it; `pnpm mechanism --check` unchanged. The bench lists them newest
    first under Time. A job begun before this has the count alone. A contract
    let above the estimate is on the list too (`contractors.ts awardPlayer`),
    and that showed a fault for the owner to rule on: the studio prices a job
    at the town's average contractor markup, the contract is then let at the
    job's own bid, and on a large job the gap is large (a 16-floor office
    priced near $23.5M was let $6.24M over the estimate, $5.19M of it onto the
    player's equity, in the first month). A developer has the contractor's
    price before the loan closes; the plan should quote the bid the job will
    win. **Fixed 2026-12-09** (`pnpm contract-price`): every plan runs the
    tender for its own job (`contractors.ts tenderQuote`) and is priced on the
    bid that wins it, the loan is sized on that budget, and the job signs with
    that builder at that bid the day ground breaks (`signContract`), for the
    player and for a rival firm alike. The studio names the builder and its
    bid under Contract and loan. A contractor that fails mid-job is still
    re-let, and that is still a setback.
    With the bid on the plan the size premium showed, and it had no limit:
    only the town's five builders bid, so a 260,000 sf job (half the town's
    construction workforce) drew 34-62% over direct cost. An out-of-town
    builder now bids every tender at overhead and profit plus the cost of
    crews living away (`contractors.ts OUT_OF_TOWN`, about 32% over direct
    cost, from the federal per diem and BLS construction pay); a job the
    locals are too booked for goes to it, and its crews are not the town's.
  - [x] a building site is not a car park. A lot kept its full car park income
    through the whole build, for the player and for a rival firm alike. Now a
    lot with ground broken on it books the tax and the insurance on the land
    and nothing else (`value.ts siteAtWork`, `lotStatementYr(rec, econ, site)`),
    one rule for both; the file's NOI tile and money card say so.
    `pnpm conserve` balanced.
- [x] Phase 5 (`pnpm said-did`, `pnpm build-studio`)
  - [x] 5.1 the study is kept with the job, then with the building. When
    ground breaks the engine stamps the job with what you said
    (`types.ts JobSaid` on `Development.said`: the plan's budget and
    programme, a copy of the study for the uses the scheme has, and your own
    pro forma on it). The day the building opens it files a record that
    outlives the deed (`GameState.builtRecords`: what was said, what the job
    cost with the unspent contingency handed back, the month it opened, the
    as-complete appraisal of that day). A record only. `pnpm said-did` walks
    one real job to its opening twice on one seed, with a study and without:
    the stamp is the plan's own, a later edit to the draft does not rewrite
    it, a save round-trips it, and both runs end on the same cash, loan and
    month to the dollar. The job bench shows the study under "What you said".
  - [x] 5.2 "You said, it did" on the file of a building you built
    (`file/said.ts saidDid`, `file/SaidDid.tsx`): cost against budget, months
    against programme, your rent against the leases signed (by feet, each use
    its own pair), 95% let against your months (off the deed's own quarterly
    record), your worth against the appraiser's figure today and on the day
    it opened. Every "did" is a figure the engine already holds; a pair with
    no answer yet says so ("nothing let yet", "0% after 6 months, 12 months
    of your time left"), and a job with no study shows cost and time alone.
    It reads live for as long as you hold the building; sold, the worth pair
    is the price it fetched.
  - [x] 5.3 your record as a builder on City → Record ("What you built"):
    every building, said against did, and from the second one the sums (all
    costs against all budgets, jobs late and months lost, rent by the feet
    let, lease-ups made on time, worth).
- [x] Phase 6 (`pnpm said-did`, `pnpm build-studio`)
  - [x] 6.1 converting a standing building is on the same studio
    (`file/Build.tsx ConvertBench`): the choice (apartments or mixed), what it
    does to the building, the same market study with its evidence, and the
    same strip pinned under it (total cost and months to convert, yield on
    cost and profit on your own figures, your cheque against what you have),
    with the same receipt after each change ("Use: Apartments → Mixed · cost
    +$30K · cheque +$13K"). The button is the strip's. The conversion job is
    stamped with the study like any other (`dev.ts`, a record only), so "What
    you said" and "You said, it did" cover conversions. `pnpm said-did` starts
    a real conversion and checks the stamp.
  - [x] 6.2 a product draws its site plan from above (`file/SitePlan.tsx`)
    in place of the sentence. It is the engine's own layout
    (`products.ts layoutProduct`, carried on the priced plan): the building,
    the car park, the truck court, the open ground and any land left over,
    each at its own area on a lot of the lot's area, every stall and every
    dock door counted out, each named with its figure. The areas and counts
    are to scale; the arrangement (bands across a lot drawn a little deeper
    than wide) is a diagram, and the drawing says so. `pnpm build-studio` checks
    525 layouts (all ten products across the lot sizes each takes): bands add
    up to the lot, each is the layout's area, stalls and doors match, and the
    studio draws the plan the engine priced.

All six phases are landed, and the contract price against the studio's
estimate (the finding under 4.5) is fixed.

## 8. One screen (2026-12-23)

The owner asked whether the desk was perfect: enjoyable, free and yet simple.
Five fresh testers scored it from pictures alone: 7, 6, 6, 6 and 6 out of 10.
What held it back, and what is there now:

| Was | Now |
| --- | --- |
| The building filled about 9% of the screen, the design cards began at its bottom edge | The building fills the middle; the drawing and the cards stand on its left, the money and Break ground on its right. Nothing on the desk scrolls the page (`file.css` "pf-room", `PropertyFile.tsx` `room`) |
| No way back from a change | Undo and Redo, by button and by Ctrl+Z and Ctrl+Y, for every change since the lot was opened (`Build.tsx` `trails`) |
| Figures blanked, jumped or read $0 while the engine worked | The last figures stay, dimmed, until the new ones are whole (`scheme.ts` `waiting`, `holdScheme`). A new scheme's price waits for the lender it starts with |
| The camera never moved | It goes to the part being chosen: street front, wall or roof (`Look`) |
| A tight market study form | A row a question, today's figure beside each box, one button that fills them all |
| The loan slider under the lenders, gone while dragged | First in its card, and it stays |
| Landmarks as names | Picture cards, and the ones a taller roof would reach (looks only: the desk prices no height that is not drawn) |
| Drawing your own steps put a plain wall in place of the design | The design wears the steps: its own walls, cornices and terraces on every step (`mason/src/stack.rs`, `masonDesign.ts` `drawsForm`). A form it is not made for says "plain wall" on its card |
| Three color sets a design | Six materials a design, Glass bank five (`mason/mats`), and the town wears them, the bold ones rarely |
| Breaking ground: a notice and a page of figures | "You broke ground today", the building beside its calendar, and the way to watch it rise |

Five fresh testers with the same rules and the same tasks scored the page with
all this 7, 7, 7, 7 and 7. What still holds it back, in their words: the
building stands on an empty grey floor (its real street is being built as a
change of its own), "Street view" looks down from above, and the money side is
written for bankers.

Rules kept: no verdicts, no target, height by dragging alone, one lever open at
a time, no use picked on a fresh lot, looks priced as the plain block.
