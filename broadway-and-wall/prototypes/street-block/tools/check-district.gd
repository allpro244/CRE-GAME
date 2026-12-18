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
	var used := {}
	var cases := 0
	for key in world.style_info:
		if key.get_slice("#",0) not in World.DISTRICT: continue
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
	print("PASS ",cases," district facade cases")
	world.queue_free()
	quit()
