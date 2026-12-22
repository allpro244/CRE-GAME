"""The neighbourhoods of the drawing, as a rule on (u, v): the district a block
belongs to, and the district a REAL tax lot falls in once stock.py has carried it
through the same reduction. One rule for both, so a Harlem block draws its
buildings from Harlem's records. First match wins.

id: (name, flavour, test). The flavour is the engine's word for what ground is
for (citygen.mjs FLAVOR); heights, ages, lot widths and uses come from stock.py.
"""
from draw import V
HOODS = {
    # The two business districts
    "fidi":       ("Financial District", "core", lambda u, v: v < -3577 and u < 430 + (v + 3577) * -0.25 or v < -3745),
    "civic":      ("Civic Center", "core", lambda u, v: v < -3414 and 85 < u < 643 and u < 643 + (v + 3414) * 0.9),
    "twobridges": ("Two Bridges", "resi", lambda u, v: v < -3170 and u > 985 or v < -3385 and u > 430),
    "tribeca":    ("Tribeca", "old", lambda u, v: v < -3085 and u < 85),
    "chinatown":  ("Chinatown", "old", lambda u, v: v < -3060 and 85 <= u < 985),
    "les":        ("Lower East Side", "resi", lambda u, v: v < -2590 and u > 600 + (v + 2950) * 0.33),
    "hudsonsq":   ("Hudson Square", "old", lambda u, v: v < -2720 and u < -158),
    "soho":       ("SoHo", "old", lambda u, v: v < -2690),
    "westvillage": ("West Village", "old", lambda u, v: v < V[14] and u < -194),
    "village":    ("Greenwich Village", "old", lambda u, v: v < V[14] and u < 394),
    "eastvillage": ("East Village", "resi", lambda u, v: v < V[14]),
    "chelsea":    ("Chelsea", "old", lambda u, v: v < V[34] and u < -137),
    "flatiron":   ("Flatiron", "core", lambda u, v: v < V[34] and u < 311),
    "gramercy":   ("Gramercy", "resi", lambda u, v: v < V[34]),
    "hellskitchen": ("Hell's Kitchen", "old", lambda u, v: v < V[59] and u < -549),
    "timessq":    ("Times Square", "core", lambda u, v: v < V[59] and u < -137),
    "midtown":    ("Midtown", "core", lambda u, v: v < V[59] and u < 533),
    "turtlebay":  ("Turtle Bay", "modern", lambda u, v: v < V[59]),
    "uws":        ("Upper West Side", "resi", lambda u, v: v < V[110] and u < 0),
    "lenoxhill":  ("Upper East Side", "resi", lambda u, v: v < V[96] and u < 420),
    "yorkville":  ("Yorkville", "resi", lambda u, v: v < V[96]),
    "eastharlem": ("East Harlem", "resi", lambda u, v: v < 3500 and u > 0),
    "morningside": ("Morningside Heights", "resi", lambda u, v: v < V[125] and u < -640),
    "hamilton":   ("Hamilton Heights", "resi", lambda u, v: v < V[155] and u < -628),
    "harlem":     ("Harlem", "resi", lambda u, v: v < V[155]),
    "washheights": ("Washington Heights", "resi", lambda u, v: v < V[190] + 5),
    "inwood":     ("Inwood", "resi", lambda u, v: True),
}
def hood_of(u, v):
    for k, (_, _, t) in HOODS.items():
        if t(u, v): return k
