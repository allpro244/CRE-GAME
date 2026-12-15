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
    """Tyres with a silver rim and a dark hub, and a black arch over each."""
    for x in xs:
        sx = 1 if x > 0 else -1
        for y in ys:
            p.cyl((x, y, r), r, w, BLACK, axis="x", seg=16)
            p.cyl((x + sx * 0.012, y, r), r * 0.62, w + 0.01, RIM, axis="x", seg=12)
            p.cyl((x + sx * 0.02, y, r), r * 0.2, w + 0.02, GREY, axis="x", seg=8)


RIM = (0.62, 0.63, 0.65, 0.0)
PLATE = (0.88, 0.88, 0.82, 0.0)
AMBER = (0.95, 0.5, 0.05, 0.0)


def car(name, L=4.6, W=1.8, roof_tint=PAINT, sign=False, van=False, tall=False):
    """A car facing +y: body, bonnet and boot, a glasshouse with pillars, lamps, grille,
    plates, mirrors, arches and wheels. Parts by vertex-colour alpha (see the top)."""
    p = Part()
    h0 = 0.36 if tall else 0.28
    bh = 0.62 if tall else 0.55
    # body, the dark sill under it, black arches over the wheels
    p.box((0, 0, h0 + bh / 2), (W, L, bh), PAINT)
    p.box((0, 0, h0 + 0.02), (W * 1.005, L * 0.62, 0.1), BLACK)
    for y in (L * 0.32, -L * 0.32):
        p.box((0, y, h0 + 0.12), (W * 1.01, 0.86, 0.3), BLACK)
    top = h0 + bh
    if van:
        p.box((0, -0.35, top + 0.5), (W * 0.98, L * 0.78, 1.0), roof_tint)
        p.box((0, L * 0.5 - 0.98, top + 0.38), (W * 0.9, 0.05, 0.62), GLASS, rot=Matrix.Rotation(-0.35, 3, "X"))
        for s in (-1, 1):
            p.box((s * W * 0.492, L * 0.2, top + 0.45), (0.03, 0.85, 0.5), GLASS)
    else:
        cab_L = L * (0.5 if tall else 0.46)
        cy = -0.12
        gh = 0.5 if tall else 0.44
        # bonnet a touch lower than the waist at the front, the glasshouse tapering in
        p.box((0, L * 0.34, top + 0.02), (W * 0.97, L * 0.3, 0.05), PAINT)
        p.box((0, cy, top + gh / 2), (W * 0.92, cab_L, gh), GLASS, taper=0.84)
        p.box((0, cy, top + gh + 0.025), (W * 0.78, cab_L * 0.72, 0.05), roof_tint)
        f, b = cy + cab_L / 2, cy - cab_L / 2
        for s in (-1, 1):
            # A pillar raked back, B pillar upright, C pillar raked forward
            p.bar((s * W * 0.455, f, top), (s * W * 0.39, f - cab_L * 0.14, top + gh), 0.07, PAINT)
            p.bar((s * W * 0.462, cy + cab_L * 0.02, top), (s * W * 0.39, cy + cab_L * 0.02, top + gh), 0.08, PAINT)
            p.bar((s * W * 0.455, b, top), (s * W * 0.39, b + cab_L * 0.14, top + gh), 0.1, PAINT)
            # a mirror at the foot of the A pillar
            p.box((s * (W / 2 + 0.08), f - 0.05, top + 0.08), (0.14, 0.08, 0.1), PAINT)
    if sign:
        p.box((0, -0.2, top + 0.62), (0.62, 0.22, 0.22), (1.0, 0.95, 0.75, 0.5))
    # lamps, grille, bumpers, plates, indicators
    for s in (-1, 1):
        p.box((s * W * 0.35, L / 2 + 0.01, h0 + bh * 0.68), (0.36, 0.04, 0.13), HEAD)
        p.box((s * W * 0.47, L / 2 - 0.02, h0 + bh * 0.68), (0.06, 0.06, 0.1), AMBER)
        p.box((s * W * 0.37, -L / 2 - 0.01, h0 + bh * 0.72), (0.32, 0.04, 0.14), TAIL)
    p.box((0, L / 2 + 0.012, h0 + bh * 0.55), (W * 0.42, 0.03, 0.16), BLACK)
    p.box((0, L / 2 + 0.04, h0 + 0.1), (W * 0.98, 0.1, 0.2), BLACK)
    p.box((0, -L / 2 - 0.04, h0 + 0.1), (W * 0.98, 0.1, 0.2), BLACK)
    p.box((0, L / 2 + 0.095, h0 + 0.12), (0.5, 0.01, 0.11), PLATE)
    p.box((0, -L / 2 - 0.095, h0 + 0.2), (0.5, 0.01, 0.11), PLATE)
    wheels(p, (-W / 2 + 0.11, W / 2 - 0.11), (L * 0.32, -L * 0.32), r=0.34 if tall else 0.32)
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
    """A figure 1.75 m tall facing +y. Vertex-colour alpha says whose colour a part wears
    (life_person.gdshader): 1 top, 0.75 bottoms, 0.5 skin, 0.25 hair, 0 its own rgb.
    UV.x is the side (-1/+1); UV.y says what the part is, so the shader can animate or
    hide it per person: 0 body, 1 leg, 2 arm, 3 shoulder bag, 4 phone, 5 umbrella,
    6 long hair, 7 skirt, 8 backpack, 9 coat, 10 short hair."""
    p = Part()
    SKIN = (1, 1, 1, 0.5)
    TOP = (1, 1, 1, 1.0)
    LEG = (1, 1, 1, 0.75)
    HAIR = (1, 1, 1, 0.25)
    SHOE = (0.05, 0.045, 0.04, 0.0)
    for s in (-1, 1):
        # leg from the hip (0.92) to the ankle, a shoe; UV (side, 1)
        p.box((s * 0.095, 0, 0.53), (0.14, 0.16, 0.78), LEG, uv=(s, 1), taper=1.18)
        p.box((s * 0.095, 0.045, 0.05), (0.12, 0.27, 0.1), SHOE, uv=(s, 1))
        # sleeve from the shoulder (1.42), the hand below it; UV (side, 2)
        p.box((s * 0.265, 0, 1.15), (0.1, 0.12, 0.52), TOP, uv=(s, 2), taper=1.1)
        p.box((s * 0.265, 0.005, 0.83), (0.075, 0.09, 0.13), SKIN, uv=(s, 2))
    p.box((0, 0, 1.17), (0.42, 0.23, 0.55), TOP, taper=0.9)             # torso
    p.box((0, 0, 1.43), (0.3, 0.2, 0.05), TOP)                           # shoulders
    p.box((0, 0, 0.93), (0.35, 0.21, 0.12), LEG)                         # hips
    p.box((0, 0, 1.49), (0.09, 0.09, 0.08), SKIN)                        # neck
    p.box((0, 0.01, 1.62), (0.19, 0.21, 0.23), SKIN, taper=0.92)         # head
    p.box((0, 0.12, 1.6), (0.035, 0.03, 0.05), SKIN)                     # nose
    for s in (-1, 1):
        p.box((s * 0.045, 0.116, 1.645), (0.03, 0.01, 0.018), (0.04, 0.03, 0.03, 0.0))   # eyes
        p.box((s * 0.1, 0.0, 1.62), (0.02, 0.05, 0.06), SKIN)           # ears
    p.box((0, 0.065, 1.555), (0.06, 0.01, 0.012), (0.35, 0.12, 0.1, 0.0))                # mouth
    # hair: a short crop (10) or long hair to the shoulders (6); both share the cap
    p.box((0, -0.01, 1.74), (0.205, 0.225, 0.06), HAIR)
    p.box((0, -0.075, 1.66), (0.205, 0.08, 0.17), HAIR, uv=(0, 10))
    p.box((0, -0.09, 1.55), (0.23, 0.09, 0.36), HAIR, uv=(0, 6), taper=0.9)
    for s in (-1, 1):
        p.box((s * 0.1, 0.0, 1.6), (0.03, 0.16, 0.24), HAIR, uv=(0, 6))
    # a skirt over the thighs (7) and a coat to the knee (9)
    p.box((0, 0, 0.72), (0.42, 0.28, 0.42), LEG, uv=(0, 7), taper=0.82)
    p.box((0, 0, 0.95), (0.45, 0.27, 0.95), TOP, uv=(0, 9), taper=0.88)
    # a shoulder bag on the left hip with its strap (3); a backpack (8)
    BAG = (0.32, 0.2, 0.12, 0.0)
    p.box((-0.27, 0.0, 0.93), (0.07, 0.26, 0.22), BAG, uv=(0, 3))
    p.bar((-0.24, 0.0, 1.03), (0.16, 0.0, 1.43), 0.025, BAG, uv=(0, 3))
    PACK = (0.1, 0.12, 0.14, 0.0)
    p.box((0, -0.19, 1.17), (0.3, 0.14, 0.42), PACK, uv=(0, 8))
    # a phone in the right hand, the arm raised to read it (4; the shader lifts the arm 0.9 rad)
    th = 0.9
    hy, hz = 0.58 * math.sin(th), 1.42 - 0.58 * math.cos(th)
    p.box((0.25, hy + 0.04, hz + 0.08), (0.075, 0.012, 0.14), (0.02, 0.02, 0.025, 0.0), uv=(0, 4),
          rot=Matrix.Rotation(-0.7, 3, "X"))
    # an umbrella in the right hand (5; the arm raised 0.55 rad): pole, canopy, ribs
    th = 0.55
    hy, hz = 0.58 * math.sin(th), 1.42 - 0.58 * math.cos(th)
    CAN = (0.03, 0.03, 0.04, 0.0)
    p.bar((0.265, hy, hz - 0.05), (0.2, 0.12, 2.05), 0.02, (0.2, 0.2, 0.2, 0.0), uv=(0, 5))
    res = bmesh.ops.create_cone(p.bm, cap_ends=False, segments=10, radius1=0.55, radius2=0.02, depth=0.28)
    for v in res["verts"]:
        v.co = v.co + Vector((0.2, 0.12, 2.0))
    p._paint(list({f for v in res["verts"] for f in v.link_faces}), CAN, (0, 5))
    p.export("person")


def bike():
    """A cyclist on a bicycle, facing +y. The rider wears the instance's paint (alpha 1);
    the legs (UV.y 1, side UV.x) pedal round the crank in life_car/life_flow shaders."""
    p = Part()
    FR = (0.08, 0.08, 0.09, 0.0)
    TY = (0.02, 0.02, 0.02, 0.0)
    for y in (0.52, -0.52):
        res = bmesh.ops.create_cone(p.bm, cap_ends=True, segments=14, radius1=0.34, radius2=0.34, depth=0.04)
        rot = Matrix.Rotation(math.pi / 2, 3, "Y")
        for v in res["verts"]:
            v.co = rot @ v.co + Vector((0, y, 0.34))
        p._paint(list({f for v in res["verts"] for f in v.link_faces}), TY, (0, 0))
    crank = Vector((0, 0.0, 0.3))
    seat = Vector((0, -0.18, 0.88))
    head = Vector((0, 0.42, 0.95))
    for a, b in ((Vector((0, -0.52, 0.34)), crank), (crank, seat), (seat, Vector((0, -0.52, 0.34))),
                 (seat, head), (crank, head), (head, Vector((0, 0.52, 0.34)))):
        p.bar(a, b, 0.035, FR)
    p.box((0, 0.42, 1.0), (0.52, 0.03, 0.03), FR)                         # bars
    p.box((0, -0.18, 0.9), (0.12, 0.24, 0.05), FR)                        # saddle
    RIDER = (1, 1, 1, 1.0)
    SK = (0.75, 0.55, 0.42, 0.0)
    # the rider leaning on the bars: hips on the saddle, torso forward, arms to the bars
    p.box((0, -0.12, 1.25), (0.38, 0.22, 0.6), RIDER, rot=Matrix.Rotation(-0.55, 3, "X"))
    p.box((0, 0.12, 1.62), (0.19, 0.21, 0.22), SK)
    p.box((0, 0.1, 1.74), (0.22, 0.27, 0.1), (0.9, 0.9, 0.9, 0.0))       # helmet
    for s in (-1, 1):
        p.bar((s * 0.2, 0.02, 1.45), (s * 0.24, 0.42, 1.02), 0.08, RIDER)
        # a leg from the hip to the pedal; pedalled in the shader about the crank (UV 1)
        p.bar((s * 0.11, -0.16, 0.92), (s * 0.12, 0.0, 0.3), 0.12, (0.08, 0.09, 0.14, 0.0), uv=(s, 1))
    p.export("car_bike")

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
car("car_suv", L=4.8, W=1.95, tall=True)
car("car_van", L=5.2, W=2.0, van=True)
bus()
truck()
truck("car_mixer", mixer=True)
bike()
person()
crane()
print("LIFE done")
