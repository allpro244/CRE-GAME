"""Blender --background --factory-startup --python this_script.py from street-block."""
import bpy, os
bpy.ops.wm.read_factory_settings(use_empty=True)
mat=bpy.data.materials.new('Architectural finishes')
mat.roughness=.51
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
    m.materials.append(mat)
    attr=m.color_attributes.new(name='Color',type='BYTE_COLOR',domain='POINT')
    for c,v in zip(attr.data,colors):
        c.color_srgb=v
    m.update()
    bpy.context.scene.collection.objects.link(bpy.data.objects.new(title,m))

# Bayard-Condict Building, Bleecker Street. Projecting major piers
# alternate with slender mullions separating pairs of sash windows.
part("ORNBayardPier")
box(0,.148,.5,.484,.296,1,"c5bba9")
box(0,.326,.5,.322,.073,1,"eadfce")
for sign in (-1,1):
    box(sign*.187,.304,.5,.045,.093,1,"a3937c")
end()

part("ORNBayardPanel")
# Full-width panel below paired lights. Tile in relief with a folded
# central bud flanked by smaller leaves and a continuous wash sill.
box(0,.067,.235,3.863,.134,.45,"978570")
box(0,.142,.489,3.934,.284,.127,"ded2bb")
box(0,.183,.590,3.992,.366,.076,"eee2ce")
box(0,.077,1.791,.153,.154,2.366,"d9cdb7")
box(0,.102,3.068,3.797,.204,.122,"e0d6c3")
for side in (-1,1):
    cx=side*.979
    box(cx,.154,.231,.541,.068,.277,"cfc3ac")
    box(cx,.207,.228,.191,.078,.371,"ede3d1")
    for sign in (-1,1):
        box(cx+sign*.401,.169,.308,.305,.089,.154,"dbceba")
        box(cx+sign*.606,.163,.171,.243,.078,.172,"cbbda5")
end()

part("ORNBayardCrest")
# Deep cantilever supported by paired brackets with raised palmettes.
box(0,.137,.064,4.44,.274,.531,"c4b79f")
box(0,.307,.367,4.44,.614,.183,"e3d7c3")
box(0,.433,.506,4.44,.866,.098,"f0e7d4")
box(0,.336,.591,4.44,.672,.077,"9e8d76")
for sign in (-1,1):
    for x in (.243,1.764):
        box(sign*x,.196,-.135,.247,.392,.562,"b09e84")
        box(sign*x,.292,.092,.306,.584,.292,"e1d5be")
        box(sign*x,.376,.202,.352,.752,.117,"ede1cd")
    box(sign*.391,.213,.741,.343,.289,.241,"cabda6")
    box(sign*.246,.233,.853,.164,.335,.316,"d6c8af")
box(0,.255,.909,.226,.393,.559,"e4d9c4")
end()

# E. V. Haughwout Building, Broadway. Each storey is a new arcade.
# Scale the shaft below the impost to fit the actual arch spring.
part("ORNIronShaft")
box(0,.112,.50,.236,.224,1,"b3a68e")
box(0,.240,.50,.126,.067,1,"e3d7bf")
for sign in (-1,1):
    box(.091*sign,.221,.50,.031,.042,1,"d5c8ac")
box(0,.159,.075,.322,.318,.150,"cfc3a9")
box(0,.182,.161,.365,.364,.057,"e8dfcb")
end()

part("ORNIronCapital")
for z,width,d,h,tint in [(-.269,.329,.319,.059,"e6dcc4"),(-.160,.363,.338,.171,"bbaa90"),
                          (-.048,.485,.434,.079,"e9dfc9"),(.045,.574,.491,.106,"d0c4ae")]:
    box(0,d*.5,z,width,d,h,tint)
for sign in (-1,1):
    box(sign*.147,.193,-.151,.086,.098,.139,"f0e7d4")
end()

part("ORNIronBelt")
# Cast entablature between the arcade registers and a small keystone.
box(0,.102,.031,2.85,.204,.412,"b7a991")
box(0,.181,.267,2.85,.362,.092,"e6d9c2")
box(0,.137,-.177,2.85,.274,.075,"e1d5c2")
box(0,.179,-.399,.218,.358,.412,"d7cbb4")
box(0,.198,-.285,.302,.396,.092,"ebe1cf")
end()

part("ORNIronCrown")
box(0,.135,.042,2.85,.27,.531,"988e7b")
box(0,.183,-.192,2.85,.366,.087,"ded3bd")
box(0,.329,.303,2.85,.658,.152,"e8deca")
box(0,.413,.413,2.85,.826,.081,"d2c4aa")
box(0,.346,.513,2.85,.692,.134,"beb297")
for i in range(7):
    box((i-3)*.398,.232,.126,.145,.464,.211,"dfd1b6")
for side in (-1,1):
    box(side*1.158,.242,-.153,.249,.484,.534,"b8a98d")
    box(side*1.158,.342,.076,.313,.684,.281,"e6d8bc")
end()

# Keep the door and transom open. Only a lobby receives this canopy.
part("ORNCanopy")
box(0,.742,2.986,5.763,1.484,.143,"2b403f")
box(0,1.486,3.024,5.836,.064,.066,"837560")
box(0,1.483,2.891,5.793,.056,.076,"172928")
for x in (-2.642,-1.324,0,1.324,2.642):
    box(x,.756,2.878,.069,1.376,.088,"405354")
for x in (-1.984,-.662,.662,1.984):
    box(x,.781,2.906,1.166,1.219,.035,"cfc5a4")
end()
# Lincoln Center. Travertine blades on a recessed bronze spine.
# X spans one bay; the shaft is stretched vertically to a tier's height.
part("PW7")
for sign in (-1,1):
    box(sign*1.91,.194,.5,.36,.38,1,"605950")
    box(sign*1.925,.51,.5,.326,.52,1,"c2b8a5")
    box(sign*1.927,.785,.5,.275,.03,1,"d8cdb7")
    box(sign*1.72,.104,.5,.044,.198,1,"614f40")
    box(sign*.574,.05,.5,.044,.088,1,"534a40")
end()

# Pier heads carry a deep shadow reveal and recessed bronze soffit.
part("PWLintel7")
box(0,.36,-.21,3.45,.698,.36,"685c4d")
box(0,.78,-.21,4.19,.22,.30,"c4bba9")
box(0,.886,-.041,4.195,.126,.038,"d6cdbb")
box(0,.716,-.394,3.44,.081,.04,"383530")
for sign in (-1,1):
    box(sign*1.58,.39,-.46,.23,.712,.132,"ad9f8a")
    box(sign*1.63,.39,-.56,.13,.65,.068,"988d7d")
end()

# Roosevelt Island. Repeating deep duplex balconies, solid parapets
# capped with folded aluminum, vertical privacy screens along both sides.
part("PW8")
box(0,.083,0,2.93,.156,.091,"a89e8b")
box(0,.163,-.032,2.95,.035,.036,"59544b")
end()

part("PWLoggia8")
box(0,.806,0,3.61,1.6,.21,"a7a196")
box(0,1.61,-.03,3.62,.064,.09,"736e66")
box(0,1.53,.484,3.41,.136,.76,"958e81")
box(0,1.603,.84,3.50,.055,.072,"beb8ad")
box(0,1.527,1.158,3.46,.072,.063,"353b3c")
for x in (-1.68,-.56,.56,1.68):
    box(x,1.538,1,.043,.051,.284,"373f40")
for sign in (-1,1):
    box(sign*1.685,.75,3.55,.19,1.464,6.89,"aaa292")
    box(sign*1.685,1.497,3.55,.14,.032,6.89,"c6bead")
    box(sign*1.80,.35,3.55,.066,.666,6.89,"665f54")
    box(sign*1.568,.821,3.55,.054,1.35,.19,"797165")
    box(sign*1.567,1.466,3.55,.056,.08,6.88,"434447")
end()

for index,metal,soffit in [(7,"625848","bfb5a0"),(8,"343e3e","ae9e85")]:
    part("PWLobby"+str(index))
    box(0,1.12,3.092,5.86,2.22,.18,metal)
    box(0,1.13,2.98,5.65,2.114,.046,soffit)
    box(0,2.237,3.179,5.9,.084,.051,"aba89e")
    for x in (-2.40,-.8,.8,2.4):
        box(x,1.90,2.94,.26,.21,.035,"ebe1c6")
    for sign in (-1,1):
        box(sign*2.77,1.822,1.55,.109,.125,2.9,metal)
        box(sign*2.77,1.822,.158,.155,.187,.213,"858276")
    end()
# Two-bay rack after the NY Times Building. Origin is the floor datum.
# Thin components are grouped into one unit to avoid per-blade draws.
part("ScreenShade")
for x in (-1.525, 1.525):
    box(x,.265,.20,.058,.52,.12,"586265")
    box(x,.46,.22,.055,.08,1.36,"738084")
for z in (-.36,-.16,.015,.18,.35,.54,.775):
    box(0,.528,z,6.066,.105,.086,"c9c9c0")
end()

# Full-height tension rail, scaled in the vertical axis.
part("ScreenPier")
box(0,.114,.5,.115,.222,1,"47515a")
box(0,.34,.5,.059,.23,1,"78838a")
box(0,.46,.5,.13,.07,1,"a4afb2")
box(0,.565,.5,.062,.14,1,"b9c0bd")
end()

# 425 Park and 3 WTC. Twin flanged columns share a recessed steel spine.
part("OutriggerPier")
box(0,.165,.5,.69,.32,1,"35444f")
for x in (-.208,.208):
    box(x,.405,.5,.257,.18,1,"7f8c95")
    box(x,.512,.5,.301,.049,1,"b7c0c8")
    box(x,.552,.5,.202,.034,1,"cdd1d3")
end()

# Length one, from node to node. Web, two flanges and attachment plates.
part("OutriggerTruss")
box(0,.227,.5,.196,.31,1,"596974")
box(0,.389,.5,.35,.062,1,"aebbc3")
box(0,.431,.5,.241,.032,1,"c3cace")
for z in (.043,.957):
    box(0,.464,z,.355,.045,.048,"919da4")
end()

part("OutriggerBelt")
box(0,.144,0,1,.281,.51,"263643")
for z in (-.235,.235):
    box(0,.323,z,1,.098,.103,"a8b2bc")
box(0,.286,0,1,.024,.094,"536775")
end()

# Recessed revolving-door canopy, scaled across the lobby entrance.
part("GlassPortal")
box(0,1.02,0,6.4,2.03,.17,"424c54")
box(0,1.986,0,6.48,.152,.212,"a6afb3")
box(0,2.068,-.024,6.41,.016,.034,"56646f")
for x in (-3.13,3.13):
    box(x,.999,0,.18,2,.216,"969fa5")
    box(x,.292,-1.72,.16,.56,3.44,"798691")
    box(x,.584,-1.72,.18,.045,3.44,"bcc5c9")
for x in (-2.0,-.68,.68,2.0):
    box(x,1.06,-.088,.065,1.6,.016,"dccfb2")
end()
# Brooklyn Tower, Flatbush Avenue Extension. Paired dark glazed ceramic
# cheeks with folded metal edges and a deeply recessed negative joint.
# Unit-height solids are stretched to the real shaft length in Godot.
for name,ceramic,shoulder,inlay in [
    ('BKObsidian','373739','525052','9b8364'),
    ('BKPearl','c5bfb3','a8a396','717e84')]:
    part(name)
    for side in (-1,1):
        box(side*1.131,.079,.5,.526,.156,1,ceramic)
        box(side*.914,.19,.5,.114,.132,1,shoulder)
        box(side*.949,.271,.5,.037,.035,1,inlay)
        box(side*1.174,.248,.5,.251,.182,1,ceramic)
        box(side*1.207,.398,.5,.167,.119,1,shoulder)
        box(side*1.245,.485,.5,.084,.056,1,ceramic)
        box(side*1.338,.211,.5,.025,.11,1,inlay)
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
    ('KentSteel','764c3d','313738','6d6961'),
    ('KentNickel','515152','364044','919999')]:
    for floors in (1,2):
        part(name+('Single' if floors==1 else ''))
        h = floors*3.55
        for s in (-1,1):
            box(s*1.698,.111,h/2,.228,.215,h-.012,brick)
            box(s*1.551,.09,h/2,.059,.175,h-.782,frame)
            for z in (.314,h-.314):
                box(s*1.699,.249,z,.254,.068,.097,brick)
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
bpy.ops.export_scene.gltf(filepath=os.path.abspath('assets/kit/district.glb'),export_vertex_color='ACTIVE',export_cameras=False)
