"""Generate terraced_plant.glb. Run Blender in background with -P on this file.
Metres, local X follows the longest roof edge. The shaft pier faces -Y.
"""
from pathlib import Path
from math import sin, cos, tau
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
stone = (.32,.30,.27)
face = (.43,.415,.38)
zinc = (.195,.222,.24)
shadow = (.037,.045,.055)
bronze = (.185,.141,.097)
grate = (.082,.09,.096)
verts, faces, finish = [], [], []
mat = bpy.data.materials.new('Weathered architectural concrete')
mat.use_nodes = True
shader = mat.node_tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = .61
attr = mat.node_tree.nodes.new('ShaderNodeVertexColor')
attr.layer_name = 'Color'
mat.node_tree.links.new(attr.outputs['Color'], shader.inputs['Base Color'])

def profile(x,y,rows,n=4):
    start = len(verts)
    for i,(z,w,d,color) in enumerate(rows):
        if n==4:
            verts.extend((x+a*w/2,y+b*d/2,z) for a,b in [(-1,-1),(1,-1),(1,1),(-1,1)])
        else:
            verts.extend((x+w*.5*cos(j*tau/n),y+d*.5*sin(j*tau/n),z) for j in range(n))
        if i:
            for j in range(n):
                a = start+(i-1)*n+j
                b = start+(i-1)*n+(j+1)%n
                faces.append((a,b,b+n,a+n))
                finish.append(color)
    faces.extend([tuple(reversed(range(start,start+n))),tuple(range(len(verts)-n,len(verts)))])
    finish.extend([rows[1][3],rows[-1][3]])

def box(x,y,z,w,d,h,c):
    profile(x,y,[(z,w,d,c),(z+h,w,d,c)])

def fan(x,y,z):
    # Octagonal inlet, folded curb, recessed fan deck and hub.
    profile(x,y,[(z,3.8,3.8,zinc),(z+.7,3.5,3.5,zinc),(z+.8,3.5,3.5,face),
                 (z+.8,3.05,3.05,zinc),(z+.36,3.05,3.05,shadow)],8)
    box(x,y,z+.36,.71,.71,.24,zinc)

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

# Deep twin flanges and a dark center reveal. Width fits a 0.936 m pier.
box(0,-.18,0,.83,.4,1,shadow)
for sign in [-1,1]:
    profile(sign*.236,-.53,[(0,.39,.83,stone),(.025,.39,.83,face),
            (.962,.36,.78,stone),(1,.33,.42,face)])
emit('BreuerRib')

# Long intake gallery on two separate shoulders. Tall, narrow lift
# machinery rises through the middle with a recessed bronze return.
profile(0,0,[(0,38,15,shadow),(1.1,38,15,shadow),(1.35,40,16,stone),
             (1.78,40,16,face),(1.84,39.8,15.8,zinc)])
for sign in [-1,1]:
    x=sign*12.6
    profile(x,0,[(1.82,12.4,13,grate),(6.1,12.4,13,grate),(6.1,13,14,zinc),
                 (6.71,13,14,stone),(6.81,12.9,13.9,zinc)])
    for j in range(3):
        box(x,0,2.73+1.12*j,12.8,13.36,.17,bronze)
    for y in [-6.77,6.77]:
        for offset in [-5.5,5.5]:
            box(x+offset,y,1.83,.65,.95,4.76,face)
    fan(x,0,6.8)
profile(0,0,[(1.83,14,14,shadow),(11.8,14,14,shadow),(13.6,11.2,12.2,zinc),
             (14.12,11.2,12.2,face)])
for sign in [-1,1]:
    for x in [-3.4,3.4]:
        box(x,sign*7.07,1.8,.83,1.54,10.05,face)
    for x in [-6.35,6.35]:
        profile(x,sign*7.07,[(1.8,.83,1.54,face),(11.85,.83,1.54,face),
                              (13.56,.64,.87,stone)])
profile(0,0,[(14.11,9.6,9.8,grate),(18.6,9.6,9.8,grate),(18.6,10.3,10.5,bronze),
             (19.35,10.3,10.5,stone),(19.52,10.1,10.3,zinc)])
for sign in [-1,1]:
    for x in [-4.35,4.35]:
        box(x,sign*4.97,14.11,.79,.85,5,face)
box(0,0,19.5,6.6,7.2,1.24,grate)
# Offset communications mast with two changes in diameter.
profile(-1.7,0,[(20.7,.83,.83,grate),(22,.83,.83,grate),(22.1,.31,.31,zinc),
                (27.3,.26,.26,zinc),(27.4,.14,.14,shadow),(29,.14,.14,shadow)])
# Through-louvres cover both recessed centre panels between the uprights.
for j in range(4):
    box(0,0,3.35+2.08*j,6.18,14.55,.34,zinc)
emit('BreuerSummit')

# Compact, asymmetric roof for smaller office blocks. The plant deck is
# lower than the lift house and the cooling wells face the open sky.
profile(0,0,[(0,22,10,shadow),(1,22,10,shadow),(1.2,24,11,stone),
             (1.52,24,11,face),(1.56,23.88,10.88,zinc)])
profile(-6.5,0,[(1.55,8,9,stone),(6.3,8,9,stone),(6.3,8.5,9.6,zinc),
                 (6.68,8.5,9.6,face),(6.75,8.36,9.46,zinc)])
box(-6.5,0,6.72,6.4,6.3,1.8,grate)
box(-6.5,0,8.5,6.85,6.75,.31,zinc)
for sign in [-1,1]:
    box(-6.5,sign*4.54,2.3,6.8,.14,2.8,shadow)
    for j in range(5):
        box(-6.5,sign*4.66,2.62+j*.52,6.8,.34,.11,zinc)
box(4.2,0,1.54,13,8,2.63,grate)
for x in [1.1,7.3]:
    fan(x,0,4.15)
for j in range(3):
    box(4.2,0,1.97+j*.82,13.2,8.23,.12,zinc)
for sign in [-1,1]:
    for j in range(5):
        box(-2.18+j*3.2,sign*4.12,1.54,.29,.36,2.74,stone)
emit('OffsetPlant')
target=Path(__file__).resolve().parents[1]/'assets/kit/terraced_plant.glb'
bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',export_animations=False,export_yup=True)

# Projecting piers at the joints of long residential and office slabs.
# Unit vertical shaft, fixed-height cap. The stone and steel use separate
# washes supplied from the actual wall palette at instancing time.
for obj in bpy.context.scene.objects:
    obj.select_set(False)
existing = set(bpy.context.scene.objects)
pale = (.79, .77, .73)
reveal = (.28, .27, .26)
box(0,-.23,0,1.72,.54,1,reveal)
for sign in [-1,1]:
    box(sign*.45,-.42,0,.72,.93,1,pale)
    box(sign*.45,-.91,0,.54,.12,1,(.66,.65,.64))
emit('SlabPier')
# Coping, recessed vent, limestone returns and a sloping zinc wash.
profile(0,-.26,[(0,2.05,1.54,pale),(.27,2.05,1.54,pale),(.33,1.73,1.24,zinc),
               (1.94,1.73,1.24,reveal),(2.07,1.98,1.53,pale),
               (2.28,1.98,1.53,pale),(2.4,1.63,1.19,zinc)])
for sign in [-1,1]:
    box(sign*.73,-.39,.29,.29,1.23,1.73,pale)
for j in range(5):
    box(0,-.91,.51+j*.29,1.18,.18,.11,zinc)
emit('SlabCoping')
# Recessed paired aluminium blades, on the mullion lines of glass towers.
box(0,-.055,0,.48,.16,1,shadow)
for sign in [-1,1]:
    box(sign*.17,-.39,0,.093,.83,1,zinc)
    box(sign*.17,-.81,0,.14,.085,1,pale)
emit('PairedBlade')
for obj in bpy.context.scene.objects:
    obj.select_set(obj not in existing)
bpy.ops.export_scene.gltf(filepath=str(target.with_name("shaft_details.glb")),use_selection=True,
                          export_format="GLB",export_animations=False,export_yup=True)

# Street elevations. Profiles sit across local Y=0, negative Y faces the
# pavement. Vertical shafts stretch to the slab, caps stay in metres.
existing = set(bpy.context.scene.objects)
clay = (.86,.83,.79)
light = (.62,.61,.57)
dark = (.084,.089,.092)
# Grouped brick piers with projecting returns and a narrow recessed centre.
box(0,-.14,0,.83,.32,1,clay)
for sign in [-1,1]:
    box(.222*sign,-.26,0,.39,.54,1,(.96,.94,.93))
emit('CourtPier')
# Stepped parapet above selected two-bay risers, with coping over the
# returns. Unit width spans both bays. Keep the spring below the roof.
profile(0,-.15,[(0,1,.85,clay),(.94,1,.85,clay),(.96,1.02,.91,light),
                 (1.08,1.02,.91,light),(1.08,.76,.74,clay),(1.48,.76,.74,clay),
                 (1.48,.79,.85,light),(1.62,.79,.85,light),(1.68,.74,.74,zinc)])
box(0,-.544,1.15,.26,.06,.24,reveal)
emit('CourtGable')
# Metal spandrel beneath a paired sash. Deep sill, a cast recessed panel
# and riveted strips frame a single loft window.
box(0,-.05,-.32,.80,.16,.66,dark)
for i in [-1,0,1]:
    box(.25*i,-.14,-.226,.227,.054,.45,zinc)
for z in [-.34,.28]:
    box(0,-.17,z,.82,.38,.085,bronze)
emit('LoftPanel')
# Rolled I-section at a former mill, split flanges with a dark web.
box(0,-.04,0,.41,.14,1,grate)
box(0,-.275,0,.083,.42,1,shadow)
box(0,-.5,0,.42,.11,1,zinc)
emit('MillColumn')
# A folded edge and three separate horizontal blades let daylight pass
# between the ledge and the outer sun control rail.
for sign in [-1,1]:
    box(.43*sign,-.58,0,.027,1.22,.109,zinc)
for j in range(3):
    profile(0,-.39-.32*j,[(.1,.998,.28,grate),(.165,.998,.28,light),(.224,.998,.14,light)])
box(0,-1.186,-.015,1,.103,.235,clay)
emit('SunShelf')
# Bay-wide timber soffit suspended below the retail lintel. Keep upper
# rail and tie ends below the transfer slab.
box(0,-.75,0,1,1.55,.122,bronze)
box(0,-1.52,.005,1,.14,.225,grate)
for sign in [-1,1]:
    box(sign*.402,-.7,.128,.022,1.43,.12,zinc)
emit('ShopHood')
# Wide residential frame on alternate floors. A folded stone eyebrow
# casts a continuous shadow across two bays; clear glazing stays visible.
profile(0,-.625,[(0,1,1.32,stone),(.12,1,1.32,clay),(.28,1,1.32,clay),
                  (.29,.993,1.27,zinc)])
box(0,-1.3,.12,1,.07,.063,bronze)
emit('LoggiaBrow')
for sign in [-1,1]:
    box(sign*.14,-.47,0,.085,1.01,1,clay)
box(0,-.11,0,.26,.25,1,grate)
emit('LoggiaPost')
# Plant-screen coping. X spans the sloping roof edge, Z=0 is the
# weather line. A hemmed drip projects over the intake louvres.
box(0,-.012,-.78,1,.108,.78,shadow)
for i in range(5):
    profile(0,-.074,[(-.765+i*.129,1,.202,grate),(-.738+i*.129,1,.199,zinc),
                     (-.696+i*.129,1,.084,zinc)])
profile(0,-.018,[(-.147,1,.28,shadow),(-.117,1,.36,zinc),(-.031,1,.36,face),
                 (.018,1,.275,zinc)])
emit('IntakeCap')

# The service spine on long postwar office slabs. The tallest panel
# of the machine room aligns with a pair of full-height facade risers.
# Both the intake bank and the two cooler wells return around the ends.
alloy = (.49,.50,.48)
alum = (.31,.33,.34)
profile(0,0,[(0,35,9,shadow),(1.28,35,9,shadow),(1.36,36,10,alum),
             (1.6,36,10,alloy),(1.64,35.9,9.9,zinc)])
box(-8,0,1.6,19.3,9.26,3.18,grate)
box(-8,0,4.78,19.7,9.62,.27,alum)
for x in [-14.8,-8.1,-1.4]:
    fan(x,0,5.05)
for side in [-1,1]:
    for i in range(6):
        box(-8,side*4.66,1.95+.48*i,19.3,.16,.104,zinc)
    for i in range(4):
        box(-17.5+6.33*i,side*4.66,1.6,.24,.43,3.2,alloy)
profile(9.55,0,[(1.63,15.6,9.2,grate),(7.55,15.6,9.2,grate),
                 (7.56,15.95,9.56,alloy),(7.89,15.95,9.56,alum),
                 (7.97,15.82,9.4,zinc)])
for side in [-1,1]:
    for i in range(5):
        box(2.06+3.75*i,side*4.6,1.58,.41,.56,6.27,alloy)
box(12.4,0,7.9,7.4,7.7,1.18,zinc)
box(12.4,0,9.08,7.75,7.93,.2,alum)
emit('ServiceSpine')

# A central recess with folded nickel reveals, on either side of
# the riser. Keep the depth independent of the storey count.
box(0,-.24,0,1.0,.58,1,grate)
for side in [-1,1]:
    box(side*.308,-.42,0,.385,.93,1,alum)
    box(side*.308,-.891,0,.38,.073,1,alloy)
    box(side*.12,-.788,0,.052,.53,1,zinc)
    box(side*.48,-.93,0,.046,.108,1,alloy)
emit('SpineRiser')

# Fit a grille between the two projecting cheeks. A cantilevered
# cap overhangs the grille and shades its upper return.
box(0,-.32,0,1,.87,1.54,grate)
for i in range(6):
    box(0,-.756,.16+.238*i,1,.115,.053,zinc)
profile(0,-.38,[(1.53,1,1.1,alum),(1.74,1,1.1,alloy),(1.8,1,1,zinc)])
emit('SpineHead')

# Folded, hollow-looking aluminium sun fins. The narrow reveal on
# the nose stays dark even with the sun square to the curtain wall.
# X across the joint, -Y to the street, Z stretched up the shaft.
box(0,-.055,0,.36,.17,1,shadow)
for side in (-1,1):
    box(side*.081,-.405,0,.085,.67,1,(.33,.355,.38))
    box(side*.081,-.748,0,.12,.065,1,(.59,.607,.613))
box(0,-.70,0,.07,.08,1,grate)
emit('FoldedSunFin')

# Anodised I-section over a recessed pressure plate. The light on
# the flange and the narrow self-shadow read at different distances.
box(0,-.038,0,.26,.11,1,(.072,.066,.059))
box(0,-.203,0,.067,.28,1,(.23,.214,.19))
box(0,-.355,0,.185,.045,1,(.46,.437,.39))
emit('CurtainPost')

for obj in bpy.context.scene.objects:
    obj.select_set(obj not in existing)
bpy.ops.export_scene.gltf(filepath=str(target.with_name('midrise.glb')),use_selection=True,
                          export_format='GLB',export_animations=False,export_yup=True)
