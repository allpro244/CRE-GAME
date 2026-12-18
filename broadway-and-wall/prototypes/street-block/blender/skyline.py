"""Blender -b -t 2 -P skyline.py
Three 20 m square roof modules, a 16 × 7 m lantern and a 40 × 20 m plant room.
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

def save(name,top,half_x=10,half_y=10):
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
    assert abs(max(abs(x) for x,y,z in vertices)-half_x)<.00001
    assert abs(max(abs(y) for x,y,z in vertices)-half_y)<.00001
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

# Avenue. Manhattan office crown with a two-stage intake screen and a
# narrow roof monitor. Horizontal cooling blades turn the corners in
# one continuous shell. At skyline distance their interrupted rhythm
# and paired upright ribs distinguish it from the inclined glass lantern.
material('Champagne',(.538,.463,.366),.83,.305)

def rectangular_shell(rows):
    # Successive rectangular rings, each shaded from the preceding ring.
    sweep([[(-x,-y,z),(x,-y,z),(x,y,z),(-x,y,z)] for z,x,y,_ in rows],
          [r[-1] for r in rows[1:]])

def louver_stage(z,half_x,half_y,step):
    # A dark plenum, four projecting blades with inclined returns, then
    # a weather lip. Use the matte iron in the recesses to contrast the steel edges.
    rows=[(z,half_x,half_y,None)]
    for j in range(4):
        h=z+(j+.72)*step
        rows.extend([(h,half_x,half_y,'Iron'),
                     (h-.135,half_x+.237,half_y+.237,'Iron'),
                     (h+.012,half_x+.237,half_y+.237,'Champagne'),
                     (h+.153,half_x,half_y,'Champagne')])
    rows.append((z+4*step,half_x,half_y,'Iron'))
    rectangular_shell(rows)

rectangular_shell([(0,8,3.5,None),(.43,8,3.5,'Champagne'),
                   (.49,7.88,3.38,'Champagne')])
louver_stage(.49,7.41,2.91,1.26)
rectangular_shell([(5.53,7.83,3.33,None),(5.85,7.83,3.33,'Champagne'),
                   (6.14,6.95,3.05,'Champagne')])
louver_stage(6.14,4.23,2.02,1.035)
rectangular_shell([(10.28,4.59,2.38,None),(10.56,4.59,2.38,'Champagne'),
                   (10.92,3.76,1.96,'Champagne'),
                   (10.92,1.85,1.18,'Iron'),(13.35,1.85,1.18,'Spandrel'),
                   (13.35,2.04,1.32,'Iron'),(13.80,2.04,1.32,'Champagne'),
                   (14,1.80,1.08,'Champagne')])
for side in (0,2):
    for sign in (-1,1):
        # These fold over the shoulder, framing the upper screen and
        # continuing the satin flanges on the Avenue piers below.
        rib(side,[(.43,sign*4.27,3.49,.408,.694,None),
                  (5.68,sign*4.27,3.49,.408,.694,'Champagne'),
                  (6.51,sign*4.27,2.56,.408,.694,'Champagne'),
                  (10.66,sign*4.27,2.56,.408,.694,'Champagne')])
        for x in (7.41,1.57):
            rib(side,[(.43,sign*x,3.446,.306,.614,None),
                      (5.85,sign*x,3.446,.306,.614,'Champagne')])
        rib(side,[(6.04,sign*1.57,2.497,.291,.535,None),
                  (10.48,sign*1.57,2.497,.291,.535,'Champagne')])
        rib(side,[(10.84,sign*1.57,1.321,.246,.215,None),
                  (13.55,sign*1.57,1.321,.246,.215,'Champagne')])
for side in (1,3):
    for base,top,depth in ((.43,5.83,7.96),(6.04,10.5,4.75)):
        rib(side,[(base,0,depth,.49,.602,None),
                  (top,0,depth,.49,.602,'Champagne')])
assert max(abs(x) for x,y,z in vertices)<=8.00001
assert max(abs(y) for x,y,z in vertices)<=3.50001
save("AvenueLantern",14,8,3.5)

# One New York Plaza, Manhattan: a single broad vented storey with a
# projecting pale frame and a pair of exposed flues above the coping.
# Carry the waffle piers into deep open reveals, leaving the grilles
# far enough behind them to read as a dark register at skyline distance.
material('Precast',(.525,.500,.455),0,.78)
rectangular_shell([(0,18.58,8.58,None),(.63,18.58,8.58,'Iron'),
                   (1.12,20,10,'Precast'),(1.75,20,10,'Precast'),
                   (1.86,19.89,9.89,'Precast')])
rows=[(1.84,18.31,8.31,None)]
for j in range(6):
    z=2.32+j*.947
    rows.extend([(z,18.31,8.31,'Iron'),
                 (z-.164,18.81,8.81,'Iron'),
                 (z-.042,18.81,8.81,'Patina'),
                 (z+.183,18.31,8.31,'Patina')])
rows.append((7.81,18.31,8.31,'Iron'))
rectangular_shell(rows)
for side in range(4):
    # A row of cast fins flares at the upper edge below the fascia.
    count,depth = (8,9.95) if side%2==0 else (4,19.95)
    for j in range(1,count):
        x=(j-count*.5)*4.84
        rib(side,[(1.79,x,depth,.57,1.67,None),
                  (7.88,x,depth,.83,1.67,'Precast')])
for side in (0,2):
    for sign in (-1,1):
        x=19.215*sign
        rib(side,[(1.79,x,9.95,1.459,1.70,None),
                  (7.89,x,9.95,1.459,1.70,'Precast')])
# Closed parapet with a narrow double step and recessed dark roof deck.
rectangular_shell([(7.77,19.97,9.97,None),(8.66,19.97,9.97,'Precast'),
                   (8.72,20,10,'Precast'),(9,20,10,'Patina'),
                   (9,19.59,9.59,'Patina'),(8.51,19.59,9.59,'Iron')])
# Paired stainless exhaust risers. Fold the lip around a recessed throat
# so a high camera sees a real well rather than a cap painted black.
for x in (-9.68,9.68):
    rings=[]
    for h,r in ((8.49,1.242),(8.77,1.242),(8.95,.878),
                (11.34,.878),(11.50,.967),(11.50,.79),(10.36,.79)):
        rings.append([(x+r*cos(i*pi/4),r*sin(i*pi/4),h) for i in range(8)])
    sweep(rings,['Iron','Patina','Patina','Patina','Patina','Iron'])
save("WafflePenthouse",11.5,20,10)

# Harbor. The split roofline at 35 Hudson Yards and the oblique silver
# bands at One Vanderbilt suggest two offset glazed plant screens. Their
# inclined coping follows the same fall across a recessed service slot.
material('Silver frit',(.235,.336,.403),.15,.195)
shell([(0,10,1.80,None),(.31,10,1.80,'Aluminum'),
       (.47,9.43,1.37,'Iron'),(1.68,9.43,1.37,'Iron'),
       (1.76,9.84,1.68,'Aluminum'),(1.95,9.84,1.68,'Aluminum')])

def harbor_wing(side):
    # The outer corners are cut back more than the corners facing the
    # service channel. Keep the cut surfaces flat to reflect the actual sky.
    def level(x,y):
        return 11.906+.48*x-.225*y-(2.0 if side>0 else 0.0)

    def ring(inset,drop=None):
        r=9.80-inset
        c=1.40-inset*.54
        k=.625+inset
        points=[(-r,k+.57),(-r+.57,k),(r-.57,k),(r,k+.57),
                (r,r-c),(r-c,r),(-r+c,r),(-r,r-c)]
        if side<0: points.reverse()
        return [(x,side*y,1.94 if drop is None else level(x,side*y)-drop)
                for x,y in points]

    # Glass, a silver drip, then a shadow line separating the dark
    # ventilation strip from the angled folded-aluminum parapet.
    sweep([ring(.238),ring(.238,.99),ring(.131,.91),ring(.131,.79),
           ring(.231,.745),ring(.231,.35),ring(0,.30),ring(0,0),
           ring(.322,0),ring(.322,.44)],
          ['Silver frit','Aluminum','Aluminum','Iron','Iron',
           'Aluminum','Aluminum','Aluminum','Iron'])

    # Project the blade legs into the plenum, scribing their heads to
    # the inclined drip. Wider jambs at each end frame the long view.
    def blade(x,y,w,d):
        p=[(x-w/2,y-d/2),(x+w/2,y-d/2),(x+w/2,y+d/2),(x-w/2,y+d/2)]
        sweep([[(u,v,1.94) for u,v in p],
               [(u,v,level(u,v)-.836) for u,v in p]],['Aluminum'])

    # Two upstands on each recessed roof screen divide the sloping
    # weatherproof covers into three service panels in aerial views.
    for x in (-4.64,4.64):
        corners=[(x+dx,side*y) for dx,y in
                 ((-.068,.917),(.068,.917),(.068,9.51),(-.068,9.51))]
        sweep([[(u,v,level(u,v)-drop) for u,v in corners]
               for drop in (.482,.197)],['Aluminum'])
    for j in range(8):
        blade((j-3.5)*2.32,side*9.633,.18 if j in (0,7) else .10,.318)
    for end in (-1,1):
        for y in (1.72,4.72,7.72):
            blade(end*9.633,side*y,.318,.133)

for side in (-1,1):
    harbor_wing(side)
save("HarborCrown",18.5)

bpy.ops.export_scene.gltf(filepath=str(kit/"skyline.glb"),export_format="GLB",
                          export_animations=False,export_yup=True)
