# Hard-surface car bodies for blender/life_kit.py (exec'd into its namespace after car_loft.py:
# Part, PAINT, GLASS, HEAD, TAIL, BLACK, GREY, RIM, DARKRIM, WALL, CHROME, PLATE, AMBER, wheels2,
# math, bmesh, bpy, Vector, Matrix).
#
# A body is built ring by ring along its length (+y forward) from the dimensions of a real car of
# its kind: wheelbase and overhangs, sill, beltline (the shoulder crease), bonnet and boot decks,
# the greenhouse set in from the shoulder (inset) and leaning in as it rises (tumblehome), the
# screens' rake. Each ring has the same points: sill, lower body, the shoulder crease, the deck
# edge, then either the deck (bonnet, boot) or the greenhouse (glass base, glass top, roof edge,
# roof). Normals are smooth across panels and split at creases (> 32 degrees), so the panels
# read flat and the feature lines crisp. The arches are cut round the tyres with a gap and a lip.

def car3(name, L, W, wb, wr, oh_f, belt, roof, nose, deck_r, cab, inset=0.1, tumble=0.11,
         sill=0.3, hatch=False, sign=False, steel=False, lo=False, flat_roof=False, van=False):
    """cab = (rear screen base y, rear screen top y, front screen top y, front screen base y)."""
    p = Part()
    cr, crt, cft, cf = cab
    h = L / 2
    axle_f = h - oh_f
    wheel_y = (axle_f, axle_f - wb)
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
        r = 0.42 if not van else 0.25
        if d >= r:
            return W / 2
        a = math.acos(max(-1.0, min(1.0, 1.0 - d / r)))
        return W / 2 - r + r * math.sin(a) * 0.999 + 0.0001

    def deck(y):
        # the bonnet from the screen's base down to the nose, near flat; the boot or the hatch
        if y >= cf:
            t = (y - cf) / (h - cf)
            return lerp(belt + 0.04, nose, sstep(t ** 1.2))
        if y <= cr:
            t = (cr - y) / (cr + h)
            return lerp(belt + 0.02, deck_r, sstep(t ** 0.7)) if not hatch else lerp(roof - 0.05, deck_r, sstep(t))
        return belt + 0.04

    def top(y):
        # the roofline: the screens raked between the deck and the roof
        if cft <= y <= cf:
            return lerp(roof, deck(cf), sstep((y - cft) / (cf - cft)) ** 1.0)
        if cr <= y <= crt:
            return lerp(deck(cr) if not hatch else deck_r, roof, sstep((y - cr) / (crt - cr)))
        if crt < y < cft:
            return roof + (0.0 if flat_roof else 0.02 * math.sin(math.pi * (y - crt) / (cft - crt)))
        return deck(y)

    def bottom(y):
        # the sill; lower at the bumpers; up round the arches (a gap over the tyre)
        b = sill - (0.08 if abs(y) > h - 0.35 else 0.0)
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
        g = max(0.0, min(1.0, (zt - dk - 0.02) / 0.3))     # 0 the deck, 1 a full greenhouse
        zm = max((zb + zs) * 0.5, zb + 0.04)
        lower = [(0.0, zb), (w * 0.9, zb), (w * 0.985, min(zb + 0.05, zm)), (w, zm), (w * 0.995, zs - 0.05), (w * 0.985, zs),
                 (w - 0.045, min(zs + 0.025, dk + 0.005))]
        # the deck across: crowned a little
        dpts = [(w * 0.82, dk + 0.012), (w * 0.6, dk + 0.022), (w * 0.3, dk + 0.028), (0.0, dk + 0.03)]
        wi = w - inset
        gpts = [(wi, zs + 0.045), (wi - tumble, zt - 0.09), (wi - tumble - 0.12, zt - 0.005), (0.0, zt + 0.012)]
        upper = [(lerp(a[0], b[0], g), lerp(a[1], b[1], g)) for a, b in zip(dpts, gpts)]
        half = lower + upper
        if abs(y) >= h - 1e-6:
            half = [(x * 0.999, z) for (x, z) in half]
        full = [Vector((x, y, z)) for (x, z) in half] + [Vector((-x, y, z)) for (x, z) in reversed(half[1:-1])]
        rings.append(([bm.verts.new(v) for v in full], g, y))
    H = len(rings[0][0]) // 2 + 1                   # points in a half ring
    K = len(rings[0][0])

    def region(jj, ym, g):
        if jj == 0:
            return BLACK
        if g > 0.5 and cr - 0.02 <= ym <= cf + 0.02:
            if jj == 7:
                # side glass, with the A, B and C pillars
                pillar = ym > cf - 0.09 or ym < cr + 0.12 or abs(ym - (crt + cft) / 2 + 0.05) < 0.06
                if hatch:
                    pillar = pillar or ym < cr + 0.2
                if van and ym < cft - 0.9:
                    return PAINT                    # a panel van: no glass behind the cab
                if abs(ym - (crt + cft) / 2 + 0.05) < 0.06 and not van:
                    return BLACK                    # the B pillar
                return PAINT if pillar else GLASS
            if jj in (8, 9) and (ym > cft - 0.01 or ym < crt + 0.01):
                return GLASS                        # windscreen, rear screen
        return PAINT

    for i in range(len(rings) - 1):
        r0, g0, y0 = rings[i]
        r1, g1, y1 = rings[i + 1]
        for j in range(K):
            a, b = r0[j], r0[(j + 1) % K]
            c, d = r1[(j + 1) % K], r1[j]
            try:
                f = bm.faces.new((a, b, c, d))
            except ValueError:
                continue
            jj = j if j < H - 1 else K - 1 - j       # the mirrored half's faces, as the first half's
            rg = region(jj, (y0 + y1) / 2, (g0 + g1) / 2)
            f.smooth = rg != GLASS
            for l in f.loops:
                l[col] = rg
                l[uvl].uv = (0, 0)
    for ring, _, _ in (rings[0], rings[-1]):
        try:
            f = bm.faces.new(ring)
            for l in f.loops:
                l[col] = PAINT
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("b")
    bm.to_mesh(me)
    bm.free()
    p.bm.from_mesh(me)
    bpy.data.meshes.remove(me)
    for f in p.bm.faces:
        pass

    # the arches' lips: a black plastic flare round each opening, a few cm proud of the side
    for yw in wheel_y:
        for s in (-1, 1):
            ra = wr + 0.045
            pts = []
            for k in range(13 if lo else 25):
                a = math.pi * (-0.08 + 1.16 * k / (12 if lo else 24))
                pts.append((yw + ra * math.cos(a), wr + ra * math.sin(a)))
            for k in range(len(pts) - 1):
                (ya, za), (yb, zb2) = pts[k], pts[k + 1]
                x = s * (halfw((ya + yb) / 2) + 0.012)
                p.bar(Vector((x, ya, za)), Vector((x, yb, zb2)), 0.045, BLACK)
    # lamps, grille, bumpers, plates, mirrors, handles
    for s in (-1, 1):
        for t, (dy, dx, ww) in enumerate(((0.0, 0.0, 0.24), (-0.12, 0.18, 0.14))):
            yy = h - 0.05 + dy
            x = s * (halfw(yy) - 0.18 - dx * 0.4)
            p.box((x, yy, nose - 0.06), (ww, 0.08, 0.1), HEAD, rot=Matrix.Rotation(-s * (0.25 + 0.5 * t), 3, "Z"))
        p.cyl((s * (halfw(h) - 0.2), h + 0.01, nose - 0.06), 0.032, 0.02, CHROME, axis="y", seg=10)
        p.box((s * (halfw(h) - 0.2), h, nose - 0.115), (0.26, 0.02, 0.012), (1.0, 1.0, 0.95, 0.5))
        for t, (dy, dx, ww) in enumerate(((0.0, 0.0, 0.32), (0.13, 0.2, 0.15))):
            yy = -h + 0.05 + dy
            x = s * (halfw(yy) - 0.2 - dx * 0.3)
            p.box((x, yy, deck_r - 0.08 if not hatch else deck_r + 0.1), (ww, 0.08, 0.12), TAIL, rot=Matrix.Rotation(s * (0.25 + 0.6 * t), 3, "Z"))
        p.box((s * (halfw(h) * 0.98), h - 0.3, nose - 0.1), (0.03, 0.1, 0.04), AMBER)
        if not lo:
            # the mirror on its arm by the A pillar; door handles on the shoulder
            p.box((s * (halfw(cf) + 0.07), cf - 0.12, belt + 0.1), (0.12, 0.07, 0.1), PAINT)
            p.bar(Vector((s * (halfw(cf) - 0.02), cf - 0.1, belt + 0.06)), Vector((s * (halfw(cf) + 0.05), cf - 0.12, belt + 0.09)), 0.02, BLACK)
            for yy in ((cf + crt) / 2 + 0.25, (cr + cft) / 2 - 0.45) if not van else (cf - 0.4,):
                p.box((s * (halfw(yy) + 0.004), yy, belt - 0.07), (0.02, 0.16, 0.025), CHROME)
            # the window line's trim
            p.bar(Vector((s * (halfw(0) - inset + 0.005), cr + 0.12, belt + 0.075)), Vector((s * (halfw(0) - inset + 0.005), cf - 0.1, belt + 0.075)), 0.012, BLACK)
    # the grille: a dark mouth with chrome bars; the bumpers' black lower lips; plain plates
    p.box((0, h + 0.004, nose - 0.13), (W * 0.42, 0.03, 0.12), BLACK)
    if not lo:
        for k in range(3):
            p.box((0, h + 0.02, nose - 0.17 + k * 0.04), (W * 0.4, 0.01, 0.008), CHROME)
    p.box((0, h - 0.02, sill - 0.02), (W * 0.7, 0.08, 0.1), BLACK)
    p.box((0, -h + 0.02, sill - 0.02), (W * 0.8, 0.08, 0.1), BLACK)
    p.box((0, h + 0.012, sill + 0.13), (0.52, 0.012, 0.11), PLATE)
    p.box((0, -h - 0.008, deck_r - 0.3 if not hatch else sill + 0.22), (0.52, 0.012, 0.11), PLATE)
    if sign:
        p.box((0, (crt + cft) / 2, roof + 0.13), (0.6, 0.24, 0.2), (1.0, 0.95, 0.75, 0.5))
        p.box((0, (crt + cft) / 2, roof + 0.025), (0.4, 0.2, 0.04), BLACK)
    wheels2(p, (-W / 2 + 0.12, W / 2 - 0.12), wheel_y, wr, 0.22, lo=lo, steel=steel)
    p.smooth_body = True
    p.export(name + ("_lo" if lo else ""))


def car_kit():
    # dimensions of real cars of each kind (wheelbase, overhangs, heights in metres):
    # a mid-size sedan ~4.85 x 1.85 x 1.45, wheelbase 2.83; a yellow cab (a sedan cab ~5.0 long);
    # a compact SUV ~4.6 x 1.86 x 1.68, wheelbase 2.69; a hatch ~4.1 x 1.78 x 1.45; a full-size van
    # ~5.4 x 2.0 x 2.1, wheelbase 3.4
    for lo in (False, True):
        car3("car_sedan", 4.85, 1.85, 2.83, 0.33, 0.95, 0.92, 1.44, 0.74, 0.9, (-1.25, -0.6, 0.55, 1.18), lo=lo)
        car3("car_taxi", 5.0, 1.86, 2.9, 0.33, 0.98, 0.92, 1.45, 0.74, 0.9, (-1.3, -0.65, 0.55, 1.2), sign=True, lo=lo)
        car3("car_hatch", 4.1, 1.78, 2.6, 0.31, 0.85, 0.9, 1.44, 0.72, 0.95, (-1.92, -1.78, 0.45, 1.02), hatch=True, lo=lo)
        car3("car_suv", 4.6, 1.86, 2.69, 0.36, 0.9, 1.04, 1.68, 0.92, 1.05, (-2.18, -2.0, 0.55, 1.1), hatch=True, sill=0.42, tumble=0.09, flat_roof=True, lo=lo)
        car3("car_van", 5.4, 2.0, 3.4, 0.36, 0.85, 1.08, 2.08, 1.0, 1.95, (-2.66, -2.6, 1.7, 2.12), hatch=True, sill=0.42, tumble=0.04, inset=0.05, steel=True, flat_roof=True, van=True, lo=lo)
