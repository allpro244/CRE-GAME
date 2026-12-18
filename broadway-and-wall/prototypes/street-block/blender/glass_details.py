"""blender -b -t 2 -P blender/glass_details.py
Local X along the facade, -Y outwards, Z up. All dimensions in metres.
"""
from math import cos, sin, pi
from pathlib import Path
import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
verts, faces, colors = [], [], []
rubber, shadow, steel, bright = "202529", "424c54", "929ea7", "c7d0d4"


def face(points, color):
    faces.append(list(range(len(verts), len(verts)+len(points))))
    verts.extend((x,-depth,z) for x,depth,z in points)
    colors.append(color)


def sleeve(a,b,colors):
    for i in range(len(a)):
        face([a[i-1],a[i],b[i],b[i-1]],colors[i % len(colors)])


def extrusion(w,back,front,bevel,body,lip,lo=0,hi=3.55,cx=0,horizontal=False):
    # Six-sided cross section including the two machined front arrises.
    def loop(z):
        profile=[(-w,back),(-w,front-bevel),(-w+bevel,front),
                 (w-bevel,front),(w,front-bevel),(w,back)]
        return [(z,d,-x-cx) if horizontal else (x+cx,d,z) for x,d in profile]
    a,b=loop(lo),loop(hi)
    sleeve(a,b,[shadow,body,lip,body,lip,body])
    face(a[::-1],shadow)
    face(b,body)


def plate(points,back,front,paint,bevel):
    a=[(x,back,z) for x,z in points]
    b=[(x,front-bevel,z) for x,z in points]
    k=1.0-bevel/max(max(abs(x),abs(z)) for x,z in points)
    c=[(x*k,front,z*k) for x,z in points]
    sleeve(a,b,[shadow])
    sleeve(b,c,[bright])
    face(c,paint)
    face(a[::-1],shadow)


def finish(name, rough, metal):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    assert not mesh.validate()
    attr=mesh.color_attributes.new(name="Color",type="BYTE_COLOR",domain="CORNER")
    for poly,c in zip(mesh.polygons,colors):
        rgb=tuple(t/255 for t in bytes.fromhex(c))+(1,)
        for i in poly.loop_indices:
            attr.data[i].color_srgb=rgb
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    tree=mat.node_tree
    shader=tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value=rough
    shader.inputs["Metallic"].default_value=metal
    color=tree.nodes.new("ShaderNodeVertexColor")
    color.layer_name="Color"
    tree.links.new(color.outputs["Color"],shader.inputs["Base Color"])
    mat.use_backface_culling=True
    mesh.materials.append(mat)
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    print(name,tuple(round(v,3) for v in obj.dimensions),sum(len(f)-2 for f in faces))
    verts.clear()
    faces.clear()
    colors.clear()


# Dark pressure gasket, bronze nose with hairline inset and a spring joint.
extrusion(.074,.280,.298,.004,rubber,shadow)
extrusion(.054,.298,.358,.007,"745e49","b29a75",.004,3.546)
extrusion(.019,.358,.363,.002,"433930","907455",.008,3.542)
finish("BronzeCap",.31,.69)

# The diamond aligns with the crossing braces. A central folded cover
# protects the four diagonal splice plates and their recessed hex studs.
def diamond(radius):
    return [(-radius,0),(0,-radius/.64),(radius,0),(0,radius/.64)]


plate(diamond(.615),.008,.104,shadow,.012)
plate(diamond(.584),.104,.164,steel,.032)
plate(diamond(.282),.164,.212,shadow,.008)
plate(diamond(.256),.212,.258,bright,.032)
for sx in (-1,1):
    for sz in (-1,1):
        for x,z in [(.125,.474),(.308,.193)]:
            # Six flat facets on each shoulder bolt.
            loop=[(sx*x+.036*cos(i*pi/3),.166,sz*z+.036*sin(i*pi/3)) for i in range(6)]
            cap=[(sx*x+.029*cos(i*pi/3),.194,sz*z+.029*sin(i*pi/3)) for i in range(6)]
            sleeve(loop,cap,[shadow])
            face(cap,bright)
finish("DiagridNode",.30,.62)

# Horizontal cap, one metre per module. The lower lip sheds water.
def rail(w,back,front,bevel,body,lip,center=0,x=.5):
    extrusion(w,back,front,bevel,body,lip,-x,x,-center,True)


rail(.061,.002,.028,.004,rubber,shadow)
rail(.043,.028,.107,.008,steel,bright,0,.497)
rail(.008,.107,.124,.003,shadow,bright,-.032,.497)
rail(.006,.107,.109,.001,rubber,shadow,-.016,.038)
finish("HarborTransom",.34,.60)

# The blade sits on the fold ridge. Dark thermal break and a narrow
# polished leading edge on a deep satin aluminium web.
extrusion(.080,.0,.056,.009,rubber,shadow)
extrusion(.032,.056,.370,.010,"75838e",bright,.003,3.547)
extrusion(.045,.370,.413,.014,steel,bright,.003,3.547)
finish("FacetFin",.27,.67)

# Prism. The silver perimeter on Manhattan's Hearst Tower provides a
# quiet horizontal stop for the diagrid. A single folded section turns
# down into a broad steel fascia below the recessed intake blades.
# Scale only X to the local half-diamond span (typically 9.12 m).
# Each (depth, height, finish) describes the edge ending at that point.
profile=[(.002,-.34,shadow),(.002,1.24,shadow),(.416,1.24,bright),
         (.49,1.181,steel),(.49,.988,bright),(.447,.942,steel),
         (.156,.942,shadow)]
for h in (.804,.602,.400):
    profile.extend([(.156,h,rubber),(.317,h-.063,"6b7983"),
                    (.317,h-.101,steel),(.156,h-.061,shadow)])
profile.extend([(.156,.192,rubber),(.377,.192,steel),(.464,.113,bright),
                (.464,-.176,"a8b3b9"),(.365,-.292,steel),(.122,-.34,shadow)])
left,right=[[(x,d,z) for d,z,_ in profile] for x in (-.5,.5)]
sleeve(left,right,[paint for _,_,paint in profile])
face(left[::-1],shadow)
face(right,shadow)

# Three tapered stiffeners align to the three curtain-wall bays. Split
# the end supports between neighbouring modules to avoid double-width
# joints. Keep relief behind the projecting drip edge.
for x in (-.5,-1/6,1/6,.5):
    def cheek(z,w,d):
        lo=max(-.5,x-w)
        hi=min(.5,x+w)
        return [(lo,.15,z),(lo,d,z),(hi,d,z),(hi,.15,z)]
    foot=cheek(.186,.011,.373)
    head=cheek(.950,.006,.401)
    sleeve(foot,head,[rubber,shadow,steel,shadow])
    face(foot[::-1],shadow)
    face(head,steel)
assert all(abs(x)<=.5 and -.49<=y<0 and -.34<=z<=1.24 for x,y,z in verts)
finish("PrismCoping",.34,.60)

out=Path(__file__).resolve().parents[1]/"assets/kit/glass_details.glb"
bpy.ops.export_scene.gltf(filepath=str(out),export_format="GLB",export_cameras=False,
                          export_animations=False,export_yup=True)
