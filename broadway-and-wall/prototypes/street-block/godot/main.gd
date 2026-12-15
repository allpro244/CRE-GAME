# Broadway & Wall — street-level prototype, Godot side.
#
# Loads the block Blender built (block.glb) and lets you walk it.
#   godot --path .                      walk: WASD, mouse to look (click to grab), Shift to run, Esc to release
#   godot --path . -- --shots           render every camera in shots.json to ../shots/godot_*.png and quit
#
# The shared files are in Blender's frame (x, y, z-up); Godot is y-up, so a
# point (x, y, z) there is (x, z, -y) here — the same mapping as the Bevy side.
extends Node3D

const EYE := 1.85
const SETTLE := 60   # frames for TAA / SDFGI to settle before a shot

var cam: Camera3D
var footprints: Array = []   # Array[PackedVector2Array] in (x, z)
var yaw := 0.0
var pitch := 0.0
var shots: Array = []
var shot_i := 0
var shot_frames := 0
var shot_mode := false
var frame_ms: Array = []
var evening := false
var prefix := "godot_"
var t0 := 0

static func b2g(p: Array) -> Vector3:
	return Vector3(p[0], p[2], -p[1])

func _ready() -> void:
	var cfg: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://shots.json"))
	var blk: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://block.json"))
	t0 = Time.get_ticks_msec()
	evening = "--evening" in OS.get_cmdline_user_args()
	shots = cfg["shots"]
	var sun_cfg: Dictionary = cfg["sun"]
	if evening:
		sun_cfg = cfg["evening"]
		prefix = "godot_evening_"
		shots = shots.filter(func(s): return s["name"] in cfg["evening"]["shots"])
	for part in [blk["block"]] + blk["context"]:
		for b in part["buildings"]:
			if b["height"] > 0.5:
				var r := PackedVector2Array()
				for p in b["ring"]:
					r.append(Vector2(p[0], -p[1]))
				footprints.append(r)

	# the block, as Blender exported it
	var scene: PackedScene = load("res://block.glb")
	var city := scene.instantiate()
	add_child(city)
	print("GODOT scene loaded in %d ms" % (Time.get_ticks_msec() - t0))
	if evening:   # a warm light in every street lamp head
		for n in city.find_children("lamp*", "", true, false):
			var l := OmniLight3D.new()
			l.light_color = Color(1.0, 0.78, 0.5)
			l.light_energy = 3.0
			l.omni_range = 20.0
			l.position = Vector3(0, 5.5, 0)
			n.add_child(l)

	# sun: azimuth clockwise from Blender's +y, elevation above the horizon
	var az := deg_to_rad(float(sun_cfg["azimuth_deg"]))
	var el := deg_to_rad(float(sun_cfg["elevation_deg"]))
	var to_sun := b2g([sin(az) * cos(el), cos(az) * cos(el), sin(el)])
	var sun := DirectionalLight3D.new()
	add_child(sun)
	sun.look_at_from_position(to_sun, Vector3.ZERO, Vector3.UP)
	sun.light_energy = 1.4 if evening else 3.2
	sun.light_color = Color(1.0, 0.62, 0.38) if evening else Color(1.0, 0.96, 0.9)
	sun.shadow_enabled = true
	sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
	sun.directional_shadow_max_distance = 260.0
	sun.directional_shadow_split_1 = 0.05
	sun.directional_shadow_split_2 = 0.15
	sun.directional_shadow_split_3 = 0.4
	sun.shadow_blur = 1.0

	var env := Environment.new()
	var sky_mat := PhysicalSkyMaterial.new()
	var sky := Sky.new()
	sky.sky_material = sky_mat
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 2.2 if evening else 1.25
	env.ssao_enabled = true
	env.ssil_enabled = true
	env.sdfgi_enabled = true
	env.sdfgi_use_occlusion = true
	env.sdfgi_cascades = 4
	env.sdfgi_min_cell_size = 0.2
	env.ssr_enabled = true
	env.glow_enabled = true
	env.glow_bloom = 0.05
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_DEPTH
	env.fog_light_color = Color(0.72, 0.8, 0.9)
	env.fog_depth_begin = 80.0
	env.fog_depth_end = 600.0
	env.fog_density = 0.4
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)

	cam = Camera3D.new()
	cam.keep_aspect = Camera3D.KEEP_WIDTH   # fov below is horizontal, like Blender's and shots.json
	cam.fov = 72.0
	cam.near = 0.05
	cam.far = 2000.0
	add_child(cam)
	cam.look_at_from_position(Vector3(-24, EYE, 37.6), Vector3(4, 7.5, 26), Vector3.UP)
	yaw = cam.rotation.y
	pitch = cam.rotation.x

	shot_mode = "--shots" in OS.get_cmdline_user_args()
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path("res://../shots"))

func _process(delta: float) -> void:
	if shot_mode:
		_run_shots(delta)
		return
	var dir := Vector3.ZERO
	var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	if Input.is_key_pressed(KEY_W): dir += fwd
	if Input.is_key_pressed(KEY_S): dir -= fwd
	if Input.is_key_pressed(KEY_D): dir += right
	if Input.is_key_pressed(KEY_A): dir -= right
	var speed := 6.0 if Input.is_key_pressed(KEY_SHIFT) else 1.6
	var step := dir.normalized() * speed * delta
	for d in [Vector3(step.x, 0, 0), Vector3(0, 0, step.z)]:
		var nxt: Vector3 = cam.position + d
		if not _blocked(Vector2(nxt.x, nxt.z)):
			cam.position = nxt
	cam.position.y = EYE
	cam.rotation = Vector3(pitch, yaw, 0)

func _unhandled_input(e: InputEvent) -> void:
	if shot_mode:
		return
	if e is InputEventMouseButton and e.pressed:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif e is InputEventKey and e.pressed and e.keycode == KEY_ESCAPE:
		Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	elif e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		yaw -= e.relative.x * 0.0025
		pitch = clamp(pitch - e.relative.y * 0.0025, -1.4, 1.4)

func _blocked(p: Vector2) -> bool:
	for r in footprints:
		if Geometry2D.is_point_in_polygon(p, r):
			return true
		for i in r.size():
			var q := Geometry2D.get_closest_point_to_segment(p, r[i], r[(i + 1) % r.size()])
			if q.distance_to(p) < 0.3:
				return true
	return false

func _run_shots(delta: float) -> void:
	if shot_i >= shots.size():
		var s := 0.0
		for m in frame_ms: s += m
		print("GODOT frame time (software renderer, mean of %d frames): %.1f ms" % [frame_ms.size(), s / max(1, frame_ms.size())])
		get_tree().quit()
		return
	var sh: Dictionary = shots[shot_i]
	if shot_frames == 0:
		cam.look_at_from_position(b2g(sh["pos"]), b2g(sh["look"]), Vector3.UP)
		cam.fov = float(sh["fov_deg"])
	shot_frames += 1
	if shot_frames > 10:
		frame_ms.append(delta * 1000.0)
	if shot_frames == SETTLE:
		var path := ProjectSettings.globalize_path("res://../shots/%s%s.png" % [prefix, sh["name"]])
		get_viewport().get_texture().get_image().save_png(path)
		print("GODOT shot ", path)
		shot_i += 1
		shot_frames = 0
