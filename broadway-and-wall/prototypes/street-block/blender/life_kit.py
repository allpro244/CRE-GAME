# Broadway & Wall — the city's life kit, built in Blender (step 5 of GODOT_CITY_PLAN.md).
#
# Low-poly parts Godot draws in thousands with MultiMesh (godot/life.gd, world.gd's job sites):
#   car_sedan, car_taxi, car_van, car_bus   one mesh each, coloured by VERTEX COLOUR, whose alpha
#                                           says what the part is (life.gd's car shader):
#                                           1.0 paint (the instance's colour), 0.75 glass,
#                                           0.5 headlamp, 0.25 tail lamp, 0.0 matte (tyres, trim)
#   car_truck, car_mixer                   a box truck (deliveries) and a concrete mixer (job sites)
#   person                                  a figure 1.75 m tall; alpha = 1.0 top, 0.75 trousers,
#                                           0.5 skin, 0.0 hair/shoes. UV.x = -1/+1 the limb's side,
#                                           UV.y = 1 leg, 2 arm (the walk is done in the shader)
#   crane_mast                              one 3 m section of a tower crane's lattice mast (stacked)
#   crane_top                               slewing unit, cab, A-frame, 50 m jib, counter-jib and
#                                           ballast, trolley and hook; origin at the slewing ring
# Frame: Blender's (z up), metres; cars face +y (Godot -z after the glTF exporter's y-up swap),
# the person faces +y, the jib runs along +y.
#
#   blender -b --python blender/life_kit.py        -> assets/life/*.glb
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "assets", "life")
os.makedirs(OUT, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)


class Part:
    """Boxes and bars with a colour (rgba) and a uv per face, joined into one mesh."""

    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")
        self.uv = self.bm.loops.layers.uv.new("UVMap")

    def _paint(self, faces, rgba, uv):
        for f in faces:
            for l in f.loops:
                l[self.col] = rgba
                l[self.uv].uv = uv

    def box(self, c, s, rgba, uv=(0, 0), taper=1.0, rot=None):
        """A box centred at c, size s; taper shrinks the top face (x and y)."""
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        vs = r["verts"]
        for v in vs:
            k = taper if v.co.z > 0 else 1.0
            v.co = Vector((v.co.x * s[0] * k, v.co.y * s[1] * k, v.co.z * s[2]))
            if rot is not None:
                v.co = rot @ v.co
            v.co += Vector(c)
        faces = list({f for v in vs for f in v.link_faces})
        self._paint(faces, rgba, uv)

    def bar(self, a, b, t, rgba, uv=(0, 0)):
        """A square bar t thick from a to b."""
        a = Vector(a); b = Vector(b)
        d = b - a
        L = d.length
        if L < 1e-4:
            return
        z = d / L
        x = z.cross(Vector((0, 0, 1)))
        if x.length < 1e-3:
            x = Vector((1, 0, 0))
        x.normalize()
        y = z.cross(x)
        rot = Matrix((x, y, z)).transposed()
        self.box((a + b) / 2, (t, t, L), rgba, uv, rot=rot)

    def cyl(self, c, r, h, rgba, axis="z", seg=10, uv=(0, 0)):
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=h)
        rot = Matrix.Identity(3)
        if axis == "x":
            rot = Matrix.Rotation(math.pi / 2, 3, "Y")
        elif axis == "y":
            rot = Matrix.Rotation(math.pi / 2, 3, "X")
        for v in res["verts"]:
            v.co = rot @ v.co + Vector(c)
        faces = list({f for v in res["verts"] for f in v.link_faces})
        self._paint(faces, rgba, uv)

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
        mat = bpy.data.materials.get("life") or bpy.data.materials.new("life")
        me.materials.append(mat)
        for o in bpy.context.scene.objects:
            o.select_set(o == ob)
        bpy.context.view_layer.objects.active = ob
        path = os.path.join(OUT, name + ".glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True,
                                  export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True,
                                  export_normals=True, export_texcoords=True, export_materials="PLACEHOLDER",
                                  export_yup=True, export_apply=True)
        bpy.data.objects.remove(ob)
        print("LIFE wrote", path, len(me.vertices), "verts", len(me.polygons), "faces")


PAINT = (1, 1, 1, 1.0)
GLASS = (0.06, 0.08, 0.1, 0.75)
HEAD = (0.95, 0.95, 0.9, 0.5)
TAIL = (0.7, 0.05, 0.04, 0.25)
BLACK = (0.04, 0.04, 0.045, 0.0)
GREY = (0.5, 0.5, 0.52, 0.0)


def wheels(p, xs, ys, r=0.33, w=0.24):
    for x in xs:
        for y in ys:
            p.cyl((x, y, r), r, w, BLACK, axis="x", seg=10)
            p.cyl((x + (0.01 if x > 0 else -0.01), y, r), r * 0.55, w + 0.02, GREY, axis="x", seg=8)


def car(name, L=4.6, W=1.8, roof_tint=PAINT, sign=False, van=False):
    p = Part()
    h0 = 0.3
    # body (lower), hood/boot, cabin with glass
    p.box((0, 0, h0 + 0.35), (W, L, 0.7), PAINT)
    if van:
        p.box((0, -0.35, h0 + 1.15), (W * 0.98, L * 0.8, 0.95), roof_tint)
        p.box((0, L * 0.5 - 0.95, h0 + 1.05), (W * 0.9, 0.05, 0.6), GLASS, rot=Matrix.Rotation(-0.35, 3, "X"))
        for s in (-1, 1):
            p.box((s * W * 0.495, L * 0.18, h0 + 1.15), (0.04, 0.9, 0.5), GLASS)
    else:
        cab_L = L * 0.48
        p.box((0, -0.1, h0 + 0.7 + 0.32), (W * 0.94, cab_L, 0.64), GLASS, taper=0.86)
        p.box((0, -0.1, h0 + 0.7 + 0.66), (W * 0.8, cab_L * 0.78, 0.06), roof_tint)
        # pillars over the glass
        for s in (-1, 1):
            p.box((s * W * 0.45, -0.1, h0 + 1.0), (0.06, 0.12, 0.6), PAINT)
    if sign:
        p.box((0, -0.2, h0 + 1.5), (0.6, 0.22, 0.2), (1.0, 0.95, 0.75, 0.5))
    # lamps, bumpers
    for s in (-1, 1):
        p.box((s * W * 0.36, L / 2 + 0.01, h0 + 0.5), (0.36, 0.04, 0.14), HEAD)
        p.box((s * W * 0.38, -L / 2 - 0.01, h0 + 0.52), (0.3, 0.04, 0.12), TAIL)
    p.box((0, L / 2 + 0.03, h0 + 0.1), (W * 0.96, 0.1, 0.18), BLACK)
    p.box((0, -L / 2 - 0.03, h0 + 0.1), (W * 0.96, 0.1, 0.18), BLACK)
    wheels(p, (-W / 2 + 0.1, W / 2 - 0.1), (L * 0.32, -L * 0.32))
    p.export(name)


def bus():
    p = Part()
    L, W = 12.0, 2.5
    p.box((0, 0, 0.35 + 0.55), (W, L, 1.1), PAINT)
    p.box((0, 0, 0.35 + 1.1 + 0.55), (W, L, 1.1), GLASS)
    for k in range(-5, 6):
        p.box((0, k * 1.1, 0.35 + 1.65), (W + 0.02, 0.12, 1.1), PAINT)
    p.box((0, 0, 0.35 + 2.2 + 0.25), (W, L, 0.5), (0.92, 0.92, 0.92, 0.0))
    p.box((0, L / 2, 1.9), (W * 0.9, 0.05, 1.2), GLASS)
    p.box((0, L / 2 + 0.03, 2.75), (1.4, 0.04, 0.22), (1.0, 0.7, 0.1, 0.5))
    for s in (-1, 1):
        p.box((s * 0.9, L / 2 + 0.02, 0.7), (0.3, 0.04, 0.16), HEAD)
        p.box((s * 1.0, -L / 2 - 0.02, 0.8), (0.25, 0.04, 0.3), TAIL)
    wheels(p, (-W / 2 + 0.12, W / 2 - 0.12), (L * 0.32, -L * 0.3), r=0.5, w=0.3)
    p.export("car_bus")


def truck(name="car_truck", mixer=False):
    """A box truck (deliveries) or a concrete mixer (job sites): painted cab, body behind."""
    p = Part()
    L, W = (8.2, 2.45) if mixer else (7.4, 2.4)
    cab_L = 2.1
    cy = L / 2 - cab_L / 2
    # chassis rail and cab: paint, windscreen and side glass
    p.box((0, -0.3, 0.75), (W * 0.7, L - 0.6, 0.3), BLACK)
    p.box((0, cy, 1.0 + 0.55), (W, cab_L, 1.5), PAINT)
    p.box((0, cy + 0.15, 2.2), (W * 0.98, cab_L * 0.8, 0.9), PAINT, taper=0.95)
    p.box((0, L / 2 + 0.01, 2.2), (W * 0.86, 0.05, 0.75), GLASS)
    for s in (-1, 1):
        p.box((s * W * 0.495, cy + 0.3, 2.2), (0.04, 0.9, 0.62), GLASS)
        p.box((s * (W / 2 + 0.12), L / 2 - 0.25, 2.0), (0.06, 0.14, 0.4), BLACK)   # mirrors
        p.box((s * W * 0.38, L / 2 + 0.01, 1.05), (0.32, 0.04, 0.16), HEAD)
        p.box((s * W * 0.4, -L / 2 - 0.01, 0.95), (0.22, 0.04, 0.22), TAIL)
    p.box((0, L / 2 + 0.04, 0.75), (W * 0.98, 0.12, 0.3), BLACK)
    body_L = L - cab_L - 0.25
    by = -L / 2 + body_L / 2
    if mixer:
        # the drum: a tilted cylinder, matte grey with a painted band, on a frame
        tilt = Matrix.Rotation(0.18, 3, "X")
        res = bmesh.ops.create_cone(p.bm, cap_ends=True, segments=14, radius1=1.15, radius2=0.7, depth=body_L * 0.95)
        rot = Matrix.Rotation(-math.pi / 2, 3, "X")
        for v in res["verts"]:
            v.co = tilt @ (rot @ v.co) + Vector((0, by, 2.2))
        p._paint(list({f for v in res["verts"] for f in v.link_faces}), (0.78, 0.78, 0.76, 0.0), (0, 0))
        p.box((0, by - body_L / 2 + 0.2, 1.7), (0.5, 0.6, 1.2), BLACK)                    # chute
        p.box((0, by, 1.05), (W * 0.8, body_L * 0.8, 0.3), PAINT)
    else:
        # the box body: white matte (fleet livery), a roll-up door at the back
        p.box((0, by, 0.95 + 1.3), (W * 1.02, body_L, 2.6), (0.92, 0.92, 0.9, 0.0))
        p.box((0, -L / 2 - 0.02, 2.2), (W * 0.9, 0.04, 2.3), (0.7, 0.7, 0.68, 0.0))
        p.box((0, by, 3.56), (W * 1.02, body_L, 0.04), PAINT)                              # livery stripe
    wheels(p, (-W / 2 + 0.15, W / 2 - 0.15), (L / 2 - 1.3,), r=0.5, w=0.3)
    wheels(p, (-W / 2 + 0.15, W / 2 - 0.15), (-L / 2 + 1.6, -L / 2 + (2.9 if mixer else 1.6)), r=0.5, w=0.3)
    p.export(name)


def person():
    p = Part()
    SKIN = (1, 1, 1, 0.5)
    TOP = (1, 1, 1, 1.0)
    LEG = (1, 1, 1, 0.75)
    DARK = (0.06, 0.05, 0.05, 0.0)
    for s in (-1, 1):
        # leg from the hip (0.9) to the shoe; UV (side, 1)
        p.box((s * 0.1, 0, 0.5), (0.15, 0.17, 0.8), LEG, uv=(s, 1), taper=1.15)
        p.box((s * 0.1, 0.04, 0.05), (0.13, 0.27, 0.1), DARK, uv=(s, 1))
        # arm from the shoulder (1.42) down; UV (side, 2)
        p.box((s * 0.27, 0, 1.13), (0.1, 0.12, 0.56), TOP, uv=(s, 2))
        p.box((s * 0.27, 0, 0.8), (0.08, 0.09, 0.12), SKIN, uv=(s, 2))
    p.box((0, 0, 1.17), (0.44, 0.24, 0.56), TOP, taper=0.9)          # torso
    p.box((0, 0, 0.93), (0.36, 0.22, 0.1), LEG)                       # hips
    p.box((0, 0, 1.49), (0.1, 0.1, 0.08), SKIN)                       # neck
    p.box((0, 0.01, 1.62), (0.2, 0.22, 0.24), SKIN, taper=0.92)       # head
    p.box((0, -0.02, 1.74), (0.21, 0.23, 0.07), DARK)                 # hair
    p.export("person")


Y = (0.93, 0.68, 0.08, 1.0)      # crane yellow
CW = (0.55, 0.55, 0.53, 1.0)     # ballast concrete
DK = (0.12, 0.12, 0.13, 1.0)
WH = (0.9, 0.9, 0.88, 1.0)
GL = (0.15, 0.2, 0.25, 1.0)


def lattice(p, a, b, w, t, bays, rgba, tri=False):
    """A lattice boom from a to b (horizontal), w wide: chords and zig-zag diagonals."""
    a = Vector(a); b = Vector(b)
    d = (b - a); L = d.length; z = d / L
    side = z.cross(Vector((0, 0, 1))).normalized()
    up = Vector((0, 0, 1))
    if tri:
        chords = [side * (-w / 2), side * (w / 2), up * (w * 0.9)]
    else:
        chords = [side * (-w / 2), side * (w / 2), side * (w / 2) + up * w, side * (-w / 2) + up * w]
    for c in chords:
        p.bar(a + c, b + c, t * 1.4, rgba)
    n = len(chords)
    for k in range(bays):
        u0 = a + d * (k / bays); u1 = a + d * ((k + 1) / bays)
        for i in range(n):
            c0 = chords[i]; c1 = chords[(i + 1) % n]
            p.bar(u0 + c0, u1 + c1, t, rgba)
            p.bar(u0 + c0, u0 + c1, t, rgba)


def crane():
    # one mast section: 2 m square, 3 m tall; origin at its foot
    m = Part()
    w, h, t = 2.0, 3.0, 0.09
    cs = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
    for (x, y) in cs:
        m.bar((x * w / 2, y * w / 2, 0), (x * w / 2, y * w / 2, h), 0.16, Y)
    for i in range(4):
        (x0, y0), (x1, y1) = cs[i], cs[(i + 1) % 4]
        m.bar((x0 * w / 2, y0 * w / 2, 0.05), (x1 * w / 2, y1 * w / 2, 0.05), t, Y)
        m.bar((x0 * w / 2, y0 * w / 2, 0.05), (x1 * w / 2, y1 * w / 2, h * 0.5), t, Y)
        m.bar((x1 * w / 2, y1 * w / 2, h * 0.5), (x0 * w / 2, y0 * w / 2, h - 0.05), t, Y)
    m.export("crane_mast")

    p = Part()
    # slewing unit and turntable
    p.box((0, 0, 0.6), (2.6, 2.6, 1.2), Y)
    p.cyl((0, 0, 0.1), 1.5, 0.2, DK)
    # cab on the side, glass front
    p.box((1.75, 1.2, 1.3), (1.4, 1.8, 2.0), WH)
    p.box((1.75, 2.12, 1.45), (1.3, 0.06, 1.3), GL)
    p.box((2.46, 1.3, 1.45), (0.06, 1.4, 1.2), GL)
    # A-frame apex (tower head)
    top = Vector((0, 0, 9.0))
    for (x, y) in cs:
        p.bar((x * 1.0, y * 1.0, 1.2), top, 0.2, Y)
    p.bar((-1, 0, 5.0), (1, 0, 5.0), 0.12, Y)
    p.bar((0, -1, 5.0), (0, 1, 5.0), 0.12, Y)
    # the jib, 50 m along +y, triangular lattice; counter-jib 14 m along -y
    lattice(p, (0, 1.2, 1.2), (0, 50.0, 1.2), 1.6, 0.08, 20, Y, tri=True)
    lattice(p, (0, -1.2, 1.2), (0, -14.0, 1.2), 2.0, 0.09, 6, Y)
    p.box((0, -7.5, 1.25), (1.8, 11.5, 0.08), DK)                     # walkway
    # ballast and the hoist winch at the counter-jib's end
    for k in range(4):
        p.box((0, -10.8 - k * 0.75, 0.0), (2.4, 0.7, 2.4), CW)
    p.box((0, -6.5, 1.9), (1.4, 1.6, 1.1), DK)
    # pendant ties from the apex to the jib and the counter-jib
    p.bar(top, (0, 32.0, 2.6), 0.07, DK)
    p.bar(top, (0, 16.0, 2.6), 0.07, DK)
    p.bar(top, (0, -13.0, 3.2), 0.07, DK)
    # trolley at 30 m, hoist line and hook block
    p.box((0, 30.0, 1.05), (1.6, 1.2, 0.3), DK)
    p.bar((0.2, 30.0, 0.9), (0.2, 30.0, -14.0), 0.04, DK)
    p.bar((-0.2, 30.0, 0.9), (-0.2, 30.0, -14.0), 0.04, DK)
    p.box((0, 30.0, -14.4), (0.7, 0.4, 0.8), Y)
    p.box((0, 30.0, -15.0), (0.2, 0.2, 0.5), DK)
    # a load on the hook: a bundle of steel
    p.box((0, 30.0, -16.6), (0.9, 4.0, 0.5), (0.45, 0.3, 0.22, 1.0))
    p.bar((0, 30.0, -15.2), (0, 28.3, -16.3), 0.03, DK)
    p.bar((0, 30.0, -15.2), (0, 31.7, -16.3), 0.03, DK)
    p.export("crane_top")


car("car_sedan")
car("car_taxi", L=4.8, sign=True)
car("car_suv", L=4.8, W=1.95, van=False)
car("car_van", L=5.2, W=2.0, van=True)
bus()
truck()
truck("car_mixer", mixer=True)
person()
crane()
print("LIFE done")
