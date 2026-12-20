# Landmark towers (step 6): the game's own signature forms, built from the parts
# the page sends in payload.landmarks (src/godot/landmarks.ts). Each part is a
# block (vol), a skin lofted through sections (loft: tapers, twists, domes,
# spires) or a small piece (inst: pinnacle, mast, fin...). The walls use the
# city's wall materials, so a landmark wears the same windows as its street.
extends Node3D

var W: Node3D            # world.gd: its MB class, wall materials and trim
var metal := {}


# The signature planner and historical saves use the earlier material vocabulary.
# Resolve at draw time so authored part keys and persisted plans stay intact.
const LEGACY := {
	"glass":"harbor", "silverglass":"facet", "blueglass":"harbor",
	"greenglass":"sculpted", "blackglass":"exchange#carbon", "bronze":"exchange",
	"deco":"artdeco", "decobrick":"artdeco#midnight", "terracotta":"bayard",
	"stone":"beaux", "buff":"brick#tan", "brownstone":"italianate",
	"romanesque":"roman", "castiron":"haughwout", "diagrid":"prism",
	"grid":"recessed", "pixel":"terraces", "precast":"waffle", "fins":"fluted",
	"rainscreen":"screen", "metalpanel":"veil#aluminum", "stackbrick":"kent",
	"modern":"madison", "ribbon":"avenue", "whitebrick":"sutton",
	"newstone":"parkstone", "industrial":"ind1", "daylight":"ind2",
	"midcentury":"avenue", "brutalist":"breuer", "fibercement":"recessed",
	"pomo":"postmodern", "moderne":"streamline", "stucco":"garden",
	"georgian":"federal", "arcade":"vault", "tudor":"queenanne",
	"timber":"terraces", "rustic":"brick", "clapboard":"garden"
}

func _fam(f: String) -> String:
	var finish := f.get_slice("@",0)
	if W.wall_mats.has(finish): return finish
	var key := finish.get_slice("#",0)
	if W.wall_mats.has(key): return key
	var mapped: String = LEGACY.get(key, W.FAC.DEFAULT_FAMILY)
	return mapped if W.wall_mats.has(mapped) else W.FAC.DEFAULT_FAMILY


func _metal(col) -> StandardMaterial3D:
	var c := Color(0.75, 0.77, 0.8)
	if col is Array and col.size() >= 3:
		c = Color(float(col[0]), float(col[1]), float(col[2]))
		if c.r > 1.0 or c.g > 1.0 or c.b > 1.0:
			c = Color(c.r / 255.0, c.g / 255.0, c.b / 255.0)
	var key := c.to_html()
	if not metal.has(key):
		var m := StandardMaterial3D.new()
		m.albedo_color = c
		m.metallic = 0.8
		m.roughness = 0.3
		metal[key] = m
	return metal[key]


static func _ring(flat: Array) -> PackedVector2Array:
	var r := PackedVector2Array()
	for i in range(0, flat.size() - 1, 2):
		r.append(Vector2(float(flat[i]), float(flat[i + 1])))
	return r


static func g3(x: float, y: float, h: float) -> Vector3:
	return Vector3(x, h, -y)


func _loft(mb, secs: Array, mat, wall: bool, cap: bool, soffit: bool) -> void:
	var rings := []
	for s in secs:
		rings.append(_ring(s["r"]))
	var top := float(secs[secs.size() - 1]["z"])
	for j in secs.size() - 1:
		var a: PackedVector2Array = rings[j]
		var b: PackedVector2Array = rings[j + 1]
		var za := float(secs[j]["z"])
		var zb := float(secs[j + 1]["z"])
		var n: int = min(a.size(), b.size())
		var c := Vector2.ZERO
		for v in a: c += v
		c /= max(1, a.size())
		for i in n:
			var i2: int = (i + 1) % n
			var p0 := g3(a[i].x, a[i].y, za); var p1 := g3(a[i2].x, a[i2].y, za)
			var q0 := g3(b[i].x, b[i].y, zb); var q1 := g3(b[i2].x, b[i2].y, zb)
			var nrm := (p1 - p0).cross(q0 - p0).normalized()
			# face outward from the section's centre
			var mid := (a[i] + a[i2]) * 0.5
			var out := Vector3(mid.x - c.x, 0, -(mid.y - c.y))
			if nrm.dot(out) < 0.0:
				nrm = -nrm
			if nrm.length() < 0.5:
				continue
			var L := a[i].distance_to(a[i2])
			mb.quad(mat, p0, p1, q1, q0, nrm, [Vector2(0, za), Vector2(L, za), Vector2(L, zb), Vector2(0, zb)],
				Vector2(L, top if wall else 0.0), Color(1, 1, 1, 0))
	if cap:
		_cap(mb, rings[rings.size() - 1], top, Vector3.UP)
	if soffit:
		_cap(mb, rings[0], float(secs[0]["z"]), Vector3.DOWN)


func _cap(mb, r: PackedVector2Array, z: float, n: Vector3) -> void:
	var tri := Geometry2D.triangulate_polygon(r)
	for k in range(0, tri.size() - 2, 3):
		var a := r[tri[k]]; var b := r[tri[k + 1]]; var c := r[tri[k + 2]]
		mb.tri(W.roof_mat, g3(a.x, a.y, z), g3(b.x, b.y, z), g3(c.x, c.y, z), n)


# a small upright piece: n-sided, radius r0 at z0 tapering to r1 at z1
func _post(mb, mat, x: float, y: float, z0: float, z1: float, r0: float, r1: float, n := 6, rot := 0.0) -> void:
	var secs := []
	for zr in [[z0, r0], [z1, max(r1, 0.02)]]:
		var flat := []
		for i in n:
			var ang := rot + TAU * i / n
			flat.append(x + cos(ang) * zr[1]); flat.append(y + sin(ang) * zr[1])
		secs.append({"r": flat, "z": zr[0]})
	_loft(mb, secs, mat, false, r1 > 0.05, false)


# a flat upright slab: t thick, d deep along the angle rot, from z0 to z1
func _blade(mb, mat, x: float, y: float, z0: float, z1: float, t: float, d: float, rot: float) -> void:
	var a := Vector2.from_angle(rot) * d * 0.5
	var b := Vector2.from_angle(rot + PI / 2) * t * 0.5
	var flat := []
	for c in [-a - b, a - b, a + b, -a + b]:
		flat.append(x + c.x); flat.append(y + c.y)
	_loft(mb, [{"r": flat, "z": z0}, {"r": flat, "z": z1}], mat, false, true, false)


func _inst(mb, p: Dictionary) -> void:
	var s := float(p.get("s", 1.0))
	var sz := float(p.get("sz", 1.0)) if p.get("sz") != null else 1.0
	var x := float(p["x"]); var y := float(p["y"]); var z := float(p["z"])
	var rot := float(p.get("rot", 0.0)) if p.get("rot") != null else 0.0
	var m = _metal(p.get("col")) if p.get("col") != null else W.trim_mat
	match str(p["kind"]):
		"pinnacle": _post(mb, m, x, y, z, z + 7.0 * s, 0.7 * s, 0.0, 4, rot + PI / 4)
		"spire": _post(mb, _metal(p.get("col")), x, y, z, z + 20.0 * s * sz, 1.2 * s, 0.0, 8, rot)
		"mast": _post(mb, _metal(p.get("col")), x, y, z, z + 28.0 * s * sz, 0.45 * s, 0.12 * s, 6, rot)
		# a crown blade, sz metres a unit of scale (signature.ts: "sz = height/scale"; RealCity's fin
		# is a 1 m box stretched by s*sz): 0.35 m thick, 0.9 m deep, set radially (rot runs along the rim)
		"fin": _blade(mb, m, x, y, z, z + (s * sz if p.get("sz") != null else 10.0 * s), 0.35 * s, 0.9 * s, rot + PI / 2)
		"crownpier": _post(mb, m, x, y, z, z + 6.0 * s, 0.9 * s, 0.7 * s, 4, rot + PI / 4)
		"column": _post(mb, m, x, y, z, z + 9.0 * s, 0.55 * s, 0.5 * s, 10, rot)
		"helipad": _post(mb, _metal([0.3, 0.3, 0.32]), x, y, z, z + 0.4, 9.0 * s, 9.0 * s, 16, rot)
		"dish": _post(mb, _metal([0.85, 0.85, 0.85]), x, y, z, z + 1.2 * s, 1.6 * s, 0.4 * s, 10, rot)
		_: _post(mb, m, x, y, z, z + 4.0 * s, 0.6 * s, 0.3 * s, 6, rot)


func build(world: Node3D, list: Array) -> void:
	W = world
	for lm in list:
		var mb = W.MB.new()
		parts_into(world, mb, lm)
		var mi := MeshInstance3D.new()
		mi.mesh = mb.commit()
		mi.name = "landmark_%s_%s" % [lm["key"], lm["bbl"]]
		add_child(mi)
	print("LANDMARKS built %d" % list.size())


# One landmark's parts into a mesh builder: the city's own (build) and a player's landmark form on a
# building the game put up later (world.gd _dyn_building, dynItems.ts signatureParts)
func parts_into(world: Node3D, mb, lm: Dictionary) -> void:
	W = world
	for p in lm["parts"]:
		match str(p["t"]):
			"vol":
				var fam := _fam(str(p.get("fam", lm["fam"])))
				W._volume(mb, _ring(p["r"]), float(p["z0"]), float(p["z1"]), fam, W._tint(str(lm["bbl"])), float(p["z0"]) < 0.5, false, bool(p.get("crown", false)))
			"loft":
				var col = p.get("col")
				var wall: bool = col == null
				var mat = W.wall_mats[_fam(str(p.get("fam", lm["fam"])))] if wall else _metal(col)
				_loft(mb, p["secs"], mat, wall, bool(p.get("cap", true)), bool(p.get("soffit", false)))
			"inst":
				_inst(mb, p)
