"""blender -b -t 2 -P blender/italianate.py -- /tmp/Italianate.blend
Local X along the facade, -Y outwards, Z up. The sash opening is 1.4 x 2.1 m.
Study: Wikimedia Commons File:Harlem, New York brownstones.jpg
"""
from math import sin, cos, pi
from pathlib import Path
from random import Random
import sys
import bpy
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
verts, faces, colors = [], [], []
wood, edge, iron, brass = "503426", "85583b", "27302f", "c79b50"


def face(points, color):
    faces.append(list(range(len(verts), len(verts)+len(points))))
    verts.extend((x,-y,z) for x,y,z in points)
    colors.append(color)


def rod(p, q, r, color, sides=6, tip=None):
    p,q = Vector(p),Vector(q)
    d = (q-p).normalized()
    u = d.orthogonal().normalized()
    v = d.cross(u)
    ring = [u*cos(i*2*pi/sides)+v*sin(i*2*pi/sides) for i in range(sides)]
    a = [p+r*w for w in ring]
    b = [q+(tip if tip is not None else r)*w for w in ring]
    for i in range(sides):
        face([a[i-1],a[i],b[i],b[i-1]],color)
    face(b,color)
    face(a[::-1],color)


def box(x,y,z,w,d,h,c):
    a,b = x-w/2,x+w/2
    l,r = y-d/2,y+d/2
    low,high = z-h/2,z+h/2
    loop = [(a,l),(a,r),(b,r),(b,l)]
    face([(i,j,high) for i,j in loop],c)
    face([(i,j,low) for i,j in loop[::-1]],c)
    for i,(s,t) in enumerate(loop):
        u,v = loop[i-1]
        face([(u,v,low),(s,t,low),(s,t,high),(u,v,high)],c)


def finish(name, x, z, rough=.6, metal=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    attr = mesh.color_attributes.new(name="Color",type="BYTE_COLOR",domain="CORNER")
    for poly,c in zip(mesh.polygons,colors):
        rgb = tuple(t/255 for t in bytes.fromhex(c))+(1,)
        for i in poly.loop_indices:
            attr.data[i].color_srgb = rgb
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    tree = mat.node_tree
    shader = tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = rough
    shader.inputs["Metallic"].default_value = metal
    color = tree.nodes.new("ShaderNodeVertexColor")
    color.layer_name = "Color"
    tree.links.new(color.outputs["Color"],shader.inputs["Base Color"])
    mat.use_backface_culling = False
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = (x,0,z)
    verts.clear()
    faces.clear()
    colors.clear()


# Recessed glass and interiors are supplied by the animated wall shader.
for s in [-1,1]:
    box(s*.67,.038,.98,.065,.09,1.96,"362d27")
    box(s*.626,.066,.98,.018,.047,1.92,"94745a")
for z in [.04,1.02]:
    box(0,.05,z,1.35,.09,.072,"49382d")
    box(0,.10,z+.025,1.35,.022,.015,"907155")
for i in range(-8,8):
    def point(j):
        return (j*.085,.056,2.065-.154*(j*.085/.7)**2)
    rod(point(i),point(i+1),.038,"49382d",4)
box(0,.045,1.035,.031,.038,2.04,"695441")
finish("Sash",0,4,.38)

# Paired walnut leaves, fielded panels, divided transom, glazed sidelights.
for s in [-1,1]:
    x = .307*s
    box(x,.045,1.62,.61,.092,1.89,wood)
    for z,h in [(1.06,.56),(1.56,.22),(2.08,.68)]:
        box(x,.104,z,.46,.035,h,edge)
        box(x,.129,z,.407,.021,h-.048,"35241c")
        box(x,.144,z,.354,.025,h-.104,"334341" if z>2 else "724630")
        if z>2:
            box(x,.162,z,.021,.025,h-.104,wood)
            box(x,.162,z,.36,.025,.024,wood)
    box(x,.108,.751,.50,.03,.075,"9b7c48")
    box(.642*s,.116,1.805,.067,.09,2.27,wood)
    box(.084*s,.154,1.52,.062,.015,.24,brass)
    rod((.084*s,.16,1.56),(.084*s,.224,1.56),.028,brass,10,.045)
    # Cast lantern with tapered hood.
    x=1.102*s
    box(x,.064,2.34,.115,.14,.38,iron)
    box(x,.186,2.34,.19,.20,.30,"ecd4a4")
    for a in [-1,1]:
        box(x+a*.092,.29,2.34,.018,.024,.32,iron)
    rod((x,.19,2.50),(x,.19,2.62),.198,iron,8,.045)
    rod((x,.19,2.12),(x,.19,2.19),.048,iron,8,.155)
for z in [2.55,2.907]:
    box(0,.105,z,1.35,.13,.075,edge)
for k in range(-2,3):
    box(.21*k,.108,2.73,.026,.035,.30,wood)
finish("Portal",0,0,.41,.14)

# Scrolls follow the 30 cm tread and 17 cm rise of the existing steps kit.
for side in [-1,1]:
    x = side*1.01
    for j in range(4):
        y = .975+.225*j
        z = 1.16-.1275*j
        for k in range(12):
            def curl(i):
                t=i*pi/6
                return (x+side*.047,y+.103*cos(t),z+.19*sin(t)-.057*cos(t))
            rod(curl(k),curl(k+1),.012,iron,4)
    for z,r,h in [(1.32,.087,.06),(1.38,.057,.08),(1.46,.082,.09)]:
        rod((x,1.79,z),(x,1.79,z+h),r,iron,8,r*.58)
    for y in [.37,.78]:
        rod((x,y,.78),(x,y,1.70),.028,iron)
    rod((x,.05,1.70),(x,.9,1.70),.036,iron,8)
finish("Scroll",2.8,0,.43,.56)

# Modillions and a shell on each lintel. Neutral stone tinted by instance.
for s in [-1,1]:
    for i in range(3):
        box(.795*s,.172+i*.024,1.94+i*.069,.128+i*.025,.073,.066,"cbbaa6")
    for j in range(4):
        box(s*(.16+j*.184),.232,2.207,.075,.076,.073,"e9dfcf")
for k in range(-4,5):
    rod((0,.205,2.06),(.112*sin(.28*k),.21,2.078+.139*cos(.28*k)),.01,"efdfc8",5,.022)
finish("Carving",2.8,4)

for j in range(9):
    box((j-4)*.148,.39,-.465,.078,.34,.097,"eedbc3")
box(0,.923,-.245,1.35,.06,.044,"dec9af")
box(0,.934,-.137,1.35,.076,.033,"ffefdb")
finish("Dentils",0,7)

for variant in range(2):
    rng=Random(43+variant)
    pick=rng.choice
    rand=rng.uniform
    box(0,.276,.112,1.24,.326,.225,"35483e")
    box(0,.277,.226,1.29,.36,.04,"536358")
    box(0,.275,.25,1.19,.283,.014,"392e23")
    for x in [-.48,.48]:
        box(x,.215,-.03,.048,.47,.05,iron)
        rod((x,.035,-.235),(x,.394,-.045),.021,iron,4)
    finish("Box"+str(variant),5+variant*2,4)
    for j in range(48):
        p=Vector((rand(-.57,.57),rand(.18,.37),.249))
        q=p+Vector((rand(-.105,.105),rand(-.055,.175),rand(.085,.32)))
        if j<9:
            q.y=.50
            q.z=rand(.015,.22)
            mid=Vector((p.x,.48,.34))
            rod(p,mid,.005,"435833",3)
            p=mid
        rod(p,q,.005,"476039",3)
        for k in range(4):
            a=p.lerp(q,.4+.195*k)
            t=k*2.4+j
            tip=a+Vector((cos(t)*.107,sin(t)*.092,rand(-.07,.053)))
            mid=a.lerp(tip,.52)
            u=Vector((-sin(t)*.044,cos(t)*.044,.025))
            # Curved edges and a folded midrib give the trailing ivy a
            # readable silhouette even when viewed against dark glass.
            color=pick(["385c38","56733b","486b3e","729353","456b3e"])
            ridge=mid+Vector((0,.014,.016))
            for side in (-1,1):
                rim=[a,a.lerp(tip,.25)+u*.71*side,mid+u*.85*side,
                     a.lerp(tip,.73)+u*.54*side,tip]
                for start,end in zip(rim,rim[1:]):
                    face([start,end,ridge],color)
        if j>=9 and j%3==0:
            for flower in range(3):
                c=q+Vector((rand(-.04,.04),.018,rand(0,.06)))
                tint=pick(["bb4142","c95856","eb9885"] if not variant else ["d4909c","ffe9dc","fff5df"])
                for k in range(5):
                    t=k*2*pi/5
                    u=Vector((cos(t),.34*sin(t),sin(t)))
                    v=Vector((-sin(t),0,cos(t)))
                    face([c,c+.019*u-.014*v,c+.034*u-.011*v,
                          c+.037*u,c+.034*u+.011*v,c+.019*u+.014*v],tint)
                rod(c,c+Vector((0,.01,0)),.009,"deb858",5)
    finish("Garden"+str(variant),5+variant*2,4)

out=Path(__file__).resolve().parents[1]/'assets/kit/italianate.glb'
bpy.ops.export_scene.gltf(filepath=str(out),export_format='GLB',export_cameras=False,
                          export_animations=False,export_yup=True)
if '--' in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index('--')+1])
