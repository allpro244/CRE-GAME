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
    """A signalled corner: a pole with a mast arm out over the street (+y), two three-lamp
    heads hanging from the arm facing the oncoming traffic (+x: the heads look along -x),
    a pole-mounted head for the near lane, a pedestrian head facing across the side street
    (-x), a push-button box, and street-name blades on top (blank green; life may letter
    them). Lens materials (lamp_red/amber/green, ped_walk/ped_stop) are lit by
    godot/signal_lamp.gdshader."""
    reset()
    pole = mat("pole", (0.03, 0.035, 0.03), 0.5, 0.5)
    box = mat("signal", (0.02, 0.02, 0.015), 0.5)
    hood = mat("hood", (0.02, 0.02, 0.02), 0.6)
    blade = mat("blade", (0.02, 0.18, 0.08), 0.4)
    btn = mat("button", (0.75, 0.6, 0.05), 0.4)
    p = Part()
    p.cyl(pole, (0, 0, 0.25), 0.18, 0.5, 10)
    p.cyl(pole, (0, 0, 3.5), 0.1, 7.0, 10, r2=0.08)
    p.cyl(pole, (0, 3.2, 6.3), 0.07, 6.4, 8, "Y")
    p.cyl(pole, (0, 1.1, 5.7), 0.03, 2.5, 6, "Y")          # the arm's brace
    # heads face the traffic coming along the street toward the corner: along +x, looking -x
    for y in (3.0, 5.6):
        p.cyl(pole, (0, y, 6.05), 0.025, 0.5, 6)
        signal_head_x(p, box, hood, 0.0, y, 5.25)
    signal_head_x(p, box, hood, 0.15, 0.0, 3.2)
    # the pedestrian head, facing across the side street (-y side of the pole: the footway)
    ped_w = mat("ped_walk", (0.1, 0.1, 0.1), 0.2)
    ped_s = mat("ped_stop", (0.1, 0.1, 0.1), 0.2)
    p.box(box, (0.0, -0.22, 2.75), (0.36, 0.26, 0.6))
    p.box(ped_s, (0.0, -0.36, 2.9), (0.24, 0.01, 0.22))
    p.box(ped_w, (0.0, -0.36, 2.62), (0.24, 0.01, 0.22))
    # the push button for the crossing
    p.box(btn, (-0.13, 0.0, 1.1), (0.08, 0.14, 0.22))
    # street-name blades, crossed
    p.box(blade, (0, 0.7, 7.05), (0.03, 1.4, 0.26))
    p.box(blade, (0.7, 0, 7.35), (1.4, 0.03, 0.26))
    p.save("signal")


def signal_head_x(p, box, hood, x, y, z):
    """a three-lamp head looking along -x"""
    back = mat("backplate", (0.02, 0.02, 0.02), 0.6)
    edge = mat("backedge", (0.8, 0.62, 0.05), 0.5)
    p.box(edge, (x + 0.12, y, z), (0.015, 0.58, 1.18))
    p.box(back, (x + 0.115, y, z), (0.02, 0.54, 1.14))
    p.box(box, (x, y, z), (0.22, 0.34, 1.0))
    for i, nm in enumerate(("lamp_red", "lamp_amber", "lamp_green")):
        lz = z + 0.3 - i * 0.3
        lens = mat(nm, (0.1, 0.1, 0.1), 0.2)
        p.cyl(lens, (x - 0.115, y, lz), 0.11, 0.02, 12, "X")
        p.box(hood, (x - 0.2, y, lz + 0.12), (0.16, 0.26, 0.02))
        p.box(hood, (x - 0.2, y - 0.125, lz + 0.04), (0.16, 0.02, 0.16))
        p.box(hood, (x - 0.2, y + 0.125, lz + 0.04), (0.16, 0.02, 0.16))


def newsboxes():
    """a row of three newspaper and free-paper boxes on the footway (x along the kerb,
    windows facing +y): coin boxes on legs in red, blue and yellow"""
    reset()
    leg = mat("boxleg", (0.03, 0.03, 0.03), 0.5, 0.5)
    glass = mat("glass", (0.02, 0.03, 0.04), 0.08, 0.2)
    paper = mat("newsprint", (0.6, 0.6, 0.57), 0.8)
    p = Part()
    for i, col in enumerate(((0.45, 0.03, 0.02), (0.03, 0.12, 0.4), (0.7, 0.5, 0.02))):
        x = -0.55 + i * 0.55
        body = mat("newsbox%d" % i, col, 0.45, 0.2)
        for dx in (-0.18, 0.18):
            for dy in (-0.15, 0.15):
                p.box(leg, (x + dx, dy, 0.18), (0.03, 0.03, 0.36))
        p.box(body, (x, 0, 0.78), (0.48, 0.42, 0.84))
        p.box(body, (x, -0.02, 1.24), (0.5, 0.44, 0.06))
        p.box(glass, (x, 0.215, 0.9), (0.36, 0.01, 0.36))
        p.box(paper, (x, 0.205, 0.86), (0.3, 0.01, 0.26))
        p.box(leg, (x + 0.15, 0.215, 1.12), (0.08, 0.01, 0.05))
    p.save("newsboxes")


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


def oneway():
    """a ONE WAY sign: a black plate with a white arrow, facing +y, arrow along +x"""
    reset()
    pole = mat("pole", (0.4, 0.4, 0.38), 0.5, 0.6)
    black = mat("signblack", (0.01, 0.01, 0.01), 0.4)
    white = mat("signwhite", (0.85, 0.85, 0.83), 0.4)
    p = Part()
    p.cyl(pole, (0, 0, 1.4), 0.035, 2.8, 6)
    p.box(black, (0, 0.04, 2.5), (0.92, 0.02, 0.3))
    p.box(white, (-0.06, 0.052, 2.5), (0.6, 0.01, 0.08))
    for k in range(5):
        w = 0.24 - k * 0.05
        p.box(white, (0.27 + k * 0.03, 0.052, 2.5), (0.03, 0.01, w))
    p.save("oneway")


def noparking():
    """a NO PARKING sign: a white plate with a red ring and bar, facing +y"""
    reset()
    pole = mat("pole", (0.4, 0.4, 0.38), 0.5, 0.6)
    white = mat("signwhite", (0.85, 0.85, 0.83), 0.4)
    red = mat("signred", (0.6, 0.03, 0.02), 0.4)
    black = mat("signblack", (0.01, 0.01, 0.01), 0.4)
    p = Part()
    p.cyl(pole, (0, 0, 1.3), 0.035, 2.6, 6)
    p.box(white, (0, 0.04, 2.25), (0.45, 0.02, 0.6))
    p.cyl(red, (0, 0.052, 2.32), 0.17, 0.01, 16, "Y")
    p.cyl(white, (0, 0.058, 2.32), 0.13, 0.01, 16, "Y")
    p.box(black, (0, 0.062, 2.32), (0.07, 0.01, 0.18))
    p.box(red, (0, 0.066, 2.32), (0.3, 0.01, 0.04), 0.0)
    p.save("noparking")


def busstop():
    """a bus stop's pole where there is no room for a shelter: a blue flag with a white bus on it, read from both ways
    along the kerb (+y is the street), and a timetable below"""
    reset()
    pole = mat("pole", (0.4, 0.4, 0.38), 0.5, 0.6)
    blue = mat("signblue", (0.02, 0.09, 0.34), 0.4)
    white = mat("signwhite", (0.85, 0.85, 0.83), 0.4)
    p = Part()
    p.cyl(pole, (0, 0, 1.45), 0.04, 2.9, 8)
    p.box(blue, (0, 0.32, 2.5), (0.03, 0.52, 0.66))
    for x in (-0.018, 0.018):
        p.box(white, (x, 0.32, 2.58), (0.006, 0.36, 0.2))      # the bus: its body,
        p.box(blue, (x * 1.2, 0.32, 2.61), (0.006, 0.3, 0.07))    # its windows
        for y in (0.22, 0.42):
            p.cyl(white, (x, y, 2.46), 0.035, 0.006, 10, "X")   # and wheels
        p.box(white, (x, 0.32, 2.3), (0.006, 0.4, 0.05))
    p.box(white, (0.05, 0, 1.45), (0.02, 0.26, 0.4))
    p.box(blue, (0.062, 0, 1.6), (0.006, 0.26, 0.08))
    p.save("busstop")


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


def lathe(p, m, prof, seg=32):
    """a surface of revolution about z from a profile [(r, z), ...] (bottom to top)"""
    rings = []
    for (r, z) in prof:
        rings.append([p.bm.verts.new((math.cos(i / seg * math.tau) * r, math.sin(i / seg * math.tau) * r, z)) for i in range(seg)])
    k = p.mi(m)
    for j in range(len(rings) - 1):
        for i in range(seg):
            i2 = (i + 1) % seg
            f = p.bm.faces.new([rings[j][i], rings[j][i2], rings[j + 1][i2], rings[j + 1][i]])
            f.material_index = k


def fountain():
    """A turned stone fountain: a paved granite ring round a basin whose rim is a moulded
    coping, water in the basin and in a raised bowl on a fluted pedestal, a jet from a
    finial, and sheets of water spilling from the bowl's lip. 'water' takes the city's
    water material in Godot; the spill and jet are white, rough water."""
    reset()
    stone = mat("stone", (0.3, 0.28, 0.25), 0.75)
    pave = mat("fountainpave", (0.2, 0.2, 0.19), 0.8)
    water = mat("water", (0.2, 0.35, 0.4), 0.05)
    spill = mat("spill", (0.8, 0.85, 0.88), 0.35)
    p = Part()
    R = 4.0
    # the paved ring, flush with the lawn or plaza
    lathe(p, pave, [(R + 2.2, 0.01), (R + 0.3, 0.01)], 40)
    # the basin wall: outside face, a moulded coping (torus-like roll and fillet), inside face
    lathe(p, stone, [(R + 0.32, 0.0), (R + 0.32, 0.35), (R + 0.42, 0.42), (R + 0.45, 0.52), (R + 0.38, 0.62),
                     (R + 0.2, 0.66), (R - 0.05, 0.64), (R - 0.12, 0.56), (R - 0.12, 0.2)], 40)
    # the basin's floor, pale tiles under clear water, and the water
    floor = mat("basinfloor", (0.35, 0.45, 0.45), 0.6)
    lathe(p, floor, [(R - 0.12, 0.06), (0.0, 0.06)], 40)
    lathe(p, floor, [(R - 0.12, 0.06), (R - 0.12, 0.42)], 40)
    lathe(p, water, [(R - 0.12, 0.42), (0.0, 0.42)], 40)
    # the pedestal: a base, a fluted shaft (a 12-sided column), a neck
    lathe(p, stone, [(1.0, 0.42), (1.0, 0.6), (0.75, 0.7), (0.55, 0.75)], 24)
    lathe(p, stone, [(0.42, 0.75), (0.42, 1.55), (0.5, 1.6), (0.32, 1.7)], 12)
    # the raised bowl: underside curve up to a rolled lip, water inside
    lathe(p, stone, [(0.32, 1.7), (0.9, 1.78), (1.4, 1.92), (1.62, 2.05), (1.66, 2.16), (1.55, 2.2), (1.45, 2.1)], 32)
    lathe(p, floor, [(1.45, 1.98), (0.0, 1.98)], 32)
    lathe(p, water, [(1.45, 2.12), (0.0, 2.12)], 32)
    # the finial and its jet
    lathe(p, stone, [(0.25, 2.12), (0.25, 2.4), (0.35, 2.5), (0.12, 2.7), (0.05, 2.75)], 12)
    lathe(p, spill, [(0.07, 2.75), (0.05, 3.9), (0.1, 4.25), (0.0, 4.3)], 10)
    lathe(p, spill, [(0.1, 4.2), (0.45, 4.15), (0.8, 3.7), (1.05, 2.9), (1.2, 2.15)], 20)
    # the water spilling from the bowl's lip, a thin skirt falling and spreading to the basin
    lathe(p, spill, [(1.66, 2.14), (1.72, 1.6), (1.82, 0.95), (1.95, 0.44)], 32)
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
    leaf2 = mat("shrub2", (0.22, 0.36, 0.14), 0.9)
    stem = mat("shrubstem", (0.25, 0.18, 0.12), 0.9)
    mulch = mat("mulch", (0.3, 0.2, 0.12), 1.0)
    p = Part()
    p.box(conc, (0, 0, 0.3), (1.2, 1.2, 0.6))
    p.box(soil, (0, 0, 0.6), (1.05, 1.05, 0.02))
    p.box(mulch, (0, 0, 0.615), (1.0, 1.0, 0.01))
    for a in range(4):                                            # stems out of the mulch
        x, y = 0.12 * math.cos(a * 1.57 + 0.4), 0.12 * math.sin(a * 1.57 + 0.4)
        _limb(p, stem, (x, y, 0.61), (x * 2.2, y * 2.2, 0.85), 0.025, 0.015, 5)
    # the clipped mass: overlapping rough clumps, two greens, smooth shaded
    _shrub(p, (leaf, leaf2), (0, 0, 0.98), 0.48, 7, 21)
    p.save("planter", smooth={"shrub", "shrub2"})


def _shrub(p, mats, c, r, n, seed):
    """a clipped shrub: n overlapping icospheres, each roughened by noise, around c"""
    import random
    rnd = random.Random(seed)
    for i in range(n):
        a = rnd.uniform(0, math.tau)
        d = 0.0 if i == 0 else rnd.uniform(0.15, 0.5) * r
        rr = r * (0.85 if i == 0 else rnd.uniform(0.45, 0.65))
        cx, cy = c[0] + math.cos(a) * d, c[1] + math.sin(a) * d
        cz = c[2] + (0.0 if i == 0 else rnd.uniform(-0.25, 0.15) * r)
        res = bmesh.ops.create_icosphere(p.bm, subdivisions=3, radius=rr)
        for v in res["verts"]:
            nrm = v.co.normalized()
            v.co = v.co * (1.0 + rnd.uniform(-0.09, 0.09))
            v.co.z *= 0.85
        bmesh.ops.translate(p.bm, vec=(cx, cy, cz), verts=res["verts"])
        kk = p.mi(mats[i % len(mats)])
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = kk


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
    """a street tree's pit, squared to the kerb (x along it): a granite edge 1.5 m, dark
    mulch inside, a low iron guard of hoops on three bars"""
    reset()
    granite = mat("pitgranite", (0.42, 0.41, 0.4), 0.7)
    mulch = mat("mulch", (0.05, 0.035, 0.025), 1.0)
    iron = mat("guard", (0.02, 0.02, 0.02), 0.5, 0.6)
    p = Part()
    for x, y, sx, sy in ((0, 0.69, 1.5, 0.12), (0, -0.69, 1.5, 0.12), (0.69, 0, 0.12, 1.26), (-0.69, 0, 0.12, 1.26)):
        p.box(granite, (x, y, 0.006), (sx, sy, 0.012))
    p.box(mulch, (0, 0, 0.004), (1.26, 1.26, 0.008))
    r = 0.66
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
    (+y runs out into the road), flared at the sides, with a field of yellow tactile domes
    on its lower half. 1.6 m wide (x)."""
    reset()
    conc = mat("rampconcrete", (0.2, 0.2, 0.2), 0.85)
    dome = mat("tactile", (0.75, 0.5, 0.03), 0.6)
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


def wirebin():
    """a corner litter basket: a green wire-mesh drum (open rings and uprights) on its foot"""
    reset()
    wire = mat("binwire", (0.03, 0.15, 0.06), 0.5, 0.4)
    bag = mat("binbag", (0.02, 0.02, 0.02), 0.7)
    p = Part()
    R = 0.3
    for z in (0.08, 0.3, 0.52, 0.74, 0.92):
        ring_xy(p, wire, (0, 0, z), R + (0.02 if z > 0.9 else 0.0), 0.02)
    for i in range(16):
        a0 = i / 16 * math.tau
        _limb(p, wire, (math.cos(a0) * R * 0.85, math.sin(a0) * R * 0.85, 0.02), (math.cos(a0) * R, math.sin(a0) * R, 0.92), 0.008, 0.008, 3)
    p.cyl(bag, (0, 0, 0.5), R - 0.04, 0.82, 12)
    p.save("wirebin")


def can():
    """a clean galvanized trash can with its lid on, for a building's front"""
    reset()
    zinc = mat("galv", (0.45, 0.47, 0.48), 0.45, 0.8)
    p = Part()
    p.cyl(zinc, (0, 0, 0.36), 0.25, 0.72, 16, r2=0.27)
    for z in (0.15, 0.4, 0.62):
        p.cyl(zinc, (0, 0, z), 0.26 + z * 0.03, 0.03, 16)
    p.cyl(zinc, (0, 0, 0.76), 0.29, 0.06, 16, r2=0.24)
    p.box(zinc, (0, 0, 0.82), (0.16, 0.03, 0.04))
    p.save("can")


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
        # a branch of 3 sub-segments bending a little toward light (up) and at random
        n = 3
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

    for lod in (False, True):
        reset()
        bark = mat(sp["bark"], (0.07, 0.055, 0.04), 0.9)
        leaves = mat(sp["leaves"], (0.25, 0.4, 0.15), 0.8)
        p = Part()
        p.cyl(bark, (0, 0, 0.18), sp["r"] * 1.9, 0.36, 10, r2=sp["r"] * 1.05)
        for (a0, b0, r0, r1, depth) in segs:
            if lod and depth >= sp["depth"]:
                continue
            seg = 8 if depth < 0 else (6 if depth < 1 else (4 if depth < sp["depth"] else 3))
            _limb(p, bark, a0, b0, max(r0, 0.012), max(r1, 0.008), seg)
        bmesh.ops.recalc_face_normals(p.bm, faces=p.bm.faces)
        uv_layer = p.bm.loops.layers.uv.verify()
        kl = p.mi(leaves)
        per_tip = 1 if lod else sp["cards"]
        size = sp["card"] * (sp["lod_card"] if lod else 1.0)
        for (pt, d, joint) in tips:
            if lod and rnd.random() > sp["lod_keep"]:
                continue
            for c in range(per_tip):
                # The coarse mesh ends one branch earlier. Connect its
                # spray to that actual joint instead of placing a larger
                # detached card out where the omitted twig would end.
                jitter = d * rnd.uniform(-0.2, 0.3) + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.6, 1))) * sp["spread"]
                if lod:
                    cpos = joint.lerp(pt, .43) + jitter * .32
                else:
                    cpos = pt + jitter * (.23 if c == 0 else .85)
                n = (d + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(0, 1.2)))).normalized()
                tx = Vector((0, 0, 1)).cross(n)
                if tx.length < 0.1:
                    tx = Vector((1, 0, 0))
                tx.normalize()
                ty = n.cross(tx).normalized()
                rot = rnd.uniform(0, math.tau)
                tx, ty = tx * math.cos(rot) + ty * math.sin(rot), ty * math.cos(rot) - tx * math.sin(rot)
                h = size * rnd.uniform(0.85, 1.15) / 2
                vv = [p.bm.verts.new(q) for q in (cpos - tx * h - ty * h, cpos + tx * h - ty * h, cpos + tx * h + ty * h, cpos - tx * h + ty * h)]
                f = p.bm.faces.new(vv)
                f.material_index = kl
                for loop, uv in zip(f.loops, [(0, 0), (1, 0), (1, 1), (0, 1)]):
                    loop[uv_layer].uv = uv
        p.save(name + ("_lod" if lod else ""), recalc=False)


SPECIES = {
    # London plane: a clean trunk, three or four big limbs rising at ~40 degrees into a broad,
    # open, round crown; big leaves
    "plane": dict(trunk=2.9, r=0.19, limbs=4, angle0=38, limb=3.2, angle=[42, 48, 52], kids=[3, 3, 3],
                  kid_from=0.35, shrink=0.62, rshrink=0.55, depth=3, wiggle=0.25, up=0.12,
                  cards=6, card=0.75, spread=0.5, lod_card=2.59, lod_keep=0.73, bark="bark_plane", leaves="leaves_plane"),
    # honey locust: a vase of limbs spreading wide and flat in layers; fine, airy leaflets
    "locust": dict(trunk=2.9, r=0.15, limbs=5, angle0=46, limb=3.4, angle=[50, 55, 58], kids=[3, 3, 2],
                   kid_from=0.3, shrink=0.6, rshrink=0.55, depth=3, wiggle=0.3, up=0.05,
                   cards=4, card=0.65, spread=0.55, lod_card=2.36, lod_keep=0.89, bark="bark_brown", leaves="leaves_locust"),
    # callery pear: a leader and tight, upright limbs; a dense, narrow oval
    "pear": dict(trunk=2.4, r=0.12, limbs=4, angle0=22, limb=2.6, angle=[28, 32, 35], kids=[3, 3, 3],
                 kid_from=0.3, shrink=0.6, rshrink=0.55, depth=3, wiggle=0.2, up=0.25, leader=True,
                 cards=5, card=0.55, spread=0.38, lod_card=2.54, lod_keep=0.71, bark="bark_brown", leaves="leaves_pear"),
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
        p.box(yel, (0, y, 0.86), (1.96, 0.02, 0.36))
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
def plazaplanter():
    """a raised planter 3.0 x 1.6 m, 0.5 m high: granite walls with a wide seat edge, soil,
    clipped shrubs (a young tree is planted in its middle by streets.gd)"""
    reset()
    gran = mat("plazagranite", (0.62, 0.6, 0.57), 0.7)
    soil = mat("plazasoil", (0.16, 0.12, 0.08), 1.0)
    shrub = mat("plazashrub", (0.12, 0.24, 0.08), 0.9)
    p = Part()
    L, D, H = 3.0, 1.6, 0.5
    for y in (-D / 2 + 0.15, D / 2 - 0.15):
        p.box(gran, (0, y, H / 2), (L, 0.3, H))
    for x in (-L / 2 + 0.15, L / 2 - 0.15):
        p.box(gran, (x, 0, H / 2), (0.3, D - 0.6, H))
    p.box(soil, (0, 0, H - 0.08), (L - 0.6, D - 0.6, 0.04))
    # Two drifts of low foliage wrap the tree well. Tapered blades rise
    # through the leaves, staying inside the granite seat edge.
    shrub2 = mat("plazashrub2", (0.16, 0.3, 0.1), 0.9)
    import random
    rnd = random.Random(11)
    for side in (-1, 1):
        for i in range(12):
            x = side * (0.29 + 0.15*(i//2))
            y = (1 if i%2 else -1)*rnd.uniform(.13, .24)
            h = rnd.uniform(.14, .29)
            vs = bmesh.ops.create_icosphere(p.bm, subdivisions=1, radius=1)["verts"]
            for v in vs:
                v.co = (x + v.co.x*.235, y + v.co.y*.265, .43+h*(.81+v.co.z))
            for f in {f for v in vs for f in v.link_faces}:
                f.material_index = p.mi(shrub2 if (i//3+side)%3 else shrub)
        for x, y in ((.53, .16), (.93, -.17), (.76, .02)):
            for j in range(13):
                angle = j*2.4
                dx, dy = math.cos(angle), math.sin(angle)
                h = rnd.uniform(.48, .84)
                r = rnd.uniform(.12, .31)
                a = p.bm.verts.new((side*x, y, .46))
                b = p.bm.verts.new((side*x+dx*r*.29-dy*.037, y+dy*r*.29+dx*.037, .46+h*.65))
                c = p.bm.verts.new((side*x+dx*r, y+dy*r, .46+h))
                d = p.bm.verts.new((side*x+dx*r*.29+dy*.037, y+dy*r*.29-dx*.037, .46+h*.65))
                for tri in ((a,b,c),(a,c,d),(a,d,b),(b,d,c)):
                    p.bm.faces.new(tri).material_index = p.mi(shrub if j%3 else shrub2)
    p.save("plazaplanter", smooth={"plazashrub", "plazashrub2"})


def granitebench():
    reset()
    gran = mat("plazagranite", (0.62, 0.6, 0.57), 0.7)
    p = Part()
    p.box(gran, (0, 0, 0.42), (2.0, 0.55, 0.08))
    for x in (-0.75, 0.75):
        p.box(gran, (x, 0, 0.19), (0.3, 0.5, 0.38))
    p.save("granitebench")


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
    return (mat("shedgreen", (0.07, 0.17, 0.1), 0.75), mat("shedpipe", (0.42, 0.43, 0.42), 0.45, 0.7),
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
    for x in (-L / 2 + 0.76, 0.0, L / 2 - 0.76):                     # joists across
        p.box(wood, (x, 0, Z - 0.17), (0.08, D, 0.14))
    p.box(soffit, (0, 0, Z - 0.09), (L, D, 0.02))                    # the soffit, seen from the walk
    p.box(wood, (0, 0, Z), (L, D, 0.16))                             # deck
    p.box(green, (0, D / 2 - 0.03, Z + 0.55), (L, 0.05, 1.1))       # parapet on the street side
    p.box(green, (0, D / 2 - 0.03, Z - 0.1), (L, 0.06, 0.2))        # fascia over the beam
    p.box(pipe, (0, D / 2 - 0.03, Z + 1.13), (L, 0.09, 0.06))       # the parapet's cap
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
        grown_tree("tree_" + spn, 7 + len(spn), sp)
        # a young tree of the same kind: smaller, thinner, a level less
        y = dict(sp)
        y.update(trunk=sp["trunk"] * 1.0, r=sp["r"] * 0.55, limb=sp["limb"] * 0.6, depth=2, cards=sp["cards"] + 1)
        grown_tree("tree_%s_y" % spn, 31 + len(spn), y)

def park_garden():
    """Winter silhouettes. One metre of clipped border, a fir and a cast iron lantern."""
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

    reset()
    p = Part()
    yew = mat("yew", (.042, .082, .026))
    tip = mat("yew_tips", (.084, .139, .041))
    ochre = mat("seedheads", (.43, .22, .069))
    p.box(yew, (0, 0, .37), (1.04, .82, .74))
    for i in range(14):
        x, y = rng.uniform(-.45, .45), rng.uniform(-.34, .34)
        vs = bmesh.ops.create_icosphere(p.bm, subdivisions=1, radius=.25)["verts"]
        for v in vs:
            v.co = (x + v.co.x, y + v.co.y, .69 + v.co.z*.75)
        for f in {f for v in vs for f in v.link_faces}:
            f.material_index = p.mi(tip if i % 3 else yew)
        p.cyl(ochre, (x, .67 + rng.uniform(-.13, .13), .28), .12, rng.uniform(.43, .77), 5, r2=.18)
    p.save("park_border")

    reset()
    p = Part()
    iron = mat("garden_iron", (.034, .044, .041), .48, .6)
    glass = mat("garden_glass", (.95, .75, .46))
    p.cyl(iron, (0,0,.31), .18, .62, r2=.115)
    p.cyl(iron, (0,0,1.8), .09, 2.5, r2=.052)
    for h, r in [(.61,.15), (2.87,.10), (3,.17), (3.56,.29)]:
        p.cyl(iron, (0,0,h), r, .075)
    p.cyl(glass, (0,0,3.28), .15, .52, 6, r2=.25)
    p.cyl(iron, (0,0,3.71), .29, .26, 6, r2=.043)
    p.cyl(iron, (0,0,3.89), .05, .12)
    p.save("park_lantern")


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
            p.bm.faces.new([a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j]]).material_index = k
    p.bm.faces.new(rings[-1]).material_index = k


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


def medianbed():
    """2.2 m of a median's planting (x along it, 0.8 m wide): a clipped hedge with a broken top and two drifts of flowers"""
    import random
    rng = random.Random(11)
    reset()
    p = Part()
    hedge = [mat("plazashrub", (0.03, 0.07, 0.02)), mat("plazashrub2", (0.05, 0.1, 0.03))]
    blooms = [mat("bloom_red", (0.55, 0.05, 0.05), 0.8), mat("bloom_gold", (0.78, 0.45, 0.05), 0.8)]
    for i in range(5):
        x = -0.88 + i * 0.44
        vs = bmesh.ops.create_icosphere(p.bm, subdivisions=1, radius=0.33)["verts"]
        h = rng.uniform(0.9, 1.15)
        for v in vs:
            v.co = (x + v.co.x * 1.05, v.co.y * 0.8 + rng.uniform(-0.03, 0.03), 0.28 + v.co.z * h)
        for f in {f for v in vs for f in v.link_faces}:
            f.material_index = p.mi(hedge[1 if f.normal.z > 0.5 else 0])
    for side in (-1, 1):
        for i in range(7):
            x, y = -0.96 + i * 0.32 + rng.uniform(-0.06, 0.06), side * rng.uniform(0.33, 0.4)
            p.cyl(blooms[0 if side < 0 else 1], (x, y, 0.16), 0.05, 0.2 + rng.uniform(0, 0.07), 5, r2=0.13)
    p.save("medianbed", smooth=("plazashrub", "plazashrub2"))


def mediannose():
    """where a median meets a junction (its end at -x): a yellow keep-right board on a post, and two reflector posts"""
    reset()
    p = Part()
    steel = mat("steel", (0.42, 0.43, 0.44), 0.4, 0.7)
    yellow = mat("boardyellow", (0.85, 0.6, 0.03), 0.5)
    black = mat("signblack", (0.02, 0.02, 0.02), 0.5)
    p.cyl(steel, (0, 0, 0.95), 0.035, 1.9, 6)
    p.box(yellow, (-0.045, 0, 1.45), (0.02, 0.42, 0.86))
    for i in range(3):
        p.box(black, (-0.058, 0, 1.2 + i * 0.25), (0.012, 0.5, 0.07), rx=0.7)
    for y in (-0.2, 0.2):
        p.cyl(yellow, (-0.32, y, 0.4), 0.04, 0.8, 6)
    p.save("mediannose")


def cafeset():
    """A plaza's cafe table: a round steel table, four folding chairs askew, and a square market umbrella 2.6 m across"""
    import random
    from mathutils import Matrix
    rng = random.Random(5)
    reset()
    p = Part()
    red = mat("cafe_red", (0.42, 0.035, 0.03), 0.45, 0.2)
    steel = mat("cafe_steel", (0.25, 0.26, 0.27), 0.45, 0.5)
    cloth = mat("umbrella", (0.75, 0.68, 0.52), 0.85)
    under = mat("umbrella_edge", (0.4, 0.05, 0.05), 0.85)
    p.cyl(steel, (0, 0, 0.72), 0.36, 0.03, 12)
    p.cyl(steel, (0, 0, 0.03), 0.3, 0.06, 10)
    p.cyl(steel, (0, 0, 1.3), 0.024, 2.6, 6)
    for i in range(4):
        old = set(p.bm.verts)
        p.box(red, (0, 0, 0.45), (0.38, 0.38, 0.025))
        p.box(red, (0, 0.19, 0.72), (0.38, 0.02, 0.2))
        for sx in (-0.17, 0.17):
            p.box(red, (sx, 0.0, 0.23), (0.02, 0.5, 0.02), rx=0.75)
            p.box(red, (sx, 0.02, 0.42), (0.02, 0.86, 0.02), rx=2.2)
        vs = [v for v in p.bm.verts if v not in old]
        a = i * math.pi / 2 + rng.uniform(-0.35, 0.35)
        d = rng.uniform(0.66, 0.8)
        bmesh.ops.transform(p.bm, matrix=Matrix.Translation((-math.sin(a) * d, math.cos(a) * d, 0)) @ Matrix.Rotation(a, 4, "Z"), verts=vs)
    # the canopy: four sagging panels, a valance under the edge, and their underside
    r, z0, z1 = 1.3, 2.2, 2.62
    rim = []
    for k in range(4):
        a = math.pi / 4 + k * math.pi / 2
        b = a + math.pi / 2
        c0 = (math.cos(a) * r * 1.414, math.sin(a) * r * 1.414)
        c1 = (math.cos(b) * r * 1.414, math.sin(b) * r * 1.414)
        rim += [c0, ((c0[0] + c1[0]) * 0.485, (c0[1] + c1[1]) * 0.485)]
    for lift, flip in ((0.0, False), (-0.02, True)):
        top = p.bm.verts.new((0, 0, z1 + lift))
        ring = [p.bm.verts.new((x, y, z0 + lift + (0.035 if i % 2 else 0))) for i, (x, y) in enumerate(rim)]
        for i in range(8):
            t = [ring[i], ring[(i + 1) % 8], top]
            p.bm.faces.new(list(reversed(t)) if flip else t).material_index = p.mi(cloth)
    for i in range(8):
        (x0, y0), (x1, y1) = rim[i], rim[(i + 1) % 8]
        for s in (1.0, 0.992):
            q = [p.bm.verts.new((x * s, y * s, z)) for x, y, z in ((x0, y0, z0 - 0.17), (x1, y1, z0 - 0.17), (x1, y1, z0 + 0.03), (x0, y0, z0 + 0.03))]
            p.bm.faces.new(q if s == 1.0 else list(reversed(q))).material_index = p.mi(under)
    p.save("cafeset", recalc=False)


def treetub():
    """a plaza's tree tub: a round precast bowl 1.7 m across with a seat edge, soil and low planting (the tree is its own part)"""
    import random
    rng = random.Random(3)
    reset()
    p = Part()
    stone = mat("plazagranite", (0.5, 0.49, 0.47), 0.7)
    soil = mat("soil", (0.06, 0.045, 0.03), 0.95)
    leaf = [mat("plazashrub", (0.03, 0.07, 0.02)), mat("plazashrub2", (0.05, 0.1, 0.03))]
    lathe(p, stone, [(0.66, 0.0), (0.72, 0.06), (0.8, 0.44), (0.88, 0.5), (0.88, 0.58), (0.7, 0.58), (0.7, 0.5)], 16)
    p.cyl(soil, (0, 0, 0.5), 0.71, 0.04, 16)
    for i in range(6):
        a = i * math.tau / 6 + rng.uniform(-0.2, 0.2)
        vs = bmesh.ops.create_icosphere(p.bm, subdivisions=1, radius=0.21)["verts"]
        for v in vs:
            v.co = (math.cos(a) * 0.44 + v.co.x, math.sin(a) * 0.44 + v.co.y, 0.6 + v.co.z * 0.8)
        for f in {f for v in vs for f in v.link_faces}:
            f.material_index = p.mi(leaf[i % 2])
    p.save("treetub", smooth=("plazagranite", "plazashrub", "plazashrub2"))


def bikedock():
    """Six bays of a bike share dock (x along the kerb, 4.8 m): a steel rail, a post a bay, four blue bicycles in, and the pay post"""
    reset()
    p = Part()
    rail = mat("dock_rail", (0.2, 0.21, 0.22), 0.5, 0.4)
    blue = mat("dock_blue", (0.02, 0.1, 0.42), 0.4, 0.2)
    tyre = mat("rubber", (0.02, 0.02, 0.02), 0.9)
    rim = mat("dock_rim", (0.4, 0.41, 0.42), 0.4, 0.6)
    dark = mat("dock_dark", (0.05, 0.05, 0.06), 0.5)
    p.box(rail, (0, 0.72, 0.04), (4.8, 0.34, 0.08))
    for i in range(6):
        x = -2.0 + i * 0.8
        p.box(rail, (x, 0.72, 0.42), (0.12, 0.2, 0.72))
        p.box(blue, (x, 0.62, 0.72), (0.13, 0.03, 0.14))
        if i in (1, 4):
            continue
        for y in (0.42, -0.66):
            ring(p, tyre, (x, y, 0.33), 0.31, 0.022, 12)
        # a step-through frame of fat tubes: head to cranks to saddle, stays to the rear hub, the fork
        _tube(p, blue, [(x, 0.24, 0.82), (x, 0.12, 0.5), (x, -0.16, 0.34)], 0.045, 0.045, 6)
        _tube(p, blue, [(x, -0.14, 0.32), (x, -0.32, 0.86)], 0.03, 0.026, 6)
        _tube(p, blue, [(x + 0.03, -0.16, 0.32), (x + 0.03, -0.66, 0.33), (x + 0.02, -0.28, 0.72)], 0.018, 0.018, 4)
        _tube(p, blue, [(x + 0.03, 0.42, 0.33), (x, 0.24, 0.84), (x, 0.19, 1.04)], 0.026, 0.022, 5)
        # the guards over both wheels, the saddle, the bars and the basket
        for y, a0, a1 in ((-0.66, 0.5, 3.0), (0.42, 0.3, 2.2)):
            arc = [(y + math.cos(a0 + (a1 - a0) * k / 5) * 0.37, 0.33 + math.sin(a0 + (a1 - a0) * k / 5) * 0.37) for k in range(6)]
            for (y0, z0), (y1, z1) in zip(arc, arc[1:]):
                q = [p.bm.verts.new((x + s * 0.045, yy, zz)) for s, yy, zz in ((-1, y0, z0), (1, y0, z0), (1, y1, z1), (-1, y1, z1))]
                p.bm.faces.new(q).material_index = p.mi(blue)
                p.bm.faces.new([p.bm.verts.new(v.co - v.co.normalized() * 0.004) for v in reversed(q)]).material_index = p.mi(blue)
        p.box(dark, (x, -0.36, 0.9), (0.15, 0.26, 0.05))
        _tube(p, dark, [(x - 0.27, 0.1, 1.1), (x, 0.2, 1.05), (x + 0.27, 0.1, 1.1)], 0.018, 0.018, 5)
        p.box(blue, (x, 0.42, 0.95), (0.28, 0.24, 0.17))
    p.box(rail, (2.75, 0.72, 0.75), (0.42, 0.24, 1.5))
    p.box(blue, (2.75, 0.72, 1.75), (0.5, 0.1, 0.55))
    p.save("bikedock")


def infokiosk():
    """a slim information kiosk 2.9 m high (x along the kerb): a dark frame, a lit screen on both broad sides, a tablet at the end"""
    reset()
    p = Part()
    case = mat("kiosk_case", (0.1, 0.11, 0.12), 0.35, 0.5)
    screen = mat("kioskscreen", (0.35, 0.55, 0.7), 0.2)
    p.box(case, (0, 0, 0.06), (1.0, 0.36, 0.12))
    p.box(case, (0, 0, 1.5), (0.9, 0.26, 2.8))
    for s in (-1, 1):
        p.box(screen, (0, s * 0.134, 1.85), (0.76, 0.01, 1.6))
    p.box(screen, (0.455, 0, 1.25), (0.012, 0.18, 0.28))
    p.save("infokiosk")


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


park_garden()
bench(); signal(); namepost(); newsboxes(); oneway(); noparking(); busstop(); sign(); shelter(); bollard(); fountain(); subway(); post(); meter(); planter(); pile(); boat(); cleat(); treepit(); tactile(); kerbramp(); wirebin(); can(); mailbox(); firealarm(); standpipe(); ferry(); terminal(); drain(); cone(); barrier(); bikerack(); shed_bay(); shed_end(); foodcart(); newsstand(); chainlink(); cellardoor(); ventgrate(); utilitycover(); tyre(); pallet(); shopcart(); rubble(); plazaplanter(); granitebench(); sculptures(); weeds(); grassmat(); mattress(); tyrepile(); slab(); street_trees()
lamp_tall(); medianbed(); mediannose(); cafeset(); treetub(); bikedock(); infokiosk(); steamstack(); bagpile(); splitrail()
print("KIT done ->", OUT)
