# a CC0 model (res://cc0/<name>.glb) beside one of ours (res://life/car_<ours>.glb), the same
# length, from the same camera: --cc0=sedan --ours=sedan --len=4.85 --out=x.png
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
	e.background_mode = Environment.BG_SKY
	e.sky = Sky.new(); e.sky.sky_material = ProceduralSkyMaterial.new()
	e.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.environment = e
	root.add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation_degrees = Vector3(-50, -30, 0); sun.shadow_enabled = true
	root.add_child(sun)
	var ground := MeshInstance3D.new(); var pm := PlaneMesh.new(); pm.size = Vector2(60, 60); ground.mesh = pm
	root.add_child(ground)
	RenderingServer.global_shader_parameter_add("city_snow", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	RenderingServer.global_shader_parameter_add("city_wet", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	var L := float(args.get("len", "4.8"))
	# theirs, scaled to the real length, front to -z like ours
	var th: Node3D = load("res://cc0/%s.glb" % args.get("cc0", "sedan")).instantiate()
	root.add_child(th)
	var bb := AABB()
	var first := true
	for mi in th.find_children("*", "MeshInstance3D", true, false):
		var a: AABB = (mi as MeshInstance3D).global_transform * (mi as MeshInstance3D).mesh.get_aabb()
		bb = a if first else bb.merge(a)
		first = false
	var k := L / maxf(bb.size.z, bb.size.x)
	th.scale = Vector3.ONE * k
	th.rotation.y = float(args.get("cc0yaw", "180")) * PI / 180.0
	th.position = Vector3(2.6, -bb.position.y * k, 0)
	# ours
	var mat := ShaderMaterial.new(); mat.shader = load("res://life_car.gdshader")
	var scene = load("res://life/car_%s.glb" % args.get("ours", "sedan"))
	var inst: Node = scene.instantiate()
	var mesh: Mesh = null
	for c in inst.find_children("*", "MeshInstance3D", true, false):
		mesh = (c as MeshInstance3D).mesh; break
	inst.free()
	var mm := MultiMesh.new(); mm.transform_format = MultiMesh.TRANSFORM_3D; mm.use_custom_data = true; mm.use_colors = true
	mm.mesh = mesh; mm.instance_count = 1
	mm.set_instance_transform(0, Transform3D(Basis(), Vector3(-1.4, 0, 0)))
	mm.set_instance_color(0, Color(1, 1, 1, 1))
	var pc := Color(args.get("paint", "#8a1c1c"))
	mm.set_instance_custom_data(0, Color(pc.r, pc.g, pc.b, 0.0))
	var mmi := MultiMeshInstance3D.new(); mmi.multimesh = mm; mmi.material_override = mat
	root.add_child(mmi)
	var cam := Camera3D.new(); cam.fov = 50
	root.add_child(cam)
	cam.look_at_from_position(Vector3(-3.2, 1.5, -5.6), Vector3(0.6, 0.7, 0))
	for f in 4:
		await process_frame
	get_root().get_texture().get_image().save_png(args.get("out", "cmp.png"))
	print("CMP saved")
	quit()
