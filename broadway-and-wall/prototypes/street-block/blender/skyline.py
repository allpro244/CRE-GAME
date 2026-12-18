"""Blender -b -t 2 -P skyline.py
Two original roof silhouettes with a common 20 m square mounting envelope.
Coordinates in Blender metres, Z up. glTF exports Y up, origin at roof centre.
"""
from pathlib import Path
from math import pi, cos, sin
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
kit=Path(__file__).resolve().parents[1]/"assets/kit"
mats={}
def material(key,rgb,metal,rough):
    mat=bpy.data.materials.new(key)
    mat.use_nodes=True
    sockets=mat.node_tree.nodes["Principled BSDF"].inputs
    sockets["Base Color"].default_value=(*rgb,1)
    sockets["Metallic"].default_value=metal
    sockets["Roughness"].default_value=rough
    mats[key]=mat

# Linear RGB. Use actual reflectance and roughness, without baked lighting.
material('Indiana',(.458,.422,.357),.0,.68)
material('Nickel',(.433,.411,.344),.72,.32)
material('Patina',(.065,.080,.077),.47,.49)
material('Spandrel',(.081,.114,.148),.16,.22)
material('Aluminum',(.455,.499,.521),.76,.31)
material('Iron',(.064,.079,.096),.57,.42)
vertices,faces,slots=[],[],[]
def sweep(rings,side_colors):
    n=len(rings[0])
    start=len(vertices)
    assert len(side_colors)==len(rings)-1
    faces.append(tuple(range(start+n-1,start-1,-1)))
    slots.append(side_colors[0])
    for row,ring in enumerate(rings):
        assert len(ring)==n
        vertices.extend(ring)
        if row:
            for i in range(n):
                a=start+i
                b=start+(i+1)%n
                faces.append((a,b,b+n,a+n))
                slots.append(side_colors[row-1])
            start+=n
    faces.append(tuple(range(start,start+n)))
    slots.append(side_colors[-1])

def shell(rows, variable_top=False):
    rings=[]
    for z,r,c,_ in rows:
        rings.append([(x,y,z) for x,y in [(-r+c,-r),(r-c,-r),(r,-r+c),(r,r-c),
                      (r-c,r),(-r+c,r),(-r,r-c),(-r,-r+c)]])
    if variable_top:
        # Folded penthouse cowl. One sloping plane, two levels of folded
        # flashing and a continuous shadow joint below the coping.
        for row in (-1,-2,-3,-4):
            rings[row]=[(x,y,z+.115*x-.10*y) for x,y,z in rings[row]]
    sweep(rings,[row[-1] for row in rows[1:]])

def rib(side,rows):
    # z, lateral centre, front depth, width, radial thickness, finish
    a=side*pi/2
    rings=[]
    for z,x,y,w,d,_ in rows:
        points=[(x-w/2,-y),(x+w/2,-y),(x+w/2,-y+d),(x-w/2,-y+d)]
        rings.append([(u*cos(a)-v*sin(a),v*cos(a)+u*sin(a),z) for u,v in points])
    sweep(rings,[r[-1] for r in rows[1:]])

def save(name,top):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],faces)
    keys=sorted(set(slots))
    for k in keys: mesh.materials.append(mats[k])
    for f,slot in zip(mesh.polygons,slots): f.material_index=keys.index(slot)
    bm=bmesh.new()
    bm.from_mesh(mesh)
    assert all(e.is_manifold for e in bm.edges)
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    assert not mesh.validate()
    mesh.calc_loop_triangles()
    tris=len(mesh.loop_triangles)
    print(name,tris,"triangles",len(keys),"surfaces")
    assert tris<=800
    assert abs(max(z for x,y,z in vertices)-top)<.001
    assert min(z for x,y,z in vertices)==0
    assert max(max(abs(x),abs(y)) for x,y,z in vertices)<=10.00001
    ob=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(ob)
    vertices.clear(); faces.clear(); slots.clear()

# Broad masonry foothold, two tiers of recessed patinated plant screens,
# faceted metal hips, then an octagonal lantern above an open shadowline.
shell([(0,10,1.65,None),(.64,10,1.65,'Indiana'),(.82,9.8,1.62,'Nickel'),
       (.82,8.94,1.55,'Indiana'),(5.89,8.94,1.55,'Patina'),
       (6.29,8.94,1.55,'Indiana'),(6.79,8.22,1.48,'Nickel'),
       (6.79,6.20,1.19,'Indiana'),(11.93,6.20,1.19,'Patina'),
       (12.36,6.20,1.19,'Indiana'),(14.76,4.43,1.42,'Nickel'),
       (14.76,3.07,1.31,'Nickel'),(15.19,3.07,1.31,'Indiana'),
       (15.19,2.73,1.16,'Nickel'),(18.91,2.73,1.16,'Patina'),
       (19.34,2.73,1.16,'Nickel'),(22.84,.85,.36,'Nickel')])
# The outer ribs die into a steep skewback, while the central ones rise
# past the lower shoulder, visually tying the two mechanical floors together.
for s in range(4):
    for sign in (-1,1):
        x=6.99*sign
        rib(s,[(.72,x,9.68,1.18,1.62,None),
               (5.74,x,9.68,1.18,1.62,'Indiana'),
               
               (7.59,x,8.48,.66,1.15,'Nickel')])
        x=3.36*sign
        rib(s,[(.79,x,9.43,1.00,1.22,None),(6.35,x,9.43,1.00,1.22,'Indiana'),
               (8.56,x,6.74,.89,1.08,'Indiana'),(12.16,x,6.74,.89,1.08,'Indiana'),
               (13.85,x,5.36,.69,1.08,'Nickel')])
    rib(s,[(.816,0,9.127,.231,.27,None),(6.25,0,9.127,.231,.27,'Nickel')])
# Stepped lightning mast retains enough projected width to survive at distance.
rib(0,[(22.8,0,.54,1.08,1.08,None),(23.46,0,.54,1.08,1.08,'Patina'),
       (23.78,0,.258,.516,.516,'Nickel'),(26.33,0,.258,.516,.516,'Nickel'),
       (30,0,.074,.148,.148,'Nickel')])
save("SkylineCrown",30)

# SkylineLantern. A cool chamfered plenum with a deep reveal at its base.
# The inclined crown is clad in folded aluminum coping.
shell([(0,10,1.49,None),(.34,10,1.49,'Aluminum'),(.34,9.12,1.32,'Iron'),
       (1.23,9.12,1.32,'Iron'),(1.23,9.47,1.41,'Aluminum'),
       (6.84,9.47,1.41,'Spandrel'),(7.03,9.47,1.41,'Aluminum'),
       (7.03,9.17,1.31,'Iron'),(7.41,9.17,1.31,'Iron'),
       (7.41,9.47,1.41,'Iron'),(9.42,9.47,1.41,'Spandrel'),
       (9.57,9.47,1.41,'Iron'),(9.57,9.72,1.80,'Aluminum'),
       (10.0902,9.72,1.80,'Aluminum')],variable_top=True)
for s in range(4):
    for j in range(7):
        x=(j-3)*2.589
        # Face ribs tuck under the sloped coping, with more substantial
        # piers marking both ends of the long elevations.
        a=s*pi/2
        t=.115*(x*cos(a)+9.47*sin(a))-.10*(x*sin(a)-9.47*cos(a))
        h=9.55+t
        w=.252 if j%2==0 else .126
        rib(s,[(1.11,x,9.927,w,1.04,None),(6.96,x,9.927,w,1.04,'Aluminum'),
               (h,x,9.686,w,.55,'Aluminum')])
save("SkylineLantern",12)

bpy.ops.export_scene.gltf(filepath=str(kit/"skyline.glb"),export_format="GLB",
                          export_animations=False,export_yup=True)
