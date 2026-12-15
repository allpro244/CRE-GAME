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
         sill=0.3, hatch=False, sign=False, steel=False, lo=False, flat_roof=False, van=False,
         kind="car", p=None, y0=0.0, axles=None, rake_f=20.0, rake_r=15.0, corner=None):
    """cab = (rear screen base y, rear screen top y, front screen top y, front screen base y).
    kind: "car", "cab" (a truck's cab: no wheels, lamps of its own; drawn into p at y0) or "bus".
    rake_f, rake_r: the ends lean back from the bumper to the bonnet or boot lip, in degrees."""
    own = p is None
    target = p
    p = Part()
    cr, crt, cft, cf = cab
    h = L / 2
    axle_f = h - oh_f
    wheel_y = axles if axles is not None else (axle_f, axle_f - wb)
    bus = kind == "bus"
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
        r = corner if corner is not None else (0.42 if not van else 0.25)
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
                        return PAINT
                    if abs(ym - b_pil) < 0.05:
                        return BLACK
                    return GLASS
                # side glass, with the A, B and C pillars
                pillar = ym > cf - 0.09 or ym < cr + 0.12 or abs(ym - (crt + cft) / 2 + 0.05) < 0.06
                if hatch:
                    pillar = pillar or ym < cr + 0.2
                if abs(ym - (crt + cft) / 2 + 0.05) < 0.06:
                    return BLACK                    # the B pillar
                return PAINT if pillar else GLASS
            if jj in (8, 9) and (ym > cft - 0.01 or ym < crt + 0.01):
                return GLASS                        # windscreen, rear screen
        return PAINT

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
    for ring, _, _ in (rings[0], rings[-1]):
        try:
            f = bm.faces.new(ring)
            for l in f.loops:
                l[col] = PAINT
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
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
    def ry(y, z):
        # a point's y on the raked ends (as the body's vertices were sheared)
        d = h - abs(y)
        if d >= 0.45:
            return y
        k = sstep(1.0 - d / 0.45)
        return y - math.copysign(max(0.0, z - zf) * (tf if y > 0 else tr) * k, y)

    def corner_lamp(zc, hz, front, rgba, n=7):
        # a lamp unit set into the corner: small facets along the plan's curve from the face
        # across the end round onto the wing, each turned to the surface there
        for s in (-1, 1):
            r = corner if corner is not None else (0.42 if not van else 0.25)
            for k in range(n):
                t = k / (n - 1)
                # from 0.2 m in from the corner on the end face, round to 0.15 m onto the side
                if t < 0.45:
                    x = W / 2 - r - 0.2 * (1.0 - t / 0.45)
                    y = h - 0.004
                    yaw = 0.0
                else:
                    a = (t - 0.45) / 0.55 * (math.pi / 2) * 0.85
                    x = W / 2 - r + r * math.sin(a)
                    y = h - r + r * math.cos(a)
                    yaw = a
                yy = y if front else -y
                inn = 0.018
                xx = x - (inn * math.sin(yaw))
                yy = yy - math.copysign(inn * math.cos(yaw), yy)
                p.box((s * xx, ry(yy, zc), zc), (0.11, 0.05, hz), rgba,
                      rot=Matrix.Rotation(-s * yaw if front else s * yaw, 3, "Z"))
    # lamps set into the corners, wrapping onto the wings
    if bus:
        for s in (-1, 1):
            p.box((s * (W / 2 - 0.35), h + 0.005, sill + 0.45), (0.36, 0.05, 0.16), HEAD)
            p.box((s * (W / 2 - 0.15), -h - 0.005, sill + 0.6), (0.2, 0.05, 0.4), TAIL)
    else:
        corner_lamp(nose - 0.07, 0.085, True, HEAD)
        if kind != "cab":
            corner_lamp((deck_r - 0.08) if not hatch else min(deck_r + 0.1, roof - 0.3), 0.1, False, TAIL)
    for s in (-1, 1):
        if not bus:
            p.box((s * (halfw(h - 0.45) + 0.003), h - 0.45, nose - 0.12), (0.02, 0.08, 0.035), AMBER)
        if not lo:
            # the mirror on its arm by the A pillar; door handles on the shoulder
            big = kind in ("cab", "bus")
            mz = belt + (0.5 if big else 0.1)
            p.box((s * (halfw(cf) + (0.2 if big else 0.07)), cf - 0.12, mz), (0.06 if big else 0.12, 0.08, 0.3 if big else 0.1), BLACK if big else PAINT)
            p.bar(Vector((s * (halfw(cf) - 0.02), cf - 0.1, mz - 0.04)), Vector((s * (halfw(cf) + (0.18 if big else 0.05)), cf - 0.12, mz - 0.01)), 0.02, BLACK)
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
    else:
        # the grille: a dark mouth with chrome bars, set back on the rake; the bumpers' black
        # lower lips, tucked under the body; plain plates
        gz = nose - 0.14
        big = kind == "cab"
        p.box((0, ry(h, gz) + 0.004, gz), (W * (0.6 if big else 0.42), 0.03, 0.4 if big else 0.12), BLACK)
        if not lo:
            for k in range(6 if big else 3):
                zz = gz - (0.16 if big else 0.04) + k * (0.07 if big else 0.04)
                p.box((0, ry(h, zz) + 0.02, zz), (W * (0.58 if big else 0.4), 0.01, 0.01), CHROME)
        p.box((0, h - 0.04, sill - 0.02), (W * 0.82, 0.08, 0.1), BLACK)
        if kind != "cab":
            p.box((0, -h + 0.04, sill - 0.02), (W * 0.84, 0.08, 0.1), BLACK)
            pz = deck_r - 0.3 if not hatch else sill + 0.22
            p.box((0, ry(-h, pz) - 0.008, pz), (0.52, 0.012, 0.11), PLATE)
        p.box((0, ry(h, sill + 0.13) + 0.012, sill + 0.13), (0.52, 0.012, 0.11), PLATE)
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


def car_kit():
    # dimensions of real cars of each kind (wheelbase, overhangs, heights in metres):
    # a mid-size sedan ~4.85 x 1.85 x 1.45, wheelbase 2.83; a yellow cab (a sedan cab ~5.0 long);
    # a compact SUV ~4.6 x 1.86 x 1.68, wheelbase 2.69; a hatch ~4.1 x 1.78 x 1.45; a full-size van
    # ~5.4 x 2.0 x 2.1, wheelbase 3.4. The bonnet falls ~10 cm to its lip; the ends rake back.
    for lo in (False, True):
        car3("car_sedan", 4.85, 1.85, 2.83, 0.33, 0.95, 0.92, 1.44, 0.83, 0.88, (-1.25, -0.6, 0.55, 1.18), lo=lo)
        car3("car_taxi", 5.0, 1.86, 2.9, 0.33, 0.98, 0.92, 1.45, 0.83, 0.88, (-1.3, -0.65, 0.55, 1.2), sign=True, lo=lo)
        car3("car_hatch", 4.1, 1.78, 2.6, 0.31, 0.85, 0.9, 1.44, 0.8, 0.95, (-1.92, -1.78, 0.45, 1.02), hatch=True, lo=lo, rake_r=8.0)
        car3("car_suv", 4.6, 1.86, 2.69, 0.36, 0.9, 1.04, 1.68, 0.96, 1.05, (-2.18, -2.0, 0.55, 1.1), hatch=True, sill=0.42, tumble=0.09, flat_roof=True, lo=lo, rake_r=8.0)
        car3("car_van", 5.4, 2.0, 3.4, 0.36, 0.85, 1.08, 2.08, 1.02, 1.95, (-2.66, -2.6, 1.5, 2.08), hatch=True, sill=0.42, tumble=0.04, inset=0.05, steel=True, flat_roof=True, van=True, lo=lo, rake_r=3.0)
        # a 12 m city bus: flat sides, a near-upright screen, a window every 1.25 m bay
        car3("car_bus", 12.0, 2.55, 6.0, 0.5, 2.6, 1.2, 3.0, 1.2, 1.25, (-5.92, -5.9, 5.72, 5.97), hatch=True, sill=0.38,
             tumble=0.02, inset=0.02, steel=True, flat_roof=True, kind="bus", lo=lo, axles=(6.0 - 2.6, -6.0 + 3.4), rake_f=4.0, rake_r=2.0, corner=0.3)
