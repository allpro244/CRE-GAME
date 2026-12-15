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

    def profile(self, pts, w, rgba, bevel=0.06, taper=1.0, x0=0.0, uv=(0, 0)):
        """A side profile [(y, z), ...] (counter-clockwise seen from +x) extruded w wide about
        x0, its edges rounded by a bevel; taper narrows it towards its top (a glasshouse)."""
        tb = bmesh.new()
        col = tb.loops.layers.color.new("Col")
        uvl = tb.loops.layers.uv.new("UVMap")
        zs = [z for _, z in pts]
        z0, z1 = min(zs), max(zs)
        ring = []
        for sx in (-1, 1):
            for (y, z) in pts:
                k = 1.0 + (taper - 1.0) * (z - z0) / max(1e-6, z1 - z0)
                ring.append(tb.verts.new((x0 + sx * w / 2 * k, y, z)))
        n = len(pts)
        tb.faces.new(ring[:n][::-1])
        tb.faces.new(ring[n:])
        for i in range(n):
            j = (i + 1) % n
            tb.faces.new((ring[i], ring[j], ring[n + j], ring[n + i]))
        bmesh.ops.recalc_face_normals(tb, faces=tb.faces)
        if bevel > 0:
            bmesh.ops.bevel(tb, geom=list(tb.edges), offset=bevel, segments=2, affect="EDGES", profile=0.6)
        for f in tb.faces:
            for l in f.loops:
                l[col] = rgba
                l[uvl].uv = uv
        me = bpy.data.meshes.new("tmp")
        tb.to_mesh(me)
        tb.free()
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)

    def export(self, name):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me)
        me.color_attributes.active_color_name = "Col"
        me.color_attributes.render_color_index = me.color_attributes.active_color_index
        if not getattr(self, "smooth_body", False):
            for p in me.polygons:
                p.use_smooth = False
        else:
            # smooth across a panel, split at a crease (the shoulder, the deck's edge, the screens)
            me.set_sharp_from_angle(angle=math.radians(32))
        _to_bin(name, me)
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
BLACK = (0.05, 0.05, 0.052, 0.0)
GREY = (0.5, 0.5, 0.52, 0.0)


def wheels(p, xs, ys, r=0.33, w=0.24):
    """Tyres with a grey-brown sidewall band, a dished silver rim with five spokes over a
    dark well, and a hub cap."""
    for x in xs:
        sx = 1 if x > 0 else -1
        for y in ys:
            p.cyl((x, y, r), r, w, BLACK, axis="x", seg=20)
            p.cyl((x + sx * 0.006, y, r), r * 0.86, w + 0.004, WALL, axis="x", seg=20)     # sidewall
            p.cyl((x + sx * 0.01, y, r), r * 0.66, w + 0.008, DARKRIM, axis="x", seg=16)   # the dish, in shadow
            p.cyl((x + sx * 0.012, y, r), r * 0.62, w - 0.06, RIM, axis="x", seg=16)       # the rim's lip
            for k in range(5):
                a = k * 2 * math.pi / 5
                p.bar((x + sx * (w / 2 + 0.006), y, r), (x + sx * (w / 2 + 0.006), y + r * 0.6 * math.cos(a), r + r * 0.6 * math.sin(a)),
                      0.045 * r / 0.33, RIM)
            p.cyl((x + sx * (w / 2 + 0.012), y, r), r * 0.16, 0.03, RIM, axis="x", seg=10)


RIM = (0.42, 0.43, 0.45, 0.0)          # alloy: mid grey, the shader makes it metal
DARKRIM = (0.025, 0.025, 0.028, 0.0)
WALL = (0.075, 0.073, 0.07, 0.0)
CHROME = (0.72, 0.72, 0.74, 0.0)
PLATE = (0.88, 0.88, 0.82, 0.0)
AMBER = (0.95, 0.5, 0.05, 0.0)


def car(name, L=4.6, W=1.8, roof_tint=PAINT, sign=False, van=False, tall=False):
    """A car facing +y from side profiles: the body with a sloped bonnet and boot, a raked
    glasshouse narrowing to the roof, pillars, lamps, grille, plates, mirrors, arches and
    wheels, every edge rounded. Parts by vertex-colour alpha (see the top)."""
    p = Part()
    h = L / 2
    lift = 0.08 if tall else 0.0
    if van:
        body = [(-h, 0.32), (h, 0.32), (h + 0.02, 0.7), (h - 0.25, 0.95), (h - 0.95, 1.12), (h - 1.0, 2.0), (-h + 0.05, 2.02), (-h, 1.9)]
        p.profile(body, W, PAINT, bevel=0.07)
        p.profile([(h - 0.33, 0.98), (h - 0.92, 1.14), (h - 0.95, 1.7), (h - 0.6, 1.66)], W * 0.94, GLASS, bevel=0.02, x0=0.0)
        for s in (-1, 1):
            p.box((s * W * 0.5, h - 1.5, 1.5), (0.03, 0.9, 0.5), GLASS)
        top = 0.95
    else:
        z0, zb = 0.3 + lift, 0.82 + lift * 2
        # a rounded nose and tail, the bonnet rising to the scuttle, the boot lid falling away
        body = [(-h, z0), (h, z0), (h + 0.05, z0 + 0.16), (h + 0.04, z0 + 0.32), (h - 0.05, zb - 0.1),
                (h - 0.3, zb - 0.04), (h - 0.7, zb - 0.01), (h - 1.15, zb + 0.02), (-h + 0.95, zb + 0.04),
                (-h + 0.5, zb + 0.02), (-h + 0.12, zb - 0.04), (-h - 0.02, z0 + 0.36), (-h - 0.04, z0 + 0.16)]
        p.profile(body, W, PAINT, bevel=0.1)
        # the glasshouse: windscreen raked back, a flat roof, the rear screen down to the boot
        gh = 0.5 if tall else 0.46
        f = h - 1.15
        r = -h + (1.05 if not tall else 0.5)
        roof_f, roof_r = f - (0.75 if not tall else 0.45), r + (0.55 if not tall else 0.12)
        # the windscreen and rear screen curve into the roof
        def arc(a, b, bulge, n=4):
            pts = []
            for i in range(n + 1):
                t = i / n
                y = a[0] + (b[0] - a[0]) * t
                z = a[1] + (b[1] - a[1]) * t + bulge * math.sin(math.pi * t)
                pts.append((y, z))
            return pts
        gpts = [(f, zb)] + [(r, zb + 0.02)] + arc((r, zb + 0.02), (roof_r, zb + gh), 0.05)[1:] + \
               arc((roof_r, zb + gh), (roof_f, zb + gh), 0.025)[1:-1] + arc((roof_f, zb + gh), (f, zb), 0.05)[:-1]
        p.profile(gpts, W * 0.9, GLASS, bevel=0.03, taper=0.84)
        p.profile([(roof_f + 0.02, zb + gh - 0.01), (roof_r - 0.02, zb + gh - 0.01), (roof_r + 0.02, zb + gh + 0.05), (roof_f - 0.02, zb + gh + 0.05)],
                  W * 0.79, roof_tint, bevel=0.025)
        for s in (-1, 1):
            # A pillar along the windscreen, B upright, C along the rear screen
            p.bar((s * W * 0.445, f, zb), (s * W * 0.39, roof_f, zb + gh), 0.07, PAINT)
            p.bar((s * W * 0.452, (roof_f + roof_r) / 2 + 0.05, zb), (s * W * 0.392, (roof_f + roof_r) / 2 + 0.05, zb + gh), 0.08, PAINT)
            p.bar((s * W * 0.445, r, zb), (s * W * 0.39, roof_r, zb + gh), 0.12, PAINT)
            p.box((s * (W / 2 + 0.07), f - 0.08, zb + 0.06), (0.13, 0.07, 0.09), PAINT)
        top = zb
        # wipers at the foot of the windscreen; door handles and a black rubbing strip
        for k in (-0.3, 0.25):
            p.bar((k * W, f - 0.05, zb + 0.03), (k * W + 0.42, f - 0.17, zb + 0.07), 0.018, BLACK)
        for s in (-1, 1):
            for yy in (f - 0.55, (roof_f + roof_r) / 2 - 0.45):
                p.box((s * (W / 2 + 0.012), yy, zb - 0.1), (0.02, 0.16, 0.03), CHROME)
            p.box((s * (W / 2 + 0.008), 0.0, 0.5 + lift), (0.02, L * 0.56, 0.05), BLACK)
        if sign:
            p.box((0, (roof_f + roof_r) / 2, zb + gh + 0.16), (0.62, 0.22, 0.22), (1.0, 0.95, 0.75, 0.5))
    zl = 0.55 + lift
    for s in (-1, 1):
        p.box((s * W * 0.34, h + 0.02, zl + 0.08), (0.36, 0.05, 0.12), HEAD)
        p.box((s * W * 0.46, h - 0.02, zl + 0.08), (0.06, 0.07, 0.09), AMBER)
        p.box((s * W * 0.37, -h - 0.02, zl + 0.12), (0.32, 0.05, 0.13), TAIL)
    p.box((0, h + 0.025, zl - 0.02), (W * 0.42, 0.03, 0.15), BLACK)
    # bumpers in the body colour, rounded, a black lip under each
    for e in (1, -1):
        yb = e * (h + 0.02)
        p.profile([(yb - e * 0.12, 0.24 + lift), (yb + e * 0.09, 0.24 + lift), (yb + e * 0.1, 0.44 + lift), (yb - e * 0.12, 0.48 + lift)][::e], W * 0.985, PAINT, bevel=0.045)
        p.box((0, yb + e * 0.02, 0.23 + lift), (W * 0.9, 0.12, 0.06), BLACK)
    p.box((0, h + 0.105, 0.37 + lift), (0.5, 0.01, 0.11), PLATE)
    p.box((0, -h - 0.105, 0.45 + lift), (0.5, 0.01, 0.11), PLATE)
    # wheel arches: a dark well round each wheel and a painted lip flaring over it
    rw = 0.34 if tall else 0.32
    for y in (L * 0.31, -L * 0.31):
        well = [(y + (rw + 0.07) * math.cos(a), 0.3 + lift + (rw + 0.07) * math.sin(a)) for a in [i * math.pi / 8 for i in range(9)]]
        p.profile(well, W * 1.012, BLACK, bevel=0.0)
        for i in range(8):
            a0, a1 = i * math.pi / 8, (i + 1) * math.pi / 8
            r0, r1 = rw + 0.07, rw + 0.14
            q = [(y + r0 * math.cos(a0), 0.3 + lift + r0 * math.sin(a0)), (y + r1 * math.cos(a0), 0.3 + lift + r1 * math.sin(a0)),
                 (y + r1 * math.cos(a1), 0.3 + lift + r1 * math.sin(a1)), (y + r0 * math.cos(a1), 0.3 + lift + r0 * math.sin(a1))]
            p.profile(q, W * 1.03, PAINT, bevel=0.012)
    wheels(p, (-W / 2 + 0.12, W / 2 - 0.12), (L * 0.31, -L * 0.31), r=rw)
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
    # the cab lofted like the cars: a tall rounded box, a raked screen, side windows
    _loft_body(p, cab_L, W, 1.7, 2.85, 1.65, 2.8, (-1.05, -1.0, 0.6, 1.0), (), 0.5, True, y0=cy, z0=0.72, plan_n=8.0)
    for s in (-1, 1):
        p.box((s * (W / 2 + 0.16), L / 2 - 0.35, 2.05), (0.06, 0.16, 0.42), BLACK)   # mirrors
        p.bar((s * (W / 2 - 0.02), L / 2 - 0.3, 1.75), (s * (W / 2 + 0.14), L / 2 - 0.35, 1.95), 0.025, BLACK)
        p.box((s * W * 0.38, L / 2 + 0.01, 1.05), (0.32, 0.04, 0.16), HEAD)
        p.box((s * W * 0.4, -L / 2 - 0.01, 0.95), (0.22, 0.04, 0.22), TAIL)
    p.box((0, L / 2 + 0.04, 0.75), (W * 0.98, 0.12, 0.3), BLACK)
    # the cab's grille: bars across a dark opening, a badge
    p.box((0, L / 2 + 0.012, 1.35), (W * 0.6, 0.02, 0.5), BLACK)
    for k in range(5):
        p.box((0, L / 2 + 0.025, 1.15 + k * 0.1), (W * 0.58, 0.015, 0.025), CHROME)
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
        BOX = (0.92, 0.92, 0.9, 0.0)
        p.box((0, by, 0.95 + 1.3), (W * 1.02, body_L, 2.6), BOX)
        # ribs along the sides, top and bottom rails
        # the sides' corrugation: a light rib and a shadowed valley every 0.2 m
        nr = int((body_L - 0.3) / 0.2)
        for k in range(nr + 1):
            yy = by - body_L / 2 + 0.15 + k * (body_L - 0.3) / nr
            for s in (-1, 1):
                p.box((s * W * 0.513, yy, 2.25), (0.02, 0.05, 2.55), (0.84, 0.84, 0.82, 0.0))
                p.box((s * W * 0.511, yy + 0.1, 2.25), (0.01, 0.03, 2.55), (0.62, 0.62, 0.61, 0.0))
        for zz in (0.97, 3.53):
            p.box((0, by, zz), (W * 1.05, body_L + 0.02, 0.08), (0.75, 0.75, 0.74, 0.0))
        # the livery: a broad stripe in the fleet colour down each side
        for s in (-1, 1):
            p.box((s * W * 0.512, by, 2.0), (0.02, body_L * 0.98, 0.45), PAINT)
        # corner posts up the box's four corners
        ry = -L / 2 - 0.02
        for sx in (-1, 1):
            for yy in (by - body_L / 2, by + body_L / 2):
                p.box((sx * W * 0.51, yy, 2.25), (0.08, 0.08, 2.62), (0.7, 0.7, 0.69, 0.0))
        # a roll-up rear door: slats across, a handle and a step
        p.box((0, ry, 2.2), (W * 0.92, 0.03, 2.35), (0.82, 0.82, 0.8, 0.0))
        for k in range(14):
            p.box((0, ry - 0.02, 1.1 + k * 0.165), (W * 0.9, 0.02, 0.02), (0.6, 0.6, 0.59, 0.0))
        p.box((0, ry - 0.04, 1.2), (0.4, 0.04, 0.05), CHROME)
        p.box((0, ry - 0.15, 0.75), (W * 0.6, 0.3, 0.06), BLACK)
    # mud flaps behind the rear wheels; steel wheels, twin tyres on the rear axle(s)
    for s in (-1, 1):
        p.box((s * (W / 2 - 0.2), -L / 2 + 1.6 - 0.62, 0.55), (0.5, 0.02, 0.55), BLACK)
    wheels2(p, (-W / 2 + 0.17, W / 2 - 0.17), (L / 2 - 1.3,), 0.5, 0.28, steel=True)
    rear = (-L / 2 + 1.6,) if not mixer else (-L / 2 + 1.6, -L / 2 + 2.9)
    wheels2(p, (-W / 2 + 0.3, W / 2 - 0.3), rear, 0.5, 0.26, steel=True, dual=True)
    p.export(name)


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


exec(open(os.path.join(HERE, "car_loft.py")).read())
exec(open(os.path.join(HERE, "car_body.py")).read())        # car_kit(): the hard-surface bodies
BIN = {}


def _to_bin(name, me):
    """The vehicle as raw triangles for godot/life_meshes.gd (cars.bin): Godot's frame (y up, the
    glTF exporter's), flat normals, the part colours, UV with V flipped as glTF has it."""
    me.calc_loop_triangles()
    col = me.color_attributes.get("Col")
    uvl = me.uv_layers[0].data if me.uv_layers else None
    out = []
    cn = me.corner_normals if hasattr(me, "corner_normals") else None
    for t in me.loop_triangles:
        n0 = me.polygons[t.polygon_index].normal
        # (Godot's front faces wind the other way round: as its glTF importer, 0, 2, 1)
        tv = list(zip(t.vertices, t.loops))
        for vi, li in (tv[0], tv[2], tv[1]):
            n = cn[li].vector if cn is not None else n0
            v = me.vertices[vi].co
            c = col.data[li].color if col is not None and col.domain == "CORNER" else (col.data[vi].color if col is not None else (1, 1, 1, 1))
            uv = uvl[li].uv if uvl else (0.0, 0.0)
            out += [v.x, v.z, -v.y, n.x, n.z, -n.y, c[0], c[1], c[2], c[3], uv[0], 1.0 - uv[1]]
    BIN[name] = out


def _write_bin():
    import struct
    path = os.path.join(OUT, "cars.bin")
    with open(path, "wb") as f:
        f.write(b"CAR2")
        f.write(struct.pack("<I", len(BIN)))
        for name, arr in BIN.items():
            nb = name.encode()
            f.write(struct.pack("<I", len(nb)))
            f.write(nb)
            nv = len(arr) // 12
            f.write(struct.pack("<I", nv))
            # each attribute as Godot's own Variant encoding of a packed array (type id, count,
            # floats), so godot/life_meshes.gd takes it in one bytes_to_var, no loop per vertex
            for tid, a, b in ((36, 0, 3), (36, 3, 6), (37, 6, 10), (35, 10, 12)):
                f.write(struct.pack("<II", tid, nv))
                vals = [arr[i * 12 + k] for i in range(nv) for k in range(a, b)]
                f.write(struct.pack("<%df" % len(vals), *vals))
    print("LIFE wrote", path, len(BIN), "models")


car_kit()
bus2()
bus2(lo=True)
truck()
truck("car_mixer", mixer=True)
bike()
crane()
_write_bin()
print("LIFE done")
