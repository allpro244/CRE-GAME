# Run with godot --headless --path <imported project> --script <absolute path to this file>
extends SceneTree
const World = preload("res://world.gd")
const PARTS := {
	"parksouth":"PW1", "sutton":"PW2", "avenue":"PW3", "madison":"PW4",
	"waffle":"PW5", "breuer":"PW6", "ind1":"IND1", "ind2":"IND2",
	"ind3":"IND3", "ind4":"IND4",
}

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var world = World.new()
	root.add_child(world)
	world.P = {"buildings": [], "parcels": []}
	world._make_materials()
	var cases := 0
	for style in PARTS:
		var keys := []
		for key in world.style_info:
			if key.get_slice("#",0) == style:
				keys.append(key)
		assert(keys.size() == 2 and style in keys, style)
		assert(world.fam_id[keys[0]] != world.fam_id[keys[1]], style)
		var industrial: bool = style.begins_with("ind")
		var floors := 4 if industrial else 16
		var residential: bool = style in ["parksouth","sutton"]
		var use := "industrial" if industrial else ("multifamily" if residential else "office")
		for key in keys:
			if industrial:
				assert(world._design_fam({"cls":"office","design":{"facade":key}},"brick")=="brick")
				assert(world._design_fam({"cls":"industrial","design":{"facade":key}},"brick")==key)
			for width in [17,46]:
				world.lot_ring["test"] = PackedVector2Array([Vector2.ZERO,Vector2(width,0),
					Vector2(width,24),Vector2(0,24)])
				for shops in [false,true]:
					var label := "%s width=%d shops=%s" % [key,width,shops]
					var mb = World.MB.new()
					world._dyn_building(mb, {"bbl":"test","cls":use,"design":{"facade":key},
						"h":floors*World.FLOOR_M,"floors":floors,"year":2026,"shops":shops,"cov":1})
					var attributes = mb.surf[world.wall_mat].c0
					var found := false
					for j in range(0,attributes.size(),4):
						if attributes[j] != world.fam_id[key]: continue
						var ground := int(attributes[j+1])
						if ground == World.G_NONE: continue
						if shops:
							assert(ground == World.G_SHOP,label)
						elif industrial:
							assert(ground in [World.G_DOOR,World.G_LOADING],label)
						elif residential:
							assert(ground in [World.G_LOBBY,World.G_DOOR],label)
						else:
							assert(ground == World.G_LOBBY,label)
						found = true
					assert(found,label)
					for surface in mb.surf.values():
						for point in surface.v: assert(point.is_finite(),label)
					assert(world.finish_batch.has(PARTS[style]),label)
					var suffix: String = PARTS[style].right(1)
					if industrial:
						assert(world.finish_batch.has("INDDock"+suffix)==(not shops),label)
					else:
						assert(world.finish_batch.has("PWLobby"+suffix)==(not shops),label)
						assert(world.finish_batch.has("PWRoof"+suffix),label)
						if style=="parksouth" and width==46:
							assert(world.finish_batch.has("PWLoggia1"),label)
					var chunk := MeshInstance3D.new()
					var batches: int = world.finish_batch.size()
					world._finish_cell(chunk)
					assert(chunk.get_child_count() == batches,label)
					for instance in chunk.get_children():
						assert(instance.multimesh.mesh.get_surface_count() > 0,label)
						assert(instance.multimesh.instance_count > 0,label)
						for quality in ["low","medium","high","max","extreme","ultra"]:
							world.finish_quality = quality
							world._finish_range(instance)
							assert(instance.visible == (quality in ["high","max","extreme","ultra"]),label)
					chunk.free()
					cases += 1
	var workshop = World.MB.new()
	world._dyn_building(workshop, {"bbl":"test","cls":"industrial","design":{"facade":"ind3","roof":"sawtooth"},
		"h":4*World.FLOOR_M,"floors":4,"year":2026,"shops":false,"cov":1})
	assert(workshop.surf.has(world.clerestory))
	for point in workshop.surf[world.clerestory].v:
		assert(point.is_finite() and point.y<=4*World.FLOOR_M+2.601)
	# The vertical end triangles must face the street on both sides.
	var roof = World.MB.new()
	world._north_lights(roof,Vector3.ZERO,Vector3(30,0,0),Vector3(30,0,-12),Vector3(0,0,-12))
	var skin = roof.surf[world.band_mat]
	for i in skin.v.size():
		var normal: Vector3 = skin.n[i]
		if absf(normal.z)>0.99:
			assert(normal.z*(skin.v[i].z+6.0)>0)
	assert(cases == 80)
	print("PASS ",cases," postwar and industrial facade cases")
	quit()
