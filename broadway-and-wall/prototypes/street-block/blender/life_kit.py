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
# Frame: Blender's (z up), metres; cars face +y (Godot -z after the glTF exporter's y-up swap),
# the person faces +y.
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

    def ground(self):
        """the dark road under a bus or a truck, as car_body.py has it under a car: from tire to tire and bumper to bumper less 12 cm"""
        low = [v.co for v in self.bm.verts if v.co.z < 1.0]
        half = max(abs(c.x) for c in low if c.z < 0.02); ys = [c.y for c in low if abs(c.x) < 1.0]
        back, front = min(ys) + 0.12, max(ys) - 0.12
        f = self.bm.faces.new([self.bm.verts.new((x, y, 0.022)) for x, y in ((-half, back), (half, back), (half, front), (-half, front))])
        col = self.bm.loops.layers.float_color.get("Col") or self.bm.loops.layers.color.get("Col")
        for l in f.loops:
            l[col] = [12.92 * c for c in C_GROUND]      # (this layer is read as a screen's color)
            l[self.uv].uv = ground_uv(half, back, front)
        f.normal_update()

    def plate(self, c):
        """a number plate that looks back; the shader writes on it by its UV (car_body.py lettered)"""
        n = len(self.bm.faces)
        self.box(c, (0.305, 0.008, 0.152), (0.906, 0.900, 0.873, 0.0))
        self.bm.faces.ensure_lookup_table()
        for f in self.bm.faces[n:]:
            for l in f.loops: l[self.uv].uv = (T_PLATE + l.vert.co.x - c[0], -1.0 - (l.vert.co.z - c[2]))

    def export(self, name):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        if name.startswith("car_") and name != "car_bike":
            self.ground()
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
        _glb(name, me)


def _glb(name, me):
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
    # the cab: a flat-sided box built like the cars (car_body.py), an upright screen raked a
    # little, the door's window and a quarter window, a big grille and mirrors on arms
    car3("cab", cab_L, W, 0.0, 0.5, 0.0, 1.55, 2.85, 1.5, 2.75, (-cab_L / 2 + 0.02, -cab_L / 2 + 0.03, cab_L / 2 - 0.35, cab_L / 2 - 0.05),
         inset=0.03, tumble=0.03, sill=0.75, hatch=True, flat_roof=True, kind="cab", p=p, y0=cy, axles=(cab_L / 2 - 1.3 + 0.0,), rake_f=8.0, rake_r=0.0, corner=0.15)
    for s in (-1, 1) if mixer else ():
        p.box((s * W * 0.4, -L / 2 - 0.01, 0.95), (0.22, 0.04, 0.22), TAIL)
    # the steel bumper under the cab's own front (car_body.py wraps the cab's cover above it),
    # flush with the cab's face, on the frame rails
    p.box((0, L / 2 - 0.06, 0.56), (W * 0.96, 0.16, 0.2), STEEL)
    for s in (-1, 1):
        p.box((s * 0.45, L / 2 - 0.3, 0.56), (0.12, 0.4, 0.12), BLACK)
    body_L = L - cab_L - 0.25
    by = -L / 2 + body_L / 2
    if mixer:
        # the drum: widest in its middle, which has the fleet's color, its mouth at the back and higher than its front, on a frame;
        # over the mouth the funnel it is filled through, under it the chute
        tilt = Matrix.Rotation(-0.16, 3, "X"); rot = Matrix.Rotation(-math.pi / 2, 3, "X"); l = body_L * 0.95
        for t0, t1, r0, r1, rgba in ((0.0, 0.40, 0.44, 1.14, (0.78, 0.78, 0.76, 0.0)), (0.40, 0.62, 1.14, 1.14, PAINT), (0.62, 1.0, 1.14, 0.72, (0.78, 0.78, 0.76, 0.0))):
            res = bmesh.ops.create_cone(p.bm, cap_ends=rgba is not PAINT, segments=20, radius1=r0, radius2=r1, depth=(t1 - t0) * l)
            for v in res["verts"]:
                v.co = tilt @ (rot @ v.co + Vector((0, ((t0 + t1) / 2 - 0.5) * l, 0))) + Vector((0, by, 2.2))
            p._paint(list({f for v in res["verts"] for f in v.link_faces}), rgba, (0, 0))
        p.box((0, by - l / 2 + 0.12, 3.05), (0.5, 0.44, 0.5), (0.34, 0.34, 0.345, 0.0), taper=1.5)
        p.bar((0, by - l / 2 + 0.30, 2.25), (0, by - l / 2 - 0.02, 1.25), 0.34, (0.34, 0.34, 0.345, 0.0))
        p.box((0, by, 1.05), (W * 0.8, body_L * 0.8, 0.3), PAINT)
    else:
        # the box body: white panels (fleet livery), a roll-up door at the back
        p.box((0, by, 0.95 + 1.3), (W * 1.02, body_L, 2.6), (0.87, 0.87, 0.855, 0.0))
        # its sides are smooth, with a post every two feet; rails along the top and the bottom
        n = round(body_L / 0.61)
        for k in range(1, n):
            for s in (-1, 1):
                p.box((s * W * 0.511, by - body_L / 2 + k * body_L / n, 2.25), (0.012, 0.045, 2.52), (0.83, 0.83, 0.82, 0.0))
        for zz in (0.97, 3.53):
            p.box((0, by, zz), (W * 1.05, body_L + 0.02, 0.08), (0.75, 0.75, 0.74, 0.0))
        # the livery: a broad band in the fleet colour low down each side
        for s in (-1, 1):
            p.box((s * W * 0.512, by, 1.27), (0.02, body_L * 0.98, 0.42), PAINT)
        # under it on both sides what a truck carries there: the tank, the battery's box, and the guard that keeps people from under it
        for s, y, l, hh in ((-1, by + body_L / 2 - 0.85, 1.05, 0.50), (1, by + body_L / 2 - 0.62, 0.62, 0.46)):
            p.box((s * (W / 2 - 0.30), y, 0.62), (0.52, l, hh), (0.42, 0.425, 0.435, 0.0) if s < 0 else BLACK)
            for dy in (-0.3, 0.3):
                p.box((s * (W / 2 - 0.30), y + dy * l, 0.62), (0.535, 0.05, hh + 0.02), (0.20, 0.20, 0.205, 0.0))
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
        # the steel sill under it with the lamps, a plate, the bar that keeps cars from running under, three small lights over the door
        p.box((0, -L / 2 - 0.02, 0.86), (W, 0.1, 0.17), (0.30, 0.30, 0.305, 0.0))
        for s in (-1, 1):
            p.box((s * (W / 2 - 0.16), -L / 2 - 0.075, 0.86), (0.17, 0.02, 0.11), TAIL)
            p.box((s * (W / 2 - 0.34), -L / 2 - 0.075, 0.86), (0.13, 0.02, 0.11), (0.66, 0.66, 0.68, 0.5))
            p.box((s * 0.55, -L / 2 + 0.1, 0.65), (0.07, 0.07, 0.28), BLACK)
        p.box((0, -L / 2 + 0.1, 0.5), (W * 0.86, 0.09, 0.1), (0.30, 0.30, 0.305, 0.0))
        p.box((-0.93, -L / 2 - 0.03, 0.66), (0.33, 0.015, 0.175), BLACK)
        p.plate((-0.93, -L / 2 - 0.042, 0.66))
        for x in (-0.22, 0, 0.22):
            p.box((x, -L / 2 - 0.02, 3.53), (0.07, 0.05, 0.035), (0.72, 0.05, 0.04, 0.0))
    # mud flaps behind the rear wheels; steel wheels, twin tyres on the rear axle(s)
    for s in (-1, 1):
        p.box((s * (W / 2 - 0.2), -L / 2 + 1.6 - 0.62, 0.55), (0.5, 0.02, 0.55), BLACK)
    wheels2(p, (-W / 2 + 0.17, W / 2 - 0.17), (L / 2 - 1.3,), 0.5, 0.28, steel=True)
    rear = (-L / 2 + 1.6,) if not mixer else (-L / 2 + 1.6, -L / 2 + 2.9)
    wheels2(p, (-W / 2 + 0.3, W / 2 - 0.3), rear, 0.5, 0.26, steel=True, dual=True)
    p.export(name)


def limb(out, pts, sizes, rgba, n=8, uv=None, caps=True, up=(0, 1.0, 0)):
    """a rounded limb: rings round a line of points, each `sizes` (half across, half deep) wide; its ends are closed"""
    pts = [np.array(p, float) for p in pts]; rings = []
    for i, p in enumerate(pts):
        d = pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]; d /= np.linalg.norm(d)
        e = np.array(up, float); x = np.cross(e, d); x /= np.linalg.norm(x); y = np.cross(d, x)
        w, h = sizes[i]
        rings.append([p + x * w * math.cos(2 * math.pi * k / n) + y * h * math.sin(2 * math.pi * k / n) for k in range(n)])
    if caps:
        for end, i, j in ((0, 0, 1), (-1, -1, -2)):
            d = pts[i] - pts[j]; d /= np.linalg.norm(d); r = min(sizes[i])
            rings.insert(0 if end == 0 else len(rings), [pts[i] + (q - pts[i]) * 0.55 + d * r * 0.6 for q in rings[i]])
    k0 = len(out.rows)
    out.net(rings, rgba, True, deg=70)
    if caps:
        out.add(rings[0], [tuple(range(n))[::-1]], rgba, 70); out.add(rings[-1], [tuple(range(n))], rgba, 70)
    if uv is not None:
        for r in out.rows[k0:]: r[:, 10] = uv[0]; r[:, 11] = uv[1]


CLOTH = (60.0, -1.0)      # (the UV of what a rider wears: the shader's sign that it is no lacquer)


def bike(lo=False):
    """A cyclist on a city bicycle, facing +y. The jacket wears the instance's paint (alpha 1). The legs hang straight down from the hip: the
    shaders (life_vehicle.gdshaderinc pedal) set each shoe on its pedal and bend the knee (UV.x the side, 1 thigh, 2 shin, 3 shoe; UV.y 0 in the game)."""
    P = Parts(); n = 4 if lo else 8; m = 10 if lo else 20; shut = not lo      # (the light one leaves a limb's ends open where the next hides them)
    # (the tires have a car tire's color, the shoes one of their own: the shader knows polished black and a car's sills by theirs)
    FR, TY, RIM_, SK = (0.030, 0.030, 0.034, 0.0), (0.022, 0.022, 0.023, 0.0), (0.42, 0.42, 0.43, 0.0), (0.27, 0.155, 0.105, 0.0)
    TR, SHOE, HAT, HAIR = (0.030, 0.034, 0.048, 0.0), (0.062, 0.059, 0.055, 0.0), (0.055, 0.056, 0.058, 0.0), (0.020, 0.013, 0.010, 0.0)
    # wheels: a tire as thick as a thumb, a rim, spokes
    for y in (0.53, -0.53):
        ring = lambda r, x: [(x, y + r * math.sin(2 * math.pi * k / m), 0.345 + r * math.cos(2 * math.pi * k / m)) for k in range(m)]
        if lo: P.net([ring(0.305, -0.008), ring(0.345, 0.0), ring(0.305, 0.008), ring(0.305, -0.008)], TY, True, deg=60, flip=True)
        else:
            P.net([ring(0.322, -0.018), ring(0.345, -0.010), ring(0.345, 0.010), ring(0.322, 0.018), ring(0.322, -0.018)], TY, True, deg=60, flip=True)
            P.net([ring(0.322, -0.012), ring(0.322, 0.012), ring(0.302, 0.008), ring(0.302, -0.008), ring(0.322, -0.012)], RIM_, True, deg=50, flip=True)
        for k in range(4 if lo else 9):
            a = math.pi * k / (4 if lo else 9); c = np.array([0, math.sin(a), math.cos(a)]) * 0.305
            P.rod([(0, y, 0.345) - c, (0, y, 0.345) + c], 0.0035 if lo else 0.0022, RIM_, 3)
        P.rod([(-0.05, y, 0.345), (0.05, y, 0.345)], 0.020, FR, 5)
    hub, bb, saddle, head = np.array([0, -0.53, 0.345]), np.array([0, -0.06, 0.30]), np.array([0, -0.20, 0.86]), np.array([0, 0.40, 0.86])
    r = lambda a, b, t=0.016: P.rod([a, b], t, FR, 3 if lo else 6)
    r(bb, saddle + (0, -0.02, 0.05)); r(saddle + (0, 0.02, -0.08), head + (0, 0, -0.03)); r(bb, head + (0, 0.02, -0.12), 0.019); r(head + (0, 0.03, -0.16), head + (0, -0.03, 0.14), 0.018)
    for x in (-0.05, 0.05):
        side = np.array([x, 0, 0]); r(hub + side, bb + side * 0.5, 0.010); r(hub + side, saddle + (0, 0.01, -0.06) + side * 0.3, 0.008); r(np.array([x, 0.53, 0.345]), head + (x * 0.5, 0.035, -0.18), 0.012)
    P.rod([(-0.27, 0.34, 1.01), (-0.12, 0.39, 1.02), (0.12, 0.39, 1.02), (0.27, 0.34, 1.01)], 0.013, FR, 5)
    P.box((0, -0.20, 0.915), (0.13, 0.24, 0.05), FR, chamfer=0.0 if lo else 0.018)
    limb(P, [(0.03, -0.06, 0.30), (0.045, -0.06, 0.30)], [(0.085, 0.085), (0.085, 0.085)], RIM_, m, caps=False, up=(0, 0, 1.0))
    # the rider's back, bent over the bars: hips, waist, chest, shoulders, collar
    back = [(0, -0.225, 0.94), (0, -0.205, 1.02), (0, -0.155, 1.12), (0, -0.075, 1.24), (0, 0.02, 1.35), (0, 0.095, 1.425), (0, 0.135, 1.465)]
    wide = [(0.150, 0.115), (0.172, 0.125), (0.158, 0.112), (0.178, 0.122), (0.200, 0.118), (0.165, 0.090), (0.070, 0.066)]
    limb(P, back, wide, (1, 1, 1, 1.0), 8 if lo else 14, CLOTH, up=(0, 1.0, 0.3))
    limb(P, [(0, 0.125, 1.45), (0, 0.175, 1.535)], [(0.055, 0.058), (0.050, 0.055)], SK, n, caps=False)
    for s in (-1, 1):
        limb(P, [(s * 0.165, 0.065, 1.405), (s * 0.215, 0.115, 1.345), (s * 0.255, 0.205, 1.195), (s * 0.262, 0.255, 1.120)], [(0.060, 0.062), (0.056, 0.058), (0.047, 0.050), (0.046, 0.048)], (1, 1, 1, 1.0), n, CLOTH, shut)
        limb(P, [(s * 0.262, 0.250, 1.125), (s * 0.248, 0.305, 1.065), (s * 0.235, 0.345, 1.045)], [(0.045, 0.046), (0.036, 0.038), (0.030, 0.032)], (1, 1, 1, 1.0), n, CLOTH, shut)
        limb(P, [(s * 0.236, 0.335, 1.048), (s * 0.228, 0.385, 1.035)], [(0.030, 0.030), (0.040, 0.028)], SK, n)
        # the legs, straight down from the hip: thigh, shin, shoe
        hip = np.array([s * 0.088, -0.17, 0.95]); q = lambda *p: [hip + (x, y, z) for x, y, z in p]
        limb(P, q((0, 0, 0.03), (0, 0.0, -0.10), (0, 0.004, -0.28), (0, 0.004, -0.42)), [(0.088, 0.098), (0.083, 0.090), (0.064, 0.068), (0.055, 0.060)], TR, n, (s * 1.0, 1.0), shut)
        limb(P, q((0, 0.004, -0.42), (0, -0.016, -0.55), (0, -0.010, -0.70), (0, 0.0, -0.80)), [(0.055, 0.060), (0.056, 0.062), (0.044, 0.048), (0.042, 0.046)], TR, n, (s * 2.0, 1.0), shut)
        limb(P, [hip + (0, -0.05, -0.90), hip + (0, 0.04, -0.89), hip + (0, 0.13, -0.91), hip + (0, 0.19, -0.925)], [(0.034, 0.042), (0.040, 0.050), (0.044, 0.030), (0.034, 0.018)], SHOE, n, (s * 3.0, 1.0), up=(0, 0, 1.0))
    # the head: jaw, face, a band of dark glasses, hair down to the neck under a helmet
    H = np.array([0, 0.215, 1.625]); k = 6 if lo else 12
    limb(P, [H + (0, 0.012, -0.108), H + (0, 0.014, -0.075), H + (0, 0.008, -0.02), H + (0, 0.0, 0.04), H + (0, -0.006, 0.09)], [(0.036, 0.040), (0.058, 0.074), (0.071, 0.090), (0.074, 0.093), (0.060, 0.076)], SK, k, up=(0, 1.0, 0))
    limb(P, [H + (0, -0.030, -0.085), H + (0, -0.030, -0.02), H + (0, -0.022, 0.05)], [(0.050, 0.052), (0.074, 0.078), (0.077, 0.084)], HAIR, k, up=(0, 1.0, 0))
    limb(P, [H + (0, 0.0, 0.028), H + (0, -0.002, 0.062), H + (0, -0.006, 0.100), H + (0, -0.010, 0.124)], [(0.088, 0.118), (0.090, 0.122), (0.074, 0.103), (0.040, 0.058)], HAT, k, up=(0, 1.0, 0))
    if not lo:
        P.box(H + (0, 0.090, 0.006), (0.126, 0.022, 0.030), (0.016, 0.016, 0.018, 0.0), chamfer=0.006)
        P.box(H + (0, 0.103, -0.026), (0.024, 0.026, 0.040), SK, chamfer=0.007)
        for x in (-0.030, 0.0, 0.030):
            P.rod([H + (x, 0.095, 0.085), H + (x * 1.15, 0.0, 0.1235), H + (x, -0.098, 0.095)], 0.007, (0.012, 0.012, 0.013, 0.0), 3)
    _car("car_bike" + ("_lo" if lo else ""), np.vstack(P.rows))


exec(open(os.path.join(HERE, "truck_body.py")).read())      # bus_kit(), and the cab of a truck
exec(open(os.path.join(HERE, "car_body.py")).read())        # car_kit(): the cars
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


def _car(name, rows):
    """A car of car_body.py: its corners bring their own normals. Into cars.bin as they are, and a glb beside it as of every vehicle."""
    BIN[name] = rows_to_game(rows).ravel().tolist()
    n = len(rows); me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(r[:3]) for r in rows], [], [(i, i + 1, i + 2) for i in range(0, n, 3)])
    me.color_attributes.new("Col", "FLOAT_COLOR", "CORNER").data.foreach_set("color", rows[:, 6:10].ravel())
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", rows[:, 10:12].ravel())
    me.color_attributes.active_color_name = "Col"
    me.normals_split_custom_set([tuple(r[3:6]) for r in rows])
    _glb(name, me)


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


for lo in (False, True):
    for name, kind in FLEET.items(): _car(name + ("_lo" if lo else ""), build(kind(), lo))
bus_kit()
truck()
truck("car_mixer", mixer=True)
bike()
bike(True)
_write_bin()
print("LIFE done")
