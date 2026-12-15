# Broadway & Wall -- the job-site kit (world.gd _job_site), built in Blender.
#
#   site_digger    a 30 t tracked excavator: tracks, slewing body and cab, boom, stick and bucket
#   site_trailer   a site office: a 9.8 x 2.6 m box on blocks, windows, a door and steps
#   site_dumpster  a 30-yard roll-off: tapered steel box, ribs, an open top with debris in it
#
# One mesh each, coloured by vertex colour, so world.gd draws them with the cranes' MultiMesh
# material. Frame: Blender's (z up), metres; each faces +y, origin on the ground at its centre.
#
#   blender -b --python blender/site_kit.py        -> assets/kit/site_*.glb
import bpy, bmesh, math, os
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), "assets", "kit")
os.makedirs(OUT, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)


class Part:
    def __init__(self):
        self.bm = bmesh.new()
        self.col = self.bm.loops.layers.color.new("Col")

    def _paint(self, faces, rgba):
        for f in faces:
            for l in f.loops:
                l[self.col] = rgba

    def box(self, c, s, rgba, taper=1.0, rot=None):
        r = bmesh.ops.create_cube(self.bm, size=1.0)
        vs = r["verts"]
        for v in vs:
            k = taper if v.co.z > 0 else 1.0
            v.co = Vector((v.co.x * s[0] * k, v.co.y * s[1] * k, v.co.z * s[2]))
            if rot is not None:
                v.co = rot @ v.co
            v.co += Vector(c)
        self._paint(list({f for v in vs for f in v.link_faces}), rgba)

    def bar(self, a, b, t, rgba, t2=None):
        a = Vector(a); b = Vector(b)
        d = b - a
        L = d.length
        z = d / L
        x = z.cross(Vector((0, 0, 1)))
        if x.length < 1e-3:
            x = Vector((1, 0, 0))
        x.normalize()
        y = z.cross(x)
        rot = Matrix((x, y, z)).transposed()
        self.box((a + b) / 2, (t, t2 or t, L), rgba, rot=rot)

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
        mat = bpy.data.materials.get("site") or bpy.data.materials.new("site")
        me.materials.append(mat)
        for o in bpy.context.scene.objects:
            o.select_set(o == ob)
        bpy.context.view_layer.objects.active = ob
        path = os.path.join(OUT, name + ".glb")
        bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True,
                                  export_vertex_color="ACTIVE", export_all_vertex_colors=True, export_active_vertex_color_when_no_material=True,
                                  export_normals=True, export_materials="PLACEHOLDER", export_yup=True, export_apply=True)
        bpy.data.objects.remove(ob)
        print("SITE wrote", path, len(me.polygons), "faces")


YEL = (0.78, 0.55, 0.06, 1.0)
DK = (0.05, 0.05, 0.05, 1.0)
STEEL = (0.32, 0.33, 0.34, 1.0)
GLASS = (0.06, 0.08, 0.1, 1.0)
WHITE = (0.78, 0.78, 0.74, 1.0)


def digger():
    p = Part()
    for x in (-1.15, 1.15):   # tracks: the shoe belt, the frame inside it
        p.box((x, 0, 0.45), (0.6, 4.4, 0.9), DK)
        p.box((x * 0.8, 0, 0.55), (0.35, 3.4, 0.5), STEEL)
    p.box((0, 0, 1.05), (1.6, 1.6, 0.3), DK)                      # the slewing ring
    p.box((0, -0.3, 1.65), (2.6, 3.0, 0.95), YEL)                # the upper body
    p.box((0, -1.85, 1.7), (2.6, 0.7, 1.05), (0.55, 0.42, 0.08, 1.0))   # the counterweight
    p.box((-0.75, 0.75, 2.75), (0.95, 1.0, 1.3), YEL)            # the cab
    p.box((-0.75, 1.26, 2.8), (0.85, 0.02, 1.0), GLASS)
    p.box((-1.23, 0.75, 2.85), (0.02, 0.85, 0.9), GLASS)
    p.box((0.7, -0.6, 2.25), (0.15, 0.15, 0.5), DK)             # the exhaust
    # boom up and out, the stick down, the bucket curled under
    p.bar((0.35, 0.9, 1.9), (0.35, 3.6, 4.4), 0.45, YEL, 0.6)
    p.bar((0.35, 3.6, 4.4), (0.35, 5.6, 4.6), 0.45, YEL, 0.55)
    p.bar((0.35, 5.6, 4.6), (0.35, 6.3, 1.4), 0.32, YEL, 0.4)
    p.bar((0.35, 1.4, 1.6), (0.35, 3.2, 3.6), 0.14, STEEL)       # the boom ram
    p.box((0.35, 6.3, 0.9), (1.1, 0.9, 0.8), DK, taper=1.15)     # the bucket
    for x in (-0.4, -0.13, 0.13, 0.4):
        p.box((0.35 + x, 6.75, 0.55), (0.08, 0.25, 0.12), STEEL)  # teeth
    p.export("site_digger")


def trailer():
    p = Part()
    L, W, H = 9.8, 2.6, 2.6
    for y in (-3.5, 0.0, 3.5):
        for x in (-0.9, 0.9):
            p.box((x, y, 0.25), (0.4, 0.4, 0.5), (0.4, 0.38, 0.36, 1.0))   # cribbing blocks
    p.box((0, 0, 0.5 + H / 2), (W, L, H), WHITE)
    p.box((0, 0, 0.5 + H + 0.05), (W + 0.06, L + 0.06, 0.1), (0.6, 0.6, 0.58, 1.0))
    for y in (-3.6, -1.4, 2.2, 3.9):
        p.box((W / 2 + 0.01, y, 2.0), (0.02, 1.2, 0.9), GLASS)     # windows on the street side
    p.box((W / 2 + 0.01, 0.6, 1.5), (0.02, 0.9, 2.0), (0.3, 0.32, 0.36, 1.0))   # the door
    for k in range(3):   # the steps and their landing
        p.box((W / 2 + 0.45 + k * 0.28, 0.6, 0.12 + k * 0.17), (0.3, 1.1, 0.24 + k * 0.34), STEEL)
    p.bar((W / 2 + 1.25, 0.05, 0.2), (W / 2 + 0.55, 0.05, 1.5), 0.04, DK)
    p.bar((W / 2 + 1.25, 1.15, 0.2), (W / 2 + 0.55, 1.15, 1.5), 0.04, DK)
    p.box((0, -L / 2 + 0.3, 3.0), (0.8, 0.5, 0.45), (0.55, 0.56, 0.56, 1.0))   # an air conditioner
    p.export("site_trailer")


def dumpster():
    p = Part()
    L, W, H = 6.1, 2.4, 1.5
    C = (0.12, 0.3, 0.5, 1.0)
    p.box((0, 0, 0.12), (W * 0.9, L, 0.24), DK)                  # the rails it rolls on
    p.box((0, 0, 0.3), (W - 0.1, L - 0.1, 0.12), C)             # the floor
    for s in (-1, 1):                                            # the sides, flared out at the top
        p.box((s * (W / 2 - 0.05), 0, 0.3 + H / 2), (0.08, L, H), C)
        for y in (-2.4, -1.2, 0.0, 1.2, 2.4):
            p.box((s * (W / 2 + 0.02), y, 0.3 + H / 2), (0.1, 0.12, H), (0.09, 0.24, 0.42, 1.0))   # ribs
    for s in (-1, 1):
        p.box((0, s * (L / 2 - 0.05), 0.3 + H / 2), (W, 0.08, H), C)
    p.box((0, L / 2 + 0.04, 0.6), (0.5, 0.06, 0.25), DK)        # the hook bar
    # debris: broken board, a door, rubble bags, a pallet
    p.box((0.3, -1.2, 1.2), (1.2, 2.2, 0.6), (0.45, 0.4, 0.34, 1.0))
    p.box((-0.4, 0.8, 1.3), (0.9, 1.8, 0.75), (0.5, 0.36, 0.22, 1.0))
    p.bar((-0.6, -2.4, 1.1), (0.5, 1.9, 1.95), 0.06, (0.55, 0.42, 0.28, 1.0), 0.25)
    p.box((0.5, 2.1, 1.25), (0.9, 0.9, 0.6), (0.8, 0.8, 0.78, 1.0))
    p.export("site_dumpster")


digger()
trailer()
dumpster()
print("SITE done")
