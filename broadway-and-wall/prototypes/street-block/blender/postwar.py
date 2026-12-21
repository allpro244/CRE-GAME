"""Blender -b -P blender/postwar.py. NYC postwar bay kit.
3.60 m across, 3.55 m floor, street toward -Y. Origins on the floor slab.
Exploded positions are ignored by the runtime, which instances local meshes.
"""
from pathlib import Path
from math import cos, sin, pi
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
palette = {}
def finish(name, color, rough, metal=0):
    mat = bpy.data.materials.new("PW_" + name)
    mat.use_nodes = True
    inputs = mat.node_tree.nodes["Principled BSDF"].inputs
    inputs["Base Color"].default_value = (*color, 1)
    inputs["Metallic"].default_value = metal
    inputs["Roughness"].default_value = rough
    palette[name] = mat

finish("cast", (.52, .48, .41), .79)
finish("cement", (.32, .31, .28), .83)
finish("enamel", (.22, .245, .24), .43, .18)
finish("iron", (.041, .048, .053), .40, .5)
finish("anodized", (.47, .50, .51), .32, .72)
finish("gunmetal", (.10, .09, .076), .35, .64)
finish("gasket", (.018, .022, .024), .82)

verts, faces, slots = [], [], []
def loft(front, back, mat):
    # Match two loops to make a closed extrusion or a tapered solid.
    n = len(front)
    start = len(verts)
    verts.extend(front + back)
    for loop in [range(n), range(n,2*n)] + [
            (i, (i+1)%n, n+(i+1)%n, n+i) for i in range(n)]:
        faces.append([start+j for j in loop])
        slots.append(mat)

def box(x, d, z, width, depth, height, mat):
    # d is the inner face's offset from the facade.
    loops = [[(x+sx*width*.5, -y, z+sz*height*.5)
              for sx,sz in ((-1,-1),(1,-1),(1,1),(-1,1))] for y in (d,d+depth)]
    loft(*loops, mat)

def section(x, width, profile, mat):
    # Continuous extruded section, e.g. folded drip cap, coping or sun blade.
    loft(*[[(xx,-d,z) for d,z in profile] for xx in (x-width*.5,x+width*.5)],mat)

def save(number, family=""):
    name = f"PW{family}{number}"
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    keys = sorted(set(slots))
    for key in keys:
        mesh.materials.append(palette[key])
    for face, key in zip(mesh.polygons, slots):
        face.material_index = keys.index(key)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    assert all(e.is_manifold for e in bm.edges)
    bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
    bm.to_mesh(mesh)
    bm.free()
    assert not mesh.validate()
    width, ceiling, spacing, offset = {
        "": (3.6,3.55,4,0), "Lobby": (6.5,3.35,7,8), "Roof": (3.6,1.85,4,16),
        "Loggia": (3.6,1.13,4,20), "Curve": (3.6,1.13,4,28), "Garden": (3.6,1.25,4,24),
        "Sash": (3.6,3.55,4,28), "AC": (3.6,3.55,4,32),
        "CityDeck": (3.6,1.35,4,36), "Stile": (0.16,1,1,40), "Flute": (1,1,1,42)
    }[family]
    assert all(abs(x)<=width*.5+1e-6 and 0<=z<=ceiling+1e-6 for x,y,z in verts)
    if family=="Lobby":
        assert all(abs(x)>=2.60 or z>=2.40 for x,y,z in verts)
    ob = bpy.data.objects.new(name,mesh)
    ob.location = ((number-1)%3*spacing,0,(number-1)//3*4+offset)
    bpy.context.collection.objects.link(ob)
    print(name, "triangles", sum(len(f)-2 for f in faces))
    verts.clear()
    faces.clear()
    slots.clear()
    return mesh

mid = .52*3.55
def opening(ww,wh):
    return 1.8*ww, mid-1.775*wh, mid+1.775*wh

# Central Park South. Three sliding lights per bay, recessed gaskets,
# offset interlocks on the active leaf, low sill and a slim pull.
finish("darkbronze", (.066,.05,.038), .39, .64)
finish("linen", (.56,.524,.429), .89)
finish("teak", (.221,.131,.069), .69)
finish("yew", (.029,.067,.037), .73)
finish("boxwood", (.057,.108,.041), .76)
for s in (-1,1):
    box(s*1.769,0,1.755,.062,.095,2.95,"darkbronze")
    box(s*.6,.002,1.755,.049,.078,2.95,"darkbronze")
    box(s*.558,.078,1.755,.041,.038,2.95,"darkbronze")
box(0,0,3.193,3.596,.129,.074,"darkbronze")
box(0,.001,.314,3.596,.152,.068,"darkbronze")
box(0,.075,.358,1.16,.046,.024,"darkbronze")
for z in (1.17,1.531):
    box(.533,.103,z,.038,.082,.032,"darkbronze")
box(.533,.164,1.35,.035,.031,.39,"darkbronze")
save(1)

# The game bends the deck. Each separate straight railing is tangent to
# the local deck edge. Split terminal posts join adjacent bays.
for x,w in ((-1.787,.026),(0,.048),(1.787,.026)):
    box(x,-.024,.565,w,.048,1.05,"darkbronze")
    box(x,-.034,.065,w,.068,.05,"darkbronze")
for j in range(-15,16):
    if j: box(j*.1125,-.009,.573,.016,.018,.918,"darkbronze")
box(0,-.016,.125,3.60,.032,.036,"darkbronze")
box(0,-.018,1.021,3.60,.036,.032,"darkbronze")
box(0,-.035,1.105,3.60,.07,.05,"darkbronze")
save(1,"Loggia")

# Short returns around radiused corners retain a physical picket pitch
# close to the long bays instead of packing 30 bars into a metre.
for x,w in ((-1.787,.026),(0,.048),(1.787,.026)):
    box(x,-.024,.565,w,.048,1.05,"darkbronze")
    box(x,-.034,.065,w,.068,.05,"darkbronze")
for j in range(-5,6):
    if j: box(j*.3,-.009,.573,.042,.018,.918,"darkbronze")
box(0,-.016,.125,3.60,.032,.036,"darkbronze")
box(0,-.018,1.021,3.60,.036,.032,"darkbronze")
box(0,-.035,1.105,3.60,.07,.05,"darkbronze")
save(1,"Curve")

# Freestanding apartment terrace furniture. Slatted teak lounge frame,
# upholstered pad, raked backrest and a dark, low planted trough.
for s in (-1,1):
    x=.888+s*.352
    for d in (.316,.963):
        section(x,.047,[(d-.045,0),(d+.018,0),(d+.072,.354),(d+.011,.354)],"teak")
    box(x,.233,.352,.061,.852,.072,"teak")
    box(x,.414,.571,.066,.565,.042,"teak")
    box(x,.905,.478,.04,.042,.169,"teak")
for j in range(5):
    box(.888,.288+j*.154,.363,.705,.11,.032,"teak")
section(.888,.641,[(.35,.388),(1.067,.388),(1.067,.445),(.994,.475),(.35,.464)],"linen")
section(.888,.637,[(.345,.428),(.452,.452),(.239,.948),(.143,.925)],"linen")
loft(*[[(-.971+sx*hw,-.948+sy*hd,z) for sx,sy in
       ((-1,-1),(1,-1),(1,1),(-1,1))]
       for hw,hd,z in ((.521,.153,0),(.566,.206,.397))],"darkbronze")
box(-.971,.733,.411,1.164,.43,.041,"darkbronze")
for i in range(15):
    x=-1.436+i*.067
    d=.945+.075*sin(i*2.93)
    h=.23+.111*cos(i*1.48)+.047*sin(i*3.36)
    # Offset crown and tilt leaf clusters to avoid a repeated top line.
    loft(*[[(x+r*cos(a)+shift,-d+r*sin(a),z+.039*cos(a+i))
            for a in (j*pi/3 for j in range(6))]
           for r,z,shift in ((.127,.416,0),(.084,h+.449,.038*sin(i)))],
         "yew" if i%3 else "boxwood")
save(1,"Garden")

# Sutton study. Manhattan House's broad fixed centre light between
# two pairs of steel casements over hopper vents. Painted frame, folded
# stainless sill and narrow lintel. The centre panel becomes a sliding
# door where a terrace is present. Keep its threshold flush with the slab.
finish("ivory", (.568,.554,.50), .51, .07)
finish("pewter", (.157,.193,.205), .54, .23)
finish("pearl", (.603,.58,.525), .81)
w,b,t = opening(.74,.79)

def casements(terrace):
    for side in (-1,1):
        box(side*w,0,mid,.062,.089,t-b,"ivory")
        box(side*w/3,.002,mid,.054,.112,t-b,"ivory")
        box(side*w*2/3,.007,mid+.261,.038,.071,t-b-.522,"ivory")
        box(side*w*2/3,.005,b+.522,w*2/3,.084,.041,"ivory")
        # Slim kickplate on each operable sidelight.
        box(side*w*2/3,.008,b+.075,w*2/3-.067,.052,.104,"pewter")
    box(0,.002,t-.029,2*w,.101,.058,"ivory")
    section(0,2*w+.119,[(0,t+.087),(.178,t+.072),(.178,t+.019),(0,t+.019)],"pearl")
    box(0,.004,b+.037,2*w,.093,.074,"ivory")
    if terrace:
        box(0,.095,b-.033,2*w/3,.09,.073,"pewter")
        box(.389,.121,1.464,.025,.038,.318,"pewter")
        for z in (1.324,1.601):
            box(.389,.045,z,.029,.08,.022,"pewter")
    else:
        # Weathering sill and undercut drip.
        section(0,2*w+.095,[(0,b+.001),(.182,b-.02),(.182,b-.096),
                              (.128,b-.096),(.128,b-.071),(0,b-.071)],"pearl")

casements(False)
save(2,"Sash")

# Optional through-window air conditioner. Place only on occasional
# non-terrace bays, sharing the window's mounting origin.
box(-.882,.015,b+.284,.749,.397,.437,"ivory")
box(-.882,.412,b+.286,.673,.022,.347,"pewter")
for j in range(7):
    z=b+.146+j*.047
    section(-.882,.628,[(.434,z),(.471,z-.014),(.471,z+.007),(.434,z+.02)],"ivory")
for x in (-1.114,-.65):
    section(x,.043,[(.007,b-.277),(.321,b+.064),(.251,b+.064),(.007,b-.212)],"pewter")
save(2,"AC")

# White glazed-brick slab ends carry deep rectangular terraces with a
# darker soffit, offset drip edge, and framed inset privacy panels.
casements(True)
section(0,3.401,[(0,.177),(1.508,.177),(1.552,.208),(1.552,.398),
                 (1.529,.422),(0,.422)],"pearl")
box(0,.029,.165,3.253,1.419,.031,"pewter")
box(0,1.552,.238,3.372,.009,.016,"ivory")
# A pair of broad, smoky inset panels and open safety pickets on the
# returns make the railing recognizable from the opposite sidewalk.
for side in (-1,1):
    cx=side*1.615
    box(cx,.002,1.503,.058,1.499,.055,"ivory")
    box(cx,.009,.501,.035,1.466,.038,"ivory")
    for j in range(14):
        size=.039 if j in (0,7,13) else .017
        box(cx,.012+j*.111,.979,size,size,1.002 if size<.03 else 1.112,"ivory")
    for x in (1.283,1.616):
        box(side*x,1.451,.971,.039,.043,1.105,"ivory")
    for x in (1.392,1.504):
        box(side*x,1.458,.988,.019,.022,.968,"ivory")
    box(.642*side,1.459,.987,1.238,.018,.79,"pewter")
    for z in (.585,1.39):
        box(.642*side,1.446,z,1.282,.044,.027,"ivory")
box(0,1.444,.971,.039,.049,1.105,"ivory")
box(0,1.44,1.505,3.29,.063,.052,"ivory")
box(0,1.452,.501,3.269,.036,.038,"ivory")
save(2)

# Sixth Avenue. Anodized extrusions over the existing enamel spandrel.
# The runtime supplies the 110 mm main mullion at each shared bay boundary.
w,b,t = opening(.96,.59)
# Recessed shadow behind a three-blade ventilation strip below the nose.
box(0,.009,b-.232,3.438,.028,.260,"gasket")
for k in range(3):
    z=b-.154-.078*k
    section(0,3.438,[(.037,z),(.127,z-.038),(.127,z-.018),(.037,z+.023)],"anodized")
# Three folded sill trays. The return lips line up with the glass lights.
for x in (-2*w/3,0,2*w/3):
    section(x,2*w/3-.015,[(.005,b),(.237,b-.029),(.246,b-.048),
                           (.246,b-.106),(.196,b-.119),(.005,b-.092)],"anodized")
# Deep heads contrast with the light edge of the aluminum rain cap.
section(0,3.45,[(.002,t+.003),(.184,t+.003),(.224,t+.062),
                (.224,t+.135),(.002,t+.135)],"gasket")
section(0,3.454,[(.002,t+.255),(.247,t+.215),(.271,t+.186),
                 (.271,t+.073),(.219,t+.073),(.219,t+.137),(.002,t+.137)],"anodized")
# Tall twin ribs reinforce the vertical scale at distance. Stop clear of
# the shared boundary and leave the tinted central spandrel exposed.
for s in (-1,1):
    box(s*w,.003,1.775,.055,.277,3.546,"gasket")
    box(s*1.717,.28,1.775,.058,.076,3.546,"anodized")
    x=s*w/3
    box(x,.003,mid,.082,.064,t-b,"gasket")
    box(x,.067,mid,.048,.099,t-b,"anodized")
    box(x,.166,mid,.068,.021,t-b,"anodized")
    box(x,.005,(b-.363)/2,.032,.052,b-.363,"anodized")
    box(x,.005,(3.55+t+.247)/2,.032,.052,3.55-t-.247,"anodized")
box(0,.004,b+.442,2*w,.038,.036,"anodized")
save(3)

# Madison Avenue. Each 3.60 m bay is split at 1.80 m centres.
# Rolled bronze profile, filleted web feet, eased noses, folded louvers in
# a shadow rebate. Edge half caps wrap the 110 x 270 mm procedural piers.
w,b,t = opening(.88,.76)
for s in (-1,1):
    box(s*1.706,.003,1.775,.184,.061,3.548,"darkbronze")
    box(s*w,.004,mid,.067,.079,t-b,"gunmetal")
    edge = [(1.799,.271),(1.799,.314),(1.714,.314),
            (1.705,.305),(1.705,.288),(1.713,.28),(1.728,.271)]
    loft(*[[(s*x,-d,z) for x,d in edge] for z in (.001,3.549)],"gunmetal")
for z in (b,t):
    box(0,.005,z,3.23,.081,.051,"gunmetal")
# The grille is a pressed sheet. The folded profile casts real shadows
# without stacking separate closed boxes for each blade.
for low,high,steps in [(.006,b-.032,5),(t+.032,3.544,4)]:
    pitch = (high-low)/steps
    fold = [(.003,low),(.047,low)]
    for j in range(steps):
        z = low+j*pitch
        fold.extend([(.047,z+.16*pitch),(.016,z+.73*pitch),(.016,z+pitch)])
        if j+1<steps: fold.append((.047,z+pitch))
    fold.append((.003,high))
    section(0,3.225,fold,"darkbronze")
# A continuous folded drip clear of the grille, with a dark underside.
section(0,3.227,[(.003,b-.071),(.117,b-.071),(.117,b-.044),(.003,b-.021)],"gunmetal")
half = [(.086,.049),(.086,.076),(.032,.076),(.016,.092),(.016,.234),
        (.031,.249),(.075,.249),(.075,.275),(.066,.284)]
profile = half + [(-x,d) for x,d in reversed(half)]
loft(*[[(x,-d,z) for x,d in profile] for z in (.001,3.549)],"gunmetal")
save(4)

# Sculptural precast frame. Splayed stone reveals around a recessed
# rectangular light. Closed mitred solids with clipped internal corners.
w,b,t = opening(.68,.64)
def ring(a,low,high,r,d):
    return [(x,-d,z) for x,z in [(-a+r,low),(a-r,low),(a,low+r),(a,high-r),
                                   (a-r,high),(-a+r,high),(-a,high-r),(-a,low+r)]]
outer = ring(1.78,.023,3.527,.09,.006)
lip = ring(1.65,.195,3.442,.18,.28)
mouth = ring(1.536,.31,3.361,.247,.28)
inner = ring(w,b,t,.125,.027)
for i in range(8):
    j = (i+1)%8
    loft(*[[loop[k] for loop in (outer,lip,mouth,inner)] for k in (i,j)],"cast")
box(0,.007,mid,.062,.067,t-b,"iron")
save(5)

# Board-formed brise-soleil, broad sloping soffit with a deep boxed nose,
# triangular cheek fins and dark thermally broken window subdivisions.
w,b,t = opening(.74,.46)
section(0,3.595,[(0,t-.02),(.83,t+.092),(.83,t+.334),(.787,t+.36),(0,t+.36)],"cement")
section(0,3.595,[(0,b+.018),(.35,b-.019),(.35,b-.157),(0,b-.209)],"cement")
for s in (-1,1):
    section(s*(w+.083),.166,[(0,b),(.285,b),(.67,t+.07),(0,t)],"cement")
    box(s*w/3,.006,mid,.051,.082,t-b,"iron")
box(0,.83,t+.139,3.57,.008,.024,"iron")
box(0,.01,b+.037,2*w,.082,.075,"iron")
save(6)

# Entrance portals, 5.2 m unobstructed lobby glazing inside 6.5 m frontage.
finish("bronze", (.31,.203,.114), .37, .72)
finish("opal", (.86,.79,.61), .35)
opal = palette["opal"].node_tree.nodes["Principled BSDF"].inputs
opal["Emission Color"].default_value = (1,.8,.51,1)
opal["Emission Strength"].default_value = .56
finish("spruce", (.022,.081,.064), .77)

def elevation(points, d, depth, mat):
    loft(*[[(x,-y,z) for x,z in points] for y in (d,d+depth)],mat)

def lamps(xs, d, z, mat):
    for x in xs:
        box(x,d-.123,z-.025,.246,.246,.05,mat)
        box(x,d-.082,z-.055,.164,.164,.022,"opal")

def sconces(x,d,z,mat):
    for s in (-1,1):
        box(s*x,d,z,.201,.105,.758,mat)
        box(s*x,d+.105,z,.153,.091,.646,"opal")
        for dz in (-.333,.333):
            box(s*x,d+.105,z+dz,.202,.122,.052,mat)

# Curved porte cochere, with a floating bullnose, concentric soffit
# rings and trumpet capitals. The ellipse is clipped at the facade.
def canopy(rx,ry,low,high,mat):
    loft(*[[(rx*cos(i*pi/32),-ry*sin(i*pi/32),z)
            for i in range(33)] for z in (low,high)],mat)

canopy(3.25,2.784,3.011,3.226,"cast")
canopy(3.233,2.757,3.226,3.265,"bronze")
canopy(3.20,2.713,3.265,3.317,"cast")
canopy(3.176,2.701,2.958,3.011,"darkbronze")
canopy(3.106,2.649,2.925,2.958,"opal")
canopy(3.071,2.608,2.889,2.925,"darkbronze")
canopy(2.612,2.189,2.847,2.889,"bronze")
canopy(2.572,2.152,2.824,2.847,"darkbronze")
for s in (-1,1):
    # Individual courses subtly flare toward the canopy edge.
    rings=[(0,.231,.249,2.866),(.149,.231,.249,2.866),(.214,.201,.222,2.866),
           (1.865,.201,.222,2.866),(2.174,.214,.253,2.866),
           (2.416,.252,.309,2.866),(2.61,.298,.389,2.83),
           (2.761,.39,.499,2.742),(2.966,.618,.691,2.522)]
    for j in range(len(rings)-1):
        loft(*[[(s*cx+rx*cos(i*pi/8),-.702+ry*sin(i*pi/8),z)
               for i in range(16)] for z,rx,ry,cx in rings[j:j+2]],
             "cast" if j else "bronze")
    box(s*2.71,.002,1.451,.088,.149,2.901,"bronze")
    box(s*2.71,.151,1.646,.046,.012,1.194,"opal")
for i in range(11):
    a=(i+1)*pi/12
    for r,z,h,m in [(.086,2.81,.016,"bronze"),(.062,2.794,.017,"opal")]:
        loft(*[[(2.14*cos(a)+r*cos(j*pi/6),-1.795*sin(a)+r*sin(j*pi/6),y)
                for j in range(12)] for y in (z,z+h)],m)
save(1,"Lobby")

# Restrained apartment entrance with paired round standards, a
# travertine portal and slender luminous reveals in a floating slab.
for s in (-1,1):
    box(s*2.921,.003,1.474,.578,.305,2.948,"pearl")
    box(s*2.921,.308,.111,.578,.056,.222,"pewter")
    for x in (2.697,3.143):
        box(s*x,.308,1.577,.025,.027,2.694,"bronze")
    for x in (2.749,3.027):
        for z1,z2,r,m in [(0,.111,.077,"bronze"),(.111,2.842,.047,"pewter"),
                          (2.842,2.951,.073,"bronze")]:
            loft(*[[(s*x+r*cos(k*pi/6),-1.945+r*sin(k*pi/6),z) for k in range(12)]
                   for z in (z1,z2)],m)
sconces(2.922,.309,1.789,"bronze")
box(0,0,3.086,6.5,2.327,.297,"pearl")
box(0,2.327,3.081,6.486,.023,.041,"pewter")
box(0,.042,2.909,6.236,2.183,.061,"pewter")
for d in (.347,1.771):
    box(0,d,2.869,5.11,.082,.021,"opal")
for j in range(-10,11):
    box(j*.241,.497,2.857,.115,1.21,.043,"teak")
save(2,"Lobby")

# Sixth Avenue. An airfoil canopy with folded edges, two banks of
# recessed downlights and four fork-ended steel ties.
def pendant(x,d,z,r,h,mat):
    loft(*[[(x+r*cos(i*pi/6),-d+r*sin(i*pi/6),y)
           for i in range(12)] for y in (z,z+h)],mat)

# Shadowed perimeter return and two satin lips, with a recessed light line.
section(0,6.49,[(.005,2.537),(2.46,2.634),(2.46,2.814),
                (2.348,2.864),(.005,2.811)],"iron")
section(0,6.50,[(.005,2.813),(2.358,2.865),(2.46,2.818),(2.505,2.817),
                (2.505,2.892),(2.356,2.936),(.005,2.881)],"anodized")
section(0,6.495,[(2.312,2.615),(2.51,2.615),(2.51,2.689),
                 (2.46,2.708),(2.46,2.637),(2.312,2.631)],"anodized")
box(0,2.46,2.755,6.272,.009,.028,"opal")
for s in (-1,1):
    # Ribbed jamb, integral illuminated address panel and kick plate.
    box(s*2.92,.002,1.304,.608,.177,2.608,"iron")
    for x in (2.662,2.763,3.077,3.178):
        box(s*x,.179,1.308,.053,.097,2.616,"anodized")
    box(s*2.92,.18,.104,.614,.118,.208,"anodized")
    box(s*2.92,.179,1.704,.193,.073,1.195,"anodized")
    box(s*2.92,.252,1.704,.131,.019,1.077,"opal")
    # Side fascia edge with a returned wing tip.
    section(s*3.207,.075,[(.005,2.508),(2.458,2.605),(2.458,2.889),
                           (2.36,2.913),(.005,2.853)],"anodized")
    for xx in (1.036,2.924):
        x=s*xx
        box(x,.001,3.204,.183,.127,.272,"anodized")
        box(x,.128,3.239,.093,.162,.143,"iron")
        box(x,2.085,2.978,.167,.198,.104,"anodized")
        section(x,.044,[(.214,3.217),(2.198,2.951),(2.198,2.998),(.214,3.264)],"iron")
        for d,z in ((.255,3.235),(2.15,2.983)):
            for sign in (-1,1):
                box(x+sign*.037,d-.079,z,.027,.158,.106,"anodized")
            box(x,d-.028,z,.131,.056,.056,"iron")
# Individual sloped soffit cassettes with negative joints and downlights.
for i in range(-3,4):
    x=i*.896
    section(x,.873,[(.013,2.503),(2.31,2.594),(2.31,2.627),(.013,2.536)],"anodized")
    for d in (.608,1.89):
        z=2.502+.0396*d
        pendant(x,d,z-.029,.119,.036,"iron")
        pendant(x,d,z-.043,.082,.016,"opal")
save(3,"Lobby")

# Madison Plaza. Recessed travertine jambs behind freestanding cruciform
# bronze posts. Deep shadow fascia, return fins and warm luminous ceiling.
for s in (-1,1):
    box(s*2.929,.003,1.406,.621,.089,2.812,"cast")
    for z in (.112,1.01,1.908,2.806):
        box(s*2.929,.092,z,.621,.011,.015,"darkbronze")
    for x in (2.645,3.213):
        box(s*x,.066,1.415,.066,.164,2.83,"gunmetal")
    # Wrapped steel column with narrow corner shadow lines and shoe.
    x = s*2.934
    plan = [(-.19,-.174),(-.16,-.174),(-.16,-.198),(.16,-.198),
            (.16,-.174),(.19,-.174),(.19,.174),(.16,.174),
            (.16,.198),(-.16,.198),(-.16,.174),(-.19,.174)]
    loft(*[[(x+dx,-1.668-d,z) for dx,d in plan] for z in (.09,2.836)],"darkbronze")
    box(x,1.46,.062,.396,.416,.124,"gunmetal")
    box(x,1.866,1.44,.061,.043,2.632,"gunmetal")
    box(x,1.432,2.763,.42,.471,.114,"gunmetal")
sconces(2.934,.103,1.614,"gunmetal")
section(0,6.498,[(0,2.819),(2.107,2.819),(2.107,3.139),(0,3.203)],"darkbronze")
for z in (2.836,3.124):
    box(0,2.107,z,6.498,.047,.037,"gunmetal")
# Continue the slender vertical grid onto the transom and flank returns.
for j in range(-4,5):
    box(j*.794,2.107,2.979,.038,.062,.248,"gunmetal")
for j in range(-3,4):
    x=j*.783
    box(x,.008,2.802,.751,2.073,.041,"gunmetal")
    for d in (.117,1.096):
        box(x,d,2.778,.659,.875,.016,"opal")
    box(x,1.008,2.77,.732,.063,.037,"darkbronze")
save(4,"Lobby")

# Precast. Splayed portal with chamfered upper corners, deep sculpted
# brackets and a row of round recessed fixtures under the slab.
for s in (-1,1):
    elevation([(s*x,z) for x,z in [(2.609,0),(3.205,0),(3.205,2.955),
               (2.184,2.955),(2.184,2.79),(2.609,2.421)]],0,.523,"cast")
    section(s*2.939,.486,[(.523,1.862),(1.691,2.797),(.523,2.808)],"cast")
    box(s*2.656,.523,1.151,.047,.036,2.302,"bronze")
sconces(2.916,.523,1.383,"bronze")
section(0,6.5,[(0,2.768),(1.612,2.768),(1.846,2.971),(1.846,3.24),
               (1.779,3.307),(0,3.307)],"cast")
for j in range(-3,4):
    for r,z,h,m in [(.147,2.748,.023,"gunmetal"),(.102,2.73,.02,"opal")]:
        loft(*[[(j*.694+r*cos(i*pi/6),-1.158+r*sin(i*pi/6),y)
                for i in range(12)] for y in (z,z+h)],m)
save(5,"Lobby")

# Breuer. Heavy projecting concrete hood and buttresses with narrow
# vertical light boxes. Staggered soffit coffers show the beam depth.
for s in (-1,1):
    section(s*2.909,.602,[(0,0),(.435,0),(.435,1.773),(1.82,2.745),(0,2.745)],"cement")
    box(s*2.91,.435,.96,.208,.09,1.414,"iron")
    box(s*2.91,.525,.96,.063,.012,1.283,"opal")
section(0,6.5,[(0,2.662),(2.012,2.662),(2.194,2.894),(2.194,3.304),(0,3.304)],"cement")
box(0,2.194,2.964,6.417,.006,.031,"iron")
for j in (-2,-1,0,1,2):
    box(j*1.026,0,2.595,.129,1.946,.139,"cement")
for d in (.545,1.505):
    lamps([-1.539,-.513,.513,1.539],d,2.662,"iron")
save(6,"Lobby")

# Parapets. Front aprons wrap past the existing 850 mm roof upstand.
# Fine horizontal penthouse blades, dark backing and a restrained
# limestone sill and cap which continue around the rounded corners.
box(0,-.115,1.248,3.6,.152,.891,"darkbronze")
box(0,.005,.813,3.6,.232,.128,"cast")
for j in range(7):
    z=.941+j*.104
    section(0,3.598,[(.034,z),(.19,z-.041),(.19,z-.01),(.034,z+.03)],"enamel")
for x in (-1.767,1.767):
    box(x,.036,1.251,.034,.168,.748,"darkbronze")
section(0,3.6,[(-.224,1.632),(.234,1.632),(.234,1.719),(-.224,1.759)],"cast")
save(1,"Roof")

# Plain white brick parapet with a thin continuous charcoal coping.
box(0,.009,.871,3.599,.123,.488,"pearl")
box(0,.132,1.071,3.599,.072,.081,"pearl")
section(0,3.6,[(-.274,1.116),(.217,1.116),(.217,1.172),(-.274,1.201)],"pewter")
save(2,"Roof")

# Aluminum ribbon: deep louver screen with a matching wing profile.
box(0,.016,1.082,3.6,.08,.99,"iron")
for z in (.827,1.025,1.223,1.421):
    section(0,3.596,[(.086,z),(.293,z-.077),(.293,z-.028),(.086,z+.036)],"anodized")
section(0,3.6,[(-.1,1.568),(.389,1.513),(.389,1.63),(-.1,1.648)],"anodized")
save(3,"Roof")

# Madison: integral mullion extensions over dark spandrel panels.
box(0,.009,1.075,3.6,.046,1.461,"gunmetal")
for x in (-1.758,0,1.758):
    box(x,.055,.916,.033,.23,1.832,"gunmetal")
    box(x,.285,.916,.083,.034,1.832,"gunmetal")
for z in (.905,1.765):
    box(0,.055,z,3.6,.09,.047,"bronze")
save(4,"Roof")

# Precast penthouse edge: a final shortened chamfered cassette.
box(0,.005,1.019,3.596,.042,1.266,"gunmetal")
outer = ring(1.779,.264,1.697,.105,.046)
lip = ring(1.651,.386,1.639,.119,.29)
mouth = ring(1.527,.478,1.515,.146,.29)
inner = ring(1.247,.737,1.323,.126,.047)
for i in range(8):
    j=(i+1)%8
    loft(*[[loop[k] for loop in (outer,lip,mouth,inner)] for k in (i,j)],"cast")
save(5,"Roof")

# Brutalist upper termination, reverse-tapered cornice with a fly beam.
section(0,3.598,[(.008,.447),(.661,1.082),(.661,1.481),(.008,1.481)],"cement")
box(0,.027,1.561,3.598,.199,.162,"iron")
box(0,.007,1.738,3.598,.799,.202,"cement")
save(6,"Roof")

# Generated apartment towers. The light, unbroken slab edge at 200
# Central Park South contrasts with the recess behind the rail. Slab and
# metalwork batch together. Godot spans each run with a single sheet
# of glass to avoid overlaps at internal joints.
finish("citydeck", (1,1,1), .43, .14)
deck_material = palette["citydeck"]
nodes = deck_material.node_tree
pigment = nodes.nodes.new("ShaderNodeVertexColor")
pigment.layer_name = "Color"
nodes.links.new(pigment.outputs["Color"],nodes.nodes["Principled BSDF"].inputs["Base Color"])
deck_material.use_backface_culling = True

# Sloping underside, broad fascia, easing at the upper edge. The guard
# and handrail meet the next bay flush. Returns are fitted at runtime.
section(0,3.6,[(0,0),(1.235,0),(1.35,.048),(1.35,.196),
                (1.326,.22),(0,.22)],"citydeck")
cap_start = len(verts)
box(0,1.202,1.308,3.6,.104,.084,"citydeck")
post_start = len(verts)
for x in (-.9,.9):
    box(x,1.218,.743,.064,.073,1.046,"citydeck")
deck = save(1,"CityDeck")
deck.calc_loop_triangles()
assert len(deck.loop_triangles)<=60 and len(deck.materials)==1
assert min(v.co.y for v in deck.vertices)>=-1.35001 and max(v.co.y for v in deck.vertices)==0
paint = deck.color_attributes.new(name="Color",type="BYTE_COLOR",domain="CORNER")
for poly in deck.polygons:
    start = min(poly.vertices)
    if start<cap_start:
        rgb = "d3ccbf" if poly.normal.z>-.1 else "aca59c"
    elif start<post_start:
        rgb = "c3bbb0"
    else:
        rgb = "99938a"
    value = tuple(n/255 for n in bytes.fromhex(rgb))+(1,)
    for i in poly.loop_indices:
        paint.data[i].color_srgb = value

# Unit-height rolled centre cap for the generated Madison bay. The
# return sits behind the lip. Keep a 96 mm face even on wide bays.
def upright(profile, part, color):
    loft(*[[(x,-d,z) for x,d in profile] for z in (0,1)],"citydeck")
    mesh = save(1,part)
    paint = mesh.color_attributes.new(name="Color",type="BYTE_COLOR",domain="CORNER")
    for poly in mesh.polygons:
        for i in poly.loop_indices:
            paint.data[i].color_srgb = tuple(n/255 for n in bytes.fromhex(color))+(1,)

cap = [(.032,.003),(.032,.101),(.056,.101),(.056,.133),(.048,.143)]
upright(cap + [(-x,d) for x,d in reversed(cap)],"Stile","978f85")

# Fluted architectural metal. Three raised folds return to a recessed
# back plate, keeping even the narrowest stepped parapet a closed solid.
folds = [(-.5,0),(-.5,.026)]
for x in (-.33,0,.33):
    folds.extend([(x-.091,.026),(x-.047,.092),(x+.047,.092),(x+.091,.026)])
folds.extend([(.5,.026),(.5,0)])
upright(folds,"Flute","99866a")

out = Path(__file__).resolve().parents[1]/"assets/kit/postwar.glb"
bpy.ops.export_scene.gltf(filepath=str(out),export_format="GLB",export_animations=False,export_yup=True)
