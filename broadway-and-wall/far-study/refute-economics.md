**verdict**

Do not send Part 1 as written. The direction survives: today's costs plus no limits does run away, FAR binds on almost nothing at opening rents, and price and limits must change together. But the owner's headline table mixes two bases, the 'small town' is the most extreme of six, the big-city headline reverses on a second market seed, and the main cost and rent numbers are picked or stretched from sources that disagree. PR 1 and PR 3 are not hurt by this. PR 2 needs its numbers settled first.

HOW I CHECKED. I read the engine source, the scratch patch, the raw run files and cached copies of the two Ahlfeldt papers and the Delft paper. I priced all seven towns again at 1x, 2x and 3x rents and ran three more 15-year big-city games. All of it is in /tmp/claude-0/s/622077186640/scratchpad/refute. The game repo was not touched.

WHAT MATCHES. The proposal's numbers agree with the raw files and the measurement report: +4/+13, +21.4/+4.7, 18 of 634, 46 against 22, 32% full, the 15-year ratios, 902 and 13.1. The slenderness formula (0.0147) re-derives. The Davis Langdon midpoints are right. The claim that slimmer plates never win holds on all seven towns at all three rents.

NOT CHECKED. The 25-tower build-time sample, the $2.00/lb steel price, the daylight sources, whether Davis Langdon's UK 'net' area means the same as the game's US 'rentable' area, saves, ground leases, landmarks, UI and Godot. My extra big-city runs are one per case, so they show the headline is unstable, not what the true answer is.

**problems**

[
 {
  "claim": "Part 1 table: 'FAR gone, nothing else' +4% / +13%, against 'My plan' +23% / +1%.",
  "why": "The rows use different bases. The FAR row includes the jump in the starting price estimate; the plan rows remove it (footnote). Measured on one basis: with the estimate held, FAR gone is 0.0% in both towns and the plan is +22.8% / +1.0%. With it left in, FAR gone is +3.7% / +13.4% and the plan is +26.6% / +14.7%. So the table suggests the plan tames a 13% jump in the big city. It does not. The +1% is also arithmetic, not a run: the played big city opened 40% higher.",
  "fix": "Show both rows on the same basis, ideally both bases side by side. Say plainly that removing FAR alone changes builders' income by 0.0% at opening, and that the +1% depends on a price index fix that has not been found."
 },
 {
  "claim": "'Small town' +23%, and -4% at doubled rents.",
  "why": "That is one town (village-1), the highest of the six. Same method, estimate held: +22.8, +19.4, +10.4, +6.8, +2.6, -0.5%. At doubled rents: -4.3, +2.4, -4.9, -6.9, -13.6, -14.7%. The finer height search alone gives +6% to +21%, and village-1 is again the top. The proposal priced three towns and showed the owner only the largest result. The coverage figure (25% to 43%) also covers two towns; all seven give about 20% to 43%.",
  "fix": "Replace the single column with the six-town range: about 0% to +23% at opening, and -15% to +2% at doubled rents."
 },
 {
  "claim": "'Small towns rise because builders can finally pick 3 or 7 floors', and opening land +15% is 'clear'. PR 6b says re-reading the opening price level 'works in small towns but not the big city'.",
  "why": "The run files contradict both. In the 12 played small-town pairs, builders' income at opening changed 1.02 (0.89 to 1.17), which is not clear. The implied starting price estimate rose 1.33 (1.10 to 1.62). In four pairs builders' income fell while land rose; metropolis-4 seed 4242 had income -23% and land +1%. The index jumped in small towns too: +74%, +57%, +43%, +43%, +24%, against +39% in the big city. It is the median of at most 24 sampled lots (month/surveys.rs, LAND_SURVEY_LOTS).",
  "fix": "Correct 6b: the index problem is general, not a big-city one. Report opening land split into builders' income and price estimate. Make fixing the index a gate for PR 2 as well, since that is when new towns are first re-dealt under new costs."
 },
 {
  "claim": "'The tallest was 46, against 22 today', and big offices sitting empty is the risk that must be fixed before the limits come off.",
  "why": "This is one market seed. I ran the same city on seed 4242. Today's rules built a 55-floor tower and the plan's tallest was 32. Large offices were 81% full at 24 months under today's rules (10 read) and 92% under the plan (8 read). Both headlines reverse. In the six small towns, fullness is 71% today against 72% under the plan. The other headline moves too: year-15 land was 32% lower on seed 777 (left out of the proposal) and 6% higher on seed 4242.",
  "fix": "Take the 46 against 22 line out of the owner's text, or show both seeds. Say that offices being emptier under the plan is not established. Run at least 4 to 6 big-city seeds before making it a blocker or building PR 4 around it."
 },
 {
  "claim": "PR 2 'Height costs what it costs': office cost elasticity 0.26 from 9 to 60 floors, strength 'medium'. Only the flats curve is listed as unknown.",
  "why": "The plan makes office towers cheaper per gross foot than today from about 18 to 75 floors: -5% at 25, -14% at 40, -13% at 46 floors. After lost space and higher rent, 30 to 50 floor offices are 0 to 4% cheaper against rent than today, so for offices the new brake is about zero there while the old caps come off. The 0.26 is also the low end. The same paper sets commercial at 0.5 in its own model (Table 1), and Ahlfeldt & McMillen Table 6 gives 0.541 for US tall commercial, about 0.45 per gross foot. At 0.45 on the same big-city seed, I measured the tallest office falling from 46 to 31 floors, offices going from 69% to 85% full, and those under 60% going from 5 to 1. The proposal never mentions this.",
  "fix": "Tell the owner office towers get cheaper under the plan. List the office elasticity as an open number, with 0.26 and 0.45 to 0.5 both shown. Settle it on evidence before PR 2, not on which one fills offices."
 },
 {
  "claim": "The plan leaves height to physics and cost only.",
  "why": "Flats heights are set by building code steps. land/value.rs construction_type_mult charges 0.68 up to 3 floors, 0.83 up to 7 and 1.0 above. The engine's original comment on this ladder says 'that one is the building code'. Under the plan 79% of best flats schemes across seven towns are exactly 3 or 7 floors, and 405 of 562 flats started in the six small towns are 3 or 7. None are 5 or 6, and one is 8. The proposal mentions the steps only as a 'possible double count'. The jump from 7 to 8 floors is about 22%, against about 1% from the cited 0.10 curve.",
  "fix": "Add this to 'Your calls': the wood-frame limits are a legal height rule still in the game. Either keep them as a stated exception, or price timber, podium and concrete frames by what each costs and can carry at each height."
 },
 {
  "claim": "At doubled rents, land falls 4% to 8% under the plan.",
  "why": "The sign depends on which paper is used for flats. Changing only the flats elasticity from 0.56 to 0.42 turns doubled-rent land from -8.2% to +13.9% in the big city and from -4.3% to +11.2% in village-1. Counting the frame step once as well gives about +30%. The proposal knows this (Part 3) but gives the owner a point estimate with no range.",
  "fix": "Put the range in the owner's table: about -8% to +30% in the big city at doubled rents. Say that whether land rises or falls in a boom is not yet known."
 },
 {
  "claim": "'Rent by floor' of 0.07 for flats, applied in both rent functions, strength 'medium'.",
  "why": "The source measured condo sale prices from StreetEasy, within tall buildings in New York and Chicago, not rents. It also reports a 'remarkable decline' in that premium since the early 2000s, and about 0.03 in low Swiss buildings. The plan applies it to every flat, scaled so 4 floors = 1, which cuts rent on standing 1-floor flats by 5.5% and 2-floor flats by 3%. In three of six small towns one lot in ten loses 20% to 25% of its land value; without this term that figure is 0%. It also carries about 18 points of the big city's doubled-rent result (-26.5% without it, -8.2% with it).",
  "fix": "Do not apply it below the heights it was measured at, and do not lower rents on standing walk-ups. Relabel the source as sale prices and mark it weak for rental flats. Tell the owner some edge lots lose a fifth to a quarter of their value."
 },
 {
  "claim": "Tall flats lose less floor space than offices (76% net), so the scheme takes 32% off the office loss from 5 floors up.",
  "why": "The 76% is from 27 residential towers over 300 m, applied down to 5 floors. Ahlfeldt & McMillen, a source the plan already uses, found the opposite: the net-to-gross ratio falls 0.193 per unit of log height for flats against 0.089 for offices ('more than twice as large'). That same 0.193 was used to turn their flats cost of 0.61 into the 0.42 alternative, so the +30% case takes the cost saving and skips the space loss.",
  "fix": "Disclose the conflict. Use one consistent pair: gross cost with that paper's space loss, or usable cost with no separate loss. Re-run the 0.42 case that way before quoting +30%."
 },
 {
  "claim": "'Building time' is listed as one of the things that decides height.",
  "why": "For most heights the plan builds faster than today. The scratch code takes the smaller of the game's slope and 18 + 0.38 x floors. Offices from about 14 to 31 floors and flats from about 8 to 41 floors finish sooner: 21-floor flats take 26 months instead of 34, and 22-floor offices 26 instead of 30. The sample was towers of 33 to 110 floors, so most of that range is outside it. Time only becomes a brake above about 32 floors for offices and 42 for flats.",
  "fix": "Use the tower line only inside its sample, and find a source for 8 to 32 floors. Tell the owner mid-rise gets faster and cheaper to carry."
 },
 {
  "claim": "Absorption is handled: schemes 'do not' ignore each other because filed and started space is counted.",
  "why": "True for filed and started jobs, but every figure in the owner's land table is priced with no allowance for the neighbours. The land queue needs 12 months of history (month/devfeas.rs:198), and I confirmed it is absent at opening in all seven towns. Added up, the best flats schemes in metropolis-4 come to 45.9M sf against 19.4M standing at opening rents, and 133.6M at doubled rents, almost seven times the town's flats. Today's rules have the same fault (146.9M), so the plan does not cause it, but it does not cure it either and the proposal does not say so.",
  "fix": "State that opening and doubled-rent land values assume every lot could fill its own building. Re-price the table with the queue switched on (from month 12 of a run), and consider seeding a queue at opening before the limits come off."
 },
 {
  "claim": "'Cost stops almost every building before FAR would.'",
  "why": "True at opening rents only. Under the plan's own rules FAR would bind on 0% to 21% of lots at doubled rents and 34% to 65% at tripled rents, where big-city land rises 12% instead of falling. The measurement report gave the high-rent warning; Part 1 dropped it. With coverage limits also gone, the extreme case for PR 5, FAR would bind on 13% to 49% of lots at doubled rents. In fairness, flats rents never passed 1.5 times opening against cost in the 15-year runs, so this is a boom or long-game case.",
  "fix": "Write 'at today's rents'. Add that in a strong boom FAR would have held back a third to two thirds of lots, so that is where removing it will show. Add 3x rents and a longer run to PR 6's proof."
 },
 {
  "claim": "PR 4 passes if offices over 50k sf are 'no emptier at 24 months' over 3 big-city seeds and six towns; if not, PR 6 waits.",
  "why": "The test cannot tell a real change from luck. Fullness varies by about 26 points between buildings, with only 7 to 13 readings per big-city run. On two seeds the gap was -19 points and then +11. At that spread and sample, only a gap of roughly 11 points or more would show. A pass or fail set on an outcome also invites tuning the rent response to reach it, which the house rules forbid.",
  "fix": "Judge PR 4 on the mechanism: compare each scheme's forecast rent and fill with what it got, building by building, under both rule sets. Use fullness as an alarm, with enough seeds to state the smallest gap it can detect."
 }
]