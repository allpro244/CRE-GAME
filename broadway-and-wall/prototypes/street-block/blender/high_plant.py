"""Blender -b --python-exit-code 1 -P blender/high_plant.py

A 40 × 20 m postwar plant screen. All coordinates in metres.
The heavy lower shoulders frame a recessed cooling bank and the central
lift overrun continues the shaft piers. The top outlet is open to the sky.
"""
from pathlib import Path
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
vertices, faces, slots = [], [], []
CAST, GRILLE, CAP = range(3)


def casing(x, y, rows):
    """Stack rectangular profiles with a finish per connecting band."""
    start = len(vertices)
    for i, (z, width, depth, finish) in enumerate(rows):
        vertices.extend((x + sx*width/2, y + sy*depth/2, z)
                        for sx, sy in [(-1,-1),(1,-1),(1,1),(-1,1)])
        if i:
            for k in range(4):
                a, b = start + (i-1)*4 + k, start + (i-1)*4 + (k+1)%4
                faces.append((a,b,b+4,a+4))
                slots.append(finish)
    faces.extend([tuple(reversed(range(start,start+4))), tuple(range(len(vertices)-4,len(vertices)))])
    slots.extend([rows[1][-1], rows[-1][-1]])


casing(0,0,[(0,38,18,None),(.85,38,18,GRILLE),(1.3,40,20,CAST),
            (1.63,40,20,CAST),(1.7,39.8,19.8,CAP)])
# Two separate stepped intake plenums. The joints turn the corners.
for side in [-1,1]:
    x = side*13.2
    casing(x,0,[(1.68,12,16,None),(6.4,12,16,GRILLE),(6.4,12.6,16.6,CAP),
                (7.1,12.6,16.6,CAST),(7.25,12.3,16.3,CAP)])
    for i in range(3):
        z = 2.45+i*1.35
        casing(x,0,[(z,12.02,16.02,None),(z+.19,12.56,16.56,CAP),(z+.32,12.56,16.56,GRILLE)])
    for face in [-1,1]:
        for offset in [-4.9,0,4.9]:
            casing(x+offset,face*8.54,[(1.68,.83,1.36,None),(6.62,.62,1.36,CAST)])
    casing(side*10.6,0,[(7.23,6.1,11.4,None),(10.4,6.1,11.4,GRILLE),
                       (10.4,6.55,11.85,CAP),(10.95,6.55,11.85,CAST)])
# The cast core has recessed long faces. Each pair of fins frames a
# dark slot that remains visible after the small louvres go subpixel.
casing(0,0,[(1.68,14.6,17.4,None),(12.5,14.6,17.4,GRILLE),
            (14.4,12.1,15.5,CAP),(15.3,12.1,15.5,CAST),(15.5,11.8,15.2,CAP)])
for side in [-1,1]:
    for x in [-6,-4.4,0,4.4,6]:
        casing(x,side*9.12,[(1.68,.86,1.54,None),(12.5,.86,1.54,CAST),
                          (14.7,.55,1.54,CAP)])
    for y in [-5,0,5]:
        casing(side*7.44,y,[(7.2,.9,1.18,None),(12.6,.9,1.18,CAST)])
# Exhaust cowl, rolled stainless edge and recessed dark well.
casing(0,0,[(15.48,8.6,10.8,None),(18.8,8.6,10.8,GRILLE),
            (19.65,7.6,9.8,CAP),(20,7.6,9.8,CAP),(20,6.8,9,CAP),(18.95,6.8,9,GRILLE)])
mesh = bpy.data.meshes.new('HighPlant')
mesh.from_pydata(vertices,[],faces)
for name, color, metallic, rough in [('Limestone',(.43,.40,.35),0,.71),
                                     ('Vent',(.042,.058,.071),.43,.52),
                                     ('Zinc',(.26,.295,.32),.72,.31)]:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    p = mat.node_tree.nodes['Principled BSDF'].inputs
    p['Base Color'].default_value = (*color,1)
    p['Metallic'].default_value = metallic
    p['Roughness'].default_value = rough
    mesh.materials.append(mat)
for poly, slot in zip(mesh.polygons,slots):
    poly.material_index = slot
bm = bmesh.new()
bm.from_mesh(mesh)
assert all(edge.is_manifold for edge in bm.edges)
bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
bm.to_mesh(mesh)
bm.free()
assert not mesh.validate()
mesh.calc_loop_triangles()
print('HighPlant',len(mesh.loop_triangles),'triangles')
assert len(mesh.loop_triangles) <= 800
bpy.context.collection.objects.link(bpy.data.objects.new('HighPlant',mesh))
target = Path(__file__).resolve().parents[1]/'assets/kit/high_plant.glb'
bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',export_animations=False,export_yup=True)
