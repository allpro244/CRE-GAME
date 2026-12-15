# Broadway & Wall — whole-city engine test: every block of the city, built in Blender.
#
# Reads assets/city.json (tools/export-city.mjs: the game's own generator, the whole
# city in metres) and builds, for every block, two versions of the same buildings:
#
#   hi_<block>   the street-level kit from build_block.py (recessed windows with a
#                room behind, storefronts, entrances, cornices, roofs, fire escapes)
#   lo_<block>   the cheap version (flush windows), for looking from a distance
#
# plus the ground the map draws (land, sea, streets, sidewalks, parks, beach,
# crossings, centre lines) and street props (the generator's own trees; lamps
# along the curbs). Exports assets/city.glb for both engines, which switch hi/lo
# by distance.
#
#   blender -b --python blender/build_city.py                  # whole city
#   BLOCKS=40 blender -b --python blender/build_city.py        # first 40 blocks (a quick check)
#
# Coordinates: Blender's, z up, metres; x east, y north.
import os, sys, json, math, time

HERE = os.path.dirname(os.path.abspath(__file__))
os.environ["KIT"] = "1"
KIT_PATH = os.path.join(HERE, "build_block.py")
K = {"__file__": KIT_PATH, "__name__": "kit"}
exec(compile(open(KIT_PATH).read(), KIT_PATH, "exec"), K)   # materials, mesh builder, facade kit, prop templates

import bpy
from mathutils import Vector

ROOT, ASSETS = K["ROOT"], K["ASSETS"]
MB, V2, ccw, hull, simplify, offset, inside, prism = (K[n] for n in ("MB", "V2", "ccw", "hull", "simplify", "offset", "inside", "prism"))
flat, MATS, KERB_H, scene, rng = K["flat"], K["MATS"], K["KERB_H"], K["scene"], K["rng"]
C = json.load(open(os.path.join(ASSETS, "city.json")))
LIMIT = int(os.environ.get("BLOCKS", "0"))
t_start = time.time()

# ground materials the single block did not need (colours read off the 2D map's style.ts)
def hexrgb(h):
    h = h.lstrip("#")
    return tuple((int(h[i:i + 2], 16) / 255.0) ** 2.2 for i in (0, 2, 4))

MATS.update({
    "water": flat("water", hexrgb("#3d6f86"), rough=0.08),
    "shallows": flat("shallows", hexrgb("#5d99ad"), rough=0.12),
    "grass": flat("grass", hexrgb("#5b7a45"), rough=0.95, scale=4.0),
    "sand": flat("sand", hexrgb("#cdbb92"), rough=0.95),
    "marsh": flat("marsh", hexrgb("#6a8a6e"), rough=0.95),
    "rock": flat("rock", hexrgb("#8a8680"), rough=0.9),
    "alley": flat("alley", hexrgb("#6d6b66"), rough=0.85),
    "path": flat("path", hexrgb("#c9bfa6"), rough=0.9),
})

def coll(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c

C_HI, C_LO, C_GROUND, C_PROPS = coll("city_hi"), coll("city_lo"), coll("city_ground"), coll("city_props")
K["C_BLOCK"] = C_HI     # the kit puts its lots and signs here
K["C_PROPS"] = C_PROPS

# ------------------------------------------------------------------ buildings, block by block
blocks = {}
for pc in C["parcels"]:
    blocks.setdefault(pc["block"], {"parcels": [], "buildings": []})["parcels"].append(pc)
for b in C["buildings"]:
    k = str(b["bbl"])[:6]
    if k in blocks:
        blocks[k]["buildings"].append(b)
# buildings with no lot (the generator's civic and landmark pieces) go with the nearest block
def centroid(pts):
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
bc = {k: centroid([p for pc in v["parcels"] for p in pc["ring"]]) for k, v in blocks.items()}
for b in C["buildings"]:
    if not str(b["bbl"]):
        c = centroid(b["ring"])
        k = min(bc, key=lambda kk: (bc[kk][0] - c[0]) ** 2 + (bc[kk][1] - c[1]) ** 2)
        blocks[k].setdefault("deco", []).append(dict(b, bbl="0"))
order = sorted(blocks)
if LIMIT:
    # the blocks nearest the centre, so a quick check is a real neighbourhood
    def dist(k):
        pts = [p for pc in blocks[k]["parcels"] for p in pc["ring"]]
        return math.hypot(sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
    order = sorted(order, key=dist)[:LIMIT]


def join(objs, name, collection):
    objs = [o for o in objs if o is not None]
    if not objs:
        return None
    for o in objs:
        if o.name not in collection.objects:
            for c in list(o.users_collection):
                c.objects.unlink(o)
            collection.objects.link(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    # the joined mesh keeps the active object's transform (a shop sign is turned 90°):
    # bake it, so the mesh is in world coordinates before it is recentred
    ob.data.transform(ob.matrix_world)
    ob.matrix_world = ob.matrix_world.Identity(4)
    ob.name = name
    ob.data.name = name
    weld(ob)
    recentre(ob)
    return ob


def recentre(ob):
    """Put the object's origin at the centre of its bounds. The kit builds in world
    coordinates, so every block would otherwise sit at the city's origin, and an
    engine that measures detail distance from the origin would measure nonsense."""
    from mathutils import Matrix
    vs = [v.co for v in ob.data.vertices]
    if not vs:
        return ob
    lo = Vector((min(v.x for v in vs), min(v.y for v in vs), min(v.z for v in vs)))
    hi = Vector((max(v.x for v in vs), max(v.y for v in vs), max(v.z for v in vs)))
    c = (lo + hi) / 2
    ob.data.transform(Matrix.Translation(-c))
    ob.location = c
    return ob


def weld(ob):
    """Merge coincident vertices: the kit emits every quad with its own corners, and
    coplanar neighbours (wall pieces between windows) then share them in the file."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.002)
    bm.to_mesh(ob.data)
    bm.free()


n_lots = 0
for bi, key in enumerate(order):
    blk = blocks[key]
    pts = [p for pc in blk["parcels"] for p in pc["ring"]]
    if len(pts) < 3 or not blk["buildings"]:
        continue
    # rebind the kit's per-block globals: the street-ward test and the corner test read these
    K["BLOCK_HULL"] = simplify(ccw(hull(pts)))
    K["PARCEL_OF"] = {pc["bbl"]: ccw(pc["ring"]) for pc in blk["parcels"]}
    K["ADDR"] = {pc["bbl"]: pc["address"] or "1" for pc in blk["parcels"]}
    for name in ("AC_SPOTS", "TANKS", "ROOF_UNITS", "FIRE_ESCAPES"):
        K[name].clear()
    by_bbl = {}
    for b in blk["buildings"]:
        b = dict(b, bbl=str(b["bbl"]))
        by_bbl.setdefault(b["bbl"], []).append(b)
    before = set(C_HI.objects)
    for bbl, tiers in by_bbl.items():
        if bbl in K["ADDR"]:
            K["build_lot"](bbl, tiers)
            n_lots += 1
    extra = MB()
    for b in blk.get("deco", []):
        K["cheap_building"](extra, b)
    for base, r in K["TANKS"]:
        K["water_tank"](extra, base, r)
    K["fire_escapes"](extra, K["FIRE_ESCAPES"])
    if extra.polys:
        extra.build(f"extra_{key}", C_HI)
    for loc, ang in K["AC_SPOTS"]:
        K["put"]("ac", loc + Vector((0, 0, -0.5)), ang - math.pi / 2)
    for loc, ang in K["ROOF_UNITS"]:
        for k in range(3):
            K["put"]("ac", loc + Vector((k * 1.1, 0, 0)), ang, 1.6)
    new = [o for o in C_HI.objects if o not in before]
    join(new, f"hi_{key}", C_HI)
    lo = MB()
    for b in blk["buildings"] + blk.get("deco", []):
        K["cheap_building"](lo, dict(b, bbl=str(b["bbl"]) or "0"))
    if lo.polys:
        recentre(weld(lo.build(f"lo_{key}", C_LO)) or bpy.data.objects[f"lo_{key}"])
    if bi % 20 == 0:
        print(f"CITY block {bi + 1}/{len(order)}  lots {n_lots}  {time.time() - t_start:.0f} s", flush=True)

# ------------------------------------------------------------------ ground
G = C["ground"]
from mathutils.geometry import tessellate_polygon

def area2(r):
    return sum(r[i][0] * r[(i + 1) % len(r)][1] - r[(i + 1) % len(r)][0] * r[i][1] for i in range(len(r))) / 2

def ground(kinds, mat, z, name, z1=None, wall=None):
    """Flat ground polygons (with their holes) at z; with z1, a raised slab with kerb walls."""
    mb = MB()
    top = z if z1 is None else z1
    for k in kinds:
        for rings in G.get(k, []):
            rings = [r for r in rings if len(r) >= 3]
            if not rings:
                continue
            pts = [Vector((x, y, top)) for r in rings for x, y in r]
            for tri in tessellate_polygon([[Vector((x, y, top)) for x, y in r] for r in rings]):
                a, b, c = (pts[i] for i in tri)
                if (b - a).cross(c - a).z < 0:
                    a, c = c, a
                mb.poly([a, b, c], mat)
            if z1 is not None:
                for j, r in enumerate(rings):
                    outer = j == 0
                    r = r if (area2(r) > 0) == outer else list(reversed(r))   # walls face out of the slab
                    for i in range(len(r)):
                        p, q = r[i], r[(i + 1) % len(r)]
                        mb.poly([(p[0], p[1], z), (q[0], q[1], z), (q[0], q[1], z1), (p[0], p[1], z1)], wall or mat)
    if mb.polys:
        mb.build(name, C_GROUND)

E = C["source"]["extent"]
sea = MB()
R = 2600
sea.poly([(-R, -R, -0.7), (R, -R, -0.7), (R, R, -0.7), (-R, R, -0.7)], "water")
sea.build("ground_sea", C_GROUND)
ground(["shallows"], "shallows", -0.45, "ground_shallows")
ground(["land"], "kerb", 0.0, "ground_land")
ground(["beach"], "sand", 0.02, "ground_beach")
ground(["marsh"], "marsh", 0.02, "ground_marsh")
ground(["rock"], "rock", 0.03, "ground_rock")
ground(["pavement"], "asphalt", 0.04, "ground_streets")
ground(["alley"], "alley", 0.05, "ground_alleys")
ground(["block"], "kerb", 0.0, "ground_blocks", z1=KERB_H - 0.01)
# paved land, esplanade and aprons lie UNDER the streets (the 2D map draws them first):
# paveland alone covers 92% of the land, so raising it buried every road
ground(["paveland", "esplanade", "apron"], "sidewalk", 0.01, "ground_paved")
ground(["sidewalk"], "sidewalk", 0.0, "ground_sidewalks", z1=KERB_H, wall="kerb")
ground(["park"], "grass", 0.0, "ground_parks", z1=KERB_H + 0.02, wall="kerb")
ground(["seawall"], "precast", -0.7, "ground_seawall", z1=0.5)


def strip(mb, line, w, mat, z, dash=None):
    """A flat strip along a polyline, width w; dash = (on, off) in metres."""
    for i in range(len(line) - 1):
        a, b = V2(line[i]), V2(line[i + 1])
        L = (b - a).length
        if L < 1e-3:
            continue
        t = (b - a) / L
        n = Vector((-t.y, t.x)) * (w / 2)
        segs = [(0, L)]
        if dash:
            segs, s = [], 0.0
            while s < L:
                segs.append((s, min(L, s + dash[0])))
                s += dash[0] + dash[1]
        for s0, s1 in segs:
            p, q = a + t * s0, a + t * s1
            mb.poly([(p - n).to_3d() + Vector((0, 0, z)), (q - n).to_3d() + Vector((0, 0, z)),
                     (q + n).to_3d() + Vector((0, 0, z)), (p + n).to_3d() + Vector((0, 0, z))], mat)

marks = MB()
for line in G.get("centerline1", []):
    strip(marks, line, 0.15, "line_white", 0.06, dash=(3.0, 4.2))
for line in G.get("zebra", []):
    strip(marks, line, 3.0, "line_white", 0.065, dash=(0.6, 0.66))
for line in G.get("parkpath", []):
    strip(marks, line, 2.2, "path", KERB_H + 0.03)
marks.build("ground_markings", C_GROUND)

# ------------------------------------------------------------------ props: the generator's trees, lamps along the curbs
for x, y in C["points"].get("tree", []):
    K["put"]("tree", Vector((x, y, KERB_H)), rng.random() * 6.28, 0.85 + rng.random() * 0.3)
cent = [(sum(p[0] for p in pc["ring"]) / len(pc["ring"]), sum(p[1] for p in pc["ring"]) / len(pc["ring"])) for pc in C["parcels"]]
cell = {}
for c in cent:
    cell.setdefault((int(c[0] // 50), int(c[1] // 50)), []).append(c)
def near_lot(p):
    best, bd = None, 1e18
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for c in cell.get((int(p.x // 50) + dx, int(p.y // 50) + dy), []):
                d = (c[0] - p.x) ** 2 + (c[1] - p.y) ** 2
                if d < bd:
                    best, bd = c, d
    return best
n_lamps = 0
for line in G.get("curb", []):
    acc = 12.0
    for i in range(len(line) - 1):
        a, b = V2(line[i]), V2(line[i + 1])
        L = (b - a).length
        if L < 1e-3:
            continue
        t = (b - a) / L
        n = Vector((-t.y, t.x))
        s = acc
        while s < L:
            p = a + t * s
            c = near_lot(p)
            side = n if c is None or (Vector(c) - p).dot(n) > 0 else -n   # the sidewalk is on the lots' side
            q = p + side * 0.55
            K["put"]("lamp", Vector((q.x, q.y, KERB_H)), math.atan2(-side.y, -side.x) + math.pi / 2)
            n_lamps += 1
            s += 24.0
        acc = s - L

# ------------------------------------------------------------------ export
for o in list(bpy.data.objects):
    if o.name.startswith("tpl_"):
        bpy.data.objects.remove(o)
out = os.path.join(ASSETS, "city.glb")
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", export_apply=True,
                          export_tangents=False, export_cameras=False, export_lights=False,
                          export_yup=True, export_image_format="JPEG", export_jpeg_quality=88)
tris = lambda prefix: sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.data.objects if o.type == "MESH" and o.name.startswith(prefix))
print(f"CITY lots {n_lots}  blocks {len(order)}  lamps {n_lamps}  trees {len(C['points'].get('tree', []))}")
print(f"CITY tris: hi {tris('hi_') / 1e6:.2f} M  lo {tris('lo_') / 1e6:.2f} M  ground {tris('ground_') / 1e6:.2f} M")
print(f"CITY EXPORTED {out}  {os.path.getsize(out) / 1e6:.0f} MB  objects {len(bpy.data.objects)}  {time.time() - t_start:.0f} s")
