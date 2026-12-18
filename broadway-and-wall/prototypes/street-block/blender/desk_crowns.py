"""Rebuild the offline Build Desk preview from the shipped Godot meshes.
Run blender -b --python-exit-code 1 -P blender/desk_crowns.py
"""
import bpy
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
models = {}
for library in ('skyline', 'high_plant', 'terraced_plant'):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(root/'assets/kit'/f'{library}.glb'))
    for obj in bpy.context.scene.objects:
        if obj.type != 'MESH' or obj.name == 'BreuerRib':
            continue
        mesh = obj.data
        xyz, palette, faces = {}, {}, []
        colors = mesh.color_attributes.active_color
        for tri in mesh.loop_triangles:
            color = (colors.data[tri.loops[0] if colors.domain == 'CORNER' else tri.vertices[0]].color
                     if colors else mesh.materials[tri.material_index].diffuse_color)
            rgb = tuple(round(c, 4) for c in color[:3])
            for i in tri.vertices:
                point = tuple(round(c, 4) for c in obj.matrix_world @ mesh.vertices[i].co)
                faces.append(xyz.setdefault(point, len(xyz)))
            faces.append(palette.setdefault(rgb, len(palette)))
        models[obj.name] = dict(points=list(xyz), colors=list(palette), triangles=faces)
assert len(models) == 8
target = root.parents[1]/'src/map/real/deskCrowns.json'
target.write_text(json.dumps(models, sort_keys=True, separators=(',', ':'))+'\n')
