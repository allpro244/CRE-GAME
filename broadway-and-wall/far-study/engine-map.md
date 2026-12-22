**report**

ENGINE MAP: WHERE FAR, HEIGHT AND COVERAGE LIMITS LIVE, AND WHAT HAPPENS WITHOUT THEM

Paths are under /home/user/CRE-GAME/broadway-and-wall/engine-rs/src unless noted. The engine code is unchanged between 29080b0 and ffd532a.
READ = from source. MEASURED = I ran a scratch copy of the kernel. INFERRED = my reasoning.
Nothing in the repo was changed. No repo gate or test was run.

MAIN ANSWER
1. At today's rents, FAR barely holds land values up. Removing it adds about 6% to total land at a new game's opening and about 0% by year 5 to 10 (MEASURED, two towns).
2. That opening 6% is not towers. It comes from one discount in the "texture" seed that disappears (envelope_realisation).
3. FAR matters when rents run high against costs. The model then has nothing honest to stop a tower: cost per foot goes flat at 60 floors, build time at 21 floors, and the core never grows. The 90 floor cap becomes the real limit.
4. So make height cost what it costs first, then delete FAR. Done in that order, land at high rents comes out lower than today, not higher.

MEASUREMENTS
Setup: every lot priced twice on the same saved state, with today's FAR and with FAR set to what the plate can physically carry. "Small" is the regression town (1,473 lots). "Giant" is a 4,586 lot city. FAR is below physical capacity on 1,058 small-town lots and 2,959 giant lots.

Total land, today's FAR -> no FAR:
  Small, opening   $152M -> $162M (+6.6%)
  Small, year 1    $201M -> $208M (+3.5%)
  Small, year 5    $278M -> $279M
  Small, years 10 and 20   no change. Best paying scheme never exceeds 8 floors.
  Giant, opening   $8,542M -> $9,069M (+6.2%). Median lot +1%, 90th percentile lot +28%. Residual income unchanged at median, p90 and max.
  Giant, year 10, played with FAR      $11,571M -> $11,565M (0%)
  Giant, year 10, played without FAR   $15,923M -> $16,431M (+3.2%). Dearest lot $4,296 -> $6,550 per sf. Lots whose best scheme is 60+ floors: 0 -> 18.

Giant opening with rents multiplied, costs held (stress test):
  x1.5   +7.6%; 60 lots want 60+ floors (0 today)
  x2     +10.7%; 110 lots want 60+
  x3     +32.7%; 436 lots want 60+, 115 sit at the 90 cap

One 24,742 sf lot, flats, rents x1.5, bid in $ per lot sf by floors:
  floors                                      30     47     60     75     90    110
  as coded (90 cap lifted to see the curve)  5711   7476   8878  11019  13120  15860   never peaks
  cost slope kept past 60, months keep growing
                                             5237   5617   5556   4751   3149    112   peaks near 47
  plus a core that grows with height         4622   4014   3006    983  -1124  -4477   peaks near 30
At today's rents the same curve has a false second hump: 1787 at 24 floors, 997 at 60, 1531 at 110.

Giant at rents x1.5, no FAR, every floor tried, cap lifted:
  Rails as coded $26,169M (tallest 111 floors) -> cost slope kept $25,594M -> months grow $23,657M (tallest 52) -> core grows $20,878M (tallest 32). Today with FAR: $22,997M.
Caveat: the three replacement slopes are my stand-ins, not calibrated. Cost: +0.75% of base per floor (the existing 40 to 60 slope). Months: the existing 1 to 21 floor slope. Core: 47 sf per floor. They show direction only. Real slopes need sources.

Ten years actually played in the giant from one shared opening state (which was dealt with FAR), one run each:
  With FAR: tallest delivered 42 floors, 11 buildings of 20+. Without: 36 floors, 7 buildings.
  No tower explosion, but one seed each, so treat the difference as noise.

Trap: setting FAR to a huge number is not removing it. envelope_realisation bottoms out at 0.30, so the seed falls 70%. MEASURED at FAR 1000: opening land -30% in giant, -28% in small. The function has to be deleted, not fed a big number.

EVERY READER (READ, with INFERRED effect and replacement)

A. Land kernel
- land/mod.rs:203 max_floors_for. min(ceil(FAR/coverage), physical), shops and sheds 2. Without FAR: physical only. Keep the physical half.
- land/mod.rs:233, land/value.rs:23,25,72 coverage 0.60 to 0.70/0.80/0.85. These are legal rules too: the repo's audit cites NYC ZR 33-26, 33-45 and street wall rules (docs/randomness-audit/finance-and-rest.md:56). ZR 33-26 is a 20 ft rear yard rule: https://zoningresolution.planning.nyc.gov/article-iii/chapter-3/33-26 . Replace with daylight depth from window to core for flats and offices, and loading space for sheds. The 0.60 minimum also stops a slim tower on a wide lot, so it has to go.
- land/mod.rs:236,245 the pro forma clips floors and area to FAR, even for a standing shell, so a building taller than its FAR is truncated on conversion. A shell should keep its real floors.
- land/mod.rs:244 a product (big box etc.) over the envelope is refused. Its site plan already limits it.
- land/mod.rs:497-499 legal_far x envelope_realisation is the size of the residual's best scheme. Replace with a height search bounded by physics.
- land/mod.rs:498, land/market.rs:77, month/land.rs:61,125,166 infillShare for lots the market does not know. MEASURED 1.0 in every state that has it, so it does nothing today. Delete.
- land/mod.rs:527 known lots are clipped to the plate at 0.62 coverage, unknown lots get no physical clip. Clip both at the scheme's own plate.
- land/mod.rs:579, land/value.rs:236-245 envelope_realisation discounts the texture. Meaningless without FAR. This is the opening jump.
- land/value.rs:26-27 shops and sheds capped at 2 floors. A rail. Replace with rent by floor for shops, and ramp and lift cost for sheds.
- land/value.rs:169-174 physical_max_floors: slenderness 12, core rule 1+(plate-400)/135, cap 90. Keep slenderness if sourced, drop 90, merge the core rule with the core loss (Q2).
- land/value.rs:286-308 residual_floor_choices. See Q3.

B. Month
- month/devfeas.rs:80-97,115-120 yearly "does it pencil" survey, floors = min(physical, FAR). Becomes physical. :89,132-135 write infillShare: delete. :108 is already physical.
- month/devfeas.rs:188-257 land queue. No FAR read, but fed by scheme size, so bigger schemes lengthen it. Correct mechanism.
- month/devplan.rs:18,58,64,120,163,191 FAR as the envelope and a reported plan field. month/claimjob.rs:235 reads it back. Drop the field.
- month/groundbreak.rs:136-138 owner replacing a building, and month/ownsites.rs:147-150 owner building on its own site. Physical cap at 0.62 coverage plus FAR or the use caps. Use the kernel's scheme as is.
- month/groundlease.rs:35,121-134 tenant type drawn from weights at FAR thresholds (the audit already marks these FAKE, docs/randomness-audit/leasing.md:37). Every lot would read as dense, so sheds and churches would nearly vanish. Let tenants bid.
- month/groundlease.rs:145-155 the lessee's building: own coverages, 18 floor cap. Rent is a share of land value (:74-101). See Q1.
- month/orphans.rs:19-20 half-built frames, and month/firmplans.rs:511-513 conversions, are clamped to FAR. Use what stands.
- month/firmreview.rs:42-45 shops become a mixed building where more than 6 floors would fit. Called at month/founders.rs:53, firmreview.rs:309 and creation/pipeline_open.rs:194. Becomes true on nearly every lot. Compare the two residuals instead.
- month/screens.rs:233-248 "max buildable" on the deed page (served by actions/queries.rs:268) would show the physical maximum, a number nobody would build. Show the most profitable scheme. :344 is text.
- month/lots.rs:194-197,217-220 zoneAdj, zoneUse and variance change FAR. I found no writer of zoneAdj or zoneUse. Delete.
- month/lots.rs:213-216 a landmark caps FAR at what is built. See landmarks below.
- month/lots.rs:246-268 a merged site averages FAR but keeps the lead lot's front and depth, and so its proportions. Without FAR, height depends on those dimensions, so merge them properly. Same fault in month/citygrowth.rs:308-310 (a firm pricing an assemblage).
- month/planning.rs:55-335 variance hearings, quotes, findings, plus the landmark calendar. The variance half has no meaning without FAR. Delete it.

C. Player actions, opening, state
- actions/dev.rs:122,128,132-135,598,1150-1171 the Build desk's own FAR, coverage and floor rules. Call the kernel.
- actions/filings.rs:105-151 fileVariance, and the variance reads in actions/zoning.rs. Delete.
- actions/valuereads.rs:137-143 "zoning" map lens = unused share of FAR. Meaningless. Delete, or make it built against best scheme.
- actions/assembly.rs:235 news text "k sf buildable" = lot x FAR.
- actions/leasing.rs:293 is a stub record. No effect.
- attention.rs and actions/buybox.rs read the kernel's price only and follow it.
- creation/ reads no FAR field directly, but the opening jobs do through helpers (creation/pipeline_open.rs:109,188-208), and opening prices through LandPx (creation/first.rs, rivals_open.rs, inherit.rs).
- state/types.rs:142,150-158,898,8741-8742 saved fields: zoning, variance, infillShare, farMaxComm/Res.
- Outside the crate: src/citygen/citygen.mjs:2438-2540 makes the FAR numbers and also sizes the opening buildings. Taking FAR out there changes what every new town looks like. Several UI files show farMax.

Landmarks are a legal limit too, so this is the owner's call. If they stay, value the building without its redevelopment option. If the built-FAR cap simply vanished, a protected building's land would be priced as a tower site. Other landmark checks: actions/dev.rs:259,489,760; month/ownsites.rs:75,160; firmplans.rs:689; firmreview.rs:275; citygrowth.rs:123; actions/assembly.rs:113; purchase.rs:148; paper.rs:505.

Q1. LAND VALUE
price = weighted average of income (builder's residual, or the option to wait), district sales, and the texture seed (land/mod.rs:567-591).
Carries FAR:
- Residual and option: both from the same scheme list (mod.rs:497-549).
- Sales: each sale is compared with its own lot's income value (month/apprmonth.rs:113-115). That is neither per lot foot nor per buildable foot, so sales follow the residual.
- Texture: only through envelope_realisation. The seed itself has no FAR in it (src/citygen/build.mjs:509).
- Firms' bids: month/citygrowth.rs:264-318, month/firmplans.rs:440-445,577-630.
- Everything priced off land value: vacant-land appraisals, the land floor under a building (month/value.rs:210-215,325-330), assessments (month/mark.rs:42), teardown tests, ground rent, hearing counsel, map lens. Street land loans lend up to 35% (month/streetloans.rs:22). The pro forma assumes a 50% land advance (land/value.rs:78), already two answers.
Would jump: at high rents, all of the above except the texture, on the biggest and best lots. At today's rents, only the texture, at opening. Its weight starts at 3, equal to income's, and was 0 in the year 10 and 20 states.
Would not jump: the seed's own cross-section, and the "zoning" lens.
One lot, two answers after removal:
  a. Seed against income on a big prime lot at opening. The seed knows nothing of tower capacity.
  b. Ground lease: rent struck on a residual of up to 90 floors, tenant builds at most 18.
  c. Unknown lots have no physical clip, known lots do.
  d. Residual and firms cap height on a 0.62 plate, the player on the actual plate. A wider plate carries more floors, so the player could out-build the price.
  e. Merged sites: right area, wrong proportions.
  f. The queue discount needs 12 months of history (devfeas.rs:198), so opening prices have none.

Q2. WHAT STOPS A TOWER TODAY WITHOUT FAR
Honest:
- Cost by height up to 40 floors (land/value.rs:24).
- A scheme's own space lengthening its lease-up. Strong for offices: lost rent on one small-town lot goes from $51 per sf at 8 floors to $156 at 60. Almost no brake for flats in the giant (about $20 to $50 per sf at any height).
- The land queue, loan sizing, and firms' equity and lender room (firms only, not in the land price).
- Slenderness 12. The deleted TypeScript justified it from practice (1:8 to 1:10 ordinary, 1:12 slender end) without a link.
Rails:
- 90 floors. The old source calls it "the engineering and market ceiling of this model".
- Cost flat above 60. The old comment says slenderness governs there "rather than cost". The curve also bends down at 40, so by my arithmetic an extra floor costs 2.80x base just under 40, 2.15x just over, 2.00x above 60. Taller gets cheaper at the margin, which is backwards.
- Build time flat above 21 floors (land/mod.rs:291-292). A 90 floor office takes the same 30 months as a 21 floor one.
- 2 floors for shops and sheds, 18 for ground lessees, 0.60 minimum coverage, rentable share held in 0.72 to 0.92, lease-up capped at 240 months.
Core: yes, the loss is independent of height. It is 420 sf per floor at 5 floors or 90 (land/value.rs:180-191). Yet physical_max_floors implies about 135 sf of plate per extra floor. One quantity, two answers. A single lift and core model should replace both.
Missing: the scheme's own supply lowering its rents, any rent premium for height, any daylight penalty for deep floors.
The old source predicted this: a ladder too flat means "the only thing limiting height is the zoning, which is a rule, not an economy" (value.ts before commit b19bcea32).

Q3. IS THE HEIGHT SEARCH FINE ENOUGH
No. It tries 1, 2, 4, 8, 14 and the maximum, with nothing between. A 20,000 sf lot would jump from 14 to 89.
MEASURED: trying every floor, FAR unchanged, raises small-town land 8% at opening, 12% at years 1 and 5, 3% at year 10, 2% at year 20. The coarse search costs that town more than FAR does. In the giant at today's rents, without FAR, the tallest best scheme moves from 49 floors to 36, because the true peak is between rungs.
Every-floor search takes about 3.5x the pricing time (0.14 s to 0.49 s per pass over 4,586 lots). Coarse then refine should cut that. It must not assume one peak while the cost curve bends the wrong way.

Q4. COPIES THAT MUST CHANGE TOGETHER
- max_floors_for: land/mod.rs:203, actions/dev.rs:1163.
- max(comm, res, 2.0): land/mod.rs:204,497; actions/dev.rs:1151; groundlease.rs:35; devplan.rs:120; orphans.rs:19; firmplans.rs:511; screens.rs:236; planning.rs:173-174.
- Floor ladder: land/value.rs:286, month/devfeas.rs:21.
- Coverage limits: land/mod.rs:233, actions/dev.rs:1154, devfeas.rs:32, firmreview.rs:33, and groundlease.rs:149 with its own numbers.
- 0.62 plate cap: land/mod.rs:527, devfeas.rs:80, groundbreak.rs:136, ownsites.rs:147.
- Core and rentable share: land/value.rs:180-191, month/lots.rs:69-79.
- Build months: the land/value.rs:68 table and a second month table, used by groundlease.rs:162.
- Wood-frame discount: land/value.rs:258, month/value.rs:374. Plate rent: land/value.rs:223, month/rent.rs:188.
- Single copies: height_premium, physical_max_floors.

SUGGESTED ORDER (INFERRED)
1. Fix height: sourced cost above 40 floors, build time that keeps growing, one core model, daylight depth in place of coverage limits. Drop the 90 cap.
2. Search heights properly, one function for all callers.
3. Collapse the copies onto the kernel.
4. Delete FAR, variances, infillShare and envelope_realisation together, and re-deal the opening seed so small lots do not step up.
5. Decide landmarks separately.
Steps 1 and 2 move land values by themselves, so land them and re-baseline before step 4.

HISTORY: test/unzoned.mjs records that a no-FAR rule went in on 2026-10-10 (allowance = physical capacity, no variance desk) and was replaced on 2026-10-12, citing the owner: "You can add FAR limits". That matches the owner's memory that it was taken out.

NOT CHECKED: firms' financing limits at tower scale, long runs over several seeds, and the real-world slopes for cost, time and core.
Probe, scratch only: /tmp/claude-0/s/622077186640/scratchpad/enginemap/engine-rs/src/bin/farprobe.rs