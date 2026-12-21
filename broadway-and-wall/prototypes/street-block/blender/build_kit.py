# Broadway & Wall — the rooftop kit for the run-time city (Godot, world.gd).
#
# Small parts the game places on its roofs with MultiMesh, one glTF each in
# assets/kit/: a timber water tank on a steel stand, a brick stair bulkhead, an
# elevator machine room, a packaged rooftop unit, a cooling tower and a vent
# cluster. Every part stands on z = 0 at the origin, metres, its long side on x.
#
# Materials are named, not textured: world.gd swaps each by name for its own
# (timber, steel, brick, coping, door, metal, louvre, fan, roofing), so one
# material serves every copy in the city. Timber staves carry a vertex colour so
# the tanks are not one flat brown.
#
#   blender -b --python blender/build_kit.py
import bpy, bmesh, math, os, random
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "assets", "kit")
rng = random.Random(7)

bpy.ops.wm.read_factory_settings(use_empty=True)
MATS = {}


def mat(name, col):
    if name not in MATS:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*col, 1.0)
        MATS[name] = m
    return MATS[name]


COLS = {
    "timber": (0.32, 0.2, 0.12), "steel": (0.08, 0.08, 0.09), "brick": (0.45, 0.2, 0.14),
    "coping": (0.6, 0.58, 0.54), "door": (0.12, 0.14, 0.13), "metal": (0.55, 0.56, 0.56),
    "louvre": (0.3, 0.31, 0.32), "fan": (0.04, 0.04, 0.045), "roofing": (0.18, 0.18, 0.19),
    "pot": (0.55, 0.28, 0.16), "glass": (0.2, 0.25, 0.28), "slab": (0.6, 0.6, 0.58),
    "railglass": (0.45, 0.52, 0.55), "foliage": (0.1, 0.22, 0.07), "chair": (0.2, 0.2, 0.21),
    "canvas": (0.85, 0.82, 0.74), "balslab": (0.8, 0.8, 0.78), "fascia": (0.12, 0.12, 0.13),
    "twig": (.16, .105, .04), "seedhead": (.54, .38, .12), "weedblade": (.25, .32, .13),
    "tankcoat": (.19, .36, .39), "safety": (.92, .39, .036),
    "stoop": (0.42, 0.3, 0.24), "condenser": (1, 1, 1),
}


class Part:
    """One kit part: a bmesh with a material slot per name and a vertex colour layer."""

    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")
        self.slots = []
        self.stave_faces = []

    def _slot(self, m):
        if m not in self.slots:
            self.slots.append(m)
        return self.slots.index(m)

    def _paint(self, faces, m, tint):
        k = self._slot(m)
        for f in faces:
            f.material_index = k
            for lp in f.loops:
                lp[self.col] = (*tint, 1.0)

    def box(self, m, c, s, rot=0.0, tint=(1, 1, 1)):
        """an axis box centred at c (x, y, z-centre), size s, turned rot about z"""
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        vs = r["verts"]
        M = Matrix.Translation(Vector(c)) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Diagonal((*s, 1.0))
        bmesh.ops.transform(self.bm, matrix=M, verts=vs)
        self._paint({f for v in vs for f in v.link_faces}, m, tint)

    def beam(self, m, a, b, w):
        """a square bar from point a to point b, w thick"""
        a, b = Vector(a), Vector(b)
        d = b - a
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        vs = r["verts"]
        q = Vector((0, 0, 1)).rotation_difference(d.normalized())
        M = Matrix.Translation((a + b) / 2) @ q.to_matrix().to_4x4() @ Matrix.Diagonal((w, w, d.length, 1.0))
        bmesh.ops.transform(self.bm, matrix=M, verts=vs)
        self._paint({f for v in vs for f in v.link_faces}, m, (1, 1, 1))

    def cyl(self, m, c, r1, r2, h, seg=16, cap=True, tint=(1, 1, 1)):
        res = bmesh.ops.create_cone(self.bm, cap_ends=cap, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h)
        vs = res["verts"]
        bmesh.ops.translate(self.bm, vec=Vector(c) + Vector((0, 0, h / 2)), verts=vs)
        self._paint({f for v in vs for f in v.link_faces}, m, tint)

    def staves(self, m, z0, r, h, n):
        """a timber tank wall: n separate staves, each its own shade, slightly proud of the next"""
        for i in range(n):
            a0 = i * 2 * math.pi / n
            a1 = (i + 1) * 2 * math.pi / n
            rr = r * (1.0 + 0.012 * rng.random())
            p0 = Vector((math.cos(a0) * rr, math.sin(a0) * rr, 0))
            p1 = Vector((math.cos(a1) * rr, math.sin(a1) * rr, 0))
            k = 0.82 + 0.18 * rng.random()
            shade = (k, k * (0.92 + 0.1 * rng.random()), k * (0.85 + 0.15 * rng.random()))
            vs = [self.bm.verts.new(p0 + Vector((0, 0, z0))), self.bm.verts.new(p1 + Vector((0, 0, z0))),
                  self.bm.verts.new(p1 + Vector((0, 0, z0 + h))), self.bm.verts.new(p0 + Vector((0, 0, z0 + h)))]
            f = self.bm.faces.new(vs)
            self._paint([f], m, shade)
            self.stave_faces.append(f)

    def save(self):
        me = bpy.data.meshes.new(self.name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        # Each stave is an isolated open quad. Blender can choose either
        # winding when recalculating disconnected faces. Preserve the outer
        # face so the camera never sees the dark backing through the shell.
        for face in self.stave_faces:
            face.normal_update()
            if face.normal.xy.dot(face.calc_center_median().xy) < 0:
                face.normal_flip()
        self.bm.to_mesh(me)
        self.bm.free()
        if len(me.color_attributes):
            me.color_attributes.active_color_index = 0
            me.color_attributes.render_color_index = 0
        for s in self.slots:
            me.materials.append(mat(s, COLS[s]))
        ob = bpy.data.objects.new(self.name, me)
        bpy.context.scene.collection.objects.link(ob)
        for p in me.polygons:
            p.use_smooth = False
        return ob


def water_tank():
    """the New York roof tank: cedar staves and steel hoops on a braced steel stand, a conical hat"""
    p = Part("tank")
    R, Z0, H = 1.75, 3.1, 3.6
    # the stand: four legs, two cross-braced frames, two beams under the tank, a deck
    L = 1.35
    for sx in (-1, 1):
        for sy in (-1, 1):
            p.beam("steel", (sx * L, sy * L, 0), (sx * L, sy * L, Z0 - 0.25), 0.2)
            p.box("steel", (sx * L, sy * L, 0.05), (0.45, 0.45, 0.1))   # base plate
    for s in (-1, 1):
        p.beam("steel", (-L, s * L, 0.3), (L, s * L, Z0 - 0.5), 0.07)
        p.beam("steel", (L, s * L, 0.3), (-L, s * L, Z0 - 0.5), 0.07)
        p.beam("steel", (s * L, -L, 0.3), (s * L, L, Z0 - 0.5), 0.07)
        p.beam("steel", (s * L, L, 0.3), (s * L, -L, Z0 - 0.5), 0.07)
        p.box("steel", (0, s * L, Z0 - 0.2), (2 * L + 0.3, 0.22, 0.32))
        p.box("steel", (s * 0.7, 0, Z0 - 0.02), (0.18, 2 * L + 0.3, 0.12))
    p.cyl("timber", (0, 0, Z0 - 0.08), R + 0.05, R + 0.05, 0.12, seg=24, tint=(0.7, 0.62, 0.55))   # floor
    p.staves("timber", Z0, R, H, 28)
    p.cyl("timber", (0, 0, Z0 + 0.15), R - 0.02, R - 0.02, H - 0.3, seg=28, cap=False, tint=(0.4, 0.33, 0.28))   # inside face
    for k in range(6):   # steel hoops, closer near the bottom where the pressure is
        z = Z0 + 0.25 + H * (1 - (1 - k / 6.0) ** 1.4) * 0.92
        p.cyl("steel", (0, 0, z), R + 0.035, R + 0.035, 0.05, seg=28, cap=False)
    p.cyl("timber", (0, 0, Z0 + H), R + 0.16, 0.08, 1.25, seg=28, tint=(0.55, 0.47, 0.4))   # the hat
    p.cyl("steel", (0, 0, Z0 + H + 1.2), 0.07, 0.03, 0.4, seg=6)
    # the access ladder up one leg
    x = R + 0.12
    for s in (-0.22, 0.22):
        p.beam("steel", (x, s, 0.1), (x, s, Z0 + H + 0.2), 0.04)
    z = 0.4
    while z < Z0 + H:
        p.beam("steel", (x, -0.22, z), (x, 0.22, z), 0.03)
        z += 0.35
    return p.save()


def bulkhead():
    """the stair bulkhead: a brick box with a steel door, a slab roof and coping"""
    p = Part("bulkhead")
    W, D, H = 3.4, 4.0, 2.9
    p.box("brick", (0, 0, H / 2), (W, D, H))
    p.box("coping", (0, 0, H + 0.08), (W + 0.18, D + 0.18, 0.16))
    p.box("roofing", (0, 0, H + 0.17), (W, D, 0.02))
    p.box("door", (W / 2 + 0.01, 0.6, 1.05), (0.06, 0.95, 2.1))
    p.box("coping", (W / 2 + 0.03, 0.6, 2.18), (0.1, 1.15, 0.12))   # lintel
    p.box("metal", (-W / 2 + 0.6, -D / 2 + 0.6, H + 0.5), (0.35, 0.35, 0.6))   # roof vent
    # Flashing and opposed high vents inside the existing stair slot.
    # Use the door finish in shadow and fold the rain blades in metal.
    p.box("roofing", (0,0,.105), (W+.14,D+.14,.21))
    for sign in (-1,1):
        x, y = sign*.55, sign*D/2
        p.box("door", (x,y+sign*.02,2.06), (1.22,.05,.74))
        for z in (1.80,1.98,2.16,2.34):
            p.box("metal",(x,y+sign*.075,z),(1.25,.12,.048))
    return p.save()


def shed_stair():
    """A narrow masonry overrun with a pitched copper cap, clerestory
    and shared flue cheek. All projections fit the 3.8 x 4.4 m slot."""
    p = Part("shed_stair")
    # Fold down toward the last flight. Match the cheek and cap exactly.
    def rake(material, x, y, z, w, d, h, tint, underside=False):
        part = bmesh.ops.create_cube(p.bm, size=1.0)
        vs = part["verts"]
        for v in vs:
            v.co.x = x + v.co.x*w
            v.co.y = y + v.co.y*d
            v.co.z = z + v.co.z*h + (.27*v.co.y if v.co.z > 0 or underside else 0)
        p._paint({f for v in vs for f in v.link_faces}, material, tint)

    # Brick and one vertex-coloured metal surface for all the small work.
    m = "condenser"
    copper = (.35, .43, .405)
    lead = (.26, .27, .28)
    edge = (.56, .55, .49)
    rake("brick", -.16, 0, 1.29, 2.66, 3.88, 2.58, (1, 1, 1))
    p.box(m, (-.16, 0, .14), (2.85, 4.06, .28), tint=lead)
    rake(m, -.16, 0, 2.63, 2.92, 4.13, .13, copper, True)
    for i in range(-2, 3):
        rake(m, -.16+i*.59, 0, 2.725, .043, 4.11, .075, edge, True)
    p.box(m, (1.19, .92, 1.11), (.09, 1.16, 2.22), tint=lead)
    p.box(m, (1.24, .92, 1.08), (.05, .94, 2.16), tint=(.21, .27, .26))
    p.box(m, (1.36, .92, 2.27), (.55, 1.39, .11), tint=edge)
    p.box(m, (1.285, .56, .98), (.05, .08, .35), tint=edge)
    p.box(m, (-.16, 1.95, 2.39), (2.05, .07, .76), tint=(.16, .20, .22))
    for i in range(-2, 3):
        p.box(m, (-.16+i*.49, 2.0, 2.39), (.059, .06, .78), tint=edge)
    p.box(m, (-.16, 2.015, 1.98), (2.25, .22, .097), tint=edge)
    p.box("brick", (1.43, -1.2, 1.63), (.62, 1.12, 3.26))
    p.box(m, (1.43, -1.2, 3.32), (.81, 1.30, .13), tint=edge)
    for y in (-1.48, -.92):
        p.cyl(m, (1.43, y, 3.38), .19, .155, .40, 8, tint=(.51, .32, .24))
        p.cyl(m, (1.43, y, 3.775), .116, .116, .01, 8, tint=(.1, .09, .085))
    return p.save()


def stair_core(metal):
    """A 3.4 x 4 m stair overrun, discharge facing +X. Keep within the
    existing bulkhead slot including blade tips and canopy drip edges."""
    p = Part("vented_stair" if metal else "daylight_stair")
    p.box("roofing", (0, 0, .14), (3.56, 4.12, .28))
    if metal:
        # A zinc stair under a folded metal cap. The high end is a
        # continuous exhaust clerestory with blades and folded jambs.
        p.box("metal", (0, 0, 1.29), (3.34, 3.94, 2.08))
        p.box("steel", (0, 0, 2.45), (3.28, 3.88, .4))
        for sign in (-1, 1):
            for j in range(7):
                x = (j - 3) * .54
                p.box("louvre", (x, sign * 1.99, 1.31), (.042, .06, 2.08))
            for j in range(3):
                p.box("metal", (0, sign * 2.0, 2.35 + j * .13), (3.5, .22, .053))
                p.box("metal", (sign * 1.69, 0, 2.35 + j * .13), (.22, 4.1, .053))
        p.box("metal", (0, 0, 2.7), (3.68, 4.26, .14))
        p.box("roofing", (0, 0, 2.78), (3.46, 4.08, .04))
        # Hood over the exhaust on the back half of the roof.
        p.box("steel", (-.79, 0, 2.96), (1.32, 3.5, .34))
        for j in range(4):
            p.box("louvre", (-.79, 0, 2.85 + j * .085), (1.45, 3.58, .044))
        p.box("metal", (-.79, 0, 3.16), (1.55, 3.71, .09))
    else:
        # Precast cheek walls rise past the recessed glazed stair landing.
        p.box("slab", (0, 0, 1.29), (3.32, 3.82, 2.1))
        p.box("glass", (0, 0, 2.75), (3.16, 3.74, .86))
        for sign in (-1, 1):
            p.box("slab", (sign * 1.65, 0, 1.76), (.16, 4.06, 3.12))
            for j in range(-2, 3):
                p.box("steel", (j * .59, sign * 1.9, 2.75), (.05, .1, .86))
            p.box("slab", (0, sign * 1.98, 2.32), (3.42, .23, .1))
        p.box("slab", (0, 0, 3.21), (3.58, 4.24, .16))
        p.box("roofing", (0, 0, 3.3), (3.24, 3.94, .035))
    p.box("door", (1.716, .44, 1.07), (.15, 1.06, 2.14))
    p.box("metal", (1.78, .82, 1.0), (.06, .05, .39))
    p.box("metal", (1.72, .44, 2.21), (.35, 1.32, .082))
    return p.save()


def intake_house():
    """Postwar lift overrun with a setback intake plenum and hoist hatch."""
    p = Part("intake_house")
    p.box("roofing", (0, 0, .12), (4.46, 5.20, .24))
    p.box("slab", (0, 0, 1.45), (4.28, 5.02, 2.54))
    for side in [-1, 1]:
        for x in [-1.09, 0, 1.09]:
            p.box("louvre", (x, side*2.512, 1.46), (.027, .012, 2.48))
    p.box("steel", (2.16, 1.13, 1.13), (.09, 1.26, 2.24))
    p.box("metal", (2.25, 1.13, 2.32), (.42, 1.60, .095))
    p.box("metal", (0, 0, 2.76), (4.53, 5.26, .13))
    p.box("roofing", (0, 0, 2.85), (4.35, 5.06, .08))
    p.box("steel", (-.55, 0, 3.48), (2.92, 4.60, 1.25))
    for i in range(6):
        p.box("louvre", (-.55, 0, 3.02+i*.182), (3.12, 4.82, .069))
    for x in [-2.09, -.56, .99]:
        for s in [-1, 1]:
            p.box("metal", (x, s*2.41, 3.49), (.085, .08, 1.23))
    for y in [-2.34, -.78, .78, 2.34]:
        for x in [-2.10, 1.01]:
            p.box("metal", (x, y, 3.49), (.08, .09, 1.23))
    p.box("metal", (-.55, 0, 4.14), (3.31, 4.99, .16))
    p.box("roofing", (-.55, 0, 4.23), (3.08, 4.76, .05))
    p.box("louvre", (-.78, .94, 4.33), (1.48, 1.79, .20))
    p.box("metal", (-.78, .94, 4.49), (1.58, 1.86, .13))
    for y in [-1.46, -.86]:
        p.cyl("metal", (1.54, y, 2.86), .149, .149, 1.06, seg=10)
        p.cyl("steel", (1.54, y, 3.90), .26, .21, .14, seg=10)
    return p.save()


def monitor_stair():
    """Standing seam stair hood with a raised glazed daylight strip."""
    p = Part("monitor_stair")
    p.box("louvre", (0, 0, 1.35), (3.26, 3.94, 2.7))
    p.box("steel", (1.65, -.68, 1.11), (.08, 1.18, 2.22))
    p.box("metal", (1.72, -.68, 2.27), (.33, 1.42, .08))
    for s in [-1, 1]:
        for x in [-1.56, -.78, 0, .78, 1.56]:
            p.box("metal", (x, s*1.995, 1.36), (.045, .075, 2.67))
    p.box("metal", (0, 0, 2.73), (3.53, 4.12, .14))
    p.box("louvre", (0, 0, 2.815), (3.41, 4.0, .04))
    p.box("glass", (-.52, 0, 3.21), (1.67, 3.68, .80))
    p.box("metal", (-.52, 0, 3.66), (1.96, 3.99, .139))
    for y in [-1.82, -.91, 0, .91, 1.82]:
        for x in [-1.36, .32]:
            p.box("steel", (x, y, 3.21), (.078, .083, .797))
        p.box("louvre", (1.02, y, 2.864), (1.29, .042, .077))
        p.box("louvre", (-.52, y, 3.751), (1.96, .042, .065))
    return p.save()


def air_bank():
    """Three-fan air-cooled chiller on rails, pipe header on the service side."""
    p = Part("air_bank")
    for y in [-1.05, 1.05]:
        p.box("condenser", (0, y, .185), (5.04, .21, .37), tint=(.105, .13, .14))
    p.box("condenser", (0, 0, .45), (5.17, 2.76, .18), tint=(.64, .66, .65))
    p.box("condenser", (0, 0, 1.29), (4.97, 2.55, 1.52), tint=(.105, .13, .14))
    for y in [-1.30, 1.30]:
        for i in range(9):
            p.box("condenser", (0, y, .61+.16*i), (4.95, .112, .065), tint=(.36, .39, .40))
        for x in [-2.45, -.82, .82, 2.45]:
            p.box("condenser", (x, y, 1.27), (.093, .19, 1.53), tint=(.64, .66, .65))
    p.box("condenser", (0, 0, 2.066), (5.18, 2.84, .142), tint=(.64, .66, .65))
    # Cylinder origins are at the base. Leave the dark intake visible above the rim.
    for x in [-1.65, 0, 1.65]:
        p.cyl("condenser", (x, 0, 2.105), .79, .734, .32, seg=16, tint=(.36, .39, .40))
        p.cyl("condenser", (x, 0, 2.419), .655, .655, .042, seg=16, tint=(.105, .13, .14))
        p.cyl("condenser", (x, 0, 2.50), .13, .13, .12, seg=10, tint=(.64, .66, .65))
        for i in range(3):
            p.box("condenser", (x, 0, 2.486), (1.41, .063, .057), i*math.pi/3, tint=(.58, .60, .59))
    for z in [.85, 1.36]:
        p.beam("metal", (-2.49, -1.62, z), (2.49, -1.62, z), .13)
        for x in [-2.43, 0, 2.43]:
            p.beam("metal", (x, -1.62, z), (x, -1.22, z), .13)
    return p.save()


def machine_room():
    """the elevator machine room over the shaft: taller, louvred, a hoist beam"""
    p = Part("machine_room")
    W, D, H = 4.6, 5.4, 3.8
    p.box("brick", (0, 0, H / 2), (W, D, H))
    p.box("coping", (0, 0, H + 0.1), (W + 0.2, D + 0.2, 0.2))
    p.box("roofing", (0, 0, H + 0.21), (W, D, 0.02))
    for s in (-1, 1):
        p.box("louvre", (s * (W / 2 + 0.01), -0.8, H - 1.1), (0.08, 1.6, 0.9))
    p.box("door", (W / 2 + 0.01, 1.5, 1.05), (0.06, 0.95, 2.1))
    # Flash the wall feet. Discharge through a raised metal cowl with
    # three rain lips, leaving the service door on the clear side.
    p.box("roofing", (0, 0, .15), (W + .28, D + .28, .30))
    p.box("coping", (2.34, 1.5, 2.2), (.29, 1.32, .15))
    for sign in (-1, 1):
        for i in range(4):
            p.box("metal", (sign*2.36, -.8, 2.57+i*.22), (.16, 1.66, .065))
    p.box("louvre", (.8, .9, H+.66), (1.32, 1.08, .94))
    for i in range(3):
        p.box("metal", (.8, .9, H+.68+i*.235), (1.53, 1.28, .095))
    p.cyl("metal", (-1.2, -1.5, H + 0.2), 0.18, 0.18, 1.4, seg=10)
    p.cyl("metal", (-1.2, -1.5, H + 1.6), 0.32, 0.32, 0.12, seg=10)
    return p.save()


def rtu():
    """Packaged air handler with a lower condenser bay and a sloping intake hood."""
    p = Part("rtu")
    p.box("roofing", (-.18, 0, .115), (3.04, 1.76, .23))
    p.box("metal", (-.18, 0, .27), (2.92, 1.64, .08))
    # The coil wraps around three sides beneath the axial fan and its guard.
    p.box("louvre", (-.91, 0, .72), (1.4, 1.54, .82))
    p.box("metal", (-.91, 0, 1.185), (1.46, 1.64, .11))
    p.cyl("fan", (-.91, 0, 1.24), .60, .55, .075, seg=14)
    for i, angle in enumerate((math.pi / 4, -math.pi / 4)):
        p.box("louvre", (-.91, 0, 1.33 + .005 * i), (1.18, .045, .04), rot=angle)
    p.cyl("metal", (-.91, 0, 1.31), .12, .12, .075, seg=6)
    # Raised filter cabinet with removable service panels on both flanks.
    p.box("metal", (.52, 0, .89), (1.4, 1.6, 1.16))
    p.box("louvre", (.52, 0, 1.5), (1.48, 1.68, .06))
    for s in (-1, 1):
        # The bevelled gasket seats just inside the cabinet skin.
        corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        panel = [[p.bm.verts.new((.37 + x * w, s * y, .89 + z * h)) for x, z in corners]
                 for w, y, h in ((.43, .795, .475), (.39, .84, .435))]
        p._paint([p.bm.faces.new(panel[1])], "metal", (1, 1, 1))
        rim = [p.bm.faces.new((panel[0][i-1], panel[0][i], panel[1][i], panel[1][i-1]))
               for i in range(4)]
        p._paint(rim + [p.bm.faces.new(panel[0])], "louvre", (1, 1, 1))
    # Taper the rain hood towards its screened intake.
    hood = bmesh.ops.create_cube(p.bm, size=1.0)["verts"]
    for v in hood:
        outer = v.co.x > 0
        v.co = (1.73 if outer else 1.22, v.co.y * 1.28,
                .50 if v.co.z < 0 else (1.02 if outer else 1.36))
    p._paint({f for v in hood for f in v.link_faces}, "metal", (1, 1, 1))
    p.box("fan", (1.74, 0, .74), (.04, 1.13, .37))
    return p.save()


def twin_cooler():
    """Twin axial condenser bank on galvanized rails. Fits the RTU service slot."""
    p = Part("twin_cooler")
    # Bake the finish into one surface to keep all the fans in one batch.
    m = "condenser"
    case = (.70, .69, .64)
    channel = (.40, .41, .39)
    coil = (.235, .26, .28)
    shadow = (.095, .10, .105)
    for sign in (-1, 1):
        p.box(m, (0, sign*.61, .11), (3.44, .19, .22), tint=channel)
    p.box(m, (0, 0, .29), (3.34, 1.64, .14), tint=case)
    p.box(m, (-.14, 0, .88), (2.96, 1.55, 1.04), tint=coil)
    for x in (-1.61, -.14, 1.33):
        p.box(m, (x, 0, .88), (.092, 1.61, 1.04), tint=case)
    # Isolator cabinet on one end and a removable access door.
    p.box(m, (1.5, 0, .88), (.30, 1.48, 1.04), tint=case)
    p.box(m, (1.665, 0, .88), (.04, .97, .86), tint=channel)
    p.box(m, (0, 0, 1.46), (3.44, 1.7, .12), tint=case)
    for x in (-.88, .60):
        p.cyl(m, (x, 0, 1.51), .69, .63, .15, seg=12, tint=channel)
        p.cyl(m, (x, 0, 1.66), .57, .57, .025, seg=12, tint=shadow)
        p.box(m, (x, 0, 1.706), (1.21, .054, .048), rot=.62, tint=channel)
        p.cyl(m, (x, 0, 1.71), .102, .102, .06, seg=6, tint=case)
    return p.save()


def ridge_light():
    """A hipped steel rooflight with a flashed curb and capped glazing bars."""
    p = Part("ridge_light")
    p.box("roofing", (0, 0, .15), (6.24, 2.36, .30))
    p.box("metal", (0, 0, .335), (6.32, 2.46, .11))
    # Six shared vertices keep both hips tight to the sloped lights.
    points = [(-3, -1.1, .39), (3, -1.1, .39), (3, 1.1, .39),
              (-3, 1.1, .39), (-2, 0, 1.38), (2, 0, 1.38)]
    v = [p.bm.verts.new(xyz) for xyz in points]
    for idx in [(0, 1, 5, 4), (1, 2, 5), (2, 3, 4, 5), (3, 0, 4), (3, 2, 1, 0)]:
        face = p.bm.faces.new([v[i] for i in idx])
        p._paint([face], "glass", (1, 1, 1))
    for s in (-1, 1):
        for i in range(-3, 4):
            x = i * 2 / 3
            p.beam("metal", (x, s * 1.1, .41), (x, 0, 1.40), .065)
        for side in (-1, 1):
            p.beam("metal", (3 * s, side * 1.1, .41), (2 * s, 0, 1.40), .095)
        p.beam("metal", (3 * s, 0, .41), (2 * s, 0, 1.40), .065)
    p.box("metal", (0, 0, 1.42), (4.14, .16, .12))
    return p.save()


def cooling_tower():
    """an office tower's cooling tower: louvred cell on a steel dunnage, fan stacks on top"""
    p = Part("cooling_tower")
    W, D, H, Z = 5.0, 3.2, 3.0, 0.9
    for x in (-W / 2 + 0.3, 0, W / 2 - 0.3):
        for y in (-D / 2 + 0.3, D / 2 - 0.3):
            p.box("steel", (x, y, Z / 2), (0.22, 0.22, Z))
    for y in (-D / 2 + 0.3, D / 2 - 0.3):
        p.box("steel", (0, y, Z - 0.1), (W + 0.4, 0.25, 0.25))
    # Twin evaporative cells. Recess the fan deck between pressed
    # side panels. Model the inlets as a dark bank under light blades.
    m = "condenser"
    case = (.61, .63, .62)
    rib = (.70, .71, .69)
    intake = (.23, .25, .25)
    p.box(m, (0, 0, 1.02), (W, D, .27), tint=case)
    p.box(m, (0, 0, 2.12), (4.84, 3.04, 2.0), tint=intake)
    p.box(m, (0, 0, 3.48), (W, D, .84), tint=case)
    p.box(m, (0, 0, 3.94), (5.13, 3.34, .105), tint=rib)
    for sign in (-1, 1):
        for i in range(6):
            z = 1.32 + i*.315
            p.box(m, (0, sign*1.57, z), (4.92, .27, .109), tint=case)
            p.box(m, (sign*2.45, 0, z), (.28, 3.11, .109), tint=case)
        for x in (-2.44, 0, 2.44):
            p.box(m, (x, sign*1.64, 2.54), (.14, .18, 2.79), tint=rib)
        x = sign*W/4
        p.cyl(m, (x, 0, 3.98), 1.16, 1.04, .59, 16, tint=case)
        p.cyl(m, (x, 0, 4.56), 1.09, 1.09, .093, 16, tint=rib)
        p.cyl(m, (x, 0, 4.65), .97, .97, .025, 16, tint=(.11, .13, .14))
        for ang in (0, math.pi/3, -math.pi/3):
            p.box(m, (x, 0, 4.70), (2.06, .064, .065), rot=ang, tint=(.47,.49,.48))
        p.cyl(m, (x, 0, 4.71), .22, .22, .11, 8, tint=case)
    return p.save()


def vents():
    """plumbing stacks and a mushroom exhaust, the clutter on every roof"""
    p = Part("vents")
    for (x, y, h, r) in ((0, 0, 1.1, 0.08), (0.5, 0.3, 0.8, 0.06), (-0.4, 0.5, 1.3, 0.1)):
        p.cyl("metal", (x, y, 0), r, r, h, seg=8)
    p.cyl("metal", (1.3, -0.4, 0), 0.25, 0.25, 0.7, seg=12)
    p.cyl("metal", (1.3, -0.4, 0.7), 0.5, 0.15, 0.3, seg=12)
    p.box("roofing", (1.3, -0.4, 0.05), (0.8, 0.8, 0.1))
    return p.save()


def _rail_run(p, a, b, h, posts=True, m="steel"):
    """a railing from a to b (z = deck level): top rail, mid rail, posts, thin pickets"""
    a, b = Vector(a), Vector(b)
    d = b - a
    L = d.length
    p.beam(m, a + Vector((0, 0, h)), b + Vector((0, 0, h)), 0.035)
    p.beam(m, a + Vector((0, 0, 0.12)), b + Vector((0, 0, 0.12)), 0.025)
    n = max(1, int(L / 0.12))
    for i in range(n + 1):
        q = a + d * (i / n)
        p.beam(m, q + Vector((0, 0, 0.1)), q + Vector((0, 0, h)), 0.016 if (i % 8) else 0.035)


def _fire_escape(name, ladder):
    """one storey of a New York fire escape: a slatted platform the width of two bays, railings
    round it, and the stair down to the platform below (or, on the lowest, a counterweighted drop
    ladder). Stands on z = 0 at the wall (y = 0), reaches out along -y; x along the wall."""
    p = Part(name)
    W, D, F = 5.4, 1.15, 3.55
    # the platform: steel bars as a deck, angle frame round it, brackets back into the wall
    for i in range(14):
        y = -0.06 - i * (D - 0.1) / 13
        p.box("steel", (0, y, 0.0), (W, 0.035, 0.03))
    p.box("steel", (0, -D, 0.0), (W + 0.04, 0.05, 0.08))
    for x in (-W / 2, W / 2):
        p.box("steel", (x, -D / 2, 0.0), (0.05, D, 0.08))
    for x in (-W / 2 + 0.3, 0.0, W / 2 - 0.3):
        p.beam("steel", (x, -0.02, -0.65), (x, -D + 0.05, -0.02), 0.05)   # diagonal bracket
    # railings: the front and both ends
    _rail_run(p, (-W / 2, -D, 0), (W / 2, -D, 0), 0.95)
    _rail_run(p, (-W / 2, -0.05, 0), (-W / 2, -D, 0), 0.95)
    _rail_run(p, (W / 2, -0.05, 0), (W / 2, -D, 0), 0.95)
    if ladder:
        # the drop ladder, hooked up under the platform's end, and its counterweight arm
        x0 = W / 2 - 0.55
        for s in (-0.22, 0.22):
            p.beam("steel", (x0 + s, -D + 0.25, -2.4), (x0 + s, -D + 0.25, 0.9), 0.035)
        z = -2.3
        while z < 0.9:
            p.beam("steel", (x0 - 0.22, -D + 0.25, z), (x0 + 0.22, -D + 0.25, z), 0.022)
            z += 0.3
        p.beam("steel", (x0, -D + 0.25, 0.9), (x0 - 1.2, -D + 0.25, 1.4), 0.04)
        p.box("steel", (x0 - 1.25, -D + 0.25, 1.4), (0.25, 0.12, 0.2))
    else:
        # the stair down to the platform below: stringers and treads, inside the railing line
        top = Vector((-W / 2 + 0.6, -D + 0.42, 0.0))
        bot = Vector((W / 2 - 1.0, -D + 0.42, -F))
        for s in (-0.3, 0.3):
            p.beam("steel", top + Vector((0, s, 0)), bot + Vector((0, s, 0)), 0.06)
        n = 13
        for i in range(1, n):
            q = top + (bot - top) * (i / n)
            p.box("steel", (q.x, q.y, q.z), (0.22, 0.62, 0.025))
        p.beam("steel", top + Vector((0, -0.32, 0.9)), bot + Vector((0, -0.32, 0.9)), 0.03)   # handrail
    return p.save()


def fire_escape_mid():
    return _fire_escape("fire_escape", False)


def fire_escape_low():
    return _fire_escape("fire_escape_low", True)


def canopy():
    """a lobby's canopy: a slab on two steel rods back to the wall, a lit soffit, a fascia"""
    p = Part("canopy")
    W, D = 4.6, 2.6
    p.box("metal", (0, -D / 2, 0.0), (W, D, 0.32))
    p.box("fan", (0, -D / 2, -0.17), (W - 0.2, D - 0.2, 0.02))       # dark soffit
    for x in (-W / 2 + 0.5, W / 2 - 0.5):
        p.beam("steel", (x, -D + 0.2, 0.15), (x, -0.02, 1.6), 0.04)   # tie rods to the wall
        p.cyl("metal", (x * 0.6, -D / 2, -0.2), 0.12, 0.12, 0.04, seg=10)   # downlights
    return p.save()


def chimney():
    """a brick chimney stack on a pre-war party wall: corbelled cap, two clay pots"""
    p = Part("chimney")
    W, D, H = 0.9, 0.55, 1.9
    p.box("brick", (0, 0, H / 2), (W, D, H))
    p.box("brick", (0, 0, H - 0.12), (W + 0.12, D + 0.12, 0.24))
    p.box("coping", (0, 0, H + 0.04), (W + 0.06, D + 0.06, 0.08))
    for x in (-0.2, 0.2):
        p.cyl("pot", (x, 0, H + 0.08), 0.12, 0.1, 0.45, seg=10)
    return p.save()


def hatch():
    """a roof hatch and a skylight curb"""
    p = Part("hatch")
    p.box("roofing", (0, 0, 0.3), (1.0, 1.0, 0.6))
    p.box("metal", (0, 0, 0.62), (1.05, 1.05, 0.06))
    p.box("roofing", (1.6, 0.2, 0.22), (1.4, 1.0, 0.44))
    p.box("glass", (1.6, 0.2, 0.5), (1.3, 0.9, 0.12))
    return p.save()


def steps():
    """a walk-up's stoop, on the wall at y = 0 reaching out along -y: a landing at 0.68 m and three
    more 17 cm risers on 30 cm treads (NYC building code risers 7-7.75 in), in brownstone; each
    tread's nosing overhangs its riser 4 cm (a shadow line under it) and is worn a centimetre
    lower in the middle where feet go; cheek walls, iron railings with balusters every 12 cm and a
    newel post at the foot"""
    p = Part("steps")
    W, R, T, LD = 1.8, 0.17, 0.30, 0.95
    for i in range(4):
        z = R * (4 - i)
        d = LD + T * i
        p.box("stoop", (0, -(d - 0.04) / 2, (z - 0.04) / 2), (W, d - 0.04, z - 0.04))   # the riser and the mass behind it
        # the tread slab: full width at the ends, a centimetre lower across the worn middle
        for x0, x1, dz in ((-W / 2, -0.45, 0.0), (-0.45, 0.45, -0.01), (0.45, W / 2, 0.0)):
            p.box("stoop", ((x0 + x1) / 2, -(d + 0.04) / 2 + 0.02, z - 0.02 + dz / 2), (x1 - x0, d + 0.04, 0.04 + dz))
    for sx in (-1, 1):
        x = sx * (W / 2 + 0.11)
        for i in range(4):   # the cheek wall, stepping with the stair
            z = R * (4 - i) + 0.12
            d = LD + T * i
            p.box("stoop", (x, -d / 2, z / 2), (0.22, d, z))
        foot = (x, -(LD + T * 3) + 0.06, R + 0.12)
        top = (x, -LD + 0.1, R * 4 + 0.12)
        p.box("steel", (foot[0], foot[1], foot[2] + 0.5), (0.07, 0.07, 1.0))      # the newel post
        p.cyl("steel", (foot[0], foot[1], foot[2] + 1.04), 0.05, 0.05, 0.08, seg=8)
        rh = 0.9
        p.beam("steel", (foot[0], foot[1], foot[2] + rh), (top[0], top[1], top[2] + rh), 0.035)
        p.beam("steel", (top[0], top[1], top[2] + rh), (x, -0.05, top[2] + rh), 0.035)
        p.beam("steel", (foot[0], foot[1], foot[2] + 0.08), (top[0], top[1], top[2] + 0.08), 0.02)
        p.beam("steel", (top[0], top[1], top[2] + 0.08), (x, -0.05, top[2] + 0.08), 0.02)
        n = 20
        for k in range(1, n):
            y = foot[1] + (-0.05 - foot[1]) * k / n
            zb = foot[2] + (top[2] - foot[2]) * min(1.0, (y - foot[1]) / (top[1] - foot[1]))
            p.box("steel", (x, y, zb + rh / 2), (0.018, 0.018, rh))
    return p.save()


def balcony():
    """a post-war apartment balcony: a cantilevered slab with a drip edge, a steel rail with a
    glass or bar infill, on the wall at y = 0, reaching out along -y; x along the wall"""
    p = Part("balcony")
    W, D = 2.7, 1.35
    p.box("balslab", (0, -D / 2, 0.075), (W, D, 0.15))       # a 15 cm slab, painted, flush to the wall
    p.box("fascia", (0, -D + 0.12, -0.012), (W - 0.04, 0.025, 0.025))   # the drip groove under the edge
    p.box("steel", (0, -D + 0.05, 1.2), (W, 0.05, 0.05))        # top rail, 1.05 m over the slab
    for x in (-W / 2 + 0.03, W / 2 - 0.03):
        p.box("steel", (x, -D / 2, 1.2), (0.05, D, 0.05))
    for i in range(23):
        x = -W / 2 + 0.06 + i * (W - 0.12) / 22
        p.box("steel", (x, -D + 0.05, 0.68), (0.02, 0.02, 1.04))
    for i in range(10):
        y = -0.1 - i * (D - 0.2) / 9
        for x in (-W / 2 + 0.03, W / 2 - 0.03):
            p.box("steel", (x, y, 0.68), (0.02, 0.02, 1.04))
    return p.save()


def export(ob):
    for o in bpy.context.scene.objects:
        o.select_set(o == ob)
    bpy.context.view_layer.objects.active = ob
    path = os.path.join(OUT, ob.name + ".glb")
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format="GLB",
                              export_vertex_color="ACTIVE", export_all_vertex_colors=False,
                              export_apply=True)
    print("KIT", path, len(ob.data.polygons), "faces")


def balcony_glass():
    """a post-1990 balcony: the same cantilevered slab, a frameless glass balustrade in a steel
    shoe with a slim top rail, glass returns at the ends"""
    p = Part("balcony_glass")
    W, D = 2.7, 1.5
    p.box("balslab", (0, -D / 2, 0.09), (W, D, 0.2))            # a 20 cm slab, soffit painted like its edge
    p.box("fascia", (0, -D - 0.005, 0.165), (W + 0.01, 0.012, 0.05))  # a 5 cm bronze-grey fascia, flush with the edge
    p.box("fascia", (0, -D + 0.12, -0.022), (W - 0.04, 0.025, 0.025))   # the drip groove
    p.box("fascia", (0, -D + 0.04, 0.21), (W, 0.05, 0.04))          # the shoe
    p.box("railglass", (0, -D + 0.04, 0.68), (W - 0.04, 0.02, 0.9))
    p.box("fascia", (0, -D + 0.04, 1.14), (W, 0.035, 0.03))         # the cap rail
    for x in (-W / 2 + 0.01, W / 2 - 0.01):
        p.box("railglass", (x, -D / 2, 0.68), (0.02, D - 0.06, 0.9))
    return p.save()


def bal_plant():
    """potted plants on a balcony: a big pot with a shrub, a smaller one beside it"""
    p = Part("bal_plant")
    p.cyl("pot", (0, 0, 0), 0.22, 0.17, 0.4, seg=10)
    p.cyl("foliage", (0, 0, 0.38), 0.32, 0.2, 0.75, seg=8)
    p.cyl("pot", (0.45, 0.05, 0), 0.14, 0.11, 0.28, seg=8)
    p.cyl("foliage", (0.45, 0.05, 0.26), 0.2, 0.08, 0.4, seg=7)
    return p.save()


def bal_chairs():
    """a bistro table and two folding chairs"""
    p = Part("bal_chairs")
    p.cyl("steel", (0, 0, 0), 0.03, 0.03, 0.72, seg=6)
    p.cyl("chair", (0, 0, 0.7), 0.32, 0.32, 0.03, seg=12)
    for x in (-0.55, 0.55):
        p.box("chair", (x, 0, 0.45), (0.4, 0.4, 0.03))
        p.box("chair", (x + (0.18 if x > 0 else -0.18), 0, 0.68), (0.03, 0.38, 0.45))
        for dx in (-0.17, 0.17):
            for dy in (-0.17, 0.17):
                p.box("steel", (x + dx, dy, 0.22), (0.025, 0.025, 0.45))
    return p.save()


def bal_bike():
    """a bicycle leaning on the balustrade"""
    p = Part("bal_bike")
    for x in (-0.52, 0.52):
        p.box("fan", (x, 0, 0.34), (0.68, 0.04, 0.68))             # the wheels, seen side on
    p.beam("steel", (-0.52, 0, 0.34), (0.0, 0, 0.62), 0.035)
    p.beam("steel", (0.0, 0, 0.62), (0.52, 0, 0.34), 0.035)
    p.beam("steel", (-0.1, 0, 0.34), (0.0, 0, 0.62), 0.03)
    p.beam("steel", (0.45, 0, 0.62), (0.52, 0, 0.34), 0.03)
    p.beam("steel", (0.0, 0, 0.62), (-0.05, 0, 0.85), 0.03)
    p.box("chair", (-0.05, 0, 0.88), (0.22, 0.09, 0.05))          # the saddle
    p.beam("steel", (0.45, -0.25, 0.9), (0.45, 0.25, 0.9), 0.025)   # the bars
    return p.save()


def deck_planter():
    """a roof-terrace planter: a long cedar box, boxwood and grasses in it (x along it)"""
    p = Part("deck_planter")
    p.box("timber", (0, 0, 0.3), (2.4, 0.6, 0.6))
    p.box("timber", (0, 0, 0.61), (2.46, 0.66, 0.04))
    for x in (-0.8, 0.0, 0.8):
        p.cyl("foliage", (x, 0, 0.58), 0.3, 0.18, 0.55, seg=8)
    return p.save()


def weedbrush():
    """Branching roadside scrub with paired folded leaves and seed sprays."""
    p = Part("weedbrush")
    r = random.Random(507)
    for i in range(9):
        angle = i * 2.4
        axis = Vector((math.cos(angle), math.sin(angle), 0))
        root = axis * r.uniform(.04, .24)
        height = r.uniform(.42, 1.18)
        end = root + axis * r.uniform(.10, .32) + Vector((0, 0, height))
        p.beam("twig", root, end, .016)
        for j in range(7):
            a = angle + j * 2.4
            along = Vector((math.cos(a), math.sin(a), .34))
            side = Vector((-along.y, along.x, 0))
            origin = root.lerp(end, .19 + j * .12)
            size = r.uniform(.13, .26) * (1 - j * .066)
            mid = origin + along * size * .55
            tip = origin + along * size
            ridge = mid + Vector((0, 0, size * .11))
            vs = [p.bm.verts.new(x) for x in
                  (origin, mid - side * size * .27, tip, mid + side * size * .27, ridge)]
            faces = [p.bm.faces.new((vs[k], vs[(k+1)%4], vs[4])) for k in range(4)]
            p._paint(faces, "weedblade", (.54 + .06*j, .63 + .05*j, .65))
        if i % 2:
            for k in range(3):
                start = end - Vector((0, 0, .05*k))
                p.beam("seedhead", start, start + axis * (.06*k-.05) + Vector((0, 0, .12)), .023)
    return p.save()


def receiver():
    """Two vertical receivers on a common skid, with banded ends, manifold and handwheels."""
    p = Part("receiver")
    for y in (-.34, .34):
        p.box("steel", (0, y, .10), (2.45, .14, .20))
    for x in (-.55, .55):
        for y in (-.34, .34):
            p.box("steel", (x, y, .32), (.25, .11, .26))
        p.cyl("tankcoat", (x, 0, .33), .26, .46, .18)
        p.cyl("tankcoat", (x, 0, .51), .46, .46, 1.57)
        p.cyl("tankcoat", (x, 0, 2.08), .46, .29, .17)
        p.cyl("tankcoat", (x, 0, 2.25), .29, .10, .06)
        for z in (.56, 2.01):
            p.cyl("steel", (x, 0, z), .474, .474, .044)
        p.cyl("steel", (x, 0, 2.31), .066, .066, .24, 10)
        p.box("steel", (x, -.52, 1.23), (.08, .28, .08))
        for j in range(8):
            def rim(k):
                return (x+.142*math.cos(k*math.pi/4), -.66, 1.23+.142*math.sin(k*math.pi/4))
            p.beam("safety", rim(j), rim(j+1), .029)
            if j%2 == 0:
                p.beam("safety", (x, -.66, 1.23), rim(j), .022)
    p.box("steel", (0, 0, 2.54), (1.22, .11, .11))
    return p.save()


def genset():
    """Skid generator with radiator slats, inspection doors and exhaust."""
    p = Part("genset")
    p.box("steel", (0, 0, .13), (2.88, 1.24, .26))
    p.box("safety", (0, 0, .93), (2.78, 1.16, 1.35))
    for sign in (-1, 1):
        p.box("steel", (-.88, .59*sign, .96), (.79, .04, 1.08))
        for j in range(9):
            p.box("metal", (-.88, .62*sign, .51+j*.11), (.76, .05, .036))
        for x in (-.03, .85):
            p.box("steel", (x, .586*sign, .94), (.825, .024, 1.12))
            p.box("safety", (x, .606*sign, .94), (.79, .03, 1.07))
            p.box("steel", (x+.28, .635*sign, .98), (.05, .05, .21))
    p.cyl("steel", (.64, 0, 1.6), .086, .086, .44, 10)
    p.cyl("steel", (.64, 0, 2.04), .14, .035, .075, 10)
    return p.save()


def entry_garden():
    """A stone trough with staggered low shrubs and tufts of fountain grass."""
    p = Part("entry_garden")
    p.box("steel", (0, 0, .07), (2.26, .51, .14))
    p.box("coping", (0, 0, .31), (2.4, .62, .38))
    p.box("coping", (0, 0, .51), (2.46, .66, .05))
    p.box("roofing", (0, 0, .54), (2.31, .53, .02))
    rand = random.Random(32)
    for i in range(15):
        x = (i-7)*.14
        z = rand.uniform(.12, .29)
        verts = bmesh.ops.create_icosphere(p.bm, subdivisions=1, radius=1)["verts"]
        for v in verts:
            v.co = (x+.226*v.co.x, (-1)**i*.115+.19*v.co.y, .56+z*(1+v.co.z))
        p._paint({f for v in verts for f in v.link_faces}, "foliage", (rand.uniform(.52, 1), rand.uniform(.68, 1), .65))
    for x in (-.76, .13, .82):
        for j in range(9):
            a = j*2.4
            p.beam("foliage", (x, 0, .56), (x+.2*math.cos(a), .18*math.sin(a), rand.uniform(.94, 1.27)), .027)
    return p.save()


def cafe_pair():
    """Two folding chairs and a pedestal table, long axis parallel to the storefront."""
    p = Part("cafe_pair")
    p.cyl("steel", (0, 0, 0), .21, .17, .04)
    p.cyl("steel", (0, 0, .04), .04, .04, .68)
    p.cyl("timber", (0, 0, .72), .36, .36, .044)
    p.cyl("pot", (0, 0, .764), .052, .075, .108)
    p.cyl("foliage", (0, 0, .872), .095, .05, .115, seg=7)
    for side in (-1, 1):
        for y in (-.18, .18):
            for d in (-1, 1):
                p.beam("steel", (side*(.64-.2*d), y, 0), (side*(.64+.2*d), y, .45), .025)
            p.beam("steel", (side*.84, y, .45), (side*.91, y, .85), .025)
        for j in range(4):
            p.box("timber", (side*(.49+j*.1), 0, .45), (.09, .43, .028))
        for j in range(2):
            p.box("timber", (side*(.855+.018*j), 0, .69+j*.107), (.03, .44, .092))
    return p.save()


def deck_umbrella():
    """a terrace table under a market umbrella, four chairs round it"""
    p = Part("deck_umbrella")
    p.cyl("chair", (0, 0, 0.71), 0.45, 0.45, 0.03, seg=12)
    p.cyl("steel", (0, 0, 0), 0.03, 0.03, 2.4, seg=6)
    p.cyl("canvas", (0, 0, 2.0), 1.4, 0.05, 0.45, seg=8)
    p.cyl("steel", (0, 0, 0), 0.25, 0.25, 0.05, seg=8)
    for k in range(4):
        a = k * math.pi / 2 + 0.4
        x, y = math.cos(a) * 0.85, math.sin(a) * 0.85
        p.box("chair", (x, y, 0.44), (0.42, 0.42, 0.04))
        p.box("chair", (x * 1.22, y * 1.22, 0.68), (0.42 if abs(y) > abs(x) else 0.04, 0.04 if abs(y) > abs(x) else 0.42, 0.45))
        for dx in (-0.17, 0.17):
            for dy in (-0.17, 0.17):
                p.box("steel", (x + dx, y + dy, 0.21), (0.025, 0.025, 0.42))
    return p.save()


def deck_pergola():
    """a timber pergola over two loungers: four posts, two beams, slats across"""
    p = Part("deck_pergola")
    W, D, H = 3.6, 3.0, 2.5
    for x in (-W / 2, W / 2):
        for y in (-D / 2, D / 2):
            p.box("timber", (x, y, H / 2), (0.12, 0.12, H))
        p.box("timber", (x, 0, H + 0.1), (0.1, D + 0.4, 0.2))
    for k in range(12):
        p.box("timber", (-W / 2 - 0.2 + k * (W + 0.4) / 11, 0, H + 0.25), (0.05, D + 0.2, 0.1))
    for x in (-0.7, 0.7):
        p.box("canvas", (x, 0, 0.32), (0.7, 1.9, 0.12))
        p.box("canvas", (x, 0.8, 0.55), (0.7, 0.4, 0.08))
        p.box("steel", (x, 0, 0.13), (0.65, 1.8, 0.26))
    return p.save()


os.makedirs(OUT, exist_ok=True)
for build in (intake_house, monitor_stair, air_bank, water_tank, bulkhead, shed_stair, machine_room, rtu, twin_cooler, ridge_light, cooling_tower, vents,
              fire_escape_mid, fire_escape_low, canopy, chimney, hatch, steps, balcony,
              balcony_glass, bal_plant, bal_chairs, bal_bike, entry_garden, weedbrush, receiver, genset, cafe_pair, deck_planter, deck_umbrella, deck_pergola):
    export(build())

for zinc in (True, False):
    export(stair_core(zinc))
