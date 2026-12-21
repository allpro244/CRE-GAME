# WHERE THE MEMORY IS: the scene counted group by group, so it works in the release build, where Godot's own static
# count reads 0. Used by the PC benchmark (bench.gd: at the menu, when the city stands, at each quality, at the end)
# and by `--mem`, which prints it once the town is built.
#   scene   meshes (each once, however many nodes share it), MultiMesh instances and nodes, by the script that made them
#   video   Godot's own count of textures and buffers on the card
#   system  the Windows process split by engine-gd (memory.rs): code's heaps, buffers shared with the card, the rest
# Mesh bytes come from each surface's own format; an imported mesh's extra LOD index lists are not in the count.
# Instances are counted once. Godot keeps two copies of a MultiMesh filled while TAA or FSR2 was on.
extends RefCounted

const MB := 1048576.0


# Bytes of one mesh's vertex and index buffers.
static func mesh_bytes(m: Mesh) -> int:
	var n := 0
	if not m is ArrayMesh:
		return 0
	for i in m.get_surface_count():
		var f: int = m.surface_get_format(i)
		var v: int = m.surface_get_array_len(i)
		n += v * (RenderingServer.mesh_surface_get_format_vertex_stride(f, v) + RenderingServer.mesh_surface_get_format_normal_tangent_stride(f, v)
			+ RenderingServer.mesh_surface_get_format_attribute_stride(f, v) + RenderingServer.mesh_surface_get_format_skin_stride(f, v))
		n += m.surface_get_array_index_len(i) * RenderingServer.mesh_surface_get_format_index_stride(f, v)
	return n


# Bytes of a MultiMesh's instances on the GPU: 12 floats, and four each for a colour and for custom data.
static func instance_bytes(mm: MultiMesh) -> int:
	return mm.instance_count * (48 + (16 if mm.use_colors else 0) + (16 if mm.use_custom_data else 0))


# {group: {nodes, meshes, mesh_mb, instances, inst_mb}} and the node count.
static func scene(root: Node) -> Dictionary:
	var by := {}
	var seen := {}
	var nodes := 0
	var stack: Array = [[root, "shell"]]
	while not stack.is_empty():
		var top: Array = stack.pop_back()
		var n: Node = top[0]
		var who: String = top[1]
		nodes += 1
		if n.get_script() != null:
			who = n.get_script().resource_path.get_file().get_basename()
		var here := who
		if n is MeshInstance3D and who == "world":
			here = "world: buildings"
		elif n is MultiMeshInstance3D and who == "world":
			here = "world: parts on buildings" if n.get_parent() is MeshInstance3D else "world: props"
		for c in n.get_children():
			stack.append([c, who])
		var g: Dictionary = by.get(here, {"nodes": 0, "meshes": 0, "mesh_mb": 0.0, "instances": 0, "inst_mb": 0.0})
		by[here] = g
		g.nodes += 1
		var m: Mesh = null
		if n is MeshInstance3D:
			m = n.mesh
		elif n is MultiMeshInstance3D and n.multimesh:
			var mm: MultiMesh = n.multimesh
			m = mm.mesh
			if not seen.has(mm.get_rid()):
				seen[mm.get_rid()] = true
				g.instances += mm.instance_count
				g.inst_mb += instance_bytes(mm) / MB
		if m and not seen.has(m.get_rid()):
			seen[m.get_rid()] = true
			g.meshes += 1
			g.mesh_mb += mesh_bytes(m) / MB
	return {"nodes": nodes, "by": by}


static func system() -> Dictionary:
	if not ClassDB.class_exists("BwEngine") or not ClassDB.class_has_method("BwEngine", "memory_split", true):
		return {}
	var d = JSON.parse_string(str(ClassDB.class_call_static("BwEngine", "memory_split")))
	return d if d is Dictionary else {}


# Everything above, printed and handed back.
static func report(root: Node, label: String) -> Dictionary:
	var s := scene(root)
	var by: Dictionary = s.by
	var video := {}
	for k in [["texture_mb", RenderingServer.RENDERING_INFO_TEXTURE_MEM_USED], ["buffer_mb", RenderingServer.RENDERING_INFO_BUFFER_MEM_USED],
			["video_mb", RenderingServer.RENDERING_INFO_VIDEO_MEM_USED]]:
		video[k[0]] = snappedf(RenderingServer.get_rendering_info(k[1]) / MB, 0.1)
	var sys := system()
	print("MEM %s: textures %.0f MB, buffers %.0f MB, video %.0f MB, %d nodes" % [label, video.texture_mb, video.buffer_mb, video.video_mb, s.nodes])
	if not sys.is_empty():
		print("MEM %s: process %s" % [label, JSON.stringify(sys)])
	var keys := by.keys()
	keys.sort_custom(func(a, b): return by[a].mesh_mb + by[a].inst_mb > by[b].mesh_mb + by[b].inst_mb)
	var groups := {}
	for k in keys:
		var g: Dictionary = by[k]
		g.mesh_mb = snappedf(g.mesh_mb, 0.1); g.inst_mb = snappedf(g.inst_mb, 0.1)
		if g.mesh_mb + g.inst_mb < 0.5 and g.nodes < 200:
			continue
		groups[k] = g
		print("MEM   %-26s nodes %6d  meshes %5d %7.1f MB  instances %8d %6.1f MB" % [k, g.nodes, g.meshes, g.mesh_mb, g.instances, g.inst_mb])
	return {"label": label, "nodes": s.nodes, "video": video, "system": sys, "scene": groups}
