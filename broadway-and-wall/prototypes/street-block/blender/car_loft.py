# Lofted car bodies for blender/life_kit.py (exec'd into its namespace: Part, PAINT, GLASS,
# HEAD, TAIL, BLACK, GREY, RIM, DARKRIM, WALL, CHROME, PLATE, AMBER, math, bmesh, bpy,
# Vector, Matrix).
#
# A body is lofted through cross-sections along its length (+y forward): each section a
# rounded ring whose half-width follows a superellipse in plan, its sides tucking in to a
# narrower glasshouse (tumblehome), its top following the bonnet, the windscreen, the
# roof, the rear screen and the boot; the sections over the wheels lift their bottom to the
# arch. The ring's faces between the window line and the roof line are glass inside the
# cabin, except at the pillars; the rest is paint. Subdivided once (Catmull-Clark) for the
# near model; the far model (_lo) is the loft itself.


def _loft_body(p, L, W, belt, roof, nose, tail, cab, wheel_y, wr, sub, hatch=False, glass_tint=GLASS, y0=0.0, z0=0.3, plan_n=6.5, posts=0.0):
    """cab = (rear base, rear top, front top, front base) along y; wheel_y = the axles."""
    cr, crt, cft, cf = cab
    N = 30 if posts == 0.0 else 90
    ys = [-L / 2 + L * (0.5 - 0.5 * math.cos(math.pi * i / (N - 1))) for i in range(N)]

    def lerp(a, b, t):
        return a + (b - a) * max(0.0, min(1.0, t))

    def top_of(y):
        # the line along the top: nose -> bonnet -> windscreen -> roof -> rear screen -> boot -> tail
        if y >= cf:
            return lerp(belt, nose, (y - cf) / (L / 2 - cf)) - 0.04 * ((y - cf) / (L / 2 - cf)) ** 2
        if y >= cft:
            return lerp(roof, belt, (y - cft) / (cf - cft)) + 0.03 * math.sin(math.pi * (y - cft) / (cf - cft))
        if y >= crt:
            return roof + 0.015 * math.sin(math.pi * (y - crt) / (cft - crt))
        if y >= cr:
            return lerp(belt, roof, (y - cr) / (crt - cr)) + 0.03 * math.sin(math.pi * (y - cr) / (crt - cr))
        return lerp(tail, belt, (y + L / 2) / (cr + L / 2))

    def cabin(y):
        return cr <= y <= cf

    def bottom(y):
        b = z0
        for yw in wheel_y:
            d = y - yw
            if abs(d) < wr + 0.06:
                b = max(b, 0.32 + math.sqrt(max(0.0, (wr + 0.06) ** 2 - d * d)))
        return b

    def halfw(y):
        # (the ends stay most of the width: a car's nose and tail are near flat with rounded
        # corners; run to a point they read as a toy's or a bar of soap's)
        t = min(1.0, abs(y) / (L / 2 + 0.001)) * (0.93 if posts == 0.0 else 1.0)
        return W / 2 * (1.0 - t ** plan_n) ** (1.0 / plan_n) + 0.0001

    bm = bmesh.new()
    col = bm.loops.layers.color.new("Col")
    uvl = bm.loops.layers.uv.new("UVMap")
    rings = []
    for y in ys:
        w = halfw(y)
        zb = bottom(y)
        zt = top_of(y)
        inside = cabin(y) and zt > belt + 0.05
        wb = belt
        if inside:
            pts = [(0, zb), (0.9 * w, zb), (w, zb + 0.08), (w * 1.0, (zb + wb) * 0.5), (0.985 * w, wb - 0.05), (0.95 * w, wb + 0.01),
                   (0.95 * w - (zt - wb) * 0.3, zt - 0.06), (0.7 * w, zt), (0, zt + 0.012)]
        else:
            pts = [(0, zb), (0.9 * w, zb), (w, zb + 0.08), (w, (zb + zt) * 0.5), (0.985 * w, zt - 0.06), (0.93 * w, zt - 0.015),
                   (0.82 * w, zt), (0.55 * w, zt + 0.01), (0, zt + 0.015)]
        half = [Vector((x, y + y0, z)) for (x, z) in pts]
        full = half + [Vector((-v.x, v.y, v.z)) for v in reversed(half[1:-1])]
        rings.append([bm.verts.new(v) for v in full])
    K = len(rings[0])
    H = 9   # points in a half ring

    def region(i, j, y0, y1):
        """which part the face between sections i,i+1 and ring points j,j+1 is"""
        jj = j if j < H - 1 else (K - 1 - j) - 1     # mirror to the half
        ym = (y0 + y1) / 2
        if jj == 0:
            return BLACK                                  # the underbody
        if cabin(ym) and top_of(ym) > belt + 0.05:
            side = jj == 5                                # side windows
            top_band = jj in (6, 7)                       # windscreen / roof / rear screen
            if side:
                pillar = ym > cf - 0.1 or ym < cr + 0.12 or abs(ym - (crt + cft) / 2 + 0.05) < 0.07
                if posts > 0.0:
                    # a bus: window posts every bay, not a B pillar
                    pillar = ym > cf - 0.1 or ym < cr + 0.12 or (ym / posts - math.floor(ym / posts)) < 0.09
                if hatch and ym < crt:
                    pillar = pillar or ym < cr + 0.25
                # the B pillar between the doors' windows is black trim, as on most cars
                if posts == 0.0 and abs(ym - (crt + cft) / 2 + 0.05) < 0.07:
                    return BLACK
                return PAINT if pillar else glass_tint
            if top_band:
                if ym > cft or ym < crt:
                    return glass_tint                     # the screens
                return PAINT
        return PAINT

    for i in range(N - 1):
        for j in range(K):
            a, b = rings[i][j], rings[i][(j + 1) % K]
            c, d = rings[i + 1][(j + 1) % K], rings[i + 1][j]
            try:
                f = bm.faces.new((a, b, c, d))
            except ValueError:
                continue
            rg = region(i, j, ys[i], ys[i + 1])
            for l in f.loops:
                l[col] = rg
                l[uvl].uv = (0, 0)
    for ring in (rings[0], rings[-1]):
        try:
            f = bm.faces.new(ring)
            for l in f.loops:
                l[col] = PAINT
        except ValueError:
            pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0005)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("body")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("body", me)
    bpy.context.scene.collection.objects.link(ob)
    if sub:
        m = ob.modifiers.new("s", "SUBSURF")
        m.levels = 1
        m.render_levels = 1
        for o in bpy.context.scene.objects:
            o.select_set(o == ob)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.object.modifier_apply(modifier="s")
    p.bm.from_mesh(ob.data)
    bpy.data.objects.remove(ob, do_unlink=True)
    return halfw, top_of, bottom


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
                p.cyl((xo, y, r), r * 0.64, w + 0.008, GREY if steel else RIM, axis="x", seg=10)
                p.cyl((xo, y, r), r * 0.22, w + 0.014, DARKRIM, axis="x", seg=8)
                continue
            p.cyl((xo, y, r), r * 0.84, w + 0.004, WALL, axis="x", seg=24)        # the sidewall
            p.cyl((xo, y, r), r * 0.7, w + 0.008, DARKRIM, axis="x", seg=20)      # the rim's lip, in shadow
            if steel:
                p.cyl((xo, y, r), r * 0.64, w + 0.012, GREY, axis="x", seg=20)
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


def car2(name, L=4.6, W=1.8, belt=0.95, roof=1.42, nose=0.72, tail=0.86, cab=None, wb=2.7, wr=0.32,
         sign=False, hatch=False, steel=False, lo=False, van=False):
    p = Part()
    if cab is None:
        cab = (-1.35, -0.75, 0.45, 1.05)
    wheel_y = (wb / 2 + 0.05, -wb / 2 + 0.05)
    halfw, top_of, bottom = _loft_body(p, L, W, belt, roof, nose, tail, cab, wheel_y, wr, not lo, hatch=hatch)
    cr, crt, cft, cf = cab
    h = L / 2
    # lamps: headlamps swept round the front corners, tail lamps wrapping the rear ones
    for s in (-1, 1):
        # headlamps: a lens swept back round the corner, a projector and a daytime strip in it
        for t, (dy, dx, ww) in enumerate(((0.0, 0.0, 0.22), (-0.09, 0.15, 0.16), (-0.2, 0.25, 0.1))):
            yy = h - 0.07 + dy
            x = s * (halfw(yy) * 0.62 + dx * 0.55)
            p.box((x, yy, nose - 0.1 - 0.01 * t), (ww, 0.08, 0.11 - 0.015 * t), HEAD, rot=Matrix.Rotation(-s * (0.35 + 0.35 * t), 3, "Z"))
        p.cyl((s * halfw(h - 0.07) * 0.58, h - 0.02, nose - 0.1), 0.035, 0.02, CHROME, axis="y", seg=10)
        p.box((s * halfw(h - 0.07) * 0.66, h - 0.03, nose - 0.155), (0.24, 0.02, 0.012), (1.0, 1.0, 0.95, 0.5))
        # tail lamps: across the corner and wrapping onto the side, a reversing lens in them
        for t, (dy, dx, ww) in enumerate(((0.0, 0.0, 0.3), (0.12, 0.2, 0.16))):
            yy = -h + 0.06 + dy
            x = s * (halfw(yy) * 0.66 + dx * 0.5)
            p.box((x, yy, tail - 0.1), (ww, 0.08, 0.13), TAIL, rot=Matrix.Rotation(s * (0.3 + 0.6 * t), 3, "Z"))
        p.box((s * halfw(-h + 0.06) * 0.5, -h + 0.02, tail - 0.1), (0.07, 0.02, 0.05), (0.9, 0.9, 0.88, 0.5))
        p.box((s * halfw(h - 0.25) * 0.98, h - 0.25, nose - 0.13), (0.03, 0.1, 0.05), AMBER)
    # grille and lower intake, the bumpers' black lips, number plates
    p.box((0, h + 0.005, nose - 0.17), (W * 0.42, 0.04, 0.14), BLACK)
    p.box((0, h - 0.02, 0.4), (W * 0.6, 0.06, 0.1), BLACK)
    p.box((0, h + 0.015, 0.47), (0.5, 0.01, 0.11), PLATE)
    p.box((0, -h - 0.005, tail - 0.3), (0.5, 0.01, 0.11), PLATE)
    p.box((0, -h + 0.02, 0.38), (W * 0.8, 0.06, 0.08), BLACK)
    if not lo:
        p.box((0, h + 0.02, nose - 0.08), (W * 0.44, 0.012, 0.012), CHROME)
        for s in (-1, 1):
            # chrome along the window line, door handles, mirrors, a wiper pair
            p.bar((s * halfw(0) * 0.955, cr + 0.15, belt + 0.012), (s * halfw(0) * 0.955, cf - 0.12, belt + 0.012), 0.014, CHROME)
            for yy in (cf - 0.55, (crt + cft) / 2 - 0.45):
                p.box((s * (halfw(yy) + 0.008), yy, belt - 0.08), (0.02, 0.15, 0.03), CHROME)
            p.box((s * (halfw(cf) + 0.07), cf - 0.08, belt + 0.07), (0.12, 0.07, 0.1), PAINT)
        for k in (-0.28, 0.22):
            p.bar((k * W, cf + 0.03, belt + 0.03), (k * W + 0.4, cf - 0.08, belt + 0.08), 0.016, BLACK)
    if sign:
        p.box((0, (crt + cft) / 2, roof + 0.13), (0.6, 0.24, 0.2), (1.0, 0.95, 0.75, 0.5))
        p.box((0, (crt + cft) / 2, roof + 0.025), (0.4, 0.2, 0.04), BLACK)
    wheels2(p, (-W / 2 + 0.11, W / 2 - 0.11), wheel_y, wr, 0.22, lo=lo, steel=steel)
    p.export(name + ("_lo" if lo else ""))


def car_kit():
    for lo in (False, True):
        car2("car_sedan", lo=lo)
        car2("car_taxi", L=4.8, cab=(-1.45, -0.85, 0.45, 1.05), sign=True, wb=2.8, lo=lo)
        car2("car_hatch", L=4.05, W=1.76, tail=1.02, cab=(-1.8, -1.6, 0.35, 0.95), wb=2.55, hatch=True, lo=lo)
        car2("car_suv", L=4.75, W=1.92, belt=1.08, roof=1.72, nose=0.92, tail=1.12, cab=(-2.15, -1.9, 0.55, 1.05), wb=2.8, wr=0.36, hatch=True, lo=lo)
        car2("car_van", L=5.3, W=2.0, belt=1.12, roof=2.2, nose=0.95, tail=2.08, cab=(-2.62, -2.55, 1.35, 1.75), wb=3.3, wr=0.36, hatch=True, steel=True, lo=lo)


def bus2(lo=False):
    """A city bus: a long rounded box lofted like the cars, a deep window band with posts,
    a near-vertical screen, a destination display, a door, steel wheels."""
    p = Part()
    L, W = 12.0, 2.5
    wheel_y = (L / 2 - 2.6, -L / 2 + 3.4)
    _loft_body(p, L, W, 1.25, 3.02, 2.95, 2.95, (-5.93, -5.9, 5.78, 5.96), wheel_y, 0.5, not lo,
               z0=0.35, plan_n=12.0, posts=1.25)
    h = L / 2
    p.box((0, h + 0.005, 2.78), (1.5, 0.04, 0.22), (1.0, 0.68, 0.1, 0.5))            # the destination
    for s in (-1, 1):
        p.box((s * 0.85, h + 0.01, 0.72), (0.36, 0.05, 0.16), HEAD)
        p.box((s * 1.0, -h - 0.01, 0.85), (0.24, 0.05, 0.36), TAIL)
    p.box((0, h + 0.02, 0.45), (W * 0.95, 0.1, 0.22), BLACK)
    p.box((0, -h - 0.02, 0.45), (W * 0.95, 0.1, 0.22), BLACK)
    # the front door on the kerb side (+x), glazed, with its frame
    p.box((W / 2 + 0.005, h - 1.0, 1.6), (0.02, 1.1, 2.3), GLASS)
    p.box((W / 2 + 0.01, h - 1.0, 1.6), (0.02, 0.05, 2.3), BLACK)
    p.box((0, 0, 3.08), (W * 0.7, L * 0.45, 0.16), (0.7, 0.7, 0.7, 0.0))               # roof pod
    wheels2(p, (-W / 2 + 0.16, W / 2 - 0.16), wheel_y, 0.5, 0.3, lo=lo, steel=True)
    p.export("car_bus" + ("_lo" if lo else ""))
