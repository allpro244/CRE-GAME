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
    cur = None
    for line in open(os.path.join(MH, "base.obj")):
        if line.startswith("v "):
            V.append([float(t) for t in line.split()[1:4]])
        elif line.startswith("g "):
            cur = line.split()[1]
        elif line.startswith("f "):
            f = [int(t.split("/")[0]) - 1 for t in line.split()[1:]]
            faces.setdefault(cur, []).append(f)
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
    _mh.update(V=V, groups=groups, faces=faces, tg=tg)
    return _mh


def mh_shape(fem):
    """The body's vertices in Blender's frame (z up, facing +y, right +x), metres, feet on
    the ground, 1.75 m (fem 0.95 of that); and the joint markers' centres."""
    d = _mh_load()
    off = d["tg"]["female" if fem else "male"]
    P = []
    for i, v in enumerate(d["V"]):
        o = off.get(i, (0.0, 0.0, 0.0))
        x, y, z = v[0] + o[0], v[1] + o[1], v[2] + o[2]
        # OBJ: y up, the figure faces +z, its right at -x
        P.append(Vector((-x, z, y)))
    body = d["groups"]["body"]
    zmin = min(P[i].z for i in body); zmax = max(P[i].z for i in body)
    k = (0.95 if fem else 1.0) * 1.75 / (zmax - zmin)
    P = [Vector((p.x * k, p.y * k, (p.z - zmin) * k)) for p in P]
    J = {}
    for g, vs in d["groups"].items():
        if g.startswith("joint-"):
            J[g[6:]] = sum((P[i] for i in vs), Vector()) / len(vs)
    return P, J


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


def mh_body(fem):
    """The MakeHuman body as an object with its arms down, and the skeleton fitted to it."""
    d = _mh_load()
    P, J = mh_shape(fem)
    body = sorted(d["groups"]["body"])
    idx = {v: i for i, v in enumerate(body)}
    me = bpy.data.meshes.new("body")
    me.from_pydata([P[v] for v in body], [], [[idx[i] for i in f] for f in d["faces"]["body"]])
    ob = bpy.data.objects.new("body", me)
    scene.collection.objects.link(ob)
    for p in me.polygons:
        p.use_smooth = True
    rig = rig_from(mh_bones(J), "rig_a")
    weigh(ob, rig)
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
    for v in cloth:
        v.co += v.normal * 0.006
    bm.to_mesh(ob.data)
    bm.free()
    # the eyes ride the head; their centres, and the head's extent, place hair and brows
    eyes = [sum((P[i] for i in d["groups"][g]), Vector()) / len(d["groups"][g]) for g in ("helper-r-eye", "helper-l-eye")]
    er = max((P[i] - eyes[0]).length for i in d["groups"]["helper-r-eye"])
    return ob, B, J, eyes, er


def mh_parts(fem, P, ob, B, eyes, er):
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
    # hair: a cap with a hairline over the crown, a crop at the back (10) or long hair (6)
    P.ellipsoid(c + Vector((0, -0.006, r.z * 0.12)), (r.x * 1.07, r.y * 1.05, r.z * 0.98), HAIR, "head", seg=16, zmin=-0.3, face_cut=0.22)
    P.ellipsoid(c + Vector((0, -r.y * 0.35, -r.z * 0.05)), (r.x * 1.02, r.y * 0.72, r.z * 0.85), HAIR, "head", seg=10, part=10)
    P.ellipsoid(c + Vector((0, -r.y * 0.4, -r.z * 0.45)), (r.x * 1.1, r.y * 0.7, r.z * 1.3), HAIR, "head", seg=14, part=6)
    # shoes over the feet: a rounded toe box along the foot and a heel round the ankle
    for n in ("R", "L"):
        a, t = bone["foot." + n]
        mid = (a + t) / 2
        P.ellipsoid(Vector((mid.x, mid.y + 0.02, 0.045)), (0.055, (t - a).length * 0.72 + 0.03, 0.05), SHOE, "foot." + n, seg=12)
        P.ellipsoid(Vector((a.x, a.y - 0.02, 0.06)), (0.05, 0.06, 0.06), SHOE, "shin." + n, seg=8)
    # a skirt from the hips (7)
    hip = (bone["thigh.R"][0] + bone["thigh.L"][0]) / 2
    hw = abs(bone["thigh.R"][0].x - bone["thigh.L"][0].x)
    sk = bmesh.ops.create_cone(P.bm, cap_ends=False, segments=18, radius1=hw * 1.55, radius2=hw * 1.05, depth=0.4)
    for v in sk["verts"]:
        v.co = v.co + Vector((0, 0.0, hip.z - 0.14))
    P._tag(sk["verts"], BOTTOM, "pelvis", 7)
    # a shoulder bag on the left hip and its strap (3); a backpack (8)
    chest = bone["chest"][0]
    back = min(v.co.y for v in ob.data.vertices if abs(v.co.z - chest.z) < 0.08)
    P.box(Vector((bone["thigh.L"][0].x - 0.17, hip.y, hip.z + 0.02)), (0.07, 0.26, 0.22), BAG, "pelvis", part=3)
    P.bar(Vector((bone["thigh.L"][0].x - 0.12, hip.y, hip.z + 0.12)), Vector((bone["shoulder.R"][1].x * 0.6, 0.08, bone["shoulder.R"][1].z)), 0.03, BAG, "chest", part=3)
    P.box(Vector((0, back - 0.07, chest.z + 0.02)), (0.3, 0.13, 0.4), PACK, "chest", part=8)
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


def build(fem, level):
    """One build at one subdivision level: [verts], [tris] with everything the shader needs."""
    for o in list(scene.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    k = 0.95 if fem else 1.0
    use_mh = os.path.exists(os.path.join(MH, "base.obj"))
    if use_mh:
        ob, B, J, eyes, er = mh_body(fem)
        rig = rig_from(B)
        if level < 2:
            # fewer triangles further away: decimated from the full body (the weights follow)
            dm = ob.modifiers.new("dec", "DECIMATE")
            dm.ratio = 0.3 if level == 1 else 0.1
            bpy.context.view_layer.objects.active = ob
            for o in scene.objects:
                o.select_set(o == ob)
            bpy.ops.object.modifier_apply(modifier="dec")
        weigh(ob, rig)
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
    for v in me.vertices:
        ws = sorted(((g.weight, BONES.index(gname[g.group])) for g in v.groups if gname[g.group] in BONES), reverse=True)[:4]
        if not ws:
            ws = [(1.0, 0)]
        tot = sum(w for w, _ in ws)
        ws = [(w / tot, b) for w, b in ws] + [(0.0, 0)] * (4 - len(ws))
        co = mw @ v.co
        side = 1 if co.x > 0.02 else (-1 if co.x < -0.02 else 0)
        reg = region_of_body(BONES[ws[0][1]], co.z, fem, k)
        vinfo.append((co, (mw.to_3x3() @ v.normal).normalized(), ws, reg, side))
    base = 0
    for t in me.loop_triangles:
        tri = []
        for vi in t.vertices:
            co, n, ws, reg, side = vinfo[vi]
            tri.append(len(verts))
            verts.append((co, n, (side, 0), (reg, 0), ws))
        tris.append(tri)
    # rigid parts
    P = Parts()
    if use_mh:
        mh_parts(fem, P, ob, B, eyes, er)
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
    for f in bm.faces:
        tri = []
        for l in f.loops:
            v = l.vert
            n = v.normal if f.smooth else f.normal
            tri.append(len(verts))
            verts.append((v.co.copy(), f.normal.copy() if l[P.uv].uv[1] in (3, 8, 4) else v.normal.copy(),
                          tuple(l[P.uv].uv), tuple(l[P.uv2].uv), [(1.0, v[P.bone]), (0.0, 0), (0.0, 0), (0.0, 0)]))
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
            rot("upper_arm." + n, x=-0.3 * math.sin(a), y=s * 0.1, z=s * 0.12)
            rot("forearm." + n, x=0.3 + 0.3 * max(0.0, -math.sin(a)))
            rot("hand." + n, x=0.15)
        pb["pelvis"].location = (0, 0.03 * abs(math.sin(w)) - 0.015, 0)
        rot("pelvis", y=0.06 * math.sin(w))
        rot("chest", y=-0.08 * math.sin(w), x=-0.04)
        rot("head", y=0.03 * math.sin(w))
    else:
        # standing: weight on one hip, a slow sway and breath
        sway = math.sin(w)
        rot("pelvis", z=0.025 * sway, y=0.03)
        rot("chest", x=0.015 * math.sin(2 * w), z=-0.02 * sway)
        rot("thigh.R", x=0.03, z=-0.02); rot("thigh.L", x=-0.05, z=0.03)
        rot("shin.L", x=-0.1)
        rot("upper_arm.R", z=0.12, y=0.1); rot("upper_arm.L", z=-0.12, y=-0.1)
        rot("forearm.R", x=0.28); rot("forearm.L", x=0.22)
        rot("hand.R", x=0.15); rot("hand.L", x=0.15)
        rot("head", x=0.04 * math.sin(w + 1.0), z=0.08 * math.sin(w * 0.5 + 2.0))
        if clip == "talk":
            # gestures with the hands while talking, a nod
            g = math.sin(2 * w)
            rot("upper_arm.R", x=0.35 + 0.15 * g, z=0.08)
            rot("forearm.R", x=1.0 + 0.3 * math.sin(3 * w), z=0.3 * g)
            rot("upper_arm.L", x=0.15 + 0.1 * math.sin(2 * w + 1.5), z=-0.05)
            rot("forearm.L", x=0.6 + 0.2 * math.sin(3 * w + 1.0))
            rot("head", x=0.08 * math.sin(4 * w), z=0.12 * math.sin(w))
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


CLIPS = [("walk", 24), ("walk_phone", 24), ("walk_umbrella", 24), ("idle", 48), ("talk", 48), ("idle_phone", 48)]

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
out.write(b"PPL1")
out.write(struct.pack("<II", len(BONES), len(CLIPS)))
for name, frames in CLIPS:
    nb = name.encode()
    out.write(struct.pack("<I", len(nb))); out.write(nb)
    out.write(struct.pack("<I", frames))
meshes = []
anim = None
for fem in (False, True):
    for level in (2, 1, 0):
        rig, verts, tris = build(fem, level)
        meshes.append((("fem" if fem else "masc") + str(level), verts, tris))
        print("PEOPLE", meshes[-1][0], len(verts), "verts", len(tris), "tris")
    # the clips are posed on each build's own rig (the fem rig is 0.95 of the masc)
    rows = bake(rig, fem)
    meshes.append(("anim_" + ("fem" if fem else "masc"), rows, None))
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
            co, n, uv, uv2, ws = a[vi]
            kk = (round(co.x, 5), round(co.y, 5), round(co.z, 5), round(n.x, 3), round(n.y, 3), round(n.z, 3), uv, uv2)
            if kk not in key:
                key[kk] = len(vl)
                vl.append(a[vi])
            idx.append(key[kk])
    out.write(struct.pack("<II", len(vl), len(idx)))
    for co, n, uv, uv2, ws in vl:
        out.write(struct.pack("<3f", *g3(co)))
        out.write(struct.pack("<3f", *g3(n)))
        out.write(struct.pack("<2f", float(uv[0]), float(uv[1])))
        out.write(struct.pack("<2f", float(uv2[0]), float(uv2[1])))
        out.write(struct.pack("<4f", *[float(b) for _, b in ws]))
        out.write(struct.pack("<4f", *[float(w) for w, _ in ws]))
    # Godot's front faces wind clockwise: reverse each triangle
    for i in range(0, len(idx), 3):
        out.write(struct.pack("<3I", idx[i], idx[i + 2], idx[i + 1]))
out.close()
print("PEOPLE wrote", OUT, os.path.getsize(OUT) // 1024, "KB")
