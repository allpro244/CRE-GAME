# Where a person can be put down (walk mode): the person icon dragged over the map, "Street view" on a lot, and the corner
# map all ask this. A street, a pavement or a park takes them where they are let go. A building or a lot puts them on
# the pavement in front of it, facing it. Water, marsh and rock take nobody. Also the mark on the ground under the icon.
extends Node3D

const CELL := 40.0
const DRY := ["land", "pier", "pavement", "sidewalk", "esplanade"]
const WET := ["stream", "pond", "marsh", "rock"]
const STEP_BACK := 2.6             # metres from the wall, where the pavement has them
const ROOM := 0.75                 # and from anything else that stands there

var city                           # shell.gd
var _polys := {}                   # kind -> cell -> [[outline, hole, ...]]
var _names := []                   # [[outline], name]: the parks
var _lots := {}                    # cell -> [bbl]
var _of = null                     # the payload these were read from
var _mark: MeshInstance3D
var _beam: MeshInstance3D


# (points here are x east, z south, as the scene has them)
func setup(c) -> void:
	city = c
	if is_same(_of, c.C) and not _polys.is_empty(): return
	_of = c.C
	_polys = {}; _lots = {}; _names = []
	var ground: Dictionary = c.C.get("ground", {})
	for kind in DRY + WET + ["park", "seawall"]:      # (the sea wall is for a driven car: car_walls.gd)
		_polys[kind] = {}
		for poly in ground.get(kind, []):
			var rings := []
			for r in poly["r"]: rings.append(_ring(r))
			_file(_polys[kind], rings[0], rings)
	for poly in ground.get("park", []):
		var ring := _ring(poly["r"][0])
		var best := ""
		var near := INF
		for l in c.C.get("labels", []):
			if l["kind"] != "park": continue
			var at := Vector2(l["at"][0], -l["at"][1])
			var d: float = 0.0 if Geometry2D.is_point_in_polygon(at, ring) else _edge(at, ring)[0]
			if d < near: near = d; best = str(l["name"])
		_names.append([ring, best if near < 60.0 else ""])
	for bbl in c.marks.rings: _file(_lots, c.marks.rings[bbl], bbl)


static func _ring(r: Array) -> PackedVector2Array:
	var out := PackedVector2Array()
	if r[0] is Array:
		for q in r: out.append(Vector2(q[0], -q[1]))
	else:
		for i in range(0, r.size(), 2): out.append(Vector2(r[i], -r[i + 1]))
	return out


func _file(cells: Dictionary, ring: PackedVector2Array, what) -> void:
	var box := Rect2(ring[0], Vector2.ZERO)
	for q in ring: box = box.expand(q)
	for cx in range(floori(box.position.x / CELL), floori(box.end.x / CELL) + 1):
		for cy in range(floori(box.position.y / CELL), floori(box.end.y / CELL) + 1):
			var k := Vector2i(cx, cy)
			if not cells.has(k): cells[k] = []
			cells[k].append(what)


func on(kind: String, q: Vector2) -> bool:
	for rings in _polys[kind].get(Vector2i(floori(q.x / CELL), floori(q.y / CELL)), []):
		if not Geometry2D.is_point_in_polygon(q, rings[0]): continue
		var hole := false
		for i in range(1, rings.size()): hole = hole or Geometry2D.is_point_in_polygon(q, rings[i])
		if not hole: return true
	return false


# solid ground, whatever stands on it
func dry(q: Vector2) -> bool:
	for k in WET: if on(k, q): return false
	for k in DRY: if on(k, q): return true
	return on("park", q)


# the nearest point of an outline: [distance, point]
static func _edge(q: Vector2, ring: PackedVector2Array) -> Array:
	var best := INF
	var at := q
	for i in ring.size():
		var c := Geometry2D.get_closest_point_to_segment(q, ring[i], ring[(i + 1) % ring.size()])
		if q.distance_to(c) < best: best = q.distance_to(c); at = c
	return [best, at]


# metres from q to the nearest wall at street level (0 inside one)
func room(q: Vector2) -> float:
	var most := 6.0
	if city.walk_grid.is_empty(): city._build_walk_grid()
	var seen := {}
	for d in [Vector2(-1, -1), Vector2(1, -1), Vector2(-1, 1), Vector2(1, 1)]:
		for i in city.walk_grid.get(Vector2i(((q + d * most) / city.WALK_CELL).floor()), []): seen[i] = true
	for i in seen:
		var x: Dictionary = city.B[i]
		if Geometry2D.is_point_in_polygon(q, x["ring"]): return 0.0
		most = minf(most, _edge(q, x["ring"])[0])
	return most


# the address nearest a place, or the park it is in
func name_at(q: Vector2) -> String:
	for p in _names:
		if p[1] != "" and Geometry2D.is_point_in_polygon(q, p[0]): return p[1]
	var best := 70.0
	var bbl := ""
	var c := Vector2i(floori(q.x / CELL), floori(q.y / CELL))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for b in _lots.get(c + Vector2i(dx, dy), []):
				var ring: PackedVector2Array = city.marks.rings[b]
				var d: float = 0.0 if Geometry2D.is_point_in_polygon(q, ring) else _edge(q, ring)[0]
				if d < best: best = d; bbl = b
	return address(bbl)


func address(bbl: String) -> String:
	return str(city.parcel_of.get(bbl, {}).get("address", ""))


# Where a person let go of at q stands: {ok, at (x, z), yaw (NAN: as the map is turned), pitch, label, bbl}.
# `bbl`: the building the pointer was on, or the lot.
func spot(q: Vector2, bbl := "") -> Dictionary:
	if bbl != "" and city.marks.rings.has(bbl): return front(bbl, q)
	if not dry(q): return {"ok": false, "at": q, "label": ""}
	if room(q) >= ROOM: return {"ok": true, "at": q, "yaw": NAN, "label": name_at(q), "bbl": ""}
	# too near a wall, or in a building with no lot of its own: the nearest pavement
	var p := _open(q, 60.0)
	return {"ok": p != Vector2.INF, "at": p if p != Vector2.INF else q, "yaw": NAN, "label": name_at(q), "bbl": ""}


# in front of a lot: on its own pavement, nearest the side the pointer was on, and square to it
func front(bbl: String, q := Vector2.INF) -> Dictionary:
	var ring: PackedVector2Array = city.marks.outlines.get(bbl, city.marks.rings[bbl])
	var best := -INF
	var at := Vector2.INF
	var face := Vector2.ZERO
	for i in ring.size():
		var a := ring[i]
		var b := ring[(i + 1) % ring.size()]
		var l := a.distance_to(b)
		if l < 2.0: continue
		var n := (b - a).orthogonal() / l
		if Geometry2D.is_point_in_polygon((a + b) * 0.5 + n * 0.3, ring): n = -n
		for f in [0.5, 0.3, 0.7, 0.12, 0.88]:
			var foot := a.lerp(b, f)
			for out in [STEP_BACK, 1.8, 3.6, 1.2, 5.0]:
				var p: Vector2 = foot + n * out
				if not on("sidewalk", p) or room(p) < ROOM: continue
				var score := minf(l, 40.0) - absf(f - 0.5) * 10.0 - absf(out - STEP_BACK) * 2.0
				if q != Vector2.INF: score -= foot.distance_to(q) * 0.6
				if score > best: best = score; at = p; face = -n
				break
	if at == Vector2.INF:        # no street of its own: the nearest pavement, looking back at it
		var mid := Vector2.ZERO
		for v in ring: mid += v / ring.size()
		at = _open(mid, 160.0)
		face = (mid - at).normalized()
	if at == Vector2.INF: return {"ok": false, "at": q, "label": address(bbl), "bbl": bbl}
	return {"ok": true, "at": at, "yaw": atan2(-face.x, -face.y), "pitch": _pitch(bbl), "label": address(bbl), "bbl": bbl}


# looking up at it as far as it is tall, so it is the building that is seen on landing and not a piece of its wall
func _pitch(bbl: String) -> float:
	var tall := 0.0
	for i in city.by_bbl.get(bbl, []): tall = maxf(tall, float(city.B[i]["y1"]))
	return clampf(atan2(tall * 0.5 - 1.6, 9.0), 0.0, 0.6)


func _open(q: Vector2, far: float) -> Vector2:
	var r := 1.0
	while r <= far:
		var n := 8 + int(r)
		for k in n:
			var p := q + Vector2.from_angle(TAU * k / n) * r
			if on("sidewalk", p) and room(p) >= ROOM and dry(p): return p
		r += 1.5
	return Vector2.INF


# THE MARK: a ring of light on the ground where the person will stand, the same size on the screen from any height
func show_mark(s: Dictionary, away: float) -> void:
	if not _mark:
		_mark = MeshInstance3D.new()
		var ring := TorusMesh.new()
		ring.inner_radius = 0.72; ring.outer_radius = 1.0; ring.rings = 48; ring.ring_segments = 6
		_mark.mesh = ring
		_beam = MeshInstance3D.new()
		var tube := CylinderMesh.new()
		tube.top_radius = 0.09; tube.bottom_radius = 0.09; tube.height = 1.0; tube.radial_segments = 8; tube.rings = 1
		_beam.mesh = tube
		for m in [_mark, _beam]:
			var mat := StandardMaterial3D.new()
			mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
			mat.albedo_color = Color(1.0, 0.76, 0.2, 1.0 if m == _mark else 0.55)
			mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
			mat.no_depth_test = true
			mat.disable_fog = true
			mat.render_priority = 20
			m.material_override = mat
			m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			add_child(m)
	var ok: bool = s.get("ok", false)
	_mark.visible = ok; _beam.visible = ok
	if not ok: return
	var size := maxf(1.1, away * 0.02)
	var p: Vector2 = s["at"]
	_mark.global_transform = Transform3D(Basis.from_scale(Vector3(size, size * 0.3, size)), Vector3(p.x, 0.25, p.y))
	var tall := size * 5.0
	_beam.global_transform = Transform3D(Basis.from_scale(Vector3(size, tall, size)), Vector3(p.x, 0.25 + tall * 0.5, p.y))


func hide_mark() -> void:
	if _mark: _mark.visible = false; _beam.visible = false
