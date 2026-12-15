# Broadway & Wall — street-level prototype: one city block, built in Blender.
#
# Reads assets/block.json (exported from the game's own city generator by
# tools/export-block.mjs) and builds the block as real geometry: recessed
# windows with sills, lintels and a room behind the glass, storefronts with
# signs and awnings, cornices, parapets, roof water tanks, sidewalks, curbs,
# crosswalks and street furniture. Neighbouring blocks are built in a cheaper
# mode so the street has two sides. Exports assets/block.glb for both engines.
#
#   blender -b --python blender/build_block.py            # build + export
#   blender -b --python blender/build_block.py -- --render # also Cycles shots
#
# Coordinates: Blender's, z up, metres; x along the block, y across it.
import bpy, bmesh, json, math, os, random, sys
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
ASSETS = os.path.join(ROOT, "assets")
ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
RENDER = "--render" in ARGS
# KIT=1: define the materials, the mesh builder and the facade kit only, and build nothing
# (build_city.py execs this file that way and drives the kit block by block)
KIT = os.environ.get("KIT") == "1"

DATA = json.load(open(os.path.join(ASSETS, "block.json")))
SHOTS = json.load(open(os.path.join(ROOT, "shots.json")))
SIDEWALK_W = 2.6      # kerb to building line, metres (streets here are ~12.3 m face to face)
KERB_H = 0.15
rng = random.Random(19)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- materials
TEX = os.path.join(ASSETS, "tex")
MAT_SCALE = {}   # material name -> metres one texture repeat covers


def _img(path, noncolor=False):
    im = bpy.data.images.load(path, check_existing=True)
    if noncolor:
        im.colorspace_settings.name = "Non-Color"
    return im


def pbr(name, tex, scale, tint=None):
    """Poly Haven texture set: _diff, _nor (GL), _arm (AO/rough/metal)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    bs = nt.nodes["Principled BSDF"]
    d = nt.nodes.new("ShaderNodeTexImage"); d.image = _img(f"{TEX}/{tex}_diff.jpg")
    nt.links.new(d.outputs["Color"], bs.inputs["Base Color"])
    a = nt.nodes.new("ShaderNodeTexImage"); a.image = _img(f"{TEX}/{tex}_arm.jpg", True)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(a.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bs.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bs.inputs["Metallic"])
    n = nt.nodes.new("ShaderNodeTexImage"); n.image = _img(f"{TEX}/{tex}_nor.jpg", True)
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(n.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bs.inputs["Normal"])
    MAT_SCALE[name] = scale
    m.use_backface_culling = True   # single-sided in glTF: inner faces must not show through glass
    return m


def flat(name, rgb, rough=0.6, metal=0.0, emit=None, emit_strength=1.0, alpha=None, scale=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bs = m.node_tree.nodes["Principled BSDF"]
    bs.inputs["Base Color"].default_value = (*rgb, 1)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    if emit:
        bs.inputs["Emission Color"].default_value = (*emit, 1)
        bs.inputs["Emission Strength"].default_value = emit_strength
    if alpha is not None:
        bs.inputs["Alpha"].default_value = alpha
        m.surface_render_method = "BLENDED"
    MAT_SCALE[name] = scale
    m.use_backface_culling = True
    return m


MATS = {
    "brick_red": pbr("brick_red", "red_brick_03", 1.6),
    "brick_brown": pbr("brick_brown", "brown_brick_02", 1.6),
    "brick_factory": pbr("brick_factory", "dark_brick_wall", 1.8),
    "precast": pbr("precast", "concrete_wall_008", 2.5),
    "limestone": pbr("limestone", "beige_wall_001", 2.0),
    "sidewalk": pbr("sidewalk", "concrete_pavement", 2.4),
    "asphalt": pbr("asphalt", "asphalt_02", 5.0),
    "kerb": pbr("kerb", "concrete_floor_02", 1.2),
    "roof": pbr("roof", "concrete_floor_02", 3.0),
    "shutter": pbr("shutter", "painted_metal_shutter", 2.2),
    "glass": flat("glass", (0.06, 0.08, 0.09), rough=0.04, alpha=0.32),
    "glass_dark": flat("glass_dark", (0.03, 0.04, 0.05), rough=0.05),
    "frame_white": flat("frame_white", (0.82, 0.80, 0.74), rough=0.45),
    "frame_bronze": flat("frame_bronze", (0.10, 0.08, 0.06), rough=0.35, metal=0.6),
    "frame_black": flat("frame_black", (0.03, 0.03, 0.03), rough=0.4, metal=0.5),
    "paint_green": flat("paint_green", (0.04, 0.14, 0.09), rough=0.5),
    "paint_black": flat("paint_black", (0.02, 0.02, 0.02), rough=0.45),
    "paint_red": flat("paint_red", (0.35, 0.04, 0.03), rough=0.5),
    "paint_navy": flat("paint_navy", (0.03, 0.05, 0.14), rough=0.5),
    "letters": flat("letters", (0.9, 0.85, 0.7), rough=0.3, emit=(1.0, 0.85, 0.55), emit_strength=2.0),
    "letters_gold": flat("letters_gold", (0.8, 0.6, 0.2), rough=0.25, metal=1.0),
    "awning_red": flat("awning_red", (0.45, 0.05, 0.05), rough=0.85),
    "awning_green": flat("awning_green", (0.05, 0.22, 0.12), rough=0.85),
    "awning_stripe": flat("awning_stripe", (0.75, 0.72, 0.62), rough=0.85),
    "door_wood": flat("door_wood", (0.12, 0.06, 0.03), rough=0.5),
    "lamp_glow": flat("lamp_glow", (1.0, 0.9, 0.7), emit=(1.0, 0.82, 0.55), emit_strength=6.0),
    "room_a": flat("room_a", (0.55, 0.50, 0.42), rough=0.9),
    "room_b": flat("room_b", (0.32, 0.36, 0.38), rough=0.9),
    "room_c": flat("room_c", (0.60, 0.56, 0.50), rough=0.9, emit=(1.0, 0.85, 0.6), emit_strength=0.6),
    "room_floor": flat("room_floor", (0.18, 0.12, 0.08), rough=0.7),
    "blind": flat("blind", (0.78, 0.74, 0.64), rough=0.9),
    "shop_in": flat("shop_in", (0.85, 0.80, 0.70), rough=0.8, emit=(1.0, 0.92, 0.78), emit_strength=1.6),
    "shelf": flat("shelf", (0.35, 0.22, 0.12), rough=0.7),
    "goods": flat("goods", (0.6, 0.3, 0.15), rough=0.7),
    "tank_wood": flat("tank_wood", (0.22, 0.15, 0.09), rough=0.9, scale=1.0),
    "steel": flat("steel", (0.12, 0.12, 0.12), rough=0.5, metal=0.8),
    "line_yellow": flat("line_yellow", (0.75, 0.55, 0.05), rough=0.7),
    "line_white": flat("line_white", (0.85, 0.85, 0.82), rough=0.7),
    "soil": flat("soil", (0.08, 0.06, 0.04), rough=1.0),
    "grate": flat("grate", (0.05, 0.05, 0.05), rough=0.5, metal=0.7),
}
MATS["glass"].blend_method = "BLEND" if hasattr(MATS["glass"], "blend_method") else None

# ---------------------------------------------------------------- mesh builder


class MB:
    """Collects polygons by material, with world-scale UVs, then makes an object."""

    def __init__(self):
        self.polys = []   # (points[Vector], material name)

    def poly(self, pts, mat):
        self.polys.append(([Vector(p) for p in pts], mat))

    def quad_sz(self, a, t, s0, s1, z0, z1, mat, off=0.0, n=None):
        """Quad on a vertical plane: a + t*s (+ n*off), outward normal = t x Z."""
        o = Vector((a.x, a.y, 0)) + (Vector((n.x, n.y, 0)) * off if n is not None else Vector())
        tt = Vector((t.x, t.y, 0))
        self.poly([o + tt * s0 + Vector((0, 0, z0)), o + tt * s1 + Vector((0, 0, z0)),
                   o + tt * s1 + Vector((0, 0, z1)), o + tt * s0 + Vector((0, 0, z1))], mat)

    def obox(self, o, ex, ey, ez, mat, skip=()):
        o, ex, ey, ez = Vector(o), Vector(ex), Vector(ey), Vector(ez)
        c = lambda i, j, k: o + ex * i + ey * j + ez * k
        faces = {
            "-x": [c(0, 0, 0), c(0, 0, 1), c(0, 1, 1), c(0, 1, 0)],
            "+x": [c(1, 0, 0), c(1, 1, 0), c(1, 1, 1), c(1, 0, 1)],
            "-y": [c(0, 0, 0), c(1, 0, 0), c(1, 0, 1), c(0, 0, 1)],
            "+y": [c(0, 1, 0), c(0, 1, 1), c(1, 1, 1), c(1, 1, 0)],
            "-z": [c(0, 0, 0), c(0, 1, 0), c(1, 1, 0), c(1, 0, 0)],
            "+z": [c(0, 0, 1), c(1, 0, 1), c(1, 1, 1), c(0, 1, 1)],
        }
        flip = ex.cross(ey).dot(ez) < 0
        for k, f in faces.items():
            if k in skip:
                continue
            self.poly(list(reversed(f)) if flip else f, mat)

    def build(self, name, collection):
        mats = sorted({m for _, m in self.polys})
        mi = {m: i for i, m in enumerate(mats)}
        bm = bmesh.new()
        uvl = bm.loops.layers.uv.new("UVMap")
        for pts, mat in self.polys:
            vs = [bm.verts.new(p) for p in pts]
            try:
                f = bm.faces.new(vs)
            except ValueError:
                continue
            f.material_index = mi[mat]
            # Newell normal
            n = Vector()
            for i in range(len(pts)):
                p, q = pts[i], pts[(i + 1) % len(pts)]
                n += Vector(((p.y - q.y) * (p.z + q.z), (p.z - q.z) * (p.x + q.x), (p.x - q.x) * (p.y + q.y)))
            n = n.normalized() if n.length > 1e-9 else Vector((0, 0, 1))
            S = MAT_SCALE.get(mat, 1.0)
            if abs(n.z) > 0.7:
                for l in f.loops:
                    l[uvl].uv = (l.vert.co.x / S, l.vert.co.y / S)
            else:
                t = Vector((-n.y, n.x, 0)).normalized()
                for l in f.loops:
                    l[uvl].uv = (l.vert.co.dot(t) / S, l.vert.co.z / S)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        for m in mats:
            me.materials.append(MATS[m])
        for p in me.polygons:
            p.use_smooth = False
        ob = bpy.data.objects.new(name, me)
        collection.objects.link(ob)
        return ob


def coll(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c


C_BLOCK, C_CTX, C_GROUND, C_PROPS = coll("block"), coll("context"), coll("ground"), coll("props")

# ---------------------------------------------------------------- 2d helpers


def V2(p):
    return Vector((p[0], p[1]))


def area(r):
    return 0.5 * sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r)))


def ccw(r):
    return r if area(r) > 0 else list(reversed(r))


def hull(pts):
    pts = sorted(set((round(x, 3), round(y, 3)) for x, y in pts))
    if len(pts) < 3:
        return pts
    cr = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, up = [], []
    for p in pts:
        while len(lo) >= 2 and cr(lo[-2], lo[-1], p) <= 0:
            lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(up) >= 2 and cr(up[-2], up[-1], p) <= 0:
            up.pop()
        up.append(p)
    return lo[:-1] + up[:-1]


def simplify(r, tol=0.6):
    """Drop near-collinear / near-duplicate vertices from a convex ring."""
    out = list(r)
    changed = True
    while changed and len(out) > 3:
        changed = False
        for i in range(len(out)):
            a, b, c = V2(out[i - 1]), V2(out[i]), V2(out[(i + 1) % len(out)])
            ab, bc = b - a, c - b
            if ab.length < tol or abs(ab.x * bc.y - ab.y * bc.x) / max(ab.length * bc.length, 1e-9) < 0.02:
                out.pop(i)
                changed = True
                break
    return out


def offset(r, d):
    """Outward mitre offset of a CCW convex ring."""
    n = len(r)
    lines = []
    for i in range(n):
        a, b = V2(r[i]), V2(r[(i + 1) % n])
        t = (b - a).normalized()
        nn = Vector((t.y, -t.x))
        lines.append((a + nn * d, t))
    out = []
    for i in range(n):
        (p1, t1), (p2, t2) = lines[i - 1], lines[i]
        den = t1.x * t2.y - t1.y * t2.x
        if abs(den) < 1e-9:
            out.append(tuple(p2))
            continue
        s = ((p2.x - p1.x) * t2.y - (p2.y - p1.y) * t2.x) / den
        q = p1 + t1 * s
        out.append((q.x, q.y))
    return out


def inside(p, r):
    x, y = p
    c = False
    for i in range(len(r)):
        (x1, y1), (x2, y2) = r[i], r[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1 + 1e-12) + x1:
            c = not c
    return c


def prism(mb, ring, z0, z1, wall, top=None, bottom=False):
    r = ccw(ring)
    for i in range(len(r)):
        a, b = V2(r[i]), V2(r[(i + 1) % len(r)])
        L = (b - a).length
        if L < 1e-4:
            continue
        mb.quad_sz(a, (b - a) / L, 0, L, z0, z1, wall)
    if top:
        mb.poly([(x, y, z1) for x, y in r], top)
    if bottom:
        mb.poly([(x, y, z0) for x, y in reversed(r)], bottom)


# ---------------------------------------------------------------- the block
B = DATA["block"]
block_pts = [p for pc in B["parcels"] for p in pc["ring"]]
BLOCK_HULL = simplify(ccw(hull(block_pts)))
PARCEL_OF = {pc["bbl"]: ccw(pc["ring"]) for pc in B["parcels"]}
ADDR = {pc["bbl"]: pc["address"] for pc in B["parcels"]}

by_bbl = {}
for b in B["buildings"]:
    by_bbl.setdefault(b["bbl"], []).append(b)


def style_of(cls, year, floors):
    if cls == "retail":
        return "retail"
    if cls == "office":
        return "office"
    if cls == "industrial":
        return "industrial"
    return "prewar" if year < 1950 else "postwar"


def wall_mat(style, bbl):
    return {"prewar": "brick_red" if int(bbl[-1]) % 2 else "brick_brown",
            "postwar": "brick_brown", "office": "precast", "industrial": "brick_factory",
            "retail": "brick_red"}[style]


def street_ward(m, n, bbl):
    """Does a face at m with outward normal n look onto the street (not into a neighbour)?"""
    for k in range(1, 40):
        p = (m.x + n.x * k, m.y + n.y * k)
        if not inside(p, BLOCK_HULL):
            return True
        for other, ring in PARCEL_OF.items():
            if other != bbl and inside(p, ring):
                return False
    return True


def on_hull(a, b):
    """Is this edge on the block's street line?"""
    for p in (a, b, (a + b) / 2):
        best = 1e9
        H = BLOCK_HULL
        for i in range(len(H)):
            u, v = V2(H[i]), V2(H[(i + 1) % len(H)])
            d = v - u
            t = max(0, min(1, (p - u).dot(d) / max(d.length_squared, 1e-9)))
            best = min(best, (u + d * t - p).length)
        if best > 1.2:
            return False
    return True


def room_behind(mb, a, t, n, s0, s1, z0, z1, depth):
    """A shallow room behind a window: back wall, sides, ceiling, floor."""
    w = 0.5
    back = rng.choice(["room_a", "room_b", "room_b", "room_c"])
    d0, d1 = -depth, -depth - 2.6
    A = lambda s, z, d: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
    S0, S1 = s0 - w, s1 + w
    zf, zc = z0 - 0.9, z1 + 0.45
    mb.poly([A(S0, zf, d1), A(S1, zf, d1), A(S1, zc, d1), A(S0, zc, d1)], back)          # back wall faces +n
    mb.poly([A(S0, zf, d0), A(S0, zf, d1), A(S0, zc, d1), A(S0, zc, d0)], back)          # left side faces +t
    mb.poly([A(S1, zf, d1), A(S1, zf, d0), A(S1, zc, d0), A(S1, zc, d1)], back)          # right side faces -t
    mb.poly([A(S0, zf, d0), A(S1, zf, d0), A(S1, zf, d1), A(S0, zf, d1)], "room_floor")  # floor faces up
    mb.poly([A(S0, zc, d1), A(S1, zc, d1), A(S1, zc, d0), A(S0, zc, d0)], "room_a")      # ceiling faces down
    if rng.random() < 0.55:   # a blind part way down
        drop = rng.uniform(0.25, 0.8)
        zb = z1 - (z1 - z0) * drop
        dd = d0 - 0.06
        mb.poly([A(s0, zb, dd), A(s1, zb, dd), A(s1, z1, dd), A(s0, z1, dd)], "blind")


def opening(mb, a, t, n, s0, s1, z0, z1, depth, reveal, glass="glass", frame="frame_white",
            mullions=(1, 2), room=True, sill=None, lintel=None):
    """A window opening in a wall on plane (a, t), outward n: reveals, frame, glass, room."""
    P = lambda s, z, d=0.0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
    d = -depth
    # reveals, facing into the opening
    mb.poly([P(s0, z0, 0), P(s0, z0, d), P(s0, z1, d), P(s0, z1, 0)], reveal)     # left jamb faces +t
    mb.poly([P(s1, z0, d), P(s1, z0, 0), P(s1, z1, 0), P(s1, z1, d)], reveal)     # right jamb faces -t
    mb.poly([P(s0, z0, 0), P(s1, z0, 0), P(s1, z0, d), P(s0, z0, d)], reveal)     # sill faces up
    mb.poly([P(s0, z1, d), P(s1, z1, d), P(s1, z1, 0), P(s0, z1, 0)], reveal)     # head faces down
    # glass
    mb.poly([P(s0, z0, d), P(s1, z0, d), P(s1, z1, d), P(s0, z1, d)], glass)
    # frame: border + mullions, slightly proud of the glass
    fw, fd = 0.055, 0.05
    T, N = Vector((t.x, t.y, 0)), Vector((n.x, n.y, 0))
    def bar(sa, sb, za, zb):
        mb.obox(P(sa, za, d), T * (sb - sa), N * fd, Vector((0, 0, zb - za)), frame, skip=("-y",))
    bar(s0, s0 + fw, z0, z1); bar(s1 - fw, s1, z0, z1)
    bar(s0, s1, z0, z0 + fw); bar(s0, s1, z1 - fw, z1)
    cols, rows = mullions
    for i in range(1, cols):
        s = s0 + (s1 - s0) * i / cols
        bar(s - fw / 2, s + fw / 2, z0, z1)
    for j in range(1, rows):
        z = z0 + (z1 - z0) * j / rows
        bar(s0, s1, z - fw / 2, z + fw / 2)
    if sill:
        mb.obox(P(s0 - 0.08, z0 - 0.09, 0), T * (s1 - s0 + 0.16), N * 0.07, Vector((0, 0, 0.09)), sill)
    if lintel:
        mb.obox(P(s0 - 0.14, z1, 0), T * (s1 - s0 + 0.28), N * 0.04, Vector((0, 0, 0.28)), lintel)
    if room:
        room_behind(mb, a, t, n, s0, s1, z0, z1, depth)


def wall_with_openings(mb, a, t, L, z0, z1, holes, mat):
    """Fill the wall rectangle [0,L]x[z0,z1] around rectangular holes (s0,s1,h0,h1)."""
    if not holes:
        mb.quad_sz(a, t, 0, L, z0, z1, mat)
        return
    hz0 = min(h[2] for h in holes); hz1 = max(h[3] for h in holes)
    if hz0 > z0 + 1e-4:
        mb.quad_sz(a, t, 0, L, z0, hz0, mat)
    if z1 > hz1 + 1e-4:
        mb.quad_sz(a, t, 0, L, hz1, z1, mat)
    # within the band, slice by hole columns
    xs = sorted({0.0, L} | {h[0] for h in holes} | {h[1] for h in holes})
    for i in range(len(xs) - 1):
        sa, sb = xs[i], xs[i + 1]
        if sb - sa < 1e-4:
            continue
        mid = (sa + sb) / 2
        cover = [h for h in holes if h[0] <= mid <= h[1]]
        if not cover:
            mb.quad_sz(a, t, sa, sb, hz0, hz1, mat)
            continue
        h = cover[0]
        if h[2] > hz0 + 1e-4:
            mb.quad_sz(a, t, sa, sb, hz0, h[2], mat)
        if hz1 > h[3] + 1e-4:
            mb.quad_sz(a, t, sa, sb, h[3], hz1, mat)


def text_mesh(txt, size, mat, name):
    cu = bpy.data.curves.new(name, "FONT")
    cu.body = txt
    cu.size = size
    cu.extrude = 0.03
    cu.align_x = "CENTER"
    cu.align_y = "CENTER"
    ob = bpy.data.objects.new(name, cu)
    scene.collection.objects.link(ob)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg))
    bpy.data.objects.remove(ob)
    me.materials.clear()
    me.materials.append(MATS[mat])
    return me


def place_text(txt, size, mat, a, t, n, s, z, out, col):
    me = text_mesh(txt, size, mat, f"txt_{txt}")
    ob = bpy.data.objects.new(f"sign_{txt}", me)
    col.objects.link(ob)
    # text lies in its local XY facing +Z: stand it up facing n
    ang = math.atan2(t.y, t.x)
    ob.rotation_euler = (math.pi / 2, 0, ang)
    ob.location = (a.x + t.x * s + n.x * out, a.y + t.y * s + n.y * out, z)
    return ob


SHOP_NAMES = ["DELICATESSEN", "HARDWARE", "LAUNDROMAT", "PHARMACY", "BAKERY", "LIQUORS", "SHOE REPAIR", "CAFE"]
shop_i = 0


def interior_box(mb, a, t, n, s0, s1, top, d0, d1, wall="shop_in", floor="room_floor"):
    """A closed room behind shop or lobby glass: back, both sides, floor, ceiling, all facing in.
    Without the sides you see past the room into the building's empty shell at a slant."""
    P = lambda s, z, d: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
    A, B = -d0, -d1
    mb.poly([P(s0, 0, B), P(s1, 0, B), P(s1, top, B), P(s0, top, B)], wall)              # back, faces +n
    mb.poly([P(s0, 0, A), P(s0, 0, B), P(s0, top, B), P(s0, top, A)], wall)              # left, faces +t
    mb.poly([P(s1, 0, B), P(s1, 0, A), P(s1, top, A), P(s1, top, B)], wall)              # right, faces -t
    mb.poly([P(s0, 0.02, A), P(s1, 0.02, A), P(s1, 0.02, B), P(s0, 0.02, B)], floor)     # floor, up
    mb.poly([P(s0, top, B), P(s1, top, B), P(s1, top, A), P(s0, top, A)], wall)          # ceiling, down


def storefronts(mb, a, t, n, L, g, wall):
    """Ground floor of shops: piers, bulkheads, display glass, doors, sign bands, awnings."""
    global shop_i
    pier = 0.45
    mb.quad_sz(a, t, 0, pier, 0, g, wall)
    mb.quad_sz(a, t, L - pier, L, 0, g, wall)
    nshop = max(1, round((L - 2 * pier) / 7.5))
    w = (L - 2 * pier) / nshop
    sign0, sign1 = g - 1.15, g - 0.2
    for k in range(nshop):
        s0 = pier + k * w + (0.2 if k else 0)
        s1 = pier + (k + 1) * w - (0.2 if k < nshop - 1 else 0)
        if k:
            mb.quad_sz(a, t, s0 - 0.4, s0, 0, g, wall)
        # sign band + cornice strip
        T, N = Vector((t.x, t.y, 0)), Vector((n.x, n.y, 0))
        Pt = lambda s, z, d=0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
        paint = ["paint_green", "paint_black", "paint_red", "paint_navy"][shop_i % 4]
        mb.obox(Pt(s0, sign0), T * (s1 - s0), N * 0.12, Vector((0, 0, sign1 - sign0)), paint)
        mb.quad_sz(a, t, s0, s1, sign1, g, wall)
        mb.obox(Pt(s0 - 0.1, sign1), T * (s1 - s0 + 0.2), N * 0.2, Vector((0, 0, 0.12)), "paint_black")
        name = SHOP_NAMES[shop_i % len(SHOP_NAMES)]
        place_text(name, 0.48, "letters" if shop_i % 2 == 0 else "letters_gold", a, t, n,
                   (s0 + s1) / 2, (sign0 + sign1) / 2 - 0.0, 0.16, C_BLOCK)
        # bulkhead, door, display glass, transom
        mb.obox(Pt(s0, 0), T * (s1 - s0), N * 0.0001 - N * 0.12, Vector((0, 0, 0.55)), paint, skip=("-y",))
        dw = 1.05
        door_left = shop_i % 2 == 0
        ds0 = s0 + 0.35 if door_left else s1 - 0.35 - dw
        ds1 = ds0 + dw
        # display windows either side of the door
        holes = []
        for (ga, gb) in ((s0, ds0 - 0.15), (ds1 + 0.15, s1)):
            if gb - ga > 0.6:
                holes.append((ga, gb))
        for ga, gb in holes:
            ncol = max(1, round((gb - ga) / 1.5))
            opening(mb, a, t, n, ga, gb, 0.55, sign0 - 0.35, 0.15, paint, glass="glass",
                    frame="frame_bronze", mullions=(ncol, 1), room=False)
            # the shop inside: lit back wall, shelves with goods
            Pin = lambda s, z, d: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
            for sh in range(int((gb - ga) / 1.4) + 1):
                ss = ga + 0.2 + sh * 1.4
                if ss + 1.0 > gb:
                    break
                mb.obox(Pin(ss, 0.02, -4.9), T * 1.0, N * 0.5, Vector((0, 0, 1.9)), "shelf")
                for lv in (0.5, 1.0, 1.5):
                    if rng.random() < 0.8:
                        mb.obox(Pin(ss + 0.05, lv, -4.85), T * 0.9, N * 0.45 + N * 0.04, Vector((0, 0, 0.22)), "goods")
            mb.obox(Pin(ga + 0.4, 0.02, -2.2), T * min(1.6, gb - ga - 0.8), N * 0.6, Vector((0, 0, 0.95)), "shelf")
        # wall bits between the shop's parts below the sign band
        mb.quad_sz(a, t, s0, s1, sign0 - 0.35, sign0, paint)
        # door: recessed glass door with transom
        opening(mb, a, t, n, ds0, ds1, 0.0, sign0 - 0.35, 0.6, paint, glass="glass", frame="frame_bronze",
                mullions=(1, 1), room=False)
        Pd = lambda s, z, d: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
        interior_box(mb, a, t, n, s0, s1, sign0 - 0.2, 0.12, 5.0)
        # gaps around door/display
        for ga, gb in ((s0, ds0), (ds1, s1)):
            if ga < gb:
                covered = any(abs(h[0] - (ga if ga == s0 else ga + 0.15)) < 1e-6 for h in holes)
        for ga, gb in [(s0, ds0), (ds1, s1)]:
            # piers between door and glass
            for h in holes:
                pass
        filler = []
        edges = sorted([(ds0, ds1)] + holes)
        cur = s0
        for ea, eb in edges:
            if ea > cur + 1e-4:
                filler.append((cur, ea))
            cur = max(cur, eb)
        if s1 > cur + 1e-4:
            filler.append((cur, s1))
        for fa, fb in filler:
            mb.quad_sz(a, t, fa, fb, 0.55, sign0 - 0.35, paint)
            mb.quad_sz(a, t, fa, fb, 0.0, 0.55, paint)
        # one shop in four has its shutter half down
        if shop_i % 4 == 3 and holes:
            ga, gb = holes[0]
            zt = sign0 - 0.35
            mb.obox(Pt(ga, zt - 1.3), T * (gb - ga), N * 0.06, Vector((0, 0, 1.3)), "shutter")
            mb.obox(Pt(ga - 0.05, zt - 0.05), T * (gb - ga + 0.1), N * 0.25, Vector((0, 0, 0.3)), "steel")
        # awning on alternate shops
        if shop_i % 2 == 1:
            col = "awning_red" if shop_i % 4 == 1 else "awning_green"
            z_top, z_lo, proj = sign0 - 0.05, sign0 - 1.0, 1.5
            p0, p1 = Pt(s0 + 0.05, z_top, 0.1), Pt(s1 - 0.05, z_top, 0.1)
            q0, q1 = Pt(s0 + 0.05, z_lo, proj), Pt(s1 - 0.05, z_lo, proj)
            mb.poly([p0, p1, q1, q0][::-1], col)   # top surface (faces up/out)
            mb.poly([p0, p1, q1, q0], col)         # underside
            v0, v1 = q0 - Vector((0, 0, 0.3)), q1 - Vector((0, 0, 0.3))
            mb.poly([v0, v1, q1, q0], col)         # valance front
            mb.poly([q0, q1, v1, v0], col)
            for (sa, pa, qa) in ((s0 + 0.05, p0, q0), (s1 - 0.05, p1, q1)):
                mb.poly([pa, qa, qa - Vector((0, 0, 0.3)), pa], col)
        shop_i += 1


def entrance_floor(mb, a, t, n, L, g, wall, bbl, prewar):
    """Ground floor of an apartment house: stone base, a central door with canopy, windows."""
    stone = "limestone" if prewar else wall
    dw = 1.8
    ds0, ds1 = L / 2 - dw / 2, L / 2 + dw / 2
    holes = [(ds0, ds1, 0.0, 2.75)]
    nb = max(1, round(L / 3.0))
    bay = L / nb
    for i in range(nb):
        c = (i + 0.5) * bay
        w = 1.1
        if abs(c - L / 2) < dw / 2 + w / 2 + 0.4:
            continue
        holes.append((c - w / 2, c + w / 2, 1.25, min(g - 0.5, 2.95)))
    wall_with_openings(mb, a, t, L, 0.0, g, holes, stone)
    for (s0, s1, z0, z1) in holes[1:]:
        opening(mb, a, t, n, s0, s1, z0, z1, 0.25, stone, frame="frame_white" if prewar else "frame_bronze",
                mullions=(1, 2), sill=stone, room=True)
    # door: deep recess, double wood doors with glass
    opening(mb, a, t, n, ds0, ds1, 0.0, 2.75, 0.55, stone, glass="glass_dark", frame="door_wood",
            mullions=(2, 3), room=False)
    T, N = Vector((t.x, t.y, 0)), Vector((n.x, n.y, 0))
    P = lambda s, z, d=0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
    mb.obox(P(ds0 + 0.05, 0.0, -0.53), T * (dw - 0.1), N * 0.06, Vector((0, 0, 2.3)), "door_wood")
    # stone surround and canopy
    mb.obox(P(ds0 - 0.35, 2.75, 0), T * (dw + 0.7), N * 0.12, Vector((0, 0, 0.45)), "limestone")
    mb.obox(P(ds0 - 0.35, 0.0, 0), T * 0.3, N * 0.1, Vector((0, 0, 2.75)), "limestone")
    mb.obox(P(ds1 + 0.05, 0.0, 0), T * 0.3, N * 0.1, Vector((0, 0, 2.75)), "limestone")
    mb.obox(P(ds0 - 0.5, 3.3, 0), T * (dw + 1.0), N * 1.7, Vector((0, 0, 0.18)), "paint_green" if prewar else "frame_bronze")
    for s in (ds0 - 0.45, ds1 + 0.45):   # canopy rods
        mb.obox(P(s - 0.02, 3.3, 1.6), T * 0.04, N * 0.04, Vector((0, 0, 0.9)), "steel")
    # lamps either side of the door
    for s in (ds0 - 0.55, ds1 + 0.35):
        mb.obox(P(s, 2.0, 0), T * 0.2, N * 0.14, Vector((0, 0, 0.32)), "lamp_glow")
    # house number
    num = ADDR[bbl].split()[0]
    place_text(num, 0.3, "letters_gold", a, t, n, L / 2, 3.05, 0.13, C_BLOCK)
    # base course
    mb.obox(P(0, g - 0.25, 0), T * L, N * 0.08, Vector((0, 0, 0.25)), "limestone" if prewar else wall)


def lobby_floor(mb, a, t, n, L, g, wall):
    """Office ground floor: glass lobby set back behind precast columns."""
    nb = max(2, round(L / 4.5))
    bay = L / nb
    col = 0.6
    P = lambda s, z, d=0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
    T, N = Vector((t.x, t.y, 0)), Vector((n.x, n.y, 0))
    for i in range(nb + 1):
        s = min(max(i * bay - col / 2, 0), L - col)
        mb.obox(P(s, 0, -0.0), T * col, N * 0.05 - N * 1.4, Vector((0, 0, g)), wall)
    # recessed glass wall and the lobby behind it
    d = 1.4
    mb.quad_sz(a, t, 0, L, g - 0.6, g, wall)
    opening(mb, a, t, n, 0.0, L, 0.0, g - 0.6, d, "precast", glass="glass", frame="frame_bronze",
            mullions=(nb * 2, 1), room=False)
    interior_box(mb, a, t, n, 0.0, L, g - 0.6, d, d + 6, floor="limestone")
    mb.obox(P(L / 2 - 1.5, 0.02, -d - 4.5), T * 3.0, N * 0.8, Vector((0, 0, 1.1)), "frame_bronze")
    mb.quad_sz(a, t, 0, L, g - 0.62, g - 0.6, wall)
    place_text(ADDR_NUM, 0.55, "letters_gold", a, t, n, L / 2, g - 0.3, 0.06, C_BLOCK)


def industrial_floor(mb, a, t, n, L, g, wall):
    dw = min(4.0, L * 0.35)
    ds0 = L * 0.15
    holes = [(ds0, ds0 + dw, 0.0, min(4.0, g - 0.4)), (L * 0.72, L * 0.72 + 1.0, 0.0, 2.3)]
    nb = max(1, round(L / 4.0))
    wall_with_openings(mb, a, t, L, 0.0, g, holes, wall)
    P = lambda s, z, d=0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
    T, N = Vector((t.x, t.y, 0)), Vector((n.x, n.y, 0))
    s0, s1, z0, z1 = holes[0]
    opening(mb, a, t, n, s0, s1, z0, z1, 0.3, "steel", glass="glass_dark", frame="steel", mullions=(1, 1), room=False)
    mb.obox(P(s0, z0, -0.28), T * (s1 - s0), N * 0.05, Vector((0, 0, z1 - z0)), "shutter")
    mb.obox(P(s0 - 0.2, z1, 0), T * (s1 - s0 + 0.4), N * 0.5, Vector((0, 0, 0.45)), "steel")
    s0, s1, z0, z1 = holes[1]
    opening(mb, a, t, n, s0, s1, z0, z1, 0.15, "steel", glass="glass_dark", frame="steel", mullions=(1, 1), room=False)
    mb.obox(P(s0, z0, -0.13), T * (s1 - s0), N * 0.04, Vector((0, 0, z1 - z0)), "steel")


def upper_floors(mb, a, t, n, L, zs, wall, style, exposed_top):
    """Punched or ribbon windows for every floor in zs (list of (z0, z1))."""
    T, N = Vector((t.x, t.y, 0)), Vector((n.x, n.y, 0))
    P = lambda s, z, d=0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
    if style == "office":
        nb = max(2, round(L / 1.5))
        for (z0, z1) in zs:
            fh = z1 - z0
            g0, g1 = z0 + 0.95, z1 - 0.45
            wall_with_openings(mb, a, t, L, z0, z1, [(0.5, L - 0.5, g0, g1)], wall)
            opening(mb, a, t, n, 0.5, L - 0.5, g0, g1, 0.12, "frame_bronze", glass="glass", frame="frame_bronze",
                    mullions=(nb, 1), room=False)
            # rooms behind the ribbon, one per bay
            bay = (L - 1.0) / nb
            for i in range(nb):
                if rng.random() < 0.85:
                    room_behind(mb, a, t, n, 0.5 + i * bay, 0.5 + (i + 1) * bay, g0, g1, 0.12)
        return
    if style == "industrial":
        nb = max(1, round(L / 4.0))
        bay = L / nb
        for (z0, z1) in zs:
            holes = []
            for i in range(nb):
                c = (i + 0.5) * bay
                w = min(2.6, bay - 1.0)
                holes.append((c - w / 2, c + w / 2, z0 + 0.8, min(z1 - 0.35, z0 + 3.2)))
            wall_with_openings(mb, a, t, L, z0, z1, holes, wall)
            for (s0, s1, h0, h1) in holes:
                opening(mb, a, t, n, s0, s1, h0, h1, 0.22, wall, glass="glass", frame="frame_black",
                        mullions=(4, 4), sill="precast", room=True)
        return
    prewar = style == "prewar"
    nb = max(1, round(L / (2.7 if prewar else 3.4)))
    bay = L / nb
    for fi, (z0, z1) in enumerate(zs):
        holes = []
        for i in range(nb):
            c = (i + 0.5) * bay
            w = min(1.15 if prewar else 1.7, bay - 0.7)
            h0 = z0 + 0.85
            h1 = min(z1 - 0.45, h0 + (1.75 if prewar else 1.45))
            holes.append((c - w / 2, c + w / 2, h0, h1))
        wall_with_openings(mb, a, t, L, z0, z1, holes, wall)
        for (s0, s1, h0, h1) in holes:
            opening(mb, a, t, n, s0, s1, h0, h1, 0.2 if prewar else 0.14, wall,
                    frame="frame_white" if prewar else "frame_bronze",
                    mullions=(1, 2) if prewar else (2, 1),
                    sill="limestone" if prewar else "precast",
                    lintel="limestone" if prewar else None, room=True)
            # a window air conditioner here and there
            if rng.random() < (0.12 if prewar else 0.22):
                AC_SPOTS.append((P((s0 + s1) / 2, h0 - 0.05, 0.2), math.atan2(n.y, n.x)))
        # belt course every few floors on prewar fronts
        if prewar and fi % 3 == 2:
            mb.obox(P(0, z1 - 0.18, 0), T * L, N * 0.07, Vector((0, 0, 0.18)), "limestone")


def cornice(mb, a, t, n, L, zt, style):
    T, N = Vector((t.x, t.y, 0)), Vector((n.x, n.y, 0))
    P = lambda s, z, d=0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
    if style == "prewar" or style == "retail":
        mb.obox(P(-0.05, zt - 0.75, 0), T * (L + 0.1), N * 0.06, Vector((0, 0, 0.55)), "limestone")    # frieze
        mb.obox(P(-0.2, zt - 0.2, 0), T * (L + 0.4), N * 0.3, Vector((0, 0, 0.12)), "paint_black")       # bed moulding
        mb.obox(P(-0.4, zt - 0.08, 0), T * (L + 0.8), N * 0.75, Vector((0, 0, 0.3)), "paint_black")      # corona
        k = 0.5
        while k < L - 0.3:   # brackets
            mb.obox(P(k, zt - 0.7, 0), T * 0.16, N * 0.6, Vector((0, 0, 0.62)), "paint_black", skip=("-y",))
            k += 1.0
    elif style == "office":
        mb.obox(P(0, zt - 0.9, 0), T * L, N * 0.08, Vector((0, 0, 0.9)), "precast")
    else:
        mb.obox(P(-0.05, zt + 0.85, 0), T * (L + 0.1), N * 0.08, Vector((0, 0, 0.15)), "precast")   # coping


AC_SPOTS, TANKS, ROOF_UNITS, FIRE_ESCAPES = [], [], [], []
ADDR_NUM = ""


def build_lot(bbl, tiers):
    global ADDR_NUM
    mb = MB()
    top = max(b["height"] for b in tiers)
    floors = max(b["floors"] for b in tiers) or 1
    fh = top / floors
    t0 = tiers[0]
    style = style_of(t0["cls"], t0["year"], floors)
    wall = wall_mat(style, bbl)
    ADDR_NUM = ADDR[bbl].split()[0]
    for b in sorted(tiers, key=lambda b: b["base"]):
        ring = ccw(b["ring"])
        z0 = 0.0 if b["base"] <= 0.01 else b["base"] + KERB_H
        z1 = b["height"] + KERB_H
        par = 0.0 if style == "office" else 1.0
        tallest = abs(b["height"] - top) < 0.01
        for i in range(len(ring)):
            a, bb = V2(ring[i]), V2(ring[(i + 1) % len(ring)])
            L = (bb - a).length
            if L < 0.3:
                continue
            t = (bb - a) / L
            n = Vector((t.y, -t.x))
            m = (a + bb) / 2
            facing = street_ward(m, n, bbl)
            if not facing:
                mb.quad_sz(a, t, 0, L, z0, z1 + par, wall)   # party wall / blank side
                continue
            ground = z0 == 0.0 and on_hull(a, bb)
            zs = []
            z = z0 if not ground else KERB_H + fh
            if ground:
                g = KERB_H + fh
                if style == "retail":
                    storefronts(mb, a, t, n, L, g, wall)
                elif style == "office":
                    lobby_floor(mb, a, t, n, L, g, wall)
                elif style == "industrial":
                    industrial_floor(mb, a, t, n, L, g, wall)
                else:
                    entrance_floor(mb, a, t, n, L, g, wall, bbl, style == "prewar")
            while z < z1 - 0.5:
                zs.append((z, min(z + fh, z1)))
                z += fh
            upper_floors(mb, a, t, n, L, zs, wall, style, tallest)
            if par:
                mb.quad_sz(a, t, 0, L, z1, z1 + par, wall)
            cornice(mb, a, t, n, L, z1 + (0 if style in ("prewar", "retail", "office") else 0), style)
            if style in ("prewar", "postwar") and z0 == 0.0 and floors <= 7 and i % 2 == 0 and L > 10:
                FIRE_ESCAPES.append((a, t, n, L, fh, floors))
        # roof with parapet inner faces and coping
        inner = offset(ring, -0.3)
        mb.poly([(x, y, z1) for x, y in inner], "roof")
        if par:
            for i in range(len(ring)):
                o0, o1 = V2(ring[i]), V2(ring[(i + 1) % len(ring)])
                i0, i1 = V2(inner[i]), V2(inner[(i + 1) % len(inner)])
                Z = Vector((0, 0, z1)); Zt = Vector((0, 0, z1 + par))
                mb.poly([i1.to_3d() + Z, i0.to_3d() + Z, i0.to_3d() + Zt, i1.to_3d() + Zt], wall)        # inner face
                mb.poly([o0.to_3d() + Zt, o1.to_3d() + Zt, i1.to_3d() + Zt, i0.to_3d() + Zt], "precast")  # coping
        else:
            for i in range(len(ring)):
                o0, o1 = V2(ring[i]), V2(ring[(i + 1) % len(ring)])
                i0, i1 = V2(inner[i]), V2(inner[(i + 1) % len(inner)])
                Z = Vector((0, 0, z1))
                mb.poly([o0.to_3d() + Z, o1.to_3d() + Z, i1.to_3d() + Z, i0.to_3d() + Z], "precast")
        if tallest:
            cx = sum(p[0] for p in ring) / len(ring); cy = sum(p[1] for p in ring) / len(ring)
            # stair bulkhead
            mb.obox((cx - 1.5, cy - 1.2, z1), (3.0, 0, 0), (0, 2.4, 0), (0, 0, 2.6), wall)
            mb.obox((cx - 1.6, cy - 1.3, z1 + 2.6), (3.2, 0, 0), (0, 2.6, 0), (0, 0, 0.15), "precast")
            if style == "prewar" and floors >= 6:
                TANKS.append((Vector((cx + 3.0, cy + 1.0, z1)), 1.6 + rng.random() * 0.3))
            if style in ("office", "industrial", "postwar"):
                ROOF_UNITS.append((Vector((cx - 4.0, cy + 2.0, z1)), rng.random() * 6.28))
    return mb.build(f"lot_{bbl}", C_BLOCK)


if not KIT:   # the single-block build only; build_city.py reuses the kit above
    for bbl, tiers in by_bbl.items():
        build_lot(bbl, tiers)


def water_tank(mb, base, r):
    legs_h = 3.2
    h = 4.2
    for dx, dy in ((-r * 0.7, -r * 0.7), (r * 0.7, -r * 0.7), (-r * 0.7, r * 0.7), (r * 0.7, r * 0.7)):
        mb.obox(base + Vector((dx - 0.08, dy - 0.08, 0)), (0.16, 0, 0), (0, 0.16, 0), (0, 0, legs_h), "steel")
    mb.obox(base + Vector((-r - 0.1, -r - 0.1, legs_h - 0.15)), (2 * r + 0.2, 0, 0), (0, 2 * r + 0.2, 0), (0, 0, 0.15), "steel")
    seg = 20
    z0, z1 = base.z + legs_h, base.z + legs_h + h
    ring = [(base.x + r * math.cos(2 * math.pi * i / seg), base.y + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]
    for i in range(seg):
        a, b = V2(ring[i]), V2(ring[(i + 1) % seg])
        L = (b - a).length
        mb.quad_sz(a, (b - a) / L, 0, L, z0, z1, "tank_wood")
    for k in range(3):   # hoops
        zz = z0 + 0.6 + k * 1.4
        for i in range(seg):
            a, b = V2(ring[i]), V2(ring[(i + 1) % seg])
            L = (b - a).length
            nrm = Vector(((b - a).y, -(b - a).x)).normalized()
            mb.quad_sz(a, (b - a) / L, 0, L, zz, zz + 0.06, "steel", off=0.03, n=nrm)
    apex = Vector((base.x, base.y, z1 + 1.3))
    for i in range(seg):
        a, b = ring[i], ring[(i + 1) % seg]
        mb.poly([(a[0] * 1.06 - base.x * 0.06, a[1] * 1.06 - base.y * 0.06, z1),
                 (b[0] * 1.06 - base.x * 0.06, b[1] * 1.06 - base.y * 0.06, z1), apex], "tank_wood")


if not KIT:   # the single-block build only; build_city.py reuses the kit above
    mb = MB()
    for base, r in TANKS:
        water_tank(mb, base, r)
    if TANKS:
        mb.build("water_tanks", C_BLOCK)

# ---------------------------------------------------------------- context blocks (cheap)


def cheap_building(mb, b):
    ring = ccw(b["ring"])
    z0 = 0.0 if b["base"] <= 0.01 else b["base"] + KERB_H
    z1 = b["height"] + KERB_H
    if z1 - z0 < 0.5:
        return
    style = style_of(b["cls"], b["year"], b["floors"])
    wall = wall_mat(style, b["bbl"])
    fh = (b["height"] / max(1, b["floors"]))
    for i in range(len(ring)):
        a, bb = V2(ring[i]), V2(ring[(i + 1) % len(ring)])
        L = (bb - a).length
        if L < 0.3:
            continue
        t = (bb - a) / L
        n = Vector((t.y, -t.x))
        if L < 3.0:
            mb.quad_sz(a, t, 0, L, z0, z1 + 0.8, wall)
            continue
        # flush windows: wall pieces + dark glass, one quad set per floor
        nb = max(1, round(L / (3.0 if style != "office" else 1.6)))
        bay = L / nb
        holes = []
        z = z0 + (fh if z0 == 0 else 0)
        while z < z1 - 0.8:
            for k in range(nb):
                c = (k + 0.5) * bay
                w = min(1.3 if style != "office" else 1.4, bay - 0.4)
                holes.append((c - w / 2, c + w / 2, z + 0.85, min(z + fh - 0.45, z + 2.6)))
            z += fh
        # wall_with_openings works band-by-band, so do it floor by floor
        z = z0
        if z0 == 0:
            gnd = [(0.6, L - 0.6, 0.6, min(fh - 0.6, 3.2))] if style in ("retail", "office") or b["floors"] <= 2 else []
            wall_with_openings(mb, a, t, L, 0, fh, gnd, wall)
            for (s0, s1, h0, h1) in gnd:
                P = lambda s, zz, d: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, zz))
                mb.poly([P(s0, h0, -0.1), P(s1, h0, -0.1), P(s1, h1, -0.1), P(s0, h1, -0.1)], "shop_in")
                mb.poly([P(s0, h0, 0), P(s0, h0, -0.1), P(s0, h1, -0.1), P(s0, h1, 0)], "paint_black")
                mb.poly([P(s1, h0, -0.1), P(s1, h0, 0), P(s1, h1, 0), P(s1, h1, -0.1)], "paint_black")
                mb.poly([P(s0, h1, -0.1), P(s1, h1, -0.1), P(s1, h1, 0), P(s0, h1, 0)], "paint_black")
            z = fh
        while z < z1 - 1e-3:
            ztop = min(z + fh, z1)
            fl = [h for h in holes if z <= h[2] < ztop]
            wall_with_openings(mb, a, t, L, z, ztop, fl, wall)
            for (s0, s1, h0, h1) in fl:
                P = lambda s, zz, d: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, zz))
                mb.poly([P(s0, h0, -0.12), P(s1, h0, -0.12), P(s1, h1, -0.12), P(s0, h1, -0.12)], "glass_dark")
                mb.poly([P(s0, h0, 0), P(s0, h0, -0.12), P(s0, h1, -0.12), P(s0, h1, 0)], "limestone" if style == "prewar" else wall)
                mb.poly([P(s1, h0, -0.12), P(s1, h0, 0), P(s1, h1, 0), P(s1, h1, -0.12)], "limestone" if style == "prewar" else wall)
                mb.poly([P(s0, h0, 0), P(s1, h0, 0), P(s1, h0, -0.12), P(s0, h0, -0.12)], "limestone" if style == "prewar" else wall)
                mb.poly([P(s0, h1, -0.12), P(s1, h1, -0.12), P(s1, h1, 0), P(s0, h1, 0)], "limestone" if style == "prewar" else wall)
            z = ztop
        mb.quad_sz(a, t, 0, L, z1, z1 + 0.8, wall)
        if style == "prewar":
            P = lambda s, zz, d=0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, zz))
            mb.obox(P(-0.3, z1 + 0.5, 0), Vector((t.x, t.y, 0)) * (L + 0.6), Vector((n.x, n.y, 0)) * 0.6, (0, 0, 0.3), "paint_black")
    mb.poly([(x, y, z1 + 0.05) for x, y in ring], "roof")


if not KIT:   # the single-block build only; build_city.py reuses the kit above
    ctx_mb = MB()
    for cb in DATA["context"]:
        for b in cb["buildings"]:
            cheap_building(ctx_mb, b)
    ctx_mb.build("context_buildings", C_CTX)

    # ---------------------------------------------------------------- ground
    g = MB()
    R = 300
    g.poly([(-R, -R, 0), (R, -R, 0), (R, R, 0), (-R, R, 0)], "asphalt")


def sidewalk(mb, ring_pts):
    h = simplify(ccw(hull(ring_pts)))
    if len(h) < 3:
        return None
    o = offset(h, SIDEWALK_W)
    prism(mb, o, 0.0, KERB_H, "kerb", top="sidewalk")
    return o


if not KIT:   # the single-block build only; build_city.py reuses the kit above
    gb = MB()   # the block's own sidewalk, separate so a test can repeat the block
    SW_OURS = sidewalk(gb, block_pts)
    gb.build("block_ground", C_GROUND)
    for cb in DATA["context"]:
        pts = [p for b in cb["buildings"] for p in b["ring"]]
        if len(pts) >= 3:
            sidewalk(g, pts)

    # road markings around our block: centre lines and zebra crossings
    H = BLOCK_HULL
    half = 12.3 / 2
    for i in range(len(H)):
        a, b = V2(H[i]), V2(H[(i + 1) % len(H)])
        L = (b - a).length
        t = (b - a) / L
        n = Vector((t.y, -t.x))
        c0 = a + n * half
        # dashed? no: a double yellow line, stopping short of the crossings
        for off in (-0.12, 0.12):
            p0 = c0 + n * off + t * 6.0
            p1 = c0 + n * off + t * (L - 6.0)
            q = n * 0.05
            g.poly([(p0 - q).to_3d() + Vector((0, 0, 0.01)), (p1 - q).to_3d() + Vector((0, 0, 0.01)),
                    (p1 + q).to_3d() + Vector((0, 0, 0.01)), (p0 + q).to_3d() + Vector((0, 0, 0.01))], "line_yellow")
        # zebra crossing across this street, near each end of the block
        for s in (2.2, L - 4.4):
            for k in range(10):
                d0 = SIDEWALK_W + 0.2 + k * 0.75
                if d0 + 0.45 > 12.3 - SIDEWALK_W:
                    break
                p = a + t * s + n * d0
                g.poly([(p).to_3d() + Vector((0, 0, 0.012)), (p + t * 2.2).to_3d() + Vector((0, 0, 0.012)),
                        (p + t * 2.2 + n * 0.45).to_3d() + Vector((0, 0, 0.012)), (p + n * 0.45).to_3d() + Vector((0, 0, 0.012))], "line_white")
        # stop line
    g.build("ground", C_GROUND)

# ---------------------------------------------------------------- props
PROPS = os.path.join(ASSETS, "props")


def load_prop(name, keep=None, scale=1.0):
    """Import a Poly Haven glTF once, join it into one hidden template mesh object."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f"{PROPS}/{name}/{name}.gltf")
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH" and (keep is None or keep(o.name))]
    for o in new:
        if o not in meshes:
            bpy.data.objects.remove(o)
    for o in meshes:
        o.data.transform(o.matrix_world)  # bake transform
        o.matrix_world = o.matrix_world.Identity(4)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    ob.name = f"tpl_{name}"
    if scale != 1.0:
        ob.data.transform(__import__("mathutils").Matrix.Scale(scale, 4))
    for c in ob.users_collection:
        c.objects.unlink(ob)
    return ob


def thin_tree(ob, keep=0.045, grow=3.1, branch_ratio=0.25):
    """2M-triangle tree -> street-tree budget: keep a tenth of the leaves, enlarged; decimate wood."""
    me = ob.data
    leaf_idx = [i for i, m in enumerate(me.materials) if "leaves" in m.name]
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.faces.ensure_lookup_table()
    leaf_faces = {f for f in bm.faces if f.material_index in leaf_idx}
    seen, kill = set(), []
    r = random.Random(4)
    for f in list(leaf_faces):
        if f in seen:
            continue
        isl, stack = [], [f]
        seen.add(f)
        while stack:
            x = stack.pop()
            isl.append(x)
            for e in x.edges:
                for y in e.link_faces:
                    if y not in seen and y in leaf_faces:
                        seen.add(y)
                        stack.append(y)
        if r.random() < keep:
            c = sum((v.co for x in isl for v in x.verts), Vector()) / sum(len(x.verts) for x in isl)
            for v in {v for x in isl for v in x.verts}:
                v.co = c + (v.co - c) * grow
        else:
            kill.extend(isl)
    bmesh.ops.delete(bm, geom=list(set(kill)), context="FACES")
    bm.to_mesh(me)
    bm.free()
    mod = ob.modifiers.new("dec", "DECIMATE")
    mod.ratio = 0.3
    scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.object.modifier_apply(modifier="dec")
    scene.collection.objects.unlink(ob)


tpl = {
    "lamp": load_prop("street_lamp_01", scale=1.55),
    "hydrant": load_prop("fire_hydrant", keep=lambda n: "aged" in n),
    "can": load_prop("metal_trash_can", keep=lambda n: "rust" not in n),
    "ac": load_prop("exterior_aircon_unit", keep=lambda n: "rusted" not in n),
    "manhole": load_prop("water_manhole_cover"),
    "tree": load_prop("tree_small_02", scale=1.45),
    "bag": load_prop("trashbag"),
    "box": load_prop("utility_box_01"),
}
thin_tree(tpl["tree"])
print("tree tris", sum(len(p.vertices) - 2 for p in tpl["tree"].data.polygons))


def put(kind, loc, rot_z=0.0, s=1.0):
    ob = bpy.data.objects.new(f"{kind}", tpl[kind].data)
    ob.location = loc
    ob.rotation_euler = (0, 0, rot_z)
    ob.scale = (s, s, s)
    C_PROPS.objects.link(ob)
    return ob


if not KIT:   # the single-block build only; build_city.py reuses the kit above
    # street furniture along our block's sidewalks (and the one across each street)
    pits = MB()
    H = BLOCK_HULL
    for i in range(len(H)):
        a, b = V2(H[i]), V2(H[(i + 1) % len(H)])
        L = (b - a).length
        t = (b - a) / L
        n = Vector((t.y, -t.x))
        face_ang = math.atan2(n.y, n.x)
        for side, base, nn in ((0, a, n), (1, a + n * 12.3, -n)):
            kerb = SIDEWALK_W - 0.55
            s = 4.5
            k = 0
            while s < L - 3.5:
                p = base + t * s + nn * kerb
                loc = Vector((p.x, p.y, KERB_H))
                if k % 3 == 0:
                    put("lamp", loc, math.atan2(-nn.y, -nn.x) + math.pi / 2)
                else:
                    # tree pit with a tree
                    q = base + t * s + nn * (kerb - 0.15)
                    pits.obox((q.x - 0.6, q.y - 0.6, KERB_H + 0.003), (1.2, 0, 0), (0, 1.2, 0), (0, 0, 0.01), "soil")
                    pits.obox((q.x - 0.65, q.y - 0.65, KERB_H), (1.3, 0, 0), (0, 0.05, 0), (0, 0, 0.03), "grate")
                    put("tree", Vector((q.x, q.y, KERB_H)), rng.random() * 6.28, 0.85 + rng.random() * 0.3)
                s += 7.5
                k += 1
            # hydrant and a can near the corners
            p = base + t * 2.0 + nn * (kerb + 0.1)
            put("hydrant", Vector((p.x, p.y, KERB_H)), face_ang)
            p = base + t * (L - 2.2) + nn * (kerb + 0.05)
            put("can", Vector((p.x, p.y, KERB_H)), rng.random() * 6.28)
            if side == 0 and i % 2 == 0:
                for j in range(3):
                    p = base + t * (L * 0.55 + j * 0.45) + nn * (0.5 + rng.random() * 0.3)
                    put("bag", Vector((p.x, p.y, KERB_H)), rng.random() * 6.28)
                p = base + t * (L * 0.3) + nn * (kerb + 0.15)
                put("box", Vector((p.x, p.y, KERB_H)), face_ang)
        # a manhole in the middle of the street
        p = a + t * (L * 0.5) + n * 6.15
        put("manhole", Vector((p.x, p.y, 0.0)))
    pits.build("tree_pits", C_PROPS)

    for loc, ang in AC_SPOTS:
        put("ac", loc + Vector((0, 0, -0.5)), ang - math.pi / 2)
    for loc, ang in ROOF_UNITS:
        for k in range(3):
            put("ac", loc + Vector((k * 1.1, 0, 0)), ang, 1.6)

# ---------------------------------------------------------------- fire escapes (procedural)
def fire_escapes(fe, escapes):
    for (a, t, n, L, fh, floors) in escapes:
        T, N = Vector((t.x, t.y, 0)), Vector((n.x, n.y, 0))
        s0 = L * 0.25
        w = min(5.0, L * 0.5)
        P = lambda s, z, d=0: Vector((a.x + t.x * s + n.x * d, a.y + t.y * s + n.y * d, z))
        for f in range(1, floors):
            z = KERB_H + f * fh + 0.05
            fe.obox(P(s0, z, 0), T * w, N * 1.2, Vector((0, 0, 0.06)), "frame_black")                  # platform
            fe.obox(P(s0, z + 0.95, 1.15), T * w, N * 0.05, Vector((0, 0, 0.05)), "frame_black")       # top rail
            fe.obox(P(s0, z + 0.95, 0), N * 1.2, T * 0.05, Vector((0, 0, 0.05)), "frame_black")
            fe.obox(P(s0 + w - 0.05, z + 0.95, 0), N * 1.2, T * 0.05, Vector((0, 0, 0.05)), "frame_black")
            k = 0.0
            while k <= w:   # balusters
                fe.obox(P(s0 + k, z, 1.15), T * 0.025, N * 0.025, Vector((0, 0, 0.95)), "frame_black")
                k += 0.12
            if f < floors - 1:   # stair to the next platform
                zz = z + fh
                seg = 10
                for j in range(seg):
                    ss = s0 + 0.3 + j * (w - 1.0) / seg
                    fe.obox(P(ss, z + (j + 0.5) * fh / seg, 0.25), T * 0.22, N * 0.7, Vector((0, 0, 0.04)), "frame_black")
                for dd in (0.22, 0.98):
                    p0 = P(s0 + 0.3, z, dd); p1 = P(s0 + w - 0.7, zz, dd)
                    fe.poly([p0, p1, p1 + Vector((0, 0, 0.1)), p0 + Vector((0, 0, 0.1))], "frame_black")
                    fe.poly([p0 + Vector((0, 0, 0.1)), p1 + Vector((0, 0, 0.1)), p1, p0], "frame_black")


if not KIT and FIRE_ESCAPES:
    fe = MB()
    fire_escapes(fe, FIRE_ESCAPES)
    fe.build("fire_escapes", C_BLOCK)

if not KIT:   # the single-block build only; build_city.py reuses the kit above
    # ---------------------------------------------------------------- export
    for o in list(bpy.data.objects):
        if o.name.startswith("tpl_"):
            bpy.data.objects.remove(o)
    out = os.path.join(ASSETS, "block.glb")
    bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_apply=True,
                              export_tangents=True, export_cameras=False, export_lights=False,
                              export_yup=True, export_image_format="JPEG", export_jpeg_quality=88)
    uniq = {o.data.name: sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH"}
    drawn = sum(uniq[o.data.name] for o in bpy.data.objects if o.type == "MESH")
    for k, v in sorted(uniq.items(), key=lambda kv: -kv[1])[:8]:
        print(f"MESH {k}: {v} tris")
    print(f"EXPORTED {out}  objects={len(bpy.data.objects)}  unique tris={sum(uniq.values())}  drawn tris={drawn}")

    # ---------------------------------------------------------------- optional Cycles reference shots
    if RENDER:
        import math as _m
        world = bpy.data.worlds.new("sky")
        scene.world = world
        world.use_nodes = True
        sky = world.node_tree.nodes.new("ShaderNodeTexSky")
        sky.sky_type = "MULTIPLE_SCATTERING" if hasattr(sky, "sky_type") and "MULTIPLE_SCATTERING" in [i.identifier for i in sky.bl_rna.properties["sky_type"].enum_items] else sky.sky_type
        az = _m.radians(SHOTS["sun"]["azimuth_deg"]); el = _m.radians(SHOTS["sun"]["elevation_deg"])
        sky.sun_elevation = el
        sky.sun_rotation = _m.pi / 2 - az
        world.node_tree.links.new(sky.outputs["Color"], world.node_tree.nodes["Background"].inputs["Color"])
        world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.35
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = int(os.environ.get("SAMPLES", "48"))
        scene.cycles.use_denoising = True
        scene.render.resolution_x, scene.render.resolution_y = 1280, 720
        scene.view_settings.view_transform = "AgX"
        cam_data = bpy.data.cameras.new("cam")
        cam = bpy.data.objects.new("cam", cam_data)
        scene.collection.objects.link(cam)
        scene.camera = cam
        os.makedirs(os.path.join(ROOT, "shots"), exist_ok=True)
        scene.render.resolution_percentage = int(os.environ.get("RES", "100"))
        for sh in SHOTS["shots"]:
            if os.environ.get("SHOT") and os.environ["SHOT"] not in sh["name"]:
                continue
            cam.location = Vector(sh["pos"])
            d = Vector(sh["look"]) - cam.location
            cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
            cam_data.angle = _m.radians(sh.get("fov_deg", 70))
            scene.render.filepath = os.path.join(ROOT, "shots", f"blender_cycles_{sh['name']}.png")
            bpy.ops.render.render(write_still=True)
            print("RENDERED", scene.render.filepath)
