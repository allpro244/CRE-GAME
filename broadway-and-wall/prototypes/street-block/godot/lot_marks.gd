# Lot marks (buildings in the game): the outlines the old map drew over its 3D layer
# (MapView.tsx "bw-select-top"), in the same colours and weights:
#   the selected site   white with a dark edge, 4 px, every deed of an assembled site traced as one lot on the ground, and
#                       once more along its roof edges (sel_line.gdshader); walls hide it. Gold means yours, and only that
#   the lot under the pointer  white, 2 px, 80%
#   your buildings      a gilt lid on the roof, a band round the parapet saying what the deed is
#                       doing (gold; listed: it breathes; a covenant sweep: rust; a workout: red),
#                       and a gold lot line, 2 px, 70%; on your fund's the lid, the band and the line are
#                       teal, on one you own with it the line alone ({t:"owned", bbls, status}: ownedMessage.ts;
#                       empty when the map bar's Mine is off)
# The page sends the site's deeds; shell.gd adds their roof edges.
extends Node3D

const GOLD := Color("f2c353")
const FUND := Color("35a396")  # your fund's: the page's teal, lit for the map
const HOVER := Color(1, 1, 1, 0.8)
const LIFT := 0.20  # clear the 0.15 m kerb

var rings: Dictionary = {}       # bbl -> PackedVector2Array (x, z), counter-clockwise
var sel_mi: MeshInstance3D
var pointer := Polygon2D.new()
var tip := Vector3.INF
var hov_mi: MeshInstance3D
var owned_mi: MeshInstance3D
var owned_line_mi: MeshInstance3D
var fund_line_mi: MeshInstance3D
var site: Array = []
var hovered := ""
var roots: Dictionary = {}  # folded deed -> surviving deed
var outlines: Dictionary = {}  # surviving deed -> shared pick ring

const GILT := Color(0.95, 0.66, 0.12)
const RUST := Color(0.55, 0.24, 0.09)
const RED := Color(0.78, 0.12, 0.10)
const RAIL := 0.8        # metres


func _ready() -> void:
	# A screen-space chevron stays legible even behind a taller neighbour.
	pointer.polygon = PackedVector2Array([Vector2(-15,-20), Vector2(0,-14), Vector2(15,-20),
		Vector2(15,-10), Vector2(0,2), Vector2(-15,-10)])
	pointer.color = Color("172130")
	pointer.antialiased = true
	pointer.hide()
	add_child(pointer)
	var face := Polygon2D.new()
	face.polygon = PackedVector2Array([Vector2(-12,-16), Vector2(0,-11), Vector2(12,-16),
		Vector2(12,-11), Vector2(0,-2), Vector2(-12,-11)])
	face.antialiased = true
	pointer.add_child(face)
	sel_mi = _layer(Color.WHITE, 4.0, 12, preload("res://sel_line.gdshader"))
	hov_mi = _layer(HOVER, 2.0, 10)
	owned_line_mi = _layer(Color(GOLD.r, GOLD.g, GOLD.b, 0.7), 2.0, 9)
	fund_line_mi = _layer(Color(FUND.r, FUND.g, FUND.b, 0.9), 2.0, 9)
	owned_mi = MeshInstance3D.new()
	var m := ShaderMaterial.new()
	m.shader = preload("res://owned_mark.gdshader")
	owned_mi.material_override = m
	owned_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(owned_mi)


func _layer(col: Color, px: float, prio: int, how: Shader = preload("res://lot_line.gdshader")) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var m := ShaderMaterial.new()
	m.shader = how
	m.set_shader_parameter("col", col)
	m.set_shader_parameter("px", px)
	m.render_priority = prio
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.extra_cull_margin = 4.0   # the vertex shader widens the line past the mesh's bounds
	add_child(mi)
	return mi


# the lot whose ring holds this point ("": none), the first of them in the payload's order. (Asking every lot in turn
# took 1.3 ms in the Great City and 7 in a 15,000 lot town, ten times a second.)
const LOT_CELL := 60.0
var _cells := {}                # Vector2i -> [the lots that reach into it]
func lot_at(q: Vector2) -> String:
	for bbl in _cells.get(Vector2i(floori(q.x / LOT_CELL), floori(q.y / LOT_CELL)), []):
		if Geometry2D.is_point_in_polygon(q, rings[bbl]):
			return bbl
	return ""


# the city's lots (cityPayload parcels: ring in local metres, x east, y north)
func set_parcels(parcels: Array) -> void:
	rings.clear()
	_cells = {}
	roots.clear(); outlines.clear()
	for p in parcels:
		var r := PackedVector2Array()
		for q in p["ring"]:
			r.append(Vector2(float(q[0]), -float(q[1])))
		if r.size() >= 3:
			if Geometry2D.is_polygon_clockwise(r):
				r.reverse()
			var bbl := str(p["bbl"])
			rings[bbl] = r
			var lo := r[0]; var hi := r[0]
			for v in r: lo = lo.min(v); hi = hi.max(v)
			for x in range(floori(lo.x / LOT_CELL), floori(hi.x / LOT_CELL) + 1):
				for z in range(floori(lo.y / LOT_CELL), floori(hi.y / LOT_CELL) + 1):
					var k := Vector2i(x, z)
					if not _cells.has(k): _cells[k] = []
					_cells[k].append(bbl)
	site = []; hovered = ""
	tip = Vector3.INF
	pointer.hide()
	sel_mi.mesh = null; hov_mi.mesh = null
	owned_mi.mesh = null; owned_line_mi.mesh = null; fund_line_mi.mesh = null


func set_assemblies(parents: Dictionary, boundaries: Dictionary) -> void:
	roots = parents
	outlines = boundaries
	_refresh_hover()


# `roofs`: the site's roof edges, runs of points (shell.gd _roof_edge)
func set_selection(sel_site: Array, roofs: Array = []) -> void:
	site = sel_site.map(func(b): return str(b))
	var runs := roofs.duplicate()
	for r in _union(site):
		var run := []
		for p in r: run.append(Vector3(p.x, LIFT, p.y))
		run.append(run[0])
		runs.append(run)
	# Use the highest roof run (or the ground outline on a vacant site).
	tip = Vector3.INF
	pointer.hide()
	for run in runs:
		if run.size() < 2: continue
		var count: int = run.size() - int(run[0] == run[-1])
		var center := Vector3.ZERO
		for i in count: center += run[i]
		center /= count
		if tip != Vector3.INF and center.y <= tip.y: continue
		tip = center
		# A courtyard or L-shaped roof can put the average over another deed.
		if count >= 3 and run[0] == run[-1]:
			var ring := PackedVector2Array()
			for i in count: ring.append(Vector2(run[i].x, run[i].z))
			if not Geometry2D.is_point_in_polygon(Vector2(center.x, center.z), ring):
				var tri := Geometry2D.triangulate_polygon(ring)
				var largest := 0.0
				for i in range(0, tri.size(), 3):
					var a := ring[tri[i]]; var b := ring[tri[i+1]]; var c := ring[tri[i+2]]
					var area := absf((b - a).cross(c - a))
					if area > largest:
						largest = area
						tip = (run[tri[i]] + run[tri[i+1]] + run[tri[i+2]]) / 3.0
	sel_mi.mesh = _strokes(runs)
	_refresh_hover()


func point_to_site(camera: Camera3D, show_site: bool) -> void:
	pointer.visible = show_site and tip != Vector3.INF and not camera.is_position_behind(tip)
	if pointer.visible:
		pointer.position = camera.unproject_position(tip) - Vector2(0, 5)


# runs of points as lines that face the camera: four vertices a stretch, each with the way it runs (CUSTOM0.xyz), its side
# (CUSTOM0.w) and its end (UV.x), which the shader pushes apart by the line's width in pixels
func _strokes(runs: Array) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_custom_format(0, SurfaceTool.CUSTOM_RGBA_FLOAT)
	var any := false
	for run in runs:
		for k in run.size() - 1:
			var a: Vector3 = run[k]
			var b: Vector3 = run[k + 1]
			if a.distance_squared_to(b) < 1e-4: continue
			any = true
			var t := (b - a).normalized()
			for v in [[a, -1.0, -1.0], [b, -1.0, 1.0], [b, 1.0, 1.0], [a, -1.0, -1.0], [b, 1.0, 1.0], [a, 1.0, -1.0]]:
				st.set_custom(0, Color(t.x, t.y, t.z, v[1]))
				st.set_uv(Vector2(v[2], v[1]))
				st.add_vertex(v[0])
	return st.commit() if any else null


func set_hover(bbl: String) -> void:
	if bbl == hovered:
		return
	hovered = bbl
	_refresh_hover()


func _refresh_hover() -> void:
	var bbl: String = roots.get(hovered, hovered)
	hov_mi.mesh = _lines([outlines.get(bbl, rings[bbl])]) if bbl != "" and rings.has(bbl) and not site.has(bbl) else null


# entries: [{bbl, vols: [[ring (x, z), top, a lid over the roof: bool]], listed: bool, distress: 0 none, 1 sweep, 2 workout, fund: its share}]
# (shell.gd builds them from the game's volumes; a lot under construction has no volume to gild)
func set_owned(entries: Array) -> void:
	if entries.is_empty():
		owned_mi.mesh = null
		owned_line_mi.mesh = null
		fund_line_mi.mesh = null
		return
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var lots := []
	var fund_lots := []
	var any := false
	for e in entries:
		var fund := float(e.get("fund", 0.0))
		var own := FUND if fund >= 1.0 else GILT
		if rings.has(str(e["bbl"])):
			(fund_lots if fund > 0.0 else lots).append(str(e["bbl"]))
		var d := int(e.get("distress", 0))
		var band := RED if d == 2 else (RUST if d == 1 else own)
		var breathe := 1.0 if bool(e.get("listed", false)) else 0.0
		for v in e["vols"]:
			var r: PackedVector2Array = v[0]
			if r.size() < 3:
				continue
			if Geometry2D.is_polygon_clockwise(r):
				r = r.duplicate(); r.reverse()
			var top := float(v[1])
			any = true
			# the lid: the roof's own outline, just over the deck (the roof's membrane and slab stand
			# ~0.1-0.25 m over the walls' top; the rooftop kit stands through it). A rooftop people use (v[2] false) stays open
			if v.size() < 3 or bool(v[2]):
				st.set_color(Color(own.r, own.g, own.b, 0.0))
				var tri := Geometry2D.triangulate_polygon(r)
				for k in range(0, tri.size(), 3):
					for j in [0, 2, 1]:
						var p: Vector2 = r[tri[k + j]]
						st.set_normal(Vector3.UP)
						st.add_vertex(Vector3(p.x, top + 0.3, p.y))
			# the band: a rail just inside the roof's edge, inside the parapet and above it (a cornice
			# standing 1 m proud would hide a band on the wall), seen from the map's camera
			var off := Geometry2D.offset_polygon(r, -0.2)
			var rr: PackedVector2Array = off[0] if off.size() > 0 else r
			st.set_color(Color(band.r, band.g, band.b, breathe))
			for k in rr.size():
				var a: Vector2 = rr[k]
				var b: Vector2 = rr[(k + 1) % rr.size()]
				var n := Vector3(b.y - a.y, 0.0, a.x - b.x).normalized()
				var A0 := Vector3(a.x, top + 0.3, a.y); var B0 := Vector3(b.x, top + 0.3, b.y)
				var A1 := Vector3(a.x, top + 1.25, a.y); var B1 := Vector3(b.x, top + 1.25, b.y)
				for q in [A0, B0, B1, A0, B1, A1]:
					st.set_normal(-n)
					st.add_vertex(q)
		# a building drawn from rules (mason.gd edge) has gables, vaults and stepped fronts: a rail along its upper edge
		for run in e.get("edges", []):
			any = true
			st.set_color(Color(band.r, band.g, band.b, breathe))
			for k in run.size() - 1:
				var a: Vector3 = run[k]
				var b: Vector3 = run[k + 1]
				var n := Vector3(b.z - a.z, 0.0, a.x - b.x).normalized()
				var up := Vector3(0.0, RAIL, 0.0)
				for q in [a, b, b + up, a, b + up, a + up]:
					st.set_normal(-n)
					st.add_vertex(q)
	owned_mi.mesh = st.commit() if any else null
	owned_line_mi.mesh = _lines(_union(lots))
	fund_line_mi.mesh = _lines(_union(fund_lots))


# an assembled site's deeds as one outline (the old map folded them: mergeLotFeatures); lots
# that do not touch stay separate rings
func _union(bbls: Array) -> Array:
	var polys := []
	for b in bbls:
		if rings.has(b):
			polys.append(rings[b])
	var i := 0
	while i < polys.size():
		var merged := false
		for j in range(i + 1, polys.size()):
			var u := Geometry2D.merge_polygons(polys[i], polys[j])
			var outer := u.filter(func(r): return not Geometry2D.is_polygon_clockwise(r))
			if outer.size() == 1:
				polys[i] = outer[0]
				polys.remove_at(j)
				merged = true
				break
		if not merged:
			i += 1
	return polys


# a ribbon round each ring: two vertices at every corner, pushed apart in the shader along the
# corner's mitre (CUSTOM0.xy), so the line's width is set in pixels
func _lines(polys: Array) -> ArrayMesh:
	if polys.is_empty():
		return null
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_custom_format(0, SurfaceTool.CUSTOM_RGBA_FLOAT)
	for r0 in polys:
		var r: PackedVector2Array = r0
		var n := r.size()
		if n < 3:
			continue
		var mit := []
		for k in n:
			var a: Vector2 = r[(k - 1 + n) % n]
			var b: Vector2 = r[k]
			var c: Vector2 = r[(k + 1) % n]
			var n0 := (b - a).orthogonal().normalized()
			var n1 := (c - b).orthogonal().normalized()
			var m := (n0 + n1)
			m = m.normalized() / max(0.35, m.normalized().dot(n1)) if m.length() > 1e-4 else n1
			mit.append(m)
		for k in n:
			var k2 := (k + 1) % n
			var p0 := Vector3(r[k].x, LIFT, r[k].y)
			var p1 := Vector3(r[k2].x, LIFT, r[k2].y)
			var m0: Vector2 = mit[k]
			var m1: Vector2 = mit[k2]
			for v in [[p0, m0], [p1, m1], [p1, -m1], [p0, m0], [p1, -m1], [p0, -m0]]:
				var mv: Vector2 = v[1]
				st.set_custom(0, Color(mv.x, mv.y, 0.0, 0.0))
				st.add_vertex(v[0])
	return st.commit()
