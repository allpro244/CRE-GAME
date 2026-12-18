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
        "Loggia": (3.6,3.55,4,20)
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

mid = .52*3.55
def opening(ww,wh):
    return 1.8*ww, mid-1.775*wh, mid+1.775*wh

# Park-side apartments. Full-height picture light with narrower operable
# sidelights and a projecting wash sill over a through-wall convector.
finish("darkbronze", (.073,.054,.038), .39, .64)
finish("sage", (.085,.147,.111), .56, .13)
finish("leaf", (.071,.15,.043), .76)
finish("olive", (.159,.221,.071), .75)
w,b,t = opening(.68,.62)
section(0,2*w+.226,[(0,b+.018),(.232,b-.009),(.232,b-.105),(.178,b-.105),
                    (.178,b-.084),(0,b-.084)],"cast")
for sign in (-1,1):
    box(sign*w,.006,mid,.061,.078,t-b,"darkbronze")
    box(sign*w*.5,.005,mid,.069,.116,t-b,"darkbronze")
    box(sign*w*.75,.01,b+.653,w*.5-.061,.087,.041,"darkbronze")
    # Raised weather seal along the opening edge of the sidelight.
    box(sign*(w-.056),.006,mid,.019,.058,t-b-.096,"darkbronze")
for z in (b+.039,t-.029):
    box(0,.005,z,w*2,.079,.057,"darkbronze")
section(0,2*w+.089,[(.002,t+.025),(.126,t+.01),(.126,t-.023),
                   (.099,t-.023),(.099,t-.014),(.002,t-.009)],"darkbronze")
box(0,.004,.438,1.138,.041,.306,"darkbronze")
for i in range(5):
    z=.318+i*.058
    section(0,1.073,[(.045,z),(.098,z-.021),(.098,z+.002),(.045,z+.023)],"enamel")
box(0,.045,.437,.024,.054,.304,"darkbronze")
save(1)

# Rounded patio. The edge, rail and balusters follow the same two
# tangent quarter-circles, leaving space between neighbouring terraces.
def terrace_path(inset):
    r=.427-inset
    right=[(1.70-inset,0)]
    for i in range(6):
        a=i*pi/10
        right.append((1.273+r*cos(a),.923+r*sin(a)))
    return right+[(-x,d) for x,d in reversed(right)]

def plate(path,low,high,mat):
    loft(*[[(x,-d,z) for x,d in path] for z in (low,high)],mat)

def rail(inset,width,low,high,mat):
    outside=terrace_path(inset)
    inside=terrace_path(inset+width)
    for j in range(len(outside)-1):
        plate([outside[j],outside[j+1],inside[j+1],inside[j]],low,high,mat)

plate(terrace_path(.036),.047,.197,"cast")
plate(terrace_path(0),.128,.23,"cast")
rail(.061,.047,1.249,1.30,"iron")
rail(.071,.027,.312,.345,"iron")
posts = terrace_path(.0845)
for x,d in posts:
    box(x,max(0,d-.021),.741,.042,.042,1.044,"iron")
for s in (-1,1):
    for j in range(1,8):
        box(s*1.6155,j*.923/8-.009,.794,.018,.018,.924,"iron")
for j in range(1,23):
    box((j-11)*2.546/23,1.2565,.794,.018,.018,.924,"iron")

# A tapered powder-coated planter just inside the rail. Offset leaf
# clusters use low-poly spear profiles in two muted greens.
loft(*[[(-.977+sx*hw,-.952+sy*hd,z) for sx,sy in
       ((-1,-1),(1,-1),(1,1),(-1,1))]
       for hw,hd,z in ((.482,.135,.23),(.537,.18,.754))],"sage")
box(-.977,.756,.771,1.106,.392,.054,"sage")
box(-.977,.787,.802,1.042,.33,.011,"darkbronze")
for i in range(25):
    x=-1.436+i*.038
    d=.963+.079*sin(2.17*i)
    a=i*2.399
    h=.194+.084*sin(i*1.57)+.073*cos(i*2.8)
    length=.115+.048*cos(i*2.57)
    dx,dy=length*cos(a),length*sin(a)
    side=.058+.014*sin(i*1.78)
    points=[(x,-d,.798),
            (x+dx*.56-side*sin(a),-d+dy*.56+side*cos(a),.82+h*.69),
            (x+dx,-d+dy,.825+h),
            (x+dx*.56+side*sin(a),-d+dy*.56-side*cos(a),.82+h*.69)]
    loft(points,[(u,v,z+.009) for u,v,z in points],"olive" if i%3==0 else "leaf")
save(1,"Loggia")

# Sutton Place apartment terrace, cantilevered concrete with chamfered
# fascia and dark painted steel rail, returned at each end of the deck.
w,b,t = opening(.74,.79)
section(0,3.18,[(0,.107),(1.14,.107),(1.2,.16),(1.2,.309),
                (1.17,.329),(0,.329)],"cast")
box(0,1.2,.204,3.15,.009,.023,"iron")
for sign in (-1,1):
    box(sign*w/3,.009,mid,.046,.088,t-b,"iron")
    box(sign*1.515,.015,1.406,.05,1.13,.053,"iron")
    box(sign*1.515,.01,.443,.033,1.11,.032,"iron")
    for i in range(9):
        box(sign*1.515,.045+i*.117,.912,.021,.022,.912,"iron")
for i in range(28):
    post = i%9 == 0
    size = .044 if post else .019
    box((i-13.5)*3.03/27,1.12-size*.5,.858 if post else .912,
        size,size,1.06 if post else .93,"iron")
box(0,1.101,.443,3.06,.038,.032,"iron")
box(0,1.09,1.406,3.09,.06,.053,"iron")
save(2)

# Sixth Avenue. A continuous folded aluminum brow with shadow kerf and
# a two-part pressure cap on each third of the ribbon.
w,b,t = opening(.96,.59)
section(0,3.598,[(0,t+.27),(.315,t+.188),(.315,t+.018),(.278,t),(.03,t+.067),(0,t+.067)],"anodized")
box(0,.315,t+.065,3.598,.008,.018,"gasket")
section(0,3.598,[(0,b+.016),(.145,b-.007),(.145,b-.091),(0,b-.091)],"anodized")
for x in (-w,-w/3,w/3,w):
    box(x,.003,mid,.091,.052,t-b,"gasket")
    box(x,.055,mid,.048,.08,t-b,"anodized")
box(0,.006,b+.44,2*w,.034,.042,"anodized")
save(3)

# Madison Avenue. Projecting flanged bronze I mullions at half-bay
# centres and edges. Paired half flanges close the joints between modules.
w,b,t = opening(.88,.76)
for s in (-1,1):
    box(s*1.746,.003,1.775,.108,.048,3.546,"gunmetal")
    box(s*1.789,.051,1.775,.022,.221,3.546,"gunmetal")
    box(s*1.762,.272,1.775,.076,.029,3.546,"gunmetal")
    box(s*w,.004,mid,.068,.085,t-b,"gunmetal")
for z in (b,t):
    box(0,.005,z,2*w,.084,.052,"gunmetal")
box(0,.004,1.775,.127,.058,3.546,"gunmetal")
box(0,.062,1.775,.029,.126,3.546,"gunmetal")
box(0,.188,1.775,.092,.022,3.546,"gunmetal")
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

# Stuyvesant. Recessed fluted travertine, integrated vertical lanterns
# and a copper-edged canopy with a ribbed underside.
for s in (-1,1):
    box(s*2.916,0,1.48,.596,.35,2.96,"cast")
    box(s*2.916,.35,.14,.629,.086,.28,"gunmetal")
    for x in (2.662,2.718,3.113,3.168):
        box(s*x,.35,1.566,.028,.048,2.566,"cast")
sconces(2.914,.35,1.861,"gunmetal")
box(0,0,3.084,6.5,.49,.399,"cast")
section(0,6.277,[(0,2.75),(1.49,2.75),(1.49,2.968),(.01,3.023)],"gunmetal")
box(0,1.49,2.927,6.285,.06,.042,"bronze")
for j in range(-9,10):
    box(j*.286,.045,2.725,.05,1.409,.05,"bronze")
lamps([-.715,.715,-2.145,2.145],.812,2.75,"gunmetal")
save(1,"Lobby")

# Sutton. A canvas barrel marquee on a light bronze frame, with
# individual seam battens, external standards and a roll-down valance.
for s in (-1,1):
    box(s*2.94,.002,1.54,.577,.201,3.08,"cast")
    box(s*2.817,1.891,1.375,.078,.078,2.75,"bronze")
    box(s*2.817,1.86,.152,.14,.14,.304,"bronze")
    box(s*2.817,0,2.743,.109,2.113,.122,"bronze")
sconces(2.94,.203,1.894,"bronze")
def barrel(i,off):
    a=pi*(i/16-.5)
    return (3.24*sin(a),2.812+.47*cos(a)+off)
for i in range(16):
    elevation([barrel(i,0),barrel(i+1,0),barrel(i+1,.045),barrel(i,.045)],0,2.18,"spruce")
    if i%2:
        x,z=barrel(i,.047)
        box(x,.006,z,.032,2.163,.026,"spruce")
    x,z=barrel(i,.032)
    x2,z2=barrel(i+1,.032)
    elevation([(x,2.685),(x2,2.685),(x2,z2),(x,z)],2.135,.045,"spruce")
box(0,2.137,2.689,6.48,.063,.038,"bronze")
for d in (.49,1.742):
    box(0,d,2.833,5.71,.083,.069,"bronze")
    lamps([-1.72,0,1.72],d+.041,2.799,"bronze")
save(2,"Lobby")

# Sixth Avenue. Upswept aluminum aircraft wing, tension tiebacks,
# a concealed light trough and paired slim jamb caps.
section(0,6.5,[(0,2.65),(1.942,2.845),(2.04,2.944),(2.04,3.005),
               (1.954,3.035),(0,2.978)],"anodized")
box(0,2.04,2.974,6.489,.012,.034,"iron")
for s in (-1,1):
    for x in (2.688,3.159):
        box(s*x,0,1.4,.102,.24,2.8,"anodized")
    box(s*2.927,0,1.338,.368,.112,2.676,"iron")
    for x in (.819,2.784):
        section(s*x,.047,[(0,3.28),(1.77,2.995),(1.77,3.04),(0,3.327)],"iron")
        box(s*x,0,3.24,.135,.148,.216,"anodized")
sconces(2.927,.112,1.81,"anodized")
for d in (.417,.95,1.476):
    box(0,d,2.645+d*.10,5.248,.12,.063,"iron")
    for x in (-1.684,0,1.684):
        box(x,d+.016,2.606+d*.10,1.638,.087,.021,"opal")
save(3,"Lobby")

# Madison. Bronze return walls and a bright coffered underside,
# framed by a deep perimeter beam with a narrow gold-toned reveal.
for s in (-1,1):
    box(s*2.918,0,1.411,.612,.268,2.822,"gunmetal")
    for j in range(5):
        box(s*(2.679+.116*j),.268,1.445,.047,.118,2.795,"bronze")
    box(s*2.918,.269,.09,.624,.151,.18,"gunmetal")
sconces(2.916,.387,1.872,"gunmetal")
box(0,0,3.005,6.5,2.09,.408,"gunmetal")
box(0,2.09,2.874,6.5,.039,.035,"bronze")
for d in (.36,.934,1.508):
    for j in range(-4,5):
        box(.654*j,d,2.777,.64,.555,.049,"bronze")
        box(.654*j,d+.043,2.747,.554,.469,.017,"opal")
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
# Stuyvesant: stepped stone coping, copper cap and a central vent screen.
box(0,.015,.959,3.598,.199,.644,"cast")
box(0,.214,1.051,1.618,.016,.27,"gunmetal")
for z in (.963,1.049,1.135):
    box(0,.23,z,1.621,.065,.025,"gunmetal")
section(0,3.6,[(-.26,1.26),(.312,1.26),(.312,1.324),(-.26,1.362)],"gunmetal")
save(1,"Roof")

# Sutton: a slim roof garden balustrade above a cast fascia.
box(0,.026,.769,3.597,.264,.365,"cast")
box(0,.029,.978,3.6,.327,.069,"iron")
for j in range(12):
    box(-1.65+j*.3,.121,1.257,.032,.034,.509,"iron")
box(0,.104,1.536,3.6,.078,.062,"iron")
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

out = Path(__file__).resolve().parents[1]/"assets/kit/postwar.glb"
bpy.ops.export_scene.gltf(filepath=str(out),export_format="GLB",export_animations=False,export_yup=True)
