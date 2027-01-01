# The cars' bodies for blender/life_kit.py (run in its namespace; only numpy is needed here, so a body can be worked on without Blender).
#
# A body is a skin over rings. Each ring runs round half the car from the middle of its tail, round the corner, along the side and
# round the front corner to the middle of its nose, as the lines of a real car do (the sill, the crease in the doors, the shoulder,
# the edge of the bonnet, the foot of the glass, its top, the edge of the roof). Between two rings lies a band, crowned as a pressed
# panel is. So lamps, bumpers and screens wrap round the corners by themselves.
# Everything else is cut INTO that skin as real edges that follow the drawn line (Skin.cut): glass, lamps, arches, the plate's hollow.
# A corner made by a cut lies on the true surface and takes the true surface's normal, so a cut leaves no dent in what the lacquer
# mirrors. Normals are smooth over a panel and split at a crease.
# The gaps round doors, bonnet, lid and bumper are single edges, and the distance to the nearest one goes along in UV.x (1 and the metres; 10
# where there is none): the shader draws the gap from it as wide as it is, or as faint as it must be where it is thinner than a pixel.
# (UV.y stays as it was: what bends by its UV in the shaders is a cyclist's leg, whose UV.y is 0 there.)
#
# Frame: Blender's, metres, y forward, z up. A full model stays under 4,800 triangles: above that the parked cars are drawn from what
# the engine's simplifier leaves of it (world.gd NEAR_BUDGET), which tears seams and lamps.
import math
import numpy as np

C_PAINT = (1.0, 1.0, 1.0, 1.0)
C_TAIL = (0.62, 0.03, 0.025, 0.25)        # the red lens; the brighter bars that light in it
C_TAIL2 = (1.0, 0.10, 0.06, 0.25)
C_LENS = (0.92, 0.93, 0.95, 0.5)          # clear lamp parts
C_EYE = (0.55, 0.57, 0.60, 0.5)
C_CLEAR = (0.40, 0.405, 0.42, 0.5)          # the reversing lamp: clear too, but nothing bright behind it
C_PLASTIC = (0.042, 0.043, 0.045, 0.0)    # (grained black plastic: cladding, bumpers' lower edges)
C_LAMPBOX = (0.06, 0.062, 0.066, 0.5)     # and what lies dark behind their lens
C_BLACK = (0.030, 0.031, 0.033, 0.0)      # plastic, rubber seals
C_GLOSS = (0.016, 0.016, 0.018, 0.0)      # polished black: the posts between side windows
C_DARK = (0.012, 0.012, 0.013, 0.0)       # holes
C_GROUND = (0.0, 0.004, 0.004, 0.0)       # the dark under a car (the shaders know it by this color: no red, a trace of green)
C_TYRE = (0.022, 0.022, 0.023, 0.0)
C_WALL = (0.030, 0.030, 0.030, 0.0)        # (photos: a tire in the shade has codes 12 to 38 beside a road of 110)
C_RIM = (0.50, 0.505, 0.515, 0.0)
C_GRAPHITE = (0.20, 0.203, 0.21, 0.0)
C_BARREL = (0.11, 0.112, 0.115, 0.0)
C_DISC = (0.075, 0.077, 0.080, 0.0)        # (between the spokes it is all but dark)
C_CHROME = (0.72, 0.725, 0.74, 0.0)
C_PLATE = (0.80, 0.79, 0.74, 0.0)
C_AMBER = (0.80, 0.32, 0.03, 0.0)

UR, UF = 0.30, 0.68           # a ring's rear corner lies before UR, its front corner after UF


def pchip(t):
    """A smooth curve through (x, y) points that never overshoots them."""
    t = sorted(t)
    x = np.array([a for a, _ in t], float); y = np.array([b for _, b in t], float)
    if len(x) == 1: return lambda q: np.full(np.shape(q), y[0])
    h = np.diff(x); d = np.diff(y) / h
    m = np.zeros(len(x)); m[0] = d[0]; m[-1] = d[-1]
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            a = 2 * h[i] + h[i - 1]; b = h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])

    def f(q):
        q = np.clip(np.asarray(q, float), x[0], x[-1])
        i = np.clip(np.searchsorted(x, q, side="right") - 1, 0, len(h) - 1)
        s = (q - x[i]) / h[i]
        return ((1 + 2 * s) * (1 - s) ** 2 * y[i] + s * (1 - s) ** 2 * h[i] * m[i] + s * s * (3 - 2 * s) * y[i + 1] + s * s * (s - 1) * h[i] * m[i + 1])
    return f


def sstep(a, b, x):
    t = np.clip((np.asarray(x, float) - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Ring:
    """rear, front: (y of its end, y where the corner begins, how square the corner is); w, z: half its width and its height by y."""

    def __init__(s, rear, front, w, z):
        s.r = rear; s.f = front; s.w = pchip(w); s.z = pchip(z)

    def __call__(s, u):
        u = np.asarray(u, float)
        back = u < UR; fore = u > UF
        a = np.where(back, 1 - u / UR, np.where(fore, (u - UF) / (1 - UF), 0.0)) * math.pi / 2
        n = np.where(back, s.r[2], s.f[2])
        c = np.maximum(np.cos(a), 0.0); q = np.sin(a)
        r = (c ** n + q ** n) ** (-1.0 / n)
        y = np.where(back, s.r[1] + (s.r[0] - s.r[1]) * r * q, np.where(fore, s.f[1] + (s.f[0] - s.f[1]) * r * q,
                     s.r[1] + (s.f[1] - s.r[1]) * (u - UR) / (UF - UR)))
        x = s.w(y) * r * c
        return np.stack([x, y, s.z(y)], -1)


class Shape:
    """The rings of a car and the swell of the bands between them; its last band runs from the top ring to the roof's middle line."""

    def __init__(s, rings, swell, spine, dents=()):
        s.rings = rings; s.swell = [pchip(b) for b in swell]; s.spine = pchip(spine); s.dents = list(dents)
        s.K = len(rings)
        q = np.linspace(0, 1, 801)
        s.q = q; s.arc = []
        for r in rings:
            p = r(q); d = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p[:, :2], axis=0), axis=1))])
            s.arc.append((d, d[-1] - d))
        s.arc.append(s.arc[-1])

    def base(s, u, t, b):
        out = np.zeros((len(u), 3))
        for k in np.unique(b):
            m = b == k; uu = u[m]; tt = t[m][:, None]
            A = s.rings[k](uu)
            if k == s.K - 1:                      # the roof, crowned to its middle line
                mid = 0.5 * (s.rings[k](np.array([0.0]))[0, 1] + s.rings[k](np.array([1.0]))[0, 1])
                y = A[:, 1] + (mid + (A[:, 1] - mid) * 0.72 - A[:, 1]) * tt[:, 0]
                top = s.spine(y); e = 1 - (1 - tt[:, 0]) ** 2
                out[m] = np.stack([A[:, 0] * (1 - tt[:, 0]), y, A[:, 2] + (top - A[:, 2]) * e], -1)
                continue
            B = s.rings[k + 1](uu)
            h = 1e-3
            lo = np.clip(uu - h, 0, 1); hi = np.clip(uu + h, 0, 1)
            T = (s.rings[k](hi) + s.rings[k + 1](hi) - s.rings[k](lo) - s.rings[k + 1](lo))
            n = np.cross(T, B - A); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
            out[m] = A + (B - A) * tt + n * (s.swell[k](uu)[:, None] * 4 * tt * (1 - tt))
        return out

    def way(s, f, u, t, b):
        h = 4e-4
        u0 = np.clip(u - h, 0, 1); u1 = np.clip(u + h, 0, 1); t0 = np.clip(t - 2 * h, 0, 1); t1 = np.clip(t + 2 * h, 0, 1)
        du = f(u1, t, b) - f(u0, t, b); dt = f(u, t1, b) - f(u, t0, b)
        n = np.cross(du, dt); l = np.linalg.norm(n, axis=1, keepdims=True)
        return np.where(l > 1e-14, n / np.maximum(l, 1e-14), np.array([0, 0, 1.0]))

    def arcs(s, u, t, b):
        """metres round the car from the middle of its tail, and from the middle of its nose"""
        out = []
        for side in (0, 1):
            a = np.zeros(len(u))
            for k in np.unique(b):
                m = b == k
                a[m] = np.interp(u[m], s.q, s.arc[k][side]) * (1 - t[m]) + np.interp(u[m], s.q, s.arc[k + 1][side]) * t[m]
            out.append(a)
        return out

    def at(s, u, t, b):
        u = np.asarray(u, float); t = np.asarray(t, float); b = np.asarray(b, int)
        p = s.base(u, t, b)
        if s.dents:
            sr, sf = s.arcs(u, t, b)
            q = At(p, u, t, b, sr, sf)
            d = sum(f(q) for f in s.dents)
            m = np.abs(d) > 1e-7
            if m.any(): p[m] += s.way(s.base, u[m], t[m], b[m]) * d[m][:, None]
        return p

    def normal(s, u, t, b):
        return s.way(s.at, np.asarray(u, float), np.asarray(t, float), np.asarray(b, int))


    def spot(s, space, pts, bands, fore):
        """where the points of a drawing (`space`: how it is seen) lie on the skin -> u, t, band"""
        u, g = np.meshgrid(np.linspace(0.5, 1, 61) if fore else np.linspace(0, 0.5, 61), np.linspace(bands[0], bands[1] + 1, 9 * (bands[1] - bands[0] + 1) + 1)); u = u.ravel(); g = g.ravel()

        def look(u, g):
            b = np.clip(np.floor(g), bands[0], bands[1]).astype(int); sr, sf = s.arcs(u, g - b, b)
            return np.stack(space(At(s.base(u, g - b, b), u, g - b, b, sr, sf)))
        q = look(u, g); pts = np.array(pts, float); i = [int(np.argmin((q[0] - a) ** 2 + (q[1] - b) ** 2)) for a, b in pts[:, :2]]
        u = u[i]; g = g[i]
        for _ in range(12):
            h = 1e-4; e = pts[:, :2].T - look(u, g)
            hu = np.where(u > 0.999, -h, h); hg = np.where(g > bands[1] + 0.999, -h, h)
            a = (look(u + hu, g) - look(u, g)) / hu; c = (look(u, g + hg) - look(u, g)) / hg
            k = a[0] * c[1] - a[1] * c[0]; k = np.where(np.abs(k) < 1e-9, 1e-9, k)
            u = np.clip(u + np.clip((e[0] * c[1] - e[1] * c[0]) / k, -0.05, 0.05), 0, 1); g = np.clip(g + np.clip((a[0] * e[1] - a[1] * e[0]) / k, -0.4, 0.4), bands[0], bands[1] + 1)
        b = np.clip(np.floor(g), bands[0], bands[1]).astype(int)
        return u, g - b, b


class At:
    """points of the undented skin, for the functions that cut it: p (x, y, z), u, band and t in it, sr and sf (metres from tail and nose)"""

    def __init__(s, p, u, t, b, sr, sf):
        s.x, s.y, s.z = p[:, 0], p[:, 1], p[:, 2]; s.u = u; s.t = t; s.b = b; s.sr = sr; s.sf = sf; s.g = b + t


def outline(pts, r=0.0, n=4):
    """a closed line with its corners rounded; a point may bring its own radius"""
    pts = [(p[0], p[1], p[2] if len(p) > 2 else r) for p in pts]
    out = []
    for i in range(len(pts)):
        a = np.array(pts[i - 1][:2]); c = np.array(pts[i][:2]); e = np.array(pts[(i + 1) % len(pts)][:2]); q = pts[i][2]
        if q <= 0: out.append(c); continue
        va = a - c; ve = e - c; la = np.linalg.norm(va); le = np.linalg.norm(ve); va /= la; ve /= le
        half = math.acos(float(np.clip(va @ ve, -1, 1))) / 2
        d = min(q / max(math.tan(half), 1e-3), 0.48 * la, 0.48 * le)
        p0 = c + va * d; p1 = c + ve * d
        for k in range(n + 1):
            f = k / n
            out.append(p0 * (1 - f) ** 2 + c * 2 * f * (1 - f) + p1 * f * f)
    return np.array(out)


def onto(pts, line, near=0.012):
    """the points that lie almost on another closed line, on it: two gaps a few millimetres apart would be drawn as two"""
    line = [np.array(q, float) for q in line]; out = []
    for p in pts:
        p = np.array(p[:2], float); best = (near, p)
        for i, c in enumerate(line):
            d = math.dist(p, c)
            if d < best[0]: best = (d, c)
        if best[1] is p:
            for i in range(len(line)):
                a, e = line[i - 1], line[i] - line[i - 1]; q = a + e * min(max((p - a) @ e / (e @ e), 0), 1); d = math.dist(p, q)
                if d < best[0]: best = (d, q)
        out.append(tuple(best[1]))
    return out


def inside(poly, x, y):
    """signed distance to a closed line, less than 0 inside"""
    p = np.stack([x, y], -1); d = np.full(len(x), 1e9); odd = np.zeros(len(x), bool)
    for i in range(len(poly)):
        a = poly[i - 1]; b = poly[i]; e = b - a; w = p - a
        f = np.clip((w @ e) / max(e @ e, 1e-12), 0, 1)
        d = np.minimum(d, np.linalg.norm(w - f[:, None] * e, axis=1))
        c = (a[1] > p[:, 1]) != (b[1] > p[:, 1])
        if abs(b[1] - a[1]) > 1e-12: odd ^= c & (p[:, 0] < (b[0] - a[0]) * (p[:, 1] - a[1]) / (b[1] - a[1]) + a[0])
    return np.where(odd, -d, d)


class Skin:
    """Half a body as a net of corners (u, g): g counts bands, a whole number lies on a ring."""

    def __init__(s, shape, us, rows):
        s.sh = shape; s.u = []; s.g = []; s.f = []; s.fixed = set(); s.sharp = set(); s.gaps = []; s.lines = []
        gs = []
        for k, r in enumerate(rows): gs += [k + i / r for i in range(r)]
        gs.append(float(len(rows)))
        n = len(us)
        for g in gs:
            for u in us: s.u.append(float(u)); s.g.append(float(g))
        for j in range(len(gs) - 1):
            for i in range(n - 1):
                a = j * n + i
                s.f.append([[a, a + 1, a + 1 + n, a + n], int(math.floor(gs[j] + 1e-9)), set()])

    def where(s, vs, band=None):
        u = np.array([s.u[v] for v in vs]); g = np.array([s.g[v] for v in vs])
        b = np.clip(np.floor(g + 1e-9).astype(int), 0, s.sh.K - 1) if band is None else np.asarray(band)
        return u, g - b, b

    def look(s, u, t, b):
        sr, sf = s.sh.arcs(u, t, b)
        return At(s.sh.base(u, t, b), u, t, b, sr, sf)

    def mids(s, faces):
        u = np.array([np.mean([s.u[v] for v in f[0]]) for f in faces]); g = np.array([np.mean([s.g[v] for v in f[0]]) for f in faces])
        b = np.array([f[1] for f in faces])
        return s.look(u, np.clip(g - b, 0, 1), b)

    def plant(s, fn, pick, space, pts, bands, fore):
        """a shape that lies between the corners would go unseen by `cut`: one new corner in its middle"""
        vs = sorted({v for f, k in zip(s.f, pick(s.mids(s.f))) if k for v in f[0]})
        if not vs or (fn(s.look(*s.where(vs))) < 0).any(): return
        u, t, b = s.sh.spot(space, [np.mean([q[:2] for q in pts], 0)], bands, fore); u, g, b = float(u[0]), float(t[0] + b[0]), int(b[0])
        for i, (r, band, tags) in enumerate(s.f):
            if band == b and inside(np.array([(s.u[v], s.g[v]) for v in r]), np.array([u]), np.array([g]))[0] < 0:
                v = s.corner(u, g); s.f[i:i + 1] = [[[r[j - 1], r[j], v], band, set(tags)] for j in range(len(r))]
                return

    def cut(s, fn, pick, tag=None, sharp=False, gap=False, tol=0.003, snap=0.006):
        """cuts the faces that `pick` takes along fn = 0; those on its inner side (fn < 0) get the tag"""
        if gap: s.lines.append((fn, pick))
        m = pick(s.mids(s.f))
        todo = [f for f, k in zip(s.f, m) if k]
        if not todo: return
        vs = sorted({v for f in todo for v in f[0]})
        d = dict(zip(vs, fn(s.look(*s.where(vs)))))
        # corners almost on the line slide onto it
        near = [v for v in vs if abs(d[v]) < snap]
        for v in near:
            if v in s.fixed:
                if abs(d[v]) < 0.0025: d[v] = 0.0
                continue
            u0, g0 = s.u[v], s.g[v]; b = min(int(math.floor(g0 + 1e-9)), s.sh.K - 1)
            ring = abs(g0 - round(g0)) < 1e-9; end = u0 < 1e-9 or u0 > 1 - 1e-9
            u, g = s.slide(fn, u0, g0, b, not end, not ring)
            if u is not None:
                p = s.sh.base(np.array([u, u0]), np.array([g - b, g0 - b]), np.array([b, b]))
                if np.linalg.norm(p[0] - p[1]) < snap * 2.5: s.u[v], s.g[v] = u, g; d[v] = 0.0; continue
            if abs(d[v]) < 0.0015: d[v] = 0.0
        # new corners where the line crosses an edge
        new = {}
        E = []
        for f in todo:
            q = f[0]
            for i in range(len(q)):
                a, c = q[i - 1], q[i]
                if d[a] * d[c] < 0:
                    e = (min(a, c), max(a, c))
                    if e not in new: new[e] = None; E.append(e)
        if E:
            a = np.array([e[0] for e in E]); c = np.array([e[1] for e in E]); U = np.array(s.u); G = np.array(s.g)
            b = np.clip(np.floor(np.minimum(G[a], G[c]) + 1e-9).astype(int), 0, s.sh.K - 1)
            lo = np.zeros(len(E)); hi = np.ones(len(E)); da = np.array([d[v] for v in a])
            for _ in range(22):
                f = 0.5 * (lo + hi); u = U[a] + (U[c] - U[a]) * f; g = G[a] + (G[c] - G[a]) * f
                same = fn(s.look(u, g - b, b)) * da > 0
                lo = np.where(same, f, lo); hi = np.where(same, hi, f)
            for i, e in enumerate(E):
                new[e] = s.corner(float(u[i]), float(g[i])); d[new[e]] = 0.0
            s.insert({e: [v] for e, v in new.items()})
        # the faces part along it
        chords = []
        ids = {id(f) for f in todo}
        out = []
        for f in s.f:
            if id(f) not in ids: out.append(f); continue
            out += s.part(f, d, tag, chords)
        s.f = out
        for c in chords:
            s.fixed.update(c)
            if sharp: s.sharp.add(c)
        s.bend(fn, chords, tol, sharp)

    def part(s, f, d, tag, chords):
        got = []
        q = list(f[0])
        while True:
            n = len(q); sg = [0 if d.get(v, 0.0) == 0.0 else (1 if d[v] > 0 else -1) for v in q]
            if 1 not in sg or -1 not in sg: break
            # a run of corners on the outer side, between two on the line
            i = next(k for k in range(n) if sg[k] == 1 and sg[k - 1] != 1)
            j = i
            while sg[(j + 1) % n] == 1: j += 1
            run = [q[k % n] for k in range(i - 1, j + 2)]
            a, c = run[0], run[-1]
            if a == c: break
            got.append([run, f[1], set(f[2])])
            keep = [q[k % n] for k in range(j + 1, i - 1 + n + 1)]
            chords.append((min(a, c), max(a, c)))
            q = keep
            if len(q) < 3: q = None; break
        if q: got.append([q, f[1], set(f[2])])
        if tag:
            for g in got:
                w = [d.get(v, 0.0) for v in g[0]]
                if sum(w) < 0: g[2].add(tag)
        return got

    def corner(s, u, g):
        s.u.append(u); s.g.append(g); return len(s.u) - 1

    def insert(s, on):
        """new corners into every face that has the edge (a list runs from the lower number to the higher)"""
        for f in s.f:
            q = f[0]; r = []
            hit = False
            for i in range(len(q)):
                a, c = q[i], q[(i + 1) % len(q)]; r.append(a)
                e = on.get((min(a, c), max(a, c)))
                if e: r += e if a < c else e[::-1]; hit = True
            if hit: f[0] = r

    def slide(s, fn, u, g, b, along=True, up=True):
        """from there to the line, the short way (None if it does not get there)"""
        for _ in range(7):
            h = 2e-4; t = g - b
            t0 = max(t - h, 0.0); t1 = min(t + h, 1.0); u0 = max(u - h, 0.0); u1 = min(u + h, 1.0)
            uu = np.array([u, u0, u1, u, u]); tt = np.array([t, t, t, t0, t1]); bb = np.full(5, b)
            q = s.look(uu, tt, bb); d = fn(q); p = np.stack([q.x, q.y, q.z], -1)
            if abs(d[0]) < 2e-5: return u, g
            lu = np.linalg.norm(p[2] - p[1]) / (u1 - u0); lt = np.linalg.norm(p[4] - p[3]) / (t1 - t0)
            gu = (d[2] - d[1]) / (u1 - u0) / max(lu, 1e-6) if along else 0.0
            gt = (d[4] - d[3]) / (t1 - t0) / max(lt, 1e-6) if up else 0.0
            k = gu * gu + gt * gt
            if k < 0.05: return None, None
            u = min(max(u - d[0] * gu / k / max(lu, 1e-6), 0.0), 1.0); g = b + min(max(t - d[0] * gt / k / max(lt, 1e-6), 0.0), 1.0)
        q = s.look(np.array([u]), np.array([g - b]), np.array([b]))
        return (u, g) if abs(fn(q)[0]) < 1e-3 else (None, None)

    def bend(s, fn, chords, tol, sharp, deep=3):
        """a straight new edge takes on corners until it follows the line"""
        on = {}
        for a, c in chords:
            b = min(int(math.floor(min(s.g[a], s.g[c]) + 1e-9)), s.sh.K - 1)
            if max(s.g[a], s.g[c]) > b + 1 + 1e-6: continue

            def fit(a, c, n):
                u = 0.5 * (s.u[a] + s.u[c]); g = 0.5 * (s.g[a] + s.g[c])
                if n == 0 or abs(fn(s.look(np.array([u]), np.array([g - b]), np.array([b])))[0]) < tol: return []
                p = s.sh.base(np.array([s.u[a], s.u[c]]), np.array([s.g[a] - b, s.g[c] - b]), np.array([b, b]))
                if np.linalg.norm(p[0] - p[1]) < tol * 5: return []
                u, g = s.slide(fn, u, g, b, True, abs(s.g[a] - s.g[c]) > 1e-9 or abs(g - round(g)) > 1e-9)
                if u is None: return []
                v = s.corner(u, g)
                return fit(a, v, n - 1) + [v] + fit(v, c, n - 1)
            got = fit(a, c, deep)
            if got:
                on[(a, c)] = got; s.fixed.update(got)
                if sharp:
                    s.sharp.discard((a, c)); q = [a] + got + [c]
                    for i in range(len(q) - 1): s.sharp.add((min(q[i], q[i + 1]), max(q[i], q[i + 1])))
        if on: s.insert(on)

    def drop(s, tag):
        s.f = [f for f in s.f if tag not in f[2]]

    def rim(s, test):
        """the edges where faces that pass the test meet none that do: [(a, b)] as they run round those faces"""
        e = {}
        for f in s.f:
            if not test(f): continue
            q = f[0]
            for i in range(len(q)): e[(q[i], q[(i + 1) % len(q)])] = True
        return [(a, b) for a, b in e if (b, a) not in e]

    def done(s, paint, crease, soft=0.0):
        """-> the triangles as rows of 12 (place, normal, color, uv). paint(tags, mids) -> color or None, face by face"""
        m = s.mids(s.f)
        col = [paint(f[2], f[1], m, i) for i, f in enumerate(s.f)]
        s.f = [f for f, c in zip(s.f, col) if c is not None]; col = [c for c in col if c is not None]
        # no edge may run from one gap to another without a corner between: the distance along it would read as none
        picks = [pick(s.mids(s.f)) for _, pick in s.lines]
        for _ in range(2):
            if not s.lines: break
            vs = list(range(len(s.u))); q = s.look(*s.where(vs)); D = [np.abs(fn(q)) for fn, _ in s.lines]
            odd = {}
            for i, f in enumerate(s.f):
                mine = [D[k] for k in range(len(D)) if picks[k][i]]
                if not mine: continue
                r = f[0]
                for j in range(len(r)):
                    a, c = r[j - 1], r[j]; e = (min(a, c), max(a, c))
                    if e in odd or min(x[a] for x in mine) > 0.003 or min(x[c] for x in mine) > 0.003: continue
                    b = min(int(math.floor(min(s.g[a], s.g[c]) + 1e-9)), s.sh.K - 1); u = 0.5 * (s.u[a] + s.u[c]); g = 0.5 * (s.g[a] + s.g[c])
                    w = s.look(np.array([u]), np.array([g - b]), np.array([b]))
                    if min(abs(s.lines[k][0](w)[0]) for k in range(len(D)) if picks[k][i]) > 0.005: odd[e] = (u, g)
            if not odd: break
            s.insert({e: [s.corner(*q)] for e, q in odd.items()})
        # each face in triangles
        vs = list(range(len(s.u))); u, t, b = s.where(vs)
        P = s.sh.at(u, t, b); q = s.look(u, t, b); D = [np.abs(fn(q)) for fn, _ in s.lines]
        tri = []                                   # (corners, face)
        gapm = []
        for i, f in enumerate(s.f):
            mine = [D[k] for k in range(len(D)) if picks[k][i]] if s.lines else []
            dist = {v: (min(x[v] for x in mine) if mine else 9.0) for v in f[0]}
            r = f[0]; cu = np.mean([s.u[v] for v in r]); cg = np.mean([s.g[v] for v in r])
            h = 1e-3; pq = s.sh.base(np.array([cu, min(cu + h, 1), cu, max(cu - h, 0)]), np.array([cg - f[1]] * 2 + [min(cg - f[1] + h, 1), cg - f[1]]), np.full(4, f[1]))
            su = np.linalg.norm(pq[1] - pq[3]) / (min(cu + h, 1) - max(cu - h, 0)); sg = np.linalg.norm(pq[2] - pq[0]) / h
            xy = {v: (s.u[v] * su, s.g[v] * sg) for v in r}
            zero = {v for v in r if dist[v] < 0.003}
            T, bad = clip(r, xy, zero)
            if bad:
                # a corner more in its middle; where that lies outside (a face round the corner of a window), one on each line that joins two
                turn = lambda a, c, e: (c[0] - a[0]) * (e[1] - a[1]) - (c[1] - a[1]) * (e[0] - a[0])
                mid = (cu * su, cg * sg); way = sum(turn((0, 0), xy[r[j - 1]], xy[r[j]]) for j in range(len(r)))
                whole = all(turn(xy[r[j - 1]], xy[r[j]], mid) * way > 0 for j in range(len(r)))
                for _ in range(8):
                    sides = [(x, x[j - 1], x[j]) for x in T for j in range(3)]
                    join = [(a, c) for _, a, c in sides if a in zero and c in zero and any(a == e and c == d for _, d, e in sides)]
                    if not whole and not join: break
                    nu, ng = (cu, cg) if whole else (0.5 * (s.u[join[0][0]] + s.u[join[0][1]]), 0.5 * (s.g[join[0][0]] + s.g[join[0][1]]))
                    v = s.corner(nu, ng); at_ = np.array([nu]), np.array([ng - f[1]]), np.array([f[1]]); w = s.look(*at_)
                    P = np.vstack([P, s.sh.at(*at_)])
                    D = [np.append(y, abs(fn(w)[0])) for y, (fn, _) in zip(D, s.lines)]
                    if whole: T = [(r[j - 1], r[j], v) for j in range(len(r))]; break
                    cut = [x for x in T if join[0][0] in x and join[0][1] in x]
                    T = [x for x in T if x not in cut] + [tuple(v if y == o else y for y in x) for x in cut for o in join[0]]
            # (a triangle that has a gap for an edge measures to that one, or its far corner, close to the next, would make the line thick)
            for x in T:
                by = [D[k] for k in range(len(D)) if picks[k][i]] if s.lines else []
                by = [y for y in by if min(y[v] for v in x) < 0.003] or by
                d = [min(y[v] for y in by) if by else 9.0 for v in x]; on = [k for k in range(3) if d[k] < 0.003]
                if len(on) == 2:
                    a, c, e = P[x[on[0]]], P[x[on[1]]], P[x[3 - sum(on)]]
                    d[3 - sum(on)] = max(d[3 - sum(on)], np.linalg.norm(np.cross(c - a, e - a)) / np.linalg.norm(c - a))
                tri.append((x, i)); gapm.append(d)
        # the true normal at each corner, taken a little way into its own face; then one for all that no crease parts
        fu = np.array([np.mean([s.u[v] for v in f[0]]) for f in s.f]); fg = np.array([np.mean([s.g[v] for v in f[0]]) for f in s.f])
        keys = []; at = {}
        for x, i in tri:
            for v in x:
                if (v, i) not in at: at[(v, i)] = len(keys); keys.append((v, i))
        kv = np.array([k[0] for k in keys]); ki = np.array([k[1] for k in keys]); U = np.array(s.u); G = np.array(s.g); B = np.array([f[1] for f in s.f])
        e = 0.03
        N = s.sh.normal(U[kv] + (fu[ki] - U[kv]) * e, np.clip(G[kv] + (fg[ki] - G[kv]) * e - B[ki], 0, 1), B[ki])
        up = list(range(len(keys)))

        def root(i):
            while up[i] != i: up[i] = up[up[i]]; i = up[i]
            return i
        edge = {}
        for i, f in enumerate(s.f):
            r = f[0]
            for j in range(len(r)): edge.setdefault((min(r[j - 1], r[j]), max(r[j - 1], r[j])), []).append(i)
        for (a, c), fs in edge.items():
            if len(fs) != 2 or (a, c) in s.sharp: continue
            k = round(s.g[a])
            if abs(s.g[a] - k) < 1e-6 and abs(s.g[c] - k) < 1e-6 and crease(k, 0.5 * (s.u[a] + s.u[c])): continue
            for v in (a, c):
                x, y = at.get((v, fs[0])), at.get((v, fs[1]))
                if x is not None and y is not None and N[x] @ N[y] > 0.72: up[root(x)] = root(y)
        M = np.zeros_like(N); R = np.array([root(i) for i in range(len(keys))])
        np.add.at(M, R, N)
        N = M[R]
        mid = np.abs(P[kv][:, 0]) < 1e-5
        N[mid, 0] = 0.0
        N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9)
        out = []
        for (x, i), far in zip(tri, gapm):
            p = P[list(x)]
            if np.linalg.norm(np.cross(p[1] - p[0], p[2] - p[0])) < 1e-9: continue
            for v, d in zip(x, far): out.append([*P[v], *N[at[(v, i)]], *col[i], 1.0 + d, 0.0])
        return np.array(out)


def clip(r, xy, zero):
    """a simple outline in triangles, the best ears first -> them, and whether one joins two gaps"""
    r = list(r); out = []; bad = False

    def area(a, b, c):
        (ax, ay), (bx, by), (cx, cy) = xy[a], xy[b], xy[c]
        return (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    while len(r) > 3:
        best = None
        for i in range(len(r)):
            a, b, c = r[i - 1], r[i], r[(i + 1) % len(r)]; k = area(a, b, c)
            la = math.dist(xy[a], xy[b]); lb = math.dist(xy[b], xy[c]); lc = math.dist(xy[a], xy[c])
            if k <= 1e-9: continue
            if any(v not in (a, b, c) and area(a, b, v) > -1e-10 and area(b, c, v) > -1e-10 and area(c, a, v) > -1e-10 for v in r): continue
            good = k / max(la * la + lb * lb + lc * lc, 1e-12)
            if a in zero and c in zero: good -= 1.0
            if best is None or good > best[0]: best = (good, i, a in zero and c in zero)
        if best is None:                 # (only corners in a line are left)
            i = 0
            for j in range(1, len(r) - 1): out.append((r[0], r[j], r[j + 1]))
            return out, bad
        i = best[1]; bad |= best[2]
        out.append((r[i - 1], r[i], r[(i + 1) % len(r)]))
        r.pop(i)
    out.append(tuple(r))
    if any(all(v in zero for v in x) for x in out): bad = True
    return out, bad


# ------------------------------------------------------------------ parts that are not skin

class Parts:
    """solid pieces by their corners and faces, smooth where they bend less than `deg`"""

    def __init__(s): s.rows = []

    def add(s, v, faces, rgba, deg=35.0, both=False):
        v = np.array(v, float); F = []; n = []
        for f in faces:
            p = v[list(f)]; a = np.zeros(3)
            for i in range(1, len(f) - 1): a += np.cross(p[i] - p[0], p[i + 1] - p[0])
            l = np.linalg.norm(a)
            if l > 1e-12: F.append(f); n.append(a / l)
        by = {}
        key = lambda i: tuple(np.round(v[i], 5))
        for k, f in enumerate(F):
            for i in f: by.setdefault(key(i), []).append(k)
        c = math.cos(math.radians(deg))
        rows = []
        for k, f in enumerate(F):
            N = {}
            for i in f:
                a = sum(n[j] for j in by[key(i)] if n[j] @ n[k] >= c - 1e-9); N[i] = a / np.linalg.norm(a)
            col = rgba[k] if isinstance(rgba, list) else rgba
            for i in range(1, len(f) - 1):
                for q in (f[0], f[i], f[i + 1]): rows.append([*v[q], *N[q], *col, 10.0, 0.0])
        rows = np.array(rows)
        s.rows.append(rows)
        if both: s.rows.append(mirror(rows))

    def box(s, c, size, rgba, both=False, chamfer=0.0, turn=None, deg=35.0, skip=()):
        """a box, its edges cut off by `chamfer`"""
        h = np.array(size) / 2; v = []; F = []
        if chamfer <= 0:
            for x in (-1, 1):
                for y in (-1, 1):
                    for z in (-1, 1): v.append(h * (x, y, z))
            F = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
            F = [f for i, f in enumerate(F) if i not in skip]
        else:
            k = chamfer; sec = [(-h[0] + k, -h[2]), (h[0] - k, -h[2]), (h[0], -h[2] + k), (h[0], h[2] - k), (h[0] - k, h[2]), (-h[0] + k, h[2]), (-h[0], h[2] - k), (-h[0], -h[2] + k)]
            for y, e in ((-h[1], k), (-h[1] + k, 0), (h[1] - k, 0), (h[1], k)):
                for x, z in sec: v.append((x * (1 - e / h[0]), y, z * (1 - e / h[2])))
            for j in range(3):
                for i in range(8): F.append((j * 8 + i, j * 8 + (i + 1) % 8, j * 8 + 8 + (i + 1) % 8, j * 8 + 8 + i)[::-1])
            F.append(tuple(range(8))); F.append(tuple(range(24, 32))[::-1])
            F = [f[::-1] for f in F] if True else F
        v = np.array(v)
        if turn is not None: v = v @ np.array(turn).T
        s.add(v + np.array(c), F, rgba, deg, both)

    def net(s, rows, rgba, close=False, both=False, deg=35.0, flip=False):
        """a net of corners: rows of points (every row as long)"""
        n = len(rows[0]); v = [p for r in rows for p in r]; F = []
        for j in range(len(rows) - 1):
            for i in range(n if close else n - 1):
                f = (j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i)
                F.append(f[::-1] if flip else f)
        col = rgba
        if isinstance(rgba, list): col = [c for c in rgba for _ in range(n if close else n - 1)]
        # (faces that fall flat are left out, and their colors with them)
        keep = []; K = []
        for k, f in enumerate(F):
            q = []
            for i in f:
                if not q or np.linalg.norm(np.array(v[i]) - np.array(v[q[-1]])) > 1e-7: q.append(i)
            if len(q) > 2 and np.linalg.norm(np.array(v[q[0]]) - np.array(v[q[-1]])) < 1e-7: q.pop()
            if len(q) > 2: keep.append(tuple(q)); K.append(col[k] if isinstance(col, list) else col)
        s.add(v, keep, K, deg, both)

    def patch(s, sh, space, pts, bands, fore, rgba, off=0.006, both=True):
        """a thin piece laid on the skin along an outline, with the skin's own normals; wherever an edge of it would leave the skin it is split"""
        xy = [tuple(map(float, q[:2])) for q in pts]; r = list(range(len(xy)))
        if sum(xy[i - 1][0] * xy[i][1] - xy[i][0] * xy[i - 1][1] for i in r) < 0: r = r[::-1]
        T, _ = clip(r, dict(enumerate(xy)), set()); T = [tuple(t) for t in T]

        def lay():
            u, t, b = sh.spot(space, xy, bands, fore); N = sh.normal(u, t, b)
            return sh.at(u, t, b), N
        for _ in range(4):
            P, N = lay(); edges = {tuple(sorted((x[k], x[k - 1]))) for x in T for k in range(3)}; mid = {}
            at = {e: tuple((np.array(xy[e[0]]) + xy[e[1]]) / 2) for e in edges}; order = list(edges); u, t, b = sh.spot(space, [at[e] for e in order], bands, fore); M = sh.at(u, t, b)
            for e, m in zip(order, M):
                if abs((m - (P[e[0]] + P[e[1]]) / 2) @ (N[e[0]] + N[e[1]]) / 2) > 0.005: mid[e] = len(xy); xy.append(at[e])
            if not mid: break
            new = []
            for x in T:
                ring = []
                for k in range(3):
                    ring.append(x[k]); e = mid.get(tuple(sorted((x[k], x[(k + 1) % 3]))))
                    if e is not None: ring.append(e)
                new += [tuple(y) for y in clip(ring, dict(enumerate(xy)), set(ring))[0]] if len(ring) > 3 else [x]
            T = new
        P, N = lay(); P = P + N * off; rows = []
        for x in T:
            if np.cross(P[x[1]] - P[x[0]], P[x[2]] - P[x[0]]) @ N[x[0]] < 0: x = x[::-1]
            for v in x: rows.append([*P[v], *N[v], *rgba, 10.0, 0.0])
        rows = np.array(rows); s.rows.append(rows)
        if both: s.rows.append(mirror(rows))

    def rod(s, pts, r, rgba, n=4, both=False, flat=1.0):
        """a thin bar along points, n-sided"""
        pts = [np.array(p, float) for p in pts]; rows = []
        for i, p in enumerate(pts):
            d = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]; d /= np.linalg.norm(d)
            a = np.cross(d, (0, 0, 1.0))
            if np.linalg.norm(a) < 1e-3: a = np.array([1.0, 0, 0])
            a /= np.linalg.norm(a); c = np.cross(a, d)
            rows.append([p + r * (a * math.cos(2 * math.pi * (k + 0.5) / n) + flat * c * math.sin(2 * math.pi * (k + 0.5) / n)) for k in range(n)])
        s.net(rows, rgba, True, both, 50.0 if n > 4 else 20.0)


def mirror(rows):
    r = rows.copy(); r[:, 0] *= -1; r[:, 3] *= -1
    return r.reshape(-1, 3, r.shape[1])[:, [0, 2, 1]].reshape(-1, r.shape[1])


def wheel(out, x, y, r, w, rim, lo=False, kind="twin"):
    """A tire with a rounded shoulder and a bulging wall, a rim with depth: lip, barrel, spokes that stand in front of a brake disc.
    `x` its middle (more than 0), all of it between x - w/2 and x + w/2."""
    n = 14 if lo else 22
    o = x + w / 2                                 # the outer face

    def ring(rad, dx, n=n): return [(o + dx, y + rad * math.sin(2 * math.pi * k / n), r + rad * math.cos(2 * math.pi * k / n)) for k in range(n)]
    P = Parts()
    grey = (0.33, 0.335, 0.345, 0.0)
    P.add(ring(r, -w + (0.004 if lo else 0.02), n // 2), [tuple(range(n // 2))], C_TYRE, 30)      # its inner side: seen past the bumper, across the car
    if lo:
        P.net([ring(r, -w + 0.004), ring(r, -0.018), ring(r * 0.955, -0.002), ring(rim, -0.006)], [C_TYRE, C_TYRE, C_WALL], True, deg=40, flip=True)
        face = (0.26, 0.265, 0.275, 0.0) if kind != "steel" else grey      # (spokes and the dark between them, in one tone)
        P.net([ring(rim, -0.006), ring(rim * 0.9, -0.012), ring(rim * 0.30, -0.030)], [face] * n + [C_BARREL if k % 3 else face for k in range(n)], True, deg=60, flip=True)
        P.add(ring(rim * 0.30, -0.030), [tuple(range(n))[::-1]], face, 60)
    else:
        P.net([ring(r, -w + 0.02), ring(r, -0.026), ring(r - 0.010, -0.007), ring(r * 0.86, 0.0), ring(rim + 0.005, -0.009), ring(rim - 0.010, -0.011), ring(rim - 0.022, -0.100)],
              [C_TYRE, C_TYRE, C_WALL, C_WALL, C_RIM, C_BARREL], True, deg=32, flip=True)
        if kind == "steel":
            # a pressed steel wheel: a grey dish with a raised ring, slots round it, a hub with its nuts
            P.net([ring(rim - 0.018, -0.040, 16), ring(rim * 0.62, -0.018, 16), ring(rim * 0.40, -0.034, 16), ring(rim * 0.36, -0.016, 16)], grey, True, deg=30, flip=True)
            P.add(ring(rim * 0.36, -0.016, 16), [tuple(range(16))[::-1]], (0.10, 0.102, 0.105, 0.0), 30)
            for k in range(8):
                a = 2 * math.pi * k / 8; q = []
                for rr, aa in ((0.80, -0.14), (0.80, 0.14), (0.68, 0.14), (0.68, -0.14)):
                    q.append((o - (0.0275 if rr > 0.7 else 0.0200), y + rim * rr * math.sin(a + aa), r + rim * rr * math.cos(a + aa)))
                P.add(q, [(3, 2, 1, 0)], C_DARK, 30)
        else:
            # what shows between the spokes: the dark of the wheel and the brake disc in it
            P.add(ring(rim - 0.022, -0.100, 9), [tuple(range(9))[::-1]], C_DARK, 30)
            P.add(ring(rim * 0.70, -0.088, 8), [tuple(range(8))[::-1]], C_DISC, 30)
            # spokes, each a bar with a face and two flanks, dished in toward the hub: (turn at the hub, at the rim, half widths there)
            hub = rim * 0.25
            step = 2 * math.pi / (5 if kind in ("twin", "five") else 7 if kind == "cover" else 10)
            bars_ = {"twin": ((-0.12, -0.25, 0.070, 0.072), (0.12, 0.25, 0.070, 0.072)), "five": ((0.0, 0.03, 0.15, 0.115),), "cover": ((0.0, 0.0, 0.135, 0.150),), "fine": ((0.0, 0.06, 0.055, 0.050),)}[kind]
            face = {"five": C_GRAPHITE, "cover": (0.34, 0.343, 0.35, 0.0)}.get(kind, C_RIM)
            for k in range(round(2 * math.pi / step)):
                for t0, t1, w0, w1 in bars_:
                    a1 = (k + t0) * step + 0.3; a2 = (k + t1) * step + 0.3
                    i = np.array([math.sin(a1), math.cos(a1)]); e = np.array([math.sin(a2), math.cos(a2)])
                    p0 = i * hub * 0.85; p1 = e * (rim - 0.011); d = (p1 - p0) / np.linalg.norm(p1 - p0); c = np.array([-d[1], d[0]])
                    sec = []
                    for p, ww, dx, deep in ((p0, w0 * rim, -0.026, 0.035), (p1, w1 * rim, -0.013, 0.03)):
                        sec.append([(o + dx + dd, y + z[0], r + z[1]) for z, dd in ((p + c * ww * cc, dd) for cc, dd in ((-1.15, -deep), (-1, 0), (1, 0), (1.15, -deep)))])
                    P.net(sec, face, deg=25, flip=True)
            P.net([ring(hub * 1.02, -0.055, 8), ring(hub, -0.028, 8)], face, True, deg=60, flip=True)
            P.add(ring(hub, -0.028, 8), [tuple(range(8))[::-1]], face, 20)
            P.add(ring(hub * 0.5, -0.0265, 6), [tuple(range(6))[::-1]], C_BARREL, 20)
    rows = np.vstack(P.rows)
    out.rows += [rows, mirror(rows)]


# ------------------------------------------------------------------ a car put together

BACK = (0, 0.18, 0.32, 0.44, 0.56, 0.68, 0.82, 1.0)        # how far round a corner the corners of the net lie
BACK_LO = (0, 0.3, 0.5, 0.7, 1.0)


def around(side, back=BACK, fore=BACK):
    return [UR * (1 - f) for f in back[::-1]] + [UR + (UF - UR) * (i + 1) / side for i in range(side - 1)] + [UF + (1 - UF) * f for f in fore]


def line(a, b):
    """how far to the side of the line from a to b"""
    a = np.array(a, float); e = np.array(b, float) - a; e /= np.linalg.norm(e)
    return lambda x, y: (x - a[0]) * e[1] - (y - a[1]) * e[0]


SIDE = lambda q: np.stack([q.y, q.z]); TAIL_ = lambda q: np.stack([q.sr, q.z]); NOSE = lambda q: np.stack([q.sf, q.z]); TOP = lambda q: np.stack([q.x, q.y])


def shape_of(space, poly, grow=0.0):
    return lambda q: inside(poly, *space(q)) - grow


def build(K, lo=False):
    """-> the rows of a car: its skin, both halves, and what stands on it"""
    if "flap" in K and not lo and "one" not in K:             # (the fuel flap is on one side)
        left = dict(K); flap = left.pop("flap"); right = dict(left, gaps=K["gaps"] + [flap], one=True); left["one"] = True
        a, _ = skin(right, lo); b, sk = skin(left, lo)
        return dressed(K, [a, mirror(b)], sk, lo)
    half, sk = skin(K, lo)
    return dressed(K, [half, mirror(half)], sk, lo)


def skin(K, lo):
    sh = Shape(K["rings"], K["swell"], K["spine"], K.get("dents", lambda K: ())(K))
    rows = K["rows_lo"] if lo else K["rows"]
    sk = Skin(sh, around(K.get("side_lo", 5), BACK_LO, BACK_LO) if lo else around(K.get("side", 6)), rows)
    G = len(K["rings"]) - 3                       # the ring at the foot of the glass (two more stand over it: the glass's top, the roof's edge)
    tol = 0.007 if lo else 0.004; fine = 0.02 if lo else 0.006
    flank = lambda lo_b, hi_b, x=0.5: (lambda q: (q.b >= lo_b) & (q.b <= hi_b) & (q.x > x) & (q.u > UR * 0.45) & (q.u < UF + (1 - UF) * 0.6))
    # the wheels' openings, and the edge of the flare round each
    for y in K["axles"]:
        far = lambda q, y=y: np.hypot(q.y - y, q.z - K["wheel"])
        pick = flank(0, G - 1)
        if K.get("flare", 0.05) > 0 and (not lo or K.get("clad")): sk.cut(lambda q: far(q) - K["arch"] - K.get("flare", 0.05), pick, "flare", sharp=True, tol=tol)
        sk.cut(lambda q: far(q) - K["arch"], pick, "hole", tol=tol, snap=fine)
    sk.drop("hole")
    # glass: one edge each (the black seal along it is drawn by the distance to it, as the gaps are)
    glass = lambda q: (q.b == G)
    up = lambda q: (q.g - G) * K["pane"]                                  # metres up a screen
    for name, along, edge in (("front", lambda q: q.sf, K["screen"]), ("rear", lambda q: q.sr, K["back"])):
        if edge is None: continue
        pick = (lambda q: glass(q) & (q.u > 0.5)) if name == "front" else (lambda q: glass(q) & (q.u < 0.5))
        poly = outline(edge, 0.045, 3)
        sk.cut(lambda q, poly=poly, along=along: inside(poly, along(q), up(q)), pick, name, sharp=True, gap=not lo, tol=tol, snap=fine)
    if K["windows"]:
        poly = outline(K["windows"], 0.03, 3)
        sk.cut(shape_of(SIDE, poly), lambda q: glass(q) & (q.u > UR * 0.35) & (q.u < UF + (1 - UF) * 0.75), "side", sharp=True, gap=not lo, tol=tol, snap=fine)
    for name, space, pts, r, bands, keep in K["marks"]:                     # lamps, grilles, plates: a part of the skin in its own color
        if lo and not keep: continue
        poly = outline(pts, r, 3)
        fore = space is NOSE
        pick = lambda q, bands=bands, fore=fore: (q.b >= bands[0]) & (q.b <= bands[1]) & ((q.u > 0.5) if fore else (q.u < 0.5) if space is TAIL_ else (q.u > 0.05) & (q.u < 0.95))
        fn = shape_of(space, poly)
        if min(q[0] for q in pts) > -1: sk.plant(fn, pick, space, pts, bands, fore)
        sk.cut(fn, pick, name, sharp=True, gap=not lo and name in ("lamp", "tail"), tol=tol, snap=fine)
    if not lo:
        for space, pts, r, bands, u in K["gaps"]:
            poly = outline(pts, r, 3)
            pick = lambda q, bands=bands, u=u: (q.b >= bands[0]) & (q.b <= bands[1]) & (q.u >= u[0]) & (q.u <= u[1])
            fn = shape_of(space, poly)
            if min(q[0] for q in pts) > -1 and max(q[0] for q in pts) < 1.5 or space is SIDE: sk.plant(fn, pick, space, pts, bands, u[0] > 0.4)
            sk.cut(fn, pick, gap=True, tol=0.005, snap=fine)
    if K.get("cowl"):
        sk.cut(lambda q: (G - q.g) * K["cowl"][0] - K["cowl"][1], lambda q: (q.b == G - 1) & (q.u > UF + 0.02), "cowl", sharp=True, tol=1.0)

    colors = K["colors"]

    def paint(tags, b, m, i):
        for t, c in colors:
            if t in tags: return c
        if "front" in tags or "rear" in tags: return GLASS_OF(K)
        if "side" in tags: return GLASS_OF(K)
        if "cowl" in tags: return C_BLACK
        return K["skin"](m, i) if "skin" in K else C_PAINT
    return sk.done(paint, K["crease"]), sk


def dressed(K, halves, sk, lo):
    out = Parts()
    out.rows += halves
    for space, pts, bands, c in K.get("patches", ()) if not lo else ():
        out.patch(sk.sh, space, pts, bands, space is NOSE, c)
    G = len(K["rings"]) - 3
    for a, b, w in K["posts"][:1 if lo else None]:                    # the posts between the side windows, black
        n = np.array(b) - np.array(a); n = np.array([n[1], -n[0]]) / np.linalg.norm(n) * w
        out.patch(sk.sh, SIDE, [np.array(a) - n, np.array(a) + n, np.array(b) + n, np.array(b) - n], (G, G), a[0] > 0.3, C_GLOSS)
    pieces(out, K, sk, lo)
    ground(out, K["track"] / 2 + K["tire"] / 2 - 0.27, K["rings"][2].r[0] + 0.42, K["rings"][2].f[0] - 0.42)
    for y in K["axles"]:
        wheel(out, K["track"] / 2, y, K["wheel"], K["tire"], K["rim"], lo, K["wheels"])
        # the lining of its arch: a turned-in lip in the body's color, then the dark
        R = K["arch"]; n = 7 if lo else 10; a0 = math.asin(min(1.0, (K["wheel"] - K["foot"]) / R)) + 0.02
        arc = [(y + R * math.cos(a), K["wheel"] + R * math.sin(a)) for a in np.linspace(-a0, math.pi + a0, n + 1)]
        u = np.array([side_x(y_, z_, sk) for y_, z_ in arc])
        rim = [(x - 0.002, y_, z_) for x, (y_, z_) in zip(u, arc)]; lip = [(x - 0.030, y_, z_) for x, (y_, z_) in zip(u, arc)]
        deep = [(K["track"] / 2 - K["tire"] / 2 - 0.10, y_, z_) for y_, z_ in arc]
        out.net([rim, lip, deep], [K.get("lip", C_PAINT), C_DARK], both=True, deg=40)
        out.add(deep, [tuple(range(n + 1))], C_DARK, both=True)
    return np.vstack(out.rows)


def ground(out, half, back, front):
    """The dark road under a car, from a foot in on every side: one flat face, 22 mm up (tools/check-drive.gd takes what lies under 20 for a tire). Its UV holds
    half its width (+ 50) and half its length (+ 4, as the game has it), from which the shader knows how far in a point lies."""
    out.add([(-half, back, 0.022), (half, back, 0.022), (half, front, 0.022), (-half, front, 0.022)], [(0, 1, 2, 3)], C_GROUND)
    out.rows[-1][:, 10:12] = ground_uv(half, back, front)


def ground_uv(half, back, front): return 50.0 + half, -3.0 - (front - back) / 2


def GLASS_OF(K):
    """the glass's color says where the headrests are, which the shader paints behind it (life_vehicle.gdshaderinc see_through): the front
    ones' place (y), the back ones' (None: a wall behind the front seats), and their height"""
    front, back, up = K["cabin"]
    return (0.5 - front / 4, 0.0 if back is None else 0.5 - back / 4, up / 2.5, 0.75)


def side_x(y, z, sk):
    """the skin's half width at a place on the side"""
    sh = sk.sh; u = np.linspace(0.12, 0.90, 260); best = (9.0, 0.0)
    for b in range(sh.K - 3):
        for t in np.linspace(0, 1, 7):
            p = sh.at(u, np.full(260, t), np.full(260, b)); d = np.hypot(p[:, 1] - y, p[:, 2] - z); i = int(np.argmin(d))
            if d[i] < best[0]: best = (d[i], p[i, 0])
    return best[1]


def rows_to_game(r):
    """as the game's file has it: y up, the nose to -z, its faces wound the other way round"""
    q = r.reshape(-1, 3, 12)[:, [0, 2, 1]].reshape(-1, 12).copy()
    q[np.abs(q[:, 0]) < 1e-5, 0] = 0.0            # (the two halves meet on the middle line itself, or the copies for afar part there)
    return np.stack([q[:, 0], q[:, 2], -q[:, 1], q[:, 3], q[:, 5], -q[:, 4], q[:, 6], q[:, 7], q[:, 8], q[:, 9], q[:, 10], 1.0 - q[:, 11]], -1)


# ------------------------------------------------------------------ the fleet

def arch_flare(K):
    """the sides stand out a little round each wheel"""
    def f(q):
        out = np.zeros(len(q.x))
        for y in K["axles"]:
            d = np.hypot(q.y - y, q.z - K["wheel"]) - K["arch"]
            out = np.maximum(out, K.get("proud", 0.014) * np.clip(1 - d / K.get("flare", 0.05), 0, 1))
        return out * (q.x > 0.5)
    return f


def sedan():
    """a mid-size sedan: 4.86 x 1.82 x 1.46 m, wheelbase 2.83"""
    K = {"axles": (1.475, -1.355), "wheel": 0.33, "arch": 0.383, "track": 1.59, "tire": 0.215, "rim": 0.222, "foot": 0.20, "pane": 0.86, "wheels": "twin"}
    K["rings"] = [
        Ring((-2.33, -1.62, 2.9), (2.30, 1.62, 3.0), [(-2.3, 0.77), (-1.3, 0.80), (0, 0.805), (1.4, 0.80), (2.3, 0.77)], [(-2.33, 0.27), (-1.9, 0.24), (-1.0, 0.20), (1.0, 0.19), (1.9, 0.185), (2.3, 0.20)]),
        Ring((-2.405, -1.62, 2.9), (2.39, 1.60, 3.1), [(-2.4, 0.86), (-1.3, 0.875), (0, 0.868), (1.4, 0.875), (2.4, 0.85)], [(-2.4, 0.37), (-1.9, 0.33), (-1.0, 0.285), (1.0, 0.275), (1.9, 0.29), (2.39, 0.31)]),
        Ring((-2.43, -1.58, 2.9), (2.43, 1.58, 3.1), [(-2.4, 0.875), (-1.3, 0.90), (0, 0.892), (1.4, 0.90), (2.4, 0.87)], [(-2.43, 0.57), (-1.9, 0.52), (-1.0, 0.455), (1.0, 0.44), (1.9, 0.47), (2.43, 0.50)]),
        Ring((-2.385, -1.52, 2.8), (2.40, 1.52, 3.0), [(-2.4, 0.865), (-1.3, 0.908), (0, 0.908), (1.4, 0.905), (2.4, 0.86)], [(-2.385, 0.875), (-1.9, 0.895), (-1.0, 0.875), (0.0, 0.85), (1.0, 0.825), (1.7, 0.785), (2.1, 0.735), (2.40, 0.69)]),
        Ring((-2.305, -1.48, 2.9), (2.30, 1.45, 2.9), [(-2.3, 0.82), (-1.3, 0.875), (0, 0.885), (0.8, 0.882), (1.5, 0.87), (2.3, 0.83)], [(-2.305, 1.085), (-1.9, 1.055), (-1.3, 1.00), (0.0, 0.952), (0.8, 0.935), (1.5, 0.905), (2.0, 0.857), (2.30, 0.80)]),
        Ring((-1.74, -1.22, 2.8), (1.12, 0.62, 2.7), [(-1.2, 0.80), (0, 0.833), (0.62, 0.83)], [(-1.74, 1.088), (-1.3, 1.032), (0.0, 0.968), (0.6, 0.955), (0.95, 0.978), (1.12, 0.998)]),
        Ring((-0.94, -0.60, 3.0), (0.33, 0.02, 3.2), [(-0.8, 0.585), (-0.3, 0.632), (0.05, 0.625)], [(-0.94, 1.385), (-0.7, 1.355), (-0.3, 1.375), (0.0, 1.368), (0.2, 1.375), (0.33, 1.40)]),
        Ring((-0.80, -0.50, 3.0), (0.20, -0.08, 3.2), [(-0.7, 0.50), (-0.3, 0.545), (0.0, 0.54)], [(-0.80, 1.42), (-0.5, 1.418), (-0.2, 1.425), (0.1, 1.425), (0.20, 1.43)])]
    K["cabin"] = (-0.28, -1.12, 1.125)
    K["swell"] = [[(0, 0.006), (1, 0.006)], [(0, 0.008), (UR, -0.006), (UF, -0.006), (1, 0.008)], [(0, -0.004), (UR, 0.010), (UF, 0.010), (1, 0.006)],
                  [(0, 0.004), (UR, 0.006), (UF, 0.006), (1, 0.006)], [(0, 0.012), (UR, 0.010), (UF, 0.012), (0.85, 0.035), (1, 0.040)],
                  [(0, 0.035), (UR, 0.014), (UF, 0.014), (1, 0.035)], [(0, 0.006), (UR, 0.014), (UF, 0.014), (1, 0.006)]]
    K["spine"] = [(-0.80, 1.432), (-0.4, 1.455), (-0.1, 1.458), (0.20, 1.440)]
    K["rows"] = [1, 1, 2, 2, 3, 2, 1, 2]; K["rows_lo"] = [1, 1, 1, 1, 2, 2, 1, 1]
    K["dents"] = lambda K: (arch_flare(K),)
    K["crease"] = lambda k, u: k == 1 or k == 2 and UR * 0.7 < u < UF + 0.1 or k == 3 or k == 4 and (u > UF + 0.08 or u < UR * 0.6)
    K["screen"] = [(-1, 0.03), (0.80, 0.03), (0.545, 0.83), (-1, 0.83)]
    K["back"] = [(-1, 0.03), (0.70, 0.03), (0.515, 0.83), (-1, 0.83)]
    K["windows"] = [(0.80, 0.972, 0.01), (-1.36, 1.055, 0.02), (-1.48, 1.085, 0.015), (-1.02, 1.300, 0.10), (-0.72, 1.345, 0.2), (-0.2, 1.352, 0.3), (0.10, 1.338, 0.1)]
    K["posts"] = [((-0.13, 0.975), (-0.165, 1.353), 0.045), ((-1.05, 1.030), (-1.02, 1.300), 0.016)]
    plate = [(-1, 0.790), (0.215, 0.790, 0.03), (0.255, 0.958, 0.03), (-1, 0.958)]
    lamp = [(0.44, 0.690), (0.43, 0.772), (0.70, 0.806), (0.95, 0.838), (1.24, 0.872), (1.33, 0.868), (1.12, 0.790), (0.88, 0.728), (0.64, 0.697)]
    tail = [(0.36, 0.922), (0.36, 0.978), (0.62, 1.000), (0.88, 1.030), (1.12, 1.006), (1.21, 0.985), (1.02, 0.905), (0.86, 0.868), (0.62, 0.893)]
    dish = outline(plate, 0.0, 3)
    K["dents"] = lambda K: (arch_flare(K), lambda q: np.where((q.u < 0.2) & (q.b >= 2) & (q.b <= 3), -0.020 * np.clip(-inside(dish, q.sr, q.z) / 0.016, 0, 1), 0.0))
    K["marks"] = [
        ("lamp", NOSE, lamp, 0.006, (2, 3), True),
        ("grille", NOSE, [(-1, 0.460), (0.34, 0.467), (0.43, 0.640), (0.395, 0.742), (-1, 0.742)], 0.02, (1, 3), True),
        ("intake", NOSE, [(-1, 0.225), (0.62, 0.235), (0.56, 0.335), (-1, 0.335)], 0.02, (0, 1), True),
        ("pocket", NOSE, [(0.72, 0.362), (1.00, 0.398), (1.04, 0.505), (0.80, 0.452)], 0, (1, 2), False),
        ("tail", TAIL_, tail, 0.008, (2, 3), True),
        ("dish", TAIL_, plate, 0, (2, 3), False),
        ("dish in", TAIL_, [(-1, 0.806), (0.203, 0.806, 0.02), (0.236, 0.942, 0.02), (-1, 0.942)], 0, (2, 3), False),
        ("diffuser", TAIL_, [(-1, 0), (-1, 0.395), (0.56, 0.395), (0.68, 0.330), (0.80, 0)], 0.02, (0, 1), True)]
    K["colors"] = [("lamp", C_LAMPBOX), ("grille", C_BLACK), ("intake", C_BLACK), ("pocket", C_BLACK), ("tail", C_TAIL), ("diffuser", C_BLACK)]
    K["patches"] = [
        (NOSE, [(0.455, 0.698), (0.452, 0.714), (0.68, 0.722), (1.02, 0.786), (1.24, 0.862), (1.25, 0.850), (1.03, 0.770), (0.69, 0.706)], (2, 3), C_LENS),
        (NOSE, [(0.50, 0.731), (0.50, 0.768), (0.63, 0.784), (0.63, 0.738)], (2, 3), C_EYE), (NOSE, [(0.68, 0.745), (0.68, 0.791), (0.82, 0.808), (0.82, 0.762)], (2, 3), C_EYE),
        (TAIL_, [(0.58, 0.948), (0.58, 0.967), (0.87, 1.008), (1.12, 0.985), (0.87, 0.978)], (2, 3), C_TAIL2),
        (TAIL_, [(0.60, 0.903), (0.60, 0.934), (0.82, 0.918), (0.84, 0.880)], (2, 3), C_CLEAR),
        (TAIL_, [(0.68, 0.470), (0.90, 0.482), (0.90, 0.506), (0.68, 0.494)], (1, 2), C_TAIL)]
    K["gaps"] = [
        (SIDE, [(0.975, 0.305), (0.965, 0.62), (0.90, 0.95), (0.84, 1.3), (-0.135, 1.3), (-0.135, 0.305)], 0.03, (1, 4), (0.2, 0.92)),
        (SIDE, [(-0.135, 0.305), (-0.135, 1.3), (-1.40, 1.3), (-1.36, 1.02), (-1.27, 0.86), (-1.02, 0.72), (-0.90, 0.56), (-0.875, 0.305)], 0.03, (1, 4), (0.1, 0.8)),
        (TAIL_, [(-1, 0.752), (0.56, 0.752), (0.585, 0.90), (0.605, 1.3), (-1, 1.3)], 0.0, (2, 3), (0, 0.3)),
        (TOP, [(-1, -2.7), (0.565, -2.7), (0.580, -2.195), (0.64, -1.95), (0.67, -1.50), (-1, -1.50)], 0.0, (4, 4), (0, 0.3)),
        (TAIL_, [(-1, 0.752), (0.56, 0.752), (0.5845, 0.8970), (0.62, 0.893), (0.86, 0.868), (1.30, 0.670), (1.6, 0.54), (1.6, 0), (-1, 0)], 0.0, (0, 2), (0, 0.4)),
        (TOP, [(-1, 3), (0.585, 3), (0.595, 2.175), (0.70, 1.90), (0.755, 1.50), (0.765, 1.10), (0.74, 0.85), (-1, 0.85)], 0.0, (4, 4), (0.6, 1)),
        (NOSE, [(-1, 0.786), (0, 0.786), (0.43, 0.793), (0.545, 0.800), (0.580, 0.808), (0.596, 0.826), (0.598, 2), (-1, 2)], 0.0, (3, 3), (0.6, 1)),
        (NOSE, onto([(-1, 0), (1.6, 0), (1.6, 0.600), (1.28, 0.645), (1.13, 0.787), (0.88, 0.725), (0.64, 0.694), (0.43, 0.687), (0.425, 0.755), (-1, 0.755)], lamp), 0.0, (0, 3), (0.6, 1))]
    K["flap"] = (SIDE, [(-1.575, 0.800), (-1.590, 0.965), (-1.760, 0.970), (-1.745, 0.805)], 0.03, (2, 4), (0.05, 0.5))
    K["cowl"] = (1.15, 0.055)
    K["kit"] = {"mirror": (0.872, 0.735, 0.945, 1.0), "plate back": (0, -2.374, 0.874, 10), "plate front": (0, 2.452, 0.520), "handles": ((-0.03, 0.838), (-1.12, 0.862)),
                "bars": (((0.510, 0.352), (0.575, 0.388), (0.640, 0.425), (0.705, 0.406)), 2.420, 0.045), "stop": (5, 0.895, 0.93, 0.045), "fin": (-0.66, 1.446), "pipe": (0.52, -2.345, 0.318)}
    return K


def pieces(out, K, sk, lo):
    """what stands on the skin: K["kit"] says where"""
    sh = sk.sh; kit = K["kit"]
    x, y, z, size = kit["mirror"]; mirrors(out, x, y, z, lo, size, kit.get("mirror rgba", C_PAINT))
    plate(out, kit["plate back"][:3], kit["plate back"][3] if len(kit["plate back"]) > 3 else 0, False, lo)
    plate(out, kit["plate front"], 2, True, lo)
    if "rails" in kit: rails(out, *kit["rails"], lo)
    if "sign" in kit: sign(out, *kit["sign"], lo)
    for a in kit.get("letters", ()): door_letters(out, sk, *a)
    if lo: return
    for y, z in kit["handles"]: handle(out, side_x(y, z, sk), y, z, kit.get("handle", 0.20))
    bars(out, *kit["bars"])
    wipers(out, sh, 5)
    if "stop" in kit: brake_light(out, sh, *kit["stop"])
    if "fin" in kit: fin(out, *kit["fin"])
    if "pipe" in kit: pipe(out, *kit["pipe"])


def pipe(out, x, y, z):
    """a tail pipe's tip each side: steel, dark in it"""
    oval = [(x + 0.052 * math.cos(a), z + 0.026 * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 7)[:-1]]
    out.net([[(a, y + d, b) for a, b in oval] for d in (0.12, 0.0)], (0.33, 0.335, 0.345, 0.0), True, both=True, deg=60)
    out.add([(a, y + 0.012, b) for a, b in oval], [tuple(range(6))], C_DARK, both=True)


def mirrors(out, x, y, z, lo, size=1.0, color=C_PAINT):
    k = size
    sec = []
    for dx, w, h, yo, zo in ((0.035, 0.045, 0.043, 0.0, 0.058), (0.070, 0.060, 0.058, 0.0, 0.067), (0.148, 0.064, 0.066, -0.006, 0.071), (0.189, 0.054, 0.056, -0.013, 0.072), (0.210, 0.029, 0.033, -0.021, 0.072)):
        # (its back is flat, its front round)
        sec.append([(x + dx * k, y + yo + (a * w) * k, z + (zo + b * h) * k) for a, b in ((-1, -0.70), (-1, 0.70), (-0.80, 0.95), (-0.25, 1), (0.40, 0.86), (0.86, 0.47), (1, 0.0), (0.84, -0.52), (0.35, -0.90), (-0.60, -1))])
    if lo: sec = [sec[0], sec[2], sec[4]]
    n = len(sec[0])
    out.net(sec, color, True, both=True, deg=50, flip=False)
    out.add(sec[0], [tuple(range(n))[::-1]], color, both=True); out.add(sec[-1], [tuple(range(n))], color, both=True)
    gx = [(x + dx * k, y - 0.0665 * k + (-0.004 if dx < 0.18 else -0.008), z + dz * k) for dx, dz in ((0.055, 0.025), (0.17, 0.018), (0.185, 0.06), (0.17, 0.118), (0.055, 0.103))]
    out.add(gx, [(0, 1, 2, 3, 4)[::-1], (0, 1, 2, 3, 4)][:1], C_GLASS2, both=True)
    out.box((x + 0.020 * k, y + 0.01, z + 0.022), (0.10 * k, 0.075 * k, 0.040 * k), C_BLACK, both=True)


C_GLASS2 = (0.0, 0.0, 0.0, 0.75)


def handle(out, x, y, z, long=0.20):
    sec = []
    for dy, h, o in ((-0.5, 0.012, 0.002), (-0.38, 0.017, 0.026), (0.38, 0.015, 0.026), (0.5, 0.010, 0.002)):
        sec.append([(x + 0.002, y + dy * long, z - h), (x + o, y + dy * long, z - h * 0.6), (x + o * 0.92, y + dy * long, z + h * 0.7), (x - 0.006, y + dy * long, z + h)])
    out.net(sec, C_PAINT, both=True, deg=40, flip=True)


# Letters (drawn by the shader, life_vehicle.gdshaderinc `letters`): UV.x says which and how far across, metres, as the reader sees it, UV.y how far up
T_PLATE, T_NUMBER, T_TAXI = 20.0, 30.0, 40.0


def lettered(out, pts, code, across, rgba, both=False):
    """four corners that carry letters: their middle is the letters' middle, `across` the reader's right"""
    p = np.array(pts, float); m = p.mean(0); n = np.cross(p[1] - p[0], p[2] - p[0]); n /= np.linalg.norm(n); e = np.array(across, float); rows = []
    for v in ((0, 1, 2), (0, 2, 3)):
        for k in v:
            d = p[k] - m; x = d @ e; up = math.copysign(np.linalg.norm(d - x * e), d[2])
            rows.append([*p[k], *n, *rgba, code + x, -1.0 - up])
    rows = np.array(rows); out.rows.append(rows)
    if both:
        other = mirror(rows).copy(); other[:, 10] = 2 * code - other[:, 10]; out.rows.append(other)


def plate(out, at, tilt, front, lo):
    """a New York plate, 12 by 6 inches, in a dark holder"""
    x, y, z = at; w, h = 0.1525, 0.076; t = math.radians(tilt); s = 1 if front else -1
    p = lambda a, b, o: (x - s * a, y + s * o - b * math.sin(t) * s, z + b * math.cos(t))
    box = ((-w, -h), (w, -h), (w, h), (-w, h))
    lettered(out, [p(a, b, 0.004) for a, b in box], T_PLATE, (-s, 0, 0), C_PLATE)
    frame = [(a + math.copysign(0.011, a), b + math.copysign(0.011, b)) for a, b in box]
    out.add([p(a, b, 0.0) for a, b in frame], [(0, 1, 2, 3)], C_BLACK, 20)
    if front: out.net([[p(a, b, o) for a, b in frame] for o in (0.0, -0.05)], C_BLACK, True, deg=20)


def wipers(out, sh, b):
    for u0, u1, side, t0, t1 in ((0.985, 0.86, 1, 0.045, 0.060), (0.975, 0.84, -1, 0.045, 0.060)):
        u = np.linspace(u0, u1, 4); t = np.linspace(t0, t1, 4); k = np.full(4, b)
        p = sh.at(u, t, k) + sh.normal(u, t, k) * 0.014; p[:, 0] *= side
        out.rod(p, 0.011, C_BLACK, 4, flat=0.9)


def fin(out, y, z):
    sec = [[(w * a, y + dy * (1 - 0.0 * b) - 0.05 * b, z + b * h) for a, b in ((-1, 0), (-0.55, 0.7), (0, 1), (0.55, 0.7), (1, 0))] for dy, w, h in ((0.09, 0.004, 0.004), (0.02, 0.020, 0.034), (-0.05, 0.022, 0.058), (-0.075, 0.016, 0.050))]
    out.net(sec, C_PAINT, deg=50)
    out.add(sec[-1], [(0, 1, 2, 3, 4)], C_PAINT, 30)


def suv():
    """a compact SUV: 4.68 x 1.9 x 1.73 m and its rails, wheelbase 2.70; black plastic round the wheels and along the sills"""
    K = {"axles": (1.425, -1.275), "wheel": 0.37, "arch": 0.43, "track": 1.66, "tire": 0.235, "rim": 0.25, "foot": 0.27, "pane": 0.84, "wheels": "five", "clad": True, "lip": C_PLASTIC, "proud": 0.018, "flare": 0.055}
    K["rings"] = [
        Ring((-2.22, -1.62, 3.0), (2.24, 1.64, 3.0), [(-2.2, 0.80), (-1.3, 0.83), (0, 0.835), (1.4, 0.83), (2.2, 0.80)], [(-2.22, 0.40), (-1.9, 0.35), (-1.0, 0.27), (1.0, 0.26), (1.9, 0.28), (2.24, 0.33)]),
        Ring((-2.33, -1.62, 3.0), (2.33, 1.62, 3.1), [(-2.3, 0.89), (-1.3, 0.915), (0, 0.905), (1.4, 0.915), (2.3, 0.88)], [(-2.33, 0.53), (-1.9, 0.47), (-1.0, 0.38), (1.0, 0.37), (1.9, 0.40), (2.33, 0.44)]),
        Ring((-2.35, -1.58, 3.0), (2.372, 1.60, 3.1), [(-2.35, 0.905), (-1.3, 0.935), (0, 0.925), (1.4, 0.935), (2.37, 0.90)], [(-2.35, 0.72), (-1.9, 0.68), (-1.0, 0.61), (1.0, 0.59), (1.9, 0.61), (2.37, 0.65)]),
        Ring((-2.335, -1.54, 2.9), (2.35, 1.54, 3.1), [(-2.33, 0.895), (-1.3, 0.942), (0, 0.942), (1.4, 0.940), (2.34, 0.89)], [(-2.335, 1.01), (-1.9, 1.015), (-1.0, 1.00), (0, 0.98), (1.0, 0.965), (1.7, 0.935), (2.1, 0.895), (2.35, 0.855)]),
        Ring((-2.29, -1.50, 3.0), (2.27, 1.48, 3.0), [(-2.29, 0.865), (-1.3, 0.908), (0, 0.918), (0.8, 0.915), (1.5, 0.905), (2.26, 0.865)], [(-2.29, 1.125), (-1.9, 1.12), (-1.3, 1.10), (0, 1.07), (0.8, 1.055), (1.5, 1.035), (2.0, 1.00), (2.27, 0.955)]),
        Ring((-2.262, -1.60, 3.2), (1.13, 0.62, 2.7), [(-2.2, 0.845), (-1.2, 0.878), (0, 0.888), (0.62, 0.884)], [(-2.262, 1.145), (-1.3, 1.125), (0, 1.09), (0.6, 1.08), (0.95, 1.10), (1.13, 1.118)]),
        Ring((-2.035, -1.45, 3.4), (0.45, 0.10, 3.2), [(-1.95, 0.685), (-1.2, 0.725), (-0.3, 0.74), (0.1, 0.725)], [(-2.035, 1.595), (-1.5, 1.625), (-0.7, 1.650), (0, 1.640), (0.25, 1.628), (0.45, 1.610)]),
        Ring((-2.11, -1.35, 3.4), (0.33, 0.02, 3.2), [(-2.0, 0.61), (-1.2, 0.65), (-0.3, 0.665), (0, 0.655)], [(-2.11, 1.645), (-1.5, 1.685), (-0.7, 1.705), (0, 1.698), (0.2, 1.688), (0.33, 1.672)])]
    K["cabin"] = (-0.24, -1.10, 1.345)
    K["swell"] = [[(0, 0.006), (1, 0.006)], [(0, 0.008), (UR, -0.006), (UF, -0.006), (1, 0.008)], [(0, 0.010), (UR, 0.012), (UF, 0.012), (1, 0.006)],
                  [(0, 0.004), (UR, 0.006), (UF, 0.006), (1, 0.006)], [(0, 0.004), (UR, 0.006), (UF, 0.010), (0.85, 0.030), (1, 0.032)],
                  [(0, 0.014), (UR, 0.014), (UF, 0.014), (1, 0.035)], [(0, 0.0), (UR, 0.014), (UF, 0.014), (1, 0.006)]]
    K["spine"] = [(-2.11, 1.655), (-1.4, 1.705), (-0.7, 1.728), (0, 1.722), (0.33, 1.690)]
    K["rows"] = [1, 1, 2, 2, 2, 2, 1, 2]; K["rows_lo"] = [1, 1, 1, 1, 1, 2, 1, 1]
    K["crease"] = lambda k, u: k == 1 or k == 2 and UR * 0.7 < u < UF + 0.1 or k == 3 or k == 4 and (u > UF + 0.08 or u < UR * 0.6) or k == 7 and u < UR * 0.8
    K["screen"] = [(-1, 0.03), (0.855, 0.03), (0.66, 0.80), (-1, 0.80)]
    K["back"] = [(-1, 0.08), (0.70, 0.08), (0.64, 0.74), (-1, 0.74)]
    K["windows"] = [(0.80, 1.100, 0.01), (-1.84, 1.155, 0.05), (-2.00, 1.40, 0.08), (-1.90, 1.545, 0.05), (-0.7, 1.605, 0.3), (-0.1, 1.600, 0.3), (0.20, 1.580, 0.06)]
    K["posts"] = [((-0.12, 1.105), (-0.155, 1.604), 0.045), ((-1.17, 1.140), (-1.23, 1.580), 0.05)]
    lamp = [(0.50, 0.800), (0.48, 0.868), (0.72, 0.905), (1.00, 0.935), (1.32, 0.962), (1.36, 0.955), (1.16, 0.885), (0.94, 0.835), (0.72, 0.808)]
    tail = [(0.46, 0.965), (0.46, 1.025), (0.68, 1.045), (0.92, 1.110), (1.18, 1.100), (1.30, 1.085), (1.14, 0.985), (0.98, 0.925), (0.76, 0.940)]
    K["dents"] = lambda K: (arch_flare(K),)
    K["marks"] = [
        ("lamp", NOSE, lamp, 0.006, (2, 3), True),
        ("grille", NOSE, [(-1, 0.580), (0.38, 0.590), (0.50, 0.735), (0.44, 0.875), (-1, 0.875)], 0.03, (1, 3), True),
        ("intake", NOSE, [(-1, 0.335), (0.60, 0.345), (0.52, 0.470), (-1, 0.470)], 0.02, (0, 2), True),
        ("pocket", NOSE, [(0.78, 0.500), (1.04, 0.535), (1.06, 0.660), (0.90, 0.625)], 0.01, (1, 2), False),
        ("tail", TAIL_, tail, 0.01, (2, 3), True),
        ("valance", TAIL_, [(-1, 0), (-1, 0.560), (0.98, 0.560), (1.25, 0.520), (2, 0.50), (2, 0)], 0.0, (0, 1), True)]
    K["colors"] = [("lamp", C_LAMPBOX), ("grille", C_BLACK), ("intake", C_BLACK), ("pocket", C_BLACK), ("tail", C_TAIL), ("valance", C_PLASTIC), ("flare", C_PLASTIC)]
    K["skin"] = lambda m, i: C_PLASTIC if m.b[i] == 0 else C_PAINT
    K["patches"] = [
        (NOSE, [(0.515, 0.810), (0.510, 0.828), (0.72, 0.836), (0.96, 0.866), (1.20, 0.920), (1.22, 0.908), (0.97, 0.848), (0.73, 0.818)], (2, 3), C_LENS),
        (NOSE, [(0.55, 0.840), (0.55, 0.866), (0.70, 0.888), (0.70, 0.852)], (2, 3), C_EYE), (NOSE, [(0.75, 0.858), (0.75, 0.894), (0.92, 0.916), (0.92, 0.884)], (2, 3), C_EYE),
        (TAIL_, [(0.60, 0.985), (0.60, 1.005), (0.94, 1.070), (1.20, 1.070), (0.94, 1.040)], (2, 3), C_TAIL2),
        (TAIL_, [(0.66, 0.955), (0.66, 0.985), (0.88, 0.975), (0.90, 0.940)], (2, 3), C_CLEAR),
        (TAIL_, [(0.66, 0.600), (0.92, 0.608), (0.92, 0.632), (0.66, 0.624)], (1, 2), C_TAIL)]
    K["gaps"] = [
        (SIDE, [(0.94, 0.395), (0.935, 0.75), (0.88, 1.08), (0.84, 1.5), (-0.125, 1.5), (-0.125, 0.395)], 0.03, (1, 4), (0.2, 0.92)),
        (SIDE, [(-0.125, 0.395), (-0.125, 1.5), (-1.20, 1.5), (-1.17, 1.10), (-1.07, 0.95), (-0.88, 0.80), (-0.79, 0.62), (-0.775, 0.395)], 0.03, (1, 4), (0.1, 0.8)),
        (TAIL_, [(-1, 0.700), (0.68, 0.700), (0.71, 0.82), (0.72, 2), (-1, 2)], 0.0, (2, 4), (0, 0.3)),
        (TAIL_, [(-1, 0.700), (0.68, 0.700), (0.71, 0.82), (0.7111, 0.9441), (0.76, 0.940), (0.98, 0.925), (1.28, 0.82), (1.6, 0.72), (1.6, 0), (-1, 0)], 0.0, (0, 2), (0, 0.4)),
        (TOP, [(-1, 3), (0.60, 3), (0.62, 2.17), (0.74, 1.95), (0.805, 1.50), (0.815, 1.10), (0.80, 0.85), (-1, 0.85)], 0.0, (4, 4), (0.6, 1)),
        (NOSE, [(-1, 0.925), (0, 0.925), (0.48, 0.930), (0.575, 0.937), (0.612, 0.950), (0.628, 0.976), (0.630, 2), (-1, 2)], 0.0, (3, 3), (0.6, 1)),
        (NOSE, onto([(-1, 0), (1.7, 0), (1.7, 0.700), (1.38, 0.760), (1.18, 0.880), (0.95, 0.831), (0.72, 0.804), (0.49, 0.796), (0.47, 0.895), (-1, 0.895)], lamp), 0.0, (0, 3), (0.6, 1))]
    K["flap"] = (SIDE, [(-1.640, 0.900), (-1.650, 1.065), (-1.820, 1.070), (-1.810, 0.905)], 0.03, (2, 4), (0.05, 0.5))
    K["cowl"] = (1.10, 0.055)
    K["kit"] = {"mirror": (0.905, 0.72, 1.060, 1.12), "plate back": (0, -2.358, 0.840), "plate front": (0, 2.392, 0.560), "handles": ((-0.02, 0.965), (-1.02, 0.985)), "handle": 0.22,
                "bars": (((0.640, 0.43), (0.725, 0.492), (0.810, 0.470)), 2.372, 0.055), "stop": (5, 0.945, 0.975, 0.045), "fin": (-1.55, 1.690), "rails": (0.625, (-1.72, -0.02), 1.688)}
    return K


def bars(out, rows, y, drop):
    """a grille's bars: (height, how far to the side), following a nose that is `drop` further back at the grille's sides"""
    for z, w in rows:
        w -= 0.012
        row = lambda dy, dz: [(x * w, y + dy - drop * x * x, z + dz) for x in (-1, -0.5, 0, 0.5, 1)]
        out.net([row(-0.02, 0.012), row(0.008, 0.008), row(0.008, -0.008)], (0.10, 0.10, 0.105, 0.0), deg=30)


def brake_light(out, sh, b, t0, t1, u):
    a = [(sh.at([v], [t], [b]) + sh.normal([v], [t], [b]) * 0.004)[0] for t in (t0, t1) for v in (0, u)]
    out.add([a[0], a[1], a[3], a[2]], [(0, 1, 2, 3)], C_TAIL, both=True)


def rails(out, x, ys, z, lo):
    """a roof rail each side on two feet"""
    a, b = ys
    out.rod([(x + 0.015, a, z - 0.03), (x, a + 0.10, z + 0.032), (x - 0.005, (a + b) / 2, z + 0.052), (x, b - 0.12, z + 0.032), (x + 0.012, b, z - 0.035)], 0.014, C_PLASTIC, 3 if lo else 4, both=True)


def sign(out, y, z, lo):
    """a cab's light: a white box on a dark foot with the cab's number before and behind, its two ends amber. (UV.x 70 says so to the shaders,
    which fold it away on the same body in any other paint: a family's people carrier)"""
    first = len(out.rows)
    out.box((0, y, z + 0.012), (0.36, 0.14, 0.05), C_BLACK)
    out.box((0, y, z + 0.100), (0.34, 0.130, 0.130), C_PLATE, chamfer=0.0 if lo else 0.012)
    out.box((0.215, y, z + 0.096), (0.09, 0.120, 0.116), C_AMBER, both=True, chamfer=0.0 if lo else 0.012)
    for r in out.rows[first:]: r[:, 10] = 70.0
    for s in (1, -1): lettered(out, [(-s * a, y + s * 0.067, z + 0.100 + b) for a, b in ((-0.158, -0.052), (0.158, -0.052), (0.158, 0.052), (-0.158, 0.052))], T_NUMBER, (-s, 0, 0), C_PLATE)


def door_letters(out, sk, code, y, z, w, h):
    """letters on the doors, each side: a thin piece of the door's own paint that carries them"""
    box = ((-w, -h), (w, -h), (w, h), (-w, h))
    lettered(out, [(side_x(y + a, z + b, sk) + 0.006, y + a, z + b) for a, b in box], code, (0, 1, 0), C_PAINT, True)


def cab():
    """a yellow cab, a people carrier: 5.0 x 1.95 x 1.78 m and its roof light, wheelbase 3.0"""
    K = {"axles": (1.55, -1.45), "wheel": 0.34, "arch": 0.393, "track": 1.71, "tire": 0.22, "rim": 0.222, "foot": 0.22, "pane": 1.03, "wheels": "cover"}
    K["rings"] = [
        Ring((-2.38, -1.80, 3.0), (2.42, 1.76, 3.0), [(-2.3, 0.83), (-1.45, 0.86), (0, 0.865), (1.55, 0.86), (2.4, 0.82)], [(-2.38, 0.34), (-2.0, 0.28), (-1.0, 0.21), (1.0, 0.20), (2.0, 0.21), (2.42, 0.24)]),
        Ring((-2.47, -1.80, 3.0), (2.50, 1.74, 3.1), [(-2.45, 0.925), (-1.45, 0.95), (0, 0.94), (1.55, 0.95), (2.5, 0.91)], [(-2.47, 0.46), (-2.0, 0.40), (-1.0, 0.32), (1.0, 0.31), (2.0, 0.33), (2.5, 0.36)]),
        Ring((-2.50, -1.76, 3.0), (2.535, 1.72, 3.1), [(-2.5, 0.935), (-1.45, 0.962), (0, 0.955), (1.55, 0.962), (2.53, 0.925)], [(-2.5, 0.68), (-2.0, 0.63), (-1.0, 0.55), (1.0, 0.53), (2.0, 0.55), (2.53, 0.58)]),
        Ring((-2.485, -1.74, 3.0), (2.50, 1.64, 3.0), [(-2.48, 0.925), (-1.45, 0.968), (0, 0.970), (1.55, 0.966), (2.5, 0.91)], [(-2.485, 0.965), (-2.0, 0.955), (-1.0, 0.935), (0, 0.918), (1.0, 0.902), (1.8, 0.872), (2.2, 0.835), (2.5, 0.790)]),
        Ring((-2.45, -1.72, 3.1), (2.40, 1.56, 3.0), [(-2.45, 0.90), (-1.45, 0.940), (0, 0.948), (1.0, 0.942), (1.7, 0.925), (2.4, 0.875)], [(-2.45, 1.09), (-2.0, 1.075), (-1.3, 1.055), (0, 1.02), (1.0, 1.002), (1.6, 0.985), (2.1, 0.948), (2.4, 0.900)]),
        Ring((-2.425, -1.76, 3.3), (1.62, 1.00, 2.7), [(-2.4, 0.88), (-1.3, 0.910), (0, 0.918), (1.0, 0.905)], [(-2.425, 1.11), (-1.3, 1.075), (0, 1.04), (1.0, 1.025), (1.35, 1.036), (1.62, 1.050)]),
        Ring((-2.26, -1.64, 3.4), (0.78, 0.40, 3.2), [(-2.2, 0.73), (-1.3, 0.775), (-0.3, 0.785), (0.4, 0.765)], [(-2.26, 1.655), (-1.5, 1.690), (-0.7, 1.705), (0, 1.700), (0.5, 1.682), (0.78, 1.660)]),
        Ring((-2.33, -1.54, 3.4), (0.65, 0.30, 3.2), [(-2.2, 0.655), (-1.3, 0.70), (-0.3, 0.71), (0.3, 0.695)], [(-2.33, 1.700), (-1.5, 1.745), (-0.7, 1.757), (0, 1.754), (0.4, 1.744), (0.65, 1.722)])]
    K["cabin"] = (-0.04, -0.98, 1.270)
    K["swell"] = [[(0, 0.006), (1, 0.006)], [(0, 0.008), (UR, -0.006), (UF, -0.006), (1, 0.008)], [(0, 0.008), (UR, 0.012), (UF, 0.012), (1, 0.006)],
                  [(0, 0.004), (UR, 0.006), (UF, 0.006), (1, 0.006)], [(0, 0.004), (UR, 0.006), (UF, 0.010), (0.85, 0.030), (1, 0.032)],
                  [(0, 0.014), (UR, 0.016), (UF, 0.016), (1, 0.040)], [(0, 0.0), (UR, 0.014), (UF, 0.014), (1, 0.006)]]
    K["spine"] = [(-2.33, 1.710), (-1.5, 1.763), (-0.7, 1.778), (0, 1.775), (0.65, 1.738)]
    K["rows"] = [1, 1, 2, 2, 2, 2, 1, 2]; K["rows_lo"] = [1, 1, 1, 1, 1, 2, 1, 1]
    K["crease"] = lambda k, u: k == 1 or k == 2 and UR * 0.7 < u < UF + 0.1 or k == 3 or k == 4 and (u > UF + 0.08 or u < UR * 0.6) or k == 7 and u < UR * 0.8
    K["screen"] = [(-1, 0.03), (0.90, 0.03), (0.70, 0.99), (-1, 0.99)]
    K["back"] = [(-1, 0.10), (0.72, 0.10), (0.66, 0.90), (-1, 0.90)]
    K["windows"] = [(1.16, 1.048, 0.01), (-2.00, 1.112, 0.05), (-2.17, 1.40, 0.10), (-2.09, 1.590, 0.05), (-0.7, 1.660, 0.3), (0.2, 1.655, 0.3), (0.55, 1.630, 0.05)]
    K["posts"] = [((-0.03, 1.060), (-0.06, 1.658), 0.045), ((0.74, 1.052), (0.56, 1.620), 0.028), ((-1.12, 1.085), (-1.16, 1.640), 0.05)]
    lamp = [(0.50, 0.735), (0.48, 0.806), (0.74, 0.848), (1.04, 0.892), (1.42, 0.938), (1.48, 0.930), (1.24, 0.838), (0.98, 0.778), (0.72, 0.745)]
    tail = [(0.58, 0.865), (0.57, 0.985), (0.82, 1.020), (1.06, 1.066), (1.30, 1.060), (1.33, 1.030), (1.18, 0.890), (1.02, 0.820), (0.80, 0.835)]
    K["dents"] = lambda K: (arch_flare(K),)
    K["marks"] = [
        ("lamp", NOSE, lamp, 0.008, (2, 3), True),
        ("grille", NOSE, [(-1, 0.640), (0.42, 0.648), (0.455, 0.742), (-1, 0.742)], 0.02, (2, 3), True),
        ("intake", NOSE, [(-1, 0.285), (0.56, 0.295), (0.66, 0.420), (0.50, 0.545), (-1, 0.545)], 0.03, (0, 2), True),
        ("pocket", NOSE, [(0.82, 0.385), (1.06, 0.410), (1.10, 0.505), (0.92, 0.495)], 0.01, (1, 2), False),
        ("tail", TAIL_, tail, 0.01, (2, 3), True),
        ("valance", TAIL_, [(-1, 0), (-1, 0.455), (0.90, 0.455), (1.10, 0.38), (1.2, 0)], 0.0, (0, 1), True)]
    K["colors"] = [("lamp", C_LAMPBOX), ("grille", C_BLACK), ("intake", C_BLACK), ("pocket", C_BLACK), ("tail", C_TAIL), ("valance", C_PLASTIC)]
    K["patches"] = [
        (NOSE, [(0.52, 0.746), (0.515, 0.764), (0.74, 0.773), (1.00, 0.808), (1.30, 0.882), (1.32, 0.868), (1.01, 0.790), (0.75, 0.755)], (2, 3), C_LENS),
        (NOSE, [(0.56, 0.777), (0.56, 0.806), (0.72, 0.832), (0.72, 0.790)], (2, 3), C_EYE), (NOSE, [(0.78, 0.798), (0.78, 0.842), (0.97, 0.868), (0.97, 0.828)], (2, 3), C_EYE),
        (TAIL_, [(0.66, 0.950), (0.66, 0.975), (1.00, 1.035), (1.22, 1.030), (1.00, 1.000)], (2, 3), C_TAIL2),
        (TAIL_, [(0.66, 0.872), (0.66, 0.910), (0.94, 0.905), (0.96, 0.855)], (2, 3), C_CLEAR),
        (TAIL_, [(0.70, 0.520), (0.94, 0.530), (0.94, 0.556), (0.70, 0.546)], (1, 2), C_TAIL)]
    K["gaps"] = [
        (SIDE, [(1.055, 0.325), (1.05, 0.72), (1.00, 1.03), (0.90, 1.5), (-0.035, 1.5), (-0.035, 0.325)], 0.03, (1, 4), (0.2, 0.92)),
        (SIDE, [(-0.035, 0.325), (-0.035, 1.5), (-1.14, 1.5), (-1.14, 1.00), (-1.10, 0.86), (-0.98, 0.72), (-0.955, 0.50), (-0.95, 0.325)], 0.03, (1, 4), (0.1, 0.8)),
        (TAIL_, [(-1, 0.640), (0.74, 0.640), (0.78, 0.80), (0.79, 2), (-1, 2)], 0.0, (2, 4), (0, 0.3)),
        (TAIL_, [(-1, 0.640), (0.74, 0.640), (0.78, 0.80), (0.7803, 0.8377), (0.80, 0.835), (1.02, 0.820), (1.32, 0.715), (1.7, 0.60), (1.7, 0), (-1, 0)], 0.0, (0, 2), (0, 0.4)),
        (TOP, [(-1, 3), (0.60, 3), (0.62, 2.30), (0.76, 2.05), (0.83, 1.72), (0.84, 1.45), (0.82, 1.28), (-1, 1.28)], 0.0, (4, 4), (0.6, 1)),
        (NOSE, [(-1, 0.868), (0, 0.868), (0.48, 0.872), (0.575, 0.879), (0.613, 0.893), (0.629, 0.920), (0.631, 2), (-1, 2)], 0.0, (3, 3), (0.6, 1)),
        (NOSE, onto([(-1, 0), (1.8, 0), (1.8, 0.600), (1.46, 0.690), (1.25, 0.832), (0.99, 0.773), (0.72, 0.740), (0.49, 0.731), (0.47, 0.832), (-1, 0.832)], lamp), 0.0, (0, 3), (0.6, 1))]
    K["flap"] = (SIDE, [(-1.820, 0.800), (-1.830, 0.965), (-2.000, 0.970), (-1.990, 0.805)], 0.03, (2, 4), (0.05, 0.5))
    K["cowl"] = (0.80, 0.055)
    K["kit"] = {"mirror": (0.925, 1.02, 1.000, 1.14), "plate back": (0, -2.505, 0.790), "plate front": (0, 2.560, 0.440), "handles": ((0.06, 0.905), (-0.16, 0.905)), "handle": 0.22,
                "bars": (((0.672, 0.43), (0.710, 0.44)), 2.525, 0.050), "stop": (5, 0.935, 0.965, 0.05), "fin": (-1.75, 1.738), "sign": (-0.18, 1.776), "letters": ((T_TAXI, 0.50, 0.745, 0.26, 0.066), (T_NUMBER, -0.56, 0.755, 0.16, 0.045))}
    return K


def van():
    """a full-size panel van: 5.4 x 2.0 x 2.08 m, wheelbase 3.4; steel wheels, black bumpers, blind sides"""
    K = {"axles": (1.85, -1.55), "wheel": 0.36, "arch": 0.415, "track": 1.76, "tire": 0.225, "rim": 0.215, "foot": 0.36, "pane": 0.84, "wheels": "steel", "flare": 0.05, "proud": 0.012}
    K["rings"] = [
        Ring((-2.60, -2.06, 3.6), (2.62, 1.95, 3.1), [(-2.6, 0.86), (-1.55, 0.88), (0, 0.885), (1.85, 0.875), (2.6, 0.84)], [(-2.6, 0.43), (-2.2, 0.41), (-1, 0.35), (1.0, 0.34), (2.2, 0.32), (2.62, 0.32)]),
        Ring((-2.68, -2.10, 3.8), (2.70, 1.95, 3.2), [(-2.6, 0.955), (-1.55, 0.97), (0, 0.965), (1.85, 0.965), (2.7, 0.93)], [(-2.68, 0.55), (-2.2, 0.52), (-1, 0.46), (1.0, 0.45), (2.2, 0.43), (2.7, 0.43)]),
        Ring((-2.70, -2.10, 4.0), (2.735, 1.93, 3.2), [(-2.7, 0.965), (-1.55, 0.985), (0, 0.98), (1.85, 0.98), (2.73, 0.94)], [(-2.7, 0.79), (-2.2, 0.78), (-1, 0.73), (1.0, 0.71), (2.2, 0.68), (2.73, 0.68)]),
        Ring((-2.70, -2.10, 4.0), (2.70, 1.88, 3.1), [(-2.7, 0.965), (-1.55, 0.995), (0, 1.0), (1.85, 0.985), (2.7, 0.925)], [(-2.7, 1.10), (-2.2, 1.10), (-1, 1.09), (0, 1.08), (1.2, 1.06), (2.0, 1.03), (2.4, 0.985), (2.7, 0.935)]),
        Ring((-2.69, -2.10, 4.0), (2.58, 1.82, 3.0), [(-2.69, 0.96), (-1.55, 0.985), (0, 0.99), (1.4, 0.980), (2.0, 0.955), (2.58, 0.89)], [(-2.69, 1.24), (-2.2, 1.24), (-1, 1.235), (0, 1.23), (1.2, 1.21), (1.9, 1.190), (2.3, 1.145), (2.58, 1.085)]),
        Ring((-2.68, -2.10, 4.0), (2.06, 1.50, 2.9), [(-2.6, 0.950), (-1.5, 0.968), (0, 0.972), (1.5, 0.945)], [(-2.68, 1.28), (-1, 1.275), (0, 1.27), (1.2, 1.25), (1.7, 1.238), (2.06, 1.238)]),
        Ring((-2.64, -2.10, 4.0), (1.60, 1.15, 3.3), [(-2.6, 0.86), (-1.5, 0.885), (0, 0.89), (1.2, 0.865)], [(-2.64, 1.90), (-1, 1.92), (0, 1.92), (1.2, 1.91), (1.60, 1.895)]),
        Ring((-2.60, -2.00, 4.0), (1.45, 1.02, 3.3), [(-2.5, 0.78), (-1.5, 0.80), (0, 0.805), (1.05, 0.785)], [(-2.60, 2.02), (-1, 2.035), (0, 2.035), (1.0, 2.025), (1.45, 2.000)])]
    K["cabin"] = (0.72, None, 1.470)
    K["swell"] = [[(0, 0.006), (1, 0.006)], [(0, 0.006), (UR, 0.004), (UF, 0.004), (1, 0.008)], [(0, 0.004), (UR, 0.008), (UF, 0.008), (1, 0.008)],
                  [(0, 0.004), (UR, 0.006), (UF, 0.006), (1, 0.006)], [(0, 0.002), (UR, 0.004), (UF, 0.010), (0.85, 0.028), (1, 0.030)],
                  [(0, 0.006), (UR, 0.010), (UF, 0.014), (1, 0.035)], [(0, 0.012), (UR, 0.020), (UF, 0.018), (1, 0.012)]]
    K["spine"] = [(-2.60, 2.040), (-1, 2.072), (0, 2.072), (1.0, 2.062), (1.45, 2.020)]
    K["rows"] = [1, 1, 2, 1, 2, 2, 2, 1]; K["rows_lo"] = [1, 1, 1, 1, 1, 2, 1, 1]
    K["crease"] = lambda k, u: k == 1 or k == 3 and u > UR * 0.8 or k == 4 and u > UF + 0.08
    K["screen"] = [(-1, 0.03), (0.91, 0.03), (0.80, 0.80), (-1, 0.80)]
    K["back"] = [(0.07, 0.12), (0.72, 0.12), (0.69, 0.74), (0.07, 0.74)]
    K["windows"] = [(1.56, 1.258, 0.01), (0.44, 1.275, 0.03), (0.44, 1.835, 0.06), (1.10, 1.850, 0.08), (1.24, 1.830, 0.04)]
    K["posts"] = [((1.20, 1.262), (1.08, 1.842), 0.022)]
    lamp = [(0.62, 0.800), (0.60, 0.915), (0.78, 0.945), (1.02, 0.985), (1.26, 1.015), (1.30, 1.000), (1.18, 0.870), (1.02, 0.800), (0.82, 0.785)]
    tail = [(0.845, 0.860), (0.840, 1.230), (0.960, 1.235), (0.985, 1.200), (0.985, 0.880), (0.960, 0.855)]
    press = [(0.24, 1.315), (-0.98, 1.315), (-0.98, 1.850), (0.24, 1.850)], [(-1.10, 1.315), (-2.18, 1.315), (-2.18, 1.850), (-1.10, 1.850)]
    sunk = [outline(q, 0.07, 4) for q in press]
    K["dents"] = lambda K: (arch_flare(K), lambda q: np.where((q.b == 5) & (q.x > 0.6), -0.012 * np.clip(-np.minimum(inside(sunk[0], q.y, q.z), inside(sunk[1], q.y, q.z)) / 0.02, 0, 1), 0.0))
    K["marks"] = [
        ("lamp", NOSE, lamp, 0.012, (2, 3), True),
        ("grille", NOSE, [(-1, 0.700), (0.50, 0.700), (0.54, 0.900), (-1, 0.905)], 0.025, (2, 3), True),
        ("intake", NOSE, [(-1, 0.345), (0.66, 0.350), (0.60, 0.455), (-1, 0.455)], 0.015, (0, 2), False),
        ("tail", TAIL_, tail, 0.012, (3, 4), True),
        ("press", SIDE, press[0], 0.07, (5, 5), False), ("press in", SIDE, [(0.22, 1.335), (-0.96, 1.335), (-0.96, 1.830), (0.22, 1.830)], 0.05, (5, 5), False),
        ("press", SIDE, press[1], 0.07, (5, 5), False), ("press in", SIDE, [(-1.12, 1.335), (-2.16, 1.335), (-2.16, 1.830), (-1.12, 1.830)], 0.05, (5, 5), False)]
    K["colors"] = [("lamp", C_LAMPBOX), ("grille", C_BLACK), ("intake", C_BLACK), ("tail", C_TAIL)]
    K["skin"] = lambda m, i: C_PLASTIC if m.b[i] == 0 or m.b[i] == 1 and (m.u[i] > UF + 0.02 or m.u[i] < UR * 0.8) else C_PAINT
    K["patches"] = [
        (NOSE, [(0.655, 0.822), (0.648, 0.838), (0.84, 0.836), (1.04, 0.856), (1.10, 0.879), (1.105, 0.860), (1.05, 0.838), (0.84, 0.818)], (2, 3), C_LENS),
        (NOSE, [(0.69, 0.852), (0.685, 0.900), (0.82, 0.920), (0.825, 0.852)], (2, 3), C_EYE), (NOSE, [(0.90, 0.862), (0.895, 0.930), (1.03, 0.952), (1.04, 0.880)], (2, 3), C_EYE),
        (TAIL_, [(0.862, 0.965), (0.862, 1.035), (0.965, 1.035), (0.965, 0.965)], (3, 4), C_CLEAR), (TAIL_, [(0.862, 1.120), (0.862, 1.215), (0.965, 1.215), (0.965, 1.120)], (3, 4), C_TAIL2)]
    K["gaps"] = [
        (SIDE, [(1.375, 0.470), (1.39, 0.80), (1.46, 1.00), (1.50, 1.24), (1.46, 1.5), (0.385, 1.5), (0.385, 0.470)], 0.03, (1, 4), (0.2, 0.92)),
        (SIDE, [(0.345, 0.470), (0.345, 1.88), (-1.04, 1.88), (-1.04, 0.470)], 0.04, (1, 5), (0.1, 0.8)),
        (TAIL_, [(0.005, 0.600), (0.80, 0.600), (0.81, 1.0), (0.79, 1.85), (0.005, 1.85)], 0.03, (2, 5), (0, 0.3)),
        (TOP, [(-1, 3), (0.60, 3), (0.64, 2.48), (0.80, 2.28), (0.86, 2.02), (0.85, 1.80), (0.80, 1.72), (-1, 1.72)], 0.0, (4, 4), (0.6, 1)),
        (NOSE, [(-1, 1.010), (0, 1.010), (0.50, 1.012), (0.590, 1.020), (0.630, 1.045), (0.646, 1.110), (0.648, 2), (-1, 2)], 0.0, (3, 3), (0.6, 1)),
        (NOSE, onto([(-1, 0), (1.7, 0), (1.7, 0.600), (1.40, 0.690), (1.19, 0.864), (1.02, 0.793), (0.82, 0.778), (0.61, 0.794), (0.56, 0.690), (-1, 0.690)], lamp), 0.0, (0, 3), (0.6, 1))]
    K["flap"] = (SIDE, [(-2.000, 0.840), (-2.000, 1.010), (-2.180, 1.010), (-2.180, 0.840)], 0.03, (2, 4), (0.05, 0.5))
    K["cowl"] = (0.52, 0.055)
    K["kit"] = {"mirror": (0.965, 1.50, 1.230, 1.45), "mirror rgba": C_PLASTIC, "plate back": (0.30, -2.712, 0.760), "plate front": (0, 2.755, 0.520), "handles": ((0.48, 1.060), (0.24, 1.075)), "handle": 0.20,
                "bars": (((0.765, 0.520), (0.830, 0.532)), 2.730, 0.050)}
    return K


def hatch():
    """a small hatchback: 4.15 x 1.74 x 1.49 m, wheelbase 2.60"""
    K = {"axles": (1.23, -1.37), "wheel": 0.31, "arch": 0.36, "track": 1.51, "tire": 0.205, "rim": 0.206, "foot": 0.19, "pane": 0.84, "wheels": "fine"}
    K["rings"] = [
        Ring((-1.98, -1.66, 3.0), (2.00, 1.42, 3.0), [(-1.95, 0.74), (-1.37, 0.765), (0, 0.77), (1.23, 0.765), (2.0, 0.73)], [(-1.98, 0.31), (-1.7, 0.27), (-1.0, 0.195), (1.0, 0.185), (1.7, 0.19), (2.0, 0.22)]),
        Ring((-2.04, -1.66, 3.0), (2.07, 1.40, 3.1), [(-2.0, 0.825), (-1.37, 0.845), (0, 0.835), (1.23, 0.845), (2.07, 0.81)], [(-2.04, 0.41), (-1.7, 0.36), (-1.0, 0.285), (1.0, 0.275), (1.7, 0.29), (2.07, 0.32)]),
        Ring((-2.06, -1.62, 3.0), (2.10, 1.38, 3.1), [(-2.06, 0.84), (-1.37, 0.868), (0, 0.86), (1.23, 0.868), (2.1, 0.825)], [(-2.06, 0.62), (-1.7, 0.57), (-1.0, 0.48), (1.0, 0.46), (1.7, 0.48), (2.1, 0.51)]),
        Ring((-2.04, -1.58, 2.9), (2.075, 1.32, 3.0), [(-2.04, 0.83), (-1.37, 0.872), (0, 0.872), (1.23, 0.870), (2.07, 0.815)], [(-2.04, 0.935), (-1.7, 0.92), (-1.0, 0.885), (0, 0.86), (0.9, 0.84), (1.5, 0.80), (1.8, 0.765), (2.075, 0.715)]),
        Ring((-1.985, -1.52, 3.0), (1.97, 1.25, 2.9), [(-1.98, 0.785), (-1.37, 0.838), (0, 0.85), (0.8, 0.845), (1.4, 0.83), (1.97, 0.785)], [(-1.985, 1.065), (-1.7, 1.055), (-1.0, 1.015), (0, 0.975), (0.8, 0.955), (1.3, 0.928), (1.7, 0.880), (1.97, 0.825)]),
        Ring((-1.945, -1.46, 3.1), (1.05, 0.58, 2.7), [(-1.9, 0.765), (-1.2, 0.80), (0, 0.812), (0.58, 0.808)], [(-1.945, 1.085), (-1.2, 1.045), (0, 0.995), (0.5, 0.982), (0.85, 1.000), (1.05, 1.020)]),
        Ring((-1.64, -1.16, 3.2), (0.30, -0.02, 3.2), [(-1.55, 0.565), (-1.0, 0.605), (-0.3, 0.62), (0, 0.61)], [(-1.64, 1.375), (-1.2, 1.402), (-0.6, 1.425), (0, 1.418), (0.15, 1.411), (0.30, 1.395)]),
        Ring((-1.73, -1.06, 3.2), (0.18, -0.10, 3.2), [(-1.6, 0.50), (-1.0, 0.53), (-0.3, 0.545), (-0.1, 0.535)], [(-1.73, 1.410), (-1.2, 1.452), (-0.6, 1.472), (0, 1.464), (0.18, 1.445)])]
    K["cabin"] = (-0.34, -1.10, 1.150)
    K["swell"] = [[(0, 0.006), (1, 0.006)], [(0, 0.008), (UR, -0.005), (UF, -0.005), (1, 0.008)], [(0, 0.008), (UR, 0.012), (UF, 0.012), (1, 0.006)],
                  [(0, 0.004), (UR, 0.006), (UF, 0.006), (1, 0.006)], [(0, 0.004), (UR, 0.006), (UF, 0.010), (0.85, 0.032), (1, 0.036)],
                  [(0, 0.020), (UR, 0.014), (UF, 0.014), (1, 0.035)], [(0, 0.0), (UR, 0.014), (UF, 0.014), (1, 0.006)]]
    K["spine"] = [(-1.73, 1.420), (-1.1, 1.474), (-0.5, 1.496), (-0.1, 1.492), (0.18, 1.460)]
    K["rows"] = [1, 1, 2, 2, 2, 2, 1, 2]; K["rows_lo"] = [1, 1, 1, 1, 1, 2, 1, 1]
    K["crease"] = lambda k, u: k == 1 or k == 2 and UR * 0.7 < u < UF + 0.1 or k == 3 or k == 4 and (u > UF + 0.08 or u < UR * 0.6) or k == 7 and u < UR * 0.8
    K["screen"] = [(-1, 0.03), (0.78, 0.03), (0.555, 0.80), (-1, 0.80)]
    K["back"] = [(-1, 0.08), (0.62, 0.08), (0.53, 0.72), (-1, 0.72)]
    K["windows"] = [(0.74, 1.000, 0.01), (-1.30, 1.070, 0.03), (-1.52, 1.130, 0.03), (-1.30, 1.310, 0.10), (-0.85, 1.375, 0.3), (-0.2, 1.385, 0.3), (0.06, 1.368, 0.05)]
    K["posts"] = [((-0.21, 1.010), (-0.245, 1.386), 0.045), ((-1.00, 1.055), (-1.04, 1.350), 0.03)]
    lamp = [(0.44, 0.650), (0.42, 0.735), (0.64, 0.775), (0.88, 0.815), (1.14, 0.855), (1.20, 0.845), (1.04, 0.755), (0.84, 0.685), (0.64, 0.655)]
    tail = [(0.50, 0.855), (0.49, 0.960), (0.70, 0.985), (0.88, 1.030), (1.04, 1.022), (1.08, 0.990), (0.96, 0.870), (0.84, 0.805), (0.66, 0.825)]
    K["dents"] = lambda K: (arch_flare(K),)
    K["marks"] = [
        ("lamp", NOSE, lamp, 0.01, (2, 3), True),
        ("grille", NOSE, [(-1, 0.575), (0.34, 0.582), (0.39, 0.668), (-1, 0.668)], 0.02, (2, 3), True),
        ("intake", NOSE, [(-1, 0.245), (0.54, 0.255), (0.60, 0.380), (0.44, 0.485), (-1, 0.485)], 0.03, (0, 2), True),
        ("pocket", NOSE, [(0.72, 0.350), (0.94, 0.375), (0.98, 0.470), (0.82, 0.455)], 0.01, (1, 2), False),
        ("tail", TAIL_, tail, 0.012, (2, 3), True),
        ("valance", TAIL_, [(-1, 0), (-1, 0.420), (0.60, 0.420), (0.74, 0.350), (0.84, 0)], 0.02, (0, 1), True)]
    K["colors"] = [("lamp", C_LAMPBOX), ("grille", C_BLACK), ("intake", C_BLACK), ("pocket", C_BLACK), ("tail", C_TAIL), ("valance", C_BLACK)]
    K["patches"] = [
        (NOSE, [(0.455, 0.662), (0.450, 0.680), (0.64, 0.688), (0.84, 0.718), (1.06, 0.795), (1.08, 0.780), (0.85, 0.700), (0.65, 0.670)], (2, 3), C_LENS),
        (NOSE, [(0.50, 0.696), (0.50, 0.736), (0.63, 0.760), (0.63, 0.706)], (2, 3), C_EYE), (NOSE, [(0.68, 0.716), (0.68, 0.768), (0.82, 0.792), (0.82, 0.740)], (2, 3), C_EYE),
        (TAIL_, [(0.56, 0.925), (0.56, 0.948), (0.84, 1.002), (0.99, 0.995), (0.84, 0.970)], (2, 3), C_TAIL2),
        (TAIL_, [(0.57, 0.860), (0.57, 0.895), (0.78, 0.885), (0.80, 0.838)], (2, 3), C_CLEAR),
        (TAIL_, [(0.60, 0.480), (0.80, 0.490), (0.80, 0.514), (0.60, 0.504)], (1, 2), C_TAIL)]
    K["gaps"] = [
        (SIDE, [(0.84, 0.295), (0.835, 0.62), (0.79, 0.98), (0.74, 1.3), (-0.215, 1.3), (-0.215, 0.295)], 0.03, (1, 4), (0.2, 0.92)),
        (SIDE, [(-0.215, 0.295), (-0.215, 1.3), (-1.32, 1.3), (-1.27, 1.05), (-1.18, 0.88), (-1.02, 0.74), (-0.935, 0.55), (-0.92, 0.295)], 0.03, (1, 4), (0.1, 0.8)),
        (TAIL_, [(-1, 0.610), (0.60, 0.610), (0.64, 0.78), (0.65, 2), (-1, 2)], 0.0, (2, 4), (0, 0.3)),
        (TAIL_, [(-1, 0.610), (0.60, 0.610), (0.64, 0.78), (0.6404, 0.8287), (0.66, 0.825), (0.84, 0.805), (1.05, 0.70), (1.4, 0.56), (1.4, 0), (-1, 0)], 0.0, (0, 2), (0, 0.4)),
        (TOP, [(-1, 3), (0.54, 3), (0.56, 1.86), (0.68, 1.64), (0.735, 1.30), (0.745, 1.00), (0.72, 0.80), (-1, 0.80)], 0.0, (4, 4), (0.6, 1)),
        (NOSE, [(-1, 0.786), (0, 0.786), (0.42, 0.792), (0.510, 0.798), (0.545, 0.812), (0.560, 0.847), (0.562, 2), (-1, 2)], 0.0, (3, 3), (0.6, 1)),
        (NOSE, onto([(-1, 0), (1.5, 0), (1.5, 0.560), (1.22, 0.630), (1.05, 0.750), (0.85, 0.680), (0.64, 0.650), (0.43, 0.645), (0.41, 0.752), (-1, 0.752)], lamp), 0.0, (0, 3), (0.6, 1))]
    K["flap"] = (SIDE, [(-1.600, 0.790), (-1.610, 0.940), (-1.760, 0.945), (-1.750, 0.795)], 0.03, (2, 4), (0.05, 0.5))
    K["cowl"] = (0.92, 0.055)
    K["kit"] = {"mirror": (0.835, 0.66, 0.965, 0.98), "plate back": (0, -2.062, 0.760), "plate front": (0, 2.122, 0.400), "handles": ((-0.11, 0.860), (-1.03, 0.885)), "handle": 0.19,
                "bars": (((0.605, 0.345), (0.640, 0.370)), 2.095, 0.040), "stop": (5, 0.935, 0.965, 0.04), "fin": (-1.25, 1.462), "pipe": (0.48, -2.035, 0.335)}
    return K


FLEET = {"car_sedan": sedan, "car_suv": suv, "car_taxi": cab, "car_van": van, "car_hatch": hatch}
