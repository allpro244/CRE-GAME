# A line-up of the crowd's figures (blender/people_kit.py, drawn as people.gd draws them)
# for judging them close up without the city: both builds, every clip, a few seeds.
#   godot --path <dev> --resolution 1280x720 -s res://people_lineup.gd -- --out=x.png [--wet=1] [--lod=0] [--t=1.3]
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
	e.background_mode = Environment.BG_COLOR
	e.background_color = Color(0.62, 0.72, 0.85)
	e.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	e.ambient_light_color = Color(0.55, 0.6, 0.7)
	e.ambient_light_energy = 0.7
	e.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.environment = e
	root.add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation = Vector3(deg_to_rad(-40), deg_to_rad(30), 0)
	sun.light_energy = 1.6
	sun.shadow_enabled = not args.has("noshadow")
	root.add_child(sun)
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new(); pm.size = Vector2(40, 40)
	ground.mesh = pm
	var gm := StandardMaterial3D.new(); gm.albedo_color = Color(0.55, 0.54, 0.5)
	ground.material_override = gm
	root.add_child(ground)
	if args.has("wet"):
		RenderingServer.global_shader_parameter_add("city_wet", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, float(args["wet"]))
	else:
		RenderingServer.global_shader_parameter_add("city_wet", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	RenderingServer.global_shader_parameter_add("city_snow", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, float(args.get("snow", "0")))
	RenderingServer.global_shader_parameter_add("city_season", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, float(args.get("season", "0.8")))
	var ppl = load("res://people.gd").new()
	root.add_child(ppl)
	ppl.set_process(false)
	ppl._load_crowd("res://life/people.bin")
	var lod := int(args.get("lod", "0"))
	if args.has("style"):
		for b in ppl.crowd.size():
			ppl.crowd[b][0].material_override.set_shader_parameter("debug_style", int(args["style"]))
	if args.has("coat"):
		for b in ppl.crowd.size():
			for l in 3:
				ppl.crowd[b][l].material_override.set_shader_parameter("debug_coat", int(args["coat"]))
	if args.has("allhair"):
		for b in ppl.crowd.size():
			ppl.crowd[b][0].material_override.set_shader_parameter("debug_all_hair", true)
	# two rows: walkers (front), standing / talking / phone (back); masc and fem alternate
	var rng := RandomNumberGenerator.new()
	rng.seed = int(args.get("seed", "3"))
	var shirts: Array = ppl.SHIRTS
	for b in ppl.cnt.size():
		ppl.cnt[b] = [0, 0, 0]
	var k := 0
	var solo := args.has("solo")
	for row in 2:
		for i in 9:
			if solo and (row != 0 or i != 4):
				continue
			var x := (i - 4) * 1.1
			var z := -row * 2.2
			# find a seed whose build matches the column
			var seed := rng.randf()
			var want := (i + row) % 2
			while (1 if fmod(seed * 13.0, 1.0) < 0.5 else 0) != want:
				seed = rng.randf()
			var c: Color = shirts[rng.randi() % shirts.size()]
			c.a = seed + (0.0 if row == 0 else (2.0 if i % 3 != 0 else 4.0))
			if args.has("stand"):
				c.a = fmod(c.a, 1.0) + float(args["stand"])   # 2 standing, 4 talking, 8 sitting
			if args.has("office"):
				c.r = -maxf(c.r, 0.002)
			var bk: int = ppl.bucket_of(seed)
			var buf: PackedFloat32Array = ppl.bufs[bk][lod]
			var n: int = ppl.cnt[bk][lod]
			var o := n * 20
			var yaw := deg_to_rad(float(args.get("yaw", "180"))) + (0.0 if row == 0 else PI * (0.15 if i % 2 == 0 else -0.15))
			var bs := Basis(Vector3.UP, yaw)
			var vals := [bs.x.x, bs.y.x, bs.z.x, x, bs.x.y, bs.y.y, bs.z.y, 0.0, bs.x.z, bs.y.z, bs.z.z, z, 1, 1, 1, 1, c.r, c.g, c.b, c.a]
			for q in 20:
				buf[o + q] = vals[q]
			ppl.cnt[bk][lod] = n + 1
	for b in ppl.crowd.size():
		for l in 3:
			var mi: MultiMeshInstance3D = ppl.crowd[b][l]
			mi.multimesh.buffer = ppl.bufs[b][l]
			mi.multimesh.visible_instance_count = ppl.cnt[b][l]
			mi.custom_aabb = AABB(Vector3(-20, -1, -20), Vector3(40, 5, 40))
	var cam := Camera3D.new()
	cam.fov = 40
	root.add_child(cam)
	var d := float(args.get("dist", "9.5"))
	cam.look_at_from_position(Vector3(0, 1.6, d), Vector3(0, 1.0, -1.0))
	if args.has("strip"):
		# a walk in N moments over one stride pair (a walk cycle is two steps, ~1.44 m)
		var n := int(args["strip"])
		cam.look_at_from_position(Vector3(0, 1.2, d), Vector3(0, 0.95, 0))
		for k2 in n:
			for b in ppl.crowd.size():
				for l in 3:
					ppl.crowd[b][l].material_override.set_shader_parameter("debug_time", 100.0 + float(k2) / float(n) * float(args.get("cycle", "1.0")))
			for f in 3:
				await process_frame
			get_root().get_texture().get_image().save_png(args.get("out", "strip").trim_suffix(".png") + "_%d.png" % k2)
		print("LINEUP strip saved")
		quit()
		return
	for f in int(args.get("frames", "4")):
		await process_frame
	get_root().get_texture().get_image().save_png(args.get("out", "lineup.png"))
	print("LINEUP saved ", args.get("out", "lineup.png"))
	quit()
