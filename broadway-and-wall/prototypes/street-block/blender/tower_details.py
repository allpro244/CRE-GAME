"""Run blender -b -t 2 -P blender/tower_details.py [-- /path/to/kit.blend].
Each named object has a mounting origin at the wall, X along it and -Y out.
The exploded layout is only for inspection. Godot instances local meshes.
"""
import bpy
import bmesh
from pathlib import Path
import sys
from math import cos, sin, pi

bpy.ops.wm.read_factory_settings(use_empty=True)
materials = {}
def material(name, rgb, rough, metal):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb, 1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    materials[name] = mat

material('Stone',(.85,.84,.81),.66,0)
material('Glaze',(.82,.85,.87),.25,.08)
material('Graphite',(.048,.059,.071),.32,.65)
material('Nickel',(.49,.53,.58),.29,.78)
material('Bronze',(.23,.16,.105),.38,.63)
material('Seal',(.013,.018,.022),.85,0)
bm = bmesh.new()

def profile(points, depth, thickness, mat, bevel=0):
    # Extrude a silhouette, then bevel only the exposed long edges.
    verts = [bm.verts.new((x,-depth,z)) for x,z in points]
    face = bm.faces.new(verts)
    result = bmesh.ops.extrude_face_region(bm, geom=[face])
    front = [v for v in result['geom'] if isinstance(v,bmesh.types.BMVert)]
    bmesh.ops.translate(bm,verts=front,vec=(0,-thickness,0))
    edges = [e for v in front for e in v.link_edges if e.verts[0]==v and e.other_vert(v) in front]
    if bevel:
        bmesh.ops.bevel(bm,geom=edges,offset=bevel,segments=2,affect='EDGES',clamp_overlap=True)
    for f in bm.faces:
        if not f.tag:
            f.material_index = list(materials).index(mat)
            f.tag = True

def bar(x,y,z,w,d,h,mat,bevel=0):
    profile([(x+w*i/2,z+h*j/2) for i,j in ((-1,-1),(1,-1),(1,1),(-1,1))], y,d,mat,bevel)

def save(name,x,z):
    global bm
    bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
    mesh=bpy.data.meshes.new(name)
    for mat in materials.values(): mesh.materials.append(mat)
    bm.to_mesh(mesh)
    bm.free()
    bm=bmesh.new()
    ob=bpy.data.objects.new(name,mesh)
    ob.location=(x,0,z)
    bpy.context.collection.objects.link(ob)

# Park Avenue paired casements, returned architrave, stepped drip and apron.
for sign in [-1,1]:
    bar(sign*.995,.005,1.85,.14,.17,2.56,'Stone',.016)
    bar(sign*.923,.024,1.85,.044,.082,2.45,'Bronze')
    bar(sign*1.05,.168,1.85,.034,.035,2.5,'Stone')
bar(0,.01,1.85,.055,.085,2.49,'Bronze')
bar(0,.01,2.57,1.88,.07,.042,'Bronze')
for z,w,d,h in [(.47,2.11,.13,.135),(.565,2.32,.29,.09),(3.14,2.22,.19,.13),(3.24,2.33,.26,.07)]:
    bar(0,.003,z,w,d,h,'Stone',.012)
save('ParkCase',0,0)

# An anodized inner casing and contrasting dark return for square windows.
for s in [-1,1]:
    bar(s*1.313,.004,1.846,.11,.105,2.64,'Seal')
    bar(s*1.32,.103,1.846,.06,.055,2.64,'Nickel',.009)
    bar(0,.004,1.846+s*1.297,2.65,.14,.077,'Graphite')
bar(0,.01,.503,2.81,.23,.082,'Nickel',.012)
save('GridReveal',3.6,0)

# Bent bronze arched liner. The vertical legs are separate to match variable spans.
for i in range(12):
    a,b=i*pi/12,(i+1)*pi/12
    profile([(r*cos(t),r*sin(t)) for r,t in [(1,a),(1,b),(.944,b),(.944,a)]],.02,.205,'Bronze')
save('VaultLiner',7,2)
for s in [-1,1]: bar(.97*s,.02,.5,.06,.205,1,'Bronze')
bar(0,.028,.03,1.94,.112,.06,'Bronze')
save('VaultLegs',7,.5)

# Glazed ceramic trough and tapered ends between folded jambs.
profile([(-1.12,.57),(-.91,.29),(.91,.29),(1.12,.57)],.002,.32,'Glaze',.024)
bar(0,.31,.54,2.15,.059,.06,'Nickel')
bar(0,.01,3.15,2.08,.25,.088,'Glaze',.014)
save('PetalSill',10,0)

# A scarf joint joins the two halves of each fluted blade.
for s in [-1,1]:
    bar(s*.182,.455,0,.079,.135,.52,'Graphite',.013)
    bar(s*.182,.585,0,.043,.024,.38,'Nickel')
bar(0,.55,0,.52,.158,.112,'Nickel',.014)
bar(0,.709,0,.48,.01,.021,'Seal')
save('BladeJoint',0,-1)

# Clamped glass balustrade with extruded shoe and edge drainage.
bar(0,-.038,.06,1,.077,.104,'Graphite')
bar(0,.04,.08,1,.025,.024,'Nickel')
bar(0,-.019,.59,.026,.039,1.02,'Nickel')
for z in [.16,.97]:bar(0,-.034,z,.11,.069,.056,'Graphite',.007)
save('RailClamp',2,-2)

# Sculpted bays use a folded stainless fascia with a recessed shadow line.
bar(0,.093,.14,1,.04,.2,'Graphite')
for z in [.036,.245]:bar(0,.09,z,1,.114,.074,'Nickel',.012)
bar(0,.126,.14,.98,.024,.077,'Glaze')
save('FoldEdge',4,-1)

# Perforated screen stanchion, mounting saddles and slender louvre noses.
for x in [-.38,.38]:
    bar(x,.426,.39,.039,.076,.89,'Graphite')
    for z in [.08,.4,.72]:bar(x,.492,z,.076,.043,.078,'Nickel')
for z in [.08,.4,.72]:bar(0,.43,z,1,.045,.046,'Nickel')
save('ScreenFixing',6,-2)

# Lobby marquees, in metres. Both leave the double-height lobby glazing open.
# The cast stone type has a stepped entablature with a bronze slatted ceiling.
for classic in (True,False):
    depth=1.95 if classic else 2.30
    bar(0,0,3.58,6.4,depth,.155,'Graphite',.022)
    bar(0,.03,3.70,6.50,depth,.082,'Stone' if classic else 'Nickel',.018)
    bar(0,depth,3.56,6.42,.052,.09,'Bronze' if classic else 'Nickel',.009)
    for j in range(-15,16):
        bar(j*.197,.04,3.48,.155,depth-.10,.06,'Bronze' if classic else 'Nickel',.008)
    for sign in [-1,1]:
        x=sign*2.86
        if classic:
            bar(x,0,1.81,.50,.45,3.62,'Stone',.045)
            bar(x,.41,.38,.54,.16,.76,'Graphite',.02)
            for j in [-1,0,1]:
                bar(x+j*.119,.45,2.10,.042,.065,2.54,'Bronze',.007)
            bar(x,.0,3.33,.67,.64,.18,'Stone',.025)
        else:
            bar(x,.0,2.93,.175,.28,5.62,'Graphite',.023)
            bar(x,.28,2.92,.052,.053,5.56,'Nickel',.009)
            # Twin stainless tension rods with machined anchors.
            for dx in (-.055,.055):
                verts=[bm.verts.new((x+dx+u,-y,z+v)) for y,z in ((.165,5.45),(2.15,3.76))
                       for u,v in [(-.021,-.032),(.021,-.032),(.021,.032),(-.021,.032)]]
                for k in range(4):
                    face=bm.faces.new([verts[k],verts[(k+1)%4],verts[4+(k+1)%4],verts[k+4]])
                    face.material_index=list(materials).index('Nickel')
                    face.tag=True
            for y,z in [(.12,5.43),(2.04,3.76)]:bar(x,y,z,.23,.21,.18,'Nickel',.027)
        for y in (.36,depth-.33):
            for i in [1,2,3]:
                bar(sign*i*.78,y,3.44,.14,.15,.035,'Seal')
                bar(sign*i*.78,y+.02,3.417,.1,.11,.016,'Glaze')
    save('StoneMarquee' if classic else 'CableMarquee',-4 if classic else 4,5)

# 2 m equipment screen panels with recessed vents, edge rails and rain cover.
for vertical in (True,False):
    bar(0,.01,1.5,1.998,.08,3,'Seal')
    for side in [-1,1]:
        bar(.967*side,.076,1.5,.06,.16,3,'Nickel',.009)
    for j in range(12):
        if vertical:
            bar((j-5.5)*.154,.09,1.51,.076,.25,2.90,'Nickel',.012)
        else:
            bar(0,.09,.16+j*.244,1.88,.16,.093,'Graphite',.017)
    bar(0,.04,2.96,2,.34,.08,'Nickel',.01)
    save('RoofFins' if vertical else 'RoofVent',-2 if vertical else 2,12)

# Framed pair, 1.3 m leaves. Clear lights use the actual lobby shader
# behind the frame, so the interior and reflections survive at night.
for side in (-1,1):
    for x in (1.30,2.60):
        bar(side*x,0,1.31,.085,.135,2.62,'Graphite',.012)
        bar(side*x,.135,1.31,.034,.012,2.62,'Nickel')
    bar(side*.65,.02,.25,1.24,.085,.20,'Bronze',.009)
    for z in (.81,1.54):
        bar(side*.155,.045,z,.042,.20,.042,'Nickel',.008)
    bar(side*.155,.21,1.17,.045,.045,.94,'Nickel',.01)
    # Fluted sidelights flank the doors.
    for i in range(4):
        bar(side*(2.68+i*.076),0,1.36,.048,.22,2.72,'Bronze',.01)
bar(0,0,1.21,.065,.10,2.42,'Graphite',.008)
bar(0,0,2.42,5.26,.16,.105,'Graphite',.012)
bar(0,0,2.55,5.26,.18,.16,'Bronze',.01)
save('LobbyPair',-6,16)

# Half of a revolving door drum projects beyond the glass line. Leave
# the middle arc open, with two straight bypass leaves at the sides.
def rail(a,b,z,h,w,mat):
    x,y=a; dx=b[0]-x; dy=b[1]-y
    length=(dx*dx+dy*dy)**.5
    verts=[bm.verts.new((x+i*dx-j*dy*w/length,-y-i*dy-j*dx*w/length,z+k*h))
           for k in (-.5,.5) for i,j in ((0,-.5),(1,-.5),(1,.5),(0,.5))]
    for ids in [(0,1,2,3),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)]:
        f=bm.faces.new([verts[i] for i in ids])
        f.material_index=list(materials).index(mat)
        f.tag=True

arc=[(1.23*cos(i*pi/20),.06+1.23*sin(i*pi/20)) for i in range(21)]
for i,(a,b) in enumerate(zip(arc,arc[1:])):
    rail(a,b,2.54,.24,.095,'Bronze')
    rail(a,b,2.41,.035,.11,'Nickel')
    if i<6 or i>=14:
        rail(a,b,.21,.12,.068,'Graphite')
        rail(a,b,1.04,.038,.042,'Bronze')
for z in (2.425,2.64):
    face=bm.faces.new([bm.verts.new((x,-y,z)) for x,y in arc])
    face.material_index=list(materials).index("Graphite")
    face.tag=True
for i in (0,3,6,14,17,20):
    bar(arc[i][0],arc[i][1]-.03,1.27,.06,.06,2.36,'Nickel')
bar(0,0,1.25,.105,.14,2.5,'Bronze',.018)
for side in (-1,1):
    tip=(side*.81,.87)
    for z in (.25,1.05,2.30):
        rail((0,.065),tip,z,.07,.06,'Bronze')
    bar(*tip,1.26,.053,.05,2.19,'Nickel')
    bar(side*2.56,0,1.28,.115,.13,2.56,'Graphite',.014)
    bar(side*1.9,0,2.50,1.38,.17,.19,'Bronze',.008)
    bar(side*1.47,.035,1.15,.042,.08,.85,'Nickel',.008)
save('LobbyDrum',4,16)

out=Path(__file__).resolve().parents[1]/'assets/kit/tower_details.glb'
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_animations=False,export_yup=True)
if '--' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--')+1])
