"""blender -b -P neighborhood.py. Street is -Y. One vertex-painted surface per module."""
from pathlib import Path
import bpy
import bmesh

bpy.ops.wm.read_factory_settings(use_empty=True)
paint = bpy.data.materials.new("Satin")
paint.roughness = .64
white, shadow, silver, gold = "fffaf2", "352f2d", "b9bcb9", "d5934a"
bm = bmesh.new()
colors = bm.loops.layers.color.new("Finish")


def box(x, d, z, w, dep, h, color=white):
    cube = bmesh.ops.create_cube(bm, size=1)
    for v in cube["verts"]:
        a, b, c = v.co
        v.co = (x+a*w, -d-(b+.5)*dep, z+c*h)
    for v in cube["verts"]:
        for loop in v.link_loops:
            loop[colors] = (*[k/255 for k in bytes.fromhex(color)], 1)


def save(name):
    global bm, colors
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    assert not mesh.validate()
    mesh.materials.append(paint)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location.x = len(bpy.data.objects)*12
    bm = bmesh.new()
    colors = bm.loops.layers.color.new("Finish")


# Tenant fascia on a folded metal soffit, extruded sign tray and edge lighting.
box(0, 0, -.34, 6, 1.32, .15, shadow)
box(0, 1.28, 0, 6, .18, .83)
box(0, 1.46, 0, 5.72, .04, .61, "dfdac7")
box(0, 1.51, -.32, 5.8, .03, .045, gold)
for x in [-2.93, 2.93]:
    box(x, 0, -.14, .09, 1.32, .55)
save("RetailTray")

# Shared entry with a stepped surround and recessed pair of transom lights.
for s in (-1, 1):
    box(1.65*s, 0, 1.55, .26, .39, 3.1)
    box(1.65*s, 0, .4, .36, .45, .8, silver)
    box(1.65*s, .39, 2.32, .13, .14, .42, gold)
box(0, 0, 3.02, 3.94, 1.1, .23)
box(0, 0, 3.2, 4.05, 1.17, .14, shadow)
box(0, 0, 3.39, 2.6, .45, .24)
save("GardenPorch")

box(0, 0, 3.05, 4.4, .78, .17)
for s in [-1, 1]:
    box(2.07*s, 0, 1.52, .22, .36, 3.04)
    box(2.07*s, 0, .36, .34, .46, .72, shadow)
for i in range(3):
    box(0, .78, 2.96+i*.09, 4.4, .12, .04, silver)
save("FlexPortal")

box(0, 0, 0, 9.2, .28, .46)
box(0, .28, .18, 9.2, .04, .055, white)
box(-4.48, 0, -.46, .2, .22, 1.35, silver)
save("DockStripe")

box(0, 0, .5, .46, .39, 1)
box(0, .39, .5, .28, .1, 1, "b6b5ad")
save("GroupPier")
box(0, 0, 0, 1, .8, .24)
box(0, .8, -.07, 1, .06, .08, shadow)
save("Transfer")

box(0, 0, 0, 4, 1.28, .18)
for i in range(12):
    box(-2+i/3, 1.16, .53, .041, .046, 1.06, silver)
box(0, 1.13, 1.07, 4, .12, .085, shadow)
save("Walkway")

for i in range(4):
    box(0, 0, .22+.44*i, 8-i*1.7, .82, .44)
    box(0, 0, .44+.44*i, 8.14-i*1.7, .92, .08, silver)
save("StepCrest")

box(0, 0, 3.28, 7, 3.2, .37)
for s in [-1, 1]:
    for j in range(3):
        box(s*(2.77+j*.24), .1, 1.6, .115, 2.8, 3.2, silver)
box(0, 3.2, 3.31, 6.94, .04, .09, gold)
save("DropOff")

for i in range(3):
    box(0, 0, -.17*i, 1, .77-.16*i, .095)
save("Brow")
box(0, 0, .5, .38, 1.07, 1)
box(0, 1.07, .5, .2, .05, .98, gold)
save("Blade")

# Projected ironwork between the continuous structural rails. These local
# details are instanced per balcony and may fade without losing its silhouette.
for name, count in [("BoulevardGuard", 9), ("BoulevardChevron", 13)]:
    # The top rail and end posts are structural, drawn by the city.
    # Attach the two thinner rails to the close-range infill instead.
    for height in (.10, .73):
        box(0, -.0225, height, 2.8, .045, .045, "252c2b")
        if count == 9:
            for side in (-1, 1):
                box(side*1.4, -.38, height, .04, .38, .04, "252c2b")
    for i in range(count+1):
        x = (i/count-.5)*2.8
        if 0 < i < count:
            box(x, -.018, .46, .034, .036, .92, "252c2b")
        if count==13 and i<count:
            for sign in [-1, 1]:
                left = x+1.4/count
                end = left+sign*1.4/count
                verts = bmesh.ops.create_cube(bm, size=1)["verts"]
                for vertex in verts:
                    u, v, w = vertex.co
                    vertex.co = (left+(end-left)*(.5+w)+u*.025, v*.025, .56-.32*w)
                    for loop in vertex.link_loops:
                        loop[colors] = (.14,.17,.17,1)
    save(name)

out = Path(__file__).resolve().parents[1]/"assets/kit/neighborhood.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB", export_animations=False, export_yup=True)
