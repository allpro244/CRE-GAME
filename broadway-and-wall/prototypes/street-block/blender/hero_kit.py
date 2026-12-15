# The city hero: "the Rigger", a cable courier who crosses town on wrist-cast lines.
# An ORIGINAL character (no existing hero's look): graphite work suit with safety-orange
# panels, a smooth full helmet with one narrow amber-teal visor slit, a cable reel on
# the back, bulky wrist casters with glowing rings, orange-soled boots.
#
# Everything is made here from primitives: body (skin modifier over a skeleton graph,
# subdivided), gear (rigid pieces bound to one bone each), a humanoid armature, weights
# by distance to bones (sides kept apart), and every animation keyed by hand below.
#
#   blender -b -P blender/hero_kit.py -- <out.glb>
# Output: one skinned mesh, one armature, actions: idle walk run sprint jump fall land
#   cast_R cast_L swing_R swing_L release_flip wall_run perch dive
# Blender: Z up, the hero faces +Y (so glTF/Godot -Z is forward), +X is the hero's right.
import bpy, bmesh, math, sys
from mathutils import Vector, Quaternion, Matrix, Euler

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "/tmp/hero.glb"
FPS = 30

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS

# ------------------------------------------------------------------ materials
def mat(name, col, rough=0.6, metal=0.0, emit=None, strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*col, 1)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    if emit:
        p.inputs["Emission Color"].default_value = (*emit, 1)
        p.inputs["Emission Strength"].default_value = strength
    return m

M = {
    "suit": mat("hero_suit", (0.028, 0.034, 0.05), 0.66),
    "panel": mat("hero_panel", (0.86, 0.30, 0.06), 0.48),
    "trim": mat("hero_trim", (0.42, 0.45, 0.48), 0.38, 0.4),
    "glove": mat("hero_glove", (0.035, 0.035, 0.04), 0.55),
    "metal": mat("hero_metal", (0.32, 0.34, 0.37), 0.3, 1.0),
    "glow": mat("hero_glow", (0.1, 0.9, 0.8), 0.3, 0.0, (0.15, 1.0, 0.85), 6.0),
    "visor": mat("hero_visor", (0.012, 0.016, 0.02), 0.06, 0.6),
    "sole": mat("hero_sole", (0.75, 0.3, 0.07), 0.92),
    "web": mat("hero_webbing", (0.16, 0.14, 0.11), 0.85),
    # hard parts: glossy clearcoated shells (helmet, chest plate) and orange armour (pads, crest)
    "shell": mat("hero_shell", (0.035, 0.04, 0.055), 0.32),
    "armour": mat("hero_armour", (0.86, 0.30, 0.06), 0.34),
}
MAT_ORDER = list(M.keys())

# ------------------------------------------------------------------ skeleton (armature space, metres)
A_DOWN = math.radians(48)    # arms rest 48 deg from vertical (A-pose deforms well both ways)
ADIR = Vector((math.sin(A_DOWN), 0.0, -math.cos(A_DOWN)))
SH = Vector((0.2, -0.005, 1.445))
EL = SH + ADIR * 0.285
WR = EL + ADIR * 0.255
HE = WR + ADIR * 0.105
HIP = Vector((0.097, 0.0, 0.935))
KN = Vector((0.104, 0.012, 0.515))
AN = Vector((0.106, -0.01, 0.095))
TO = Vector((0.106, 0.125, 0.03))
TE = Vector((0.106, 0.2, 0.03))

BONES = [  # name, head, tail, parent
    ("root", (0, 0, 0), (0, 0.25, 0), None),
    ("hips", (0, 0, 0.96), (0, 0, 1.1), "root"),
    ("spine", (0, 0, 1.1), (0, 0.005, 1.27), "hips"),
    ("chest", (0, 0.005, 1.27), (0, 0, 1.49), "spine"),
    ("neck", (0, 0, 1.49), (0, 0.01, 1.585), "chest"),
    ("head", (0, 0.01, 1.585), (0, 0.01, 1.79), "neck"),
]
for s, k in (("R", 1), ("L", -1)):
    m = lambda v: (v.x * k, v.y, v.z)
    BONES += [
        (f"shoulder.{s}", (0.03 * k, 0.0, 1.445), m(SH), "chest"),
        (f"upper_arm.{s}", m(SH), m(EL), f"shoulder.{s}"),
        (f"forearm.{s}", m(EL), m(WR), f"upper_arm.{s}"),
        (f"hand.{s}", m(WR), m(HE), f"forearm.{s}"),
        (f"thigh.{s}", m(HIP), m(KN), "hips"),
        (f"shin.{s}", m(KN), m(AN), f"thigh.{s}"),
        (f"foot.{s}", m(AN), m(TO), f"shin.{s}"),
        (f"toe.{s}", m(TO), m(TE), f"foot.{s}"),
    ]

arm_data = bpy.data.armatures.new("HeroRig")
rig = bpy.data.objects.new("HeroRig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for name, h, t, par in BONES:
    b = arm_data.edit_bones.new(name)
    b.head = h; b.tail = t
    # roll so local X is the hero's right (+X) for every bone: flexes read the same everywhere
    b.align_roll(Vector((0, 0, 1)) if abs((Vector(t) - Vector(h)).normalized().z) < 0.9 else Vector((0, 1, 0)))
    if par:
        b.parent = arm_data.edit_bones[par]
        b.use_connect = False
bpy.ops.object.mode_set(mode="OBJECT")

# ------------------------------------------------------------------ body (skin modifier over a node graph)
NODES = {}   # name -> (pos, (rx, ry))
EDGES = []
def node(n, p, r):
    NODES[n] = (Vector(p), r)
def edge(a, b):
    EDGES.append((a, b))

node("pelvis", (0, -0.005, 0.975), (0.158, 0.115))
node("waist", (0, 0.0, 1.10), (0.124, 0.096))
node("ribs", (0, 0.017, 1.25), (0.18, 0.126))
node("upchest", (0, 0.01, 1.385), (0.205, 0.12))
node("neck0", (0, 0.0, 1.50), (0.058, 0.058))
node("neck1", (0, 0.01, 1.58), (0.055, 0.055))
node("skull", (0, 0.015, 1.68), (0.09, 0.1))
edge("pelvis", "waist"); edge("waist", "ribs"); edge("ribs", "upchest")
edge("upchest", "neck0"); edge("neck0", "neck1"); edge("neck1", "skull")
for s, k in (("R", 1), ("L", -1)):
    X = lambda v: (v.x * k, v.y, v.z)
    node(f"sh{s}", X(SH + Vector((0, 0, -0.01))), (0.078, 0.076))
    node(f"bi{s}", X(SH.lerp(EL, 0.45)), (0.063, 0.065))
    node(f"el{s}", X(EL), (0.047, 0.049))
    node(f"fa{s}", X(EL.lerp(WR, 0.4)), (0.052, 0.048))
    node(f"wr{s}", X(WR), (0.032, 0.03))
    node(f"pa{s}", X(WR + ADIR * 0.035), (0.034, 0.03))
    node(f"th{s}", X(Vector((HIP.x * 1.02, 0.0, 0.905))), (0.097, 0.1))
    node(f"tm{s}", X(HIP.lerp(KN, 0.5) + Vector((0.004, 0.01, 0))), (0.079, 0.083))
    node(f"kn{s}", X(KN), (0.057, 0.06))
    node(f"ca{s}", X(KN.lerp(AN, 0.32) + Vector((0, -0.018, 0))), (0.062, 0.066))
    node(f"an{s}", X(AN + Vector((0, 0, 0.02))), (0.04, 0.042))
    edge("upchest", f"sh{s}"); edge(f"sh{s}", f"bi{s}"); edge(f"bi{s}", f"el{s}")
    edge(f"el{s}", f"fa{s}"); edge(f"fa{s}", f"wr{s}"); edge(f"wr{s}", f"pa{s}")
    edge("pelvis", f"th{s}"); edge(f"th{s}", f"tm{s}"); edge(f"tm{s}", f"kn{s}")
    edge(f"kn{s}", f"ca{s}"); edge(f"ca{s}", f"an{s}")

names = list(NODES.keys())
me = bpy.data.meshes.new("body")
me.from_pydata([NODES[n][0] for n in names], [(names.index(a), names.index(b)) for a, b in EDGES], [])
body = bpy.data.objects.new("body", me)
scene.collection.objects.link(body)
sk = body.modifiers.new("skin", "SKIN")
sk.use_smooth_shade = True
sk.branch_smoothing = 0.6
for i, n in enumerate(names):
    body.data.skin_vertices[0].data[i].radius = NODES[n][1]
body.data.skin_vertices[0].data[names.index("pelvis")].use_root = True
ss = body.modifiers.new("sub", "SUBSURF")
ss.levels = 2
bpy.context.view_layer.objects.active = body
for mname in ("skin", "sub"):
    bpy.ops.object.modifier_apply(modifier=mname)


def seg_dist(p, a, b):
    ab = b - a
    t = max(0.0, min(1.0, (p - a).dot(ab) / max(ab.length_squared, 1e-9)))
    return (p - (a + ab * t)).length, t

# sculpt: muscle under the suit, pushed out along the normal by soft ellipsoids (mirrored)
def sculpt(c, r, amount):
    for k in (1, -1) if c[0] != 0 else (1,):
        cc = Vector((c[0] * k, c[1], c[2]))
        for v in body.data.vertices:
            d = Vector(((v.co.x - cc.x) / r[0], (v.co.y - cc.y) / r[1], (v.co.z - cc.z) / r[2])).length
            if d < 2.2:
                v.co += v.normal * amount * math.exp(-d * d * 1.6)
body.data.update()
for c, r, a in [
    ((0.075, 0.095, 1.335), (0.075, 0.05, 0.055), 0.016),   # pectorals
    ((0.13, -0.045, 1.25), (0.045, 0.06, 0.11), 0.016),     # lats
    ((0.085, -0.035, 1.475), (0.07, 0.05, 0.035), 0.014),   # trapezius
    ((0.072, -0.1, 0.925), (0.075, 0.055, 0.075), 0.02),    # glutes
    ((0.1, 0.055, 0.72), (0.055, 0.045, 0.13), 0.012),      # quadriceps
    ((0.13, 0.0, 0.74), (0.035, 0.05, 0.12), 0.008),        # outer thigh
    ((0.105, -0.055, 0.37), (0.042, 0.04, 0.085), 0.018),   # calves
    ((0.0, -0.09, 1.2), (0.03, 0.04, 0.12), -0.006),        # spine groove
    ((0.0, 0.11, 1.18), (0.03, 0.04, 0.1), -0.004),         # linea alba
    ((0.128, 0.0, 1.115), (0.04, 0.1, 0.055), -0.012),      # waist taper
]:
    sculpt(c, r, a)
for c, r, a in [   # arms (mirrored by sculpt): biceps, triceps, forearm
    (tuple(SH.lerp(EL, 0.5) + Vector((0, 0.03, 0.012))), (0.04, 0.035, 0.05), 0.012),
    (tuple(SH.lerp(EL, 0.5) + Vector((0, -0.035, 0.0))), (0.04, 0.035, 0.06), 0.01),
    (tuple(EL.lerp(WR, 0.25) + Vector((0, 0.01, 0.0))), (0.04, 0.04, 0.05), 0.01),
]:
    sculpt(c, r, a)
body.data.update()

# material zones on the body: the suit everywhere (godot/hero_suit.gdshader draws panels, seams,
# stitching and piping from the rest pose), gloves past the wrist
for mm in MAT_ORDER:
    body.data.materials.append(M[mm])
MI = {k: i for i, k in enumerate(MAT_ORDER)}
bm = bmesh.new(); bm.from_mesh(body.data)
for f in bm.faces:
    c = f.calc_center_median()
    lc = Vector((abs(c.x), c.y, c.z))
    z = MI["suit"]
    d, t = seg_dist(lc, WR, HE + ADIR * 0.05)
    if d < 0.07 and (lc - WR).dot(ADIR) > -0.005:
        z = MI["glove"]
    f.material_index = z
bm.to_mesh(body.data); bm.free()

# ------------------------------------------------------------------ gear: rigid pieces, one bone each
GEAR = []   # (object, bone)

def finish(o, material, bone, smooth=True, bevel=0.0):
    if bevel > 0:
        b = o.modifiers.new("bev", "BEVEL"); b.width = bevel; b.segments = 2
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.modifier_apply(modifier="bev")
    if o.matrix_world != Matrix.Identity(4):   # bake any transform left on the object into its mesh
        o.data.transform(o.matrix_world)
        o.matrix_world = Matrix.Identity(4)
    o.data.materials.clear()
    o.data.materials.append(M[material])
    if smooth:
        o.data.shade_smooth()
    GEAR.append((o, bone))
    if "--debug" in sys.argv:
        bb = [o.matrix_world @ Vector(c) for c in o.bound_box]
        print("GEAR", material, bone, tuple(round(x, 3) for x in sum(bb, Vector()) / 8))
    return o

def add(kind, loc, scale=(1, 1, 1), rot=(0, 0, 0), **kw):
    getattr(bpy.ops.mesh, f"primitive_{kind}_add")(location=loc, rotation=rot, **kw)
    o = bpy.context.active_object
    o.scale = scale
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return o

def dome(loc, scale, rot=(0, 0, 0), segments=28, flat=0.18):
    """A shaped armour cap: a sphere with its underside pressed nearly flat, scaled and turned."""
    bpy.ops.mesh.primitive_uv_sphere_add(location=(0, 0, 0), segments=segments, ring_count=segments // 2, radius=1.0)
    o = bpy.context.active_object
    for v in o.data.vertices:
        if v.co.z < 0:
            v.co.z *= flat
    o.data.transform(Matrix.Translation(Vector(loc)) @ Euler(rot).to_matrix().to_4x4() @ Matrix.Diagonal((*scale, 1.0)))
    return o

def along(v):   # rotation (euler) that points local +Z along v
    return v.to_track_quat("Z", "Y").to_euler()

HC = Vector((0, 0.012, 1.69))   # helmet centre
# helmet: smooth shell, slightly long at the back, a low brow
o = add("uv_sphere", HC, (1, 1, 1), segments=48, ring_count=32, radius=1.0)
# sculpt the shell from a unit sphere: a long skull, flat temples, a brow that shades the
# visor, cheek guards that close to a chin, a nape flare at the back
for v in o.data.vertices:
    x, y, z = v.co - HC
    sx, sy, sz = 0.112, 0.128, 0.132
    if z < -0.15:                    # lower face: narrow to a chin and come forward
        k = min(1.0, (-0.15 - z) / 0.85)
        sx *= 1.0 - 0.32 * k
        sy *= 1.0 + (0.12 * k if y > 0 else -0.05 * k)
    if abs(x) > 0.55 and abs(z) < 0.5:  # temples flattened where the ear pods sit
        sx *= 1.0 - 0.06 * (abs(x) - 0.55) / 0.45
    if y > 0.6 and 0.18 < z < 0.42:   # brow ridge over the visor
        sy *= 1.0 + 0.07 * (1.0 - abs(z - 0.3) / 0.12)
    if y < -0.4 and z < -0.2:        # nape flare
        sy *= 1.0 + 0.1 * min(1.0, (-0.2 - z) / 0.6)
        sz *= 1.0 + 0.05
    v.co = HC + Vector((x * sx, y * sy - 0.006, z * sz))
finish(o, "shell", "head")
# orange crest running from brow to nape
o = add("uv_sphere", HC + Vector((0, -0.012, 0.052)), (0.014, 0.122, 0.086), segments=24, ring_count=14)
finish(o, "shell", "head")
o = add("uv_sphere", HC + Vector((0, -0.012, 0.055)), (0.0055, 0.118, 0.086), segments=16, ring_count=14)
finish(o, "armour", "head")
# visor: one narrow band wrapping the front (dark glass), with a glowing slit inside it
def band(r, z0, z1, a0, a1, y_off=0.0, n=28, depth=0.006, name="band"):
    bmb = bmesh.new()
    rows = []
    for zz, rr in ((z0, r), (z1, r)):
        row = []
        for i in range(n + 1):
            a = a0 + (a1 - a0) * i / n
            row.append(bmb.verts.new((math.sin(a) * rr, math.cos(a) * rr + y_off, zz)))
        rows.append(row)
    inner = []
    for zz, rr in ((z0, r - depth), (z1, r - depth)):
        row = []
        for i in range(n + 1):
            a = a0 + (a1 - a0) * i / n
            row.append(bmb.verts.new((math.sin(a) * rr, math.cos(a) * rr + y_off, zz)))
        inner.append(row)
    for i in range(n):
        bmb.faces.new((rows[0][i], rows[0][i + 1], rows[1][i + 1], rows[1][i]))
        bmb.faces.new((inner[1][i], inner[1][i + 1], inner[0][i + 1], inner[0][i]))
        bmb.faces.new((rows[1][i], rows[1][i + 1], inner[1][i + 1], inner[1][i]))
        bmb.faces.new((inner[0][i], inner[0][i + 1], rows[0][i + 1], rows[0][i]))
    mb = bpy.data.meshes.new(name); bmb.to_mesh(mb); bmb.free()
    ob = bpy.data.objects.new(name, mb); scene.collection.objects.link(ob)
    return ob
o = band(0.1222, -0.03, 0.022, -1.35, 1.35, n=9, name="visor"); o.location = HC + Vector((0, 0.005, 0))   # faceted
o.scale = (1.0, 1.06, 1.0)
bpy.context.view_layer.objects.active = o; o.select_set(True)
bpy.ops.object.transform_apply(location=True, scale=True)
finish(o, "visor", "head", smooth=False)
o = band(0.1235, -0.0045, 0.0015, -1.0, 1.0, name="slit"); o.location = HC + Vector((0, 0.005, 0))
o.scale = (1.0, 1.06, 1.0)
bpy.context.view_layer.objects.active = o
bpy.ops.object.transform_apply(location=True, scale=True)
finish(o, "glow", "head", smooth=False)
# a grey breathing grille low on the chin guard
o = add("cube", HC + Vector((0, 0.128, -0.075)), (0.03, 0.012, 0.018), rot=(0.35, 0, 0))
finish(o, "metal", "head", smooth=False, bevel=0.006)
for i in range(3):
    o = add("cube", HC + Vector((0, 0.139, -0.081 + i * 0.012)), (0.024, 0.003, 0.0022), rot=(0.35, 0, 0))
    finish(o, "suit", "head", smooth=False)
# temple plates: a low grey plate let into each side of the shell with a short sensor slit
# (no stuck-on pucks): the visor band runs into them
for k in (1, -1):
    o = dome(HC + Vector((0.104 * k, -0.012, 0.0)), (0.04, 0.05, 0.012), rot=(0, math.pi / 2 * k, 0), segments=24, flat=0.0)
    finish(o, "trim", "head")
    o = add("cube", HC + Vector((0.117 * k, -0.035, 0.012)), (0.003, 0.016, 0.0028), rot=(0.25, 0, 0))
    finish(o, "glow", "head", smooth=False)
# neck seal: a soft fabric gaiter from the collar up into the helmet, so no bare neck shows
bpy.ops.mesh.primitive_cone_add(location=(0, 0.004, 1.555), vertices=32, radius1=0.083, radius2=0.066, depth=0.12)
o = bpy.context.active_object
o.scale = (1.0, 1.08, 1.0)
bpy.ops.object.transform_apply(scale=True)
finish(o, "suit", "neck")
# collar: a padded ring at the neck
o = add("torus", (0, 0.0, 1.505), (1, 1.05, 1.4), major_radius=0.078, minor_radius=0.02, major_segments=32, minor_segments=10)
finish(o, "trim", "chest")
# chest plate: low armoured plate over the sternum
o = add("uv_sphere", (0, 0.085, 1.33), (0.12, 0.045, 0.09), segments=32, ring_count=16)
finish(o, "shell", "chest")
# a glowing chevron of piping across the plate (the courier's mark: a line cast upward)
def on_plate(x, z):
    q = 1 - (x / 0.12) ** 2 - ((z - 1.33) / 0.09) ** 2
    return Vector((x, 0.085 + 0.045 * math.sqrt(max(q, 0.0)) + 0.002, z))
for k in (1, -1):
    pts = [on_plate(k * 0.088 * i / 8, 1.29 + 0.075 * i / 8) for i in range(9)]
    for a, b in zip(pts, pts[1:]):
        o = add("cylinder", (a + b) / 2, (0.0042, 0.0042, (b - a).length / 2 + 0.002), rot=along(b - a), vertices=8)
        finish(o, "glow", "chest", smooth=False)
# belt with buckle and pouches
o = band(0.152, -0.02, 0.02, -math.pi, math.pi, n=48, depth=0.008, name="belt")
o.location = (0, -0.002, 1.005)
o.scale = (1.0, 0.8, 1.0)
bpy.context.view_layer.objects.active = o
bpy.ops.object.transform_apply(location=True, scale=True)
finish(o, "web", "hips", smooth=False)
o = add("cube", (0, 0.118, 1.005), (0.032, 0.012, 0.026))
finish(o, "metal", "hips", smooth=False, bevel=0.005)
for k in (1, -1):
    o = add("cube", (0.135 * k, 0.03, 0.99), (0.024, 0.035, 0.04))
    finish(o, "suit", "hips", smooth=False, bevel=0.008)
# harness straps over the shoulders to the belt (front and back), webbing
for k in (1, -1):
    for y, z0, z1 in ((0.095, 1.04, 1.47), (-0.09, 1.04, 1.47)):
        top = Vector((0.085 * k, y * 0.75, z1)); bot = Vector((0.07 * k, y * 1.15, z0 + 0.02))
        mid = (top + bot) / 2 + Vector((0, 0.035 if y > 0 else -0.03, 0))
        for a, b in ((top, mid), (mid, bot)):
            o = add("cube", (a + b) / 2, (0.016, 0.006, (b - a).length / 2 + 0.01), rot=along(b - a))
            finish(o, "web", "chest" if a.z > 1.25 else "spine", smooth=False, bevel=0.002)
# the cable reel on the back: the hero's signature
RC = Vector((0, -0.16, 1.30))
o = add("cylinder", RC, (0.105, 0.105, 0.032), rot=(math.pi / 2, 0, 0), vertices=32)
finish(o, "metal", "chest", smooth=False, bevel=0.008)
o = add("cylinder", RC + Vector((0, -0.034, 0)), (0.07, 0.07, 0.006), rot=(math.pi / 2, 0, 0), vertices=32)
finish(o, "panel", "chest", smooth=False, bevel=0.002)
o = add("torus", RC + Vector((0, -0.005, 0)), (1, 1, 1), rot=(math.pi / 2, 0, 0), major_radius=0.105, minor_radius=0.007,
        major_segments=40, minor_segments=6)
finish(o, "glow", "chest")
o = add("cylinder", RC + Vector((0, -0.042, 0)), (0.022, 0.022, 0.006), rot=(math.pi / 2, 0, 0), vertices=16)
finish(o, "glow", "chest", smooth=False)
o = add("cube", RC + Vector((0, 0.06, 0)), (0.07, 0.04, 0.09))   # the reel's mount
finish(o, "suit", "chest", smooth=False, bevel=0.01)
# shoulder pads and arm gear
for s, k in (("R", 1), ("L", -1)):
    X = lambda v: Vector((v.x * k, v.y, v.z))
    # layered pauldron: a dome over the shoulder, a second plate overlapping below it, a grey rim
    o = dome(X(SH + Vector((0.012, 0, 0.022))), (0.088, 0.094, 0.034), rot=(0, 0.62 * k, 0), segments=36)
    finish(o, "armour", f"upper_arm.{s}")
    o = dome(X(SH + Vector((0.068, 0, -0.03))), (0.064, 0.078, 0.024), rot=(0, 1.08 * k, 0), segments=32)
    finish(o, "armour", f"upper_arm.{s}")
    o = dome(X(SH + Vector((0.008, 0, 0.016))), (0.09, 0.096, 0.016), rot=(0, 0.62 * k, 0), flat=1.0, segments=36)
    finish(o, "shell", f"upper_arm.{s}")
    # gloved hand: palm, curled fingers, thumb, an orange knuckle plate. Built for the right
    # hand in a hand frame (x: back of the hand, y: thumb side, -z: down the fingers), mirrored for the left.
    back = Vector((math.cos(A_DOWN), 0, math.sin(A_DOWN)))
    HB = Matrix((back, Vector((0, 1, 0)), back.cross(Vector((0, 1, 0))))).transposed().to_4x4()
    HM = Matrix.Translation(WR) @ HB @ Matrix.Scale(0.86, 4)   # hands a size smaller than the first cut
    def hand_piece(kind, loc, scale, rot=(0, 0, 0), material="glove", bevel=0.0, **kw):
        o = add(kind, loc, scale, rot, **kw)
        if bevel > 0:
            bv = o.modifiers.new("b", "BEVEL"); bv.width = bevel; bv.segments = 3
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier="b")
        o.data.transform(HM)
        if k == -1:
            o.data.transform(Matrix.Scale(-1, 4, (1, 0, 0)))
            o.data.flip_normals()
        return finish(o, material, f"hand.{s}", smooth=bevel > 0 or kind != "cube")
    hand_piece("cube", (0.0, 0.0, -0.05), (0.02, 0.043, 0.045), bevel=0.014)
    for fi, fy in enumerate((-0.03, -0.01, 0.01, 0.03)):   # four fingers, curled, little finger shortest
        ln = (0.026, 0.03, 0.031, 0.028)[fi]
        hand_piece("cylinder", (-0.008, fy, -0.098 - ln * 0.4), (0.0095, 0.0095, ln), rot=(0, 0.35, 0), vertices=10, bevel=0.007)
        hand_piece("cylinder", (-0.03, fy, -0.098 - ln * 1.1), (0.009, 0.009, ln * 0.55), rot=(0, 1.3, 0), vertices=10, bevel=0.006)
    hand_piece("cube", (0.019, 0.0, -0.072), (0.005, 0.036, 0.016), material="panel", bevel=0.004)
    hand_piece("cylinder", (-0.012, 0.045, -0.045), (0.013, 0.013, 0.03), rot=(0.6, 0.35, 0), vertices=10)
    # wrist caster: housing on the back of the forearm, a nozzle and a glowing ring
    fa = X(EL.lerp(WR, 0.6))
    d = X(ADIR) if k == 1 else Vector((-ADIR.x, ADIR.y, ADIR.z))
    out = Vector((d.z, 0, -d.x)) * (-k) if False else Vector((0, 0, 0))
    o = add("cylinder", fa, (0.05, 0.046, 0.074), rot=along(d), vertices=28)
    finish(o, "metal", f"forearm.{s}", bevel=0.016)
    o = add("cube", fa + Vector((0, 0.04, 0)), (0.026, 0.014, 0.058), rot=along(d))
    finish(o, "armour", f"forearm.{s}", bevel=0.009)
    o = add("cylinder", fa + d * 0.085 + Vector((0, 0.022, 0)), (0.017, 0.017, 0.022), rot=along(d), vertices=16)
    finish(o, "metal", f"forearm.{s}", smooth=False, bevel=0.003)
    o = add("torus", fa + d * 0.1 + Vector((0, 0.022, 0)), (1, 1, 1), rot=along(d), major_radius=0.017, minor_radius=0.004,
            major_segments=16, minor_segments=6)
    finish(o, "glow", f"forearm.{s}")
    o = add("torus", fa - d * 0.02, (1, 1, 1), rot=along(d), major_radius=0.051, minor_radius=0.004, major_segments=20, minor_segments=6)
    finish(o, "glow", f"forearm.{s}")
    # knee pads
    o = dome(X(KN + Vector((0.0, 0.04, 0.01))), (0.05, 0.06, 0.03), rot=(-math.pi / 2 + 0.1, 0, 0))
    finish(o, "armour", f"shin.{s}")
    o = dome(X(KN + Vector((0.0, 0.035, 0.012))), (0.054, 0.064, 0.02), rot=(-math.pi / 2 + 0.1, 0, 0), flat=1.0)
    finish(o, "shell", f"shin.{s}")
    # boots: a rounded shell, a cuff and an orange sole
    # a sleek runner's boot: a shell that slopes from a high heel to a low toe, an orange
    # sole of the same outline, a slim cuff, a grey toe cap
    o = dome(X(Vector((AN.x, 0.045, 0.024))), (0.05, 0.132, 0.095), segments=36, flat=0.0)
    for v in o.data.vertices:
        t = min(1.0, max(0.0, (v.co.y - 0.0) / 0.17))
        v.co.z = 0.024 + (v.co.z - 0.024) * (1.0 - 0.55 * t * t)
    finish(o, "suit", f"foot.{s}")
    o = add("cylinder", X(AN + Vector((0, -0.008, 0.035))), (0.048, 0.053, 0.068), vertices=28)
    finish(o, "suit", f"shin.{s}", bevel=0.012)
    o = dome(X(Vector((AN.x, 0.047, 0.016))), (0.056, 0.14, 0.016), segments=36, flat=1.0)
    finish(o, "sole", f"foot.{s}")
    o = dome(X(Vector((AN.x, 0.13, 0.026))), (0.047, 0.062, 0.035), segments=24, flat=0.0)
    for v in o.data.vertices:
        t = min(1.0, max(0.0, (v.co.y - 0.07) / 0.12))
        v.co.z = 0.026 + (v.co.z - 0.026) * (1.0 - 0.4 * t)
    finish(o, "trim", f"toe.{s}")
    # glowing ankle strap
    o = add("torus", X(AN + Vector((0, -0.008, 0.1))), (1, 1.1, 1), major_radius=0.05, minor_radius=0.003, major_segments=20, minor_segments=5)
    finish(o, "glow", f"shin.{s}")

# ------------------------------------------------------------------ proportions
# Heroic-athletic, about eight heads: everything is drawn on the first layout above, then
# the thighs are stretched (the hip rises LIFT, the knee stays), the torso rides up with it
# and the head is made a size smaller. The suit shader undoes the same map (hero_suit.gdshader
# design_z) so its panels stay where they were drawn.
LIFT, THIGH0, THIGH1 = 0.04, 0.52, 0.95
HEAD_Z, HEAD_K = 1.62, 0.88

def remap(v):
    x, y, z = v
    if z >= THIGH1:
        z += LIFT
    elif z > THIGH0:
        z = THIGH0 + (z - THIGH0) * (1.0 + LIFT / (THIGH1 - THIGH0))
    if z > HEAD_Z:
        x, y, z = x * HEAD_K, 0.012 + (y - 0.012) * HEAD_K, HEAD_Z + (z - HEAD_Z) * HEAD_K
    return Vector((x, y, z))

for ob in [body] + [g for g, _ in GEAR]:
    for v in ob.data.vertices:
        v.co = remap(v.co)
    ob.data.update()
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
for b in arm_data.edit_bones:
    roll = b.roll
    b.head = remap(b.head); b.tail = remap(b.tail)
    b.roll = roll
bpy.ops.object.mode_set(mode="OBJECT")

# ------------------------------------------------------------------ skinning
rest = {b.name: (b.head_local.copy(), b.tail_local.copy()) for b in arm_data.bones}
DEFORM = [b for b in rest if b != "root"]

def weigh(obj):
    for b in DEFORM:
        obj.vertex_groups.new(name=b)
    for v in obj.data.vertices:
        p = v.co
        cand = []
        for b in DEFORM:
            if b.endswith(".R") and p.x < -0.02: continue
            if b.endswith(".L") and p.x > 0.02: continue
            h, t = rest[b]
            d, u = seg_dist(p, h, t)
            # hips own the pelvis below the waist; legs only below the crotch line
            if b.startswith("thigh") and p.z > HIP.z + 0.04: d += 0.08
            if b.startswith("hips") and p.z < 0.86: d += 0.15
            if b in ("neck", "head") and p.z < 1.47: d += 0.2
            if b.startswith("shoulder"): d += 0.02
            cand.append((d, b))
        cand.sort()
        top = cand[:3]
        ws = [1.0 / max(d, 0.006) ** 5 for d, _ in top]
        s = sum(ws)
        for (d, b), w in zip(top, ws):
            if w / s > 0.02:
                obj.vertex_groups[b].add([v.index], w / s, "REPLACE")

weigh(body)
for o, bone in GEAR:
    for b in DEFORM:
        o.vertex_groups.new(name=b)
    o.vertex_groups[bone].add([v.index for v in o.data.vertices], 1.0, "REPLACE")

# join gear into the body (materials map by name)
bpy.ops.object.select_all(action="DESELECT")
for o, _ in GEAR:
    o.select_set(True)
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
body.name = "Hero"
body.data.name = "Hero"
# rest-pose position in two UV layers (UV: x, y; UV2: z, 0): the suit shader draws its panels,
# seams and fabric from where a point sits on the body at rest, so nothing swims when it moves
while body.data.uv_layers:   # primitives bring their own UV maps; only the rest pose is kept
    body.data.uv_layers.remove(body.data.uv_layers[0])
# how convex each point is (UV2.y): edges and corners of the armour wear first (hero_armour.gdshader)
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
convex = [0.0] * len(bm.verts)
for v in bm.verts:
    if not v.link_edges:
        continue
    acc = 0.0
    for e in v.link_edges:
        o2 = e.other_vert(v)
        d = (o2.co - v.co)
        if d.length > 1e-6:
            acc += v.normal.dot(d.normalized())
    convex[v.index] = max(0.0, min(1.0, -acc / len(v.link_edges) * 1.5))
bm.free()
uv0 = body.data.uv_layers.new(name="rest_xy")
uv1 = body.data.uv_layers.new(name="rest_z")
for poly in body.data.polygons:
    for li in poly.loop_indices:
        co = body.data.vertices[body.data.loops[li].vertex_index].co
        uv0.data[li].uv = (co.x, co.y)
        uv1.data[li].uv = (co.z, convex[body.data.loops[li].vertex_index])
body.parent = rig
mod = body.modifiers.new("rig", "ARMATURE")
mod.object = rig
print("HERO mesh: %d verts, %d faces" % (len(body.data.vertices), len(body.data.polygons)))

# ------------------------------------------------------------------ animation
# A pose: {bone: [(axis, deg), ...]} rotations about the ARMATURE's rest axes (X = hero's right,
# Y = forward, Z = up), applied in order, relative to the parent. Specs for ".R" bones mirror to
# ".L" with M(); hip offsets "loc" in metres (armature axes).
#   flex a leg forward: thigh ("x", +); bend the knee: shin ("x", -); arm forward: upper_arm ("x", +)
#   raise the right arm out to the side: upper_arm.R ("y", -); lean forward: spine ("x", -)... wait:
# rotating about +X moves +Z toward +Y? R_x(t)*(0,0,1) = (0,-sin t, cos t): a POSITIVE x on the
# spine leans BACK, negative leans forward. On a down-pointing limb positive x swings it forward.
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="POSE")
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"
REST_Q = {b.name: b.matrix_local.to_quaternion() for b in arm_data.bones}
AXIS = {"x": Vector((1, 0, 0)), "y": Vector((0, 1, 0)), "z": Vector((0, 0, 1))}

def mirror_spec(spec):
    return [(a, d if a == "x" else -d) for a, d in spec]

def set_pose(pose):
    for pb in rig.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
    for b, spec in pose.items():
        if b == "loc":
            continue
        if b not in rig.pose.bones:
            continue
        r = Quaternion()
        for a, d in spec:
            r = Quaternion(AXIS[a], math.radians(d)) @ r
        B = REST_Q[b]
        rig.pose.bones[b].rotation_quaternion = B.inverted() @ r @ B
    if "loc" in pose:
        B = REST_Q["hips"]
        rig.pose.bones["hips"].location = B.inverted() @ Vector(pose["loc"])

def key(frame):
    for pb in rig.pose.bones:
        pb.keyframe_insert("rotation_quaternion", frame=frame)
        if pb.name == "hips":
            pb.keyframe_insert("location", frame=frame)

def lerp(a, b, t):
    return a + (b - a) * t

def P(**kw):
    """Build a pose; keys like upper_arm_R=[...]; sym_upper_arm=[...] sets R and the mirror on L."""
    out = {}
    for k, v in kw.items():
        if k == "loc":
            out["loc"] = v; continue
        if k.startswith("sym_"):
            n = k[4:]
            out[f"{n}.R"] = v
            out[f"{n}.L"] = mirror_spec(v)
        elif k.endswith("_R") or k.endswith("_L"):
            out[k[:-2] + "." + k[-1]] = v if k.endswith("_R") else mirror_spec(v)
        else:
            out[k] = v
    return out

ACTIONS = []
def ground_fix(pose):
    """Shift the hips down/up so the lowest heel or toe touches the ground (z = 0)."""
    bpy.context.view_layer.update()
    pb = rig.pose.bones
    low = min(min(pb[f"foot.{s}"].head.z - 0.085, pb[f"toe.{s}"].head.z - 0.03, pb[f"toe.{s}"].tail.z - 0.03) for s in "RL")
    lo = Vector(pose.get("loc", (0, 0, 0)))
    pose = dict(pose)
    pose["loc"] = tuple(lo - Vector((0, 0, low)))
    set_pose(pose)

def action(name, frames, pose_at, loop=True, step=1, ground=0.0):
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data_create()
    rig.animation_data.action = act
    n = frames
    fs = list(range(0, n + (1 if not loop else 1), step))
    if fs[-1] != n:
        fs.append(n)
    for f in fs:
        t = f / n
        pose = pose_at(t if not loop else (t % 1.0) if f < n else 0.0)
        set_pose(pose)
        if t <= ground:
            ground_fix(pose)
        key(f + 1)
    ACTIONS.append(name)

# relaxed arms: from the A-pose rest bring them nearer the body (rotate toward -X on R: +y)
ARM_DOWN = 30.0     # degrees the arms fall from rest to hang naturally

def gait(t, stride, knee, arm, lean, bounce, elbow, speed_twist, crouch=0.0, arm_out=0.0):
    s = math.sin(2 * math.pi * t)
    c = math.cos(2 * math.pi * t)
    s2 = math.cos(4 * math.pi * t)
    # the right thigh swings forward while c > 0 (its knee folds to clear the ground) and bears
    # the weight while c < 0 (a little give at the knee); the left is half a cycle behind
    rk = max(0.0, c) * knee + max(0.0, -c) * knee * 0.12 + crouch
    lk = max(0.0, -c) * knee + max(0.0, c) * knee * 0.12 + crouch
    # weight shifts over the stance foot; the pelvis drops on the swinging side and the spine
    # rolls back against it; heel strike then roll onto the toes and push off
    sway = 0.012 + stride * 0.0002
    tilt = 2.0 + stride * 0.05
    push_r = max(0.0, -s) * max(0.0, -c * 1.4 + 0.3)
    push_l = max(0.0, s) * max(0.0, c * 1.4 + 0.3)
    return P(
        loc=(sway * -c, 0, -bounce * (0.5 + 0.5 * s2) - crouch * 0.003),
        hips=[("z", speed_twist * s), ("y", tilt * c), ("x", -lean * 0.3)],
        spine=[("x", -lean * 0.5), ("z", -speed_twist * 0.6 * s), ("y", -tilt * 0.7 * c)],
        chest=[("x", -lean * 0.4 - bounce * 40 * s2), ("z", -speed_twist * 0.8 * s), ("y", -tilt * 0.3 * c)],
        neck=[("x", lean * 0.4)], head=[("x", lean * 0.35 + bounce * 30 * s2), ("z", speed_twist * 0.4 * s)],
        thigh_R=[("x", stride * s + crouch * 0.6)], thigh_L=[("x", -stride * s + crouch * 0.6)],
        shin_R=[("x", -rk)], shin_L=[("x", -lk)],
        foot_R=[("x", 0.25 * stride * max(0, -s) + 8 * max(0, s) * max(0, -c) - 14 * push_r)],
        foot_L=[("x", 0.25 * stride * max(0, s) + 8 * max(0, -s) * max(0, c) - 14 * push_l)],
        toe_R=[("x", 35 * push_r)], toe_L=[("x", 35 * push_l)],
        upper_arm_R=[("y", ARM_DOWN - arm_out + 2 * c), ("x", -arm * s)], upper_arm_L=[("y", ARM_DOWN - arm_out - 2 * c), ("x", arm * s)],
        forearm_R=[("x", elbow + 0.4 * elbow * max(0, -s))], forearm_L=[("x", elbow + 0.4 * elbow * max(0, s))],
        hand_R=[("x", 6 + 6 * s)], hand_L=[("x", 6 - 6 * s)],
    )

def idle(t):
    b = math.sin(2 * math.pi * t)
    return P(loc=(0.008 * math.sin(math.pi * 2 * t), 0, -0.004 + 0.004 * b),
             hips=[("y", 2.0 * math.sin(2 * math.pi * t))], spine=[("x", 1.5 * b)], chest=[("x", 1.2 * b)],
             head=[("z", 4 * math.sin(2 * math.pi * t + 1)), ("x", -3)],
             thigh_R=[("y", 3), ("x", 2)], thigh_L=[("y", -1), ("x", -1)], shin_R=[("x", -6)], shin_L=[("x", -2)],
             shoulder_R=[("y", 2.5 * b)], shoulder_L=[("y", -2.5 * b)],
             upper_arm_R=[("y", ARM_DOWN + 2 * b), ("x", 4)], upper_arm_L=[("y", ARM_DOWN + 2 * b), ("x", 2)],
             forearm_R=[("x", 14 + 2 * b)], forearm_L=[("x", 10 + 2 * b)], hand_R=[("x", 10)], hand_L=[("x", 10)])

action("idle", 72, idle, ground=1)
action("walk", 32, lambda t: gait(t, 26, 38, 22, 3, 0.02, 12, 5), ground=1)
action("run", 22, lambda t: gait(t, 44, 95, 48, 12, 0.05, 70, 9, crouch=6), ground=1)
action("sprint", 18, lambda t: gait(t, 58, 115, 62, 22, 0.065, 85, 11, crouch=10), ground=1)
action("wall_run", 18, lambda t: gait(t, 60, 110, 40, 16, 0.05, 80, 6, crouch=10, arm_out=20))

def smooth(t):
    return t * t * (3 - 2 * t)

CROUCH = P(loc=(0, 0.02, -0.25), hips=[("x", 10)], spine=[("x", -14)], chest=[("x", -10)], head=[("x", 12)],
           sym_thigh=[("x", 62)], sym_shin=[("x", -100)], sym_foot=[("x", 30)],
           sym_upper_arm=[("y", ARM_DOWN - 10), ("x", -30)], sym_forearm=[("x", 30)])
LAUNCH = P(loc=(0, 0, 0.05), spine=[("x", 4)], chest=[("x", 6)], head=[("x", -6)],
           sym_thigh=[("x", 6)], sym_shin=[("x", -4)], sym_foot=[("x", -30)],
           sym_upper_arm=[("y", ARM_DOWN - 45), ("x", 150)], sym_forearm=[("x", 20)])

def mix(a, b, t):
    """Blend two poses (slerp per bone, lerp hips offset)."""
    out = {}
    keys = set(a) | set(b)
    for k in keys:
        if k == "loc":
            va = Vector(a.get("loc", (0, 0, 0))); vb = Vector(b.get("loc", (0, 0, 0)))
            out["loc"] = tuple(va.lerp(vb, t)); continue
        out[k] = ("__q", qof(a.get(k, [])).slerp(qof(b.get(k, [])), t))
    return out

def qof(spec):
    if isinstance(spec, tuple) and spec and spec[0] == "__q":
        return spec[1]
    r = Quaternion()
    for ax, d in spec:
        r = Quaternion(AXIS[ax], math.radians(d)) @ r
    return r

_set_pose_orig = set_pose
def set_pose(pose):   # accepts slerped quaternions too
    conv = {}
    for k, v in pose.items():
        if k == "loc":
            conv[k] = v
        elif isinstance(v, tuple) and v and v[0] == "__q":
            conv[k] = v
        else:
            conv[k] = v
    for pb in rig.pose.bones:
        pb.rotation_quaternion = Quaternion()
        pb.location = Vector()
    for b, spec in conv.items():
        if b == "loc" or b not in rig.pose.bones:
            continue
        B = REST_Q[b]
        rig.pose.bones[b].rotation_quaternion = B.inverted() @ qof(spec) @ B
    if "loc" in conv:
        rig.pose.bones["hips"].location = REST_Q["hips"].inverted() @ Vector(conv["loc"])

def seq(keys):
    """keys: [(t, pose)], piecewise smooth blend."""
    def f(t):
        for i in range(len(keys) - 1):
            t0, p0 = keys[i]; t1, p1 = keys[i + 1]
            if t <= t1:
                return mix(p0, p1, smooth((t - t0) / max(t1 - t0, 1e-6)))
        return mix(keys[-1][1], keys[-1][1], 0)
    return f

STAND = idle(0.0)
TUCK = P(loc=(0, 0, 0.1), hips=[("x", -10)], spine=[("x", -18)], chest=[("x", -10)], head=[("x", 10)],
         sym_thigh=[("x", 95)], sym_shin=[("x", -120)], sym_foot=[("x", 20)],
         sym_upper_arm=[("y", ARM_DOWN - 25), ("x", 40)], sym_forearm=[("x", 90)])
action("jump", 16, seq([(0, STAND), (0.35, CROUCH), (0.7, LAUNCH), (1.0, mix(LAUNCH, TUCK, 0.35))]), loop=False, ground=0.62)

def fall(t):
    w = math.sin(2 * math.pi * t)
    return P(loc=(0, 0, 0.0), spine=[("x", 6)], chest=[("x", 4 + 2 * w)], head=[("x", -10)],
             thigh_R=[("x", 30 + 8 * w)], thigh_L=[("x", 8 - 8 * w)], shin_R=[("x", -60 - 10 * w)], shin_L=[("x", -30 + 10 * w)],
             sym_foot=[("x", -20)],
             upper_arm_R=[("y", ARM_DOWN - 70 - 6 * w), ("x", 20)], upper_arm_L=[("y", ARM_DOWN - 70 + 6 * w), ("x", 20)],
             forearm_R=[("x", 30 + 6 * w)], forearm_L=[("x", 30 - 6 * w)], sym_hand=[("y", -10)])
action("fall", 30, fall)

# superhero landing: one knee nearly down, one hand on the ground, then rise
LAND_LOW = P(loc=(0, 0.06, -0.48), hips=[("x", 16)], spine=[("x", -26)], chest=[("x", -12)], head=[("x", 22)],
             thigh_R=[("x", 95), ("y", 8)], shin_R=[("x", -130)], foot_R=[("x", 30)],
             thigh_L=[("x", 20), ("y", -10)], shin_L=[("x", -125)], foot_L=[("x", -10)],
             upper_arm_R=[("y", ARM_DOWN - 50), ("x", -40)], forearm_R=[("x", 20)],
             upper_arm_L=[("y", ARM_DOWN - 10), ("x", 55)], forearm_L=[("x", 10)], hand_L=[("x", -40)])
action("land", 24, seq([(0, mix(fall(0), TUCK, 0.3)), (0.2, LAND_LOW), (0.55, LAND_LOW), (1.0, STAND)]), loop=False, ground=1)

def cast(side):
    o = "L" if side == "R" else "R"
    aim = P(**{"spine": [("x", 6), ("z", 14 if side == "R" else -14)], "chest": [("x", 4)], "head": [("x", -14)],
               f"upper_arm_{side}": [("y", 40), ("x", 142)], f"forearm_{side}": [("x", 6)],
               f"hand_{side}": [("x", -50)],
               f"upper_arm_{o}": [("y", ARM_DOWN - 25), ("x", -20)], f"forearm_{o}": [("x", 50)],
               "sym_thigh": [("x", 10)], "sym_shin": [("x", -20)]})
    wind = P(**{"spine": [("x", -6), ("z", -10 if side == "R" else 10)],
                f"upper_arm_{side}": [("y", ARM_DOWN - 10), ("x", 40)], f"forearm_{side}": [("x", 110)],
                f"upper_arm_{o}": [("y", ARM_DOWN - 10), ("x", 10)], f"forearm_{o}": [("x", 40)],
                "sym_thigh": [("x", 15)], "sym_shin": [("x", -30)]})
    return seq([(0, wind), (0.35, aim), (1.0, aim)])
action("cast_R", 12, cast("R"), loop=False, ground=1)
action("cast_L", 12, cast("L"), loop=False, ground=1)

# swing: one arm up on the line, the pendulum read by phase: t=0 back reach, 0.5 bottom tuck, 1 forward reach
def swing(side):
    o = "L" if side == "R" else "R"
    sx = 1 if side == "R" else -1
    def f(t):
        # u: 0 at the ends (legs long), 1 at the bottom (legs tucked and driving)
        u = math.sin(math.pi * t)
        tuck = smooth(max(0.0, min(1.0, (t - 0.62) / 0.33)))
        back = 1.0 - t      # early: legs trail behind; late: legs kick forward
        return P(**{
            "loc": (0, 0, 0),
            "hips": [("x", lerp(-20, 25, t))],
            "spine": [("x", lerp(8, -10, t)), ("z", 8 * sx)], "chest": [("x", lerp(6, -6, t))], "head": [("x", lerp(-18, 6, t))],
            f"upper_arm_{side}": [("y", 46), ("x", 168)], f"forearm_{side}": [("x", 10)], f"hand_{side}": [("x", -15)],
            f"upper_arm_{o}": [("y", ARM_DOWN - 75 + 20 * u), ("x", lerp(-10, 40, t))], f"forearm_{o}": [("x", 25 + 40 * u)],
            # back of the arc: legs trail long; the bottom: they drive through, knees soft;
            # the forward top: a tight tuck before the release
            "thigh_R": [("x", lerp(-28, 18, t) + 80 * tuck + 12 * u)], "thigh_L": [("x", lerp(-14, 30, t) + 72 * tuck + 8 * u)],
            "shin_R": [("x", -12 - 25 * u - 105 * tuck)], "shin_L": [("x", -35 - 20 * u - 100 * tuck)],
            "sym_foot": [("x", -25)],
        })
    return f
action("swing_R", 40, swing("R"), loop=False)
action("swing_L", 40, swing("L"), loop=False)

# release: a forward flip in a tuck, opening up at the end
def flip(t):
    tuck = math.sin(math.pi * min(1.0, t * 1.15))
    p = mix(mix(fall(0), TUCK, 0), TUCK, tuck)
    q = qof(p["hips"]) if "hips" in p else Quaternion()
    spin = Quaternion(AXIS["x"], math.radians(-360 * smooth(min(1.0, t * 1.1))))
    p["hips"] = ("__q", spin @ q)
    lo = Vector(p.get("loc", (0, 0, 0)))
    p["loc"] = tuple(lo + Vector((0, 0, 0.35 * math.sin(math.pi * t))))
    return p
action("release_flip", 26, flip, loop=False)

# perch: crouched on a ledge, one hand down for balance, scanning the street
def perch(t):
    b = math.sin(2 * math.pi * t)
    p = dict(CROUCH)
    p.update(P(loc=(0, 0.04, -0.42), hips=[("x", 22)], spine=[("x", -24)], chest=[("x", -8 + 2 * b)],
               head=[("x", 30), ("z", 22 * math.sin(2 * math.pi * t))],
               thigh_R=[("x", 100), ("y", 14)], thigh_L=[("x", 95), ("y", -14)], sym_shin=[("x", -140)], sym_foot=[("x", 35)],
               upper_arm_R=[("y", ARM_DOWN + 8), ("x", 62)], forearm_R=[("x", 8)], hand_R=[("x", -70)],
               upper_arm_L=[("y", ARM_DOWN + 12), ("x", 52)], forearm_L=[("x", 55)], hand_L=[("x", 10)]))
    return p
action("perch", 90, perch, ground=1)

# dive: head-first fall at speed, arms swept back
def dive(t):
    w = math.sin(2 * math.pi * t)
    return P(spine=[("x", -4)], head=[("x", 30)], sym_thigh=[("x", -8 + 3 * w)], shin_R=[("x", -10 - 5 * w)], shin_L=[("x", -10 + 5 * w)],
             sym_foot=[("x", -40)], sym_upper_arm=[("y", ARM_DOWN - 20), ("x", -30)], sym_forearm=[("x", 6)])
action("dive", 30, dive)

rig.animation_data.action = None
set_pose({})
bpy.ops.object.mode_set(mode="OBJECT")

# ------------------------------------------------------------------ export
bpy.ops.object.select_all(action="DESELECT")
rig.select_set(True); body.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", use_selection=True,
                          export_animations=True, export_animation_mode="ACTIONS", export_skins=True,
                          export_yup=True, export_apply=False)
print("HERO exported %s with %d actions: %s" % (OUT, len(ACTIONS), " ".join(ACTIONS)))
