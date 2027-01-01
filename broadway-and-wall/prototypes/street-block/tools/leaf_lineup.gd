# Trees and lawn alone, in the game's own light: a picture in seconds, not minutes.
#   godot --path /tmp/godot-trees --resolution 1280x720 --script lineup.gd -- --photo --out=DIR --live=DIR --views='name:x,y,dist,yaw,tilt[,hour[,month[,lens[,share]]]];...'
extends SceneTree
var arg := {}
var atmo
var cam: Camera3D
var st
var W
var meter := CameraAttributesPractical.new()
var PL
var ss := 1.0
class Field:
	var bounds := Rect2(-300, -300, 600, 600)
	var image: Image
	var texture: ImageTexture
	var ground_texture: ImageTexture
	var tile_tops := {0: 60.0}
	var uploads := 1

func _initialize() -> void: run.call_deferred()
func wait(n: int) -> void:
	for i in n: await process_frame

func run() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		arg[kv[0].trim_prefix("--")] = kv[1] if kv.size() > 1 else "1"
	var t0 := Time.get_ticks_msec()
	if arg.has("still"): Engine.time_scale = 0.0      # (no wind, no clouds moving: two runs draw the same)
	var here: String = (get_script() as Script).resource_path.get_base_dir()
	mem("start")
	PL = load("res://photo_look.gd")
	W = load(here + "/stub_world.gd").new()
	root.add_child(W)
	var sun := DirectionalLight3D.new()
	root.add_child(sun)
	var env := Environment.new()
	var we := WorldEnvironment.new()
	we.environment = env
	root.add_child(we)
	atmo = load("res://atmosphere.gd").new()
	root.add_child(atmo)
	atmo.setup(sun, env)
	mem("atmosphere")
	cam = Camera3D.new()
	cam.keep_aspect = Camera3D.KEEP_WIDTH
	cam.fov = 72.0
	cam.near = 0.1
	cam.far = 9000.0
	cam.compositor = atmo.compositor
	cam.cull_mask = load("res://layers.gd").CAMERA
	root.add_child(cam)
	cam.current = true
	root.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
	ss = float(arg.get("ss", "1"))
	root.scaling_3d_scale = ss
	root.use_taa = false
	root.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA if arg.has("fxaa") else Viewport.SCREEN_SPACE_AA_DISABLED
	root.anisotropic_filtering_level = Viewport.ANISOTROPY_16X
	RenderingServer.directional_shadow_atlas_set_size(int(arg.get("atlas", "8192")), true)
	RenderingServer.directional_soft_shadow_filter_set_quality(RenderingServer.SHADOW_QUALITY_SOFT_MEDIUM)
	RenderingServer.global_shader_parameter_set("pixel_share", float(arg.get("share", "1")))
	# a field of no height round the trees, so that the shade is the open sky's
	var f := Field.new()
	f.image = Image.create(150, 150, false, Image.FORMAT_RGBAH)
	if arg.has("wall"):      # a tower to the west throws shade over the western half
		for x in range(30, 50):
			for y in range(40, 110): f.image.set_pixel(x, y, Color(60.0, 18.0, 17.0, 15.0))
	f.texture = ImageTexture.create_from_image(f.image)
	var g := Image.create(150, 150, false, Image.FORMAT_RGBA8)
	g.fill(Color(0.33, 0.36, 0.24, 1.0))
	f.ground_texture = ImageTexture.create_from_image(g)
	W.reflection_field = f
	atmo.meter = meter
	atmo.set_tier(2, str(arg.get("no", "")).split(",", false))
	atmo.world = null
	mem("tier")
	st = load(here + "/stub_streets.gd").new()
	mem("streets.gd")
	root.add_child(st)
	st.set_process(false)
	st.begin(W)
	mem("begin")
	st.ground_materials()
	mem("ground")
	await plant()
	mem("plant")
	print("LINEUP ready in %d ms, %d MB" % [Time.get_ticks_msec() - t0, OS.get_static_memory_usage() >> 20])
	reread()
	if arg.has("views"): await shoot(arg.views)
	RenderingServer.render_loop_enabled = false
	while arg.has("live"):
		OS.delay_msec(100)
		await process_frame
		var go: String = arg.live + "/go"
		if not FileAccess.file_exists(go): continue
		var line := FileAccess.get_file_as_string(go).get_slice("\n", 0)
		DirAccess.remove_absolute(go)
		if line == "quit": break
		var old := line.begins_with("old ")
		line = line.trim_prefix("old ")
		var lean := line.begins_with("lean ")      # (as Low and Medium have it)
		line = line.trim_prefix("lean ")
		var own := line.begins_with("own ")      # (full look, but only the shadows the trees' own copies throw)
		line = line.trim_prefix("own ")
		var hull := line.begins_with("hull ")      # (only the far shadow, at any distance)
		line = line.trim_prefix("hull ")
		var sunny := line.begins_with("sunny ")      # (no shadow at all: what the others are measured against)
		line = line.trim_prefix("sunny ")
		reread()
		PL.on = not old and arg.has("photo")
		PL.lean = lean
		PL.apply()
		RenderingServer.render_loop_enabled = true
		if st.has_method("_trees_wear"): st._trees_wear(0 if not PL.has("tones") else 1 if own or PL.lean or not PL.has("shadows") else 2)
		atmo.sun.shadow_enabled = not sunny
		for n in (st._shades if "_shades" in st else []): (n.multimesh.mesh.surface_get_material(0) as ShaderMaterial).set_shader_parameter("from", 0.0 if hull else 450.0)
		for n in st.tree_mmis:
			if not n.has_meta("cast"): n.set_meta("cast", n.cast_shadow)
			n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if hull else n.get_meta("cast")
		await shoot(line)
		RenderingServer.render_loop_enabled = false
		FileAccess.open(arg.live + "/done", FileAccess.WRITE).store_string("ok")
	quit()

func mem(w: String) -> void:
	var f := FileAccess.open("/proc/self/status", FileAccess.READ)
	for i in 30:
		var l := f.get_line()
		if l.begins_with("RssAnon") or l.begins_with("VmHWM"): print("MEM ", w, " ", l.replace("\t", " "))

func plant() -> void:
	# the ground: a lawn with a path, a street on its east side
	var lay := func(mat: Material, x0: float, z0: float, x1: float, z1: float, y: float) -> void:
		var pm := PlaneMesh.new()
		pm.size = Vector2(x1 - x0, z1 - z0)
		pm.subdivide_width = 8
		pm.subdivide_depth = 8
		var mi := MeshInstance3D.new()
		mi.mesh = pm
		mi.material_override = mat
		mi.position = Vector3((x0 + x1) * 0.5, y, (z0 + z1) * 0.5)
		root.add_child(mi)
	lay.call(st._M["forecourt"], -300.0, -300.0, 300.0, 300.0, 0.0)
	lay.call(st._M["parklawn"], -90.0, -90.0, 60.0, 90.0, 0.10)
	lay.call(st._M["path"], -20.0, -90.0, -16.5, 90.0, 0.12)
	lay.call(st._M["walks"][0], 60.0, -90.0, 65.0, 90.0, 0.15)
	lay.call(st._M["asphalt"], 65.0, -90.0, 75.0, 90.0, 0.03)
	lay.call(st._M["walks"][0], 75.0, -90.0, 80.0, 90.0, 0.15)
	if arg.has("houses"):
		for b in [[44.0, -84.0, 55.0, -20.0, 42.0, Color(0.30, 0.17, 0.13)], [84.0, -84.0, 96.0, 90.0, 16.0, Color(0.42, 0.36, 0.28)]]:
			var bm := BoxMesh.new()
			bm.size = Vector3(b[2] - b[0], b[4], b[3] - b[1])
			var wm := StandardMaterial3D.new()
			wm.albedo_color = b[5]
			wm.roughness = 0.9
			var wi := MeshInstance3D.new()
			wi.mesh = bm
			wi.material_override = wm
			wi.position = Vector3((b[0] + b[2]) * 0.5, b[4] * 0.5, (b[1] + b[3]) * 0.5)
			root.add_child(wi)
	# only the trees of the kit, and the shrubs
	var kit := {}
	for sp in st.TREES:
		kit[sp] = st._kit_part("res://props/street_kit/%s.glb" % sp)
		kit[sp + "_lod"] = st._kit_part("res://props/street_kit/%s_lod.glb" % sp)
	for k in ["park_fir", "park_border"]:
		kit[k] = st._kit_part("res://props/street_kit/%s.glb" % k)
		kit[k + "_lod"] = st._kit_part("res://props/street_kit/%s_lod.glb" % k)
	st._kit = kit
	st._commit_materials()
	var H := func(x: float, y: float, s: int) -> float: return st.hsh(x, y, s)
	var at := []
	# singles of each kind, in a row along the south
	for i in 6: at.append([st.TREES[i], -75.0 + i * 15.0 + (0 if i < 4 else 0), -60.0, "park"])
	# a second row of planes and locusts: how much neighbours differ
	for i in 9: at.append(["tree_plane" if i % 2 == 0 else "tree_locust", -80.0 + i * 15.0, -38.0, "park"])
	# a grove
	for i in 34:
		var q := Vector2(-50.0 + 34.0 * (H.call(i * 3.1, 1.7, 1) - 0.5) * 2.0, 32.0 + 30.0 * (H.call(i * 5.3, 2.9, 2) - 0.5) * 2.0)
		var clear := true
		for t in at: if Vector2(t[1], t[2]).distance_to(q) < 6.0: clear = false
		if clear: at.append(["tree_plane" if H.call(q.x, q.y, 78) < 0.6 else "tree_locust", q.x, q.y, "park"])
	# street rows
	for i in 18:
		var y := -84.0 + i * 10.0
		at.append([["tree_plane", "tree_locust", "tree_pear"][(i / 6) % 3] + ("_y" if H.call(61.0, y, 9) < 0.33 else ""), 62.5, y, "street"])
		at.append([["tree_pear", "tree_plane", "tree_locust"][(i / 6) % 3] + ("_y" if H.call(77.0, y, 9) < 0.33 else ""), 77.0, y, "street"])
	# a few out on the lawn
	for q in [[20.0, 20.0], [38.0, 46.0], [6.0, 60.0], [40.0, -5.0]]: at.append(["tree_plane" if q[0] < 30.0 else "tree_locust", q[0], q[1], "park"])
	st.xf = {}
	for t in at:
		var x: float = t[1]
		var y: float = t[2]
		var s: float
		var c: Color
		if t[3] == "park":
			c = Color(0.85 + 0.3 * H.call(x, y, 68), 0.9 + 0.2 * H.call(x, y, 69), 0.8 + 0.3 * H.call(y, x, 70))
			s = 0.95 + 0.35 * H.call(x, y, 76)
		else:
			var lt: float = 0.83 + 0.31 * H.call(x, y, 65)
			c = Color(lt * (0.95 + 0.1 * H.call(x, y, 66)), lt, lt * (0.85 + 0.25 * H.call(y, 1.0, 67)))
			s = (1.0 if t[0].ends_with("_y") else 0.85) * clampf(0.8 + 0.4 * H.call(x, y, 64), 0.8, 1.15)
		var b := Basis(Vector3.UP, H.call(x, y, 75) * TAU).scaled(Vector3.ONE * s)
		if not st.xf.has(t[0]): st.xf[t[0]] = []
		st.xf[t[0]].append([Transform3D(b, Vector3(x, 0.15, -y)), c])
	for i in 5: 
		if not st.xf.has("park_fir"): st.xf["park_fir"] = []
		st.xf["park_fir"].append([Transform3D(Basis(Vector3.UP, i * 1.3).scaled(Vector3.ONE * (0.9 + 0.1 * i)), Vector3(-5.0 + i * 9.0, 0.15, 72.0)), Color.WHITE])
	for i in 8:
		if not st.xf.has("park_border"): st.xf["park_border"] = []
		st.xf["park_border"].append([Transform3D(Basis(Vector3.UP, 0.0), Vector3(4.0 + i * 3.4, 0.12, -30.0)), Color.WHITE])
	for kind in st.xf:
		st.xf[kind] = {Vector2i(0, 0): st.xf[kind]}
		for mmi in st._batch(kind, st.xf[kind][Vector2i(0, 0)]):
			st.add_child(mmi)
			if kind.begins_with("park_"): mmi.visibility_range_end = maxf(mmi.visibility_range_end, 260.0)

func shoot(views: String) -> void:
	for v in views.split(";", false):
		var name := v.get_slice(":", 0)
		var what := v.get_slice(":", 1)
		if what.begins_with("old ") or what.begins_with("lean "):      # (the other look; or as Low and Medium have this one)
			PL.on = not what.begins_with("old ")
			PL.lean = what.begins_with("lean ")
			PL.apply()
			if st.has_method("_trees_wear"): st._trees_wear(0 if not PL.has("tones") else 1)
		var n := what.trim_prefix("old ").trim_prefix("lean ").split(",")
		var month := int(n[6]) if n.size() > 6 and n[6] != "" else 6
		var sky: String = "clear"
		if month in [12, 1, 2] and arg.get("snow", "") == "1": sky = "snow"
		atmo.set_sky({"month": month, "weather": sky, "precipitation": 0.0, "overcast": 0.0, "snow": 0.6 if sky == "snow" else 0.0})
		atmo.set_time_of_day(float(n[5]) if n.size() > 5 and n[5] != "" else 16.5)
		if PL.has("light"):
			atmo.street_light_on = true
			if atmo.street_light.town() != W.reflection_field: atmo.street_light.begin(W.reflection_field)
			await wait(2)
			atmo._update()
			atmo.street_light.strength(1.0)
			atmo.street_light.settle()
		# the game's own map camera (city.gd _place_map_camera)
		var focus := Vector3(float(n[0]), 0, -float(n[1]))
		var dist := float(n[2])
		var s := smoothstep(log(4.0), log(700.0), log(dist))
		var pitch: float = clamp(lerp(deg_to_rad(6.0), deg_to_rad(62.0), s) + float(n[4]), deg_to_rad(2.0), deg_to_rad(88.0))
		var yaw := deg_to_rad(float(n[3]))
		focus.y = lerp(1.7, 0.0, s)
		var lens := float(n[7]) if n.size() > 7 and n[7] != "" else 1.0
		cam.fov = rad_to_deg(2.0 * atan(tan(deg_to_rad(36.0)) / lens))
		RenderingServer.global_shader_parameter_set("pixel_share", float(n[8]) if n.size() > 8 else float(arg.get("share", "1")))
		root.scaling_3d_scale = float(n[9]) if n.size() > 9 and n[9] != "" else ss
		cam.look_at_from_position(focus + Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch)) * dist, focus, Vector3.UP)
		if n.size() > 12:      # eye and aim, metres: x east, y north, up
			cam.look_at_from_position(Vector3(float(n[10]), float(n[12]), -float(n[11])), Vector3(float(n[0]), float(n[13]), -float(n[1])), Vector3.UP)
			dist = Vector2(float(n[10]) - float(n[0]), float(n[11]) - float(n[1])).length()
		atmo.sun_reach(dist, clampf(dist * 2.5, 120.0, 3000.0))
		atmo.set_view_dist(dist)
		var t := Time.get_ticks_msec()
		await wait(int(arg.get("settle", "4")))
		await RenderingServer.frame_post_draw
		root.get_texture().get_image().save_png("%s/%s.png" % [arg.out, name])
		print("VIEW %s: %d calls, %.3fM triangles, video %d MB, static %d MB; %d ms" % [name,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) / 1e6,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) >> 20, OS.get_static_memory_usage() >> 20, Time.get_ticks_msec() - t])

var _read := {}
func reread() -> void:
	var first := _read.is_empty()
	var fresh := []
	for f in DirAccess.get_files_at("res://"):
		if not (f.ends_with(".gdshaderinc") or f in ["foliage.gdshader", "distant_tree.gdshader", "shrub.gdshader", "bedding.gdshader", "ground.gdshader", "bark.gdshader", "tree_shade.gdshader"]): continue
		var text := FileAccess.get_file_as_string("res://" + f)
		if _read.get(f, "") != text: fresh.append(f)
		_read[f] = text
	if first: return
	for f in fresh:
		var r = load("res://" + f)
		if r is ShaderInclude: r.code = _read[f]
	for f in _read:
		if f.ends_with(".gdshader") and (f in fresh or fresh.any(func(i): return i.ends_with("inc") and _read[f].contains(i))):
			(load("res://" + f) as Shader).code = _read[f] + "\n// %d" % Time.get_ticks_msec()
			print("READ ", f)
