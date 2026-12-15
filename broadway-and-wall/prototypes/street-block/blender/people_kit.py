# Broadway & Wall -- the city's people, built in Blender (step 5, GODOT_CITY_PLAN.md).
#
# Smooth, properly proportioned figures for the pavement crowds (godot/people.gd) and their
# animation, all from this script (no downloaded models):
#   * two builds on ONE skeleton (masc, fem): a body grown from its joints with Blender's
#     Skin modifier and subdivided, a separate smooth head, hair (a crop and long hair),
#     a skirt, and accessories (shoulder bag, backpack, phone, umbrella) rigid on their bones;
#   * three levels of detail of each (subdivision 2, 1, 0);
#   * six clips posed bone by bone: walk, walk with a phone, walk under an umbrella, idle,
#     talk (gestures), idle reading a phone.
# Nothing is baked per vertex: the export is each mesh (positions, normals, part codes,
# its four bones and weights) and each clip's bone matrices, frame by frame. Godot skins
# the crowd on the GPU from a small texture of those matrices (life_people.gdshader), so a
# figure costs one transform a frame on the CPU, whatever it is doing.
#
#   blender -b --python blender/people_kit.py      -> assets/life/people.bin
#
# Frame: Blender's (z up, metres, the figure faces +y, its right is +x); written in Godot's
# (x, z, -y), so the figure faces -z there.
import bpy, bmesh, math, os, struct
from mathutils import Vector, Matrix, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "assets", "life", "people.bin")
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ------------------------------------------------------------------ the skeleton
# (name, parent, head, tail) for a figure 1.75 m tall; the fem build is scaled to 1.66 m
# by the bones' own lengths in the clips (the same skeleton, posed the same way).
def skeleton(fem):
    k = 0.95 if fem else 1.0
    sh = 0.175 if fem else 0.2          # half shoulder width
    hp = 0.1 if fem else 0.095          # hip joint from the middle
    B = [("pelvis", None, (0, 0, 0.92), (0, 0, 1.02)),
         ("spine", "pelvis", (0, 0, 1.02), (0, 0, 1.22)),
         ("chest", "spine", (0, 0, 1.22), (0, 0, 1.42)),
         ("neck", "chest", (0, 0.005, 1.42), (0, 0.01, 1.53)),
         ("head", "neck", (0, 0.01, 1.53), (0, 0.01, 1.75))]
    for s, n in ((1, "R"), (-1, "L")):
        B += [("shoulder." + n, "chest", (s * 0.05, 0, 1.4), (s * sh, 0, 1.41)),
              ("upper_arm." + n, "shoulder." + n, (s * sh, 0, 1.41), (s * (sh + 0.02), -0.005, 1.13)),
              ("forearm." + n, "upper_arm." + n, (s * (sh + 0.02), -0.005, 1.13), (s * (sh + 0.025), 0.015, 0.89)),
              ("hand." + n, "forearm." + n, (s * (sh + 0.025), 0.015, 0.89), (s * (sh + 0.025), 0.02, 0.8)),
              ("thigh." + n, "pelvis", (s * hp, 0, 0.92), (s * hp, 0.01, 0.5)),
              ("shin." + n, "thigh." + n, (s * hp, 0.01, 0.5), (s * hp, -0.01, 0.09)),
              ("foot." + n, "shin." + n, (s * hp, -0.01, 0.09), (s * hp, 0.15, 0.03))]
    return [(a, b, tuple(x * k for x in h), tuple(x * k for x in t)) for (a, b, h, t) in B]

BONES = [b[0] for b in skeleton(False)]


def make_armature(fem):
    arm = bpy.data.armatures.new("rig")
    ob = bpy.data.objects.new("rig_" + ("f" if fem else "m"), arm)
    scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for (name, parent, h, t) in skeleton(fem):
        eb = arm.edit_bones.new(name)
        eb.head = Vector(h); eb.tail = Vector(t)
        # roll so each bone's local X is the world's X: rotations about X swing fore and aft
        eb.align_roll(Vector((0, 1, 0)) if abs(eb.vector.normalized().z) > 0.5 else Vector((0, 0, 1)))
        if parent:
            eb.parent = arm.edit_bones[parent]
            eb.use_connect = False
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


# ------------------------------------------------------------------ the body
# Region codes (UV2.x) say whose colour a part wears in the shader:
TOP, BOTTOM, SKIN, HAIR, SHOE, BAG, PACK, PHONE, CANOPY, METAL, EYE, LIP, SLEEVE, BROW, SCLERA = range(15)
# Part codes (UV.y) say what may be hidden per person: 0 body, 3 bag, 4 phone, 5 umbrella,
# 6 long hair, 7 skirt, 8 backpack, 10 short hair; UV.x is the side (-1/+1).


def body(fem):
    """The body as one skin-modifier mesh grown along the joints, radii per joint (x, y)."""
    me = bpy.data.meshes.new("body")
    bm = bmesh.new()
    k = 0.95 if fem else 1.0
    def V(p, r):
        v = bm.verts.new(Vector(p) * k)
        rad[v] = r
        return v
    rad = {}
    sh = 0.175 if fem else 0.2
    hp = 0.1 if fem else 0.095
    if fem:
        hips, waist, chest, shoulders = (0.165, 0.11), (0.12, 0.085), (0.15, 0.105), (0.13, 0.085)
    else:
        hips, waist, chest, shoulders = (0.155, 0.1), (0.14, 0.095), (0.17, 0.11), (0.155, 0.095)
    crotch = V((0, 0, 0.86), (0.13, 0.09))
    pelvis = V((0, 0, 0.95), hips)
    waist_v = V((0, 0, 1.08), waist)
    chest_v = V((0, 0.01, 1.27), chest)
    top = V((0, 0, 1.4), shoulders)
    neck0 = V((0, 0.005, 1.46), (0.055, 0.055))
    neck1 = V((0, 0.012, 1.54), (0.05, 0.05))
    E = [(crotch, pelvis), (pelvis, waist_v), (waist_v, chest_v), (chest_v, top), (top, neck0), (neck0, neck1)]
    for s in (1, -1):
        sho = V((s * (sh - 0.03), 0, 1.375), (0.062, 0.058))
        elb = V((s * (sh + 0.02), -0.005, 1.13), (0.042, 0.042))
        wri = V((s * (sh + 0.025), 0.015, 0.9), (0.032, 0.028))
        hip = V((s * hp, 0, 0.88), (0.09, 0.09) if not fem else (0.095, 0.095))
        knee = V((s * hp, 0.01, 0.5), (0.055, 0.058))
        calf = V((s * hp, -0.01, 0.33), (0.052, 0.055))
        ank = V((s * hp, -0.01, 0.1), (0.035, 0.038))
        heel = V((s * hp, -0.04, 0.04), (0.04, 0.035))
        toe = V((s * hp, 0.15, 0.035), (0.045, 0.03))
        E += [(top, sho), (sho, elb), (elb, wri), (crotch, hip), (hip, knee), (knee, calf), (calf, ank), (ank, heel), (ank, toe)]
    for a, b in E:
        bm.edges.new((a, b))
    bm.to_mesh(me)
    ob = bpy.data.objects.new("body", me)
    scene.collection.objects.link(ob)
    sk = ob.modifiers.new("skin", "SKIN")
    sk.branch_smoothing = 0.6
    for i, v in enumerate(bm.verts):
        me.skin_vertices[0].data[i].radius = rad[v]
    me.skin_vertices[0].data[0].use_root = True
    bm.free()
    return ob


def head_parts(fem, P):
    """A smooth head (an ellipsoid with a jaw), eyes, lips, ears; hair crop and long hair."""
    k = 0.95 if fem else 1.0
    c = Vector((0, 0.015, 1.64)) * k
    P.ellipsoid(c, (0.085, 0.1, 0.115), SKIN, "head", seg=14)
    P.ellipsoid(c + Vector((0, 0.035, -0.06)) * k, (0.065, 0.07, 0.05), SKIN, "head", seg=10)      # jaw
    P.ellipsoid(c + Vector((0, 0.095, -0.005)) * k, (0.016, 0.02, 0.028), SKIN, "head", seg=6)     # nose
    for s in (1, -1):
        P.ellipsoid(c + Vector((s * 0.033, 0.088, 0.02)) * k, (0.012, 0.006, 0.008), EYE, "head", seg=6)
        P.ellipsoid(c + Vector((s * 0.085, 0.0, 0.0)) * k, (0.012, 0.022, 0.03), SKIN, "head", seg=6)
    P.ellipsoid(c + Vector((0, 0.088, -0.048)) * k, (0.022, 0.008, 0.007), LIP, "head", seg=6)
    for s in (1, -1):
        P.ellipsoid(c + Vector((s * 0.035, 0.09, 0.043)) * k, (0.022, 0.006, 0.0055), BROW, "head", seg=6)
    # hair: a cap on the crown (everyone), a crop at the back (10) or long hair (6)
    P.ellipsoid(c + Vector((0, -0.008, 0.012)) * k, (0.094, 0.111, 0.124), HAIR, "head", seg=16, zmin=-0.3, face_cut=0.22)
    P.ellipsoid(c + Vector((0, -0.035, -0.01)) * k, (0.088, 0.08, 0.1), HAIR, "head", seg=10, part=10)
    P.ellipsoid(c + Vector((0, -0.045, -0.07)) * k, (0.1, 0.07, 0.17), HAIR, "head", seg=10, part=6)


def hands_feet(fem, P):
    """Shaped hands (a palm, four fingers curling in, a thumb) and shoes over the feet."""
    k = 0.95 if fem else 1.0
    sh = 0.175 if fem else 0.2
    hp = 0.1 if fem else 0.095
    for s, n in ((1, "R"), (-1, "L")):
        w = Vector((s * (sh + 0.025), 0.015, 0.895)) * k        # the wrist
        P.ellipsoid(w + Vector((-s * 0.004, 0.0, -0.045)) * k, (0.016, 0.042, 0.05), SKIN, "hand." + n, seg=8)
        for i, dy in enumerate((-0.027, -0.009, 0.009, 0.026)):
            ln = (0.034, 0.04, 0.038, 0.03)[i]
            P.ellipsoid(w + Vector((-s * 0.008, dy, -0.095 - ln * 0.5)) * k, (0.009, 0.0095, ln * 0.6), SKIN, "hand." + n, seg=6)
        P.ellipsoid(w + Vector((-s * 0.014, 0.04, -0.05)) * k, (0.01, 0.022, 0.011), SKIN, "hand." + n, seg=6)
        # a shoe: a rounded toe box and a heel, over the foot
        P.ellipsoid(Vector((s * hp, 0.055, 0.045)) * k, (0.052, 0.135, 0.05), SHOE, "foot." + n, seg=10)
        P.ellipsoid(Vector((s * hp, -0.035, 0.05)) * k, (0.046, 0.06, 0.055), SHOE, "shin." + n, seg=8)


def accessories(fem, P):
    k = 0.95 if fem else 1.0
    sh = 0.175 if fem else 0.2
    # a shoulder bag on the left hip, its strap across the chest (3)
    P.box(Vector((-sh - 0.06, 0.0, 0.95)) * k, (0.07, 0.26, 0.22), BAG, "pelvis", part=3)
    P.bar(Vector((-sh + 0.02, 0, 1.05)) * k, Vector((sh * 0.6, 0.06, 1.4)) * k, 0.03, BAG, "chest", part=3)
    # a backpack (8)
    P.box(Vector((0, -0.16, 1.2)) * k, (0.3, 0.13, 0.4), PACK, "chest", part=8)
    # the phone in the right hand (4), the umbrella in it (5): placed where the hand is in
    # the hand's rest pose and carried by that bone
    hand = Vector((sh + 0.025, 0.018, 0.83)) * k
    P.box(hand + Vector((-0.03, 0.03, 0.0)), (0.012, 0.075, 0.15), PHONE, "hand.R", part=4)
    P.bar(hand + Vector((-0.02, 0, -0.02)), hand + Vector((-0.02, 0, 1.0)), 0.018, METAL, "hand.R", part=5)
    P.cone(hand + Vector((-0.02, 0, 0.95)), 0.52, 0.26, CANOPY, "hand.R", part=5)


class Parts:
    """Rigid pieces (head, hair, accessories) as one bmesh, each vertex tagged with its bone."""

    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.uv2 = self.bm.loops.layers.uv.new("UV2")
        self.bone = self.bm.verts.layers.int.new("bone")

    def _tag(self, verts, region, bone, part, side=0):
        bi = BONES.index(bone)
        for v in verts:
            v[self.bone] = bi
        for f in {f for v in verts for f in v.link_faces}:
            for l in f.loops:
                l[self.uv].uv = (side, part)
                l[self.uv2].uv = (region, 0)

    def ellipsoid(self, c, r, region, bone, seg=12, part=0, zmin=-2.0, face_cut=None):
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=max(6, seg * 2 // 3), radius=1.0)
        vs = res["verts"]
        # face_cut: drop the front below this height (unit sphere): a hairline, not a helmet
        drop = [v for v in vs if v.co.z < zmin or (face_cut is not None and v.co.y > 0.25 and v.co.z < face_cut + 0.5 * (1.0 - v.co.y))]
        for v in vs:
            v.co = Vector((v.co.x * r[0], v.co.y * r[1], v.co.z * r[2])) + Vector(c)
        keep = [v for v in vs if v not in drop]
        if drop:
            bmesh.ops.delete(self.bm, geom=drop, context="VERTS")
        self._tag(keep, region, bone, part)

    def box(self, c, s, region, bone, part=0):
        res = bmesh.ops.create_cube(self.bm, size=1.0)
        for v in res["verts"]:
            v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2])) + Vector(c)
        self._tag(res["verts"], region, bone, part)

    def rbox(self, c, r, region, bone, part=0, seg=12, sq=0.35):
        """A box with rounded edges (a superellipsoid): half sizes r, roundness sq (1 a sphere)."""
        res = bmesh.ops.create_uvsphere(self.bm, u_segments=seg, v_segments=seg * 2 // 3, radius=1.0)
        for v in res["verts"]:
            q = [math.copysign(abs(x) ** sq, x) for x in v.co]
            v.co = Vector((q[0] * r[0], q[1] * r[1], q[2] * r[2])) + Vector(c)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.smooth = True
        self._tag(res["verts"], region, bone, part)

    def bar(self, a, b, t, region, bone, part=0):
        d = b - a
        res = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=6, radius1=t / 2, radius2=t / 2, depth=d.length)
        rot = d.to_track_quat("Z", "Y").to_matrix()
        for v in res["verts"]:
            v.co = rot @ v.co + (a + b) / 2
        self._tag(res["verts"], region, bone, part)

    def cone(self, c, r, h, region, bone, part=0):
        res = bmesh.ops.create_cone(self.bm, cap_ends=False, segments=12, radius1=r, radius2=0.02, depth=h)
        for v in res["verts"]:
            v.co = v.co + c
        # both faces of the canopy: a second, reversed copy
        dup = bmesh.ops.duplicate(self.bm, geom=list({f for v in res["verts"] for f in v.link_faces}))
        faces = [g for g in dup["geom"] if isinstance(g, bmesh.types.BMFace)]
        bmesh.ops.reverse_faces(self.bm, faces=faces)
        vs = list(res["verts"]) + [g for g in dup["geom"] if isinstance(g, bmesh.types.BMVert)]
        self._tag(vs, region, bone, part)



# ------------------------------------------------------------------ the MakeHuman body
# When tools/fetch-people.sh has fetched them (assets/makehuman/), the bodies are the CC0
# MakeHuman base mesh shaped by its macro targets: each build is the mean of the three
# young caucasian, african and asian targets of its sex (skin tone and features vary in
# the shader). The skeleton is fitted to the mesh's own joint markers; its arms are brought
# down from the A pose before weighting, so the clips (posed for hanging arms) fit.
MH = os.path.join(os.path.dirname(HERE), "assets", "makehuman")
_mh = {}


def _mh_load():
    if _mh:
        return _mh
    V, groups, faces = [], {}, {}
    VT, fuv = [], {}
    cur = None
    for line in open(os.path.join(MH, "base.obj")):
        if line.startswith("v "):
            V.append([float(t) for t in line.split()[1:4]])
        elif line.startswith("vt "):
            VT.append(tuple(float(t) for t in line.split()[1:3]))
        elif line.startswith("g "):
            cur = line.split()[1]
        elif line.startswith("f "):
            f = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            faces.setdefault(cur, []).append(f)
            fuv.setdefault(cur, []).append([int(t.split("/")[1]) - 1 if t.count("/") >= 1 and t.split("/")[1] else -1 for t in line.split()[1:]])
            groups.setdefault(cur, set()).update(f)
    tg = {}
    for sex in ("female", "male"):
        off = {}
        for e in ("caucasian", "african", "asian"):
            for line in open(os.path.join(MH, "%s-%s-young.target" % (e, sex))):
                if line[0] in "#\n" or not line.strip():
                    continue
                i, dx, dy, dz = line.split()
                o = off.setdefault(int(i), [0.0, 0.0, 0.0])
                o[0] += float(dx) / 3; o[1] += float(dy) / 3; o[2] += float(dz) / 3
        tg[sex] = off
    _mh.update(V=V, groups=groups, faces=faces, tg=tg, VT=VT, fuv=fuv)
    return _mh


def mh_shape(fem):
    """The body's vertices in Blender's frame (z up, facing +y, right +x), metres, feet on
    the ground, 1.75 m (fem 0.95 of that); and the joint markers' centres."""
    d = _mh_load()
    off = d["tg"]["female" if fem else "male"]
    P = []
    Qo = []
    for i, v in enumerate(d["V"]):
        o = off.get(i, (0.0, 0.0, 0.0))
        x, y, z = v[0] + o[0], v[1] + o[1], v[2] + o[2]
        Qo.append(Vector((x, y, z)))
        # OBJ: y up, the figure faces +z, its right at -x
        P.append(Vector((-x, z, y)))
    body = d["groups"]["body"]
    zmin = min(P[i].z for i in body); zmax = max(P[i].z for i in body)
    k = (0.95 if fem else 1.0) * 1.75 / (zmax - zmin)
    P = [Vector((p.x * k, p.y * k, (p.z - zmin) * k)) for p in P]
    _mh["fit"] = (Qo, k, zmin)
    J = {}
    for g, vs in d["groups"].items():
        if g.startswith("joint-"):
            J[g[6:]] = sum((P[i] for i in vs), Vector()) / len(vs)
    return P, J


SYS = os.path.join(MH, "system")
LAYERS = []          # texture layers, in order: the item names (godot: life/people_tex/<name>.webp)


def fit_item(kind, name, part, region):
    """A MakeHuman proxy (.mhclo + .obj) fitted to the shaped body: each of its vertices is
    a weighted sum of three body vertices plus an offset scaled by the body's own size."""
    folder = os.path.join(SYS, kind, name)
    clo = [l for l in open(os.path.join(folder, name + ".mhclo"))]
    Qo, k, zmin = _mh["fit"]
    scl = [1.0, 1.0, 1.0]
    refs = []
    in_verts = False
    obj_file = name + ".obj"
    dele = set()
    in_del = False
    for l in clo:
        t = l.split()
        if not t or t[0].startswith("#"):
            continue
        if t[0] == "delete_verts":
            in_del = True; in_verts = False
            continue
        if in_del:
            # "a - b" ranges and single indices: the body under the garment, never seen
            i = 0
            while i < len(t):
                if i + 2 < len(t) and t[i + 1] == "-":
                    dele.update(range(int(t[i]), int(t[i + 2]) + 1)); i += 3
                else:
                    try:
                        dele.add(int(t[i]))
                    except ValueError:
                        in_del = False; break
                    i += 1
            continue
        if t[0] in ("x_scale", "y_scale", "z_scale"):
            ax = "xyz".index(t[0][0])
            scl[ax] = abs(Qo[int(t[1])][ax] - Qo[int(t[2])][ax]) / float(t[3])
        elif t[0] == "obj_file":
            obj_file = t[1]
        elif t[0] == "verts":
            in_verts = True
        elif in_verts and not t[0].lstrip("-").replace(".", "").isdigit():
            continue                      # a keyword line (material, ...) inside the vertex list
        elif in_verts:
            try:
                if len(t) == 1:
                    refs.append(((int(t[0]), 0, 0), (1.0, 0.0, 0.0), (0.0, 0.0, 0.0)))
                elif len(t) >= 9:
                    refs.append(((int(t[0]), int(t[1]), int(t[2])), tuple(map(float, t[3:6])), tuple(map(float, t[6:9]))))
                else:
                    in_verts = False
            except ValueError:
                in_verts = False
    V, VT, F = [], [], []
    for l in open(os.path.join(folder, obj_file)):
        if l.startswith("v "):
            V.append(1)
        elif l.startswith("vt "):
            VT.append(tuple(map(float, l.split()[1:3])))
        elif l.startswith("f "):
            F.append([(int(a.split("/")[0]) - 1, int(a.split("/")[1]) - 1 if "/" in a and a.split("/")[1] else -1) for a in l.split()[1:]])
    pts = []
    for (i, j, kk), (wi, wj, wk), (dx, dy, dz) in refs[:len(V)]:
        q = Qo[i] * wi + Qo[j] * wj + Qo[kk] * wk + Vector((dx * scl[0], dy * scl[1], dz * scl[2]))
        pts.append(Vector((-q.x * k, q.z * k, (q.y - zmin) * k)))
    print("PEOPLE fit", name, len(V), "verts", len(refs), "refs", len(F), "faces")
    if len(pts) < len(V):
        F = [f for f in F if all(a < len(pts) for a, _ in f)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(pts, [], [[a for a, _ in f] for f in F])
    me.validate()
    uvl = me.uv_layers.new(name="UVMap")
    li = 0
    for f in F:
        for a, b in f:
            uvl.data[li].uv = VT[b] if b >= 0 else (0.0, 0.0)
            li += 1
    for pl in me.polygons:
        pl.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    scene.collection.objects.link(ob)
    if name not in LAYERS:
        LAYERS.append(name)
    ob["part"] = part; ob["region"] = region; ob["layer"] = LAYERS.index(name)
    _mh.setdefault("dele", {})[name] = dele
    return ob


def bone_weights(dst, B):
    """Each vertex of dst weighted to its two nearest bones (by distance to the bone's
    segment): for coats, whose sleeves stand off the arm and must follow its bones."""
    dst.vertex_groups.clear()
    groups = {b[0]: dst.vertex_groups.new(name=b[0]) for b in B}
    segs = [(b[0], Vector(b[2]), Vector(b[3])) for b in B if not b[0].startswith(("hand", "foot", "head", "neck"))]
    for v in dst.data.vertices:
        ds = []
        for (n, a, b) in segs:
            ab = b - a
            t = max(0.0, min(1.0, (v.co - a).dot(ab) / max(1e-9, ab.dot(ab))))
            ds.append(((v.co - (a + ab * t)).length, n))
        ds.sort()
        (d0, n0), (d1, n1) = ds[0], ds[1]
        w0 = 1.0 / max(d0, 0.005) ** 2; w1 = 1.0 / max(d1, 0.005) ** 2
        if d1 > d0 * 2.5:
            w1 = 0.0
        groups[n0].add([v.index], w0 / (w0 + w1), "REPLACE")
        if w1 > 0:
            groups[n1].add([v.index], w1 / (w0 + w1), "REPLACE")


def copy_weights(src, dst, waist_z=None):
    """Each vertex of dst takes the bone weights of the nearest vertex of src. waist_z (arms
    down): below it a garment never takes an arm's weights, or the hands hanging at the hips
    would carry pieces of shorts and skirts away with them."""
    from mathutils.kdtree import KDTree
    names = {g.index: g.name for g in src.vertex_groups}
    sw = [[(names[g.group], g.weight) for g in v.groups] for v in src.data.vertices]
    arm = ("hand", "forearm", "upper_arm")

    def tree(ok):
        ids = [v.index for v in src.data.vertices if ok(v.index)]
        kd = KDTree(max(1, len(ids)))
        for i in ids:
            kd.insert(src.data.vertices[i].co, i)
        kd.balance()
        return kd
    kd = tree(lambda i: True)
    kd_leg = kd
    kd_arm = kd
    aw = dst.data.attributes.get("armw")
    if waist_z is not None:
        kd_leg = tree(lambda i: not sw[i] or not max(sw[i], key=lambda x: x[1])[0].startswith(arm))
        if aw is not None:
            kd_arm = tree(lambda i: bool(sw[i]) and max(sw[i], key=lambda x: x[1])[0].startswith(arm))
    dst.vertex_groups.clear()
    groups = {n: dst.vertex_groups.new(name=n) for n in names.values()}
    for v in dst.data.vertices:
        if waist_z is not None and v.co.z < waist_z:
            # below the waist: a sleeve (an arm's, as fitted with the arms out) takes the arm's
            # weights, anything else never does
            sleeve = aw is not None and aw.data[v.index].value > 0.5
            _, i, _ = (kd_arm if sleeve else kd_leg).find(v.co)
        else:
            _, i, _ = kd.find(v.co)
        for n, w in sw[i]:
            groups[n].add([v.index], w, "REPLACE")


def legs_off_hands(ob, B):
    """With the arms down the hands hang beside the thighs, and heat weighting gives some of
    the thigh's skin to the hand: in a stride a strip of leg would stay behind with the arm.
    A vertex nearer a leg bone than an arm bone loses its arm weights."""
    seg = {b[0]: (b[2], b[3]) for b in B}

    def d(p, n):
        a, b = seg[n]
        ab = b - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / max(1e-9, ab.dot(ab))))
        return (p - (a + ab * t)).length
    names = {g.index: g.name for g in ob.vertex_groups}
    hv = ob.data.attributes.get("handv")
    arm = ("hand", "forearm", "upper_arm")
    legs = ["thigh.R", "thigh.L", "shin.R", "shin.L"]
    arms = [n for n in seg if n.startswith(arm)]
    for v in ob.data.vertices:
        ga = [g for g in v.groups if names[g.group].startswith(arm) and g.weight > 0.0]
        if not ga or len(ga) == len(v.groups):
            continue
        if hv is not None and hv.data[v.index].value > 0.5:
            continue                       # the hand's own skin (a curled fingertip by the thigh)
        if min(d(v.co, n) for n in legs) < min(d(v.co, n) for n in arms):
            for g in ga:
                ob.vertex_groups[g.group].remove([v.index])


def fill_weights(ob):
    """Heat weighting can leave a vertex with no bone (curled fingertips close to the palm):
    such a vertex would stay at the pelvis while the hand moves, a spike across the body.
    It takes the weights of the nearest vertex that has them."""
    from mathutils.kdtree import KDTree
    vs = ob.data.vertices
    ok = [v.index for v in vs if any(g.weight > 1e-4 for g in v.groups)]
    bad = [v.index for v in vs if not any(g.weight > 1e-4 for g in v.groups)]
    if not bad:
        return
    kd = KDTree(len(ok))
    for i in ok:
        kd.insert(vs[i].co, i)
    kd.balance()
    for i in bad:
        _, j, _ = kd.find(vs[i].co)
        for g in vs[j].groups:
            ob.vertex_groups[g.group].add([i], g.weight, "REPLACE")
    print("PEOPLE filled weights for", len(bad), "vertices")


def relax_hands(P, J, body):
    """MakeHuman's rest hand is spread flat, the fingers splayed like a claw. A hand at rest
    (walking, or holding nothing) closes a little: the fingers drawn in together, each bent at
    its three joints (knuckle, middle, end: ~18, 32, 20 degrees, a relaxed hand) towards the
    palm, the thumb in towards the index finger. Done on the rest shape, finger by finger from
    MakeHuman's finger joints (finger-N-1 knuckle .. -4 tip; N 1 the thumb)."""
    from mathutils import Matrix as M

    def rot(p, piv, axis, ang):
        return M.Rotation(ang, 3, axis) @ (p - piv) + piv

    def seg(p, a, b):
        ab = b - a
        t = (p - a).dot(ab) / max(1e-12, ab.length_squared)
        return (p - (a + ab * max(0.0, min(1.0, t)))).length, t
    for m in ("r", "l"):
        w = J["%s-hand" % m]
        F = {f: [J["%s-finger-%d-%d" % (m, f, k)] for k in range(1, 5)] for f in range(1, 6)}
        n = (F[2][0] - w).cross(F[5][0] - w).normalized()
        if n.z > 0:
            n = -n                                         # (the palms face down in the A pose)
        mid = (F[3][3] - F[3][0]).normalized()
        near = [i for i in body if (P[i] - w).length < 0.24]
        for i in near:
            p = P[i]
            # which finger, and how far along it (only what is past a knuckle moves)
            best = None
            for f in range(1, 6):
                ch = F[f]
                for sgi in range(3):
                    dd, t = seg(p, ch[sgi], ch[sgi + 1])
                    if sgi == 2 and t > 1.0:
                        dd = (p - ch[3]).length * 0.8                # the finger's tip, past the last joint
                    if best is None or dd < best[0]:
                        best = (dd, f, sgi, t)
            dd, f, sgi, t = best
            if dd > 0.02:
                continue
            ch = F[f]
            d0 = (ch[3] - ch[0]).normalized()
            k = d0.cross(n).normalized()
            if f == 1:
                angs = [0.0, 0.25, 0.3]                            # the thumb: in, a little bent
            else:
                angs = [0.32, 0.56, 0.35]
            # the knuckle's blend: the skin over it moves half way
            wk = max(0.0, min(1.0, ((p - ch[0]).dot(d0) + 0.006) / 0.012))
            q = p.copy()
            if sgi >= 2 and t > 0.0:
                q = rot(q, ch[2], k, angs[2])
            if sgi >= 1:
                q = rot(q, ch[1], k, angs[1] * (1.0 if sgi > 1 or t > 0.15 else max(0.0, t / 0.15)))
            q = rot(q, ch[0], k, angs[0] * wk)
            if f != 1:
                # drawn in together: towards the middle finger, about the palm's normal
                a = d0.angle(mid) if d0.dot(mid) < 0.9999 else 0.0
                sgn = 1.0 if d0.cross(mid).dot(n) > 0 else -1.0
                q = rot(q, ch[0], n, sgn * a * 0.45 * wk)
            P[i] = q
        # MakeHuman's hands read big at street distance: 12% smaller about the wrist
        ax = (F[3][0] - w).normalized()
        for i in near:
            pr = (P[i] - w).dot(ax)
            if pr > 0.0:
                k = min(1.0, pr / 0.03)
                P[i] = w + (P[i] - w) * (1.0 - 0.12 * k * k * (3 - 2 * k))


SKIRTS = {"female_elegantsuit01"}
SHORTS = {"female_casualsuit02"}     # outfits whose bottoms are shorts (winter: worn as trousers)


def skirt_weights(g, hip, knee, flare=True):
    """A skirt hangs from the hips: the nearest body vertex would tie its hem to one thigh or
    shin, and the walk would tear it into strips stuck to the legs. Below the hips it follows the
    pelvis and both thighs equally, more of the thighs towards the hem; flare: widen it a
    little (once, on the A-pose fit) so the knees stay inside it in a stride.
    hip, knee: the hip joints' and knees' midpoints."""
    hip_z, knee_z = hip.z, knee.z
    gs = {n: (g.vertex_groups.get(n) or g.vertex_groups.new(name=n)) for n in ("pelvis", "thigh.R", "thigh.L")}
    for v in g.data.vertices:
        if v.co.z > hip_z + 0.03:
            continue
        t = max(0.0, min(1.0, (hip_z + 0.03 - v.co.z) / max(0.05, hip_z - knee_z)))
        for x in g.vertex_groups:
            x.remove([v.index])
        gs["pelvis"].add([v.index], 1.0 - 0.6 * t, "REPLACE")
        gs["thigh.R"].add([v.index], 0.3 * t, "REPLACE")
        gs["thigh.L"].add([v.index], 0.3 * t, "REPLACE")
        if flare:
            f = 1.0 + 0.15 * t
            v.co.x = hip.x + (v.co.x - hip.x) * f
            v.co.y = hip.y + (v.co.y - hip.y) * f


COAT, PADDED = 22, 23
SCARF = 24


def tailored_coats(ob, J, under):
    """Tailored wool coats, lofted ring by ring round the body in the A pose (so they are posed
    with it): each ring the convex hull of the body and what is worn under it at that height
    (the support function, angle by angle), stood off for the cloth and its ease, smoothed up
    and down so the anatomy goes; from the hips it falls straight. A centre-front opening with
    an overlap, a V at the chest with lapels, a turn-down collar, set-in sleeves to the wrist
    with a cuff, a turned hem; the front parts a little at the hem.
    Part 80 the long overcoat (just above the knee), 82 the short double-breasted pea coat.
    UV: torso u = round the body from the front (0..1), v = height; sleeves u = 2 + along the
    arm; collar u = 3 + round; lapels u = 4 + across (the shader draws seams, buttons, pockets
    and the back vent from these)."""
    hip_z = (J["r-upper-leg"].z + J["l-upper-leg"].z) / 2
    knee_z = (J["r-knee"].z + J["l-knee"].z) / 2
    neck_z = J["neck"].z
    sh_z = (J["r-shoulder"].z + J["l-shoulder"].z) / 2
    arms = [(J["%s-shoulder" % m], J["%s-elbow" % m], J["%s-hand" % m]) for m in ("r", "l")]
    cloud = [v.co.copy() for v in ob.data.vertices] + [v.co.copy() for g in under for v in g.data.vertices]

    def on_arm(p):
        for (sh, el, wr) in arms:
            ab = el - sh
            t = (p - sh).dot(ab) / ab.length_squared
            if t > 0.02 and (p - (sh + ab * min(1.0, t))).length < 0.11:
                return True
            ab2 = wr - el
            t2 = (p - el).dot(ab2) / ab2.length_squared
            if t2 > -0.1 and (p - (el + ab2 * min(2.2, t2))).length < 0.12:      # (the hand and fingers too)
                return True
        return False
    trunk = [p for p in cloud if p.z < neck_z + 0.02 and abs(p.x) < 0.3 and not on_arm(p)]
    armpts = [[p for p in cloud if p.z < sh_z + 0.08 and on_arm(p) and (p.x > 0) == (sh.x > 0)] for (sh, el, wr) in arms]
    N = 40
    out = []
    for part, hem_z, ease, lap_w, db in ((80, knee_z + 0.07, 0.03, 0.075, False), (82, hip_z - 0.2, 0.026, 0.09, True)):
        top_z = neck_z - 0.045
        nl = max(8, int((top_z - hem_z) / 0.04))
        zs = [hem_z + (top_z - hem_z) * i / nl for i in range(nl + 1)]
        # each level's centre and support radius per angle (theta 0 = the front, +y)
        R, C = [], []
        for z in zs:
            sl = [p for p in trunk if abs(p.z - z) < 0.025]
            if len(sl) < 8:
                sl = [p for p in trunk if abs(p.z - z) < 0.06]
            cy = (min(p.y for p in sl) + max(p.y for p in sl)) / 2 if sl else 0.0
            C.append(cy)
            rr = []
            for k in range(N):
                th = 2 * math.pi * k / N
                d = Vector((math.sin(th), math.cos(th), 0))
                rr.append(max(((p.x) * d.x + (p.y - cy) * d.y for p in sl), default=0.1))
            R.append(rr)
        # from the hips' widest ring down the coat falls straight (a whisper of A-line)
        iw = max((i for i, z in enumerate(zs) if hip_z - 0.12 < z < hip_z + 0.06), key=lambda i: sum(R[i]))
        for i in range(iw):
            f = 1.0 + 0.04 * (zs[iw] - zs[i]) / max(0.1, zs[iw] - hem_z)
            R[i] = [max(a, b * f) if zs[i] > hip_z - 0.25 else b * f for a, b in zip(R[i], R[iw])]
            C[i] = C[iw]
        # smooth: round each ring, then up and down the body (no anatomy under wool)
        for it in range(3):
            R = [[(r[(k - 1) % N] + 2 * r[k] + r[(k + 1) % N]) / 4 for k in range(N)] for r in R]
        for it in range(4):
            R = [R[0]] + [[(R[i - 1][k] + 2 * R[i][k] + R[i + 1][k]) / 4 for k in range(N)] for i in range(1, len(R) - 1)] + [R[-1]]
        # the shoulders' tops slope in to a ring round the base of the neck, where the collar sits
        nz = neck_z + 0.012
        npts = [p for p in cloud if abs(p.z - nz) < 0.02 and abs(p.x) < 0.12 and not on_arm(p)]
        ncy = (min(p.y for p in npts) + max(p.y for p in npts)) / 2 if npts else C[-1]
        Rn = []
        for k in range(N):
            th = 2 * math.pi * k / N
            d = Vector((math.sin(th), math.cos(th), 0))
            Rn.append(max(((p.x) * d.x + (p.y - ncy) * d.y for p in npts), default=0.06) + 0.012 - ease)
        for it in range(3):
            Rn = [(Rn[(k - 1) % N] + 2 * Rn[k] + Rn[(k + 1) % N]) / 4 for k in range(N)]
        zs.append(nz); R.append(Rn); C.append(ncy)
        top_z = nz
        top_b = sh_z - (0.3 if part == 80 else 0.27)            # the top button: the V of the lapels ends here
        bm = bmesh.new()
        uvl = bm.loops.layers.uv.new("UVMap")

        def ring_pt(i, th, extra=0.0):
            k = (th / (2 * math.pi)) * N
            k0 = int(math.floor(k)) % N; k1 = (k0 + 1) % N; f = k - math.floor(k)
            r = R[i][k0] * (1 - f) + R[i][k1] * f + ease + extra
            return Vector((math.sin(th) * r, C[i] + math.cos(th) * r, zs[i]))

        def gap(i):
            z = zs[i]
            g = 0.0
            if z < hem_z + 0.26:
                g = 0.07 * (1.0 - (z - hem_z) / 0.26)            # the front parts at the hem
            if z > top_b:
                g = max(g, 0.42 * ((z - top_b) / (top_z - top_b)) ** 0.8)   # the V at the chest
            return g
        rows = []
        for i in range(len(zs)):
            g = gap(i)
            row = []
            for k in range(N + 1):
                th = g + (2 * math.pi - 2 * g) * k / N
                # the right front laps over the left: its edge stands a few mm proud
                extra = 0.006 if k == N else (0.003 if k == N - 1 else 0.0)
                row.append((bm.verts.new(ring_pt(i, th, extra)), (0.999 * k / N, zs[i])))
            rows.append(row)
        for i in range(len(rows) - 1):
            for k in range(N):
                vs = [rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]]
                f = bm.faces.new([v for v, _ in vs])
                for l, (_, uv) in zip(f.loops, vs):
                    l[uvl].uv = uv
        # the turned hem: a band inside, so the hem has a thickness from below
        inner = []
        for k in range(N + 1):
            v0 = rows[0][k][0]
            c = Vector((0, C[0], v0.co.z))
            dv = (v0.co - c); dv.z = 0
            inner.append(bm.verts.new(v0.co - dv.normalized() * 0.008 + Vector((0, 0, 0.035))))
        for k in range(N):
            vs = [(rows[0][k + 1][0], (0.999 * (k + 1) / N, zs[0])), (rows[0][k][0], (0.999 * k / N, zs[0])), (inner[k], (0.999 * k / N, zs[0] - 0.01)), (inner[k + 1], (0.999 * (k + 1) / N, zs[0] - 0.01))]
            f = bm.faces.new([v for v, _ in vs])
            for l, (_, uv) in zip(f.loops, vs):
                l[uvl].uv = uv
        # lapels: from the top button up the V, folded back over the chest, notched below the collar
        it = len(zs) - 1
        for side in (0, 1):
            strip = []
            for i in range(len(zs)):
                if zs[i] < top_b - 0.01:
                    continue
                g = gap(i)
                q = (zs[i] - top_b) / (top_z - top_b)
                w = lap_w * min(1.0, q * 3.0) * (0.35 if 0.8 < q < 0.9 else 1.0) * (1.0 - 0.4 * max(0.0, q - 0.9) * 10)
                wt = w / max(0.12, sum(R[i]) / N)
                th0 = g if side == 0 else 2 * math.pi - g
                th1 = th0 + (wt if side == 0 else -wt)
                strip.append((bm.verts.new(ring_pt(i, th0, 0.004)), bm.verts.new(ring_pt(i, th1, 0.007)), zs[i]))
            for j in range(len(strip) - 1):
                a0, a1, z0 = strip[j]; b0, b1, z1 = strip[j + 1]
                vs = [(a0, (4.0, z0)), (a1, (4.9, z0)), (b1, (4.9, z1)), (b0, (4.0, z1))]
                if side == 1:
                    vs = vs[::-1]
                f = bm.faces.new([v for v, _ in vs])
                for l, (_, uv) in zip(f.loops, vs):
                    l[uvl].uv = uv
        # a turn-down collar: up round the neck from the top ring, then folded down over it
        cg = gap(it)
        prof = [(0.0, 1.0, 0.0), (0.035, 0.98, 0.0), (0.06, 1.04, 0.004), (0.045, 1.16, 0.01), (0.015, 1.24, 0.012)]
        crow = []
        for j, (dz, sc, ex) in enumerate(prof):
            row = []
            for k in range(N + 1):
                th = cg * 0.7 + (2 * math.pi - 1.4 * cg) * k / N
                pt = ring_pt(it, th, 0.0)
                c = Vector((0, C[it], zs[it]))
                d = pt - c
                # the collar stands at the back of the neck and lies down to the lapels in front
                # (its points sit on the chest, not up at the chin)
                back = 0.5 - 0.5 * math.cos(th)
                lie = 0.25 + 0.75 * back
                row.append(bm.verts.new(c + Vector((d.x * (1 + (sc - 1) * lie), d.y * (1 + (sc - 1) * lie), dz * lie - 0.02 * (1 - back))) + Vector((d.x, d.y, 0)).normalized() * ex))
            crow.append(row)
        for j in range(len(crow) - 1):
            for k in range(N):
                vs = [(crow[j][k], (3 + 0.99 * k / N, j)), (crow[j][k + 1], (3 + 0.99 * (k + 1) / N, j)), (crow[j + 1][k + 1], (3 + 0.99 * (k + 1) / N, j + 1)), (crow[j + 1][k], (3 + 0.99 * k / N, j + 1))]
                f = bm.faces.new([v for v, _ in vs])
                for l, (_, uv) in zip(f.loops, vs):
                    l[uvl].uv = uv
        # set-in sleeves: rings along shoulder -> elbow -> wrist, each the hull of the arm (and
        # the sleeve under it) round the axis there; a cuff at the wrist
        for ai, (sh, el, wr) in enumerate(arms):
            pts = armpts[ai]
            L1 = (el - sh).length; L2 = (wr - el).length
            ns = 14
            ring_list = []
            for j in range(ns + 1):
                sdist = -0.06 + (L1 + L2 + 0.09) * j / ns          # from inside the shoulder to over the wrist bone
                if sdist < L1:
                    c = sh + (el - sh).normalized() * sdist
                    a = (el - sh).normalized() if sdist < L1 - 0.06 else ((el - sh).normalized() + (wr - el).normalized()).normalized()
                else:
                    c = el + (wr - el).normalized() * (sdist - L1)
                    a = (wr - el).normalized() if sdist > L1 + 0.06 else ((el - sh).normalized() + (wr - el).normalized()).normalized()
                e1 = a.cross(Vector((0, 1, 0))).normalized()
                e2 = a.cross(e1).normalized()
                sl = [p for p in pts if abs((p - c).dot(a)) < 0.03 and ((p - c) - a * (p - c).dot(a)).length < 0.13]
                rr = []
                for k in range(16):
                    th = 2 * math.pi * k / 16
                    d = e1 * math.cos(th) + e2 * math.sin(th)
                    rr.append(max(((p - c).dot(d) for p in sl), default=0.05))
                ring_list.append((c, a, e1, e2, rr, max(0.0, sdist) / (L1 + L2 + 0.03)))
            # smooth the radii round and along (and never thinner than a wrist)
            rs = [r[4] for r in ring_list]
            for itn in range(3):
                rs = [[(r[(k - 1) % 16] + 2 * r[k] + r[(k + 1) % 16]) / 4 for k in range(16)] for r in rs]
            for itn in range(3):
                rs = [rs[0]] + [[(rs[j - 1][k] + 2 * rs[j][k] + rs[j + 1][k]) / 4 for k in range(16)] for j in range(1, len(rs) - 1)] + [rs[-1]]
            srows = []
            for j, (c, a, e1, e2, _, t) in enumerate(ring_list):
                cuff = 0.006 if t > 0.9 else 0.0
                row = []
                for k in range(17):
                    th = 2 * math.pi * (k % 16) / 16
                    d = e1 * math.cos(th) + e2 * math.sin(th)
                    row.append(bm.verts.new(c + d * (max(0.045, rs[j][k % 16]) + 0.022 + cuff)))
                srows.append((row, t))
            # the cuff's edge turned in
            c, a, e1, e2, _, t = ring_list[-1]
            row = []
            for k in range(17):
                th = 2 * math.pi * (k % 16) / 16
                d = e1 * math.cos(th) + e2 * math.sin(th)
                row.append(bm.verts.new(c - a * 0.02 + d * (max(0.045, rs[-1][k % 16]) + 0.012)))
            srows.append((row, 1.0))
            for j in range(len(srows) - 1):
                (r0, t0), (r1, t1) = srows[j], srows[j + 1]
                for k in range(16):
                    u0 = 2 + 0.99 * max(0.0, t0); u1 = 2 + 0.99 * max(0.0, t1)
                    vs = [(r0[k], (u0, k / 16)), (r0[k + 1], (u0, (k + 1) / 16)), (r1[k + 1], (u1, (k + 1) / 16)), (r1[k], (u1, k / 16))]
                    if ai == 1:
                        vs = vs[::-1]
                    f = bm.faces.new([v for v, _ in vs])
                    for l, (_, uv) in zip(f.loops, vs):
                        l[uvl].uv = uv
        bm.normal_update()
        # faces wound inward (the lofts' order) are turned out: the coat is seen from outside
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new("coat%d" % part)
        bm.to_mesh(me)
        bm.free()
        for pl in me.polygons:
            pl.use_smooth = True
        g = bpy.data.objects.new("coat%d" % part, me)
        scene.collection.objects.link(g)
        g["part"] = part; g["region"] = COAT; g["layer"] = -1
        out.append(g)
    return out


def coat_weights(body, g, hip, knee, thighs):
    """A tailored coat's weights by its parts (its UV u says which): the trunk from the body's
    trunk (never an arm), from the hips down the pelvis and more and more of the nearer thigh
    (the front parts as the legs move); sleeves from the arm on their side; collar and lapels
    from the chest and neck. thighs: the thigh bones' heads (R, L)."""
    from mathutils.kdtree import KDTree
    names = {x.index: x.name for x in body.vertex_groups}
    sw = [[(names[x.group], x.weight) for x in v.groups] for v in body.data.vertices]
    arm = ("hand", "forearm", "upper_arm", "shoulder")

    def tree(ok):
        ids = [v.index for v in body.data.vertices if sw[v.index] and ok(v.index)]
        kd = KDTree(max(1, len(ids)))
        for i in ids:
            kd.insert(body.data.vertices[i].co, i)
        kd.balance()
        return kd
    dom = [max(x, key=lambda y: y[1])[0] if x else "" for x in sw]
    kd_trunk = tree(lambda i: not dom[i].startswith(arm) and not dom[i].startswith(("thigh", "shin", "foot")))
    kd_arm = {sx: tree(lambda i, sx=sx: dom[i].startswith(arm) and dom[i].endswith(sx) and not dom[i].startswith("shoulder"))
              for sx in (".R", ".L")}
    side_of = {".R": thighs[0].x > 0}
    zone = [0] * len(g.data.vertices)
    uvz = [0.0] * len(g.data.vertices)
    uvd = g.data.uv_layers[0].data
    for pl in g.data.polygons:
        for li in pl.loop_indices:
            zone[g.data.loops[li].vertex_index] = int(uvd[li].uv[0])
            uvz[g.data.loops[li].vertex_index] = uvd[li].uv[0]
    g.vertex_groups.clear()
    groups = {n: g.vertex_groups.new(name=n) for n in set(names.values())}
    for v in g.data.vertices:
        z = zone[v.index]
        if z == 2:
            sx = ".R" if (v.co.x > 0) == side_of[".R"] else ".L"
            _, i, _ = kd_arm[sx].find(v.co)
            ws = sw[i]
            # the sleeve's head is sewn into the coat: it moves with the trunk as well
            tt = uvz[v.index] - 2.0
            if tt < 0.14:
                k = 1.0 - tt / 0.14
                _, j, _ = kd_trunk.find(v.co)
                acc = {}
                for n, w in ws:
                    acc[n] = acc.get(n, 0.0) + w * (1.0 - 0.6 * k)
                for n, w in sw[j]:
                    acc[n] = acc.get(n, 0.0) + w * 0.6 * k
                ws = list(acc.items())
        elif z == 0 and v.co.z < hip.z:
            t = max(0.0, min(1.0, (hip.z - v.co.z) / max(0.05, hip.z - knee.z)))
            near_r = (v.co - thighs[0]).length < (v.co - thighs[1]).length
            ws = [("pelvis", 1.0 - 0.5 * t), ("thigh.R", (0.32 if near_r else 0.18) * t), ("thigh.L", (0.18 if near_r else 0.32) * t)]
        else:
            _, i, _ = kd_trunk.find(v.co)
            ws = sw[i]
        for n, w in ws:
            if n in groups and w > 0:
                groups[n].add([v.index], w, "REPLACE")


def coat_items(fem, ob, J, under=()):
    """Winter coats grown from the body's own surface (the A-pose body, before the arms come
    down, so they are posed with it): a shell over the torso and arms, stood off the body and
    smoothed of its anatomy; the overcoat also hangs a skirt from the hips to below the knee.
    Part 80 the overcoat, 81 the short padded jacket; worn by about half the people in winter."""
    out = []
    hip_z = (J["r-upper-leg"].z + J["l-upper-leg"].z) / 2
    neck_z = J["neck"].z
    knee_z = (J["r-knee"].z + J["l-knee"].z) / 2
    arms = [(J["%s-shoulder" % m], J["%s-elbow" % m], J["%s-hand" % m]) for m in ("r", "l")]

    def seg_d(p, a, b):
        ab = b - a
        t = max(0.0, min(1.0, (p - a).dot(ab) / max(1e-9, ab.dot(ab))))
        return (p - (a + ab * t)).length, t

    me0 = ob.data
    ukd = None
    if under:
        from mathutils.kdtree import KDTree
        pts = [v.co.copy() for g in under for v in g.data.vertices]
        ukd = KDTree(len(pts))
        for i, c in enumerate(pts):
            ukd.insert(c, i)
        ukd.balance()
    out += tailored_coats(ob, J, under)
    for part, region, low, thick in ((81, PADDED, hip_z - 0.06, 0.032),):
        bm = bmesh.new()
        bm.from_mesh(me0)
        bm.normal_update()
        keep = set()
        for v in bm.verts:
            p = v.co
            on_arm = False
            for (sh, el, wr) in arms:
                d1, _ = seg_d(p, sh, el)
                d2, t2 = seg_d(p, el, wr)
                if d1 < 0.085 or (d2 < 0.07 and t2 < 0.93):
                    on_arm = True
            # the hand: past the wrist along the forearm (the sleeve ends just short of it)
            past = any((p - el).dot(wr - el) / max(1e-9, (wr - el).length_squared) > 0.93 and (p - wr).length < 0.25
                       for (sh, el, wr) in arms)
            if ((low < p.z < neck_z - 0.01) or on_arm) and not past:
                keep.add(v)
        dead = [v for v in bm.verts if v not in keep]
        bmesh.ops.delete(bm, geom=dead, context="VERTS")
        # loose bits (a cuff cut off at the wrist) go
        seen = set()
        for v in list(bm.verts):
            if v in seen or not v.is_valid:
                continue
            isl, stack = [], [v]
            while stack:
                x = stack.pop()
                if x in seen:
                    continue
                seen.add(x); isl.append(x)
                for e in x.link_edges:
                    stack.append(e.other_vert(x))
            if len(isl) < 150:
                bmesh.ops.delete(bm, geom=isl, context="VERTS")
        # smooth the anatomy off the torso only: smoothing would shrink the sleeves to sticks
        torso = [v for v in bm.verts if v.is_valid and abs(v.co.x) < 0.17]
        for it in range(10):
            bmesh.ops.smooth_vert(bm, verts=torso, factor=0.7, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        bm.normal_update()
        for v in bm.verts:
            # sleeves sit closer than the body: a padded sleeve stood off as far as the torso
            # reads as a life vest's; but always clear of what is worn under it (a work
            # jacket's pockets would show through)
            on_sl = any(seg_d(v.co, sh, wr)[0] < 0.09 and abs(v.co.x) > 0.17 for (sh, el, wr) in arms)
            off = thick * (0.75 if on_sl else 1.0)
            for (gco, _, _) in (ukd.find_range(v.co, 0.06) if ukd else ()):
                off = max(off, min(0.06, (gco - v.co).dot(v.normal) + 0.008))
            v.co += v.normal * off
        me = bpy.data.meshes.new("coat%d" % part)
        bm.to_mesh(me)
        bm.free()
        for pl in me.polygons:
            pl.use_smooth = True
        g = bpy.data.objects.new("coat%d" % part, me)
        scene.collection.objects.link(g)
        g["part"] = part; g["region"] = region; g["layer"] = -1
        out.append(g)
    return out


def mh_bones(J):
    """(name, parent, head, tail) for this module's skeleton, from MakeHuman's joints."""
    sp = sorted((J[n] for n in ("spine-1", "spine-2", "spine-3", "spine-4")), key=lambda v: v.z)
    head_top = J["head-2"] if J["head-2"].z > J["head"].z + 0.05 else J["head"] + Vector((0, 0, 0.2))
    B = [("pelvis", None, J["pelvis"], sp[1]), ("spine", "pelvis", sp[1], sp[3]),
         ("chest", "spine", sp[3], J["neck"]), ("neck", "chest", J["neck"], J["head"]),
         ("head", "neck", J["head"], head_top)]
    for n, m in (("R", "r"), ("L", "l")):
        hand_end = max((J["%s-hand-2" % m], J["%s-hand-3" % m]), key=lambda v: (v - J["%s-hand" % m]).length)
        toe = J["%s-foot-2" % m] if J["%s-foot-2" % m].y > J["%s-foot-1" % m].y else J["%s-foot-1" % m]
        B += [("shoulder." + n, "chest", J["%s-clavicle" % m], J["%s-shoulder" % m]),
              ("upper_arm." + n, "shoulder." + n, J["%s-shoulder" % m], J["%s-elbow" % m]),
              ("forearm." + n, "upper_arm." + n, J["%s-elbow" % m], J["%s-hand" % m]),
              ("hand." + n, "forearm." + n, J["%s-hand" % m], hand_end),
              ("thigh." + n, "pelvis", J["%s-upper-leg" % m], J["%s-knee" % m]),
              ("shin." + n, "thigh." + n, J["%s-knee" % m], J["%s-ankle" % m]),
              ("foot." + n, "shin." + n, J["%s-ankle" % m], toe)]
    return B


def rig_from(B, name="rig"):
    arm = bpy.data.armatures.new(name)
    ob = bpy.data.objects.new(name, arm)
    scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.mode_set(mode="EDIT")
    for (bn, parent, h, t) in B:
        eb = arm.edit_bones.new(bn)
        eb.head = Vector(h); eb.tail = Vector(t)
        eb.align_roll(Vector((0, 1, 0)) if abs(eb.vector.normalized().z) > 0.5 else Vector((0, 0, 1)))
        if parent:
            eb.parent = arm.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return ob


def weigh(ob, rig):
    for o in scene.objects:
        o.select_set(o in (ob, rig))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")


def mh_body(fem, items=()):
    """The MakeHuman body as an object with its arms down, and the skeleton fitted to it;
    items = [(kind, name, part, region)]: clothes, hair and shoes fitted to it, posed with it."""
    d = _mh_load()
    P, J = mh_shape(fem)
    relax_hands(P, J, d["groups"]["body"])
    worn = [fit_item(*it) for it in items]
    # trainers come with a sock tube up the shin, hidden under MakeHuman's own skin but just
    # under ours: it would show through the leg in dots (and through winter tights). Low ones.
    ank = max(J["r-ankle"].z, J["l-ankle"].z)
    for g in worn:
        if g["part"] >= 60 and g["part"] < 80:
            bm = bmesh.new()
            bm.from_mesh(g.data)
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > ank + 0.1], context="VERTS")
            bm.to_mesh(g.data)
            bm.free()
    # the body under what everyone in this bucket wears (the outfit; the feet, if every
    # pair of shoes covers them) is deleted, as MakeHuman does
    gone = set()
    shoes = [g for g in worn if g["part"] >= 60]
    for g in worn:
        if g["part"] == 0:
            gone |= _mh["dele"][g.name.split(".")[0]]
    if shoes:
        # only the foot: a low trainer does not cover the shin a boot would
        ank = max(J["r-ankle"].z, J["l-ankle"].z) + 0.02
        common = set.intersection(*[_mh["dele"][g.name.split(".")[0]] for g in shoes])
        gone |= {v for v in common if P[v].z < ank}
    if any(g["part"] == 0 and g.name.split(".")[0] in SKIRTS for g in worn):
        # under a skirt the thighs go too: the skirt swings with both legs, a thigh in a
        # stride would push through it; the leg comes out from under the hem at the knee
        hip_z = (J["r-upper-leg"].z + J["l-upper-leg"].z) / 2
        knee_z = (J["r-knee"].z + J["l-knee"].z) / 2
        gone |= {v for v in d["groups"]["body"] if knee_z + 0.2 < P[v].z < hip_z}
    # (kept until the clothes have their weights: build() deletes it after weighting)
    body = sorted(d["groups"]["body"])
    idx = {v: i for i, v in enumerate(body)}
    me = bpy.data.meshes.new("body")
    me.from_pydata([P[v] for v in body], [], [[idx[i] for i in f] for f in d["faces"]["body"]])
    # MakeHuman's own UVs: the skin textures map onto them
    uvl = me.uv_layers.new(name="UVMap")
    li = 0
    for fu in d["fuv"]["body"]:
        for t in fu:
            uvl.data[li].uv = d["VT"][t] if t >= 0 else (0.0, 0.0)
            li += 1
    ga = me.attributes.new("gone", "FLOAT", "POINT")
    for i, v in enumerate(body):
        ga.data[i].value = 1.0 if v in gone else 0.0
    # the hands' own skin (in the A pose, far from the thighs): legs_off_hands leaves it alone
    hva = me.attributes.new("handv", "FLOAT", "POINT")
    for i, v in enumerate(body):
        hva.data[i].value = 1.0 if min((P[v] - J["r-hand"]).length, (P[v] - J["l-hand"]).length) < 0.24 else 0.0
    ob = bpy.data.objects.new("body", me)
    scene.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    worn += coat_items(fem, ob, J, [g for g in worn if g["part"] == 0])
    rig = rig_from(mh_bones(J), "rig_a")
    weigh(ob, rig)
    fill_weights(ob)
    for g in worn:
        # clothes and coats take the body's own weights (a coat is the body's surface stood off)
        if g.get("part", 0) in (80, 82):
            coat_weights(ob, g, (J["r-upper-leg"] + J["l-upper-leg"]) / 2, (J["r-knee"] + J["l-knee"]) / 2, (J["r-upper-leg"], J["l-upper-leg"]))
            m = g.modifiers.new("arm", "ARMATURE")
            m.object = rig
            continue
        copy_weights(ob, g)
        if g.name.split(".")[0] in SKIRTS:
            skirt_weights(g, (J["r-upper-leg"] + J["l-upper-leg"]) / 2, (J["r-knee"] + J["l-knee"]) / 2)
        # what of it belongs to an arm, decided here with the arms out (a sleeve's cuff hangs by
        # the hips once they are down, where build() must not give it to the legs)
        gn = {x.index: x.name for x in g.vertex_groups}
        aw = g.data.attributes.new("armw", "FLOAT", "POINT")
        for v in g.data.vertices:
            tot = sum(x.weight for x in v.groups) or 1.0
            aw.data[v.index].value = sum(x.weight for x in v.groups if gn[x.group].startswith(("hand", "forearm", "upper_arm"))) / tot
        m = g.modifiers.new("arm", "ARMATURE")
        m.object = rig
    # bring the arms down from the A pose: each upper arm to hang 8 degrees off the body,
    # the forearm and hand in line with it
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")
    for n, sx in (("R", 1), ("L", -1)):
        for bn, want in (("upper_arm." + n, Vector((sx * 0.14, 0.0, -1.0))), ("forearm." + n, Vector((sx * 0.1, 0.06, -1.0))), ("hand." + n, Vector((sx * 0.06, 0.05, -1.0)))):
            bpy.context.view_layer.update()
            pb = rig.pose.bones[bn]
            cur = (pb.tail - pb.head).normalized()
            q = cur.rotation_difference(want.normalized())
            M = pb.matrix.copy()
            R = q.to_matrix().to_4x4()
            T = Matrix.Translation(pb.head)
            pb.matrix = T @ R @ Matrix.Translation(-pb.head) @ M
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.context.view_layer.update()
    heads = {pb.name: (rig.matrix_world @ pb.head, rig.matrix_world @ pb.tail) for pb in rig.pose.bones}
    bpy.context.view_layer.objects.active = ob
    for o in scene.objects:
        o.select_set(o == ob)
    bpy.ops.object.modifier_apply(modifier=ob.modifiers[0].name)
    for g in worn:
        bpy.context.view_layer.objects.active = g
        for o in scene.objects:
            o.select_set(o == g)
        bpy.ops.object.modifier_apply(modifier="arm")
        g.vertex_groups.clear()
    ob.vertex_groups.clear()
    ob.parent = None
    bpy.data.objects.remove(rig, do_unlink=True)
    B = [(bn, par, heads[bn][0], heads[bn][1]) for (bn, par, _, _) in mh_bones(J)]
    # clothes over the body: smooth the clothed skin (neck to ankles, not the hands) so the
    # anatomy's fine relief goes, as under cloth, and let the cloth stand a few mm off it
    bone = {b[0]: (b[2], b[3]) for b in B}
    neck_z = bone["neck"][0].z - 0.015
    ank_z = max(bone["shin.R"][1].z, bone["shin.L"][1].z) + 0.04
    hands = [bone["hand.R"][0], bone["hand.L"][0]]
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    cloth = [v for v in bm.verts if ank_z < v.co.z < neck_z and all((v.co - h).length > 0.11 for h in hands)]
    for it in range(8):
        bmesh.ops.smooth_vert(bm, verts=cloth, factor=0.6, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bm.normal_update()
    if not any(g["part"] == 0 for g in worn):
        for v in cloth:
            v.co += v.normal * 0.006
    bm.to_mesh(ob.data)
    bm.free()
    # the eyes ride the head; their centres, and the head's extent, place hair and brows
    eyes = [sum((P[i] for i in d["groups"][g]), Vector()) / len(d["groups"][g]) for g in ("helper-r-eye", "helper-l-eye")]
    er = max((P[i] - eyes[0]).length for i in d["groups"]["helper-r-eye"])
    return ob, B, J, eyes, er, worn


def mh_parts(fem, P, ob, B, eyes, er, worn=()):
    """Eyes, brows, hair, skirt and accessories placed on the MakeHuman body."""
    bone = {b[0]: (b[2], b[3]) for b in B}
    hz = bone["head"][0].z
    hv = [v.co for v in ob.data.vertices if v.co.z > hz - 0.02]
    lo = Vector((min(v.x for v in hv), min(v.y for v in hv), min(v.z for v in hv)))
    hi = Vector((max(v.x for v in hv), max(v.y for v in hv), max(v.z for v in hv)))
    c = (lo + hi) / 2
    r = (hi - lo) / 2
    for e in eyes:
        # an eyeball: white round the back, a dark iris and pupil facing forward
        res = bmesh.ops.create_uvsphere(P.bm, u_segments=10, v_segments=7, radius=er * 0.98)
        for v in res["verts"]:
            v.co = v.co + e
        P._tag(res["verts"], SCLERA, "head", 0)
        for f in {f for v in res["verts"] for f in v.link_faces}:
            if (f.calc_center_median() - e).normalized().y > 0.82:
                for l in f.loops:
                    l[P.uv2].uv = (EYE, 0)
        P.ellipsoid(e + Vector((0, er * 0.5, er * 1.55)), (er * 1.25, er * 0.35, er * 0.28), BROW, "head", seg=6)
    hip = (bone["thigh.R"][0] + bone["thigh.L"][0]) / 2
    # a shoulder bag on the left hip and its strap (3); a backpack (8)
    chest = bone["chest"][0]
    back = min((v.co.y for v in ob.data.vertices if abs(v.co.z - chest.z) < 0.08), default=chest.y - 0.16) - 0.03
    P.box(Vector((bone["thigh.L"][0].x - 0.17, hip.y, hip.z + 0.02)), (0.07, 0.26, 0.22), BAG, "pelvis", part=3)
    # (the chest bone starts high, near the shoulders: the pack's top sits 6 cm under them)
    sh_z = bone["upper_arm.R"][0].z
    pz = sh_z - 0.06 - 0.19
    # (on the clothes' back, the body under them is gone; a coat stands ~3 cm further off)
    cl = [v.co for g in worn if g.get("part", -1) == 0 for v in g.data.vertices]
    back = min((c.y for c in cl if abs(c.z - pz) < 0.08 and abs(c.x) < 0.12), default=bone["chest"][0].y - 0.1) - 0.035
    pc = Vector((0, back - 0.055, pz))
    P.pack_c = pc
    P.rbox(pc, (0.13, 0.055, 0.17), PACK, "spine", part=8)
    # its straps: from the pack's top over each shoulder to the chest
    fz = sh_z - 0.12
    front = max((c.y for c in cl if abs(c.z - fz) < 0.04 and 0.05 < abs(c.x) < 0.12), default=bone["chest"][0].y + 0.12) + 0.008
    top = max((c.z for c in cl if abs(c.x - 0.09) < 0.03 and abs(c.y - bone["chest"][0].y) < 0.06), default=sh_z + 0.03) - 0.004
    for sx in (1, -1):
        a = Vector((sx * 0.08, back - 0.01, pz + 0.15))
        m = Vector((sx * 0.09, bone["chest"][0].y, top))
        e = Vector((sx * 0.095, front, fz))
        P.bar(a, m, 0.022, PACK, "spine", part=8)
        P.bar(m, e, 0.022, PACK, "spine", part=8)
    # a scarf (83), worn with a coat: wrapped round the neck, one end hanging down the front
    nk = bone["neck"][0]
    nr = max(0.05, max((abs(v.co.x) for v in ob.data.vertices if abs(v.co.z - nk.z - 0.03) < 0.02), default=0.06))
    for j in range(12):
        a0 = 2 * math.pi * j / 12; a1 = 2 * math.pi * (j + 1) / 12
        p0 = nk + Vector((math.sin(a0) * (nr + 0.045), math.cos(a0) * (nr + 0.05), 0.015 - 0.025 * math.cos(a0)))
        p1 = nk + Vector((math.sin(a1) * (nr + 0.045), math.cos(a1) * (nr + 0.05), 0.015 - 0.025 * math.cos(a1)))
        P.bar(p0, p1, 0.06, SCARF, "neck", part=83)
    cz = nk.z - 0.2
    cf = max((c.y for c in cl if abs(c.z - cz) < 0.04 and abs(c.x) < 0.1), default=nk.y + 0.1) + 0.045
    P.box(Vector((0.035, cf - 0.012, nk.z - 0.16)), (0.065, 0.014, 0.28), SCARF, "chest", part=83)
    # the phone and umbrella in the right hand (4, 5)
    hand = bone["hand.R"][0] + (bone["hand.R"][1] - bone["hand.R"][0]) * 0.5
    P.box(hand + Vector((-0.035, 0.03, 0.0)), (0.012, 0.075, 0.15), PHONE, "hand.R", part=4)
    P.bar(hand + Vector((-0.025, 0, -0.03)), hand + Vector((-0.025, 0, 1.0)), 0.018, METAL, "hand.R", part=5)
    P.cone(hand + Vector((-0.025, 0, 0.95)), 0.52, 0.26, CANOPY, "hand.R", part=5)


# ------------------------------------------------------------------ build, rig, regions
def region_of_body(bone, z, fem, k):
    """Whose colour a body vertex wears: by its bone for the limbs, by clean height lines
    (the waistband, the collar, the shoe's top) for the trunk, so the edges run level."""
    if bone.startswith("hand"):
        return SKIN
    if bone.startswith("forearm"):
        return SLEEVE
    if bone.startswith(("upper_arm", "shoulder")):
        return TOP
    if bone.startswith("foot") or z < 0.11 * k:
        return SHOE
    if bone in ("neck", "head") or z > 1.465 * k:
        return SKIN
    if z < 0.985 * k:
        return BOTTOM
    return TOP


HAIR_M = ["short02", "short01", "short03", "afro01"]
HAIR_F = ["bob02", "long01", "ponytail01", "afro01"]
SHOES_M = ["shoes01", "shoes03", "shoes04"]
SHOES_F = ["shoes02", "shoes05", "shoes06"]
# every outfit in MakeHuman's CC0 system pack (tools/fetch-people.sh)
OUTFITS_M = ["male_elegantsuit01", "male_worksuit01", "male_casualsuit01", "male_casualsuit02", "male_casualsuit03", "male_casualsuit04", "male_casualsuit05", "male_casualsuit06"]
OUTFITS_F = ["female_elegantsuit01", "female_casualsuit01", "female_casualsuit02", "female_sportsuit01"]
GARMENT, HAIRTEX = 20, 21


def build(fem, level, outfit=None):
    """One build at one level of detail: [verts], [tris] with everything the shader needs."""
    for o in list(scene.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    k = 0.95 if fem else 1.0
    use_mh = os.path.exists(os.path.join(MH, "base.obj"))
    worn = []
    if use_mh:
        items = []
        if outfit:
            items.append(("clothes", outfit, 0, GARMENT))
        for i, h in enumerate(HAIR_F if fem else HAIR_M):
            items.append(("hair", h, 40 + i, HAIRTEX))
        for i, sh in enumerate(SHOES_F if fem else SHOES_M):
            items.append(("clothes", sh, 60 + i, GARMENT))
        ob, B, J, eyes, er, worn = mh_body(fem, items)
        rig = rig_from(B)
        # fewer triangles further away: decimated (the body more than its clothes; hair cards
        # keep their shape)
        # about 15k / 6k / 2k triangles drawn for a person near / mid / far
        for o in [ob] + worn:
            kind = "body" if o is ob else ("hair" if o.get("region") == HAIRTEX else ("tcoat" if o.get("part", 0) in (80, 82) else ("coat" if o.get("part", 0) >= 80 else "cloth")))
            ratio = {"body": (0.3, 0.1, 0.03), "hair": (0.6, 0.25, 0.1), "coat": (0.5, 0.2, 0.06), "tcoat": (1.0, 0.4, 0.12), "cloth": (0.45, 0.16, 0.05)}[kind][2 - level]
            if ratio < 1.0:
                dm = o.modifiers.new("dec", "DECIMATE")
                dm.ratio = ratio
                bpy.context.view_layer.objects.active = o
                for x in scene.objects:
                    x.select_set(x == o)
                bpy.ops.object.modifier_apply(modifier="dec")
        weigh(ob, rig)
        fill_weights(ob)
        legs_off_hands(ob, B)
        bb = {b[0]: b for b in B}
        for g in worn:
            if g.get("part", 0) in (80, 82):
                coat_weights(ob, g, (bb["thigh.R"][2] + bb["thigh.L"][2]) / 2, (bb["thigh.R"][3] + bb["thigh.L"][3]) / 2, (bb["thigh.R"][2], bb["thigh.L"][2]))
                continue
            copy_weights(ob, g, waist_z=(bb["thigh.R"][2].z + bb["thigh.L"][2].z) / 2 + 0.08)
            if g.name.split(".")[0] in SKIRTS:
                skirt_weights(g, (bb["thigh.R"][2] + bb["thigh.L"][2]) / 2, (bb["thigh.R"][3] + bb["thigh.L"][3]) / 2, flare=False)
        # now the body under the clothes can go
        ga = ob.data.attributes.get("gone")
        if ga is not None:
            bm = bmesh.new()
            bm.from_mesh(ob.data)
            lay = bm.verts.layers.float.get("gone")
            dead = [v for v in bm.verts if lay is not None and v[lay] > 0.5]
            bmesh.ops.delete(bm, geom=dead, context="VERTS")
            bm.to_mesh(ob.data)
            bm.free()
    else:
        rig = make_armature(fem)
        ob = body(fem)
        bpy.context.view_layer.objects.active = ob
        for o in scene.objects:
            o.select_set(o == ob)
        bpy.ops.object.modifier_apply(modifier="skin")
        if level > 0:
            sd = ob.modifiers.new("sub", "SUBSURF")
            sd.levels = level
            bpy.ops.object.modifier_apply(modifier="sub")
        for p in ob.data.polygons:
            p.use_smooth = True
        # weights from the bones (heat), then each vertex's four strongest
        weigh(ob, rig)
    me = ob.data
    gname = {g.index: g.name for g in ob.vertex_groups}
    verts, tris = [], []
    mw = ob.matrix_world
    me.calc_loop_triangles()
    # the skirt (7): a flared cone over the hips to the knee on the body's own mesh
    vinfo = []
    # (an outfit with its own trousers or skirt: what shows of the legs is skin; a work jacket
    # alone keeps the drawn trousers)
    hipz = min(b[2].z for b in B if b[0].startswith("thigh")) if use_mh else 0.9
    shorts = use_mh and any(g.get("part", -1) == 0 and g.name.split(".")[0] in SHORTS for g in worn)
    dressed = use_mh and any(g.get("part", -1) == 0 and min(v.co.z for v in g.data.vertices) < hipz - 0.1 for g in worn)
    for v in me.vertices:
        ws = sorted(((g.weight, BONES.index(gname[g.group])) for g in v.groups if gname[g.group] in BONES), reverse=True)[:4]
        if not ws:
            ws = [(1.0, 0)]
        tot = sum(w for w, _ in ws)
        ws = [(w / tot, b) for w, b in ws] + [(0.0, 0)] * (4 - len(ws))
        co = mw @ v.co
        side = 1 if co.x > 0.02 else (-1 if co.x < -0.02 else 0)
        reg = region_of_body(BONES[ws[0][1]], co.z, fem, k)
        if dressed:
            # what is left of the body under fitted clothes is bare skin (legs under a skirt)
            reg = SKIN
        vinfo.append((co, (mw.to_3x3() @ v.normal).normalized(), ws, reg, side))
    base = 0
    buv = me.uv_layers[0].data if me.uv_layers else None
    for t in me.loop_triangles:
        tri = []
        for vi, li in zip(t.vertices, t.loops):
            co, n, ws, reg, side = vinfo[vi]
            tri.append(len(verts))
            if buv is not None:
                u = buv[li].uv
                # the skin: one of the build's skin layers. w: +2 the build wears shorts, +4 a leg
                # (thigh, shin, foot), so the shader can cover legs, and only legs, in winter
                leg = BONES[ws[0][1]].startswith(("thigh", "shin", "foot"))
                c2 = (u[0], u[1], -2.0, (2.0 if shorts else 0.0) + (4.0 if leg else 0.0))
            else:
                c2 = (0.0, 0.0, -1.0, 0.0)
            verts.append((co, n, (side, 0), (reg, 0), ws, c2))
        tris.append(tri)
    # clothes, hair, shoes: their own texture coordinates and layer
    clothw = []          # (position, weights) of the clothes: a backpack moves with the back under it
    for g in worn:
        gm = g.data
        gm.calc_loop_triangles()
        gn = {x.index: x.name for x in g.vertex_groups}
        uvd = gm.uv_layers[0].data if gm.uv_layers else None
        gw = []
        for v in gm.vertices:
            ws = sorted(((x.weight, BONES.index(gn[x.group])) for x in v.groups if gn[x.group] in BONES), reverse=True)[:4]
            if not ws:
                ws = [(1.0, 0)]
            tot = sum(w for w, _ in ws)
            gw.append([(w / tot, b) for w, b in ws] + [(0.0, 0)] * (4 - len(ws)))
        for t in gm.loop_triangles:
            tri = []
            for vi, li in zip(t.vertices, t.loops):
                v = gm.vertices[vi]
                uv = uvd[li].uv if uvd else (0.0, 0.0)
                tri.append(len(verts))
                verts.append((v.co.copy(), v.normal.copy(), (0, g["part"]), (g["region"], 0), gw[vi], (uv[0], uv[1], float(g["layer"]), (2.0 if g.name.split(".")[0] in SHORTS else 1.0) if g["layer"] >= 0 else 0.0)))
            tris.append(tri)
        if g.get("part", -1) == 0:
            clothw += [(v.co.copy(), gw[i]) for i, v in enumerate(gm.vertices)]
    # rigid parts
    P = Parts()
    if use_mh:
        mh_parts(fem, P, ob, B, eyes, er, worn)
    else:
        head_parts(fem, P)
        hands_feet(fem, P)
        accessories(fem, P)
        skirt = bmesh.ops.create_cone(P.bm, cap_ends=False, segments=16, radius1=0.25 * k, radius2=0.15 * k, depth=0.36 * k)
        for v in skirt["verts"]:
            v.co = v.co + Vector((0, 0, 0.8)) * k
        P._tag(skirt["verts"], BOTTOM, "pelvis", 7)
    bm = P.bm
    bm.normal_update()
    bmesh.ops.triangulate(bm, faces=bm.faces)
    ckd = None
    if clothw:
        from mathutils.kdtree import KDTree
        ckd = KDTree(len(clothw))
        for i, (c, _) in enumerate(clothw):
            ckd.insert(c, i)
        ckd.balance()
    def pw(v, part):
        # rigid on its bone; the backpack takes the weights of the clothes nearest its middle
        if part == 8 and ckd is not None:
            return clothw[ckd.find(pack_c)[1]][1]
        return [(1.0, v[P.bone]), (0.0, 0), (0.0, 0), (0.0, 0)]
    pack_c = getattr(P, "pack_c", Vector((0, -0.1, 1.15))) + Vector((0, 0.06, 0))
    for f in bm.faces:
        tri = []
        for l in f.loops:
            v = l.vert
            n = v.normal if f.smooth else f.normal
            tri.append(len(verts))
            verts.append((v.co.copy(), f.normal.copy() if l[P.uv].uv[1] in (3, 4) else v.normal.copy(),
                          tuple(l[P.uv].uv), tuple(l[P.uv2].uv), pw(v, l[P.uv].uv[1]), (0.0, 0.0, -1.0, 0.0)))
        tris.append(tri)
    bm.free()
    return rig, verts, tris


# ------------------------------------------------------------------ the clips
def pose(rig, clip, t, fem):
    """Pose the rig for clip at phase t (0..1 over the clip). Angles in radians about each
    bone's local X (fore and aft), Y or Z as noted; + is forward for a leg or an arm."""
    pb = rig.pose.bones
    for b in pb:
        b.rotation_mode = "XYZ"
        b.rotation_euler = (0, 0, 0)
        b.location = (0, 0, 0)
    w = 2 * math.pi * t
    def rot(name, x=0.0, y=0.0, z=0.0):
        pb[name].rotation_euler = (x, y, z)
    walk = clip.startswith("walk")
    if walk:
        # a stride: thighs swing 0.42 rad, the knee bends on the passing leg, the foot rolls;
        # the arms swing against the legs; the pelvis bobs twice a stride and turns a little
        for s, n, ph in ((1, "R", 0.0), (-1, "L", math.pi)):
            a = w + ph
            rot("thigh." + n, x=0.42 * math.sin(a))
            rot("shin." + n, x=-max(0.0, 0.75 * math.sin(a - 1.2)) - 0.08)
            rot("foot." + n, x=0.25 * math.sin(a - 0.5))
            # arms hang a little away from the body and swing from the shoulder, the elbow
            # bending more on the forward swing
            # (the hand swings past the thigh, not out in front)
            rot("upper_arm." + n, x=-0.22 * math.sin(a), y=s * 0.1, z=s * 0.12)
            rot("forearm." + n, x=0.12 + 0.18 * max(0.0, -math.sin(a)))
            rot("hand." + n, x=0.15)
        pb["pelvis"].location = (0, 0.03 * abs(math.sin(w)) - 0.015, 0)
        rot("pelvis", y=0.06 * math.sin(w))
        # the trunk upright, a few degrees forward (it leaned back with the hips pushed on)
        rot("spine", x=0.03)
        rot("chest", y=-0.08 * math.sin(w), x=0.02)
        rot("head", y=0.03 * math.sin(w))
    else:
        # standing: weight on one hip, a slow sway and breath
        sway = math.sin(w)
        rot("pelvis", z=0.025 * sway, y=0.03)
        rot("chest", x=0.015 * math.sin(2 * w), z=-0.02 * sway)
        # weight on the right leg, straight; the left knee soft, its foot a little forward and in
        rot("thigh.R", x=0.0, z=0.035); rot("thigh.L", x=0.06, z=-0.03)
        rot("shin.L", x=-0.12)
        rot("foot.L", x=0.05)
        # arms hanging at the sides, elbows nearly straight, hands by the thighs, palms in
        rot("upper_arm.R", z=0.02, y=0.05); rot("upper_arm.L", z=-0.02, y=-0.05)
        rot("forearm.R", x=0.1); rot("forearm.L", x=0.08)
        rot("hand.R", x=0.05); rot("hand.L", x=0.05)
        rot("head", x=0.04 * math.sin(w + 1.0), z=0.08 * math.sin(w * 0.5 + 2.0))
        if clip == "talk":
            # gestures with the hands while talking, a nod
            g = math.sin(2 * w)
            rot("upper_arm.R", x=0.35 + 0.15 * g, z=0.08)
            rot("forearm.R", x=1.0 + 0.3 * math.sin(3 * w), z=0.3 * g)
            rot("upper_arm.L", x=0.15 + 0.1 * math.sin(2 * w + 1.5), z=-0.05)
            rot("forearm.L", x=0.6 + 0.2 * math.sin(3 * w + 1.0))
            rot("head", x=0.08 * math.sin(4 * w), z=0.12 * math.sin(w))
    if clip == "sit":
        # sitting on a bench: hips down onto a 0.46 m seat, thighs level, shins down, hands
        # resting on the thighs; a slow breath and a look round
        rot("pelvis", x=0.0)
        pb["pelvis"].location = (0, -0.42 * (0.95 if fem else 1.0), 0)
        for n, sx in (("R", 1), ("L", -1)):
            rot("thigh." + n, x=1.5, z=sx * 0.06)
            rot("shin." + n, x=-1.45 + 0.05 * sx * math.sin(w))
            rot("foot." + n, x=0.1)
            rot("upper_arm." + n, x=0.3, z=sx * 0.08)
            rot("forearm." + n, x=0.85)
            rot("hand." + n, x=0.2)
        rot("spine", x=-0.06)
        rot("chest", x=0.02 * math.sin(2 * w))
        rot("head", x=0.05, z=0.25 * math.sin(w))
    if clip in ("walk_phone", "idle_phone"):
        # reading a phone: upper arm forward, forearm up, head down
        rot("upper_arm.R", x=0.45, z=0.25)
        rot("forearm.R", x=1.45, z=-0.35)
        rot("hand.R", x=-0.25, y=0.5)
        rot("head", x=0.35)
        rot("neck", x=0.15)
    if clip == "walk_umbrella":
        # holding an umbrella overhead: the right arm forward and up, the hand under the canopy
        rot("upper_arm.R", x=0.6, z=0.15)
        rot("forearm.R", x=1.1, z=-0.2)


CLIPS = [("walk", 24), ("walk_phone", 24), ("walk_umbrella", 24), ("idle", 48), ("talk", 48), ("idle_phone", 48), ("sit", 48)]

# Blender (x, y, z) -> Godot (x, z, -y)
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
Ci = C.inverted()


def g3(v):
    return (v.x, v.z, -v.y)


def bake(rig, fem):
    rows = []
    for name, frames in CLIPS:
        for f in range(frames):
            pose(rig, name, f / frames, fem)
            bpy.context.view_layer.update()
            row = []
            for bn in BONES:
                pb = rig.pose.bones[bn]
                M = rig.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted() @ rig.matrix_world.inverted()
                Mg = C @ M @ Ci
                for r in range(3):
                    row += [Mg[r][0], Mg[r][1], Mg[r][2], Mg[r][3]]
            rows.append(row)
    return rows


out = open(OUT, "wb")
out.write(b"PPL2")
out.write(struct.pack("<II", len(BONES), len(CLIPS)))
for name, frames in CLIPS:
    nb = name.encode()
    out.write(struct.pack("<I", len(nb))); out.write(nb)
    out.write(struct.pack("<I", frames))
meshes = []
anim = None
use_mh = os.path.exists(os.path.join(SYS, ".done"))
for fem in (False, True):
    for outfit in ((OUTFITS_F if fem else OUTFITS_M) if use_mh else [None]):
        for level in (2, 1, 0):
            rig, verts, tris = build(fem, level, outfit)
            meshes.append((("fem" if fem else "masc") + "|" + str(outfit) + "|" + str(level), verts, tris))
            print("PEOPLE", meshes[-1][0], len(verts), "verts", len(tris), "tris")
    # the clips are posed on each build's own rig (the fem rig is 0.95 of the masc)
    rows = bake(rig, fem)
    meshes.append(("anim_" + ("fem" if fem else "masc"), rows, None))
SKINS = {"masc": ["young_african_male", "young_asian_male", "young_caucasian_male", "middleage_african_male", "middleage_asian_male", "middleage_caucasian_male"],
         "fem": ["young_african_female", "young_asian_female", "young_caucasian_female", "middleage_african_female", "middleage_asian_female", "middleage_caucasian_female"]}
for kind in ("masc", "fem"):
    for sk in SKINS[kind]:
        LAYERS.append("skin_" + kind + "_" + sk)
out.write(struct.pack("<I", len(LAYERS)))
for nm in LAYERS:
    nb = nm.encode()
    out.write(struct.pack("<I", len(nb))); out.write(nb)
out.write(struct.pack("<I", len(meshes)))
for name, a, b in meshes:
    nb = name.encode()
    out.write(struct.pack("<I", len(nb))); out.write(nb)
    if b is None:
        out.write(struct.pack("<II", len(a), len(a[0])))
        for row in a:
            out.write(struct.pack("<%df" % len(row), *row))
        continue
    # unique vertices (the triangles share corners with the same data)
    key = {}
    vl = []
    idx = []
    for tri in b:
        for vi in tri:
            co, n, uv, uv2, ws, c2 = a[vi]
            kk = (round(co.x, 5), round(co.y, 5), round(co.z, 5), round(n.x, 3), round(n.y, 3), round(n.z, 3), tuple(uv), tuple(uv2), tuple(round(x, 4) for x in c2))
            if kk not in key:
                key[kk] = len(vl)
                vl.append(a[vi])
            idx.append(key[kk])
    out.write(struct.pack("<II", len(vl), len(idx)))
    for co, n, uv, uv2, ws, c2 in vl:
        out.write(struct.pack("<3f", *g3(co)))
        out.write(struct.pack("<3f", *g3(n)))
        out.write(struct.pack("<2f", float(uv[0]), float(uv[1])))
        out.write(struct.pack("<2f", float(uv2[0]), float(uv2[1])))
        out.write(struct.pack("<4f", *[float(b) for _, b in ws]))
        out.write(struct.pack("<4f", *[float(w) for w, _ in ws]))
        out.write(struct.pack("<4f", *[float(x) for x in c2]))
    # Godot's front faces wind clockwise: reverse each triangle
    for i in range(0, len(idx), 3):
        out.write(struct.pack("<3I", idx[i], idx[i + 2], idx[i + 1]))
out.close()
print("PEOPLE wrote", OUT, os.path.getsize(OUT) // 1024, "KB")
# the layers' textures, 1024 px, next to the file (life/people_tex/<name>.webp)
TEX = os.path.join(os.path.dirname(OUT), "people_tex")
os.makedirs(TEX, exist_ok=True)
import glob
for nm in LAYERS:
    if nm.startswith("skin_"):
        src = glob.glob(os.path.join(SYS, "skins", nm.split("_", 2)[2], "*diffuse*.png"))
    else:
        src = glob.glob(os.path.join(SYS, "*", nm, "*_diffuse.png"))
    if not src:
        continue
    img = bpy.data.images.load(src[0])
    img.scale(1024, 1024)
    img.filepath_raw = os.path.join(TEX, nm + ".png")
    img.file_format = "PNG"
    img.save()
    print("PEOPLE texture", nm)
