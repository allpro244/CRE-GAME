# A line-up of the traffic's vehicles (blender/life_kit.py, drawn with life_car.gdshader,
# as the parked ones are) for judging them close up without the city.
#   godot --path <dev> --resolution 1280x720 -s res://car_lineup.gd -- --out=x.png [--yaw=30]
extends SceneTree

func _initialize() -> void:
	var args := {}
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=")
		args[kv[0]] = kv[1] if kv.size() > 1 else "1"
	var root := Node3D.new()
	get_root().add_child(root)
	var env := WorldEnvironment.new()
	var e := Environment.new()
	# a daylight sky, so the paint and glass have something to reflect
	var sky := Sky.new()
	sky.sky_material = ProceduralSkyMaterial.new()
	e.background_mode = Environment.BG_SKY
	e.sky = sky
	e.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	e.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	e.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.environment = e
	root.add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation = Vector3(deg_to_rad(-40), deg_to_rad(40), 0)
	sun.light_energy = 1.6
	sun.shadow_enabled = true
	root.add_child(sun)
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new(); pm.size = Vector2(60, 60)
	ground.mesh = pm
	var gm := StandardMaterial3D.new(); gm.albedo_color = Color(0.3, 0.3, 0.32)
	ground.material_override = gm
	root.add_child(ground)
	RenderingServer.global_shader_parameter_add("city_snow", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, float(args.get("snow", "0")))
	RenderingServer.global_shader_parameter_add("city_wet", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	var mat := ShaderMaterial.new()
	mat.shader = load("res://life_car.gdshader")
	var models: Array = ["car_sedan", "car_hatch", "car_suv", "car_taxi", "car_van", "car_truck", "car_bus"]
	var paints: Array = [Color(0.5, 0.52, 0.55), Color(0.45, 0.05, 0.05), Color(0.04, 0.04, 0.05), Color(0.95, 0.72, 0.06), Color(0.9, 0.9, 0.88), Color(0.1, 0.25, 0.55), Color(0.1, 0.3, 0.62)]
	if args.has("only"):
		models = [args["only"]]
		paints = [Color(0.5, 0.52, 0.55) if not args.has("paint") else Color(args["paint"])]
	var x := -9.0 if not args.has("only") else 0.0
	var yaw := deg_to_rad(float(args.get("yaw", "35")))
	for i in models.size():
		# the same file the game reads (life_meshes.gd); --light: the model past flow.DETAIL_M
		var mesh: Mesh = preload("res://life_meshes.gd").mesh(models[i] + ("_lo" if args.has("light") else ""))
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_custom_data = true
		mm.use_colors = true
		mm.mesh = mesh
		mm.instance_count = 1
		mm.set_instance_transform(0, Transform3D(Basis(Vector3.UP, yaw), Vector3(x, 0.0, -float(i % 2) * 3.0)))
		mm.set_instance_color(0, Color(1, 1, 1, 1))
		mm.set_instance_custom_data(0, Color(paints[i].r, paints[i].g, paints[i].b, 0.0))
		var mi := MultiMeshInstance3D.new()
		mi.multimesh = mm
		mi.material_override = mat
		root.add_child(mi)
		x += 3.2 if models[i] != "car_bus" else 6.0
	var cam := Camera3D.new()
	cam.fov = 45
	root.add_child(cam)
	cam.look_at_from_position(Vector3(1.0, 3.2, 12.0), Vector3(1.0, 0.8, -1.0))
	if args.has("cam"):
		# --cam=x,y,z: the camera, looking at the car's middle (a parked car from 4 m, eye height)
		var cv: PackedStringArray = args["cam"].split(",")
		cam.look_at_from_position(Vector3(float(cv[0]), float(cv[1]), float(cv[2])), Vector3(0, 0.7, 0))
	for f in 3:
		await process_frame
	get_root().get_texture().get_image().save_png(args.get("out", "cars.png"))
	print("LINEUP saved")
	quit()
