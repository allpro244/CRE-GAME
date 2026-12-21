"""Blender -b -P office_bays.py. X spans one bay, -Y points to the street.
The height of an arcade module is one storey. Oriel heights are in metres.
"""
from pathlib import Path
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
verts, faces, finish = [], [], []
mat = bpy.data.materials.new('Lime aggregate')
mat.use_nodes = True
shader = mat.node_tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .63
attr = mat.node_tree.nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Color'
mat.node_tree.links.new(attr.outputs['Color'], shader.inputs['Base Color'])


def section(rows):
    start = len(verts)
    for i, (z, profile, shade) in enumerate(rows):
        n = len(profile)
        verts.extend((x, y, z) for x, y in profile)
        if i:
            for j in range(n):
                a = start+(i-1)*n+j
                b = start+(i-1)*n+(j+1)%n
                faces.append((a,b,b+n,a+n))
                finish.append((shade,)*3)
    faces.extend([tuple(reversed(range(start,start+n))), tuple(range(len(verts)-n,len(verts)))])
    finish.extend([(rows[0][2],)*3, (rows[-1][2],)*3])


def emit(name):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    assert not mesh.validate()
    mesh.materials.append(mat)
    color=mesh.color_attributes.new(name='Color',type='BYTE_COLOR',domain='CORNER')
    for poly,c in zip(mesh.polygons,finish):
        for i in poly.loop_indices:
            color.data[i].color=(*c,1)
    bm=bmesh.new()
    bm.from_mesh(mesh)
    assert all(e.is_manifold for e in bm.edges)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    mesh.calc_loop_triangles()
    print(name,len(mesh.loop_triangles),'triangles')
    assert len(mesh.loop_triangles)<=800
    bpy.context.collection.objects.link(bpy.data.objects.new(name,mesh))
    verts.clear()
    faces.clear()
    finish.clear()


def pier(w, d):
    return [(-w,.035),(-w,-.11),(-w+.045,-d), (w-.045,-d),(w,-.11),(w,.035)]


# A deep chamfer down each arris, flaring below the lintel. Leave a
# recessed joint where each precast piece seats on the one below.
section([(0,pier(.24,.46),.6), (.012,pier(.24,.46),.49),
         (.017,pier(.25,.53),.72), (.075,pier(.20,.53),.99),
         (.17,pier(.111,.53),.91), (.24,pier(.105,.53),.97),
         (.73,pier(.105,.53),.99), (.82,pier(.117,.53),.96),
         (.94,pier(.25,.53),.94), (.997,pier(.25,.53),.99)])
emit('ArcadePier')

mat = mat.copy()
mat.name = 'Folded metal'
shader = mat.node_tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .36
shader.inputs['Metallic'].default_value = .38


def apron(d):
    return [(-.415,.02),(-.415,-.06),(-.196,d),(.196,d),(.415,-.06),(.415,.02)]


# Folded spandrel and two standing seams, with a drip above and a
# narrower return below. The glass in world.gd folds on the same axes.
section([(-.49,apron(-.69),.49),(-.435,apron(-.715),.94),
         (-.39,apron(-.715),.84),(-.36,apron(-.66),.49),
         (.34,apron(-.66),.74),(.365,apron(-.72),.33),
         (.445,apron(-.72),1),(.49,apron(-.68),.91)])
emit('OrielApron')
for x in [-.195,.195]:
    bar = [(x-.009,-.59),(x-.009,-.685),(x+.009,-.685),(x+.009,-.59)]
    section([(0,bar,.73),(1,bar,.94)])
emit('OrielSeam')

target = Path(__file__).resolve().parents[1]/'assets/kit/office_bays.glb'
bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',
                          export_animations=False,export_yup=True)
