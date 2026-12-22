**report**

FAR STUDY, MEASUREMENTS. Everything ran in a scratch copy at commit ffd532a4a. The game repo was only read.

SHORT ANSWER
1. FAR almost never decides anything at opening rents. The best scheme exceeds the legal FAR on 0 of 1,412 lots (small town) and 0 of 6,212 (largest city). In five more towns it is 0, except 1 lot of 1,078 in one town under some rule sets.
2. The hidden caps bind more than FAR: the plate/135 "core rule", 12:1 slenderness and 90 floors (land/value.rs:169-174). Take them out with today's costs and height runs away to 443 floors, where my search stopped.
3. With height priced honestly (C), nothing ran away. Cost is the limit almost everywhere, as the owner proposed. It is the general cost of height that does it. Slenderness itself is a small second.
4. Over 15 years C is not clearly different from today on average land value, building, vacancy, rents or firm failures. Two differences are clear: opening land is about 17% higher, and the dearest lot at year 15 is about 21% cheaper.
5. The October problem is not cured by pricing height. C still started a 361k sf, 43 floor office tower that was 48% full 25 months after completion. Today's rules also produce half-empty offices.

WHAT WAS COMPARED
A = today. All five saved-game fingerprints match the ones recorded on origin/main (#1762), so A is today's engine. Main is 16 commits ahead of my copy; its later engine speed changes were not run.
B = FAR limit removed, all else as today. The allowance becomes what the plate can physically carry (the 10 October rule).
A+search = today's rules, but the height search tries every sensible height, not only 1, 2, 4, 8, 14 and the maximum (land/value.rs:296, month/devfeas.rs:27).
C = no FAR and no 12:1, core rule or 90 cap; full height search; no 0.72 rentable floor from 5 floors up; and these costs:
- Height cost, 4 floors = 1.00. Elasticity 0.10 to 9 floors, then 0.26 office/shops and 0.56 flats (Ahlfeldt & Barr, https://personal.lse.ac.uk/ahlfeldg/WP/GA_JB_-_Skyskrapers.pdf). From 60 floors it climbs to 1.64 at 100 (Ahlfeldt & McMillen, https://www.ifo.de/DocDL/cesifo1_wp6730.pdf). The straight climb between the two is my interpolation.
- Slenderness: extra steel 0.0147 x ((height/width)^3 - 7^3) lb per sf, a cantilever derivation I re-derived (40 psf wind, H/500 drift). Priced at $2.00/lb in place. WEAK: material price from https://www.gordian.com/resources/steel-costs-2023/ , fabrication and erection from an unverified guide, https://steelcalculator.pages.dev/reference/steel-construction-costs/ ; both read only as search summaries. Damper cost left out, no sourced trigger.
- Core and lifts grow with height: fitted to Davis Langdon ratios to 45 floors (https://www.irbnet.de/daten/iconda/CIB16569.pdf) and supertall averages above. Flats lose less (https://mdpi.com/2673-8945/1/1/4).
- Build months: the smaller of the game's own slope (uncapped) and 18 + 0.38 x floors (25 US towers). Interest and land carry follow the months.
Not changed in C: maximum lot coverage by use, 2 floor limit for shops and sheds, 18 floor cap on ground leases, landmarks, the town generator. No rent premium by floor (tested only as a sensitivity).

1. OPENING
Same opening state, every lot priced under each rule. Land $M, change against A. Floors are median/p90/max.

Small town (1,412 lots)
A 498, floors 2/4/14
B 517 (+3.7%), 2/4/14
A+search 604 (+21.4%), 3/7/14
C 604 (+21.3%), 3/7/7
Largest city (6,212 lots)
A 9,095, 2/14/26, 14 lots at 20+ floors
B 10,314 (+13.4%), 2/14/26
A+search 9,525 (+4.7%)
C 9,919 (+9.1%), 3/7/19, no lot at 20+
Other five towns, C against A: +20.5%, +13.9%, +13.6%, +4.8%, -2.2%. B: +4.6% to +9.6%.

Land $/lot sf, median/p90, by distance band, with band total $M
Small town
 nearest 5%: A 143/312 (67) | B 160/320 (71) | C 206/314 (77)
 5-20%: A 82/171 (99) | B 89/178 (105) | C 101/227 (127)
 20-50%: A 49/165 (197) | B 49/177 (205) | C 63/223 (244)
 outer 50%: A 18/60 (135) | B 18/62 (136) | C 19/77 (157)
Largest city
 nearest 5%: A 680/946 (1,094) | B 851/1068 (1,267) | C 732/916 (1,108)
 5-20%: A 420/792 (2,321) | B 557/929 (2,719) | C 545/789 (2,491)
 20-50%: A 166/521 (2,577) | B 218/648 (3,002) | C 233/596 (2,940)
 outer 50%: A 114/258 (3,103) | B 120/306 (3,327) | C 120/350 (3,380)

Two things drive these, and neither is taller building:
- B's rise is not income. Builder income moved 0.0% in both. The rise is the opening price texture, which is multiplied by the share of legal FAR a lot can use (land/mod.rs:579-580, land/value.rs:236). Remove FAR and that share jumps to about 1. This term must be re-based, or removing FAR prints land value.
- C's gain in small towns is the finer search finding 3 and 7 floor flats that today's list skips. A+search gets the same gain with FAR still in.

What stops the best scheme going higher (lots whose best is 8+ floors)
Largest city, A: cost 979, core rule 867, 12:1 2, legal FAR 0. C: cost on all 379.
Small town, A: cost 91, core rule 15. C: no lot reaches 8 floors.
Metropolis town (1,078 lots), A: cost 281, core rule 125, 12:1 9, legal FAR 5. C: cost on all 143.

Rent stress, largest city (rents multiplied, nothing else moved)
x1.5: B +6.9% | caps off, costs as today +398% | C -18.1%, max 35 floors
x2: B +7.0% | +711% | C -24.0%, max 48 floors
x3: B +13.7% | +1085%, 5,356 lots at 443 floors | C -14.4%, max 64 floors
Lots where legal FAR would bind under C: 0% at x1.5, 0.4% at x2, 16.9% at x3 (small town 3.8%, 6.2%, 51.3%). So FAR matters only in very high rents.
At every rent, C is stopped mainly by the height cost curve. Slenderness is first on 0.5 to 1% of 20+ floor lots at x3.

The numbers that decide C, largest city at x2 rents: C as built -24%; with flats elasticity 0.42 AND rent rising by floor (0.06 office, 0.07 flats) +18%. As built, C is hard on flats: no 20+ floor flats scheme is best at opening rents, even in towns whose standing stock has 37 to 43 floor buildings.

2. FIFTEEN YEARS (no player)
Six towns of about 1,060 to 1,530 lots, two market seeds for A and C (12 pairs). B has 8 pairs, A+search 6. Ratios are averaged by town, with a 95% range over the six towns. "Clear" = the range excludes 1.00. With 24 measures per comparison, expect about one false "clear".

                    C/A                B/A
opening land        1.17 (1.06-1.30) CLEAR   1.00 (0.94-1.06)
average land        1.00 (0.89-1.12)   0.85 (0.71-1.01)
land, year 15       1.03 (0.90-1.17)   0.79 (0.53-1.19)
dearest lot, yr 15  0.79 (0.63-0.99) CLEAR   0.64 (0.37-1.13)
signed schemes      1.03 (0.85-1.26)   0.95 (0.82-1.11)
starts, count       1.02 (0.82-1.27)   0.98 (0.85-1.14)
starts, sf          1.07 (0.83-1.39)   0.97 (0.82-1.15)
deliveries, sf      1.13 (0.87-1.45)   0.94 (0.81-1.10)
tallest signed      0.83 (0.62-1.11)   0.68 (0.41-1.13)
tallest started     0.96 (0.71-1.31)   1.02 (0.80-1.30)
firm failures       0.92 (0.84-1.01)   1.03 (0.85-1.24)
office vacancy      0.94 (0.79-1.11)   1.09 (0.96-1.23)
office rent         1.01 (0.93-1.11)   0.87 (0.76-1.00) borderline
shop vacancy        1.03 (0.88-1.20)   1.32 (0.94-1.87)
shop rent           1.02 (0.96-1.09)   0.91 (0.83-1.00)
flats vacancy       1.02 (0.98-1.06)   1.00 (0.96-1.04)
flats rent          1.02 (0.95-1.10)   0.93 (0.83-1.04)
shed vacancy        0.95 (0.78-1.15)   1.06 (0.84-1.34)
shed rent           1.03 (0.99-1.09)   0.95 (0.87-1.03)

Levels, mean of 12 runs, A then C: starts 127, 127; signed 203, 206; failures 125, 116; office vacancy 5.2%, 4.9%; flats 4.6%, 4.7%.
These tests are blunt. The same town under the same rules gives average land 0.29 to 0.84 times as high on the other market seed. A real 10 to 20% effect could be hiding.
Trap: office stock reads 7% lower under C in all 12 pairs. That is measurement, not building: the bigger core re-measures the same standing buildings as less rentable space from month 0.
B's opening ratio is 1.00 here because the opening is re-dealt under each rule; the +4 to 13% above holds the opening state fixed.

Largest city, ONE pair only, A then C: opening land $9.1bn, $11.9bn; 15 year average $19.1bn, $18.9bn; starts 636, 709; signed 557, 707; delivered 17.1M, 19.6M sf; tallest started 22, 35 floors; starts at 20+ floors 2, 15; failures 115, 101; office vacancy 8.9%, 8.9%.

FIRST BOOM: LARGEST START
First boom = up to the first recession that ends a run of 24+ months. Some runs had none, so their boom lasts all 15 years. Shown as sf, floors, share of that use's stock, how full 24 months after opening.
metropolis-4, seed 777: A flats 257k 14fl 1.3% 91% full, office 148k 28fl 2.6% 99% | B flats 154k 4fl 0.8% 99%, office 120k 14fl 2.1% 99% | C office 361k 43fl 6.6% (below)
metropolis-4, seed 4242: A office 103k 14fl 1.9% 49% | B flats 122k 14fl 0.6% 100% | C flats 115k 14fl 0.6% 96%
metropolis-6, seed 777: A flats 78k 14fl 0.5% 92% | B office 76k 14fl 1.8% 100% | C flats 225k 11fl 1.4% 97%, office 119k 22fl 3.1% 61%
metropolis-6, seed 4242: A flats 56k 14fl | B flats 46k 4fl | C flats 49k 7fl; all 0.3%, 96 to 100%
harbour-5, seed 777: A shed 85k, office 53k 16fl 2.6% 92% | B shed 94k, office 84k 8fl 4.0% 96% | C office 53k 19fl 2.9% 93%
harbour-3, seed 777: A flats 76k 8fl | B flats 34k 8fl | C flats 66k 7fl 90%
village-2, seed 777: A office 93k 14fl 4.8%, too late to read | B shed 44k | C shed 25k
Other village and harbour runs: nothing over 85k sf, mostly sheds and low flats.
largest city: A office 248k 14fl 1.2% 94% | C office 331k 30fl 1.8% 69%

The 43 floor tower (C, metropolis-4, 10,493 sf lot, started month 142, late in a run with no recession):
- I replayed it. 48% full 25 months after completion, 58% at 31 months. Town office vacancy went from 9% at its start to 19% at completion; rent fell from 68.7 to 55.5.
- Cost set its height. Best height that month: 74 with today's costs and no caps, 38 under C, 24 with office elasticity 0.45. Equity and lender did not limit it: loan 61% of a $137M cost, firm cash $134M.
- The builder's own sum already expected about 39 months to lease up and still showed a large profit: value $1,011/sf against $443 cost and $189 lost in lease-up.
- Three offices totalling 825k sf, about 15% of stock, started there within 8 months. My inference, not checked: each was judged without the others.
A dearer height curve does not fix this. With office elasticity 0.45 the same town built a 320k sf, 9 floor office that was 41% full at 24 months.

All offices of 50k+ sf with a 24 month reading: A 24, mean 76% full, 5 under 60%. B 20, 93%, 1. C 24, 77%, 6. Flats of that size average 96 to 97% under all three.
Office starts above 3% of stock, same 8 pairs: A 3, B 3, C 7 (two above 5%, largest 8.1%). Small counts, but the one warning sign for C.
What stopped starts of 60k+ sf: A cost 66, core rule 12, legal FAR 2. C cost 88, demand 4. Built at the best height for that month: A 66 of 80, C 51 of 92 (22 shorter, 19 taller). I cannot separate equity or lender limits from the market moving between signing and start.

3. TWO LAND ANSWERS
Yes, today and after. The change neither cures nor clearly worsens it.
- Opening, builder's residual / opening price texture, p10/median/p90. Largest city: A 0.32/0.63/2.80, C 0.28/0.57/1.28. Small town: A 0.54/1.34/5.30, C 0.55/1.61/4.48. The price is a weighted average of the two, and texture carries most lots in the largest city (A 65%, C 76%).
- Years 1 to 15, residual / district sales, town median: A 0.96, C 0.96 in the typical year. Worst year 1.39 in A, 2.54 in C.
- Land sold / its price: median 0.97 A, 0.93 B, 0.99 C, with wide tails (p10 about 0.65, p90 about 1.4 to 1.5).
- Buildings assessed below their own land: typical year A 3.6%, B 1.6%, C 3.5%. Worst year 21%, 22%, 30%.
- Bare land has one answer by construction: its assessment is the price (month/mark.rs:42).

4. WHAT BROKE
- All 44 fifteen-year runs finished. No panic, no game over.
- The one runaway is caps removed with today's costs. Today's cost per foot goes flat at the top: $341/sf at 60 floors and at 80 in the replay. Removing the caps without a rising cost curve is unsafe.
- Speed, rough, four runs sharing the machine: C took about 11% longer in the towns, 18% in the largest city.

WHAT I WOULD TAKE FROM THIS (judgement)
- Removing FAR is safe for land value if two things go with it: the texture term that uses FAR is re-based, and the height cost curve replaces the caps in the same change.
- The finer height search is worth having whatever is decided about FAR.
- Oversized offices are a demand problem (how schemes count each other and the lease-up), separate from height.
- Settle flats elasticity and rent by floor on evidence before building. They swing C from -24% to +18% in a strong market.

NOT DONE
- Largest city has one market seed and no B run over time.
- Office elasticity 0.45 was played in two towns only. Flats 0.42 and rent by floor were priced at opening only, never played.
- No player actions, no conserve run on C, no test of ground leases or landmarks under C.
- No fact here came from memory.

Scratch files: /tmp/claude-0/s/622077186640/scratchpad/far/repo (uncommitted patch), /tmp/claude-0/s/622077186640/scratchpad/far/out (raw results), /tmp/claude-0/s/622077186640/scratchpad/far/ci.py and /tmp/claude-0/s/622077186640/scratchpad/far/boom.py (tables).