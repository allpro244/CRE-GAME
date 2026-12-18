"""Blender --background --factory-startup --python this_script.py from street-block."""
import bpy, os
bpy.ops.wm.read_factory_settings(use_empty=True)
# One material per instance batch. Keep cast stone matte and let
# the folded edges of the curtain wall catch narrow highlights.
def finish(name, roughness, metallic):
    material=bpy.data.materials.new(name)
    # glTF reads the Principled node, not the viewport swatch.
    material.use_nodes=True
    bsdf=material.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value=roughness
    bsdf.inputs["Metallic"].default_value=metallic
    return material

kit_stone=finish("Cast stone",.72,0)
kit_ceramic=finish("Glazed terra cotta",.35,0)
kit_steel=finish("Satin metal",.31,.52)
kit_paint=finish("Enamel",.42,.14)
def part(name):
    global title,verts,faces,colors
    title,verts,faces,colors=name,[],[],[]
def box(x,y,z,width,depth,height,hex):
    offset=len(verts)
    for k in [-1,1]:
        for j in [-1,1]:
            for i in [-1,1]:
                verts.append((x+i*width/2,-y+j*depth/2,z+k*height/2))
    for face in [(0,2,3,1),(4,5,7,6),(0,1,5,4),(1,3,7,5),(3,2,6,7),(2,0,4,6)]:
        faces.append([offset+n for n in face])
    colors.extend([tuple(c/255 for c in bytes.fromhex(hex))+(1,)]*8)
def end():
    m=bpy.data.meshes.new(title)
    m.from_pydata(verts,[],faces)
    mat=kit_paint
    if title.startswith(("Outrigger","Kent","GlassPortal","ScreenPier","ScreenBlade","BKMarquee")):
        mat=kit_steel
    elif title.startswith(("ORNBayard","BK","Screen")):
        mat=kit_ceramic
    elif title.startswith("PW"):
        mat=kit_stone
    m.materials.append(mat)
    attr=m.color_attributes.new(name='Color',type='BYTE_COLOR',domain='POINT')
    for c,v in zip(attr.data,colors):
        c.color_srgb=v
    m.update()
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(title,m))

# Bleecker Street and Broadway, Manhattan. Extruded arch mouldings and
# modelled floral reliefs, all in a single material per instanced part.
from math import sin, cos, pi

def orn_loop(points, tint):
    first=len(verts)
    for x,d,z in points:
        verts.append((x,-d,z))
    colors.extend([tuple(c/255 for c in bytes.fromhex(tint))+(1,)]*(len(verts)-first))
    return list(range(first,len(verts)))

def orn_strip(rings):
    for a,b in zip(rings,rings[1:]):
        for i in range(len(a)-1):
            faces.append((a[i],a[i+1],b[i+1],b[i]))

def orn_arch(cx,cz,rx,rz,profile,n=16,turns=1):
    # Extrude from outer margin to inside reveal. The last strip turns
    # underneath, so the arched soffit is visible from street level.
    rings=[]
    for dr,d,tint in profile:
        rings.append(orn_loop([(cx+(rx+dr)*cos(i*pi*turns/n),d,cz+(rz+dr)*sin(i*pi*turns/n))
                              for i in range(n+1)],tint))
    orn_strip(rings)

def orn_lathe(x,d,stages,n=12):
    rings=[]
    for z,r,tint in stages:
        rings.append(orn_loop([(x+r*sin(i*2*pi/n),d+r*cos(i*2*pi/n),z) for i in range(n+1)],tint))
    orn_strip(rings)

def orn_flower(x,d,z,w,h,petals=8):
    # A raised, folded ceramic rosette. Alternating outer and valley
    # points carve each leaf without the blocky steps of a box relief.
    n=2*petals
    def outline(scale,project,tint):
        return orn_loop([(x+w*scale*(1 if i%2==0 else .55)*cos(i*2*pi/n),d+project,
                          z+h*scale*(1 if i%2==0 else .55)*sin(i*2*pi/n)) for i in range(n+1)],tint)
    rim=outline(1,0,"a69478")
    folds=outline(.83,.081,"eee4ce")
    center=outline(.36,.062,"b9a785")
    orn_strip([rim,folds,center])
    tip=orn_loop([(x,d+.147,z)],"fff2d5")[0]
    for i in range(n):
        faces.append((center[i],center[i+1],tip))

# Bayard-Condict. Tall bundled ceramic ribs and paired sash windows.
part("ORNBayardPier")
box(0,.098,.5,.469,.196,1,"c6b9a0")
for sign in (-1,1):
    orn_lathe(.137*sign,.212,[(0,.092,"ded0b5"),(1,.092,"e1d5c0")],10)
orn_lathe(0,.272,[(0,.111,"e3d7c1"),(1,.111,"f2e8d4")])
end()

part("ORNBayardPanel")
box(0,.065,.026,3.841,.13,.846,"b8a487")
box(0,.089,.045,3.726,.115,.674,"938065")
for side in (-1,1):
    x=.958*side
    orn_flower(x,.145,.049,.376,.342)
    for sign in (-1,1):
        orn_flower(x+sign*.586,.144,.049,.237,.211,5)
for z,d,h,tint in [(-.403,.178,.106,"dfd1b9"),(.431,.181,.099,"d9c9aa"),
                    (.518,.269,.082,"bbae91"),(.602,.316,.086,"efe2c9")]:
    box(0,d*.5,z,3.87,d,h,tint)
orn_lathe(0,.075,[(.637,.119,"c6b897"),(.756,.084,"efe3c8"),(2.92,.084,"e6d9bf"),
                   (3.02,.115,"c4ad87"),(3.11,.136,"e9dcc5")],10)
end()

# The paired half-rounds rest under one larger, shallow discharging arch.
# The central oculus, clay hood, and scalloped pierced crest stop the ribs.
part("ORNBayardTracery")
for sign in (-1,1):
    orn_arch(.941*sign,2.081,.856,.82,[(.144,.039,"a39175"),(.113,.19,"c7b899"),
             (.066,.233,"f5e9cd"),(-.012,.21,"d4c5a9"),(-.012,.012,"8c7b66")])
    box(sign*1.821,.091,1.341,.128,.182,1.48,"e2d3bd")
    box(sign*1.795,.132,2.055,.291,.264,.135,"eadcc5")
orn_arch(0,2.128,1.881,1.205,[(.154,.098,"b5a489"),(.104,.293,"e7d9bf"),
         (.022,.316,"f3e6cf"),(-.022,.101,"b8ab91")],24)
orn_arch(0,2.94,.266,.266,[(.082,.15,"a29078"),(.043,.284,"fff3de"),
             (-.017,.301,"dfceb0"),(-.02,.085,"8f7959")],24,2)
for sign in (-1,1):
    orn_flower(.372*sign,.144,2.967,.124,.149,5)
box(0,.114,2.098,.337,.228,.176,"eaddc5")
end()

part("ORNBayardCrest")
box(0,.137,.095,4.44,.274,.463,"c8b99f")
box(0,.299,.348,4.44,.598,.152,"ead8b8")
box(0,.411,.459,4.44,.822,.083,"f2e8d4")
box(0,.379,.538,4.44,.758,.085,"ad9d7e")
for s in (-1,1):
    for x in (.604,1.074,1.523):
        orn_flower(s*x,.144,.096,.195,.21,7)
    box(s*1.91,.202,-.211,.311,.404,.806,"b19d7e")
    box(s*1.91,.313,.079,.426,.626,.371,"e1d2b6")
    orn_flower(s*1.91,.627,.057,.218,.283)
    orn_arch(s*.453,.562,.433,.32,[(.094,.248,"d5c5a7"),(.026,.462,"efdec6"),(-.031,.225,"bba57f")],10)
orn_flower(0,.217,.945,.449,.501,9)
box(0,.131,.762,.437,.261,.391,"cebb99")
end()

# Broadway cast iron. Turned Doric shafts with a moulded foot and
# spreading bell, recessed rosettes at the haunches and deep archivolts.
part("ORNIronShaft")
box(0,.113,.093,.343,.226,.186,"b7aa90")
orn_lathe(0,.166,[(.14,.196,"e9ddc5"),(.195,.196,"d2bf9f"),(.221,.143,"a6977a"),
                   (.259,.172,"f4e7cf"),(.295,.127,"cbbca1"),(.772,.115,"eaddc6"),
                   (1,.106,"b9a481")])
end()

part("ORNIronCapital")
orn_lathe(0,.166,[(-.216,.111,"a6977a"),(-.193,.147,"ebdfc7"),(-.163,.147,"b39d77"),
                   (-.134,.126,"ddd0b2"),(-.033,.21,"e6d5b7"),(.006,.231,"e6dbc8")])
box(0,.205,.017,.487,.467,.071,"ebdfcc")
box(0,.227,.078,.545,.481,.054,"c7b797")
end()

part("ORNIronArch")
orn_arch(0,0,1,1,[(.235,.022,"9a8a6e"),(.228,.216,"cdbfa7"),(.199,.269,"f3e8d4"),
                  (.15,.223,"b29d7c"),(.102,.202,"d3c4a4"),(.054,.294,"f6eede"),
                  (.001,.318,"d8cbb3"),(.001,.006,"867556")],18)
for sign in (-1,1):
    orn_flower(sign*1.181,.081,.824,.174,.171,7)
end()

part("ORNIronBelt")
for z,d,h,tint in [(-.283,.346,.086,"e6d7bd"),(-.192,.279,.111,"b9a683"),
                    (-.043,.185,.201,"968366"),(.083,.262,.071,"d4c6aa"),
                    (.149,.316,.073,"b8a489"),(.243,.453,.115,"f3e7cf")]:
    box(0,d*.5,z,2.85,d,h,tint)
for j in range(-4,5):
    box(j*.312,.128,-.041,.11,.199,.185,"e1d2b5")
box(0,.189,-.461,.186,.378,.386,"d6c9b0")
box(0,.214,-.406,.286,.428,.119,"e7d9bf")
end()

# Scalloped oval guard between paired uprights on the first gallery.
part("ORNIronGallery")
box(0,.361,.289,2.85,.722,.136,"584f43")
box(0,.362,.352,2.85,.766,.096,"dfd4bd")
for z in (.467,1.252):
    box(0,.655,z,2.85,.054,.054,"393a36")
for j in range(-3,4):
    x=j*.396
    box(x,.654,.857,.03,.033,.925,"323732")
    orn_arch(x,.863,.154,.279,[(.019,.639,"4d514c"),(.018,.683,"635b4f"),
             (-.016,.683,"393b35"),(-.016,.64,"272d29")],14,2)
box(0,.653,1.334,2.85,.102,.072,"504437")
end()

part("ORNIronCrown")
box(0,.152,-.028,2.85,.304,.386,"837458")
for z,d,h,t in [(-.341,.424,.091,"d6c6aa"),(-.246,.348,.128,"f0e4cc"),
                 (.221,.682,.146,"c7b396"),(.347,.887,.117,"ebdcc1"),
                 (.438,.991,.081,"f7eddf"),(.534,.878,.119,"ad997e")]:
    box(0,d*.5,z,2.85,d,h,t)
for j in range(-5,6):
    box(j*.252,.269,.083,.113,.356,.198,"e1d2b9")
for side in (-1,1):
    x=side*1.172
    box(x,.294,-.183,.251,.588,.624,"baaa8e")
    box(x,.398,.056,.343,.796,.209,"e1d5bd")
    orn_flower(x,.592,-.227,.146,.199,7)
end()

part("ORNCanopy")
box(0,.747,2.976,5.816,1.494,.139,"233935")
for x in (-2.619,-1.309,0,1.309,2.619):
    box(x,.781,2.886,.074,1.404,.098,"344943")
for x in (-1.963,-.654,.654,1.963):
    box(x,.772,2.892,1.154,1.244,.074,"bfad8b")
box(0,1.522,3.015,5.866,.081,.057,"947d5e")
for x in (-2.719,2.719):
    orn_lathe(x,1.289,[(0,.126,"48514a"),(.276,.126,"313d38"),(.343,.069,"ad9369"),
                       (2.662,.062,"263830"),(2.826,.143,"9b895f"),(2.958,.164,"283930")])
end()

# Cast travertine capitals and folded balcony pans. XZ profiles face
# the street at -Y in Blender; XY plans are defined in local bay metres.
def pw_cast(profile, start, stop, color, plan=False):
    n=len(profile)
    base=len(verts)
    for d in [start,stop]:
        verts.extend([(x,-v,d) if plan else (x,-d,v) for x,v in profile])
    colors.extend([tuple(c/255 for c in bytes.fromhex(color))+(1,)]*(2*n))
    ids=list(range(base,base+n))
    area=sum(x*b-a*y for (x,y),(a,b) in zip(profile,profile[1:]+profile[:1]))
    if (area<0)!=plan:
        ids.reverse()
    faces.extend([ids[::-1],[i+n for i in ids]])
    for i,j in zip(ids,ids[1:]+ids[:1]):
        faces.append([i,j,j+n,i+n])

# Fluted blades and bronze reveals. The centre seam between blades
# is a deliberate vertical shadow joint between adjacent precast units.
part("PW7")
for s in (-1,1):
    box(s*1.88,.267,.5,.40,.514,1,"62594e")
    pw_cast([(s*x,d) for x,d in [(1.68,.33),(2.09,.33),(2.09,.96),(2.01,1.13),(1.83,1.13),(1.68,.83)]],0,1,"d1c6ae",True)
    box(s*1.906,1.14,.5,.061,.028,1,"a39a85")
    box(s*1.635,.151,.5,.070,.29,1,"78644c")
    box(s*.574,.076,.5,.058,.14,1,"594c3d")
    box(s*.574,.148,.5,.037,.016,1,"978368")
end()

# Lincoln Center. Flaring cast capitals cradle a bronze-framed light
# shelf, with an open shadow slot under the front coping.
part("PWLintel7")
box(0,.482,-.154,3.40,.94,.30,"726754")
box(0,1.056,-.16,3.50,.24,.26,"d3c8b2")
box(0,1.162,-.018,4.19,.16,.065,"dfd6bf")
box(0,.988,-.324,3.44,.19,.055,"4d493f")
for s in (-1,1):
    flare=[(s*x,z) for x,z in [(.42,-.28),(.84,-.36),(1.14,-.51),(1.41,-.78),(1.60,-1.16),(1.68,-1.66),(1.78,-1.66),(1.78,-.28)]]
    pw_cast(flare,.21,1.023,"c5baa3")
    pw_cast([(s*x,z) for x,z in [(.91,-.28),(1.28,-.46),(1.55,-.77),(1.735,-1.19),(1.735,-.28)]],1.023,1.103,"d7cdb8")
    box(s*1.90,1.14,-.20,.37,.136,.38,"c2b69d")
end()

part("PWCrown7")
box(0,.29,1.31,4.196,.535,2.60,"413e37")
for i in range(9):
    box(0,.638,.31+i*.249,4.195,.197,.083,"82725b")
for s in (-1,1):
    box(s*1.9,.872,1.29,.366,.66,2.57,"d5cbb5")
    box(s*1.894,1.215,1.29,.119,.054,2.57,"b3a894")
    box(s*.63,.773,1.29,.082,.13,2.57,"a99574")
box(0,.74,2.647,4.196,1.45,.181,"998d78")
box(0,1.391,2.78,4.196,.233,.207,"ddd0b7")
box(0,.765,2.926,4.196,1.511,.097,"bcb39f")
end()

# Roosevelt Island. Bronze drip flashings and broad, operable lights.
part("PW8")
box(0,.12,0,2.93,.226,.105,"c1b6a0")
box(0,.238,-.032,2.95,.035,.036,"655f54")
for s in (-1,1):
    box(s*1.35,.064,1.74,.086,.105,2.79,"574f45")
box(0,.111,3.148,2.89,.205,.086,"928875")
end()

# Folded precast parapet with chamfered corners, open steel guard and
# recessed kick plate. The duplex divider doubles as a privacy screen.
part("PWLoggia8")
outline=[(-1.89,.009),(1.89,.009),(1.89,1.68),(1.28,2.25),(-1.28,2.25),(-1.89,1.68)]
pw_cast(outline,-.158,.064,"aea99f",True)
pw_cast([(x*.98,d*.977) for x,d in outline],.065,.144,"766f61",True)
for s in (-1,1):
    pw_cast([(s*x,d) for x,d in [(1.29,2.246),(1.89,1.677),(1.89,1.447),(1.14,2.137)]],.063,.783,"bcb6a7",True)
    box(s*1.73,.848,3.534,.265,1.67,6.862,"afa794")
    box(s*1.73,1.69,3.534,.215,.06,6.862,"d0c5ac")
    box(s*1.526,.848,3.55,.155,1.686,.157,"736d62")
    box(s*1.55,1.513,3.55,.064,.181,6.83,"443e39")
    box(s*1.326,2.13,.918,.073,.094,.69,"343939")
    box(s*1.795,1.663,.918,.073,.094,.69,"343939")
    pw_cast([(s*x,d) for x,d in [(1.28,2.19),(1.84,1.667),(1.82,1.57),(1.245,2.11)]],1.201,1.267,"383c3e",True)
box(0,2.099,.498,2.66,.142,.714,"7f796f")
box(0,2.189,.52,2.60,.065,.593,"a69c88")
box(0,2.12,.852,2.65,.228,.068,"c9bfaa")
box(0,2.14,1.235,2.681,.084,.067,"3c4140")
for x in (-.89,-.445,0,.445,.89):
    box(x,2.142,1.039,.032,.041,.326,"484944")
end()

part("PWGallery8")
box(0,.36,.011,3.22,.712,.135,"a49a88")
box(0,.645,.43,3.02,.087,.68,"585953")
box(0,.65,1.066,3.13,.071,.055,"424848")
for x in (-1.515,-.755,0,.755,1.515):
    box(x,.684,.556,.039,.059,.981,"383d3e")
for s in (-1,1):
    box(s*1.505,.334,.44,.068,.64,.764,"aaa392")
    box(s*1.52,.335,1.066,.062,.606,.056,"403f3c")
end()

part("PWPlanter8")
box(0,1.91,.772,1.66,.302,.331,"534739")
for i,z in enumerate((.21,.26,.33,.206,.36,.27,.18)):
    box((i-3)*.218,1.93+.049*(i%3),.918+z*.5,.256,.281,z,("526449","6c764f","455742")[i%3])
end()

part("PWCrown8")
box(0,.506,.11,3.993,1.009,.208,"a29380")
box(0,.925,.238,3.988,.24,.085,"cec2ad")
box(0,.222,.76,3.995,.41,.95,"655e54")
for j in range(5):
    box(0,.48,.376+j*.188,3.992,.127,.06,"998e7d")
for s in (-1,1):
    box(s*1.776,.59,.837,.421,.646,1.136,"aa9f8b")
box(0,.636,1.369,3.996,1.268,.15,"b9ae9d")
box(0,.71,1.477,3.995,1.409,.086,"625e56")
end()

for index,metal,soffit in [(7,"625848","bfb5a0"),(8,"343e3e","ae9e85")]:
    part("PWLobby"+str(index))
    box(0,1.42,3.092,5.86,2.82,.18,metal)
    box(0,1.40,2.98,5.65,2.654,.046,soffit)
    box(0,2.837,3.179,5.9,.084,.051,"aba89e")
    for x in (-2.40,-.8,.8,2.4):
        box(x,2.40,2.94,.26,.21,.035,"ebe1c6")
        box(x,1.18,2.94,.26,.21,.035,"ebe1c6")
    for sign in (-1,1):
        box(sign*2.77,2.226,1.55,.145,.157,2.9,metal)
        box(sign*2.77,2.226,.158,.205,.205,.213,"858276")
        box(sign*2.77,2.226,2.791,.30,.267,.318,soffit)
    end()

# Times Square. Pearl ceramic baguettes mounted on twin carrier rails.
# Each unit spans two 3.05 m bays. Rails remain behind the illuminated edge.
part("ScreenShade")
for x in (-1.525,1.525):
    box(x,.258,.14,.108,.51,.15,"536069")
    box(x,.46,.22,.077,.122,1.46,"737f83")
for z,depth in [(-.38,.135),(-.145,.175),(.07,.205),(.275,.19),(.51,.154),(.82,.13)]:
    box(0,.51+depth/2,z,6.076,depth,.117,"c3c6bf")
end()

# Graphite has grouped vertical sun blades in place of the horizontal veil.
part("ScreenGraphite")
for z in (.15,3.40):
    box(0,.24,z,6.08,.46,.122,"313d47")
for x in (-2.56,-1.54,-.52,.52,1.54,2.56):
    box(x,.49,1.775,.204,.473,3.548,"45525e")
    box(x,.74,1.775,.231,.04,3.548,"87949d")
end()

part("ScreenPier")
box(0,.22,.5,.19,.438,1,"45525d")
box(0,.512,.5,.098,.169,1,"879399")
box(0,.61,.5,.225,.102,1,"b6bfbf")
end()

# Deep side cheeks and a fine shadow reveal frame the glazed corners.
part("ScreenBlade")
box(0,.382,.5,.335,.752,1,"3c4b56")
for side in (-1,1):
    box(.165*side,.691,.5,.074,.498,1,"86949d")
    box(.165*side,.974,.5,.103,.07,1,"c5cdcd")
end()

# Rooftop mechanical veil. Vary the density toward the sky, not the hue.
part("ScreenCrest")
for x in (-3,0,3):
    box(x,.38,.49,.102,.29,1.02,"687882")
box(0,.27,.20,6.078,.18,.40,"34424b")
for z in (.04,.14,.24,.34,.44,.55,.68,.82,.974):
    box(0,.573,z,6.08,.243,.051,"c4cac9")
end()

# Steel outriggers. Scale the fabricated piers to the true storey height.
for name,web,flange,edge in [
    ("OutriggerPier","526575","a7b2bc","d4dadd"),
    ("OutriggerTitanium","23303c","424f61","75899a")]:
    part(name)
    box(0,.197,.5,.915,.383,1,web)
    for sign in (-1,1):
        box(sign*.286,.524,.5,.314,.293,1,flange)
        box(sign*.286,.703,.5,.393,.086,1,edge)
        box(sign*.286,.778,.5,.26,.065,1,flange)
    end()

part("OutriggerTruss")
box(0,.242,.5,.311,.416,1,"5e6b74")
box(0,.471,.5,.508,.074,1,"bfc7ce")
box(0,.523,.5,.35,.056,1,"9baab4")
for z in (.041,.959):
    box(0,.573,z,.516,.058,.05,"aebbc5")
end()

part("OutriggerNode")
box(0,.488,0,1.034,.93,1.18,"5d6b7a")
box(0,.994,0,.874,.1,.95,"adb9c2")
for x in (-.34,.34):
    for z in (-.35,.35):
        box(x,1.063,z,.074,.047,.074,"536572")
end()

part("OutriggerBelt")
box(0,.148,0,1,.288,.92,"202e3a")
for z in (-.438,.438):
    box(0,.34,z,1,.114,.129,"aab7c2")
for z in (-.206,0,.206):
    box(0,.318,z,1,.08,.057,"61707d")
end()

# Recessed mechanical screen with a comb of mullions and a floating cap.
part("OutriggerLantern")
box(0,.044,.39,4.992,.22,.78,"314354")
for i in range(7):
    box((i-3)*.766,.209,.461,.124,.232,.922,"8899a8")
for z in (.12,.265,.41,.555,.70):
    box(0,.19,z,4.992,.048,.029,"697d8c")
box(0,.225,.94,4.996,.475,.047,"b7c3cc")
end()

# Entrance scaled to the primary office lobby.
part("GlassPortal")
box(0,1.102,0,6.4,2.2,.172,"3e4c57")
box(0,2.146,0,6.48,.152,.227,"a6afb3")
box(0,2.23,-.024,6.41,.016,.034,"56646f")
for x in (-3.13,3.13):
    box(x,1.08,0,.18,2.16,.216,"969fa5")
    box(x,.292,-1.72,.16,.56,3.44,"798691")
    box(x,.584,-1.72,.18,.045,3.44,"bcc5c9")
for x in (-2.0,-.68,.68,2.0):
    box(x,1.06,-.088,.065,1.6,.016,"dccfb2")
end()

# Brooklyn Tower, Flatbush Avenue Extension. Paired dark glazed ceramic
# cheeks with folded metal edges and a deeply recessed negative joint.
# Unit-height solids are stretched to the real shaft length in Godot.
for name,ceramic,shoulder,inlay in [
    ('BKObsidian','434044','666267','b09473'),
    ('BKPearl','c5bfb3','a8a396','717e84')]:
    part(name)
    for side in (-1,1):
        box(side*1.131,.079,.5,.526,.156,1,ceramic)
        box(side*.914,.19,.5,.114,.132,1,shoulder)
        box(side*.949,.271,.5,.037,.035,1,inlay)
        box(side*1.174,.248,.5,.251,.182,1,ceramic)
        box(side*1.207,.469,.5,.167,.262,1,shoulder)
        box(side*1.245,.635,.5,.084,.071,1,ceramic)
        box(side*1.335,.303,.5,.041,.236,1,inlay)
    end()

part('BKSpandrel')
box(0,.042,.166,1.733,.08,.329,'363536')
box(0,.042,3.383,1.733,.08,.329,'363536')
box(0,.084,1.775,.041,.048,3.538,'625849')
for z in (.309,3.241):
    box(0,.109,z,1.737,.067,.053,'514e48')
    box(0,.154,z,1.738,.026,.014,'908375')
end()

part('BKMarquee')
box(0,.968,2.949,6.43,1.932,.189,'3b3834')
box(0,1.928,2.92,6.442,.064,.055,'998369')
for side in (-1,1):
    box(side*2.926,.13,1.432,.551,.252,2.86,'363434')
    for j in range(4):
        box(side*(2.715+j*.137),.31,1.438,.064,.116,2.847,'978269')
    box(side*2.926,.365,1.69,.071,.115,.89,'e8d6af')
for j in range(-3,4):
    box(j*.724,.998,2.833,.64,1.645,.048,'746458')
    box(j*.724,.998,2.796,.485,1.487,.029,'dacfb9')
end()

# Kent Avenue. Williamsburg waterfront mill proportions, slim industrial
# steel casements and deep brick returns paired around a pressed apron.
for name,brick,frame,lip in [
    ('KentSteel','895d4a','313738','957d68'),
    ('KentNickel','696664','364044','a7aba7')]:
    for floors in (1,2):
        part(name+('Single' if floors==1 else ''))
        h = floors*3.55
        for s in (-1,1):
            box(s*1.698,.192,h/2,.228,.379,h-.012,brick)
            box(s*1.551,.135,h/2,.059,.265,h-.782,frame)
            for z in (.314,h-.314):
                box(s*1.699,.411,z,.254,.068,.097,brick)
            box(s*.501,.068,h/2,.052,.109,h-.853,frame)
        for f in range(floors):
            box(0,.094,1.775+3.55*f,3.035,.066,.048,frame)
        if floors==2:
            box(0,.033,3.55,3.029,.063,.934,frame)
            for z in (3.115,3.985):
                box(0,.114,z,3.039,.108,.079,frame)
            for j in (-1,0,1):
                box(j*1.002,.073,3.55,.889,.019,.676,'282e31')
        box(0,.145,.401,3.17,.286,.109,lip)
        box(0,.148,.323,3.048,.188,.047,frame)
        box(0,.109,h-.383,3.184,.215,.158,frame)
        box(0,.244,h-.415,3.234,.061,.041,lip)
        end()

part('KentPortal')
for side in (-1,1):
    box(side*2.948,.139,1.354,.516,.27,2.7,'333b3a')
    for x in (2.714,3.182):
        box(side*x,.318,1.375,.068,.106,2.739,'545958')
    box(side*2.946,.314,1.804,.152,.133,.596,'e2d4ae')
    box(side*2.946,.345,2.161,.294,.241,.143,'424748')
box(0,.846,2.816,6.465,1.687,.126,'414748')
for d in (.116,1.642):
    box(0,d,2.716,6.467,.101,.191,'303635')
    box(0,d,2.614,6.471,.175,.037,'515756')
for j in range(-4,5):
    box(j*.625,.867,2.706,.059,1.424,.121,'303635')
for j in (-3,-1,1,3):
    box(j*.625,1.152,2.623,.212,.211,.049,'e9dbb5')
end()

# Flatbush Avenue. A louvred mechanical screen over the long glazed
# spines. Tapered buttresses rise independently past the roof in pairs.
# x runs along the wall, d is projection, normalized z scales per bay.
def bk_prism(left,right,d0,d1,z0,z1,inset,shade):
    index = len(verts)
    for height,cut in ((z0,0),(z1,inset)):
        for x,d in ((left+cut,d1),(right-cut,d1),(right-cut,d0),(left+cut,d0)):
            verts.append((x,-d,height))
    for face in [(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        faces.append([index+i for i in face])
    colors.extend([tuple(c/255 for c in bytes.fromhex(shade))+(1,)]*8)

for title_bk,ceramic,cap,edge in [
    ('BKCrestDark','494646','7b7370','b69b78'),
    ('BKCrestLight','c3beb5','e2dfd9','7c8589')]:
    part(title_bk)
    box(0,-.43,.402,2.799,.91,.804,'282e34')
    box(0,-.438,.808,2.799,.958,.012,cap)
    for j in range(9):
        box(0,.071,.102+j*.081,1.92,.103,.012,'555859')
    for s in (-1,1):
        x=s*1.126
        bk_prism(x-.261,x+.261,-.296,.345,0,.924,.105,ceramic)
        bk_prism(x-.142,x+.142,.312,.611,0,.851,.068,cap)
        box(x,.631,.399,.056,.055,.798,edge)
        x=s*.66
        bk_prism(x-.091,x+.091,.011,.296,0,.802,.044,cap)
    bk_prism(-.114,.114,.018,.288,0,.92,.042,ceramic)
    box(0,.303,.364,.051,.039,.728,edge)
    end()

# Sky lobby ventilation intakes follow the solid spandrel. The narrow
# supports return to the recessed backplane above the outer slab.
part('BKSkyLoggia')
box(0,.413,-.04,2.798,.822,.351,'383d41')
box(0,.781,.146,2.798,.143,.076,'928573')
box(0,.713,-.226,2.798,.229,.042,'a4947e')
for i in range(3):
    box(0,.849,-.131+i*.09,2.798,.062,.022,'66666a')
for s in (-1,1):
    box(s*1.15,.424,.282,.185,.694,.213,'82766b')
end()

# Kent waterfront. Penthouse monitor in standing seam zinc behind the
# parapet. The penthouse steps in plan from the outer edge of the loft.
part('KentPenthouse')
box(0,-1.684,1.682,3.899,2.039,3.364,'333d43')
box(0,-.62,1.932,3.847,.094,2.22,'526370')
box(0,-1.599,3.387,3.898,2.54,.136,'54585a')
box(0,-.323,3.322,3.898,.07,.161,'949491')
for j in range(5):
    box((j-2)*.951,-.508,1.862,.083,.183,2.922,'2c3436')
for z in (.998,2.671,3.061):
    box(0,-.547,z,3.856,.126,.064,'303839')
for j in range(4):
    box((j-1.5)*.956,-1.61,3.478,.043,2.407,.052,'7a8081')
end()

part('KentCoping')
box(0,.224,.524,3.897,.447,.805,'444747')
box(0,.257,.194,3.896,.512,.114,'675e58')
box(0,.269,.885,3.898,.638,.149,'888782')
box(0,.074,.998,3.898,1.098,.079,'4d5152')
for j in range(9):
    box(.425*(j-4),.451,.536,.116,.19,.539,'605e5b')
end()

# Paired winter gardens. Slim industrial railing with heavier end posts,
# doubled lower channels and planted troughs tucked against the return.
part('KentSunDeck')
box(0,.768,-.061,3.883,1.536,.182,'51504f')
box(0,1.524,.009,3.887,.104,.108,'99958e')
for z in (.132,1.092):
    box(0,1.491,z,3.856,.079,.069,'333837')
    for s in (-1,1):
        box(s*1.899,.779,z,.064,1.472,.065,'333837')
for i in range(17):
    box((i-8)*.236,1.489,.611,.031 if i%4 else .057,.039,1.003,'383e40')
for s in (-1,1):
    for j in range(5):
        box(s*1.896,.255+j*.248,.603,.036,.036,.996,'363c3e')
    box(s*1.163,.643,.268,.951,.603,.466,'65594a')
    for j,h in enumerate((.242,.372,.314)):
        box(s*(.885+j*.282),.644,.462+h*.5,.314,.489,h,'525f43' if j!=1 else '636e4a')
end()

# Protected storefront columns. The joint at the head is left in shadow.
part('DistrictPier')
box(0,.163,.5,.584,.325,.998,'34383b')
box(0,.392,.491,.349,.139,.953,'9e9587')
for side in (-1,1):
    box(side*.248,.362,.502,.077,.099,.985,'756f64')
box(0,.257,.044,.629,.512,.088,'474746')
end()

bpy.ops.export_scene.gltf(filepath=os.path.abspath('assets/kit/district.glb'),export_vertex_color='ACTIVE',export_cameras=False)
