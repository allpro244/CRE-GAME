extends SceneTree

# The Build desk's camera stands off by the size of what was built (desk_preview.gd bounds), so nothing in that box may lie
# away from the building's own lot. Every design is built on a lot far from the middle of the map, as Low, Medium and
# Ultra smooth their edges: with TAA or FSR2 Godot is handed the trim's lists straight on the card (world.gd _filled)
# and has none to read back.
# Needs a renderer (headless has no lists on the card):
#   xvfb-run -a godot --path /tmp/godot-dev --rendering-method forward_plus --script "$PWD/tools/check-preview-bounds.gd"
const World = preload("res://world.gd")
const Preview = preload("res://desk_preview.gd")
const AT := Vector2(1800,-1400)
const LOT := Vector2(24,18)
const ROOM := 14.0       # metres past the lot, and over the roof, that a design's own trim, awnings and crown may reach

func _initialize() -> void:
	run.call_deferred()

func run() -> void:
	var city := World.new()
	root.add_child(city)
	city.P = {"buildings":[],"parcels":[]}
	city._make_materials()
	city._proc_props()
	city.lot_ring["far"] = World._ring2([[AT.x,AT.y],[AT.x+LOT.x,AT.y],[AT.x+LOT.x,AT.y+LOT.y],[AT.x,AT.y+LOT.y]])
	city.mason.begin(city)
	if city.mason.on(): city.mason.lots(city.lot_ring)
	var env := Environment.new()
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	var failures := 0
	var built := 0
	var trimmed := 0
	var sizes := {}
	for edges in ["plain","TAA","FSR2"]:
		root.use_taa = edges=="TAA"
		root.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR2 if edges=="FSR2" else Viewport.SCALING_3D_MODE_BILINEAR
		var desk := Preview.new()
		root.add_child(desk)
		desk.setup(city,env)
		await process_frame
		for fam in city.fam_id:
			var item := {"bbl":"far","cls":"office","h":32.0,"floors":9,"year":2003,"cov":0.8,"shops":true,"design":{"facade":fam}}
			if not desk.rebuild(city,item): continue
			built += 1
			for part in desk.model.chunks["desk"].get_children():
				if part is MultiMeshInstance3D and not part.has_meta("boxes"):
					trimmed += 1
					break
			var box: AABB = desk.bounds
			var lot := AABB(Vector3(AT.x,0,-AT.y-LOT.y),Vector3(LOT.x,32,LOT.y)).grow(ROOM)
			if not lot.encloses(box):
				failures += 1
				print("  %s, %s: a box %s at %s" % [fam,edges,box.size.round(),box.position.round()])
			# the same building measures the same whatever the player's anti-aliasing
			if edges=="plain": sizes[fam] = box
			elif sizes.has(fam) and not (sizes[fam].position.distance_to(box.position)<0.05 and sizes[fam].size.distance_to(box.size)<0.05):
				failures += 1
				print("  %s measures %s with %s and %s without" % [fam,box,edges,sizes[fam]])
			if built%3==0: await process_frame
		desk.queue_free()
		await process_frame
	if RenderingServer.get_rendering_device()==null:
		failures += 1
		print("  no renderer with lists on the card here: nothing was proved")
	print("PREVIEW BOUNDS built=%d with trim=%d failures=%d" % [built,trimmed,failures])
	quit(1 if failures else 0)
