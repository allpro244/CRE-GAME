**report**

REAL-WORLD NUMBERS FOR HEIGHT LIMITED BY PHYSICS AND COST ONLY
Code read at commit ffd532a4a, nothing edited. Paths are under /home/user/CRE-GAME/broadway-and-wall/engine-rs/src. "Read" = I opened the source. "Snippet" = search summary only. "Mine" = my arithmetic or inference.

BOTTOM LINE
- Removing FAR is safe only if the cost side can stop a tower. Today it cannot: the cost curve is flat above 60 floors, floor area lost to the core does not grow with height, build time stops growing at 21 floors, and rent has no floor premium.
- With FAR gone, any site where a 60-floor tower pays would run to the 90-floor cap or the slenderness cap (mine, from the marginal costs below).
- In reality land gains value only where the limit was binding. City-wide, removing limits can lower total land value.

WHAT THE CODE DOES (all read)
- Cost: land/value.rs:24, function at 247-256. Implied elasticity of cost to height: 0.13 (4-13 floors), 0.38 (13-24.5), 0.46 (24.5-40), 0.19 (40-60), 0 above 60.
- Cost of one more floor, in multiples of the base cost (mine): 1.58 at 14, 2.13 at 24, 2.76 at 39, then DOWN to 2.17 at 41, 2.44 at 59, 2.00 at 61 and after. Real marginal cost only rises. The two drops make the optimum jump.
- Core: land/value.rs:180-190 takes 360 + 60 sf at any height above 4 floors. A 10,000 sf plate is 88.8% rentable at 5 floors and at 90. The same function is duplicated at month/lots.rs:69.
- The structure rule at land/value.rs:172 instead demands 135 sf more plate per extra floor, as a hard ban. So core need has two answers.
- Hard caps: land/value.rs:80-82 (slenderness 12, 90 floors) and 26-27 (2 floors for shops and sheds). FAR cap at land/mod.rs:203-208 and actions/dev.rs:1163-1170.
- Months: land/mod.rs:291 stops at 21 floors (30 months office, 34 apartments; value.rs:68).
- Rent: I found no floor or height term in land/value.rs rent code or month/rent.rs. Height costs more and earns nothing extra.
- The caps forbid buildings that were built (floors from physical_max_floors, mine):
  1 Wall St 1907, 30x40 ft lot: game 6, real 18
  Gillender 1897, 26x73 ft: game 12, real 20
  Met Life Tower 1909, 75x85 ft: game 45, real 50
  432 Park, 93x93 ft: game 62, real 85
  Real figures: https://www.skyscraper.org/sky-high-and-the-logic-of-luxury/history-of-slenderness/ (read); 432 Park floors from Wikipedia.
- Earlier trial: archive/SIM_PROBE_2026-10-09.md:645-659 records a "Houston rules" branch with no FAR. Ring median floors 4 to 8, FAR 2.8 to 5.6, buildings of 10+ floors 63 to 90, population about unchanged.

1. CONSTRUCTION COST AGAINST HEIGHT
- Ahlfeldt & Barr, working paper (read), https://personal.lse.ac.uk/ahlfeldg/WP/GA_JB_-_Skyskrapers.pdf : elasticity 0.10 up to 9 floors; for taller buildings 0.26 commercial, 0.56 residential. The older rule of thumb is 2% per floor. Their fit to Clark & Kingston 1930 gives 0.17, with average cost lowest at 22 floors.
- Ahlfeldt & McMillen, CESifo 6730 (read), https://www.ifo.de/DocDL/cesifo1_wp6730.pdf , Table 6, cost per USABLE foot: 0.25 under 5 floors; US tall 0.54 commercial, 0.61 residential; 1.73 at 90+ floors (engineering estimates, 9 points). Taking out their net-to-gross loss (0.089 and 0.193) leaves about 0.45, 0.42 and 1.64 per gross foot (mine).
- De Jong & Wamelink, Delft (read), https://www.irbnet.de/daten/iconda/CIB16569.pdf : +8% per 10 floors overall; structure +10-15%, services +10-15%, lifts +15-20%, facade +3-4%.
- Turner & Townsend 2024 (read), https://ent.news/2024/6/1402.pdf : prestige high-rise office over A-grade up to 20 floors is 1.31x New York, 1.29x Chicago, 1.35x Houston, 1.23x LA, 1.21x San Francisco. Mixes quality with height.

Multiplier, 4 floors = 1.00 (source rows are my arithmetic from the elasticities)
Floors                      13    24.5  40    60    80    100
Game                        1.16  1.48  1.85  2.00  2.00  2.00
A&B commercial              1.19  1.41  1.60  1.78  1.91  2.03
A&M US commercial, gross    1.54  2.05  2.56  3.07  3.50  3.87
Delft +8% per 10            1.07  1.16  1.29  1.45  1.61  1.77
A&B residential             1.33  1.90  2.50  3.14  3.69  4.18
A&B, rising to 1.64 by 100:
  commercial                1.19  1.41  1.60  1.78  2.10  2.80
  residential               1.33  1.90  2.50  3.14  3.97  5.38

Reading: up to 40 floors the game's office curve is inside the evidence. It is wrong above 40. Apartments share the office curve and are too cheap when tall: 8 to 40 floors costs 1.73x in the game, against 2.0x to 2.3x in the two studies.
The apartment step at value.rs:258-263 (0.68 / 0.83 / 1.0) reflects wood-frame rules, so it is partly building code, not physics.

2. FLOOR AREA LOST
- Office net to gross, Davis Langdon 2002, quoted in the Delft paper (read): 2-4 floors 88-91%; 5-9 84-88%; 10-19 77-85%; 20-29 75-83%; 30-39 74-79%; 40+ 72-77%. The 1997 edition is 3-5 points lower: https://jfa.arch.metu.edu.tr/uploads/docs/sayilar/sayi-26-2/69-89.pdf (read). Delft's straight-line version: 90% less 0.40 points per floor, at about 1,000 m2 per floor.
- Ten tallest offices: average 68.5% net, core 26% of the floor (same METU paper, read).
- Supertall apartments, 27 towers of 73-150 storeys: average 76%, range 56-84%: https://mdpi.com/2673-8945/1/1/4 (fetched).
- Clark & Kingston 63 floors: 67.6%. Empire State as planned: 73.9% (mine, from Ahlfeldt & Barr Table A2).
- Lifts: one per 45,000-50,000 sf of office or 50-60 flats, about 38 sf of shaft each; shaft area grows with the square of height: https://goff.substack.com/p/may-25-2024-elevators (read; a blog). Delft: 50 floors and 50,000 m2 needs 14 lifts, 4.5% of gross.
- I found no 60 / 80 / 100-floor breakdown. Those rows below are read off supertall averages.
- Minimum plate: no source gives one. Real buildings show small plates are allowed and simply inefficient, so let the core share decide.

3. SLENDERNESS
- Engineers call a tower slender from 1:10 or 1:12; the old World Trade Center was under 1:7, 432 Park 1:15 (Skyscraper Museum, read). Highcliff, Hong Kong, 1:20 (snippet). 111 West 57th, 1:24 (snippet): https://www.architecturalrecord.com/articles/15106-a-cliff-dwellers-guide-to-tall-skinny-buildings
- Dampers are not required by code but are considered essential on supertalls (same article, read). I found no source for a fixed ratio where they become necessary; it is set by sway, not by a ratio.
- Damper cost: rule of thumb about 2% of construction cost (snippet, https://www.researchgate.net/publication/272676876 ). Observed 0.2%, and Citicorp's $1.5m damper saved $3.5-4m of steel: https://engineering.purdue.edu/~ce573/Documents/Intro%20to%20Structural%20Motion%20Control_Chapter4.pdf (read).
- Ordinary steel weight: floors/3 + 7 psf: https://user.eng.umd.edu/~ccfu/ref/Rules_of_Thumb_Feb2000.pdf (read; its authors call it an oversimplification).
- Pricing it instead of banning it (mine, not from a source): a cantilever at 40 psf wind and height/500 drift needs about 0.0147 x (height/width)^3 psf of extra steel. That is 5 psf at 1:7, 15 at 1:10, 25 at 1:12, 50 at 1:15, 117 at 1:20, 203 at 1:24. It assumes ideal placement and no taper. Good for shape, not level.

4. GROUND, TIME, MONEY
- Bedrock, Manhattan 1899-1915: depth adds net cost only above about 20 floors. Extra depth of 9.6 m added about 7% at 32 floors and under 0.5% at 21. Caissons were 8-9% of cost on one 1893 tower: https://archive.fordham.edu/ECONOMICS_RESEARCH/PAPERS/dp2010_09_barr_tassier_trendafilov.pdf (read).
- Cost of height is U-shaped in bedrock depth: elasticity about 0.2 at middle depths, 0.8 at zero, over 1.0 very deep: https://marroninstitute.nyu.edu/uploads/files/Skyscraper_Revolution_resubmit_03092026.pdf (read).
- Months: I found no authoritative table by height. I took start and finish dates for 25 US towers of 33-110 floors, mostly from Wikipedia, many year-only. Averages: 32 months at 30-50 floors, 41 at 51-62, 48 at 63-80, 54 above 80. Straight line: 18 + 0.38 x floors, R2 0.37.
- US apartments of all sizes average 16.5 months start to finish; 20+ units, 21.7 months from permit: https://eyeonhousing.org/2026/09/shorter-apartment-construction-time-in-2025/ (fetched).
- So the game is slow at 21 floors (30 months against about 26) and fast at 60 (30 against about 41).
- Interest (mine): 11 extra months at 8%, half drawn on average, is about 3.7% of building cost plus 7.3% of land cost, before delayed rent.

5. RENT BY FLOOR
- Elasticity of rent to floor number, New York and Chicago: office about 0.03, apartments about 0.07 (Ahlfeldt & Barr, read).
- Liu, Rosenthal & Strange, 2016 draft (read): office 0.6% per floor (elasticity 0.086) in tenant data, 1.7% per floor in sale memoranda. Steeper at 60+ floors: 1.6% per floor. Ground-floor premium 25-33% for a 30-floor building in the tenant data. https://www.clevelandfed.org/-/media/project/clevelandfedtenant/clevelandfedsite/events/2016/2016workshoponpureconomics/2016-the-vertical-city-rent-gradients-and-spatial-structure-pdf.pdf
- Whole-building average against a 4-floor building (mine): 40 floors, office +7% (0.033) to +19% (0.086), apartments +16%; 80 floors, +9% to +26%, and +21%.
- The rent premium is far smaller than the cost premium. Height is paid for by saving land.

6. DAYLIGHT AND COVERAGE
- Useful daylight reaches 1.5-2 times window-head height with blinds, up to 2.5 without (snippet, https://ocw.mit.edu/courses/4-430-daylighting-spring-2012/868a0ee65ab017f2d0b013de3bbfd75f_MIT4_430S12_lec05.pdf ). With a 9-10 ft head that is 14-25 ft.
- Before fluorescent light, offices had to be within about 30 ft of a window, and floors were about 65% usable against up to 80% after: https://worksinprogress.co/issue/why-skyscrapers-are-so-short/ (read).
- Modern core-to-window depth: ten tallest average 12.1 m (40 ft), recommended 10-14 m, some US and Asian towers 17 m (METU, read).
- Best evidence that this is physics: the Equitable Building (1915, no zoning) filled its lot at the base, but upper floors were H-shaped with light courts, about 30,000 sf on a 49,614 sf lot, roughly 60%: https://en.wikipedia.org/wiki/Equitable_Building_(Manhattan) (fetched; the 60% is mine).
- PHYSICS: distance from glass; side walls on a lot line get no windows; a neighbour can block light; shops and sheds need little daylight, so they can cover nearly everything.
- LAW: FAR; 1916-style setbacks; the 25% tower rule; required yards; Germany's 8 m maximum; New York's 30 ft room-depth rule (snippet, https://codelibrary.amlegal.com/codes/newyorkcity/latest/NYCadmin/0-0-0-175858 ), though that one codifies physics.
- MAX_COVERAGE (value.rs:25) of 0.70 for apartments matches a building 60-70 ft deep on a 100 ft lot (mine), so it is about right there but wrong on shallow, corner or very deep lots. Use depth from windows instead of a flat share.
- The 2-floor limit on shops and sheds is neither physics nor law. Real cities have department stores and loft factories. Price the upper floors instead; I have no number for that.

7. CITIES WITHOUT LIMITS
- New York before 1916: 74 buildings of 80 m or more, average 23.7 floors, range 12-57. About half in lower Manhattan, the rest north of 14th St. Land per front foot averaged $7,223 south of City Hall, $927 up to 14th St, $2,354 above. Towers followed land price, not rock (Fordham paper, read). By 1913 Manhattan had close to 1,000 buildings of 11-20 floors and only 51 of 21-60 (Works in Progress, read).
- The 1916 rules cut New York's tall buildings by about 9.5 floors on average: https://sasn.rutgers.edu/sites/default/files/2024-02/2011-001.pdf (read).
- Chicago before 1923 is NOT an unlimited case. It capped height from 1893: 130 ft, 260 in 1902, 200 in 1911, 260 plus towers in 1920 (same paper). Those caps were binding, and towers over 100 m followed within a few years of 1920 (A&M, read).
- Houston: 151 buildings over 300 ft, 40 over 492 ft, clustered downtown, in Uptown 6 miles west and at the medical centre, with some isolated towers; otherwise mostly low-rise: https://en.wikipedia.org/wiki/List_of_tallest_buildings_in_Houston (read). I found no reliable Houston land values.
- Economic height: 63 floors at $200/sf land in 1929, on an 81,000 sf Manhattan lot; return 10.25%, against 10.06% at 75 floors: https://buildingtheskyline.org/?p=4490 (fetched). The peak is very flat.
- Height rises 0.48% per 1% of land price for commercial, 0.31-0.40% for residential (A&M, read).

Effect of FAR on land price
- Elasticity of land price to allowed FAR, five US cities (Brueckner & Singh, read), https://www.lincolninst.edu/app/uploads/legacy-files/sources/events/singh_stringency_of_land-use_regulation.pdf : Manhattan 0.60, Queens 0.49, Brooklyn 0.22, Bronx 0.21, Staten Island zero (not binding), Washington 0.38-0.72, Boston 0.24, San Francisco 0.12 (not significant), Chicago 0.09 (weak).
- China: 0.75 residential and 0.57 commercial raw; about 0.36 for both once parcels are matched: https://mpra.ub.uni-muenchen.de/70289/1/MPRA_paper_70289.pdf (read).
- Manhattan condos sold at over twice the cost of adding floors; Houston showed no such gap: https://www.nber.org/digest/mar04/why-manhattan-housing-so-expensive (read).
- City-wide, a modelled result: removing all height limits lowers total land value 3.9% in developing and 8.1% in developed economies. The centre rises and the edge falls, because the city gets more compact (Skyscraper Revolution, Table 5, read). The effect is smaller in small cities.

RECOMMENDED NUMBERS
Item | Number | Source | Confidence
Office cost elasticity, up to 9 floors | 0.10 | A&B | medium
Office, 9-60 floors | 0.26, tested up to 0.45 | A&B; A&M | medium (wide range)
Apartments, 9-60 floors | 0.56, tested down to 0.42 | A&B; A&M | medium
Any use, 90+ floors | about 1.6 | A&M, 9 engineering points | weak
Joining 60 to 90+ | smooth, marginal cost always rising | mine | weak
Office net/gross at 3, 7, 15, 25, 35, 45 floors | 89.5, 86, 81, 79, 76.5, 74.5% | Langdon midpoints | good
Office net/gross at 60, 80, 100 | about 72, 70, 68% | read off supertall averages | weak
Apartments net/gross, 73+ floors | 76% | 27 towers | medium
Lifts | 1 per 45,000-50,000 sf office; 1 per 50-60 flats | rule of thumb | medium
Shaft per lift | 38 sf plus lobby | blog | weak
Slenderness ban at 12 | remove; charge for steel instead | built 1:15, 1:20, 1:24 | good that it is not a limit
Extra steel | 0.0147 x ratio^3 psf | my derivation | weak on level
Damper | 2% of cost, triggered by sway | rule of thumb | weak
90-floor cap | remove; cost should bind first | 98-110 floor towers exist | good
Floor height | 12.6 ft average in New York towers, so 12.5 is fine | Barr, https://sasn.rutgers.edu/sites/default/files/2024-02/2008-002.pdf | good
Deep rock | 0 below 20 floors, about +7% at 32 floors per 10 m | Barr et al., 1899-1915 data | medium, old
Build months | 18 + 0.38 x floors | my 25-tower sample | weak to medium
Office rent by floor | elasticity 0.03-0.09 | A&B; Liu et al. | medium
Apartment rent by floor | elasticity 0.07 | A&B | medium
Ground-floor premium | 25-33% | Liu et al. | medium
Office depth from window | 40 ft typical, up to 55 | METU | good
Apartment depth from window | 30 ft | New York code | medium

USE AS CHECKS, NEVER AS INPUTS
- Height against land price: about 0.48 commercial, 0.31-0.40 residential.
- After removal: centre land up, edge flat or down, lots whose limit was not binding unchanged, total not automatically higher.
- Skyline: clustered, a few very tall, most buildings well under 20 floors.

DESIGN WARNINGS (mine)
- Pick one basis. If cost is per gross foot and the core loss is separate, use the A&B or "gross" figures. Using A&M's 0.54, 0.61 or 1.73 alongside a rising core loss counts the loss twice.
- The cost elasticities already contain lifts, structure and typical slenderness. Charge slenderness steel only for the part beyond a normal ratio of about 7.
- With a low elasticity such as 0.26, best height is extremely sensitive to rent: 10% more rent gives roughly 50% more floors. Core loss, time and a steepening curve are what steady it.
- residual_floor_choices (value.rs:286-303) tries only 1, 2, 4, 8, 14 and the envelope height. Without FAR there is no envelope height, so it needs a real search for the best height.

WEAKEST POINTS
Cost above 60 floors, net-to-gross above 45 floors, slenderness cost level, damper trigger, build months, Houston land values, minimum plate. I could not open the Clark & Kingston table, the Watts supertall paper, RSMeans or the published journal versions; figures from the two Ahlfeldt papers are from the working papers.

No facts here came from the user's memory.
