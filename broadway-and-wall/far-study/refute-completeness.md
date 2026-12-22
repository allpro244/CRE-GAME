**verdict**

The direction holds; the build plan is not ready as written. Four changes come first: (1) PR 6 must ship with the pending-hearing shutdown, the Build desk FAR text and the site filters now in PR 7; (2) PR 5 must carry the chosen coverage to the firms, or one lot gets two plates; (3) old saves need a per-lot price factor, not one, and the rentable-area stamp needs a real place in the save; (4) PR 7 must not delete actions/zoning.rs whole, because the landmark contest reads it. The other problems are missed files, screens and tests.

Basis: line numbers are from my checkout (cf9c364a6; only COORDINATION.md differs from the plan's commit). It is 26 commits behind main, so lines will move. I rechecked DevScheme, the firms' fixed coverage, the envelope_realisation calls and the FAR limit text on origin/main: all still there. READ = opened the source. MEASURED = my own script on town plans. INFERRED = follows from the code, not run.

Held up when attacked: the desk and kernel floor rules are the same, so that part of PR 1 changes no result; landmark protection works as the plan says; I found no floor clamp in the Godot or bridge code I searched; the shell.gd and city.gd references are right; old town plans without FAR load as 0.

Not checked: I did not build or run any part of the plan, open a screen, load an old save or play a game. I did not measure the final blended land price, only its starting-estimate part. I did not recheck the web sources. No fact here came from memory notes.

**problems**

[
 {
  "claim": "PR 5 gives one lot two building plates: the land price uses the daylight coverage, the firms build on a fixed one.",
  "why": "READ. The kernel's UseScheme carries coverage (land/mod.rs:692), but DevScheme, which firms use, does not (month/citygrowth.rs:261). Firms then underwrite and commit at city_coverage(use), a fixed number per use: month/firmreview.rs:31-40, 302-313, 348; month/founders.rs:57; creation/pipeline_open.rs:197-208, 232. groundbreak.rs:134 and devfeas.rs:32, 86, 108, 114 also take coverage by use. PR 5 lists only firmreview.rs:31 and devfeas.rs:32, and a function that sees only the use cannot know a lot's windows or depth.",
  "fix": "Add coverage to DevScheme, fill it from UseScheme, and have every caller above read it. Delete city_coverage so the compiler finds the rest. Test: the firm's plate equals the kernel's plate on every lot."
 },
 {
  "claim": "PR 5's file list has a wrong line and misses other reads of the coverage limits.",
  "why": "READ. land/value.rs:70 is PLAN_LEAD_M; MIN_COVERAGE is line 72. Missing: COVERAGE_LADDER (value.rs:23, used at 240, so the starting estimate keeps 0.60 to 0.85 until PR 6), value.rs:287, month/screens.rs:239-241, actions/dev.rs:129-137, ui/kit/scheme.ts:57-63, ui/kit/BuildDesk.tsx:179 (footprint slider minimum), panels/file/Build.tsx:387-390. Between PR 5 and 6 the desk would refuse footprints the land price assumes (INFERRED).",
  "fix": "Correct the line, add these files, and give the slider and the max buildable line the same daylight function in PR 5."
 },
 {
  "claim": "PR 6's single saved factor cannot stop old saves stepping on load.",
  "why": "READ: envelope_realisation differs by lot (land/value.rs:236-245). MEASURED with my own copy of that function: replacing it with one town-wide factor moves the starting estimate by -22% at the 10th percentile to +81% at the 90th in the largest city, and 5,240 of 6,212 lots move more than 20%. In three smaller towns the 90th percentile moves +70% to +79%. This is the starting estimate only. Its weight fades with age, so the final price moves less, and young saves move most.",
  "fix": "Save a factor per lot for old towns while that estimate still has weight, or keep the old function for old saves only. Test the load step lot by lot, not on the town total."
 },
 {
  "claim": "After PR 6 and before PR 7 the released game tells players about a FAR limit that no longer exists.",
  "why": "READ. ui/kit/BuildDesk.tsx:183-190 shows \"FAR limit ... slimmer plates only\" and a \"Seek more FAR\" button once a plan nears farMax. PR 6 lets plans pass farMax, and 6j makes the desk it opens refuse filings. panels/file/Build.tsx:497 and 570 say zoning allows N floors. ui/developable.ts:27-31 and ParcelDesk.tsx:250-252 still pick sites by unused FAR, so they hide sites that now work. The plan itself says releases go out after merges.",
  "fix": "Move these edits from PR 7 into PR 6. PR 7 then only removes dead code and labels."
 },
 {
  "claim": "PR 6 deletes a function the variance code still calls, and leaves live hearings running.",
  "why": "READ. month/planning.rs:189-190, 215 and 259 call value::envelope_realisation, which 6b deletes, so PR 6 would not compile. 6j only stops new filings. tick_planning still runs decide_variance on hearings already filed (planning.rs, about 280-320), granting FAR and printing that the land value reprices, when nothing would. The plan closes pending hearings only in PR 7.",
  "fix": "In PR 6, close pending hearings on load with the news line and delete the variance half of planning.rs. Keep the landmark half."
 },
 {
  "claim": "PR 7 lists actions/zoning.rs for deletion, but the landmark contest it wants to keep depends on that file.",
  "why": "READ. actions/zoning.rs:92 answers landmarkHardship. Site.tsx:577 uses it to draw the contest at 584-620, and Buy.tsx:230 uses it too. A call no engine answers returns an empty value (AGENTS.md), and the contest panel shows only when that value is present, so the button would vanish with no error (INFERRED).",
  "fix": "Delete only the variance reads in zoning.rs. Move landmarkHardship to a landmark module in the same PR and add a check that the contest button still shows."
 },
 {
  "claim": "PR 7's list misses many live screens and two engine texts, which would show dead numbers after PR 8.",
  "why": "READ. Missing: file/Site.tsx:164, 456, 483-510; PropertyDesks.tsx:562-638; ParcelDesk.tsx:137, 250, 626, 1342; PropertyOverview.tsx:295-317; PropertyPage.tsx:36, 235; file/Bench.tsx:496-517; file/Cutaway.tsx:277-295; file/comps.ts:116; PropertyFile.tsx:443, 1234; file/JobStage.tsx:79; file/Buy.tsx:190; CityStances.tsx:23-55; heldGame.ts:34-36, 133-134; state/store.ts:461, 2497. In the engine: actions/assembly.rs:233-236 prints \"k sf buildable\" from FAR, and actions/paper.rs:629-650 writes rezoning stories. With FAR gone, build.mjs:511 gives 0 and the FAR readers floor at 2.0, so these would say FAR 2.0 or 0 sf buildable (INFERRED).",
  "fix": "Remove farMax fields and helpers from the types so the compiler lists every reader, then change each to built FAR, best scheme size, or nothing. Add the two engine texts."
 },
 {
  "claim": "PR 2's plan to stamp each standing building with its rentable area has nowhere to be saved.",
  "why": "READ. Rentable area is worked out live from gross area and floors (month/lots.rs:82-92, about 102 call sites). Towns are rebuilt from seed and plan, the parcel table is not saved, and BuiltOverride (state/types.rs:5326) covers only buildings delivered in play and has no rentable field. Jobs under way recompute their area at delivery and on a slip (devmonth.rs:158; supply.rs:170), so a job queued under the old core would be taken back out of stock at a different size (INFERRED). PR 2's list of callers also omits supply.rs:170, groundlease.rs:177 and the player's own jobs (actions/dev.rs:545, 886).",
  "fix": "Design the saved field first: a core rule version per building and per job, old by default on load, cleared on demolition or conversion, and read inside rentable_sf. Then list every caller."
 },
 {
  "claim": "From PR 2 until PR 8, new towns hold two rentable areas for the same building.",
  "why": "READ. src/citygen/stock.mjs:5-19 keeps the old core and is read by demand.mjs:244 and 324-326, by citygen.mjs:4644 for jobs and homes, and by MarketTab.tsx:129-135, which shows the player opening off-map space as engine stock minus stock.mjs area. test/opening-vacancy.mjs compares the two and runs in the gate (test/gate.mjs:14), so it may fail (INFERRED). The plan leaves stock.mjs alone until PR 8.",
  "fix": "Ship a versioned core in stock.mjs with PR 2 under a new town plan number, so old saves rebuild the same and new towns agree. Have MarketTab read the engine's own figure."
 },
 {
  "claim": "PR 6f gives ground tenants towers that build far too fast.",
  "why": "READ. lessee_program sets months from the use's average, times a stretch, with no floors in it (month/groundlease.rs:158-166). For offices that is 21 months before the stretch. The 18 floor cap hides this today. Without it, a 46 floor tower takes 21 months, against about 35 under the plan's own 18 + 0.38 x floors (calculated).",
  "fix": "Take months, floors and coverage from the kernel scheme the rent was struck on. Add groundlease.rs:158-166 to PR 2 or PR 6."
 },
 {
  "claim": "After PR 6h the Build desk opens on absurd schemes and its best starts can miss the best height.",
  "why": "READ. The default scheme is 0.6 x the tallest allowed (ui/kit/scheme.ts:131; panels/file/Build.tsx:194-198), and the use picker is drawn to the tallest (Build.tsx:209-231). With limits off, the tallest is where no floor is left to rent, so a small lot could open on a very tall loss maker. bestStarts tries 2 to 40 floors, then only the top (scheme.ts:206-228), so it skips everything between. PR 3's list of height searches omits it. The land price and the desk could then name different best heights for one lot (INFERRED).",
  "fix": "Open on the kernel's best scheme for the use and scale the picker to it. Replace the fixed list in bestStarts with the shared search from PR 3."
 },
 {
  "claim": "The plan never says the 0.72 floor on rentable share goes, though the measured run removed it.",
  "why": "READ. The clamp is in land/value.rs:190 and again in month/lots.rs:79. The study says run C had no 0.72 floor from 5 floors up, but PR 2 does not mention removing it. If it stays, thin towers stop losing space just as 12:1 and plate/135 come off, so the results would not match what was measured. The player's plate efficiency line also ignores height and has its own 0.78 floor (actions/valuereads.rs:111-114, shown at Site.tsx:494 and PropertyDesks.tsx:640).",
  "fix": "State in PR 2 that the floor goes, in both copies. Pass floors to the plate efficiency read and drop its 0.78 floor."
 },
 {
  "claim": "PR 8 stops emitting FAR but does not say what happens to the zone letter made from it.",
  "why": "READ. The letter comes from FAR (src/citygen/citygen.mjs:2527-2540, inside the range PR 8 removes). It still drives play: month/citygrowth.rs:172 multiplies industrial exits by 1.25 where the letter is M, and build.mjs:785 uses it for lawns and yards. Many screens print it. zoneDist, farMaxComm and farMaxRes are also required fields (state/types.rs:8740-8742) and are packed for the kernel at month/land.rs:211-212, so dropping them without an engine change breaks town loading (INFERRED).",
  "fix": "Derive a district character from the district itself, point citygrowth.rs:172 and build.mjs:785 at it, and add build.mjs, types.rs and land.rs to PR 8."
 },
 {
  "claim": "PR 7's test list misses tests that check the things it deletes, so the gate would fail.",
  "why": "READ. test/settlements.mjs:51-52 asserts that a bad zoneAdj is caught, and it runs in the gate (test/gate.mjs:10). Also missing: test/state-checks.mjs:73-93, test/continue-path.mjs:39-47 (asserts an old variance filing migrates) and test/long-game-checks.mjs:93. test/design.mjs:32 builds at 0.8 x the tallest allowed, so it breaks earlier, when PR 6 lifts the cap (INFERRED).",
  "fix": "Update the first four in PR 7 and design.mjs in PR 6. Turn continue-path into the test that an old save with a pending hearing loads and closes it."
 }
]