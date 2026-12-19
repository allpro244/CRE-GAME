# Run headless for geometry and isolation. Use -- --pictures=DIR with a GPU
# to exercise the exact JPEG path that feeds the desktop Build Desk.
extends SceneTree
const World = preload("res://world.gd")
const Preview = preload("res://desk_preview.gd")
var reply := {}
func _initialize() -> void:
	run.call_deferred()

func received(m: Dictionary) -> void:
	reply = m

func run() -> void:
	var folder := ""
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--pictures="): folder = arg.trim_prefix("--pictures=")
	var city := World.new()
	root.add_child(city)
	city.P = {"buildings":[],"parcels":[]}
	city._make_materials()
	city._proc_props()
	city.lot_ring["office"] = World._ring2([[0,0],[48,0],[48,36],[0,36]])
	var env := Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = Sky.new()
	env.sky.sky_material = ProceduralSkyMaterial.new()
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_energy = 0.68
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-40,-35,0)
	sun.light_energy = 1.6
	sun.shadow_enabled = true
	root.add_child(sun)
	var desk := Preview.new()
	root.add_child(desk)
	desk.setup(city,env)
	var view := {"width":800,"height":720,"az":-0.67,"el":0.38,"zoom":1.0}
	var item := {"bbl":"office","cls":"office","h":56.8,"floors":16,"year":2026,"cov":0.75,
		"tiers":[{"ring":[[2,2],[46,2],[46,34],[2,34]],"base":0,"top":14.2},
		{"ring":[[7,5],[41,5],[41,31],[7,31]],"base":14.2,"top":56.8}],
		"design":{"facade":"brick","trim":2,"depth":"loggias","roof":"green","crown":"skylineCrown"}}
	var previous: MeshInstance3D
	var file_path: String = get_script().resource_path.get_base_dir().path_join("design-studies.json")
	var studies: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(file_path))
	var keys := ["residences","aerial","office"]
	var baseline := "--baseline" in OS.get_cmdline_user_args()
	if not baseline:
		keys.append_array(["standard","sections","afternoon","morning","sunset","night","context"])
		keys.append_array(studies.keys())
	var original_gain = city.wall_mat.get_shader_parameter("room_gain")
	for key in keys:
		var msg := {"id":1,"view":view}
		if key=="aerial":
			view.el = 1.04
		elif key in ["residences","office"]:
			if key=="office":
				view.el = 0.33
				item.design = {"facade":"breuer","depthAdd":["bays"],"roof":"gravel","trim":3,"second":{"at":"top","facade":"harbor"}}
			msg.item = item.duplicate(true)
		elif studies.has(key):
			view.light = "afternoon"
			view.context = false
			view.el = 0.33
			item.cls = "industrial" if key=="warehouse" else ("multifamily" if key=="luxury" else "office")
			item.floors = studies[key].floors
			item.h = item.floors*3.55
			item.tiers[1].top = item.h
			item.design = studies[key].design
			msg.item = item.duplicate(true)
		else:
			view.light = "afternoon" if key in ["standard","sections","context"] else key
			view.context = key=="context"
			if key=="standard":
				item.design = {"facade":"parkstone","crown":"skylineLantern","roof":"pavers"}
			if key=="sections":
				item.design.sections = [{"end":4,"facade":"parkstone","trim":0},
					{"end":13,"facade":"exchange#carbon"},{"end":16,"facade":"harbor"}]
			if key=="afternoon":
				item.design.sections[1].glass = {"tint":3,"reflect":2,"clarity":1,"ratio":2,
					"frame":1,"metal":2,"pattern":1,"bands":1,"fins":1,"recess":1}
			if key in ["standard","sections","afternoon"]:
				msg.item = item.duplicate(true)
			if key=="context":
				for lot in [["north",4,47,28,33,34],["east",59,3,32,25,22],
						["foreground",-30,-23,20,24,48],["office",0,0,46,34,18]]:
					var x: int = lot[1]
					var y: int = lot[2]
					var x1: int = x+lot[3]
					var y1: int = y+lot[4]
					city.P.buildings.append({"bbl":lot[0],"base":0,"height":lot[5],
						"ring":[[x,y],[x1,y],[x1,y1],[x,y1]]})
				city._bidx_build()
				city.lot_ring["east"] = World._ring2([[59,3],[91,3],[91,28],[59,28]])
				city.dyn["east"] = {"bbl":"east","h":29.0,"fp":[[59,3],[88,3],[88,26],[59,26]]}
		if folder.is_empty():
			if msg.has("item"): assert(desk.rebuild(city,msg.item))
			desk.frame(view,sun)
		else:
			reply = {}
			if msg.has("item"):
				assert(desk.rebuild(city,msg.item))
				msg.erase("item")
			# Identical lot and camera bounds across different roof/trim variants.
			if not studies.has(key) or key=="park": desk.bounds = AABB(Vector3(0,0,-36),Vector3(48,60 if key=="office" else 73,36))
			await desk.capture(msg,city,sun,received)
			assert(reply.id==1 and reply.jpeg.length()>1000)
			var file := FileAccess.open(folder.path_join(key+".jpg"),FileAccess.WRITE)
			file.store_buffer(Marshalls.base64_to_raw(reply.jpeg))
			file.close()
		var chunk: MeshInstance3D = desk.model.chunks.desk
		assert(chunk.mesh.get_surface_count()>0 and desk.bounds.size.y>=item.h-0.11)
		if not msg.has("item") and key in ["aerial","morning","sunset","night","context"]:
			assert(chunk==previous)
		if key=="office": assert(not is_instance_valid(previous) or chunk!=previous)
		previous = chunk
		assert(city.chunks.is_empty() and city.dyn_props.is_empty())
		if key=="context":
			assert(desk.neighbours.visible and desk.neighbours.get_child_count()==3)
			assert(city.dyn.east.h==29.0)
			var ghosted := 0
			for block in desk.neighbours.get_children():
				if block.material_override: ghosted += 1
			assert(ghosted>0 and ghosted<3)
		elif not studies.has(key): assert(city.dyn.is_empty())
		if view.has("light"):
			assert(desk.camera.environment.sky != env.sky and not desk.private_walls.is_empty())
			assert(city.wall_mat.get_shader_parameter("room_gain")==original_gain)
			if key=="night":
				assert(desk.light.light_energy < 0.5 and desk.private_walls.values()[0].get_shader_parameter("room_gain")==1.0)
		assert(desk.model.wall_mat==city.wall_mat and desk.camera.environment!=env)
		print("PREVIEW ",key," ",desk.bounds)
	if not baseline:
		view.erase("light")
		view.erase("context")
		desk.frame(view,sun)
		assert(not desk.neighbours.visible and desk.light.basis==sun.basis)
		assert(desk.camera.environment.sky==env.sky and sun.light_energy>1.5)
		for i in desk.private_walls: assert(previous.get_surface_override_material(i)==null)
	desk.highlight([0.0,0.25])
	assert(desk.selection.mesh!=null)
	desk.highlight([])
	assert(desk.selection.mesh==null)
	desk.queue_free()
	city.queue_free()
	sun.queue_free()
	await process_frame
	print("PASS desk preview isolation, orbit, roof framing and design replacement")
	quit()
