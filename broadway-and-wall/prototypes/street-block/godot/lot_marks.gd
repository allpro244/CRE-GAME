# Lot marks (buildings in the game): the outlines the old map drew over its 3D layer
# (MapView.tsx "bw-select-top"), in the same colours and weights:
#   the selected site   gold  #f2c353, 4 px, every deed of an assembled site traced as one lot
#   its neighbours      teal  #3fb3a8, 2 px, 90%   (the lots touching any deed of the site)
#   the lot under the pointer  white, 2 px, 80%
# The page sends the site and its neighbours with the selection ({t:"sel", bbl, site, nbrs}:
# siteDeeds and the store's adjacency, as MapView reads them); the hover is Godot's own pick.
# Lines are drawn over everything (lot_line.gdshader), a constant width on screen.
extends Node3D

const GOLD := Color("f2c353")
const TEAL := Color("3fb3a8")
const HOVER := Color(1, 1, 1, 0.8)
const LIFT := 0.15

var rings: Dictionary = {}       # bbl -> PackedVector2Array (x, z), counter-clockwise
var sel_mi: MeshInstance3D
var nbr_mi: MeshInstance3D
var hov_mi: MeshInstance3D
var site: Array = []
var hovered := ""


func _ready() -> void:
	sel_mi = _layer(GOLD, 4.0, 12)
	nbr_mi = _layer(Color(TEAL.r, TEAL.g, TEAL.b, 0.9), 2.0, 11)
	hov_mi = _layer(HOVER, 2.0, 10)


func _layer(col: Color, px: float, prio: int) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var m := ShaderMaterial.new()
	m.shader = preload("res://lot_line.gdshader")
	m.set_shader_parameter("col", col)
	m.set_shader_parameter("px", px)
	m.render_priority = prio
	mi.material_override = m
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	mi.extra_cull_margin = 4.0   # the vertex shader widens the line past the mesh's bounds
	add_child(mi)
	return mi


# the city's lots (cityPayload parcels: ring in local metres, x east, y north)
func set_parcels(parcels: Array) -> void:
	rings.clear()
	for p in parcels:
		var r := PackedVector2Array()
		for q in p["ring"]:
			r.append(Vector2(float(q[0]), -float(q[1])))
		if r.size() >= 3:
			if Geometry2D.is_polygon_clockwise(r):
				r.reverse()
			rings[str(p["bbl"])] = r
	site = []; hovered = ""
	sel_mi.mesh = null; nbr_mi.mesh = null; hov_mi.mesh = null


func set_selection(sel_site: Array, nbrs: Array) -> void:
	site = sel_site.map(func(b): return str(b))
	sel_mi.mesh = _lines(_union(site))
	var ns := []
	for n in nbrs:
		if not site.has(str(n)) and rings.has(str(n)):
			ns.append(rings[str(n)])
	nbr_mi.mesh = _lines(ns)
	if site.has(hovered):
		hov_mi.mesh = null


func set_hover(bbl: String) -> void:
	if bbl == hovered:
		return
	hovered = bbl
	hov_mi.mesh = _lines([rings[bbl]]) if bbl != "" and rings.has(bbl) and not site.has(bbl) else null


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
