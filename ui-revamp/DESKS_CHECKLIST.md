# Desks checklist: every action and figure on the old property desks

Purpose: a literal inventory of every action and every figure the old (Classic) property desks show for a deed, so the desk redesign loses nothing.
Each line is a checkbox: tick it when the new design carries it, or when the owner has agreed to drop it.

- Date: 2026-12-02
- Commit read: `4bb3d5f` (`origin/main`, 0 commits behind)
- Read in full: `ParcelDesk.tsx` (2,065 lines), `PropertyDesks.tsx` (994), `PropertyOverview.tsx` (567), plus every sub-component those render (listed under "Shared pieces").
- Em dashes appear below only inside verbatim quoted labels copied from the code.

## Reading the entries

- **A** = action (anything clickable or typeable). **F** = figure (number, date, data label, chart, table column). **N** = notice, warning or empty state (verbatim text).
- `{usd}`, `{sf}`, `{month}` and so on are values the code fills in. Everything else in quotes is verbatim.
- A segmented control or chip row is one checkbox, with every button label listed.
- Store actions are all on `useStore.getState()` (file `src/state/store.ts`); only the action name is given.
- File codes (all under `broadway-and-wall/src/`):

| Code | File |
|---|---|
| PD | `ui/panels/ParcelDesk.tsx` |
| PDS | `ui/panels/PropertyDesks.tsx` |
| PO | `ui/panels/PropertyOverview.tsx` |
| PF | `ui/panels/file/PropertyFile.tsx` |
| PP | `ui/panels/PropertyPage.tsx` (the Classic page that hosts the same desks) |
| AD | `ui/panels/AcquireDesk.tsx` |
| RD | `ui/panels/RefiDesk.tsx` |
| DD | `ui/panels/DevelopDesk.tsx` |
| BD | `ui/next/BuildDesk.tsx` |
| PLD | `ui/next/PlatDesk.tsx` |
| SL | `ui/panels/StackingList.tsx` |
| OC | `ui/panels/OpsChoices.tsx` |
| AN | `ui/panels/AskNudge.tsx` |
| SH | `ui/panels/shared.tsx` |
| SC | `ui/panels/SaleConfirm.tsx` |
| VB | `ui/panels/ValueBridge.tsx` |
| FS | `ui/panels/FundSplit.tsx` |
| IV | `ui/panels/IndustriesView.tsx` |
| GC | `ui/panels/GlanceCard.tsx` |

## How the tabs are chosen

**Which file opens** (`ui/panels/file/PropertyFileSwitch.tsx:11-31`)
- The new property file (`PropertyFile`) draws only a deed you own that is not a house, and only when file mode is "new". Everything else (a building you do not own, a house, Classic mode) opens the Classic `PropertyPage`.
- Both files host the same desks: `<ParcelPanel embedded tab={...} memo={built} />` (PF:919, PP:384).

**The six desk buttons in the new file** (PF:250-257). `f.built` = class is not land, floor area > 0, and the deed is not ground-leased (`ui/panels/file/read.ts:163`).

| Button label | Shown when | Opens drawer tab | What renders |
|---|---|---|---|
| "Rent roll & ops" | `f.built` only | `leasing` | ParcelPanel sections `on("leasing")` and `on("ops")` (the old Operations tab is merged in, PD:503-505) |
| "Money" | always | `money` | `AssetHistory` (PF:904) then ParcelPanel `money` sections |
| "Sell" (reads "Sale · bids" when `f.h.sale`) | always | `deal` | ParcelPanel `deal` sections for an owner: `SaleSection`, `StakeSection`, `LeaseholdSection` |
| "Convert / build" (reads "Build" when not built) | always | `build` | ParcelPanel `build` sections: Construction, `DevelopSection`, `ReuseSection` |
| "Site" (reads "Land desk" when not built) | always | `summary` | ParcelPanel `summary` sections (land desk, assembly, zoning, adjoining lots) |
| "History" | always | `history` | The deed timeline, drawn by `DeskDrawer` itself (PF:905-917) |

**Drawer tab strip** (PF:888-900). Built: "Rent roll & operations", "Money & debt", "Sell", "Build & convert", "Site & neighbours", "Deed history". Not built: "Land desk", "Build & convert", "Money & debt", "Sell", "Deed history". Close: "×" (PF:901), click on the backdrop (PF:891), Escape (PF:127-141).

**Other doors into the drawer**: a named tab in `store.propertyTab` (PF:109-114; "ops" opens `leasing`; a request for "summary" is ignored, PF:112); the file's "moves" (`read.ts:385-467`, for example "Open the debt desk"); buttons on the Inspector and Debt card (PF:431, 588, 633, 664, 787, 797).

**Which sections show inside a tab** (ParcelPanelInner, PD:421-1765)
- Owned standing building (`isBuilt`, PD:479): all six tabs have content. On `summary` the drawer passes `memo`, so the facts grid, Neighbourhood and Position blocks are hidden (`memoed`, PD:501); in Classic the `PropertyMemo` replaces them (PP:382).
- Vacant land you own: no Rent roll tab. `summary` shows the facts grid, land read, Neighbourhood, Land desk, Position. `build` shows the Build desk. `money` shows only "Borrow against it" (or Debt if it has a loan). `deal` shows Sell only (no JV stake, no land sale-leaseback: both need `isBuilt`, PD:1709-1710).
- Farm tract you own (`rec.ag`): `summary` adds the Land development card (PD:574); `build` shows the Plat desk (DD:98) or an AG notice (DD:99-105); the zoning Land desk is hidden (PDS:722).
- Plat lot (`rec.homeLot`): `summary` adds the Lots card (PD:575).
- Site under construction (`game.developments[bbl]`): `build` shows the Construction block only; Build desk and Adaptive reuse are hidden (PD:1537-1540). On `summary` the assembly card and the Developable card are hidden (PD:585-587). On `money` "Borrow against it" is hidden (PD:1307).
- Ground-leased deed (leased fee): not `f.built`, so it gets the land tab set. `money` shows the ground-rent cash statement (PD:1164). `summary` shows "Ground-leased · leased fee" (PDS:744-782) and "Lessee improvement" (PD:1011). `build` renders nothing from ParcelPanel (needs class land and no ground lease, PD:1537-1538, or `isBuilt`, PD:1540).
- Building under gut renovation (`renovating`, PD:480): Who is looking, Minimum lease size, Leasing desk, Vacate, Management and the monthly cash statement are all hidden (PD:1154-1155, 1183, 1549, 1558, 1562).
- A building you do not own: Classic only. Tabs "Overview", "Acquire", "Deed history" (PP:117-131). The `deal` tab shows the buy desks (see "Other").
- Classic tab rules for an owner (PP:117-131): "Rent roll & ops" needs owned and built; "Money" needs owned; "Convert / Build" needs owned and one of: leased fee, land, under construction, an owned neighbour, or not multifamily; "Deed history" needs at least one timeline event.
- Map card (no tab, PD:497): the glance card plus, when not owned, the buy desk. `on(t)` is true only for `deal` on a deed you do not own (PD:503-505).
- A default (`game.workouts[bbl]`) is not a tab: `WorkoutDesk` sits above the tabs in both files (PF:206, PP:291).

---

## 1. Rent roll & ops


**Redone 2026-12-03 (new file only; the classic file is unchanged).** Every action and figure below is now on the page itself, behind the answers across the top (`src/ui/panels/file/Bench.tsx`, concept in `DESKS_CONCEPT.md`):

| Old section | Where it is now |
|---|---|
| Vacant floors, Hold / Release | "How full is it?" → Empty floors |
| Rent roll rows | The building, the roster "Who is here", the lease calendar; one tenant's detail on the tenant card (click its block) |
| Rent by tenant industry, sales to | "What does it earn?" → Who pays the rent |
| Who is looking | "How full is it?" → Asking rent (tours, firms looking), and the empty-space card |
| Minimum lease size | "How full is it?" → Smallest lease |
| Spec suites | "How full is it?" → Ready-built suites |
| Early renewal | "Rent against the market?" → Early renewals (and each tenant's card) |
| Vacate (stop leasing, buy out, demolish) | "How full is it?" → Empty the building. The demolition order is a step inside it, not a pop-up |
| Asking rent, per use | "How full is it?" and "Rent against the market?" → Asking rent |
| Auto-answer, legacy fit-out cap | "How full is it?" → Letters of intent |
| Listing broker | "How full is it?" → Listing broker |
| Service | "What does it earn?" → Service |
| Capital plan, building score | "Building and place?" → Capital plan, and the line under the levers |
| One-off programmes | "Building and place?" → One-off works |
| Gut renovation | "Building and place?" → Gut renovation |

Dropped on purpose, with the reason:
- Typing the minimum lease size and its two clickable marks: the slider steps in the same 500 sf.
- The 5-row and 8-row limits on the early-renewal and buyout tables: every row shows.
- The "−5% / −1% / +1% / +5%" ask buttons: a slider with one-point steps does the same and shows the result before it is set.

Changed on purpose: a setting is picked first and applied with one button, with what it does shown in between. The old buttons applied on the first click.

Renders: `ParcelPanel embedded tab="leasing"` (PF:919) → ParcelPanelInner sections gated `on("leasing")` and `on("ops")`, PD:1038-1155 and PD:1549-1658, plus the demolition modal PD:1665-1699. Order on the page: Vacant floors (SL:10-111), Rent roll (PD:1041-1152, with `RentExposure` IV:195-225), Who is looking (`LettingOdds` PDS:335-371), Minimum lease size (`MinDealSize` PDS:286-326), Leasing desk (`LeasingDesk` PDS:373-467), Vacate (`VacantPossession` AD:51-131), Management (PD:1562-1658, with `AskNudge` AN:11-35, `LegacyTiCapRow` PD:2054-2065, `OpsChoices` OC:21-94). All sections need an owned deed; all except Vacant floors and Rent roll also need `isBuilt && !renovating`.

### Actions

- [x] **A** "Hold" / "Release" (one per vacant floor block; tooltip "Keep these floors whole for a block user") · pins or releases a contiguity hold on those floors · `setPlanRow({ bbl }, { holdBlocks })` · commercial building, leasing plan live (`planIsLive(game)`), row is vacant · SL:81-99
- [x] **A** Tenant name (link, tooltip "{name}: books") · opens the tenant's business sheet · `openBiz(t.fid)` · tenant has a firm id · PD:1087, `ui/BizSheet.tsx:37-45`
- [x] **A** Industry name links in "Rent by tenant industry" (up to 3) · opens that industry · `goIndustry(key)` (`ui/BizSheet.tsx`) · rent exposure has data · IV:208
- [x] **A** "Why?" beside each industry (up to 3) · opens the cause chain · `WhyButton id={industryWhy(game, key)}` · same · IV:209
- [x] **A** Buyer industry links in "Rent rests on tenants' sales to" (up to 3) · opens that industry · `goIndustry(key)` · buyer is an industry (`f.ind`) · IV:217
- [x] **A** "Why?" beside each buyer (up to 3) · cause chain · `WhyButton id={industryWhy(...)}` or `whyLatest(game, "town", 3)` · same · IV:218
- [x] **A** Slider "Minimum new lease" (0 to largest leg rounded to 500, step 500; value is also typeable; marks "any" and "{sf}" are clickable) · sets the smallest new lease the building signs · `minLease(bbl, v)` after a 350 ms pause · not ground-leased, has a non-apartment leasable use, largest leg ≥ 2,000 sf · PDS:310-323, write at PDS:295-299
- [x] **A** Range slider under "{use} fit-out · {sf} vacant" (800 to vacant sf, step 100; no label of its own) · sizes the spec suite · local state `setSize` · no spec suite yet and `specSuiteQuote` returns a quote · PDS:422-424
- [x] **A** "Pre-build {sf} for {usd}" · builds spec suites · `prebuild(bbl, leg.u, q.sf)` · same · PDS:433-435
- [x] **A** "extend" (one per row, up to 5) · blend and extend that lease · `extendLease(bbl, e.idx)` · `blendExtendQuote` returns a quote for the tenant · PDS:455
- [x] **A** "Stop leasing" / "Resume leasing" (tooltip "No new leases or renewals; roll expires." / "Resume new leases and renewals next month") · toggles the leasing hold · `holdLeasing(bbl, !h.leasingHold)` · always in Vacate · AD:86-92
- [x] **A** "Buy out all leases · {usd}" (tooltip "Remaining rent on all leases + {n}% premium") · pays every tenant to leave · `buyOutLeases(bbl)` · occupied and cost > 0; disabled when cost > cash + line (`spendable(game, parcels).total`) · AD:93-99
- [x] **A** "Demolish · {usd}" (tooltip "Clear to vacant land." or "{n}% occupied; must be under 20% to demolish.") · opens the demolition order · `onRaze` → `setRazeAsk(selectedBBL)` · disabled unless physical occupancy < 20% · AD:100-109, PD:1559
- [x] **A** Demolition order "Demolish · {usd}" (tooltip "Exceeds cash + line." when short) · razes the building · `raze(selectedBBL)` · disabled when cost > `fundableNow` · PD:1684-1691
- [x] **A** Demolition order "Cancel" · closes the order · `setRazeAsk(null)` · PD:1692
- [x] **A** Demolition order "Why?" on "Cleared land value" · cause chain · `WhyButton id={landWhy(game)}` · PD:1679
- [x] **A** Asking, all uses: "−5%", "−1%", "Market", "+1%", "+5%" (5 buttons) · moves the asking rent against market · `stance(selectedBBL, v)` · Management shown · PD:1588, AN:17-27
- [x] **A** "Auto-answer" / "Auto-answer ✓" (tooltip "Auto-respond to LOIs at the asking setting. Same commissions." / "Auto-responding to LOIs at the asking setting. Click to disable.") · toggles auto-leasing · `autoLease(selectedBBL, !holding.autoLease)` · PD:1589-1598
- [x] **A** Asking, per use (one row per use, labelled with the class name): "−5%", "−1%", "Market", "+1%", "+5%" · sets one use's ask · `stance(selectedBBL, v, u)` · mixed-use only (more than one use) · PD:1603-1608
- [x] **A** "Clear" (beside "Building TI cap …") · removes the legacy per-building fit-out cap · `autoTiCap(bbl, undefined)` · auto-answer on and `autoTiCapToday(game, h)` is set · PD:1611, PD:2062
- [x] **A** Service: "Lean", "Market", "Institutional" (3 buttons; tooltip is the level's blurb + " — three years to matter, three years to undo" + net cost) · sets the service level · `ops(bbl, { service })` · OC:50-60
- [x] **A** Capital plan: "Defer", "Fund", "Reposition" (3 buttons; tooltip is the blurb + yearly reserve) · sets the capital plan · `ops(bbl, { plan })` · OC:69-78
- [x] **A** One-off programmes: "Lobby refresh · {usd}", "Systems & HVAC · {usd}", "Facade program · {usd}" (prefix "✓ " when done, "⏳ " when running; tooltip "{blurb} · {n} months") · starts a programme · `program(selectedBBL, p.id)` · disabled when that one is done or any programme is running · PD:1620-1635 (list `PROGRAMS`, `engine/dev.ts:3446`)
- [x] **A** "Hire listing broker · 6% at signing" / "✓ Listing broker · 6%" (tooltip "~45% more tours while vacant. No retainer. 6% of term base rent at signing (vs 4% new / 2% renewal in-house).") · toggles the broker · `broker(selectedBBL, !holding.broker)` · commercial and more than 500 sf vacant · PD:1637-1649
- [x] **A** "Gut renovation · {usd} · 6 mo" · starts a gut renovation · `renovate(selectedBBL)` · condition is not "good" · PD:1650-1656

### Figures

Vacant floors (SL:66-109; commercial only; hidden when no vacant block)
- [x] **F** Heading "Vacant floors" and table columns "Floors", "Occupant", "Space" · SL:67-73
- [x] **F** Floors "Fl {n}" or "Fl {a}–{b}" · `blocksOf(rec, holding)` or `holding.blocks` · SL:55
- [x] **F** Occupant "Vacant · {kind}" or "Vacant · {kind} · HELD" · block kind; held from `game.leasingPlan.sheet.byBbl[bbl].holdBlocks` · SL:51-56
- [x] **F** Space "{sf}" plus " · {n} mo dark" · block sf; `holding.darkMs` · SL:57

Rent roll (PD:1041-1152; commercial with at least one lease)
- [x] **F** Heading "Rent roll · {sf} of {sf} rentable commercial" · leased sf (`holding.tenants`) over `useRentableSf` summed on non-apartment uses · PD:1043
- [x] **F** "Rent by tenant industry: {n}% {industry}" (top 3) · `rentExposure(game, holding).byInd` · IV:205-211
- [x] **F** "Rent rests on tenants' sales to: {n}% {buyer}" (top 3) and " · of the {n}% of rent with books" · `rentExposure(...).byBuyer`, `.covered`, `.rentYr` · IV:213-221
- [x] **F** Group row per use: "{use} · {sf} rentable" and "${n}/sf market here" · `useRentableSf`, `useRentPsfYr(rec, econ, holding.condition, u, holding.condIdx)` · group hidden when no tenants and the use is under 400 sf · PD:1052-1061
- [x] **F** Tenant row: name; credit grade · `CREDIT_LABEL[t.credit]` · PD:1087
- [x] **F** Tenant row: " · since {year}" · `t.startM`, shown after 5 years · PD:1088
- [x] **F** Tenant row: "Fl {n}" or "Fl {a}–{b}" · `t.floorLo`, `t.floorHi` (`assignTenantFloors`) · PD:1091
- [x] **F** Tenant row: "{sf} · ${rent} {G|NNN…} · exp {month} · {term left}" · `t.sf`, `t.rentPsf`, `recoveryOf(t)`, `t.endM`, `termLeft` · PD:1092-1093
- [x] **F** Tenant row: " · growing · needs {n}× space" · `t.staff > 1.30` · PD:1096
- [x] **F** Tenant row: " · shrinking · using {n}× leased space" · `t.staff < 0.78` · PD:1097
- [x] **F** Tenant row: " · {n}% renewal odds · {reason}" · `renewalIntent(game, rec, holding, t, parcels)`; only when the lease ends within 24 months; warns under 50% · PD:1099
- [x] **F** Apartments group row: "apartments · {sf}" and "{n}% let · ${n}/sf market here" · `useSf(rec, "multifamily")`, `holding.occ`, `useRentPsfYr(... "multifamily")` · mixed building with flats · PD:1106-1113
- [x] **F** "In make-ready": "{sf} · showable {month}" · `notReadySf(holding, month)`, `holding.makeReady[].readyM` · PD:1114-1121
- [x] **F** "Vacant": "{sf}" · `vacantSf` less make-ready less unlettable; shown above 500 sf · PD:1133-1138
- [x] **F** "Unlettable remainder": "{sf} · below minimum suite; leasable only to adjacent tenant" · `unlettableRemainderSf(rec, holding)` · PD:1139-1146

Who is looking (PDS:335-371; hidden when leasing is stopped or no use has more than 1,500 sf vacant)
- [x] **F** "Tours, last 12 months" · `h.tourLog` · red at 0 · PDS:350
- [x] **F** Section label per use (`SECTOR_LABEL`) · only with more than one vacant use · PDS:358-360
- [x] **F** "Vacant": "{sf}" · `useVacantSf(rec, h, use, month)` · PDS:362
- [x] **F** "Firms looking in town": "{n} · {sf} between them" · `lookingFor(game, use)` · PDS:363
- [x] **F** "Ask vs market": "{ask} vs {market}" · `managedRentPsfYr` vs `useRentPsfYr`; red when ask > market × 1.04 · PDS:364

Minimum lease size (PDS:308-325)
- [x] **F** Slider read-out "{sf} and up" or "any size · building minimum {sf}" · `h.minLeaseSf`, `minLettableSf(rec, u)` · PDS:318

Leasing desk (PDS:402-466; hidden when there is no spec suite, no spec quote and no early renewal)
- [x] **F** "Pre-built space": "{sf} of {use}" · `h.specSuites` · PDS:407
- [x] **F** "Status": "Turnkey · touring" or "Ready": "{month}" · `spec.readyM` · PDS:408-409
- [x] **F** Sub-heading "Spec suites"; "{use} fit-out · {sf} vacant"; chosen size "{sf}" · `leasableUses`, `useVacantSf`, `specSuiteQuote(...).sf` · PDS:416-421
- [x] **F** "Cost now": {usd} · `specSuiteQuote(...).cost` · PDS:427
- [x] **F** "Ready": {month} · `specSuiteQuote(...).readyM` · PDS:428
- [x] **F** "Early renewal" table columns "Tenant", "Leased", "Rent now", "Market", "They'll take", "Adds" · `blendExtendQuote(game, rec, h, i)`: `name`, `h.tenants[idx].sf`, `current`, `market`, `newRent` (red when below current), `addM / 12` yrs · top 5 by rent over market · PDS:441-459

Vacate (AD:72-130)
- [x] **F** "Leasing": "STOPPED · no new leases or renewals" or "Open" · `h.leasingHold` · AD:75
- [x] **F** "Occupied": "{n}%" · `physicalOcc(rec, h)` · AD:76
- [x] **F** "In place": "{n} lease(s) · {sf} leased apartments" · `buyoutQuote(game, bbl).tenants`; flats sf = `useSf × h.occ` · occupied · AD:77
- [x] **F** "Last lease expiry": {month} · latest `t.endM` · occupied with tenants · AD:78-80
- [x] **F** "Lease buyout cost": {usd} · `buyoutQuote(...).cost` + flats at `BUYOUT_PREMIUM` · occupied · AD:81
- [x] **F** "Demolition": {usd} · `demolitionCost(rec, game)` · AD:82
- [x] **F** "Total to vacant land": {usd} · buyout + demolition; red when above cash + line · occupied · AD:83
- [x] **F** Buyout table columns "Tenant", "Left", "Rent / yr", "Buyout" · `buyoutQuote(...).rows` (`name`, `monthsLeft`, `annual`, `cost`), first 8 · AD:111-125

Management (PD:1563-1657)
- [x] **F** "Asking rent" (or "Asking · {class}" per use): "${n} /sf new leases" · `currentAskPsfYr(rec, econ, holding, u)`; flats read "${n} /sf on turnover" from `flatsMarkPsf` · PD:1573-1580
- [x] **F** Ask setting read-out "Market" / "+{n}%" / "−{n}%" · `askPctOfStance(holding.stance)`; per use `stanceOf(holding, u)` · AN:12-32, PD:1588, 1606
- [x] **F** Auto-answer rule sentence + " Concession limit: Leasing page." · `autoLeaseRule(game, holding)` · auto-answer on · PD:1612-1614
- [x] **F** "Building TI cap ${n}/sf/lease yr (plus firm limit)" · `autoTiCapToday(game, h)` · legacy saves only · PD:2061
- [x] **F** Service buttons: cost tag "now" / "same" / "+{usd}/yr" / "−{usd}/yr" on each · `holdingNOIYr` with the setting swapped · OC:59, OC:8-12
- [x] **F** Service read-out "tenants read it as {n} of 100" · `h.svcIdx` (default `SVC_START`) · OC:64
- [x] **F** Capital plan buttons: cost tag per option · `capPlanBillMo(gav, wear, mult) × 12` · OC:77
- [x] **F** Capital plan read-out "condition {n} of 100 ({word}) · {usd}/yr" · `h.condIdx`, `h.condition`, plan bill · OC:82
- [x] **F** "Building score": "{score} · Class {grade} — {tier} bones {n}/40 · condition {n}/35 · against the city's stock {n}/25" · `buildingScore(rec, h, game)`, `buildTier(rec.buildSpec).label` · OC:84-90
- [x] **F** Sub-heading "One-off programmes"; each cost · `programCost(rec, game, p)`; done from `holding.programsDone`, running from `holding.program` · PD:1618-1634
- [x] **F** Gut renovation cost · `renovationCost(rec, game.econ)`; the "6 mo" is a literal · PD:1653

Demolition order modal (PD:1665-1699)
- [x] **F** "Demolition order" · {address} · "{use} · {sf} · {n} fl · built {year}. Reverts to vacant land. All leases terminate. Irreversible." · `rec` · PD:1671-1676
- [x] **F** "Demolition cost": {usd} · `demolitionCost(rec, game)`; red when above cash + line · PD:1678
- [x] **F** "Cleared land value": {usd} · `landValue(rec, game.econ)` · PD:1679
- [x] **F** "Buildable envelope": "{sf} at {n} FAR" · lot area × max FAR · `farMax > 0` · PD:1680
- [x] **F** "Cash and line": {usd} · `fundableNow(game, parcels)` · PD:1681

### Notices

- [x] **N** "growing · needs {n}× space · no room, likely to relocate" · tenant outgrown and expansion room below the smallest lettable suite (`supportableOcc`, `minLettableSf`) · PD:1095
- [x] **N** "strained" · `t.strainedM` within 24 months · PD:1098
- [x] **N** Minimum lease hint: "Prospects under {sf} declined; smaller pool, longer vacancy. Renewals, expansions and full-vacancy deals exempt." or "No minimum. A floor keeps large blocks; smaller tenant pool." · PDS:320-322
- [x] **N** "Turnkey: ~2× tours, ~+5% rent, minimal TI. Cost sunk if unleased." · spec quote shown · PDS:430-432
- [x] **N** "Blend and extend: lower rent now for added term (WALT)." · early renewals shown · PDS:460-462
- [x] **N** "Short {usd} (cash + line)." · buyout cost above purse · AD:126-128
- [x] **N** "Site cleared same month." · demolition order · PD:1695
- [x] **N** "Cash + line {usd} · need {usd}" (`ShortBy`) · demolition order when short · PD:1693, SH:415-424

---

## 2. Money

Renders: `AssetHistory` (PF:904; PDS:89-140) then `ParcelPanel embedded tab="money"`: ground-lease cash statement PD:1164-1181, monthly cash statement PD:1183-1214, Debt PD:1216-1294 with `PaydownRow` PD:1816-1854, and `RefiSection` (RD:23-475) at PD:1298-1300 (has a loan) or under "Borrow against it · owned free and clear" at PD:1307-1312 (no loan, not ground-leased, not under construction).

### Actions

- [ ] **A** "Pay off · {usd}" (tooltip: the JV consent reason, or "Pledged to credit facility; release first.", or "Payoff {usd}", or "{usd} + {usd} prepayment penalty") · retires the loan · `payOffLoan(selectedBBL)` · has a loan; disabled when pledged to the facility, a JV partner must consent (`consentFor(game, holding, "debt")`), or `fundableNow` < payoff · PD:1253-1266
- [ ] **A** "Buy rate cap · {usd}" (tooltip "Base rate cap {n}% · 3 yrs") · buys a cap · `rateCap(selectedBBL)` · floating loan with no cap · PD:1276-1284
- [ ] **A** Amount box (placeholder "amount") · types a paydown · local state · loan not pledged to the facility and balance > $1,000 · PD:1833-1836 (gate PD:1286)
- [ ] **A** "Cure · {usd}" (tooltip "Paydown to restore covenant compliance") · fills the box with the cure amount · local; amount from `equityCureNeed(rec, game, h, parcels)` · cure > 0 · PD:1837-1841
- [ ] **A** "10%" · fills the box with 10% of balance · PD:1842
- [ ] **A** "25%" · fills the box with 25% of balance · PD:1843
- [ ] **A** "Pay down · {usd}" (tooltip: JV reason, or "Must be below balance; use Pay off for full.", or "Needs {usd} cash") · pays down principal · `paydownLoan(bbl, amt)` · disabled when amount invalid, amount + penalty > cash, or JV consent needed · PD:1844-1850
- [ ] **A** "Buy 3-yr cap · {usd}" (beside "Floating rate · no cap") · same action as above · `rateCap(bbl)` · floating loan with no cap · RD:126-133
- [ ] **A** "Show all" / "Fundable only" · shows or hides lenders that will not quote · local `setShowAllQuotes` · some lenders not quoting · RD:135-145
- [ ] **A** "Take private · {usd}" (per private bridge quote) · takes the private loan · `acceptPrivateBorrowQuote(pq.id)` · `game.privateBorrowQuotes` has one for this deed · RD:74-76, RD:174-176
- [ ] **A** "Pass" (per private bridge quote) · declines it · `declinePrivateBorrowQuote(pq.id)` · same · RD:77, RD:177
- [ ] **A** "Place mezz · {usd}" · adds a second lien · `placeMezz(bbl)` · `mezzQuote(...).available`; disabled when JV consent needed · RD:191-193
- [ ] **A** Lender quotes table row (click, Enter or Space) · picks the lender whose terms the rest of the desk shows · local `setProduct(x.id)` · only rows that are available with a loan > 0 · RD:223-241
- [ ] **A** "Why?" on the "Lender" row · cause chain for the rate · `WhyButton id={loanWhy(game, q.lender)}` · RD:287-288
- [ ] **A** Slider "Loan amount" (0 to 1 of the lender's maximum, step 0.02; marks "half", "80%", "max" are clickable) · sets how much to draw · local `setLev` · RD:344-356
- [ ] **A** "Refinance · take {usd}" / "Refinance · pay in {usd}" · closes the new loan · `refi(bbl, picked, lev)` · disabled when proceeds < $100,000 or the lender is unavailable · RD:463-470
- [ ] **A** Chart hover read-out on the three track-record charts · shows the value at a month · `LineChart` (`ui/Chart.tsx`, `xAt` prop) · PDS:123-136

### Figures

Track record (PDS:113-138; needs at least two quarterly rows in `h.hist`)
- [ ] **F** Heading "Track record · {n} yrs" · span of `h.hist` · PDS:115
- [ ] **F** "Occupancy": "{n}% · ±{n}pp since purchase" · `h.hist[][1] / 10`; red when down more than 5 points · PDS:117
- [ ] **F** "In-place rent": "${n}/sf · ±{n}% · ±{n}%/yr" · `h.hist[][2] / 100` · PDS:118
- [ ] **F** "NOI": "{usd}/yr" · `h.hist[][3]` · PDS:119
- [ ] **F** Chart "Occupancy · %" (series "Occupied") · PDS:122-126
- [ ] **F** Chart "In-place rent · $/sf/yr" (series "In place") · PDS:127-131
- [ ] **F** Chart "NOI · $/yr" (series "NOI", zero-based) · PDS:132-136

Cash statement, ground-leased deed (PD:1164-1181; `holding.groundLeased` and `game.groundLeases[bbl]`)
- [ ] **F** Heading "Cash statement · monthly" · PD:1171
- [ ] **F** "Ground rent": {usd} · `gl.rentYr / 12` · PD:1173
- [ ] **F** "Property tax / opex": "$0 · lessee pays" · literal · PD:1174
- [ ] **F** "NOI / mo": {usd} · same as ground rent · PD:1175
- [ ] **F** "Debt service / mo": −{usd} · `holding.loan.monthlyPmt` · payment > 0 · PD:1176
- [ ] **F** "Cash flow / mo": {usd} · rent less payment · PD:1177

Cash statement, standing building (PD:1183-1214; `isBuilt && !renovating`; all from `operatingStatement(rec, game.econ, holding, game.month)` ÷ 12)
- [ ] **F** "Scheduled rent" (apartments: "Rent collections") · `os.baseRent + os.freeRent` · PD:1193
- [ ] **F** "Free rent": −{usd} · `os.freeRent` > 0 · PD:1194
- [ ] **F** "Expense recoveries" · `os.recoveredOpex + os.recoveredTax` · not apartments · PD:1195
- [ ] **F** "Revenue" · `os.egi` · PD:1196
- [ ] **F** "Operating expenses": −{usd} · `os.opex` · PD:1197
- [ ] **F** "Management fee": −{usd} · `os.mgmt` · PD:1202
- [ ] **F** "Replacement reserve": −{usd} · `os.reserve` · apartments only · PD:1203-1205
- [ ] **F** "Property tax": −{usd} · `os.tax` · PD:1206
- [ ] **F** "Ground rent": −{usd} (tooltip "Paid to {holder} (sale-leaseback)") · `os.groundRent` > 0, `holding.groundRentOut.holder` · PD:1207
- [ ] **F** "NOI / mo" · `os.noi` · PD:1208
- [ ] **F** "Debt service / mo": −{usd} · `holding.loan.monthlyPmt` · payment > 0 · PD:1209
- [ ] **F** "Cash flow / mo" · NOI/12 less payment · PD:1210

Debt (PD:1216-1244; `holding.loan`)
- [ ] **F** "Balance": {usd} · `loan.balance` · PD:1220
- [ ] **F** "Coupon": "{n}% (floating)" or "(fixed)" · `loan.ratePct`, `loan.floating ?? loan.product === "float"` · PD:1221
- [ ] **F** "Holder": {name} · `loan.holder` · when set · PD:1222
- [ ] **F** "Interest-only": "until {month}" · `loan.ioUntilM` · while in the IO period · PD:1223
- [ ] **F** "Debt service / yr": {usd} · `loan.monthlyPmt × 12` · PD:1224
- [ ] **F** "Lease-up reserve": "{usd} undrawn · TI, LC, debt service shortfall" · `loan.leaseUpRoom` > 0 and not fund-owned · PD:1225-1230
- [ ] **F** "Balloon": {month} · `loan.maturityM` · PD:1231
- [ ] **F** "Mezz": "{usd} @ {n}% · {holder or "Cordage"} · due {month}" · `holding.mezz` with balance > 0 · PD:1232-1238
- [ ] **F** "DSCR (last 12 months)": "{n} (min {n}, tested each quarter end)" · `dscr(rec, game, holding)`, `loan.minDSCR`; red below the minimum · PD:1239
- [ ] **F** "LTV": "{n}% (covenant {n}%)" or "{n}% (no LTV test)" · `ltv(rec, game, holding, parcels)`, `ltvTested(loan)`, `loan.maxLTV` · PD:1240-1242
- [ ] **F** "Rate cap": "base rate ≤ {n}% until {month}" · `loan.cap.strike`, `loan.cap.expiresM` · PD:1243
- [ ] **F** Payoff amount on the button · `payOffDue(loan, month, econ).due` (`.balance`, `.penalty` in the tooltip) · PD:1247-1265
- [ ] **F** Rate cap cost and strike · `rateCapCost(loan)`, `capStrikeFor(game, loan)` · PD:1279-1282
- [ ] **F** Paydown total on the button and "incl. {usd} prepayment penalty" · `prepayPenalty({ ...loan, balance: amt }, month, econ)` · PD:1849-1851

Refinance desk (RD:122-474)
- [ ] **F** Heading "Refinance"; when unlevered the wrapper heading "Borrow against it · owned free and clear" · PD:1309, RD:124
- [ ] **F** "{n} of {m} lenders quoting" · `refiQuotes(game, parcels, bbl).quotes` · RD:137
- [ ] **F** "Appraisal {usd} · payoff {usd}" · `refiQuotes(...).value`, `.payoff` · RD:146
- [ ] **F** "Yield maintenance: {usd}" or "Prepayment penalty: {usd}" · `breakCost` = `prepayPenalty` on loan and mezz · RD:147-153
- [ ] **F** Private bridge card: "{lender} · private bridge · {usd} at {n}%, {n} pts, {n} mo · {n}% LTV as-is"; reason line; "Net after payoff and points: ±{usd} · lapses {month}" · `game.privateBorrowQuotes[]` (`principal`, `ratePct`, `points`, `termM`, `ltv`, `why`, `expiresM`) · RD:156-181
- [ ] **F** Mezz card: "Cordage mezz · subordinate · {usd} at {n}%, {n} pts · combined LTV {n}%" and "Second lien · senior loan unchanged" · `mezzQuote(game, parcels, bbl)` · RD:182-196
- [ ] **F** "Lender quotes" table columns "Lender", "Rate", "All-in" (tooltip "Coupon + points + cap premium, over the term"), "LTV", "Loan", "Net to you"; sorted by net · per quote: `label`, `why` / `binding` / `bindingWhy` / `advanceWhy`, `ratePct`, `allInPct`, `advanceToday` (or `advanceLtv`), `maxProceeds`, computed net (red when ≤ 0) · RD:208-276
- [ ] **F** Advice sentence under the table · `deskAdvice(quotes, payoff, stabilised)` · RD:277-285
- [ ] **F** "Lender": "{label} · {n}%" · chosen quote · RD:287
- [ ] **F** "Max loan": "{usd} · {n}% LTV · {n}% advance · {ceiling word}" · `q.maxProceeds`, `q.ltvAtMax`, `q.advanceLtv`, `ltvCeilingWord(q)` · RD:289
- [ ] **F** "Underwritten NOI": "{usd}/yr" · `q.noiUw` · RD:300-303
- [ ] **F** "Debt service": "{usd}/yr on {usd} amortizing ({usd} during {n}-yr IO)" · `annualPayment(proceeds, q.ratePct, q.amortYears)` · RD:304-307
- [ ] **F** "DSCR / debt yield": "DSCR {n} amortizing ({n} IO) · DY {n}%" · `q.noiUw` over debt service; red below 1.20 · RD:308-314
- [ ] **F** "Binding constraint": {word} or "no loan", plus the `q.bindingWhy` sentence · RD:315-321
- [ ] **F** "Structure": IO years, amort years, term, advance today or "sized at {n}% LTV", ceiling word, floating or fixed · `q.ioM`, `q.amortYears`, `q.termM`, `q.advanceToday`, `q.advanceLtv`, `q.sheetWhy` · RD:322-329
- [ ] **F** "Origination": "{n} pts · {usd}" · `q.points` · RD:330
- [ ] **F** "Rate cap at close": {usd} · `capPremiumOn(proceeds)` · floating quote · RD:331
- [ ] **F** "Prepayment": "open" / "step-down, {n} yrs ({n}%→1%, −1/yr)" / "yield maintenance, {n} yrs" · `q.prepay`, `q.prepayM` · RD:332-338
- [ ] **F** "Recourse": "full recourse" or "non-recourse" · `q.recourse` · RD:339
- [ ] **F** "Lender participation": "{n}% on sale" · `q.kicker` · when set · RD:340
- [ ] **F** Slider read-out "{usd} · {n}% LTV · DSCR {n}" and hint "Debt service {usd}/yr · NOI {usd} · cash out {usd} after {usd} fees" or "pay in {usd}" · RD:351-355
- [ ] **F** Verdict block: label "{lender} · {usd} · {n}% LTV", value "{n}x · {n}% all-in", note (cushion wording + "{usd} to you at closing" or "to pay in at closing") · RD:361-383
- [ ] **F** Before/after table, header "At {usd}", "Today", "After"; rows "Debt", "LTV", "DSCR", "Debt yield", "Debt service / yr", "Cash flow after debt service / yr", "...per month" · today from `holding.loan`, after from the dial · RD:397-444

### Notices

- [ ] **N** "Held since {month}. Recorded quarterly; not enough data yet." (under "Track record") · fewer than two `h.hist` rows · PDS:94-103
- [ ] **N** "Pledged to credit facility; release first." · deed is in `game.facility.bbls` · PD:1273
- [ ] **N** "Cash + line {usd} · need {usd}" (`ShortBy`) · payoff above `fundableNow` · PD:1274
- [ ] **N** "No quotes · appraisal {usd} · {usd} outstanding · insufficient income or credit window shut" · no bank and no private quotes · RD:43-51
- [ ] **N** "Appraisal {usd} · payoff {usd} · no bank quotes, private only" · only private quotes · RD:57
- [ ] **N** "Floating rate · no cap" · floating loan with no cap · RD:126-128
- [ ] **N** Verdict notes: "Negative cash flow · {usd}/mo shortfall", "Covenant breach at funding · covenant {n}x", "Thin cushion · covenant {n}x", "Adequate cushion · covenant {n}x" · RD:373-379
- [ ] **N** Closing hint: "Nothing drawn." / "Shortfall {usd}/mo after debt service." / "DSCR {n}x vs {n}x covenant · breach at funding · cash sweep." / "DSCR {n}x vs {n}x covenant · thin cushion." / "DSCR {n}x vs {n}x covenant." · RD:445-462

---

## 3. Sell

Renders: `ParcelPanel embedded tab="deal"` for an owner: `SaleSection` (PD:1708 → AD:299-714, confirm modal SC:5-46, value fold VB:72-86), `StakeSection` (PD:1709 → PD:1931-2045; needs `isBuilt` and not ground-leased, or a syndication), `LeaseholdSection` (PD:1710 → PD:1863-1920; needs `isBuilt` and not ground-leased).

### Actions

Not yet listed (AD:652-713)
- [ ] **A** "Value" fold (summary "Appraisal: {band}.") · opens the appraisal bridge lines · `<details>` · standing building that is not a leased fee · AD:655, VB:75-84
- [ ] **A** Slider "Your ask" (0.7× appraisal to the higher of 1.4× appraisal and 1.3× income value; marks "quick", "fair", "reach", "market cap" are clickable) · sets the ask · local `setAsk` · AD:656-673
- [ ] **A** Box "Auto-accept at or above $" (placeholder "optional") · standing instruction · local · AD:277-281
- [ ] **A** Box "Auto-decline below $" (placeholder "optional") · standing instruction · local · AD:282-286
- [ ] **A** "Marketed sale · {usd} less {usd} fee" (tooltip "2-4 mo · every bid on one date, one best-and-final round · {usd} more fee than off-market") · lists with a marketed campaign · `listSale(bbl, price, "marketed", instructions)` · disabled when the instruction boxes are invalid · AD:700-704
- [ ] **A** "Off-market sale · {usd} · no fee" or "… less {usd} fee" (tooltip "One buyer at a time, no price discovery · …") · lists quietly · `listSale(bbl, price, "quiet", instructions)` · same · AD:705-710

Listed (`holding.sale`, AD:330-607)
- [ ] **A** Bidder name (link) · opens that firm · `openFirm(firmId)` via `FirmLink` · bid list present · AD:379 (also on the offer line AD:453-456)
- [ ] **A** "take it" (per live bid) · opens the confirm, then signs a contract with that bidder · `takeBid(bbl, i, name)` · bid not dropped · AD:386, AD:345
- [ ] **A** "counter" (per live bid; tooltip "Private counter to {name}") · opens the private counter slider · local · bid not dropped and not yet countered · AD:391-396
- [ ] **A** Slider "Counter {bidder}" (price is typeable) · sets the private counter · local `setCounterPx` · counter open · AD:415-427
- [ ] **A** "Send · {usd}" · sends the private counter · `counterBid(bbl, counterOn, counterPx)` · AD:429-431
- [ ] **A** "Cancel" · closes the private counter · AD:432
- [ ] **A** "Best and final to the top {n}" · runs the best-and-final round · `runBestAndFinal(bbl)` · round 0 and more than one live bid · AD:440-446
- [ ] **A** "Accept · net {usd}" (reads "Close now · net {usd}" on a contract not held) · opens the confirm, then closes · `acceptOffer(bbl, exchange)` · an offer is on the table · AD:502-504, AD:346
- [ ] **A** "1031 · defer {usd}" (tooltip "Defer {usd} tax. Buy at least {usd} of replacement within 6 mo…; any shortfall is taxed.") · confirm, then closes into an exchange · `acceptOffer(bbl, true)` · tax > 0, no exchange already open (`game.exchange`), no consent block (`consentFor(game, holding, "exchange")`) · AD:505-513
- [ ] **A** "Decline" · declines the offer · `declineOffer(bbl)` · not on a contract that is not held · AD:514
- [ ] **A** Slider "Counter" (marks "+3%", "+8%", "ask"; price is typeable) · sets a counter above their bid · local · offer not yet countered and not a contract · AD:518-535
- [ ] **A** "Counter at {usd}" · counters the offer · `counterSale(bbl, price)` · same · AD:537-539
- [ ] **A** Boxes "Auto-accept at or above $" and "Auto-decline below $" (under "Standing instructions") · local · listing was not unsolicited · AD:555-556
- [ ] **A** "Set instructions" · saves the broker's instructions · `setSaleInstructions(bbl, ins)` · disabled when blank or invalid · AD:558-561
- [ ] **A** "Withdraw instructions" · clears them · `setSaleInstructions(bbl, null)` · instructions exist · AD:562-566
- [ ] **A** Slider "Reprice" (0.65× appraisal upward; marks "now", "fair") · picks a new ask · local · AD:578-595
- [ ] **A** "Reprice to {usd}" · changes the ask without delisting · `reprice(bbl, Number(ask))` · disabled when unchanged · AD:597-603
- [ ] **A** "Delist" · pulls the listing · `delistSale(bbl)` · AD:604
- [ ] **A** Confirm modal: "Yes — sign the contract" / "Yes — close into a 1031" / "Yes — close the sale" · confirms · `onConfirm` (the call above) · SC:38-40
- [ ] **A** Confirm modal: "Not yet" · cancels · SC:41

Partner and land (PD:1863-2045)
- [ ] **A** "Buy them out · {usd}" (syndicated deed) · buys the LPs out · `recapBuyout(bbl)` · `syndicateView` exists and `recapQuote(...).ok`; disabled when `fundableNow` < total · PD:1973-1976
- [ ] **A** "Buy them out · {usd}" (JV deed) · buys the partner out · `buyOutPartner(bbl)` · `h.jv`; disabled when `fundableNow` < cost · PD:2008-2013
- [ ] **A** Stake size: "25%", "49%" (`JV_SHARES`) · picks the stake to sell · local `setShare` · no syndicate, no fund share, no JV · PD:2024-2028
- [ ] **A** "Sell {n}% · {usd} net" · sells a minority stake · `sellStake(bbl, share)` · disabled when `stakeQuote(...).ok` is false · PD:2038-2042
- [ ] **A** "Buy back land · {usd}" · buys the fee back · `buyLandBack(bbl)` · deed is a leasehold (`h.groundRentOut`); disabled when `fundableNow` < cost · PD:1884-1889
- [ ] **A** "Sell land · {usd} net" · sells the land and leases it back · `sellLandLeaseBack(bbl)` · not a leasehold; disabled when `leaseholdQuote(...).ok` is false · PD:1913-1917

### Figures

Not yet listed
- [ ] **F** Heading "Sell" · AD:654
- [ ] **F** "Appraisal: {low – high}." · `band(bbl, value)`; value is `marketAppraisal(...)` passed from PD:472 · AD:655
- [ ] **F** Value bridge lines (one row per step, then "Appraisal, centre of the band") · `valueBridge(game, rec, holding, parcels)`; wording in VB:17-69 · VB:77-83
- [ ] **F** Slider read-out "{usd} · {n}% vs appraisal" · ask over `apMid(bbl, value)` · AD:663
- [ ] **F** "Ask cap {n}% on {usd} NOI · market {n}% on {usd} stabilised NOI · {below market | at market | above market}" (leased fee: "on {usd} ground rent") · `contractNoiYr` on `asIfOwned` at the ask (leased fee: `ownedContractNoiYr`), `capRateFor`, `valueBridge(...).info.stabNoi`, `priceVerdict` · AD:678-683
- [ ] **F** Fee on each list button · marketed 2.5% of ask; off-market `quietFeeRate(game)` · AD:701-709

Listed
- [ ] **F** Heading "For sale · listed {month}" · `sale.listedM` · AD:352
- [ ] **F** "Your ask" (marketed: "Whisper price"): {usd} · `sale.ask` · AD:354
- [ ] **F** "vs. appraisal": ±{n}% · ask over `apMid` · AD:355
- [ ] **F** "Process": "Marketed campaign · {n}% fee" or "Quiet listing · {n}% fee" · `sale.mode`, `saleFeeRate(holding, game)` · AD:356
- [ ] **F** "Offers due": {month} · `sale.callM` · when set · AD:357
- [ ] **F** "Broker's instructions": "take ≥ {usd} · pass < {usd}" · `sale.instructions` · when set · AD:358-360, AD:291-297
- [ ] **F** "Bids · {n} live" (+ " · best and final complete") · `sale.bids`, `sale.round` · AD:369-371
- [ ] **F** Bid table columns "Bidder", "Price", "vs appraisal", "Read" · `b.name`, `b.price`, price over `apMid`, `b.note` or "Dropped at best and final" · AD:372-383
- [ ] **F** Offer line: "Offer · {buyer} · {usd} · expires {month}." / "Under contract · {buyer} · {usd} · auto-closes {month}." / "Retrade · {buyer} · {reason} · now {usd} · expires {month}." · `sale.offer` (`from`, `price`, `expiresM`, `retrade`, `contract`, `held`) · AD:451-456
- [ ] **F** "Gain {usd} over depreciated basis · tax {usd}." · `saleProceedsToSeller(game, parcels, holding, price)` (`gain`, `tax`) · tax > 0 · AD:457
- [ ] **F** "Buyer cap rate": {n}% · `contractNoiYr` re-assessed at their price over the price · standing building · AD:489
- [ ] **F** "Market cap rate": "{n}% {use} on {usd} stabilised NOI · premium | discount | at market" · `capRateFor`, `valueBridge`, `priceVerdict` · AD:490-494
- [ ] **F** "Underwritten NOI": {usd} · same NOI · AD:495
- [ ] **F** "Occupancy": "{n}% · {n} of {n} spaces" · `physicalOcc`, `unitStatus` · AD:496
- [ ] **F** "vs. ask": ±{n}% · offer over `sale.ask`; red under 92% · AD:497
- [ ] **F** Net on the Accept button · `sellerCashAtClose(game, parcels, holding, price, exchange)` · AD:503
- [ ] **F** Reprice slider read-out "{usd} · {n}% vs appraisal" · AD:585
- [ ] **F** Confirm modal: title "Sign a contract at {usd}" or "Close at {usd}"; "Sale price"; "Net to you" or "Net to you if it closes at this price" · SC:27-36

Partner (StakeSection)
- [ ] **F** Syndicated: heading "Syndicated · {investor} since {month}" · `syndicateView(game, parcels, bbl)` · PD:1943
- [ ] **F** Syndicated: "Committed · called": "{usd} · {usd}" · `syn.lpCommit`, `syn.lpCalled` · PD:1949
- [ ] **F** Syndicated: "Distributed to LPs" · `syn.lpDist` · PD:1950
- [ ] **F** Syndicated: "LP report flags": "behind schedule · over budget · below pro forma income · no distributions in 12 mo" · `syn.flags` · when any · PD:1951-1955
- [ ] **F** Syndicated: "LP capital share" · `syn.capShare` · PD:1956
- [ ] **F** Syndicated: "Owed to pref": {usd} or "Pref paid" · `syn.owedAtPref` · PD:1957
- [ ] **F** Syndicated: "To {n}% hurdle": {usd} or "Cleared · promote earned" · `syn.owedAtHurdle`, `syn.hurdle` · PD:1958
- [ ] **F** Syndicated: "Equity · total · GP · LP": "{usd} · {usd} · {usd}" · `syn.equity`, `syn.yours`, `syn.theirs` · PD:1959
- [ ] **F** Syndicated: "LP buyout": "{usd} (incl. {usd} fairness premium) + {usd} transfer tax" · `recapQuote(game, parcels, bbl)` · PD:1970-1971
- [ ] **F** Fund co-owned: heading "Ownership · Fund {n}% · You {n}%" · `h.fundShare` with a live fund · PD:1988
- [ ] **F** JV: heading "Partner · {partner} owns {n}%" · `h.jv` · PD:2000
- [ ] **F** JV: "Partner paid": "{usd} · {month}" · `h.jv.price`, `h.jv.sinceM` · PD:2005
- [ ] **F** JV: "Buyout cost": {usd} · `buyoutCost(game, parcels, h)` · PD:2006
- [ ] **F** Sell a stake: heading "Sell JV stake"; "Building equity" · `stakeQuote(game, parcels, bbl, share).equity` · PD:2020, PD:2031
- [ ] **F** Sell a stake: "{n}% stake price" · `q.price` · PD:2032
- [ ] **F** Sell a stake: "Tax on gain": −{usd} · `q.tax` > 0 · PD:2033
- [ ] **F** Sell a stake: "Net proceeds" · `q.toOwner` · PD:2034

Land (LeaseholdSection)
- [ ] **F** Leasehold: heading "Leasehold · fee owner {holder}" · `h.groundRentOut` · PD:1874
- [ ] **F** Leasehold: "Ground rent": "{usd}/yr · +{n}% each {month}" · `g.rentYr`, `g.stepPct`, `g.lastStepM` · PD:1876
- [ ] **F** Leasehold: "Next market reset": "{month} · never down" · `g.lastResetM`, `g.resetEveryM` (default `GROUND_FMV_RESET_M`) · PD:1877-1878
- [ ] **F** Leasehold: "Term": "to {month}" · `g.endM` · PD:1879
- [ ] **F** Leasehold: "Land sold for" · `g.price` · PD:1880
- [ ] **F** Leasehold: "Buyback cost" · `landBuybackCost(game, parcels, h)` · PD:1881-1882
- [ ] **F** Sale-leaseback: heading "Land sale-leaseback"; "Land price" · `leaseholdQuote(game, parcels, bbl).price` · PD:1896, PD:1903
- [ ] **F** Sale-leaseback: "Ground rent": "{usd}/yr · {n}% of land · +{n}%/yr · market reset every {n} yrs" · `q.rentYr`, `q.yieldPct`, `LEASEHOLD_STEP`, `GROUND_FMV_RESET_M` · PD:1904
- [ ] **F** Sale-leaseback: "Costs" · `q.costs` · PD:1905
- [ ] **F** Sale-leaseback: "Mortgage retired" · `q.payoff` > 0 · PD:1906
- [ ] **F** Sale-leaseback: "Tax on gain" · `q.tax` > 0 · PD:1907
- [ ] **F** Sale-leaseback: "Net proceeds" · `q.toOwner` · PD:1908
- [ ] **F** Sale-leaseback: "Building value after": "{usd} (was {usd})" · `q.valueAfter`, `q.valueBefore` · PD:1909

### Notices

- [ ] **N** Ask slider hint: "Below market: fast sale." / "Above market: slow sale." / "At market." · AD:670-672
- [ ] **N** Tooltip on both instruction labels: "Broker applies these on arrival. Auto-accepts close as ordinary sales (no 1031) unless short after tax and payoff. Offers between, and marketed bid lists, come to you. Blank = review all." · AD:278, AD:283
- [ ] **N** "Accepted bids can be retraded in diligence; weaker buyer credit, higher risk." · bid list shown · AD:437-439
- [ ] **N** Private counter hint: "Above {usd}. Higher counters risk the bidder walking." · AD:426
- [ ] **N** Counter hint: "Above their bid. Far over appraisal risks a walk." · AD:534
- [ ] **N** "Offers due {month}." or "No offers yet." · no offer on the table · AD:545-549
- [ ] **N** Reprice hint: "−{usd}. Cuts draw offers; signal motivation." / "+{usd}. Raising mid-campaign loses buyers." / "Current ask." · AD:587-594
- [ ] **N** Confirm modal body: "{address} — this cannot be undone once you confirm." or the contract wording ("…A buyer the street does not trust may come back with a lower number before it does.") · SC:28-32
- [ ] **N** Syndicated terms: "Monthly waterfall: capital + {n}% pref pari passu, then {n}% promote above {n}% IRR. Shortfalls called at {n}% LP share up to commitment; overruns beyond are yours. Refi allowed; plan, land or title changes blocked." · PD:1944-1947
- [ ] **N** "Buy them out: {reason}" · `recapQuote(...).ok` false · PD:1965
- [ ] **N** Fund co-ownership text: "Co-owned with your fund, pari passu: same price, same debt. …" (full text PD:1989-1992) · `h.fundShare` with a live fund
- [ ] **N** JV text: "{n}% of cash flow, sale proceeds and capital calls. Debt, paydown, renovation, conversion or land sale require buyout." · PD:2001-2003
- [ ] **N** "Passive minority stake at {n}% discount to pro-rata equity. Partner shares cash and calls; major decisions need consent." · PD:2021-2023
- [ ] **N** Stake refusal reason `q.why` · `stakeQuote(...).ok` false · PD:2037
- [ ] **N** "99-yr ground lease back to you. Ground rent reduces NOI, steps {n}% a year and resets to market (land value × the ground rate) every {n} years, never down. No maturity or covenants. You give up the land's appreciation." · PD:1897-1900
- [ ] **N** Sale-leaseback refusal reason `q.why` · `leaseholdQuote(...).ok` false · PD:1912
- [ ] **N** "Cash + line {usd} · need {usd}" (`ShortBy`) beside each buyout and the land buyback · PD:1888, 1975, 2012

---

## 4. Convert / build

Renders: `ParcelPanel embedded tab="build"`: "Construction" (PD:1507-1534) when a job is under way; `DevelopSection` (PD:1537-1539 → DD:93-112) on vacant land that is not ground-leased, which is the Build desk (`BuildDesk commit`, BD:107-461), or the Plat desk on a farm tract (`PlatDesk commit`, PLD:37-116), or an AG notice; `ReuseSection` (PD:1540 → DD:20-88) on a standing building with no job under way.

### Actions

Adaptive reuse (DD:46-87)
- [ ] **A** "Apartments" / "Mixed · 70% housing" (2 buttons) · picks the conversion target and saves it to the draft · `setDevDraft(bbl, { reuseTarget })` · standing building, no job · DD:52-57, write DD:27-30
- [ ] **A** "Convert to apartments · {usd}" / "Convert to mixed use · {usd}" · starts the conversion · `convertUse(bbl, target, mixed)` · eligible and a plan exists; disabled when short of funds (`devFundingNeed`, `groundbreakPurse`, `heldByRaises`) · DD:77-81

Build desk (BD:218-460; every choice writes the whole scheme with `setDevDraft(bbl, {...})`, BD:115-117, unless another call is named)
- [ ] **A** "Best schemes here" chips (up to 3: "{use} · {n} fl {n}× hurdle" or a product name; tooltip "Yield over hurdle") · jumps to that scheme · `bestStarts(game, parcels, bbl)` · BD:227-242
- [ ] **A** Step headers 1 to 5 (each folds open or shut) · `<details open>` · BD:464-470
- [ ] **A** Use chips (one per legal use; labels "Office", "Retail", "Multifamily", "Industrial", "Mixed-Use") · sets the use · `setUse` · illegal uses are disabled · BD:245-249
- [ ] **A** Type chips: "Street building" plus one per product (`d.prods`, short names) · sets the product · only when the lot carries a product · BD:251-258
- [ ] **A** Shops chips: "Street decides", "Ground-floor shops", "No shops" · sets ground retail · office or multifamily street building · BD:477-482
- [ ] **A** Slider "Retail" ("{n}% of floor area (most {n}%)") · sets the retail share · mixed use · BD:490-493
- [ ] **A** Slider "Office share" ("{n}% office · {n}% homes") · splits the upper floors · mixed use · BD:494-497
- [ ] **A** Quality chips: "Value", "Standard", "Premium", "Trophy" (`BUILD_TIERS`) · sets the build tier · BD:260-264
- [ ] **A** Slider "Floors" ("{n} of {n} fl · {sf}") · sets storeys · street building · BD:270-273
- [ ] **A** Slider "Lot covered" ("{n}% of lot · widest at this height" or "· slimmer") · sets the footprint · disabled when only one footprint fits · BD:274-278
- [ ] **A** Link "Seek more FAR" · opens the Site tab and jumps to "Zoning variance" · `openProperty(bbl, "summary")` then `pageJump: "Zoning variance"` · scheme is at the FAR limit · BD:281-287
- [ ] **A** Form chips: "Plain block" plus the forms the lot takes ("{name} {n}% floor area") · sets the massing · forms come from the 3D city (`window.__three.formsOn`) · BD:288-297
- [ ] **A** Facade: "Fits the street" / "Choose a facade" (2 buttons) · closes or opens the facade catalogue · BD:303-308
- [ ] **A** Facade family tabs (one per `FACADE_GROUPS` entry, with a count) · switches the catalogue family · disabled when none reach this height · BD:310-319
- [ ] **A** Facade cards (one per style in the family: picture, name, era) · picks the facade · disabled when the style tops out below this height · BD:320-332
- [ ] **A** Colourway swatches (one per variant of the chosen style) · picks the colourway · style has more than one variant and no product · BD:333-346
- [ ] **A** Ground floor chips: "Auto" (reads "Shopfronts" when shops are at grade), "Glass lobby", "Stone base", "Columns", "Arcade", "Same as facade" · sets the base · options greyed with a reason below their minimum floors or over shops · BD:350-355
- [ ] **A** Roof chips: "Auto" plus `ROOF_CHOICES` (as read: "Flat", "Gable", "Hipped", "Mansard") · sets the roof · greyed above each roof's maximum floors · BD:357-363
- [ ] **A** Tower crown chips: `CROWN_CHOICES` (as read: "Flat top", "Setback", "Crown and mast", "Spire", "Wedding cake") · sets the crown · greyed under 15 floors (`CROWN_MIN_FLOORS`) · BD:364-369
- [ ] **A** Landmark tower chips: "None" plus `SIGNATURE_FORMS` (18 named forms, for example "Gothic cathedral", "Deco spire", "Shard") · sets a signature form · needs `SIGNATURE_MIN_FLOORS`; each greyed under its own minimum · BD:371-380
- [ ] **A** Trim paints: "Auto" plus `TRIM_PAINTS` (as read: "Stone", "Green", "Black", "Terracotta", "Grey", "Clapboard", "Red brick") · sets the trim · BD:381-391
- [ ] **A** Contract chips: "GMP", "Cost-plus" · sets the contract · BD:396-400
- [ ] **A** Lender chips (one per construction lender: "{lender} {n}% · {n}% max" or "closed") · picks the lender · disabled when closed · BD:403-410
- [ ] **A** Loan range slider (0 to 1 in steps of 0.05 of the lender's maximum) · sets the loan · disabled when the lender offers nothing · BD:412-416
- [ ] **A** Rate chips: "Float {$0}", "Rate cap {usd}", "Fixed lock {usd}" · sets the takeout hedge · disabled with no loan; Float disabled when the lender requires a hedge · BD:432-443
- [ ] **A** Slider "Lease term" ("{n} yrs") · term for a build-to-suit listing · local · street building, not mixed, no anchor yet · BD:592
- [ ] **A** "List" / "Update listing" (tooltip "Lease before building") · lists the scheme for an anchor tenant · `proposeBts(bbl, use, floors, cov, termY)` · same · BD:593-594
- [ ] **A** "Pull" · withdraws the build-to-suit listing · `clearBts(bbl)` · listing exists · BD:595
- [ ] **A** "Back to spec" · drops the signed anchor · `clearBts(bbl)` · an anchor prospect is attached · BD:590
- [ ] **A** "Close now" (tooltip "Needs half raised") · closes the equity raise early · `closeRaiseNow(bbl)` · a raise is open; disabled under half raised · BD:602
- [ ] **A** "Cancel" · cancels the raise · `cancelRaise(bbl)` · a raise is open · BD:603
- [ ] **A** "Numbers" fold · opens or shuts the detail table · `<details open>` · BD:655-660
- [ ] **A** "Why?" on "Cost" and on "Land" in Numbers · cause chains · `costWhy(game)`, `landWhy(game)` · BD:623-626
- [ ] **A** Fund split slider (aria "Fund share of the equity", 0 to 100 step 5), "All fund", "All mine" · sets the fund's share of the job · `setFundSplit(v)` · a fund is live and investing, deed has no fund share, JV or syndication · BD:670-681, FS:28-35
- [ ] **A** "Break ground · {usd}" (when blocked, the button text is the blocking reason `d.why`) · starts construction · `develop(bbl, use, floors, cov, contract, ltc, custom, lender, spec)` · disabled while `d.why` is set · BD:684-696
- [ ] **A** 3D model of the scheme (`SchemeViewer`, 260 px) · interaction not inspected (`ui/panels/SchemeViewer.tsx`) · BD:223

Plat desk, farm tract only (PLD:64-115; choices write `setPlatDraft(game.seed, bbl, {...})`, PLD:52; all greyed once the plat is on file)
- [ ] **A** Lots chips: "5K sf", "7.5K sf", "10K sf", "15K sf" (`DESIGN_LOT_SIZES`; a disabled "Mixed" chip shows for a mixed plat) · sets the lot size · PLD:73-78
- [ ] **A** Streets chips: "Grid", "Loops", "Cul-de-sacs" · sets the street pattern · PLD:79-83
- [ ] **A** Parks chips: "Park", "Greenway", "Pool & club", "Entry" (cost appended when on) · toggles an amenity · PLD:84-95
- [ ] **A** Loan chips: "None", "A&D loan" · sets leverage · a loan quote exists · PLD:99-104
- [ ] **A** "Numbers" fold · PLD:165-168
- [ ] **A** "Rezone · {usd}" / "Build streets · {usd}" (blocked: the reason `s.why`) · files the rezoning or builds the streets · `platCommit(s, bbl, useStore.getState())` · step is "rezone" or "streets" · PLD:172-184
- [ ] **A** Hover a lot on the plat · shows "Lot {n} · {sf} · {w}×{d} ft / +{n}% or "no premium" · bid {usd}" · local hover · PLD:241-248, PLD:278-283

### Figures

Construction (PD:1507-1534; `game.developments[bbl]`)
- [ ] **F** "Program": "{n}k sf {use} · {n} fl" · `dev.sf`, `dev.use`, `dev.floors` · PD:1511
- [ ] **F** "Budget": {usd} · `dev.costTotal` · PD:1512
- [ ] **F** "Constr. loan": "{usd} @ {n}%" · `dev.loanBalance`, `dev.ratePct` · PD:1513
- [ ] **F** "Delivers": {month} · `dev.deliverM` · PD:1514
- [ ] **F** "Pre-let": "{n} deal(s) · {sf} spoken for" or "None" · `dev.signed` · PD:1515-1521
- [ ] **F** Pre-let list rows: "{use} · {sf}" and "{n}% below market (pre-lease)" · `dev.signed[]` (`use`, `sf`, `discount`) · PD:1523-1532

Adaptive reuse (DD:64-75)
- [ ] **F** "Existing shell": "{sf} · {n} floors · {use}" · `rec` · DD:65
- [ ] **F** "After conversion": "{sf} · {target}" · `planAdaptiveReuse(...).sf` · DD:66
- [ ] **F** "Conversion budget" · `plan.costTotal` · DD:67
- [ ] **F** "Opportunity cost in basis" · `plan.landBasis` · DD:68
- [ ] **F** "Equity required" (tooltip "Plus a {usd} overrun cushion (6% of cost) you must be able to fund") · `plan.equity + plan.pointsCost`, `devFundingNeed(plan).margin` · DD:69
- [ ] **F** "Delivery": "{n} months" · `plan.months` · DD:70
- [ ] **F** "Yield / hurdle": "{n}% / {n}%" · `plan.yieldOnCost`, `plan.requiredYield`; red when `plan.hurdleRatio` < 1 · DD:71-72
- [ ] **F** Verdict sentence · `verdictNote(plan, null)` (`ui/next/scheme.ts`) · DD:75
- [ ] **F** Cash and line split line · `LocSplitHint` (SH:365-379) · DD:76

Build desk (all from `deskScheme(game, parcels, bbl)` and its `plan`, BD:111)
- [ ] **F** Verdict strip: "Profit" · `d.profit` · BD:562
- [ ] **F** Verdict strip: "Yield · hurdle": "{n}% · {n}%" · `plan.yieldOnCost`, `plan.requiredYield` · BD:563
- [ ] **F** Verdict strip: "Equity" · `plan.equity + plan.pointsCost + d.siteDebt` · BD:564
- [ ] **F** Verdict strip: "Build": "{n} mo" · `plan.months` · BD:565
- [ ] **F** Verdict strip: note sentence · `d.verdictNote` · BD:566
- [ ] **F** Pro forma "Pro forma · stabilised year": "Gross potential rent" ("{sf} × ${n}/sf at 100% occupancy") · `plan.noiLines.gpr`, `.rentable` · BD:529
- [ ] **F** Pro forma: "Less vacancy" ("{n}% · {n}% leased") · `.vacancy` · BD:530
- [ ] **F** Pro forma: "Plus expense recoveries" · `.recovered` > 0 · BD:531
- [ ] **F** Pro forma: "Effective gross income" · `.egi` · BD:532
- [ ] **F** Pro forma: "Operating expenses" ("${n}/sf") · `.opex` · BD:533
- [ ] **F** Pro forma: "Management" ("4% of income") · `.mgmt` · BD:534
- [ ] **F** Pro forma: "Property tax" ("after {n}% abatement") · `plan.taxYr1`, `plan.taxAbate` · BD:535
- [ ] **F** Pro forma: "Build-to-suit lease adjustment" or "Other adjustments" · difference to `plan.stabNoi`; shown above $1 · BD:536
- [ ] **F** Pro forma: "Net operating income" · `plan.stabNoi` · BD:538
- [ ] **F** Pro forma: "Debt service" ("{usd} at {n}%, interest-only" or "no loan") · `plan.commitment × plan.ratePct` · BD:539
- [ ] **F** Pro forma: "Cash flow after debt" · BD:540
- [ ] **F** Pro forma returns: "Total cost (with land)" · `plan.basisTotal` · BD:543
- [ ] **F** Pro forma returns: "Your equity" · `plan.equity` · BD:544
- [ ] **F** Pro forma returns: "Yield on cost" · `plan.yieldOnCost` · BD:545
- [ ] **F** Pro forma returns: "Cash-on-cash" · cash flow over equity · BD:546
- [ ] **F** Pro forma returns: "Value on completion" ("at {n}% exit yield") · NOI over `plan.exitYield` · BD:547
- [ ] **F** Pro forma returns: "Development profit" · value less `plan.basisTotal` · BD:548
- [ ] **F** Step 1 "What to build": summary "{use or product} · {tier}"; tier blurb line · BD:244, BD:265
- [ ] **F** Step 2 "Size and shape": summary "{n} fl · {sf} · {n}% of lot" · `plan.sf`, `plan.coverage` · BD:269
- [ ] **F** Step 2: "FAR limit ({n}): slimmer plates only" · `plan.far`, `plan.farMax` · BD:281-282
- [ ] **F** Step 3 "Look": summary (style name or "Fits the street"); section notes for Facade, Ground floor, Roof and crown, Landmark tower, Trim · BD:301-381
- [ ] **F** Step 4 "Contract and loan": summary "{lender} · {n}% LTC" or "All equity" · `plan.lender`, `plan.ltc` · BD:395
- [ ] **F** Step 4: contract note "Builder carries overruns" or "Cheaper · overruns are yours" · BD:399
- [ ] **F** Step 4: loan read-out "{n}% LTC" · `plan.ltcMax × d.ltcWant` · BD:415
- [ ] **F** Step 4: terms line "{lender} · {n}% · {n}% LTC · {usd} · {n} pts" or "All equity · {lender} offers {n}% at {n}%" · `plan.commitment`, `plan.ratePct`, `plan.points`, `plan.ltcMax` · BD:417-419
- [ ] **F** Step 4: "{n}% max · takeout test | bank appraisal | signed lease" (reasoning in the tooltip) · `plan.ltcSizedBy` · BD:422-429
- [ ] **F** Step 4: "Fee {usd} · interest reserve {usd} · at delivery {n}%, DSCR {n}× ({n}× if rates +3)" · `plan.pointsCost`, `plan.interestReserve`, `takeoutRead(econ, plan, takeout)` · BD:444-450
- [ ] **F** Step 5 "Tenants and partners": summary "Anchor: {name}" / "Raising" / "Listed for a tenant" / "Optional" · `d.prospect`, `game.raises[bbl]`, `held.btsOffer` · BD:587
- [ ] **F** Step 5: "Raising {usd} of {usd}" · `committedTotal(raise)`, `raise.target` · BD:601
- [ ] **F** Step 5: "Paid by" sentence (you, or the fund with "{usd} cash and commitments") · `d.purse` · BD:607-610
- [ ] **F** Numbers: "Building": "{sf} · {n} fl · FAR {n} of {n}" · BD:639
- [ ] **F** Numbers: "Cost": "{usd} · ${n}/sf" · `plan.costTotal` · BD:640
- [ ] **F** Numbers: "Land" · `plan.landBasis` · BD:641
- [ ] **F** Numbers: "All in" · `plan.basisTotal` · BD:642
- [ ] **F** Numbers: "Rent lost letting" · `plan.leaseUpForgone` > 0 · BD:643
- [ ] **F** Numbers: "Worth": "{usd} · {n}% cap + {n}% tax = {n}%" (long tooltip) · `d.worth`, `plan.marketCap`, `plan.taxLoadPct`, `plan.exitYield` · BD:644
- [ ] **F** Numbers: "NOI before tax" · `plan.stabNoi` · BD:645
- [ ] **F** Numbers: "Property tax": "{usd} yr 1 · {n}% of value" or "… yr 1, abated · {n}% in the yield" · BD:646-648
- [ ] **F** Numbers: "At close" · `d.need.dayOne` · BD:649
- [ ] **F** Numbers: "Cushion" · `d.need.margin` · BD:650
- [ ] **F** Numbers: "Land loan" · `d.siteDebt` > 0 · BD:651
- [ ] **F** Numbers: "Site": "{n} stalls · {n} doors · {n}% built" · product with a site plan · BD:652
- [ ] **F** Fund split line "Fund {n}% · You {n}%" and the cheque line "Fund {usd}: {usd} cash + {usd} called from LPs · You {usd} from cash and line" · `fundSplitOf`, `splitCheques` · FS:29, FS:36-49
- [ ] **F** "Fund {n}% · You {n}% — the deed's split; every equity draw and overrun call splits the same way." · deed already has a fund share (`fundShareOf`) · BD:675-677

Plat desk
- [ ] **F** Verdict strip: "Profit" · `pnl.profit` (`platScheme`) · PLD:140
- [ ] **F** Verdict strip: "IRR" or "IRR · levered" · `pnl.irr` or `ad.irr` · PLD:141
- [ ] **F** Verdict strip: "Lots": "{n} · {usd}" · `pnl.lots`, revenue per lot · PLD:142
- [ ] **F** Verdict strip: "Equity" · `ad.equityAll` · PLD:143
- [ ] **F** Status line "{status} · {n} ac · {n} buildable · house {usd}" (status "Zoned AG" / "Rezoned {zone} · {n} lots" / "Board · {month} · {n}%" / "Streets · done {month}" / "Platted") · `s.plat`, `s.app`, `s.rz`, `pnl.density.buildableAc`, `pnl.house.price` · PLD:60-62, PLD:72
- [ ] **F** "Also: {amenity names}" · amenities on the draft that have no chip · PLD:96-98
- [ ] **F** Loan terms "{lender} · {n}% · {n}% LTC · {usd} · {n} mo" · `ad` (`adQuote`) · PLD:105-107
- [ ] **F** Numbers: "Land", "Rezoning" ("spent" once paid), "Streets", "Impact fees", "Amenities", "Lot sales", "Margin", "Sell-out" ("{n} mo · {n}/mo"), "Density" ("{n} du/ac"), "At the streets", "Board" ("{n} mo · {n}% · {usd}") · `pnl.*`, `s.ad.equityNow`, `s.eq` · PLD:151-163
- [ ] **F** Plat drawing: numbered lots, street names, amenity labels with acres, "DETENTION", flood hatch, north arrow, scale bar, title block "PRELIMINARY PLAT" or "PLAT ON FILE" · {address} and "{n} LOTS · {n} AC · {n} DU/AC" · `geo`, `pnl` · PLD:211-277

### Notices

- [ ] **N** "Keep the shell and convert the interior. The old building comes out of its space market when work starts; the new housing arrives only at delivery. Opportunity cost includes the income building you give up." · DD:48-51
- [ ] **N** Eligibility refusal `eligibility.why` · `adaptiveReuseEligibility(...).ok` false · DD:58-59
- [ ] **N** "{zoning bar} A conversion is a change of use, and the new use has to be one the district hosts." · `reuseZoneBar(...)` set · DD:60-61
- [ ] **N** "This shell cannot carry the target programme." · eligible but no plan · DD:84
- [ ] **N** "Zoned AG · no building envelope. Rezone and plat it on the Overview tab (Land development)." (under "Develop this lot") · farm zoning without a tract · DD:99-105
- [ ] **N** Verdict strip with no plan: "—" and `d.bar` or "No scheme prices here" · BD:556
- [ ] **N** "Short {usd}" · `d.short` > 0 · BD:567
- [ ] **N** Use bar `d.bar` (why a use is not allowed) · BD:250
- [ ] **N** "Only this form: {n} floors" · no alternative forms · BD:296
- [ ] **N** "Needs {n}+ floors" (landmark tower) · under the minimum · BD:379
- [ ] **N** "Line detail not available for a conversion." · plan has no `noiLines` · BD:537
- [ ] **N** "Street buildings only" (Anchor) · mixed use or a product · BD:588
- [ ] **N** Lender note `plan.lenderNote` or "No lender quotes" · no loan on offer · BD:419
- [ ] **N** Fund split conflict: "⚠ Allocation conflict: this job is inside your fund's mandate and it can fund {n}% of it. Taking it at {n}% is a GP keeping a fund deal for itself — LPs see it, and your standing with investors falls." · FS:50-55
- [ ] **N** Plat desk: "{n} ac · {n} buildable · no plat fits" · tract not developable · PLD:44-50
- [ ] **N** Plat desk: "No lot bids" · revenue ≤ 0 · PLD:144
- [ ] **N** Plat desk: "Before the board" / "Platted" / "Streets going in" / "Buy the tract" (in place of the commit button) · PLD:178
- [ ] **N** Plat desk: loan refusal `ad.why` or "No lender quotes" · PLD:107

---

## 5. Site

Renders: `ParcelPanel embedded tab="summary"`: chip row PD:559-573; Land development card PD:574 (`LandDevCard` PD:153-230, `LandProForma` PD:242-306); Lots card PD:575 (`HomesCard` PD:314-381); `AssembleCard` PD:585 (PDS:688-706 → `AssembleSection` PDS:538-680); Developable card PD:587-659; facts grid PD:735-967; `ResidualRead` PD:970 (PDS:487-530); other party's construction PD:975-1007; `Neighbourhood` PD:1009 (SH:260-317); Lessee improvement PD:1011-1036; `LandDesk` PD:1547 (PDS:717-993); Position PD:1712-1723; Adjoining lots PD:1743-1759.

In the drawer on a standing building the facts grid, Neighbourhood and Position are hidden (`memoed`, PD:501). Rows marked "not in a file" are hidden whenever the panel is embedded (`dupe`, PD:475), so they are unreachable: the only non-embedded mount is the map card, where `on("summary")` is false.

### Actions

- [ ] **A** Farm lot size: "5,000 sf lots", "7,500 sf lots", "10,000 sf lots" (`PLAT_LOT_SIZES`) · picks the lot size · local `setLotSf` · farm tract you own, no application and not rezoned · PD:180-184
- [ ] **A** Park lot size: "2 ac park lots", "5 ac park lots", "10 ac park lots", "20 ac park lots" (`INDUSTRIAL_LOT_SIZES`; row tooltip "Industrial park lots: warehouse, flex, plant.") · same · PD:185-189
- [ ] **A** "Apply for permits · {usd}" · files the rezoning · `fileRezoning(bbl, lotSf)` · `entitleQuote` returns a quote · PD:196
- [ ] **A** "Build site work" · builds streets and utilities · `buildPlat(bbl)` · owned, rezoned, no plat yet · PD:211
- [ ] **A** Lots card "Sign" · takes the builder's offer · `takeLotOffer(parent)` · `platHomesView(...).offer` · PD:355
- [ ] **A** Lots card "Pass" · refuses it · `refuseLotOffer(parent)` · same · PD:356
- [ ] **A** Lots card "Pull" · delists the lots · `delistLots(parent)` · `v.listing` · PD:363
- [ ] **A** Lots card ask: "−10%", "At bid", "+10%" · sets the ask against the builders' bid · local `setMark` · free lots, not listed, takedown bid > 0 · PD:368-372
- [ ] **A** Lots card "List takedown ${n}" · lists for a takedown · `listLots(parent, askT, false)` · same and no takedown contract · PD:374
- [ ] **A** Lots card "List whole ${n}" · lists the whole plat · `listLots(parent, askB, true)` · same · PD:375
- [ ] **A** "Assemble…" / "Close" · opens or shuts the assembly picker · local · `canAssembleFromBook` (owned, not folded, not ground-leased, an owned site touches it) and no job · PDS:701
- [ ] **A** "Select all clear ({n})" · picks every eligible lot · local · more than one eligible, this lot vacant and not blocked · PDS:604-612
- [ ] **A** Eligible lot rows (one button per lot, "✓ " when picked) · toggles a lot in or out · local · disabled when this lot is itself blocked · PDS:615-628
- [ ] **A** "Assemble into one site · {sf}" · folds the deeds together (retiring loans when due) · `assemble([bbl, ...picked], { payoff })` · at least one lot picked · PDS:664-673
- [ ] **A** "Open the Build desk →" / "Demolish on Operations →" · opens the Build tab, or Rent roll & ops when Build has no door (apartments with no owned neighbour) · `openProperty(selectedBBL, "build" | "leasing")` · vacant or ≥ 25% of the envelope unused, not landmarked, no job · PD:650-656
- [ ] **A** Slider "FAR to request" (marks "ordinary", "2×", "3×" are clickable) · sets the variance ask · local `setFarMultiple` · not landmarked, no pending application · PDS:869-879
- [ ] **A** "File for {n} FAR · {usd}" (reads "File anyway · {usd}" when the grant would add nothing) · files the variance · `applyVariance(bbl, vq.targetFar)` · same · PDS:891-893
- [ ] **A** "Open the site · {address}" · jumps to the assembled site this lot was folded into · `select(isChild)` then `focus(isChild, true)` · `game.merged[bbl]` · PDS:794-799
- [ ] **A** Ground lease structure: "Fixed bumps", "CPI indexed", "FMV reappraisal" · picks the review type · local `setReview` · vacant, not on offer, no mortgage, not in the facility · PDS:955-961
- [ ] **A** Range slider "Term" ({n} years, `GROUND_TERM_MIN` to 99) · sets the term · local `setYears` · same · PDS:962-970
- [ ] **A** "Offer a {n}-year {structure} ground lease" · puts the lot on offer · `groundLease(bbl, years, review)` · same · PDS:986-988
- [ ] **A** "Withdraw offer" · pulls the ground lease offer · `pullGroundOffer(bbl)` · `h.groundOffer` · PDS:943
- [ ] **A** Adjoining lot rows (one button per neighbour, "◆ " marks one you own) · selects that lot · `select(n)` · PD:1746-1756
- [ ] **A** "Why?" on "Appraisal" · cause chain · `capWhy` · not in a file (`!dupe`) · PD:736-737
- [ ] **A** "Why?" on each "Market rent" row · cause chain · `rentWhy(game, use)` · facts grid shown · PD:806-807, PD:816
- [ ] **A** "Why?" on "Property tax / yr" · cause chain · `taxWhy(game)` · facts grid shown and the saved "Full OM" preference (`localStorage "bw:om" === "full"`) · PD:961-962
- [ ] **A** Glossary terms "WALT", "NOI", "FAR" (`Gloss`) · open the glossary entry · `ui/Glossary.tsx` · not in a file · PD:927, 943-944, 965

### Figures

Chips (PD:559-573)
- [ ] **F** Use chip and zone chip · `useLabel(rec)`, `rec.zoneDist` · not in a file · PD:560-561
- [ ] **F** "OWNED" · not in a file · PD:562
- [ ] **F** "LESSEE BUILT" · ground-leased and the lessee has built · PD:563-565
- [ ] **F** "UNDER CONSTRUCTION" · `game.developments[bbl]` · PD:566
- [ ] **F** "LISTED · {usd}" · `holding.sale.ask` · PD:569
- [ ] **F** "RENOVATING" · `holding.renovatingUntilM` in the future · PD:570
- [ ] **F** "CASH SWEEP" · `holding.loan.sweep` · PD:571
- [ ] **F** "LANDMARKED" · `game.landmarks[bbl]` · PD:572

Land development card (PD:166-229; `rec.ag` with a tract)
- [ ] **F** "{Farmland|Woodland}, {n} acres, {zoning sentence}. {n} buildable acres (rest floodplain or unavailable); {n} km from town edge." · `rec.ag`, `rec.lotArea`, `game.rezoned[bbl]`, `rec.buildableSf`, `rec.tract.edgeM` · PD:169-172
- [ ] **F** "Lots" · `entitleQuote(game, parcels, bbl, lotSf, planned).lots` · PD:192
- [ ] **F** "Rezoning to": "{zone}, FAR {n}" · `q.zone`, `q.far` · PD:193
- [ ] **F** "Entitlement cost" · `q.cost` · PD:194
- [ ] **F** "Decision": "{n} mo · {n}% odds" · `q.months`, `q.odds` · PD:195
- [ ] **F** "Permits under review": "decision {month} · {n} lots · {n}% odds" · `game.entitlementApps[bbl]` · PD:202
- [ ] **F** "Rezoned": "{zone}, FAR {n}, {n} lots of ~{n} sf" · `game.rezoned[bbl]`, `tractYield` · PD:208
- [ ] **F** "Site work + impact fees": "{usd} · {usd} a lot" · `platQuote(...)` · PD:209
- [ ] **F** "Built in": "{n} months" · `platQuote(...).months` · PD:210
- [ ] **F** "Site work": "{n} lots, finished {month}" · `game.plats[bbl]` not done · PD:215
- [ ] **F** "House · lot residual": "{usd} · {usd}" · `tractLotQuote(...).quote` · no plat · PD:223
- [ ] **F** "Sell-out": "{n}/mo · ×{n} → {usd} a lot" · `t.pace`, `t.disc`, `t.lotValue` · no plat · PD:224
- [ ] **F** Pro forma heading "Pro forma · {n} lots · about {n} months" · PD:279
- [ ] **F** Pro forma stage "Permits (rezoning)": cost, months, progress bar, "{n} mo left · ends {month}" or "done", note "{n}% odds" or "granted {month}" · `entitleQuote`, `entitlementApps`, `rezoned` · PD:265-267, PD:288-297
- [ ] **F** Pro forma stage "Streets & utilities": cost, months, bar · `platQuote`, `plats` · PD:268-269
- [ ] **F** Pro forma stage "Lot sales to builders": revenue, months, bar, "{n} of {n} sold · {n}/mo" or "{n}/mo · {usd} a lot" · `tractLotQuote`, `platHomesView` · PD:270-272
- [ ] **F** Pro forma "Land (your basis)" or "Land (ask)" · `holding.costBasis` or `listing.ask` · PD:300
- [ ] **F** Pro forma "Profit before tax" (+ " (ex land)") · PD:301

Lots card (PD:336-378; `rec.homeLot`; all from `platHomesView(game, parcels, parent)`)
- [ ] **F** Heading "Lots · {n} on the plat" · `v.lots` · PD:336
- [ ] **F** "This lot": "a family's · sold {month} · {usd}" or "{builder} · signed|for sale · done {month}" · `game.homes.units[bbl]` · PD:337
- [ ] **F** "House": "{sf} · {usd} · ${n}/sf" · `v.quote` · PD:338
- [ ] **F** "Build · sell · carry · margin": four {usd} · `q.vertical + q.overhead`, `q.selling`, `q.carry`, `q.margin` · PD:339
- [ ] **F** "Lot residual": "{usd} · {n}% of price" · `q.residual` · PD:340
- [ ] **F** "Sells": "{n} houses/mo · {n} lots left · ×{n}" · `v.pace`, `v.left`, `v.disc` · PD:341
- [ ] **F** "Bid · takedown": "${n}/sf · {usd} a lot · ~{n}/mo · {n} mo" · `v.bids` · PD:342
- [ ] **F** "Bid · whole plat": "${n}/sf · {usd} for {n}" · `b.bulkPsf`, `v.free` · PD:343
- [ ] **F** "Mortgage · location": "{n}% · ×{n}" · `game.econ.indexRate` + 1.7 points, `v.loc` · PD:344
- [ ] **F** "Yours": "{n} lots · {n} free" · `v.mine`, `v.free` · PD:345
- [ ] **F** One row per builder: "{held} held · {n} bldg · {n} sold · cash {usd} · debt {usd} · failed" · `v.builders` · PD:346
- [ ] **F** "Sold to date": "{n} lots · {usd} · gain {usd}" · `v.pl` · PD:347-349
- [ ] **F** "Takedown": "{builder} · {n} taken · {n} left · ${n}/sf" · `v.contract` · PD:350
- [ ] **F** "Offer": "{builder} · all|takedown {n} · ${n}/sf · to {month}" · `v.offer` · PD:353
- [ ] **F** "Listed {whole|takedown} at ${n}/sf" · `v.listing` · PD:362

Assembly (PDS:588-679)
- [ ] **F** "{n} adjacent owned lot(s)" · `contiguousOwnedRoots(game, adjacency, bbl)` · PDS:698
- [ ] **F** "Assembled site · {n} deeds · {sf} land · {sf} buildable" · `siteDeeds`, `rec.lotArea`, max FAR · already assembled · PDS:595-599
- [ ] **F** Eligible lot row: address; "{sf} land · vacant" or "· {n} deeds assembled"; "· {usd} loan payoff" · `siteLotArea`, `siteDeeds`, `assemblyPayoff` · PDS:621-626
- [ ] **F** Blocked lot row: address and reason ("under construction", "ground-leased", "listed for sale", "landmarked", "{use} standing", "unknown parcel") · PDS:630-635, reasons PDS:55-61
- [ ] **F** "Site after merger": "{sf} · {sf} buildable" · `resolveRec` on the merged site · PDS:640
- [ ] **F** "Was": "{sf} · {sf} buildable" · PDS:641
- [ ] **F** "Plate efficiency": "+{n}% rentable on same gross" · `plateEfficiency`; shown above 0.5% · PDS:642-649
- [ ] **F** "Land value change": "±{n}% $/sf, whole site" · `landPsfNow` before and after · PDS:650-657
- [ ] **F** "Survey, title, legal" · `mergeCost(game, deeds)` · PDS:658
- [ ] **F** "Loan payoff": "{usd} (incl. {usd} prepayment) · {n} deed(s)" · `assemblyPayoff` · PDS:659-661
- [ ] **F** "Cash at closing" · merge cost + payoff · PDS:662

Developable card (PD:646-658)
- [ ] **F** Heading "Developable" / "Vacant land · not feasible" / "Redevelopment feasible · {n}% of envelope unused" / "Underbuilt · {n}% of envelope unused" · `landRead(rec, game.econ)`, built FAR over max FAR, appraisal per sf of lot · PD:618-621
- [ ] **F** Hint with the bids: "Residual land value ${n}/sf · {n}% of envelope unused." / "Option to build: ${n}/sf sets value." / "Residual ${n}/sf of lot vs existing building ${n}/sf of lot." / "Rebuild not feasible · … · land ${n}/sf ({source})." · `read.builder`, `read.holder`, `read.psf`, `read.winner` · PD:633-645

Facts grid (PD:735-967; shown on land you own, and in Classic on a building you do not own; hidden on your own standing building)
- [ ] **F** "Appraisal": {low – high} · `band(bbl, marketAppraisal(...))` · not in a file · PD:736
- [ ] **F** "Location": "corner · waterfront · high street · +{n}% on land" · `rec.corner`, `rec.shoreM`, `rec.corridorM`, `rec.locPremium` · any tag or premium · PD:738-755
- [ ] **F** "In-place rent" (or "In-place rent · {class}" per use): "${n} /sf/yr · ±{n}% vs market" or "no tenants" · tenants' area-weighted `rentPsf`; flats `flatsRollPsf`; market `marketRentPsfYr` or `useRentPsfYr` · owned building · PD:770-802
- [ ] **F** "Market rent" (or "Market rent · {class}" per use, plus "Blended"): "${n} /sf/yr" · `marketRentPsfYr`, `useRentPsfYr` · built · PD:803-822
- [ ] **F** "Occupancy (in place)" or "Occupancy (mkt est.)" · `goingIn(game, bbl, value)`, `occRead` · not owned, not in a file · PD:825-836
- [ ] **F** "Gross area": "{sf} · {n} fl · {year}" · `rec` · not in a file · PD:843-849
- [ ] **F** "Rentable area": "{sf} · {n}% of gross" or "{sf} of {sf}" (tooltip: split by use, unleasable remainder) · `rentableSf`, `rentableRatio`, `unlettableRemainderSf` · built · PD:850-868
- [ ] **F** "Floorplates": "{n} × {sf} {use}" or "Leasable spaces" · `stacksOf(rec)`, `unitCount`, `suiteSf` · not owned · PD:869-882
- [ ] **F** "Occupancy" · `occLabel(occRead(rec, holding))` · owned, not in a file · PD:887-890
- [ ] **F** "{Use} let": "{sf} of {sf} · {n} tenant(s)" · tenants by use over `useRentableSf` · owned building · PD:891-905
- [ ] **F** "Apartments let": "{n} of {n} · {sf} each" · `unitStatus(...).byUse`, `avgUnitSf` · owned building with flats · PD:906-919
- [ ] **F** "Rent roll": "{n} lease(s) · {sf}" · owned commercial, not in a file · PD:920-925
- [ ] **F** "WALT": "{n} yrs avg remaining" · `walt(holding, month)` · owned commercial, not in a file · PD:926-928
- [ ] **F** "In-place NOI / yr" or "NOI / yr (mkt est.)" · `goingIn(...).noi` · not in a file · PD:941-946
- [ ] **F** "Scheduled rent (abated)": "{usd}/yr" · `operatingStatement` (`baseRent + freeRent`) · owned, "Full OM" preference, free rent > 0 · PD:947-953
- [ ] **F** "Free rent owed": −{usd} · `remainingAbatement(holding, month)` · owned, "Full OM" · PD:954
- [ ] **F** "Stabilised pro-forma" · `proFormaNOIYr` · "Full OM", disclosed, more than 2% above in-place · PD:955-957
- [ ] **F** "Property tax / yr": "{usd} (your share)" · `propertyTaxYr(rec, holding)` · owned building, "Full OM" · PD:961-962
- [ ] **F** "Lot area" · `rec.lotArea` · "Full OM" · PD:963
- [ ] **F** "Use mix" · `mixLabel(rec)` · mixed use, "Full OM" · PD:964
- [ ] **F** "FAR built / max": "{n} / {n}" · `rec.bldgArea / rec.lotArea`, `rec.farMaxComm`, `rec.farMaxRes` · not in a file · PD:965
- [ ] **F** "Demand": "{n} / 100" · `demandNow(game, rec)` · not in a file · PD:966

Land read (`ResidualRead`, PDS:487-530; vacant land with no job; also inside the Land desk)
- [ ] **F** Plat lot: "Zoned": "{zone} · houses only"; "Homebuilder bid": "{usd} · ${n}/sf after sell-out"; "Market land value": "{usd} · ${n}/sf · set by homebuilder|farm value" · `landRead(rec, game.econ)` (`homes`, `psf`, `winner`) · PDS:500-506
- [ ] **F** Builder wins: "Best use": "{use} · {n} fl · value ${n}/sf · cost ${n}/sf" · `read.scheme` · PDS:511
- [ ] **F** Builder wins: "Residual land value": "{usd} · ${n}/sf net of margin and carry" · `read.builder` · PDS:512
- [ ] **F** "Market land value": "{usd} · ${n}/sf · set by builder|holder" or "location floor" · `read.psf`, `read.winner` · PDS:513, PDS:527
- [ ] **F** "Not feasible": "Best: {use} · value ${n}/sf · cost ${n}/sf · residual ${n}/sf vs market ${n}/sf" or "No use covers construction cost" · PDS:519-525
- [ ] **F** "Hold value": "{usd} · ${n}/sf · the option to build" · `read.holder` · PDS:526

Someone else's construction on the lot (PD:975-1007; `game.cityJobs` has a job here and it is not yours)
- [ ] **F** Heading "{firm} is building here" / "Under construction" / "Stalled construction" / "Construction in trouble · {label}" · `game.rivals`, `game.builders`, `jobTrouble(game, j)` · PD:984-986
- [ ] **F** "Programme": "{sf} of {use} · {n} floors" · job · PD:989
- [ ] **F** "Progress": "{n}%" · `j.startM`, `j.deliverM` · PD:990
- [ ] **F** "Delivers": {month} (or "Status": "In receivership") · PD:991-993
- [ ] **F** "Budget" · `j.cost` · named firm, not orphaned · PD:994
- [ ] **F** "Developer": "{founder} · since {month} · {n} delivered · {n} returned to lender" · builder record · PD:995-997
- [ ] **F** "Construction loan": "{lender} · {n}% of cost" · `j.merchant` · PD:998

Neighbourhood (SH:270-316; hidden on your own standing building; from `blockReport(game, parcels, block)`)
- [ ] **F** Heading "Neighbourhood (5-min walk)" · SH:272
- [ ] **F** "Jobs" · `r.jobs` · SH:274
- [ ] **F** "Residents" · `r.residents` · SH:275
- [ ] **F** "Storefront" · `r.amenitySf` · SH:276
- [ ] **F** "Since 2000": "±{n} demand" or "unchanged" · `r.drift` · SH:277-282
- [ ] **F** "Hiring": "±{n} demand" or "in line with city" · `r.hiring` · SH:283-288
- [ ] **F** "Employment mix": "{n}% {trade}, …" · `r.trades` · SH:289
- [ ] **F** "Transit": line name, kind, stage, opening, "+{n} at full value · {n}% priced in" · `r.line`, `game.lines`, `workStage` · SH:290-308
- [ ] **F** Footer "Balanced block" or "Best use for block: {use}" · `r.balanced`, `r.wants` · SH:310-314

Lessee improvement (PD:1011-1036; ground-leased and the lessee has built or is building)
- [ ] **F** "Tenant" · `gl.tenant` · PD:1020
- [ ] **F** "Under construction": "{n} fl · {use} · {sf} · opens {month}" · lessee's job · PD:1021-1023
- [ ] **F** "Standing": "{n} fl · {use} · {sf}" · `gl.floors`, `game.built[bbl]` · PD:1026
- [ ] **F** "Delivered": {month} · `gl.builtM` · PD:1027
- [ ] **F** "Ground rent": "{usd} / yr" · `gl.rentYr` · PD:1030
- [ ] **F** "Term ends": {month} · `gl.endM` · PD:1031

Land desk (PDS:726-993; shown on the Site tab for any deed you own, PD:511-519; not on farm land)
- [ ] **F** Ground-leased: heading "Ground-leased · leased fee"; "Lessee" · `game.groundLeases[bbl].tenant` · PDS:758-760
- [ ] **F** Ground-leased: "Gross ground rent": "{usd} / yr" · `groundLeaseExpenseBreakdown(gl.rentYr).grossRentYr` · PDS:761
- [ ] **F** Ground-leased: "Property tax", "Insurance + operating", "TI / building work", "Leasing costs": each "$0 · lessee pays" · literals · PDS:762-765
- [ ] **F** Ground-leased: "Net cash income": "{usd} / yr" · `.netRentYr` · PDS:766
- [ ] **F** Ground-leased: "Review": "{structure} · {month} · +{n}%" / "· CPI (2–4%)" / "· FMV, capped {n}%/yr" · `gl.review`, `gl.lastStepM`, `gl.stepEveryM`, `gl.stepPct`, `gl.fmvCapPct` · PDS:751-755, PDS:767
- [ ] **F** Ground-leased: "Leased-fee value" · `leasedFeeValue(gl, bare, econ, month, sf)` · PDS:768
- [ ] **F** Ground-leased: "Reverts": "{month} · {n} yrs left" · `gl.endM` · PDS:769
- [ ] **F** Ground-leased: "Lessee building": "{n} fl {use} · opens {month}" · lessee's job · PDS:770-772
- [ ] **F** Ground-leased: "Improvement": "{n} fl {use} · opened {month}" · `gl.builtM` · PDS:773-775
- [ ] **F** Folded lot: heading "Part of an assemblage" and "Merged into {address}. Land, envelope and value held by that site." · `game.merged[bbl]` · PDS:789-793
- [ ] **F** Heading "Zoning variance" (standing building with no assembly) or "Land" · PDS:904, PDS:924
- [ ] **F** "Pending application": "{n} FAR · decision {month}" · `game.varianceApps[bbl]` or `game.varianceApp` · PDS:844
- [ ] **F** "Counsel reads" (pending) · `findingsLine(varianceFindings(...))` · PDS:845
- [ ] **F** "◆ Variance GRANTED" / "◇ Variance REFUSED": "+{n} FAR of {n} asked · {month} · {n} yrs ago · {reason}" · `game.varianceLog[bbl]`; kept for 120 months · PDS:848-859
- [ ] **F** "Fees paid" · `varianceLog.cost` · PDS:860-863
- [ ] **F** FAR slider read-out "{n} FAR · {n}× current · {sf} GFA" and hint "Up to {n} FAR here ({n}× current). Larger asks cost more and take longer; the board grants only what the best scheme needs." · `varianceQuote(game, parcels, bbl, targetFar)` · PDS:876-878
- [ ] **F** "District envelope": "{n} FAR · rezoned to {n}%" · `rec.farMaxComm`, `rec.farMaxRes`, `game.zoneAdj[rec.district]` · PDS:882
- [ ] **F** "Prior variance": "+{n} FAR · unbuilt: the board will not add to it" · `game.variance[bbl]`, `vf.priorUnused` · PDS:883
- [ ] **F** "Requested FAR": "{n} FAR total · +{n}" · `vq.targetFar`, `vq.grant` · PDS:884
- [ ] **F** "Fees" · `vq.cost` · PDS:885
- [ ] **F** "Hearing": "{n} mo" · `vq.months` · PDS:886
- [ ] **F** "Board's findings": "need yes|no · neighbourhood yes|no (densest on block {n} FAR) · minimum relief to {n} FAR · prior relief unused" · `vq.findings` · PDS:887
- [ ] **F** "Counsel reads" · `findingsLine(vf)` · PDS:888
- [ ] **F** "Builder's residual": "${n} → ${n}/sf of lot" · `varianceUse(...)` when it adds value · PDS:889
- [ ] **F** On offer: "Offered since": "{month} · {n} mo" · `h.groundOffer.sinceM` · PDS:932
- [ ] **F** On offer: "Structure" · `GROUND_REVIEW_LABEL[offer.review]` · PDS:933
- [ ] **F** On offer: "Current terms": "{usd} / yr · {n} years · {review note}" · `groundLeaseQuote(...)` re-run today · PDS:934-936
- [ ] **F** On offer: "Owner expenses": "$0 tax · $0 opex · $0 TI · $0 leasing" · literal · PDS:937
- [ ] **F** On offer: "Net cash income": "{usd} / yr" · `oq.cashFlow.netRentYr` · PDS:938
- [ ] **F** Quote: "Gross ground rent": "{usd} / yr · {n}% of land value" · `groundLeaseQuote(game, parcels, bbl, years, review)` (`cashFlow.grossRentYr`, `capPct`) · PDS:972
- [ ] **F** Quote: "Property tax", "Insurance + operating", "TI / construction", "Leasing costs": each "$0 · lessee pays" · PDS:973-976
- [ ] **F** Quote: "Net cash income" · `q.cashFlow.netRentYr` · PDS:977
- [ ] **F** Quote: "Reviews" · `q.reviewNote` · PDS:978
- [ ] **F** Quote: "At term": "Land reverts; improvements only via leasehold buyout" or "Vacant improvement reverts · {month}" · `q.padOnly` · PDS:979-981

Position (PD:1712-1723; hidden on your own standing building)
- [ ] **F** Heading "Position · since {month}" · `holding.boughtM` · PD:1714
- [ ] **F** "Basis" · `holding.costBasis` · PD:1716
- [ ] **F** "Depreciation taken" · `holding.deprTaken` > 0 · PD:1717
- [ ] **F** "Assessed (tax)" · `holding.assessed ?? holding.costBasis` · PD:1718
- [ ] **F** "Equity" (or "Equity · your {n}%") · appraisal less loan and mezz, times your share (`holding.jv.share` or `holding.fundShare`) · PD:1719-1720

Adjoining lots (PD:1743-1759)
- [ ] **F** Heading "Adjoining lots · {n}" · `adjacency[bbl]`; for an assembled site every lot touching any of its deeds (`siteDeeds`, PD:452-457) · PD:1744
- [ ] **F** Row: "◆ {address}" and "{n} sf · {use}" · `parcels[n]`, `game.holdings[n]` · PD:1750-1753

### Notices

- [ ] **N** "Buy, rezone, subdivide into lots." · farm tract not owned · PD:174
- [ ] **N** "Not enough buildable land for this lot size." · no entitlement quote · PD:198
- [ ] **N** "Assemble into one site." · assembly card · PDS:699
- [ ] **N** "Cannot assemble: {reason}. All lots must be vacant." (reasons "{use} standing; demolish first", "ground-leased; end lease first", "listed for sale; delist first") · this lot is itself blocked · PDS:558-562, PDS:590-594
- [ ] **N** "Construction in trouble" reason line `trouble.why` · `jobTrouble` · PD:987
- [ ] **N** "Purchase includes the partial build; buyer funds cost to complete." · orphaned job · PD:1000-1004
- [ ] **N** "Lessee operates and insures the building." · lessee improvement · PD:1033
- [ ] **N** "Absolute net. Sale transfers the leased fee and reversion. Land and improvements revert at expiry or uncured default." · ground-leased · PDS:777-779
- [ ] **N** "Landmarked: envelope frozen, no demolition. Rents ~7% over market." · landmarked · PDS:837-841
- [ ] **N** Variance "adds nothing" sentences (four variants beginning "Adds nothing buildable: …" or "Adds nothing today: …") · `varianceUse(...).adds` false · PDS:814-824, shown PDS:880
- [ ] **N** "Fees non-refundable. The board decides on its findings at the hearing, on the record as it then stands: hardship (the envelope you have is what holds the site back), the block's character (it already carries that density), no relief already won and left unbuilt, and only the relief the best scheme needs." · PDS:894-896
- [ ] **N** "Lessees are scarce; FMV-reset lessees scarcer. Signs at terms quoted in the month one arrives." · on offer · PDS:940-942
- [ ] **N** "Pay off the mortgage first." or "Release from the credit facility first." (under "Ground lease") · vacant, loan or facility pledge · PDS:914-918, PDS:946-951
- [ ] **N** "Absolute net. {term note} FMV: lower rent, slower to place. Fixed: higher rent, faster. Land carry until signed." · quote shown · PDS:983-985
- [ ] **N** "None" · no adjoining lots · PD:1757

---

## 6. History

Renders: drawn by `DeskDrawer` itself, PF:889 and PF:905-917, from `propertyTimeline(game, bbl)` and `describePropertyEvent(event)` (`engine/history.ts:62`). Classic draws the same list under "Property history" (PP:311-331).

### Actions

None.

### Figures

- [ ] **F** Row title (bold) · `describePropertyEvent(e).title`, for example "Deed transferred · {usd}", "Ground broken · {n} floors", "Building opened · {n} floors", "Building demolished", "Conversion begun", "Default / enforcement", "Major lease · {tenant}" · PF:912
- [ ] **F** Row detail · `.detail` (parties, sf and use, outcome) · PF:912
- [ ] **F** Row date · `.when` = `monthLabel(e.m)` · PF:913

### Notices

- [ ] **N** "Nothing on record yet." · empty timeline · PF:907
- [ ] **N** "Record stays with the property across owners." · Classic page only; the drawer does not show it · PP:328-330

---

## 7. Summary / overview (the offering-memo page)

Renders: `PropertyOverview.tsx`. `KeyFigures` (PO:129-136 → `KeyFigureStrip` PO:138-189) is the Classic page header on every tab of a standing building (PP:178). `PropertyMemo` (PO:227-256) is the Classic Overview tab (PP:382). Neither is opened by any of the six drawer buttons; the new file has its own vitals and cards. `readMemo` (PO:73-113) also feeds the map card header (PD:540-552). Works for buildings you own and ones you do not; without a disclosed roll every figure is tagged "estimate".

### Actions

- [ ] **A** "Why?" on "Value" · cause chain · `WhyButton id={capWhy(game, use)}` · PO:155
- [ ] **A** "Why?" on each market row (Location & demand table) · cause chain · `rentWhy(game, u)` · PO:329
- [ ] **A** "Why?" on "Property tax" (Income & expenses) · cause chain · `taxWhy(game)` · roll known · PO:456
- [ ] **A** Tenant name links in "Top tenants" · open the tenant's books · `openBiz(t.fid)` via `BizLink` · PO:418

### Figures

Six key figures (PO:150-188)
- [ ] **F** "Value": {usd}; sub "${n}/sf · range {low – high}" or "· ask {usd}"; tooltip carries the value bridge · `marketAppraisal`, `rentableSf`, `band`, `marketValueBridge` · PO:151-155
- [ ] **F** "NOI / yr": {usd}; sub "{n}% cap on ask|value"; "· estimate" tag · `inPlace(rec, game, bbl, value).noi` · PO:156-159
- [ ] **F** "Occupancy": "{n}%"; sub "fully let · {sf} unlettable" / "{sf} let of {sf}" / "market estimate" · `occRead(rec, roll)` or `inPlace(...).occ` · PO:160-164
- [ ] **F** "Rent vs market": "${n}"; sub "market ${n} · at market | over by {n}% | under by {n}%" or "market rent · no roll disclosed" · area-weighted `rentPsf` and `flatsRollPsf` against `useRentPsfYr` / `flatsMarkPsf` · PO:165-174
- [ ] **F** "WALT": "{n} yrs" / "annual" / "—"; sub "{n} lease(s) · {n}% roll in 2 yrs" / "flats let on annual leases" / "no commercial leases" / "no roll disclosed" · `walt(roll, month)`, `rollShare` · PO:175-181
- [ ] **F** "Demand": {n}; sub "▲ +{n} since {year}" / "▼ −{n} since {year}" / "steady since {year}" · "score {n}" · `demandNow`, `blockReport(...).drift`, `scoreParts(...).score` · PO:182-186

1 The building (PO:275-299)
- [ ] **F** "Use" · `useLabel`, `mixLabel` · PO:277
- [ ] **F** "Rentable area": "{sf} · {n}% of gross" or "{sf} · {sf} unlettable" · `rentableSf`, `rentableRatio`, `unlettableRemainderSf` · PO:278-279
- [ ] **F** "Gross area" · `rec.bldgArea` · PO:280
- [ ] **F** "Floors": "{n} · {n} × {sf} {use} · {n} of flats" · `rec.floors`, `stacksOf` · PO:281-284
- [ ] **F** "Built": "{year} · {n} yrs old" · `rec.yearBuilt` · PO:285
- [ ] **F** "Lot": "{sf} · {zone}" · PO:286
- [ ] **F** "FAR used / max": "{n} / {n}" (tooltip: buildable at max) · `farMaxFor(rec)`, `maxBuildable(rec)` · PO:287-289
- [ ] **F** "Grade · score": "Class {grade} · {n}/100" · `scoreParts`, `buildingScore` · PO:290-294
- [ ] **F** "Building score": "{n}/100 · quality {n}/40 · condition {n}/35 · newness {n}/25" · `buildingScore` · PO:295
- [ ] **F** "Condition": "{word} · renovating to {month}" · `m.cond`, `h.renovatingUntilM` · PO:296
- [ ] **F** "Landmark": "designated · façade protected" · `game.landmarks[bbl]` · PO:297

2 Location & demand (PO:313-339; note = `districtLabel(rec)`)
- [ ] **F** "Demand": "{n} / 100" · `demandNow` · PO:315
- [ ] **F** "Location score": "{n} / 100" · `scoreParts(...).location` · PO:316
- [ ] **F** "Site": tags and "+{n}% on land" · `rec.corner`, `rec.shoreM`, `rec.corridorM`, `rec.locPremium` · PO:317
- [ ] **F** Table columns "Market", "Rent here", "District rent", "District vac.", "City avail." (one row per use) · `useRentPsfYr`, `submarkets(...).legs[u]` with `legRent` and `legVacancy`, `availability(game.econ, u)` · PO:319-338

3 Tenants (PO:343-435)
- [ ] **F** No roll: "Occupancy": "{n}% (market estimate)"; "Rentable area"; "Market rent": "${n} /sf/yr" · PO:348-352
- [ ] **F** "Commercial leases": "{n} · {sf}" · `roll.tenants` · PO:377
- [ ] **F** "Spaces let": "{n} of {n}" · `unitStatus(rec, roll, month)` · PO:378
- [ ] **F** "{Use} let": "{sf} of {sf} · {n} tenant(s)" · PO:379-386
- [ ] **F** "Occupancy" · `occLabel(occRead(rec, roll))` · PO:387
- [ ] **F** "WALT": "{n} yrs" · PO:388
- [ ] **F** "Free rent owed": −{usd} · `remainingAbatement(roll, month)` · PO:389
- [ ] **F** "Apartments": "{n} of {n} let · {sf} each" · `unitStatus`, `avgUnitSf` · PO:390
- [ ] **F** "Rent per flat": "{usd}/mo · market {usd}" · `flatsRollPsf`, `flatsMarkPsf` × unit sf ÷ 12 · PO:391-393
- [ ] **F** Expiry table: "Expiring" by year for 5 years plus "Later", row "% leased sf" · `t.endM` · PO:395-406
- [ ] **F** "Top tenants" table columns "Top tenants", "sf", "Rent $/sf", "vs mkt", "Ends", "Credit" (top 5; " · free to {month}" tag; "and {n} more · Rent roll tab") · `t.sf`, `t.rentPsf`, `recoveryOf(t)`, `t.endM`, `CREDIT_LABEL`, `t.freeUntilM` · PO:408-432

4 Income & expenses (PO:481-500; note "market estimate" / "contract basis" / "disclosed roll")
- [ ] **F** Statement table columns "Per year", "$ / yr", "$ / sf" · PO:483-494
- [ ] **F** Lines with a roll: "Rent", "Expense recoveries", "Effective gross income", "Operating expenses", "Property tax", "Management fee", "Replacement reserve", "Ground rent", "NOI", "Free rent this year" · `operatingStatement(rec, econ, roll, …)` (`baseRent`, `recoveredOpex + recoveredTax`, `egi`, `opex`, `tax`, `mgmt`, `reserve`, `groundRent`, `noi`, `freeRent`) · PO:451-462
- [ ] **F** Lines without a roll: "Rent", "Expense recoveries", "Effective gross income", "Operating expenses", "Property tax", "Management fee", "NOI" · `noiLines(rec, econ, cond, false, condIdx)` · PO:468-478
- [ ] **F** "Expense ratio": "{n}%" · costs over EGI · PO:496
- [ ] **F** "Leakage": "{n}%" · `os.leakage` · roll known · PO:497
- [ ] **F** "Your tax share": "{usd} / yr" · `propertyTaxYr(rec, m.h, game.econ)` · owned, not ground-leased · PO:498

5 Debt & equity (PO:517-536; owned only; note "owned since {month}")
- [ ] **F** "Lender" (or "Debt": "unlevered") · `loanLender(loan)` · PO:519
- [ ] **F** "Balance": "{usd} · {n}% floating|fixed" · PO:520
- [ ] **F** "Matures": "{month} · IO to {month}" · PO:521
- [ ] **F** "Mezzanine": "{usd} @ {n}% · due {month}" · PO:522
- [ ] **F** "Debt service": "{usd} / yr" · PO:523
- [ ] **F** "DSCR": "{n}× · min {n}×" · `dscr` · PO:524
- [ ] **F** "LTV": "{n}% · max {n}%" or "· no LTV test" · `ltv`, `ltvTested` · PO:525
- [ ] **F** "Cash flow": "{usd} / yr" · NOI less debt service · PO:526
- [ ] **F** "Sponsor equity" (syndicated) or "Equity" / "Equity · yours {n}%" · `syndicateView`, value less debt times your share · PO:527-529
- [ ] **F** "Cost basis" · `h.costBasis` · PO:530
- [ ] **F** "Depreciation taken" · `h.deprTaken` · PO:531
- [ ] **F** "Return to date": "{n}× · IRR ±{n}%" · `returnsToDate(game, parcels)` · PO:532-534

6 Valuation (PO:548-565)
- [ ] **F** "Appraisal" (tooltip: opinion range) · PO:550
- [ ] **F** "Value / sf": "${n} rentable · ${n} gross" · PO:551
- [ ] **F** "Cap rate on value" · PO:552
- [ ] **F** "Asking price": "{usd} · {n}% cap · at value | ±{n}% vs value" · `listing.ask` · listed · PO:553
- [ ] **F** "Listed": {month} · `listing.listedM` · PO:554
- [ ] **F** "Replacement cost": "{usd} · ${n}/sf gross" · `replacementCost(rec, econ) + landValue(rec, econ)` · PO:555
- [ ] **F** "Value / cost new": "{n}×" · `assetValue(...)` over cost new; red above 1 + `DEV_MARGIN` · PO:556-559
- [ ] **F** "Last sale": "{usd} · {month} · {outcome}" or "none on record" · `propertyTimeline` · PO:560-562
- [ ] **F** "Tax assessment" · `h.assessed ?? h.costBasis` · owned · PO:563
- [ ] **F** Neighbourhood block (same as under Site) · PO:252

### Notices

- [ ] **N** "The owner has not shown a rent roll. Open a conversation or wait for a listing to see the leases." · no roll · PO:353

---

## 8. Other

### 8a. Workout desk (a loan in default)

Renders: `WorkoutDesk` (PDS:181-260), mounted on the file itself above the vitals (PF:206) and above the Classic tabs (PP:291). It is not inside any drawer tab. Shown when `game.workouts[bbl]` exists and the deed has a loan.

- [ ] **A** "Cure — {usd}" (tooltip "{usd} short" or "Pay cure; default closes") · cures the default · `cureDefault(bbl)` · disabled when liquidity < cure (cash, plus the line unless the cause is a covenant breach) · PDS:234-237
- [ ] **A** "Request forbearance · {usd}" (tooltip: fee, paydown, term, rate and "cash sweep", or "Lender very unlikely to agree.") · asks the lender for time · `askForbearance(bbl)` · not yet filed and not asked before (`w.asks < 1`) · PDS:238-245
- [ ] **A** "Deed in lieu" (tooltip "Debt settled in full, no deficiency. Smaller mark than auction.") · hands back the keys · `handBackKeys(bbl)` · always · PDS:246-249
- [ ] **F** Heading "In default · {lender}" / "Forbearance · {lender}" / "Foreclosure filed · {lender}" · `w.stage`, `w.lender` · PDS:207-210
- [ ] **F** Cause and clock: "Matured unrefinanced." / "Covenant breach, uncured." / "Payments missed." then "Auction {month} ({n} mo). Auction prices below distress sale." / "Debt service fundable: no filing while current." / "Filing {month} ({n} mo)." · `w.cause`, `w.decideM`, `fundableNow` against the monthly payment · PDS:211-222
- [ ] **F** "Balance owed" · `h.loan.balance` · PDS:224
- [ ] **F** "Value" · `ownedHoldingValue(game, parcels, h)` · PDS:225
- [ ] **F** "Equity" · value less balance · PDS:226
- [ ] **F** "Loan": "Recourse · shortfall is yours" or "Non-recourse" · `h.loan.recourse` · PDS:227-228
- [ ] **F** "Cure amount" · `w.cure` · PDS:229
- [ ] **F** "Liquidity (cash + line)" or "Cash on hand" · `game.cash` + `locAvailable(game, parcels)` · PDS:230
- [ ] **F** Lender mood sentence · `workoutMood(game, w.lender, w.bbl).why` · PDS:232
- [ ] **N** "Equity above debt. Deed in lieu forfeits it; cure or sell." / "Recourse: auction shortfall is yours. Deed in lieu: no deficiency." / "Non-recourse, debt above value. Deed in lieu costs the building only." · PDS:251-257

### 8b. Buying a building you do not own (the `deal` tab when not owned; Classic and map card only, never the drawer)

"On the market" / "Under contract" block (PD:1314-1398)
- [ ] **F** "Ask": "{usd} · {n}% cap" · `listing.ask`, `goingIn(...)` · not on the map card · PD:1326-1329
- [ ] **F** "Loan basis" (tooltip "Outstanding debt; ask anchored to it, not appraisal.") · `listing.loanBasis` · PD:1330-1332
- [ ] **F** "Agreed price" · `talks.agreedPrice ?? talks.theirPrice` · under contract · PD:1322
- [ ] **F** "Must fund by": {month} · `contract.closeByM` · PD:1334
- [ ] **F** "Deposit posted" · `contract.deposit` · PD:1335
- [ ] **F** "In-place NOI / yr" or "NOI / yr (mkt est.)"; "Going-in cap" (or "— no income"); "Stabilised pro-forma": "{usd} · {n}%" · `goingIn`, `proFormaNOIYr` · under contract · PD:1346-1357
- [ ] **F** "Occupancy (in place)" or "Occupancy (mkt est.)"; "In place": "{n} lease(s)" · PD:1358-1368
- [ ] **F** "Land": "${n} /sf of lot" · not built · PD:1372
- [ ] **F** "Partial construction": "{n}% built · {n} fl {use} · {usd} equity to complete" · `listing.halfBuilt`, `takeoverEquityNeed` · PD:1373-1384
- [ ] **N** Contract note `contract.note` · PD:1390

Offer desk (`OfferDesk`, AD:883-1137; listed, no contract yet)
- [ ] **A** Slider "Your offer" (price is typeable; marks "−15%", "−5%", "ask") · local · AD:951-970
- [ ] **A** Checkbox "Best and final (rejection ends talks)" · local · hidden once the seller is final · AD:1096-1101
- [ ] **A** "Offer {usd}" / "Counter at {usd}" (+ " — final") · `offer(bbl, price, isFinal)` · disabled at the talks limit (`MAX_TALKS`) · AD:1103-1109
- [ ] **A** "Pay ask · {usd}" (tooltip "Offer at ask. Seller may still counter.") · `offer(bbl, price, false)` · no talks yet · AD:1110-1118
- [ ] **A** "Take {usd}" (tooltip "Under contract. {usd} deposit hard today; balance due in 3 mo.") · `acceptCounter(bbl)` · talks open · AD:1121-1124
- [ ] **A** "Walk away" · `walkAway(bbl)` · talks open · AD:1125
- [ ] **A** "Value" fold (summary "Appraisal {usd} – {usd}") · AD:979-982
- [ ] **A** Glossary terms "Going-in cap", "Stabilised pro-forma" · AD:978, AD:985
- [ ] **F** "In-place NOI / yr, after taxes" or "NOI / yr (mkt est.)" · `inPlace(rec, game, bbl, offer)` · AD:977
- [ ] **F** "Going-in cap" · AD:978
- [ ] **F** "Stabilised pro-forma": "{usd} · {n}%" · `proFormaNOIYr` · AD:985
- [ ] **F** "Market cap rate": "{n}% {class} on {usd} stabilised NOI · below market price | at market | above market price" · `capRateFor`, `marketValueBridge`, `priceVerdict` · AD:990-1003
- [ ] **F** "Cash to close": "{usd} all-cash · ~{usd} at 65% LTV · available {usd}" · `spendable(game, parcels).total` · AD:1006-1013
- [ ] **F** "Leasing outlook": "{n} sf vacant · {n} firms looking for {use} space in town ({n}k sf)" · `useVacantSf`, `lookingFor` · AD:1016-1024
- [ ] **F** "Seller: {name}. {blurb}" and "{n} properties · {usd} assets · {n}% LTV | no debt · {usd}/yr after debt service" · `sellerOf`, `sellerProfile`, `ownerAt` · AD:1033-1046
- [ ] **F** Talks: "Seller price", "Your offer", "Gap", "Rounds" ("{n} of {n}" or "Seller final"), "Status" · `game.talks[bbl]` · AD:1049-1072
- [ ] **F** Slider hint (gap, round, typical close band) · `closingBand(seller.kind, …)` · AD:963-969
- [ ] **N** "Not to you." + refusal + "Ask {usd}. Not available to you." · `coldOnDeed` · AD:911-919
- [ ] **N** "First look. From {broker} · exclusive {n} mo." + " Seller distressed; public listing after window." or " Lapsing hurts broker relationship." · early listing · AD:945-950
- [ ] **N** "Distressed seller. Reply on Advance." / "Seller replies on Advance." · AD:1074-1085
- [ ] **N** "Other negotiations: … Limit {n} reached." · AD:1086-1091
- [ ] **N** "Seller final: {usd}." · AD:1129-1131
- [ ] **N** "Agreed price: under contract, {usd} deposit hard. 3 mo to finance and close or forfeit deposit." · AD:1132-1134

Funding the close (`BuyButtons`, AD:1142-1511; only against an agreed price or a named off-market ask)
- [ ] **A** Stage tabs "Thesis", "Structure", "Commit" · local · AD:1290-1307
- [ ] **A** "Structure the stack ▸" · AD:1325-1327
- [ ] **A** Lender buttons (one per product: "{label} · {n}% ({n}% all in) · lends {n}% LTV" or "· won't quote", plus a staying-power tag) and "All cash" · picks the loan · local `setProduct` · AD:1336-1360
- [ ] **A** Slider "Leverage" (marks "cash", "half", "max") · AD:1367-1379
- [ ] **A** "◂ Thesis", "Review & commit ▸", "◂ Structure" · AD:1445-1448, AD:1479
- [ ] **A** Fund split control (slider, "All fund", "All mine") · `setFundSplit` · AD:1476
- [ ] **A** "Close at {usd} · {usd} equity" (or the custom label "Buy at {usd}") · `closeDeal(bbl, product, lev)`; off-market `buyOff(bbl, product, lev, bid)` · disabled when equity > purse · AD:1480-1491
- [ ] **A** "Terminate" (tooltip "Terminate contract. Seller keeps deposit.") · `walkAway(bbl)` · listed deals only · AD:1492-1497
- [ ] **A** "Why?" on "Coupon" · `loanWhy` · AD:1459-1460
- [ ] **F** Thesis: "Unlevered at {usd}."; "In-place NOI / yr" or "NOI / yr (mkt est.)"; "Occupancy (in place)"; "Going-in cap"; "Stabilised pro-forma"; land: "Price" · AD:1311-1322
- [ ] **F** Structure: advice line (`deskAdvice`); binding-test sentence (ten variants by `max.bind`); Verdict "{label} · {usd} · {n}% LTV" / "{n}% all-in" / leverage note with cash-on-cash · `buyQuote(game, parcels, bbl, price, id, 1)` · AD:1361-1443
- [ ] **F** Commit: "Going-in cap", "Coupon", "Debt yield", "Annual debt service", "Terms", "Year-1 cash flow", "Cash-on-cash", "Equity to close" ("{usd} · {usd} already posted") · AD:1456-1474
- [ ] **N** "Negative leverage on all lenders: cheapest {n}% all-in vs {n}% going-in yield. Defaulted to all cash." · AD:1362-1366
- [ ] **N** "All cash." / "Lender declines on property condition. All cash or another lender." / "Lender not quoting. All cash or another lender." / "Supportable loan below $100K minimum. All cash only." / "Income supports no loan. All cash only." · AD:1421-1427
- [ ] **N** "Short {usd} · raise cash or free line capacity." or "· call capital or use firm cash (Capital → Debt)." · AD:1499-1506

Off-market block (PD:1400-1505)
- [ ] **A** "Approach the owner" · `approach(selectedBBL)` · not listed, no approach on record · PD:1499
- [ ] **A** "Approach owner again" (tooltip "{n} mo until re-approach") · `approach(selectedBBL)` · owner declined; disabled until the reopen month · PD:1479-1488
- [ ] **A** Slider "Counter" (0.70 to 0.98 of the ask; marks "−12%", "−5%") and "Counter · {usd}" · `counterOff(bbl, px)` · owner named an ask and you have not countered · AD:731-746
- [ ] **A** Blind bid: slider "Your bid" (0.5× to 4× appraisal; marks "0.8×", "appraisal", "1.5×", "2×") and "Bid {usd}" · `bidBlind(bbl, bid)` · owner will not name a price · AD:828-861
- [ ] **A** Blind bid: "Approach again" · `approach(bbl)` · conversation expired · AD:806
- [ ] **F** "Owner's ask"; "vs. appraisal"; "Good until" · `game.approaches[bbl]` (`ask`, `askM`, `q`), `CLOSE_WINDOW_M` · PD:1435-1437
- [ ] **F** Off-market contract: "Agreed price", "Close by", "Earnest money" · `game.talks[bbl]` · PD:1409-1411
- [ ] **F** Blind bid: "Asking price": "Not disclosed"; "Appraisal"; "Open until"; "Bids made": "{n} · last {usd}" · AD:817-826
- [ ] **N** "Ask named after your bid of {usd}." · PD:1429-1433
- [ ] **N** "Final ask {usd}." / "Ask near seller's floor. Small counters only." / "One counter allowed." · PD:1444-1450
- [ ] **N** "Owner declined {month}. Re-approach from {month}." or "Re-approach available." · PD:1472-1477
- [ ] **N** "Not listed." + " Adjacent owned lots: expect holdout pricing." · `assemblagePressure` > 0.3 · PD:1493-1497
- [ ] **N** Blind bid: "Owner will not name a price. Bid blind."; "Above reserve: deal at your bid. Just below: seller may name an ask. Well below: declined. Far below: talks end."; "{n} bids. Seller patience is limited."; "Price only. If accepted: {usd} deposit goes hard; 3 mo to finance and close."; expired: "Last bid {usd}." or "No bid made." + " Expired after 6 months." · AD:799-804, AD:813-815, AD:843-850, AD:862-864

Disclosed rent roll (`DisclosedRoll`, AD:150-248; PD:1706)
- [ ] **F** Heading "Disclosed rent roll · {n}% leased"; source line "Source: offering memorandum." or "Source: owner." + " Conveys with the deed. Renewals not guaranteed." · `disclosureFor(game, bbl)` · AD:185-190
- [ ] **F** Roll rows: tenant (link), credit, "{sf} · ${n} {recovery} · exp {month}", term-left warning under 24 months; "Vacant": "{sf} · ${n}/sf market here"; "apartments · {sf}" with "{n}% let" · AD:191-222
- [ ] **F** Statement: "Base rent", "Recoveries", "Effective gross income", "Operating expenses", "Management", "Property tax at {usd}", "In-place NOI / yr", "Going-in cap" · `operatingStatement` on `asIfOwned(...)` · AD:231-240
- [ ] **N** "No rent roll" / "Not disclosed. Occupancy and income shown are market estimates. Approach the owner for the rent roll." · AD:156-165
- [ ] **N** "0% leased." · AD:223-225
- [ ] **N** "Assessment resets from {usd} to sale price." · more than 5% apart · AD:243-245

Owner block on a deed you do not own (PD:672-728)
- [ ] **A** Owner line (click, tooltip "Owner financials") · opens the firm, or the owners list · `openViewOn("players", …)` then `openFirm(o.id)` or `setPage("players")` · PD:680-687
- [ ] **A** Links to the owner's other properties (up to 4) · `focus(b, true)` · PD:715-722
- [ ] **F** "Owned by {name} · {style} · {n} properties · In receivership | Distressed seller" · `ownerAt(game, parcels, bbl)` · PD:688-693
- [ ] **F** "{usd} assets · {usd} debt · {n}% LTV | unlevered · {usd}/yr after debt service" · `o.sheet`, `o.income` · PD:700-704
- [ ] **F** Doctrine sentence (`DOCTRINE`, PD:67-79) or `o.note`; standing line `o.standing`; "and {n} more" · PD:705-724

Map card footer (`BuyCta`, PD:1777-1805; listed deed you do not own, map card only)
- [ ] **A** "Make an offer ↓" / "Negotiation ↓" / "Fund the close ↓" · scrolls to the buy desk · PD:1800-1802
- [ ] **F** Price and "ask · {n}% going-in" / "no in-place income" / "land" / "under contract · fund by {month}" · PD:1797-1798

### 8c. Map card and special parcels

- [ ] **A** Map card header: "full view" (tooltip "Open full property page") · `setPage("property")` · PD:553
- [ ] **A** Map card header: "×" · `select(null)` · PD:554
- [ ] **F** Map card header: "{n} sf", "${n}/sf avg rent", "${n}/sf value" (built) or "{n} sf lot" · `readMemo` · PD:535-552
- [ ] **A** Glance card: "Open file" · `setPage("property")` · GC:123
- [ ] **A** Glance card: "Sell" / "Listed · bids" · `openProperty(bbl, "deal")` · owned · GC:124
- [ ] **A** Glance card: "☆ Watch" / "★ Watching" (tooltip "Alert when listed") · `toggleWatch(bbl)` · not owned · GC:125-130
- [ ] **A** Glance card alert line ("… →") · opens the tab that needs you · `openProperty(bbl, tab)` · owned and something is urgent (`needsYou`, GC:36-50) · GC:119-121
- [ ] **F** Glance card figures: "Land", "Value", "Ask", "Cap at ask" or "NOI / yr", "Occupancy", "Ask / sf" or "Value / sf", "DSCR (last 12 months)" or "Cash flow / yr"; facts line (use, size, floors, year, lot, average rent against market, WALT, buildable, owner) · GC:88-118
- [ ] **F** Reserved land card (`ReservedCard`, PD:105-146; no actions except "×"): chips kind, zone, "NOT ON THE MARKET"; "Homes", "Built as", "Built", "Average house", "Average lot", "Platted lots", "Leapfrog", "Land", "Floor area", "This season", "In the floodplain", "Area"; reason line ("Owner-occupied homes. Not for sale." and two variants) · `city.reserved[bbl]`
- [ ] **F** House card (`HouseCard`, PD:387-419): chips "HOUSE", zone, "NOT ON THE MARKET"; "House", "Owner", "Sold", "Value" (`houseValue`), "Rent" (`sfrRentMo`, rentals only); then the Lots card · `game.homes.units[bbl]`

### 8d. Classic page pieces that sit around the desks and are not in the drawer (PP)

- [ ] **A** "Appeal the assessment · {usd}" (tooltip "Fee {usd} · cash {usd}") · files a tax appeal · `appealTax(bbl)` · `taxAppealQuote` returns a quote; disabled when cash < fee; closes the Rent roll & ops tab (Overview on land) · PP:158-162. In the new file the same action exists only as a "move" (PF:195).
- [ ] **F** "Property-tax appeal": "Tax assessment", "Market value", "Potential annual saving", "Appraisal + counsel", "Decision" ("{n} mo · {n}%") · `taxAppealQuote(game, parcels, bbl)` · PP:149-157
- [ ] **F** "Assessment under appeal": "Tax roll", "Filed value", "Decision", "Odds as filed" · `h.taxAppeal` · PP:138-147
- [ ] **N** "Fee non-refundable. If denied: assessment unchanged, 3-yr wait to refile." · PP:164-166
- [ ] **F** Build tab, job under way: heading "Under construction" or "Conversion under way"; "Program"; "Build-to-suit" ("{tenant} · {sf} @ ${n}/sf · {n} yrs"); "Budget"; "All-in cost to date" ("{usd} · ${n}/sf"); "Lease-up reserve" ("{usd} · released at delivery"); "Delivers"; "Equity funded" ("{usd} of {usd}"); "Equity remaining"; "Contingency used" ("{usd} of {usd}") · `game.developments[bbl]` · PP:333-381. The drawer shows only the shorter ParcelDesk "Construction" block.
- [ ] **F** Header stat strip for land and leased fees: "Appraisal", "NOI / yr" or "Ground rent / yr", "Your role": "leased fee", "Occupancy", "Cash flow / yr", "Debt", "DSCR (last 12 months)", "Equity" or "Sponsor equity", "Value / cost new" · PP:178-215
- [ ] **F** Header facts line: "Cash flow", "Debt", "DSCR", size line, "Lot", "FAR", "Demand", "Spaces", "WALT", "Leakage", "Free rent owed", "Value / cost new", "Equity", "Return", "Lessee" · PP:218-260
- [ ] **A** Header buttons: "Make an offer ▸" / "Negotiation ▸" / "Fund the closing ▸"; "☆ Watch" / "★ Watching" (`toggleWatch`); "Sell" / "◆ Listed · view bids"; "⌖ Map" (`focus(bbl, true)`) · PP:262-287

### 8e. Code that is present but cannot be reached

`ParcelPanel` is mounted without `embedded` in exactly one place, the map card (`ui/RightPanel.tsx:161`), always with no tab. With no tab, `on(t)` is true only for `deal` on a deed you do not own (PD:503-505). So these never render at this commit:

- [ ] **A** "Appeal assessment · {usd}" · `appealTax(selectedBBL)` · inside "Assessment watch", gated `!embedded && on("summary") && holding` · PD:1724-1741 (figures "Tax roll", "Market evidence", "Potential annual saving")
- [ ] **A** `RefiGlance` "Refinance →" · `openProperty(bbl, "money")` · gated `on("money") && tab === undefined` · PD:1292, RD:487-536 (Verdict "Best quote · {lender}")
- [ ] **A** `DevelopGlance` "Open the Build desk →" · `openProperty(bbl, "build")` · gated `on("build") && tab === undefined` · PD:1539, DD:124-154
- [ ] **N** The map-card-only filter on the Developable card (`tab === undefined`) · PD:608
- [ ] **N** `GroundLeaseSection` and `ListSection` are re-exported from ParcelDesk (PD:57-60) but not rendered by `ParcelPanel`; they live in AD:1533-1679 and are used from other pages. Not inventoried here.

---

## Shared pieces

Helpers used by more than one tab or desk.

| Piece | File | Used by |
|---|---|---|
| `Row` (label, value, strong, bad, tooltip, optional "Why?") | SH:319-336 | every desk |
| `ShortBy` ("Cash + line {usd} · need {usd}") | SH:415-424 | Money (payoff), Sell (buyouts, land buyback), demolition order, tax appeal |
| `Verdict` (one large answer with a tone) | SH:348-358 | Refinance, funding a purchase, map-card glances |
| `LocSplitHint` (cash and line split) | SH:365-379 | Adaptive reuse, funding a purchase |
| `Slider` (marks are clickable; `editable` makes the value typeable) | `ui/Slider.tsx` | Minimum lease, Sell (ask, counters, reprice), Refinance, Land desk (FAR), Build desk, buy desks |
| `WhyButton` ("Why?" cause chain) | `ui/WhyChain.tsx:16` | Site grid, Overview, Refinance, Build desk, demolition order, Rent roll |
| `BizLink` (tenant's books) | `ui/BizSheet.tsx:37` | Rent roll, Overview top tenants, Disclosed roll, Stacking list |
| `FirmLink` (opens a firm) | `ui/FirmLink.tsx:14` | Sell (bidders, offer line) |
| `Gloss` (glossary term) | `ui/Glossary.tsx:101` | Site grid, buy desks |
| `Neighbourhood` | SH:260-317 | Site, Overview memo |
| `ResidualRead` | PDS:487-530 | Site (vacant land), inside the Land desk |
| `AssembleSection` | PDS:538-680 | Assembly card on Site, inside the Land desk, Portfolio row (`PortfolioPage.tsx:788`) |
| `RefiSection` | RD:23-475 | Money (with a loan, and free and clear); also Portfolio and Debt pages |
| `HomesCard` | PD:314-381 | Site (plat lot), House card, new shell (`ui/next/BuildingFile.tsx:156`) |
| `LandProForma` | PD:242-306 | Land development card |
| `AskNudge` | AN:11-35 | Management (all uses and per use) |
| `OpsChoices` | OC:21-94 | Management; a compact form on the Leasing page |
| `InstructionFields` | AD:272-289 | Sell, before and after listing |
| `SaleAcceptConfirm` | SC:5-46 | Sell (accept, 1031, take a bid) |
| `ValueBridgeFold`, `bridgeTitle`, `priceVerdict` | VB:72-102 | Sell, Offer desk, Overview "Value" tooltip |
| `FundSplit` | FS:19-58 | Build desk, funding a purchase |
| `StackingList` | SL:10-111 | Rent roll (vacant floors only) |
| `RentExposure` | IV:195-225 | Rent roll |
| `readMemo` | PO:73-113 | Overview, map card header |
| `occRead`, `occLabel`, `occTitle`, `band`, `apMid`, `goingIn`, `useLabel` | SH:20-113 | every desk that quotes occupancy, an appraisal range or a going-in yield |
| `LineChart` | `ui/Chart.tsx` | Track record |
| `consentFor` (JV or fund consent reasons) | `engine/vehicles.ts` | Money (pay off, pay down, mezz), Sell (1031) |

## Counts

Checkboxes per desk. A segmented control or chip row counts once (its buttons are listed inside the entry); a table counts once with its columns listed.

| Desk | Actions | Figures | Notices |
|---|---|---|---|
| 1. Rent roll & ops | 25 | 54 | 8 |
| 2. Money | 17 | 61 | 8 |
| 3. Sell | 30 | 60 | 17 |
| 4. Convert / build | 42 | 76 | 18 |
| 5. Site | 28 | 152 | 15 |
| 6. History | 0 | 3 | 2 |
| 7. Summary / overview | 4 | 66 | 1 |
| 8. Other | 49 | 51 | 19 |
| **Total** | **195** | **523** | **88** |

## Redone 2026-12-03: Money → the Debt tile

The Debt tile opens the debt panel on the page (`src/ui/panels/file/Debt.tsx`). Where each part of section 2 went:

| Old | Now |
|---|---|
| Debt box (balance, coupon, holder, IO, debt service, lease-up reserve, balloon, mezz, DSCR, LTV, rate cap) | "The loan" lever, every row kept |
| Pay off, amount box, Cure, 10%, 25%, Pay down | "Pay down" lever: one slider with Cure / 25% / 50% / Pay off marks; the full amount becomes Pay off |
| Buy rate cap (both places) | "Rate cap" lever (floating loans only) |
| Refinance desk: lender table, show all, pick, amount slider with half / 80% / max, before/after, button | "Refinance" lever: three cheapest lenders first, "N more quoting", "N not quoting", amount slider, before → after, the full terms on demand |
| Private bridge quotes (Take / Pass), mezz (Place mezz) | "Second loan" lever (and "Private offers" with no loan) |
| Borrow against it (free and clear) | "Borrow against it" lever |
| Track record charts | History drawer (top) |
| Monthly cash statement | Dropped on purpose: the same lines a year are on "The money" card with $/sf; a month is a twelfth of it |
| Verdict sentence and advice line | Replaced by the before → after rows and the capital stack bar |
| Ground-leased fee's cash statement | Stays in the Money drawer, which now opens only for a ground-leased fee |

## Redone 2026-12-03: Sell → the Value tile

The Value tile opens the sale panel on the page (`src/ui/panels/file/Sale.tsx`). Four steps across the top (Price, On the market, Offers, Closing); one price line carries the appraisal range, the price below which you pay in at the close, your ask, the broker's instructions, every bid and the offer; one bar shows where the price goes (costs, lender, tax, partners, you). Where each part of section 3 went:

| Old | Now |
|---|---|
| Value bridge fold, appraisal band | The band on the price line; the bridge stays in the classic file |
| Ask slider with quick / fair / reach / market-cap marks, ask cap vs market cap | Drag the ask on the line (arrow keys too); the same four marks; "A buyer reads x% … market cap y%" |
| Auto-accept / auto-decline boxes, set / withdraw instructions | "The broker may: take anything over… / pass on anything under…": each one a handle on the line; "Give the broker these" / "Withdraw instructions" |
| Marketed / off-market buttons with fees | Two choices with the fee in dollars; the bar re-prices for the one picked; one "List it" button |
| Bid table (bidder, price, vs appraisal, plan, read), take it, counter, best and final | A bid list; click one to pin it on the line and price it in the bar; Take it (net) / Counter (drag the counter on the line); best and final |
| Offer: buyer cap, market cap, NOI, occupancy, vs ask, accept / close now, 1031, decline, counter with +3% / +8% / ask | Offer card with the same rows; Accept / Close now, 1031 (with the replacement minimum), Decline, Counter on the line |
| Reprice slider, delist | Drag the ask on the line → "Cut / Raise the ask to"; "Take it off the market" |
| Confirm modal | The same modal (SaleAcceptConfirm) |
| Syndicate / JV / fund / sell a stake 25% or 49% | "Sell a stake" or "Partners" lever |
| Leasehold buyback / land sale-leaseback | "Sell the land, lease it back" or "The land (sold)" lever |

## Redone 2026-12-03: Convert / build → the Build studio

The Zoning tile on a lot (and "Build" under the card) opens the studio (`src/ui/panels/file/Build.tsx`). The stage shows the lot in section: the dashed zoning outline, the scheme floor by floor in its uses' colours, and the profit at every height on the same floor scale. Drag the roof (storeys) or the side (footprint); point at a bar to try a height, click to keep it. "3D model" shows the same scheme in the city's own renderer. Where each part of section 4 went:

| Old | Now |
|---|---|
| Verdict: profit, yield and hurdle, equity, months, the verdict sentence | The verdict block: profit, equity, months, a meter of yield against the hurdle, the same sentence |
| Best schemes here | "Best here" chips |
| Use chips, product type, shops (auto / on / off), mixed split sliders | "Use" lever |
| Quality tiers | "Quality" lever, each tier with its blurb |
| Floors slider, footprint slider, FAR-limit note | Drag on the stage (the roof and the side handles); the outline is the zoning |
| Form (setback shapes), every facade, colourway, ground floor, roof and crown, landmark tower, trim | "Look" lever: the seven quick looks; everything else one click away in the full desk ("Every facade, ground floor, roof and crown") |
| Contract (GMP / cost-plus), lender, loan slider, takeout float / cap / lock, terms, why the advance is what it is | "Contract and loan" lever |
| Build-to-suit listing (term, list, pull, back to spec), raise (close now, cancel), who pays | "Tenant and partners" lever |
| Pro forma table | "Pro forma" lever (the same table) |
| Numbers fold (cost, land, worth, tax, at close, cushion) | Dropped from the card on purpose: the pro forma carries them; the full desk keeps the fold |
| Fund split, Break ground | Under the levers, as before |
| Construction under way | The studio shows the job (building, budget, loan, delivery, pre-lets, progress); "The job in full" opens the desk |
| Adaptive reuse (apartments / mixed, budget, yield, convert) | "Convert" on a standing building |
| Farmland / land development | Points to the land desk |

## Redone 2026-12-03: History → the story

"History" under the card opens the story (`src/ui/panels/file/History.tsx`). The stage draws NOI, occupancy or in-place rent across every recorded quarter, the months you have owned it shaded, and a lane of the deed's events on the same clock; the card shows returns to date, the change since purchase, and the events as a list (pointing at one lights both).

| Old | Now |
|---|---|
| Track record: occupancy, rent, NOI rows and three line charts | One chart with a NOI / Occupancy / In-place rent switch; a crosshair reads all three for any quarter; the change since purchase in the card |
| Timeline list (title, detail, date) | The events lane on the chart and the list in the card |
| (new) Returns to date | Multiple, IRR, years held, equity in against cash back and equity now (returnsToDate, the exit card's own) |


## Redone 2026-12-03: Site → the block

"Site" under the card, the Land value tile on a lot and the "Ground lease or assemble" to-do open the site (`src/ui/panels/file/Site.tsx`). The stage is the block as the city drew it: this deed and the lots around it (every deed that touches it and every lot within a short walk on the drawing), coloured by Owner, Land $/sf or Built FAR. Point at a lot for its numbers; click it to read it in the card; a + marks a vacant lot of yours that can join, and the lots picked are outlined with the site. Farm tracts and plat lots keep the classic drawer (the land developer's and lots desks).

| Old | Now |
|---|---|
| Residual read: best use, residual land value, market land value, set by whom, hold value, not feasible | The land value block: value, $/sf, lot, who sets the price and why, and a bar for each buyer's bid (builder, holder, sales) against the price |
| Assemble: candidate list, blocked list and reasons, select all clear, site after merger, was, plate efficiency, land value change, survey/title/legal, loan payoff, cash at closing, Assemble | "Assemble" lever: the same lists, picks shared with the plan, before → after for land, buildable, rentable gain and land $/sf, the fees and payoff, Assemble · total |
| Part of an assemblage → open the site | The same line and button in place of the levers |
| Zoning variance: FAR slider, district envelope, prior variance, requested, fees, hearing, findings, counsel reads, builder's residual, adds-nothing sentence, File / File anyway, pending application, granted/refused record, landmarked | "Zoning" lever: a FAR ruler (allowed, densest on block, built, the ask dragged), before → after for FAR, buildable and the builder's bid, fees and hearing, counsel's read, the three tests as ticks, the adds-nothing sentence, File / File anyway; pending and past decisions; landmarked note |
| Ground lease: review fixed / CPI / FMV, term slider, rent, owner expenses, net, reviews, at term, offer, on offer + withdraw, blocked by mortgage / facility | "Ground lease" lever: the three reviews as choices, term slider, the same rows, Offer, Withdraw, the blocked lines |
| Leased fee: lessee, rent, expenses, net, review, leased-fee value, reverts, lessee building | The leased-fee block: a bar of the term used, the same rows |
| Neighbourhood: jobs, residents, storefront, since 2000, hiring, employment mix, transit | "Neighbourhood" lever: the same rows and a bar of the employment mix |
| Adjoining lots (select) | The plan; "Open its file" on any lot picked |
| (new) Who owns each lot next door | The Owner colouring and the readout (you, a firm, a private owner, the city) |
| Facts grid, Position, tax appeal, lessee improvement, someone else's construction, Lots and Land development cards | "Facts, position and tax" opens the classic land desk drawer, kept whole |

## Redone 2026-12-03: Buying → the buying file (8b)

A building or lot you do not own (not a house) now opens `src/ui/panels/file/Buy.tsx`
(routed by `PropertyFileSwitch.tsx`); houses keep PropertyPage. No 3D (owner). Every
entry in 8b, and where it went:

- On the market / under contract block → the header chip (Listed · ask / Under contract /
  Not on the market), the Price tile (ask, % vs appraisal band), the price line (ask, loan
  basis as a dashed mark, the seller's closing band), the steps card (agreed price, fund by,
  deposit posted, contract note). In-place NOI, occupancy, going-in, stabilised: the tiles
  (with a Known/Estimate tag) and the readout under the price line. Land $/sf: the readout.
  Partial construction: a notice on the steps card.
- Offer desk → the price line's handle (drag, arrow keys, or type the price) replaces the
  slider; its −15%/−5% marks are replaced by the ask and the seller's usual closing range.
  Best and final, Offer/Counter, Pay ask, Take, Walk away: the steps card. Value fold →
  "Why this price" waterfall (same `marketValueBridge` lines). Market cap rate and verdict →
  the Cap rate tile, the readout and the waterfall's heading. Cash to close → the cash bar.
  Leasing outlook → the Re-let future (vacant sf by leg, flats by occupancy; firms looking).
  Seller line and owner sheet → the Seller tile and the Seller lever (with "Open their file").
  Talks rows → the talk box (rounds as dots). Cold, first look, distress, other negotiations,
  seller final, deposit line: notices and lines on the steps card.
  Dropped: the glossary links on "Going-in cap" and "Stabilised pro-forma" (the readout says
  what each is on its own line).
- Funding the close → "The money": the stack as a bar (loan, deposit posted, your cheque),
  lenders as chips (those that won't quote folded behind a toggle), leverage dial, the
  binding-test sentence, advice, negative-leverage and no-loan notes, the commit figures,
  coupon with its Why?, fund split, Close / Buy at, Terminate, short-by. The Thesis /
  Structure / Commit tabs are dropped: all three now sit in one card, in that order.
- Off-market block → steps card: Approach, Approach again (disabled until the reopen month),
  the one counter (handle limited to 70-98% of the ask), the blind bid (handle 0.5-4×
  appraisal; probes; outcomes; expired). The seller's reserve is never drawn.
- Disclosed rent roll → the Rent roll lever (`DisclosedRoll`, unchanged).
- Owner block → the Seller lever. Facts and deed history → the header's Facts and History
  buttons (a drawer with the memo, the parcel facts, and the timeline). Watch and Map: header.
- New: three futures at your price (hold / re-let / rebuild from the land read's builder bid
  less clearing), the comparison scatter against your own buildings, the steps rail, the Site
  plan on land (no assembly until you own it). No IRR: the engine computes none here.
