# Broadway & Wall — Godot performance test: a whole neighbourhood of the detailed block.
#
# The block Blender built is repeated on a grid (default 7 x 7 = 49 blocks, about
# half a square kilometre of full street-level detail, no level-of-detail tricks
# beyond what Godot does on its own), so you can see how the engine holds up at
# something closer to city scale on YOUR graphics card.
#
#   godot --path . res://perf.tscn                     walk it; 1/2/3 = low/medium/high, G = fly, H = hide counter
#   godot --path . res://perf.tscn -- --bench          fly a fixed route at each quality level, print + save the numbers
#   godot --path . res://perf.tscn -- --grid=9         a bigger neighbourhood (9 x 9 = 81 blocks)
#
# Results of --bench go to ../shots/perf_<graphics card>.json and are printed.
extends Node3D

const EYE := 1.85
const STEP_X := 75.4    # block width 63.1 m + one 12.3 m street
const STEP_Z := 63.0    # block depth 50.7 m + one 12.3 m street
const PROPS := ["tree", "lamp", "ac", "can", "bag", "hydrant", "box", "manhole", "sign"]

var grid := 7
var bench := false
var bench_seconds := 20.0
var tier := 2
var cam: Camera3D
var sun: DirectionalLight3D
var env: Environment
var hud: Label
var footprints: Array = []
var props: Array = []          # GeometryInstance3D street props, for visibility ranges
var yaw := 0.0
var pitch := 0.0
var fly := false
var frame_ms: Array = []
var hud_t := 0.0
# benchmark state
var route: Array = []
var bench_tier := 0
var bench_t := 0.0
var results: Array = []
var quit_after := false        # --bench from the command line quits when done; B in the window stays open
var report := ""               # finished benchmark, shown on screen

func _ready() -> void:
	for a in OS.get_cmdline_user_args():
		if a == "--bench": bench = true
		elif a.begins_with("--grid="): grid = int(a.split("=")[1])
		elif a.begins_with("--bench-seconds="): bench_seconds = float(a.split("=")[1])
	var t0 := Time.get_ticks_msec()
	var blk: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://block.json"))
	var cfg: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://shots.json"))

	# the block's own outline (plus its sidewalk): props inside it belong to the block
	var pts := PackedVector2Array()
	for pc in blk["block"]["parcels"]:
		for p in pc["ring"]:
			pts.append(Vector2(p[0], -p[1]))
	var own: PackedVector2Array = Geometry2D.offset_polygon(Geometry2D.convex_hull(pts), 3.2)[0]
	var rings: Array = []
	for b in blk["block"]["buildings"]:
		var r := PackedVector2Array()
		for p in b["ring"]:
			r.append(Vector2(p[0], -p[1]))
		rings.append(r)

	var scene: PackedScene = load("res://block.glb")
	var h := grid / 2
	for i in range(-h, grid - h):
		for j in range(-h, grid - h):
			var tile: Node3D = scene.instantiate()
			var flip := (i + j) % 2 != 0
			tile.position = Vector3(i * STEP_X, 0, j * STEP_Z)
			if flip:
				tile.rotation.y = PI
			add_child(tile)
			for c in tile.find_children("*", "", true, false):
				var nm := String(c.name)
				if nm.begins_with("context") or nm == "ground":
					c.queue_free()
					continue
				var kind := nm.split("_")[0].rstrip("0123456789")
				if c is GeometryInstance3D and kind in PROPS:
					var lp := Vector2(c.position.x, c.position.z)
					if kind != "ac" and kind != "sign" and not Geometry2D.is_point_in_polygon(lp, own):
						c.queue_free()   # props across the street belong to the next tile
						continue
					props.append(c)
			for r in rings:
				var w := PackedVector2Array()
				for p in r:
					var q: Vector2 = -p if flip else p
					w.append(q + Vector2(i * STEP_X, j * STEP_Z))
				footprints.append(w)

	# one street surface under everything
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(grid * STEP_X + 200, grid * STEP_Z + 200)
	ground.mesh = pm
	var gm := StandardMaterial3D.new()
	if ResourceLoader.exists("res://block_asphalt_02_diff.jpg"):
		gm.albedo_texture = load("res://block_asphalt_02_diff.jpg")
	else:
		gm.albedo_color = Color(0.18, 0.18, 0.19)
	gm.uv1_triplanar = true
	gm.uv1_world_triplanar = true
	gm.uv1_scale = Vector3(0.2, 0.2, 0.2)
	gm.roughness = 0.9
	ground.material_override = gm
	ground.position.y = -0.01
	add_child(ground)

	# sun + sky, as in the comparison scene
	var az := deg_to_rad(float(cfg["sun"]["azimuth_deg"]))
	var el := deg_to_rad(float(cfg["sun"]["elevation_deg"]))
	sun = DirectionalLight3D.new()
	add_child(sun)
	sun.look_at_from_position(Vector3(sin(az) * cos(el), sin(el), -cos(az) * cos(el)), Vector3.ZERO, Vector3.UP)
	sun.light_energy = 3.2
	sun.light_color = Color(1.0, 0.96, 0.9)
	sun.shadow_enabled = true
	env = Environment.new()
	var sky := Sky.new()
	sky.sky_material = PhysicalSkyMaterial.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.25
	env.fog_enabled = true
	env.fog_light_color = Color(0.72, 0.8, 0.9)
	env.fog_density = 0.0015
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)

	cam = Camera3D.new()
	cam.keep_aspect = Camera3D.KEEP_WIDTH
	cam.fov = 72.0
	cam.near = 0.05
	cam.far = 3000.0
	add_child(cam)
	cam.look_at_from_position(Vector3(-24, EYE, 34.3), Vector3(4, 7, 24), Vector3.UP)
	yaw = cam.rotation.y
	pitch = cam.rotation.x

	hud = Label.new()
	hud.position = Vector2(12, 10)
	hud.add_theme_font_size_override("font_size", 18)
	hud.add_theme_color_override("font_outline_color", Color.BLACK)
	hud.add_theme_constant_override("outline_size", 6)
	var layer := CanvasLayer.new()
	layer.add_child(hud)
	add_child(layer)

	apply_tier(tier)
	print("PERF %d blocks built in %d ms on %s" % [grid * grid, Time.get_ticks_msec() - t0, RenderingServer.get_video_adapter_name()])
	if bench:
		quit_after = true
		start_bench()

func start_bench() -> void:
	bench = true
	report = ""
	results.clear()
	bench_t = 0.0
	bench_ms.clear(); bench_calls = 0.0; bench_tris = 0.0; bench_n = 0
	if route.is_empty():
		_make_route()
	bench_tier = 0
	apply_tier(0)

# Quality levels. Low is meant for integrated graphics, High is the comparison look.
func apply_tier(t: int) -> void:
	tier = t
	var vp := get_viewport()
	var ranges := [90.0, 180.0, 400.0]
	env.sdfgi_enabled = t == 2
	env.ssil_enabled = t == 2
	env.ssr_enabled = t == 2
	env.ssao_enabled = t >= 1
	env.glow_enabled = t >= 1
	vp.use_taa = t >= 1
	vp.msaa_3d = Viewport.MSAA_DISABLED if t >= 1 else Viewport.MSAA_2X
	vp.mesh_lod_threshold = [4.0, 2.0, 1.0][t]
	vp.scaling_3d_scale = [0.75, 1.0, 1.0][t]
	sun.directional_shadow_mode = [DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS, DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS, DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS][t]
	sun.directional_shadow_max_distance = [120.0, 220.0, 300.0][t]
	RenderingServer.directional_shadow_atlas_set_size([2048, 4096, 8192][t], true)
	for p in props:
		if is_instance_valid(p):
			p.visibility_range_end = ranges[t]
			p.visibility_range_end_margin = 10.0
	frame_ms.clear()

func _make_route() -> void:
	# along the streets at eye height, then a rooftop pass over the whole grid
	var ext := (grid / 2) * STEP_X
	route = [
		Vector3(-ext, EYE, STEP_Z * 0.5 + 1), Vector3(ext, EYE, STEP_Z * 0.5 + 1),
		Vector3(ext * 0.5 + STEP_X * 0.5, EYE, STEP_Z * 0.5 + 1),
		Vector3(STEP_X * 0.5 + 1, EYE, -ext), Vector3(STEP_X * 0.5 + 1, 60, ext),
		Vector3(-ext, 90, -ext)]

func _route_at(u: float) -> Transform3D:
	var n := route.size() - 1
	var x: float = clamp(u, 0.0, 0.9999) * n
	var i := int(x)
	var p: Vector3 = route[i].lerp(route[i + 1], x - i)
	var ahead: Vector3 = route[min(i + 1, n)]
	if ahead.distance_to(p) < 1.0:
		ahead = p + Vector3(1, 0, 0)
	var look := Vector3(ahead.x, p.y - (6.0 if p.y > 20 else -1.0), ahead.z)
	return Transform3D.IDENTITY.looking_at(look - p, Vector3.UP).translated(p)

# Frame time from the wall clock, not `delta`: Godot's delta smoothing snaps delta to
# whole fractions of the monitor's refresh, which rounded the first real 1% lows to
# exactly 300 and 90 fps (RTX 5070 Ti run, 2026-12-15).
var last_us := 0
var real_ms := 0.0

func _process(delta: float) -> void:
	var now := Time.get_ticks_usec()
	real_ms = (now - last_us) / 1000.0 if last_us > 0 else delta * 1000.0
	last_us = now
	frame_ms.append(real_ms)
	if frame_ms.size() > 600:
		frame_ms.pop_front()
	hud_t += delta
	if hud_t > 0.25:
		hud_t = 0.0
		_update_hud()
	if bench:
		_bench_step(delta)
		return
	var dir := Vector3.ZERO
	var fwd := -cam.global_transform.basis.z if fly else Vector3(-sin(yaw), 0, -cos(yaw))
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	if Input.is_key_pressed(KEY_W): dir += fwd
	if Input.is_key_pressed(KEY_S): dir -= fwd
	if Input.is_key_pressed(KEY_D): dir += right
	if Input.is_key_pressed(KEY_A): dir -= right
	if fly and Input.is_key_pressed(KEY_E): dir += Vector3.UP
	if fly and Input.is_key_pressed(KEY_Q): dir -= Vector3.UP
	var speed := (6.0 if Input.is_key_pressed(KEY_SHIFT) else 1.6) * (8.0 if fly else 1.0)
	var step := dir.normalized() * speed * delta
	if fly:
		cam.position += step
	else:
		for d in [Vector3(step.x, 0, 0), Vector3(0, 0, step.z)]:
			var nxt: Vector3 = cam.position + d
			if not _blocked(Vector2(nxt.x, nxt.z)):
				cam.position = nxt
		cam.position.y = EYE
	cam.rotation = Vector3(pitch, yaw, 0)

func _blocked(p: Vector2) -> bool:
	for r in footprints:
		if Geometry2D.is_point_in_polygon(p, r):
			return true
		for i in r.size():
			if Geometry2D.get_closest_point_to_segment(p, r[i], r[(i + 1) % r.size()]).distance_to(p) < 0.3:
				return true
	return false

func _unhandled_input(e: InputEvent) -> void:
	if bench:
		return
	if e is InputEventMouseButton and e.pressed:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif e is InputEventKey and e.pressed:
		match e.keycode:
			KEY_ESCAPE:   # first press frees the mouse, second quits
				if Input.mouse_mode == Input.MOUSE_MODE_VISIBLE:
					get_tree().quit()
				Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
			KEY_1: apply_tier(0)
			KEY_2: apply_tier(1)
			KEY_3: apply_tier(2)
			KEY_G: fly = not fly
			KEY_H: hud.visible = not hud.visible
			KEY_B: start_bench()
			KEY_F11:
				var full := DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN
				DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if full else DisplayServer.WINDOW_MODE_FULLSCREEN)
	elif e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		yaw -= e.relative.x * 0.0025
		pitch = clamp(pitch - e.relative.y * 0.0025, -1.5, 1.5)

func _stats(ms: Array) -> Dictionary:
	if ms.is_empty():
		return {"avg_ms": 0.0, "fps": 0.0, "low1_fps": 0.0}
	var s := ms.duplicate()
	s.sort()
	var tot := 0.0
	for m in s: tot += m
	var avg := tot / s.size()
	var p99: float = s[int(s.size() * 0.99) - 1 if s.size() > 1 else 0]
	return {"avg_ms": avg, "fps": 1000.0 / avg, "low1_fps": 1000.0 / p99}

func _update_hud() -> void:
	var st := _stats(frame_ms)
	hud.text = "%s   tier %s   %d blocks\n%.0f fps   %.1f ms   1%% low %.0f fps\ndraw calls %d   triangles %.1f M   video memory %.0f MB\n1/2/3 quality  G fly  H hide  F11 full screen  Esc twice quit  B benchmark (about 1.5 minutes)%s" % [
		RenderingServer.get_video_adapter_name(), ["LOW", "MEDIUM", "HIGH"][tier], grid * grid,
		st["fps"], st["avg_ms"], st["low1_fps"],
		Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
		Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME) / 1e6,
		Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0,
		("\n\n" + report) if report != "" else ""]
	if bench:
		hud.text = "BENCHMARK running: %s quality, %.0f of %.0f s   (hands off)\n" % [["LOW", "MEDIUM", "HIGH"][bench_tier], bench_t, bench_seconds + 2.0] + hud.text

var bench_ms: Array = []
var bench_calls := 0.0
var bench_tris := 0.0
var bench_n := 0

func _bench_step(delta: float) -> void:
	bench_t += delta
	cam.global_transform = _route_at(bench_t / bench_seconds)
	if bench_t > 2.0:   # let the tier settle (shaders, GI) before measuring
		bench_ms.append(real_ms)
		bench_calls += Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)
		bench_tris += Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)
		bench_n += 1
	if bench_t >= bench_seconds + 2.0:
		var st := _stats(bench_ms)
		st["tier"] = ["low", "medium", "high"][bench_tier]
		st["draw_calls"] = bench_calls / max(1, bench_n)
		st["triangles_m"] = bench_tris / max(1, bench_n) / 1e6
		st["video_mem_mb"] = Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0
		results.append(st)
		print("PERF %-6s  %6.1f fps avg  %6.1f fps 1%% low  %5.1f ms  %6.0f draw calls  %5.1f M tris" % [st["tier"], st["fps"], st["low1_fps"], st["avg_ms"], st["draw_calls"], st["triangles_m"]])
		bench_ms.clear(); bench_calls = 0.0; bench_tris = 0.0; bench_n = 0; bench_t = 0.0
		bench_tier += 1
		if bench_tier > 2:
			_save_results()
			bench = false
			if quit_after:
				get_tree().quit()
			else:
				apply_tier(2)
			return
		apply_tier(bench_tier)

func _save_results() -> void:
	var gpu := RenderingServer.get_video_adapter_name()
	var out := {"gpu": gpu, "driver": RenderingServer.get_video_adapter_api_version(), "cpu": OS.get_processor_name(),
		"blocks": grid * grid, "resolution": str(get_viewport().get_visible_rect().size), "results": results}
	var safe := gpu.to_lower().replace(" ", "_").replace("(", "").replace(")", "").replace(",", "")
	var name := "perf_%s.json" % safe.substr(0, 40)
	# run from the editor or the command line: ../shots; run as the exported program: beside the .exe
	var dir := ProjectSettings.globalize_path("res://../shots") if OS.has_feature("editor") else OS.get_executable_path().get_base_dir()
	DirAccess.make_dir_recursive_absolute(dir)
	var path := dir.path_join(name)
	var f := FileAccess.open(path, FileAccess.WRITE)
	if f == null:
		path = OS.get_user_data_dir().path_join(name)
		f = FileAccess.open(path, FileAccess.WRITE)
	var text := JSON.stringify(out, "  ")
	if f != null:
		f.store_string(text)
	DisplayServer.clipboard_set(text)
	var lines := "BENCHMARK DONE (also copied to the clipboard; paste it to Claude)\n%s, %s" % [gpu, out["resolution"]]
	for r in results:
		lines += "\n%-6s  %5.0f fps   1%% low %4.0f fps   %5.1f ms" % [r["tier"], r["fps"], r["low1_fps"], r["avg_ms"]]
	lines += "\nsaved to " + path
	report = lines
	print("PERF results saved to ", path)
