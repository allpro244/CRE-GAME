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
var lm_parts: Node3D = null   # a landmarks.gd kept to draw a player's landmark form (parts_into)
var dyn: Dictionary = {}        # bbl -> dyn item (replaces the payload's volumes on that lot)
var lot_ring: Dictionary = {}   # bbl -> PackedVector2Array (payload frame)
var wall_mats: Dictionary = {}
var trim_mat: ShaderMaterial
var roof_mat: ShaderMaterial
var site_mat: ShaderMaterial
var cell_boxes := {}
var eye_boxes: Array = []   # [footprint, y_lo, y_hi]: awnings and canopies the camera must not sit in or under (eye_outside)
var prop_meshes: Dictionary = {}
var prop_xf: Dictionary = {}    # kind -> {cell -> [Transform3D]}
var streets                     # streets.gd: ground and street furniture


static func g3(x: float, y: float, h: float) -> Vector3:
	return Vector3(x, h, -y)


# ------------------------------------------------------------------ materials

static func _tex(name: String) -> Dictionary:
	return {
		"diff": load("res://tex/%s_diff.jpg" % name),
		"nor": load("res://tex/%s_nor.jpg" % name),
		"arm": load("res://tex/%s_arm.jpg" % name),
	}


# A plain material of the town, in the kit's shader (kit.gdshader): a photo of stone or wood laid from all three sides with its
# relief, or one flat colour. (Godot's own plain material knows nothing of the light in the streets: city_light.gd. This one shades
# as that did, and shows a model's leaves and panels from both sides where the model says so.)
static var _plain := _like_kit("diffuse_burley")
static var _plain_both := _like_kit("diffuse_burley, cull_disabled")
static func _like_kit(way: String, more := "") -> Shader:
	var s := Shader.new()
	s.resource_name = "kit.gdshader"
	s.code = preload("res://kit.gdshader").code.replace("shader_type spatial;", "shader_type spatial;\nrender_mode " + way + ";\n#define PLAIN" + more)
	return s


static func _std(name: String, scale_m: float, tint := Color.WHITE, rough := -1.0) -> ShaderMaterial:
	var t := _tex(name)
	var m := _flat(tint, rough if rough >= 0.0 else 1.0)
	m.set_shader_parameter("textured", true)
	m.set_shader_parameter("relief", true)
	m.set_shader_parameter("diff", t["diff"])
	m.set_shader_parameter("nor", t["nor"])
	m.set_shader_parameter("scale_m", scale_m)
	m.set_shader_parameter("photo_tint", PhotoLook.stone(name, tint))
	return m


static func _flat(col: Color, rough: float, metal := 0.0, painted := false, both := false) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = _plain_both if both else _plain
	m.set_shader_parameter("tint", col)
	m.set_shader_parameter("rough", rough)
	m.set_shader_parameter("metal", metal)
	m.set_shader_parameter("vcol", painted)      # each corner brings its own colour
	m.set_shader_parameter("snowy", false)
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
	trim_mat = _std("concrete_wall_008", 3.0, Color(0.9, 0.88, 0.84))
	roof_mat = _std("concrete_floor_02", 4.0, Color(0.85, 0.84, 0.82))
	roof_mat.set_shader_parameter("snowy", true)
	site_mat = _flat(Color(0.62, 0.62, 0.6), 0.9)
	await _building_materials()


# ------------------------------------------------------------------ mesh helpers

class MB:
	var desk_finish := {}
	var desk_trim := Color.TRANSPARENT
	var desk_style := {}   # the street front, frames and roof metal the player chose (facades.gd)
	var custom_depth := false
	# triangles grouped by material; winding fixed from the intended normal
	var surf := {}   # material (or [material, tile] when tiled) -> {v, n, uv, uv2, c}
	# tile > 0: triangles are grouped by the square of this size their first corner is in, and
	# commit_tiles() gives a mesh a square, so the renderer skips the squares out of view (the
	# streets' ground was one mesh for the whole city, drawn whole every frame)
	var tile := 0.0
	var _cur := {}
	# A city cell's mouldings and bars (_relief, _bar) are plain boxes: a million of them at the Great City, which as
	# corners of their own were 1.1 GB of the 1.3 GB of building meshes. While `batch` is on they are kept here as
	# MultiMesh instances of one shared unit shape (world.gd _boxes): 64 bytes a box in place of ~900, same pixels.
	enum {BOX, COURSE, BAR}
	var batch := false
	# (each kind twice: the boxes that stick out less than THIN, then the deeper ones; see world.gd step_thin_shadows)
	const THIN := 0.28
	var boxes := [PackedFloat32Array(), PackedFloat32Array(), PackedFloat32Array(), PackedFloat32Array(), PackedFloat32Array(), PackedFloat32Array()]

	func box(kind: int, x: Vector3, y: Vector3, z: Vector3, o: Vector3, col: Color) -> void:
		var b: PackedFloat32Array = boxes[kind if z.length_squared() < THIN*THIN else kind+3]
		b.push_back(x.x); b.push_back(y.x); b.push_back(z.x); b.push_back(o.x)
		b.push_back(x.y); b.push_back(y.y); b.push_back(z.y); b.push_back(o.y)
		b.push_back(x.z); b.push_back(y.z); b.push_back(z.z); b.push_back(o.z)
		# a mesh keeps its colours in 8 bits, cut down and held to 1: the same shades here
		b.push_back(floorf(clampf(col.r*255.0,0.0,255.0))/255.0); b.push_back(floorf(clampf(col.g*255.0,0.0,255.0))/255.0)
		b.push_back(floorf(clampf(col.b*255.0,0.0,255.0))/255.0); b.push_back(floorf(clampf(col.a*255.0,0.0,255.0))/255.0)

	func _s(mat) -> Dictionary:
		if not surf.has(mat):
			surf[mat] = {"idx": PackedInt32Array(), "v": PackedVector3Array(), "n": PackedVector3Array(), "uv": PackedVector2Array(), "uv2": PackedVector2Array(), "c": PackedColorArray(), "c0": PackedFloat32Array(), "c1": PackedFloat32Array()}
		return surf[mat]

	func _sp(mat, p: Vector3) -> Dictionary:
		if tile <= 0.0:
			return _s(mat)
		return _s([mat, Vector2i(floori(p.x / tile), floori(p.z / tile))])

	func commit_tiles() -> Array:
		var by := {}
		for key in surf:
			var t: Vector2i = key[1] if key is Array else Vector2i.ZERO
			if not by.has(t):
				by[t] = MB.new()
			by[t].surf[key[0] if key is Array else key] = surf[key]
		var out := []
		for t in by:
			out.append(by[t].commit())
		return out

	# the same squares, each moved to its own centre: [mesh, centre]. For meshes given a draw distance
	# (visibility_range_*), so the distance is measured to the square, not the city's origin.
	func commit_tiles_centred() -> Array:
		var out := []
		for t in _tile_keys():
			var c := Vector3((t.x + 0.5) * tile, 0.0, (t.y + 0.5) * tile)
			var one := MB.new()
			for key in surf:
				if key is Array and key[1] == t:
					var src: Dictionary = surf[key]
					var d := src.duplicate()
					var v: PackedVector3Array = src["v"].duplicate()
					for i in v.size():
						v[i] -= c
					d["v"] = v
					one.surf[key[0]] = d
			out.append([one.commit(), c])
		return out

	func _tile_keys() -> Array:
		var ks := {}
		for key in surf:
			if key is Array:
				ks[key[1]] = true
		return ks.keys()

	# a wall quad: also carries the building's family, ground floor, door, seed (c0) and trim, wear (c1)
	func wquad(mat, a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, uv: Array, uv2: Vector2, col: Color, c0: Color, c1: Color) -> void:
		quad(mat, a, b, c, d, n, uv, uv2, col)
		var s := _cur
		var a0: PackedFloat32Array = s["c0"]
		var a1: PackedFloat32Array = s["c1"]
		for i in 4:
			a0.push_back(c0.r); a0.push_back(c0.g); a0.push_back(c0.b); a0.push_back(c0.a)
			a1.push_back(c1.r); a1.push_back(c1.g); a1.push_back(c1.b); a1.push_back(c1.a)

	func tri(mat, a: Vector3, b: Vector3, c: Vector3, n: Vector3, ua := Vector2.ZERO, ub := Vector2.ZERO, uc := Vector2.ZERO, uv2 := Vector2.ZERO, col := Color.WHITE, uv2b = null, uv2c = null) -> void:
		var s := _sp(mat, a)
		# Godot's front faces wind clockwise: the cross product points away from the viewer
		if (b - a).cross(c - a).dot(n) > 0.0:
			var t := b; b = c; c = t
			var tu := ub; ub = uc; uc = tu
			var t2 = uv2b; uv2b = uv2c; uv2c = t2
		# push_back, not append_array([...]): no temporary Array per triangle (a third of build time)
		var v: PackedVector3Array = s["v"]
		var vn: PackedVector3Array = s["n"]
		var vu: PackedVector2Array = s["uv"]
		var vu2: PackedVector2Array = s["uv2"]
		var vc: PackedColorArray = s["c"]
		var idx: PackedInt32Array = s["idx"]
		var first := v.size()
		idx.push_back(first); idx.push_back(first+1); idx.push_back(first+2)
		v.push_back(a); v.push_back(b); v.push_back(c)
		vn.push_back(n); vn.push_back(n); vn.push_back(n)
		vu.push_back(ua); vu.push_back(ub); vu.push_back(uc)
		vu2.push_back(uv2); vu2.push_back(uv2 if uv2b==null else uv2b); vu2.push_back(uv2 if uv2c==null else uv2c)
		vc.push_back(col); vc.push_back(col); vc.push_back(col)

	# a quad as two triangles: the winding is checked once for both (they share the plane), and
	# reuse both diagonal vertices in every sun cascade, depth and colour pass. Keep
	# vertices private to each face so material seams and hard normals remain exact.
	func quad(mat, a: Vector3, b: Vector3, c: Vector3, d: Vector3, n: Vector3, uv := [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO], uv2 := Vector2.ZERO, col := Color.WHITE) -> void:
		var s := _sp(mat, a)
		_cur = s
		var v: PackedVector3Array = s["v"]
		var vn: PackedVector3Array = s["n"]
		var vu: PackedVector2Array = s["uv"]
		var vu2: PackedVector2Array = s["uv2"]
		var vc: PackedColorArray = s["c"]
		var ua: Vector2 = uv[0]; var ub: Vector2 = uv[1]; var uc: Vector2 = uv[2]; var ud: Vector2 = uv[3]
		var idx: PackedInt32Array = s["idx"]
		var first := v.size()
		v.push_back(a); v.push_back(b); v.push_back(c); v.push_back(d)
		vu.push_back(ua); vu.push_back(ub); vu.push_back(uc); vu.push_back(ud)
		if (b - a).cross(c - a).dot(n) > 0.0:
			idx.push_back(first); idx.push_back(first+2); idx.push_back(first+1)
			idx.push_back(first); idx.push_back(first+3); idx.push_back(first+2)
		else:
			idx.push_back(first); idx.push_back(first+1); idx.push_back(first+2)
			idx.push_back(first); idx.push_back(first+2); idx.push_back(first+3)
		for k in 4:
			vn.push_back(n); vu2.push_back(uv2); vc.push_back(col)

	# Match the shaft at the bottom of the last wall quad. Interpolation
	# then brings in the roof tilt gradually, preserving each bay's azimuth.
	func shoulder_normals(y: float) -> void:
		var normals: PackedVector3Array = _cur["n"]
		var uv: PackedVector2Array = _cur["uv"]
		for i in range(normals.size()-4,normals.size()):
			if is_equal_approx(uv[i].y,y):
				var n := normals[i]
				normals[i] = Vector3(n.x,0,n.z).normalized()

	# Only smooth the four-segment curve created by _cornered. Leave
	# the long panes planar and preserve the creases of faceted walls.
	func curve_normals(left: Vector3, right: Vector3) -> void:
		var normals: PackedVector3Array = _cur["n"]
		var uv: PackedVector2Array = _cur["uv"]
		for idx in range(normals.size()-4,normals.size()):
			normals[idx] = left if uv[idx].x==0.0 else right

	func commit() -> ArrayMesh:
		var m := ArrayMesh.new()
		for mat in surf:
			var s: Dictionary = surf[mat]
			if s["v"].is_empty():
				continue
			var arr := []
			arr.resize(Mesh.ARRAY_MAX)
			arr[Mesh.ARRAY_INDEX] = s["idx"]
			arr[Mesh.ARRAY_VERTEX] = s["v"]
			arr[Mesh.ARRAY_NORMAL] = s["n"]
			# "uv": how many texture coordinates the material reads (0, 1 or, unsaid, both). Eight bytes a corner each.
			var uvs: int = mat.get_meta("uv", 2) if mat is Material else 2
			if uvs > 0: arr[Mesh.ARRAY_TEX_UV] = s["uv"]
			if uvs > 1 or s.has("keep_uv2"): arr[Mesh.ARRAY_TEX_UV2] = s["uv2"]
			arr[Mesh.ARRAY_COLOR] = s["c"]
			var fmt := 0
			var corners: PackedVector3Array = s["v"]
			var looks: PackedFloat32Array = s["c0"]
			if looks.size() == corners.size() * 4:
				arr[Mesh.ARRAY_CUSTOM0] = s["c0"]
				arr[Mesh.ARRAY_CUSTOM1] = s["c1"]
				fmt = (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT) | (Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM1_SHIFT)
			m.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr, [], {}, fmt)
			m.surface_set_material(m.get_surface_count() - 1, mat)
		return m


# (for streets.gd, on whatever thread: a node says what its script is on its own thread only)
static func mesh_builder() -> MB:
	return MB.new()


static func _ring2(flat_or_pairs) -> PackedVector2Array:
	var r := PackedVector2Array()
	var n: int = flat_or_pairs.size()
	if n > 0 and flat_or_pairs[0] is Array:
		for q in flat_or_pairs:
			r.append(Vector2(q[0], q[1]))
	else:
		for i in range(0, n - 1, 2):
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

# pick: which material a piece has, where they are not all `mat`
func _ground(mb: MB, kind: String, mat, z: float, z1 = null, wall = null, pick := Callable()) -> void:
	var top: float = z if z1 == null else z1
	for poly in P["ground"].get(kind, []):
		if pick.is_valid(): mat = pick.call(poly)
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
	# streets.gd (step 3) draws the ground, kerbs, markings, water and waterfront
	streets = preload("res://streets.gd").new()
	streets.begin(self)
	streets.index_ground()
	streets.ground_materials()
	await streets.lay_ground()
	add_child(streets)
	streets.stand_ground()


# ------------------------------------------------------------------ buildings

static func _h(s: String) -> float:
	# String.hash is djb2-like: two strings differing only in their last character (neighbouring
	# lots' bbls, unit 3 and unit 4) hash a few counts apart, so every roll came out the same for a
	# row of neighbours. An integer finaliser (Wang/Murmur-style) spreads them.
	var h := s.hash() & 0xffffffff
	h = (((h >> 16) ^ h) * 0x45d9f3b) & 0xffffffff
	h = (((h >> 16) ^ h) * 0x45d9f3b) & 0xffffffff
	h = (h >> 16) ^ h
	return float(h % 10000) / 10000.0


# Families: the pattern book is godot/facades.gd (the old renderer's familyFor, ported, and one
# row of numbers per family for walls.gdshader). Every wall in the city uses ONE material.
const FAC := preload("res://facades.gd")
const ROOFS := ["3b3b3d", "7a756c", "a9aaa8", "57534d", "8c8a86", "c9c7c2", "4a4c4e"]
const AWNINGS := ["2f5a3c", "7a1f24", "1f2f55", "222222", "b8862b", "a33a2a", "3d6b6b", "5a2f4a", "c8c0a8"]
const CORNICE_PAINT := ["2f3a33", "3a302a", "8a8478", "c9c0ad", "4a4f55", "5a3a2a"]
const ZUV := [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO]
enum { G_NONE, G_SHOP, G_LOBBY, G_DOOR, G_LOADING }

var wall_mat: ShaderMaterial        # every wall: family, ground floor and door ride on the vertices
var fam_id: Dictionary = {}         # family -> row in the shader's tables
var style_info: Dictionary = {}     # family -> {pal, trim, para, corn, awn, curtain, bay, kind, fh}
var roofs_mat: ShaderMaterial       # every flat roof: finish and tone by vertex (roofs.gdshader)
var cornice_mat: ShaderMaterial     # carved cornice members: dentils, modillions, brackets (trim.gdshader)
# A model's own plain colour in that same shader. What shines through, glows or brings a photo of its own stays as it is.
static var _own_mats := {}
const STONES := ["Cast stone", "Weathered cast stone", "Stone", "Indiana", "Limestone", "Honed limestone", "Precast", "Warm pale precast", "Lime aggregate",
	"Weathered architectural concrete", "Glazed terra cotta", "PW_cast", "PW_cement", "PW_pearl", "Carving", "Dentils"]      # as Blender names them
static func _own(m: Material) -> Material:
	var s := m as StandardMaterial3D
	if s == null or s.albedo_texture or s.emission_enabled or s.transparency != BaseMaterial3D.TRANSPARENCY_DISABLED: return m
	var both := s.cull_mode == BaseMaterial3D.CULL_DISABLED
	var stone: bool = s.resource_name in STONES
	var key := [s.albedo_color, s.roughness, s.metallic, s.vertex_color_use_as_albedo, both, stone]
	if not _own_mats.has(key):
		var own := _flat(s.albedo_color, s.roughness, s.metallic, s.vertex_color_use_as_albedo, both)
		if stone and s.vertex_color_use_as_albedo: own.set_shader_parameter("stone", true)
		elif stone: own.set_shader_parameter("photo_tint", PhotoLook.plain_stone(s.albedo_color))
		_own_mats[key] = own
	return _own_mats[key]


var band_mat: ShaderMaterial    # cornices, courses, coping: per-building colour by vertex
var awning_mat: ShaderMaterial
var lamp_mat: StandardMaterial3D   # downlights in arcade ceilings
var bidx: Dictionary = {}           # 30 m cell -> [[ring, base, top, bbl, bbox]] for party-wall tests


static func _lin(hex: String) -> Color:
	return Color.html(hex).srgb_to_linear()


func _building_materials() -> void:
	var t0 := Time.get_ticks_msec()
	# walls.gdshader reads city_wet: register the weather globals if nobody has yet (the shared guard)
	if not Engine.has_meta("city_globals"):
		Engine.set_meta("city_globals", true)
		for gname in ["city_wet", "city_snow"]:
			RenderingServer.global_shader_parameter_add(gname, RenderingServer.GLOBAL_VAR_TYPE_FLOAT, 0.0)
	var B := FAC.build_material()
	wall_mat = B["mat"]
	fam_id = B["id"]
	style_info = B["info"]
	await breathe("materials")
	# landmarks.gd lofts skins with a wall material and no per-vertex family: one fixed copy a family
	for name in fam_id:
		var m: ShaderMaterial = wall_mat.duplicate()
		m.set_shader_parameter("fam_fixed", fam_id[name])
		wall_mats[name] = m
	band_mat = _std("concrete_wall_008", 3.0)
	band_mat.set_shader_parameter("vcol", true)
	ceramic = _flat(Color.WHITE,0.32,0.0,true)
	pier_metal = _flat(Color.WHITE,0.36,0.56,true)
	cornice_mat = ShaderMaterial.new()
	cornice_mat.shader = load("res://trim.gdshader")
	cornice_mat.set_shader_parameter("tex_diff", load("res://tex/concrete_wall_008_diff.jpg"))
	roofs_mat = ShaderMaterial.new()
	roofs_mat.shader = load("res://roofs.gdshader")
	lamp_mat = StandardMaterial3D.new()
	lamp_mat.albedo_color = Color(1.0, 0.95, 0.85)
	lamp_mat.roughness = 0.3
	lamp_mat.emission_enabled = true
	lamp_mat.emission = Color(1.0, 0.85, 0.62)
	lamp_mat.emission_energy_multiplier = 2.5
	awning_mat = ShaderMaterial.new()
	awning_mat.shader = load("res://awning.gdshader")
	# world triplanar and plain colours read no texture coordinates; carved trim and canvas read one (MB.commit)
	for m in [band_mat, ceramic, pier_metal, lamp_mat]: m.set_meta("uv", 0)
	for m in [cornice_mat, awning_mat]: m.set_meta("uv", 1)
	print("WALLS %d families, materials in %d ms" % [fam_id.size(), Time.get_ticks_msec() - t0])


# Stable per lot, including all volumes of a stepped building. Reuse the
# catalog's palette names rather than maintaining a second list of suffixes.
var _alternates := {}
var _pools := {}
const SPECIALISTS := FAC.SPECIALISTS

static func _family_levels(floors: int, height: float) -> int:
	# A tall shop floor is still one occupied storey. A short wing of a
	# stepped building follows the complete envelope.
	var levels := maxi(1,roundi(height/FLOOR_M)) if height>0 else floors
	if floors>0 and absi(floors-levels)<=1: levels=floors
	return levels

func _family(cls: String, year: int, floors: int, _tone: int, bbl: String, deco: String, height := -1.0) -> String:
	if deco != "":
		return FAC.DEFAULT_FAMILY
	if _alternates.is_empty():
		for key in FAC.FAMS:
			if "#" in key:
				_alternates[key.get_slice("#",0)] = key
	var levels := _family_levels(floors,height)
	var cohort := "%s/%d/%d" % [cls,year,levels]
	if not _pools.has(cohort):
		var choices := []
		var best := INF
		for key in FAC.FIT:
			var rule: Array = FAC.FIT[key]
			if cls not in rule[6] or key in SPECIALISTS: continue
			# The horizontal brows carry a period storefront. Keep the
			# coastal hotel version a manual choice outside retail stock.
			if key=="streamline" and cls!="retail": continue
			var distance := maxi(0,maxi(rule[0]-levels,levels-rule[3]))
			var gap := maxi(0,maxi(rule[4]-year,year-rule[5]))
			var cost := distance*10000 + ceili(maxi(0,gap-8)/15.0)
			if cost>best: continue
			if cost<best: choices.clear()
			best=cost
			for j in (4 if levels>=rule[1] and levels<=rule[2] else 1):
				choices.append(key)
		_pools[cohort]=choices
	var pool: Array = _pools[cohort]
	if pool.is_empty(): return FAC.DEFAULT_FAMILY
	# Cadastral neighbours share a block offset. Advance by different
	# fractions for structure and paint so the two never alternate in lockstep.
	var front := _h(bbl+":front")
	var paint := _h(bbl+":palette")
	if bbl.length()==10 and bbl.is_valid_int():
		var lot := int(bbl.right(4))
		front=fposmod(_h(bbl.left(6)+":front")+lot*0.381966,1.0)
		paint=fposmod(_h(bbl.left(6)+":supplier")+lot*0.438,1.0)
	var family: String = pool[floori(front*pool.size())]
	return _alternates.get(family,family) if paint<0.5 else family


# Only the city's initial stock has a neighbourhood. Build Desk previews and
# deliveries still share _family with streetFacade. Never consult this index
# when resolving a player's project, even on a redeveloped lot.
var _block_families := {}
var _offset_lifts := {}

func _stock_family(cls: String, year: int, floors: int, tone: int, bbl: String, deco: String, height: float) -> String:
	if deco=="" and _block_families.has(bbl): return _block_families[bbl]
	return _family(cls,year,floors,tone,bbl,deco,height)


# Estimate frontage on the principal ground volume, not across the setback
# or along a common property line. The face nearest a free edge wins. On
# corners prefer the longer display front within the same setback band.
static func _stock_front(r: PackedVector2Array, lot: PackedVector2Array, sides: Dictionary) -> float:
	var width := 0.0
	var best := INF
	for i in lot.size():
		var a := lot[i-1]; var b := lot[i]
		if sides.has(Vector4(b.x,b.y,a.x,a.y)): continue
		var dir := (b-a).normalized()
		for j in r.size():
			var edge := r[j]-r[j-1]
			var length := edge.length()
			if length<3.6 or edge.dot(dir)<length*0.94: continue
			var mid := (r[j]+r[j-1])*0.5
			var setback := floorf(mid.distance_to(Geometry2D.get_closest_point_to_segment(mid,a,b)))
			if setback<best or (setback==best and length>width):
				best=setback
				width=length
	return width


static func _front_penalty(key: String, width: float, use: String) -> int:
	if width<=0: return 0
	# Row houses, grouped podium bays and loading aprons have different
	# scales. For other walls avoid compressing a pattern below three bays.
	match key:
		"federal","italianate": return 2 if width>12.0 else 0
		# A commercial Queen Anne block has continuous shops below the
		# oriel, without the residential stoop or single-house rhythm.
		"queenanne": return 2 if use!="retail" and width>12.0 else 0
		"podium": return 2 if width<15.75 else 0
		"distribution","ind4","flex": return 2 if width<13.8 else 0
		"prism": return 2 if width<10.0 else 0
	return 1 if width<2.5*float(FAC.FAMS[key].get("bay",FAC.BASE.bay)) else 0


# A shared view does not require a shared parcel edge. Index comparable
# roof heights locally, separately for towers and mid-rise office stock.
func _height_neighbors(ground: Dictionary, minimum: float) -> Dictionary:
	const REACH := 58.0
	var cells := {}
	var found := {}
	for id in ground:
		var h := _top_of(ground[id].volume)
		if h<minimum: continue
		var center := _centroid(ground[id].ring)
		var cell := Vector2i((center/REACH).floor())
		found[id]=[]
		for dx in range(-1,2):
			for dy in range(-1,2):
				for other in cells.get(cell+Vector2i(dx,dy),[]):
					if absf(h-other[2])>3.0*FLOOR_M: continue
					if center.distance_squared_to(other[1])>REACH*REACH: continue
					found[id].append(other[0])
					found[other[0]].append(id)
		if not cells.has(cell): cells[cell]=[]
		cells[cell].append([id,center,h])
	return found


# At map scale an uninterrupted curtain wall and a dark strip-window
# slab can share the same outline and rhythm, even with different finishes.
static func _glass_front(key: String) -> bool:
	return key in ["avenue","madison","parksouth","exchange","harbor","prism","veil"]

static func _stock_cost(key: String, width: float, b: Dictionary, nearby: Array, towers: Array, glazed: int, keep_form := false) -> int:
	var fit := _front_penalty(key,width,b.cls)
	var priority := towers.size()+1
	var local := fit*3+nearby.count(key)
	# The pool admits a few transition years. Prefer a contemporary
	# design when one fits just as well. Break up runs of glass without
	# eliminating pairs or changing the player's available choices.
	if keep_form: return local*priority+towers.count(key)
	var era: Array = FAC.FIT[key]
	var outside := int(b.floors>=10 and (b.year<era[4] or b.year>era[5]))
	var run := int(glazed>=2 and _glass_front(key))
	return ((local*2+outside)*2+run)*priority+towers.count(key)


# Address repeats across a side street or a partial lot line after the
# party-wall pass. Keep a single example of each pattern where possible.
# Only resolve a collision, never reroll a whole city's office inventory.
func _office_neighbors(offices: Dictionary, adjacent: Dictionary, sides: Dictionary) -> void:
	var peers := _height_neighbors(offices,0.0)
	var fronts := {}
	var ids := offices.keys()
	ids.sort()
	for id in ids:
		if peers[id].is_empty(): continue
		var b: Dictionary = offices[id].volume
		fronts[id]=_stock_family(b.cls,b.year,b.floors,b.tone,id,"",_top_of(b))
	for id in fronts:
		var key: String = fronts[id].get_slice("#",0)
		var used := {}
		for other in peers[id]:
			used[fronts[other].get_slice("#",0)]=true
		if not used.has(key): continue
		for other in adjacent[id]:
			if _block_families.has(other): used[_block_families[other].get_slice("#",0)]=true
		var b: Dictionary = offices[id].volume
		var levels := _family_levels(b.floors,_top_of(b))
		var pool: Array = _pools.get("office/%d/%d" % [b.year,levels],[])
		if key not in pool: continue
		var width := _stock_front(_ccw(offices[id].ring),_ccw(lot_ring[id]),sides)
		if width<=0.0: continue
		# Deep piers and canted bays need a straight run. Keep these out
		# of Automatic, which also serves old saves with no explicit key.
		var choices := []
		for option in ["civic","oriel"]:
			var fit: Array = FAC.FIT[option]
			if used.has(option) or b.year<fit[4] or b.year>fit[5] or levels<fit[0] or levels>fit[3]: continue
			if width>=FAC.FAMS[option].bay*(3 if option=="civic" else 2): choices.append(option)
		if choices.is_empty():
			for option in pool:
				var fit: Array = FAC.FIT[option]
				if used.has(option) or b.year<fit[4] or b.year>fit[5]: continue
				if _front_penalty(option,width,b.cls)==0: choices.append(option)
		if choices.is_empty(): continue
		var pick: String = choices[floori(_h(id+":office")*choices.size())]
		fronts[id]=_alternates.get(pick,pick) if "#" in fronts[id] else pick
		_block_families[id]=fronts[id]


func _plan_block_families() -> void:
	_block_families.clear()
	_offset_lifts.clear()
	var sides := {}
	var adjacent := {}
	var reserved := {}
	for p in P.get("parcels",[]):
		var id := str(p.bbl)
		var lot: PackedVector2Array = lot_ring.get(id,PackedVector2Array())
		if id=="" or lot.size()<3: continue
		# Opposite traversals of a complete survey edge. Corner contact,
		# consecutive lot numbers and buildings across a road don't count.
		lot=_ccw(lot)
		adjacent[id]=[]
		for i in lot.size():
			var a := lot[i-1]; var b := lot[i]
			if a.distance_squared_to(b)<4: continue
			var other: String = sides.get(Vector4(b.x,b.y,a.x,a.y),"")
			if other!="" and other!=id:
				adjacent[id].append(other)
				adjacent[other].append(id)
			sides[Vector4(a.x,a.y,b.x,b.y)]=id
		if p.get("product","")!="" or p.has("design") or p.has("signature"):
			reserved[id]=true
	var offices := {}
	var ground := {}
	for b in P.get("buildings",[]):
		var id := str(b.bbl)
		if reserved.has(id) or not adjacent.has(id) or b.deco!="" or b.base>0.5: continue
		var midrise: bool = b.cls=="office" and b.floors>=4 and _top_of(b)<45.0
		if not midrise and adjacent[id].is_empty() and _top_of(b)<45.0: continue
		var ring := _ring2(b.get("was",b.ring))      # (its look goes by the outline its plan gave it)
		if ring.size()<3: continue
		if midrise:
			if not offices.has(id) or _area(offices[id].ring)<_area(ring): offices[id]={"volume":b,"ring":ring}
			if adjacent[id].is_empty(): continue
		if ground.has(id) and _area(ground[id].ring)>=_area(ring): continue
		ground[id]={"volume":b,"ring":ring}
	var skyline := _height_neighbors(ground,45.0)
	for id in ground:
		if adjacent[id].is_empty() and skyline[id].is_empty(): continue
		var b: Dictionary = ground[id].volume
		_block_families[id]=_family(b.cls,b.year,b.floors,b.tone,id,"",_top_of(b))
	# Resolve both sides against their actual neighbours, including those
	# yet to be visited. A fixed order makes cell loading and rebuilding inert.
	var ids := ground.keys()
	ids.sort()
	for id in ids:
		var nearby := []
		for other in adjacent[id]:
			if _block_families.has(other): nearby.append(_block_families[other].get_slice("#",0))
		var towers := []
		for other in skyline.get(id,[]):
			towers.append(_block_families[other].get_slice("#",0))
		if nearby.is_empty() and towers.is_empty(): continue
		var b: Dictionary = ground[id].volume
		var levels := _family_levels(b.floors,_top_of(b))
		var pool: Array = _pools.get("%s/%d/%d" % [b.cls,b.year,levels],[])
		var current: String = _block_families[id]
		var key := current.get_slice("#",0)
		if key not in pool or pool.front()==pool.back(): continue
		var width := _stock_front(_ccw(ground[id].ring),_ccw(lot_ring[id]),sides)
		# Prefer a physically suitable frontage and avoid shared-edge
		# repetitions first. Skyline variation only breaks ties.
		var glazed := 0
		if b.floors>=10:
			for other in adjacent[id]:
				if not _block_families.has(other): continue
				if absf(_top_of(ground[other].volume)-_top_of(b))>3.0*FLOOR_M: continue
				if _glass_front(_block_families[other].get_slice("#",0)): glazed+=1
		# At tower scale a family can define a folded or inclined roof.
		# Keep its transition years. The ground volume alone cannot tell
		# us whether the upper plate fits a raked lid.
		var keep_form := _top_of(b)>=60.0 and key in ["facet","sculpted","exchange","harbor","fluted","avenue","veil"]
		var best := _stock_cost(key,width,b,nearby,towers,glazed,keep_form)
		if best==0: continue
		# Reselect strictly inside the original use / era / height cohort,
		# preserving its weighting and the lot's existing paint choice.
		var choices := []
		for option in pool:
			var cost := _stock_cost(option,width,b,nearby,towers,glazed,keep_form)
			if cost<best:
				best=cost
				choices.clear()
			if cost==best: choices.append(option)
		if key in choices: continue
		var pick: String = choices[floori(_h(id+":frontage")*choices.size())]
		_block_families[id]=_alternates.get(pick,pick) if "#" in current else pick

	_office_neighbors(offices,adjacent,sides)

	# A group of narrow offices with equal-height perimeter screens
	# still looks like one long box. Give one precast shaft in a group
	# an offset mechanical floor. The roof fitter checks every edge.
	for id in ids:
		if skyline.get(id,[]).is_empty(): continue
		if _block_families[id].get_slice("#",0)!="breuer": continue
		var b: Dictionary = ground[id].volume
		if b.cls!="office" or b.height>=65.0 or b.floors<10 or b.floors>18: continue
		if b.height!=_top_of(b) or _area(ground[id].ring)>540: continue
		var clear := true
		for neighbor in skyline[id]:
			if _offset_lifts.has(neighbor):
				clear=false
				break
		if clear: _offset_lifts[id]=true


# Four per-building random numbers (r, g, b, a); _volume turns them into colours from the family's palette.
func _tint(bbl: String) -> Color:
	return Color(_h(bbl + "t"), _h(bbl + "u"), _h(bbl + "v"), _h(bbl + "s"))


# The ground floor a building gets on its door wall (low 4 bits) and its other street walls (high bits),
# from its class, height and age: shopfronts on retail and mixed streets, a lobby under offices,
# hotels and apartment towers, a front door on walk-ups and row houses, loading doors on industry.
func _ground_kind(cls: String, floors: int, year: int, bbl: String) -> int:
	var r := _h(bbl + "g")
	match cls:
		"retail":
			return G_SHOP | (G_SHOP << 4)
		"mixed":
			return G_LOBBY | (G_SHOP << 4) if floors >= 7 else G_SHOP | (G_SHOP << 4)
		"hotel":
			return G_LOBBY | (G_SHOP << 4)
		"office":
			if floors >= 6 or year >= 1946:
				return G_LOBBY | ((G_SHOP if year < 1965 and r < 0.6 else G_LOBBY) << 4)
			return G_SHOP | (G_SHOP << 4)
		"industrial":
			return G_LOADING | (G_LOADING << 4) if r < 0.75 else G_DOOR | (G_LOADING << 4)
	# apartments
	if floors >= 7:
		return G_LOBBY | ((G_SHOP if r < 0.45 else G_NONE) << 4)
	if floors >= 3 and r < 0.38:
		return G_SHOP | (G_SHOP << 4)
	return G_DOOR | (G_NONE << 4)


func _bidx_build() -> void:
	for bi in P["buildings"].size():
		var b: Dictionary = P["buildings"][bi]
		b["_i"] = bi
		var r: PackedVector2Array = b["r2"] if b.has("r2") else _ring2(b["ring"])
		var lo := Vector2(INF, INF)
		var hi := Vector2(-INF, -INF)
		for v in r:
			lo = Vector2(min(lo.x, v.x), min(lo.y, v.y))
			hi = Vector2(max(hi.x, v.x), max(hi.y, v.y))
		var e := [r, float(b["base"]), float(b["height"]), str(b["bbl"]), Rect2(lo, hi - lo).grow(0.01), bi]
		if not vols_of_bbl.has(e[3]):
			vols_of_bbl[e[3]] = []
		vols_of_bbl[e[3]].append(e)
		for cx in range(floori(lo.x / 30.0), floori(hi.x / 30.0) + 1):
			for cy in range(floori(lo.y / 30.0), floori(hi.y / 30.0) + 1):
				var k := Vector2i(cx, cy)
				if not bidx.has(k):
					bidx[k] = []
				bidx[k].append(e)
	bidx[Vector2i(1 << 20, 0)] = []   # built, even for an empty city


# How high the neighbours stand against wall p->q (CCW ring): 0 if any part of it looks onto open air.
var cover_skip := ""   # a lot whose own volumes do not count as neighbours (an arcade's set-back wall)

func _cover(p: Vector2, q: Vector2, base: float, source_vid := -1) -> float:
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
			if it[1] > base + 2.0 or it[2] < base + 2.0 or it[2] <= best or dyn.has(it[3]) or it[3] == cover_skip:
				continue
			if it[5] != source_vid and (it[4] as Rect2).has_point(s) and Geometry2D.is_point_in_polygon(s, it[0]):
				best = it[2]
		cov = min(cov, best)
		if cov <= 0.0:
			return 0.0
	return cov


# Is wall p->q of volume vid drawn by another volume of the same lot? A tower on its podium comes as
# two volumes whose walls share a plane; drawing both makes them fight for the same pixels. The wall
# is left to the volume that stands taller over it (ties to the lower index).
func _hidden(p: Vector2, q: Vector2, base: float, top: float, bbl: String, vid: int) -> bool:
	if vid < 0 or bbl == "":
		return false
	if bidx.is_empty():
		_bidx_build()
	var e := q - p
	var L := e.length()
	var n2 := Vector2(e.y, -e.x) / L
	for f in [0.25, 0.5, 0.75]:
		var s_in: Vector2 = p + e * f - n2 * 0.15
		var s_out: Vector2 = p + e * f + n2 * 0.15
		var found := false
		for it in bidx.get(Vector2i(floori(s_in.x / 30.0), floori(s_in.y / 30.0)), []):
			if it[5] == vid or it[3] != bbl or it[1] > base + 0.05 or it[2] < top - 0.05:
				continue
			if it[2] < top + 0.05 and it[5] > vid:
				continue
			if Geometry2D.is_point_in_polygon(s_in, it[0]) and not Geometry2D.is_point_in_polygon(s_out, it[0]):
				found = true
				break
		if not found:
			return false
	return true


static func _miter(a: Vector2, b: Vector2) -> Vector2:
	return (a + b) / maxf(0.35, 1.0 + a.dot(b))


# Solid brackets or modillions under a cornice's corona, so it reads from below: blocks on the
# street edges every `spacing` m, `w` wide, hanging `hgt` under y_top, `depth` out from the wall at
# the top and `foot` of that at the bottom (a scroll bracket tapers; a modillion is square).
# Instanced, not built: one transform and colour each into the cell's MultiMesh (_build_cell),
# since a stone cornice has a modillion every half metre (built as quads they cost ~0.45 s a city).
var cur_corbels: Dictionary = {}     # the cell being built: "scroll"/"block" -> [[Transform3D, Color]]
var corbel_meshes: Dictionary = {}

func _corbels(mb: MB, ring: PackedVector2Array, mask: Array, y_top: float, hgt: float, depth: float, foot: float, w: float, spacing: float, col: Color) -> void:
	var kind := "block" if foot > 0.9 else "scroll"
	if not cur_corbels.has(kind):
		cur_corbels[kind] = []
	var out: Array = cur_corbels[kind]
	var N := ring.size()
	for i in N:
		if not mask[i]:
			continue
		var p := ring[i]
		var q := ring[(i + 1) % N]
		var L := p.distance_to(q)
		if L < spacing:
			continue
		var t := (q - p) / L
		var n := Vector2(t.y, -t.x)
		var k := int(floor((L - 0.4) / spacing))
		var start := (L - float(k - 1) * spacing) * 0.5
		var b := Basis(Vector3(t.x, 0, -t.y) * w, Vector3.UP * hgt, Vector3(n.x, 0, -n.y) * depth)
		for j in k:
			var c := p + t * (start + float(j) * spacing)
			out.append([Transform3D(b, g3(c.x, c.y, y_top)), col])


# The corbel shapes, unit sized: x across (-0.5..0.5), y down from the corona (-1..0), z out from
# the wall: 1 at the top, `foot` at the bottom.
func _corbel_mesh(kind: String) -> ArrayMesh:
	if corbel_meshes.has(kind):
		return corbel_meshes[kind]
	var foot := 1.0 if kind == "block" else 0.3
	var mb := MB.new()
	var mat := band_mat
	for sx: float in [-0.5, 0.5]:
		mb.quad(mat, Vector3(sx, -1, 0), Vector3(sx, -1, foot), Vector3(sx, 0, 1), Vector3(sx, 0, 0), Vector3(sx * 2.0, 0, 0), ZUV, Vector2.ZERO, Color(0.92, 0.92, 0.92))
	mb.quad(mat, Vector3(-0.5, -1, foot), Vector3(0.5, -1, foot), Vector3(0.5, 0, 1), Vector3(-0.5, 0, 1), Vector3(0, -(1.0 - foot), 1).normalized(), ZUV, Vector2.ZERO, Color.WHITE)
	mb.quad(mat, Vector3(-0.5, -1, 0), Vector3(0.5, -1, 0), Vector3(0.5, -1, foot), Vector3(-0.5, -1, foot), Vector3.DOWN, ZUV, Vector2.ZERO, Color(0.8, 0.8, 0.8))
	var m := mb.commit()
	corbel_meshes[kind] = m
	return m


# A projecting band (cornice member, course, coping) along the edges in mask: face, top, soffit, end caps.
func _band(mb: MB, ring: PackedVector2Array, mask: Array, y0: float, y1: float, out: float, col: Color, prof := 0, metal := false) -> void:
	var N := ring.size()
	var mat = pier_metal if metal else band_mat
	if prof > 0:
		mat = cornice_mat
		col.a = prof / 255.0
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
		var L := op.distance_to(oq)
		mb.quad(mat, g3(op.x, op.y, y0), g3(oq.x, oq.y, y0), g3(oq.x, oq.y, y1), g3(op.x, op.y, y1), Vector3(n.x, 0, -n.y), [Vector2(0, y0), Vector2(L, y0), Vector2(L, y1), Vector2(0, y1)], Vector2.ZERO, col)
		mb.quad(mat, g3(p.x, p.y, y1), g3(q.x, q.y, y1), g3(oq.x, oq.y, y1), g3(op.x, op.y, y1), Vector3.UP, ZUV, Vector2.ZERO, col)
		var Lp := p.distance_to(q)
		mb.quad(mat, g3(p.x, p.y, y0), g3(q.x, q.y, y0), g3(oq.x, oq.y, y0), g3(op.x, op.y, y0), Vector3.DOWN, [Vector2(0, 0), Vector2(Lp, 0), Vector2(L, out), Vector2(0, out)], Vector2.ZERO, col)
		if not mask[ip]:
			mb.quad(mat, g3(p.x, p.y, y0), g3(op.x, op.y, y0), g3(op.x, op.y, y1), g3(p.x, p.y, y1), Vector3(-t.x, 0, t.y), ZUV, Vector2.ZERO, col)
		if not mask[iq]:
			mb.quad(mat, g3(q.x, q.y, y0), g3(oq.x, oq.y, y0), g3(oq.x, oq.y, y1), g3(q.x, q.y, y1), Vector3(t.x, 0, -t.y), ZUV, Vector2.ZERO, col)


# Follow the shop grid in ground_floor(). Permanent pilasters
# stay in place between leases.
func _shop_front(mb: MB, p: Vector2, q: Vector2, si: Dictionary, trim: Color, vac: float, seed: float, trades := -1) -> void:
	var e := q - p
	var L := e.length()
	if L < 3.5:
		return
	var t := e / L
	var n := Vector2(e.y, -e.x) / L
	var nb := unit_count(L)
	var front: String = mb.desk_style.get("frontage","")
	var fitted := front in FAC.SHOPS_FITTED
	# (a metal front is in the metal itself, bar for bar where the painted one stands)
	var bar := func(x: float, w: float, lo: float, hi: float, out: float, c: Color): _relief(mb,p,t,x,w,lo,hi,out,c)
	if fitted and front!="canvas":
		trim = FAC.metal(mb.desk_style)
		bar = func(x: float, w: float, lo: float, hi: float, out: float, c: Color): FAC.bar(self,mb,p,t,x,w,lo,hi,out,c)
	var b := L / nb
	var fh: float = si.fh
	# Stop the pilasters under the lower moulding. The sign band
	# remains uninterrupted for tenants spanning multiple bays.
	for j in range(1,nb):
		bar.call(j*b,0.22,0.0,fh*0.775,0.11,trim)
	# Project a reveal around the display, inside the shared pier. Keep
	# the centre clear for doors on either hand and the tenant sign above.
	var metal := trim if fitted and front!="canvas" else trim.lerp(Color(0.045,0.052,0.061),0.70)
	for j in nb:
		var centre := (j+0.5)*b
		if trades>=0 and streets and not _unit_vacant(vac,seed,j) and b>=5.6:
			var bay := (j+0.5)*15.0/maxi(nb,15)
			var index := 0
			while index<3 and bay>=((trades>>(12+4*index))&15):
				index+=1
			if ((trades>>(3*index))&7) in [2,6]:
				var at := p+t*centre+n*0.84
				if streets.on_footway(at+n*2.45-t) and streets.on_footway(at+n*2.45+t) and streets.stoop_fits(at,t) and not streets.near_door(at):
					_finish("cafe_pair",g3(at.x,at.y,KERB_H),t)
		for side in [-1,1]:
			var x: float = centre+side*(b*0.5-0.24)
			bar.call(x,0.16,0,fh*0.775,0.19,metal)
			bar.call(x,0.25,0,0.52,0.25,trim)
		bar.call(centre,b-0.32,fh*0.775-0.10,fh*0.775,0.22,metal)
	# Shorter shopfronts take a shallower canopy. The hem stays above
	# the sidewalk and the brackets stay above the door opening.
	var yi := fh * 0.775 - 0.045
	var room := yi - 2.36
	if fitted and front!="canvas":
		FAC.shop_canopies(self,mb,p,t,n,nb,b,yi,front,metal)
		return
	if room < 0.25 or (si.awn <= 0.0 and not fitted):
		return
	var val := minf(0.24, room*0.38)
	var drop := minf(0.58, room-val)
	var n3 := Vector3(n.x, 0, -n.y)
	var t3 := Vector3(t.x, 0, -t.y)
	for si_ in nb:
		if _unit_vacant(vac,seed,si_):
			continue
		var key := "%d,awn,%.1f,%.1f" % [si_,p.x,p.y]
		if not fitted and _h(key) >= float(si.awn):
			continue
		var hk := _h("cloth,"+key)
		var col := _lin(AWNINGS[int(hk * 977.0) % AWNINGS.size()])
		var pat := 0 if hk<0.63 else (1 if hk<0.88 else 2)
		var dep := minf(1.5,0.76+1.5*drop)*(0.85+0.15*_h("reach,"+key))
		if fitted:
			col=_lin(FAC.CANVAS.get(mb.desk_style.get("awningColor",""),FAC.CANVAS.forest))
			pat=0
			dep=1.48
		var sp := Vector2(si_*b+0.5,(si_+1)*b-0.5)
		var cc := Color(col.r, col.g, col.b, pat / 255.0)
		var w := sp.y - sp.x
		# the camera guard's boxes (eye_outside): the canvas from the wall out to its valance
		var e0 := p + t * sp.x
		var e1 := p + t * sp.y
		eye_boxes.append([PackedVector2Array([e0, e1, e1 + n * dep, e0 + n * dep]), yi - drop - val, yi + 0.1])
		# the slope in strips across, sagging 6 cm in the middle, then the valance
		var segs := 3   # three strips across hold the sag; six cost ~0.1 s a city
		for k in segs:
			var u0 := float(k) / segs
			var u1 := float(k + 1) / segs
			var a0 := p + t * (sp.x + w * u0)
			var a1 := p + t * (sp.x + w * u1)
			var s0 := 0.06 * sin(PI * u0)
			var s1 := 0.06 * sin(PI * u1)
			var pts := []
			for f: float in [0.0, 0.5, 1.0]:
				var sag: float = 4.0 * f * (1.0 - f)
				pts.append([g3(a0.x + n.x * dep * f, a0.y + n.y * dep * f, yi - drop * f - s0 * sag), g3(a1.x + n.x * dep * f, a1.y + n.y * dep * f, yi - drop * f - s1 * sag), f])
			for r in 2:
				var A: Vector3 = pts[r][0]; var B: Vector3 = pts[r][1]; var C: Vector3 = pts[r + 1][1]; var D: Vector3 = pts[r + 1][0]
				var nn := (B - A).cross(D - A).normalized()
				if nn.y < 0.0: nn = -nn
				var v0: float = pts[r][2] * 0.78; var v1: float = pts[r + 1][2] * 0.78
				mb.quad(awning_mat, A, B, C, D, nn, [Vector2(w * u0, v0), Vector2(w * u1, v0), Vector2(w * u1, v1), Vector2(w * u0, v1)], Vector2.ZERO, cc)
			var F0: Vector3 = pts[2][0]; var F1: Vector3 = pts[2][1]
			mb.quad(awning_mat, F0, F1, F1 + Vector3.DOWN * val, F0 + Vector3.DOWN * val, n3, [Vector2(w * u0, 0.78), Vector2(w * u1, 0.78), Vector2(w * u1, 1.0), Vector2(w * u0, 1.0)], Vector2.ZERO, cc)
		# the iron frame: a wall rail, a front bar under the valance, and at each end a raked arm
		var iron := Color(0.04, 0.04, 0.045, 0.0)
		var w0 := p + t * sp.x
		var w1 := p + t * sp.y
		_bar(mb, g3(w0.x, w0.y, yi + 0.02) + n3 * 0.03, g3(w1.x, w1.y, yi + 0.02) + n3 * 0.03, 0.035, iron)
		_bar(mb, g3(w0.x + n.x * dep, w0.y + n.y * dep, yi - drop - 0.02), g3(w1.x + n.x * dep, w1.y + n.y * dep, yi - drop - 0.02), 0.03, iron)
		for wa: Vector2 in [w0, w1]:
			_bar(mb, g3(wa.x, wa.y, yi - drop * 0.70) + n3 * 0.02, g3(wa.x + n.x * dep, wa.y + n.y * dep, yi - drop - 0.02), 0.025, iron)   # the folding arm, from a bracket below
		# the side cheeks
		for side in [0, 1]:
			var a := p + t * (sp.x if side == 0 else sp.y)
			var tri_n := -t3 if side == 0 else t3
			mb.tri(awning_mat, g3(a.x, a.y, yi), g3(a.x + n.x * dep, a.y + n.y * dep, yi - drop), g3(a.x + n.x * dep, a.y + n.y * dep, yi - drop - val), tri_n, Vector2(0, 0), Vector2(0, 0.78), Vector2(0, 1.0), Vector2.ZERO, cc)


# A thin square bar from a to b (awning frames): four faces, the awning material in a dark colour.
func _bar(mb: MB, a: Vector3, b: Vector3, w: float, col: Color) -> void:
	var ax := (b - a).normalized()
	var u := ax.cross(Vector3.UP)
	if u.length() < 0.1:
		u = ax.cross(Vector3.RIGHT)
	u = u.normalized() * w * 0.5
	var v := ax.cross(u).normalized() * w * 0.5
	if mb.batch:
		mb.box(MB.BAR, v, b - a, u, a, col)
		return
	var sides := [[u, v], [v, -u], [-u, -v], [-v, u]]
	for sd in sides:
		var e0: Vector3 = sd[0] + sd[1]
		var e1: Vector3 = sd[0] - sd[1]
		mb.quad(awning_mat, a + e1, b + e1, b + e0, a + e0, sd[0].normalized(), [Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO], Vector2.ZERO, col)


const ORNATE := ["roman", "beaux", "gothic", "artdeco"]

# Square-section mouldings in the local coordinates of one exposed elevation.
func _relief(mb: MB, origin: Vector2, t: Vector2, x: float, width: float, low: float, high: float, depth: float, color: Color, profile := 0) -> void:
	if high <= low: return
	var at := origin + t*x
	var p := at-t*width*0.5
	var q := at+t*width*0.5
	if mb.batch and depth > 0.0:
		# _band's box for this one edge: along it, up, and out from the wall
		if p.distance_to(q) < 0.05: return
		var e := q-p
		var n := Vector2(e.y,-e.x).normalized()*depth
		if profile > 0: color.a = profile/255.0
		mb.box(MB.COURSE if profile > 0 else MB.BOX, Vector3(e.x,0,-e.y), Vector3(0,high-low,0), Vector3(n.x,0,-n.y), Vector3(p.x,low,-p.y), color)
		return
	_band(mb, PackedVector2Array([p,q]), [true,false], low, high, depth, color, profile)

# The unit shapes of MB.boxes, by kind: _band's five faces along x, y up and z out, and _bar's four sides along y.
var box_meshes: Array[ArrayMesh] = []

# (made before the blocks are drawn on a thread of their own: they use the same lines)
func _box_shapes() -> void:
	if box_meshes.is_empty():
		for profile in [0,1]:
			var unit := MB.new()
			_band(unit,PackedVector2Array([Vector2.ZERO,Vector2.RIGHT]),[true,false],0.0,1.0,1.0,Color.WHITE,profile)
			if profile > 0:
				# trim.gdshader measures a course in metres: UV2 names the face, the instance gives its size
				var s: Dictionary = unit.surf[cornice_mat]
				var n: PackedVector3Array = s["n"]
				for i in n.size():
					s["c"][i] = Color.WHITE
					s["uv2"][i] = Vector2(1.0 if n[i].z>0.5 else (2.0 if n[i].y<-0.5 else 0.0),0.0)
				s["keep_uv2"] = true
			box_meshes.append(unit.commit())
		var rod := MB.new()
		var u := Vector3.BACK
		var v := Vector3.RIGHT
		for sd in [[u,v],[v,-u],[-u,-v],[-v,u]]:
			var e0: Vector3 = sd[0]+sd[1]
			var e1: Vector3 = sd[0]-sd[1]
			rod.quad(awning_mat,e1,Vector3.UP+e1,Vector3.UP+e0,e0,sd[0],ZUV,Vector2.ZERO,Color.WHITE)
		box_meshes.append(rod.commit())

func _boxes(mb: MB, chunk: MeshInstance3D) -> void:
	_box_shapes()
	for kind in mb.boxes.size():
		var buffer: PackedFloat32Array = mb.boxes[kind]
		if buffer.is_empty(): continue
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		_filled(mm, box_meshes[kind%3], buffer)
		var node := MultiMeshInstance3D.new()
		node.multimesh = mm
		node.set_meta("boxes",kind%3)
		chunk.add_child(node)
		if kind < 3:
			if thin_boxes.size() >= 8192:   # a town nobody steps (the Build desk's own): drop the rebuilt ones here
				thin_boxes = thin_boxes.filter(func(box): return is_instance_valid(box[0]))
			thin_boxes.append([node, Vector3.ZERO, -1.0])

# THIN BOXES CAST NO SHADOW WHERE IT COULD NOT SHOW. The sun's shadow map has four layers, coarser with distance, and
# Godot moves the point it shades away from the wall by shadow_normal_bias shadow pixels before looking it up. Where
# that is more than a box sticks out, the point is past the box and its shadow is lost, but the box was still drawn:
# 23% of the shadow triangles of a small town from the air. Deeper boxes, and every box near, cast as before.
var thin_boxes: Array = []      # [node, its middle, half its size (-1: not measured yet)]
var thin_reach := INF           # metres from the eye: a cell's thin boxes cast inside
var _thin_key := []
var _thin_at := -1              # the box a pass over them is at (-1: none under way)
var _thin_from := []            # that pass's own _thin_key
var _thin_wait := false
const THIN_A_FRAME := 250       # (all of a big town's took 1 to 3 ms of every frame the camera moved)
var thin_cut := true            # false: every box casts at any distance, as before (the benchmark's and the pictures' switch)

# THE SAME FOR THE TRIM THAT HANGS ON A WALL (finish parts: panels, tracery, lintels, piers), each by how far IT sticks out, and
# only where that is under half the offset: a deep one's shadow falls on more than the wall behind it. Crowns, copings
# and what stands on a roof are not among them: they are the outline a building throws on the street.
const HUNG := ["ORNBayardPanel", "ORNBayardTracery", "ORNBayardPier", "ORNIronArch", "ORNIronBelt", "ORNIronCapital", "ORNIronGallery", "ORNIronShaft",
	"PW1", "PW3", "PW4", "PW5", "PW6", "PW7", "PW8", "PWSash2", "PWLintel7", "PWStile1", "PWFlute1", "PWGallery8", "PWCastFlute", "PWCastApron", "PWBeam", "PWVisor",
	"IND1", "IND2", "IND3", "IND4", "ParkCase", "GridReveal", "PetalSill", "VaultLiner", "VaultLegs", "BronzeCap", "FacetFin", "DiagridNode",
	"CourtPier", "GroupPier", "MillColumn", "LoftPanel", "CurtainPost", "FoldedSunFin", "PairedBlade", "SlabPier", "ArcadePier", "OrielSeam", "OrielApron",
	"AvenuePier", "AvenueSpine", "ExchangeFin", "WafflePier", "BreuerRib", "BKPearl", "BKObsidian", "BKSpandrel", "DistrictPier",
	"KentNickel", "KentNickelSingle", "KentSteel", "KentSteelSingle", "OutriggerPier", "OutriggerTitanium", "OutriggerTruss", "OutriggerBelt",
	"ScreenGraphite", "ScreenShade", "ScreenBlade", "ScreenPier", "Sash", "Carving", "Box0", "Box1"]
var hung_cut := true            # false: that trim casts at any distance (the benchmark's switch `trimshade`)

func _hang(node: MultiMeshInstance3D, part: String) -> void:
	if part in HUNG and node.cast_shadow == GeometryInstance3D.SHADOW_CASTING_SETTING_ON:
		thin_boxes.append([node, Vector3.ZERO, -1.0, 2.0*node.multimesh.mesh.get_aabb().end.z])

const PhotoLook := preload("res://photo_look.gd")

# eye, lens and shadow settings of this frame -> each shadow layer's offset in metres and how far off it starts
static func shadow_layers(cam: Camera3D, sun: DirectionalLight3D, size: Vector2, atlas: float) -> Array:
	var far := minf(sun.directional_shadow_max_distance, cam.far)
	var wide := tan(deg_to_rad(cam.fov)*0.5)
	var tall := wide*size.y/maxf(1.0,size.x)
	if cam.keep_aspect == Camera3D.KEEP_HEIGHT:
		tall = wide
		wide = tall*size.x/maxf(1.0,size.y)
	var corner := Vector2(wide,tall).length()
	if sun.directional_shadow_mode == DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS: return []
	var one := sun.directional_shadow_mode == DirectionalLight3D.SHADOW_ORTHOGONAL      # (from above: atmosphere.gd sun_reach)
	var ends := [0.0, far] if one else [0.0, sun.directional_shadow_split_1*far, sun.directional_shadow_split_2*far, sun.directional_shadow_split_3*far, far]
	var out := []
	for i in ends.size() - 1:
		# the layer's slice of the view as Godot measures it: its corners from their middle (it starts a layer early, to blend)
		var a: float = ends[maxi(0,i-1)] if sun.directional_shadow_blend_splits else ends[i]
		var b: float = ends[i+1]
		var radius := maxf(Vector2(corner*b,(b-a)*0.5).length(), Vector2(corner*a,(b-a)*0.5).length())
		# off the wall by so many of the map's pixels, and toward the sun by a share of the layer's depth (atmosphere.gd sun_reach;
		# the look before never counted that share, and keeps the shadows it had)
		var toward := 0.0 if not PhotoLook.has("shadows") else sun.shadow_bias*0.01*(2.0*radius+sun.directional_shadow_pancake_size)*maxf(1.0,sun.shadow_blur*(1.0 if sun.light_angular_distance>0.0 else 2.0))
		out.append([sun.shadow_normal_bias*radius*2.0/(atlas*(1.0 if one else 0.5))+toward, ends[i]*Vector2(1.0,corner).length()])   # the layers are cut by depth, this is a distance: the widest it can be
	return out

# how far what sticks out `deep` metres can still show a shadow
static func reach_in(layers: Array, deep: float) -> float:
	for l in layers:
		if l[0] >= deep: return l[1]
	return INF

static func thin_shadow_reach(cam: Camera3D, sun: DirectionalLight3D, size: Vector2, atlas: float) -> float:
	return reach_in(shadow_layers(cam, sun, size, atlas), MB.THIN)

func step_thin_shadows(cam: Camera3D, sun: DirectionalLight3D, atlas: float) -> void:
	var eye := cam.global_position
	var layers := shadow_layers(cam, sun, get_viewport().get_visible_rect().size, atlas)
	# (the layers' offsets and starts all grow with the sun's reach and nothing else the player moves: one number tells of a change)
	var sum := 0.0
	for l in layers: sum += l[0] + l[1]
	if _thin_at < 0:
		if not _thin_key.is_empty() and thin_boxes.size() == _thin_key[2] and eye.distance_to(_thin_key[0]) < 4.0 \
				and absf(sum-_thin_key[1]) < 0.02*absf(_thin_key[1]) and _thin_key[3] == [thin_cut, hung_cut]:
			return
		_thin_from = [eye, sum, 0, [thin_cut, hung_cut]]
		_thin_wait = false
		_thin_at = thin_boxes.size()-1
	thin_reach = reach_in(layers, MB.THIN) if thin_cut else INF
	# from the last to the first, so many a frame, each by where the camera is by then
	_thin_at = mini(_thin_at, thin_boxes.size()-1)
	var last := maxi(-1, _thin_at-THIN_A_FRAME)
	for i in range(_thin_at,last,-1):
		var box: Array = thin_boxes[i]
		var node = box[0]
		if not is_instance_valid(node) or node.is_queued_for_deletion():
			thin_boxes[i] = thin_boxes[-1]   # (one this pass has already been to, or itself)
			thin_boxes.pop_back()
			continue
		if not node.is_inside_tree():   # its building is still going up: next time
			_thin_wait = true
			continue
		if box[2] < 0.0:
			var room: AABB = node.global_transform*node.get_aabb()
			box[1] = room.get_center()
			box[2] = room.size.length()*0.5
		var reach := thin_reach
		if box.size() > 3: reach = reach_in(layers, box[3]) if hung_cut else INF
		var casts: bool = eye.distance_to(box[1])-box[2]-8.0 < reach
		var want := GeometryInstance3D.SHADOW_CASTING_SETTING_ON if casts else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if node.cast_shadow != want: node.cast_shadow = want
	_thin_at = last
	if _thin_at < 0:
		_thin_from[2] = thin_boxes.size()
		_thin_key = [] if _thin_wait else _thin_from

# Godot keeps three copies of a MultiMesh's buffer in RAM for physics interpolation, which this game does not use
# (RendererMeshStorage::multimesh_allocate_data): 157 MB for the Great City's boxes alone. Turning it on and off makes
# the three share one array.
static func _join(mm: MultiMesh) -> void:
	RenderingServer.multimesh_set_physics_interpolated(mm.get_rid(), true)
	RenderingServer.multimesh_set_physics_interpolated(mm.get_rid(), false)

# Room for n instances, to be filled with one buffer, with its three copies joined. The first allocation is indirect only
# to differ from the real one, of the same size, which leaves the joined arrays be; it is given one transform so the
# card is never read back.
static func _lean(mm: MultiMesh, n: int) -> void:
	if n > 0:
		var r := mm.get_rid()
		RenderingServer.multimesh_allocate_data(r, n, RenderingServer.MULTIMESH_TRANSFORM_3D, mm.use_colors, mm.use_custom_data, true)
		RenderingServer.multimesh_instance_set_transform(r, 0, Transform3D())
		_join(mm)
	mm.instance_count = n

# `mesh` at each instance of `buf` (12 floats of transform, then colour, then custom data), for what stands still. In a view with
# TAA or FSR2 Godot keeps every list it is given twice, for things that move: a block rebuilt during play took twice the room
# on the card for good. Here Godot measures the list's box on a first room that is let go again, and the list goes straight
# into the last one, which is single. No single instance of such a list can be moved after: fill it again.
static var once := true          # false: Godot's own way, both halves (the benchmark's switch `twolists`)

static func _filled(mm: MultiMesh, mesh: Mesh, buf: PackedFloat32Array) -> void:
	var n := buf.size() / (12 + (4 if mm.use_colors else 0) + (4 if mm.use_custom_data else 0))
	var card := RenderingServer.get_rendering_device()      # (none in the Compatibility renderer, which keeps one list)
	var town: SceneTree = Engine.get_main_loop()
	if n == 0 or card == null or not once or not (town.root.use_taa or town.root.scaling_3d_mode == Viewport.SCALING_3D_MODE_FSR2):
		_lean(mm, n)
		mm.mesh = mesh
		mm.buffer = buf
		return
	var r := mm.get_rid()
	mm.mesh = mesh
	RenderingServer.multimesh_allocate_data(r, n, RenderingServer.MULTIMESH_TRANSFORM_3D, mm.use_colors, mm.use_custom_data, true)
	RenderingServer.multimesh_instance_set_transform(r, 0, Transform3D())
	_join(mm)
	RenderingServer.multimesh_set_buffer(r, buf)
	var box := RenderingServer.multimesh_get_aabb(r)
	mm.instance_count = n
	mm.custom_aabb = box
	card.buffer_update(RenderingServer.multimesh_get_buffer_rd_rid(r), 0, buf.size() * 4, buf.to_byte_array())

# [[transform, colour], ...] as such a list
static func _rows(list: Array) -> PackedFloat32Array:
	var buf := PackedFloat32Array()
	buf.resize(list.size() * 16)
	var o := 0
	for e in list:
		var x: Transform3D = e[0]
		var b := x.basis
		var c: Color = e[1]
		buf[o] = b.x.x; buf[o + 1] = b.y.x; buf[o + 2] = b.z.x; buf[o + 3] = x.origin.x
		buf[o + 4] = b.x.y; buf[o + 5] = b.y.y; buf[o + 6] = b.z.y; buf[o + 7] = x.origin.y
		buf[o + 8] = b.x.z; buf[o + 9] = b.y.z; buf[o + 10] = b.z.z; buf[o + 11] = x.origin.z
		buf[o + 12] = c.r; buf[o + 13] = c.g; buf[o + 14] = c.b; buf[o + 15] = c.a
		o += 16
	return buf

# The same instances drawn with another mesh. buf is what mm was filled with: MultiMesh.duplicate() would wait for the
# card and read it back.
static func _twin(mm: MultiMesh, mesh: Mesh, buf: PackedFloat32Array) -> MultiMesh:
	var out := MultiMesh.new()
	out.transform_format = MultiMesh.TRANSFORM_3D
	out.use_colors = mm.use_colors
	out.use_custom_data = mm.use_custom_data
	_filled(out, mesh, buf)
	return out

# Extruded voussoirs. The pointed arch uses the same two centres as in_shape.
func _arch(mb: MB, at: Vector2, t: Vector2, spring: float, radius: float, pointed: bool, trim: Color) -> void:
	var n := Vector3(t.y,0,t.x)
	var center := g3(at.x,at.y,spring)
	var u := Vector3(t.x,0,-t.y)
	var limit := acos(1.0/3.0) if pointed else PI*0.5
	for sign_x in [-1.0,1.0]:
		var axis := u*float(sign_x)
		var r := radius*(1.5 if pointed else 1.0)
		var foot := center-axis*(r-radius)
		for j in 8:
			var a := limit*j/8.0
			var b := limit*(j+1)/8.0
			var va := axis*cos(a)+Vector3.UP*sin(a)
			var vb := axis*cos(b)+Vector3.UP*sin(b)
			var ext := n*(0.22 if j==7 else 0.16)
			var inner := foot+va*r
			var end := foot+vb*r
			var thick := 0.13 if pointed else 0.21
			var outer := inner+va*thick
			var tip := end+vb*thick
			var shade := trim*(0.84 if j%2 else 1.0)
			mb.quad(band_mat, inner+ext,end+ext,tip+ext,outer+ext,n,ZUV,Vector2.ZERO,shade)
			mb.quad(band_mat, inner,end,end+ext,inner+ext,-va,ZUV,Vector2.ZERO,shade*0.72)
			mb.quad(band_mat, outer,tip,tip+ext,outer+ext,va,ZUV,Vector2.ZERO,shade)

func _ornament(mb: MB, p: Vector2, e: Vector2, base: float, top: float, roofed: bool, fam: String, si: Dictionary, trim: Color, wall: Color) -> void:
	var style := fam.get_slice("#",0)
	var length := e.length()
	var t := e/length
	var count := maxi(1,floori(length/float(si["bay"])))
	var span := length/count
	var start := maxf(base,FLOOR_M)
	var accent := _lin(FAC.row(fam)["acc"])
	accent.a = 0.0  # plain metal for _bar
	var mid := length*0.5
	if top-start < 1.0: return
	if style=="artdeco":
		_metropolitan(mb,p,t,length,count,start,top,wall,trim,accent,roofed)
		return
	if style=="beaux":
		_boulevard(mb,p,t,length,count,start,top,trim)
		return
	for j in count+1:
		var edge := j==0 or j==count
		var x := clampf(j*span,0.24,length-0.24)
		var rank := mini(j,count-j)
		match style:
			"roman":
				if j<count:
					var at := (j+0.5)*span
					for y in range(ceili(start/FLOOR_M),roundi(top/FLOOR_M)):
						var z := y*FLOOR_M
						var arched := y==1 or y==roundi(top/FLOOR_M)-1
						var sill := z+(0.51 if arched else 0.76)
						_relief(mb,p,t,at,span*(0.78 if arched else 0.65),sill-0.17,sill,0.19,trim,1)
						if arched and span<4.8:
							var spring := z+0.835*FLOOR_M-span*0.335
							_arch(mb,p+t*at,t,spring,span*0.335,false,trim)
							_relief(mb,p,t,at,0.24,z+2.92,z+3.28,0.27,trim,1)
							for side in [-1.0,1.0]:
								var pier := at+float(side)*(span*0.335+0.10)
								_relief(mb,p,t,pier,0.17,sill,spring,0.13,wall)
								_relief(mb,p,t,pier,0.31,spring-0.18,spring,0.22,trim,2)
						else:
							for side in [-1.0,1.0]:
								_relief(mb,p,t,at+float(side)*span*0.22,0.16,sill-0.4,sill-0.17,0.15,trim,1)
			"gothic":
				if j<count:
					var at := (j+0.5)*span
					for y in range(ceili(start/FLOOR_M),floori(top/FLOOR_M)):
						var z := y*FLOOR_M
						if y==floori(top/FLOOR_M)-1:
							if span<3.5:
								_arch(mb,p+t*at,t,z+0.87*FLOOR_M-span*0.29*1.3,span*0.29,true,trim)
						else:
							_relief(mb,p,t,at,span*0.65,z+0.58,z+0.70,0.14,trim,1)
							_relief(mb,p,t,at,span*0.63,z+2.98,z+3.10,0.12,trim,2)
				if edge:
					_relief(mb,p,t,x,0.35,start,top+0.62,0.16,wall)
					if roofed:
						_relief(mb,p,t,x,0.53,top+0.56,top+0.78,0.26,trim,2)
	if roofed and top-start>FLOOR_M:
		var ledge := top-FLOOR_M
		if style!="artdeco":
			_relief(mb,p,t,mid,length,ledge-0.16,ledge+0.02,0.23,trim,2)
			_relief(mb,p,t,mid,length,ledge-0.33,ledge-0.25,0.11,trim)
		if style=="gothic" or style=="roman":
			# Recessed parapet panels between stone courses.
			_relief(mb,p,t,mid,length,top-0.28,top-0.11,0.28,trim,2)
			_relief(mb,p,t,mid,length,top+0.56,top+0.74,0.26,trim,1)
			var openings := maxi(2,roundi(length/0.56))
			var pitch := length/openings
			for j in openings:
				var x := (j+0.5)*pitch
				_relief(mb,p,t,x,pitch*0.68,top+0.01,top+0.49,0.14,wall*0.42)
				_relief(mb,p,t,x,pitch*0.43,top+0.08,top+0.40,0.17,trim,3)

func _metropolitan(mb: MB,p: Vector2,t: Vector2,width: float,count: int,start: float,top: float,wall: Color,trim: Color,metal: Color,crown: bool) -> void:
	var b := width/count
	var brass := _lin("928574")
	# Glazed spandrels link the steel windows into continuous vertical strips.
	for j in count:
		var x := b*(j+0.5)
		for y in range(ceili(start/FLOOR_M)+1,roundi(top/FLOOR_M)):
			var h := y*FLOOR_M
			_relief(mb,p,t,x,b*0.64,h-0.52,h+0.56,0.055,metal)
			for k in range(-2,3):
				var lift := absf(k)*0.13
				_relief(mb,p,t,x+k*b*0.105,0.055,h-0.44+lift,h+0.48-lift,0.085,metal*1.65)
			_relief(mb,p,t,x,b*0.66,h+0.56,h+0.64,0.12,trim)
	# Frame the outside bays and let the inner piers recede.
	for j in count+1:
		var edge := mini(j,count-j)
		if edge>1: continue
		var x := clampf(j*b,0.25,width-0.25)
		var h := top+(0.82 if edge==0 else 0.52)
		_relief(mb,p,t,x,0.46,start,h,0.21,wall*1.1)
		for k in [-1,1]:
			_relief(mb,p,t,x+k*0.14,0.085,start,h,0.26,trim)
		_relief(mb,p,t,x,0.48,h-0.08,h,0.28,brass)
	_relief(mb,p,t,width/2,width,top+0.56,top+0.71,0.16,trim,1)
	if start==FLOOR_M:
		_relief(mb,p,t,width/2,width,start,start+0.32,0.24,metal,3)
	if crown and width>5.0:
		# The lower piers carry through the parapet. Scale the stepped
		# profile with the frontage and seat the grille inside its coping.
		var pitch := minf(width/9.0,1.05)
		var n := Vector2(t.y,-t.x)
		for k in range(-3,4):
			var x := width/2+k*pitch
			var h := top+0.91+pitch*(3-absf(k))*0.48
			_relief(mb,p,t,x,pitch,top-0.24,h,0.31,wall)
			var at := p+t*x+n*0.307
			_finish("PWFlute1",g3(at.x,at.y,top+0.26),t,pitch*0.65,h-top-0.47)
			_relief(mb,p,t,x,pitch,h-0.13,h,0.424,trim,1)

func _boulevard(mb: MB,p: Vector2,t: Vector2,width: float,count: int,start: float,top: float,trim: Color) -> void:
	var axis := Vector3(t.x,0,-t.y)
	var n := Vector3(t.y,0,t.x)
	var b := width/count
	var iron := _lin("222726")
	iron.a=0.0
	for y in range(ceili(start/FLOOR_M),roundi(top/FLOOR_M)):
		var z := y*FLOOR_M
		var full := y==1 or z+FLOOR_M>=top-0.1
		for j in count:
			var x := (j+0.5)*b
			var sill := z+(0.30 if full else 0.49)
			var w := b if full else b*0.69
			var depth := 1.03 if full else 0.38
			_relief(mb,p,t,x,w,sill-0.20,sill,depth,trim,2)
			for side in [-1.0,1.0]:
				var bracket := x+float(side)*b*0.24
				_relief(mb,p,t,bracket,0.18,sill-0.39,sill-0.20,depth*0.65,trim,1)
			var left := g3(p.x,p.y,sill)+n*(depth-0.06)+axis*(x-w*0.5)
			# A full balcony has one uninterrupted handrail across the facade.
			# Keep the silhouette when the fine grille leaves view.
			var rail := left+Vector3.UP*0.91
			if not full or j==0:
				_bar(mb,rail,rail+axis*(width if full else w),0.045,iron)
				_bar(mb,rail,rail-n*depth,0.04,iron)
				_bar(mb,left,left+Vector3.UP*0.92,0.033,iron)
			var right := left+axis*w
			_bar(mb,right,right+Vector3.UP*0.92,0.033,iron)
			if not full or j==count-1:
				_bar(mb,rail+axis*w,rail+axis*w-n*depth,0.04,iron)
			if full and (j==0 or j==count-1):
				for h in [0.10,0.73]:
					var rise := Vector3.UP*float(h)
					if j==0: _bar(mb,left+rise,left+rise-n*depth,0.04,iron)
					if j==count-1: _bar(mb,right+rise,right+rise-n*depth,0.04,iron)
			_finish("BoulevardChevron" if full else "BoulevardGuard",left+axis*w*0.5,t,w/2.8)
			if y==1:
				_arch(mb,p+t*x,t,z+3.0-b*0.265,b*0.265,false,trim)
			elif not full:
				_relief(mb,p,t,x,b*0.68,z+3.17,z+3.32,0.25,trim,2)
				_relief(mb,p,t,x,0.29,z+3.02,z+3.33,0.28,trim,1)


# Dormers belong to an actual sloping face. Flat roofs, lower tiers and
# failed insets must never grow an isolated row of window hoods.
func _dormers(mb: MB,p: Vector2,edge: Vector2,top: float,h: float,run: float,fam: String,slate: Color) -> void:
	var count := floori(edge.length()/style_info[fam].bay)
	if count<1 or h<3.0: return
	var t := edge.normalized()
	var b := edge.length()/count
	var axis := Vector3(t.x,0,-t.y)
	var n := Vector3(t.y,0,t.x)
	var iron := _lin("222726")
	iron.a=0.0
	var trim: Color = mb.desk_trim if mb.desk_trim.a>0 else style_info[fam].trim
	for j in count:
		var x := (j+0.5)*b
		var a := p+t*x
		var c := g3(a.x,a.y,top)+n*0.09
		var up := Vector3.UP
		# Projecting zinc cheeks, glazed French dormer and a rounded hood.
		_relief(mb,p,t,x,1.37,top+0.28,top+2.04,0.12,trim)
		_relief(mb,p,t,x,1.07,top+0.44,top+1.91,0.15,_lin("536875"))
		_relief(mb,p,t,x,0.048,top+0.44,top+1.91,0.17,trim)
		_relief(mb,p,t,x,1.07,top+1.28,top+1.33,0.17,trim)
		for side in [-1.0,1.0]:
			var l := c+axis*0.68*float(side)
			mb.quad(band_mat,l,l+up*2.0,l+up*2.0-n,l-n,axis*float(side),ZUV,Vector2.ZERO,slate)
		var center := c+up*2.02
		for k in 12:
			var theta := k*PI/12
			var d := axis*cos(theta)*0.81+up*sin(theta)*0.58
			var e := axis*cos(theta+PI/12)*0.81+up*sin(theta+PI/12)*0.58
			mb.tri(band_mat,center,center+d,center+e,n,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,trim)
			mb.quad(band_mat,center+d,center+e,center+e-n*1.29,center+d-n*1.29,d.normalized(),ZUV,Vector2.ZERO,slate)
			_bar(mb,center+d+n*0.06,center+e+n*0.06,0.078,iron)
		if j>0:
			var seam := c-axis*b*0.5
			_bar(mb,seam,seam+up*h-n*run,0.048,iron)


# Projected trim around the residential door. Dimensions follow the shader's
# 1.24 m opening and 0.68 m stoop. Shopfronts retain their own surround.
func _portal(mb: MB, at: Vector2, t: Vector2, fam: String, trim: Color) -> void:
	var style := fam.get_slice("#",0)
	if style in ["roman","gothic"]:
		_arch(mb,at,t,2.28 if style=="roman" else 2.10,0.79,style=="gothic",trim)
	if style=="beaux": style="italianate"
	var paint := _lin(FAC.row(fam)["acc"])
	var mask := [true, false]
	for side in [-1.0, 1.0]:
		var axis := t * float(side)
		var p := at + axis * 0.81
		var width := 0.09 if style == "federal" else 0.135
		var jamb := PackedVector2Array([p-t*width,p+t*width])
		_band(mb,jamb,mask,0.68,2.92,0.14,paint if style == "queenanne" else trim)
		_band(mb,jamb,mask,0.68,0.91,0.21,trim,1)
		_band(mb,jamb,mask,2.79,2.96,0.24,trim,2)
		if style == "brick":
			for j in 6:
				_band(mb,jamb,mask,0.97+j*0.30,1.22+j*0.30,0.19,trim)
		elif style == "italianate":
			for j in 3:
				_band(mb,jamb,mask,2.52+j*0.09,2.61+j*0.09,0.24+j*0.09,trim,1)
		elif style == "queenanne":
			_band(mb,jamb,mask,2.45,2.78,0.28,paint,3)
	var head := PackedVector2Array([at-t*1.09,at+t*1.09])
	match style:
		"federal":
			_band(mb,head,mask,2.99,3.15,0.22,trim,2)
		"italianate":
			_band(mb,head,mask,2.96,3.14,0.47,trim,3)
			_band(mb,head,mask,3.14,3.25,0.56,trim,2)
		"queenanne":
			_band(mb,head,mask,2.96,3.13,0.40,paint,3)
			_band(mb,head,mask,3.13,3.20,0.49,trim)
		"brick":
			_band(mb,head,mask,2.96,3.21,0.32,trim,4)
			_band(mb,PackedVector2Array([at-t*0.16,at+t*0.16]),mask,2.88,3.30,0.38,trim)


# One volume: walls (the shader draws windows, surrounds, ground floors and wear), then real depth
# where it reads: parapet coping and its inner face, a cornice on the street sides, a base course,
# awnings, the roof. gk: the ground floor on the door wall (low 4 bits) and the other street walls.
# One shared Blender mesh per component, batched per city cell. Positions
# are rebuilt with the cell. Quality changes only affect visibility.
var finish_meshes := {}
const DISTRICT := {
	"bayard": preload("res://extraorn.gd"),
	"haughwout": preload("res://extraorn.gd"),
	"lincoln": preload("res://extrapost.gd"),
	"rivercourt": preload("res://extrapost.gd"),
	"screen": preload("res://extraglass.gd"),
	"outrigger": preload("res://extraglass.gd"),
	"brooklyntower": preload("res://extranew.gd"),
	"kent": preload("res://extranew.gd"),
}
const DISTRICT_PARTS := [
	"ORNBayardTracery", "ORNIronArch", "ORNIronGallery",
	"PWCrown7", "PWCrown8", "PWPlanter8", "PWGallery8",
	"ScreenGraphite", "ScreenBlade", "ScreenCrest", "OutriggerTitanium", "OutriggerNode", "OutriggerLantern",
	"BKCrestDark", "BKCrestLight", "BKSkyLoggia", "KentPenthouse", "KentSunDeck", "KentCoping", "DistrictPier",
	"ORNBayardPier", "ORNBayardPanel", "ORNBayardCrest", "ORNIronShaft", "ORNIronCapital", "ORNIronBelt", "ORNIronCrown", "ORNCanopy",
	"PW7", "PW8", "PWLintel7", "PWLoggia8", "PWLobby7", "PWLobby8",
	"ScreenPier", "ScreenShade", "OutriggerPier", "OutriggerTruss", "OutriggerBelt", "GlassPortal",
	"BKObsidian", "BKPearl", "BKSpandrel", "BKMarquee", "KentSteel", "KentSteelSingle", "KentNickel", "KentNickelSingle", "KentPortal",
]
const POSTWAR := {"parksouth":"PW1","sutton":"PW2","avenue":"PW3","madison":"PW4","waffle":"PW5","breuer":"PW6"}
const WORKS := {"flex":"IND2","distribution":"IND4","ind1":"IND1","ind2":"IND2","ind3":"IND3","ind4":"IND4"}
const TOWER_PARTS := ["ParkCase","GridReveal","VaultLiner","VaultLegs","PetalSill",
	"FoldEdge","DiagridNode","FacetFin","ScreenFixing","BladeJoint","RailClamp",
	"HarborTransom","HarborMullion","BronzeCap","RoofFins","RoofVent","LobbyDrum","LobbyPair","CableMarquee","StoneMarquee"]
var finish_batch := {}
var finish_quality := "high"
var finish_winter := false

func _finish(part: String, at: Vector3, t: Vector2, width := 1.0, height := 1.0, tint := Color.WHITE) -> void:
	var basis := Basis(Vector3(t.x,0,-t.y)*width, Vector3.UP*height, Vector3(t.y,0,t.x))
	if not finish_batch.has(part): finish_batch[part]=[]
	finish_batch[part].append([Transform3D(basis,at),tint])

# Hold facade profiles a little longer under magnification. One
# hysteretic step per lens switch avoids re-batching as the eye moves.
var long_lens := false

func set_detail_lens(degrees: float) -> void:
	var narrow := degrees < (52.0 if long_lens else 42.0)
	if narrow == long_lens: return
	long_lens = narrow
	if finish_quality in ["low","medium"]: return
	for chunk in chunks.values():
		for node in chunk.get_children():
			if node.has_meta("lens_reach"):
				_apply_detail_range(node)


func _apply_detail_range(node: MultiMeshInstance3D) -> void:
	var reach: Vector2 = node.get_meta("lens_reach")
	node.visibility_range_end = reach.y if long_lens else reach.x


func _finish_range(node: MultiMeshInstance3D) -> void:
	var part: String = node.get_meta("italianate")
	# Roof profiles and storey-spanning piers define the silhouette. Keep them with
	# the building in every preset, including when fine kit is out of range.
	if part in ["ArcadePier","OrielSeam","OrielApron","FoldedSunFin","CurtainPost","ServiceSpine","SpineRiser","SpineHead","IntakeCap","CourtPier","CourtGable","SlabPier","SlabCoping","PairedBlade","GroupPier","Blade","Transfer","BKCrestDark", "BKCrestLight", "KentPenthouse", "KentCoping", "PWCrown7", "PWCrown8",
			"ScreenCrest", "ScreenBlade", "OutriggerTitanium", "OutriggerLantern",
			"OutriggerPier", "OutriggerTruss", "OutriggerBelt", "ScreenPier", "BKPearl", "BKObsidian",
			"PW7", "ORNBayardPier", "ORNIronCrown", "ORNBayardCrest",
			"PWCityDeck1", "PWFlute1", "SkylineCrown", "HarborCrown", "SkylineLantern", "AvenueLantern", "WafflePenthouse", "HighPlant", "BreuerSummit", "OffsetPlant", "BreuerRib", "AvenuePier", "AvenueSpine", "WafflePier", "ExchangeFin", "PrismCoping"]:
		node.visible = true
		node.visibility_range_end = 0.0
		return
	var garden := part.begins_with("Garden") and part!="GardenPorch"
	var fine := part in ["Scroll","Carving","Dentils"] or garden
	var reach: float = {"low":0.0,"medium":0.0,"high":62.0,"max":85.0,"extreme":105.0,"ultra":130.0}.get(finish_quality,62.0)
	# Millimetre hardware can disappear earlier than a full bay. Extend
	# tower ranges for wide shots and account for the batch centre being
	# halfway up a tall building when the camera is at the kerb.
	if reach>0 and part.begins_with("Boulevard"):
		reach=reach*0.52+node.multimesh.get_aabb().size.length()*0.5
	var period := part in ["MillColumn","LoggiaPost","LoggiaBrow","ShopHood","LoftPanel","SunShelf","RetailTray","FlexPortal","GardenPorch","DockStripe","Walkway","Brow","DropOff"] or part in DISTRICT_PARTS or part.begins_with("PW") or part.begins_with("IND")
	if reach>0.0 and (period or part in TOWER_PARTS):
		var large := period or part in ["ParkCase","GridReveal","VaultLiner","VaultLegs","PetalSill","FoldEdge","DiagridNode","FacetFin","RoofFins","RoofVent","HarborTransom","BronzeCap","StoneMarquee","CableMarquee"]
		reach = {"high":550.0,"max":650.0,"extreme":750.0,"ultra":850.0}.get(finish_quality,550.0)
		if not large: reach *= 0.75
		# The shader carries dock doors, vents and warehouse windows at distance.
		if part.begins_with("INDDock"): reach *= 0.12
		if part in ["PWCastApron","PWCastVent"]: reach *= 0.40
		if part in ["PWStile1","PWInfill","PWVisor","PWCoping"]: reach *= 0.22
		reach += node.multimesh.get_aabb().size.length()*0.5
	node.visible = reach>0.0 and not (garden and finish_winter)
	node.visibility_range_end = maxf(1.0,reach*(0.62 if fine else 1.0))
	node.visibility_range_end_margin = 3.0
	# Focus on street-facing relief and large window surrounds.
	# Do not multiply the visibility of gardens or individual fittings.
	if part in ["ParkCase","GridReveal","VaultLiner","PetalSill","RoofFins","RoofVent","FacetFin","BronzeCap","PW1","PW2","PW3","PW4","PW5","PW6","PWStile1","PWInfill","PWVisor","PWCoping","PWCastApron","PWCastVent","PWLintel7","PWLoggia8","PWGallery8","ORNIronArch","ORNIronGallery","ORNBayardTracery"]:
		var base := node.visibility_range_end
		var extra := minf(170.0,0.75*reach)
		node.set_meta("lens_reach",Vector2(base,base+extra))
		_apply_detail_range(node)

func set_finish_quality(quality: String, winter: bool) -> void:
	if quality==finish_quality and winter==finish_winter: return
	var season_only := quality==finish_quality
	finish_quality=quality
	finish_winter=winter
	if not season_only: mason.requality()
	for chunk in chunks.values():
		for node in chunk.get_children():
			# (winter is nothing to any part but the gardens': going through all of them took ~30 ms, twice a year)
			if node.has_meta("italianate") and (not season_only or node.get_meta("italianate").begins_with("Garden")): _finish_range(node)

# The wall shader also draws the filtered 80 mm cap. Retire the projecting
# profile per module as it approaches one pixel, including on tall batches.
var transom_material: ShaderMaterial
var mullion_material: ShaderMaterial

# Reuse the Blender pressure-cap profile vertically. Its X axis runs the
# length of the extrusion. Close the horizontal module's 3 mm end joint
# before stretching it up a tier. Keep the gasket behind the metal face.
func _mullion_material() -> ShaderMaterial:
	if mullion_material == null:
		var shader := Shader.new()
		shader.code = """
shader_type spatial;
global uniform float pixel_share;
varying float resolved;
void vertex() {
	if (abs(VERTEX.x)>0.49) VERTEX.x = sign(VERTEX.x)*0.5;
	float depth = max(0.01,-(MODELVIEW_MATRIX*vec4(VERTEX,1.0)).z);
	float px = 0.086*length(MODEL_MATRIX[1].xyz)*0.5*VIEWPORT_SIZE.y/pixel_share*abs(PROJECTION_MATRIX[1][1])/depth;
	// Average the silver bevel, dark seal and metal web before they
	// collapse into alternating bright and dark samples on a single line.
	resolved = smoothstep(1.3,3.4,px);
	float profile = smoothstep(0.24,0.56,px);
	VERTEX.y *= profile * clamp(1.03/max(px,0.01),1.0,1.55);
	VERTEX.z *= profile;
	vec3 front = vec3(0.0,0.0,1.0);
	// Imported side normals can have a small negative Z after mesh compression.
	if (NORMAL.z > -0.5) NORMAL = normalize(mix(front,NORMAL,resolved));
}
void fragment() {
	ALBEDO = mix(vec3(0.105,0.138,0.162),COLOR.rgb,resolved);
	SPECULAR = mix(0.22,0.5,resolved);
	METALLIC = mix(0.18,0.55,resolved);
	ROUGHNESS = mix(0.66,0.38,resolved);
}
"""
		mullion_material = ShaderMaterial.new()
		mullion_material.shader = shader
	return mullion_material


func _transom_material() -> ShaderMaterial:
	if transom_material == null:
		var shader := Shader.new()
		shader.code = """
shader_type spatial;
global uniform float pixel_share;
void vertex() {
	float depth = max(0.01, -MODELVIEW_MATRIX[3].z);
	float pixels = 0.08 * 0.5 * VIEWPORT_SIZE.y/pixel_share * PROJECTION_MATRIX[1][1] / depth;
	float profile = smoothstep(1.2, 2.1, pixels);
	VERTEX.yz *= profile;
}
void fragment() {
	ALBEDO = COLOR.rgb;
	METALLIC = 0.60;
	ROUGHNESS = 0.34;
}
"""
		transom_material = ShaderMaterial.new()
		transom_material.shader = shader
	return transom_material

var rib_material: ShaderMaterial

func _rib_material() -> ShaderMaterial:
	if rib_material == null:
		var shader := Shader.new()
		shader.code = """
shader_type spatial;
global uniform float pixel_share;
render_mode cull_disabled;
void vertex() {
	// BreuerRib has a deep 82-142 mm slot. Merge its inner lips once
	// the opening falls below a pixel, retaining the outer silhouette.
	float depth = max(0.01,-(MODELVIEW_MATRIX * vec4(VERTEX,1.0)).z);
	float px = 0.5 * VIEWPORT_SIZE.y/pixel_share * abs(PROJECTION_MATRIX[1][1]) * length(MODEL_MATRIX[0].xyz) / depth;
	float detail = smoothstep(0.45,1.45,0.11*px);
	if (abs(VERTEX.x)<0.1) {
		VERTEX.x *= detail;
	}
	// Integrate the occluded seam into the distant concrete.
	COLOR.rgb *= mix(0.87,1.0,detail);
}
void fragment() {
	ALBEDO = COLOR.rgb;
	ROUGHNESS = 0.61;
}
"""
		rib_material=ShaderMaterial.new()
		rib_material.shader=shader
	return rib_material


# A mesh with nothing wider than `half` metres either side. The balcony's floor and front stood 3 cm out of its side screens'
# faces, and drew a pale ghost of themselves on them.
static func _slimmed(from: Mesh, half: float) -> ArrayMesh:
	var out := ArrayMesh.new()
	for surface in from.get_surface_count():
		var a := from.surface_get_arrays(surface)
		var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX]
		for i in v.size(): v[i].x = clampf(v[i].x, -half, half)
		a[Mesh.ARRAY_VERTEX] = v
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, a)
		out.surface_set_material(surface, from.surface_get_material(surface))
	return out


func _load_finish_meshes() -> void:
	if finish_meshes.is_empty():
		for library in ["neighborhood","cafe_pair","italianate","glass_details","tower_details","postwar","industrial","skyline","piers","district","high_plant","terraced_plant","shaft_details","midrise","office_bays"]:
			var scene := load("res://kit/"+library+".glb") as PackedScene
			if not scene: continue
			var model := scene.instantiate()
			for child in model.find_children("*","MeshInstance3D",true,false):
				if library in ["neighborhood","district","terraced_plant","skyline","high_plant","shaft_details","midrise","office_bays"] or child.name in ["PW5","PWCityDeck1","PWFlute1","PWStile1"]:
					for surface in child.mesh.get_surface_count():
						var stone := child.mesh.surface_get_material(surface) as StandardMaterial3D
						if stone: stone.vertex_color_use_as_albedo=true
				for surface in child.mesh.get_surface_count(): child.mesh.surface_set_material(surface, _own(child.mesh.surface_get_material(surface)))
				finish_meshes[str(child.name)]=_slimmed(child.mesh,1.858) if child.name=="PWLoggia8" else child.mesh
			model.free()
		if finish_meshes.has("HarborTransom"):
			finish_meshes["HarborMullion"] = finish_meshes["HarborTransom"]

func _finish_cell(chunk: MeshInstance3D, batch: Dictionary = finish_batch) -> void:
	if batch.is_empty(): return
	_load_finish_meshes()
	for part in batch:
		if not finish_meshes.has(part): continue
		var instances: Array = batch[part]
		# A 120 m cell can keep several distant banks of fine hardware
		# alive for one nearby facade. Give only these parts smaller bounds.
		if part.begins_with("Boulevard") or part.begins_with("INDDock"):
			var groups := {}
			for item in instances:
				var at: Vector3 = item[0].origin
				var key := Vector2i(floori(at.x/40.0),floori(at.z/40.0))
				if not groups.has(key): groups[key]=[]
				groups[key].append(item)
			for group in groups.values(): _finish_group(chunk,part,group)
		else:
			_finish_group(chunk,part,instances)
	batch.clear()


func _finish_group(chunk: MeshInstance3D, part: String, instances: Array) -> void:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	_filled(mm, finish_meshes[part], _rows(instances))
	var node := MultiMeshInstance3D.new()
	node.multimesh=mm
	if part in ["ArcadePier","OrielSeam","OrielApron","FoldedSunFin","CurtainPost"]:
		node.lod_bias=32.0
	if part=="BreuerRib":
		node.material_override=_rib_material()
		# Unit-height geometry stretches across many floors. Simplifying
		# the tiny lip triangles creates metre-wide holes after scaling.
		node.lod_bias=32.0
	if part=="HarborMullion":
		node.material_override=_mullion_material()
		node.lod_bias=32.0
	if part=="HarborTransom":
		node.material_override=_transom_material()
		node.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if part in ["PWInfill","PWCoping","PWCastApron","PWCastVent"]:
		# Pans sit against the wall. Only the projecting blades need
		# to cast shadows in the cascades.
		node.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if part in ["Scroll", "Carving", "Dentils", "HarborTransom", "HarborMullion"]:
		node.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
	node.set_meta("italianate",part)
	_finish_range(node)
	_hang(node, part)
	chunk.add_child(node)

# Place the opening and the four-riser stoop on the same bay center.
func _door_fraction(length: float, fam: String, seed: float, p: Vector2, t: Vector2) -> float:
	if (length<=9.0 and not fam.begins_with("italianate")) or fam.get_slice("#",0) in ORNATE: return 0.5
	if fam.get_slice("#",0)=="garden":
		# The porch, steps and upper stair windows share a centre line.
		var count := maxi(1,floori(length/float(style_info[fam].bay)))
		if count<3: return 0.5
		var x := (maxi(1,floori(count*0.25))+0.5)/count
		return x if seed<0.5 else 1.0-x
	if fam.begins_with("italianate"):
		var count := maxi(1,floori(length/float(style_info[fam].bay)))
		var start := floori(count*0.25)
		var preferred := start if seed<0.5 else count-1-start
		var fallback := (preferred+0.5)/count
		if streets==null: return fallback
		var normal := Vector2(t.y,-t.x)
		for offset in count:
			var index := posmod(preferred+offset*(1 if seed<0.5 else -1),count)
			var fraction := (index+0.5)/count
			if streets.stoop_fits(p+t*length*fraction+normal,t): return fraction
		return fallback
	return 0.25 if seed<0.5 else 0.75

const ROW_WINDOWS := preload("res://rowhouse_windows.gd").PARTS

# A shallow iron guard with returned ends and two consoles. Its stone bed
# runs beneath the actual window sill, including a widened central opening.
func _row_guard(mb: MB, p: Vector2, t: Vector2, x: float, sill: float, hw: float, trim: Color) -> void:
	var half := hw + 0.19
	var iron := _lin("292f30")
	iron.a = 0.0
	var axis := Vector3(t.x,0,-t.y)
	var n := Vector3(t.y,0,t.x)
	var at := p+t*x
	var rear := g3(at.x,at.y,sill-0.10)
	var front := rear+n*0.51
	_relief(mb,p,t,x,half*2.0+0.12,sill-0.225,sill-0.11,0.57,trim)
	for side in [-1,1]:
		var off := axis*half*float(side)
		_relief(mb,p,t,x+float(side)*hw*0.85,0.14,sill-0.44,sill-0.225,0.36,trim,1)
		for i in 4:
			var a := rear+off+n*(i*0.1275)
			_bar(mb,a,a+Vector3.UP*0.87,0.027,iron)
		for h in [0.09,0.87]:
			var lift := Vector3.UP*float(h)
			_bar(mb,rear+off+lift,front+off+lift,0.044,iron)
	var intervals := ceili(2.0*half/0.125)
	for i in intervals+1:
		var foot := front+axis*half*(2.0*i/intervals-1.0)
		_bar(mb,foot,foot+Vector3.UP*0.87,0.027,iron)
	for h in [0.09,0.74,0.87]:
		var center := front+Vector3.UP*float(h)
		_bar(mb,center-axis*half,center+axis*half,0.046 if h==0.87 else 0.03,iron)

# Blender X runs along the wall, -Y projects out and Z rises from the sill.
# Mirror the masonry opening adjustments in walls.gdshader, leaving grade to
# the existing residential portals and the player's storefronts.
func _row_windows(mb: MB, p: Vector2, e: Vector2, base: float, top: float, fam: String,
		seed: float, trim: Color, wall: Color, oriel: bool, balconies: bool) -> void:
	var style := fam.get_slice("#",0)
	var row := FAC.row(fam)
	var length := e.length()
	var count := maxi(1, floori(length / float(row.bay)))
	var span := length / count
	var t := e / length
	var axis := Vector3(t.x,0,-t.y)
	var outward := Vector3(t.y,0,t.x)
	var attic := floori((top - 1.05) / FLOOR_M)
	# Keep cut stone in the same family as the wall. The concrete
	# material multiplies its vertex colour by a dark texture.
	var dressed := trim.lerp(wall,0.24)*1.32
	var carving := trim.linear_to_srgb()
	var sash := Color.WHITE
	if fam=="italianate#limestone":
		# Neutralize the warm cast of the concrete texture and carved stone.
		dressed = Color(0.55,0.63,0.72)*trim.get_luminance()*1.85
		dressed.a = 0.0      # (so that kit.gdshader does not do it again)
		carving = Color(0.64,0.72,0.81)
		sash = Color(0.57,0.77,0.91)
	var colors := [dressed, dressed*0.85, wall*1.2, _lin(row.frame)]
	var coords: Array = ROW_WINDOWS[style][0]
	var faces: Array = ROW_WINDOWS[style][1]
	var points := PackedVector3Array()
	points.resize(coords.size()/3)
	for j in count:
		var x := (j+0.5)*span
		var hw := span*float(row.ww)*0.5
		if length>12.0 and count>=5 and count%2==1 and j==count/2:
			hw = minf(hw*1.35,span*0.36)
		if oriel and absf(x-length*0.5)<minf(1.95,length*0.38)+hw: continue
		for level in range(maxi(1,ceili(base/FLOOR_M)),attic+1):
			var low := (float(row.wc)-float(row.wh)*0.5)*FLOOR_M
			var high := low+float(row.wh)*FLOOR_M
			if length>12.0:
				if level==1 and top>4.0*FLOOR_M and seed>0.3: high+=0.22
			# Drop attic heads clear of the projecting cornice.
			if level==attic and attic>=2:
				high=FLOOR_M-1.37
				low=0.47
			var sill := level*FLOOR_M+low
			if sill-0.25<base or level*FLOOR_M+high>top: continue
			var pos := p+t*x
			var origin := g3(pos.x,pos.y,sill)
			if style=="italianate":
				_finish("Sash",origin,t,hw/0.7,(high-low)/2.1,sash)
				_finish("Carving",g3(pos.x,pos.y,level*FLOOR_M+high-2.1),t,hw/0.7,1.0,carving)
				# Stable positions across graphics changes, with uncluttered
				# attic windows and no planters through balcony rails.
				if not balconies and level<attic and (j+2*level+int(seed*7))%4==0:
					var variant := str((j+level+int(seed*13))%2)
					var w := minf(1.28,hw/0.7)
					_finish("Box"+variant,origin,t,w)
					_finish("Garden"+variant,origin,t,w)
			var center_bay := absf(x-length*0.5)<span*0.51
			if oriel: center_bay = absf(x-length*0.5)<minf(1.95,length*0.38)+hw+span
			var parlor := style=="brick" and level==1 and count>=3
			if center_bay and (parlor or balconies) and level<attic and sill-0.44>=base:
				_row_guard(mb,p,t,x,sill,hw,dressed)
			# A semicircular head keeps its radius even on a shorter attic sash.
			var spring := 1.39 if style=="queenanne" else 2.1
			var head := minf(hw, (high-low)*0.82) if style=="queenanne" else 0.0
			var scale_z := (high-low-head)/spring
			for k in points.size():
				var z: float = coords[k*3+2]
				var rise := minf(z,spring)*scale_z + maxf(0.0,z-spring)*(head/0.71 if head>0.0 else 1.0)
				points[k]=origin+axis*(float(coords[k*3])*hw/0.7)-outward*float(coords[k*3+1])+Vector3.UP*rise
			for k in range(0,faces.size(),4):
				var a := points[faces[k]]
				var b := points[faces[k+1]]
				var c := points[faces[k+2]]
				var normal := (b-a).cross(c-a).normalized()
				mb.tri(band_mat,a,b,c,normal,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,colors[faces[k+3]])

const TOWERS := ["terraces","recessed","parkstone","fluted","sculpted","harbor","veil","facet","vault","petal","exchange","prism"]
var terrace_glass: StandardMaterial3D
var ceramic: ShaderMaterial
var pier_metal: ShaderMaterial

# Keep the same floor datum through setbacks. Only the exposed faces get
# projecting work, clear of the storefront or two-storey lobby below.
# One Blender module per shader bay. Skip occupied ground floors and
# double-height office entrances, keeping the floor grid through setbacks.
# Test the whole apron, including concave lot lines and returning wings.
# An urban loft with no setback keeps a single street loading elevation.
static func _loading_faces(ring: PackedVector2Array, lot: PackedVector2Array, exposed: Array, modern: bool) -> Dictionary:
	var depths := {}
	var best := -1
	var score := 0.0
	for i in ring.size():
		var edge := ring[(i+1)%ring.size()]-ring[i]
		var length := edge.length()
		if not exposed[i] or length<13.8: continue
		var t := edge/length
		var out := Vector2(t.y,-t.x)
		var a := ring[i]+t*1.5+out*0.05
		var b := a+t*(length-3.0)
		var depth := 0.0
		if lot.size()>=3 and Geometry2D.is_point_in_polygon((a+b)*0.5,lot):
			for reach: float in [36.0,30.0,24.0,18.0,15.0,12.0,9.0,6.0]:
				var d: Vector2 = out*(reach+0.5)
				var apron := PackedVector2Array([a,b,b+d,a+d])
				if Geometry2D.clip_polygons(apron,lot).is_empty() and Geometry2D.intersect_polygons(apron,ring).is_empty():
					depth=reach
					break
		depths[i]=depth
		var rank := length*(1.0+depth)
		if rank>score:
			best=i
			score=rank
	if best<0: return {}
	var faces := {}
	faces[best]=depths[best]
	if modern and float(depths[best])>=30.0:
		var axis := (ring[(best+1)%ring.size()]-ring[best]).normalized()
		for i in depths:
			var edge := ring[(i+1)%ring.size()]-ring[i]
			if float(depths[i])>=30.0 and edge.normalized().dot(axis)<-0.98:
				faces[i]=depths[i]
				break
	return faces


var apron_mat: ShaderMaterial

func _apron() -> void:
	if apron_mat!=null: return
	var source = streets if streets!=null else preload("res://streets.gd").new()
	apron_mat=source._ground_mat("concrete_floor_02",5.8,Color(0.92,0.91,0.89),0.32,{"apron":1.0,"desat":0.87})
	if streets==null: source.free()


func _truck_court(mb: MB, p: Vector2, e: Vector2, depth: float) -> void:
	var length := e.length()
	var t := e/length
	var n := Vector2(t.y,-t.x)
	var z := KERB_H+0.055
	var count := floori(length/4.6)
	var pitch := length/count
	var yellow := Color(0.87,0.59,0.075)
	var joint := Color(0.12,0.13,0.14)
	# One textured surface per court replaces the raised paint and joints.
	# The same shader handles rain and snow as on the adjoining pavement.
	_apron()
	var a := p+t*1.5
	var b := p+e-t*1.5
	var c := b+n*depth
	var d := a+n*depth
	mb.quad(apron_mat,g3(a.x,a.y,z),g3(b.x,b.y,z),g3(c.x,c.y,z),g3(d.x,d.y,z),Vector3.UP,
		[Vector2(1.5,0),Vector2(length-1.5,0),Vector2(length-1.5,depth),Vector2(1.5,depth)],Vector2(length,depth))
	for edge in [[b,c],[c,d],[d,a]]:
		var u: Vector2 = edge[0]
		var v: Vector2 = edge[1]
		var normal := (v-u).normalized().orthogonal()*-1.0
		mb.quad(band_mat,g3(u.x,u.y,KERB_H),g3(v.x,v.y,KERB_H),g3(v.x,v.y,z),g3(u.x,u.y,z),Vector3(normal.x,0,-normal.y),ZUV,Vector2.ZERO,joint)
	if depth<15:
		for j in range(1,count-1):
			if j%3==0: continue
			for side in [-1,1]:
				var x: float = (j+0.5)*pitch+side*1.93
				_relief(mb,p+n*0.44,t,x,0.14,z,z+1.04,0.14,yellow)
	# Open mouth for maneuvering. Side rails end well short of the drive.
	if depth<12: return
	for x in [1.65,length-1.65]:
		var start: Vector2 = p+t*x+n*1.2
		var run := depth-4.2
		var posts := ceili(run/2.6)
		for j in posts+1:
			_relief(mb,start+n*(run*j/posts),t,0,0.1,z,z+1.95,0.1,joint)
		for y in [0.27,1.8]:
			_relief(mb,start,t,0,0.07,z+y,z+y+0.07,run,joint)
		for j in floori(run/0.23):
			_relief(mb,start+n*(j*0.23),t,0,0.035,z+0.13,z+1.9,0.035,joint)


# Origin is on the outside face. All lengths are fitted between corners.
static func _framed_bays(bays: int, vault: bool) -> Array:
	if bays<4: return []
	return [1,bays-3] if bays>=8 and vault else [floori((bays-2)*0.5)]


# Stock apartment fronts share the Build Desk's bay grid, but the upper
# sash can be shortened or omitted by the shader under the cornice. Fit
# simple stone returns to those openings in the existing cornice batch.
func _brick_reveals(mb: MB, p: Vector2, e: Vector2, top: float, fam: String, wall: Color, trim: Color, seed: float) -> void:
	var length := e.length()
	var row := FAC.row(fam)
	var count := floori(length/float(row.bay))
	if count<3 or top<4.0*FLOOR_M or top>45.0: return
	var span := length/count
	var t := e/length
	var attic := floori((top-1.05)/FLOOR_M)
	var stone := trim.lerp(wall,0.26)*1.25
	var return_color := wall.lerp(trim,0.13)*1.22
	var center := floori(count*0.5)
	# Broader elevations already have paired piers and stepped gables.
	# On narrow tenements, use narrower versions of those Blender piers
	# to anchor just the outside jambs, clear of quoins and corner trim.
	if count<5:
		for x in [0.25,length-0.25]:
			var at := p+t*float(x)
			_finish("CourtPier",g3(at.x,at.y,FLOOR_M),t,0.48,top-FLOOR_M-0.35,return_color.linear_to_srgb())
	for level in range(1,attic+1):
		var low := (level+float(row.wc)-0.5*float(row.wh))*FLOOR_M
		var high := low+float(row.wh)*FLOOR_M
		if length>12.0:
			if level==1 and seed>0.3: high+=0.22
			if level==attic and attic>=3 and seed<0.7: low=high-0.55*(high-low)
		high=minf(high,top-1.16)
		if high-low<0.78: continue
		for j in count:
			var x := (float(j)+0.5)*span
			var hw := span*float(row.ww)*0.5
			if length>12.0 and count>=5 and count%2==1 and j==center:
				hw=minf(1.35*hw,span*0.36)
			# Deep drip edge at the sill. On the first residential
			# floor return the head down both sides of the opening.
			_relief(mb,p,t,x,2.0*hw+0.30,low-0.15,low,0.245,stone)
			if level==1:
				for side in [-1.0,1.0]:
					_relief(mb,p,t,x+float(side)*(hw+0.077),0.15,low,high,0.132,return_color)
				_relief(mb,p,t,x,2.0*hw+0.40,high,high+0.21,0.30,stone,2)
			else:
				_relief(mb,p,t,x,2.0*hw+0.18,high,high+0.17,0.15,stone.lerp(return_color,0.48))


# Two systems for generated mid-rises. Preserve some open grids and the
# wider-spaced stock piers, with a stable choice across all sides of a lot.
func _cast_front(p: Vector2, e: Vector2, base: float, top: float, fam: String, ground: int,
		wall: Color, trim: Color, roll: float) -> bool:
	var fluted := fam.begins_with("waffle")
	var count := floori(e.length()/style_info[fam].bay)
	if count<2 or roll<0.19: return false
	var lobby := 2 if ground==G_LOBBY and top>4*FLOOR_M else 1
	var first := maxi(ceili(base/FLOOR_M-0.001),lobby)
	var last := floori((top+0.10)/FLOOR_M)
	if last-first<2: return false
	var axis := e.normalized()
	var span := e.length()/count
	var stone := wall.lerp(trim,0.42).linear_to_srgb()
	if fluted:
		var foot := first*FLOOR_M
		var height := top-foot-0.10
		for j in count+1:
			var offset := clampf(j*span,0.39,e.length()-0.39)
			var at := p+axis*offset
			_finish("PWCastFlute",g3(at.x,at.y,foot),axis,1.0,height,stone)
		# The vertical system keeps each sill and the head below in
		# register. Stop before any partial floor under the roof.
		var metal := Color("86715c") if fam=="waffle" else Color("757c81")
		for j in count:
			var at := p+axis*((j+0.5)*span)
			var spare := top-last*FLOOR_M
			if spare>1.35:
				# Keep a continuous head above the top occupied floor. Fit
				# a louver bank into the otherwise blank mechanical frieze.
				_finish("PWCastVent",g3(at.x,at.y,last*FLOOR_M+0.24),axis,span,spare-0.50,metal)
			for level in range(first+1,last):
				_finish("PWCastApron",g3(at.x,at.y,level*FLOOR_M),axis,span,1,metal)
	else:
		# A continuous sculpted beam, split at structural bay lines.
		# Pair storeys on long elevations to keep the composition quiet.
		var stride := 2 if roll<0.48 or count>=8 else 1
		for j in count:
			var at := p+axis*((j+0.5)*span)
			for level in range(last-1,first-1,-stride):
				_finish("PWBeam",g3(at.x,at.y,level*FLOOR_M),axis,span,1,stone)
	return true


# The same bay grid and metre datum as the wall shader. Work in complete
# bays and keep finishes above shops, lobbies and the current wing's base.
func _midrise_face(fam: String, p: Vector2, e: Vector2, base: float, top: float, ground: int,
		roof: bool, wall: Color, trim: Color, seed: float) -> void:
	var key := fam.get_slice("#",0)
	if key not in ["brick","roman","ind1","ind2","vault","clinic","veil","podium"]: return
	var length := e.length()
	var bays := floori(length/style_info[fam].bay)
	if bays<2: return
	var t := e/length
	var span := length/bays
	var start := maxf(base,FLOOR_M)
	if ground==G_LOBBY and top>4.0*FLOOR_M: start=2.0*FLOOR_M
	var high := top-0.14
	if high-start<2.0: return
	var first := ceili((start-0.001)/FLOOR_M)
	var last := floori((top+0.001)/FLOOR_M)
	match key:
		"brick":
			# Frame paired end rooms, leaving the stair window in the
			# centre. A wider block can carry two shallow stepped gables.
			if bays<5 or top-start<6.0: return
			var tone := wall.lerp(trim,0.12).linear_to_srgb()
			var groups := [1,bays-3] if bays>=8 and seed<0.62 else [floori((bays-2)*0.5)]
			for j in groups:
				for k in [j,j+2]:
					var at := p+e*(float(k)/bays)
					_finish("CourtPier",g3(at.x,at.y,start),t,1.0,top-start,tone)
				if roof:
					var at := p+e*((float(j)+1.0)/bays)
					_finish("CourtGable",g3(at.x,at.y,top-0.22),t,span*2.14,1.0,tone)
		"roman","ind1","ind2":
			if key!="roman" and ground==G_LOADING: return
			# Paired factory bays retain the steel frame on conversions.
			# On the arched loft front, break below the upper arcade.
			if key!="roman":
				for j in range(1,bays,2):
					var at := p+e*(float(j)/bays)
					_finish("MillColumn",g3(at.x,at.y,start),t,1.0,high-start)
			var stride := 2 if key=="roman" else 1
			for j in bays:
				var at := p+e*((j+0.5)/bays)
				for f in range(first+1,mini(last,12),stride):
					_finish("LoftPanel",g3(at.x,at.y,f*FLOOR_M),t,span,1.0)
		"veil","clinic":
			# A continuous brise-soleil on the clinic. Banks of shorter
			# shelves set between alternating vertical screen supports.
			var clinic := key=="clinic"
			var coating := Color("a59478") if fam=="clinic#warm" else Color("8798a5")
			if not clinic: coating=trim.linear_to_srgb().lerp(Color("aba797"),0.32)
			var groups := 1 if clinic else maxi(1,roundi(bays/5.0))
			for j in groups:
				var left := roundi(float(j)*bays/groups)
				var right := roundi(float(j+1)*bays/groups)
				var at := p+e*(0.5*(left+right)/bays)
				var width := (right-left)*span
				if not clinic:
					var edge := p+e*((left+0.05)/bays)
					_finish("LoggiaPost",g3(edge.x,edge.y,start),t,0.62,high-start,coating)
				for f in range(first+1+(j%2),last,1 if clinic else 2):
					_finish("SunShelf",g3(at.x,at.y,f*FLOOR_M-0.22),t,width,1.0,coating)
		"vault","podium":
			if bays<4: return
			var vault := key=="vault"
			var tone := wall.lerp(Color(0.68,0.64,0.58),0.56 if vault else 0.25).linear_to_srgb()
			for j in _framed_bays(bays,vault):
				for k in [j,j+2]:
					var at := p+e*(float(k)/bays)
					_finish("LoggiaPost",g3(at.x,at.y,start),t,1.2,high-start,tone)
				var at := p+e*((float(j)+1.0)/bays)
				for f in range(first+2,last+1,2 if vault else 3):
					_finish("LoggiaBrow",g3(at.x,at.y,f*FLOOR_M-0.31),t,span*2+0.48,1.0,tone)


# Loading coordinates in CUSTOM0.z also select the doorway treatment in walls.gdshader.
# Trade Court has drive-in suites. A deep distribution apron keeps dock-high doors.
static func _freight_code(key: String, grade: bool) -> float:
	if key=="flex": return -4.0
	if key=="distribution": return -5.0 if grade else -6.0
	return -3.0 if grade else -2.0

func _freight_front(mb: MB, key: String, p: Vector2, t: Vector2, length: float, base: float, top: float, ground: int, door: float, wall: Color, paint: Color, bay: float, apron: float) -> void:
	if top-base<3.2 or length<4.6: return
	var color := paint.linear_to_srgb()
	var loading := ground==G_LOADING
	var count := maxi(1,floori(length/(4.6 if loading else bay)))
	var step := length/count
	var body := wall.lerp(paint,0.28).linear_to_srgb()
	if mb.custom_depth and not loading and door<0: return
	if key=="flex":
		if door>=2.3 and length-door>=2.3:
			var at := p+t*door
			_finish("FlexPortal",g3(at.x,at.y,0),t,1,1,color)
		if loading:
			# Each entry needs a drive-in bay beside it and a clear end bay.
			# Keep the same three-bay rhythm as ground_floor in walls.gdshader.
			for j in range(0,count-2,3):
				var at := p+t*((j+0.5)*step)
				_finish("FlexPortal",g3(at.x,at.y,0),t,1,1,color)
				_relief(mb,p,t,(j+0.5)*step,4.38,3.16,minf(top,4.24),0.19,color)
		for j in range(0,count-2 if loading else count,3):
			var x := j*step+0.22
			_relief(mb,p,t,x,0.42,maxf(base,3.2 if loading or door>=0 else 0.0),top,0.25,body)
		_relief(mb,p,t,length*0.5,length,top-0.45,top,0.31,color)
	elif key=="distribution":
		var panels := maxi(1,roundi(length/bay))
		for j in panels:
			var at := p+t*((j+0.5)*length/panels)
			_finish("DockStripe",g3(at.x,at.y,top-0.26),t,length/panels/9.2,1,color)
		for j in range(1,count,2 if loading else 1):
			_relief(mb,p,t,j*step,0.18,maxf(0.0,base),top-0.50,0.12,body)
		# A customer entrance in the first blank bay, away from the truck stream.
		if loading and count>=3 and top>=3.45:
			var at := p+t*(0.5*step)
			_finish("FlexPortal",g3(at.x,at.y,0),t,1,1,color)
			_relief(mb,p,t,step*0.5,step,3.18,minf(top-0.5,4.18),0.17,body)
			_relief(mb,p,t,step*0.5,step,3.20,3.42,1.32,color)
	elif loading and count>=3 and top>=4.95:
		# Keep the canopy above the shutter boxes. No posts in turning space.
		var reach := minf(3.2,apron*0.25) if apron>0 else 1.05
		_relief(mb,p,t,length*0.5,length-2*step,4.51,4.75,reach,color)
		for j in range(1,count,2):
			_relief(mb,p,t,j*step,0.18,4.24,4.51,reach*0.82,body)
	else:
		for j in range(1,count,2):
			_relief(mb,p,t,j*step,0.34,base,top,0.32,color)
		_relief(mb,p,t,length*0.5,length,top-0.40,top-0.21,0.66,color)

func _neighborhood(mb: MB, key: String, p: Vector2, e: Vector2, base: float, top: float, door: float, ground: int, roof: bool, paint: Color, seed: float, wall: Color, bay: float, apron: float) -> void:
	var length := e.length()
	if length<2.8: return
	var t := e/length
	var center := p+e*0.5
	var entrance := p+t*door
	var color := paint.linear_to_srgb()
	match key:
		"strip":
			if ground!=G_SHOP or top<3.45: return
			# Match both the shop shader and the physical storefront mullions.
			var shops := unit_count(length)
			var unit := length/shops
			for j in shops:
				var at := p+t*(unit*(j+0.5))
				# Keep the fascia below the sign band. Use the shallow hood
				# between painted trays and leave a joint at every lease line.
				if (j+floori(seed*5))%3==1:
					_finish("ShopHood",g3(at.x,at.y,2.60),t,unit-0.22,1,color)
				else:
					var sign := Color("e0bd89") if j%3==0 and mb.desk_trim.a==0 else color
					_finish("RetailTray",g3(at.x,at.y,2.61),t,(unit-0.22)/6.0,0.46,sign)
		"garden":
			var porch := door>=2.1 and length-door>=2.1 and top>=3.55
			if porch: _finish("GardenPorch",g3(entrance.x,entrance.y,0),t,1,1,color)
			if mb.custom_depth: return
			var bays := maxi(1,floori(length/bay))
			var step := length/bays
			# Group living rooms between brick piers, with a continuous belt
			# above the base. Keep the porch clear of the ground-floor windows.
			var group := 2 if seed<0.5 else 3
			if base<0.5 and top>FLOOR_M+0.3:
				_relief(mb,p,t,length*0.5,length,FLOOR_M-0.14,FLOOR_M+0.12,0.33,wall.lerp(paint,0.33).linear_to_srgb())
			for j in range(group,bays-1,group):
				_relief(mb,p,t,j*step,0.48,maxf(base,FLOOR_M),top,0.24,wall.linear_to_srgb())
			if roof and length>=6:
				_relief(mb,p,t,length*0.5,length,top-0.32,top-0.10,0.38,paint.lerp(wall,0.38).linear_to_srgb())
			if porch and bays>=3 and top>5:
				var x := (floorf(door/step)+0.5)*step
				var coping := top+(0.84 if roof else 0.0)
				var stone := wall.lerp(paint,0.65).linear_to_srgb()
				for side in [-1,1]:
					_relief(mb,p,t,x+float(side)*(step*0.5-0.30),0.53,3.47,coping,0.44,stone)
				_relief(mb,p,t,x,step-0.06,top-0.49,coping,0.42,stone)
				_relief(mb,p,t,x,step,coping-0.13,coping,0.56,color)
				if roof: _relief(mb,p,-t,-x,step-0.06,top,coping,0.12,stone)
		"flex","distribution","ind4":
			_freight_front(mb,key,p,t,length,base,top,ground,door,wall,paint,bay,apron)
		"podium":
			if ground==G_SHOP and length>=6.0:
				var shops := maxi(1,roundi(length/(5.6+seed*2)))
				for j in shops:
					var at := p+e*((j+0.5)/shops)
					_finish("ShopHood",g3(at.x,at.y,3.05),t,length/shops*0.94,1,color)
			var foot := maxf(base,FLOOR_M)
			if top<foot+1.0: return
			if base<0.5: _finish("Transfer",g3(center.x,center.y,foot),t,length,1,color)
			var bays := maxi(1,floori(length/3.15))
			for j in range(3,bays-1,3 if seed<0.5 else 4):
				var at := p+e*(float(j)/bays)
				_finish("GroupPier",g3(at.x,at.y,foot),t,1,top-foot,color)
		"motel","streamline","deck":
			var n := maxi(1,roundi(length/4))
			for level in range(maxi(1,ceili(base/FLOOR_M)),floori((top-1.15)/FLOOR_M)+1):
				var y := level*FLOOR_M
				if key=="motel":
					for j in n:
						var at := p+e*((j+0.5)/n)
						_finish("Walkway",g3(at.x,at.y,y),t,length/n/4,1,color)
				else:
					_finish("Brow" if key=="streamline" else "Transfer",g3(center.x,center.y,y),t,length,1,color)
			if key=="streamline" and door>0 and top>4:
				var end := p+t*0.5
				_finish("Blade",g3(end.x,end.y,2.6),t,1,top-2,color)
		"clinic":
			if door>=3.6 and length-door>=3.6 and top>=3.55:
				_finish("DropOff",g3(entrance.x,entrance.y,0),t,1,1,color)



func _period_face(mb: MB, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, entrance: bool, roof: bool, detailed := true, grade_level := false) -> void:
	var key := fam.get_slice("#",0)
	var industrial := WORKS.has(key)
	var part: String = WORKS[key] if industrial else POSTWAR[key]
	var bay: float = style_info[fam].bay
	var length := e.length()
	if length < bay*0.6: return
	var count := maxi(1,floori(length/bay))
	var axis := e/length
	var number := part.right(1)
	if base<0.5 and industrial and g==G_LOADING and not grade_level and mb.desk_style.get("frontage","")!="metal":
		# Must agree with the fitted loading doors in walls.gdshader.
		var docks := maxi(1,floori(length/4.6))
		for j in range(1,docks-1):
			if j%3==0: continue
			var at := p+e*((j+0.5)/docks)
			_finish("INDDock"+number,g3(at.x,at.y,0),axis)
	elif base<0.5 and not industrial and entrance and g==G_LOBBY and length>=6.6:
		var mid := p+e*0.5
		_finish("PWLobby"+number,g3(mid.x,mid.y,0),axis)
	var start := maxi(1,ceili(base/FLOOR_M-0.001))
	if g==G_LOBBY and top>4*FLOOR_M and key in ["parksouth","avenue","madison","waffle","breuer"]:
		start=maxi(start,2)
	# Project masonry piers between groups of paired windows and carry
	# the steel mullions past the spandrels on the office slab.
	if key in ["avenue","madison","ind1","ind2"] and top>start*FLOOR_M:
		var steel := key in ["avenue","madison"]
		var paint: Color = style_info[fam].trim if steel else style_info[fam].pal[0]
		var half := 0.055 if steel else 0.17
		for j in range(1,count):
			var at := p+e*(float(j)/count)
			var edge := PackedVector2Array([at-axis*half,at+axis*half])
			_band(mb,edge,[true,false],start*FLOOR_M,top,0.27 if steel else 0.35,paint,0,steel)
	if key=="madison" and not detailed and top>start*FLOOR_M+0.2:
		var bronze := fam.ends_with("#bronze")
		var finish := Color(0.67,0.49,0.34) if bronze else Color(0.56,0.62,0.68)
		var metal := Color(0.29,0.18,0.106) if bronze else Color(0.205,0.239,0.26)
		# Only sun-exposed aluminium elevations carry the paired blades.
		# In east/north plan coordinates the outward normal is (axis.y,-axis.x).
		var visor := not bronze and axis.x > 0.30 and length/count >= 3.4
		for j in count:
			var center := p+e*((j+0.5)/count)
			_finish("PWStile1",g3(center.x,center.y,start*FLOOR_M),axis,1.0,top-start*FLOOR_M-0.10,finish)
			if roof:
				_finish("PWCoping",g3(center.x,center.y,top),axis,length/count,1,metal)
			for level in range(start,floori(top/FLOOR_M+0.001)):
				var foot := g3(center.x,center.y,level*FLOOR_M)
				_finish("PWInfill",foot,axis,length/count,1,metal)
				if visor: _finish("PWVisor",foot,axis,length/count,1,metal)
	if not detailed or key in ["flex","distribution"]: return
	var span := length/count
	# PW5 is a complete Blender stone cassette. Its original white tint
	# obscured the wall material at every distance where the kit draws.
	var tone := Color("aaaeb4") if fam=="waffle#ash" else Color("deddd9") if key=="waffle" else Color.WHITE
	for j in count:
		var center := p+e*((j+0.5)/count)
		if roof and not industrial:
			_finish("PWRoof"+number,g3(center.x,center.y,top),axis,length/count/bay)
		var terrace := mini(j,count-1-j)==(1 if count>=6 else 0)
		# Keep corner stacks light. Group the infill between the projecting
		# piers by casting run, with one tint over the entire stack.
		var stack := tone
		if key=="waffle" and count>=6 and j>0 and j<count-1:
			var group := floori(float(j)*maxi(2,roundi(count/3.0))/count)
			var batch := 0.82 + 0.15 * _h("cast:%d:%d" % [group,roundi(length*10.0)])
			stack = Color(tone.r*batch,tone.g*batch,tone.b*batch)
		var module := "PWSash2" if key=="sutton" and not terrace else part
		for floor_index in range(start,floori(top/FLOOR_M+0.001)):
			var origin := g3(center.x,center.y,floor_index*FLOOR_M)
			_finish(module,origin,axis,span/bay,1,stack)
			if module=="PWSash2" and (j*7+floor_index*11)%17==3:
				_finish("PWAC2",origin,axis,span/bay)

# Continuous park-front balconies. The railing follows the same mitered
# perimeter as the slab, including the short segments at curved corners.
func _park_decks(mb: MB, ring: PackedVector2Array, street: Array, party: Array,
		base: float, top: float, fam: String, lobby: bool, final_tier: bool) -> void:
	var n := ring.size()
	var mask := []
	var normals := PackedVector2Array()
	for i in n:
		var e := ring[(i+1)%n]-ring[i]
		mask.append(street[i] and not party[i] and e.length()>0.05)
		normals.append(Vector2(e.y,-e.x).normalized())
	var edge: Color = style_info[fam].trim
	var shade := _lin("40352c" if fam=="parksouth" else "29353b")
	var first := maxi(ceili(base/FLOOR_M-0.001),2 if lobby and top>4*FLOOR_M else 1)
	var last := floori(top/FLOOR_M+0.001)
	for f in range(first,last+1):
		var z := f*FLOOR_M
		_band(mb,ring,mask,z-0.29,z-0.21,1.54,shade)
		_band(mb,ring,mask,z-0.21,z+0.055,1.65,edge)
		_band(mb,ring,mask,z+0.055,z+0.09,1.59,shade)
		# At a setback the lower plate owns the exposed terrace guard.
		if (f==last and final_tier) or (base>0.0 and absf(z-base)<0.01): continue
		for i in n:
			if not mask[i]: continue
			var prev := (i+n-1)%n
			var next := (i+1)%n
			var normal := normals[i]
			var a := ring[i]+1.51*(_miter(normals[prev],normal) if mask[prev] else normal)
			var b := ring[next]+1.51*(_miter(normal,normals[next]) if mask[next] else normal)
			var run := a.distance_to(b)
			var panels := maxi(1,roundi(run/3.6))
			for j in panels:
				var mid := a.lerp(b,(j+0.5)/panels)
				_finish("PWCurve1" if run/panels<2.0 else "PWLoggia1",g3(mid.x,mid.y,z+0.09),(b-a).normalized(),run/panels/3.6)
				if run>7.0 and (j*7+f*3+i)%11<2:
					var seat := mid-normal*1.47
					_finish("PWGarden1",g3(seat.x,seat.y,z+0.09),(b-a).normalized(),run/panels/3.6)
			for end in [prev,next]:
				if mask[end]: continue
				var corner := ring[i] if end==prev else ring[next]
				var center := corner+normal*0.755
				_finish("PWCurve1",g3(center.x,center.y,z+0.09),normal,1.51/3.6)

# Use the same half-diamond spacing as walls.gdshader. Clip the line just
# inside the roof so a flush upper wall has no coping across its glazing.
func _exposed_runs(p: Vector2, e: Vector2, uppers: Array) -> Array:
	var t := e.normalized()
	var inset := Vector2(-t.y,t.x)*0.1
	var runs := [PackedVector2Array([p+inset,p+e+inset])]
	for upper in uppers:
		var next := []
		for run in runs:
			next.append_array(Geometry2D.clip_polyline_with_polygon(run,upper))
		runs = next
	return runs


func _prism_coping(p: Vector2, e: Vector2, top: float, uppers: Array) -> void:
	var t := e.normalized()
	var runs := _exposed_runs(p,e,uppers)
	var pitch := e.length()/maxi(1,roundi(e.length()/18.24))
	for run in runs:
		var a := minf(t.dot(run[0]-p),t.dot(run[-1]-p))
		var length: float = run[0].distance_to(run[-1])
		if length<0.5: continue
		var count := maxi(1,roundi(length*2.0/pitch))
		var span := length/count
		for j in count:
			var at := p+t*(a+(j+0.5)*span)
			_finish("PrismCoping",g3(at.x,at.y,top),t,span)


func _tower_face(mb: MB, p: Vector2, e: Vector2, base: float, top: float, fam: String,
		trim: Color, col: Color, data: Color, finish: Color, detailed := true, rake := {}) -> void:
	var key := fam.get_slice("#",0)
	var length := e.length()
	var t := e/length
	var n := Vector2(t.y,-t.x)
	var lo := maxf(base,2.0*FLOOR_M)
	if top <= lo or length < 1.2 or (key=="prism" and top-lo<=1.0): return
	var bay: float = style_info[fam].bay
	var count := maxi(1,floori(length/bay))
	var span := length/count
	var edge := PackedVector2Array([p,p+e])
	var mask := [true,false]
	var first := ceili(lo/FLOOR_M-0.001)
	var last := floori(top/FLOOR_M+0.001)
	match key:
		"exchange":
			# Recessed spandrels behind continuous paired bronze pressure caps.
			for j in range(1,count):
				var cap_at := p+t*j*span
				for f in range(first,last):
					_finish("BronzeCap",g3(cap_at.x,cap_at.y,f*FLOOR_M),t,1,1,Color("b1bbca") if "#" in fam else Color.WHITE)
				var axis := p+t*j*span
				_band(mb,PackedVector2Array([axis-t*0.056,axis+t*0.056]),mask,lo,top,0.27,col,0,true)
				_band(mb,PackedVector2Array([axis-t*0.10,axis+t*0.10]),mask,lo,top,0.055,trim,0,true)
			for f in range(first,last,12):
				_band(mb,edge,mask,f*FLOOR_M,f*FLOOR_M+0.13,0.34,trim,0,true)
		"prism":
			# Four floors between nodes, displaced half a pitch on odd rows.
			var diamonds := maxi(1,roundi(length/18.24))
			var pitch := length/diamonds
			if pitch>5.0:
				# An authored tier carries its own transfer lines. Stretch the
				# course slightly so its last half diamond meets the coping.
				var origin := lo if detailed else 0.0
				var rise := 4*FLOOR_M
				if detailed:
					var courses := maxi(1,roundi((top-lo)/rise))
					rise=(top-lo)/courses
					_band(mb,edge,mask,lo,lo+0.28,0.4,trim,0,true)
					_band(mb,edge,mask,top-0.28,top,0.4,trim,0,true)
				if rise>1.0:
					for row in range(ceili((lo+1-origin)/rise),ceili((top-1.35-origin)/rise)):
						for j in diamonds:
							var along := (j+0.5*(row%2))*pitch
							if along<0.65: continue
							var hub := p+t*along
							_finish("DiagridNode",g3(hub.x,hub.y,origin+row*rise),t,pitch/18.24,rise/(4*FLOOR_M),trim.linear_to_srgb())
			# Keep the steel perimeter continuous around folded corners.
			for side in [p,p+e]:
				var inset := t*0.19 if side==p else -t*0.19
				_band(mb,PackedVector2Array([side,side+inset] if side==p else [side+inset,side]),mask,lo,top,0.16,trim,0,true)
		"vault","petal":
			if span<2.2: return
			var axis := Vector3(t.x,0,-t.y)
			var out := Vector3(n.x,0,-n.y)
			var mat := band_mat if key=="vault" else ceramic
			for j in count:
				var center := p+t*(j+0.5)*span
				for f in range(first,last):
					var origin := g3(center.x,center.y,f*FLOOR_M)
					if key=="vault":
						# Monolithic arch with a deep soffit, flush joints and a
						# narrow bronze sill. Match the shader's opening exactly.
						var r := span*0.33
						var spring := FLOOR_M*0.91-r
						var foot := FLOOR_M*0.13
						if spring<foot: continue
						_finish("VaultLiner",origin+Vector3.UP*spring,t,r,r)
						_finish("VaultLegs",origin+Vector3.UP*foot,t,r,spring-foot)
						var prev := origin+axis*r+Vector3.UP*foot
						var prev_outer := prev+axis*0.19
						for k in range(10):
							var angle := minf(k,8)*PI/8.0
							var radial := axis*cos(angle)+Vector3.UP*sin(angle)
							var point := origin+Vector3.UP*(foot if k==9 else spring)+radial*r
							var lip := point+radial*0.19
							var depth := out*0.26
							mb.quad(mat,prev+depth,point+depth,lip+depth,prev_outer+depth,out,ZUV,Vector2.ZERO,col)
							mb.quad(mat,prev,point,point+depth,prev+depth,-radial,ZUV,Vector2.ZERO,col*0.73)
							mb.quad(mat,prev_outer,lip,lip+depth,prev_outer+depth,radial,ZUV,Vector2.ZERO,col)
							prev = point
							prev_outer = lip
						_bar(mb,prev+out*0.13,prev+axis*r*2.0+out*0.13,0.09,trim)
					else:
						# A pair of folded ceramic jambs. The broad lip alternates
						# diagonally, catching the light along staggered bays.
						_finish("PetalSill",origin,t,span/3.15,1,trim.linear_to_srgb())
						var wave := sin(j*1.32+f*0.61)
						for sign_x in [-1.0,1.0]:
							var u := axis*float(sign_x)
							var sill := origin+Vector3.UP*0.56+u*span*0.32
							var head := sill+Vector3.UP*2.56
							var lip := out*(0.42+wave*float(sign_x)*0.31)
							var fold := u*span*0.17
							var a := sill+fold-Vector3.UP*0.55
							var b := head+fold+Vector3.UP*0.41
							var normal := (out*fold.length()+u*lip.length()).normalized()
							mb.quad(mat,a,b,head+lip,sill+lip,normal,ZUV,Vector2.ZERO,trim)
							mb.quad(mat,sill,head,head+lip,sill+lip,-u,ZUV,Vector2.ZERO,col)
							mb.tri(mat,a,sill,sill+lip,Vector3.DOWN,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,col)
							mb.tri(mat,b,head,head+lip,Vector3.UP,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,col)
		"terraces":
			for f in range(first,last):
				var y := f*FLOOR_M
				var shift := sin(f*1.73+p.x)
				var reach := 1.55+0.48*cos(f*1.27+p.y)
				var a := p+e*(0.14+shift*0.13)
				var b := p+e*(0.86+shift*0.13)
				_glass_deck(mb,a,b,y,reach,col,trim)
		"fluted","parkstone","recessed":
			# On taller generated stone buildings concentrate the cast
			# surrounds in the two end stacks. Group the middle windows
			# between piers, with a belt course above the lobby.
			var tall_stone := key=="parkstone" and not detailed and top>45.0
			var cadence := 3 if count%3==0 or count%3==2 else 2
			for j in range(count+1):
				var casing := not tall_stone or j==0 or j==count-1
				if key!="fluted" and j<count and span>2.3 and casing:
					var center := p+t*(j+0.5)*span
					for f in range(first,last):
						if key=="parkstone":
							_finish("ParkCase",g3(center.x,center.y,f*FLOOR_M),t,span/3.15,1,trim.lerp(col,0.65).linear_to_srgb())
						else:
							_finish("GridReveal",g3(center.x,center.y,f*FLOOR_M),t,span/3.65)
				if tall_stone and j>1 and j<count-1 and mini(j-1,count-1-j)%cadence!=0:
					continue
				var middle := p+t*clampf(j*span,0.33,length-0.33)
				# Keep the limestone reveals legible in grazing light.
				var w := 0.28 if key=="recessed" else (0.11 if key=="parkstone" else 0.16)
				if tall_stone: w=0.24 if j==1 or j==count-1 else 0.16
				_band(mb,PackedVector2Array([middle-t*w,middle+t*w]),mask,lo,top,0.35 if tall_stone else 0.22,trim,0,key=="fluted")
				if key=="fluted":
					if j%3==0 or j==count:
						for f in range(first+1,last,2):
							_finish("BladeJoint",g3(middle.x,middle.y,f*FLOOR_M),t)
						_band(mb,PackedVector2Array([middle-t*0.31,middle+t*0.31]),mask,lo,top+0.72,0.54,col,0,key=="fluted")
						_band(mb,PackedVector2Array([middle-t*0.07,middle+t*0.07]),mask,lo,top+0.86,0.68,trim,0,key=="fluted")
					for side in [-1.0,1.0]:
						var axis := middle+t*float(side)*0.22
						_band(mb,PackedVector2Array([axis-t*0.046,axis+t*0.046]),mask,lo,top,0.45,trim,0,key=="fluted")
			if key=="parkstone":
				for f in range(first,last):
					var belt := (f==first or f==last-1) if tall_stone else (f%6==2 or f==last-2)
					if belt:
						_band(mb,edge,mask,f*FLOOR_M-0.22,f*FLOOR_M+0.2,0.36,trim,3)
		"veil","harbor":
			for f in range(first,last):
				var y := f*FLOOR_M
				for j in count:
					var join_at := p+t*(j+0.5)*span
					if key=="veil":
						_finish("ScreenFixing",g3(join_at.x,join_at.y,y),t,span,1,trim.linear_to_srgb())
					else:
						_finish("HarborTransom",g3(join_at.x,join_at.y,y)+Vector3(n.x,0,-n.y)*(0.15 if f%4==2 else 0.0),t,span)
				if key=="veil":
					for j in 3:
						_band(mb,edge,mask,y+j*0.32,y+j*0.32+0.15,0.43,trim)
				elif f%4==2:
					_band(mb,edge,mask,y,y+0.12,0.14,trim)
		"sculpted","facet":
			# Fold glass out of the backing plane. The floor edges close the
			# returns, and the sloping normals reflect different parts of the sky.
			var folded := key=="facet"
			var step := maxi(1,last-first) if folded else 2
			var folds := maxi(1,roundi(length/13.0)) if folded else maxi(1,roundi(length/5.5))
			for f in range(first,last,step):
				var y := maxf(lo,f*FLOOR_M)
				var z := minf(top,(f+step)*FLOOR_M)
				for j in folds:
					# Leave a full-height flat strip between the raised glass
					# bays. It reflects a different angle from either return.
					var reveal := 0.0 if detailed else (0.14 if folded else 0.18)
					var a := p+e*((float(j)+reveal)/folds)
					var b := p+e*((float(j+1)-reveal)/folds)
					var phase := sin(j*1.9+f*0.57)
					var tip := a.lerp(b,0.5+0.19*phase)+n*minf(length/folds*0.16,1.55 if folded else 0.68)*(1.0-2.0*reveal)
					if folded and detailed:
						for level in range(f,last):
							_finish("FacetFin",g3(tip.x,tip.y,level*FLOOR_M),t)
					for side in 2:
						var u := a if side==0 else tip
						var v := tip if side==0 else b
						var d := u.distance_to(v)
						var normal := Vector3(v.y-u.y,0,v.x-u.x)/d
						mb.wquad(wall_mat,g3(u.x,u.y,y),g3(v.x,v.y,y),g3(v.x,v.y,z),g3(u.x,u.y,z),normal,
							[Vector2(0,y),Vector2(d,y),Vector2(d,z),Vector2(0,z)],Vector2(d,top if rake.is_empty() else rake.peak),col,data,finish)
						if not rake.is_empty() and f+step>=last:
							# Carry the last folded bay all the way to the inclined coping.
							var high_u := _rim_point(u,rake)
							var high_v := _rim_point(v,rake)
							var foot := g3(u.x,u.y,z)
							var upper_normal := (g3(v.x,v.y,z)-foot).cross(high_u-foot).normalized()
							mb.wquad(wall_mat,foot,g3(v.x,v.y,z),high_v,high_u,upper_normal,
								[Vector2(0,z),Vector2(d,z),Vector2(d,high_v.y),Vector2(0,high_u.y)],Vector2(d,rake.peak),col,data,finish)
						mb.shoulder_normals(z)
						if not folded:
							var joint := (u+v)*0.5
							if detailed: _finish("FoldEdge",g3(joint.x,joint.y,y),(v-u)/d,d,1,trim.linear_to_srgb())
							# Carry a thin cool metal seam across the projecting
							# bays instead of a heavy concrete stripe every two floors.
							if detailed:
								_band(mb,PackedVector2Array([u,v]),mask,y,y+0.31,0.09,trim)
							else:
								_band(mb,PackedVector2Array([u,v]),mask,y,y+0.16,0.065,trim,0,true)
					if not rake.is_empty() and f+step>=last:
						mb.tri(band_mat,_rim_point(a,rake),_rim_point(tip,rake),_rim_point(b,rake),Vector3.UP,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,trim)
					else:
						mb.tri(band_mat,g3(a.x,a.y,z),g3(tip.x,tip.y,z),g3(b.x,b.y,z),Vector3.UP,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,trim)
					mb.tri(band_mat,g3(a.x,a.y,y),g3(b.x,b.y,y),g3(tip.x,tip.y,y),Vector3.DOWN,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,trim)


# A ventilated plant enclosure within the upper footprint. The perimeter
# blades continue the bundled piers, with dark louvres behind them.
func _tower_top(mb: MB, ring: PackedVector2Array, h: float, fam: String) -> void:
	var key := fam.get_slice("#",0)
	var stages := 1
	if key=="fluted": stages=3
	elif key in ["parkstone","vault","facet","prism"]: stages=2
	var vertical := key in ["fluted","vault","parkstone","prism","veil"]
	var width := sqrt(_area(ring))
	var trim: Color = style_info[fam].trim
	var metal := _lin("30353b" if "#" in fam else "726f65")
	var lid := _lin("8b8f90" if "#" in fam else "96907f")
	if key=="parksouth":
		trim = _lin("574b40" if fam=="parksouth" else "374550")
		metal = trim
	var z := h
	for stage in stages:
		var inset: float = [0.055,0.145,0.25][stage] if key=="fluted" else [0.15,0.27][stage]
		var offset := Geometry2D.offset_polygon(ring,-width*inset)
		if offset.size()!=1 or _area(offset[0])<12.0: break
		var r := _ccw(offset[0])
		var rise: float = minf(h*0.046,width*0.43)*[1.0,0.68,0.48][stage]
		if key!="fluted": rise = clampf(width*0.17,2.7,5.4)*(1.0 if stage==0 else 0.68)
		if key=="parksouth": rise = minf(rise,2.65)
		var mask := []
		for i in r.size(): mask.append(true)
		_band(mb,r,mask,z,z+rise,0.04,metal*0.42,0,true)
		for l in range(1,floori(rise/0.48)):
			_band(mb,r,mask,z+l*0.48,z+l*0.48+0.09,0.15,metal,0,true)
		for i in r.size():
			var p := r[i]
			var edge := r[(i+1)%r.size()]-p
			if edge.length()<0.4: continue
			var count := maxi(1,roundi(edge.length()/(1.35 if key=="fluted" else 2.0)))
			var w := edge.normalized()*0.085
			for j in count:
				var c := p+edge*((j+0.5)/count)
				var face := c+Vector2(edge.y,-edge.x).normalized()*0.15
				_finish("RoofFins" if vertical else "RoofVent",g3(face.x,face.y,z),edge.normalized(),edge.length()/count/2.0,rise/3.0,trim.linear_to_srgb())
				if key=="fluted":
					_band(mb,PackedVector2Array([c-w,c+w]),[true,false],z,z+rise+0.39,0.42,trim,0,true)
		z += rise
		var triangles := Geometry2D.triangulate_polygon(r)
		for i in range(0,triangles.size(),3):
			var a := r[triangles[i]]
			var b := r[triangles[i+1]]
			var c := r[triangles[i+2]]
			mb.tri(pier_metal,g3(a.x,a.y,z),g3(b.x,b.y,z),g3(c.x,c.y,z),Vector3.UP,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,lid)


# Keep the central pair of spines aligned on concentric setbacks.
# Compress the center only on narrow returns. Split broad wings evenly.
func _avenue_axes(length: float) -> PackedFloat32Array:
	var half := length*0.5
	var span := minf(6.3,half-3.4)
	var wings := maxi(1,roundi((half-span-0.65)/10.8))
	var axes := PackedFloat32Array()
	for i in range(wings+1):
		axes.append(lerpf(0.65,half-span,float(i)/wings))
	for i in range(wings,-1,-1):
		axes.append(length-axes[i])
	return axes


# Harbor has a flush vertical grid between the transoms. Pick whole
# joints from the same pane count as walls.gdshader, working inwards
# from both ends so a shorter last bay never crowds a glass corner.
func _harbor_mullions(p: Vector2, e: Vector2, base: float, top: float, fam: String) -> void:
	var foot := maxf(base,2.0*FLOOR_M)
	var head := top-0.12
	var pitch := float(FAC.row(fam)["mull"])
	var panes := roundi(e.length()/pitch)
	if panes<5 or head-foot<2.0*FLOOR_M: return
	var axis := e.normalized()
	var along := Vector3(axis.x,0,-axis.y)
	var outward := Vector3(axis.y,0,axis.x)
	var smoked := fam=="harbor#smoke"
	var scale_w := 0.90 if smoked else 1.0
	var scale_d := 0.83 if smoked else 1.13
	var frame := Basis(Vector3.UP*(head-foot),-along*scale_w,outward*scale_d)
	var tint := Color("b5aaa0") if smoked else Color("d1dfe7")
	var stride := 3 if smoked else 2
	var count := maxi(1,roundi(float(panes-2)/stride))
	if not finish_batch.has("HarborMullion"): finish_batch["HarborMullion"]=[]
	for j in range(count+1):
		var joint := 1+roundi(float(j)*(panes-2)/count)
		var at := p+e*(float(joint)/panes)
		var center := g3(at.x,at.y,0.5*(foot+head))-outward*0.004
		finish_batch["HarborMullion"].append([Transform3D(frame,center),tint])


# Extrusions start at the lobby transom and stay on whole bay joints.
# The extrusion depth is fixed in metres regardless of shaft height.
func _curtain_posts(fam: String, p: Vector2, e: Vector2, base: float, top: float, si: Dictionary) -> void:
	var folded := fam.get_slice("#",0)=="fluted"
	var count := floori(e.length()/float(si.bay))
	var bottom := maxf(base,2.0*float(si.fh))
	if count<2 or top-bottom<3.0: return
	var part := "FoldedSunFin" if folded else "CurtainPost"
	var color := Color(0.68,0.74,0.79) if fam.ends_with("#steel") else Color.WHITE
	if not folded:
		color = Color(0.87,0.67,0.46) if fam.ends_with("#bronze") else Color(0.47,0.53,0.61)
	for j in range(1,count):
		var at := p+e*(float(j)/count)
		var width := 1.36 if folded and j%3==0 else 1.0
		_finish(part,g3(at.x,at.y,bottom),e.normalized(),width,top-bottom-0.09,color)


# Group the continuous window grid into structural bays. Fit whole groups
# symmetrically to the shader grid, with an uninterrupted double-height base.
func _shaft_piers(p: Vector2, e: Vector2, base: float, top: float, fam: String, tower := false) -> void:
	var foot := maxf(base,2.0*FLOOR_M)
	if top-foot<2.0*FLOOR_M: return
	var key := fam.get_slice("#",0)
	var bays := floori(e.length()/style_info[fam].bay)
	if bays<4: return
	var axis := e.normalized()
	if key=="exchange":
		# Bronze glass has two panes per bay. Use only mullion lines, leaving
		# a pane clear at both corners. At most eight fins per tier face.
		var panes := 2*bays
		var spans := clampi(roundi((panes-2)/5.0),1,7)
		for i in range(spans+1):
			var pane := 1+roundi(float(i)*(panes-2)/spans)
			var at := p+e*(float(pane)/panes)-Vector2(axis.y,-axis.x)*0.01
			_finish("ExchangeFin",g3(at.x,at.y,foot),axis,1.0,top-foot-0.12)
		return
	if key=="breuer":
		# Paired fins stop at the head of each section. Mirror the bay
		# boundaries about the centre so even and odd grids both fit.
		var spacing := 3 if fam.ends_with("#graphite") else 4
		var ribs := {1:true,bays-1:true}
		for i in range(1+spacing,bays/2+1,spacing):
			if 2*i==bays-1: break
			ribs[i]=true
			ribs[bays-i]=true
		for i in ribs:
			var point := p+e*(float(i)/bays)
			var width := 1.0 if tower or i==1 or i==bays-1 else 0.76
			var shade := Color(0.66,0.71,0.8) if fam.ends_with("#graphite") else Color.WHITE
			_finish("BreuerRib",g3(point.x,point.y,foot),axis,width,top-foot-0.12,shade)
		return
	var groups := maxi(2,roundi(bays/3.0))
	var part := "AvenuePier" if key=="avenue" else "WafflePier"
	if tower and key=="avenue":
		var axes := _avenue_axes(e.length())
		for i in axes.size():
			var at := p+axis*axes[i]
			var central := absi(2*i+1-axes.size())==1
			_finish("AvenueSpine",g3(at.x,at.y,foot),axis,1.65 if central else 1.0,top-foot-0.12)
		return
	var inset := 0.45
	for i in range(groups+1):
		var bay := roundi(float(i)*bays/groups)
		var offset := clampf(e.length()*bay/bays,inset,e.length()-inset)
		var at := p+axis*offset
		_finish(part,g3(at.x,at.y,foot),axis,1.0,top-foot-0.12)


# A shallow pair of canted lites between each set of full-height fins.
# Keep the wall's original UVs and bay count through the angled sidelights.
# This lets the glass, blind and light continue around the fold. The two
# joints and the spandrels share their section with blender/office_bays.py.
func _office_front(mb: MB, p: Vector2, e: Vector2, base: float, top: float, fam: String, g: int, col: Color, data: Color, finish: Color, trim: Color) -> void:
	var length := e.length()
	var count := floori(length/style_info[fam].bay)
	var civic := fam.begins_with("civic")
	if count < (3 if civic else 2): return
	var lobby := civic and g==G_LOBBY and top>4*FLOOR_M
	var lo := maxf(base,(2 if lobby else 1)*FLOOR_M)
	if top-lo<FLOOR_M-0.7: return
	var t := e/length
	var bay := length/count
	# Transfer levels and roof heights can fall between storeys.
	# A short precast module still spans a full window. Metal aprons
	# need the complete sill and head, so give them less tolerance.
	var tolerance := 0.7 if civic else 0.10
	var first := ceili((lo-tolerance)/FLOOR_M)
	var last := floori((top+tolerance)/FLOOR_M)
	if last<=first: return
	var paint := trim.linear_to_srgb()
	if civic:
		var start := maxf(lo,first*FLOOR_M)
		var end := minf(top,last*FLOOR_M)
		for x in [bay*0.052,length-bay*0.052]:
			_relief(mb,p,t,x,bay*0.104,start,end,0.30,trim)
		_relief(mb,p,t,length*0.5,length,start,start+0.21,0.55,trim,4)
		_relief(mb,p,t,length*0.5,length,end-0.23,end,0.55,trim,4)
		for i in range(1,count):
			var foot := p+t*i*bay
			for level in range(first,last):
				var foot_y := maxf(start+0.2,level*FLOOR_M)
				var head_y := minf(end-0.22,(level+1)*FLOOR_M)
				_finish("ArcadePier",g3(foot.x,foot.y,foot_y),t,bay,head_y-foot_y,paint)
		return
	var out := Vector2(t.y,-t.x)
	var low := maxf(lo,first*FLOOR_M)
	var high := minf(top,last*FLOOR_M)
	for i in count:
		var mid := bay*(i+0.5)
		# Wrap corners in solid masonry. Give the flush openings a
		# stone sill and a soldier course instead of projecting glass.
		if count>=3 and mini(i,count-1-i)%3==0:
			var sill := trim.lerp(_lin("d2c3ac"),0.57)
			for level in range(first,last):
				var bottom := level*FLOOR_M
				_relief(mb,p,t,mid,bay*0.82,bottom+0.36,bottom+0.53,0.19,sill)
				_relief(mb,p,t,mid,bay*0.82,bottom+3.02,bottom+3.26,0.08,sill*0.78,4)
			continue
		var center := p+t*mid
		var xs := [-0.403,-0.195,0.195,0.403]
		for j in 3:
			var x0: float = mid+xs[j]*bay
			var x1: float = mid+xs[j+1]*bay
			var u := p+t*x0+out*(0.0 if j==0 else 0.64)
			var v := p+t*x1+out*(0.0 if j==2 else 0.64)
			var normal := Vector3(v.y-u.y,0,v.x-u.x).normalized()
			mb.wquad(wall_mat,g3(u.x,u.y,low),g3(v.x,v.y,low),g3(v.x,v.y,high),g3(u.x,u.y,high),normal,
				[Vector2(x0,low),Vector2(x1,low),Vector2(x1,high),Vector2(x0,high)],Vector2(length,top),col,data,finish)
		_finish("OrielSeam",g3(center.x,center.y,low),t,bay,high-low,paint)
		for level in range(first,last+1):
			var y := clampf(level*FLOOR_M,low+0.245,high-0.245)
			_finish("OrielApron",g3(center.x,center.y,y),t,bay,0.5 if level==first or level==last else 1.0,paint)


# Each outward plane meets the original backing at its pier. Carry the
# original wall coordinates through the fold to avoid resetting the blinds.
func _avenue_bays(mb: MB, p: Vector2, e: Vector2, base: float, top: float, fam: String, col: Color, data: Color, finish: Color, cap: Color) -> void:
	var lo := maxf(base,2.0*FLOOR_M)
	var length := e.length()
	var bays := floori(length/style_info[fam].bay)
	if bays<4 or top-lo<2.0*FLOOR_M: return
	var axes := _avenue_axes(length)
	var t := e/length
	var out := Vector2(t.y,-t.x)
	var hi := top-0.12
	for i in range(axes.size()-1):
		# The center stays on the original recessed wall plane.
		if 2*(i+1)==axes.size(): continue
		var x0 := axes[i]
		var x1 := axes[i+1]
		var xm := 0.5*(x0+x1)
		var a := p+t*x0
		var b := p+t*x1
		var tip := p+t*xm+out*minf(0.82,(x1-x0)*0.08)
		for side in 2:
			var u := a if side==0 else tip
			var v := tip if side==0 else b
			var left := x0 if side==0 else xm
			var right := xm if side==0 else x1
			var normal := Vector3(v.y-u.y,0,v.x-u.x).normalized()
			mb.wquad(wall_mat,g3(u.x,u.y,lo),g3(v.x,v.y,lo),g3(v.x,v.y,hi),g3(u.x,u.y,hi),normal,
				[Vector2(left,lo),Vector2(right,lo),Vector2(right,hi),Vector2(left,hi)],Vector2(length,top),col,data,finish)
		mb.tri(band_mat,g3(a.x,a.y,hi),g3(tip.x,tip.y,hi),g3(b.x,b.y,hi),Vector3.UP,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,cap)
		mb.tri(band_mat,g3(a.x,a.y,lo),g3(b.x,b.y,lo),g3(tip.x,tip.y,lo),Vector3.DOWN,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,cap)


# Park South apartments in the generated city. Keep a vertical stack on
# one side of an elevation so the other panes can reflect the skyline.
func _city_decks(mb: MB, p: Vector2, e: Vector2, base: float, top: float, vid: int, flip: bool) -> int:
	var bays := floori(e.length()/3.6)
	if bays<4: return 0
	var axis := e.normalized()
	var outward := Vector2(axis.y,-axis.x)
	# Keep a full bay of clear glass at each return, with at
	# least two connected bays. Leave narrow glass fronts unbroken.
	var count := clampi(floori(bays*0.54),2,4)
	var span := e.length()/bays
	var inset := 1 if flip else bays-count-1
	var start := p+axis*span*inset
	var end := start+axis*count*span
	var first := maxi(2,ceili((base+0.3)/FLOOR_M))
	var last := floori((top-2.8)/FLOOR_M)
	if last<first: return 0
	# The normal wall cover test allows partial obstructions. A balcony
	# must clear its entire depth, including oblique neighboring wings.
	var footprint := PackedVector2Array([start+outward*0.01,end+outward*0.01,end+outward*1.4,start+outward*1.4])
	var bounds := Rect2(footprint[0],Vector2.ZERO)
	for point in footprint: bounds=bounds.expand(point)
	for x in range(floori(bounds.position.x/30),floori(bounds.end.x/30)+1):
		for y in range(floori(bounds.position.y/30),floori(bounds.end.y/30)+1):
			for other in bidx.get(Vector2i(x,y),[]):
				if other[5]==vid or other[1]>=top or other[2]<first*FLOOR_M or not bounds.intersects(other[4]): continue
				if not Geometry2D.intersect_polygons(footprint,other[0]).is_empty():
					first=maxi(first,ceili((float(other[2])+0.3)/FLOOR_M))
	if last<first: return 0
	# Keep glass continuous across adjacent bays. The slab, front posts
	# and top rail are one opaque Blender instance per bay. The corner
	# stanchions and returns occur only at the ends of the entire run.
	if terrace_glass == null: terrace_glass = _railglass()
	var coping := _lin("bcb9b1")
	coping.a=0.0  # plain metal on the shared bar material
	var l := start+axis*0.04
	var r := end-axis*0.04
	var guard := PackedVector2Array([l,l+outward*1.254,r+outward*1.254,r])
	var rise := Vector3.UP*1.046
	for floor_index in range(first,last+1):
		var z := floor_index*FLOOR_M
		for i in count:
			var at := start+axis*span*(i+0.5)
			_finish("PWCityDeck1",g3(at.x,at.y,z),axis,span/3.6)
		# A continuous shoe seats the glass in the top of the slab.
		var shoe := PackedVector2Array([guard[1]-outward*0.037,guard[2]-outward*0.037])
		_band(mb,shoe,[true,false],z+0.22,z+0.29,0.074,coping)
		for i in 3:
			var a := g3(guard[i].x,guard[i].y,z+0.22)
			var b := g3(guard[i+1].x,guard[i+1].y,z+0.22)
			mb.quad(terrace_glass,a,b,b+rise,a+rise,(b-a).cross(rise).normalized())
			if i==1: continue
			var corner := b if i==0 else a
			_bar(mb,corner,corner+rise,0.072,coping)
			var cap := Vector3.UP*1.088
			_bar(mb,a+cap,b+cap,0.084,coping)
	# Pass the first clear storey, span and handedness to the sliding
	# door shader. No opening is drawn below an obstructing neighbour.
	return first*8 + count + (0 if flip else 3)

func _has_gallery(b: Dictionary, fam: String, crown := {}, arcade := false) -> bool:
	var key := fam.get_slice("#",0)
	if str(b["cls"]) not in ["multifamily","mixed","residential"] or str(b["deco"])!="": return false
	if float(b["base"])>=0.5 or absf(float(b["height"])-_top_of(b))>=0.1: return false
	# A plant screen leaves usable wall below it. An actual setback
	# already supplies the terrace. The two designs should never stack.
	if key=="parksouth": return not crown.has("deck_ring") and crown.get("tiers",[]).is_empty()
	return not arcade and (crown.is_empty() or crown.has("deck_ring")) and float(b["height"])<=45 \
		and key in ["sutton","waffle","petal","terraces","recessed"]

# The same glass, returns and Blender fixings as the Build Desk terrace.
func _glass_deck(mb: MB, a: Vector2, b: Vector2, y: float, reach: float, col: Color, trim: Color) -> void:
	if terrace_glass == null: terrace_glass = _railglass()
	var t := (b-a).normalized()
	var n := Vector2(t.y,-t.x)
	_band(mb,PackedVector2Array([a,b]),[true,false],y-0.20,y+0.08,reach,col)
	var panels := maxi(1,roundi(a.distance_to(b)/1.35))
	for j in panels:
		var clamp_at := a.lerp(b,(j+0.5)/panels)+n*(reach-0.08)
		_finish("RailClamp",g3(clamp_at.x,clamp_at.y,y+0.08),t,a.distance_to(b)/panels)
	var rail := [a,a+n*(reach-0.08),b+n*(reach-0.08),b]
	for j in 3:
		var u: Vector2 = rail[j]
		var v: Vector2 = rail[j+1]
		var l := g3(u.x,u.y,y+0.08)
		var r := g3(v.x,v.y,y+0.08)
		var h := Vector3.UP*1.06
		mb.quad(terrace_glass,l,r,r+h,l+h,(r-l).cross(h).normalized())
		_bar(mb,l+h,r+h,0.047,trim)


# Alternate whole window bays in pairs of storeys. Broad slabs can take
# two apartment stacks with a clear central bay for daylight.
func _city_terraces(mb: MB, p: Vector2, step: Vector2, bays: int, top: float, tint: Color, trim: Color) -> void:
	var split := bays>=8 and tint.g<0.5
	var slab := trim.lerp(_lin("e5e1d8"),0.65)
	var width := maxi(2,floori((bays-2)/3.0)) if split else ceili(bays*0.56)
	for f in range(2,floori((top-2.4)/FLOOR_M)+1,2 if top>45.0 else 1):
		var offset := (floori(f/2.0)+int(tint.b*2))%2
		var start := 1 if split else floori((bays-width-1)*0.5)+offset
		var end := start+width
		var depth := 1.32+0.32*offset
		_glass_deck(mb,p+step*start,p+step*end,f*FLOOR_M,depth,slab,trim)
		if split:
			_glass_deck(mb,p+step*(bays-end),p+step*(bays-start),f*FLOOR_M,2.96-depth,slab,trim)


# Street-facing gallery stacks for generated apartment slabs. Fit the stair
# glazing to the same integer bay grid as the windows, leaving shops clear.
func _gallery(mb: MB, p: Vector2, e: Vector2, top: float, cap_line: float, fam: String, wall: Color) -> void:
	var length := e.length()
	var bays := floori(length/style_info[fam].bay)
	if bays<5 or top<2*FLOOR_M or top>45: return
	var step := e/bays
	var outward := Vector2(step.y,-step.x).normalized()
	var key := fam.get_slice("#",0)
	var core := wall.lerp(_lin("938e84"),0.32)
	var coping := _lin("b9b4a5")
	var steel := _lin("263136")
	var groups := maxi(1,roundi(bays/(10.0 if key=="waffle" else 7.0)))
	var mask := [true,false]
	for j in groups:
		var left := roundi(float(j)*bays/groups)
		var right := roundi(float(j+1)*bays/groups)
		var mid := floori((left+right)*0.5)
		var a := p+step*mid
		var spine := PackedVector2Array([a,a+step])
		# Return the stair bay into the existing coping. The actual
		# roof access is planned once with the mechanical equipment.
		_band(mb,spine,mask,FLOOR_M,cap_line-0.12,1.32,core)
		var lip_edge := PackedVector2Array([a+outward*0.12,a+step+outward*0.12])
		_band(mb,lip_edge,mask,cap_line-0.12,cap_line+0.06,1.28,coping)
		var glazing := PackedVector2Array([a+step*0.22,a+step*0.78])
		_band(mb,glazing,mask,FLOOR_M+0.4,top-0.12,1.36,_lin("344957"))
		for f in range(1,floori((top-1.2)/FLOOR_M)+1):
			var z := f*FLOOR_M
			_band(mb,glazing,mask,z+0.38,z+0.54,1.4,steel)
			for side in [-1,1]:
				if key=="waffle" and side<0: continue
				var edge := a if side<0 else a+step
				var width := mini(2,mid-left if side<0 else right-mid-1)
				var start := edge-step*width if side<0 else edge
				var end := start+step*width
				var slab := PackedVector2Array([start,end])
				_band(mb,slab,mask,z-0.24,z,1.72,coping)
				var lip := outward*1.57
				var guard := PackedVector2Array([start,start+lip,end+lip,end])
				_band(mb,guard,[true,true,true,false],z,z+0.92,0.06,steel)
				_band(mb,guard,[true,true,true,false],z+0.92,z+1.01,0.09,coping)

# Search along the outward normal, stopping at the cadastral boundary.
# A neighbouring parcel is not an approach, even when currently vacant.
func _walk_depth(bbl: String, mid: Vector2, t: Vector2) -> float:
	if streets==null or not streets.has_method("on_footway"): return 0.0
	var lot: PackedVector2Array = lot_ring.get(bbl,PackedVector2Array())
	if lot.size()<3: return 0.0
	var n := Vector2(t.y,-t.x)
	for step in 17:
		var d := step+0.55
		var probe := mid+n*d
		if streets.on_footway(probe): return d
		if not Geometry2D.is_point_in_polygon(probe,lot): break
	return 0.0


# Index the actual lobby once, before wall props, signs and chunks are
# built. A podium and a second detached block can share the same parcel.
var lobby_walls := {}
var lobby_points := {}

func _street_lobby(bbl: String, ring: PackedVector2Array, opens: Array) -> int:
	for wall in opens:
		if wall[0]<3.6: continue
		var i: int = wall[1]
		var p := ring[i]
		var q := ring[(i+1)%ring.size()]
		if _walk_depth(bbl,(p+q)*0.5,(q-p).normalized())>0:
			return i
	return -1


# Front doors and the route out to the kerb need to stay clear. Sample
# the walk as far as the last footway point, never across a traffic lane.
var approach_points: Array[Vector2] = []

func _approach(bbl: String, mid: Vector2, t: Vector2, width: float, yaw: float) -> void:
	var depth := _walk_depth(bbl,mid,t)
	if depth<=0.0: return
	var n := Vector2(t.y,-t.x)
	var d := 0.0
	while d<depth+6.0:
		var sample := mid+n*d
		if d>=depth and not streets.on_footway(sample): break
		approach_points.append(sample)
		d+=0.85
	# Flank a wide entrance only when a full pedestrian lane remains
	# beyond the box. Keep both ends clear of corners and other volumes.
	if width<12.6: return
	for side in [-1,1]:
		var at: Vector2 = mid+t*(side*4.55)
		var clear := true
		for x in [-1.35,0.0,1.35]:
			var pt: Vector2 = at+t*x
			if _cover(pt-t*0.1,pt+t*0.1,0.0)>0 or not streets.on_footway(pt+n*(depth+2.2)):
				clear=false
				break
		if clear:
			var center := at+n*0.65
			_add_prop("entry_garden",g3(center.x,center.y,KERB_H),yaw)
			approach_points.append(center)


# Flush stone flags. Limit each approach to its own parcel and footway,
# and let the walk narrow where a skew street clips the outer corners.
func _landing(mb: MB, mid: Vector2, t: Vector2, bbl: String, trim: Color) -> void:
	var depth := _walk_depth(bbl,mid,t)
	if depth<=0.0: return
	var n := Vector2(t.y,-t.x)
	var lot: PackedVector2Array = lot_ring[bbl]
	var reach := depth+0.95
	var courses := ceili(reach/0.85)
	var run := reach/courses
	var stone := trim.lerp(Color(0.49,0.46,0.41),0.65)
	for row in courses:
		var origin := mid+n*(row*run)
		for col in range(-3,3):
			var x := (col+0.5)*0.91
			var end := origin+n*run+t*(x+signf(x)*0.45)
			if not (streets.on_footway(end) or Geometry2D.is_point_in_polygon(end,lot)): continue
			var edge := col==-3 or col==2
			var tint := stone*(0.43 if edge else (0.89 if (row+col)%2==0 else 1.0))
			_relief(mb,origin,t,x,0.895,KERB_H-0.013,KERB_H+0.015,run-0.012,tint)
	_relief(mb,mid,t,0,2.7,KERB_H+0.015,KERB_H+0.022,0.82,Color(0.052,0.059,0.062))


# The existing lobby glass remains behind these fittings. A drum needs
# private apron space, including both bypass lanes. Never put it in the walk.
func _drum_fits(bbl: String, mid: Vector2, t: Vector2) -> bool:
	var lot: PackedVector2Array = lot_ring.get(bbl, PackedVector2Array())
	if lot.size()<3: return false
	var n := Vector2(t.y,-t.x)
	for x in [-1.4,0.0,1.4]:
		var at: Vector2 = mid+t*x
		if not Geometry2D.is_point_in_polygon(at+n*1.65,lot) or _cover(at-t*0.12,at+t*0.12,0.0)>0:
			return false
	return true


# The desk supplies a proposal directly. A live building gets its last
# completed finishes, not the grades on an in-progress capital program.
var finishes := {}

func _finish_changed(bbl: String) -> void:
	var key: String = cell_of_bbl.get(bbl,"")
	if key=="": return
	if reflection_field: reflection_field.changed[key]=true
	reflection_revision+=1
	_queue_cell(key)


func set_finishes(items: Array) -> void:
	var next := {}
	for item in items:
		next[str(item.bbl)] = item
	var changed := []
	for bbl in finishes:
		if not next.has(bbl): changed.append(bbl)
	for bbl in next:
		if finishes.get(bbl)!=next[bbl]: changed.append(bbl)
	if streets!=null and is_same(streets.looks,finishes): streets.looks=next
	finishes=next
	for bbl in changed:
		_finish_changed(bbl)
		if streets!=null and streets.has_method("dress_soon"): streets.dress_soon(bbl)


func _entry_finish(mb: MB, mid: Vector2, t: Vector2, head: float, finish: Dictionary, trim: Color, year: int) -> void:
	var spec := float(finish.get("lobby",0.5))
	var condition := float(finish.get("lobbyCondition",0.9))
	var metal := Color(0.47,0.29,0.12) if year<1980 else Color(0.44,0.48,0.51)
	var casing := trim.lerp(metal,0.5)*lerpf(0.52,1.0,condition)
	# The class controls the address surround, never the component grade.
	var letter: String = finish.get("grade","")
	var depth: float = {"Trophy":0.44,"A":0.38,"B":0.30,"C":0.21}.get(letter,0.30)
	if letter=="C": casing=casing.lerp(trim*0.6,0.55)
	var width := 0.30 if letter=="Trophy" else (0.21 if letter=="A" else 0.16)
	for side in [-1,1]:
		var x: float = side*3.0
		_relief(mb,mid,t,x,width,0.0,head,depth,casing)
		_relief(mb,mid,t,x,width+0.07,0.0,0.54,depth+0.06,casing*0.64)
		if spec>=0.7:
			# Tall opal sconces with a bronze back plate and end caps.
			_relief(mb,mid,t,x,0.19,1.21,2.42,depth+0.045,metal)
			var at := mid+t*x+Vector2(t.y,-t.x)*(depth+0.052)
			var a := at-t*0.045
			var b := at+t*0.045
			mb.quad(lamp_mat,g3(a.x,a.y,1.29),g3(b.x,b.y,1.29),g3(b.x,b.y,2.34),g3(a.x,a.y,2.34),Vector3(t.y,0,t.x))
	_relief(mb,mid,t,0,6.3,head,head+0.22,depth+0.03,casing)
	if spec>=0.7:
		# A shallow bronze valance and a slatted underside, below the canopy.
		var projection := 1.46 if spec>=0.9 else 0.94
		_relief(mb,mid,t,0,6.36,head+0.20,head+0.29,projection,casing)
		for j in (7 if spec>=0.9 else 4):
			_relief(mb,mid+Vector2(t.y,-t.x)*(0.39+j*0.15),t,0,5.80,head+0.13,head+0.20,0.105,Color(0.31,0.16,0.071)*condition)


func _lobby_entry(mb: MB, mid: Vector2, t: Vector2, bbl: String, office: bool, year: int, trim: Color, fh: float, finish: Dictionary) -> void:
	var drum := office and float(finish.get("lobby",0.5))>=0.4 and year>=1946 and _drum_fits(bbl,mid,t)
	_finish("LobbyDrum" if drum else "LobbyPair",g3(mid.x,mid.y,0),t)
	if drum:
		var a := mid-t*1.25
		var b := mid+t*1.25
		var reach := Vector2(t.y,-t.x)*1.36
		eye_boxes.append([PackedVector2Array([a,b,b+reach,a+reach]),0.0,2.68])
	# Return the facade trim over the head and down the outer jambs.
	var head := minf(fh*0.86,3.4)
	_entry_finish(mb,mid,t,head,finish,trim,year)


func _volume(mb: MB, ring: PackedVector2Array, base: float, top: float, fam: String, tint: Color, shop: bool, old: bool, is_roof: bool, gk := -1, year := 1950, bbl := "", vid := -1, final_tier := true, player_windows := false, balconies := false, office := false, rounded := false, gallery := false, deck := -1, loggias := false, upper := PackedVector2Array(), terrace := PackedVector2Array()) -> void:
	ring = _ccw(ring)
	if ring.size() < 3 or top - base < 0.2:
		return
	if not style_info.has(fam):
		fam = FAC.DEFAULT_FAMILY
	var si: Dictionary = style_info[fam]
	var fid := float(fam_id.get(fam, fam_id.get(fam.split("#")[0], 0)))
	var pal: Array = si["pal"]
	# each building its own batch: lighter or darker, warmer or cooler, within its palette
	var k := 0.84 + 0.3 * tint.g
	var wc: Color = pal[int(tint.r * pal.size()) % pal.size()]
	var warm := 0.94 + 0.12 * tint.b
	wc = Color(wc.r * k * warm, wc.g * k, wc.b * k / warm)
	# Less uniform fired clay on long pre-war apartment fronts. Carry
	# the same blend into the piers and the reflection field.
	if fam=="brick" or fam=="podium":
		wc=wc.lerp(_lin("65594f"),0.20+0.36*tint.a)
	# Let the mineral aggregate show through the base pigment. Keep the
	# chosen swatch at the warm end and vary the stone mix by building.
	if fam=="postmodern":
		wc=wc.lerp(_lin("757674"),0.45+0.35*tint.a)
	elif fam=="garden":
		wc=wc.lerp(_lin("877865"),0.16+0.20*tint.a)
	var tc: Color = si["trim"]
	if fam=="flex":
		tc=tc.lerp(_lin("44494a"),0.42+0.36*tint.b)
	var bc := mb.desk_trim if mb.desk_trim.a>0 else Color(tc.r * k, tc.g * k, tc.b * k)
	var wear: float = clamp((2030.0 - year) / 130.0, 0.05, 1.0) * (0.6 + 0.4 * tint.g)
	if old:
		wear = max(wear, 0.6)
	var shop_trim := bc
	var finish: Dictionary = mb.desk_finish if not mb.desk_finish.is_empty() else finishes.get(bbl,{})
	if not finish.is_empty():
		# Weather the skin independently of the lobby, roof and equipment.
		if base<0.5 and top>3.5 and cover_skip=="" and finish.get("scaffold",false):
			_reno_scaffold(mb,ring,top,bbl)
		var skin := float(finish.get("facade",0.5))
		if finish.has("facadeCondition"):
			wear=clampf((1.0-float(finish.facadeCondition))*1.35,0.04,1.0)
		elif not mb.desk_finish.is_empty():
			wear=0.05
		wear=clampf(wear*(1.24-0.48*skin),0.03,1.0)
		shop_trim=bc.lerp(Color(0.32,0.29,0.22),0.38*skin)*(1.0-0.38*wear)
		wc*=lerpf(0.81,1.03,skin)*(1.0-0.12*wear)
	if _capture_field and top > 0.0:
		# Average the actual wall finish and glass in linear light.
		var glazing := 0.78 if si.curtain else (0.6 if si.kind in [FAC.K_RIBBON,FAC.K_MIDC] else 0.28)
		var pane := ReflectionField.pane_color(fam,tint.a,si.glass)
		_field_plates.append([ring,top,wc.lerp(pane,glazing),ReflectionField.bay_grid(ring,si)])
	# CUSTOM1 is float, so keep the continuous 0..1 facade wear and
	# separate class bands two units apart. Missing grade stays neutral.
	var band := 0
	if base<0.5:
		match finish.get("grade",""):
			"C": band=1
			"A": band=2
			"Trophy": band=3
	var c1 := Color(bc.r, bc.g, bc.b, wear+2.0*band+8.0*FAC.FRAME_CODE.get(mb.desk_style.get("frameFinish",""),0))
	if gk < 0:
		gk = (G_SHOP | (G_SHOP << 4)) if shop else G_NONE
	var rake: Dictionary = skyline_roofs.get(bbl,{}) if vid>=0 and not player_windows else {}
	var continuous: bool = rake.get("part","")=="RakedGlass" and int(rake.volume.get("_i",-1))==vid
	var slab := top - base < 1.0         # a job site's floor slab: no trim
	var para: float = 0.0 if slab or continuous or not upper.is_empty() else (si["para"] if is_roof else (0.0 if si["curtain"] else 0.45))
	var prism := vid>=0 and not player_windows and not slab and fam.get_slice("#",0)=="prism" and float(top_of_bbl.get(bbl,top))>=42.0
	var prism_uppers := _uppers(ring,top,bbl,vid) if prism else []
	if prism: para = 0.0  # the metal profile replaces both stock cap bands
	var N := ring.size()
	var street := []    # this wall looks onto the street (or a lower roof): cornices go here
	var open := []      # nothing at all against it: shopfronts, doors and awnings go here
	var all := []
	var lens := []
	var party := []
	var hid := []
	for i in N:
		var p := ring[i]
		var q := ring[(i + 1) % N]
		var L := p.distance_to(q)
		lens.append(L)
		all.append(true)
		if L < 0.05:
			street.append(false); open.append(false); party.append(true); hid.append(true)
			continue
		var cv := 0.0 if slab else _cover(p, q, base, vid)
		# a lot-line wall: blank where a neighbour stands against most of it, judged on the whole building's height. Over a
		# lower neighbour it has the front's windows; only the older walls keep a bare side, with its painted sign or the
		# outline of what stood there.
		var htop: float = max(top, float(top_of_bbl.get(bbl, top)))
		party.append(cv > 0.0 and (cv > htop * 0.6 or (htop < 45.0 and year < 1946)))
		var h_ := _hidden(p, q, base, top, bbl, vid)
		hid.append(h_)
		street.append(cv < top - 1.0 and not h_)
		open.append(cv <= 0.0 and not h_)
	if player_windows and fam.get_slice("#",0)=="parksouth" and not slab and not loggias:
		_park_decks(mb,ring,street,party,base,top,fam,(gk & 15)==G_LOBBY,final_tier)
	# the door goes in the middle of the longest open wall (a row house's to one side)
	var door_wall := -1
	if base < 0.5:
		var best := 3.5
		for i in N:
			if open[i] and lens[i] > best:
				best = lens[i]; door_wall = i
		if (gk & 15) in [G_LOBBY,G_DOOR] and lobby_walls.has(vid):
			var front: int = lobby_walls[vid]
			if front<N and open[front]: door_wall=front
		elif player_windows and streets!=null and (gk & 15) in [G_DOOR,G_LOBBY]:
			var faces := []
			for i in N:
				if open[i]: faces.append([lens[i],i])
			faces.sort_custom(func(a,b): return a[0]>b[0])
			var front := _street_lobby(bbl,ring,faces)
			if front>=0: door_wall=front
	var loading := {}
	var works := fam.get_slice("#",0)
	if base<0.5 and works in WORKS and (gk>>4)==G_LOADING and not slab:
		loading=_loading_faces(ring,lot_ring.get(bbl,PackedVector2Array()),open,works in ["ind3","ind4","distribution"])
	for i in N:
		var L: float = lens[i]
		if L < 0.05 or hid[i]:
			continue
		if _rest_at > 0: await _rest()
		var p := ring[i]
		var q := ring[(i + 1) % N]
		var e := q - p
		var g := G_NONE
		var door_at := -1.0
		var grade_level := works=="flex"
		if base < 0.5 and open[i] and not slab:
			g = (gk & 15) if i == door_wall else (gk >> 4)
			if not loading.is_empty():
				if loading.has(i):
					g=G_LOADING
					var depth: float = loading[i]
					grade_level=grade_level or (depth>0 and depth<15)
					if depth>0: _truck_court(mb,p,e,depth)
				elif g==G_LOADING:
					g=G_DOOR if i==door_wall else G_NONE
			# A through lobby serves both equally long, exposed elevations.
			var through := player_windows and g==G_LOBBY and fam.get_slice("#",0) in POSTWAR and door_wall>=0 and absf(L-lens[door_wall])<0.02 and e.dot(ring[(door_wall+1)%N]-ring[door_wall])<0
			if (i==door_wall or through) and (g == G_LOBBY or g == G_DOOR):
				door_at = L * 0.5
				if g == G_DOOR:
					door_at = L * _door_fraction(L,fam,tint.b,p,e/L)
		# Custom studio portals, colonnades and arched grand lobbies own their bays.
		var entry_style := fam.get_slice("#",0)
		var chosen: String = mb.desk_style.get("frontage","")
		var portal := chosen in FAC.ENTRANCES and g in [G_LOBBY,G_DOOR] and door_at>=1.2 and L-door_at>=1.2 and top>=3.4
		if g==G_LOADING and chosen in ["metal","steel"] and top>=3.4:
			FAC.dock_finish(mb,pier_metal,p,e,top)
		if portal:
			var at := p+e/L*door_at
			FAC.entry(self,mb,g3(at.x,at.y,0),e/L,minf(door_at,L-door_at),top,g==G_LOBBY)
		elif g==G_LOBBY and door_at>=0 and L>=7.0 and cover_skip=="":
			_landing(mb,(p+q)*0.5,e/L,bbl,bc)
		if not portal and entry_style not in ["garden","clinic"] and g==G_LOBBY and door_at>=0 and L>=7.0 and top>=4.0 and cover_skip=="" and si.kind not in GRAND_KINDS and entry_style not in DISTRICT and not (player_windows and entry_style in POSTWAR):
			_lobby_entry(mb,(p+q)*0.5,e/L,bbl,office,year,bc,si.fh,finish)
		if not portal and player_windows and g==G_LOBBY and i==door_wall and top>4.0*FLOOR_M and L>=6.0 and fam.get_slice("#",0) in TOWERS:
			var mid := (p+q)*0.5
			var classic := fam.get_slice("#",0) in ["vault","parkstone","recessed","petal"]
			_finish("StoneMarquee" if classic else "CableMarquee",g3(mid.x,mid.y,0),e/L,minf(1.25,L/7.0))
		# corners: 16 if the wall before this one also faces the street (a street corner at the
		# wall's start), 128 if the wall after it does (at its end)
		var cf0 := 16 if open[(i - 1 + N) % N] and lens[(i - 1 + N) % N] > 2.0 else 0
		var cf1 := 128 if open[(i + 1) % N] and lens[(i + 1) % N] > 2.0 else 0
		var flags := (64 if party[i] else 0) | (32 if street[i] else 0) | cf0 | cf1 | clampi(roundi(float(shop_vac.get(bbl, 0.0)) * 15.0), 0, 15)
		var col := Color(wc.r, wc.g, wc.b, flags / 255.0)
		var n := Vector3(e.y, 0, e.x) / L
		var y1: float = rake.shoulder if continuous else top + para
		var recessed: bool = loggias and street[i] and not party[i] and L>=3.0*si.bay and top-maxf(base,2.0*si.fh)>=si.fh-0.01
		var fitted: bool = not recessed and player_windows and street[i] and not party[i] and L>=2.0 and ROW_WINDOWS.has(fam.get_slice("#",0))
		# Seeds are in [0,1]. Offset marks walls with actual Blender surrounds.
		var wall_seed := tint.a + (2.0 if fitted else 0.0) + (4.0 if office else 0.0)
		# Loading walls have no entrance coordinate. Reserve -2 for kit docks.
		if g==G_LOADING and works in WORKS:
			door_at=_freight_code(works,grade_level)
		if g==G_SHOP and shop_trades.has(bbl):
			var packed: int = shop_trades[bbl].get((p+q)*0.5,-1)
			if packed>=0: door_at=-1.0-packed
		# One principal opening per deed. The stoop uses the same bay center.
		var tangent_dir := e/L
		if not portal and door_at >= 0.0 and g == G_DOOR and top >= 3.5 and fam.get_slice("#",0) in ["italianate","queenanne","federal","brick"] + ORNATE:
			_portal(mb,p+tangent_dir*door_at,tangent_dir,fam,bc)
			if player_windows and fam.begins_with("italianate"):
				var at := p+tangent_dir*door_at
				_finish("Portal",g3(at.x,at.y,0.0),tangent_dir)
				_finish("Scroll",g3(at.x,at.y,KERB_H-0.05),tangent_dir)
		if recessed:
			_loggia_wall(mb,ring,p,tangent_dir,L,base,top,y1,si,col,Color(fid,float(g),door_at,wall_seed),c1,bc)
			if para>0.25:
				mb.quad(band_mat,g3(p.x,p.y,top),g3(q.x,q.y,top),g3(q.x,q.y,y1),g3(p.x,p.y,y1),-n,ZUV,Vector2.ZERO,wc*0.8)
			continue
		# On new faces behind a residential terrace the unused negative
		# door coordinate records the finished deck elevation. Exclude the
		# flush sides so floor-height doors never open over a drop.
		if not terrace.is_empty() and g==G_NONE and open[i] and L>3.0:
			var clear := true
			for f in [0.16,0.5,0.84]:
				var sample := p.lerp(q,f)+Vector2(n.x,-n.z)*1.1
				if not Geometry2D.is_point_in_polygon(sample,terrace): clear=false
			if clear: door_at=-base
		# Encode tier origin in the otherwise unused fractional part of the
		# ground code only on fitted diagrids. Integer codes remain exact.
		var ground_code := float(g)
		if player_windows and si.kind==FAC.K_DIAGRID and top>maxf(base,2*FLOOR_M)+1:
			ground_code+=minf(0.49,maxf(base,2*FLOOR_M)/4096.0)
		# One balcony system per elevation. A shared setback replaces
		# private stacks on both tiers. Build Desk has its own loggias.
		if gallery and works=="parksouth" and street[i] and not party[i] and upper.is_empty() and terrace.is_empty() and not slab:
			ground_code+=_city_decks(mb,p,e,base,top,vid,tint.g>0.5)/4096.0
		mb.wquad(wall_mat, g3(p.x, p.y, base), g3(q.x, q.y, base), g3(q.x, q.y, y1), g3(p.x, p.y, y1), n,
			[Vector2(0, base), Vector2(L, base), Vector2(L, y1), Vector2(0, y1)], Vector2(L, rake.peak if continuous else top), col,
			Color(fid, ground_code, door_at, wall_seed), c1)
		if continuous:
			_raked_face(mb,p,q,rake,i,col,Color(fid,G_NONE,-1,wall_seed),c1)
		if rounded and L<1.65:
			var left := (p-ring[(i+N-1)%N]).normalized()
			var right := (ring[(i+2)%N]-q).normalized()
			var na := Vector3(left.y,0,left.x)
			var nb := Vector3(right.y,0,right.x)
			mb.curve_normals(na if lens[(i+N-1)%N]>=1.65 else (na+n).normalized(),
				nb if lens[(i+1)%N]>=1.65 else (nb+n).normalized())
		if fitted:
			_row_windows(mb,p,e,base,top,fam,tint.a,bc,wc,i==door_wall and is_roof and fam.begins_with("queenanne"),balconies)
		if i == door_wall and is_roof and fam.begins_with("queenanne") and top >= 2.0 * FLOOR_M:
			# A canted oriel over the entrance. Align the glass with the main floor grid.
			var mid := (p + q) * 0.5
			var tangent := e / L
			var reach := minf(1.95, L * 0.38)
			var nose := mid + Vector2(n.x, -n.z) * 0.92
			var bay := PackedVector2Array([mid - tangent * reach, nose - tangent * reach * 0.6,
				nose + tangent * reach * 0.6, mid + tangent * reach])
			var mask := [true,true,true,false]
			for j in 3:
				var a := bay[j]
				var b := bay[j+1]
				var span := a.distance_to(b)
				var normal := Vector3(b.y-a.y, 0, b.x-a.x) / span
				mb.wquad(wall_mat, g3(a.x,a.y,FLOOR_M), g3(b.x,b.y,FLOOR_M), g3(b.x,b.y,top), g3(a.x,a.y,top), normal,
					[Vector2(0,FLOOR_M),Vector2(span,FLOOR_M),Vector2(span,top),Vector2(0,top)], Vector2(span,top),
					Color(wc.r,wc.g,wc.b,32.0/255.0), Color(fid,0,-1,tint.a),c1)
			for y in range(1, floori(top / FLOOR_M)):
				_band(mb,bay,mask,y*FLOOR_M-0.13,y*FLOOR_M+0.08,0.12,bc,2)
			_band(mb,bay,mask,top-0.36,top,0.21,bc,3)
			for y in [FLOOR_M,top]:
				mb.quad(band_mat,g3(bay[0].x,bay[0].y,y),g3(bay[1].x,bay[1].y,y),
					g3(bay[2].x,bay[2].y,y),g3(bay[3].x,bay[3].y,y),Vector3.UP if y==top else Vector3.DOWN,ZUV,Vector2.ZERO,bc)
			var center := g3(nose.x,nose.y,top)
			var dx := Vector3(tangent.x,0,-tangent.y) * reach
			var apex := center + Vector3.UP * reach
			mb.tri(band_mat,center-dx,center+dx,apex,n,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,wc)
			# Concentric stone and glass discs in the pediment.
			var eye := center + Vector3.UP * reach * 0.38
			for layer in 2:
				var origin := eye + n * (layer + 1) * 0.015
				var radius := reach * (0.2 if layer == 0 else 0.14)
				for segment in 20:
					var angle := TAU * segment / 20.0
					var end := angle + TAU / 20.0
					var u := dx.normalized() * radius
					var v := Vector3.UP * radius
					mb.tri(band_mat,origin,origin+u*cos(angle)+v*sin(angle),origin+u*cos(end)+v*sin(end),
						n,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,bc if layer == 0 else _lin("263536"))
			for side in [-1,1]:
				var foot := center + dx * float(side)
				var lip := Vector3.UP * 0.17
				mb.quad(band_mat,foot,apex,apex+lip,foot+lip,n,ZUV,Vector2.ZERO,bc)
				mb.quad(band_mat,foot+lip,apex+lip,apex+lip-n,foot+lip-n,(Vector3.UP+dx.normalized()*float(side)).normalized(),ZUV,Vector2.ZERO,bc)
		var style_key := fam.get_slice("#",0)
		if street[i] and not party[i] and not slab:
			_neighborhood(mb,style_key,p,e,base,top,door_at,g,is_roof and final_tier,bc,tint.b,wc,si.bay,float(loading.get(i,0.0)))
			if vid>=0 and not player_windows and not gallery and style_key in ["fluted","madison"] and not continuous:
				_curtain_posts(fam,p,e,base,top,si)
			if not balconies and not loggias and not rounded and (vid>=0 or player_windows):
				if style_key in ["civic","oriel"] and not gallery and not mb.custom_depth:
					_office_front(mb,p,e,base,top,fam,g,col,Color(fid,G_NONE,-1,wall_seed),c1,bc)
				_midrise_face(fam,p,e,base,top,g,is_roof and final_tier,wc,bc,tint.b)
				if style_key=="brick" and vid>=0 and bbl!="" and not player_windows and not gallery and base<0.5 and open[i]:
					_brick_reveals(mb,p,e,top,fam,wc,bc,tint.a)
		# Both generated and player-built Harbor walls. Recessed sections
		# have already returned above. Skip party walls and balcony fronts.
		if style_key=="harbor" and street[i] and not party[i] and not gallery and not balconies and (vid>=0 or player_windows):
			_harbor_mullions(p,e,base,top,fam)
		if vid>=0 and not player_windows and not gallery and street[i] and not party[i] \
				and float(top_of_bbl.get(bbl,top))>=4*FLOOR_M and (style_key in ["avenue","waffle","exchange"] or (style_key=="breuer" and office and bbl!="")):
			var tower := float(top_of_bbl.get(bbl,top))>=85.0
			var cast := false
			if style_key in ["waffle","breuer"] and not slab and not balconies and not loggias and not rounded and not mb.custom_depth and float(top_of_bbl.get(bbl,top))<60.0:
				cast=_cast_front(p,e,base,top,fam,g,wc,bc,_h(bbl+":cast"))
			if not cast: _shaft_piers(p,e,base,top,fam,tower)
			if tower and style_key=="avenue":
				_avenue_bays(mb,p,e,base,top,fam,col,Color(fid,G_NONE,-1,wall_seed),c1,bc)
		# Keep the terrace family on the lower floors of a stepped plate.
		var stepped_deck: bool = vid>=0 and not player_windows and not gallery and not slab and not office and base<0.5 \
				and style_key=="terraces" and top>=12.0 and top<=float(FAC.FIT["terraces"][3])*FLOOR_M
		if (gallery or stepped_deck) and open[i]:
			# Keep the family chosen for this lot visible above the shops.
			var bays := floori(L/si.bay)
			if style_key=="terraces" and bays>=4:
				_city_terraces(mb,p,e/bays,bays,top,tint,bc)
			elif style_key in ["recessed","petal"] and bays>=3:
				_tower_face(mb,p,e,base,top,fam,bc,col,Color(fid,G_NONE,-1,wall_seed),c1,false)
			elif style_key=="waffle" and tint.b<0.5 and bays>=4:
				_shaft_piers(p,e,base,top,fam)
				for level in range(2,floori(top/FLOOR_M),2):
					var z := level*FLOOR_M
					_band(mb,PackedVector2Array([p,q]),[true,false],z-0.22,z+0.15,0.32,bc)
			elif style_key in ["sutton","waffle"]:
				_gallery(mb,p,e,top,y1,fam,wc)
		# Draw only on the generated shell. Modelled piers stop at the
		# lobby lintel and stay off exposed party walls and upper wings.
		if vid>=0 and not player_windows and street[i] and not party[i] and not slab:
			if rake.get("part","")=="ServiceSpine" and int(rake.volume.get("_i",-1))==vid:
				_service_risers(p,e,top,si,rake,base)
			elif base<0.5 and is_roof and top>=32.0 and L>=38.0 and style_key in ["parkstone","lincoln","rivercourt","sutton","waffle","madison"]:
				_slab_piers(p,e,top,si,wc)
			if rake.get("blades",false):
				_glass_blades(p,e,base,top,rake if continuous else {},si)
		var stone_bays: bool = vid>=0 and not player_windows and not slab and open[i] and style_key=="parkstone" and top>=17 and L>=9.5 and (top>=45.0 or float(top_of_bbl.get(bbl,top))<=45.0)
		var folded_skin := vid>=0 and top>=30.0 and L>=5.5 and style_key in ["facet","sculpted"]
		if prism and street[i] and not party[i]:
			_prism_coping(p,e,top,prism_uppers)
		if street[i] and not party[i] and style_key=="rivercourt":
			DISTRICT[style_key].detail(self,p,e,base,top,fam,g,door_at>=0 and not portal,is_roof and final_tier and terrace.is_empty(),tint.b)
		elif street[i] and not party[i] and style_key in DISTRICT:
			DISTRICT[style_key].detail(self,p,e,base,top,fam,g,door_at>=0 and not portal,is_roof and final_tier)
		elif (player_windows or folded_skin or prism or stone_bays) and street[i] and not party[i] and style_key in TOWERS:
			_tower_face(mb,p,e,base,y1 if continuous else top,fam,bc,col,Color(fid,G_NONE,-1,wall_seed),c1,player_windows,rake if continuous else {})
		elif street[i] and not party[i] and ((player_windows and style_key in POSTWAR) \
				or style_key in WORKS or (vid>=0 and style_key=="madison")):
			# Generated Madison walls use the lighter folded metal kit.
			# Player projects keep the fully modelled PW4 bays.
			_period_face(mb,p,e,base,top,fam,g,door_at>=0 and not portal,is_roof and final_tier,player_windows,grade_level)
		if street[i] and L > 0.8 and fam.get_slice("#",0) in ORNATE:
			_ornament(mb,p,e,base,top,is_roof and (final_tier or style_key not in ["artdeco","beaux"]),fam,si,bc,wc)
		if para > 0.25:
			# the parapet's inner face, seen from the roof and from above
			mb.quad(band_mat, g3(p.x, p.y, top), g3(q.x, q.y, top), g3(q.x, q.y, y1), g3(p.x, p.y, y1), -n, ZUV, Vector2.ZERO, wc * 0.8)
	if slab:
		_roof(mb, ring, top, tint, fam, year, bbl, vid, deck)
		return
	if _rest_at > 0: await _rest()
	if para > 0.0:
		var cap := _lin("cfcac0") if wc.get_luminance() < 0.35 else _lin("6c7074")   # the coping stands out from the wall
		if si["kind"] in [FAC.K_PRECAST, FAC.K_CONTEMP, FAC.K_METAL, FAC.K_MIDC, FAC.K_RIBBON, FAC.K_GRID]:
			cap = _lin("9aa0a4")   # aluminium flashing
		if mb.desk_trim.a>0: cap = bc
		if fam=="fluted#steel":
			_band(mb,ring,all,top-0.12,top+para+0.06,0.12,bc,0,true)
		else:
			_band(mb, ring, all, top + para - 0.1, top + para + 0.06, 0.12, cap)
	if not upper.is_empty():
		# One sill marks the transfer floor. Only exposed terrace edges
		# carry guards, so the parapet never intersects continuing glass.
		_band(mb,ring,all,top-0.27,top,0.215,bc,0,true)
		for i in N:
			var edge := ring[i]-ring[i-1]
			for run in _exposed_runs(ring[i-1],edge,[upper]):
				if run[0].distance_to(run[-1])<0.28: continue
				var sides := PackedVector2Array([run[0],run[-1]])
				# The return must read from inside the terrace too. The two
				# outward bands alone are open on the camera-facing side.
				var h := 0.78 if deck==4 else 1.03
				_band(mb,sides,[true,false],top,top+h-0.09,0.13,bc*0.64,6)
				_band(mb,sides,[true,false],top+h-0.09,top+h,0.16,bc,0,true)
				var l := g3(sides[0].x,sides[0].y,top)
				var r := g3(sides[1].x,sides[1].y,top)
				var rise := Vector3.UP*h
				mb.quad(band_mat,r,l,l+rise,r+rise,Vector3(-edge.y,0,-edge.x).normalized(),ZUV,Vector2.ZERO,bc*0.55)
				if deck==4:
					var rail := Vector3.UP*1.12
					var posts := ceili(l.distance_to(r)/1.8)
					var finish_rail := _lin("494945")
					_bar(mb,l+rail,r+rail,0.061,finish_rail)
					for j in posts+1:
						var at := l.lerp(r,float(j)/posts)
						_bar(mb,at+rise,at+rail,0.044,finish_rail)
	elif is_roof and not continuous:
		var pc := wc.lerp(bc,0.42) if fam.begins_with("italianate") else _lin(CORNICE_PAINT[int(tint.b * CORNICE_PAINT.size()) % CORNICE_PAINT.size()])
		if mb.desk_trim.a>0: pc = bc
		match si["corn"]:
			"bracket":
				# a pressed-metal cornice, painted: frieze, bed moulding, deep corona, a cap
				# (a tenement's sheet-metal cornice projects 0.6-1.0 m on scroll brackets every bay)
				# Terminate the projecting hood at each frontage. A full mitre
				# extends a metre onto the next house and flickers at equal heights.
				for i in N:
					if not street[i]: continue
					var edge := PackedVector2Array([ring[i],ring[(i+1)%N]])
					if player_windows and fam.begins_with("italianate") and lens[i]>1.3:
						var count := maxi(1,roundi(float(lens[i])/1.35))
						for j in count:
							var at := edge[0].lerp(edge[1],(j+0.5)/count)
							_finish("Dentils",g3(at.x,at.y,top),(edge[1]-edge[0]).normalized(),float(lens[i])/count/1.35,1.0,pc.linear_to_srgb())
					var face := [true,false]
					_band(mb, edge, face, top - 1.0, top - 0.6, 0.12, pc, 3)
					_band(mb, edge, face, top - 0.6, top - 0.45, 0.3, pc, 1)
					_band(mb, edge, face, top - 0.45, top - 0.08, 0.9, pc, 2)
					_band(mb, edge, face, top - 0.08, top + 0.1, 1.0, pc * 0.9, 4)
				_corbels(mb, ring, street, top - 0.45, 0.85, 0.8, 0.3, 0.22, 1.4, pc)
			"loft":
				_band(mb, ring, street, top - 1.3, top - 0.9, 0.22, pc, 3)
				_band(mb, ring, street, top - 0.9, top - 0.75, 0.45, pc, 1)
				_corbels(mb, ring, street, top - 0.75, 0.7, 0.8, 0.35, 0.25, 1.8, pc)   # brackets
				_band(mb, ring, street, top - 0.75, top - 0.1, 0.95, pc, 2)
			"stone":
				_band(mb, ring, street, top - 1.1, top - 0.8, 0.1, bc, 4)
				_band(mb, ring, street, top - 0.8, top - 0.6, 0.25, bc * 0.95, 1)
				_corbels(mb, ring, street, top - 0.6, 0.18, 0.62, 1.0, 0.14, 0.5, bc)   # modillions under the corona
				_band(mb, ring, street, top - 0.6, top - 0.3, 0.75, bc, 2)
				_band(mb, ring, street, top - 0.3, top - 0.1, 0.85, bc * 1.05, 4)
			"corbel":
				_band(mb, ring, street, top - 0.9, top - 0.6, 0.08, wc, 5)
				_band(mb, ring, street, top - 0.6, top - 0.35, 0.16, wc, 5)
				_band(mb, ring, street, top - 0.35, top, 0.26, wc * 0.95)
			"deco":
				_band(mb, ring, street, top - 0.6, top - 0.3, 0.18, bc)
				_band(mb, ring, all, top + para * 0.5, top + para * 0.5 + 0.2, 0.1, bc)
			"tile":
				_band(mb, ring, street, top - 0.25, top + 0.05, 0.45, _lin("a4502e") * (0.85 + 0.3 * tint.g))
			"cap":
				if fam!="fluted#steel" and not prism:
					_band(mb, ring, all, top - 0.1, top + 0.45, 0.12, _lin("6a6e72") if si["curtain"] else bc * 0.9)
	if si.kind==FAC.K_ORIEL and para>0.5 and not mb.custom_depth:
		_band(mb,ring,street,top+0.12,top+0.38,0.31,bc,4)
		_band(mb,ring,street,top+0.38,top+0.55,0.49,bc*1.23,1)
	# Expressed slab edges on post-war frames. Respect a custom wall treatment.
	if si["kind"] in [FAC.K_PRECAST, FAC.K_GRID, FAC.K_BRUTAL, FAC.K_MIDC] and top - base > 6.0 and not (fam.begins_with("civic") and mb.custom_depth):
		var fh2: float = si["fh"]
		var f := ceilf((base + 0.5) / fh2) * fh2
		# a double-height lobby (walls.gdshader modern_lobby) has no slab at its first floor line
		if base < 0.5 and ((gk & 15) == G_LOBBY or (gk >> 4) == G_LOBBY) and top > 4.0 * fh2:
			f = maxf(f, 2.0 * fh2)
		while f < top - 1.2:
			# Bronze ventilation grilles in the solid spandrel between
			# office floors. Stay within the 1.7 m clear masonry zone.
			if office and vid>=0 and not player_windows and bbl!="" and si.kind==FAC.K_BRUTAL and float(top_of_bbl.get(bbl,top))>=65.0 and roundi(f/fh2)%14==0 and f>base+0.9:
				_band(mb,ring,street,f-0.36,f+0.38,0.32,bc.lerp(_lin("858991"),0.36),6)
				_band(mb,ring,street,f+0.38,f+0.56,0.39,bc*1.1,4)
			else:
				_band(mb, ring, street, f - 0.12, f + 0.18, 0.16 if si["kind"] != FAC.K_BRUTAL else 0.3, bc * 1.02, 4)
			f += fh2
	# a base course over the ground floor on masonry styles
	if base < 0.5 and top > FLOOR_M * 2.0 and si["kind"] in [FAC.K_STONE, FAC.K_CASTIRON, FAC.K_DECO, FAC.K_TERRA, FAC.K_MILL, FAC.K_ROMAN]:
		_band(mb, ring, open, si["fh"] * 0.98, si["fh"] * 0.98 + 0.4, 0.1, bc)
	# the storefront cornice: a moulded ledge over every shopfront, the sign band under it
	if base < 0.5 and top > FLOOR_M * 1.4:
		var shopw := []
		var any := false
		for i in N:
			var g: int = (gk & 15) if i == door_wall else (gk >> 4)
			shopw.append(open[i] and g == G_SHOP)
			any = any or shopw[i]
		if any:
			_band(mb, ring, shopw, si["fh"] * 0.98, si["fh"] * 0.98 + 0.32, 0.22, bc * 0.95, 4)
			# the fascia's lower moulding: a small ledge between the sign board and the glass
			_band(mb, ring, shopw, si["fh"] * 0.775, si["fh"] * 0.79, 0.14, bc.lerp(Color(0.035,0.042,0.048),0.64), 0, true)
	# shop awnings on the shopfront walls
	if base < 0.5 and (top > FLOOR_M * 1.4 or mb.desk_style.has("frontage")) and top >= float(si.fh):
		for i in N:
			var g: int = (gk & 15) if i == door_wall else (gk >> 4)
			if open[i] and g == G_SHOP and lens[i] > 3.5:
				_shop_front(mb, ring[i], ring[(i + 1) % N], si, shop_trim, roundi(float(shop_vac.get(bbl, 0.0)) * 15.0) / 15.0, tint.a, shop_trades.get(bbl,{}).get((ring[i]+ring[(i+1)%N])*0.5,-1))
	if continuous:
		for lid in rake.get("lids",[rake.rim]):
			_raked_lid(mb,lid,rake)
	else:
		_roof(mb, ring, top, tint, fam, year, bbl, vid, deck)


# The rings of the same building's taller volumes standing on this roof (a setback's tower).
var vols_of_bbl: Dictionary = {}   # bbl -> its volumes' bidx entries (_bidx_build)

func _uppers(ring: PackedVector2Array, top: float, bbl: String, vid: int) -> Array:
	var out := []
	if bbl == "" or vid < 0:
		return out
	if bidx.is_empty():
		_bidx_build()
	var mine: Array = vols_of_bbl.get(bbl, [])
	if mine.size() < 2:
		return out
	for it in mine:
		if it[5] == vid or float(it[1]) < top - 0.6 or float(it[2]) <= top + 1.0:
			continue
		out.append(it[0])
	return out


# Furniture on a paved roof deck or setback terrace, about half of them: planters along the
# parapet, a table under an umbrella, a pergola over loungers -- kept off the tower that stands on
# the terrace and 1.5 m in from the parapet. Placed while the city loads (the props are baked then).
func _deck_dress(ring: PackedVector2Array, top: float, bbl: String, vid: int, uppers: Array, apartment := false) -> void:
	if props_baked or bbl == "" or _h(bbl + "dress" + str(vid)) > 0.5:
		return
	ring = _ccw(ring)
	var free := func(pt: Vector2, rad: float) -> bool:
		for plan in roof_clearance.get(bbl,[]):
			if not is_equal_approx(top,plan[0]): continue
			var pos: Vector2 = plan[1]*pt
			for rect in plan[2]:
				if rect.grow(rad).has_point(pos): return false
		for o in [Vector2.ZERO, Vector2(rad, 0), Vector2(-rad, 0), Vector2(0, rad), Vector2(0, -rad)]:
			if not Geometry2D.is_point_in_polygon(pt + o, ring):
				return false
			for u in uppers:
				if Geometry2D.is_point_in_polygon(pt + o, u):
					return false
		return true
	var n_items := 0
	var owner_before := prop_owner
	prop_owner = bbl
	for i in ring.size():
		if n_items >= 5:
			break
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var L := p.distance_to(q)
		if L < 4.0:
			continue
		var t := (q - p) / L
		var inn := Vector2(-t.y, t.x)   # inward on a ccw ring
		var hk := _h(bbl + "dk" + str(vid) + "," + str(i))
		var yaw := atan2(t.y, t.x)   # the model's x along the parapet
		if apartment:
			# Check all four corners of each rectangular footprint. A long
			# planter must not straddle a diagonal edge or the terrace door.
			var count := 2 if L>18.0 else 1
			for j in count:
				var along := (0.27+0.16*hk) if j==0 else (0.73+0.08*hk)
				var seat := j==1 and hk<0.65
				var at := p.lerp(q,along)+inn*(1.1 if seat else 0.82)
				var scale_m := 0.82+0.18*_h(bbl+"planter"+str(i)+str(j))
				var safe := true
				for side in [-1.0,1.0]:
					for end in [-1.0,1.0]:
						var pt: Vector2 = at+(t*1.28*side+inn*0.38*end)*scale_m
						if not Geometry2D.is_point_in_polygon(pt,ring): safe=false
				# Require separation from the whole upper polygon (including
				# acute corners which could fall between footprint samples).
				for u in uppers:
					if Geometry2D.is_point_in_polygon(at,u): safe=false
					for k in u.size():
						if Geometry2D.get_closest_point_to_segment(at,u[k-1],u[k]).distance_to(at)<1.5: safe=false
				if safe and n_items<5:
					_add_prop("bal_chairs" if seat else "deck_planter",g3(at.x,at.y,top),yaw,scale_m)
					n_items+=1
			continue
		if hk < 0.45:
			var at := (p + q) * 0.5 + inn * 1.0
			if free.call(at, 0.9):
				_add_prop("deck_planter", g3(at.x, at.y, top), yaw); n_items += 1
		elif hk < 0.75:
			var at := (p + q) * 0.5 + inn * 2.6
			if free.call(at, 1.7):
				_add_prop("deck_umbrella", g3(at.x, at.y, top), hk * TAU); n_items += 1
		elif L > 6.0:
			var at := (p + q) * 0.5 + inn * 3.0
			if free.call(at, 2.2):
				_add_prop("deck_pergola", g3(at.x, at.y, top), yaw); n_items += 1
	prop_owner = owner_before


# The roof: a flat roof's finish by age and kind (roofs.gdshader): tar and gravel on pre-war roofs,
# gravel ballast and grey membrane after the war, white membrane, sedum and terrace pavers since 2000.
# Roof finishes by type and age (roofs.gdshader): 0 white TPO membrane, 1 grey gravel ballast,
# 2 black tar with patched seams, 3 green roof, 4 terrace pavers, 5 aluminium-coated tar,
# 6 black EPDM, 7 dark standing-seam metal (sheds). Tones kept apart so neighbours differ.
const ROOF_TONES := {0: ["b9bab4", "a3a6a4", "959c9b"], 1: ["75726c", "89867d", "5f6365", "918e86"], 2: ["3c3c3c", "433f3b", "393b3d"],
	3: ["ffffff"], 4: ["a5a39d", "999894", "afaca5"], 5: ["94999c", "848b90", "abb0b3"], 6: ["515356", "57595b"], 7: ["595e60", "707578", "41474c", "656961"]}

func _roof(mb: MB, ring: PackedVector2Array, top: float, tint: Color, fam: String, year := 1950, bbl := "", vid := -1, deck := -1) -> void:
	var r := fposmod(tint.a * 13.7, 1.0)
	var kind := 1
	var k_: int = style_info.get(fam, {}).get("kind", -1)
	if fam == "concrete":
		kind = 1
	elif k_ == FAC.K_SHED or k_ == FAC.K_METAL:
		kind = 7 if r < 0.7 else 0                       # sheds: standing seam, or white membrane on big boxes
	elif year < 1946:
		kind = 5 if r < 0.35 else (2 if r < 0.65 else (1 if r < 0.85 else 6))
	elif year < 1975:
		kind = 1 if r < 0.4 else (6 if r < 0.62 else (2 if r < 0.76 else (0 if r < 0.92 else 4)))   # a few roof decks
	elif year < 1990:
		kind = 1 if r < 0.32 else (6 if r < 0.52 else (0 if r < 0.78 else (3 if r < 0.795 else 4)))   # green roofs begin: rare (about 1 in 65)
	else:
		kind = 0 if r < 0.5 else (3 if r < 0.535 else (4 if r < 0.72 else (1 if r < 0.88 else 6)))   # NYC green roofs stay rare even new: about 1 in 30
	# a setback terrace (the same building's tower stands on part of this roof) is paved for its
	# tenants more often than not
	var uppers := _uppers(ring, top, bbl, vid)
	if not uppers.is_empty() and _h(bbl + "terr" + str(vid)) < 0.65:
		kind = 4
	if deck >= 0: kind = deck
	if vid>=0 and deck<0 and kind==4 and not uppers.is_empty() and top<46.0:
		# Clip the railing to the open parts of a setback. The upper wings
		# may meet the edge mid-bay, especially around a shared courtyard.
		if terrace_glass==null: terrace_glass=_railglass()
		var trim := _lin("8f9b9e")
		for i in ring.size():
			var p := ring[i]
			var e := ring[(i+1)%ring.size()]-p
			if e.length()<0.3: continue
			for run in _exposed_runs(p,e,uppers):
				var a: Vector2 = run[0]
				var b: Vector2 = run[-1]
				if a.distance_to(b)<0.2: continue
				var l := g3(a.x,a.y,top)
				var right := g3(b.x,b.y,top)
				var h := Vector3.UP*1.12
				mb.quad(terrace_glass,l,right,right+h,l+h,(right-l).cross(h).normalized())
				_bar(mb,l+h,right+h,0.07,trim)
				var panels := ceili(a.distance_to(b)/1.7)
				for j in range(panels+1):
					var post := l.lerp(right,float(j)/panels)
					_bar(mb,post,post+h,0.048,trim)
	if deck < 0 and kind == 4 and not mason.has_top(bbl, top) and not (skyline_roofs.has(bbl) and absf(top - top_of_bbl[bbl]) < 0.1):
		_deck_dress(ring, top, bbl, vid, uppers)
	var tones: Array = ROOF_TONES[kind]
	var rc := _lin(tones[int(tint.g * tones.size()) % tones.size()])
	if deck==4 and vid>=0:
		rc=rc.lerp(_lin("736d63"),0.66)
	rc.a = kind / 255.0
	# UV2: the building's own seed (drains line up per roof) and the bearing of its longest edge, so
	# a green roof's beds and paths run parallel to the parapets
	var lg := 0.0
	var ang := 0.0
	for i in ring.size():
		var e := ring[(i + 1) % ring.size()] - ring[i]
		if e.length() > lg:
			lg = e.length(); ang = atan2(-e.y, e.x)   # world z is -y
	var sd := Vector2(tint.r, fposmod(ang / TAU, 1.0))
	# The service walk follows the real unit bank in the same roof-local
	# frame as the seams. Zero is the default for roofs without a bank.
	var walk := 0.0
	if vid>=0 and kind in [0,1,2,5,6]:
		for plan in roof_clearance.get(bbl,[]):
			if is_equal_approx(top,plan[0]) and plan[3]!=null and Geometry2D.is_point_in_polygon(plan[3],ring):
				walk = -Vector2(sin(ang),cos(ang)).dot(plan[3])
				break
	var edge := Vector2(walk,0)
	var field_uv := Vector2(walk,1)
	# a 1.2 m strip along the parapet (UV.y 0 at the wall to 1 inside, where grime collects), the
	# rest of the roof inside it
	var inner := ring
	var off := Geometry2D.offset_polygon(ring, -1.2)
	if off.size() == 1 and _area(off[0]) > _area(ring) * 0.25:
		inner = _ccw(off[0])
		var N := ring.size()
		for i in N:
			var p := ring[i]
			var q := ring[(i + 1) % N]
			var L := p.distance_to(q)
			if L < 0.05:
				continue
			var n := Vector2((q - p).y, -(q - p).x) / L
			var pi_ := p - n * 1.2
			var qi := q - n * 1.2
			mb.quad(roofs_mat, g3(p.x, p.y, top), g3(q.x, q.y, top), g3(qi.x, qi.y, top), g3(pi_.x, pi_.y, top), Vector3.UP,
				[edge,edge,field_uv,field_uv], sd, rc)
	var tri := Geometry2D.triangulate_polygon(inner)
	for i in range(0, tri.size() - 2, 3):
		var a := inner[tri[i]]; var b := inner[tri[i + 1]]; var c := inner[tri[i + 2]]
		mb.tri(roofs_mat, g3(a.x, a.y, top + 0.005), g3(b.x, b.y, top + 0.005), g3(c.x, c.y, top + 0.005), Vector3.UP, field_uv, field_uv, field_uv, sd, rc)


var top_of_bbl: Dictionary = {}
# The signs already assigned each let bay. Carry those same runs in
# CUSTOM0.z (unused door coordinate on G_SHOP). Four 3-bit trades and
# three 4-bit boundaries fit exactly in a flat 32-bit float. On walls
# longer than 15 bays use proportional boundaries, reserving 15 for end.
var shop_trades := {}

static func pack_trades(runs: Array, count: int) -> int:
	var bits := int(runs[0][1])
	for j in range(1,4):
		var first := 15
		if j<runs.size():
			first=mini(14,roundi(runs[j][0]*15.0/maxi(count,15)))
			bits |= int(runs[j][1]) << (3*j)
		bits |= first << (8+4*j)
	return bits


func set_shop_trades(bbl: String, walls: Dictionary) -> void:
	if shop_trades.get(bbl,{})==walls: return
	if walls.is_empty(): shop_trades.erase(bbl)
	else: shop_trades[bbl]=walls
	_queue_shops(cell_of_bbl.get(bbl,""))


var shop_vac: Dictionary = {}   # bbl -> share of its shop units standing empty (set_shop_vacancy)


# The game's retail leases, building by building: [{bbl, vacant}] with vacant the share (0..1) of
# the building's shop units that have no tenant. Empty units draw papered, whitewashed or shuttered
# glass or a bare room, a painted-out fascia and no awning; only the lots that changed are rebuilt.
# THE rule for which shop units stand empty, shared by walls.gdshader (the same arithmetic on the
# vertex flag), _shop_front, and signs.gd: units are numbered along each street wall, unit_count() of
# them; unit si is empty when fract((si + 1) * 0.618034 + seed) < the building's vacant share.
const SHOP_UNIT_M := 5.6

static func unit_count(wall_len: float) -> int:
	# Vector2 length is single precision. Allow a millimetre at exact
	# multiples (11.2 m rounds down), as in walls.gdshader.
	return maxi(1, floori((wall_len + 0.001) / SHOP_UNIT_M))


static func _unit_vacant(vac: float, seed: float, si: int) -> bool:
	return fposmod((si + 1.0) * 0.618034 + seed, 1.0) < vac - 0.001


# Is shop unit si (0-based, counted from the wall's first corner in the footprint's CCW order)
# of building bbl empty? wall_len (optional) bounds si; the unit width is wall_len / unit_count.
func is_unit_vacant(bbl: String, si: int, wall_len := -1.0) -> bool:
	if si < 0 or (wall_len > 0.0 and si >= unit_count(wall_len)):
		return false
	var vac := roundi(float(shop_vac.get(bbl, 0.0)) * 15.0) / 15.0   # what the shader sees (4 bits)
	return _unit_vacant(vac, _tint(bbl).a, si)


# The life step's {t:"signs"} items straight from the page: let (0..1) is the leased share of a
# building's shop floor (absent = fully let). Turns them into set_shop_vacancy's form.
func set_shop_let(sign_items: Array) -> void:
	var v := []
	for it in sign_items:
		if it.has("let"):
			v.append({"bbl": str(it["bbl"]), "vacant": 1.0 - float(it["let"])})
	set_shop_vacancy(v)


var _vacancy_said = null             # heard while the blocks are being drawn on their thread, which reads what is known: taken after

func set_shop_vacancy(items: Array) -> void:
	if _drawing:
		_vacancy_said = items
		return
	var nv := {}
	for it in items:
		nv[str(it["bbl"])] = clampf(float(it.get("vacant", 0.0)), 0.0, 1.0)
	var touched := {}
	for bbl in nv:
		if absf(float(nv[bbl]) - float(shop_vac.get(bbl, 0.0))) > 0.03:
			touched[cell_of_bbl.get(bbl, "")] = true
	for bbl in shop_vac:
		if not nv.has(bbl):
			touched[cell_of_bbl.get(bbl, "")] = true
	shop_vac = nv
	if not touched.is_empty(): reflection_revision += 1
	for key in touched:
		_queue_shops(key)

func _top_of(b: Dictionary) -> float:
	return float(top_of_bbl.get(str(b["bbl"]), b["height"]))


func _cell_key(v: Vector2) -> String:
	return "%d,%d" % [floori(v.x / CHUNK), floori(v.y / CHUNK)]


static func _centroid(r: PackedVector2Array) -> Vector2:
	var c := Vector2.ZERO
	for v in r: c += v
	return c / maxi(1, r.size())


func _add_prop(kind: String, at: Vector3, yaw: float, s := 1.0) -> void:
	var cell := "%d,%d" % [floori(at.x / PROP_CELL), floori(at.z / PROP_CELL)]
	if not prop_xf.has(kind):
		prop_xf[kind] = {}
	if not prop_xf[kind].has(cell):
		prop_xf[kind][cell] = []
	prop_xf[kind][cell].append(Transform3D(Basis(Vector3.UP, yaw).scaled(Vector3.ONE * s), at))
	if not prop_own.has(kind):
		prop_own[kind] = {}
	if not prop_own[kind].has(cell):
		prop_own[kind][cell] = []
	prop_own[kind][cell].append(prop_owner)
	if prop_owner != "":
		if not prop_cells_of.has(prop_owner):
			prop_cells_of[prop_owner] = {}
		prop_cells_of[prop_owner][kind + "|" + cell] = true


# Balconies on apartment buildings (the wall kit's, and a dyn building's: _dyn_kit): into sink as
# [kind, at, yaw]. opens: [[length, edge index], ...] of the walls with nothing against them.
func _balconies(b: Dictionary, fam: String, si: Dictionary, cls: String, year: int, floors: int, top: float, fh: float, ring: PackedVector2Array, opens: Array, sink: Array, force := false, wings: Array = []) -> void:
	var bbl := str(b["bbl"])
	var N := ring.size()
	# balconies on post-war apartment slabs: every other bay of the street walls, floor 2 up
	var kind_b: int = si["kind"]
	# (and on post-1990 apartment towers of any skin, glass included: two in three have them)
	var modern_b := year >= 1990 and kind_b in [FAC.K_CURTAIN, FAC.K_FINS, FAC.K_METAL, FAC.K_CONTEMP, FAC.K_PRECAST, FAC.K_BRICK]
	# (force: the player's design asked for balconies: every street wall that holds them, whatever the class)
	if not force and fam.get_slice("#",0)=="parksouth": return  # handled by _city_decks
	if (force and floors >= 3) or cls in ["multifamily", "residential", "mixed"] and year >= 1950 and floors >= 4 and (kind_b in [FAC.K_PRECAST, FAC.K_BRICK, FAC.K_CONTEMP, FAC.K_MIDC] or modern_b) \
			and not (kind_b == FAC.K_BRICK and year < 1955) and _h(bbl + "balc") < (0.66 if modern_b else 0.5):
		var bay: float = si["bay"]
		var cpb := _crown_plan(b, fam)
		var btop: float = cpb["cut"] if not cpb.is_empty() and cpb.has("cut") and cpb["cut"] < top - 0.5 else top   # never on a set-back storey
		var first := ceili((float(b.base) - 0.01) / fh)
		var stack := 2 + int(_h(bbl + "bs") * 2.0)   # a stack of balconies every second or third bay
		for o in opens:
			var L: float = o[0]
			if L < 8.0:
				continue
			var p := ring[o[1]]
			var q := ring[(o[1] + 1) % N]
			var t := (q - p) / L
			var n := Vector2(t.y, -t.x)
			var yaw := atan2(n.x, -n.y)
			var nbay: float = maxf(1.0, floor(L / bay))
			var bw: float = L / nbay
			# Avoid the projecting frames. An explicit balcony selection
			# overrides the frames in _volume and owns the complete frontage.
			var key := fam.get_slice("#",0)
			if not force and (key=="rivercourt" or (key=="terraces" and int(nbay)>=4 and top<=float(FAC.FIT["terraces"][3])*FLOOR_M)): continue
			var reserved := _framed_bays(int(nbay),key=="vault") if not force and key in ["podium","vault"] else []
			for k in int(nbay):
				if k in reserved or k-1 in reserved: continue
				if k % stack != 0 or k == 0 or k == int(nbay) - 1:
					continue
				var at := p + t * ((k + 0.5) * bw) + n * 0.01
				var hk := _h(bbl + "bk" + str(k) + str(o[1]))
				# each stack its own balustrade on a modern building: frameless glass on most, bars on some
				var bkind := "balcony_glass" if modern_b and fposmod(hk * 7.7, 1.0) < 0.7 else "balcony"
				var f0 := 1 + int(hk * 2.0)            # some stacks start a floor higher
				var skip := int(fposmod(hk * 13.0, 1.0) * float(floors))   # one floor of the stack left open
				for f in range(maxi(f0,first), floors):
					var y := f * fh
					if y > btop - 2.5:
						break
					if f == skip and floors > 5:
						continue
					# A neighbouring wing can meet only part of this wall.
					var blocked := false
					for wing in wings:
						if y+1.0>=wing[1] and y+1.0<wing[2] and Geometry2D.is_point_in_polygon(at+n,wing[0]):
							blocked = true
							break
					if blocked: continue
					sink.append([bkind, g3(at.x, at.y, y), yaw])
					# what people keep out there: plants, a table and chairs, a bike (about one in three)
					var lk := _h(bbl + "bl" + str(k) + "," + str(f) + "," + str(o[1]))
					if lk < 0.34:
						var item := "bal_plant" if lk < 0.16 else ("bal_chairs" if lk < 0.27 else "bal_bike")
						var off: float = (lk * 9.0 - floor(lk * 9.0) - 0.5) * 1.2
						var ip: Vector2 = at + n * (0.95 if item != "bal_bike" else 1.15) + t * off
						sink.append([item, g3(ip.x, ip.y, y + 0.16), yaw + (PI * 0.5 if item == "bal_bike" else 0.0)])


# A building the game puts up later (a dyn item) gets the wall kit a payload building gets at
# load -- its balconies, plants and bikes -- in MultiMeshes of their own, rebuilt when dyn changes
# (the load-time props are baked per cell and never rebuilt).
var dyn_props: Dictionary = {}    # bbl -> [[kind, at, yaw]]
var dyn_prop_mmis: Dictionary = {}   # kind -> [MultiMeshInstance3D per part]
var dyn_props_dirty := false

func _open_faces(ring: PackedVector2Array, base: float) -> Array:
	var opens := []
	for i in ring.size():
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var L := p.distance_to(q)
		if L >= 0.5 and _cover(p, q, base) <= 0.0:
			opens.append([L, i])
	opens.sort_custom(func(a, c): return a[0] > c[0])
	return opens

func _dyn_kit(it: Dictionary, ring: PackedVector2Array, fam: String, spans: Array, year: int, gk: int, force_balc := false, loggias := false) -> void:
	var bbl := str(it["bbl"])
	ring = _ccw(ring)
	var opens := _open_faces(ring,0.0)
	var si: Dictionary = style_info.get(fam, style_info["brick"])
	var sink := []
	# Historic balconies are fitted to individual openings by _row_windows.
	if not loggias and not ROW_WINDOWS.has(fam.get_slice("#",0)) and fam.get_slice("#",0) not in ["sutton","parksouth"] and fam.get_slice("#",0) not in DISTRICT and (force_balc or (fam.get_slice("#",0) not in TOWERS and fam.get_slice("#",0) not in POSTWAR)):
		# Anchor each run to the same corner treatment and heights as the
		# finished walls. The desk has already resolved its own crown.
		for span in spans:
			var plate: PackedVector2Array = span[0]
			var faces := opens if span[1]==0.0 and plate==ring else _open_faces(plate,span[1])
			var wings := []
			for other in spans:
				if not is_same(other,span) and other[1]<span[2] and other[2]>span[1]:
					wings.append(other)
			_balconies({"bbl":bbl,"base":span[1],"roof":0},fam,si,str(it["cls"]),year,
				int(it.get("floors",1)),span[2],float(si["fh"]),plate,faces,sink,force_balc,wings)
	if (gk & 15) == G_DOOR and not opens.is_empty() and opens[0][0] > 3.5 and si["kind"] in STOOP_KINDS:
		var i: int = opens[0][1]
		var front := _street_lobby(bbl,ring,opens)
		if front>=0: i=front
		var length := ring[i].distance_to(ring[(i+1)%ring.size()])
		var t := (ring[(i+1)%ring.size()]-ring[i]).normalized()
		var normal := Vector2(t.y,-t.x)
		var frac := _door_fraction(length,fam,_tint(bbl).b,ring[i],t)
		var at := ring[i]+t*length*frac+normal*0.02
		sink.append(["steps", g3(at.x,at.y,KERB_H-0.05), atan2(normal.x,-normal.y)])
	dyn_props[bbl] = sink
	_dyn_props_queue()

func _dyn_props_queue() -> void:
	if not dyn_props_dirty:
		dyn_props_dirty = true
		call_deferred("_dyn_props_refresh")

# Not while a thread puts buildings up: _dyn_kit adds to this list there, and a year-20 Great City save crashed as it loaded
# (tools/check-lanes.py holds a deferred call against the threads, and looks for this wait). Still dirty until then, so the thread asks for no second one.
func _dyn_props_refresh() -> void:
	while not _threads.is_empty(): await get_tree().process_frame
	dyn_props_dirty = false
	for bbl in dyn_props.keys():
		var it = dyn.get(bbl)
		if it == null or _open_site(it):
			dyn_props.erase(bbl)
	var xs := {}
	for bbl in dyn_props:
		for e in dyn_props[bbl]:
			if not xs.has(e[0]):
				xs[e[0]] = []
			xs[e[0]].append(Transform3D(Basis(Vector3.UP, float(e[2])), e[1]))
	for kind in dyn_prop_mmis:
		if not xs.has(kind):
			for mmi in dyn_prop_mmis[kind]:
				mmi.multimesh.instance_count = 0
	for kind in xs:
		var parts: Array = prop_meshes.get(kind, [])
		if not dyn_prop_mmis.has(kind):
			dyn_prop_mmis[kind] = []
			for part in parts:
				var mmi := MultiMeshInstance3D.new()
				mmi.multimesh = MultiMesh.new()
				mmi.multimesh.transform_format = MultiMesh.TRANSFORM_3D
				mmi.multimesh.mesh = part[0]
				if part.size() > 2 and part[2] != null:
					mmi.material_override = part[2]
				mmi.layers = Layers.SMALL
				add_child(mmi)
				dyn_prop_mmis[kind].append(mmi)
		var list: Array = xs[kind]
		for pi in parts.size():
			var mm: MultiMesh = dyn_prop_mmis[kind][pi].multimesh
			mm.instance_count = list.size()
			for i in list.size():
				mm.set_instance_transform(i, list[i] * parts[pi][1])


# A building's roof and wall kit belongs to the building: when the game replaces the lot (a dyn
# item: torn down, building, or a new building), its tanks, bulkheads, fire escapes and stoops go
# with it. Props are MultiMeshes per kind and cell, so the instances are collapsed, not removed.
var prop_owner := ""                  # the bbl whose kit _add_prop is placing
var prop_own: Dictionary = {}         # kind -> {cell -> [bbl per instance]}
var prop_cells_of: Dictionary = {}    # bbl -> {"kind|cell": true}
var prop_mmis: Dictionary = {}        # "kind|cell" -> [[MultiMesh, centre, part transform]]

func _props_follow_dyn(bbls: Array) -> void:
	var keys := {}
	for bbl in bbls:
		for k in prop_cells_of.get(bbl, {}):
			keys[k] = true
	for k in keys:
		var kc: PackedStringArray = k.split("|")
		var xs: Array = prop_xf[kc[0]][kc[1]]
		var own: Array = prop_own[kc[0]][kc[1]]
		for e in prop_mmis.get(k, []):
			var mm: MultiMesh = e[0]
			var c: Vector3 = e[1]
			for i in xs.size():
				var x: Transform3D = xs[i]
				var gone: bool = own[i] != "" and dyn.has(own[i])
				mm.set_instance_transform(i + (int(e[3]) if e.size() > 3 else 0), Transform3D(x.basis.scaled(Vector3.ZERO) if gone else x.basis, x.origin - c) * e[2])


var rust_by_bbl: Dictionary = {}   # bbl -> [[a, b, c, d, n, height, fh]] (rust.gdshader under fire escapes)
var rust_mat: ShaderMaterial

# Occlusion culling (as open-world games do): the walls of a cell's standing buildings, as one invisible
# occluder, so the renderer skips what they hide (a street's far side, the blocks behind). A child of the
# cell's mesh, so it is rebuilt with it when a lot changes. Low and small buildings are left out.
const OCC_MIN_H := 8.0
func _cell_occluder(key: String, parent: Node3D) -> void:
	var vs := PackedVector3Array()
	var ix := PackedInt32Array()
	for b in vols_by_cell.get(key, []):
		var bbl := str(b.get("bbl", ""))
		if bbl != "" and (dyn.has(bbl) or mason.of.has(bbl)):
			continue
		var y0 := float(b["base"])
		var y1 := float(b["height"])
		if y1 - y0 < OCC_MIN_H:
			continue
		var r: PackedVector2Array = b["r2"]
		var n := r.size()
		for k in n:
			var a := r[k]
			var c := r[(k + 1) % n]
			if a.distance_squared_to(c) < 1.0:
				continue
			var o := vs.size()
			vs.append_array([Vector3(a.x, y0, -a.y), Vector3(c.x, y0, -c.y), Vector3(c.x, y1, -c.y), Vector3(a.x, y1, -a.y)])
			ix.append_array([o, o + 1, o + 2, o, o + 2, o + 3])
	if ix.is_empty():
		return
	var occ := ArrayOccluder3D.new()
	occ.set_arrays(vs, ix)
	var oi := OccluderInstance3D.new()
	oi.occluder = occ
	parent.add_child(oi)
	oi.global_transform = Transform3D.IDENTITY


# Top surface in payload metres (+east,+north, i.e. world x,-z). Collect
# actual plates as the cell is meshed so setbacks, corner cuts and replacement
# buildings agree with the visible city. A tile can have several owners.
class ReflectionField:
	# Use the same stable finish as the visible elevation. Keep a little
	# of the original glass behind the coating, in linear light.
	static func pane_color(family: String, parcel: float, glass: Color) -> Color:
		var design := family if FAC.GLASS_BY_DESIGN.has(family) else family.get_slice("#",0)
		if not FAC.GLASS_BY_DESIGN.has(design): return glass
		var choice: String = FAC.GLASS_BY_DESIGN[design][0 if parcel<0.30 else (1 if parcel<0.70 else 2)]
		var tint: Vector3 = FAC.GLAZING[choice][0]
		var optics: Vector4 = FAC.GLAZING[choice][1]
		var grey := glass.get_luminance()
		var backing := glass.lerp(Color(grey,grey,grey),0.76)
		var filter_rgb := tint.lerp(Vector3.ONE,0.16)*optics.w
		return backing*Color(filter_rgb.x,filter_rgb.y,filter_rgb.z)

	# Orientation modulo a half turn, fitted bay spacing in metres / 8,
	# clear width and height fractions. Reserve zero alpha for landmarks.
	static func bay_grid(ring: PackedVector2Array, style: Dictionary) -> Color:
		var axis := Vector2.ZERO
		for i in ring.size():
			var edge := ring[i]-ring[i-1]
			if edge.length_squared()>axis.length_squared(): axis = edge
		var length := axis.length()
		var bays := maxi(1,floori(length/float(style.bay)))
		return Color(fposmod(axis.angle(),PI)/PI,minf(1.0,length/(8.0*bays)),style.ww,style.wh)

	# The coarse march finds a neighbouring lot. A fitted rectangular
	# plate then lets the shader resolve its actual wall rather than
	# drawing window rows on a staircase of two-metre height samples.
	# For other shapes, store the nearest finite edge instead (below).
	static func facade_box(ring: PackedVector2Array, layout: Color) -> Color:
		if layout.a<=0.0 or ring.size()!=4: return Color.TRANSPARENT
		var u := Vector2.from_angle(layout.r*PI)
		var v := Vector2(-u.y,u.x)
		var center := (ring[0]+ring[1]+ring[2]+ring[3])*0.25
		var half := Vector2.ZERO
		for p in ring:
			var d := p-center
			half += Vector2(absf(d.dot(u)),absf(d.dot(v)))*0.25
		if minf(half.x,half.y)<1.0: return Color.TRANSPARENT
		for p in ring:
			var d := p-center
			if absf(absf(d.dot(u))-half.x)>0.55 or absf(absf(d.dot(v))-half.y)>0.55:
				return Color.TRANSPARENT
		return Color(center.x,center.y,half.x,half.y)

	# Negative half-length marks a segment in the same half-float atlas.
	# Keep the tests in metres, including on non-square city maps.
	# Complex outlines retain the filtered height-field approximation.
	static func facade_edges(ring: PackedVector2Array) -> PackedColorArray:
		var edges := PackedColorArray()
		if ring.size()>16: return edges
		for i in ring.size():
			var d := ring[i]-ring[i-1]
			var center := (ring[i]+ring[i-1])*0.5
			edges.append(Color(center.x,center.y,-0.5*d.length(),d.angle()))
		return edges

	func _paint_edges(span: Rect2i, ring: PackedVector2Array, edges: PackedColorArray, cache: Image, offset: Vector2i) -> void:
		# A neighbouring demolition dirties the whole tile. Its other
		# plates keep the exact same spans until replaced. Reuse their fits.
		var local := Rect2i(span.position-offset,span.size)
		if cache and cache.get_pixelv(local.position).b<0.0:
			boxes.blit_rect(cache,local,span.position)
			return
		var p := bounds.position+(Vector2(span.position)+Vector2(0.5,0.5))*texel
		for x in range(span.position.x,span.end.x):
			var nearest := INF
			var edge := Color.TRANSPARENT
			for i in edges.size():
				if edges[i].b>=-0.25: continue
				var q := Geometry2D.get_closest_point_to_segment(p,ring[i-1],ring[i])
				var distance := p.distance_squared_to(q)
				if distance < nearest:
					nearest = distance
					edge = edges[i]
			boxes.set_pixel(x,span.position.y,edge)
			p.x += texel.x
		if cache: cache.blit_rect(boxes,span,local.position)

	var boxes: Image
	var boxes_texture: ImageTexture
	var grid: Image
	var grid_texture: ImageTexture
	const TILE := 64
	var image: Image
	var texture: ImageTexture
	var ground_texture: ImageTexture
	var bounds: Rect2
	var texel: Vector2
	var cells := {}
	var owners := {}
	var dirty := {}
	var changed := {}
	var uploads := 0
	# Use the existing sorted layers for a conservative roof envelope.
	# Stored on the CPU, including updates after construction/demolition.
	var tile_tops := {}

	func nearby_top(eye: Vector3) -> float:
		var tile_size := texel*TILE
		var pos := Vector2(eye.x,-eye.z)-bounds.position
		var tile := Vector2i((pos/tile_size).floor())
		var top := 0.0
		# Include neighbouring tiles before their roofs enter the near plane.
		# Taper the guard as the eye moves away from a tall neighbour.
		for i in range(-1,2):
			for j in range(-1,2):
				var key := tile+Vector2i(i,j)
				if not tile_tops.has(key): continue
				var gap := (pos-(Vector2(key)+Vector2(0.5,0.5))*tile_size).abs()-tile_size*0.5
				var distance := maxf(gap.x,gap.y)
				var weight := 1.0-smoothstep(32.0,60.0,distance)
				top = maxf(top,minf(tile_tops[key],eye.y)*weight)
		return top

	# The share of the sky that the street about a spot sees, from the roofs round it: 1 in an open field, 0.1 between towers.
	func sky_seen(at: Vector2) -> float:
		var size := image.get_size()
		var sum := 0.0
		var ways := 0
		for spot: Vector2 in [at, at+Vector2(20,0), at-Vector2(20,0), at+Vector2(0,20), at-Vector2(0,20)]:
			var own := Vector2i(((spot-bounds.position)/texel).floor())
			if not Rect2i(Vector2i.ZERO,size).has_point(own) or image.get_pixelv(own).r>3.0: continue
			for k in 8:
				var way := Vector2.from_angle(TAU*(k+0.5)/8.0)
				var rise := 0.0
				for far: float in [5.0,9.0,15.0,24.0,38.0,60.0,95.0]:
					var px := Vector2i(((spot+way*far-bounds.position)/texel).floor())
					if px.x<0 or px.y<0 or px.x>=size.x or px.y>=size.y: break
					rise = maxf(rise,image.get_pixelv(px).r/far)
				sum += 1.0/(1.0+rise*rise)
				ways += 1
		return sum/ways if ways>0 else 0.4

	func _init(rect: Rect2) -> void:
		bounds = rect
		var pixels := Vector2i((rect.size / 2.0).floor().clamp(Vector2.ONE, Vector2(1024,1024)))
		texel = rect.size / Vector2(pixels)
		image = Image.create(pixels.x, pixels.y, false, Image.FORMAT_RGBAH)
		boxes = Image.create(pixels.x,pixels.y,false,Image.FORMAT_RGBAH)
		grid = Image.create(pixels.x, pixels.y, false, Image.FORMAT_RGBA8)

	# What a cell adds: [ring, height, colour, layout], or a whole building, which `drawn` (mason.gd field) makes into such.
	var drawn := Callable()
	func replace(key: String, plates: Array) -> void:
		if cells.has(key):
			if cells[key].plates == plates: return
			for tile in cells[key].tiles:
				owners[tile].erase(key)
				dirty[tile] = true
		var tiles := {}
		var frame := Rect2i(Vector2i.ZERO, image.get_size())
		var flat := []
		for plate in plates:
			if plate is Dictionary: flat.append_array(drawn.call(plate))
			else: flat.append(plate)
		for plate in flat:
			if plate[0].size()<3 or plate[1]<=0.0: continue
			var ring: PackedVector2Array = plate[0].duplicate()
			var box := Rect2()
			for i in ring.size():
				ring[i] = (ring[i]-bounds.position)/texel
				if i == 0: box.position = ring[i]
				else: box = box.expand(ring[i])
			var lo := Vector2i(box.position.floor())
			var clip := Rect2i(lo,Vector2i(box.end.ceil())-lo).intersection(frame)
			if not clip.has_area(): continue
			# Premultiply by elevation so bilinear samples along a lot edge
			# preserve its material even when the adjacent texel is empty.
			var c: Color = plate[2] if plate.size()>2 else Color(0.25,0.23,0.21)
			var h: float = plate[1]
			var entry := [ring,h,clip,Color(h,h*c.r,h*c.g,h*c.b),plate[3] if plate.size()>3 else Color.TRANSPARENT]
			entry.append(facade_box(plate[0],entry[4]))
			var segments := Callable()
			if entry[4].a>0.0 and entry[5]==Color.TRANSPARENT:
				var edges := facade_edges(plate[0])
				if not edges.is_empty():
					# Limit the CPU copy to 32 KiB per irregular footprint.
					var cache: Image
					if clip.get_area()<=4096:
						cache = Image.create(clip.size.x,clip.size.y,false,Image.FORMAT_RGBAH)
						cache.fill(Color(0,0,0,0))
					segments = _paint_edges.bind(plate[0],edges,cache,clip.position)
			entry.append(segments)
			var start := clip.position / TILE
			var last := (clip.end - Vector2i.ONE) / TILE
			for y in range(start.y,last.y+1):
				for x in range(start.x,last.x+1):
					var tile := Vector2i(x,y)
					if not owners.has(tile): owners[tile] = {}
					if not owners[tile].has(key): owners[tile][key] = []
					owners[tile][key].append(entry)
					tiles[tile] = true
					dirty[tile] = true
		cells[key] = {"plates":plates,"tiles":tiles}

	# The whole buildings in it once more: `drawn` sees them another way now.
	func again() -> void:
		for key in cells.keys():
			var plates: Array = cells[key].plates
			if not plates.any(func(p): return p is Dictionary): continue
			cells[key].plates = []
			replace(key,plates)

	# Paint in ascending absolute height. Scanline spans avoid per-pixel
	# script calls and preserve concave footprints and the gaps between lots.
	static func paint(target: Image, points: PackedVector2Array, color: Color, clip: Rect2i, grid_target: Image = null, grid_color := Color.TRANSPARENT, box_target: Image = null, box_color := Color.TRANSPARENT, segments := Callable()) -> void:
		var xs := []
		for y in range(clip.position.y,clip.end.y):
			xs.clear()
			var line := y + 0.5
			var a := points[-1]
			for b in points:
				if (a.y <= line) != (b.y <= line):
					xs.append(a.x + (line-a.y)*(b.x-a.x)/(b.y-a.y))
				a = b
			xs.sort()
			for j in range(0,xs.size()-1,2):
				var x0 := maxi(clip.position.x,ceili(xs[j]-0.5))
				var x1 := mini(clip.end.x,ceili(xs[j+1]-0.5))
				if x1 > x0:
					var span := Rect2i(x0,y,x1-x0,1)
					target.fill_rect(span,color)
					if grid_target: grid_target.fill_rect(span,grid_color)
					if segments.is_valid(): segments.call(span)
					elif box_target: box_target.fill_rect(span,box_color)

	# Static surface under the dynamic skyline. RGB is diffuse reflectance
	# in linear light. A zero alpha marks water. The city generator supplies
	# metres in east/north just like the building field.
	const SURFACES := {
		"land": Color(0.17,0.21,0.12), "paveland": Color(0.32,0.31,0.29),
		"apron": Color(0.14,0.14,0.14), "pavement": Color(0.135,0.14,0.15),
		"alley": Color(0.11,0.11,0.11), "block": Color(0.21,0.20,0.18),
		"sidewalk": Color(0.38,0.37,0.35), "park": Color(0.12,0.20,0.08),
		"beach": Color(0.46,0.42,0.34), "stream": Color(0,0,0,0)
	}

	# Draw with the same surveyed paths used for the ground mesh. The
	# reflecting ray already has a footprint, so use only one raster per
	# city and let the mip chain filter gravel at oblique angles.
	func _walk(target: Image, path: PackedVector2Array, width: float, closed: bool) -> void:
		var scale := Vector2(target.get_size())/bounds.size
		var frame := Rect2i(Vector2i.ZERO,target.get_size())
		for i in range(0 if closed else 1,path.size()):
			var a := path[i-1]-bounds.position
			var b := path[i]-bounds.position
			var along := (b-a).normalized()
			var across := along.orthogonal()*width*0.5
			a -= along*0.32
			b += along*0.32
			var points := PackedVector2Array([(a-across)*scale,(a+across)*scale,(b+across)*scale,(b-across)*scale])
			var lo := Vector2i(((a.min(b)-across.abs())*scale).floor())
			var hi := Vector2i(((a.max(b)+across.abs())*scale).ceil())
			paint(target,points,Color(0.47,0.375,0.26),Rect2i(lo,hi-lo).intersection(frame))

	func _court(target: Image, centre: Vector2, radius: float, color: Color) -> void:
		var scale := Vector2(target.get_size())/bounds.size
		var points := PackedVector2Array()
		for i in 20:
			points.append((centre-bounds.position+Vector2.from_angle(i*TAU/20.0)*radius)*scale)
		paint(target,points,color,Rect2i(Vector2i.ZERO,target.get_size()))

	# Two height slices, with separate deciduous and evergreen coverage.
	# Build from accepted public plantings after door and shed exclusions.
	# Each position is stored once, independent of all four visible LODs.
	func canopy_image(placements: Dictionary) -> Image:
		var size := image.get_size().min(Vector2i(512,512))
		var canopy := Image.create(size.x,size.y,false,Image.FORMAT_RGBA8)
		var pitch := bounds.size/Vector2(size)
		var half_pixel := 0.5*maxf(pitch.x,pitch.y)
		# Half-width and height of the street kit crowns in metres.
		var shapes := {"tree_plane":Vector2(3.6,8.5),"tree_locust":Vector2(4.8,8.4),
			"tree_pear":Vector2(1.95,8.15),"tree_plane_y":Vector2(2.35,6.8),
			"tree_locust_y":Vector2(2.4,6.6),"tree_pear_y":Vector2(1.6,5.6),"park_fir":Vector2(2.5,10.6)}
		for kind in shapes:
			var fir: bool = kind=="park_fir"
			for group in placements.get(kind,{}).values():
				for entry in group:
					var xf: Transform3D = entry[0]
					var p := Vector2(xf.origin.x,-xf.origin.z)-bounds.position
					var radius: float = shapes[kind].x*xf.basis.x.length()
					var height: float = shapes[kind].y*xf.basis.y.length()
					var reach := Vector2.ONE*(radius+half_pixel)
					var lo := Vector2i(((p-reach)/pitch).floor()).max(Vector2i.ZERO)
					var hi := Vector2i(((p+reach)/pitch).ceil()).min(size)
					var upper := smoothstep(8.0,14.0,height)
					var lower := 1.0 if fir else 1.0-smoothstep(10.0,18.0,height)
					for y in range(lo.y,hi.y):
						for x in range(lo.x,hi.x):
							var d := p.distance_to((Vector2(x,y)+Vector2(0.5,0.5))*pitch)
							var cover := 1.0-smoothstep(radius*0.5-half_pixel,radius+half_pixel,d)
							if cover<=0.0: continue
							var c := canopy.get_pixel(x,y)
							if fir:
								c.g = maxf(c.g,cover)
								c.a = maxf(c.a,cover*cover*upper)
							else:
								c.r = maxf(c.r,cover*lower)
								c.b = maxf(c.b,cover*upper)
							canopy.set_pixel(x,y,c)
		canopy.generate_mipmaps()
		return canopy

	func ground_image(ground: Dictionary, gardens: Array = []) -> Image:
		if not ground.has("land"): return null
		var size := image.get_size().min(Vector2i(512,512))
		var terrain := Image.create(size.x,size.y,false,Image.FORMAT_RGBA8)
		var scale := Vector2(size)/bounds.size
		var frame := Rect2i(Vector2i.ZERO,size)
		for kind in SURFACES:
			for poly in ground.get(kind,[]):
				var points := PackedVector2Array()
				var box := Rect2()
				for ring in poly.r:
					if ring.size()<6: continue
					# Traverse each hole via the same bridge in both
					# directions. Equal crossings cancel in the span fill.
					var start := points.size()
					for i in range(0,ring.size()-1,2):
						var pt := (Vector2(ring[i],ring[i+1])-bounds.position)*scale
						if points.is_empty(): box.position = pt
						else: box = box.expand(pt)
						points.append(pt)
					points.append(points[start])
					if start>0: points.append(points[0])
				if points.is_empty(): continue
				var lo := Vector2i(box.position.floor())
				var clip := Rect2i(lo,Vector2i(box.end.ceil())-lo).intersection(frame)
				paint(terrain,points,SURFACES[kind],clip)
		for garden in gardens:
			_walk(terrain,garden.loop,3.22,true)
			_walk(terrain,garden.shore,3.0,true)
			for i in garden.walks.size():
				_walk(terrain,garden.walks[i],4.6 if i%2==0 else 3.2,false)
			if garden.court>0:
				_court(terrain,garden.centre,garden.court,Color(0.40,0.31,0.25))
			if garden.fountain.is_finite():
				_court(terrain,garden.fountain,3.55,Color(0.16,0.34,0.36))
		terrain.generate_mipmaps()
		return terrain

	func flush() -> void:
		if dirty.is_empty() and texture != null: return
		paint_dirty(0)
		upload()

	# The changed tiles, until limit_us have gone (0: all of them); true when none is left. Nothing shows until upload().
	func paint_dirty(limit_us: int) -> bool:
		var t0 := Time.get_ticks_usec()
		for tile in dirty.keys():
			dirty.erase(tile)
			var clip := Rect2i(tile*TILE,Vector2i(TILE,TILE)).intersection(Rect2i(Vector2i.ZERO,image.get_size()))
			image.fill_rect(clip,Color(0,0,0,0))
			grid.fill_rect(clip,Color.TRANSPARENT)
			boxes.fill_rect(clip,Color.TRANSPARENT)
			var layers := []
			for entries in owners[tile].values(): layers.append_array(entries)
			layers.sort_custom(func(a,b): return a[1]<b[1])
			tile_tops[tile] = 0.0 if layers.is_empty() else layers[-1][1]
			for layer in layers:
				paint(image,layer[0],layer[3],clip.intersection(layer[2]),grid,layer[4],boxes,layer[5],layer[6])
			if limit_us > 0 and Time.get_ticks_usec()-t0 >= limit_us: break
		return dirty.is_empty()

	func upload() -> void:
		if texture == null:
			texture = ImageTexture.create_from_image(image)
			grid_texture = ImageTexture.create_from_image(grid)
			boxes_texture = ImageTexture.create_from_image(boxes)
		else:
			texture.update(image)
			grid_texture.update(grid)
			boxes_texture.update(boxes)
		uploads += 1

var reflection_field: ReflectionField
var _capture_field := false
var _field_plates := []

func _start_field() -> void:
	reflection_field = null
	if not P.get("source") is Dictionary: return
	var extent = P.source.get("extent",[])
	if not extent is Array or extent.size()!=4: return
	for v in extent:
		if typeof(v) not in [TYPE_FLOAT,TYPE_INT] or not is_finite(v): return
	var origin := Vector2(extent[0],extent[1])
	var size := Vector2(extent[2],extent[3])-origin
	if not size.is_finite() or size.x<=0 or size.y<=0: return
	reflection_field = ReflectionField.new(Rect2(origin,size))
	reflection_field.drawn = mason.field
	var terrain := reflection_field.ground_image(P.get("ground",{}),streets.gardens if streets else [])
	if terrain: reflection_field.ground_texture = ImageTexture.create_from_image(terrain)

# the light in the streets wants how each building steps back, not its plan alone, and glass its windows (mason.gd field)
func step_field(steps: bool, windows: bool) -> void:
	if mason.stepped == steps and mason.windowed == windows: return
	mason.stepped = steps
	mason.windowed = windows
	if reflection_field == null: return
	reflection_field.again()
	_field_due = true
	_field_painted = false


# A landmark's lofts bypass _volume, which its solid parts go through. Sample each section at its own elevation.
func _field_landmark(lm: Dictionary) -> void:
	for part in lm.get("parts",[]):
		if part.t == "loft":
			for section in part.secs:
				_field_plates.append([_ring2(section.r),float(section.z)])


func _bind_field() -> void:
	if not reflection_field: return
	reflection_field.flush()
	var r := reflection_field.bounds
	if roofs_mat is ShaderMaterial:
		roofs_mat.set_shader_parameter("city_heights",reflection_field.texture)
		roofs_mat.set_shader_parameter("field_bounds",Vector4(r.position.x,r.position.y,r.size.x,r.size.y))
	for mat in [wall_mat] + wall_mats.values():
		mat.set_shader_parameter("city_heights",reflection_field.texture)
		mat.set_shader_parameter("city_bays",reflection_field.grid_texture)
		mat.set_shader_parameter("city_boxes",reflection_field.boxes_texture)
		mat.set_shader_parameter("has_city_boxes",true)
		mat.set_shader_parameter("city_ground",reflection_field.ground_texture)
		mat.set_shader_parameter("has_city_ground",reflection_field.ground_texture!=null)
		mat.set_shader_parameter("field_bounds",Vector4(r.position.x,r.position.y,r.size.x,r.size.y))
		mat.set_shader_parameter("field_texel",reflection_field.texel)


# Park decorations have no lot or architectural family. The generator's
# civic elevations distinguish the hall, meeting house and their towers
# (citygen.mjs, civicSquares). Never apply these rules to player projects.
static func _civic_family(top: float) -> String:
	if top in [14.0,29.0,34.0]: return "beaux"
	if top in [11.5,26.0,31.5]: return "gothic"
	if top in [9.0,18.0]: return "roman"
	if top==6.4: return "italianate#limestone"
	return "federal"


# Fit metal skins to the supplied roof volumes. Sections describe the
# fraction of height and remaining width. Each tier ends at the footprint
# of the next one. A small lip hides the joint between rotated rings.
func _civic_roof(mb: MB, b: Dictionary) -> void:
	var ring := _ccw(b.r2)
	if ring.size()<3: return
	var center := _centroid(ring)
	var base := float(b.base)
	var top := float(b.height)
	var rise := top-base
	if rise<=0.0: return
	var copper := base in [14.0,34.0,37.5]
	var slate := _lin("4e746c" if copper else "35414d")
	var sections := [[0.0,1.0],[0.08,1.0]]
	var ridge := Vector2.ZERO
	match base:
		34.0: # copper bell roof, then the lantern
			sections.append_array([[0.15,0.84],[0.52,0.78],[0.76,0.67],[1.0,0.43]])
		37.5:
			sections.append_array([[0.44,0.86],[0.52,0.98],[0.75,0.71],[1.0,0.08]])
		31.5: sections.append_array([[0.18,0.86],[1.0,2.9/4.6]])
		37.0: sections.append([1.0,1.3/2.9])
		42.0,18.0: sections.append([1.0,0.04])
		_:
			# Hips run to a ridge parallel to the long eave. Market
			# pavilions alternate between full and half hips.
			var seed := _h(str(center.round())+":pavilion")
			if base<10.0:
				slate = _lin(["343f4a","554d44","3b534d"][int(seed*3.0)])
			if ring.size()==4:
				var long := ring[1]-ring[0]
				var short := ring[2]-ring[1]
				if short.length_squared()>long.length_squared():
					long = short
					short = ring[1]-ring[0]
				var hip := 0.34 if base==3.1 and seed<0.5 else 1.0
				ridge = long.normalized()*maxf(0.0,long.length()-short.length()*hip)*0.5
			# Raise the eave to clear a masonry parapet at the outer
			# corners before the roof starts sloping toward the ridge.
			sections[1][0] = minf(0.75,(0.95 if base==3.1 else 0.78)/rise)
			sections.append([1.0,0.025])
	if _capture_field:
		_field_plates.append([ring,top,slate])
	# Reuse the roof batch and its weather response. Orient the
	# courses individually on all four slopes, including the hips.
	slate.a = (7.0 if copper else 8.0)/255.0
	var patina := _h(str(center.round())+":finish")
	var previous := PackedVector3Array()
	for j in sections.size():
		var z := base+rise*float(sections[j][0])
		var section := PackedVector3Array()
		for point in ring:
			var end := center+ridge*signf((point-center).dot(ridge))
			var v := end.lerp(point,sections[j][1])
			section.append(g3(v.x,v.y,z))
		var middle := g3(center.x,center.y,z)
		for i in ring.size():
			var k := (i+1)%ring.size()
			var eave := section[k]-section[i]
			var finish := Vector2(patina,atan2(eave.z,eave.x)/TAU)
			if j>0:
				var edge := previous[k]-previous[i]
				var normal := edge.cross(section[i]-previous[i]).normalized()
				var uv := [Vector2(0,sections[j-1][0]),Vector2(0,sections[j-1][0]),Vector2(0,sections[j][0]),Vector2(0,sections[j][0])]
				mb.quad(roofs_mat,previous[i],previous[k],section[k],section[i],normal,uv,finish,slate)
			if j==0 or j==sections.size()-1:
				var normal := Vector3.DOWN if j==0 else Vector3.UP
				mb.tri(roofs_mat,section[i],section[k],middle,normal,Vector2.DOWN,Vector2.DOWN,Vector2.DOWN,finish,slate)
		previous = section


# A cell is built in steps, a building a step, so that a month's rebuilds can stop when their share of the frame is spent
# (rebuild_due_cells): a dense cell is 100 ms in one go. What is being built is kept apart in `_job`; the cell that
# stands stays up, whole, until the new one takes its place in the last step.
var _job := {}                       # {key, mb, vols, mine, i, mesh, and the members below as this cell has them}
const JOB_OWN := ["eye_boxes", "cur_corbels", "finish_batch", "_field_plates", "_capture_field", "whole", "cover_skip", "kits"]
# One old building with many walls was 9 to 16 ms, most of a month's worst frame. So the time is looked at within it too: past
# `_rest_at` it stops where it is, between two walls (`await _rested`), and goes on from there in the next frame.
signal _rested
var _rest_at := 0                    # microseconds; 0: nothing waits (a town going up, a picture, the Build desk)
var _resting := false                # a building stands half made
func _rest() -> void:
	if Time.get_ticks_usec() < _rest_at: return
	_resting = true
	await _rested
	_resting = false

# Whole buildings and rooftops from rules (mason.gd): which lots have one, and the ones of the cell being built
var mason := preload("res://mason.gd").new()
signal cells_stand                   # the queued cells are all built
var whole := []
var kits := {}                       # lot -> what its site is, for sites.gd: its crane, crew and hoist go by the mesh that is shown


func _init() -> void:
	mason.world = self
	add_child(mason)
	sites.W = self
	add_child(sites)


# A job site is a piece of its own, not part of its cell. Every one of them moves on a little each month: some 80
# sites had 55 of the Great City's cells rebuilt a month, each with twenty buildings nothing had happened to.
const SITE := "site:"
var sites_up := {}                   # bbl -> its cell: the sites that stand as pieces of their own

static func _apart(it) -> bool:
	return it is Dictionary and bool(it.get("cons", false))


func _build_cell(key: String) -> void:
	if _job.get("key", "") == key:
		_job_drop()
	if cells_due_set.has(key):
		cells_due_set.erase(key)
		cells_due.erase(key)
	cells_later.erase(key)
	var job := _job_start(key)
	while not _job_step(job):
		pass
	_stands_now(job)
	if _leaving.has(key): _cell_shows(key)


# The game's own lots by cell, in the order of `dyn`, while a whole town goes up: a cell need not look through all of them.
var _dyn_in := {}

func _job_start(key: String) -> Dictionary:
	var mb := MB.new()
	mb.batch = true
	var mine := []
	if key.begins_with(SITE):
		if dyn.has(key.trim_prefix(SITE)): mine.append(key.trim_prefix(SITE))
	else:
		for bbl in (dyn if _dyn_in.is_empty() else _dyn_in.get(key, [])):
			# (the Build desk's model is one lot, no cell of a town: its site is drawn in place)
			if cell_of_bbl.get(bbl, "") == key and not (_apart(dyn[bbl]) and key.contains(",")):
				mine.append(bbl)
	return {"key": key, "mb": mb, "vols": vols_by_cell.get(key, []), "mine": mine, "i": 0, "mesh": null, "half": false,
		"eye_boxes": [], "cover_skip": "", "cur_corbels": {}, "finish_batch": {}, "_field_plates": [], "whole": [], "kits": {},
		"_capture_field": reflection_field != null and (reflection_field.texture == null or reflection_field.changed.erase(key))}


# given up: something in the cell changed while it was being built (it is still due, and starts again)
func _job_drop() -> void:
	if _job.get("half", false): _job_step(_job, 0)      # (what waits half made is seen to its end, and thrown away)
	if _job.get("_capture_field", false):
		reflection_field.changed[_job["key"]] = true
	sites.lifted.erase(str(_job.get("key", "")).trim_prefix(SITE))      # (its newest floor is not to come down on a later site)
	_job = {}


# the next building, or the last steps; true when the cell stands
func _job_step(job: Dictionary, rest_at := 0) -> bool:
	# (the building code writes to these members: this cell's own while it runs, the others' put back after)
	var theirs := []
	for p in JOB_OWN:
		theirs.append(get(p))
		set(p, job[p])
	var mb: MB = job["mb"]
	var i: int = job["i"]
	var vols: Array = job["vols"]
	var mine: Array = job["mine"]
	var done := false
	_resting = false
	# (of the game's own, a site at work can rest; a finished building, and a site whose lots are put together only while it is drawn, are
	# made in one go)
	var it: Dictionary = dyn.get(mine[i - vols.size()], {}) if i >= vols.size() and i < vols.size() + mine.size() else {}
	_rest_at = rest_at if i < vols.size() or not it.is_empty() and _open_site(it) and not it.has("site") else 0
	if job["half"]:
		_rested.emit()
	elif i < vols.size():
		_cell_volume(mb, vols[i])        # (comes back when it is whole, or half made with `_resting` set)
	elif i < vols.size() + mine.size():
		_dyn_building(mb, dyn[mine[i - vols.size()]])
	elif job["mesh"] == null:
		job["mesh"] = mb.commit()
	else:
		_cell_stands(job)
		done = true
	_rest_at = 0
	job["half"] = _resting
	if not _resting: job["i"] = i + 1
	for k in JOB_OWN.size():
		job[JOB_OWN[k]] = get(JOB_OWN[k])
		set(JOB_OWN[k], theirs[k])
	return done


# one of the cell's own buildings, unless the game has changed its lot
func _cell_volume(mb: MB, b: Dictionary) -> void:
	var bbl := str(b["bbl"])
	if bbl != "" and dyn.has(bbl):
		return
	var had := whole.size()
	if bbl != "" and mason.stock(b, whole, _field_plates if _capture_field else null):
		if whole.size() > had: _reno_whole(mb, mason.of[bbl], bbl)
		return                           # (a whole building stands there, or this volume's rooftop is noted and its walls follow)
	var key2 := bbl if bbl != "" else str(b["ring"][0])
	var fam := _stock_family(str(b["cls"]), int(b["year"]), int(b["floors"]), int(b["tone"]), key2, str(b["deco"]), _top_of(b))
	if bbl=="" and b.deco=="civicroof":
		_civic_roof(mb,b)
		return
	if bbl=="" and b.deco=="civic":
		fam = _civic_family(float(b.height))
	var gk := _ground_kind(str(b["cls"]), int(b["floors"]), int(b["year"]), key2) if str(b["deco"]) == "" else G_NONE
	var profile: Dictionary = skyline_roofs.get(bbl, {})
	var crowned := is_same(profile.get("volume"), b)
	var office := str(b["cls"]) == "office"
	var cp := {} if crowned else _crown_plan(b, fam)
	if crowned and profile.part in ["ServiceSpine","OffsetPlant","AvenueLantern"]:
		cp=_office_terrace(b,fam,profile)
	# the plant screen would stand in the middle of a rooftop that has its own plant
	if not cp.is_empty() and not cp["screen"].is_empty() and mason.has_top(bbl, float(cp["screen"][1])): cp["screen"] = []
	var roofed: bool = int(b["roof"]) == 1 or str(b["deco"]) != ""
	var b0 := float(b["base"])
	var ar := _arcade_plan(b, fam)
	if not ar.is_empty():
		# the colonnade: the ground floor set back behind columns, the tower carried over it
		cover_skip = key2
		await _volume(mb, ar["inset"], 0.0, ar["h"], fam, _tint(key2), false, false, false, gk, int(b["year"]), key2, -1, true, false, false, office)
		cover_skip = ""
		_arcade(mb, b["r2"], ar, _tint(key2), fam)
		b0 = ar["h"] - 0.4
		gk = G_NONE
	var bt_: float = float(b["height"]) if cp.is_empty() else float(cp["cut"])
	var pitch := _works_roof(b,fam) if cp.is_empty() else ""
	if pitch!="":
		roofed=false
		_pitched(mb,b["r2"],bt_,pitch,FLOOR_M,_tint(key2))
	# The hall has its own copper roof. Keep its Blender guards but
	# suppress the residential dormers that would pierce the hips.
	var final_tier: bool = not cp.has("deck_ring") and (not fam.begins_with("artdeco") or cp.get("tiers", []).is_empty())
	if bbl=="" and b.deco=="civic": final_tier=false
	var upper: PackedVector2Array = cp.tiers[0][0] if cp.has("terrace_id") else PackedVector2Array()
	await _volume(mb, b["r2"], b0, bt_, fam, _tint(key2), false, false, roofed or not cp.is_empty(), gk, int(b["year"]), key2, int(b.get("_i", -1)), final_tier, false, false, office, false, _has_gallery(b,fam,cp,not ar.is_empty()), 4 if cp.has("deck_ring") else (1 if not upper.is_empty() else -1), false, upper)
	if crowned and not cp.is_empty(): await _crown(mb,cp,fam,_tint(key2),int(b.year),office)
	if crowned and profile.part=="TwinServices":
		for pod in profile.pods:
			_finish("OffsetPlant",pod[0],pod[1]*pod[2],1.0,pod[2])
	elif crowned and profile.part!="RakedGlass":
		# Fit the footprint without stretching the service floor vertically.
		_finish(profile.part, profile.at, profile.axis * profile.factor, profile.aspect, minf(profile.factor,1.0))
	elif not cp.is_empty():
		await _crown(mb, cp, fam, _tint(key2), int(b["year"]), office)
	for rq in rust_by_bbl.get(bbl, []):
		if rust_mat == null:
			rust_mat = ShaderMaterial.new()
			rust_mat.shader = load("res://rust.gdshader")
		var hh: float = rq[5]
		mb.quad(rust_mat, rq[0], rq[1], rq[2], rq[3], rq[4], [Vector2(0, 0), Vector2(5.6, 0), Vector2(5.6, hh), Vector2(0, hh)], Vector2(rq[6], 5.6))
	if b0 < 0.5 and cp.is_empty() and _renovating(b, fam):
		_reno_scaffold(mb, b["r2"], float(b["height"]), key2)


# the finished cell takes the place of the one that stands
func _cell_stands(job: Dictionary) -> void:
	var key: String = job["key"]
	var mb: MB = job["mb"]
	if job["_capture_field"]: reflection_field.replace(key,job["_field_plates"])
	job["was"] = chunks.get(key)
	var mi := MeshInstance3D.new()
	mi.mesh = job["mesh"]
	add_child(mi)
	cell_boxes[key] = job["eye_boxes"]
	chunks[key] = mi
	_finish_cell(mi, job["finish_batch"])
	_boxes(mb, mi)
	_cell_occluder(key, mi)
	mason.place(key, job["whole"])
	# the cell's cornice brackets and modillions (_corbels): one MultiMesh a shape, children of the
	# chunk so a rebuild drops them with it
	for kind in job["cur_corbels"]:
		var list: Array = job["cur_corbels"][kind]
		if list.is_empty():
			continue
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		_filled(mm, _corbel_mesh(kind), _rows(list))
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = mm
		# Only the small brackets under the continuous cornice. The roofline
		# itself stays at every distance. Include the entire cell radius.
		mmi.visibility_range_end = THIN_END + mm.get_aabb().size.length() * 0.5
		mmi.visibility_range_end_margin = 12.0
		mmi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
		mi.add_child(mmi)
	for part in mi.get_children():
		if part is GeometryInstance3D: part.layers = Layers.SMALL


# A PIECE'S OWN MESH AND THE DESIGNS IN IT (mason.gd, drawn on a thread) CHANGE TOGETHER: until the designs are drawn what stood
# before stays, all of it. So no wall is missing under a floor, and no lot is bare between its site and its building.
# Not in _cell_stands, which has a town going up on another thread beside it: there nothing stood before.
var _leaving := {}                   # piece -> [the mesh that is still shown for it, the sites that go with it, the kit of those in it]

func _stands_now(job: Dictionary) -> void:
	var key: String = job["key"]
	# a site that is finished or given up goes as its cell comes up without it; its crane as its building does, in its place
	var over := []
	if key.begins_with(SITE):
		var lot := key.trim_prefix(SITE)
		sites_up[lot] = cell_of_bbl.get(lot, "")
		if not _apart(dyn.get(lot)) and not job.has("again"): over = [lot]
	else:
		over = sites_up.keys().filter(func(bbl): return sites_up[bbl] == key and not _apart(dyn.get(bbl)))
	var was = job["was"]
	if _leaving.has(key):
		was.queue_free()                 # (never shown: what it was to follow still stands)
		was = _leaving[key][0]
	_leaving[key] = [was, over, job["kits"]]
	chunks[key].visible = false
	# (what nothing stood before is seen at once: a new site is there when the old building goes)
	if was == null and over.is_empty() or not mason.drawing(key): _cell_shows(key)


func _cell_shows(key: String) -> void:
	var left: Array = _leaving[key]
	_leaving.erase(key)
	if left[0] != null: left[0].queue_free()
	chunks[key].visible = true
	for bbl in left[2]: sites.raise(bbl, left[2][bbl])
	if key.begins_with(SITE): sites.lower(key.trim_prefix(SITE), chunks[key])
	for bbl in left[1]:
		if _apart(dyn.get(bbl)): continue      # (built on again meanwhile)
		if key.begins_with(SITE): sites.drop(bbl)
		else: site_goes(bbl)


# What stands on this lot now is on screen: its site goes, walls, crane and all.
func site_goes(bbl: String) -> void:
	site_over(bbl)
	sites_up.erase(bbl)
	if _leaving.has(SITE + bbl):
		if _leaving[SITE + bbl][0] != null: _leaving[SITE + bbl][0].queue_free()
		_leaving.erase(SITE + bbl)
	if chunks.has(SITE + bbl):
		chunks[SITE + bbl].queue_free()
		chunks.erase(SITE + bbl)
	cell_boxes.erase(SITE + bbl)
	mason.place(SITE + bbl, [])
	if reflection_field:
		reflection_field.replace(SITE + bbl, [])
		_field_due = true
		_field_painted = false
	sites.drop(bbl)


# This lot is a site no longer. What was due of the site is not drawn: there would be nothing in it, and the lot would stand
# bare until its cell's turn came.
func site_over(bbl: String) -> void:
	if _job.get("key", "") == SITE + bbl: _job_drop()
	if cells_due_set.erase(SITE + bbl): cells_due.erase(SITE + bbl)


var bt := {}   # buildings phase timings, ms (printed on the WORLD line)

# The town's lots and volumes, and every kit part that hangs on them: what the street furniture and the cells read.
func _plan_buildings() -> void:
	_start_field()
	await _plan_lots()


var town_ground := {}         # lot -> [floors, year, the ground of the town's own building there]

func _plan_lots() -> void:
	lobby_walls.clear()
	lobby_points.clear()
	approach_points.clear()
	skyline_roofs.clear()
	roof_clearance.clear()
	town_ground.clear()
	var t := _clock()
	for p in P["parcels"]:
		var r := _ring2(p["ring"])
		lot_ring[str(p["bbl"])] = r
		cell_of_bbl[str(p["bbl"])] = _cell_key(_centroid(r))
	for b in P["buildings"]:
		top_of_bbl[str(b["bbl"])] = max(float(top_of_bbl.get(str(b["bbl"]), 0.0)), float(b["height"]))
	await breathe("lots")
	_plan_block_families()
	mason.lots(lot_ring)
	await breathe("block families")
	var by_lot := {}
	for b in P["buildings"]:
		b["r2"] = _ring2(b["ring"])
		if b.has("was"): b["was2"] = _ring2(b["was"])      # (before it was drawn out to its lot: src/godot/fillLots.ts)
		if b.has("fill"): b["fill2"] = _ring2(b["fill"])
		var lot := str(b["bbl"])
		if lot == "" or str(b["deco"]) != "": continue
		if not by_lot.has(lot): by_lot[lot] = [b]
		elif float(b["base"]) < float(by_lot[lot][0]["base"]): by_lot[lot].push_front(b)
		else: by_lot[lot].append(b)
	for lot in by_lot: town_ground[lot] = [int(by_lot[lot][0].floors), int(by_lot[lot][0].year), mason._ground(by_lot[lot], lot)]
	await mason.plan(by_lot)
	await mason.decks(by_lot)
	for b in P["buildings"]:
		var r: PackedVector2Array = b["r2"]
		var key: String = cell_of_bbl.get(str(b["bbl"]), _cell_key(_centroid(r)))
		if not vols_by_cell.has(key):
			vols_by_cell[key] = []
		vols_by_cell[key].append(b)
		if int(b["roof"]) == 1 and str(b["deco"]) == "" and not mason.of.has(str(b["bbl"])):
			prop_owner = str(b["bbl"])
			_roof_kit(b, r)
			prop_owner = ""
			await breathe("roof kits")
	bt["roofkit"] = _since(t); t = _clock()
	if bidx.is_empty():
		_bidx_build()
	bt["bidx"] = _since(t); t = _clock()
	for b in P["buildings"]:
		if mason.of.has(str(b["bbl"])): continue
		prop_owner = str(b["bbl"])
		_wall_kit(b)
		prop_owner = ""
		await breathe("wall kits")
	for bbl in mason.of:
		# the way to its doors: no lamp, bin or tree there (streets.gd near_door), and a plaza's walk leads to them
		var doors: Array = mason.doors(mason.of[bbl])
		lobby_points[bbl] = doors.map(func(d): return d[0])
		for d in doors: _approach(bbl, d[0], d[1], 0.0, 0.0)
	bt["wallkit"] = _since(t)


func _build_buildings() -> void:
	await _plan_buildings()
	await _build_cells()


func _build_cells() -> void:
	var t := _clock()
	_draw_cells(_cell_jobs())
	await _stand_cells()
	_bind_field()
	bt["cells"] = _since(t)


# THE TOWN'S BLOCKS, DRAWN IN ONE PLACE AND PUT UP IN ANOTHER: `_draw_cells` makes each block's lists and mesh, on a thread of its own
# while a town goes up behind the start screen, and `_stand_cells` hangs them in the scene as they come. In the
# town's own order, not nearest first: none is seen before all stand, and which design a lot of the game gets can hang on the lots
# before it. One thread draws them, not several: see `_aside`.
var _drawn: Array = []               # jobs whose mesh is ready
var _drawn_lock := Mutex.new()
var _drawing := false                # (the members a job uses, JOB_OWN, are the drawing thread's then)
var _cells_of := 0

func _cell_jobs() -> Array:
	# (what either thread would make when it is first asked for)
	_box_shapes()
	for kind in ["scroll", "block"]: _corbel_mesh(kind)
	_load_finish_meshes()
	_apron()
	for bbl in dyn:
		var of: String = cell_of_bbl.get(bbl, "")
		if not _dyn_in.has(of): _dyn_in[of] = []
		_dyn_in[of].append(bbl)
	# (all of them go up now, whatever the news made due)
	cells_due = cells_due.filter(func(key): return not vols_by_cell.has(key))
	for key in vols_by_cell:
		cells_due_set.erase(key)
		cells_later.erase(key)
	var jobs := vols_by_cell.keys().map(_job_start)
	_dyn_in = {}
	_cells_of = jobs.size()
	_drawing = true
	return jobs


# `yards`: posted once the lots' yards are listed. The town's own buildings ask nothing of them, the game's dress theirs again: so a
# block with one of those waits for it, but no more than WAITING of them (half a block is as much memory as a whole one).
const WAITING := 40

func _draw_cells(jobs: Array, yards: Semaphore = null) -> void:
	var heard := false
	var waiting := []
	while not jobs.is_empty():
		var job: Dictionary = jobs.pop_front()
		while job["i"] < job["vols"].size(): _job_step(job)
		if job["mine"].is_empty():
			_cell_drawn(job)
			continue
		waiting.append(job)
		if not heard:
			if waiting.size() < WAITING and not jobs.is_empty() and yards and not yards.try_wait(): continue
			if yards and (waiting.size() >= WAITING or jobs.is_empty()): yards.wait()
			_streets_hear()
			heard = true
		for one in waiting: _cell_drawn(one)
		waiting = []
	if not heard:
		if yards: yards.wait()
		_streets_hear()


# the streets go by what the game has changed from here on
func _streets_hear() -> void:
	if streets == null: return
	streets.game = dyn
	streets.looks = finishes


func _cell_drawn(job: Dictionary) -> void:
	while job["mesh"] == null: _job_step(job)
	job["mb"].surf.clear()               # (the mesh has them now)
	_drawn_lock.lock()
	_drawn.append(job)
	_drawn_lock.unlock()


func _stand_cells() -> void:
	going_up("buildings", _cells_of)
	while raised[0] < _cells_of:
		_drawn_lock.lock()
		var ready := _drawn
		_drawn = []
		_drawn_lock.unlock()
		for job in ready:
			_cell_stands(job)
			for bbl in job["kits"]: sites.raise(bbl, job["kits"][bbl])
			raised[0] += 1
			await breathe("cell " + job["key"])
		if ready.is_empty(): await _next_frame()
	_drawing = false
	if _vacancy_said != null:
		set_shop_vacancy(_vacancy_said)
		_vacancy_said = null


# ARCADES. A freestanding post-war office or apartment tower often stands on columns: the ground
# floor glazed and set back 3 m behind a colonnade, a covered walk round it (the plaza bonus of
# the 1961 zoning). {} unless the lot qualifies; same answer every time it is asked.
var arcade_cache := {}

func _arcade_plan(b: Dictionary, fam: String) -> Dictionary:
	var bbl := str(b["bbl"])
	if float(b["base"]) > 0.5 or bbl == "":
		return {}
	if arcade_cache.has(bbl):
		return arcade_cache[bbl]
	var out := {}
	var si: Dictionary = style_info.get(fam, {})
	var floors := int(b["floors"])
	if not si.is_empty() and int(b["year"]) >= 1955 and floors >= 8 and str(b["cls"]) in ["office", "mixed", "multifamily", "hotel"] \
			and si["kind"] in [FAC.K_PRECAST, FAC.K_GRID, FAC.K_BRUTAL, FAC.K_CURTAIN, FAC.K_FINS, FAC.K_RIBBON, FAC.K_MIDC] and _h(bbl + "arc") < 0.45:
		var ring := _ccw(b["r2"])
		var free := true
		for i in ring.size():
			var p := ring[i]
			var q := ring[(i + 1) % ring.size()]
			if p.distance_to(q) > 0.5 and _cover(p, q, 0.0) > 0.0:
				free = false
				break
		if free:
			var off := Geometry2D.offset_polygon(ring, -3.0)
			if not off.is_empty() and _area(off[0]) > _area(ring) * 0.4:
				var fh: float = si["fh"]
				out = {"inset": _ccw(off[0]), "h": fh * (1.0 if floors < 20 else 2.0), "fh": fh}
	arcade_cache[bbl] = out
	return out


func _arcade(mb: MB, ring: PackedVector2Array, ar: Dictionary, tint: Color, fam: String) -> void:
	ring = _ccw(ring)
	var h: float = ar["h"]
	var col: Color = style_info[fam]["trim"] * (0.9 + 0.2 * tint.g)
	var all := []
	for v in ring: all.append(true)
	# the ceiling of the walk and the beam along its front: a band 3 m deep, inward
	_band(mb, ring, all, h - 0.4, h, -3.0, col * 0.8)
	# columns along every edge, at about 6 m, one on each corner
	var N := ring.size()
	for i in N:
		var p := ring[i]
		var q := ring[(i + 1) % N]
		var L := p.distance_to(q)
		if L < 1.0:
			continue
		var t := (q - p) / L
		var n := Vector2(t.y, -t.x)
		var k := maxi(1, roundi(L / 6.0))
		for j in k:
			var at := p + t * (L * float(j) / float(k)) - n * 0.45
			if j == 0:
				at += t * 0.45
			# a square post-war column: a plinth, the shaft, a plain capital block under the beam
			_box(mb, band_mat, Vector3(at.x, 0.0, at.y), Vector2(0.95, 0.95), 0.35)
			_box(mb, band_mat, Vector3(at.x, 0.0, at.y), Vector2(0.7, 0.7), h - 0.4)
			_box(mb, band_mat, Vector3(at.x, h - 0.7, at.y), Vector2(0.88, 0.88), 0.3)
		# downlights in the ceiling of the walk, every 3 m along its middle
		var kl := maxi(1, int(L / 3.0))
		for j in kl:
			var c := p + t * (L * (j + 0.5) / kl) - n * 1.6
			var hx := t * 0.18
			var hy := n * 0.18
			var z := h - 0.41
			mb.quad(lamp_mat, g3(c.x - hx.x - hy.x, c.y - hx.y - hy.y, z), g3(c.x + hx.x - hy.x, c.y + hx.y - hy.y, z), g3(c.x + hx.x + hy.x, c.y + hx.y + hy.y, z), g3(c.x - hx.x + hy.x, c.y - hx.y + hy.y, z), Vector3.DOWN)


# CROWNS. A tower's top as the old renderer drew it (RealCity crown kinds, by family): the deco
# tower steps back in tiers (the 1916 zoning envelope), a stone or terra-cotta tower takes a setback
# and a steep slate or copper mansard, a glass tower hides its plant behind a louvred screen. The
# crown is cut from the tower's own height, never added to it. {} when the top stays flat.
# Slice parallel to the short end of a convex building. Keep all
# intermediate corners of the survey, including splayed end walls.
static func _cut_wing(ring: PackedVector2Array, axis: Vector2, limit: float) -> PackedVector2Array:
	var out := PackedVector2Array()
	var a := ring[-1]
	for b in ring:
		var da := a.dot(axis)-limit
		var db := b.dot(axis)-limit
		if da*db<0.0:
			var intersection := a.lerp(b,da/(da-db))
			if out.is_empty() or intersection.distance_to(out[-1])>0.001: out.append(intersection)
		if db<=0.0 and (out.is_empty() or b.distance_to(out[-1])>0.001): out.append(b)
		a=b
	if out.size()>1 and out[0].distance_to(out[-1])<0.001: out.remove_at(out.size()-1)
	return out


# The original plate, lobby and property data stay intact. Trim a
# few upper facade courses, fitted to the same bay and storey grid.
func _office_terrace(b: Dictionary, fam: String, plant := {}) -> Dictionary:
	if b.get("cls","")!="office" or b.get("deco","")!="" or b.base>0.5 or b.height<41.0 or b.floors<11: return {}
	var id := str(b.bbl)
	if id=="" or b.height!=_top_of(b) or not b.has("r2"): return {}
	var key := fam.get_slice("#",0)
	if key not in ["madison","avenue","fluted","exchange","prism","veil","waffle","breuer","lincoln","harbor","facet","sculpted"]: return {}
	var spine: bool = plant.get("part","")=="ServiceSpine"
	var fitted := not plant.is_empty() and not spine
	if fitted and b.floors<16: return {}
	if plant.is_empty() and key not in ["fluted","lincoln","avenue"] and _h(id+":terrace")>0.68: return {}
	var ring := _ccw(b.r2)
	if ring.size()<4 or ring.size()>8: return {}
	var edge := Vector2.ZERO
	for i in ring.size():
		var e := ring[i]-ring[i-1]
		if e.cross(ring[(i+1)%ring.size()]-ring[i]) < -0.02: return {}
		if e.length_squared()>edge.length_squared(): edge=e
	if edge.length()<19.0: return {}
	var axis := edge.normalized()
	if not plant.is_empty(): axis=plant.axis
	elif _h(id+":stepEnd")<0.5: axis=-axis
	var lo := INF
	var hi := -INF
	for v in ring:
		lo=minf(lo,axis.dot(v))
		hi=maxf(hi,axis.dot(v))
	var si: Dictionary = style_info[fam]
	var width := hi-lo
	var span := width/maxi(1,floori(width/float(si.bay)))
	var right := hi-span*clampi(roundi(width*0.22/span),1,4)
	var left := lo
	if fitted:
		# Keep the authored plant at its original location. Project the
		# box onto each of the two cuts, including a service passage.
		# Each shoulder gives back whole bays of the lower wall.
		var center := Vector2(plant.at.x,-plant.at.z)
		right=hi
		var half := Vector2(12.0,5.5) if plant.part=="OffsetPlant" else Vector2(8.0,3.5)
		half=half*plant.factor+Vector2.ONE*1.25
		var middle := center.dot(axis)
		var inset := span*clampi(roundi(width*0.14/span),1,3)
		if hi-middle>=half.x+inset: right-=inset
		if middle-lo>=half.x+inset: left+=inset
		var normal := axis.orthogonal()
		if _h(id+":stepEnd")<0.5: normal=-normal
		var front := -INF
		var back := INF
		for v in ring:
			front=maxf(front,normal.dot(v))
			back=minf(back,normal.dot(v))
		var depth := front-back
		var return_bay := depth/maxi(1,floori(depth/float(si.bay)))
		if front-center.dot(normal)>=half.y+return_bay:
			ring=_cut_wing(ring,normal,front-return_bay)
		elif left==lo and right==hi: return {}
	elif spine:
		var middle := Vector2(plant.at.x,-plant.at.z).dot(axis)
		var half: float = 18.0*plant.factor+2.2
		if width<2.0*half+2.0*span: return {}
		right=middle+half+span*0.4
		left=middle-half-span*0.4
	elif width>36.0 and key in ["lincoln","waffle","madison","fluted"]:
		left+=span
	if ring.size()<3: return {}
	var upper := _cut_wing(ring,axis,right)
	if upper.size()<3: return {}
	if left>lo: upper=_cut_wing(upper,-axis,-left)
	if upper.size()<3 or _area(upper)<maxf(115.0,_area(b.r2)*0.49): return {}
	for i in upper.size():
		if upper[i].distance_to(upper[i-1])<1.0: return {}
	var fh := float(si.fh)
	var levels := clampi(roundi(b.height/fh*(0.245 if not plant.is_empty() else 0.18)),2,8)
	var cut := floorf((b.height-fh*levels)/fh+0.5)*fh
	var screen := []
	if plant.is_empty():
		var inset := Geometry2D.offset_polygon(upper,-2.1)
		if inset.size()!=1 or _area(inset[0])<56.0: return {}
		screen=[_ccw(inset[0]),b.height,b.height+3.2]
	return {"tiers":[[upper,cut,b.height]],"cut":cut,"source_vid":b.get("_i",-1),
		"screen":screen,"mansard":[],"terrace_id":id}


# One continuous public face below an occupied setback. On narrow slabs
# give one end back to the terrace instead of shrinking all four sides.
# Keep this independent of neighbouring owners and the active camera.
func _apartment_terrace(b: Dictionary, fam: String) -> Dictionary:
	if b.get("cls","")!="multifamily" or b.base>0.01 or b.floors<6: return {}
	var id := str(b.bbl)
	if id=="" or int(b.year)<1940 or b.height!=_top_of(b) or skyline_roofs.has(id): return {}
	var key := fam.get_slice("#",0)
	if key not in ["sutton","waffle","rivercourt","podium","breuer","lincoln","brick","harbor","parkstone","parksouth","recessed"]: return {}
	var tower: bool = b.floors>21
	if tower and key not in ["parksouth","harbor","lincoln","parkstone"]: return {}
	if _h(id+":topFlat") > (0.38 if tower else (0.47 if b.floors<9 else 0.70)): return {}
	var ring := _ccw(b.r2)
	if ring.size()<4 or ring.size()>8: return {}
	var front := -1
	var score := 0.0
	for i in ring.size():
		var a := ring[i-1]
		var edge := ring[i]-a
		var length := edge.length()
		if length<0.6 or edge.cross(ring[(i+1)%ring.size()]-ring[i]) < -0.01: return {}
		if length<9.0: continue
		var rank := length
		if _walk_depth(id,a+edge*0.5,edge/length)>0.0: rank*=1.85
		if rank>score:
			score=rank
			front=i
	if front<0: return {}
	var p := ring[front-1]
	var e := ring[front]-p
	var t := e.normalized()
	var n := Vector2(t.y,-t.x)
	var depth := 0.0
	for v in ring: depth=maxf(depth,(p-v).dot(n))
	var si: Dictionary=style_info[fam]
	var fh := float(si.fh)
	var span := e.length()/maxi(1,floori(e.length()/si.bay))
	if tower and (depth<16.0 or e.length()<19.0): return {}
	var end := depth<10.8 or (not tower and e.length()>21.0 and _h(id+":endFlat")<0.44)
	var corner := not end and e.length()>21.0 and depth>=14.0 and _h(id+":return")<0.62
	var upper := ring
	if not end:
		var deep := clampf(depth*0.21,2.55,4.4)
		upper=_cut_wing(upper,n,p.dot(n)-deep)
	if end or corner:
		if upper.size()<3: return {}
		var side := t if _h(id+":hand")<0.5 else -t
		var start := ring[front] if side==t else p
		var bays := 2 if end and e.length()>29.0 else 1
		upper=_cut_wing(upper,side,start.dot(side)-span*bays)
	if upper.size()<3: return {}
	var area := _area(upper)
	var fraction := area/_area(ring)
	if area<94.0 or fraction<0.62 or fraction>0.94 or Geometry2D.offset_polygon(upper,-3.2).is_empty(): return {}
	for i in upper.size():
		if upper[i].distance_to(upper[i-1])<1.25: return {}
	var levels := 1
	if b.floors>=10 and _h(id+":duplex")<0.64: levels=3 if end and b.floors>=15 else 2
	if tower: levels=clampi(roundi(b.floors*0.18),3,6)
	var cut := floorf(b.height/fh-levels+0.045)*fh
	if cut<4.0*fh or cut<b.height*0.71: return {}
	return {"tiers":[[upper,cut,b.height]],"cut":cut,"source_vid":b.get("_i",-1),
		"screen":[],"mansard":[],"terrace_id":id,"deck_ring":ring,"form":"end" if end else ("corner" if corner else "front")}


func _crown_plan(b: Dictionary, fam: String) -> Dictionary:
	if int(b["roof"]) != 1 or str(b["deco"]) != "":
		return {}
	var floors := int(b["floors"])
	var base := float(b["base"])
	var top := float(b["height"])
	var bbl := str(b["bbl"])
	# a tall tower comes as stacked volumes ~10 m each: judge it on its whole height; the crown is
	# cut from the top volume, and where a tier reaches below it the volume beneath hides that part
	if b.get("cls","")=="multifamily" and style_info.has(fam):
		var apartment := _apartment_terrace(b,fam)
		if not apartment.is_empty(): return apartment
	if floors < 10 or top < 30.0 or top - base < 3.0:
		return {}
	var si: Dictionary = style_info.get(fam, {})
	if si.is_empty():
		return {}
	var fh: float = si["fh"]
	var kind: int = si["kind"]
	var ring := _ccw(b["r2"])
	var side := sqrt(_area(ring))
	var r := _h(bbl + "crown")
	var tiers := []
	var plan := {"tiers": tiers, "mansard": [], "screen": [], "source_vid": b.get("_i", -1)}
	if kind in [FAC.K_DECO, FAC.K_TERRA] or (kind == FAC.K_STONE and r < 0.45):
		# tiers of two floors, each set back from the one below
		var n := 1
		# Reserve multiple setbacks for taller, broader Art Deco roofs.
		if kind == FAC.K_DECO:
			if r >= 0.64: return {}
			if top >= 60.0 and side >= 18.0 and r < 0.28:
				n = 3 if top >= 100.0 and side >= 28.0 and r < 0.08 else 2
		var step: float = clamp(side * 0.09, 1.6, 3.2)
		var cut := top - n * 2.0 * fh
		if cut < top * 0.55:
			return {}
		var z := cut
		var inset := 0.0
		for k in n:
			inset += step
			var off := Geometry2D.offset_polygon(ring, -inset)
			if off.is_empty() or _area(off[0]) < _area(ring) * 0.2:
				break
			# Long, narrow lots can pass the area test with no room for a usable floor.
			if kind == FAC.K_DECO and Geometry2D.offset_polygon(off[0], -2.5).is_empty():
				break
			tiers.append([_ccw(off[0]), z, z + 2.0 * fh])
			z += 2.0 * fh
		if tiers.is_empty():
			return {}
		# A narrow plate may only take the first inset. Keep its original roof elevation.
		var lift := top - z
		for tier in tiers:
			tier[1] += lift
			tier[2] += lift
		plan["cut"] = cut + lift
		if kind != FAC.K_DECO and r < 0.3:
			plan["mansard"] = [tiers[tiers.size() - 1][0], z, 4.5, 2.0]
		return plan
	if kind == FAC.K_STONE or (kind == FAC.K_BRICK and floors >= 12 and r < 0.4):
		# a mansard over the top floor: the walls stop a storey short and a steep roof rises
		plan["cut"] = top - fh
		plan["mansard"] = [ring, top - fh, fh * 1.4, min(2.2, side * 0.12)]
		return plan
	var shoulder := _office_terrace(b,fam)
	if not shoulder.is_empty(): return shoulder
	# every tower of 15+ floors: a set-back penthouse (two storeys over 25 floors) and its plant screen
	if floors >= 15 and kind not in [FAC.K_CURTAIN, FAC.K_FINS, FAC.K_DIAGRID]:
		var off := Geometry2D.offset_polygon(ring, -min(3.5, side * 0.15))
		if off.is_empty() or _area(off[0]) < 80.0:
			return {}
		var pr := _ccw(off[0])
		var ph := fh * (2.0 if floors >= 25 else 1.0)
		tiers.append([pr, top - ph, top])
		plan["cut"] = maxf(top - ph, base)
		var off2 := Geometry2D.offset_polygon(pr, -2.0)
		if not off2.is_empty():
			plan["screen"] = [_ccw(off2[0]), top, top + (4.5 if floors >= 25 else 3.0)]
		return plan
	if kind in [FAC.K_PRECAST, FAC.K_GRID, FAC.K_BRUTAL, FAC.K_MIDC, FAC.K_RIBBON] and floors >= 6:
		var off := Geometry2D.offset_polygon(ring, -min(2.5, side * 0.15))
		if off.is_empty() or _area(off[0]) < 60.0:
			return {}
		plan["cut"] = top
		plan["screen"] = [_ccw(off[0]), top, top + 3.2]
		return plan
	if kind in [FAC.K_CURTAIN, FAC.K_FINS, FAC.K_DIAGRID] and floors >= 14:
		var off := Geometry2D.offset_polygon(ring, -min(3.0, side * 0.12))
		if off.is_empty():
			return {}
		plan["cut"] = top
		plan["screen"] = [_ccw(off[0]), top, top + 4.5]
		return plan
	return {}


func _crown(mb: MB, cp: Dictionary, fam: String, tint: Color, year: int, office := false) -> void:
	var nt: int = cp["tiers"].size()
	for k in nt:
		var t: Array = cp["tiers"][k]
		# The index still contains the uncut upper storeys. Exclude just that
		# volume from the setback's neighbour test, retaining adjoining wings.
		await _volume(mb, t[0], t[1], t[2], fam, tint, false, false, true, G_NONE, year, cp.get("terrace_id",""), cp.source_vid, k == nt - 1, false, false, office, false, false, -1, false, PackedVector2Array(), cp.get("deck_ring",PackedVector2Array()))
	if not cp["mansard"].is_empty():
		var m: Array = cp["mansard"]
		var col := _lin(["4a5058", "3e434a", "65736e", "78827b"][int(tint.g * 4.0) % 4])   # slate, or copper gone green
		_mansard(mb, m[0], m[1], m[2], m[3], col, fam)
	if not cp["screen"].is_empty():
		var sc: Array = cp["screen"]
		var all := []
		for v in sc[0]: all.append(true)
		var lc: Color = style_info.get(fam, {}).get("trim", _lin("9a9c9c"))
		# Zinc plant rooms pick up a hint of the facade trim.
		lc = _lin("abb0b3").lerp(lc, 0.22)
		var profile := 7 if style_info[fam].curtain else 6
		# The recessed exhaust band remains legible when the blades
		# are too small to resolve. Keep the cap within the old height.
		var hood: float = sc[2]-0.12
		var grille := hood-minf(0.86,(sc[2]-sc[1])*0.23)
		var curb: float = sc[1]+0.28
		_band(mb,sc[0],all,sc[1],curb,0.19,lc*0.62,4)
		_band(mb,sc[0],all,curb,grille,0.14,lc,profile)
		_band(mb,sc[0],all,grille,hood,0.04,lc*0.52,6)
		_band(mb,sc[0],all,hood,sc[2],0.23,lc,4)


# Piers at `spacing` along every edge of a ring from y0 to y1, standing `d` proud, each topped by a
# small pyramid finial in `fin`.
func _piers(mb: MB, ring: PackedVector2Array, y0: float, y1: float, spacing: float, w: float, d: float, col: Color, fin: Color) -> void:
	var N := ring.size()
	for i in N:
		var p := ring[i]
		var q := ring[(i + 1) % N]
		var L := p.distance_to(q)
		if L < 2.0:
			continue
		var t := (q - p) / L
		var n := Vector2(t.y, -t.x)
		var k := maxi(1, int(L / spacing))
		for j in k + 1:
			var s := L * float(j) / float(k)
			var o := p + t * s
			var a := o - t * w * 0.5 - n * 0.05
			var b := o + t * w * 0.5 - n * 0.05
			var c := b + n * (d + 0.05)
			var e := a + n * (d + 0.05)
			for f in [[a, b], [b, c], [c, e], [e, a]]:
				var u: Vector2 = f[1] - f[0]
				var nn := Vector3(u.y, 0, u.x).normalized()
				mb.quad(band_mat, g3(f[0].x, f[0].y, y0), g3(f[1].x, f[1].y, y0), g3(f[1].x, f[1].y, y1), g3(f[0].x, f[0].y, y1), nn, ZUV, Vector2.ZERO, col)
			var m := (a + b + c + e) * 0.25
			for f in [[a, b], [b, c], [c, e], [e, a]]:
				var u: Vector2 = f[1] - f[0]
				var nn := Vector3(u.y, 0.6, u.x).normalized()
				mb.tri(band_mat, g3(f[0].x, f[0].y, y1), g3(f[1].x, f[1].y, y1), g3(m.x, m.y, y1 + 1.1), nn, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, fin)


# A deco spire: a square base drum, then a tapering octagonal needle with a ball.
func _spire(mb: MB, c: Vector2, z: float, r: float, h: float, metal: Color, stone: Color) -> void:
	var seg := 8
	var rings := [[r, z], [r, z + h * 0.18], [r * 0.6, z + h * 0.2], [r * 0.5, z + h * 0.45], [r * 0.12, z + h * 0.95], [0.0, z + h]]
	for k in rings.size() - 1:
		var r0: float = rings[k][0]; var z0: float = rings[k][1]
		var r1: float = rings[k + 1][0]; var z1: float = rings[k + 1][1]
		var col := metal if k >= rings.size() - 2 else (stone if k < 2 else stone * 0.93)   # stone or terra cotta, a metal tip
		for i in seg:
			var a0 := TAU * i / seg + PI / seg
			var a1 := TAU * (i + 1) / seg + PI / seg
			var p0 := c + Vector2(cos(a0), sin(a0)) * r0
			var p1 := c + Vector2(cos(a1), sin(a1)) * r0
			var q0 := c + Vector2(cos(a0), sin(a0)) * r1
			var q1 := c + Vector2(cos(a1), sin(a1)) * r1
			var am := (a0 + a1) * 0.5
			var nn := Vector3(cos(am) * (z1 - z0), maxf(0.0, r0 - r1), -sin(am) * (z1 - z0)).normalized()
			if r1 > 0.001:
				mb.quad(band_mat, g3(p0.x, p0.y, z0), g3(p1.x, p1.y, z0), g3(q1.x, q1.y, z1), g3(q0.x, q0.y, z1), nn, ZUV, Vector2.ZERO, col)
			else:
				mb.tri(band_mat, g3(p0.x, p0.y, z0), g3(p1.x, p1.y, z0), g3(c.x, c.y, z1), nn, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, col)
		if r1 < r0 - 0.01 and r1 > 0.001:
			# the ledge where the section steps in
			for i in seg:
				var a0 := TAU * i / seg + PI / seg
				var a1 := TAU * (i + 1) / seg + PI / seg
				mb.quad(band_mat, g3(c.x + cos(a0) * r0, c.y + sin(a0) * r0, z1), g3(c.x + cos(a1) * r0, c.y + sin(a1) * r0, z1), g3(c.x + cos(a1) * r1, c.y + sin(a1) * r1, z1), g3(c.x + cos(a0) * r1, c.y + sin(a0) * r1, z1), Vector3.UP, ZUV, Vector2.ZERO, col)


# A mansard: steep faces from the ring at z0 to a ring inset by `run` at z0 + h, then a flat top.
func _mansard(mb: MB, ring: PackedVector2Array, z0: float, h: float, run: float, col: Color, fam := "") -> void:
	var off := Geometry2D.offset_polygon(ring, -run)
	if off.is_empty():
		return
	var inner := _ccw(off[0])
	# the faces: each edge of the outer ring to the matching inner edge (nearest inner vertices)
	var N := ring.size()
	for i in N:
		var p := ring[i]
		var q := ring[(i + 1) % N]
		var e := q - p
		if e.length() < 0.05:
			continue
		var n := Vector2(e.y, -e.x).normalized()
		var pi_ := _nearest(inner, p - n * run)
		var qi := _nearest(inner, q - n * run)
		if fam.get_slice("#",0)=="beaux" and pi_.distance_to(qi)>1.6:
			_dormers(mb,p,e,z0,h,run,fam,col)
		var nn := Vector3(n.x * h, run, -n.y * h).normalized()
		if mb.desk_style.has("roofMetal"):
			_metal_pitch(mb,g3(p.x,p.y,z0),g3(q.x,q.y,z0),g3(qi.x,qi.y,z0+h),g3(pi_.x,pi_.y,z0+h),col,0.47)
		else:
			mb.quad(band_mat, g3(p.x, p.y, z0), g3(q.x, q.y, z0), g3(qi.x, qi.y, z0 + h), g3(pi_.x, pi_.y, z0 + h), nn, ZUV, Vector2.ZERO, col)
	var tri := Geometry2D.triangulate_polygon(inner)
	for i in range(0, tri.size() - 2, 3):
		var a := inner[tri[i]]; var b := inner[tri[i + 1]]; var c := inner[tri[i + 2]]
		mb.tri(band_mat, g3(a.x, a.y, z0 + h), g3(b.x, b.y, z0 + h), g3(c.x, c.y, z0 + h), Vector3.UP, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, col * 0.8)
	# a cresting rail round the top
	var all := []
	for v in inner: all.append(true)
	_band(mb, inner, all, z0 + h, z0 + h + 0.25, 0.06, col * 0.6)


static func _nearest(r: PackedVector2Array, p: Vector2) -> Vector2:
	var best := r[0]
	for v in r:
		if v.distance_squared_to(p) < best.distance_squared_to(p):
			best = v
	return best


# The rooftop kit on one roof, chosen from the building's era, class and height: timber water
# tanks on pre-war roofs, stair bulkheads, elevator machine rooms over six floors, packaged
# units and cooling towers on post-war and commercial roofs, vent stacks nearly everywhere.
# Parts line up with the roof's longest wall, and each one must fit inside the roof.
# Keep plant off the glazed slopes. Both cell rebuilding and prop placement
# must agree on the same roof, independent of camera position.
func _works_roof(b: Dictionary, fam: String) -> String:
	var key := fam.get_slice("#",0)
	if key not in WORKS or int(b["roof"])!=1 or str(b["deco"])!="" or float(b["base"])>0.5:
		return ""
	var r: PackedVector2Array = b["r2"]
	if r.size()!=4 or absf(_area(r))<140: return ""
	for j in 4:
		var edge := r[(j+1)%4]-r[j]
		if edge.length()<6 or absf(edge.normalized().dot((r[(j+3)%4]-r[j]).normalized()))>0.18:
			return ""
	var draw := _h(str(b["bbl"])+":roof-shape")
	if key=="ind3" and draw<0.55 or key=="ind2" and draw<0.24:
		return "sawtooth"
	if mason.lib==null and (key=="ind3" and draw<0.88 or key=="ind1" and draw<0.4):
		return "factory_gable"       # (with the library: a flat roof of north lights, tanks and stairs, mason/src/roofs)
	return ""

# One architectural plant enclosure per selected lot. Cache the actual top
# volume so equal-height wings do not each get a spire when cells rebuild.
var skyline_roofs := {}

# Intersect a tapered extrusion with a single inclined plane. Every
# corner moves toward the same apex, so the panes and cap stay planar.
func _raked_profile(b: Dictionary, ring: PackedVector2Array, key: String, compact := false) -> Dictionary:
	if ring.size()!=4: return {}
	var center := _centroid(ring)
	var axis := Vector2.ZERO
	for i in ring.size():
		var e := ring[(i+1)%ring.size()]-ring[i]
		if e.length()<(12.0 if compact else 16.0) or e.cross(ring[(i+2)%ring.size()]-ring[(i+1)%ring.size()])<=0.0: return {}
		if e.length_squared()>axis.length_squared(): axis=e
	var length := axis.length()
	if compact:
		if length<21.0 or length>65.0: return {}
	elif length<40.0 or length>130.0: return {}
	axis /= length
	var h := float(b.height)
	var shoulder := floorf((h-22.0)/FLOOR_M)*FLOOR_M
	var pitch := minf(0.22,13.0/length) * (1.0 if key=="sculpted" else -0.75)
	var profile := {"volume":b,"part":"RakedGlass","shoulder":shoulder,"center":center,
		"gradient":axis*pitch,"taper":minf(0.0025,0.18/length),"peak":h+14.0}
	if key not in ["facet","sculpted"]:
		profile.shoulder = h-3.0*FLOOR_M
		profile.taper = 0.0
		profile.gradient = axis*minf(0.135,7.0/length)*(1.0 if _h(str(b.bbl)+":direction")<0.5 else -1.0)
		profile.blades = key in ["fluted","veil"]
		shoulder = profile.shoulder
	if compact:
		profile.intake = true
		# The folded bays themselves draw the outermost skin on Facet.
		# Start bending them at a floor joint, never cut a floor in half.
		if key=="facet":
			profile.shoulder = floorf((h-4.0*FLOOR_M)/FLOOR_M)*FLOOR_M
			profile.taper = minf(0.006,0.18/length)
			profile.gradient = axis*minf(0.24,6.4/length)
		elif key=="harbor":
			return _harbor_fold(ring,profile,axis,length)
		else:
			profile.gradient = profile.gradient.normalized()*minf(0.2,6.2/length)
		shoulder = profile.shoulder
	var rim := PackedVector3Array()
	for p in ring:
		var point := _rim_point(p,profile)
		if (compact or profile.has("blades")) and point.y<h+0.85: return {}
		if point.y-shoulder<10.0 or point.y-shoulder>40.0: return {}
		rim.append(point)
	profile.rim = rim
	return profile


# Two intersecting planes over a continuous residential shaft. Intersect
# the crest with the actual perimeter, including trapezoidal river lots.
# Use the same two intersections for both lids and the split elevations.
func _harbor_fold(ring: PackedVector2Array, profile: Dictionary, axis: Vector2, length: float) -> Dictionary:
	var h := float(profile.volume.height)
	var offset := length*(0.11 if _h(str(profile.volume.bbl)+":direction")<0.5 else -0.11)
	var pitch := minf(0.23,8.0/length)
	var ridge := h+2.0+0.62*length*pitch
	var rim := PackedVector3Array()
	var seams := {}
	var lids := [PackedVector3Array(),PackedVector3Array()]
	for i in 4:
		var a := ring[i]
		var b := ring[(i+1)%4]
		var x := (a-Vector2(profile.center)).dot(axis)-offset
		var y := (b-Vector2(profile.center)).dot(axis)-offset
		var height := ridge-absf(x)*pitch
		if absf(x)<2.0 or height<h+1.1: return {}
		var corner := g3(a.x,a.y,height)
		rim.append(corner)
		lids[int(x>0)].append(corner)
		if x*y<0.0:
			var f := x/(x-y)
			var p := a.lerp(b,f)
			var high := g3(p.x,p.y,ridge)
			seams[i] = [f,high]
			for lid in lids: lid.append(high)
	if lids[0].size()!=4 or lids[1].size()!=4: return {}
	profile.merge({"rim":rim,"seams":seams,"lids":lids})
	profile.shoulder = h
	return profile


func _rim_point(p: Vector2, profile: Dictionary) -> Vector3:
	var rise := (p-Vector2(profile.center)).dot(profile.gradient)
	var dy: float = (profile.volume.height+4.5-profile.shoulder+rise)/(1.0+rise*profile.taper)
	var corner := p.lerp(profile.center,dy*profile.taper)
	return g3(corner.x,corner.y,profile.shoulder+dy)


# Reuse the shaft's wall material, coating, office seed and unbroken UV grid.
# The folded stainless Blender profile follows each edge of the sloping cap.
func _raked_face(mb: MB, p: Vector2, q: Vector2, profile: Dictionary, i: int, col: Color, data: Color, finish: Color) -> void:
	var y: float = profile.shoulder
	var a := g3(p.x,p.y,y)
	var b := g3(q.x,q.y,y)
	var c: Vector3 = profile.rim[(i+1)%4]
	var d: Vector3 = profile.rim[i]
	var length := a.distance_to(b)
	if profile.has("seams") and profile.seams.has(i):
		var seam: Array = profile.seams[i]
		var middle := a.lerp(b,seam[0])
		var x := a.distance_to(middle)
		_rake_panel(mb,a,middle,seam[1],d,0.0,x,length,profile,col,data,finish)
		_rake_panel(mb,middle,b,c,seam[1],x,length,length,profile,col,data,finish)
	else:
		_rake_panel(mb,a,b,c,d,0.0,length,length,profile,col,data,finish)


func _rake_panel(mb: MB, a: Vector3, b: Vector3, c: Vector3, d: Vector3, x0: float, x1: float,
		length: float, profile: Dictionary, col: Color, data: Color, finish: Color) -> void:
	var y := a.y
	var normal := (b-a).cross(d-a).normalized()
	mb.wquad(wall_mat,a,b,c,d,normal,
		[Vector2(x0,y),Vector2(x1,y),Vector2(x1,c.y),Vector2(x0,d.y)],
		Vector2(length,profile.peak),col,data,finish)
	mb.shoulder_normals(y)
	var rail := c-d
	var up := normal.cross(rail).normalized()
	var part := "IntakeCap" if profile.has("intake") else "FoldEdge"
	if not finish_batch.has(part): finish_batch[part]=[]
	var at := (c+d)*0.5
	if part=="FoldEdge": at -= up*0.26
	var xf := Transform3D(Basis(rail,up,normal),at)
	finish_batch[part].append([xf,Color.WHITE])
	# Thin continuous edge even when close-range metalwork is culled.
	mb.quad(pier_metal,d-up*0.22+normal*0.025,c-up*0.22+normal*0.025,c,d,normal,ZUV,Vector2.ZERO,finish)


func _raked_lid(mb: MB, rim: PackedVector3Array, profile: Dictionary) -> void:
	var n := (rim[1]-rim[0]).cross(rim[3]-rim[0]).normalized()
	# Standing seams follow the fall line. Share the weathered metal
	# material and the same sheet registration on both sides of a ridge.
	var finish := Vector2(_h(str(profile.volume.bbl)+":zinc"),atan2(n.x,-n.z)/TAU)
	var zinc := _lin("65717b")
	zinc.a = 7.0/255.0
	var uv := []
	for p in rim:
		uv.append(Vector2(0.0,clampf((p.y-profile.volume.height-1.0)/4.0,0.0,1.0)))
	mb.quad(roofs_mat,rim[0],rim[1],rim[2],rim[3],n,uv,finish,zinc)


# Align broad masonry risers with bay divisions. Full-height ribs cast
# a shadow across the return, with a separate coping of fixed height.
func _slab_piers(p: Vector2, e: Vector2, top: float, si: Dictionary, color: Color) -> void:
	var length := e.length()
	var bays := maxi(6,floori(length/float(si.bay)))
	var pairs := 2 if length>=68.0 else 1
	var bottom := 2.0*float(si.fh)
	var tint := color.lightened(0.14).linear_to_srgb()
	for j in pairs:
		var edge := roundi(bays*(0.18+0.19*j))
		for index in [edge,bays-edge]:
			var pos := p+e*(float(index)/bays)
			var w := clampf(length/bays*0.30,0.48,0.88)
			_finish("SlabPier",g3(pos.x,pos.y,bottom),e/length,w,top+0.85-bottom,tint)
			_finish("SlabCoping",g3(pos.x,pos.y,top+0.85),e/length,w,1.0,tint)


func _glass_blades(p: Vector2, e: Vector2, base: float, top: float, profile: Dictionary, si: Dictionary) -> void:
	# Mirror the blades about the centreline, paired with mullions even
	# on short ends. Keep their density consistent across setbacks.
	var bays := floori(e.length()/float(si.bay))
	var bottom := maxf(base,2.0*float(si.fh))
	if bays<4 or top-bottom<2.0: return
	var count := maxi(1,roundi(bays/5.0))
	for j in count:
		var bay := roundi((j+0.75)*bays/(2.0*count+0.5))
		for index in [bay,bays-bay]:
			var pos := p+e*(float(index)/bays)
			var high := top if profile.is_empty() else _rim_point(pos,profile).y-0.22
			_finish("PairedBlade",g3(pos.x,pos.y,bottom),e.normalized(),0.68,high-bottom,Color(0.79,0.83,0.85))


# A long curtain wall viewed behind a narrow tower can read as twin
# boxes. Carry the machine room's two nickel cheeks down to the lobby.
# Only the renderer observes this secondary frame, never the floor plate.
func _service_spine(b: Dictionary, ring: PackedVector2Array) -> Dictionary:
	var edge := Vector2.ZERO
	for i in ring.size():
		var e := ring[i]-ring[i-1]
		if e.length_squared()>edge.length_squared(): edge=e
	if edge.length()<42.0: return {}
	var axis := edge.normalized()
	if _h(str(b.bbl)+":spine")<0.5: axis = -axis
	var across := Vector2(-axis.y,axis.x)
	# Plan from the full extents. Extra vertices along a surveyed side
	# should not pull the equipment towards that side of the roof.
	var box := Rect2(Vector2(ring[0].dot(axis),ring[0].dot(across)),Vector2.ZERO)
	for p in ring:
		box=box.expand(Vector2(p.dot(axis),p.dot(across)))
	if box.size.x<2.15*box.size.y: return {}
	var mid := box.get_center()
	var center := axis*mid.x+across*mid.y
	var scale := minf(1.1,box.size.x/56.0)
	for i in ring.size():
		var e := ring[i]-ring[i-1]
		if e.length_squared()<0.0001: continue
		var n := Vector2(e.y,-e.x).normalized()
		var need := 18.0*absf(axis.dot(n))+5.0*absf(across.dot(n))
		scale=minf(scale,((ring[i]-center).dot(n)-1.0)/need)
	if scale<0.72: return {}
	return {"volume":b,"part":"ServiceSpine","at":g3(center.x,center.y,b.height),
		"axis":axis,"aspect":1.0,"factor":scale}


func _service_risers(p: Vector2, e: Vector2, top: float, si: Dictionary, profile: Dictionary, base := 0.0) -> void:
	# A setback shortens the facade but must not restart the pier grid.
	# Recover the parent edge only when both endpoints lie on it.
	var start := p
	var dir := e.normalized()
	var run := e.length()
	if base>0.0 and profile.volume.has("r2"):
		var source := _ccw(profile.volume.r2)
		for i in source.size():
			var a := source[i-1]
			var b := source[i]
			if (b-a).dot(dir)<run-0.01: continue
			if p.distance_to(Geometry2D.get_closest_point_to_segment(p,a,b))>0.01: continue
			if (p+e).distance_to(Geometry2D.get_closest_point_to_segment(p+e,a,b))>0.01: continue
			p=a
			e=b-a
			break
	var axis: Vector2 = profile.axis
	if absf(e.normalized().dot(axis))<0.93: return
	var length := e.length()
	var bays := floori(length/float(si.bay))
	if bays<5: return
	var mid := Vector2(profile.at.x,-profile.at.z)
	var bottom := maxf(base,2.0*float(si.fh))
	# Project the actual intake and lift banks onto both long faces,
	# then snap the cheeks onto the nearest full mullion division.
	for x in [-14.8,9.55]:
		var at: float = (mid+axis*(x*profile.factor)-p).dot(axis)/e.dot(axis)
		var index := roundi(at*bays)
		if index<2 or index>bays-2: continue
		var center := p+e*(float(index)/bays)
		var margin := length/bays+0.68
		var along := (center-start).dot(dir)
		if along<margin or along>run-margin: continue
		var rise := 2.2 if x<0 else 4.55
		var shoulder: bool = top<profile.volume.height-0.1
		var end := top if shoulder else top+rise
		for side in [-1,1]:
			var pos := p+e*(float(index+side)/bays)
			_finish("SpineRiser",g3(pos.x,pos.y,bottom),e/length,1.32,end-bottom)
		if shoulder: continue
		_finish("SpineHead",g3(center.x,center.y,top),e/length,2.0*length/bays,rise/1.8)


# A long slab needs separated service cores. Fit both to the final plate,
# leaving the centre open. Check each supporting half-plane, including
# diagonal ends. Concave lots can safely keep their regular roof.
func _slab_services(b: Dictionary, ring: PackedVector2Array, key: String) -> Dictionary:
	if b.cls=="office" and b.base<0.5 and b.height>=65.0 and b.height<115.0 and int(b.get("year",0))>=1945 and key in ["madison","exchange","lincoln","parkstone","fluted"]:
		var spine := _service_spine(b,ring)
		if not spine.is_empty(): return spine
	if key not in ["parkstone","lincoln","rivercourt","sutton","waffle","madison"]: return {}
	if b.height<34.0 or b.height>=65.0 or b.base>0.5 or ring.size()<4: return {}
	var edge := Vector2.ZERO
	for i in ring.size():
		var e := ring[(i+1)%ring.size()]-ring[i]
		if e.length_squared()>edge.length_squared(): edge=e
	if edge.length()<47.0: return {}
	var axis := edge.normalized()
	var lo := INF
	var hi := -INF
	for p in ring:
		lo = minf(lo,p.dot(axis))
		hi = maxf(hi,p.dot(axis))
	var c := _centroid(ring)
	c += axis*((hi+lo)*0.5-c.dot(axis))
	var pods := []
	for sign_ in [-1.0,1.0]:
		var pos := c+axis*(hi-lo)*0.225*float(sign_)
		var scale := minf(0.82 if sign_<0.0 else 1.0,(hi-lo)/64.0)
		for i in ring.size():
			var e := ring[(i+1)%ring.size()]-ring[i]
			if e.length_squared()<0.0001: continue
			var n := Vector2(e.y,-e.x).normalized()
			var reach := 12.0*absf(axis.dot(n))+5.5*absf(axis.cross(n))
			scale = minf(scale,((ring[i]-pos).dot(n)-1.1)/reach)
		if scale<0.62: return {}
		pods.append([g3(pos.x,pos.y,b.height),axis*float(sign_),scale])
	return {"volume":b,"part":"TwinServices","pods":pods}


func _skyline_profile(b: Dictionary, ring: PackedVector2Array, fam: String) -> Dictionary:
	var bbl := str(b["bbl"])
	var h := float(b["height"])
	if bbl == "" or h < 34.0 or h != _top_of(b) or bbl in skyline_roofs:
		return {}
	var key := fam.get_slice("#", 0)
	var services := _slab_services(b,_ccw(ring),key)
	if not services.is_empty(): return services
	# Narrow plates below the large high-rise range. Keep the upper
	# floors of stepped wings and pre-curtain-wall buildings untouched.
	if h>=60.0 and h<110.0 and float(b.base)<0.5 and int(b.year)>=1970:
		var fold: bool = key=="harbor" and b.cls=="multifamily" and h>=82.0
		var angular: bool = key in ["facet","exchange"] and b.cls=="office" and _area(ring)<940.0
		if (fold or angular) and _h(bbl+":fold")<0.60:
			var cut := _raked_profile(b,_ccw(ring),key,true)
			if not cut.is_empty(): return cut
	# Mid-rise offices far outnumber 65 m towers. A compact, aligned
	# louvred lift house on a narrow postwar plate, a glazed lantern
	# on the taller curtain-wall buildings. Keep plain and stepped
	# roofs too, and leave the original massing of short wings intact.
	var storeys := int(b.get("floors",0))
	var modest: bool = h<65.0 and b.cls=="office" and float(b.base)<0.5 and storeys>=10 and storeys<=18
	var small_lift := modest and key in ["waffle","madison","breuer","parkstone"] and h>=36.0
	var lantern := modest and key in ["avenue","fluted","veil","prism"] and h>=51.0 and int(b.get("year",0))>=1960
	if h<65.0 and (not (small_lift or lantern) or (not _offset_lifts.has(bbl) and _h(bbl+":overrun")>0.57)): return {}
	var historic := key in ["artdeco", "gothic"]
	var office := str(b.get("cls",""))=="office"
	# Continue the shaft on broad office plates. This profile is generated
	# with the walls, so it replaces the separate rooftop equipment kit.
	if office and key in ["sculpted","facet"] and h>=130.0 and h-float(b.base)>=36.0:
		return _raked_profile(b,_ccw(ring),key)
	# A continuous inclined plant screen over the uppermost glass tier.
	# Keep the occupied plate unchanged. Reverse the pitch across lots.
	if office and key in ["fluted","exchange","avenue","veil"] and h>=78.0 and h-float(b.base)>=18.0:
		var glass := _raked_profile(b,_ccw(ring),key)
		if not glass.is_empty() and _area(ring)>=940.0 and (float(b.base)>0.0 or _h(bbl+":rim")<0.38):
			return glass
	var summit := office and key=="breuer" and h>=130.0
	# On broad glass offices a compact, asymmetric Blender plant room
	# can replace the full-width louvre. Use the same roof clearance test.
	var glass_plant := key in ["avenue","exchange","prism","veil","fluted"] and h>=90.0 and h<130.0
	# With an existing high setback another perimeter screen reads as
	# a repeated floor. On unbroken shafts retain both treatments.
	var step_back := glass_plant and float(b.base)>=0.5*h
	var flat_plant := h<100.0 and key in ["waffle","breuer","madison"]
	var offset := small_lift or (office and (step_back or ((glass_plant or flat_plant) and _h(bbl+":plant")<0.48)))
	# Broad precast towers carry a full mechanical storey instead of the
	# smaller rooftop screen. Narrow plates retain the original roof kit.
	var precast := key=="waffle" and h>=100.0
	# Keep the original single plant screen for tall Harbor towers.
	var harbor := key=="harbor" and h>=110.0
	if not summit and not offset and not historic and not precast and not harbor and key not in ["exchange", "fluted", "facet", "prism", "madison", "veil", "avenue"]:
		return {}
	var chance := 0.19 if historic else 0.15
	if harbor: chance = 0.4 + 0.6*smoothstep(145.0,190.0,h)
	if not lantern and not summit and not offset and not precast and _h(bbl + ":skyline") >= chance:
		return {}
	var c := _centroid(ring)
	if not Geometry2D.is_point_in_polygon(c, ring):
		return {}
	# Orient the enclosure along the longest edge. Square crowns must fit
	# their full 20 m base inside a circle with 1 m parapet clearance.
	var radius := INF
	var edge := Vector2.ZERO
	for i in ring.size():
		var p := ring[i]
		var q := ring[(i+1)%ring.size()]
		if (q-p).length_squared() > edge.length_squared():
			edge = q-p
		radius = minf(radius, c.distance_to(Geometry2D.get_closest_point_to_segment(c,p,q)))
	var axis := edge.normalized()
	var part := "SkylineCrown" if historic else "SkylineLantern"
	if harbor: part = "HarborCrown"
	var factor := minf(1.0,h/120.0)
	var aspect := 1.0
	if key=="avenue" or lantern or precast or summit or offset:
		# Fit the 16 x 7 m lantern or 40 x 20 m plant room. Project each
		# half-extent onto every roof normal, retaining 1 m of walkway.
		part = "WafflePenthouse" if precast else "AvenueLantern"
		var half_span := Vector2(8.0,3.5)
		if lantern: factor = minf(0.82,h/79.0)
		if offset:
			part = "OffsetPlant"
			half_span = Vector2(12.0,5.5)
			factor = minf(0.85,h/54.0) if small_lift else minf(1.0,h/82.0)
		if summit:
			if radius<7.5 or edge.length()<30.0: return {}
			part = "BreuerSummit"
			aspect = clampf(edge.length()/48.0,0.9,1.4)
			half_span = Vector2(20.0*aspect,8.0)
			factor = minf(1.0,h/170.0)
		if precast:
			if radius<8.0 or edge.length()<30.0: return {}
			# Taller shafts get a separate central lift overrun. Both
			# enclosures use the same 40 × 20 m clearance envelope.
			if h>=170.0: part = "HighPlant"
			aspect = clampf(edge.length()/(4.0*radius),0.9,1.5)
			half_span = Vector2(20.0*aspect,10.0)
			factor = minf(1.25,h/120.0)
		var roof := _ccw(ring)
		for i in roof.size():
			var e := roof[(i+1)%roof.size()]-roof[i]
			if e.length_squared()<0.0001: continue
			var n := Vector2(e.y,-e.x).normalized()
			var reach := half_span.x*absf(axis.dot(n))+half_span.y*absf(axis.cross(n))
			factor = minf(factor,((roof[i]-c).dot(n)-1.0)/reach)
		if factor<(0.59 if modest else 0.7): return {}
	else:
		factor = minf(factor,(radius-1.0)/sqrt(200.0))
		if factor<0.45: return {}
	return {"volume":b, "part":part, "at":g3(c.x,c.y,h), "axis":axis, "factor":factor, "aspect":aspect}


# Layout in roof-local metres. Reserve service clearances around both
# the access core and the aligned plant before decorating a paved roof.
var roof_clearance := {}

func _roof_slot(at: Vector2, half_size: Vector2, ring: PackedVector2Array, taken: Array) -> bool:
	var rect := Rect2(at-half_size,2.0*half_size).grow(0.32)
	for other in taken:
		if rect.intersects(other): return false
	var corners := [rect.position,Vector2(rect.end.x,rect.position.y),rect.end,Vector2(rect.position.x,rect.end.y)]
	for corner in corners:
		if not Geometry2D.is_point_in_polygon(corner,ring): return false
	# A concave light court can cut the rectangle between valid corners.
	for i in ring.size():
		for j in 4:
			if Geometry2D.segment_intersects_segment(ring[i],ring[(i+1)%ring.size()],corners[j],corners[(j+1)%4])!=null: return false
	taken.append(rect)
	return true


# Carry the wall assembly up to the stair and elevator overrun. Reuse
# the kit's doors, coping, exhausts and steelwork on all three finishes.
func _core_finish(fam: String, year: int) -> String:
	if year<1946: return ""
	var key := fam.get_slice("#",0)
	if key in ["waffle","breuer","parkstone","recessed","vault","petal"]: return "_precast"
	if style_info.get(fam,{}).get("curtain",false) or key in ["parksouth","madison","avenue","exchange","terraces"]: return "_zinc"
	return ""


# The stair variants share the 3.8 x 4.4 m slot and door orientation.
# Elevator overruns still need the taller machine room and hoist beam.
func _access_kit(kind: String, fam: String, year: int, lot := "") -> String:
	var finish := _core_finish(fam,year)
	# Select only within the reserved lift or stair slot. Older masonry
	# and player-authored core choices retain their original finish.
	if not lot.is_empty() and year>=1965:
		if kind=="machine_room" and finish=="_precast" and _h(lot+":plan")>=0.34: return "intake_house"
		if kind=="bulkhead" and finish!="" and _h(lot+":monitor")<0.58: return "monitor_stair"
	if kind=="bulkhead" and not lot.is_empty() and finish=="":
		# Narrow stair flights on older masonry stock can rise under a
		# sloping hood. Keep lift shafts and postwar metal cores separate.
		var key := fam.get_slice("#",0)
		var slope_rate := 0.57 if year<1946 else 0.25
		if year<1960 and _h(lot+":stair")<slope_rate:
			return "shed_stair"
		# A rendered masonry cheek for pale terra-cotta buildings.
		# The same shared mineral finish also serves precast landings.
		if year<1960 and key in ["bayard","beaux","italianate"]: return "bulkhead_precast"
		if year>=1960 and (key=="sutton" or _h(lot+":precast")<0.42):
			return "daylight_stair" if year>=1970 else "bulkhead_precast"
	if kind=="bulkhead" and year>=1970:
		if finish=="_zinc": return "vented_stair"
		if finish=="_precast": return "daylight_stair"
	return kind+finish


# A single run of steel and glass above an older commercial floor.
# Try both flanks in the plate frame. Keep the condenser walk open
# and register each curb before vents and drains claim their space.
func _roof_lights(ring: PackedVector2Array, limits: Rect2, placed: Array, lane: float, walk_y: float, count: int) -> Array[Vector2]:
	var result: Array[Vector2] = []
	for flank in [-lane,lane]:
		var y: float = limits.get_center().y + flank*limits.size.y*0.28
		if absf(y-walk_y)<2.35: continue
		for i in count:
			var at := Vector2(limits.get_center().x+(i-(count-1)*0.5)*8.1,y)
			if _roof_slot(at,Vector2(3.16,1.23),ring,placed):
				result.append(at)
		if not result.is_empty(): break
	return result


# A through-slab apartment block keeps one lift house. At the other
# stair, fit a smaller exit and a separate ventilation/cooling run.
# Stay inside the already tested mechanical footprint even on skew lots.
# Register the props here, once per property, never in a cell rebuild.
func _residential_services(profile: Dictionary, fam: String) -> void:
	var b: Dictionary = profile.volume
	var id := str(b.bbl)
	var index := 0 if _h(id+":egress")<0.5 else 1
	var pod: Array = profile.pods[index]
	var center: Vector3 = pod[0]
	var axis: Vector2 = pod[1]
	var span: Vector2 = Vector2(12.0,5.5)*float(pod[2])
	var ring := PackedVector2Array([-span,Vector2(span.x,-span.y),span,Vector2(-span.x,span.y)])
	var stair := _access_kit("bulkhead",fam,b.year,id)
	var cooler := "twin_cooler" if b.year>=1975 and _h(id+":cooler")<0.65 else "rtu"
	var run := [[stair,-4.7,Vector2(1.9,2.2)], [cooler,0.1,Vector2(1.8,1.0)], ["vents",4.7,Vector2(1.85,0.8)]]
	var taken := []
	for unit in run:
		if not _roof_slot(Vector2(unit[1],0.0),unit[2],ring,taken): return
	profile.pods.remove_at(index)
	# Keep a clear maintenance walk alongside the stair and condenser.
	var cross_axis := Vector2(-axis.y,axis.x)
	var frame := Transform2D(axis,cross_axis,Vector2(center.x,-center.z))
	var walk := frame*Vector2(0.0,3.0)
	if not roof_clearance.has(id): roof_clearance[id]=[]
	roof_clearance[id].append([center.y,frame.affine_inverse(),taken,walk])
	for unit in run:
		var point := center+Vector3(axis.x,0,-axis.y)*float(unit[1])
		_add_prop(unit[0],point,axis.angle()+PI)


func _roof_kit(b: Dictionary, r: PackedVector2Array) -> void:
	var bbl := str(b["bbl"])
	var top := float(b["height"])
	var floors := int(b["floors"])
	var year := int(b["year"])
	var fam := _stock_family(str(b["cls"]), year, floors, int(b["tone"]), bbl, "", _top_of(b))
	if _works_roof(b,fam)!="": return
	var profile := _skyline_profile(b, r, fam)
	if not profile.is_empty():
		if profile.part=="TwinServices" and b.cls=="multifamily":
			_residential_services(profile, fam)
		skyline_roofs[bbl] = profile
		return  # The enclosure replaces the exposed plant and original crown.
	var ring := _ccw(r)
	var cp := _crown_plan(b, fam)
	if not cp.is_empty():
		if not cp["mansard"].is_empty():
			# (the flat deck inside its slopes)
			var m: Array = cp["mansard"]
			var deck := Geometry2D.offset_polygon(m[0], -float(m[3]))
			if not deck.is_empty(): mason.top(bbl, _ccw(deck[0]), float(m[1]) + float(m[2]), str(b["cls"]), year, floors)
			return
		if cp.has("deck_ring"):
			_deck_dress(ring,cp.cut,bbl,-1,[cp.tiers[0][0]],true)
		if not cp["tiers"].is_empty():
			var last: Array = cp["tiers"][cp["tiers"].size() - 1]
			ring = last[0]
			top = last[2]
	if mason.top(bbl, ring, top, str(b["cls"]), year, floors):
		return                           # (its plant, tanks and stairs come with it)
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
	var placed: Array = []
	var local := PackedVector2Array()
	var frame := Transform2D(u,v,c)
	var inverse := frame.affine_inverse()
	for point in ring: local.append(inverse*point)
	var limits := Rect2(local[0],Vector2.ZERO)
	for point in local: limits=limits.expand(point)
	var residential := str(b.cls) in ["multifamily","residential","mixed"]
	var compact := residential and year>=1961 and floors<12 and _h(bbl+":lift")<0.62
	var end := -1.0 if _h(bbl+":core")<0.5 else 1.0
	var lane := -1.0 if _h(bbl+":service")<0.5 else 1.0
	var curtain := fam.get_slice("#",0) in ["harbor","facet","prism","exchange","madison","fluted","outrigger","screen"]
	var prewar := year < 1946 and not curtain
	var want: Array = []     # [kind, half size (along u, along v)]
	# Low walk-ups can rely on mains pressure. Larger old buildings
	# retain header tanks more often, with occasional paired tanks.
	var tank_rate := 0.22 if floors<7 else (0.51 if floors<11 else 0.73)
	if prewar and floors >= 5 and _h(bbl + "w") < tank_rate:
		want.append(["tank", Vector2(2.1, 2.1)])
		if area > 900.0 and _h(bbl + "w2") < 0.27:
			want.append(["tank", Vector2(2.1, 2.1)])
	if floors >= 7 and not compact:
		want.append(["machine_room", Vector2(2.5, 2.9)])
	elif floors >= 4:
		want.append(["bulkhead", Vector2(1.9, 2.2)])
	else:
		want.append(["hatch", Vector2(1.4, 0.8)])
	# mid-rise roofs carry more clutter: a hatch and skylight, packaged units, a second vent stack
	if floors >= 4 and floors < 15:
		if _h(bbl + "hk") < 0.7:
			want.append(["hatch", Vector2(1.4, 0.8)])
		if area > 300.0 and _h(bbl + "r2") < 0.6:
			want.append(["rtu", Vector2(1.8, 1.0)])
		if _h(bbl + "v2") < 0.5:
			want.append(["vents", Vector2(1.85, 0.8)])
	if curtain or (str(b["cls"]) == "office" and floors >= 8 and year >= 1946):
		want.append(["cooling_tower", Vector2(2.8, 1.9)])
	if not prewar or str(b["cls"]) in ["retail", "office", "industrial"]:
		var n_rtu: int = clamp(int(area / 260.0), 1, 5) if (year >= 1946 or str(b["cls"]) != "multifamily") else 0
		for k in n_rtu:
			want.append(["rtu", Vector2(1.8, 1.0)])
	if _h(bbl + "v") < 0.75:
		want.append(["vents", Vector2(1.85, 0.8)])
	if prewar and floors <= 6 and _h(bbl + "a") < 0.5:
		want.append(["ac", Vector2(0.6, 0.5)])
	# Prefer one service run along a parapet. Keep the other side free
	# for residents. On irregular plates fall back to fitted individual units.
	# Reserve the access core before loose equipment. Broad commercial roofs
	# alternate a perimeter service lane with a central paired run.
	var service_spine := not residential and limits.size.y>18 and _h(bbl+":spine")<0.5
	var core := Vector2(end*limits.size.x*0.19,0)
	# Bias walk-up stairs toward a side wall, leaving the opposite side
	# for mechanicals. Keep apartment lift shafts nearer the corridor.
	if floors>=4 and (residential or prewar):
		var lateral := maxf(0.0,limits.size.y*0.5-3.3)
		core.y = -lane*lateral*(0.25 if floors>=7 and not compact else 0.81)
		core.x = end*limits.size.x*lerpf(0.12,0.28,_h(bbl+":landing"))
	for item in want:
		if item[0] in ["machine_room","bulkhead"]:
			want.erase(item)
			want.push_front(item)
			break
	var row := lane*5.4 if service_spine else lane*maxf(0.0,limits.size.y*0.5-3.4)
	# Matched equipment within a building. Use a smaller cabinet on
	# compact plates and never exceed the reserved service footprint.
	var unit_scale := lerpf(0.79,1.0,clampf(area/1050.0+0.28*_h(bbl+":plant"),0.0,1.0))
	var spacing := unit_scale*4.6+0.42
	# Condenser banks share the service envelope of the packaged units.
	# Keep the more compact single-fan model for small shops and old roofs.
	var twin: bool = year>=1965 and b.cls!="retail" and area>=290.0 and _h(bbl+":coil")<0.47
	var walk = null
	var index := 0
	var tries := 0
	for w in want:
		var hs: Vector2 = w[1]
		var preferred := core
		match w[0]:
			"rtu":
				var column := index >> 1 if service_spine else index
				var bank := -row if service_spine and index%2==1 else row
				preferred = Vector2(end*(column*spacing-limits.size.x*0.5+3.5),bank)
				hs *= unit_scale
				index+=1
			"cooling_tower","tank": preferred = -core
			"vents": preferred = core+Vector2(0,lane*4.6)
			"hatch": preferred = core+Vector2(-end*5.2,0)
		for t in 12:
			tries+=1
			var offset := preferred
			if t==1: offset=Vector2.ZERO
			elif t>1:
				offset = Vector2(_h(bbl+str(tries)+"x")-0.5,_h(bbl+str(tries)+"y")-0.5)*limits.size*0.85
			if not _roof_slot(offset,hs,local,placed): continue
			var at := frame*offset
			var turn := PI if _h(bbl+str(tries)+"t")<0.5 else 0.0
			var kind: String = w[0]
			if kind in ["machine_room","bulkhead"]:
				kind=_access_kit(kind,fam,year,bbl)
				# Discharge toward the centre of the plate.
				if absf(offset.x)>1.0: turn = PI if offset.x>0.0 else 0.0
			var scale_m := unit_scale if kind=="rtu" else 1.0
			if kind=="rtu":
				turn = PI if offset.y<0.0 else 0.0
				# Keep a clear strip on the service side of a fitted row.
				# Ignore displaced cabinets and very narrow roof plates.
				if walk==null and t==0 and absf(offset.y)>2.0 and area>470.0:
					walk = at-v*signf(offset.y)*(hs.y+0.76)
				if twin: kind="twin_cooler"
			# Replace one cooling assembly in its fitted slot. Keep the
			# evaporative towers on older and tall commercial buildings.
			if kind=="cooling_tower" and year>=1970 and floors<=16 and _h(bbl+":air")<0.68:
				kind="air_bank"
			if kind=="tank": scale_m=0.79+0.21*_h(bbl+":capacity")
			if kind in ["machine_room","bulkhead"] and prewar:
				scale_m=0.84+0.16*_h(bbl+":overrun")
			_add_prop(kind,g3(at.x,at.y,top),yaw+turn,scale_m)
			break
	# On long postwar production floors keep a clerestory run between
	# the mechanicals, using the actual free roof space and aisle width.
	var workshop: bool = b.cls=="industrial" and year<1980 and area>=500.0 and limits.size.x>=28.0
	if cp.is_empty() and (workshop or (prewar and area>=240.0 and b.cls in ["office","retail","industrial","conversion"])):
		var daylight := _h(bbl+":rooflight")
		if daylight<0.58 or (prewar and area>=600.0):
			var count := 2 if limits.size.x>=20.0 and area>=430.0 else 1
			if workshop and limits.size.x>40.0: count=3
			var walk_y: float = (inverse*walk).y if walk!=null else INF
			for slot in _roof_lights(local,limits,placed,lane,walk_y,count):
				var point := frame*slot
				_add_prop("ridge_light",g3(point.x,point.y,top),yaw)
	if not roof_clearance.has(bbl): roof_clearance[bbl]=[]
	roof_clearance[bbl].append([top,inverse,placed,walk])


# The kit on a building's walls, from the same data that drew them: fire escapes up the front of
# pre-war walk-ups, a canopy over a lobby door, steps to a front door, chimneys on old party walls.
# stone, deco, terra-cotta and Romanesque lobbies get walls.gdshader grand_lobby (an entrance arch, no canopy)
const GRAND_KINDS := [FAC.K_STONE, FAC.K_DECO, FAC.K_TERRA, FAC.K_ROMAN]
const STOOP_KINDS := [FAC.K_BRICK, FAC.K_STONE, FAC.K_ROMAN, FAC.K_CLAP, FAC.K_STUCCO, FAC.K_TUDOR]
const WALKUPS := ["brick", "buff", "brownstone", "castiron", "gothic", "romanesque", "georgian", "decobrick"]

func _wall_kit(b: Dictionary) -> void:
	var bbl := str(b["bbl"])
	if float(b["base"]) > 0.5 or str(b["deco"]) != "" or bbl == "":
		return
	var floors := int(b["floors"])
	var year := int(b["year"])
	var cls := str(b["cls"])
	var top := float(b["height"])
	var fam := _stock_family(cls, year, floors, int(b["tone"]), bbl, "", _top_of(b))
	var si: Dictionary = style_info.get(fam, style_info["brick"])
	var fh: float = si["fh"]
	var ring := _ccw(b["r2"])
	var N := ring.size()
	var tint := _tint(bbl)
	var opens := []
	var partys := []
	for i in N:
		var p := ring[i]
		var q := ring[(i + 1) % N]
		var L := p.distance_to(q)
		if L < 0.5:
			continue
		var cv := _cover(p, q, 0.0)
		if cv <= 0.0 and not _hidden(p, q, 0.0, top, bbl, int(b.get("_i", -1))):
			opens.append([L, i])
		elif cv > 0.0:
			partys.append([L, i])
	opens.sort_custom(func(a, c): return a[0] > c[0])
	var gk := _ground_kind(cls, floors, year, bbl)
	var dw := -1
	var dpos := 0.0
	if not opens.is_empty() and opens[0][0] > 3.5:
		dw = opens[0][1]
		if (gk & 15) in [G_LOBBY,G_DOOR] and b.has("_i"):
			var front := _street_lobby(bbl,ring,opens)
			if front>=0: dw=front
			lobby_walls[b["_i"]]=dw
			if not lobby_points.has(bbl): lobby_points[bbl]=[]
			lobby_points[bbl].append((ring[dw]+ring[(dw+1)%N])*0.5)
		var L := ring[dw].distance_to(ring[(dw+1)%N])
		dpos = L * 0.5
		if (gk & 15) == G_DOOR:
			dpos = L * _door_fraction(L,fam,tint.b,ring[dw],(ring[(dw+1)%N]-ring[dw])/L)
	if dw >= 0:
		var p := ring[dw]
		var q := ring[(dw + 1) % N]
		var t := (q - p).normalized()
		var n := Vector2(t.y, -t.x)
		var yaw := atan2(n.x, -n.y)
		var at := p + t * dpos + n * 0.02
		if (gk & 15)==G_LOBBY and _arcade_plan(b,fam).is_empty():
			_approach(bbl,(p+q)*0.5,t,p.distance_to(q),yaw)
		if (gk & 15) == G_LOBBY and top > 6.0 and fam.get_slice("#",0) not in ["garden","clinic"] and fam.get_slice("#",0) not in DISTRICT and _arcade_plan(b, fam).is_empty() and not int(FAC.row(fam)["k"]) in GRAND_KINDS:
			_add_prop("canopy", g3(at.x, at.y, min(fh * 0.86, 3.4) + 0.55), yaw)
		elif (gk & 15) == G_DOOR and int(FAC.row(fam)["k"]) in STOOP_KINDS:
			# the same rule as walls.gdshader's STOOP_KIND: the shader raises the door 0.68 m to meet it
			_add_prop("steps", g3(at.x, at.y, KERB_H - 0.05), yaw)
	# fire escapes: walk-ups of four to eight floors, built before the 1940s
	var base_f := fam.split("#")[0]
	if base_f in WALKUPS and cls in ["multifamily", "mixed", "residential"] and floors >= 4 and floors <= 9 and year < 1940 and _h(bbl + "fe") < 0.75:
		var wi := -1
		var L := 0.0
		for o in opens:
			if o[0] >= 7.0 and (wi < 0 or (o[1] != dw and _h(bbl + "fw") < 0.4)):
				wi = o[1]; L = o[0]
		if wi >= 0:
			var p := ring[wi]
			var q := ring[(wi + 1) % N]
			var t := (q - p).normalized()
			var n := Vector2(t.y, -t.x)
			var yaw := atan2(n.x, -n.y)
			var xc := L * 0.5
			if wi == dw:
				xc = L * (0.68 if dpos < L * 0.5 else (0.32 if dpos > L * 0.5 else 0.5))
			xc = clamp(xc, 3.0, L - 3.0)
			var at := p + t * xc + n * 0.03
			var ytop := 0.0
			for f in range(1, floors):
				var y := f * fh + 0.05
				if y > top - 2.0:
					break
				_add_prop("fire_escape_low" if f == 1 else "fire_escape", g3(at.x, at.y, y), yaw)
				ytop = y
			if ytop > 0.0:
				# rust run down the brick under the landings (rust.gdshader, multiplied over the wall)
				var a0 := p + t * (xc - 2.8) + n * 0.02
				var a1 := p + t * (xc + 2.8) + n * 0.02
				var ybot := maxf(fh - 2.5, 0.3)
				if not rust_by_bbl.has(bbl):
					rust_by_bbl[bbl] = []
				rust_by_bbl[bbl].append([g3(a0.x, a0.y, ytop), g3(a1.x, a1.y, ytop), g3(a1.x, a1.y, ybot), g3(a0.x, a0.y, ybot), Vector3(n.x, 0, -n.y), ytop - ybot, fh])
	var bsink := []
	if base_f!="parksouth" and _has_gallery(b,fam) and _arcade_plan(b,fam).is_empty():
		var cp := _crown_plan(b,fam)
		if cp.is_empty() or cp.has("deck_ring"):
			opens=opens.filter(func(face): return face[0]<5*si.bay)
	_balconies(b, fam, si, cls, year, floors, top, fh, ring, opens, bsink)
	for it in bsink:
		_add_prop(it[0], it[1], it[2])
	# chimneys on the party walls of old, low buildings
	# (only where this volume is the building's roof: a chimney at the top of a lower volume floats)
	if year < 1940 and floors <= 7 and base_f in WALKUPS + ["clapboard", "tudor", "stucco"] and not partys.is_empty() and absf(_top_of(b) - top) < 0.5:
		var k := 0
		for pw in partys:
			if k >= 2 or _h(bbl + "ch" + str(k)) > 0.7:
				break
			var p := ring[pw[1]]
			var q := ring[(pw[1] + 1) % N]
			var t := (q - p).normalized()
			var n := Vector2(t.y, -t.x)
			var at: Vector2 = p + t * (pw[0] * (0.3 + 0.4 * _h(bbl + "cx" + str(k)))) - n * 0.6
			if Geometry2D.is_point_in_polygon(at, ring):
				_add_prop("chimney", g3(at.x, at.y, top), atan2(n.x, -n.y))
			k += 1


# Match LookPicker.paintCss, including Stone at index zero. The mesh builder
# can contain many lots. Keep overrides scoped to a single job and its kit.
const DESK_TRIM := ["d6cebe", "5a7156", "403e3d", "d2885f", "aba598"]

func _dyn_building(mb: MB, it: Dictionary) -> void:
	# A save can jump straight from construction to a completed assembly,
	# bypassing the final fit-out frame that normally retires the crane.
	var bbl := str(it["bbl"])
	if (it.has("site") or it.has("foldedInto")) and not it.get("cons", false) and not sites_up.has(bbl):
		sites.drop(bbl)
	if streets != null and streets.edge != null and (float(it.get("h", 0.0)) > 0.0 or it.has("foldedInto")): streets.edge.built(bbl)
	# Folded deeds suppress the old stock and yard. Only the root emits geometry.
	if it.has("foldedInto"):
		if streets != null and streets.has_method("clear_lot"): streets.clear_lot(bbl)
		return
	# Frontage, construction and yard helpers all consult lot_ring. Scope the
	# override to this draw so a later save can restore the original deeds.
	var original: PackedVector2Array = lot_ring.get(bbl, PackedVector2Array())
	if it.has("site"):
		lot_ring[bbl] = _ccw(_ring2(it.site))
		if float(it.h) <= 0.0:
			if streets != null and streets.has_method("dress_lot"): streets.dress_lot(bbl)
			lot_ring[bbl] = original
			return
	var design = it.get("design")
	var paint = design.get("trim") if design is Dictionary else null
	if (paint is int or paint is float) and paint>=0 and paint<DESK_TRIM.size() and paint==floorf(paint):
		mb.desk_trim = _lin(DESK_TRIM[int(paint)])
	# Explicit depth and a second bay skin own the plane, even for "flat".
	if design is Dictionary:
		mb.custom_depth = design.get("depth","")!="" or (design.get("depthAdd") is Array and not design.depthAdd.is_empty()) or (design.get("second") is Dictionary and design.second.get("at")!="top")
	mb.desk_style = design if design is Dictionary else {}
	mb.desk_finish = it.get("finish",{})
	await _draw_dyn_building(mb,it)
	if it.has("site"): lot_ring[bbl] = original
	mb.custom_depth = false
	mb.desk_style = {}
	mb.desk_finish = {}
	mb.desk_trim = Color.TRANSPARENT


# A building the game changed: a job site (prog < 1) or a finished building, on the lot's footprint.
# Final fit-out uses the complete Desk envelope without changing the
# simulation's construction, leasing or delivery state.
static func _open_site(it: Dictionary) -> bool:
	return bool(it.get("cons",false)) and float(it.get("prog",0.0))<0.95


# The ground a building of the game covers: the footprint sent with it, that of the town's own building where it stands as it
# did, or its lot, less in proportion where the player chose less (`fill`: src/godot/fillLots.ts drawnShare). A planned shop
# or shed keeps the open ground of its plan.
func _footing(it: Dictionary, lot: PackedVector2Array) -> PackedVector2Array:
	if it.get("fp") is Array and (it["fp"] as Array).size() >= 3: return _ccw(_pts(it["fp"]))
	var own: Array = town_ground.get(str(it.get("bbl", "")), [])
	if not own.is_empty() and own[0] == int(it.get("floors", 1)) and own[1] == int(it.get("year", 0)): return own[2]
	if it.get("product") != null: return _priced_ground(it, lot)
	return _drawn_in(lot, maxf(0.15, sqrt(_area(lot)) * (1.0 - sqrt(clampf(float(it.get("fill", 1.0)), 0.3, 1.0))) * 0.5))


# The ground its floor area was reckoned on, which chooses how it looks (mason.gd): the same building as before every
# building was drawn out to its lot (2026-12-31). A design of the player's had its lot drawn in about the middle.
func _priced_ground(it: Dictionary, lot: PackedVector2Array) -> PackedVector2Array:
	var cov := sqrt(clampf(float(it.get("cov", 0.78)), 0.3, 1.0))
	if not it.has("fp"): return _drawn_in(lot, sqrt(_area(lot)) * (1.0 - cov) * 0.5)
	var middle := _centroid(lot)
	return _ccw(PackedVector2Array(Array(lot).map(func(p): return middle + (p - middle) * minf(0.97, cov))))


func _drawn_in(lot: PackedVector2Array, by: float) -> PackedVector2Array:
	var off := Geometry2D.offset_polygon(_ccw(lot), -by, Geometry2D.JOIN_MITER)
	off.sort_custom(func(a, b): return _area(a) > _area(b))
	return off[0] if off.size() > 0 else lot


func _draw_dyn_building(mb: MB, it: Dictionary) -> void:
	var bbl := str(it["bbl"])
	var lot: PackedVector2Array = lot_ring.get(bbl, PackedVector2Array())
	if lot.size() < 3:
		return
	var ring := _footing(it, lot)
	var h := float(it["h"])
	if bool(it.get("cons",false)) and not _open_site(it):
		kits[bbl] = {"lot": _ccw(lot), "plate": ring, "foot": ring, "h": h, "top": h, "deck": h, "floors": int(it.get("floors",1)),
			"prog": maxf(float(it.prog), 0.95), "stopped": bool(it.get("stopped",false)), "steel": false, "skin": 0, "seed": _h(bbl + "jib"), "square": 0.0}
		it=it.duplicate()
		it.cons=false
		it.fresh=false
	# --- streets (step 3) dresses the lot's forecourt and courtyard: cleared while it is torn down
	# or building, dressed again once the new building stands (safe without streets' methods)
	if streets != null:
		if bool(it.get("cons", false)):
			if streets.has_method("clear_lot"): streets.clear_lot(bbl)
		elif streets.has_method("dress_lot"):
			streets.dress_lot(bbl)
	# --- end streets hook
	if bool(it.get("cons", false)):
		dyn_props.erase(bbl)
		_dyn_props_queue()
		await _job_site(mb, it, lot, ring, h)
	else:
		var year := int(it.get("year", 2000))
		var floors := int(it.get("floors", 1))
		var fam := _family(str(it["cls"]), year, floors, 0, bbl, "", h)
		# THE PLAYER'S OWN DESIGN (dynItems.ts: the Build desk's BuildingDesign): the facade they
		# picked (a family, or its variant), shops at grade, the form's tiers on the desk's own
		# footprint, the crown they named
		var d: Dictionary = it.get("design", {}) if it.get("design") is Dictionary else {}
		fam = _design_fam(it,fam)
		# a whole building from rules (mason.gd): walls, shape, street level and rooftop in one
		var own := mason.built(it, ring, fam)
		if own.is_empty(): fam = mason.wall(fam)
		var gk := _ground_kind(str(it["cls"]), floors, year, bbl)
		# A player's retail choice overrides the random street frontage on every face.
		if bool(it.get("shops", false)):
			gk = G_SHOP | (G_SHOP << 4)
		elif fam.get_slice("#",0) in WORKS:
			gk = G_LOADING | (G_LOADING << 4)
		elif fam.get_slice("#",0) in DISTRICT or fam.get_slice("#",0) in TOWERS or fam.get_slice("#",0) in POSTWAR:
			gk = G_LOBBY | (G_LOBBY << 4)
		elif str(it["cls"]) in ["multifamily", "residential", "mixed"]:
			gk = G_LOBBY if fam.begins_with("artdeco") else G_DOOR
		elif it.has("shops"):
			gk = G_LOBBY if (gk & 15) == G_SHOP else (gk & 15)
		if not own.is_empty():
			whole.append(own)
			if _capture_field:
				# (and each of its steps with its own height, for when the map takes plain plates: mason.gd field)
				_field_plates.append(own.merged({"steps": mason.tiers(own, h)}))
			_reno_whole(mb, own, bbl)
			if bool(it.get("fresh", false)):
				_bunting(mb, mason._ring(own), gk, bbl)
			if streets != null and streets.has_method("dress_lot"): streets.dress_lot(bbl)   # (again, round the building it has now)
			return
		var tint := _tint(bbl)
		# a landmark form the player picked: its parts in place of the block (landmarks.gd)
		if it.get("sig") is Dictionary:
			if _capture_field: _field_landmark(it["sig"])
			if lm_parts == null:
				lm_parts = preload("res://landmarks.gd").new()
			lm_parts.parts_into(self, mb, it["sig"])
			if bool(it.get("fresh", false)):
				_bunting(mb, ring, gk, bbl)
			return
		var base_k := str(d.get("base", ""))
		# A previous base selection can survive a switch to retail in a saved design.
		if bool(it.get("shops", false)) and base_k in ["plain", "stone", "lobby"]:
			base_k = ""
		# an entrance of the player's own needs a door to stand round
		if base_k=="" and not bool(it.get("shops",false)) and d.get("frontage","") in FAC.ENTRANCES and (gk&15)!=G_LOADING:
			gk = G_DOOR if d.frontage=="stoop" or (gk&15)==G_DOOR else G_LOBBY
		if base_k == "lobby":
			gk = G_LOBBY | (G_LOBBY << 4)
		elif base_k == "plain":
			gk = G_NONE
		var corner := str(d.get("corner", ""))
		if corner=="" and fam.get_slice("#",0)=="harbor": corner="round"
		if corner=="" and fam.get_slice("#",0)=="parksouth": corner="park_round"
		var roof := str(d.get("roof", ""))
		var pitched := roof in ["gable", "hip", "shed", "gambrel", "mansard"]
		var spans := []   # [ring, z0, z1] from the ground up
		for t in _tiers_of(it):
			spans.append(t)
		if spans.is_empty():
			spans.append([ring, 0.0, h])
		var si: Dictionary = style_info.get(fam, style_info["brick"])
		var fh: float = si["fh"]
		var loggias: bool = d.get("depth") == "loggias"
		var balconies: bool = not loggias and (d.get("depth") == "balconies" or (d.get("depthAdd") is Array and (d["depthAdd"] as Array).has("balconies")))
		var second: Dictionary = d.second if d.get("second") is Dictionary else {}
		var other := str(second.get("facade",""))
		if not style_info.has(other): other = fam
		var office := str(it["cls"])=="office"
		var highest := _highest_tier(spans)
		var top_ring: PackedVector2Array = spans[highest][0]
		var deck: int = DESK_DECKS.get(roof,-1)
		if roof=="sawtooth":
			var plate := _cornered(top_ring,corner)
			pitched = plate.size()==4 and absf(_area(plate))>120.0
		var crown := str(d.get("crown", ""))
		# a flat roof nobody shaped gets a rooftop people use, or the one the player picked (the piers of
		# a tall fluted tower end in a stepped crown of their own: _tower_top)
		var plain: bool = crown=="" and roof=="" and not fam.begins_with("beaux") and not (floors>=20 and fam.begins_with("fluted"))
		var open := _cornered(top_ring,corner)
		if corner == "tower":
			# (beside the tower that rises a storey over the roof)
			var square := _corner_square(open)
			var left := Geometry2D.clip_polygons(open, square) if not square.is_empty() else []
			left.sort_custom(func(a, c): return absf(_area(a)) > absf(_area(c)))
			if not left.is_empty(): open = _ccw(left[0])
		var rooftop: Array = [] if pitched else mason.crown(it, open, float(spans[highest][2]), plain)
		whole.append_array(rooftop)
		for k in spans.size():
			var tr: PackedVector2Array = _cornered(spans[k][0], corner)
			spans[k][0] = tr
			var z0: float = spans[k][1]
			var z1: float = spans[k][2]
			var last: bool = k == highest
			var roofed: bool = not (last and pitched)
			# Replace the highest two storeys in place. A second shell would
			# overlap the primary roof and leave window surrounds poking through.
			if last and second.get("at")=="top" and other!=fam:
				var cut := maxf(maxf(z0,fh),z1-2.0*fh)
				if z0<0.5 and base_k=="columns": cut = maxf(cut,3.0*fh)
				_volume(mb,tr,cut,z1,other,tint,false,false,roofed,G_NONE,year,bbl,-1,true,true,balconies,office,false,false,deck,loggias)
				top_ring = tr
				_depth(mb,tr,cut,z1,fh,d,other,tint,year,bbl)
				if cut<=z0+0.01:
					continue
				z1 = cut
				roofed = false
				last = false
			# (a plan with no room for a floor set back 3 m stands on the ground)
			var sets_back: bool = base_k=="stone" or not Geometry2D.offset_polygon(tr,-3.0).is_empty()
			if z0 < 0.5 and base_k in ["stone", "columns", "arcade"] and sets_back and z1 >= fh * 2.0 - 0.01 and (base_k!="columns" or z1>fh*2.0+0.01):
				# THE BASE THEY CHOSE: a rusticated stone ground floor, or the lobby set back behind columns
				var bh: float = fh * (2.0 if base_k == "columns" else 1.0)
				if base_k == "stone":
					_volume(mb, tr, 0.0, fh, "beaux", tint, (gk & 15) == G_SHOP, false, false, gk, year, bbl, -1, true, false, false, office)
				else:
					var inner := Geometry2D.offset_polygon(tr, -3.0)
					if not inner.is_empty():
						_volume(mb, _ccw(inner[0]), 0.0, bh, fam, tint, false, false, false, gk, year, bbl, -1, true, false, false, office)
						_arcade(mb, tr, {"inset": _ccw(inner[0]), "h": bh, "fh": fh}, tint, fam)
				_volume(mb, tr, bh if base_k != "stone" else fh, z1, fam, tint, false, false, roofed, G_NONE, year, bbl, -1, last, true, balconies, office, corner in ["round","park_round"] and fam.get_slice("#",0) in ["harbor","parksouth"], false, deck if last else -1, loggias)
			else:
				_volume(mb, tr, z0, z1, fam, tint, false, false, roofed, gk if z0 < 0.5 else G_NONE, year, bbl, -1, last, true, balconies, office, corner in ["round","park_round"] and fam.get_slice("#",0) in ["harbor","parksouth"], false, deck if last else -1, loggias)
			_depth(mb, tr, z0, z1, fh, d, fam, tint, year, bbl)
			if z0 < 0.5 and not second.is_empty() and second.get("at")!="top":
				_second(mb, tr, z1, fh, second, fam, tint, year, bbl)
			if last: top_ring = tr
		if corner == "tower":
			_corner_tower(mb, top_ring, spans[highest][1], spans[highest][2], fh, other, tint, year, bbl, office)
		if not pitched and roof=="" and fam.begins_with("beaux") and str(d.get("crown",""))=="" and rooftop.is_empty():
			_mansard(mb,top_ring,h,3.7,1.52,_lin("638881" if fam=="beaux" else "374054"),fam)
		if pitched:
			_pitched(mb, top_ring, h, roof, fh, tint, fam)
		if bool(it.get("reno", false)):
			_reno_scaffold(mb, ring, h, bbl)
		_dyn_kit(it, ring, fam, spans, year, G_NONE if d.get("frontage","")=="stoop" else gk, balconies, loggias)   # (a chosen stoop has its own steps)
		if not rooftop.is_empty() and crown in ["", "none"]:
			pass
		elif crown != "" and crown != "none" and not pitched:
			_named_crown(mb, crown, top_ring, h, other if second.get("at")=="top" else fam, tint, year)
		elif crown=="" and roof=="" and not pitched and ((floors>=20 and fam.get_slice("#",0) in TOWERS) or (floors>=9 and fam.get_slice("#",0) in POSTWAR)):
			_tower_top(mb,top_ring,h,fam)
		elif crown=="" and roof=="" and floors >= 4 and not pitched and not fam.begins_with("beaux"):
			var c := _centroid(top_ring)
			if Geometry2D.is_point_in_polygon(c, top_ring):
				_box(mb, band_mat, Vector3(c.x, h, c.y), Vector2(3.4, 4.0), 2.9)   # the stair bulkhead (props are not rebuilt per lot)
		if bool(it.get("fresh", false)):
			_bunting(mb, ring, gk, bbl)


# THE CORNERS THEY CHOSE (BuildingDesign.corner): every right-ish corner cut on the diagonal, or
# rounded in four steps (a corner tower is a volume of its own: _corner_tower)
func _cornered(ring: PackedVector2Array, corner: String) -> PackedVector2Array:
	if corner not in ["chamfer","round","park_round"]:
		return ring
	var r := _ccw(ring)
	var N := r.size()
	var out := PackedVector2Array()
	for i in N:
		var a := r[(i - 1 + N) % N]; var b := r[i]; var c := r[(i + 1) % N]
		var u := (a - b); var v := (c - b)
		var cut: float = minf(5.8 if corner=="park_round" else 2.6, minf(u.length(), v.length()) * 0.3)
		if u.length() < 1.0 or v.length() < 1.0 or absf(u.normalized().dot(v.normalized())) > 0.5:
			out.append(b)
			continue
		var p := b + u.normalized() * cut
		var q := b + v.normalized() * cut
		if corner == "chamfer":
			out.append(p); out.append(q)
		else:
			var segments := 8 if corner=="park_round" else 4
			for k in range(segments+1):   # a quarter round: quadratic Bezier from p to q round b
				var t := float(k)/segments
				out.append(p.lerp(b, t).lerp(b.lerp(q, t), t))
	return out


# A CORNER TOWER: a square volume standing proud of both fronts at the most right-angled street
# corner, rising a storey and a half over the roof
func _corner_tower(mb: MB, ring: PackedVector2Array, base: float, top: float, fh: float, fam: String, tint: Color, year: int, bbl: String, office: bool) -> void:
	var sq := _corner_square(ring)
	if not sq.is_empty(): _volume(mb, sq, base, top + fh, fam, tint, false, false, true, G_NONE, year, bbl, -1, true, false, false, office)


func _corner_square(ring: PackedVector2Array) -> PackedVector2Array:
	var r := _ccw(ring)
	var N := r.size()
	var best := -1
	var bs := 1.0
	for i in N:
		var u := (r[(i - 1 + N) % N] - r[i]).normalized(); var v := (r[(i + 1) % N] - r[i]).normalized()
		var d := absf(u.dot(v))
		if d < bs and r[i].distance_to(r[(i + 1) % N]) > 6.0 and r[i].distance_to(r[(i - 1 + N) % N]) > 6.0:
			bs = d; best = i
	if best < 0:
		return PackedVector2Array()
	var b := r[best]
	var u := (r[(best - 1 + N) % N] - b).normalized(); var v := (r[(best + 1) % N] - b).normalized()
	var s: float = clampf(sqrt(_area(r)) * 0.22, 4.0, 8.0)
	var o := -(u + v).normalized() * 0.6   # proud of both fronts
	return _ccw(PackedVector2Array([b + o, b + o + v * s, b + o + v * s + u * s, b + o + u * s]))


# Factory north lights. Divide the long edge evenly to avoid a thin
# final wedge. Interpolate both eaves to respect trapezoidal lots.
var clerestory: ShaderMaterial

# Run the standing seams down the fall line, perpendicular to the ridge.
# The old concrete trim material hid the folds and used UP on both gables.
func _metal_pitch(mb: MB, a: Vector3, b: Vector3, c: Vector3, d: Vector3, tone: Color, seed: float) -> void:
	var n := (b-a).cross(d-a).normalized()
	if n.y<0.0: n=-n
	var ridge := b-a
	var params := Vector2(seed,atan2(ridge.z,ridge.x)/TAU)
	tone.a = 7.0/255.0
	var eave := Vector2(0.0,0.48)
	mb.quad(roofs_mat,a,b,c,d,n,[eave,eave,Vector2.DOWN,Vector2.DOWN],params,tone)


func _north_lights(mb: MB, a: Vector3, b: Vector3, c: Vector3, d: Vector3, seed := 0.5) -> void:
	if clerestory == null:
		clerestory = _flat(_lin("627e8b"),0.22,0.08)
	var count := maxi(2,roundi(a.distance_to(b)/7.5))
	var lift := Vector3.UP*minf(2.6,a.distance_to(b)/count*0.39)
	var zinc := _lin("535e60").lerp(_lin("879092"),seed)
	if mb.desk_style.has("roofMetal"): zinc = _lin(FAC.ROOF_METAL.get(mb.desk_style.roofMetal,FAC.ROOF_METAL.zinc))
	var frame := _lin("35424a")
	for i in count:
		var u := float(i)/count
		var v := float(i+1)/count
		var front := a.lerp(b,u)
		var back := d.lerp(c,u)
		var foot := a.lerp(b,v)
		var end := d.lerp(c,v)
		var high := foot+lift
		var ridge := end+lift
		var normal := (end-foot).cross(Vector3.UP).normalized()
		_metal_pitch(mb,back,front,high,ridge,zinc,seed)
		mb.quad(clerestory,foot,end,ridge,high,normal)
		mb.tri(band_mat,front,foot,high,(b-a).cross(Vector3.UP).normalized(),Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,zinc)
		mb.tri(band_mat,back,end,ridge,Vector3.UP.cross(c-d).normalized(),Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,zinc)
		_bar(mb,high,ridge,0.14,frame)
		_bar(mb,foot,end,0.12,frame)
		var lights := maxi(1,roundi(foot.distance_to(end)/1.55))
		for j in range(lights+1):
			var sill := foot.lerp(end,float(j)/lights)
			_bar(mb,sill,sill+lift,0.065,frame)


# A PITCHED ROOF (BuildingDesign.roof) over a four-sided plate: a gable along the long way, a hip,
# a single shed slope, or a gambrel/mansard; slate or tile by the building's own colour
func _pitched(mb: MB, ring: PackedVector2Array, top: float, kind: String, fh: float, tint: Color, fam := "") -> void:
	var r := _ccw(ring)
	var col := _lin(["4a5058", "3e434a", "8a4a32", "6b3a2a"][int(tint.g * 4.0) % 4])
	var seamed: bool = mb.desk_style.has("roofMetal")
	if seamed: col = _lin(FAC.ROOF_METAL.get(mb.desk_style.roofMetal,FAC.ROOF_METAL.zinc))
	if kind in ["gambrel", "mansard"] or r.size() != 4:
		_mansard(mb, r, top, fh * 1.4, minf(2.2, sqrt(_area(r)) * 0.14), col, fam)
		return
	# the long way: edges 0-1 / 2-3 against 1-2 / 3-0
	if r[0].distance_to(r[1]) < r[1].distance_to(r[2]):
		r = PackedVector2Array([r[1], r[2], r[3], r[0]])
	var a := r[0]; var b := r[1]; var c := r[2]; var e := r[3]
	var w: float = b.distance_to(c)
	var rh: float = w * (0.22 if kind == "shed" else 0.38)
	if kind=="factory_gable":
		rh=minf(w*0.16,2.9)
		col=_lin(["48575c","73665b","56635f"][int(tint.g*3.0)%3])
	var m0 := (a + e) * 0.5; var m1 := (b + c) * 0.5   # the ridge's ends, mid of the short sides
	if kind == "hip":
		var ax := (m1 - m0).normalized()
		m0 += ax * w * 0.5; m1 -= ax * w * 0.5
	var A := g3(a.x, a.y, top); var B := g3(b.x, b.y, top); var C := g3(c.x, c.y, top); var E := g3(e.x, e.y, top)
	if kind == "sawtooth":
		_north_lights(mb,A,B,C,E,tint.r)
		return
	if kind == "shed":
		var C2 := g3(c.x, c.y, top + rh); var E2 := g3(e.x, e.y, top + rh)
		if seamed:
			_metal_pitch(mb,A,B,C2,E2,col,tint.r)
			_gable_end(mb,B,C,C2,col,true)
			_gable_end(mb,E,A,E2,col,true)
			_gable_end(mb,C,E,E2,col,true)
			_gable_end(mb,C,E2,C2,col,true)
			return
		mb.quad(band_mat, A, B, C2, E2, Vector3.UP, ZUV, Vector2.ZERO, col)
		_gable_end(mb,B,C,C2,col)
		_gable_end(mb,E,A,E2,col)
		_gable_end(mb,C,E,E2,col)
		_gable_end(mb,C,E2,C2,col)
		return
	var R0 := g3(m0.x, m0.y, top + rh); var R1 := g3(m1.x, m1.y, top + rh)
	if kind=="factory_gable":
		_metal_pitch(mb,A,B,R1,R0,col,tint.r)
		_metal_pitch(mb,C,E,R0,R1,col,tint.r)
		_bar(mb,R0,R1,0.21,_lin("7e8381"))
		mb.tri(band_mat,B,C,R1,(C-B).cross(Vector3.UP).normalized(),Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,col)
		mb.tri(band_mat,E,A,R0,(A-E).cross(Vector3.UP).normalized(),Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,col)
		return
	if seamed:
		_metal_pitch(mb,A,B,R1,R0,col,tint.r)
		_metal_pitch(mb,C,E,R0,R1,col,tint.r)
		if kind == "hip":
			_metal_pitch(mb,B,C,R1,R1,col,tint.r)
			_metal_pitch(mb,E,A,R0,R0,col,tint.r)
		else:
			_gable_end(mb,B,C,R1,col,true)
			_gable_end(mb,E,A,R0,col,true)
		return
	var up := Vector3.UP
	mb.quad(band_mat, A, B, R1, R0, up, ZUV, Vector2.ZERO, col)
	mb.quad(band_mat, C, E, R0, R1, up, ZUV, Vector2.ZERO, col)
	if kind != "hip":
		_gable_end(mb,B,C,R1,col)
		_gable_end(mb,E,A,R0,col)
		return
	mb.tri(band_mat, B, C, R1, up, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, col * 0.85)
	mb.tri(band_mat, E, A, R0, up, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, col * 0.85)


# The upright end under a pitched roof, facing out: in the roof's own seamed metal, or painted to match its slopes.
func _gable_end(mb: MB, a: Vector3, b: Vector3, c: Vector3, col: Color, seamed := false) -> void:
	var n := (b-a).cross(c-a)
	n = Vector3(n.x,0.0,n.z).normalized()
	if seamed:
		mb.tri(roofs_mat,a,b,c,n,Vector2(0.0,0.48),Vector2(0.0,0.48),Vector2.DOWN,Vector2(0.47,atan2(b.z-a.z,b.x-a.x)/TAU),Color(col.r,col.g,col.b,7.0/255.0))
	else:
		mb.tri(ceramic,a,b,c,n,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,Vector2.ZERO,col*1.1)


# THE FRONT'S DEPTH (BuildingDesign.depth and depthAdd): floor bands (white slab-edge ledges), a
# deep grid (piers and bands: an egg-crate), window frames (a finer grid), pop-out bays (glass boxes
# up the street fronts). Loggias cut into the wall itself in _loggia_wall.
func _depth(mb: MB, ring: PackedVector2Array, z0: float, z1: float, fh: float, d: Dictionary, fam: String, tint: Color, year: int, bbl: String) -> void:
	var depth := str(d.get("depth", ""))
	var adds: Array = d.get("depthAdd", []) if d.get("depthAdd") is Array else []
	var all := []
	for v in ring: all.append(true)
	var white := mb.desk_trim if mb.desk_trim.a>0 else _lin("e8e6e0")
	var trim: Color = mb.desk_trim if mb.desk_trim.a>0 else style_info.get(fam, style_info["brick"])["trim"]
	var y := ceilf((z0 + 0.5) / fh) * fh
	if depth in ["bands", "grid", "frames"] or adds.has("bands"):
		var t: float = 0.3 if depth == "grid" else (0.12 if depth == "frames" else 0.22)
		while y < z1 - 0.5:
			_band(mb, ring, all, y - 0.14, y + 0.06, t, white if depth != "frames" else trim)
			y += fh
	if depth in ["grid", "frames"]:
		var bay: float = style_info.get(fam, style_info["brick"])["bay"]
		_piers(mb, ring, maxf(z0, fh), z1 - 0.3, bay * (1.0 if depth == "grid" else 0.5), 0.45 if depth == "grid" else 0.18, 0.3 if depth == "grid" else 0.1, white if depth == "grid" else trim, white if depth == "grid" else trim)
	if depth == "bays" or adds.has("bays"):
		var r := _ccw(ring)
		for i in r.size():
			var p := r[i]; var q := r[(i + 1) % r.size()]
			var L := p.distance_to(q)
			if L < 8.0 or _cover(p, q, z0) > 0.0:
				continue
			var t := (q - p) / L
			var n := Vector2(t.y, -t.x)
			var loggias: bool = depth=="loggias"
			var count := floori(L/style_info[fam].bay) if loggias else int(L/7.0)
			for j in range(0,count,2 if loggias else 1):
				var mid := p + t * (L * (j + 0.5) / count)
				var half := t*minf(1.2,0.42*L/count)
				var box := PackedVector2Array([mid-half,mid+half,mid+half+n*0.9,mid-half+n*0.9])
				_volume(mb, _ccw(box), maxf(z0, fh), z1 - fh, "harbor", tint, false, false, true, G_NONE, year, bbl)


# A SECOND MATERIAL (BuildingDesign.second): whole bays of the street fronts clad in another facade,
# standing a little proud: the bays at each corner, a centre section, alternate pairs as stripes, or
# the top floors (split in _draw_dyn_building)
func _second(mb: MB, ring: PackedVector2Array, top: float, fh: float, sec: Dictionary, fam: String, tint: Color, year: int, bbl: String) -> void:
	var f2 := str(sec.get("facade", ""))
	if not style_info.has(f2):
		f2 = f2.split("#")[0]
	if not style_info.has(f2) or f2 == fam:
		return
	var at := str(sec.get("at", "corners"))
	var r := _ccw(ring)
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		var L := p.distance_to(q)
		if L < 6.0:
			continue
		var t := (q - p) / L
		var n := Vector2(t.y, -t.x)
		var parts := []
		if at == "corners":
			parts = [[0.0, minf(L * 0.25, 6.0)], [L - minf(L * 0.25, 6.0), L]]
		elif at == "middle":
			parts = [[L * 0.33, L * 0.67]]
		else:   # stripes: alternate pairs of ~3 m bays
			var s := 0.0
			var on := false
			while s < L - 0.5:
				if on: parts.append([s, minf(L, s + 6.0)])
				s += 6.0
				on = not on
		for pr in parts:
			var a: Vector2 = p + t * float(pr[0])
			var b: Vector2 = p + t * float(pr[1])
			var slab := PackedVector2Array([a, b, b + n * 0.3, a + n * 0.3])
			_volume(mb, _ccw(slab), fh, top, f2, tint, false, false, true, G_NONE, year)


# A JOB GOES UP AS THE BUILDING THAT WAS DESIGNED (dynItems.ts: the design and the form's tiers on
# a player's job): the family the player picked, and the tier a height stands in
func _design_fam(it: Dictionary, fam: String) -> String:
	# (the style saved beside a whole design is for a game without the library)
	if mason.on() and it.get("mason") is Dictionary and str(it.mason.get("key", "")) != "": return fam
	var d: Dictionary = it.get("design", {}) if it.get("design") is Dictionary else {}
	var pick := str(d.get("facade", ""))
	if pick=="":
		pick=FAC.PRODUCTS.get(it.get("product",""),"")
		if pick!="":
			var rule: Array = FAC.FIT[pick]
			if it.get("cls") not in rule[6] or int(it.get("floors",1))>rule[3]: pick=""
	if pick.get_slice("#",0) in WORKS and str(it.get("cls",""))!="industrial":
		return fam
	if pick != "":
		if style_info.has(pick):
			return pick
		if style_info.has(pick.split("#")[0]):
			return pick.split("#")[0]
	return fam


# An L or Y wing can be listed after the tower. Match the desk's tie break.
func _highest_tier(tiers: Array) -> int:
	var highest := tiers.size()-1
	for i in tiers.size():
		if tiers[i][2] > tiers[highest][2]+0.01: highest=i
	return highest


func _tiers_of(it: Dictionary) -> Array:
	var out := []
	if it.get("tiers") is Array:
		for t in it["tiers"]:
			var r := _ccw(_pts(t["ring"]))
			if r.size() >= 3:
				out.append([r, float(t["base"]), float(t["top"])])
	return out


func _ring_at(tiers: Array, y: float, ring: PackedVector2Array) -> PackedVector2Array:
	for t in tiers:
		if y >= float(t[1]) - 0.01 and y < float(t[2]) - 0.01:
			return t[0]
	return tiers[tiers.size() - 1][0] if not tiers.is_empty() and y >= float(tiers[tiers.size() - 1][1]) else ring


# every plate at this height: a lot with several buildings has one for each
func _rings_at(tiers: Array, y: float, ring: PackedVector2Array) -> Array:
	var out := []
	for t in tiers:
		if y < float(t[1]) - 0.01 or y >= float(t[2]) - 0.01: continue
		var c := _centroid(t[0])
		if not out.any(func(r): return Geometry2D.is_point_in_polygon(c, r)): out.append(t[0])
	return out if not out.is_empty() else [_ring_at(tiers, y, ring)]


# the middle of a ring, or of its largest part where the middle is a court
static func _within(r: PackedVector2Array) -> Vector2:
	var c := _centroid(r)
	if Geometry2D.is_point_in_polygon(c, r): return c
	var tri := Geometry2D.triangulate_polygon(r)
	var most := 0.0
	for k in range(0, tri.size() - 2, 3):
		var a := absf((r[tri[k + 1]] - r[tri[k]]).cross(r[tri[k + 2]] - r[tri[k]]))
		if a > most:
			most = a; c = (r[tri[k]] + r[tri[k + 1]] + r[tri[k + 2]]) / 3.0
	return c


# payload points [[x, y], ...] as a ring (payload metres: x east, y north)
func _pts(a: Array) -> PackedVector2Array:
	var r := PackedVector2Array()
	for q in a:
		r.append(Vector2(float(q[0]), float(q[1])))
	return r


# THE CROWN THE PLAYER NAMED (BuildingDesign.crown; the Build desk offers each from a floor count,
# RealCity crownFits), drawn with the city's own crown kit: stepped tiers, a spire or a mast on
# the top tier, a glazed lantern, a mansard, gothic pinnacles, a helipad's ring on the roof.
# User choices are explicit and independent of the generated skyline lottery.
# Keep half-extents and height caps in sync with the desk's Blender preview.
const DESK_CROWNS := {
	"breuerSummit": ["BreuerSummit",Vector2(20,8)],
	"offsetPlant": ["OffsetPlant",Vector2(12,5.5)],
	"highPlant": ["HighPlant",Vector2(20,10)],
	"wafflePenthouse": ["WafflePenthouse",Vector2(20,10)],
	"harborCrown": ["HarborCrown",Vector2(10,10)],
	"avenueLantern": ["AvenueLantern",Vector2(8,3.5)],
	"skylineCrown": ["SkylineCrown",Vector2(10,10)],
	"skylineLantern": ["SkylineLantern",Vector2(10,10)],
}
const DESK_DECKS := {"membrane":0,"gravel":1,"tar":2,"green":3,"pavers":4}

func _desk_crown(crown: String, ring: PackedVector2Array, top: float, finish := Color.WHITE) -> void:
	var spec: Array = DESK_CROWNS[crown]
	var half_span: Vector2 = spec[1]
	var plate := _ccw(ring)
	var center := _centroid(plate)
	var edge := Vector2.ZERO
	for i in plate.size():
		var e := plate[(i+1)%plate.size()]-plate[i]
		if e.length_squared()>edge.length_squared(): edge=e
	var axis := edge.normalized()
	var factor := 1.0
	for i in plate.size():
		var e := plate[(i+1)%plate.size()]-plate[i]
		if e.length_squared()<0.00000001: continue
		var n := Vector2(e.y,-e.x).normalized()
		var reach := half_span.x*absf(axis.dot(n))+half_span.y*absf(axis.cross(n))
		factor=minf(factor,((plate[i]-center).dot(n)-0.6)/reach)
	# For a concave roof the average corner may be over empty space.
	# Search for a clear circle on a wing, with the same grid as the desk.
	if factor<=0.0:
		var bounds := Rect2(plate[0],Vector2.ZERO)
		for p in plate: bounds=bounds.expand(p)
		var best := 0.6
		for y in 11:
			for x in 11:
				var point := bounds.position+bounds.size*Vector2(x+0.5,y+0.5)/11.0
				if not Geometry2D.is_point_in_polygon(point,plate): continue
				var radius := INF
				for i in plate.size():
					var q := Geometry2D.get_closest_point_to_segment(point,plate[i],plate[(i+1)%plate.size()])
					radius=minf(radius,point.distance_to(q))
				if radius>best+0.001:
					best=radius
					center=point
		if best<=0.6: return
		factor=minf(1.0,(best-0.6)/half_span.length())
	_load_finish_meshes()
	if not finish_meshes.has(spec[0]): return
	var mesh: Mesh = finish_meshes[spec[0]]
	factor=minf(factor,top*0.28/mesh.get_aabb().size.y)
	_finish(spec[0],g3(center.x,center.y,top),axis*factor,1.0,factor,finish)


func _named_crown(mb: MB, crown: String, ring: PackedVector2Array, top: float, fam: String, tint: Color, year: int) -> void:
	var si: Dictionary = style_info.get(fam, {})
	if crown in DESK_CROWNS:
		# Modulate the Blender materials per instance. Keep highlights on the
		# metalwork even for carbon glass and deep bronze colourways.
		var wall: Color = si.pal[0]
		var finish := Color.WHITE.lerp(wall,0.68).linear_to_srgb()
		_desk_crown(crown,ring,top,finish)
		return
	var fh: float = si.get("fh", 3.5)
	var trim: Color = mb.desk_trim if mb.desk_trim.a>0 else si.get("trim", _lin("d8d2c4"))
	var metal := _lin(["b8a26a", "9aa0a4", "c8b48a"][int(tint.b * 3.0) % 3])   # gilt, stainless, bronze
	var side := sqrt(_area(ring))
	var c := _centroid(ring)
	var mid := Geometry2D.is_point_in_polygon(c, ring)
	match crown:
		"setback", "ziggurat":
			# two or three tiers of two floors, each set back from the one below
			var z := top
			var cur := ring
			for k in (3 if crown == "ziggurat" else 2):
				var off := Geometry2D.offset_polygon(cur, -clamp(side * 0.1, 1.6, 3.2))
				if off.is_empty() or _area(off[0]) < 60.0:
					break
				cur = _ccw(off[0])
				_volume(mb, cur, z, z + 2.0 * fh, fam, tint, false, false, true, G_NONE, year)
				z += 2.0 * fh
		"spire", "mast":
			if mid:
				if crown == "spire":
					_spire(mb, c, top, clamp(side * 0.055, 0.65, 1.55), clamp(side * 0.8, 9.0, 22.0), _lin("bbbfc1"), _lin("80878c"))
				else:
					_spire(mb, c, top, 0.6, clamp(side * 1.2, 14.0, 30.0), _lin("c8ccd0"), _lin("8a8e92"))
		"lantern":
			# a glazed box set back on the roof, lit from inside
			var off := Geometry2D.offset_polygon(ring, -clamp(side * 0.22, 2.0, 6.0))
			if not off.is_empty():
				_volume(mb, _ccw(off[0]), top, top + 1.6 * fh, fam if si.curtain else "harbor", tint, false, false, true, G_NONE, year)
		"chateau":
			_mansard(mb, ring, top, fh * 1.6, min(2.4, side * 0.14), _lin(["4a5058", "65736e"][int(tint.g * 2.0) % 2]),fam)
		"pinnacles":
			_piers(mb, ring, top - 4.0, top + 2.6, 4.2, 0.55, 0.35, trim * 1.05, metal)
		"helipad":
			# a pad on the roof: a ring of white paint round an H, on a dark deck
			if mid:
				var r0: float = clamp(side * 0.32, 5.0, 11.0)
				_box(mb, band_mat, Vector3(c.x, top, c.y), Vector2(r0 * 2.0, r0 * 2.0), 0.35)
		"slant":
			# a slanted glass top: a wedge rising toward one side
			var off := Geometry2D.offset_polygon(ring, -0.6)
			if not off.is_empty():
				_mansard(mb, _ccw(off[0]), top, fh * 2.0, side * 0.45, _lin("3a5868"))


# OPENING BUNTING (MapView: a building delivered in the last three months): strings of pennants
# in a sag along each street wall over the ground floor, red, white, blue and gold
var bunting_mat: StandardMaterial3D
func _bunting(mb: MB, ring: PackedVector2Array, gk: int, bbl: String) -> void:
	if bunting_mat == null:
		bunting_mat = StandardMaterial3D.new()
		bunting_mat.vertex_color_use_as_albedo = true
		bunting_mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		bunting_mat.roughness = 0.8
	var cols := [Color(0.75, 0.08, 0.07), Color(0.92, 0.92, 0.9), Color(0.08, 0.2, 0.55), Color(0.9, 0.68, 0.1)]
	var r := _ccw(ring)
	var y := 4.2
	for i in r.size():
		var p: Vector2 = r[i]
		var q: Vector2 = r[(i + 1) % r.size()]
		var L := p.distance_to(q)
		if L < 5.0:
			continue
		var t := (q - p) / L
		var n := Vector2(t.y, -t.x)   # outward on a counter-clockwise ring
		var a := p + n * 0.35
		var n3 := Vector3(n.x, 0, -n.y)
		var k := int(L / 0.55)
		for j in k:
			var u0 := float(j) / k
			var u1 := (float(j) + 0.8) / k
			var s0 := 0.55 * 4.0 * u0 * (1.0 - u0)   # the string sags 0.55 m at its middle
			var s1 := 0.55 * 4.0 * u1 * (1.0 - u1)
			var A := g3(a.x + t.x * L * u0, a.y + t.y * L * u0, y - s0)
			var B := g3(a.x + t.x * L * u1, a.y + t.y * L * u1, y - s1)
			var um := (u0 + u1) * 0.5
			var C := g3(a.x + t.x * L * um, a.y + t.y * L * um, y - 0.55 * 4.0 * um * (1.0 - um) - 0.32)
			mb.tri(bunting_mat, A, B, C, n3, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, Vector2.ZERO, cols[(j + i) % cols.size()])


# ------------------------------------------------------------------ job sites (step 5: life; the buildings step's since 2026-12-15)
# A site reads as a site: plywood hoarding on the lot line and dirt inside it; the
# concrete frame rising floor by floor with the job's progress (slabs, columns, the
# core a floor ahead, formwork on top); the facade closing in three floors behind;
# scaffold and debris netting up the face. Its crane, crew and machines: sites.gd.

var site_mats: Dictionary = {}
var curb_cells: Dictionary = {}     # Vector2i (40 m) -> [[a, b]]
var sites := preload("res://sites.gd").new()
const SITE_PAINT := [Color(0.13, 0.27, 0.42), Color(0.1, 0.3, 0.2), Color(0.45, 0.1, 0.08), Color(0.16, 0.16, 0.17), Color(0.8, 0.8, 0.76), Color(0.75, 0.55, 0.1)]


# the cranes, trucks, site kit and site materials: with the town, or the first job drawn stops a frame for 30 to 40 ms
func _load_sites() -> void:
	if curb_cells.is_empty():
		for line in P["lines"].get("curb", []):
			for i in line.size() - 1:
				var a := Vector2(line[i][0], line[i][1]); var b := Vector2(line[i + 1][0], line[i + 1][1])
				var key := Vector2i(floori((a.x + b.x) * 0.5 / 40.0), floori((a.y + b.y) * 0.5 / 40.0))
				if not curb_cells.has(key):
					curb_cells[key] = []
				curb_cells[key].append([a, b])
	if not sites.parts.is_empty():
		return
	sites.begin()
	_load_finish_meshes()
	for key in ["scaffold", "slab", "column", "form", "dirt", "pit", "shed", "steel", "deck"]:
		_site_mat(key)
	for i in 6:
		_site_mat("hoard%d" % i)


func _site_mat(key: String) -> Material:
	if site_mats.has(key):
		return site_mats[key]
	var m: Material
	if key.begins_with("hoard"):
		var sm := ShaderMaterial.new()
		sm.shader = load("res://site.gdshader")
		sm.set_shader_parameter("kind", 0)
		sm.set_shader_parameter("paint", SITE_PAINT[int(key.substr(5))])
		m = sm
	elif key == "scaffold":
		var sm := ShaderMaterial.new()
		sm.shader = load("res://site.gdshader")
		sm.set_shader_parameter("kind", 1)
		m = sm
	elif key == "slab":
		m = _std("concrete_wall_008", 3.0, Color(0.82, 0.81, 0.78))
	elif key == "column":
		m = _std("concrete_wall_008", 2.0, Color(0.92, 0.91, 0.88))
	elif key == "form":
		m = _flat(Color(0.62, 0.45, 0.24), 0.85)
	elif key == "dirt":
		m = _flat(Color(0.36, 0.29, 0.22), 1.0)
	elif key == "pit":
		var sm := ShaderMaterial.new()
		sm.shader = load("res://site.gdshader")
		sm.set_shader_parameter("kind", 2)
		m = sm
	elif key == "shed":
		m = _flat(Color(0.05, 0.16, 0.09), 0.7, 0.2)   # sidewalk sheds are painted hunter green
	elif key == "steel":
		m = _flat(Color(0.42, 0.12, 0.06), 0.6, 0.3)    # red-oxide primer on the steel frame
	elif key == "deck":
		var sm := ShaderMaterial.new()
		sm.shader = load("res://site.gdshader")
		sm.set_shader_parameter("kind", 3)
		m = sm
	site_mats[key] = m
	return m


# FACADE WORK on a standing building: scaffold and debris netting up the street faces and a green
# sidewalk shed over the pavement (New York's facade inspections, Local Law 11, keep thousands up
# at any time). A dyn item with {reno: true} says so (_dyn_building); a payload building without
# one is under facade work if it is pre-war masonry and its seed says so: about one in 80.
func _renovating(b: Dictionary, fam: String) -> bool:
	var bbl := str(b["bbl"])
	if bbl == "" or str(b["deco"]) != "" or finishes.has(bbl):
		return false
	var k: int = style_info.get(fam, {}).get("kind", -1)
	return int(b["year"]) < 1940 and k in [FAC.K_BRICK, FAC.K_STONE, FAC.K_CASTIRON, FAC.K_ROMAN, FAC.K_TERRA] \
		and float(b["height"]) > 9.0 and _h(bbl + "reno") < 1.0 / 80.0

func _reno_scaffold(mb: MB, ring: PackedVector2Array, top: float, bbl: String) -> void:
	ring = _ccw(ring)
	var N := ring.size()
	var hs := _h(bbl + "site")
	var street := []
	for i in N:
		var p := ring[i]; var q := ring[(i + 1) % N]
		street.append(p.distance_to(q) > 2.0 and _cover(p, q, 0.0) <= 0.0)
	var shed := _site_mat("shed")
	for i in N:
		if not street[i]:
			continue
		var p := ring[i]; var q := ring[(i + 1) % N]
		var L := p.distance_to(q)
		var t := (q - p) / L
		var n := Vector2(t.y, -t.x)
		var a := p + n * 1.1; var b2 := q + n * 1.1
		# the scaffold face, netted from the shed roof to near the top
		var uv := [Vector2(0, 3.2), Vector2(L, 3.2), Vector2(L, top + 1.0), Vector2(0, top + 1.0)]
		mb.quad(_site_mat("scaffold"), g3(a.x, a.y, 3.2), g3(b2.x, b2.y, 3.2), g3(b2.x, b2.y, top + 1.0), g3(a.x, a.y, top + 1.0), Vector3(n.x, 0, -n.y), uv, Vector2(hs, 3.2 + (top - 3.2) * 0.8))
		# the sidewalk shed: a deck 3 m up, 2.6 m out, on posts at the kerb side every 2.4 m
		var o0 := p + n * 2.6; var o1 := q + n * 2.6
		_bar3(mb, shed, g3(p.x + n.x * 1.3, p.y + n.y * 1.3, 3.05), g3(q.x + n.x * 1.3, q.y + n.y * 1.3, 3.05), Vector2(2.6, 0.3))
		_bar3(mb, shed, g3(o0.x, o0.y, 3.35), g3(o1.x, o1.y, 3.35), Vector2(0.08, 0.6))   # the parapet board
		var k := maxi(1, int(L / 2.4))
		for j in k + 1:
			var v := o0.lerp(o1, float(j) / k) - n * 0.1
			_box(mb, shed, Vector3(v.x, 0.0, v.y), Vector2(0.15, 0.15), 2.9)


# the same round a whole building from rules (mason.gd), as high as its street walls
func _reno_whole(mb: MB, b: Dictionary, bbl: String) -> void:
	if not finishes.get(bbl, {}).get("scaffold", false): return
	var walls: Array = mason.tiers(b, mason.height(b))
	if walls.is_empty(): return
	cover_skip = bbl                     # (its lot's old volumes are no neighbours)
	_reno_scaffold(mb, walls[0][0], float(walls[0][2]), bbl)
	cover_skip = ""


# a beam from a to b (Godot space), size.x wide and size.y deep, its four long faces
func _bar3(mb: MB, mat, a: Vector3, b: Vector3, size: Vector2) -> void:
	var ax := (b - a).normalized()
	var u := ax.cross(Vector3.UP).normalized() * size.x * 0.5
	var v := Vector3.UP * size.y * 0.5
	for sd in [[u, v], [v, -u], [-u, -v], [-v, u]]:
		var e0: Vector3 = sd[0] + sd[1]
		var e1: Vector3 = sd[0] - sd[1]
		mb.quad(mat, a + e1, b + e1, b + e0, a + e0, (sd[0] as Vector3).normalized())


# a flat-topped prism on a ring, y0 to y1 (edges and the top)
func _prism(mb: MB, mat, ring: PackedVector2Array, y0: float, y1: float, top := true, uv2 := Vector2.ZERO) -> void:
	for i in ring.size():
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var e := q - p
		var L := e.length()
		if L < 0.05:
			continue
		var n := Vector3(e.y, 0, e.x) / L
		mb.quad(mat, g3(p.x, p.y, y0), g3(q.x, q.y, y0), g3(q.x, q.y, y1), g3(p.x, p.y, y1), n,
			[Vector2(0, y0), Vector2(L, y0), Vector2(L, y1), Vector2(0, y1)], uv2)
	if top:
		var tri := Geometry2D.triangulate_polygon(ring)
		for k in range(0, tri.size() - 2, 3):
			var a := ring[tri[k]]; var b := ring[tri[k + 1]]; var c := ring[tri[k + 2]]
			mb.tri(mat, g3(a.x, a.y, y1), g3(b.x, b.y, y1), g3(c.x, c.y, y1), Vector3.UP)


# Slabs follow structural erection. The envelope can never outrun the
# deck. Short jobs also get an enclosure phase before fit-out.
static func _site_levels(progress: float, floors: int, steel: bool) -> Vector3i:
	var frame := floori(floors*clampf((progress-0.14)/0.60,0,1)+0.0001)
	var lag := mini(2,floors-1) if steel else 0
	var deck := maxi(0,frame-roundi(lag*clampf((0.84-progress)/0.1,0,1)))
	var catchup := roundi(floors*clampf((progress-0.74)/0.20,0,1))
	var skin := mini(deck,maxi(frame-mini(3,ceili(floors*0.4)),catchup))
	return Vector3i(frame,deck,skin)


# Where the look of a site turns beside its floors (_job_site, sites.gd): the hole closed, the first columns, topped out, the deck
# cleared, the flag down, the crane gone, the crew and the net, the hoist, the shed, the last of the kerb.
const SITE_TURNS := [0.1, 0.14, 0.74, 0.8, 0.86, 0.9, 0.92, 0.94, 0.95, 0.97]

# What a site looks like now: a month that changes none of this needs no new drawing.
static func _site_look(it: Dictionary) -> Array:
	var p := clampf(float(it.get("prog", 0.0)), 0.0, 1.0)
	var floors := maxi(1, int(it.get("floors", 1)))
	return [_site_levels(p, floors, str(it.cls) == "office" or floors > 12), minf(p, 0.08), SITE_TURNS.bsearch(p, false)]


static func _same_look(was, now: Dictionary) -> bool:
	if not _apart(was) or not _apart(now): return false
	var so_far: Dictionary = was.duplicate()
	so_far["prog"] = now.get("prog")
	return so_far == now and _site_look(was) == _site_look(now)


func _job_site(mb: MB, it: Dictionary, lot: PackedVector2Array, ring: PackedVector2Array, h: float) -> void:
	var bbl := str(it["bbl"])
	var hs := _h(bbl + "site")
	var prog: float = sites.drawn(bbl, clamp(float(it.get("prog", 0.0)), 0.0, 1.0))
	var stopped := bool(it.get("stopped", false))
	var floors: int = max(1, int(it.get("floors", roundi(h / FLOOR_M))))
	ring = _ccw(ring)
	var year := int(it.get("year",2000))
	var cls := str(it["cls"])
	var fam := _design_fam(it,_family(cls,year,floors,0,bbl,"",h))
	var own := mason.built(it, ring, fam)      # a whole building from rules goes up as itself
	if own.is_empty(): fam = mason.wall(fam)
	else: ring = _ccw(mason._ring(own))
	# hoarding just inside the lot line, and the dug-over ground inside it
	var lo := Geometry2D.offset_polygon(_ccw(lot), -0.1)      # (a building that fills its lot stands 0.15 m in)
	var lr: PackedVector2Array = _ccw(lo[0]) if lo.size() > 0 else _ccw(lot)
	_prism(mb, _site_mat("hoard%d" % (int(hs * 6.0) % 6)), lr, 0.0, 2.45, false, Vector2(hs, 0))
	_prism(mb, _site_mat("dirt"), lr, 0.0, KERB_H + 0.03, true)
	var c := _centroid(ring)
	var up := h*clampf((prog-0.14)/0.60,0,1)
	_site_shed(mb, lr, prog)
	if _rest_at > 0: await _rest()
	# an office or a tower of more than 12 floors goes up in steel: red-oxide columns and beams
	# erected two floors ahead of the metal deck (the deck is concreted behind the ironworkers);
	# anything else is a concrete frame, a slab at every floor and formwork on the one being poured
	var steel := str(it["cls"]) == "office" or floors > 12
	var tiers := _tiers_of(it)
	if not own.is_empty(): tiers = mason.floors_of(bbl, h)
	var spans := tiers if not tiers.is_empty() else [[ring, 0.0, INF]]
	var high: PackedVector2Array = ring
	for t in tiers:
		if float(t[2]) >= h - 0.5: high = _ccw(t[0])
	var job := {"lot": lr, "plate": high, "foot": ring, "h": h, "top": 0.0, "deck": KERB_H + 0.24, "floors": floors, "prog": prog,
		"stopped": stopped, "steel": steel, "skin": 0, "seed": _h(bbl + "jib"), "square": 0.0}
	if floors > sites.TRUCK_FLOORS and prog >= 0.1 and prog < 0.9:
		job.mast_at = sites.mast_place(bbl, lr, high, 9.0 if steel else 6.0)
		if not job.mast_at.is_empty(): job.square = job.mast_at.out.angle()
	if prog < 0.1:
		# the hole: the foundations' excavation, dug down to two basements and shored, a ramp to
		# its floor; drawn as a lid over the lot that traces the pit below it (site.gdshader kind 2)
		var ax := Vector2.RIGHT
		var lg := 0.0
		for i in ring.size():
			var e := ring[(i + 1) % ring.size()] - ring[i]
			if e.length() > lg:
				lg = e.length(); ax = e / lg
		var ay := Vector2(ax.y, -ax.x)
		var mn := Vector2(INF, INF); var mx := -mn
		for v in lr:
			var lv := Vector2((v - c).dot(ax), (v - c).dot(ay))
			mn = mn.min(lv); mx = mx.max(lv)
		var hsz := (mx - mn) * 0.5 - Vector2(1.5, 1.5)
		var cc := c + ax * (mx.x + mn.x) * 0.5 + ay * (mx.y + mn.y) * 0.5
		if hsz.x > 3.0 and hsz.y > 3.0:
			var depth: float = 2.0 * FLOOR_M * clampf(prog / 0.08, 0.15, 1.0)
			# (the digger on the ramp's head, facing down it, sunk to the ramp's height there: site.gdshader)
			var dp := cc - ax * (hsz.x - 2.6) + ay * (hsz.y - 2.0)
			job.pit = true
			job.deck = -1.0
			job.digger = [g3(dp.x, dp.y, KERB_H + 0.05 - 2.6 / 6.0), ax.angle()]
			var y := KERB_H + 0.05
			var cs := [cc - ax * hsz.x - ay * hsz.y, cc + ax * hsz.x - ay * hsz.y, cc + ax * hsz.x + ay * hsz.y, cc - ax * hsz.x + ay * hsz.y]
			var uvs := [Vector2(-hsz.x, -hsz.y), Vector2(hsz.x, -hsz.y), Vector2(hsz.x, hsz.y), Vector2(-hsz.x, hsz.y)]
			var ang := fposmod(atan2(-ax.y, ax.x) / TAU, 1.0)
			mb.quad(_site_mat("pit"), g3(cs[0].x, cs[0].y, y), g3(cs[1].x, cs[1].y, y), g3(cs[2].x, cs[2].y, y), g3(cs[3].x, cs[3].y, y), Vector3.UP,
				uvs, Vector2(hsz.x, hsz.y), Color(depth / 20.0, hs, ang, 1.0))
	if prog>=0.1 and prog<0.14:
		_prism(mb,_site_mat("slab"),ring,KERB_H,KERB_H+0.24)
		for i in ring.size():
			var a := ring[i]
			var b := ring[(i+1)%ring.size()]
			var n := maxi(1,ceili(a.distance_to(b)/6.0))
			for j in n:
				var foot := a.lerp(b,(j+0.5)/n)
				foot+=(b-a).normalized().orthogonal()*-0.6
				if not Geometry2D.is_point_in_polygon(foot,ring): continue
				_box(mb,_site_mat("column"),Vector3(foot.x,KERB_H+0.24,foot.y),Vector2(1,1),0.42)
				_box(mb,_site_mat("steel"),Vector3(foot.x,KERB_H+0.66,foot.y),Vector2(0.16,0.16),0.73)
	if prog < 0.14:
		kits[bbl] = job
		return
	# the newest floor by itself where it comes down into place before the player (sites.gd lower)
	var fresh := mb
	if sites.newest(bbl) and not stopped:
		fresh = MB.new()
		sites.lifted[bbl] = fresh
	var levels := _site_levels(prog,floors,steel)
	var n_up := levels.x
	var deck_to := levels.y
	var clad := minf(h,levels.z*FLOOR_M)
	if _capture_field and deck_to>0:
		for tier in (tiers if not tiers.is_empty() else [[ring,0.0,h]]):
			var deck_top := minf(tier[2],deck_to*FLOOR_M)
			if deck_top>tier[1]: _field_plates.append([tier[0],deck_top])
	for f in n_up + 1:
		var y := f * FLOOR_M
		if y > up + 0.01:
			break
		if _rest_at > 0: await _rest()
		if f > 0 and y < clad - 0.1: continue      # (behind its walls: a frame drawn there came through the windows)
		# each floor on its own tier's plate (the design's steps), else the footprint
		for fr: PackedVector2Array in (_rings_at(tiers, y - 0.05, ring) if not tiers.is_empty() and f > 0 else [ring]):
			if steel and f > 0:
				if f <= deck_to:
					for plate in _bay(job, fr): _prism(mb, _site_mat("deck"), plate, y - 0.15, y + 0.02)
				for i in fr.size():   # the perimeter beams, every floor erected
					var p := fr[i]; var q := fr[(i + 1) % fr.size()]
					var d := (_centroid(fr) - (p + q) * 0.5).normalized() * 0.35
					_bar3(fresh if f == n_up else mb, _site_mat("steel"), g3(p.x + d.x, p.y + d.y, y - 0.25), g3(q.x + d.x, q.y + d.y, y - 0.25), Vector2(0.25, 0.45))
			else:
				for plate in _bay(job, fr) if f > 0 else [fr]: _prism(fresh if f == n_up and f > 0 else mb, _site_mat("form" if f == n_up and f > 0 and f<floors and not stopped else "slab"), plate, max(y - 0.3, KERB_H), y + 0.05 if f > 0 else KERB_H + 0.12)
	var top_y := n_up * FLOOR_M
	# columns round the edge (concrete every ~6 m with starter bars above the top slab; steel every
	# ~9 m, spliced a storey up)
	var col_h := top_y + (1.2 if not stopped else 0.0)
	var col_top := minf(h,top_y + (FLOOR_M if not stopped else 0.0) if steel else col_h)
	# the columns stand on each tier's own edge, from its foot to the frame's top (a single tier,
	# the footprint, without a design)
	for t in spans:
		var tr: PackedVector2Array = t[0]
		var z0: float = maxf(t[1], clad - 0.5)
		var z1: float = minf(float(t[2]), col_top)
		if z1 - z0 < 0.5:
			continue
		var tc := _centroid(tr)
		for i in tr.size():
			if _rest_at > 0: await _rest()
			var p := tr[i]; var q := tr[(i + 1) % tr.size()]
			var L := p.distance_to(q)
			var k := maxi(1, int(round(L / (9.0 if steel else 6.0))))
			for j in k:
				var v := p.lerp(q, float(j) / k)
				var d := (tc - v).normalized() * 0.45
				var thick := Vector2(0.4, 0.4) if steel else Vector2(0.5, 0.5)
				var paint := _site_mat("steel" if steel else "column")
				var part := clampf(z1 - FLOOR_M, z0, z1) if fresh != mb and z1 >= col_top - 0.01 else z1      # (the newest storey of it comes down)
				if part - z0 > 0.05: _box(mb, paint, Vector3(v.x + d.x, z0, v.y + d.y), thick, part - z0)
				if z1 - part > 0.05: _box(fresh, paint, Vector3(v.x + d.x, part, v.y + d.y), thick, z1 - part)
	# the core runs a floor ahead of the slabs, square to its building: one for each that stands on the lot
	var core_h: float = min(h, top_y + FLOOR_M) if not stopped else top_y
	var core := 0.0
	for t in spans:
		if float(t[1]) > 0.5: continue
		var foot: PackedVector2Array = t[0]
		var side := clampf(sqrt(_area(foot)) * 0.22, 3.0, 9.0)
		var at := _within(foot)
		var along := Vector2.ZERO
		for i in foot.size():
			var e := foot[(i + 1) % foot.size()] - foot[i]
			if e.length_squared() > along.length_squared(): along = e
		along = along.normalized() * side * 0.5
		var over := 0.0        # (no higher than what stands on it: a low wing's core stops at its roof)
		for u in spans:
			if Geometry2D.is_point_in_polygon(_centroid(u[0]), foot): over = maxf(over, float(u[2]))
		_prism(mb, _site_mat("column"), _ccw(PackedVector2Array([at - along - along.orthogonal(), at + along - along.orthogonal(), at + along + along.orthogonal(), at - along + along.orthogonal()])),
			0.0, minf(core_h, over) if over > 0.5 else core_h)
		if side > core:
			core = side; c = at
	if not own.is_empty() and clad > 0.5: whole.append(mason.rising(own, clad, h))
	var gk := _ground_kind(cls,floors,year,bbl)
	if it.get("shops",false): gk=G_SHOP|(G_SHOP<<4)
	elif fam.get_slice("#",0) in WORKS: gk=G_LOADING|(G_LOADING<<4)
	elif cls=="office": gk=G_LOBBY|(G_LOBBY<<4)
	for tier in spans:
		if _rest_at > 0: await _rest()
		var start: float = tier[1]
		var end := minf(tier[2],clad)
		if end-start>0.5 and own.is_empty():
			await _volume(mb,tier[0],start,end,fam,_tint(bbl),false,false,false,gk if start<0.5 else G_NONE,year,bbl)
		# Scaffold follows the active edge of each setback, leaving finished
		# levels visible below and no empty cage above a lower wing.
		var s0 := maxf(start,clad-FLOOR_M)
		var s1 := minf(tier[2],top_y+1.1)
		if prog<0.92 and top_y>0 and s1-s0>0.5 and clad<tier[2]:
			var net_to := lerpf(s0,s1,0.75 if stopped else 0.55)
			for outline in Geometry2D.offset_polygon(tier[0],1.1):
				_prism(mb,_site_mat("scaffold"),_ccw(outline),s0,s1,false,Vector2(hs,net_to))
	job.top = minf(top_y, h)
	job.deck = minf((deck_to if steel else n_up) * FLOOR_M, h) + 0.02
	job.skin = levels.z
	job.core = [c, core]
	# concrete is placed from a boom on the deck, turned away from the crane, where the floor has room for it
	if not steel and floors > 3 and n_up > 0 and n_up < floors and _area(high) > 260.0:
		var by: Vector2 = c + (c - job.mast_at.at).normalized() * (core * 0.5 + 2.2) if not job.get("mast_at", {}).is_empty() else c + Vector2(core * 0.5 + 2.2, 0)
		if sites._inside(by, high, 2.0): job.placer = [by, (by - c).angle(), clampf(sqrt(_area(high)) / 26.0, 0.6, 1.0)]
	kits[bbl] = job


# a floor less the bay its tower crane stands in
func _bay(job: Dictionary, ring: PackedVector2Array) -> Array:
	var m: Dictionary = job.get("mast_at", {})
	if m.is_empty(): return [ring]
	if job.get("bay_of") != ring:
		job.bay_of = ring
		job.plates = sites.opened(ring, m.at, m.out, m.half)
	return job.plates


# The sidewalk shed along the lot's street sides, from the first steel to the fit-out: a deck 3 m up on posts, painted board
# to the street, as far out as the pavement goes.
func _site_shed(mb: MB, lot: PackedVector2Array, prog: float) -> void:
	if prog < 0.1 or prog >= 0.95: return
	var shed := _site_mat("shed")
	for i in lot.size():
		var p := lot[i]; var q := lot[(i + 1) % lot.size()]
		var L := p.distance_to(q)
		if L < 4.0: continue
		var t := (q - p) / L
		var n := Vector2(t.y, -t.x)
		var k: Dictionary = sites._kerb_by((p + q) * 0.5)
		if k.is_empty() or k.far > 9.0 or (k.at - (p + q) * 0.5).normalized().dot(n) < 0.8: continue
		var w := minf(2.6, k.far - 0.7)
		if w < 1.3: continue
		var a := p + n * (0.3 + w * 0.5); var b := q + n * (0.3 + w * 0.5)
		_bar3(mb, shed, g3(a.x, a.y, 3.05), g3(b.x, b.y, 3.05), Vector2(w, 0.22))
		var o0 := p + n * (0.3 + w); var o1 := q + n * (0.3 + w)
		_bar3(mb, shed, g3(o0.x, o0.y, 3.5), g3(o1.x, o1.y, 3.5), Vector2(0.08, 1.0))
		var posts := maxi(1, int(L / 2.6))
		for j in posts + 1:
			var v := o0.lerp(o1, float(j) / posts) - n * 0.12
			_box(mb, shed, Vector3(v.x, 0.0, v.y), Vector2(0.14, 0.14), 2.95)


static func _area(r: PackedVector2Array) -> float:
	var a := 0.0
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		a += p.x * q.y - q.x * p.y
	return absf(a) * 0.5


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
	# kit.gdshader declares tint as source_color. Supply display-space
	# cedar once, before the staves multiply it by their baked colour.
	var timber := _kit(Color.html("9a8269"), 0.9)
	timber.set_shader_parameter("vcol", true)
	var condenser := _kit(Color.WHITE,0.58,0.29)
	condenser.set_shader_parameter("vcol",true)
	var stoop := _kit(Color(0.78, 0.74, 0.66), 0.75)
	stoop.set_shader_parameter("photo_tint", PhotoLook.plain_stone(Color(0.78, 0.74, 0.66)))
	return {
		"condenser": condenser,
		"timber": timber,
		"steel": _kit(Color(0.09, 0.09, 0.1), 0.55, 0.6),
		"brick": _kit(Color(0.95, 0.85, 0.8), 0.8, 0.0, "red_brick_03", 2.5),
		"coping": _kit(Color(0.85, 0.83, 0.78), 0.8, 0.0, "concrete_wall_008", 2.0),
		"door": _kit(Color(0.12, 0.17, 0.14), 0.6, 0.3),
		"metal": _kit(Color(0.62, 0.63, 0.63), 0.42, 0.55),
		"louvre": _kit(Color(0.28, 0.29, 0.3), 0.6, 0.4),
		"fan": _kit(Color(0.03, 0.03, 0.035), 0.7),
		"roofing": _kit(Color(0.2, 0.2, 0.21), 0.9),
		"pot": _kit(_lin("8a4a2c"), 0.8),
		"slab": _kit(Color(0.78, 0.78, 0.76), 0.8, 0.0, "concrete_wall_008", 2.0),   # balcony slabs: the slab's own concrete
		"glass": _kit(Color(0.08, 0.1, 0.12), 0.08, 0.3),
		"stoop": stoop,   # dressed limestone, like the door surrounds (untextured: the concrete photo turned it tan)
		"balslab": _kit(Color(0.72, 0.72, 0.7), 0.7),   # balcony slabs: painted, edge and soffit alike
		"fascia": _kit(Color("3a3835"), 0.35, 0.6),   # dark bronze-grey metal
		"railglass": _railglass(),   # balustrade glass: see-through, glossy, a little green
		"foliage": _kit(Color(0.05, 0.12, 0.035), 0.9),
		"chair": _kit(Color(0.12, 0.12, 0.13), 0.6, 0.2),
	}


func _railglass() -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.45, 0.55, 0.55, 0.28)
	m.roughness = 0.04
	m.metallic = 0.3
	m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	m.cull_mode = BaseMaterial3D.CULL_DISABLED
	return m


# A kit material: kit.gdshader (a flat colour or a world-triplanar texture, and snow on top).
var _kit_shader: Shader
func _kit(col: Color, rough: float, metal := 0.0, tex := "", scale_m := 2.0) -> ShaderMaterial:
	if _kit_shader == null:
		_kit_shader = load("res://kit.gdshader")
	var m := ShaderMaterial.new()
	m.shader = _kit_shader
	m.set_shader_parameter("tint", col)
	m.set_shader_parameter("rough", rough)
	m.set_shader_parameter("metal", metal)
	if tex != "":
		var t := _tex(tex)
		m.set_shader_parameter("textured", true)
		m.set_shader_parameter("diff", t["diff"])
		m.set_shader_parameter("arm", t["arm"])
		m.set_shader_parameter("scale_m", scale_m)
		m.set_shader_parameter("photo_tint", PhotoLook.stone(tex, col))
	return m


# The glTF's own surface materials, held: letting them free at the end of _proc_props made the
# RenderingServer sync with the render thread on the spot (kitload 900 ms instead of 120, and the
# whole WORLD build 0.6 s longer, measured 2026-12-15). They are a dozen small materials.
var _kit_keep: Array = []
func _proc_props() -> void:
	var mats := _kit_materials()
	for kind in ["intake_house", "monitor_stair", "air_bank", "tank", "bulkhead", "shed_stair", "vented_stair", "daylight_stair", "machine_room", "rtu", "twin_cooler", "cooling_tower", "ridge_light", "vents", "fire_escape", "fire_escape_low", "canopy", "chimney", "hatch", "steps", "balcony", "balcony_glass", "bal_plant", "bal_chairs", "bal_bike", "entry_garden", "deck_planter", "deck_umbrella", "deck_pergola"]:
		var src := _load_prop("res://kit/%s.glb" % kind)
		# one mesh per surface, no material baked in; the shared material goes on the MultiMesh
		# instance (part[2], material_override). Setting a surface material on the imported mesh
		# instead compiled its pipelines on the spot: ~0.7 s a part on llvmpipe in the lit city.
		var parts := []
		for part in src:
			var mesh: Mesh = part[0]
			for s in mesh.get_surface_count():
				var old := mesh.surface_get_material(s)
				_kit_keep.append(old)
				var nm := old.resource_name if old else ""
				var one := ArrayMesh.new()
				one.resource_name = kind + "_" + nm   # names the part in the --shot-tris report
				one.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, mesh.surface_get_arrays(s))
				parts.append([one, part[1], mats.get(nm, old)])
		if not parts.is_empty():
			prop_meshes[kind] = parts
			if kind in ["machine_room","bulkhead"]:
				for suffix in ["_zinc","_precast"]:
					var skin = mats.metal if suffix=="_zinc" else mats.slab
					var clad := []
					for piece in parts:
						clad.append([piece[0],piece[1],skin] if piece[2]==mats.brick else piece)
					prop_meshes[kind+suffix] = clad
	if not prop_meshes.has("tank"):
		push_warning("rooftop kit missing: run blender/build_kit.py")


var props_baked := false
const PROP_NEAR := 260.0        # metres to a 150 m cell's centre: detailed props whole inside (so whole to >= 150 m), simplified beyond
const PROP_DETAILED := 1500     # triangles: a part above this gets a simplified far copy
var near_props_w: Array = []    # the detailed props' near copies (their range is PROP_NEAR, not the tier's)
var _far_cache := {}

const PROP_LIGHT := 1500         # triangles: a part this light is batched over PROP_SUPER x PROP_SUPER cells
const PROP_SUPER := 4
const THIN := ["balcony_steel", "fire_escape_steel", "fire_escape_low_steel"]
const THIN_END := 600.0          # metres: thin steel (rails, fire escapes) is not drawn past this

func _tris(m: Mesh) -> int:
	if m == null:
		return 0
	# Read counts from mesh metadata. Fetching the arrays unpacked every
	# normal, UV and vertex again for every street cell sharing this asset.
	var t := 0
	for si in m.get_surface_count():
		if m is ArrayMesh:
			var indices := (m as ArrayMesh).surface_get_array_index_len(si)
			t += (indices if indices > 0 else (m as ArrayMesh).surface_get_array_len(si)) / 3
		else:
			var a := m.surface_get_arrays(si)
			t += (a[Mesh.ARRAY_INDEX].size() if a[Mesh.ARRAY_INDEX] != null else a[Mesh.ARRAY_VERTEX].size()) / 3
	return t


# From afar a heavy part is drawn in the same squares as the light ones: the street lamps were 600 of a skyline's 10,600 draw
# calls, three materials a cell. Past streets.gd CAR_GROUP_M to a square's middle one MultiMesh draws the far copy of all its
# cells; nearer, each cell draws its own (streets.gd _group_far has how, and the switch).
func _group_far(kind: String, by_part: Dictionary) -> void:
	for part in by_part:
		var groups := {}
		for cell: String in by_part[part]:
			var g := Vector2i((Vector2(int(cell.get_slice(",", 0)), int(cell.get_slice(",", 1))) / PROP_SUPER).floor())
			if not groups.has(g): groups[g] = []
			groups[g].append(cell)
		for g in groups:
			var cells: Array = groups[g]
			if cells.size() < 2: continue
			var c := Vector3.ZERO
			var n := 0
			for cell in cells:
				for x in prop_xf[kind][cell]: c += x.origin
				n += prop_xf[kind][cell].size()
			c /= n
			var one: MultiMeshInstance3D = by_part[part][cells[0]]
			var mm := MultiMesh.new()
			mm.transform_format = MultiMesh.TRANSFORM_3D
			mm.mesh = one.multimesh.mesh
			mm.instance_count = n
			var o := 0
			for cell in cells:
				var xs: Array = prop_xf[kind][cell]
				var own: Array = prop_own.get(kind, {}).get(cell, [])
				for i in xs.size():
					var gone: bool = i < own.size() and own[i] != "" and dyn.has(own[i])
					mm.set_instance_transform(o + i, Transform3D(xs[i].basis.scaled(Vector3.ZERO) if gone else xs[i].basis, xs[i].origin - c) * part[1])
				prop_mmis[kind + "|" + cell].append([mm, c, part[1], o])
				o += xs.size()
			_join(mm)
			var mmi := MultiMeshInstance3D.new()
			mmi.multimesh = mm
			mmi.position = c
			mmi.material_override = one.material_override
			mmi.layers = Layers.SMALL
			mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(mmi)
			streets.stand_for(mmi, cells.map(func(cell): return by_part[part][cell]), streets.CAR_GROUP_M)      # (from 900 m the wider squares drew more lamps out of the picture than the calls were worth)


# one MultiMesh of a light part for every PROP_SUPER x PROP_SUPER cells; each cell's instances sit at an
# offset in it, recorded in prop_mmis (the 4th field) so a demolished lot's props still hide
func _props_merged(kind: String, part: Array) -> void:
	var groups := {}
	for cell in prop_xf[kind]:
		var ij: PackedStringArray = cell.split(",")
		var g := Vector2i(floori(int(ij[0]) / float(PROP_SUPER)), floori(int(ij[1]) / float(PROP_SUPER)))
		if not groups.has(g):
			groups[g] = []
		groups[g].append(cell)
	for g in groups:
		await breathe("prop " + kind)
		var cells: Array = groups[g]
		var n := 0
		var c := Vector3.ZERO
		for cell in cells:
			for x in prop_xf[kind][cell]:
				c += x.origin
				n += 1
		if n == 0:
			continue
		c /= n
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.mesh = part[0]
		mm.instance_count = n
		var o := 0
		for cell in cells:
			var xs: Array = prop_xf[kind][cell]
			var own: Array = prop_own.get(kind, {}).get(cell, [])
			for i in xs.size():
				var x: Transform3D = xs[i]
				var gone: bool = i < own.size() and own[i] != "" and dyn.has(own[i])
				mm.set_instance_transform(o + i, Transform3D(x.basis.scaled(Vector3.ZERO) if gone else x.basis, x.origin - c) * part[1])
			var pk: String = kind + "|" + cell
			if not prop_mmis.has(pk):
				prop_mmis[pk] = []
			prop_mmis[pk].append([mm, c, part[1], o])
			o += xs.size()
		_join(mm)
		var mmi := MultiMeshInstance3D.new()
		mmi.multimesh = mm
		mmi.position = c
		if part.size() > 2 and part[2] != null:
			mmi.material_override = part[2]
		# balcony rails and fire escapes are bars a few cm thick: from the air they were 3.4M of the
		# 11M triangles in view (balcony steel 552 triangles x ~5,000, drawn out to 3 km), yet past
		# THIN_END a bar is far under a pixel. The range is to the group's centre: use the actual 3D bounds, including height, not a whole supercell.
		if part[0].resource_name in THIN:
			# Narrow bars against an already voxelized wall are below the 40 cm
			# SDFGI voxel. Keep their direct lighting and actual sun shadows.
			mmi.gi_mode = GeometryInstance3D.GI_MODE_DISABLED
			mmi.set_meta("end_cap", THIN_END + mm.get_aabb().size.length() * 0.5)
			mmi.visibility_range_end = mmi.get_meta("end_cap")
		mmi.layers = Layers.SMALL
		add_child(mmi)
		props.append(mmi)


const NEAR_BUDGET := 4800       # triangles: a street piece denser than this is simplified even up close
var _near_cache := {}

func _near_prop(m: Mesh) -> Mesh:
	if m == null:
		return null
	if _near_cache.has(m):
		return _near_cache[m]
	if _tris(m) <= NEAR_BUDGET:
		_near_cache[m] = m
		return m
	var out: Mesh = _slim(m, NEAR_BUDGET)
	if out == null:
		var sz := m.get_aabb().size
		out = preload("res://flow.gd").far_mesh(m, maxf(maxf(sz.x, sz.y), sz.z) / 80.0)
	_near_cache[m] = out
	return out


# The same mesh in about `budget` triangles, by the engine's own simplifier: it keeps the outline, the texture and the shading, where
# merging corners on a grid left a hydrant 10,000 triangles and dented. null where that finds nothing much lighter.
static func _slim(m: Mesh, budget: int) -> Mesh:
	var all := 0
	var each := range(m.get_surface_count()).map(func(i): return _indexed(m.surface_get_arrays(i)))
	for arr in each: all += arr[Mesh.ARRAY_INDEX].size() / 3
	if all == 0: return null
	var out := ArrayMesh.new()
	var got := 0
	for i in m.get_surface_count():
		var arr: Array = each[i]
		var im := ImporterMesh.new()
		im.add_surface(Mesh.PRIMITIVE_TRIANGLES, arr)
		im.generate_lods(60.0, 25.0, [])
		var want := budget * float(arr[Mesh.ARRAY_INDEX].size()) / all
		var best: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
		for l in im.get_surface_lod_count(0):      # (each about half of the one before)
			if best.size() <= want: break
			best = im.get_surface_lod_indices(0, l)
		arr[Mesh.ARRAY_INDEX] = best
		got += best.size() / 3
		out.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arr)
		out.surface_set_material(i, m.surface_get_material(i))
	return out if got < all * 0.7 and got < budget * 2 else null


# triangles written out corner by corner (life_meshes.gd's cars) as corners and an index of them: the simplifier needs to know what meets
static func _indexed(arr: Array) -> Array:
	if arr[Mesh.ARRAY_INDEX] != null and not arr[Mesh.ARRAY_INDEX].is_empty(): return arr
	var v: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
	var n: PackedVector3Array = arr[Mesh.ARRAY_NORMAL]
	var c: PackedColorArray = arr[Mesh.ARRAY_COLOR] if arr[Mesh.ARRAY_COLOR] != null else PackedColorArray()
	var at := {}
	var ix := PackedInt32Array()
	var from := PackedInt32Array()
	for i in v.size():
		var k := [Vector3i((v[i] * 1000.0).round()), Vector3i((n[i] * 8.0).round()), c[i].to_rgba32() if not c.is_empty() else 0]
		if not at.has(k):
			at[k] = from.size()
			from.append(i)
		ix.append(at[k])
	var out := []
	out.resize(Mesh.ARRAY_MAX)
	for a in [Mesh.ARRAY_VERTEX, Mesh.ARRAY_NORMAL, Mesh.ARRAY_COLOR, Mesh.ARRAY_TEX_UV]:
		if arr[a] == null: continue
		var to = arr[a].slice(0, from.size())
		for i in from.size(): to[i] = arr[a][from[i]]
		out[a] = to
	out[Mesh.ARRAY_INDEX] = ix
	return out


# (what a piece is drawn as past PROP_NEAR)
func _far_prop(m: Mesh) -> Mesh:
	if m == null:
		return null
	if _far_cache.has(m):
		return _far_cache[m]
	var t := _tris(m)
	var out: Mesh = null
	if t > PROP_DETAILED:
		var sz := m.get_aabb().size
		out = preload("res://flow.gd").far_mesh(m, maxf(maxf(sz.x, sz.y), sz.z) / 30.0)
	_far_cache[m] = out
	return out

func _load_props() -> void:
	_proc_props()
	await breathe("kit")
	prop_meshes["lamp"] = _load_prop("res://props/street_lamp_01/street_lamp_01.gltf")
	await breathe("lamps")
	prop_meshes["lamp_tall"] = _load_prop("res://props/street_kit/lamp_tall.glb")
	prop_meshes["ac"] = _load_prop("res://props/exterior_aircon_unit/exterior_aircon_unit.gltf")
	await breathe("lamps")
	_lamp_tall = not prop_meshes["lamp_tall"].is_empty()


var _lamp_tall := false
func _plan_lamps() -> void:
	# the payload's trees (parks, squares) are placed by streets.gd with the game-weight kit tree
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
		var tall_n := 0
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
				# --- streets (step 3): no lamp in front of a door or a stoop, or under a sidewalk shed
				if streets == null or not (streets.near_door(q) or streets.in_shed(q, 0.6)):
					if streets != null and _lamp_tall and streets.tall_lamp(q, t):
						# (twice as high, so every other one does)
						tall_n += 1
						if tall_n % 2 == 1: _add_prop("lamp_tall", g3(q.x, q.y, KERB_H), atan2(side.x, side.y))
					else:
						if streets != null and streets.plan.thin_at(q): tall_n += 1      # (half as many between open lots)
						if tall_n % 2 == 0: _add_prop("lamp", g3(q.x, q.y, KERB_H), atan2(side.x, side.y) + PI)
				s += 24.0
			acc = s - L


func _build_props() -> void:
	props_baked = true
	for kind in prop_xf:
		var parts: Array = prop_meshes.get(kind, [])
		# a light part (a few dozen triangles: rooftop vents, small kit pieces) is drawn a MultiMesh per
		# PROP_SUPER x PROP_SUPER cells, not per cell: each MultiMesh is a draw call, and the overview drew
		# ~1,000 MultiMeshes of a 12-triangle part. Culling by the larger square costs nothing at that size.
		var heavy: Array = []
		for part in parts:
			if _tris(part[0]) > PROP_LIGHT:
				heavy.append(part)
			else:
				await _props_merged(kind, part)
		await breathe("prop " + kind)
		var far_cells := {}         # (a heavy part's place in the list) -> {cell: its far copy}
		for cell in prop_xf[kind]:
			var xs: Array = prop_xf[kind][cell]
			var c := Vector3.ZERO
			for x in xs: c += x.origin
			c /= xs.size()
			for part in heavy:
				var mm := MultiMesh.new()
				mm.transform_format = MultiMesh.TRANSFORM_3D
				mm.mesh = _near_prop(part[0])   # a lamp post is ~30,000 triangles: simplified to the budget
				mm.instance_count = xs.size()
				var own: Array = prop_own.get(kind, {}).get(cell, [])
				for i in xs.size():
					var x: Transform3D = xs[i]
					var gone: bool = i < own.size() and own[i] != "" and dyn.has(own[i])
					mm.set_instance_transform(i, Transform3D(x.basis.scaled(Vector3.ZERO) if gone else x.basis, x.origin - c) * part[1])
				_join(mm)
				var mmi := MultiMeshInstance3D.new()
				mmi.multimesh = mm
				mmi.position = c
				if part.size() > 2 and part[2] != null:
					mmi.material_override = part[2]   # the kit's shared material (_proc_props)
				mmi.layers = Layers.SMALL
				add_child(mmi)
				var pk: String = kind + "|" + cell
				if not prop_mmis.has(pk):
					prop_mmis[pk] = []
				prop_mmis[pk].append([mm, c, part[1]])
				# a detailed part (the lamp post is thousands of triangles, drawn out to 3 km: 87 million
				# triangles in the scene) is drawn whole only near; past PROP_NEAR a simplified copy
				# (flow.gd far_mesh) without a shadow. Both MultiMeshes are kept in step (prop_mmis).
				var far: Mesh = _far_prop(part[0])
				if far == null:
					props.append(mmi)
					continue
				mmi.visibility_range_end = PROP_NEAR
				near_props_w.append(mmi)
				var fmm: MultiMesh = mm.duplicate()
				fmm.mesh = far
				var fmi := MultiMeshInstance3D.new()
				fmi.multimesh = fmm
				fmi.layers = Layers.SMALL
				fmi.position = c
				fmi.material_override = mmi.material_override
				fmi.visibility_range_begin = PROP_NEAR
				fmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
				streets._spare_light(mmi, true)
				add_child(fmi)
				props.append(fmi)
				prop_mmis[pk].append([fmm, c, part[1]])
				if not far_cells.has(part): far_cells[part] = {}
				far_cells[part][cell] = fmi
			await breathe("prop " + kind)
		if not far_cells.is_empty(): _group_far(kind, far_cells)
	if reflection_field and reflection_field.ground_texture:
		var crowns := reflection_field.canopy_image(streets.xf)
		var texture := ImageTexture.create_from_image(crowns)
		for mat in [wall_mat] + wall_mats.values():
			mat.set_shader_parameter("city_canopy",texture)
			mat.set_shader_parameter("has_city_canopy",true)


# A camera inside a building sees its cornices and parapets from within as bars across the
# picture (walls cull from inside): three agents' shots were spoiled that way. Returns the eye
# moved 1 m clear of any building it stands in (below that building's top), with a warning.
func eye_outside(eye: Vector3, fwd := Vector3.ZERO) -> Vector3:
	var pt := Vector2(eye.x, -eye.z)
	var dir := Vector2(fwd.x, -fwd.z).normalized()
	for _pass in 3:
		var hit := false
		for b in P.get("buildings", []):
			if not b.has("r2") or eye.y > float(b["height"]) or eye.y < float(b["base"]):
				continue
			var r: PackedVector2Array = b["r2"]
			if not Geometry2D.is_point_in_polygon(pt, r):
				continue
			# out the way the camera looks (it meant to see what is ahead), else the nearest edge
			var to := pt
			if dir != Vector2.ZERO:
				var k := 0.0
				while k < 80.0 and Geometry2D.is_point_in_polygon(to, r):
					k += 0.5
					to = pt + dir * k
				to += dir * 1.0
			if dir == Vector2.ZERO or Geometry2D.is_point_in_polygon(to, r):
				var best := INF
				for i in r.size():
					var q := Geometry2D.get_closest_point_to_segment(pt, r[i], r[(i + 1) % r.size()])
					if q.distance_to(pt) < best:
						best = q.distance_to(pt); to = q + (q - pt).normalized()
			print("SHOT WARNING: camera inside ", b["bbl"], " at ", pt, ", moved to ", to, " (1 m outside)")
			pt = to
			hit = true
			break
		if not hit:
			break
	# nor inside or under anything low built along the street: an awning, a canopy, a kit part
	# (a stoop, a dumpster, a lamp's head), within 0.3 m of its footprint and below 6 m
	for _pass in 3:
		var moved := false
		for bx in _eye_boxes_near(pt, eye.y):
			var fp: PackedVector2Array = bx[0]
			var grown := Geometry2D.offset_polygon(fp, 0.3)
			if grown.is_empty() or not Geometry2D.is_point_in_polygon(pt, grown[0]):
				continue
			var best := INF
			var to := pt
			var ring: PackedVector2Array = grown[0]
			for i in ring.size():
				var q := Geometry2D.get_closest_point_to_segment(pt, ring[i], ring[(i + 1) % ring.size()])
				if q.distance_to(pt) < best:
					best = q.distance_to(pt); to = q + (q - pt).normalized() * 0.5
			print("SHOT WARNING: camera inside or under ", bx[3], " at ", pt, ", moved to ", to)
			pt = to
			moved = true
			break
		if not moved:
			break
	# nor under a sidewalk shed (streets.gd builds them): step out sideways to the nearest clear spot
	if streets != null and streets.has_method("in_shed") and eye.y < 6.0 and streets.in_shed(pt, 0.3):
		var found := false
		for k in range(1, 13):
			for a in 8:
				var q := pt + Vector2.from_angle(a * PI / 4.0) * (k * 0.5)
				if streets.in_shed(q, 0.3):
					continue
				var inb := false
				for b in P.get("buildings", []):
					if b.has("r2") and float(b["base"]) <= eye.y and eye.y <= float(b["height"]) and Geometry2D.is_point_in_polygon(q, b["r2"]):
						inb = true
						break
				if not inb:
					print("SHOT WARNING: camera under a sidewalk shed at ", pt, ", moved to ", q)
					pt = q
					found = true
					break
			if found:
				break
	# --- streets (step 3): nor from inside a parked car
	if streets != null and streets.has_method("eye_clear_of_cars"):
		pt = streets.eye_clear_of_cars(pt, eye.y)
	return Vector3(pt.x, eye.y, -pt.y)


# the low boxes near pt the eye could be in or under: awnings (eye_boxes) and the kit's props
# (each instance's mesh bounds, placed), only those whose top is below 6 m and above the eye - 0.3
func _eye_boxes_near(pt: Vector2, ey: float) -> Array:
	var out := []
	for boxes in cell_boxes.values():
		for bx in boxes:
			var fp: PackedVector2Array = bx[0]
			if fp[0].distance_to(pt) < 25.0 and ey < float(bx[2]) + 0.3 and ey > float(bx[1]) - 3.0:
				out.append([fp, bx[1], bx[2], "a frontage"])
	var at := Vector3(pt.x, ey, -pt.y)
	for kind in prop_xf:
		var parts: Array = prop_meshes.get(kind, [])
		for dx in [-1, 0, 1]:
			for dz in [-1, 0, 1]:
				var cell := "%d,%d" % [floori(at.x / PROP_CELL) + dx, floori(at.z / PROP_CELL) + dz]
				var own: Array = prop_own.get(kind, {}).get(cell, [])
				var xs: Array = prop_xf[kind].get(cell, [])
				for i in xs.size():
					var x: Transform3D = xs[i]
					if x.origin.distance_to(at) > 8.0 or (i < own.size() and own[i] != "" and dyn.has(own[i])):
						continue
					for part in parts:
						var bb: AABB = (x * part[1]) * (part[0] as Mesh).get_aabb()
						if bb.end.y > 6.0 or ey > bb.end.y + 0.3:
							continue
						var fp := PackedVector2Array([Vector2(bb.position.x, -bb.position.z), Vector2(bb.end.x, -bb.position.z), Vector2(bb.end.x, -bb.end.z), Vector2(bb.position.x, -bb.end.z)])
						out.append([fp, bb.position.y, bb.end.y, "kit %s" % kind])
	return out


# ------------------------------------------------------------------ entry points

# THE TOWN GOES UP A SLICE A FRAME while the start screen shows (shell.gd _raise_city): a pause falls only between two
# pieces of work, so it is the same town, and the window answers all the while. `slice_ms` 0 builds it in one call, as
# the tools and pictures do.
var slice_ms := 0.0
var slice_from := 0
var idle_us := 0               # the time it was not building: the frames between the slices
var worst := [0.0, ""]         # the longest slice, ms, and what was being built when it ended
var at := "ground"             # what is going up: ground, streets, buildings, last
var raised := [0, 1]           # how much of it, of how much (a part of one that cannot be counted)
var before_cells := Callable() # called just before the buildings: what the game already knows of them (the shell's)

func going_up(what: String, of: int) -> void:
	at = what
	raised = [0, maxi(1, of)]

func breathe(what: String) -> void:
	if slice_ms <= 0.0 or not at_home(): return
	var now := Time.get_ticks_usec()
	var ms := (now - slice_from) / 1000.0
	if ms < slice_ms: return
	if ms > worst[0]: worst = [ms, what]
	await get_tree().process_frame
	slice_from = Time.get_ticks_usec()
	idle_us += slice_from - now


# WHAT MAY LEAVE THE MAIN THREAD. A town going up behind the start screen has up to two threads beside it: one for the streets
# (streets.gd) and one for the buildings (_plan_lots, _draw_cells). They make lists, transforms and meshes; what loads pieces,
# asks the renderer anything or touches the scene stays here. Two threads never run the same lines for the first time together:
# Godot settles what an untyped line works on when it first runs, and a second thread there in that moment can read it half
# written and go on with nothing in its hand (flow.gd: about one start in twenty). So the work is split by kind, not dealt out by the
# piece, and tools/check-lanes.py names what two of them share: a function may be only if its lines are typed, a list only if nobody writes it.
# Built in one call (`slice_ms` 0) each runs here in its turn, and the town is the same to the byte: tools/city-hash.gd.
var _home := OS.get_thread_caller_id()
var _threads: Array[Thread] = []

# On the main thread? Nothing on another may wait for a frame: its call would end there, and the rest run on the main one with nobody waiting for it.
func at_home() -> bool:
	return OS.get_thread_caller_id() == _home

func _aside(what: Callable) -> Thread:
	if slice_ms <= 0.0:
		await what.call()
		return null
	var t := Thread.new()
	_threads.append(t)
	t.start(what)
	return t


# the frames go on while a thread is waited for, and most of each is slept: on two cores this one is needed by the thread
const NAP_MS := 6

func _next_frame() -> void:
	if slice_ms <= 0.0: return
	OS.delay_msec(NAP_MS)
	var now := Time.get_ticks_usec()
	var ms := (now - slice_from) / 1000.0
	if ms > worst[0]: worst = [ms, at]
	await get_tree().process_frame
	slice_from = Time.get_ticks_usec()


func _back(t: Thread) -> void:
	if t == null: return
	while t.is_alive(): await _next_frame()
	t.wait_to_finish()
	_threads.erase(t)


func _exit_tree() -> void:
	for t in _threads: t.wait_to_finish()
	_threads.clear()
	if streets and not streets.is_inside_tree(): streets.free()


# microseconds spent building so far, and the milliseconds since an earlier reading
func _clock() -> int:
	return Time.get_ticks_usec() - idle_us

func _since(t: int) -> int:
	return (_clock() - t) / 1000


# The generator stands a square's hall in the middle of the square, also where that is a pond (the Great City's three market
# houses stood in the water of its green). Such a hall goes ashore: as one, as near as it has dry lawn all round, off the walks.
static func _ashore(town: Dictionary) -> void:
	for poly in town["ground"].get("pond", []):
		var pond := _ring2(poly["r"][0])
		if pond.size() < 3: continue
		var middle := _centroid(pond)
		var reach := 0.0
		for q in pond: reach = maxf(reach, q.distance_to(middle))
		var green := PackedVector2Array()
		for g in town["ground"].get("park", []):
			if Geometry2D.is_point_in_polygon(middle, _ring2(g["r"][0])): green = _ring2(g["r"][0])
		var hall := []            # the volumes it is made of, and their corners
		var feet := PackedVector2Array()
		var wet := false
		for b in town["buildings"]:
			if str(b.get("bbl", "")) != "" or not str(b.get("deco", "")).begins_with("civic"): continue
			var ring := _ring2(b["ring"])
			if _centroid(ring).distance_to(middle) > reach + 15.0: continue
			hall.append(b)
			for i in ring.size():
				feet.append(ring[i])
				feet.append(ring[i].lerp(ring[(i + 1) % ring.size()], 0.5))
				wet = wet or Geometry2D.is_point_in_polygon(ring[i], pond)
		if not wet or green.is_empty(): continue
		var walks := []
		for l in town["lines"].get("parkpath", []):
			var w := _ring2(l)
			for i in w.size() - 1: walks.append([w[i], w[i + 1]])
		var best := Vector2.INF
		for room: float in [3.0, 0.0]:      # (beside the walks if there is the room, else across one)
			for far in range(4, 240, 4):
				for k in 32:
					var to := Vector2.from_angle(TAU * k / 32.0) * far
					if best.is_finite() or not _dry(feet, to, pond, green, walks, room): continue
					best = to
				if best.is_finite(): break
			if best.is_finite(): break
		if not best.is_finite(): continue
		for b in hall:
			var ring := _ring2(b["ring"])
			var there := []
			for q in ring: there.append([q.x + best.x, q.y + best.y])
			b["ring"] = there


static func _dry(feet: PackedVector2Array, to: Vector2, pond: PackedVector2Array, green: PackedVector2Array, walks: Array, room: float) -> bool:
	for f in feet:
		var q := f + to
		if Geometry2D.is_point_in_polygon(q, pond) or not Geometry2D.is_point_in_polygon(q, green): return false
		for i in pond.size():
			if Geometry2D.get_closest_point_to_segment(q, pond[i - 1], pond[i]).distance_to(q) < 5.0: return false
		for i in green.size():
			if Geometry2D.get_closest_point_to_segment(q, green[i - 1], green[i]).distance_to(q) < 7.0: return false
		if room > 0.0:
			for w in walks:
				if Geometry2D.get_closest_point_to_segment(q, w[0], w[1]).distance_to(q) < room: return false
	if room > 0.0:      # (no walk through the middle of a house either)
		for w in walks:
			for i in range(0, feet.size(), 8):
				if Geometry2D.segment_intersects_segment(w[0], w[1], feet[i] + to, feet[i + 4] + to) != null: return false
	return true


func build(payload: Dictionary) -> void:
	var from := Time.get_ticks_usec()
	slice_from = from
	var t0 := _clock()
	var ph := {}
	var tp := _clock()
	P = payload
	_ashore(P)
	streets = preload("res://streets.gd").new()      # (in the scene once its ground is laid: until then its thread's)
	streets.begin(self)
	var lane := await _aside(streets.index_ground)
	await _make_materials()
	mason.begin(self)
	await breathe("materials")
	streets.ground_materials()
	await breathe("materials")
	ph["materials"] = _since(tp); tp = _clock()
	raised[0] = 0.3
	await _back(lane)
	ph["index"] = _since(tp); tp = _clock()
	# the ground beside the lots' plan, and the pieces of both kits loaded meanwhile
	lane = await _aside(streets.lay_ground)
	var lots := await _aside(_plan_lots)
	await _load_props()
	await streets.load_kit()
	ph["kits"] = _since(tp); tp = _clock()
	raised[0] = 0.6
	await _back(lots)
	await _back(lane)
	ph["ground"] = _since(tp); tp = _clock()
	add_child(streets)
	streets.stand_ground()
	_start_field()
	await breathe("ground")
	# where everything on the streets stands: the doors must be known, and the shopfronts ask what stands before them
	going_up("streets", 1)
	lane = await _aside(func():
		streets.stood = mason.of
		_plan_lamps()
		await streets.place())
	await _back(lane)
	ph["street plan"] = _since(tp); tp = _clock()
	streets.edge.open()
	await breathe("edge roads")
	# the yards beside the blocks, while the streets are furnished
	if before_cells.is_valid(): before_cells.call()
	await breathe("news")
	var yards_listed := Semaphore.new()
	lane = await _aside(func():
		streets.dress_yards()
		yards_listed.post())
	var blocks := await _aside(_draw_cells.bind(_cell_jobs(), yards_listed))
	await streets._commit()
	ph["furniture"] = _since(tp); tp = _clock()
	await _stand_cells()
	await _back(lane)
	await _back(blocks)
	_bind_field()
	ph["buildings"] = _since(tp); tp = _clock()
	await streets._flush_yards()
	streets.set_process(true)
	print(streets.timing())
	ph["yards"] = _since(tp); tp = _clock()
	going_up("last", 1)
	await _build_props()
	if not dyn.is_empty(): _props_follow_dyn(dyn.keys())     # (told before the town went up: shell.gd _tell_early)
	_load_sites()
	await breathe("sites")
	ph["props"] = _since(tp); tp = _clock()
	mason.settle()
	ph["whole"] = _since(tp)
	print("WORLD built %s: %d lots, %d volumes, %d chunks, %d prop groups in %d ms %s buildings %s" % [
		P["source"]["name"], P["parcels"].size(), P["buildings"].size(), chunks.size(), props.size(), _since(t0), ph, bt])
	if slice_ms > 0.0:
		print("WORLD went up in %d ms with the frames between, longest slice %.0f ms (%s)" % [(Time.get_ticks_usec() - from) / 1000, worst[0], worst[1]])


# items: [{bbl, cls, h, floors, year, cons, prog, stopped, cov}] -- every lot the game has changed
var reflection_revision := 0

func set_dyn(items: Array, book := "") -> void:      # (book: the campaign they are of)
	sites.play_end()
	var old := dyn
	dyn = {}
	for it in items:
		dyn[str(it["bbl"])] = it
	if streets != null and is_same(streets.game, old): streets.game = dyn      # (from _streets_hear on they go by the game, also by its later months)
	mason.hand_out(book)
	_news += 1
	var touched := {}
	var moved := []
	for bbl in old:
		if not dyn.has(bbl):
			moved.append(bbl)
	for bbl in dyn:
		if not old.has(bbl):
			moved.append(bbl)
	_props_follow_dyn(moved)
	for bbl in dyn: _site_news(bbl, old.get(bbl), dyn[bbl])
	# (`touched`: piece -> why it is drawn again)
	var touch := func(key: String, why: int): touched[key] = mini(touched.get(key, why), why)
	for bbl in old:
		if not dyn.has(bbl): site_over(bbl)
		if not _apart(old[bbl]) or _apart(dyn.get(bbl)) or not dyn.has(bbl): continue
		# a finished building takes the place of its site by itself, and goes into its block when that has its turn
		if sites_up.has(bbl) and float(dyn[bbl].get("h", 0.0)) > 0.0 and not dyn[bbl].has("foldedInto"): touch.call(SITE + bbl, NEWS)
		else: site_over(bbl)
	sites.keep(dyn)
	for bbl in dyn:
		if _apart(dyn[bbl]) and (not old.has(bbl) or old[bbl] != dyn[bbl]) and not _same_look(old.get(bbl), dyn[bbl]): touch.call(SITE + bbl, NEWS)
	for bbl in old:
		if not dyn.has(bbl) or (old[bbl] != dyn[bbl] and not (_apart(old[bbl]) and _apart(dyn[bbl]))):
			touch.call(cell_of_bbl.get(bbl, ""), LATER if touched.has(SITE + bbl) and (_apart(old[bbl]) or float(old[bbl].get("h", 0.0)) <= 0.0) else NEWS)
	for bbl in dyn:
		# (a site on a lot where nothing stood changes nothing in its block)
		if not old.has(bbl) and (vols_of_bbl.has(bbl) or not _apart(dyn[bbl])):
			touch.call(cell_of_bbl.get(bbl, ""), NEWS if vols_of_bbl.has(bbl) or dyn[bbl].has("foldedInto") or float(dyn[bbl].get("h", 0.0)) > 0.0 else LATER)
	for bbl in moved: _cells_against(bbl, touched)
	if not touched.is_empty(): reflection_revision += 1
	for key in touched:
		if reflection_field and key != "": reflection_field.changed[key] = true
		_queue_cell(key, touched[key])


# A site that got on, or a lot whose building is gone, before the player's eyes (sites.gd)
func _site_news(bbl: String, was, now: Dictionary) -> void:
	if was is Dictionary and _open_site(was) and _open_site(now):
		if was != now and not _same_look(was, now):
			var floors := maxi(1, int(now.get("floors", 1)))
			sites.went_on(bbl, float(was.get("prog", 0.0)), float(now.prog), floors, str(now.cls) == "office" or floors > 12)
		else: sites.catch_up(bbl)
		return
	if now.has("foldedInto") or (float(now.get("h", 0.0)) > 0.0 and not (_open_site(now) and float(now.prog) < 0.14)): return
	if was is Dictionary:
		if not was.get("cons", false) and float(was.get("h", 0.0)) > 0.0: sites.wreck(bbl, [[_footing(was, lot_ring.get(bbl, PackedVector2Array())), 0.0, float(was.h)]])
	else: sites.wreck(bbl, vols_of_bbl.get(bbl, []).map(func(v): return [v[0], v[1], v[2]]))


# The cells with a wall against this lot: what stands there decides whether that wall is a blank party wall or has
# windows (_cover, 1.2 m out), so they are drawn again when it goes or comes back.
func _cells_against(bbl: String, into: Dictionary) -> void:
	if bidx.is_empty(): _bidx_build()
	for v in vols_of_bbl.get(bbl, []):
		var near: Rect2 = v[4].grow(1.2)
		for cx in range(floori(near.position.x / 30.0), floori(near.end.x / 30.0) + 1):
			for cy in range(floori(near.position.y / 30.0), floori(near.end.y / 30.0) + 1):
				for it in bidx.get(Vector2i(cx, cy), []):
					if not near.intersects(it[4]): continue
					var key: String = cell_of_bbl.get(it[3], _cell_key(_centroid(it[0])))
					if not into.has(key): into[key] = LATER


# CELLS REBUILT A FEW A FRAME. A month's empty shops and the player's buildings each touch many cells, and
# rebuilding them all in one frame froze the city up to 1.2 s a month (PC benchmark 2026-12-17: vacancy 1,241 ms,
# dyn 784 ms worst). They are queued and built in order, building by building, within CELL_BUDGET_MS a frame (at least one), so the city
# looks the same a few frames later, with no freeze.
const CELL_BUDGET_MS := 4.0
var cells_due: Array = []
var cells_due_set: Dictionary = {}
var cells_run := [0, 0, 0.0]   # this run of queued cells: built, frames, worst frame ms (printed when it drains)


# Why a piece is due: something in it went or came, all there is to see is there but not yet in its block, or other shops.
enum { NEWS, LATER, SHOPS }

func _queue_cell(key: String, why := NEWS) -> void:
	if _job.get("key", "") == key:
		# (half drawn from what was there before. A site is seen to its end and drawn once more, or in fast months it never stood)
		if why == SHOPS or key.begins_with(SITE): _job["again"] = why
		else: _job_drop()
	cells_later.erase(key)
	if key == "": return
	if not cells_due_set.has(key): cells_due.append(key)
	elif why >= cells_due_set[key][1]: return
	cells_due_set[key] = [_news, why]
	_due_eye = Transform3D()


# WHAT THE PLAYER SEES COMES FIRST: what is in the picture before what isn't, news before what can wait, and of that what has
# waited longest, a finished building before a site, the nearer one first. So in months faster than the town can be drawn every
# site in sight is as late as the others, by a month or two, and none is left behind.
const LATER_BY := 8                  # months: what can wait goes before news that much younger (a finished building out of its block costs draw calls)
var _news := 0                       # how often the game has told the town's news (set_dyn): what is due since when
var _due_eye := Transform3D()        # the camera `cells_due` is in order for

func _next_due(all: bool) -> String:
	var cam := get_viewport().get_camera_3d() if is_inside_tree() else null
	var eye: Transform3D = cam.global_transform if cam else Transform3D(Basis(), Vector3.ONE)
	if eye.origin.distance_to(_due_eye.origin) > 30.0 or eye.basis.z.dot(_due_eye.basis.z) < 0.97 or _due_eye == Transform3D():
		_due_eye = eye
		_put_in_order(cam)
	for key in cells_due:
		if all or not _leaving.has(key): return key      # (what stands but waits for its designs is not drawn over)
	return ""


# nothing is due and nothing waits for its designs: what is on screen is what the game told last (atmosphere.gd)
func all_stand() -> bool: return cells_due.is_empty() and _leaving.is_empty()


func _put_in_order(cam: Camera3D) -> void:
	var edges: Array = cam.get_frustum() if cam else []
	var rank := {}
	for key in cells_due:
		var site: bool = key.begins_with(SITE)
		var box := AABB()
		if site:
			var lot: PackedVector2Array = lot_ring.get(key.trim_prefix(SITE), PackedVector2Array())
			var at := _centroid(lot) if lot.size() > 2 else Vector2.ZERO
			box = AABB(Vector3(at.x - 20.0, 0.0, -at.y - 20.0), Vector3(40, float(dyn.get(key.trim_prefix(SITE), {}).get("h", 0.0)) + 10.0, 40))
		elif key.contains(","):
			var k: PackedStringArray = key.split(",")
			box = AABB(Vector3(float(k[0]) * CHUNK, 0.0, -(float(k[1]) + 1.0) * CHUNK), Vector3(CHUNK, 120.0, CHUNK))
		var out := false
		for edge: Plane in edges: out = out or edge.distance_to(box.get_support(-edge.normal)) > 0.0
		var why: int = cells_due_set[key][1]
		rank[key] = [out, why == SHOPS, cells_due_set[key][0] + (LATER_BY if why == LATER else 0), int(site and _apart(dyn.get(key.trim_prefix(SITE)))), cam.global_position.distance_to(box.get_center()) if cam else 0.0]
	for bbl in dyn:
		# a new site just before the blocks its lots are in: it is up when the old buildings go
		var lead := str(dyn[bbl].get("foldedInto", bbl))
		var of: String = cell_of_bbl.get(bbl, "")
		if rank.has(SITE + lead) and not sites_up.has(lead) and rank.has(of) and rank[of] < rank[SITE + lead]: rank[SITE + lead] = rank[of].slice(0, 3) + [-1, 0.0]
	cells_due.sort_custom(func(a, b): return rank[a] < rank[b])


# Only its shopfronts changed (a tenant, an empty unit). A month changes shops in 60 to 100 of a Great City's 386
# cells: rebuilding them all never caught up with fast months. So a cell past SHOPS_NEAR waits, however many
# months change it, until no month has for SHOPS_QUIET_MS; and one past SHOPS_M, where a shop window is a
# few pixels, until the camera comes near.
const SHOPS_NEAR := 250.0
const SHOPS_M := 700.0
const SHOPS_QUIET_MS := 1500
var cells_later := {}
var _field_due := false
var _field_painted := false
var _later_eye := Vector3.INF
var _later_reach := 0.0
var _shops_ms := -100000             # when a shop last changed

func _queue_shops(key: String) -> void:
	_shops_ms = Time.get_ticks_msec()
	_later_eye = Vector3.INF
	if key == "" or cells_due_set.has(key):
		_queue_cell(key, SHOPS)
	else:
		cells_later[key] = true


# those near enough, looked at again when the camera has moved or the months have stopped
func _near_shops() -> void:
	if cells_later.is_empty():
		return
	var cam := get_viewport().get_camera_3d()
	if cam == null:
		return
	var reach := SHOPS_M if Time.get_ticks_msec() - _shops_ms > SHOPS_QUIET_MS else SHOPS_NEAR
	if reach == _later_reach and cam.global_position.distance_to(_later_eye) < 25.0:
		return
	_later_reach = reach
	_later_eye = cam.global_position
	for key in cells_later.keys():
		if _cell_away(key, _later_eye) <= reach:
			_queue_cell(key, SHOPS)


# metres from a point to the nearest ground of a cell
func _cell_away(key: String, eye: Vector3) -> float:
	var k := key.split(",")
	var lo := Vector2(float(k[0]), float(k[1])) * CHUNK
	var p := Vector2(eye.x, -eye.z)
	return Vector3(p.x - clampf(p.x, lo.x, lo.x + CHUNK), eye.y, p.y - clampf(p.y, lo.y, lo.y + CHUNK)).length()


const LongFrames := preload("res://long_frames.gd")
const Layers := preload("res://layers.gd")

func _process(delta: float) -> void:
	var t := Time.get_ticks_usec()
	_frame_work(delta)
	LongFrames.add("changed blocks", t)


func _frame_work(_delta: float) -> void:
	_near_shops()
	var t := Time.get_ticks_usec()
	for key in _leaving.keys():
		if _leaving.has(key) and not mason.drawing(key): _cell_shows(key)
	if not cells_due.is_empty():
		# (what it took to show those comes out of the same share of the frame)
		if not LongFrames.landing("blocks"): rebuild_due_cells(true, CELL_BUDGET_MS - (Time.get_ticks_usec() - t) / 1000.0)
	elif _field_due:
		# the reflections' map of the town follows once the cells stand: painted some a frame, then sent whole
		if _field_painted:
			reflection_field.upload()
			_field_due = false
			_field_painted = false
		else:
			_field_painted = reflection_field.paint_dirty(3000)


# the cells due now, `ms` of them a frame
func settle(ms: float) -> void:
	while not cells_due.is_empty():
		rebuild_due_cells(true, ms)
		await get_tree().process_frame


func rebuild_due_cells(budgeted: bool, budget := CELL_BUDGET_MS) -> void:
	if not budgeted:
		for key in cells_later.keys():   # (pictures and checks: everything, now)
			_queue_cell(key)
	if cells_due.is_empty():
		return
	var t0 := Time.get_ticks_usec()
	while not cells_due.is_empty():
		if not cells_due_set.has(_job.get("key", "")):      # (what is in hand is seen to its end, though a new site went in front)
			_job_drop()
			var next := _next_due(not budgeted)
			if next == "": break
			_job = _job_start(next)
		var key: String = _job["key"]
		if _job_step(_job, t0 + int(budget * 1000.0) if budgeted else 0):
			var again = _job.get("again")
			_stands_now(_job)
			_job = {}
			cells_due.erase(key)
			cells_due_set.erase(key)
			cells_run[0] += 1
			if again != null: _queue_cell(key, again)
		if budgeted and (Time.get_ticks_usec() - t0) / 1000.0 >= budget:
			break
	_field_painted = false               # (a cell may have changed its part of the map again)
	cells_run[1] += 1
	cells_run[2] = maxf(cells_run[2], (Time.get_ticks_usec() - t0) / 1000.0)
	if cells_due.is_empty():
		if reflection_field:
			if budgeted: _field_due = _field_due or not reflection_field.dirty.is_empty()      # (shop windows alone change nothing in it)
			else: reflection_field.flush()
		print("CELLS rebuilt %d over %d frames, worst frame %.1f ms" % cells_run)
		cells_run = [0, 0, 0.0]
		cells_stand.emit()


# ------------------------------------------------------------------ water (step 4, light: atmosphere.gd drives it)

var water_mats: Array = []


func _water_mat(shallow: float) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://water.gdshader")
	m.set_shader_parameter("shallow", shallow)
	water_mats.append(m)
	return m


func water_materials() -> Array:
	return water_mats


# Recess alternate bays without restarting the facade texture or window grid.
# Keep corners, the lobby and the roof edge clear.
func _loggia_wall(mb: MB, ring: PackedVector2Array, p: Vector2, t: Vector2, width: float,
		base: float, top: float, cap: float, si: Dictionary, wall: Color, data: Color, finish: Color, trim: Color) -> void:
	var n := Vector2(t.y,-t.x)
	var normal := Vector3(n.x,0,-n.y)
	var tangent := Vector3(t.x,0,-t.y)
	var fh: float = si.fh
	var start := maxf(base,2.0*fh)
	var bays := floori(width/si.bay)
	var span := width/bays
	var patch := func(x0: float,x1: float,y0: float,y1: float,depth: float):
		if y1<=y0 or x1<=x0: return
		var a := p+t*x0-n*depth
		var b := p+t*x1-n*depth
		mb.wquad(wall_mat,g3(a.x,a.y,y0),g3(b.x,b.y,y0),g3(b.x,b.y,y1),g3(a.x,a.y,y1),normal,
			[Vector2(x0,y0),Vector2(x1,y0),Vector2(x1,y1),Vector2(x0,y1)],Vector2(width,top),wall,data,finish)
	patch.call(0,width,base,start,0)
	patch.call(0,width,top,cap,0)
	var cursor := 0.0
	for j in range(1,bays-1,2):
		var x0 := (j+0.08)*span
		var x1 := (j+0.92)*span
		var a := p+t*x0
		var b := p+t*x1
		if not Geometry2D.is_point_in_polygon(a-n*1.5,ring) or not Geometry2D.is_point_in_polygon(b-n*1.5,ring): continue
		patch.call(cursor,x0,start,top,0)
		patch.call(x0,x1,start,top,1.35)
		cursor = x1
		for v in [a,b]:
			var inside: Vector2 = v-n*1.35
			mb.quad(band_mat,g3(v.x,v.y,start),g3(inside.x,inside.y,start),g3(inside.x,inside.y,top),g3(v.x,v.y,top),
				tangent if v==a else -tangent,ZUV,Vector2.ZERO,trim*0.7)
		var y := start
		var left := a-n*0.14
		var right := b-n*0.14
		while y < top-0.42:
			_relief(mb,a-n*1.35,t,(x1-x0)*0.5,x1-x0,y,y+0.16,1.35,trim)
			var rail_top := minf(y+1.2,top-0.22)
			_relief(mb,left,t,(x1-x0)*0.5,x1-x0,y+0.16,rail_top,0.16,trim)
			mb.quad(band_mat,g3(left.x,left.y,y+0.16),g3(right.x,right.y,y+0.16),
				g3(right.x,right.y,rail_top),g3(left.x,left.y,rail_top),-normal,ZUV,Vector2.ZERO,trim)
			y += fh
		_relief(mb,a-n*1.35,t,(x1-x0)*0.5,x1-x0,top-0.22,top-0.04,1.35,trim)
	patch.call(cursor,width,start,top,0)
