# The 3D city, assembled at run time from the game's own data (src/godot/cityPayload.ts).
#
# Nothing here is baked for one town: the ground, every building and the street
# furniture are built from the payload the game sends, in a second or two, for
# any island, size, street plan or seed. Buildings the game changes later
# (a delivered tower, a job site, a cleared lot) arrive as "dyn" items and only
# their block is rebuilt.
#
# Frame: payload metres (x east, y north) -> Godot (x, up, -y).
extends Node3D

const KERB_H := 0.15
const CHUNK := 120.0            # buildings are meshed per 120 m cell
const PROP_CELL := 150.0        # props: one MultiMesh per kind per 150 m cell
const FLOOR_M := 3.55

var P: Dictionary
var props: Array = []           # MultiMeshInstance3Ds (city.gd sets their draw distance)
var chunks: Dictionary = {}     # cell key -> MeshInstance3D
var cell_of_bbl: Dictionary = {}
var vols_by_cell: Dictionary = {}   # cell key -> [building dicts]
var landmark_bbls: Dictionary = {}   # lots whose landmark form (landmarks.gd) replaces their volumes
var dyn: Dictionary = {}        # bbl -> dyn item (replaces the payload's volumes on that lot)
var lot_ring: Dictionary = {}   # bbl -> PackedVector2Array (payload frame)
var wall_mats: Dictionary = {}
var trim_mat: StandardMaterial3D
var roof_mat: StandardMaterial3D
var site_mat: StandardMaterial3D
var crane_mat: StandardMaterial3D
var prop_meshes: Dictionary = {}
var prop_xf: Dictionary = {}    # kind -> {cell -> [Transform3D]}


static func g3(x: float, y: float, h: float) -> Vector3:
	return Vector3(x, h, -y)


# ------------------------------------------------------------------ materials

func _tex(name: String) -> Dictionary:
	return {
		"diff": load("res://tex/%s_diff.jpg" % name),
		"nor": load("res://tex/%s_nor.jpg" % name),
		"arm": load("res://tex/%s_arm.jpg" % name),
	}


func _std(name: String, scale_m: float, tint := Color.WHITE, rough := -1.0) -> StandardMaterial3D:
	var t := _tex(name)
	var m := StandardMaterial3D.new()
	m.albedo_texture = t["diff"]
	m.albedo_color = tint
	m.normal_enabled = true
	m.normal_texture = t["nor"]
	m.orm_texture = t["arm"]
	m.uv1_triplanar = true
	m.uv1_world_triplanar = true
	m.uv1_scale = Vector3.ONE / scale_m
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	if rough >= 0.0:
		m.roughness = rough
	return m


func _flat(col: Color, rough: float, metal := 0.0) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = col
	m.roughness = rough
	m.metallic = metal
	return m


func _wall_mat(tex: String, opts: Dictionary) -> ShaderMaterial:
	var t := _tex(tex)
	var m := ShaderMaterial.new()
	m.shader = load("res://walls.gdshader")
	m.set_shader_parameter("tex_diff", t["diff"])
	m.set_shader_parameter("tex_nor", t["nor"])
	m.set_shader_parameter("tex_arm", t["arm"])
	for k in opts:
		m.set_shader_parameter(k, opts[k])
	return m


func _make_materials() -> void:
	wall_mats = {
		"red": _wall_mat("red_brick_03", {"tex_m": 2.5}),
		"brown": _wall_mat("brown_brick_02", {"tex_m": 2.5}),
		"dark": _wall_mat("dark_brick_wall", {"tex_m": 2.5, "win_w": 0.6}),
		"stone": _wall_mat("beige_wall_001", {"tex_m": 4.0, "bay": 2.8, "win_w": 0.46, "win_h": 0.6}),
		"concrete": _wall_mat("concrete_wall_008", {"tex_m": 4.0, "bay": 3.0, "win_w": 0.7, "win_h": 0.5}),
		"glass": _wall_mat("concrete_wall_008", {"curtain": 1.0}),
		"teal": _wall_mat("concrete_wall_008", {"curtain": 1.0, "glass_col": Color(0.12, 0.2, 0.2)}),
	}
	trim_mat = _std("concrete_wall_008", 3.0, Color(0.9, 0.88, 0.84))
	roof_mat = _std("concrete_floor_02", 4.0, Color(0.85, 0.84, 0.82))
	site_mat = _flat(Color(0.62, 0.62, 0.6), 0.9)
	crane_mat = _flat(Color(0.95, 0.72, 0.12), 0.5, 0.3)
	_building_materials()


# ------------------------------------------------------------------ mesh helpers

class MB:
	# triangles grouped by material; winding fixed from the intended normal
	var surf := {}   # material -> {v, n, uv, uv2, c}

	func _s(mat) -> Dictionary:
		if not surf.has(mat):
			surf[mat] = {"v": PackedVector3Array(), "n": PackedVector3Array(), "uv": PackedVector2Array(), "uv2": PackedVector2Array(), "c": PackedColorArray()}
		return surf[mat]

	func tri(mat, a: Vector3, b: Vector3, c: Vector3, n: Vector3, ua := Vector2.ZERO, ub := Vector2.ZERO, uc := Vector2.ZERO, uv2 := Vector2.ZERO, col := Color.WHITE) -> void:
		var s := _s(mat)
		# Godot's front faces wind clockwise: the cross product points away from the viewer
		if (b - a).cross(c - a).dot(n) > 0.0:
			var t := b; b = c; c = t
			var tu := ub; ub = uc; uc = tu
		s["v"].append_array([a, b, c])
		s["n"].append_array([n, n, n])
		s["uv"].append_array([ua, ub, uc])
		s["uv2"].append_array([uv2, uv2, uv2])
		s["c"].append_array([col, col, col])

	func quad(mat, a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, uv := [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO], uv2 := Vector2.ZERO, col := Color.WHITE) -> void:
		tri(mat, a, b, c, n, uv[0], uv[1], uv[2], uv2, col)
		tri(mat, a, c, d, n, uv[0], uv[2], uv[3], uv2, col)

	func commit() -> ArrayMesh:
		var m := ArrayMesh.new()
		for mat in surf:
			var s: Dictionary = surf[mat]
			if s["v"].is_empty():
				continue
			var arr := []
			arr.resize(Mesh.ARRAY_MAX)
			arr[Mesh.ARRAY_VERTEX] = s["v"]
			arr[Mesh.ARRAY_NORMAL] = s["n"]
			arr[Mesh.ARRAY_TEX_UV] = s["uv"]
			arr[Mesh.ARRAY_TEX_UV2] = s["uv2"]
			arr[Mesh.ARRAY_COLOR] = s["c"]
			m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
			m.surface_set_material(m.get_surface_count() - 1, mat)
		return m


static func _ring2(flat_or_pairs) -> PackedVector2Array:
	var r := PackedVector2Array()
	if flat_or_pairs.size() > 0 and flat_or_pairs[0] is Array:
		for q in flat_or_pairs:
			r.append(Vector2(q[0], q[1]))
	else:
		for i in range(0, flat_or_pairs.size() - 1, 2):
			r.append(Vector2(flat_or_pairs[i], flat_or_pairs[i + 1]))
	return r


static func _ccw(r: PackedVector2Array) -> PackedVector2Array:
	# counter-clockwise in the payload frame (x east, y north)
	var a := 0.0
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		a += p.x * q.y - q.x * p.y
	if a < 0.0:
		r = r.duplicate(); r.reverse()
	return r


# ------------------------------------------------------------------ ground

func _ground(mb: MB, kind: String, mat, z: float, z1 = null, wall = null) -> void:
	var top: float = z if z1 == null else z1
	for poly in P["ground"].get(kind, []):
		var rings: Array = []
		var pts := PackedVector3Array()
		for fr in poly["r"]:
			var r := _ring2(fr)
			rings.append(r)
			for v in r:
				pts.append(g3(v.x, v.y, top))
		var t: Array = poly["t"]
		for k in range(0, t.size() - 2, 3):
			mb.tri(mat, pts[int(t[k])], pts[int(t[k + 1])], pts[int(t[k + 2])], Vector3.UP)
		if z1 != null:
			# kerb walls: outer ring is CCW, holes CW, so (dy, -dx) faces out of the slab either way
			for r in rings:
				for i in r.size():
					var p: Vector2 = r[i]; var q: Vector2 = r[(i + 1) % r.size()]
					var e := q - p
					if e.length() < 1e-3:
						continue
					var n := Vector3(e.y, 0, e.x).normalized()   # (dy, -dx) mapped to (x, -y)
					mb.quad(wall if wall else mat, g3(p.x, p.y, z), g3(q.x, q.y, z), g3(q.x, q.y, float(z1)), g3(p.x, p.y, float(z1)), n)


func _strip(mb: MB, mat, line: Array, w: float, z: float, dash := Vector2.ZERO) -> void:
	for i in line.size() - 1:
		var a := Vector2(line[i][0], line[i][1])
		var b := Vector2(line[i + 1][0], line[i + 1][1])
		var L := a.distance_to(b)
		if L < 1e-3:
			continue
		var t := (b - a) / L
		var n := Vector2(-t.y, t.x) * (w * 0.5)
		var segs := [Vector2(0, L)]
		if dash != Vector2.ZERO:
			segs = []
			var s := 0.0
			while s < L:
				segs.append(Vector2(s, min(L, s + dash.x)))
				s += dash.x + dash.y
		for sg: Vector2 in segs:
			var p := a + t * sg.x
			var q := a + t * sg.y
			mb.quad(mat, g3(p.x - n.x, p.y - n.y, z), g3(q.x - n.x, q.y - n.y, z), g3(q.x + n.x, q.y + n.y, z), g3(p.x + n.x, p.y + n.y, z), Vector3.UP)


func _build_ground() -> void:
	var M := {
		"water": _flat(Color(0.16, 0.3, 0.38), 0.05),
		"shallows": _flat(Color(0.3, 0.5, 0.56), 0.1),
		"land": _std("concrete_pavement", 3.0, Color(0.9, 0.9, 0.88)),
		"grass": _flat(Color(0.3, 0.42, 0.22), 0.95),
		"sand": _flat(Color(0.8, 0.73, 0.57), 0.95),
		"marsh": _flat(Color(0.38, 0.5, 0.38), 0.95),
		"rock": _flat(Color(0.54, 0.52, 0.5), 0.9),
		"asphalt": _std("asphalt_02", 4.0),
		"alley": _std("asphalt_02", 4.0, Color(0.85, 0.83, 0.8)),
		"sidewalk": _std("concrete_pavement", 2.0),
		"kerb": _std("concrete_wall_008", 2.0, Color(0.8, 0.8, 0.78)),
		"precast": _std("concrete_wall_008", 3.0),
		"white": _flat(Color(0.92, 0.92, 0.9), 0.6),
		"yellow": _flat(Color(0.9, 0.72, 0.2), 0.6),
		"path": _flat(Color(0.79, 0.75, 0.65), 0.9),
	}
	var sea := MB.new()
	var R := 4000.0
	sea.quad(M["water"], g3(-R, -R, -0.7), g3(R, -R, -0.7), g3(R, R, -0.7), g3(-R, R, -0.7), Vector3.UP)
	var mb := MB.new()
	_ground(mb, "shallows", M["shallows"], -0.45)
	_ground(mb, "land", M["land"], 0.0)
	_ground(mb, "beach", M["sand"], 0.02)
	_ground(mb, "marsh", M["marsh"], 0.02)
	_ground(mb, "rock", M["rock"], 0.03)
	_ground(mb, "pavement", M["asphalt"], 0.04)
	_ground(mb, "alley", M["alley"], 0.05)
	_ground(mb, "block", M["land"], 0.0, KERB_H - 0.01)
	# paved land lies UNDER the streets: it covers almost all the land
	for k in ["paveland", "esplanade", "apron"]:
		_ground(mb, k, M["sidewalk"], 0.01)
	_ground(mb, "sidewalk", M["sidewalk"], 0.0, KERB_H, M["kerb"])
	_ground(mb, "park", M["grass"], 0.0, KERB_H + 0.02, M["kerb"])
	_ground(mb, "stream", M["shallows"], -0.2)
	_ground(mb, "seawall", M["precast"], -0.7, 0.5)
	_ground(mb, "pier", M["precast"], 0.0, 0.6)
	for line in P["lines"].get("centerline1", []):
		_strip(mb, M["white"], line, 0.15, 0.06, Vector2(3.0, 4.2))
	for line in P["lines"].get("centerline0", []):
		_strip(mb, M["yellow"], line, 0.12, 0.06)
	for line in P["lines"].get("zebra", []):
		_strip(mb, M["white"], line, 3.0, 0.065, Vector2(0.6, 0.66))
	for line in P["lines"].get("parkpath", []):
		_strip(mb, M["path"], line, 2.2, KERB_H + 0.04)
	for m in [sea, mb]:
		var mi := MeshInstance3D.new()
		mi.mesh = m.commit()
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mi)


# ------------------------------------------------------------------ buildings

static func _h(s: String) -> float:
	return float(abs(s.hash()) % 10000) / 10000.0


# A style: a wall material (walls.gdshader with its uniforms), the palette a building's colour is
# drawn from (sRGB hex), parapet height, cornice profile, the chance of shop awnings, the trim colour.
# Styles follow the game's data: class, year built, floors and the district's tone (_family).
const STYLES := {
	"walkup_red": ["red_brick_03", {"tex_m": 2.5, "style": 0, "bay": 2.9, "win_w": 0.42, "win_h": 0.52, "trim_col": "c9c0ad"},
		["8e3b2a", "9a4a32", "7a3326", "a55a3c", "6e3a2c", "b06a4a"], 0.9, "bracket", 0.6],
	"walkup_brown": ["brown_brick_02", {"tex_m": 2.5, "style": 0, "bay": 2.9, "win_w": 0.42, "win_h": 0.52, "trim_col": "d2c8b3"},
		["7b5440", "8a6a4f", "a08060", "5e4030", "b39773", "c2a57c"], 0.9, "bracket", 0.6],
	"walkup_dark": ["dark_brick_wall", {"tex_m": 2.5, "style": 0, "bay": 2.8, "win_w": 0.46, "win_h": 0.54, "trim_col": "b7ad9a"},
		["5a3a30", "4a3a35", "6b4a3c", "574d47", "6a4f45"], 0.9, "bracket", 0.5],
	"postwar_brick": ["brown_brick_02", {"tex_m": 2.5, "style": 0, "bay": 3.1, "win_w": 0.5, "win_h": 0.45, "panes_x": 2.0, "panes_y": 1.0, "lintel": 0.0, "reveal": 0.1, "trim_col": "bdb6aa"},
		["c9b79a", "b8a58a", "d8cfbf", "a8866a", "bfae96", "9c6e54"], 0.5, "coping", 0.3],
	"loft": ["beige_wall_001", {"tex_m": 4.0, "style": 1, "bay": 3.6, "win_w": 0.7, "win_h": 0.66, "panes_x": 2.0, "panes_y": 2.0, "trim_col": "e0d6c0", "frame_col": "1d2420"},
		["d8cdb5", "b9b5a8", "7f8a7c", "4c4f4b", "c8b89a", "9c8f7a"], 0.8, "loft", 0.5],
	"warehouse": ["red_brick_03", {"tex_m": 2.5, "style": 1, "bay": 3.3, "win_w": 0.6, "win_h": 0.58, "panes_x": 3.0, "panes_y": 3.0, "trim_col": "b8ad98", "frame_col": "26332b"},
		["8e3b2a", "7a3326", "8a6a4f", "6e3a2c", "9a5a40"], 1.0, "corbel", 0.15],
	"stone": ["beige_wall_001", {"tex_m": 4.0, "style": 2, "bay": 2.8, "win_w": 0.44, "win_h": 0.58, "rustic": 1.0, "trim_col": "ddd3bf", "frame_col": "1a1a1a"},
		["cfc4ad", "bdb6a6", "a89c86", "6e5547", "d9cfba", "9b9b96"], 1.1, "stone", 0.2],
	"deco": ["beige_wall_001", {"tex_m": 4.0, "style": 3, "bay": 2.6, "win_w": 0.48, "win_h": 0.6, "panes_x": 2.0, "panes_y": 3.0, "trim_col": "e6dcc6", "frame_col": "2a2a28"},
		["d2c3a0", "c4b08a", "b9a98d", "dcd2bd", "a8957a"], 1.3, "deco", 0.1],
	"slab": ["concrete_wall_008", {"tex_m": 4.0, "style": 4, "bay": 3.0, "win_w": 0.86, "win_h": 0.5, "panes_x": 3.0, "panes_y": 1.0, "reveal": 0.08, "trim_col": "d6d3cc", "frame_col": "2a2c2e"},
		["bdb9b0", "a9a7a1", "d3cfc6", "9c968c", "c4b9a5"], 0.7, "coping", 0.2],
	"modern": ["brown_brick_02", {"tex_m": 2.5, "style": 4, "bay": 3.2, "win_w": 0.55, "win_h": 0.5, "panes_x": 2.0, "panes_y": 1.0, "reveal": 0.12, "trim_col": "c8c2b8", "frame_col": "303234"},
		["a0614a", "8c5a48", "b88a6a", "9a8a7a", "7d6a5c"], 0.6, "coping", 0.35],
	"shed": ["concrete_wall_008", {"tex_m": 4.0, "style": 6, "bay": 4.2, "win_w": 0.8, "trim_col": "9a9a96", "grime": 0.8},
		["a8a49a", "8f9497", "b5ad9b", "7d8a8c", "c2bba9", "9a8f80"], 0.5, "coping", 0.0],
	"glass": ["concrete_wall_008", {"curtain": 1.0, "style": 5, "glass_col": "22323f", "mullion": 1.5},
		["8d9196"], 0.0, "cap", 0.0],
	"teal": ["concrete_wall_008", {"curtain": 1.0, "style": 5, "glass_col": "1f3d3c", "mullion": 1.25},
		["8d9196"], 0.0, "cap", 0.0],
	"darkglass": ["concrete_wall_008", {"curtain": 1.0, "style": 5, "glass_col": "12171c", "mullion": 2.0},
		["5d6166"], 0.0, "cap", 0.0],
	"concrete": ["concrete_wall_008", {"tex_m": 4.0, "style": 4, "bay": 3.0, "win_w": 0.7, "win_h": 0.5, "recolor": 0.0},
		["c8c8c8"], 0.0, "coping", 0.0],
}
const ALIAS := {"red": "walkup_red", "brown": "walkup_brown", "dark": "walkup_dark"}
const ROOFS := ["3b3b3d", "7a756c", "a9aaa8", "57534d", "8c8a86"]
const AWNINGS := ["2f5a3c", "7a1f24", "1f2f55", "222222", "b8862b", "a33a2a", "3d6b6b"]
const CORNICE_PAINT := ["2f3a33", "3a302a", "8a8478", "c9c0ad", "4a4f55"]
const ZUV := [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO]

var style_info: Dictionary = {}     # style -> {pal, para, cornice, awning, trim, curtain, bay}
var band_mat: StandardMaterial3D    # cornices, courses, coping: per-building colour by vertex
var awning_mat: StandardMaterial3D
var bidx: Dictionary = {}           # 30 m cell -> [[ring, base, top, bbl, bbox]] for party-wall tests


static func _lin(hex: String) -> Color:
	return Color.html(hex).srgb_to_linear()


func _building_materials() -> void:
	var shutter: Texture2D = load("res://tex/painted_metal_shutter_diff.jpg")
	for name in STYLES:
		var s: Array = STYLES[name]
		var opts: Dictionary = s[1].duplicate()
		for k in opts:
			if opts[k] is String:
				opts[k] = Color.html(opts[k])   # source_color uniforms take sRGB
		var m := _wall_mat(s[0], opts)
		m.set_shader_parameter("tex_shutter", shutter)
		wall_mats[name] = m
		var pal: Array = []
		for h in s[2]:
			pal.append(_lin(h))
		style_info[name] = {"pal": pal, "para": s[3], "cornice": s[4], "awning": s[5],
			"trim": _lin(s[1].get("trim_col", "c8c2b8")), "curtain": s[1].get("curtain", 0.0) > 0.5, "bay": s[1].get("bay", 3.3)}
	for a in ALIAS:
		wall_mats[a] = wall_mats[ALIAS[a]]
		style_info[a] = style_info[ALIAS[a]]
	band_mat = _std("concrete_wall_008", 3.0)
	band_mat.vertex_color_use_as_albedo = true
	roof_mat = _std("concrete_floor_02", 4.0)
	roof_mat.vertex_color_use_as_albedo = true
	awning_mat = _flat(Color.WHITE, 0.85)
	awning_mat.vertex_color_use_as_albedo = true
	awning_mat.cull_mode = BaseMaterial3D.CULL_DISABLED


func _family(cls: String, year: int, floors: int, tone: int, bbl: String, deco: String) -> String:
	var r := _h(bbl)
	if deco != "":
		return "deco" if year >= 1925 and year < 1946 else "stone"
	match cls:
		"office":
			if year >= 1965 and floors >= 10:
				return "teal" if r < 0.2 else ("glass" if r < 0.55 else ("darkglass" if r < 0.75 else "slab"))
			if year < 1905:
				return "loft" if floors <= 8 else "stone"
			if year < 1925:
				return "stone"
			if year < 1946:
				return "deco" if floors >= 8 or r < 0.4 else "stone"
			if year < 1965:
				return "slab"
			return "modern" if r < 0.5 else "slab"
		"industrial":
			if year < 1915:
				return "loft" if r < 0.35 else "warehouse"
			if year < 1946:
				return "warehouse"
			if floors >= 5:
				return "slab"
			return "shed"
		"retail":
			if year < 1910:
				return "loft"
			if year < 1946:
				return ["walkup_red", "walkup_brown", "stone", "loft"][(tone + int(r * 4.0)) % 4]
			if floors >= 4:
				return "slab"
			return "modern" if r < 0.6 else "shed"
	# residential, hotel, mixed and the rest
	if year < 1946:
		if year >= 1925 and floors >= 9:
			return "deco"
		if floors >= 9:
			return "stone" if r < 0.5 else "walkup_brown"
		return ["walkup_red", "walkup_brown", "walkup_dark", "walkup_red", "stone"][(tone + int(r * 5.0)) % 5]
	if year < 1975:
		return "postwar_brick" if floors < 14 or r < 0.6 else "slab"
	if floors >= 12:
		return "glass" if r < 0.45 else ("slab" if r < 0.7 else "modern")
	return "modern" if r < 0.6 else "postwar_brick"


# Four per-building random numbers (r, g, b, a); _volume turns them into colours from the style's palette.
func _tint(bbl: String) -> Color:
	return Color(_h(bbl + "t"), _h(bbl + "u"), _h(bbl + "v"), _h(bbl + "s"))


func _bidx_build() -> void:
	for b in P["buildings"]:
		var r: PackedVector2Array = b["r2"] if b.has("r2") else _ring2(b["ring"])
		var lo := Vector2(INF, INF)
		var hi := Vector2(-INF, -INF)
		for v in r:
			lo = Vector2(min(lo.x, v.x), min(lo.y, v.y))
			hi = Vector2(max(hi.x, v.x), max(hi.y, v.y))
		var e := [r, float(b["base"]), float(b["height"]), str(b["bbl"]), Rect2(lo, hi - lo).grow(0.01)]
		for cx in range(floori(lo.x / 30.0), floori(hi.x / 30.0) + 1):
			for cy in range(floori(lo.y / 30.0), floori(hi.y / 30.0) + 1):
				var k := Vector2i(cx, cy)
				if not bidx.has(k):
					bidx[k] = []
				bidx[k].append(e)
	bidx[Vector2i(1 << 20, 0)] = []   # built, even for an empty city


# How high the neighbours stand against wall p->q (CCW ring): 0 if any part of it looks onto open air.
func _cover(p: Vector2, q: Vector2, base: float) -> float:
	if bidx.is_empty():
		_bidx_build()
	var e := q - p
	var L := e.length()
	var n2 := Vector2(e.y, -e.x) / L
	var cov := INF
	for f in [0.2, 0.5, 0.8]:
		var s: Vector2 = p + e * f + n2 * 1.2
		var best := 0.0
		for it in bidx.get(Vector2i(floori(s.x / 30.0), floori(s.y / 30.0)), []):
			if it[1] > base + 2.0 or it[2] < base + 2.0 or it[2] <= best or dyn.has(it[3]):
				continue
			if (it[4] as Rect2).has_point(s) and Geometry2D.is_point_in_polygon(s, it[0]):
				best = it[2]
		cov = min(cov, best)
		if cov <= 0.0:
			return 0.0
	return cov


static func _miter(a: Vector2, b: Vector2) -> Vector2:
	return (a + b) / max(0.35, 1.0 + a.dot(b))


# A projecting band (cornice member, course, coping) along the edges in mask: face, top, soffit, end caps.
func _band(mb: MB, ring: PackedVector2Array, mask: Array, y0: float, y1: float, out: float, col: Color) -> void:
	var N := ring.size()
	var nrm := []
	for i in N:
		var e := ring[(i + 1) % N] - ring[i]
		nrm.append(Vector2(e.y, -e.x).normalized() if e.length() > 1e-4 else Vector2.ZERO)
	for i in N:
		if not mask[i]:
			continue
		var p := ring[i]
		var q := ring[(i + 1) % N]
		if p.distance_to(q) < 0.05:
			continue
		var n: Vector2 = nrm[i]
		var t := (q - p).normalized()
		var ip := (i - 1 + N) % N
		var iq := (i + 1) % N
		var op: Vector2 = p + (_miter(nrm[ip], n) if mask[ip] else n) * out
		var oq: Vector2 = q + (_miter(n, nrm[iq]) if mask[iq] else n) * out
		mb.quad(band_mat, g3(op.x, op.y, y0), g3(oq.x, oq.y, y0), g3(oq.x, oq.y, y1), g3(op.x, op.y, y1), Vector3(n.x, 0, -n.y), ZUV, Vector2.ZERO, col)
		mb.quad(band_mat, g3(p.x, p.y, y1), g3(q.x, q.y, y1), g3(oq.x, oq.y, y1), g3(op.x, op.y, y1), Vector3.UP, ZUV, Vector2.ZERO, col)
		mb.quad(band_mat, g3(p.x, p.y, y0), g3(q.x, q.y, y0), g3(oq.x, oq.y, y0), g3(op.x, op.y, y0), Vector3.DOWN, ZUV, Vector2.ZERO, col)
		if not mask[ip]:
			mb.quad(band_mat, g3(p.x, p.y, y0), g3(op.x, op.y, y0), g3(op.x, op.y, y1), g3(p.x, p.y, y1), Vector3(-t.x, 0, t.y), ZUV, Vector2.ZERO, col)
		if not mask[iq]:
			mb.quad(band_mat, g3(q.x, q.y, y0), g3(oq.x, oq.y, y0), g3(oq.x, oq.y, y1), g3(q.x, q.y, y1), Vector3(t.x, 0, -t.y), ZUV, Vector2.ZERO, col)


# Shop awnings along one street wall: one per shopfront bay, or one long one.
func _awnings(mb: MB, p: Vector2, q: Vector2, bay_m: float, col: Color, long: bool) -> void:
	var e := q - p
	var L := e.length()
	var t := e / L
	var n := Vector2(e.y, -e.x) / L
	var nb: float = max(1.0, floor(L / bay_m))
	var b := L / nb
	var yi := FLOOR_M * 0.86
	var yo := FLOOR_M * 0.66
	var dep := 1.25
	var spans := []
	if long:
		spans.append(Vector2(0.3, L - 0.3))
	else:
		for k in int(nb):
			spans.append(Vector2((k + 0.5) * b - b * 0.42, (k + 0.5) * b + b * 0.42))
	var n3 := Vector3(n.x, 0, -n.y)
	var t3 := Vector3(t.x, 0, -t.y)
	var up := (n3 * (yi - yo) + Vector3.UP * dep).normalized()
	for sp: Vector2 in spans:
		var a0 := p + t * sp.x
		var a1 := p + t * sp.y
		var b0 := a0 + n * dep
		var b1 := a1 + n * dep
		mb.quad(awning_mat, g3(a0.x, a0.y, yi), g3(a1.x, a1.y, yi), g3(b1.x, b1.y, yo), g3(b0.x, b0.y, yo), up, ZUV, Vector2.ZERO, col)
		mb.quad(awning_mat, g3(b0.x, b0.y, yo), g3(b1.x, b1.y, yo), g3(b1.x, b1.y, yo - 0.32), g3(b0.x, b0.y, yo - 0.32), n3, ZUV, Vector2.ZERO, col)
		mb.tri(awning_mat, g3(a0.x, a0.y, yi), g3(b0.x, b0.y, yo), g3(b0.x, b0.y, yo - 0.32), -t3, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, col)
		mb.tri(awning_mat, g3(a1.x, a1.y, yi), g3(b1.x, b1.y, yo), g3(b1.x, b1.y, yo - 0.32), t3, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, col)


# One volume: walls (the shader draws windows, surrounds and wear), then real depth where it
# reads: parapet coping, a cornice on the street sides, a base course, awnings, the roof.
func _volume(mb: MB, ring: PackedVector2Array, base: float, top: float, fam: String, tint: Color, shop: bool, old: bool, is_roof: bool) -> void:
	ring = _ccw(ring)
	if ring.size() < 3 or top - base < 0.2:
		return
	if not style_info.has(fam):
		fam = "stone"
	var si: Dictionary = style_info[fam]
	var mat = wall_mats[fam]
	var pal: Array = si["pal"]
	var k := 0.9 + 0.2 * tint.g
	var wc: Color = pal[int(tint.r * pal.size()) % pal.size()]
	wc = Color(wc.r * k, wc.g * k * (0.97 + 0.06 * tint.b), wc.b * k)
	var seed := int(tint.a * 63.0) & 63
	var slab := top - base < 1.0         # a job site's floor slab: no trim
	var para: float = 0.0 if slab else (si["para"] if is_roof else (0.0 if si["curtain"] else 0.45))
	var N := ring.size()
	var street := []    # this wall looks onto the street (or a lower roof): cornices go here
	var open := []      # nothing at all against it: awnings go here
	var all := []
	for i in N:
		var p := ring[i]
		var q := ring[(i + 1) % N]
		var e := q - p
		var L := e.length()
		all.append(true)
		if L < 0.05:
			street.append(false); open.append(false)
			continue
		var cv := 0.0 if slab else _cover(p, q, base)
		var party := cv > 0.0 and (top < 45.0 or cv > top * 0.6)
		street.append(cv < top - 1.0)
		open.append(cv <= 0.0)
		var flags := seed | (128 if shop and base < 0.5 else 0) | (64 if party else 0)
		var col := Color(wc.r, wc.g, wc.b, flags / 255.0)
		var n := Vector3(e.y, 0, e.x) / L
		var y1 := top + para
		mb.quad(mat, g3(p.x, p.y, base), g3(q.x, q.y, base), g3(q.x, q.y, y1), g3(p.x, p.y, y1), n,
			[Vector2(0, base), Vector2(L, base), Vector2(L, y1), Vector2(0, y1)], Vector2(L, top), col)
	if not slab:
		var tc: Color = si["trim"]
		var bc := Color(tc.r * k, tc.g * k, tc.b * k)
		if para > 0.0:
			_band(mb, ring, all, top + para - 0.1, top + para + 0.06, 0.1, bc)
		if is_roof:
			match si["cornice"]:
				"bracket":
					# a pressed-metal cornice, painted: frieze, deep corona, a cap
					var pc := _lin(CORNICE_PAINT[int(tint.b * 5.0) % 5])
					_band(mb, ring, street, top - 1.0, top - 0.55, 0.16, pc)
					_band(mb, ring, street, top - 0.55, top - 0.08, 0.7, pc)
					_band(mb, ring, street, top - 0.08, top + 0.1, 0.78, pc)
				"loft":
					var pc := _lin(CORNICE_PAINT[int(tint.b * 5.0) % 5])
					_band(mb, ring, street, top - 1.3, top - 0.9, 0.22, pc)
					_band(mb, ring, street, top - 0.9, top - 0.1, 0.85, pc)
				"stone":
					_band(mb, ring, street, top - 1.1, top - 0.8, 0.1, bc)
					_band(mb, ring, street, top - 0.8, top - 0.35, 0.45, bc)
					_band(mb, ring, street, top - 0.35, top - 0.1, 0.6, bc)
				"corbel":
					_band(mb, ring, street, top - 0.7, top - 0.35, 0.12, wc)
					_band(mb, ring, street, top - 0.35, top, 0.24, wc)
				"deco":
					# stepped crown: two set-back courses
					_band(mb, ring, street, top - 0.6, top - 0.3, 0.18, bc)
					_band(mb, ring, all, top + para * 0.5, top + para * 0.5 + 0.2, 0.1, bc)
				"cap":
					_band(mb, ring, all, top - 0.1, top + 0.45, 0.12, _lin("6a6e72"))
		elif para > 0.0:
			pass
		# a base course over the ground floor on masonry styles
		if base < 0.5 and top > FLOOR_M * 2.0 and fam in ["stone", "loft", "deco", "warehouse"]:
			_band(mb, ring, open, FLOOR_M * 0.98, FLOOR_M * 0.98 + 0.4, 0.1, bc)
		# shop awnings on the walls that face the street
		if shop and base < 0.5 and top > FLOOR_M * 1.4 and tint.b < si["awning"]:
			var ac := _lin(AWNINGS[int(tint.r * 97.0) % AWNINGS.size()])
			for i in N:
				var p := ring[i]
				var q := ring[(i + 1) % N]
				if open[i] and p.distance_to(q) > 3.5:
					_awnings(mb, p, q, float(si["bay"]), ac, fposmod(tint.g * 7.0, 1.0) < 0.3)
	var rc := _lin(ROOFS[int(tint.a * 5.0) % 5])
	var tri := Geometry2D.triangulate_polygon(ring)
	for i in range(0, tri.size() - 2, 3):
		var a := ring[tri[i]]; var b := ring[tri[i + 1]]; var c := ring[tri[i + 2]]
		mb.tri(roof_mat, g3(a.x, a.y, top), g3(b.x, b.y, top), g3(c.x, c.y, top), Vector3.UP, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, rc)


func _cell_key(v: Vector2) -> String:
	return "%d,%d" % [floori(v.x / CHUNK), floori(v.y / CHUNK)]


static func _centroid(r: PackedVector2Array) -> Vector2:
	var c := Vector2.ZERO
	for v in r: c += v
	return c / max(1, r.size())


func _add_prop(kind: String, at: Vector3, yaw: float, s := 1.0) -> void:
	var cell := "%d,%d" % [floori(at.x / PROP_CELL), floori(at.z / PROP_CELL)]
	if not prop_xf.has(kind):
		prop_xf[kind] = {}
	if not prop_xf[kind].has(cell):
		prop_xf[kind][cell] = []
	prop_xf[kind][cell].append(Transform3D(Basis(Vector3.UP, yaw).scaled(Vector3.ONE * s), at))


func _build_cell(key: String) -> void:
	if chunks.has(key):
		chunks[key].queue_free()
		chunks.erase(key)
	var mb := MB.new()
	for b in vols_by_cell.get(key, []):
		var bbl := str(b["bbl"])
		if bbl != "" and (dyn.has(bbl) or landmark_bbls.has(bbl)):
			continue
		var fam := _family(str(b["cls"]), int(b["year"]), int(b["floors"]), int(b["tone"]), bbl if bbl != "" else str(b["ring"][0]), str(b["deco"]))
		var shop: bool = str(b["cls"]) in ["retail", "office", "mixed", "hotel"] or (str(b["cls"]) == "residential" and int(b["floors"]) <= 6 and _h(bbl + "s") < 0.5)
		_volume(mb, b["r2"], float(b["base"]), float(b["height"]), fam, _tint(bbl), shop, int(b["year"]) < 1940 and fam in ["red", "brown", "dark", "stone"], int(b["roof"]) == 1 or str(b["deco"]) != "")
	for bbl in dyn:
		if cell_of_bbl.get(bbl, "") == key:
			_dyn_building(mb, dyn[bbl])
	var mi := MeshInstance3D.new()
	mi.mesh = mb.commit()
	add_child(mi)
	chunks[key] = mi


func _build_buildings() -> void:
	for p in P["parcels"]:
		var r := _ring2(p["ring"])
		lot_ring[str(p["bbl"])] = r
		cell_of_bbl[str(p["bbl"])] = _cell_key(_centroid(r))
	for b in P["buildings"]:
		var r := _ring2(b["ring"])
		b["r2"] = r
		var key: String = cell_of_bbl.get(str(b["bbl"]), _cell_key(_centroid(r)))
		if not vols_by_cell.has(key):
			vols_by_cell[key] = []
		vols_by_cell[key].append(b)
		if int(b["roof"]) == 1 and str(b["deco"]) == "" and not landmark_bbls.has(str(b["bbl"])):
			_roof_kit(b, r)
	for key in vols_by_cell:
		_build_cell(key)


# The rooftop kit on one roof, chosen from the building's era, class and height: timber water
# tanks on pre-war roofs, stair bulkheads, elevator machine rooms over six floors, packaged
# units and cooling towers on post-war and commercial roofs, vent stacks nearly everywhere.
# Parts line up with the roof's longest wall, and each one must fit inside the roof.
func _roof_kit(b: Dictionary, r: PackedVector2Array) -> void:
	var bbl := str(b["bbl"])
	var top := float(b["height"])
	var floors := int(b["floors"])
	var year := int(b["year"])
	var fam := _family(str(b["cls"]), year, floors, int(b["tone"]), bbl, "")
	var ring := _ccw(r)
	var c := _centroid(ring)
	if not Geometry2D.is_point_in_polygon(c, ring):
		return
	var best := 0.0
	var u := Vector2.RIGHT
	for i in ring.size():
		var e := ring[(i + 1) % ring.size()] - ring[i]
		if e.length() > best:
			best = e.length(); u = e / best
	var v := Vector2(-u.y, u.x)
	var yaw := atan2(u.y, u.x)
	var area := _area(ring)
	var placed: Array = []   # [centre, radius]
	var curtain := fam in ["glass", "teal", "darkglass"]
	var prewar := year < 1946 and not curtain
	var want: Array = []     # [kind, half size (along u, along v)]
	if prewar and floors >= 5 and _h(bbl + "w") < 0.8:
		want.append(["tank", Vector2(2.1, 2.1)])
		if area > 900.0 and _h(bbl + "w2") < 0.5:
			want.append(["tank", Vector2(2.1, 2.1)])
	if floors >= 7:
		want.append(["machine_room", Vector2(2.5, 2.9)])
	elif floors >= 4:
		want.append(["bulkhead", Vector2(1.9, 2.2)])
	if curtain or (str(b["cls"]) == "office" and floors >= 8 and year >= 1946):
		want.append(["cooling_tower", Vector2(2.8, 1.9)])
	if not prewar or str(b["cls"]) in ["retail", "office", "industrial"]:
		var n_rtu: int = clamp(int(area / 260.0), 1, 5) if (year >= 1946 or str(b["cls"]) != "multifamily") else 0
		for k in n_rtu:
			want.append(["rtu", Vector2(1.8, 1.0)])
	if _h(bbl + "v") < 0.75:
		want.append(["vents", Vector2(1.0, 0.8)])
	if prewar and floors <= 6 and _h(bbl + "a") < 0.5:
		want.append(["ac", Vector2(0.6, 0.5)])
	var tries := 0
	for w in want:
		var hs: Vector2 = w[1]
		for t in 10:
			tries += 1
			var o := Vector2(_h(bbl + str(tries) + "x") - 0.5, _h(bbl + str(tries) + "y") - 0.5) * sqrt(area) * 0.7
			if t == 0 and w[0] in ["tank", "machine_room", "cooling_tower"]:
				o *= 0.3
			var at := c + u * o.x + v * o.y
			var ok := true
			for cx in [-1.0, 1.0]:
				for cy in [-1.0, 1.0]:
					if not Geometry2D.is_point_in_polygon(at + u * hs.x * cx * 1.15 + v * hs.y * cy * 1.15, ring):
						ok = false
			for pl in placed:
				if at.distance_to(pl[0]) < pl[1] + hs.length():
					ok = false
			if ok:
				placed.append([at, hs.length()])
				var turn := PI if _h(bbl + str(tries) + "t") < 0.5 else 0.0
				_add_prop(w[0], g3(at.x, at.y, top), yaw + turn)
				break


# A building the game changed: a job site (prog < 1) or a finished building, on the lot's footprint.
func _dyn_building(mb: MB, it: Dictionary) -> void:
	var bbl := str(it["bbl"])
	var lot: PackedVector2Array = lot_ring.get(bbl, PackedVector2Array())
	if lot.size() < 3:
		return
	var cov: float = clamp(float(it.get("cov", 0.78)), 0.3, 1.0)
	var inset := -sqrt(_area(lot)) * (1.0 - sqrt(cov)) * 0.5
	var off := Geometry2D.offset_polygon(_ccw(lot), inset)
	var ring: PackedVector2Array = off[0] if off.size() > 0 else lot
	var h := float(it["h"])
	if bool(it.get("cons", false)):
		var prog := float(it.get("prog", 0.0))
		var up: float = max(0.3, h * prog)
		# the frame: slabs every floor up to where work has reached, columns at the corners
		var f := 0.0
		while f <= up:
			_volume(mb, ring, f, f + 0.3, "concrete", Color(0.8, 0.8, 0.8), false, false, false)
			f += FLOOR_M
		var c := _centroid(ring)
		for v in ring:
			var d := (c - v).normalized() * 0.6
			_box(mb, site_mat, Vector3(v.x + d.x, 0, v.y + d.y), Vector2(0.6, 0.6), up)
		if not bool(it.get("stopped", false)):
			var mast := up + 18.0
			_box(mb, crane_mat, Vector3(c.x, 0, c.y), Vector2(1.8, 1.8), mast)
			_box(mb, crane_mat, Vector3(c.x + 14.0, mast, c.y), Vector2(40.0, 1.2), 1.4)
	else:
		var fam := _family(str(it["cls"]), int(it.get("year", 2000)), int(it.get("floors", 1)), 0, bbl, "")
		_volume(mb, ring, 0.0, h, fam, _tint(bbl), str(it["cls"]) in ["retail", "office", "mixed"], int(it.get("year", 2000)) < 1940, true)
		if int(it.get("floors", 1)) >= 4:
			var c := _centroid(ring)
			if Geometry2D.is_point_in_polygon(c, ring):
				_box(mb, band_mat, Vector3(c.x, h, c.y), Vector2(3.4, 4.0), 2.9)   # the stair bulkhead (props are not rebuilt per lot)


static func _area(r: PackedVector2Array) -> float:
	var a := 0.0
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		a += p.x * q.y - q.x * p.y
	return abs(a) * 0.5


func _box(mb: MB, mat, at: Vector3, size: Vector2, h: float) -> void:
	# at = (x, y0, payload-y); a box size.x by size.y, h tall
	var x0 := at.x - size.x * 0.5; var x1 := at.x + size.x * 0.5
	var y0 := at.z - size.y * 0.5; var y1 := at.z + size.y * 0.5
	var r := PackedVector2Array([Vector2(x0, y0), Vector2(x1, y0), Vector2(x1, y1), Vector2(x0, y1)])
	for i in 4:
		var p := r[i]; var q := r[(i + 1) % 4]
		var e := q - p
		var n := Vector3(e.y, 0, e.x).normalized()
		mb.quad(mat, g3(p.x, p.y, at.y), g3(q.x, q.y, at.y), g3(q.x, q.y, at.y + h), g3(p.x, p.y, at.y + h), n)
	mb.quad(mat, g3(x0, y0, at.y + h), g3(x1, y0, at.y + h), g3(x1, y1, at.y + h), g3(x0, y1, at.y + h), Vector3.UP)


# ------------------------------------------------------------------ props

func _load_prop(path: String) -> Array:
	# a glTF prop as [[mesh, local transform], ...]
	var out := []
	var scene = load(path)
	if scene == null:
		return out
	var root: Node = scene.instantiate()
	for n in root.find_children("*", "MeshInstance3D", true, false):
		var mi := n as MeshInstance3D
		var x := Transform3D.IDENTITY
		var p: Node = mi
		while p != null and p != root:
			if p is Node3D:
				x = (p as Node3D).transform * x
			p = p.get_parent()
		out.append([mi.mesh, x])
	root.free()
	return out


# The rooftop kit, made in Blender (blender/build_kit.py -> assets/kit/*.glb). The parts carry
# material NAMES; each is swapped here for one shared material, so every copy in the city batches.
func _kit_materials() -> Dictionary:
	var timber := _flat(_lin("5a3c26"), 0.9)
	timber.vertex_color_use_as_albedo = true
	var brick := _std("red_brick_03", 2.5, Color(0.95, 0.85, 0.8))
	return {
		"timber": timber,
		"steel": _flat(Color(0.09, 0.09, 0.1), 0.55, 0.6),
		"brick": brick,
		"coping": _std("concrete_wall_008", 2.0, Color(0.85, 0.83, 0.78)),
		"door": _flat(Color(0.12, 0.17, 0.14), 0.6, 0.3),
		"metal": _flat(Color(0.62, 0.63, 0.63), 0.42, 0.55),
		"louvre": _flat(Color(0.28, 0.29, 0.3), 0.6, 0.4),
		"fan": _flat(Color(0.03, 0.03, 0.035), 0.7),
		"roofing": _flat(Color(0.2, 0.2, 0.21), 0.9),
	}


func _proc_props() -> void:
	var mats := _kit_materials()
	for kind in ["tank", "bulkhead", "machine_room", "rtu", "cooling_tower", "vents"]:
		var parts := _load_prop("res://kit/%s.glb" % kind)
		for part in parts:
			var mesh: Mesh = part[0]
			for s in mesh.get_surface_count():
				var old := mesh.surface_get_material(s)
				var nm := old.resource_name if old else ""
				if mats.has(nm):
					mesh.surface_set_material(s, mats[nm])
		if not parts.is_empty():
			prop_meshes[kind] = parts
	if not prop_meshes.has("tank"):
		push_warning("rooftop kit missing: run blender/build_kit.py")


func _build_props() -> void:
	_proc_props()
	prop_meshes["tree"] = _load_prop("res://props/tree_small_02/tree_small_02.gltf")
	prop_meshes["lamp"] = _load_prop("res://props/street_lamp_01/street_lamp_01.gltf")
	prop_meshes["ac"] = _load_prop("res://props/exterior_aircon_unit/exterior_aircon_unit.gltf")
	for q in P["points"].get("tree", []):
		var k := str(q)
		_add_prop("tree", g3(q[0], q[1], KERB_H), _h(k) * TAU, 0.85 + 0.3 * _h(k + "s"))
	# lamps every 24 m along the kerbs, on the lots' side
	var cents := {}
	for p in P["parcels"]:
		var c := _centroid(lot_ring[str(p["bbl"])])
		var key := Vector2i(floori(c.x / 50.0), floori(c.y / 50.0))
		if not cents.has(key):
			cents[key] = []
		cents[key].append(c)
	for line in P["lines"].get("curb", []):
		var acc := 12.0
		for i in line.size() - 1:
			var a := Vector2(line[i][0], line[i][1])
			var b := Vector2(line[i + 1][0], line[i + 1][1])
			var L := a.distance_to(b)
			if L < 1e-3:
				continue
			var t := (b - a) / L
			var n := Vector2(-t.y, t.x)
			var s := acc
			while s < L:
				var p := a + t * s
				var best := Vector2.INF
				var bd := INF
				var ck := Vector2i(floori(p.x / 50.0), floori(p.y / 50.0))
				for dx in [-1, 0, 1]:
					for dy in [-1, 0, 1]:
						for c in cents.get(ck + Vector2i(dx, dy), []):
							var d: float = (c - p).length_squared()
							if d < bd:
								bd = d; best = c
				var side := n if best == Vector2.INF or (best - p).dot(n) > 0 else -n
				var q := p + side * 0.55
				_add_prop("lamp", g3(q.x, q.y, KERB_H), atan2(side.x, side.y) + PI)
				s += 24.0
			acc = s - L
	for kind in prop_xf:
		var parts: Array = prop_meshes.get(kind, [])
		for cell in prop_xf[kind]:
			var xs: Array = prop_xf[kind][cell]
			var c := Vector3.ZERO
			for x in xs: c += x.origin
			c /= xs.size()
			for part in parts:
				var mm := MultiMesh.new()
				mm.transform_format = MultiMesh.TRANSFORM_3D
				mm.mesh = part[0]
				mm.instance_count = xs.size()
				for i in xs.size():
					var x: Transform3D = xs[i]
					mm.set_instance_transform(i, Transform3D(x.basis, x.origin - c) * part[1])
				var mmi := MultiMeshInstance3D.new()
				mmi.multimesh = mm
				mmi.position = c
				add_child(mmi)
				props.append(mmi)


# ------------------------------------------------------------------ entry points

func build(payload: Dictionary) -> void:
	var t0 := Time.get_ticks_msec()
	P = payload
	_make_materials()
	_build_ground()
	for lm in P.get("landmarks", []):
		landmark_bbls[str(lm["bbl"])] = true
	_build_buildings()
	if not landmark_bbls.is_empty():
		var lmn := preload("res://landmarks.gd").new()
		add_child(lmn)
		lmn.build(self, P["landmarks"])
	_build_props()
	print("WORLD built %s: %d lots, %d volumes, %d chunks, %d prop groups in %d ms" % [
		P["source"]["name"], P["parcels"].size(), P["buildings"].size(), chunks.size(), props.size(), Time.get_ticks_msec() - t0])


# items: [{bbl, cls, h, floors, year, cons, prog, stopped, cov}] -- every lot the game has changed
func set_dyn(items: Array) -> void:
	var old := dyn
	dyn = {}
	for it in items:
		dyn[str(it["bbl"])] = it
	var touched := {}
	for bbl in old:
		if not dyn.has(bbl) or JSON.stringify(old[bbl]) != JSON.stringify(dyn[bbl]):
			touched[cell_of_bbl.get(bbl, "")] = true
	for bbl in dyn:
		if not old.has(bbl):
			touched[cell_of_bbl.get(bbl, "")] = true
	for key in touched:
		if key != "":
			_build_cell(key)


func set_night(v: float) -> void:
	for k in wall_mats:
		wall_mats[k].set_shader_parameter("night", v)
