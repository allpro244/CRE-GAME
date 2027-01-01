# Streets and ground: the carriageways, kerbs, footways, markings, the water and the
# waterfront, parks, and the street furniture and parked cars that stand on them.
#
# Built at run time from the game's payload (src/godot/cityPayload.ts) by world.gd:
#   index_ground, lay_ground, stand_ground     the ground mesh (one surface per material) and the sea
#   load_kit, place, _commit, dress_yards      props as MultiMeshes per 150 m cell
#
# Everything is placed from the generator's own geometry: the footway width and the
# half-street each block face fronts (payload "faces"), the kerb lines, zebras, centre
# lines with their carriageway width, the esplanade's rail and benches with bearings.
# Choices the generator does not make (which slot a car is parked in, where a hydrant
# stands) are a hash of the position, so the same city always looks the same.
#
# Frame: payload metres (x east, y north) -> Godot (x, up, -y).
extends Node3D

const PhotoLook := preload("res://photo_look.gd")
const OpenLots := preload("res://open_lots.gd")
const KERB_H := 0.15
const CELL := 150.0
const WEAR_RANGE := 600.0       # metres: tyre and oil wear fades out past this (a few pixels wide there)
const GROUND_TILE := 250.0      # metres: the ground mesh is cut into squares this size (culled each)
const FURN_NEAR := 190.0        # metres to a 150 m cell's centre: detailed furniture whole inside (so to >= 85 m), simplified beyond
const SMALL_RANGE := 260.0       # small furniture fades out past this (metres to the cell centre)

var W                            # world.gd (helpers: g3, MB, _std, _flat, _load_prop)
var P: Dictionary
var near_props: Array = []       # small furniture: fixed draw distance
var ground_mis: Array = []      # the ground, kerbs and markings, a mesh a GROUND_TILE square
var wear_mis: Array = []        # the wheel tracks and oil down the lanes (see-through), a mesh a square
var photo_mis: Array = []       # the carriageways of the photographic look, a mesh a square (_photo_roads), and its shore
var plain_roads: Node3D         # what they stand in for, hidden meanwhile: the plain look's bands, lines and wear
var photo_shore: Node3D         # the shore and the docks of the photographic look, from High up (_photo_shore)
var plain_shore: Node3D         # and what they stand in for: the plain look's docks, and what lies on its beaches
var tree_mmis: Array = []        # the street trees, near and far meshes (the PC benchmark times them apart: bench.gd)
var sw_cells: Dictionary = {}    # 40 m cell -> [[outer, holes...]] footway polygons
var xf: Dictionary = {}          # kind -> cell -> [[Transform3D, Color]]
var water_mat: ShaderMaterial
var corners: Array = []          # Vector2: footway corners (signals, bins)
var _M: Dictionary = {}           # the ground materials (ground_materials)
var _sea_edges: Array = []       # [p, q, outward normal, poly]: the seawall's water edges
var gcells: Dictionary = {}      # 40 m cell -> outer rings of every piece of ground (land, beach, seawall...)
var piers: Array = []            # [root, out (to the water), along, length, is_terminal]
var street_trees: Array = []     # [Vector2, scale, yaw]: planted along the faces (_plan_trees)
const CROSSING_CELL := 16.0
const STOP_OFFSET := 3.7
const StreetPlan := preload("res://street_plan.gd")
var plan                         # street_plan.gd: what kind of street each street is, and the plazas
var medians: Array = []          # [a, b, half its width]: the raised medians drawn (_medians)
var crossings: Array = []        # [centre, along (across the street), half length]: zebras drawn here


var _t0 := 0
var _times: Array = []

func _lap(what: String) -> void:
	var t: int = W._clock()
	if what != "":
		_times.append("%s %.0f" % [what, (t - _t0) / 1000.0])
	_t0 = t


func timing() -> String:
	return "STREETS ms: " + ", ".join(_times)


static func g3(x: float, y: float, h: float) -> Vector3:
	return Vector3(x, h, -y)


static func hsh(x: float, y: float, salt := 0) -> float:
	# a stable 0..1 from a position (typed throughout, floorf and not floor: two threads may be in it at once, world.gd _aside)
	var h := int(floorf(x * 7.31) * 73856093.0) ^ int(floorf(y * 7.31) * 19349663.0) ^ (salt * 83492791)
	h = (h ^ (h >> 13)) * 1274126177
	h = h ^ (h >> 16)
	return float(absi(h) % 100000) / 100000.0


# ------------------------------------------------------------------ materials

func _shader(path: String, params: Dictionary) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load(path)
	for k in params:
		m.set_shader_parameter(k, params[k])
	return m


var _noise_cache: Dictionary = {}

func _noise_tex(freq: float, seed_: int, normal := false, size := 256) -> NoiseTexture2D:
	# shared: every ground material samples the same few noises (generating one is the
	# slow part of the ground's set-up)
	var key := "%s/%d/%s/%d" % [freq, seed_, normal, size]
	if _noise_cache.has(key):
		return _noise_cache[key]
	var t := _make_noise(freq, seed_, normal, size)
	_noise_cache[key] = t
	return t


func _make_noise(freq: float, seed_: int, normal: bool, size: int) -> NoiseTexture2D:
	var n := FastNoiseLite.new()
	n.seed = seed_
	n.frequency = freq
	n.fractal_octaves = 4
	var t := NoiseTexture2D.new()
	t.width = size; t.height = size
	t.seamless = true
	t.noise = n
	if normal:
		t.as_normal_map = true
		t.bump_strength = 6.0
	return t


func _ground_mat(tex: String, scale_m: float, tint: Color, var_amt: float, extra := {}) -> ShaderMaterial:
	var p := {
		"tex_diff": load("res://tex/%s_diff.jpg" % tex),
		"tex_nor": load("res://tex/%s_nor.jpg" % tex),
		"tex_arm": load("res://tex/%s_arm.jpg" % tex),
		"tex_m": scale_m, "tint": tint, "var_amt": var_amt,
		"noise": _noise_tex(0.004, 7),
	}
	for k in extra:
		p[k] = extra[k]
	return _shader("res://ground.gdshader", p)


# ------------------------------------------------------------------ geometry helpers

func _line(l) -> PackedVector2Array:
	var r := PackedVector2Array()
	for q in l:
		r.append(Vector2(q[0], q[1]))
	return r


func _band(mb, mat, a: Vector2, b: Vector2, w: float, z: float, fade := 0.0) -> void:
	var t := (b - a).normalized()
	var n := Vector2(-t.y, t.x) * (w * 0.5)
	mb.quad(mat, g3(a.x - n.x, a.y - n.y, z), g3(b.x - n.x, b.y - n.y, z), g3(b.x + n.x, b.y + n.y, z), g3(a.x + n.x, a.y + n.y, z), Vector3.UP,
		[Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO],Vector2(fade,0.0))


# A flat quad at height z facing up whichever way its corners run (a lane's offsets flip
# with the side of the street, and a quad wound backwards is culled).
func _quad_up(mb, mat, p0: Vector2, p1: Vector2, p2: Vector2, p3: Vector2, z: float) -> void:
	var area := (p1 - p0).cross(p2 - p0) + (p2 - p0).cross(p3 - p0)
	if area < 0.0:
		var tmp := p1; p1 = p3; p3 = tmp
	mb.quad(mat, g3(p0.x, p0.y, z), g3(p1.x, p1.y, z), g3(p2.x, p2.y, z), g3(p3.x, p3.y, z), Vector3.UP)


# Dashes along a polyline with the phase carried across vertices, so a curved street's
# line is one rhythm, not a restart at every bend. off: sideways offset (left +).
func _dashes(mb, mat, line: PackedVector2Array, w: float, z: float, dash: float, gap: float, off := 0.0) -> void:
	var phase := 0.0          # distance into the current dash+gap period
	for i in line.size() - 1:
		var a := line[i]; var b := line[i + 1]
		var L := a.distance_to(b)
		if L < 1e-3:
			continue
		var t := (b - a) / L
		var o := Vector2(-t.y, t.x) * off
		var s := 0.0
		while s < L:
			if gap <= 0.0:
				_band(mb, mat, a + o + t * s, a + o + t * L, w, z)
				break
			if phase < dash:
				var e: float = min(L, s + dash - phase)
				_band(mb, mat, a + o + t * s, a + o + t * e, w, z)
				phase += e - s; s = e
			else:
				var e2: float = min(L, s + dash + gap - phase)
				phase += e2 - s; s = e2
			if phase >= dash + gap - 1e-4:
				phase = 0.0


# A strip along a polyline carrying its own coordinates: UV.x the distance along it (m),
# UV.y 0 on one edge and 1 on the other; flip puts 0 on the right-hand edge instead.
func _strip_line(mb, mat, line: PackedVector2Array, w: float, z: float, flip := false) -> void:
	var run := 0.0
	for i in line.size() - 1:
		var a := line[i]; var b := line[i + 1]
		var L := a.distance_to(b)
		if L < 1e-3:
			continue
		var t := (b - a) / L
		var n := Vector2(-t.y, t.x) * (w * 0.5)
		var y0 := 1.0 if flip else 0.0
		var y1 := 0.0 if flip else 1.0
		mb.quad(mat, g3(a.x - n.x, a.y - n.y, z), g3(b.x - n.x, b.y - n.y, z), g3(b.x + n.x, b.y + n.y, z), g3(a.x + n.x, a.y + n.y, z), Vector3.UP,
			[Vector2(run, y0), Vector2(run + L, y0), Vector2(run + L, y1), Vector2(run, y1)])
		run += L


func _offset_line(line: PackedVector2Array, off: float) -> PackedVector2Array:
	# a polyline moved sideways (left +), mitred at the joints
	var r := PackedVector2Array()
	var n := line.size()
	for i in n:
		var t0 := (line[i] - line[maxi(0, i - 1)]).normalized() if i > 0 else Vector2.ZERO
		var t1 := (line[mini(n - 1, i + 1)] - line[i]).normalized() if i < n - 1 else Vector2.ZERO
		var t := (t0 + t1).normalized()
		if t == Vector2.ZERO:
			t = t0 if t0 != Vector2.ZERO else t1
		var nn := Vector2(-t.y, t.x)
		var k: float = 1.0 / max(0.5, nn.dot(Vector2(-t1.y, t1.x) if t1 != Vector2.ZERO else Vector2(-t0.y, t0.x)))
		r.append(line[i] + nn * off * k)
	return r


# ------------------------------------------------------------------ footway lookup

func _index_sidewalks() -> void:
	for poly in P["ground"].get("sidewalk", []):
		var rings := []
		for fr in poly["r"]:
			rings.append(W._ring2(fr))
		var lo := Vector2(INF, INF); var hi := -lo
		for v in rings[0]:
			lo = lo.min(v); hi = hi.max(v)
		for cx in range(floori(lo.x / 40.0), floori(hi.x / 40.0) + 1):
			for cy in range(floori(lo.y / 40.0), floori(hi.y / 40.0) + 1):
				var k := Vector2i(cx, cy)
				if not sw_cells.has(k):
					sw_cells[k] = []
				sw_cells[k].append(rings)


func on_footway(p: Vector2) -> bool:
	for rings in sw_cells.get(Vector2i(floori(p.x / 40.0), floori(p.y / 40.0)), []):
		if Geometry2D.is_point_in_polygon(p, rings[0]):
			var hole := false
			for i in range(1, rings.size()):
				if Geometry2D.is_point_in_polygon(p, rings[i]):
					hole = true; break
			if not hole:
				return true
	return false


# ------------------------------------------------------------------ ground

const GROUND_KINDS := ["land", "beach", "rock", "marsh", "seawall", "pier"]


func _index_ground() -> void:
	for kind in GROUND_KINDS:
		for poly in P["ground"].get(kind, []):
			var r: PackedVector2Array = W._ring2(poly["r"][0])
			var lo := Vector2(INF, INF); var hi := -lo
			for v in r:
				lo = lo.min(v); hi = hi.max(v)
			for cx in range(floori(lo.x / 40.0), floori(hi.x / 40.0) + 1):
				for cy in range(floori(lo.y / 40.0), floori(hi.y / 40.0) + 1):
					var k := Vector2i(cx, cy)
					if not gcells.has(k):
						gcells[k] = []
					gcells[k].append(r)


func _on_ground(p: Vector2) -> bool:
	for r in gcells.get(Vector2i(floori(p.x / 40.0), floori(p.y / 40.0)), []):
		if Geometry2D.is_point_in_polygon(p, r):
			return true
	return false


const KIT_PARTS := ["rail", "park_fir", "park_border", "park_lantern", "bench", "signal", "namepost", "newsboxes", "oneway", "noparking", "sign", "shelter", "busstop", "bollard", "fountain", "subway", "post", "meter", "planter",
	"pile", "boat", "cleat", "ferry", "terminal", "drain", "cone", "barrier", "bikerack", "treepit", "tactile",
	"kerbramp", "wirebin", "can", "mailbox", "firealarm", "standpipe", "shed_bay", "shed_end", "shed_cap", "foodcart", "newsstand", "chainlink", "cellardoor", "ventgrate", "utilitycover", "tyre", "pallet", "shopcart", "rubble", "plazaplanter", "granitebench", "sculpt_cube", "sculpt_arc", "weeds_low", "weeds_tall", "grassmat", "mattress", "tyrepile", "slab",
	"medianbed", "mediannose", "cafeset", "treetub", "bikedock", "infokiosk", "steamstack", "bagpile", "splitrail",
	"lawnedge", "headstone_a", "headstone_b", "headstone_c", "headstone_d", "swings", "climber", "springer",
	"boulder_a", "boulder_c", "weedreed", "weeddune", "driftwood", "lifeguard", "groyne", "quayladder", "lifebuoy"]

# ... and those with a lighter copy of their own for farther off (_lighter)
const KIT_LODS := ["medianbed", "mediannose", "cafeset", "treetub", "infokiosk", "bikedock", "shelter", "planter", "plazaplanter", "wirebin", "can", "newsboxes", "bench", "post", "park_border", "park_lantern", "rail", "fountain", "park_fir", "swings", "climber", "boulder_a", "boulder_c", "weedreed", "weeddune", "lifeguard"]


# (low or thin: past FURN_NEAR their shadow is a pixel or less)
const LOW := ["weedreed", "weeddune", "park_border", "medianbed", "rail", "boulder_a", "boulder_c", "lifeguard"]
# (no more than two or three pixels from here on, and scattered one by one: not drawn at all)
const SCATTERED := ["weedreed", "boulder_a", "boulder_c", "lifeguard", "groyne", "swings", "climber"]
const SCATTERED_END := 900.0

const EdgeRoads = preload("res://edge_roads.gd")
var edge                         # which streets are country roads, and what they get when the town reaches them


# THE GROUND, IN FOUR STEPS (world.gd build says which may run beside what). `begin` and `ground_materials` make what is shared
# and drawn with, `index_ground` and `lay_ground` only lists and meshes, so those two may run on a thread of their own;
# `stand_ground` puts them up.
func begin(world) -> void:
	W = world
	# the weather and season globals ground.gdshader reads: atmosphere.gd (step 4) owns and
	# sets them; register any it has not, so the ground compiles without it
	# (chief of staff: global_shader_parameter_get_list is editor-only and stalls; use the shared meta guard)
	if not Engine.has_meta("city_globals"):
		Engine.set_meta("city_globals", true)
		for gname in ["city_wet", "city_snow"]:
			RenderingServer.global_shader_parameter_add(gname, RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	if not Engine.has_meta("city_season_global"):
		Engine.set_meta("city_season_global", true)
		RenderingServer.global_shader_parameter_add("city_season", RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.25)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--season="):   # dev pictures: 0 spring .. 1 bare winter
			RenderingServer.global_shader_parameter_set("city_season", float(a.split("=")[1]))
	P = world.P


func index_ground() -> void:
	_lap("")
	if W.bidx.is_empty(): W._bidx_build()
	_index_sidewalks()
	_index_ground()
	_clean_faces()
	plan = StreetPlan.new(self)
	plan.plan()
	edge = EdgeRoads.new(self)
	_lap("index")


const SAND := Color(1.22, 1.16, 1.04)
func ground_materials() -> void:
	var M := {
		"land": _ground_mat("concrete_floor_02", 5.0, Color(0.76, 0.75, 0.73), 0.25, {"desat": 0.95}),
		"forecourt": _ground_mat("square_concrete_pavers", 7.0, Color(0.58, 0.575, 0.565), 0.25, {"desat": 0.95}),
		"grass": _ground_mat("grass_ground", 3.5, Color(0.44, 0.61, 0.38), 0.35, {"dry": 0.15, "lawn": 1.0}),
		"meadow": _ground_mat("grass_ground", 4.5, Color(0.54, 0.76, 0.56), 0.7, {"dry": 0.2, "lawn": 1.0, "meadow": 1.0}),
		"sand": _ground_mat("coast_sand_01", 4.0, SAND, 0.2, {"desat": 0.5}),
		"wallweed": _ground_mat("seaworn_stone_tiles", 3.0, Color(0.2, 0.24, 0.13), 0.5),
		"trodden": _shader("res://wear.gdshader", {"noise": _noise_tex(0.08, 53), "tone": Color(0.3, 0.25, 0.18), "amount": 0.85, "rough": 0.95, "wheel": 0.0}),
		"plazastone": _ground_mat("granite_tile", 2.4, Color(0.92, 0.9, 0.87), 0.22, {"desat": 0.6, "plaza": 1.0}),
		"shoulder": _ground_mat("gravel_ground_01", 3.1, Color(0.6, 0.58, 0.5), 0.6, {"desat": 0.45}),
		"vacant": _ground_mat("gravel_ground_01", 2.8, Color(0.40, 0.385, 0.35), 0.45, {"weeds": 1.0, "desat": 0.5}),
		"marsh": _ground_mat("grass_ground", 4.0, Color(0.62, 0.7, 0.47), 0.6, {"dry": 0.5, "desat": 0.3}),
		"rock": _ground_mat("seaside_rock", 5.0, Color(1.5, 1.45, 1.36), 0.4, {"desat": 0.6}),
		"asphalt": _ground_mat("asphalt_02", 5.0, Color(0.55, 0.56, 0.58), 0.26, {"road": 1.0, "patch_tex": _noise_tex(0.02, 11)}),
		"avenue": _ground_mat("asphalt_02", 5.0, Color(0.46, 0.475, 0.50), 0.3, {"road": 1.0, "patch_tex": _noise_tex(0.02, 11)}),
		"plazapave": _ground_mat("square_concrete_pavers", 4.0, Color(0.86, 0.83, 0.77), 0.18, {"stain": 1.0, "footway": 1.0, "desat": 0.8}),
		"alley": _ground_mat("asphalt_02", 4.0, Color(0.8, 0.78, 0.75), 0.6, {"road": 1.0, "patch_tex": _noise_tex(0.03, 12)}),
		"sidewalk": _ground_mat("concrete_pavement", 4.5, Color(0.9, 0.89, 0.87), 0.35, {"stain": 1.0, "footway": 1.0, "desat": 0.92}),
		"esplanade": _ground_mat("herringbone_pavement", 2.5, Color(1.0, 0.985, 0.955), 0.25, {"desat": 0.9}),
		"kerb": W._std("granite_tile", 1.2, Color(0.9, 0.9, 0.88), 0.7),
		"gutter": _ground_mat("concrete_floor_02", 2.0, Color(0.5, 0.5, 0.5), 0.3, {"gutter": 1.0, "desat": 0.9}),
		"kerbstone": _ground_mat("granite_tile", 1.2, Color(0.85, 0.86, 0.88), 0.2, {"kerbstone": 1.0, "desat": 0.6}),
		"granite": W._std("granite_tile", 2.0, Color(0.8, 0.78, 0.76), 0.7),
		"seawall": W._std("seaworn_stone_tiles", 3.0, Color(0.75, 0.74, 0.72), 0.8),
		"coping": _ground_mat("cobblestone_large_01", 2.4, Color(0.7, 0.72, 0.76), 0.35, {"desat": 1.0}),
		"deck": W._std("weathered_planks", 2.5, Color(0.9, 0.85, 0.8), 0.85),
		"fascia": W._flat(Color(0.2, 0.16, 0.12), 0.85),
		"white": _shader("res://paint.gdshader", {"paint": Color(0.9, 0.9, 0.87), "noise": _noise_tex(0.08, 61)}),
		"yellow": _shader("res://paint.gdshader", {"paint": Color(0.88, 0.68, 0.16), "noise": _noise_tex(0.08, 61)}),
		"court": _ground_mat("rectangular_paving", 2.6, Color(0.98, 0.95, 0.87), .2, {"footway": 1.0, "desat": 0.85}),
		"path": _ground_mat("gravel_ground_01", 1.7, Color(1.0, 0.97, 0.88), 0.2, {"park_path": 1.0, "desat": 0.85}),
		"soil": _ground_mat("brown_mud_leaves_01", 1.3, Color(0.5, 0.47, 0.42), 0.25, {"desat": 0.5}),
		"playsoft": _ground_mat("asphalt_02", 1.1, Color(0.95, 0.42, 0.26), 0.12, {"desat": 0.9}),
		"grate": W._flat(Color(0.12, 0.12, 0.12), 0.5, 0.7),
		"edging": W._flat(Color(0.16, 0.15, 0.14), 0.5, 0.6),
	}
	# the water look is step 4's (water.gdshader + atmosphere.gd shore foam): one material set, driven by the atmosphere
	water_mat = W._water_mat(0.0)
	M["shallow"] = W._water_mat(1.0)
	# footways pave by district (the generator's district tone): concrete flags, brick,
	# modern pavers, bluestone, warm concrete
	# poured concrete flags (~1.5 m, tooled joints, each its own age) for the plain
	# footways; brick, modern pavers and bluestone keep their textures. Tints stay neutral
	# (a cool tint on the desaturated flags read as a blue-grey band round every block)
	M["walks"] = [_ground_mat("concrete_floor_02", 3.0, Color(0.94, 0.935, 0.915), 0.15, {"stain": 1.0, "footway": 1.0, "desat": 1.0, "flags": 1.0}),
		_ground_mat("brick_floor_02", 1.6, Color(1.3, 1.08, 0.98), 0.3, {"stain": 1.0, "footway": 1.0, "desat": 0.25}),
		_ground_mat("rectangular_paving", 3.0, Color(1.18, 1.18, 1.16), 0.3, {"stain": 1.0, "footway": 1.0, "desat": 0.8}),
		_ground_mat("stone_pavers", 2.6, Color(1.1, 1.12, 1.16), 0.3, {"stain": 1.0, "footway": 1.0, "desat": 0.85}),
		_ground_mat("concrete_floor_02", 3.0, Color(0.98, 0.945, 0.89), 0.15, {"stain": 1.0, "footway": 1.0, "desat": 1.0, "flags": 1.0})]
	# Keep the aerial meadow treatment off residential and office yards.
	M["parklawn"] = M["grass"].duplicate()
	M["parklawn"].set_shader_parameter("park_lawn",1.0)
	if not W.P["ground"].get("pond", []).is_empty():      # (P is being cleaned on the other thread: _clean_faces)
		M["pond"] = W._water_mat(1.0)
		M["pond"].set_shader_parameter("park_pond",true)
	M["snowbank"] = _shader("res://snowbank.gdshader", {"noise": _noise_tex(0.08, 61)})
	M["worn"] = _shader("res://wear.gdshader", {"noise": _noise_tex(0.08, 53), "tone": Color(0.3, 0.24, 0.14), "amount": 0.75, "rough": 0.9})
	M["wheel"] = _shader("res://wear.gdshader", {"noise": _noise_tex(0.05, 51), "tone": Color(0.04, 0.04, 0.045), "amount": 0.16, "rough": 0.45})
	M["oil"] = _shader("res://wear.gdshader", {"noise": _noise_tex(0.05, 51), "tone": Color(0.02, 0.02, 0.02), "amount": 0.14, "rough": 0.3, "wheel": 0.0})
	M["buslane"] = _ground_mat("asphalt_02", 5.0, Color(0.78, 0.2, 0.15), 0.3, {"road": 1.0, "patch_tex": _noise_tex(0.02, 11)})
	M["bikelane"] = _ground_mat("asphalt_02", 5.0, Color(0.28, 0.62, 0.32), 0.3, {"road": 1.0, "patch_tex": _noise_tex(0.02, 11)})
	M["trench"] = _ground_mat("asphalt_02", 3.0, Color(0.55, 0.55, 0.56), 0.4)
	M["pot"] = W._flat(Color(0.05, 0.05, 0.05), 0.9)
	M["street"] = _shader("res://street.gdshader", {"tex_diff": load("res://tex/asphalt_02_diff.jpg"), "tex_nor": load("res://tex/asphalt_02_nor.jpg"), "noise": _noise_tex(0.004, 7), "chipped": _noise_tex(0.08, 61)})
	M["shorerock"] = _ground_mat("seaside_rock", 4.0, Color(0.95, 0.93, 0.88), 0.35, {"desat": 0.5})
	M["shorewet"] = _ground_mat("coast_sand_01", 4.0, SAND, 0.2, {"desat": 0.5, "wetband": 1.0})
	M["wetsand"] = _ground_mat("coast_sand_01", 4.0, Color(0.72, 0.68, 0.61), 0.2, {"desat": 0.75})
	M["quayband"] = W._std("granite_tile", 1.6, Color(0.62, 0.63, 0.65), 0.6)
	M["quaypale"] = W._std("granite_tile", 1.6, Color(1.05, 1.06, 1.08), 0.6)
	PhotoLook.tone_ground(M)
	_M = M


var _laid := []                  # what lay_ground made: the ground's meshes, [the wear's, its middle], the sea's, ponds and streams
func lay_ground() -> void:
	var M := _M
	_lap("")
	var sea = W.mesh_builder()
	var still = W.mesh_builder()      # (of their own: the sea alone is left out of the city's reflection, Layers.WATER)
	# 20 km out: a 4 km sea ended in a pale strip short of the horizon. (In pieces: the new look bends it with the earth, sea_out)
	var cuts := [-20000.0, -14000.0, -9000.0, -4000.0, -1500.0, 1500.0, 4000.0, 9000.0, 14000.0, 20000.0]
	for i in cuts.size() - 1:
		for j in cuts.size() - 1:
			sea.quad(water_mat, g3(cuts[i], cuts[j], -0.7), g3(cuts[i + 1], cuts[j], -0.7), g3(cuts[i + 1], cuts[j + 1], -0.7), g3(cuts[i], cuts[j + 1], -0.7), Vector3.UP)
	var mb = W.mesh_builder()
	mb.tile = GROUND_TILE
	# the generator's "shallows" are not drawn as a raised sheet (its hard edge read as a step
	# in the water): the water's own shore field shades the shelf, and the shore slopes in
	# under the water (_shoreline), so the waterline follows the coast
	W._ground(mb, "land", M["land"], 0.0)
	W._ground(mb, "beach", M["sand"], 0.02)
	W._ground(mb, "marsh", M["marsh"], 0.02)
	W._ground(mb, "rock", M["rock"], 0.03)
	await W.breathe("ground_polys")
	W._ground(mb, "pavement", M["asphalt"], 0.04)
	W._ground(mb, "alley", M["alley"], 0.05)
	# (a block of open land is one meadow, over its lots and what lies between them)
	W._ground(mb, "block", null, 0.0, KERB_H - 0.01, M["kerb"], func(poly): return M["meadow"] if _field(poly) else M["forecourt"])
	await W.breathe("ground_polys")
	W._ground(mb, "paveland", M["asphalt"], 0.01)     # (the shore road, and what shows between the blocks' pieces of road)
	W._ground(mb, "esplanade", M["esplanade"], 0.012)
	W._ground(mb, "apron", M["asphalt"], 0.035)
	for poly in P["ground"].get("sidewalk", []):
		await W.breathe("ground_polys")
		var di := int(poly.get("d", 0)) % 5
		_ground_poly(mb, poly, M["walks"][di], 0.0, KERB_H, M["kerb"], true)
	W._ground(mb, "park", M["parklawn"], 0.0, KERB_H + 0.02, M["granite"])
	W._ground(mb, "median", M["grass"], 0.0, KERB_H + 0.02, M["granite"])
	W._ground(still, "stream", M["shallow"], -0.2)
	# The generator ends walks at pond edges but leaves the lawn continuous
	# beneath the water. Keep the skin between turf (+2 cm) and paths (+4 cm).
	var ponds := [_ponds(M, 0), _ponds(M, 3)]
	W._ground(mb, "seawall", M["coping"], -0.7, 0.5, M["seawall"])
	W._ground(mb, "pier", M["deck"], 0.0, 0.6, M["seawall"])
	_lap("ground_polys")
	await W.breathe("ground_polys")
	await _kerbs(mb, M)
	_lap("kerbs")
	await W.breathe("kerbs")
	var plain = W.mesh_builder()       # (meshes of their own for what the photographic look draws itself: _photo_roads)
	plain.tile = GROUND_TILE
	await _markings(mb, M, plain)
	_lap("markings")
	await W.breathe("markings")
	# the wheel tracks and oil are see-through layers over every lane: their own squares, drawn to WEAR_RANGE
	var wmb = W.mesh_builder()
	wmb.tile = GROUND_TILE
	await _wear(wmb)
	var tracks: Array = wmb.commit_tiles_centred()
	await _lanes(mb, M, plain)
	edge.shoulders(M)
	_lap("wear")
	await W.breathe("wear")
	await _plan_trees()
	_lap("plan_trees")
	await W.breathe("plan_trees")
	# park paths: gravel between steel edging strips, and the lawn worn thin and muddy
	# along both edges where people step off
	_plan_parks()
	for garden in gardens:
		garden.draw(self,mb,M,KERB_H)
	for line in _park_paths():
		var l := _line(line)
		if not _in_park(l[l.size() / 2].lerp(l[l.size() / 2 - 1], 0.5)):
			# the generator's walk along the water, on the promenade's own paving: two courses of pale granite
			for side: float in [-1.0, 1.0]: _dashes(mb, M["quaypale"], l, 0.42, 0.03, 1.0, 0.0, side * 1.3)
			continue
		for j in l.size() - 1:
			if l[j].distance_to(l[j + 1]) > 0.5:
				_strip_uv(mb, M["worn"], l[j], l[j + 1], 0.0, 4.6, KERB_H + 0.03)
		_dashes(mb, M["path"], l, 2.4, KERB_H + 0.04, 1.0, 0.0)
		for side: float in [-1.0, 1.0]:
			_dashes(mb, M["edging"], l, 0.07, KERB_H + 0.055, 1.0, 0.0, side * 1.22)
	_tree_pits(mb, M)
	_lap("tree_pits")
	await W.breathe("tree_pits")
	var docks = W.mesh_builder()       # (of their own: the photographic look has others, _photo_shore)
	_piers(docks, M)
	_lap("piers")
	await W.breathe("piers")
	_shore_park(mb, M)
	_shoreline(mb, M["sand"], M["kerb"], M["wetsand"])
	_shore_life(mb, M)
	_lap("shore_parks_paths")
	await W.breathe("shore_parks_paths")
	_docks = docks.commit()
	_shore = PhotoShore.new(self, P["ground"])
	if _shore_wanted(): _lay_photo_shore()
	# the ground in squares (GROUND_TILE): one mesh for the whole city was drawn whole every frame, on and
	# off screen. The PC benchmark (2026-12-17, Great City, ultra, fly-low): streets off 40.4 -> 59.4 fps,
	# of which trees and furniture ~2 ms; the ground, kerbs, markings and wear the rest.
	_laid = [mb.commit_tiles(), tracks, plain.commit_tiles(), sea.commit(), still.commit(), ponds]
	if PhotoLook.has("tones"): _lay_photo_roads(true)
	_lap("ground_mesh")


func stand_ground() -> void:
	set_process(true)     # the snowbanks are built the first time snow lies (_process)
	plain_roads = Node3D.new()
	add_child(plain_roads)
	for mc in _laid[1]:
		var wmi := MeshInstance3D.new()
		wmi.mesh = mc[0]
		wmi.position = mc[1]
		wmi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		wmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		wmi.visibility_range_end = WEAR_RANGE
		wmi.layers = Layers.SMALL
		plain_roads.add_child(wmi)
		wear_mis.append(wmi)
	var sea := _lie(_laid[3], self)
	sea.layers = Layers.WATER
	ground_mis.append(sea)
	if _laid[4].get_surface_count() > 0:      # (the slips, with the harbour: under the city's probe they were bluer than it)
		var calm := _lie(_laid[4], self)
		calm.layers = Layers.WATER
		ground_mis.append(calm)
	if _laid[5][0].get_surface_count() > 0:
		ground_mis.append(_lie(_laid[5][0], plain_roads))
		round_ponds = _lie(_laid[5][1], self)
		ground_mis.append(round_ponds)
	for m in _laid[0]: ground_mis.append(_lie(m, self))
	for m in _laid[2]: ground_mis.append(_lie(m, plain_roads))
	plain_shore = Node3D.new()
	add_child(plain_shore)
	if _docks.get_surface_count() > 0: ground_mis.append(_lie(_docks, plain_shore))
	_docks = null
	_laid = []
	_photo_roads()
	_photo_shore()


# The ponds and their stone rims. The town's plan gives an outline in some eighteen straight pieces, and from the air one saw each
# of them: the photographic look takes its corners off, `times` over (Chaikin: it still touches the middle of every piece).
var round_ponds: MeshInstance3D
func _ponds(M: Dictionary, times: int) -> ArrayMesh:
	var mb = W.mesh_builder()
	for poly in P["ground"].get("pond", []):
		var rings: Array = poly["r"].map(func(r): return W._ring2(r))
		var all := PackedVector2Array()
		for k in rings.size():
			for i in times if rings.size() == 1 else 0:
				var soft := PackedVector2Array()
				for j in rings[k].size():
					var a: Vector2 = rings[k][j]; var b: Vector2 = rings[k][(j + 1) % rings[k].size()]
					soft.append(a.lerp(b, 0.25)); soft.append(a.lerp(b, 0.75))
				rings[k] = soft
			all.append_array(rings[k])
		var t = poly["t"] if all.size() == poly["r"].reduce(func(n, r): return n + W._ring2(r).size(), 0) else Geometry2D.triangulate_polygon(all)
		for i in range(0, t.size() - 2, 3):
			mb.tri(M["pond"], g3(all[int(t[i])].x, all[int(t[i])].y, KERB_H + 0.03), g3(all[int(t[i + 1])].x, all[int(t[i + 1])].y, KERB_H + 0.03), g3(all[int(t[i + 2])].x, all[int(t[i + 2])].y, KERB_H + 0.03), Vector3.UP)
		for rim in rings:
			for i in rim.size(): _band(mb, M["granite"], rim[i - 1], rim[i], 0.48, KERB_H + 0.07)
	return mb.commit()


func _lie(mesh: Mesh, under: Node) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	under.add_child(mi)
	return mi


# THE PHOTOGRAPHIC LOOK'S CARRIAGEWAYS (photo_streets.gd): laid the first time it is on, with the town where it is on already,
# else at the switch (once; 0.55 s in the Great City on the cloud machine. On a thread it would read the edge roads while the
# town grows); from then on the one set shows or the other.
const PhotoStreets := preload("res://photo_streets.gd")
var _roads = null                # photo_streets.gd, once it has laid them
var _sheets: Array = []          # its meshes, not stood up yet
var _photo_shown := false

# For the moving cars (traffic.gd): where they stop, behind the crossings painted here and in this look behind those it adds
# too; and the kerbs and parked cars that only this look knows. (Every car, also in a row the plain look has: the moving cars
# part a street where a side street meets it, and ask each part for a parked car of its own.)
#   They ask once, as the town is built: after a switch in play they keep the stop lines and parked rows they know until it is
# loaded again, and a few wait on a crosswalk. Laying them out anew would stop the picture for the sake of a rare moment.
func stop_walks() -> Array: return crossings + _roads.added if _photo_shown and _roads != null else crossings
func more_kerbs() -> Array: return _roads.kerbs if _photo_shown and _roads != null else []
func more_cars() -> Array:
	var out := []
	for rows: Dictionary in [_spare, _more_rows] if _photo_shown else []:
		for kind in rows:
			for cell in rows[kind]:
				for x in rows[kind][cell]: out.append([kind, x[0]])
	return out


# `new_town`: it is going up now, and the moving cars have not asked yet
func _lay_photo_roads(new_town := false) -> void:
	var roads = PhotoStreets.new(self)
	roads.full = new_town and _opens()
	roads.plan()
	var mb = W.mesh_builder()
	mb.tile = GROUND_TILE
	roads.lay(mb, _M)
	_sheets = mb.commit_tiles()
	_roads = roads
	print("PHOTO STREETS ", roads.summary())


func _photo_roads() -> void:
	var on := PhotoLook.has("tones")
	if on and photo_mis.is_empty():
		if _sheets.is_empty(): _lay_photo_roads()
		for m in _sheets: photo_mis.append(_lie(m, self))
		_sheets = []
	_photo_shown = on
	for mi in photo_mis: mi.visible = on
	plain_roads.visible = not on or photo_mis.is_empty()
	if round_ponds != null: round_ponds.visible = not plain_roads.visible
	# and the paving of the walks, the kerbs and the asphalt no street uses
	var by: Shader = load("res://paving.gdshader" if on else "res://ground.gdshader")
	for k in [["asphalt", 4.0], ["alley", 4.0], ["kerbstone", 3.0]]: _pave(_M[k[0]], by, k[1])
	for i in _M.walks.size(): _pave(_M.walks[i], by, [0.0, 1.0, 0.0, 2.0, 0.0][i])
	# (the third footway's long pavers read as planks: poured concrete for it too. Of the squares that lie between a footway and the
	# houses only a strip half a metre wide shows, a joint a metre, a ladder along every wall: cast concrete for that)
	for k in [[_M.walks[2], "rectangular_paving", 3.0, "concrete_floor_02"], [_M.forecourt, "square_concrete_pavers", 7.0, "concrete_wall_008"]]:
		for t in ["diff", "nor", "arm"]: k[0].set_shader_parameter("tex_" + t, load("res://tex/%s_%s.jpg" % [k[3] if on else k[1], t]))
		k[0].set_shader_parameter("tex_m", 3.0 if on else k[2])
	# (the upright faces of kerbs and planted edges: granite gives back a quarter of the light, their photograph of slate a 13th)
	_M.kerb.set_shader_parameter("tint", Color(1.42, 1.41, 1.38) if on else Color(0.9, 0.9, 0.88))
	_M.granite.set_shader_parameter("tint", Color(1.36, 1.34, 1.31) if on else Color(0.8, 0.78, 0.76))
	for k in ["kerb", "granite"]: _M[k].set_shader_parameter("photo_tint", Vector3.ONE)      # (not once more by kit.gdshader)
	if not _car_lots.is_empty(): _show_cars()


# THE PHOTOGRAPHIC LOOK'S SHORE AND DOCKS (photo_shore.gd), from High up: laid like its roads, the first time they show. Low and
# Medium keep the plain look's, which cost less.
const PhotoShore := preload("res://photo_shore.gd")
var _shore = null                # photo_shore.gd
var _docks: Mesh                 # the plain look's, until they stand
var _shore_shown := false
var _plain_things := {}          # what stands on the plain look's docks and beaches, as xf has the rest
var _shore_things := {}          # the same of the photographic look's
var _kit_stands := false         # the kit's pieces are up (_commit)

func _shore_wanted() -> bool: return PhotoLook.has("shore") and PhotoLook.has("tones") and not PhotoLook.lean


func _lay_photo_shore() -> void:
	_shore.plan()
	_shore.docks(piers)
	_shore.lay()


func _photo_shore() -> void:
	_shore_shown = _shore_wanted()
	if _shore_shown and photo_shore == null:
		if _shore.built == null: _lay_photo_shore()
		photo_shore = Node3D.new()
		add_child(photo_shore)
		for m in _shore.meshes + [_shore.built]: photo_mis.append(_lie(m, photo_shore))
		photo_mis[-1].cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		_shore.meshes = []
		if _kit_stands: _dress_shore()
	if photo_shore != null: photo_shore.visible = _shore_shown
	if plain_shore.visible == _shore_shown and _kit_stands: _plain_in(not _shore_shown)
	plain_shore.visible = not _shore_shown
	_shore.tell_sea(W.water_mats, _shore_shown)


# what grows, lies and stands on them
func _dress_shore() -> void:
	var others: int = W.props.size()
	_into = {}
	for it in _shore.things: _put(it[0], g3(it[1].x, it[1].y, it[5]), it[2], it[3], it[4])
	var things: Dictionary = _into
	_into = null
	_shore.things = []
	_shore_things = things
	for kind in things: _stand(kind, things[kind], photo_shore)
	_reach_as(others)
	for n in _far_shades(things): n.reparent(photo_shore)


# Those who ask what stands where (hero.gd, car_walls.gd) are told of the docks and beaches that show: the plain look's are in xf
# then, the photographic look's here.
func shore_xf() -> Dictionary: return _shore_things if _shore_shown else {}
func _plain_in(on: bool) -> void:
	for kind in _plain_things:
		for cell in _plain_things[kind]:
			var all: Array = xf.get_or_add(kind, {}).get_or_add(cell, [])
			for it in _plain_things[kind][cell]:
				if on: all.append(it)
				else: all.erase(it)


func _pave(mat: ShaderMaterial, by: Shader, kind: float) -> void:
	if mat.shader == by: return
	mat.shader = by
	mat.set_shader_parameter("kind", kind)


func _field(poly: Dictionary) -> bool:
	return not plan.thin.is_empty() and plan.thin_at(W._centroid(W._ring2(poly["r"][0])))


# THE SHORE PARK. The promenade is one band of paving all round the town, 12 to 25 m wide inside its rail. Lawns with trees lie
# along its town side where the town is built, broken where people cross; where it thins out the meadow runs down to the walk.
var shore_items: Array = []      # [kind, where, yaw, colour, size]
var beach_items: Array = []      # the same on beach, rock and marsh: the photographic look has its own there
func _shore_park(mb, M: Dictionary) -> void:
	var walls := []
	for poly in P["ground"].get("seawall", []): walls.append(W._ring2(poly["r"][0]))
	var in_wall := func(q: Vector2) -> bool: return walls.any(func(r): return Geometry2D.is_point_in_polygon(q, r))
	for poly in P["ground"].get("esplanade", []):
		if poly["r"].size() < 2: continue
		var town: PackedVector2Array = W._ccw(W._ring2(poly["r"][1]))
		var outer: PackedVector2Array = W._ring2(poly["r"][0])
		# as far as the rail: how wide the walk is
		var wide := INF
		var rails: Array = P["points"].get("rail", [])
		for i in range(0, rails.size(), maxi(1, rails.size() / 40)):
			var q := Vector2(rails[i][0], rails[i][1])
			var d := INF
			for k in town.size(): d = minf(d, q.distance_to(Geometry2D.get_closest_point_to_segment(q, town[k - 1], town[k])))
			wide = minf(wide, d)
		if wide == INF:
			for q in town:
				for k in outer.size(): wide = minf(wide, q.distance_to(Geometry2D.get_closest_point_to_segment(q, outer[k - 1], outer[k])) * 0.5)
		if wide < 7.0: continue
		var ring := town.duplicate()
		ring.append(town[0])
		# every 4 m along the ring: the point, the way out to the water
		var at := []
		for i in ring.size() - 1:
			var a := ring[i]; var b := ring[i + 1]
			var n := maxi(1, roundi(a.distance_to(b) / 4.0))
			var o := Vector2((b - a).y, -(b - a).x).normalized()
			var o0 := (o + _way_out(ring, i - 1)).normalized(); var o1 := (o + _way_out(ring, i + 1)).normalized()
			for k in n:
				var f := float(k) / n
				at.append([a.lerp(b, f), o0.lerp(o1, f).normalized() / maxf(0.7, o0.lerp(o1, f).normalized().dot(o))])
		var i := 0
		while i < at.size() - 4:
			var wild: bool = plan.openness(at[i][0]) >= 0.4
			var n := mini(at.size() - 1 - i, (18 if wild else 9) + int(7.0 * hsh(at[i][0].x, at[i][0].y, 351)))
			var d0 := 0.9
			var d1 := wide * (0.72 if wild else 0.56)
			for k in n:
				var p: Array = at[i + k]; var q: Array = at[i + k + 1]
				# round at both ends
				var e0 := minf(1.0, minf(k, n - k) / 1.5); var e1 := minf(1.0, minf(k + 1, n - k - 1) / 1.5)
				var mid := (d0 + d1) * 0.5
				var h0 := (d1 - d0) * 0.5 * sqrt(1.0 - (1.0 - e0) * (1.0 - e0)); var h1 := (d1 - d0) * 0.5 * sqrt(1.0 - (1.0 - e1) * (1.0 - e1))
				var u0: Vector2 = p[0] + p[1] * (mid - h0); var u1: Vector2 = q[0] + q[1] * (mid - h1)
				var v0: Vector2 = p[0] + p[1] * (mid + h0); var v1: Vector2 = q[0] + q[1] * (mid + h1)
				if in_wall.call(v0) or in_wall.call(v1): continue
				_quad_up(mb, M["meadow"] if wild else M["grass"], u0, u1, v1, v0, 0.075)
				for e in [[u0, u1], [v0, v1]]:
					if e[0].distance_to(e[1]) > 0.1: _band(mb, M["granite"] if not wild else M["edging"], e[0], e[1], 0.3 if not wild else 0.1, 0.08)
				_shore_plants(p[0], p[1], mid, h0, wild, k)
			i += n + (1 if wild else 2)


func _way_out(ring: PackedVector2Array, i: int) -> Vector2:
	var n := ring.size() - 1
	var e := ring[posmod(i, n) + 1] - ring[posmod(i, n)]
	return Vector2(e.y, -e.x).normalized()


func _shore_plants(p: Vector2, o: Vector2, mid: float, half: float, wild: bool, k: int) -> void:
	if half < 1.6: return
	var h := hsh(p.x, p.y, 352)
	if wild:
		var copse := _drift(p, 38.0)
		for j in 2:
			var g := hsh(p.x + j * 3.1, p.y, 353)
			var q := p + o * (mid + (g * 2.0 - 1.0) * (half - 1.0)) + o.orthogonal() * (hsh(p.y, p.x + j, 354) - 0.5) * 3.0
			if copse > 0.56 and j == 0 and h < 0.62:
				shore_items.append([["tree_locust_y", "tree_plane_y", "tree_pear_y"][int(g * 2.99)], q, g * TAU, Color(0.95 + 0.1 * g, 1.0, 0.8), 0.85 + 0.4 * h])
			elif g < 0.5:
				shore_items.append(["weeddune", q, g * 90.0, Color(0.15 + 0.06 * g, 0.2 + 0.05 * h, 0.08), 1.1 + 0.9 * h])
			else:
				shore_items.append(["weeddune", q, g * 9.0, Color(0.2, 0.225, 0.1), 1.0 + 0.7 * h])
	elif k % 3 == 1:
		var q := p + o * (mid + (0.35 if k % 2 == 0 else -0.35) * half)
		shore_items.append(["tree_locust_y" if h < 0.45 else ("tree_plane" if h < 0.72 else "tree_locust"), q, h * 40.0, Color(0.95 + 0.1 * h, 1.0, 0.9), 0.85 + 0.2 * h])
	elif k % 6 == 3:
		var q := p + o * (mid + half + 0.9)
		shore_items.append(["bench", q, _yaw_of(o) - PI * 0.5, Color.WHITE, 1.0])


# WHAT GROWS AND LIES ALONG THE WATER. The generator lays the shore in pieces some 30 m long, each four corners: the first two at the
# water, the others inland. Rock gets boulders, heaped at the waterline and thinning inland; marsh gets reeds, standing in the water's
# edge, with tussocks behind; a beach its dune grass, a line of wrack, driftwood, groynes and now and then a lifeguard's chair;
# the sea wall weed below the tide line, ladders and ring buoys.
func _shore_life(mb, M: Dictionary) -> void:
	var pieces := []           # [kind, corners]
	for kind: String in ["beach", "rock", "marsh"]:
		for poly in P["ground"].get(kind, []):
			var r: PackedVector2Array = W._ring2(poly["r"][0])
			if r.size() == 4: pieces.append([kind, r])
	var walks := shore_items
	shore_items = beach_items
	for kind: String in ["beach", "rock", "marsh"]:
		var mat = M[{"beach": "sand", "rock": "rock", "marsh": "marsh"}[kind]]
		var under = M[{"beach": "wetsand", "rock": "shorerock", "marsh": "marsh"}[kind]]
		var z: float = 0.02 if kind != "rock" else 0.03
		for k in pieces.size():
			if pieces[k][0] != kind: continue
			var r: PackedVector2Array = pieces[k][1]
			# (where the shore bends, two pieces leave a wedge open between them, at the water or inland: sea or paving showed through)
			for other in pieces:
				var next: PackedVector2Array = other[1]
				if next == r or r[1].distance_to(next[0]) > 9.0 or r[2].distance_to(next[3]) > 12.0: continue
				var outer := (r[1] + next[0]) * 0.5; var inner := (r[2] + next[3]) * 0.5
				_quad_up(mb, mat, r[1], next[0], next[3], next[3], z)
				_quad_up(mb, mat, r[1], next[3], r[2], r[2], z)
				var way := inner.direction_to(outer)
				if r[1].distance_to(next[0]) > 0.6: mb.quad(under, g3(r[1].x, r[1].y, z), g3(next[0].x, next[0].y, z), g3(next[0].x + way.x * 4.0, next[0].y + way.y * 4.0, -1.2), g3(r[1].x + way.x * 4.0, r[1].y + way.y * 4.0, -1.2), Vector3(way.x, 3.5, -way.y).normalized())
				if kind == "beach":
					var i0 := r[1].move_toward(r[2], 7.0); var i1 := next[0].move_toward(next[3], 7.0)
					mb.quad(M["shorewet"], g3(r[1].x, r[1].y, 0.03), g3(next[0].x, next[0].y, 0.03), g3(i1.x, i1.y, 0.03), g3(i0.x, i0.y, 0.03), Vector3.UP, [Vector2(0, 0), Vector2(0, 1), Vector2(1, 1), Vector2(1, 0)])
			var a := r[0]; var b := r[1]
			var t := a.direction_to(b)
			var o := t.orthogonal()
			if o.dot(a - r[3]) < 0.0: o = -o
			var long := a.distance_to(b)
			var deep := absf((a - r[3]).dot(o))
			if _on_ground((a + b) * 0.5 + o * 1.5): continue
			match kind:
				"rock": _rocks(a, t, o, long, deep)
				"marsh": _reeds(a, t, o, long, deep)
				"beach": _beach(mb, M, a, t, o, long, deep, k)
	shore_items = walks
	var run := 0.0
	for e in _sea_edges:
		var a: Vector2 = e[0]; var b: Vector2 = e[1]; var o: Vector2 = e[2]
		var long := a.distance_to(b)
		if long < 2.0: continue
		var f := o * 0.03
		mb.quad(M["wallweed"], g3(a.x + f.x, a.y + f.y, -0.75), g3(b.x + f.x, b.y + f.y, -0.75), g3(b.x + f.x, b.y + f.y, -0.3), g3(a.x + f.x, a.y + f.y, -0.3), Vector3(o.x, 0, -o.y))
		var s := 20.0 - run
		while s < long - 1.5:
			if s > 1.5:
				var q := a.lerp(b, s / long)
				if not piers.any(func(pr): return q.distance_to(pr[0]) < 9.0):
					var yaw := _yaw_of(o) - PI * 0.5
					shore_items.append(["quayladder", q, yaw, Color.WHITE, 1.0, 0.53])
					var p := q + a.direction_to(b) * 1.3 - o * 1.1
					shore_items.append(["lifebuoy", p, yaw, Color.WHITE, 1.0, 0.5])
			s += 46.0
		run = fposmod(run + long, 46.0)


func _rocks(a: Vector2, t: Vector2, o: Vector2, long: float, deep: float) -> void:
	var s := 0.4
	while s < long:
		var inland := -2.0
		while inland < deep - 3.0:
			var h := hsh(a.x + s * 3.1, a.y + inland * 5.7, 381)
			# thick at the water, a few far up, and heaped here and there along it
			var thick := (1.0 - smoothstep(1.0, 9.0, inland)) * 0.95 + 0.07
			if h < thick * (0.45 + 0.9 * _drift(a + t * s, 9.0)):
				var g := hsh(a.y + s, a.x - inland, 382)
				var size := lerpf(0.45, 2.1, g * g) * (1.0 if inland < 5.0 else 0.65)
				var p := a + t * (s + g - 0.5) - o * (inland + (h - 0.4) * 1.6)
				shore_items.append(["boulder_a" if hsh(s, inland + a.x, 383) < 0.62 else "boulder_c", p, g * 40.0, Color.WHITE, size, -0.05 * size - (0.62 if inland < -0.6 else (0.1 if inland < 1.0 else 0.0))])
			elif inland > 6.0 and h > 0.955:
				shore_items.append(["weeddune", a + t * s - o * inland, h * 90.0, Color(0.19, 0.21, 0.1), 0.9 + 0.7 * h, 0.03])
			inland += 1.75
		s += 1.75


func _reeds(a: Vector2, t: Vector2, o: Vector2, long: float, deep: float) -> void:
	var s := 0.3
	while s < long:
		var inland := -1.6
		while inland < deep - 2.0:
			var p := a + t * s - o * inland
			var h := hsh(p.x * 1.7, p.y * 2.3, 384)
			var g := hsh(p.y, p.x, 385)
			var q := p + Vector2(h - 0.5, g - 0.5) * 1.3
			var bed := _drift(p, 11.0) - 0.055 * maxf(0.0, inland - 3.0)      # beds of reeds from the water in, with open mud between
			if bed > (0.27 if inland > 3.0 else 0.17) and h < (0.8 if inland > 3.0 else 0.95):
				shore_items.append(["weedreed", q, h * 60.0, Color(0.17 + 0.06 * g, 0.2 + 0.04 * h, 0.085), 0.8 + 0.45 * g, -0.12 if inland < 0.0 else 0.0])
			elif h < 0.12 and inland > 1.0:
				shore_items.append(["weeddune", q, g * 60.0, Color(0.19, 0.21, 0.085), 0.8 + 0.6 * g, 0.0])
			inland += 1.7
		s += 1.7


func _beach(mb, M: Dictionary, a: Vector2, t: Vector2, o: Vector2, long: float, deep: float, k: int) -> void:
	# grass where the sand meets the walk, in drifts, thinning toward the water
	var s := 0.3
	while s < long:
		var up := 0.8
		while up < 6.0:
			var p := a + t * (s + 1.5 * (hsh(a.x + s, up, 390) - 0.5)) - o * (deep - up - 0.9 * hsh(a.y + s, up, 391))
			var h := hsh(p.x * 1.3, p.y * 2.9, 386)
			if h < (_drift(p, 13.0) - 0.3 - up * 0.075) * 1.7:
				shore_items.append(["weeddune", p, h * 90.0, Color(0.22, 0.235, 0.115), 0.6 + 1.0 * hsh(p.y, p.x, 387), 0.02])
			up += 0.95
		s += 0.95
	# the wrack the last tide left
	var was := Vector2.INF
	for i in int(long / 1.5) + 1:
		var q := a + t * minf(i * 1.5, long) - o * (3.6 + 1.3 * _drift(a + t * i * 1.5, 5.0))
		if was != Vector2.INF: _strip_uv(mb, M["trodden"], was, q, 0.0, 0.5 + 0.8 * _drift(q, 3.0), 0.045)
		was = q
	for j in 2:
		var h := hsh(a.x, a.y, 388 + j)
		if h < 0.4: shore_items.append(["driftwood", a + t * long * (0.2 + 1.5 * h) - o * (4.5 + 3.0 * h), h * 50.0, Color.WHITE, 0.6 + 1.1 * h, 0.0])
		elif h > 0.7: shore_items.append(["boulder_c", a + t * long * h - o * (3.0 - 4.0 * j), h * 80.0, Color.WHITE, 0.5 + h * 0.6, -0.12 - 0.5 * j])
	if k % 3 == 1:
		# (its steps to the water)
		shore_items.append(["lifeguard", a + t * long * 0.5 - o * 6.5, _yaw_of(-o) - PI * 0.5, Color.WHITE, 1.0, 0.02])
	if k % 2 == 0:
		for j in 7: shore_items.append(["groyne", a + t * 1.2 + o * (-6.0 + j * 2.4), _yaw_of(o), Color.WHITE, 1.0, 0.18 - 0.13 * j])


# a slow drift over the ground, 0 to 1: trees gather where it is high, across lot lines
func _drift(p: Vector2, m: float) -> float:
	var q := p / m
	var i := q.floor(); var f := q - i
	f = f * f * (Vector2(3, 3) - 2.0 * f)
	return lerpf(lerpf(hsh(i.x, i.y, 361), hsh(i.x + 1, i.y, 361), f.x), lerpf(hsh(i.x, i.y + 1, 361), hsh(i.x + 1, i.y + 1, 361), f.x), f.y)


# The park paths, less the fan the generator lays into a hub (a fountain, a square's middle):
# from many neighbouring points on the ring to the one centre the strips overlapped into a
# wedge. At a point three or more paths end at, keep only paths at least 25 degrees apart.
func _park_paths() -> Array:
	var lines: Array = P["lines"].get("parkpath", [])
	var ends := {}
	for l in lines:
		for q in [l[0], l[-1]]:
			var k := "%d,%d" % [roundi(q[0] * 2.0), roundi(q[1] * 2.0)]
			ends[k] = ends.get(k, 0) + 1
	var kept_dirs := {}
	var out := []
	for l in lines:
		if l.size() == 2 and _in_garden(Vector2(l[0][0],l[0][1]).lerp(Vector2(l[1][0],l[1][1]),.5)):
			continue
		var keep := true
		for e in [[l[0], l[1]], [l[-1], l[-2]]]:
			var k := "%d,%d" % [roundi(e[0][0] * 2.0), roundi(e[0][1] * 2.0)]
			if ends.get(k, 0) < 3:
				continue
			var d := Vector2(e[1][0] - e[0][0], e[1][1] - e[0][1]).normalized()
			for kd in kept_dirs.get(k, []):
				if d.dot(kd) > 0.906:
					keep = false
			if keep:
				if not kept_dirs.has(k):
					kept_dirs[k] = []
				kept_dirs[k].append(d)
		if keep:
			out.append(l)
	return out


# One ground polygon (world.gd _ground draws a whole kind with one material): its top, and
# with z1 its walls (the kerb face).
func _ground_poly(mb, poly: Dictionary, mat, z: float, z1: float, wall, aligned := false) -> void:
	var rings: Array = []
	var pts := PackedVector3Array()
	var owner := []          # per point: [ring, local index]
	for ri in poly["r"].size():
		var r: PackedVector2Array = W._ring2(poly["r"][ri])
		rings.append(r)
		for li in r.size():
			pts.append(g3(r[li].x, r[li].y, z1))
			owner.append([ri, li])
	var t: Array = poly["t"]
	# (for paving.gdshader: how far round the block each corner of its kerb is, so that the flags run on from edge to edge)
	var kerb: PackedVector2Array = rings[0]
	var round_ := PackedFloat32Array([0.0])
	if aligned:
		for i in kerb.size(): round_.append(round_[i] + kerb[i].distance_to(kerb[(i + 1) % kerb.size()]))
	for k in range(0, t.size() - 2, 3):
		var i0 := int(t[k]); var i1 := int(t[k + 1]); var i2 := int(t[k + 2])
		if not aligned:
			mb.tri(mat, pts[i0], pts[i1], pts[i2], Vector3.UP)
			continue
		# UVs in metres squared to the street: along and across the nearest ring edge (the
		# kerb's, or the block's), from that edge's start, so the flags' joints run true
		var pick := i0
		for i in [i0, i1, i2]:
			if owner[i][0] == 0:
				pick = i; break
		var r: PackedVector2Array = rings[owner[pick][0]]
		var li: int = owner[pick][1]
		var o := r[li]
		var d := (r[(li + 1) % r.size()] - o).normalized()
		var uv := func(p: Vector3) -> Vector2:
			var q := Vector2(p.x, -p.z) - o
			return Vector2(q.dot(d), q.dot(Vector2(-d.y, d.x)))
		# For paving.gdshader, by the edge of the kerb nearest to this triangle: UV2 metres round the block and in from the kerb,
		# the colour how wide the footway is here (sixteenths of a metre a step) and the block's own number.
		var mid := (pts[i0] + pts[i1] + pts[i2]) / 3.0
		var m := Vector2(mid.x, -mid.z)
		var best := INF
		var at := 0
		var near := []
		for i in [i0, i1, i2]:
			if owner[i][0] == 0: near.append_array([owner[i][1], posmod(owner[i][1] - 1, kerb.size())])
		for all in 2:      # (the edges at its own corners; the whole kerb where those are far off)
			for e: int in (near if all == 0 else range(kerb.size())):
				var off := m.distance_squared_to(Geometry2D.get_closest_point_to_segment(m, kerb[e], kerb[(e + 1) % kerb.size()]))
				if off < best:
					best = off
					at = e
			if best < 12.0: break
		var way := (kerb[(at + 1) % kerb.size()] - kerb[at]).normalized()
		var on := func(p: Vector3) -> Vector2:
			var q := Vector2(p.x, -p.z) - kerb[at]
			return Vector2(round_[at] + q.dot(way), absf(way.cross(q)))
		var a0: Vector2 = on.call(pts[i0]); var a1: Vector2 = on.call(pts[i1]); var a2: Vector2 = on.call(pts[i2])
		mb.tri(mat, pts[i0], pts[i1], pts[i2], Vector3.UP, uv.call(pts[i0]), uv.call(pts[i1]), uv.call(pts[i2]), a0,
			Color(maxf(a0.y, maxf(a1.y, a2.y)) / 16.0, hsh(kerb[0].x, kerb[0].y, 411), 0.0), a1, a2)
	for r in rings:
		for i in r.size():
			var p: Vector2 = r[i]; var q: Vector2 = r[(i + 1) % r.size()]
			var e := q - p
			if e.length() < 1e-3:
				continue
			mb.quad(wall, g3(p.x, p.y, z), g3(q.x, q.y, z), g3(q.x, q.y, z1), g3(p.x, p.y, z1), Vector3(e.y, 0, e.x).normalized())


# Snowbanks: a mound along every kerb, ploughed up from the road, drawn by snowbank.gdshader
# (risen and white with city_snow, flat and hidden without). One mesh, built with the kerbs.
var _banks: Array = []           # [gutter line, side]: where the plough leaves its banks
var _bank_built := false
var _bank_task := -1             # the worker drawing them up
var _bank_mesh: ArrayMesh
var _atmo = null                 # atmosphere.gd (step 4): its _snow is what city_snow is set to
var _atmo_looked := false
var _snow_poll := 0.0

func _snowbank(_stone: PackedVector2Array, gut: PackedVector2Array, s: float) -> void:
	_banks.append([gut, s])


const LongFrames := preload("res://long_frames.gd")
const Layers := preload("res://layers.gd")

func _process(delta: float) -> void:
	var t := Time.get_ticks_usec()
	_frame_work(delta)
	LongFrames.add("streets", t)


func _frame_work(dt: float) -> void:
	# (a frame after the roads, which are laid only while photo_mis is empty)
	if _shore_wanted() != _shore_shown and plain_shore != null and PhotoLook.has("tones") == _photo_shown: _photo_shore()
	if PhotoLook.has("tones") != _photo_shown: _photo_roads()
	if _opens() != _open_shown: _reopen()
	if not _machines_due.is_empty(): _stand_machines()
	if not _vac_queue.is_empty():
		_dress_vacant_some()
	elif not LongFrames.landing("streets") and LongFrames.turn(1, not W.cells_due.is_empty()):
		if not _dress_due.is_empty(): _dress_some(8000 if _reopened else 2000)
		elif edge != null and not edge.idle(): edge.work(2000)
		elif not yard_dirty.is_empty(): _flush_yards(2000)
	if _bank_task >= 0 and WorkerThreadPool.is_task_completed(_bank_task):
		_banks_done()
	if _atmo != null:
		var look := 0 if not PhotoLook.has("tones") else 1 if PhotoLook.lean or not _atmo._fine_shadows() else 2
		if look != _tree_look: _trees_wear(look)
	_snow_poll -= dt
	if _bank_built or _snow_poll > 0.0:
		return
	_snow_poll = 0.5
	if not _atmo_looked:
		_atmo_looked = true
		_atmo = _find_atmo(get_tree().root)
	if _atmo != null and float(_atmo.get("_snow")) >= 0.15:
		_build_banks()


func _find_atmo(n: Node):
	if n.get_script() != null and n.get_script().resource_path.ends_with("atmosphere.gd"):
		return n
	for c in n.get_children():
		var r = _find_atmo(c)
		if r != null:
			return r
	return null


# The ploughed snow along the kerbs, built the first time snow lies: a strip 1.3 m across
# the gutter in five rows and a sample every 2.5 m along, so snowbank.gdshader can raise it
# into a lumpy ridge 0.4-0.8 m high against the kerb, dirty grey on its road side.
# On a worker (it took a third of a second in a big town at the first snow): it reads only the banks' lines and the
# ramps, both laid once as the town is built.
func _build_banks() -> void:
	_bank_built = true
	_bank_task = WorkerThreadPool.add_task(_plan_banks.bind(xf.get("kerbramp", {}).duplicate()), true, "the snowbanks")


func _banks_done() -> void:
	WorkerThreadPool.wait_for_task_completion(_bank_task)
	_bank_task = -1
	if _bank_mesh == null:
		return
	_bank_mesh.surface_set_material(0, _M["snowbank"])
	var mi := MeshInstance3D.new()
	mi.mesh = _bank_mesh
	mi.extra_cull_margin = 1.0
	add_child(mi)


func _exit_tree() -> void:
	if plan != null and plan.net != null:      # (no traffic was built on it)
		plan.net.free()
		plan.net = null
	if _bank_task >= 0:
		WorkerThreadPool.wait_for_task_completion(_bank_task)
		_bank_task = -1


func _plan_banks(kerbramps: Dictionary) -> void:
	var rows := [-1.0, -0.62, -0.28, 0.02, 0.3]       # metres from the gutter line, + toward the kerb
	var vs := PackedVector3Array(); var uvs := PackedVector2Array(); var nrms := PackedVector3Array()
	var idx := PackedInt32Array()
	# the crossings' kerb ramps are dug out: the banks break 2.2 m either side of each
	var ramps := {}
	for cell in kerbramps:
		for it in kerbramps[cell]:
			var o: Vector3 = it[0].origin
			var k := Vector2i(floori(o.x / 10.0), floori(-o.z / 10.0))
			if not ramps.has(k):
				ramps[k] = []
			ramps[k].append(Vector2(o.x, -o.z))
	for bk in _banks:
		var gut: PackedVector2Array = bk[0]; var side: float = bk[1]
		var samples := []                            # [point, tangent, run]
		var run := 0.0
		for i in gut.size() - 1:
			var a := gut[i]; var b := gut[i + 1]
			var L := a.distance_to(b)
			if L < 0.2:
				continue
			var t := (b - a) / L
			var k := maxi(1, ceili(L / 2.5))
			for j in k + (1 if i == gut.size() - 2 else 0):
				samples.append([a + t * (L * j / k), t, run + L * j / k])
			run += L
		if samples.size() < 2:
			continue
		var base := vs.size()
		var dug := []
		for sm in samples:
			var p0: Vector2 = sm[0]
			var near := false
			for r in ramps.get(Vector2i(floori(p0.x / 10.0), floori(p0.y / 10.0)), []):
				if (r as Vector2).distance_to(p0) < 2.2:
					near = true
			dug.append(near)
		for sm in samples:
			var t: Vector2 = sm[1]
			var n := Vector2(-t.y, t.x) * side
			for r in rows.size():
				var p: Vector2 = sm[0] + n * rows[r]
				vs.append(g3(p.x, p.y, 0.05))
				uvs.append(Vector2(sm[2], (rows[r] - rows[0]) / (rows[-1] - rows[0])))
				nrms.append(Vector3.UP)
		var nr := rows.size()
		for j in samples.size() - 1:
			if dug[j] or dug[j + 1]:
				continue
			for r in nr - 1:
				var i0 := base + j * nr + r; var i1 := i0 + nr
				# wound to face up whichever side the kerb is on
				if side > 0.0:
					idx.append_array([i0, i1, i0 + 1, i1, i1 + 1, i0 + 1])
				else:
					idx.append_array([i0, i0 + 1, i1, i1, i0 + 1, i1 + 1])
	if idx.is_empty():
		return
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = vs; arr[Mesh.ARRAY_TEX_UV] = uvs; arr[Mesh.ARRAY_NORMAL] = nrms
	arr[Mesh.ARRAY_INDEX] = idx
	var am := ArrayMesh.new()
	am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	_bank_mesh = am


# The kerb: a granite edge stone along every kerb line (lighter, 0.3 m, a hair proud of
# the footway) and a concrete gutter band on the road side. The footway's own walls are
# the kerb face (_ground draws them).
func _kerbs(mb, M: Dictionary) -> void:
	for line in P["lines"].get("curb", []):
		await W.breathe("kerbs")
		var l := _line(line)
		if l.size() < 2:
			continue
		# which side is the footway? test the middle of the longest segment
		var best := 0; var bl := 0.0
		for i in l.size() - 1:
			var d := l[i].distance_to(l[i + 1])
			if d > bl:
				bl = d; best = i
		var t := (l[best + 1] - l[best]).normalized()
		var m := (l[best] + l[best + 1]) * 0.5
		var left := Vector2(-t.y, t.x)
		var s := 1.0 if on_footway(m + left * 0.6) else -1.0
		var stone := _offset_line(l, s * 0.15)
		var gut := _offset_line(l, -s * 0.25)
		# UV.y: the kerb stone 0 at its road edge, the gutter 1 at the kerb (the footway lies
		# on the left of the line when s > 0)
		_strip_line(mb, M["kerbstone"], stone, 0.3, KERB_H + 0.006, s < 0.0)
		_strip_line(mb, M["gutter"], gut, 0.5, 0.045, s < 0.0)
		_snowbank(stone, gut, s)
	for line in P["lines"].get("parkkerb", []):
		_dashes(mb, M["granite"], _line(line), 0.35, KERB_H + 0.03, 1.0, 0.0)


# Centre lines by the generator's marking class and carriageway width: side streets
# unmarked, larger streets double yellow. The face pass adds dividers.
# Zebras at the gridded corners, and a stop line before each half the traffic meets first.
# `plain` gets what the photographic look draws for itself (_photo_roads): the bands of asphalt, the lines and the crossings.
func _markings(mb, M: Dictionary, plain = mb) -> void:
	# A grid block supplies only its own half of a crosswalk. The
	# opposite block may be a park or meet this street diagonally.
	# Complete that half to a real curb and share it with the ramps,
	# parking exclusion and traffic stop line.
	var seen_crossings := {}
	for line in P["lines"].get("zebra", []):
		var l := _line(line)
		if l.size()>=2:
			_grid_crossing(plain,M,seen_crossings,l[0],l[-1])
	if not P["lines"].has("zebra"):
		_crossings(plain, M)
	var keep_clear := _crossing_cells()
	_lap("crossings")
	await plan.find_plazas()
	_lap("plazas")
	_plazas(mb, M)
	for p in plan.pieces:
		await W.breathe("markings")
		var l := PackedVector2Array([p.a, p.b])
		if plan.avenue(p):
			# an avenue is resurfaced as one, through its junctions: darker than the streets that cross it
			_band(plain, M["avenue"], p.a, p.b, (p.half - 0.55) * 2.0, 0.048)
		if p.mk == 0:
			continue
		if edge != null and edge.wild.has(p.id):
			# (a country road: one broken line, if it is a wide one; the town's two lines wait)
			var held: Dictionary = edge.group((p.a + p.b) * 0.5, p.id)
			for run in _street_runs(l, p.w, keep_clear):
				if p.half >= 4.4: held.edge.append(func(m): _dashes(m, M["yellow"], run, 0.11, 0.06, 2.6, 6.4))
				for o: float in [0.12, -0.12]: held.town.append(func(m): _dashes(m, M["yellow"], run, 0.115, 0.06, 1.0, 0.0, o))
			continue
		var off: float = plan.shift(p)
		var green := []
		if p.med > 0.0:
			for run in _street_runs(l, p.w, keep_clear, true):
				if plan.lies_true(run[0], run[-1]) and _median(mb, M, run[0], run[-1], p.med): green.append([run[0], run[-1]])
		for run in _street_runs(l, p.w, keep_clear):
			if green.is_empty():
				_dashes(plain, M["yellow"], run, 0.115, 0.06, 1.0, 0.0, off + 0.12)
				_dashes(plain, M["yellow"], run, 0.115, 0.06, 1.0, 0.0, off - 0.12)
			else:
				for side: float in [-1.0, 1.0]:
					_dashes(plain, M["yellow"], run, 0.115, 0.06, 1.0, 0.0, side * (p.med + 0.3))
	_boxes(mb, M)
	print("STREETS ", plan.summary())


# A raised median down the middle of an avenue: a granite kerb with round ends, planted between them. It stops short of every
# junction and crossing (the run it gets does), so nothing that turns drives over it.
func _median(mb, M: Dictionary, a: Vector2, b: Vector2, half: float) -> bool:
	var L := a.distance_to(b)
	if L < 18.0:
		return false
	var t := (b - a) / L
	a += t * (3.5 + half); b -= t * (3.5 + half)
	var n := t.orthogonal()
	# ... and short of where they swing round into it
	for k in 10:
		if not (plan.on_link(a - t * (half + 1.5)) or plan.swept(a - t * half) or plan.swept(a + n * half) or plan.swept(a - n * half)): break
		a += t
	for k in 10:
		if not (plan.on_link(b + t * (half + 1.5)) or plan.swept(b + t * half) or plan.swept(b + n * half) or plan.swept(b - n * half)): break
		b -= t
	if a.distance_to(b) < 6.0 or (b - a).dot(t) < 0.0: return false
	var top := KERB_H + 0.02
	var cap := func(r: float) -> PackedVector2Array:
		var ring := PackedVector2Array()
		for i in 7: ring.append(b + t.rotated(-PI * 0.5 + PI * i / 6.0) * r)
		for i in 7: ring.append(a - t.rotated(-PI * 0.5 + PI * i / 6.0) * r)
		return ring
	var outer: PackedVector2Array = cap.call(half)
	var inner: PackedVector2Array = cap.call(half - 0.18)
	for i in outer.size():
		var j := (i + 1) % outer.size()
		var p := outer[i]; var q := outer[j]
		var o := (p + q) * 0.5 - Geometry2D.get_closest_point_to_segment((p + q) * 0.5, a, b)
		mb.quad(M["kerb"], g3(p.x, p.y, 0.0), g3(q.x, q.y, 0.0), g3(q.x, q.y, top), g3(p.x, p.y, top), Vector3(o.x, 0, -o.y).normalized())
		_quad_up(mb, M["granite"], p, q, inner[j], inner[i], top)
		if i != 6 and i != 13:         # the round ends are paved
			var c := b if i < 6 else a
			var x := inner[i] - c; var y := inner[j] - c
			if x.cross(y) < 0.0: mb.tri(M["granite"], g3(c.x, c.y, top), g3(inner[j].x, inner[j].y, top), g3(inner[i].x, inner[i].y, top), Vector3.UP)
			else: mb.tri(M["granite"], g3(c.x, c.y, top), g3(inner[i].x, inner[i].y, top), g3(inner[j].x, inner[j].y, top), Vector3.UP)
	var w := n * (half - 0.18)
	_quad_up(mb, M["grass"], a - w, b - w, b + w, a + w, top)
	medians.append([a, b, half])
	return true


# The asphalt no street uses, paved for people: warm pavers inside a granite edge.
func _plazas(mb, M: Dictionary) -> void:
	for pl in plan.plazas:
		var r: PackedVector2Array = pl.ring
		var ix := Geometry2D.triangulate_polygon(r)
		for k in range(0, ix.size() - 2, 3):
			var p := r[ix[k]]; var q := r[ix[k + 1]]; var u := r[ix[k + 2]]
			if (q - p).cross(u - p) < 0.0:
				var h := q; q = u; u = h
			mb.tri(M["plazapave"], g3(p.x, p.y, 0.07), g3(q.x, q.y, 0.07), g3(u.x, u.y, 0.07), Vector3.UP)
		for i in r.size():
			var p := r[i]; var q := r[(i + 1) % r.size()]
			var o := Vector2((q - p).y, (p - q).x).normalized()       # out of it
			if not on_footway((p + q) * 0.5 + o * 0.8) and not plan.in_plaza((p + q) * 0.5 + o * 0.8):
				_band(mb, M["granite"], p, q, 0.4, 0.074)


# Where two avenues cross, now and then: the white hatching that keeps the junction clear.
func _boxes(mb, M: Dictionary) -> void:
	var done := {}
	for p in plan.pieces:
		if not plan.avenue(p): continue
		var t: Vector2 = (p.b - p.a).normalized()
		for at: Vector2 in [p.a, p.b]:
			var o = plan.near(at, t.orthogonal(), 4.0)
			if o == null or not plan.avenue(o) or o.street == p.street: continue
			var u: Vector2 = (o.b - o.a).normalized()
			var hit = Geometry2D.line_intersects_line(at, t, o.a, u)
			if hit == null or hit.distance_to(at) > 8.0: continue
			var key := Vector2i((hit / 14.0).round())
			if done.has(key): continue
			done[key] = true
			var ha: float = o.half - 1.0; var hb: float = p.half - 1.0      # along t, along u
			var corners := 0
			for sx: float in [-1.0, 1.0]:
				for sy: float in [-1.0, 1.0]:
					corners += int(on_footway(hit + t * sx * (ha + 3.0) + u * sy * (hb + 3.0)))
			if corners < 4 or hsh(hit.x, hit.y, 311) > 0.6: continue
			var at_ := func(x: float, y: float) -> Vector2: return hit + t * x + u * y
			for c in [[-ha, -hb, ha, -hb], [ha, -hb, ha, hb], [ha, hb, -ha, hb], [-ha, hb, -ha, -hb]]:
				_band(mb, M["white"], at_.call(c[0], c[1]), at_.call(c[2], c[3]), 0.16, 0.0655, 0.5)
			for way: float in [-1.0, 1.0]:
				var c := -(ha + hb) + 2.4
				while c < ha + hb - 1.0:
					# the line y = way * x + c inside the box
					var x0 := maxf(-ha, minf((-hb - c) * way, (hb - c) * way)); var x1 := minf(ha, maxf((-hb - c) * way, (hb - c) * way))
					if x1 - x0 > 0.6:
						_band(mb, M["white"], at_.call(x0, way * x0 + c), at_.call(x1, way * x1 + c), 0.12, 0.065, 0.5)
					c += 2.4


func _grid_crossing(mb, M: Dictionary, seen: Dictionary, a: Vector2, b: Vector2) -> void:
	var span := a.distance_to(b)
	if span<1.0: return
	var t := (b-a)/span
	if not on_footway(a-t*1.2) or on_footway(b): return
	# The payload starts 0.6 m from the curb and ends 0.25 m before
	# the road axis. Allow a modest offset at skewed intersections.
	var limit := span*2.5+2.5
	var run := span+0.25
	while run<=limit:
		if on_footway(a+t*run):
			if run<span*1.5: return
			var length := run-0.7
			var c := a+t*(length*0.5)
			var h := Vector2(t.y,-t.x)
			if not on_footway(a-t*1.2-h*3.0): h = -h
			_paint_crossing(mb,M,seen,c,t,h,length*0.5)
			return
		run+=0.45


# citygen.mjs supplies the whole right of way, including both footways.
# Use its swOf() when only the centre line is known. The actual block
# faces below take precedence for parking, bus lanes and lane dividers.
static func _paved_half(width: float) -> float:
	var half := width * 0.5
	return half - clampf(half * 0.4, 1.6, 5.0) if half > 2.6 else half


# Match traffic.gd's kerb allowances and its two-lane limit.
static func _reserved_width(road: float, kind: String) -> float:
	if kind == "bus": return 3.75
	if kind == "bike": return 2.12
	return 2.45 if road >= 4.2 else 0.3


# A zebra can sit several metres before the footways end. Index its
# footprint once, locally to the paint pass, including the stop bar.
func _crossing_cells() -> Dictionary:
	var cells := {}
	for cr in crossings:
		var c: Vector2 = cr[0]
		var reach := Vector2.ONE * (float(cr[2]) + STOP_OFFSET + 0.25)
		var lo := Vector2i(((c-reach)/CROSSING_CELL).floor())
		var hi := Vector2i(((c+reach)/CROSSING_CELL).floor())
		for x in range(lo.x,hi.x+1):
			for y in range(lo.y,hi.y+1):
				var key := Vector2i(x,y)
				if not cells.has(key): cells[key] = []
				cells[key].append(cr)
	return cells


# Samples are at most 4 m apart. Keep a margin of over 2 m beyond
# the 1.5 m half-width so a segment cannot jump across a zebra.
static func _in_crossing(p: Vector2, cells: Dictionary) -> bool:
	var key := Vector2i((p/CROSSING_CELL).floor())
	if not cells.has(key): return false
	for cr in cells[key]:
		var d: Vector2 = p - cr[0]
		var t: Vector2 = cr[1]
		if absf(d.cross(t)) <= STOP_OFFSET and absf(d.dot(t)) <= cr[2] + 0.25:
			return true
	return false


# The centre paint stops where both footways break for a junction.
func _street_runs(l: PackedVector2Array, w: float, keep_clear: Dictionary, both := false) -> Array:
	var runs := []
	var cur := PackedVector2Array()
	var reach := _paved_half(w) + 0.9
	for i in l.size() - 1:
		var a := l[i]; var b := l[i + 1]
		var L := a.distance_to(b)
		if L < 1e-3:
			continue
		var t := (b - a) / L
		var n := Vector2(-t.y, t.x)
		var k := maxi(1, ceili(L / 4.0))
		for j in k + (1 if i == l.size() - 2 else 0):
			var p := a + t * (L * j / k)
			var inside := false
			for d in [reach, reach + 1.3]:
				if d > 1.0 and ((on_footway(p + n * d) and on_footway(p - n * d)) if both else (on_footway(p + n * d) or on_footway(p - n * d))):
					inside = true
					break
			if inside and both and plan.near_junction(p, w * 0.5 + 1.0):
				inside = false
			if inside and not _in_crossing(p,keep_clear) and not plan.in_plaza(p):
				cur.append(p)
			elif cur.size() > 0:
				if cur.size() >= 2:
					runs.append(cur)
				cur = PackedVector2Array()
	if cur.size() >= 2:
		runs.append(cur)
	return runs




# Crossings where the generator draws none (the natural plan): at every block corner that
# turns like a junction, a continental zebra across the side street in line with the
# footway, and a stop line before it on the lane that runs into the junction. Both blocks
# on either side of the side street find the same crossing; it is drawn once.
func _crossings(mb, M: Dictionary) -> void:
	var seen := {}
	for f in P.get("faces", []):
		var pts := _line(f["p"])
		var hw: Array = f["hw"]; var sw: Array = f["sw"]
		var n := pts.size()
		if n < 3:
			continue
		var closed := pts[0].distance_to(pts[n - 1]) < 0.05
		for i in n - 1:
			var j := i + 1
			if j >= n - 1:
				if not closed:
					continue
				j = 0
			var v := pts[i + 1]
			var a := pts[i]
			if j >= hw.size() or j >= sw.size() or i >= hw.size() or i >= sw.size():
				continue
			var b := pts[j + 1]
			# Try both legs. At a T or an oblique junction there may be
			# no matching corner on the opposite block to supply one leg.
			_crossing_leg(mb,M,seen,a,v,b,sw[i],sw[j],hw[j])
			_crossing_leg(mb,M,seen,b,v,a,sw[j],sw[i],hw[i])


func _crossing_leg(mb, M: Dictionary, seen: Dictionary, a: Vector2, v: Vector2, b: Vector2, walk: float, foot: float, half: float) -> void:
	var road := half - foot
	if walk < 1.5 or foot < 1.5 or road < 2.5 or a.distance_to(v) < 10.0 or b.distance_to(v) < 10.0:
		return
	var approach := (v-a).normalized()
	var h := (v-b).normalized() # traffic heading into the junction
	if absf(h.dot(approach)) > 0.6:
		return
	# Cross square to the road even where a diagonal avenue meets
	# the grid. Both kerb ramps need actual pavement to land on.
	var t := Vector2(h.y,-h.x)
	if t.dot(approach)<0.0: t = -t
	var mid := v + t*half + h*maxf(walk*0.5,1.6)
	for back in [0.0,1.6,3.2]:
		var c := mid - h*float(back)
		if not on_footway(c - t*(road+0.65)) or not on_footway(c + t*(road+0.65)):
			continue
		if on_footway(c) or on_footway(c - t*(road-0.5)) or on_footway(c + t*(road-0.5)):
			continue
		_paint_crossing(mb,M,seen,c,t,h,road-0.4)
		return


func _paint_crossing(mb, M: Dictionary, seen: Dictionary, c: Vector2, t: Vector2, h: Vector2, half_span: float) -> void:
	# A neighbour may propose the same crossing a few metres
	# along the kerb. Check across grid boundaries as well.
	var key := Vector2i((c/6.0).floor())
	for x in range(-1,2):
		for y in range(-1,2):
			var other := key + Vector2i(x,y)
			for q: Vector2 in seen.get(other,[]):
				if c.distance_squared_to(q) < 36.0:
					return
	if not seen.has(key): seen[key]=[]
	seen[key].append(c)
	crossings.append([c,t,half_span])
	# A crossing is restriped as a unit. Weather all its bars together
	# and let the underlying aggregate break through in paint.gdshader.
	var fade := 0.18 + 0.64 * hsh(c.x,c.y,37)
	var count := floori((half_span*2.0)/1.1)
	var bars := func(m) -> void:
		for j in count:
			var q := c + t*(float(j)-0.5*(count-1))*1.1
			_band(m,M["white"],q-h*1.5,q+h*1.5,0.5,0.066,fade)
	var stop := c-h*STOP_OFFSET
	var line := func(m) -> void: _band(m,M["white"],stop,stop+Vector2(h.y,-h.x)*half_span,0.4,0.067,fade)
	if edge != null and edge.lonely(c):
		# (where only country roads meet, a worn line to stop at is all there is)
		var held: Dictionary = edge.group(c)
		held.town.append_array([bars, line])
		held.edge.append(func(m): _band(m,M["white"],stop,stop+Vector2(h.y,-h.x)*half_span,0.3,0.067,0.88))
		return
	bars.call(mb)
	line.call(mb)


# The generator lays the seawall in pieces whose water edges step in and out where two
# meet. Close each notch: from the end of one piece's water edge to the start of the next
# piece's, a slanted length of wall (cobbled top, granite coping, stone face down into the
# water), so the quay reads as one continuous wall.
func _seawall_notches(mb, edges: Array, coping) -> void:
	var top = _M["coping"]; var face = _M["seawall"]
	for e in edges:
		var q: Vector2 = e[1]
		for f in edges:
			if f[3] == e[3]:
				continue
			var p2: Vector2 = f[0]
			var gap := q.distance_to(p2)
			if gap < 0.3 or gap > 15.0:
				continue
			# the next piece's water edge starts just along from this one's end: close the
			# gap with a length of wall running a few metres inland under both pieces
			var o: Vector2 = (e[2] + f[2]).normalized()
			var t := (p2 - q).normalized()
			var n := Vector2(t.y, -t.x)
			if n.dot(o) < 0.0:
				n = -n
			var D := 7.0
			mb.quad(top, g3(q.x, q.y, 0.5), g3(p2.x, p2.y, 0.5), g3(p2.x - o.x * D, p2.y - o.y * D, 0.5), g3(q.x - o.x * D, q.y - o.y * D, 0.5), Vector3.UP)
			mb.quad(face, g3(q.x, q.y, -0.7), g3(p2.x, p2.y, -0.7), g3(p2.x, p2.y, 0.5), g3(q.x, q.y, 0.5), Vector3(n.x, 0, -n.y))
			var C := 0.8
			mb.quad(coping, g3(q.x, q.y, 0.535), g3(p2.x, p2.y, 0.535), g3(p2.x - n.x * C, p2.y - n.y * C, 0.535), g3(q.x - n.x * C, q.y - n.y * C, 0.535), Vector3.UP)


# The quay's paving: granite setts laid in a pattern. Along the coping a band of large
# granite kerbs, behind it a drainage channel (a slot in a dark iron strip), and across the
# apron every 12 m a band of pale granite running back from the edge to the end of the wall.
func _in_seawall(p: Vector2) -> bool:
	for poly in P["ground"].get("seawall", []):
		if Geometry2D.is_point_in_polygon(p, W._ring2(poly["r"][0])):
			return true
	return false


func _quay_paving(mb, edges: Array) -> void:
	var band: Material = _M["quayband"]
	var pale: Material = _M["quaypale"]
	var iron: Material = _M["wallweed"]      # (the drain is as wet as the wall below it)
	var z := 0.505
	var acc := 0.0
	for e in edges:
		var a: Vector2 = e[0]; var b: Vector2 = e[1]; var o: Vector2 = e[2]
		var L := a.distance_to(b)
		if L < 2.0:
			continue
		var t := (b - a) / L
		var n := -o
		var q0 := a + n * 0.8; var q1 := b + n * 0.8
		var p0 := a + n * 1.7; var p1 := b + n * 1.7
		mb.quad(band, g3(q0.x, q0.y, z), g3(q1.x, q1.y, z), g3(p1.x, p1.y, z), g3(p0.x, p0.y, z), Vector3.UP)
		var c0 := a + n * 4.85; var c1 := b + n * 4.85
		var c2 := a + n * 5.15; var c3 := b + n * 5.15
		if _in_seawall((c0 + c1) * 0.5):
			mb.quad(iron, g3(c0.x, c0.y, z), g3(c1.x, c1.y, z), g3(c3.x, c3.y, z), g3(c2.x, c2.y, z), Vector3.UP)
		# the cross bands, their rhythm carried along from edge to edge
		var s := fposmod(-acc, 12.0)
		while s < L:
			var m := a + t * s
			var d := 1.7
			while d < 40.0 and _in_seawall(m + n * (d + 0.5)):
				d += 1.0
			if d > 2.7:
				var w0 := m + n * 1.7 - t * 0.45; var w1 := m + n * 1.7 + t * 0.45
				var w2 := m + n * d + t * 0.45; var w3 := m + n * d - t * 0.45
				mb.quad(pale, g3(w0.x, w0.y, z), g3(w1.x, w1.y, z), g3(w2.x, w2.y, z), g3(w3.x, w3.y, z), Vector3.UP)
			s += 12.0
		acc += L


# The shore: every coast edge (the outer rings of land, beach, rock, marsh and seawall whose
# outside is not ground). Beaches and natural ground slope on down under the water; beach
# seams are closed; the seawall gets its coping and its notches closed; beaches a wet band.
func _shoreline(mb, sand_seam, coping, sand_wet) -> void:
	var rock: Material = _M["shorerock"]
	var wet: Material = _M["shorewet"]
	var kinds := GROUND_KINDS
	var on_ground := func(p: Vector2) -> bool: return _on_ground(p)
	var sea_edges := []
	for kind in kinds:
		for poly in P["ground"].get(kind, []):
			var r: PackedVector2Array = W._ccw(W._ring2(poly["r"][0]))
			var n := r.size()
			for i in n:
				var p := r[i]; var q := r[(i + 1) % n]
				var e := q - p
				if e.length() < 0.05:
					continue
				var o := Vector2(e.y, -e.x).normalized()
				var m := (p + q) * 0.5
				if on_ground.call(m + o * 1.2):
					# a seam between two pieces of beach: the generator leaves hairline gaps; sand over them
					if kind == "beach":
						var tt := Vector2.ZERO        # under the sand: it only shows through the gap
						mb.quad(sand_seam, g3(p.x - tt.x - o.x * 0.5, p.y - tt.y - o.y * 0.5, 0.008), g3(q.x + tt.x - o.x * 0.5, q.y + tt.y - o.y * 0.5, 0.008),
							g3(q.x + tt.x + o.x * 0.5, q.y + tt.y + o.y * 0.5, 0.008), g3(p.x - tt.x + o.x * 0.5, p.y - tt.y + o.y * 0.5, 0.008), Vector3.UP)
					continue
				var t := e.normalized() * 0.6
				var a := p - t; var b := q + t
				# the shore runs on down under the water: wet sand off a beach, rock and
				# shingle off natural ground (a seawall has its own face)
				if kind != "seawall" and kind != "pier":
					var F := 4.5 if kind == "beach" else 3.5
					var zt := 0.03 if kind == "rock" else (0.0 if kind == "land" else 0.02)
					var sm = sand_wet if kind == "beach" else (_M["marsh"] if kind == "marsh" else rock)
					var nrm3 := Vector3(o.x, F / 1.0, -o.y).normalized()
					mb.quad(sm, g3(a.x, a.y, zt), g3(b.x, b.y, zt), g3(b.x + o.x * F, b.y + o.y * F, -1.2), g3(a.x + o.x * F, a.y + o.y * F, -1.2), nrm3)
				if kind == "seawall":
					sea_edges.append([p, q, o, poly])
					# the coping: a band of dressed granite along the edge, a hair proud
					var C := 0.8
					mb.quad(coping, g3(p.x, p.y, 0.53), g3(q.x, q.y, 0.53), g3(q.x - o.x * C, q.y - o.y * C, 0.53), g3(p.x - o.x * C, p.y - o.y * C, 0.53), Vector3.UP)
					mb.quad(coping, g3(p.x + o.x * 0.05, p.y + o.y * 0.05, 0.53), g3(q.x + o.x * 0.05, q.y + o.y * 0.05, 0.53), g3(q.x + o.x * 0.05, q.y + o.y * 0.05, 0.25), g3(p.x + o.x * 0.05, p.y + o.y * 0.05, 0.25), Vector3(o.x, 0, -o.y))
				if kind == "beach":
					var B := 7.0
					mb.quad(wet, g3(p.x, p.y, 0.03), g3(q.x, q.y, 0.03), g3(q.x - o.x * B, q.y - o.y * B, 0.03), g3(p.x - o.x * B, p.y - o.y * B, 0.03), Vector3.UP,
						[Vector2(0, 0), Vector2(0, 1), Vector2(1, 1), Vector2(1, 0)])
	_seawall_notches(mb, sea_edges, coping)
	_sea_edges = sea_edges
	_quay_paving(mb, sea_edges)




# Piers off the quay, as the old map drew them: every 70-100 m where the quay line runs
# along the shore (not its closing chord across the water), a plank deck 7 m wide and
# 30-44 m out on timber piles, launches moored either side; on a long waterfront the pier
# nearest the middle carries the ferry terminal with its ferry alongside.
const DECK_Z := 0.6

func _piers(mb, M: Dictionary) -> void:
	for line in P["lines"].get("quay", []):
		var l := _line(line)
		var total := 0.0
		for i in l.size() - 1:
			total += l[i].distance_to(l[i + 1])
		var found := []
		var d := 40.0
		while d < total - 30.0:
			var acc := 0.0
			for i in l.size() - 1:
				var L := l[i].distance_to(l[i + 1])
				if d >= acc and d < acc + L and L > 1.0:
					var u := (l[i + 1] - l[i]) / L
					var x := l[i] + u * (d - acc)
					var o := Vector2(-u.y, u.x)
					if _on_ground(x + o * 25.0):
						o = -o
					if not _on_ground(x + o * 25.0) and (_on_ground(x - o * 4.0) or _on_ground(x - o * 1.0)):
						found.append([x, o, u, d])
					break
				acc += L
			d += 70.0 + 30.0 * hsh(d, total, 41)
		var term := -1
		if total > 400.0 and not found.is_empty():
			var best := INF
			for k in found.size():
				var dd: float = absf(found[k][3] - total * 0.5)
				if dd < best:
					best = dd; term = k
		for k in found.size():
			var x: Vector2 = found[k][0]; var o: Vector2 = found[k][1]; var u: Vector2 = found[k][2]
			var len := 30.0 + 14.0 * hsh(x.x, x.y, 42) + (14.0 if k == term else 0.0)
			piers.append([x, o, u, len, k == term])
			var w := 3.5
			var A := x - o * 2.0 - u * w; var B := x - o * 2.0 + u * w
			var C := x + o * len + u * w; var D := x + o * len - u * w
			mb.quad(M["deck"], g3(A.x, A.y, DECK_Z), g3(B.x, B.y, DECK_Z), g3(C.x, C.y, DECK_Z), g3(D.x, D.y, DECK_Z), Vector3.UP)
			# the fascia round the three water sides, a timber stringer under the boards
			for e in [[B, C], [C, D], [D, A]]:
				var p: Vector2 = e[0]; var q: Vector2 = e[1]
				var n2 := ((p + q) * 0.5 - (A + C) * 0.5).normalized()
				mb.quad(M["fascia"], g3(p.x, p.y, DECK_Z), g3(q.x, q.y, DECK_Z), g3(q.x, q.y, DECK_Z - 0.45), g3(p.x, p.y, DECK_Z - 0.45), Vector3(n2.x, 0, -n2.y))


# Lanes painted by the street's width, from the block faces (kerb, footway, half-street):
# on the widest avenues a red bus lane beside the parking lane; on a third of the middling
# streets a green bike lane with a white bicycle every 25 m; and the asphalt's history:
# trench patches cut across the lanes for a utility, and a pothole now and then.
# `plain` gets what the photographic look draws for itself.
func _lanes(mb, M: Dictionary, plain = mb) -> void:
	var red: Material = M["buslane"]
	var green: Material = M["bikelane"]
	var trench: Material = M["trench"]
	var pot: Material = M["pot"]
	for f in P.get("faces", []):
		await W.breathe("lanes")
		var pts := _line(f["p"])
		var hw: Array = f["hw"]; var sw: Array = f["sw"]
		for i in pts.size() - 1:
			var a := pts[i]; var b := pts[i + 1]
			var L := a.distance_to(b)
			var swi := float(sw[i]) if i < sw.size() else 0.0
			var hwi := float(hw[i]) if i < hw.size() else 0.0
			if L < 0.5 or swi < 1.5:
				continue
			var t := (b - a) / L
			var nrm := Vector2(-t.y, t.x)
			var mid := (a + b) * 0.5
			if not on_footway(mid + nrm * swi * 0.5):
				nrm = -nrm
				if not on_footway(mid + nrm * swi * 0.5):
					continue
			var wild: int = edge.road(a, b)
			var later: Dictionary = edge.group(mid, wild) if wild >= 0 else {}
			if wild >= 0: _verges(later.edge, M, pts, i, a, b, nrm, swi)
			if L < 12.0:
				continue
			var road := hwi - swi
			var kerb := a + nrm * swi
			var s0 := 9.0 if _turn(pts, i, true) else 0.0
			var s1 := L - (9.0 if _turn(pts, i + 1, false) else 0.0)
			if s1 - s0 < 6.0:
				continue
			var lane := func(m, o0: float, o1: float, z: float) -> void:
				var p0: Vector2 = kerb + t * s0 + nrm * o0; var p1: Vector2 = kerb + t * s1 + nrm * o0
				var q0: Vector2 = kerb + t * s0 + nrm * o1; var q1: Vector2 = kerb + t * s1 + nrm * o1
				_quad_up(plain, m, p0, p1, q1, q0, z)
			var fc = plan.face(a)
			if plan.in_plaza(kerb + t * L * 0.5 + nrm * 2.0):
				continue
			var paint := func(f: Callable, into = mb) -> void:
				if later.is_empty(): f.call(into)
				else: later.town.append(f)      # (a country road gets it with the town)
			if wild < 0 and plan.thin_at(mid - nrm * 8.0) and swi >= 2.0 and L > 14.0:
				# open land: grass between the kerb and the walk
				var g0: float = 5.0 if s0 > 0.0 else 0.0; var g1: float = L - (5.0 if s1 < L else 0.0)
				var o0 := kerb - nrm * 0.32; var o1 := kerb - nrm * minf(1.7, swi * 0.6)
				_quad_up(mb, M["meadow"], o0 + t * g0, o0 + t * g1, o1 + t * g1, o1 + t * g0, KERB_H + 0.008)
			# the way its traffic runs: the kerb on the right
			var fwd := Vector2(nrm.y, -nrm.x)
			var ends := _turn(pts, i + 1, false) if fwd.dot(t) > 0.0 else _turn(pts, i, true)
			var from_end := func(d: float) -> Vector2: return kerb + (t * (L - d) if fwd.dot(t) > 0.0 else t * d)
			var lk := _lane_kind(a, road)
			if lk == "bus":
				# a kerbside bus lane (no parking along it), a solid white line on its edge
				lane.call(red, 0.3, 3.6, 0.063)
				lane.call(M["white"], 3.6, 3.75, 0.065)
				var ls := 26.0
				while ls < L - 16.0:
					_letters(plain, M["white"], from_end.call(ls) + nrm * 1.95, fwd, "BUS")
					_letters(plain, M["white"], from_end.call(ls) + nrm * 1.95 + fwd * 3.6, fwd, "ONLY")
					ls += 52.0
			elif lk == "bike":
				lane.call(green, 0.3, 2.0, 0.063)
				lane.call(M["white"], 2.0, 2.12, 0.065)
				var gs := s0 + 6.0
				while gs < s1 - 3.0:
					_bike_glyph(plain, M["white"], kerb + t * gs + nrm * 1.15, Vector2(nrm.y, -nrm.x))
					gs += 25.0
			elif road >= 5.25 and s1 - s0 >= 10.0:
				# A slightly older edge of asphalt outside the resurfaced
				# travel lanes. Stop short of corners, including the stripe.
				paint.call(func(m):
					for z in [[M["alley"], 0.5, 0.052], [M["white"], 2.33, 0.061]]:
						_quad_up(m, z[0], kerb + t * s0 + nrm * z[1], kerb + t * s1 + nrm * z[1], kerb + t * s1 + nrm * 2.45, kerb + t * s0 + nrm * 2.45, z[2])
					for s: float in [s0,s1]:
						var end := kerb + t * s
						_band(m, M["white"], end + nrm * 1.6, end + nrm * 2.45, 0.12, 0.062), plain)
			var reserved := _reserved_width(road,lk)
			var med: float = fc.med if fc != null else 0.0
			var clear := road - reserved - med
			# which way each lane goes, painted before the stop line of the wider streets
			if ends and road >= 5.0 and L > 40.0:
				for w in ([[0.25, 1], [0.75, 2]] if clear >= 5.6 else ([[0.5, 1]] if clear >= 2.4 else [])):
					var at: Vector2 = from_end.call(17.0) + nrm * (reserved + clear * w[0])
					paint.call(func(m): _arrow(m, M["white"], at, fwd, w[1]), plain)
			# a hump on some of the long side streets, its white teeth to both sides
			if fc != null and fc.piece.w < 14.0 and fc.side > 0.0 and L > 60.0 and hsh(a.x, a.y, 312) < 0.3:
				paint.call(func(m): _hump(m, M, fc.piece, kerb + t * L * 0.5), plain)
			if clear >= 5.6:
				# Two real travel lanes. w/4 used to put this stripe through
				# parked cars even on a 13 m kerb-to-kerb two-way street.
				var start := kerb + nrm * (reserved + clear * 0.5)
				paint.call(func(m): _dashes(m,M["white"],PackedVector2Array([start+t*s0,start+t*s1]),0.12,0.061,3.0,9.0), plain)
			# a trench patch across the lanes for a utility cut, and a pothole now and then
			if road >= 4.0 and hsh(a.x, a.y, 27) < 0.12:
				var ts := s0 + (s1 - s0) * hsh(b.x, b.y, 28)
				var c0 := kerb + t * ts + nrm * 0.2; var c1 := kerb + t * (ts + 0.9) + nrm * 0.2
				var c2 := kerb + t * (ts + 0.9) + nrm * road; var c3 := kerb + t * ts + nrm * road
				# cut through the lane paint, its joints sealed in a darker line
				_quad_up(plain, trench, c0, c1, c2, c3, 0.064)
				_band(plain, pot, c0, c3, 0.05, 0.0645)
				_band(plain, pot, c1, c2, 0.05, 0.0645)
			if road >= 3.0 and hsh(a.x, a.y, 29) < 0.18:
				var ps := s0 + (s1 - s0) * hsh(a.y, a.x, 30)
				var pc := kerb + t * ps + nrm * (1.0 + road * 0.6 * hsh(b.y, b.x, 31))
				var r := 0.25 + 0.2 * hsh(pc.x, pc.y, 32)
				var prev := pc + Vector2(r, 0)
				for k in 7:
					var an := (k + 1) * TAU / 7.0
					var rr := r * (0.7 + 0.5 * hsh(pc.x + k, pc.y, 33))
					var nx := pc + Vector2(cos(an), sin(an)) * rr
					plain.tri(pot, g3(pc.x, pc.y, 0.067), g3(prev.x, prev.y, 0.067), g3(nx.x, nx.y, 0.067), Vector3.UP)
					prev = nx


# A country road's side: the meadow over the footway, round to the next side of the block, and a path trodden through it.
func _verges(into: Array, M: Dictionary, pts: PackedVector2Array, i: int, a: Vector2, b: Vector2, nrm: Vector2, wide: float) -> void:
	var z := KERB_H + 0.012
	into.append(func(m):
		_quad_up(m, M["meadow"], a - nrm * 0.1, b - nrm * 0.1, b + nrm * (wide - 0.3), a + nrm * (wide - 0.3), z)
		if a.distance_to(b) < 14.0: return
		var way := minf(1.5, wide * 0.4)
		for k in 6:
			# (it wanders a little)
			var p := a.lerp(b, k / 6.0) + nrm * (way + 0.25 * sin(k * 2.1 + a.x)); var q := a.lerp(b, (k + 1) / 6.0) + nrm * (way + 0.25 * sin((k + 1) * 2.1 + a.x))
			_strip_uv(m, M["trodden"], p, q, 0.0, 1.1, z + 0.006))
	var closed := pts[0].distance_to(pts[-1]) < 0.05
	var j := i + 1 if i + 2 < pts.size() else (0 if closed else -1)
	if j < 0 or edge.road(pts[j], pts[j + 1]) < 0: return
	var d := (pts[j + 1] - pts[j]).normalized().orthogonal()
	if not on_footway(pts[j].lerp(pts[j + 1], 0.5) + d * wide * 0.5): d = -d
	var turn := nrm.angle_to(d)
	if absf(turn) < 0.05: return
	into.append(func(m):
		for k in 5:
			var x := b + nrm.rotated(turn * k / 5.0) * (wide - 0.25); var y := b + nrm.rotated(turn * (k + 1) / 5.0) * (wide - 0.25)
			if turn < 0.0:
				var h := x; x = y; y = h
			m.tri(M["meadow"], g3(b.x, b.y, z), g3(x.x, x.y, z), g3(y.x, y.y, z), Vector3.UP))


# Which lane a block face's kerb carries (both the ground and the parking read this): on the
# widest streets half the faces have a kerbside bus lane, on middling ones a third a kerbside
# bike lane; neither has parked cars along it.
func _lane_kind(a: Vector2, _road: float) -> String:
	var f = plan.face(a)
	return "" if f == null else f.kind


# How far to the right of the line pa-pb the medians drawn along it reach, -INF for none (traffic.gd keeps its lanes off them)
func median_side(pa: Vector2, pb: Vector2, right: Vector2) -> float:
	var L := pa.distance_to(pb)
	if L < 1.0: return -INF
	var t := (pb - pa) / L
	var out := -INF
	for m in medians:
		var a: float = (m[0] - pa).dot(t); var b: float = (m[1] - pa).dot(t)
		if maxf(a, b) < 0.0 or minf(a, b) > L or absf((m[1] - m[0]).normalized().dot(t)) < 0.94: continue
		# (not quite along it, now and then: the nearer end counts)
		var off: float = maxf((m[0] - pa).dot(right), (m[1] - pa).dot(right))
		if absf(off) < 4.0: out = maxf(out, off + m[2])
	return out


# Letters painted on the road, 2.5 m long, read by whoever drives along t: strokes on a grid 1 wide and 1 high.
const LETTERS := {"B": [0, 0, 0, 1, 0, 1, .85, 1, 0, .52, .85, .52, 0, 0, .85, 0, .95, .92, .95, .6, .95, .44, .95, .08], "U": [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 1, 1],
	"S": [1, 1, 0, 1, 0, 1, 0, .5, 0, .5, 1, .5, 1, .5, 1, 0, 1, 0, 0, 0], "O": [0, 0, 0, 1, 0, 1, 1, 1, 1, 1, 1, 0, 1, 0, 0, 0],
	"N": [0, 0, 0, 1, 0, 1, 1, 0, 1, 0, 1, 1], "L": [0, 1, 0, 0, 0, 0, 1, 0], "Y": [0, 1, .5, .5, 1, 1, .5, .5, .5, .5, .5, 0]}

# (`full`, the photographic look's: as they are laid down for eyes that see them at a slant, the strokes across the lane twice as thick
# as those along it, and every corner closed)
func _letters(mb, mat, c: Vector2, t: Vector2, word: String, full := false) -> void:
	var right := Vector2(t.y, -t.x)
	var wide := 2.7 / (word.length() * 1.35 - 0.35)
	for i in word.length():
		var at := c + right * (-1.35 + i * wide * 1.35)
		var s: Array = LETTERS[word[i]]
		for k in range(0, s.size(), 4):
			var a := Vector2(s[k] * wide, s[k + 1] * 2.5)
			var b := Vector2(s[k + 2] * wide, s[k + 3] * 2.5)
			var thick := 0.16
			if full and a.y == b.y:
				thick = 0.30
				a.y = clampf(a.y, 0.15, 2.35)
				b.y = a.y
				var out := 0.07 * signf(b.x - a.x)
				a.x -= out
				b.x += out if s[k + 2] in [0, 1] else 0.0
			elif full and a.x == b.x: thick = 0.14
			_band(mb, mat, at + right * a.x + t * a.y, at + right * b.x + t * b.y, thick, 0.0665)


# a lane arrow 3 m long: 1 straight on, 2 to the left
func _arrow(mb, mat, c: Vector2, t: Vector2, way: int) -> void:
	var left := Vector2(-t.y, t.x)
	var tip := c + t * 3.0; var d := t
	if way == 1:
		_band(mb, mat, c, c + t * 2.0, 0.16, 0.0655)
	else:
		_band(mb, mat, c, c + t * 2.08, 0.16, 0.0655)
		_band(mb, mat, c + t * 2.0, c + t * 2.0 + left * 0.45, 0.16, 0.066)
		d = left
		tip = c + t * 2.0 + left * 1.25
	var n := Vector2(-d.y, d.x) * (0.34 if way == 1 else 0.45)
	var foot := tip - d * (1.05 if way == 1 else 0.85)
	mb.tri(mat, g3(tip.x, tip.y, 0.066), g3((foot + n).x, (foot + n).y, 0.066), g3((foot - n).x, (foot - n).y, 0.066), Vector3.UP)


func _hump(mb, M: Dictionary, p: Dictionary, near_: Vector2) -> void:
	var c := Geometry2D.get_closest_point_to_segment(near_, p.a, p.b)
	var t: Vector2 = (p.b - p.a).normalized()
	var n := t.orthogonal()
	var w: float = p.half - 0.45
	_quad_up(mb, M["avenue"], c - t * 1.8 - n * w, c + t * 1.8 - n * w, c + t * 1.8 + n * w, c - t * 1.8 + n * w, 0.058)
	for d: Vector2 in [t, -t]:
		var k := -w + 0.7
		while k < w - 0.3:
			var tip := c + n * k + d * 0.25; var foot := c + n * k + d * 1.75
			var o := Vector2(-d.y, d.x) * 0.42
			var u := foot - o; var v := foot + o
			mb.tri(M["white"], g3(tip.x, tip.y, 0.0655), g3(u.x, u.y, 0.0655), g3(v.x, v.y, 0.0655), Vector3.UP)
			k += 1.4


func _bike_glyph(mb, mat, c: Vector2, t: Vector2) -> void:
	# the bicycle as painted: upright to a rider coming up the lane (its wheels side by side
	# across the lane, its top toward the way of travel), 1.4 m across, an arrow ahead of it
	var n := Vector2(-t.y, t.x)
	var k := 0.85
	var P := func(x: float, y: float) -> Vector2: return c + n * x * k + t * y * k
	var w := 0.07
	var z := 0.066
	for wx in [-0.5, 0.5]:
		var prev: Vector2 = P.call(wx + 0.3, 0.0)
		for i in 14:
			var an := (i + 1) * TAU / 14.0
			var nx: Vector2 = P.call(wx + 0.3 * cos(an), 0.3 * sin(an))
			_band(mb, mat, prev, nx, w, z)
			prev = nx
	var R: Vector2 = P.call(-0.5, 0.0); var F: Vector2 = P.call(0.5, 0.0)
	var B: Vector2 = P.call(-0.05, 0.0); var S: Vector2 = P.call(-0.2, 0.45); var H: Vector2 = P.call(0.35, 0.5)
	for seg in [[R, B], [R, S], [S, B], [S, H], [H, B], [H, F]]:
		_band(mb, mat, seg[0], seg[1], w, z)
	_band(mb, mat, P.call(-0.32, 0.5), P.call(-0.08, 0.5), w * 1.4, z)          # the saddle
	_band(mb, mat, H, P.call(0.48, 0.6), w, z)                                    # the bars
	# the arrow, the way the lane runs
	_band(mb, mat, P.call(0.0, 0.95), P.call(0.0, 1.75), w * 1.3, z)
	_band(mb, mat, P.call(-0.25, 1.5), P.call(0.0, 1.78), w * 1.3, z)
	_band(mb, mat, P.call(0.25, 1.5), P.call(0.0, 1.78), w * 1.3, z)

# The carriageway's wear, as the old map laid it: each running lane carries two darker,
# polished wheel paths and an oily stripe down its middle. Lanes from the centre line's
# carriageway width: a parking lane at each kerb where the street is wide enough, then
# one or two lanes per direction after accounting for sidewalks and parking.
func _wear(mb) -> void:
	var wheel: Material = _M["wheel"]
	var oil: Material = _M["oil"]
	for p in plan.pieces:
		await W.breathe("wear")
		var half: float = p.half
		if half < 2.5:
			continue
		var park := _reserved_width(half,"")
		var room: float = half - park - p.med
		var lanes := clampi(floori(room / 2.8),1,2)
		var lw := room / lanes
		for side: float in [-1.0, 1.0]:
			for ln in lanes:
				var c := half - park - lw * (ln + 0.5)
				for wo: float in [-0.85, 0.85]:
					_strip_uv(mb, wheel, p.a, p.b, side * (c + wo), 0.7, 0.056)
				_strip_uv(mb, oil, p.a, p.b, side * c, 0.6, 0.057)


func _strip_uv(mb, mat, a: Vector2, b: Vector2, off: float, w: float, z: float) -> void:
	var t := (b - a).normalized()
	var n := Vector2(-t.y, t.x)
	var p0 := a + n * (off - w * 0.5); var p1 := b + n * (off - w * 0.5)
	var q1 := b + n * (off + w * 0.5); var q0 := a + n * (off + w * 0.5)
	mb.quad(mat, g3(p0.x, p0.y, z), g3(p1.x, p1.y, z), g3(q1.x, q1.y, z), g3(q0.x, q0.y, z), Vector3.UP,
		[Vector2(0, 0), Vector2(1, 0), Vector2(1, 1), Vector2(0, 1)])


# Street trees, as a city plants them: one planting a block face, one size and rhythm
# (7.5-9.5 m), in the kerb strip of a footway at least 2 m wide; a wider footway grows a
# bigger tree. Clear of the corners, the hydrant spots and the bus stop.
func _plan_trees() -> void:
	for f in P.get("faces", []):
		await W.breathe("plan_trees")
		var pts := _line(f["p"])
		var hw: Array = f["hw"]; var sw: Array = f["sw"]
		for i in pts.size() - 1:
			var a := pts[i]; var b := pts[i + 1]
			var L := a.distance_to(b)
			var swi := float(sw[i]) if i < sw.size() else 0.0
			if L < 20.0 or swi < 2.0:
				continue
			var t := (b - a) / L
			var nrm := Vector2(-t.y, t.x)
			var mid := (a + b) * 0.5
			if not on_footway(mid + nrm * swi * 0.5):
				nrm = -nrm
				if not on_footway(mid + nrm * swi * 0.5):
					continue
			# one species a face: mostly planes, some honey locusts, a few pears on narrow footways
			var sp_h := hsh(a.x, a.y, 77)
			var sp := "tree_plane" if sp_h < 0.5 else ("tree_locust" if sp_h < 0.8 else "tree_pear")
			if swi < 2.5 and sp == "tree_plane":
				sp = "tree_pear"
			var big := 1.15 if swi >= 3.0 else (1.0 if swi >= 2.5 else 0.85)
			var sz0 := big * (0.78 + 0.32 * hsh(a.x, a.y, 61))
			var step := 7.5 + 2.0 * hsh(a.x, a.y, 62)
			var n := floori((L - 12.0) / step)
			var t0 := (L - n * step) * 0.5
			var off := minf(1.1, swi * 0.3)
			var kerb := a + nrm * swi
			# the kerb must have the carriageway beyond it (a face line inside a wide paved
			# area finds footway both ways, and its "kerb" was the building front)
			if on_footway(kerb + nrm * 0.8) or on_footway(kerb + t * L * 0.5 + nrm * 0.8):
				continue
			for k in n + 1:
				var s := t0 + k * step
				if absf(s - 12.0) < 1.8 or absf(s - (L - 12.0)) < 1.8 or absf(s - 4.0) < 1.8 or absf(s - (L - 4.0)) < 1.8:
					continue
				var q := kerb + t * s - nrm * off
				if not on_footway(q) or _built_at(q - nrm * 1.5) > 0.0:
					continue
				# Keep a coherent block planting but allow younger replacements.
				var young := (hsh(a.x,a.y,79)<0.23 or hsh(q.x,q.y,89)<0.13)
				var species := sp
				if young and hsh(q.y,q.x,90)<0.42:
					species="tree_pear" if sp!="tree_pear" else "tree_locust"
				street_trees.append([q, sz0 * (0.89 + 0.22 * hsh(q.x, q.y, 63)), hsh(q.x, q.y, 64) * TAU, t, species, young, edge.road(a, b)])

func _tree_pits(mb, M: Dictionary) -> void:
	# the pits are a kit part (granite edge, mulch, iron guard) placed with the trees as a
	# MultiMesh (place, _commit): building them here as ground quads cost ~0.7 s
	pass


# ------------------------------------------------------------------ furniture and cars

# The doors the buildings drew (world.gd's wall kit: a stoop's steps, a lobby's canopy), by
# 10 m cell: no pole, sign, box or lamp stands within 2 m of one.
var _doors: Dictionary = {}
var _doors_built := false
const AT_DOORS := ["mailbox", "firealarm", "lamp", "signal", "namepost", "sign", "noparking", "oneway", "hydrant", "hydrant_aged", "bin", "wirebin", "meter", "newsboxes", "post", "bikerack", "planter", "bench", "shelter"]

# A subway stair needs its footway clear: drop the small furniture already put within r.
const SMALL := ["mailbox", "firealarm", "newsboxes", "can", "wirebin", "bench", "planter", "bikerack", "meter", "hydrant", "hydrant_aged", "namepost", "noparking", "oneway", "sign", "post", "lamp"]

func _clear_around(p: Vector2, r: float) -> void:
	for kind in SMALL:
		if not xf.has(kind):
			continue
		# (only the cells it reaches: going through the town's took 19 ms a station, 11 s in all, on a 15,000 lot island)
		for cx in range(floori((p.x - r) / CELL), floori((p.x + r) / CELL) + 1):
			for cz in range(floori((-p.y - r) / CELL), floori((-p.y + r) / CELL) + 1):
				var cell := Vector2i(cx, cz)
				if not xf[kind].has(cell):
					continue
				var keep := []
				for it in xf[kind][cell]:
					var o: Vector3 = it[0].origin
					if Vector2(o.x, -o.z).distance_to(p) >= r:
						keep.append(it)
				xf[kind][cell] = keep


# The lot at a point (bbl or ""), by 40 m cell, and each lot's floors.
var _lot_cells: Dictionary = {}
var _lot_floors: Dictionary = {}

func _lot_at(p: Vector2) -> String:
	if _lot_cells.is_empty():
		for par in P["parcels"]:
			var k := str(par["bbl"])
			_lot_floors[k] = int(par.get("floors", 0))
			_lot_cls[k] = str(par.get("cls", ""))
			var r: PackedVector2Array = W.lot_ring.get(k, PackedVector2Array())
			if r.size() < 3:
				continue
			var lo := Vector2(INF, INF); var hi := -lo
			for v in r:
				lo = lo.min(v); hi = hi.max(v)
			for cx in range(floori(lo.x / 40.0), floori(hi.x / 40.0) + 1):
				for cy in range(floori(lo.y / 40.0), floori(hi.y / 40.0) + 1):
					var ck := Vector2i(cx, cy)
					if not _lot_cells.has(ck):
						_lot_cells[ck] = []
					_lot_cells[ck].append(k)
	for k in _lot_cells.get(Vector2i(floori(p.x / 40.0), floori(p.y / 40.0)), []):
		if Geometry2D.is_point_in_polygon(p, W.lot_ring[k]):
			return k
	return ""


# The street was furnished before the player chose a brownstone.
# Test its 2.24 x 1.87 m stair against nearby furniture in the placement grid.
func stoop_fits(center: Vector2, tangent: Vector2) -> bool:
	var c := Vector2i(floori(center.x/CELL),floori(-center.y/CELL))
	for kind in ["bench","treepit","planter","mailbox","hydrant","wirebin","meter"]:
		var radius: float = OBSTACLE_R.get(kind,0.35)
		var cells: Dictionary = xf.get(kind,{})
		for dx in range(-1,2):
			for dy in range(-1,2):
				for entry in cells.get(c+Vector2i(dx,dy),[]):
					var at: Vector3 = entry[0].origin
					var delta := Vector2(at.x,-at.z)-center
					if absf(delta.dot(tangent))<1.12+radius and absf(delta.cross(tangent))<0.94+radius:
						return false
	return true


# Where parked cars stand before a lot's front (from `a`, `long` metres along `t`, the lot on the left of it), in metres from `a`: the
# cars of either look, as _faces and photo_streets.gd put them down.
func parked_before(a: Vector2, t: Vector2, long: float) -> PackedFloat32Array:
	var out := PackedFloat32Array()
	var n := Vector2(t.y, -t.x)
	var box := Rect2(a, Vector2.ZERO).expand(a + t * long).expand(a + n * 9.0).expand(a + t * long + n * 9.0)
	for x in range(floori(box.position.x / CELL), floori(box.end.x / CELL) + 1):
		for z in range(floori(-box.end.y / CELL), floori(-box.position.y / CELL) + 1):
			for kind: String in LIFE_CARS:
				for lot: Dictionary in [xf.get(kind, {}), _spare.get(kind, {}), _more_rows.get(kind, {})]:
					for it: Array in lot.get(Vector2i(x, z), []):
						var o: Vector3 = it[0].origin
						var q := Vector2(o.x, -o.z) - a
						if q.dot(n) > 0.0 and q.dot(n) < 9.0 and q.dot(t) > -4.0 and q.dot(t) < long + 4.0: out.append(q.dot(t))
	return out


func near_door(p: Vector2, r := 2.0) -> bool:
	if not _doors_built:
		_doors_built = true
		for pt in W.approach_points:
			_file_door(pt)
		for kind in ["steps", "canopy"]:
			for cell in W.prop_xf.get(kind, {}):
				for x in W.prop_xf[kind][cell]:
					_file_door(Vector2(x.origin.x, -x.origin.z))
	# (one 10 m cell, or the two or four that `r` reaches into)
	for cx in range(floori((p.x - r) / 10.0), floori((p.x + r) / 10.0) + 1):
		for cy in range(floori((p.y - r) / 10.0), floori((p.y + r) / 10.0) + 1):
			for d in _doors.get(Vector2i(cx, cy), []):
				if p.distance_to(d) < r:
					return true
	return false


# a door stands in its own 10 m cell, once (the ways to a building's doors are asked for several times over, by each of its volumes)
var _filed := {}
func _file_door(d: Vector2) -> void:
	if _filed.has(d): return
	_filed[d] = true
	var k := Vector2i(floori(d.x / 10.0), floori(d.y / 10.0))
	if not _doors.has(k):
		_doors[k] = []
	_doors[k].append(d)


# what a street between open lots goes without
var _open_land := false          # the face _faces() is on now is one
var _later = null                # ... or a country road, and what the town would put there goes into this (edge_roads.gd)
const TOWN_ONLY := ["wirebin", "can", "mailbox", "firealarm", "newsboxes", "ventgrate", "utilitycover", "subway", "planter", "bikerack", "bench", "meter", "infokiosk", "bagpile",
	"bikedock", "cone", "barrier", "steamstack", "steam", "noparking", "oneway", "car_sedan", "car_suv", "car_van", "car_taxi"]

func _put(kind: String, at: Vector3, yaw: float, col := Color.WHITE, s := 1.0) -> void:
	if kind in AT_DOORS and near_door(Vector2(at.x, -at.z)):
		return
	if KEEP_CLEAR.has(kind) and _crowded(Vector2(at.x, -at.z)):
		return
	_put_xf(kind, Transform3D(Basis(Vector3.UP, yaw).scaled(Vector3.ONE * s), at), col)


# what the town puts by a junction: now, or once it gets there
func _put_at_junction(kind: String, at: Vector3, yaw: float, instead := "", instead_yaw := 0.0) -> void:
	var q := Vector2(at.x, -at.z)
	if not edge.lonely(q):
		_put(kind, at, yaw)
		return
	var was = _later
	_later = edge.group(q)
	_later.only = false
	_put(kind, at, yaw)
	if instead != "": _later.edge_items.append([instead, Transform3D(Basis(Vector3.UP, instead_yaw), at), Color.WHITE])
	_later = was


var _into = null                 # a list of its own for what is put down meanwhile, instead of xf
func _put_xf(kind: String, x: Transform3D, col := Color.WHITE) -> void:
	if _later != null and (kind in TOWN_ONLY or not _later.get("only", true)):
		_later.items.append([kind, x, col])
		return
	var cell := Vector2i(floori(x.origin.x / CELL), floori(x.origin.z / CELL))
	var all: Dictionary = xf if _into == null else _into
	if not all.has(kind):
		all[kind] = {}
	if not all[kind].has(cell):
		all[kind][cell] = []
	all[kind][cell].append([x, col])


# Sidewalk sheds (the scaffold tunnels New York puts over a footway while a facade is
# inspected or worked on): on a few faces of mid-rise and taller lots with a footway wide
# enough, a run of 3.05 m bays from the building line to half a metre short of the kerb.
var sheds: Array = []            # [face point a, t, nrm, s0, bays, depth]
const SHED_BAY := 3.05

var _sheds_planned := false

func _plan_sheds() -> void:
	if _sheds_planned:
		return
	_sheds_planned = true
	for f in P.get("faces", []):
		var pts := _line(f["p"])
		var sw: Array = f["sw"]
		for i in pts.size() - 1:
			var a := pts[i]; var b := pts[i + 1]
			var L := a.distance_to(b)
			var swi := float(sw[i]) if i < sw.size() else 0.0
			if L < 34.0 or swi < 2.6 or hsh(a.x, a.y, 90) > 0.22:
				continue
			var t := (b - a) / L
			var nrm := Vector2(-t.y, t.x)
			var mid := (a + b) * 0.5
			if not on_footway(mid + nrm * swi * 0.5):
				nrm = -nrm
				if not on_footway(mid + nrm * swi * 0.5):
					continue
			# a facade of four floors or more standing on or near the building line, all along:
			# the shed reaches back to it over any area
			var back := 0.0
			for fr in [0.3, 0.5, 0.7]:
				var found := -1.0
				for d in [0.4, 1.0, 1.6, 2.2, 2.8]:
					if _built_at(a + t * L * fr - nrm * d) >= 12.0:
						found = d
						break
				if found < 0.0:
					back = -1.0
					break
				back = maxf(back, found - 0.6)
			if back < 0.0:
				continue
			# most of the frontage, clear of the corners' signals and ramps
			var span := minf(L - 22.0, 18.0 + 30.0 * hsh(b.x, b.y, 91))
			var bays := floori(span / SHED_BAY)
			var s0 := (L - bays * SHED_BAY) * (0.35 + 0.3 * hsh(a.y, a.x, 92))
			var sh := [a - nrm * back, t, nrm, s0, bays, swi - 0.5 + back]
			sheds.append(sh)
			var c0: Vector2 = sh[0] + t * s0; var c1: Vector2 = c0 + t * bays * SHED_BAY
			var c2: Vector2 = c0 + nrm * sh[5]; var c3: Vector2 = c1 + nrm * sh[5]
			_grid_add(_shed_grid, Vector2(minf(minf(c0.x, c1.x), minf(c2.x, c3.x)), minf(minf(c0.y, c1.y), minf(c2.y, c3.y))),
				Vector2(maxf(maxf(c0.x, c1.x), maxf(c2.x, c3.x)), maxf(maxf(c0.y, c1.y), maxf(c2.y, c3.y))), sh)


# Street vendors by the avenue corners: a hot-dog cart under its umbrella at the kerb, and
# on the widest footways now and then a newsstand. Planned before the trees, which keep
# clear of them.
var vendors: Array = []          # [kind, Vector2, yaw]

func _plan_vendors() -> void:
	for f in P.get("faces", []):
		var pts := _line(f["p"])
		var hw: Array = f["hw"]; var sw: Array = f["sw"]
		for i in pts.size() - 1:
			var a := pts[i]; var b := pts[i + 1]
			var L := a.distance_to(b)
			var swi := float(sw[i]) if i < sw.size() else 0.0
			var road := (float(hw[i]) if i < hw.size() else 0.0) - swi
			if L < 30.0 or swi < 3.2 or road < 5.0:
				continue
			var t := (b - a) / L
			var nrm := Vector2(-t.y, t.x)
			var mid := (a + b) * 0.5
			if not on_footway(mid + nrm * swi * 0.5):
				nrm = -nrm
				if not on_footway(mid + nrm * swi * 0.5):
					continue
			var kerb := a + nrm * swi
			var yaw := _yaw_of(nrm) - PI * 0.5
			var h := hsh(a.x, a.y, 94)
			if h < 0.22 and _turn(pts, i, true):
				var q := kerb + t * 9.0 - nrm * 1.0
				if not in_shed(q, 1.0):
					vendors.append(["foodcart", q, yaw])
					_grid_add(_vendor_grid, q, q, vendors[-1])
			elif h < 0.4 and swi >= 3.8 and _turn(pts, i + 1, false):
				var q := kerb + t * (L - 9.5) - nrm * 1.3
				if not in_shed(q, 1.5):
					vendors.append(["newsstand", q, yaw])
					_grid_add(_vendor_grid, q, q, vendors[-1])


func _by_vendor(q: Vector2, r: float) -> bool:
	for v in _vendor_grid.get(Vector2i(floori(q.x / 10.0), floori(q.y / 10.0)), []):
		if (v[1] as Vector2).distance_to(q) < r:
			return true
	return false


# WHAT STANDS, AS THE STREETS KNOW IT. While the town goes up, other threads still choose the designs and hear the game's changes:
# the streets take each only when their turn has come (world.gd build), so they are the same however the threads run.
var stood := {}                  # W.mason.of, once the lots are planned
var game := {}                   # W.dyn and
var looks := {}                  # W.finishes, once the yards are dressed (W.streets_hear)
func _stands(bbl: String) -> Dictionary:
	return W.mason.stands(bbl) if game.has(bbl) else W.mason.of.get(bbl, {})


# The height of the building standing on the ground at p (0 where none): world.gd's index.
func _built_at(p: Vector2) -> float:
	if W.bidx.is_empty():
		W._bidx_build()
	# (typed throughout: the shore asks it on the main thread while the lots ask it on theirs)
	var near: Array = W.bidx.get(Vector2i(floori(p.x / 30.0), floori(p.y / 30.0)), [])
	for it: Array in near:
		var foot: float = it[1]
		if foot < 1.0 and (it[4] as Rect2).has_point(p) and Geometry2D.is_point_in_polygon(p, it[0]):
			var m: Dictionary = stood.get(it[3], {})
			if m.is_empty(): return float(it[2])
			for part: Array in W.mason.parts(m):
				if Geometry2D.is_point_in_polygon(p, part[0]): return part[1]
	return 0.0


func in_shed(q: Vector2, pad := 0.0) -> bool:
	_plan_sheds()
	for sh in _shed_grid.get(Vector2i(floori(q.x / 10.0), floori(q.y / 10.0)), []):
		var d: Vector2 = q - sh[0]
		var s: float = d.dot(sh[1]); var o: float = d.dot(sh[2])
		if s > sh[3] - pad and s < sh[3] + sh[4] * SHED_BAY + pad and o > -0.5 and o < sh[5] + pad:
			return true
	return false


# Sheds and vendors by 10 m cell (each entered in every cell its footprint, grown 3 m, touches),
# so a placement asks only its own cell
var _shed_grid: Dictionary = {}
var _vendor_grid: Dictionary = {}

func _grid_add(g: Dictionary, lo: Vector2, hi: Vector2, it) -> void:
	for cx in range(floori((lo.x - 3.0) / 10.0), floori((hi.x + 3.0) / 10.0) + 1):
		for cy in range(floori((lo.y - 3.0) / 10.0), floori((hi.y + 3.0) / 10.0) + 1):
			var k := Vector2i(cx, cy)
			if not g.has(k):
				g[k] = []
			g[k].append(it)


# Nothing small stands under a shed or crowds a vendor but the meters and hydrants at the kerb
const KEEP_CLEAR := {"mailbox": 1, "firealarm": 1, "newsboxes": 1, "can": 1, "wirebin": 1, "bench": 1, "planter": 1,
	"bikerack": 1, "namepost": 1, "noparking": 1, "oneway": 1, "sign": 1, "post": 1}

func _crowded(p: Vector2) -> bool:
	if in_shed(p, 0.3):
		return true
	for v in _vendor_grid.get(Vector2i(floori(p.x / 10.0), floori(p.y / 10.0)), []):
		if (v[1] as Vector2).distance_to(p) < 2.0:
			return true
	return false


func _place_sheds() -> void:
	if sheds.is_empty():
		return
	for sh in sheds:
		var a: Vector2 = sh[0]; var t: Vector2 = sh[1]; var nrm: Vector2 = sh[2]
		var s0: float = sh[3]; var bays: int = sh[4]; var depth: float = sh[5]
		var b := Basis(Vector3.UP, _yaw_of(nrm) - PI * 0.5) * Basis.from_scale(Vector3(1.0, 1.0, depth / 3.0))
		# the part's x runs along +t or -t by the face's side; its posts are on its -x end
		var fwd := Vector2(nrm.y, -nrm.x).dot(t) > 0.0
		for k in bays:
			var c := a + t * (s0 + (k + 0.5) * SHED_BAY) + nrm * depth * 0.5
			_put_xf("shed_bay", Transform3D(b, g3(c.x, c.y, KERB_H)))
		var e1 := a + t * (s0 + bays * SHED_BAY) + nrm * depth * 0.5
		var e0 := a + t * s0 + nrm * depth * 0.5
		_put_xf("shed_end", Transform3D(b, g3((e1 if fwd else e0).x, (e1 if fwd else e0).y, KERB_H)))
		_put_xf("shed_cap", Transform3D(b, g3((e0 if fwd else e1).x, (e0 if fwd else e1).y, KERB_H)))


# A camera eye below roof height inside a parked car's body is moved out sideways, 0.6 m
# clear of it (world.eye_outside calls this for pictures).
func eye_clear_of_cars(pt: Vector2, eye_y: float) -> Vector2:
	if eye_y > 2.8:
		return pt
	var cell := Vector2i(floori(pt.x / CELL), floori(-pt.y / CELL))
	for kind in LIFE_CARS:
		for dx in [-1, 0, 1]:
			for dz in [-1, 0, 1]:
				for it in parked(kind).get(cell + Vector2i(dx, dz), []):
					var x: Transform3D = it[0]
					var c := Vector2(x.origin.x, -x.origin.z)
					var fwd := Vector2(-x.basis.z.x, x.basis.z.z).normalized()
					var side := Vector2(-fwd.y, fwd.x)
					var d := pt - c
					var half := _car_len(kind) * 0.5 + 0.3
					if absf(d.dot(fwd)) < half and absf(d.dot(side)) < 1.25:
						var to := c + fwd * d.dot(fwd) + side * (1.85 if d.dot(side) >= 0.0 else -1.85)
						print("SHOT WARNING: camera inside a parked ", kind, " at ", pt, ", moved to ", to)
						return to
	# nor inside a tree's trunk (street, park and yard trees)
	for kind in TREES + ["park_fir"]:
		for dx in [-1, 0, 1]:
			for dz in [-1, 0, 1]:
				for it in xf.get(kind, {}).get(cell + Vector2i(dx, dz), []):
					var o: Vector3 = (it[0] as Transform3D).origin
					var c := Vector2(o.x, -o.z)
					if c.distance_to(pt) < 0.7:
						var away := (pt - c).normalized() if pt != c else Vector2(1, 0)
						var to := c + away * 1.2
						print("SHOT WARNING: camera inside a tree at ", pt, ", moved to ", to)
						return to
	return pt


# For life's pedestrians: what stands on the footways, as [Vector2 centre (payload frame),
# radius m] to walk round. Built once after the furniture is placed; world's lamps included.
const OBSTACLE_R := {"park_fir": 0.4, "park_lantern": 0.22, "park_border": 0.65, "treepit": 0.75, "hydrant": 0.3, "hydrant_aged": 0.3, "planter": 0.6, "bench": 1.0,
	"newsstand": 1.8, "wirebin": 0.35, "can": 0.3, "meter": 0.2, "newsboxes": 0.7, "mailbox": 0.4,
	"bikerack": 1.0, "foodcart": 1.2, "shelter": 2.1, "signal": 0.25, "namepost": 0.12, "sign": 0.12, "busstop": 0.15,
	"post": 0.15, "noparking": 0.12, "oneway": 0.12, "firealarm": 0.2, "subway": 2.0, "granitebench": 1.0,
	"entry_garden": 1.3, "plazaplanter": 1.6, "infokiosk": 0.7, "bagpile": 0.8}
var _obstacles: Array = []

func footway_obstacles() -> Array:
	if not _obstacles.is_empty():
		return _obstacles
	for kind in OBSTACLE_R:
		for cell in xf.get(kind, {}):
			for it in xf[kind][cell]:
				_obstacle(kind, it[0])
	for bbl in yards:
		for it in yards[bbl].get("items", []):
			if OBSTACLE_R.has(it[0]):
				_obstacle(it[0], it[1])
	for kind in ["lamp", "lamp_tall"]:
		for cell in W.prop_xf.get(kind, {}):
			for x in W.prop_xf[kind][cell]:
				_obstacles.append([Vector2(x.origin.x, -x.origin.z), 0.25])
	# the shed posts: a row along the kerb side of each run
	for sh in sheds:
		var a: Vector2 = sh[0]; var t: Vector2 = sh[1]; var nrm: Vector2 = sh[2]
		for k in int(sh[4]) + 1:
			var s: float = sh[3] + k * SHED_BAY
			_obstacles.append([a + t * s + nrm * (sh[5] - 0.12), 0.12])
			_obstacles.append([a + t * s + nrm * 0.15, 0.12])
	return _obstacles


# The generator's block faces now and then carry a bogus segment, a chord hundreds of metres
# long across the town (6 in the classic plan, up to 724 m). A segment counts only if
# footway lies beside it along most of its length; else its footway width is zeroed and
# every face loop skips it. On streets' own copy of the payload (world's P is untouched).
func _clean_faces() -> void:
	var faces: Array = P.get("faces", []).duplicate(true)
	var dropped := 0
	for f in faces:
		var pts := _line(f["p"])
		var sw: Array = f["sw"]
		for i in pts.size() - 1:
			var a := pts[i]; var b := pts[i + 1]
			var L := a.distance_to(b)
			if L < 150.0 or i >= sw.size():
				continue
			var t := (b - a) / L
			var nrm := Vector2(-t.y, t.x)
			var w := maxf(float(sw[i]) * 0.5, 0.8)
			var ok := 0
			for k in 5:
				var p := a + t * L * (0.1 + 0.2 * k)
				if on_footway(p + nrm * w) or on_footway(p - nrm * w):
					ok += 1
			if ok < 4:
				sw[i] = 0.0
				dropped += 1
	P = P.duplicate()
	P["faces"] = faces
	if dropped > 0:
		print("STREETS faces: ", dropped, " bogus segment(s) skipped")


# One placed item as obstacle circles: a long one (a fenced tree pit, a bench, a rack, a
# kiosk) as 2-4 circles along its long axis, radius half its width + 0.15 m, from its mesh's
# footprint; a round or small one as one circle.
const LONG_OBSTACLES := ["treepit", "bench", "bikerack", "newsstand", "foodcart", "shelter", "granitebench", "plazaplanter", "entry_garden", "newsboxes", "subway"]
var _foot: Dictionary = {}

func _obstacle(kind: String, x: Transform3D) -> void:
	var o := Vector2(x.origin.x, -x.origin.z)
	if not kind in LONG_OBSTACLES:
		_obstacles.append([o, OBSTACLE_R[kind]])
		return
	if not _foot.has(kind):
		var m := _merged(kind)
		_foot[kind] = m.get_aabb() if m != null else AABB(Vector3(-0.5, 0, -0.5), Vector3(1, 1, 1))
	var bb: AABB = _foot[kind]
	# the footprint's axes in the payload frame (local x, local z), scaled with the instance
	var ax := x.basis.x; var az := x.basis.z
	var lx := bb.size.x * ax.length(); var lz := bb.size.z * az.length()
	var cx := x * bb.get_center()
	var c := Vector2(cx.x, -cx.z)
	var long_dir := Vector2(ax.x, -ax.z).normalized() if lx >= lz else Vector2(az.x, -az.z).normalized()
	var long_len := maxf(lx, lz); var short_len := minf(lx, lz)
	if long_len < short_len * 1.3:
		# square-ish (a tree pit): a circle on each quadrant covers it to the corners
		var side := Vector2(-long_dir.y, long_dir.x)
		var q := long_len * 0.25
		for sx in [-1.0, 1.0]:
			for sy in [-1.0, 1.0]:
				_obstacles.append([c + long_dir * sx * q + side * sy * short_len * 0.25, q * 1.414 + 0.15])
		return
	var n := clampi(roundi(long_len / maxf(short_len, 0.3)), 2, 4)
	var r := short_len * 0.5 + 0.15
	for k in n:
		var f := (k + 0.5) / n - 0.5
		_obstacles.append([c + long_dir * f * (long_len - short_len), r])


# The angle (radians) the face line turns at vertex i.
func _bend(pts: PackedVector2Array, i: int) -> float:
	var d0 := (pts[i] - pts[i - 1]).normalized()
	var d1 := (pts[i + 1] - pts[i]).normalized()
	return acos(clampf(d0.dot(d1), -1.0, 1.0))


# May a car park here (centre q, the kerb along t, the road toward nrm)? Not within 6 m of a
# crossing's stripes (nor on them), and wholly in the parking lane: its kerb side by the
# footway, its own body off it.
var _cross_grid: Dictionary = {}

func _may_park(q: Vector2, t: Vector2, nrm: Vector2, clen: float) -> bool:
	if _cross_grid.is_empty():
		_cross_grid[Vector2i(1 << 20, 0)] = []
		for cr in crossings:
			var c: Vector2 = cr[0]
			var k := Vector2i(floori(c.x / 25.0), floori(c.y / 25.0))
			if not _cross_grid.has(k):
				_cross_grid[k] = []
			_cross_grid[k].append(cr)
	var k0 := Vector2i(floori(q.x / 25.0), floori(q.y / 25.0))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for cr in _cross_grid.get(k0 + Vector2i(dx, dy), []):
				var c: Vector2 = cr[0]; var u: Vector2 = cr[1]; var half: float = cr[2]
				var e := Geometry2D.get_closest_point_to_segment(q, c - u * (half + 1.0), c + u * (half + 1.0))
				# the stripes are 3 m wide (1.5 m either side), the stop line 3.7 m back
				if q.distance_to(e) < clen * 0.5 + 1.5 + 6.0:
					return false
	if on_footway(q) or on_footway(q - nrm * 0.6) or plan.in_plaza(q):
		return false
	for e: float in [-0.55, 0.55]:
		if plan.in_plaza(q + t * clen * e + nrm) or plan.in_plaza(q + t * clen * e - nrm):
			return false
	if not on_footway(q - nrm * 1.6):
		return false
	return true


# A car's length from its kit model (the life step's bodies), measured once.
var _car_lens: Dictionary = {}

func _car_len(kind: String) -> float:
	if _car_lens.has(kind):
		return _car_lens[kind]
	var box := AABB()
	var first := true
	for part in _kit.get(kind, []):
		var bb: AABB = (part[1] as Transform3D) * (part[0] as Mesh).get_aabb()
		box = bb if first else box.merge(bb)
		first = false
	var l := 4.8 if first else maxf(box.size.x, box.size.z)
	_car_lens[kind] = l
	return l


func _yaw_of(dir: Vector2) -> float:
	# Godot yaw that turns payload +x to dir (counter-clockwise in the payload frame)
	return atan2(dir.y, dir.x)


const CAR_COLS := [Color(0.92, 0.92, 0.9), Color(0.05, 0.05, 0.06), Color(0.55, 0.56, 0.58), Color(0.3, 0.31, 0.33),
	Color(0.1, 0.15, 0.3), Color(0.5, 0.06, 0.05), Color(0.62, 0.58, 0.5), Color(0.15, 0.25, 0.18), Color(0.8, 0.8, 0.82), Color(0.08, 0.08, 0.1)]
# parked cars are the life step's car models (assets/life, blender/life_kit.py), drawn with its
# car shader: one car kit for the moving and the parked
const CARS := ["car_sedan", "car_sedan", "car_sedan", "car_suv", "car_suv", "car_van"]
const TREES := ["tree_plane", "tree_plane_y", "tree_locust", "tree_locust_y", "tree_pear", "tree_pear_y"]
const TREE_SHADOW := 450.0       # metres: LOD trees cast shadows inside, not beyond
const CAR_SHADE := 300.0         # metres to a 150 m cell's centre: parked cars farther off (194 m and more) are the simplified car (_batch)
const TREE_FAR := 700.0          # metres: beyond, a tree draws its coarse far copy
const TREE_LIT := TREE_FAR       # which of a tree's copies stands in the bounced light, by where its range begins (_spare_light)
const TREE_NEAR := 120.0         # metres: the full tree inside, its light LOD beyond
const ONE_ROW := 3.9             # metres from kerb to middle: a street this wide has one parked row (2.2 m) and two ways of 2.7 m
const LIFE_CARS := ["car_sedan", "car_suv", "car_van", "car_taxi", "car_hatch"]
const FULL := 0.94               # the share of the places at a kerb that are taken in the photographic look
# Its paints, as a screen shows them, and their shares: white 26 of a hundred cars in New York, black 23, grey 23, silver 8
# (iSeeCars 2023), the rest mostly blue and red.
# (A white of .87 was drawn as pure white from the roof to the sills: a car's sunlit roof measures 235 to 245 in photographs. And a
# red at full strength was the first thing seen in a street: real ones are darker, and few.)
const PAINTS := [[Color(0.815, 0.815, 0.805), 0.19], [Color(0.765, 0.755, 0.735), 0.08], [Color(0.155, 0.158, 0.168), 0.22], [Color(0.27, 0.275, 0.285), 0.14],
	[Color(0.40, 0.405, 0.415), 0.11], [Color(0.61, 0.615, 0.625), 0.09], [Color(0.125, 0.155, 0.25), 0.07], [Color(0.20, 0.28, 0.42), 0.02],
	[Color(0.40, 0.105, 0.10), 0.02], [Color(0.28, 0.11, 0.11), 0.02], [Color(0.14, 0.205, 0.175), 0.02], [Color(0.52, 0.49, 0.44), 0.02]]


# WHAT STANDS ON THE STREETS, IN STEPS TOO: `load_kit` (the pieces), `place` (where each stands, lists only), `_commit` (they are put up),
# `dress_yards` (what the lots' open ground is, lists only), `_flush_yards` (it is put up).
func load_kit() -> void:
	var kit := {}
	for k in KIT_PARTS:
		kit[k] = _kit_part("res://props/street_kit/%s.glb" % k)
		if k in KIT_LODS: kit[k + "_lod"] = _kit_part("res://props/street_kit/%s_lod.glb" % k)
		await W.breathe("kit " + k)
	for kind in ["entry_garden","weedbrush","receiver","genset"]:
		kit[kind] = _kit_part("res://kit/%s.glb" % kind)
		await W.breathe("kit " + kind)
	kit["lamp"] = _kit_part("res://props/street_lamp_01/street_lamp_01.gltf")
	await W.breathe("kit lamp")
	# parked cars: life's own meshes from cars.bin (life_meshes.gd, no resource loader: the
	# glb's materials compiled a shader variant at load, ~230 ms), the glb if it is missing
	for k in LIFE_CARS:
		var bm: Mesh = LM.mesh(k)
		kit[k] = [[bm, Transform3D.IDENTITY, null]] if bm != null else _kit_part("res://life/%s.glb" % k)
	# the CC0 hydrant file holds two side by side, 0.6 m apart: a fresh one and an aged one
	await W.breathe("kit cars")
	var hyd := _kit_part("res://props/fire_hydrant/fire_hydrant.gltf")
	await W.breathe("kit hydrant")
	for hk in ["hydrant", "hydrant_aged"]:
		kit[hk] = []
		for pt in hyd:
			var x0: Transform3D = pt[1]
			if (x0.origin.x < 0.0) == (hk == "hydrant"):
				kit[hk].append([pt[0], x0.translated(Vector3(-x0.origin.x, 0, 0)), pt[2]])
	kit["bin"] = _kit_part("res://props/metal_trash_can/metal_trash_can.gltf")
	await W.breathe("kit bin")
	kit["manhole"] = _kit_part("res://props/water_manhole_cover/water_manhole_cover.gltf")
	await W.breathe("kit manhole")
	for sp in TREES:
		kit[sp] = _kit_part("res://props/street_kit/%s.glb" % sp)
		kit[sp + "_lod"] = _kit_part("res://props/street_kit/%s_lod.glb" % sp)
		await W.breathe("kit " + sp)
	var plume := ArrayMesh.new()
	var pa := []
	pa.resize(Mesh.ARRAY_MAX)
	var pv := PackedVector3Array(); var pu := PackedVector2Array(); var pi_ := PackedInt32Array()
	for k in 2:
		var d := Vector3(1, 0, 0) if k == 0 else Vector3(0.5, 0, 0.87)
		for j in 5:
			var o := pv.size()
			for s: float in [0.0, 1.0]:
				pv.append(d * (s - 0.5) * (0.8 + j * 0.75) + Vector3.UP * j * 1.5); pu.append(Vector2(s, j / 4.0))
			if j > 0: pi_.append_array([o - 2, o - 1, o, o - 1, o + 1, o])
	pa[Mesh.ARRAY_VERTEX] = pv; pa[Mesh.ARRAY_TEX_UV] = pu; pa[Mesh.ARRAY_INDEX] = pi_
	plume.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, pa)
	kit["steam"] = [[plume, Transform3D.IDENTITY, _shader("res://steam.gdshader", {"noise": _noise_tex(0.03, 91)})]]
	# leaf litter under every tree, shown by the season (litter.gdshader)
	var lq := PlaneMesh.new()
	lq.size = Vector2(7.0, 7.0)
	var lm := ArrayMesh.new()
	lm.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, lq.get_mesh_arrays())
	kit["litter"] = [[lm, Transform3D.IDENTITY, _shader("res://litter.gdshader", {})]]
	_kit = kit
	await W.breathe("kit litter")
	for k in LIFE_CARS: _car_len(k)      # (the parking reads the cars' lengths)
	_commit_materials()


func place() -> void:
	_lap("")
	for kind: String in LIFE_CARS: _car_len(kind)      # (written once, here: later on the lots ask for them while the main thread does)
	# sidewalk sheds first: the street trees along their runs are not planted
	_plan_sheds()
	_plan_vendors()
	street_trees = street_trees.filter(func(st): return not near_door(st[0],2.65))
	if not sheds.is_empty() or not vendors.is_empty():
		street_trees = street_trees.filter(func(st): return not in_shed(st[0], 1.0) and not _by_vendor(st[0], 2.6))
	# the generator's own trees (parks, squares, yards): bigger, freer, a mix of greens
	for q in P["points"].get("tree", []):
		# not against a building: the trunk and a 2 m ring round it clear of every wall
		var tp := Vector2(q[0], q[1])
		if _in_garden(tp):
			continue
		var walled := _built_at(tp) > 0.0
		for k in 6:
			if walled:
				break
			walled = _built_at(tp + Vector2(cos(k * TAU / 6.0), sin(k * TAU / 6.0)) * 2.0) > 0.0
		if walled:
			continue
		var tc := Color(0.85 + 0.3 * hsh(q[0], q[1], 68), 0.9 + 0.2 * hsh(q[0], q[1], 69), 0.8 + 0.3 * hsh(q[1], q[0], 70))
		var sp: String = "tree_plane" if hsh(q[0], q[1], 78) < 0.6 else "tree_locust"
		_put(sp, g3(q[0], q[1], KERB_H), hsh(q[0], q[1], 75) * TAU, tc, 0.95 + 0.35 * hsh(q[0], q[1], 76))
	await W.breathe("trees")
	for st in street_trees:
		var q: Vector2 = st[0]
		# one planting a face: the face's leaf tint, each tree a shade off it
		var lt := 0.83 + 0.31 * hsh(q.x,q.y,65)
		# (its alpha tells the photographic look that it stands on a street: tree_form.gdshaderinc tree_grown)
		var tc := Color(lt * (0.95 + 0.1 * hsh(q.x, q.y, 66)), lt, lt * (0.85 + 0.25 * hsh(st[3].y, st[3].x, 67)), 0.5)
		# a third of the plantings are young trees, a size and a level of branching less
		var young: bool = st[5]
		if st[6] >= 0 and hsh(q.y, q.x, 383) < 0.5:
			_later = edge.group(q, st[6])      # (half of a country road's trees come with the town)
			_later.only = false
		_put(st[4] + ("_y" if young else ""), g3(q.x, q.y, KERB_H), st[2], tc, (1.0 if young else 0.85) * clampf(st[1], 0.8, 1.15))
		if not plan.thin_at(q): _put("treepit", g3(q.x, q.y, KERB_H), _yaw_of(st[3]))
		_later = null
	for items in [shore_items, beach_items]:
		if is_same(items, beach_items): _into = _plain_things
		for it in items:
			_put(it[0], g3(it[1].x, it[1].y, it[5] if it.size() > 5 else 0.07), it[2], it[3], it[4])
	_into = null
	for q in P["points"].get("tree", []):
		if _in_garden(Vector2(q[0],q[1])):
			continue
		_put("litter", g3(q[0], q[1], KERB_H + 0.035), hsh(q[0], q[1], 80) * TAU)
	for st in street_trees:
		var q2: Vector2 = st[0]
		_put("litter", g3(q2.x, q2.y, KERB_H + 0.02), hsh(q2.x, q2.y, 80) * TAU, Color.WHITE, 0.7)
	_lap("trees")
	await _faces()
	_open_land = false
	_later = null
	_lap("faces")
	await W.breathe("faces")
	await _stations()
	_lap("stations")
	await W.breathe("stations")
	_corner_posts()
	_tactiles()
	_lap("posts")
	await W.breathe("posts")
	_waterfront()
	_lap("waterfront")
	await W.breathe("waterfront")
	_into = _plain_things
	_harbour()
	_into = null
	_lap("harbour")
	await W.breathe("harbour")
	_parks()
	_lap("parks")
	await W.breathe("parks")
	for q in P["points"].get("bench", []):
		if _in_garden(Vector2(q[0],q[1])):
			continue
		var yaw := deg_to_rad(float(q[2])) if q.size() > 2 else hsh(q[0], q[1]) * TAU
		_put("bench", g3(q[0], q[1], KERB_H + 0.02), yaw)
	# manholes down the carriageways, a few per block
	for key in ["centerline0", "centerline1", "centerline2"]:
		for line in P["lines"].get(key, []):
			var l := _line(line)
			for i in l.size() - 1:
				var a := l[i]; var b := l[i + 1]
				var L := a.distance_to(b)
				var s := 8.0 + 20.0 * hsh(a.x, a.y, 5)
				while s < L - 4.0:
					var t := (b - a) / L
					var side := 1.6 if hsh(a.x + s, a.y, 6) < 0.5 else -1.6
					var p := a + t * s + Vector2(-t.y, t.x) * side
					# (pressed flat, its tread 8 mm over the road's top sheet: as it was it stood there like a coin, 5 cm high)
					_put_xf("manhole", Transform3D(Basis(Vector3.UP, hsh(p.x, p.y) * TAU) * Basis.from_scale(Vector3(1.0, 0.35, 1.0)), g3(p.x, p.y, 0.041)), Color.WHITE)
					s += 35.0 + 30.0 * hsh(p.x, p.y, 7)
	_lap("benches_manholes")
	await W.breathe("benches_manholes")
	_place_sheds()
	_median_items()
	_plaza_furniture()
	for v in vendors:
		var id: int = edge.by(v[1])
		_later = edge.group(v[1], id) if id >= 0 else null
		if id >= 0: _later.only = false
		_put(v[0], g3(v[1].x, v[1].y, KERB_H), v[2])
		_later = null
	_lap("sheds_vendors")


# (the lots as the generator made them: what the game has changed is heard after, W.set_dyn, and dressed as its building goes up)
func dress_yards() -> void:
	_lap("")
	_index_lots()
	_open_shown = _opens()
	# vacant lots are many and far between: dressed nearest the camera first over the
	# next frames (all at once for a picture)
	var one_shot := false
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--shot="):
			one_shot = true
	for a in OS.get_cmdline_user_args():
		if a == "--lazy-yards":      # measure the game's path in a picture run
			one_shot = false
	_flush_queued = true       # one flush of them all below, none between the slices
	for p in P["parcels"]:
		var bbl := str(p["bbl"])
		if not one_shot and _lot_cls.get(bbl, "") == "land" and _lot_footprints(bbl).is_empty() and not game.has(bbl):
			_vac_queue.append(bbl)
			continue
		var y := _yard(bbl)
		if not y.is_empty():
			yards[bbl] = y
			_mark(bbl)
	_lap("yard_items")


# Along every block face: parked cars in the kerb lane, hydrants, bins and signals at the
# corners, a sign now and then.
func _faces() -> void:
	var known := []
	for f in P.get("faces", []):
		_later = null
		await W.breathe("faces")
		var pts := _line(f["p"])
		var hw: Array = f["hw"]; var sw: Array = f["sw"]
		var n := pts.size()
		for i in n - 1:
			var a := pts[i]; var b := pts[i + 1]
			var L := a.distance_to(b)
			var swi := float(sw[i]) if i < sw.size() else 0.0
			var hwi := float(hw[i]) if i < hw.size() else 0.0
			if L < 6.0 or swi < 1.5:
				continue
			var t := (b - a) / L
			var nrm := Vector2(-t.y, t.x)
			var mid := (a + b) * 0.5
			if not on_footway(mid + nrm * swi * 0.5):
				nrm = -nrm
				if not on_footway(mid + nrm * swi * 0.5):
					continue
			_open_land = plan.thin_at(mid - nrm * 8.0)
			var wild: int = edge.road(a, b)
			_later = edge.group(mid, wild) if wild >= 0 else null
			# is each end a real corner (the face turns), or does the face run on (a curve)?
			var c0 := _turn(pts, i, true)
			var c1 := _turn(pts, i + 1, false)
			var s0 := 8.0 if c0 else 0.0
			var s1 := L - (8.0 if c1 else 0.0)
			var road := hwi - swi             # the carriageway's half, kerb to centre
			var kerb := a + nrm * swi
			if _roads != null: known.append([kerb, t, L])
			# (the bus stops come later, where the buses wait: put_stops)
			# a hydrant near one corner; its kerb stays clear
			var hyd := -100.0
			if L > 20.0:
				hyd = (s0 + 4.0) if hsh(b.x, b.y, 12) < 0.5 else (s1 - 4.0)
				var q := kerb + t * hyd - nrm * 0.45
				_put("hydrant_aged" if hsh(q.x, q.y, 93) < 0.35 else "hydrant", g3(q.x, q.y, KERB_H), _yaw_of(t))
			# bins and signals at corners
			if c0 and hsh(a.x, a.y, 13) < 0.6:
				var q := kerb + t * 3.0 - nrm * 0.55
				_put("wirebin", g3(q.x, q.y, KERB_H), hsh(q.x, q.y) * TAU, Color.WHITE, 0.88)
			# a pair of galvanized cans at a building's front now and then (put out by the door)
			if L > 15.0 and swi >= 2.5 and hsh(a.x, a.y, 20) < 0.14:
				for j in 2:
					var q := a + t * (L * 0.55 + j * 0.62) + nrm * 0.4
					_put("can", g3(q.x, q.y, KERB_H), hsh(q.x, q.y, 21) * TAU)
			# a blue mailbox and a red fire-alarm pedestal at some corners
			if c1 and swi >= 2.8 and hsh(b.x, b.y, 22) < 0.3:
				var q := _off_trees(kerb + t * (L - 6.0) - nrm * 0.6, t, 0.3)
				_put("mailbox", g3(q.x, q.y, KERB_H), _yaw_of(-nrm) - PI * 0.5)
			if c0 and hsh(a.x, a.y, 23) < 0.16:
				var q := _off_trees(kerb + t * 8.5 - nrm * 0.5, t, 0.2)
				_put("firealarm", g3(q.x, q.y, KERB_H), _yaw_of(t))
			# set into the walk: a shop's steel cellar doors against its front, a vent grate
			# on an avenue's wide footway, small utility covers anywhere
			var shop := ""
			if L > 14.0 and swi >= 2.6:
				shop = _lot_at(a + t * (L * 0.5) - nrm * 1.5)
			if shop != "" and _lot_cls.get(shop, "") == "retail" and hsh(a.x, a.y, 101) < 0.55:
				var cs := s0 + 3.0 + (s1 - s0 - 6.0) * hsh(b.x, b.y, 102)
				var q := a + t * cs + nrm * 0.8
				if on_footway(q) and not near_door(q, 1.6) and not in_shed(q):
					_put("cellardoor", g3(q.x, q.y, KERB_H), _yaw_of(t))
			if road >= 5.0 and swi >= 3.8 and L > 40.0 and hsh(a.x, a.y, 103) < 0.25:
				var q := a + t * (s0 + (s1 - s0) * (0.3 + 0.4 * hsh(a.y, b.x, 104))) + nrm * 1.65
				if on_footway(q) and not in_shed(q):
					_put("ventgrate", g3(q.x, q.y, KERB_H), _yaw_of(t))
			if L > 10.0:
				for u in int(1 + 2 * hsh(b.x, a.y, 105)):
					var q := a + t * (s0 + (s1 - s0) * hsh(a.x + u, b.y, 106)) + nrm * swi * (0.3 + 0.4 * hsh(b.y, a.x + u, 107))
					if on_footway(q):
						_put("utilitycover", g3(q.x, q.y, KERB_H), _yaw_of(t) + PI * 0.5 * float(u))
			# a fire department connection on the wall of a taller building
			if L > 12.0 and hsh(a.x, a.y, 24) < 0.5:
				var sp_at := a + t * (L * 0.4)
				var lot := _lot_at(sp_at - nrm * 1.0)
				if lot != "" and int(_lot_floors.get(lot, 0)) >= 5 and not W.mason.of.has(lot):
					var q := sp_at + nrm * 0.02
					_put("standpipe", g3(q.x, q.y, KERB_H), _yaw_of(nrm) - PI * 0.5)
			# subway stairs on the avenues, now and then, besides the stations'
			if road >= 7.0 and swi >= 3.4 and L > 50.0 and hsh(a.x, a.y, 25) < 0.22:
				var q := a + nrm * (swi * 0.5 - 0.1) + t * (L * 0.35)
				if on_footway(q):
					_clear_around(q, 3.2)
					_put("subway", g3(q.x, q.y, KERB_H), _yaw_of(t) - PI * 0.5)
			# newspaper boxes by the corner on a good footway, their windows to the walk
			if c0 and swi >= 2.8 and hsh(a.x, a.y, 19) < 0.45:
				var q := _off_trees(kerb + t * 5.0 - nrm * 0.6, t, 0.8)
				_put("newsboxes", g3(q.x, q.y, KERB_H), _yaw_of(t) + PI)
			# a signalled corner on the busier streets: the mast arm reaches out over the
			# carriageway (the kit's +y) and the heads face the traffic coming up to the corner.
			# The kit's +x lies along +t or -t by the face's winding: the lenses look along the
			# kit's -x, so the signal stands at the end the traffic is driving toward.
			var kx := Vector2(nrm.y, -nrm.x)
			var sig_end_b := kx.dot(t) > 0.0
			var sig_corner := c1 if sig_end_b else c0
			var signalled := sig_corner and road >= 5.5
			if signalled:
				var q := (kerb + t * (L - 1.2) if sig_end_b else kerb + t * 1.2) - nrm * 0.45
				_put_at_junction("signal", g3(q.x, q.y, KERB_H), _yaw_of(nrm) - PI * 0.5, "sign", _yaw_of(-t if sig_end_b else t) - PI * 0.5)
			# street-name blades on a post at the other corners, a stop sign on the minor streets
			if c0 and not (signalled and not sig_end_b) and hsh(a.x, a.y, 16) < 0.7:
				var q := kerb + t * 2.2 - nrm * 0.5
				_put("namepost", g3(q.x, q.y, KERB_H), _yaw_of(t) - PI * 0.5)
			if c1 and road < 5.5 and hsh(b.x, b.y, 17) < 0.6:
				var q := kerb + t * (L - 2.0) - nrm * 0.4
				_put("sign", g3(q.x, q.y, KERB_H), _yaw_of(-t) - PI * 0.5)
			# parking rules mid-block, and a one-way sign now and then near a corner
			if L > 30.0 and hsh(a.x, a.y, 15) < 0.45:
				var q := _off_trees(kerb + t * (L * 0.3) - nrm * 0.35, t, 0.1)
				_put("noparking", g3(q.x, q.y, KERB_H), _yaw_of(-t) - PI * 0.5)
			if c0 and L > 25.0 and hsh(a.x, a.y, 18) < 0.18:
				var q := _off_trees(kerb + t * 6.0 - nrm * 0.35, t, 0.1)
				_put("oneway", g3(q.x, q.y, KERB_H), _yaw_of(nrm) - PI * 0.5)
			# a kerb drain in the gutter just short of each corner
			if road >= 3.0:
				for ds: float in ([5.5] if c0 else []) + ([L - 5.5] if c1 else []):
					var q := kerb + t * ds + nrm * 0.3
					_put("drain", g3(q.x, q.y, 0.048), _yaw_of(t))      # (its dark bottom, 6 mm up, over the sheets of photo_streets.gd)
			# at the back of a wide footway: benches facing the street, planters, a bike rack
			if swi >= 3.5 and L > 30.0:
				var fs := 14.0 + 6.0 * hsh(a.x, a.y, 71)
				while fs < L - 12.0:
					var q := a + t * fs + nrm * 0.85
					var kk := hsh(q.x, q.y, 72)
					if on_footway(q) and absf(fs - hyd) > 2.0:
						if kk < 0.45:
							_put("bench", g3(q.x, q.y, KERB_H), _yaw_of(nrm) - PI * 0.5)
						elif kk < 0.8:
							_put("planter", g3(q.x, q.y, KERB_H), _yaw_of(t), Color.WHITE, 0.8)
						else:
							_put("bikerack", g3(q.x, q.y, KERB_H), _yaw_of(t))
					fs += 20.0 + 14.0 * hsh(q.x, q.y, 73)
			# road works now and then: a fenced trench in the parking lane
			var works := -100.0
			if L > 45.0 and road >= 5.0 and hsh(a.x, a.y, 74) < 0.05:
				works = L * 0.5
				for co in [[-5.0, 0.35], [5.0, 0.35], [-5.0, 2.55], [5.0, 2.55], [-2.5, 2.7], [2.5, 2.7]]:
					var q: Vector2 = kerb + t * (works + co[0]) + nrm * co[1]
					_put("cone", g3(q.x, q.y, 0.045), hsh(q.x, q.y) * TAU)
				var bq := kerb + t * works + nrm * 2.75
				_put("barrier", g3(bq.x, bq.y, 0.045), _yaw_of(t))
				if _lane_kind(a, road) == "":
					# half of them are a leaking steam main: the striped stack over the hole, and its plume
					var sq := kerb + t * (works + 1.6) + nrm * 1.3
					if hsh(a.y, a.x, 341) < 0.6:
						_put("steamstack", g3(sq.x, sq.y, 0.045), 0.0)
						_put("steam", g3(sq.x, sq.y, 2.65), hsh(sq.x, sq.y) * TAU)
			elif L > 40.0 and road >= 4.4 and _lane_kind(a, road) == "" and hsh(a.x, a.y, 342) < 0.12:
				# a bike share dock in the parking lane, its rail at the kerb
				works = L * (0.35 + 0.3 * hsh(a.y, b.x, 343))
				if absf(works - hyd) > 6.0 and _may_park(kerb + t * works + nrm * 1.15, t, nrm, 6.0):
					var dq := kerb + t * works + nrm * 1.05
					_put("bikedock", g3(dq.x, dq.y, 0.05), _yaw_of(-nrm) - PI * 0.5)
				else:
					works = -100.0
			# an information kiosk on an avenue's wide footway, and the bags put out along a side street
			if road >= 5.0 and swi >= 3.4 and L > 45.0 and hsh(a.x, a.y, 344) < 0.2:
				var kq := _off_trees(kerb + t * (L * 0.62) - nrm * 0.6, t, 0.55)
				if not near_door(kq, 2.0) and not in_shed(kq, 0.8) and not _crowded(kq):
					_put("infokiosk", g3(kq.x, kq.y, KERB_H), _yaw_of(nrm))
			elif road < 5.0 and swi >= 2.2 and L > 25.0 and hsh(a.x, a.y, 345) < 0.3:
				var gq := kerb + t * (s0 + (s1 - s0) * (0.25 + 0.5 * hsh(b.y, a.x, 346))) - nrm * 0.5
				gq = _off_trees(gq, t, 1.0)
				var gl := _lot_at(a + t * (gq - kerb).dot(t) - nrm * 1.5)
				if gl != "" and _lot_cls.get(gl, "land") != "land" and not near_door(gq, 1.8) and not in_shed(gq, 0.8) and not _crowded(gq):
					_put("bagpile", g3(gq.x, gq.y, KERB_H), _yaw_of(t))
			# parked cars along the kerb lane, where the carriageway is wide enough
			# and the kerb is not a bus or bike lane. A side street has room for one row, the same
			# side all along it: the two ways then share what is left (traffic.gd _settle_ways wants 5 m)
			if _lane_kind(a, road) != "":
				continue
			if road < 4.2:
				var fc = plan.face(a)
				# (the same side of every street that runs this way: one that changed sides would leave a single lane)
				if road < ONE_ROW or fc == null or nrm.x + nrm.y * 0.13 < 0.0 or not plan.room_beside(kerb, kerb + t * L, nrm):
					continue
			# off bends: where the face turns more than ~12 degrees without a corner, keep the
			# last 8 m before and after the vertex clear (a car there sits out in the road)
			if not _turn(pts, i, true) and i > 0 and _bend(pts, i) > 0.2:
				s0 = maxf(s0, 8.0)
			if not _turn(pts, i + 1, false) and i + 2 < pts.size() and _bend(pts, i + 1) > 0.2:
				s1 = minf(s1, L - 8.0)
			# each car takes its own length (the life kit's bodies: van 5.4 m, cab 5.0, sedan
			# 4.85) and leaves 1.0-1.6 m to the next, as drivers do; an empty slot now and then
			var s := s0 + 0.5
			var slot := 0
			var parked := false
			var spare := []
			while true:
				var h := hsh(kerb.x + t.x * s, kerb.y + t.y * s, 17)
				var kind: String = CARS[int(hsh(kerb.x + s, kerb.y, 18) * CARS.size()) % CARS.size()]
				var col: Color = CAR_COLS[int(hsh(kerb.x, kerb.y + s, 19) * CAR_COLS.size()) % CAR_COLS.size()]
				if hsh(kerb.x - s, kerb.y, 20) < 0.06:
					kind = "car_taxi"
					col = Color(0.95, 0.72, 0.08)       # a cab
				var clen := _car_len(kind)
				if s + clen > s1:
					break
				var mid_s := s + clen * 0.5
				var free: bool = absf(mid_s - hyd) > 5.0 and absf(mid_s - works) > 8.0
				if free:
					free = _may_park(kerb + t * mid_s + nrm * 1.15, t, nrm, clen)
				if free and slot % 4 == 2:
					var mq := _off_trees(kerb + t * s - nrm * 0.45, t, 0.2)
					_put("meter", g3(mq.x, mq.y, KERB_H), _yaw_of(-nrm) - PI * 0.5)
				if free and h < (0.14 if _open_land else FULL):
					var q := kerb + t * mid_s + nrm * (1.1 + 0.12 * hsh(kerb.y, kerb.x + s, 21))
					# right-hand traffic: a car faces the way its lane runs (the kerb on its right)
					var fwd := Vector2(nrm.y, -nrm.x)
					var yaw := _yaw_of(fwd) - PI * 0.5 + (h - 0.4) * 0.04
					if h < (0.66 if road >= 4.2 else 0.55):
						_put(kind, g3(q.x, q.y, 0.04), yaw, col)
						parked = true
					else: spare.append([kind, Transform3D(Basis(Vector3.UP, yaw), g3(q.x, q.y, 0.04))])
				s += clen + 1.0 + 0.6 * hsh(kerb.x + s, kerb.y - s, 22)
				slot += 1
			# (only in a row that is there anyway: a town loaded with the plain look has moving cars that keep clear of those alone)
			if parked and _later == null:
				for it in spare:
					var o: Vector3 = it[1].origin
					_spare.get_or_add(it[0], {}).get_or_add(Vector2i(floori(o.x / CELL), floori(o.z / CELL)), []).append([it[1], Color.WHITE])
	if _roads != null: _roads.off_record(known)


# Subway entrances: each station gets a stair on the two nearest wide footways of
# different blocks, laid along the face, a step back from the kerb.
func _stations() -> void:
	for q in P["points"].get("station", []):
		await W.breathe("stations")
		var st := Vector2(q[0], q[1])
		var cands := []
		var fi := 0
		for f in P.get("faces", []):
			fi += 1
			var pts := _line(f["p"])
			var sw: Array = f["sw"]
			for i in pts.size() - 1:
				var a := pts[i]; var b := pts[i + 1]
				var L := a.distance_to(b)
				if L < 16.0 or i >= sw.size() or float(sw[i]) < 3.4:
					continue
				var t := (b - a) / L
				var s: float = clamp((st - a).dot(t), 7.0, L - 7.0)
				var p := a + t * s
				var d := p.distance_to(st)
				if d < 90.0:
					cands.append([d, fi, p, t, float(sw[i])])
		cands.sort_custom(func(x, y): return x[0] < y[0])
		var used := {}
		for c in cands:
			if used.has(c[1]) or used.size() >= 2:
				continue
			var t: Vector2 = c[3]
			var nrm := Vector2(-t.y, t.x)
			if not on_footway(c[2] + nrm * c[4] * 0.5):
				nrm = -nrm
			var at: Vector2 = c[2] + nrm * (c[4] * 0.5 - 0.1)
			if not on_footway(at):
				continue
			used[c[1]] = true
			_clear_around(at, 3.2)
			_put("subway", g3(at.x, at.y, KERB_H), _yaw_of(t) - PI * 0.5)


# What grows on the medians: trees down a boulevard's, slim ones down an avenue's, hedge and flowers between them; a keep-right
# board at each end.
func _median_items() -> void:
	for m in medians:
		var a: Vector2 = m[0]; var b: Vector2 = m[1]; var half: float = m[2]
		var L := a.distance_to(b)
		var t := (b - a) / L
		var z := KERB_H + 0.02
		var yaw := _yaw_of(t)
		_put("mediannose", g3(a.x, a.y, z), yaw)
		_put("mediannose", g3(b.x, b.y, z), yaw + PI)
		if L < 6.0: continue
		var wide := half > 1.0
		var n := maxi(1, roundi((L - 3.0) / 11.0))
		var step := (L - 3.0) / n
		for k in n + 1:
			var q := a + t * (1.5 + k * step)
			var h := hsh(q.x, q.y, 321)
			var sp := ("tree_locust" if hsh(a.x, a.y, 322) < 0.6 else "tree_plane") if wide else "tree_pear"
			_put(sp + ("" if wide and h > 0.25 else "_y"), g3(q.x, q.y, z), h * TAU, Color(0.9 + 0.2 * h, 0.95, 0.85 + 0.2 * h), 0.85 + 0.15 * h)
			if k < n:
				for j in range(1, int(step / 2.35)):
					var bq := q + t * (step * 0.5 + (j - int(step / 2.35) * 0.5) * 2.35)
					_put("medianbed", g3(bq.x, bq.y, z), yaw if not wide or j % 2 == 0 else yaw + PI)


# A plaza: tubs and posts along the side the cars pass, trees and tables inside, a bike dock and a kiosk on the larger ones.
func _plaza_furniture() -> void:
	for pl in plan.plazas:
		var r: PackedVector2Array = pl.ring
		var z := 0.07
		var turn := hsh(pl.centre.x, pl.centre.y, 331) * TAU
		var i_edge := 0
		var run := 0.0
		for i in r.size():
			var a := r[i]; var b := r[(i + 1) % r.size()]
			var L := a.distance_to(b)
			var t := (b - a) / L
			var inn := Vector2(-t.y, t.x)
			var next := 1.3 - fposmod(run, 2.6)
			run += L
			while next < L:
				var q := a + t * next + inn * 0.75
				next += 2.6
				if next < 2.6: continue
				if on_footway(q - inn * 2.0) or plan.in_plaza(q - inn * 2.0) or not Geometry2D.is_point_in_polygon(q, r) or _in_any_crossing(q): continue
				i_edge += 1
				if i_edge % 5 == 0 and pl.area > 120.0:
					var tq := q + inn * 0.6
					_put("treetub", g3(tq.x, tq.y, z), 0.0)
				elif i_edge % 5 != 1 or pl.area < 120.0:
					_put("post", g3(q.x, q.y, z), 0.0)
		# inside, on a grid of its own: trees in tubs, tables under umbrellas, granite benches
		var step := 5.6
		var u := Vector2(cos(turn), sin(turn)); var v := u.orthogonal()
		var reach: float = pl.box.size.length() * 0.5
		var mid: Vector2 = pl.box.get_center()
		var big := 0
		var x := -reach
		while x < reach:
			var y := -reach
			while y < reach:
				var h := hsh(mid.x + x, mid.y + y, 332)
				var q := mid + u * (x + (h - 0.5) * 1.6) + v * (y + (hsh(mid.y + y, x, 333) - 0.5) * 1.6)
				y += step
				if not pl.box.has_point(q) or not Geometry2D.is_point_in_polygon(q, r) or _edge_dist(q, r) < 2.6 or _in_any_crossing(q): continue
				if h < 0.34:
					_put("treetub", g3(q.x, q.y, z), h * 9.0)
					_put("tree_locust_y" if h < 0.2 else "tree_pear_y", g3(q.x, q.y, z + 0.45), h * 20.0, Color(1.0, 1.0, 0.9), 0.95 + h)
				elif h < 0.62:
					_put("cafeset", g3(q.x, q.y, z), h * 30.0)
				elif h < 0.72:
					_put("granitebench", g3(q.x, q.y, z), turn)
				elif big == 0 and pl.area > 200.0 and _edge_dist(q, r) > 3.4:
					big = 1
					_put("bikedock", g3(q.x, q.y, z), turn)
				elif big == 1 and pl.area > 400.0:
					big = 2
					_put("infokiosk", g3(q.x, q.y, z), turn)
			x += step


# q, or the nearest place along t from it at which nothing `half` metres long stands in a tree's pit (they are 1.5 m square)
var _tree_grid := {}
func _off_trees(q: Vector2, t: Vector2, half: float) -> Vector2:
	if _tree_grid.is_empty():
		_tree_grid[Vector2i(1 << 20, 0)] = []
		for st in street_trees:
			var k := Vector2i((st[0] / 6.0).floor())
			if not _tree_grid.has(k): _tree_grid[k] = []
			_tree_grid[k].append(st[0])
	for step: float in [0.0, 0.6, -0.6, 1.2, -1.2, 1.8, -1.8]:
		var p := q + t * step
		var c := Vector2i((p / 6.0).floor())
		var free := true
		for x in 3:
			for y in 3:
				for tree: Vector2 in _tree_grid.get(c + Vector2i(x - 1, y - 1), []):
					var d := tree - p
					if absf(d.dot(t)) < 0.85 + half and absf(d.cross(t)) < 1.1: free = false
		if free: return p
	return q


var _keep_clear := {}
func _in_any_crossing(q: Vector2) -> bool:
	if _keep_clear.is_empty(): _keep_clear = _crossing_cells()
	return _in_crossing(q, _keep_clear)


# an avenue has tall lamps over the road, every other street the old lanterns (world.gd _plan_lamps, along each kerb)
func tall_lamp(q: Vector2, t: Vector2) -> bool:
	var p = plan.near(q, t, 14.0)
	return p != null and plan.avenue(p) and q.distance_to(Geometry2D.get_closest_point_to_segment(q, p.a, p.b)) < p.half + 3.0


# Where a crossing meets the kerb: a tactile warning pad on the footway, squared to the
# crossing (natural plan: the derived crossings; classic: the generator's zebras).
func _tactiles() -> void:
	# a dropped kerb (kerbramp: the wedge down to the road, its tactile domes) at each end of
	# every crossing: the derived crossings on the natural plan, the generator's zebras on the
	# classic one (a zebra starts 0.6 m out from its kerb)
	for c in crossings:
		var mid: Vector2 = c[0]; var t: Vector2 = c[1]; var hl: float = c[2]
		for e: float in [-1.0, 1.0]:
			var k := mid + t * e * (hl + 0.4)
			var into := -t * e
			if on_footway(k - into * 0.6):
				_put_at_junction("kerbramp", g3(k.x, k.y, 0.0), _yaw_of(into) - PI * 0.5)


# Steel posts guard the corners: a pair either side of each crossing's footway end.
func _corner_posts() -> void:
	for c in crossings:
		var mid: Vector2 = c[0]; var t: Vector2 = c[1]; var hl: float = c[2]
		var nrm := Vector2(-t.y, t.x)
		for e: float in [-1.0, 1.0]:
			for k: float in [-1.0, 1.0]:
				var p := mid + t * e * (hl + 0.55) + nrm * k * 1.7
				if on_footway(p):
					_put_at_junction("post", g3(p.x, p.y, KERB_H), 0.0)



const HULLS := [Color(0.92, 0.92, 0.9), Color(0.86, 0.85, 0.8), Color(0.16, 0.22, 0.34), Color(0.2, 0.32, 0.26), Color(0.52, 0.2, 0.17), Color(0.3, 0.3, 0.31)]

func _harbour() -> void:
	for pr in piers:
		var x: Vector2 = pr[0]; var o: Vector2 = pr[1]; var u: Vector2 = pr[2]; var len: float = pr[3]
		var a := 2.0
		while a < len:
			for side: float in [-1.0, 1.0]:
				var q := x + o * a + u * side * 3.2
				_put("pile", g3(q.x, q.y, -0.1), hsh(q.x, q.y) * TAU)
			a += 4.0
		# cleats along both edges for the lines, lamps down one side, the rail across the
		# head (the sides are kept clear for mooring)
		a = 3.0
		while a < len - 1.0:
			for side: float in [-1.0, 1.0]:
				var q := x + o * a + u * side * 3.3
				_put("cleat", g3(q.x, q.y, DECK_Z), _yaw_of(o))
			a += 6.0
		a = 10.0
		while a < len - 2.0:
			var lq := x + o * a + u * 3.2
			_put("lamp", g3(lq.x, lq.y, DECK_Z), _yaw_of(-u) + PI * 0.5)
			a += 16.0
		if not pr[4]:
			var hq := x + o * (len - 0.1)
			for k: float in [-1.6, 1.6]:
				var rq := hq + u * k
				_put("rail", g3(rq.x, rq.y, DECK_Z), _yaw_of(u))
		a = 7.0
		var a_end := len - (16.0 if pr[4] else 4.0)
		while a < a_end:
			for side: float in [-1.0, 1.0]:
				var q := x + o * a + u * side * 6.0
				var h := hsh(q.x, q.y, 43)
				if h < 0.5:
					var col: Color = HULLS[int(hsh(q.x, q.y, 44) * HULLS.size()) % HULLS.size()]
					var dir := o if h < 0.25 else -o
					_put("boat", g3(q.x, q.y, -0.66), _yaw_of(dir) - PI * 0.5 + (h - 0.25) * 0.2, col)
			a += 10.0
		if pr[4]:
			var t := x + o * (len - 6.5)
			# the shed's clock gable (-y) faces the land
			_put("terminal", g3(t.x, t.y, DECK_Z), _yaw_of(o) - PI * 0.5)
			var f := x + o * (len - 18.0) + u * 9.5
			_put("ferry", g3(f.x, f.y, -0.66), _yaw_of(o) - PI * 0.5)


func _turn(pts: PackedVector2Array, i: int, at_start: bool) -> bool:
	# true when the face turns by more than 30 degrees at vertex i (or ends there)
	var n := pts.size()
	var closed := pts[0].distance_to(pts[n - 1]) < 0.05
	var prev := i - 1; var next := i + 1
	if closed:
		if i == 0: prev = n - 2
		if i == n - 1: next = 1
	if prev < 0 or next >= n:
		return true
	var u := (pts[i] - pts[prev]).normalized()
	var v := (pts[next] - pts[i]).normalized()
	return u.dot(v) < 0.866


func _waterfront() -> void:
	# the esplanade rail: one section per generator point, along its bearing
	for q in P["points"].get("rail", []):
		var yaw := deg_to_rad(float(q[2])) if q.size() > 2 else 0.0
		if _behind_quay(Vector2(q[0], q[1])): continue      # (the quay has its own, at the water)
		_put("rail", g3(q[0], q[1], 0.0), yaw)
	# the quay: a railing along the seawall's water edge (open at the piers, where the
	# mooring bollards stand), lamps along the rail, benches facing the water, and a row of
	# plane trees in pits set back on the apron
	var k := 0
	for e in _sea_edges:
		var a: Vector2 = e[0]; var b: Vector2 = e[1]; var o: Vector2 = e[2]
		var L := a.distance_to(b)
		if L < 2.0:
			continue
		var t := (b - a) / L
		var n := -o
		var s := 1.6
		while s < L - 1.0:
			var p := a + t * s
			k += 1
			var at_pier := false
			for pr in piers:
				if p.distance_to(pr[0]) < 8.0:
					at_pier = true; break
			if at_pier:
				if k % 4 == 0:
					var bq := p + n * 0.5
					_put("bollard", g3(bq.x, bq.y, 0.5), 0.0)
			else:
				var rq := p + n * 0.5
				_put("rail", g3(rq.x, rq.y, 0.5), _yaw_of(t))
			if k % 6 == 0:
				var lq := p + n * 1.2
				_put("lamp", g3(lq.x, lq.y, 0.5), _yaw_of(-n) + PI * 0.5)
			if k % 10 == 4 and not at_pier:
				# a group: planter, two benches facing the water, planter
				for j in 4:
					var gq := p + n * 3.2 + t * (float(j) - 1.5) * 2.2
					if not _in_seawall(gq):
						continue
					if j == 0 or j == 3:
						_put("planter", g3(gq.x, gq.y, 0.5), _yaw_of(t), Color.WHITE, 0.85)
					else:
						_put("bench", g3(gq.x, gq.y, 0.5), _yaw_of(-n) - PI * 0.5)
			if k % 5 == 2:
				var tq := p + n * 9.0
				if _on_ground(tq) and not on_footway(tq):
					_put("treepit", g3(tq.x, tq.y, 0.5), _yaw_of(t))
					_put("tree_plane", g3(tq.x, tq.y, 0.5), hsh(tq.x, tq.y, 81) * TAU, Color(1, 1, 0.95), 0.85 + 0.15 * hsh(tq.x, tq.y, 82))
					_put("litter", g3(tq.x, tq.y, 0.52), 0.0, Color.WHITE, 0.7)
			s += 3.2


func _behind_quay(p: Vector2) -> bool:
	for e in _sea_edges:
		if absf(p.x - e[0].x) < 60.0 and absf(p.y - e[0].y) < 60.0 and p.distance_to(Geometry2D.get_closest_point_to_segment(p, e[0], e[1])) < 22.0: return true
	return false


const Garden = preload("res://park.gd")
var gardens := []

func _plan_parks() -> void:
	gardens.clear()
	if W.bidx.is_empty():
		W._bidx_build()
	var water := []
	for kind in ["pond","stream"]:
		for poly in P.ground.get(kind, []):
			var ring: PackedVector2Array = W._ring2(poly.r[0])
			if ring.is_empty(): continue
			var box := Rect2(ring[0],Vector2.ZERO)
			for q in ring: box = box.expand(q)
			water.append([box,ring,kind])
	for poly in P.ground.get("park", []):
		var garden := Garden.new()
		if garden.plan(W,poly,water):
			gardens.append(garden)

func _in_garden(p: Vector2) -> bool:
	for garden in gardens:
		if garden.contains(p): return true
	return false

func _in_park(p: Vector2) -> bool:
	for poly in P.ground.get("park", []) + P.ground.get("median", []):
		if Geometry2D.is_point_in_polygon(p, W._ring2(poly.r[0])): return true
	return false


func _parks() -> void:
	for garden in gardens:
		for item in garden.props:
			var p: Vector2 = item[1]
			_put(item[0],g3(p.x,p.y,KERB_H+.025),item[2],Color.WHITE,item[3])
			if item[0] in TREES:
				_put("litter",g3(p.x,p.y,KERB_H+.035),item[2])
		for e in garden.grass_edges():
			var p: Vector2 = e[0]
			var h := hsh(p.x, p.y, 371)
			_put("lawnedge", g3(p.x, p.y, KERB_H + .02), _yaw_of(e[1]), Color(0.2 + 0.07 * h, 0.265 + 0.05 * h, 0.105), 0.8 + 0.5 * hsh(p.y, p.x, 372))
		var f: Vector2 = garden.fountain
		if f.is_finite():
			_put("fountain",g3(f.x,f.y,KERB_H+.065),0.0)


	for poly in P.ground.get("median", []):
		var r: PackedVector2Array = W._ring2(poly.r[0])
		var area: float = W._area(r)
		if area >= 2500 and area <= 90000:
			var c: Vector2 = W._centroid(r)
			if Geometry2D.is_point_in_polygon(c,r) and Garden.distance(c,r) >= 9:
				_put("fountain",g3(c.x,c.y,KERB_H+.02),0.0)


var _missing: Array = []

const LM := preload("res://life_meshes.gd")   # life's cars.bin reader
static var _part_cache: Dictionary = {}   # path -> split parts: a rebuilt city reuses them
static var _part_keep: Array = []
var _kt_list: Array = []
var _mcount: Dictionary = {}         # the imported meshes the parts were split from

func _kit_part(path: String) -> Array:
	if _part_cache.has(path):
		return _part_cache[path]
	if not ResourceLoader.exists(path):
		if _missing.is_empty():
			push_warning("streets: kit parts missing, run blender/street_kit.py (first: %s)" % path)
		_missing.append(path)
		return []
	var out := []
	for part in W._load_prop(path):
		var mesh: Mesh = part[0]
		# keep the imported mesh alive: freeing it (and its materials) forces a sync with the
		# render thread, which cost buildings 700 ms (chief of staff, from 1198015)
		_part_keep.append(mesh)
		if mesh.get_surface_count() == 1:
			# the kit exports one mesh a material (street_kit.py): used as imported
			out.append([mesh, part[1], mesh.surface_get_material(0)])
			continue
		for si in mesh.get_surface_count():
			var one := ArrayMesh.new()
			one.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, mesh.surface_get_arrays(si))
			out.append([one, part[1], mesh.surface_get_material(si)])
	_part_cache[path] = out
	return out


var _kit: Dictionary = {}
var _mats: Dictionary = {}       # material name -> the material that replaces it
var _paint: ShaderMaterial
var _car_mat: ShaderMaterial
const FAR := ["park_fir", "park_border", "boulder_a", "boulder_c", "weedreed", "lifeguard", "groyne", "swings", "climber", "namepost", "tree_plane", "tree_locust", "tree_pear", "car_sedan", "car_suv", "car_van", "car_taxi", "car_hatch", "shelter", "signal", "fountain", "rail", "subway", "boat", "ferry", "terminal", "pile", "shed_bay", "shed_end", "shed_cap", "foodcart", "newsstand", "cafeset"]


static func _pane(tint: Color) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.albedo_color = tint
	m.roughness = 0.05
	return m


# The trees' bark: the town's plain material, a photo laid on from three sides, which in the photographic look bends with its leaves.
func _bark(wood: Shader, tex: String, scale_m: float, tint: Color, rough: float) -> ShaderMaterial:
	var m: ShaderMaterial = W._std(tex, scale_m, tint, rough)
	m.shader = wood
	return m


# Each corner of a spray of leaves is told where its stem is (CUSTOM0), the same for both of the spray's halves, so that the
# shader can move it whole (foliage.gdshader, the photographic look).
static func _stems(arr: Array) -> int:
	var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var uv: PackedVector2Array = arr[Mesh.ARRAY_TEX_UV]
	var at := PackedFloat32Array()
	at.resize(v.size() * 4)
	for k in range(0, v.size() - 3, 4):      # (street_kit.py: four corners a half)
		var stem := Vector3.ZERO
		for i in range(k, k + 4):
			if absf(uv[i].y - 0.5) < 0.01: stem += v[i] * 0.5
		for i in range(k, k + 4):
			at[i * 4] = stem.x; at[i * 4 + 1] = stem.y; at[i * 4 + 2] = stem.z
	arr[Mesh.ARRAY_CUSTOM0] = at
	return Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT


func _commit_materials() -> void:
	_paint = W._flat(Color.WHITE, 0.3, 0.35, true)
	var wood: Shader = W._like_kit("diffuse_burley", "\n#define TREE")
	# each species: its bark texture, its leaf size and green
	_mats = {
		"bark_plane": _bark(wood, "bark_platanus", 1.4, Color(1, 1, 1), 0.85),
		"bark_brown": _bark(wood, "bark_brown_02", 1.0, Color(0.9, 0.9, 0.9), 0.9),
		"leaves_plane": _shader("res://foliage.gdshader", {"leaf": Color(0.24, 0.365, 0.155), "cells": 6.0, "leaf_apart": 0.057, "leaf_kind": 0, "photo_leaf": Vector3(0.073, 0.086, 0.049), "photo_gold": Vector3(0.150, 0.107, 0.056)}),
		"leaves_locust": _shader("res://foliage.gdshader", {"leaf": Color(0.305, 0.41, 0.19), "cells": 11.0, "leaf_apart": 0.050, "leaf_kind": 1, "photo_leaf": Vector3(0.088, 0.103, 0.053), "photo_gold": Vector3(0.225, 0.152, 0.052)}),
		"leaves_pear": _shader("res://foliage.gdshader", {"leaf": Color(0.185, 0.305, 0.13), "cells": 8.0, "leaf_apart": 0.046, "leaf_kind": 2, "photo_leaf": Vector3(0.055, 0.068, 0.039), "photo_gold": Vector3(0.135, 0.060, 0.038)}),
		"mulch": _ground_mat("brown_mud_leaves_01", 1.2, Color(0.5, 0.47, 0.42), 0.2, {"desat": 0.5}),
		"lamp_red": _shader("res://signal_lamp.gdshader", {"which": 0}),
		"lamp_amber": _shader("res://signal_lamp.gdshader", {"which": 1}),
		"lamp_green": _shader("res://signal_lamp.gdshader", {"which": 2}),
		"ped_walk": _shader("res://signal_lamp.gdshader", {"which": 3}),
		"ped_stop": _shader("res://signal_lamp.gdshader", {"which": 4}),
		"chainmesh": _shader("res://chainlink.gdshader", {}),
		"plate": _shader("res://plate.gdshader", {"noise": _noise_tex(0.08, 61)}),
		"plazagranite": W._std("granite_tile", 1.2, Color(1.6, 1.55, 1.5), 0.7),
		"ventbars": _shader("res://ventbars.gdshader", {}),
		"weedblade": _shader("res://weeds.gdshader", {}),
		"shrub": _shader("res://shrub.gdshader", {"green": Color(0.17, 0.3, 0.12), "noise": _noise_tex(0.08, 61)}),
		"shrub2": _shader("res://shrub.gdshader", {"green": Color(0.22, 0.36, 0.14), "noise": _noise_tex(0.08, 61)}),
		"plazashrub": _shader("res://shrub.gdshader", {"green": Color(0.12, 0.24, 0.08), "noise": _noise_tex(0.08, 61)}),
		"plazashrub2": _shader("res://shrub.gdshader", {"green": Color(0.16, 0.3, 0.1), "noise": _noise_tex(0.08, 61)}),
		"planter": W._std("concrete_wall_008", 1.0, Color(0.92, 0.92, 0.92), 0.85),
		"advert": _shader("res://glow.gdshader", {"col": Color(0.85, 0.8, 0.6), "glow": Color(0.4, 0.37, 0.28), "strength": 2.0}),
		"fir_shade": _shader("res://shrub.gdshader", {"fir": true, "green": Color(.082,.134,.077), "noise": _noise_tex(.08,61)}),
		"fir_tip": _shader("res://shrub.gdshader", {"fir": true, "green": Color(.152,.231,.132), "noise": _noise_tex(.08,61)}),
		"garden_glass": _shader("res://glow.gdshader", {"col": Color(.78,.76,.68), "glow": Color(1,.86,.62), "strength": 0.12, "rough": 0.15}),      # (it is day: the lamps are out)
		"globe": _shader("res://glow.gdshader", {"col": Color(0.3, 0.75, 0.4), "glow": Color(0.2, 0.9, 0.35), "strength": 2.0, "rough": 0.2}),
		"screen": _shader("res://glow.gdshader", {"col": Color(0.1, 0.12, 0.1), "glow": Color(0.05, 0.1, 0.06), "strength": 2.0, "rough": 0.1}),
		"kioskscreen": _shader("res://glow.gdshader", {"col": Color(0.3, 0.5, 0.62), "glow": Color(0.3, 0.55, 0.75), "strength": 1.5, "rough": 0.15}),
		"poster": _shader("res://poster.gdshader", {}),
		"shelterglass": _pane(Color(0.62, 0.72, 0.72, 0.16)),
		"shelterroof": _pane(Color(0.3, 0.4, 0.42, 0.55)),
		"shedlight": _shader("res://glow.gdshader", {"col": Color(0.95, 0.95, 0.9), "glow": Color(1.0, 0.97, 0.88), "strength": 2.0}),
	}
	_mats["yew"] = _mats["plazashrub"]
	_mats["yew_tips"] = _mats["plazashrub2"]
	_car_mat = ShaderMaterial.new()
	_car_mat.shader = load("res://life_car.gdshader")


func _commit() -> void:
	for kind in xf:
		await W.breathe("street props " + kind)
		if not kind in LIFE_CARS: _stand(kind, xf[kind], self)
	for kind in _plain_things: _stand(kind, _plain_things[kind], plain_shore)
	_stand_cars()
	_kit_stands = true
	if plain_shore.visible: _plain_in(true)
	if photo_shore != null: _dress_shore()


# one kind, {cell: [[where, paint]]}
func _stand(kind: String, cells: Dictionary, under: Node) -> void:
	_far_copies = {}
	for cell in cells:
		_cell_now = cell
		var drawn := _batch(kind, cells[cell])
		for mmi in drawn:
			under.add_child(mmi)
		if kind in LIFE_CARS: car_lists[[_cars_in, kind, cell]] = drawn.map(func(m): return [m.multimesh, 0, m.position])
	_cell_now = null
	_group_far(kind, cells, under)


# THE PARKED CARS stand in two ways: as ever, and for the photographic look bumper to bumper, in the paints New York drives, and
# off the crosswalks that it alone draws. Either lot is put up the first time it shows.
var _spare := {}                 # a car's kind -> cell -> [[where, paint]]: the places the plain look leaves empty
var _more_rows := {}             # the same: whole rows that only the look from High up has (photo_streets.gd)
var _cars_in := 0                # which of them stand: as ever, 1 with the look on, from High up 2 with those rows too, 3 where there are none
var _car_lots := {}              # each -> the node its cars hang under
var _car_rows := {}              # each -> a car's kind -> cell -> [[where, paint]]
# As far as the cars being put up are whole, and from where they are simpler still. The look has 70 in a hundred more of them: nearer
# by, in lighter copies and with the shadow of a simpler shape, they come to no more triangles than the plain look's (measured from
# 40 places in the block town, from the sidewalk 1.2 million, from 300 m up 0.6). With its lots and narrow streets full the look from
# High up has three times as many in the small town: whole to 130 m and not to 175 they are 2.5 million all round someone on the sidewalk,
# a quarter of it in the picture.
var _car_reach := [CAR_SHADE, CAR_MID]
var _photo_reach := [130.0, 330.0]   # the same for the photographic look's, whose farther copies are finer

# Fences, sheds, containers and machines on the lots are a few pixels from here on; the cars there, two in every three of the look's,
# go on to the horizon on Extreme and Ultra alone.
const YARD_M := 900.0
const YARD_CARS_M := 1200.0
var _fine := true

func _yard_cars_end(mmi: GeometryInstance3D) -> void:
	mmi.set_meta("yard_cars", true)
	if _fine: mmi.remove_meta("end_cap")
	else:
		mmi.set_meta("end_cap", YARD_CARS_M)
		mmi.visibility_range_end = YARD_CARS_M


# Extreme and Ultra, which draw a pixel from more, have those whole as far as the plain look has its own. (city.gd apply_tier, before
# it says how far the props are drawn.)
func fine_cars(on: bool) -> void:
	if _fine != on:
		_fine = on
		for nodes in yard_nodes.values():
			for n in nodes:
				if is_instance_valid(n) and n.has_meta("yard_cars"): _yard_cars_end(n)
	var to := CAR_SHADE if on else 130.0
	if _photo_reach[0] == to: return
	_photo_reach[0] = to
	for c in _car_shades:
		if not is_same(c[3], _photo_reach): continue
		c[0].visibility_range_end = to
		c[1][1].visibility_range_begin = to

func _stand_cars() -> void:
	_cars_in = 0 if not _photo_shown else 1 if not _opens() else 3 if _more_rows.is_empty() else 2
	if not _car_lots.has(_cars_in):
		var under := Node3D.new()
		add_child(under)
		_car_lots[_cars_in] = under
		_car_rows[_cars_in] = {}
		var others: int = W.props.size()
		_car_reach = _photo_reach if _cars_in else [CAR_SHADE, CAR_MID]
		var rows := {}
		for kind in LIFE_CARS:
			if _cars_in: _photo_cars(kind, rows)
			else: rows[kind] = xf.get(kind, {})
		for kind in LIFE_CARS:
			_car_rows[_cars_in][kind] = rows.get(kind, {})
			_stand(kind, _car_rows[_cars_in][kind], under)
		if _cars_in > 1: _shade_far_cars(under)
		_reach_as(others)
	for k in _car_lots: _car_lots[k].visible = k == _cars_in


# PARKED CARS FAR OFF THROW A SHADOW TOO, in the photographic look from High up (with the far trees': _trees_wear). Past TREE_SHADOW their
# own copies throw none, and from a helicopter they lay along the curbs like counters on a board. One plain body with a cabin, 20
# triangles, throws it for every kind as far as CAR_SHADOW, where it is a pixel wide: a draw call a square of FAR_GROUP cells.
const CAR_SHADOW := 1100.0
# half as wide, its waist, its roof, half as long, in metres, a hand's breadth inside the models (blender/car_body.py); and from where to
# where along it the cabin stands: its foot in front, its roof's two ends, its foot behind
const CAR_FORMS := {
	"car_sedan": [Vector4(0.90, 0.92, 1.42, 2.38), Vector4(-1.25, -0.30, 0.95, 2.00)],
	"car_suv": [Vector4(0.93, 1.02, 1.70, 2.32), Vector4(-1.25, -0.45, 1.90, 2.28)],
	"car_van": [Vector4(0.98, 1.15, 2.03, 2.68), Vector4(-2.00, -1.60, 2.55, 2.66)],
	"car_taxi": [Vector4(0.95, 1.00, 1.74, 2.48), Vector4(-1.65, -0.70, 2.10, 2.42)],
	"car_hatch": [Vector4(0.86, 0.92, 1.47, 2.04), Vector4(-1.10, -0.35, 1.60, 1.95)]}
var car_hulls := []
var _car_hull: ArrayMesh
func _shade_far_cars(under: Node) -> void:
	if _car_hull == null:
		var v := PackedVector3Array()      # (a corner: its side; 0 the sill, 1 the waist, 2 the cabin's foot, 3 its roof; and which end)
		for up in 4:
			for end: Vector2 in [Vector2(-1, 0), Vector2(1, 0), Vector2(1, 1), Vector2(-1, 1)]: v.append(Vector3(end.x, up, end.y))
		var idx := PackedInt32Array()
		for low in [0, 8]:
			for k in 4: idx.append_array([low + k, low + (k + 1) % 4, low + 4 + k, low + (k + 1) % 4, low + 4 + (k + 1) % 4, low + 4 + k])
			idx.append_array([low + 4, low + 5, low + 6, low + 4, low + 6, low + 7])
		var arr := []
		arr.resize(Mesh.ARRAY_MAX)
		arr[Mesh.ARRAY_VERTEX] = v
		arr[Mesh.ARRAY_INDEX] = idx
		_car_hull = ArrayMesh.new()
		_car_hull.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		var forms := PackedVector4Array()
		for kind in LIFE_CARS: forms.append_array(PackedVector4Array(CAR_FORMS[kind]))
		_car_hull.surface_set_material(0, _shader("res://car_hull.gdshader", {"from": TREE_SHADOW, "to": CAR_SHADOW, "forms": forms}))
	var squares := {}      # a square -> [its cars, [[a kind, a cell, where that one's begin]]]
	for k in LIFE_CARS.size():
		var kind: String = LIFE_CARS[k]
		if not _mid.has(kind): continue      # (no such model)
		var body: AABB = _mid[kind][-1].get_aabb()
		for cell: Vector2i in _car_rows[_cars_in][kind]:
			var cars: Array = _car_rows[_cars_in][kind][cell]
			if cars.is_empty(): continue
			var g := Vector2i((Vector2(cell) / FAR_GROUP).floor())
			if not squares.has(g): squares[g] = [[], []]
			squares[g][1].append([kind, cell, squares[g][0].size()])
			# (each car carries where the middle of its cell's box is, from which the near copy's reach is counted: _far_shades)
			var all: AABB = cars[0][0] * body
			for x in cars: all = all.merge(x[0] * body)
			for x in cars:
				var mid: Vector3 = all.get_center() - x[0].origin
				squares[g][0].append([x[0], Color(mid.x, mid.y, mid.z, k)])
	for g in squares:
		var cars: Array = squares[g][0]
		var box := AABB(cars[0][0].origin, Vector3.ZERO)
		for x in cars: box = box.expand(x[0].origin)
		var c := box.get_center()
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		mm.use_custom_data = true      # (not read: its rows are as long as those of the other lists of cars, for take_car)
		W._filled(mm, _car_hull, _placed(cars, c, true, true))
		for own in squares[g][1]: car_lists[[_cars_in, own[0], own[1]]].append([mm, own[2], c])
		var mmi := _stand_in(mm, c, 0.0, CAR_SHADOW + CELL * FAR_GROUP * 0.71)
		mmi.custom_aabb = AABB(-box.size * 0.5, box.size).grow(3.0)
		mmi.layers = Layers.SMALL
		mmi.visible = _tree_look == 2
		under.add_child(mmi)
		car_hulls.append(mmi)


# What is put up during the game is drawn as far as the graphics setting has the props before it (city.gd apply_tier)
func _reach_as(others: int) -> void:
	if others == 0 or W.props[0].visibility_range_end <= 0.0: return
	var wide := func(mi) -> float: return maxf(CELL * 0.7, float(mi.get_meta("wide", 0.0)))
	var reach: float = W.props[0].visibility_range_end - wide.call(W.props[0])
	for i in range(others, W.props.size()): W.props[i].visibility_range_end = reach + wide.call(W.props[i])


# The other look's cars, in play. A car that someone drove off in (drive.gd) is missing from its rows too; where they have none of
# its kind, its place is gone. (Never while the town goes up: threads still write what cars_near reads.)
func _show_cars() -> void:
	var away := taken_cars.values().filter(func(c): return c[2] >= 0)
	for c in away: take_car(c, true)
	_stand_cars()
	for c in away:
		var at: Vector3 = c[4].origin
		var same := cars_near(Vector2(at.x, at.z), 0.5).filter(func(e): return e[2] >= 0)      # (of whatever kind: _photo_cars)
		c.assign(same[0] if same else [])
		if same: take_car(c)


# the parked cars of a kind as they stand now: cell -> [[where, paint]]
func parked(kind: String) -> Dictionary:
	return _car_rows[_cars_in][kind] if _car_rows.has(_cars_in) else xf.get(kind, {})


# What stands for the photographic look in the places `kind` has, into `out` (a car's kind -> cell -> [[where, paint]]). From High up a third of them
# have the other car of that size: for a sedan a hatchback, for an SUV a people carrier (the cab's body in any other paint, its roof light
# and letters folded away: life_vehicle.gdshaderinc). No two of a body stand nose to tail where the other could, no two of a paint within
# 12 m, and none quite in line with the next.
const OTHER_BODY := {"car_sedan": "car_hatch", "car_suv": "car_taxi"}
func _photo_cars(kind: String, out: Dictionary) -> void:
	var stood := {}      # a square of 4 m -> what this put there: its paint, and 16 more for the other body
	var open := _opens()
	var other: String = OTHER_BODY.get(kind, "") if open else ""
	for lot in [xf.get(kind, {}), _spare.get(kind, {}), _more_rows.get(kind, {}) if _cars_in == 2 else {}]:
		for cell in lot:
			for x in lot[cell]:
				var o: Vector3 = x[0].origin
				if _roads != null and _roads.on_walk(Vector2(o.x, -o.z), _car_len(kind)): continue
				var swap := false
				var paint := Color(0.89, 0.66, 0.20)      # (a cab)
				var on: Vector3 = x[0].basis.z.normalized()
				if kind != "car_taxi":
					var beside := [-6.6, -5.2, 5.2, 6.6, -12.0, -9.0, 9.0, 12.0].map(func(m): return stood.get(_square(o + on * m), -1))
					if other != "":
						var next := beside.slice(0, 4).filter(func(b): return b >= 0).map(func(b): return b > 15)
						swap = hsh(o.x, o.z, 415) < 0.33
						if swap in next and not (not swap) in next: swap = not swap
					var i := 0 if kind == "car_van" and hsh(o.x, o.z, 412) < 0.5 else _a_paint(hsh(o.z, o.x, 413))      # (half the vans are a tradesman's)
					for go in 4:
						if not (maxi(i, 1) in beside or maxi(i, 1) + 16 in beside): break      # (the two whites are one)
						i = _a_paint(hsh(o.z, o.x, 414 + go))
					paint = PAINTS[i][0]
					stood[_square(o)] = maxi(i, 1) + (16 if swap else 0)
				# (up to 13 cm farther from the curb, which is on its right, 15 cm along it, and a degree and a half askew)
				var at := Transform3D(x[0].basis.rotated(Vector3.UP, 0.05 * (hsh(o.x, o.z, 416) - 0.5)),
					o - x[0].basis.x.normalized() * 0.13 * hsh(o.z, o.x, 417) + on * 0.3 * (hsh(o.x, o.z, 418) - 0.5))
				if open: paint.a = _tone_of(o)
				out.get_or_add(other if swap else kind, {}).get_or_add(cell, []).append([at, paint])


# How much light the road gives back where a car parks, 0.04 to 0.15 (photo_streets.gd: every street its own), or 0 where that is not known: the shade
# under the car begins with it. A car carries it as its paint's alpha.
var _tones := {}      # a square of 4 m along a curb -> that
var _tones_of = null
func _tone_of(at: Vector3) -> float:
	if _tones_of != _roads:
		_tones_of = _roads
		_tones = {}
		for st in _roads.stretches if _roads != null else []:
			for off: Vector2 in [_roads._left(st.t) * (st.left - 1.2), _roads._left(st.t) * (1.2 - st.right)]:
				for i in int(st.len / 4.0) + 1: _tones[Vector2i(((st.a + off + st.t * (i * 4.0)) / 4.0).floor())] = st.tone
	var c := Vector2i((Vector2(at.x, -at.z) / 4.0).floor())
	for d in [Vector2i.ZERO, Vector2i.LEFT, Vector2i.RIGHT, Vector2i.UP, Vector2i.DOWN]:
		if _tones.has(c + d): return minf(_tones[c + d], 0.24)
	return 0.0


func _square(at: Vector3) -> Vector2i: return Vector2i(roundi(at.x / 4.0), roundi(at.z / 4.0))

func _a_paint(h: float) -> int:
	for i in PAINTS.size():
		h -= PAINTS[i][1]
		if h < 0.0: return i
	return PAINTS.size() - 1


# FROM AFAR THE STREETS' PROPS ARE DRAWN IN SQUARES OF FAR_GROUP CELLS A SIDE. A skyline has every 150 m cell of the town in it, and
# a draw call a cell, kind and material for parked cars, signals and the like was 4,000 of its 9,700. Past GROUP_M to a square's
# middle one MultiMesh draws the same instances with the same mesh; nearer, its cells draw their own (Godot's visibility
# parent: a cell's copy shows only while the square's does not, so nothing is ever drawn twice or left out).
const FAR_GROUP := 4
const GROUP_M := 900.0               # metres: every cell of a square this far off is past TREE_SHADOW, so it wears its far mesh
# Parked cars from CAR_GROUP_M (none nearer than 770 m): 4 to 7 pixels long there and still 2,000 triangles each, 7.5M in a skyline.
# Their corners are merged on CAR_CELL, under a pixel, as the moving cars' are (flow.gd COARSE_CELL).
const CAR_GROUP_M := 1200.0
const CAR_CELL := 0.75
const CAR_MID := 500.0               # a cell's parked cars from here to CAR_GROUP_M: 10 pixels long and less
const CAR_MID_CELL := 0.3
var _mid := {}                       # a parked car's kind -> its mesh there
var _far_copies := {}                # cell -> its far copy, while a kind is laid out
var _cell_now = null
var _coarse := {}                    # a parked car's kind -> its mesh from CAR_GROUP_M

func _group_far(kind: String, lot: Dictionary, under: Node) -> void:
	var groups := {}
	for cell: Vector2i in _far_copies:
		var g := Vector2i((Vector2(cell) / FAR_GROUP).floor())
		if not groups.has(g): groups[g] = []
		groups[g].append(cell)
	for g in groups:
		var cells: Array = groups[g]
		if cells.size() < 2: continue
		var xs := []
		var first := []                  # where each cell's own begin in the square's list
		for cell in cells:
			first.append(xs.size())
			xs.append_array(lot[cell])
		var c := Vector3.ZERO
		for x in xs: c += x[0].origin
		c /= xs.size()
		var one: MultiMesh = _far_copies[cells[0]].multimesh
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = one.use_colors
		mm.use_custom_data = one.use_custom_data
		if kind in LIFE_CARS:
			if not _coarse.has(kind): _coarse[kind] = preload("res://flow.gd").far_mesh(W._near_prop(_merged(kind)), CAR_CELL, true)
			W._filled(mm, _coarse[kind], _placed(xs, c, false, true))      # (one list: a car can be taken out of it, take_car)
			for k in cells.size(): car_lists[[_cars_in, kind, cells[k]]].append([mm, first[k], c])
		else:
			W._lean(mm, xs.size())
			mm.mesh = one.mesh
			mm.buffer = _placed(xs, c, _colored(kind), false)
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = mm
		mmi.position = c
		mmi.layers = Layers.SMALL
		mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		under.add_child(mmi)
		stand_for(mmi, cells.map(func(cell): return _far_copies[cell]), CAR_GROUP_M if kind in LIFE_CARS else GROUP_M, false)


# `mmi`, a square's far props, is drawn in the place of its cells' own from `from` metres on. For what is seen to the
# horizon only: past the END of the square's range Godot hides the cells' own as well (far trees vanished, tried 25 December 2026).
func stand_for(mmi: MultiMeshInstance3D, owns: Array, from := GROUP_M, late := true) -> void:
	mmi.visibility_range_begin = from
	_spare_light(mmi, true)
	mmi.set_meta("wide", CELL * FAR_GROUP * 0.71)      # (city.gd apply_tier: its cells reach this much farther than its middle)
	W.props.append(mmi)
	for own in owns: own.visibility_parent = own.get_path_to(mmi)
	_far_groups.append([mmi, owns, late])


# THE TREES IN THE PHOTOGRAPHIC LOOK: 0 the other look, 1 as Low and Medium have it, 2 from High up, with far trees' shadows.
# Past TREE_SHADOW a tree threw none, and from the air whole avenues of crowns lay on the roads and lawns like green
# stones. There one plain hull of 32 triangles throws it for all six kinds, a draw call a square of FAR_GROUP cells; it is laid
# out when first wanted, and costs nothing without.
var _shades := []
var _tree_shade: ShaderMaterial
var _tree_look := 0
func _trees_wear(look: int) -> void:
	_tree_look = look
	var on := look == 2
	if on:
		if _shades.is_empty(): _shades = _far_shades(xf)
		for cell in yard_nodes: _shade_yards(cell)
	for n in far_shades() + car_hulls: n.visible = on
	for n in tree_mmis:      # (the look's crowns reach past the kit's. Not in the other one: the bounced light goes by these boxes too)
		if is_instance_valid(n): n.extra_cull_margin = 7.0 if look > 0 else 0.0

func far_shades() -> Array:
	var all := _shades.duplicate()
	for cell in _yard_shades: all.append_array(_yard_shades[cell])
	return all

# The same for the trees in a cell's yards. They come and go with their houses.
var _yard_shades := {}
func _shade_yards(cell: Vector2i) -> void:
	if _yard_shades.has(cell): return
	var trees := {}
	for bbl in cell_yards.get(cell, {}):
		for it in yards.get(bbl, {}).get("items", []):
			if not it[0] in TREES: continue
			if not trees.has(it[0]): trees[it[0]] = {cell: []}
			trees[it[0]][cell].append([it[1], it[2]])
	_yard_shades[cell] = _far_shades(trees)

# lists: kind -> cell -> [[where, its colour]]
func _far_shades(lists: Dictionary) -> Array:
	var out := []
	if not lists.is_empty():
		var squares := {}
		var crowns := PackedVector4Array()      # (no colours: the engine would take those for screen ones and bend the numbers)
		for kind in TREES:
			crowns.append(_crown(kind))
			if crowns[-1].x == 0.0 or lists.get(kind, {}).is_empty(): continue      # (none of them here)
			var tree := _merged(kind + "_lod").get_aabb()
			for cell: Vector2i in lists[kind]:
				var g := Vector2i((Vector2(cell) / FAR_GROUP).floor())
				if not squares.has(g): squares[g] = []
				# A cell's own copy stops throwing its shadow when the middle of its box is TREE_SHADOW away, all its trees at once. So
				# each tree carries where that middle is, and this one takes over at the same spot: never both, never neither.
				var trees: Array = lists[kind][cell]
				var all: AABB = trees[0][0] * tree if not trees.is_empty() else AABB()
				for x in trees: all = all.merge(x[0] * tree)
				for x in trees:
					var to_mid: Vector3 = all.get_center() - x[0].origin
					squares[g].append([x[0], Color(to_mid.x, to_mid.y, to_mid.z, crowns.size() - 1 + (6 if x[1].a < 0.75 else 0))])
		if _tree_shade == null: _tree_shade = _shader("res://tree_shade.gdshader", {"from": TREE_SHADOW})
		_tree_shade.set_shader_parameter("crowns", crowns)
		for g in squares:
			var box := AABB(squares[g][0][0].origin, Vector3.ZERO)
			for x in squares[g]: box = box.expand(x[0].origin)
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_colors = true
			W._filled(mm, _hull(_tree_shade), _placed(squares[g], box.get_center(), true, false))
			var mmi := _stand_in(mm, box.get_center(), 0.0, 1560.0 + CELL * FAR_GROUP * 0.71)
			mmi.custom_aabb = AABB(-box.size * 0.5, box.size).grow(14.0)
			mmi.layers = Layers.SMALL
			add_child(mmi)
			out.append(mmi)
	return out

# the kit's crown of a kind, as the shade's hull is told it: half its width, half its height, its middle's height, half its depth
func _crown(kind: String) -> Vector4:
	if not _leaf_mats.has(kind): return Vector4.ZERO
	var mid: Vector3 = _leaf_mats[kind].get_shader_parameter("crown_mid")
	var half: Vector3 = _leaf_mats[kind].get_shader_parameter("crown_half")
	return Vector4(half.x, half.y, mid.y, half.z)

# two rings of eight, a top and a bottom, in a ball of 1 m
var _hull_mesh: ArrayMesh
func _hull(mat: Material) -> Mesh:
	if _hull_mesh != null: return _hull_mesh
	var v := PackedVector3Array()
	for ring in [[-0.35, 0.92], [0.45, 0.86]]:
		for k in 8:
			var a := TAU * (k + 0.5 * float(ring[0] > 0.0)) / 8.0
			v.append(Vector3(cos(a) * ring[1], ring[0], sin(a) * ring[1]))
	v.append(Vector3(0.0, -0.9, 0.0))
	v.append(Vector3(0.0, 1.0, 0.0))
	var idx := PackedInt32Array()
	for k in 8:
		var n := (k + 1) % 8
		idx.append_array([k, n, 8 + k, n, 8 + n, 8 + k, 16, n, k, 17, 8 + k, 8 + n])
	var arr := []
	arr.resize(Mesh.ARRAY_MAX)
	arr[Mesh.ARRAY_VERTEX] = v
	arr[Mesh.ARRAY_INDEX] = idx
	_hull_mesh = ArrayMesh.new()
	_hull_mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
	_hull_mesh.surface_set_material(0, mat)
	return _hull_mesh


# A PARKED CAR SOMEONE DRIVES OFF IN (drive.gd) is emptied out of every list it is drawn from, in the frame the driven one is first
# drawn: written straight into the lists on the card, for no single instance of a list with one half can be moved (world.gd _filled).
# `car`: [kind, its cell, its place in the cell's list or -1 on a lot, its entry there]. `back`: it is parked there again.
var car_lists := {}                  # [_cars_in, kind, cell] -> [[a list it is drawn from, where the cell's begin in it, what it is counted from]]
var taken_cars := {}                 # [kind, cell, place], or for a lot's [kind, where it stood] -> what cars_near said of it: gone
var yards_laid := {}                 # cell -> how often its lots' things have been put up

static func _car_key(it: Array) -> Array:
	return [it[0], Vector3i((it[1].origin * 10.0).round())]


func take_car(car: Array, back := false) -> void:
	var key: Array = [car[0], car[1], car[2]] if car[2] >= 0 else _car_key(car[3])
	if back: taken_cars.erase(key)
	else: taken_cars[key] = car
	var at: int = car[2]
	var x: Transform3D = car[3][0] if at >= 0 else car[3][1]
	var lists: Array = car_lists.get([_cars_in, car[0], car[1]], [])
	if at < 0:
		var lot: Array = car_lists.get(["lots", car[0], car[1]], [[], []])
		lists = lot[1]
		for i in lot[0].size():
			if lot[0][i][0].is_equal_approx(x): at = i
		if back: yard_dirty[car[1]] = true        # (laid again since, it may have no place any more)
		if at < 0: return
	for l in lists:
		var to := Transform3D(x.basis, x.origin - l[2]) if back else Transform3D(Basis.from_scale(Vector3.ZERO), x.origin - l[2])
		var i: int = l[1] + at
		if i >= l[0].instance_count: continue
		var card := RenderingServer.get_rendering_device()
		if card == null:
			l[0].set_instance_transform(i, to)
			continue
		var b := to.basis
		var row := PackedFloat32Array([b.x.x, b.y.x, b.z.x, to.origin.x, b.x.y, b.y.y, b.z.y, to.origin.y, b.x.z, b.y.z, b.z.z, to.origin.z])
		card.buffer_update(RenderingServer.multimesh_get_buffer_rd_rid(l[0].get_rid()), i * 80, 48, row.to_byte_array())


# the parked cars within r of p (Godot's ground): [kind, cell, place or -1, entry, transform, paint]
func cars_near(p: Vector2, r: float) -> Array:
	var out := []
	for x in range(floori((p.x - r) / CELL), floori((p.x + r) / CELL) + 1):
		for z in range(floori((p.y - r) / CELL), floori((p.y + r) / CELL) + 1):
			var cell := Vector2i(x, z)
			for kind in LIFE_CARS:
				var list: Array = parked(kind).get(cell, [])
				for i in list.size():
					var o: Vector3 = list[i][0].origin
					if absf(o.x - p.x) < r and absf(o.z - p.y) < r and not taken_cars.has([kind, cell, i]):
						out.append([kind, cell, i, list[i], list[i][0], list[i][1]])
			for id in cell_yards.get(cell, {}):
				for it in yards.get(id, {}).get("items", []):
					if it[0] in LIFE_CARS and absf(it[1].origin.x - p.x) < r and absf(it[1].origin.z - p.y) < r and not taken_cars.has(_car_key(it)):
						out.append([it[0], cell, -1, it, it[1], it[2]])
	return out


# The benchmark's switch: false draws the streets as before, a call a cell to the horizon and whole cars into every shadow layer.
var _far_groups := []                # [a square's node, its cells' own, is it lamps (they have a switch of their own)]
var _car_shades := []                # [a cell's near cars, what stands for them farther off, the last of it]
func group_cut(on: bool, late := true) -> void:
	for g in _far_groups:
		if g[2] != late: continue
		for own in g[1]: own.visibility_parent = own.get_path_to(g[0]) if on else NodePath()
		g[0].visible = on

func far_cut(on: bool) -> void:
	group_cut(on, false)
	for c in _car_shades:
		c[0].visibility_range_end = c[3][0] if on else TREE_SHADOW
		c[0].cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if on else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		c[1][0].visible = on
		c[1][1].visibility_range_begin = c[3][0] if on else TREE_SHADOW
		c[1][1].visibility_range_end = c[3][1] if on else CAR_GROUP_M
		c[2].visibility_range_begin = c[3][1] if on else CAR_GROUP_M


# instances as a MultiMesh's buffer, about `c`: 12 floats of transform (rows), then the colour, then the custom data (life cars' paint)
static func _placed(xs: Array, c: Vector3, colored: bool, life_car: bool) -> PackedFloat32Array:
	var stride := 12 + (4 if colored or life_car else 0) + (4 if life_car else 0)
	var buf := PackedFloat32Array()
	buf.resize(xs.size() * stride)
	for i in xs.size():
		var x: Transform3D = xs[i][0]
		var tx := Transform3D(x.basis, x.origin - c)
		var b0 := i * stride
		var bx := tx.basis
		buf[b0] = bx.x.x; buf[b0 + 1] = bx.y.x; buf[b0 + 2] = bx.z.x; buf[b0 + 3] = tx.origin.x
		buf[b0 + 4] = bx.x.y; buf[b0 + 5] = bx.y.y; buf[b0 + 6] = bx.z.y; buf[b0 + 7] = tx.origin.y
		buf[b0 + 8] = bx.x.z; buf[b0 + 9] = bx.y.z; buf[b0 + 10] = bx.z.z; buf[b0 + 11] = tx.origin.z
		var o := b0 + 12
		if colored or life_car:
			var cc: Color = xs[i][1] if colored else Color.WHITE
			buf[o] = cc.r; buf[o + 1] = cc.g; buf[o + 2] = cc.b; buf[o + 3] = cc.a
			o += 4
		if life_car:
			var pc: Color = xs[i][1]
			buf[o] = pc.r; buf[o + 1] = pc.g; buf[o + 2] = pc.b; buf[o + 3] = pc.a if pc.a < 0.25 else 0.0      # (_tone_of)
	return buf


# the bus stops, once flow.gd knows where the buses wait: [its middle, the way to the kerb, "shelter" or "busstop"]
const STOP_CELL := 300.0
func put_stops(items: Array) -> void:
	for kind in ["shelter", "busstop"]:
		var by := {}
		for it in items:
			if it[2] != kind:
				continue
			var x := Transform3D(Basis(Vector3.UP, _yaw_of(it[1]) - PI * 0.5), g3(it[0].x, it[0].y, KERB_H))
			var k := Vector2i(floori(x.origin.x / STOP_CELL), floori(x.origin.z / STOP_CELL))
			if not by.has(k):
				by[k] = []
			by[k].append([x, Color.WHITE])
		xf[kind] = by
		for k in by:
			for mmi in _batch(kind, by[k]):
				add_child(mmi)


# THE BOUNCED LIGHT (SDFGI, Max and up) DRAWS WHAT STANDS ROUND THE CAMERA AGAIN AS IT MOVES, into cells of 0.4 to 6.4 m: all that is
# static within 400 m, whatever its visibility range. So every tree was drawn four times over there and every parked car and
# lamp post with its 4,000 triangles: of a low flight's frames of 29M triangles some held 52M, and one after a jump 125M, which
# Godot's counters leave out. Now the lightest copy of a thing stands for it. All of them are lit by it as before.
var _light_spares := []
var light_once := true               # false: every copy, as before (the benchmark's switch `lightcopies`)
func _spare_light(n: GeometryInstance3D, stays := _cell_now != null) -> void:
	if n.gi_mode != GeometryInstance3D.GI_MODE_STATIC: return
	n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	if stays: _light_spares.append(n)      # (the town's own; yards come and go)

func set_light_once(on: bool) -> void:
	light_once = on
	for n in _light_spares: n.gi_mode = GeometryInstance3D.GI_MODE_DISABLED if on else GeometryInstance3D.GI_MODE_STATIC


var _far_trees := {}

# At aerial distances a closed hull around the wood reads as a solid
# diamond after leaf fall. Keep open forks inside a separate leafy crown.
func _far_tree(m: Mesh) -> Mesh:
	if m == null:
		return null
	if _far_trees.has(m):
		return _far_trees[m]
	var leaf := Color(0.27,0.42,0.16)
	var photo := {}      # the same tree in the photographic look: its leaf, its crown's middle and size
	var box := m.get_aabb()
	var base := box.position.y
	for si in m.get_surface_count():
		var mat := m.surface_get_material(si)
		if mat is ShaderMaterial and mat.shader == preload("res://foliage.gdshader"):
			leaf = mat.get_shader_parameter("leaf")
			for k in ["photo_leaf", "photo_gold", "crown_mid", "crown_half"]:
				if mat.get_shader_parameter(k) != null: photo[k] = mat.get_shader_parameter(k)
			var verts: PackedVector3Array = m.surface_get_arrays(si)[Mesh.ARRAY_VERTEX]
			box = AABB(verts[0],Vector3.ZERO)
			for v in verts: box = box.expand(v)
			break
	var c := box.get_center()
	var h := box.size * 0.5
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var root := Vector3(0,base,0)
	var fork := root.lerp(c,0.48)
	var width := clampf(h.x*0.064,0.16,0.36)
	st.set_normal(Vector3.UP)
	st.set_uv(Vector2.ZERO)
	for side in [Vector3.RIGHT,Vector3.BACK]:
		st.add_vertex(root-side*width)
		st.add_vertex(root+side*width)
		st.add_vertex(fork+Vector3.UP*width)
	# Tapered forks in different planes, rotated with each planting.
	for k in 7:
		var angle := k*2.39996
		var d := Vector3(cos(angle),0,sin(angle))
		var cross_arm := d.cross(Vector3.UP)
		var reach := d * h * (0.69+0.19*sin(k*3.7))
		var tip := c + reach + Vector3.UP*h.y*(0.24+0.50*cos(k*1.4))
		var elbow := fork.lerp(tip,0.56) + cross_arm*width
		st.set_uv(Vector2(0,0.22))
		st.add_vertex(fork-cross_arm*width)
		st.add_vertex(fork+cross_arm*width)
		st.add_vertex(elbow)
		for signum in [-1.0,1.0]:
			st.set_uv(Vector2(0,0.75))
			st.add_vertex(elbow-cross_arm*width*0.68)
			st.add_vertex(elbow+cross_arm*width*0.68)
			st.add_vertex(tip+cross_arm*signum*h.x*0.21)
	# Two staggered, irregular rings with shared normals soften the silhouette.
	for k in 9:
		var t := TAU*k/9.0
		var d := Vector3(cos(t),0,sin(t))
		var extent := d*h*(0.82+0.14*cos(k*2.8))
		st.set_uv(Vector2(1,0.72+0.09*sin(k*3.3)))
		st.set_normal((Vector3.UP+d*0.72).normalized())
		st.add_vertex(c+extent+Vector3.UP*h.y*(-0.24+0.16*sin(k*2.7)))
		st.set_uv(Vector2(1,0.96+0.14*cos(k*3.4)))
		st.set_normal((Vector3.UP+d*0.42).normalized())
		st.add_vertex(c+extent.rotated(Vector3.UP,-0.32)*0.83+Vector3.UP*h.y*(0.44+0.19*cos(k*2.4)))
	st.set_normal(Vector3.UP)
	st.set_uv(Vector2(1,1.08))
	st.add_vertex(c+Vector3.UP*h.y*0.91)
	const FIRST := 3*(2+7*3)
	for i in FIRST: st.add_index(i)
	for k in 9:
		var a := FIRST+2*k
		var b := FIRST+2*((k+1)%9)
		for idx in [a,b,a+1,b,b+1,a+1,a+1,b+1,FIRST+18]:
			st.add_index(idx)
	photo.merge({"leaf":leaf,"crown":c,"canopy_noise":_noise_tex(0.08,61)})
	st.set_material(_shader("res://distant_tree.gdshader",photo))
	var out := st.commit()
	_far_trees[m] = out
	return out


static func _tris_of(m: Mesh) -> int:
	var n := 0
	for i in m.get_surface_count():
		var a: Array = m.surface_get_arrays(i)
		n += (a[Mesh.ARRAY_INDEX].size() if a[Mesh.ARRAY_INDEX] != null else a[Mesh.ARRAY_VERTEX].size()) / 3
	return n


# One kind's instances (one cell) as MultiMeshInstance3Ds, one per surface of its kit part.
func _batch(kind: String, xs: Array) -> Array:
	var out := []
	var life_car: bool = kind in LIFE_CARS
	var colored := _colored(kind)
	var c := Vector3.ZERO
	for x in xs: c += x[0].origin
	c /= max(1, xs.size())
	# [merged mesh, range from, range to]: a tree is its full model near and its LOD beyond.
	# Each kind is one mesh, a surface a material (its parts' transforms baked in), so a cell
	# draws it with one MultiMesh: a MultiMesh a surface made 7,200 of them for 33,000 props
	var sets := []
	if kind in TREES:
		sets.append([_merged(kind), 0.0, TREE_NEAR, true])
		# the LOD casts a shadow only to TREE_SHADOW: past it a tree's shadow is a few pixels in the far
		# shadow splits, yet every LOD tree out to 1.5 km was drawn again into each split (the PC benchmark:
		# shadows off took Great City fly-low at ultra from 18.8 to 22.7 fps, 2,655 -> 998 draw calls)
		var lod := _merged(kind + "_lod")
		sets.append([lod, TREE_NEAR, TREE_SHADOW, true])
		# past TREE_FAR a tree is a few pixels: a coarse copy of the LOD (~10,000 triangles) is enough
		sets.append([lod, TREE_SHADOW, TREE_FAR, false])
		sets.append([_far_tree(lod), TREE_FAR, 1500.0, false])
	else:
		sets.append([_merged(kind), 0.0, 0.0, true])
	var stride := 12 + (4 if colored or life_car else 0) + (4 if life_car else 0)
	# All four tree ranges share one placement stream. The middle two
	# even use the same geometry, differing only in shadow participation.
	var buf := PackedFloat32Array()
	var shared := {}
	for st in sets:
		var mesh: Mesh = st[0]
		# some kit pieces are far denser than their size needs (a hydrant 43,158 triangles, a manhole
		# cover 6,301, a parked car ~10,000; ~1,200 hydrants in a city): above NEAR_BUDGET they are
		# simplified once at load, fine enough to look the same up close (world.gd _near_prop)
		if not kind in TREES and not kind in KIT_LODS:
			mesh = W._near_prop(mesh)
		if mesh == null:
			continue
		var mm: MultiMesh = shared.get(mesh)
		if mm == null:
			mm = MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.use_colors = colored or life_car
			# life's car shader: paint in the custom data, white instance colour (see traffic.gd)
			mm.use_custom_data = life_car
			# one buffer write, not a call an instance
			if buf.is_empty(): buf = _placed(xs, c, colored, life_car)
			W._filled(mm, mesh, buf)
			shared[mesh] = mm
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = mm
		mmi.position = c
		if kind in TREES and st[1] != TREE_LIT: _spare_light(mmi)
		if kind in TREES:
			# trees read from the air: their own ranges, not the props' tier range
			mmi.visibility_range_begin = st[1]
			mmi.visibility_range_end = st[2]
			if not st[3]:
				mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			if _tree_look > 0: mmi.extra_cull_margin = 7.0
			tree_mmis.append(mmi)
		elif kind in FAR:
			# far props (parked cars, signals, shelters, boats...) are drawn out to the tier's prop range
			# (3 km): only the copy inside TREE_SHADOW casts a shadow, so the sun's far shadow splits do not
			# draw every one of them again. Both copies share the one MultiMesh.
			mmi.visibility_range_begin = TREE_SHADOW
			mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			if kind in SCATTERED: mmi.visibility_range_end = SCATTERED_END
			else: W.props.append(mmi)
			# beyond TREE_SHADOW a detailed kind draws a simplified mesh (world.gd _far_prop)
			if _cell_now != null and not kind in SCATTERED: _far_copies[_cell_now] = mmi
			var far: Mesh = _lighter(kind, mesh)
			if far != null:
				var fmm: MultiMesh = W._twin(mm, far, buf)
				mmi.multimesh = fmm
			var near_mmi := MultiMeshInstance3D.new()
			near_mmi.multimesh = mm
			near_mmi.position = c
			near_mmi.visibility_range_end = TREE_SHADOW
			_spare_light(near_mmi)
			out.append(near_mmi)
			if kind in KIT_LODS and far != null:
				# (made in Blender with a copy for each: the whole one near by, the light one to TREE_SHADOW and in every shadow)
				near_mmi.visibility_range_end = FURN_NEAR
				near_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				for from: float in [0.0, FURN_NEAR]:
					if kind == "weedreed" and from == 0.0: continue      # (thin blades standing close: their own shade is the shader's)
					var light := _stand_in(mmi.multimesh, c, from, TREE_SHADOW if from > 0.0 else FURN_NEAR)
					if from > 0.0: light.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON if not kind in LOW else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
					out.append(light)
			elif far != null and kind in LIFE_CARS:
				# A parked car is up to 6,000 triangles, and was drawn again with them into each of the sun's shadow layers: a copy made for
				# it throws the shadow now (flow.gd shade_mesh). Looked at, it is whole to CAR_SHADE, simplified past it, and simpler still
				# from CAR_MID: each less than a pixel off.
				if not _mid.has(kind): _mid[kind] = [preload("res://flow.gd").far_mesh(mesh, CAR_MID_CELL, true), preload("res://flow.gd").shade_mesh(mesh, 700)]
				var look := 2 if _cars_in else 0
				if look > 0 and _mid[kind].size() < 3: _mid[kind].append_array([_far_car(kind, mesh), preload("res://flow.gd").shade_mesh(mesh, 400)])
				var far_mm: MultiMesh = mmi.multimesh
				near_mmi.visibility_range_end = _car_reach[0]
				near_mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				mmi.multimesh = W._twin(mm, _mid[kind][look], buf)
				mmi.visibility_range_begin = _car_reach[1]
				var shade := _stand_in(W._twin(mm, _mid[kind][look + 1], buf), c, 0.0, TREE_SHADOW)
				shade.material_override = _shade_mat()
				var seen := _stand_in(far_mm, c, _car_reach[0], _car_reach[1])
				seen.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				var more := [shade, seen]
				out.append_array(more)
				if look > 0 and not PhotoLook.lean: out.append(_under_car(kind, mm, buf, c))
				if _cell_now != null: _car_shades.append([near_mmi, more, mmi, _car_reach])
		else:
			if kind in ["manhole", "grassmat", "steam", "lawnedge"]:
				mmi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			mmi.visibility_range_end = SMALL_RANGE if kind != "lawnedge" else FURN_NEAR
			mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if kind in ["manhole", "steam", "lawnedge", "weeddune", "driftwood", "quayladder", "lifebuoy"] else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
			near_props.append(mmi)
			# a detailed piece (some are 43,000 triangles) whole only inside FURN_NEAR, simplified to SMALL_RANGE
			var ffar: Mesh = _lighter(kind, mesh)
			if ffar != null and kind != "chainlink":
				mmi.visibility_range_end = FURN_NEAR
				var fmm: MultiMesh = W._twin(mm, ffar, buf)
				var fmi := MultiMeshInstance3D.new()
				fmi.multimesh = fmm
				fmi.position = c
				fmi.visibility_range_begin = FURN_NEAR
				fmi.visibility_range_end = SMALL_RANGE
				fmi.gi_mode = mmi.gi_mode
				_spare_light(mmi)
				fmi.cast_shadow = mmi.cast_shadow
				near_props.append(fmi)
				out.append(fmi)
				if mmi.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_ON:
					# (the simplified one throws the shadow near by as well: no shadow shows what it leaves out)
					mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
					var shade := _stand_in(fmm, c, 0.0, FURN_NEAR)
					near_props.append(shade)
					out.append(shade)
		out.append(mmi)
		if kind == "chainlink":
			# the blended mesh casts no shadow: a cut-out copy throws the fence's dappled
			# shadow (else only its rails' would fall on the walk, a lone dark line)
			var sh := MultiMeshInstance3D.new()
			var smm := MultiMesh.new()
			smm.transform_format = MultiMesh.TRANSFORM_3D
			var sbuf := PackedFloat32Array()
			sbuf.resize(xs.size() * 12)
			for i in xs.size():
				for j in 12:
					sbuf[i * 12 + j] = buf[i * stride + j]
			W._filled(smm, _merged("chainlink", "chainmesh"), sbuf)
			sh.multimesh = smm
			sh.material_override = _chain_shadow()
			sh.position = c
			sh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
			sh.visibility_range_end = SMALL_RANGE
			near_props.append(sh)
			out.append(sh)
	for mi in out: mi.layers = Layers.SMALL
	if kind in TREES:
		# the city's reflection has the far shape of every tree, near ones too (layers.gd)
		var ri := MultiMeshInstance3D.new()
		ri.multimesh = tree_mmis[-1].multimesh
		ri.position = c
		ri.layers = Layers.REFLECTION_ONLY
		ri.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		ri.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		ri.visibility_range_end = 1500.0
		out.append(ri)
	return out


# (a parked car's shadow copy has no surface of its own to speak of: any plain material will do)
var _plain: StandardMaterial3D
func _shade_mat() -> StandardMaterial3D:
	if _plain == null: _plain = StandardMaterial3D.new()
	return _plain


# What the parked cars of a cell keep of the sky's light from the road under and beside them: a sheet for each (car_shade.gdshader), for
# those within UNDER_M of the eye (car_under.gdshaderinc). `mm`, `buf`, `c`: the whole cars', whose list it shares in form, so that one
# someone drives off in takes its shade along (take_car).
const UNDER_M := 110.0
const UNDER_OUT := 1.3
var _car_sheets := {}      # a car's kind -> its sheet
func _under_car(kind: String, mm: MultiMesh, buf: PackedFloat32Array, c: Vector3) -> MultiMeshInstance3D:
	if not _car_sheets.has(kind):
		var is_: Dictionary = preload("res://car_kinds.gd").KINDS[kind]
		var middle: float = mm.mesh.get_aabb().get_center().z
		var half := Vector2(is_.wide / 2.0 - 0.04, is_.long / 2.0 - 0.12)
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		for s in [Vector2(-1, -1), Vector2(1, -1), Vector2(1, 1), Vector2(-1, -1), Vector2(1, 1), Vector2(-1, 1)]:
			var at: Vector2 = s * (half + Vector2(UNDER_OUT, UNDER_OUT))
			st.set_normal(Vector3.UP)
			st.set_uv(at)
			st.set_uv2(half)
			st.add_vertex(Vector3(at.x, 0.022, middle + at.y))
		st.set_material(_shader("res://car_shade.gdshader", {}))
		_car_sheets[kind] = st.commit()
	var out := MultiMeshInstance3D.new()
	out.multimesh = W._twin(mm, _car_sheets[kind], buf)
	out.position = c
	out.visibility_range_end = UNDER_M + CELL * 0.71
	out.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	out.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	return out


# a light copy that throws the shadow of the whole one drawn in its place
func _stand_in(mm: MultiMesh, c: Vector3, from: float, to: float) -> MultiMeshInstance3D:
	var out := MultiMeshInstance3D.new()
	out.multimesh = mm
	out.position = c
	out.visibility_range_begin = from
	out.visibility_range_end = to
	out.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_SHADOWS_ONLY
	out.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	return out


# A kind's kit parts as one mesh: its plain colours together in one surface (kitpaint.gdshader; one each made 29 draw calls of a
# newsstand), the bedding plants' leaves and petals in another, and a surface for each of the rest with its swapped material (on this
# copy, never on the imported mesh). only: keep just that material's surfaces (the fence's shadow caster).
var _merged_cache: Dictionary = {}
var _kitpaint: ShaderMaterial
var _bedding: ShaderMaterial
const LIVERY := {"vary_cloth": 1.0, "vary_cloth_under": 2.0, "vary_chair": 3.0}
const BEDDING := {"bed_petal": 0.5, "bed_eye": 0.25, "bed_leaf": 0.75, "bed_leaf2": 0.75, "bed_box": 1.0, "bed_box2": 1.0, "bed_box3": 1.0}

# does the instance's own colour go over this kind's (_placed)? The merged surface keeps its colours in the vertices, so such a kind stays as it is.
static func _colored(kind: String) -> bool:
	return kind == "boat" or kind in TREES or kind.begins_with("weed") or kind in ["grassmat", "lawnedge"]

func _merged(kind: String, only := "") -> Mesh:
	var key := kind + "|" + only
	if _merged_cache.has(key):
		return _merged_cache[key]
	var parts: Array = _kit.get(kind, [])
	var base := kind.trim_suffix("_lod")
	var am: ArrayMesh = null
	var one := only == "" and not base in LIFE_CARS and not _colored(base)
	var plain := {}                    # which of the two -> its arrays
	for part in parts:
		var mesh: Mesh = part[0]
		if mesh == null:
			continue
		var pxf: Transform3D = part[1]
		for si in mesh.get_surface_count():
			var src: Material = part[2] if part.size() > 2 and part[2] != null else mesh.surface_get_material(si)
			var mname := src.resource_name if src else ""
			if only != "" and mname != only:
				continue
			var arr := mesh.surface_get_arrays(si)
			if pxf != Transform3D.IDENTITY:
				var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
				for i in v.size():
					v[i] = pxf * v[i]
				arr[Mesh.ARRAY_VERTEX] = v
				if arr[Mesh.ARRAY_NORMAL] != null:
					var nn: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
					var nb := pxf.basis.inverse().transposed()
					for i in nn.size():
						nn[i] = (nb * nn[i]).normalized()
					arr[Mesh.ARRAY_NORMAL] = nn
				arr[Mesh.ARRAY_TANGENT] = null
			var end := _final_mat(base, mname, src)
			if one and arr[Mesh.ARRAY_NORMAL] != null and end is BaseMaterial3D and end == src and end.albedo_texture == null and not end.emission_enabled and end.transparency == BaseMaterial3D.TRANSPARENCY_DISABLED:
				_gather(plain, "bedding" if BEDDING.has(mname) else "paint", arr, end, mname)
				continue
			if am == null:
				am = ArrayMesh.new()
			am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, _stems(arr) if mname.begins_with("leaves_") else 0)
			am.surface_set_material(am.get_surface_count() - 1, end)
	if not plain.is_empty() and _kitpaint == null:
		_kitpaint = _shader("res://kitpaint.gdshader", {})
		_bedding = _shader("res://bedding.gdshader", {})
	for which in plain:
		if am == null:
			am = ArrayMesh.new()
		am.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, plain[which])
		am.surface_set_material(am.get_surface_count() - 1, _kitpaint if which == "paint" else _bedding)
	_merged_cache[key] = am
	return am


# one plain surface added to those before it, its material written into its corners
func _gather(plain: Dictionary, which: String, arr: Array, m: BaseMaterial3D, mname: String) -> void:
	if not plain.has(which):
		var to := []
		to.resize(Mesh.ARRAY_MAX)
		to[Mesh.ARRAY_VERTEX] = PackedVector3Array(); to[Mesh.ARRAY_NORMAL] = PackedVector3Array()
		to[Mesh.ARRAY_COLOR] = PackedColorArray(); to[Mesh.ARRAY_INDEX] = PackedInt32Array()
		if which == "paint": to[Mesh.ARRAY_TEX_UV] = PackedVector2Array()
		plain[which] = to
	var all: Array = plain[which]
	var n: int = arr[Mesh.ARRAY_VERTEX].size()
	var from: int = all[Mesh.ARRAY_VERTEX].size()
	all[Mesh.ARRAY_VERTEX].append_array(arr[Mesh.ARRAY_VERTEX])
	all[Mesh.ARRAY_NORMAL].append_array(arr[Mesh.ARRAY_NORMAL])
	var c := m.albedo_color             # (as the screen has it: kitpaint.gdshader makes it light again)
	if which == "bedding": c = c.srgb_to_linear()
	c.a = float(BEDDING[mname]) if which == "bedding" else m.roughness
	var cs := PackedColorArray(); cs.resize(n); cs.fill(c)
	all[Mesh.ARRAY_COLOR].append_array(cs)
	if which == "paint":
		var us := PackedVector2Array(); us.resize(n); us.fill(Vector2(m.metallic, LIVERY.get(mname, 0.0)))
		all[Mesh.ARRAY_TEX_UV].append_array(us)
	var ix: PackedInt32Array = arr[Mesh.ARRAY_INDEX] if arr[Mesh.ARRAY_INDEX] != null else PackedInt32Array(range(n))
	for i in ix.size(): ix[i] += from
	all[Mesh.ARRAY_INDEX].append_array(ix)


# What stands for a piece from FURN_NEAR on, or null where it is light enough as it is: the copy made for it in Blender
# (<part>_lod.glb), or its corners merged where it is a heavy one without.
# a parked car of the photographic look from _photo_reach on: made from the light model, whose windows a few hundred triangles still hold
func _far_car(kind: String, whole: Mesh) -> Mesh:
	var light: Mesh = LM.mesh(kind + "_lo")
	if light == null: return W._slim(whole, 500)
	var out: Mesh = preload("res://flow.gd").far_mesh(light, CAR_MID_CELL, true)
	out.surface_set_material(0, whole.surface_get_material(0))
	return out


func _lighter(kind: String, mesh: Mesh) -> Mesh:
	if not kind in TREES and not _kit.get(kind + "_lod", []).is_empty(): return _merged(kind + "_lod")
	if W._tris(mesh) > W.PROP_DETAILED:
		if not _slimmed.has(kind): _slimmed[kind] = W._slim(mesh, 1400 if kind in LIFE_CARS else 500)
		if _slimmed[kind] != null: return _slimmed[kind]
	return W._far_prop(mesh)
var _slimmed := {}


func _final_mat(kind: String, mname: String, src: Material) -> Material:
	if kind in LIFE_CARS:
		return _car_mat
	if mname == "paint" and (kind == "boat" or kind in TREES):
		return _paint
	if mname.begins_with("leaves_") and kind.trim_suffix("_lod") in TREES: return _leaves(kind.trim_suffix("_lod"), mname)
	if _mats.has(mname):
		return _mats[mname]
	if mname == "water" and kind == "fountain":
		return _fountain_water()
	if mname == "spill":
		return _spill()
	return src


# a kind's leaves: its species' material, told how large the kind's crown is (foliage.gdshader works out from it what light gets in)
var _leaf_mats := {}
func _leaves(kind: String, mname: String) -> Material:
	if _leaf_mats.has(kind): return _leaf_mats[kind]
	var m: ShaderMaterial = _mats[mname].duplicate()
	var box := AABB()
	for part in _kit.get(kind, _kit.get(kind + "_lod", [])):
		var src: Material = part[2] if part.size() > 2 and part[2] != null else part[0].surface_get_material(0)
		if src and src.resource_name == mname: box = part[1] * part[0].get_aabb()
	if box.size.y > 0.0:
		m.set_shader_parameter("crown_mid", box.get_center())
		m.set_shader_parameter("crown_half", box.size * 0.5)
	_leaf_mats[kind] = m
	return m


var _chs: Material

func _chain_shadow() -> Material:
	if _chs == null:
		_chs = _shader("res://chainlink_shadow.gdshader", {})
	return _chs


# Still water in a fountain's bowls: dark and glassy with a stir of ripples (the city's
# water material foams wherever it lies near land); the spill and jet thin white water.
var _fw: Material
var _sp: Material

func _fountain_water() -> Material:
	if _fw == null:
		_fw = _shader("res://fountain_water.gdshader", {})
	return _fw


func _spill() -> Material:
	if _sp == null:
		_sp = _shader("res://spill.gdshader", {})
	return _sp


# The signals' cycle (signal_lamp.gdshader), for anything that wants to agree with the
# lights (the life step's traffic): an approach heading (radians, payload frame or world,
# any) -> 0 green, 1 amber, 2 red. 60 s from the engine clock; the group is the heading
# folded to half a turn, so crossing streets are always in different groups.
static func signal_state(heading: float, t := -1.0) -> int:
	if t < 0.0:
		t = preload("res://city_clock.gd").now()
	var g := 1.0 if fposmod(heading + PI * 0.25, PI) >= PI * 0.5 else 0.0
	var ph := fposmod(t - g * 30.0, 60.0)
	return 0 if ph < 24.0 else (1 if ph < 27.0 else 2)


# ------------------------------------------------------------------ lots' yards
#
# A lot's open ground (the lot less its buildings) is dressed by what the lot is: a
# shop's or an office's forecourt is a paved plaza with trees in pits, planters and
# benches; an apartment house's yard a garden of small trees, shrubs in tubs and a bench;
# industry and empty land stay bare. world.gd calls clear_lot while a lot is torn down or
# building and dress_lot once a finished building stands (buildings' _dyn_building, on
# every rebuild of its cell): both are idempotent, and a change rebuilds only the yard
# batches of that 150 m cell, on the next idle frame.
var yards: Dictionary = {}       # bbl -> {"sig": String, "items": [[kind, Transform3D, Color]]}
var yard_cell: Dictionary = {}   # bbl -> Vector2i
var yard_nodes: Dictionary = {}  # Vector2i -> [MultiMeshInstance3D]
var yard_dirty: Dictionary = {}
var _flush_queued := false
var cell_yards: Dictionary = {}  # Vector2i -> {bbl: true}: the lots yard_cell puts there
var _dress_due: Dictionary = {}  # bbl -> true: its finish changed, its yard is to be looked at again


func _lot_footprints(bbl: String) -> Array:
	var d: Dictionary = game.get(bbl, {})
	var m: Dictionary = _stands(bbl)
	if not m.is_empty() and not W._open_site(d): return W.mason.parts(m).map(func(p): return p[0]) + m.yards
	if not d.is_empty():
		if W._open_site(d) or float(d.get("h", 0.0)) <= 0.0:
			return []
		var base := []
		for tier in W._tiers_of(d):
			if tier[1]<0.5: base.append(tier[0])
		if not base.is_empty(): return base
		return [W._footing(d, W.lot_ring.get(bbl, PackedVector2Array()))]
	return _payload_feet.get(bbl, [])


var _payload_feet: Dictionary = {}   # bbl -> [PackedVector2Array]
var _lot_cls: Dictionary = {}
var _sites := {}

func _index_lots() -> void:
	for b in P["buildings"]:
		var k := str(b["bbl"])
		if not _payload_feet.has(k):
			_payload_feet[k] = []
		if float(b.get("base",0))>=0.5: continue
		_payload_feet[k].append(W._ring2(b["ring"]))
	for p in P["parcels"]:
		_lot_cls[str(p["bbl"])] = str(p["cls"])
		if p.has("product"): _sites[str(p.bbl)]=p


# The class sets the layout. Actual component condition drives wear,
# independent of class, until the next finish update.
func _finish(bbl: String) -> Dictionary:
	return looks.get(bbl,game.get(bbl,{}).get("finish",{}))

func _condition(bbl: String) -> float:
	var f := _finish(bbl)
	return clampf((float(f.get("lobbyCondition",0.85))+float(f.get("facadeCondition",0.85)))*0.5,0,1)

func _beds(bbl: String, parts: Array, front: Array, feet: Array, items: Array) -> void:
	var lot: PackedVector2Array = W._ccw(W.lot_ring[bbl])
	var t: Vector2 = front[0].direction_to(front[1])
	var v := -t.orthogonal()
	var start := _walk_origin(bbl,front)
	var grade: String = _finish(bbl).get("grade","B")
	var premium := grade in ["Trophy","A"]
	var length := minf(front[3]-3.6,10.0 if premium else 5.0)
	if length<2.5 or grade=="C": return
	var width := 2.4 if premium else 1.25
	var health := _condition(bbl)
	for x in [-3.5-width,3.5]:
		var p: Vector2 = start+t*x+v*1.65
		if not _fits(_rect(p,t,width,length),lot,feet): continue
		var clear := true
		for item in items:
			var pos: Vector3 = item[1].origin
			var delta := Vector2(pos.x,-pos.z)-p
			if delta.dot(t)>-1 and delta.dot(t)<width+1 and delta.dot(v)>-1 and delta.dot(v)<length+1:
				clear=false
		if not clear: continue
		_pad(parts,p,t,width,length,0.02,"",Color(0.39,0.37,0.32),0.18)
		_pad(parts,p+t*0.19+v*0.19,t,width-0.38,length-0.38,0.21,"grass")
		var count := maxi(1,int(length/2.0))
		for j in count:
			var q := p+t*width*0.5+v*length*(j+0.5)/count
			var rot := Basis(Vector3.UP,_yaw_of(v))
			var kind := "entry_garden" if premium and health>0.6 else "weeds_low"
			items.append([kind,Transform3D(rot,g3(q.x,q.y,KERB_H+0.21)),Color(1,0.72+health*0.28,0.85)])


func _sig(bbl: String) -> String:
	var d: Dictionary = game.get(bbl, {})
	var sig := "%s/%s/%s/%s/%s" % [d.get("h","-"),d.get("fill",d.get("cov","-")),W._open_site(d),d.get("cls","-"),hash([d.get("fp",[]),d.get("tiers",[]),_finish(bbl),d.get("cons",false),d.get("product"),d.get("stalls"),d.get("floors"),_stands(bbl).get("quad")])]
	return sig + "/open" if _opens() else sig


# From High up the photographic look has its own empty lots and yards (open_lots.gd). Switched in play, or the setting changed across
# that line, every lot is dressed again, the nearest first.
var _open := OpenLots.new(self)
var _open_shown := false
var _reopened := false
var _machines_due := {}              # cell -> what stands in its lots and waits for the sites' models (world.gd _load_sites comes last)

func _opens() -> bool: return PhotoLook.has("lots") and PhotoLook.has("tones") and not PhotoLook.lean

func _reopen() -> void:
	_open_shown = _opens()
	_reopened = true
	if _photo_shown and not _car_lots.is_empty(): _show_cars()      # (other bodies, and those rows)
	var lots: Array = _lot_cls.keys()      # (also those that have nothing: a loft's yard is this look's alone)
	var cam := get_viewport().get_camera_3d()
	if cam != null:
		var at := Vector2(cam.global_position.x, -cam.global_position.z)
		var far := {}
		for b in lots: far[b] = _lot_dist(b, at)
		lots.sort_custom(func(a, b): return far[a] < far[b])
	for b in lots: dress_soon(b)

func _stand_machines() -> void:
	if W.sites.parts.is_empty(): return
	for cell in _machines_due:
		for n in _open.stand(_machines_due[cell]):
			add_child(n)
			yard_nodes[cell].append(n)
	_machines_due = {}


func dress_lot(bbl: String) -> void:
	bbl = str(bbl)
	var sig := _sig(bbl)
	if yards.has(bbl) and yards[bbl]["sig"] == sig:
		return
	var y := _yard(bbl)
	if y.is_empty():
		if yards.has(bbl):
			yards.erase(bbl)
			_mark(bbl)
		return
	yards[bbl] = y
	_mark(bbl)


# What a lot's open ground is: a built lot's garden or forecourt, or, while a "land" lot stands
# empty (nothing of the game's on it), New York's vacant lot: gravel and weeds behind a
# chain-link fence on its street sides, a little scrub.
# Site details share the yard cell's mesh. Coordinates run along a parcel
# edge, then left into the site. Heights are relative to the sidewalk.
static func _rect(a: Vector2, t: Vector2, w: float, d: float) -> PackedVector2Array:
	var v := -t.orthogonal()*d
	return PackedVector2Array([a,a+t*w,a+t*w+v,a+v])

func _fits(r: PackedVector2Array, lot: PackedVector2Array, feet: Array) -> bool:
	for p in r:
		if not Geometry2D.is_point_in_polygon(p,lot) or on_footway(p): return false
	if not Geometry2D.clip_polygons(r,lot).is_empty(): return false
	for f in feet:
		if not Geometry2D.intersect_polygons(r,f).is_empty(): return false
	return true

static func _pad(parts: Array, a: Vector2, t: Vector2, w: float, d: float, z: float, mat: String, color := Color.WHITE, rise := 0.0) -> void:
	parts.append([a,t,w,d,z,mat,color,rise])

func _draw_pad(mb, part: Array) -> void:
	var r := _rect(part[0],part[1],part[2],part[3])
	var z: float = KERB_H+part[4]
	if part[7]>0:
		W._relief(mb,(r[2]+r[3])*0.5,part[1],0,part[2],z,z+part[7],part[3],part[6])
		# A facade relief normally sits against a wall. Close its back here.
		var n: Vector2 = -part[1].orthogonal()
		var top: float = z+part[7]
		mb.quad(W.band_mat,g3(r[2].x,r[2].y,z),g3(r[3].x,r[3].y,z),g3(r[3].x,r[3].y,top),g3(r[2].x,r[2].y,top),Vector3(n.x,0,-n.y),W.ZUV,Vector2.ZERO,part[6])
	else:
		var m = W.band_mat if part[5]=="" else _M[part[5]]
		mb.quad(m,g3(r[0].x,r[0].y,z),g3(r[1].x,r[1].y,z),g3(r[2].x,r[2].y,z),g3(r[3].x,r[3].y,z),Vector3.UP,Array(r),Vector2(0,-1) if part[5]=="asphalt" else Vector2.ZERO,part[6])

# (`front`: only what lies along the street, a walk to the door between two front gardens)
func _edges(bbl: String, feet: Array, front := false) -> Array:
	var lot: PackedVector2Array = W._ccw(W.lot_ring.get(bbl,PackedVector2Array()))
	var parts := []
	var cls: String = game.get(bbl,{}).get("cls",_lot_cls.get(bbl,""))
	if cls=="industrial": return parts
	var linked := false
	for i in lot.size():
		var a := lot[i]
		var b := lot[(i+1)%lot.size()]
		var length := a.distance_to(b)
		if length<6.0: continue
		var t := (b-a)/length
		var v := -t.orthogonal()
		if on_footway((a+b)*0.5-v*1.2):
			if linked or cls!="multifamily": continue
			var start := _walk_origin(bbl,[a,b,-v,24.0])
			var reach := INF
			for f in feet:
				for j in f.size():
					var hit = Geometry2D.segment_intersects_segment(start,start+v*24,f[j],f[(j+1)%f.size()])
					if hit!=null: reach=minf(reach,start.distance_to(hit))
			if reach<1.5 or reach==INF: continue
			var p := start-t*1.25+v*0.08
			if _fits(_rect(p,t,2.5,reach-0.18),lot,feet):
				_pad(parts,p,t,2.5,reach-0.18,0.024,"sidewalk")
				linked=true
				# Two front gardens with capped low walls, interrupted by the
				# actual approach. Leave the return to the building open.
				if reach>4.5:
					var depth := minf(7.0,reach-2.4)
					for side in [-1,1]:
						var span := minf(22.0,start.distance_to(a if side<0 else b)-4.6)
						if span<3: continue
						var bed := start+v*1.2+t*(-span-1.65 if side<0 else 1.65)
						if not _fits(_rect(bed,t,span,depth),lot,feet): continue
						_pad(parts,bed,t,span,depth,0.028,"grass")
						_pad(parts,bed,t,span,0.27,0.03,"",Color(0.32,0.20,0.14),0.47)
						_pad(parts,bed-v*0.025,t,span,0.32,0.50,"",Color(0.59,0.55,0.46),0.09)
						for end in [0.0,span-0.45]:
							_pad(parts,bed+t*end-v*0.09,t,0.45,0.45,0.03,"",Color(0.4,0.26,0.19),0.73)
							_pad(parts,bed+t*(end-0.025)-v*0.115,t,0.5,0.5,0.76,"",Color(0.62,0.57,0.46),0.10)
			continue
		if front: continue
		# Leave ends open at corners. A service passage needs 3 m clear.
		var p := a+t*1.65+v*0.09
		var w := length-3.3
		if not _fits(_rect(p,t,w,0.6),lot,feet): continue
		if cls!="multifamily" and _fits(_rect(p,t,w,3.1),lot,feet):
			_pad(parts,p,t,w,3.1,0.023,"alley")
		else:
			_pad(parts,p,t,w,0.6,0.022,"grass")
		_pad(parts,p,t,w,0.18,0.02,"",Color(0.31,0.29,0.25),0.28)
		if cls=="multifamily":
			_pad(parts,p-v*0.025,t,w,0.23,0.30,"",Color(0.48,0.47,0.43),0.065)
	return parts


# Remnants of the perimeter footing on a cleared pad, with missing sections.
func _footing(bbl: String) -> Array:
	var lot: PackedVector2Array = W._ccw(W.lot_ring[bbl])
	var parts := []
	var c: Vector2 = W._centroid(lot)
	var t := lot[0].direction_to(lot[1])
	var v := -t.orthogonal()
	var w := minf(18.0,_edge_dist(c,lot)*0.88)
	if w<6.0: return parts
	var ring := _rect(c-(t+v*0.65)*w,t,w*2,w*1.3)
	if not _fits(ring,lot,[]): return parts
	for i in 4:
		var a := ring[i]
		var b := ring[(i+1)%4]
		var axis := a.direction_to(b)
		var count := int(a.distance_to(b)/2.6)
		var step := a.distance_to(b)/count
		for j in count:
			var h := hsh(a.x+j,b.y,160)
			if h<0.24: continue
			_pad(parts,a+axis*(step*j+0.1),axis,step-0.14,0.46,0.012,"",Color(0.34,0.31,0.27)*(0.72+h*0.32),0.06+h*0.19)
	return parts


# One or two banks around a six metre aisle. Leave the centre open from
# the street to the storefront. Only draw whole modules on verified ground.
func _parking(bbl: String, feet: Array) -> Dictionary:
	var lot: PackedVector2Array = W._ccw(W.lot_ring[bbl])
	var site: Dictionary = game.get(bbl,_sites.get(bbl,{}))
	var limit := int(site.get("stalls",10000))
	var fronts := _tower_setback(bbl,true)
	while not fronts.is_empty():
		var fr := _plaza_front(fronts)
		fronts.erase(fr)
		var t: Vector2 = fr[0].direction_to(fr[1])
		var v := -t.orthogonal()
		var width: float = fr[0].distance_to(fr[1])
		var origin := _walk_origin(bbl,fr)+v*0.12
		for rows in [2,1]:
			var depth: float = 6.4+rows*5.4
			if fr[3]<depth+2.2: continue
			var count := mini(10,mini(floori((width-14.6)/5.4),floori(float(limit)/(2*rows))))
			while count>=2:
				var half := 5.6+count*2.7
				var a := origin-t*half
				if _fits(_rect(a,t,half*2,depth),lot,feet):
					return _paint_parking(bbl,a,t,half,rows,count)
				count-=1
	return {}

# Painted wheelchair symbol in the bay next to the striped access aisle.
func _accessible(parts: Array, p: Vector2, t: Vector2, paint: Color) -> void:
	var v := -t.orthogonal()
	var c := p+t*1.25+v*2.15
	for j in range(2,12):
		var dir := t.rotated(j*TAU/12.0)
		_pad(parts,c+dir*0.56,dir.rotated(PI*0.5+PI/12),0.31,0.115,0.052,"",paint)
	_pad(parts,c-t*0.08+v*0.12,t,0.15,0.8,0.052,"",paint)
	_pad(parts,c-t*0.13+v*0.99,t,0.26,0.26,0.052,"",paint)
	_pad(parts,c+v*0.12,t,0.65,0.15,0.052,"",paint)
	_pad(parts,c+t*0.48+v*0.2,(t*0.42-v).normalized(),0.74,0.14,0.052,"",paint)


func _paint_parking(bbl: String, a: Vector2, t: Vector2, half: float, rows: int, count: int) -> Dictionary:
	var parts := []
	var items := []
	var v := -t.orthogonal()
	var depth := 6.4+rows*5.4
	var paint := Color(0.34,0.32,0.26).lerp(Color(0.92,0.91,0.82),_condition(bbl))
	_pad(parts,a,t,half*2,depth,0.028,"asphalt")
	var lane := 5.4 if rows==2 else 0.0
	for side in [-1,1]:
		var x: float = 0.0 if side<0 else half*2-1.8
		var grate := a+t*(x+0.45)+v*(lane+2.6)
		_pad(parts,grate,t,0.9,1.2,0.038,"",Color(0.055,0.05,0.05))
		for j in 6:
			_pad(parts,grate+t*(0.1+j*0.14),t,0.05,1.2,0.044,"",Color(0.22,0.21,0.2))
	for row in rows:
		var rear := row==rows-1
		var start := a+v*(depth-5.4 if rear else 0.0)
		for side in [-1,1]:
			var island := start+t*(0.07 if side<0 else half*2-1.73)
			_pad(parts,island,t,1.66,5.35,0.03,"",Color(0.52,0.51,0.45),0.14)
			_pad(parts,island+t*0.16+v*0.16,t,1.34,5.03,0.18,"grass")
			var tree := island+t*0.83+v*2.65
			items.append(["tree_pear_y",Transform3D(Basis(Vector3.UP,half+row),g3(tree.x,tree.y,KERB_H+0.18)),Color.WHITE])
			var base := start+t*(1.8 if side<0 else half+3.8)
			for j in count+1:
				var p := base+t*(2.7*j)
				_pad(parts,p,t,0.105,5.32,0.042,"",paint)
				if j==count: continue
				var access: bool = rear and side>0 and j==0
				if access:
					for k in 8:
						var stripe := p+t*0.2+v*(0.12+k*0.6)
						_pad(parts,stripe,(t+v*0.36).normalized(),2.35,0.12,0.042,"",paint)
					continue
				if rear and side>0 and j==1:
					_accessible(parts,p,t,paint)
					_pad(parts,p+t*0.12,t,2.55,5.28,0.037,"",Color(0.035,0.17,0.37))
				_pad(parts,p+t*0.49+v*(4.55 if rear else 0.65),t,1.76,0.18,0.04,"",Color(0.64,0.6,0.5),0.12)
	# Crosswalk from the access aisle to the storefront side.
	for j in 9:
		_pad(parts,a+t*(half+4.12)+v*(lane+0.18+j*0.71),t,1.95,0.34,0.044,"",paint)
	return {"sig":_sig(bbl),"items":items,"parts":parts,"lawn":[],"stalls":rows*count*2-1}


# Keep the dock face and its manoeuvring apron free. Try a perpendicular
# side yard, starting at the dock end, with access parallel to the wall.
func _industrial(bbl: String, feet: Array) -> Dictionary:
	if feet.size()!=1: return {}
	var lot: PackedVector2Array = W._ccw(W.lot_ring[bbl])
	var ring: PackedVector2Array = W._ccw(feet[0])
	var exposed := []
	for i in ring.size(): exposed.append(true)
	var docks: Dictionary = W._loading_faces(ring,lot,exposed,true)
	if docks.is_empty(): return {}
	var face: int = docks.keys()[0]
	if docks[face]<6: return {}
	var front := ring[face].direction_to(ring[(face+1)%ring.size()])
	var site: Dictionary = game.get(bbl,_sites.get(bbl,{}))
	var product: String = site.get("product","")
	for i in ring.size():
		var a := ring[i]
		var b := ring[(i+1)%ring.size()]
		var axis := a.direction_to(b)
		if absf(front.dot(axis))>0.08: continue
		var length := minf(35,a.distance_to(b)-2.0)
		if length<14: continue
		var right := front.dot(axis.orthogonal())>0
		for width in [15.0,11.0,8.5]:
			var t := front
			var v := -t.orthogonal()
			var p: Vector2 = (a+t*1.0 if right else b-t*(width+1.0))+v
			if not _fits(_rect(p,t,width,length),lot,feet): continue
			if not _fits(_rect(p-v*6,t,width,6),lot,feet): continue
			return _storage(bbl,p,t,width,length,product,right)
	return {}

func _fence(items: Array, p: Vector2, t: Vector2, length: float) -> void:
	var n := maxi(1,roundi(length/2.5))
	var step := length/n
	for j in n:
		var q := p+t*(j+0.5)*step
		var bs := Basis(Vector3.UP,_yaw_of(t))*Basis.from_scale(Vector3(step/2.5,1,1))
		items.append(["chainlink",Transform3D(bs,g3(q.x,q.y,KERB_H+0.03)),Color.WHITE])

# Storage modules occupy only the outside strip. Keep a clear aisle from
# the gate and leave the truck apron on the adjacent face untouched.
func _freight(parts: Array, a: Vector2, t: Vector2, col: Color, z: float, length: float) -> void:
	var v := -t.orthogonal()
	_pad(parts,a,t,2.42,length,z,"",col,2.54)
	var ribs := roundi(length/0.43)
	for k in ribs:
		var rib := a+v*((k+0.5)*length/ribs)
		_pad(parts,rib-t*0.035,t,2.49,0.085,z+0.11,"",col*1.14,2.46)
	for k in [0.19,1.13,1.29,2.2]:
		_pad(parts,a+t*k-v*0.045,t,0.045,0.065,z+0.09,"",Color(0.42,0.43,0.41),2.35)

# Skids with banded, wrapped goods. Vary the loads, leave some skids empty.
func _skids(parts: Array, items: Array, a: Vector2, t: Vector2, seed_: int, rows: int) -> void:
	var v := -t.orthogonal()
	for j in rows:
		for k in 2:
			var p := a+t*(k*1.28)+v*(j*1.47)
			var h := hsh(p.x,p.y,seed_+j)
			if h<0.19:
				var q := p+t*0.54+v*0.57
				items.append(["pallet",Transform3D(Basis(Vector3.UP,_yaw_of(t)),g3(q.x,q.y,KERB_H+0.03)),Color.WHITE])
				continue
			if h>0.89: continue
			var height := 0.62+floorf(h*4)*0.35
			var film := Color(0.66,0.67,0.61) if h>0.4 else Color(0.47,0.32,0.17)
			_pad(parts,p,t,1.10,1.18,0.03,"",Color(0.36,0.23,0.11),0.15)
			_pad(parts,p+t*0.04+v*0.04,t,1.02,1.10,0.18,"",film,height)
			for band in [0.24,0.83]:
				_pad(parts,p+t*band+v*0.025,t,0.045,1.13,0.18,"",Color(0.10,0.14,0.13),height+0.013)

# Long stock supported by sleepers, restrained between uprights.
func _rack(parts: Array, a: Vector2, t: Vector2, height: float, col: Color) -> void:
	var v := -t.orthogonal()
	var steel := Color(0.17,0.19,0.20)
	for offset in [0.65,2.84,5.2]:
		var p: Vector2 = a+v*offset
		_pad(parts,p,t,2.39,0.19,0.03,"",steel,0.21)
		for side in [0,2.26]:
			_pad(parts,p+t*side,t,0.13,0.19,0.24,"",Color(0.76,0.36,0.045),1.65)
	for j in 4:
		var x := a+t*(0.17+j*0.52)
		var h := height*(0.67+0.33*hsh(x.x,x.y,73))
		_pad(parts,x,t,0.49,5.98,0.24,"",col,h)
		for offset in [1.0,4.8]:
			_pad(parts,x-t*0.01+v*offset,t,0.51,0.07,0.24,"",steel,h+0.02)

func _stock(parts: Array, items: Array, p: Vector2, t: Vector2, w: float, d: float, product: String, right: bool, seed_: int) -> void:
	var v := -t.orthogonal()
	var n := mini(4,int((d-4.4)/6.6))
	var colors := [Color(0.34,0.105,0.045),Color(0.06,0.16,0.23),Color(0.48,0.45,0.35),Color(0.08,0.23,0.17)]
	var strip := p+t*(w-2.82 if right else 0.40)
	var j := 0
	while j<n:
		var a := strip+v*(d-6.6*(j+1))
		var col: Color = colors[(j+seed_)%colors.size()]
		if product=="manufacturing" or (product=="" and j%2==1):
			_rack(parts,a,t,1.65 if j%2==0 else 1.1,Color(0.29,0.33,0.35) if j%2==0 else Color(0.36,0.17,0.08))
		elif product=="flex" or (product=="shallowbay" and j>0):
			_skids(parts,items,a,t,seed_%127,2+(seed_+j)%3)
		elif product=="bulk" and j+1<n:
			_freight(parts,a-v*6.6,t,col,0.03,12.19)
			if w>=11 and seed_%3!=1:
				_freight(parts,a-v*6.6,t,colors[(seed_+j+1)%4],2.60,12.19)
			j+=1
		else:
			_freight(parts,a,t,col,0.03,6.05)
		j+=1
	if w>=15 and product!="flex":
		var inner := p+t*(w-5.75 if right else 3.3)+v*(d-6.6)
		_skids(parts,items,inner,t,57,3)
	# Mark the edge of the loading aisle, leaving a gate-width opening.
	var line := p+t*(w-5.95 if right else 5.95)
	if w>=15:
		for k in int((d-5)/2.5):
			_pad(parts,line+v*(4.5+k*2.5),t,0.13,1.6,0.042,"",Color(0.70,0.51,0.15))


func _storage(bbl: String, p: Vector2, t: Vector2, w: float, d: float, product: String, right: bool) -> Dictionary:
	var parts := []
	var items := []
	var v := -t.orthogonal()
	var edge := w-0.17 if right else 0.17
	_pad(parts,p,t,w,d,0.028,"alley" if product!="manufacturing" else "forecourt")
	_fence(items,p+t*edge+v*0.16,v,d-0.32)
	_fence(items,p+t*0.16+v*(d-0.16),t,w-0.32)
	_fence(items,p+t*(5.8 if right else 0.16)+v*0.16,t,w-5.96)
	# Leave a 5.6 m opening between gateposts.
	var stop := p+t*(0.35 if right else w-5.55)
	_pad(parts,stop+v*0.42,t,5.2,0.22,0.04,"",Color(0.79,0.69,0.39))
	for x in [0.13,5.55]:
		_pad(parts,stop+t*(x-0.12)+v*0.2,t,0.18,0.18,0.03,"",Color(0.78,0.48,0.06),1.2)
	if w>=11 and product!="flex":
		var box := p+t*(6.15 if right else w-8.35)+v*0.65
		_pad(parts,box,t,2.2,2.6,0.03,"",Color(0.55,0.51,0.42),1.22)
		_pad(parts,box,t,2.2,2.6,1.25,"",Color(0.085,0.16,0.19),1.03)
		for x in [0.0,1.06,2.12]:
			_pad(parts,box+t*x-v*0.025,t,0.08,2.65,1.25,"",Color(0.55,0.51,0.42),1.03)
		_pad(parts,box-t*0.18-v*0.18,t,2.56,2.96,2.28,"",Color(0.22,0.23,0.22),0.23)
	# Reserve the outside corner before the first storage module (4.4 m).
	# The skid sits across the yard with the controls facing the gate.
	if w>=15 and product!="flex":
		var kind := "receiver" if product=="manufacturing" else "genset"
		var pad := p+t*(w-4.1 if right else 0.6)+v*0.8
		_pad(parts,pad,t,3.5,2.15,0.03,"",Color(0.4,0.39,0.35),0.14)
		var q := pad+t*1.75+v*1.075
		items.append([kind,Transform3D(Basis(Vector3.UP,_yaw_of(t)),g3(q.x,q.y,KERB_H+0.17)),Color.WHITE])
		for offset in [0.09,3.25]:
			var guard: Vector2 = pad+t*offset-v*0.27
			_pad(parts,guard,t,0.16,0.16,0.03,"",Color(0.93,0.58,0.03),0.92)
			_pad(parts,guard,t,0.16,0.16,0.95,"",Color(0.07,0.065,0.04),0.15)
	_stock(parts,items,p,t,w,d,product,right,absi(bbl.hash()))
	return {"sig":_sig(bbl),"items":items,"parts":parts,"lawn":[]}


func _yard(bbl: String) -> Dictionary:
	var feet := _lot_footprints(bbl)
	if not feet.is_empty():
		var cls: String = game.get(bbl,{}).get("cls",_lot_cls.get(bbl,""))
		var open := _opens()
		if cls=="industrial": return _yard_round(bbl,feet,cls,_industrial(bbl,feet)) if open else _industrial(bbl,feet)
		if cls=="retail":
			var parking := _parking(bbl,feet)
			if not parking.is_empty(): return _yard_round(bbl,feet,cls,parking) if open else parking
		var fronts := _tower_setback(bbl)
		if open and (fronts.is_empty() or _open_ground(bbl).is_empty()):
			return _yard_round(bbl,feet,cls,{"parts":_edges(bbl,feet,true) if cls=="multifamily" and fronts.is_empty() else []})
		var parts := [] if cls=="multifamily" and not fronts.is_empty() or open else _edges(bbl,feet)
		if not fronts.is_empty():
			var g := _open_ground(bbl)
			if not g.is_empty():
				var main := _plaza_front(fronts)
				var t: Vector2 = (main[1]-main[0]).normalized()
				var origin := _walk_origin(bbl,main)
				var frame := Transform2D(t,-t.orthogonal(),origin).affine_inverse()
				var items := _plaza_items(bbl,fronts)
				_beds(bbl,parts,main,feet,items)
				var y := {"sig": _sig(bbl), "condition":_condition(bbl), "parts":parts, "items": items, "lawn": [], "plaza": g, "frame":frame, "reach":main[3]+1.0}
				if open: _plaza_sides(y,bbl,feet,cls,fronts)
				return y
		var garden := _yard_items(bbl)
		if cls=="multifamily":
			for part in parts:
				if part[5]!="sidewalk": continue
				var walk := _rect(part[0],part[1],part[2],part[3])
				for j in range(garden.size()-1,-1,-1):
					var pos: Vector3 = garden[j][1].origin
					if not _clear_of(Vector2(pos.x,-pos.z),[walk],0.85): garden.remove_at(j)
		return {"sig": _sig(bbl), "parts":parts, "items": garden, "lawn": _yard_lawn(bbl)}
	var d: Dictionary = game.get(bbl,{})
	var cleared: bool = not d.is_empty() and not d.get("cons",false) and float(d.get("h",1))<=0.0
	if cleared or (_lot_cls.get(bbl, "") == "land" and d.is_empty()):
		var g := _vacant_ground(bbl)
		if not g.is_empty() and not cleared and plan.thin.has(bbl.left(6)):
			return {"sig": _sig(bbl), "items": _meadow_items(bbl, g), "lawn": [], "parts": [], "paths": _vacant_paths(bbl) if hsh(g[0][0].x, g[0][0].y, 371) < 0.3 else []}
		if not g.is_empty() and _opens():
			var open := _open.lay(g, cleared)
			open.sig = _sig(bbl)
			return open
		if not g.is_empty():
			# Regrowth, worn gravel, a hardstand or a cleared foundation.
			var area: float = W._area(W.lot_ring[bbl])
			var mode := 3 if cleared else absi(bbl.hash())%4
			if area>1500 and mode==1: mode=3
			if area<200 and mode>=2: mode=0
			var paths := _vacant_paths(bbl) if mode<2 else []
			return {"sig": _sig(bbl), "items": _vacant_items(bbl, paths, g, mode), "lawn": [], "parts":_footing(bbl) if mode==3 else [], "mode":mode, "vacant": g, "paths": paths}
	return {}


# (the photographic look from High up: round what the house's use calls for, its yard as New York has it, open_lots.gd)
func _yard_round(bbl: String, feet: Array, cls: String, y: Dictionary) -> Dictionary:
	y.merge({"sig":_sig(bbl),"items":[],"parts":[],"lawn":[]})
	_open.yard(y,_vacant_ground(bbl),feet,cls)
	return y


# (and round a tower: granite along its streets, as deep as it stands back from them; what lies beside and behind it is its yard too)
func _plaza_sides(y: Dictionary, bbl: String, feet: Array, cls: String, fronts: Array) -> void:
	var lot: PackedVector2Array = W._ccw(W.lot_ring[bbl])
	var front := []
	var rest: Array = y.plaza
	for i in lot.size():
		var a := lot[i]; var b := lot[(i + 1) % lot.size()]
		var long := a.distance_to(b)
		if long < 2.0: continue
		var t := (b - a) / long
		if not on_footway((a + b) * 0.5 + Vector2(t.y, -t.x) * 1.2): continue
		var deep := 5.0
		for fr in fronts: if fr[0] == a: deep = fr[3] + 1.0
		var strip := _rect(a - t * 9.0 - Vector2(-t.y, t.x) * 9.0, t, long + 18.0, deep + 9.0)
		var left := []
		for p in rest:
			front.append_array(Geometry2D.intersect_polygons(p, strip))
			left.append_array(Geometry2D.clip_polygons(p, strip).filter(func(q): return not Geometry2D.is_polygon_clockwise(q)))
		rest = left
	y.plaza = front
	_open.yard(y, rest.filter(func(q): return absf(W._area(q)) > 3.0), feet, cls)


# An office tower (or any of eight floors and up) standing more than 4 m back from a street
# line has a plaza in front: its street edges [a, b, out] if so, else [].
func _tower_setback(bbl: String, any_use := false) -> Array:
	var cls: String = _lot_cls.get(bbl, "")
	var floors := int(_lot_floors.get(bbl, 0))
	var d: Dictionary = game.get(bbl, {})
	cls=str(d.get("cls",cls))
	if cls=="industrial": return []
	if d.has("floors"):
		floors = int(d["floors"])
	if not any_use and cls != "office" and floors < 8:
		return []
	var lot: PackedVector2Array = W._ccw(W.lot_ring.get(bbl, PackedVector2Array()))
	var feet := _lot_footprints(bbl)
	var n := lot.size()
	var fronts := []
	var deep := 0.0
	for i in n:
		var a: Vector2 = lot[i]; var b: Vector2 = lot[(i + 1) % n]
		var L := a.distance_to(b)
		if L < 8.0:
			continue
		var t := (b - a) / L
		var out := Vector2(t.y, -t.x)
		if not on_footway((a + b) * 0.5 + out * 1.2):
			continue
		var back := 99.0
		for fr in [0.3, 0.5, 0.7]:
			var p: Vector2 = a + t * L * fr
			for dd in range(1, 33):
				var q: Vector2 = p - out * float(dd)
				var inside := false
				for f in feet:
					if Geometry2D.is_point_in_polygon(q, f):
						inside = true
				if inside:
					back = minf(back, float(dd))
					break
		if back > 4.0 and back < 99.0:
			fronts.append([a, b, out, back])
			deep = maxf(deep, back)
	return fronts if deep > 4.0 else []


# The lot's open ground (the lot less its buildings, kept inside the block): a plaza's paving.
func _open_ground(bbl: String) -> Array:
	var lot: PackedVector2Array = W.lot_ring.get(bbl, PackedVector2Array())
	var feet := _lot_footprints(bbl)
	var polys: Array = [W._ccw(lot)] if lot.size()>=3 else []
	for f in feet:
		var grown: Array = Geometry2D.offset_polygon(W._ccw(f), 0.15)
		if grown.is_empty():
			continue
		var next := []
		for p in polys:
			for q in Geometry2D.clip_polygons(p, grown[0]):
				if not Geometry2D.is_polygon_clockwise(q):
					next.append(q)
		polys = next
	var c: Vector2 = W._centroid(lot)
	for rings in sw_cells.get(Vector2i(floori(c.x / 40.0), floori(c.y / 40.0)), []):
		for hi in range(1, rings.size()):
			if Geometry2D.is_point_in_polygon(c, rings[hi]):
				var inner := []
				for p in polys:
					for q in Geometry2D.intersect_polygons(p, rings[hi]):
						inner.append(q)
				polys = inner
	var out := []
	for p in polys:
		if absf(W._area(p)) > 12.0 and not Geometry2D.is_polygon_clockwise(p):
			out.append(p)
	return out


static func _plaza_front(fronts: Array) -> Array:
	var main: Array = fronts[0]
	# Work from the broadest frontage rather than filling the first corner
	# of the world-aligned bounding box. Try both sides of the lobby first.
	for fr in fronts:
		if fr[0].distance_to(fr[1])>main[0].distance_to(main[1]): main=fr
	return main


# Use the nearest known entry on this frontage. Dynamic projects have
# their own footprint, so do not reuse a demolished building's entrance.
func _walk_origin(bbl: String, front: Array) -> Vector2:
	var mid: Vector2 = (front[0]+front[1])*0.5
	var origin := mid
	var best := INF
	var axis: Vector2 = (front[1]-front[0]).normalized()
	var margin: float = front[0].distance_to(front[1])*0.5-3.0
	if not game.has(bbl):
		for entry in W.lobby_points.get(bbl,[]):
			var delta: Vector2 = entry-mid
			var depth: float = -delta.dot(front[2])
			var shift := delta.dot(axis)
			if depth<0 or depth>front[3]+2.0 or absf(shift)>margin: continue
			if delta.length_squared()<best:
				best=delta.length_squared()
				origin=mid+axis*shift
	return origin


func _plaza_items(bbl: String, fronts: Array) -> Array:
	var lot: PackedVector2Array = W._ccw(W.lot_ring.get(bbl, PackedVector2Array()))
	var feet := _lot_footprints(bbl)
	var z := KERB_H - 0.01
	var items := []
	# steel posts along each street edge, a walk left open in the middle to the doors
	for fr in fronts:
		var a: Vector2 = fr[0]; var b: Vector2 = fr[1]; var out: Vector2 = fr[2]
		var L := a.distance_to(b)
		var t := (b - a) / L
		var entrance := a.distance_to(_walk_origin(bbl,fr))
		var s := 0.9
		while s < L - 0.9:
			if absf(s-entrance)>2.9 and not near_door(a+t*s-out*0.4):
				var q := a + t * s - out * 0.4
				items.append(["post", Transform3D(Basis(Vector3.UP, 0.0), g3(q.x, q.y, z)), Color.WHITE])
			s += 2.2
	# raised planters in the open, each with a young tree and a granite bench before it
	var placed := []
	var lo := Vector2(INF, INF); var hi := -lo
	for v in lot:
		lo = lo.min(v); hi = hi.max(v)
	var main := _plaza_front(fronts)
	var along: Vector2 = (main[1]-main[0]).normalized()
	var mid := _walk_origin(bbl,main)
	var width: float = main[0].distance_to(main[1])
	for portion in [-0.20,0.20,-0.39,0.39,-0.30,0.30]:
		if placed.size()>=(2 if _finish(bbl).get("grade")=="C" else 4): break
		var offset: float = width*portion
		if absf(offset)<4.0: continue
		for inset in [clampf(main[3]*0.47,2.2,9.0),2.4,4.8]:
			var p: Vector2 = mid+along*offset-main[2]*inset
			if near_door(p,3.6) or not Geometry2D.is_point_in_polygon(p,lot) or not _clear_of(p,feet,2.0) or _edge_dist(p,lot)<=1.6 or on_footway(p): continue
			var ok := true
			for q in placed:
				if p.distance_to(q)<7.5: ok=false
			if not ok: continue
			placed.append(p)
			var yaw := _yaw_of(along)
			# Frame the walk with shade trees and keep the outer seating low.
			var h := hsh(p.x, p.y, 122)
			if placed.size()>2:
				items.append(["entry_garden", Transform3D(Basis(Vector3.UP, yaw), g3(p.x, p.y, z)), Color.WHITE])
			else:
				items.append(["plazaplanter", Transform3D(Basis(Vector3.UP, yaw), g3(p.x, p.y, z)), Color.WHITE])
				var species := "tree_plane_y" if width>=30 and h<0.4 else ("tree_locust_y" if h<0.73 else "tree_pear_y")
				var spread := lerpf(0.85,1.13,hsh(p.x,p.y,123))
				var height := lerpf(0.86,1.12,hsh(p.y,p.x,124))
				var canopy := Basis(Vector3.UP,h*TAU).scaled(Vector3(spread,height,spread))
				items.append([species,Transform3D(canopy,g3(p.x,p.y,z+0.45)),Color(0.88+0.18*h,1.0,0.83+0.16*h)])
			var bq: Vector2 = p + along * (2.8 if hsh(p.y, p.x, 126) < 0.5 else -2.8)
			if absf((bq-mid).dot(along))>4.0 and not on_footway(bq) and not near_door(bq,3.0) and Geometry2D.is_point_in_polygon(bq, lot) and _clear_of(bq, feet, 1.0) and _edge_dist(bq, lot) > 0.8:
				items.append(["granitebench", Transform3D(Basis(Vector3.UP, yaw), g3(bq.x, bq.y, z)), Color.WHITE])
			break
	# now and then a sculpture, in the most open spot
	if hsh(lo.x, lo.y, 123) < 0.45:
		var best := Vector2.INF; var bd := 0.0
		var yy := lo.y + 2.0
		while yy < hi.y:
			var xx := lo.x + 2.0
			while xx < hi.x:
				var p := Vector2(xx, yy)
				if absf((p-mid).dot(along))>4.0 and Geometry2D.is_point_in_polygon(p, lot) and _clear_of(p, feet, 2.2) and not near_door(p,3.2) and not on_footway(p):
					var d := _edge_dist(p, lot)
					for q in placed:
						d = minf(d, p.distance_to(q) - 2.0)
					if d > bd:
						bd = d; best = p
				xx += 1.5
			yy += 1.5
		if bd > 2.2:
			var kind := "sculpt_cube" if hsh(best.x, best.y, 124) < 0.55 else "sculpt_arc"
			items.append([kind, Transform3D(Basis(Vector3.UP, hsh(best.y, best.x, 125) * TAU), g3(best.x, best.y, z)), Color.WHITE])
	return items


var _vac_queue: Array = []
var _vac_sorted := false

func _dress_vacant_some() -> void:
	if not _vac_sorted:
		_vac_sorted = true
		var cam := get_viewport().get_camera_3d()
		if cam != null:
			var cp := Vector2(cam.global_position.x, -cam.global_position.z)
			_vac_queue.sort_custom(func(a, b): return _lot_dist(a, cp) > _lot_dist(b, cp))
	var t0 := Time.get_ticks_usec()
	while not _vac_queue.is_empty() and Time.get_ticks_usec() - t0 < 2000:
		var bbl: String = _vac_queue.pop_back()
		if yards.has(bbl):
			continue
		var y := _yard(bbl)
		if not y.is_empty():
			yards[bbl] = y
			_mark(bbl)


func _lot_dist(bbl: String, p: Vector2) -> float:
	var r: PackedVector2Array = W.lot_ring.get(bbl, PackedVector2Array())
	return 1e9 if r.is_empty() else (r[0] as Vector2).distance_to(p)


func _vacant_ground(bbl: String) -> Array:
	var lot: PackedVector2Array = W.lot_ring.get(bbl, PackedVector2Array())
	if lot.size() < 3:
		return []
	# Intersect the actual parcel with the block interior.
	var polys: Array = [W._ccw(lot)]
	var c: Vector2 = W._centroid(lot)
	for rings in sw_cells.get(Vector2i(floori(c.x / 40.0), floori(c.y / 40.0)), []):
		for hi in range(1, rings.size()):
			if Geometry2D.is_point_in_polygon(c, rings[hi]):
				var inner := []
				for p in polys:
					for q in Geometry2D.intersect_polygons(p, rings[hi]):
						inner.append(q)
				polys = inner
	var out := []
	for p in polys:
		if absf(W._area(p)) > 12.0 and not Geometry2D.is_polygon_clockwise(p):
			out.append(p)
	return out


# Open land at the edge of town: copses that run on over the lot lines, brush at their feet, tall grass between, and along
# some of the streets a split-rail fence. The grass itself is the block's (lay_ground, "meadow").
func _meadow_items(bbl: String, ground: Array) -> Array:
	var items := []
	var z := KERB_H - 0.01
	var fenced: bool = hsh(float(int(bbl.left(6)) % 9973), 3.0, 372) < 0.45
	for gp: PackedVector2Array in ground:
		var lo := gp[0]; var hi := gp[0]
		for v in gp:
			lo = lo.min(v); hi = hi.max(v)
		var x := floorf(lo.x / 7.0) * 7.0
		while x < hi.x:
			var y := floorf(lo.y / 7.0) * 7.0
			while y < hi.y:
				var a := hsh(x, y, 373); var b := hsh(y, x, 374)
				var p := Vector2(x + a * 6.0, y + b * 6.0)
				y += 7.0
				if not Geometry2D.is_point_in_polygon(p, gp) or _edge_dist(p, gp) < 0.8: continue
				var copse := _drift(p, 46.0) + (a - 0.5) * 0.16
				var at := g3(p.x, p.y, z)
				if copse > 0.57 and _edge_dist(p, gp) > 1.8:
					var kind: String = ["tree_locust_y", "tree_plane_y", "tree_locust", "tree_pear_y", "tree_plane"][int(b * 4.99)]
					items.append([kind, Transform3D(Basis(Vector3.UP, a * TAU).scaled(Vector3.ONE * (0.75 + 0.45 * a)), at), Color(0.9 + 0.15 * b, 0.95 + 0.1 * a, 0.78)])
				elif copse > 0.5 or a < 0.07:
					for j in 2:
						var o := Vector2(hsh(p.x, j, 375) - 0.5, hsh(p.y, j, 376) - 0.5) * 3.0
						if Geometry2D.is_point_in_polygon(p + o, gp):
							items.append(["weedbrush", Transform3D(Basis(Vector3.UP, b * 9.0 + j).scaled(Vector3.ONE * (0.8 + 0.8 * a)), g3(p.x + o.x, p.y + o.y, z)), Color(0.15 + 0.1 * b, 0.24 + 0.1 * a, 0.06)])
				elif b < 0.4:
					items.append(["weeds_tall", Transform3D(Basis(Vector3.UP, a * 9.0).scaled(Vector3.ONE * (0.9 + 0.6 * b)), at), Color(0.3 + 0.1 * a, 0.33, 0.13)])
			x += 7.0
		if not fenced: continue
		for i in gp.size():
			var a := gp[i]; var b := gp[(i + 1) % gp.size()]
			var L := a.distance_to(b)
			if L < 6.0: continue
			var t := (b - a) / L
			if not on_footway((a + b) * 0.5 + Vector2(t.y, -t.x) * 0.8): continue
			var n := int((L - 1.0) / 3.0)
			for k in n:
				if hsh(a.x + k, a.y, 377) < 0.1: continue      # (a panel down here and there)
				var q := a + t * (2.0 + k * 3.0) - Vector2(t.y, -t.x) * 0.45
				items.append(["splitrail", Transform3D(Basis(Vector3.UP, _yaw_of(t)), g3(q.x, q.y, z)), Color.WHITE])
	return items


func _vacant_items(bbl: String, paths: Array, ground: Array, mode := 1) -> Array:
	var lot: PackedVector2Array = W._ccw(W.lot_ring.get(bbl, PackedVector2Array()))
	var items := []
	var z := KERB_H - 0.01
	var n := lot.size()
	# the fence stands on the lot's open ground's street edges: the ground is clipped to the
	# block edge (a lot ring can reach across the footway to the kerb, and its fence then ran
	# outside the street trees)
	var fence_edges := []
	for gp in ground:
		var gn: int = gp.size()
		for i in gn:
			var a: Vector2 = gp[i]; var b: Vector2 = gp[(i + 1) % gn]
			if a.distance_to(b) < 2.0:
				continue
			var t := (b - a).normalized()
			if on_footway((a + b) * 0.5 + Vector2(t.y, -t.x) * 0.8):
				fence_edges.append([a, b])
	for fe in fence_edges:
		var a: Vector2 = fe[0]; var b: Vector2 = fe[1]
		var L := a.distance_to(b)
		var t := (b - a) / L
		var out := Vector2(t.y, -t.x)                  # outward of a counter-clockwise ring
		# the fence along the street side, 0.3 m in, in 2.5 m panels; a gap for a gate now and then
		var k := maxi(1, roundi((L - 0.6) / 2.5))
		var step := (L - 0.6) / k
		var gate := int(k*0.5) if mode>=2 and k>=5 else -1
		for j in k:
			if gate>=0 and j in [gate-1,gate]:
				continue
			var q := a + t * (0.3 + step * (j + 0.5)) - out * 0.3
			var gap := false
			for pl in paths:
				for end in [pl[0],pl[-1]]:
					if q.distance_to(end)<step*0.5+0.85: gap=true
			if gap or not Geometry2D.is_point_in_polygon(q,lot): continue
			var bs := Basis(Vector3.UP, _yaw_of(t)) * Basis.from_scale(Vector3(step / 2.5, 1.0, 1.0))
			items.append(["chainlink", Transform3D(bs, g3(q.x, q.y, z)), Color.WHITE])
	var lo := Vector2(INF, INF); var hi := -lo
	for v in lot:
		lo = lo.min(v); hi = hi.max(v)
	var on_path := func(p: Vector2) -> bool:
		for pl in paths:
			for j in pl.size() - 1:
				if p.distance_to(Geometry2D.get_closest_point_to_segment(p, pl[j], pl[j + 1])) < 0.8:
					return true
		return false
	var tuft := func(p: Vector2, s: float) -> void:
		var h := hsh(p.x, p.y, 127)
		var kind := "weeds_tall" if h < 0.55 else "weeds_low"
		var col := Color(0.15 + 0.14 * h, 0.27 + 0.1 * hsh(p.y, p.x, 128), 0.06 + 0.05 * h)
		items.append([kind, Transform3D(Basis(Vector3.UP, h * TAU).scaled(Vector3.ONE * s), g3(p.x, p.y, z)), col])
	# weeds in patches: along the fence and the back lines in runs with gaps, and across the
	# lot in irregular clumps of overlapping tufts on a mat of short grass, bare dirt between
	# (each patch a blob whose radius wanders with the angle; tufts jittered inside it)
	var patch := func(c: Vector2, rad: float, seed_: float) -> void:
		var mats := int(clampf(rad * rad / 1.6, 1.0, 6.0))
		for m in mats:
			var an := hsh(c.x + m, seed_, 144) * TAU
			var q := c + Vector2(cos(an), sin(an)) * rad * 0.55 * sqrt(hsh(c.y, seed_ + m, 145))
			if Geometry2D.is_point_in_polygon(q, lot) and _edge_dist(q,lot)>0.6 and not on_path.call(q):
				items.append(["grassmat", Transform3D(Basis(Vector3.UP, an).scaled(Vector3(1.0 + 0.5 * hsh(q.x, q.y, 146), 1.0, 1.0 + 0.5 * hsh(q.y, q.x, 147))), g3(q.x, q.y, z)), Color(0.2 + 0.08 * hsh(q.x, q.y, 148), 0.3, 0.09)])
		var count := int(rad * rad * 1.6)
		for j in count:
			var an := hsh(c.x + j * 0.37, c.y + seed_, 149) * TAU
			# the blob's edge wanders: 0.6-1.0 of the radius by the angle
			var edge := rad * (0.6 + 0.4 * (0.5 + 0.5 * sin(an * 3.0 + seed_) * cos(an * 2.0 + seed_ * 1.7)))
			var p := c + Vector2(cos(an), sin(an)) * edge * sqrt(hsh(c.y + j * 0.53, c.x, 150))
			if Geometry2D.is_point_in_polygon(p, lot) and _edge_dist(p,lot)>0.25 and not on_path.call(p):
				tuft.call(p, 0.55 + 0.7 * hsh(p.x, p.y, 151))
	for i in n:
		var a: Vector2 = lot[i]; var b: Vector2 = lot[(i + 1) % n]
		var L := a.distance_to(b)
		if L < 3.0:
			continue
		var t := (b - a) / L
		var inn := Vector2(-t.y, t.x)
		var s := 1.0 + 3.0 * hsh(a.x, b.y, 152)
		while s < L - 1.0:
			var rad := 1.2 + 1.6 * hsh(a.x + s, a.y, 153)
			var offset := rad*0.8+0.3
			if mode>=2:
				rad *= 0.78
				offset = 0.45+rad*0.38
			patch.call(a+t*s+inn*offset,rad,s)
			s += rad * 2.0 + 1.5 + 5.0 * hsh(a.y, a.x + s, 154)
	var area := absf(W._area(lot))
	for k in (0 if mode>=2 else int(clampf(area / (80.0 if mode==0 else 160.0), 2.0, 18.0))):
		var c := Vector2(lerpf(lo.x, hi.x, hsh(lo.x + k, hi.y, 132)), lerpf(lo.y, hi.y, hsh(hi.x, lo.y + k, 133)))
		if Geometry2D.is_point_in_polygon(c, lot) and not on_footway(c):
			patch.call(c, 1.5 + 2.5 * hsh(c.x, c.y, 155), float(k) * 7.1)
	# Scrub colonizes the sheltered strip inside the fence. Use the clipped
	# ground for placement and reserve the whole crown around each stem.
	for gp in ground:
		for i in gp.size():
			var a: Vector2 = gp[i]
			var b: Vector2 = gp[(i+1)%gp.size()]
			var t := a.direction_to(b)
			var inn := -t.orthogonal()
			var s := 2.0+hsh(a.x,a.y,273)*2.0
			while s<a.distance_to(b)-1.8:
				var spread := hsh(a.y+s,b.x,274)
				var count := 2+int(4*spread)
				for j in count:
					var h := hsh(a.x+s,j+b.y,275)
					var pos := a+t*(s+j*0.75)+inn*(1.2+h*1.8)
					var scale := (0.62+0.78*h)*(0.84 if mode>=2 else 1.0)
					if not Geometry2D.is_point_in_polygon(pos,gp) or _edge_dist(pos,gp)<0.75*scale+0.35: continue
					if on_footway(pos) or on_path.call(pos): continue
					var bs := Basis(Vector3.UP,TAU*spread+j*2.4).scaled(Vector3.ONE*scale)
					var col := Color(0.13+0.14*spread,0.21+h*0.16,0.045+0.06*h)
					items.append(["weedbrush",Transform3D(bs,g3(pos.x,pos.y,z+0.014)),col])
				s+=count*0.75+2.2+hsh(s,b.y,276)*(8.0 if mode>=2 else 4.0)
	# saplings (ailanthus seeds itself in any lot) by the back fence
	for i in n:
		var a: Vector2 = lot[i]; var b: Vector2 = lot[(i + 1) % n]
		var L := a.distance_to(b)
		if L < 6.0:
			continue
		var t := (b - a) / L
		var inn := Vector2(-t.y, t.x)
		if on_footway((a + b) * 0.5 - inn * 1.2) or hsh(a.x, b.y, 138) > 0.55:
			continue
		var p: Vector2 = a + t * L * (0.2 + 0.6 * hsh(b.x, a.y, 139)) + inn * 1.0
		if Geometry2D.is_point_in_polygon(p, lot):
			var h := hsh(p.x, p.y, 140)
			items.append(["tree_locust_y" if h < 0.6 else "tree_pear_y", Transform3D(Basis(Vector3.UP, h * TAU).scaled(Vector3.ONE * (0.5 + 0.25 * h)), g3(p.x, p.y, z)), Color(1.0 + 0.1 * h, 1.0, 0.85)])
	# what got dumped, big enough to see from the pavement, near the street fence
	var fence_sides := []
	for i in n:
		var a: Vector2 = lot[i]; var b: Vector2 = lot[(i + 1) % n]
		if a.distance_to(b) < 6.0:
			continue
		var t := (b - a).normalized()
		if on_footway((a + b) * 0.5 + Vector2(t.y, -t.x) * 1.2):
			fence_sides.append([a, b])
	var junk := ["mattress", "tyrepile", "shopcart", "pallet"]
	fence_sides.sort_custom(func(x, y): return (x[0] as Vector2).distance_to(x[1]) > (y[0] as Vector2).distance_to(y[1]))
	for k in (mini(fence_sides.size(), 2) if mode==1 else 0):
		var fs: Array = fence_sides[k]
		var t: Vector2 = ((fs[1] as Vector2) - (fs[0] as Vector2)).normalized()
		var p: Vector2 = (fs[0] as Vector2).lerp(fs[1], 0.2 + 0.6 * hsh(lo.x + k, hi.y, 109)) + Vector2(-t.y, t.x) * (1.6 + 2.0 * hsh(hi.x, lo.y + k, 110))
		if Geometry2D.is_point_in_polygon(p, lot) and not on_footway(p):
			var kind: String = junk[int(hsh(p.x, p.y, 111) * junk.size()) % junk.size()]
			items.append([kind, Transform3D(Basis(Vector3.UP, _yaw_of(t) + (hsh(p.y, p.x, 112) - 0.5) * 0.8), g3(p.x, p.y, z)), Color.WHITE])
	# the old building's slab, broken up, in the larger lots
	if area > 400.0 and mode==3:
		var c: Vector2 = W._centroid(lot)
		var e0: Vector2 = lot[0]; var e1: Vector2 = lot[1]
		if Geometry2D.is_point_in_polygon(c, lot) and _edge_dist(c, lot) > 3.5 and not on_path.call(c):
			items.append(["slab", Transform3D(Basis(Vector3.UP, _yaw_of(e1 - e0)), g3(c.x, c.y, z)), Color.WHITE])
	# rubble heaped against the back and side lines, where nobody walks
	for i in n:
		var a: Vector2 = lot[i]; var b: Vector2 = lot[(i + 1) % n]
		var L := a.distance_to(b)
		var t := (b - a) / L
		var out := Vector2(t.y, -t.x)
		if L < 6.0 or on_footway((a + b) * 0.5 + out * 1.2) or hsh(a.x, b.y, 113) > 0.5:
			continue
		var p: Vector2 = a + t * L * (0.2 + 0.6 * hsh(b.x, a.y, 114)) - out * 1.0
		if Geometry2D.is_point_in_polygon(p, lot):
			items.append(["rubble", Transform3D(Basis(Vector3.UP, _yaw_of(t)).scaled(Vector3.ONE * (0.8 + 0.6 * hsh(p.x, p.y, 115))), g3(p.x, p.y, z)), Color.WHITE])
	return items


# Desire lines: a trodden path or two across the lot, from a gap on its street side to
# another street side or deep into the lot, as people cut across.
func _vacant_paths(bbl: String) -> Array:
	var lot: PackedVector2Array = W._ccw(W.lot_ring.get(bbl, PackedVector2Array()))
	var n := lot.size()
	var fronts := []
	for i in n:
		var a: Vector2 = lot[i]; var b: Vector2 = lot[(i + 1) % n]
		if a.distance_to(b) < 4.0:
			continue
		var t := (b - a).normalized()
		if on_footway((a + b) * 0.5 + Vector2(t.y, -t.x) * 1.2):
			fronts.append([a, b])
	if fronts.is_empty() or absf(W._area(lot)) < 150.0:
		return []
	var out := []
	var c: Vector2 = W._centroid(lot)
	for k in 1 + int(hsh(c.x, c.y, 116) < 0.4):
		var f: Array = fronts[int(hsh(c.x + k, c.y, 117) * fronts.size()) % fronts.size()]
		var p0: Vector2 = (f[0] as Vector2).lerp(f[1], 0.25 + 0.5 * hsh(c.y, c.x + k, 118))
		var p1: Vector2
		if fronts.size() > 1 and hsh(c.x, c.y + k, 119) < 0.6:
			var g: Array = fronts[(fronts.find(f) + 1) % fronts.size()]
			p1 = (g[0] as Vector2).lerp(g[1], 0.25 + 0.5 * hsh(c.x - k, c.y, 120))
		else:
			p1 = c + (c - p0).normalized() * 4.0
		# bend it a little through a point off the straight line
		var mid := (p0 + p1) * 0.5 + (p1 - p0).orthogonal().normalized() * (hsh(p0.x, p1.y, 121) - 0.5) * 4.0
		p0=p0.move_toward(mid,0.55)
		p1=p1.move_toward(mid,0.55)
		if not Geometry2D.clip_polyline_with_polygon(PackedVector2Array([p0,mid,p1]),lot).is_empty(): continue
		var fits := true
		for seg in [[p0,mid],[mid,p1]]:
			var t: Vector2 = seg[0].direction_to(seg[1])
			var strip := _rect(seg[0]+t.orthogonal()*0.4,t,seg[0].distance_to(seg[1]),0.8)
			if not Geometry2D.clip_polygons(strip,lot).is_empty(): fits=false
		if fits: out.append([p0, mid, p1])
	return out


func clear_lot(bbl: String) -> void:
	bbl = str(bbl)
	if not yards.has(bbl):
		return
	yards.erase(bbl)
	_mark(bbl)


func _mark(bbl: String) -> void:
	var lot: PackedVector2Array = W.lot_ring.get(bbl, PackedVector2Array())
	if lot.size() < 3:
		return
	var c: Vector2 = W._centroid(lot)
	var cell := Vector2i(floori(c.x / CELL), floori(-c.y / CELL))
	var was = yard_cell.get(bbl)
	if was != null and was != cell:
		cell_yards[was].erase(bbl)
		yard_dirty[was] = true
	yard_cell[bbl] = cell
	if not cell_yards.has(cell): cell_yards[cell] = {}
	cell_yards[cell][bbl] = true
	yard_dirty[cell] = true
	# (in the game a few a frame, _frame_work: each cell's old yards stand until its new ones are ready)
	if not _flush_queued and not _kit.is_empty() and not is_processing():
		_flush_queued = true
		call_deferred("_flush_yards")


# a street's things that come and go with the town (edge_roads.gd), drawn as the lots' yards are
func dress_street(key: String, at: Vector2, items: Array) -> void:
	var cell := Vector2i(floori(at.x / CELL), floori(-at.y / CELL))
	yards[key] = {"items": items}
	yard_cell[key] = cell
	if not cell_yards.has(cell): cell_yards[cell] = {}
	cell_yards[cell][key] = true
	yard_dirty[cell] = true


# Four signed distances in metres, interpolated in the existing cell batch.
# Hull edges avoid extending a concave notch across the middle of the site.
static func _verge(poly: PackedVector2Array) -> Array:
	var hull := Geometry2D.convex_hull(poly)
	var sides := []
	for i in hull.size()-1:
		var e := hull[i+1]-hull[i]
		sides.append([hull[i],-e.normalized().orthogonal(),e.length_squared()])
	sides.sort_custom(func(a,b): return a[2]>b[2])
	var coords := []
	for p in poly:
		var dist := Vector4(500,500,500,500)
		for j in mini(4,sides.size()):
			dist[j]=absf((p-sides[j][0]).dot(sides[j][1]))
		coords.append(dist)
	return coords


# the lots whose finish changed (world.gd set_finishes), some a frame; each is dressed as it is by then
func dress_soon(bbl: String) -> void:
	_dress_due[bbl] = true


func _dress_some(limit_us: int) -> void:
	var t0 := Time.get_ticks_usec()
	for bbl in _dress_due.keys():
		_dress_due.erase(bbl)
		var now: Dictionary = W.dyn.get(bbl, {})      # (the newest list: `game` is the one they were first told)
		if now.has("foldedInto"): clear_lot(bbl)      # (as world.gd _dyn_building has it: a deed inside a joined site has no yard, and the site its whole ground)
		elif W.lot_ring.has(bbl) and not now.get("cons", false):
			var own: PackedVector2Array = W.lot_ring[bbl]
			if now.has("site"): W.lot_ring[bbl] = W._ccw(W._ring2(now.site))
			dress_lot(bbl)
			W.lot_ring[bbl] = own
		if limit_us > 0 and Time.get_ticks_usec() - t0 >= limit_us:
			return
	_reopened = false


# everything still waiting, now (a picture is taken)
func settle() -> void:
	if _opens() != _open_shown: _reopen()
	_dress_some(0)
	edge.work(0)
	_flush_yards()
	_stand_machines()


# the changed cells' yards, until limit_us have gone (0: all of them)
func _flush_yards(limit_us := 0) -> void:
	_flush_queued = false
	var t0 := Time.get_ticks_usec()
	for cell in yard_dirty.keys():
		if limit_us > 0 and Time.get_ticks_usec() - t0 >= limit_us:
			return
		yard_dirty.erase(cell)
		var here: Array = cell_yards.get(cell, {}).keys().filter(func(b): return yards.has(b))
		for n in yard_nodes.get(cell, []):
			if is_instance_valid(n):
				n.queue_free()
		for n in _yard_shades.get(cell, []): n.queue_free()
		_yard_shades.erase(cell)
		var by_kind := {}
		for bbl in here:
			for it in yards[bbl]["items"]:
				if it[0] in LIFE_CARS and taken_cars.has(_car_key(it)): continue
				if not by_kind.has(it[0]):
					by_kind[it[0]] = []
				by_kind[it[0]].append([it[1], it[2]])
		var nodes := []
		# the gardens' lawns in this cell: one mesh
		var lmb = W.mesh_builder()
		var any := false
		for bbl in here:
			for part in yards[bbl].get("parts",[]):
				_draw_pad(lmb,part)
				any=true
			for which in ["lawn", "vacant", "plaza"]:
				var frame: Transform2D = yards[bbl].get("frame",Transform2D.IDENTITY)
				var gm = _M["grass"] if which == "lawn" else (_M["vacant"] if which == "vacant" else _M["plazastone"])
				for poly in yards[bbl].get(which, []):
					var verge := _verge(poly) if which=="vacant" else []
					var tri := Geometry2D.triangulate_polygon(poly)
					for k in range(0, tri.size() - 2, 3):
						var a: Vector2 = poly[tri[k]]; var b: Vector2 = poly[tri[k + 1]]; var c2: Vector2 = poly[tri[k + 2]]
						if which=="plaza":
							var y := KERB_H+0.018
							var reach := Vector2(yards[bbl].reach,yards[bbl].condition)
							lmb.tri(gm,g3(a.x,a.y,y),g3(b.x,b.y,y),g3(c2.x,c2.y,y),Vector3.UP,frame*a,frame*b,frame*c2,reach)
						elif which=="vacant":
							var u: Vector4 = verge[tri[k]]
							var v: Vector4 = verge[tri[k+1]]
							var w: Vector4 = verge[tri[k+2]]
							var z := KERB_H+0.004
							lmb.tri(gm,g3(a.x,a.y,z),g3(b.x,b.y,z),g3(c2.x,c2.y,z),Vector3.UP,
								Vector2(u.x,u.y),Vector2(v.x,v.y),Vector2(w.x,w.y),Vector2(u.z,u.w),
								Color(yards[bbl].mode/3.0,0,0),Vector2(v.z,v.w),Vector2(w.z,w.w))
						else:
							lmb.tri(gm, g3(a.x, a.y, KERB_H + 0.004), g3(b.x, b.y, KERB_H + 0.004), g3(c2.x, c2.y, KERB_H + 0.004), Vector3.UP)
						any = true
		for bbl in here:
			for pl in yards[bbl].get("paths", []):
				for j in pl.size() - 1:
					_strip_uv(lmb, _M["trodden"], pl[j], pl[j + 1], 0.0, 0.8, KERB_H + 0.01)
					any = true
		# the open lots of the photographic look: their ground with the lawns, what stands on them in a mesh that throws shadows
		var smb = null
		var machines := {}
		_machines_due.erase(cell)
		for bbl in here:
			if not yards[bbl].has("grounds"): continue
			if smb == null: smb = W.mesh_builder()
			_open.draw(lmb, smb, yards[bbl])
			any = true
			for m in yards[bbl].machines: machines.get_or_add(m[0], []).append(m[1])
		if any:
			var lmi := MeshInstance3D.new()
			lmi.mesh = lmb.commit()
			lmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(lmi)
			nodes.append(lmi)
		if smb != null and not smb.surf.is_empty():
			var smi := MeshInstance3D.new()
			smi.mesh = smb.commit()
			smi.layers = Layers.SMALL
			smi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			smi.visibility_range_end = YARD_M
			add_child(smi)
			nodes.append(smi)
		if not machines.is_empty(): _machines_due[cell] = machines
		var cars := []
		for kind in by_kind:
			var drawn := _batch(kind, by_kind[kind])
			for mmi in drawn:
				add_child(mmi)
				nodes.append(mmi)
			if kind in LIFE_CARS:
				car_lists[["lots", kind, cell]] = [by_kind[kind], drawn.map(func(m): return [m.multimesh, 0, m.position])]
				cars.append([kind, drawn[-1]])
		if _opens() and not cars.is_empty():
			if cars.size() > 1: nodes.append(_one_far(cell, by_kind, cars))
			_yard_cars_end(nodes[-1] if cars.size() > 1 else cars[0][1])
		yard_nodes[cell] = nodes
		if _machines_due.has(cell): _stand_machines()
		if _tree_look == 2: _shade_yards(cell)
		yards_laid[cell] = yards_laid.get(cell, 0) + 1
		await W.breathe("yards")


# Far off the cars on a cell's lots are one list and one shape, stretched to what each kind measures (car_walls.gd): a draw call a
# cell and not one for each kind (330 of the small town's 4,500 from the air), of half the triangles. `lasts`: [kind, its own
# farthest copy].
const LIKE_SUV := {"car_sedan": Vector3(0.96, 0.83, 1.04), "car_suv": Vector3.ONE, "car_van": Vector3(1.05, 1.17, 1.16), "car_taxi": Vector3(1.02, 1.11, 1.08), "car_hatch": Vector3(0.92, 0.85, 0.89)}
func _one_far(cell: Vector2i, by_kind: Dictionary, lasts: Array) -> MultiMeshInstance3D:
	var xs := []
	var first := []
	var c := Vector3.ZERO
	for l in lasts:
		first.append(xs.size())
		for x in by_kind[l[0]]:
			xs.append([x[0] * Transform3D(Basis.from_scale(LIKE_SUV[l[0]]), Vector3.ZERO), x[1]])
			c += x[0].origin
		l[1].visibility_range_end = CAR_MID
		W.props.erase(l[1])
	c /= xs.size()
	if not _coarse.has("lots"): _coarse["lots"] = W._slim(W._near_prop(_merged("car_suv")), 250)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.use_custom_data = true
	W._filled(mm, _coarse["lots"], _placed(xs, c, false, true))
	for i in lasts.size(): car_lists[["lots", lasts[i][0], cell]][1].append([mm, first[i], c])
	var mmi := MultiMeshInstance3D.new()
	mmi.multimesh = mm
	mmi.position = c
	mmi.layers = lasts[0][1].layers
	mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mmi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	mmi.visibility_range_begin = CAR_MID
	W.props.append(mmi)
	add_child(mmi)
	return mmi


func _yard_items(bbl: String) -> Array:
	var cls: String = game.get(bbl,{}).get("cls",_lot_cls.get(bbl,""))
	var kind := "plaza" if cls in ["retail", "office"] else ("garden" if cls == "multifamily" else "")
	if kind == "":
		return []
	var lot: PackedVector2Array = W.lot_ring.get(bbl, PackedVector2Array())
	if lot.size() < 3:
		return []
	var feet := _lot_footprints(bbl)
	if feet.is_empty():
		return []
	# open points on a 3.5 m grid: in the lot, 1.2 m clear of the walls, a metre in from the lot line
	var lo := Vector2(INF, INF); var hi := -lo
	for v in lot:
		lo = lo.min(v); hi = hi.max(v)
	var open := []
	var y := lo.y + 1.75
	while y < hi.y:
		var x := lo.x + 1.75
		while x < hi.x:
			var p := Vector2(x, y)
			# (the walls first: most of a lot is its building)
			if Geometry2D.is_point_in_polygon(p, lot) and _clear_of(p, feet, 1.6) and _edge_dist(p, lot) > 1.0 and not near_door(p,3.2) and not on_footway(p):
				open.append(p)
			x += 3.5
		y += 3.5
	if open.size() < 3:
		return []
	var items := []
	var placed: Array = []
	var z := KERB_H - 0.01
	for p in open:
		var h := hsh(p.x, p.y, 91)
		var far_from_all := true
		for q in placed:
			if p.distance_to(q) < (7.0 if kind == "plaza" else 5.5):
				far_from_all = false; break
		var yaw := hsh(p.x, p.y, 92) * TAU
		if far_from_all and _clear_of(p, feet, 3.0) and h < 0.75:
			placed.append(p)
			if kind == "plaza":
				items.append(["treepit", Transform3D(Basis(Vector3.UP, 0.0), g3(p.x, p.y, z)), Color.WHITE])
				items.append(["tree_plane_y" if h < 0.45 else "tree_locust_y", Transform3D(Basis(Vector3.UP, yaw).scaled(Vector3.ONE * (0.95 + 0.2 * h)), g3(p.x, p.y, z)), Color(0.95 + 0.1 * h, 1.0, 0.9 + 0.15 * h)])
			else:
				items.append(["tree_pear_y" if h < 0.4 else "tree_locust_y", Transform3D(Basis(Vector3.UP, yaw).scaled(Vector3.ONE * (0.9 + 0.25 * h)), g3(p.x, p.y, z)), Color(0.9 + 0.2 * h, 1.0, 0.9)])
			# a bench under one tree in three, facing its trunk
			if h < 0.25:
				var a := hsh(p.x, p.y, 93) * TAU
				var bp: Vector2 = p + Vector2(cos(a), sin(a)) * 2.2
				if not near_door(bp,3.0) and _clear_of(bp, feet, 1.0) and Geometry2D.is_point_in_polygon(bp, lot):
					items.append(["bench", Transform3D(Basis(Vector3.UP, _yaw_of(p - bp) - PI * 0.5), g3(bp.x, bp.y, z)), Color.WHITE])
		elif h > 0.92 and kind == "plaza":
			items.append(["planter", Transform3D(Basis(Vector3.UP, yaw).scaled(Vector3.ONE * 0.8), g3(p.x, p.y, z)), Color.WHITE])
	return items


# An apartment house's garden: the lot, a metre in from its line, less the buildings and a
# 1.5 m paved strip round them.
func _yard_lawn(bbl: String) -> Array:
	if game.get(bbl,{}).get("cls",_lot_cls.get(bbl,"")) != "multifamily":
		return []
	var lot: PackedVector2Array = W.lot_ring.get(bbl, PackedVector2Array())
	var feet := _lot_footprints(bbl)
	if lot.size() < 3 or feet.is_empty():
		return []
	var polys: Array = Geometry2D.offset_polygon(W._ccw(lot), -1.0)
	for f in feet:
		var grown: Array = Geometry2D.offset_polygon(W._ccw(f), 1.5)
		if grown.is_empty():
			continue
		var next := []
		for p in polys:
			for q in Geometry2D.clip_polygons(p, grown[0]):
				if not Geometry2D.is_polygon_clockwise(q):
					next.append(q)
		polys = next
	# never onto the footway: keep only what lies inside the block (the sidewalk ring's hole)
	var c: Vector2 = W._centroid(lot)
	for rings in sw_cells.get(Vector2i(floori(c.x / 40.0), floori(c.y / 40.0)), []):
		for hi in range(1, rings.size()):
			if Geometry2D.is_point_in_polygon(c, rings[hi]):
				var inner := []
				for p in polys:
					for q in Geometry2D.intersect_polygons(p, rings[hi]):
						# a lawn reaching the street edge of the block is a front garden: paved
						# downtown (it read as grass down the pavement), so only back and side
						# gardens keep their lawn
						var front := false
						for v in q:
							if _edge_dist(v, rings[hi]) < 2.5:
								front = true; break
						if not front:
							inner.append(q)
				polys = inner
	var out := []
	for p in polys:
		if absf(W._area(p)) > 12.0 and not Geometry2D.is_polygon_clockwise(p):
			out.append(p)
	return out


func _clear_of(p: Vector2, feet: Array, d: float) -> bool:
	for f in feet:
		if Geometry2D.is_point_in_polygon(p, f) or _edge_dist(p, f) < d:
			return false
	return true


static func _edge_dist(p: Vector2, r: PackedVector2Array) -> float:
	var best := INF
	for i in r.size():
		var q := Geometry2D.get_closest_point_to_segment(p, r[i], r[(i + 1) % r.size()])
		best = minf(best, p.distance_to(q))
	return best
