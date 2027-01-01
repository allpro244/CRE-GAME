# THE SAME VIEWS OF A CITY, AS THE PLAYER HAS THEM: pictures from the release's renderer with every effect on, for before and
# after. The town is built once and each view is given --settle frames, so the bounced light and the temporal picture are in.
#   xvfb-run -a -s '-screen 0 1920x1080x24' godot --fixed-fps 10 --path <dev project> --resolution 1600x900 --script <this file> -- \
#       --city=PAYLOAD.json --out=DIR --views='NAME:x,y,dist,yaw_deg,tilt[,hour[,month[,weather[,lens_deg]]]];...' [--graphics=max] [--settle=40]
#       [--only=roofs.gdshader,mason.gdshader]   only what these shaders draw as it is, all else in a plain tone of its own: a tenth
#                      of the shaders to compile, so a picture of one part comes in a minute and 3 GB, not five minutes and 12 GB
#       [--live=DIR]   stay open: look for DIR/go (a list of views on its first line), read the changed shaders and atmosphere.gd again, shoot, take it away
#                      in front of the views, in this order: hold=0.95,0.35,1.9 (the shade), at=low (a setting), bare, raw, old (the look
#                      before), 8| (so many frames)
# Payload metres: x east, y north. Traffic and people are laid by the clock; they are left standing where they are.
extends SceneTree

var s
var arg := {}

func _initialize() -> void: run.call_deferred()

func wait(n: int) -> void:
	for i in n: await process_frame

# what is not asked for, in one plain shader (so that all of it is a handful of pipelines)
const TONES := {"walls.gdshader": Vector3(0.36, 0.33, 0.28), "trim.gdshader": Vector3(0.4, 0.37, 0.32), "roofs.gdshader": Vector3(0.28, 0.27, 0.25),
	"ground.gdshader": Vector3(0.14, 0.135, 0.125), "street.gdshader": Vector3(0.12, 0.118, 0.112), "paving.gdshader": Vector3(0.22, 0.215, 0.2), "open_lot.gdshader": Vector3(0.13, 0.124, 0.112),
	"foliage.gdshader": Vector3(0.05, 0.075, 0.025), "distant_tree.gdshader": Vector3(0.05, 0.075, 0.025),
	"shrub.gdshader": Vector3(0.05, 0.08, 0.03), "water.gdshader": Vector3(0.03, 0.04, 0.045), "sea.gdshader": Vector3(0.042, 0.0435, 0.033),
	"boat.gdshader": Vector3(0.4, 0.38, 0.35), "life_car.gdshader": Vector3(0.3, 0.3, 0.3)}
const GONE := ["wear.gdshader", "spill.gdshader", "litter.gdshader", "rust.gdshader", "chainlink.gdshader", "chainlink_shadow.gdshader",
	"steam.gdshader", "life_under.gdshader", "sel_line.gdshader", "lot_line.gdshader", "owned_mark.gdshader", "glow.gdshader", "fountain_water.gdshader", "life_flow.gdshader",
	"weeds.gdshader", "snowbank.gdshader"]
var _plain := {}
var _added := []
func _stand_in(m: Material) -> Material:
	if m == null: return null
	var keep: PackedStringArray = arg.only.split(",")
	var file: String = m.shader.resource_path.get_file() if m is ShaderMaterial and m.shader else "standard"
	if file == "" and m.shader.code.contains("#define PLAIN"): file = "kit.gdshader"      # (two that are another's, with a word set in front)
	if file == "" and m.shader.code.contains("#define LAND"): file = "far_shore.gdshader"
	if file in keep or m in _plain.values(): return m
	if not _plain.has("solid"):
		var solid := Shader.new()
		solid.code = """shader_type spatial;
#include "res://city_light.gdshaderinc"
uniform vec3 tone = vec3(0.3);
uniform float painted = 0.0;
void fragment() { ALBEDO = mix(tone, pow(COLOR.rgb, vec3(2.2)), painted); ROUGHNESS = 0.9; IRRADIANCE = city_shade(VERTEX, NORMAL, INV_VIEW_MATRIX); }"""
		var gone := Shader.new()
		gone.code = "shader_type spatial;\nvoid vertex() { POSITION = vec4(0.0, 0.0, -2.0, 1.0); }\n"
		_plain.solid = ShaderMaterial.new()
		_plain.solid.shader = solid
		_plain.gone = ShaderMaterial.new()
		_plain.gone.shader = gone
	if file in GONE or (m is BaseMaterial3D and m.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED): return _plain.gone
	var tone: Vector3 = TONES.get(file, Vector3(0.3, 0.29, 0.27))
	if m is BaseMaterial3D:
		var c: Color = m.albedo_color.srgb_to_linear()
		tone = Vector3(c.r, c.g, c.b) * (_mean(m.albedo_texture) if m.albedo_texture else Vector3.ONE)      # (white under a picture is no color)
	if file == "kit.gdshader":      # (its tint is made for its picture: without that the tint alone is white)
		var c: Color = m.get_shader_parameter("tint").srgb_to_linear()
		tone = Vector3(c.r, c.g, c.b) * (_mean(m.get_shader_parameter("diff")) if m.get_shader_parameter("textured") else Vector3.ONE)
	var key := file + str(tone)
	if not _plain.has(key):
		var p: ShaderMaterial = _plain.solid.duplicate()
		p.set_shader_parameter("tone", tone)
		p.set_shader_parameter("painted", float(file == "mason.gdshader"))
		_plain[key] = p
	return _plain[key]

# what a picture gives back on average
var _means := {}
func _mean(t: Texture2D) -> Vector3:
	if not _means.has(t):
		var im := t.get_image()
		if im.is_compressed(): im.decompress()
		im.resize(1, 1, Image.INTERPOLATE_TRILINEAR)
		var c := im.get_pixel(0, 0).srgb_to_linear()
		_means[t] = Vector3(c.r, c.g, c.b)
	return _means[t]


func only(nodes: Array) -> void:
	for nd in nodes:
		if not is_instance_valid(nd) or not (nd is GeometryInstance3D): continue
		if nd is GPUParticles3D or nd is CPUParticles3D or nd is Label3D or nd is Sprite3D:
			nd.visible = false
			nd.process_mode = Node.PROCESS_MODE_DISABLED
			nd.get_parent().remove_child.call_deferred(nd)
			continue
		if nd.material_override: nd.material_override = _stand_in(nd.material_override)
		if nd.material_overlay: nd.material_overlay = null
		var mesh: Mesh = nd.mesh if nd is MeshInstance3D else (nd.multimesh.mesh if nd is MultiMeshInstance3D and nd.multimesh else null)
		if mesh == null: continue
		for i in mesh.get_surface_count():
			if nd is MeshInstance3D and nd.get_surface_override_material(i): nd.set_surface_override_material(i, _stand_in(nd.get_surface_override_material(i)))
			var was := mesh.surface_get_material(i)
			var now := _stand_in(was)
			if now != was: mesh.surface_set_material(i, now)


var after := ""      # what a picture's name ends in
func shoot(views: String) -> void:
	for v in views.split(";", false):
		var name := v.get_slice(":", 0) + after
		var n := v.get_slice(":", 1).split(",")
		s.fly_t = 1.0      # (the flight a town opens with is over, and so is the flatter look it ends with)
		s.tilt = 0.0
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
		s.cam.fov = float(n[8]) if n.size() > 8 else 72.0      # (how wide the lens sees, as a photo's own; the player's is 72)
		await wait(1)
		s.world.rebuild_due_cells(false)
		s.world.mason.settle(s.cam)
		s.world.streets.settle()
		await wait(40)
		if "street_light" in s.atmo: s.atmo.settle_light()
		if arg.has("only"): only(root.find_children("*", "GeometryInstance3D", true, false))
		RenderingServer.render_loop_enabled = true
		var t := Time.get_ticks_msec()
		for i in int(arg.get("settle", 40)):
			# The eye's step is its speed times the frame's own seconds. At the game's speed a frame of 4 s here overshoots, and the
			# exposure jumps from one of its limits to the other each frame. Half the way a frame settles it, where frames are alike:
			# start with --fixed-fps 10, or one slow frame on a busy machine throws it off again.
			if s.cam.attributes: s.cam.attributes.auto_exposure_speed = 0.5 / maxf(root.get_process_delta_time(), 0.001)
			await process_frame
			# (the traffic's and the people's own work is stopped: without this the nearest cars stay those of the view before, in the
			# mesh meant for far ones, and nobody walks here)
			s.life.flow._follow_camera()
			if s.life.people.active and s.life.people.n > 0: s.life.people._step(0.1)
		if arg.get("bare", "") == "1": await bare(true)
		if arg.get("raw", "") == "1": await raw(name)
		await RenderingServer.frame_post_draw
		s.get_viewport().get_texture().get_image().save_png("%s/%s.png" % [arg.out, name])
		var cast := func(what: int) -> int: return RenderingServer.viewport_get_render_info(s.get_viewport().get_viewport_rid(), RenderingServer.VIEWPORT_RENDER_INFO_TYPE_SHADOW, what)
		print("VIEW %s: %d calls, %.2fM triangles (shadows %d, %.2fM), video %d MB (textures %d); eye %s; %d s" % [name,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME),
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME) / 1e6,
			cast.call(RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME), cast.call(RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME) / 1e6,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED) >> 20,
			RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TEXTURE_MEM_USED) >> 20, s.cam.global_position, (Time.get_ticks_msec() - t) / 1000])
		if arg.get("bare", "") == "1": await bare(false)


# The light itself, before the camera's exposure and curve, and how far off each pixel is: NAME.raw is width and height (32-bit),
# then four half floats a pixel, red, green, blue and the distance in metres. A curve can be tried on that in a second.
func raw(name: String) -> void:
	var env: Environment = s.atmo.env
	s.process_mode = Node.PROCESS_MODE_DISABLED      # (or the game sets its own exposure again each frame)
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
	s.process_mode = Node.PROCESS_MODE_INHERIT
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
	if arg.has("only"):      # (nothing may be drawn before its stand-in is in place)
		RenderingServer.render_loop_enabled = false
		node_added.connect(func(nd: Node) -> void: if nd is GeometryInstance3D: _added.append(nd))
		RenderingServer.frame_pre_draw.connect(func() -> void:
			only(_added)
			_added.clear())
	s = load("res://shell.tscn").instantiate()
	root.add_child(s)
	await wait(2)
	RenderingServer.render_loop_enabled = false
	# (the setting first, as the game's page does: a town is laid out for the one it will have, its empty lots and rows of parked cars too)
	s.graphics = arg.get("graphics", "max")
	s.tier = int(s.GRAPHICS[s.graphics][0])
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
	s.atmo.PhotoLook.told = true      # (from here on the look is this tool's word, whatever the setting says)
	if arg.has("both"):      # (--both: the same views again in the city's look before, as NAME-before.png)
		s.atmo.set_photo(false)
		s.apply_graphics(arg.get("graphics", "max"))
		after = "-before"
		await shoot(arg.views)
		after = ""
	reread()
	while arg.has("live"):
		OS.delay_msec(200)
		await process_frame
		var go: String = arg.live + "/go"
		if not FileAccess.file_exists(go): continue
		var line := FileAccess.get_file_as_string(go).get_slice("\n", 0)
		DirAccess.remove_absolute(go)
		if line == "quit": break
		if line.begins_with("hold="):      # (hold=0.95,0.35,1.9 8|views: how the shade is held from here on, photo_look.gd HOLD and HOLD_NEAR)
			var h := line.get_slice(" ", 0).trim_prefix("hold=").split(",")
			var look = load("res://photo_look.gd")
			look.HOLD = Vector2(float(h[0]), float(h[1]))
			look.HOLD_NEAR = float(h[2])
			line = line.substr(line.find(" ") + 1)
		if line.begins_with("at="):      # (at=low 8|views: that setting from here on)
			arg.graphics = line.get_slice(" ", 0).trim_prefix("at=")
			line = line.substr(line.find(" ") + 1)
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
