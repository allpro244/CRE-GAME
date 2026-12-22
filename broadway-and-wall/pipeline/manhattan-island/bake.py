"""From the drawing (draw.py) to blocks: node the streets, take the faces, give
every edge its street's half width, cut concave faces into convex pieces (a cut
is a party line inside one block, not a street), and write the data module."""
import json, math
from shapely.geometry import LineString, Polygon, Point
from shapely.strtree import STRtree
import draw
from hoods import HOODS, hood_of

TH = math.radians(29)
CO, SI = math.cos(TH), math.sin(TH)
def xy(p):                                     # grid frame -> east/north metres, stored in decimetres
    u, v = p
    return [round((u * CO + v * SI) * 10), round((-u * SI + v * CO) * 10)]
flat = lambda pts: [c for p in pts for c in xy(p)]

def cross(a, b, c): return (b[0]-a[0])*(c[1]-b[1]) - (b[1]-a[1])*(c[0]-b[0])
def height(a, b, c):
    L = math.dist(a, c) or 1
    return abs((b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0])) / L
def area(r): return sum(r[i][0]*r[(i+1) % len(r)][1] - r[(i+1) % len(r)][0]*r[i][1] for i in range(len(r))) / 2

def convex(ring, w, flat_m=3.0):
    """[(ring, widths)] : ring ccw, widths[i] the street half width of edge i (0 = party line)."""
    R = [[tuple(p), h] for p, h in zip(ring, w)]
    while len(R) > 3:
        best, bh = -1, 1e9
        n = len(R)
        for i in range(n):
            a, b, c = R[i-1][0], R[i][0], R[(i+1) % n][0]
            h = height(a, b, c)
            lim = flat_m if cross(a, b, c) < -1e-9 else 0.4
            if abs(R[i-1][1] - R[i][1]) > 0.01 and h > 0.05: continue
            if h < lim and h < bh: best, bh = i, h
        if best < 0: break
        a, b, c = R[best-1], R[best], R[(best+1) % n]
        if math.dist(b[0], c[0]) > math.dist(a[0], b[0]): a[1] = b[1]
        del R[best]
    out = []
    def rec(R, d):
        n = len(R)
        if n < 3 or abs(area([p for p, _ in R])) < 60: return
        worst, wa = -1, 0
        for i in range(n):
            a, b, c = R[i-1][0], R[i][0], R[(i+1) % n][0]
            x = cross(a, b, c)
            if x < -1e-6:
                ang = abs(math.atan2(-x, (b[0]-a[0])*(c[0]-b[0]) + (b[1]-a[1])*(c[1]-b[1])))
                if ang > wa: worst, wa = i, ang
        if worst < 0 or d > 12:
            if worst < 0: out.append(R)
            return
        # cut square to the longer of the corner's two streets: a lot line a surveyor would run
        a, b, c = R[worst-1][0], R[worst][0], R[(worst+1) % n][0]
        cand = []
        for (p, q) in ((a, b), (c, b)):
            L = math.dist(p, q); e = ((q[0]-p[0])/L, (q[1]-p[1])/L)
            cand.append((L, e))
        L1, L2 = cand[0][0], cand[1][0]
        bis = (cand[0][1][0]+cand[1][1][0], cand[0][1][1]+cand[1][1][1])
        dirs = [cand[0][1] if L1 >= L2 else cand[1][1], cand[1][1] if L1 >= L2 else cand[0][1], bis]
        for dv in dirs:
            l = math.hypot(*dv)
            if l < 1e-6: continue
            dv = (dv[0]/l, dv[1]/l)
            bt, be, q = 1e18, -1, None
            for e in range(n):
                if e == worst or (e+1) % n == worst: continue
                p0, p1 = R[e][0], R[(e+1) % n][0]
                ex, ey = p1[0]-p0[0], p1[1]-p0[1]
                den = dv[0]*ey - dv[1]*ex
                if abs(den) < 1e-9: continue
                t = ((p0[0]-b[0])*ey - (p0[1]-b[1])*ex) / den
                s = ((p0[0]-b[0])*dv[1] - (p0[1]-b[1])*dv[0]) / den
                if t > 1e-6 and -1e-9 <= s <= 1+1e-9 and t < bt: bt, be, q = t, e, (p0[0]+ex*s, p0[1]+ey*s)
            if be < 0: continue
            A, k = [], worst
            while True:
                A.append(list(R[k]))
                if k == be: break
                k = (k+1) % n
            A.append([q, 0.0])
            B, k = [[q, R[be][1]]], (be+1) % n
            while True:
                B.append(list(R[k]))
                if k == worst: break
                k = (k+1) % n
            B[-1][1] = 0.0
            rec(A, d+1); rec(B, d+1)
            return
    rec(R, 0)
    return [([p for p, _ in r], [h for _, h in r]) for r in out]

def inset(ring, w):
    """Half-plane clip of a convex ccw ring, each edge moved in by its half width; None when nothing is left."""
    r = list(ring)
    n = len(ring)
    for i in range(n):
        a, b = ring[i], ring[(i+1) % n]
        L = math.dist(a, b)
        if L < 1e-6 or w[i] <= 0: continue
        nx, ny = -(b[1]-a[1])/L, (b[0]-a[0])/L
        d = nx*a[0] + ny*a[1] + w[i]
        o = []
        for k in range(len(r)):
            p, q = r[k], r[(k+1) % len(r)]
            sp, sq = nx*p[0]+ny*p[1]-d, nx*q[0]+ny*q[1]-d
            if sp >= 0: o.append(p)
            if (sp >= 0) != (sq >= 0): t = sp/(sp-sq); o.append((p[0]+(q[0]-p[0])*t, p[1]+(q[1]-p[1])*t))
        r = o
        if len(r) < 3: return None
    c = []
    for p in r:
        if not c or math.dist(p, c[-1]) > 0.25: c.append(p)
    while len(c) > 1 and math.dist(c[0], c[-1]) <= 0.25: c.pop()
    return c if len(c) >= 3 else None

def reach(segs, inner):
    """A street that stops short of the next one is carried on to it (up to 60 m)."""
    from shapely.geometry import MultiLineString
    out = []
    geoms = [s[0] for s in segs]
    tree = STRtree(geoms)
    for i, (g, w, name, art) in enumerate(segs):
        c = list(g.coords)
        if name and name != "shore":
            for end in (0, -1):
                p, q = c[end], c[1 if end == 0 else -2]
                if any(j != i and geoms[j].distance(Point(p)) < 0.3 for j in tree.query(Point(p).buffer(0.5))): continue
                L = math.dist(p, q); d = ((p[0]-q[0])/L, (p[1]-q[1])/L)
                ray = LineString([p, (p[0]+d[0]*60, p[1]+d[1]*60)])
                best = None
                for j in tree.query(ray):
                    if j == i: continue
                    x = ray.intersection(geoms[j])
                    if x.is_empty: continue
                    for z in getattr(x, "geoms", [x]):
                        zc = z.coords[0]; t = math.dist(p, zc)
                        if t > 0.01 and (best is None or t < best): best = t
                if best is not None:
                    e = (p[0]+d[0]*(best+0.05), p[1]+d[1]*(best+0.05))
                    if end == 0: c.insert(0, e)
                    else: c.append(e)
        out.append((LineString(c), w, name, art))
    return out

def bake(out):
    parks, segs, _ = draw.main()
    segs = reach(segs, draw.inner)
    from shapely.ops import polygonize, unary_union
    net = unary_union([s[0] for s in segs])
    faces = [f for f in polygonize(net) if f.representative_point().within(draw.inner)]
    geoms = [s[0] for s in segs]; tree = STRtree(geoms)
    def half(p, q):
        mid = Point((p[0]+q[0])/2, (p[1]+q[1])/2)
        best = 0.6; w = None
        for j in tree.query(mid.buffer(1.0)):
            d = geoms[j].distance(mid)
            if d < best - 1e-6 or (d < best + 1e-6 and w is not None and segs[j][1] > w): best, w = min(d, best), segs[j][1]
        return (w or draw.ST) / 2
    blocks, cells, P = [], [], []
    for name, pg, kind, w in parks:
        ring = Polygon(pg.exterior.coords)
        cells.append(flat(list(pg.exterior.coords)[:-1]))
        r = list(ring.exterior.coords)[:-1]
        if area(r) < 0: r.reverse()
        # the green: the reservation less the half of each street round it, and all the way to the walk at the shore
        g = pg
        for i in range(len(r)):
            a, b = r[i], r[(i+1) % len(r)]
            mid = Point((a[0]+b[0])/2, (a[1]+b[1])/2)
            if draw.inner.exterior.distance(mid) < 1.5: continue
            g = g.difference(LineString([a, b]).buffer(half(a, b), cap_style=2))
        g = max(getattr(g, "geoms", [g]), key=lambda q: q.area).simplify(0.5)
        P.append({"n": name, "k": kind, "o": flat(list(g.exterior.coords)[:-1])})
    greens = unary_union([p[1] for p in parks])
    n_g = 0
    for f in faces:
        rp = f.representative_point()
        if greens.contains(rp): continue
        r = list(f.exterior.coords)[:-1]
        if area(r) < 0: r.reverse()
        w = [half(r[i], r[(i+1) % len(r)]) for i in range(len(r))]
        pcs = convex(r, w)
        for ring, ws in pcs:
            k = inset(ring, ws)
            c = Polygon(ring).centroid
            b = {"d": hood_of(c.x, c.y), "c": flat(ring)}
            if k and area(k) >= 150: b["o"] = flat(k)
            else: n_g += 1
            if len(pcs) > 1 and any(h == 0 for h in ws):
                # half a block has one row when its long side is the party line
                L = max(math.dist(ring[i], ring[(i+1) % len(ring)]) for i in range(len(ring)))
                if any(h == 0 and math.dist(ring[i], ring[(i+1) % len(ring)]) > 0.6*L for i, h in enumerate(ws)): b["h"] = 1
            blocks.append(b)
    streets = [{"n": n, "w": round(w, 1), "a": 1 if art else 0, "p": flat(g.coords)} for g, w, n, art in segs if n and n != "shore"]
    st = json.load(open(draw.os.path.join(draw.HERE, "stations.json")))
    data = {"unit": 0.1, "coast": flat(draw.COAST), "esplanade": draw.ESPLANADE, "blocks": blocks, "parks": P, "parkCells": cells,
            "ponds": [{"n": n, "o": flat(r)} for n, r in draw.PONDS], "streets": streets,
            "districts": {k: [n, f] for k, (n, f, _) in HOODS.items()},
            "stations": [{"n": s["n"], "l": s["l"], "w": s["w"], "p": xy(s["p"])} for s in st]}
    with open(out, "w") as fh:
        fh.write("// Written by pipeline/manhattan-island/draw.py (the drawing). Do not edit by hand.\nexport default JSON.parse(" + json.dumps(json.dumps(data, separators=(",", ":"))) + ");\n")
    import collections
    print("blocks", len(blocks), "paved", n_g, "bytes", draw.os.path.getsize(out), collections.Counter(b["d"] for b in blocks if "o" in b))
