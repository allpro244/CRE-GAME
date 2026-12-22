**report**

PART 1. FOR THE OWNER

Your idea holds. Once each extra floor costs what it really costs, cost stops almost every building before FAR would. Space lost to elevators and extra steel for skinny towers count too, but less. Order matters: with the limits off and today's costs, towers passed 400 floors at triple rents, because cost per foot stops rising at 60 floors.

**Land value, same opening day**

| | Small town | Big city |
|---|---|---|
| Today | $498M | $9,095M |
| FAR gone, nothing else | +4% | +13% |
| My plan* | +23% | +1% |
| My plan, rents doubled* | -4% | -8% |

*With the starting price estimate held at today's level.

Small towns rise because builders can finally pick 3 or 7 floors, sizes the game skipped. After 15 years, average land in six small towns shows no clear change.

**What decides height:** cost per floor, building time, space lost to elevators, steel, slightly higher rents up high, and how fast the space lets.

**What you will see:** build as tall as the numbers allow, with the most profitable height shown. In one big city run, 18 of 634 new buildings reached 20 floors. The tallest was 46, against 22 today. Variances, hearings and FAR limits leave the screens.

**Risks**
- That 46 floor office was 32% full after two years. Not fixed yet; it must be before the limits come off.
- That city also opened with land 40% higher, mostly from the starting price estimate, not builders paying more. Same rule.

**Your calls**

| Decision | I recommend |
|---|---|
| October's note says you allowed FAR back | Today's request replaces it |
| Landmarks | Keep. They protect single buildings |
| Share of the lot a building may cover | Replace fixed shares with daylight. Dropping them outright adds 25% to 43% to land |
| Opening town | Saved games keep theirs. New towns drop FAR, which changes 11 lots at most |
| Shops and warehouses, capped at 2 floors | Stay capped until I find real rents for upper floors |


PART 2. BUILD PLAN

Paths are under broadway-and-wall/. "engine" means engine-rs/src. Lines are from commit ffd532a4a; main is 16 commits ahead, so re-find them.
Labels: MEASURED = run in a scratch copy. READ = from source. INFERRED = my reasoning.

What I added to the earlier studies
1. MEASURED. The study's version C took its cost curve from Ahlfeldt & Barr but left out the same paper's rent gain by floor. That made tall flats too weak. The plan uses both. I priced it on three towns and played it 15 years on 12 small-town pairs and one big city.

| 15 years, plan against today, six towns | Ratio | 95% range |
|---|---|---|
| Opening land, town dealt fresh | 1.15 | 1.08 to 1.22 (clear) |
| Average land | 1.05 | 0.94 to 1.17 |
| Land at year 15 | 1.03 | 0.80 to 1.32 |
| Space delivered | 1.26 | 1.01 to 1.58 (just clear) |
| Tallest started | 0.90 | 0.64 to 1.27 |
| Firm failures | 0.94 | 0.84 to 1.05 |
| Office vacancy | 1.08 | 0.94 to 1.24 |

| Big city, one run each | Today | Plan |
|---|---|---|
| Opening land | $9.1bn | $12.8bn |
| Builders' income part of it | $10.3bn | $11.1bn |
| 15 year average land | $19.1bn | $16.5bn |
| Tallest started | 22 | 46 |
| Offices over 50k sf, mean full at 24 months | 88% (7 read) | 69% (13 read) |
| Of those, under 60% full | 0 | 5 |

2. MEASURED. Lot coverage limits bind far more than FAR. Removing them with no daylight rule takes the plan's opening land from $631M to $902M (small) and $10.4bn to $13.1bn (big). The 60% minimum never binds: slimmer plates won on no town tried, at normal or double rents.
3. READ. The study guessed that schemes ignore each other. They do not: engine/month/plans.rs:24-61 and engine/land/value.rs:611-620 count filed and started space. What is missing is that a scheme's own space never lowers the rent it assumes (land/mod.rs:139, value.rs:706). The study's 43 floor tower expected a 39 month lease-up and was 48% full at 25 months, which is on that forecast. So the likely fault is the rent, not the pace (INFERRED).
4. The two earlier opening figures for "FAR gone" (+6.2% and +13.4%) are from different cities and do not conflict.

Rules for every PR
- A PR that moves results says "CHANGES RESULTS" and re-records engine-rs/regress/expected.json with the reason. It lands after the queued Long games and Economy PRs on COORDINATION.md.
- One conserve run before merge on PRs 2 to 6. smoke green on all.
- Releases go out after merges, so each PR must be playable alone. That is why PR 2 is one piece: its cost curve without the rent gain cuts big city land 24% at double rents, against 6% with it (as run).

PR 1. One copy of each rule. No change in results.
- Point every copy at the land kernel: floors allowed (land/mod.rs:203; actions/dev.rs:1151-1171), max FAR (groundlease.rs:35, orphans.rs:19, firmplans.rs:511, screens.rs:236, planning.rs:173, devplan.rs:120), rentable share (land/value.rs:180-191; month/lots.rs:69-79), build months (value.rs:68; month/tables.rs:228), floor ladder (value.rs:286; devfeas.rs:21), the 0.62 plate (land/mod.rs:527; devfeas.rs:80; groundbreak.rs:136; ownsites.rs:147).
- Saves: none. Proof: regress fingerprints identical.

PR 2. Height costs what it costs. CHANGES RESULTS. FAR and the old caps stay on.
- Files: land/value.rs:24, 180-191, 223, 247; land/mod.rs:266, 291-292; month/value.rs:374-387; month/rent.rs:178; month/supply.rs rentable_from_spec and its callers (pipeline_open.rs:126, breakplans.rs:73, devmonth.rs:158, groundbreak.rs:110).

| Number | Value | Source | Strength |
|---|---|---|---|
| Cost elasticity to 9 floors | 0.10 | Ahlfeldt & Barr, https://personal.lse.ac.uk/ahlfeldg/WP/GA_JB_-_Skyskrapers.pdf | medium |
| 9 to 60 floors | 0.26 offices and shops, 0.56 flats | same | medium |
| At 100 floors | 1.64 | Ahlfeldt & McMillen, https://www.ifo.de/DocDL/cesifo1_wp6730.pdf ; climb from 60 is interpolated | weak |
| Rent by floor | 0.033 offices, 0.07 flats, 4 floor building = 1 | Ahlfeldt & Barr | medium |
| Office net to gross | 89.5, 86, 81, 79, 76.5, 74.5% at 3, 7, 15, 25, 35, 45 floors | Davis Langdon in https://www.irbnet.de/daten/iconda/CIB16569.pdf | good |
| Tall flats net to gross | 76% | https://mdpi.com/2673-8945/1/1/4 | medium |
| Build months | game's slope, then 18 + 0.38 x floors | 25 US towers, our sample | weak to medium |
| Slenderness steel | 0.0147 x (ratio cubed less 7 cubed) psf at $2.00/lb | our derivation; price from unverified pages | weak |

- Rent by floor goes in both rent functions. In the scheme alone, one building has two rents.
- Saves: the new core re-measures standing offices about 7% smaller. That could leave leases larger than the building (INFERRED, untested). On load, stamp each standing building and job under way with its current rentable area. New buildings use the new core.
- Leave src/citygen/stock.mjs alone here. Saved towns are rebuilt from seed and plan, so changing it alters old saves.
- Proof: new cargo test that each added floor costs more than the last, to 150 floors; opening land matches the probe lot by lot; no lease exceeds its building after loading an old save.

PR 3. Search heights properly. CHANGES RESULTS.
- One function for land/mod.rs:526-536, devfeas.rs:87 and 115, groundbreak.rs:139, ownsites.rs:150: every floor to 8, then steps of a fifth, then refine around the best.
- Effect with today's costs, MEASURED: +21.4% small town, +4.7% big city.
- Saves: none. Proof: same height as trying every floor, on every small-town lot at 1x, 2x and 3x rents; month time within CPU_SCALING_PLAN.md.

PR 4. A scheme lowers its own rent. CHANGES RESULTS.
- Files: land/mod.rs:139, 285, 306-316; value.rs:706. Builder and lender read the same rent.
- There is no ready formula: rents come from signed leases (month/econ.rs:300-319). Estimate the response from the town's own vacancy and rent record, or use a sourced elasticity. Never tune it to the fullness result.
- Saves: none. Proof: over 3 big city seeds and the six towns, offices over 50k sf are no emptier at 24 months than under today's rules. If this fails, PR 6 waits.

PR 5. Daylight replaces coverage shares. CHANGES RESULTS.
- Files: value.rs:25 and 70; land/mod.rs:229-233; actions/dev.rs:1154; devfeas.rs:32; firmreview.rs:31; groundlease.rs:147.
- Floor beyond reach of a window costs money and earns nothing. Reach: 40 ft for offices (https://jfa.arch.metu.edu.tr/uploads/docs/sayilar/sayi-26-2/69-89.pdf ), 30 ft for flats (New York code, search extract only, https://codelibrary.amlegal.com/codes/newyorkcity/latest/NYCadmin/0-0-0-175858 ). Walls on a lot line have no windows. Streets and the site's own open ground do. Sheds need loading space, not light.
- Saves: none; standing buildings keep their shape. Proof: flats on a 100 ft deep mid-block lot settle near two thirds coverage without anyone setting it; corner and shallow lots cover more.

PR 6. The limits come off. CHANGES RESULTS. One PR, because these must change together or a lot has two land prices:
a. Builder's price: no FAR, 90 floor, 12:1 or plate/135 rule (land/mod.rs:203-208, 236, 244-245, 497-499; value.rs:80-82, 169-174). A standing shell keeps its floors.
b. Starting price estimate: delete envelope_realisation (value.rs:236; land/mod.rs:579). Setting FAR to a huge number is not the same: MEASURED, it cuts opening land about 30%. New towns re-read the level from opening sales (creation/surveys_open.rs:73-84). That works in small towns but not the big city, where the index went from 8.64 to 12.03. Find out why first.
c. Everyone who bids: yearly survey and infillShare (devfeas.rs:80-135; month/land.rs:61, 125, 166), firms (firmplans.rs:511, devplan.rs, claimjob.rs:235), half-built frames (orphans.rs:19), owners rebuilding (groundbreak.rs:136, ownsites.rs:147).
d. Lots the market does not know follow the same rule as known ones (land/mod.rs:499, 527).
e. Merged sites use their real front and depth (lots.rs:246-268; citygrowth.rs:308-310).
f. Ground leases: the tenant builds the scheme the rent was struck on. Drop the 18 floor cap and the FAR-weighted tenant draw (groundlease.rs:119-155).
g. Shops turning mixed: compare the two values, not FAR (firmreview.rs:42-45).
h. Player's desk and the "max buildable" line use the same function (actions/dev.rs:1151-1171; screens.rs:233-248). The slider ends where no floor is left to rent.
i. Landmarks get their own flag. Today protection works by setting FAR to what stands (lots.rs:213-216), so deleting FAR alone would price them as tower sites.
j. The variance desk refuses filings, so nobody pays for nothing.
- Saves: store one factor so the town's starting price estimate does not step on load. Later saves barely move, since that estimate's weight fades to zero.
- Proof: on every lot, kernel, firm, desk and ground lease give one land price; landmarked lots unchanged; no best height at the search's end at 3x rents; opening land change explained by builders' income; 15 years on six towns x 2 seeds and the big city x 3 seeds.
- Read as checks, never tune to: height rises about 0.48% per 1% of land price for offices and 0.31 to 0.40% for flats (Ahlfeldt & McMillen); centre up, edge flat; towers clustered.

PR 7. Clear out variances and FAR labels.
- Engine: variance half of month/planning.rs, actions/filings.rs:105-151, actions/zoning.rs, valuereads.rs:137-143.
- UI: src/ui/panels/file/Site.tsx:559-705 (keep the landmark contest at 584-620), kit/BuildDesk.tsx:183-191 and 447, PropertyDesks.tsx:716-900, PropertyFile.tsx:568-576, Build.tsx, Buy.tsx:505-511, LandComps.tsx, markets/Land.tsx:106-110, CityStances.tsx:57-118, Glossary.tsx:42-50, src/ui/developable.ts:27-31. Keep built FAR as a fact.
- Saves: strip zone*, variance* and infillShare in engine/creation/load.rs load_save. Version stays 40. Pending hearings close with a news line, no refund.
- Tests: delete variance-findings.mjs; drop the filing step at invariants.mjs:104-110; invert unzoned.mjs; re-base groundlease, assemble-build and build-studio.
- Proof: an old save with a pending hearing loads and plays a month; verify skill on the Build desk.

PR 8. New towns drawn without FAR.
- CITY_PLAN 24 (src/citygen/index.mjs:277). Stop emitting FAR (citygen.mjs:2467-2540), remove the clamps (2980, 3082, 3220, 4586-4598, 4620), bring stock.mjs:5-19 in line with PR 2. Keep the cap on how built up the town starts.
- Saves: older plans rebuild exactly as before. Proof: opening-stock.mjs keeps old hashes and adds plan 24.

PR 9. Very tall towers on screen.
- prototypes/street-block/godot/shell.gd:635 (the fly-to camera stops at 600 m, so roofs leave the frame near 84 floors, calculated) and city.gd:613, 750 (shadows).
- Saves: none. Proof: stage 90, 120 and 140 floors at close range and skyline.

PR 10. Shops and sheds above two floors. Do not start without a sourced upper floor rent and ramp cost (value.rs:26-27). Until then this is a height limit left standing.


PART 3. STILL UNKNOWN

- Why big offices sit empty. One big city run; PR 4 is untested.
- Why the big city's opening price index jumps. Not diagnosed.
- What daylight does to land. Only the no-limit extreme was measured.
- The flats cost curve, the number that matters most. At 0.42 instead of 0.56, with rent by floor and the frame step below counted once, big city land goes from +8% to +15% at opening and from +4% to +30% at double rents.
- Possible double count: flats pay both a frame-type step (value.rs:258) and the 0.10 curve below 9 floors, as today. Counting it once lifts opening land from +23% to +33% (small) and +1.5% to +8% (big).
- Costs above 60 floors rest on 9 engineering estimates. Steel price, build months and space lost above 45 floors are also thin. Damper cost is left out.
- Never tested under the plan: player actions, ground leases, landmarks, merged sites, conserve, loading an old save, rents above 2x.
- The 15 year tests are blunt. A real 10 to 20% shift could hide in the noise.
- Lines not re-checked by me: most UI, Godot and town generator references come from the earlier study.

No fact here came from memory notes. The game repo was only read. Scratch work: /tmp/claude-0/s/622077186640/scratchpad/synth (pricing tables pk-*.txt and q-*.txt, 15 year runs in out/).