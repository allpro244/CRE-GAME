# Signs: the game's REAL tenant names over the shopfronts, the anchor office tenant's
# name high on a tower. No for-sale or for-lease banners, anywhere (owner, 2026-12-15).
#
# The page sends {t:"signs", items:[{bbl, names, shops}]} (src/godot/lifeItems.ts: the
# player's rent rolls and the street rolls, shops first). Each sign
# is placed once, on the frontage nearest a kerb. The boards are a MultiMesh for each tile of the
# town that has any; the lettering is a small pool of Label3Ds handed to the signs nearest the camera
# whenever it moves on, so text costs the same however many tenants the town has.
extends Node3D

const POOL := 56
const TEXT_R := 170.0
const PhotoLook := preload("res://photo_look.gd")
const BOARDS := [Color(0.05, 0.12, 0.08), Color(0.04, 0.04, 0.05), Color(0.32, 0.05, 0.06), Color(0.05, 0.09, 0.2), Color(0.85, 0.82, 0.74), Color(0.2, 0.12, 0.07)]
const INKS := [Color(0.95, 0.85, 0.55), Color(0.97, 0.96, 0.92), Color(0.95, 0.85, 0.55), Color(0.97, 0.96, 0.92), Color(0.1, 0.1, 0.1), Color(0.95, 0.85, 0.55)]

var vols: Dictionary = {}           # bbl -> [{ring, base, top}]
var curb_cells: Dictionary = {}     # Vector2i -> [[a, b]]
var sign_cells: Dictionary = {}     # Vector2i -> [{pos: Vector3, basis: Basis, w, h, text, ink, kind}]
const TILE := 240.0
var boards: Dictionary = {}         # Vector2i -> [the tile's MultiMeshInstance3D, {bbl -> [[transform, colour]]}]
var board_mesh: BoxMesh
var board_mat: ShaderMaterial
var labels: Array = []
var shadows: Array = []
# bbl -> the share of its shop floor under lease (lifeItems.ts SignItem.let; absent = 1).
# Which units along a wall stand empty is the buildings step's rule (world.gd: is_unit_vacant,
# drawn as empty shops: empty room, papered glass, blank band); names go only on the rest.
var shop_let: Dictionary = {}


func unit_vacant(bbl: String, si: int) -> bool:
	var W := _world()
	# This message precedes the separate vacancy snapshot. Use its own
	# share, quantized exactly like the wall being rebuilt.
	var vacant := 1.0 - float(shop_let.get(bbl, 1.0))
	if vacant <= 0.0:
		return false
	var seed: float = W._tint(bbl).a if W != null else 0.0
	return World._unit_vacant(roundi(vacant*15.0)/15.0,seed,si)
             # a dark copy behind each lettering: raised letters' shadow
var fonts: Array = []
# The shopfront's sign band is the buildings step's moulded fascia (walls.gdshader ground_floor:
# fh * 0.79 to fh, fh the family's ground-floor height); the names are lettered on it, one per
# shopfront bay (the wall split into bays of ~5.6 m), centred.
const BAND_LO := 0.79
const World = preload("res://world.gd")
const G_SHOP := 1
const INK_SETS := [Color(0.93, 0.8, 0.45), Color(0.97, 0.95, 0.9), Color(0.92, 0.88, 0.72), Color(0.82, 0.62, 0.28), Color(0.96, 0.96, 0.96)]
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
		vols[bbl].append({"ring": _ccw(r), "base": float(b["base"]), "top": float(b["height"]), "cls": str(b["cls"]),
			"year": int(b.get("year", 1950)), "floors": int(b.get("floors", 1)), "tone": int(b.get("tone", 0)), "deco": str(b.get("deco", ""))})
	for line in P["lines"].get("curb", []):
		for i in line.size() - 1:
			var a := Vector2(line[i][0], line[i][1])
			var c := Vector2(line[i + 1][0], line[i + 1][1])
			var m := (a + c) * 0.5
			var key := Vector2i(floori(m.x / 40.0), floori(m.y / 40.0))
			if not curb_cells.has(key):
				curb_cells[key] = []
			curb_cells[key].append([a, c])
	for i in POOL:
		labels.append(_label(64))
		shadows.append(_label(64))
	# the sign writers' faces: a serif, a grotesque, a condensed, a slab, a script (the
	# player's own system fonts by name, Godot's default if none is there)
	for names in [["Georgia", "Times New Roman", "DejaVu Serif", "Liberation Serif"], ["Helvetica Neue", "Arial", "DejaVu Sans", "Liberation Sans"],
			["Arial Narrow", "Roboto Condensed", "DejaVu Sans Condensed", "Liberation Sans Narrow"], ["Rockwell", "Courier New", "DejaVu Sans Mono", "Liberation Mono"],
			["Brush Script MT", "Segoe Script", "URW Chancery L", "Z003"]]:
		var f := SystemFont.new()
		f.font_names = PackedStringArray(names)
		f.font_weight = 700 if names[0] != "Brush Script MT" else 400
		fonts.append(f)


func _board_mmi() -> MultiMeshInstance3D:
	if board_mesh == null:
		board_mesh = BoxMesh.new()
		board_mesh.size = Vector3.ONE
		board_mat = preload("res://world.gd")._flat(Color.WHITE, 0.5, 0.0, true)
	var mm := MultiMesh.new()
	mm.transform_format = MultiMesh.TRANSFORM_3D
	mm.use_colors = true
	mm.mesh = board_mesh
	var mi := MultiMeshInstance3D.new()
	mi.multimesh = mm
	mi.material_override = board_mat
	mi.visibility_range_end = 700.0     # (from the tile's middle)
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
	# String.hash is djb2-like: neighbouring lots' bbls and unit numbers hash a few counts apart,
	# so a row of neighbours rolled alike. An integer finaliser (as world.gd's) spreads them.
	var h := s.hash() & 0xffffffff
	h = (((h >> 16) ^ h) * 0x45d9f3b) & 0xffffffff
	h = (((h >> 16) ^ h) * 0x45d9f3b) & 0xffffffff
	h = (h >> 16) ^ h
	return float(h % 10000) / 10000.0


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


# ONLY THE BUILDINGS WHOSE SIGNS CHANGED ARE WORKED OUT AGAIN, AND ONLY THEY ARE TOUCHED. A building's signs depend
# on its item and its volumes (fixed at build) alone, so each building keeps its own signs, boards and doors, and a
# change takes those out and puts the new ones in. Placing all of them each month took ~195 ms of Godot's main thread
# on the Great City (PC benchmark, 2026-12-17); going through all of them to lay the changed ones among the kept
# still took 20 to 40. A month's changes wait in `todo` and are worked through some a frame (work, from life.gd).
var by_bbl: Dictionary = {}     # bbl -> [item, [sign dicts], [board transforms and colours]]
var todo: Dictionary = {}       # bbl -> its new item, or null: gone
var stale := {}                 # board tiles to fill again
var cur_trades := {}
var cur_signs: Array = []       # the building being worked out: its signs (_add_sign)


# the whole town's signs, now
func set_signs(items: Array) -> void:
	todo = {}
	for bbl in by_bbl:
		todo[bbl] = null
	shop_let = {}
	change_signs(items, [])
	work(0)
	_sign_views()


# {t:"signs-d"}: the buildings whose signs changed, and those with none any more
func change_signs(items: Array, drop: Array) -> void:
	for bbl in drop:
		todo[str(bbl)] = null
		shop_let.erase(str(bbl))
	for it in items:
		var bbl := str(it.get("bbl", ""))
		todo[bbl] = it
		if it.has("let"): shop_let[bbl] = float(it["let"])
		else: shop_let.erase(bbl)


# works through what waits, until limit_us have gone (0: all of it)
func work(limit_us: int) -> void:
	if todo.is_empty():
		return
	var t0 := Time.get_ticks_usec()
	for bbl in todo.keys():
		var it = todo[bbl]
		todo.erase(bbl)
		_change(bbl, it)
		if limit_us > 0 and Time.get_ticks_usec() - t0 >= limit_us:
			break
	for k in stale:
		_fill(k)
	stale = {}
	if todo.is_empty():
		dirty = true


# the lot's building became another one after its signs were made (shell.gd): work them out again
func again(bbl: String) -> void:
	if by_bbl.has(bbl) and not todo.has(bbl):
		todo[bbl] = by_bbl[bbl][0]
		by_bbl[bbl][0] = null


func _change(bbl: String, it) -> void:
	var was: Array = by_bbl.get(bbl, [null, [], []])
	if it != null and was[0] == it:
		return
	cur_signs = []
	cur_trades = {}
	var bx := []
	if it != null:
		_signs_of(it, bx)
		by_bbl[bbl] = [it, cur_signs, bx]
	else:
		by_bbl.erase(bbl)
	var world := _world()
	if world: world.set_shop_trades(bbl, cur_trades)
	if was[1] != cur_signs:
		for sg in was[1]:
			sign_cells[_cell(sg)].erase(sg)
		for sg in cur_signs:
			var k := _cell(sg)
			if not sign_cells.has(k): sign_cells[k] = []
			sign_cells[k].append(sg)
		var off := _doors(was[1]); var on := _doors(cur_signs)
		if off != on: doors_changed.emit(off, on)
	if was[2] != bx:
		for b in was[2]:
			var k := _tile(b)
			boards[k][1].erase(bbl)
			stale[k] = true
		for b in bx:
			var k := _tile(b)
			if not boards.has(k): boards[k] = [_board_mmi(), {}]
			if not boards[k][1].has(bbl): boards[k][1][bbl] = []
			boards[k][1][bbl].append(b)
			stale[k] = true


signal doors_changed(off: Array, on: Array)


# one building's signs into cur_signs (and its blade boards into xs)
func _signs_of(it: Dictionary, xs: Array) -> void:
		var bbl := str(it.get("bbl", ""))
		var names: Array = it.get("names", [])
		var W := _world()
		# a whole building from rules (mason.gd) has shop fronts of its own; else the walls that stand on the lot now
		var m: Dictionary = W.mason.stands(bbl) if W != null else {}
		var vs := _walls_now(bbl, W)
		if names.is_empty() or (vs.is_empty() and m.is_empty()):
			return
		var ground = null
		var tall = null
		for v in vs:
			if v["base"] < 0.5 and (ground == null or _area(v["ring"]) > _area(ground["ring"])):
				ground = v
			if tall == null or v["top"] > tall["top"]:
				tall = v
		if ground == null and m.is_empty():
			return
		var shops := int(it.get("shops", 0))
		var cls := str(W.dyn[bbl].get("cls", "")) if W != null and W.dyn.has(bbl) else str(ground["cls"])
		if shops == 0 and cls in ["retail", "mixed", "hotel"]:
			shops = 1
		var hs := _h(bbl + "sign")
		var shop_names := names.slice(0, shops)
		if not m.is_empty():
			_on_boards(bbl, W, m, shops, shop_names)
			return
		if not shop_names.is_empty() and ground["top"] >= 3.0 and W != null:
			# the building's own ground floor: its family's height, which walls are shopfronts
			var deco: String = ground["deco"]
			var fam: String = ground["fam"] if ground.has("fam") else W._stock_family(cls, int(ground["year"]), int(ground["floors"]), int(ground["tone"]), bbl, deco, float(tall["top"]))
			var fh: float = float(W.style_info.get(fam, {}).get("fh", 3.55))
			var gk: int = W._ground_kind(cls, int(ground["floors"]), int(ground["year"]), bbl) if deco == "" else 0
			if W.dyn.has(bbl): gk = G_SHOP | (G_SHOP << 4)       # (world.gd _draw_dyn_building: shops on every street)
			var fr := _frontage(ground["ring"], 2)
			var longest := -1.0
			for f in fr:
				longest = maxf(longest, (f[0] as Vector2).distance_to(f[1]))
			var k := 0
			for f in fr:
				var p: Vector2 = f[0]; var q: Vector2 = f[1]; var nrm: Vector2 = f[2]
				var L := p.distance_to(q)
				var g := (gk & 15) if L >= longest - 0.01 else (gk >> 4)
				if W.lobby_points.has(bbl) and not W.dyn.has(bbl):
					g = gk >> 4
					for point in W.lobby_points[bbl]:
						if point.distance_squared_to((p+q)*0.5)<0.01:
							g = gk & 15
							break
				if g != G_SHOP or L < 3.5:
					continue
				var ns := World.unit_count(L)
				var sb := L / ns
				var bas := _basis_out(nrm)
				var y0 := fh * BAND_LO
				# one sign per tenant: a tenant with more bays than the street has names takes
				# several bays, its name centred over them
				var lets: Array = []
				for u in ns:
					if not unit_vacant(bbl, u):
						lets.append(u)
				var nl := lets.size()
				var nt := mini(nl, shop_names.size())
				var trades: Array = it.get("trades",[])
				var runs := []
				for ti in nt:
					# each tenant takes a run of the let units, its name centred over them
					var g0 := int(floor(float(ti) * nl / nt)); var g1 := int(floor(float(ti + 1) * nl / nt))
					var si: int = lets[g0]
					var span := g1 - g0
					var text := str(shop_names[(k + ti) % shop_names.size()])
					if trades.size()==shop_names.size():
						runs.append([si,clampi(int(trades[(k+ti)%trades.size()]),0,7)])
					var th := _h(text)
					var cu := 0.0
					for gi in range(g0, g1):
						cu += float(lets[gi]) + 0.5
					var mid := p.lerp(q, cu / span / ns) + nrm * 0.035
					var pos := g3(mid.x, mid.y, (y0 + fh) * 0.5)
					cur_signs.append({"pos": pos, "basis": bas, "w": minf(sb * span * 0.7, sb * 0.62 + 2.0), "h": (fh - y0) * 0.5, "text": text,
						"ink": INK_SETS[int(th * 97.0) % INK_SETS.size()], "font": int(th * 13.0) % fonts.size(), "raised": th > 0.35})
					# a blade sign out over the pavement at the bay's edge, for some shops
					if fmod(th * 7.0, 1.0) < 0.3 and sb > 3.0:
						var e := (q - p) / L
						var foot := p + e * (si * sb + 0.45) + nrm * 0.55
						var bw := 0.6; var bh := 0.85
						var bpos := g3(foot.x, foot.y, fh + 0.35 + bh * 0.5)
						# the board: out from the wall along its normal, its faces looking up and down the street
						var n3 := Vector3(nrm.x, 0, -nrm.y)
						var side := Basis(n3, Vector3.UP, n3.cross(Vector3.UP))
						var bc: Color = BOARDS[int(th * 31.0) % BOARDS.size()]
						xs.append([Transform3D(side * Basis.from_scale(Vector3(bw, bh, 0.06)), bpos), bc])
						var ink: Color = INKS[int(th * 31.0) % BOARDS.size()]
						for dir in [1.0, -1.0]:
							var bb := _basis_out(nrm.rotated(PI * 0.5) * dir)
							cur_signs.append({"pos": bpos + bb.z * 0.035, "basis": bb, "w": bw * 0.8, "h": 0.16, "text": text, "ink": ink,
								"font": int(th * 13.0) % fonts.size(), "raised": false})
				if not runs.is_empty(): cur_trades[(p+q)*0.5]=World.pack_trades(runs,ns)
				k += nt
		# the anchor office tenant's name high on a tower
		var office := names.slice(shops)
		if not office.is_empty() and tall["top"] >= 40.0:
			var fr2 := _frontage(tall["ring"], 1)
			if not fr2.is_empty():
				var p: Vector2 = fr2[0][0]; var q: Vector2 = fr2[0][1]; var nrm: Vector2 = fr2[0][2]
				var mid := (p + q) * 0.5 + nrm * 0.08
				var w := minf(p.distance_to(q) * 0.75, 2.0 + str(office[0]).length() * 0.9)
				cur_signs.append({"pos": g3(mid.x, mid.y, tall["top"] - 2.6), "basis": _basis_out(nrm), "w": w, "h": 1.5, "text": str(office[0]).to_upper(), "ink": Color(0.95, 0.95, 0.92), "crown": true})


# The walls on a lot, as its signs need them: the town's own volumes, or since the game changed it the building it has now.
func _walls_now(bbl: String, W: Node) -> Array:
	if W == null or not W.dyn.has(bbl): return vols.get(bbl, [])
	var d: Dictionary = W.dyn[bbl]
	if float(d.get("h", 0.0)) <= 0.0 or bool(d.get("cons", false)) or not W.lot_ring.has(bbl): return []
	var h := float(d.h)
	var of := {"cls": str(d.cls), "year": int(d.get("year", 2000)), "floors": int(d.get("floors", 1)), "tone": 0, "deco": ""}
	of["fam"] = W.mason.wall(W._design_fam(d, W._family(of.cls, of.year, of.floors, 0, bbl, "", h)))
	var tiers: Array = W._tiers_of(d)
	if tiers.is_empty(): tiers = [[W._ccw(W._footing(d, W.lot_ring[bbl])), 0.0, h]]
	return tiers.map(func(t): return of.merged({"ring": t[0], "base": t[1], "top": t[2]}))


# A designed building (mason.gd) has shop fronts of its own, with blank boards over them: a tenant's name goes on the
# middle one of the boards it takes, and people go in at the building's doors.
func _on_boards(bbl: String, W: Node, m: Dictionary, shops: int, names: Array) -> void:
	if shops <= 0: return
	for d in W.mason.doors(m):
		var n := Vector2(d[1].y, -d[1].x)
		var p: Vector2 = d[0] - n * 0.5
		cur_signs.append({"pos": g3(p.x, p.y, 2.0), "basis": _basis_out(n), "w": 1.0, "h": 0.1, "text": "", "ink": Color.WHITE, "door": true})
	var all: Array = W.mason.boards(m)
	var let := range(all.size()).filter(func(i): return not unit_vacant(bbl, i))
	var nt := mini(let.size(), names.size())
	for i in nt:
		var run := let.slice(i * let.size() / nt, (i + 1) * let.size() / nt)
		var o: Array = all[run[run.size() / 2]]
		var text := str(names[i])
		var th := _h(text)
		var at: Vector2 = o[0] + o[2] * 0.03
		cur_signs.append({"pos": g3(at.x, at.y, o[1]), "basis": _basis_out(o[2]), "w": o[3] * 0.86, "h": minf(o[4] * 0.62, 0.62), "text": text,
			"ink": INK_SETS[int(th * 97.0) % INK_SETS.size()], "font": int(th * 13.0) % fonts.size(), "raised": th > 0.35})


func _sign_views() -> void:
	if OS.get_environment("LIFE_SIGN_VIEWS") != "":
		# for pictures: a view onto each of the first shop signs (shot.sh --view=x,y,dist,yaw)
		var n := 0
		for c in by_bbl.values():
			for sg in c[1]:
				if n >= 6 or sg.get("crown", false) or sg["h"] < 0.2:
					continue
				var z: Vector3 = sg["basis"].z
				print("SIGN_VIEW %s --view=%.1f,%.1f,14,%.0f,0.05" % [sg["text"], sg["pos"].x, -sg["pos"].z, rad_to_deg(atan2(z.x, z.z))])
				n += 1


static func _area(r: PackedVector2Array) -> float:
	var a := 0.0
	for i in r.size():
		var p := r[i]; var q := r[(i + 1) % r.size()]
		a += p.x * q.y - q.x * p.y
	return abs(a) * 0.5


static func _cell(s: Dictionary) -> Vector2i:
	return Vector2i(floori(s["pos"].x / 60.0), floori(s["pos"].z / 60.0))


static func _tile(b: Array) -> Vector2i:
	return Vector2i(floori(b[0].origin.x / TILE), floori(b[0].origin.z / TILE))


func _fill(k: Vector2i) -> void:
	var xs := []
	for l in boards[k][1].values():
		xs.append_array(l)
	var mm: MultiMesh = boards[k][0].multimesh
	mm.instance_count = xs.size()
	for i in xs.size():
		mm.set_instance_transform(i, xs[i][0])
		mm.set_instance_color(i, xs[i][1])
	boards[k][0].visible = not xs.is_empty()


func _world() -> Node:
	var w := get_parent().get_parent() if get_parent() else null
	return w if w != null and w.has_method("_family") else null


func _show(l: Label3D, s: Dictionary, shadow: Label3D = null) -> void:
	var text: String = s["text"]
	l.text = text
	l.modulate = s["ink"]
	l.shaded = PhotoLook.has("sun")      # (by the light of its street: unlit white letters glow in the shade)
	if s.has("font") and not fonts.is_empty():
		l.font = fonts[s["font"]]
	# painted letters sit on the band; raised ones carry a thin dark edge and a shadow
	l.outline_size = 6 if s.get("raised", false) else 0
	l.outline_modulate = Color(0.05, 0.04, 0.03, 0.8)
	# fit the lettering to the board: as tall as it may be, as narrow as it must be
	var px: float = s["h"] / float(l.font_size)
	var est := text.length() * 0.58 * l.font_size * px
	if est > s["w"]:
		px *= s["w"] / est
	l.pixel_size = px
	l.transform = Transform3D(s["basis"], s["pos"])
	l.visible = true
	if shadow != null:
		shadow.visible = s.get("raised", false)
		if shadow.visible:
			shadow.text = text
			shadow.font = l.font
			shadow.pixel_size = l.pixel_size
			shadow.modulate = Color(0, 0, 0, 0.45)
			shadow.transform = Transform3D(s["basis"], s["pos"] - s["basis"].z * 0.012 + Vector3(0.015, -0.02, 0))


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
				for s in sign_cells.get(Vector2i(x, z), []):
					if s.has("door"): continue
					var d := cam_pos.distance_squared_to(s["pos"])
					if d < TEXT_R * TEXT_R * (9.0 if s.get("crown", false) else 1.0) and (cam_pos - s["pos"]).dot(s["basis"].z) > 0.0:
						near.append([d, s])
	near.sort_custom(func(a, b): return a[0] < b[0])
	for j in POOL:
		if j < near.size():
			_show(labels[j], near[j][1], shadows[j])
			labels[j].visibility_range_end = TEXT_R * (3.0 if near[j][1].get("crown", false) else 1.0) + 40.0
		else:
			labels[j].visible = false
			shadows[j].visible = false


# where the shop doors are (payload frame): under each shop sign, for people.gd
static func _doors(of: Array) -> Array:
	var out := []
	for sg in of:
		if not sg.get("crown", false):
			var q: Vector3 = sg["pos"] - sg["basis"].z * 0.1
			out.append(Vector2(q.x, -q.z))
	return out
