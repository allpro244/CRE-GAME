# The street kit's parts (blender/street_kit.py) in a row, with the materials the game gives them, close up and without the city: seconds, not minutes.
#   xvfb-run -a godot --path <dev project> --resolution 1600x900 --script "$PWD/tools/kit-lineup.gd" -- --parts=medianbed*4,cafeset --out=x.png
#       [--from=0,1.6,5] [--at=0,0.7,0] [--gap=0.3] [--yaw=0] [--far] (the copy drawn farther off) [--hour=evening] [--season=0.25] [--fov=45] [--snow=0]
# PART*4 stands four in a row along x, as on a median. Prints each part's triangles, surfaces and far copy.
extends SceneTree
const World = preload("res://world.gd")
const Streets = preload("res://streets.gd")

func tris(m: Mesh) -> int:
	var n := 0
	for i in m.get_surface_count(): n += (m.surface_get_array_index_len(i) if m.surface_get_array_index_len(i) > 0 else m.surface_get_array_len(i)) / 3
	return n

func vec(s: String) -> Vector3:
	var p := s.split_floats(",")
	return Vector3(p[0], p[1], p[2])

func _initialize() -> void: run.call_deferred()

func run() -> void:
	var arg := {}
	for a in OS.get_cmdline_user_args():
		var kv := a.trim_prefix("--").split("=", true, 1)
		arg[kv[0]] = kv[1] if kv.size() > 1 else "1"
	for g in [["city_snow", float(arg.get("snow", "0"))], ["city_wet", 0.0], ["city_season", float(arg.get("season", "0.25"))], ["pixel_share", 1.0]]:
		if not StringName(g[0]) in RenderingServer.global_shader_parameter_get_list(): RenderingServer.global_shader_parameter_add(g[0], RenderingServer.GLOBAL_VAR_TYPE_FLOAT, g[1])
		else: RenderingServer.global_shader_parameter_set(g[0], g[1])
	var evening: bool = arg.get("hour", "") == "evening"
	var stage := Node3D.new()
	root.add_child(stage)
	var env := WorldEnvironment.new()
	var e := Environment.new()
	e.background_mode = Environment.BG_SKY
	e.sky = Sky.new()
	e.sky.sky_material = ProceduralSkyMaterial.new()
	if evening: e.sky.sky_material.energy_multiplier = 0.25
	e.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	e.ssao_enabled = true
	env.environment = e
	stage.add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation = Vector3(deg_to_rad(-12 if evening else -42), deg_to_rad(35), 0)
	sun.light_energy = 0.7 if evening else 1.5
	if evening: sun.light_color = Color(1.0, 0.7, 0.45)
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 40.0
	stage.add_child(sun)
	var ground := MeshInstance3D.new()
	ground.mesh = PlaneMesh.new()
	ground.mesh.size = Vector2(80, 80)
	ground.material_override = StandardMaterial3D.new()
	ground.material_override.albedo_color = Color(0.36, 0.36, 0.35)
	stage.add_child(ground)
	var world = World.new()
	var streets = Streets.new()
	world.add_child(streets)
	streets.W = world
	streets._commit_materials()
	var row := []
	var wide := 0.0
	for one: String in arg.get("parts", "medianbed").split(","):
		var kind := one.get_slice("*", 0)
		streets._kit[kind] = streets._kit_part("res://props/street_kit/%s.glb" % kind)
		streets._kit[kind + "_lod"] = streets._kit_part("res://props/street_kit/%s_lod.glb" % kind) if ResourceLoader.exists("res://props/street_kit/%s_lod.glb" % kind) else []
		var m: Mesh = streets._merged(kind)
		if m == null:
			print("KIT %s is missing" % kind)
			continue
		var near: Mesh = m if kind in (Streets as Script).get_script_constant_map().get("KIT_LODS", []) else world._near_prop(m)
		var far: Mesh = streets._lighter(kind, near) if streets.has_method("_lighter") else world._far_prop(near)
		print("KIT %-14s %5d triangles, %2d surfaces; far %s; %s" % [kind, tris(near), near.get_surface_count(), "the same" if far == null else "%d triangles, %d surfaces" % [tris(far), far.get_surface_count()], m.get_aabb().size.snappedf(0.01)])
		for k in (int(one.get_slice("*", 1)) if "*" in one else 1):
			var mi := MeshInstance3D.new()
			mi.mesh = far if arg.has("far") and far != null else near
			mi.rotation.y = deg_to_rad(float(arg.get("yaw", "0")))
			var box: AABB = mi.transform * m.get_aabb()
			var gap: float = 0.0 if "*" in one and k > 0 else float(arg.get("gap", "0.4"))
			mi.position.x = wide + gap - box.position.x
			wide += gap + box.size.x
			row.append(mi)
			stage.add_child(mi)
	for mi in row: mi.position.x -= wide * 0.5
	var cam := Camera3D.new()
	cam.fov = float(arg.get("fov", "45"))
	stage.add_child(cam)
	cam.look_at_from_position(vec(arg.get("from", "0,1.6,5")), vec(arg.get("at", "0,0.7,0")))
	for f in 4: await process_frame
	root.get_texture().get_image().save_png(arg.get("out", "kit.png"))
	world.free()
	quit()
