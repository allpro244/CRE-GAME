# Broadway & Wall — the street kit: low-poly street furniture and parked cars for the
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
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1.0)
        b.inputs["Emission Strength"].default_value = 2.0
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

    def box(self, m, c, s, rz=0.0):
        """box centred at c=(x,y,z) of size s=(sx,sy,sz), turned rz about z"""
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        vs = r["verts"]
        bmesh.ops.scale(self.bm, vec=s, verts=vs)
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

    def save(self, name, recalc=True):
        me = bpy.data.meshes.new(name)
        if recalc:
            bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me)
        for m in self.mats:
            me.materials.append(m)
        for p in me.polygons:
            p.use_smooth = False
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        bpy.ops.object.select_all(action="DESELECT")
        ob.select_set(True)
        bpy.context.view_layer.objects.active = ob
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name + ".glb"), export_format="GLB", use_selection=True, export_apply=True)
        print("KIT", name, len(me.polygons), "faces")


# ------------------------------------------------------------------ cars

def car(name, L, W, H, hood, trunk, cab_lo, roof_in, wheel_r=0.33):
    reset()
    paint = mat("paint", (0.8, 0.8, 0.8), 0.35, 0.3)
    glass = mat("glass", (0.05, 0.07, 0.09), 0.08, 0.2)
    tyre = mat("tyre", (0.03, 0.03, 0.03), 0.9)
    trim = mat("trim", (0.08, 0.08, 0.08), 0.6)
    head = mat("lamp", (0.9, 0.9, 0.85), 0.2, emit=(0.0, 0.0, 0.0))
    tail = mat("taillamp", (0.6, 0.03, 0.02), 0.3)
    p = Part()
    y0, y1 = -L / 2, L / 2
    # the lower body: side profile in (y, z), extruded across the width, cut into slices
    # so the wheel arches open over the wheels (the tyres show, as on a real car)
    top = [(y0, cab_lo - 0.1), (y0 + 0.2, cab_lo), (y1 - 0.25, cab_lo), (y1, cab_lo - 0.08)]

    def top_at(y):
        for (ya, za), (yb, zb) in zip(top, top[1:]):
            if ya <= y <= yb:
                return za + (zb - za) * (y - ya) / (yb - ya)
        return top[-1][1]

    wf, wr = y1 - 0.85, y0 + 0.85
    arch = wheel_r + 0.06
    cuts = [y0, wr - arch, wr + arch, wf - arch, wf + arch, y1]
    for i in range(5):
        ya, yb = cuts[i], cuts[i + 1]
        bot = 2 * wheel_r + 0.02 if i in (1, 3) else 0.26
        prof = [(ya, bot), (yb, bot)]
        prof += [(yb, top_at(yb))] + [(y, z) for (y, z) in reversed(top) if ya < y < yb] + [(ya, top_at(ya))]
        p.prism(paint, prof, -W / 2, W / 2)
    # a dark sill and wheel-arch liners
    p.box(trim, (0, (wr + wf) / 2, 0.3), (W + 0.02, wf - wr - 2 * arch - 0.05, 0.1))
    for y in (wr, wf):
        p.box(trim, (0, y, 2 * wheel_r + 0.01), (W - 0.04, 2 * arch, 0.03))
    # door seams and handles, mirrors
    for x in (-W / 2 - 0.006, W / 2 + 0.006):
        p.box(trim, (x, (wr + wf) / 2 + 0.1, (cab_lo + 0.36) / 2 + 0.1), (0.01, 0.025, cab_lo - 0.45))
        p.box(trim, (x, (wr + wf) / 2 + 0.45, cab_lo - 0.14), (0.015, 0.16, 0.03))
        p.box(paint, (x * 1.06, y1 - hood - 0.15, cab_lo + 0.12), (0.1, 0.16, 0.11))
    # the cabin (glass): narrower, from the end of the hood to the start of the trunk
    a, b = y1 - hood, y0 + trunk
    cab = [(b, cab_lo), (a, cab_lo), (a - roof_in[0], H - 0.03), (b + roof_in[1], H - 0.03)]
    p.prism(glass, cab, -W / 2 + 0.1, W / 2 - 0.1)
    # the roof panel over the glass
    roof = [(b + roof_in[1] + 0.05, H - 0.05), (a - roof_in[0] - 0.05, H - 0.05), (a - roof_in[0] - 0.12, H), (b + roof_in[1] + 0.1, H)]
    p.prism(paint, roof, -W / 2 + 0.14, W / 2 - 0.14)
    # wheels, bumpers, lamps
    rim = mat("rim", (0.55, 0.56, 0.58), 0.3, 0.8)
    for x in (-W / 2 + 0.13, W / 2 - 0.13):
        for y in (wr, wf):
            p.cyl(tyre, (x, y, wheel_r), wheel_r, 0.23, 14, "X")
            p.cyl(rim, (x * 1.0 + (0.12 if x > 0 else -0.12), y, wheel_r), wheel_r * 0.6, 0.01, 10, "X")
    # number plates
    plate = mat("plate", (0.85, 0.85, 0.8), 0.4)
    p.box(plate, (0, y1 + 0.075, 0.42), (0.52, 0.01, 0.12))
    p.box(plate, (0, y0 - 0.075, 0.5), (0.52, 0.01, 0.12))
    p.box(trim, (0, y1 + 0.03, 0.4), (W - 0.06, 0.08, 0.18))
    p.box(trim, (0, y0 - 0.03, 0.4), (W - 0.06, 0.08, 0.18))
    for x in (-W / 2 + 0.25, W / 2 - 0.25):
        p.box(head, (x, y1 + 0.005, cab_lo - 0.22), (0.32, 0.04, 0.12))
        p.box(tail, (x, y0 - 0.005, cab_lo - 0.2), (0.3, 0.04, 0.14))
    p.save(name)


car("car_sedan", 4.7, 1.82, 1.45, 1.3, 1.0, 0.95, (0.5, 0.4))
car("car_hatch", 4.1, 1.75, 1.5, 1.1, 0.35, 0.95, (0.45, 0.12))
car("car_suv", 4.85, 1.95, 1.8, 1.2, 0.25, 1.1, (0.4, 0.1), 0.38)
car("car_van", 5.3, 2.0, 2.25, 0.85, 0.08, 1.15, (0.25, 0.02), 0.36)

# ------------------------------------------------------------------ furniture


def bench():
    reset()
    wood = mat("wood", (0.36, 0.22, 0.12), 0.8)
    iron = mat("iron", (0.07, 0.09, 0.08), 0.5, 0.6)
    p = Part()
    for i in range(4):   # seat slats along x, the sitter faces +y
        p.box(wood, (0, 0.18 - i * 0.12, 0.45), (1.8, 0.09, 0.035))
    for i in range(3):   # back slats, leaning back
        p.box(wood, (0, -0.26 - i * 0.02, 0.6 + i * 0.13), (1.8, 0.035, 0.09))
    for x in (-0.75, 0.75):
        p.box(iron, (x, 0.0, 0.22), (0.06, 0.5, 0.06))
        p.box(iron, (x, 0.2, 0.22), (0.06, 0.06, 0.45))
        p.box(iron, (x, -0.2, 0.22), (0.06, 0.06, 0.45))
        p.box(iron, (x, -0.29, 0.62), (0.06, 0.05, 0.42))
        p.box(iron, (x, 0.0, 0.62), (0.05, 0.5, 0.04))
    p.save("bench")


def signal():
    reset()
    pole = mat("pole", (0.12, 0.14, 0.12), 0.5, 0.5)
    box = mat("signal", (0.08, 0.08, 0.06), 0.5)
    red = mat("red", (0.5, 0.02, 0.02), 0.2, emit=(0.9, 0.05, 0.02))
    grn = mat("green", (0.02, 0.3, 0.15), 0.2, emit=(0.05, 0.9, 0.5))
    blade = mat("blade", (0.05, 0.35, 0.18), 0.4)
    p = Part()
    p.cyl(pole, (0, 0, 0.3), 0.16, 0.6, 8)
    p.cyl(pole, (0, 0, 3.4), 0.09, 6.8, 8)
    # mast arm over the street (+y), with two heads hanging from it
    p.cyl(pole, (0, 3.0, 6.3), 0.06, 6.0, 6, "Y")
    for y in (2.6, 5.4):
        p.box(box, (0, y, 5.75), (0.36, 0.3, 1.0))
        p.box(red, (0, y + 0.16, 6.05), (0.2, 0.02, 0.2))
        p.box(grn, (0, y + 0.16, 5.45), (0.2, 0.02, 0.2))
    # a pedestrian head on the pole and a street-name blade
    p.box(box, (0, 0.18, 2.8), (0.32, 0.25, 0.36))
    p.box(blade, (0, 1.0, 6.65), (0.03, 1.4, 0.26))
    p.box(blade, (0.7, 0, 6.95), (1.4, 0.03, 0.26))
    p.save("signal")


def sign():
    reset()
    pole = mat("pole", (0.5, 0.5, 0.48), 0.5, 0.6)
    face = mat("signface", (0.62, 0.05, 0.04), 0.4)
    white = mat("signwhite", (0.9, 0.9, 0.88), 0.4)
    p = Part()
    p.cyl(pole, (0, 0, 1.3), 0.035, 2.6, 6)
    # an octagon-ish plate facing +y (a stop / no-parking sign), white rim behind
    p.cyl(white, (0, 0.03, 2.3), 0.33, 0.02, 8, "Y")
    p.cyl(face, (0, 0.045, 2.3), 0.3, 0.02, 8, "Y")
    p.box(white, (0, 0.03, 1.75), (0.32, 0.02, 0.42))
    p.save("sign")


def shelter():
    reset()
    frame = mat("frame", (0.2, 0.22, 0.24), 0.4, 0.7)
    glass = mat("shelterglass", (0.5, 0.6, 0.62), 0.05, 0.1)
    ad = mat("advert", (0.85, 0.8, 0.6), 0.3, emit=(0.4, 0.37, 0.28))
    p = Part()
    L, D, H = 4.0, 1.5, 2.5
    for x in (-L / 2, L / 2):
        for y in (-D / 2, D / 2):
            p.box(frame, (x, y, H / 2), (0.08, 0.08, H))
    p.box(frame, (0, 0, H + 0.06), (L + 0.3, D + 0.3, 0.12))
    p.box(glass, (0, -D / 2, 1.25), (L, 0.03, 2.0))       # back wall (the street is at +y)
    p.box(ad, (L / 2, 0, 1.3), (0.06, D - 0.1, 1.7))     # the advert panel at one end
    p.box(frame, (0, -D / 2 + 0.25, 0.45), (L - 0.6, 0.35, 0.05))
    p.save("shelter")


def bollard():
    reset()
    iron = mat("iron", (0.08, 0.08, 0.08), 0.5, 0.7)
    p = Part()
    p.cyl(iron, (0, 0, 0.3), 0.2, 0.6, 10)
    p.cyl(iron, (0, 0, 0.65), 0.3, 0.1, 10)
    p.save("bollard")


def fountain():
    reset()
    stone = mat("stone", (0.72, 0.69, 0.63), 0.8)
    water = mat("water", (0.2, 0.35, 0.4), 0.05)
    p = Part()
    R = 4.0
    seg = 24
    # the basin wall as a ring of boxes, the floor of water inside
    for i in range(seg):
        a = i / seg * math.tau
        p.box(stone, (math.cos(a) * R, math.sin(a) * R, 0.3), (0.5, R * math.tau / seg + 0.05, 0.6), a)
    p.cyl(water, (0, 0, 0.42), R - 0.2, 0.04, seg)
    p.cyl(stone, (0, 0, 1.0), 0.45, 2.0, 12)
    p.cyl(stone, (0, 0, 1.6), 1.5, 0.25, 16, r2=1.1)
    p.cyl(water, (0, 0, 1.74), 1.15, 0.03, 16)
    p.cyl(stone, (0, 0, 2.6), 0.6, 0.18, 12, r2=0.4)
    p.cyl(stone, (0, 0, 2.95), 0.12, 0.6, 8)
    p.save("fountain")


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


def post():
    """a steel pedestrian bollard (street corners, plazas)"""
    reset()
    steel = mat("steel", (0.2, 0.2, 0.21), 0.45, 0.7)
    band = mat("band", (0.75, 0.6, 0.1), 0.5)
    p = Part()
    p.cyl(steel, (0, 0, 0.45), 0.11, 0.9, 10)
    p.cyl(steel, (0, 0, 0.93), 0.08, 0.06, 10, r2=0.04)
    p.cyl(band, (0, 0, 0.78), 0.112, 0.06, 10)
    p.save("post")


def meter():
    """a parking pay station by the kerb"""
    reset()
    body = mat("meterbody", (0.1, 0.11, 0.11), 0.4, 0.5)
    screen = mat("screen", (0.1, 0.12, 0.1), 0.1, emit=(0.05, 0.1, 0.06))
    p = Part()
    p.box(body, (0, 0, 0.7), (0.24, 0.2, 1.4))
    p.box(body, (0, 0, 1.43), (0.3, 0.26, 0.08))
    p.box(screen, (0, 0.135, 1.25), (0.2, 0.01, 0.14))
    p.save("meter")


def planter():
    """a concrete planter with a clipped shrub (plazas, wide footways)"""
    reset()
    conc = mat("planter", (0.66, 0.64, 0.6), 0.85)
    soil = mat("soil", (0.15, 0.11, 0.08), 1.0)
    leaf = mat("shrub", (0.17, 0.3, 0.12), 0.9)
    p = Part()
    p.box(conc, (0, 0, 0.3), (1.2, 1.2, 0.6))
    p.box(soil, (0, 0, 0.6), (1.05, 1.05, 0.02))
    p.cyl(leaf, (0, 0, 0.95), 0.5, 0.7, 10, r2=0.3)
    p.save("planter")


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
    """a small motor launch, bow toward +y; the hull's 'paint' takes the instance colour"""
    reset()
    paint = mat("paint", (0.8, 0.8, 0.8), 0.35, 0.1)
    deck = mat("boatdeck", (0.75, 0.7, 0.6), 0.7)
    white = mat("cabin", (0.92, 0.92, 0.9), 0.4)
    glass = mat("glass", (0.05, 0.07, 0.09), 0.08, 0.2)
    anti = mat("antifoul", (0.35, 0.08, 0.06), 0.8)
    p = Part()
    L, W = 8.0, 2.6
    # the hull in plan: a pointed bow, narrower below the waterline (antifouling red)
    def plan(k):
        return [(-W / 2 * k, -L / 2), (W / 2 * k, -L / 2), (W / 2 * k, L / 2 - 2.4), (0.0, L / 2), (-W / 2 * k, L / 2 - 2.4)]
    p.slab(anti, plan(0.85), -0.35, 0.0)
    p.slab(paint, plan(1.0), 0.0, 0.75)
    p.box(deck, (0, -0.4, 0.76), (W - 0.2, L - 2.8, 0.02))
    p.box(white, (0, -0.6, 1.3), (W - 0.7, 2.6, 1.1))
    p.box(glass, (0, 0.71, 1.45), (W - 0.75, 0.02, 0.5))
    p.save("boat")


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


def bikerack():
    """a run of three steel hoops, the bikes park along y"""
    reset()
    steel = mat("rack", (0.55, 0.56, 0.58), 0.35, 0.8)
    frame = mat("bikeframe", (0.12, 0.25, 0.45), 0.4, 0.3)
    tyre = mat("tyre", (0.03, 0.03, 0.03), 0.9)
    p = Part()
    for i in range(3):
        x = -0.9 + i * 0.9
        for y in (-0.3, 0.3):
            p.box(steel, (x, y, 0.4), (0.05, 0.05, 0.8))
        p.box(steel, (x, 0, 0.8), (0.05, 0.65, 0.05))
    # one bike locked to the first hoop
    for y in (-0.55, 0.55):
        p.cyl(tyre, (-0.95, y, 0.34), 0.34, 0.04, 14, "X")
    p.box(frame, (-0.95, 0, 0.55), (0.04, 1.0, 0.05))
    p.box(frame, (-0.95, 0.15, 0.75), (0.04, 0.05, 0.4))
    p.save("bikerack")


def street_tree():
    """A street tree at game weight (about 250 triangles): a tapered trunk and leader, a
    dark crown core, and leaf cards scattered over the crown's surface. The cards carry the
    material 'leaves', which Godot swaps for godot/foliage.gdshader (leaf clumps drawn in
    the shader, alpha-scissored; the instance colour tints each planting)."""
    import random
    from mathutils import Vector, Matrix
    reset()
    random.seed(7)
    bark = mat("bark", (0.07, 0.055, 0.04), 0.9)
    core = mat("crowncore", (0.03, 0.06, 0.02), 0.9)
    leaves = mat("leaves", (0.25, 0.4, 0.15), 0.8)
    p = Part()
    p.cyl(bark, (0, 0, 1.4), 0.16, 2.8, 8, r2=0.11)
    p.cyl(bark, (0, 0, 3.4), 0.11, 1.6, 6, r2=0.05)
    C = Vector((0, 0, 5.0)); R = Vector((2.5, 2.5, 2.4))
    res = bmesh.ops.create_icosphere(p.bm, subdivisions=1, radius=1.0)
    vs = res["verts"]
    for v in vs:
        v.co = Vector((v.co.x * R.x * 0.62, v.co.y * R.y * 0.62, v.co.z * R.z * 0.62)) + C
    ki = p.mi(core)
    for f in {f for v in vs for f in v.link_faces}:
        f.material_index = ki
    bmesh.ops.recalc_face_normals(p.bm, faces=p.bm.faces)
    # leaf cards: points on the crown ellipsoid, each card facing roughly outward
    uv_layer = p.bm.loops.layers.uv.verify()
    kl = p.mi(leaves)
    for i in range(70):
        z = random.uniform(-0.75, 1.0)
        a = random.uniform(0, math.tau)
        r = math.sqrt(max(0.0, 1 - z * z))
        n = Vector((math.cos(a) * r, math.sin(a) * r, z)).normalized()
        c = C + Vector((n.x * R.x, n.y * R.y, n.z * R.z)) * random.uniform(0.72, 1.0)
        size = random.uniform(1.5, 2.2)
        up = Vector((0, 0, 1))
        tx = up.cross(n)
        if tx.length < 0.1:
            tx = Vector((1, 0, 0))
        tx.normalize()
        ty = n.cross(tx).normalized()
        rot = random.uniform(0, math.tau)
        tx, ty = tx * math.cos(rot) + ty * math.sin(rot), ty * math.cos(rot) - tx * math.sin(rot)
        h = size / 2
        corners = [c - tx * h - ty * h, c + tx * h - ty * h, c + tx * h + ty * h, c - tx * h + ty * h]
        vv = [p.bm.verts.new(q) for q in corners]
        f = p.bm.faces.new(vv)
        f.material_index = kl
        for loop, uv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
            loop[uv_layer].uv = uv
    p.save("street_tree", recalc=False)


bench(); signal(); sign(); shelter(); bollard(); fountain(); subway(); post(); meter(); planter(); pile(); boat(); ferry(); terminal(); drain(); cone(); barrier(); bikerack(); street_tree()
print("KIT done ->", OUT)
