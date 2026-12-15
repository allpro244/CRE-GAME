# Shared settings for the whole-city test, read by BOTH engines so they are measured
# on the same thing: quality tiers (detail distances) and the benchmark's flight route.
# Coordinates as in city.json/Blender: metres, x east, y north, z up.
#   python3 tools/make-view.py   -> city_view.json
import json, math, os
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
C = json.load(open(os.path.join(ROOT, "assets", "city.json")))
tall = max(C["buildings"], key=lambda b: b["height"])
tx = sum(p[0] for p in tall["ring"]) / len(tall["ring"]); ty = sum(p[1] for p in tall["ring"]) / len(tall["ring"])
# a street to walk: the longest marked centre line within 250 m of the tallest building
def length(l): return sum(math.dist(l[i], l[i + 1]) for i in range(len(l) - 1))
cands = [l for l in C["ground"]["centerline1"] if math.dist(l[0], (tx, ty)) < 250]
street = max(cands, key=length)
def along(l, s):
    for i in range(len(l) - 1):
        d = math.dist(l[i], l[i + 1])
        if s <= d:
            f = s / d
            return [l[i][0] + (l[i + 1][0] - l[i][0]) * f, l[i][1] + (l[i + 1][1] - l[i][1]) * f]
        s -= d
    return list(l[-1])
L = min(length(street), 220)
# walk 3 m off the centre line (a lane, not the paint), at eye height
s0, s1 = along(street, 5), along(street, L - 5)
dx, dy = s1[0] - s0[0], s1[1] - s0[1]; n = math.hypot(dx, dy); nx, ny = -dy / n * 3, dx / n * 3
p0 = [s0[0] + nx, s0[1] + ny, 1.8]; p1 = [s1[0] + nx, s1[1] + ny, 1.8]
E = C["source"]["extent"]; cx, cy = (E[0] + E[2]) / 2, (E[1] + E[3]) / 2
route = [   # t: fraction of the run; pos, look
    {"t": 0.00, "pos": [cx - 1000, cy - 1300, 1000], "look": [cx, cy, 0]},                        # the whole city
    {"t": 0.18, "pos": [cx + 900, cy - 1000, 700], "look": [cx, cy - 100, 0]},                    # swing round it
    {"t": 0.36, "pos": [tx + 260, ty - 260, 180], "look": [tx, ty, 30]},                          # dive on downtown
    {"t": 0.50, "pos": [p0[0] - dx / n * 40, p0[1] - dy / n * 40, 30], "look": [p0[0], p0[1], 8]},  # over the roofs
    {"t": 0.58, "pos": p0, "look": [p0[0] + dx / n * 20, p0[1] + dy / n * 20, 1.8]},              # down to the street
    {"t": 0.82, "pos": p1, "look": [p1[0] + dx / n * 20, p1[1] + dy / n * 20, 1.8]},              # walk it
    {"t": 1.00, "pos": [p1[0] - 150, p1[1] - 150, 350], "look": [p1[0], p1[1], 0]},              # back up
]
view = {
    "sun": {"azimuth_deg": 205, "elevation_deg": 34},
    # distances in metres; index = quality tier low / medium / high
    "tiers": {"name": ["low", "medium", "high"],
              "hi_end": [140, 220, 360],      # detailed buildings out to here, the cheap version beyond
              "prop_end": [80, 150, 260],     # trees, lamps, AC units
              "label_far": 250},              # district labels show beyond this camera height
    "camera": {"min_dist": 4, "max_dist": 2600, "eye": 1.8},
    "route": route,
    "bench_seconds": 40,
    "downtown": [tx, ty],
}
json.dump(view, open(os.path.join(ROOT, "city_view.json"), "w"), indent=1)
print("route street length", round(L), "m; tallest", tall["height"], "m at", round(tx), round(ty))
