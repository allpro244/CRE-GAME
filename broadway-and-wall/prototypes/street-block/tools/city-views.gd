# THE SAME VIEWS OF A CITY, AS THE PLAYER HAS THEM: pictures from the release's renderer with every effect on, for before and
# after. The town is built once and each view is given --settle frames, so the bounced light and the temporal picture are in.
#   xvfb-run -a -s '-screen 0 1920x1080x24' godot --path <dev project> --resolution 1600x900 --script <this file> -- \
#       --city=PAYLOAD.json --out=DIR --views='NAME:x,y,dist,yaw_deg,tilt[,hour[,month[,weather]]];...' [--graphics=max] [--settle=40]
#       [--live=DIR]   stay open: look for DIR/go (a list of views on its first line), read the changed shaders and atmosphere.gd again, shoot, take it away
# Payload metres: x east, y north. Traffic and people are laid by the clock; they are left standing where they are.
extends SceneTree

var s
var arg := {}

func _initialize() -> void: run.call_deferred()

func wait(n: int) -> void:
	for i in n: await process_frame

func shoot(views: String) -> void:
	for v in views.split(";", false):
		var name := v.get_slice(":", 0)
		var n := v.get_slice(":", 1).split(",")
		s.fly_t = 1.0      # (the flight a town opens with is over)
		s.focus = Vector3(float(n[0]), 0, -float(n[1]))
		s.dist = float(n[2])
		s.yaw = deg_to_rad(float(n[3]))
		s.pitch_off = float(n[4])
		# (as the page sends a month's weather: most are "clear")
		var sky: String = n[7] if n.size() > 7 else "clear"
		var month := int(n[6]) if n.size() > 6 else 6
		var falls := 0.5 if sky in ["rain", "snow"] else 0.0
		s.atmo.set_sky({"month": month, "weather": sky, "precipitation": falls, "overcast": 0.53 if falls > 0.0 else (0.16 if sky == "overcast" else 0.0), "snow": 0.6 if sky == "snow" else 0.0})
		s.atmo.set_time_of_day(float(n[5]) if n.size() > 5 else 16.5)
		RenderingServer.render_loop_enabled = false
		await wait(6)
		s.world.rebuild_due_cells(false)
		s.world.mason.settle(s.cam)
		s.world.streets.settle()
		await wait(40)
		if "street_light" in s.atmo: s.atmo.settle_light()
		RenderingServer.render_loop_enabled = true
		var t := Time.get_ticks_msec()
		for i in int(arg.get("settle", 40)):
			# The eye's step is its speed times the frame's own seconds. At the game's speed a frame of 4 s here overshoots, and the
			# exposure jumps from one of its limits to the other each frame. Half the way a frame settles it.
			if s.cam.attributes: s.cam.attributes.auto_exposure_speed = 0.5 / maxf(root.get_process_delta_time(), 0.001)
			await process_frame
		if arg.get("bare", "") == "1": await bare(true)
		if arg.get("raw", "") == "1": await raw(name)
		await RenderingServer.frame_post_draw
		s.get_viewport().get_texture().get_image().save_png("%s/%s.png" % [arg.out, name])
		print("VIEW %s: %d calls, %.2fM triangles, video %d MB (textures %d); eye %s; %d s" % [name,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) / 1e6,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) >> 20,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TEXTURE_MEM_USED) >> 20, s.cam.global_position, (Time.get_ticks_msec() - t) / 1000])
		if arg.get("bare", "") == "1": await bare(false)


# The light itself, before the camera's exposure and curve, and how far off each pixel is: NAME.raw is width and height (32-bit),
# then four half floats a pixel, red, green, blue and the distance in metres. A curve can be tried on that in a second.
func raw(name: String) -> void:
	var env: Environment = s.atmo.env
	var look := {"tonemap_mode": Environment.TONE_MAPPER_LINEAR, "tonemap_exposure": 1.0, "glow_enabled": false, "adjustment_enabled": false}
	var was := {}
	for k in look:
		was[k] = env.get(k)
		env.set(k, look[k])
	var finish = s.atmo.photo_pass
	var shown: bool = finish != null and finish.visible
	if shown: finish.visible = false
	var meter: CameraAttributes = s.cam.attributes
	s.cam.attributes = null
	root.use_hdr_2d = true
	await wait(2)
	await RenderingServer.frame_post_draw
	var light := root.get_texture().get_image()
	var fog := env.fog_enabled
	env.fog_enabled = false
	var air: Array = s.atmo.compositor.compositor_effects if "compositor" in s.atmo else []
	if air: s.atmo.compositor.compositor_effects = []
	var quad := MeshInstance3D.new()
	quad.mesh = QuadMesh.new()
	quad.mesh.size = Vector2(2, 2)
	quad.extra_cull_margin = 16384.0
	var m := ShaderMaterial.new()
	m.shader = Shader.new()
	m.shader.code = """shader_type spatial;
render_mode unshaded, depth_test_disabled, cull_disabled, fog_disabled, shadows_disabled;
uniform sampler2D d : hint_depth_texture, filter_nearest;
void vertex() { POSITION = vec4(VERTEX.xy, 1.0, 1.0); }
void fragment() {
	vec4 v = INV_PROJECTION_MATRIX * vec4(SCREEN_UV * 2.0 - 1.0, textureLod(d, SCREEN_UV, 0.0).r, 1.0);
	ALBEDO = vec3(length(v.xyz / v.w));
}"""
	quad.material_override = m
	s.cam.add_child(quad)
	await wait(2)
	await RenderingServer.frame_post_draw
	var far := root.get_texture().get_image()
	quad.queue_free()
	env.fog_enabled = fog
	if air: s.atmo.compositor.compositor_effects = air
	s.cam.attributes = meter
	root.use_hdr_2d = false
	if shown: finish.visible = true
	for k in was: env.set(k, was[k])
	light.convert(Image.FORMAT_RGBAH)
	far.convert(Image.FORMAT_RGBAH)
	var a := light.get_data()
	var b := far.get_data()
	for i in range(0, a.size(), 8):
		a[i + 6] = b[i]
		a[i + 7] = b[i + 1]
	var f := FileAccess.open("%s/%s.raw" % [arg.out, name], FileAccess.WRITE)
	f.store_32(light.get_width())
	f.store_32(light.get_height())
	f.store_buffer(a)
	await wait(2)


# the share of the light each surface gives back, as a picture: no sun, no air, no curve (a pixel's sRGB is the reflectance)
var _was := {}
func bare(on: bool) -> void:
	var env: Environment = s.atmo.env
	var look := {"tonemap_mode": Environment.TONE_MAPPER_LINEAR, "tonemap_exposure": 1.0, "fog_enabled": false, "glow_enabled": false,
		"adjustment_enabled": false, "ssao_enabled": false, "ssil_enabled": false, "ssr_enabled": false, "volumetric_fog_enabled": false}
	for k in look:
		if on: _was[k] = env.get(k)
		env.set(k, look[k] if on else _was[k])
	if "compositor" in s.atmo:
		if on: _was.air = s.atmo.compositor.compositor_effects
		s.atmo.compositor.compositor_effects = [] if on else _was.air
	if s.cam.attributes:
		if on: _was.auto = s.cam.attributes.auto_exposure_enabled
		s.cam.attributes.auto_exposure_enabled = false if on else _was.auto
	root.debug_draw = Viewport.DEBUG_DRAW_UNSHADED if on else Viewport.DEBUG_DRAW_DISABLED
	if on: await wait(3)

# what was changed since the last look: shaders (also those whose included part changed) and the scripts of the light
var _read := {}
func reread() -> void:
	var first := _read.is_empty()
	var fresh := []
	for f in DirAccess.get_files_at("res://"):
		if not (f.ends_with(".gdshaderinc") or f.ends_with(".gdshader") or f in ["atmosphere.gd", "city_light.gd", "city_air.gd", "photo_look.gd"]): continue
		var text := FileAccess.get_file_as_string("res://" + f)
		if _read.get(f, "") != text: fresh.append(f)
		_read[f] = text
	if first: return
	for f in fresh:
		var r = load("res://" + f)
		if r is ShaderInclude: r.code = _read[f]
		elif r is GDScript:
			r.source_code = _read[f]
			r.reload(true)
			if f == "photo_look.gd": r.from_args()      # (a script read again starts with its own settings)
	for f in _read:
		if f.ends_with(".gdshader") and (f in fresh or fresh.any(func(i): return i.ends_with("inc") and _read[f].contains(i))):
			(load("res://" + f) as Shader).code = _read[f] + "\n// %d" % Time.get_ticks_msec()


func run() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		arg[kv[0].trim_prefix("--")] = kv[1] if kv.size() > 1 else "1"
	s = load("res://shell.tscn").instantiate()
	root.add_child(s)
	await wait(2)
	RenderingServer.render_loop_enabled = false
	await s._apply_city(JSON.parse_string(FileAccess.get_file_as_string(arg.city)))
	s.apply_graphics(arg.get("graphics", "max"))
	s.status.visible = false
	s.names_on = false
	while not s.world.streets._vac_queue.is_empty(): s.world.streets._dress_vacant_some()
	s.world.streets.settle()
	s.life.signs.work(0)
	await wait(3)
	s.life.flow.process_mode = Node.PROCESS_MODE_DISABLED
	s.life.people.process_mode = Node.PROCESS_MODE_DISABLED
	if arg.has("views"): await shoot(arg.views)
	reread()
	while arg.has("live"):
		OS.delay_msec(200)
		await process_frame
		var go: String = arg.live + "/go"
		if not FileAccess.file_exists(go): continue
		var line := FileAccess.get_file_as_string(go).get_slice("\n", 0)
		DirAccess.remove_absolute(go)
		if line == "quit": break
		arg.bare = "1" if line.begins_with("bare ") else ""      # (bare 2|views: the surfaces' own colours)
		arg.raw = "1" if line.begins_with("raw ") else ""        # (raw 8|views: the light before the camera, too)
		line = line.trim_prefix("bare ").trim_prefix("raw ")
		var old := line.begins_with("old ")                       # (old 8|views: with the photographic look off)
		line = line.trim_prefix("old ")
		if line.contains("|"):      # (30|views: with that many frames)
			arg.settle = line.get_slice("|", 0)
			line = line.get_slice("|", 1)
		reread()
		if s.atmo.has_method("set_photo"): s.atmo.set_photo(not old and OS.get_cmdline_user_args().has("--photo"))
		s.atmo._grade_key = Vector3(-1, -1, -1)
		s.apply_graphics(arg.get("graphics", "max"))
		await shoot(line)
		FileAccess.open(arg.live + "/done", FileAccess.WRITE).store_string("ok")
	quit()
