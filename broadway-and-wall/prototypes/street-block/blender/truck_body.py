# The bodies of the bus and of a truck's cab for blender/life_kit.py (run in its namespace: Part, PAINT, GLASS, HEAD, TAIL, BLACK, GREY, RIM, DARKRIM,
# WALL, CHROME, PLATE, AMBER, math, bmesh, bpy, Vector, Matrix). The cars' own: car_body.py.
#
# A body is built ring by ring along its length (+y forward) from the dimensions of a real one: wheelbase and overhangs, sill, beltline,
# the greenhouse set in from the shoulder and leaning in as it rises, the screens' rake. Normals are smooth across panels and split at
# creases (> 32 degrees). The arches are cut round the tires with a gap and a lip.


STEEL = (0.56, 0.56, 0.55, 0.0)      # (painted, so without the blue that makes a part chrome in the shader)


def as_screen(c):
    """a Part's colors are read as a screen shows them: what to write for a number that the shader shall get as it is"""
    return tuple(12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055 for v in c)


def wheels2(p, xs, ys, r, w, lo=False, steel=False, dual=False):
    """Tyres with rounded shoulders and a sidewall; alloy rims (a silver face set back in the
    tyre, five dark pockets between its spokes, a centre cap) or steel wheels (a pressed grey
    disc, small round holes, a black hub with its nuts). dual: twin tyres (a truck's rear axle),
    the outer one carrying the face."""
    for x in xs:
        sx = 1 if x > 0 else -1
        for y in ys:
            xo = x
            if dual:
                p.cyl((x - sx * w * 0.55, y, r), r * 0.97, w * 0.95, BLACK, axis="x", seg=12 if lo else 22)
                xo = x + sx * w * 0.5
            p.cyl((xo, y, r), r, w * 0.82, BLACK, axis="x", seg=12 if lo else 24)
            p.cyl((xo, y, r), r * 0.93, w, BLACK, axis="x", seg=12 if lo else 24)
            # (the tyre's flat caps hide anything inside it: the sidewall, the barrel and the rim
            # are layered just outside its face, each a little proud of the last)
            face = xo + sx * (w / 2 + 0.008)
            if lo:
                p.cyl((xo, y, r), r * 0.64, w + 0.008, STEEL if steel else RIM, axis="x", seg=10)
                p.cyl((xo, y, r), r * 0.22, w + 0.014, DARKRIM, axis="x", seg=8)
                continue
            p.cyl((xo, y, r), r * 0.84, w + 0.004, WALL, axis="x", seg=24)        # the sidewall
            p.cyl((xo, y, r), r * 0.7, w + 0.008, DARKRIM, axis="x", seg=20)      # the rim's lip, in shadow
            if steel:
                p.cyl((xo, y, r), r * 0.64, w + 0.012, STEEL, axis="x", seg=20)
                for k in range(6):
                    a = k * math.pi / 3 + 0.26
                    p.cyl((face, y + r * 0.44 * math.cos(a), r + r * 0.44 * math.sin(a)), r * 0.055, 0.004, DARKRIM, axis="x", seg=8)
                p.cyl((xo, y, r), r * 0.24, w + 0.02, DARKRIM, axis="x", seg=12)
                for k in range(6):
                    a = k * math.pi / 3
                    p.cyl((face + sx * 0.008, y + r * 0.15 * math.cos(a), r + r * 0.15 * math.sin(a)), r * 0.025, 0.006, CHROME, axis="x", seg=6)
            else:
                p.cyl((xo, y, r), r * 0.64, w + 0.012, RIM, axis="x", seg=24)
                for k in range(5):
                    a = k * 2 * math.pi / 5 + 0.31
                    p.cyl((face, y + r * 0.4 * math.cos(a), r + r * 0.4 * math.sin(a)), r * 0.17, 0.004, DARKRIM, axis="x", seg=5)   # (five-sided, so what is left between reads as spokes)
                p.cyl((xo, y, r), r * 0.14, w + 0.03, CHROME, axis="x", seg=12)


def car3(name, L, W, wb, wr, oh_f, belt, roof, nose, deck_r, cab, inset=0.1, tumble=0.11,
         sill=0.3, hatch=False, sign=False, steel=False, lo=False, flat_roof=False, van=False,
         kind="car", p=None, y0=0.0, axles=None, rake_f=20.0, rake_r=15.0, corner=None, suv=False, face=None):
    """cab = (rear screen base y, rear screen top y, front screen top y, front screen base y).
    kind: "car", "cab" (a truck's cab: no wheels, lamps of its own; drawn into p at y0) or "bus".
    rake_f, rake_r: the ends lean back from the bumper to the bonnet or boot lip, in degrees."""
    # the face: each body's own lamps and grille (lamp height and length round the face, its
    # reflectors; the grille's size and bars; the lower intake)
    F = {"lamp_hz": 0.1, "lamp_len": 0.24, "n_ref": 2, "wrap": 0.62, "gw": 0.4, "gh": 0.11, "bars": "mesh",
         "chrome": True, "iw": 0.5, "ih": 0.07, "imesh": True}
    F.update(face or {})
    own = p is None
    target = p
    p = Part()
    cr, crt, cft, cf = cab
    h = L / 2
    axle_f = h - oh_f
    wheel_y = axles if axles is not None else (axle_f, axle_f - wb)
    bus = kind == "bus"
    skin = PAINT if kind != "cab" else (0.0, 1, 1, 1.0)      # (a cab's own paint, without red: the shader gives most of them white, whatever color the box's band has)
    N = 34 if lo else 72
    ys = [-h + L * (0.5 - 0.5 * math.cos(math.pi * i / (N - 1))) for i in range(N)]

    def lerp(a, b, t):
        return a + (b - a) * max(0.0, min(1.0, t))

    def sstep(t):
        t = max(0.0, min(1.0, t))
        return t * t * (3 - 2 * t)

    def halfw(y):
        # in plan: near full width, the corners rounded over the last ~0.35 m (a car's nose and
        # tail are flat across, not pointed)
        d = h - abs(y)
        r = corner if corner is not None else (0.28 if not van else 0.22)
        if d >= r:
            return W / 2
        a = math.acos(max(-1.0, min(1.0, 1.0 - d / r)))
        return W / 2 - r + r * math.sin(a) * 0.999 + 0.0001

    def deck(y):
        # the bonnet from the screen's base down to the nose, near flat; the boot or the hatch
        if y >= cf:
            # a flat plane sloping down to its leading edge (it was rounded over: it read swollen)
            t = (y - cf) / (h - cf)
            return lerp(belt + 0.02, nose, 0.8 * t + 0.2 * t * t)
        if y <= cr:
            t = (cr - y) / (cr + h)
            return lerp(belt + 0.02, deck_r, sstep(t ** 0.7)) if not hatch else deck_r
        return belt + 0.04

    def top(y):
        # the roofline: the screens raked between the deck and the roof
        # (a screen is a near-flat pane, a few cm proud of a straight line: on an S-curve the cabin
        # read as a bubble)
        if cft <= y <= cf:
            t = (y - cft) / (cf - cft)
            return lerp(roof, deck(cf), t - 0.07 * math.sin(math.pi * t))
        if cr <= y <= crt:
            t = (y - cr) / (crt - cr)
            return lerp(deck(cr) if not hatch else deck_r, roof, t + 0.07 * math.sin(math.pi * t))
        if crt < y < cft:
            return roof + (0.0 if flat_roof else 0.02 * math.sin(math.pi * (y - crt) / (cft - crt)))
        return deck(y)

    def bottom(y):
        # the sill; lower at the bumpers; up round the arches (a gap over the tyre)
        b = sill - (0.04 if abs(y) > h - 0.35 else 0.0)
        for yw in wheel_y:
            d = y - yw
            ra = wr + 0.045
            if abs(d) < ra:
                b = max(b, wr + math.sqrt(max(0.0, ra * ra - d * d)))
        return b

    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")
    uvl = bm.loops.layers.uv.new("UVMap")
    rings = []
    for y in ys:
        w = halfw(y)
        zb = bottom(y)
        zs = belt + 0.03 * (cr - y) / L          # the shoulder line rises a little to the tail
        zt = top(y)
        dk = deck(y)
        # where the bonnet falls to the nose the shoulder falls with it (one clean panel: the
        # wings' tops may not stand above the bonnet's edge)
        zs = min(zs, dk - 0.03)
        g = max(0.0, min(1.0, (zt - dk - 0.02) / 0.3))     # 0 the deck, 1 a full greenhouse
        zm = max((zb + zs) * 0.5, zb + 0.04)
        lower = [(0.0, zb), (w * 0.9, zb), (w * 0.985, min(zb + 0.05, zm)), (w, zm), (w * 0.995, zs - 0.05), (w * 0.985, zs),
                 (w - 0.045, min(zs + 0.025, dk + 0.005))]
        # the deck across: crowned a little
        dpts = [(w * 0.82, dk + 0.006), (w * 0.6, dk + 0.011), (w * 0.3, dk + 0.014), (0.0, dk + 0.015)]
        wi = w - inset
        gtop = zt - (0.42 if bus else 0.09)            # a bus's windows stop under a deep roof band
        gpts = [(wi, zs + 0.045), (wi - tumble, gtop), (wi - tumble - 0.12, zt - 0.005), (0.0, zt + 0.012)]
        upper = [(lerp(a[0], b[0], g), lerp(a[1], b[1], g)) for a, b in zip(dpts, gpts)]
        half = lower + upper
        if abs(y) >= h - 1e-6:
            half = [(x * 0.999, z) for (x, z) in half]
        full = [Vector((x, y, z)) for (x, z) in half] + [Vector((-x, y, z)) for (x, z) in reversed(half[1:-1])]
        rings.append(([bm.verts.new(v) for v in full], g, y))
    H = len(rings[0][0]) // 2 + 1                   # points in a half ring
    K = len(rings[0][0])

    # (the glass of a cab says where its front is and how high its panes begin: godot/life_vehicle.gdshaderinc through_cab)
    cab_glass = as_screen(((y0 + h) / 8.0, 0.0, belt / 4.0)) + (0.75,)

    def region(jj, ym, g):
        if jj == 0:
            return BLACK
        if g > 0.5 and cr - 0.02 <= ym <= cf + 0.02:
            if jj == 7:
                if bus:
                    # a window every bay between posts; the front door's glass on the kerb side
                    bay = (ym - cr) / 1.25
                    return PAINT if (bay - math.floor(bay)) < 0.08 or ym > cf - 0.15 or ym < cr + 0.2 else GLASS
                if van or kind == "cab":
                    # the door's window and a small quarter window behind its B pillar; panel after
                    door0 = cf - 0.12; b_pil = cf - 1.0
                    if ym > door0 or ym < b_pil - (0.45 if van else 0.0):
                        return skin
                    if van and abs(ym - b_pil) < 0.05:
                        return BLACK
                    return GLASS if van else cab_glass      # (the shader draws the frame of a cab's panes)
                # side glass, with the A, B and C pillars
                pillar = ym > cf - 0.09 or ym < cr + 0.12 or abs(ym - (crt + cft) / 2 + 0.05) < 0.06
                if hatch:
                    pillar = pillar or ym < cr + 0.2
                if abs(ym - (crt + cft) / 2 + 0.05) < 0.06:
                    return BLACK                    # the B pillar
                return PAINT if pillar else GLASS
            if jj in (8, 9) and (ym > cft - 0.01 or ym < crt + 0.01):
                return GLASS if kind != "cab" else cab_glass if ym > 0 else skin      # windscreen, rear screen (a cab has a wall there)
        return skin

    for i in range(len(rings) - 1):
        r0, g0, ya = rings[i]
        r1, g1, yb = rings[i + 1]
        for j in range(K):
            a, b = r0[j], r0[(j + 1) % K]
            c, d = r1[(j + 1) % K], r1[j]
            try:
                f = bm.faces.new((a, b, c, d))
            except ValueError:
                continue
            jj = j if j < H - 1 else K - 1 - j       # the mirrored half's faces, as the first half's
            rg = region(jj, (ya + yb) / 2, (g0 + g1) / 2)
            f.smooth = True                     # (glass too: a flat facet mirrors one patch of sky)
            for l in f.loops:
                l[col] = rg
                l[uvl].uv = (0, 0)
    caps = []
    for ring, _, _ in (rings[0], rings[-1]):
        try:
            f = bm.faces.new(ring)
            f.smooth = False
            caps.append(f)
            for l in f.loops:
                l[col] = skin
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    # the nose and tail panels: their own normals (one big panel blended into the curved sides
    # shaded blotchy), cut loose along their rims
    caps = [f for f in caps if f.is_valid]
    # the deck's edge (the bonnet's and the boot's sides, the wings' tops, the waistline under the
    # glass) a crisp crease: the run of edges along ring point 6 on each side
    crease = []
    for i in range(len(rings) - 1):
        for j in (6, K - 6):
            a = rings[i][0][j]; b = rings[i + 1][0][j]
            if a.is_valid and b.is_valid:
                e = bm.edges.get((a, b))
                if e is not None:
                    crease.append(e)
    bmesh.ops.split_edges(bm, edges=list({e for f in caps for e in f.edges} | set(crease)))
    # (filled with even triangles, smooth among themselves: the rake bends the panel, and a fan
    # of long thin triangles across it showed as folds)
    tri = bmesh.ops.triangulate(bm, faces=caps, quad_method="BEAUTY", ngon_method="BEAUTY")
    for f in tri["faces"]:
        f.smooth = True
    # the ends lean back from the bumper to the bonnet's and the boot's lip (a wall there reads
    # as a toy's), and the bumpers tuck in under the body's sides
    zf = sill + 0.12
    tf = math.tan(math.radians(rake_f)); tr = math.tan(math.radians(rake_r))
    for v in bm.verts:
        y = v.co.y
        d = h - abs(y)
        if d < 0.45:
            k = sstep(1.0 - d / 0.45)
            up = max(0.0, v.co.z - zf)
            v.co.y -= math.copysign(up * (tf if y > 0 else tr) * k, y)
            if v.co.z < zf + 0.05:
                v.co.x *= 1.0 - 0.035 * k
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("b")
    bm.to_mesh(me)
    bm.free()
    p.bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    for f in p.bm.faces:
        pass

    # the arches' lips: a black plastic flare a few cm proud of the side on the tall ones, a thin rolled
    # edge on a car
    lip = 0.045 if suv or van or bus or kind == "cab" else 0.02
    for yw in wheel_y:
        for s in (-1, 1):
            ra = wr + 0.045
            pts = []
            for k in range(13 if lo else 25):
                a = math.pi * (-0.08 + 1.16 * k / (12 if lo else 24))
                pts.append((yw + ra * math.cos(a), wr + ra * math.sin(a)))
            for k in range(len(pts) - 1):
                (ya, za), (yb, zb2) = pts[k], pts[k + 1]
                x = s * (halfw((ya + yb) / 2) + (0.012 if lip > 0.03 else 0.0))
                p.bar(Vector((x, ya, za)), Vector((x, yb, zb2)), lip, BLACK)
    def ry(y, z):
        # a point's y on the raked ends (as the body's vertices were sheared)
        d = h - abs(y)
        if d >= 0.45:
            return y
        k = sstep(1.0 - d / 0.45)
        return y - math.copysign(max(0.0, z - zf) * (tf if y > 0 else tr) * k, y)

    rad = corner if corner is not None else (0.28 if not van else 0.22)

    def surf(x, y, z):
        # a point on the body's skin as it was sheared and tucked (the ends rake back, the
        # bumpers' bottoms tuck in)
        d = h - abs(y)
        k = sstep(1.0 - d / 0.45) if d < 0.45 else 0.0
        if z < zf + 0.05:
            x *= 1.0 - 0.035 * k
        return Vector((x, ry(y, z), z))

    def path(x_in, wrap, front, n):
        # along the plan's end from x_in (on the end panel) round the corner by wrap of the
        # quarter turn: [(x, y, nx, ny)], for the right side (+x)
        pts = []
        x0 = W / 2 - rad
        m = max(2, n // 3)
        for k in range(m):
            x = x_in + (x0 - x_in) * k / m
            pts.append((x, h, 0.0, 1.0))
        for k in range(n - m + 1):
            a = wrap * (math.pi / 2) * k / (n - m)
            pts.append((x0 + rad * math.sin(a), h - rad + rad * math.cos(a), math.sin(a), math.cos(a)))
        if not front:
            pts = [(x, -y, nx, -ny) for (x, y, nx, ny) in pts]
        return pts

    def band(pts, z0, z1, proud, depth, rgba, s=1):
        # one closed strip lying on the skin along pts (a lamp's housing, a bumper), z0 to z1
        tb = bmesh.new()
        tc = tb.loops.layers.color.new("Col")
        tu = tb.loops.layers.uv.new("UVMap")
        cols = []
        for (x, y, nx, ny) in pts:
            ring = []
            for (z, out) in ((z0, proud), (z1, proud), (z1, -depth), (z0, -depth)):
                q = surf(s * x, y, z) + Vector((s * nx, ny, 0.0)) * out
                ring.append(tb.verts.new(q))
            cols.append(ring)
        for i in range(len(cols) - 1):
            for j in range(4):
                tb.faces.new((cols[i][j], cols[i][(j + 1) % 4], cols[i + 1][(j + 1) % 4], cols[i + 1][j]))
        tb.faces.new(cols[0])
        tb.faces.new(list(reversed(cols[-1])))
        bmesh.ops.recalc_face_normals(tb, faces=tb.faces)
        for f in tb.faces:
            f.smooth = False
            for l in f.loops:
                l[tc] = rgba
                l[tu].uv = (0, 0)
        me = bpy.data.meshes.new("band")
        tb.to_mesh(me)
        tb.free()
        p.bm.from_mesh(me)
        bpy.data.meshes.remove(me)

    def on_face(x, z, front, out, size, rgba, cyl=False):
        # a part on the raked end panel, tilted with it (a grille, a plate, a reflector)
        y = h if front else -h
        c = surf(x, y, z)
        c.y += out if front else -out
        tilt = math.radians(rake_f if front else -rake_r)
        rot = Matrix.Rotation(tilt, 3, "X")
        if cyl:
            res = bmesh.ops.create_cone(p.bm, cap_ends=True, segments=12, radius1=size[0], radius2=size[0], depth=size[1])
            for v in res["verts"]:
                v.co = rot @ (Matrix.Rotation(math.pi / 2, 3, "X") @ v.co) + c
            p._paint(list({f for v in res["verts"] for f in v.link_faces}), rgba, (0, 0))
        else:
            p.box(c, size, rgba, rot=rot)

    def lamp_unit(zc, hz, front):
        # a lamp set into the corner: a dark housing wrapped from the end panel onto the wing,
        # and in it the lit parts (front: two round reflectors with their bulbs, a running
        # light along the top, the amber indicator at the outer end; rear: the red lens with
        # a white reversing lamp at its inner end)
        x_in = W / 2 - rad - (F["lamp_len"] if front else (0.24 if not van else 0.16))
        wrap = F["wrap"] if front else 0.62
        n = 10 if lo else 16
        pts = path(x_in, wrap, front, n)
        for s in (-1, 1):
            if front:
                band(pts, zc - hz / 2, zc + hz / 2, 0.004, 0.03, BLACK, s)
                band(pts[1:-2], zc + hz / 2 - 0.022, zc + hz / 2 - 0.008, 0.008, 0.005, HEAD, s)
                band(pts[-5:], zc - hz / 2 + 0.01, zc - 0.005, 0.008, 0.005, AMBER, s)
                if not lo:
                    refs = (x_in + 0.07,) if F["n_ref"] == 1 else ((x_in + 0.06, x_in + 0.16) if F["n_ref"] == 2 else (x_in + 0.05, x_in + 0.12, x_in + 0.19))
                    for xr in refs:
                        on_face(s * xr, zc - 0.01, True, 0.006, (0.034, 0.01), CHROME, cyl=True)
                        on_face(s * xr, zc - 0.01, True, 0.012, (0.014, 0.01), HEAD, cyl=True)
            else:
                band(pts, zc - hz / 2, zc + hz / 2, 0.004, 0.03, BLACK, s)
                band(pts[2:-1], zc - hz / 2 + 0.012, zc + hz / 2 - 0.012, 0.008, 0.005, TAIL, s)
                band(pts[:3], zc - hz / 2 + 0.012, zc + hz / 2 - 0.012, 0.008, 0.005, CHROME, s)

    # lamps set into the corners, wrapping onto the wings
    if bus:
        # a bus's lamps: a dark housing low on each side of the flat front, two reflectors and
        # their bulbs in it, the indicator at the outer end; tall red lenses at the back
        for s in (-1, 1):
            xc = s * (W / 2 - 0.4)
            zl = sill + 0.42
            on_face(xc, zl, True, 0.006, (0.44, 0.03, 0.17), BLACK)
            if not lo:
                for dx in (-0.12, 0.04):
                    on_face(xc + s * dx, zl, True, 0.02, (0.05, 0.012), CHROME, cyl=True)
                    on_face(xc + s * dx, zl, True, 0.026, (0.02, 0.012), HEAD, cyl=True)
            on_face(xc + s * 0.16, zl, True, 0.022, (0.07, 0.012, 0.12), AMBER)
            on_face(s * (W / 2 - 0.16), sill + 0.6, False, 0.006, (0.22, 0.03, 0.44), BLACK)
            on_face(s * (W / 2 - 0.16), sill + 0.66, False, 0.02, (0.18, 0.01, 0.28), TAIL)
            on_face(s * (W / 2 - 0.16), sill + 0.44, False, 0.02, (0.18, 0.01, 0.08), AMBER)
    else:
        lamp_unit(nose - 0.02 - F["lamp_hz"] / 2, F["lamp_hz"], True)
        if kind != "cab":
            lamp_unit((deck_r - 0.08) if not hatch else (deck_r - 0.09 if deck_r < roof - 0.4 else roof - 0.3), 0.11, False)
    for s in (-1, 1):
        if not bus:
            p.box((s * (halfw(h - 0.45) + 0.003), h - 0.45, nose - 0.12), (0.02, 0.08, 0.035), AMBER)
        if not lo:
            # the mirror on its arm by the A pillar; door handles on the shoulder
            big = kind in ("cab", "bus")
            mz = belt + (0.5 if big else 0.1)
            if kind == "cab":
                # a truck's are as large as a tray, on two arms; the seams of its doors, and their step
                xm = halfw(cf)
                p.box((s * (xm + 0.24), cf + 0.04, mz), (0.24, 0.07, 0.44), BLACK)
                p.box((s * (xm + 0.24), cf - 0.002, mz), (0.20, 0.008, 0.40), (0.30, 0.31, 0.33, 0.0))
                for dz in (-0.16, 0.18):
                    p.bar(Vector((s * (xm - 0.02), cf - 0.06, mz + dz)), Vector((s * (xm + 0.20), cf + 0.04, mz + dz)), 0.022, BLACK)
                for yy, z0 in ((cf - 1.06, 1.18), (cf - 0.06, 1.24)):
                    p.box((s * (halfw(yy) - 0.002), yy, (z0 + belt) / 2), (0.012, 0.009, belt - z0), BLACK)
                p.box((s * (halfw(0) - 0.06), cf - 1.28, 0.72), (0.16, 0.30, 0.05), STEEL)
                # the amber lights along its roof that a truck this wide must show
                for x in (0.16, 0.86) if s > 0 else (-0.16, -0.86):
                    p.box((x, cft - 0.16, roof + 0.012), (0.10, 0.05, 0.035), AMBER)
            elif big:
                p.box((s * (halfw(cf) + 0.2), cf - 0.12, mz), (0.06, 0.08, 0.3), BLACK)
                p.bar(Vector((s * (halfw(cf) - 0.02), cf - 0.1, mz - 0.04)), Vector((s * (halfw(cf) + 0.18), cf - 0.12, mz - 0.01)), 0.02, BLACK)
            else:
                # a car's mirror: a small body-coloured housing on a short arm from the door's
                # front corner under the A pillar (a black sail plate there), its glass behind
                xd = halfw(cf - 0.15)
                my = cf - 0.17
                p.box((s * (xd - 0.01), my + 0.02, belt + 0.035), (0.04, 0.16, 0.07), BLACK)            # the sail
                p.box((s * (xd + 0.045), my, belt + 0.06), (0.09, 0.05, 0.035), PAINT)                  # the arm
                p.box((s * (xd + 0.13), my, belt + 0.085), (0.15, 0.075, 0.095), PAINT, taper=0.82)     # the housing
                p.box((s * (xd + 0.13), my - 0.04, belt + 0.085), (0.13, 0.008, 0.075), GLASS)          # the glass
            if not bus:
                for yy in ((cf + crt) / 2 + 0.25, (cr + cft) / 2 - 0.45) if kind == "car" and not van else (cf - 0.4,):
                    p.box((s * (halfw(yy) + 0.004), yy, belt - 0.07), (0.02, 0.16, 0.025), CHROME)
                p.bar(Vector((s * (halfw(0) - inset + 0.005), max(cr + 0.12, -h + 0.2), belt + 0.075)), Vector((s * (halfw(0) - inset + 0.005), cf - 0.1, belt + 0.075)), 0.012, BLACK)
    if bus:
        # the route sign over the screen (lit amber, no text), the front door on the kerb side:
        # two flush glazed leaves with a seam, a black frame; bumpers
        p.box((0, ry(h, roof - 0.2) + 0.004, roof - 0.2), (W * 0.62, 0.04, 0.22), (1.0, 0.68, 0.1, 0.5))
        dy0 = h - 1.0
        p.box((W / 2 + 0.004, dy0, sill + 1.15), (0.012, 1.05, 2.0), GLASS)
        p.box((W / 2 + 0.008, dy0, sill + 1.15), (0.012, 0.03, 2.0), BLACK)
        for dy in (-0.53, 0.53):
            p.box((W / 2 + 0.008, dy0 + dy, sill + 1.15), (0.012, 0.03, 2.04), BLACK)
        p.box((0, h + 0.02, sill + 0.1), (W * 0.96, 0.08, 0.22), BLACK)
        p.box((0, -h - 0.02, sill + 0.1), (W * 0.96, 0.08, 0.22), BLACK)
        # its back: a black panel where older buses had a window, with the lit box for the line's number (no text), the louvres of the
        # engine's door, and along the top edge the small red lights that every bus and truck this wide must show
        on_face(0, 2.25, False, 0.004, (W * 0.72, 0.03, 0.8), (0.135, 0.135, 0.14, 0.0))
        on_face(-0.58, 2.44, False, 0.022, (0.46, 0.012, 0.2), (1.0, 0.68, 0.1, 0.5))
        on_face(0, 1.22, False, 0.006, (1.3, 0.03, 0.42), (0.17, 0.17, 0.175, 0.0))
        for k in range(0 if lo else 7):
            on_face(0, 1.05 + k * 0.057, False, 0.024, (1.26, 0.012, 0.02), (0.36, 0.36, 0.37, 0.0))
        for x in (-0.84, -0.22, 0, 0.22, 0.84):
            on_face(x, 2.80, False, 0.012, (0.08, 0.02, 0.035), (0.72, 0.05, 0.04, 0.0))
        if not lo:
            on_face(0, 0.80, False, 0.004, (0.33, 0.02, 0.175), BLACK)
            p.plate((0, surf(0, -h, 0.80).y - 0.018, 0.80))
    else:
        # the grille: a dark mouth on the raked panel, tilted with it, a chrome surround and a
        # mesh of bars; the bumpers wrapped round the ends on the body (a body-coloured cover,
        # a black lower lip and, in front, the intake with its own mesh); the plates in holders
        big = kind == "cab"
        gh = 0.4 if big else F["gh"]
        gw = W * (0.6 if big else F["gw"])
        gz = nose - (0.2 if big else 0.03 + gh / 2 + (0.02 if F["gh"] < 0.08 else 0.0))
        on_face(0, gz, True, 0.004, (gw, 0.03, gh), BLACK)
        if not lo:
            if F["chrome"] or big:
                for zz in (gz - gh / 2, gz + gh / 2):
                    on_face(0, zz, True, 0.026, (gw + 0.02, 0.014, 0.014), CHROME)
                for xx in (-gw / 2, gw / 2):
                    on_face(xx, gz, True, 0.026, (0.014, 0.014, gh + 0.02), CHROME)
            nb = 6 if big else max(1, int(gh / 0.035))
            if F["bars"] in ("mesh", "h") or big:
                for k in range(nb):
                    zz = gz - gh / 2 + gh * (k + 0.5) / nb
                    on_face(0, zz, True, 0.022, (gw - 0.01, 0.01, 0.009 if F["bars"] == "mesh" else 0.016), GREY if F["bars"] == "mesh" else CHROME)
            if F["bars"] == "mesh" or big:
                nv = 9 if big else int(gw / 0.06)
                for k in range(nv):
                    xx = -gw / 2 + gw * (k + 0.5) / nv
                    on_face(xx, gz, True, 0.021, (0.009, 0.01, gh - 0.01), GREY)
        n = 8 if lo else 14
        for front in ((True, False) if kind != "cab" else (True,)):
            bp = path(0.0, 0.92, front, n)
            full = [(-x, y, -nx, ny) for (x, y, nx, ny) in reversed(bp[1:])] + bp
            band(full, sill - 0.05, sill + 0.15, 0.007, 0.04, skin)
            band(full, sill - 0.07, sill - 0.01, 0.01, 0.04, BLACK)
        # the intake under the plate, with its mesh
        ih = F["ih"]
        on_face(0, sill + 0.0 + ih / 2, True, 0.022, (W * F["iw"], 0.02, ih), BLACK)
        if not lo and F["imesh"]:
            for k in range(max(1, int(ih / 0.03))):
                on_face(0, sill + 0.015 + k * 0.03, True, 0.03, (W * F["iw"] - 0.02, 0.006, 0.006), GREY)
            for k in range(int(W * F["iw"] / 0.07)):
                on_face(-W * F["iw"] / 2 + 0.035 + k * 0.07, sill + ih / 2, True, 0.029, (0.006, 0.006, ih - 0.01), GREY)
        # plates: a black holder a little larger than the plate, the plate in it
        pz_f = sill + 0.1 if kind != "cab" else sill + 0.12
        on_face(0, pz_f, True, 0.028, (0.56, 0.012, 0.15), BLACK)
        on_face(0, pz_f, True, 0.036, (0.52, 0.006, 0.11), PLATE)
        if kind != "cab":
            pz = deck_r - 0.3 if not hatch else sill + 0.24
            on_face(0, pz, False, 0.006 if not hatch else 0.028, (0.56, 0.012, 0.15), BLACK)
            on_face(0, pz, False, 0.014 if not hatch else 0.036, (0.52, 0.006, 0.11), PLATE)
    if suv and not lo:
        # roof rails on short feet
        xr = W / 2 - inset - tumble - 0.14
        for sx in (-1, 1):
            p.bar(Vector((sx * xr, crt + 0.12, roof + 0.07)), Vector((sx * xr, cft - 0.12, roof + 0.07)), 0.03, BLACK)
            for yy in (crt + 0.14, cft - 0.14):
                p.box((sx * xr, yy, roof + 0.035), (0.03, 0.06, 0.06), BLACK)
    if sign:
        p.box((0, (crt + cft) / 2, roof + 0.13), (0.6, 0.24, 0.2), (1.0, 0.95, 0.75, 0.5))
        p.box((0, (crt + cft) / 2, roof + 0.025), (0.4, 0.2, 0.04), BLACK)
    if kind != "cab":
        wheels2(p, (-W / 2 + (0.16 if bus else 0.12), W / 2 - (0.16 if bus else 0.12)), wheel_y, wr, 0.3 if bus else 0.22, lo=lo, steel=steel)
    p.smooth_body = True
    if own:
        p.export(name + ("_lo" if lo else ""))
        return
    # into the given part (a truck's cab), moved along to its place
    for v in p.bm.verts:
        v.co.y += y0
    me = bpy.data.meshes.new("cab")
    p.bm.to_mesh(me)
    target.bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    target.smooth_body = True


def bus_kit():
    for lo in (False, True):
        # a 12 m city bus: flat sides, a near-upright screen, a window every 1.25 m bay
        car3("car_bus", 12.0, 2.55, 6.0, 0.5, 2.6, 1.2, 3.0, 1.2, 1.25, (-5.92, -5.9, 5.72, 5.97), hatch=True, sill=0.38,
             tumble=0.02, inset=0.02, steel=True, flat_roof=True, kind="bus", lo=lo, axles=(6.0 - 2.6, -6.0 + 3.4), rake_f=4.0, rake_r=2.0, corner=0.3)
