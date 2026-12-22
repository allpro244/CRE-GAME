"""THE HANDMADE MANHATTAN: the drawing, and the bake that cuts it into blocks.

    pip install shapely
    python3 pipeline/manhattan-island/draw.py          # writes src/citygen/data/manhattan-island.mjs

The real island has 42,550 tax lots (PLUTO, NYC Open Data 64uk-42ks). This one
is the whole island at about a third of that: FEWER blocks, never smaller ones.
A Manhattan block here is 200 ft deep, a street is 60 ft, a wide street and an
avenue are 100 ft, Park Avenue is 140 -- the 1811 plan's own numbers -- because every rent, cost and
floor plate in the game is quoted against real dimensions. What gives is how
many: about 0.57 of the cross streets and 9 of the avenues.

HOW IT IS DRAWN. Coordinates are (u, v): metres east of Fifth Avenue and metres
north of 59th Street, along the grid (29 degrees off true north).
  * Cross streets keep their REAL numbers, and some numbers are simply missing,
    so 42nd Street is where Grand Central is and the park runs 59th to 110th.
  * The avenues kept are listed in AVE.
  * The coast (Borough Boundaries, gthc-hcne, piers rounded off), the streets
    below 14th and the slanted uptown roads (Street Centerline, inkn-q76z) were
    traced from the city's records through the same reduction and then edited by
    hand here. This file is the source; nothing is fetched.
Lots, buildings, ages and owners are NOT here: the run's seed cuts them.
"""
import json, math, os
from shapely.geometry import LineString, Polygon, Point, box
from shapely.ops import polygonize, unary_union

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "src", "citygen", "data", "manhattan-island.mjs"))
FT = 0.3048
ST, WIDE, BLOCK = 60 * FT, 100 * FT, 200 * FT          # Commissioners' Plan, 1811

# ---------------------------------------------------------------- the cross streets
KEEP = [14, 16, 18, 19, 21, 23, 25, 27, 29, 30, 32, 34, 36, 38, 40, 42, 44, 46, 47, 49, 50, 52, 54, 55, 57, 59,
        61, 63, 65, 66, 68, 70, 72, 74, 76, 77, 79, 81, 82, 84, 86, 88, 90, 91, 93, 94, 96, 98, 100, 101, 103, 104, 106, 108, 110,
        112, 114, 115, 117, 119, 120, 122, 123, 125, 127, 129, 130, 132, 134, 135, 137, 139, 141, 143, 145, 147, 149, 151, 153, 155,
        157, 158, 160, 162, 163, 165, 167, 168, 170, 172, 174, 175, 177, 179, 181, 183, 185, 187, 189, 190]
WIDE_ST = {14, 23, 34, 42, 57, 72, 79, 86, 96, 106, 110, 116, 125, 135, 145, 155, 181}
w_of = lambda n: WIDE if n in WIDE_ST else ST
V = {59: 0.0}
_i = KEEP.index(59)
for a, b in zip(KEEP[_i:], KEEP[_i + 1:]): V[b] = V[a] + w_of(a) / 2 + BLOCK + w_of(b) / 2
for j in range(_i, 0, -1): V[KEEP[j - 1]] = V[KEEP[j]] - w_of(KEEP[j]) / 2 - BLOCK - w_of(KEEP[j - 1]) / 2

# ---------------------------------------------------------------- the avenues
AVE = {"Eleventh Ave": -1098, "Ninth Ave": -824, "Eighth Ave": -549, "Seventh Ave": -275, "Fifth Ave": 0,
       "Madison Ave": 155, "Park Ave": 311, "Third Ave": 533, "First Ave": 762, "York Ave": 880}
PARK_W, BWAY_N, BWAY_S = 140 * FT, 45.7, 24.4           # Park Ave 140 ft; Broadway 150 ft above 59th, 80 below

COAST = [(-1613,6876),(-1635,7200),(-1621,7275),(-1586,7337),(-1536,7362),(-1491,7411),(-1435,7429),(-1387,7420),(-1318,7285),(-1277,7255),(-1226,7243),(-1187,7255),(-1156,7304),(-1104,7317),(-1063,7437),(-1012,7465),(-882,7486),(-761,7452),(-710,7380),(-680,7224),(-663,7051),(-690,6880),(-700,6700),(-712,6500),(-745,6350),(-736,6220),(-727,5458),(-695,5289),(-640,4774),(-548,4583),(-52,3960),(143,3677),(292,3425),(409,3338),(635,3251),(756,3188),(877,3065),(1000,2784),(998,2684),(925,2503),(882,2349),(882,2227),(904,2079),(893,1935),(840,1760),(870,1600),(1061,1366),(1071,1251),(1015,791),(981,303),(920,-35),(860,-1000),(926,-1370),(1010,-1590),(1121,-1800),(1215,-1865),(1262,-1903),(1345,-2083),(1515,-2604),(1580,-2942),(1585,-3027),(1560,-3107),(1432,-3202),(1196,-3409),(1131,-3420),(837,-3690),(745,-3880),(640,-4060),(501,-4326),(414,-4406),(338,-4495),(253,-4522),(150,-4515),(47,-4474),(-60,-4420),(-165,-4340),(-225,-4191),(-305,-3988),(-400,-3780),(-480,-3560),(-530,-3380),(-600,-3130),(-690,-2860),(-800,-2520),(-900,-2230),(-937,-1989),(-1010,-1850),(-1110,-1660),(-1193,-1348),(-1205,-900),(-1200,-500),(-1200,0),(-1214,596),(-1245,2248),(-1238,2594),(-1259,3070),(-1215,3520),(-1300,3700),(-1290,3900),(-1233,4100),(-1240,4300),(-1280,4517),(-1338,4696),(-1369,5001),(-1452,5129),(-1527,5238),(-1607,5355),(-1564,5473),(-1510,5670),(-1519,5864),(-1509,6124),(-1524,6666)]
ESPLANADE = 24.0
SHORE_ROAD = 21.0      # West Street / Henry Hudson and the FDR: kerb to the bulkhead walk

coast = Polygon(COAST)
inner = coast.buffer(-ESPLANADE, join_style=2).buffer(0)

# ---------------------------------------------------------------- the parks: rings to the middle of the streets round them
def rect(u0, u1, v0, v1): return Polygon([(u0, v0), (u1, v0), (u1, v1), (u0, v1)])
RIVERSIDE = [(-1112, V[72]), (-1125, 1000), (-1160, 1180), (-1150, 1340), (-1105, 1480), (-1105, 1750), (-1115, 1900), (-1110, 2300), (-1135, 2560), (-1125, 2850), (-1125, V[125])]
FTWASH = [(-1160, V[155]), (-1165, 4580), (-1195, 4720), (-1215, 4860), (-1240, 5000), (-1300, 5180), (-1390, 5300), (-1400, 5500), (-1410, 5750), (-1410, V[190])]
EDGE = [(-690, V[155]), (-757, 4480), (-745, 4650), (-780, 4890), (-775, 5010), (-862, 5130), (-862, V[190])]
W_, E_ = -1900, 1900
PARKS = [
    ("Central Park", rect(AVE["Eighth Ave"], 0, 0, V[110]), "park", WIDE),
    ("Riverside Park", Polygon([(W_, V[72])] + RIVERSIDE + [(W_, V[125])]), "park", ST),
    ("Fort Washington Park", Polygon([(W_, V[158])] + [p for p in FTWASH if p[1] > V[158]] + [(W_, V[190])]), "park", ST),
    ("Highbridge Park", Polygon([(-300, V[155])] + EDGE + [(-300, V[190])]), "park", ST),
    ("Fort Tryon Park", Polygon([(W_, V[190]), (-1230, V[190]), (-1262, 6440), (-1262, 6560), (-1320, 6700), (W_, 6760)]), "park", ST),
    ("Inwood Hill Park", Polygon([(W_, 6760), (-1320, 6700), (-1275, 6850), (-1130, 7040), (-1085, 7220), (-1070, 7600), (W_, 7600)]), "park", ST),
    ("Morningside Park", rect(-735, -640, V[110], V[123]), "park", ST),
    ("St Nicholas Park", rect(-713, -628, V[129], V[141]), "park", ST),
    ("Jackie Robinson Park", rect(-640, -575, V[145], V[155]), "park", ST),
    ("Marcus Garvey Park", rect(0, 155, V[120], V[123]), "park", ST),
    ("Thomas Jefferson Park", rect(762, 1300, V[112], V[114]), "park", ST),
    ("Carl Schurz Park", rect(985, 1300, V[84], V[90]), "park", ST),
    ("Theodore Roosevelt Park", rect(-687, -549, V[77], V[81]), "park", ST),
    ("Bryant Park", rect(-137, 0, V[40], V[42]), "park", ST),
    ("Madison Square", rect(0, 155, V[23], V[25]), "square", ST),
    ("Union Square", rect(155, 311, V[14], V[16]), "square", ST),
    ("Gramercy Park", rect(420, 533, V[19], V[21]), "square", ST),
    ("Tompkins Square", rect(880, 1000, -2360, -2202), "park", ST),
    ("Washington Square", rect(-100, 110, -2519, -2360), "square", ST),
    ("Sara D. Roosevelt Park", Polygon([(637, -2672), (700, -2665), (722, -2915), (680, -2920)]), "park", 15),
    ("City Hall Park", Polygon([(170, -3750), (172, -3577), (330, -3577), (300, -3660)]), "square", 18),
    ("The Battery", Polygon([(-300, -4316), (70, -4300), (135, -4300), (185, -4385), (300, -4390), (430, -4700), (-300, -4700)]), "battery", 18),
    ("East River Park", Polygon([(1310, V[14]), (1410, -2560), (1475, -2830), (1475, -2985), (1440, -3060), (2000, -3060), (2000, V[14])]), "park", 24),
]
RESERVOIR = [(-470, V[86] + 40), (-440, V[86] + 25), (-120, V[86] + 25), (-85, V[86] + 60), (-80, V[93]), (-110, V[96] - 40), (-230, V[96] - 25), (-420, V[96] - 40), (-475, V[93] - 30)]
PONDS = [("Jacqueline Kennedy Onassis Reservoir", RESERVOIR),
         ("The Lake", [(-470, V[74]), (-430, V[72] + 30), (-330, V[72] + 45), (-250, V[72] + 60), (-240, V[76]), (-300, V[77]), (-370, V[76] + 20), (-440, V[77])]),
         ("Harlem Meer", [(-150, V[108]), (-90, V[106] + 20), (-35, V[106] + 30), (-30, V[110] - 35), (-120, V[110] - 32)]),
         ("The Pond", [(-140, 45), (-60, 35), (-35, 70), (-45, 120), (-90, 100)])]

# ---------------------------------------------------------------- the streets
L = []                                      # (name, width, arterial, points)
def road(name, w, pts, art=False): L.append((name, w, art, pts))
def ordinal(n): return f"{n}{'th' if n % 100 in (11, 12, 13) else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"

for n in KEEP:
    v = V[n]
    if n > 155:                             # Washington Heights: Riverside Drive to the Highbridge bluff
        road(f"West {ordinal(n)} St", w_of(n), [(W_, v), (-300, v)], n in WIDE_ST)
        continue
    # the west side's own 125th Street slants down to the river (Manhattan Valley)
    west = [(W_, v), (0, v)] if n != 125 else [(-1400, V[127] + 30), (-1125, V[125] + 70), (-824, v), (0, v)]
    if n == 127: west = [(-824, v), (0, v)]
    road("Central Park South" if n == 59 else f"West {ordinal(n)} St", w_of(n), west, n in WIDE_ST or n == 59)
    road(f"East {ordinal(n)} St", w_of(n), [(0, v), (E_, v)], n in WIDE_ST)

A = AVE
road("Eleventh Ave", WIDE, [(A["Eleventh Ave"], V[18]), (A["Eleventh Ave"], V[59])], True)
road("West End Ave", WIDE, [(A["Eleventh Ave"], V[59]), (A["Eleventh Ave"] - 5, V[72])], True)
road("Ninth Ave", WIDE, [(-690, -2150), (A["Ninth Ave"], V[14]), (A["Ninth Ave"], V[59])], True)
road("Columbus Ave", WIDE, [(A["Ninth Ave"], V[59]), (A["Ninth Ave"], V[110])], True)
road("Amsterdam Ave", WIDE, [(A["Ninth Ave"], V[110]), (A["Ninth Ave"], V[145]), (-862, V[155]), (-862, 6234)], True)
road("Eighth Ave", WIDE, [(-584, -2271), (-549, V[14]), (-549, V[59])], True)
road("Central Park West", WIDE, [(-549, V[59]), (-549, V[110])], True)
road("Frederick Douglass Blvd", WIDE, [(-549, V[110]), (-549, V[155])], True)
road("Seventh Ave", WIDE, [(-275, V[14]), (-275, V[59])], True)
road("Adam Clayton Powell Blvd", 45.7, [(-275, V[110]), (-275, V[155])], True)
road("Fifth Ave", WIDE, [(0, -2360), (0, V[59]), (0, 3950)], True)
road("Lenox Ave", 45.7, [(-137, V[110]), (-137, V[155])], True)
road("Madison Ave", 80 * FT, [(155, V[23]), (155, 3700)], True)
road("Park Ave", PARK_W, [(311, V[14]), (311, 3500)], True)
road("Third Ave", WIDE, [(458, -2519), (533, V[14] - 160), (533, V[14]), (533, 3400)], True)
road("First Ave", WIDE, [(768, -2650), (762, V[14]), (762, 3300)], True)
road("York Ave", WIDE, [(880, V[59]), (880, V[91])], True)
road("East End Ave", 80 * FT, [(985, V[79]), (985, V[90])])
road("Pleasant Ave", ST, [(870, V[114]), (870, V[125])])
road("Avenue A", 80 * FT, [(880, -2640), (880, V[14])], True)
road("Avenue B", ST, [(1000, -2640), (1000, V[14])])
road("Avenue C", 80 * FT, [(1115, -2630), (1115, V[19])], True)
road("Avenue D", 80 * FT, [(1235, -2600), (1235, V[14])])
road("Vanderbilt Ave", ST, [(233, V[42]), (233, V[47])])
road("Rockefeller Plaza", ST, [(-137, V[47]), (-137, V[52])])
road("Avenue of the Americas", WIDE, [(-137, V[23]), (-137, V[47])], True)
road("Avenue of the Americas", WIDE, [(-137, V[52]), (-137, V[59])], True)
road("Irving Pl", ST, [(420, V[14]), (420, V[23])])
road("Lexington Ave", 75 * FT, [(420, V[59]), (420, V[125])], True)
road("Broadway", BWAY_S, [(80, V[25] - 50 - 240), (136, V[14]), (155, V[14] - 40)], True)
# BROADWAY: the old Bloomingdale Road, cutting every avenue on its way north-west
road("Broadway", BWAY_S, [(155, V[16]), (0, V[23]), (-137, V[34]), (-275, V[44]), (-549, V[59])], True)
road("Broadway", BWAY_N, [(-549, V[59]), (-824, V[70]), (-950, V[79]), (-950, 2060), (-1005, 2266), (-1005, 5037), (-1103, 5267), (-1145, 5459), (-1150, 5606), (-1220, 6205), (-1262, 6443), (-1262, 6560), (-1230, 6675), (-941, 7093), (-850, 7290), (-830, 7600)], True)
road("Riverside Dr", ST, RIVERSIDE + [(-1125, V[125] + 70), (-1170, 3300), (-1150, 3500), (-1155, V[155]), *FTWASH[1:]])
road("Claremont Ave", ST, [(-1065, V[119]), (-1065, V[125])])
road("Morningside Dr", ST, [(-735, V[110]), (-735, V[123])])
road("Morningside Ave", ST, [(-640, V[110]), (-640, V[125])])
road("Convent Ave", ST, [(-713, V[125]), (-713, V[145]), (-765, V[155])])
road("St Nicholas Ave", WIDE, [(-275, 2470), (-549, 2900), (-628, 3060), (-628, 3800), (-700, 3966), (-712, 4089), (-862, 4689), (-960, 4880), (-1005, 5060)], True)
road("Edgecombe Ave", ST, [(-640, V[145]), (-640, V[155]), *EDGE[1:5]])
road("Bradhurst Ave", ST, [(-575, V[145]), (-575, V[155])])
road("Audubon Ave", ST, [(-935, V[165]), (-935, V[190])])
road("St Nicholas Ave", WIDE, [(-1005, 5060), (-1010, V[190])], True)
road("Fort Washington Ave", ST, [(-1080, V[158]), (-1140, 4994), (-1180, 5163), (-1272, 5668), (-1310, V[190])])
# Inwood
road("Dyckman St", WIDE, [(-600, 6250), (-862, 6403), (-1262, 6640), (-1500, 6760)], True)
road("West 193rd St", ST, [(-862, 6120), (-1235, 6120)])
road("Wadsworth Ave", ST, [(-1060, V[190]), (-1040, 6480)])
road("Thayer St", ST, [(-862, 6560), (-1160, 6390)])
road("Hillside Ave", ST, [(-1230, 6210), (-1057, 6240), (-862, 6234)])
road("Nagle Ave", ST, [(-1230, 6210), (-1036, 6483), (-862, 6745)])
road("Tenth Ave", WIDE, [(-862, 6234), (-862, 7164), (-850, 7290)], True)
road("Sherman Ave", ST, [(-1262, 6400), (-1130, 6590), (-862, 6985)])
road("Seaman Ave", ST, [(-1320, 6700), (-1275, 6850), (-1130, 7040), (-1085, 7220), (-1070, 7500)])
road("Academy St", ST, [(-862, 6540), (-948, 6612), (-1253, 6833)])
road("West 204th St", ST, [(-500, 6671), (-862, 6671), (-1190, 6920)])
road("West 207th St", WIDE, [(-500, 6815), (-873, 6815), (-1140, 7020)], True)
road("West 211th St", ST, [(-500, 6950), (-862, 6985)])
road("West 215th St", ST, [(-500, 7130), (-900, 7164), (-1100, 7180)])
road("West 218th St", ST, [(-500, 7300), (-1080, 7300)])
road("Ninth Ave", ST, [(-770, 6671), (-770, 7300)])

# East Village: 200 ft blocks between numbered streets that kept real spacing
EV = [(12, -2122), (10, -2202), (8, -2281), (6, -2360), (4, -2440), (2, -2519)]
for n, v in EV:
    road("St Marks Pl" if n == 8 else f"East {ordinal(n)} St", ST, [(110 if n in (6, 4) else 0, v), (E_, v)])
road("West 12th St", ST, [(0, -2122), (-250, -2122)])
road("West 10th St", ST, [(0, -2202), (-194, -2202), (-250, -2230)])
road("West 8th St", ST, [(0, -2281), (-194, -2281)])
road("Washington Square North", ST, [(-194, -2360), (110, -2360)])
road("Washington Square South", ST, [(-194, -2519), (110, -2519)])
road("University Pl", ST, [(110, -2519), (110, -2281), (136, V[14])])
road("MacDougal St", ST, [(-100, -2360), (-100, -2519), (-90, -2600), (-85, -2700)])
road("West 4th St", ST, [(-100, -2440), (-194, -2440), (-346, -2389), (-501, -2230), (-549, -2160)])
road("Broadway", BWAY_S, [(155, V[14] - 40), (270, -2227), (252, -2700), (170, -3750), (134, -4205), (135, -4300)], True)
road("Lafayette St", 24.4, [(394, -2281), (358, -2360), (341, -2530), (340, -2810), (352, -2895), (315, -3290), (300, -3414), (330, -3480), (340, -3577)], True)
road("Fourth Ave", WIDE, [(394, -2281), (311, V[14])], True)
road("Bowery", WIDE, [(458, -2519), (520, -2679), (593, -2954), (620, -3057), (641, -3222), (643, -3385)], True)

# Greenwich Village, on its own survey: square to the Hudson, not to the grid
road("Avenue of the Americas", WIDE, [(-194, V[14]), (-194, -2500), (-158, -2735), (-70, -3101), (55, -3290)], True)
road("Seventh Ave South", WIDE, [(-275, V[14]), (-310, -2183), (-305, -2682)], True)
road("Varick St", 24.4, [(-305, -2682), (-165, -3010), (-20, -3320), (0, -3401)], True)
road("Hudson St", 24.4, [(-584, -2271), (-553, -2382), (-236, -3092), (-76, -3462), (-20, -3575)], True)
road("Greenwich St", 20, [(-690, -2150), (-620, -2300), (-458, -2793), (-175, -3449), (-80, -3728), (-40, -3790)], True)
road("Washington St", ST, [(-800, -2150), (-700, -2400), (-555, -2800), (-400, -3130), (-300, -3365), (-190, -3640), (-130, -3790)])
road("Greenwich Ave", ST, [(-194, -2314), (-226, -2278), (-549, -2063)])
road("Bleecker St", ST, [(499, -2605), (353, -2620), (-181, -2600), (-443, -2410), (-584, -2271)])
road("Christopher St", ST, [(-194, -2275), (-475, -2489), (-642, -2635), (-1000, -2920)])
road("Perry St", ST, [(-328, -2210), (-553, -2382), (-700, -2507), (-1000, -2760)])
road("Bank St", ST, [(-406, -2158), (-567, -2281), (-738, -2424), (-1000, -2640)])
road("Horatio St", ST, [(-549, -2100), (-690, -2185), (-1000, -2370)])
road("Barrow St", ST, [(-265, -2404), (-422, -2577), (-632, -2715), (-900, -2850)])
road("Leroy St", ST, [(-181, -2540), (-351, -2670), (-593, -2793), (-900, -2930)])
road("Houston St", 125 * FT, [(-900, -2955), (-566, -2850), (-305, -2745), (-154, -2700), (248, -2705), (520, -2675), (763, -2654), (1235, -2592), (1420, -2562), (1800, -2500)], True)

# SoHo, Tribeca, Chinatown
road("Prince St", 15.2, [(555, -2800), (240, -2801), (-135, -2795)])
road("Spring St", 15.2, [(581, -2892), (233, -2894), (-117, -2884), (-480, -3002), (-900, -3130)])
road("Broome St", 15.2, [(1420, -2905), (1154, -2944), (625, -3000)])
road("Broome St", 15.2, [(594, -2982), (226, -2985), (-90, -2972), (-200, -3005)])
road("Grand St", ST, [(-90, -3070), (373, -3070), (620, -3057), (963, -3018), (1494, -2945), (1700, -2910)], True)
road("Canal St", WIDE, [(-900, -3180), (-480, -3088), (-245, -3085), (100, -3155), (418, -3215), (640, -3212), (985, -3171)], True)
road("Vestry St", 15.2, [(-150, -3165), (-900, -3270)])
road("White St", 15.2, [(-15, -3269), (490, -3296)])
road("Franklin St", 15.2, [(300, -3345), (-20, -3345), (-210, -3380), (-700, -3480)])
road("Worth St", ST, [(-110, -3408), (300, -3414), (643, -3432)])
road("Duane St", 15.2, [(340, -3497), (-90, -3490), (-800, -3530)])
road("Chambers St", WIDE, [(620, -3580), (340, -3577), (172, -3577), (-800, -3605)], True)
road("West Broadway", 20, [(-20, -3750), (-15, -3575), (0, -3401), (0, -3150), (24, -2705)])
road("Greene St", 15.2, [(115, -3155), (140, -2700)])
road("Church St", 20, [(70, -4169), (62, -3750), (85, -3155)], True)
road("Mercer St", ST, [(110, -2519), (125, -2700)])
road("Mott St", 15.2, [(600, -3432), (520, -3320), (500, -3070), (400, -2618)])
road("Baxter St", 15.2, [(425, -3210), (440, -3425)])

# the Lower East Side
road("Delancey St", 45.7, [(588, -2933), (1027, -2880), (1482, -2822), (1700, -2795)], True)
road("Stanton St", 15.2, [(541, -2765), (775, -2755), (1130, -2712), (1255, -2695), (1500, -2660)])
road("Allen St", 42, [(859, -3233), (790, -2741), (768, -2650)], True)
road("Chrystie St", 15.2, [(700, -3205), (637, -2672)])
road("Forsyth St", 15.2, [(700, -2665), (722, -2915), (765, -3205)])
road("Essex St", 24.4, [(963, -3175), (880, -2640)], True)
road("Clinton St", 15.2, [(1000, -2620), (1065, -3090), (1206, -3335), (1260, -3420)])
road("Pitt St", 15.2, [(1172, -3012), (1150, -2870), (1115, -2610)])
road("Columbia St", 15.2, [(1300, -2985), (1275, -2857), (1235, -2592)])
road("Lewis St", 15.2, [(1400, -2970), (1375, -2840), (1330, -2580)])
road("East Broadway", ST, [(643, -3385), (700, -3385), (803, -3320), (985, -3171), (1160, -3040), (1217, -2985)], True)
road("Madison St", ST, [(482, -3640), (753, -3480), (1080, -3222), (1406, -2965)])
road("Cherry St", 15.2, [(640, -3700), (826, -3575), (1057, -3370), (1233, -3215), (1480, -3040)])
road("Catherine St", 15.2, [(643, -3385), (763, -3479), (860, -3620)])
road("Pike St", 30, [(859, -3233), (945, -3345), (1040, -3480)])
road("Rutgers St", 15.2, [(963, -3175), (1057, -3345), (1140, -3440)])
road("Jackson St", 15.2, [(1320, -2972), (1500, -3190)])
road("Montgomery St", 15.2, [(1160, -3040), (1320, -3270)])

# the Financial District: the Dutch lanes
road("Park Row", 20, [(170, -3750), (300, -3660), (390, -3648), (482, -3560), (643, -3432)], True)
road("Centre St", 20, [(340, -3577), (330, -3620), (300, -3660)])
road("St James Pl", 15.2, [(608, -3630), (643, -3432)])
road("Murray St", 13.7, [(171, -3665), (-90, -3668), (-800, -3700)])
road("Vesey St", 13.7, [(170, -3750), (-20, -3757), (-800, -3790)])
road("Fulton St", 15.2, [(800, -4005), (651, -3935), (528, -3880), (417, -3839), (165, -3838)], True)
road("John St", 12.2, [(161, -3905), (436, -3945), (620, -4010), (740, -4060)])
road("Liberty St", 13.7, [(152, -3990), (-112, -3965), (-700, -3920)])
road("Maiden Ln", 13.7, [(152, -3990), (387, -4030), (580, -4088), (700, -4130)])
road("Wall St", 14.6, [(143, -4073), (365, -4098), (509, -4133), (640, -4165)], True)
road("Rector St", 12.2, [(143, -4073), (70, -4080), (-600, -4040)])
road("Beaver St", 12.2, [(134, -4205), (259, -4205), (345, -4170), (460, -4215), (580, -4250)])
road("Cortlandt St", 13.7, [(152, -3890), (-600, -3868)])
road("Cedar St", 12.2, [(147, -4028), (580, -4088)])
road("Exchange Pl", 12.2, [(138, -4140), (360, -4135), (470, -4168)])
road("Beekman St", 12.2, [(300, -3700), (470, -3800), (560, -3850), (680, -3880)])
road("Front St", 13.7, [(520, -4340), (610, -4130), (700, -3930)])
road("Pearl St", ST, [(390, -3480), (482, -3500), (600, -3590)])
road("Morris St", 12.2, [(134, -4180), (-600, -4180)])
road("Stone St", 12.2, [(135, -4300), (280, -4285), (420, -4300), (560, -4340)])
road("Nassau St", 12.2, [(235, -4080), (240, -3990), (262, -3838), (300, -3660)])
road("Broad St", 20, [(235, -4080), (245, -4200), (290, -4290), (330, -4400), (360, -4520)], True)
road("William St", 12.2, [(355, -4175), (345, -4095), (355, -3935), (365, -3838), (405, -3645)])
road("Pearl St", 13.7, [(300, -4400), (400, -4290), (455, -4120), (470, -3950), (528, -3880), (560, -3750), (545, -3600)])
road("Gold St", 13.7, [(455, -3855), (470, -3700), (482, -3640)])
road("Frankfort St", 15.2, [(395, -3745), (560, -3750), (800, -3800)])
road("Water St", 18.3, [(420, -4420), (500, -4280), (560, -4120), (650, -3935), (690, -3780), (826, -3575)], True)
road("West Thames St", 18.3, [(-20, -3790), (-20, -4060), (15, -4180), (70, -4300)])
road("Whitehall St", 15.2, [(135, -4300), (185, -4385), (300, -4390)])
road("South End Ave", ST, [(-230, -3500), (-190, -3790), (-120, -4060), (-60, -4310)], True)
road("Battery Pl", ST, [(-300, -4316), (70, -4300), (135, -4300)])

# ---------------------------------------------------------------- noding, faces, blocks
def main():
    parks = [(n, p.intersection(inner), k, w) for n, p, k, w in PARKS]
    parks = [(n, max(getattr(p, "geoms", [p]), key=lambda q: q.area), k, w) for n, p, k, w in parks]
    green = unary_union([p.buffer(-0.5) for _, p, _, _ in parks])
    segs = []                                                         # (LineString, width, name)
    for name, w, art, pts in L:
        g = LineString(pts).intersection(inner).difference(green)
        for q in getattr(g, "geoms", [g]):
            if q.geom_type == "LineString" and q.length > 1: segs.append((q, w, name, art))
    for n, p, k, w in parks:
        segs.append((LineString(p.exterior.coords), w, None, False))
    shore = LineString(inner.exterior.coords)
    segs.append((shore, 2 * SHORE_ROAD, "shore", False))
    net = unary_union([s[0] for s in segs])
    faces = [f for f in polygonize(net) if f.representative_point().within(inner)]
    return parks, segs, faces

if __name__ == "__main__":
    from bake import bake
    bake(OUT)
