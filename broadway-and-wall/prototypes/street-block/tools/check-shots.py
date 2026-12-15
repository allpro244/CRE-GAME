# Check each camera in shots.json stands in the street, not inside a building.
import json, math, sys
d = json.load(open("assets/block.json")); s = json.load(open("shots.json"))
rings = [b["ring"] for part in [d["block"]] + d["context"] for b in part["buildings"] if b["height"] > 0.5]
def inside(p, r):
    c = False
    for i in range(len(r)):
        (x1, y1), (x2, y2) = r[i], r[i - 1]
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1 + 1e-12) + x1: c = not c
    return c
def dist(p, r):
    best = 1e9
    for i in range(len(r)):
        (ax, ay), (bx, by) = r[i], r[i - 1]; dx, dy = bx - ax, by - ay
        t = max(0, min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / (dx * dx + dy * dy or 1)))
        best = min(best, math.hypot(ax + t * dx - p[0], ay + t * dy - p[1]))
    return best
bad = 0
for sh in s["shots"]:
    p = sh["pos"][:2]
    ins = any(inside(p, r) for r in rings); near = min(dist(p, r) for r in rings)
    print(f'{sh["name"]:24s} inside={ins} nearest wall {near:.1f} m'); bad += sh["pos"][2] < 40 and (ins or near < 1.0)
sys.exit(1 if bad else 0)
