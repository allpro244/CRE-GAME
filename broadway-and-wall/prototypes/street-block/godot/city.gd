# Broadway & Wall — whole-city test, Godot side. Spec: ../CITY_TEST.md.
#
# The whole city from the game's generator (city.glb + city.json), with what the
# game's map does every second: detail by distance, a map camera that goes from the
# whole city down to the street, picking a building, colouring lots by a value,
# labels that follow the camera, and a benchmark that flies the shared route.
#
#   godot --path . res://city.tscn                         explore it
#   godot --path . res://city.tscn -- --bench              benchmark (low, medium, high) and quit
#   godot --path . res://city.tscn -- --shots              screenshots of route keyframes 0, 2, 4 and quit
#
# Shared files are in Blender's frame (x east, y north, z up): (x, y, z) there is (x, z, -y) here.
extends Node3D

const CELL := 100.0          # props are grouped into MultiMeshes per 100 m cell
const PROPS := ["tree", "lamp", "ac"]

var C: Dictionary
var V: Dictionary
var tier := 2
var cam: Camera3D
var daylight_meter := CameraAttributesPractical.new()
var sun: DirectionalLight3D
var env: Environment
var atmo: Node3D                 # atmosphere.gd: time of day, sky, weather
var hud: Label
var card: Label
var t_start := 0
var load_ms := 0

# detail by distance
var his: Array = []
var los: Array = []
var prop_mm: Array = []

# map camera. Each value refuses a number that is not finite and keeps its last good one (_refuse_camera, below).
var focus := Vector3.ZERO:
	set(v):
		if v.is_finite(): focus = v
		else: _refuse_camera("focus", v, focus)
var captions_off := false     # --- shell (life): photo frame hides the floating names and values
var beside_page := false      # --- shell: a building stands beside its page, and the town round it goes without names
var dist := 1600.0:
	set(v):
		if is_finite(v) and v > 0.0: dist = v
		else: _refuse_camera("dist", v, dist)
var yaw := 0.7:
	set(v):
		if is_finite(v): yaw = v
		else: _refuse_camera("yaw", v, yaw)
var pitch_off := 0.0:
	set(v):
		if is_finite(v): pitch_off = v
		else: _refuse_camera("pitch_off", v, pitch_off)
# The opening shot looks along the town and not down on its roofs. That goes with the next flight (shell.gd _fly_to) and
# as the camera comes down, and what the player turned themselves (pitch_off) is left alone.
var tilt := 0.0
# The normal map distance remains the unit of zoom, pan speed and property flights.
var orbit_lens := 72.0:
	set(v):
		if is_finite(v): orbit_lens = v
		else: _refuse_camera("orbit_lens", v, orbit_lens)
var orbit_mix := 0.0:
	set(v):
		if is_finite(v): orbit_mix = v
		else: _refuse_camera("orbit_mix", v, orbit_mix)
var drag_l := false
var drag_r := false
var press_at := Vector2.ZERO
var dragged := false

# walk mode (F2): a person on the street, eye 1.75 m, buildings block the way
var walking := false
var walk_pos := Vector3.ZERO:
	set(v):
		if v.is_finite(): walk_pos = v
		else: _refuse_camera("walk_pos", v, walk_pos)
var walk_pitch := 0.0:
	set(v):
		if is_finite(v): walk_pitch = v
		else: _refuse_camera("walk_pitch", v, walk_pitch)
var walk_grid: Dictionary = {}   # 16 m cell -> building indices whose footprint reaches it
const WALK_CELL := 16.0
const WALK_EYE := 1.75
const WALK_R := 0.35
const WALK_LOOK := preload("res://walk_camera.gd").LOOK_LIMIT   # how far up and down the eye turns
var hero: Node3D = null       # hero.gd: third-person body in walk mode (null: first person)
var ride: Node3D = null       # drive.gd: the cars he gets into
var third_person := true

# buildings for picking
var B: Array = []            # {ring: PackedVector2Array (x, z), y0, y1, aabb, p: parcel dict or {}}
var parcel_of: Dictionary = {}
var by_bbl: Dictionary = {}      # bbl -> [indices into B] (shell.gd)
var hover_i := -1
var hover_t := 0.0
var sel_i := -1
var sel_mi: MeshInstance3D
var overlay_mi: MeshInstance3D
var overlay_mode := 0
const OVERLAYS := ["none", "land value ($/sf)", "demand"]

# labels
var district_labels: Array = []
var near_labels: Array = []
var badges: Array = []

# timing (wall clock: Godot's delta is smoothed and understates long frames)
var last_us := 0
var real_ms := 0.0
var frame_ms: Array = []
var hud_t := 0.0

# benchmark / shots
var bench := false
var quit_after := false
var bench_seconds := 40.0
var bench_tier := 0
var bench_t := 0.0
var bench_ms: Array = []
var band_ms := {"above_150m": [], "15_to_150m": [], "below_15m": []}
var bench_calls := 0.0
var bench_tris := 0.0
var bench_n := 0
var results: Array = []
var report := ""
var shots := false
var shot_k := 0
var shot_frames := 0
const SHOT_KEYS := [0, 2, 4]
const SETTLE := 90


static func g(p: Array) -> Vector3:
	return Vector3(p[0], p[2] if p.size() > 2 else 0.0, -p[1])


func _ready() -> void:
	t_start = Time.get_ticks_msec()
	V = JSON.parse_string(FileAccess.get_file_as_string("res://city_view.json"))
	bench_seconds = float(V["bench_seconds"])
	for a in OS.get_cmdline_user_args():
		if a == "--bench": bench = true; quit_after = true
		elif a == "--shots": shots = true
		elif a.begins_with("--bench-seconds="): bench_seconds = float(a.split("=")[1])

	_load_world()
	_lights_and_sky()

	cam = Camera3D.new()
	cam.keep_aspect = Camera3D.KEEP_WIDTH
	cam.fov = 72.0
	cam.near = 0.1
	cam.far = 9000.0
	cam.cull_mask = preload("res://layers.gd").CAMERA
	cam.compositor = atmo.compositor
	atmo.lens = cam
	add_child(cam)

	sel_mi = MeshInstance3D.new()
	add_child(sel_mi)
	overlay_mi = MeshInstance3D.new()
	add_child(overlay_mi)

	var layer := CanvasLayer.new()
	add_child(layer)
	hud = Label.new()
	hud.position = Vector2(12, 10)
	for l in [hud]:
		l.add_theme_font_size_override("font_size", 17)
		l.add_theme_color_override("font_outline_color", Color.BLACK)
		l.add_theme_constant_override("outline_size", 5)
	layer.add_child(hud)
	card = Label.new()
	card.anchor_left = 1.0
	card.anchor_right = 1.0
	card.offset_left = -420
	card.offset_right = -12
	card.offset_top = 10
	card.add_theme_font_size_override("font_size", 18)
	card.add_theme_color_override("font_outline_color", Color.BLACK)
	card.add_theme_constant_override("outline_size", 6)
	layer.add_child(card)

	var d: Array = V["downtown"]
	focus = g([d[0], d[1], 0])
	# --- step 4 (light): on a software renderer (llvmpipe, lavapipe, SwiftShader) start on
	# the low tier so pictures finish; tier 2 there spends minutes compiling and drawing.
	# An explicit --tier=N still wins (shell.gd applies it after this).
	if atmo.software_renderer:
		tier = 0
	# --- end step 4
	apply_tier(tier)
	if bench:
		start_bench()
	elif shots:
		apply_tier(2)
		hud.visible = false


# ------------------------------------------------------------------ scene set-up

# The baked test city (city.glb + city.json). The game shell (shell.gd) builds its city at run time instead.
func _load_world() -> void:
	C = JSON.parse_string(FileAccess.get_file_as_string("res://city.json"))
	var scene: PackedScene = load("res://city.glb")
	var city := scene.instantiate()
	add_child(city)
	_sort_nodes(city)
	_build_pick_data()
	_make_labels()


func _sort_nodes(root: Node) -> void:
	# props: one MultiMesh per (mesh, 100 m cell), so the engine draws each kind in a
	# cell with one call. (Godot does not batch separate MeshInstance3Ds on its own.)
	var groups := {}
	for n in root.find_children("*", "MeshInstance3D", true, false):
		var nm := String(n.name).to_lower()
		var mi := n as MeshInstance3D
		if nm.begins_with("hi_"):
			his.append(mi)
		elif nm.begins_with("lo_"):
			los.append(mi)
		else:
			for k in PROPS:
				if nm.begins_with(k):
					var x: Transform3D = mi.global_transform
					var key := "%s|%d|%d" % [mi.mesh.get_rid().get_id(), floori(x.origin.x / CELL), floori(x.origin.z / CELL)]
					if not groups.has(key):
						groups[key] = {"mesh": mi.mesh, "xs": []}
					groups[key]["xs"].append(x)
					mi.queue_free()
					break
	for key in groups:
		var gr: Dictionary = groups[key]
		var xs: Array = gr["xs"]
		var c := Vector3.ZERO
		for x in xs: c += x.origin
		c /= xs.size()
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = gr["mesh"]
		mm.instance_count = xs.size()
		for i in xs.size():
			var x: Transform3D = xs[i]
			mm.set_instance_transform(i, Transform3D(x.basis, x.origin - c))
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = mm
		mmi.position = c
		add_child(mmi)
		prop_mm.append(mmi)
	print("CITY nodes: %d detailed blocks, %d cheap blocks, %d prop groups" % [his.size(), los.size(), prop_mm.size()])


func _build_pick_data() -> void:
	for p in C["parcels"]:
		parcel_of[p["bbl"]] = p
	for b in C["buildings"]:
		var r := PackedVector2Array()
		var lo := Vector3(INF, float(b["base"]), INF)
		var hi := Vector3(-INF, float(b["height"]) + 0.15, -INF)
		for q in b["ring"]:
			var v := Vector2(q[0], -q[1])
			r.append(v)
			lo.x = min(lo.x, v.x); lo.z = min(lo.z, v.y)
			hi.x = max(hi.x, v.x); hi.z = max(hi.z, v.y)
		B.append({"ring": r, "y0": float(b["base"]), "y1": float(b["height"]) + 0.15,
			"aabb": AABB(lo, hi - lo), "p": parcel_of.get(str(b["bbl"]), {}), "b": b})


# Sun, sky, fog, post-processing: all in atmosphere.gd (time of day, season, weather, tiers).
func _lights_and_sky() -> void:
	sun = DirectionalLight3D.new()
	add_child(sun)
	env = Environment.new()
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	atmo = preload("res://atmosphere.gd").new()
	add_child(atmo)
	atmo.setup(sun, env)


# The names over the town stand in the letters the panels are set in (Inter, SIL Open Font License 1.1: the file the page
# ships, kept beside the scripts since Godot cannot read inside the page).
static var _face: Font = null
static func name_face() -> Font:
	if _face == null and ResourceLoader.exists("res://inter.woff2"):
		var f := FontVariation.new()
		f.base_font = load("res://inter.woff2")
		f.variation_opentype = {"wght": 600}
		_face = f
	return _face


func _label(text: String, at: Vector3, size: int, col: Color) -> Label3D:
	var l := Label3D.new()
	l.text = text
	l.font = name_face()
	l.position = at
	l.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	l.fixed_size = true
	l.pixel_size = 0.0009
	l.font_size = size
	l.outline_size = 5
	l.modulate = col
	l.outline_modulate = Color(0, 0, 0, 0.7)
	l.no_depth_test = true
	l.render_priority = 10
	l.layers = 2   # labels sit on their own layer: cloud-shadow decals and reflection probes skip them
	add_child(l)
	return l


func _make_labels() -> void:
	var named := {}   # one label per name: a square split into several polygons carries its name once
	for lb in C["labels"]:
		var key: String = str(lb["kind"]) + "|" + str(lb["name"])
		if named.has(key):
			continue
		named[key] = true
		var at := g([lb["at"][0], lb["at"][1], 12.0])
		if game_names:
			_place_label(str(lb["kind"]), str(lb["name"]), at)
			continue
		match lb["kind"]:
			"district": district_labels.append(_label(lb["name"], at + Vector3(0, 60, 0), 40, Color(1, 1, 1)))
			"water": near_labels.append(_label(lb["name"], at, 34, Color(0.75, 0.9, 1.0)))
			"park": near_labels.append(_label(lb["name"], at, 30, Color(0.8, 1.0, 0.75)))
			_: near_labels.append(_label(lb["name"], at, 30, Color(1.0, 0.85, 0.6)))
	if game_names:
		_build_seams()
		return   # the game puts its own values on the map (the page's badges), not these
	# badges over the 25 most valuable buildings
	var ranked := B.filter(func(x): return x["p"].has("assessed"))
	ranked.sort_custom(func(a, b): return float(a["p"]["assessed"]) > float(b["p"]["assessed"]))
	var seen := {}
	for x in ranked:
		if seen.size() >= 25:
			break
		var bbl: String = x["p"]["bbl"]
		if seen.has(bbl):
			continue
		seen[bbl] = true
		var c := Vector2.ZERO
		for v in x["ring"]: c += v
		c /= x["ring"].size()
		badges.append(_label("$%.1fM" % (float(x["p"]["assessed"]) / 1e6), Vector3(c.x, x["y1"] + 6.0, c.y), 28, Color(1.0, 0.92, 0.4)))


# ------------------------------------------------------------------ the game's place names (shell)
# THE OLD MAP'S LABEL RULES (src/map/MapView.tsx, the name labels), when the game drives:
#   district and station names are the Demand lens's (the owner: "only have them show up
#   when you click demand"), at every zoom; parks from zoom 13.2, civic works from 13.6,
#   water up to 14.5; the bar's Names switch and the photo frame take every name off.
#   NAMES DO NOT STACK: placed in priority order (district, station, civic, park, water),
#   one is held back when its box overlaps a placed one, or when the same name is already
#   showing within 320 px (a district and the station named for it, "Saldon Square" twice).
# Zoom is MapLibre's, worked out from this camera: metres per pixel at the focus against
# 58,985 m/px at zoom 0 (512 px tiles at the town's latitude, 41.1 N: MapView CITY_CENTER).
# Under the six market lenses the district seams are drawn dashed (seams.ts).
var game_names := false
var names_on := true
var lens_mode := "none"
var place_labels: Array = []     # Label3D, meta "kind"
var civic_labels: Array = []
var seams_mi: MeshInstance3D
const NAME_RANK := {"district": 0, "station": 1, "civic": 2, "park": 3, "water": 4}
const NAME_SIZE := {"district": 28, "station": 24, "civic": 24, "park": 24, "water": 24}
const HOOD_LENSES := ["demand", "land", "sites", "leases", "vacancy", "pencils"]


func _place_label(kind: String, text: String, at: Vector3, civic := false) -> void:
	var k := kind if NAME_RANK.has(kind) else "station"
	var l := _label(text, at + (Vector3(0, 48, 0) if k == "district" else Vector3.ZERO), NAME_SIZE[k], Color.WHITE)
	l.set_meta("kind", k)
	(civic_labels if civic else place_labels).append(l)


func set_civic_names(list: Array) -> void:
	for l in civic_labels:
		l.queue_free()
	civic_labels = []
	for c in list:
		_place_label("civic", str(c["name"]), g([c["at"][0], c["at"][1], 8.0]), true)


# metres per screen pixel at the focus (the camera keeps its WIDTH: fov is horizontal)
func _mpp() -> float:
	var vs := get_viewport().get_visible_rect().size
	var px: float = vs.x if cam.keep_aspect == Camera3D.KEEP_WIDTH else vs.y
	return 2.0 * cam.global_position.distance_to(focus) * tan(deg_to_rad(cam.fov) * 0.5) / maxf(1.0, px)


func _map_zoom() -> float:
	return log(58985.0 / maxf(0.01, _mpp())) / log(2.0)


func _place_names() -> void:
	var all: Array = place_labels + civic_labels
	var z := _map_zoom()
	var hoods := lens_mode == "demand"
	var cand := []
	for l in all:
		var k: String = l.get_meta("kind")
		var on: bool = names_on and not captions_off and not beside_page and not walking
		if on:
			match k:
				"district", "station": on = hoods
				"park": on = z >= 13.2
				"civic": on = z >= 13.6
				_: on = z <= 14.5
		if on and cam.is_position_behind(l.global_position):
			on = false
		if on:
			cand.append(l)
		else:
			l.visible = false
	cand.sort_custom(func(a, b): return NAME_RANK[a.get_meta("kind")] < NAME_RANK[b.get_meta("kind")])
	var placed: Array = []   # [Rect2, name, centre]
	for l in cand:
		var p := cam.unproject_position(l.global_position)
		# a Label3D here prints ~0.6 x its font size a character (Inter, semibold), 1.15 x tall
		var w: float = l.font_size * 0.6 * l.text.length() * 0.5 + 4.0
		var hh: float = l.font_size * 0.58 + 2.0
		var r := Rect2(p - Vector2(w, hh), Vector2(w * 2.0, hh * 2.0))
		var nm: String = l.text.to_lower()
		var clash := false
		for q in placed:
			if q[0].intersects(r) or (q[1] == nm and (q[2] as Vector2).distance_to(p) < 320.0):
				clash = true
				break
		l.visible = not clash
		if not clash:
			placed.append([r, nm, p])
	if seams_mi:
		seams_mi.visible = HOOD_LENSES.has(lens_mode)
		# the line keeps its width in pixels (1.4 px at zoom 13 to 3 px at 16.5), dashes in widths
		if seams_mi.visible and absf(z - seam_zoom) > 0.15:
			seam_zoom = z
			_build_seams()


# dashed lines along the district seams: the old map's #6b6250 at half opacity, dash 3 : gap 2.4 widths
var seam_zoom := -99.0
func _build_seams() -> void:
	if seams_mi == null:
		seams_mi = MeshInstance3D.new()
		add_child(seams_mi)
	seams_mi.mesh = null
	var segs: Array = C.get("seams", [])
	if segs.is_empty() or cam == null:
		return
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	# the old map's dash was #6b6250 over pale paper; the seams run along the streets, and here
	# the streets are asphalt, full of cars and white lane paint: the dash is a warm gold, half as
	# wide again, so it reads as a boundary and not as paint
	st.set_color(Color("#ffd27a", 0.95))
	var z := _map_zoom()
	var mpp := _mpp()
	var wpx: float = clampf(lerpf(1.4, 3.0, (z - 13.0) / 3.5), 1.4, 3.0)
	var lw: float = wpx * 1.5 * mpp
	var dash := 3.0 * lw; var gap := 2.4 * lw; var hw := lw * 0.5; var y := 1.2
	for sg in segs:
		var a := Vector3(sg[0], y, -sg[1]); var b := Vector3(sg[2], y, -sg[3])
		var L := a.distance_to(b)
		if L < 1.0:
			continue
		var u := (b - a) / L
		var n := Vector3(-u.z, 0, u.x) * hw
		var t := 0.0
		while t < L:
			var p0 := a + u * t; var p1 := a + u * minf(L, t + dash)
			st.add_vertex(p0 - n); st.add_vertex(p1 - n); st.add_vertex(p1 + n)
			st.add_vertex(p0 - n); st.add_vertex(p1 + n); st.add_vertex(p0 + n)
			t += dash + gap
	seams_mi.mesh = st.commit()
	var mat := _flat_material(1.0)
	mat.disable_fog = true
	mat.vertex_color_is_srgb = true
	mat.render_priority = 2
	seams_mi.material_override = mat
	seams_mi.visible = HOOD_LENSES.has(lens_mode)


# ------------------------------------------------------------------ quality tiers

func apply_tier(t: int) -> void:
	tier = t
	var T: Dictionary = V["tiers"]
	var hi_end := float(T["hi_end"][t])
	var prop_end := float(T["prop_end"][t])
	for mi in his:
		mi.visibility_range_end = hi_end
		mi.visibility_range_end_margin = 20.0
		mi.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF if t == 2 else GeometryInstance3D.VISIBILITY_RANGE_FADE_DISABLED
	for mi in los:
		mi.visibility_range_begin = hi_end
		mi.visibility_range_begin_margin = 20.0
		mi.visibility_range_fade_mode = GeometryInstance3D.VISIBILITY_RANGE_FADE_SELF if t == 2 else GeometryInstance3D.VISIBILITY_RANGE_FADE_DISABLED
	var town = get("world")
	if is_instance_valid(town) and town.streets: town.streets.fine_cars(GRAPHICS.has(graphics) and int(GRAPHICS[graphics][0]) == t and graphics in ["extreme", "ultra"])
	# (a yard dressed again leaves its old props here freed: the first one stopped all of this, with half the look on)
	prop_mm.assign(prop_mm.filter(func(mi): return is_instance_valid(mi)))
	for mi in prop_mm:
		mi.visibility_range_end = prop_end + maxf(CELL * 0.7, float(mi.get_meta("wide", 0.0)))   # measured to the cell's centre
		if mi.has_meta("end_cap"):   # thin steel (world.gd THIN_END): never past its own cap
			mi.visibility_range_end = minf(mi.visibility_range_end, float(mi.get_meta("end_cap")))
	var vp := get_viewport()
	# Reapply the chosen preset when the shell rebuilds a town. A direct tier
	# override (benchmark or keyboard) still gets the tier's own defaults.
	var selected := GRAPHICS.has(graphics) and int(GRAPHICS[graphics][0]) == t
	var scale_3d := float(GRAPHICS[graphics][1]) if selected else float([0.75, 1.0, 1.0][t])
	var forward := RenderingServer.get_current_rendering_method() == "forward_plus"
	var overrides: Dictionary = graphics_overrides if selected else {}
	var percent := int(overrides.get("scale", 0))
	if percent in [85, 100, 125, 150, 200]:
		scale_3d = float(percent) / 100.0
	var disabled: Array = overrides.get("disabled", [])
	# the city's look, New or Before, holds for every tier however it was chosen
	atmo.PhotoLook.lean = t == 0 or (selected and graphics == "medium")
	atmo.PhotoLook.apply()
	if not atmo.PhotoLook.told: atmo.set_photo("photo" not in graphics_overrides.get("disabled", []))
	var people = get("life")
	if is_instance_valid(people) and people.signs: people.signs.dirty = true      # (letters take the light of their street in the one look only)
	var aa := str(overrides.get("aa", "auto"))
	# Native FSR2 is opt-in. A change to supersampling restores automatic AA.
	var native_fsr := aa=="fsr2" and is_equal_approx(scale_3d,1.0)
	if aa=="fsr2": aa="auto"
	var temporal := aa=="auto" and forward and t>=1 and (scale_3d<1.0 or native_fsr) and not OS.get_cmdline_user_args().has("--no-fsr2")
	# FSR2 owns jitter and history. Never run a separate TAA pass over it.
	vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_BILINEAR
	# Compatibility has no FXAA pass. Use edge multisampling for that override.
	var compatibility := RenderingServer.get_current_rendering_method() == "gl_compatibility"
	var compat_fxaa := aa == "fxaa" and compatibility
	# Compatibility silently ignores TAA. Multisample native and subnative
	# geometry edges there. Supersampled presets already resolve those edges.
	var auto_msaa := aa == "auto" and (t == 0 or (compatibility and scale_3d <= 1.0))
	vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA if aa == "fxaa" and not compat_fxaa else Viewport.SCREEN_SPACE_AA_DISABLED
	vp.use_taa = aa == "auto" and t >= 1 and not temporal and not compatibility
	# Offset the half-mip bias TAA applies to mipmaps when drawing at native
	# resolution. Reset on every tier switch so FSR2 and supersampling retain
	# their own filtering. Compatibility does not run temporal AA.
	vp.texture_mipmap_bias = 0.5 if forward and vp.use_taa and is_equal_approx(scale_3d, 1.0) else 0.0
	# FSR2 at native size builds each pixel up from many frames, each a little shifted. So Extreme and Ultra keep the
	# fine detail they have when drawn at 1.5x and 2x: the shaders and textures filter as if every pixel were as small.
	var density := float(GRAPHICS[graphics][1]) if selected and temporal and native_fsr else 1.0
	_pixel_share(1.0/maxf(1.0,density))
	vp.msaa_3d = Viewport.MSAA_2X if auto_msaa or compat_fxaa else Viewport.MSAA_DISABLED
	vp.mesh_lod_threshold = [4.0, 2.0, 1.0][t]
	vp.scaling_3d_scale = scale_3d
	var sharp := str(overrides.get("sharpness","auto"))
	var strength := float({"off":0.0,"soft":0.30,"strong":0.85}.get(sharp,0.42 if scale_3d<=1.0 else 0.28))
	if temporal:
		vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR2
		# FSR sharpness is inverse. Never stack the canvas filter on RCAS.
		vp.fsr_sharpness = float({"off":2.0,"soft":1.0,"strong":0.0}.get(sharp,0.85 if native_fsr else 0.35))
	var finish := forward and t>=1
	atmo.set_post(finish and "grade" not in disabled, strength if finish and not temporal and scale_3d>=1.0 else 0.0)
	var atlas := int(GRAPHICS[graphics][2]) if selected else int([2048, 4096, 8192][t])
	RenderingServer.directional_shadow_atlas_set_size(atlas, true)
	shadow_atlas = atlas
	# Meter only the 3D camera. Constrain adaptation so snow stays bright
	# and a turn into a shaded street cannot wash out the sky.
	if forward and t == 2 and "exposure" not in disabled and not OS.get_cmdline_user_args().has("--fixed-exposure"):
		atmo.meter = daylight_meter      # (it has the numbers: they go with the hour)
		daylight_meter.auto_exposure_enabled = true
		cam.attributes = daylight_meter
	elif cam.attributes == daylight_meter:
		cam.attributes = null
	# lighting per tier (SSAO, SSIL, SSR, SDFGI, glow, shadow splits, lamp lights, probe): atmosphere.gd
	var w = get("world")
	if w != null:
		atmo.attach_world(w)
		if w.has_method("set_finish_quality"):
			w.set_finish_quality(graphics if selected else ["low","high","ultra"][t],w.finish_winter)
	atmo.set_tier(t, disabled)
	atmo.sun.shadow_enabled = t > 0 and "shadows" not in disabled
	# Pick filter cost from the actual draw scale, including custom overrides.
	# (Only when it changes: the engine throws every compiled shader away on this call, even for the value it has, and a town
	# sets its graphics right after it has loaded.)
	var soft := RenderingServer.SHADOW_QUALITY_SOFT_LOW if scale_3d > 1.0 else RenderingServer.SHADOW_QUALITY_SOFT_MEDIUM
	if soft != _shadow_filter: RenderingServer.directional_soft_shadow_filter_set_quality(soft)
	_shadow_filter = soft
	frame_ms.clear()


# The shaders leave out what is smaller than a pixel. Where the picture resolves finer than the pixels it draws, they
# measure with this share of one (project.godot shader_globals); textures step down their levels as much later.
func _pixel_share(share: float) -> void:
	RenderingServer.global_shader_parameter_set("pixel_share",share)
	if share < 1.0:
		get_viewport().texture_mipmap_bias = log(share)/log(2.0)


# --- step 4 (light): the game's Graphics setting (Settings, six steps; store.ts
# GraphicsQuality) onto the three looks above plus pixel density and texture filtering.
# The tips in MiscPages.tsx say what each promises; this keeps those promises:
#   low      tier 0, no sun shadows, 0.75 pixel density, no falling rain or snow
#   medium   tier 1, softer shadows (smaller atlas), 0.85 pixel density
#   high     tier 1, native pixels
#   max      tier 2 (soft contact shadows, GI, light shafts), native pixels
#   extreme  tier 2, drawn at 1.5x and scaled down, 16x texture filtering
#   ultra    tier 2, drawn at 2x and scaled down, 16x texture filtering
const GRAPHICS := {
	"low": [0, 0.75, 2048], "medium": [1, 0.85, 2048], "high": [1, 1.0, 4096],
	"max": [2, 1.0, 8192], "extreme": [2, 1.5, 8192], "ultra": [2, 2.0, 8192],
}
var graphics := ""
var graphics_overrides := {}
func apply_graphics(q: String, overrides: Dictionary = {}) -> void:
	if not GRAPHICS.has(q):
		return
	graphics = q
	graphics_overrides = overrides
	var g: Array = GRAPHICS[q]
	apply_tier(int(g[0]))
	print("GRAPHICS ", q)
	var vp := get_viewport()
	# Preserve oblique masonry and road markings at native resolution too.
	vp.anisotropic_filtering_level = Viewport.ANISOTROPY_16X if tier==2 else (
		Viewport.ANISOTROPY_8X if q=="high" else Viewport.ANISOTROPY_4X)
# --- end step 4


# ------------------------------------------------------------------ camera

func _cam_height() -> float:
	return cam.global_position.y


# A camera that is not a finite number must never reach the graphics card: Godot's bounced light then runs a loop
# that has no other end (gi.glsl, the while (true) for smooth surfaces). The values above refuse such a number as it
# is set; _hold_camera checks the camera itself once the frame's own moves are done, whoever made them.
var camera_by := CAMERA_ELSEWHERE   # what is moving the camera now, for the log
const CAMERA_ELSEWHERE := "outside the frame (a page message, a setting or the benchmark)"
var camera_refused := {}            # "who / what" -> how many times; the log has the first of each
var camera_good := Transform3D.IDENTITY
var camera_good_fov := 72.0
var camera_seen := false

func _refuse_camera(what: String, bad: Variant, kept: Variant) -> void:
	var key := camera_by + " / " + what
	camera_refused[key] = int(camera_refused.get(key, 0)) + 1
	if camera_refused[key] > 1:
		return
	var from := ""
	for f in get_stack():   # (empty in a release build)
		if str(f["function"]) != "_refuse_camera" and not str(f["function"]).ends_with("_setter"):
			from = " at %s:%d %s" % [str(f["source"]).get_file(), f["line"], f["function"]]
			break
	printerr("CAMERA refused %s = %s, kept %s; set by %s%s; focus %s dist %s yaw %s pitch %s walking %s" % [
		what, bad, kept, camera_by, from, focus, dist, yaw, pitch_off, walking])


func _hold_camera() -> void:
	if not cam.global_transform.is_finite():
		_refuse_camera("camera", cam.global_transform, camera_good)
	elif not is_finite(cam.fov):
		_refuse_camera("lens", cam.fov, camera_good_fov)
	else:
		camera_good = cam.global_transform
		camera_good_fov = cam.fov
		camera_seen = true
		return
	if camera_seen:
		cam.global_transform = camera_good
		cam.fov = camera_good_fov


func _advance_orbit(delta: float) -> void:
	var target := (72.0 - orbit_lens) / 52.0
	if target == orbit_mix:
		return
	orbit_mix = lerpf(orbit_mix, target, 1.0 - exp(-12.0 * delta))
	if absf(target - orbit_mix) < 0.0005:
		orbit_mix = target
		if target == 0.0:
			cam.fov = 72.0


func _map_height(normal: float) -> float:
	return normal


func _place_map_camera() -> void:
	# pitch follows the zoom: looking down on the city from far, level with the street up close
	var s := smoothstep(log(4.0), log(700.0), log(dist))
	var pitch: float = clamp(lerp(deg_to_rad(6.0), deg_to_rad(62.0), s) + pitch_off + tilt * smoothstep(120.0, 420.0, dist), deg_to_rad(2.0), deg_to_rad(88.0))
	focus.y = lerp(float(V["camera"]["eye"]), 0.0, s)
	var reach := dist
	if orbit_mix > 0.0:
		# Ease back to the street / regional map outside the district range.
		# Match the width at the pivot as the eye moves, avoiding a zoom jump.
		var blend := orbit_mix * smoothstep(12.0, 90.0, dist) * (1.0 - smoothstep(450.0, 1250.0, dist))
		cam.fov = 72.0 - 52.0 * blend
		reach *= tan(deg_to_rad(36.0)) / tan(deg_to_rad(cam.fov * 0.5))
		var low := clampf(deg_to_rad(15.0) + pitch_off, deg_to_rad(2.0), deg_to_rad(88.0))
		pitch = lerpf(pitch, low, blend)
		focus.y += blend * minf(0.32 * dist, 64.0)
	focus.y = _map_height(focus.y)
	var dir := Vector3(sin(yaw) * cos(pitch), sin(pitch), cos(yaw) * cos(pitch))
	cam.look_at_from_position(focus + dir * reach, focus, Vector3.UP)
	if not walk_flying: _set_map_lighting_range(reach)      # (on its way out of a street the eye's own height counts)


# OpenGL depth quantization grows approximately with distance squared.
# At 300 m a 10 cm near plane can hide a 3 cm pavement lift, and even
# the ocean can win the depth test on long oblique views. Keep the
# street lens close when skimming roofs. Forward+ uses floating reverse Z.
static func _map_near(height: float, roof: float) -> float:
	var clearance := maxf(0.0,height-roof-24.0)
	return clampf(minf(height*height/24000.0, clearance*0.25),0.1,16.0)


func _nearby_roof(_eye: Vector3) -> float:
	return 0.0


# A fixed review camera and an orbit camera must share shadow and fog ranges.
# Which small mouldings still cast into the sun's shadow map (world.gd step_thin_shadows).
var shadow_atlas := 4096
static var _shadow_filter := int(ProjectSettings.get_setting("rendering/lights_and_shadows/directional_shadow/soft_shadow_filter_quality"))      # (one for all cities)
func _shadow_step() -> void:
	var w = get("world")
	if w != null and "sites" in w and w.sites != null: w.sites.sun = sun
	if w != null and w.has_method("step_thin_shadows") and sun.shadow_enabled:
		w.step_thin_shadows(cam, sun, float(shadow_atlas))


func _set_map_lighting_range(distance_m: float) -> void:
	if not walking and RenderingServer.get_current_rendering_method()=="gl_compatibility":
		var eye := cam.global_position
		cam.near = _map_near(eye.y,_nearby_roof(eye) if eye.y>48.0 else 0.0)
	var reach := clampf(distance_m * 2.5, 120.0, [600.0, 1500.0, 3000.0][tier])
	if atmo:
		atmo.sun_reach(distance_m, reach)
		atmo.set_view_dist(distance_m)
	else:
		sun.directional_shadow_max_distance = reach


func _unhandled_input(e: InputEvent) -> void:
	if bench or shots:
		return
	camera_by = "the mouse or a key press"
	_camera_input(e)
	camera_by = CAMERA_ELSEWHERE


func _camera_input(e: InputEvent) -> void:
	if e is InputEventMouseButton:
		var mb := e as InputEventMouseButton
		if walking and (mb.button_index == MOUSE_BUTTON_WHEEL_UP or mb.button_index == MOUSE_BUTTON_WHEEL_DOWN):
			if mb.pressed and hero: (ride.eye if ride and ride.driving() else hero.eye).wheel(mb.button_index == MOUSE_BUTTON_WHEEL_UP)
			return
		if mb.button_index == MOUSE_BUTTON_WHEEL_UP and mb.pressed:
			dist = max(float(V["camera"]["min_dist"]), dist * 0.87)
		elif mb.button_index == MOUSE_BUTTON_WHEEL_DOWN and mb.pressed:
			dist = min(float(V["camera"]["max_dist"]), dist / 0.87)
		elif mb.button_index == MOUSE_BUTTON_LEFT:
			drag_l = mb.pressed
			if mb.pressed:
				press_at = mb.position
				dragged = false
			elif not dragged:
				_clicked(_pick(mb.position))
		elif mb.button_index == MOUSE_BUTTON_RIGHT:
			drag_r = mb.pressed
	elif e is InputEventMouseMotion:
		var mm := e as InputEventMouseMotion
		if drag_l and (mm.position - press_at).length() > 4.0:
			dragged = true
		if walking:
			if drag_l and dragged or drag_r: walk_look(-mm.relative.x * 0.004, -mm.relative.y * 0.004)
		elif drag_l and dragged:
			var k := dist * 0.0016
			var right := Vector3(cos(yaw), 0, -sin(yaw))
			var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
			focus -= right * mm.relative.x * k
			focus += fwd * mm.relative.y * k
		if drag_r and not walking:
			yaw -= mm.relative.x * 0.005
			pitch_off = clamp(pitch_off + mm.relative.y * 0.004, -1.2, 1.2)
	elif e is InputEventKey and e.pressed:
		match e.keycode:
			KEY_1: apply_tier(0)
			KEY_2: apply_tier(1)
			KEY_3: apply_tier(2)
			KEY_V:
				overlay_mode = (overlay_mode + 1) % OVERLAYS.size()
				_build_overlay()
			KEY_B: start_bench()
			KEY_F2: set_walking(not walking)
			KEY_H: hud.visible = not hud.visible
			KEY_F11:
				var full := DisplayServer.window_get_mode() == DisplayServer.WINDOW_MODE_FULLSCREEN
				DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if full else DisplayServer.WINDOW_MODE_FULLSCREEN)
			KEY_ESCAPE:
				if sel_i >= 0:
					_select(-1)
				else:
					get_tree().quit()


# where the pointer is over the window (shell.gd: where the page last saw it)
func _mouse_pos() -> Vector2:
	return get_viewport().get_mouse_position()


# ------------------------------------------------------------------ picking

# The buildings whose cell of the town the ray passes over, in B's order. Asking every one of a Great City's 5,700
# volumes took 4 to 5 ms, ten times a second.
const PICK_CELL := 80.0
var _pick_cells := {}                # Vector2i -> [B's places]
var _pick_of: Array = []             # the B the cells were filed from, and how many of it so far
var _pick_n := -1
var _pick_top := 0.0

func _pick_near(o: Vector3, d: Vector3) -> Array:
	if not is_same(_pick_of, B) or _pick_n > B.size():
		_pick_of = B
		_pick_n = 0
		_pick_cells = {}
		_pick_top = 0.0
	if _pick_n < B.size():
		# (filed some at a time: all of a big town is 9 ms)
		var first := _pick_n
		_pick_n = mini(B.size(), _pick_n + 900)
		for i in range(first, _pick_n):
			_pick_top = maxf(_pick_top, B[i]["aabb"].end.y)
			_file(_pick_cells, PICK_CELL, i, true)
	# the stretch of the ray between the tallest roof and the ground (a wall goes on a little under it)
	var t0 := 0.0
	var t1 := 20000.0
	if absf(d.y) > 1e-6:
		var ta := (_pick_top + 1.0 - o.y) / d.y
		var tb := (-60.0 - o.y) / d.y
		t0 = maxf(t0, minf(ta, tb))
		t1 = minf(t1, maxf(ta, tb))
	elif o.y > _pick_top + 1.0:
		return range(_pick_n, B.size())
	var seen := {}
	var out := []
	var h := Vector2(d.x, d.z).length()
	# every half cell along it, and the cells round each stop: none it touches is missed
	var n := int((t1 - t0) * h / (PICK_CELL * 0.5)) + 1 if t1 > t0 else -1
	var was := Vector2i(2147483647, 0)
	for s in n + 1:
		var p := o + d * lerpf(t0, t1, float(s) / maxi(1, n))
		var c := Vector2i(floori(p.x / PICK_CELL), floori(p.z / PICK_CELL))
		if c == was:
			continue
		was = c
		for dx in [-1, 0, 1]:
			for dz in [-1, 0, 1]:
				var k := c + Vector2i(dx, dz)
				if seen.has(k):
					continue
				seen[k] = true
				if _pick_cells.has(k):
					for i in _pick_cells[k]:
						if not seen.has(i):
							seen[i] = true
							out.append(i)
	out.sort()
	out.append_array(range(_pick_n, B.size()))   # those not filed yet: all asked
	return out


# puts B's place i into the cells its box reaches, or takes it out of them
func _file(cells: Dictionary, size: float, i: int, on: bool) -> void:
	var a: AABB = B[i]["aabb"]
	for x in range(floori(a.position.x / size), floori(a.end.x / size) + 1):
		for z in range(floori(a.position.z / size), floori(a.end.z / size) + 1):
			var k := Vector2i(x, z)
			if not on:
				if cells.has(k): cells[k].erase(i)
				continue
			if not cells.has(k):
				cells[k] = []
			cells[k].append(i)


# One lot's volumes in B are replaced by others (shell.gd: a job rising, a building cleared), without laying out the
# rest again. A hole is filled by B's last volume, so B has no gaps and what is filed by place stays right.
func _put_volumes(bbl: String, volumes: Array) -> void:
	var at: Array = by_bbl.get(bbl, []).duplicate()
	at.sort()
	at.reverse()
	for i in at:
		_filed(i, false)
		var last := B.size() - 1
		if i != last:
			_filed(last, false)
			B[i] = B[last]
			_filed(i, true)
			var other: Array = by_bbl.get(str(B[i]["b"]["bbl"]), [])
			other.erase(last)
			other.append(i)
		B.pop_back()
		if is_same(_pick_of, B): _pick_n = mini(_pick_n, B.size())
	by_bbl.erase(bbl)
	for v in volumes:
		var i := B.size()
		B.append(v)
		if is_same(_pick_of, B) and _pick_n == i: _pick_n = i + 1
		_filed(i, true)
		if not by_bbl.has(bbl): by_bbl[bbl] = []
		by_bbl[bbl].append(i)


# B's place i, in or out of every grid that files volumes by place
func _filed(i: int, on: bool) -> void:
	if is_same(_pick_of, B) and i < _pick_n:
		if on: _pick_top = maxf(_pick_top, B[i]["aabb"].end.y)
		_file(_pick_cells, PICK_CELL, i, on)
	if not walk_grid.is_empty() and (not on or float(B[i]["y0"]) <= WALK_EYE):
		_file(walk_grid, WALK_CELL, i, on)
	if hero and not hero.grid.is_empty():
		_file(hero.grid, hero.CELL, i, on)


func _pick(at: Vector2) -> int:
	var o := cam.project_ray_origin(at)
	var d := cam.project_ray_normal(at)
	var best := INF
	var best_i := -1
	for i in _pick_near(o, d):
		var x: Dictionary = B[i]
		var box: AABB = x["aabb"]
		if box.intersects_ray(o, d) == null:
			continue
		var r: PackedVector2Array = x["ring"]
		# roof
		if abs(d.y) > 1e-6:
			var t: float = (x["y1"] - o.y) / d.y
			if t > 0 and t < best:
				var p := o + d * t
				if Geometry2D.is_point_in_polygon(Vector2(p.x, p.z), r):
					best = t; best_i = i
		# walls
		var o2 := Vector2(o.x, o.z)
		var d2 := Vector2(d.x, d.z)
		for k in r.size():
			var a: Vector2 = r[k]
			var e: Vector2 = r[(k + 1) % r.size()] - a
			var den := d2.cross(e)
			if abs(den) < 1e-9:
				continue
			var t: float = (a - o2).cross(e) / den
			var u: float = (a - o2).cross(d2) / den
			if t > 0 and t < best and u >= 0 and u <= 1:
				var y: float = o.y + d.y * t
				if y >= x["y0"] and y <= x["y1"]:
					best = t; best_i = i
	return best_i


# hooks the web-panel shell (shell.gd) overrides
func _clicked(i: int) -> void:
	_select(i)


func _keys_blocked() -> bool:
	return false


func _fly_step(_delta: float) -> void:
	pass


# ------------------------------------------------------------------ walk mode

var walk_keys: Array = []
var walk_paged := false       # a page is there at all, and says when the cursor is the player's
var walk_page := false        # the page has the keyboard: its list is the whole truth, and Godot's own is not read
var walk_hold := false        # the mouse looks around (the page has taken the cursor)
var walk_desk := false        # a card, a page or the big map is open over the street
var walk_away := false        # the page has lost the keyboard (to another window, or to this one: its focus tells)
var walk_looked := -10.0      # when the player last turned the view (seconds)

# (Godot's own list of what is down can keep a key whose release went to the web view or to another window)
func walk_key(key: Key, code: String) -> bool:
	return not _keys_blocked() and (code in walk_keys or (not walk_page and Input.is_physical_key_pressed(key)))


# the player turns the view: radians to the left and up
func walk_look(left: float, up: float) -> void:
	if not (is_finite(left) and is_finite(up)):
		return
	yaw = wrapf(yaw + left, -PI, PI)
	walk_pitch = clampf(walk_pitch + up, -WALK_LOOK, WALK_LOOK)
	walk_looked = Time.get_ticks_msec() / 1000.0


# every key let go: another window has the keyboard, or walking begins or ends
func walk_drop_keys() -> void:
	walk_keys = []
	walk_page = false
	walk_desk = false
	drag_l = false
	drag_r = false


func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT and walking:
		walk_drop_keys()


# A CONTROLLER, if there is one: left stick walks, right stick looks, A jumps, B or the left stick pressed runs, a
# trigger swings, Y gets into the car he faces or opens what is looked at, X or the right stick pressed changes the view.
# In a car (drive.gd): right trigger gas, left trigger brake, left stick steers, A handbrake, up on the pad sets it back on
# the road, Y gets out.
const PAD_LOOK := 2.6         # radians a second with the stick all the way over
var _pad_was := {}
var pad_last := false         # the player's hands are on it, and not on the keys (the page then names its buttons)
var pad_sure := false         # a check says there is one, and whether the window is in front, and asks for the last knock
var pad_front := true
var pad_knock := 0.0

func pads_there() -> Array:
	return [0] if pad_sure else Input.get_connected_joypads()


# those that are read: none while another window has the player
func pads() -> Array:
	return [] if walk_away and not (pad_front if pad_sure else get_window().has_focus()) else pads_there()


func pad_stick(x: JoyAxis, y: JoyAxis) -> Vector2:
	var most := Vector2.ZERO
	for d in pads():
		var v := Vector2(Input.get_joy_axis(d, x), Input.get_joy_axis(d, y))
		if v.length() > most.length(): most = v
	# nothing in the middle, where a stick never quite rests, and gentle near it
	var l := minf(1.0, most.length())
	return most.normalized() * pow(maxf(0.0, l - 0.16) / 0.84, 1.5) if l > 0.16 else Vector2.ZERO


# the car's steering: -1 to the left, 1 to the right, fine about the middle. (A stick rests up to 0.24 off it, Microsoft's own figure
# for an Xbox pad's; most far less.)
func pad_wheel() -> float:
	var most := 0.0
	for d in pads():
		var x := Input.get_joy_axis(d, JOY_AXIS_LEFT_X)
		if absf(x) > absf(most): most = x
	return signf(most) * pow(clampf((absf(most) - 0.17) / 0.79, 0.0, 1.0), 1.3)


# how far a trigger is pulled: past 30 parts of 255, under which Microsoft counts it as at rest
func pad_pull(a: JoyAxis) -> float:
	var most := 0.0
	for d in pads(): most = maxf(most, Input.get_joy_axis(d, a))
	return clampf((most - 0.12) / 0.84, 0.0, 1.0)


# a knock in the hands, 0 to 1
func pad_shake(hard: float) -> void:
	if not pad_last: return
	pad_knock = hard
	for d in pads(): Input.start_joy_vibration(d, 0.5 * hard, hard, 0.12 + 0.18 * hard)


# whose names its buttons have (the page writes them)
func pad_make() -> String:
	for d in pads():
		var what := Input.get_joy_name(d).to_lower()
		for s in ["ps3", "ps4", "ps5", "dualshock", "dualsense", "playstation", "sony"]:
			if s in what: return "sony"
		if str(Input.get_joy_info(d).get("vendor_id", "")).to_lower() in ["1356", "054c", "0x054c"]: return "sony"      # (one that says only "Wireless Controller")
	return "xbox"


func pad_down(b: JoyButton) -> bool:
	for d in pads():
		if Input.is_joy_button_pressed(d, b): return true
	return false


func pad_trigger() -> bool:
	for d in pads():
		if maxf(Input.get_joy_axis(d, JOY_AXIS_TRIGGER_RIGHT), Input.get_joy_axis(d, JOY_AXIS_TRIGGER_LEFT)) > 0.4: return true
	return false


func _pad_step(delta: float) -> void:
	if not walk_keys.is_empty(): pad_last = false
	if pads_there().is_empty(): pad_last = false
	if pads().is_empty() or _keys_blocked(): return
	var v := pad_stick(JOY_AXIS_RIGHT_X, JOY_AXIS_RIGHT_Y)
	if v != Vector2.ZERO:
		walk_look(-v.x * PAD_LOOK * delta, -v.y * PAD_LOOK * 0.7 * delta)
	var used := v != Vector2.ZERO or pad_trigger() or pad_stick(JOY_AXIS_LEFT_X, JOY_AXIS_LEFT_Y) != Vector2.ZERO
	for b in [JOY_BUTTON_Y, JOY_BUTTON_X, JOY_BUTTON_RIGHT_STICK, JOY_BUTTON_DPAD_UP, JOY_BUTTON_A, JOY_BUTTON_B]:
		var on := pad_down(b)
		if on and not _pad_was.get(b, false):
			used = true
			match b:
				JOY_BUTTON_Y:
					if not (ride and ride.wanted()): _walk_use()
					elif not walk_desk: walk_ride()
				JOY_BUTTON_X, JOY_BUTTON_RIGHT_STICK when not walk_desk: walk_view()
				JOY_BUTTON_DPAD_UP when not walk_desk: walk_reset()
		_pad_was[b] = on
	if used and walk_keys.is_empty(): pad_last = true


# the building in the middle of the picture, asked for (shell.gd opens its panel)
func _walk_use() -> void:
	pass


func walk_view() -> void:
	if ride and ride.driving(): ride.view()
	elif hero: hero.eye.first = not hero.eye.first


# into the car he faces, or out of the one he drives; and that one back on the road
func walk_ride() -> void:
	if ride: ride.use()


func walk_reset() -> void:
	if ride: ride.reset()


# `start`: where to stand, {at: Vector2 (x, z), yaw} (walk_drop.gd); without it, the pavement nearest the map's middle
func set_walking(on: bool, start := {}) -> void:
	if on == walking:
		if on and not start.is_empty(): _walk_to(start)
		return
	walk_drop_keys()
	walk_hold = false
	var from := cam.global_transform
	var fov := cam.fov
	walking = on
	if on:
		walk_map = {"dist": dist, "yaw": yaw, "pitch_off": pitch_off}
		_build_walk_grid()
		walk_pos = Vector3(focus.x, 0.0, focus.z)
		walk_pitch = start.get("pitch", 0.0)
		if start.is_empty(): walk_pos = _walk_free(walk_pos)
		else:
			walk_pos = Vector3(start["at"].x, 0.0, start["at"].y)
			if is_finite(start.get("yaw", NAN)): yaw = start["yaw"]
		cam.near = 0.05
		if third_person and ResourceLoader.exists("res://hero.gd"):
			if not hero:
				hero = load("res://hero.gd").new()
				add_child(hero)
			hero.begin(self, walk_pos, not start.is_empty())
			walk_pitch = start.get("pitch", walk_pitch)
			if not ride:
				ride = load("res://drive.gd").new()
				add_child(ride)
			ride.begin(self)
	else:
		if ride: ride.leave()
		if hero:
			hero.end()
		focus = Vector3(walk_pos.x, 0.0, walk_pos.z)
		dist = max(float(walk_map.get("dist", dist)), 120.0)
		pitch_off = walk_map.get("pitch_off", pitch_off)
		yaw = walk_map.get("yaw", yaw)
		cam.near = 0.1
	_walk_flight(from, fov, on)
	_walk_changed(on)


# somewhere else in the town, while walking
func _walk_to(start: Dictionary) -> void:
	var from := cam.global_transform
	if is_finite(start.get("yaw", NAN)): yaw = start["yaw"]
	walk_pitch = start.get("pitch", 0.0)
	if ride:            # (whatever he drives stays where it is)
		ride.leave()
		ride.begin(self)
	hero.move_to(Vector3(start["at"].x, 0.0, start["at"].y))
	_walk_flight(from, cam.fov, true)


# DOWN TO THE STREET AND UP AGAIN: the camera flies from where it was to where walk mode or the map puts it, over the
# roofs and straight down into the street, so nobody loses their place. Any key or click ends it (walk_skip).
const WALK_FLIGHT := 1.25          # seconds
var walk_map := {}                 # the map's view when walking began, which leaving goes back to
var walk_flying := false
var _wf_from: Transform3D
var _wf_fov := 72.0
var _wf_down := true
var _wf_t := 0.0

func _walk_flight(from: Transform3D, fov: float, down: bool) -> void:
	_wf_from = from
	_wf_fov = fov
	_wf_down = down
	_wf_t = 0.0
	walk_flying = walk_flights
	if not walk_flying: _walk_landed()

var walk_flights := true           # (off for pictures and tests, which want the view at once)

func walk_skip() -> void:
	if walk_flying: _wf_t = 1.0


func _walk_landed() -> void:
	walk_flying = false
	if walking:
		if atmo:
			atmo.sun_reach(0.0, [120.0, 200.0, 300.0][tier])
			atmo.set_view_dist(0.0)


# after the camera has been put where it belongs: held back on its way there
func _walk_flight_step(delta: float) -> void:
	if not walk_flying: return
	if walking and not walk_keys.is_empty(): walk_skip()
	_wf_t = minf(1.0, _wf_t + clampf(real_ms / 1000.0, delta, 0.3) / WALK_FLIGHT)     # (by the clock: a slow computer waits no longer)
	if _wf_t >= 1.0:
		_walk_landed()
		return
	var to := cam.global_transform
	cam.global_transform = flight(_wf_from, to, _wf_t, _wf_down)
	cam.fov = lerpf(_wf_fov, cam.fov, smoothstep(0.0, 1.0, _wf_t))
	_set_map_lighting_range(maxf(120.0, cam.global_position.y))      # (down and up alike, or the light would jump on the first step up)


# where the eye is, `t` of the way: over the roofs and straight down above the lower end, never across a wall. It looks
# at the person until it is nearly there, so nobody loses the place. The way up is the way down backwards.
static func flight(a: Transform3D, b: Transform3D, t: float, down: bool) -> Transform3D:
	if not down: return flight(b, a, 1.0 - t, true)
	var u := smoothstep(0.0, 1.0, t)
	var over := Vector3(b.origin.x, maxf(b.origin.y, lerpf(b.origin.y, a.origin.y, 0.8)), b.origin.z)
	var at := a.origin.lerp(over, u).lerp(over.lerp(b.origin, u), u)
	var there := b.origin - at
	var pitch := asin(clampf(-a.basis.z.y, -1.0, 1.0))
	if there.length() > 0.01: pitch = lerpf(pitch, asin(clampf(there.y / there.length(), -1.0, 1.0)), smoothstep(0.0, 0.4, t))
	var last := smoothstep(0.6, 1.0, t)
	pitch = lerpf(pitch, asin(clampf(-b.basis.z.y, -1.0, 1.0)), last)
	# (the way it faces is read off its right hand, which is level even looking straight down)
	var face := lerp_angle(atan2(-a.basis.x.z, a.basis.x.x), atan2(-b.basis.x.z, b.basis.x.x), smoothstep(0.2, 0.9, t))
	return Transform3D(Basis.from_euler(Vector3(pitch, face, 0.0)), at)


func _walk_changed(_on: bool) -> void:
	pass


func _build_walk_grid() -> void:
	walk_grid.clear()
	for i in B.size():
		var x: Dictionary = B[i]
		if float(x["y0"]) > WALK_EYE:   # overhangs and upper volumes do not block the pavement
			continue
		var box: AABB = x["aabb"]
		var c0 := Vector2i(floori(box.position.x / WALK_CELL), floori(box.position.z / WALK_CELL))
		var c1 := Vector2i(floori(box.end.x / WALK_CELL), floori(box.end.z / WALK_CELL))
		for cx in range(c0.x, c1.x + 1):
			for cz in range(c0.y, c1.y + 1):
				var k := Vector2i(cx, cz)
				if not walk_grid.has(k):
					walk_grid[k] = []
				walk_grid[k].append(i)


# push a point out of every footprint it is inside or within WALK_R of
func _walk_free(p: Vector3) -> Vector3:
	var q := Vector2(p.x, p.z)
	for _iter in 4:
		var moved := false
		var k := Vector2i(floori(q.x / WALK_CELL), floori(q.y / WALK_CELL))
		for i in walk_grid.get(k, []):
			var r: PackedVector2Array = B[i]["ring"]
			var inside := Geometry2D.is_point_in_polygon(q, r)
			var best := INF
			var near := q
			for j in r.size():
				var c := Geometry2D.get_closest_point_to_segment(q, r[j], r[(j + 1) % r.size()])
				var d := q.distance_to(c)
				if d < best:
					best = d; near = c
			if inside:
				var out := (near - q).normalized() if best > 1e-4 else Vector2.RIGHT
				q = near + out * WALK_R
				moved = true
			elif best < WALK_R:
				q = near + (q - near).normalized() * WALK_R
				moved = true
		if not moved:
			break
	return Vector3(q.x, p.y, q.y)


func _walk_step(delta: float) -> void:
	if hero and hero.active:
		var w = get("world")
		if w and w.get("streets") and w.streets._cars_in != hero.cars_in:      # (the look was switched: other rows of parked cars)
			hero._build_props()
			if ride:
				ride.leave()
				ride.begin(self)
		if not (ride and ride.step(delta)): hero.step(delta)
		return
	var v := Vector3.ZERO
	var right := Vector3(cos(yaw), 0, -sin(yaw))
	var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
	if not _keys_blocked():
		if walk_key(KEY_W, "KeyW") or walk_key(KEY_UP, "ArrowUp"): v += fwd
		if walk_key(KEY_S, "KeyS") or walk_key(KEY_DOWN, "ArrowDown"): v -= fwd
		if walk_key(KEY_D, "KeyD"): v += right
		if walk_key(KEY_A, "KeyA"): v -= right
		if walk_key(KEY_LEFT, "ArrowLeft"): yaw += delta * 1.2
		if walk_key(KEY_RIGHT, "ArrowRight"): yaw -= delta * 1.2
	if v != Vector3.ZERO:
		var speed := 6.0 if walk_key(KEY_SHIFT, "ShiftLeft") or "ShiftRight" in walk_keys else 1.6
		# small steps so a fast frame cannot tunnel through a thin wall
		var step := v.normalized() * speed * delta
		var n := int(ceil(step.length() / 0.25))
		for _k in max(n, 1):
			walk_pos = _walk_free(walk_pos + step / max(n, 1))
	var look := Vector3(-sin(yaw) * cos(walk_pitch), sin(walk_pitch), -cos(yaw) * cos(walk_pitch))
	var eye := walk_pos + Vector3(0, WALK_EYE + _ground_y(walk_pos), 0)
	cam.look_at_from_position(eye, eye + look, Vector3.UP)


# pavement stands a kerb above the road; overridden where the world knows the ground
func _ground_y(_p: Vector3) -> float:
	return 0.0


func _bbl_parts(i: int) -> Array:
	var bbl := str(B[i]["b"]["bbl"])
	if bbl == "":
		return [i]
	var out := []
	for j in B.size():
		if str(B[j]["b"]["bbl"]) == bbl:
			out.append(j)
	return out


# THE DEMAND AND VACANT LAND LENSES colour every lot, and there a dark or pale edge means vacant or built (_build_lens). A
# parapet or a cornice that stands out of its building's colour looks like such an edge, so in these lenses the colour goes
# over it: a lid clear of the rim, which from LENS_DROP under the roof on stands as far out as the cornice. What marks a
# roof rides up with it (_rim). In metres, for [the town's own walls, a designed building]: the kit of the first has crowns
# of 3 m, and the second is measured as it is drawn from afar (mason.gd _set_down), while near by its crest is up to 1.5 m
# higher.
const LENS_RIM := [3.1, 1.65]
const LENS_EAVE := [1.3, 0.85]
const LENS_DROP := 1.6
const LENS_HAT := [2.0, 2.5]   # how far in and how high, so that from the map's camera it hides nothing but the roof
var lens_lids := false
var lens_hats := false         # the opaque lenses: what stands on a designed roof goes under a second block

func _rim(designed: bool) -> float:
	return LENS_RIM[int(designed)] if lens_lids else 0.0


# `sided`: the walls darker than the roof, by which way they face, so that a block in one flat colour still has a shape
func _prism_arrays(st: SurfaceTool, i: int, grow: float, col: Color, sided := false) -> void:
	var x: Dictionary = B[i]
	var r: PackedVector2Array = x["ring"]
	if Geometry2D.is_polygon_clockwise(r):
		r = r.duplicate(); r.reverse()
	var y0: float = x["y0"] - 0.05
	var y1: float = x["y1"] + grow * 0.5
	if not lens_lids:
		r = _grown(r, grow)
		_prism_walls(st, r, y0, y1, col, sided)
		_prism_lid(st, r, y1, col)
		return
	var designed: bool = x.has("m")
	var eave := maxf(y0, y1 - LENS_DROP)
	var wide := _grown(r, grow + LENS_EAVE[int(designed)], Geometry2D.JOIN_MITER)
	y1 += _rim(designed) + 0.02 * (i % 5)      # (the eaves of two neighbours cross: not at one height)
	_prism_walls(st, _grown(r, grow), y0, eave, col, sided)
	_prism_walls(st, wide, eave, y1, col, sided)
	_prism_lid(st, wide, y1, col)
	if lens_hats and designed and not x["m"].trays.is_empty():     # (else the design finishes its own roof)
		for hat in Geometry2D.offset_polygon(r, grow * 0.2 - LENS_HAT[0]):     # (a centimetre between the lens's and the filter's)
			_prism_walls(st, hat, y1, y1 + LENS_HAT[1], col, false)
			_prism_lid(st, hat, y1 + LENS_HAT[1], col)


func _prism_lid(st: SurfaceTool, r: PackedVector2Array, y: float, col: Color) -> void:
	st.set_color(col)
	var tri := Geometry2D.triangulate_polygon(r)
	for k in range(0, tri.size(), 3):
		for m in [0, 2, 1]:
			var v: Vector2 = r[tri[k + m]]
			st.add_vertex(Vector3(v.x, y, v.y))


func _grown(r: PackedVector2Array, grow: float, join := Geometry2D.JOIN_SQUARE) -> PackedVector2Array:
	var off := Geometry2D.offset_polygon(r, grow, join) if grow > 0 else []
	return off[0] if off.size() > 0 else r


func _prism_walls(st: SurfaceTool, r: PackedVector2Array, y0: float, y1: float, col: Color, sided: bool) -> void:
	st.set_color(col)
	for k in r.size():
		var a: Vector2 = r[k]
		var b: Vector2 = r[(k + 1) % r.size()]
		var A0 := Vector3(a.x, y0, a.y); var B0 := Vector3(b.x, y0, b.y)
		var A1 := Vector3(a.x, y1, a.y); var B1 := Vector3(b.x, y1, b.y)
		if sided:
			var f := 0.72 + 0.10 * (b - a).normalized().dot(Vector2(0.6, 0.8))
			st.set_color(Color(col.r * f, col.g * f, col.b * f, col.a))
		st.add_vertex(A0); st.add_vertex(B0); st.add_vertex(B1)
		st.add_vertex(A0); st.add_vertex(B1); st.add_vertex(A1)


func _flat_material(alpha: float) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.vertex_color_use_as_albedo = true
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	m.albedo_color = Color(1, 1, 1, alpha)
	return m


func _select(i: int) -> void:
	sel_i = i
	if i < 0:
		sel_mi.mesh = null
		card.text = ""
		return
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for j in _bbl_parts(i):
		_prism_arrays(st, j, 0.6, Color(1.0, 0.85, 0.2))
	sel_mi.mesh = st.commit()
	sel_mi.material_override = _flat_material(0.35)
	card.text = _describe(i, true)


func _describe(i: int, full: bool) -> String:
	var p: Dictionary = B[i]["p"]
	var b: Dictionary = B[i]["b"]
	if p.is_empty():
		return "civic building, %d m" % int(b["height"])
	if not full:
		return "%s  (%s)" % [p["address"], p["cls"]]
	return "%s\n%s · %s\n%d floors · built %d · %d m tall\nland $%d / sf · demand %d\nassessed $%.2fM · lot %d sf" % [
		p["address"], p["cls"], p["district"], int(b["floors"]), int(b["year"]), int(b["height"]),
		int(p["landPsf"]), int(p["demand"]), float(p["assessed"]) / 1e6, int(p["lotArea"])]


# ------------------------------------------------------------------ overlay

func _ramp(u: float) -> Color:
	var stops := [Color(0.16, 0.27, 0.62), Color(0.15, 0.62, 0.66), Color(0.55, 0.78, 0.3), Color(0.98, 0.8, 0.2), Color(0.86, 0.25, 0.15)]
	u = clamp(u, 0.0, 0.9999) * (stops.size() - 1)
	var i := int(u)
	return stops[i].lerp(stops[i + 1], u - i)


func _build_overlay() -> void:
	if not lens_data.is_empty():
		_build_lens()
		return
	if overlay_mode == 0:
		overlay_mi.mesh = null
		return
	var key: String = ["", "landPsf", "demand"][overlay_mode]
	var vals: Array = []
	for p in C["parcels"]:
		vals.append(float(p[key]))
	vals.sort()
	var rank := func(v: float) -> float: return float(vals.bsearch(v)) / max(1, vals.size() - 1)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var built := {}
	for i in B.size():
		var p: Dictionary = B[i]["p"]
		if p.is_empty():
			continue
		built[p["bbl"]] = true
		_prism_arrays(st, i, 0.25, _ramp(rank.call(float(p[key]))))
	for p in C["parcels"]:   # empty lots: the lot itself, just above the ground
		if built.has(p["bbl"]):
			continue
		st.set_color(_ramp(rank.call(float(p[key]))))
		for v in _lot_tris(p):
			st.add_vertex(v)
	overlay_mi.mesh = st.commit()
	overlay_mi.material_override = _flat_material(0.55)


# A lot's own polygon, triangulated once, just above the ground.
var _lot_cache: Dictionary = {}
func _lot_tris(p: Dictionary) -> PackedVector3Array:
	var bbl := str(p["bbl"])
	if _lot_cache.has(bbl):
		return _lot_cache[bbl]
	var r := PackedVector2Array()
	for q in p["ring"]:
		r.append(Vector2(q[0], -q[1]))
	if Geometry2D.is_polygon_clockwise(r):
		r.reverse()
	var tri := Geometry2D.triangulate_polygon(r)
	var out := PackedVector3Array()
	for k in range(0, tri.size(), 3):
		for m in [0, 2, 1]:
			var v: Vector2 = r[tri[k + m]]
			out.append(Vector3(v.x, 0.35, v.y))
	_lot_cache[bbl] = out
	return out


# THE GAME'S LENSES (src/godot/lensItems.ts): the page sends each lot's place on
# the lens's own ramp, worked out by the same functions and colours as the
# browser map, so the legends in the interface match. Lots take the old fill's
# opacity; a building with a value is wrapped in its colour, one without keeps
# its own face.
var lens_data: Dictionary = {}
func set_lens_data(m: Dictionary) -> void:
	lens_data = {} if str(m.get("lens", "none")) == "none" else m
	var lids := lens_lids
	lens_hats = lens_data.get("lens") in ["sites", "demandSites"]
	lens_lids = lens_hats or lens_data.get("lens") == "demand"
	_build_overlay()
	if lens_lids != lids: _lens_lids()


func _lens_lids() -> void:
	pass


func _lens_colour(v: float) -> Color:
	var ramp: Array = lens_data["ramp"]
	var n := ramp.size()
	if n == 0:
		return Color.WHITE
	if bool(lens_data.get("step", false)):
		return Color.html(ramp[clampi(int(v), 0, n - 1)])
	if n == 1:
		return Color.html(ramp[0])
	var u: float = clamp(v, 0.0, 1.0) * (n - 1)
	var i: int = mini(int(u), n - 2)
	return Color.html(ramp[i]).lerp(Color.html(ramp[i + 1]), u - i)


# Cache a real polygon inset so a concave lot never spills into its neighbour.
# The lot edge stays striped or white while the inset carries the demand colour.
var _demand_insets := {}

func _demand_inset(p: Dictionary, vacant: bool) -> PackedVector3Array:
	var bbl := str(p["bbl"])
	var key := [bbl, vacant]
	if _demand_insets.has(key):
		return _demand_insets[key]
	var ring := PackedVector2Array()
	for q in p["ring"]:
		ring.append(Vector2(q[0], -q[1]))
	var out := PackedVector3Array()
	var inset := Geometry2D.offset_polygon(ring, -2.4 if vacant else -1.45)
	if inset.is_empty():
		inset = Geometry2D.offset_polygon(ring, -0.4)
	for part in inset:
		for index in Geometry2D.triangulate_polygon(part):
			var v: Vector2 = part[index]
			out.append(Vector3(v.x, 0.46, v.y))
	_demand_insets[key] = out
	return out


func _build_lens() -> void:
	if C.is_empty():
		return
	var vals: Dictionary = lens_data.get("vals", {})
	var sites: Dictionary = lens_data.get("sites", {})
	var solo: bool = lens_data.get("lens") == "sites"
	var site_ramp: Array = lens_data["ramp"] if solo else lens_data.get("siteRamp", ["#ffeb70", "#ffffff"])
	var vacant_lots := PackedVector3Array()
	var site_view := solo or not sites.is_empty()
	var rest = lens_data.get("rest")
	var a: float = float(lens_data.get("alpha", 0.82))
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in B.size():
		var p: Dictionary = B[i]["p"]
		if p.is_empty() or not vals.has(p["bbl"]):
			continue
		var c := _lens_colour(float(vals[p["bbl"]]))
		if site_view and float(B[i]["y1"]) <= 0.0:
			continue
		c.a = 1.0 if site_view else 0.9
		_prism_arrays(st, i, 0.25, c, true)
	for p in C["parcels"]:
		var c: Color
		if vals.has(p["bbl"]):
			c = _lens_colour(float(vals[p["bbl"]]))
		elif rest != null:
			c = Color.html(str(rest))
		else:
			continue
		var combined := sites.has(p["bbl"])
		var vacant: bool = vals.get(p["bbl"]) == 0 if solo else sites.get(p["bbl"]) == 0
		if vacant:
			vacant_lots.append_array(_lot_tris(p))
		else:
			c.a = a
			st.set_color(Color.html(site_ramp[1]) if combined else c)
			for v in _lot_tris(p):
				st.add_vertex(v)
		if combined:
			st.set_color(c)
			for v in _demand_inset(p, vacant):
				st.add_vertex(v)
	var mat := _flat_material(1.0)
	mat.vertex_color_is_srgb = true   # the key's own colours: read as linear they came out pale, and matched nothing on it
	if site_view:
		mat.transparency = BaseMaterial3D.TRANSPARENCY_DISABLED
	overlay_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mat.disable_fog = true   # a key's colour, not part of the weather: the old map's flat fill
	st.set_material(mat)
	var mesh := st.commit()
	# A separate surface keeps hatching off the buildings and demand insets.
	if not vacant_lots.is_empty():
		var stripes := ShaderMaterial.new()
		stripes.shader = preload("res://vacant_lot.gdshader")
		stripes.set_shader_parameter("paper", Color.html(site_ramp[0]))
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		st.set_material(stripes)
		for v in vacant_lots: st.add_vertex(v)
		mesh = st.commit(mesh)
	overlay_mi.material_override = null
	overlay_mi.mesh = mesh


# ------------------------------------------------------------------ frame

func _process(delta: float) -> void:
	var now := Time.get_ticks_usec()
	real_ms = (now - last_us) / 1000.0 if last_us > 0 else delta * 1000.0
	last_us = now
	if load_ms == 0:
		load_ms = Time.get_ticks_msec() - t_start
		print("CITY loaded in %d ms on %s" % [load_ms, RenderingServer.get_video_adapter_name()])
	frame_ms.append(real_ms)
	if frame_ms.size() > 600:
		frame_ms.pop_front()

	if bench:
		_bench_step()
	elif shots:
		_shot_step()
	else:
		camera_by = "a flight to a building"
		_fly_step(delta)
		if walking:
			camera_by = "walking"
			_pad_step(delta)
			_walk_step(delta)
		camera_by = "the keys or the map camera"
		var v := Vector3.ZERO
		var right := Vector3(cos(yaw), 0, -sin(yaw))
		var fwd := Vector3(-sin(yaw), 0, -cos(yaw))
		var keys := not _keys_blocked()
		if keys and Input.is_key_pressed(KEY_W): v += fwd
		if keys and Input.is_key_pressed(KEY_S): v -= fwd
		if keys and Input.is_key_pressed(KEY_D): v += right
		if keys and Input.is_key_pressed(KEY_A): v -= right
		if not walking:
			if keys and Input.is_physical_key_pressed(KEY_Q): yaw += delta * 1.2
			if keys and Input.is_physical_key_pressed(KEY_E): yaw -= delta * 1.2
			focus += v * delta * max(6.0, dist * 0.8) * (3.0 if Input.is_key_pressed(KEY_SHIFT) else 1.0)
			_advance_orbit(delta)
			_place_map_camera()
		_walk_flight_step(delta)
		hover_t += delta
		if hover_t > 0.1 and not drag_l and not drag_r and not walk_hold:
			hover_t = 0.0
			hover_i = _pick(_mouse_pos())
	_hold_camera()
	camera_by = CAMERA_ELSEWHERE
	_shadow_step()

	if game_names:
		_place_names()
	var h := _cam_height()
	var far: float = V["tiers"]["label_far"]
	# district names: shown from high up, but never on top of one another (far aerials
	# squeeze them together): the nearest wins, any whose screen box overlaps it is hidden
	var shown: Array[Rect2] = []
	var ds := district_labels.duplicate()
	ds.sort_custom(func(a, b): return a.global_position.distance_squared_to(cam.global_position) < b.global_position.distance_squared_to(cam.global_position))
	for l in ds:
		var vis: bool = h > far and not cam.is_position_behind(l.global_position)
		if vis:
			var sp := cam.unproject_position(l.global_position)
			var w: float = 14.0 * l.text.length() + 20.0
			var r := Rect2(sp - Vector2(w * 0.5, 22.0), Vector2(w, 44.0))
			for o in shown:
				if o.intersects(r):
					vis = false
					break
			if vis:
				shown.append(r)
		l.visible = vis and not captions_off
	# down among the buildings (under ~40 m) the street speaks for itself: no floating names or values
	var street := walking or h < 40.0
	for l in near_labels:   # place names: the neighbourhood you are looking at, not the whole city at once
		l.visible = not street and not captions_off and h < 600.0 and l.global_position.distance_to(cam.global_position) < 900.0
	for l in badges:        # values: only near enough to read which building they belong to
		l.visible = not street and not captions_off and l.global_position.distance_to(cam.global_position) < 450.0

	hud_t += delta
	if hud_t > 0.25:
		hud_t = 0.0
		if hud.visible: _update_hud()        # (H; hidden, it still asked for its counters four times a second)


func _stats(ms: Array) -> Dictionary:
	if ms.is_empty():
		return {"avg_ms": 0.0, "fps": 0.0, "low1_fps": 0.0}
	var s := ms.duplicate()
	s.sort()
	var tot := 0.0
	for m in s: tot += m
	var avg := tot / s.size()
	var p99: float = s[max(0, int(s.size() * 0.99) - 1)]
	return {"avg_ms": avg, "fps": 1000.0 / avg, "low1_fps": 1000.0 / p99, "frames": s.size()}


func _update_hud() -> void:
	var st := _stats(frame_ms)
	var txt := "%s   quality %s   camera %d m up\n%.0f fps   %.1f ms   1%% low %.0f fps\ndraw calls %d   triangles %.1f M   video memory %.0f MB   loaded in %.1f s" % [
		RenderingServer.get_video_adapter_name(), ["LOW", "MEDIUM", "HIGH"][tier], int(_cam_height()),
		st["fps"], st["avg_ms"], st["low1_fps"],
		Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
		Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME) / 1e6,
		Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0, load_ms / 1000.0]
	txt += "\noverlay: %s\nwheel zoom · left-drag pan · right-drag orbit · WASD move · Q/E turn · click a building\nV overlay · 1/2/3 quality · B benchmark (about 2 min) · F11 full screen · H hide · Esc quit" % OVERLAYS[overlay_mode]
	if hover_i >= 0 and not bench:
		txt += "\n\n" + _describe(hover_i, false)
	if bench:
		txt = "BENCHMARK running: %s quality, %.0f of %.0f s   (hands off)\n" % [["LOW", "MEDIUM", "HIGH"][bench_tier], bench_t, bench_seconds] + txt
	if report != "":
		txt += "\n\n" + report
	hud.text = txt


# ------------------------------------------------------------------ route, benchmark, shots

func _route_at(u: float) -> Array:
	var R: Array = V["route"]
	u = clamp(u, 0.0, 1.0)
	var i := 0
	while i < R.size() - 2 and u > float(R[i + 1]["t"]):
		i += 1
	var a: Dictionary = R[i]
	var b: Dictionary = R[i + 1]
	var f := smoothstep(float(a["t"]), float(b["t"]), u)
	return [g(a["pos"]).lerp(g(b["pos"]), f), g(a["look"]).lerp(g(b["look"]), f)]


func start_bench() -> void:
	bench = true
	report = ""
	results.clear()
	bench_tier = 0
	_reset_bench_tier()
	apply_tier(0)


func _reset_bench_tier() -> void:
	bench_t = 0.0
	bench_ms.clear()
	for k in band_ms: band_ms[k] = []
	bench_calls = 0.0; bench_tris = 0.0; bench_n = 0


func _bench_step() -> void:
	bench_t += real_ms / 1000.0
	var pl := _route_at(bench_t / bench_seconds)
	cam.look_at_from_position(pl[0], pl[1], Vector3.UP)
	var h: float = pl[0].y
	sun.directional_shadow_max_distance = clamp(h * 4.0, 120.0, [600.0, 1500.0, 3000.0][bench_tier])
	if bench_t > 1.0:   # the first second of each tier settles (shaders, GI)
		bench_ms.append(real_ms)
		band_ms["above_150m" if h > 150 else ("15_to_150m" if h > 15 else "below_15m")].append(real_ms)
		bench_calls += Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME)
		bench_tris += Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)
		bench_n += 1
	if bench_t >= bench_seconds:
		var st := _stats(bench_ms)
		st["tier"] = V["tiers"]["name"][bench_tier]
		for k in band_ms:
			st["fps_" + k] = _stats(band_ms[k])["fps"]
		st["draw_calls"] = bench_calls / max(1, bench_n)
		st["triangles_m"] = bench_tris / max(1, bench_n) / 1e6
		st["video_mem_mb"] = Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED) / 1048576.0
		results.append(st)
		print("CITYPERF %-6s %7.1f fps avg %7.1f 1%% low | high %6.1f mid %6.1f street %6.1f | %5.0f calls %5.1f M tris" % [
			st["tier"], st["fps"], st["low1_fps"], st["fps_above_150m"], st["fps_15_to_150m"], st["fps_below_15m"], st["draw_calls"], st["triangles_m"]])
		bench_tier += 1
		if bench_tier > 2:
			_save_results()
			bench = false
			if quit_after:
				get_tree().quit()
			else:
				apply_tier(2)
			return
		_reset_bench_tier()
		apply_tier(bench_tier)


func _save_results() -> void:
	var gpu := RenderingServer.get_video_adapter_name()
	var out := {"engine": "godot " + Engine.get_version_info()["string"], "gpu": gpu, "driver": RenderingServer.get_video_adapter_api_version(),
		"cpu": OS.get_processor_name(), "resolution": str(get_viewport().get_visible_rect().size),
		"load_ms": load_ms, "bench_seconds": bench_seconds, "results": results}
	var safe := gpu.to_lower().replace(" ", "_").replace("(", "").replace(")", "").replace(",", "")
	var name := "perf_city_godot_%s.json" % safe.substr(0, 40)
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
	var lines := "BENCHMARK DONE (also copied to the clipboard; paste it to Claude)\n%s, %s, loaded in %.1f s" % [gpu, out["resolution"], load_ms / 1000.0]
	for r in results:
		lines += "\n%-6s %5.0f fps  1%% low %4.0f  | above 150 m %4.0f · 15-150 m %4.0f · street %4.0f" % [r["tier"], r["fps"], r["low1_fps"], r["fps_above_150m"], r["fps_15_to_150m"], r["fps_below_15m"]]
	lines += "\nsaved to " + path
	report = lines
	print("CITYPERF saved to ", path)


func _shot_step() -> void:
	var R: Array = V["route"]
	var kf: Dictionary = R[SHOT_KEYS[shot_k]]
	cam.look_at_from_position(g(kf["pos"]), g(kf["look"]), Vector3.UP)
	sun.directional_shadow_max_distance = clamp(g(kf["pos"]).y * 4.0, 120.0, 3000.0)
	shot_frames += 1
	if shot_frames == SETTLE:
		var dir := ProjectSettings.globalize_path("res://../shots")
		DirAccess.make_dir_recursive_absolute(dir)
		var path := dir.path_join("city_godot_%d.png" % SHOT_KEYS[shot_k])
		get_viewport().get_texture().get_image().save_png(path)
		print("CITY shot ", path)
		shot_frames = 0
		shot_k += 1
		if shot_k >= SHOT_KEYS.size():
			get_tree().quit()
