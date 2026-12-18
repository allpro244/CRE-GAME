"""Blender 5.3: blender -b -t 2 -P blender/industrial.py [-- /tmp/Industrial.blend].

Four repeatable 4.50 x 3.55 m factory bays. Local -Y faces the street.
The glass, masonry and shopfronts belong to the Godot wall shader.
"""
import bpy
from pathlib import Path
from math import cos, sin, tau
import sys

bpy.ops.wm.read_factory_settings(use_empty=True)


def material(name, color, roughness, metal=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metal
    return mat


iron = material("Painted cast iron", (.049, .057, .054), .43, .32)
stone = material("Weathered cast stone", (.46, .427, .364), .79)
brick = material("Burnt umber", (.194, .075, .043), .87)
steel = material("Rolled steel", (.124, .139, .15), .42, .57)
alloy = material("Satin aluminium", (.42, .46, .49), .36, .69)
verts, faces, mats = [], [], []


def relief(points, back, front, mat):
    """Extrude a counterclockwise X,Z outline, omitting its hidden rear."""
    v = len(verts)
    n = len(points)
    verts.extend((x, -y, z) for y in (front, back) for x, z in points)
    faces.append(tuple(range(v, v+n)))
    for i in range(n):
        a, b = v+i, v+(i+1) % n
        faces.append((b, a, a+n, b+n))
    mats.extend([mat]*(n+1))


def bar(x, z, w, h, depth, mat=iron, back=.002):
    relief([(x+i*w/2, z+j*h/2) for i, j in ((-1,-1),(1,-1),(1,1),(-1,1))],
           back, depth, mat)


def sash(w, bottom, top, cols, rows, frame=iron):
    # Rolled steel T sections with heavier meeting stiles and hopper rails.
    h = top-bottom
    for side in (-1, 1):
        bar(side*w/2, bottom+h/2, .076, h, .091, frame)
    for z in (bottom, top):
        bar(0, z, w+.076, .068, .094, frame)
    for j in range(1, cols):
        main = j % 2 == 0
        bar(w*(j/cols-.5), bottom+h/2, .045 if main else .022,
            h-.067, .068 if main else .038, frame)
    for j in range(1, rows):
        hopper = j == rows-1
        bar(0, bottom+h*j/rows, w-.076, .042 if hopper else .022,
            .079 if hopper else .051, frame)


def finish(n, dock=False):
    name = f"INDDock{n}" if dock else f"IND{n}"
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    slots = list(dict.fromkeys(mats))
    for mat in slots:
        mesh.materials.append(mat)
    for face, mat in zip(mesh.polygons, mats):
        face.material_index = slots.index(mat)
    assert not mesh.validate()
    mesh.update()
    ob = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(ob)
    ob.location.x = (n-2.5)*5  # Inspection spread only. Game loads local meshes.
    if dock: ob.location.z = -4
    verts.clear()
    faces.clear()
    mats.clear()


# DUMBO. Shallow jack arch laid in tapered voussoirs over a square iron lintel.
sash(2.70, .70, 2.85, 6, 4)
bar(0, .598, 2.95, .119, .223, stone)
bar(0, .665, 3.01, .038, .254, stone)
bar(0, 2.90, 2.93, .06, .14)
for i in range(21):
    a, b = (i+.035)/21*2-1, (i+.965)/21*2-1
    relief([(1.43*a, 2.938), (1.43*b, 2.938),
            (1.54*b, 3.288-.138*b*b), (1.54*a, 3.288-.138*a*a)],
           .002, .113 if i != 10 else .153, brick)
for side in (-1, 1):
    bar(side*1.418, 1.775, .061, 2.208, .122, brick)
finish(1)

# Bush Terminal. Cast frame with splayed column heads and a projecting drip.
sash(3.96, .48, 3.08, 8, 4)
bar(0, .406, 4.13, .089, .183, stone)
bar(0, 3.353, 4.498, .391, .165, stone)
bar(0, 3.162, 4.498, .061, .209, stone)
for side in (-1, 1):
    bar(side*2.151, 1.578, .196, 3.156, .216, stone)
    outline = [(2.026, 2.69),(2.249, 2.69),(2.249, 3.32),(1.815, 3.32),
               (1.815, 3.142),(2.026, 3.142)]
    relief([(side*x,z) for x,z in outline[::side]], .002, .241, stone)
finish(2)

# Navy Yard. Built-up girders, twin angles, splice plates and hex rivet heads.
sash(3.48, .63, 2.97, 6, 4)
bar(0, .563, 3.72, .072, .155, steel)
bar(0, 3.269, 4.498, .32, .083, steel)
for z in (3.109, 3.429):
    bar(0, z, 4.498, .042, .195)
for side in (-1, 1):
    bar(2.125*side, 1.775, .081, 3.55, .246, steel)
    bar(2.125*side, 1.775, .248, 3.55, .287, iron, .245)
    bar(2.125*side, 3.269, .224, .475, .312, steel, .287)
    for dx in (-.064, .064):
        for z in (3.092, 3.269, 3.446):
            relief([(2.125*side+dx+.022*cos(i*tau/6), z+.022*sin(i*tau/6))
                    for i in range(6)], .312, .331, iron)
finish(3)

# Hunts Point. Folded seams, high clerestory glazing and a braced blade shade.
sash(3.94, 1.94, 2.97, 5, 2)
for i in range(-4, 5):
    for z, height in ((.902, 1.802), (3.356, .385)):
        bar(i*.5, z, .032, height, .049, alloy)
bar(0, 1.854, 4.068, .092, .136, alloy)
for depth in (.104, .236, .368):
    bar(0, 3.076, 4.178, .038, depth+.098, alloy, depth)
for x in (-1.97, -.394, .394, 1.97):
    bar(x, 3.028, .047, .059, .47)
finish(4)

# Ground bays follow G_LOADING, independently of floor bay widths. Dimensions
# below stay fixed at every frontage. Retain all 3.40 m of roll-door clearance.
rubber = material("Laminated rubber", (.031, .03, .029), .89)
ochre = material("Traffic enamel", (.58, .345, .037), .56, .09)


def section(x, width, outline, mat):
    """Closed profile in projection, height. Positive projection faces out."""
    v, n = len(verts), len(outline)
    verts.extend((edge, -d, z) for edge in (x-width/2, x+width/2) for d, z in outline)
    faces.append(tuple(range(v, v+n)))
    faces.append(tuple(reversed(range(v+n, v+n*2))))
    for i in range(n):
        a, b = v+i, v+(i+1) % n
        faces.append((b, a, a+n, b+n))
    mats.extend([mat]*(n+2))


def brace(x, w, a, b, h, mat):
    section(x, w, [(a[0], a[1]-h/2), (b[0], b[1]-h/2),
                   (b[0], b[1]+h/2), (a[0], a[1]+h/2)], mat)


for style in range(1, 5):
    # Common hinged lip, fixed rubber buffer blocks, guards and dock light.
    bar(0, 1.136, 2.19, .123, .095, steel)
    for x in (-.89, -.44, 0, .44, .89):
        bar(x, 1.179, .273, .04, .12, iron, .095)
    for side in (-1, 1):
        x = 1.26*side
        bar(x, .92, .392, .434, .056, steel)
        for j in range(4):
            bar(x, .77+j*.1, .312, .091, .213, rubber, .056)
        guard = side*1.782
        bar(guard, 1.312, .149, 2.624, .093, iron)
        bar(guard, .797, .122, 1.588, .141, ochre, .092)
        bar(guard, .162, .155, .124, .159, steel, .141)
        bar(guard, 2.859, .15, .476, .078, iron)
    bar(2.05, 3.105, .072, .32, .114, iron)
    bar(2.05, 3.057, .051, .056, .443, steel, .114)
    bar(2.05, 2.986, .212, .108, .487, iron, .322)
    bar(2.05, 2.914, .174, .036, .473, stone, .336)
    if style == 1:
        # Standing-seam zinc on triangular iron brackets, downturned drip.
        brace(0, 4.486, (.002, 3.47), (1.15, 3.315), .055, steel)
        for i in range(-4, 5):
            brace(i*.49, .024, (.002, 3.516), (1.15, 3.361), .047, iron)
        bar(0, 3.274, 4.494, .108, 1.179, iron, 1.135)
        for side in (-1, 1):
            x = 1.914*side
            bar(x, 3.013, .109, .916, .106, iron)
            brace(x, .084, (.081, 2.61), (1.014, 3.276), .086, iron)
            brace(x, .085, (.076, 3.4), (1.148, 3.256), .082, iron)
    elif style == 2:
        # Cast canopy with tapered soffit, deep wall haunch and drip kerf.
        section(0, 4.498, [(.003, 3.182), (1.29, 3.32), (1.29, 3.478),
                           (.003, 3.526)], stone)
        bar(0, 3.306, 4.498, .041, 1.287, stone, 1.216)
        for side in (-1, 1):
            section(side*1.961, .264, [(.004, 2.745), (.81, 3.277),
                                       (.81, 3.346), (.004, 3.32)], stone)
        for x in (-1.34, 0, 1.34):
            brace(x, .084, (.002, 3.513), (1.297, 3.47), .041, alloy)
    elif style == 3:
        # Exposed lattice girder with two open triangular steel outriggers.
        brace(0, 4.494, (.005, 3.508), (1.422, 3.414), .051, steel)
        for x in (-1.895, 1.895):
            bar(x, 3.007, .175, .938, .091, steel)
            brace(x, .106, (.046, 2.626), (1.346, 3.186), .089, iron)
            brace(x, .098, (.037, 3.429), (1.405, 3.341), .104, iron)
            bar(x, 3.058, .083, .584, .571, steel, .509)
        for z in (3.175, 3.373):
            bar(0, z, 4.498, .052, 1.416, iron, 1.291)
        for j in range(16):
            x = (j-8)*.278
            y = 3.187 if j%2 == 0 else 3.361
            relief([(x,y-.023),(x+.278,6.548-y-.023),(x+.278,6.548-y+.023),
                    (x,y+.023)], 1.323, 1.388, steel)
    else:
        # Insulated roll-up housing, short folded visor, vinyl side seals.
        section(0, 4.218, [(.003, 3.116), (.522, 3.116), (.628, 3.203),
                           (.628, 3.409), (.003, 3.494)], steel)
        bar(0, 3.408, 4.498, .062, .928, alloy, .606)
        bar(0, 3.352, 4.498, .088, .933, alloy, .866)
        for x in (-1.952, 1.952):
            bar(x, 2.143, .189, 1.935, .253, rubber)
            bar(x, 1.661, .075, .459, .261, ochre, .253)
            bar(x, 3.26, .071, .252, .658, iron, .622)
    finish(style, dock=True)


out = Path(__file__).resolve().parents[1]/"assets/kit/industrial.glb"
bpy.ops.export_scene.gltf(filepath=str(out), export_format="GLB",
                          export_animations=False, export_yup=True)
if "--" in sys.argv:
    bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index("--")+1])
