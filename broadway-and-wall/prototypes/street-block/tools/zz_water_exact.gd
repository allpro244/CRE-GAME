# The water alone: the game's own sky, sun, haze and water (atmosphere.gd), the small town as plain boxes on a plain island.
#   godot --path /tmp/godot-water --resolution 960x540 --script lab.gd -- --photo --lab=DIR --views="name:x,y,dist,yaw,tilt[,hour[,month[,weather]]];..."
# It stays open: write DIR/go (first line views, further lines settings k=v), and it reads the changed shaders again and draws.
extends SceneTree

var arg := {}
var holder: Node3D
var atmo
var cam: Camera3D
var env: Environment
var world: Node3D
var sea: MeshInstance3D
var plain: ShaderMaterial
var near_share := 0.5
var _read := {}

const WORLD := """extends Node3D
var water_mats: Array = []
var finish_quality := "max"
var wall_mats := {}
var chunks := {}
var cells_due := {}
var reflection_revision := 0
var prop_meshes = null
var reflection_field = null
var wall_mat = null
var sea
func water_materials() -> Array: return water_mats
func set_finish_quality(a, b = false) -> void: pass
func all_stand() -> bool: return true
func step_field(a = null, b = null) -> void: pass
"""
const HOLDER := """extends Node3D
var C
var world
"""

func _initialize() -> void:
	Engine.time_scale = 0.0
	run.call_deferred()

func wait(n: int) -> void:
	for i in n: await process_frame

func script_of(code: String) -> GDScript:
	var g := GDScript.new()
	g.source_code = code
	g.reload()
	return g

func prism(st: SurfaceTool, ring: PackedVector2Array, z0: float, z1: float) -> void:
	if ring.size() > 1 and ring[0].distance_to(ring[-1]) < 0.01: ring.remove_at(ring.size() - 1)
	if ring.size() < 3: return
	if Geometry2D.is_polygon_clockwise(ring): ring.reverse()
	var tris := Geometry2D.triangulate_polygon(ring)
	st.set_normal(Vector3.UP)
	for i in range(0, tris.size(), 3):
		var a := ring[tris[i]]; var b := ring[tris[i + 1]]; var c := ring[tris[i + 2]]
		if (b - a).cross(c - a) > 0.0:
			var t := b; b = c; c = t
		for q in [a, b, c]: st.add_vertex(Vector3(q.x, z1, -q.y))
	for i in ring.size():
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var d := (q - p).normalized()
		st.set_normal(Vector3(d.y, 0, d.x))
		for v in [Vector3(p.x, z0, -p.y), Vector3(q.x, z1, -q.y), Vector3(q.x, z0, -q.y), Vector3(p.x, z0, -p.y), Vector3(p.x, z1, -p.y), Vector3(q.x, z1, -q.y)]: st.add_vertex(v)

func ring_of(flat: Array) -> PackedVector2Array:
	var r := PackedVector2Array()
	for i in range(0, flat.size() - 1, 2): r.append(Vector2(flat[i], flat[i + 1]))
	return r

func mesh_node(st: SurfaceTool, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = st.commit()
	mi.material_override = mat
	holder.add_child(mi)
	return mi

func run() -> void:
	for a in OS.get_cmdline_user_args():
		var kv := a.split("=", true, 1)
		arg[kv[0].trim_prefix("--")] = kv[1] if kv.size() > 1 else "1"
	var P = JSON.parse_string(FileAccess.get_file_as_string(arg.get("city", "/home/user/CRE-GAME/broadway-and-wall/prototypes/street-block/assets/payload-natural.json")))
	holder = script_of(HOLDER).new()
	holder.C = P
	root.add_child(holder)
	var sun := DirectionalLight3D.new()
	holder.add_child(sun)
	env = Environment.new()
	var we := WorldEnvironment.new()
	we.environment = env
	holder.add_child(we)
	atmo = load("res://atmosphere.gd").new()
	holder.add_child(atmo)
	atmo.setup(sun, env)
	cam = Camera3D.new()
	cam.keep_aspect = Camera3D.KEEP_WIDTH
	cam.fov = 72.0
	cam.near = 0.3
	cam.far = 9000.0
	cam.cull_mask = preload("res://layers.gd").CAMERA
	cam.compositor = atmo.compositor
	var meter := CameraAttributesPractical.new()
	if arg.get("graphics", "max") in ["max", "extreme", "ultra"]:
		atmo.meter = meter
		meter.auto_exposure_enabled = true
		cam.attributes = meter
	holder.add_child(cam)
	world = script_of(WORLD).new()
	holder.world = world
	holder.add_child(world)
	# the town as plain boxes
	plain = ShaderMaterial.new()
	plain.shader = Shader.new()
	plain.shader.code = "shader_type spatial;\nuniform vec3 tone = vec3(0.24, 0.225, 0.20);\nvarying vec3 w;\nvarying vec3 nn;\nvoid vertex() { w = VERTEX; nn = NORMAL; }\nvoid fragment() { float band = step(0.45, fract(w.y / 3.6)) * step(0.35, fract((w.x * abs(nn.z) + w.z * abs(nn.x)) / 2.7)) * (1.0 - step(0.5, nn.y)); ALBEDO = mix(tone * (0.7 + 0.6 * COLOR.r), vec3(0.05, 0.06, 0.07), band * COLOR.g); ROUGHNESS = 0.9; }"
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for poly in P.ground.land:
		st.set_color(Color(0.3, 0, 0))
		prism(st, ring_of(poly.r[0]), -4.0, 0.0)
	for b in P.buildings:
		var ring := PackedVector2Array()
		for q in b.ring: ring.append(Vector2(q[0], q[1]))
		st.set_color(Color(fposmod(ring[0].x * 0.137 + ring[0].y * 0.071, 1.0), 1, 0))
		if arg.has("towers") and P.buildings.find(b) % 23 == 0: b.height = 60.0 + fposmod(ring[0].x * 3.7, 140.0)
		prism(st, ring, float(b.get("base", 0)), float(b.height))
	mesh_node(st, plain)
	# and its roofs' heights, as the game keeps them (world.gd _start_field)
	var ex: Array = P.source.extent
	var field = load("res://world.gd").ReflectionField.new(Rect2(ex[0], ex[1], ex[2] - ex[0], ex[3] - ex[1]))
	var nth := 0
	for b in P.buildings:
		var ring := PackedVector2Array()
		for q in b.ring: ring.append(Vector2(q[0], q[1]))
		nth += 1
		field.replace("b%d" % nth, [[ring, float(b.height)]])
	field.flush()
	world.reflection_field = field
	# a white pier, a dark hull and a white hull by the east quay: what water mirrors at its edge
	st = SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_color(Color(1, 0, 0))
	prism(st, PackedVector2Array([Vector2(690, -120), Vector2(740, -128), Vector2(741, -121), Vector2(691, -113)]), -2.0, 0.8)
	prism(st, PackedVector2Array([Vector2(712, -106), Vector2(735, -110), Vector2(738, -106.5), Vector2(735, -103.5), Vector2(712, -100)]), -2.0, 4.0)
	mesh_node(st, plain)
	# the water (world.gd _water_mat, streets.gd)
	var m := ShaderMaterial.new()
	m.shader = load("res://water.gdshader")
	m.set_shader_parameter("shallow", 0.0)
	world.water_mats.append(m)
	sea = MeshInstance3D.new()
	var R := 20000.0
	st = SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_normal(Vector3.UP)
	var cuts := [-R, -14000.0, -9000.0, -4000.0, -1500.0, 1500.0, 4000.0, 9000.0, 14000.0, R]      # (as streets.gd)
	for i in cuts.size() - 1:
		for j in cuts.size() - 1:
			var x0: float = cuts[i]; var x1: float = cuts[i + 1]; var z0: float = cuts[j]; var z1: float = cuts[j + 1]
			for v in [Vector3(x0, -0.7, z0), Vector3(x1, -0.7, z0), Vector3(x1, -0.7, z1), Vector3(x0, -0.7, z0), Vector3(x1, -0.7, z1), Vector3(x0, -0.7, z1)]: st.add_vertex(v)
	sea.mesh = st.commit()
	sea.material_override = m
	var alone := FileAccess.get_file_as_string("res://streets.gd").contains("mi.layers = Layers.WATER")      # (as streets.gd has it)
	sea.layers = (1 << 11) | (0 if alone else 1)
	print("LAB water on layers %x" % sea.layers)
	holder.add_child(sea)
	# a pond with a few trees as plain balls, by itself on the town's north field
	var pond := MeshInstance3D.new()
	var pm := ShaderMaterial.new()
	pm.shader = m.shader
	pm.set_shader_parameter("shallow", 1.0)
	pm.set_shader_parameter("park_pond", true)
	world.water_mats.append(pm)
	st = SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_normal(Vector3.UP)
	var basin := MeshInstance3D.new()
	var disc := SurfaceTool.new()
	disc.begin(Mesh.PRIMITIVE_TRIANGLES)
	disc.set_normal(Vector3.UP)
	for i in 32:
		for v in [Vector3.ZERO, Vector3(8 * cos(i * TAU / 32.0), 0, 8 * sin(i * TAU / 32.0)), Vector3(8 * cos((i + 1) * TAU / 32.0), 0, 8 * sin((i + 1) * TAU / 32.0))]: disc.add_vertex(v)
	basin.mesh = disc.commit()
	var fw := ShaderMaterial.new()
	fw.shader = load("res://fountain_water.gdshader")
	basin.material_override = fw
	basin.position = Vector3(-240, 0.55, -640)
	holder.add_child(basin)
	var around := PackedVector2Array()
	for i in 28:
		var t := i * TAU / 28.0
		around.append(Vector2(-300, 660) + Vector2(cos(t) * (34 + 9 * sin(t * 2.0 + 0.6)), sin(t) * (22 + 5 * cos(t * 3.0))))
	for i in 28:
		for q in [Vector2(-300, 660), around[(i + 1) % 28], around[i]]: st.add_vertex(Vector3(q.x, 0.2, -q.y))
	pond.mesh = st.commit()
	pond.material_override = pm
	pond.layers = sea.layers
	holder.add_child(pond)
	world.set("sea", [sea, pond])
	var green: ShaderMaterial = plain.duplicate()
	green.set_shader_parameter("tone", Vector3(0.05, 0.075, 0.025))
	var ball := SphereMesh.new()
	ball.radius = 4.0
	ball.height = 9.0
	for i in 26:
		var t := i * TAU / 26.0 + 0.07 * (i % 3)
		var at := Vector2(-300, 660) + Vector2(cos(t) * (47 + (i % 4) * 5), sin(t) * (33 + (i % 5) * 4))
		if i % 7 == 3: continue
		var tree := MeshInstance3D.new()
		tree.mesh = ball
		tree.material_override = green
		tree.position = Vector3(at.x, 6.5 + (i % 3), -at.y)
		holder.add_child(tree)
	_trees(P, ex, green, ball)
	atmo.attach_world(world)
	tier(arg.get("graphics", "max"))
	get_root().use_taa = false
	atmo.set_photo(false)
	if FileAccess.file_exists(arg.lab + "/hook.gd"): _hook()
	reread()
	await shoot(arg.get("views", ""))
	tier("low")
	get_root().use_taa = false
	await shoot(arg.get("views2", ""))
	# and the new look, two frames a 60th of a second apart: how much the water changes from one to the next
	atmo.set_photo(true)
	tier("max")
	Engine.time_scale = 1.0 / 6.0
	for v in arg.get("views3", "sd:65,-624,915,141,-0.829,10.1,11,clear,40;sh:-235,-524,580,281,-0.555,10.2,11,clear,40;sf:0,-900,300,180,-0.75,9,9,clear,55;sg:-500,-300,500,60,-0.5,16.5,6").split(";", false):
		await shoot(v)
		for i in 2:
			await process_frame
			await RenderingServer.frame_post_draw
			get_root().get_texture().get_image().save_png("%s/%s_%d.png" % [arg.lab, v.get_slice(":", 0), i])
	# and the new look on Low
	tier("low")
	await shoot("nd:65,-624,915,141,-0.829,10.1,11,clear,40;nh:-235,-524,580,281,-0.555,10.2,11,clear,40;nf:0,-900,300,180,-0.75,9,9,clear,55;nw:330,-500,190,150,-0.22,15.5,6")
	if not arg.has("stay"):
		quit()
		return
	print("LAB ready")
	var last := Time.get_ticks_msec()
	while true:
		RenderingServer.render_loop_enabled = false
		OS.delay_msec(150)
		if Time.get_ticks_msec() - last > 420000: break      # (nobody asked for seven minutes)
		await process_frame
		var go: String = arg.lab + "/go"
		if FileAccess.file_exists(go):
			var lines := FileAccess.get_file_as_string(go).split("\n", false)
			DirAccess.remove_absolute(go)
			if lines.is_empty() or lines[0] == "quit": break
			for i in range(1, lines.size()):
				var kv := lines[i].split("=", true, 1)
				arg[kv[0]] = kv[1] if kv.size() > 1 else "1"
				if kv[0] == "graphics": tier(kv[1])
				if kv[0] == "off":
					for p in load("res://photo_look.gd").PARTS + ["tones", "sun"]: load("res://photo_look.gd").without.erase(p)
					for p in kv[1].split(",", false): load("res://photo_look.gd").without[p] = true
					load("res://photo_look.gd").apply()
				if kv[0] == "probe" and atmo.probe: atmo.probe.visible = kv[1] == "1"
				if kv[0] == "town":
					for w in world.water_mats: w.set_shader_parameter("town", Vector3.ZERO)
					if kv[1] == "1": atmo.harbour._uploads = -1
				if kv[0] == "taa": get_root().use_taa = kv[1] == "1"
				if kv[0] == "photo": atmo.set_photo(kv[1] == "1")
				if kv[0] == "aniso": get_root().anisotropic_filtering_level = int(kv[1])
				if kv[0] == "sun": sun.shadow_enabled = kv[1] != "flat"
			reread()
			if arg.has("again"):      # the scripts of waves and boats as they are now
				arg.erase("again")
				atmo.harbour.wear(world.water_mats, false, 0.0, atmo)
				atmo.harbour.end()
				for i in 3: await process_frame
				atmo.harbour = null
				for f in ["boats.gd", "sea_waves.gd"]:
					var g: GDScript = load("res://" + f)
					g.source_code = FileAccess.get_file_as_string("res://" + f)
					print("AGAIN ", f, " ", g.reload())
				atmo.harbour = load("res://sea_waves.gd").new()
				atmo._update()
			await shoot(lines[0])
			print("LAB done")
			last = Time.get_ticks_msec()
	quit()

func _hook() -> void: pass

# trees along the shore, as plain balls and in the map of crowns that the water reads
func _trees(P: Dictionary, ex: Array, green: ShaderMaterial, ball: Mesh) -> void:
	var ring := ring_of(P.ground.land[0].r[0])
	var n := 1024
	var img := Image.create(n, n, false, Image.FORMAT_RGBA8)
	img.fill(Color(0, 0, 0, 0))
	var size := Vector2(ex[2] - ex[0], ex[3] - ex[1])
	var at: Array[Transform3D] = []
	var r := RandomNumberGenerator.new()
	r.seed = 5
	var left := 0.0
	for i in ring.size():
		var a := ring[i]; var b := ring[(i + 1) % ring.size()]
		var d := (b - a).normalized()
		var along := left
		while along < a.distance_to(b):
			var q := a + d * along
			along += r.randf_range(6.0, 13.0)
			if sin(q.x * 0.011 + q.y * 0.017) < -0.35: continue
			for side in [1.0, -1.0]:
				var c: Vector2 = q + Vector2(-d.y, d.x) * side * r.randf_range(5.0, 11.0)
				if not Geometry2D.is_point_in_polygon(c, ring): continue
				var tall := r.randf() < 0.4
				var wide := r.randf_range(3.0, 4.6)
				at.append(Transform3D(Basis.from_scale(Vector3(wide / 4.0, (1.35 if tall else 0.9), wide / 4.0)), Vector3(c.x, 8.0 if tall else 5.6, -c.y)))
				var px := (c - Vector2(ex[0], ex[1])) / size * n
				var k := wide / size.x * n
				for y in range(int(px.y - k), int(px.y + k) + 1):
					for x in range(int(px.x - k), int(px.x + k) + 1):
						if x >= 0 and y >= 0 and x < n and y < n and Vector2(x + 0.5, y + 0.5).distance_to(px) < k: img.set_pixel(x, y, Color(0, 0, 1, 0) if tall else Color(1, 0, 0, 0))
		left = along - a.distance_to(b)
	img.generate_mipmaps()
	var wm := ShaderMaterial.new()
	wm.shader = Shader.new()
	wm.shader.code = "shader_type spatial;\nuniform sampler2D city_canopy;\nvoid fragment() { ALBEDO = texture(city_canopy, UV).rgb; }"
	wm.set_shader_parameter("city_canopy", ImageTexture.create_from_image(img))
	world.wall_mat = wm
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.mesh = ball
	mm.instance_count = at.size()
	for i in at.size(): mm.set_instance_transform(i, at[i])
	var node := MultiMeshInstance3D.new()
	node.multimesh = mm
	node.material_override = green
	holder.add_child(node)
	print("LAB trees ", at.size())

func tier(q: String) -> void:
	var t: int = {"low": 0, "medium": 1, "high": 1}.get(q, 2)
	world.finish_quality = q
	atmo.set_tier(t)
	var vp := get_root()
	vp.use_taa = t >= 1
	vp.msaa_3d = Viewport.MSAA_2X if t == 0 else Viewport.MSAA_DISABLED
	vp.scaling_3d_scale = {"low": 0.75, "medium": 0.85, "extreme": 1.5, "ultra": 2.0}.get(q, 1.0)
	vp.texture_mipmap_bias = 0.5 if t >= 1 and q in ["high", "max"] else 0.0
	load("res://photo_look.gd").lean = q in ["low", "medium"]
	load("res://photo_look.gd").apply()
	vp.anisotropic_filtering_level = [Viewport.ANISOTROPY_4X, Viewport.ANISOTROPY_8X, Viewport.ANISOTROPY_16X][t]
	RenderingServer.global_shader_parameter_set("pixel_share", 1.0)

func shoot(views: String) -> void:
	for v in views.split(";", false):
		var name := v.get_slice(":", 0)
		var n := v.get_slice(":", 1).split(",")
		var dist := float(n[2])
		var yaw := deg_to_rad(float(n[3]))
		var s := smoothstep(log(4.0), log(700.0), log(dist))
		var pitch: float = clamp(lerp(deg_to_rad(6.0), deg_to_rad(62.0), s) + float(n[4]), deg_to_rad(2.0), deg_to_rad(88.0))
		var focus := Vector3(float(n[0]), lerp(1.7, 0.0, s), -float(n[1]))
		if name.contains("@"):      # name@3: seen from a boat's place
			var b = atmo.harbour._boats._boats[int(name.get_slice("@", 1))][0]
			focus += b.global_position
			print("BOAT ", b.global_position)
			name = name.get_slice("@", 0)
		var dir := Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
		cam.fov = float(n[8]) if n.size() > 8 else 72.0
		cam.look_at_from_position(focus + dir * dist, focus, Vector3.UP)
		cam.near = clampf(cam.global_position.y * cam.global_position.y / 24000.0, 0.1, 16.0)
		atmo.view_dist = dist
		atmo.sun_reach(dist, clampf(dist * 2.5, 120.0, 3000.0))
		var sky: String = n[7] if n.size() > 7 else "clear"
		var month := int(n[6]) if n.size() > 6 else 6
		var falls := 0.5 if sky in ["rain", "snow"] else 0.0
		atmo.set_sky({"month": month, "weather": sky, "precipitation": falls, "overcast": 0.53 if falls > 0.0 else (0.16 if sky == "overcast" else 0.0), "snow": 0.6 if sky == "snow" else 0.0})
		atmo.set_time_of_day(float(n[5]) if n.size() > 5 else 16.5)
		for i in 3: await process_frame
		if "street_light" in atmo: atmo.settle_light()
		RenderingServer.render_loop_enabled = true
		var t := Time.get_ticks_msec()
		for i in int(arg.get("settle", 9)):
			if cam.attributes: cam.attributes.auto_exposure_speed = 0.5 / maxf(root.get_process_delta_time(), 0.001)
			await process_frame
		await RenderingServer.frame_post_draw
		get_root().get_texture().get_image().save_png("%s/%s.png" % [arg.lab, name])
		if name == "state": for w in world.water_mats: print("STATE ", w.shader.resource_path, " ", w.get_shader_parameter("worked_out"), " ", w.get_shader_parameter("town"), " ", w.get_shader_parameter("boat_is"), " ", w.get_shader_parameter("shallow"))
		print("SHOT %s eye %s %d ms, %d calls" % [name, cam.global_position, Time.get_ticks_msec() - t, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME)])

func reread() -> void:
	var first := _read.is_empty()
	var fresh := []
	for f in DirAccess.get_files_at("res://"):
		if not (f in ["water.gdshader", "sea.gdshader", "fountain_water.gdshader", "sky.gdshader", "boat.gdshader", "sea_waves.gd", "boats.gd"] or f.ends_with(".gdshaderinc")): continue
		var text := FileAccess.get_file_as_string("res://" + f)
		if _read.get(f, "") != text: fresh.append(f)
		_read[f] = text
	if first: return
	for f in fresh:
		var r = load("res://" + f)
		if r is ShaderInclude: r.code = _read[f]
	for f in _read:
		if f.ends_with(".gdshader") and (f in fresh or fresh.any(func(i): return i.ends_with("inc") and (_read[f].contains(i) or (i == "city_air.gdshaderinc" and _read[f].contains("day_light"))))):
			(load("res://" + f) as Shader).code = _read[f] + "\n// %d" % Time.get_ticks_msec()
	print("READ ", fresh)
