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
	for key in ["residences","aerial","office"]:
		var msg := {"id":1,"view":view}
		if key=="aerial":
			view.el = 1.04
		else:
			if key=="office":
				view.el = 0.33
				item.design = {"facade":"breuer","depthAdd":["bays"],"roof":"gravel","trim":3,"second":{"at":"top","facade":"harbor"}}
			msg.item = item.duplicate(true)
		if folder.is_empty():
			if msg.has("item"): assert(desk.rebuild(city,msg.item))
			desk.frame(view,sun)
		else:
			reply = {}
			if msg.has("item"):
				assert(desk.rebuild(city,msg.item))
				msg.erase("item")
			# Identical lot and camera bounds across different roof/trim variants.
			desk.bounds = AABB(Vector3(0,0,-36),Vector3(48,60 if key=="office" else 73,36))
			await desk.capture(msg,city,sun,received)
			assert(reply.id==1 and reply.jpeg.length()>1000)
			var file := FileAccess.open(folder.path_join(key+".jpg"),FileAccess.WRITE)
			file.store_buffer(Marshalls.base64_to_raw(reply.jpeg))
			file.close()
		var chunk: MeshInstance3D = desk.model.chunks.desk
		assert(chunk.mesh.get_surface_count()>0 and desk.bounds.size.y>=56.7)
		if key=="aerial": assert(chunk==previous)
		if key=="office": assert(not is_instance_valid(previous) or chunk!=previous)
		previous = chunk
		assert(city.dyn.is_empty() and city.chunks.is_empty() and city.dyn_props.is_empty())
		assert(desk.model.wall_mat==city.wall_mat and desk.camera.environment!=env)
		print("PREVIEW ",key," ",desk.bounds)
	# Reusing a studio after a change in sun or cloud must update lighting,
	# without sharing the neutral preview environment with the map.
	env.ambient_light_energy = 1.37
	env.ambient_light_color = Color("90a7b5")
	env.ambient_light_sky_contribution = 0.23
	sun.shadow_opacity = 0.42
	sun.shadow_normal_bias = 0.95
	sun.light_angular_distance = 0.53
	desk.frame(view,sun)
	assert(is_equal_approx(desk.light.shadow_opacity,sun.shadow_opacity))
	assert(is_equal_approx(desk.light.shadow_normal_bias,sun.shadow_normal_bias))
	assert(is_equal_approx(desk.light.light_angular_distance,sun.light_angular_distance))
	assert(desk.camera.environment.ambient_light_color==env.ambient_light_color)
	assert(is_equal_approx(desk.camera.environment.ambient_light_energy,env.ambient_light_energy))
	assert(is_equal_approx(desk.camera.environment.ambient_light_sky_contribution,env.ambient_light_sky_contribution))
	assert(desk.camera.environment.background_mode==Environment.BG_COLOR and not desk.camera.environment.fog_enabled)
	# Pan with a zoomed camera. No change of orbit, distance or geometry.
	view.zoom = 3.2
	desk.frame(view,sun)
	var framed := desk.camera.transform
	for pan in [-0.5,0.5,0.0]:
		view.pan = pan
		desk.frame(view,sun)
		assert(desk.camera.basis.is_equal_approx(framed.basis))
		assert(desk.camera.position.is_equal_approx(framed.origin + Vector3.UP*pan*desk.bounds.size.y))
		assert(desk.model.chunks.desk==previous)
	print("PASS floor inspection and recentering")
	desk.highlight([0.0,0.25])
	assert(desk.selection.mesh!=null)
	desk.highlight([])
	assert(desk.selection.mesh==null)
	# A proposed lobby is isolated from the city's completed work. A
	# component upgrade does not select a new facade or alter a footprint.
	var finishes := [{"bbl":"office","lobby":0.50,"facade":0.50,"grade":"B","scaffold":true}]
	city.cell_of_bbl["office"]="lot"
	city.set_finishes(finishes)
	assert(city.cells_due==["lot"])
	city.cells_due.clear()
	city.cells_due_set.clear()
	city.set_finishes(finishes.duplicate(true))
	assert(city.cells_due.is_empty())
	var previous_design: Dictionary = item.design.duplicate(true)
	var previous_tiers: Array = item.tiers.duplicate(true)
	item.finish={"lobby":0.95,"facade":0.5}
	assert(desk.rebuild(city,item))
	assert(item.design==previous_design and item.tiers==previous_tiers)
	assert(desk.model.finishes.is_empty() and city.finishes.office.lobby==0.5)
	var work := World.MB.new()
	city._volume(work,city.lot_ring.office,0,16,"brick",Color.WHITE,false,false,true,World.G_LOBBY,1980,"office")
	assert(work.surf.has(city._site_mat("scaffold")))
	city.set_finishes([{"bbl":"office","lobby":0.95,"facade":0.5,"grade":"B","scaffold":false}])
	assert(city.cells_due==["lot"])
	var completed := World.MB.new()
	city._volume(completed,city.lot_ring.office,0,16,"brick",Color.WHITE,false,false,true,World.G_LOBBY,1980,"office")
	assert(not completed.surf.has(city._site_mat("scaffold")))
	assert(completed.surf.has(city.lamp_mat) and not work.surf.has(city.lamp_mat))
	# A lobby-only improvement or reclassification must not resurface a
	# concrete wall. Completed facade work should reduce its wear alone.
	var panels := []
	for quality in [
		{"lobby":0.30,"grade":"C","facade":0.4,"facadeCondition":0.4},
		{"lobby":0.95,"grade":"C","facade":0.4,"facadeCondition":0.4},
		{"lobby":0.95,"grade":"A","facade":0.4,"facadeCondition":0.4},
		{"lobby":0.95,"grade":"A","facade":0.4,"facadeCondition":0.4,"scaffold":true},
		{"lobby":0.95,"grade":"A","facade":0.8,"facadeCondition":0.9}]:
		quality.bbl="office"
		city.set_finishes([quality])
		var panel := World.MB.new()
		city._volume(panel,city.lot_ring.office,0,21.3,"breuer",Color.WHITE,false,false,true,World.G_LOBBY,1981,"office",-1,true,true,false,true)
		panels.append(panel.surf[city.wall_mat])
	assert(panels[0].c1==panels[1].c1)
	assert(panels[2].c1==panels[3].c1)
	assert(panels[1].c1[3]>=2 and panels[1].c1[3]<=3)
	assert(panels[2].c1[3]>=4 and panels[2].c1[3]<=5)
	for i in panels[1].c1.size():
		if i%4==3:
			assert(is_equal_approx(panels[1].c1[i]-2.0,panels[2].c1[i]-4.0))
		else:
			assert(panels[1].c1[i]==panels[2].c1[i])
	assert(panels[3].c1[3]>panels[4].c1[3])
	assert(panels[0].c0==panels[2].c0 and panels[0].v==panels[2].v)
	print("PASS independent facade condition, lobby grade and class")
	city.set_finishes([])
	assert(city.finishes.is_empty())
	print("PASS isolated proposal, unchanged geometry, finish updates and scaffold removal")
	desk.queue_free()
	city.queue_free()
	sun.queue_free()
	await process_frame
	print("PASS desk preview isolation, orbit, roof framing and design replacement")
	quit()
