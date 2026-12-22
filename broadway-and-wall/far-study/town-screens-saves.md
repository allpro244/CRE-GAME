**report**

SCOPE: everything outside the Rust engine. Read only; the repo is untouched (HEAD ffd532a4a). Paths are relative to /home/user/CRE-GAME/broadway-and-wall unless noted. "Measured" = I ran a scratch copy of the generator in /tmp/claude-0/s/622077186640/scratchpad/farstudy. I ran no tests, builds or Godot. Nothing here comes from memory notes.

SHORT ANSWER
1. FAR was removed at the owner's request on 2026-10-10 and put back two days later, with the code citing the owner: "You can add FAR limits". So it was done, then reversed.
2. The opening town barely depends on FAR. Removing it from the generator changes 0 to 11 lots per town.
3. FAR does restrict what can be built later: on about a third to three quarters of lots it allows fewer floors than slenderness and the lift core would.
4. Outside the engine this is mostly deletion: one lever (variances), about a dozen labels, some tests, and a save clean-up.
5. Three limits that are not FAR also cap height: the engine's flat 90 floors, the generator's preset and district caps, and landmark protection.
6. COORDINATION.md:33 says nobody builds on or fixes FAR limits, variances or the height cost curve until this plan is out.

(f) HISTORY
- bec3bb403, 2026-07-29: zoning added.
- 0351fbba5, 2026-08-01: "Zoning is gone — any use, any size, anywhere. Maximum stories now come from the lot's own FAR ceiling". Use went; FAR stayed. Zoning came back in August.
- 1f9adb3a0, 2026-08-20: "Double the FAR where towers go".
- c1c42d3a6, 2026-10-10: "No zoning: Houston rules (owner's call)". "each lot's allowance is what its footprint can physically carry ... not the generator's FAR"; "no context-height rule"; "the pro forma's height cost decides". Its code comment quotes the owner: "Make this game like Houston, no zoning ... what if we took away height restrictions entirely?" That is today's request.
- 7b41d01fe, 2026-10-12, supply rewrite marked WIP: "FAR limits restored (no use zoning); variance desk back on." Its comment: "NO USE ZONING, BUT A DENSITY LIMIT (owner, 2026-10-12: "You can add FAR limits")". Reason given: under the physical rule "one lot took a 415k sf office tower in the first boom". The quote is still in test/unzoned.mjs:2-3.
- 4473f8cff, same day: "the owner's rule is that zoning sets density while engineering sets height".
- archive/SIM_PROBE_2026-10-09.md:648-680 has the no-FAR results at year 100: median floors 150-300 m from the centre 4 -> 8, demolitions 211 -> 321, buildings of 10+ floors 63 -> 90, population unchanged, and "Zoning was not what held population back". A Great City month went from 266 to 853 ms, but on the deleted TypeScript engine, so re-measure.
- TODO.md:25 (2026-12-10, one seed): "ZONING does not bind: legal FAR median 14.3, realisable 12.8, standing 2.42, best scheme 0.85".
- NO_PLAYTEST_PLAN.md:339: zoning "OUT OF SCOPE by the owner's rule (no new zoning/entitlement work)".
- Stale text: ECONOMY.md:592,602,1906-1921. docs/INDEX.md has no zoning, FAR or height entry.
Inference: the reversal treated the symptom. One huge tower in a first boom is a question of demand, lease-up, equity and lender limits. The engine agents should confirm those now stop it.

(a) TOWN GENERATOR (src/citygen)
How FAR is set: citygen.mjs:2467-2540. zoneFar = typical built FAR for the district x (2.4 + 9.4 x heat^2.5), clamped to 2.4-38 (2523-2524). commfar and resfar are always the same number (2540). No agent in the game passes this limit; it is location heat times an invented headroom.

Stand-in for land price? Not in the generator. landPsf (build.mjs:509) comes from assessed land and demand; assessed land comes from heat (citygen.mjs:3091). FAR shares the same heat, so they move together (measured correlation with landPsf 0.83-0.94), but FAR is not an input. It enters land value only through the engine's residual.

Opening buildings: heights are drawn from heat, plate, preset and a cost test, then clamped by FAR at 2980, 3082, 3220, 4586-4598 and 4620.

Measured, seeds 1/2/3, natural streets, City size:
- Buildings already over FAR: 0 in every town tried, including Great City and Manhattan.
- Young town: median allowed FAR 10.9/9.0/7.9 against median built 2.39/2.01/2.16; tallest 14 floors.
- Metropolis: allowed 28.0/21.3/18.1 against built 4.21/3.52/3.52; tallest 48/27/28 floors.
- Lots changed with all five FAR clamps removed: young town and harbour 0. Metropolis 2/2/1, floor area +0.3/+1.8/+0.3%. Great City 4 of 6,212. Manhattan 3 and 11 of 4,826.
- Lots sitting on the 38 clamp: metropolis 34-41%, Great City 42%, harbour 27-32%, young town 0. The comment at 2517 still says "Bind rate: 0.0%". By house rules this is a rail that binds.
- Lots where FAR allows fewer floors than physics: young town 59-68%, harbour 43-56%, metropolis 34-50%, Great City 34%, Manhattan 38-76%. Assumes 70% coverage and rounds down where the engine rounds up, so slightly overstated.

Other height limits here that are not FAR:
- Preset peakCap, 4 to 75 floors (595-609, applied 2972), and district maxFloors (2962). Measured with these and FAR all removed: young town tallest 14 -> 18/15/18, floor area unchanged; metropolis tallest unchanged. They describe how built-up the starting town is; builders later never meet them.
- MAX_SLENDER 4.5 and the 6-floor walk-up limit (71).
- The height cost table in stock.mjs, a copy of the engine's, flat above 60 floors.

One quantity, two answers:
- Slenderness: 4.5 (citygen.mjs:71) against 12 (engine-rs/src/land/value.rs:80).
- Storey height: 3.55 m (citygen, dynItems.ts), 3.6 m (src/godot/signature.ts:51), 12.5 ft or 3.81 m (value.rs:81).

The engine's 90-floor cap (value.rs:82) also binds. At 60% coverage, slenderness and core alone allow over 90 floors on 3 and 14 lots of a City metropolis (max 138), and 3 and 39 lots of a Great City (max 179), seeds 1/2. Merged sites would add more.

Change: stop emitting FAR as a limit and remove the five clamps behind CITY_PLAN 24. Towns are rebuilt from seed + plan on load (src/state/townWorker.ts:37), so changing plan 23 would alter old saves. Keep the zone letter or replace it with the district flavour: build.mjs:789 uses it to dress vacant lots.

(b) SCREENS (src/ui)
Drop:
- panels/file/Site.tsx:559-705: Zoning lever (FAR slider, fee, hearing, odds) and FAR ruler. The landmark contest at 584-620 sits inside it and needs a new home.
- kit/BuildDesk.tsx:183-191: "FAR limit (X): slimmer plates only · Seek more FAR".
- panels/PropertyDesks.tsx:716-900: older variance desk. state/store.ts:461,2497: applyVariance.
- panels/markets/Land.tsx:106-110 "Rezonings (5 yr)" and panels/CityStances.tsx:57-118 districts table: always empty, since the town no longer rezones.
- Glossary.tsx:42-50: variance and upzoning. Redefine FAR as built floor area over lot area.
Replace:
- panels/file/PropertyFile.tsx:568-576,1234 "Zoning" tile -> "What fits here": floors and sf the lot can stand up, and which limit bites (slenderness or core).
- panels/file/Build.tsx:231,486,494,497,570,1738: "the zoning lets that use be here" -> the physical limit, plus the height where the builder's margin peaks. That second number is the one that matters to a player.
- panels/file/Buy.tsx:505-511: drop "zoning C-5 · FAR 12.4"; keep what a builder can pay.
- panels/file/Site.tsx:164,483-510: assembly "Buildable" = lot x FAR -> floors and sf the merged plate carries, and land price before and after. Assembly gains a real reason: a wider plate allows a taller, more efficient tower.
- panels/file/LandComps.tsx:25,32 and comps.ts:82-116: "Zoning" column -> frontage, or what was built.
- kit/BuildDesk.tsx:447 "FAR 3.2 of 15.0" -> "FAR 3.2". Also Cutaway.tsx:277-295, Bench.tsx:496-517, PropertyPage.tsx:28-41, PropertyOverview.tsx:295-317, ParcelDesk.tsx.
- developable.ts:27-31 hides sites with under 25% unused FAR. Remove the gate; whether the land is worth more than the building already decides.
- Reword "zoning setback" as style: StackEditor.tsx:167,355; Build.tsx:767.
Keep: the "Built FAR" lens (Site.tsx:204-369), a fact about buildings.
I found no air-rights screen and no zoning item in the docket or modals. Variance news lines come from engine-rs/src/month/planning.rs:307-318.

(c) MAP AND GODOT (prototypes/street-block/godot)
- The zoning lens is already gone (46368a6c2, 2026-12-20, replaced by Vacant Sites). No current lens reads FAR.
- I found no floor or height clamp in the Godot code or src/godot. Height arrives in metres: at 3.55 m a floor, 60/90/120 floors draw at 213/320/426 m.
- Highest tested: 81 floors staged (tools/SKYLINE.md:24-25), facade sweeps to 70 (GRAPHICS.md:349,415).
Likely problems above that (calculated or inferred, not seen on screen):
- Fly-to-building distance stops at 600 m (shell.gd:635). By my geometry at 16:9 the roof leaves the frame from about 84 floors.
- Shadow range is 600/1500/3000 m by quality tier (city.gd:613) and 120-300 m in street walk (city.gd:750). A 426 m tower under a 15 degree sun casts about 1.6 km, so lower tiers cut it.
- Crown and rooftop variety has its last step at 170 m (world.gd:5497), so very tall towers will look alike.
- I saw no camera collision with towers.
- Cranes and staged construction scale with height (world.gd:6790, 6642). Clouds are in the sky shader, so nothing pokes through them.
- Some facade and roof styles have floor limits (facades.ts:69-73, designFit.ts:33-43). These are style limits; other facades have none.
Before release: stage 90, 120 and 140 floors, checking the fly-to camera, each shadow tier, and close and skyline views.

(d) SAVES
- Lot FAR is not saved; it is rebuilt with the town (types.rs:8741-8742).
- Saved: zoneAdj, zoneUse, zoneLog, variance, varianceLog, varianceApps, varianceApp, landmarks, landmarkCalendar (engine-rs/src/state/types.rs:142-158); far/farMax on building schemes.
- On load: strip the zone* and variance* fields without raising SAVE_VERSION (precedent b5bb49e14), and close pending hearings. The fees were spent; a refund would need a ledger entry.
- A past variance loses nothing where the physical limit is at least the granted size. Buildings under way keep their own scheme.
- Trap: a landmark is protected by setting its FAR to its built FAR (engine-rs/src/month/lots.rs:215-216). Delete FAR without a replacement flag and landmarks lose that protection.
- Merged sites take area-weighted FAR (lots.rs:255-267); that becomes unnecessary.

(e) TESTS
- test/unzoned.mjs: asserts allowance = plat FAR. Waiting, not running (test/waiting.json:78). Invert it.
- test/variance-findings.mjs: runs (suites.json:50). Delete with the desk.
- test/invariants.mjs:104-108: files variances, runs in CI. Remove that step.
- test/state-checks.mjs:33-95: zoning band and variance checks go; keep "landmarked and under construction at once".
- test/opening-stock.mjs:33,120: asserts area <= FAR x lot and pins town hashes. Keep old hashes for old plans; add plan 24.
- test/assemble-build.mjs:123-129,186; groundlease.mjs:189-218 ("LESSEE RESPECTS LEGAL FAR"); build-studio.mjs:70,159,257; settlements.mjs:51; tools/playtest.mjs:658; tools/econaudit.mjs:609 (scales farMaxComm): re-base on the physical limit.
- Waiting: one-envelope.mjs:51, small-lot-rungs.mjs:72.
- engine-rs/tests/regress.rs recordings and BASELINE.json will probably move; say why in the commit.
- New tests: no lot refused for density; no rail binds; cost per foot keeps rising above 60 floors.

RECOMMENDED ORDER (my judgement)
1. Engine first: make cost and lost floor area rise honestly above 60 floors, replace the 90 cap, settle one slenderness and one storey height. Move stock.mjs in the same change. Without this, removing FAR leaves the flat 90 as the real limit.
2. Switch the allowance to physics and give landmarks their own flag.
3. Remove the variance desk and zoning labels; add the save clean-up.
4. Generator plan 24.
5. Very tall towers in Godot.

REAL-WORLD CHECK
- The city states Houston has no zoning: https://www.houstontx.gov/planning/DevelopRegs/index.html. Sources conflict on how far its other rules limit height and density, so do not claim "no limits at all" there.
- New York's Hudson Yards large-scale subarea lists a maximum FAR of 33: https://zr.planning.nyc.gov/print/pdf/node/19484. The generator's 38 is above that. Both read from search extracts, not the full pages.

QUESTIONS FOR THE OWNER
1. On 2026-10-12 the code records you allowing FAR limits back. Does today's request replace that? I read it as yes.
2. Landmark protection is a legal limit, not physics or cost. Keep it? I would, as its own rule.
3. Preset caps on the starting town (young town 14 floors): keep as a description of the start? I would; removing them adds a few floors to a handful of buildings.

NOT CHECKED: the property file's 3D view at 90+ floors, and how split lots carry FAR.