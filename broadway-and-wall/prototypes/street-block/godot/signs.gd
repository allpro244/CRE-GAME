# Signs: the game's REAL tenant names over the shopfronts, the anchor office tenant's
# name high on a tower, and FOR SALE banners on buildings on the market.
#
# The page sends {t:"signs", items:[{bbl, names, shops}]} (src/godot/lifeItems.ts: the
# player's rent rolls and the street rolls, shops first) and {t:"sale", bbls}. Each sign
# is placed once, on the frontage nearest a kerb. The boards are one MultiMesh for the
# town; the lettering is a small pool of Label3Ds handed to the signs nearest the camera
# whenever it moves on, so text costs the same however many tenants the town has.
extends Node3D

const POOL := 56
const SALE_POOL := 10
const TEXT_R := 170.0
const SHOP_Y0 := 3.2
const SHOP_Y1 := 3.9
const BOARDS := [Color(0.05, 0.12, 0.08), Color(0.04, 0.04, 0.05), Color(0.32, 0.05, 0.06), Color(0.05, 0.09, 0.2), Color(0.85, 0.82, 0.74), Color(0.2, 0.12, 0.07)]
const INKS := [Color(0.95, 0.85, 0.55), Color(0.97, 0.96, 0.92), Color(0.95, 0.85, 0.55), Color(0.97, 0.96, 0.92), Color(0.1, 0.1, 0.1), Color(0.95, 0.85, 0.55)]

var vols: Dictionary = {}           # bbl -> [{ring, base, top}]
var curb_cells: Dictionary = {}     # Vector2i -> [[a, b]]
var signs: Array = []               # {pos: Vector3, basis: Basis, w, h, text, ink, kind}
var sign_cells: Dictionary = {}
var sale: Array = []
var boards: MultiMeshInstance3D
var sale_boards: MultiMeshInstance3D
var labels: Array = []
var sale_labels: Array = []
var last_items: Array = []
var last_sale: Array = []
var eye := Vector3(INF, 0, 0)
var t_since := 0.0
var dirty := true


static func g3(x: float, y: float, h: float) -> Vector3:
	return Vector3(x, h, -y)


func build(P: Dictionary) -> void:
	for b in P["buildings"]:
		var bbl := str(b["bbl"])
		if bbl == "":
			continue
		var r := PackedVector2Array()
		for q in b["ring"]:
			r.append(Vector2(q[0], q[1]))
		if not vols.has(bbl):
			vols[bbl] = []
		vols[bbl].append({"ring": _ccw(r), "base": float(b["base"]), "top": float(b["height"]), "cls": str(b["cls"])})
	for line in P["lines"].get("curb", []):
		for i in line.size() - 1:
			var a := Vector2(line[i][0], line[i][1])
			var c := Vector2(line[i + 1][0], line[i + 1][1])
			var m := (a + c) * 0.5
			var key := Vector2i(floori(m.x / 40.0), floori(m.y / 40.0))
			if not curb_cells.has(key):
				curb_cells[key] = []
			curb_cells[key].append([a, c])
	boards = _board_mmi()
	sale_boards = _board_mmi()
	for i in POOL:
		labels.append(_label(64))
	for i in SALE_POOL:
		sale_labels.append(_label(96))


func _board_mmi() -> MultiMeshInstance3D:
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	var box := BoxMesh.new()
	box.size = Vector3.ONE
	mm.mesh = box
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	var m := StandardMaterial3D.new()
	m.vertex_color_use_as_albedo = true
	m.roughness = 0.5
	mi.material_override = m
	mi.visibility_range_end = 700.0
	add_child(mi)
	return mi


func _label(size: int) -> Label3D:
	var l := Label3D.new()
	l.font_size = size
	l.outline_size = 0
	l.shaded = false
	l.double_sided = false
	l.alpha_cut = Label3D.ALPHA_CUT_DISCARD
	l.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS
	l.visible = false
	l.visibility_range_end = TEXT_R + 40.0
	add_child(l)
	return l


static func _ccw(r: PackedVector2Array) -> PackedVector2Array:
	var a := 0.0
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		a += p.x * q.y - q.x * p.y
	if a < 0.0:
		r = r.duplicate(); r.reverse()
	return r


static func _h(s: String) -> float:
	return float(abs(s.hash()) % 10000) / 10000.0


func _kerb_dist(p: Vector2) -> float:
	var best := INF
	var k := Vector2i(floori(p.x / 40.0), floori(p.y / 40.0))
	for dx in [-1, 0, 1]:
		for dy in [-1, 0, 1]:
			for s in curb_cells.get(k + Vector2i(dx, dy), []):
				var a: Vector2 = s[0]; var b: Vector2 = s[1]
				var ab := b - a
				var t := clampf((p - a).dot(ab) / maxf(1e-6, ab.length_squared()), 0.0, 1.0)
				best = minf(best, p.distance_to(a + ab * t))
	return best


# the volume's edges that face a street: [p, q, outward normal], best first
func _frontage(ring: PackedVector2Array, max_n: int) -> Array:
	var cand := []
	for i in ring.size():
		var p := ring[i]; var q := ring[(i + 1) % ring.size()]
		var e := q - p
		var L := e.length()
		if L < 4.0:
			continue
		var nrm := Vector2(e.y, -e.x) / L
		var d := _kerb_dist((p + q) * 0.5 + nrm * 0.5)
		cand.append([d - L * 0.05, p, q, nrm])
	cand.sort_custom(func(a, b): return a[0] < b[0])
	var out := []
	for c in cand:
		if out.size() >= max_n or c[0] > cand[0][0] + 4.0 or c[0] > 18.0:
			break
		out.append([c[1], c[2], c[3]])
	return out


func _basis_out(nrm: Vector2) -> Basis:
	var z := Vector3(nrm.x, 0, -nrm.y)
	return Basis(Vector3.UP.cross(z), Vector3.UP, z)


func set_signs(items: Array) -> void:
	last_items = items
	signs = []
	sign_cells = {}
	var xs := []
	for it in items:
		var bbl := str(it.get("bbl", ""))
		var names: Array = it.get("names", [])
		if not vols.has(bbl) or names.is_empty():
			continue
		var vs: Array = vols[bbl]
		var ground = null
		var tall = null
		for v in vs:
			if v["base"] < 0.5 and (ground == null or _area(v["ring"]) > _area(ground["ring"])):
				ground = v
			if tall == null or v["top"] > tall["top"]:
				tall = v
		if ground == null:
			continue
		var shops := int(it.get("shops", 0))
		var cls := str(ground["cls"])
		if shops == 0 and cls in ["retail", "mixed", "hotel"]:
			shops = 1
		var hs := _h(bbl + "sign")
		var style := int(hs * BOARDS.size()) % BOARDS.size()
		var shop_names := names.slice(0, shops)
		if not shop_names.is_empty() and ground["top"] >= 4.2:
			var fr := _frontage(ground["ring"], 2)
			var k := 0
			for f in fr:
				var p: Vector2 = f[0]; var q: Vector2 = f[1]; var nrm: Vector2 = f[2]
				var L := p.distance_to(q)
				var nseg := clampi(int(L / 7.0), 1, shop_names.size())
				for s in nseg:
					var text := str(shop_names[(k + s) % shop_names.size()])
					var a := p.lerp(q, (s + 0.08) / nseg)
					var b := p.lerp(q, (s + 0.92) / nseg)
					var w := minf(a.distance_to(b), 1.2 + text.length() * 0.3)
					var mid := (a + b) * 0.5 + nrm * 0.14
					var st := (style + s) % BOARDS.size()
					var bas := _basis_out(nrm)
					var pos := g3(mid.x, mid.y, (SHOP_Y0 + SHOP_Y1) * 0.5)
					xs.append([Transform3D(bas * Basis.from_scale(Vector3(w, SHOP_Y1 - SHOP_Y0, 0.16)), pos), BOARDS[st]])
					_add_sign({"pos": pos + bas.z * 0.085, "basis": bas, "w": w * 0.9, "h": 0.42, "text": text, "ink": INKS[st]})
				k += nseg
		# the anchor office tenant's name high on a tower
		var office := names.slice(shops)
		if not office.is_empty() and tall["top"] >= 40.0:
			var fr2 := _frontage(tall["ring"], 1)
			if not fr2.is_empty():
				var p: Vector2 = fr2[0][0]; var q: Vector2 = fr2[0][1]; var nrm: Vector2 = fr2[0][2]
				var mid := (p + q) * 0.5 + nrm * 0.08
				var w := minf(p.distance_to(q) * 0.75, 2.0 + str(office[0]).length() * 0.9)
				_add_sign({"pos": g3(mid.x, mid.y, tall["top"] - 2.6), "basis": _basis_out(nrm), "w": w, "h": 1.5, "text": str(office[0]).to_upper(), "ink": Color(0.95, 0.95, 0.92), "crown": true})
	_fill(boards, xs)
	dirty = true


func set_sale(bbls: Array) -> void:
	last_sale = bbls
	sale = []
	var xs := []
	for bbl in bbls:
		var vs: Array = vols.get(str(bbl), [])
		if vs.is_empty():
			continue
		var tall = vs[0]
		for v in vs:
			if v["top"] > tall["top"]:
				tall = v
		var fr := _frontage(tall["ring"], 1)
		if fr.is_empty():
			continue
		var p: Vector2 = fr[0][0]; var q: Vector2 = fr[0][1]; var nrm: Vector2 = fr[0][2]
		var top: float = tall["top"]
		var bh := clampf(top * 0.14, 1.6, 4.0)
		var w := minf(p.distance_to(q) * 0.7, bh * 3.6)
		var y := maxf(top - bh * 0.5 - 1.6, SHOP_Y1 + bh * 0.5 + 0.4)
		var mid := (p + q) * 0.5 + nrm * 0.1
		var bas := _basis_out(nrm)
		var pos := g3(mid.x, mid.y, y)
		xs.append([Transform3D(bas * Basis.from_scale(Vector3(w, bh, 0.06)), pos), Color(0.72, 0.06, 0.05)])
		sale.append({"pos": pos + bas.z * 0.04, "basis": bas, "w": w * 0.82, "h": bh * 0.55, "text": "FOR SALE", "ink": Color(1, 1, 1)})
	_fill(sale_boards, xs)
	dirty = true


static func _area(r: PackedVector2Array) -> float:
	var a := 0.0
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		a += p.x * q.y - q.x * p.y
	return abs(a) * 0.5


func _add_sign(s: Dictionary) -> void:
	var key := Vector2i(floori(s["pos"].x / 60.0), floori(s["pos"].z / 60.0))
	if not sign_cells.has(key):
		sign_cells[key] = []
	sign_cells[key].append(signs.size())
	signs.append(s)


func _fill(mi: MultiMeshInstance3D, xs: Array) -> void:
	var mm := mi.multimesh
	mm.instance_count = xs.size()
	for i in xs.size():
		mm.set_instance_transform(i, xs[i][0])
		mm.set_instance_color(i, xs[i][1])


func _show(l: Label3D, s: Dictionary) -> void:
	var text: String = s["text"]
	l.text = text
	l.modulate = s["ink"]
	# fit the lettering to the board: as tall as it may be, as narrow as it must be
	var px: float = s["h"] / float(l.font_size)
	var est := text.length() * 0.58 * l.font_size * px
	if est > s["w"]:
		px *= s["w"] / est
	l.pixel_size = px
	l.transform = Transform3D(s["basis"], s["pos"])
	l.visible = true


func update_view(cam_pos: Vector3, delta: float) -> void:
	t_since += delta
	if not dirty and (t_since < 0.4 or cam_pos.distance_squared_to(eye) < 36.0):
		return
	t_since = 0.0
	dirty = false
	eye = cam_pos
	var near := []
	if cam_pos.y < TEXT_R * 1.5:
		var k0 := Vector2i(floori((cam_pos.x - TEXT_R) / 60.0), floori((cam_pos.z - TEXT_R) / 60.0))
		var k1 := Vector2i(floori((cam_pos.x + TEXT_R) / 60.0), floori((cam_pos.z + TEXT_R) / 60.0))
		for x in range(k0.x, k1.x + 1):
			for z in range(k0.y, k1.y + 1):
				for i in sign_cells.get(Vector2i(x, z), []):
					var s: Dictionary = signs[i]
					var d := cam_pos.distance_squared_to(s["pos"])
					if d < TEXT_R * TEXT_R * (9.0 if s.get("crown", false) else 1.0) and (cam_pos - s["pos"]).dot(s["basis"].z) > 0.0:
						near.append([d, i])
	near.sort_custom(func(a, b): return a[0] < b[0])
	for j in POOL:
		if j < near.size():
			_show(labels[j], signs[near[j][1]])
			labels[j].visibility_range_end = TEXT_R * (3.0 if signs[near[j][1]].get("crown", false) else 1.0) + 40.0
		else:
			labels[j].visible = false
	var ns := []
	for i in sale.size():
		ns.append([cam_pos.distance_squared_to(sale[i]["pos"]), i])
	ns.sort_custom(func(a, b): return a[0] < b[0])
	for j in SALE_POOL:
		if j < ns.size() and ns[j][0] < 600.0 * 600.0:
			_show(sale_labels[j], sale[ns[j][1]])
			sale_labels[j].visibility_range_end = 640.0
		else:
			sale_labels[j].visible = false


# where the shop doors are (payload frame): under each shop sign, for people.gd
func door_points() -> Array:
	var out := []
	for sg in signs:
		if not sg.get("crown", false):
			var q: Vector3 = sg["pos"] - sg["basis"].z * 0.1
			out.append(Vector2(q.x, -q.z))
	return out
