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
		"water": _water_mat(0.0),
		"shallows": _water_mat(1.0),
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


func _family(cls: String, year: int, floors: int, tone: int, bbl: String, deco: String) -> String:
	var r := _h(bbl)
	if deco != "":
		return "stone"
	match cls:
		"office":
			if year >= 1965 and floors >= 10:
				return "teal" if r < 0.25 else ("glass" if r < 0.8 else "concrete")
			if year < 1940:
				return "stone" if r < 0.6 else "brown"
			return "concrete" if r < 0.5 else "stone"
		"industrial":
			return "dark" if r < 0.5 else "red"
		"retail":
			return ["red", "stone", "brown"][int(r * 3.0) % 3]
	# residential, hotel, mixed and the rest
	if year < 1945:
		return ["red", "brown", "dark", "red", "stone"][(tone + int(r * 5.0)) % 5]
	if year < 1980:
		return "brown" if r < 0.5 else "stone"
	if floors >= 12:
		return "glass" if r < 0.5 else "concrete"
	return "stone" if r < 0.5 else "brown"


func _tint(bbl: String) -> Color:
	var r := _h(bbl + "t")
	var k := 0.86 + 0.24 * r
	return Color(k, k * (0.97 + 0.05 * _h(bbl + "u")), k * 0.97)


# One volume: walls (the shader draws the windows), a parapet, a cornice on old masonry, the roof.
func _volume(mb: MB, ring: PackedVector2Array, base: float, top: float, fam: String, tint: Color, shop: bool, old: bool, is_roof: bool) -> void:
	ring = _ccw(ring)
	if ring.size() < 3 or top - base < 0.5:
		return
	var mat = wall_mats[fam]
	var para: float = 0.0 if fam == "glass" or fam == "teal" else (0.9 if is_roof else 0.0)
	var col := Color(tint.r, tint.g, tint.b, 1.0 if shop and base < 0.5 else 0.0)
	for i in ring.size():
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var e := q - p
		var L := e.length()
		if L < 0.05:
			continue
		var n := Vector3(e.y, 0, e.x) / L
		var y0 := base
		var y1 := top + para
		mb.quad(mat, g3(p.x, p.y, y0), g3(q.x, q.y, y0), g3(q.x, q.y, y1), g3(p.x, p.y, y1), n,
			[Vector2(0, y0), Vector2(L, y0), Vector2(L, y1), Vector2(0, y1)], Vector2(L, top), col)
	# coping on the parapet, and a cornice on pre-war masonry
	if para > 0.0:
		var bands := [[top + para - 0.12, top + para + 0.05, 0.12]]
		if old:
			bands.append([top - 0.7, top - 0.1, 0.45])
		for bd in bands:
			var off := Geometry2D.offset_polygon(ring, bd[2])
			if off.is_empty():
				continue
			var o := _ccw(off[0])
			for i in o.size():
				var p := o[i]; var q := o[(i + 1) % o.size()]
				var e := q - p
				var L := e.length()
				if L < 0.05:
					continue
				var n := Vector3(e.y, 0, e.x) / L
				mb.quad(trim_mat, g3(p.x, p.y, bd[0]), g3(q.x, q.y, bd[0]), g3(q.x, q.y, bd[1]), g3(p.x, p.y, bd[1]), n)
	var tri := Geometry2D.triangulate_polygon(ring)
	for k in range(0, tri.size() - 2, 3):
		var a := ring[tri[k]]; var b := ring[tri[k + 1]]; var c := ring[tri[k + 2]]
		mb.tri(roof_mat, g3(a.x, a.y, top), g3(b.x, b.y, top), g3(c.x, c.y, top), Vector3.UP)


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
		# a water tank on a pre-war roof of five floors or more, a bulkhead on most roofs
		if int(b["roof"]) == 1 and str(b["deco"]) == "" and not landmark_bbls.has(str(b["bbl"])):
			var c := _centroid(r)
			var top := float(b["height"])
			var bbl := str(b["bbl"])
			if Geometry2D.is_point_in_polygon(c, r):
				var off := Vector2(_h(bbl + "x") - 0.5, _h(bbl + "y") - 0.5) * 4.0
				if int(b["year"]) < 1950 and int(b["floors"]) >= 5 and _h(bbl + "w") < 0.7 and Geometry2D.is_point_in_polygon(c + off, r):
					_add_prop("tank", g3(c.x + off.x, c.y + off.y, top), _h(bbl) * TAU)
				elif int(b["floors"]) >= 4:
					_add_prop("bulkhead", g3(c.x, c.y, top), _h(bbl) * TAU)
				var n_ac := int(_h(bbl + "a") * 3.0)
				for k in n_ac:
					var o := Vector2(_h(bbl + str(k)) - 0.5, _h(bbl + str(k) + "q") - 0.5) * 8.0
					if Geometry2D.is_point_in_polygon(c + o, r):
						_add_prop("ac", g3(c.x + o.x, c.y + o.y, top), _h(bbl + str(k) + "r") * TAU)
	for key in vols_by_cell:
		_build_cell(key)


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
		_job_site(mb, it, lot, ring, h)
	else:
		var fam := _family(str(it["cls"]), int(it.get("year", 2000)), int(it.get("floors", 1)), 0, bbl, "")
		_volume(mb, ring, 0.0, h, fam, _tint(bbl), str(it["cls"]) in ["retail", "office", "mixed"], int(it.get("year", 2000)) < 1940, true)


# ------------------------------------------------------------------ job sites (step 5: life)
# A site reads as a site: plywood hoarding on the lot line and dirt inside it; the
# concrete frame rising floor by floor with the job's progress (slabs, columns, the
# core a floor ahead, formwork on top); the facade closing in three floors behind;
# scaffold and debris netting up the face; and a tower crane (made in Blender,
# blender/life_kit.py) for jobs of four floors or more that are not stopped.
# Cranes are two MultiMeshes for the whole town (mast sections, tops), refreshed
# once after any rebuild -- no node per site.

var site_mats: Dictionary = {}
var crane_at: Dictionary = {}       # bbl -> [foot (Godot), mast height, yaw]
var crane_mmi: Dictionary = {}      # "mast" / "top" -> MultiMeshInstance3D
var crane_parts: Dictionary = {}
var crane_dirty := false
const SITE_PAINT := [Color(0.13, 0.27, 0.42), Color(0.1, 0.3, 0.2), Color(0.45, 0.1, 0.08), Color(0.16, 0.16, 0.17), Color(0.8, 0.8, 0.76), Color(0.75, 0.55, 0.1)]
const MAST_M := 3.0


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
	site_mats[key] = m
	return m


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


func _job_site(mb: MB, it: Dictionary, lot: PackedVector2Array, ring: PackedVector2Array, h: float) -> void:
	var bbl := str(it["bbl"])
	var hs := _h(bbl + "site")
	var prog: float = clamp(float(it.get("prog", 0.0)), 0.0, 1.0)
	var stopped := bool(it.get("stopped", false))
	var floors: int = max(1, int(it.get("floors", roundi(h / FLOOR_M))))
	ring = _ccw(ring)
	# hoarding just inside the lot line, and the dug-over ground inside it
	var lo := Geometry2D.offset_polygon(_ccw(lot), -0.25)
	var lr: PackedVector2Array = _ccw(lo[0]) if lo.size() > 0 else _ccw(lot)
	_prism(mb, _site_mat("hoard%d" % (int(hs * 6.0) % 6)), lr, 0.0, 2.45, false, Vector2(hs, 0))
	_prism(mb, _site_mat("dirt"), lr, 0.0, KERB_H + 0.03, true)
	var area := _area(ring)
	var c := _centroid(ring)
	var core := clampf(sqrt(area) * 0.22, 3.0, 9.0)
	var up: float = h * prog
	_site_trucks(bbl, lot, prog, stopped, floors)
	if prog < 0.06 or up < 0.5:
		crane_at.erase(bbl)
		_crane_queue()
		return
	# the frame: a slab at every floor reached, formwork on the one being poured
	var n_up := int(floor(up / FLOOR_M))
	for f in n_up + 1:
		var y := f * FLOOR_M
		if y > up + 0.01:
			break
		_prism(mb, _site_mat("form" if f == n_up and f > 0 and not stopped else "slab"), ring, max(y - 0.3, KERB_H), y + 0.05 if f > 0 else KERB_H + 0.12)
	var top_y := n_up * FLOOR_M
	# columns round the edge every ~6 m, with starter bars above the top slab
	var col_h := top_y + (1.2 if not stopped else 0.0)
	for i in ring.size():
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var L := p.distance_to(q)
		var k := maxi(1, int(round(L / 6.0)))
		for j in k:
			var v := p.lerp(q, float(j) / k)
			var d := (c - v).normalized() * 0.45
			_box(mb, _site_mat("column"), Vector3(v.x + d.x, 0, v.y + d.y), Vector2(0.5, 0.5), col_h)
	# the core runs a floor ahead of the slabs
	var core_h: float = min(h, top_y + FLOOR_M) if not stopped else top_y
	_box(mb, _site_mat("column"), Vector3(c.x, 0, c.y), Vector2(core, core), core_h)
	# the facade closes in three floors behind the frame
	var clad := 0.0
	if prog > 0.3 and n_up > 3:
		clad = (n_up - 3) * FLOOR_M
		var fam := _family(str(it["cls"]), int(it.get("year", 2000)), floors, 0, bbl, "")
		_volume(mb, ring, 0.0, clad, fam, _tint(bbl), str(it["cls"]) in ["retail", "office", "mixed"], false, false)
	# scaffold and netting up the face, from the facade's edge to above the top slab
	var sc := Geometry2D.offset_polygon(ring, 1.1)
	if sc.size() > 0 and top_y > 0.0:
		var s0: float = 0.0 if floors <= 5 else max(0.0, clad - FLOOR_M)
		var s1: float = top_y + 1.1
		var net_to: float = s0 + (s1 - s0) * (0.75 if stopped else 0.55)
		_prism(mb, _site_mat("scaffold"), _ccw(sc[0]), s0, s1, false, Vector2(hs, net_to))
	# a tower crane beside the core, for jobs of four floors or more still working
	if not stopped and floors >= 4 and prog < 0.97:
		var dir := Vector2.from_angle(hs * TAU)
		var foot := c + dir * (core * 0.5 + 2.5)
		if not Geometry2D.is_point_in_polygon(foot, ring):
			foot = c
		var mast: float = max(h + 10.0, 24.0) if prog > 0.5 else max(up + 18.0, 24.0)
		crane_at[bbl] = [g3(foot.x, foot.y, 0.0), mast, _h(bbl + "jib") * TAU]
	else:
		crane_at.erase(bbl)
	_crane_queue()


# Trucks at the kerb of a working site: a concrete mixer while the frame is going up,
# a delivery truck (materials, then fit-out) for the rest of the job. Parked in the
# street's kerb lane on the frontage nearest a kerb, facing along it.
var site_parked: Dictionary = {}    # bbl -> [[part, Transform3D], ...]
var curb_cells: Dictionary = {}     # Vector2i (40 m) -> [[a, b]]


func _site_trucks(bbl: String, lot: PackedVector2Array, prog: float, stopped: bool, floors: int) -> void:
	site_parked.erase(bbl)
	if stopped or prog >= 0.97:
		return
	if curb_cells.is_empty():
		for line in P["lines"].get("curb", []):
			for i in line.size() - 1:
				var a := Vector2(line[i][0], line[i][1]); var b := Vector2(line[i + 1][0], line[i + 1][1])
				var key := Vector2i(floori((a.x + b.x) * 0.5 / 40.0), floori((a.y + b.y) * 0.5 / 40.0))
				if not curb_cells.has(key):
					curb_cells[key] = []
				curb_cells[key].append([a, b])
	# the lot edge closest to a kerb, and the kerb point in front of its middle
	var best := INF
	var at := Vector2.ZERO; var along := Vector2.RIGHT; var out := Vector2.UP
	var r := _ccw(lot)
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		var L := p.distance_to(q)
		if L < 9.0:
			continue
		var m := (p + q) * 0.5
		var k := Vector2i(floori(m.x / 40.0), floori(m.y / 40.0))
		for dx in [-1, 0, 1]:
			for dy in [-1, 0, 1]:
				for sg in curb_cells.get(k + Vector2i(dx, dy), []):
					var a: Vector2 = sg[0]; var ab: Vector2 = sg[1] - a
					var t := clampf((m - a).dot(ab) / maxf(1e-6, ab.length_squared()), 0.0, 1.0)
					var cp := a + ab * t
					var d := m.distance_to(cp)
					if d < best:
						best = d; at = cp; along = (q - p) / L; out = Vector2(along.y, -along.x)
	if best > 12.0:
		return
	# the street side of the kerb: away from the lot
	if (at - _centroid(r)).dot(out) < 0.0:
		out = -out
	var list := []
	var frame := prog < 0.6 and floors >= 2
	var parts := ["car_mixer", "car_truck"] if frame else ["car_truck"]
	var hs := _h(bbl + "trucks")
	for k in parts.size():
		var pos := at + out * 1.45 + along * (k * 9.5 - 4.5 + hs * 3.0)
		var fwd := along if hs < 0.5 else -along
		# the model faces -z: heading fwd (payload) -> Godot direction (fwd.x, 0, -fwd.y)
		var bz := -Vector3(fwd.x, 0, -fwd.y)
		var b := Basis(Vector3.UP.cross(bz), Vector3.UP, bz)
		list.append([parts[k], Transform3D(b, g3(pos.x, pos.y, 0.15))])
	site_parked[bbl] = list


func _crane_queue() -> void:
	if not crane_dirty:
		crane_dirty = true
		call_deferred("_cranes_refresh")


func _cranes_refresh() -> void:
	crane_dirty = false
	for bbl in crane_at.keys():
		var it = dyn.get(bbl)
		if it == null or not bool(it.get("cons", false)) or bool(it.get("stopped", false)):
			crane_at.erase(bbl)
	for bbl in site_parked.keys():
		var it = dyn.get(bbl)
		if it == null or not bool(it.get("cons", false)):
			site_parked.erase(bbl)
	if crane_parts.is_empty():
		crane_parts = {"mast": _load_prop("res://life/crane_mast.glb"), "top": _load_prop("res://life/crane_top.glb")}
		var cm := StandardMaterial3D.new()
		cm.vertex_color_use_as_albedo = true
		cm.roughness = 0.55
		cm.metallic = 0.25
		crane_parts["mat"] = cm
		crane_parts["car_mixer"] = _load_prop("res://life/car_mixer.glb")
		crane_parts["car_truck"] = _load_prop("res://life/car_truck.glb")
	var xs := {"mast": [], "top": [], "car_mixer": [], "car_truck": []}
	for bbl in site_parked:
		for pr in site_parked[bbl]:
			xs[pr[0]].append(pr[1])
	for bbl in crane_at:
		var a: Array = crane_at[bbl]
		var b := Basis(Vector3.UP, float(a[2]))
		var n := int(ceil(float(a[1]) / MAST_M))
		for k in n:
			xs["mast"].append(Transform3D(b, a[0] + Vector3(0, k * MAST_M, 0)))
		xs["top"].append(Transform3D(b, a[0] + Vector3(0, n * MAST_M, 0)))
	for part in ["mast", "top", "car_mixer", "car_truck"]:
		var parts: Array = crane_parts[part]
		if parts.is_empty():
			continue
		if not crane_mmi.has(part):
			var mmi := MultiMeshInstance3D.new()
			mmi.multimesh = MultiMesh.new()
			mmi.multimesh.transform_format = MultiMesh.TRANSFORM_3D
			mmi.multimesh.mesh = parts[0][0]
			mmi.material_override = crane_parts["mat"]
			mmi.visibility_range_end = 3000.0
			add_child(mmi)
			crane_mmi[part] = mmi
		var mm: MultiMesh = crane_mmi[part].multimesh
		var list: Array = xs[part]
		mm.instance_count = list.size()
		for i in list.size():
			mm.set_instance_transform(i, list[i] * parts[0][1])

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


func _proc_props() -> void:
	# simple stand-ins until the Blender kit (step 2): a timber water tank and a stair bulkhead
	var wood := _flat(Color(0.42, 0.3, 0.2), 0.85)
	var steel := _flat(Color(0.25, 0.25, 0.26), 0.6, 0.5)
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var tank := ArrayMesh.new()
	var cyl := CylinderMesh.new(); cyl.top_radius = 1.7; cyl.bottom_radius = 1.7; cyl.height = 3.2; cyl.radial_segments = 14
	var cone := CylinderMesh.new(); cone.top_radius = 0.05; cone.bottom_radius = 1.85; cone.height = 1.1; cone.radial_segments = 14
	var leg := CylinderMesh.new(); leg.top_radius = 0.12; leg.bottom_radius = 0.12; leg.height = 3.0; leg.radial_segments = 6
	st.append_from(cyl, 0, Transform3D(Basis(), Vector3(0, 4.6, 0)))
	st.append_from(cone, 0, Transform3D(Basis(), Vector3(0, 6.75, 0)))
	var a := st.commit()
	a.surface_set_material(0, wood)
	var st2 := SurfaceTool.new()
	st2.begin(Mesh.PRIMITIVE_TRIANGLES)
	for k in 4:
		var ang := k * TAU / 4.0 + 0.785
		st2.append_from(leg, 0, Transform3D(Basis(), Vector3(cos(ang) * 1.3, 1.5, sin(ang) * 1.3)))
	st2.commit(a)
	a.surface_set_material(1, steel)
	prop_meshes["tank"] = [[a, Transform3D.IDENTITY]]
	var bx := BoxMesh.new(); bx.size = Vector3(3.2, 2.8, 3.6)
	var bh := ArrayMesh.new()
	var st3 := SurfaceTool.new()
	st3.begin(Mesh.PRIMITIVE_TRIANGLES)
	st3.append_from(bx, 0, Transform3D(Basis(), Vector3(0, 1.4, 0)))
	st3.commit(bh)
	bh.surface_set_material(0, trim_mat)
	prop_meshes["bulkhead"] = [[bh, Transform3D.IDENTITY]]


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
