"""Build the Sculpted office roof module with blender -b -P folded_plant.py.
Metres. The mounting origin is on the roof and X follows the long edge.
"""
from pathlib import Path
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
vertices, faces, slots = [], [], []
materials = []
for name, rgb, metal, rough in [
    ('Recess', (.035,.051,.065), .32, .54),
    ('Cool zinc', (.22,.29,.34), .66, .32),
    ('Porcelain alloy', (.60,.63,.64), .48, .29),
    ('Vent blade', (.11,.15,.18), .55, .45),
]:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (*rgb,1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    materials.append(mat)

def panel(x0,x1,y0,y1,low0,low1,high0,high1,slot):
    i = len(vertices)
    for a,b in [(low0,low1),(high0,high1)]:
        vertices.extend([(x0,y0,a),(x1,y0,b),(x1,y1,b),(x0,y1,a)])
    for face in [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        faces.append(tuple(i+j for j in face))
        slots.append(slot)

def box(x,y,z,w,d,h,slot):
    panel(x-w/2,x+w/2,y-d/2,y+d/2,z,z,z+h,z+h,slot)

# An asymmetric ridge over the exhaust plenum. The long faces have
# paired vertical ribs on a 10 m rhythm and recessed louvres between.
box(0,0,0,49.4,15.6,1.0,0)
box(0,0,.84,50.4,16.6,.28,2)
def ridge(x):
    return 10.6 - abs(x-10)*(.16 if x<10 else .32)

for a,b in [(-25,10),(10,25)]:
    za,zb = ridge(a),ridge(b)
    panel(a,b,-8,8,1.12,1.12,za,zb,0)
    panel(a,b,-8.25,8.25,za,zb,za+.58,zb+.58,1)
    panel(a,b,-8.54,8.54,za+.58,zb+.58,za+.82,zb+.82,2)

for side in (-1,1):
    for x in range(-25,26,10):
        for dx in (-.29,.29):
            p = x+dx
            if abs(p)<25:
                box(p,side*8.21,1.12,.18,.47,ridge(p)-1.12,2)
    for j in range(6):
        box(0,side*8.12,1.45+j*.56,50,.29,.14,3)
        box(side*25.08,0,1.45+j*.56,.22,16,.14,3)
    for y in (-7.85,-4,0,4,7.85):
        box(side*25.14,y,1.12,.34,.20,ridge(side*25)-1.12,1)

mesh = bpy.data.meshes.new('FoldedPlant')
mesh.from_pydata(vertices,[],faces)
for mat in materials:
    mesh.materials.append(mat)
for poly, slot in zip(mesh.polygons,slots):
    poly.material_index = slot
mesh.update()
bpy.context.collection.objects.link(bpy.data.objects.new('FoldedPlant',mesh))
target=Path(__file__).resolve().parents[1]/'assets/kit/folded_plant.glb'
bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',export_animations=False,export_yup=True)
