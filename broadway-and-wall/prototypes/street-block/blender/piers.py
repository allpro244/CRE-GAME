"""Generate piers.glb with Blender 5.3.1 -b -P piers.py.
Mount local X along facade, -Y outward, Z from base to 1. Scale only Z
to the uninterrupted shaft height. Godot imports X right/Y up/Z outward.
"""
from pathlib import Path
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name,base,roughness,metallic):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    inputs=m.node_tree.nodes['Principled BSDF'].inputs
    inputs['Base Color'].default_value=(*base,1)
    inputs['Metallic'].default_value=metallic
    inputs['Roughness'].default_value=roughness
    return m

# Linear base colours. Distinct reflective and shadow surfaces keep the
# troughs readable in grazing light without a texture or baked shading.
steel=material('Champagne stainless',(.538,.463,.366),.305,.83)
bronze=material('Recessed bronze',(.103,.087,.069),.475,.67)
stone=material('Warm pale precast',(.525,.50,.455),.78,0)
reveal=material('Recessed reglet',(.055,.052,.048),.8,0)

def extrude(name,half,surfaces,width,projection):
    # Each point is (x, positive depth, incoming edge material index).
    # Trace from centre back around the right side to centre front.
    # Mirror about X without introducing a centre seam on the front.
    coords=[(x,-d) for x,d,m in half]
    coords.extend([(-x,-d) for x,d,m in reversed(half)])
    n=len(coords)
    order=[m for x,d,m in half[1:]]
    indices=order+[half[-1][2]]+list(reversed(order))+[0]
    vertices=[(x,y,z) for z in (0,1) for x,y in coords]
    faces=[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    faces.extend([tuple(range(n)),tuple(reversed(range(n,n*2)))])
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    for m in surfaces: mesh.materials.append(m)
    for poly,slot in zip(mesh.polygons,indices): poly.material_index=slot
    bm=bmesh.new()
    bm.from_mesh(mesh)
    assert all(e.is_manifold for e in bm.edges)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    assert not mesh.validate()
    mesh.calc_loop_triangles()
    assert len(mesh.loop_triangles)<120
    assert all(t.area>1e-9 for t in mesh.loop_triangles)
    assert min(y for x,y,z in vertices)==-projection
    assert max(y for x,y,z in vertices)==0
    assert max(x for x,y,z in vertices)==width/2
    assert min(x for x,y,z in vertices)==-width/2
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    print(name,len(mesh.loop_triangles),'triangles')

# Twin extrusions dressed with broad raised arrises and a narrower flute.
# Return the flanks into a dark central gasket over a common rear web.
extrude('AvenuePier',[
    (.275,0,0),(.275,.066,0),(.247,.087,0),
    (.227,.087,0),(.227,.448,0),(.204,.470,0),
    (.172,.470,0),(.161,.448,0),(.133,.448,0),(.122,.470,0),
    (.092,.470,0),(.073,.448,0),(.073,.14,0),
    (.06,.121,1),(.06,.098,1)
],(steel,bronze),.55,.47)

# Splayed precast nose with matching linear reglets adjacent to each
# chamfer. Dark inserts sit 44 mm behind the face of the precast.
extrude('WafflePier',[
    (.37,0,0),(.37,.291,0),(.271,.390,0),(.247,.40,0),
    (.210,.40,0),(.202,.392,0),(.202,.356,0),(.156,.356,1),
    (.156,.392,0),(.148,.40,0),(.064,.40,0)
],(stone,reveal),.74,.40)

# Park Avenue bronze curtain wall. As on the Seagram Building, a thin
# web casts the shadow while a wide front flange catches raking light.
# Keep the slightly folded flange, inset centre and mounting shoe in
# one extrusion so the full-height shaft uses a single opaque surface.
patinated=material('Satin architectural bronze',(.141,.116,.089),.355,.69)
extrude('ExchangeFin',[
    (.170,0,0),(.170,.054,0),(.148,.072,0),
    (.047,.072,0),(.030,.089,0),(.030,.427,0),
    (.046,.443,0),(.141,.456,0),(.141,.497,0),
    (.118,.520,0),(.077,.520,0),(.068,.509,0)
],(patinated,),.34,.52)

# Avenue. Twin folded aluminum box sections with deep, graphite-lined
# returns. A projecting cheek hides the anchors behind each edge. Broad
# nose planes and the 340 mm central slot carry the rhythm at city scale.
aluminum=material('Brushed light aluminum',(.678,.703,.726),.385,.76)
graphite=material('Graphite channel',(.034,.043,.052),.56,.33)
extrude('AvenueSpine',[
    (.525,0,1),(.525,.146,1),(.410,.190,1),
    (.410,.394,1),(.502,.440,0),(.502,.806,0),
    (.432,.900,0),(.194,.900,0),(.170,.876,0),
    (.170,.723,0),(.213,.701,1),(.213,.364,1),
    (.116,.364,1),(.116,.266,1)
],(aluminum,graphite),1.05,.90)

bpy.ops.export_scene.gltf(filepath=str(Path(__file__).resolve().parents[1] / 'assets/kit/piers.glb'),
                          export_format='GLB',export_animations=False,export_yup=True)
