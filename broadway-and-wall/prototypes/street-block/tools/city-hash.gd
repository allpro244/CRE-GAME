# One fingerprint of everything a built city holds: every cell's mesh, materials, brackets, kit parts and occluder,
# every prop, and the reflection field, whatever order they were put up in. Two builds with the same lines are the same city.
#   xvfb-run -a godot --path <dev project> --rendering-driver opengl3 --script <absolute path to this file> -- <payload.json> [slice=ms] [msgs=page_messages.json] [each] [loose]
# loose: the order of a mesh's triangles and of a node's children does not count (vacant lots are dressed nearest the camera first).
# shown: instances shrunk to nothing do not count, nor nodes with nothing else in them (a building that is gone leaves its kit so).
# only=rest: not the cells. only=cells: not the rest.
# slice=ms: built that many milliseconds a frame, as the game does behind its start screen; without it, in one call.
# msgs=: the page's messages about the buildings (dyn, vacancy, finishes), given once the city stands; msgs-early=: given to it first.
# (a real driver: the headless one keeps no mesh or MultiMesh to read back)
extends SceneTree

var mats := {}   # material -> what it is


func _initialize() -> void:
	run.call_deferred()


func sum(v) -> String:
	var c := HashingContext.new()
	c.start(HashingContext.HASH_MD5)
	c.update(var_to_bytes(v))
	return c.finish().hex_encode().left(12)


func plain(v):
	if v is Material: return mat_name(v)
	if v is Texture2D and v.resource_path == "": return [v.get_class(), v.get_width(), v.get_height()]
	if v is Resource: return v.resource_path if v.resource_path != "" else v.get_class()
	if v is Array: return v.map(plain)
	return v


func mat_name(m) -> String:
	if m == null: return "none"
	if not mats.has(m):
		mats[m] = m.get_class()
		var props := []
		for p in m.get_property_list():
			if p.usage & PROPERTY_USAGE_STORAGE and not p.name.begins_with("resource_"): props.append([p.name, plain(m.get(p.name))])
		mats[m] = "%s:%s:%s" % [m.get_class(), m.shader.resource_path if m is ShaderMaterial and m.shader else "", sum(props)]
	return mats[m]


# a dictionary's contents, in one order
func canon(v):
	if not v is Dictionary: return v
	var ks: Array = v.keys()
	ks.sort_custom(func(a, b): return var_to_str(a) < var_to_str(b))
	return ks.map(func(k): return [k, canon(v[k])])


func mesh_parts(m: Mesh) -> Array:
	var out := []
	if m == null: return out
	for i in m.get_surface_count():
		var arrays := m.surface_get_arrays(i)
		out.append([mat_name(m.surface_get_material(i)), triangles(arrays) if OS.get_cmdline_user_args().has("loose") else sum(arrays)])
	return out


# a mesh's triangles, whatever order they stand in
func triangles(arrays: Array) -> String:
	var at: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var idx = arrays[Mesh.ARRAY_INDEX]
	if idx == null: idx = PackedInt32Array(range(at.size()))
	var corners := PackedInt64Array()
	for v in at.size():
		var c := []
		for a in Mesh.ARRAY_INDEX:
			if arrays[a] == null: continue
			var w: int = arrays[a].size() / at.size()
			c.append(arrays[a].slice(v * w, v * w + w))
		corners.append(hash(c))
	var out := PackedInt64Array()
	for k in range(0, idx.size(), 3): out.append(hash([corners[idx[k]], corners[idx[k + 1]], corners[idx[k + 2]]]))
	out.sort()
	return sum(out)


# a MultiMesh's instances, whatever order they stand in
func rows(mm: MultiMesh) -> String:
	if mm.instance_count == 0: return ""
	var buf := mm.buffer
	var w := buf.size() / mm.instance_count
	var out := PackedInt64Array()
	var shown := OS.get_cmdline_user_args().has("shown")
	for i in mm.instance_count:
		var row := buf.slice(i * w, i * w + w)
		if shown and is_zero_approx(row[0]) and is_zero_approx(row[1]) and is_zero_approx(row[2]) and is_zero_approx(row[8]) and is_zero_approx(row[10]): continue
		out.append(hash(row))
	if out.is_empty(): return ""
	out.sort()
	return sum(out)


func node_parts(n: Node, out: Array) -> void:
	if n is MultiMeshInstance3D:
		var mm: MultiMesh = n.multimesh
		if OS.get_cmdline_user_args().has("shown"):
			var there := rows(mm)
			if there != "": out.append(["mm", n.transform, mm.use_colors, mm.use_custom_data, there, mesh_parts(mm.mesh), mat_name(n.material_override), n.visible])
			return
		out.append(["mm", n.transform, mm.instance_count, mm.visible_instance_count, mm.use_colors, mm.use_custom_data, rows(mm), mesh_parts(mm.mesh),
			n.visibility_range_begin, n.visibility_range_end, n.visibility_range_end_margin, n.cast_shadow, mat_name(n.material_override), n.visible])
	elif n is MeshInstance3D:
		out.append(["mesh", n.transform, mesh_parts(n.mesh), n.visibility_range_end, n.cast_shadow, mat_name(n.material_override), n.visible])
	elif n is OccluderInstance3D:
		out.append(["occ", n.transform, n.occluder.get_vertices(), n.occluder.get_indices()])
	elif n is Node3D:
		out.append([n.get_class(), n.transform, n.visible])
	var own := []
	for c in n.get_children():
		var of := []
		node_parts(c, of)
		own.append([sum(of), of])
	if OS.get_cmdline_user_args().has("loose") or OS.get_cmdline_user_args().has("shown"): own.sort_custom(func(a, b): return a[0] < b[0])
	for o in own: out.append_array(o[1])


func tell(world, file: String) -> void:
	for m in JSON.parse_string(FileAccess.get_file_as_string(file)):
		match m.t:
			"dyn": world.set_dyn(m["items"])
			"vacancy": world.set_shop_vacancy(m["items"])
			"finishes": world.set_finishes(m["items"])


func run() -> void:
	var args := OS.get_cmdline_user_args()
	var opt := {}
	for a in args:
		if "=" in a: opt[a.get_slice("=", 0)] = a.get_slice("=", 1)
	var payload = JSON.parse_string(FileAccess.get_file_as_string(args[0]))
	var world = load("res://world.gd").new()
	root.add_child(world)
	world.process_mode = Node.PROCESS_MODE_DISABLED   # (as the shell holds it while it goes up: nothing of its own runs between the slices)
	root.disable_3d = true
	if opt.has("slice"): world.slice_ms = float(opt.slice)
	if opt.has("msgs-early"): world.before_cells = func(): tell(world, opt["msgs-early"])
	var t := Time.get_ticks_msec()
	await world.build(payload)
	print("BUILD %d ms" % (Time.get_ticks_msec() - t))
	for k in ["msgs", "msgs-early"]:
		if opt.has(k): tell(world, opt[k])
	print("BUILD again: %d cells" % world.cells_due.size())
	world.rebuild_due_cells(false)
	world.mason.settle()
	for key in world._leaving.keys(): if world._leaving.has(key): world._cell_shows(key)      # (what the next frame of play does)
	world.slice_ms = 0.0
	world.streets.settle()              # (the yards of what the game changed, which play dresses over the next frames)
	for i in 3: await process_frame     # (the blocks these replaced go at the end of a frame)
	report(world, "built")
	quit()


func report(world, tag: String) -> void:
	var cells := []
	var keys: Array = world.chunks.keys()
	keys.sort()
	if OS.get_cmdline_user_args().has("only=rest"): keys = []
	for key in keys:
		var out := []
		node_parts(world.chunks[key], out)
		cells.append([key, sum(out)])
	print("HASH %s cells %d %s" % [tag, cells.size(), sum(cells)])
	if OS.get_cmdline_user_args().has("each"):
		for c in cells: print("CELL ", c[0], " ", c[1])
	var rest := []
	var seen := {}
	for key in world.chunks: seen[world.chunks[key]] = true
	for c in world.get_children():
		if seen.has(c) or OS.get_cmdline_user_args().has("only=cells"): continue
		var out := []
		node_parts(c, out)
		if out.is_empty(): continue
		if OS.get_cmdline_user_args().has("each") and out.size() > 100:
			for o in out: rest.append("PART " + sum(o) + " " + str(o).left(300))
		rest.append("%s %s %s %d" % [c.get_class(), c.get_script().resource_path if c.get_script() else "", sum(out), out.size()])
	rest.sort()
	print("HASH %s rest %d %s" % [tag, rest.size(), sum(rest)])
	if OS.get_cmdline_user_args().has("each"):
		for r in rest: print("CELL ", r)
	var arc: Array = world.arcade_cache.keys(); arc.sort()
	print("HASH %s arcades %s" % [tag, sum(arc.map(func(k): return [k, world.arcade_cache[k]]))])
	for name in ["cell_boxes", "prop_xf", "prop_own", "prop_cells_of", "lobby_walls", "lobby_points", "approach_points", "top_of_bbl", "skyline_roofs", "roof_clearance"]:
		print("HASH %s %s %s" % [tag, name, sum(canon(world.get(name)))])
	# (what each designed building is drawn from: the meshes above are of whole blocks)
	var designed := []
	for key in world.mason.blocks:
		for b in world.mason.blocks[key].list: designed.append([key, b])
	designed = designed.map(func(d): return "%s %s" % [d[0], var_to_str(canon(d[1])).replace("\n", " ")])
	designed.sort()
	print("HASH %s designed %d %s" % [tag, designed.size(), sum(designed)])
	if OS.get_cmdline_user_args().has("each"):
		for d in designed: print("DESIGNED ", d)
	var f = world.reflection_field
	if f:
		print("HASH %s field %s %s %s" % [tag, sum(f.image.get_data()), sum(f.grid.get_data()), sum(f.boxes_texture.get_image().get_data())])
	var used: Array = mats.values()
	used.sort()
	print("HASH %s materials %d %s" % [tag, used.size(), sum(used)])
