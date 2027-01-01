# Run with godot --headless --path <imported project> --script <absolute path to this file>
extends SceneTree
const World = preload("res://world.gd")

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var world = World.new()
	root.add_child(world)
	world.P = {"buildings": [], "parcels": []}
	world._make_materials()
	# The shader identifies the historic display windows inside this range.
	# Catch edits that break the contiguous district family IDs.
	var ids: Vector2i = world.wall_mat.get_shader_parameter("district_range")
	for name in world.fam_id:
		var id: int = world.fam_id[name]
		assert((id>=ids.x and id<=ids.y)==(name.get_slice("#",0) in World.DISTRICT),name)
	var used := {}
	var cases := 0
	for key in world.style_info:
		if key.get_slice("#",0) not in World.DISTRICT: continue
		# A setback needs the same window details as a roof tier, but
		# should never carry a second skyline screen through the next floor.
		var style: String = key.get_slice("#",0)
		World.DISTRICT[style].detail(world,Vector2.ZERO,Vector2(36,0),0.0,71.0,key,World.G_LOBBY,true,false)
		assert(not world.finish_batch.is_empty(),key)
		for part in ["ORNBayardCrest","ORNIronCrown","PWCrown7","PWCrown8","ScreenCrest",
				"OutriggerLantern","BKCrestLight","BKCrestDark","KentPenthouse","KentCoping"]:
			assert(not world.finish_batch.has(part),key+" intermediate "+part)
		world.finish_batch.clear()
		for size in [Vector2(12,7),Vector2(46,36)]:
			world.lot_ring["test"] = PackedVector2Array([Vector2.ZERO,Vector2(size.x,0),
				Vector2(size.x,24),Vector2(0,24)])
			for shops in [false,true]:
				var mb = World.MB.new()
				world._dyn_building(mb, {"bbl":"test","cls":"multifamily","design":{"facade":key},
					"h":size.y*3.55,"floors":int(size.y),"year":2026,"shops":shops,"cov":1})
				var attributes = mb.surf[world.wall_mat].c0
				var found := false
				for j in range(0,attributes.size(),4):
					if attributes[j]==world.fam_id[key] and attributes[j+1]==(World.G_SHOP if shops else World.G_LOBBY):
						found = true
						break
				assert(found, key)
				for surface in mb.surf.values():
					for point in surface.v: assert(point.is_finite())
				var has_entrance := false
				for part in world.finish_batch:
					used[part] = true
					if part in ["ORNCanopy","PWLobby7","PWLobby8","GlassPortal","BKMarquee","KentPortal"]:
						has_entrance = true
					for item in world.finish_batch[part]:
						assert(item[0].is_finite() and item[0].basis.determinant() > 0, key)
				assert(has_entrance != shops,key)
				var chunk := MeshInstance3D.new()
				var batches: int = world.finish_batch.size()
				world._finish_cell(chunk)
				assert(chunk.get_child_count()==batches,key)
				for instance in chunk.get_children():
					assert(instance.multimesh.mesh.get_surface_count()>0)
					var part: String = instance.get_meta("italianate")
					if part in World.DISTRICT_PARTS:
						assert(instance.visible and (instance.visibility_range_end == 0 or instance.visibility_range_end >= 500.0), part)
				chunk.free()
				cases += 1
	for part in World.DISTRICT_PARTS:
		assert(used.has(part), part)
	# Verify the exported material properties survived Blender's glTF export.
	var ceramic = world.finish_meshes["ORNBayardPier"].surface_get_material(0)
	var stone = world.finish_meshes["PW7"].surface_get_material(0)
	var steel = world.finish_meshes["OutriggerPier"].surface_get_material(0)
	# (our own plain material now: kit.gdshader, as world.gd _own makes it from the one exported)
	var of := func(m: ShaderMaterial, what: String) -> float: return m.get_shader_parameter(what)
	assert(of.call(stone,"rough")>of.call(ceramic,"rough") and of.call(steel,"metal")>of.call(stone,"metal"))
	print("PASS ",cases," district facade cases")
	world.queue_free()
	quit()
