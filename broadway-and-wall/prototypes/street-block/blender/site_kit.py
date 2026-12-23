# Broadway & Wall -- the job-site kit (world.gd _job_site), built in Blender.
#
#   digger_base/_top  a 30 t tracked excavator: its tracks, and what turns on them (body, cab, boom, bucket)
#   site_trailer   a site office: a 9.8 x 2.6 m box on blocks, windows, a door and steps
#   site_dumpster  a 30-yard roll-off: tapered steel box, ribs, an open top with debris in it
#
#   crane_*        the cranes in pieces, put together and moved by godot/sites.gd: 3 m of mast, the two heads (flat
#                  arm, and the short-tailed one whose arm tilts), 5 m of each arm, trolley, hook, ties, loads
#   truck_*        the truck crane for low jobs: carrier, turning house, one length of its boom
#   site_*         workers, stacks, a dump truck, a pump and its placing boom, a hoist, the topping-out tree
#
# One mesh each, coloured by vertex colour, so sites.gd draws them all with one MultiMesh material.
# Frame: Blender's (z up), metres; each faces +y, origin on the ground at its centre. An arm, a tie or a
# boom starts at its origin and runs along +y.
#
#   blender -b --python blender/site_kit.py        -> assets/kit/site_*.glb
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "assets", "kit")
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)


class Part:
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")

    def _paint(self, faces, rgba):
        for f in faces:
            for l in f.loops:
                l[self.col] = rgba

    def box(self, c, s, rgba, taper=1.0, rot=None):
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        vs = r["verts"]
        for v in vs:
            k = taper if v.co.z > 0 else 1.0
            v.co = Vector((v.co.x * s[0] * k, v.co.y * s[1] * k, v.co.z * s[2]))
            if rot is not None:
                v.co = rot @ v.co
            v.co += Vector(c)
        self._paint(list({f for v in vs for f in v.link_faces}), rgba)

    def bar(self, a, b, t, rgba, t2=None):
        a = Vector(a); b = Vector(b)
        d = b - a
        L = d.length
        z = d / L
        x = z.cross(Vector((0, 0, 1)))
        if x.length < 1e-3:
            x = Vector((1, 0, 0))
        x.normalize()
        y = z.cross(x)
        rot = Matrix((x, y, z)).transposed()
        self.box((a + b) / 2, (t, t2 or t, L), rgba, rot=rot)

    def cyl(self, c, r, h, rgba, axis="z", seg=10, r2=None):
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h)
        rot = Matrix.Identity(3)
        if axis == "x":
            rot = Matrix.Rotation(math.pi / 2, 3, "Y")
        elif axis == "y":
            rot = Matrix.Rotation(-math.pi / 2, 3, "X")
        for v in res["verts"]:
            v.co = rot @ v.co + Vector(c)
        self._paint(list({f for v in res["verts"] for f in v.link_faces}), rgba)

    def export(self, name):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me)
        me.color_attributes.active_color_name = "Col"
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        for p in me.polygons:
            p.use_smooth = False
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        mat = bpy.data.materials.get("site") or bpy.data.materials.new("site")
        me.materials.append(mat)
        for o in bpy.context.scene.objects:
            o.select_set(o == ob)
        bpy.context.view_layer.objects.active = ob
        path = os.path.join(OUT, name + ".glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True,
                                  export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True,
                                  export_normals=True, export_materials="PLACEHOLDER", export_yup=True, export_apply=True)
        bpy.data.objects.remove(ob)
        print("SITE wrote", path, len(me.polygons), "faces")


YEL = (0.78, 0.55, 0.06, 1.0)
DK = (0.05, 0.05, 0.05, 1.0)
STEEL = (0.32, 0.33, 0.34, 1.0)
GLASS = (0.06, 0.08, 0.1, 1.0)
WHITE = (0.78, 0.78, 0.74, 1.0)


def digger():
    p = Part()
    for x in (-1.15, 1.15):   # tracks: the shoe belt, the frame inside it
        p.box((x, 0, 0.45), (0.6, 4.4, 0.9), DK)
        p.box((x * 0.8, 0, 0.55), (0.35, 3.4, 0.5), STEEL)
    p.box((0, 0, 1.05), (1.6, 1.6, 0.3), DK)                      # the slewing ring
    p.export("digger_base")
    p = Part()
    p.box((0, -0.3, 1.65), (2.6, 3.0, 0.95), YEL)                # the upper body
    p.box((0, -1.85, 1.7), (2.6, 0.7, 1.05), (0.55, 0.42, 0.08, 1.0))   # the counterweight
    p.box((-0.75, 0.75, 2.75), (0.95, 1.0, 1.3), YEL)            # the cab
    p.box((-0.75, 1.26, 2.8), (0.85, 0.02, 1.0), GLASS)
    p.box((-1.23, 0.75, 2.85), (0.02, 0.85, 0.9), GLASS)
    p.box((0.7, -0.6, 2.25), (0.15, 0.15, 0.5), DK)             # the exhaust
    # boom up and out, the stick down, the bucket curled under
    p.bar((0.35, 0.9, 1.9), (0.35, 3.6, 4.4), 0.45, YEL, 0.6)
    p.bar((0.35, 3.6, 4.4), (0.35, 5.6, 4.6), 0.45, YEL, 0.55)
    p.bar((0.35, 5.6, 4.6), (0.35, 6.3, 1.4), 0.32, YEL, 0.4)
    p.bar((0.35, 1.4, 1.6), (0.35, 3.2, 3.6), 0.14, STEEL)       # the boom ram
    p.box((0.35, 6.3, 0.9), (1.1, 0.9, 0.8), DK, taper=1.15)     # the bucket
    for x in (-0.4, -0.13, 0.13, 0.4):
        p.box((0.35 + x, 6.75, 0.55), (0.08, 0.25, 0.12), STEEL)  # teeth
    p.export("digger_top")


def trailer():
    p = Part()
    L, W, H = 9.8, 2.6, 2.6
    for y in (-3.5, 0.0, 3.5):
        for x in (-0.9, 0.9):
            p.box((x, y, 0.25), (0.4, 0.4, 0.5), (0.4, 0.38, 0.36, 1.0))   # cribbing blocks
    p.box((0, 0, 0.5 + H / 2), (W, L, H), WHITE)
    p.box((0, 0, 0.5 + H + 0.05), (W + 0.06, L + 0.06, 0.1), (0.6, 0.6, 0.58, 1.0))
    for y in (-3.6, -1.4, 2.2, 3.9):
        p.box((W / 2 + 0.01, y, 2.0), (0.02, 1.2, 0.9), GLASS)     # windows on the street side
    p.box((W / 2 + 0.01, 0.6, 1.5), (0.02, 0.9, 2.0), (0.3, 0.32, 0.36, 1.0))   # the door
    for k in range(3):   # the steps and their landing
        p.box((W / 2 + 0.45 + k * 0.28, 0.6, 0.12 + k * 0.17), (0.3, 1.1, 0.24 + k * 0.34), STEEL)
    p.bar((W / 2 + 1.25, 0.05, 0.2), (W / 2 + 0.55, 0.05, 1.5), 0.04, DK)
    p.bar((W / 2 + 1.25, 1.15, 0.2), (W / 2 + 0.55, 1.15, 1.5), 0.04, DK)
    p.box((0, -L / 2 + 0.3, 3.0), (0.8, 0.5, 0.45), (0.55, 0.56, 0.56, 1.0))   # an air conditioner
    p.export("site_trailer")


def dumpster():
    p = Part()
    L, W, H = 6.1, 2.4, 1.5
    C = (0.12, 0.3, 0.5, 1.0)
    p.box((0, 0, 0.12), (W * 0.9, L, 0.24), DK)                  # the rails it rolls on
    p.box((0, 0, 0.3), (W - 0.1, L - 0.1, 0.12), C)             # the floor
    for s in (-1, 1):                                            # the sides, flared out at the top
        p.box((s * (W / 2 - 0.05), 0, 0.3 + H / 2), (0.08, L, H), C)
        for y in (-2.4, -1.2, 0.0, 1.2, 2.4):
            p.box((s * (W / 2 + 0.02), y, 0.3 + H / 2), (0.1, 0.12, H), (0.09, 0.24, 0.42, 1.0))   # ribs
    for s in (-1, 1):
        p.box((0, s * (L / 2 - 0.05), 0.3 + H / 2), (W, 0.08, H), C)
    p.box((0, L / 2 + 0.04, 0.6), (0.5, 0.06, 0.25), DK)        # the hook bar
    # debris: broken board, a door, rubble bags, a pallet
    p.box((0.3, -1.2, 1.2), (1.2, 2.2, 0.6), (0.45, 0.4, 0.34, 1.0))
    p.box((-0.4, 0.8, 1.3), (0.9, 1.8, 0.75), (0.5, 0.36, 0.22, 1.0))
    p.bar((-0.6, -2.4, 1.1), (0.5, 1.9, 1.95), 0.06, (0.55, 0.42, 0.28, 1.0), 0.25)
    p.box((0.5, 2.1, 1.25), (0.9, 0.9, 0.6), (0.8, 0.8, 0.78, 1.0))
    p.export("site_dumpster")


Y = (0.93, 0.68, 0.08, 1.0)      # crane yellow
CW = (0.5, 0.5, 0.48, 1.0)       # ballast concrete
WH = (0.85, 0.85, 0.82, 1.0)
RED = (0.6, 0.06, 0.04, 1.0)
OXIDE = (0.36, 0.09, 0.045, 1.0) # primer, as the frame's steel
WOOD = (0.5, 0.33, 0.16, 1.0)
VEST = (0.95, 0.32, 0.03, 1.0)
LIME = (0.6, 0.85, 0.08, 1.0)


def lattice(p, y0, y1, w, h, t, bays, rgba, z=0.0, tri=False):
    """A boom from y0 to y1, w wide and h deep above z: chords and zig-zag diagonals."""
    ch = [(-w / 2, z), (w / 2, z), (0, z + h)] if tri else [(-w / 2, z), (w / 2, z), (w / 2, z + h), (-w / 2, z + h)]
    for (x, zz) in ch:
        p.bar((x, y0, zz), (x, y1, zz), t * 1.7, rgba)
    for k in range(bays):
        a = y0 + (y1 - y0) * k / bays
        b = y0 + (y1 - y0) * (k + 1) / bays
        for i in range(len(ch)):
            (x0, z0), (x1, z1) = ch[i], ch[(i + 1) % len(ch)]
            m = (a + b) / 2
            p.bar((x0, a, z0), (x1, m, z1), t, rgba)
            p.bar((x1, m, z1), (x0, b, z0), t, rgba)


def rail(p, x, y0, y1, z):
    for h in (0.55, 1.1):
        p.bar((x, y0, z + h), (x, y1, z + h), 0.05, Y)
    n = max(1, int((y1 - y0) / 1.6))
    for k in range(n + 1):
        y = y0 + (y1 - y0) * k / n
        p.bar((x, y, z), (x, y, z + 1.1), 0.05, Y)


def cranes():
    # 3 m of mast, 2 m square: corner posts with their pins, a zig-zag a side, the ladder and its landing
    m = Part()
    cs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for (x, y) in cs:
        m.box((x, y, 1.5), (0.18, 0.18, 3.0), Y)
        m.box((x, y, 0.1), (0.28, 0.28, 0.2), Y)
    for i in range(4):
        (x0, y0), (x1, y1) = cs[i], cs[(i + 1) % 4]
        m.bar((x0, y0, 0.08), (x1, y1, 0.08), 0.1, Y)
        m.bar((x0, y0, 0.08), (x1, y1, 1.5), 0.09, Y)
        m.bar((x1, y1, 1.5), (x0, y0, 2.95), 0.09, Y)
    for x in (-0.2, 0.2):
        m.bar((x, 0.55, 0), (x, 0.55, 3.0), 0.05, STEEL)
    for k in range(8):
        m.bar((-0.2, 0.55, 0.2 + k * 0.375), (0.2, 0.55, 0.2 + k * 0.375), 0.035, STEEL)
    m.box((0, -0.3, 0.12), (1.7, 1.2, 0.05), STEEL)
    m.export("crane_mast")

    # the frame that ties a mast back to the building: a collar and two struts, 1 m out along +y
    m = Part()
    for s in (-1, 1):
        m.box((s * 1.2, 0, 0), (0.22, 2.6, 0.3), STEEL)
        m.box((0, s * 1.2, 0), (2.6, 0.22, 0.3), STEEL)
    m.export("crane_collar")

    def base(p):
        p.cyl((0, 0, 0.12), 1.35, 0.24, DK, seg=16)
        p.box((0, 0, 0.7), (2.3, 2.3, 0.95), Y)
        # the cab, hung on the side: glass front, side and foot
        p.box((1.85, 1.0, 0.95), (1.3, 1.9, 2.1), WH)
        p.box((1.85, 1.98, 1.1), (1.15, 0.05, 1.55), GLASS)
        p.box((2.52, 1.2, 1.25), (0.05, 1.35, 1.1), GLASS)
        p.box((1.85, 1.0, 2.05), (1.45, 2.05, 0.1), DK)

    # the head with a flat arm: tower top, counter-arm with its walk, winch and ballast
    p = Part()
    base(p)
    top = (0, 0, 7.6)
    for (x, y) in cs:
        p.bar((x, y, 1.1), (x * 0.15, y * 0.15, 7.6), 0.2, Y)
    for z, k in ((2.8, 0.78), (4.6, 0.55), (6.2, 0.33)):
        for i in range(4):
            (x0, y0), (x1, y1) = cs[i], cs[(i + 1) % 4]
            p.bar((x0 * k, y0 * k, z), (x1 * k, y1 * k, z), 0.09, Y)
    p.box((0, 0, 7.7), (0.6, 0.6, 0.35), DK)
    lattice(p, -11.0, -1.0, 1.7, 0.9, 0.08, 5, Y, z=0.75)
    p.box((0, -5.8, 1.7), (1.5, 9.6, 0.07), STEEL)
    for x in (-0.8, 0.8):
        rail(p, x, -10.6, -1.4, 1.7)
    p.box((0, -5.4, 2.3), (1.1, 1.5, 1.1), DK)
    p.cyl((0, -4.2, 2.15), 0.42, 1.1, STEEL, axis="x")
    for k in range(3):
        p.box((0, -9.0 - k * 0.72, 0.35), (2.3, 0.66, 2.3), CW)
    for x in (-0.5, 0.5):
        p.bar((x * 0.3, 0, 7.6), (x, -10.4, 1.75), 0.08, DK)
    p.export("crane_head")
    p = Part()
    lattice(p, 0, 5.0, 1.3, 1.25, 0.07, 3, Y, tri=True)
    p.export("crane_jib")
    p = Part()
    p.box((0, 0.35, 0.35), (1.3, 0.7, 0.4), Y)
    p.bar((-0.6, 0, 0), (0, 0.1, 1.25), 0.1, Y)
    p.bar((0.6, 0, 0), (0, 0.1, 1.25), 0.1, Y)
    p.box((0, 0.72, 0.4), (0.25, 0.1, 0.25), RED)
    p.export("crane_jibend")
    p = Part()
    p.box((0, 0, -0.18), (1.5, 1.5, 0.2), DK)
    for x in (-0.62, 0.62):
        for y in (-0.55, 0.55):
            p.cyl((x, y, -0.02), 0.16, 0.12, STEEL, axis="x", seg=8)
    p.export("crane_trolley")

    # the head whose arm tilts: a short deck behind (the ballast 6 m back), an A-frame leaning over it
    p = Part()
    base(p)
    p.box((0, -3.2, 1.2), (2.4, 5.6, 0.3), Y)
    p.box((0, -3.6, 1.95), (1.7, 2.1, 1.2), DK)
    p.cyl((0, -1.9, 1.85), 0.5, 1.5, STEEL, axis="x")
    for k in range(2):
        p.box((0, -5.3 - k * 0.75, 1.15), (2.9, 0.7, 2.3), CW)
    for x in (-1.25, 1.25):
        rail(p, x, -4.8, -0.6, 1.35)
    for x in (-0.95, 0.95):
        p.bar((x, 0.6, 1.2), (x * 0.45, -2.6, 9.2), 0.24, Y)
        p.bar((x, -4.4, 1.35), (x * 0.45, -2.6, 9.2), 0.18, Y)
        p.bar((x * 0.75, -0.95, 5.1), (x * 0.75, -3.6, 5.1), 0.1, Y)
    for z in (3.4, 6.4):
        p.bar((-0.8, 0.6 - (z - 1.2) * 0.4, z), (0.8, 0.6 - (z - 1.2) * 0.4, z), 0.1, Y)
    p.cyl((0, -2.6, 9.3), 0.35, 1.1, DK, axis="x")
    p.export("crane_luffer")
    p = Part()
    lattice(p, 0, 5.0, 1.25, 1.25, 0.075, 3, Y, z=-0.62)
    p.export("crane_boom")
    p = Part()      # the arm's narrowing last piece, with its sheave
    for sx in (-1, 1):
        for sz in (-1, 1):
            p.bar((sx * 0.62, 0, sz * 0.62), (sx * 0.2, 2.6, sz * 0.2), 0.12, Y)
            p.bar((sx * 0.62, 0, sz * 0.62), (-sx * 0.42, 1.25, sz * 0.42), 0.07, Y)
    p.cyl((0, 2.6, 0), 0.36, 0.3, DK, axis="x", seg=14)
    p.export("crane_boomend")

    p = Part()
    p.box((0, 0, -0.5), (0.75, 0.42, 0.8), Y)
    p.box((0, 0, -0.5), (0.8, 0.2, 0.84), DK)
    p.cyl((0, 0, -1.05), 0.09, 0.4, STEEL, seg=8)
    p.bar((0, 0, -1.2), (0.16, 0, -1.38), 0.09, STEEL)
    p.bar((0.16, 0, -1.38), (-0.1, 0, -1.5), 0.09, STEEL)
    p.export("crane_hook")
    p = Part()      # 1 m of rope or tie, scaled to length
    p.box((0, 0.5, 0), (1.0, 1.0, 1.0), DK)
    p.export("crane_rope")

    # what hangs on the hook: a lift of beams, a facade panel, a skip of concrete. The hook is at the origin
    def slings(p, x, y, z):
        for sx in (-1, 1):
            for sy in (-1, 1):
                p.bar((0, 0, 0), (sx * x, sy * y, z), 0.05, DK)
    p = Part()
    slings(p, 0.3, 2.2, -2.2)
    for x in (-0.42, 0.0, 0.42):
        p.box((x, 0, -2.62), (0.32, 8.0, 0.05), OXIDE)
        p.box((x, 0, -2.25), (0.32, 8.0, 0.05), OXIDE)
        p.box((x, 0, -2.43), (0.05, 8.0, 0.35), OXIDE)
    p.export("load_steel")
    p = Part()
    slings(p, 0.05, 1.5, -1.8)
    p.box((0, 0, -3.55), (0.18, 3.6, 3.4), (0.62, 0.62, 0.6, 1.0))
    for y in (-0.9, 0.9):
        for s in (-1, 1):
            p.box((s * 0.1, y, -3.4), (0.02, 1.35, 2.2), GLASS)
    p.export("load_panel")
    p = Part()
    slings(p, 0.55, 0.55, -1.5)
    p.cyl((0, 0, -2.0), 0.8, 1.0, (0.1, 0.24, 0.5, 1.0), seg=12)
    p.cyl((0, 0, -2.85), 0.35, 0.7, (0.1, 0.24, 0.5, 1.0), seg=12, r2=0.8)
    p.cyl((0, 0, -1.52), 0.72, 0.06, CW, seg=12)
    p.export("load_skip")


def truck_crane():
    p = Part()
    p.box((0, 0, 1.15), (2.5, 11.5, 0.5), Y)
    p.box((0, 5.3, 1.75), (2.5, 1.9, 1.6), Y)
    p.box((0, 6.27, 2.1), (2.2, 0.04, 0.75), GLASS)
    for s in (-1, 1):
        p.box((s * 1.26, 5.4, 2.1), (0.03, 1.2, 0.65), GLASS)
        for y in (-4.6, -3.2, -0.4, 1.0, 3.9):
            p.cyl((s * 1.05, y, 0.55), 0.55, 0.4, DK, axis="x", seg=14)
        for y in (-5.4, 2.6):                                    # outriggers, down on their pads
            p.box((s * 1.9, y, 0.95), (1.6, 0.28, 0.26), Y)
            p.box((s * 2.6, y, 0.55), (0.2, 0.2, 0.9), STEEL)
            p.box((s * 2.6, y, 0.07), (0.8, 0.8, 0.14), WOOD)
    p.export("truck_base")
    p = Part()
    p.cyl((0, 0, 0.15), 1.0, 0.3, DK, seg=16)
    p.box((0, -0.6, 0.85), (2.3, 3.2, 1.1), Y)
    p.box((0, -2.5, 0.9), (2.6, 1.0, 1.3), CW)
    p.box((-1.0, 1.0, 1.2), (0.85, 1.7, 1.6), WH)
    p.box((-1.0, 1.87, 1.35), (0.75, 0.04, 1.1), GLASS)
    p.box((-1.44, 1.05, 1.4), (0.04, 1.3, 0.9), GLASS)
    p.export("truck_house")
    p = Part()      # one length of the boom, 1 m, scaled
    p.box((0, 0.5, 0), (1.0, 1.0, 1.0), Y)
    p.export("truck_boom")


def workers():
    """Three people at work, 1.8 m: walking, bent to it, and pointing the way."""
    skin = (0.45, 0.26, 0.16, 1.0)
    jean = (0.07, 0.1, 0.19, 1.0)
    def body(name, vest, hat, lean, arms, stride):
        p = Part()
        hip, chest = Vector((0, 0, 0.92)), Vector((0, math.sin(lean) * 0.55, 0.92 + math.cos(lean) * 0.55))
        for s in (-1, 1):
            foot = Vector((s * 0.12, s * stride, 0.08))
            p.bar(hip + Vector((s * 0.1, 0, 0)), foot, 0.17, jean)
            p.box(foot + Vector((0, 0.05, -0.02)), (0.13, 0.32, 0.12), DK)
        p.bar(hip - Vector((0, 0, 0.05)), chest + Vector((0, 0, 0.04)), 0.4, vest, 0.26)
        mid = hip.lerp(chest, 0.45)
        p.bar(mid, mid.lerp(chest, 0.2), 0.42, (0.9, 0.9, 0.8, 1.0), 0.28)
        for s, a in zip((-1, 1), arms):
            sh = chest + Vector((s * 0.25, 0, -0.05))
            el = sh + Vector(a[0]); ha = el + Vector(a[1])
            p.bar(sh, el, 0.12, vest); p.bar(el, ha, 0.1, skin)
        head = chest + Vector((0, 0.05 + lean * 0.1, 0.27))
        p.box(head, (0.19, 0.21, 0.24), skin)
        p.cyl(head + Vector((0, 0, 0.14)), 0.17, 0.16, hat, seg=10, r2=0.1)
        p.cyl(head + Vector((0, 0.04, 0.07)), 0.21, 0.03, hat, seg=10)
        p.export(name)
    body("site_worker_walk", VEST, WH, 0.06, (((0, 0.14, -0.26), (0, 0.16, -0.2)), ((0, -0.14, -0.26), (0, -0.02, -0.26))), 0.22)
    body("site_worker_bend", LIME, (0.9, 0.6, 0.05, 1.0), 0.95, (((0, 0.1, -0.3), (0.08, 0.1, -0.24)), ((0, 0.1, -0.3), (-0.08, 0.1, -0.24))), 0.08)
    body("site_worker_wave", VEST, (0.1, 0.25, 0.6, 1.0), 0.0, (((-0.18, 0.04, 0.2), (0.02, 0.02, 0.28)), ((0.05, 0, -0.28), (0, 0.1, -0.24))), 0.05)


def goods():
    p = Part()      # beams on timbers
    for y in (-2.4, 0, 2.4):
        p.box((0, y, 0.08), (2.0, 0.18, 0.16), WOOD)
    for k, z in ((4, 0.32), (3, 0.64)):
        for i in range(k):
            x = (i - (k - 1) / 2) * 0.45
            for dz in (-0.13, 0.13):
                p.box((x, 0, z + dz), (0.32, 7.0, 0.04), OXIDE)
            p.box((x, 0, z), (0.05, 7.0, 0.26), OXIDE)
    p.export("site_beams")
    p = Part()      # plywood and studs
    for i, (y, h) in enumerate(((-1.3, 0.8), (1.3, 0.55))):
        for x in (-0.45, 0.45):
            p.box((x, y, 0.06), (0.12, 2.3, 0.12), DK)
        p.box((0, y, 0.12 + h / 2), (1.25, 2.4, h), WOOD if i else (0.62, 0.46, 0.26, 1.0))
        for z in range(1, int(h / 0.14)):
            p.box((0, y, 0.12 + z * 0.14), (1.27, 2.42, 0.015), (0.3, 0.2, 0.1, 1.0))
    p.export("site_lumber")
    p = Part()      # pallets of block, one wrapped
    for i, c in enumerate((CW, (0.4, 0.16, 0.1, 1.0), (0.75, 0.78, 0.8, 1.0))):
        x = (i - 1) * 1.45
        p.box((x, 0, 0.08), (1.2, 1.2, 0.14), WOOD)
        for z in range(4):
            p.box((x, 0, 0.29 + z * 0.25), (1.1 - 0.02 * (z % 2), 1.1 - 0.02 * (z % 2), 0.235), c)
    p.export("site_pallets")
    p = Part()      # a portable toilet
    p.box((0, 0, 1.1), (1.1, 1.1, 2.1), (0.05, 0.22, 0.42, 1.0))
    p.box((0, 0, 2.2), (1.15, 1.15, 0.16), WH, taper=0.7)
    p.box((0, 0.56, 1.05), (0.8, 0.02, 1.8), (0.1, 0.32, 0.55, 1.0))
    p.export("site_toilet")


def vehicles():
    p = Part()      # a dump truck, loaded
    p.box((0, 0, 0.95), (1.2, 7.6, 0.3), DK)
    p.box((0, 3.0, 1.95), (2.4, 1.8, 2.0), (0.55, 0.06, 0.04, 1.0))
    p.box((0, 3.92, 2.3), (2.1, 0.04, 0.85), GLASS)
    p.box((0, 3.95, 1.3), (2.0, 0.1, 0.6), STEEL)
    for s in (-1, 1):
        p.box((s * 1.21, 3.2, 2.35), (0.03, 1.0, 0.75), GLASS)
        for y in (-2.9, -1.6, 2.9):
            p.cyl((s * 1.0, y, 0.52), 0.52, 0.42, DK, axis="x", seg=14)
        p.box((s * 1.2, -1.1, 2.0), (0.1, 5.4, 1.5), STEEL)
        for y in (-3.4, -2.2, -1.0, 0.2, 1.4):
            p.box((s * 1.27, y, 2.0), (0.08, 0.14, 1.5), DK)
    p.box((0, -3.8, 2.0), (2.4, 0.1, 1.5), STEEL)
    p.box((0, 1.6, 2.1), (2.4, 0.1, 1.8), STEEL)
    p.box((0, -1.1, 1.3), (2.4, 5.4, 0.15), STEEL)
    p.box((0, -1.1, 2.55), (2.2, 5.1, 0.9), (0.24, 0.17, 0.1, 1.0), taper=0.45)
    p.export("site_dumper")
    p = Part()      # the pump at the kerb, its boom folded on its back
    W = (0.8, 0.8, 0.78, 1.0)
    p.box((0, 0, 0.95), (1.2, 9.0, 0.3), DK)
    p.box((0, 3.7, 1.95), (2.4, 1.8, 2.0), W)
    p.box((0, 4.62, 2.3), (2.1, 0.04, 0.85), GLASS)
    for s in (-1, 1):
        for y in (-3.4, -2.1, 3.4):
            p.cyl((s * 1.0, y, 0.52), 0.52, 0.42, DK, axis="x", seg=14)
        p.box((s * 0.95, -0.6, 1.5), (0.5, 5.6, 0.8), RED)
    for k, z in enumerate((2.3, 2.65, 3.0)):
        p.box((-0.35 + k * 0.35, -0.3, z), (0.3, 7.4 - k * 0.5, 0.3), RED if k % 2 else W)
    p.cyl((0, 2.3, 2.3), 0.42, 1.7, RED, seg=12)
    p.box((0, -4.7, 1.25), (1.7, 1.0, 0.9), STEEL, taper=1.25)
    p.box((0, -4.7, 1.72), (1.7, 1.0, 0.06), CW)
    p.export("site_pump")
    p = Part()      # the placing boom on the deck: a post, two arms, the hose
    p.box((0, 0, 0.15), (2.2, 2.2, 0.3), STEEL)
    p.box((0, 0, 1.9), (0.55, 0.55, 3.4), RED)
    p.bar((0, 0, 3.6), (0, 6.2, 5.0), 0.32, W, 0.4)
    p.bar((0, 6.2, 5.0), (0, 11.4, 3.7), 0.24, RED, 0.3)
    p.bar((0.2, 0, 3.85), (0.2, 6.2, 5.25), 0.13, STEEL)
    p.bar((0.2, 6.2, 5.25), (0.2, 11.4, 3.95), 0.13, STEEL)
    p.bar((0, 11.4, 3.7), (0, 11.5, 0.7), 0.16, DK)
    p.box((0, -1.6, 3.4), (0.9, 1.6, 0.7), CW)
    p.export("site_placer")


def hoist():
    p = Part()      # 3 m of the hoist's mast, tied to the wall behind (-y)
    for x in (-0.33, 0.33):
        for y in (-0.33, 0.33):
            p.box((x, y, 1.5), (0.09, 0.09, 3.0), STEEL)
    for s in (-0.33, 0.33):
        for k in range(2):
            p.bar((-0.33, s, k * 1.5), (0.33, s, k * 1.5 + 1.5), 0.05, STEEL)
            p.bar((s, -0.33, k * 1.5), (s, 0.33, k * 1.5 + 1.5), 0.05, STEEL)
        p.bar((s, -0.33, 1.5), (s, -1.1, 1.5), 0.08, STEEL)
    p.export("site_hoist")
    p = Part()      # its car, beside the mast
    p.box((1.35, 0, 0.1), (1.6, 3.4, 0.2), DK)
    p.box((1.35, 0, 1.3), (1.5, 3.3, 2.2), (0.75, 0.4, 0.04, 1.0))
    p.box((2.11, 0, 1.5), (0.02, 2.9, 1.3), STEEL)
    p.box((1.35, 1.66, 1.5), (1.2, 0.02, 1.6), STEEL)
    p.box((1.35, 0, 2.5), (1.7, 3.5, 0.12), DK)
    p.box((0.45, 0, 1.3), (0.3, 0.9, 1.6), DK)
    p.export("site_hoistcar")


def topping_out():
    p = Part()      # the last beam's evergreen and the flag, standing on the frame
    p.cyl((0, 0, 0.5), 0.1, 1.0, (0.2, 0.12, 0.06, 1.0), seg=8)
    for z, r in ((1.2, 1.1), (1.9, 0.85), (2.55, 0.6), (3.1, 0.35)):
        p.cyl((0, 0, z), r, 1.0, (0.03, 0.16, 0.06, 1.0), seg=9, r2=r * 0.25)
    p.cyl((2.2, 0, 3.0), 0.06, 6.0, WH, seg=8)
    p.export("site_topping")
    p = Part()      # the flag itself, 3 x 1.8 m, hung from its staff at the origin along +y
    n = 13
    for k in range(n):
        z = 0.9 - (k + 0.5) * 1.8 / n
        p.box((0, 1.5, z), (0.03, 3.0, 1.8 / n), RED if k % 2 == 0 else WH)
    p.box((0, 0.6, 0.9 - 1.8 * 7 / n / 2), (0.05, 1.2, 1.8 * 7 / n), (0.03, 0.06, 0.25, 1.0))
    p.export("site_flag")


digger()
trailer()
dumpster()
cranes()
truck_crane()
workers()
goods()
vehicles()
hoist()
topping_out()
print("SITE done")
