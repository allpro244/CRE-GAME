# Broadway & Wall — the street kit: low-poly street furniture, harbour and trees for the
# Godot city (godot/streets.gd places them from the game's data as MultiMeshes).
#
#   blender -b --python blender/street_kit.py      # writes assets/props/street_kit/<part>.glb
#
# Every part is a few hundred triangles at most, origin on the ground at its middle,
# and its materials are plain colours named for what they are (Godot swaps some:
# a car's "paint" takes the instance colour, a fountain's "water" the water shader).
# Blender: z up, metres. Cars point along +Y (Godot -Z after the glTF export).
import bpy, bmesh, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "assets", "props", "street_kit")
os.makedirs(OUT, exist_ok=True)

MATS = {}


def mat(name, rgb, rough=0.6, metal=0.0, emit=None):
    if name in MATS:
        return MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*rgb, 1.0)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    # no emission in the exported file: a glTF emissive material compiles its own shader
    # variant in Godot at load (611 ms, the street kit's whole load); streets.gd gives the
    # glowing parts (advert, globe, screen, shedlight) its glow.gdshader by material name
    _ = emit
    MATS[name] = m
    return m


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    MATS.clear()


class Part:
    """One part: a bmesh with a material index per face."""

    def __init__(self):
        self.bm = bmesh.new()
        self.mats = []

    def mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def box(self, m, c, s, rz=0.0, rx=0.0):
        """box centred at c=(x,y,z) of size s=(sx,sy,sz), tipped rx about x, then turned rz about z"""
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        vs = r["verts"]
        bmesh.ops.scale(self.bm, vec=s, verts=vs)
        if rx:
            from mathutils import Matrix
            bmesh.ops.rotate(self.bm, verts=vs, cent=(0, 0, 0), matrix=Matrix.Rotation(rx, 3, "X"))
        if rz:
            from mathutils import Matrix
            bmesh.ops.rotate(self.bm, verts=vs, cent=(0, 0, 0), matrix=Matrix.Rotation(rz, 3, "Z"))
        bmesh.ops.translate(self.bm, vec=c, verts=vs)
        k = self.mi(m)
        for f in {f for v in vs for f in v.link_faces}:
            f.material_index = k

    def cyl(self, m, c, r, h, seg=10, axis="Z", r2=None):
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
        vs = res["verts"]
        from mathutils import Matrix
        if axis == "X":
            bmesh.ops.rotate(self.bm, verts=vs, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "Y"))
        elif axis == "Y":
            bmesh.ops.rotate(self.bm, verts=vs, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"))
        bmesh.ops.translate(self.bm, vec=c, verts=vs)
        k = self.mi(m)
        for f in {f for v in vs for f in v.link_faces}:
            f.material_index = k

    def prism(self, m, prof, x0, x1):
        """a profile prof=[(y,z)...] (convex, counter-clockwise seen from +x) extruded from x0 to x1"""
        a = [self.bm.verts.new((x0, y, z)) for y, z in prof]
        b = [self.bm.verts.new((x1, y, z)) for y, z in prof]
        k = self.mi(m)
        fs = [self.bm.faces.new(list(reversed(a))), self.bm.faces.new(b)]
        n = len(prof)
        for i in range(n):
            j = (i + 1) % n
            fs.append(self.bm.faces.new([a[i], a[j], b[j], b[i]]))
        for f in fs:
            f.material_index = k

    def slab(self, m, plan, z0, z1):
        """a convex plan polygon [(x, y)...] counter-clockwise, extruded from z0 to z1"""
        a = [self.bm.verts.new((x, y, z0)) for x, y in plan]
        b = [self.bm.verts.new((x, y, z1)) for x, y in plan]
        k = self.mi(m)
        fs = [self.bm.faces.new(list(reversed(a))), self.bm.faces.new(b)]
        n = len(plan)
        for i in range(n):
            j = (i + 1) % n
            fs.append(self.bm.faces.new([a[i], a[j], b[j], b[i]]))
        for f in fs:
            f.material_index = k

    def save(self, name, recalc=True, smooth=()):
        me = bpy.data.meshes.new(name)
        if recalc:
            bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me)
        for m in self.mats:
            me.materials.append(m)
        for p in me.polygons:
            p.use_smooth = self.mats[p.material_index].name in smooth
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        if len(self.mats) > 1:
            # one mesh a material: Godot then uses each imported mesh as it is (splitting
            # surfaces at load cost ~240 ms), each with its own swapped material
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.mesh.separate(type="MATERIAL")
            bpy.ops.object.mode_set(mode="OBJECT")
            for o in bpy.context.scene.objects:
                o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", use_selection=True, export_apply=True)
        print("KIT", name, len(me.polygons), "faces")


# Cars: parked cars use the life step's car kit (blender/life_kit.py), one kit for moving and parked.

# ------------------------------------------------------------------ furniture


def signal():
    """New York's signalled corner (photographs of First and Tenth Avenue): an eight-sided pole of galvanized steel on a cast
    foot, a bent mast arm out over the street (+y), a short cross arm on the pole's top, and at the arm's tip two heads at right
    angles. The one looking along -x faces the traffic that comes up to the corner (along +x), the one looking along +y the side
    street's. A third hangs on the pole for the near lane, and two walk signs below it face those who come over the side street
    (+x) and over this one (+y). Two street-name blades (blank green), a push-button box.
    Heads are yellow, paint of many summers, with a deep visor over each lens, black within. The lenses (lamp_red/amber/green,
    ped_walk/ped_stop) are lit by godot/signal_lamp.gdshader, which reads from a lens' normal what traffic it faces.
    (The two wires that hold the arm are left out: from 30 m on they are thinner than a pixel, a row of blinking dots.)"""
    reset()
    steel = mat("galvanized", (0.255, 0.263, 0.268), 0.6)
    dark = mat("mastarm", (0.095, 0.098, 0.10), 0.65)
    yellow = mat("signalyellow", (0.170, 0.112, 0.021), 0.6)
    black = mat("signalblack", (0.012, 0.012, 0.012), 0.7)
    blade = mat("blade", (0.012, 0.115, 0.055), 0.45)
    p = Part()
    # (flat sides face the street: turned by a 16th of a turn)
    _eight(p, steel, [(0.20, 0.0), (0.20, 0.10), (0.155, 0.16), (0.145, 0.52), (0.105, 0.60), (0.066, 6.45), (0.080, 6.47), (0.080, 6.55), (0.0, 6.62)])
    # the mast arm: it leaves the pole steeply and lies nearly level over the lanes
    _eight(p, steel, [(0.125, 4.52), (0.125, 4.94)], True)
    _tube(p, dark, [(0, 0.05, 4.72), (0, 1.2, 5.32), (0, 2.5, 5.80), (0, 3.9, 6.08), (0, 5.25, 6.16)], 0.062, 0.036, 6)
    p.cyl(dark, (0, 0, 6.28), 0.026, 1.0, 6, "X")
    # the pair at its tip, between two short arms round a pipe
    y = 5.2
    p.cyl(steel, (0, y, 5.55), 0.024, 1.18, 6)
    signal_head(p, yellow, black, (-0.10, y - 0.17, 5.48), 0)
    signal_head(p, yellow, black, (0.17, y + 0.10, 5.48), 1)
    for z in (5.00, 5.96):
        p.box(yellow, (0.0, y - 0.085, z), (0.05, 0.22, 0.03))
        p.box(yellow, (0.085, y, z), (0.22, 0.05, 0.03))
    # the one on the pole
    signal_head(p, yellow, black, (-0.05, 0.36, 3.35), 0)
    for z in (2.87, 3.83):
        p.box(yellow, (0.0, 0.21, z), (0.05, 0.36, 0.03))
    # the walk signs: a yellow box, a black face, the hand over the man
    for turn in (0, 1):
        def at(out, side, z):      # (out: the way it looks, +x or +y)
            return (out, side, z) if turn == 0 else (side, out, z)
        def size(deep, wide, high):
            return (deep, wide, high) if turn == 0 else (wide, deep, high)
        z = 2.62 if turn == 0 else 2.36
        p.box(yellow, at(0.24, 0.0, z), size(0.17, 0.44, 0.42))
        p.box(black, at(0.327, 0.0, z), size(0.012, 0.37, 0.35))
        for name, dx in (("ped_stop", -0.085), ("ped_walk", 0.085)):
            _pane(p, mat(name, (0.1, 0.1, 0.1), 0.2), at(0.335, dx, z), turn, 0.13, 0.22)
    p.box(mat("button", (0.170, 0.112, 0.021), 0.6), (-0.12, 0.0, 1.1), (0.06, 0.12, 0.2))
    # the blades, one under the other
    p.box(blade, (-0.47, 0.0, 4.30), (0.78, 0.02, 0.23))
    p.box(blade, (0.0, 0.47, 4.05), (0.02, 0.78, 0.23))
    p.save("signal", recalc=False)


def _eight(p, m, prof, flat=False):
    """an eight-sided pole from a profile [(r, z), ...], its flats square to x and y, every side of it lit as the flat it is"""
    k = p.mi(m)
    def ring(r, z):
        return [p.bm.verts.new((math.cos((i + 0.5) / 8 * math.tau) * r, math.sin((i + 0.5) / 8 * math.tau) * r, z)) for i in range(8)]
    for (r0, z0), (r1, z1) in zip(prof, prof[1:]):
        a = ring(r0, z0)
        b = ring(r1, z1) if r1 else [p.bm.verts.new((0, 0, z1))] * 8
        for i in range(8):
            j = (i + 1) % 8
            p.bm.faces.new(list(dict.fromkeys([a[i], a[j], b[j], b[i]]))).material_index = k
    if flat:
        for (r, z), up in ((prof[0], False), (prof[-1], True)):
            a = ring(r, z)
            p.bm.faces.new(a if up else list(reversed(a))).material_index = k


def _pane(p, m, c, turn, wide, high):
    """an upright sheet at c that looks along +x, or along +y (turn 1)"""
    w, h = wide / 2, high / 2
    at = [(0, -w, -h), (0, w, -h), (0, w, h), (0, -w, h)] if turn == 0 else [(w, 0, -h), (-w, 0, -h), (-w, 0, h), (w, 0, h)]
    p.bm.faces.new([p.bm.verts.new((c[0] + q[0], c[1] + q[1], c[2] + q[2])) for q in at]).material_index = p.mi(m)


def signal_head(p, yellow, black, c, turn):
    """a three-lamp head round c, looking along -x, or along +y (turn 1): three boxes with cut edges, and over each lens a visor
    as deep as the lens is wide, open below"""
    def q(out, side, up):      # (out: the way it looks; side: to its left)
        return (c[0] - out, c[1] + side, c[2] + up) if turn == 0 else (c[0] + side, c[1] + out, c[2] + up)
    W, D, H, E = 0.148, 0.095, 0.148, 0.035      # half a box's width and depth, half its height, its cut edge
    plan = [(D, -W + E), (D, W - E), (D - E, W), (-D + E, W), (-D, W - E), (-D, -W + E), (-D + E, -W), (D - E, -W)]
    for i, name in enumerate(("lamp_red", "lamp_amber", "lamp_green")):
        z = 0.304 * (1 - i)
        for a, b in zip(plan, plan[1:] + plan[:1]):
            _outward(p, yellow, [q(*a, z - H), q(*b, z - H), q(*b, z + H), q(*a, z + H)], c, q, z)
        _outward(p, yellow, [q(*a, z + H) for a in plan], c, q, z)
        _outward(p, yellow, [q(*a, z - H) for a in plan], c, q, z)
        R = 0.114
        ring = [(math.cos(t) * R * 0.97, math.sin(t) * R * 0.97) for t in (math.tau * k / 12 for k in range(12))]
        _outward(p, mat(name, (0.1, 0.1, 0.1), 0.2), [q(D + 0.006, s, z + u) for s, u in ring], c, q, z)
        # the visor: longest at the top
        arc = [math.radians(-38 + 256 * k / 8) for k in range(9)]
        for t0, t1 in zip(arc, arc[1:]):
            l0, l1 = (0.10 + 0.115 * (0.5 + 0.5 * math.sin(t)) for t in (t0, t1))
            for m, r, inside in ((yellow, R + 0.006, False), (black, R, True)):
                pts = [q(D, math.cos(t0) * r, z + math.sin(t0) * r), q(D + l0, math.cos(t0) * r, z + math.sin(t0) * r), q(D + l1, math.cos(t1) * r, z + math.sin(t1) * r), q(D, math.cos(t1) * r, z + math.sin(t1) * r)]
                _outward(p, m, pts, c, q, z, inside, True)


def _outward(p, m, pts, c, q, z, inside=False, visor=False):
    """a face of a signal's head that looks away from the middle of its box (a visor's: from the lens' axis; inside: toward it)"""
    from mathutils import Vector
    v = [Vector(x) for x in pts]
    n = (v[1] - v[0]).cross(v[2] - v[0])
    mid = sum(v, Vector()) / len(v)
    o = Vector(q(0.0, 0.0, z))
    way = mid - o
    if visor:
        axis = Vector(q(1.0, 0.0, z)) - o
        way -= axis * way.dot(axis)
    if (n.dot(way) < 0) != inside:
        v.reverse()
    p.bm.faces.new([p.bm.verts.new(x) for x in v]).material_index = p.mi(m)


def namepost():
    """a corner post with two crossed street-name blades (blank green)"""
    reset()
    pole = mat("pole", (0.03, 0.035, 0.03), 0.5, 0.5)
    blade = mat("blade", (0.02, 0.18, 0.08), 0.4)
    p = Part()
    p.cyl(pole, (0, 0, 1.6), 0.045, 3.2, 8)
    p.box(blade, (0, 0.5, 3.0), (0.03, 1.0, 0.22))
    p.box(blade, (0.5, 0, 3.26), (1.0, 0.03, 0.22))
    p.cyl(pole, (0, 0, 3.4), 0.06, 0.06, 8)
    p.save("namepost")


def bollard():
    reset()
    iron = mat("iron", (0.08, 0.08, 0.08), 0.5, 0.7)
    p = Part()
    p.cyl(iron, (0, 0, 0.3), 0.2, 0.6, 10)
    p.cyl(iron, (0, 0, 0.65), 0.3, 0.1, 10)
    p.save("bollard")


def lathe(p, m, prof, seg=32):
    """a surface of revolution about z from a profile [(r, z), ...] (bottom to top)"""
    rings = []
    for (r, z) in prof:
        rings.append([p.bm.verts.new((math.cos(i / seg * math.tau) * r, math.sin(i / seg * math.tau) * r, z)) for i in range(seg)] if r else [p.bm.verts.new((0, 0, z))] * seg)
    k = p.mi(m)
    for j in range(len(rings) - 1):
        for i in range(seg):
            i2 = (i + 1) % seg
            q = [rings[j][i], rings[j][i2], rings[j + 1][i2], rings[j + 1][i]]
            f = p.bm.faces.new(list(dict.fromkeys(q)))      # (a point on the axis is one corner)
            f.material_index = k


def subway():
    """A subway entrance on the footway: an iron balustrade round the stair opening,
    two green globe lamps at the open end (+y), a name plate. The stair is drawn as
    dark treads stepping away on the opening's floor (the footway is not cut)."""
    reset()
    iron = mat("iron", (0.1, 0.16, 0.12), 0.45, 0.6)
    dark = mat("stairdark", (0.03, 0.03, 0.03), 0.9)
    tread = mat("tread", (0.16, 0.15, 0.14), 0.8)
    globe = mat("globe", (0.3, 0.75, 0.4), 0.2, emit=(0.2, 0.9, 0.35))
    plate = mat("plate", (0.9, 0.9, 0.86), 0.4)
    p = Part()
    L, Wd = 5.2, 1.9
    p.box(dark, (0, 0, 0.004), (Wd, L, 0.008))
    for i in range(10):          # treads, darker as they go down and away from +y
        y = L / 2 - 0.25 - i * 0.48
        p.box(tread, (0, y, 0.01), (Wd - 0.15, 0.06, 0.004))
    for x in (-Wd / 2, Wd / 2):
        p.box(iron, (x, 0, 0.95), (0.06, L, 0.07))        # top rail
        p.box(iron, (x, 0, 0.12), (0.08, L, 0.24))        # plinth
        for k in range(14):
            p.box(iron, (x, -L / 2 + 0.2 + k * (L - 0.4) / 13, 0.55), (0.025, 0.025, 0.8))
    p.box(iron, (0, -L / 2, 0.95), (Wd, 0.07, 0.07))
    p.box(iron, (0, -L / 2, 0.12), (Wd, 0.08, 0.24))
    for k in range(6):
        p.box(iron, (-Wd / 2 + 0.2 + k * (Wd - 0.4) / 5, -L / 2, 0.55), (0.025, 0.025, 0.8))
    for x in (-Wd / 2, Wd / 2):
        p.cyl(iron, (x, L / 2, 1.15), 0.07, 2.3, 8)
        p.cyl(globe, (x, L / 2, 2.45), 0.2, 0.34, 10)
        p.cyl(iron, (x, L / 2, 2.67), 0.1, 0.08, 8)
    p.box(plate, (0, L / 2, 1.9), (Wd - 0.1, 0.03, 0.3))
    p.box(iron, (0, L / 2 + 0.01, 1.9), (Wd - 0.04, 0.02, 0.36))
    p.save("subway")


# ------------------------------------------------------------------ the harbour

def pile():
    """a timber pile under a pier deck, origin at the water line, 2.5 m below to the deck"""
    reset()
    wood = mat("pilewood", (0.22, 0.17, 0.12), 0.9)
    tar = mat("tar", (0.06, 0.06, 0.05), 0.7)
    p = Part()
    p.cyl(wood, (0, 0, 0.0), 0.17, 1.4, 8)
    p.cyl(tar, (0, 0, -0.9), 0.18, 1.0, 8)
    p.save("pile")


def boat():
    """a small motor launch, bow toward +y: a hull that narrows to the bow and flares above
    the waterline, a rubbing strake, a deck, a cabin with a raked windscreen, seats in the
    cockpit, an outboard on the transom; the hull's 'paint' takes the instance colour"""
    reset()
    paint = mat("paint", (0.8, 0.8, 0.8), 0.35, 0.1)
    deck = mat("boatdeck", (0.55, 0.45, 0.32), 0.7)
    white = mat("cabin", (0.85, 0.85, 0.83), 0.4)
    glass = mat("glass", (0.02, 0.03, 0.04), 0.08, 0.2)
    anti = mat("antifoul", (0.2, 0.03, 0.02), 0.8)
    trim = mat("strake", (0.05, 0.05, 0.05), 0.6)
    motor = mat("outboard", (0.04, 0.04, 0.045), 0.4, 0.3)
    p = Part()
    L, W = 8.0, 2.7

    # the hull lofted through stacked rings: a V bottom (narrow keel), the bilge turning
    # round to near-vertical topsides, the sheer rising toward the bow; the waterline
    # divides antifouling below from paint above
    def ring(k, z, sheer):
        pts = []
        n = 9
        for i in range(n + 1):                      # starboard, stern to bow
            t = i / n
            y = -L / 2 + L * t
            w = W / 2 * k * (1.0 if t < 0.55 else math.cos((t - 0.55) / 0.45 * math.pi / 2) ** 0.8)
            pts.append((w, y, z + sheer * t * t))
        port = [(-x, y, z) for (x, y, z) in reversed(pts[1:-1])]
        return pts + port
    levels = [(0.12, -0.4, 0.0, anti), (0.55, -0.25, 0.0, anti), (0.86, 0.0, 0.05, paint), (0.97, 0.35, 0.25, paint), (1.0, 0.8, 0.45, paint)]
    rings = [[p.bm.verts.new(v) for v in ring(k, z, sh)] for (k, z, sh, m) in levels]
    for j in range(len(rings) - 1):
        kk = p.mi(levels[j + 1][3] if j > 0 else levels[0][3])
        r0, r1 = rings[j], rings[j + 1]
        for i in range(len(r0)):
            i2 = (i + 1) % len(r0)
            f = p.bm.faces.new([r0[i], r0[i2], r1[i2], r1[i]])
            f.material_index = kk
    kb = p.mi(anti)
    f = p.bm.faces.new(list(reversed(rings[0])))
    f.material_index = kb
    p.slab(trim, [(x, y) for (x, y, z) in ring(1.02, 0, 0)][::1] if False else [(-W / 2 * 1.02, -L / 2), (W / 2 * 1.02, -L / 2), (W / 2 * 1.02, 0.4), (-W / 2 * 1.02, 0.4)], 0.62, 0.7)
    p.slab(deck, [(-W / 2 * 0.92, -L / 2 + 0.1), (W / 2 * 0.92, -L / 2 + 0.1), (W / 2 * 0.92, 0.4), (0.0, L / 2 - 0.6), (-W / 2 * 0.92, 0.4)], 0.8, 0.82)
    # the wheelhouse forward of midships: side profile with a raked windscreen at the front
    # (+y) and a raked back, a cambered roof overhanging a little, glass all round
    house = [(-0.6, 0.82), (1.75, 0.82), (1.75, 1.15), (1.35, 1.75), (-0.45, 1.75), (-0.6, 1.5)]
    p.prism(white, house, -0.85, 0.85)
    # windows: the screen on the raked front, a long light each side, one in the back
    p.prism(glass, [(1.73, 1.2), (1.76, 1.2), (1.4, 1.7), (1.37, 1.7)], -0.75, 0.75)
    for xs in (-0.86, 0.86):
        p.box(glass, (xs, 0.55, 1.45), (0.02, 1.6, 0.34))
    p.box(glass, (0, -0.56, 1.5), (1.4, 0.02, 0.28))
    # the cambered roof: a shallow arch in section, overhanging front and sides
    roof = [(-0.98, 1.75), (0.98, 1.75), (0.85, 1.83), (0.45, 1.89), (0.0, 1.91), (-0.45, 1.89), (-0.85, 1.83)]
    a = [p.bm.verts.new((x, -0.55, z)) for x, z in roof]
    b = [p.bm.verts.new((x, 1.5, z)) for x, z in roof]
    kr = p.mi(white)
    fs = [p.bm.faces.new(list(reversed(a))), p.bm.faces.new(b)]
    for i in range(len(roof)):
        j = (i + 1) % len(roof)
        fs.append(p.bm.faces.new([a[i], a[j], b[j], b[i]]))
    for f in fs:
        f.material_index = kr
    # grab rails along the gunwales on stanchions, and a bow rail
    rail = mat("boatrail", (0.6, 0.62, 0.64), 0.25, 0.9)
    for xs in (-1.0, 1.0):
        for y in (-3.2, -2.0, -0.8, 2.0, 2.8):
            p.box(rail, (xs * (W / 2 - 0.12), y, 1.02), (0.025, 0.025, 0.4))
        p.box(rail, (xs * (W / 2 - 0.12), -2.0, 1.22), (0.03, 2.4, 0.03))
        p.box(rail, (xs * (W / 2 - 0.2), 2.4, 1.22), (0.03, 0.8, 0.03))
    p.box(rail, (0, 3.4, 1.2), (0.6, 0.03, 0.03))
    for x in (-0.6, 0.6):
        p.box(white, (x, -1.6, 1.05), (0.6, 0.55, 0.45))
    p.box(motor, (0, -L / 2 - 0.2, 0.75), (0.4, 0.45, 0.7))
    p.box(motor, (0, -L / 2 - 0.25, 0.15), (0.12, 0.18, 0.7))
    p.save("boat")


def cleat():
    """a mooring cleat on a pier's edge"""
    reset()
    iron = mat("cleat", (0.05, 0.05, 0.05), 0.5, 0.7)
    p = Part()
    p.box(iron, (0, 0, 0.05), (0.12, 0.12, 0.1))
    p.box(iron, (0, 0, 0.12), (0.4, 0.08, 0.05))
    p.save("cleat")


def ferry():
    """a harbour ferry, bow +y, 32 m"""
    reset()
    hull = mat("ferryhull", (0.12, 0.2, 0.32), 0.5)
    white = mat("ferrywhite", (0.92, 0.92, 0.9), 0.4)
    glass = mat("glass", (0.05, 0.07, 0.09), 0.08, 0.2)
    orange = mat("ferryband", (0.85, 0.42, 0.1), 0.5)
    p = Part()
    L, W = 32.0, 9.0
    p.slab(hull, [(-W / 2, -L / 2 + 2), (0, -L / 2), (W / 2, -L / 2 + 2), (W / 2, L / 2 - 6), (0, L / 2), (-W / 2, L / 2 - 6)], -0.6, 1.8)
    p.box(orange, (0, -2, 1.85), (W + 0.02, L - 10, 0.25))
    p.box(white, (0, 0, 3.2), (W - 1.2, L - 10, 2.6))
    p.box(glass, (0, 0, 3.4), (W - 1.15, L - 10.5, 1.0))
    p.box(white, (0, 2, 5.4), (W - 3.0, 8, 1.8))
    p.box(glass, (0, 2, 5.6), (W - 2.95, 8.05, 0.7))
    p.cyl(white, (0, -3, 7.2), 0.6, 2.2, 10)
    p.save("ferry")


def terminal():
    """a ferry terminal shed on the pier head: clapboard walls, a hipped roof, a clock gable on the land side (-y)"""
    reset()
    wall = mat("clapboard", (0.88, 0.9, 0.92), 0.6)
    roof = mat("termroof", (0.25, 0.35, 0.32), 0.5, 0.4)
    glass = mat("glass", (0.05, 0.07, 0.09), 0.08, 0.2)
    trim = mat("termtrim", (0.3, 0.32, 0.3), 0.5)
    p = Part()
    Lx, Ly, H = 12.0, 11.0, 5.0
    p.box(wall, (0, 0, H / 2), (Lx, Ly, H))
    for i in range(5):
        x = -Lx / 2 + 1.6 + i * (Lx - 3.2) / 4
        for y in (-Ly / 2 - 0.01, Ly / 2 + 0.01):
            p.box(glass, (x, y, 2.6), (1.2, 0.02, 2.4))
    p.box(glass, (Lx / 2 + 0.01, 0, 2.6), (0.02, 6, 2.4))
    p.box(glass, (-Lx / 2 - 0.01, 0, 2.6), (0.02, 6, 2.4))
    p.prism(roof, [(-Ly / 2 - 0.5, H), (Ly / 2 + 0.5, H), (1.0, H + 3.0), (-1.0, H + 3.0)], -Lx / 2 - 0.5, Lx / 2 + 0.5)
    p.box(trim, (0, 0, H + 0.1), (Lx + 0.3, Ly + 0.3, 0.2))
    p.box(wall, (0, 0, H + 3.8), (1.6, 1.6, 1.8))
    p.cyl(roof, (0, 0, H + 5.1), 1.2, 0.9, 4, r2=0.05)
    p.cyl(mat("clockface", (0.95, 0.95, 0.9), 0.4), (0, -0.81, H + 3.9), 0.55, 0.03, 16, "Y")
    p.save("terminal")


# ------------------------------------------------------------------ kerbside small parts

def drain():
    """a kerb drain: an iron grate in the gutter (0.9 x 0.45, long side along the kerb, x)"""
    reset()
    iron = mat("drainiron", (0.06, 0.06, 0.06), 0.55, 0.6)
    hole = mat("drainhole", (0.0, 0.0, 0.0), 1.0)
    p = Part()
    p.box(hole, (0, 0, 0.003), (0.9, 0.45, 0.006))
    p.box(iron, (0, 0.215, 0.012), (0.9, 0.04, 0.012))
    p.box(iron, (0, -0.215, 0.012), (0.9, 0.04, 0.012))
    for i in range(9):
        p.box(iron, (-0.42 + i * 0.105, 0, 0.012), (0.035, 0.4, 0.012))
    p.save("drain")


def treepit():
    """a street tree's pit, squared to the kerb (x along it): one flag of 1.5 m left out, dark mulch up to the edge of its
    neighbours, a low iron guard of hoops on three bars. (A pale granite edge drew a white frame round every tree of a street.)"""
    reset()
    mulch = mat("mulch", (0.05, 0.035, 0.025), 1.0)
    iron = mat("guard", (0.02, 0.02, 0.02), 0.5, 0.6)
    p = Part()
    p.box(mulch, (0, 0, 0.004), (1.5, 1.5, 0.008))
    r = 0.72
    for x, y, sx, sy in ((0, r, 2 * r, 0.025), (0, -r, 2 * r, 0.025), (r, 0, 0.025, 2 * r), (-r, 0, 0.025, 2 * r)):
        p.box(iron, (x, y, 0.3), (sx, sy, 0.025))
    for i in range(4):
        for j in range(4):
            if i in (0, 3) or j in (0, 3):
                p.box(iron, (-r + i * 2 * r / 3, -r + j * 2 * r / 3, 0.15), (0.025, 0.025, 0.3))
    p.save("treepit")


def tactile():
    """the warning pad at a crossing's kerb: a 1.2 x 0.6 m plate of truncated domes (x along
    the kerb), safety yellow"""
    reset()
    plate = mat("tactile", (0.75, 0.5, 0.03), 0.6)
    p = Part()
    p.box(plate, (0, 0, 0.006), (1.2, 0.6, 0.012))
    for i in range(8):
        for j in range(4):
            p.cyl(plate, (-0.525 + i * 0.15, -0.225 + j * 0.15, 0.018), 0.035, 0.012, 6, r2=0.025)
    p.save("tactile")


def kerbramp():
    """A dropped kerb at a crossing: a concrete wedge from the footway (z 0.16 at y = 0,
    the kerb line, carried 0.35 m back over the kerb stone) down to the road at y = 1.1
    (+y runs out into the road), flared at the sides, with a field of tactile domes on its
    lower half, in the brick red of New York's corners. 1.6 m wide (x)."""
    reset()
    conc = mat("rampconcrete", (0.2, 0.2, 0.2), 0.85)
    dome = mat("tactile", (0.25, 0.072, 0.054), 0.75)
    p = Part()
    W2 = 0.8
    H = 0.16
    # the ramp body in section along y, extruded across x
    p.prism(conc, [(-0.35, 0.0), (1.1, 0.0), (1.1, 0.04), (0.0, H), (-0.35, H)], -W2, W2)
    # flares either side: triangular wings sloping down to the road
    for sx in (-1, 1):
        a = [p.bm.verts.new(v) for v in ((sx * W2, -0.35, 0.0), (sx * W2, 1.1, 0.0), (sx * W2, -0.35, H), (sx * W2, 0.0, H),
                                          (sx * (W2 + 0.3), -0.35, 0.0), (sx * (W2 + 0.3), -0.35, H))]
        k = p.mi(conc)
        for fv in ([a[0], a[4], a[5], a[2]], [a[2], a[5], a[3]], [a[3], a[5], a[4], a[1]]):
            f = p.bm.faces.new(fv if sx > 0 else list(reversed(fv)))
            f.material_index = k
    # domes on the slope's lower half
    for i in range(10):
        for j in range(4):
            y = 0.45 + j * 0.15
            z = H * (1.0 - y / 1.1) + 0.04 * (y / 1.1)
            p.cyl(dome, (-0.68 + i * 0.15, y, z + 0.006), 0.035, 0.012, 6, r2=0.025)
    p.box(dome, (0, 0.67, H * 0.4 + 0.004), (1.5, 0.5, 0.004))
    p.save("kerbramp")


def ring_xy(p, m, c, r, th, n=20):
    """a thin ring in the x-y plane at c"""
    for i in range(n):
        a0 = i / n * math.tau
        a1 = (i + 1) / n * math.tau
        _limb(p, m, (c[0] + math.cos(a0) * r, c[1] + math.sin(a0) * r, c[2]), (c[0] + math.cos(a1) * r, c[1] + math.sin(a1) * r, c[2]), th / 2, th / 2, 4)


def mailbox():
    """a blue street mailbox (no lettering): a box with a rounded top on four short legs,
    the pull-down chute on its front (+y)"""
    reset()
    blue = mat("mailblue", (0.02, 0.06, 0.25), 0.45, 0.3)
    dark = mat("mailleg", (0.02, 0.02, 0.025), 0.5, 0.5)
    p = Part()
    for x in (-0.22, 0.22):
        for y in (-0.22, 0.22):
            p.box(dark, (x, y, 0.12), (0.05, 0.05, 0.24))
    p.box(blue, (0, 0, 0.72), (0.52, 0.5, 0.96))
    # the rounded top: a half cylinder along y
    p.cyl(blue, (0, 0, 1.2), 0.26, 0.5, 14, "Y")
    p.box(dark, (0, 0.255, 1.02), (0.36, 0.01, 0.14))
    p.box(blue, (0, 0.27, 1.04), (0.38, 0.03, 0.1))
    p.save("mailbox")


def firealarm():
    """a fire-alarm pedestal: a red post on a base, a lantern box on top with a white globe"""
    reset()
    red = mat("alarmred", (0.45, 0.02, 0.01), 0.4, 0.2)
    white = mat("alarmglobe", (0.8, 0.8, 0.75), 0.3, emit=(0.0, 0.0, 0.0))
    p = Part()
    p.cyl(red, (0, 0, 0.12), 0.2, 0.24, 10, r2=0.14)
    p.cyl(red, (0, 0, 0.9), 0.07, 1.5, 10)
    p.box(red, (0, 0, 1.6), (0.24, 0.2, 0.3))
    p.box(red, (0, 0, 1.77), (0.28, 0.24, 0.04))
    p.cyl(white, (0, 0, 1.9), 0.09, 0.2, 10)
    p.cyl(red, (0, 0, 2.02), 0.05, 0.06, 8)
    p.save("firealarm")


def standpipe():
    """a fire department connection on a building's wall (the wall is at y = 0, the pipe
    stands out along +y): a Y of brass on a short stem with two capped inlets, a plate"""
    reset()
    brass = mat("brass", (0.55, 0.38, 0.12), 0.35, 0.9)
    iron = mat("pipeiron", (0.08, 0.08, 0.08), 0.5, 0.6)
    p = Part()
    p.box(iron, (0, 0.01, 0.6), (0.3, 0.02, 0.36))
    _limb(p, brass, (0, 0.0, 0.6), (0, 0.18, 0.6), 0.06, 0.06, 8)
    for sx in (-1, 1):
        _limb(p, brass, (0, 0.16, 0.6), (sx * 0.16, 0.3, 0.68), 0.05, 0.05, 8)
        p.cyl(brass, (sx * 0.17, 0.33, 0.69), 0.065, 0.06, 10, "Y")
        _limb(p, iron, (sx * 0.17, 0.35, 0.69), (sx * 0.17, 0.35, 0.5), 0.006, 0.006, 3)
    p.save("standpipe")


def cone():
    reset()
    org = mat("coneorange", (0.95, 0.35, 0.05), 0.5)
    wht = mat("conewhite", (0.92, 0.92, 0.9), 0.4)
    blk = mat("conebase", (0.05, 0.05, 0.05), 0.8)
    p = Part()
    p.box(blk, (0, 0, 0.02), (0.36, 0.36, 0.04))
    p.cyl(org, (0, 0, 0.27), 0.14, 0.46, 10, r2=0.03)
    p.cyl(wht, (0, 0, 0.33), 0.105, 0.08, 10, r2=0.09)
    p.save("cone")


def barrier():
    """a road-works barrier 2 m long along x, striped"""
    reset()
    red = mat("barred", (0.8, 0.08, 0.05), 0.5)
    wht = mat("barwhite", (0.92, 0.92, 0.9), 0.5)
    leg = mat("barleg", (0.15, 0.15, 0.15), 0.6)
    p = Part()
    for x in (-0.9, 0.9):
        p.box(leg, (x, 0, 0.5), (0.05, 0.05, 1.0))
        p.box(leg, (x, 0, 0.02), (0.08, 0.6, 0.04))
    for i in range(8):
        p.box(red if i % 2 == 0 else wht, (-0.875 + i * 0.25, 0, 0.85), (0.25, 0.04, 0.2))
    p.save("barrier")


def bike(p, frame, tyre, rim, black, cx):
    """a city bicycle along y at x = cx: wheels 1.05 m apart, a diamond frame, a saddle,
    swept handlebars"""
    wb = 1.05
    r = 0.34
    for y in (-wb / 2, wb / 2):
        ring(p, tyre, (cx, y, r), r, 0.035)
        ring(p, rim, (cx, y, r), r - 0.04, 0.012)
        for i in range(6):
            a0 = i / 6 * math.pi
            d = (0.0, math.cos(a0) * (r - 0.04), math.sin(a0) * (r - 0.04))
            _limb(p, rim, (cx, y - d[1], r - d[2]), (cx, y + d[1], r + d[2]), 0.004, 0.004, 3)
    bb = (cx, -0.02, 0.3)
    seat = (cx, -0.22, 0.78)
    head = (cx, 0.36, 0.82)
    rear = (cx, -wb / 2, r)
    front = (cx, wb / 2, r)
    for a0, b0 in ((bb, seat), (seat, head), (bb, head), (bb, rear), (seat, rear), (head, front)):
        _limb(p, frame, a0, b0, 0.018, 0.016, 5)
    p.box(black, (cx, -0.25, 0.86), (0.1, 0.24, 0.05))          # saddle
    _limb(p, frame, seat, (cx, -0.24, 0.85), 0.012, 0.012, 4)
    _limb(p, frame, head, (cx, 0.32, 0.98), 0.014, 0.014, 4)     # the stem
    _limb(p, black, (cx - 0.28, 0.28, 0.98), (cx + 0.28, 0.28, 0.98), 0.013, 0.013, 4)


def ring(p, m, c, r, th, n=20):
    """a thin torus-like ring in the y-z plane at c"""
    for i in range(n):
        a0 = i / n * math.tau
        a1 = (i + 1) / n * math.tau
        p0 = (c[0], c[1] + math.cos(a0) * r, c[2] + math.sin(a0) * r)
        p1 = (c[0], c[1] + math.cos(a1) * r, c[2] + math.sin(a1) * r)
        _limb(p, m, p0, p1, th / 2, th / 2, 4)


def bikerack():
    """three steel hoops (the bikes park along y), two bicycles locked to them"""
    reset()
    steel = mat("rack", (0.55, 0.56, 0.58), 0.35, 0.8)
    tyre = mat("tyre", (0.03, 0.03, 0.03), 0.9)
    rim = mat("rim", (0.55, 0.56, 0.58), 0.3, 0.8)
    black = mat("saddle", (0.02, 0.02, 0.02), 0.6)
    p = Part()
    for i in range(3):
        x = -0.9 + i * 0.9
        # an inverted-U hoop
        _limb(p, steel, (x, -0.3, 0.0), (x, -0.3, 0.7), 0.025, 0.025, 6)
        _limb(p, steel, (x, 0.3, 0.0), (x, 0.3, 0.7), 0.025, 0.025, 6)
        _limb(p, steel, (x, -0.3, 0.7), (x, -0.2, 0.82), 0.025, 0.025, 6)
        _limb(p, steel, (x, 0.3, 0.7), (x, 0.2, 0.82), 0.025, 0.025, 6)
        _limb(p, steel, (x, -0.2, 0.82), (x, 0.2, 0.82), 0.025, 0.025, 6)
    bike(p, mat("bikeframe", (0.04, 0.12, 0.3), 0.4, 0.3), tyre, rim, black, -0.75)
    bike(p, mat("bikeframe2", (0.35, 0.04, 0.03), 0.4, 0.3), tyre, rim, black, 0.15)
    p.save("bikerack")

def _limb(p, m, a, b, r0, r1, seg=6):
    """a tapered branch from point a to point b"""
    from mathutils import Vector
    a = Vector(a); b = Vector(b)
    d = b - a
    res = bmesh.ops.create_cone(p.bm, cap_ends=False, segments=seg, radius1=r0, radius2=r1, depth=d.length)
    vs = res["verts"]
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    bmesh.ops.rotate(p.bm, verts=vs, cent=(0, 0, 0), matrix=q.to_matrix())
    bmesh.ops.translate(p.bm, vec=(a + b) / 2, verts=vs)
    k = p.mi(m)
    for f in {f for v in vs for f in v.link_faces}:
        f.material_index = k


def tree(name, seed, trunk_h, trunk_r, crown_c, crown_r, cards, card_size, limbs, bark_name, leaves_name):
    """A street tree at game weight (a few hundred triangles): a root flare, a tapered trunk,
    limbs forking up into the crown with a few twigs off them, and leaf cards over the crown
    and inside it. Materials by name, swapped in Godot: the bark for a bark texture, the
    leaves for godot/foliage.gdshader (leaf clumps drawn in the shader, alpha-scissored, the
    instance colour tints each planting)."""
    import random
    from mathutils import Vector
    reset()
    random.seed(seed)
    bark = mat(bark_name, (0.07, 0.055, 0.04), 0.9)
    leaves = mat(leaves_name, (0.25, 0.4, 0.15), 0.8)
    p = Part()
    # root flare, then the trunk tapering to the fork
    p.cyl(bark, (0, 0, 0.18), trunk_r * 1.9, 0.36, 10, r2=trunk_r * 1.05)
    _limb(p, bark, (0, 0, 0.3), (0, 0, trunk_h), trunk_r, trunk_r * 0.72, 10)
    C = Vector(crown_c); R = Vector(crown_r)
    top = Vector((0, 0, trunk_h))
    for k in range(limbs):
        a = k * math.tau / limbs + random.uniform(-0.3, 0.3)
        out = Vector((math.cos(a), math.sin(a), 0))
        end = C + Vector((out.x * R.x * 0.6, out.y * R.y * 0.6, random.uniform(-0.1, 0.45) * R.z))
        mid = top + (end - top) * 0.45 + Vector((0, 0, 0.2))
        _limb(p, bark, top - Vector((0, 0, 0.15)), mid, trunk_r * 0.6, trunk_r * 0.42, 6)
        _limb(p, bark, mid, end, trunk_r * 0.42, trunk_r * 0.15, 5)
        # a twig off each limb
        tw = mid + (end - mid) * 0.5
        side = Vector((-out.y, out.x, 0.4)) * random.choice([-1, 1])
        _limb(p, bark, tw, tw + side.normalized() * R.x * 0.45, trunk_r * 0.2, trunk_r * 0.06, 4)
    bmesh.ops.recalc_face_normals(p.bm, faces=p.bm.faces)
    uv_layer = p.bm.loops.layers.uv.verify()
    kl = p.mi(leaves)
    for i in range(cards):
        z = random.uniform(-0.7, 1.0)
        a = random.uniform(0, math.tau)
        r = math.sqrt(max(0.0, 1 - z * z))
        n = Vector((math.cos(a) * r, math.sin(a) * r, z)).normalized()
        c = C + Vector((n.x * R.x, n.y * R.y, n.z * R.z)) * (random.uniform(0.75, 1.0) if i < cards * 0.72 else random.uniform(0.3, 0.7))
        size = card_size * random.uniform(0.8, 1.15)
        tx = Vector((0, 0, 1)).cross(n)
        if tx.length < 0.1:
            tx = Vector((1, 0, 0))
        tx.normalize()
        ty = n.cross(tx).normalized()
        rot = random.uniform(0, math.tau)
        tx, ty = tx * math.cos(rot) + ty * math.sin(rot), ty * math.cos(rot) - tx * math.sin(rot)
        h = size / 2
        vv = [p.bm.verts.new(q) for q in (c - tx * h - ty * h, c + tx * h - ty * h, c + tx * h + ty * h, c - tx * h + ty * h)]
        f = p.bm.faces.new(vv)
        f.material_index = kl
        for loop, uv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            loop[uv_layer].uv = uv
    p.save(name, recalc=False)


def grown_tree(name, seed, sp):
    """A branched tree, grown recursively: a trunk to the crown base, limbs at the species'
    angle, branches and twigs off them (each a tapered, gently bending tube), and leaf-cluster
    cards at true scale round the twigs' outer ends. Written twice from one skeleton:
    <name>.glb (near: every twig, ~0.6 m cards) and <name>_lod.glb (far: limbs and branches,
    a few big cards). Materials as tree(): bark_*, leaves_* (swapped in Godot)."""
    import random
    from mathutils import Vector, Matrix
    rnd = random.Random(seed)
    segs = []      # (a, b, r0, r1, depth)
    tips = []      # (point, direction, last retained joint)

    def grow(p, d, length, r, depth):
        # a branch of 3 sub-segments bending a little toward light (up) and at random; the finer ones of fewer
        n = (3, 2, 2, 1)[min(depth, 3)] if depth < sp["depth"] else 1
        pts = [p]
        dirs = [d]
        cur = p.copy(); cd = d.copy()
        for i in range(n):
            cd = (cd + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * sp["wiggle"] + Vector((0, 0, sp["up"]))).normalized()
            nxt = cur + cd * (length / n)
            segs.append((cur, nxt, r * (1 - i / n * 0.6), r * (1 - (i + 1) / n * 0.6), depth))
            cur = nxt
            pts.append(cur); dirs.append(cd)
        if depth >= sp["depth"]:
            tips.append((cur, cd, p))
            return
        kids = sp["kids"][depth]
        for k in range(kids):
            t = rnd.uniform(sp["kid_from"], 1.0)
            j = min(n, max(1, int(round(t * n))))
            base = pts[j]
            parent = dirs[j]
            # the child leaves its parent at the species' angle, round it at a golden step
            ang = math.radians(sp["angle"][depth] + rnd.uniform(-12, 12))
            roll = k * 2.39996 + rnd.uniform(-0.4, 0.4)
            perp = parent.orthogonal().normalized()
            perp = Matrix.Rotation(roll, 3, parent) @ perp
            cdir = (parent * math.cos(ang) + perp * math.sin(ang)).normalized()
            grow(base, cdir, length * sp["shrink"] * rnd.uniform(0.8, 1.1), r * sp["rshrink"], depth + 1)

    # the trunk, then the limbs from its top
    top = Vector((0, 0, sp["trunk"]))
    segs.append((Vector((0, 0, 0)), top, sp["r"], sp["r"] * 0.8, -1))
    for k in range(sp["limbs"]):
        a = k * math.tau / sp["limbs"] + rnd.uniform(-0.3, 0.3)
        ang = math.radians(sp["angle0"] + rnd.uniform(-8, 8))
        d = Vector((math.cos(a) * math.sin(ang), math.sin(a) * math.sin(ang), math.cos(ang)))
        grow(top - Vector((0, 0, 0.2)), d, sp["limb"] * rnd.uniform(0.85, 1.1), sp["r"] * 0.55, 0)
    if sp.get("leader"):
        grow(top, Vector((0, 0, 1)), sp["limb"] * 1.1, sp["r"] * 0.5, 0)

    # a crown has an outline: a lone twig far outside it (its leaves hung in the air) is not grown
    mid = sum((t[0] for t in tips), Vector()) / len(tips)
    wide = [max(0.3, math.sqrt(sum((t[0][i] - mid[i]) ** 2 for t in tips) / len(tips))) for i in range(3)]
    out = lambda q: math.sqrt(sum(((q[i] - mid[i]) / wide[i]) ** 2 for i in range(3)))
    stray = [t for t in tips if out(t[0]) > sp.get("outline", 2.35)]
    tips = [t for t in tips if out(t[0]) <= sp.get("outline", 2.35)]
    gone = {tuple(t[0]) for t in stray}
    segs = [g for g in segs if not (g[4] >= sp["depth"] and tuple(g[1]) in gone)]

    for lod in (False, True):
        reset()
        bark = mat(sp["bark"], (0.07, 0.055, 0.04), 0.9)
        leaves = mat(sp["leaves"], (0.25, 0.4, 0.15), 0.8)
        p = Part()
        # the trunk, spreading into its roots
        n = 5 if lod else 11
        k = p.mi(bark)
        rows = []
        for z, r in ((0.0, 1.95), (0.1, 1.45), (0.32, 1.14), (0.9, 1.0), (sp["trunk"], 0.78)) if not lod else ((0.0, 1.6), (0.4, 1.08), (sp["trunk"], 0.78)):
            root = max(0.0, 1.0 - z / 0.32)
            rows.append([p.bm.verts.new((sp["r"] * r * (1 + 0.2 * root * math.sin(i * math.tau * 4 / n + seed)) * math.cos(i * math.tau / n), sp["r"] * r * (1 + 0.2 * root * math.sin(i * math.tau * 4 / n + seed)) * math.sin(i * math.tau / n), z)) for i in range(n)])
        for lo, hi in zip(rows, rows[1:]):
            for i in range(n):
                p.bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i])).material_index = k
        joints = segs
        if lod:                              # (the finest branches it keeps are straight)
            joints = [g for g in segs if g[4] != 2] + [(a[0], b[1], a[2], b[3], 2) for a, b in zip(segs, segs[1:]) if a[4] == b[4] == 2 and a[1] == b[0] and a[2] > b[2] and (a[1] - a[0]).length > 1e-6]
        for (a0, b0, r0, r1, depth) in joints:
            if depth < 0 or (lod and depth >= sp["depth"]):
                continue
            seg = (6, 4, 3, 3)[min(depth, 3)] if not lod else 3
            _limb(p, bark, a0, b0, max(r0, 0.012), max(r1, 0.008), seg)
        bmesh.ops.recalc_face_normals(p.bm, faces=p.bm.faces)
        uv_layer = p.bm.loops.layers.uv.verify()
        size_layer = p.bm.loops.layers.uv.new("size")       # (u: how much longer a spray is than the near tree's, so its leaves are not; v: its width in metres, 1 less it, as the exporter turns v over)
        kl = p.mi(leaves)
        # the leaves: sprays a twig long, each a card folded along its stem and hanging a little to both sides (foliage.gdshader
        # draws the stem along the middle, u from its base to its tip, and leaves along it)
        for (pt, d, joint) in tips:
            if lod and rnd.random() > sp["lod_keep"]:
                continue
            m = 1 if lod else sp["cards"]
            for c in range(m):
                a = c * 2.39996 + rnd.uniform(-0.5, 0.5)
                side = d.orthogonal().normalized()
                side = Matrix.Rotation(a, 3, d) @ side
                go = (d * (1.0 if c == 0 else 0.55) + side * (0.15 if c == 0 else 0.85) + Vector((0, 0, sp["droop"]))).normalized()
                long = sp["card"] * (sp["lod_card"] if lod else 1.0) * rnd.uniform(0.85, 1.15)
                half = long * sp["slim"] * 0.5 * (1.25 if lod else 1.0)
                base = joint.lerp(pt, rnd.uniform(0.35, 0.95) if c else 0.75) - go * long * (0.3 if lod else 0.12)
                over = Vector((rnd.uniform(-0.55, 0.55), rnd.uniform(-0.55, 0.55), 1.0))
                across = go.cross(over).normalized()
                n3 = across.cross(go).normalized()
                hang = n3 * half * -0.42
                q0, q1 = base, base + go * long
                rowv = [[p.bm.verts.new(q) for q in (w0 + across * half + hang, w0, w0 - across * half + hang)] for w0 in (q0, q1)]
                for j in range(2):
                    f = p.bm.faces.new((rowv[0][j], rowv[1][j], rowv[1][j + 1], rowv[0][j + 1]))
                    f.material_index = kl
                    for loop, uv in zip(f.loops, ((0, j / 2), (1, j / 2), (1, (j + 1) / 2), (0, (j + 1) / 2))):
                        loop[uv_layer].uv = uv
                        loop[size_layer].uv = (sp["lod_card"] if lod else 1.0, 1.0 - 2 * half)
        p.save(name + ("_lod" if lod else ""), recalc=False, smooth=(sp["bark"],))


SPECIES = {
    # London plane: a clean trunk, three or four big limbs rising at ~40 degrees into a broad,
    # open, round crown; big leaves
    "plane": dict(trunk=2.9, r=0.19, limbs=4, angle0=38, limb=3.2, angle=[42, 48, 52], kids=[3, 3, 3],
                  kid_from=0.35, shrink=0.62, rshrink=0.55, depth=3, wiggle=0.25, up=0.12,
                  cards=4, card=1.15, slim=0.78, droop=-0.1, lod_card=1.9, lod_keep=0.95, bark="bark_plane", leaves="leaves_plane"),
    # honey locust: a vase of limbs spreading wide and flat in layers; fine, airy leaflets
    "locust": dict(seed=22, trunk=2.9, r=0.15, limbs=5, angle0=42, limb=3.2, angle=[48, 52, 55], kids=[3, 3, 3],
                   kid_from=0.3, shrink=0.6, rshrink=0.55, depth=3, wiggle=0.3, up=0.05,
                   cards=3, card=1.2, slim=0.66, droop=-0.18, lod_card=1.75, lod_keep=0.95, bark="bark_brown", leaves="leaves_locust"),
    # callery pear: a leader and tight, upright limbs; a dense, narrow oval
    "pear": dict(trunk=2.4, r=0.12, limbs=4, angle0=22, limb=2.6, angle=[28, 32, 35], kids=[3, 3, 3],
                 kid_from=0.3, shrink=0.6, rshrink=0.55, depth=3, wiggle=0.2, up=0.25, leader=True,
                 cards=4, card=0.78, slim=0.74, droop=0.12, lod_card=2.1, lod_keep=0.8, bark="bark_brown", leaves="leaves_pear"),
}


# Street vendors. Both stand with their long side along the kerb (x), the kerb at +y and
# the customers on the walk at -y.
def _canopy(p, ma, mb, c, r, rise, n=8):
    """an umbrella's canopy: n panels in two colours, a closed shell so it shows from under"""
    from mathutils import Vector
    cx, cy, cz = c
    for layer, dz in ((0, 0.0), (1, -0.025)):
        apex = p.bm.verts.new((cx, cy, cz + rise + dz))
        rim = [p.bm.verts.new((cx + r * math.cos(k * 2 * math.pi / n), cy + r * math.sin(k * 2 * math.pi / n), cz + dz)) for k in range(n)]
        for k in range(n):
            vs = [apex, rim[k], rim[(k + 1) % n]]
            f = p.bm.faces.new(vs if layer == 0 else list(reversed(vs)))
            f.material_index = p.mi(ma if k % 2 == 0 else mb)


def foodcart():
    reset()
    steel = mat("cartsteel", (0.5, 0.51, 0.53), 0.22, 0.9)
    dark = mat("cartdark", (0.08, 0.08, 0.09), 0.6, 0.2)
    glass = mat("cartglass", (0.16, 0.22, 0.24), 0.05, 0.3)
    tyre = mat("carttyre", (0.04, 0.04, 0.04), 0.9)
    blue = mat("umbrellablue", (0.08, 0.22, 0.6), 0.7)
    yel = mat("umbrellayellow", (0.95, 0.72, 0.1), 0.7)
    red = mat("cartred", (0.75, 0.1, 0.06), 0.6)
    p = Part()
    p.box(steel, (0, 0, 0.72), (2.0, 1.0, 0.7))                      # the body
    # the printed side panels a cart wears: a yellow field, a red band, a blue foot
    for y in (-0.505, 0.505):
        p.box(yel, (0, y, 0.855), (1.96, 0.02, 0.35))
        p.box(red, (0, y, 0.6), (1.96, 0.02, 0.14))
        p.box(blue, (0, y, 0.44), (1.96, 0.02, 0.12))
    p.box(dark, (0, -0.52, 0.86), (0.9, 0.02, 0.26))                 # the serving hatch
    p.box(steel, (0, -0.58, 1.02), (1.8, 0.18, 0.04))                # a counter ledge
    p.box(glass, (-0.25, 0, 1.2), (1.3, 0.85, 0.3))                  # the warming case
    p.box(steel, (-0.25, 0, 1.36), (1.34, 0.89, 0.03))
    p.box(steel, (0.65, 0.1, 1.12), (0.5, 0.6, 0.1))                 # the griddle
    for x, col in ((0.55, red), (0.7, yel), (0.85, red)):            # condiment bottles
        p.cyl(col, (x, -0.38, 1.16), 0.035, 0.22, 8)
    for y in (-0.5, 0.5):
        p.cyl(tyre, (-0.45, y, 0.3), 0.3, 0.1, 14, axis="Y")
        p.cyl(steel, (-0.45, y, 0.3), 0.12, 0.12, 10, axis="Y")
    p.box(steel, (0.85, 0, 0.18), (0.08, 0.8, 0.36))                 # the stand at the other end
    p.box(steel, (1.25, 0, 0.6), (0.5, 0.06, 0.05))                  # the hitch
    p.cyl(steel, (0.75, 0.3, 0.55), 0.15, 0.5, 10)                   # a gas bottle under it
    p.cyl(steel, (0.0, 0.0, 2.0), 0.025, 1.3, 8)                     # the umbrella's pole
    _canopy(p, blue, yel, (0.0, 0.0, 2.38), 1.35, 0.42)
    p.save("foodcart", recalc=False)


def _magazine(p, cover, band, photo, c, rz=0.0, rx=0.0, w=0.21, h=0.28):
    """a magazine standing on a rack: the cover a colour block, a masthead band across its
    top and a photo block below it (no letters); c is its centre, tipped back rx, turned rz"""
    from mathutils import Matrix, Vector
    R = Matrix.Rotation(rz, 3, "Z") @ Matrix.Rotation(rx, 3, "X")
    def at(dx, dz, dy=0.0):
        v = R @ Vector((dx, dy, dz))
        return (c[0] + v[0], c[1] + v[1], c[2] + v[2])
    p.box(cover, c, (w, 0.012, h), rz, rx)
    p.box(band, at(0, h * 0.36, -0.007), (w * 0.94, 0.004, h * 0.2), rz, rx)
    p.box(photo, at(w * 0.05, -h * 0.08, -0.007), (w * 0.7, 0.004, h * 0.45), rz, rx)


def newsstand():
    """a New York newsstand: a 3 x 1.8 m green steel kiosk (the kerb at +y, the walk at -y)
    under an overhanging roof with a fascia; a serving window with a counter, newspaper
    stacks on it and the vendor behind; angled magazine racks below the counter and on the
    two hinged side shutters folded open; a drinks cooler inside with its bottles"""
    reset()
    green = mat("standgreen", (0.03, 0.09, 0.05), 0.55, 0.4)
    trim = mat("standtrim", (0.6, 0.52, 0.3), 0.4, 0.6)
    inside = mat("standinside", (0.1, 0.085, 0.075), 0.9)
    steel = mat("standsteel", (0.45, 0.46, 0.47), 0.35, 0.8)
    paper = mat("newsprint", (0.78, 0.77, 0.72), 0.9)
    ink = mat("newsink", (0.22, 0.22, 0.23), 0.9)
    skin = mat("vendorskin", (0.45, 0.3, 0.22), 0.7)
    coat = mat("vendorcoat", (0.12, 0.14, 0.2), 0.8)
    cap = mat("vendorcap", (0.5, 0.08, 0.06), 0.7)
    white = mat("coolerwhite", (0.85, 0.86, 0.86), 0.4)
    covers = [mat("mag%d" % i, c, 0.35) for i, c in enumerate(((0.8, 0.12, 0.08), (0.92, 0.88, 0.8), (0.12, 0.3, 0.65),
                                                              (0.95, 0.72, 0.1), (0.12, 0.12, 0.13), (0.62, 0.8, 0.88),
                                                              (0.85, 0.45, 0.55), (0.2, 0.5, 0.3)))]
    bands = [mat("magband%d" % i, c, 0.35) for i, c in enumerate(((0.95, 0.95, 0.93), (0.75, 0.08, 0.06), (0.06, 0.06, 0.07)))]
    photos = [mat("magphoto%d" % i, c, 0.4) for i, c in enumerate(((0.62, 0.48, 0.38), (0.35, 0.42, 0.5), (0.7, 0.62, 0.5), (0.25, 0.3, 0.22)))]
    bottles = [mat("bottle%d" % i, c, 0.15, 0.0) for i, c in enumerate(((0.75, 0.1, 0.08), (0.15, 0.45, 0.2), (0.85, 0.6, 0.1), (0.2, 0.35, 0.75)))]
    p = Part()
    L, D, H = 3.0, 1.8, 2.45
    W0, W1 = 0.95, 2.05                                             # the window, bottom and top
    p.box(green, (0, D / 2 - 0.05, H / 2), (L, 0.1, H))              # back, to the kerb
    for x in (-L / 2 + 0.05, L / 2 - 0.05):                          # ends
        p.box(green, (x, 0, H / 2), (0.1, D, H))
    p.box(green, (0, -D / 2 + 0.05, W0 / 2), (L, 0.1, W0))           # below the counter
    p.box(green, (0, -D / 2 + 0.05, (W1 + H) / 2), (L, 0.1, H - W1)) # over the window
    for x in (-L / 2 + 0.12, L / 2 - 0.12):                          # window jambs
        p.box(green, (x, -D / 2 + 0.05, (W0 + W1) / 2), (0.24, 0.1, W1 - W0))
    # the dim inside: linings on the back, ends and ceiling, a floor at counter height less a step
    p.box(inside, (0, D / 2 - 0.11, (W0 + H) / 2), (L - 0.22, 0.02, H - W0))
    for x in (-L / 2 + 0.11, L / 2 - 0.11):
        p.box(inside, (x, 0, (W0 + H) / 2), (0.02, D - 0.22, H - W0))
    p.box(inside, (0, 0, H - 0.06), (L - 0.22, D - 0.22, 0.02))
    p.box(inside, (0, 0, 0.55), (L - 0.22, D - 0.22, 0.02))
    p.box(trim, (0.9, 0.45, 2.25), (0.5, 0.06, 0.05))                # a strip light inside
    # the roof: overhanging all round, a deep fascia with a trim line
    p.box(green, (0, -0.05, H + 0.05), (L + 0.7, D + 0.8, 0.1))
    p.box(green, (0, -D / 2 - 0.45, H - 0.08), (L + 0.7, 0.06, 0.3))
    for sx in (-1, 1):
        p.box(green, (sx * (L / 2 + 0.35), -0.05, H - 0.08), (0.06, D + 0.8, 0.3))
    p.box(trim, (0, -D / 2 - 0.485, H - 0.12), (L + 0.72, 0.02, 0.04))
    p.box(green, (0, D / 2 + 0.35, H - 0.08), (L + 0.7, 0.06, 0.3))
    # the counter, and newspapers stacked on it: folded piles, ink showing at the folds
    p.box(trim, (0, -D / 2 - 0.12, W0 + 0.02), (L - 0.1, 0.42, 0.05))
    for i, x in enumerate((-1.1, -0.75, -0.4, 0.45, 0.8, 1.12)):
        hgt = 0.05 + 0.04 * ((i * 7) % 3)
        p.box(paper, (x, -D / 2 - 0.16, W0 + 0.045 + hgt / 2), (0.3, 0.24, hgt))
        p.box(ink, (x, -D / 2 - 0.16, W0 + 0.05 + hgt), (0.26, 0.2, 0.004))
    # the vendor behind the counter
    vx = -0.3
    p.cyl(coat, (vx, 0.15, 0.95), 0.17, 0.8, 12)                     # legs and coat
    p.cyl(coat, (vx, 0.15, 1.38), 0.22, 0.46, 12)                    # the body
    for sx in (-1, 1):                                               # arms at the sides
        _limb(p, coat, (vx + sx * 0.23, 0.15, 1.56), (vx + sx * 0.28, 0.05, 1.12), 0.06, 0.05)
    p.cyl(coat, (vx, 0.15, 1.63), 0.08, 0.08, 10)
    p.cyl(skin, (vx, 0.15, 1.76), 0.1, 0.2, 12)
    p.cyl(cap, (vx, 0.15, 1.88), 0.11, 0.06, 12)
    p.box(cap, (vx, 0.02, 1.86), (0.16, 0.12, 0.015))
    # the drinks cooler inside, its glass front to the window, bottles on three shelves
    cx, cy = 0.95, 0.4
    p.box(white, (cx, cy + 0.08, 1.45), (0.62, 0.5, 1.0))
    p.box(inside, (cx, 0.215, 1.45), (0.5, 0.01, 0.92))               # its dark back, behind the bottles
    for dx in (-0.28, 0.28):                                          # the open door's frame
        p.box(white, (cx + dx, 0.15, 1.45), (0.05, 0.14, 1.0))
    for z in (0.97, 1.93):
        p.box(white, (cx, 0.15, z), (0.6, 0.14, 0.05))
    for k, z in enumerate((1.1, 1.38, 1.66)):
        p.box(white, (cx, 0.15, z - 0.005), (0.5, 0.12, 0.01))
        for j in range(5):
            p.cyl(bottles[(j + k) % 4], (cx - 0.2 + j * 0.1, 0.15, z + 0.1), 0.03, 0.2, 8, r2=0.022)
    # angled racks under the counter: three rows of magazines leaning back on steel ledges
    k = 0
    for row, z in enumerate((0.22, 0.48, 0.74)):
        p.box(steel, (0, -D / 2 - 0.09, z - 0.13), (L - 0.3, 0.12, 0.02))
        n = 11
        for i in range(n):
            x = -L / 2 + 0.28 + i * (L - 0.56) / (n - 1)
            fan = 0.06 * ((i + row) % 3 - 1)
            _magazine(p, covers[(k * 5) % 8], bands[(k * 2) % 3], photos[k % 4], (x, -D / 2 - 0.08, z), fan, -0.26)
            k += 1
    # the hinged shutters, folded open each side of the window at 30 degrees off the front,
    # their inner faces hung with magazines
    for sx in (-1, 1):
        hx = sx * (L / 2)
        ang = -sx * math.radians(30)
        sw = 1.1
        cxs = hx + sx * math.cos(math.radians(30)) * sw / 2
        cys = -D / 2 - math.sin(math.radians(30)) * sw / 2
        p.box(green, (cxs, cys - 0.02, (W0 + W1) / 2 + 0.05), (sw, 0.04, W1 - W0 + 0.3), ang)
        for i in range(4):
            for j, z in enumerate((1.05, 1.38, 1.71)):
                d = sx * (0.16 + i * 0.25)
                mx = hx + math.cos(math.radians(30)) * d
                my = -D / 2 - abs(math.sin(math.radians(30)) * d) - 0.05
                _magazine(p, covers[(k * 3) % 8], bands[k % 3], photos[(k * 7) % 4], (mx, my, z), ang + 0.04 * ((i + j) % 3 - 1), -0.08)
                k += 1
    p.save("newsstand")


def chainlink():
    """a chain-link fence panel 2.5 m along x (posts at both ends), 2.4 m high: galvanized
    pipe posts and rails, the mesh a thin sheet Godot draws with chainlink.gdshader"""
    reset()
    pipe = mat("fencepipe", (0.55, 0.56, 0.56), 0.4, 0.8)
    mesh = mat("chainmesh", (0.5, 0.52, 0.52), 0.5, 0.7)
    p = Part()
    L, H = 2.5, 2.4
    for x in (-L / 2, L / 2):
        p.cyl(pipe, (x, 0, H / 2 + 0.05), 0.03, H + 0.1, 8)
    p.cyl(pipe, (0, 0, H), 0.02, L, 8, axis="X")
    p.cyl(pipe, (0, 0, 0.08), 0.015, L, 8, axis="X")
    p.box(mesh, (0, 0, H / 2 + 0.04), (L, 0.004, H - 0.08))
    p.save("chainlink")


# Set into the footway (all flush, a hair proud): a shop's steel cellar doors, an avenue's
# vent grate, small utility covers. Godot draws "plate" as diamond plate (plate.gdshader) and
# "ventbars" as bars over the dark shaft (ventbars.gdshader).
def cellardoor():
    """two diamond-plate leaves 0.75 x 1.4 m side by side along x in a steel frame, hinges at
    the outer edges, a hasp where they meet"""
    reset()
    plate = mat("plate", (0.42, 0.43, 0.44), 0.4, 0.85)
    frame = mat("cellarframe", (0.16, 0.16, 0.17), 0.5, 0.7)
    p = Part()
    p.box(frame, (0, 0, 0.012), (1.62, 1.5, 0.024))
    for x in (-0.38, 0.38):
        p.box(plate, (x, 0, 0.028), (0.74, 1.4, 0.01))
    for x in (-0.76, 0.76):
        for y in (-0.45, 0.45):
            p.box(frame, (x * 0.97, y, 0.035), (0.06, 0.2, 0.02))
    p.box(frame, (0, 0.1, 0.036), (0.08, 0.14, 0.012))
    p.save("cellardoor")


def ventgrate():
    """a sidewalk vent grate 2.4 x 1.2 m: an angle-iron frame round the bars"""
    reset()
    frame = mat("ventframe", (0.2, 0.2, 0.2), 0.45, 0.8)
    bars = mat("ventbars", (0.3, 0.3, 0.3), 0.5, 0.8)
    p = Part()
    for y in (-0.6, 0.6):
        p.box(frame, (0, y, 0.015), (2.5, 0.06, 0.03))
    for x in (-1.22, 1.22):
        p.box(frame, (x, 0, 0.015), (0.06, 1.26, 0.03))
    p.box(bars, (0, 0, 0.02), (2.4, 1.2, 0.01))
    p.save("ventgrate")


def utilitycover():
    """a square utility cover in its frame and a small round valve box beside it"""
    reset()
    plate = mat("plate", (0.42, 0.43, 0.44), 0.4, 0.85)
    frame = mat("cellarframe", (0.16, 0.16, 0.17), 0.5, 0.7)
    p = Part()
    p.box(frame, (0, 0, 0.01), (0.62, 0.62, 0.02))
    p.box(plate, (0, 0, 0.022), (0.56, 0.56, 0.01))
    p.cyl(frame, (0.55, 0.1, 0.012), 0.12, 0.024, 14)
    p.cyl(plate, (0.55, 0.1, 0.026), 0.1, 0.008, 14)
    p.save("utilitycover")


# What gets dumped in a vacant lot: a tyre, a pallet, a shopping cart on its side, rubble.
def tyre():
    reset()
    rub = mat("tyrerubber", (0.04, 0.04, 0.045), 0.85)
    p = Part()
    p.cyl(rub, (0, 0, 0.11), 0.34, 0.22, 20)
    p.cyl(mat("tyrehole", (0.015, 0.015, 0.015), 0.9), (0, 0, 0.112), 0.2, 0.226, 16)
    p.save("tyre")


def pallet():
    """a weathered 1.2 x 1.0 m pallet lying flat"""
    reset()
    wood = mat("palletwood", (0.45, 0.36, 0.24), 0.9)
    p = Part()
    for y in (-0.45, 0.0, 0.45):
        p.box(wood, (0, y, 0.05), (1.2, 0.1, 0.1))
    for i in range(7):
        p.box(wood, (-0.55 + i * 0.183, 0, 0.11), (0.1, 1.0, 0.02))
    for x in (-0.55, 0.55):
        p.box(wood, (x, 0, 0.0), (0.1, 1.0, 0.02))
    p.save("pallet")


def shopcart():
    """a shopping cart tipped on its side: the wire basket as its frame and a few wires"""
    reset()
    wire = mat("cartwire", (0.6, 0.6, 0.62), 0.35, 0.85)
    red = mat("carthandle", (0.7, 0.1, 0.08), 0.6)
    blk = mat("cartwheel", (0.05, 0.05, 0.05), 0.8)
    p = Part()
    # lying on its side: the basket's floor is now vertical at y = -0.28
    L, W, H = 0.9, 0.55, 0.5
    for (a, b) in (((-L / 2, -W / 2, 0.02), (L / 2, -W / 2, 0.02)), ((-L / 2, W / 2, 0.02), (L / 2, W / 2, 0.02)),
                   ((-L / 2, -W / 2, H), (L / 2, -W / 2, H)), ((-L / 2, W / 2, H), (L / 2, W / 2, H)),
                   ((-L / 2, -W / 2, 0.02), (-L / 2, W / 2, 0.02)), ((L / 2, -W / 2, 0.02), (L / 2, W / 2, 0.02)),
                   ((-L / 2, -W / 2, H), (-L / 2, W / 2, H)), ((L / 2, -W / 2, H), (L / 2, W / 2, H)),
                   ((-L / 2, -W / 2, 0.02), (-L / 2, -W / 2, H)), ((L / 2, -W / 2, 0.02), (L / 2, -W / 2, H)),
                   ((-L / 2, W / 2, 0.02), (-L / 2, W / 2, H)), ((L / 2, W / 2, 0.02), (L / 2, W / 2, H))):
        _limb(p, wire, a, b, 0.012, 0.012, 4)
    for i in range(1, 8):                                            # the side's wires
        x = -L / 2 + i * L / 8
        _limb(p, wire, (x, -W / 2, 0.02), (x, -W / 2, H), 0.005, 0.005, 3)
        _limb(p, wire, (x, W / 2, 0.02), (x, W / 2, H), 0.005, 0.005, 3)
    for i in range(1, 5):
        y = -W / 2 + i * W / 5
        _limb(p, wire, (-L / 2, y, H), (L / 2, y, H), 0.005, 0.005, 3)
    _limb(p, red, (L / 2 + 0.15, -W / 2, H + 0.05), (L / 2 + 0.15, W / 2, H + 0.05), 0.02, 0.02, 6)
    for y in (-W / 2, W / 2):
        _limb(p, wire, (L / 2, y, H), (L / 2 + 0.15, y, H + 0.05), 0.01, 0.01, 4)
        p.cyl(blk, (-L / 2 - 0.05, y, 0.3), 0.05, 0.03, 10, axis="X")
        p.cyl(blk, (L / 2 - 0.05, y, 0.3), 0.05, 0.03, 10, axis="X")
    p.save("shopcart")


def rubble():
    """a low heap of broken concrete, brick and a rebar end, 1.6 m across"""
    reset()
    conc = mat("rubblestone", (0.52, 0.5, 0.47), 0.9)
    brick = mat("rubblebrick", (0.5, 0.22, 0.15), 0.9)
    steel = mat("rubblerebar", (0.3, 0.18, 0.1), 0.7, 0.5)
    import random
    rnd = random.Random(7)
    p = Part()
    for i in range(16):
        x, y = rnd.uniform(-0.7, 0.7), rnd.uniform(-0.5, 0.5)
        r = 1.0 - (x * x / 0.6 + y * y / 0.3)
        if r < 0:
            continue
        s = rnd.uniform(0.15, 0.4)
        m = brick if i % 4 == 0 else conc
        sz = (0.22, 0.1, 0.07) if m is brick else (s, s * rnd.uniform(0.5, 1.0), s * 0.5)
        p.box(m, (x, y, sz[2] * 0.4 + r * 0.12), sz, rnd.uniform(0, 3.1), rnd.uniform(-0.4, 0.4))
    _limb(p, steel, (0.1, 0.05, 0.1), (0.35, 0.2, 0.55), 0.01, 0.01, 4)
    p.save("rubble")


# An office tower's plaza: raised granite planters with a seat edge, granite benches, and now
# and then an abstract sculpture (a cube balanced on its corner, or a tilted steel arc).
def sculptures():
    # the cube on its corner, black steel on a low plinth
    reset()
    blk = mat("sculptblack", (0.05, 0.05, 0.055), 0.45, 0.6)
    gran = mat("plazagranite", (0.62, 0.6, 0.57), 0.7)
    p = Part()
    p.cyl(gran, (0, 0, 0.1), 1.0, 0.2, 16)
    r = bmesh.ops.create_cube(p.bm, size=1.8)
    from mathutils import Matrix
    bmesh.ops.rotate(p.bm, verts=r["verts"], cent=(0, 0, 0), matrix=Matrix.Rotation(math.radians(45), 3, "X") @ Matrix.Rotation(math.radians(35.26), 3, "Y"))
    bmesh.ops.translate(p.bm, vec=(0, 0, 0.2 + 1.8 * 0.866), verts=r["verts"])
    kk = p.mi(blk)
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = kk
    p.save("sculpt_cube")
    # the tilted arc: a weathering-steel plate 6 m long, 2.8 m high, curved, leaning a little
    reset()
    rust = mat("sculptrust", (0.32, 0.15, 0.07), 0.8, 0.3)
    p = Part()
    R, n = 5.0, 12
    for i in range(n):
        a0 = -0.6 + 1.2 * i / n
        a1 = -0.6 + 1.2 * (i + 1) / n
        cx = R * (math.cos((a0 + a1) / 2) - 1.0)
        cy = R * math.sin((a0 + a1) / 2)
        seg = R * (a1 - a0) + 0.01
        p.box(rust, (cx, cy, 1.4), (0.06, seg, 2.8), (a0 + a1) / 2, 0.0)
    p.save("sculpt_arc")


# A vacant lot's growth and its leavings, at a size that reads from the pavement.
def _blades(p, m, n, h, spread, seed, lean=0.55):
    """n tapered blades from a tuft's base, each a thin bent quad strip (two sided in Godot)"""
    import random
    rnd = random.Random(seed)
    for i in range(n):
        a = rnd.uniform(0, math.tau)
        r0 = rnd.uniform(0, spread * 0.3)
        bx, by = math.cos(a) * r0, math.sin(a) * r0
        hh = h * rnd.uniform(0.55, 1.0)
        lx, ly = math.cos(a) * hh * lean * rnd.uniform(0.3, 1.0), math.sin(a) * hh * lean * rnd.uniform(0.3, 1.0)
        w = rnd.uniform(0.012, 0.025)
        px, py = -math.sin(a) * w, math.cos(a) * w
        v0 = p.bm.verts.new((bx - px, by - py, 0.0))
        v1 = p.bm.verts.new((bx + px, by + py, 0.0))
        v2 = p.bm.verts.new((bx + lx * 0.5 + px * 0.7, by + ly * 0.5 + py * 0.7, hh * 0.55))
        v3 = p.bm.verts.new((bx + lx * 0.5 - px * 0.7, by + ly * 0.5 - py * 0.7, hh * 0.55))
        v4 = p.bm.verts.new((bx + lx, by + ly, hh))
        f1 = p.bm.faces.new([v0, v1, v2, v3]); f2 = p.bm.faces.new([v3, v2, v4])
        f1.material_index = f2.material_index = p.mi(m)


def weeds():
    for name, n, h, spread, seed in (("weeds_low", 26, 0.32, 0.5, 5), ("weeds_tall", 22, 0.85, 0.6, 9)):
        reset()
        blade = mat("weedblade", (0.3, 0.42, 0.14), 0.85)
        p = Part()
        _blades(p, blade, n, h, spread, seed)
        if name == "weeds_tall":
            seed_m = mat("weedseed", (0.3, 0.26, 0.15), 0.9)
            import random
            rnd = random.Random(seed + 1)
            for i in range(3):                                       # seed heads on stalks
                a = rnd.uniform(0, math.tau); r = rnd.uniform(0.05, 0.2)
                x, y = math.cos(a) * r, math.sin(a) * r
                _limb(p, blade, (x * 0.3, y * 0.3, 0.0), (x, y, h * rnd.uniform(0.85, 1.1)), 0.006, 0.004, 3)
                p.cyl(seed_m, (x, y, h * 1.0), 0.02, 0.12, 6, r2=0.008)
        p.save(name, recalc=False)


def grassmat():
    """a low mat of grass 1.4 m across: short blades spread over a disc, a ground cover under
    the weed tufts so a patch reads as one"""
    reset()
    blade = mat("weedblade", (0.3, 0.42, 0.14), 0.85)
    import random
    rnd = random.Random(17)
    p = Part()
    for i in range(220):
        a = rnd.uniform(0, math.tau); r = 0.7 * math.sqrt(rnd.random())
        x, y = math.cos(a) * r, math.sin(a) * r
        h = rnd.uniform(0.06, 0.2)
        b = rnd.uniform(0, math.tau)
        w = rnd.uniform(0.008, 0.016)
        px, py = -math.sin(b) * w, math.cos(b) * w
        lx, ly = math.cos(b) * h * 0.5, math.sin(b) * h * 0.5
        v0 = p.bm.verts.new((x - px, y - py, 0.0)); v1 = p.bm.verts.new((x + px, y + py, 0.0))
        v2 = p.bm.verts.new((x + lx, y + ly, h))
        f = p.bm.faces.new([v0, v1, v2]); f.material_index = p.mi(blade)
    p.save("grassmat", recalc=False)


def mattress():
    """a single mattress dumped flat, its ticking stained, a corner folded up"""
    reset()
    tick = mat("mattress", (0.72, 0.7, 0.62), 0.95)
    stain = mat("mattressstain", (0.45, 0.38, 0.28), 0.95)
    p = Part()
    p.box(tick, (0, 0, 0.1), (1.9, 0.95, 0.2))
    p.box(stain, (0.3, 0.1, 0.201), (0.6, 0.4, 0.004))
    p.box(tick, (-0.85, 0.3, 0.32), (0.3, 0.4, 0.18), 0.2, 0.5)
    p.save("mattress")


def tyrepile():
    """four tyres: three stacked a little askew, one leaning on them"""
    reset()
    rub = mat("tyrerubber", (0.04, 0.04, 0.045), 0.85)
    hole = mat("tyrehole", (0.015, 0.015, 0.015), 0.9)
    p = Part()
    for i in range(3):
        cx, cy = 0.04 * ((i * 5) % 3 - 1), 0.05 * ((i * 7) % 3 - 1)
        p.cyl(rub, (cx, cy, 0.11 + i * 0.22), 0.34, 0.21, 20)
        p.cyl(hole, (cx, cy, 0.112 + i * 0.22), 0.2, 0.216, 16)
    p.cyl(rub, (0.55, 0.0, 0.33), 0.34, 0.21, 20, axis="X")
    p.save("tyrepile")


def slab():
    """an old foundation slab broken into pieces, 5 x 4 m, a hand's breadth proud, with
    the stub of a block wall along one side"""
    reset()
    conc = mat("slabconcrete", (0.5, 0.49, 0.46), 0.95)
    block = mat("slabblock", (0.42, 0.41, 0.39), 0.95)
    import random
    rnd = random.Random(3)
    p = Part()
    for i in range(3):
        for j in range(3):
            w, d = 5.0 / 3 - rnd.uniform(0.06, 0.2), 4.0 / 3 - rnd.uniform(0.06, 0.2)
            cx, cy = -5.0 / 3 + i * 5.0 / 3 + rnd.uniform(-0.05, 0.05), -4.0 / 3 + j * 4.0 / 3 + rnd.uniform(-0.05, 0.05)
            if rnd.random() < 0.12:
                continue
            p.box(conc, (cx, cy, 0.04 + rnd.uniform(-0.02, 0.02)), (w, d, 0.1), rnd.uniform(-0.03, 0.03), rnd.uniform(-0.02, 0.02))
    for i in range(6):
        hgt = 0.2 * rnd.randint(1, 3)
        p.box(block, (-2.3 + i * 0.4, 1.95, 0.05 + hgt / 2), (0.39, 0.2, hgt))
    p.save("slab")


# Sidewalk sheds: the scaffold tunnel over a footway while a facade is worked on. One bay is
# 3.05 m along x, 3 m deep along y (the street at +y; Godot stretches the depth to the
# footway), the deck at 3 m on steel pipe posts in two rows, a hunter-green plywood
# parapet on the street side, a pale soffit with a light fixture a bay.
SHED_L, SHED_D, SHED_Z = 3.05, 3.0, 3.0


def _shed_mats():
    # (hunter green, as the city's rules ask: Pantone 357, a little faded)
    return (mat("shedgreen", (0.026, 0.092, 0.045), 0.7), mat("shedpipe", (0.42, 0.43, 0.42), 0.45, 0.7),
            mat("shedsoffit", (0.72, 0.7, 0.64), 0.85), mat("shedlight", (0.95, 0.95, 0.9), 0.3, emit=(1.0, 0.97, 0.88)),
            mat("shedwood", (0.5, 0.38, 0.24), 0.85))


def _shed_posts(p, pipe, x):
    yk, yb = SHED_D / 2 - 0.12, -SHED_D / 2 + 0.15
    for y in (yk, yb):
        p.box(pipe, (x, y, (SHED_Z - 0.25) / 2), (0.09, 0.09, SHED_Z - 0.25))
        p.box(pipe, (x, y, 0.01), (0.22, 0.22, 0.02))              # base plate
    for dx in (-0.45, 0.45):                                         # knee braces to the street beam
        _limb(p, pipe, (x, yk, SHED_Z - 0.85), (x + dx, yk, SHED_Z - 0.3), 0.025, 0.025)


def shed_bay():
    reset()
    green, pipe, soffit, light, wood = _shed_mats()
    p = Part()
    L, D, Z = SHED_L, SHED_D, SHED_Z
    _shed_posts(p, pipe, -L / 2)
    for y in (D / 2 - 0.12, -D / 2 + 0.15):                          # the beams along the posts
        p.box(pipe, (0, y, Z - 0.17), (L, 0.12, 0.16))
    # (what lies behind the board ends 7 cm short of its face: in one plane with it, the edge looked torn)
    back, deep = -0.035, D - 0.07
    for x in (-L / 2 + 0.76, 0.0, L / 2 - 0.76):                     # joists across
        p.box(wood, (x, back, Z - 0.175), (0.08, deep, 0.14))
    p.box(soffit, (0, back, Z - 0.09), (L, deep, 0.02))              # the soffit, seen from the walk
    p.box(wood, (0, back, Z), (L, deep, 0.16))                       # deck
    p.box(green, (0, D / 2 - 0.03, Z + 0.55), (L, 0.05, 1.1))       # parapet on the street side
    p.box(green, (0, D / 2 - 0.03, Z - 0.1), (L, 0.06, 0.2))        # fascia over the beam
    p.box(pipe, (0, D / 2 - 0.03, Z + 1.13), (L, 0.09, 0.06))       # the parapet's cap
    for x in (-L / 3, 0.0, L / 3):                                   # a batten over each seam of its plywood
        p.box(green, (x, D / 2 + 0.005, Z + 0.55), (0.07, 0.02, 1.09))
    p.box(green, (0, -D / 2 + 0.05, Z + 0.2), (L, 0.05, 0.4))       # a low kick board on the house side
    p.box(light, (0.4, 0.15, Z - 0.26), (1.2, 0.1, 0.04))           # one strip light a bay
    p.box(pipe, (0.4, 0.15, Z - 0.22), (1.25, 0.14, 0.04))
    p.save("shed_bay")


def shed_end():
    """the run's closing posts and its end parapet (x = 0), and shed_cap: the end parapet alone"""
    for name in ("shed_end", "shed_cap"):
        reset()
        green, pipe, soffit, light, wood = _shed_mats()
        p = Part()
        if name == "shed_end":
            _shed_posts(p, pipe, 0.0)
        p.box(green, (0, 0, SHED_Z + 0.55), (0.05, SHED_D, 1.1))
        p.box(green, (0, 0, SHED_Z - 0.1), (0.06, SHED_D, 0.2))
        p.box(pipe, (0, 0, SHED_Z + 1.13), (0.09, SHED_D, 0.06))
        p.save(name)


def street_trees():
    for spn, sp in SPECIES.items():
        grown_tree("tree_" + spn, sp.get("seed", 7 + len(spn)), sp)
        # a young tree of the same kind: smaller, thinner, a level less
        y = dict(sp)
        y.update(trunk=sp["trunk"] * 1.0, r=sp["r"] * 0.55, limb=sp["limb"] * 0.6, depth=2, cards=sp["cards"] + 1)
        grown_tree("tree_%s_y" % spn, 31 + len(spn), y)

def park_garden():
    """The parks' fir."""
    import random
    rng = random.Random(731)
    reset()
    p = Part()
    trunk = mat("fir_bark", (.105, .063, .038))
    needles = [mat("fir_shade", (.018, .052, .039)), mat("fir_tip", (.044, .105, .074))]
    p.cyl(trunk, (0, 0, 5.05), .19, 10.1, 9, r2=.018)
    # Build a tapered central shoot and two hanging lateral sprays per
    # bough. Narrow tips leave gaps between neighbouring whorls. Keep the
    # two existing needle materials so the extra forks batch with the tree.
    for tier in range(16):
        z = 1.55 + tier * .55
        radius = 2.64 * (1 - tier / 17.4) ** .84
        count = 7 if tier < 11 else 5
        for j in range(count):
            a = (j + rng.uniform(-.18, .18)) * math.tau / count + tier * 2.4
            r = radius * rng.uniform(.76, 1.1)
            h = z + rng.uniform(-.16, .16)
            lift = .89 - .46*r

            def shoot(base, tip, side, width, drop):
                def point(t, w, dz):
                    d = base + t * (tip - base)
                    y = side*t + w*width
                    return p.bm.verts.new((r*(d*math.cos(a)-y*math.sin(a)),
                                           r*(d*math.sin(a)+y*math.cos(a)),
                                           h + d*lift + dz - t*drop))
                v = [point(0,0,.13), point(.59,-1,-.12), point(1,0,.09),
                     point(.61,1,-.12), point(.45,0,.26), point(.58,0,-.22)]
                for k in range(4):
                    for pole in (4,5):
                        f = p.bm.faces.new([v[k], v[(k+1)%4], v[pole]])
                        f.material_index = p.mi(needles[int(pole == 4 and (k in (1,2) or j%3 != 0))])

            shoot(0, 1, 0, .21, .05)
            for sign in (-1,1):
                shoot(rng.uniform(.16,.32), rng.uniform(.62,.86),
                      sign*rng.uniform(.24,.4), .155, rng.uniform(.17,.46))
    p.save("park_fir")


# ------------------------------------------------------------------ avenues, medians and plazas (25 December 2026)


def _tube(p, m, pts, r0, r1, seg=8):
    """a bent pipe through pts, tapering from r0 to r1: one skin, no joints"""
    from mathutils import Vector
    rings = []
    vs = [Vector(q) for q in pts]
    for i, q in enumerate(vs):
        d = (vs[min(i + 1, len(vs) - 1)] - vs[max(i - 1, 0)]).normalized()
        side = d.cross(Vector((1, 0, 0)))
        side = side.normalized() if side.length > 0.01 else Vector((0, 1, 0))
        up = side.cross(d).normalized()
        r = r0 + (r1 - r0) * i / (len(vs) - 1)
        rings.append([p.bm.verts.new(q + (side * math.cos(a) + up * math.sin(a)) * r) for a in (math.tau * k / seg for k in range(seg))])
    k = p.mi(m)
    for a, b in zip(rings, rings[1:]):
        for j in range(seg):
            p.bm.faces.new([a[j], b[j], b[(j + 1) % seg], a[(j + 1) % seg]]).material_index = k
    p.bm.faces.new(list(reversed(rings[-1]))).material_index = k


def lamp_tall():
    """An avenue's lamp: an eight-sided steel pole 8.6 m high on a cast base, a curved arm 2.4 m out over the road (+y),
    a flat cobra head with its lens under it, and a small arm and lantern back over the footway."""
    reset()
    p = Part()
    steel = mat("lamp_steel", (0.3, 0.32, 0.33), 0.45, 0.6)
    dark = mat("lamp_dark", (0.09, 0.1, 0.1), 0.5, 0.5)
    lens = mat("lamplens", (0.95, 0.9, 0.78), 0.3)
    p.cyl(dark, (0, 0, 0.09), 0.23, 0.18, 8, r2=0.21)
    p.cyl(dark, (0, 0, 0.5), 0.16, 0.66, 8, r2=0.12)
    p.cyl(steel, (0, 0, 4.4), 0.1, 7.2, 8, r2=0.062)
    _tube(p, steel, [(0, 0, 7.75), (0, 0.22, 8.25), (0, 0.8, 8.62), (0, 1.6, 8.76), (0, 2.35, 8.78)], 0.05, 0.034, 6)
    _tube(p, steel, [(0, 0.02, 7.0), (0, 0.5, 7.85), (0, 0.95, 8.62)], 0.018, 0.018, 4)
    p.prism(steel, [(2.2, 8.72), (2.95, 8.69), (2.98, 8.76), (2.6, 8.88), (2.2, 8.86)], -0.14, 0.14)
    p.box(lens, (0, 2.62, 8.69), (0.2, 0.52, 0.05))
    _tube(p, steel, [(0, 0, 4.35), (0, -0.3, 4.62), (0, -0.62, 4.6)], 0.026, 0.02, 5)
    p.cyl(dark, (0, -0.62, 4.5), 0.16, 0.12, 8, r2=0.05)
    p.cyl(lens, (0, -0.62, 4.36), 0.09, 0.17, 8, r2=0.13)
    p.save("lamp_tall", smooth=("lamp_steel",))


def steamstack():
    """The orange and white stack over a leaking steam main: 0.6 m across, 2.6 m high, on its base ring over the manhole"""
    reset()
    p = Part()
    orange = mat("stack_orange", (0.85, 0.2, 0.02), 0.6)
    white = mat("stack_white", (0.85, 0.85, 0.82), 0.6)
    dark = mat("stack_dark", (0.05, 0.05, 0.05), 0.8)
    p.cyl(dark, (0, 0, 0.05), 0.42, 0.1, 14)
    for i in range(5):
        r0, r1 = 0.31 - i * 0.008, 0.31 - (i + 1) * 0.008
        p.cyl(orange if i % 2 == 0 else white, (0, 0, 0.1 + 0.25 + i * 0.5), r0, 0.5, 14, r2=r1)
    p.cyl(dark, (0, 0, 2.605), 0.24, 0.02, 14)
    p.save("steamstack", smooth=("stack_orange", "stack_white"))


def splitrail():
    """3 m of split-rail fence along x, for open land at the edge of town: a cleft post and two rough rails that overlap the next"""
    import random
    rng = random.Random(21)
    reset()
    p = Part()
    wood = mat("oldwood", (0.2, 0.16, 0.12), 0.95)
    p.box(wood, (-1.5, 0, 0.55), (0.13, 0.11, 1.15), rz=0.2)
    for z, r in ((0.45, 0.012), (0.9, -0.018)):
        a, b = (-1.62, rng.uniform(-0.03, 0.03), z - 0.03), (1.62, rng.uniform(-0.03, 0.03), z + 0.04)
        _tube(p, wood, [a, ((a[0] + b[0]) / 2, r, z + r), b], 0.062, 0.046, 5)
    p.save("splitrail")


def bagpile():
    """the night's rubbish out at the kerb (x along it, 1.7 m): six tied black bags, a clear one and flattened boxes"""
    import random
    rng = random.Random(8)
    reset()
    p = Part()
    black = mat("bag_black", (0.012, 0.012, 0.014), 0.28)
    clear = mat("bag_clear", (0.32, 0.4, 0.45), 0.25)
    card = mat("cardboard", (0.4, 0.27, 0.15), 0.9)
    spots = [(-0.6, 0, 0), (-0.15, 0.1, 0), (0.33, -0.05, 0), (-0.4, 0.02, 0.36), (0.1, 0.02, 0.38), (0.72, 0.08, 0)]
    for i, (x, y, z) in enumerate(spots):
        vs = bmesh.ops.create_icosphere(p.bm, subdivisions=2, radius=0.29)["verts"]
        sx, sy, sz = rng.uniform(0.9, 1.1), rng.uniform(0.85, 1.0), rng.uniform(0.75, 0.9)
        for v in vs:
            c = v.co.normalized()
            k = 1 + 0.07 * math.sin(c.x * 9 + i) * math.sin(c.y * 7 + i * 2)
            up = max(0.0, c.z - 0.8) * 2.2
            v.co = (x + v.co.x * sx * k * (1 - up), y + v.co.y * sy * k * (1 - up), max(0.0, z + 0.22 + v.co.z * sz * k + up * 0.13))
        for f in {f for v in vs for f in v.link_faces}:
            f.material_index = p.mi(clear if i == 5 else black)
    for j in range(3):
        p.box(card, (0.98 + j * 0.05, 0.05, 0.3), (0.03, 0.62 - j * 0.07, 0.62 - j * 0.05), rz=0.1 * j)
    p.save("bagpile", smooth=("bag_black", "bag_clear"))


# ------------------------------------------------------------------ parts that stand up to a walk past them (26 December 2026)
#
# Each is drawn whole from near by; <part>_lod.glb, a few dozen triangles, stands for it farther off and throws its shadow
# (streets.gd _lighter). Plain colours cost nothing: streets.gd puts them all in one surface (_merged). A material whose name
# begins with "vary_" takes one of a few colours by where the part stands (kitpaint.gdshader).


def _rbox(p, m, c, s, r=0.012, rz=0.0, rx=0.0, seg=1):
    """a box with its edges taken off, so they catch the light: centre c, size s, bevel r, tipped rx about x, turned rz about z"""
    from mathutils import Matrix
    old = set(p.bm.verts)
    vs = bmesh.ops.create_cube(p.bm, size=1.0)["verts"]
    for v in vs:
        v.co = (v.co.x * s[0], v.co.y * s[1], v.co.z * s[2])
    bmesh.ops.bevel(p.bm, geom=list({e for v in vs for e in v.link_edges}), offset=min(r, min(s) * 0.49), segments=seg, affect="EDGES", profile=0.5)
    vs = [v for v in p.bm.verts if v not in old]
    bmesh.ops.transform(p.bm, matrix=Matrix.Translation(c) @ Matrix.Rotation(rz, 4, "Z") @ Matrix.Rotation(rx, 4, "X"), verts=vs)
    k = p.mi(m)
    for f in {f for v in vs for f in v.link_faces}:
        f.material_index = k


def _quad(p, m, pts, uv=False):
    f = p.bm.faces.new([p.bm.verts.new(q) for q in pts])
    f.material_index = p.mi(m)
    if uv:                             # (pts from the lower left, counter-clockwise as it is looked at)
        lay = p.bm.loops.layers.uv.verify()
        for l, w in zip(f.loops, ((0, 1), (1, 1), (1, 0), (0, 0))):
            l[lay].uv = (w[0], 1 - w[1])
    return f


def _turned(p, old, a, at):
    """what was added since `old`, turned a about z and moved to at"""
    from mathutils import Matrix
    bmesh.ops.transform(p.bm, matrix=Matrix.Translation(at) @ Matrix.Rotation(a, 4, "Z"), verts=[v for v in p.bm.verts if v not in old])


# letters as strokes on a grid 1 wide and 1 high (streets.gd LETTERS has the road's)
STROKES = {"S": ((1, .9, .8, 1), (.8, 1, .2, 1), (.2, 1, 0, .82), (0, .82, .12, .58), (.12, .58, .88, .42), (.88, .42, 1, .18), (1, .18, .8, 0), (.8, 0, .2, 0), (.2, 0, 0, .1)),
           "T": ((0, 1, 1, 1), (.5, 1, .5, 0)), "O": ((.25, 0, 0, .25), (0, .25, 0, .75), (0, .75, .25, 1), (.25, 1, .75, 1), (.75, 1, 1, .75), (1, .75, 1, .25), (1, .25, .75, 0), (.75, 0, .25, 0)),
           "P": ((0, 0, 0, 1), (0, 1, .75, 1), (.75, 1, 1, .85), (1, .85, 1, .6), (1, .6, .75, .45), (.75, .45, 0, .45)),
           "N": ((0, 0, 0, 1), (0, 1, 1, 0), (1, 0, 1, 1)), "E": ((1, 0, 0, 0), (0, 0, 0, 1), (0, 1, 1, 1), (0, .52, .8, .52)),
           "W": ((0, 1, .25, 0), (.25, 0, .5, .75), (.5, .75, .75, 0), (.75, 0, 1, 1)), "A": ((0, 0, .5, 1), (.5, 1, 1, 0), (.2, .35, .8, .35)), "Y": ((0, 1, .5, .5), (1, 1, .5, .5), (.5, .5, .5, 0)),
           "B": ((0, 0, 0, 1), (0, 1, .8, 1), (.8, 1, .95, .8), (.95, .8, .8, .54), (.8, .54, 0, .54), (.8, .54, 1, .3), (1, .3, .85, 0), (.85, 0, 0, 0)), "U": ((0, 1, 0, .2), (0, .2, .25, 0), (.25, 0, .75, 0), (.75, 0, 1, .2), (1, .2, 1, 1)),
           "R": ((0, 0, 0, 1), (0, 1, .75, 1), (.75, 1, 1, .85), (1, .85, 1, .62), (1, .62, .75, .48), (.75, .48, 0, .48), (.5, .48, 1, 0)), "K": ((0, 0, 0, 1), (1, 1, 0, .42), (.3, .58, 1, 0)), "I": ((.5, 0, .5, 1),), "F": ((0, 0, 0, 1), (0, 1, 1, 1), (0, .52, .8, .52)), "G": ((1, .85, .75, 1), (.75, 1, .25, 1), (.25, 1, 0, .75), (0, .75, 0, .25), (0, .25, .25, 0), (.25, 0, .8, 0), (.8, 0, 1, .2), (1, .2, 1, .48), (1, .48, .55, .48))}


def _word(p, m, word, at, w, h, th, u=(1, 0, 0), v=(0, 0, 1)):
    """`word` centred at `at`, each letter w wide and h high on the plane of u (the way it reads) and v (up), flat strokes th thick"""
    from mathutils import Vector
    at, u, v = Vector(at), Vector(u), Vector(v)
    n = u.cross(v)
    step = w * 1.42
    x0 = -((len(word) - 1) * step + w) / 2
    for i, ch in enumerate(word):
        for k, (ax, ay, bx, by) in enumerate(STROKES.get(ch, ())):
            a = at + u * (x0 + i * step + ax * w) + v * ((ay - 0.5) * h) + n * (k * 0.00008)
            b = at + u * (x0 + i * step + bx * w) + v * ((by - 0.5) * h) + n * (k * 0.00008)
            d = (b - a).normalized() * th * 0.5
            s = n.cross(d.normalized()) * th * 0.5
            _quad(p, m, [a - d - s, b + d - s, b + d + s, a - d + s])


def _leaf(p, m, at, d, up, long, wide, fold=0.25):
    """one leaf from at along d: a kite of two triangles, folded a little along its middle"""
    from mathutils import Vector
    at, d = Vector(at), Vector(d).normalized()
    s = d.cross(Vector(up))
    s = s.normalized() if s.length > 1e-4 else Vector((1, 0, 0))
    n = s.cross(d)
    a, b = p.bm.verts.new(at), p.bm.verts.new(at + d * long)
    mid = at + d * long * 0.45 + n * wide * fold
    l, r = p.bm.verts.new(mid - s * wide * 0.5), p.bm.verts.new(mid + s * wide * 0.5)
    k = p.mi(m)
    p.bm.faces.new((a, b, l)).material_index = k
    p.bm.faces.new((a, r, b)).material_index = k


def _hedge(p, core, leaves, rng, x0, x1, half, h, n, size=0.06):
    """a clipped hedge from x0 to x1: a rough dark body, and small leaves standing out all over it"""
    from mathutils import Vector
    nx, ny, nz = max(4, round((x1 - x0) / 0.15)), 4, 4
    k = p.mi(core)
    # the skin: up one side, over the top with rounded shoulders, down the other
    prof = [(-half * 0.94, 0.0), (-half, h * 0.3), (-half, h * 0.62), (-half * 0.9, h * 0.88), (-half * 0.62, h), (0, h * 1.02), (half * 0.62, h), (half * 0.9, h * 0.88), (half, h * 0.62), (half, h * 0.3), (half * 0.94, 0.0)]
    rows = []
    for i in range(nx + 1):
        x = x0 + (x1 - x0) * i / nx
        rows.append([p.bm.verts.new((x + (rng.uniform(-0.02, 0.02) if 0 < i < nx else 0), y + rng.uniform(-0.018, 0.018), max(0.0, z + (rng.uniform(-0.025, 0.02) if z else 0)))) for y, z in prof])
    for a, b in zip(rows, rows[1:]):
        for j in range(len(prof) - 1):
            p.bm.faces.new((a[j], b[j], b[j + 1], a[j + 1])).material_index = k
    p.bm.faces.new(list(rows[0])).material_index = k
    p.bm.faces.new(list(reversed(rows[-1]))).material_index = k
    # leaves, most on the shoulders and the top, where the light is
    for i in range(n):
        j = rng.choice((0, 1, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 8, 9))
        j = min(j, len(prof) - 2)
        f = rng.random()
        y, z = prof[j][0] + (prof[j + 1][0] - prof[j][0]) * f, prof[j][1] + (prof[j + 1][1] - prof[j][1]) * f
        x = rng.uniform(x0, x1)
        out = Vector((0, y / half, (z / h) ** 2 * 1.3)).normalized()
        if rng.random() < 0.06:
            x, out = rng.choice(((x0, Vector((-1, 0, 0.2))), (x1, Vector((1, 0, 0.2)))))
        d = (out + Vector((rng.uniform(-0.9, 0.9), rng.uniform(-0.7, 0.7), rng.uniform(-0.2, 0.9)))).normalized()
        s = size * rng.uniform(0.75, 1.3)
        _leaf(p, leaves[i % len(leaves)], Vector((x, y, z)) - out * 0.012, d, out, s, s * 0.62)


def _bloom(p, petal, eye, c, r, rng, up):
    """an open flower: five petals round an eye"""
    from mathutils import Vector
    c = Vector(c)
    up = Vector(up).normalized()
    s = up.cross(Vector((0.3, 0.9, 0.1))).normalized()
    t = up.cross(s)
    a0 = rng.uniform(0, math.tau)
    k, e = p.mi(petal), p.mi(eye)
    rim = []
    for i in range(5):
        a = a0 + i * math.tau / 5
        d, w = s * math.cos(a) + t * math.sin(a), s * -math.sin(a) + t * math.cos(a)
        q = [p.bm.verts.new(c + d * r * 0.12), p.bm.verts.new(c + d * r * 0.7 + w * r * 0.4 + up * r * 0.28), p.bm.verts.new(c + d * r + up * r * 0.2), p.bm.verts.new(c + d * r * 0.7 - w * r * 0.4 + up * r * 0.28)]
        p.bm.faces.new((q[0], q[3], q[2], q[1])).material_index = k
        rim.append(c + d * r * 0.2 + up * r * 0.13)
    p.bm.faces.new([p.bm.verts.new(rim[i]) for i in (0, 2, 3)]).material_index = e


def _plant(p, mats, c, rng, r=0.13, h=0.16, blooms=5, size=0.036, blades=9):
    """a bedding plant: a low mound of leaves with open flowers over it. mats: the petals, the eye, two greens"""
    from mathutils import Vector
    for i in range(blades):
        a = i * 2.4 + rng.uniform(-0.3, 0.3)
        e = rng.uniform(0.35, 1.0)
        d = Vector((math.cos(a), math.sin(a), e))
        _leaf(p, mats[2 + i % 2], (c[0] + math.cos(a) * r * 0.12, c[1] + math.sin(a) * r * 0.12, c[2] + 0.01), d, (0, 0, 1), rng.uniform(0.8, 1.1) * h * (1.15 if e > 0.7 else 1.0), h * 0.42)
    for i in range(blooms):
        a = i * 2.4 + rng.uniform(-0.5, 0.5)
        q = r * math.sqrt((i + 0.3) / blooms) * 0.95
        up = (math.cos(a) * q * 4, math.sin(a) * q * 4, 1.0)
        _bloom(p, mats[0], mats[1], (c[0] + math.cos(a) * q, c[1] + math.sin(a) * q, c[2] + h * rng.uniform(0.92, 1.2) - q * 0.25), size * rng.uniform(0.85, 1.15), rng, up)


def _bed_mats():
    # ("bed" takes each by its name: streets.gd BEDDING. The petals' colour is the shader's: one planting scheme a stretch of street)
    return (mat("bed_petal", (0.8, 0.8, 0.8), 0.8), mat("bed_eye", (0.75, 0.5, 0.06), 0.8), mat("bed_leaf", (0.075, 0.17, 0.035), 0.8), mat("bed_leaf2", (0.12, 0.23, 0.05), 0.8))


def _hedge_mats():
    return mat("plazashrub", (0.03, 0.07, 0.02)), (mat("bed_box", (0.022, 0.066, 0.012), 0.8), mat("bed_box2", (0.036, 0.095, 0.018), 0.8), mat("bed_box3", (0.06, 0.135, 0.027), 0.8))


def _drape(p, m, x0, x1, y0, y1, h, rng, n=6):
    """a far bed: a low ridge along x, n long"""
    k = p.mi(m)
    rows = []
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        rows.append([p.bm.verts.new((x, y0, 0)), p.bm.verts.new((x, (y0 + y1) / 2 + rng.uniform(-0.03, 0.03), h * rng.uniform(0.85, 1.15))), p.bm.verts.new((x, y1, 0))])
    for a, b in zip(rows, rows[1:]):
        for j in range(2):
            p.bm.faces.new((a[j], b[j], b[j + 1], a[j + 1])).material_index = k


def medianbed():
    """2.36 m of a median's planting (x along it, 0.95 m wide): a clipped box hedge, and a drift of bedding flowers down each side"""
    import random
    rng = random.Random(11)
    reset()
    p = Part()
    core, box = _hedge_mats()
    bed = _bed_mats()
    _hedge(p, core, box, rng, -1.18, 1.18, 0.21, 0.52, 430, 0.052)
    for side in (-1, 1):
        for i in range(13):
            _plant(p, bed, (-1.1 + i * 0.183 + rng.uniform(-0.03, 0.03), side * (0.3 + 0.12 * (i % 2)), 0.0), rng, r=0.11, h=(0.19 if i % 2 == 0 else 0.13) * rng.uniform(0.9, 1.1), blooms=5, size=0.043, blades=5)
    p.save("medianbed", recalc=False, smooth=("plazashrub",))
    reset()
    p = Part()
    core, box = _hedge_mats()
    bed = _bed_mats()
    for i in range(3):
        x = -0.78 + i * 0.78
        h = 0.52 + 0.02 * (i % 2)
        p.prism(core, [(-0.22, 0.0), (0.22, 0.0), (0.21, h * 0.72), (0.12, h), (-0.12, h), (-0.21, h * 0.72)], x - 0.4, x + 0.4)
    for side in (-1, 1):
        _drape(p, bed[2], -1.18, 1.18, side * 0.36 - 0.14, side * 0.36 + 0.14, 0.12, rng, 3)
        for i in range(8):
            x, y, r = -1.03 + i * 0.295, side * (0.36 + 0.04 * (i % 2 * 2 - 1)), 0.1
            _quad(p, bed[0], [(x - r, y - r * 0.8, 0.125), (x + r * 0.8, y - r, 0.135), (x + r, y + r * 0.8, 0.13), (x - r * 0.8, y + r, 0.15)])
    p.save("medianbed_lod", recalc=False)


def _board(p, y0, z, w, h, yellow, black, white, x):
    """a hazard board facing -x: black bars across yellow, sloped to where one passes, cut off at the board's edge"""
    _rbox(p, white, (x + 0.012, y0, z), (0.018, w + 0.03, h + 0.03), 0.008)
    f = x - 0.001
    _quad(p, yellow, [(f, y0 + w / 2, z - h / 2), (f, y0 - w / 2, z - h / 2), (f, y0 - w / 2, z + h / 2), (f, y0 + w / 2, z + h / 2)])
    bar, slope = 0.105, w
    k = -h / 2 - slope
    while k < h / 2:
        # the bar's lower edge runs from (left, k) to (right, k + slope); clip the band to the board
        poly = [(-w / 2, k), (w / 2, k + slope), (w / 2, k + slope + bar), (-w / 2, k + bar)]
        for lim, sign in ((-h / 2, 1), (h / 2, -1)):
            out = []
            for i in range(len(poly)):
                a, b = poly[i], poly[(i + 1) % len(poly)]
                ina, inb = (a[1] - lim) * sign >= 0, (b[1] - lim) * sign >= 0
                if ina:
                    out.append(a)
                if ina != inb:
                    t = (lim - a[1]) / (b[1] - a[1])
                    out.append((a[0] + (b[0] - a[0]) * t, lim))
            poly = out
            if len(poly) < 3:
                break
        if len(poly) >= 3:
            fc = p.bm.faces.new([p.bm.verts.new((f - 0.001, y0 - a, z + b)) for a, b in poly])
            fc.material_index = p.mi(black)
        k += bar * 2


def _flexpost(p, body, band, foot, x, y):
    p.cyl(foot, (x, y, 0.02), 0.1, 0.04, 10, r2=0.085)
    p.cyl(body, (x, y, 0.42), 0.036, 0.78, 10)
    p.cyl(body, (x, y, 0.83), 0.036, 0.04, 10, r2=0.02)
    for z in (0.6, 0.72):
        p.cyl(band, (x, y, z), 0.039, 0.07, 10)


def mediannose():
    """where a median meets a junction (its end at -x): a hazard board on a post with its base plate, and two flexible posts"""
    for far in (False, True):
        reset()
        p = Part()
        steel = mat("steel", (0.42, 0.43, 0.44), 0.4, 0.7)
        yellow = mat("boardyellow", (0.85, 0.5, 0.02), 0.45)
        black = mat("signblack", (0.012, 0.012, 0.012), 0.5)
        white = mat("signedge", (0.72, 0.72, 0.7), 0.45)
        orange = mat("postorange", (0.78, 0.2, 0.02), 0.6)
        rubber = mat("rubber", (0.02, 0.02, 0.02), 0.9)
        if far:
            p.box(steel, (0, 0, 0.8), (0.05, 0.05, 1.6))
            _board(p, 0, 1.38, 0.38, 0.8, yellow, black, yellow, -0.05)
            for y in (-0.22, 0.22):
                p.box(orange, (-0.34, y, 0.42), (0.065, 0.065, 0.84))
            p.save("mediannose_lod", recalc=False)
            continue
        p.box(steel, (0, 0, 0.006), (0.2, 0.2, 0.012))
        for a in range(4):
            p.cyl(steel, (0.07 * (1 if a % 2 else -1), 0.07 * (1 if a > 1 else -1), 0.02), 0.011, 0.02, 6)
        p.box(steel, (0, 0, 0.92), (0.045, 0.045, 1.82))
        _board(p, 0, 1.38, 0.38, 0.8, yellow, black, white, -0.05)
        for z in (1.12, 1.64):
            p.cyl(steel, (-0.055, 0, z), 0.013, 0.012, 6, "X")
        for y in (-0.22, 0.22):
            _flexpost(p, orange, white, rubber, -0.34, y)
        p.save("mediannose", recalc=False)


def _bistro_chair(p, paint, wood):
    """a folding bistro chair, the sitter facing -y: flat steel legs that cross, five slats to the seat, two to the back"""
    for sx in (-0.19, 0.19):
        _limb(p, paint, (sx, 0.24, 0.0), (sx, -0.17, 0.455), 0.011, 0.011, 4)       # rear foot to the front of the seat
        _limb(p, paint, (sx * 0.88, -0.23, 0.0), (sx * 0.88, 0.17, 0.46), 0.011, 0.011, 4)
        _limb(p, paint, (sx * 0.88, 0.17, 0.46), (sx * 0.88, 0.25, 0.84), 0.011, 0.01, 4)
        p.box(paint, (sx, 0, 0.448), (0.016, 0.37, 0.018))
    p.box(paint, (0, 0.21, 0.035), (0.38, 0.014, 0.014))
    p.box(paint, (0, -0.2, 0.035), (0.34, 0.014, 0.014))
    for i in range(5):
        _rbox(p, wood, (0, -0.16 + i * 0.077, 0.466), (0.41, 0.062, 0.016), 0.005)
    for z, y in ((0.67, 0.209), (0.79, 0.234)):
        _rbox(p, wood, (0, y - 0.012, z), (0.38, 0.014, 0.068), 0.005, rx=-0.2)


def cafeset():
    """A plaza's cafe table: a round steel table with two cups on it, four folding chairs askew, and an eight-ribbed market umbrella 2.7 m
    across with a valance, on a weighted foot"""
    import random
    for far in (False, True):
        rng = random.Random(5)
        reset()
        p = Part()
        paint = mat("vary_chair", (0.42, 0.035, 0.03), 0.45, 0.2)
        steel = mat("cafe_steel", (0.25, 0.26, 0.27), 0.45, 0.5)
        dark = mat("cafe_foot", (0.06, 0.065, 0.065), 0.6, 0.3)
        cloth = mat("vary_cloth", (0.75, 0.68, 0.52), 0.9)
        under = mat("vary_cloth_under", (0.42, 0.38, 0.29), 0.95)
        cup = mat("cup", (0.86, 0.85, 0.8), 0.4)
        wood = mat("umbrella_pole", (0.32, 0.18, 0.08), 0.6)
        if far:
            p.cyl(steel, (0, 0, 0.73), 0.38, 0.03, 8)
            p.cyl(wood, (0, 0, 1.35), 0.03, 2.7, 4)
        else:
            lathe(p, steel, [(0.0, 0.715), (0.36, 0.715), (0.385, 0.722), (0.388, 0.738), (0.37, 0.742), (0.0, 0.738)], 24)
            lathe(p, dark, [(0.31, 0.0), (0.31, 0.035), (0.27, 0.06), (0.07, 0.085), (0.05, 0.13), (0.0, 0.13)], 20)
            p.cyl(dark, (0, 0, 0.42), 0.032, 0.6, 10)
            p.cyl(wood, (0, 0, 1.36), 0.021, 2.6, 10)
            p.cyl(dark, (0, 0, 2.7), 0.022, 0.09, 8, r2=0.006)
            for x, y in ((0.17, 0.12), (-0.2, -0.05)):
                p.cyl(cup, (x, y, 0.742), 0.05, 0.008, 12, r2=0.062)
                lathe(p, cup, [(0.022, 0.747), (0.034, 0.76), (0.038, 0.795), (0.033, 0.795), (0.028, 0.765), (0.0, 0.762)], 10)
        for i in range(4):
            old = set(p.bm.verts)
            if far:
                p.box(paint, (0, 0, 0.45), (0.38, 0.38, 0.03))
                p.box(paint, (0, 0.22, 0.73), (0.38, 0.02, 0.18))
                for sx in (-0.18, 0.18):
                    _quad(p, paint, [(sx, 0.24, 0), (sx, 0.18, 0), (sx, -0.2, 0.45), (sx, -0.14, 0.45)])
                    _quad(p, paint, [(sx, -0.24, 0), (sx, -0.18, 0), (sx, 0.27, 0.8), (sx, 0.21, 0.8)])
            else:
                _bistro_chair(p, paint, paint)
            a = i * math.pi / 2 + rng.uniform(-0.35, 0.35)
            d = rng.uniform(0.68, 0.84)
            _turned(p, old, a, (-math.sin(a) * d, math.cos(a) * d, 0))
        # the canopy: eight panels sagging between their ribs, a valance under the edge, a small vent on top
        R, z0, z1 = 1.35, 2.16, 2.62
        n = 8 if far else 32
        for lift, flip, m in ((0.0, False, cloth), (-0.012, True, under)):
            rings = []
            for q in ((0.1, 1.0) if far else (0.1, 0.42, 0.74, 1.0)):
                ring = []
                for k in range(n):
                    a = math.tau * (k + 0.5 * (n == 8)) / n
                    f = (k % 4) / 4.0 if n == 32 else 0.0         # between two ribs the cloth hangs, and is drawn in
                    sag = math.sin(f * math.pi)
                    r = R * q * (1 - 0.055 * sag)
                    ring.append(p.bm.verts.new((math.cos(a) * r, math.sin(a) * r, z1 + lift - (z1 - z0) * (q ** 1.12) - 0.045 * sag * q)))
                rings.append(ring)
            for a_, b_ in zip(rings, rings[1:]):
                for k in range(n):
                    j = (k + 1) % n
                    f = (a_[k], b_[k], b_[j], a_[j])
                    p.bm.faces.new(tuple(reversed(f)) if flip else f).material_index = p.mi(m)
        edge = [(math.cos(math.tau * (k + 0.5 * (n == 8)) / n), math.sin(math.tau * (k + 0.5 * (n == 8)) / n), math.sin((k % 4) / 4.0 * math.pi) if n == 32 else 0.0) for k in range(n)]
        for k in range(n):
            (x0, y0, s0), (x1, y1, s1) = edge[k], edge[(k + 1) % n]
            r0, r1 = R * (1 - 0.055 * s0), R * (1 - 0.055 * s1)
            a, b = (x0 * r0, y0 * r0), (x1 * r1, y1 * r1)
            t0, t1 = z0 - 0.045 * s0, z0 - 0.045 * s1
            q = [(*a, t0 - 0.15 - 0.03 * s0), (*b, t1 - 0.15 - 0.03 * s1), (*b, t1 + 0.004), (*a, t0 + 0.004)]
            _quad(p, cloth, q)
            _quad(p, under, [(x * 0.994, y * 0.994, z) for x, y, z in reversed(q)])
        if not far:
            for k in range(8):
                a = math.tau * k / 8
                _limb(p, wood, (math.cos(a) * 0.1, math.sin(a) * 0.1, z1 - 0.045), (math.cos(a) * R * 0.985, math.sin(a) * R * 0.985, z0 + 0.0), 0.009, 0.007, 3)
                _limb(p, wood, (math.cos(a) * 0.03, math.sin(a) * 0.03, 2.0), (math.cos(a) * R * 0.5, math.sin(a) * R * 0.5, z1 - (z1 - z0) * 0.5 ** 1.12 - 0.02), 0.007, 0.007, 3)
            p.cyl(wood, (0, 0, 2.0), 0.04, 0.07, 10)
            lathe(p, cloth, [(0.29, z1 - 0.07), (0.17, z1 - 0.022), (0.02, z1 + 0.03)], 16)
        p.save("cafeset" + ("_lod" if far else ""), recalc=False, smooth=() if far else ("vary_cloth", "cup", "cafe_steel", "cafe_foot"))


def treetub():
    """a plaza's tree tub: a round precast bowl 1.76 m across with a seat edge, soil, a ring of clipped box and flowers (the tree is its own part)"""
    import random
    for far in (False, True):
        rng = random.Random(3)
        reset()
        p = Part()
        stone = mat("plazagranite", (0.5, 0.49, 0.47), 0.7)
        soil = mat("soil", (0.06, 0.045, 0.03), 0.95)
        core, box = _hedge_mats()
        bed = _bed_mats()
        lathe(p, stone, [(0.66, 0.0), (0.72, 0.06), (0.8, 0.44), (0.88, 0.5), (0.88, 0.58), (0.7, 0.58), (0.7, 0.5)] if far else
              [(0.64, 0.0), (0.66, 0.05), (0.71, 0.07), (0.79, 0.4), (0.82, 0.44), (0.87, 0.47), (0.885, 0.5), (0.885, 0.555), (0.87, 0.58), (0.72, 0.58), (0.7, 0.56), (0.7, 0.48)], 12 if far else 36)
        p.cyl(soil, (0, 0, 0.5), 0.71, 0.04, 12 if far else 24)
        if far:
            lathe(p, core, [(0.6, 0.52), (0.52, 0.72), (0.25, 0.68)], 8)
        else:
            for i in range(9):
                a = i * math.tau / 9
                _plant(p, bed, (math.cos(a) * 0.57, math.sin(a) * 0.57, 0.52), rng, r=0.1, h=0.13, blooms=3, size=0.036, blades=6)
            for i in range(16):
                a = i * 2.4
                q = 0.18 + 0.24 * ((i * 0.618) % 1.0)
                for j in range(7):
                    b = a + (j - 3) * 0.75
                    _leaf(p, box[(i + j) % 3], (math.cos(a) * q, math.sin(a) * q, 0.51), (math.cos(b) * 0.7, math.sin(b) * 0.7, rng.uniform(0.6, 1.5)), (0, 0, 1), rng.uniform(0.16, 0.27), 0.055)
        p.save("treetub" + ("_lod" if far else ""), recalc=False, smooth=("plazagranite",))


def infokiosk():
    """a slim information kiosk 2.95 m high (x along the kerb): a dark case with aluminium edges, a lit poster behind glass on both broad
    sides, a tablet, a keypad and two sockets at one end, on a plinth"""
    for far in (False, True):
        reset()
        p = Part()
        case = mat("kiosk_case", (0.055, 0.06, 0.065), 0.35, 0.5)
        trim = mat("kiosk_trim", (0.52, 0.54, 0.55), 0.35, 0.8)
        poster = mat("poster", (0.35, 0.55, 0.7), 0.2)
        dark = mat("kiosk_dark", (0.015, 0.016, 0.018), 0.25, 0.2)
        blue = mat("kiosk_blue", (0.02, 0.2, 0.55), 0.4)
        screen = mat("kioskscreen", (0.35, 0.55, 0.7), 0.2)
        box = p.box if far else (lambda m, c, s: _rbox(p, m, c, s, 0.022, seg=2))
        box(case, (0, 0, 1.52), (0.92, 0.28, 2.84))
        for s in (-1, 1):
            y = s * (0.141 if far else 0.1425)
            _quad(p, poster, [(-0.37 * s * -1, y, 1.06), (0.37 * s * -1, y, 1.06), (0.37 * s * -1, y, 2.72), (-0.37 * s * -1, y, 2.72)] if s > 0 else
                  [(-0.37, y, 1.06), (0.37, y, 1.06), (0.37, y, 2.72), (-0.37, y, 2.72)], uv=True)
        if far:
            p.save("infokiosk_lod", recalc=False)
            continue
        p.box(trim, (0, 0, 0.03), (1.02, 0.38, 0.06))
        _rbox(p, case, (0, 0, 0.09), (0.96, 0.32, 0.08), 0.01)
        for s in (-1, 1):
            for x in (-0.39, 0.39):                       # the poster's frame
                p.box(trim, (x, s * 0.143, 1.89), (0.02, 0.012, 1.72))
            for z in (1.04, 2.74):
                p.box(trim, (0, s * 0.143, z), (0.8, 0.012, 0.02))
            p.box(blue, (0, s * 0.1415, 0.8), (0.74, 0.006, 0.05))
            for k in range(7):                            # the vent under it
                p.box(dark, (0, s * 0.1415, 0.32 + k * 0.035), (0.5, 0.006, 0.014))
            _word(p, trim, "INFO", (0, s * 0.1455, 0.66), 0.045, 0.075, 0.014, (-s, 0, 0))
        # the end one stands at
        p.box(dark, (0.461, 0, 1.3), (0.01, 0.2, 0.62))
        _quad(p, screen, [(0.4675, -0.08, 1.28), (0.4675, 0.08, 1.28), (0.4675, 0.08, 1.55), (0.4675, -0.08, 1.55)])
        for i in range(4):
            for j in range(3):
                p.box(trim, (0.468, -0.045 + j * 0.045, 1.21 - i * 0.04), (0.008, 0.03, 0.025))
        p.cyl(mat("kiosk_red", (0.6, 0.03, 0.02), 0.4), (0.47, 0, 1.65), 0.022, 0.016, 10, "X")
        p.save("infokiosk", recalc=False)


def _wheel(p, tyre, rim, x, y, r=0.33, seg=16):
    """a bicycle's wheel in the y-z plane: a round tyre, a rim and its spokes"""
    k = p.mi(tyre)
    rows = []
    for i in range(seg):
        a = math.tau * i / seg
        c, s = math.cos(a), math.sin(a)
        rows.append([p.bm.verts.new((x + dx, y + c * (r + dr), r + 0.0 + s * (r + dr))) for dx, dr in ((0, 0.0), (0.021, -0.02), (0, -0.045), (-0.021, -0.02))])
    for i in range(seg):
        a, b = rows[i], rows[(i + 1) % seg]
        for j in range(4):
            p.bm.faces.new((a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j])).material_index = k
    for i in range(7):
        a = math.pi * i / 7
        d = (math.cos(a) * (r - 0.045), math.sin(a) * (r - 0.045))
        _limb(p, rim, (x, y - d[0], r - d[1]), (x, y + d[0], r + d[1]), 0.0035, 0.0035, 3)
    p.cyl(rim, (x, y, r), 0.03, 0.09, 8, "X")


def _sharebike(p, blue, tyre, rim, dark, grey, x):
    """a share bike along y (its front at +y): a thick step-through frame, guards, a basket, a wide saddle, a chain case"""
    for y in (0.5, -0.6):
        _wheel(p, tyre, rim, x, y)
    tube = lambda m, pts, r0, r1, seg=6: _tube(p, m, pts, r0, r1, seg)
    tube(blue, [(x, 0.31, 0.86), (x, 0.24, 0.62), (x, 0.06, 0.4), (x, -0.13, 0.33)], 0.04, 0.048)
    tube(blue, [(x, -0.13, 0.31), (x, -0.27, 0.72)], 0.032, 0.026)
    tube(grey, [(x, -0.26, 0.68), (x, -0.3, 0.9)], 0.015, 0.015, 6)
    for s in (-1, 1):
        tube(blue, [(x + s * 0.03, -0.13, 0.33), (x + s * 0.045, -0.6, 0.33)], 0.014, 0.012, 5)
        tube(blue, [(x + s * 0.02, -0.24, 0.62), (x + s * 0.045, -0.6, 0.33)], 0.011, 0.011, 5)
        tube(blue, [(x + s * 0.012, 0.36, 0.76), (x + s * 0.045, 0.5, 0.33)], 0.017, 0.012, 5)
    tube(blue, [(x, 0.36, 0.74), (x, 0.3, 0.9), (x, 0.28, 1.0)], 0.028, 0.022, 7)
    # guards: a rounded band over each wheel
    for y, a0, a1 in ((-0.6, 0.2, 3.2), (0.5, 0.35, 2.5)):
        prev = None
        for k in range(8):
            a = a0 + (a1 - a0) * k / 7
            c, s = math.cos(a), math.sin(a)
            row = [(x + dx, y + c * (0.36 + dr), 0.33 + s * (0.36 + dr)) for dx, dr in ((-0.04, -0.02), (-0.022, 0.006), (0.022, 0.006), (0.04, -0.02))]
            if prev:
                for j in range(3):
                    _quad(p, blue, [prev[j + 1], prev[j], row[j], row[j + 1]])
            prev = row
    _rbox(p, grey, (x + 0.055, -0.33, 0.33), (0.016, 0.42, 0.1), 0.007)            # the chain case
    p.cyl(dark, (x, -0.13, 0.31), 0.035, 0.16, 8, "X")
    for s in (-1, 1):
        _limb(p, grey, (x + s * 0.08, -0.13, 0.31), (x + s * 0.09, -0.13 + s * 0.13, 0.31 - s * 0.1), 0.011, 0.009, 5)
        _rbox(p, dark, (x + s * 0.13, -0.13 + s * 0.13, 0.31 - s * 0.1), (0.08, 0.07, 0.022), 0.006)
    # the saddle
    p.prism(dark, [(-0.46, 0.9), (-0.18, 0.9), (-0.14, 0.925), (-0.2, 0.95), (-0.44, 0.965), (-0.48, 0.94)], x - 0.035, x + 0.035)
    _rbox(p, dark, (x, -0.38, 0.932), (0.19, 0.17, 0.05), 0.02, seg=2)
    tube(dark, [(x - 0.31, 0.1, 1.08), (x - 0.24, 0.17, 1.075), (x, 0.28, 1.02), (x + 0.24, 0.17, 1.075), (x + 0.31, 0.1, 1.08)], 0.016, 0.016, 6)
    # the basket: a tapered tray with an open front lattice
    for a, b in (((-0.15, 0.36), (0.15, 0.36)), ((0.15, 0.36), (0.18, 0.62)), ((0.18, 0.62), (-0.18, 0.62)), ((-0.18, 0.62), (-0.15, 0.36))):
        q = [(x + a[0] * 0.8, a[1], 0.87), (x + b[0] * 0.8, b[1], 0.87), (x + b[0], b[1], 1.05), (x + a[0], a[1], 1.05)]
        _quad(p, dark, q)
        _quad(p, dark, [q[1], q[0], q[3], q[2]])
    _quad(p, dark, [(x - 0.12, 0.36, 0.875), (x + 0.12, 0.36, 0.875), (x + 0.144, 0.62, 0.875), (x - 0.144, 0.62, 0.875)])
    p.cyl(mat("bikelight", (0.9, 0.9, 0.85), 0.3), (x, 0.64, 0.95), 0.03, 0.03, 10, "Y")
    p.box(mat("biketail", (0.6, 0.02, 0.02), 0.3), (x, -0.985, 0.5), (0.05, 0.015, 0.04))


def bikedock():
    """Six bays of a bike share dock (x along the kerb, 4.8 m): a plate on the road, a post a bay with its slot and light, four blue bicycles in,
    and the pay post with its map"""
    reset()
    p = Part()
    rail = mat("dock_rail", (0.32, 0.33, 0.34), 0.5, 0.5)
    post = mat("dock_post", (0.16, 0.17, 0.18), 0.4, 0.4)
    blue = mat("dock_blue", (0.012, 0.085, 0.4), 0.32, 0.2)
    tyre = mat("rubber", (0.02, 0.02, 0.02), 0.9)
    rim = mat("dock_rim", (0.42, 0.43, 0.44), 0.4, 0.6)
    dark = mat("dock_dark", (0.03, 0.03, 0.034), 0.55)
    green = mat("dock_light", (0.05, 0.6, 0.12), 0.3)
    poster = mat("poster", (0.35, 0.55, 0.7), 0.2)
    screen = mat("screen", (0.1, 0.12, 0.1), 0.1)
    _rbox(p, rail, (0.0, 0.82, 0.02), (4.86, 0.52, 0.04), 0.015)
    for i in range(6):
        x = -2.0 + i * 0.8
        # the post leans to the bicycle, a slot in its face
        p.prism(post, [(0.72, 0.04), (0.98, 0.04), (0.92, 0.8), (0.86, 0.86), (0.76, 0.84), (0.72, 0.74)], x - 0.075, x + 0.075)
        _rbox(p, blue, (x, 0.83, 0.79), (0.162, 0.2, 0.1), 0.014, rx=0.2)
        p.box(dark, (x, 0.716, 0.55), (0.05, 0.012, 0.2))
        p.cyl(green, (x, 0.724, 0.7), 0.014, 0.012, 8, "Y")
        if i not in (1, 4):
            _sharebike(p, blue, tyre, rim, dark, rail, x)
    _rbox(p, rail, (2.75, 0.82, 0.02), (0.66, 0.42, 0.04), 0.012)
    _rbox(p, post, (2.75, 0.82, 1.1), (0.52, 0.16, 2.14), 0.02, seg=2)
    _rbox(p, blue, (2.75, 0.82, 2.24), (0.56, 0.19, 0.2), 0.02, seg=2)
    for s in (-1, 1):
        y = 0.82 + s * 0.0815
        _quad(p, poster, [(2.75 - 0.2 * -s, y, 1.42), (2.75 + 0.2 * -s, y, 1.42), (2.75 + 0.2 * -s, y, 2.02), (2.75 - 0.2 * -s, y, 2.02)], uv=True)
        _word(p, mat("signwhite", (0.85, 0.85, 0.83), 0.4), "BIKES", (2.75, 0.82 + s * 0.0965, 2.24), 0.06, 0.1, 0.016, (-s, 0, 0))
    _quad(p, screen, [(2.63, 0.7385, 1.05), (2.87, 0.7385, 1.05), (2.87, 0.7385, 1.25), (2.63, 0.7385, 1.25)])
    p.box(dark, (2.75, 0.736, 0.93), (0.14, 0.012, 0.07))
    p.save("bikedock", recalc=False, smooth=("rubber",))
    # from afar: the plate, the posts, and each bicycle as a frame and two wheels of flat plates
    reset()
    p = Part()
    rail = mat("dock_rail", (0.32, 0.33, 0.34), 0.5, 0.5)
    post = mat("dock_post", (0.16, 0.17, 0.18), 0.4, 0.4)
    blue = mat("dock_blue", (0.012, 0.085, 0.4), 0.32, 0.2)
    dark = mat("dock_dark", (0.03, 0.03, 0.034), 0.55)
    p.box(rail, (0, 0.82, 0.02), (4.86, 0.52, 0.04))
    for i in range(6):
        x = -2.0 + i * 0.8
        p.box(post, (x, 0.84, 0.44), (0.15, 0.2, 0.8))
        if i in (1, 4):
            continue
        for y in (0.5, -0.6):
            r0, r1 = 0.33, 0.27
            ring_ = [(math.cos(math.tau * k / 8), math.sin(math.tau * k / 8)) for k in range(8)]
            for k in range(8):
                (c0, s0), (c1, s1) = ring_[k], ring_[(k + 1) % 8]
                q = [(x, y + c0 * r0, 0.33 + s0 * r0), (x, y + c1 * r0, 0.33 + s1 * r0), (x, y + c1 * r1, 0.33 + s1 * r1), (x, y + c0 * r1, 0.33 + s0 * r1)]
                _quad(p, dark, q)
        p.box(blue, (x, 0.1, 0.55), (0.08, 0.5, 0.1), rx=0.75)
        p.box(blue, (x, -0.42, 0.56), (0.08, 0.62, 0.09), rx=-0.3)
        p.box(blue, (x, 0.42, 0.7), (0.07, 0.09, 0.7), rx=0.3)
        p.box(dark, (x, -0.35, 0.93), (0.17, 0.26, 0.05))
        p.box(dark, (x, 0.2, 1.06), (0.6, 0.05, 0.035))
        p.box(dark, (x, 0.5, 0.96), (0.32, 0.26, 0.18))
    p.box(post, (2.75, 0.82, 1.1), (0.52, 0.16, 2.14))
    p.box(blue, (2.75, 0.82, 2.24), (0.56, 0.19, 0.2))
    p.save("bikedock_lod", recalc=False)


def shelter():
    """a bus shelter (the street at +y): slim steel posts, a curved glass roof on five ribs, glass at the back in three panes with a rail,
    a slatted bench with arms, a lit poster box at one end and a map at the other"""
    L, D, H = 4.0, 1.5, 2.45
    for far in (False, True):
        reset()
        p = Part()
        frame = mat("frame", (0.13, 0.14, 0.15), 0.4, 0.6)
        glass = mat("shelterglass", (0.5, 0.6, 0.62), 0.05, 0.1)
        roof = mat("shelterroof", (0.42, 0.52, 0.54), 0.08, 0.1)
        poster = mat("poster", (0.85, 0.8, 0.6), 0.3)
        blue = mat("signblue", (0.02, 0.09, 0.34), 0.4)
        white = mat("signwhite", (0.85, 0.85, 0.83), 0.4)
        wood = mat("shelterwood", (0.3, 0.17, 0.08), 0.6)
        arc = [(-D / 2 - 0.12, H), (-D / 4, H + 0.13), (D / 8, H + 0.17), (D / 2, H + 0.1), (D / 2 + 0.25, H + 0.02)]
        if far:
            for x in (-L / 2, L / 2):
                for y in (-D / 2, D / 2):
                    p.box(frame, (x, y, H / 2), (0.08, 0.08, H))
            for (y0, z0), (y1, z1) in zip(arc[::2], arc[2::2]):
                q = [(-L / 2 - 0.15, y0, z0), (L / 2 + 0.15, y0, z0), (L / 2 + 0.15, y1, z1), (-L / 2 - 0.15, y1, z1)]
                _quad(p, roof, q)
                _quad(p, roof, [(x, y, z - 0.05) for x, y, z in reversed(q)])
            for s in (1, -1):
                q = [(-L / 2, -D / 2, 0.25), (L / 2, -D / 2, 0.25), (L / 2, -D / 2, 2.25), (-L / 2, -D / 2, 2.25)]
                _quad(p, glass, q if s > 0 else list(reversed(q)))
            p.box(frame, (L / 2, 0, 1.3), (0.12, D - 0.14, 1.95))
            for s in (-1, 1):
                x = L / 2 + s * 0.0612
                _quad(p, poster, [(x, -0.58 * s, 0.45), (x, 0.58 * s, 0.45), (x, 0.58 * s, 2.15), (x, -0.58 * s, 2.15)], uv=True)
            p.box(wood, (0, -D / 2 + 0.28, 0.46), (L - 0.9, 0.36, 0.05))
            p.save("shelter_lod", recalc=False)
            continue
        for x in (-L / 2, L / 2):
            for y in (-D / 2, D / 2):
                p.cyl(frame, (x, y, H / 2), 0.038, H, 12)
                p.cyl(frame, (x, y, 0.02), 0.08, 0.04, 12, r2=0.06)
        # the roof: ribs, a gutter to the back and a fascia to the street, glass between
        for i in range(5):
            x = -L / 2 - 0.1 + i * (L + 0.2) / 4
            for (y0, z0), (y1, z1) in zip(arc, arc[1:]):
                q = [(y0, z0 - 0.07), (y1, z1 - 0.07), (y1, z1), (y0, z0)]
                p.prism(frame, q, x - 0.022, x + 0.022)
        for (y0, z0), (y1, z1) in zip(arc, arc[1:]):
            q = [(-L / 2 - 0.15, y0, z0 + 0.006), (L / 2 + 0.15, y0, z0 + 0.006), (L / 2 + 0.15, y1, z1 + 0.006), (-L / 2 - 0.15, y1, z1 + 0.006)]
            _quad(p, roof, q)
            _quad(p, roof, [(a, b, c - 0.01) for a, b, c in reversed(q)])
        _rbox(p, frame, (0, arc[0][0], H - 0.03), (L + 0.3, 0.09, 0.1), 0.012)
        _rbox(p, frame, (0, arc[-1][0], H - 0.02), (L + 0.34, 0.05, 0.13), 0.012)
        _rbox(p, frame, (0, D / 2, H + 0.02), (L, 0.06, 0.08), 0.01)
        _rbox(p, blue, (0.0, arc[-1][0] + 0.027, H - 0.02), (1.3, 0.012, 0.1), 0.003)
        _word(p, white, "BUS STOP", (0, arc[-1][0] + 0.0345, H - 0.02), 0.045, 0.06, 0.011, (-1, 0, 0))
        # the back: three panes in slim mullions, dots across them at eye level so that nobody walks into the glass
        for i in range(4):
            x = -L / 2 + i * L / 3
            if 0 < i < 3:
                p.box(frame, (x, -D / 2, 1.25), (0.035, 0.05, 2.36))
        for z in (0.2, 2.3):
            p.box(frame, (0, -D / 2, z), (L, 0.05, 0.05))
        for i in range(3):
            x0, x1 = -L / 2 + i * L / 3 + 0.03, -L / 2 + (i + 1) * L / 3 - 0.03
            q = [(x0, -D / 2 - 0.006, 0.23), (x1, -D / 2 - 0.006, 0.23), (x1, -D / 2 - 0.006, 2.27), (x0, -D / 2 - 0.006, 2.27)]
            _quad(p, glass, q)
            _quad(p, glass, [(a, b + 0.012, c) for a, b, c in reversed(q)])
            for k in range(9):
                x = x0 + 0.07 + k * (x1 - x0 - 0.14) / 8
                for s in (-1, 1):
                    y = -D / 2 + s * 0.0075
                    _quad(p, white, [(x - 0.013, y, 1.42), (x + 0.013, y, 1.42), (x + 0.013, y, 1.446), (x - 0.013, y, 1.446)] if s < 0 else [(x + 0.013, y, 1.42), (x - 0.013, y, 1.42), (x - 0.013, y, 1.446), (x + 0.013, y, 1.446)])
        # the bench
        for i in range(4):
            _rbox(p, wood, (-0.1, -D / 2 + 0.15 + i * 0.095, 0.47), (L - 1.2, 0.08, 0.03), 0.008)
        for i in range(4):
            x = -0.1 + (i - 1.5) * (L - 1.35) / 3
            _limb(p, frame, (x, -D / 2 + 0.29, 0.0), (x, -D / 2 + 0.29, 0.45), 0.022, 0.022, 8)
            p.box(frame, (x, -D / 2 + 0.29, 0.445), (0.03, 0.36, 0.02))
            _tube(p, frame, [(x, -D / 2 + 0.12, 0.47), (x, -D / 2 + 0.14, 0.68), (x, -D / 2 + 0.4, 0.68), (x, -D / 2 + 0.43, 0.47)], 0.011, 0.011, 6)
        # the poster box
        _rbox(p, frame, (L / 2, 0, 1.3), (0.14, D - 0.12, 1.98), 0.02, seg=2)
        for s in (-1, 1):
            x = L / 2 + s * 0.0715
            _quad(p, poster, [(x, -0.57 * s, 0.45), (x, 0.57 * s, 0.45), (x, 0.57 * s, 2.15), (x, -0.57 * s, 2.15)], uv=True)
            for y in (-0.59, 0.59):
                p.box(mat("kiosk_trim", (0.52, 0.54, 0.55), 0.35, 0.8), (x, y, 1.3), (0.012, 0.02, 1.76))
            for z in (0.43, 2.17):
                p.box(mat("kiosk_trim", (0.52, 0.54, 0.55), 0.35, 0.8), (x, 0, z), (0.012, 1.2, 0.02))
        # the other end: a pane with the route map on it
        for s in (-1, 1):
            x = -L / 2 + s * 0.006
            y0 = 0.62
            _quad(p, glass, [(x, -y0 * s, 0.25), (x, y0 * s, 0.25), (x, y0 * s, 2.2), (x, -y0 * s, 2.2)])
            _quad(p, white, [(x * 1.0 + s * 0.002, -0.3 * s, 1.15), (x + s * 0.002, 0.3 * s, 1.15), (x + s * 0.002, 0.3 * s, 1.95), (x + s * 0.002, -0.3 * s, 1.95)])
            for k, (c, y, z, w, h) in enumerate(((blue, 0, 1.88, 0.56, 0.08), (blue, -0.16, 1.5, 0.02, 0.6), (mat("signred", (0.6, 0.03, 0.02), 0.4), 0.02, 1.6, 0.36, 0.02), (mat("mapgreen", (0.05, 0.4, 0.12), 0.4), 0.12, 1.45, 0.02, 0.45), (mat("signblack", (0.012, 0.012, 0.012), 0.5), 0.05, 1.24, 0.4, 0.015), (mat("signblack", (0.012, 0.012, 0.012), 0.5), 0.0, 1.2, 0.5, 0.015))):
                xx = x + s * (0.0035 + k * 0.0006)
                _quad(p, c, [(xx, (y - w / 2) if s > 0 else (y + w / 2), z - h / 2), (xx, (y + w / 2) if s > 0 else (y - w / 2), z - h / 2), (xx, (y + w / 2) if s > 0 else (y - w / 2), z + h / 2), (xx, (y - w / 2) if s > 0 else (y + w / 2), z + h / 2)])
        p.save("shelter", recalc=False, smooth=("shelterroof",))


def _signpost(p, h, m):
    """a perforated square post as New York's signs stand on, its foot in a sleeve"""
    p.box(m, (0, 0, h / 2), (0.045, 0.045, h))
    p.box(m, (0, 0, 0.09), (0.062, 0.062, 0.18))


def _holes(p, m, z0, z1):
    z = z0
    while z < z1:
        for s in (-1, 1):
            q = [(-0.006, s * 0.0232, z), (0.006, s * 0.0232, z), (0.006, s * 0.0232, z + 0.012), (-0.006, s * 0.0232, z + 0.012)]
            _quad(p, m, q if s < 0 else list(reversed(q)))
        z += 0.05


def _bolts(p, m, y, zs):
    for z in zs:
        p.cyl(m, (0, y, z), 0.011, 0.012, 6, "Y")


def _ngon(p, m, c, r, n, turn, y, back=False):
    """a flat plate of n sides facing +y"""
    q = [p.bm.verts.new((c[0] - math.cos(turn + math.tau * i / n) * r, y, c[1] + math.sin(turn + math.tau * i / n) * r)) for i in range(n)]
    f = p.bm.faces.new(q if not back else list(reversed(q)))
    f.normal_update()
    if (f.normal.y < 0) != back:
        f.normal_flip()
    f.material_index = p.mi(m)


SIGN_MATS = lambda: (mat("signpole", (0.3, 0.32, 0.31), 0.5, 0.6), mat("signwhite", (0.85, 0.85, 0.83), 0.4), mat("signred", (0.58, 0.02, 0.018), 0.38), mat("signblack", (0.012, 0.012, 0.012), 0.45), mat("signback", (0.42, 0.43, 0.43), 0.4, 0.7))


def sign():
    """a stop sign facing +y: an octagon 0.76 m across with its white border and STOP, on a perforated post"""
    reset()
    p = Part()
    pole, white, red, black, back = SIGN_MATS()
    _signpost(p, 2.75, pole)
    _holes(p, black, 0.3, 1.9)
    t = math.pi / 8
    _ngon(p, back, (0, 2.36), 0.41, 8, t, 0.026, back=True)
    _ngon(p, white, (0, 2.36), 0.41, 8, t, 0.031)
    _ngon(p, red, (0, 2.36), 0.385, 8, t, 0.0325)
    _word(p, white, "STOP", (0, 0.0345, 2.36), 0.108, 0.25, 0.036, (-1, 0, 0))
    _bolts(p, back, 0.036, (2.1, 2.62))
    p.save("sign", recalc=False)


def noparking():
    """a NO PARKING sign facing +y: a white plate, a P under a red ring and bar, its line of hours, an arrow each way"""
    reset()
    p = Part()
    pole, white, red, black, back = SIGN_MATS()
    _signpost(p, 2.6, pole)
    _holes(p, black, 0.3, 1.8)
    for (z, h) in ((2.27, 0.46), (1.93, 0.18)):
        _rbox(p, back, (0, 0.03, z), (0.31, 0.006, h), 0.002)
        _quad(p, white, [(0.153, 0.0335, z - h / 2 + 0.003), (-0.153, 0.0335, z - h / 2 + 0.003), (-0.153, 0.0335, z + h / 2 - 0.003), (0.153, 0.0335, z + h / 2 - 0.003)])
    _ngon(p, red, (0, 2.35), 0.118, 20, 0, 0.0345)
    _ngon(p, white, (0, 2.35), 0.094, 20, 0, 0.0352)
    _word(p, black, "P", (0, 0.036, 2.35), 0.07, 0.115, 0.024, (-1, 0, 0))
    d = 0.1 * 0.7071
    w = 0.0085
    _quad(p, red, [(d + w, 0.0372, 2.35 + d - w), (-d + w, 0.0372, 2.35 - d - w), (-d - w, 0.0372, 2.35 - d + w), (d - w, 0.0372, 2.35 + d + w)])
    _word(p, red, "NO PARKING", (0, 0.0345, 2.185), 0.0165, 0.032, 0.0055, (-1, 0, 0))
    for i, wd in enumerate((0.2, 0.16)):
        _quad(p, black, [(wd / 2, 0.0345, 2.125 - i * 0.03), (-wd / 2, 0.0345, 2.125 - i * 0.03), (-wd / 2, 0.0345, 2.137 - i * 0.03), (wd / 2, 0.0345, 2.137 - i * 0.03)])
    _quad(p, red, [(0.1, 0.0345, 1.922), (-0.1, 0.0345, 1.922), (-0.1, 0.0345, 1.938), (0.1, 0.0345, 1.938)])
    for s in (-1, 1):
        q = [(s * 0.135, 0.0346, 1.93), (s * 0.09, 0.0346, 1.96), (s * 0.09, 0.0346, 1.9)]
        f = p.bm.faces.new([p.bm.verts.new(a) for a in (q if s < 0 else reversed(q))])
        f.normal_update()
        if f.normal.y < 0:
            f.normal_flip()
        f.material_index = p.mi(red)
    _bolts(p, back, 0.036, (2.47, 2.07, 1.98, 1.87))
    p.save("noparking", recalc=False)


def oneway():
    """a ONE WAY sign facing +y: a black plate, a white arrow along +x with the words in it"""
    reset()
    p = Part()
    pole, white, red, black, back = SIGN_MATS()
    _signpost(p, 2.85, pole)
    _holes(p, black, 0.3, 2.2)
    z = 2.55
    _rbox(p, back, (0, 0.03, z), (0.92, 0.006, 0.31), 0.002)
    _quad(p, white, [(0.457, 0.0335, z - 0.152), (-0.457, 0.0335, z - 0.152), (-0.457, 0.0335, z + 0.152), (0.457, 0.0335, z + 0.152)])
    _quad(p, black, [(0.445, 0.0342, z - 0.14), (-0.445, 0.0342, z - 0.14), (-0.445, 0.0342, z + 0.14), (0.445, 0.0342, z + 0.14)])
    _quad(p, white, [(0.27, 0.035, z - 0.062), (-0.4, 0.035, z - 0.062), (-0.4, 0.035, z + 0.062), (0.27, 0.035, z + 0.062)])
    f = p.bm.faces.new([p.bm.verts.new(q) for q in ((0.415, 0.035, z), (0.25, 0.035, z - 0.118), (0.25, 0.035, z + 0.118))])
    f.normal_update()
    if f.normal.y < 0:
        f.normal_flip()
    f.material_index = p.mi(white)
    _word(p, black, "ONE WAY", (-0.02, 0.0358, z), 0.052, 0.078, 0.0135, (-1, 0, 0))
    _bolts(p, back, 0.037, (z - 0.105, z + 0.105))
    p.save("oneway", recalc=False)


def busstop():
    """a bus stop's pole where there is no room for a shelter: a blue flag with a white bus on it, read from both ways along the kerb (+y is
    the street), route plates under it and a framed timetable"""
    reset()
    p = Part()
    pole = mat("signpole", (0.3, 0.32, 0.31), 0.5, 0.6)
    blue = mat("signblue", (0.02, 0.09, 0.34), 0.4)
    white = mat("signwhite", (0.85, 0.85, 0.83), 0.4)
    dark = mat("signblack", (0.012, 0.012, 0.012), 0.45)
    p.cyl(pole, (0, 0, 1.5), 0.036, 3.0, 12)
    p.cyl(pole, (0, 0, 0.02), 0.09, 0.04, 12, r2=0.05)
    p.cyl(pole, (0, 0, 3.01), 0.042, 0.04, 12, r2=0.02)
    _rbox(p, blue, (0, 0.33, 2.5), (0.022, 0.54, 0.72), 0.008)
    for s in (-1, 1):
        def plate(m, y, z, w, h, up=0.0):
            x = s * (0.0118 + up)
            a, b = (y - w / 2, y + w / 2) if s > 0 else (y + w / 2, y - w / 2)
            _quad(p, m, [(x, a, z - h / 2), (x, b, z - h / 2), (x, b, z + h / 2), (x, a, z + h / 2)])
        plate(white, 0.33, 2.6, 0.38, 0.21)                       # the bus: its body, windows, door and wheels
        for k in range(4):
            plate(blue, 0.33 + (k - 1.5) * 0.085, 2.635, 0.07, 0.07, 0.0006)
        plate(blue, 0.33, 2.545, 0.34, 0.012, 0.0006)
        for y in (0.23, 0.43):
            p.cyl(white, (s * 0.0125, y, 2.488), 0.036, 0.003, 14, "X")
            p.cyl(blue, (s * 0.0135, y, 2.488), 0.016, 0.003, 10, "X")
        _word(p, white, "BUS STOP", (s * 0.0125, 0.33, 2.77), 0.034, 0.05, 0.009, (0, s, 0))
        for k in range(2):                                         # the routes
            plate(white, 0.33, 2.36 - k * 0.1, 0.4, 0.075)
            _word(p, blue, ("B U", "O B")[k], (s * 0.0128, 0.33, 2.36 - k * 0.1), 0.03, 0.045, 0.009, (0, s, 0))
    _rbox(p, dark, (0, 0, 1.45), (0.09, 0.3, 0.46), 0.012)
    for s in (-1, 1):
        x = s * 0.0465
        a = 0.13 * s
        _quad(p, white, [(x, -a, 1.25), (x, a, 1.25), (x, a, 1.65), (x, -a, 1.65)])
        _quad(p, blue, [(x + s * 0.0006, -a, 1.59), (x + s * 0.0006, a, 1.59), (x + s * 0.0006, a, 1.65), (x + s * 0.0006, -a, 1.65)])
        for k in range(8):
            w = a * (0.86 if k % 3 else 0.6)
            _quad(p, dark, [(x + s * 0.0006, -a * 0.86, 1.28 + k * 0.036), (x + s * 0.0006, w, 1.28 + k * 0.036), (x + s * 0.0006, w, 1.288 + k * 0.036), (x + s * 0.0006, -a * 0.86, 1.288 + k * 0.036)])
    p.save("busstop", recalc=False)


def _panelbox(p, m, s, t, c):
    """four walls of cast concrete with a rolled rim, open on top: outside s square, t thick, c high"""
    lathe4 = [(s * 0.46, 0.0), (s * 0.47, 0.05), (s * 0.5, 0.07), (s * 0.5, c - 0.1), (s * 0.53, c - 0.08), (s * 0.535, c - 0.015), (s * 0.52, c), (s * 0.5 - t, c), (s * 0.5 - t, c - 0.12)]
    k = p.mi(m)
    rows = [[p.bm.verts.new((sx * r, sy * r, z)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))] for r, z in lathe4]
    for a, b in zip(rows, rows[1:]):
        for j in range(4):
            p.bm.faces.new((a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j])).material_index = k


def planter():
    """a cast concrete planter 1.2 m square with a rolled rim: a rounded box shrub in the middle, flowers round it (plazas, wide footways)"""
    import random
    from mathutils import Vector
    for far in (False, True):
        rnd = random.Random(21)
        reset()
        conc = mat("planter", (0.66, 0.64, 0.6), 0.85)
        soil = mat("soil", (0.15, 0.11, 0.08), 1.0)
        core, box = _hedge_mats()
        bed = _bed_mats()
        p = Part()
        if far:
            p.box(conc, (0, 0, 0.29), (1.22, 1.22, 0.58))
            lathe(p, core, [(0.5, 0.56), (0.5, 0.95), (0.3, 1.26), (0.0, 1.33)], 6)
            p.save("planter_lod", recalc=False)
            continue
        _panelbox(p, conc, 1.16, 0.09, 0.6)
        _quad(p, soil, [(-0.5, -0.5, 0.54), (0.5, -0.5, 0.54), (0.5, 0.5, 0.54), (-0.5, 0.5, 0.54)])
        vs = bmesh.ops.create_icosphere(p.bm, subdivisions=3, radius=0.4)["verts"]
        for v in vs:
            n = v.co.normalized()
            v.co = v.co * (1 + 0.05 * math.sin(n.x * 9 + n.z * 5) * math.sin(n.y * 8)) + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))) * 0.008
            v.co.z = v.co.z * 0.92 + 0.9
        for f in {f for v in vs for f in v.link_faces}:
            f.material_index = p.mi(core)
        for i in range(380):
            z = 1 - (i + 0.5) / 380 * 1.6
            a = i * 2.39996
            n = Vector((math.cos(a) * math.sqrt(max(0.0, 1 - z * z)), math.sin(a) * math.sqrt(max(0.0, 1 - z * z)), z))
            d = n + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.4, 1))) * 0.8
            q = Vector((n.x, n.y, n.z * 0.92)) * 0.395 + Vector((0, 0, 0.9))
            s = 0.055 * rnd.uniform(0.75, 1.3)
            _leaf(p, box[i % 3], q, d, n, s, s * 0.62)
        for i in range(12):
            t = i / 12 * 4
            side = int(t)
            u = (t - side) * 0.84 - 0.42
            x, y = ((u, -0.42), (0.42, u), (-u, 0.42), (-0.42, -u))[side]
            _plant(p, bed, (x + rnd.uniform(-0.02, 0.02), y, 0.545), rnd, r=0.085, h=0.12, blooms=3, size=0.036, blades=5)
        p.save("planter", recalc=False, smooth={"plazashrub"})


def plazaplanter():
    """a raised planter 3.0 x 1.6 m, 0.5 m high: granite walls with a wide seat edge in four stones, soil, box hedge at the ends, flowers before it
    (a young tree is planted in its middle by streets.gd)"""
    import random
    for far in (False, True):
        rnd = random.Random(11)
        reset()
        gran = mat("plazagranite", (0.62, 0.6, 0.57), 0.7)
        soil = mat("plazasoil", (0.16, 0.12, 0.08), 1.0)
        core, box = _hedge_mats()
        bed = _bed_mats()
        p = Part()
        L, D, H = 3.0, 1.6, 0.5
        block = p.box if far else (lambda m, c, s: _rbox(p, m, c, s, 0.014))
        for y in (-D / 2 + 0.15, D / 2 - 0.15):
            block(gran, (0, y, H / 2 - 0.045), (L - 0.04, 0.26, H - 0.09))
            for x in ((0,) if far else (-L / 4, L / 4)):
                block(gran, (x, y, H - 0.045), (L if far else L / 2 - 0.006, 0.32, 0.09))
        for x in (-L / 2 + 0.15, L / 2 - 0.15):
            block(gran, (x, 0, H / 2 - 0.045), (0.26, D - 0.6, H - 0.09))
            block(gran, (x, 0, H - 0.045), (0.32, D - 0.65, 0.09))
        p.box(soil, (0, 0, H - 0.08), (L - 0.6, D - 0.6, 0.04))
        for side in (-1, 1):
            old = set(p.bm.verts)
            if far:
                p.prism(core, [(-0.3, 0), (0.3, 0), (0.3, 0.3), (0.2, 0.42), (-0.2, 0.42), (-0.3, 0.3)], -0.38, 0.38)
            else:
                _hedge(p, core, box, rnd, -0.36, 0.36, 0.33, 0.42, 190)
            _turned(p, old, 0.0, (side * 0.78, 0, H - 0.07))
            if not far:
                for k in range(3):
                    _plant(p, bed, (side * 0.3, -0.3 + k * 0.3, H - 0.06), rnd, r=0.11, h=0.15, blooms=4, size=0.038, blades=6)
        p.save("plazaplanter" + ("_lod" if far else ""), recalc=False, smooth={"plazashrub"})


def wirebin():
    """a corner litter basket: a green wire-mesh drum on its foot, flared at the rim, a bag inside with its hem turned over, rubbish in it"""
    import random
    rng = random.Random(4)
    for far in (False, True):
        reset()
        wire = mat("binwire", (0.025, 0.12, 0.05), 0.5, 0.4)
        bag = mat("binbag", (0.02, 0.02, 0.022), 0.45)
        p = Part()
        R = 0.3
        if far:
            p.cyl(wire, (0, 0, 0.47), R * 0.9, 0.94, 8, r2=R * 1.08)
            p.save("wirebin_lod", recalc=False)
            continue
        prof = lambda z: R * (0.86 + 0.14 * min(1.0, z / 0.5)) + max(0.0, z - 0.8) * 0.28
        n = 20
        for i in range(n):                       # upright flat bars, a face out and one in
            a = i / n * math.tau
            for z0, z1 in ((0.05, 0.45), (0.45, 0.8), (0.8, 0.95)):
                r0, r1, w = prof(z0), prof(z1), 0.011
                c, s = math.cos(a), math.sin(a)
                q = [(c * r0 + s * w, s * r0 - c * w, z0), (c * r0 - s * w, s * r0 + c * w, z0), (c * r1 - s * w, s * r1 + c * w, z1), (c * r1 + s * w, s * r1 - c * w, z1)]
                _quad(p, wire, q)
        for z, t in ((0.05, 0.014), (0.2, 0.007), (0.35, 0.007), (0.5, 0.012), (0.65, 0.007), (0.8, 0.007), (0.95, 0.016)):
            r = prof(z)
            lathe(p, wire, [(r - 0.004, z - t), (r + 0.007, z - t), (r + 0.007, z + t), (r - 0.004, z + t)], 20)
        lathe(p, bag, [(0.0, 0.07), (0.22, 0.07), (0.255, 0.3), (0.265, 0.6), (0.285, 0.9), (0.325, 0.965), (0.332, 0.93), (0.328, 0.88)], 20)
        lathe(p, bag, [(0.318, 0.96), (0.26, 0.86), (0.2, 0.74), (0.0, 0.72)], 20)
        for i, col in enumerate(((0.8, 0.8, 0.77), (0.5, 0.05, 0.04), (0.42, 0.28, 0.15), (0.75, 0.74, 0.7), (0.05, 0.2, 0.4))):
            a = i * 1.9
            _rbox(p, mat("litter%d" % i, col, 0.7), (math.cos(a) * 0.12, math.sin(a) * 0.12, 0.77 + 0.02 * (i % 3)), (0.1, 0.09, 0.09), 0.015, rz=a, rx=rng.uniform(-0.8, 0.8))
        p.save("wirebin", recalc=False, smooth=("binbag",))


def can():
    """a galvanized trash can for a building's front: a ribbed tapering drum, a domed lid with its loop, two handles"""
    for far in (False, True):
        reset()
        zinc = mat("galv", (0.42, 0.44, 0.45), 0.42, 0.75)
        p = Part()
        if far:
            p.cyl(zinc, (0, 0, 0.37), 0.24, 0.74, 8, r2=0.275)
            p.cyl(zinc, (0, 0, 0.78), 0.295, 0.08, 8, r2=0.12)
            p.save("can_lod", recalc=False)
            continue
        prof = [(0.0, 0.02), (0.225, 0.02), (0.235, 0.0), (0.24, 0.03)]
        for z in (0.14, 0.3, 0.46, 0.62):                     # pressed ribs
            r = 0.24 + 0.032 * z / 0.72
            prof += [(r, z - 0.022), (r + 0.011, z - 0.008), (r + 0.011, z + 0.008), (r, z + 0.022)]
        lathe(p, zinc, prof + [(0.272, 0.72)], 24)
        lathe(p, zinc, [(0.283, 0.7), (0.29, 0.705), (0.29, 0.745), (0.27, 0.755), (0.2, 0.79), (0.1, 0.812), (0.0, 0.818)], 24)
        _tube(p, zinc, [(-0.07, 0, 0.805), (-0.06, 0, 0.85), (0.0, 0, 0.868), (0.06, 0, 0.85), (0.07, 0, 0.805)], 0.01, 0.01, 6)
        for s in (-1, 1):
            _tube(p, zinc, [(s * 0.262, -0.07, 0.56), (s * 0.31, -0.06, 0.535), (s * 0.31, 0.06, 0.535), (s * 0.262, 0.07, 0.56)], 0.008, 0.008, 5)
        p.save("can", recalc=False, smooth=("galv",))


def meter():
    """a parking pay station by the kerb: a slim case with a sloped head, a screen, keys, slots, a green P on both sides"""
    reset()
    p = Part()
    body = mat("meterbody", (0.09, 0.1, 0.1), 0.4, 0.5)
    face = mat("meterface", (0.45, 0.46, 0.46), 0.4, 0.6)
    screen = mat("screen", (0.1, 0.12, 0.1), 0.1)
    green = mat("metergreen", (0.02, 0.26, 0.1), 0.4)
    white = mat("signwhite", (0.85, 0.85, 0.83), 0.4)
    dark = mat("signblack", (0.012, 0.012, 0.012), 0.45)
    p.prism(body, [(-0.12, 0.05), (0.12, 0.05), (0.12, 1.0), (0.07, 1.52), (0.0, 1.56), (-0.12, 1.56)], -0.15, 0.15)
    _rbox(p, body, (0, 0, 0.03), (0.38, 0.32, 0.06), 0.012)
    for y0, z0, y1, z1, w, m, up in ((0.119, 1.02, 0.074, 1.49, 0.125, face, 0.002), (0.101, 1.22, 0.081, 1.42, 0.09, screen, 0.004)):
        _quad(p, m, [(w, y0 + up, z0), (-w, y0 + up, z0), (-w, y1 + up, z1), (w, y1 + up, z1)])
    for i in range(3):
        _rbox(p, dark if i else green, (0.06 - i * 0.06, 0.118, 1.13), (0.036, 0.02, 0.032), 0.005)
    p.box(dark, (0.06, 0.119, 1.06), (0.07, 0.014, 0.012))
    p.box(dark, (0, 0.121, 0.8), (0.16, 0.008, 0.1))
    for s in (-1, 1):
        x = s * 0.151
        a = 0.1 * s
        _quad(p, green, [(x, -a, 1.24), (x, a * 0.62, 1.24), (x, a * 0.62, 1.42), (x, -a, 1.42)])
        _word(p, white, "P", (x + s * 0.001, -0.019 * s, 1.33), 0.07, 0.12, 0.022, (0, s, 0))
    # its small solar panel
    _limb(p, body, (0, -0.06, 1.55), (0, -0.06, 1.72), 0.014, 0.014, 6)
    _rbox(p, dark, (0, -0.05, 1.74), (0.26, 0.17, 0.02), 0.005, rx=0.35)
    p.save("meter", recalc=False)


def newsboxes():
    """a row of three newspaper and free-paper boxes on the footway (x along the kerb, windows facing +y): a sloped hood, a framed window with the
    paper in it, a pull and a coin slot, each on a pedestal"""
    for far in (False, True):
        reset()
        leg = mat("boxleg", (0.03, 0.03, 0.03), 0.5, 0.5)
        glass = mat("boxglass", (0.02, 0.03, 0.04), 0.08, 0.2)
        paper = mat("newsprint", (0.6, 0.6, 0.57), 0.8)
        dark = mat("signblack", (0.012, 0.012, 0.012), 0.45)
        white = mat("signwhite", (0.85, 0.85, 0.83), 0.4)
        p = Part()
        for i, col in enumerate(((0.45, 0.03, 0.02), (0.03, 0.12, 0.4), (0.7, 0.42, 0.02))):
            x = -0.55 + i * 0.55
            body = mat("newsbox%d" % i, col, 0.42, 0.1)
            h = (1.24, 1.12, 1.2)[i]
            prof = [(-0.21, 0.38), (0.21, 0.38), (0.21, h - 0.12), (0.12, h), (-0.21, h)]
            p.prism(body, prof, x - 0.24, x + 0.24)
            if far:
                p.box(leg, (x, 0, 0.19), (0.16, 0.16, 0.38))
                _quad(p, paper, [(x + 0.15, 0.212, 0.62), (x - 0.15, 0.212, 0.62), (x - 0.15, 0.212, 0.92), (x + 0.15, 0.212, 0.92)])
                continue
            p.box(leg, (x, 0, 0.015), (0.36, 0.34, 0.03))
            p.cyl(leg, (x, 0, 0.2), 0.045, 0.36, 10)
            z0, z1 = 0.58, h - 0.2
            def face(m, xa, xb, za, zb, up):
                _quad(p, m, [(x + xb, 0.21 + up, za), (x + xa, 0.21 + up, za), (x + xa, 0.21 + up, zb), (x + xb, 0.21 + up, zb)])
            face(glass, -0.19, 0.19, z0 - 0.02, z1 + 0.02, 0.0012)
            face(paper, -0.155, 0.155, z0, z1 - 0.02, 0.0022)
            face(dark, -0.13, 0.13, z1 - 0.085, z1 - 0.045, 0.003)                      # the paper's name, its picture and columns
            face(mat("newsphoto%d" % i, ((0.2, 0.25, 0.3), (0.35, 0.2, 0.1), (0.1, 0.25, 0.15))[i], 0.8), -0.13, 0.03, z1 - 0.25, z1 - 0.105, 0.003)
            for k in range(6):
                face(dark, 0.045, 0.13, z1 - 0.12 - k * 0.024, z1 - 0.113 - k * 0.024, 0.003)
            for xa, xb, za, zb in ((-0.2, -0.18, z0 - 0.03, z1 + 0.03), (0.18, 0.2, z0 - 0.03, z1 + 0.03), (-0.2, 0.2, z0 - 0.04, z0 - 0.02), (-0.2, 0.2, z1 + 0.02, z1 + 0.04)):
                p.box(body, (x + (xa + xb) / 2, 0.214, (za + zb) / 2), (xb - xa, 0.018, zb - za))
            p.box(leg, (x, 0.232, z1 + 0.03), (0.16, 0.03, 0.018))
            _rbox(p, leg, (x + 0.12, 0.1, h + 0.045), (0.12, 0.14, 0.12), 0.012)
            p.box(white, (x + 0.12, 0.172, h + 0.06), (0.05, 0.004, 0.03))
            _word(p, white, ("NEWS", "TOWN", "WEEK")[i], (x, 0.2125, 0.47), 0.05, 0.08, 0.015, (-1, 0, 0))
        p.save("newsboxes" + ("_lod" if far else ""), recalc=False)


# ------------------------------------------------------------------ parks, squares and the shore


def _frond(p, m, base, a, h, reach, w, n=3):
    """one arching blade of grass from base, leaning out along a: n bends, a point at the end"""
    from mathutils import Vector
    d, s = Vector((math.cos(a), math.sin(a), 0)), Vector((-math.sin(a), math.cos(a), 0))
    k = p.mi(m)
    last = None
    for i in range(n + 1):
        t = i / n
        c = Vector(base) + d * reach * t * t + Vector((0, 0, h * (t - 0.28 * t ** 3) / 0.72))
        if i == n:
            p.bm.faces.new((last[0], last[1], p.bm.verts.new(c))).material_index = k
            break
        ww = w * (1 - 0.35 * t)
        now = (p.bm.verts.new(c - s * ww), p.bm.verts.new(c + s * ww))
        if last:
            p.bm.faces.new((last[0], last[1], now[1], now[0])).material_index = k
        last = now


def park_border():
    """1.04 m of a park's planting, 1.7 m deep: bedding flowers in front (-y), a clipped box hedge behind them, and a drift of
    tall grass and spires of lavender at the back"""
    import random
    rng = random.Random(733)
    reset()
    p = Part()
    core, box = _hedge_mats()
    bed = _bed_mats()
    _hedge(p, core, box, rng, -0.53, 0.53, 0.2, 0.5, 170, 0.06)
    for row, (y, h) in enumerate(((-0.32, 0.2), (-0.5, 0.16), (-0.68, 0.12))):
        for i in range(5):
            _plant(p, bed, (-0.42 + i * 0.21 + 0.1 * (row % 2) + rng.uniform(-0.03, 0.03), y + rng.uniform(-0.03, 0.03), 0), rng, r=0.11, h=h * rng.uniform(0.9, 1.12), blooms=4, size=0.044, blades=5)
    for i in range(3):
        x, y = -0.36 + i * 0.36 + rng.uniform(-0.05, 0.05), 0.5 + 0.13 * (i % 2)
        for j in range(9):
            _frond(p, bed[2 + j % 2], (x, y, 0), j * 2.4 + rng.uniform(-0.4, 0.4), rng.uniform(0.5, 0.86), rng.uniform(0.12, 0.4), 0.011)
        for j in range(4):                       # spires over the leaves
            a = j * 1.7 + i
            qx, qy, top = x + 0.13 * math.cos(a), y + 0.1 * math.sin(a), rng.uniform(0.72, 0.96)
            for z in range(4):
                r = 0.026 * (1 - z * 0.17)
                c = (qx, qy, top - 0.2 + z * 0.055)
                q = [(c[0] + r * math.cos(b), c[1] + r * math.sin(b), c[2]) for b in (0.3, 2.4, 4.5)]
                _quad(p, bed[0], [q[0], q[1], (c[0], c[1], c[2] + 0.065)])
                _quad(p, bed[0], [q[1], q[2], (c[0], c[1], c[2] + 0.065)])
                _quad(p, bed[0], [q[2], q[0], (c[0], c[1], c[2] + 0.065)])
    p.save("park_border", recalc=False, smooth=("plazashrub",))
    reset()
    p = Part()
    core, box = _hedge_mats()
    bed = _bed_mats()
    p.prism(box[1], [(-0.21, 0.0), (0.21, 0.0), (0.2, 0.38), (0.11, 0.51), (-0.11, 0.51), (-0.2, 0.38)], -0.53, 0.53)
    _drape(p, bed[2], -0.53, 0.53, -0.78, -0.2, 0.15, rng, 2)
    _drape(p, bed[3], -0.53, 0.53, 0.3, 0.78, 0.66, rng, 3)
    for i, (x, y) in enumerate(((-0.38, -0.34), (-0.05, -0.42), (0.3, -0.33), (-0.22, -0.6), (0.14, -0.62), (0.42, -0.56))):
        _quad(p, bed[0], [(x - 0.1, y - 0.07, 0.12), (x + 0.09, y - 0.09, 0.11), (x + 0.1, y + 0.08, 0.17), (x - 0.09, y + 0.09, 0.18)])
    p.save("park_border_lod", recalc=False)


def _ring_of(p, m, prof, n, flute=0.0, rot=0.0):
    """a turned piece with every other corner drawn in by `flute` of its radius: a fluted shaft"""
    k = p.mi(m)
    rows = [[p.bm.verts.new((r * (1 - (flute if i % 2 else 0)) * math.cos(rot + i * math.tau / n), r * (1 - (flute if i % 2 else 0)) * math.sin(rot + i * math.tau / n), z)) for i in range(n)] for r, z in prof]
    for a, b in zip(rows, rows[1:]):
        for i in range(n):
            p.bm.faces.new((a[i], a[(i + 1) % n], b[(i + 1) % n], b[i])).material_index = k


def park_lantern():
    """a cast-iron park lamp 3.7 m high: an eight-sided foot with a moulded base, a fluted shaft, a ladder bar, and a tapering
    lantern of six panes between bars under a vented cap"""
    reset()
    iron = mat("garden_iron", (0.02, 0.028, 0.026), 0.42, 0.55)
    glass = mat("garden_glass", (0.95, 0.75, 0.46))
    stone = mat("lampfoot", (0.33, 0.32, 0.3), 0.85)
    p = Part()
    p.cyl(stone, (0, 0, 0.03), 0.27, 0.06, 8)
    lathe(p, iron, [(0.2, 0.06), (0.21, 0.12), (0.17, 0.17), (0.155, 0.5), (0.175, 0.54), (0.17, 0.6), (0.1, 0.7), (0.085, 0.78), (0.1, 0.81), (0.085, 0.84)], 8)
    _ring_of(p, iron, [(0.068, 0.84), (0.046, 2.62)], 16, 0.16)
    lathe(p, iron, [(0.05, 2.62), (0.075, 2.66), (0.05, 2.71), (0.04, 2.84), (0.08, 2.9), (0.16, 2.94), (0.16, 2.97), (0.0, 2.97)], 10)
    p.cyl(iron, (0, 0, 2.6), 0.013, 0.62, 6, axis="X")
    for x in (-0.31, 0.31):
        lathe_at = bmesh.ops.create_icosphere(p.bm, subdivisions=1, radius=0.024)["verts"]
        bmesh.ops.translate(p.bm, vec=(x, 0, 2.6), verts=lathe_at)
        for f in {f for v in lathe_at for f in v.link_faces}:
            f.material_index = p.mi(iron)
    p.cyl(glass, (0, 0, 3.2), 0.125, 0.44, 6, r2=0.2)
    for i in range(6):
        a = i * math.tau / 6
        _limb(p, iron, (0.128 * math.cos(a), 0.128 * math.sin(a), 2.96), (0.206 * math.cos(a), 0.206 * math.sin(a), 3.43), 0.011, 0.011, 4)
    lathe(p, iron, [(0.0, 3.42), (0.26, 3.42), (0.265, 3.45), (0.2, 3.52), (0.115, 3.6), (0.1, 3.66), (0.13, 3.68), (0.05, 3.75), (0.02, 3.78), (0.035, 3.82), (0.0, 3.87)], 6)
    p.save("park_lantern")
    reset()
    iron = mat("garden_iron", (0.02, 0.028, 0.026), 0.42, 0.55)
    glass = mat("garden_glass", (0.95, 0.75, 0.46))
    p = Part()
    p.cyl(iron, (0, 0, 0.36), 0.2, 0.72, 5, r2=0.12)
    p.cyl(iron, (0, 0, 1.84), 0.068, 2.24, 4, r2=0.05)
    p.cyl(glass, (0, 0, 3.2), 0.13, 0.46, 6, r2=0.21)
    p.cyl(iron, (0, 0, 3.6), 0.27, 0.34, 6, r2=0.03)
    p.save("park_lantern_lod")


def fountain():
    """A turned stone fountain: a paved granite ring, a round step, a basin with a moulded coping, and two bowls one over the other
    on a baluster stem. 'water' takes the city's fountain water in Godot; the spill and jet are white, thin water."""
    from mathutils import Vector
    R = 4.0
    for lod in (False, True):
        reset()
        n = 20 if lod else 48
        stone = mat("fountainstone", (0.27, 0.245, 0.205), 0.85)
        dark = mat("fountainbase", (0.25, 0.235, 0.21), 0.85)
        pave = mat("fountainpave", (0.2, 0.2, 0.19), 0.8)
        water = mat("water", (0.2, 0.35, 0.4), 0.05)
        spill = mat("spill", (0.8, 0.85, 0.88), 0.35)
        floor = mat("basinfloor", (0.16, 0.26, 0.27), 0.6)
        p = Part()
        lathe(p, pave, [(R + 2.2, 0.01), (R + 0.7, 0.01)], n)
        lathe(p, dark, [(R + 0.78, 0.0), (R + 0.78, 0.13), (R + 0.74, 0.16), (R + 0.25, 0.16)], n)
        rim = [(R + 0.27, 0.16), (R + 0.27, 0.24), (R + 0.2, 0.3), (R + 0.2, 0.44), (R + 0.33, 0.5), (R + 0.37, 0.56), (R + 0.33, 0.62), (R + 0.24, 0.65), (R - 0.05, 0.645), (R - 0.12, 0.6), (R - 0.12, 0.2)]
        lathe(p, stone, rim if not lod else [rim[0], rim[3], rim[5], rim[7], rim[8], rim[10]], n)
        lathe(p, floor, [(R - 0.12, 0.2), (0.0, 0.2)], n)
        lathe(p, water, [(R - 0.12, 0.46), (0.0, 0.46)], n)
        if not lod:                               # panels round the basin's wall, sixteen of them between pilasters
            for i in range(16):
                a = i * math.tau / 16
                p.box(stone, ((R + 0.2) * math.cos(a), (R + 0.2) * math.sin(a), 0.37), (0.06, 0.34, 0.2), a)
        m = 12 if lod else 32
        # the stem and its two bowls
        lathe(p, dark, [(1.0, 0.2), (1.0, 0.56), (0.92, 0.62), (0.62, 0.66)], m if lod else 24)
        stem = [(0.56, 0.62), (0.56, 0.74), (0.36, 0.84), (0.26, 0.98), (0.3, 1.18), (0.42, 1.36), (0.4, 1.5), (0.24, 1.62), (0.3, 1.7)]
        lathe(p, stone, stem if not lod else stem[::2], 8 if lod else 20)
        bowl = [(0.3, 1.7), (0.72, 1.74), (1.2, 1.86), (1.5, 2.02), (1.6, 2.14), (1.69, 2.18), (1.7, 2.24), (1.62, 2.27), (1.52, 2.22), (1.4, 2.12)]
        lathe(p, stone, bowl if not lod else [bowl[0], bowl[2], bowl[6], bowl[9]], m)
        lathe(p, water, [(1.5, 2.2), (0.0, 2.2)], m)
        top = [(0.26, 2.16), (0.2, 2.36), (0.14, 2.56), (0.2, 2.72), (0.34, 2.8), (0.62, 2.9), (0.74, 3.0), (0.79, 3.06), (0.74, 3.1), (0.66, 3.04)]
        lathe(p, stone, top if not lod else [top[0], top[2], top[7], top[9]], 8 if lod else 24)
        lathe(p, water, [(0.7, 3.06), (0.0, 3.06)], 8 if lod else 24)
        if not lod:
            lathe(p, stone, [(0.13, 3.05), (0.09, 3.2), (0.15, 3.28), (0.1, 3.36), (0.03, 3.4)], 12)
        # one jet, and what falls from lip to lip
        lathe(p, spill, [(0.03, 3.38), (0.045, 3.95), (0.0, 4.15)], 6)
        lathe(p, spill, [(0.05, 4.05), (0.26, 4.02), (0.45, 3.7), (0.56, 3.07)], 8 if lod else 18)
        lathe(p, spill, [(0.78, 3.07), (0.86, 2.75), (0.95, 2.21)], 10 if lod else 24)
        lathe(p, spill, [(1.7, 2.22), (1.78, 1.6), (1.88, 0.98), (1.98, 0.47)], m)
        p.save("fountain_lod" if lod else "fountain", smooth=() if lod else ("fountainstone", "fountainbase"))


def rail():
    """3.2 m of the shore's railing, a post at each end (this one's at x = -1.6): a turned cast post, a broad handrail, two flat rails and
    upright bars, each third one with a collar"""
    reset()
    iron = mat("railiron", (0.022, 0.034, 0.032), 0.4, 0.55)
    p = Part()
    p.box(iron, (-1.6, 0, 0.012), (0.2, 0.2, 0.024))
    lathe_from = set(p.bm.verts)
    lathe(p, iron, [(0.075, 0.02), (0.08, 0.1), (0.055, 0.14), (0.042, 0.2), (0.042, 0.9), (0.06, 0.94), (0.045, 0.98), (0.055, 1.1), (0.075, 1.15), (0.055, 1.2), (0.0, 1.225)], 8)
    _turned(p, lathe_from, 0, (-1.6, 0, 0))
    p.prism(iron, [(-0.038, 1.045), (0.038, 1.045), (0.045, 1.065), (0.026, 1.088), (-0.026, 1.088), (-0.045, 1.065)], -1.55, 1.55)
    for z in (0.16, 0.9):
        p.box(iron, (0, 0, z), (3.1, 0.034, 0.02))
    for i in range(21):
        x = -1.45 + i * 0.145
        p.box(iron, (x, 0, 0.6 if i % 3 == 1 else 0.53), (0.014, 0.014, 0.9 if i % 3 == 1 else 0.74))
        if i % 3 == 1:
            p.box(iron, (x, 0, 0.53), (0.04, 0.04, 0.045))
    p.save("rail")
    reset()
    iron = mat("railiron", (0.022, 0.034, 0.032), 0.4, 0.55)
    p = Part()
    p.box(iron, (-1.6, 0, 0.6), (0.095, 0.095, 1.2))
    p.box(iron, (0, 0, 1.066), (3.1, 0.08, 0.045))
    for z in (0.16, 0.9):
        p.box(iron, (0, 0, z), (3.1, 0.03, 0.03))
    p.save("rail_lod")


def park_fir_lod():
    """the fir from 190 m on: its trunk and nine tiers of boughs, each a ragged skirt"""
    import random
    rng = random.Random(5)
    reset()
    p = Part()
    needles = [mat("fir_shade", (.018, .052, .039)), mat("fir_tip", (.044, .105, .074))]
    p.cyl(mat("fir_bark", (.105, .063, .038)), (0, 0, .8), .19, 1.6, 4)
    for tier in range(9):
        z = 1.35 + tier * 1.0
        r = 2.55 * (1 - tier / 9.7) ** .84
        n = 7 if tier < 6 else 5
        top = p.bm.verts.new((0, 0, z + 1.5 if tier < 8 else 10.75))
        a0 = tier * 2.4
        rim = [p.bm.verts.new(((r * (1.08 if i % 2 else .66)) * math.cos(a0 + i * math.pi / n), (r * (1.08 if i % 2 else .66)) * math.sin(a0 + i * math.pi / n), z - (.42 if i % 2 else 0) + rng.uniform(-.12, .12))) for i in range(2 * n)]
        for i in range(2 * n):
            p.bm.faces.new((rim[i], rim[(i + 1) % (2 * n)], top)).material_index = p.mi(needles[(i // 2 + tier) % 2])
    p.save("park_fir_lod", recalc=False)


def lawnedge():
    """1.3 m of a lawn's ragged edge along x: short blades leaning out over it"""
    import random
    rng = random.Random(41)
    reset()
    blade = mat("weedblade", (0.3, 0.42, 0.14), 0.85)
    p = Part()
    k = p.mi(blade)
    for i in range(74):
        x, y = rng.uniform(-0.68, 0.68), rng.gauss(0, 0.075)
        a, h, w = rng.uniform(0, math.tau), rng.uniform(0.035, 0.085), rng.uniform(0.006, 0.011)
        lx, ly = math.cos(a) * h * 0.6, math.sin(a) * h * 0.6
        px, py = -math.sin(a) * w, math.cos(a) * w
        p.bm.faces.new([p.bm.verts.new(q) for q in ((x - px, y - py, -0.01), (x + px, y + py, -0.01), (x + lx, y + ly, h))]).material_index = k
    p.save("lawnedge", recalc=False)


def headstones():
    """a churchyard's stones: a round-headed slab, a shouldered one leaning, a cross on steps, and a low table tomb"""
    import random
    from mathutils import Matrix
    rng = random.Random(8)

    def slab(p, m, prof, th, tilt=0.0, turn=0.0):
        old = set(p.bm.verts)
        p.prism(m, prof, -th / 2, th / 2)
        bmesh.ops.transform(p.bm, matrix=Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(tilt, 4, "Y"), verts=[v for v in p.bm.verts if v not in old])

    arch = lambda w, h, n=7: [(-w / 2, 0), (w / 2, 0)] + [(w / 2 * math.cos(i * math.pi / n), h - w / 2 + w / 2 * math.sin(i * math.pi / n)) for i in range(n + 1)]
    tones = {"a": (0.2, 0.19, 0.17), "b": (0.115, 0.112, 0.11), "c": (0.25, 0.235, 0.205), "d": (0.17, 0.163, 0.145)}
    for v in "abcd":
        reset()
        st = mat("headstone", tones[v], 0.92)
        moss = mat("headmoss", (0.13, 0.16, 0.07), 0.95)
        cut = mat("headcut", tuple(c * 0.55 for c in tones[v]), 0.95)
        p = Part()
        if v == "a":
            slab(p, st, arch(0.62, 1.0), 0.11, 0.05)
            slab(p, cut, [(y * 0.72, 0.42 + z * 0.42) for y, z in arch(0.62, 1.0)], 0.118, 0.05)
            _rbox(p, moss, (0, 0, 0.03), (0.3, 0.74, 0.1), 0.03)
        elif v == "b":
            slab(p, st, [(-0.29, 0), (0.29, 0), (0.29, 0.72), (0.2, 0.78), (0.17, 0.92), (0.0, 0.99), (-0.17, 0.92), (-0.2, 0.78), (-0.29, 0.72)], 0.09, -0.12, 0.06)
            for i in range(4):
                p.box(cut, (0.052 - 0.085 * 0.12 - (0.35 + i * 0.09) * 0.12 + 0.012, 0, 0.35 + i * 0.09), (0.008, 0.36 - 0.05 * (i % 2), 0.018))
            _rbox(p, moss, (0, 0, 0.02), (0.26, 0.66, 0.08), 0.03)
        elif v == "c":
            for i, (w, z) in enumerate(((0.72, 0.08), (0.52, 0.23), (0.36, 0.38))):
                _rbox(p, st, (0, 0, z), (w, w, 0.16), 0.015)
            _rbox(p, st, (0, 0, 1.03), (0.13, 0.17, 1.2), 0.02)
            _rbox(p, st, (0, 0, 1.26), (0.12, 0.62, 0.16), 0.02)
        else:
            _rbox(p, st, (0, 0, 0.3), (0.82, 1.7, 0.5), 0.02)
            _rbox(p, st, (0, 0, 0.6), (0.98, 1.88, 0.1), 0.03)
            _rbox(p, moss, (0, 0, 0.03), (1.0, 1.9, 0.08), 0.03)
        p.save("headstone_" + v)


def _pipe(p, m, pts, r, seg=6):
    _tube(p, m, pts, r, r, seg)


def swings():
    """a swing set 5.2 m long: two pairs of splayed steel legs, a top bar, four seats on chains, two of them swung a little"""
    for far in (False, True):
        reset()
        green = mat("playgreen", (0.03, 0.16, 0.12), 0.4, 0.3)
        chain = mat("chainsteel", (0.3, 0.3, 0.31), 0.45, 0.7)
        seat = mat("rubber", (0.02, 0.02, 0.022), 0.8)
        p = Part()
        s = 4 if far else 8
        for x in (-2.6, 0, 2.6):
            for y in (-1, 1):
                _limb(p, green, (x, y * 1.05, 0), (x, 0, 2.45), 0.045, 0.045, s)
            if not far and x:
                _limb(p, green, (x, -0.64, 0.95), (x, 0.64, 0.95), 0.03, 0.03, 6)
        p.cyl(green, (0, 0, 2.47), 0.05, 5.4, s, axis="X")
        for i, x in enumerate((-1.95, -0.7, 0.65, 1.9)):
            off = (0.0, 0.34, -0.2, 0.05)[i]
            z = 2.44 - math.sqrt(1.95 ** 2 - off ** 2)
            if not far:
                for dx in (-0.22, 0.22):
                    _limb(p, chain, (x + dx, 0, 2.42), (x + dx, off, z), 0.008, 0.008, 3)
            _rbox(p, seat, (x, off, z), (0.46, 0.17, 0.035), 0.01) if not far else p.box(seat, (x, off, z), (0.46, 0.17, 0.035))
        p.save("swings_lod" if far else "swings")


def climber():
    """a playground's tower: two decks on posts under pitched roofs, joined by a rope bridge, a slide, a climbing net and a ladder"""
    for far in (False, True):
        reset()
        post = mat("playpost", (0.24, 0.14, 0.07), 0.8)
        deck = mat("playdeck", (0.33, 0.23, 0.14), 0.85)
        roof = mat("playroof", (0.42, 0.06, 0.035), 0.55)
        blue = mat("playblue", (0.03, 0.12, 0.3), 0.5)
        steel = mat("slidesteel", (0.48, 0.49, 0.5), 0.28, 0.8)
        rope = mat("rope", (0.42, 0.35, 0.22), 0.9)
        p = Part()
        for cx, h in ((-1.9, 1.5), (1.7, 1.1)):
            for x in (-0.65, 0.65):
                for y in (-0.65, 0.65):
                    p.box(post, (cx + x, y, (h + 1.95) / 2), (0.11, 0.11, h + 1.95))
            p.box(deck, (cx, 0, h - 0.04), (1.42, 1.42, 0.08))
            top = h + 1.95
            for a, b in (((-1, -1), (1, -1)), ((1, 1), (-1, 1))):
                _quad(p, roof, [(cx + a[0] * 0.88, a[1] * 0.88, top - 0.08), (cx + b[0] * 0.88, b[1] * 0.88, top - 0.08), (cx + b[0] * 0.88, 0, top + 0.62), (cx + a[0] * 0.88, 0, top + 0.62)])
            for sx in (-0.86, 0.86):
                _quad(p, blue, [(cx + sx, -0.84, top - 0.06), (cx + sx, 0.84, top - 0.06), (cx + sx, 0, top + 0.58)])
            for y in (-0.65,) if cx < 0 else (-0.65, 0.65):                 # panels and bars between the posts
                p.box(blue, (cx, y, h + 0.42), (1.2, 0.03, 0.5 if y < 0 else 0.06))
                if not far:
                    p.box(post, (cx, y, h + 0.78), (1.2, 0.06, 0.06))
        # the bridge: boards that hang a little between the decks
        n = 4 if far else 9
        for i in range(n):
            t = (i + 0.5) / n
            z = 1.46 + (1.06 - 1.46) * t - 0.22 * math.sin(math.pi * t)
            p.box(deck, (-1.2 + 2.25 * t, 0, z), (2.25 / n - 0.03, 0.95, 0.04))
        if not far:
            for y in (-0.5, 0.5):
                for dz in (0.45, 0.85):
                    pts = [(-1.22 + 2.3 * i / 6, y, 1.46 + dz - 0.4 * i / 6 - 0.2 * math.sin(math.pi * i / 6)) for i in range(7)]
                    _pipe(p, rope, pts, 0.014, 4)
        # the slide off the lower deck, toward +x, with raised lips
        prof = [(2.38, 1.12), (2.62, 1.1), (3.7, 0.42), (4.15, 0.26), (4.6, 0.24)] if not far else [(2.38, 1.12), (3.9, 0.3), (4.6, 0.24)]
        for (x0, z0), (x1, z1) in zip(prof, prof[1:]):
            _quad(p, steel, [(x0, -0.24, z0), (x1, -0.24, z1), (x1, 0.24, z1), (x0, 0.24, z0)])
            for y in (-0.25, 0.25):
                _quad(p, blue, [(x0, y, z0 - 0.05), (x1, y, z1 - 0.05), (x1, y, z1 + 0.14), (x0, y, z0 + 0.14)])
        p.box(post, (4.2, 0, 0.11), (0.08, 0.4, 0.22))
        # a net up to the high deck on its far side, and a ladder in front
        if not far:
            for i in range(6):
                y = -0.6 + i * 0.24
                _limb(p, rope, (-3.65, y, 0.0), (-2.58, y, 1.5), 0.012, 0.012, 4)
            for i in range(1, 6):
                t = i / 6
                _limb(p, rope, (-3.65 + 1.07 * t, -0.62, 1.5 * t), (-3.65 + 1.07 * t, 0.62, 1.5 * t), 0.012, 0.012, 4)
            for x in (-2.15, -1.65):
                _limb(p, steel, (x, 0.95, 0), (x, 0.68, 1.95), 0.02, 0.02, 6)
            for i in range(5):
                p.cyl(steel, (-1.9, 0.92 - 0.04 * i, 0.28 + i * 0.27), 0.015, 0.5, 6, axis="X")
        p.save("climber_lod" if far else "climber", recalc=not far)


def springer():
    """a rocking horse on a spring"""
    reset()
    spring = mat("chainsteel", (0.3, 0.3, 0.31), 0.45, 0.7)
    body = mat("playyellow", (0.62, 0.35, 0.03), 0.5)
    dark = mat("rubber", (0.02, 0.02, 0.022), 0.8)
    p = Part()
    p.cyl(dark, (0, 0, 0.02), 0.24, 0.04, 10)
    _pipe(p, spring, [(0.11 * math.cos(i * 1.05), 0.11 * math.sin(i * 1.05), 0.04 + i * 0.0165) for i in range(25)], 0.016, 4)
    p.prism(body, [(-0.45, 0.62), (-0.36, 0.45), (0.3, 0.45), (0.46, 0.7), (0.62, 0.92), (0.5, 1.02), (0.34, 0.98), (0.22, 0.74), (-0.3, 0.7), (-0.42, 0.76)], -0.05, 0.05)
    _rbox(p, dark, (0, -0.05, 0.74), (0.26, 0.3, 0.05), 0.02)
    p.cyl(dark, (0, 0.33, 0.84), 0.016, 0.42, 6, axis="X")
    p.cyl(dark, (0, 0.12, 0.5), 0.016, 0.44, 6, axis="X")
    p.save("springer")


def boulders():
    """two weathered rocks about a metre across, faceted, darker and weedy where the tide wets them"""
    import random
    from mathutils import Vector, noise
    for v, (seed, sx, sy, sz) in zip("ac", ((3, 0.78, 0.58, 0.5), (29, 0.95, 0.5, 0.36))):
        for far in (False, True):
            rng = random.Random(seed)
            reset()
            m = mat("boulder", (0.115, 0.108, 0.098), 0.95)
            p = Part()
            bmesh.ops.create_icosphere(p.bm, subdivisions=1 if far else 3, radius=1.0)
            cuts = [(Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-0.5, 1))).normalized(), rng.uniform(0.66, 0.9)) for _ in range(10)]
            for q in p.bm.verts:
                d = q.co.normalized()
                r = 1.0
                for n, h in cuts:                    # flat faces where it split
                    c = d.dot(n)
                    if c > 0.05:
                        r = min(r, h / c)
                r *= 1 + 0.07 * noise.noise(d * 2.1 + Vector((seed, 0, 0))) + (0 if far else 0.028 * noise.noise(d * 7.0))
                q.co = Vector((d.x * r * sx, d.y * r * sy, d.z * r * sz + sz * 0.45))
            for f in p.bm.faces:
                f.material_index = p.mi(m)
            p.save("boulder_%s%s" % (v, "_lod" if far else ""), recalc=False)


def reeds():
    """a stand of reeds and cattails a metre and a half high, and a tussock of dune grass"""
    import random
    for name, seed, n, h, reach, base, w in (("weedreed", 12, 24, 1.55, 0.36, 0.46, 0.019), ("weeddune", 21, 42, 0.6, 0.55, 0.2, 0.0085)):
        for far in (False, True):
            rng = random.Random(seed)
            reset()
            blade = mat("weedblade", (0.3, 0.42, 0.14), 0.85)
            head = mat("cattail", (0.13, 0.07, 0.03), 0.95)
            p = Part()
            for i in range(n if not far else n // 3):
                a, r = rng.uniform(0, math.tau), base * math.sqrt(rng.random())
                _frond(p, blade, (r * math.cos(a), r * math.sin(a), -0.05), a + rng.uniform(-0.8, 0.8), h * rng.uniform(0.6, 1.08), reach * rng.uniform(0.2, 1.0), w * (2.1 if far else 1.0), 1 if far else (2 if name == "weedreed" else 3))
            if name == "weedreed":
                for i in range(1 if far else 3):
                    a, r = i * 2.4 + 0.3, base * rng.uniform(0.2, 0.9)
                    x, y, t = r * math.cos(a), r * math.sin(a), h * rng.uniform(0.92, 1.2)
                    _limb(p, blade, (x, y, 0), (x * 1.08, y * 1.08, t), 0.006, 0.004, 3)
                    p.cyl(head, (x * 1.08, y * 1.08, t), 0.021, 0.18, 3 if far else 4)
            p.save(name + ("_lod" if far else ""), recalc=False)


def driftwood():
    """a bleached trunk washed up, its roots still on it"""
    import random
    rng = random.Random(6)
    reset()
    m = mat("driftwood", (0.23, 0.2, 0.165), 0.9)
    p = Part()
    _tube(p, m, [(-1.7, 0.1, 0.12), (-0.7, -0.05, 0.17), (0.4, 0.04, 0.19), (1.3, -0.08, 0.26)], 0.075, 0.17, 7)
    _limb(p, m, (-0.5, 0, 0.18), (-0.95, 0.5, 0.42), 0.05, 0.015, 5)
    for i in range(7):
        a = i * math.tau / 7 + rng.uniform(-0.2, 0.2)
        _limb(p, m, (1.28, -0.08, 0.26), (1.45 + rng.uniform(0, 0.25), -0.08 + math.cos(a) * 0.48, max(0.02, 0.3 + math.sin(a) * 0.45)), 0.07, 0.012, 5)
    p.save("driftwood")


def lifeguard():
    """a lifeguard's high chair, white, on runners, a ring buoy and a board on it"""
    for far in (False, True):
        reset()
        white = mat("chairwhite", (0.72, 0.72, 0.68), 0.6)
        red = mat("chairred", (0.55, 0.05, 0.03), 0.5)
        p = Part()
        for x in (-0.6, 0.6):
            _limb(p, white, (x, -1.0, 0.05), (x * 0.85, -0.42, 1.85), 0.06, 0.05, 4)
            _limb(p, white, (x, 0.95, 0.05), (x * 0.85, 0.36, 2.75), 0.06, 0.05, 4)
            if not far:
                p.box(white, (x, 0, 0.05), (0.09, 2.5, 0.1))
                p.box(white, (x * 0.9, -0.05, 1.0), (0.05, 1.3, 0.08))
        p.box(white, (0, -0.05, 1.86), (1.15, 0.85, 0.06))
        for i in range(1 if far else 4):
            p.box(white, (0, 0.42 + i * 0.012, 2.35 if far else 2.05 + i * 0.19), (1.1, 0.04, 0.7 if far else 0.14))
        if not far:
            for x in (-0.56, 0.56):
                p.box(white, (x, -0.02, 2.16), (0.09, 0.85, 0.04))
            for i in range(5):
                p.box(white, (0, -0.96 + i * 0.115, 0.32 + i * 0.33), (1.0, 0.09, 0.045))
            ring_xz = [(0.27 * math.cos(i * math.tau / 14), 0.66, 1.3 + 0.27 * math.sin(i * math.tau / 14)) for i in range(15)]
            _tube(p, red, ring_xz, 0.055, 0.055, 6)
        p.box(red, (0.72, 0.1, 1.25), (0.05, 0.36, 1.7), 0, 0.2)
        p.save("lifeguard_lod" if far else "lifeguard")


def groyne():
    """2.4 m of a timber groyne: squared posts either side of three planks, weed below"""
    import random
    rng = random.Random(14)
    reset()
    wood = mat("groynewood", (0.2, 0.17, 0.135), 0.9)
    weed = mat("groyneweed", (0.055, 0.075, 0.03), 0.95)
    p = Part()
    for i, x in enumerate((-0.8, 0.4)):
        t = 0.62 + rng.uniform(-0.08, 0.12)
        _rbox(p, wood, (x, 0.13 if i else -0.13, t / 2 - 0.1), (0.2, 0.2, t + 0.9), 0.025, rng.uniform(-0.05, 0.05), rng.uniform(-0.03, 0.03))
    for i in range(4):
        p.box(weed if i < 2 else wood, (rng.uniform(-0.03, 0.03), 0, -0.36 + i * 0.235), (2.4, 0.075, 0.215))
    p.save("groyne")


def quayladder():
    """a sea wall's iron ladder from the coping (z 0) down into the water, its rails bent over the edge; the water is at +y"""
    reset()
    iron = mat("ladderiron", (0.09, 0.055, 0.04), 0.7, 0.4)
    p = Part()
    for x in (-0.22, 0.22):
        _tube(p, iron, [(x, -0.42, 0.0), (x, -0.36, 0.5), (x, -0.1, 0.62), (x, 0.12, 0.42), (x, 0.14, -1.5)], 0.022, 0.022, 6)
    for i in range(6):
        p.cyl(iron, (0, 0.14, 0.05 - i * 0.25), 0.014, 0.44, 5, axis="X")
    p.save("quayladder")


def lifebuoy():
    """a ring buoy in its open case on a post, by the water"""
    reset()
    post = mat("buoypost", (0.05, 0.055, 0.06), 0.5, 0.4)
    case = mat("buoycase", (0.5, 0.045, 0.02), 0.5)
    ring = mat("buoyring", (0.75, 0.73, 0.68), 0.6)
    p = Part()
    p.box(post, (0, 0, 0.75), (0.07, 0.07, 1.5))
    _rbox(p, case, (0, -0.06, 1.32), (0.84, 0.05, 0.84), 0.02)
    for s, c in (((0.84, 0.12, 0.05), (0, -0.12, 1.72)), ((0.05, 0.12, 0.84), (0.4, -0.12, 1.32)), ((0.05, 0.12, 0.84), (-0.4, -0.12, 1.32))):
        p.box(case, c, s)
    for j in range(8):
        a0, a1 = j * math.tau / 8, (j + 1) * math.tau / 8
        _tube(p, case if j % 2 else ring, [(0.27 * math.cos(a0 + (a1 - a0) * i / 2), -0.15, 1.32 + 0.27 * math.sin(a0 + (a1 - a0) * i / 2)) for i in range(3)], 0.055, 0.055, 6)
    p.save("lifebuoy")


def _parkbench(p, wood, iron, L, far):
    """a slatted bench with a curved back, cast ends and arms; the sitter faces +y"""
    slats = [(0.2, 0.45, 0.0), (0.1, 0.452, 0.0), (0.0, 0.445, 0.0), (-0.1, 0.44, 0.0), (-0.2, 0.455, -0.5), (-0.245, 0.55, -1.25), (-0.27, 0.65, -1.35), (-0.295, 0.75, -1.35), (-0.32, 0.85, -1.3)]
    for y, z, rx in slats:
        if far:
            continue
        _rbox(p, wood, (0, y, z), (L, 0.082, 0.028), 0.008, rx=rx)
    if far:
        p.box(wood, (0, 0.0, 0.45), (L, 0.48, 0.03))
        p.box(wood, (0, -0.28, 0.7), (L, 0.03, 0.4), rx=0.24)
        for x in (-L / 2 + 0.14, L / 2 - 0.14):
            p.box(iron, (x, 0, 0.22), (0.05, 0.42, 0.44))
        return
    for x in (-L / 2 + 0.14, 0.0, L / 2 - 0.14):
        t = lambda pts, r0, r1: _tube(p, iron, pts, r0, r1, 6)
        t([(x, 0.25, 0.0), (x, 0.21, 0.14), (x, 0.23, 0.42)], 0.022, 0.018)
        t([(x, -0.31, 0.0), (x, -0.22, 0.16), (x, -0.22, 0.42), (x, -0.3, 0.68), (x, -0.36, 0.9)], 0.022, 0.014)
        t([(x, 0.24, 0.425), (x, 0.0, 0.41), (x, -0.22, 0.42)], 0.016, 0.016)
        t([(x, -0.29, 0.66), (x, 0.0, 0.68), (x, 0.24, 0.66), (x, 0.27, 0.6), (x, 0.235, 0.43)], 0.016, 0.014)


def bench():
    for far in (False, True):
        reset()
        p = Part()
        _parkbench(p, mat("wood", (0.3, 0.17, 0.085), 0.7), mat("iron", (0.05, 0.065, 0.055), 0.5, 0.5), 1.8, far)
        p.save("bench" + ("_lod" if far else ""), recalc=False, smooth=("iron",))


def granitebench():
    """a plaza's granite bench: a thick honed slab on two set-back blocks"""
    reset()
    gran = mat("plazagranite", (0.62, 0.6, 0.57), 0.7)
    p = Part()
    _rbox(p, gran, (0, 0, 0.4), (2.0, 0.55, 0.13), 0.02, seg=2)
    for x in (-0.68, 0.68):
        _rbox(p, gran, (x, 0, 0.17), (0.34, 0.42, 0.34), 0.012)
    p.save("granitebench", recalc=False)


def post():
    """a steel bollard (street corners, plazas): a tapered shaft on a flange, a collar and a domed cap, one yellow band"""
    for far in (False, True):
        reset()
        steel = mat("steel", (0.12, 0.125, 0.13), 0.4, 0.6)
        band = mat("band", (0.75, 0.5, 0.05), 0.5)
        p = Part()
        if far:
            p.cyl(steel, (0, 0, 0.48), 0.1, 0.96, 6)
            p.cyl(band, (0, 0, 0.78), 0.105, 0.06, 6)
            p.save("post_lod", recalc=False)
            continue
        lathe(p, steel, [(0.15, 0.0), (0.15, 0.025), (0.115, 0.045), (0.105, 0.1), (0.095, 0.8), (0.115, 0.82), (0.115, 0.855), (0.095, 0.87), (0.085, 0.92), (0.055, 0.96), (0.0, 0.975)], 16)
        lathe(p, band, [(0.0975, 0.68), (0.101, 0.685), (0.1, 0.745), (0.0955, 0.75)], 16)
        p.save("post", recalc=False, smooth=("steel", "band"))


import sys
ONLY = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []      # blender ... -- rail fountain: just those
if ONLY:
    for one in ONLY:
        globals()[one]()
    print("KIT done ->", OUT)
    os._exit(0)

park_garden()
bench(); signal(); namepost(); newsboxes(); oneway(); noparking(); busstop(); sign(); shelter(); bollard(); fountain(); subway(); post(); meter(); planter(); pile(); boat(); cleat(); treepit(); tactile(); kerbramp(); wirebin(); can(); mailbox(); firealarm(); standpipe(); ferry(); terminal(); drain(); cone(); barrier(); bikerack(); shed_bay(); shed_end(); foodcart(); newsstand(); chainlink(); cellardoor(); ventgrate(); utilitycover(); tyre(); pallet(); shopcart(); rubble(); plazaplanter(); granitebench(); sculptures(); weeds(); grassmat(); mattress(); tyrepile(); slab(); street_trees()
lamp_tall(); medianbed(); mediannose(); cafeset(); treetub(); bikedock(); infokiosk(); steamstack(); bagpile(); splitrail()
park_border(); park_lantern(); rail(); park_fir_lod(); lawnedge(); headstones(); swings(); climber(); springer()
boulders(); reeds(); driftwood(); lifeguard(); groyne(); quayladder(); lifebuoy()
print("KIT done ->", OUT)
