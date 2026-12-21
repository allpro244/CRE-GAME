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


# Madison. X spans one fitted bay, Z is in metres. The two leaves stop
# either side of the rolled centre cap. Folded pans shed water outwards.
# The blades start clear of the slab nosing (-120 to +180 mm).
def pan(x, w, rows):
    # Extrude just the folded outline. Keep the back flat, with a
    # single polygon on each end, even on the louvered face.
    low, high = rows[0], rows[-1]
    outline = [(-low[1],low[0],low[3])] + [(-d,z,c) for z,_,d,c in rows]
    outline.append((-high[1],high[0],high[3]))
    start, n = len(verts), len(outline)
    for end in [x-w,x+w]:
        verts.extend((end,y,z) for y,z,_ in outline)
    for j,(_,_,shade) in enumerate(outline):
        a,b = start+(j-1)%n,start+j
        faces.append((a,b,b+n,a+n))
        finish.append((shade,)*3)
    faces.extend([tuple(reversed(range(start,start+n))),tuple(range(start+n,start+2*n))])
    finish.extend([(.55,)*3]*2)


for side in [-1, 1]:
    x = .244*side
    folds = [(.186,.008,.061,.36)]
    for z in (.225,.308,.391):
        folds.extend([(z,.008,.121,.29),(z+.022,.008,.121,.81),(z+.072,.008,.066,.72)])
    pan(x,.226,folds+[(.48,.008,.188,.34),(.522,.008,.188,.98),(.555,.008,.048,.84)])
    pan(x,.226,[(3.176,.008,.124,.31),(3.234,.008,.124,.86),
                (3.251,.008,.052,.39),(3.422,.008,.052,.48)])
emit('PWInfill')

# On the aluminium version, a shallow fixed sunshade. Two hollow blades
# and three cantilever brackets leave daylight between wall and leading edge.
for x in [-.436,0,.436]:
    pan(x,.009,[(3.17,.035,.205,.48),(3.246,.035,.622,.76),(3.29,.035,.63,.91)])
for d in [.17,.412]:
    pan(0,.48,[(3.29,d,d+.226,.36),(3.326,d,d+.226,.93),(3.374,d,d+.012,1)])
emit('PWVisor')

# A raised coping with a shadow break and a hemmed lip above the fascia.
pan(0,.498,[(.451,.008,.156,.42),(.694,.008,.156,.69),
            (.732,.008,.094,.37),(.758,.008,.216,.32),
            (.848,.008,.216,.97),(.858,.008,.202,.91)])
emit('PWCoping')


# Ribbed precast office fronts. A metre-high shaft is stretched between
# lobby and head. The notch down the middle is recessed 180 mm.
mat = mat.copy()
mat.name = 'Honed limestone'
shader = mat.node_tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .68
shader.inputs['Metallic'].default_value = 0
flute = [(-.38,.02),(-.38,-.17),(-.23,-.52),(-.17,-.56),(-.055,-.56),
         (-.042,-.38),(.042,-.38),(.055,-.56),(.17,-.56),(.23,-.52),(.38,-.17),(.38,.02)]
section([(0,flute,.69),(1,flute,.93)])
emit('PWCastFlute')

# Deep horizontal concrete hood for the board-formed family. Its lower
# arris sits just above the recessed 0.75-storey head. Near the wall a
# dark recessed joint separates it from the edge of the floor slab.
pan(0,.496,[(2.69,.01,.18,.53),(2.85,.01,.66,.59),(2.94,.01,.71,.92),
           (3.30,.01,.71,.86),(3.34,.01,.66,1),(3.40,.01,.12,.87)])
emit('PWBeam')

# A folded anodized panel spans from the head below to the sill above.
# It covers the surface of the generic slab nosing, between the fins.
mat = mat.copy()
mat.name = 'Anodized spandrel'
shader = mat.node_tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .39
shader.inputs['Metallic'].default_value = .32
pan(0,.348,[(-.544,.012,.24,.34),(-.46,.012,.24,.87),(-.41,.012,.19,.38),
            (.40,.012,.19,.52),(.47,.012,.235,.34),(.56,.012,.235,1),
            (.62,.012,.067,.88)])
# A plain pressed panel with a raised field and a narrow edge reveal.
pan(0,.314,[(-.39,.184,.201,.36),(-.308,.184,.243,.54),
            (.30,.184,.243,.68),(.38,.184,.201,.77)])
emit('PWCastApron')

# Louvers span the frieze only where the partial floor has room.
folds = [(0,.012,.11,.40)]
for i in range(7):
    z = i/7
    folds.extend([(z+.015,.012,.216,.22),(z+.045,.012,.216,.82),
                  (z+.134,.012,.11,.49)])
pan(0,.352,folds+[(1,.012,.11,.83)])
emit('PWCastVent')

target = Path(__file__).resolve().parents[1]/'assets/kit/office_bays.glb'
bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',
                          export_animations=False,export_yup=True)
