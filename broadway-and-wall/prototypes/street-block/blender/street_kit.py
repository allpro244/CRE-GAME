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

    def save(self, name):
        me = bpy.data.meshes.new(name)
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
    # the lower body: side profile in (y, z), extruded across the width
    body = [(y0, 0.28), (y1, 0.28), (y1, cab_lo - 0.08), (y1 - 0.25, cab_lo), (y0 + 0.2, cab_lo), (y0, cab_lo - 0.1)]
    p.prism(paint, body, -W / 2, W / 2)
    # the cabin (glass): narrower, from the end of the hood to the start of the trunk
    a, b = y1 - hood, y0 + trunk
    cab = [(b, cab_lo), (a, cab_lo), (a - roof_in[0], H - 0.03), (b + roof_in[1], H - 0.03)]
    p.prism(glass, cab, -W / 2 + 0.1, W / 2 - 0.1)
    # the roof panel over the glass
    roof = [(b + roof_in[1] + 0.05, H - 0.05), (a - roof_in[0] - 0.05, H - 0.05), (a - roof_in[0] - 0.12, H), (b + roof_in[1] + 0.1, H)]
    p.prism(paint, roof, -W / 2 + 0.14, W / 2 - 0.14)
    # wheels, bumpers, lamps
    for x in (-W / 2 + 0.12, W / 2 - 0.12):
        for y in (y0 + 0.85, y1 - 0.85):
            p.cyl(tyre, (x, y, wheel_r), wheel_r, 0.24, 10, "X")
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


bench(); signal(); sign(); shelter(); bollard(); fountain()
print("KIT done ->", OUT)
